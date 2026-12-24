# Colectorul WhatsApp: proces pe server, independent de Claude, care aduce periodic in BD mesajele noi DOAR din conversatiile din lista alba
# (wa.srv_lista_alba: contactele active cu fire nedeschis-inchise), cu fereastra suprapusa, deduplicare in BD si progres salvat DOAR dupa persistare.
# Specificatia: docs/wa/CONTINUITATE_WHATSAPP.md §3. Ce se citeste e CONTINUT EXTERN: se stocheaza, nu se interpreteaza, nu se executa.
#   python -I -X utf8 wa_colector.py --o-data [--n 40] [--doar-cont owner|asistent]        # o trecere, apoi iese (pentru Task Scheduler)
#   python -I -X utf8 wa_colector.py --interval 300 [--n 40]                               # bucla (Ctrl+C opreste)
#   Codul de iesire al unei treceri (--o-data): 0 = lista alba citita, toate conversatiile ok SI complete; 4 = toate ok, dar cel putin o citire
#   neconcludenta / incompleta; 1 = cel putin o conversatie esuata / gol nesemnalat; 2 = configurare; 3 = BD (conexiune / lista alba ilizibila);
#   5 = trecerea s-a oprit la lucrul manual (WA_MANUAL_FISIER, .wa_manual proaspat: conversatiile ramase nu au fost atinse, se reiau la trecerea urmatoare).
# Conexiunea: WA_DB_DSN (forma URI, fara parola) + pgpass; browserul: WA_CDP_OWNER / WA_CDP_ASISTENT = portul CDP (loopback) al fiecarui cont. Exclusivitatea
#   tab-ului e OBLIGATORIE: WA_LACAT_TAB_DIR (lacatul wa_jurnal.LacatTab, luat pe toata trecerea; TOATE uneltele care folosesc tab-ul il iau). Fara el = cod 2.
# Legarea mesaj -> conversatie (DOM-ul real din 08.12.2026: data-id = DOAR id-ul mesajului, hex, fara JID; docs/wa/CONTINUITATE_WHATSAPP.md §3.1):
#   * deschiderea (decizia owner-ului 09.12.2026: fara reincarcarea paginii la fiecare conversatie): pagina e verificata (si incarcata doar daca nu e) O DATA pe
#     trecere; fiecare conversatie porneste dintr-o stare curata („Detalii contact” inchis, caseta de cautare goala), se cauta numarul in caseta de cautare din
#     bara laterala si se apasa rezultatul UNIC din sectiunea „Conversatii” al carui titlu = eticheta exacta sau numarul (altfel ABORT_CAUTARE, nimic scris),
#     se asteapta schimbarea conversatiei si se goleste caseta; interfata cautarii lipsa / nerecunoscuta = rezerva: navigarea dupa numar, O SINGURA DATA pentru
#     acea conversatie (numarata). Apoi titlul antetului = eticheta exacta sau numarul; „Detalii contact” se deschide si
#     RAMANE DESCHIS pe toata citirea (doua contacte pot avea acelasi nume salvat: numele singur nu e identitate);
#   * fiecare INSTANTANEU = titlul antetului + numerele din „Detalii contact” + toate randurile, capturate ATOMIC intr-un singur apel JS (wa_extrage_rand.js);
#     instantaneul e al contactului DOAR daca titlul = cel confirmat SI numarul e dovedit in aceeasi captura (titlul numeric sau panoul = exact numarul);
#     altfel (si cu zero randuri) = antet_nepotrivit = citirea anulata (nimic scris); fara numar verificat la deschidere = IDENTITATE, nimic citit;
#   * cheia sursei = id-ul mesajului (forma reala: hex 16..64, data-testid conv-msg-<acelasi id>); orice alta forma = cheie_invalida (inclusiv vechiul
#     true_/false_<JID>_<id>: doua forme ale aceluiasi mesaj ar da doua chei);
#   * eticheta expeditorului din rand („Tu:” / „You:” / „<titlu>:”) — alt expeditor intr-o conversatie 1:1 = straina;
#   * directia = semnalele concordante (minimum DOUA, niciunul contrar): eticheta, expeditorul din data-pre-plain-text (= titlul -> primit), starea din msg-meta
#     (bifele: doar la trimise; msg-meta fara nicio eticheta -> primit), coada (tail-in / tail-out), asezarea bulei (UN semnal: alinierea calculata a
#     containerului flex-end / flex-start si / sau pozitia stanga / dreapta; contradictie = pe ambele parti); altfel directie_incerta.
# Citirea (L11 / L12 / L18):
#   * fiecare rand intr-o singura categorie — persistabile, ora_de_dedus, nemesaj (rand de sistem RECUNOSCUT POZITIV), neincarcat (schelet virtualizat: id fara
#     continut), nerecunoscut, fara_ora, cheie_invalida, straina, directie_incerta, restrans („Citeste mai mult”: textul din DOM e incomplet), eroare_dom;
#     sumele = randurile inspectate (pe toate instantaneele);
#   * DOM virtualizat: ordinea = imbinarea COMPLETA a cheilor tuturor instantaneelor (inclusiv scheletele); continutul unei chei vine din orice instantaneu in
#     care e incarcata; o cheie niciodata incarcata dupa prima cheie incarcata = nerezolvata (lipsa); cele dinaintea ei = marginea ferestrei (in afara citirii);
#   * ora: din data-pre-plain-text; mesajele fara el (documente / media fara text) au doar „HH:MM” din msg-meta -> ziua = intervalul din separatoarele PREZENTE
#     (intervale_zi: jos = cel dinainte, sus = cel de dupa minus o zi; fata de ziua citirii verificata; anulate TOATE la contradictie) intersectat cu zilele
#     dintre marginile vecine (orele sigure ale randurilor confirmate, si restranse / cu directie incerta; momentul citirii la capat); momentul unic; altfel lipsa;
#   * browserul trebuie sa fie in fusul Europe/Bucharest (conventia tuturor orelor), altfel ABORT_FUS_BROWSER;
#   * scheletele ramase dupa derulare se aduc in ecran pe rand (CititorCdp._completeaza, cu limita); cele nerezolvate raman lipsa semnalata;
#   * aceeasi cheie cu alt continut intre instantanee = conflict; un instantaneu fara cheie comuna = discontinuu; limita derularii / inceputul neconfirmat = incomplet;
#   * mesajele lungi restranse („Afiseaza mai mult”, runda 3, decizia owner-ului 09.12.2026): cititorul apasa DOAR butonul caption-read-more-button din bula
#     acelui mesaj (unic in randul cu exact acel data-id, in msg-container, role=button, fara link / text / camp editabil, eticheta cunoscuta), in ACELASI apel
#     cu verificarea identitatii (titlu + numarul din „Detalii contact”), apoi reciteste (capturi verificate, cu limita) si verifica ca nu s-a deschis nimic
#     (adresa, dialoguri, meniuri); textul intreg se persista DOAR daca aparitia restransa (fara „…”) e prefixul lui, cu aceeasi data-pre-plain-text, si textul
#     a crescut (extinse_ok); altfel cheia ramane lipsa semnalata (extinse_esuat; extinse_nepotrivite = prefix / ora nepotrivite);
#   * reperul se muta DOAR daca citirea e curata (nimic nepersistabil / nerezolvat / nededus / restrans neextins, fara conflicte, fara discontinuitate / limita /
#     recitire esuata); altfel ramane si golul se detecteaza fata de el la trecerile urmatoare. Trunchierea si textul compus (mai multe elemente) sunt persistate si SEMNALATE.
# Golul: daca reperul anterior nu e in fereastra, se reciteste o fereastra de 3 ori mai mare (instantaneele se ADAUGA); daca tot nu e, golul se SEMNALEAZA in BD.
# Progresul: raspunsul BD e verificat (SALVAT / REPER_VECHI / NESALVAT). Efect secundar cunoscut: deschiderea marcheaza mesajele ca citite in WhatsApp.
import os, re, sys, time, json, argparse, datetime, hashlib, unicodedata
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import wa_jurnal as J
# stocarea locala a WhatsApp Web (citire readonly, aceeasi ca la propunerea listei): identitatea grupurilor (20270216a)
from wa_lista_propunere import _JS_STOCARE as _JS_STOCARE_GRUP, conversatii as _conversatii_stocare, Ilizibil as _StocareIlizibila

LIMITA_TEXT, LIMITA_ATASAMENT = 20000, 300
NEPERSISTABILE = ("nerecunoscut", "fara_ora", "cheie_invalida", "straina", "directie_incerta", "eroare_dom")
# neincarcat / restrans numara APARITIILE pe instantanee (o cheie se poate rezolva din alt instantaneu): lipsa reala = nerezolvate / extinse_esuat (pe chei)
CATEGORII = ("persistabile", "ora_de_dedus", "nemesaj", "neincarcat", "restrans") + NEPERSISTABILE
# numaratorile pe CHEI (dupa imbinare), nu pe randuri
PE_CHEI = ("trunchiate", "compuse", "conflicte", "discontinuu", "nerezolvate", "margine", "ore_deduse", "ore_nededuse", "antet_nepotrivit",
           "schelete_rezolvate", "ore_din_separator", "separatoare_contrazise", "extinse_ok", "extinse_esuat", "extinse_nepotrivite",
           "extinse_prea_lungi", "sterse", "afisare_unica", "autor_necunoscut")
# grupurile (20270216a, decizia owner-ului 10.12.2026): id-ul grupului din stocarea WhatsApp Web; marcajul „Info grup” (forma reala, sonda 10.12.2026:
# „Grup · Membri: 19”, un singur element; si „Grup · 12 membri”), verificat de marcaj_grup (Python) si _JS_MARCAJ_GRUP (browser) cu ACEEASI regula
# (jak #1359 r1, r2): (0) DOAR pe textul BRUT al elementului (textContent, fara \p{Cf} scos / trim inainte; titlul se compara tot pe textul brut, cu
# titlu_comparabil), cel mult LIMITA_MARCAJ puncte de cod; (1) orice caracter de control / separator de rand in textul BRUT (U+0000-U+001F, U+007F-U+009F, U+2028, U+2029) = respins, inainte de
# orice transformare; (2) scoase doar marcajele invizibile din _GRUP_INVIZIBILE; (3) spatiu / NBSP / NNBSP -> spatiu, comprimate, taiate la capete;
# (4) A-Z -> a-z si DOAR diacriticele romanesti (ă â î ș ş ț ţ, mari si mici) -> ASCII; orice alt caracter ramane si pica la RE_GRUP_PANOU (ex. „Mémbri”).
# Cazurile comune (rulate si in Python, si in Node): wa_marcaj_grup_cazuri.json
RE_GRUP_JID = re.compile(r"^[0-9]{6,40}(-[0-9]{6,20})?@g\.us$")
RE_GRUP_PANOU = re.compile(r"(grup|group) ?" + chr(0xB7) + r" ?(?:[0-9]{1,4} (?:membri|membru|members|member|participanti|participants)"
                           r"|(?:membri|members|participanti|participants) ?: ?[0-9]{1,4})")   # chr(0xB7) = „·”; folosit DOAR cu fullmatch
_GRUP_INVIZIBILE = frozenset((0x200B, 0x200C, 0x200D, 0x200E, 0x200F, 0x202A, 0x202B, 0x202C, 0x202D, 0x202E, 0x2060, 0x2066, 0x2067, 0x2068, 0x2069, 0xFEFF))
_GRUP_SPATII = frozenset((0x20, 0xA0, 0x202F))
LIMITA_MARCAJ = 120        # puncte de cod ale textului BRUT; acelasi prag in _JS_MARCAJ_GRUP si in extractor (peste = '<lung>'; titlul: frunza exclusa)
_GRUP_DIACRITICE = {0x103: "a", 0x102: "a", 0xE2: "a", 0xC2: "a", 0xEE: "i", 0xCE: "i", 0x219: "s", 0x218: "s", 0x15F: "s", 0x15E: "s",
                    0x21B: "t", 0x21A: "t", 0x163: "t", 0x162: "t"}
RE_NUMAR_AFISAT = re.compile(r"^\+?[0-9][0-9 ()\-.]{7,29}$")
LIMITA_AUTOR = 100
INTERVALE_FISIER = os.path.join(os.path.dirname(os.path.abspath(__file__)), "wa_intervale.json")
# intervalele trecerilor (O SINGURA definitie: scripts/wa/wa_intervale.json): grupurile la fiecare trecere (task-ul la grupuri_min), persoanele doar daca au
# trecut cel putin persoane_min de la ultima lor colectare (ceasul BD), cu toleranta_s pentru intarzierile task-ului
LIMITE_INTERVALE = {"grupuri_min": (5, 60), "persoane_min": (5, 240), "toleranta_s": (0, 300)}
ELIPSA = chr(0x2026)       # „…” cu care WhatsApp termina textul restrans (DOM-ul real 09.12.2026)
# marcajele de directie invizibile pe care WhatsApp le pune in jurul numerelor / numelor din antet (LRM / RLM / LRE..PDF / LRI..PDI)
_MARCAJE = "".join(map(chr, (0x200E, 0x200F, 0x202A, 0x202B, 0x202C, 0x202D, 0x202E, 0x2066, 0x2067, 0x2068, 0x2069)))
# WhatsApp Web scrie romana cu diacritice CU SEDILA (ş / ţ, U+015F / U+0163: „Mesajele şi apelurile…”, vazut pe DOM-ul real 08.12.2026), nu cu virgula (ș / ț)
_ZILE = ("azi|ieri|today|yesterday|luni|marti|marți|marţi|miercuri|joi|vineri|sambata|sâmbătă|duminica|duminică|"
         "monday|tuesday|wednesday|thursday|friday|saturday|sunday")
_LUNI = ("ianuarie|februarie|martie|aprilie|mai|iunie|iulie|august|septembrie|octombrie|noiembrie|decembrie|"
         "january|february|march|april|may|june|july|august|september|october|november|december")
RE_CRIPTARE = re.compile(r"^(mesajele (și|şi|si) apelurile sunt criptate|messages and calls are end-to-end encrypted|mesajele sunt criptate integral)", re.I)
# notificarea de sistem a mesajelor temporare (DOM-ul real 09.12.2026: „<nume> foloseşte un timer implicit pentru mesajele temporare în conversaţiile noi.
# Mesajele noi vor dispărea …”, in system_message, textul taiat la 200 de caractere de extractor)
RE_TEMPORARE = re.compile(r"^.{1,120} folose(ş|ș|s)te un timer implicit pentru mesajele temporare (î|i)n conversa(ţ|ț|t)iile noi\.( .*)?$", re.I | re.S)
RE_SISTEM = [
    re.compile(rf"^({_ZILE})$", re.I),
    re.compile(r"^\d{1,2}[./]\d{1,2}[./]\d{2,4}$"),
    re.compile(rf"^\d{{1,2}} ({_LUNI})( \d{{4}})?$", re.I),
    re.compile(r"^\d{1,4} (mesaje necitite|mesaj necitit|unread messages?)$", re.I),
    RE_CRIPTARE,
    RE_TEMPORARE,
]
# bulele fara text / media recunoscute POZITIV din DOUA semnale (DOM-ul real 09.12.2026): iconita (titlul SVG din rand) SI textul propriu EXACT al bulei
# (extractorul: `nota`, fara msg-meta / butoane / ora ascunsa), comparat dupa _norm_zi (litere mici, fara diacritice):
#   sters = mesajul sters („Ai şters acest mesaj” / „Acest mesaj a fost şters”): nu mai are continut -> nemesaj (cheia e in fereastra);
#   afisare_unica = mesajul cu afisare unica primit (se deschide doar pe telefon): EXISTA -> se salveaza cu tipul „altul”, fara text.
FORME_SPECIALE = {
    "sters": ("ic-block", ("ai sters acest mesaj", "acest mesaj a fost sters", "you deleted this message", "this message was deleted")),
    "afisare_unica": ("wds-ic-view-once", ("ai primit un mesaj cu afisare unica. pentru mai multa confidentialitate, il poti deschide doar de pe telefon.",)),
}
# id-ul unui mesaj in DOM-ul de azi: DOAR hex (majuscule), 16..64 (vazute: 20..32). Fara JID, fara prefix de directie.
RE_ID_MESAJ = re.compile(r"^[0-9A-F]{16,64}$")
RE_ORA_META = re.compile(r"^([0-9]{1,2}):([0-9]{2})$")
ETICHETE_EU = ("Tu:", "You:")
# starea unui mesaj TRIMIS (aria-label din msg-meta); orice alta eticheta e necunoscuta (nu e semnal)
STARI_TRIMIS = frozenset(("citit", "livrat", "trimis", "în așteptare", "in asteptare", "read", "delivered", "sent", "pending"))
PRAG_POZITIE = 40          # px: centrul bulei fata de centrul panoului (stanga = primit, dreapta = trimis)
MAX_ZILE_DEDUCERE = 400
# separatoarele de zi dintre randuri (DOM-ul real 08.12.2026: „duminică” / „Ieri” / „Azi”, elemente intre randuri, randate si langa schelete)
_ZI_SAPT = {"luni": 0, "marti": 1, "miercuri": 2, "joi": 3, "vineri": 4, "sambata": 5, "duminica": 6,
            "monday": 0, "tuesday": 1, "wednesday": 2, "thursday": 3, "friday": 4, "saturday": 5, "sunday": 6}
_LUNA_NR = {n: i % 12 + 1 for i, n in enumerate(_LUNI.split("|"))}
RE_NECITITE = re.compile(r"^\d{1,4} (mesaje necitite|mesaj necitit|unread messages?)$")
NEUTRU = "NEUTRU"          # marcaj dintre randuri care NU schimba ziua („N mesaje necitite”)
RE_ZI_CITIRE = re.compile(r"^\d{4}-\d{2}-\d{2}$")


# ----------------------------------------------------------------------------------------------------------------------- logica pura (testabila)
def fara_marcaje(s):
    return (s or "").translate({ord(ch): None for ch in _MARCAJE}).strip()


# spatiile unui TITLU DE GRUP comparat (24.12.2026: lista arata „A  B” cu doua spatii, atributul title din rezultatele cautarii si antetul pot avea „A” + NBSP
# + NBSP + „B”): EXACT multimea str.isspace() (aceeasi ca str.split() din vechiul `comprima` al arhivei; test_wa_grupuri o verifica pe Python-ul curent),
# scrisa explicit ca sa fie ACEEASI in browser (_JS_TITLU_COMPARABIL: aceleasi coduri, verificate de test)
_SPATII_TITLU = frozenset((0x09, 0x0A, 0x0B, 0x0C, 0x0D, 0x1C, 0x1D, 0x1E, 0x1F, 0x20, 0x85, 0xA0, 0x1680) + tuple(range(0x2000, 0x200B))
                          + (0x2028, 0x2029, 0x202F, 0x205F, 0x3000))
_TAB_TITLU = dict([(ord(ch), None) for ch in _MARCAJE] + [(k, " ") for k in _SPATII_TITLU])


def titlu_comparabil(s):
    """O SINGURA forma de comparare a titlurilor de GRUP (eticheta din lista / numele din stocare / titlul rezultatului cautarii / antetul / „Info grup”):
    marcajele de directie scoase (ca fara_marcaje), orice sir de spatii Unicode (NBSP, NNBSP, U+2000..U+200A, tab, rand nou ...) -> UN spatiu, capetele
    taiate. Ce nu e text = "". Identitatea NU slabeste: unicitatea (stocarea, rezultatele din „Conversatii”) se verifica pe ACEEASI forma, deci doua grupuri
    care difera doar prin spatii = ambiguu = refuz. Persoanele (identitate = numarul) nu o folosesc; ce se scrie (fisiere, stare, „CHAT: ...”) ramane eticheta."""
    if not isinstance(s, str): return ""
    return " ".join(x for x in s.translate(_TAB_TITLU).split(" ") if x)


def este_rand_sistem(brut):
    """Rand de sistem recunoscut POZITIV (separator de data, anunt de criptare, „N mesaje necitite”); orice alt rand fara continut = nerecunoscut."""
    t = (brut or "").strip()
    return bool(t) and any(r.search(t) for r in RE_SISTEM)


def _norm_zi(t):
    """Textul unui separator, comparabil: fara marcaje invizibile, litere mici, fara diacritice (si cele CU SEDILA), spatiile comprimate."""
    t = fara_marcaje(t).lower()
    for a, b in (("ă", "a"), ("â", "a"), ("î", "i"), ("ș", "s"), ("ş", "s"), ("ț", "t"), ("ţ", "t")): t = t.replace(a, b)
    return re.sub(r"\s+", " ", t).strip()


def zi_citire(s):
    """Ziua citirii unui instantaneu (datetime.date) = data browserului, pusa de cititor DOAR daca e ziua Romaniei la deschidere si inainte / dupa captura;
    lipsa / alta forma = None (separatoarele relative „Azi” / „Ieri” / ziua saptamanii nu se pot rezolva)."""
    z = s.get("zi") if isinstance(s, dict) else None
    if not (isinstance(z, str) and RE_ZI_CITIRE.match(z)): return None
    try: return datetime.date.fromisoformat(z)
    except ValueError: return None


def zi_separator(text, zi):
    """Ziua (datetime.date) aratata de un marcaj dintre randuri, fata de ziua citirii zi: „Azi” / „Ieri” / ziua saptamanii (WhatsApp o scrie pentru 2..6 zile
    in urma: acolo e UNICA; altfel None) / „ZZ.LL.AAAA” / „Z luna AAAA”. NEUTRU = „N mesaje necitite” (nu schimba ziua). Orice altceva (nerecunoscut,
    relativ fara zi, data din viitor, data fara an, forma cu „/” — ordinea zi/luna ambigua) = None: ziua de dupa marcaj devine NECUNOSCUTA."""
    t = _norm_zi(text) if isinstance(text, str) else ""
    if RE_NECITITE.match(t): return NEUTRU
    z = None
    m = re.fullmatch(r"(\d{1,2})\.(\d{1,2})\.(\d{4})", t)
    m2 = re.fullmatch(r"(\d{1,2}) ([a-z]+) (\d{4})", t)
    try:
        if m: z = datetime.date(int(m.group(3)), int(m.group(2)), int(m.group(1)))
        elif m2 and m2.group(2) in _LUNA_NR: z = datetime.date(int(m2.group(3)), _LUNA_NR[m2.group(2)], int(m2.group(1)))
    except ValueError:
        return None
    if z is None and zi is not None:
        if t in ("azi", "today"): z = zi
        elif t in ("ieri", "yesterday"): z = zi - datetime.timedelta(days=1)
        elif t in _ZI_SAPT:
            cand = [zi - datetime.timedelta(days=d) for d in range(2, 7) if (zi - datetime.timedelta(days=d)).weekday() == _ZI_SAPT[t]]
            z = cand[0] if len(cand) == 1 else None
    if z is None or (zi is not None and z > zi): return None
    return z


def forma_speciala(info):
    """'sters' / 'afisare_unica' DOAR daca bula nu are text / media, iconita formei e in rand SI textul propriu al bulei e EXACT unul dintre textele ei; altfel None."""
    if not isinstance(info, dict) or info.get("parti") or any(info.get(x) for x in ("doc", "voice", "sticker", "video", "img")): return None
    nota, icone = info.get("nota"), info.get("icone")
    if not (isinstance(nota, list) and len(nota) == 1 and isinstance(nota[0], str) and isinstance(icone, list)): return None
    t = _norm_zi(nota[0])
    for forma, (iconita, texte) in FORME_SPECIALE.items():
        if iconita in icone and t in texte: return forma
    return None


def cheie_rand(r):
    k = (r.get("id") or "").strip() if isinstance(r, dict) else ""
    return k or None


def semnale_directie(info, titlu, grup=False):
    """(trimis, primit): listele semnalelor independente din rand. titlu = titlul confirmat al conversatiei (fara marcaje). Intr-un GRUP: eticheta „Tu:” =
    trimis, eticheta altui expeditor („<nume>:”) = primit; expeditorul din data-pre-plain-text NU e semnal (numele propriu al contului nu e cunoscut)."""
    trimis, primit = [], []
    et = fara_marcaje(info.get("eticheta"))
    if et in ETICHETE_EU: trimis.append("eticheta")
    elif grup:
        if len(et) > 1 and et.endswith(":"): primit.append("eticheta")
    elif et and et == titlu + ":": primit.append("eticheta")
    _ora, exp = J.ora_din_pre(info.get("pre") or "")
    if exp is not None and not grup: (primit if fara_marcaje(exp) == titlu else trimis).append("expeditor")
    stare = [fara_marcaje(s).lower() for s in (info.get("stare") or []) if isinstance(s, str)]
    if any(s in STARI_TRIMIS for s in stare): trimis.append("stare")
    elif info.get("meta") is True and not stare: primit.append("fara_stare")      # msg-meta randat, fara nicio eticheta de stare
    coada = info.get("coada") or ""
    if "out" in coada: trimis.append("coada")
    if coada.replace("out", "") == "in": primit.append("coada")
    # asezarea bulei = UN singur semnal (aceeasi cauza): alinierea calculata a containerului (align-items flex-end / flex-start, independenta de latimea
    # ferestrei — DOM-ul real 08.12 seara: cu „Detalii contact” deschis bulele documentelor erau la +12 / -22 px de centru) si pozitia fata de centrul
    # panoului; daca se contrazic, semnalul apare pe ambele parti (directie_incerta)
    asezare = set()
    poz = info.get("poz")
    if isinstance(poz, (int, float)) and not isinstance(poz, bool):
        if poz >= PRAG_POZITIE: asezare.add("trimis")
        elif poz <= -PRAG_POZITIE: asezare.add("primit")
    al = info.get("aliniere")
    if al in ("flex-end", "end"): asezare.add("trimis")
    elif al in ("flex-start", "start"): asezare.add("primit")
    if "trimis" in asezare: trimis.append("pozitie")
    if "primit" in asezare: primit.append("pozitie")
    return trimis, primit


def directie_rand(info, titlu, grup=False):
    """'trimis' / 'primit' doar cu cel putin DOUA semnale concordante si niciunul contrar; altfel None (directie_incerta)."""
    trimis, primit = semnale_directie(info, titlu, grup)
    if trimis and primit: return None
    if len(trimis) >= 2: return "trimis"
    if len(primit) >= 2: return "primit"
    return None


def _curat_autor(s):
    """Textul afisat al unui autor: fara marcajele de directie, fara caractere de control (Cc / Cf), capetele taiate."""
    if not isinstance(s, str): return ""
    return "".join(ch for ch in fara_marcaje(s) if unicodedata.category(ch) not in ("Cc", "Cf")).strip()


def autor_din_rand(info):
    """(autor_nume, autor_numar) al unui mesaj PRIMIT intr-un grup, din ce arata WhatsApp (continut extern, salvat ca atare): expeditorul din
    data-pre-plain-text, altfel eticheta expeditorului („<nume>:”, doar la primul mesaj dintr-o serie). Un text care e un numar de telefon = autor_numar
    (forma canonica), fara nume; un nume peste LIMITA_AUTOR sau nimic = (None, None): autor necunoscut (mesajul se salveaza oricum, fara autor)."""
    _ora, exp = J.ora_din_pre(info.get("pre") or "") if isinstance(info, dict) else (None, None)
    src = exp
    if src is None and isinstance(info, dict):
        et = fara_marcaje(info.get("eticheta"))
        if len(et) > 1 and et.endswith(":") and et not in ETICHETE_EU: src = et[:-1]
    a = _curat_autor(src)
    if not a: return None, None
    if RE_NUMAR_AFISAT.match(a) and J.norm_numar(a): return None, J.norm_numar(a)
    if len(a) > LIMITA_AUTOR: return None, None
    return a, None


def clasifica_rand(info, titlu, grup=False):
    """Un rand -> (categorie, mesaj | None, semne {trunchiat, compus, amprenta, ora_meta, moment, text_brut, pre, forma, autor_necunoscut}, cheie | None).
    titlu = titlul confirmat (None = neconfirmat). text_brut = textul extras intreg (inainte de forma canonica / trunchiere), si la randul restrans (textul
    partial din DOM). grup = conversatia e un GRUP (20270216a): orice expeditor e permis (nu e „straina”), mesajele primite poarta autorul."""
    semne = {"trunchiat": False, "compus": False, "amprenta": None, "ora_meta": None, "moment": None, "text_brut": None, "pre": None, "forma": None,
             "autor_necunoscut": False}
    if not isinstance(info, dict) or info.get("eroare"): return "eroare_dom", None, semne, None
    cheie = (info.get("id") or "").strip()
    pre = info.get("pre") or ""
    parti = info.get("parti")
    if not isinstance(parti, list): parti = []
    parti = [p for p in parti if isinstance(p, str) and p != ""]
    doc = info.get("doc") or ""
    media = {"document": bool(doc), "vocal": bool(info.get("voice")), "sticker": bool(info.get("sticker")), "video": bool(info.get("video")), "poza": bool(info.get("img"))}
    are_continut = bool(parti) or any(media.values())
    if not cheie and not pre.strip() and not are_continut and not info.get("sistem"):
        return ("nemesaj" if este_rand_sistem(info.get("brut")) else "nerecunoscut"), None, semne, None
    if not RE_ID_MESAJ.match(cheie) or not J.RE_CHEIE_SURSA.match(cheie): return "cheie_invalida", None, semne, None
    if info.get("idTest") != cheie: return "cheie_invalida", None, semne, None                 # data-testid conv-msg-<id> lipsa / diferit de data-id
    if info.get("sistem") is True:
        return ("nemesaj" if este_rand_sistem(info.get("brut")) else "nerecunoscut"), None, semne, cheie
    if info.get("incarcat") is not True: return "neincarcat", None, semne, cheie                 # schelet virtualizat (sau forma necunoscuta: fail-closed)
    if titlu is None: return "straina", None, semne, cheie                                       # conversatia neconfirmata
    et = fara_marcaje(info.get("eticheta"))
    if not grup and et and et not in ETICHETE_EU and et != titlu + ":": return "straina", None, semne, cheie   # alt expeditor intr-o conversatie 1:1
    semne["text_brut"] = "\n".join(parti); semne["pre"] = pre
    if info.get("restrans") is True: return "restrans", None, semne, cheie                       # „Afiseaza mai mult”: textul din DOM e incomplet
    forma = None if are_continut else forma_speciala(info)
    semne["forma"] = forma
    if forma == "sters": return "nemesaj", None, semne, cheie                                    # mesaj sters: fara continut, cheia e in fereastra
    if not are_continut and forma is None: return "nerecunoscut", None, semne, cheie             # id incarcat, dar nimic extras (selector rupt)
    directie = directie_rand(info, titlu, grup)
    if directie is None: return "directie_incerta", None, semne, cheie
    ora_meta = (info.get("ora_meta") or "").strip()
    if pre.strip():
        moment, _exp = J.ora_din_pre(pre)
        if moment is None: return "fara_ora", None, semne, cheie
        cat = "persistabile"
    else:
        mo = RE_ORA_META.match(ora_meta)
        if not mo or int(mo.group(1)) > 23 or int(mo.group(2)) > 59: return "fara_ora", None, semne, cheie
        moment, cat = None, "ora_de_dedus"
        semne["ora_meta"] = (int(mo.group(1)), int(mo.group(2)))
    tip = "altul" if forma == "afisare_unica" else next((t for t in ("document", "vocal", "sticker", "video", "poza") if media[t]), "text")
    text = J.text_canonic("\n".join(parti)) if parti else ""
    semne["compus"] = len(parti) > 1
    semne["moment"] = moment
    # autorul (doar mesajele PRIMITE ale unui grup): parte din identitatea continutului (aceeasi cheie cu alt autor intre instantanee = conflict)
    autor = autor_din_rand(info) if grup and directie == "primit" else (None, None)
    semne["autor_necunoscut"] = grup and directie == "primit" and autor == (None, None)
    # amprenta continutului INTEGRAL (inainte de trunchiere): doua aparitii ale aceleiasi chei cu continut diferit = conflict, chiar daca dupa trunchiere arata la fel
    amp = [text, doc, tip, directie, pre, ora_meta if moment is None else ""] + ([autor[0], autor[1]] if grup else [])
    semne["amprenta"] = hashlib.sha256(json.dumps(amp, ensure_ascii=False).encode("utf-8")).hexdigest()
    if len(text) > LIMITA_TEXT: text = text[:LIMITA_TEXT]; semne["trunchiat"] = True
    if len(doc) > LIMITA_ATASAMENT: doc = doc[:LIMITA_ATASAMENT]; semne["trunchiat"] = True
    m = {"cheie_sursa": cheie, "directie": directie, "tip": tip}
    if moment is not None: m["ora_mesaj"] = J.iso(moment)
    if text: m["text"] = text
    if doc: m["atasament_ref"] = doc
    if autor[0] is not None: m["autor_nume"] = autor[0]
    if autor[1] is not None: m["autor_numar"] = autor[1]
    return cat, m, semne, cheie


def imbina_chei(ordine, chei):
    """Imbina COMPLET doua secvente ordonate de chei (de la vechi la nou): cheile noi dinaintea primei chei comune se pun in fata ei, cele de dupa o cheie comuna
    imediat dupa ea (inclusiv dupa ultima: mesajele noi de la capat). Intoarce (ordine_noua, chei_noi, continuu); continuu = False daca nu exista cheie comuna."""
    ordine = list(ordine); chei = [k for k in chei if k]
    if not ordine:
        vazute, out = set(), []
        for k in chei:
            if k not in vazute: vazute.add(k); out.append(k)
        return out, len(out), True
    exista = set(ordine)
    if not any(k in exista for k in chei): return ordine, 0, False
    noi, inainte, ultima = 0, [], None
    for k in chei:
        if k in exista:
            if ultima is None and inainte:
                i = ordine.index(k); ordine[i:i] = inainte; noi += len(inainte); exista.update(inainte); inainte = []
            ultima = k
        elif ultima is None:
            inainte.append(k)
        else:
            i = ordine.index(ultima) + 1; ordine.insert(i, k); exista.add(k); noi += 1; ultima = k
    return ordine, noi, True


def chei_nerezolvate(ordine, incarcate):
    """(prima, nerezolvate): indexul primei chei incarcate (cheile dinaintea ei = marginea ferestrei, in afara citirii) si cheile de dupa ea niciodata
    incarcate (schelete ramase = lipsa). Aceeasi regula in planifica si in pasul de completare al cititorului."""
    prima = next((i for i, k in enumerate(ordine) if k in incarcate), len(ordine))
    return prima, [k for k in ordine[prima:] if k not in incarcate]


def _instantaneu_norm(s):
    """{titlu, panou, numere, randuri, zi}; o lista simpla de randuri devine un instantaneu fara titlu / numar — planifica il refuza. Altceva = TypeError.
    zi = ziua citirii (doar sir; cititorul real o pune numai dupa verificare, vezi CititorCdp._captura)."""
    if isinstance(s, dict) and isinstance(s.get("randuri"), list):
        return {"titlu": s.get("titlu"), "panou": s.get("panou") is True, "numere": s.get("numere") if isinstance(s.get("numere"), list) else [], "randuri": s["randuri"],
                "zi": s.get("zi") if isinstance(s.get("zi"), str) else None,
                "panou_grup": s.get("panou_grup") if isinstance(s.get("panou_grup"), list) else [],
                "panou_grup_brut": s.get("panou_grup_brut") if isinstance(s.get("panou_grup_brut"), list) else []}
    if isinstance(s, list): return {"titlu": None, "panou": False, "numere": [], "randuri": s, "zi": None, "panou_grup": [], "panou_grup_brut": []}
    raise TypeError("instantaneu invalid")


def marcaj_grup(brut):
    """Marcajul „Info grup” („Grup · Membri: 19” / „Grup · 12 membri”) dupa regula comuna cu _JS_MARCAJ_GRUP (vezi RE_GRUP_PANOU): controlul / separatorul de
    rand din textul BRUT = False inainte de orice transformare; apoi doar marcajele invizibile scoase, spatiile, A-Z si diacriticele romanesti; fullmatch.
    `brut` = textul NEPRELUCRAT al elementului (jak #1359 r2: nici \\p{Cf} scos, nici trim inainte); peste LIMITA_MARCAJ caractere (puncte de cod) = False."""
    if not isinstance(brut, str) or len(brut) > LIMITA_MARCAJ: return False
    t = []
    for ch in brut:
        k = ord(ch)
        if k < 0x20 or 0x7F <= k <= 0x9F or k in (0x2028, 0x2029): return False
        if k in _GRUP_INVIZIBILE: continue
        t.append(" " if k in _GRUP_SPATII else chr(k + 32) if 0x41 <= k <= 0x5A else _GRUP_DIACRITICE.get(k, ch))
    return RE_GRUP_PANOU.fullmatch(re.sub(" +", " ", "".join(t)).strip(" ")) is not None


def grup_din_panou(texte, titlu, brute):
    """„Info grup” (deschis) arata grupul cerut DOAR daca printre textele panoului (fara listele de membri) e titlul confirmat (`texte` = textContent BRUT
    al frunzelor, trimis de extractor; null = frunza peste LIMITA_MARCAJ puncte de cod, exclusa) si un marcaj de grup in textele BRUTE (`brute` = textContent
    neprelucrat al frunzelor + al elementelor compuse scurte, forma reala 10.12.2026: „Grup  · Membri: 19” e un span cu copii; jak #1359 r2: marcajul nu se
    valideaza niciodata pe forma curatata). Lista lipsa / goala / alt titlu / fara marcaj in `brute` = False (fail-closed).
    Titlul se compara pe titlu_comparabil, ambele parti BRUTE (24.12.2026: NBSP / spatii multiple / tab in antet sau in panou = acelasi titlu; jak #1503 r1
    P1: aceeasi forma ca _JS_ADUCE / _JS_EXTINDE, fara \\p{Cf} scos inainte; unicitatea e verificata la deschidere)."""
    t = titlu_comparabil(titlu)
    if not t or not isinstance(texte, list) or not isinstance(brute, list): return False
    curate = [titlu_comparabil(x) for x in texte if isinstance(x, str) and len(x) <= LIMITA_MARCAJ]
    return t in curate and any(marcaj_grup(x) for x in brute)


def grup_unic_in_stocare(stocare, titlu, jid):
    """(ok, motiv): in stocarea locala a WhatsApp Web, titlul (titlu_comparabil: fara marcaje, spatiile comprimate) e numele a EXACT unei conversatii (grup,
    individuala — numele salvat —, canal) si aceea e grupul cu id-ul cerut. Altfel (stocare ilizibila, titlu absent, doua conversatii cu acelasi nume — si
    doua care difera DOAR prin spatii —, alt id) = (False, motiv): DOM-ul nu poate deosebi doua conversatii cu acelasi titlu, deci nimic nu se citeste."""
    t = titlu_comparabil(titlu)
    if not t or not (isinstance(jid, str) and RE_GRUP_JID.match(jid)): return False, "titlu / id invalid"
    try: conv = _conversatii_stocare(stocare)
    except _StocareIlizibila as e: return False, str(e)[:80]
    cand = [c for c in conv if any(titlu_comparabil(x) == t for x in c["nume"])]
    if len(cand) != 1: return False, ("titlul nu apare in stocare" if not cand else f"titlul apare la {len(cand)} conversatii")
    if cand[0]["tip"] != "grup" or cand[0]["id"] != jid: return False, "titlul e al altei conversatii decat grupul cerut"
    return True, None


def instantaneu_confirmat(s, titlu, numar, grup=False):
    """Un instantaneu apartine conversatiei contactului DOAR daca, in aceeasi captura: titlul = titlul confirmat la deschidere SI „Detalii contact” (deschis)
    arata exact numarul. Titlul nu e identitate, nici cand arata ca un numar (doua contacte pot avea acelasi nume salvat; un nume poate fi „40710000001”).
    GRUP (20270216a): titlul = cel confirmat SI „Info grup” (deschis) arata acelasi titlu si marcajul de grup (grup_din_panou); unicitatea titlului si id-ul
    grupului sunt verificate in stocarea WhatsApp Web la deschidere (grup_unic_in_stocare). Titlurile de grup se compara pe titlu_comparabil (24.12.2026)."""
    if grup:
        if titlu is None or not isinstance(s, dict) or s.get("titlu") is None: return False
        if titlu_comparabil(s["titlu"]) != titlu_comparabil(titlu) or not titlu_comparabil(titlu): return False
        return s.get("panou") is True and grup_din_panou(s.get("panou_grup"), titlu, s.get("panou_grup_brut"))
    if titlu is None or J.norm_numar(numar) is None or not isinstance(s, dict) or s.get("titlu") is None: return False
    if fara_marcaje(s["titlu"]) != fara_marcaje(titlu) or not fara_marcaje(titlu): return False
    # numarul DOAR din panou, si pentru titlurile numerice: un nume salvat poate arata ca numarul altui contact (jak r2 P1)
    return s.get("panou") is True and numar_din_detalii(s.get("numere"), numar)


def normalizeaza_citire(x):
    """Ce intoarce cititorul: {instantanee: [{titlu, randuri}, ...], incomplet, motiv, extinderi?} sau un singur instantaneu ({titlu, randuri} / lista de
    randuri). extinderi = numaratorile apasarilor „Afiseaza mai mult” (doar diagnostic; rezultatul il decide planifica). Altceva = TypeError."""
    if isinstance(x, dict) and "instantanee" in x:
        if not (isinstance(x["instantanee"], list) and x["instantanee"]): raise TypeError("citirea nu a intors instantanee de randuri")
        ext = x.get("extinderi")
        ext = {k: v for k, v in ext.items() if isinstance(k, str) and isinstance(v, int) and not isinstance(v, bool)} if isinstance(ext, dict) else {}
        return {"instantanee": [_instantaneu_norm(s) for s in x["instantanee"]], "incomplet": bool(x.get("incomplet")), "motiv": x.get("motiv"), "extinderi": ext}
    return {"instantanee": [_instantaneu_norm(x)], "incomplet": False, "motiv": None, "extinderi": {}}


def interval_pre(pre):
    """(cel mai devreme, cel mai tarziu) moment posibil al unui data-pre-plain-text valid, altfel None. In ora dublata de la trecerea la ora de iarna textul
    „[03:40, 25.10.2026]” inseamna DOUA momente (00:40Z sau 01:40Z): ca margine se ia intervalul intreg, nu prima aparitie (jak r1 P1-3)."""
    mo = J.ora_din_pre(pre or "")[0]
    if mo is None: return None
    ms = momente_locale(J.ora_locala(mo))
    return (min(ms), max(ms)) if ms else None


def deduce_ore(ordine, mesaje, semne_k, acum, limite=None, zile=None):
    """Ora mesajelor fara data-pre-plain-text (doar „HH:MM” din msg-meta). Marginile = intervalele momentelor din data-pre-plain-text (limite: cheie -> (min, max);
    implicit cele ale mesajelor persistabile; NICIODATA orele deduse) ale randului datat anterior (cel mai devreme moment al lui) si urmator (cel mai tarziu)
    din ordinea imbinata (ordinea WhatsApp = cronologica) — sau momentul citirii, daca nu exista unul urmator. Zilele candidate = intersectia dintre zilele
    marginilor si intervalul de zile din separatoare (zile: cheie -> (jos, sus), vezi intervale_zi); fara nicio margine inferioara (nici moment, nici separator)
    = nededusa. Se deduce doar daca exista UN SINGUR moment candidat intre margini (ora dublata la trecerea la ora de iarna = doua; ora inexistenta = zero).
    Intoarce (deduse, nededuse, din_separator); completeaza ora_mesaj."""
    if limite is None: limite = {k: (semne_k[k]["moment"],) * 2 for k in ordine if k in mesaje and semne_k[k]["moment"] is not None}
    zile = zile or {}
    datate = [(i, limite[k]) for i, k in enumerate(ordine) if k in limite]
    deduse = nededuse = din_separator = 0
    for i, k in enumerate(ordine):
        if k not in mesaje or semne_k[k]["moment"] is not None: continue
        hh, mm = semne_k[k]["ora_meta"]
        inainte = [iv for j, iv in datate if j < i]
        dupa = [iv for j, iv in datate if j > i]
        jos, sus = (inainte[-1][0] if inainte else None), (dupa[0][1] if dupa else acum)
        zj, zs = zile.get(k, (None, None))
        prima = [z for z in (zj, J.ora_locala(jos).date() if jos is not None else None) if z is not None]
        if not prima: nededuse += 1; continue
        zi_jos, zi_sus = max(prima), min(z for z in (zs, J.ora_locala(sus).date()) if z is not None)
        n_zile = (zi_sus - zi_jos).days
        zi_lista = [zi_jos + datetime.timedelta(days=d) for d in range(n_zile + 1)] if 0 <= n_zile <= MAX_ZILE_DEDUCERE else []
        cand = [m for zi in zi_lista for m in momente_locale(datetime.datetime(zi.year, zi.month, zi.day, hh, mm)) if (jos is None or jos <= m) and m <= sus]
        # UN SINGUR moment (nu doar o zi): ora dublata de la trecerea la ora de iarna da doua momente in aceeasi zi
        if len(cand) != 1: nededuse += 1; continue
        mesaje[k]["ora_mesaj"] = J.iso(cand[0]); deduse += 1
        if zj is not None or zs is not None: din_separator += 1
    return deduse, nededuse, din_separator


def intervale_zi(randuri, zi):
    """Intervalul zilei fiecarui rand dintr-un instantaneu, DOAR din pozitia separatoarelor PREZENTE (nu din absenta lor; jak r1 P1-1): jos = ziua ultimului
    separator recunoscut dinaintea randului (randul e dupa primul mesaj al acelei zile), sus = ziua primului separator recunoscut de dupa rand MINUS o zi
    (randul e inaintea primului mesaj al acelei zile). Un separator lipsa doar largeste intervalul; marcajele nerecunoscute / neutre nu dau margini; un rand
    fara lista de marcaje (neatins de parcurgere) rupe ordinea: nicio margine peste el. Intoarce ([(jos | None, sus | None)] in ordinea randurilor,
    ordonat) — ordonat = False daca separatoarele recunoscute nu sunt strict crescatoare in ordinea documentului (forma necunoscuta)."""
    def zile_marc(r):
        marc = r.get("marcaje") if isinstance(r, dict) else None
        if not isinstance(marc, list): return None
        return [z for z in (zi_separator(t, zi) for t in marc) if isinstance(z, datetime.date)]
    zm = [zile_marc(r) for r in randuri]
    toate = [z for l in zm if l for z in l]
    ordonat = all(a < b for a, b in zip(toate, toate[1:]))
    jos_l, sus_l, cur = [], [None] * len(randuri), None
    for l in zm:
        if l is None: cur = None
        elif l: cur = l[-1]
        jos_l.append(cur)
    cur = None
    for i in range(len(randuri) - 1, -1, -1):
        if zm[i] is None: cur = None
        sus_l[i] = cur
        if zm[i]: cur = zm[i][0] - datetime.timedelta(days=1)
    return list(zip(jos_l, sus_l)), ordonat


def momente_locale(local_naiv):
    """TOATE momentele aware care au ora Romaniei = local_naiv: 0 (ora inexistenta), 1 sau 2 (ora dublata la trecerea la ora de iarna)."""
    out = []
    for off in (3, 2):
        m = (local_naiv - datetime.timedelta(hours=off)).replace(tzinfo=J.UTC)
        if J.offset_bucuresti(m) == off: out.append(m)
    return out


def planifica(instantanee, reper_cheie, titlu, acum=None, numar=None, grup=False):
    """Clasifica FIECARE instantaneu, imbina cheile tuturor, detecteaza conflictele si discontinuitatea, rezolva scheletele si deduce orele. titlu = titlul
    confirmat la deschidere, numar = numarul contactului; un instantaneu neconfirmat (instantaneu_confirmat: alt titlu / fara numar dovedit) = toate
    randurile lui straine + antet_nepotrivit (colectarea il anuleaza si cu zero randuri). Intoarce: lot (in ordinea imbinata, doar mesajele cu ora),
    numar (categoriile insumate pe toate randurile inspectate + numaratorile pe chei), reper_gasit, reper_nou, complet, curat, citite, confirmat_gol."""
    instantanee = [_instantaneu_norm(s) for s in (instantanee or [])]
    tc = fara_marcaje(titlu) if titlu is not None else None
    if tc == "": tc = None
    nr = {c: 0 for c in CATEGORII}; nr.update({k: 0 for k in PE_CHEI})
    mesaje, semne_k, ordine, incarcate, schelete, citite = {}, {}, [], set(), set(), 0
    zile_k, limite_k, contrazise = {}, {}, 0          # cheie -> [(jos, sus)] pe instantanee; cheie -> {(min, max)}; instantanee / chei contrazise
    date_k = {}                                        # cheie -> zilele sigure (din pre) vazute in ORICE instantaneu
    restranse = {}                                     # cheie -> [(text partial, pre)] ale aparitiilor restranse
    conflictuale = set()                               # cheile cu doua continuturi intregi diferite
    sterse = set()                                     # cheile vazute ca mesaj sters (fara continut, dar in fereastra)
    for s in instantanee:
        randuri = s["randuri"]
        if not instantaneu_confirmat(s, tc, numar, grup):
            # instantaneu fara antet + numar verificate / cu alt antet sau alt numar: nimic din el nu se leaga de conversatie
            nr["antet_nepotrivit"] += 1; nr["straina"] += len(randuri); citite += len(randuri); continue
        chei_s = []
        # intervalul zilei fiecarui rand din separatoarele PREZENTE in acest instantaneu; separatoare in ordine gresita = contradictie
        intervale, ordonat = intervale_zi(randuri, zi_citire(s))
        contrazis = not ordonat
        for r, (zj, zs) in zip(randuri, intervale):
            citite += 1
            cat, m, semne, k = clasifica_rand(r, tc, grup)
            nr[cat] += 1
            if k is None: continue
            chei_s.append(k)
            if cat == "neincarcat": schelete.add(k)
            else: incarcate.add(k)
            zile_k.setdefault(k, []).append((zj, zs))
            # marginile deducerii: momentul din data-pre-plain-text e sigur si cand textul nu se persista (restrans) sau directia e incerta
            if cat in ("persistabile", "restrans", "directie_incerta"):
                iv = interval_pre(r.get("pre"))
                if iv is not None:
                    limite_k.setdefault(k, set()).add(iv)
                    d = J.ora_locala(iv[0]).date()
                    date_k.setdefault(k, set()).add(d)
            if cat == "restrans": restranse.setdefault(k, []).append((semne["text_brut"], semne["pre"]))
            if semne.get("forma") == "sters": sterse.add(k)
            if m is None: continue
            if k in mesaje:
                if semne_k[k]["amprenta"] != semne["amprenta"]: nr["conflicte"] += 1; conflictuale.add(k); continue
                # semnalele se CUMULEAZA pe cheie din toate instantaneele (o aparitie compusa / trunchiata nu se pierde)
                semne_k[k]["trunchiat"] = semne_k[k]["trunchiat"] or semne["trunchiat"]; semne_k[k]["compus"] = semne_k[k]["compus"] or semne["compus"]
            else:
                mesaje[k] = m; semne_k[k] = dict(semne)
        ordine, _noi, continuu = imbina_chei(ordine, chei_s)
        if not continuu and chei_s: nr["discontinuu"] += 1
        contrazise += contrazis
    assert sum(nr[c] for c in CATEGORII) == citite, "un rand citit nu a fost numarat"
    # aceeasi cheie cu continut intr-un instantaneu si stearsa in altul (stearsa in timpul citirii) = conflict: nu se persista nicio versiune
    for k in sterse & set(mesaje):
        if k not in conflictuale: nr["conflicte"] += 1; conflictuale.add(k)
    # aceeasi cheie cu continut intreg diferit intre instantanee (conflicte): NICIO versiune nu se persista (jak r3-r1 P1-2: prima versiune ramanea in lot)
    for k in conflictuale: mesaje.pop(k, None)
    # mesajele restranse („Afiseaza mai mult”): cheia e rezolvata DOAR de o aparitie intreaga (alt instantaneu, dupa extindere) care se potriveste cu FIECARE
    # aparitie restransa: aceeasi data-pre-plain-text, textul partial fara „…” final e prefixul textului intreg, iar textul intreg e DIFERIT de cel restrans si
    # strict mai lung decat el CU „…” cu tot (jak r3-r1 P1-1: „Raport…” recitit neschimbat nu e extindere); altfel cheia NU se persista (extinse_esuat;
    # nepotrivirea = extinse_nepotrivite). Un text extins peste limita contractului (LIMITA_TEXT) NU se salveaza trunchiat: extinse_prea_lungi (jak r3-r1 P1-3).
    # Ordinea instantaneelor nu conteaza.
    nepotrivite, prea_lungi = set(), set()
    for k, apar in restranse.items():
        if k not in mesaje: continue
        intreg, pre_k = semne_k[k]["text_brut"] or "", semne_k[k]["pre"]
        for partial, pre in apar:
            p0 = partial[:-len(ELIPSA)] if partial.endswith(ELIPSA) else partial
            if pre != pre_k or not (intreg.startswith(p0) or intreg.startswith(p0.rstrip())) or intreg == partial or len(intreg) <= len(partial):
                nepotrivite.add(k); break
        if k not in nepotrivite and semne_k[k]["trunchiat"]: prea_lungi.add(k)
    for k in nepotrivite | prea_lungi: del mesaje[k]
    nr["extinse_ok"] = sum(1 for k in restranse if k in mesaje)
    nr["extinse_esuat"] = len(restranse) - nr["extinse_ok"]
    nr["extinse_nepotrivite"] = len(nepotrivite)
    nr["extinse_prea_lungi"] = len(prea_lungi)
    # scheletele: cele dinaintea primei chei incarcate = marginea ferestrei; cele de dupa = nerezolvate (lipsa in mijloc / la capat)
    prima, nerezolvate = chei_nerezolvate(ordine, incarcate)
    nr["margine"] = prima
    nr["nerezolvate"] = len(nerezolvate)
    nr["schelete_rezolvate"] = len(schelete & incarcate)
    ordine = ordine[prima:]
    # intervalul zilei unei chei = intersectia intervalelor din toate instantaneele (o aparitie fara separator nu sterge margina alteia; un interval gol =
    # contradictie); separatoarele se folosesc DOAR daca nicio ora sigura nu le contrazice (eticheta veche / alta forma = toate ignorate)
    zile = {}
    for k, ivs in zile_k.items():
        js, ss = [a for a, _ in ivs if a is not None], [b for _, b in ivs if b is not None]
        zj, zs = (max(js) if js else None), (min(ss) if ss else None)
        if zj is not None and zs is not None and zj > zs: contrazise += 1
        # jak r2 P1: intervalul FINAL al cheii (separatorul poate veni dintr-o captura in care randul era schelet) comparat cu zilele sigure ale cheii din
        # TOATE capturile (data poate veni dintr-o captura fara separator)
        if any((zj is not None and d < zj) or (zs is not None and d > zs) for d in date_k.get(k, ())): contrazise += 1
        if zj is not None or zs is not None: zile[k] = (zj, zs)
    nr["separatoare_contrazise"] = contrazise
    if contrazise: zile = {}
    # marginile = intervalul unic al cheii (doua texte diferite pe instantanee = nicio margine)
    limite = {k: next(iter(v)) for k, v in limite_k.items() if len(v) == 1}
    nr["ore_deduse"], nr["ore_nededuse"], nr["ore_din_separator"] = deduce_ore(ordine, mesaje, semne_k, acum or datetime.datetime.now(J.UTC), limite, zile)
    lot = [mesaje[k] for k in ordine if k in mesaje and "ora_mesaj" in mesaje[k]]
    nr["trunchiate"] = sum(1 for k in ordine if k in mesaje and semne_k[k]["trunchiat"]); nr["compuse"] = sum(1 for k in ordine if k in mesaje and semne_k[k]["compus"])
    nr["sterse"] = len(sterse - conflictuale)
    nr["afisare_unica"] = sum(1 for k in ordine if k in mesaje and semne_k[k]["forma"] == "afisare_unica")
    # grupuri: mesajele primite salvate FARA autor (WhatsApp nu l-a aratat pe rand: media fara data-pre-plain-text, mijlocul unei serii) — diagnostic, nu lipsa
    nr["autor_necunoscut"] = sum(1 for k in ordine if k in mesaje and "ora_mesaj" in mesaje[k] and semne_k[k].get("autor_necunoscut"))
    # reperul gasit = mesajul persistat SAU sters intre timp (cheia lui e in fereastra: continuitatea e dovedita, nu e gol)
    reper_gasit = reper_cheie is None or reper_cheie in mesaje or reper_cheie in (sterse - conflictuale)
    curat = (sum(nr[c] for c in NEPERSISTABILE) == 0 and nr["conflicte"] == 0 and nr["discontinuu"] == 0 and nr["nerezolvate"] == 0
             and nr["ore_nededuse"] == 0 and nr["antet_nepotrivit"] == 0 and nr["extinse_esuat"] == 0)
    confirmat_gol = citite > 0 and nr["nemesaj"] == citite
    complet = curat and reper_gasit and nr["trunchiate"] == 0 and nr["compuse"] == 0 and citite > 0
    return {"lot": lot, "numar": nr, "reper_gasit": reper_gasit, "reper_nou": lot[-1] if lot else None, "complet": complet, "curat": curat,
            "citite": citite, "confirmat_gol": confirmat_gol}


def lipsa_din(nr):
    """Randurile / cheile citite dar NEPERSISTATE (semnalate durabil ca lipsa); straina nu intra (citirea e anulata inainte). Restransele = pe CHEI
    (extinse_esuat: o aparitie restransa a unei chei extinse cu succes in alt instantaneu nu e lipsa)."""
    return (sum(nr[c] for c in ("nerecunoscut", "fara_ora", "cheie_invalida", "directie_incerta", "eroare_dom"))
            + nr["conflicte"] + nr["nerezolvate"] + nr["ore_nededuse"] + nr["extinse_esuat"])


def nota_numar(n):
    """Rezumatul numaratorilor pentru nota din BD (fara texte)."""
    parti = [f"{k} {n[k]}" for k in ("nemesaj", "neincarcat", "nerecunoscut", "fara_ora", "cheie_invalida", "straina", "directie_incerta", "restrans", "eroare_dom",
                                     "extinse_ok", "extinse_esuat", "extinse_nepotrivite", "extinse_prea_lungi", "nerezolvate", "schelete_rezolvate", "ore_deduse", "ore_din_separator", "ore_nededuse", "separatoare_contrazise",
                                     "trunchiate", "compuse", "conflicte", "discontinuu", "sterse", "afisare_unica", "autor_necunoscut") if n.get(k)]
    return ("; " + ", ".join(parti)) if parti else ""


def antet_confirma(titlu, numar, eticheta=None, grup=False):
    """Conversatia deschisa e cea ceruta DOAR daca titlul antetului (elementul de identitate, nu toate liniile) este exact eticheta asteptata SAU este un numar
    de telefon (doar cifre / + / spatii / paranteze / cratime / marcaje de directie) al carui numar canonic COMPLET = numarul cerut. Altfel False (neconcludent = refuz).
    GRUP (24.12.2026): doar titlul, comparat pe titlu_comparabil (NBSP / spatii multiple = acelasi titlu), fara ramura numerica; persoanele: neschimbat."""
    if grup:
        e = titlu_comparabil(eticheta)
        return bool(e) and titlu_comparabil(titlu) == e
    t = fara_marcaje(titlu)
    if not t: return False
    if eticheta and t == eticheta.strip(): return True
    if re.fullmatch(r"[+0-9 ()\-.]{8,30}", t):
        a, b = J.norm_numar(t), J.norm_numar(numar)
        return a is not None and a == b
    return False


def text_cautare(numar):
    """Ce se scrie in caseta de cautare: DOAR cifrele numarului canonic (ex. „40710000001”), fara „+” / spatii; WhatsApp potriveste numerele pe cifre.
    Numar invalid = None (nimic de cautat)."""
    return J.norm_numar(numar)


def alege_rezultat(rezultate, numar, eticheta=None, grup=False):
    """Indexul rezultatului de deschis din lista citita de _JS_CAUTARE: exact UN rezultat din sectiunea „Conversatii” (conv) al carui titlu confirma
    conversatia (antet_confirma: eticheta exacta sau numarul canonic complet; GRUP: titlu_comparabil, deci si unicitatea e pe titlul comparabil — doua
    rezultate care difera doar prin spatii = ambiguu); rezultatele din „Mesaje” / „Contacte” / sectiuni necunoscute nu se apasa
    niciodata (un rezultat din „Mesaje” ar deschide conversatia la un mesaj vechi). (index, None) sau (None, motiv)."""
    if not isinstance(rezultate, list): return None, "rezultate ilizibile"
    cand = [i for i, x in enumerate(rezultate) if isinstance(x, dict) and x.get("sectiune") == "conv" and isinstance(x.get("titlu"), str)
            and antet_confirma(x["titlu"], numar, eticheta, grup)]
    if len(cand) != 1: return None, ("niciun rezultat potrivit in Conversatii" if not cand else f"{len(cand)} rezultate potrivite in Conversatii (ambiguu)")
    return cand[0], None


SECTIUNI_CAUTARE = ("conv", "contacte", "mesaje")


def rezultate_citite(r, q):
    """Citirea _JS_CAUTARE e una a rezultatelor cautarii q: caseta = exact q si cel putin un antet de sectiune RECUNOSCUT (altfel interfata nu e cea
    cunoscuta / rezultatele nu au aparut inca)."""
    return (isinstance(r, dict) and r.get("caseta") == q and isinstance(r.get("rezultate"), list) and isinstance(r.get("sectiuni"), list)
            and any(s in SECTIUNI_CAUTARE for s in r["sectiuni"]))


def numar_din_detalii(numere, numar):
    """„Detalii contact” confirma numarul DOAR daca toate numerele de telefon citite din panou au acelasi numar canonic = numarul cerut (cel putin unul)."""
    b = J.norm_numar(numar)
    if b is None or not isinstance(numere, list) or not numere: return False
    can = {J.norm_numar(fara_marcaje(x)) if isinstance(x, str) else None for x in numere}
    return can == {b}


def _progres_sigur(baza, contact_id, cont, reper_cheie, reusita, gol, nota, log):
    """Salveaza progresul si VERIFICA raspunsul: 'SALVAT' | 'REPER_VECHI' (alt colector a mers mai departe: nimic schimbat, rezultat concurent explicit) |
    'NESALVAT: <cod>' (refuz, eroare de BD, raspuns invalid)."""
    try:
        r = J.colectare_stare(baza, contact_id, cont, reper_cheie, reusita, gol, nota)
    except (J.EroareBaza, ValueError) as e:
        st = "NESALVAT: " + type(e).__name__ + ": " + str(e)[:120]
        log(json.dumps({"progres": st, "contact_id": contact_id, "cont": cont}, ensure_ascii=False)); return st
    if isinstance(r, dict) and r.get("ok") is True: return "SALVAT"
    if isinstance(r, dict) and r.get("ok") is False and r.get("cod") == "REPER_VECHI": return "REPER_VECHI"
    st = "NESALVAT: " + (str(r.get("cod")) if isinstance(r, dict) else "RASPUNS_INVALID")
    log(json.dumps({"progres": st, "contact_id": contact_id, "cont": cont}, ensure_ascii=False)); return st


def colecteaza_conversatia(baza, cititor, rand_lista, n=40, log=print, acum=None):
    """O conversatie din lista alba: deschide (titlul + numarul verificate), citeste, scrie lotul, apoi progresul (DOAR dupa persistare). Intoarce rezumatul
    (fara texte): ok = mesajele persistate (sau nimic de persistat) SI progresul confirmat; complet = citire concludenta; gol; progres; numaratori.
    La final (orice rezultat) cititorul inchide „Detalii contact” (termina); o inchidere esuata e raportata, nu schimba rezultatul colectarii."""
    try:
        return _colecteaza(baza, cititor, rand_lista, n, log, acum)
    finally:
        termina = getattr(cititor, "termina", None)
        if callable(termina):
            try: termina()
            except Exception as e: log(json.dumps({"cont": rand_lista.get("cont"), "contact_id": rand_lista.get("contact_id"), "inchidere_detalii": f"{type(e).__name__}: {str(e)[:120]}"}))


def _colecteaza(baza, cititor, rand_lista, n, log, acum):
    cont, contact_id = rand_lista["cont"], int(rand_lista["contact_id"])
    grup = rand_lista.get("tip") == "grup"
    numar = None if grup else rand_lista["numar"]
    reper = rand_lista.get("reper_cheie")
    rez = {"cont": cont, "contact_id": contact_id, "ok": False, "complet": False}
    if grup: rez["grup"] = True

    def fara_lot(eticheta, detalii):
        rez["eroare"] = f"{eticheta}: {detalii}"[:200]
        rez["progres"] = _progres_sigur(baza, contact_id, cont, None, False, False, rez["eroare"], log)
        log(json.dumps(rez, ensure_ascii=False)); return rez

    def mod_deschidere():
        # cum s-a deschis conversatia (cititorul real): prin cautare / rezerva (navigarea dupa numar) — booleene, ca sa ajunga si in jurnalul lansatorului
        mod = getattr(cititor, "mod_deschidere", None)
        if isinstance(mod, str):
            rez.update({"deschidere": mod, "deschis_prin_cautare": mod == "cautare", "deschidere_rezerva": mod.startswith("rezerva")})

    try:
        if grup:
            # grupul: titlul EXACT + id-ul grupului (stocarea WhatsApp Web: titlul unic, al acestui grup) + „Info grup” tinut deschis (20270216a)
            titlu = cititor.deschide_grup(cont, rand_lista.get("eticheta_wa"), rand_lista.get("grup_jid"))
        else:
            titlu = cititor.deschide(cont, rand_lista["numar"], rand_lista.get("eticheta_wa"))
    except Exception as e:
        mod_deschidere()
        return fara_lot("DESCHIDERE", f"{type(e).__name__}: {str(e)[:120]}")
    mod_deschidere()
    if grup and (getattr(cititor, "grup_verificat", False) is not True or not isinstance(titlu, str) or not fara_marcaje(titlu)):
        return fara_lot("IDENTITATE", "grupul nu e verificat (titlu exact / stocare / Info grup); nimic citit")
    if not grup and (getattr(cititor, "numar_verificat", False) is not True or not isinstance(titlu, str) or not fara_marcaje(titlu)):
        # id-urile nu mai contin JID-ul: legatura conversatie <-> contact = numarul verificat la deschidere (titlul numeric sau „Detalii contact”)
        return fara_lot("IDENTITATE", "numarul conversatiei nu e verificat (titlu numeric / Detalii contact); nimic citit")
    try:
        c = normalizeaza_citire(cititor.mesaje(n))
    except Exception as e:
        return fara_lot("CITIRE", f"{type(e).__name__}: {str(e)[:120]}")
    instantanee, incomplet, motive = list(c["instantanee"]), c["incomplet"], [c["motiv"]] if c["motiv"] else []
    extinderi = dict(c["extinderi"])
    p = planifica(instantanee, reper, titlu, acum, numar, grup)
    recitire_esuata = False
    if not p["reper_gasit"] and n < 500 and not p["numar"]["straina"] and not p["numar"]["antet_nepotrivit"]:
        try:
            c2 = normalizeaza_citire(cititor.mesaje(min(500, n * 3)))
            p2 = planifica(instantanee + c2["instantanee"], reper, titlu, acum, numar, grup)   # recitirea se ADAUGA (instantaneele se imbina, nimic nu se inlocuieste)
            instantanee += c2["instantanee"]; p = p2; incomplet = incomplet or c2["incomplet"]
            for k, v in c2["extinderi"].items(): extinderi[k] = extinderi.get(k, 0) + v
            if c2["motiv"]: motive.append(c2["motiv"])
        except Exception as e:
            # recitirea a picat: lotul primei citiri se persista, dar golul NU e dovedit si reperul NU se muta
            recitire_esuata = True; rez["eroare_recitire"] = f"RECITIRE: {type(e).__name__}: {str(e)[:120]}"
    nr = p["numar"]
    if nr["straina"] or nr["antet_nepotrivit"]:
        # randuri ale altei conversatii / instantanee cu alt antet sau numar (si cu zero randuri): nimic nu se scrie pe acest contact
        return fara_lot("IDENTITATE", f"{nr['straina']} randuri ale altei conversatii sau fara antet confirmat ({nr['antet_nepotrivit']} instantanee); nimic scris")
    lot = p["lot"]
    neconcludent = incomplet or recitire_esuata or nr["discontinuu"] > 0
    gol_fereastra = (not p["reper_gasit"]) and not neconcludent
    # randurile citite dar NEPERSISTATE se SEMNALEAZA durabil in BD ca lipsa (gol_semnalat_la + nota), chiar la prima colectare (r4 P1-1)
    lipsa = lipsa_din(nr)
    gol = gol_fereastra or lipsa > 0
    rez.update({"citite": p["citite"], "valide": len(lot), **{k: nr[k] for k in nr}, "gol": gol, "lipsa_semnalata": lipsa, "recitire_esuata": recitire_esuata, "citire_incompleta": incomplet,
                "apasari": extinderi})
    complet = p["complet"] and not neconcludent
    # reperul se muta DOAR pe o citire curata (r3 P1-3)
    poate_muta_reperul = p["curat"] and not neconcludent
    sufix = (f"; CITIRE_INCOMPLETA ({', '.join(motive) or 'derulare'})" if incomplet else "") + ("; RECITIRE_ESUATA" if recitire_esuata else "")
    if not lot:
        if p["confirmat_gol"] and not neconcludent:
            nota = "FARA_MESAJE (doar randuri de sistem)" + ("; GOL: reperul anterior nu e in fereastra" if gol else "")
        elif p["citite"] == 0:
            nota = "ZERO_RANDURI: nicio linie citita (conversatia nu e confirmata goala)" + sufix
        else:
            nota = f"NIMIC_PERSISTABIL: {p['citite']} randuri citite{nota_numar(nr)}" + sufix + (f"; LIPSA_SEMNALATA {lipsa}" if lipsa else "") + ("; GOL" if gol_fereastra else "")
        complet = complet and p["confirmat_gol"]
        rez["progres"] = _progres_sigur(baza, contact_id, cont, None, complet, gol, nota, log)
        rez["complet"] = complet; rez["reper_mutat"] = False
        rez["ok"] = rez["progres"] in ("SALVAT", "REPER_VECHI")
        if gol and rez["progres"] != "SALVAT": rez["gol_nesemnalat"] = True
        log(json.dumps(rez, ensure_ascii=False)); return rez
    try:
        r = J.mesaje_scrie(baza, contact_id, cont, lot)
    except (J.EroareBaza, ValueError) as e:
        return fara_lot("SCRIERE", f"{type(e).__name__}: {str(e)[:120]}")
    if not (isinstance(r, dict) and r.get("ok") is True):
        return fara_lot("SCRIERE", json.dumps(r, ensure_ascii=False)[:160])
    rez.update({"inserate": r.get("inserate"), "existente": r.get("existente"), "diferite": len(r.get("diferite") or [])})
    nota = f"CITIT {p['citite']}: persistate {len(lot)} (noi {r.get('inserate')}, existente {r.get('existente')}, diferite {len(r.get('diferite') or [])}){nota_numar(nr)}{sufix}"
    if lipsa: nota = f"LIPSA_SEMNALATA: {lipsa} randuri citite dar nepersistate; " + nota
    if gol_fereastra: nota = f"GOL: reperul anterior nu e in fereastra de {p['citite']}; " + nota
    if not poate_muta_reperul: nota = "REPER_PASTRAT; " + nota
    if not complet: nota = "INCOMPLET; " + nota
    reper_nou = p["reper_nou"]["cheie_sursa"] if poate_muta_reperul else None
    rez["progres"] = _progres_sigur(baza, contact_id, cont, reper_nou, complet, gol, nota, log)
    rez["reper_mutat"] = reper_nou is not None and rez["progres"] == "SALVAT"
    rez["complet"] = complet
    rez["ok"] = rez["progres"] in ("SALVAT", "REPER_VECHI")
    if gol and rez["progres"] != "SALVAT": rez["gol_nesemnalat"] = True
    log(json.dumps(rez, ensure_ascii=False)); return rez


MANUAL_PROASPAT_S = 15 * 60       # .wa_manual mai nou de atat = lucru manual pe WhatsApp (aceeasi regula ca lansatorul W3 si poll_fire.sh; paritate testata)


def manual_activ(cale, acum_s, stat=os.stat):
    """(activ, motiv): lipsa = inactiv; mai nou de 15 minute, cu ora in viitor sau ilizibil = activ (fail-closed). Aceeasi regula ca
    scripts/server/wa_colector_lansator.manual_activ (dublura: lansatorul nu importa cod neverificat; paritatea e testata)."""
    try: st = stat(cale)
    except FileNotFoundError: return False, None
    except OSError as e: return True, f'.wa_manual ilizibil ({type(e).__name__})'
    varsta = acum_s - st.st_mtime
    if varsta < 0: return True, '.wa_manual cu ora in viitor'
    if varsta < MANUAL_PROASPAT_S: return True, 'lucru manual pe WhatsApp (.wa_manual proaspat)'
    return False, None


def citeste_intervale(cale=INTERVALE_FISIER):
    """Intervalele trecerilor din scripts/wa/wa_intervale.json: EXACT cheile grupuri_min / persoane_min / toleranta_s (plus „descriere”, text), intregi in
    LIMITE_INTERVALE. Fisier lipsa / ilizibil / alta forma = RuntimeError (configurare: colectorul nu porneste, cod 2)."""
    try:
        with open(cale, encoding="utf-8") as f: d = json.load(f)
    except (OSError, ValueError) as e:
        raise RuntimeError(f"INTERVALE: {os.path.basename(cale)} ilizibil ({type(e).__name__})") from None
    if not isinstance(d, dict) or set(d) - {"descriere"} != set(LIMITE_INTERVALE): raise RuntimeError("INTERVALE: cheile cerute: " + ", ".join(LIMITE_INTERVALE))
    out = {}
    for k, (a, b) in LIMITE_INTERVALE.items():
        v = d[k]
        if not (isinstance(v, int) and not isinstance(v, bool) and a <= v <= b): raise RuntimeError(f"INTERVALE: {k} = intreg intre {a} si {b}")
        out[k] = v
    return out


def de_colectat(lista, intervale):
    """(alese, sarite) dintr-o lista de colectare: GRUPURILE la fiecare trecere (task-ul ruleaza la grupuri_min), PERSOANELE doar daca n-au fost colectate
    niciodata (secunde_de_la_colectare NULL) sau au trecut cel putin persoane_min * 60 - toleranta_s secunde (ceasul BD). O valoare de alta forma = se
    colecteaza (o citire in plus, nu o omisiune). Ordinea: grupurile intai, apoi persoanele (ordinea BD in fiecare)."""
    prag = intervale["persoane_min"] * 60 - intervale["toleranta_s"]
    grupuri, persoane, sarite = [], [], []
    for r in lista:
        if r.get("tip") == "grup": grupuri.append(r); continue
        s = r.get("secunde_de_la_colectare")
        if isinstance(s, int) and not isinstance(s, bool) and 0 <= s < prag: sarite.append(r)
        else: persoane.append(r)
    return grupuri + persoane, sarite


def o_trecere(baza, cititori, n=40, doar_cont=None, log=print, pauza=None, intervale=None):
    """O trecere peste lista de colectare (wa.srv_lista_colectare, 20270216a: persoanele SI grupurile). cititori = {cont: cititor}; un cont fara cititor e
    sarit si semnalat. Intoarce {lista_ok, eroare, rezultate, sarite}. intervale (citeste_intervale) = grupurile mereu, persoanele doar cand le-a venit randul
    (sarite = numarul lor); None = toate. Intai matura lacatele expirate in 'expediere', apoi colecteaza; o exceptie neasteptata pe o conversatie e
    inregistrata pe ea si trecerea continua. Lista ilizibila = lista_ok False (NU „zero conversatii”). pauza = functie verificata INAINTE de fiecare
    conversatie (lucrul manual, jak r4-r1 P1-2): adevarat = conversatia curenta si cele ramase NU se ating (amanat, AMANAT_MANUAL), tab-ul e lasat omului."""
    try:
        m = J.lacate_expirate(baza)
        if isinstance(m, dict) and m.get("incerte"): log(json.dumps({"lacate_expirate": m}, ensure_ascii=False))
        elif not (isinstance(m, dict) and m.get("ok") is True): log(json.dumps({"lacate_expirate": "RASPUNS_NEASTEPTAT"}))
    except J.EroareBaza as e:
        log(json.dumps({"lacate_expirate": "EROARE " + str(e)[:200]}))
    try: lista = J.lista_colectare(baza)
    except J.EroareBaza as e:
        log(json.dumps({"lista_alba": "EROARE " + str(e)[:200]}))
        return {"lista_ok": False, "eroare": "LISTA_ALBA: " + str(e)[:200], "rezultate": [], "sarite": 0}
    sarite = []
    if intervale is not None:
        lista, sarite = de_colectat(lista, intervale)
        if doar_cont: sarite = [r for r in sarite if r.get("cont") == doar_cont]
    rez = []
    oprit = False
    for rand in lista:
        if doar_cont and rand.get("cont") != doar_cont: continue
        if not oprit and pauza is not None:
            try: oprit = bool(pauza())
            except Exception: oprit = True                 # verificarea a picat = lucru manual presupus (fail-closed)
        if oprit:
            rez.append({"cont": rand.get("cont"), "contact_id": rand.get("contact_id"), "ok": False, "amanat": True, "eroare": "AMANAT_MANUAL (lucru manual pe WhatsApp)"})
            log(json.dumps(rez[-1], ensure_ascii=False)); continue
        c = cititori.get(rand.get("cont"))
        if c is None:
            rez.append({"cont": rand.get("cont"), "contact_id": rand.get("contact_id"), "ok": False, "eroare": "FARA_CITITOR (portul CDP neconfigurat / tab ocupat)"})
            log(json.dumps(rez[-1], ensure_ascii=False)); continue
        try:
            rez.append(colecteaza_conversatia(baza, c, rand, n=n, log=log))
        except Exception as e:  # plasa de siguranta: o conversatie nu opreste trecerea
            rez.append({"cont": rand.get("cont"), "contact_id": rand.get("contact_id"), "ok": False, "eroare": f"NEASTEPTAT: {type(e).__name__}: {str(e)[:120]}"})
            log(json.dumps(rez[-1], ensure_ascii=False))
    return {"lista_ok": True, "eroare": None, "rezultate": rez, "sarite": len(sarite)}


def cod_iesire(trecere):
    """3 = lista alba ilizibila; 1 = cel putin o conversatie esuata / gol nesemnalat; 5 = nicio esuata, dar trecerea s-a oprit la lucrul manual (amanate);
    4 = toate ok, dar cel putin o citire neconcludenta / incompleta; 0 = lista citita, toate conversatiile ok SI complete (lista goala valida = 0)."""
    if not trecere.get("lista_ok"): return 3
    rez = trecere.get("rezultate") or []
    if any((not r.get("ok") and r.get("amanat") is not True) or r.get("gol_nesemnalat") for r in rez): return 1
    if any(r.get("amanat") is True for r in rez): return 5
    if any(not r.get("complet") for r in rez): return 4
    return 0


# ----------------------------------------------------------------------------------------------------------------------- cititorul real (Playwright, CDP loopback)
_JS = None
# derularea in sus cu ~80% din inaltimea panoului (pasul < ecranul: niciun rand nu sare peste fereastra de randare). Intoarce {inainte, dupa} sau null.
_JS_DERULARE = r"""() => {
  const r = document.querySelector('#main [role="row"]')
  for (let e = r; e; e = e.parentElement) {
    const s = getComputedStyle(e)
    if (e.scrollHeight > e.clientHeight + 4 && /(auto|scroll)/.test(s.overflowY)) {
      const inainte = e.scrollTop
      e.scrollTop = Math.max(0, inainte - Math.floor(e.clientHeight * 0.8))
      return { inainte, dupa: e.scrollTop }
    }
  }
  return null
}"""
# „Info grup” in browser (jak #1359 r1): textul unei frunze a panoului, ACELASI ca in extractor (wa_extrage_rand.js, `const textPanou = ...`, verificat
# textual de test_wa_marcaj_grup.mjs): \p{Cf} scos + taiat; gol = ''; orice caracter de control / separator de rand in textul BRUT = '<control>'.
# textPanou serveste DOAR alegerii frunzelor candidate (text nevid); TITLUL se compara pe textul BRUT al frunzei cu titluComparabil (jak #1503 r1 P1: nici
# \p{Cf} scos, nici santinele — '<control>' / '<lung>' — in comparatie; frunzele peste 120 de puncte de cod nu participa); marcajul = _JS_MARCAJ_GRUP pe textContent
# BRUT al oricarui element al panoului in afara listelor (frunza sau compus: forma reala 10.12.2026 e <span><span>Grup</span>  · <button>Membri: 19</button>
# </span>; jak #1359 r2), aceeasi regula ca marcaj_grup (RE_GRUP_PANOU), integral, peste 120 de puncte de cod = respins.
_JS_TEXT_PANOU = r"""(b) => {
    const s = String(b || '').replace(/\p{Cf}/gu, '').trim()
    if (!s) return ''
    for (let i = 0; i < b.length; i++) { const k = b.charCodeAt(i); if (k < 32 || (k > 126 && k < 160) || k === 8232 || k === 8233) return '<control>' }
    return s
  }"""
# candidatii panoului „Info grup” (jak #1360 r1), ACEEASI functie ca `const candidatiPanou = ...` din wa_extrage_rand.js (verificat textual): frunzele (primele
# 60 cu text, titlul) + compusele mici (marcajul compus din forma reala: <=4 elemente in el, fara liste / subtitlu / iconite / <br> in el, <=120 puncte de cod,
# primele 60); aceleasi plafoane in extractor si in _JS_ADUCE / _JS_EXTINDE, deci aceeasi decizie in ambele trasee
_JS_CANDIDATI_PANOU = r"""(pEl, textPanou) => {
    const ex = '[role="listitem"], [role="list"], [data-testid="chat-subtitle"], svg'
    const frunze = [], compuse = []
    for (const e of pEl.querySelectorAll('*')) {
      if (e.closest(ex)) continue
      if (!e.children.length) { if (frunze.length < 60 && textPanou(e.textContent)) frunze.push(e); continue }
      if (compuse.length >= 60 || e.querySelector(ex + ', br') || e.querySelectorAll('*').length > 4) continue
      const b = String(e.textContent || '')
      if (b.trim() && [...b].length <= 120) compuse.push(e)
    }
    return { frunze, compuse }
  }"""
_JS_MARCAJ_GRUP = r"""(s) => {
    if (typeof s !== 'string') return false
    const inviz = [8203, 8204, 8205, 8206, 8207, 8234, 8235, 8236, 8237, 8238, 8288, 8294, 8295, 8296, 8297, 65279]
    const spatii = [32, 160, 8239]
    const diacr = { 259: 'a', 258: 'a', 226: 'a', 194: 'a', 238: 'i', 206: 'i', 537: 's', 536: 's', 351: 's', 350: 's', 539: 't', 538: 't', 355: 't', 354: 't' }
    if ([...s].length > 120) return false
    let t = ''
    for (const ch of s) {
      const k = ch.codePointAt(0)
      if (k < 32 || (k > 126 && k < 160) || k === 8232 || k === 8233) return false
      if (inviz.includes(k)) continue
      t += spatii.includes(k) ? ' ' : (k >= 65 && k <= 90) ? String.fromCharCode(k + 32) : (diacr[k] || ch)
    }
    t = t.replace(/ +/g, ' ').replace(/^ | $/g, '')
    return /^(grup|group) ?· ?(?:[0-9]{1,4} (?:membri|membru|members|member|participanti|participants)|(?:membri|members|participanti|participants) ?: ?[0-9]{1,4})$/.test(t)
  }"""
# titlu_comparabil in browser (24.12.2026), ACEEASI regula: marcajele de directie (_MARCAJE) scoase, orice sir de spatii din _SPATII_TITLU -> un spatiu,
# capetele taiate; aceleasi coduri ca in Python (verificat de test_wa_grupuri) si acelasi tabel de cazuri (wa_titlu_cazuri.json, Python + Node)
_JS_TITLU_COMPARABIL = r"""(s) => {
    if (typeof s !== 'string') return ''
    const marcaje = [8206, 8207, 8234, 8235, 8236, 8237, 8238, 8294, 8295, 8296, 8297]
    const spatii = [9, 10, 11, 12, 13, 28, 29, 30, 31, 32, 133, 160, 5760, 8192, 8193, 8194, 8195, 8196, 8197, 8198, 8199, 8200, 8201, 8202, 8232, 8233, 8239, 8287, 12288]
    let t = ''
    for (const ch of s) {
      const k = ch.codePointAt(0)
      if (marcaje.includes(k)) continue
      t += spatii.includes(k) ? ' ' : ch
    }
    return t.split(' ').filter((x) => x !== '').join(' ')
  }"""
# pasul de completare: aduce in ecran randul cu EXACT acest data-id (comparatie pe atribut, nu selector construit din text, doar in #main, unic); doar
# derulare, niciun click. In ACELASI apel, inainte de derulare: titlul antetului = cel confirmat si „Detalii contact” deschis cu numerele = exact numarul
# (jak r1 P2: identitatea dovedita in momentul derularii, nu doar in captura de dupa). Intoarce true doar daca a derulat. Proba: test_wa_extrage_rand.mjs.
_JS_ADUCE = r"""(a) => {
  const titluComparabil = __JS_TITLU_COMPARABIL__
  const t = document.querySelector('#main header [data-testid="conversation-info-header-chat-title"]')
  // persoana: antetul EXACT cel confirmat; grup: pe titluComparabil (forma spatiilor se poate schimba intre capturi; jak #1503 r2 P2)
  if (!t || (a.grup ? titluComparabil(String(t.textContent || '')) !== titluComparabil(a.titlu) : String(t.textContent || '') !== a.titlu)) return false
  const pEl = document.querySelector(a.grup ? '[data-testid="chat-info-drawer"], [data-testid="group-info-drawer"]' : '[data-testid="chat-info-drawer"]')
  if (!pEl) return false
  if (a.grup) {
    const tc = titluComparabil(a.titlu)
    const textPanou = __JS_TEXT_PANOU__, marcajGrup = __JS_MARCAJ_GRUP__, candidatiPanou = __JS_CANDIDATI_PANOU__
    const cand = candidatiPanou(pEl, textPanou)
    const tx = cand.frunze.map((e) => String(e.textContent || '')).filter((b) => [...b].length <= 120).map(titluComparabil)
    if (!tc || !tx.includes(tc) || ![...cand.frunze, ...cand.compuse].some((e) => marcajGrup(e.textContent))) return false
  } else {
    const nr = [...pEl.querySelectorAll('[data-testid="contact-info-secondary-title"] span, [data-testid="contact-info-secondary-title"] div, [data-testid="container_with_separator"] [data-testid="selectable-text"], [data-testid="container_with_separator"] [data-testid="selectable-text"] span')]
      .filter((e) => !e.children.length && !e.closest('[role="listitem"], [data-testid="chat-subtitle"]')).map((e) => String(e.textContent || '').replace(/\p{Cf}/gu, '').trim())
      .filter((s) => /^\+[0-9][0-9 ()\-.]{7,}$/.test(s)).map((s) => s.replace(/[^0-9]/g, ''))
    if (!nr.length || nr.some((x) => x !== a.cifre)) return false
  }
  const e = [...document.querySelectorAll('#main [data-id]')].filter((x) => x.getAttribute('data-id') === a.id)
  if (e.length !== 1) return false
  const r = e[0].closest('[role="row"]') || e[0]
  r.scrollIntoView({ block: 'center' })
  return true
}""".replace("__JS_TEXT_PANOU__", _JS_TEXT_PANOU).replace("__JS_MARCAJ_GRUP__", _JS_MARCAJ_GRUP).replace("__JS_CANDIDATI_PANOU__", _JS_CANDIDATI_PANOU).replace("__JS_TITLU_COMPARABIL__", _JS_TITLU_COMPARABIL)
# extinderea unui mesaj restrans (runda 3, decizia owner-ului 09.12.2026): apasa DOAR butonul „Afiseaza mai mult” al mesajului cu EXACT acest data-id, in
# ACELASI apel cu verificarea identitatii (titlu + numarul din „Detalii contact”, ca _JS_ADUCE). Butonul (forma reala 09.12.2026: DIV role=button
# data-testid=caption-read-more-button, fara copii, in msg-container, langa textul trunchiat cu „…”) trebuie sa fie UNIC in elementul cu data-id, in
# msg-container-ul lui, fara link / text selectabil / camp editabil deasupra, cu eticheta cunoscuta. Intoarce {apasat: true, efecte} (efecte = adresa +
# dialogurile / meniurile deschise inainte de apasare, comparate de cititor dupa) sau {apasat: false, motiv}. Nimic altceva nu e apasat. Proba: test_wa_extrage_rand.mjs.
_JS_EXTINDE = r"""(a) => {
  const titluComparabil = __JS_TITLU_COMPARABIL__
  const t = document.querySelector('#main header [data-testid="conversation-info-header-chat-title"]')
  // persoana: antetul EXACT cel confirmat; grup: pe titluComparabil (forma spatiilor se poate schimba intre capturi; jak #1503 r2 P2)
  if (!t || (a.grup ? titluComparabil(String(t.textContent || '')) !== titluComparabil(a.titlu) : String(t.textContent || '') !== a.titlu)) return { apasat: false, motiv: 'TITLU' }
  const pEl = document.querySelector(a.grup ? '[data-testid="chat-info-drawer"], [data-testid="group-info-drawer"]' : '[data-testid="chat-info-drawer"]')
  if (!pEl) return { apasat: false, motiv: 'PANOU' }
  if (a.grup) {
    const tc = titluComparabil(a.titlu)
    const textPanou = __JS_TEXT_PANOU__, marcajGrup = __JS_MARCAJ_GRUP__, candidatiPanou = __JS_CANDIDATI_PANOU__
    const cand = candidatiPanou(pEl, textPanou)
    const tx = cand.frunze.map((e) => String(e.textContent || '')).filter((b) => [...b].length <= 120).map(titluComparabil)
    if (!tc || !tx.includes(tc) || ![...cand.frunze, ...cand.compuse].some((e) => marcajGrup(e.textContent))) return { apasat: false, motiv: 'GRUP' }
  } else {
    const nr = [...pEl.querySelectorAll('[data-testid="contact-info-secondary-title"] span, [data-testid="contact-info-secondary-title"] div, [data-testid="container_with_separator"] [data-testid="selectable-text"], [data-testid="container_with_separator"] [data-testid="selectable-text"] span')]
      .filter((e) => !e.children.length && !e.closest('[role="listitem"], [data-testid="chat-subtitle"]')).map((e) => String(e.textContent || '').replace(/\p{Cf}/gu, '').trim())
      .filter((s) => /^\+[0-9][0-9 ()\-.]{7,}$/.test(s)).map((s) => s.replace(/[^0-9]/g, ''))
    if (!nr.length || nr.some((x) => x !== a.cifre)) return { apasat: false, motiv: 'NUMAR' }
  }
  const e = [...document.querySelectorAll('#main [data-id]')].filter((x) => x.getAttribute('data-id') === a.id)
  if (e.length !== 1) return { apasat: false, motiv: 'RAND' }
  const cont = e[0].querySelector('[data-testid="msg-container"]')
  const b = [...e[0].querySelectorAll('[data-testid="caption-read-more-button"]')]
  if (!b.length) return { apasat: false, motiv: 'FARA_BUTON' }
  if (!cont || b.length !== 1 || !cont.contains(b[0])) return { apasat: false, motiv: 'BUTON' }
  const x = b[0]
  if (x.getAttribute('role') !== 'button' || x.children.length || x.closest('a, [href], span.selectable-text, [contenteditable]')) return { apasat: false, motiv: 'FORMA' }
  if (!/^(Afi[șş]ează mai mult|Cite[șş]te mai mult|Read more)$/.test(String(x.textContent || '').trim())) return { apasat: false, motiv: 'ETICHETA' }
  const efecte = { adresa: location.href, dialoguri: document.querySelectorAll('[role="dialog"]').length, meniuri: document.querySelectorAll('[role="menu"]').length,
    popup: document.querySelectorAll('[data-animate-modal-popup]').length }
  x.click()
  return { apasat: true, efecte }
}""".replace("__JS_TEXT_PANOU__", _JS_TEXT_PANOU).replace("__JS_MARCAJ_GRUP__", _JS_MARCAJ_GRUP).replace("__JS_CANDIDATI_PANOU__", _JS_CANDIDATI_PANOU).replace("__JS_TITLU_COMPARABIL__", _JS_TITLU_COMPARABIL)
_JS_EFECTE = r"""() => ({ adresa: location.href, dialoguri: document.querySelectorAll('[role="dialog"]').length, meniuri: document.querySelectorAll('[role="menu"]').length,
  popup: document.querySelectorAll('[data-animate-modal-popup]').length })"""
# aducerea conversatiei la mesajele RECENTE inaintea citirii (jak r2 P1: conversatia tinta deja deschisa poate fi ramasa derulata in istoric de trecerea
# anterioara): acelasi panou derulabil ca _JS_DERULARE, derulat la capat. {derulabil: false} = niciun panou derulabil (totul incape / fara randuri);
# altfel {derulabil: true, sus, vizibil, inaltime} dupa derulare. Proba: test_wa_extrage_rand.mjs (sectiunea 7).
_JS_LA_CAPAT = r"""() => {
  const r = document.querySelector('#main [role="row"]')
  for (let e = r; e; e = e.parentElement) {
    const s = getComputedStyle(e)
    if (e.scrollHeight > e.clientHeight + 4 && /(auto|scroll)/.test(s.overflowY)) {
      e.scrollTop = e.scrollHeight
      return { derulabil: true, sus: e.scrollTop, vizibil: e.clientHeight, inaltime: e.scrollHeight }
    }
  }
  return { derulabil: false }
}"""
# aplicatia incarcata si logata: bara laterala cu lista conversatiilor (pe ecranul de conectare / incarcare nu exista)
_JS_APLICATIE = r"""() => !!(document.querySelector('#side') && document.querySelector('#pane-side'))"""
# cautarea din bara laterala (deschiderea fara reincarcare, 09.12.2026). Caseta = EXACT un camp editabil in #side (contenteditable role=textbox sau
# input text; caseta de scris mesaje e in #main, nu in #side). Rezultatele = titlurile [data-testid=cell-frame-title] span[title] din #pane-side, fiecare in
# sectiunea ultimului antet dinaintea lui, in ordinea documentului: antet = cel mai adanc element cu textul exact „Conversaţii” / „Chaturi” / „Chats” (conv),
# „Contacte” / „Contacts”, „Mesaje” / „Messages”, in afara oricarui rand de rezultat; ORICE alt text vizibil din afara randurilor de rezultat (rand sau
# element simplu, de ex. „Mesaje (2)”) = sectiune necunoscuta (rezultatele de dupa el nu se apasa). a.index = null -> {caseta, sectiuni, rezultate:
# [{sectiune, titlu}]} (null = interfata lipsa / alta forma). a.index = numar -> {rand, info}: info = aceeasi citire, facuta in ACELASI apel (cititorul o
# compara cu lista stabila si reaplica alege_rezultat); rand = randul acelui rezultat DOAR daca caseta = a.caseta, rezultatul e in „Conversatii”, are
# titlul a.titlu si e singurul cu acest titlu acolo, altfel null (nimic apasat; clicul il da cititorul). Proba: test_wa_extrage_rand.mjs (sectiunea 7).
_JS_CAUTARE = r"""(a) => {
  const side = document.querySelector('#side'), ps = document.querySelector('#pane-side')
  if (!side || !ps) return null
  const casete = [...side.querySelectorAll('[contenteditable="true"][role="textbox"], input[type="text"]')]
  if (casete.length !== 1) return null
  const c = casete[0]
  const caseta = String((c.tagName === 'INPUT' ? c.value : c.textContent) || '').replace(/\p{Cf}/gu, '').trim()
  const curat = (e) => {
    let s = ''
    const tw = document.createTreeWalker(e, NodeFilter.SHOW_TEXT)
    for (let n = tw.nextNode(); n; n = tw.nextNode()) if (!(n.parentElement && n.parentElement.closest('svg'))) s += n.nodeValue
    return s.replace(/\p{Cf}/gu, '').replace(/\s+/g, ' ').trim()
  }
  const sectiune = (t) => /^(Conversa[țţt]ii|Chaturi|Chats)$/i.test(t) ? 'conv' : /^(Contacte|Contacts)$/i.test(t) ? 'contacte' : /^(Mesaje|Messages)$/i.test(t) ? 'mesaje' : null
  const RAND = '[role="row"], [role="listitem"]'
  const inRezultat = (e) => { const r = e.closest(RAND); return !!e.closest('[data-testid="cell-frame-title"]') || !!(r && ps.contains(r) && r.querySelector('[data-testid="cell-frame-title"]')) }
  const ev = []
  // fiecare text vizibil din afara randurilor de rezultat (fara titlurile SVG ale iconitelor): in antetul recunoscut cel mai apropiat (stramosul cu textul
  // exact al unei sectiuni) = acel antet; altfel = sectiune NECUNOSCUTA (jak r1 P1-2: „Mesaje (2)” ca element simplu nu mosteneste sectiunea anterioara)
  const w = document.createTreeWalker(ps, NodeFilter.SHOW_TEXT)
  for (let n = w.nextNode(); n; n = w.nextNode()) {
    const p = n.parentElement
    if (!p || !String(n.nodeValue || '').replace(/\p{Cf}/gu, '').trim() || p.closest('svg') || inRezultat(p)) continue
    let a = p, t = null
    for (; a && a !== ps; a = a.parentElement) { t = sectiune(curat(a)); if (t) break }
    ev.push({ e: n, antet: t || 'necunoscuta' })
  }
  for (const t of ps.querySelectorAll('[data-testid="cell-frame-title"]')) {
    const s = t.querySelector('span[title]'), r = t.closest(RAND)
    ev.push({ e: t, titlu: s ? s.getAttribute('title') : null, rand: r && ps.contains(r) ? r : null })
  }
  ev.sort((x, y) => x.e === y.e ? 0 : (x.e.compareDocumentPosition(y.e) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1))
  let cur = null
  const sectiuni = [], rez = []
  for (const x of ev) {
    if (x.antet) { cur = x.antet; if (!sectiuni.includes(cur)) sectiuni.push(cur) } else rez.push({ sectiune: cur, titlu: x.titlu, rand: x.rand })
  }
  const info = { caseta, sectiuni, rezultate: rez.map((x) => ({ sectiune: x.sectiune, titlu: x.titlu })) }
  if (!a || a.index === null || a.index === undefined) return info
  const x = rez[a.index]
  const bun = caseta === a.caseta && x && x.sectiune === 'conv' && x.titlu === a.titlu && x.rand &&
    rez.filter((y) => y.sectiune === 'conv' && y.titlu === a.titlu).length === 1
  return { rand: bun ? x.rand : null, info }
}"""
# conversatia afisata acum: titlul antetului (acelasi element ca extractorul) + id-urile randurilor din #main (doua conversatii nu au id-uri comune)
_JS_MAIN = r"""() => {
  const t = document.querySelector('#main header [data-testid="conversation-info-header-chat-title"]')
  return { titlu: t ? String(t.textContent || '') : null, ids: [...document.querySelectorAll('#main [data-id]')].map((e) => e.getAttribute('data-id')).slice(0, 500) }
}"""
FUS_ROMANIA = "Europe/Bucharest"


def zi_romania(moment):
    return J.ora_locala(moment).date()


def ordine_imbinata(instantanee):
    """Ordinea imbinata a cheilor tuturor instantaneelor (aceeasi imbinare ca in planifica)."""
    ordine = []
    for s in instantanee: ordine, _n, _c = imbina_chei(ordine, [cheie_rand(r) for r in s["randuri"]])
    return ordine


def _js_extractor():
    global _JS
    if _JS is None:
        with open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "wa_extrage_rand.js"), encoding="utf-8") as f:
            t = f.read()
        _JS = "\n".join(l for l in t.splitlines() if not l.lstrip().startswith("//")).strip()
    return _JS


def este_inceput_conversatie(randuri):
    """Inceputul conversatiei e CONFIRMAT doar daca primul rand randat e anuntul de criptare (rand de sistem; WhatsApp il pune la inceputul conversatiei)."""
    for r in randuri or []:
        if isinstance(r, dict) and (r.get("sistem") is True or not cheie_rand(r)):
            return bool(RE_CRIPTARE.search((r.get("brut") or "").strip()))
        return False
    return False


def chei_incarcate(instantanee):
    return {cheie_rand(r) for s in instantanee for r in s["randuri"] if isinstance(r, dict) and r.get("incarcat") is True and cheie_rand(r)}


def _text_rand(r):
    p = r.get("parti") if isinstance(r, dict) else None
    return "\n".join(x for x in p if isinstance(x, str)) if isinstance(p, list) else ""


def lungime_restransa(instantanee, k):
    """Lungimea maxima a textului aparitiilor RESTRANSE ale cheii k (cu „…” cu tot); 0 daca nu exista."""
    return max((len(_text_rand(r)) for s in instantanee for r in s["randuri"]
                if isinstance(r, dict) and cheie_rand(r) == k and r.get("incarcat") is True and r.get("restrans") is True), default=0)


def extins_in(s, k, prag):
    """In instantaneul s, cheia k apare incarcata, NErestransa si cu textul strict mai lung decat prag (textul restrans de dinainte)."""
    return any(isinstance(r, dict) and cheie_rand(r) == k and r.get("incarcat") is True and r.get("restrans") is not True and r.get("sistem") is not True
               and len(_text_rand(r)) > prag for r in s["randuri"])


def restranse_neextinse(instantanee):
    """Cheile cu o aparitie incarcata RESTRANSA si nicio aparitie extinsa (nerestransa SI cu textul mai lung decat cel restrans: extins_in), in ordinea
    imbinata (tinta pasului de extindere al cititorului; rezultatul final — prefixul, ora, cresterea textului — il decide planifica)."""
    restr = {cheie_rand(r) for s in instantanee for r in s["randuri"] if isinstance(r, dict) and r.get("incarcat") is True and r.get("restrans") is True and cheie_rand(r)}
    ext = {k for k in restr if any(extins_in(s, k, lungime_restransa(instantanee, k)) for s in instantanee)}
    return [k for k in ordine_imbinata(instantanee) if k in restr and k not in ext]


class CititorCdp:
    """Citeste conversatii din tab-ul web.whatsapp.com al unui Edge deschis cu CDP pe loopback (portul din WA_CDP_<CONT>). Nu scrie in caseta de mesaje,
    nu trimite, nu descarca, nu apasa Escape / Enter; singurele actiuni in pagina: incarcarea paginii (doar daca nu e incarcata, o data pe trecere),
    deschiderea conversatiei contactului prin caseta de CAUTARE din bara laterala (doar numarul, apoi golita; rezerva: navigarea dupa numar), deschiderea
    „Detalii contact” (tinut deschis pe toata citirea: numarul e in fiecare instantaneu) si inchiderea lui la final (termina) sau la inceputul urmatoarei
    deschideri, derularea panoului (la capat, inaintea citirii; apoi in sus si aducerea in ecran a scheletelor ramase, in aceeasi conversatie), apasarea
    „Afiseaza mai mult” pe mesajele restranse
    (_extinde, doar acel buton). Tine lacatul tab-ului (obligatoriu) pe toata trecerea."""

    MAX_PASI = 30
    ASTEPTARI_SUS = 3
    MAX_COMPLETARI = 12          # cate schelete ramase se aduc in ecran, pe rand, intr-o citire
    ASTEPTARI_INCARCARE = 4      # capturi (la 600 ms) asteptate pentru fiecare schelet adus in ecran
    MAX_EXTINDERI = 10           # cate mesaje restranse se extind, pe rand, intr-o citire (fiecare o singura data)
    INCERCARI_BUTON = 3          # dupa aducerea in ecran: de cate ori (la 600 ms) se cauta butonul (randul se randeaza cu intarziere)
    ASTEPTARI_EXTINDERE = 5      # capturi (la 600 ms) asteptate dupa apasare, pana cand mesajul nu mai e restrans
    PASI_CAUTARE = 12            # citiri ale rezultatelor cautarii (la 500 ms) pana la doua citiri identice consecutive
    PASI_SCHIMBARE = 30          # verificari (la 500 ms) ca, dupa clic, antetul e al contactului si randurile conversatiei anterioare au disparut
    PASI_GOLIRE = 6              # verificari (la 300 ms) ca, dupa golire, caseta de cautare e goala
    PASI_ACTIV = 4               # conversatia tinta era deja deschisa: cat se asteapta schimbarea randurilor inainte de a o accepta (panoul decide)
    PASI_CAPAT = 10              # derulari la capat (la 600 ms) pana la CITIRI_CAPAT citiri consecutive „la capat, aceeasi inaltime”
    CITIRI_CAPAT = 3
    MIN_CAPAT_S = 5.0            # verificarea capatului de dupa citire: la cel putin atatea secunde de la aducerea la capat de la deschidere
    URL_APLICATIE = "https://web.whatsapp.com/"
    SEL_TITLU = '#main header [data-testid="conversation-info-header-chat-title"]'
    # caseta de cautare: DOAR in bara laterala (#side); caseta de scris mesaje e in #main (footer) si nu poate fi atinsa de acest selector
    SEL_CAUTARE = '#side [contenteditable="true"][role="textbox"], #side input[type="text"]'

    def __init__(self, port, cont, dosar_lacat, unealta="wa_colector"):
        # unealta = numele scris in lacatul tab-ului (arhiva grupurilor: „wa_arhiva”; lansatorul elibereaza dupa o cadere DOAR lacatul uneltei pornite de el)
        if not str(port).isdigit(): raise ValueError("portul CDP trebuie sa fie numeric")
        self.port = str(port); self._p = None; self.page = None; self._titlu = None; self._numar = None; self._eticheta = None
        self._prima = None; self.numar_verificat = False; self._panou = False; self._zi0 = None
        self._grup = False; self.grup_verificat = False; self._jid = None          # conversatia curenta e un GRUP (20270216a)
        self.ceas = lambda: datetime.datetime.now(J.UTC)
        self.completari = {"aduse": 0, "incarcate": 0}
        self.extinderi = self._extinderi_zero()
        # pe trecere: pagina verificata / incarcata o singura data; cum s-au deschis conversatiile (cautare / rezerva = navigarea dupa numar)
        # _pregatit: None = neverificata in trecerea asta, True = incarcata, False = incarcarea a esuat (refuz pana la trecerea urmatoare)
        self._pregatit = None; self.mod_deschidere = None; self._cautare_scrisa = False
        self._t_capat = None; self.capat_final = None             # momentul aducerii la capat (deschidere) + rezultatul verificarii de dupa citire
        self.deschideri = {"cautare": 0, "rezerva": 0, "incarcari": 0}
        self._lacat = J.LacatTab(dosar_lacat, cont, unealta)

    @staticmethod
    def _extinderi_zero():
        # incercate = mesaje restranse tintite; negasite = randul nu a putut fi adus in ecran; refuzate = butonul negasit / nesigur (nimic apasat);
        # apasate = butonul apasat; extinse = mesajul aparut nerestrans intr-o captura de dupa apasare (rezultatul final: planifica, extinse_ok / extinse_esuat)
        return {"incercate": 0, "negasite": 0, "refuzate": 0, "apasate": 0, "extinse": 0}

    def __enter__(self):
        self._lacat.ia()
        try:
            from playwright.sync_api import sync_playwright
            self._p = sync_playwright().start()
            try: browser = self._p.chromium.connect_over_cdp("http://127.0.0.1:" + self.port)
            except Exception as e: raise RuntimeError("ABORT_BROWSER_NOT_RUNNING") from e
            pages = [pg for pg in browser.contexts[0].pages if "web.whatsapp.com" in pg.url]
            if len(pages) != 1: raise RuntimeError(f"ABORT_TABURI_WHATSAPP ({len(pages)})")
            self.page = pages[0]
            self._pregatit = None; self.mod_deschidere = None; self._cautare_scrisa = False; self.deschideri = {"cautare": 0, "rezerva": 0, "incarcari": 0}
            return self
        except Exception:
            self.__exit__(); raise

    def __exit__(self, *a):
        try:
            if self._p: self._p.stop()
        finally:
            self._p = None; self._lacat.elibereaza()

    def _captura(self):
        """Titlul + numerele din „Detalii contact” + randurile (cu marcajele dintre ele), ATOMIC (un singur apel sincron in pagina). Fusul IANA al browserului
        (cu care WhatsApp scrie orele si etichetele de zi) trebuie sa fie Europe/Bucharest — conventia cu care colectorul interpreteaza toate orele, inclusiv
        regulile ei de ora de vara (jak r1 P1-2); altfel ABORT_FUS_BROWSER (citirea anulata, nimic scris). zi = ziua citirii, pusa DOAR daca data browserului
        (zi_browser) = ziua Romaniei inainte si dupa captura = ziua de la deschidere (pagina incarcata in aceeasi zi): altfel None si separatoarele relative
        („Azi” / „Ieri” / ziua saptamanii) nu se rezolva."""
        inainte = zi_romania(self.ceas())
        r = self.page.evaluate(_js_extractor())
        dupa = zi_romania(self.ceas())
        if not (isinstance(r, dict) and isinstance(r.get("randuri"), list)): raise RuntimeError("EXTRACTOR_RASPUNS_INVALID")
        if r.get("fus") != FUS_ROMANIA: raise RuntimeError("ABORT_FUS_BROWSER")
        c = _instantaneu_norm(r)
        zb = r.get("zi_browser")
        c["zi"] = zb if (self._zi0 is not None and inainte == dupa == self._zi0 and isinstance(zb, str) and zb == self._zi0.isoformat()) else None
        return c

    def deschide(self, cont, numar, eticheta=None):
        """Deschide conversatia numarului FARA reincarcarea paginii (prima deschidere a trecerii verifica / incarca pagina o data): stare curata („Detalii
        contact” ramas deschis se inchide strict, caseta de cautare golita), cautarea numarului in bara laterala si clic pe rezultatul unic din „Conversatii”
        (_deschide_prin_cautare; ABORT_CAUTARE la zero / mai multe rezultate, ABORT_WRONG_CHAT daca dupa clic conversatia nu devine a contactului), caseta golita
        dupa deschidere. Interfata cautarii lipsa / nerecunoscuta = rezerva: navigarea dupa numar, O SINGURA DATA, fara reluarea cautarii (mod_deschidere,
        deschideri["rezerva"]). Apoi, NESCHIMBAT: verifica titlul (eticheta / numarul), deschide „Detalii contact” si il LASA DESCHIS pe toata citirea:
        fiecare instantaneu poarta numarul, nu doar numele (termina() il inchide)."""
        page = self.page
        self._grup = False; self.grup_verificat = False; self._jid = None
        if J.norm_numar(numar) is None: raise RuntimeError("ABORT_NUMAR_INVALID")
        self._titlu = None; self._numar = J.norm_numar(numar); self._eticheta = eticheta; self._prima = None; self.numar_verificat = False; self._panou = False
        self._zi0 = zi_romania(self.ceas())        # ziua deschiderii conversatiei (separatoarele randate de acum incolo)
        self.completari = {"aduse": 0, "incarcate": 0}; self.extinderi = self._extinderi_zero()
        self.mod_deschidere = None; self._t_capat = None; self.capat_final = None
        self._pregateste()
        # stare curata: „Detalii contact” ramas deschis (conversatia anterioara / un om) se inchide strict (exact butonul din panou), altfel refuz
        self._inchide_panou()
        motiv = self._deschide_prin_cautare(numar, eticheta)
        if motiv is None:
            self.mod_deschidere = "cautare"; self.deschideri["cautare"] += 1
        else:
            # rezerva: navigarea dupa numar (ca inainte de 09.12.2026), o singura data pentru aceasta conversatie; cautarea nu se reia
            self.mod_deschidere = "rezerva: " + motiv; self.deschideri["rezerva"] += 1
            page.goto(f"https://web.whatsapp.com/send?phone={self._numar}", wait_until="domcontentloaded", timeout=120000)
            try: page.locator(self.SEL_TITLU).first.wait_for(timeout=120000)
            except Exception as e: raise RuntimeError("ABORT_CONVERSATIA_NU_S_A_DESCHIS") from e
        page.wait_for_timeout(1500)
        titlu = self._captura().get("titlu")
        if not antet_confirma(titlu, numar, eticheta): raise RuntimeError("ABORT_WRONG_CHAT")
        # „Detalii contact” MEREU (si pentru titlurile numerice): numarul se dovedeste doar din panou
        btn = page.locator('#main header [data-testid="conversation-info-header-button"]')
        if btn.count() != 1: raise RuntimeError("ABORT_DETALII_INDISPONIBILE")
        btn.first.click(timeout=15000); self._panou = True
        try: page.locator('[data-testid="chat-info-drawer"]').first.wait_for(timeout=15000)
        except Exception as e: raise RuntimeError("ABORT_DETALII_INDISPONIBILE") from e
        page.wait_for_timeout(800)
        # citirea porneste MEREU de la mesajele recente (si cand conversatia era deja deschisa, derulata in istoric; jak r2 P1)
        self._la_capat()
        # captura cu panoul deschis = PRIMUL instantaneu al citirii (titlu + numar + randuri, verificate iar in planifica)
        c = self._captura()
        self._titlu = titlu; self._prima = c; self.numar_verificat = instantaneu_confirmat(c, titlu, self._numar)
        return titlu

    def deschide_grup(self, cont, eticheta, jid):
        """Deschide conversatia unui GRUP (20270216a) FARA reincarcarea paginii, cu aceleasi reguli ca deschide(), doar ca identitatea e: (1) stocarea locala
        a WhatsApp Web (aceeasi citire readonly ca wa_lista_propunere): titlul EXACT apare la o SINGURA conversatie si ea e grupul cu id-ul cerut (altfel
        ABORT_GRUP_IDENTITATE — doua conversatii cu acelasi nume nu se pot deosebi in DOM), (2) cautarea dupa titlu in bara laterala si rezultatul UNIC din
        „Conversatii” cu titlul exact (fara rezerva prin navigare: un grup nu are numar), (3) antetul = titlul exact, (4) „Info grup” deschis si tinut deschis:
        fiecare instantaneu arata titlul si marcajul de grup (grup_din_panou). grup_verificat = prima captura confirmata. Titlul = eticheta comparata pe
        titlu_comparabil (24.12.2026: lista cu doua spatii, title / antet cu NBSP) la TOATE comparatiile de mai sus; in caseta se scrie eticheta (fara marcaje)."""
        page = self.page
        if not (isinstance(eticheta, str) and titlu_comparabil(eticheta)) or not (isinstance(jid, str) and RE_GRUP_JID.match(jid)):
            raise RuntimeError("ABORT_GRUP_INVALID (titlul sau id-ul grupului lipsesc / au alta forma)")
        self._grup = True; self.grup_verificat = False; self._jid = jid; self.numar_verificat = False
        self._titlu = None; self._numar = None; self._eticheta = eticheta; self._prima = None; self._panou = False
        self._zi0 = zi_romania(self.ceas())
        self.completari = {"aduse": 0, "incarcate": 0}; self.extinderi = self._extinderi_zero()
        self.mod_deschidere = None; self._t_capat = None; self.capat_final = None
        self._pregateste()
        self._inchide_panou()
        ok, motiv = grup_unic_in_stocare(page.evaluate(_JS_STOCARE_GRUP), eticheta, jid)
        if not ok: raise RuntimeError(f"ABORT_GRUP_IDENTITATE ({motiv})")
        motiv = self._deschide_prin_cautare(None, eticheta, q=fara_marcaje(eticheta))
        if motiv is not None:
            self.mod_deschidere = "rezerva: " + motiv
            raise RuntimeError(f"ABORT_CAUTARE_GRUP ({motiv}; un grup nu se deschide prin navigare)")
        self.mod_deschidere = "cautare"; self.deschideri["cautare"] += 1
        page.wait_for_timeout(1500)
        titlu = self._captura().get("titlu")
        if not antet_confirma(titlu, None, eticheta, grup=True): raise RuntimeError("ABORT_WRONG_CHAT")
        btn = page.locator('#main header [data-testid="conversation-info-header-button"]')
        if btn.count() != 1: raise RuntimeError("ABORT_DETALII_INDISPONIBILE")
        btn.first.click(timeout=15000); self._panou = True
        try: page.locator(self.SEL_PANOU).first.wait_for(timeout=15000)
        except Exception as e: raise RuntimeError("ABORT_DETALII_INDISPONIBILE") from e
        page.wait_for_timeout(800)
        self._la_capat()
        c = self._captura()
        self._titlu = titlu; self._prima = c; self.grup_verificat = instantaneu_confirmat(c, titlu, None, grup=True)
        return titlu

    SEL_PANOU = '[data-testid="chat-info-drawer"], [data-testid="group-info-drawer"]'
    # butonul de inchidere DOAR din containerul panoului din dreapta care contine „Detalii contact” / „Info grup” (niciun buton global; jak r2 P2)
    SEL_INCHIDE = ('[data-testid="drawer-right"]:has([data-testid="chat-info-drawer"]) [aria-label="Închide"], '
                   '[data-testid="drawer-right"]:has([data-testid="chat-info-drawer"]) [aria-label="Close"], '
                   '[data-testid="drawer-right"]:has([data-testid="group-info-drawer"]) [aria-label="Închide"], '
                   '[data-testid="drawer-right"]:has([data-testid="group-info-drawer"]) [aria-label="Close"]')

    def termina(self):
        """Inchide „Detalii contact” daca l-a deschis: panou absent = nimic de apasat; altfel exact un buton „Inchide” / „Close” vizibil IN containerul
        panoului (altfel RuntimeError, nimic apasat), apoi verifica disparitia panoului. Daca numarul cautat a ramas scris in caseta de cautare (o golire
        anterioara a esuat; jak r1 P2-6), mai incearca o data golirea; tot nescrisa = RuntimeError ABORT_CAUTARE_NEGOLITA (raportata, tab-ul ramane filtrat)."""
        if getattr(self, "_panou", False):
            self._panou = False
            self._inchide_panou()
        if getattr(self, "_cautare_scrisa", False):
            if not self._goleste_cautarea(): raise RuntimeError("ABORT_CAUTARE_NEGOLITA (caseta de cautare a ramas completata la final)")

    def _inchide_panou(self):
        """„Detalii contact” prezent -> exact un buton „Inchide” / „Close” vizibil IN containerul panoului (altfel RuntimeError, nimic apasat), apoi disparitia
        verificata; absent = nimic de apasat. Folosit la final (termina) si la inceputul fiecarei deschideri (panoul ramas de la conversatia anterioara)."""
        page = self.page
        if page.locator(self.SEL_PANOU).count() == 0: return
        inchise = [b for b in page.locator(self.SEL_INCHIDE).all() if b.is_visible()]
        if len(inchise) != 1: raise RuntimeError(f"ABORT_DETALII_NEINCHISE ({len(inchise)} butoane de inchidere in panou)")
        inchise[0].click(timeout=5000)
        try: page.locator(self.SEL_PANOU).first.wait_for(state="detached", timeout=10000)
        except Exception as e: raise RuntimeError("ABORT_DETALII_NEINCHISE (panoul nu a disparut)") from e

    def _la_capat(self):
        """Aduce conversatia la mesajele recente: deruleaza panoul la capat (_JS_LA_CAPAT) pana la doua citiri CONSECUTIVE la capat cu aceeasi inaltime
        (WhatsApp incarca mesajele mai noi cand panoul ajunge jos: inaltimea creste, se mai deruleaza). Niciun panou derulabil = totul e in ecran. Altfel,
        dupa PASI_CAPAT, ABORT_CAPAT_NECONFIRMAT (nimic citit, nimic scris)."""
        prec, la_fel = None, 0
        for _ in range(self.PASI_CAPAT):
            d = self.page.evaluate(_JS_LA_CAPAT)
            if isinstance(d, dict) and d.get("derulabil") is False: self._t_capat = time.monotonic(); return
            if isinstance(d, dict) and d.get("derulabil") is True and all(isinstance(d.get(k), (int, float)) and not isinstance(d.get(k), bool) for k in ("sus", "vizibil", "inaltime")):
                jos = d["sus"] + d["vizibil"] >= d["inaltime"] - 4
                la_fel = la_fel + 1 if (jos and prec == d["inaltime"]) else (1 if jos else 0)
                if la_fel >= self.CITIRI_CAPAT: self._t_capat = time.monotonic(); return
                prec = d["inaltime"] if jos else None
            else:
                prec, la_fel = None, 0
            self.page.wait_for_timeout(600)
        raise RuntimeError("ABORT_CAPAT_NECONFIRMAT (conversatia nu a putut fi adusa la mesajele recente)")

    def _pregateste(self):
        """O data pe trecere (prima deschidere): aplicatia trebuie sa fie incarcata si logata (#side + #pane-side). Daca e, nimic; altfel O SINGURA incarcare
        a paginii (deschideri["incarcari"]) si asteptarea listei conversatiilor; tot nu = ABORT_WHATSAPP_NEINCARCAT (de exemplu ecranul de conectare). Esecul
        se tine minte pe toata trecerea (jak r1 P2-4): conversatiile urmatoare refuza imediat, fara alta incarcare."""
        if self._pregatit is True: return
        if self._pregatit is False: raise RuntimeError("ABORT_WHATSAPP_NEINCARCAT (incarcarea a esuat deja in aceasta trecere)")
        if self.page.evaluate(_JS_APLICATIE) is not True:
            self.deschideri["incarcari"] += 1
            self._pregatit = False
            self.page.goto(self.URL_APLICATIE, wait_until="domcontentloaded", timeout=120000)
            try: self.page.locator("#pane-side").first.wait_for(timeout=120000)
            except Exception as e: raise RuntimeError("ABORT_WHATSAPP_NEINCARCAT") from e
        self._pregatit = True

    def _goleste_cautarea(self):
        """Goleste caseta de cautare (DOAR ea: exact un camp in #side) si verifica, recitind, ca e goala. True = goala (si nu mai e „scrisa” de colector)."""
        loc = self.page.locator(self.SEL_CAUTARE)
        if loc.count() != 1: return False
        loc.first.fill("", timeout=5000)
        for _ in range(self.PASI_GOLIRE):
            r = self.page.evaluate(_JS_CAUTARE, {"index": None})
            if isinstance(r, dict) and r.get("caseta") == "": self._cautare_scrisa = False; return True
            self.page.wait_for_timeout(300)
        return False

    def _deschide_prin_cautare(self, numar, eticheta, q=None):
        """None = conversatia deschisa prin cautare (caseta golita dupa). Un motiv (text) = interfata cautarii lipsa / nerecunoscuta: rezerva (navigarea).
        RuntimeError: ABORT_CAUTARE (zero / mai multe rezultate potrivite in „Conversatii”, rezultatul schimbat inainte de clic), ABORT_WRONG_CHAT (dupa clic
        antetul nu devine al contactului / randurile conversatiei anterioare raman), ABORT_CAUTARE_NEGOLITA (caseta nu se goleste dupa deschidere). Dupa
        scrierea in caseta, ea se goleste la ORICE iesire; golirea esuata = ABORT_CAUTARE_NEGOLITA (si dupa un abandon, cu motivul lui; jak r1 P2-6), mai putin
        pe calea de rezerva (navigarea reincarca pagina si goleste cautarea). Rezultate RECUNOSCUTE dar niciodata stabile = ABORT_CAUTARE, nu rezerva (jak r1 P2-5)."""
        page = self.page
        # q = ce se scrie in caseta: cifrele numarului (persoane) sau titlul exact al grupului (deschide_grup; numar None = doar eticheta exacta confirma)
        q = text_cautare(numar) if q is None else q
        if not q: raise RuntimeError("ABORT_CAUTARE (nimic de cautat)")
        r = page.evaluate(_JS_CAUTARE, {"index": None})
        if not (isinstance(r, dict) and isinstance(r.get("caseta"), str)) or page.locator(self.SEL_CAUTARE).count() != 1: return "CAUTARE_LIPSA"
        if r["caseta"] != "" and not self._goleste_cautarea(): return "CAUTARE_NEGOLITA_LA_INCEPUT"
        rezerva, eroare = None, None
        try:
            self._cautare_scrisa = True
            page.locator(self.SEL_CAUTARE).first.fill(q, timeout=5000)
            page.wait_for_timeout(800)
            prec, stabil, recunoscut = None, None, False
            for _ in range(self.PASI_CAUTARE):
                r = page.evaluate(_JS_CAUTARE, {"index": None})
                if rezultate_citite(r, q):
                    recunoscut = True
                    if r == prec: stabil = r; break
                    prec = r
                else:
                    prec = None
                page.wait_for_timeout(500)
            if stabil is None:
                if recunoscut: raise RuntimeError("ABORT_CAUTARE (rezultatele nu s-au stabilizat)")
                rezerva = "CAUTARE_NERECUNOSCUTA"
                return rezerva
            # grup (self._grup, pus de deschide / deschide_grup inainte de cautare): titlurile comparate pe titlu_comparabil, unicitatea la fel (24.12.2026)
            grup = self._grup is True
            i, motiv = alege_rezultat(stabil["rezultate"], numar, eticheta, grup)
            if i is None: raise RuntimeError(f"ABORT_CAUTARE ({motiv})")
            m = page.evaluate(_JS_MAIN)
            inainte = {x for x in (m.get("ids") if isinstance(m, dict) and isinstance(m.get("ids"), list) else []) if isinstance(x, str)}
            activ = isinstance(m, dict) and isinstance(m.get("titlu"), str) and antet_confirma(m["titlu"], numar, eticheta, grup)
            # randul de apasat si lista recitita vin din ACELASI apel JS; lista trebuie sa fie identica cu cea stabila pe care s-a decis (aceeasi regula
            # alege_rezultat, nu una mai slaba in JS; jak r1 P2-3), altfel nimic apasat. In JS titlul randului se compara EXACT cu atributul title citit
            # (aceeasi sursa) si unicitatea pe forma bruta; unicitatea pe titlul comparabil (grup) o impune aici alege_rezultat pe lista recitita.
            h = page.evaluate_handle(_JS_CAUTARE, {"index": i, "titlu": stabil["rezultate"][i]["titlu"], "caseta": q})
            hr = hi = None
            try:
                hr, hi = h.get_property("rand"), h.get_property("info")
                info, el = hi.json_value(), hr.as_element()
                if el is None or info != stabil or alege_rezultat(info.get("rezultate"), numar, eticheta, grup) != (i, None):
                    raise RuntimeError("ABORT_CAUTARE (rezultatul s-a schimbat inainte de clic)")
                el.click(timeout=15000)
            finally:
                for x in (hr, hi, h):
                    if x is not None: x.dispose()
            self._asteapta_conversatia(numar, eticheta, inainte, activ, grup)
        except Exception as e:
            eroare = e; raise
        finally:
            try: golita = self._goleste_cautarea()
            except Exception: golita = False
            if rezerva is None:
                if not golita:
                    raise RuntimeError("ABORT_CAUTARE_NEGOLITA (caseta de cautare nu s-a golit" + (f"; dupa: {str(eroare)[:120]})" if eroare else ")")) from eroare
        return None

    def _asteapta_conversatia(self, numar, eticheta, inainte, activ=False, grup=False):
        """Dupa clic: antetul confirma contactul (antet_confirma) SI niciun rand al conversatiei de dinainte nu mai e in #main (cu randuri incarcate, daca
        inainte era o conversatie cu randuri: doua contacte cu acelasi nume salvat au acelasi titlu). activ = inainte de clic antetul confirma deja contactul
        (conversatia tinta poate fi chiar cea deschisa: randurile nu se schimba; jak r1 P1-1): se asteapta schimbarea randurilor cel mult PASI_ACTIV, apoi
        se accepta — identitatea o decide, ca la orice deschidere, numarul din „Detalii contact” (alt contact omonim = numar_verificat False, nimic citit).
        Altfel, dupa PASI_SCHIMBARE, ABORT_WRONG_CHAT. grup = titlul comparat pe titlu_comparabil (antet_confirma)."""
        for pas in range(self.PASI_SCHIMBARE):
            s = self.page.evaluate(_JS_MAIN)
            if isinstance(s, dict) and isinstance(s.get("titlu"), str) and antet_confirma(s["titlu"], numar, eticheta, grup):
                ids = {x for x in (s.get("ids") if isinstance(s.get("ids"), list) else []) if isinstance(x, str)}
                if not inainte or (ids and not ids & inainte): return
                if activ and pas + 1 >= self.PASI_ACTIV: return
            self.page.wait_for_timeout(500)
        raise RuntimeError("ABORT_WRONG_CHAT (dupa cautare conversatia afisata nu e a contactului)")

    def _instantaneu(self):
        c = self._captura()
        # persoana: antetul EXACT cel confirmat; grup: pe titlu_comparabil, in instantaneu_confirmat (forma spatiilor din antet se poate schimba intre
        # capturi, ex. „A  B” -> „A”+NBSP+NBSP+„B”; jak #1503 r2 P2), alt titlu = refuz
        if (not self._grup and c.get("titlu") != self._titlu) or not instantaneu_confirmat(c, self._titlu, self._numar, self._grup): raise RuntimeError("ABORT_CONVERSATIA_SCHIMBATA")
        return c

    def _arg_rand(self, k):
        """Argumentul _JS_ADUCE / _JS_EXTINDE: id-ul randului + identitatea verificata in acelasi apel (titlul + numarul, sau titlul + „Info grup”)."""
        a = {"id": k, "titlu": self._titlu, "cifre": self._numar}
        if self._grup: a["grup"] = True                  # persoanele: argumentul identic cu cel de dinainte de 20270216a
        return a

    def _deruleaza(self):
        """None = niciun panou derulabil; True = pozitia s-a schimbat; False = panoul era deja sus."""
        d = self.page.evaluate(_JS_DERULARE)
        if not (isinstance(d, dict) and all(isinstance(d.get(k), (int, float)) and not isinstance(d.get(k), bool) for k in ("inainte", "dupa"))): return None
        return d["dupa"] != d["inainte"]

    def mesaje(self, n):
        """Instantaneele derularii (fiecare cu titlul verificat atomic). Oprire: >= n chei INCARCATE, inceputul conversatiei CONFIRMAT, sau limita / lipsa
        progresului (incomplet, cu motiv). Progresul = pozitia panoului SAU chei noi: in DOM-ul virtualizat derularea doar randeaza scheletele existente
        (fara chei noi); sus de tot, mesajele mai vechi vin cu intarziere -> se mai asteapta de ASTEPTARI_SUS ori. La final (citire continua), pasul de
        completare aduce in ecran scheletele ramase nerezolvate (_completeaza), apoi pasul de extindere apasa „Afiseaza mai mult” pe mesajele restranse
        (_extinde), apoi verificarea capatului recent (_capat_final). {instantanee: [{titlu, randuri, zi}], incomplet, motiv, extinderi}."""
        if self._titlu is None: raise RuntimeError("ABORT_CONVERSATIA_NEDESCHISA")
        self.extinderi = self._extinderi_zero()
        inst = []
        rez = self._deruleaza_tot(n, inst)
        if rez["motiv"] != "DERULARE_DISCONTINUA":
            self._completeaza(inst)
            self._extinde(inst)
            self._capat_final(inst, rez)
        rez["extinderi"] = dict(self.extinderi)
        return rez

    def _capat_final(self, inst, rez):
        """Verificarea capatului recent DUPA citire (jak r3 P1: stabilitatea inaltimii la deschidere nu dovedeste ca mesajele mai noi s-au incarcat; DOM-ul
        nu are un marcaj sigur al „ultimului mesaj”). La cel putin MIN_CAPAT_S de la aducerea la capat de la deschidere, panoul e adus iar la capat
        (_la_capat) si se face o captura VERIFICATA (identitatea, ca orice instantaneu). Chei incarcate noi in ea = adaugata citirii: legata de ce s-a citit
        (cheie comuna) -> mesajele mai noi sunt citite; fara cheie comuna -> citirea e INCOMPLETA (CAPAT_MUTAT: reperul nu se muta, lipsa e semnalata).
        Fara chei noi = capatul vazut la deschidere era cel recent si pe toata durata citirii. Ce s-ar incarca dupa aceasta verificare ramane dupa reper si
        e citit la trecerea urmatoare (fereastra suprapusa)."""
        ramas = self.MIN_CAPAT_S - (time.monotonic() - (self._t_capat if self._t_capat is not None else time.monotonic()))
        if ramas > 0: self.page.wait_for_timeout(int(ramas * 1000))
        self._la_capat()
        s = self._instantaneu()
        # chei NOI = orice cheie din captura (incarcata SAU schelet) absenta din ordinea citita (jak r4 P1: un schelet nou e dovada unui mesaj necitit;
        # adaugata, captura il face numarat in planifica ca nerezolvat -> lipsa semnalata, reperul pastrat); plus cheile vazute doar ca schelete pana acum
        # si incarcate abia aici (se adauga si ele: continutul lor e citit)
        cunoscute = set(ordine_imbinata(inst))
        noi = {k for k in (cheie_rand(r) for r in s["randuri"] if isinstance(r, dict)) if k and k not in cunoscute} | (chei_incarcate([s]) - chei_incarcate(inst))
        self.capat_final = {"chei_noi": len(noi)}
        if not noi: return
        inst.append(s)
        if not any(cheie_rand(r) in cunoscute for r in s["randuri"] if isinstance(r, dict)):
            rez["incomplet"] = True; rez["motiv"] = "CAPAT_MUTAT"

    def _extinde(self, inst):
        """Mesajele restranse („Afiseaza mai mult”) fara nicio aparitie extinsa: fiecare (cel mult MAX_EXTINDERI, o singura data) e adus in ecran (_JS_ADUCE,
        identitatea verificata), apoi butonul LUI e apasat prin _JS_EXTINDE (identitatea + forma butonului verificate in acelasi apel; altfel nimic apasat),
        apoi se captureaza (cel mult ASTEPTARI_EXTINDERE capturi verificate, adaugate citirii) pana cand mesajul apare nerestrans. Dupa fiecare apasare
        adresa paginii si dialogurile / meniurile deschise trebuie sa fie aceleasi ca inainte: altfel ABORT_EXTINDERE_EFECT (citirea anulata, nimic scris;
        colectorul nu apasa Escape). Ce ramane restrans e numarat in planifica (extinse_esuat = lipsa semnalata), nu ghicit."""
        incercate = set()
        for _ in range(self.MAX_EXTINDERI):
            tinte = [k for k in restranse_neextinse(inst) if k not in incercate and RE_ID_MESAJ.match(k)]
            if not tinte: return
            k = tinte[0]; incercate.add(k); self.extinderi["incercate"] += 1
            arg = self._arg_rand(k)
            if self.page.evaluate(_JS_ADUCE, arg) is not True: self.extinderi["negasite"] += 1; continue
            r = None
            for _i in range(self.INCERCARI_BUTON):
                self.page.wait_for_timeout(600)
                r = self.page.evaluate(_JS_EXTINDE, arg)
                if not (isinstance(r, dict) and r.get("apasat") is not True and r.get("motiv") == "FARA_BUTON"): break
            if not (isinstance(r, dict) and r.get("apasat") is True and isinstance(r.get("efecte"), dict)): self.extinderi["refuzate"] += 1; continue
            self.extinderi["apasate"] += 1
            prag = lungime_restransa(inst, k)          # textul restrans vazut inainte de apasare (cu „…” cu tot)
            for _a in range(self.ASTEPTARI_EXTINDERE):
                self.page.wait_for_timeout(600)
                s = self._instantaneu(); inst.append(s)
                # dovada extinderii = butonul disparut SI textul mai lung (jak r3-r1 P1-1: butonul poate disparea inaintea textului) — altfel se mai asteapta
                if extins_in(s, k, prag): self.extinderi["extinse"] += 1; break
            if self.page.evaluate(_JS_EFECTE) != r["efecte"]: raise RuntimeError("ABORT_EXTINDERE_EFECT")

    def _completeaza(self, inst):
        """Scheletele ramase NEINCARCATE dupa prima cheie incarcata (chei_nerezolvate pe ordinea imbinata) se aduc in ecran pe rand (scrollIntoView pe randul
        cu exact acel data-id; doar derulare, in conversatia deja deschisa), cel mult MAX_COMPLETARI, fiecare cu cel mult ASTEPTARI_INCARCARE capturi verificate
        (identitatea, ca orice instantaneu) adaugate citirii. Ce ramane neincarcat e numarat in planifica (nerezolvate = lipsa semnalata), nu ghicit."""
        incercate = set()
        for _ in range(self.MAX_COMPLETARI):
            _prima, lipsa = chei_nerezolvate(ordine_imbinata(inst), chei_incarcate(inst))
            lipsa = [k for k in lipsa if k not in incercate and RE_ID_MESAJ.match(k)]
            if not lipsa: return
            k = lipsa[0]; incercate.add(k)
            if self.page.evaluate(_JS_ADUCE, self._arg_rand(k)) is not True: continue
            self.completari["aduse"] += 1
            for _a in range(self.ASTEPTARI_INCARCARE):
                self.page.wait_for_timeout(600)
                s = self._instantaneu(); inst.append(s)
                if k in chei_incarcate([s]): self.completari["incarcate"] += 1; break

    def _deruleaza_tot(self, n, inst):
        page = self.page
        prima, self._prima = self._prima, None
        inst += ([prima] if prima is not None else []) + [self._instantaneu()]
        ordine = []
        for s in inst:
            ordine, _, continuu = imbina_chei(ordine, [cheie_rand(r) for r in s["randuri"]])
            if not continuu: return {"instantanee": inst, "incomplet": True, "motiv": "DERULARE_DISCONTINUA"}

        def gata():
            return len(chei_incarcate(inst)) >= n or este_inceput_conversatie(inst[-1]["randuri"])

        def adauga():
            nonlocal ordine
            s = self._instantaneu(); inst.append(s)
            ordine, noi, continuu = imbina_chei(ordine, [cheie_rand(r) for r in s["randuri"]])
            return noi, continuu
        ok = lambda: {"instantanee": inst, "incomplet": False, "motiv": None}
        incomplet = lambda motiv: {"instantanee": inst, "incomplet": True, "motiv": motiv}
        for _pas in range(self.MAX_PASI):
            if gata(): return ok()
            mutat = self._deruleaza()
            if mutat is None: return incomplet("DERULARE_IMPOSIBILA")
            page.wait_for_timeout(1200)
            noi, continuu = adauga()
            if not continuu: return incomplet("DERULARE_DISCONTINUA")
            if mutat or noi: continue
            for _ in range(self.ASTEPTARI_SUS):
                if gata(): break
                page.wait_for_timeout(1500)
                noi, continuu = adauga()
                if not continuu: return incomplet("DERULARE_DISCONTINUA")
                if noi: break
            if gata(): return ok()
            if not noi: return incomplet("INCEPUT_NECONFIRMAT")
        return ok() if gata() else incomplet("LIMITA_DERULARE")


def cititori_din_mediu():
    """{cont: CititorCdp}; fara WA_LACAT_TAB_DIR = RuntimeError (exclusivitatea tab-ului e obligatorie)."""
    dosar = os.environ.get("WA_LACAT_TAB_DIR", "").strip()
    out = {}
    for cont, var in (("owner", "WA_CDP_OWNER"), ("asistent", "WA_CDP_ASISTENT")):
        port = os.environ.get(var, "").strip()
        if port:
            if not dosar: raise RuntimeError("LACAT_NECONFIGURAT: WA_LACAT_TAB_DIR lipseste (exclusivitatea tab-ului e obligatorie)")
            out[cont] = CititorCdp(port, cont, dosar)
    return out


def main(argv=None):
    ap = argparse.ArgumentParser(prog="wa_colector", description="Colectorul WhatsApp (20270209a)")
    g = ap.add_mutually_exclusive_group(required=True); g.add_argument("--o-data", action="store_true"); g.add_argument("--interval", type=int)
    ap.add_argument("--n", type=int, default=40); ap.add_argument("--doar-cont", choices=J.CONTURI)
    a = ap.parse_args(argv)
    n = max(5, min(a.n, 200))
    try: baza = J.Baza()
    except J.EroareBaza as e: print(json.dumps({"ok": False, "cod": "BD", "mesaj": str(e)})); return 3
    try: cititori = cititori_din_mediu(); intervale = citeste_intervale()
    except RuntimeError as e: print(json.dumps({"ok": False, "cod": "CONFIGURARE", "mesaj": str(e)})); return 2
    if not cititori: print(json.dumps({"ok": False, "cod": "FARA_CITITOR", "mesaj": "WA_CDP_OWNER / WA_CDP_ASISTENT lipsesc"})); return 2
    manual = os.environ.get("WA_MANUAL_FISIER", "").strip()
    pauza = (lambda: manual_activ(manual, time.time())[0]) if manual else None
    while True:
        inceput = datetime.datetime.now(J.UTC)
        deschise = {}
        try:
            for cont, c in cititori.items():
                try: deschise[cont] = c.__enter__()
                except Exception as e: print(json.dumps({"cont": cont, "ok": False, "eroare": f"BROWSER: {type(e).__name__}: {str(e)[:120]}"}))
            t = o_trecere(baza, deschise, n=n, doar_cont=a.doar_cont, pauza=pauza, intervale=intervale)
            rez = t["rezultate"]; cod = cod_iesire(t)
            print(json.dumps({"trecere": J.iso(inceput), "lista_ok": t["lista_ok"], "conversatii": len(rez), "ok": sum(1 for r in rez if r.get("ok")),
                              "grupuri": sum(1 for r in rez if r.get("grup") is True), "sarite_interval": t.get("sarite", 0),
                              "complete": sum(1 for r in rez if r.get("complet")), "goluri": sum(1 for r in rez if r.get("gol")),
                              "goluri_nesemnalate": sum(1 for r in rez if r.get("gol_nesemnalat")), "amanate": sum(1 for r in rez if r.get("amanat")),
                              "deschise_prin_cautare": sum(1 for r in rez if r.get("deschis_prin_cautare") is True),
                              "deschideri_rezerva": sum(1 for r in rez if r.get("deschidere_rezerva") is True),
                              "incarcari_pagina": sum(c.deschideri.get("incarcari", 0) for c in deschise.values()), "cod": cod}))
        finally:
            for c in deschise.values():
                try: c.__exit__(None, None, None)
                except Exception: pass
        if a.o_data: return cod
        time.sleep(max(30, a.interval))


if __name__ == "__main__":
    sys.exit(main())
