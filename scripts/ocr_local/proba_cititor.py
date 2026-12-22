"""Proba de calitate la schimbarea cititorului LightOn (decizia owner-ului 22.12.2026: LightOn-3 in locul lui LightOn-2, dupa bancul PR #1489).
Doar CPU si fisiere locale: fara ERP / BD, fara AI platit, nu modifica planul vechi.

  1. python -B -m ocr_local.proba_cititor pregateste <plan_vechi> <plan_nou>
       copia planului deja citit (plan.json + imaginile din pageNNNN/), FARA nicio citire; <plan_nou> nu trebuie sa existe
       (sub C:/Users/Public/paw-data, ca sa-l accepte coada)
  2. python -B -m ocr_local coada adauga <plan_nou> --cine erp-proba-lighton3
       coada citeste cu AMBII cititori ai variantei active si compara; prefixul `erp-` = coada NU porneste arbitrajul platit pe
       cerere (coada.e_cerere_erp); pasul erp-local nu o atinge (urmareste doar cererile lui, dupa id)
  3. python -B -m ocr_local.proba_cititor compara <plan_vechi> <plan_nou> [--iesire raport.md]
       dupa ce cererea e `gata`: banda cu banda, LightOn vechi vs nou (asemanare, numere pierdute / aparute), acordul numeric cu MinerU
       inainte / dupa, dezacordurile documentului inainte / dupa. Iesire 0 = raport scris; 2 = proba invalida (planuri diferite,
       citirea noua nu e a variantei asteptate, benzi necitite)."""
import argparse
import collections
import difflib
import json
import pathlib
import re
import shutil
import sys

from .plan import load_plan
from .read import protocol_brut, varianta_dupa_greutati

NUMAR = re.compile(r'\d+(?:[.,]\d+)*')


def pregateste(vechi, nou):
    vechi, nou = pathlib.Path(vechi).resolve(), pathlib.Path(nou).resolve()
    doc = load_plan(vechi)
    if nou.exists():
        raise ValueError('destinatia exista deja: %s' % nou)
    if _in_arbore(nou, vechi) or _in_arbore(vechi, nou):
        raise ValueError('destinatia nu poate fi in planul vechi (sau invers): %s' % nou)
    nou.mkdir(parents=True)
    shutil.copy2(vechi / 'plan.json', nou / 'plan.json')
    for d in sorted({'page%04d' % p['page'] for p in doc['pages']} | {'page%04d' % b['page'] for b in doc['bands']}):
        if (vechi / d).is_dir():
            (nou / d).mkdir()
            for f in sorted((vechi / d).glob('*.png')):   # doar imaginile paginii / benzilor, nu citirile (subfolderele benzilor)
                shutil.copy2(f, nou / d / f.name)
    load_plan(nou)   # imaginile benzilor = cele din plan (sha256), altfel refuz
    return {'plan_nou': str(nou), 'benzi': len(doc['bands'])}


def _in_arbore(cale, radacina):
    cale, radacina = pathlib.Path(cale).resolve(), pathlib.Path(radacina).resolve()
    return cale == radacina or radacina in cale.parents


def cale_raport(iesire, *planuri):
    """Raportul NU se scrie in arborele vreunui plan (Jakarinos #1497 r1 P2: `--iesire <plan>/plan.json` ar inlocui planul vechi)."""
    p = pathlib.Path(iesire).resolve()
    if any(_in_arbore(p, x) for x in planuri):
        raise ValueError('raportul nu se scrie in arborele unui plan: %s' % p)
    if p.exists() and not p.is_file():
        raise ValueError('iesirea nu e un fisier: %s' % p)
    return p


def _citire(plan, band, reader):
    d = plan / ('page%04d' % band['page']) / band['id'] / reader
    try:
        res = json.loads((d / 'result.json').read_text(encoding='utf-8'))
        raw = (d / 'raw.txt').read_bytes().decode('utf-8')
    except (OSError, ValueError):
        return None, None
    return (raw if isinstance(res, dict) and res.get('ok') is True else None), (res if isinstance(res, dict) else None)


def _dif_numere(a, b):
    ca, cb = collections.Counter(NUMAR.findall(a)), collections.Counter(NUMAR.findall(b))
    return sorted((ca - cb).elements()), sorted((cb - ca).elements())


def _dezacorduri(plan):
    f = plan / 'dezacorduri.jsonl'
    return sum(1 for l in f.read_text(encoding='utf-8').splitlines() if l.strip()) if f.exists() else None


def compara(vechi, nou, varianta_noua='lighton3'):
    vechi, nou = pathlib.Path(vechi).resolve(), pathlib.Path(nou).resolve()
    dv, dn = load_plan(vechi), load_plan(nou)
    if [(b['id'], b['image_sha256']) for b in dv['bands']] != [(b['id'], b['image_sha256']) for b in dn['bands']]:
        raise ValueError('planurile au alte benzi / imagini: proba nu compara acelasi lucru')
    p = protocol_brut(); randuri, probleme = [], []
    tot = collections.Counter()
    for b in dv['bands']:
        citiri = {('vechi', 'lighton'): _citire(vechi, b, 'lighton'), ('nou', 'lighton'): _citire(nou, b, 'lighton'),
                  ('vechi', 'mineru'): _citire(vechi, b, 'mineru'), ('nou', 'mineru'): _citire(nou, b, 'mineru')}
        (lv, rv), (ln, rn) = citiri[('vechi', 'lighton')], citiri[('nou', 'lighton')]
        (mv, _), (mn, _) = citiri[('vechi', 'mineru')], citiri[('nou', 'mineru')]
        var_v = varianta_dupa_greutati('lighton', (rv or {}).get('weights_sha256'), p) or 'necunoscut'
        var_n = varianta_dupa_greutati('lighton', (rn or {}).get('weights_sha256'), p) or 'necunoscut'
        if rn is not None and var_n != varianta_noua:
            probleme.append('%s: citirea noua e %s, nu %s' % (b['id'], var_n, varianta_noua))
        # Jakarinos #1497 r1 P2: o citire LIPSA nu e acord (zero diferente). Lipsa rezultatului = proba incompleta (problema); rezultat
        # prezent dar oprit (garda / termen) = banda necomparabila, numarata separat si scoasa din totaluri.
        lipsa = ['%s %s' % k for k, (_, res) in citiri.items() if res is None]
        oprite = ['%s %s (%s)' % (k[0], k[1], res.get('signal') or res.get('error') or 'ok=false')
                  for k, (txt, res) in citiri.items() if res is not None and txt is None]
        if lipsa:
            probleme.append('%s: lipseste citirea %s' % (b['id'], ', '.join(lipsa)))
        r = {'banda': b['id'], 'vechi': var_v, 'nou': var_n}
        if lipsa or oprite:
            r['necomparabila'] = '; '.join((['lipsa: ' + ', '.join(lipsa)] if lipsa else []) + (['oprita: ' + ', '.join(oprite)] if oprite else []))
            tot['necomparabile'] += 1
        else:
            pierdute, aparute = _dif_numere(lv, ln)
            r.update(asemanare=round(difflib.SequenceMatcher(None, lv, ln, autojunk=False).ratio(), 3), pierdute=pierdute, aparute=aparute,
                     # acordul numeric cu MinerU (al doilea cititor): mai putine numere diferite = mai putine diferente la om
                     dif_mineru_vechi=sum(map(len, _dif_numere(lv, mv))), dif_mineru_nou=sum(map(len, _dif_numere(ln, mn))))
            tot['comparate'] += 1; tot['identice'] += lv == ln
        randuri.append(r)
    if not tot['comparate']:
        probleme.append('nicio banda comparabila (toate citirile lipsesc sau sunt oprite)')
    for r in randuri:
        tot['pierdute'] += len(r.get('pierdute', ())); tot['aparute'] += len(r.get('aparute', ()))
        tot['dif_mineru_vechi'] += r.get('dif_mineru_vechi', 0); tot['dif_mineru_nou'] += r.get('dif_mineru_nou', 0)
    return {'plan_vechi': str(vechi), 'plan_nou': str(nou), 'benzi': len(dv['bands']), 'total': dict(tot),
            'dezacorduri_vechi': _dezacorduri(vechi), 'dezacorduri_nou': _dezacorduri(nou), 'benzi_detalii': randuri, 'probleme': probleme}


def raport_md(rez):
    t = rez['total']
    L = ['# Proba LightOn-3 pe un document deja citit', '',
         '- plan vechi: `%s`' % rez['plan_vechi'], '- plan nou: `%s`' % rez['plan_nou'],
         '- benzi: %d; comparate (toate cele 4 citiri ok): %d (LightOn identic: %d); necomparabile: %d' % (
             rez['benzi'], t.get('comparate', 0), t.get('identice', 0), t.get('necomparabile', 0)),
         '- numere doar in citirea veche: %d; doar in citirea noua: %d' % (t.get('pierdute', 0), t.get('aparute', 0)),
         '- numere diferite LightOn <-> MinerU: inainte %d, dupa %d' % (t.get('dif_mineru_vechi', 0), t.get('dif_mineru_nou', 0)),
         '- dezacorduri ale documentului (comparatia cozii): inainte %s, dupa %s' % (rez['dezacorduri_vechi'], rez['dezacorduri_nou']), '']
    if rez['probleme']:
        L += ['## Probleme (proba invalida pana se lamuresc)', ''] + ['- ' + x for x in rez['probleme']] + ['']
    L += ['## Benzi', '', '| banda | vechi | nou | asemanare | numere pierdute | numere aparute | dif. MinerU inainte | dif. MinerU dupa | necomparabila |',
          '|---|---|---|---|---|---|---|---|---|']
    for r in rez['benzi_detalii']:
        ex = lambda xs: ('%d: %s' % (len(xs), ' '.join(xs[:6]) + (' …' if len(xs) > 6 else ''))) if xs else '0'
        L.append('| %s | %s | %s | %s | %s | %s | %s | %s | %s |' % (r['banda'], r['vechi'], r['nou'], r.get('asemanare', '—'),
                 ex(r.get('pierdute', [])) if 'pierdute' in r else '—', ex(r.get('aparute', [])) if 'aparute' in r else '—',
                 r.get('dif_mineru_vechi', '—'), r.get('dif_mineru_nou', '—'), r.get('necomparabila', '')))
    L += ['', 'Cifrele din tabel se verifica pe imaginea benzii (`pageNNNN/<banda>.png`) inainte de orice concluzie; proba nu scrie nimic in ERP.']
    return '\n'.join(L) + '\n'


def main(argv=None):
    a = argparse.ArgumentParser(prog='ocr_local.proba_cititor', description=__doc__.split('\n')[0])
    sub = a.add_subparsers(dest='cmd', required=True)
    s = sub.add_parser('pregateste'); s.add_argument('plan_vechi'); s.add_argument('plan_nou')
    c = sub.add_parser('compara'); c.add_argument('plan_vechi'); c.add_argument('plan_nou'); c.add_argument('--iesire')
    c.add_argument('--varianta', default='lighton3')
    x = a.parse_args(argv)
    try:
        if x.cmd == 'pregateste':
            print(json.dumps(pregateste(x.plan_vechi, x.plan_nou), ensure_ascii=False))
            return 0
        iesire = cale_raport(x.iesire, x.plan_vechi, x.plan_nou) if x.iesire else None   # verificata INAINTE de orice citire / scriere
        rez = compara(x.plan_vechi, x.plan_nou, x.varianta)
    except (OSError, ValueError) as e:
        print(json.dumps({'eroare': str(e)[:300]}, ensure_ascii=False))
        return 2
    md = raport_md(rez)
    if iesire:
        iesire.write_text(md, encoding='utf-8')
    print(md if not x.iesire else json.dumps({'raport': x.iesire, 'total': rez['total'], 'probleme': len(rez['probleme'])}, ensure_ascii=False))
    return 2 if rez['probleme'] else 0


if __name__ == '__main__':
    sys.exit(main())
