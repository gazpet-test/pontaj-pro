# Jurnalul WhatsApp in BD (migrarea 20270209a): modulul mic pe care il cheama scripturile de pe server (trimitere, citire, colector).
# Specificatia: docs/wa/CONTINUITATE_WHATSAPP.md. Fara secrete aici: conexiunea vine din WA_DB_DSN (forma URI, FARA parola) + pgpass (PGPASSFILE / implicit libpq).
#   Rolul de conectare: wa_colector (LOGIN, zero drepturi pe tabele; doar functiile wa.srv_*). Driverul: psycopg (v3) sau psycopg2 daca sunt instalate,
#   altfel psql (din PATH sau WA_PSQL): SQL-ul STATIC trimis pe stdin (`-f -`), fiecare valoare ca literal base64 decodat in BD
#   (convert_from(decode('<b64>', 'base64'), 'UTF8')): alfabetul base64 nu poate inchide literalul si nu contine ':' / '\', deci nu exista interpolare de text
#   in SQL si nici limita liniei de comanda (loturi de 500 x 20.000 de caractere).
# Protocolul trimiterii (L04 / L05): cheia durabila a intentiei (cheie_intentie, inainte de orice) -> pune -> preia (lacat + generatie) -> ciorna -> dry_run_ok ->
#   expediere (IMEDIAT inainte de Enter; DOAR cu raspuns ok:true) -> Enter -> sent | failed | incert. Fiecare pas cere raspunsul {ok: true}: orice refuz, timeout,
#   eroare de BD sau raspuns invalid OPRESTE trimiterea inainte de Enter. Dupa Enter nimic nu se mai reincearca: o exceptie / confirmare lipsa = incert;
#   owner-ul verifica conversatia si rezolva din ecran. Implementarea testata: trimite_protocol().
# Ce se citeste din WhatsApp e CONTINUT EXTERN: se stocheaza, nu se interpreteaza.
# Ajutatoarele pure (norm_numar, text_canonic, text_hash, e_noapte) au ACEEASI regula ca functiile SQL (public.wa_*); paritatea: supabase/tests/20270209a_wa_paritate.json.
# CLI (pentru scripturile shell / vechi):
#   python -I -X utf8 wa_jurnal.py cheie-noua
#   python -I -X utf8 wa_jurnal.py cheie-intentie --registru <dosar> --intentie <id stabil al intentiei>
#   python -I -X utf8 wa_jurnal.py pune --cheie <uuid> --cont owner|asistent --contact <id> [--fir <id>] --text-file <f>
#   python -I -X utf8 wa_jurnal.py preia --cheie <uuid> --executor <nume> [--secunde 300] [--noapte-acord "<text>"]
#   python -I -X utf8 wa_jurnal.py marcheaza --cheie <uuid> --generatie <n> --stare dry_run_ok|expediere|sent|failed|incert [--rezultat <text>] [--ora <iso>] [--cheie-sursa <id>]
#   python -I -X utf8 wa_jurnal.py lista-alba
#   python -I -X utf8 wa_jurnal.py fir-deschide --contact <id> --cont owner|asistent --tema <t> [--acord <t>] [--acord-ref <t>] [--intrebare <t>] [--promisiuni <t>] [--termen <iso>]
# Iesirea: UN obiect JSON pe stdout. Cod 0 = raspuns {ok: true} (sau lista albei / cheia); 1 = BD a raspuns {ok: false} (refuz, JSON-ul il descrie: OPRESTI);
#   2 = argumente gresite; 3 = BD / conexiune / raspuns invalid (NECUNOSCUT: nu se reincearca orbeste un pas cu efect, L05).
import os, re, sys, json, uuid, base64, hashlib, datetime, subprocess, argparse, urllib.parse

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
    """Aceeasi regula ca public.wa_text_canonic: CRLF / CR -> LF, albul ASCII de la sfarsit (spatiu, tab, LF, VT, FF, CR) scos."""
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
    """Un moment citit din WhatsApp (ora Romaniei, naiv) -> aware. In ora DUPLICATA de la trecerea la ora de iarna se ia prima aparitie (+3).
    O ora INEXISTENTA (saltul de primavara, ex. 29.03.2026 03:30) -> None: nu se fabrica alt moment; randul e numarat ca invalid (L17 / L12)."""
    for off in (3, 2):
        cand = (local_naiv - datetime.timedelta(hours=off)).replace(tzinfo=UTC)
        if offset_bucuresti(cand) == off: return cand
    return None


RE_PRE = re.compile(r"^\[(\d{1,2}):(\d{2}), (\d{1,2})[./](\d{1,2})[./](\d{4})\] (.*?):\s*$")


def ora_din_pre(pre, azi=None):
    """data-pre-plain-text „[HH:MM, ZZ.LL.AAAA] Nume: ” -> (moment aware, expeditor) sau (None, None) (forma / data / ora inexistenta). azi = pentru teste."""
    m = RE_PRE.match(pre or "")
    if not m: return None, None
    h, mi, z, l, a, exp = m.groups()
    try: local = datetime.datetime(int(a), int(l), int(z), int(h), int(mi))
    except ValueError: return None, None
    moment = moment_local_spre_aware(local)
    if moment is None: return None, None
    return moment, exp


def iso(dt):
    return dt.astimezone(UTC).isoformat().replace("+00:00", "Z") if dt is not None else None


def cheie_noua():
    return str(uuid.uuid4())


def e_uuid(s):
    try: return str(uuid.UUID(str(s))) == str(s).lower()
    except (ValueError, AttributeError, TypeError): return False


# ----------------------------------------------------------------------------------------------------------------------- cheia durabila a intentiei (L04 / L05)
def cheie_intentie(dosar, id_intentie):
    """UUID-ul DURABIL al unei intentii de trimitere: acelasi id_intentie -> aceeasi cheie, si dupa restart / crash (fara asta o reluare ar genera alta cheie
    si BD n-ar mai recunoaste intentia). Fisierul <sha256(id)>.json se publica ATOMIC (scris complet intr-un fisier temporar, fsync, apoi os.link care
    esueaza daca exista deja -> se citeste cel existent: doua procese pe aceeasi intentie primesc aceeasi cheie). Se cheama INAINTE de 'pune'.
    Un fisier existent ilizibil / cu alt id / fara UUID = ValueError (nu se regenereaza: o cheie noua ar putea dubla o trimitere deja facuta)."""
    if not isinstance(id_intentie, str) or not id_intentie.strip() or len(id_intentie) > 300 or re.search(r"[\x00-\x1f\x7f]", id_intentie):
        raise ValueError("id-ul intentiei e un text de 1..300 de caractere, fara caractere de control")
    if not dosar: raise ValueError("dosarul registrului de intentii lipseste (WA_REGISTRU_INTENTII)")
    os.makedirs(dosar, exist_ok=True)
    cale = os.path.join(dosar, hashlib.sha256(id_intentie.encode("utf-8")).hexdigest() + ".json")

    def citeste():
        with open(cale, encoding="utf-8") as f: d = json.load(f)
        if not isinstance(d, dict) or d.get("id_intentie") != id_intentie or not e_uuid(d.get("cheie")):
            raise ValueError(f"registrul intentiei e corupt sau al altei intentii: {cale} (verificare umana; nu se genereaza alta cheie)")
        return d["cheie"]

    if os.path.exists(cale): return citeste()
    cheie = cheie_noua()
    tmp = cale + f".{os.getpid()}.{uuid.uuid4().hex}.tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump({"id_intentie": id_intentie, "cheie": cheie, "creat_la": iso(datetime.datetime.now(UTC))}, f, ensure_ascii=False)
        f.flush(); os.fsync(f.fileno())
    try:
        os.link(tmp, cale)        # publicare atomica; FileExistsError = alt proces a castigat
    except FileExistsError:
        pass
    finally:
        try: os.unlink(tmp)
        except OSError: pass
    return citeste()


# ----------------------------------------------------------------------------------------------------------------------- exclusivitatea tab-ului WhatsApp
class LacatTab:
    """Exclusivitatea tab-ului WhatsApp al unui cont, OBLIGATORIE pentru toate uneltele care il folosesc (colectorul, trimiterea, citirea, descarcarea):
    fisierul <WA_LACAT_TAB_DIR>/wa_tab_<cont>.lock creat cu O_EXCL (pid, ora, unealta). Ocupat = RuntimeError('TAB_OCUPAT'); un lacat ramas de la un proces
    mort NU se sparge automat (verificare umana). Folosire: `with J.LacatTab.din_mediu("asistent", "wa_send"): ...`."""

    def __init__(self, dosar, cont, unealta="wa"):
        if not dosar: raise RuntimeError("LACAT_NECONFIGURAT: WA_LACAT_TAB_DIR lipseste (exclusivitatea tab-ului e obligatorie)")
        if cont not in CONTURI: raise ValueError("contul trebuie sa fie owner sau asistent")
        self.cale = os.path.join(dosar, f"wa_tab_{cont}.lock"); self.unealta = str(unealta)[:40]; self.luat = False

    @classmethod
    def din_mediu(cls, cont, unealta="wa"):
        return cls(os.environ.get("WA_LACAT_TAB_DIR", "").strip(), cont, unealta)

    def ia(self):
        os.makedirs(os.path.dirname(self.cale), exist_ok=True)
        try: fd = os.open(self.cale, os.O_WRONLY | os.O_CREAT | os.O_EXCL)
        except FileExistsError: raise RuntimeError(f"TAB_OCUPAT ({os.path.basename(self.cale)})") from None
        with os.fdopen(fd, "w", encoding="utf-8") as f:
            f.write(json.dumps({"pid": os.getpid(), "la": iso(datetime.datetime.now(UTC)), "unealta": self.unealta}))
        self.luat = True; return self

    def elibereaza(self):
        if self.luat:
            try: os.unlink(self.cale)
            except OSError: pass
            self.luat = False

    def __enter__(self): return self.ia()

    def __exit__(self, *a): self.elibereaza()


# ----------------------------------------------------------------------------------------------------------------------- baza de date
class EroareBaza(Exception):
    pass


TIPURI_SQL = {"uuid": "uuid", "text": "text", "bigint": "bigint", "int": "integer", "ts": "timestamptz", "jsonb": "jsonb", "bool": "boolean"}
PARAM_DSN_PERMISI = ("sslmode", "connect_timeout", "application_name")
RE_B64 = re.compile(r"^[A-Za-z0-9+/]*={0,2}$")


def valideaza_dsn(dsn):
    """WA_DB_DSN acceptat DOAR in forma URI postgresql://<rol>@<host>[:port]/<baza>[?sslmode=..&connect_timeout=..&application_name=..] (L10):
    fara parola in nicio forma (user:parola@, ?password=, chei codate %xx — cheile sunt decodate inainte de lista alba), fara forma cuvant=valoare (are spatii),
    fara mai multe host-uri, fara alti parametri (host / passfile / service / options ...). Altceva = EroareBaza, mesajul nu repeta DSN-ul."""
    if not isinstance(dsn, str) or not dsn: raise EroareBaza("WA_DB_DSN lipseste (ex. postgresql://wa_colector@host:5432/postgres; parola din pgpass)")
    if any(ord(ch) <= 32 or ord(ch) == 127 for ch in dsn):
        raise EroareBaza("WA_DB_DSN: doar forma URI postgresql://rol@host:port/baza (forma cuvant=valoare nu e acceptata)")
    try: u = urllib.parse.urlsplit(dsn)
    except ValueError: raise EroareBaza("WA_DB_DSN: URI invalid") from None
    if u.scheme not in ("postgresql", "postgres") or u.fragment: raise EroareBaza("WA_DB_DSN: doar forma URI postgresql://rol@host:port/baza")
    utilizator, aron, gazda = u.netloc.rpartition("@")
    if not aron: raise EroareBaza("WA_DB_DSN: rolul lipseste (postgresql://wa_colector@host...)")
    if ":" in utilizator or "%" in utilizator: raise EroareBaza("WA_DB_DSN contine parola (sau rol codat): scoate-o (pgpass / PGPASSFILE)")
    # rolul simplu, SAU forma pooler-ului Supabase (Supavisor) „<rol>.<ref proiect>” (ref = 20 de litere mici) — DOAR pentru wa_colector (colectorul) si
    # wa_cititor (urmarirea din ERP, 20270216a)
    if not (re.fullmatch(r"[a-z_][a-z0-9_]{0,62}", utilizator) or re.fullmatch(r"(wa_colector|wa_cititor)\.[a-z]{20}", utilizator)):
        raise EroareBaza("WA_DB_DSN: rol invalid")
    if not re.fullmatch(r"[A-Za-z0-9.\-]{1,253}(:[0-9]{1,5})?", gazda): raise EroareBaza("WA_DB_DSN: un singur host (nume / IPv4), port optional")
    if not re.fullmatch(r"/[A-Za-z0-9_]{1,63}", u.path or ""): raise EroareBaza("WA_DB_DSN: baza lipseste sau e invalida")
    if u.query:
        try: perechi = urllib.parse.parse_qsl(u.query, keep_blank_values=True, strict_parsing=True)
        except ValueError: raise EroareBaza("WA_DB_DSN: parametri invalizi") from None
        chei = [k for k, _ in perechi]
        if len(set(chei)) != len(chei): raise EroareBaza("WA_DB_DSN: parametru repetat")
        for k, v in perechi:
            if k not in PARAM_DSN_PERMISI: raise EroareBaza("WA_DB_DSN: parametru nepermis (doar " + ", ".join(PARAM_DSN_PERMISI) + "; parola NU)")
            if not re.fullmatch(r"[A-Za-z0-9_.\-]{1,64}", v): raise EroareBaza("WA_DB_DSN: valoare de parametru invalida")
    return dsn


def _val(v, tip):
    """Valoarea trimisa ca text catre BD (parametru / literal base64); None ramane None (NULL)."""
    if v is None: return None
    if tip == "jsonb": return json.dumps(v, ensure_ascii=False, separators=(",", ":"))
    if tip == "bool": return "true" if v else "false"
    if tip == "ts" and isinstance(v, datetime.datetime): return iso(v)
    return str(v)


def _verifica_functie(functie):
    if not isinstance(functie, str) or not re.fullmatch(r"(wa|public)\.[a-z_]+", functie): raise EroareBaza("nume de functie invalid")


def sql_apel_psql(functie, argumente):
    """SQL-ul STATIC pentru psql (stdin): fiecare valoare = convert_from(decode('<base64 UTF-8>', 'base64'), 'UTF8')::<tip>, NULL = NULL::<tip>.
    Nimic din valoare nu intra in SQL altfel decat ca base64 (verificat cu RE_B64 inainte), deci psql nu are ce interpola si BD nu are ce interpreta."""
    _verifica_functie(functie)
    bucati = []
    for v, t in argumente:
        if t not in TIPURI_SQL: raise EroareBaza("tip de argument necunoscut")
        if v is None: bucati.append(f"NULL::{TIPURI_SQL[t]}"); continue
        b = base64.b64encode(_val(v, t).encode("utf-8")).decode("ascii")
        if not RE_B64.match(b): raise EroareBaza("codare base64 neasteptata")
        bucati.append(f"convert_from(decode('{b}', 'base64'), 'UTF8')::{TIPURI_SQL[t]}")
    return "SELECT " + functie + "(" + ", ".join(bucati) + ")::text;\n"


def sql_set_json(functie):
    _verifica_functie(functie)
    return f"SELECT coalesce(jsonb_agg(to_jsonb(l)), '[]'::jsonb)::text AS r FROM {functie}() l;\n"


class Baza:
    """Un apel = o functie wa.srv_* / public.wa_* cu argumente tipizate; raspunsul = valoarea JSON a primei coloane (jsonb) sau lista de randuri (jsonb_agg)."""

    def __init__(self, dsn=None, psql=None, driver=None):
        self.dsn = valideaza_dsn(dsn if dsn is not None else os.environ.get("WA_DB_DSN", ""))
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
        _verifica_functie(functie)
        if self.driver == "psql": return self._psql_sql(sql_apel_psql(functie, argumente))
        sql_val = "SELECT " + functie + "(" + ", ".join(f"%s::{TIPURI_SQL[t]}" for _, t in argumente) + ")::text AS r"
        return self._psycopg(sql_val, [_val(v, t) for v, t in argumente])

    def set_json(self, functie):
        """Pentru functiile care intorc un set de randuri: jsonb_agg -> lista."""
        sql = sql_set_json(functie)
        if self.driver == "psql": return self._psql_sql(sql)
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
        return _decodeaza(rand[0] if rand else None)

    def _psql_sql(self, sql):
        """SQL-ul pe stdin (`-f -`): fara `-c` (care nu substituie variabile) si fara valori in argumentele procesului."""
        cmd = [self.psql, "-X", "-w", "-A", "-t", "-q", "-v", "ON_ERROR_STOP=1", "-d", self.dsn, "-f", "-"]
        env = dict(os.environ, PGCLIENTENCODING="UTF8", PGCONNECT_TIMEOUT=os.environ.get("PGCONNECT_TIMEOUT", "10"))
        try:
            p = subprocess.run(cmd, input=sql, capture_output=True, text=True, encoding="utf-8", timeout=120, env=env)
        except (OSError, subprocess.TimeoutExpired) as e:
            raise EroareBaza(f"psql: {type(e).__name__}") from e
        if p.returncode != 0: raise EroareBaza(f"psql (cod {p.returncode}): " + (p.stderr or "").strip()[:300])
        return _decodeaza(p.stdout.strip() or None)


def _decodeaza(text):
    if text is None: return None
    try: return json.loads(text)
    except ValueError as e: raise EroareBaza("raspuns BD invalid (nu e JSON)") from e


# ----------------------------------------------------------------------------------------------------------------------- jurnalul (apelurile)
def _cont(c):
    if c not in CONTURI: raise ValueError("contul trebuie sa fie owner sau asistent")
    return c


def lista_alba(baza):
    r = baza.set_json("wa.srv_lista_alba")
    if not isinstance(r, list): raise EroareBaza("lista alba: raspuns invalid")
    return r


def lista_colectare(baza):
    """Lista colectorului (20270216a): persoanele SI grupurile, cu tip, grup_jid si secunde_de_la_colectare (ceasul BD). Raspuns invalid = EroareBaza."""
    r = baza.set_json("wa.srv_lista_colectare")
    if not isinstance(r, list) or not all(isinstance(x, dict) and x.get("tip") in ("persoana", "grup") for x in r):
        raise EroareBaza("lista colectarii: raspuns invalid")
    return r


LIMITA_AUTOR = 100
RE_AUTOR_NUMAR = re.compile(r"^[1-9][0-9]{7,14}$")


def mesaje_scrie(baza, contact_id, cont, lot):
    """lot = lista de dict {cheie_sursa, directie, ora_mesaj (iso), tip?, text?, atasament_ref?, autor_nume?, autor_numar?}; validarea de forma se face si
    aici (L12: nimic tacit). Autorul (20270216a) e permis de BD DOAR pe mesajele primite ale unui grup (altfel MESAJ_INVALID, nimic scris)."""
    if not isinstance(lot, list) or not lot or len(lot) > 500: raise ValueError("lotul e o lista de 1..500 mesaje")
    for i, m in enumerate(lot, 1):
        if not RE_CHEIE_SURSA.match(m.get("cheie_sursa") or ""): raise ValueError(f"mesajul {i}: cheie_sursa invalida")
        if m.get("directie") not in ("trimis", "primit"): raise ValueError(f"mesajul {i}: directie invalida")
        if m.get("tip", "text") not in TIPURI: raise ValueError(f"mesajul {i}: tip invalid")
        if not isinstance(m.get("ora_mesaj"), str): raise ValueError(f"mesajul {i}: ora_mesaj lipsa")
        if len(m.get("text") or "") > 20000 or len(m.get("atasament_ref") or "") > 300: raise ValueError(f"mesajul {i}: text / atasament peste limita")
        an, anr = m.get("autor_nume"), m.get("autor_numar")
        if an is not None and (not isinstance(an, str) or len(an.strip()) > LIMITA_AUTOR or any(ord(ch) < 32 or ord(ch) == 127 for ch in an)):
            raise ValueError(f"mesajul {i}: autor_nume invalid")
        if anr is not None and not (isinstance(anr, str) and RE_AUTOR_NUMAR.match(anr)): raise ValueError(f"mesajul {i}: autor_numar invalid")
        if (an or anr) and m.get("directie") != "primit": raise ValueError(f"mesajul {i}: autorul doar pe mesajele primite")
    return baza.apel("wa.srv_mesaje_scrie", [(int(contact_id), "bigint"), (_cont(cont), "text"), (lot, "jsonb")])


def colectare_stare(baza, contact_id, cont, reper_cheie, reusita, gol, rezultat):
    """Progresul (reperul = cheia celui mai nou mesaj PERSISTAT; ora o ia BD din mesaj). REPER_VECHI = apel intarziat, nimic schimbat."""
    return baza.apel("wa.srv_colectare_stare", [(int(contact_id), "bigint"), (_cont(cont), "text"), (reper_cheie, "text"),
                                                (bool(reusita), "bool"), (bool(gol), "bool"), ((rezultat or "")[:300] or None, "text")])


def lacate_expirate(baza):
    """Trimiterile cu lacatul expirat in 'expediere' devin incert (owner-ul verifica conversatia); colectorul o cheama la fiecare trecere."""
    return baza.apel("wa.srv_lacate_expirate", [(None, "ts")])


# ----------------------------------------------------------------------------------------------------------------------- urmarirea din ERP (rolul wa_cititor)
def mesaje_noi(baza, din, dupa_id, limita=200):
    """Mesajele PRIMITE colectate de la `din` (datetime aware, cel mult 48 h in urma), cu id > dupa_id, cel mult `limita` (1..500), in ordinea id-ului:
    {ok, mesaje: [...], numar, mai_multe, acum}. Doar wa_cititor are EXECUTE (wa.cit_mesaje_noi, 20270216a)."""
    if not isinstance(din, datetime.datetime) or din.tzinfo is None: raise ValueError("din = datetime cu fus")
    if not isinstance(dupa_id, int) or isinstance(dupa_id, bool) or dupa_id < 0: raise ValueError("dupa_id = intreg >= 0")
    if not isinstance(limita, int) or isinstance(limita, bool) or not 1 <= limita <= 500: raise ValueError("limita = 1..500")
    return baza.apel("wa.cit_mesaje_noi", [(din, "ts"), (dupa_id, "bigint"), (limita, "int")])


def context_conversatie(baza, contact_id, cont, n=4):
    """Ultimele n (1..10) mesaje ale conversatiei, ambele directii, in ordine cronologica (textul taiat la 300): {ok, mesaje}. Doar wa_cititor (wa.cit_context)."""
    if not isinstance(n, int) or isinstance(n, bool) or not 1 <= n <= 10: raise ValueError("n = 1..10")
    return baza.apel("wa.cit_context", [(int(contact_id), "bigint"), (_cont(cont), "text"), (n, "int")])


def trimitere_pune(baza, cheie, cont, contact_id, fir_id, text):
    if not e_uuid(cheie): raise ValueError("cheia trebuie sa fie UUID")
    return baza.apel("wa.srv_trimitere_pune", [(cheie, "uuid"), (_cont(cont), "text"), (int(contact_id), "bigint"), (None if fir_id is None else int(fir_id), "bigint"), (text_canonic(text), "text")])


def trimitere_preia(baza, cheie, executor, secunde=300, noapte_acord=None):
    if not e_uuid(cheie): raise ValueError("cheia trebuie sa fie UUID")
    return baza.apel("wa.srv_trimitere_preia", [(cheie, "uuid"), (executor, "text"), (int(secunde), "int"), (noapte_acord, "text"), (None, "ts")])


def trimitere_marcheaza(baza, cheie, generatie, stare, rezultat=None, ora_mesaj=None, cheie_sursa=None):
    if not e_uuid(cheie): raise ValueError("cheia trebuie sa fie UUID")
    if stare not in STARI_MARCARE: raise ValueError("starea trebuie sa fie dry_run_ok / expediere / sent / failed / incert")
    return baza.apel("wa.srv_trimitere_marcheaza", [(cheie, "uuid"), (int(generatie), "int"), (stare, "text"), ((rezultat or "")[:300] or None, "text"),
                                                    (ora_mesaj, "ts"), (cheie_sursa, "text")])


def fir_deschide(baza, contact_id, cont, tema, acord_text=None, acord_referinta=None, intrebare=None, promisiuni=None, termen=None):
    return baza.apel("wa.srv_fir_deschide", [(int(contact_id), "bigint"), (_cont(cont), "text"), (tema, "text"), (acord_text, "text"), (acord_referinta, "text"),
                                             (intrebare, "text"), (promisiuni, "text"), (termen, "ts")])


def fir_actualizeaza(baza, fir_id, versiune, patch):
    if not isinstance(patch, dict) or not patch: raise ValueError("patch-ul e un obiect cu cel putin o cheie")
    return baza.apel("wa.srv_fir_actualizeaza", [(int(fir_id), "bigint"), (int(versiune), "int"), (patch, "jsonb")])


def _token(cod, nume):
    """cod == nume sau incepe cu „nume ” (token delimitat): ABORT_SEND_FAILED_UNKNOWN NU e ABORT_SEND_FAILED."""
    return cod == nume or cod.startswith(nume + " ")


def clasifica_rezultat_trimitere(cod_script, dupa_enter):
    """Codul scriptului de trimitere (wa_send) -> starea de marcat. Inainte de Enter: ABORT_* / REFUZ_* = 'failed' (nimic n-a plecat), DRY_RUN_OK = 'dry_run_ok'.
    Dupa Enter (dupa_enter=True): SENT_OK = 'sent'; ABORT_SEND_FAILED (semnul rosu al WhatsApp, token exact) = 'failed'; ORICE altceva (SENT_PENDING, coduri
    asemanatoare necunoscute, timeout, exceptie) = 'incert' (L05)."""
    cod = cod_script.strip() if isinstance(cod_script, str) else ""      # alt tip (None, numar, obiect) = cod necunoscut
    if dupa_enter:
        if _token(cod, "SENT_OK"): return "sent"
        if _token(cod, "ABORT_SEND_FAILED"): return "failed"
        return "incert"
    if _token(cod, "DRY_RUN_OK"): return "dry_run_ok"
    if cod.startswith(("ABORT_", "REFUZ_")): return "failed"
    return "incert"


def _e_ok(r):
    return isinstance(r, dict) and r.get("ok") is True


# ----------------------------------------------------------------------------------------------------------------------- protocolul trimiterii (testat)
def trimite_protocol(baza, cheie, cont, contact_id, fir_id, text, executor, ciorna, apasa_enter, confirmare, secunde=300, noapte_acord=None, log=None):
    """Executa protocolul complet pentru O intentie (cheia vine din cheie_intentie, durabila). Functiile browserului le da scriptul de trimitere:
      ciorna(preluare) -> cod (DRY_RUN_OK... / ABORT_... / REFUZ_...): deschide conversatia, verifica antetul, pune textul in caseta; NU apasa Enter;
      apasa_enter() -> None: singurul pas cu efect extern;
      confirmare() -> (cod, ora_iso | None, cheie_sursa | None): asteapta bifa / semnul rosu.
    Reguli: fiecare pas BD cere {ok: true}; altfel (refuz, EroareBaza, raspuns invalid) protocolul se OPRESTE inainte de Enter (rezultat 'oprit'). Enter se apasa
    o singura data, doar dupa 'expediere' confirmata. Dupa Enter nimic nu se reincearca: exceptie la Enter / la confirmare / cod necunoscut = 'incert'; o marcare
    finala esuata lasa trimiterea in 'expediere' (lacatul expira -> incert, owner-ul rezolva). Intoarce {rezultat, pas, enter_apasat, raspuns / detalii}."""
    log = log or (lambda s: None)

    def oprit(pas, raspuns=None, detalii=None):
        r = {"rezultat": "oprit", "pas": pas, "enter_apasat": False}
        if raspuns is not None: r["raspuns"] = raspuns
        if detalii: r["detalii"] = detalii
        log(json.dumps(r, ensure_ascii=False)[:500]); return r

    def bd(fn, *a):
        try: return fn(*a), None
        except (EroareBaza, ValueError) as e: return None, f"{type(e).__name__}: {str(e)[:200]}"

    r, err = bd(trimitere_pune, baza, cheie, cont, contact_id, fir_id, text)
    if err or not _e_ok(r): return oprit("pune", r, err)
    p, err = bd(trimitere_preia, baza, cheie, executor, secunde, noapte_acord)
    if err or not _e_ok(p): return oprit("preia", p, err)
    gen = p.get("generatie")
    if not isinstance(gen, int) or isinstance(gen, bool) or gen < 1: return oprit("preia", p, "generatie invalida in raspuns")
    if p.get("text") != text_canonic(text) or p.get("text_hash") != text_hash(text):
        m, _ = bd(trimitere_marcheaza, baza, cheie, gen, "failed", "ABORT_TEXT_DIFERIT (textul din BD nu e cel al intentiei)")
        return oprit("preia", p, "textul din BD difera de textul intentiei")
    try:
        cod = ciorna(p)
    except Exception as e:  # inainte de Enter nimic n-a plecat: failed determinist
        bd(trimitere_marcheaza, baza, cheie, gen, "failed", f"ABORT_EXCEPTIE_CIORNA ({type(e).__name__})")
        return oprit("ciorna", None, f"exceptie: {type(e).__name__}")
    stare = clasifica_rezultat_trimitere(cod, False)
    if stare != "dry_run_ok":
        # inainte de Enter nimic n-a plecat: orice cod diferit de DRY_RUN_OK (ABORT_* / REFUZ_* / necunoscut / alt tip) = failed determinist
        cod_txt = cod.strip()[:300] if isinstance(cod, str) and cod.strip() else "ABORT_COD_CIORNA_NECUNOSCUT"
        m, err = bd(trimitere_marcheaza, baza, cheie, gen, "failed", cod_txt)
        return oprit("ciorna", m, err or f"codul ciornei: {cod_txt[:120]}")
    m, err = bd(trimitere_marcheaza, baza, cheie, gen, "dry_run_ok", cod)
    if err or not _e_ok(m): return oprit("dry_run_ok", m, err)
    m, err = bd(trimitere_marcheaza, baza, cheie, gen, "expediere", None)
    if err or not _e_ok(m) or m.get("stare") != "expediere": return oprit("expediere", m, err or "expedierea nu e confirmata: NU se apasa Enter")
    # de aici efectul extern poate incepe: o singura apasare, fara reincercari
    try:
        apasa_enter()
    except Exception as e:
        m, err = bd(trimitere_marcheaza, baza, cheie, gen, "incert", f"EXCEPTIE_LA_ENTER ({type(e).__name__})")
        r = {"rezultat": "incert", "constatat": "incert", "pas": "enter", "enter_apasat": True, "detalii": f"exceptie la Enter: {type(e).__name__}",
             "marcare": "SALVATA" if (not err and _e_ok(m) and m.get("stare") == "incert") else "NESALVATA"}
        log(json.dumps(r, ensure_ascii=False)); return r
    # confirmarea: forma (cod text, ora / cheia sursei text sau None) validata in blocul protejat; orice abatere = incert (L05)
    try:
        conf = confirmare()
        if not isinstance(conf, (tuple, list)) or len(conf) != 3: raise TypeError("confirmarea nu e (cod, ora, cheie_sursa)")
        cod, ora, cheie_sursa = conf
        if not isinstance(cod, str): raise TypeError("codul confirmarii nu e text")
        if (ora is not None and not isinstance(ora, str)) or (cheie_sursa is not None and not isinstance(cheie_sursa, str)): raise TypeError("ora / cheia sursei nu sunt text")
        stare = clasifica_rezultat_trimitere(cod, True)
    except Exception as e:
        cod, ora, cheie_sursa, stare = f"CONFIRMARE_INVALIDA ({type(e).__name__})", None, None, "incert"
    m, err = bd(trimitere_marcheaza, baza, cheie, gen, stare, cod, ora if stare == "sent" else None, cheie_sursa if stare == "sent" else None)
    salvata = not err and _e_ok(m) and m.get("stare") == stare
    r = {"rezultat": stare, "constatat": stare, "pas": "confirmare", "enter_apasat": True, "cod": str(cod)[:120], "marcare": "SALVATA" if salvata else "NESALVATA"}
    if not salvata:
        # starea din BD NU e cea constatata (ramane 'expediere': lacatul expira -> incert la maturarea colectorului; owner-ul verifica conversatia).
        # Raportul e consecvent pentru ORICE constatare (sent / failed / incert): rezultat = incert, constatarea separat. NU se reapasa nimic.
        r["rezultat"] = "incert"
        r["detalii"] = err or ("raspuns: " + json.dumps(m, ensure_ascii=False)[:200])
    log(json.dumps(r, ensure_ascii=False)); return r


# ----------------------------------------------------------------------------------------------------------------------- CLI
def _citeste_text(cale):
    with open(cale, encoding="utf-8") as f: return f.read()


def main(argv=None, baza_factory=None, out=None):
    out = out or sys.stdout
    ap = argparse.ArgumentParser(prog="wa_jurnal", description="Jurnalul WhatsApp in BD (20270209a)")
    sub = ap.add_subparsers(dest="cmd", required=True)
    sub.add_parser("cheie-noua")
    p = sub.add_parser("cheie-intentie"); p.add_argument("--registru", default=os.environ.get("WA_REGISTRU_INTENTII")); p.add_argument("--intentie", required=True)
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
    if a.cmd == "cheie-intentie":
        try: print(json.dumps({"ok": True, "cheie": cheie_intentie(a.registru, a.intentie)}), file=out); return 0
        except (ValueError, OSError) as e:
            print(json.dumps({"ok": False, "cod": "REGISTRU", "mesaj": str(e)[:300]}, ensure_ascii=False), file=out); return 2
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
    if a.cmd == "lista-alba":
        print(json.dumps(r, ensure_ascii=False), file=out); return 0
    if not isinstance(r, dict) or not isinstance(r.get("ok"), bool):
        print(json.dumps({"ok": False, "cod": "RASPUNS_INVALID", "mesaj": "raspunsul BD nu are campul ok"}, ensure_ascii=False), file=out); return 3
    print(json.dumps(r, ensure_ascii=False), file=out)
    return 0 if r["ok"] is True else 1


if __name__ == "__main__":
    sys.exit(main())
