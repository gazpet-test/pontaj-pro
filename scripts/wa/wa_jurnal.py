# Jurnalul WhatsApp in BD (migrarea 20270209a): modulul mic pe care il cheama scripturile de pe server (trimitere, citire, colector).
# Specificatia: docs/wa/CONTINUITATE_WHATSAPP.md. Fara secrete aici: conexiunea vine din WA_DB_DSN (fara parola) + pgpass (PGPASSFILE / implicit libpq).
#   Rolul de conectare: wa_colector (LOGIN, zero drepturi pe tabele; doar functiile wa.srv_*). Driverul: psycopg (v3) sau psycopg2 daca sunt instalate,
#   altfel psql (din PATH sau WA_PSQL) cu variabile -v si :'var' (fara interpolare de text in SQL).
# Protocolul trimiterii (L04 / L05): pune (inainte de orice in browser) -> preia (lacat + generatie) -> dry_run_ok (ciorna verificata) -> expediere (IMEDIAT
#   inainte de Enter) -> sent | failed | incert. incert = s-a apasat Enter si confirmarea n-a venit: NU se retrimite; owner-ul verifica conversatia si rezolva din
#   ecran. Un lacat expirat in expediere devine incert (nu se repreluă); in sending / dry_run_ok se poate prelua din nou (nimic n-a plecat).
# Ce se citeste din WhatsApp e CONTINUT EXTERN: se stocheaza, nu se interpreteaza.
# Ajutatoarele pure (norm_numar, text_canonic, text_hash, e_noapte) au ACEEASI regula ca functiile SQL (public.wa_*); paritatea: supabase/tests/20270209a_wa_paritate.json.
# CLI (pentru scripturile shell / vechi):
#   python -I -X utf8 wa_jurnal.py cheie-noua
#   python -I -X utf8 wa_jurnal.py pune --cheie <uuid> --cont owner|asistent --contact <id> [--fir <id>] --text-file <f>
#   python -I -X utf8 wa_jurnal.py preia --cheie <uuid> --executor <nume> [--secunde 300] [--noapte-acord "<text>"]
#   python -I -X utf8 wa_jurnal.py marcheaza --cheie <uuid> --generatie <n> --stare dry_run_ok|sent|failed|incert [--rezultat <text>] [--ora <iso>] [--cheie-sursa <id>]
#   python -I -X utf8 wa_jurnal.py lista-alba
#   python -I -X utf8 wa_jurnal.py fir-deschide --contact <id> --cont owner|asistent --tema <t> [--acord <t>] [--acord-ref <t>] [--intrebare <t>] [--promisiuni <t>] [--termen <iso>]
# Iesirea: UN obiect JSON pe stdout; cod 0 = raspuns primit (chiar si {ok:false, cod:...}), 2 = argumente gresite, 3 = BD / conexiune.
import os, re, sys, json, uuid, hashlib, datetime, subprocess, argparse

CONTURI = ("owner", "asistent")
# conturile din scripturile vechi (WA_CONT) -> contul din BD; nimic altceva nu e acceptat
WA_CONT_SPRE_CONT = {"razvan": "owner", "milmoi": "asistent", "miloi": "asistent", "owner": "owner", "asistent": "asistent"}
RE_CHEIE_SURSA = re.compile(r"^[A-Za-z0-9_@.:=+/-]{6,200}$")
STARI_MARCARE = ("dry_run_ok", "expediere", "sent", "failed", "incert")
TIPURI = ("text", "poza", "document", "vocal", "video", "sticker", "altul")
UTC = datetime.timezone.utc


def cont_din_wa_cont(wa_cont):
    """WA_CONT din scripturile vechi (razvan / milmoi) -> contul din BD (owner / asistent); necunoscut = ValueError (fail-closed)."""
    c = WA_CONT_SPRE_CONT.get((wa_cont or "").strip().lower())
    if c is None: raise ValueError(f"WA_CONT necunoscut: {wa_cont!r} (razvan | milmoi)")
    return c


# ----------------------------------------------------------------------------------------------------------------------- ajutatoare pure
def norm_numar(p):
    """Aceeasi regula ca public.wa_norm_numar: doar cifre; 00 la inceput scos; 0 + 9 cifre = 4 + numar; valid ^[1-9][0-9]{7,14}$ altfel None."""
    d = re.sub(r"[^0-9]", "", p or "")
    if d.startswith("00"): c = d[2:]
    elif d.startswith("0") and len(d) == 10: c = "4" + d
    else: c = d
    return c if re.fullmatch(r"[1-9][0-9]{7,14}", c) else None


def text_canonic(p):
    """Aceeasi regula ca public.wa_text_canonic: CRLF / CR -> LF, albul ASCII de la sfarsit scos."""
    return re.sub(r"[ \t\n\r\f\v]+$", "", (p or "").replace("\r\n", "\n").replace("\r", "\n"))


def text_hash(p):
    """sha256 hex pe textul canonic, UTF-8 (= public.wa_text_hash)."""
    return hashlib.sha256(text_canonic(p).encode("utf-8")).hexdigest()


def _ultima_duminica(an, luna):
    d = datetime.date(an, luna, 31)
    return d - datetime.timedelta(days=(d.weekday() + 1) % 7)


def offset_bucuresti(dt):
    """Decalajul Europe/Bucharest (ore) pentru un moment aware: +3 intre ultima duminica din martie 01:00 UTC si ultima duminica din octombrie 01:00 UTC, altfel +2.
    Regula UE, fara tzdata (Python-ul de pe server nu are zoneinfo pentru Europe/Bucharest)."""
    if dt.tzinfo is None: raise ValueError("momentul trebuie sa fie aware (cu fus)")
    u = dt.astimezone(UTC); an = u.year
    start = datetime.datetime(an, 3, _ultima_duminica(an, 3).day, 1, 0, tzinfo=UTC)
    sfarsit = datetime.datetime(an, 10, _ultima_duminica(an, 10).day, 1, 0, tzinfo=UTC)
    return 3 if start <= u < sfarsit else 2


def ora_locala(dt):
    """Ora Romaniei (naiva) pentru un moment aware."""
    return dt.astimezone(UTC).replace(tzinfo=None) + datetime.timedelta(hours=offset_bucuresti(dt))


def e_noapte(dt):
    """Aceeasi regula ca public.wa_noapte: ora Romaniei in [22, 07)."""
    h = ora_locala(dt).hour
    return h >= 22 or h < 7


def moment_local_spre_aware(local_naiv):
    """Un moment citit din WhatsApp (ora Romaniei, naiv) -> aware. In ora duplicata de la trecerea la ora de iarna se ia prima aparitie (+3)."""
    for off in (3, 2):
        cand = (local_naiv - datetime.timedelta(hours=off)).replace(tzinfo=UTC)
        if offset_bucuresti(cand) == off: return cand
    return (local_naiv - datetime.timedelta(hours=2)).replace(tzinfo=UTC)


RE_PRE = re.compile(r"^\[(\d{1,2}):(\d{2}), (\d{1,2})[./](\d{1,2})[./](\d{4})\] (.*?):\s*$")


def ora_din_pre(pre, azi=None):
    """data-pre-plain-text „[HH:MM, ZZ.LL.AAAA] Nume: ” -> (moment aware, expeditor) sau (None, None). azi = pentru teste."""
    m = RE_PRE.match(pre or "")
    if not m: return None, None
    h, mi, z, l, a, exp = m.groups()
    try: local = datetime.datetime(int(a), int(l), int(z), int(h), int(mi))
    except ValueError: return None, None
    return moment_local_spre_aware(local), exp


def iso(dt):
    return dt.astimezone(UTC).isoformat().replace("+00:00", "Z") if dt is not None else None


def cheie_noua():
    return str(uuid.uuid4())


def e_uuid(s):
    try: return str(uuid.UUID(str(s))) == str(s).lower()
    except (ValueError, AttributeError, TypeError): return False


# ----------------------------------------------------------------------------------------------------------------------- baza de date
class EroareBaza(Exception):
    pass


TIPURI_SQL = {"uuid": "uuid", "text": "text", "bigint": "bigint", "int": "integer", "ts": "timestamptz", "jsonb": "jsonb", "bool": "boolean"}


def _val(v, tip):
    """Valoarea trimisa ca text catre BD (psql -v / parametru); None ramane None (NULL)."""
    if v is None: return None
    if tip == "jsonb": return json.dumps(v, ensure_ascii=False, separators=(",", ":"))
    if tip == "bool": return "true" if v else "false"
    if tip == "ts" and isinstance(v, datetime.datetime): return iso(v)
    return str(v)


class Baza:
    """Un apel = o functie wa.srv_* / public.wa_* cu argumente tipizate; raspunsul = valoarea JSON a primei coloane (jsonb) sau lista de randuri (jsonb_agg)."""

    def __init__(self, dsn=None, psql=None, driver=None):
        self.dsn = dsn or os.environ.get("WA_DB_DSN", "")
        if not self.dsn: raise EroareBaza("WA_DB_DSN lipseste (ex. postgresql://wa_colector@host:5432/postgres; parola din pgpass, nu in DSN)")
        if re.search(r"://[^/@]*:[^/@]*@", self.dsn): raise EroareBaza("WA_DB_DSN contine parola: scoate-o (pgpass / PGPASSFILE)")
        self.psql = psql or os.environ.get("WA_PSQL", "psql")
        self.driver = driver or self._alege_driver()

    def _alege_driver(self):
        for nume in ("psycopg", "psycopg2"):
            try:
                __import__(nume); return nume
            except ImportError: pass
        return "psql"

    def apel(self, functie, argumente):
        """argumente = [(valoare, tip), ...]; functie = 'wa.srv_x'. Intoarce JSON decodat."""
        if not re.fullmatch(r"(wa|public)\.[a-z_]+", functie): raise EroareBaza("nume de functie invalid")
        sql_val = "SELECT " + functie + "(" + ", ".join(f"%s::{TIPURI_SQL[t]}" for _, t in argumente) + ")::text AS r"
        if self.driver == "psql": return self._psql(functie, argumente)
        return self._psycopg(sql_val, [_val(v, t) for v, t in argumente])

    def set_json(self, functie):
        """Pentru functiile care intorc un set de randuri: jsonb_agg -> lista."""
        if not re.fullmatch(r"(wa|public)\.[a-z_]+", functie): raise EroareBaza("nume de functie invalid")
        sql = f"SELECT coalesce(jsonb_agg(to_jsonb(l)), '[]'::jsonb)::text AS r FROM {functie}() l"
        if self.driver == "psql": return self._psql_sql(sql, [])
        return self._psycopg(sql, [])

    def _psycopg(self, sql, params):
        mod = __import__(self.driver)
        try:
            with mod.connect(self.dsn, connect_timeout=10) as con:
                with con.cursor() as cur:
                    cur.execute(sql, params)
                    rand = cur.fetchone()
                con.commit()
        except Exception as e:  # driverul da exceptii proprii; textul lor nu contine parola (nu e in DSN)
            raise EroareBaza(f"BD: {type(e).__name__}: {str(e)[:300]}") from e
        return json.loads(rand[0]) if rand and rand[0] is not None else None

    def _psql(self, functie, argumente):
        nume = [f"a{i}" for i in range(len(argumente))]
        bucati = []
        for n, (v, t) in zip(nume, argumente):
            bucati.append(f"NULL::{TIPURI_SQL[t]}" if v is None else f":'{n}'::{TIPURI_SQL[t]}")
        sql = "SELECT " + functie + "(" + ", ".join(bucati) + ")::text"
        vars_ = []
        for n, (v, t) in zip(nume, argumente):
            if v is not None: vars_ += ["-v", f"{n}={_val(v, t)}"]
        return self._psql_sql(sql, vars_)

    def _psql_sql(self, sql, vars_):
        cmd = [self.psql, "-X", "-w", "-A", "-t", "-q", "-v", "ON_ERROR_STOP=1", "-d", self.dsn, *vars_, "-c", sql]
        try:
            p = subprocess.run(cmd, capture_output=True, text=True, encoding="utf-8", timeout=60)
        except (OSError, subprocess.TimeoutExpired) as e:
            raise EroareBaza(f"psql: {type(e).__name__}: {str(e)[:200]}") from e
        if p.returncode != 0: raise EroareBaza("psql: " + (p.stderr or "").strip()[:300])
        out = p.stdout.strip()
        return json.loads(out) if out else None


# ----------------------------------------------------------------------------------------------------------------------- jurnalul (apelurile)
def _cont(c):
    if c not in CONTURI: raise ValueError("contul trebuie sa fie owner sau asistent")
    return c


def lista_alba(baza):
    return baza.set_json("wa.srv_lista_alba")


def mesaje_scrie(baza, contact_id, cont, lot):
    """lot = lista de dict {cheie_sursa, directie, ora_mesaj (iso), tip?, text?, atasament_ref?}; validarea de forma se face si aici (L12: nimic tacit)."""
    if not isinstance(lot, list) or not lot or len(lot) > 500: raise ValueError("lotul e o lista de 1..500 mesaje")
    for i, m in enumerate(lot, 1):
        if not RE_CHEIE_SURSA.match(m.get("cheie_sursa") or ""): raise ValueError(f"mesajul {i}: cheie_sursa invalida")
        if m.get("directie") not in ("trimis", "primit"): raise ValueError(f"mesajul {i}: directie invalida")
        if m.get("tip", "text") not in TIPURI: raise ValueError(f"mesajul {i}: tip invalid")
        if not isinstance(m.get("ora_mesaj"), str): raise ValueError(f"mesajul {i}: ora_mesaj lipsa")
    return baza.apel("wa.srv_mesaje_scrie", [(int(contact_id), "bigint"), (_cont(cont), "text"), (lot, "jsonb")])


def colectare_stare(baza, contact_id, cont, reper_cheie, reusita, gol, rezultat):
    """Progresul (reperul = cheia celui mai nou mesaj PERSISTAT; ora o ia BD din mesaj). REPER_VECHI = apel intarziat, nimic schimbat."""
    return baza.apel("wa.srv_colectare_stare", [(int(contact_id), "bigint"), (_cont(cont), "text"), (reper_cheie, "text"),
                                                (bool(reusita), "bool"), (bool(gol), "bool"), ((rezultat or "")[:300] or None, "text")])


def lacate_expirate(baza):
    """Trimiterile cu lacatul expirat in 'expediere' devin incert (owner-ul verifica conversatia); colectorul o cheama la fiecare trecere."""
    return baza.apel("wa.srv_lacate_expirate", [(None, "ts")])


def trimitere_pune(baza, cheie, cont, contact_id, fir_id, text):
    if not e_uuid(cheie): raise ValueError("cheia trebuie sa fie UUID")
    return baza.apel("wa.srv_trimitere_pune", [(cheie, "uuid"), (_cont(cont), "text"), (int(contact_id), "bigint"), (None if fir_id is None else int(fir_id), "bigint"), (text_canonic(text), "text")])


def trimitere_preia(baza, cheie, executor, secunde=300, noapte_acord=None):
    if not e_uuid(cheie): raise ValueError("cheia trebuie sa fie UUID")
    return baza.apel("wa.srv_trimitere_preia", [(cheie, "uuid"), (executor, "text"), (int(secunde), "int"), (noapte_acord, "text"), (None, "ts")])


def trimitere_marcheaza(baza, cheie, generatie, stare, rezultat=None, ora_mesaj=None, cheie_sursa=None):
    if not e_uuid(cheie): raise ValueError("cheia trebuie sa fie UUID")
    if stare not in STARI_MARCARE: raise ValueError("starea trebuie sa fie dry_run_ok / sent / failed / incert")
    return baza.apel("wa.srv_trimitere_marcheaza", [(cheie, "uuid"), (int(generatie), "int"), (stare, "text"), ((rezultat or "")[:300] or None, "text"),
                                                    (ora_mesaj, "ts"), (cheie_sursa, "text")])


def fir_deschide(baza, contact_id, cont, tema, acord_text=None, acord_referinta=None, intrebare=None, promisiuni=None, termen=None):
    return baza.apel("wa.srv_fir_deschide", [(int(contact_id), "bigint"), (_cont(cont), "text"), (tema, "text"), (acord_text, "text"), (acord_referinta, "text"),
                                             (intrebare, "text"), (promisiuni, "text"), (termen, "ts")])


def fir_actualizeaza(baza, fir_id, versiune, patch):
    if not isinstance(patch, dict) or not patch: raise ValueError("patch-ul e un obiect cu cel putin o cheie")
    return baza.apel("wa.srv_fir_actualizeaza", [(int(fir_id), "bigint"), (int(versiune), "int"), (patch, "jsonb")])


def clasifica_rezultat_trimitere(cod_script, dupa_enter):
    """Codul scriptului de trimitere (wa_send) -> starea de marcat. Inainte de Enter: ABORT_* / REFUZ_* = 'failed' (determinist), DRY_RUN_OK = 'dry_run_ok'.
    Dupa Enter (dupa_enter=True): SENT_OK = 'sent'; ABORT_SEND_FAILED (semnul rosu al WhatsApp) = 'failed'; ORICE altceva (SENT_PENDING, timeout, exceptie) = 'incert' (L05)."""
    cod = (cod_script or "").strip()
    if dupa_enter:
        if cod == "SENT_OK" or cod.startswith("SENT_OK "): return "sent"
        if cod.startswith("ABORT_SEND_FAILED"): return "failed"
        return "incert"
    if cod == "DRY_RUN_OK" or cod.startswith("DRY_RUN_OK "): return "dry_run_ok"
    if cod.startswith(("ABORT_", "REFUZ_")): return "failed"
    return "incert"


# ----------------------------------------------------------------------------------------------------------------------- CLI
def _citeste_text(cale):
    with open(cale, encoding="utf-8") as f: return f.read()


def main(argv=None, baza_factory=None, out=None):
    out = out or sys.stdout
    ap = argparse.ArgumentParser(prog="wa_jurnal", description="Jurnalul WhatsApp in BD (20270209a)")
    sub = ap.add_subparsers(dest="cmd", required=True)
    sub.add_parser("cheie-noua")
    sub.add_parser("lista-alba")
    p = sub.add_parser("pune"); p.add_argument("--cheie", required=True); p.add_argument("--cont", required=True, choices=CONTURI); p.add_argument("--contact", required=True, type=int)
    p.add_argument("--fir", type=int); p.add_argument("--text-file", required=True)
    p = sub.add_parser("preia"); p.add_argument("--cheie", required=True); p.add_argument("--executor", required=True); p.add_argument("--secunde", type=int, default=300); p.add_argument("--noapte-acord")
    p = sub.add_parser("marcheaza"); p.add_argument("--cheie", required=True); p.add_argument("--generatie", required=True, type=int); p.add_argument("--stare", required=True, choices=STARI_MARCARE)
    p.add_argument("--rezultat"); p.add_argument("--ora"); p.add_argument("--cheie-sursa")
    p = sub.add_parser("fir-deschide"); p.add_argument("--contact", required=True, type=int); p.add_argument("--cont", required=True, choices=CONTURI); p.add_argument("--tema", required=True)
    p.add_argument("--acord"); p.add_argument("--acord-ref"); p.add_argument("--intrebare"); p.add_argument("--promisiuni"); p.add_argument("--termen")
    try: a = ap.parse_args(argv)
    except SystemExit: return 2
    if a.cmd == "cheie-noua":
        print(json.dumps({"ok": True, "cheie": cheie_noua()}), file=out); return 0
    try:
        baza = (baza_factory or Baza)()
        if a.cmd == "lista-alba": r = lista_alba(baza)
        elif a.cmd == "pune": r = trimitere_pune(baza, a.cheie, a.cont, a.contact, a.fir, _citeste_text(a.text_file))
        elif a.cmd == "preia": r = trimitere_preia(baza, a.cheie, a.executor, a.secunde, a.noapte_acord)
        elif a.cmd == "marcheaza": r = trimitere_marcheaza(baza, a.cheie, a.generatie, a.stare, a.rezultat, a.ora, a.cheie_sursa)
        else: r = fir_deschide(baza, a.contact, a.cont, a.tema, a.acord, a.acord_ref, a.intrebare, a.promisiuni, a.termen)
    except (ValueError, OSError) as e:
        print(json.dumps({"ok": False, "cod": "ARGUMENTE", "mesaj": str(e)[:300]}, ensure_ascii=False), file=out); return 2
    except EroareBaza as e:
        print(json.dumps({"ok": False, "cod": "BD", "mesaj": str(e)[:300]}, ensure_ascii=False), file=out); return 3
    print(json.dumps(r, ensure_ascii=False), file=out)
    return 0


if __name__ == "__main__":
    sys.exit(main())
