"""Setul de proba, din planurile OCR deja facute (doar CITIRE din ele). Iese un set.json INGHETAT (refuz la rescriere fara --rescrie).

Selectii:
  aur          = deciziile Claude ales_lighton / ales_mineru / text_propus -> adevarul zonei (textul ales / propus);
  la_om        = deciziile Claude needs_human -> fara adevar; rezultatele noilor cititori merg in raport pentru verificare umana;
  diacritice   = esantion (samanta fixa) de dezacorduri „fara_ai” in care cititorii difera la numarul de diacritice -> masura PROXY
                 (referinta = citirea cu mai multe diacritice; NU e adevar confirmat, raportul o spune);
  exclus       = orice alt tip / decizie inconsecventa, cu motivul (nimic nu dispare tacit, L12).
Benzile de citit = TOATE benzile paginilor care contin o zona selectata (timpul pe pagina se masoara pe pagini intregi)."""
import collections
import hashlib
import json
import pathlib
import random

from .zone import are_chirilic, are_cifre, are_diacritice, nr_diacritice, text_rand

TIPURI_TEXT = ('text',)
TIPURI_RAND = ('rand_tabel', 'rand_lipsa_lighton', 'rand_lipsa_mineru')
DECIZII_AUR = ('ales_lighton', 'ales_mineru', 'text_propus')


def sha_fisier(p): return hashlib.sha256(pathlib.Path(p).read_bytes()).hexdigest()


def planuri(radacini):
    """(cheie, director) pentru fiecare plan cu plan.json + dezacorduri.jsonl + decizii.jsonl, in ordine determinista."""
    out = []
    for r in radacini:
        r = pathlib.Path(r)
        if not r.is_dir(): raise SystemExit('radacina lipsa: %s' % r)
        for d in sorted(p for p in r.iterdir() if p.is_dir()):
            if all((d / f).is_file() for f in ('plan.json', 'dezacorduri.jsonl', 'decizii.jsonl')):
                out.append(('%s__%s__%s' % (r.parent.name, r.name, d.name), d))
    chei = [k for k, _ in out]
    if len(chei) != len(set(chei)): raise SystemExit('chei de plan duplicate: %s' % chei)
    return out


def _jsonl(p):
    with open(p, encoding='utf-8') as f:
        return [json.loads(l) for l in f if l.strip()]


def decizia(decs):
    """Decizia valabila pentru un item: ultima a lui Claude daca exista (arbitrul vede dupa filtru), altfel ultima a filtrului."""
    cl = [d for d in decs if d.get('sursa') == 'claude']
    return (cl or decs)[-1] if decs else None


def categorii(z):
    """Categoriile (se suprapun) dupa adevar (aur) sau dupa citirile vechi (restul)."""
    if z['adevar'] is not None:
        a = z['adevar'].get('text')
        if a is None: a = text_rand(z['adevar'].get('celule') or [])
        texte = [a]
    else:
        texte = [z['citire_lighton'] or '', z['citire_mineru'] or '']
    toate = texte + [z['citire_lighton'] or '', z['citire_mineru'] or '']
    c = ['toate', 'tabel' if z['tip'] in TIPURI_RAND else 'text']
    if any(are_cifre(t) for t in toate) or z.get('e_cantitate'): c.append('cifre')
    if any(are_diacritice(t) for t in texte): c.append('diacritice')
    if any(are_chirilic(t) for t in toate): c.append('rusa')
    if any('⟦' in t for t in toate): c.append('marcaje')  # ⟦tabel⟧ / ⟦img⟧ / ⟦barat⟧ in zona: structura, nu doar text
    return c


def adevarul(it, d):
    """(adevar, motiv_exclus). Text: {'text': s}. Rand: {'celule': [...]} sau {'absent': True, 'rand_fals': [...]}."""
    dec, txt = d['decizie'], d.get('text')
    if it['tip'] in TIPURI_TEXT:
        if dec == 'ales_lighton': a = it['citire_lighton']
        elif dec == 'ales_mineru': a = it['citire_mineru']
        else: a = txt if isinstance(txt, str) else None
        if a is None: return None, 'text_propus_fara_text'
        if dec != 'text_propus' and isinstance(txt, str) and txt != a: return None, 'text_ales_diferit_de_citire'
        return {'text': a}, None
    ce = it.get('celule_lighton'), it.get('celule_mineru')
    if dec in ('ales_lighton', 'ales_mineru'):
        ales, alt = (ce[0], ce[1]) if dec == 'ales_lighton' else (ce[1], ce[0])
        if ales is None:
            if alt is None: return None, 'rand_fara_celule'
            return {'absent': True, 'rand_fals': alt}, None
        if isinstance(txt, str) and txt != ' | '.join(ales): return None, 'text_ales_diferit_de_rand'
        return {'celule': list(ales)}, None
    if not isinstance(txt, str): return None, 'text_propus_fara_text'
    if not txt.strip():
        alt = ce[0] if ce[0] is not None else ce[1]
        return ({'absent': True, 'rand_fals': alt}, None) if alt is not None else (None, 'rand_fara_celule')
    return {'celule': txt.split(' | ')}, None


def construieste(radacini, n_diacritice=150, samanta=20261222):
    zone, exclus, surse, aur_ids = [], collections.Counter(), {}, set()
    fara_ai = []
    for cheie, d in planuri(radacini):
        surse[cheie] = {f: sha_fisier(d / f) for f in ('plan.json', 'dezacorduri.jsonl', 'decizii.jsonl')}
        items = {}
        for it in _jsonl(d / 'dezacorduri.jsonl'):
            if it['item_sha256'] in items: raise SystemExit('%s: item_sha256 duplicat' % cheie)
            items[it['item_sha256']] = it
        decs = collections.defaultdict(list)
        for x in _jsonl(d / 'decizii.jsonl'): decs[x.get('item_sha256')].append(x)
        for h in decs:
            if h not in items: exclus['decizie_fara_item'] += 1
        for h, it in items.items():
            dd = decizia(decs.get(h, []))
            if dd is None: continue  # dezacord nearbitrat inca: nu intra in set (nici adevar, nici la om)
            if dd.get('id') != it['id']: exclus['decizie_id_diferit'] += 1; continue
            baza = {'zona': '%s/%s' % (cheie, it['id']), 'plan': cheie, 'plan_dir': str(d), 'id': it['id'], 'band': it['band'],
                    'page': it['page'], 'kind': it.get('kind'), 'image': it['image'], 'image_sha256': it['image_sha256'],
                    'tip': it['tip'], 'item_sha256': h, 'decizie': dd['decizie'], 'sursa_decizie': dd.get('sursa'),
                    'citire_lighton': it.get('citire_lighton'), 'citire_mineru': it.get('citire_mineru'),
                    'celule_lighton': it.get('celule_lighton'), 'celule_mineru': it.get('celule_mineru'),
                    'pozitie': it.get('pozitie'), 'e_cantitate': bool(it.get('e_cantitate')), 'motiv_decizie': dd.get('motiv'), 'adevar': None}
            suportat = it['tip'] in TIPURI_TEXT + TIPURI_RAND
            if dd.get('sursa') == 'claude' and dd['decizie'] in DECIZII_AUR:
                if not suportat: exclus['aur_tip_nesuportat:' + it['tip']] += 1; continue
                a, motiv = adevarul(it, dd)
                if motiv: exclus['aur_' + motiv] += 1; continue
                zone.append(dict(baza, selectie='aur', adevar=a)); aur_ids.add(baza['zona'])
            elif dd.get('sursa') == 'claude' and dd['decizie'] == 'needs_human':
                zone.append(dict(baza, selectie='la_om', suportat=suportat))
            elif dd['decizie'] == 'fara_ai' and suportat:
                l, m = it.get('citire_lighton') or '', it.get('citire_mineru') or ''
                if nr_diacritice(l) != nr_diacritice(m): fara_ai.append(dict(baza, selectie='diacritice'))
                else: exclus['fara_ai_fara_diferenta_de_diacritice'] += 1
            else:
                exclus['decizie_%s_%s' % (dd.get('sursa'), dd['decizie'])] += 1
    fara_ai.sort(key=lambda z: z['zona'])
    rng = random.Random(samanta)
    ales = rng.sample(fara_ai, min(n_diacritice, len(fara_ai)))
    for z in ales:
        l, m = z['citire_lighton'] or '', z['citire_mineru'] or ''
        z['referinta_proxy'] = 'lighton' if nr_diacritice(l) > nr_diacritice(m) else 'mineru'
    exclus['fara_ai_neesantionat'] += len(fara_ai) - len(ales)
    zone += sorted(ales, key=lambda z: z['zona'])
    for z in zone: z['categorii'] = categorii(z)
    benzi = benzi_de_citit(zone)
    return {'versiune': 'ocr-banc-set-v1', 'samanta': samanta, 'n_diacritice_cerut': n_diacritice, 'surse_sha256': surse,
            'numarare': {'per_selectie': dict(collections.Counter(z['selectie'] for z in zone)),
                         'per_categorie_aur': dict(collections.Counter(c for z in zone if z['selectie'] == 'aur' for c in z['categorii'])),
                         'per_decizie_aur': dict(collections.Counter(z['decizie'] for z in zone if z['selectie'] == 'aur')),
                         'exclus': dict(sorted(exclus.items())), 'benzi': len(benzi),
                         'pagini': len({(b['plan'], b['page']) for b in benzi})},
            'zone': zone, 'benzi': benzi}


def benzi_de_citit(zone):
    """Toate benzile paginilor atinse (plan.json), cu sha-ul imaginii verificat la citire (read.py refuza imaginea schimbata)."""
    pagini = collections.defaultdict(set); dirs = {}
    for z in zone: pagini[z['plan']].add(z['page']); dirs[z['plan']] = z['plan_dir']
    out = []
    for plan in sorted(pagini):
        doc = json.loads((pathlib.Path(dirs[plan]) / 'plan.json').read_text(encoding='utf-8'))
        for b in doc['bands']:
            if b['page'] in pagini[plan]:
                out.append({'plan': plan, 'plan_dir': dirs[plan], 'band': b['id'], 'page': b['page'], 'kind': b['kind'],
                            'image': b['image'], 'image_sha256': b['image_sha256']})
    return out


def scrie(set_doc, cale, rescrie=False):
    cale = pathlib.Path(cale)
    if cale.exists() and not rescrie: raise SystemExit('%s exista (set inghetat); --rescrie doar intentionat' % cale)
    cale.parent.mkdir(parents=True, exist_ok=True)
    data = json.dumps(set_doc, ensure_ascii=False, indent=1).encode('utf-8')
    cale.write_bytes(data)
    (cale.parent / (cale.name + '.sha256')).write_text(hashlib.sha256(data).hexdigest() + '\n', encoding='ascii')
    return hashlib.sha256(data).hexdigest()


def incarca(cale):
    cale = pathlib.Path(cale); data = cale.read_bytes()
    s = cale.parent / (cale.name + '.sha256')
    if not s.exists() or s.read_text(encoding='ascii').strip() != hashlib.sha256(data).hexdigest():
        raise SystemExit('set.json nu corespunde amprentei din set.json.sha256 (modificat?) - refuz')
    return json.loads(data.decode('utf-8'))
