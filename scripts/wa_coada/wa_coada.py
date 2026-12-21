# Coada locala a mesajelor WhatsApp catre OWNER (pasul 1 al variantei "hibrid", decizia owner-ului 20.12.2026): fara cloud, fara BD de productie, fara AI.
# Specificatia si instalarea: scripts/wa_coada/README.md. Review-uri de baza: Rocky + Jakarinos 20.12.2026 (varianta hibrid).
#
# Ce face:
#   - o coada durabila SQLite (dosar_coada\coada.sqlite): cheie unica data|tip|destinatar|id_programare, textul EXACT (cu un cod scurt, ex. #D2012),
#     ora_tinta, expira_la, stare de_trimis / in_curs / trimis / esuat / incert, incercari, id de executie, jurnal (fara text);
#   - API mic (CLI): adauga (DOAR catre numarul owner-ului din configurarea serverului; orice alt destinatar = refuz), listeaza, stare, heartbeat;
#   - executorul (ruleaza; Task Scheduler la 5 minute prin wa_coada_executor.py): fara AI; refuza 22:00-07:00 ora Romaniei; revendicare atomica cu
#     termen (CAS pe stare + id de executie); trimite prin wa_send.py (lacatul tab-ului il ia wa_send, rol automat); trimis = SENT_OK confirmat in pagina;
#     mort / necunoscut dupa lansarea trimiterii = incert; incert -> se cauta codul in conversatia owner-ului (wa_citeste); gasit = trimis; absent DOVEDIT
#     (citirea acopera momentul de dinaintea primei lansari) -> cel mult O retrimitere marcata "(retrimis)", doar catre owner, doar neexpirat;
#     nu trimite expirate; verificarea de la 07:30 (sonda tab-ului, fara trimitere) si cea de la 08:15 (rezumatul zilei); paznicul (heartbeat-ul
#     coordonatoarei, supravegherile din fundal, lacatul tab-ului: doar anunta, nu sparge nimic); cel mult un anunt pe problema pe zi, nimic 22-07.
# Ce NU face: nu citeste raspunsuri ca instructiuni, nu trimite altcuiva decat owner-ului, nu sparge lacatul tab-ului, nu reporneste sesiuni, nu trimite mail
#   (in pasul 1 "mailul" = fisier in dosar_coada\mail_de_trimis\; vezi README), nu are secrete, nu scrie textul mesajelor in jurnale.
# CLI:
#   python -I -X utf8 wa_coada.py adauga --config <cfg> --tip rezumat|reamintire|alerta|mesaj --data AAAA-LL-ZZ --text-file <f>
#          [--ora-tinta "AAAA-LL-ZZ HH:MM"] [--expira "AAAA-LL-ZZ HH:MM"] [--id-programare <id>] [--destinatar <numar>] [--sursa <cine>]
#   python -I -X utf8 wa_coada.py listeaza --config <cfg> [--data AAAA-LL-ZZ] [--stare <s>] [--cu-text]
#   python -I -X utf8 wa_coada.py stare --config <cfg> (--cod <#X0000> | --cheie <cheie>)
#   python -I -X utf8 wa_coada.py heartbeat --config <cfg>                 (sesiunea coordonatoare: "sunt vie")
#   python -I -X utf8 wa_coada.py ruleaza --config <cfg> [--acum <ISO UTC>]   (o trecere a executorului; --acum doar in modurile uscat / test)
#   python -I -X utf8 wa_coada.py proba --config <cfg>                     (verifica configurarea si caile; nu trimite nimic)
# Iesirea CLI: UN obiect JSON pe stdout. Cod 0 = ok; 1 = refuz (JSON-ul il descrie); 2 = argumente / configurare.
# Orele de la tastatura sunt ora Romaniei ("AAAA-LL-ZZ HH:MM"); in coada se pastreaza UTC ISO (AAAA-LL-ZZTHH:MM:SSZ), comparabil ca text.
import os, re, sys, json, glob, uuid, sqlite3, hashlib, argparse, datetime, subprocess, contextlib, types

UTC = datetime.timezone.utc
STARI = ("de_trimis", "in_curs", "trimis", "esuat", "incert")
PASI = ("revendicat", "lansat", "verificare")
PREFIX_TIP = {"rezumat": "D", "reamintire": "R", "alerta": "A", "mesaj": "M"}
MODURI = ("productie", "uscat", "test")
MAX_TEXT = 3500
MAX_INCERCARI = 4                 # esecuri DOVEDITE inainte de Enter (ABORT_* din lista alba) -> apoi esuat
MAX_VERIFICARI = 3                # citiri neconcludente ale conversatiei pentru un incert -> apoi alerta pe mail
MAX_TRIMITERI_TRECERE = 6
CITIRE_N = 60                     # maximul acceptat de wa_citeste.py
EXPEDITOR_EU = "eu (milmoi)"      # forma din wa_comun.rand_info pentru mesajele proprii fara data-pre-plain-text
TEXT_REZUMAT_NEPLECAT = "Rezumatul de azi nu a plecat; verifica mailul."
MARCAJ_RETRIMIS = "(retrimis)"
RE_ID_PROG = re.compile(r"^[A-Za-z0-9_.:-]{1,64}$")
RE_PROBLEMA = re.compile(r"^[a-z0-9_]{1,40}$")
RE_DATA = re.compile(r"^[0-9]{4}-[0-9]{2}-[0-9]{2}$")
RE_LOCAL = re.compile(r"^([0-9]{4})-([0-9]{2})-([0-9]{2}) ([0-9]{2}):([0-9]{2})$")
# caractere de control + marcajele de directie (U+200E, U+200F, U+202A..U+202E, U+2066..U+2069), construite cu chr() ca sursa sa ramana ASCII
RE_CONTROL = re.compile("[" + "".join(re.escape(chr(c)) for c in list(range(0, 9)) + list(range(11, 32)) + [127, 0x200E, 0x200F]
                                      + list(range(0x202A, 0x202F)) + list(range(0x2066, 0x206A))) + "]")
RE_TOKEN_COD = re.compile(r"^[A-Z][A-Z0-9_]{2,60}")
FORMAT_ISO = "%Y-%m-%dT%H:%M:%SZ"
NO_WINDOW = 0x08000000
VERSIUNE_SCHEMA = 1
MARJA_COPIL_S = 300               # dupa lansare + termenul intern al uneltei + marja, wa_send s-a oprit sigur (gardianul wa_lacat, os._exit)
ABSENTE_PENTRU_RETRIMITERE = 2    # absenta trebuie vazuta pe doua treceri diferite inainte de (optionala) retrimitere


class Refuz(Exception):
    def __init__(self, cod, detalii=""):
        super().__init__(f"{cod}: {detalii}" if detalii else cod)
        self.cod, self.detalii = cod, detalii


class EroareConfig(Exception):
    pass


# ----------------------------------------------------------------------------------------------------------------------- timp (Europe/Bucharest fara tzdata)
def _ultima_duminica(an, luna):
    d = datetime.date(an, luna, 31)
    return d - datetime.timedelta(days=(d.weekday() + 1) % 7)


def offset_bucuresti(dt):
    """+3 intre ultima duminica din martie 01:00 UTC si ultima duminica din octombrie 01:00 UTC, altfel +2 (aceeasi regula ca wa_jurnal.offset_bucuresti;
    paritatea e testata). Python-ul de pe server nu are tzdata pentru Europe/Bucharest."""
    if dt.tzinfo is None: raise ValueError("momentul trebuie sa fie aware (cu fus)")
    u = dt.astimezone(UTC); an = u.year
    start = datetime.datetime(an, 3, _ultima_duminica(an, 3).day, 1, 0, tzinfo=UTC)
    sfarsit = datetime.datetime(an, 10, _ultima_duminica(an, 10).day, 1, 0, tzinfo=UTC)
    return 3 if start <= u < sfarsit else 2


def ora_locala(dt):
    return dt.astimezone(UTC).replace(tzinfo=None) + datetime.timedelta(hours=offset_bucuresti(dt))


def e_noapte(dt):
    """Ora Romaniei in [22:00, 07:00) = noapte: nu se trimite nimic, nu se anunta nimic (aceeasi regula ca wa_jurnal.e_noapte)."""
    h = ora_locala(dt).hour
    return h >= 22 or h < 7


def local_spre_utc(naiv):
    """Ora Romaniei (naiva) -> moment aware. Ora dublata (toamna) = prima aparitie; ora inexistenta (primavara) = None (nu se fabrica alt moment)."""
    for off in (3, 2):
        cand = (naiv - datetime.timedelta(hours=off)).replace(tzinfo=UTC)
        if offset_bucuresti(cand) == off: return cand
    return None


def iso(dt):
    return dt.astimezone(UTC).strftime(FORMAT_ISO)


def din_iso(s):
    return datetime.datetime.strptime(s, FORMAT_ISO).replace(tzinfo=UTC)


def acum_real():
    return datetime.datetime.now(UTC).replace(microsecond=0)


def parse_local(s):
    """'AAAA-LL-ZZ HH:MM' ora Romaniei -> moment UTC aware; forma gresita / ora inexistenta = ValueError."""
    m = RE_LOCAL.match((s or "").strip())
    if not m: raise ValueError(f"ora trebuie sa fie 'AAAA-LL-ZZ HH:MM' (ora Romaniei): {s!r}")
    naiv = datetime.datetime(*[int(x) for x in m.groups()])
    u = local_spre_utc(naiv)
    if u is None: raise ValueError(f"ora {s!r} nu exista (trecerea la ora de vara)")
    return u


def zi_locala(dt):
    return ora_locala(dt).date().isoformat()


def moment_local_al_zilei(data, hh, mm):
    return local_spre_utc(datetime.datetime.combine(datetime.date.fromisoformat(data), datetime.time(hh, mm)))


# ----------------------------------------------------------------------------------------------------------------------- texte si numere
def norm_numar(p):
    """Aceeasi regula ca wa_jurnal.norm_numar / public.wa_norm_numar (paritate testata): doar cifre; 00 scos; 0 + 9 cifre = 4 + numar; valid ^[1-9][0-9]{7,14}$."""
    d = re.sub(r"[^0-9]", "", p or "")
    if d.startswith("00"): c = d[2:]
    elif d.startswith("0") and len(d) == 10: c = "4" + d
    else: c = d
    return c if re.fullmatch(r"[1-9][0-9]{7,14}", c) else None


def text_canonic(p):
    return re.sub(r"[ \t\n\r\f\v]+$", "", (p or "").replace("\r\n", "\n").replace("\r", "\n"))


def sha(t):
    return hashlib.sha256(t.encode("utf-8")).hexdigest()


def token_cod(linie):
    """Primul token MAJUSCULE al unei linii de rezultat (ABORT_WRONG_CHAT (antet: ...) -> ABORT_WRONG_CHAT): in jurnale intra DOAR tokenul, nu numele / textele."""
    m = RE_TOKEN_COD.match((linie or "").strip())
    return m.group(0) if m else ("GOL" if not (linie or "").strip() else "NECUNOSCUT")


def _token(cod, nume):
    """cod == nume sau nume urmat de spatiu / ':' / '(' (REFUZ_NOAPTE: ...). ABORT_SEND_FAILED_UNKNOWN NU e ABORT_SEND_FAILED."""
    return cod == nume or (cod.startswith(nume) and cod[len(nume)] in " :(")


def transforma_ca_wa_send(t):
    """Aceeasi rescriere ca wa_send.py (liniile 29-31): strip, liste '- ' / '* ' -> '• ', numerotari '1. ' -> '1) '. Coada pastreaza textul DEJA
    rescris, deci textul din coada = textul pe care wa_send il tasteaza (rescrierea e idempotenta; paritatea e testata cu wa_send.py de pe server)."""
    t = t.strip()
    t = re.sub(r"(?m)^[ \t]*[-*][ \t]+", chr(0x2022) + " ", t)
    return re.sub(r"(?m)^([ \t]*)([0-9]+)\.[ \t]+", r"\1\2) ", t)


def norm_spatii(s):
    return " ".join((s or "").split())


def ultima_linie(text):
    for l in reversed((text or "").splitlines()):
        if l.strip(): return l.strip()
    return ""


def re_cod(cod):
    """Codul ca token intreg: #D2012 nu se potriveste in #D2012b sau #D20121."""
    return re.compile(r"(?<![0-9A-Za-z])" + re.escape(cod) + r"(?![0-9A-Za-z])")


# ----------------------------------------------------------------------------------------------------------------------- configurarea (locala, in afara repo-ului)
def _cale_abs(d, k, obligatorie=True):
    v = d.get(k)
    if v is None and not obligatorie: return None
    if not isinstance(v, str) or not os.path.isabs(v) or v.startswith("\\\\"): raise EroareConfig(f"{k}: cale absoluta locala obligatorie")
    return v


def _int(d, k, implicit, mn, mx):
    v = d.get(k, implicit)
    if not isinstance(v, int) or isinstance(v, bool) or not (mn <= v <= mx): raise EroareConfig(f"{k}: intreg intre {mn} si {mx}")
    return v


def incarca_config(cale):
    try:
        with open(cale, encoding="utf-8") as f: d = json.load(f)
    except (OSError, ValueError) as e:
        raise EroareConfig(f"configurarea nu se poate citi: {type(e).__name__}") from None
    if not isinstance(d, dict) or d.get("versiune") != 1: raise EroareConfig("configurarea trebuie sa fie un obiect cu versiune = 1")
    c = types.SimpleNamespace()
    c.cale = cale
    c.mod = d.get("mod")
    if c.mod not in MODURI: raise EroareConfig(f"mod: unul din {MODURI}")
    c.owner = norm_numar(str(d.get("owner_numar", "")))
    if c.owner is None: raise EroareConfig("owner_numar lipsa sau invalid")
    c.dosar = _cale_abs(d, "dosar_coada")
    # proba uscata si productia nu pot folosi aceeasi coada (o proba ar marca "trimis" un mesaj real): dosarul probei contine "proba", al productiei nu
    proba = "proba" in os.path.basename(os.path.normpath(c.dosar)).lower()
    if c.mod == "uscat" and not proba: raise EroareConfig("mod uscat: dosar_coada trebuie sa fie un dosar de proba (numele contine 'proba')")
    if c.mod == "productie" and proba: raise EroareConfig("mod productie: dosar_coada nu poate fi un dosar de proba")
    c.retrimitere_automata = d.get("retrimitere_automata", False) is True
    c.python = _cale_abs(d, "python")
    c.wa_send = _cale_abs(d, "wa_send")
    c.trimite = _cale_abs(d, "wa_coada_trimite")     # lansatorul cu verificarea sincrona la Enter (wa_coada_trimite.py)
    c.wa_citeste = _cale_abs(d, "wa_citeste")
    c.sonda = _cale_abs(d, "sonda", obligatorie=False)
    c.wa_cont = d.get("wa_cont")
    if c.wa_cont != "milmoi": raise EroareConfig("wa_cont: doar 'milmoi' (contul asistentului trimite catre owner)")
    if c.mod == "test":   # garda: modul de test (ore injectate, opriri simulate) nu poate rula cu uneltele reale
        for k in ("wa_send", "wa_citeste", "sonda"):
            v = getattr(c, k)
            if v is not None and not os.path.basename(v).startswith("fals_"): raise EroareConfig(f"mod test: {k} trebuie sa fie o unealta falsa (fals_*.py)")
    ep = d.get("expeditor_propriu", [])
    if not isinstance(ep, list) or not all(isinstance(x, str) and x.strip() and ":" not in x for x in ep): raise EroareConfig("expeditor_propriu: lista de nume")
    c.expeditor_propriu = [" ".join(x.split()) for x in ep] + [EXPEDITOR_EU]
    c.termen_trimitere_s = _int(d, "termen_trimitere_s", 300, 20, 900)
    c.termen_citire_s = _int(d, "termen_citire_s", 200, 20, 600)
    c.termen_sonda_s = _int(d, "termen_sonda_s", 120, 10, 600)
    c.verificare_0730 = d.get("verificare_0730", False) is True
    c.verificare_0815 = d.get("verificare_0815", False) is True
    if c.verificare_0730 and c.sonda is None: raise EroareConfig("verificare_0730 cere calea sondei")
    hb = d.get("heartbeat")
    c.heartbeat = None
    if hb is not None:
        if not isinstance(hb, dict): raise EroareConfig("heartbeat: obiect")
        c.heartbeat = types.SimpleNamespace(max_minute=_int(hb, "max_minute", 180, 15, 1440), de_la=_int(hb, "de_la_ora", 8, 7, 21),
                                            pana_la=_int(hb, "pana_la_ora", 21, 8, 22))
    c.supravegheri = []
    for s in d.get("supravegheri", []) or []:
        if not isinstance(s, dict) or not isinstance(s.get("nume"), str) or not RE_PROBLEMA.match(s["nume"]): raise EroareConfig("supravegheri: nume [a-z0-9_]")
        fis = s.get("fisiere")
        if not isinstance(fis, str) or not os.path.isabs(fis): raise EroareConfig("supravegheri: fisiere = tipar absolut")
        c.supravegheri.append(types.SimpleNamespace(nume=s["nume"], fisiere=fis, max_minute=_int(s, "max_minute", 75, 5, 1440),
                                                    de_la=_int(s, "de_la_ora", 8, 7, 21), pana_la=_int(s, "pana_la_ora", 21, 8, 22)))
    c.lacat_tab = _cale_abs(d, "lacat_tab", obligatorie=False)
    c.lacat_max_minute = _int(d, "lacat_max_minute", 20, 5, 600)
    return c


# ----------------------------------------------------------------------------------------------------------------------- coada (SQLite)
SCHEMA = """
CREATE TABLE IF NOT EXISTS mesaje(
  id INTEGER PRIMARY KEY,
  cheie TEXT NOT NULL UNIQUE,
  data TEXT NOT NULL CHECK (data GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
  tip TEXT NOT NULL CHECK (tip IN ('rezumat','reamintire','alerta','mesaj')),
  destinatar TEXT NOT NULL,
  id_programare TEXT NOT NULL DEFAULT '',
  cod TEXT NOT NULL UNIQUE,
  text TEXT NOT NULL,
  text_sha TEXT NOT NULL,
  text_baza_sha TEXT NOT NULL,
  ora_tinta TEXT NOT NULL,
  expira_la TEXT NOT NULL,
  stare TEXT NOT NULL CHECK (stare IN ('de_trimis','in_curs','trimis','esuat','incert')),
  pas TEXT CHECK (pas IS NULL OR pas IN ('revendicat','lansat','verificare')),
  incercari INTEGER NOT NULL DEFAULT 0,
  verificari INTEGER NOT NULL DEFAULT 0,
  absente INTEGER NOT NULL DEFAULT 0,
  retrimis INTEGER NOT NULL DEFAULT 0 CHECK (retrimis IN (0,1)),
  simulat INTEGER NOT NULL DEFAULT 0 CHECK (simulat IN (0,1)),
  executie_id TEXT, termen_revendicare TEXT, exec_pid INTEGER, exec_creat INTEGER,
  copil_pid INTEGER, copil_creat INTEGER, copil_iesire TEXT, copil_reluat INTEGER NOT NULL DEFAULT 0,
  lansat_la TEXT, prima_lansare TEXT,
  incert_vreodata INTEGER NOT NULL DEFAULT 0 CHECK (incert_vreodata IN (0,1)),
  rezultat TEXT, sursa TEXT NOT NULL DEFAULT '',
  creat_la TEXT NOT NULL, actualizat_la TEXT NOT NULL,
  CHECK ((stare = 'in_curs') = (pas IS NOT NULL)),
  CHECK (stare <> 'in_curs' OR (executie_id IS NOT NULL AND termen_revendicare IS NOT NULL))
);
CREATE TABLE IF NOT EXISTS jurnal(
  id INTEGER PRIMARY KEY, mesaj_id INTEGER, la TEXT NOT NULL, executie_id TEXT, eveniment TEXT NOT NULL, detalii TEXT
);
CREATE TABLE IF NOT EXISTS verificari(
  data TEXT NOT NULL, tip TEXT NOT NULL, stare TEXT NOT NULL, incercari INTEGER NOT NULL DEFAULT 0, la TEXT NOT NULL, PRIMARY KEY (data, tip)
);
CREATE TABLE IF NOT EXISTS meta(cheie TEXT PRIMARY KEY, valoare TEXT NOT NULL);
"""
FEL_COADA = {"productie": "productie", "uscat": "proba", "test": "test"}


class Coada:
    def __init__(self, dosar, fel=None):
        """fel = felul cozii ('productie' / 'proba' / 'test'), scris in BAZA la creare si verificat la fiecare deschidere: o configurare de proba nu
        poate deschide coada de productie nici printr-o alta cale (junction, link, alt nume) spre acelasi fisier. fel=None = doar citire (listeaza)."""
        os.makedirs(dosar, exist_ok=True)
        for sub in ("lucru", "jurnal", "mail_de_trimis"): os.makedirs(os.path.join(dosar, sub), exist_ok=True)
        self.dosar = dosar
        self.db = sqlite3.connect(os.path.join(dosar, "coada.sqlite"), timeout=20, isolation_level=None)
        self.db.row_factory = sqlite3.Row
        self.db.execute("PRAGMA synchronous=FULL")
        self.db.execute("PRAGMA foreign_keys=ON")
        v = self.db.execute("PRAGMA user_version").fetchone()[0]
        if v not in (0, VERSIUNE_SCHEMA): self.db.close(); raise EroareConfig(f"coada are schema {v}, codul cere {VERSIUNE_SCHEMA} (verificare umana)")
        self.db.executescript(SCHEMA)
        if v == 0: self.db.execute(f"PRAGMA user_version = {VERSIUNE_SCHEMA}")
        if fel is not None:
            with self.tx() as db:
                r = db.execute("SELECT valoare FROM meta WHERE cheie = 'fel'").fetchone()
                if r is None: db.execute("INSERT INTO meta(cheie, valoare) VALUES ('fel', ?)", (fel,))
            if r is not None and r["valoare"] != fel:
                self.db.close(); raise EroareConfig(f"coada din {dosar} e de tip '{r['valoare']}', configurarea cere '{fel}' (proba si productia nu se amesteca)")

    @contextlib.contextmanager
    def tx(self):
        """Tranzactie scurta cu lacat de scriere luat de la inceput (BEGIN IMMEDIATE): citirea + CAS-ul se decid sub acelasi lacat.
        Niciodata o tranzactie deschisa cat ruleaza wa_send / wa_citeste."""
        self.db.execute("BEGIN IMMEDIATE")
        try:
            yield self.db
        except BaseException:
            self.db.execute("ROLLBACK"); raise
        else:
            self.db.execute("COMMIT")

    def jurnal(self, eveniment, mesaj_id=None, executie_id=None, acum=None, **detalii):
        """Jurnalul cozii: evenimente si coduri, FARA textul mesajelor (detaliile sunt tokenuri / numere)."""
        self.db.execute("INSERT INTO jurnal(mesaj_id, la, executie_id, eveniment, detalii) VALUES (?,?,?,?,?)",
                        (mesaj_id, iso(acum or acum_real()), executie_id, eveniment, json.dumps(detalii, ensure_ascii=True) if detalii else None))

    def rand(self, id_):
        return self.db.execute("SELECT * FROM mesaje WHERE id = ?", (id_,)).fetchone()

    def inchide(self):
        try: self.db.close()
        except Exception: pass


def _cheie(data, tip, destinatar, id_prog):
    return f"{data}|{tip}|{destinatar}|{id_prog}"


def adauga(cfg, coada, tip, data, text, ora_tinta=None, expira=None, id_programare="", destinatar=None, sursa="", acum=None):
    """Pune un mesaj in coada. Destinatarul = DOAR owner-ul din configurare (altul = Refuz REFUZ_DESTINATAR, nimic scris). Idempotent pe cheie:
    aceeasi cheie + acelasi text = randul existent (existent=True); aceeasi cheie + alt text = Refuz REFUZ_CHEIE_ALT_TEXT (L04).
    Coada oprita (OPRIT) = Refuz REFUZ_OPRIT. Rezumatul unei zile pentru care 08:15 a trimis deja rezerva = Refuz REFUZ_REZERVA_TRIMISA."""
    v = _valideaza(cfg, tip, data, text, ora_tinta, expira, id_programare, destinatar, acum or acum_real())
    with coada.tx() as db:
        return _insereaza(coada, db, v, sursa)


def _valideaza(cfg, tip, data, text, ora_tinta, expira, id_programare, destinatar, acum):
    """Validarile adaugarii (fara BD). Textul se pastreaza rescris exact ca wa_send (transforma_ca_wa_send): ce e in coada = ce se tasteaza."""
    dest = cfg.owner if destinatar is None else norm_numar(str(destinatar))
    if dest != cfg.owner: raise Refuz("REFUZ_DESTINATAR", "coada trimite automat doar catre owner (numarul din configurarea serverului)")
    if tip not in PREFIX_TIP: raise Refuz("REFUZ_TIP", f"tip: {sorted(PREFIX_TIP)}")
    if not isinstance(data, str) or not RE_DATA.match(data): raise Refuz("REFUZ_DATA", "AAAA-LL-ZZ")
    try: datetime.date.fromisoformat(data)
    except ValueError: raise Refuz("REFUZ_DATA", "data inexistenta") from None
    id_programare = id_programare or ""
    if tip == "reamintire" and not RE_ID_PROG.match(id_programare): raise Refuz("REFUZ_ID_PROGRAMARE", "reamintirea cere --id-programare [A-Za-z0-9_.:-]{1,64}")
    if tip == "rezumat" and id_programare: raise Refuz("REFUZ_ID_PROGRAMARE", "rezumatul e unul pe zi (fara id de programare)")
    if id_programare and not RE_ID_PROG.match(id_programare): raise Refuz("REFUZ_ID_PROGRAMARE", "[A-Za-z0-9_.:-]{1,64}")
    t = transforma_ca_wa_send(text_canonic(text if isinstance(text, str) else ""))
    if not t.strip(): raise Refuz("REFUZ_TEXT_GOL")
    if RE_CONTROL.search(t): raise Refuz("REFUZ_TEXT_CONTROL", "caractere de control / de directie in text")
    if len(t) > MAX_TEXT: raise Refuz("REFUZ_TEXT_LUNG", f"maxim {MAX_TEXT} caractere")
    try:
        # implicit: acum, dar nu inainte de ziua mesajului la 07:00 (un rezumat de maine pus aseara NU pleaca aseara)
        tinta = parse_local(ora_tinta) if ora_tinta else max(acum, moment_local_al_zilei(data, 7, 0))
        if expira: exp = parse_local(expira)
        elif tip == "rezumat": exp = moment_local_al_zilei(data, 11, 0)
        else: exp = moment_local_al_zilei(zi_locala(tinta), 22, 0)
    except ValueError as e:
        raise Refuz("REFUZ_ORA", str(e)) from None
    if exp is None: raise Refuz("REFUZ_ORA", "expira_la nu se poate calcula")
    if exp <= acum: raise Refuz("REFUZ_EXPIRAT", "expira_la e deja trecuta")
    if exp <= tinta: raise Refuz("REFUZ_ORA", "expira_la trebuie sa fie dupa ora_tinta")
    return types.SimpleNamespace(tip=tip, data=data, dest=dest, id_programare=id_programare, text=t, tinta=tinta, exp=exp, acum=acum)


def _insereaza(coada, db, v, sursa):
    """Partea cu BD a adaugarii, IN tranzactia apelantului (BEGIN IMMEDIATE): idempotenta pe cheie, codul unic, regula rezervei de la 08:15."""
    # OPRIT reverificat SUB lacatul de scriere: arhivarea (wa_coada.py arhiveaza) pune OPRIT, apoi ia acelasi lacat ca bariera; orice scriere care a
    # trecut de bariera vede OPRIT, deci nimic nu intra in coada dupa arhiva
    if os.path.exists(os.path.join(coada.dosar, "OPRIT")): raise Refuz("REFUZ_OPRIT", "coada e oprita (fisierul OPRIT)")
    cheie = _cheie(v.data, v.tip, v.dest, v.id_programare)
    baza_sha = sha(v.text)
    ex = db.execute("SELECT * FROM mesaje WHERE cheie = ?", (cheie,)).fetchone()
    if ex is not None:
        if ex["text_baza_sha"] != baza_sha: raise Refuz("REFUZ_CHEIE_ALT_TEXT", "aceeasi cheie exista deja cu alt text")
        return {"ok": True, "existent": True, "id": ex["id"], "cheie": cheie, "cod": ex["cod"], "stare": ex["stare"]}
    if v.tip == "rezumat":
        r = db.execute("SELECT stare FROM verificari WHERE data = ? AND tip = '0815'", (v.data,)).fetchone()
        if r is not None and r["stare"] == "rezerva":
            raise Refuz("REFUZ_REZERVA_TRIMISA", "la 08:15 rezumatul lipsea si owner-ul a primit deja mesajul de rezerva")
    baza_cod = f"#{PREFIX_TIP[v.tip]}{v.data[8:10]}{v.data[5:7]}"
    cod = None
    for suf in [""] + [chr(c) for c in range(ord("b"), ord("z") + 1)]:
        if db.execute("SELECT 1 FROM mesaje WHERE cod = ?", (baza_cod + suf,)).fetchone() is None: cod = baza_cod + suf; break
    if cod is None: raise Refuz("REFUZ_CODURI_EPUIZATE", "prea multe mesaje de acelasi tip in aceeasi zi")
    final = f"{cod} {v.text}"
    cur = db.execute("""INSERT INTO mesaje(cheie, data, tip, destinatar, id_programare, cod, text, text_sha, text_baza_sha, ora_tinta, expira_la,
                        stare, sursa, creat_la, actualizat_la) VALUES (?,?,?,?,?,?,?,?,?,?,?,'de_trimis',?,?,?)""",
                     (cheie, v.data, v.tip, v.dest, v.id_programare, cod, final, sha(final), baza_sha, iso(v.tinta), iso(v.exp), (sursa or "")[:60],
                      iso(v.acum), iso(v.acum)))
    coada.jurnal("adaugat", cur.lastrowid, acum=v.acum, tip=v.tip, cod=cod)
    return {"ok": True, "existent": False, "id": cur.lastrowid, "cheie": cheie, "cod": cod, "stare": "de_trimis",
            "ora_tinta": iso(v.tinta), "expira_la": iso(v.exp)}


# ----------------------------------------------------------------------------------------------------------------------- procese (Windows)
if os.name == "nt":
    import ctypes
    from ctypes import wintypes
    _k = ctypes.WinDLL("kernel32", use_last_error=True)
    _k.OpenProcess.restype = wintypes.HANDLE; _k.OpenProcess.argtypes = (wintypes.DWORD, wintypes.BOOL, wintypes.DWORD)
    _k.CloseHandle.argtypes = (wintypes.HANDLE,)
    _k.GetExitCodeProcess.argtypes = (wintypes.HANDLE, ctypes.POINTER(wintypes.DWORD))
    _k.GetProcessTimes.argtypes = (wintypes.HANDLE,) + (ctypes.POINTER(wintypes.FILETIME),) * 4
    _k.TerminateProcess.argtypes = (wintypes.HANDLE, wintypes.UINT)
    _k.WaitForSingleObject.argtypes = (wintypes.HANDLE, wintypes.DWORD); _k.WaitForSingleObject.restype = wintypes.DWORD


def _proces(pid):
    """('viu' | 'mort' | 'necunoscut', ora_crearii FILETIME | None). 'mort' = pid inexistent sau proces iesit."""
    if os.name != "nt" or not isinstance(pid, int) or pid <= 0: return "necunoscut", None
    h = _k.OpenProcess(0x1000, False, pid)        # QUERY_LIMITED_INFORMATION
    if not h:
        return ("mort" if ctypes.get_last_error() == 87 else "necunoscut"), None
    try:
        cod = wintypes.DWORD()
        if not _k.GetExitCodeProcess(h, ctypes.byref(cod)): return "necunoscut", None
        c, e, kk, u = wintypes.FILETIME(), wintypes.FILETIME(), wintypes.FILETIME(), wintypes.FILETIME()
        creat = ((c.dwHighDateTime << 32) | c.dwLowDateTime) if _k.GetProcessTimes(h, ctypes.byref(c), ctypes.byref(e), ctypes.byref(kk), ctypes.byref(u)) else None
        return ("mort" if cod.value != 259 else "viu"), creat
    finally:
        _k.CloseHandle(h)


def creare_proces(pid):
    return _proces(pid)[1]


CREATE_SUSPENDED = 0x00000004


def reia_proces(popen):
    """Porneste firul unui proces creat suspendat (NtResumeProcess pe handle-ul Popen). True = reluat."""
    if os.name != "nt": return False
    try:
        nt = ctypes.WinDLL("ntdll"); nt.NtResumeProcess.argtypes = (wintypes.HANDLE,); nt.NtResumeProcess.restype = ctypes.c_long
        return nt.NtResumeProcess(wintypes.HANDLE(int(popen._handle))) == 0
    except Exception:
        return False


def opreste_proces(pid, creat):
    """TerminateProcess DOAR pe procesul cu acest pid SI aceasta ora a crearii (identitatea). True = oprit (sau deja iesit)."""
    if os.name != "nt" or not isinstance(pid, int) or creat is None: return False
    h = _k.OpenProcess(0x0001 | 0x1000 | 0x100000, False, pid)   # TERMINATE | QUERY_LIMITED | SYNCHRONIZE
    if not h: return ctypes.get_last_error() == 87
    try:
        c, e, kk, u = wintypes.FILETIME(), wintypes.FILETIME(), wintypes.FILETIME(), wintypes.FILETIME()
        if not _k.GetProcessTimes(h, ctypes.byref(c), ctypes.byref(e), ctypes.byref(kk), ctypes.byref(u)): return False
        if ((c.dwHighDateTime << 32) | c.dwLowDateTime) != creat: return True          # pid refolosit: procesul nostru nu mai exista
        _k.TerminateProcess(h, 1)
        return _k.WaitForSingleObject(h, 10000) == 0
    finally:
        _k.CloseHandle(h)


def proces_stare(pid, creat):
    """Identitatea = pid + ora crearii: 'viu' doar daca procesul exista si are aceeasi ora a crearii; pid refolosit (alta ora) = 'mort'; altfel 'necunoscut'."""
    if not isinstance(pid, int) or pid <= 0: return "necunoscut"
    s, c = _proces(pid)
    if s == "mort": return "mort"
    if s == "viu":
        if creat is not None and c is not None: return "viu" if c == creat else "mort"
        return "necunoscut"
    return "necunoscut"


@contextlib.contextmanager
def lacat_executor(dosar):
    """O singura trecere a executorului odata (msvcrt, fara asteptare). Sistemul il elibereaza cand procesul moare."""
    import msvcrt
    f = open(os.path.join(dosar, "executor.lock"), "a+b")
    try:
        f.seek(0)
        try: msvcrt.locking(f.fileno(), msvcrt.LK_NBLCK, 1)
        except OSError:
            yield False; return
        try: yield True
        finally:
            try: f.seek(0); msvcrt.locking(f.fileno(), msvcrt.LK_UNLCK, 1)
            except OSError: pass
    finally:
        f.close()


def scrie_atomic(cale, continut):
    tmp = f"{cale}.{os.getpid()}.{uuid.uuid4().hex}.tmp"
    with open(tmp, "w", encoding="utf-8", newline="\n") as f:
        f.write(continut); f.flush(); os.fsync(f.fileno())
    os.replace(tmp, cale)


# ----------------------------------------------------------------------------------------------------------------------- rezultatele uneltelor
COD_TAB = ("ABORT_TAB_OCUPAT", "PAUZA_MANUAL", "REFUZ_NOAPTE", "ABORT_LACAT_MENTENANTA", "ABORT_COADA_OPRITA")
# coduri din wa_send.py tiparite DOAR inainte de Enter (nimic trimis); lista ALBA: orice alt cod = incert
COD_INAINTE = ("ABORT_CONT_LIPSA", "ABORT_CONT_NECUNOSCUT", "ABORT_EMPTY_MESSAGE", "ABORT_BROWSER_NOT_RUNNING", "ABORT_MAI_MULTE_TABURI_WHATSAPP",
               "ABORT_PHONE_NOT_OPENED", "ABORT_CAUTARE_NESIGURA", "ABORT_NOT_FOUND", "ABORT_AMBIGUOUS", "ABORT_ANTET_FARA_TITLU", "ABORT_WRONG_CHAT",
               "ABORT_DRAFT_NOT_CLEARED", "ABORT_FOCUS_IN_AFARA_CASETEI", "ABORT_TEXT_MISMATCH", "ABORT_DRYRUN_DRAFT_LEFT",
               "ABORT_CONVERSATIA_S_A_SCHIMBAT", "ABORT_TERMEN_INTERN", "ABORT_LACAT_CONFIGURARE", "ABORT_LACAT_DOSAR",
               # lansatorul wa_coada_trimite.py (toate inainte de Enter)
               "ABORT_TERMEN_ABSOLUT", "ABORT_TRIMITE_ARGUMENTE", "ABORT_TRIMITE_FARA_LACAT", "ABORT_TRIMITE_FARA_CREARE",
               "ABORT_POARTA_BROWSER_NEINSTALATA", "ABORT_POARTA_BROWSER_NESIGURA")
# ABORT_POARTA_BROWSER (Enter-ul cozii blocat de poarta dupa termen) NU e in lista: un ascultator pe care Chromium nu-l raporteaza poate rula inaintea
# portii (Jakarinos r1 P1-1 pe #1482), deci blocarea nu dovedeste netrimiterea -> incert (verificare in conversatie, fara retrimitere oarba).
COD_INAINTE_OPRESTE = ("ABORT_CONT_LIPSA", "ABORT_CONT_NECUNOSCUT", "ABORT_BROWSER_NOT_RUNNING", "ABORT_MAI_MULTE_TABURI_WHATSAPP",
                       "ABORT_LACAT_CONFIGURARE", "ABORT_LACAT_DOSAR", "ABORT_TRIMITE_ARGUMENTE", "ABORT_TRIMITE_FARA_LACAT", "ABORT_TRIMITE_FARA_CREARE",
                       "ABORT_POARTA_BROWSER_NESIGURA")


def clasifica_trimitere(cod, rc, uscat):
    """Ultima linie a lui wa_send + codul de iesire -> (categorie, opreste_trecerea). Categorii: trimis | simulat | tab (nimic atins, se reia fara
    sa conteze) | inainte (nimic trimis, conteaza la MAX_INCERCARI) | incert (orice altceva: SENT_PENDING, SENT_INCERT_TERMEN, ABORT_SEND_FAILED,
    INCERT_TERMEN_INTERN, cod necunoscut, iesire fara cod, cod contrazis de codul de iesire)."""
    cod = cod.strip() if isinstance(cod, str) else ""
    if _token(cod, "SENT_OK"): return ("trimis", False) if (rc == 0 and not uscat) else ("incert", False)
    if _token(cod, "DRY_RUN_OK"):
        if rc != 0: return ("incert", False)
        return ("simulat", False) if uscat else ("inainte", False)
    for t in COD_TAB:
        if _token(cod, t): return ("tab", True) if rc not in (0, None) else ("incert", False)
    for t in COD_INAINTE:
        if _token(cod, t): return ("inainte", t in COD_INAINTE_OPRESTE) if rc not in (0, None) else ("incert", False)
    return ("incert", False)


# Formele reale ale lui wa_citeste.py pe contul asistentului (media implicita: wa_comun.rand_info -> "[ZZ.LL.AAAA HH:MM] Exp: text") si forma bruta
# data-pre-plain-text ("[HH:MM, ZZ.LL.AAAA] Exp: text"); separatorul datei poate fi '.' sau '/'. Mesajele fara data ("[HH:MM] ...") = media / fara meta.
RE_ANTET_ZI_ORA = re.compile(r"^\[([0-9]{1,2})[./]([0-9]{1,2})[./]([0-9]{4}) ([0-9]{1,2}):([0-9]{2})\] (.*)$")
RE_ANTET_ORA_ZI = re.compile(r"^\[([0-9]{1,2}):([0-9]{2}), ([0-9]{1,2})[./]([0-9]{1,2})[./]([0-9]{4})\] (.*)$")
RE_ANTET_FARA_DATA = re.compile(r"^\[[0-9]{1,2}:[0-9]{2}\] (.*)$")
LINII_CONTROL = ("CITIT_OK", "CHAT:", "ANTET_OK:", "-- ")
MARCAJE_TRUNCHIERE = ("Citește mai mult", "Citeşte mai mult", "Citeste mai mult", "Afișează mai mult", "Afişează mai mult", "Read more")


def mesaje_citite(iesire):
    """Iesirea lui wa_citeste -> [{moment (UTC aware | None), rest ('Exp: text')}]. Un mesaj pe mai multe randuri (innerText cu LF) = randurile fara
    antet lipite la mesajul precedent (ca poll_fire.sh). Liniile de control incheie mesajul curent."""
    rez, cur = [], None
    for l in (iesire or "").splitlines():
        s = l.rstrip("\r")
        m = RE_ANTET_ZI_ORA.match(s)
        if m: z, lu, an, hh, mi, rest = m.groups()
        else:
            m = RE_ANTET_ORA_ZI.match(s)
            if m: hh, mi, z, lu, an, rest = m.groups()
        if m:
            try: moment = local_spre_utc(datetime.datetime(int(an), int(lu), int(z), int(hh), int(mi)))
            except ValueError: moment = None
            cur = {"moment": moment, "rest": rest}; rez.append(cur); continue
        m = RE_ANTET_FARA_DATA.match(s)
        if m: cur = {"moment": None, "rest": m.group(1)}; rez.append(cur); continue
        if s.strip().startswith(LINII_CONTROL): cur = None; continue
        if cur is not None and s.strip(): cur["rest"] += "\n" + s
    return rez


def _corp_potrivit(corp, variante):
    """Corpul unui mesaj propriu = textul trimis (spatii normalizate), cu sau fara "(retrimis)"; sau prefixul lui trunchiat de WhatsApp (>= 60 de
    caractere, urmat de "…" / "Citește mai mult"). Un mesaj propriu care doar CITEAZA / discuta codul NU se potriveste."""
    c = norm_spatii(corp)
    if c in variante: return True
    t = c
    for mk in MARCAJE_TRUNCHIERE:
        if t.endswith(mk): t = t[: -len(mk)].rstrip()
    trunchiat = t != c or t.endswith(chr(0x2026)) or t.endswith("...")
    t = t.rstrip(chr(0x2026)).rstrip(".").rstrip() if trunchiat else t
    return trunchiat and len(t) >= 60 and any(v.startswith(t) for v in variante)


def analizeaza_citire(iesire, rc, cod, text, prima_lansare, proprii):
    """Iesirea lui wa_citeste (contul asistentului, conversatia owner-ului) -> 'gasit' | 'absent' | 'neconcludent' | 'tab'.
    gasit = un mesaj PROPRIU (expeditor din `proprii`), datat la / dupa minutul primei lansari (-1 min), cu textul EXACT trimis (_corp_potrivit).
    absent = citire reusita (CITIT_OK, cod 0) care ACOPERA momentul (un rand datat strict inaintea primei lansari -1 min) si in care codul NU apare
      deloc dupa prag (in niciun rand, al nimanui). Codul vazut altfel (mesaj al owner-ului care il citeaza, mesaj propriu cu alt text, rand fara data)
      = neconcludent (decide omul). Absenta nu dovedeste ca WhatsApp Web a randat tot istoricul: de aceea retrimiterea e optionala (README)."""
    ultima = ultima_linie(iesire)
    if any(_token(ultima, t) for t in ("ABORT_TAB_OCUPAT", "PAUZA_MANUAL", "ABORT_LACAT_MENTENANTA")): return "tab"
    if rc != 0 or not _token(ultima, "CITIT_OK"): return "neconcludent"
    prag = din_iso(prima_lansare).replace(second=0) - datetime.timedelta(minutes=1)
    rx = re_cod(cod)
    variante = {norm_spatii(text), norm_spatii(text + "\n" + MARCAJ_RETRIMIS)}
    acoperit = gasit = ambiguu = False
    for m in mesaje_citite(iesire):
        if m["moment"] is not None and m["moment"] < prag: acoperit = True; continue
        if not rx.search(m["rest"]): continue
        exp = next((p for p in proprii if m["rest"].startswith(p + ":")), None)
        if exp is None or m["moment"] is None: ambiguu = True; continue
        if _corp_potrivit(m["rest"][len(exp) + 1:], variante): gasit = True
        else: ambiguu = True
    if gasit: return "gasit"
    if ambiguu: return "neconcludent"
    return "absent" if acoperit else "neconcludent"


def clasifica_sonda(cod, rc):
    """Ultima linie a sondei -> 'ok' | 'tab' (ocupat: se reincearca) | 'problema'."""
    cod = cod.strip() if isinstance(cod, str) else ""
    if _token(cod, "SONDA_OK") and rc == 0: return "ok"
    if any(_token(cod, t) for t in ("ABORT_TAB_OCUPAT", "PAUZA_MANUAL", "ABORT_LACAT_MENTENANTA")): return "tab"
    return "problema"


# ----------------------------------------------------------------------------------------------------------------------- executorul
class Executor:
    """O trecere. Ordinea: reconciliere (randuri in_curs ale unei treceri moarte) -> expirare -> 07:30 + paznic -> verificarea incertelor ->
    trimiterea scadentelor -> 08:15 (rezumatul zilei) -> trimiterea alertei de rezerva. Toate deciziile pe randuri = CAS in tranzactii scurte."""

    def __init__(self, cfg, coada, acum_fn=acum_real, opriri=None):
        self.cfg, self.c, self.acum_fn = cfg, coada, acum_fn
        self.exec_id = uuid.uuid4().hex[:16]
        self.pid = os.getpid(); self.creat = creare_proces(self.pid)
        self.opriri = opriri or set()          # doar mod test: puncte in care trecerea moare brusc (os._exit), ca un proces omorat
        self.rezumat = {"trimise": 0, "incerte": 0, "esuate": 0, "alerte": 0, "mailuri": 0}
        self.jurnal_fisier = None

    # --------------------------------------------------------------------- ajutatoare
    def acum(self):
        return self.acum_fn()

    def _opreste_aici(self, punct, copil=None):
        """Doar mod test: trecerea moare brusc (os._exit) in acest punct, ca un proces omorat. pid-ul copilului (daca exista) se scrie intr-un fisier
        al testului, ca testul sa-l poata opri la final (in productie nu se apeleaza)."""
        if self.cfg.mod != "test" or punct not in self.opriri: return
        if copil is not None:
            try:
                with open(os.path.join(self.c.dosar, "test_copil_orfan.txt"), "w", encoding="utf-8") as f: f.write(f"{copil.pid} {creare_proces(copil.pid)}")
            except OSError: pass
        os._exit(9)

    def log(self, eveniment, **d):
        """Jurnalul lunar al executorului: DOAR coduri, id-uri, numere (niciodata textul mesajelor)."""
        try:
            a = self.acum()
            cale = os.path.join(self.c.dosar, "jurnal", f"executor_{ora_locala(a).strftime('%Y%m')}.log")
            with open(cale, "a", encoding="utf-8") as f:
                f.write(json.dumps({"la": iso(a), "executie": self.exec_id, "ev": eveniment, **d}, ensure_ascii=True) + "\n")
        except OSError:
            pass

    def _upd(self, id_, campuri, cond="", parametri_cond=(), eveniment=None, **det):
        """UPDATE cu CAS: conditiile (stare / executie) in WHERE; 0 randuri = conflict (nu se suprascrie). True = aplicat."""
        a = self.acum()
        campuri = dict(campuri); campuri["actualizat_la"] = iso(a)
        if campuri.get("stare") == "incert": campuri["incert_vreodata"] = 1     # o lansare cu rezultat necunoscut ramane in istoria randului
        sets = ", ".join(f"{k} = ?" for k in campuri)
        with self.c.tx() as db:
            n = db.execute(f"UPDATE mesaje SET {sets} WHERE id = ? {cond}", tuple(campuri.values()) + (id_,) + tuple(parametri_cond)).rowcount
            if n == 1 and eveniment: self.c.jurnal(eveniment, id_, self.exec_id, a, **det)
        if n == 1 and eveniment: self.log(eveniment, mesaj=id_, **det)
        return n == 1

    def _fisiere_lucru(self, id_, eticheta):
        b = os.path.join(self.c.dosar, "lucru", f"{id_}_{eticheta}_{self.exec_id}")
        return b + ".txt", b + ".out", b + ".err"

    def _sterge(self, *cai):
        for p in cai:
            try: os.unlink(p)
            except OSError: pass

    def _env_copil(self, termen_intern):
        e = {k: v for k, v in os.environ.items() if not k.upper().startswith(("PYTHON", "WA_COADA_TEST"))}
        e["WA_CONT"] = self.cfg.wa_cont; e["WA_LACAT_ROL"] = "automat"; e["PYTHONIOENCODING"] = "utf-8"
        e["WA_TERMEN_INTERN"] = str(termen_intern)            # termenul intern al uneltei (wa_lacat): sub asteptarea executorului
        if self.cfg.mod != "productie": e["WA_COADA_ACUM"] = iso(self.acum())   # uneltele false folosesc ora injectata
        return e

    def _porneste(self, argv, out, err, termen_intern, suspendat=False):
        """Unealta ruleaza ca proces SEPARAT (nu intr-un job legat de executor): daca executorul moare, unealta isi termina treaba si isi elibereaza
        singura lacatul tab-ului; iesirea ei ramane in fisierul .out, citit la reconciliere. suspendat=True (trimiterea): procesul e creat SUSPENDAT si
        nu executa nimic pana la reia_proces(), pe care executorul il cheama DUPA ce a salvat pid-ul + ora crearii in coada."""
        fo, fe = open(out, "wb"), open(err, "wb")
        fl = (NO_WINDOW | (CREATE_SUSPENDED if suspendat else 0)) if os.name == "nt" else 0
        try:
            return subprocess.Popen([self.cfg.python, "-I", "-X", "utf8"] + argv, stdin=subprocess.DEVNULL, stdout=fo, stderr=fe,
                                    env=self._env_copil(termen_intern), creationflags=fl, close_fds=True)
        finally:
            fo.close(); fe.close()

    @staticmethod
    def _citeste_out(cale):
        try:
            with open(cale, "rb") as f: return f.read().decode("utf-8", "replace")
        except OSError:
            return None

    # --------------------------------------------------------------------- reconcilierea
    def reconciliaza(self):
        a = self.acum()
        for r in self.c.db.execute("SELECT * FROM mesaje WHERE stare = 'in_curs' ORDER BY id").fetchall():
            if r["executie_id"] == self.exec_id: continue
            exec_mort = proces_stare(r["exec_pid"], r["exec_creat"]) == "mort"
            termen = din_iso(r["termen_revendicare"]) <= a
            if not (exec_mort or termen): continue
            cond, par = "AND stare = 'in_curs' AND executie_id = ?", (r["executie_id"],)
            if r["pas"] == "revendicat":       # mort INAINTE de lansarea trimiterii: nimic n-a putut pleca
                self._upd(r["id"], {"stare": "de_trimis", "pas": None, "executie_id": None, "termen_revendicare": None}, cond, par,
                          "revendicare_abandonata", exec_mort=exec_mort)
            elif r["pas"] == "verificare":     # citirea e fara efect: incertul ramane incert
                self._upd(r["id"], {"stare": "incert", "pas": None, "executie_id": None, "termen_revendicare": None}, cond, par, "verificare_abandonata")
            else:                              # lansat: unealta poate inca rula / poate fi apasat Enter
                # (1) Fara pid salvat: unealta a fost creata SUSPENDATA si nimeni n-a reluat-o (reluarea vine DOAR dupa salvarea pid-ului) -> n-a executat
                #     nimic: inapoi in coada. (Un proces suspendat orfan poate ramane pana la repornire; nu ruleaza niciodata.)
                if not r["copil_pid"]:
                    if r["copil_iesire"]: self._sterge(r["copil_iesire"], r["copil_iesire"][:-4] + ".err", r["copil_iesire"][:-4] + ".txt")
                    self._upd(r["id"], {"stare": "de_trimis", "pas": None, "executie_id": None, "termen_revendicare": None, "rezultat": "NELANSAT_EFECTIV"},
                              cond, par, "lansare_fara_pid_nereluata"); continue
                # (2) Cu pid: unealta e "terminata" doar dovedit moarta. Vie: se asteapta; peste lansare + termenul ei intern + marja e oprita
                #     (TerminateProcess pe pid + ora crearii): wa_lacat numara WA_TERMEN_INTERN de la CREAREA procesului (_varsta), deci dupa termen
                #     unealta nu mai poate trece de pas("enter"); oprirea doar deblocheaza randul (ex. proces ramas suspendat, nereluat).
                st = proces_stare(r["copil_pid"], r["copil_creat"])
                limita = (din_iso(r["lansat_la"]) if r["lansat_la"] else a) + datetime.timedelta(seconds=self.cfg.termen_trimitere_s + MARJA_COPIL_S)
                if st != "mort" and a < limita:
                    self.log("copil_nedovedit_terminat", mesaj=r["id"], stare=st); continue
                if st == "viu":
                    oprit = opreste_proces(r["copil_pid"], r["copil_creat"])
                    self.log("copil_oprit_dupa_termen", mesaj=r["id"], oprit=oprit)
                    st = proces_stare(r["copil_pid"], r["copil_creat"])
                if st != "mort":
                    # Jakarinos r3 P0: o stare NECUNOSCUTA (ex. OpenProcess esuat) nu dovedeste oprirea -> randul ramane blocat (nicio verificare, nicio
                    # retrimitere); dupa o ora peste limita, omul e anuntat o data
                    self.log("copil_nedovedit_oprit", mesaj=r["id"], stare=st)
                    if a >= limita + datetime.timedelta(hours=1):
                        self._mail(zi_locala(a), f"blocat_{r['id']}", "Trimitere WhatsApp blocata",
                                   f"Mesajul {r['cod']} are o trimitere a carei oprire nu se poate dovedi. Verificare umana (procesul uneltei); nu se retrimite.")
                    continue
                iesire = self._citeste_out(r["copil_iesire"]) if r["copil_iesire"] else None
                if iesire is not None and ultima_linie(iesire):
                    # unealta s-a terminat dupa moartea executorului: codul ei final (din fisier) decide, ca la o trecere normala
                    self._aplica_trimitere(r, ultima_linie(iesire), None, cond, par, din_reconciliere=True)
                else:
                    self._upd(r["id"], {"stare": "incert", "pas": None, "executie_id": None, "termen_revendicare": None, "rezultat": "LANSAT_FARA_REZULTAT"},
                              cond, par, "lansat_fara_rezultat")
                if r["copil_iesire"]: self._sterge(r["copil_iesire"], r["copil_iesire"][:-4] + ".err", r["copil_iesire"][:-4] + ".txt")

    def expira(self):
        a = iso(self.acum())
        for r in self.c.db.execute("SELECT id FROM mesaje WHERE stare = 'de_trimis' AND expira_la <= ?", (a,)).fetchall():
            if self._upd(r["id"], {"stare": "esuat", "rezultat": "EXPIRAT"}, "AND stare = 'de_trimis'", (), "expirat"): self.rezumat["esuate"] += 1

    # --------------------------------------------------------------------- trimiterea
    def _aplica_trimitere(self, r, cod, rc, cond, par, din_reconciliere=False):
        """Codul uneltei -> starea randului (CAS pe executie). rc None (reconciliere: codul de iesire nu se mai stie) = se cere codul exact din lista."""
        if rc is None:   # din fisier, fara codul de iesire: aceleasi reguli, cu rc dedus doar din forma codului
            rc = 0 if (_token(cod, "SENT_OK") or _token(cod, "DRY_RUN_OK")) else 1
        cat, opreste = clasifica_trimitere(cod, rc, self.cfg.mod == "uscat")
        tok = token_cod(cod)
        baza = {"pas": None, "executie_id": None, "termen_revendicare": None, "rezultat": tok}
        if cat in ("trimis", "simulat"):
            ok = self._upd(r["id"], {**baza, "stare": "trimis", "simulat": 1 if cat == "simulat" else 0}, cond, par, "trimis", cod=tok, reconciliere=din_reconciliere)
            if ok: self.rezumat["trimise"] += 1
        elif cat == "tab":
            self._upd(r["id"], {**baza, "stare": "de_trimis"}, cond, par, "tab_ocupat", cod=tok)
        elif cat == "inainte":
            n = r["incercari"] + 1
            st = "esuat" if n >= MAX_INCERCARI else "de_trimis"
            if self._upd(r["id"], {**baza, "stare": st, "incercari": n}, cond, par, "esec_inainte_de_enter", cod=tok, incercari=n) and st == "esuat":
                self.rezumat["esuate"] += 1
        else:
            if self._upd(r["id"], {**baza, "stare": "incert"}, cond, par, "incert", cod=tok, reconciliere=din_reconciliere): self.rezumat["incerte"] += 1
        return cat, opreste

    def _oprit(self):
        return os.path.exists(os.path.join(self.c.dosar, "OPRIT"))

    def _fereastra_ok(self, a, expira_la):
        """Unealta poate apasa Enter oricand pana la termenul ei intern (+60 s): TOATA fereastra trebuie sa fie zi (07-22) si inaintea expirarii.
        Termenul e numarat de wa_lacat de la CREAREA procesului (wa_lacat.ia: asteptarea si gardianul folosesc _varsta() = acum - ora crearii;
        gardianul anuleaza sub mutex, iar pas("enter") verifica anularea): o unealta intarziata inainte de ia() nu poate apasa Enter dupa termen.
        Procesul e creat suspendat si reluat imediat dupa salvarea pid-ului, deci crearea ~= lansarea."""
        fin = a + datetime.timedelta(seconds=self.cfg.termen_trimitere_s + 60)
        return not e_noapte(a) and not e_noapte(fin) and fin < din_iso(expira_la)

    def trimite_scadente(self, doar_alerte=False):
        for _ in range(MAX_TRIMITERI_TRECERE):
            a = self.acum()
            if e_noapte(a): return "NOAPTE"
            if self._oprit(): return "OPRIT"
            # doar mesajele a caror fereastra intreaga (lansare + termenul uneltei) se incheie inaintea expirarii
            fin = a + datetime.timedelta(seconds=self.cfg.termen_trimitere_s + 60)
            if e_noapte(fin): return "NOAPTE_APROAPE"
            q = "SELECT * FROM mesaje WHERE stare = 'de_trimis' AND ora_tinta <= ? AND expira_la > ?" + (" AND tip = 'alerta'" if doar_alerte else "")
            r = self.c.db.execute(q + " ORDER BY ora_tinta, id LIMIT 1", (iso(a), iso(fin))).fetchone()
            if r is None: return "GATA"
            # garzi pe rand (aparare in adancime: coada sta intr-un dosar local; un rand alterat nu pleaca)
            if r["destinatar"] != self.cfg.owner:
                self._upd(r["id"], {"stare": "esuat", "rezultat": "REFUZ_DESTINATAR"}, "AND stare = 'de_trimis'", (), "refuz_destinatar"); continue
            if sha(r["text"]) != r["text_sha"] or not r["text"].startswith(r["cod"] + " "):
                self._upd(r["id"], {"stare": "esuat", "rezultat": "REFUZ_TEXT_ALTERAT"}, "AND stare = 'de_trimis'", (), "refuz_text_alterat"); continue
            termen = a + datetime.timedelta(seconds=self.cfg.termen_trimitere_s + 300)
            if not self._upd(r["id"], {"stare": "in_curs", "pas": "revendicat", "executie_id": self.exec_id, "termen_revendicare": iso(termen),
                                       "exec_pid": self.pid, "exec_creat": self.creat, "copil_pid": None, "copil_creat": None, "copil_iesire": None},
                             "AND stare = 'de_trimis'", (), "revendicat"):
                continue
            self._opreste_aici("dupa_revendicare")
            cond, par = "AND stare = 'in_curs' AND executie_id = ?", (self.exec_id,)
            txt, out, err = self._fisiere_lucru(r["id"], "trimite")
            scrie_atomic(txt, r["text"] + ("\n" + MARCAJ_RETRIMIS if r["retrimis"] else ""))
            a = self.acum()
            if self._oprit() or not self._fereastra_ok(a, r["expira_la"]):   # reverificat chiar inainte de lansare (OPRIT pus in timpul trecerii)
                self._upd(r["id"], {"stare": "de_trimis", "pas": None, "executie_id": None, "termen_revendicare": None}, cond, par, "renuntat_inainte_de_lansare")
                self._sterge(txt); return "RENUNTAT"
            if not self._upd(r["id"], {"pas": "lansat", "lansat_la": iso(a), "prima_lansare": r["prima_lansare"] or iso(a), "copil_iesire": out},
                             cond + " AND pas = 'revendicat'", par, "lansat"):
                self._sterge(txt); continue
            self._opreste_aici("dupa_lansat")
            # wa_send.py ruleaza prin lansator: la pas("enter") se verifica SINCRON OPRIT si bugetul (termenul) de la crearea procesului (Jakarinos r4)
            argv = ([self.cfg.trimite, "--wa-send", self.cfg.wa_send, "--buget-s", str(self.cfg.termen_trimitere_s),
                     "--oprit", os.path.join(self.c.dosar, "OPRIT"), "--", "--phone", self.cfg.owner, "--msg-file", txt]
                    + (["--dry-run"] if self.cfg.mod == "uscat" else []))
            neplecat = {"stare": "de_trimis", "pas": None, "executie_id": None, "termen_revendicare": None, "copil_pid": None, "copil_creat": None}
            try:
                p = self._porneste(argv, out, err, self.cfg.termen_trimitere_s, suspendat=True)
            except OSError as e:   # nu a pornit: nimic n-a putut pleca
                self._upd(r["id"], {**neplecat, "rezultat": "NEPORNIT"}, cond, par, "unealta_nepornita", eroare=type(e).__name__)
                self._sterge(txt, out, err); return "NEPORNIT"
            # Ordinea (Jakarinos r2 P0): proces SUSPENDAT -> pid + ora crearii salvate -> abia apoi reluat. Fara pid salvat, procesul n-a executat nimic.
            self._opreste_aici("dupa_popen_inainte_de_pid", p)
            creat = creare_proces(p.pid)
            if creat is None or not self._upd(r["id"], {"copil_pid": p.pid, "copil_creat": creat}, cond, par):
                try: p.kill()
                except OSError: pass
                self._upd(r["id"], {**neplecat, "rezultat": "NEPORNIT"}, cond, par, "unealta_nepornita", eroare="pid")
                self._sterge(txt, out, err); return "NEPORNIT"
            self._opreste_aici("dupa_pid_inainte_de_reluare", p)
            # Jakarinos r3 P0: fereastra se reverifica DUPA crearea procesului (inca suspendat) si inainte de reluare. wa_lacat numara termenul de la
            # CREAREA procesului, iar crearea e INAINTEA acestei verificari: oricat ar intarzia executorul de aici incolo, unealta nu poate apasa Enter
            # dupa creare + termen <= acum + termen < limita (22:00 / expira_la). lansat_la = momentul verificarii (>= crearea: reconcilierea asteapta
            # mai mult, niciodata mai putin).
            a2 = self.acum()
            if self._oprit() or not self._fereastra_ok(a2, r["expira_la"]) or not self._upd(r["id"], {"lansat_la": iso(a2)}, cond, par):
                try: p.kill(); p.wait(10)
                except (OSError, subprocess.TimeoutExpired): pass
                if proces_stare(p.pid, creat) == "mort":   # suspendat si oprit: nimic n-a rulat
                    self._upd(r["id"], {**neplecat, "rezultat": "RENUNTAT_DUPA_CREARE"}, cond, par, "renuntat_dupa_creare")
                    self._sterge(txt, out, err); return "RENUNTAT"
                self.log("unealta_neoprita_dupa_renuntare", mesaj=r["id"]); return "RENUNTAT"   # ramane lansat cu pid: reconcilierea decide
            if not reia_proces(p):
                try: p.kill(); p.wait(10)
                except (OSError, subprocess.TimeoutExpired): pass
                if proces_stare(p.pid, creat) == "mort":   # suspendat si oprit: nimic n-a rulat
                    self._upd(r["id"], {**neplecat, "rezultat": "NERELUAT"}, cond, par, "unealta_nereluata")
                    self._sterge(txt, out, err); return "NERELUAT"
                self.log("unealta_nereluata_vie", mesaj=r["id"]); return "NERELUAT"   # ramane lansat: reconcilierea o rezolva
            self._upd(r["id"], {"copil_reluat": 1}, cond, par)
            self._opreste_aici("dupa_pornire")
            try:
                rc = p.wait(timeout=self.cfg.termen_trimitere_s + 120)
            except subprocess.TimeoutExpired:
                # unealta inca ruleaza: randul ramane in_curs / lansat; reconcilierea il rezolva dupa iesirea ei (fisierul .out ramane)
                self.log("copil_lung", mesaj=r["id"]); return "COPIL_LUNG"
            cod = ultima_linie(self._citeste_out(out) or "")
            cat, opreste = self._aplica_trimitere(r, cod, rc, cond, par)
            self._sterge(txt, out, err)
            if opreste: return "OPRIT_" + token_cod(cod)
        return "LIMITA"

    # --------------------------------------------------------------------- verificarea incertelor
    def verifica_incerte(self, limita=2):
        facute = 0
        for r in self.c.db.execute("SELECT * FROM mesaje WHERE stare = 'incert' AND verificari < ? ORDER BY id", (MAX_VERIFICARI,)).fetchall():
            if facute >= limita or e_noapte(self.acum()) or self._oprit(): return
            if r["destinatar"] != self.cfg.owner: continue
            if r["rezultat"] and _token(r["rezultat"], "ABORT_SEND_FAILED"):
                # semnul rosu: mesajul e in conversatie, dar WhatsApp l-a refuzat; "gasit" n-ar dovedi nimic si o retrimitere poate dubla
                self._upd(r["id"], {"verificari": MAX_VERIFICARI}, "AND stare = 'incert'", (), "incert_semn_rosu")
                self._mail(r["data"], f"incert_{r['id']}", "Mesaj WhatsApp cu eroare",
                           f"Mesajul {r['cod']} are semnul de eroare in WhatsApp. Verifica pe telefon; nu se retrimite automat.")
                continue
            if not r["prima_lansare"]:
                self._upd(r["id"], {"verificari": MAX_VERIFICARI}, "AND stare = 'incert'", (), "incert_fara_lansare"); continue
            facute += 1
            a = self.acum()
            termen = a + datetime.timedelta(seconds=self.cfg.termen_citire_s + 120)
            if not self._upd(r["id"], {"stare": "in_curs", "pas": "verificare", "executie_id": self.exec_id, "termen_revendicare": iso(termen),
                                       "exec_pid": self.pid, "exec_creat": self.creat}, "AND stare = 'incert'", (), "verificare_pornita"):
                continue
            cond, par = "AND stare = 'in_curs' AND executie_id = ? AND pas = 'verificare'", (self.exec_id,)
            _, out, err = self._fisiere_lucru(r["id"], "citeste")
            rez, rc = "neconcludent", None
            try:
                p = self._porneste([self.cfg.wa_citeste, "--phone", self.cfg.owner, "--n", str(CITIRE_N), "--media"], out, err,
                                   max(10, self.cfg.termen_citire_s - 30))
                try:
                    rc = p.wait(timeout=self.cfg.termen_citire_s)
                    rez = analizeaza_citire(self._citeste_out(out) or "", rc, r["cod"], r["text"], r["prima_lansare"], self.cfg.expeditor_propriu)
                except subprocess.TimeoutExpired:
                    rez = "neconcludent"
            except OSError:
                rez = "neconcludent"
            self._sterge(out, err)
            liber = {"pas": None, "executie_id": None, "termen_revendicare": None}
            a = self.acum()
            if rez == "gasit":
                if self._upd(r["id"], {**liber, "stare": "trimis", "rezultat": "VERIFICAT_IN_CONVERSATIE"}, cond, par, "verificat_gasit"): self.rezumat["trimise"] += 1
            elif rez == "absent":
                # Absenta din fereastra randata NU dovedeste ca mesajul n-a plecat (WhatsApp Web poate randa incomplet). Implicit: nicio retrimitere,
                # randul ramane incert si omul e anuntat. Cu retrimitere_automata (decizia owner-ului, risc acceptat): absenta vazuta pe DOUA treceri
                # diferite, mesaj neexpirat (fereastra intreaga), niciodata a doua oara.
                expirat = not self._fereastra_ok(a, r["expira_la"])
                n_abs = r["absente"] + 1
                if self.cfg.retrimitere_automata and r["retrimis"] == 0 and not expirat and r["destinatar"] == self.cfg.owner:
                    if n_abs < ABSENTE_PENTRU_RETRIMITERE:
                        self._upd(r["id"], {**liber, "stare": "incert", "absente": n_abs, "rezultat": "ABSENT_O_DATA"}, cond, par, "verificat_absent", absente=n_abs)
                    else:
                        self._upd(r["id"], {**liber, "stare": "de_trimis", "retrimis": 1, "absente": n_abs, "rezultat": "ABSENT_RETRIMITERE"}, cond, par,
                                  "verificat_absent_retrimitere", absente=n_abs)
                else:
                    motiv = ("ABSENT_EXPIRAT" if expirat else "ABSENT_DUPA_RETRIMITERE" if r["retrimis"] else "ABSENT_FARA_RETRIMITERE_AUTOMATA")
                    self._upd(r["id"], {**liber, "stare": "incert", "absente": n_abs, "verificari": MAX_VERIFICARI, "rezultat": motiv}, cond, par,
                              "verificat_absent", motiv=motiv)
                    self._mail(r["data"], f"incert_{r['id']}", "Mesaj WhatsApp neconfirmat",
                               f"Mesajul {r['cod']} nu apare in conversatia WhatsApp a asistentului. Verifica pe telefon; nu se retrimite automat.")
            elif rez == "tab":
                self._upd(r["id"], {**liber, "stare": "incert"}, cond, par, "verificare_tab_ocupat"); return
            else:
                n = r["verificari"] + 1
                self._upd(r["id"], {**liber, "stare": "incert", "verificari": n}, cond, par, "verificare_neconcludenta", verificari=n)
                if n >= MAX_VERIFICARI:
                    self._mail(r["data"], f"incert_{r['id']}", "Mesaj WhatsApp neconfirmat",
                               f"Nu pot confirma daca mesajul {r['cod']} a plecat pe WhatsApp. Verifica pe telefon; nu se retrimite automat.")

    # --------------------------------------------------------------------- anunturi (cel mult unul pe problema pe zi; nimic 22-07)
    def _alerta(self, problema, text):
        """Anunt pe WhatsApp catre owner prin coada (cheia data|alerta|owner|problema = o data pe zi)."""
        a = self.acum()
        if e_noapte(a): return None
        try:
            r = adauga(self.cfg, self.c, "alerta", zi_locala(a), text, id_programare=problema, sursa="paznic", acum=a)
        except Refuz as e:
            self.log("alerta_refuzata", problema=problema, cod=e.cod); return None
        if not r["existent"]: self.rezumat["alerte"] += 1; self.log("alerta", problema=problema, cod=r["cod"])
        return r

    def _mail(self, data, problema, subiect, corp):
        """Pasul 1: "mailul" = un fisier JSON in dosar_coada\\mail_de_trimis\\ (O_EXCL: o data pe zi pe problema). NU se trimite nimic: pe server nu exista o
        cale de mail automata fara AI / fara secret nou (README, "Mail"). Destinatarul nu se scrie in fisier (e owner-ul, implicit)."""
        a = self.acum()
        if e_noapte(a) or not RE_PROBLEMA.match(problema): return False
        cale = os.path.join(self.c.dosar, "mail_de_trimis", f"{data}_{problema}.json")
        try:
            fd = os.open(cale, os.O_WRONLY | os.O_CREAT | os.O_EXCL)
        except FileExistsError:
            return False
        with os.fdopen(fd, "w", encoding="utf-8") as f:
            json.dump({"la": iso(a), "catre": "owner", "subiect": subiect, "corp": corp, "problema": problema}, f, ensure_ascii=False)
        self.rezumat["mailuri"] += 1; self.log("mail_de_trimis", problema=problema)
        with self.c.tx(): self.c.jurnal("mail_de_trimis", None, self.exec_id, a, problema=problema)
        return True

    def _verificare(self, data, tip):
        return self.c.db.execute("SELECT * FROM verificari WHERE data = ? AND tip = ?", (data, tip)).fetchone()

    def _noteaza_verificare(self, data, tip, stare, incercari):
        with self.c.tx() as db:
            db.execute("INSERT INTO verificari(data, tip, stare, incercari, la) VALUES (?,?,?,?,?) ON CONFLICT(data, tip) DO UPDATE SET stare = excluded.stare, "
                       "incercari = excluded.incercari, la = excluded.la", (data, tip, stare, incercari, iso(self.acum())))

    # --------------------------------------------------------------------- 07:30: tab-ul viu, fara QR, lacat sanatos (fara trimitere)
    def verificare_0730(self):
        a = self.acum(); loc = ora_locala(a); data = zi_locala(a)
        if not self.cfg.verificare_0730 or (loc.hour, loc.minute) < (7, 30): return None
        v = self._verificare(data, "0730")
        if v is not None and v["stare"] != "neconcludent": return v["stare"]
        if self._oprit(): return None
        incercari = (v["incercari"] if v else 0) + 1
        problema_lacat = self._problema_lacat()
        _, out, err = self._fisiere_lucru(0, "sonda")
        cod, rc = "", None
        try:
            p = self._porneste([self.cfg.sonda], out, err, max(10, self.cfg.termen_sonda_s - 20))
            try: rc = p.wait(timeout=self.cfg.termen_sonda_s)
            except subprocess.TimeoutExpired: cod = "SONDA_TERMEN"
            if not cod: cod = ultima_linie(self._citeste_out(out) or "")
        except OSError:
            cod = "SONDA_NEPORNITA"
        self._sterge(out, err)
        rez = clasifica_sonda(cod, rc)
        if rez == "tab" and incercari < 4:
            self._noteaza_verificare(data, "0730", "neconcludent", incercari); return "neconcludent"
        if rez == "ok" and problema_lacat is None:
            self._noteaza_verificare(data, "0730", "ok", incercari); return "ok"
        self._noteaza_verificare(data, "0730", "problema", incercari)
        self.log("verificare_0730_problema", cod=token_cod(cod), lacat=problema_lacat is not None)
        if problema_lacat is not None and rez in ("ok", "tab"):   # lacatul (si tab-ul ocupat de el): acelasi anunt / cheie ca paznicul
            self._mail_lacat(data, problema_lacat)
        else:
            self._mail(data, "tab_0730", "WhatsApp-ul asistentului nu e gata",
                       f"Verificarea de la 07:30 a gasit o problema la tab-ul WhatsApp al asistentului ({token_cod(cod)}"
                       f"{'; ' + problema_lacat if problema_lacat else ''}). Mesajele de azi pot intarzia.")
        return "problema"

    def _mail_lacat(self, data, pl):
        self._mail(data, "lacat_tab", "Lacatul WhatsApp e blocat",
                   f"Lacatul tab-ului WhatsApp al asistentului pare blocat ({pl}). Nu se sparge automat: verificare umana (wa_lacat.py stare).")

    def _problema_lacat(self):
        """Lacatul tab-ului: lipsa = sanatos; tinut de un proces dovedit mort, ilizibil sau mai vechi de lacat_max_minute = problema (doar se anunta; NU se sparge)."""
        if not self.cfg.lacat_tab: return None
        try:
            with open(self.cfg.lacat_tab, "rb") as f: o = f.read()
        except FileNotFoundError:
            return None
        except OSError:
            return "LACAT_ILIZIBIL"
        try:
            info = json.loads(o.decode("utf-8")); la = datetime.datetime.fromisoformat(str(info.get("la", "")).replace("Z", "+00:00"))
            if la.tzinfo is None: raise ValueError
        except (ValueError, UnicodeDecodeError, AttributeError):
            return "LACAT_ILIZIBIL"
        pid = info.get("pid") if isinstance(info.get("pid"), int) and not isinstance(info.get("pid"), bool) else None
        pc = info.get("proc_creat") if isinstance(info.get("proc_creat"), int) and not isinstance(info.get("proc_creat"), bool) else None
        if pid and pc is not None and proces_stare(pid, pc) == "mort": return "LACAT_TITULAR_MORT"
        if pid and pc is None and _proces(pid)[0] == "mort": return "LACAT_TITULAR_MORT"
        if self.acum() - la > datetime.timedelta(minutes=self.cfg.lacat_max_minute): return "LACAT_VECHI"
        return None

    # --------------------------------------------------------------------- paznicul
    def paznic(self):
        a = self.acum(); loc = ora_locala(a); data = zi_locala(a)
        hb = self.cfg.heartbeat
        if hb is not None and hb.de_la <= loc.hour < hb.pana_la:
            ultim = self._heartbeat()
            if ultim is None or a - ultim > datetime.timedelta(minutes=hb.max_minute):
                cand = "niciodata" if ultim is None else ora_locala(ultim).strftime("%d.%m %H:%M")
                self._alerta("heartbeat", f"Sesiunea coordonatoare nu a mai dat semn de viata (ultimul semn: {cand}). Programarile din sesiune pot lipsi.")
        for s in self.cfg.supravegheri:
            if not (s.de_la <= loc.hour < s.pana_la): continue
            ultim = None
            for p in glob.glob(s.fisiere):
                try: m = datetime.datetime.fromtimestamp(os.stat(p).st_mtime, UTC)
                except OSError: continue
                ultim = m if ultim is None or m > ultim else ultim
            if ultim is None or a - ultim > datetime.timedelta(minutes=s.max_minute):
                cand = "niciodata" if ultim is None else ora_locala(ultim).strftime("%d.%m %H:%M")
                self._alerta("supraveghere_" + s.nume[:28], f"Supravegherea '{s.nume}' nu mai ruleaza (ultimul semn: {cand}).")
        pl = self._problema_lacat()
        if pl is not None: self._mail_lacat(data, pl)   # cu lacatul tinut, nici alerta pe WhatsApp n-ar pleca: doar "mail"

    def _heartbeat(self):
        try:
            with open(os.path.join(self.c.dosar, "heartbeat_coordonatoare.json"), encoding="utf-8") as f: d = json.load(f)
            return din_iso(d["la"])
        except (OSError, ValueError, KeyError, TypeError):
            return None

    # --------------------------------------------------------------------- 08:15: rezumatul zilei
    def verificare_0815(self):
        a = self.acum(); loc = ora_locala(a); data = zi_locala(a)
        if not self.cfg.verificare_0815 or (loc.hour, loc.minute) < (8, 15): return None
        v = self._verificare(data, "0815")
        if v is not None:
            if v["stare"] == "rezerva": self._verifica_rezerva(data)
            return v["stare"]
        if self._oprit(): return None
        # Decizia, rezerva si inlocuirea rezumatului intr-o SINGURA tranzactie (BEGIN IMMEDIATE), serializata cu `adauga`: dupa rezerva, rezumatul zilei
        # nu mai poate pleca (cel netrimis devine esuat INLOCUIT_DE_REZERVA; unul adaugat ulterior e refuzat cu REFUZ_REZERVA_TRIMISA).
        alerta = None
        if not e_noapte(a):
            try: alerta = _valideaza(self.cfg, "alerta", data, TEXT_REZUMAT_NEPLECAT, None, None, "rezumat_neplecat", None, a)
            except Refuz as e: self.log("rezerva_invalida", cod=e.cod)
        try:
            decizie, st, r = self._decide_0815(data, a, alerta)
        except Refuz as e:   # tranzactia s-a anulat complet (nici decizia, nici rezerva): se reia la trecerea urmatoare
            self.log("verificare_0815_refuz", cod=e.cod); return "eroare"
        if decizie == "concurent": return decizie
        self.log("verificare_0815", decizie=decizie, stare=st)
        if decizie == "necunoscut":
            # NU mesaj de rezerva pe WhatsApp: rezumatul poate fi deja plecat (dublura); alt canal, cu starea spusa ca necunoscuta
            self._mail(data, "rezumat_necunoscut", "Rezumatul de azi: stare necunoscuta",
                       f"Rezumatul de azi ({r['cod']}) are stare necunoscuta: poate a plecat pe WhatsApp, poate nu. Verifica WhatsApp si mailul.")
        if decizie == "rezerva": self.rezumat["alerte"] += 1
        return decizie

    def _decide_0815(self, data, a, alerta):
        with self.c.tx() as db:
            if db.execute("SELECT 1 FROM verificari WHERE data = ? AND tip = '0815'", (data,)).fetchone() is not None: return "concurent", None, None
            r = db.execute("SELECT * FROM mesaje WHERE cheie = ?", (_cheie(data, "rezumat", self.cfg.owner, ""),)).fetchone()
            st = r["stare"] if r else "lipsa"
            if st == "trimis" and r["simulat"] == 0: decizie = "ok"
            # o lansare anterioara cu rezultat necunoscut (incert_vreodata; ex. readus in de_trimis pentru retrimitere) = poate a plecat deja
            elif st in ("in_curs", "incert") or (r is not None and r["incert_vreodata"] == 1): decizie = "necunoscut"
            else: decizie = "rezerva"
            db.execute("INSERT INTO verificari(data, tip, stare, incercari, la) VALUES (?, '0815', ?, 1, ?)", (data, decizie, iso(a)))
            if decizie == "rezerva":
                if r is not None and st == "de_trimis":
                    db.execute("UPDATE mesaje SET stare = 'esuat', rezultat = 'INLOCUIT_DE_REZERVA', actualizat_la = ? WHERE id = ? AND stare = 'de_trimis'",
                               (iso(a), r["id"]))
                    self.c.jurnal("inlocuit_de_rezerva", r["id"], self.exec_id, a)
                if alerta is not None: _insereaza(self.c, db, alerta, "verificare_0815")
        return decizie, st, r

    def _verifica_rezerva(self, data):
        """Mesajul fix de rezerva: daca nici el nu pleaca (esuat / incert / inca netrimis dupa 08:30) -> "mail" (o data)."""
        r = self.c.db.execute("SELECT * FROM mesaje WHERE cheie = ?", (_cheie(data, "alerta", self.cfg.owner, "rezumat_neplecat"),)).fetchone()
        loc = ora_locala(self.acum())
        if r is None or r["stare"] in ("esuat", "incert") or (r["stare"] == "de_trimis" and (loc.hour, loc.minute) >= (8, 30)):
            self._mail(data, "rezumat_neplecat", "Rezumatul de azi nu a plecat",
                       "Rezumatul de azi nu a plecat pe WhatsApp si nici mesajul de rezerva. Verifica mailul cu rezumatul si serverul.")

    # --------------------------------------------------------------------- trecerea completa
    def trecere(self):
        if e_noapte(self.acum()): return {"rezultat": "NOAPTE"}
        self.reconciliaza()
        self.expira()
        self.verificare_0730()
        self.paznic()
        self.verifica_incerte()
        r1 = self.trimite_scadente()
        st = self.verificare_0815()
        r2 = None
        if st == "rezerva":
            r2 = self.trimite_scadente(doar_alerte=True)
            self._verifica_rezerva(zi_locala(self.acum()))
        try:
            scrie_atomic(os.path.join(self.c.dosar, "executor_heartbeat.json"), json.dumps({"la": iso(self.acum()), "executie": self.exec_id, **self.rezumat}))
        except OSError:
            pass
        rez = {"rezultat": "OK", "trimitere": r1, "rezerva": r2, "verificare_0815": st, **self.rezumat}
        self.log("trecere", **{k: v for k, v in rez.items() if k != "rezultat"})
        return rez


def ruleaza(cfg, acum_fn=acum_real, opriri=None):
    """O trecere: OPRIT -> iese; alta trecere in lucru -> iese; noapte -> iese (fara jurnal, fara anunturi)."""
    os.makedirs(cfg.dosar, exist_ok=True)
    if os.path.exists(os.path.join(cfg.dosar, "OPRIT")): return {"rezultat": "OPRIT"}
    with lacat_executor(cfg.dosar) as ok:
        if not ok: return {"rezultat": "OCUPAT"}
        if e_noapte(acum_fn()): return {"rezultat": "NOAPTE"}
        coada = Coada(cfg.dosar, FEL_COADA[cfg.mod])
        try:
            return Executor(cfg, coada, acum_fn, opriri).trecere()
        finally:
            coada.inchide()


def main_executor(cale_config):
    """Punctul de intrare pentru Task Scheduler (pythonw, fara consola): orice eroare ajunge in jurnal, codul de iesire e mereu 0."""
    try:
        cfg = incarca_config(cale_config)
        if cfg.mod == "test": return 0           # modul de test nu ruleaza din Task Scheduler
        ruleaza(cfg)
    except Exception as e:
        try:
            d = os.path.dirname(os.path.abspath(cale_config))
            with open(os.path.join(d, "executor_erori.log"), "a", encoding="utf-8") as f:
                f.write(json.dumps({"la": iso(acum_real()), "eroare": type(e).__name__, "detalii": str(e)[:200]}, ensure_ascii=True) + "\n")
        except OSError:
            pass
    return 0


# ----------------------------------------------------------------------------------------------------------------------- CLI
def _iesire(obj, cod):
    if sys.stdout is not None:
        sys.stdout.write(json.dumps(obj, ensure_ascii=False) + "\n"); sys.stdout.flush()
    return cod


def _rand_public(r, cu_text=False):
    d = {k: r[k] for k in ("id", "cheie", "data", "tip", "id_programare", "cod", "ora_tinta", "expira_la", "stare", "pas", "incercari", "verificari",
                           "absente", "retrimis", "simulat", "rezultat", "sursa", "creat_la", "actualizat_la", "prima_lansare")}
    d["destinatar"] = "owner" if r["destinatar"] else None
    d["text_lungime"] = len(r["text"])
    if cu_text: d["text"] = r["text"]
    return d


def main(argv=None):
    ap = argparse.ArgumentParser(prog="wa_coada")
    sub = ap.add_subparsers(dest="cmd", required=True)
    for n in ("adauga", "listeaza", "stare", "heartbeat", "ruleaza", "proba", "arhiveaza"):
        p = sub.add_parser(n)
        if n in ("listeaza", "stare"):   # doar citire: si direct pe un dosar (ex. arhiva facuta de dezinstaleaza.ps1), fara configurare
            gc = p.add_mutually_exclusive_group(required=True); gc.add_argument("--config"); gc.add_argument("--dosar")
        elif n == "arhiveaza":           # copie coerenta a cozii (API-ul de backup SQLite), fara configurare
            p.add_argument("--dosar", required=True); p.add_argument("--tinta", required=True)
        else:
            p.add_argument("--config", required=True)
        if n == "adauga":
            p.add_argument("--tip", required=True); p.add_argument("--data", required=True); p.add_argument("--text-file", required=True)
            p.add_argument("--ora-tinta"); p.add_argument("--expira"); p.add_argument("--id-programare", default="")
            p.add_argument("--destinatar"); p.add_argument("--sursa", default="")
        if n == "listeaza":
            p.add_argument("--data"); p.add_argument("--stare", choices=STARI); p.add_argument("--cu-text", action="store_true")
        if n == "stare":
            g = p.add_mutually_exclusive_group(required=True); g.add_argument("--cod"); g.add_argument("--cheie")
        if n == "ruleaza":
            p.add_argument("--acum", help="ISO UTC AAAA-LL-ZZTHH:MM:SSZ; doar in modurile uscat / test")
    a = ap.parse_args(argv)
    if a.cmd == "arhiveaza":
        src = os.path.join(a.dosar, "coada.sqlite")
        if not os.path.isfile(src) or os.path.exists(a.tinta): return _iesire({"ok": False, "cod": "ARHIVA_REFUZ", "detalii": "sursa lipsa sau tinta exista"}, 1)
        if not os.path.exists(os.path.join(a.dosar, "OPRIT")): return _iesire({"ok": False, "cod": "ARHIVA_FARA_OPRIT", "detalii": "pune intai OPRIT"}, 1)
        # Jakarinos r3 P1: lacatul EXECUTORULUI tinut pe toata copia -> nicio trecere nu ruleaza (nici una inceputa inainte de OPRIT, care inca
        # asteapta o unealta si ar mai scrie rezultatul); ocupat = refuz, se reia dupa terminarea trecerii
        with lacat_executor(a.dosar) as liber:
            if not liber: return _iesire({"ok": False, "cod": "ARHIVA_EXECUTOR_OCUPAT", "detalii": "o trecere a executorului inca ruleaza; reia mai tarziu"}, 1)
            s = sqlite3.connect(src, timeout=60, isolation_level=None); d = sqlite3.connect(a.tinta)
            try:
                # bariera: lacatul de scriere luat si eliberat DUPA ce OPRIT exista -> orice scriere in curs s-a terminat inainte, iar orice adaugare
                # ulterioara vede OPRIT sub acelasi lacat (_insereaza) si e refuzata; executorul nu ruleaza (lacatul lui e al nostru)
                s.execute("BEGIN IMMEDIATE"); s.execute("COMMIT")
                s.backup(d)
            finally: d.close(); s.close()
        return _iesire({"ok": True, "tinta": a.tinta}, 0)
    if getattr(a, "dosar", None):
        if not os.path.isfile(os.path.join(a.dosar, "coada.sqlite")): return _iesire({"ok": False, "cod": "COADA_LIPSA"}, 1)
        cfg = types.SimpleNamespace(dosar=a.dosar)
    else:
        try:
            cfg = incarca_config(a.config)
        except EroareConfig as e:
            return _iesire({"ok": False, "cod": "CONFIGURARE", "detalii": str(e)}, 2)
    if a.cmd == "ruleaza":
        acum_fn = acum_real
        if a.acum:
            if cfg.mod == "productie": return _iesire({"ok": False, "cod": "ACUM_INTERZIS", "detalii": "--acum doar in modurile uscat / test"}, 2)
            try: fix = din_iso(a.acum)
            except ValueError: return _iesire({"ok": False, "cod": "ACUM_INVALID"}, 2)
            acum_fn = lambda: fix
        opriri = set(x for x in os.environ.get("WA_COADA_TEST_OPRIRE", "").split(",") if x) if cfg.mod == "test" else set()
        try: return _iesire({"ok": True, **ruleaza(cfg, acum_fn, opriri)}, 0)
        except EroareConfig as e: return _iesire({"ok": False, "cod": "CONFIGURARE", "detalii": str(e)}, 2)
    if a.cmd == "proba":
        lipsa = [k for k in ("python", "wa_send", "trimite", "wa_citeste", "sonda") if getattr(cfg, k) and not os.path.isfile(getattr(cfg, k))]
        try: c = Coada(cfg.dosar, FEL_COADA[cfg.mod]); c.inchide()
        except EroareConfig as e: return _iesire({"ok": False, "cod": "CONFIGURARE", "detalii": str(e)}, 2)
        return _iesire({"ok": not lipsa, "mod": cfg.mod, "lipsa": lipsa, "noapte_acum": e_noapte(acum_real()), "dosar": cfg.dosar}, 0 if not lipsa else 1)
    try: c = Coada(cfg.dosar, FEL_COADA.get(getattr(cfg, "mod", None)))
    except EroareConfig as e: return _iesire({"ok": False, "cod": "CONFIGURARE", "detalii": str(e)}, 2)
    try:
        if a.cmd == "adauga":
            try:
                with open(a.text_file, encoding="utf-8") as f: text = f.read()
            except (OSError, UnicodeDecodeError) as e:
                return _iesire({"ok": False, "cod": "TEXT_ILIZIBIL", "detalii": type(e).__name__}, 2)
            try:
                return _iesire(adauga(cfg, c, a.tip, a.data, text, a.ora_tinta, a.expira, a.id_programare, a.destinatar, a.sursa), 0)
            except Refuz as e:
                return _iesire({"ok": False, "cod": e.cod, "detalii": e.detalii}, 1)
        if a.cmd == "listeaza":
            q, par = "SELECT * FROM mesaje WHERE 1 = 1", []
            if a.data: q += " AND data = ?"; par.append(a.data)
            if a.stare: q += " AND stare = ?"; par.append(a.stare)
            rows = c.db.execute(q + " ORDER BY id", par).fetchall()
            return _iesire({"ok": True, "mesaje": [_rand_public(r, a.cu_text) for r in rows]}, 0)
        if a.cmd == "stare":
            r = c.db.execute("SELECT * FROM mesaje WHERE " + ("cod = ?" if a.cod else "cheie = ?"), (a.cod or a.cheie,)).fetchone()
            if r is None: return _iesire({"ok": False, "cod": "NEGASIT"}, 1)
            ev = [dict(x) for x in c.db.execute("SELECT la, eveniment, detalii FROM jurnal WHERE mesaj_id = ? ORDER BY id", (r["id"],)).fetchall()]
            return _iesire({"ok": True, "mesaj": _rand_public(r), "jurnal": ev}, 0)
        if a.cmd == "heartbeat":
            scrie_atomic(os.path.join(cfg.dosar, "heartbeat_coordonatoare.json"), json.dumps({"la": iso(acum_real())}))
            return _iesire({"ok": True}, 0)
    finally:
        c.inchide()
    return _iesire({"ok": False, "cod": "COMANDA"}, 2)


if __name__ == "__main__":
    sys.exit(main())
