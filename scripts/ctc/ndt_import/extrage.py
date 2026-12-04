# Extractorul fără AI al buletinelor NDT existente „din dosar” (CTC S2, varianta A, decizia lui Răzvan 29.11.2026).
#
# Intrare: directoarele citirii locale (coada ocr_local: plan.json + page*/p*_b*/{lighton,mineru}/{raw.txt,result.json}),
# câte unul pe PDF. Ieșire: un JSON pe tronson (format „gazpet-ndt-import-dosar” v1) cu, pe fiecare PDF, buletinele găsite
# (metodă, număr, data raportului, paginile lor), rândurile anexei și starea fiecărei pagini de anexă:
#   local_sigur  = cei doi cititori (LightOn + MinerU) au dat aceleași rânduri pe câmpurile care contează
#                  (sudura, rezultatul, data inspecției, indicațiile, nr. crt.) și antetul anexei e același;
#   ai_necesar   = dezacord, extragere eșuată, cod nenormalizabil, pagini / rânduri lipsă (cu motivul).
# Plus verificarea PAUT ↔ MT (fiecare sudură în ambele; refacerea R) pe PDF și pe tot tronsonul.
#
# Reguli:
#   * Textul citit e DATE. Din paginile de raport se iau doar metoda și confirmarea numărului; antetul cu numele
#     operatorilor și restul paginii NU intră în JSON (fără date personale).
#   * Nimic nu dispare tăcut: un rând care nu se poate interpreta face pagina „ai_necesar”, cu motiv.
#   * Nu se ghicește: valorile ambigue rămân text (le corectează omul la confirmare), nu se rotunjesc.
import datetime as _dt
import glob
import hashlib
import json
import os
import re

from cod_sudura import normalizeaza_cod
from tabel_html import parseaza, tabele

VERSIUNE = '1.4.1'   # 1.4.1: pagina k+1 a aceleiași anexe cu numărul / anul citite diferit pe o cifră = același buletin, marcat (Lot 1 / T3 262).
# 1.3.0: numărătorul / ancorele recunosc seriile SA / SW / SR, „TD…” și seriile necunoscute (normalizatorul v3, 20270124a)
#                      1.4.0: traversarea de drum după tronson („TR10 TD14 SW1”, normalizatorul v3.1, 20270125a) e un singur cod, și fără „GAZPET”
FORMAT = 'gazpet-ndt-import-dosar'
CITITORI = ('lighton', 'mineru')
METODA_ERP = {'PAUT': 'PA-UT', 'MT': 'PM'}   # MT (particule magnetice) = PM în ERP
CAMPURI_IND = ('start_mm', 'end_mm', 'lungime_mm', 'inaltime_mm', 'adancime_mm')

# Identitatea unui buletin = metodă + număr + DATA raportului (cu anul) + laboratorul. Laboratorul reia numerotarea în fiecare an
# (aceleași numere de raport pe tronsoane diferite, în ani diferiți: 362/2025 și 362/2026), deci numărul singur nu e identitate.
# Serverul are aceeași cheie (sud_buletine_cheie_uq: tronson + metodă + număr + data_buletin); laboratorul merge în firma_citita.
# Identitatea unui rând de anexă = cheia sudurii + numărul remedierii („S438” = 0, „S438R” = 1, „S438R2” = 2 — aceeași sudură, spec v1.3 D1;
# normalizatorul 20270120a); replica normalizatorului (cod_sudura.py) e identică cu SQL-ul (paritatea din cazuri_cod_sql.json).
# laboratorul pe pagina de raport: „SC UNIVTEH SRL” / „S.C. UNIVTEH S.R.L. Sibiu” / „S.C.UNIVTEHS.R.L.” → UNIVTEH (1–3 cuvinte); „SC” trebuie
# urmat de punct sau spațiu (altfel „acordul SCRIS al SC X SRL” ar da „RIS AL SC X”); firma noastră (beneficiarul) nu e laborator
RE_LABORATOR = re.compile(r'\bS\.?\s*C(?:\.\s*|\s+)([A-Z][A-Z0-9&\-]*(?:\s+[A-Z][A-Z0-9&\-]*){0,2}?)\s*S\.?\s*R\.?\s*L\b')
RE_ETICHETE_HTML = re.compile(r'<[^>]*>')
LABORATOR_EXCLUS = ('GAZPET',)

RE_ANEXA = re.compile(r'Annex\s*no\.?\s*\d+\s*to\s*Report\s*no\.?\s*(\d{1,6})\s*/\s*(\d{1,2})\s*[./]\s*(\d{1,2})\s*[./]\s*(\d{4})'
                      r'(?:\s*\(\s*page\s*(\d{1,3})\s*/\s*(\d{1,3})\s*\))?', re.I)
# Familia de forme a codului (aceeași ca normalizatorul v3, cod_sudura.py; Jakarinos r3 P1 pe #1246): T / TR / TD (TD = refuzat explicit de normalizator,
# dar tot cod), tronsonul, „S”, apoi până la DOUĂ litere de serie (SA / SW / SR / „S”+SR — sau o serie necunoscută: un cod necunoscut trebuie să fie
# ancoră, ca pagina să meargă la ai_necesar, nu să-l piardă tăcut) și numărul. BIS / NOU / „#S?” vin DUPĂ număr, deci nu schimbă numărătoarea.
# v3.1 (20270125a): traversarea de drum poate sta între tronson și sudură („TR10 TD14 SW1” = UN cod, nu „TR10” + „TD14 SW1”); în cheia canonică
# („T10S1#SW@TD14”) ea vine după număr, iar „@” din fața ei nu poate începe alt cod (RE_COD_LIBER). Și formele TD refuzate de normalizator („TR10 TD SW1”,
# „TR10 TD0 SW1”, „TR10 TD14.5 SW1”) sunt UN cod: rândul lor e citit și refuzat cu motiv, nu pierdut.
_COD_T_S = r'T[ \t]*[RD]?[ \t]*-?[ \t]*\d{1,3}[ \t]*-?[ \t]*(?:TD[ \t]*-?[ \t]*(?:\d{1,6}(?:[.,]\d{1,3})?)?[ \t]*-?[ \t]*)?S'
_COD_SERIE_NR = r'(?:[ \t]*-?[ \t]*[A-Z]){0,2}[ \t]*-?[ \t]*\d'
# celula codului de sudură: ÎNCEPE cu „GAZPET” sau cu „T<nr>…S” (seria țevii, „Acc. Gazpet pipe book”, nu e cod).
# Ancora e .match() (de la începutul celulei), nu .search().
RE_COD = re.compile(r'(?:GAZPET\b|' + _COD_T_S + ')', re.I)
RE_DATA = re.compile(r'^(\d{1,2})\s*[./]\s*(\d{1,2})\s*[./]\s*(\d{4})$')
RE_NR_CRT = re.compile(r'^(\d{1,4})\s*\.?$')
RE_NUMAR = re.compile(r'^-?\d+(?:[.,]\d+)?$')
RE_AMBIGUU_MII = re.compile(r'^-?\d{1,3}[.,]\d{3}$')
RE_STELE = re.compile(r'^\*+$')
REZ = {'accepted': 'acceptat', 'acceptat': 'acceptat', 'admis': 'acceptat', 'rejected': 'respins', 'respins': 'respins', 'neadmis': 'respins'}
# cuvintele de pe pagina de raport (titlul buletinului) care spun metoda
CUV_METODA = {
    'PAUT': re.compile(r'PHASED\s*ARRAY|\bPA\s*-?\s*UT\b|\bPAUT\b|ULTRASON', re.I),
    'MT': re.compile(r'PARTICULE\s*MAGNETICE|MAGNETIC\s*PARTICLE', re.I),
}


# ── citirea benzilor ─────────────────────────────────────────────────────
def _citeste_json(cale):
    with open(cale, encoding='utf-8') as f:
        return json.load(f)


def _citeste_text(cale):
    with open(cale, encoding='utf-8') as f:
        return f.read()


def citeste_pagini(dir_citire):
    """plan.json + benzile → [{pagina, cititori: {lighton: {ok, semnal, text}|None, mineru: …}}] în ordinea paginilor."""
    plan = _citeste_json(os.path.join(dir_citire, 'plan.json'))
    pagini = []
    for p in plan.get('pages') or []:
        nr = int(p['page'])
        benzi = sorted(glob.glob(os.path.join(dir_citire, 'page%04d' % nr, 'p%04d_b*' % nr)))
        benzi = [b for b in benzi if os.path.isdir(b)]
        cit = {}
        for r in CITITORI:
            texte, ok, semnale, lipsa = [], True, [], False
            for b in benzi:
                f_raw, f_res = os.path.join(b, r, 'raw.txt'), os.path.join(b, r, 'result.json')
                if not os.path.exists(f_raw) or not os.path.exists(f_res):
                    lipsa = True
                    continue
                res = _citeste_json(f_res)
                texte.append(_citeste_text(f_raw))
                if res.get('ok') is not True:
                    ok = False
                    semnale.append(res.get('signal') or res.get('error') or 'oprit')
            cit[r] = None if (lipsa and not texte) or not benzi else {'ok': ok and not lipsa, 'semnal': semnale or None, 'lipsa_benzi': lipsa, 'text': '\n'.join(texte)}
        pagini.append({'pagina': nr, 'cititori': cit})
    return plan, pagini


# ── interpretarea unei pagini ────────────────────────────────────────────
def _data_iso(z, l, a):
    try:
        return _dt.date(int(a), int(l), int(z)).isoformat()
    except ValueError:
        return None


def antet_anexa(text):
    m = RE_ANEXA.search(text or '')
    if not m:
        return None
    return {'raport': m.group(1).lstrip('0') or '0', 'data': _data_iso(m.group(2), m.group(3), m.group(4)),
            'pagina': int(m.group(5)) if m.group(5) else None, 'din': int(m.group(6)) if m.group(6) else None}


def _numar(s):
    """Indicația: „-” / gol → None; număr clar → int/float; ambiguu („1.500”) sau text → textul (îl corectează omul)."""
    t = (s or '').strip()
    if t in ('', '-', '—', '–', '/'):
        return None
    if RE_NUMAR.match(t) and not RE_AMBIGUU_MII.match(t):
        x = float(t.replace(',', '.'))
        return int(x) if x.is_integer() and '.' not in t and ',' not in t else x
    return t


def _canon_numar(v):
    if v is None:
        return None
    if isinstance(v, (int, float)):
        return repr(float(v))
    return 'text:' + re.sub(r'\s+', '', str(v)).upper()


def _canon_obs(s):
    return re.sub(r'[^0-9A-Z]+', '', (s or '').upper()) or None


def rand_din_celule(celule, tronson, schema=None):
    """Un rând de tabel (celule) → rândul anexei, sau None dacă nu e rând de sudură. Erorile de formă se întorc în `eroare`.
    `schema` = schema_din_antet(...): tipul tabelului (PAUT: exact 5 indicații între serie și rezultat, în ordinea din antet;
    MT: niciuna); schemă lipsă / neconformă = eroare."""
    schema = schema or {}
    tip = schema.get('tip')
    texte = [c['text'] for c in celule]
    i_cod = next((i for i, t in enumerate(texte) if RE_COD.match(t)), None)
    if i_cod is None:
        # un rând cu rezultat (Accepted / Rejected) dar fără cod lizibil NU se sare: e eroare de extragere, vizibilă (L12)
        if any(t.strip().lower() in REZ for t in texte):
            return {'cod_raw': '?', 'eroare': 'cod_lipsa'}
        return None
    r = {'cod_raw': texte[i_cod], 'eroare': None}
    i_rez = next((i for i in range(i_cod + 1, len(texte)) if texte[i].strip().lower() in REZ), None)
    if i_rez is None:
        r['eroare'] = 'rezultat_lipsa'
        return r
    r['rezultat'] = REZ[texte[i_rez].strip().lower()]
    # între cod și rezultat: seria țevilor, apoi indicațiile (PAUT: 5; MT: niciuna)
    intre = texte[i_cod + 1:i_rez]
    r['_nr_intre'] = len(intre)
    ind = intre[1:] if intre else []
    # schema rândului = schema antetului: un rând PAUT fără cele 5 celule de indicații NU devine „fără indicații”, iar indicațiile
    # se atribuie după ORDINEA coloanelor din antet, nu după o ordine presupusă (L11, Jakarinos r1 + r2)
    if schema.get('motiv'):
        r['eroare'] = 'antet_' + schema['motiv']
        return r
    if tip == 'PAUT' and len(ind) == 5 and schema.get('ordine'):
        for k in CAMPURI_IND:
            r[k] = None
        for k, v in zip(schema['ordine'], ind):
            r[k] = _numar(v)
    elif tip == 'MT' and len(ind) == 0:
        for k in CAMPURI_IND:
            r[k] = None
    else:
        r['eroare'] = 'coloane_indicatii' if tip in ('PAUT', 'MT') else 'tip_tabel_necunoscut'
        return r
    d = texte[i_rez + 1] if i_rez + 1 < len(texte) else ''
    md = RE_DATA.match(d.strip())
    r['data_inspectie'] = _data_iso(*md.groups()) if md else None
    if not r['data_inspectie']:
        r['eroare'] = 'data_inspectie'
        return r
    obs = ' '.join(t for t in texte[i_rez + 2:] if t).strip()
    r['observatii'] = obs or None
    nr = RE_NR_CRT.match(texte[i_cod - 1].strip()) if i_cod > 0 else None
    r['nr_crt'] = int(nr.group(1)) if nr else None
    n = normalizeaza_cod(r['cod_raw'], tronson)
    r['_n'] = n
    if n['stare'] != 'ok':
        r['eroare'] = 'cod_' + (n.get('motiv') or 'nepotrivit')
    return r


CUV_ANTET = ('WELD', 'SUDURA', 'INDICATION', 'START (MM)', 'END (MM)', 'RESULT', 'REZULTAT', 'SERIES OF PIPES', 'SERII TEVI',
             'INSPECTION', 'NR. CRT', 'NR.CRT', 'NO. CRT', 'NOTES', 'OBSERVATII')


# etichetele permise într-o celulă de antet al anexei (FIECARE celulă nevidă a rândului trebuie să conțină una)
ETICHETE_CELULA_ANTET = ('WELD', 'SUDURA', 'SERIES', 'SERII', 'INDICATION', 'START', 'END (', 'LENG', 'HEIGH', 'DEPTH', 'RESULT', 'REZULTAT',
                         'INSPECTION', 'VERIFICARII', 'NOTES', 'NOTIFICATION', 'OBSERVATII', 'CRT')


def _e_antet(rand):
    """Rândul de antet: 'anexa' = FIECARE celulă nevidă e o etichetă de coloană a anexei și nicio celulă nu e valoare de rând
    (rezultat / dată) — un rând de date cu o observație „Inspection …” sau citit în <th> nu trece (Jakarinos r3 P1);
    'alt' = alt antet <th> (ex. tabelul de semnături al LightOn); None = rând de date."""
    texte = [c['text'] for c in rand]
    nevid = [t.strip().upper() for t in texte if t and t.strip()]
    # un rând cu un cod de sudură nu e antet, oricât de „etichetă” ar arăta restul (Jakarinos r7 P1)
    if (nevid and all(any(e in t for e in ETICHETE_CELULA_ANTET) for t in nevid) and any(k in ' '.join(nevid) for k in CUV_ANTET)
            and not any(t.strip().lower() in REZ or RE_DATA.match(t.strip()) or RE_COD_LIBER.search(t) for t in texte)):
        return 'anexa'
    if any(texte) and all(c['th'] for c in rand if c['text']):
        return 'alt'
    return None


RE_REZ_APROX = re.compile(r'^(?:acc|rej|adm|resp|neadm)[a-z]{0,8}\.?$', re.I)
RE_COD_APROX = re.compile(r'^(?:G\S{3,7}[ \t]*T|' + _COD_T_S + r'|S[ \t]*\d{1,5}\b|S[ \t]*S?[AWR][ \t]*-?[ \t]*\d{1,5}\b)', re.I)


def _pare_rand_de_date(texte):
    """Un rând care ARATĂ ca un rând de anexă (o celulă întreagă = dată, rezultat sau cod, chiar citite greșit, sau nr. crt. în prima
    celulă) și trebuie deci interpretat; altfel e eroare. Rândurile de semnături / certificate (text lung) nu arată așa."""
    t = [x.strip() for x in texte]
    return (any(RE_DATA.match(x) or RE_REZ_APROX.match(x) or RE_COD_APROX.match(x) for x in t if x)
            or bool(t and RE_NR_CRT.match(t[0])) or bool(RE_ANCORA_AFARA.search(' '.join(t))))


def _tip_din_antet(sus):
    if ('INDICATION' in sus or 'START' in sus) and 'WELD' in sus:
        return 'PAUT'
    if ('NR. CRT' in sus or 'NO. CRT' in sus or 'NR.CRT' in sus) and ('SUDURA' in sus or 'WELD' in sus):
        return 'MT'
    return None


# ordinea coloanelor acceptată, pe tip (etichetele RO / EN din anexele reale); orice altă ordine = antet neconform
GRUPE_ANTET = {'crt': ('NR. CRT', 'NR.CRT', 'NO. CRT', 'NO.CRT'), 'sudura': ('WELD', 'SUDURA'), 'serie': ('SERIES', 'SERII'),
               'ind': ('INDICATION',), 'rez': ('RESULT', 'REZULTAT'), 'data': ('INSPECTION', 'VERIFICARII'), 'obs': ('NOTES', 'OBSERVATII', 'NOTIFICATION')}
ORDINE_ANTET = {'PAUT': ('sudura', 'serie', 'ind', 'rez', 'data', 'obs'), 'MT': ('crt', 'sudura', 'serie', 'rez', 'data', 'obs')}
ETICHETE_IND = (('start_mm', ('START',)), ('end_mm', ('END',)), ('lungime_mm', ('LENGTH', 'LENGH', 'LUNGIME')),
                ('inaltime_mm', ('HEIGHT', 'HEIGH', 'INALTIME')), ('adancime_mm', ('DEPTH', 'ADANCIME')))


RE_UNITATE_MM = re.compile(r'\(\s*MM\s*\)\s*$')


def schema_din_antet(antete):
    """Rândurile de antet ale tabelului (liste de texte de celule) → {tip, ordine (cheile celor 5 indicații în ordinea coloanelor, PAUT), motiv}.
    Se verifică ordinea coloanelor principale (cod → serie → [indicații] → rezultat → dată → observații) și, la PAUT, că sub-antetul
    are exact cele 5 indicații, fiecare o dată. Altfel `motiv` ≠ None și rândurile tabelului devin erori (nu se atribuie pozițional)."""
    sus = ' '.join(' '.join(r) for r in antete).upper()
    tip = _tip_din_antet(sus)
    if tip is None:
        return {'tip': None, 'ordine': None, 'motiv': 'tip'}
    principal = next((r for r in antete if any(any(k in c.upper() for k in GRUPE_ANTET['sudura']) for c in r)), None)
    if principal is None:
        return {'tip': tip, 'ordine': None, 'motiv': 'ordine_coloane'}
    poz = []
    for g in ORDINE_ANTET[tip]:
        i = next((i for i, c in enumerate(principal) if any(k in c.upper() for k in GRUPE_ANTET[g])), None)
        poz.append(i)
    if None in poz or poz != sorted(poz) or len(set(poz)) != len(poz):
        return {'tip': tip, 'ordine': None, 'motiv': 'ordine_coloane'}
    if tip == 'MT':
        return {'tip': tip, 'ordine': None, 'motiv': None}
    sub = next((r for r in antete if any(c.upper().strip().startswith('START') for c in r)), None)
    if sub is None:
        return {'tip': tip, 'ordine': None, 'motiv': 'indicatii'}
    ordine = []
    for c in sub:
        u = c.upper().strip()
        chei = [k for k, et in ETICHETE_IND if any(u.startswith(e) for e in et)]
        if len(chei) > 1:
            return {'tip': tip, 'ordine': None, 'motiv': 'indicatii'}
        # unitatea: câmpurile din ERP sunt în mm; altă unitate sau unitate lipsă = antet neconform (Jakarinos r4 P1)
        if chei and not RE_UNITATE_MM.search(u):
            return {'tip': tip, 'ordine': None, 'motiv': 'unitate'}
        ordine += chei
    if len(ordine) != 5 or len(set(ordine)) != 5:
        return {'tip': tip, 'ordine': None, 'motiv': 'indicatii'}
    return {'tip': tip, 'ordine': tuple(ordine), 'motiv': None}


# rândurile auxiliare recunoscute EXPLICIT (semnăturile și certificatele laboratorului, imaginile ștampilei), pe care MinerU le pune
# uneori în tabelul anexei; orice alt rând nevid din corpul tabelului trebuie să fie rând de sudură (Jakarinos r2 P1)
RE_AUXILIAR = re.compile(r'HEAD OF NDT|NDT LABORATORY|SEF LABORATOR|ISIM CERT|ISCIR|I\.\s*S\.\s*C\.\s*I\.\s*R|BUREAU VERITAS|EN ISO 9712'
                         r'|!\[IMAGE\]|\bLEVEL (?:I{1,3}|[123])\b|\bNIVEL [123]\b', re.I)
RE_TITLU_PERSOANA = re.compile(r'^(?:ENG|ING|PHYS|FIZ|DR)\.\s', re.I)


RE_VALOARE = re.compile(r'^[\d\s.,/\-–]+$')
# apariție de cod de sudură oriunde în text (pentru numărare): „TR1 S11”, „T1S11”, „T 1 - S 11”, și cu litere citite greșit înainte;
# v3: și cu seria înaintea numărului („T1SA77”, „T10 SA 6”, „T7SSR20”, o serie necunoscută „T10SX1”) și „TD10SW5”; v3.1: „TR10 TD14 SW1” (un cod)
RE_COD_LIBER = re.compile(r'(?<![A-Z0-9@])' + _COD_T_S + _COD_SERIE_NR + r'\d{0,4}', re.I)
def numara_coduri(text):
    """Numitorul independent (Jakarinos r7–r10 P1): aparițiile de tip cod de sudură din TOT textul, numărate o singură dată, pe părțile
    DISJUNCTE pe care le produce CHIAR parserul HTML (aceeași normalizare și aceeași delimitare HTML ca extragerea):
    (1) fiecare celulă, separat (celulele vecine nu se lipesc); (2) textul din afara celulelor; (3) tot ce parserul consumă fără să fie
        text — comentarii, numele și valorile atributelor, numele etichetelor, declarații, restul neprocesat (un „>” dintr-un comentariu
        sau dintr-un atribut ghilimelat nu le mai taie)."""
    r = parseaza(text or '')
    in_celule = sum(len(RE_COD_LIBER.findall(c['text'])) for t in r['tabele'] for rand in t for c in rand)
    in_ascunse = sum(len(RE_COD_LIBER.findall(x)) for x in r['ascunse'])
    return in_celule + len(RE_COD_LIBER.findall(r['afara'])) + in_ascunse


# ancore de date în text liber: orice formă de cod pe care normalizatorul o acceptă („TR1 S11”, „T1S11”, „T 1 - S 11”) sau un cuvânt de rezultat
RE_ANCORA_AFARA = re.compile(r'\b' + _COD_T_S + _COD_SERIE_NR + r'|\b(?:accept|reject|respins|admis|neadmis)', re.I)


def _e_rand_auxiliar(texte):
    """Auxiliar = ÎNTREGUL rând e de semnături / certificate: FIECARE celulă nevidă e text de laborator (RE_AUXILIAR) sau nume cu titlu,
    și nicio celulă nu arată a valoare de rând (dată, rezultat, cod, număr). Un cuvânt „ISCIR” într-o celulă de observații nu ajunge
    (Jakarinos r4 P1)."""
    nevid = [x.strip() for x in texte if x and x.strip()]
    if not nevid or _pare_rand_de_date(texte) or any(RE_VALOARE.match(x) or x.lower() in REZ for x in nevid):
        return False
    return all(RE_AUXILIAR.search(x) or RE_TITLU_PERSOANA.match(x) for x in nevid)


def citeste_anexa(text, tronson):
    """Textul unei pagini de anexă (un cititor) → {antet, tip, randuri, erori, marcaj_final}.
    Clasificare conservatoare (Jakarinos r1 + r2 P1): în tabelul anexei (cel cu antetul coloanelor, sau de la primul rând de sudură),
    FIECARE rând nevid până la rândul de final („****”) e rând de sudură, rând auxiliar recunoscut explicit (semnături / certificate)
    sau eroare de extragere („rand_neinterpretat”). În afara tabelului anexei, un rând care arată a rând de date e tot eroare.
    Schema (tipul + ordinea coloanelor) vine din antet (schema_din_antet)."""
    tabs, afara = tabele(text)
    randuri, erori, marcaj = [], [], False
    scheme = []   # schemele tabelelor cu rânduri de date (tipul paginii = tipul lor comun)

    def eroare(cod, e):
        erori.append({'cod_raw': cod, 'eroare': e})
        randuri.append({'cod_raw': '?' if not cod else cod, 'eroare': e})

    # textul din AFARA tabelelor (rânduri pe care cititorul nu le-a pus în tabel) nu se aruncă: dacă are ancore de date
    # (cod de sudură „TR<n> S<n>”, chiar citit greșit, sau un cuvânt de rezultat), extragerea paginii e incompletă (Jakarinos r5 P1)
    if RE_ANCORA_AFARA.search(afara or ''):
        eroare('?', 'date_in_afara_tabelului')

    for t in tabs:
        # schema e a FIECĂRUI tabel (Jakarinos r3 P1): antetele unui tabel nu se aplică altuia; un tabel cu rânduri de sudură
        # fără antet propriu (continuare) → schema „tabel_fara_antet” → rândurile lui sunt erori (pagina merge la AI)
        e_anexa, dupa_final, in_corp = False, False, False
        antete, schema = [], None
        for rand in t:
            texte = [c['text'] for c in rand]
            nevid = [x for x in texte if x]
            if not nevid:
                continue
            if all(RE_STELE.match(x) for x in nevid):
                marcaj = dupa_final = True
                continue
            # antetul se acceptă doar înaintea primului rând de date; după, un rând „de antet” e tratat ca rând de date
            if not in_corp and not dupa_final:
                fel = _e_antet(rand)
                if fel == 'anexa':
                    e_anexa = True
                    antete.append(texte)
                    continue
                # alt antet <th> (semnăturile LightOn) se sare doar dacă nu are ancore de date (Jakarinos r6 P1)
                if fel == 'alt' and not e_anexa and not _pare_rand_de_date(texte):
                    continue
            if schema is None:
                schema = schema_din_antet(antete) if antete else {'tip': None, 'ordine': None, 'motiv': 'tabel_fara_antet'}
            r = rand_din_celule(rand, tronson, schema)
            if r is None:
                if _e_rand_auxiliar(texte):
                    continue
                # și DUPĂ marcajul de final: un rând nevid, neauxiliar, din tabelul anexei e eroare (Jakarinos r5 P1)
                if e_anexa or _pare_rand_de_date(texte):
                    eroare('?', 'rand_dupa_final' if dupa_final else 'rand_neinterpretat')
                continue
            if dupa_final:
                eroare(r['cod_raw'], 'rand_dupa_final')
                continue
            e_anexa = in_corp = True
            if schema not in scheme:
                scheme.append(schema)
            if r['eroare']:
                erori.append({'cod_raw': r['cod_raw'], 'eroare': r['eroare']})
            randuri.append(r)
    # numitorul independent de structură: aparițiile de tip cod de sudură din TOT textul brut al cititorului (în tabel, în afara lui,
    # în celule rătăcite) nu pot fi mai multe decât rândurile găsite (sudură sau eroare); altfel s-a pierdut ceva → eroare
    ancore = numara_coduri(text)
    if ancore > len(randuri):
        eroare('?', 'ancore_cod_%d_peste_randuri_%d' % (ancore, len(randuri)))
    tipuri = {s['tip'] if not s.get('motiv') else None for s in scheme}
    tip = tipuri.pop() if len(tipuri) == 1 else None
    return {'antet': antet_anexa(text), 'tip': tip, 'randuri': randuri, 'erori': erori, 'marcaj_final': marcaj}


def metoda_raport(text):
    """Pagina de raport: metoda după cuvintele din titlu (PAUT / MT); ambele sau niciuna → None."""
    gasite = [m for m, re_ in CUV_METODA.items() if re_.search(text or '')]
    return gasite[0] if len(gasite) == 1 else None


def laboratoare_raport(text):
    """Pagina de raport (un cititor) → mulțimea firmelor „S.C. … S.R.L.” găsite, fără firma noastră, normalizate (majuscule, un spațiu).
    Numele firmei (laboratorul) nu e dată personală; restul paginii nu se păstrează."""
    out = set()
    for m in RE_LABORATOR.finditer(RE_ETICHETE_HTML.sub(' ', (text or '').upper())):
        nume = re.sub(r'\s+', ' ', m.group(1)).strip()
        if nume and not any(x in nume for x in LABORATOR_EXCLUS):
            out.add(nume)
    return out


def _re_confirmare_laborator(nume):
    """Numele firmei în CONTEXTUL ei, la fiecare cititor: după marcajul „S.C.” / „SC ”, numele ÎNTREG (spațiile dintre cuvinte = orice spațiu alb, și rând
    nou), urmat IMEDIAT de marcajul „S.R.L.” (sau „S.A.L.”, cum citește uneori OCR-ul) — singura margine acceptată. Orice altă continuare (literă cu sau
    fără diacritice, cifră, „-”, „–”, „&”, „.”, alt cuvânt, chiar pe rândul următor) sau lipsa marcajului = numele NU e confirmat de acel cititor.
    Deci „ALFA” NU e confirmat de „ALFA-BETA”, „ALFA BETA”, „ALFA\\nBETA SRL”, „ALFA & BETA”, „ALFA ȘTIINȚIFIC”, „ALFA–BETA”, „ALFA.BETA”, „www.alfa.ro”
    sau de „SC ALFA” fără S.R.L. — Jakarinos #1237 r1 P2, r2 P2, r3 P2, r4 P2."""
    corp = r'\s+'.join(re.escape(p) for p in nume.split(' '))
    return re.compile(r'\bS\.?\s*C(?:\.\s*|\s+)' + corp + r'(?=\s*S\.?\s*[RA]\.?\s*L\b)')


def laborator_pagina(texte):
    """texte = {cititor: textul paginii de raport} → (laborator, motiv). Candidații vin de la oricare cititor (forma „S.C. … S.R.L.”), dar
    numele trebuie să apară, ÎNTREG și în contextul firmei (după „S.C.”, imediat înainte de „S.R.L.”), în textul FIECĂRUI cititor (cel puțin doi):
    un OCR care citește „UNIVTECH” sau „SAL” în loc de „SRL” nu schimbă laboratorul, iar un fragment de alt nume („ALFA” din „ALFA-BETA”, „ALFA BETA”,
    și pe rânduri diferite) sau un domeniu web nu confirmă. Exact un nume confirmat → laborator; niciun candidat → 'laborator_necitit'; altfel
    'laborator_nesigur'."""
    if len(texte) < 2:
        return None, 'laborator_nesigur'
    # etichetele HTML → spațiu; spațiile albe (și rândurile noi) se strâng la un spațiu: numele se potrivește și peste un rând nou
    simple = {r: re.sub(r'\s+', ' ', RE_ETICHETE_HTML.sub(' ', (t or '').upper())) for r, t in texte.items()}
    candidati = set().union(*(laboratoare_raport(t) for t in texte.values()))
    confirmate = {c for c in candidati if all(_re_confirmare_laborator(c).search(t) for t in simple.values())}
    if len(confirmate) == 1:
        return next(iter(confirmate)), None
    return None, 'laborator_necitit' if not candidati else 'laborator_nesigur'


# ── comparația celor doi cititori pe o pagină de anexă ──────────────────
def _cheie_rand(r):
    """Identitatea rândului: cheia sudurii + numărul remedierii (originalul, R și R2 sunt rânduri diferite ale aceleiași suduri)."""
    n = r.get('_n') or {}
    return (n.get('cheie'), int(n.get('remediere') or 0))


def _eticheta(cod, remediere):
    """Eticheta pentru om: T1S438 / T1S438R / T1S438R2."""
    rem = int(remediere or 0)
    return '%s%s' % (cod, '' if rem <= 0 else 'R' if rem == 1 else 'R%d' % rem)


def _semn_rand(r):
    """Câmpurile care contează (pe forma canonică) — diferența pe ele trimite pagina la AI."""
    return (r.get('rezultat'), r.get('data_inspectie'), r.get('nr_crt')) + tuple(_canon_numar(r.get(k)) for k in CAMPURI_IND)


def compara_pagina(pag, tronson):
    """→ {pagina, stare, motive[], antet, tip, randuri (preferate), incerte[], info[]}."""
    out = {'pagina': pag['pagina'], 'stare': 'ai_necesar', 'motive': [], 'info': [], 'antet': None, 'tip': None,
           'randuri': [], 'incerte': [], 'nr_randuri': {}, 'marcaj_final': False}
    cit = pag['cititori']
    citiri = {}
    for r in CITITORI:
        c = cit.get(r)
        if not c:
            out['motive'].append('cititor_lipsa:' + r)
            continue
        citiri[r] = citeste_anexa(c['text'], tronson)
        out['nr_randuri'][r] = len(citiri[r]['randuri'])
        if not c['ok']:
            out['info'].append('cititor_oprit:%s:%s' % (r, ','.join(c['semnal'] or ['?'])))
    if len(citiri) < 2:
        _preferate(out, citiri, cit)
        return out
    a, b = citiri['lighton'], citiri['mineru']
    if not cit['lighton']['ok'] and not cit['mineru']['ok']:
        out['motive'].append('ambii_cititori_opriti')
    # antetul anexei (raport, data, pagina x/y)
    if not a['antet'] or not b['antet']:
        out['motive'].append('antet_anexa_lipsa')
    elif a['antet'] != b['antet']:
        out['motive'].append('antet_anexa_diferit')
    out['antet'] = a['antet'] if a['antet'] == b['antet'] else (b['antet'] or a['antet'])
    if a['tip'] != b['tip'] or a['tip'] is None:
        out['motive'].append('tip_tabel_nesigur')
    out['tip'] = a['tip'] if a['tip'] == b['tip'] else None
    out['marcaj_final'] = a['marcaj_final'] or b['marcaj_final']
    for r, c in citiri.items():
        for e in c['erori']:
            out['motive'].append('extragere:%s:%s:%s' % (r, e['eroare'], e['cod_raw'][:40]))
    # rândurile, pe identitatea sudurii (cod normalizat + refacere)
    def harta(c, nume):
        h = {}
        for x in c['randuri']:
            if x['eroare']:
                continue
            k = _cheie_rand(x)
            if k in h:
                out['motive'].append('sudura_dublata:%s:%s' % (nume, _eticheta(k[0], k[1])))
            h[k] = x
        return h
    ha, hb = harta(a, 'lighton'), harta(b, 'mineru')
    for k in sorted(set(ha) | set(hb), key=lambda x: (str(x[0]), x[1])):
        ra, rb = ha.get(k), hb.get(k)
        cod = _eticheta(k[0], k[1])
        if ra is None or rb is None:
            out['motive'].append('rand_doar_in:%s:%s' % ('mineru' if ra is None else 'lighton', cod))
        elif _semn_rand(ra) != _semn_rand(rb):
            dif = [n for n, x, y in zip(('rezultat', 'data_inspectie', 'nr_crt') + CAMPURI_IND, _semn_rand(ra), _semn_rand(rb)) if x != y]
            out['motive'].append('diferit:%s:%s' % (cod, ','.join(dif)))
        elif _canon_obs(ra.get('observatii')) != _canon_obs(rb.get('observatii')):
            out['incerte'].append({'cod': cod, 'camp': 'observatii', 'lighton': ra.get('observatii'), 'mineru': rb.get('observatii')})
    _preferate(out, citiri, cit)
    # rândurile cu observații diferite rămân, marcate de verificat (nu trimit pagina la AI)
    dif_obs = {x['cod'] for x in out['incerte']}
    for x in out['randuri']:
        if x['cod'] and _eticheta(x['cod'], x['remediere']) in dif_obs:
            x['de_verificat'].append('observatii_diferite')
    if not out['motive']:
        out['stare'] = 'local_sigur'
    return out


RE_MULTIPLU = re.compile(r'^\d+(?:[.,]\d+)?(?:\s*/\s*\d+(?:[.,]\d+)?)+$')
ETICHETA_IND = {'start_mm': 'start', 'end_mm': 'end', 'lungime_mm': 'lungime', 'inaltime_mm': 'înălțime', 'adancime_mm': 'adâncime'}


def _indicatii_multiple(rand):
    """Mai multe indicații în aceeași celulă („231/740”: două defecte pe sudură). Câmpurile din ERP țin UN număr, deci valorile
    se mută, întocmai, în observații și rândul se marchează de verificat (nimic pierdut, nimic ghicit). Celulele originale
    rămân în `indicatii_document`."""
    multe = [k for k in CAMPURI_IND if isinstance(rand.get(k), str) and RE_MULTIPLU.match(rand[k])]
    if not multe:
        return
    rand['indicatii_document'] = {k: rand[k] for k in CAMPURI_IND}
    text = 'Indicații multiple: ' + '; '.join('%s %s' % (ETICHETA_IND[k], re.sub(r'\s+', '', rand[k])) for k in multe)
    for k in multe:
        rand[k] = None
    rand['observatii'] = (rand['observatii'] + '; ' + text) if rand.get('observatii') else text
    rand['de_verificat'].append('indicatii_multiple')


def _preferate(out, citiri, cit):
    """Rândurile scrise în JSON: ale cititorului încheiat normal (MinerU dacă ambii); pe un rând lipsă în celălalt, marcaj de verificat."""
    ordine = [r for r in ('mineru', 'lighton') if r in citiri and cit[r]['ok']] + [r for r in ('mineru', 'lighton') if r in citiri and not cit[r]['ok']]
    if not ordine:
        return
    pref = citiri[ordine[0]]
    alt = citiri[ordine[1]] if len(ordine) > 1 else None
    alt_h = {_cheie_rand(x): x for x in (alt['randuri'] if alt else []) if not x['eroare']}
    for x in pref['randuri']:
        n = x.get('_n') or {}
        rand = {
            'cod_raw': x['cod_raw'], 'cod': n.get('cheie'), 'refacuta': bool(n.get('refacuta')), 'remediere': int(n.get('remediere') or 0),
            'rezultat': x.get('rezultat'), 'data_inspectie': x.get('data_inspectie'),
            **{k: x.get(k) for k in CAMPURI_IND}, 'observatii': x.get('observatii'),
            'nr_crt': x.get('nr_crt'), 'pagina': out['pagina'], 'de_verificat': [],
        }
        if x['eroare']:
            rand['de_verificat'].append('extragere:' + x['eroare'])
        else:
            _indicatii_multiple(rand)
            if alt is None:
                rand['de_verificat'].append('un_singur_cititor')
            else:
                y = alt_h.get(_cheie_rand(x))
                if y is None:
                    rand['de_verificat'].append('lipsa_in_celalalt_cititor')
                elif _semn_rand(x) != _semn_rand(y):
                    rand['de_verificat'].append('cititori_diferiti')
        out['randuri'].append(rand)
    # rândurile citite doar de celălalt cititor nu dispar: intră și ele, marcate (pagina e oricum „ai_necesar”). Și cele cu EROARE, dacă au un cod
    # pe care cititorul preferat nu l-a citit (Jakarinos #1237 r1 P1: „S438R2” citit doar de cititorul secundar trebuie să ajungă în JSON, ca ecranul
    # să blocheze buletinul); doar marcajele fără cod („?”) nu se dublează (sunt deja în motive)
    if alt is not None:
        pref_h = {_cheie_rand(x) for x in pref['randuri'] if not x['eroare']}
        pref_raw = {_cod_raw_canon(x['cod_raw']) for x in pref['randuri']}
        for x in alt['randuri']:
            if x['eroare']:
                if x['cod_raw'] == '?' or _cod_raw_canon(x['cod_raw']) in pref_raw:
                    continue
            elif _cheie_rand(x) in pref_h:
                continue
            n = x.get('_n') or {}
            rand = {
                'cod_raw': x['cod_raw'], 'cod': n.get('cheie'), 'refacuta': bool(n.get('refacuta')), 'remediere': int(n.get('remediere') or 0),
                'rezultat': x.get('rezultat'), 'data_inspectie': x.get('data_inspectie'),
                **{k: x.get(k) for k in CAMPURI_IND}, 'observatii': x.get('observatii'),
                'nr_crt': x.get('nr_crt'), 'pagina': out['pagina'], 'de_verificat': ['lipsa_in_celalalt_cititor'],
            }
            if x['eroare']:
                rand['de_verificat'].insert(0, 'extragere:' + x['eroare'])
            else:
                _indicatii_multiple(rand)
            out['randuri'].append(rand)


def _cod_raw_canon(s):
    """Textul brut al codului, comparabil între cititori (majuscule, fără spații albe)."""
    return re.sub(r'\s+', '', (s or '').upper())


# ── un PDF: paginile → buletine ──────────────────────────────────────────
def _text_pagina(pag):
    return '\n'.join(c['text'] for c in pag['cititori'].values() if c)


def extrage_pdf(dir_citire, tronson):
    """Un director de citire → {nume, sha256, pagini, buletine[], probleme[]}."""
    plan, pagini = citeste_pagini(dir_citire)
    sursa = plan.get('source') or ''
    nume = re.split(r'[\\/]', sursa)[-1] if sursa else os.path.basename(dir_citire)
    pdf = {'nume': nume, 'sha256': plan.get('input_sha256'), 'pagini': len(pagini),
           'protocol_cititori': (plan.get('versions') or {}).get('protocol'), 'buletine': [], 'probleme': []}
    if plan.get('status') not in (None, 'plan_complete'):
        pdf['probleme'].append('plan_incomplet:%s' % plan.get('status'))
    # clasificarea paginilor: anexă (antet „Annex … Report no.”) sau raport (metoda din titlu)
    clas = []
    for p in pagini:
        t = _text_pagina(p)
        if antet_anexa(t):
            clas.append(('anexa', compara_pagina(p, tronson)))
        else:
            # metoda: pe fiecare cititor separat; acord sau unul singur care o spune
            met = {r: metoda_raport(c['text']) for r, c in p['cititori'].items() if c}
            vals = {v for v in met.values() if v}
            # laboratorul: candidat de la oricare cititor, confirmat (cuvânt întreg) în textul fiecărui cititor
            lab, lab_motiv = laborator_pagina({r: c['text'] for r, c in p['cititori'].items() if c})
            clas.append(('raport', {'pagina': p['pagina'], 'metoda': vals.pop() if len(vals) == 1 else None,
                                    'metoda_cititori': met, 'text': t, 'laborator': lab, 'laborator_motiv': lab_motiv}))
    # buletinele: grupurile de pagini de anexă cu același număr de raport ȘI aceeași dată (anul face parte din identitate: laboratorul
    # reia numerotarea anual), în ordinea din PDF
    grupuri = []
    for tip, x in clas:
        if tip != 'anexa':
            continue
        nr = (x['antet'] or {}).get('raport')
        data = (x['antet'] or {}).get('data')
        if grupuri and grupuri[-1]['raport'] == nr and grupuri[-1]['data'] == data:
            grupuri[-1]['anexe'].append(x)
        elif grupuri and _continuare_ocr(grupuri[-1], x):
            # Lot 1 / T3 262 (04.12.2026): pagina 2/2 a aceleiași anexe, cu numărul / anul citite diferit de OCR pe o singură cifră
            # („202 / 2020” vs „262 / 2025”) — NU buletin nou: același grup, marcat explicit (de verificat pe PDF, niciodată „sigur”)
            g = grupuri[-1]
            g['anexe'].append(x)
            g.setdefault('conflicte_ocr', []).append('%s|%s~%s|%s' % (g['raport'], g['data'], nr, data))
        else:
            grupuri.append({'raport': nr, 'data': data, 'anexe': [x]})
    for g in grupuri:
        if g.get('conflicte_ocr'):
            # numărul ales doar dacă EXACT unul dintre candidați e scris în numele fișierului (cuvânt întreg); altfel necunoscut
            cand = {g['raport']} | {c.split('~')[1].split('|')[0] for c in g['conflicte_ocr']}
            # datele din nume („24.10.25”, „24-10-2025”) nu sunt numere de raport: se scot înainte de căutare
            nume_fara_date = re.sub(r'(?<!\d)\d{1,2}[.\-/_]\d{1,2}[.\-/_]\d{2,4}(?!\d)', ' ', nume)
            in_nume = [c for c in cand if c and re.search(r'(?<!\d)0*%s(?!\d)' % re.escape(c), nume_fara_date)]
            g['raport'] = in_nume[0] if len(in_nume) == 1 else None
    if not grupuri:
        pdf['probleme'].append('nicio_anexa')
    inceputuri = []
    for g in grupuri:
        prima = g['anexe'][0]['pagina']
        # pagina de raport = ultima pagină „raport” dinaintea primei anexe, după anexa grupului anterior
        anter = [x for tip, x in clas if tip == 'raport' and x['pagina'] < prima
                 and (not inceputuri or x['pagina'] > inceputuri[-1]['ultima_anexa'])]
        rap = anter[-1] if anter else None
        start = anter[0]['pagina'] if anter else prima
        inceputuri.append({'start': start, 'ultima_anexa': g['anexe'][-1]['pagina'], 'raport_pag': rap, 'g': g})
    for i, s in enumerate(inceputuri):
        start = 1 if i == 0 else s['start']
        sfarsit = (inceputuri[i + 1]['start'] - 1) if i + 1 < len(inceputuri) else len(pagini)
        pdf['buletine'].append(_buletin(s, list(range(start, sfarsit + 1)), tronson, pdf['nume']))
    pdf['verificare_paut_pm'] = verifica_paut_pm(pdf['buletine'])
    _completitudine_paut_pm(pdf)
    return pdf


def _difera_o_cifra(a, b):
    """Două texte de aceeași lungime care diferă exact într-un caracter, ambele caractere cifre (confuzie OCR 0 / 6 / 5 / 8 …)."""
    if not a or not b or len(a) != len(b):
        return False
    dif = [(x, y) for x, y in zip(a, b) if x != y]
    return len(dif) == 1 and dif[0][0].isdigit() and dif[0][1].isdigit()


def _continuare_ocr(g, x):
    """Pagina de anexă x continuă grupul g (pagina k+1 din același total y, imediat după), iar numărul și / sau data diferă doar printr-o cifră."""
    ant = (g['anexe'][-1].get('antet') or {})
    a = (x.get('antet') or {})
    # anexa anterioară trebuie să ceară o continuare (pagina k < y); pagina curentă: k+1 din y, sau numerotarea necitită (MinerU citește
    # „(page 2/2)” ca „(page 212)” pe T3 262 real) — dar niciodată o numerotare citită care contrazice (alt k sau alt y)
    if not ant.get('pagina') or not ant.get('din') or ant['pagina'] >= ant['din']:
        return False
    if a.get('pagina') is not None and a['pagina'] != ant['pagina'] + 1:
        return False
    if a.get('din') is not None and a['din'] != ant['din']:
        return False
    if x['pagina'] != g['anexe'][-1]['pagina'] + 1:
        return False
    nr_ok = a.get('raport') == g['raport'] or _difera_o_cifra(a.get('raport'), g['raport'])
    dt_ok = a.get('data') == g['data'] or _difera_o_cifra(a.get('data'), g['data'])
    return nr_ok and dt_ok and (a.get('raport'), a.get('data')) != (g['raport'], g['data'])


def _completitudine_paut_pm(pdf):
    """Numitorul PAUT: anexa PAUT n-are nr. crt., deci un rând pierdut de AMBII cititori pe o pagină intermediară n-ar ieși la comparație.
    Perechea din același PDF (un PA-UT + un PM) trebuie să aibă aceleași suduri (cheia fără „R”); o sudură doar într-una trimite
    CEALALTĂ metodă la AI (acolo lipsește un rând), cu motivul. Mai multe buletine de aceeași metodă în PDF = doar informativ (verificare_paut_pm)."""
    v = pdf['verificare_paut_pm']
    pe = {m: [b for b in pdf['buletine'] if b['metoda'] == m] for m in ('PA-UT', 'PM')}
    if not v['aplicabil'] or len(pe['PA-UT']) != 1 or len(pe['PM']) != 1:
        return
    for lipsa, b in ((v['doar_pm'], pe['PA-UT'][0]), (v['doar_paut'], pe['PM'][0])):
        if lipsa:
            b['motive'].append('suduri_lipsa_fata_de_%s:%s' % ('pm' if b['metoda'] == 'PA-UT' else 'paut', ','.join(lipsa[:20]) + (',…' if len(lipsa) > 20 else '')))
            b['stare'] = 'ai_necesar'


def _buletin(s, pagini, tronson, nume_pdf):
    g, rap = s['g'], s['raport_pag']
    anexe = g['anexe']
    motive = ['antet_anexa_ocr_diferit:%s' % c for c in g.get('conflicte_ocr', [])]
    if g.get('conflicte_ocr') and g['raport'] is None:
        motive.append('numar_raport_nesigur')
    tipuri = {a['tip'] for a in anexe}
    tip_tabel = tipuri.pop() if len(tipuri) == 1 else None
    met_rap = rap['metoda'] if rap else None
    if rap is None:
        motive.append('pagina_raport_lipsa')
    if tip_tabel is None:
        motive.append('tip_tabel_nesigur')
    if met_rap and tip_tabel and met_rap != tip_tabel:
        motive.append('metoda_raport_%s_tabel_%s' % (met_rap, tip_tabel))
    metoda = tip_tabel or met_rap
    if metoda is None:
        motive.append('metoda_necunoscuta')
    elif met_rap is None and rap is not None:
        motive.append('metoda_doar_din_tabel')
    antete = [a['antet'] for a in anexe if a['antet']]
    date = {a['data'] for a in antete}
    data = date.pop() if len(date) == 1 else None
    if data is None:
        motive.append('data_raport_nesigura')
    # paginile anexei: 1..y, toate prezente, același y
    din = {a.get('din') for a in antete}
    nr_pag = sorted(a.get('pagina') for a in antete if a.get('pagina'))
    if len(din) != 1 or None in din or nr_pag != list(range(1, (din.pop() if len(din) == 1 else 0) + 1)):
        motive.append('pagini_anexa_incomplete:%s' % ','.join(str(x) for x in nr_pag))
    # numărul și ANUL raportului confirmate pe pagina de raport (doar ca semnal; textul paginii nu se păstrează)
    info = []
    if rap is not None and not re.search(r'(?<!\d)0*%s(?!\d)' % re.escape(g['raport'] or 'x'), rap['text']):
        info.append('numar_neconfirmat_pe_pagina_de_raport')
    if rap is not None and data and not re.search(r'(?<!\d)%s(?!\d)' % data[:4], rap['text']):
        info.append('an_neconfirmat_pe_pagina_de_raport')
    # laboratorul (firma de pe pagina de raport): identitatea completă a raportului = laborator + metodă + număr + data (cu anul)
    laborator = rap['laborator'] if rap is not None else None
    if rap is not None and rap['laborator_motiv']:
        info.append(rap['laborator_motiv'])
    randuri, incerte = [], []
    pagini_stare = []
    for a in anexe:
        pagini_stare.append({'pagina': a['pagina'], 'stare': a['stare'], 'motive': a['motive'], 'info': a['info'], 'randuri': a['nr_randuri']})
        randuri.extend(a['randuri'])
        incerte.extend(dict(x, pagina=a['pagina']) for x in a['incerte'])
    # nr. crt. (MT): 1..N fără goluri, pe tot buletinul
    nr_crt = [r['nr_crt'] for r in randuri if r.get('nr_crt') is not None]
    tiparit = None
    if metoda == 'MT':
        if len(nr_crt) != len(randuri) or nr_crt != list(range(1, len(randuri) + 1)):
            motive.append('nr_crt_discontinuu')
        else:
            tiparit = len(randuri)
    # ultima pagină: marcajul de final de tabel (rândul cu „****”) în cel puțin un cititor
    if not anexe[-1].get('marcaj_final'):
        motive.append('fara_marcaj_final')
    if not randuri:
        motive.append('niciun_rand')
    sigur = not motive and all(p['stare'] == 'local_sigur' for p in pagini_stare)
    return {
        'metoda': METODA_ERP.get(metoda) if metoda else None, 'metoda_document': metoda,
        'numar': g['raport'], 'data': data, 'laborator': laborator, 'pagini': pagini, 'pagini_anexa': [a['pagina'] for a in anexe],
        'stare': 'local_sigur' if sigur else 'ai_necesar',
        'motive': motive + ['pagina_%d:%s' % (p['pagina'], m) for p in pagini_stare for m in p['motive']],
        'info': info + ['pagina_%d:%s' % (p['pagina'], m) for p in pagini_stare for m in p['info']],
        'nr_randuri_tiparit': tiparit, 'randuri': randuri, 'incerte': incerte, 'pagini_stare': pagini_stare,
        'pdf': None, 'pdf_sursa': nume_pdf,
    }


# ── PAUT ↔ PM ────────────────────────────────────────────────────────────
def verifica_paut_pm(buletine):
    """Fiecare sudură trebuie să apară și în PA-UT și în PM. Diferența normală: sudura respinsă la PA-UT apare de două ori
    (respinsă + refacerea „R”), iar la PM doar refacerea. Se raportează: sudurile doar într-o metodă, respinsele fără „R” acceptat."""
    pe_metoda = {'PA-UT': {}, 'PM': {}}
    for b in buletine:
        if b['metoda'] not in pe_metoda:
            continue
        for r in b['randuri']:
            if not r.get('cod'):
                continue
            pe_metoda[b['metoda']].setdefault(r['cod'], []).append({'refacuta': r['refacuta'], 'remediere': int(r.get('remediere') or (1 if r['refacuta'] else 0)),
                                                                  'rezultat': r['rezultat'], 'data': r['data_inspectie'], 'numar': b['numar']})
    paut, pm = pe_metoda['PA-UT'], pe_metoda['PM']
    respinse = []
    for met, h in pe_metoda.items():
        for cod, lst in h.items():
            # ultimul rezultat: data inspecției, apoi remedierea mai mare (R2 după R, R după original) — aceeași ordine ca §22 în ecran
            ultim = sorted(lst, key=lambda x: (x['data'] or '', x['remediere']))[-1]
            if ultim['rezultat'] != 'acceptat':
                respinse.append({'metoda': met, 'cod': cod})
    refaceri = sorted({c for h in pe_metoda.values() for c, lst in h.items() if any(x['refacuta'] for x in lst)}, key=_ord_cod)
    are_ambele = bool(paut) and bool(pm)
    return {
        'aplicabil': are_ambele,
        'suduri_paut': len(paut), 'suduri_pm': len(pm),
        'doar_paut': sorted(set(paut) - set(pm), key=_ord_cod) if are_ambele else [],
        'doar_pm': sorted(set(pm) - set(paut), key=_ord_cod) if are_ambele else [],
        'respinse_fara_refacere_acceptata': sorted(respinse, key=lambda x: (_ord_cod(x['cod']), x['metoda'])),
        'refaceri': refaceri,
        'ok': are_ambele and set(paut) == set(pm) and not respinse,
    }


def _ord_cod(c):
    m = re.match(r'^T(\d+)S(\d+)(.*)$', c or '')
    return (int(m.group(1)), int(m.group(2)), m.group(3)) if m else (10 ** 9, 0, c or '')


# ── tronsonul ────────────────────────────────────────────────────────────
def sha256_fisier(cale):
    h = hashlib.sha256()
    with open(cale, 'rb') as f:
        for bucata in iter(lambda: f.read(1 << 20), b''):
            h.update(bucata)
    return h.hexdigest()


def extrage_tronson(dirs_citire, tronson_cod, tronson_nr, acum=None):
    fisiere = [extrage_pdf(d, tronson_nr) for d in dirs_citire]
    toate = [b for f in fisiere for b in f['buletine']]
    rez = {
        'fisiere': len(fisiere), 'buletine': len(toate),
        'local_sigur': sum(1 for b in toate if b['stare'] == 'local_sigur'),
        'ai_necesar': sum(1 for b in toate if b['stare'] != 'local_sigur'),
        'randuri': sum(len(b['randuri']) for b in toate),
        'pagini_anexa': sum(len(b['pagini_stare']) for b in toate),
        'pagini_anexa_sigure': sum(1 for b in toate for p in b['pagini_stare'] if p['stare'] == 'local_sigur'),
    }
    return {
        'format': FORMAT, 'versiune': 1,
        'extractor': {'nume': 'scripts/ctc/ndt_import', 'versiune': VERSIUNE},
        'generat_la': (acum or _dt.datetime.now(_dt.timezone.utc)).isoformat(timespec='seconds'),
        'tronson': {'cod': tronson_cod, 'nr': tronson_nr},
        'fisiere': fisiere,
        'verificare_tronson': verifica_paut_pm(toate),
        'rezumat': rez,
    }
