"""Zona unui dezacord, regasita in citirea ORICARUI cititor (nou sau vechi), si masurile pe zona.

Zona = fragmentul pe care LightOn-2 si MinerU-Pro l-au citit diferit (dezacorduri.jsonl). Un cititor nou citeste TOATA banda;
ca sa comparam aceeasi bucata de text, zona se decupeaza din citirea lui intre doua ANCORE DE CONSENS: tokenii pe care cei doi
cititori actuali i-au citit identic, lipiti de zona (sus = sufixul celor dinainte, jos = prefixul celor de dupa). Ancora trebuie
sa apara O SINGURA DATA in citirea noua; altfel zona e „nelocalizata” (numarata ca esec, nu ascunsa).

Randurile de tabel se regasesc prin alinierea randurilor (aceeasi functie ca pipeline-ul: compare.match_rows) fata de randul
cititorului de referinta. Tokenizarea, segmentele si normalizarea vin NESCHIMBATE din ocr_local.compare.

Autoverificare (L25): pe zonele „ales_lighton” extragerea din citirea LightOn trebuie sa dea exact textul ales (la fel MinerU);
evalueaza.py o raporteaza separat - daca nu e 100%, extragerea are o problema si cifrele bancului nu sunt de incredere."""
import difflib
import re

from ocr_local.compare import (CEDILLA, NUMBER, TABLE_MARK, TOKEN, cell_key, compare_band, flat_text, match_rows,
                               norm_word, segments, table_rows, tokens)

ANCORA_MIN = 3     # tokeni; mai putin doar cand consensul dintre doua dezacorduri e mai scurt
ANCORA_MAX = 16
DIACRITICE = frozenset('ăâîșțşţĂÂÎȘȚŞŢ')
CHIRILIC = re.compile('[%s-%s]' % (chr(0x0400), chr(0x04FF)))  # blocul chirilic (rusa la documentele din Moldova)
CAMPURI_ITEM = ('tip', 'citire_lighton', 'citire_mineru', 'pozitie')
LEV_MAX_CELULE = 25_000_000  # peste: distanta aproximata (marcata), nu blocam rularea


# ---------- normalizari (doar pentru comparare; textul citit ramane literal) ----------
def ws(s): return ' '.join((s or '').split())
def sedila(s): return (s or '').translate(CEDILLA)
def fara_spatii(s): return ''.join(sedila(s).split())
def numere(s): return [t for t in TOKEN.findall(s or '') if NUMBER.match(t)]
def are_cifre(s): return any(ch.isdigit() for ch in (s or ''))
def are_diacritice(s): return any(ch in DIACRITICE for ch in (s or ''))
def are_chirilic(s): return bool(CHIRILIC.search(s or ''))
def nr_diacritice(s): return sum(1 for ch in (s or '') if ch in DIACRITICE)


def taie_coada(celule):
    """Celulele goale de la COADA randului nu poarta informatie (LightOn le scrie, MinerU nu) - ca regula A din compare."""
    c = list(celule or [])
    while c and not c[-1].strip(): c.pop()
    return c


def cheie_rand(celule): return [cell_key(c) for c in taie_coada(celule)]
def text_rand(celule): return ' | '.join(ws(c) for c in taie_coada(celule))


# ---------- forma de comparatie a benzii (identica cu compare_band) ----------
def forma_comparatie(raw_l, raw_m):
    """Segmentele LightOn / MinerU exact ca in compare_band: aplatizate doar cand un cititor vede tabel si celalalt nu."""
    sa, sb = segments(raw_l), segments(raw_m)
    na = sum(1 for k, _ in sa if k == 'table'); nb = sum(1 for k, _ in sb if k == 'table')
    if (na > 0) != (nb > 0): return flat_text(sa), flat_text(sb), True
    return sa, sb, False


def itemi_refacuti(band, raw_l, res_l, raw_m, res_m):
    """Dezacordurile refacute cu codul de AZI din citirile de pe disc: {id: item}. Un item din dezacorduri.jsonl se evalueaza doar
    daca refacerea il da identic (tip, citiri, pozitie); altfel pozitiile nu mai corespund si zona e exclusa, numarata."""
    _, its = compare_band(band, raw_l, res_l, raw_m, res_m)
    return {it['id']: it for it in its}


def acelasi_item(vechi, nou):
    return nou is not None and all(vechi.get(k) == nou.get(k) for k in CAMPURI_ITEM)


def flux(raw):
    """Citirea unui cititor ca flux de text aplatizat (tabelele = randuri de celule separate prin spatiu): (text, tokeni, chei)."""
    segs = flat_text(segments(raw or ''))
    tl = tokens(segs)
    return segs[0][1], tl, [norm_word(t[0]) for t in tl]


# ---------- localizarea zonei text ----------
def _pozitii(flux_chei, frag):
    n = len(frag)
    if not n: return []
    f0 = frag[0]
    return [i for i in range(len(flux_chei) - n + 1) if flux_chei[i] == f0 and flux_chei[i:i + n] == frag]


def ancora(flux_chei, run, sens):
    """Cea mai scurta bucata din `run` lipita de zona (sens < 0: sufixul, sens > 0: prefixul), UNICA in fluxul cititorului.
    Intoarce ((pozitie, lungime), 'unica') sau (None, 'negasita' | 'neunica' | 'gol')."""
    if not run: return None, 'gol'
    for n in range(min(ANCORA_MIN, len(run)), min(len(run), ANCORA_MAX) + 1):
        a = run[-n:] if sens < 0 else run[:n]
        p = _pozitii(flux_chei, a)
        if len(p) == 1: return (p[0], n), 'unica'
        if not p: return None, 'negasita'  # mai lunga nu poate aparea daca cea scurta lipseste
    return None, 'neunica'


def ancore_consens(item, alte, sa):
    """Run-urile de consens de langa zona, in tokenii LightOn din forma de comparatie: (run_sus, run_jos, motiv | None).
    `alte` = intervalele LightOn [x1, x2) ale CELORLALTE dezacorduri text din banda (consensul se opreste la ele).
    Un run gol la marginea benzii = margine (ancora = inceputul / sfarsitul citirii); gol in rest = nelocalizabil.
    Marcajul ⟦tabel⟧ nu exista in fluxul aplatizat: run-ul se taie la el (ancora nu trece peste un tabel)."""
    ka = [norm_word(t[0]) for t in tokens(sa)]
    a1, a2 = item['pozitie']['lighton']
    st = max([x2 for x1, x2 in alte if x2 <= a1] + [0])
    dr = min([x1 for x1, x2 in alte if x1 >= a2] + [len(ka)])
    sus, jos = ka[st:a1], ka[a2:dr]
    taiat_sus = TABLE_MARK in sus; taiat_jos = TABLE_MARK in jos
    if taiat_sus: sus = sus[len(sus) - sus[::-1].index(TABLE_MARK):]
    if taiat_jos: jos = jos[:jos.index(TABLE_MARK)]
    if not sus and a1 > 0: return None, None, 'ancora_sus_' + ('tabel' if taiat_sus else 'lipsa')
    if not jos and a2 < len(ka): return None, None, 'ancora_jos_' + ('tabel' if taiat_jos else 'lipsa')
    return sus, jos, None


def zona_text(run_sus, run_jos, flux_nou):
    """Fragmentul LITERAL din citire dintre ancore: (text, 'ok') sau (None, motiv). Run gol = margine."""
    text, tl, kn = flux_nou
    if run_sus:
        a, st = ancora(kn, run_sus, -1)
        if a is None: return None, 'ancora_sus_' + st
        inc = a[0] + a[1]
    else: inc = 0
    if run_jos:
        b, sj = ancora(kn, run_jos, +1)
        if b is None: return None, 'ancora_jos_' + sj
        sf = b[0]
    else: sf = len(kn)
    if inc > sf: return None, 'ordine_ancore'
    if inc == sf: return '', 'ok'
    return text[tl[inc][2]:tl[sf - 1][3]], 'ok'


# ---------- localizarea randului de tabel ----------
def zona_rand(item, sa, sb, raw_nou):
    """Randul din citirea noua aliniat (compare.match_rows) cu randul cititorului de referinta (LightOn daca il are, altfel MinerU).
    (celule, 'ok') sau (None, motiv)."""
    poz = item.get('pozitie') or {}
    ref = 'lighton' if poz.get('lighton') else 'mineru'
    if not poz.get(ref): return None, 'fara_pozitie'
    rows_ref = table_rows(sa if ref == 'lighton' else sb)
    si, ri = poz[ref]
    idx = next((k for k, r in enumerate(rows_ref) if r[0] == si and r[1] == ri), None)
    if idx is None: return None, 'rand_referinta_negasit'
    rn = table_rows(segments(raw_nou or ''))
    if not rn: return None, 'fara_tabel'
    for i, j, _ in match_rows(rows_ref, rn):
        if i == idx: return (list(rn[j][2]), 'ok') if j is not None else (None, 'rand_nelocalizat')
    return None, 'rand_nelocalizat'


def randuri_chei(raw):
    return [cheie_rand(r[2]) for r in table_rows(segments(raw or ''))]


# ---------- masuri ----------
def lev(a, b):
    """Distanta Levenshtein pe caractere; (distanta, aproximat)."""
    if a == b: return 0, False
    if not a or not b: return max(len(a), len(b)), False
    if len(a) * len(b) > LEV_MAX_CELULE:
        r = difflib.SequenceMatcher(None, a, b, autojunk=False).ratio()
        return round((1 - r) * max(len(a), len(b))), True
    prev = list(range(len(b) + 1))
    for i, ca in enumerate(a, 1):
        cur = [i] + [0] * len(b)
        for j, cb in enumerate(b, 1):
            cur[j] = min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (ca != cb))
        prev = cur
    return prev[-1], False


def diacritice_pastrate(adevar, citit):
    """(pastrate, total): diacriticele din adevar (ș = ş unificate) regasite pe pozitia lor in citire (blocurile egale difflib).
    None daca adevarul nu are diacritice."""
    a, c = sedila(adevar), sedila(citit or '')
    tot = nr_diacritice(a)
    if not tot: return None
    m = 0
    for bl in difflib.SequenceMatcher(None, a, c, autojunk=False).get_matching_blocks():
        m += nr_diacritice(a[bl.a:bl.a + bl.size])
    return [m, tot]


def diacritice_in_plus(adevar, citit):
    """Diacritice puse de cititor unde adevarul are litera simpla (ex. „JUDETUL” tiparit fara diacritice, citit „JUDEȚUL”)."""
    a, c = sedila(adevar), sedila(citit or '')
    n = 0
    for op, a1, a2, b1, b2 in difflib.SequenceMatcher(None, a, c, autojunk=False).get_opcodes():
        if op == 'replace': n += sum(1 for x, y in zip(a[a1:a2], c[b1:b2]) if y in DIACRITICE and x not in DIACRITICE)
    return n


def scor_text(adevar, citit):
    """Masurile unei zone text. citit None = nelocalizata (esec, CER 1)."""
    a = ws(adevar)
    if citit is None:
        d = diacritice_pastrate(a, '')
        return {'localizat': False, 'exact': False, 'exact_norm': False, 'cer': 1.0, 'cifre_egale': False,
                'diacritice': [0, d[1]] if d else None, 'diacritice_in_plus': 0}
    c = ws(citit); dist, aprox = lev(a, c)
    r = {'localizat': True, 'exact': a == c, 'exact_norm': fara_spatii(a) == fara_spatii(c),
         'cer': min(1.0, dist / max(1, len(a))) if a else (0.0 if not c else 1.0), 'dist': dist,
         'cifre_egale': numere(a) == numere(c), 'diacritice': diacritice_pastrate(a, c),
         'diacritice_in_plus': diacritice_in_plus(a, c)}
    if aprox: r['dist_aproximata'] = True
    return r


def scor_rand(adevar, citit):
    """Masurile unui rand de tabel (liste de celule). citit None = nelocalizat."""
    at = text_rand(adevar)
    if citit is None:
        d = diacritice_pastrate(at, '')
        return {'localizat': False, 'exact': False, 'exact_norm': False, 'continut': False, 'cer': 1.0, 'cifre_egale': False,
                'diacritice': [0, d[1]] if d else None, 'diacritice_in_plus': 0}
    ct = text_rand(citit); dist, aprox = lev(at, ct)
    plin = lambda r: [cell_key(x) for x in r if x.strip()]
    r = {'localizat': True, 'exact': [ws(x) for x in taie_coada(adevar)] == [ws(x) for x in taie_coada(citit)],
         'exact_norm': cheie_rand(adevar) == cheie_rand(citit), 'continut': plin(adevar) == plin(citit),
         'cer': min(1.0, dist / max(1, len(at))) if at else (0.0 if not ct else 1.0), 'dist': dist,
         'cifre_egale': numere(at) == numere(ct), 'diacritice': diacritice_pastrate(at, ct),
         'diacritice_in_plus': diacritice_in_plus(at, ct)}
    if aprox: r['dist_aproximata'] = True
    return r


def scor_rand_absent(rand_fals, raw_nou):
    """Adevarul: randul NU exista (l-a inventat / dublat un cititor). Corect = randul fals nu apare exact in citirea noua."""
    ok = cheie_rand(rand_fals) not in randuri_chei(raw_nou)
    return {'localizat': True, 'exact': ok, 'exact_norm': ok, 'continut': ok, 'cer': 0.0 if ok else 1.0, 'cifre_egale': ok,
            'diacritice': None, 'diacritice_in_plus': 0, 'rand_absent': True}


def consens_pastrat(raw_l, raw_m, raw_nou):
    """Pe toata banda: cati tokeni de CONSENS (LightOn = MinerU) regaseste cititorul nou, in ordine (difflib).
    Masoara cate dezacorduri NOI ar aparea fata de textul azi acceptat automat. (pastrati, total, pastrati_cifre, total_cifre)."""
    ka = flux(raw_l)[2]; kb = flux(raw_m)[2]; kn = flux(raw_nou)[2]
    cons = []
    for op, a1, a2, _, _ in difflib.SequenceMatcher(None, ka, kb, autojunk=False).get_opcodes():
        if op == 'equal': cons += ka[a1:a2]
    m = mc = 0
    for bl in difflib.SequenceMatcher(None, cons, kn, autojunk=False).get_matching_blocks():
        seg = cons[bl.a:bl.a + bl.size]; m += len(seg); mc += sum(1 for t in seg if NUMBER.match(t))
    return [m, len(cons), mc, sum(1 for t in cons if NUMBER.match(t))]
