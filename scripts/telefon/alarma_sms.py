# SMS de rezerva de pe telefonul Miloi (prin adb) catre UN SINGUR destinatar, cand serverul nu are internet de cel putin 15 minute.
# Python 3.13, doar biblioteca standard. Fiecare pornire = O verificare (programarea la 5 minute o face omul; scriptul nu instaleaza nimic).
#
#   python -X utf8 scripts/telefon/alarma_sms.py --config <fisier.json> [--stare <fisier.json>] [--activ] [--adb <cale>] [--serial <id>]
#   python -X utf8 scripts/telefon/alarma_sms.py --config <fisier.json> --proba-ecran [--activ]   (deschide compunerea si verifica ecranul, NU apasa Trimite)
#
# Destinatarul: DOAR din fisierul de configurare local {"destinatar": "+40...", "eticheta_ecran": "<optional>"}; lipsa / alta forma / chei in plus = refuz.
# Textul: DOAR din MESAJE (coduri fixe), fara text liber. Fara --activ: nimic pe telefon, doar spune ce ar face (starea simulata in <stare>.proba.json).
# Portile (toate, in ordinea din decide()): internet cazut = toate cele 3 tinte esueaza, in >= 3 verificari consecutive (pas <= 7 min) si >= 15 min de la
# prima verificare esuata; nu intre 22:00 si 07:00 (ora Romaniei); maximum 1 SMS (incercare) la 6 ore si 3 pe zi; un rezultat „necunoscut” in incidentul
# curent opreste orice retrimitere pana revine internetul. Incercarea se scrie („in_curs”) INAINTE de trimitere; o rulare intrerupta = „necunoscut”.
# Coduri de iesire: 0 nimic de trimis / trimis / simulat | 2 configurare sau argumente | 3 stare corupta (nu se trimite) | 4 SMS esuat sigur (nimic apasat)
#                   | 5 rezultat necunoscut (nu se retrimite) | 6 alta instanta ruleaza.
import os, re, sys, json, time, socket, secrets, argparse, datetime
import xml.etree.ElementTree as ET

AICI = os.path.dirname(os.path.abspath(__file__))
if AICI not in sys.path: sys.path.insert(0, AICI)
import telefon_comun as tc  # noqa: E402

COD_OK, COD_ARGUMENTE, COD_STARE, COD_ESUAT, COD_NECUNOSCUT, COD_OCUPAT = 0, 2, 3, 4, 5, 6

MESAJE = {  # lista FIXA; ASCII (un singur SMS GSM-7), fara date interne
    "INTERNET_CAZUT": "Server Gazpet: fara internet de peste 15 minute. Verificati routerul si furnizorul.",
}
TINTE = (("1.1.1.1", 443), ("8.8.8.8", 443), ("9.9.9.9", 443))   # trei furnizori diferiti, adrese IP (nu depind de DNS)
TIMEOUT_TINTA = 5
MIN_VERIFICARI = 3
MIN_DURATA = datetime.timedelta(minutes=15)
PAS_MAX = datetime.timedelta(minutes=7)        # doua verificari mai departate nu mai sunt „consecutive”
PLAFON_INTERVAL = datetime.timedelta(hours=6)
PLAFON_ZI = 3
STARE_IMPLICITA = r"C:\Users\Public\paw-data\telefon_miloi\alarma_sms_stare.json"
PASTRARE_VERIFICARI = 3000                     # ~10 zile la 5 minute: o serie cazuta lunga nu-si pierde inceputul
PASTRARE_SMS = datetime.timedelta(days=8)
STARI_SMS = ("in_curs", "trimis", "esuat", "necunoscut", "simulat")
RE_E164 = re.compile(r"\+[1-9][0-9]{7,14}")


# ----------------------------------------------------------------------------------------------------------------------- configurare
class ConfigRefuzata(Exception):
    pass


def citeste_config(cale):
    """{"destinatar": "+<E.164>", "eticheta_ecran": <optional>} -> (numar, eticheta). Orice abatere = ConfigRefuzata."""
    if not cale: raise ConfigRefuzata("--config lipsa")
    try:
        with open(cale, "rb") as f: o = json.loads(f.read().decode("utf-8"))
    except (OSError, ValueError, UnicodeDecodeError) as e:
        raise ConfigRefuzata(f"configurarea nu poate fi citita ({type(e).__name__})")
    if not isinstance(o, dict) or not set(o) <= {"destinatar", "eticheta_ecran"} or "destinatar" not in o:
        raise ConfigRefuzata("configurarea trebuie sa aiba exact cheia destinatar (si optional eticheta_ecran)")
    n = o["destinatar"]
    if not isinstance(n, str) or not RE_E164.fullmatch(n): raise ConfigRefuzata("destinatar invalid (forma +<cod tara><numar>, doar cifre)")
    et = o.get("eticheta_ecran")
    if et is not None and (not isinstance(et, str) or not (1 <= len(et) <= 60) or et != et.strip() or any(ord(c) < 32 for c in et)):
        raise ConfigRefuzata("eticheta_ecran invalida")
    return n, et


def masca(n):
    return n[:3] + "*" * (len(n) - 6) + n[-3:]


# ----------------------------------------------------------------------------------------------------------------------- stare
class StareCorupta(Exception):
    pass


def stare_goala():
    return {"versiune": 1, "verificari": [], "sms": []}


def citeste_stare(cale):
    """Lipsa = goala. Orice abatere de forma = StareCorupta (fara plafon cunoscut nu se trimite nimic; fisierul NU se suprascrie)."""
    if not os.path.exists(cale): return stare_goala()
    try:
        with open(cale, "rb") as f: s = json.loads(f.read().decode("utf-8"))
        if not isinstance(s, dict) or s.get("versiune") != 1: raise ValueError
        if not isinstance(s.get("verificari"), list) or not isinstance(s.get("sms"), list): raise ValueError
        for v in s["verificari"]:
            tc.din_iso(v["ora"])
            if type(v["cazut"]) is not bool: raise ValueError
        for m in s["sms"]:
            tc.din_iso(m["ora"])
            if m["stare"] not in STARI_SMS or m["cod"] not in MESAJE or not isinstance(m["cheie"], str): raise ValueError
            if m.get("incident") is not None: tc.din_iso(m["incident"])
    except (OSError, ValueError, KeyError, TypeError, AttributeError, UnicodeDecodeError):
        raise StareCorupta(cale)
    return s


def reconciliaza(s):
    """O incercare ramasa „in_curs” (rulare intrerupta) = „necunoscut”: nu se stie daca a plecat, nu se retrimite."""
    for m in s["sms"]:
        if m["stare"] == "in_curs": m["stare"], m["motiv"] = "necunoscut", "rulare intrerupta in timpul trimiterii"


def curata(s, acum):
    s["verificari"] = s["verificari"][-PASTRARE_VERIFICARI:]
    s["sms"] = [m for m in s["sms"] if tc.din_iso(m["ora"]) > acum - PASTRARE_SMS]


# ----------------------------------------------------------------------------------------------------------------------- internet
def sonda_tcp(gazda, port, timeout=TIMEOUT_TINTA):
    try:
        with socket.create_connection((gazda, port), timeout=timeout): return True
    except OSError:
        return False


def verifica_internet(sonda=sonda_tcp, tinte=TINTE):
    """[ok per tinta]. Cazut = toate False (o tinta raspunde = internetul merge)."""
    return [bool(sonda(g, p)) for g, p in tinte]


# ----------------------------------------------------------------------------------------------------------------------- decizia (pura)
def serie_cazuta(verificari):
    """Verificarile esuate consecutive de la sfarsit (cea mai noua prima); o verificare reusita sau o pauza > PAS_MAX opreste seria."""
    serie = []
    for v in reversed(verificari):
        if not v["cazut"]: break
        if serie and tc.din_iso(serie[-1]["ora"]) - tc.din_iso(v["ora"]) > PAS_MAX: break
        serie.append(v)
    return serie


def decide(s, acum):
    """(trimite: bool, motiv, inceputul incidentului sau None). Fiecare poarta are motivul ei."""
    serie = serie_cazuta(s["verificari"])
    if not serie: return False, "internet_ok", None
    inceput = tc.din_iso(serie[-1]["ora"])
    if acum - tc.din_iso(serie[0]["ora"]) > PAS_MAX: return False, "verificare_veche", None
    if len(serie) < MIN_VERIFICARI: return False, "prea_putine_verificari", inceput
    if acum - inceput < MIN_DURATA: return False, "sub_15_minute", inceput
    if tc.e_noapte(acum): return False, "noapte", inceput
    sms = [(tc.din_iso(m["ora"]), m) for m in s["sms"]]
    if any(m["stare"] in ("necunoscut", "in_curs") and o >= inceput for o, m in sms):
        return False, "necunoscut_nu_se_retrimite", inceput
    if any(o > acum - PLAFON_INTERVAL for o, _ in sms): return False, "plafon_6_ore", inceput
    if sum(1 for o, _ in sms if tc.zi_ro(o) == tc.zi_ro(acum)) >= PLAFON_ZI: return False, "plafon_zi", inceput
    return True, "internet_cazut", inceput


# ----------------------------------------------------------------------------------------------------------------------- trimiterea prin adb
APLICATII_SMS = ("com.google.android.apps.messaging", "com.samsung.android.messaging", "com.android.mms", "com.android.messaging")
PACHET_BLOCARE = "com.android.systemui"
DESC_TRIMITE = ("send", "send sms", "send message", "send mms", "trimite", "trimite sms", "trimite mesajul", "trimiteți", "trimiteți sms")
ID_TRIMITE = (":id/send_message_button_icon", ":id/send_message_button", ":id/send_button")
TEXTE_ESEC = ("not sent", "failed", "nu s-a trimis", "netrimis", "eroare", "error")
RE_FORMA_NUMAR = re.compile(r"[+0][0-9 ()\-.\u00a0]{8,24}")   # arata a numar de telefon: incepe cu + sau 0 (o data „23.12.2026” nu)
RE_LIMITE = re.compile(r"\[(\d+),(\d+)\]\[(\d+),(\d+)\]")
RE_PUTERE = re.compile(r"^\s*mWakefulness=(\w+)\s*$", re.M)
Q = r"'(?:[^']|'\\'')*'"
RE_CMD_AM = re.compile(r"am start -a android\.intent\.action\.SENDTO -d 'smsto:(\+[1-9][0-9]{7,14})' --es sms_body (" + Q + ")")
RE_CMD_TAP = re.compile(r"input tap (\d{1,5}) (\d{1,5})")


def verifica_sms(args):
    """Poarta pe FIECARE apel adb al alarmei: get-state | shell "dumpsys power" | exec-out "uiautomator dump /dev/tty" |
    shell "am start -a android.intent.action.SENDTO -d 'smsto:<E.164>' --es sms_body '<text din MESAJE>'" | shell "input tap X Y". Altceva = refuz."""
    if not args or not all(isinstance(x, str) for x in args): raise tc.AdbRefuzat("apel adb gol / nevalid")
    if args == ["get-state"] or args == ["shell", "dumpsys power"] or args == ["exec-out", "uiautomator dump /dev/tty"]: return
    if len(args) == 2 and args[0] == "shell":
        m = RE_CMD_AM.fullmatch(args[1])
        if m and m.group(2)[1:-1].replace("'\\''", "'") in MESAJE.values(): return
        if RE_CMD_TAP.fullmatch(args[1]): return
    raise tc.AdbRefuzat(f"apel adb nepermis pentru alarma: {args[:1]!r}")


class EcranIlizibil(Exception):
    pass


def citeste_ecran(raw):
    """Iesirea `uiautomator dump /dev/tty` -> lista de noduri (dict cu atributele). Continut extern: fara DOCTYPE / ENTITY, doar <hierarchy>."""
    t = raw.decode("utf-8", "replace")
    if "<!DOCTYPE" in t or "<!ENTITY" in t: raise EcranIlizibil("dump cu DOCTYPE / ENTITY")
    i, j = t.find("<hierarchy"), t.find("</hierarchy>")
    if i < 0 or j < 0: raise EcranIlizibil("dump fara <hierarchy>")
    try: rad = ET.fromstring(t[i:j + len("</hierarchy>")])
    except ET.ParseError: raise EcranIlizibil("dump XML invalid")
    noduri = [dict(n.attrib) for n in rad.iter("node")]
    if not noduri: raise EcranIlizibil("dump fara noduri")
    return noduri


def _texte(n):
    return [x for x in (n.get("text", ""), n.get("content-desc", "")) if x]


def _e_trimite(n):
    d = n.get("content-desc", "").strip().lower()
    rid = n.get("resource-id", "")
    return d in DESC_TRIMITE or any(rid.endswith(x) for x in ID_TRIMITE)


class Pregatire:
    def __init__(self, ok, motiv, x=None, y=None, bule=0):
        self.ok, self.motiv, self.x, self.y, self.bule = ok, motiv, x, y, bule


def analizeaza_compunere(noduri, numar, text, eticheta=None):
    """Ecranul de dupa SENDTO, INAINTE de orice apasare. Pregatire(ok, motiv, x, y, bule). Orice nepotrivire = ok False (nu se apasa nimic)."""
    pachet = noduri[0].get("package", "")
    if pachet == PACHET_BLOCARE: return Pregatire(False, "ecran_blocat")
    if pachet not in APLICATII_SMS: return Pregatire(False, "aplicatie_neasteptata")
    if any(n.get("package", "") != pachet for n in noduri): return Pregatire(False, "ecran_amestecat")
    campuri = [n for n in noduri if n.get("class") == "android.widget.EditText"]
    if [n.get("text") for n in campuri].count(text) != 1: return Pregatire(False, "text_diferit_in_compunere")
    if any(n.get("text") not in ("", text) and n.get("text") != n.get("hint") for n in campuri): return Pregatire(False, "alt_text_in_campuri")
    tinta = tc.norm_numar(numar)
    vazut, strain = False, False
    for n in noduri:
        for x in _texte(n):
            if eticheta is not None and x == eticheta: vazut = True
            if RE_FORMA_NUMAR.fullmatch(x.strip()) and sum(ch.isdigit() for ch in x) >= 9:
                c = tc.norm_numar(x)
                if c == tinta: vazut = True
                elif c is not None: strain = True
    if strain: return Pregatire(False, "alt_numar_pe_ecran")
    if not vazut: return Pregatire(False, "destinatar_neconfirmat")
    butoane = [n for n in noduri if _e_trimite(n)]
    if len(butoane) != 1: return Pregatire(False, "buton_trimite_neunic")
    b = butoane[0]
    if b.get("enabled") != "true": return Pregatire(False, "buton_trimite_inactiv")
    m = RE_LIMITE.fullmatch(b.get("bounds", ""))
    if not m: return Pregatire(False, "buton_fara_limite")
    x1, y1, x2, y2 = map(int, m.groups())
    if x2 <= x1 or y2 <= y1: return Pregatire(False, "buton_fara_limite")
    bule = sum(1 for n in noduri if n.get("class") != "android.widget.EditText" and n.get("text") == text)
    return Pregatire(True, "gata", (x1 + x2) // 2, (y1 + y2) // 2, bule)


def rezultat_dupa_apasare(noduri, pachet_inainte, text, bule_inainte):
    """„trimis” DOAR daca: aceeasi aplicatie, campul de compunere gol, exact o bula noua cu textul si niciun text de esec. Altfel „necunoscut”."""
    if not noduri or noduri[0].get("package") != pachet_inainte: return "necunoscut", "ecran_schimbat_dupa_apasare"
    if any(n.get("class") == "android.widget.EditText" and n.get("text") == text for n in noduri): return "necunoscut", "textul_a_ramas_in_compunere"
    if any(e in x.lower() for n in noduri for x in _texte(n) for e in TEXTE_ESEC): return "necunoscut", "semn_de_esec_pe_ecran"
    bule = sum(1 for n in noduri if n.get("class") != "android.widget.EditText" and n.get("text") == text)
    if bule != bule_inainte + 1: return "necunoscut", "bula_noua_neconfirmata"
    return "trimis", "predat_aplicatiei_de_mesaje"


class TrimitereAdb:
    """trimite(numar, text) -> (stare, motiv): „trimis” | „esuat” (sigur: nu s-a apasat nimic) | „necunoscut” (dupa apasare, orice dubiu).
    Cale: Android permite trimiterea directa doar aplicatiilor cu SEND_SMS; prin adb, fara root si fara aplicatie noua, ramane deschiderea compunerii
    (SENDTO smsto:) si apasarea butonului Trimite, cu ecranul verificat inainte (vezi README)."""

    def __init__(self, adb, eticheta=None, dormi=None, asteptare=3.0):
        self.adb, self.eticheta, self.asteptare = adb, eticheta, asteptare
        self.dormi = dormi or (lambda s: time.sleep(s))

    def _ecran(self):
        r = self.adb.ruleaza(["exec-out", "uiautomator dump /dev/tty"])
        if r.rc != 0: raise EcranIlizibil(f"uiautomator rc={r.rc}")
        return citeste_ecran(r.out)

    def pregateste(self, numar, text):
        """Pasii fara apasare. Intoarce (Pregatire, pachet)."""
        if not RE_E164.fullmatch(numar or "") or text not in MESAJE.values(): return Pregatire(False, "date_invalide"), None
        try:
            if not self.adb.prezent(): return Pregatire(False, "telefon_absent"), None
            r = self.adb.ruleaza(["shell", "dumpsys power"])
            st = RE_PUTERE.findall(r.text()) if r.rc == 0 else []
            if st != ["Awake"]: return Pregatire(False, "ecran_stins"), None
            inainte = self._ecran()
            if inainte[0].get("package") == PACHET_BLOCARE: return Pregatire(False, "ecran_blocat"), None
            r = self.adb.ruleaza(["shell", f"am start -a android.intent.action.SENDTO -d {tc.citeaza_sh('smsto:' + numar)} --es sms_body {tc.citeaza_sh(text)}"])
            if r.rc != 0 or "Error" in r.text() or "Error" in r.eroare(): return Pregatire(False, "intent_esuat"), None
            self.dormi(self.asteptare)
            noduri = self._ecran()
        except (tc.AdbEroare, EcranIlizibil) as e:
            return Pregatire(False, f"inainte_de_apasare: {type(e).__name__}"), None
        return analizeaza_compunere(noduri, numar, text, self.eticheta), noduri[0].get("package")

    def trimite(self, numar, text):
        p, pachet = self.pregateste(numar, text)
        if not p.ok: return "esuat", p.motiv
        try:                                                           # de aici incolo orice dubiu = necunoscut (nu se retrimite)
            r = self.adb.ruleaza(["shell", f"input tap {p.x} {p.y}"])
            if r.rc != 0: return "necunoscut", "apasare_cu_eroare"
            self.dormi(self.asteptare)
            noduri = self._ecran()
        except (tc.AdbEroare, EcranIlizibil) as e:
            return "necunoscut", f"dupa_apasare: {type(e).__name__}"
        return rezultat_dupa_apasare(noduri, pachet, text, p.bule)


# ----------------------------------------------------------------------------------------------------------------------- rulare
def _afis(o):
    print(json.dumps(o, ensure_ascii=True), flush=True)


def ruleaza(argv=None, sonda=sonda_tcp, acum=None, trimitator=None):
    ap = argparse.ArgumentParser(description="SMS de rezerva cand serverul nu are internet.")
    ap.add_argument("--config")
    ap.add_argument("--stare", default=STARE_IMPLICITA)
    ap.add_argument("--activ", action="store_true")
    ap.add_argument("--proba-ecran", action="store_true")
    ap.add_argument("--adb")
    ap.add_argument("--serial")
    ap.add_argument("--timeout-adb", type=int, default=30)
    try: a = ap.parse_args(argv)
    except SystemExit as e: return COD_ARGUMENTE if e.code else COD_OK
    try: numar, eticheta = citeste_config(a.config)
    except ConfigRefuzata as e:
        _afis({"refuz": str(e)}); return COD_ARGUMENTE
    if trimitator is None and a.activ:
        trimitator = TrimitereAdb(tc.Adb(a.adb, a.serial, a.timeout_adb, verifica=verifica_sms), eticheta)
    if a.proba_ecran:
        if not a.activ:
            _afis({"ar_face": "deschide compunerea SMS si verifica ecranul, fara apasare", "destinatar": masca(numar)}); return COD_OK
        p, _ = trimitator.pregateste(numar, MESAJE["INTERNET_CAZUT"])
        _afis({"proba_ecran": p.ok, "motiv": p.motiv, "nota": "Trimite NU a fost apasat; sterge ciorna de pe telefon."})
        return COD_OK if p.ok else COD_ESUAT
    cale = os.path.abspath(a.stare if a.activ else a.stare + ".proba.json")
    os.makedirs(os.path.dirname(cale), exist_ok=True)
    try:
        with tc.Lacat(cale + ".lacat"):
            return _o_verificare(a, cale, numar, sonda, acum, trimitator)
    except tc.LacatOcupat:
        _afis({"eroare": "alta instanta ruleaza deja"}); return COD_OCUPAT


def _o_verificare(a, cale, numar, sonda, acum, trimitator):
    try: s = citeste_stare(cale)
    except StareCorupta:
        _afis({"eroare": "stare corupta: nu se trimite nimic (fisierul nu e suprascris)", "stare": cale}); return COD_STARE
    reconciliaza(s)
    t = acum or tc.acum_utc()
    tinte = verifica_internet(sonda)
    s["verificari"].append({"ora": tc.iso_ro(t), "cazut": not any(tinte), "tinte": tinte})
    curata(s, t)
    tc.scrie_json_atomic(cale, s)
    da, motiv, inceput = decide(s, t)
    _afis({"verificare": tinte, "decizie": "trimite" if da else "nimic", "motiv": motiv, "activ": a.activ})
    if not da: return COD_OK
    cod = "INTERNET_CAZUT"
    rand = {"cheie": secrets.token_hex(16), "ora": tc.iso_ro(t), "cod": cod, "incident": tc.iso_ro(inceput), "stare": "in_curs", "motiv": ""}
    if not a.activ:
        rand["stare"], rand["motiv"] = "simulat", "fara --activ"
        s["sms"].append(rand); tc.scrie_json_atomic(cale, s)
        _afis({"ar_trimite": cod, "destinatar": masca(numar), "text": MESAJE[cod]}); return COD_OK
    s["sms"].append(rand); tc.scrie_json_atomic(cale, s)              # intentia scrisa INAINTE de trimitere (L04 / L05)
    try: stare, motiv = trimitator.trimite(numar, MESAJE[cod])
    except Exception as e: stare, motiv = "necunoscut", f"exceptie {type(e).__name__}"
    if stare not in ("trimis", "esuat", "necunoscut"): stare, motiv = "necunoscut", f"rezultat nerecunoscut {stare!r}"
    rand["stare"], rand["motiv"] = stare, motiv
    tc.scrie_json_atomic(cale, s)
    _afis({"sms": cod, "destinatar": masca(numar), "rezultat": stare, "motiv": motiv})
    return {"trimis": COD_OK, "esuat": COD_ESUAT}.get(stare, COD_NECUNOSCUT)


if __name__ == "__main__":
    sys.exit(ruleaza())
