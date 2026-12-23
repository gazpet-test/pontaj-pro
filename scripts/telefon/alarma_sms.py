# SMS de rezerva de pe telefonul Miloi (prin adb) catre UN SINGUR destinatar, cand serverul nu are internet de cel putin 15 minute.
# Python 3.13, doar biblioteca standard. Fiecare pornire = O verificare (programarea la 5 minute o face omul; scriptul nu instaleaza nimic).
#
#   python -X utf8 scripts/telefon/alarma_sms.py --config <fisier.json> [--stare <fisier.json>] [--activ] [--adb <cale>] [--serial <id>]
#   python -X utf8 scripts/telefon/alarma_sms.py --config <fisier.json> --proba-ecran [--activ]   (deschide compunerea si verifica ecranul, NU apasa Trimite)
#
# Destinatarul: DOAR din fisierul de configurare local {"destinatar": "+40...", "eticheta_ecran": "<optional>"}; lipsa / alta forma / chei in plus = refuz.
# Textul: DOAR din MESAJE (coduri fixe), fara text liber. Fara --activ: nimic pe telefon, doar spune ce ar face (starea simulata in <stare>.proba.json).
# Portile (toate, in ordinea din decide()): internet cazut = toate cele 3 tinte esueaza, in >= 3 verificari consecutive (pas <= 7 min) si >= 15 min de la
# prima verificare esuata; nu intre 22:00 si 07:00 (ora Romaniei); maximum 1 SMS (incercare) la 6 ore si 3 pe zi.
# INCIDENTUL e explicit in stare: se deschide la prima verificare cazuta si se inchide DOAR la o verificare reusita (internet revenit dovedit). Pauza
# planificatorului, repornirea sau curatarea istoricului NU il inchid. Dupa o incercare „in_curs” / „trimis” / „necunoscut” incidentul e „anuntat”: nicio alta
# trimitere pana se inchide (un SMS pe incident). Doar „esuat” sigur (nimic apasat) il lasa neanuntat (se reincearca in plafoane).
# Incercarea se scrie („in_curs”, impreuna cu marcajul incidentului) INAINTE de trimitere; o rulare intrerupta = „necunoscut”.
# Destinatarul se dovedeste DOAR din antetul conversatiei / campul destinatarului din ecranul de compunere (niciodata din lista de mesaje): exact un
# destinatar, altfel refuz; ecranul se citeste de doua ori si se apasa doar daca a doua citire da EXACT acelasi rezultat.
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
STARI_ANUNTAT = ("in_curs", "trimis", "necunoscut", "simulat")   # „esuat” sigur nu anunta incidentul
VERSIUNE_STARE = 2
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
    return {"versiune": VERSIUNE_STARE, "verificari": [], "sms": [], "incident": None}


def citeste_stare(cale):
    """Lipsa = goala. Orice abatere de forma = StareCorupta (fara plafon cunoscut nu se trimite nimic; fisierul NU se suprascrie).
    incident: null | {"inceput": <iso>, "anuntat": null | {"cheie": <text>, "stare": <STARI_ANUNTAT>}}; trebuie sa se potriveasca cu ultima verificare
    (cazuta = incident deschis, reusita = inchis): ambele se scriu in aceeasi scriere atomica, deci o nepotrivire = stare stricata."""
    if not os.path.exists(cale): return stare_goala()
    try:
        with open(cale, "rb") as f: s = json.loads(f.read().decode("utf-8"))
        if not isinstance(s, dict) or s.get("versiune") != VERSIUNE_STARE: raise ValueError
        if not isinstance(s.get("verificari"), list) or not isinstance(s.get("sms"), list) or "incident" not in s: raise ValueError
        for v in s["verificari"]:
            tc.din_iso(v["ora"])
            if type(v["cazut"]) is not bool: raise ValueError
        for m in s["sms"]:
            tc.din_iso(m["ora"])
            if m["stare"] not in STARI_SMS or m["cod"] not in MESAJE or not isinstance(m["cheie"], str): raise ValueError
            if m.get("incident") is not None: tc.din_iso(m["incident"])
        inc = s["incident"]
        if inc is not None:
            if not isinstance(inc, dict) or set(inc) != {"inceput", "anuntat"}: raise ValueError
            tc.din_iso(inc["inceput"])
            an = inc["anuntat"]
            if an is not None and (not isinstance(an, dict) or set(an) != {"cheie", "stare"} or not isinstance(an["cheie"], str)
                                   or an["stare"] not in STARI_ANUNTAT): raise ValueError
        if s["verificari"] and s["verificari"][-1]["cazut"] != (inc is not None): raise ValueError
    except (OSError, ValueError, KeyError, TypeError, AttributeError, UnicodeDecodeError):
        raise StareCorupta(cale)
    return s


def reconciliaza(s):
    """O incercare ramasa „in_curs” (rulare intrerupta) = „necunoscut”: nu se stie daca a plecat, nu se retrimite."""
    for m in s["sms"]:
        if m["stare"] == "in_curs": m["stare"], m["motiv"] = "necunoscut", "rulare intrerupta in timpul trimiterii"
    an = (s["incident"] or {}).get("anuntat")
    if an and an["stare"] == "in_curs": an["stare"] = "necunoscut"


def actualizeaza_incident(s, v):
    """SINGURUL loc care deschide / inchide incidentul. Verificare reusita (cel putin o tinta a raspuns) = internet revenit dovedit -> inchis.
    Verificare cazuta fara incident -> deschis (inceputul = aceasta verificare). Altfel neschimbat: pauza, repornire, curatare NU inchid.
    Intoarce „inchis” / „deschis” / None."""
    if not v["cazut"]:
        if s["incident"] is None: return None
        s["incident"] = None
        return "inchis"
    if s["incident"] is None:
        s["incident"] = {"inceput": v["ora"], "anuntat": None}
        return "deschis"
    return None


def curata(s, acum):
    """Taie istoricul vechi. Incidentul deschis NU se atinge, iar incercarea care il anunta ramane in istoric oricat de veche e."""
    s["verificari"] = s["verificari"][-PASTRARE_VERIFICARI:]
    an = (s["incident"] or {}).get("anuntat")
    pastrat = an["cheie"] if an else None
    s["sms"] = [m for m in s["sms"] if tc.din_iso(m["ora"]) > acum - PASTRARE_SMS or m["cheie"] == pastrat]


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
    """(trimite: bool, motiv, inceputul incidentului sau None). Fiecare poarta are motivul ei. Incidentul anuntat blocheaza PRIMUL, indiferent de serie
    (o pauza a planificatorului rupe seria, dar nu incidentul)."""
    serie = serie_cazuta(s["verificari"])
    if not serie: return False, "internet_ok", None
    inc = s["incident"]
    if inc is None: return False, "incident_lipsa", None               # nu se intampla pe fluxul normal (verificarea cazuta il deschide): refuz
    inceput_inc = tc.din_iso(inc["inceput"])
    if inc["anuntat"] is not None:
        return False, ("incident_deja_anuntat" if inc["anuntat"]["stare"] in ("trimis", "simulat") else "necunoscut_nu_se_retrimite"), inceput_inc
    inceput = tc.din_iso(serie[-1]["ora"])
    if acum - tc.din_iso(serie[0]["ora"]) > PAS_MAX: return False, "verificare_veche", None
    if len(serie) < MIN_VERIFICARI: return False, "prea_putine_verificari", inceput_inc
    if acum - inceput < MIN_DURATA: return False, "sub_15_minute", inceput_inc
    if tc.e_noapte(acum): return False, "noapte", inceput_inc
    sms = [(tc.din_iso(m["ora"]), m) for m in s["sms"]]
    if any(o > acum - PLAFON_INTERVAL for o, _ in sms): return False, "plafon_6_ore", inceput_inc
    if sum(1 for o, _ in sms if tc.zi_ro(o) == tc.zi_ro(acum)) >= PLAFON_ZI: return False, "plafon_zi", inceput_inc
    return True, "internet_cazut", inceput_inc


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
    def __init__(self, ok, motiv, x=None, y=None, bule=0, amprenta=None, antet=None):
        self.ok, self.motiv, self.x, self.y, self.bule, self.amprenta, self.antet = ok, motiv, x, y, bule, amprenta, antet
        self.id_uri = []


# Antetul conversatiei / campul destinatarului: noduri recunoscute DOAR dupa resource-id (lista de mai jos, de confirmat pe telefonul real cu --proba-ecran;
# un id necunoscut = refuz „antet_necunoscut”, se adauga in cod printr-un PR). Lista de mesaje nu dovedeste niciodata destinatarul.
ID_ANTET = (":id/conversation_title", ":id/toolbar_title", ":id/action_bar_title", ":id/recipient_chip", ":id/recipient_text_view")
ID_GRUP = ("group", "participant")                  # bucati de resource-id care arata o conversatie de grup / o lista de participanti = refuz
RE_MAI_MULTI = re.compile(r"[,;&]|\s(?:and|si|și)\s", re.I)
# Zona antetului: tot ce sta in banda de sus pana la marginea de jos a celui mai de jos nod de antet (fara containerele care coboara pana la compunere).
# Acolo, ORICE nod cu text / descriere trebuie sa fie recunoscut: un nod de antet care dovedeste destinatarul sau un buton din lista fixa de mai jos
# (descrieri, comparate fara majuscule). Un nod necunoscut (alt chip, alt nume, un subtitlu) = refuz „antet_nod_necunoscut”; un id cu „recipient” / „chip”
# oriunde pe ecran care nu e in ID_ANTET = la fel. Lista se completeaza doar printr-un PR, dupa --proba-ecran pe telefonul real.
BUTOANE_ANTET = ("navigate up", "back", "înapoi", "inapoi", "navigați în sus", "navigati in sus", "more options", "mai multe opțiuni",
                 "mai multe optiuni", "call", "apelați", "apelati", "apel", "video call", "apel video", "search", "căutați", "cautati")
ID_DESTINATARI = ("recipient", "chip")


def _valoare(n):
    """Valoarea afisata a unui nod: textul; daca lipseste, descrierea (content-desc)."""
    t = n.get("text", "").strip()
    return t if t else n.get("content-desc", "").strip()


def _limite(n):
    m = RE_LIMITE.fullmatch(n.get("bounds", ""))
    if not m: return None
    x1, y1, x2, y2 = map(int, m.groups())
    return (x1, y1, x2, y2) if x2 > x1 and y2 > y1 else None


def _e_numar(x):
    return bool(RE_FORMA_NUMAR.fullmatch(x)) and sum(ch.isdigit() for ch in x) >= 9


def _dovedeste(valoare, tinta, eticheta):
    """Valoarea INTREAGA a antetului e exact un destinatar = cel din configurare: eticheta exacta sau UN numar care se normalizeaza la tinta."""
    if eticheta is not None and valoare == eticheta: return True
    return _e_numar(valoare) and tc.norm_numar(valoare) == tinta


def analizeaza_antet(noduri, numar, eticheta, sus_de):
    """Destinatarul din antet / campul destinatarului. (motiv de refuz sau None, [(resource-id, valoare, limite)]).
    Fiecare nod de antet trebuie sa dovedeasca singur exact destinatarul si sa stea deasupra liniei `sus_de` (marginea de sus a campului de compunere)."""
    tinta = tc.norm_numar(numar)
    if any(g in n.get("resource-id", "").lower() for n in noduri for g in ID_GRUP): return "conversatie_de_grup", []
    antet = [n for n in noduri if n.get("resource-id", "").endswith(ID_ANTET)]
    if not antet: return "antet_necunoscut", []
    valori = []
    for n in antet:
        v, l = _valoare(n), _limite(n)
        if l is None or l[3] > sus_de: return "antet_in_afara_zonei", []
        for x in [v] + [t.strip() for t in _texte(n)]:                # textul SI descrierea nodului de antet dovedesc fiecare destinatarul
            if not _dovedeste(x, tinta, eticheta):
                return ("mai_multi_destinatari" if RE_MAI_MULTI.search(x) else "destinatar_neconfirmat"), []
        valori.append((n.get("resource-id", ""), v, l))
    zona_jos = max(l[3] for _, _, l in valori)
    for n in noduri:
        if any(n is a for a in antet) or _e_trimite(n): continue      # butonul Trimite are poarta lui (exact unul, verificat mai jos)
        texte = [t.strip() for t in _texte(n) if t.strip()]
        if not texte: continue
        if any(k in n.get("resource-id", "").lower() for k in ID_DESTINATARI): return "antet_nod_necunoscut", []
        l = _limite(n)
        if l is None: return "antet_nod_necunoscut", []                 # nod cu text fara pozitie: nu se poate dovedi ca e in afara antetului
        if l[1] < zona_jos and l[3] <= sus_de and not all(t.lower() in BUTOANE_ANTET for t in texte):
            return "antet_nod_necunoscut", []
    return None, valori


def analizeaza_compunere(noduri, numar, text, eticheta=None):
    """Ecranul de dupa SENDTO, INAINTE de orice apasare. Pregatire(ok, motiv, x, y, bule, amprenta). Orice nepotrivire = ok False (nu se apasa nimic).
    amprenta = tot ce a decis apasarea (aplicatia, antetul, campul, butonul, bulele): a doua citire trebuie sa dea exact aceeasi amprenta."""
    pachet = noduri[0].get("package", "")
    if pachet == PACHET_BLOCARE: return Pregatire(False, "ecran_blocat")
    if pachet not in APLICATII_SMS: return Pregatire(False, "aplicatie_neasteptata")
    if any(n.get("package", "") != pachet for n in noduri): return Pregatire(False, "ecran_amestecat")
    campuri = [n for n in noduri if n.get("class") == "android.widget.EditText"]
    if [n.get("text") for n in campuri].count(text) != 1: return Pregatire(False, "text_diferit_in_compunere")
    if any(n.get("text") not in ("", text) and n.get("text") != n.get("hint") for n in campuri): return Pregatire(False, "alt_text_in_campuri")
    lc = _limite([n for n in campuri if n.get("text") == text][0])
    if lc is None: return Pregatire(False, "compunere_fara_limite")
    tinta = tc.norm_numar(numar)
    for n in noduri:                                                  # aparare suplimentara: alt numar oriunde pe ecran = refuz (NU dovedeste nimic)
        for x in _texte(n):
            if _e_numar(x.strip()) and tc.norm_numar(x) not in (None, tinta): return Pregatire(False, "alt_numar_pe_ecran")
    motiv, antet = analizeaza_antet(noduri, numar, eticheta, lc[1])
    if motiv: return Pregatire(False, motiv)
    butoane = [n for n in noduri if _e_trimite(n)]
    if len(butoane) != 1: return Pregatire(False, "buton_trimite_neunic")
    b = butoane[0]
    if b.get("enabled") != "true": return Pregatire(False, "buton_trimite_inactiv")
    lb = _limite(b)
    if lb is None: return Pregatire(False, "buton_fara_limite")
    x1, y1, x2, y2 = lb
    bule = sum(1 for n in noduri if n.get("class") != "android.widget.EditText" and n.get("text") == text)
    amprenta = (pachet, tuple(antet), lc, lb, bule)
    return Pregatire(True, "gata", (x1 + x2) // 2, (y1 + y2) // 2, bule, amprenta, tuple((r, v) for r, v, _ in antet))


def rezultat_dupa_apasare(noduri, pachet_inainte, text, bule_inainte, antet_inainte=None):
    """„trimis” DOAR daca: aceeasi aplicatie, acelasi antet, campul de compunere gol, exact o bula noua cu textul si niciun text de esec.
    Altfel „necunoscut”."""
    if not noduri or noduri[0].get("package") != pachet_inainte: return "necunoscut", "ecran_schimbat_dupa_apasare"
    if antet_inainte is not None:
        dupa = tuple((n.get("resource-id", ""), _valoare(n)) for n in noduri if n.get("resource-id", "").endswith(ID_ANTET))
        if dupa != antet_inainte: return "necunoscut", "antet_schimbat_dupa_apasare"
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
        """Pasii fara apasare. Intoarce (Pregatire, pachet). Ecranul de compunere se citeste de DOUA ori: a doua citire, imediat inainte de apasare,
        trebuie sa treaca toate verificarile si sa dea EXACT aceeasi amprenta (alt ecran / alt destinatar / alt text / alt buton = nu se apasa)."""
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
            p = analizeaza_compunere(noduri, numar, text, self.eticheta)
            p.id_uri = sorted({n.get("resource-id", "") for n in noduri} - {""})   # doar id-uri (fara texte): pentru calibrarea pe telefonul real
            if not p.ok: return p, None
            noduri2 = self._ecran()                                    # reverificarea integrala, imediat inainte de apasare
            p2 = analizeaza_compunere(noduri2, numar, text, self.eticheta)
        except (tc.AdbEroare, EcranIlizibil) as e:
            return Pregatire(False, f"inainte_de_apasare: {type(e).__name__}"), None
        if not p2.ok: return Pregatire(False, f"reverificare: {p2.motiv}"), None
        if p2.amprenta != p.amprenta: return Pregatire(False, "ecran_schimbat_inainte_de_apasare"), None
        p2.id_uri = p.id_uri
        return p2, noduri2[0].get("package")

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
        return rezultat_dupa_apasare(noduri, pachet, text, p.bule, p.antet)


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
        _afis({"proba_ecran": p.ok, "motiv": p.motiv, "id_uri_ecran": getattr(p, "id_uri", []),
               "nota": "Trimite NU a fost apasat; sterge ciorna de pe telefon."})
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
    v = {"ora": tc.iso_ro(t), "cazut": not any(tinte), "tinte": tinte}
    s["verificari"].append(v)
    ev = actualizeaza_incident(s, v)                                  # in ACEEASI scriere atomica cu verificarea
    curata(s, t)
    tc.scrie_json_atomic(cale, s)
    da, motiv, inceput = decide(s, t)
    _afis({"verificare": tinte, "decizie": "trimite" if da else "nimic", "motiv": motiv, "activ": a.activ, "incident": ev or ("deschis_deja" if s["incident"] else None)})
    if not da: return COD_OK
    cod = "INTERNET_CAZUT"
    rand = {"cheie": secrets.token_hex(16), "ora": tc.iso_ro(t), "cod": cod, "incident": tc.iso_ro(inceput), "stare": "in_curs", "motiv": ""}
    if not a.activ:
        rand["stare"], rand["motiv"] = "simulat", "fara --activ"
        s["sms"].append(rand); s["incident"]["anuntat"] = {"cheie": rand["cheie"], "stare": "simulat"}; tc.scrie_json_atomic(cale, s)
        _afis({"ar_trimite": cod, "destinatar": masca(numar), "text": MESAJE[cod]}); return COD_OK
    s["sms"].append(rand); s["incident"]["anuntat"] = {"cheie": rand["cheie"], "stare": "in_curs"}
    tc.scrie_json_atomic(cale, s)                                     # intentia + incidentul anuntat scrise INAINTE de trimitere (L04 / L05)
    try: stare, motiv = trimitator.trimite(numar, MESAJE[cod])
    except Exception as e: stare, motiv = "necunoscut", f"exceptie {type(e).__name__}"
    if stare not in ("trimis", "esuat", "necunoscut"): stare, motiv = "necunoscut", f"rezultat nerecunoscut {stare!r}"
    rand["stare"], rand["motiv"] = stare, motiv
    if stare == "esuat": s["incident"]["anuntat"] = None               # esuat SIGUR (nimic apasat): incidentul ramane neanuntat
    else: s["incident"]["anuntat"]["stare"] = stare                   # trimis / necunoscut: incidentul ramane anuntat pana revine internetul
    tc.scrie_json_atomic(cale, s)
    _afis({"sms": cod, "destinatar": masca(numar), "rezultat": stare, "motiv": motiv})
    return {"trimis": COD_OK, "esuat": COD_ESUAT}.get(stare, COD_NECUNOSCUT)


if __name__ == "__main__":
    sys.exit(ruleaza())
