# Raportul extragerii (Markdown, pentru om): ce s-a găsit, ce e sigur local, ce merge la citirea AI și de ce.
# Fără conținutul paginilor de raport (nume, semnături): doar numere de buletin, metode, coduri de sudură, rezultate.


def _lista(x, gol='—'):
    return ', '.join(x) if x else gol


def raport_md(d, sha_json):
    r = d['rezumat']
    L = []
    L.append('# Import NDT din dosar — tronsonul %s' % d['tronson']['cod'])
    L.append('')
    L.append('Generat %s de extractorul %s v%s. JSON: `ndt_import_%s.json` (SHA-256 `%s`).'
             % (d['generat_la'], d['extractor']['nume'], d['extractor']['versiune'], d['tronson']['cod'], sha_json))
    L.append('')
    L.append('## Rezumat')
    L.append('')
    L.append('| | |')
    L.append('|---|---|')
    L.append('| PDF-uri citite | %d |' % r['fisiere'])
    L.append('| Buletine găsite | %d |' % r['buletine'])
    L.append('| … sigure din citirea locală (fără AI) | %d |' % r['local_sigur'])
    L.append('| … de citit cu AI (doar acestea) | %d |' % r['ai_necesar'])
    L.append('| Rânduri de anexă | %d |' % r['randuri'])
    L.append('| Pagini de anexă identice la cei doi cititori | %d / %d |' % (r['pagini_anexa_sigure'], r['pagini_anexa']))
    L.append('| Buletine cu PDF gata de încărcat | %d |' % r.get('buletine_cu_pdf', 0))
    L.append('')
    L.append('## Pe fișier')
    L.append('')
    L.append('| PDF | Buletin | Metodă | Data | Pagini | Rânduri | Stare | Motiv |')
    L.append('|---|---|---|---|---|---|---|---|')
    for f in d['fisiere']:
        for b in f['buletine']:
            mot = '; '.join(b['motive'][:4]) + (' …' if len(b['motive']) > 4 else '')
            L.append('| %s | %s | %s | %s | %s | %d | %s | %s |' % (
                f['nume'], b['numar'] or '?', b['metoda'] or '?', b['data'] or '?', '-'.join(str(x) for x in (b['pagini'][:1] + b['pagini'][-1:])),
                len(b['randuri']), '✅ local sigur' if b['stare'] == 'local_sigur' else '🤖 AI necesar', mot or '—'))
        if f['probleme']:
            L.append('| %s | | | | | | ⚠ | %s |' % (f['nume'], '; '.join(f['probleme'])))
    L.append('')
    L.append('## Verificarea PA-UT ↔ PM')
    L.append('')
    for f in d['fisiere']:
        v = f['verificare_paut_pm']
        if not v['aplicabil']:
            L.append('- %s: nu are ambele metode.' % f['nume'])
            continue
        stare = 'aceleași suduri' if not v['doar_paut'] and not v['doar_pm'] else 'diferă'
        L.append('- %s: PA-UT %d suduri, PM %d — %s; doar PA-UT: %s; doar PM: %s; refaceri R: %s; respinse fără R acceptat: %s.' % (
            f['nume'], v['suduri_paut'], v['suduri_pm'], stare, _lista(v['doar_paut']), _lista(v['doar_pm']), _lista(v['refaceri']),
            _lista(['%s (%s)' % (x['cod'], x['metoda']) for x in v['respinse_fara_refacere_acceptata']])))
    v = d['verificare_tronson']
    L.append('')
    L.append('Pe tot tronsonul (toate PDF-urile împreună): PA-UT %d suduri, PM %d; doar PA-UT: %s; doar PM: %s; respinse fără R acceptat: %s; refaceri: %s.' % (
        v['suduri_paut'], v['suduri_pm'], _lista(v['doar_paut']), _lista(v['doar_pm']),
        _lista(['%s (%s)' % (x['cod'], x['metoda']) for x in v['respinse_fara_refacere_acceptata']]), _lista(v['refaceri'])))
    L.append('')
    L.append('## Paginile trimise la AI și motivul')
    L.append('')
    n = 0
    for f in d['fisiere']:
        for b in f['buletine']:
            for p in b['pagini_stare']:
                if p['stare'] != 'local_sigur':
                    n += 1
                    L.append('- %s, buletinul %s %s, pagina %d (rânduri LightOn / MinerU: %s / %s): %s' % (
                        f['nume'], b['metoda'] or '?', b['numar'], p['pagina'], p['randuri'].get('lighton', '—'), p['randuri'].get('mineru', '—'),
                        '; '.join(p['motive'][:6]) + (' …' if len(p['motive']) > 6 else '')))
            if b['stare'] != 'local_sigur' and all(p['stare'] == 'local_sigur' for p in b['pagini_stare']):
                n += 1
                L.append('- %s, buletinul %s %s (la nivel de buletin): %s' % (f['nume'], b['metoda'] or '?', b['numar'], '; '.join(b['motive'])))
    if not n:
        L.append('Niciuna.')
    L.append('')
    L.append('## Observații de verificat de om (nu trimit pagina la AI)')
    L.append('')
    inc = [(f['nume'], b, x) for f in d['fisiere'] for b in f['buletine'] for x in b['incerte']]
    for nume, b, x in inc:
        L.append('- %s, %s %s, %s: observații diferite între cititori („%s” / „%s”).' % (nume, b['metoda'], b['numar'], x['cod'], x['lighton'] or '', x['mineru'] or ''))
    if not inc:
        L.append('Niciuna.')
    info = [(f['nume'], b, i) for f in d['fisiere'] for b in f['buletine'] for i in b['info']]
    if info:
        L.append('')
        L.append('## Informații (nu schimbă starea)')
        L.append('')
        for nume, b, i in info:
            L.append('- %s, %s %s: %s' % (nume, b['metoda'], b['numar'], i))
    L.append('')
    return '\n'.join(L)
