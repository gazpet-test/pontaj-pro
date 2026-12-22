"""Banc de proba pentru cititori OCR noi. Pasii exacti: scripts/ocr_banc/README.md. Toate comenzile se ruleaza din scripts/:

    python3 -B -m ocr_banc set        [--rescrie]                       # CPU: setul inghetat din planurile de ieri
    python3 -B -m ocr_banc verifica   <model> [--revizie SHA] [--doar-licenta] [--licenta-acceptata REPO=LICENTA]
    python3 -B -m ocr_banc citeste    <model> [--max-benzi N] [--permite-zi] [--reia-esuate]   # GPU, noaptea
    python3 -B -m ocr_banc evalueaza  [--modele a,b,...]                  # CPU: rezultate.json, raport.md, la_om.md
    python3 -B -m ocr_banc lista
"""
import argparse
import json
import pathlib
import sys

from . import cai

CONFIG = pathlib.Path(__file__).with_name('modele.json')


def config(cale=None):
    c = json.loads(pathlib.Path(cale or CONFIG).read_text(encoding='utf-8'))
    for k, m in c['modele'].items():
        if m.get('adaptor') not in ('vllm', 'paddle'): raise SystemExit('%s: adaptor invalid' % k)
    return c


def main(argv=None):
    ap = argparse.ArgumentParser(prog='ocr_banc'); ap.add_argument('--config'); ap.add_argument('--iesire')
    sp = ap.add_subparsers(dest='cmd', required=True)
    p = sp.add_parser('set'); p.add_argument('--radacina', action='append'); p.add_argument('--n-diacritice', type=int, default=150)
    p.add_argument('--samanta', type=int, default=20261222); p.add_argument('--rescrie', action='store_true')
    p = sp.add_parser('verifica'); p.add_argument('model'); p.add_argument('--revizie'); p.add_argument('--doar-licenta', action='store_true')
    p.add_argument('--licenta-acceptata', action='append', default=[])
    p = sp.add_parser('citeste'); p.add_argument('model'); p.add_argument('--max-benzi', type=int); p.add_argument('--permite-zi', action='store_true')
    p.add_argument('--ignora-memorie', action='store_true'); p.add_argument('--reia-esuate', action='store_true')
    p = sp.add_parser('evalueaza'); p.add_argument('--modele')
    sp.add_parser('lista')
    a = ap.parse_args(argv); cfg = config(a.config); iesire = cai.locala(a.iesire or cfg['iesire'])
    if str(iesire).startswith(('\\\\', '//')): raise SystemExit('iesirea pe disc local, nu pe NAS')
    iesire.mkdir(parents=True, exist_ok=True)

    if a.cmd == 'lista':
        for k, m in cfg['modele'].items(): print('%-22s %-8s %s' % (k, m['adaptor'], m['repo']))
        return 0
    if a.cmd == 'set':
        from . import setul
        rad = [cai.locala(r) for r in (a.radacina or cfg['radacini_set'])]
        doc = setul.construieste(rad, a.n_diacritice, a.samanta)
        h = setul.scrie(doc, iesire / 'set.json', a.rescrie)
        print(json.dumps(dict(doc['numarare'], set_sha256=h), ensure_ascii=False, indent=1)); return 0
    if a.cmd == 'verifica':
        from . import verifica
        if a.model not in cfg['modele']: raise SystemExit('model necunoscut: %s' % a.model)
        acc = dict(x.split('=', 1) for x in a.licenta_acceptata)
        man = verifica.verifica(a.model, cfg, revizie=a.revizie, doar_licenta=a.doar_licenta, acceptate=acc)
        d = iesire / 'modele'; d.mkdir(exist_ok=True)
        nume = a.model + ('_licenta' if a.doar_licenta else '') + '.json'
        (d / nume).write_text(json.dumps(man, ensure_ascii=False, indent=1), encoding='utf-8')
        print(json.dumps({k: v for k, v in man.items() if k != 'fisiere_sha256'}, ensure_ascii=False, indent=1))
        return 2 if man['refuz'] else 0
    if a.cmd == 'citeste':
        from . import cititori, setul, verifica
        if a.model not in cfg['modele']: raise SystemExit('model necunoscut: %s' % a.model)
        mp = iesire / 'modele' / (a.model + '.json')
        if not mp.is_file(): raise SystemExit('lipseste %s: ruleaza intai `verifica %s` (dupa descarcare)' % (mp, a.model))
        man = json.loads(mp.read_text(encoding='utf-8')); verifica.reverifica(man, cfg, a.model)
        st = cititori.ruleaza(setul.incarca(iesire / 'set.json'), a.model, cfg, iesire, permite_zi=a.permite_zi, ignora_memorie=a.ignora_memorie,
                              reia_esuate=a.reia_esuate, max_benzi=a.max_benzi, manifest=man)
        print(json.dumps(st, ensure_ascii=False, indent=1))
        return 0 if st['status'] == 'complet' else 3
    if a.cmd == 'evalueaza':
        from . import evalueaza, setul
        modele = a.modele.split(',') if a.modele else sorted(p.name for p in (iesire / 'citiri').iterdir() if p.is_dir()) if (iesire / 'citiri').is_dir() else []
        for m in modele:
            if m not in cfg['modele']: raise SystemExit('model necunoscut: %s' % m)
        R = evalueaza.ruleaza(setul.incarca(iesire / 'set.json'), iesire, modele)
        print(json.dumps({'autoverificare': {k: v for k, v in R['autoverificare'].items() if k != 'detalii'}, 'status_zone': R['status_zone']},
                         ensure_ascii=False, indent=1))
        print('raport:', iesire / 'raport.md'); return 0 if not R['autoverificare']['gresite'] else 4


if __name__ == '__main__':
    sys.exit(main())
