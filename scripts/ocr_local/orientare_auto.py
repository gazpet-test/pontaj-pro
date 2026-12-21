"""Orientarea AUTOMATĂ a paginilor scanate (decizia owner-ului 21.12.2026, Q2 = C), pentru drumul implicit ERP -> coada locală.
Refolosește ce exista (raportul F2): `geometry.orientation` dă AXA rândurilor (perechea 0/180 sau 90/270, din proiecții), iar direcția
textului nativ (`dir` din PyMuPDF, ca în laboratorul Răcari, docs/ocrlab/racari_noapte/racari_orientari.py) decide paginile cu strat de
text. Golul pe care nu-l acoperea nimic — sus / jos pe un SCAN (0 față de 180, 90 față de 270; modelele citesc bine și textul întors,
deci scorul pe cuvinte nu ajută, raportul Răcari 16.10) — îl închide `asimetrie_profil`: într-un rând de text latin, cerneala de DEASUPRA
benzii centrale (x-height: majuscule, b d f h k l t, căciulile ă â î) e mai multă decât cea de DEDESUBT (g j p q y, virgula lui ș ț).
Pe o pagină întoarsă raportul se inversează. Pragul e calibrat pe pagini reale (docs/PIPELINE_CITIRE_DOCUMENTE.md, §2.10).

Regula casei rămâne: NU se ghicește. O pagină se rotește doar dacă semnalul trece pragul pe destule rânduri; altfel rămâne
`orientare_nerezolvata` în plan (pagină necitită în ERP; plasa: Claude pe documentele critice, apoi omul). Direcția nativă și cerneala,
când răspund amândouă și nu se potrivesc = nerezolvată. Fără rețea, fără modele, doar CPU. Măsurarea e Python simplu pe profilul
rândurilor (testată și calibrată fără numpy); PIL doar pentru profil, numpy doar în geometry.orientation (existent)."""
import collections

VERSIUNE = 'orientare-auto-v1'
PRAG_ASIMETRIE = 1.35     # raportul deasupra / dedesubt (sau inversul) de la care pagina se decide (sub prag = nerezolvat -> om; cazurile in test_orientare_auto.py)
MIN_RANDURI = 8           # rânduri de text măsurate pe pagină; sub atât = nedecis
MIN_CARACTERE_NATIVE = 200
DOMINANTA_NATIVA = 0.8    # direcția nativă majoritară: cel puțin 80% din caractere
PRAG_CERNEALA = 160       # gri sub atât = cerneală
PRAG_RAND = 0.004         # fracțiunea de cerneală de la care un rând de pixeli face parte dintr-un rând de text
LINIE_TABEL = 0.5         # rândurile de pixeli peste atât = linii de tabel / chenare, nu text
LINIE_VERTICALA = 0.3     # coloanele de pixeli cu cerneală pe peste 30% din înălțime = linii verticale de tabel / chenare


def coloane_linii(col):
    """Indicii coloanelor de pixeli care sunt linii verticale (fracțiunea de cerneală pe coloană > LINIE_VERTICALA). Calibrarea
    (Drobeta d2106 p. 109, tabel de tronsoane): fără scoaterea lor, fiecare rând de pixeli din tabel avea cerneală și euristica
    măsura spațiul din celule, nu literele (pagina dreaptă ieșea „întoarsă”)."""
    return [x for x, v in enumerate(col) if v > LINIE_VERTICALA]


def profil(image):
    """Fracțiunea de cerneală pe fiecare rând de pixeli (rândurile de text ORIZONTALE), FĂRĂ liniile verticale de tabel. Doar PIL:
    imaginea alb-negru, coloanele-linie albite, apoi mediată pe lățime (BOX) = media fiecărui rând."""
    from PIL import Image, ImageDraw
    g = image.convert('L')
    bw = g.point(lambda v: 255 if v < PRAG_CERNEALA else 0)
    col = [v / 255.0 for v in bw.resize((g.width, 1), Image.Resampling.BOX).getdata()]
    linii = coloane_linii(col)
    if linii:
        d = ImageDraw.Draw(bw)
        for x in linii:
            d.line([(x, 0), (x, g.height - 1)], fill=0)
    rand = bw.resize((1, g.height), Image.Resampling.BOX)
    return [v / 255.0 for v in rand.getdata()]


def asimetrie_profil(prof):
    """(raport deasupra/dedesubt, rânduri măsurate) pe profilul rândurilor. Raport > 1 = cerneala de deasupra benzii centrale a
    rândurilor de text e mai multă (pagina dreaptă); < 1 = invers (pagina întoarsă la 180). (None, 0) = nimic de măsurat."""
    h = len(prof)
    if h < 50:
        return None, 0
    rp = [0.0 if v > LINIE_TABEL else v for v in prof]   # liniile de tabel / chenarele nu sunt rânduri de text
    benzi = []
    y = 0
    while y < h:
        if rp[y] <= PRAG_RAND:
            y += 1
            continue
        y0 = y
        while y < h and rp[y] > PRAG_RAND:
            y += 1
        if 6 <= y - y0 <= 0.08 * h:  # altfel zgomot sau bloc (planșă, imagine): nu e un rând de text
            benzi.append((y0, y))
    if not benzi:
        return None, 0
    # doar benzile cu înălțimea unui SINGUR rând de text (mediana paginii): în tabele, rândurile unei celule se lipesc într-o bandă înaltă,
    # iar „deasupra / dedesubt” ar măsura atunci spațiul din celulă (calibrarea, Drobeta d2106 p. 109)
    med = sorted(b - a for a, b in benzi)[len(benzi) // 2]
    sus = jos = 0.0
    n = 0
    for y0, y1 in benzi:
        hr = y1 - y0
        if not 0.6 * med <= hr <= 1.5 * med:
            continue
        p = rp[y0:y1]
        m = max(p)
        miez = [i for i, v in enumerate(p) if v >= 0.45 * m]
        a, b = miez[0], miez[-1]
        if b - a + 1 < 3 or b - a + 1 > 0.85 * hr:
            continue               # fără bandă centrală clară (cifre, majuscule, linii): nu spune nimic despre sus / jos
        sus += sum(p[:a])
        jos += sum(p[b + 1:])
        n += 1
    if n == 0:
        return None, 0
    return (sus + 1e-6) / (jos + 1e-6), n


def directie_nativa(page):
    """Orientarea (grade în sens orar, ca plan / geometry.orientation) din direcția rândurilor stratului de text, sau None.
    Doar pe pagini fără /Rotate și cu o direcție clar majoritară (laboratorul Răcari, racari_orientari.py)."""
    if getattr(page, 'rotation', 0):
        return None
    c = collections.Counter()
    for blk in page.get_text('dict').get('blocks', []):
        for ln in blk.get('lines', []):
            dx, dy = ln.get('dir', (1, 0))
            lung = sum(len(s.get('text', '').strip()) for s in ln.get('spans', []))
            o = 0 if dx > 0.9 else 180 if dx < -0.9 else 90 if dy < -0.9 else 270 if dy > 0.9 else None
            if o is not None and lung:
                c[o] += lung
    tot = sum(c.values())
    if tot < MIN_CARACTERE_NATIVE:
        return None
    o, m = c.most_common(1)[0]
    return o if m >= DOMINANTA_NATIVA * tot else None


def decide_cerneala(axa, prof, prag=PRAG_ASIMETRIE, min_randuri=MIN_RANDURI):
    """Decizia din cerneală, pe axa dată de geometry.orientation și profilul rândurilor ORIZONTALE (imaginea adusă pe axa ei:
    neschimbată pentru [0, 180], rotită 90 în sens orar pentru [90, 270]). {'grade', 'axa', 'raport', 'randuri', 'motiv'}."""
    if axa not in ([0, 180], [90, 270]):
        return {'grade': None, 'axa': axa, 'raport': None, 'randuri': 0, 'motiv': 'axa randurilor nedecisa'}
    r, n = asimetrie_profil(prof)
    out = {'grade': None, 'axa': axa, 'raport': None if r is None else round(r, 4), 'randuri': n, 'motiv': None}
    if r is None or n < min_randuri:
        out['motiv'] = 'prea putine randuri de text (%d < %d)' % (n, min_randuri)
    elif r >= prag:
        out['grade'] = axa[0]
    elif r <= 1 / prag:
        out['grade'] = axa[1]
    else:
        out['motiv'] = 'asimetrie sub prag (%.2f)' % r
    return out


def din_cerneala(image, prag=PRAG_ASIMETRIE):
    from PIL import Image
    from .geometry import orientation
    axa = orientation(image)[1]['candidates']
    img = image.transpose(Image.Transpose.ROTATE_270) if axa == [90, 270] else image   # ROTATE_270 = 90 în sens orar
    return decide_cerneala(axa, profil(img) if axa in ([0, 180], [90, 270]) else [], prag)


def combina(nat, cer):
    """Direcția nativă (sau None) + decizia din cerneală -> {'grade', 'sursa', 'motiv', 'detalii'}. Dezacord = nerezolvată."""
    g = cer['grade']
    if nat is not None and g is not None:
        if nat == g:
            return {'grade': g, 'sursa': 'nativ+cerneala', 'motiv': None, 'detalii': cer}
        return {'grade': None, 'sursa': None, 'motiv': 'dezacord text nativ %d / cerneala %d' % (nat, g), 'detalii': cer}
    if nat is not None:
        # direcția nativă singură: axa din proiecții trebuie să fie compatibilă (altfel stratul de text nu descrie imaginea)
        if cer['axa'] in ([0, 180], [90, 270]) and nat not in cer['axa']:
            return {'grade': None, 'sursa': None, 'motiv': 'text nativ %d pe alta axa decat cerneala %s' % (nat, cer['axa']), 'detalii': cer}
        return {'grade': nat, 'sursa': 'text_nativ', 'motiv': None, 'detalii': cer}
    if g is not None:
        return {'grade': g, 'sursa': 'cerneala', 'motiv': None, 'detalii': cer}
    return {'grade': None, 'sursa': None, 'motiv': cer.get('motiv') or 'nedecis', 'detalii': cer}


def orientari_pdf(cale, pagini=None, dpi=150, max_pixels=40000000):
    """{pagina: decizie} pentru un PDF, randat ca în plan (aceeași rezoluție). Doar paginile decise intră în plan(orientations=...)
    (orientari_plan); restul rămân `orientare_nerezolvata` acolo — plan nu ghicește."""
    import fitz
    from PIL import Image
    out = {}
    with fitz.open(cale) as pdf:
        for n in (pagini or range(1, len(pdf) + 1)):
            page = pdf[n - 1]
            if page.rect.width * page.rect.height * (dpi / 72) ** 2 > max_pixels:
                out[n] = {'grade': None, 'sursa': None, 'motiv': 'pagina peste max_pixels', 'detalii': None}
                continue
            pix = page.get_pixmap(matrix=fitz.Matrix(dpi / 72, dpi / 72), alpha=False)
            img = Image.frombytes('RGB', [pix.width, pix.height], pix.samples)
            out[n] = combina(directie_nativa(page), din_cerneala(img))
    return out


def orientari_plan(decizii):
    """Doar paginile decise, în forma plan(orientations=...)."""
    return {int(n): d['grade'] for n, d in decizii.items() if d.get('grade') is not None}
