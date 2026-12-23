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
# Destinatarul se dovedeste DOAR din top_app_bar-ul conversatiei Google Messages, pe structura masurata pe telefonul real (niciodata din lista de mesaje):
# exact un nume = eticheta / numarul din configurare, nimic altceva in antet, niciun camp de destinatari; altfel refuz; ecranul se citeste de doua ori si se apasa doar daca a doua citire da EXACT acelasi rezultat.
# Coduri de iesire: 0 nimic de trimis / trimis / simulat | 2 configurare sau argumente | 3 stare corupta (nu se trimite) | 4 SMS esuat sigur (nimic apasat)
#                   | 5 rezultat necunoscut (nu se retrimite) | 6 alta instanta ruleaza.
import os, re, sys, json, time, socket, secrets, argparse, datetime, unicodedata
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
P_GM = "com.google.android.apps.messaging"
APLICATII_SMS = (P_GM,)            # DOAR Google Messages: singura structura masurata pe telefonul real (r4); alta aplicatie = refuz
PACHET_BLOCARE = "com.android.systemui"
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


class Nod(dict):
    """Un nod din dump: atributele (dict) + parintele in arbore (Nod sau None). Containerul se dovedeste din arbore, nu din pozitie (r4)."""
    __slots__ = ("parinte",)


def citeste_ecran(raw):
    """Iesirea `uiautomator dump /dev/tty` -> lista de noduri Nod, in ordinea documentului. Continut extern: fara DOCTYPE / ENTITY, doar <hierarchy>.
    Parcurgere fara recursie (un arbore foarte adanc nu poate opri scriptul cu RecursionError)."""
    t = raw.decode("utf-8", "replace")
    if "<!DOCTYPE" in t or "<!ENTITY" in t: raise EcranIlizibil("dump cu DOCTYPE / ENTITY")
    i, j = t.find("<hierarchy"), t.find("</hierarchy>")
    if i < 0 or j < 0: raise EcranIlizibil("dump fara <hierarchy>")
    try: rad = ET.fromstring(t[i:j + len("</hierarchy>")])
    except ET.ParseError: raise EcranIlizibil("dump XML invalid")
    noduri, stiva = [], [(c, None) for c in reversed(list(rad))]
    while stiva:
        el, p = stiva.pop()
        if el.tag != "node": continue
        n = Nod(el.attrib); n.parinte = p; noduri.append(n)
        stiva.extend((c, n) for c in reversed(list(el)))
    if not noduri: raise EcranIlizibil("dump fara noduri")
    return noduri


def _texte(n):
    return [x for x in (n.get("text", ""), n.get("content-desc", "")) if x]


class Pregatire:
    def __init__(self, ok, motiv, x=None, y=None, bule=0, amprenta=None, antet=None):
        self.ok, self.motiv, self.x, self.y, self.bule, self.amprenta, self.antet = ok, motiv, x, y, bule, amprenta, antet
        self.id_uri = []


# Structura MASURATA pe telefonul real (Google Messages, ecran 1080x2340, deschis cu SENDTO smsto:<numar>; r4). Nodurile se recunosc dupa resource-id
# (Compose: eticheta de test, cu sau fara prefixul „<pachet>:id/”) si dupa ARBORE (containerul), nu dupa pozitie:
#   ConversationScreenUi (exact unul)
#     top_app_bar (exact unul, in ConversationScreenUi) -> sub el se accepta DOAR: butoanele cu descrierile din BUTOANE_ANTET (TOATE, fiecare exact o data,
#       in afara randului de titlu), top_app_bar_title_row (exact unul, fara text propriu), monogram_test_tag / GlideMonogram (fara text), invelisuri fara
#       resource-id si fara text, si EXACT UN nod cu text = numele destinatarului (fara resource-id, fara descriere, in randul de titlu).
#     message_list (cel mult una): mesajele; nu dovedesc nimic.
#     compose_message_text (exact unul, in afara antetului si a listei): textul fix, exact.
#     Compose:Draft:Send (exact unul, in afara antetului si a listei): fara descrierea de mesaj VOCAL (cu caseta goala, acelasi loc inregistreaza vocal).
# Orice id / text / descriere in plus in top_app_bar, orice camp de destinatari oriunde (ecran „conversatie noua”, chip, „Catre”), lipsa
# ConversationScreenUi / top_app_bar = refuz. Textele se compara dupa normalizare (fara diacritice, fara majuscule, spatii unice).
# Lista se schimba doar printr-un PR, dupa --proba-ecran pe telefonul real (ieseste lista id-urilor, fara texte).
RID_ECRAN, RID_ANTET, RID_LISTA, RID_TITLU = "ConversationScreenUi", "top_app_bar", "message_list", "top_app_bar_title_row"
RID_MONOGRAMA = ("monogram_test_tag", "GlideMonogram")
RID_COMPUNERE, RID_TRIMITE = "compose_message_text", "Compose:Draft:Send"
BUTOANE_ANTET = ("inapoi", "apeleaza", "video", "mai mult")          # normalizate (masurat: „Înapoi”, „Apelează”, „Video”, „Mai mult”)
SEMNE_VOCAL = ("vocal", "voice", "inregistr", "record", "audio")    # normalizate: butonul de trimitere arata inregistrarea unui mesaj vocal
ID_GRUP = ("group", "participant")                                  # bucati de resource-id: conversatie de grup / lista de participanti = refuz
ID_DESTINATARI = ("recipient", "chip", "contact_pick", "to_field")  # bucati de resource-id: camp / chip de destinatari, oriunde = refuz
TEXTE_DESTINATARI = ("catre", "to", "conversatie noua", "new conversation", "incepe conversatia", "start chat")   # normalizate, fara „:” final
RE_MAI_MULTI = re.compile(r"[,;&]|\s(?:and|si)\s", re.I)


def norm_txt(x):
    """Comparatia textelor de pe ecran: NFKD, fara semne diacritice (Mn: ă/â/î/ș/ş/ț/ţ -> litera de baza), fara majuscule, spatii unice."""
    d = unicodedata.normalize("NFKD", x or "")
    return " ".join("".join(c for c in d if unicodedata.category(c) != "Mn").casefold().split())


def _rid(n):
    r = n.get("resource-id", "")
    return r[len(P_GM) + 4:] if r.startswith(P_GM + ":id/") else r


def _sub(n, stramos):
    """n e descendent (strict) al lui `stramos` in arborele dump-ului."""
    p = getattr(n, "parinte", None)
    while p is not None:
        if p is stramos: return True
        p = getattr(p, "parinte", None)
    return False


def _cu_id(noduri, rid):
    return [n for n in noduri if _rid(n) == rid]


def _valoare(n):
    """Valoarea afisata a unui nod: textul; daca lipseste, descrierea (content-desc)."""
    t = n.get("text", "").strip()
    return t if t else n.get("content-desc", "").strip()


def _limite(n):
    m = RE_LIMITE.fullmatch(n.get("bounds", ""))
    if not m: return None
    x1, y1, x2, y2 = map(int, m.groups())
    return (x1, y1, x2, y2) if x2 > x1 and y2 > y1 else None


def _cuprins(a, b):
    return b[0] <= a[0] and b[1] <= a[1] and a[2] <= b[2] and a[3] <= b[3]


def _e_numar(x):
    return bool(RE_FORMA_NUMAR.fullmatch(x)) and sum(ch.isdigit() for ch in x) >= 9


def _dovedeste(valoare, tinta, eticheta):
    """Valoarea INTREAGA a titlului e exact un destinatar = cel din configurare: eticheta (dupa normalizare) sau UN numar care se normalizeaza la tinta."""
    if eticheta is not None and norm_txt(valoare) == norm_txt(eticheta): return True
    return _e_numar(valoare) and tc.norm_numar(valoare) == tinta


def analizeaza_antet(noduri, numar, eticheta):
    """Destinatarul din top_app_bar (structura masurata, vezi sus). (motiv de refuz sau None, (nume, limitele numelui, limitele antetului) sau None)."""
    tinta = tc.norm_numar(numar)
    if any(g in _rid(n).lower() for n in noduri for g in ID_GRUP): return "conversatie_de_grup", None
    if any(k in _rid(n).lower() for n in noduri for k in ID_DESTINATARI): return "camp_destinatari", None
    ecr = _cu_id(noduri, RID_ECRAN)
    if len(ecr) != 1: return "ecran_neconversatie", None
    bare = _cu_id(noduri, RID_ANTET)
    if len(bare) != 1 or not _sub(bare[0], ecr[0]): return "antet_lipsa", None
    bara = bare[0]
    la = _limite(bara)
    if la is None: return "antet_lipsa", None
    if any(t.strip() for t in _texte(bara)): return "antet_nod_necunoscut", None    # containerul insusi nu are text / descriere (masurat); ar putea numi alt om
    liste = _cu_id(noduri, RID_LISTA)
    if len(liste) > 1: return "ecran_neconversatie", None
    for n in noduri:                                                  # in afara antetului si a listei de mesaje:
        if n is bara or _sub(n, bara) or any(n is l or _sub(n, l) for l in liste): continue
        texte = [t for t in _texte(n) if t.strip()]
        if not texte: continue
        if any(norm_txt(t).rstrip(":").strip() in TEXTE_DESTINATARI for t in texte): return "camp_destinatari", None   # „Catre”, „conversatie noua”
        l = _limite(n)
        if l is None or l[1] < la[3]: return "antet_nod_necunoscut", None              # text in afara containerului, dar peste banda antetului
    titluri = _cu_id(noduri, RID_TITLU)
    if len(titluri) != 1 or not _sub(titluri[0], bara): return "antet_nod_necunoscut", None
    titlu = titluri[0]
    nume, butoane = [], []
    for n in noduri:
        if not _sub(n, bara): continue
        r, t, d = _rid(n), n.get("text", "").strip(), n.get("content-desc", "").strip()
        if r == RID_TITLU or r in RID_MONOGRAMA:
            if t or d: return "antet_nod_necunoscut", None             # randul titlului / monograma: fara text propriu (masurat)
            continue
        if r: return "antet_nod_necunoscut", None                       # alt resource-id sub antet (chip, subtitlu, ...)
        if not t and not d: continue                                  # invelis fara text
        if t and not d and _sub(n, titlu): nume.append(n); continue
        if d and not t and not _sub(n, titlu) and norm_txt(d) in BUTOANE_ANTET: butoane.append(norm_txt(d)); continue
        return "antet_nod_necunoscut", None                            # orice alt text / descriere in antet
    if sorted(butoane) != sorted(BUTOANE_ANTET): return "antet_nod_necunoscut", None   # lipsa sau dublat
    if len(nume) != 1: return ("mai_multi_destinatari" if nume else "destinatar_neconfirmat"), None
    v = nume[0].get("text", "").strip()
    if not _dovedeste(v, tinta, eticheta): return ("mai_multi_destinatari" if RE_MAI_MULTI.search(norm_txt(v)) else "destinatar_neconfirmat"), None
    ln = _limite(nume[0])
    if ln is None or not _cuprins(ln, la): return "antet_in_afara_zonei", None
    return None, (v, ln, la)


def _in_afara(n, noduri):
    """Nodul nu sta in antet si nici in lista de mesaje."""
    return not any(_sub(n, c) for c in noduri if _rid(c) in (RID_ANTET, RID_LISTA))


def _bule(noduri, text):
    return sum(1 for n in noduri if _rid(n) != RID_COMPUNERE and n.get("class") != "android.widget.EditText" and n.get("text") == text)


def analizeaza_compunere(noduri, numar, text, eticheta=None):
    """Ecranul de dupa SENDTO, INAINTE de orice apasare. Pregatire(ok, motiv, x, y, bule, amprenta). Orice nepotrivire = ok False (nu se apasa nimic).
    amprenta = tot ce a decis apasarea (aplicatia, numele din antet, campul, butonul, bulele): a doua citire trebuie sa dea exact aceeasi amprenta."""
    pachet = noduri[0].get("package", "")
    if pachet == PACHET_BLOCARE: return Pregatire(False, "ecran_blocat")
    if pachet not in APLICATII_SMS: return Pregatire(False, "aplicatie_neasteptata")
    if any(n.get("package", "") != pachet for n in noduri): return Pregatire(False, "ecran_amestecat")
    tinta = tc.norm_numar(numar)
    for n in noduri:                                                  # aparare suplimentara: alt numar oriunde pe ecran = refuz (NU dovedeste nimic)
        for x in _texte(n):
            if _e_numar(x.strip()) and tc.norm_numar(x) not in (None, tinta): return Pregatire(False, "alt_numar_pe_ecran")
    motiv, antet = analizeaza_antet(noduri, numar, eticheta)
    if motiv: return Pregatire(False, motiv)
    nume, ln, la = antet
    campuri = _cu_id(noduri, RID_COMPUNERE)
    if len(campuri) != 1: return Pregatire(False, "compunere_neunica")
    c = campuri[0]
    if c.get("text") != text: return Pregatire(False, "text_diferit_in_compunere")
    if any(n.get("class") == "android.widget.EditText" and n is not c for n in noduri): return Pregatire(False, "alt_camp_de_text")
    lc = _limite(c)
    if lc is None or not _in_afara(c, noduri) or lc[1] < la[3]: return Pregatire(False, "compunere_in_afara_zonei")
    butoane = _cu_id(noduri, RID_TRIMITE)
    if len(butoane) != 1: return Pregatire(False, "buton_trimite_neunic")
    b = butoane[0]
    if any(s in norm_txt(t) for m in [b] + [n for n in noduri if _sub(n, b)] for t in _texte(m) for s in SEMNE_VOCAL):
        return Pregatire(False, "buton_mesaj_vocal")                  # caseta „goala” pentru aplicatie: apasarea ar inregistra un mesaj vocal
    if b.get("enabled") != "true": return Pregatire(False, "buton_trimite_inactiv")
    lb = _limite(b)
    if lb is None: return Pregatire(False, "buton_fara_limite")
    if not _in_afara(b, noduri) or lb[1] < la[3]: return Pregatire(False, "buton_in_afara_zonei")
    x1, y1, x2, y2 = lb
    bule = _bule(noduri, text)
    amprenta = (pachet, nume, ln, la, lc, lb, bule)
    return Pregatire(True, "gata", (x1 + x2) // 2, (y1 + y2) // 2, bule, amprenta, nume)


def rezultat_dupa_apasare(noduri, pachet_inainte, text, bule_inainte, antet_inainte=None, numar=None, eticheta=None):
    """„trimis” DOAR daca: aceeasi aplicatie, acelasi destinatar dovedit in antet (aceeasi structura), campul de compunere fara textul nostru, exact o
    bula noua cu textul si niciun text de esec. Altfel „necunoscut”."""
    if not noduri or noduri[0].get("package") != pachet_inainte: return "necunoscut", "ecran_schimbat_dupa_apasare"
    if antet_inainte is not None:
        motiv, antet = analizeaza_antet(noduri, numar, eticheta)
        if motiv or antet[0] != antet_inainte: return "necunoscut", "antet_schimbat_dupa_apasare"
    if any((_rid(n) == RID_COMPUNERE or n.get("class") == "android.widget.EditText") and n.get("text") == text for n in noduri):
        return "necunoscut", "textul_a_ramas_in_compunere"
    if any(e in x.lower() for n in noduri for x in _texte(n) for e in TEXTE_ESEC): return "necunoscut", "semn_de_esec_pe_ecran"
    bule = _bule(noduri, text)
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
        return rezultat_dupa_apasare(noduri, pachet, text, p.bule, p.antet, numar, self.eticheta)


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
