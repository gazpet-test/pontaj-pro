# Linia de comandă a extractorului (fără AI):
#   python scripts/ctc/ndt_import --tronson T1 --citiri <dir1> <dir2> ... --iesire <dir> [--pdf-sursa <dir>] [--raport <fișier.md>]
# --citiri   directoarele citirii locale (câte unul pe PDF; plan.json + page*/…)
# --pdf-sursa folderul cu PDF-urile originale (DOAR CITIRE). Cu el, PDF-urile cu mai multe buletine se împart pe buletin,
#             iar cele cu un singur buletin se copiază, toate în --iesire, gata de încărcat în ERP.
# --iesire   aici se scriu JSON-ul tronsonului (ndt_import_<tronson>.json) și PDF-urile de încărcat. Nimic nu se scrie în altă parte.
import argparse
import json
import os
import shutil
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from cod_sudura import tronson_nr  # noqa: E402
from extrage import extrage_tronson, sha256_fisier  # noqa: E402
from imparte_pdf import imparte, nume_parte  # noqa: E402
from raport import raport_md  # noqa: E402


def pregateste_pdf(fisier, dir_sursa, dir_iesire):
    """Atașează fiecărui buletin PDF-ul de încărcat (împărțit sau originalul). Problemele se scriu în fisier['probleme']."""
    bul = fisier['buletine']
    if not bul:
        return
    cale = os.path.join(dir_sursa, fisier['nume']) if dir_sursa else None
    if cale is None or not os.path.isfile(cale):
        if len(bul) == 1:
            bul[0]['pdf'] = {'nume': fisier['nume'], 'sha256': fisier['sha256'], 'pagini': bul[0]['pagini'], 'impartit': False}
        fisier['probleme'].append('pdf_sursa_negasit' if cale else 'pdf_sursa_nedat')
        return
    sha = sha256_fisier(cale)
    if sha != fisier['sha256']:
        fisier['probleme'].append('pdf_sursa_alta_amprenta')   # alt fișier decât cel citit: nimic nu se împarte
        return
    if len(bul) == 1:
        shutil.copyfile(cale, os.path.join(dir_iesire, fisier['nume']))
        bul[0]['pdf'] = {'nume': fisier['nume'], 'sha256': sha, 'pagini': bul[0]['pagini'], 'impartit': False}
        return
    parti = [(nume_parte(fisier['nume'], b['metoda_document'], b['numar']), b['pagini']) for b in bul]
    if len({p[0] for p in parti}) != len(parti):
        fisier['probleme'].append('nume_parti_dublate')
        return
    for b, p in zip(bul, imparte(cale, parti, dir_iesire)):
        b['pdf'] = dict(p, impartit=True)


def main(argv=None):
    ap = argparse.ArgumentParser(prog='ndt_import', description='Extractorul buletinelor NDT din citirea locală (fără AI).')
    ap.add_argument('--tronson', required=True, help='codul tronsonului din ERP (ex. T1)')
    ap.add_argument('--citiri', required=True, nargs='+', help='directoarele citirii locale, câte unul pe PDF')
    ap.add_argument('--iesire', required=True, help='folderul de ieșire (JSON + PDF-urile de încărcat)')
    ap.add_argument('--pdf-sursa', help='folderul cu PDF-urile originale (doar citire)')
    ap.add_argument('--raport', help='fișierul .md cu raportul extragerii')
    a = ap.parse_args(argv)
    nr = tronson_nr(a.tronson)
    if nr is None:
        ap.error('codul tronsonului nu se poate citi: %r' % a.tronson)
    os.makedirs(a.iesire, exist_ok=True)
    date = extrage_tronson(a.citiri, a.tronson.strip().upper(), nr)
    for f in date['fisiere']:
        pregateste_pdf(f, a.pdf_sursa, a.iesire)
    date['rezumat']['buletine_cu_pdf'] = sum(1 for f in date['fisiere'] for b in f['buletine'] if b['pdf'])
    cale_json = os.path.join(a.iesire, 'ndt_import_%s.json' % date['tronson']['cod'])
    with open(cale_json, 'w', encoding='utf-8', newline='\n') as f:
        json.dump(date, f, ensure_ascii=False, indent=1)
    if a.raport:
        with open(a.raport, 'w', encoding='utf-8', newline='\n') as f:
            f.write(raport_md(date, sha256_fisier(cale_json)))
    r = date['rezumat']
    print('tronson %s: %d PDF, %d buletine (%d local_sigur, %d ai_necesar), %d rânduri, pagini de anexă %d/%d sigure, %d cu PDF de încărcat'
          % (date['tronson']['cod'], r['fisiere'], r['buletine'], r['local_sigur'], r['ai_necesar'], r['randuri'],
             r['pagini_anexa_sigure'], r['pagini_anexa'], r['buletine_cu_pdf']))
    print('JSON:', cale_json)
    return 0


if __name__ == '__main__':
    sys.exit(main())
