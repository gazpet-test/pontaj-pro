"""Asamblarea textului pe document dintr-o rulare de laborator (pasul (2a), decizia chatului 20.10; înainte în ocrlab_tmp/rt_text_conv.py).
Reguli: (1) o bandă intră în text DOAR din citirea ei VALIDĂ (result.json ok = true și raw_sha256 = raw.txt): LightOn întâi, apoi MinerU;
o bandă oprită de gardă (ok = false, ex. buclă) nu intră niciodată, rămâne marcată „necitită”; (2) tabelele HTML se convertesc determinist
în rânduri „| celula | … |” (compare.segments + reconcile.render, aceleași funcții ca pipeline-ul) ÎNAINTE de lipirea benzilor
(reconcile.join_bands); (3) „nr. crt. + simbol” lipite în prima celulă se despart; (4) tabelele cu o singură coloană devin linii de text.
Paginile cu text nativ (> 50 de caractere) iau textul nativ. Fără rețea, fără modele, fără BD."""
import hashlib, json, pathlib, re

from .aliniere import marcaj, semnale_citire
from .banda_goala import e_gol
from .compare import segments
from .reconcile import join_bands, render

PRAG_NATIV = 50
CITITORI = ('lighton', 'mineru')
# „| 001 RPCXA04 | M.C. | 70.200 |” -> „| 001 | RPCXA04 | …”; codul acceptă „%” (lecția: parserul pierdea codurile cu „%”, F3 1654 = 804, nu 772)
NR_COD = re.compile(r'^\s*(\d{1,4})\s+([A-Z0-9][A-Z0-9%]*[0-9][A-Z0-9%]*)\s*$')
MARCAJ_NECITITA = '[BANDĂ NECITITĂ %s: fără citire validă la ambii cititori]'
MARCAJ_GOL = '[BANDĂ GOALĂ DE VERIFICAT %s: niciun text citit; se verifică imaginea benzii]'
# Cusătura dintre două benzi cu text pe care n-o lipește nici regula rând cu rând, nici suprapunerea pe cuvinte (21.12.2026, Drobeta d2121):
# benzile se pun una după alta, cu marcajul vizibil între ele (înainte: toată pagina se lipea brut, iar paragrafele de la limită apăreau de
# două ori fără niciun semn — la extragerea cerințelor = cerințe duble).
MARCAJ_CUSATURA = '[CUSĂTURĂ NESIGURĂ între %s și %s: rândurile de la limita benzilor pot apărea de două ori]'
MIN_TOKENI_CUSATURA = 8      # ca join_bands: cel puțin 8 tokeni de conținut în suprapunere („|” nu se numără)
MAX_TOKENI_CUSATURA = 400    # suprapunerea benzilor = 1-3 rânduri de cerneală; peste atât nu mai e o suprapunere de bandă


def fara_tabele_o_coloana(segs):
    """O „tabelă” cu o singură coloană (LightOn redă uneori o listă monospațiată ca <table>) se scrie ca linii de text, fără „|”:
    altfel o continuare de denumire („2405”) devine un nr. crt. fals."""
    return [('text', '\n'.join(r[0] if r else '' for r in v)) if k == 'table' and all(len(r) <= 1 for r in v) else (k, v) for k, v in segs]


# context de deviz pe același rând, independent de numere: o celulă care e EXACT o unitate de măsură sau începe cu „Cantitate=”
UM_CELULA = re.compile(r'^\s*(?:\[\s*\d+\]\s*)?(?:M\.?C\.?|M\.?P\.?|M\.?L\.?|M|MC|MP|ML|KG|TO|TONA|T|BUC\.?|SET|ORE|L|KM|ORA)\s*$', re.I)
CANTITATE_ETICHETA = re.compile(r'^\s*Cantitate\s*=', re.I)


def desparte_nr_cod_tabel(rows):
    """„nr. crt. + simbol” lipite în prima celulă se despart DOAR cu un indiciu de deviz independent de numere (Jakarinos #906 r3):
    (c) nr. scris cu zerouri în față („007”), sau (d) pe același rând o celulă e exact o UM („M.C.”, „BUC.”, „TONA”, „[ 1] M”)
    ori începe cu „Cantitate=”. Consecutivitatea / anii nu contează: „| 2024 ABC1 | Raport anual 2023 |” rămâne neschimbat."""
    out = []
    for r in rows:
        m = NR_COD.match(r[0]) if r else None
        if m and ((len(m.group(1)) >= 2 and m.group(1).startswith('0'))
                  or any(UM_CELULA.match(c) or CANTITATE_ETICHETA.match(c) for c in r[1:])):
            r = [m.group(1), m.group(2)] + list(r[1:])
        out.append(r)
    return out


def desparte_nr_cod(segs):
    return [(k, desparte_nr_cod_tabel(v)) if k == 'table' else (k, v) for k, v in segs]


def _citiri(banda_dir):
    """[(cititor, raw, res)] cu result.json lizibil și raw_sha256 OBLIGATORIU egal cu sha256(raw.txt), în ordinea CITITORI."""
    out = []
    for c in CITITORI:
        r, f = banda_dir / c / 'result.json', banda_dir / c / 'raw.txt'
        if not (r.exists() and f.exists()): continue
        try: res = json.loads(r.read_text(encoding='utf-8'))
        except ValueError: continue
        if not isinstance(res, dict): continue
        try: raw = f.read_bytes().decode('utf-8')
        except UnicodeDecodeError:
            if res.get('ok') is True: raise  # ca pe main: o citire „validă” nedecodabilă e defect, nu se sare
            continue
        if res.get('raw_sha256') != hashlib.sha256(raw.encode()).hexdigest(): continue
        out.append((c, raw, res))
    return out


def citire_valida(banda_dir):
    """(cititor, raw) din prima citire validă, sau (None, None). Validă = result.json cu ok = true și raw_sha256 OBLIGATORIU, egal cu
    sha256(raw.txt): lipsă / null / nepotrivire = citire neverificată, se trece la următorul cititor (Jakarinos #906 P1)."""
    for c, raw, res in _citiri(banda_dir):
        if res.get('ok') is True: return c, raw
    return None, None


def goale_de_verificat(banda_dir):
    """Cititorii cu ieșire goală marcată (banda_goala.e_gol, ok = false): banda e la om, oricât de albă ar părea."""
    return [c for c, raw, res in _citiri(banda_dir) if e_gol(raw, res)]


def text_banda(raw):
    return render(desparte_nr_cod(fara_tabele_o_coloana(segments(raw))))


def avertismente_aliniere(bid, d, cititor_text, pagina, st):
    """Etichete / valori decalate (aliniere.semnale_citire) pe TOATE citirile valide ale benzii (ok = true și raw_sha256 corect), nu
    doar pe cea folosită în text (Jakarinos r1 P2): aceleași segmente ca în comparație, deci aceleași semnale ca în dezacorduri.jsonl.
    Întoarce textele avertismentelor; numără în st (cu proveniența: banda, cititorul, segmentul, dacă textul paginii e al lui)."""
    out = []
    for c, raw, res in _citiri(d):
        if res.get('ok') is not True: continue
        segs = segments(raw)
        for si, det in semnale_citire(segs):
            out.append(marcaj(det, segs[si][1], pagina, bid, c, cititor_text, si))
            st['aliniere_de_verificat'] += 1
            st['lista_aliniere'].append({'banda': bid, 'cititor': c, 'segment': si, 'semnal': det['semnal'], 'k': det['k'],
                                         'in_text': c == cititor_text})
    return out


def _e_marcaj_banda(t):
    return t.startswith(('[BANDĂ NECITITĂ ', '[BANDĂ GOALĂ DE VERIFICAT '))


def lipeste_cuvinte(a, b, min_tokeni=MIN_TOKENI_CUSATURA, max_tokeni=MAX_TOKENI_CUSATURA, nu_numara=frozenset({'|'})):
    """Cusătura când cititorul a refăcut altfel rândurile paragrafului de la limită (Drobeta d2121: banda de sus se termina cu
    „Instrucțiunile … adică”, iar banda de jos începea cu același paragraf, întreg, pe un singur rând): cei mai mulți k tokeni de la
    SFÂRȘITUL benzii A egali (aceeași normalizare ca join_bands: tokenii compare.TOKEN, ș/ş unificate) cu primii k tokeni ai benzii B,
    cu cel puțin min_tokeni tokeni de conținut și k <= max_tokeni. Rezultatul = A întreagă + restul lui B de după al k-lea token
    (paragraful continuă pe rândul lui A). None = nicio suprapunere sigură."""
    from .compare import TOKEN, norm_word
    ta = [norm_word(t) for t in TOKEN.findall(a)]
    mb = list(TOKEN.finditer(b)); tb = [norm_word(m.group(0)) for m in mb]
    for k in range(min(len(ta), len(tb), max_tokeni), 0, -1):
        if sum(1 for t in tb[:k] if t not in nu_numara) < min_tokeni:
            return None  # k scade: nici suprapunerile mai scurte nu mai ajung la prag
        if ta[-k:] == tb[:k]:
            return a + b[mb[k - 1].end():]
    return None


def lipeste_benzi(tx, ids, st):
    """Textele benzilor unei pagini, lipite CUSĂTURĂ CU CUSĂTURĂ (înainte: o singură cusătură eșuată arunca lipirea întregii pagini și
    toate suprapunerile apăreau de două ori). Pe fiecare cusătură: (1) regula rând cu rând (reconcile.join_bands, neschimbată);
    (2) suprapunerea pe tokeni cu rândurile refăcute (lipeste_cuvinte); (3) altfel benzile una după alta + MARCAJ_CUSATURA vizibil.
    O cusătură lângă un marcaj de bandă (necitită / goală de verificat) nu se coase: marcajul spune deja ce lipsește.
    st['cusaturi_nesigure'] numără PAGINILE cu cel puțin o cusătură nesigură (ca înainte); detaliul pe cusătură în lista_cusaturi_*."""
    out, nesigura = tx[0], False
    for k in range(1, len(tx)):
        t = tx[k]
        if _e_marcaj_banda(out.rsplit('\n', 1)[-1]) or _e_marcaj_banda(t):
            out, nesigura = out + '\n' + t, True
            continue
        j = join_bands([out, t], [], nu_numara=frozenset({'|'}))
        if j is None:
            j = lipeste_cuvinte(out, t)
            if j is not None:
                st['cusaturi_cuvinte'] = st.get('cusaturi_cuvinte', 0) + 1
                st.setdefault('lista_cusaturi_cuvinte', []).append(ids[k])
        if j is None:
            nesigura = True
            st.setdefault('lista_cusaturi_nesigure', []).append(ids[k])
            j = out + '\n' + MARCAJ_CUSATURA % (ids[k - 1], ids[k]) + '\n' + t
        out = j
    if nesigura: st['cusaturi_nesigure'] += 1
    return out


def asambleaza_pagina(benzi_dirs, st, pagina=None, texte_benzi=None):
    """Benzile unei pagini OCR (în ordine) -> text. Tabelele sunt deja rânduri „| … |” când ajung la join_bands.
    Bandă cu ieșire goală la un cititor: numărată în benzi_goale_de_verificat; dacă niciun cititor n-are citire validă, în text intră
    marcajul „BANDĂ GOALĂ DE VERIFICAT” (nu se sare tăcut), altfel textul celuilalt cititor, ca fallback-ul de până acum.
    Tabelele cu etichete / valori decalate (orice citire validă): avertismentul + propunerea se pun la ÎNCEPUTUL paginii, DUPĂ
    cusătură — join_bands vede textele benzilor exact ca înainte (Jakarinos r1 P2: un marcaj în bandă strica suprapunerea).
    texte_benzi = {banda: text} (arbitraj.reconciliaza, 09.12.2026): textul benzii refăcut din citirea LightOn + deciziile Claude;
    se folosește DOAR când textul benzii ar veni din LightOn (baza reconcilierii). Fără el: exact ca înainte."""
    tx = []; avert = []
    for bid, d in benzi_dirs:
        c, raw = citire_valida(d)
        if goale_de_verificat(d): st['benzi_goale_de_verificat'] += 1; st['lista_goale_de_verificat'].append(bid)
        if raw is None:
            if goale_de_verificat(d): tx.append(MARCAJ_GOL % bid); continue
            st['benzi_necitite'] += 1; st['lista_necitite'].append(bid); tx.append(MARCAJ_NECITITA % bid); continue
        if c == 'mineru': st['benzi_din_mineru'] += 1; st['lista_din_mineru'].append(bid)
        if texte_benzi is not None: st.setdefault('cititor_benzi', {})[bid] = c  # proveniența fiecărei benzi în textul final
        avert += avertismente_aliniere(bid, d, c, pagina, st)
        if texte_benzi and c == 'lighton' and bid in texte_benzi:
            tx.append(texte_benzi[bid])
            st.setdefault('benzi_inlocuite', []).append(bid)  # dovada folosirii (arbitraj.reconciliaza)
        else:
            tx.append(text_banda(raw))
    if not tx: return ''
    t = lipeste_benzi(tx, [bid for bid, _ in benzi_dirs], st)
    if '<td' in t.lower() or '<tr' in t.lower(): st['html_ramas'] += 1
    return '\n\n'.join(avert + [t]) if avert else t


def stare_noua():
    return {'native': 0, 'ocr': 0, 'cusaturi_nesigure': 0, 'html_ramas': 0, 'benzi_necitite': 0, 'lista_necitite': [],
            'benzi_din_mineru': 0, 'lista_din_mineru': [], 'benzi_goale_de_verificat': 0, 'lista_goale_de_verificat': [],
            'aliniere_de_verificat': 0, 'lista_aliniere': []}


def asambleaza_document(rulare_dir, doc, pagini_native=None, texte_benzi=None):
    """rulare_dir/<doc>/plan.json + rulare_dir/pdf/<doc>.pdf -> (text, statistici). pagini_native = {n: text} doar pentru teste
    (altfel textul nativ se citește cu PyMuPDF). texte_benzi: vezi asambleaza_pagina (textul final după arbitraj)."""
    rd = pathlib.Path(rulare_dir); plan = json.loads((rd / doc / 'plan.json').read_text(encoding='utf-8')); benzi = {}
    for b in plan['bands']: benzi.setdefault(b['page'], []).append(b)
    if pagini_native is None:
        import fitz
        with fitz.open(rd / 'pdf' / (doc + '.pdf')) as pdf: pagini_native = {n: pdf[n - 1].get_text() for n in range(1, pdf.page_count + 1)}
    st = stare_noua(); parti = []
    for n in sorted(pagini_native):
        nativ = (pagini_native[n] or '').strip()
        if len(nativ) > PRAG_NATIV:
            t = nativ; st['native'] += 1
            if texte_benzi is not None: st.setdefault('lista_pagini_native', []).append(n)  # doar pentru textul final (arbitraj)
        else:
            t = asambleaza_pagina([(b['id'], rd / doc / ('page%04d' % n) / b['id']) for b in sorted(benzi.get(n, []), key=lambda b: b['index'])], st, n, texte_benzi)
            st['ocr'] += 1
        parti.append('⟦PAGINA %d⟧\n%s' % (n, t.strip('\n')))
    text = '\n\n'.join(parti)
    return text, dict(st, pagini=len(pagini_native), caractere=len(text), sha256=hashlib.sha256(text.encode('utf-8')).hexdigest())


def text_conv(rulare_dir, documente):
    """Scrie <rulare>/text_conv/<doc>.txt (UTF-8, LF) + manifest.json; întoarce manifestul."""
    out = pathlib.Path(rulare_dir) / 'text_conv'; out.mkdir(exist_ok=True); rez = {}
    for k in documente:
        text, st = asambleaza_document(rulare_dir, k)
        (out / (k + '.txt')).write_text(text, encoding='utf-8', newline='\n'); rez[k] = st
    (out / 'manifest.json').write_text(json.dumps(rez, ensure_ascii=False, indent=1), encoding='utf-8')
    return rez
