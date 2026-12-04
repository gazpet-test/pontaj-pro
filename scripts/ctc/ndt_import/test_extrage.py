# Extractorul pe citiri locale SINTETICE (forma reală a cozii ocr_local: plan.json + page*/p*_b*/{lighton,mineru}/{raw.txt,result.json}).
# Fixture-urile au doar coduri de sudură, rezultate și date inventate; paginile de raport au un nume fals („ION FICTIV”) ca să se
# dovedească faptul că textul lor NU ajunge în JSON.
import copy
import importlib.util
import json
import os
import shutil
import tempfile
import unittest

import extrage

# __main__.py al extractorului, încărcat sub alt nume (la `python -m unittest`, `__main__` e chiar unittest)
_spec = importlib.util.spec_from_file_location('ndt_import_cli', os.path.join(os.path.dirname(os.path.abspath(__file__)), '__main__.py'))
_cli = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(_cli)
cli_main = _cli.main

NUME_FALS = 'ION FICTIV'
LABORATOR_FALS = 'LABFICTIV'   # laboratorul (firmă inventată) de pe paginile de raport; firma noastră apare ca beneficiar și NU e laborator


def raport_paut(nr, data, laborator='S.C. %s S.R.L. Sibiu' % LABORATOR_FALS):
    return ('<table><tr><td>%s</td><td>BULETIN DE EXAMINARE PHASED ARRAY (PAUT)<br>PHASED ARRAY ULTRASONIC TESTING REPORT</td></tr>'
            '<tr><td>NR. %s</td><td>Report Date %s</td></tr><tr><td>Operator: %s</td><td>Client: S.C. GAZPET INSTAL S.R.L. Ploiesti</td></tr></table>'
            % (laborator, nr, data, NUME_FALS))


def raport_mt(nr, data, laborator='SC %s SRL' % LABORATOR_FALS):
    return ('%s\n**BULETIN DE EXAMINARE CU PARTICULE MAGNETICE**\n**MAGNETIC PARTICLE TESTING REPORT**\n**%s / %s**\n'
            'Beneficiar / Beneficiary : S.C. GAZPET INSTAL S.R.L. Str. Fluturilor\n'
            '<table><tr><td>Sef laborator %s</td></tr></table>' % (laborator, nr, data, NUME_FALS))


def anexa_paut(nr, data, randuri, pagina=(1, 1), final=True, stil='mineru'):
    """randuri: (cod, start, end, lung, inalt, adanc, rezultat, data_insp, obs)."""
    cap = 'Annex no. 1 to Report no. %s / %s (page %d/%d)\n\n' % (nr, data, pagina[0], pagina[1])
    if stil == 'lighton':
        h = ('<table border="1" class="dataframe"><thead><tr><th>Weld number</th><th>Series of pipes</th><th colspan="5">Indications</th>'
             '<th>Results</th><th>Inspection date</th><th>Notes</th></tr><tr><th></th><th></th><th>Start (mm)</th><th>End (mm)</th>'
             '<th>Lengh (mm)</th><th>Height (mm)</th><th>Depth (mm)</th><th></th><th></th><th></th></tr></thead><tbody>')
        cel, fin = 'td', '</tbody></table>'
    else:
        h = ('<table><tr><td rowspan="2">Weld number</td><td rowspan="2">Series of pipes</td><td colspan="5">Indications</td>'
             '<td rowspan="2">Results</td><td rowspan="2">Inspection date</td><td rowspan="2">Notes</td></tr>'
             '<tr><td>Start (mm)</td><td>End (mm)</td><td>Length (mm)</td><td>Height (mm)</td><td>Depth (mm)</td></tr>')
        cel, fin = 'td', '</table>'
    corp = ''
    for r in randuri:
        cod, s, e, l, i, a, rez, d, obs = r
        corp += '<tr>' + ''.join('<%s>%s</%s>' % (cel, x, cel) for x in (cod, 'Acc. Gazpet pipe book', s, e, l, i, a, rez, d, obs)) + '</tr>'
    if final:
        corp += '<tr>' + '<td>**********</td>' * 10 + '</tr>'
    corp += '<tr>' + '<td></td>' * 10 + '</tr>'
    semn = '<table><tr><td>Head of NDT Laboratory %s</td></tr></table>' % NUME_FALS
    return cap + h + corp + fin + '\n' + semn


def anexa_mt(nr, data, randuri, pagina=(1, 1), final=True, start_crt=1):
    """randuri: (cod, rezultat, data_insp, obs)."""
    cap = 'Annex no. 1 to Report no. %s / %s (page %d/%d)\n\n' % (nr, data, pagina[0], pagina[1])
    h = ('<table><tr><td>Nr.Crt. /no.Crt</td><td>Nr. Sudura / Weldsposition</td><td colspan="2">Serii tevi /Series of pipes</td>'
         '<td>Rezultat /ResultAccepted /Rejected</td><td>Data Verificarii/ Inspectiondate</td><td>Observatii /Notifications</td></tr>')
    corp = ''
    for k, (cod, rez, d, obs) in enumerate(randuri):
        nr_crt = r'%d.' % (start_crt + k) if isinstance(start_crt, int) else start_crt[k]
        corp += '<tr><td>%s</td><td>%s</td><td colspan="2">Acc. Gazpet pipe book</td><td>%s</td><td>%s</td><td>%s</td></tr>' % (nr_crt, cod, rez, d, obs)
    if final:
        corp += '<tr><td>***</td><td>*****</td><td colspan="2">*****</td><td>*****</td><td>*****</td><td>*****</td></tr>'
    return cap + h + corp + '</table>'


PAUT_RANDURI = [
    ('GAZPET TR1 S10', '-', '-', '-', '-', '-', 'Accepted', '01.10.2025', ''),
    ('GAZPET TR1 S11', '40', '55', '15', '1', '7,1', 'Rejected', '01.10.2025', ''),
    ('GAZPET TR1 S11R', '-', '-', '-', '-', '-', 'Accepted', '03.10.2025', ''),
    ('GAZPET TR1 S12', '-', '-', '-', '-', '-', 'Accepted', '02.10.2025', ''),
]
MT_RANDURI = [
    ('GAZPET TR1 S10', 'Accepted', '01.10.2025', ''),
    ('GAZPET TR1 S11R', 'Accepted', '03.10.2025', ''),
    ('GAZPET TR1 S12', 'Accepted', '02.10.2025', ''),
]


def pdf_standard():
    """4 pagini: raport PAUT 501, anexa lui, raport MT 502, anexa lui. Pe fiecare pagină: (text lighton, text mineru)."""
    return [
        {'lighton': raport_paut('501', '05.10.2025'), 'mineru': raport_paut('501', '05.10.2025')},
        {'lighton': anexa_paut('501', '05.10.2025', PAUT_RANDURI, stil='lighton'), 'mineru': anexa_paut('501', '05.10.2025', PAUT_RANDURI)},
        {'lighton': raport_mt('502', '05.10.2025'), 'mineru': raport_mt('502', '05.10.2025')},
        {'lighton': anexa_mt('502', '05.10.2025', MT_RANDURI), 'mineru': anexa_mt('502', '05.10.2025', MT_RANDURI)},
    ]


def scrie_citire(radacina, nume_pdf, pagini, ok=None, sha='a' * 64):
    """Creează un director de citire în forma cozii ocr_local. ok[(pagina, cititor)] = False → cititorul oprit de gardă."""
    ok = ok or {}
    d = os.path.join(radacina, nume_pdf.replace('.pdf', ''))
    os.makedirs(d)
    plan = {'schema_version': '2.0.0', 'source': 'Z:\\dosar\\' + nume_pdf, 'input_sha256': sha, 'status': 'plan_complete',
            'versions': {'protocol': 'lighton-mineru-v2'}, 'pages': [{'page': i + 1} for i in range(len(pagini))]}
    with open(os.path.join(d, 'plan.json'), 'w', encoding='utf-8') as f:
        json.dump(plan, f)
    for i, p in enumerate(pagini):
        nr = i + 1
        for cit, text in p.items():
            if text is None:
                continue
            b = os.path.join(d, 'page%04d' % nr, 'p%04d_b0' % nr, cit)
            os.makedirs(b)
            with open(os.path.join(b, 'raw.txt'), 'w', encoding='utf-8') as f:
                f.write(text)
            bun = ok.get((nr, cit), True)
            with open(os.path.join(b, 'result.json'), 'w', encoding='utf-8') as f:
                json.dump({'ok': bun, 'signal': None if bun else 'bucla_repeated200_ge4'}, f)
    return d


class Baza(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.mkdtemp(prefix='ndt_import_test_')

    def tearDown(self):
        shutil.rmtree(self.tmp, ignore_errors=True)

    def pdf(self, pagini, ok=None, nume='PAUT 501 si MT 502.pdf'):
        return extrage.extrage_pdf(scrie_citire(self.tmp, nume, pagini, ok), 1)


class TestCazulBun(Baza):
    def test_doua_buletine_sigure(self):
        f = self.pdf(pdf_standard())
        self.assertEqual([(b['metoda'], b['numar'], b['data'], b['pagini'], b['stare']) for b in f['buletine']],
                         [('PA-UT', '501', '2025-10-05', [1, 2], 'local_sigur'), ('PM', '502', '2025-10-05', [3, 4], 'local_sigur')])
        paut, pm = f['buletine']
        self.assertEqual(len(paut['randuri']), 4)
        r = paut['randuri'][1]
        self.assertEqual((r['cod_raw'], r['cod'], r['refacuta'], r['remediere'], r['rezultat'], r['data_inspectie']), ('GAZPET TR1 S11', 'T1S11', False, 0, 'respins', '2025-10-01'))
        self.assertEqual([r[k] for k in extrage.CAMPURI_IND], [40, 55, 15, 1, 7.1])
        self.assertTrue(paut['randuri'][2]['refacuta'])
        self.assertEqual(paut['randuri'][2]['remediere'], 1)
        self.assertEqual(pm['nr_randuri_tiparit'], 3)
        self.assertEqual([x['nr_crt'] for x in pm['randuri']], [1, 2, 3])
        self.assertFalse(any(x['de_verificat'] for b in f['buletine'] for x in b['randuri']))
        v = f['verificare_paut_pm']
        self.assertTrue(v['ok'])
        self.assertEqual((v['doar_paut'], v['doar_pm'], v['refaceri']), ([], [], ['T1S11']))

    def test_fara_date_personale_in_json(self):
        d = extrage.extrage_tronson([scrie_citire(self.tmp, 'a.pdf', pdf_standard())], 'T1', 1)
        text = json.dumps(d, ensure_ascii=False)
        self.assertNotIn(NUME_FALS, text)
        self.assertNotIn('Operator', text)
        self.assertNotIn('Fluturilor', text)       # adresa beneficiarului de pe pagina de raport nu intră
        # din pagina de raport intră DOAR laboratorul (firma), ca parte a identității raportului
        self.assertEqual([b['laborator'] for f in d['fisiere'] for b in f['buletine']], [LABORATOR_FALS, LABORATOR_FALS])

    def test_laboratorul_de_pe_pagina_de_raport(self):
        # formele reale ale cititorilor (MinerU lipește punctele, LightOn le păstrează); firma noastră (beneficiar) nu e laborator
        for text in ('NOT TESTING\nSC UNIVTEH SRL\n', 'S.C. UNIVTEH S.R.L. Sibiu', '<td>S.C.UNIVTEHS.R.L.Sibiu</td><td>S.C.GAZPET INSTAL S.R.L.Str. Fluturilor</td>',
                     'Beneficiar : S.C. GAZPET INSTAL S.R.L. Ploiesti; laborator: sc univteh srl',
                     'fara acordul scris al SC UNIVTEH S.R.L. / It is forbidden'):      # „SCRIS” nu e „S.C.”
            self.assertEqual(extrage.laboratoare_raport(text), {'UNIVTEH'}, text)
        self.assertEqual(extrage.laboratoare_raport('Client: S.C. GAZPET INSTAL S.R.L.'), set())
        self.assertEqual(extrage.laboratoare_raport('SC ALFA SRL si SC BETA SRL'), {'ALFA', 'BETA'})
        self.assertEqual(extrage.laboratoare_raport('SC UNU DOI TREI PATRU SRL'), set())   # peste 3 cuvinte: nu e nume de firmă, e text
        # confirmarea pe ambii cititori: candidatul citit greșit de un cititor („UNIVTECH”, „SAL” în loc de „SRL”) nu schimbă laboratorul
        self.assertEqual(extrage.laborator_pagina({'lighton': 'SC UNIVTEH SAL\nwww.univteh.ro', 'mineru': 'SC UNIVTEH SRL\nSC UNIVTECH SRL'}), ('UNIVTEH', None))
        self.assertEqual(extrage.laborator_pagina({'lighton': '<td>S.C.UNIVTEHS.R.L.Sibiu</td>', 'mineru': 'S.C.UNIVTEHS.R.L.Sibiu'}), ('UNIVTEH', None))   # forma lipită, la ambii
        self.assertEqual(extrage.laborator_pagina({'lighton': 'SC ALFA SRL', 'mineru': 'SC BETA SRL'}), (None, 'laborator_nesigur'))
        self.assertEqual(extrage.laborator_pagina({'lighton': 'SC ALFA SRL SC BETA SRL', 'mineru': 'ALFA BETA'}), (None, 'laborator_nesigur'))
        # Jakarinos #1237 r1 P2: un fragment din alt nume („ALFA” din „ALFA-BETA”) sau un domeniu web („www.alfa.ro”) NU confirmă candidatul
        self.assertEqual(extrage.laborator_pagina({'lighton': 'SC ALFA SRL', 'mineru': 'SC ALFA-BETA SRL'}), (None, 'laborator_nesigur'))
        self.assertEqual(extrage.laborator_pagina({'lighton': 'SC ALFA SRL', 'mineru': 'SC BETA SRL www.alfa.ro'}), (None, 'laborator_nesigur'))
        self.assertEqual(extrage.laborator_pagina({'lighton': 'SC ALFA BETA SRL', 'mineru': 'S.C. ALFA\nBETA S.R.L.'}), ('ALFA BETA', None))   # nume din două cuvinte, rând nou între ele
        # Jakarinos r2 P2: prefixul unui nume compus (continuat prin spațiu sau „&”) nu confirmă numele scurt
        self.assertEqual(extrage.laborator_pagina({'lighton': 'SC ALFA SRL', 'mineru': 'SC ALFA BETA SRL'}), (None, 'laborator_nesigur'))
        self.assertEqual(extrage.laborator_pagina({'lighton': 'SC ALFA BETA SRL', 'mineru': 'SC ALFA BETA GAMMA SRL'}), (None, 'laborator_nesigur'))
        self.assertEqual(extrage.laborator_pagina({'lighton': 'SC ALFA SRL', 'mineru': 'SC ALFA & BETA SRL'}), (None, 'laborator_nesigur'))
        # fără marcajul S.R.L. la un cititor numele NU e confirmat de acel cititor (nici la sfârșit de rând / de text): nesigur
        self.assertEqual(extrage.laborator_pagina({'lighton': 'SC ALFA SRL', 'mineru': 'SC ALFA\nStr. X'}), (None, 'laborator_nesigur'))
        self.assertEqual(extrage.laborator_pagina({'lighton': 'SC ALFA SRL', 'mineru': 'NOT TESTING SC ALFA'}), (None, 'laborator_nesigur'))
        self.assertEqual(extrage.laborator_pagina({'lighton': 'SC ALFA SRL', 'mineru': 'SC ALFA SIBIU'}), (None, 'laborator_nesigur'))   # continuat cu alt cuvânt = alt nume posibil
        # Jakarinos r4 P2: numele continuat pe rândul următor nu confirmă prefixul (candidatul întreg „ALFA BETA” nu e în celălalt cititor)
        self.assertEqual(extrage.laborator_pagina({'lighton': 'SC ALFA SRL', 'mineru': 'SC ALFA\nBETA SRL'}), (None, 'laborator_nesigur'))
        self.assertEqual(extrage.laborator_pagina({'lighton': 'SC ALFA\nBETA SRL', 'mineru': 'SC ALFA BETA S.R.L.'}), ('ALFA BETA', None))
        # Jakarinos r3 P2: continuările cu diacritice / alte semne nu sunt în lista albă → nesigur (lista albă = DOAR marcajul S.R.L. / S.A.L.)
        self.assertEqual(extrage.laborator_pagina({'lighton': 'SC ALFA SRL', 'mineru': 'SC ALFA ȘTIINȚIFIC SRL'}), (None, 'laborator_nesigur'))
        self.assertEqual(extrage.laborator_pagina({'lighton': 'SC ALFA SRL', 'mineru': 'SC ALFA–BETA SRL'}), (None, 'laborator_nesigur'))
        self.assertEqual(extrage.laborator_pagina({'lighton': 'SC ALFA SRL', 'mineru': 'SC ALFA.BETA SRL'}), (None, 'laborator_nesigur'))
        self.assertEqual(extrage.laborator_pagina({'lighton': 'SC ALFA SRL', 'mineru': 'SC ALFA, Sibiu'}), (None, 'laborator_nesigur'))
        self.assertEqual(extrage.laborator_pagina({'lighton': 'SC ALFA SRL', 'mineru': 'SC ALFA® SRL'}), (None, 'laborator_nesigur'))
        self.assertEqual(extrage.laborator_pagina({'lighton': 'Laborator NDT', 'mineru': 'Laborator'}), (None, 'laborator_necitit'))
        self.assertEqual(extrage.laborator_pagina({'mineru': 'SC ALFA SRL'}), (None, 'laborator_nesigur'))   # un singur cititor nu ajunge
        # cititorii nu sunt de acord → fără laborator, cu informație; niciunul nu-l citește → „necitit”
        p = pdf_standard()
        p[0] = {'lighton': raport_paut('501', '05.10.2025', laborator='S.C. ALTLAB S.R.L.'), 'mineru': raport_paut('501', '05.10.2025')}
        b = self.pdf(p)['buletine'][0]
        self.assertIsNone(b['laborator'])
        self.assertIn('laborator_nesigur', b['info'])
        self.assertEqual(b['stare'], 'local_sigur')     # laboratorul e informativ: nu trimite buletinul la AI
        p = pdf_standard()
        p[0] = {k: raport_paut('501', '05.10.2025', laborator='Laborator NDT') for k in ('lighton', 'mineru')}
        b = self.pdf(p, nume='b.pdf')['buletine'][0]
        self.assertIsNone(b['laborator'])
        self.assertIn('laborator_necitit', b['info'])

    def test_acelasi_numar_in_ani_diferiti_sunt_buletine_diferite(self):
        # laboratorul reia numerotarea anual: „362 / 05.10.2025” și „362 / 01.10.2026” sunt DOUĂ rapoarte, chiar consecutive în același PDF
        r26 = [('GAZPET TR1 S%d' % n, '-', '-', '-', '-', '-', 'Accepted', '30.09.2026', '') for n in (30, 31)]
        p = [
            {k: raport_paut('362', '05.10.2025') for k in ('lighton', 'mineru')},
            {'lighton': anexa_paut('362', '05.10.2025', PAUT_RANDURI, stil='lighton'), 'mineru': anexa_paut('362', '05.10.2025', PAUT_RANDURI)},
            {k: raport_paut('362', '01.10.2026') for k in ('lighton', 'mineru')},
            {'lighton': anexa_paut('362', '01.10.2026', r26, stil='lighton'), 'mineru': anexa_paut('362', '01.10.2026', r26)},
        ]
        f = self.pdf(p, nume='PAUT 362 x2.pdf')
        self.assertEqual([(b['numar'], b['data'], b['pagini'], b['stare'], len(b['randuri'])) for b in f['buletine']],
                         [('362', '2025-10-05', [1, 2], 'local_sigur', 4), ('362', '2026-10-01', [3, 4], 'local_sigur', 2)])
        # anul de pe pagina de raport confirmă data din antetul anexei; altul = informație (nu schimbă starea)
        self.assertNotIn('an_neconfirmat_pe_pagina_de_raport', f['buletine'][0]['info'])
        p[2] = {k: raport_paut('362', '01.10.2025') for k in ('lighton', 'mineru')}
        b = self.pdf(p, nume='an.pdf')['buletine'][1]
        self.assertIn('an_neconfirmat_pe_pagina_de_raport', b['info'])
        self.assertEqual(b['stare'], 'local_sigur')

    def test_remedierea_numerotata_e_aceeasi_sudura(self):
        # T9 real: S438 respinsă → S438R respinsă → S438R2 admisă (spec v1.3 D1; normalizatorul 20270120a): aceeași cheie T1S438, remedierea 0 / 1 / 2;
        # trei rânduri distincte (identitatea rândului = cheie + remediere), buletinul rămâne sigur; R1 / R0 = nepotrivit (ambiguu)
        alt = copy.deepcopy(PAUT_RANDURI) + [
            ('GAZPET TR1 S438', '10', '20', '10', '1', '5', 'Rejected', '01.10.2025', ''),
            ('GAZPET TR1 S438R', '12', '18', '6', '1', '4', 'Rejected', '03.10.2025', ''),
            ('GAZPET TR1 S438R2', '-', '-', '-', '-', '-', 'Accepted', '05.10.2025', ''),
        ]
        p = pdf_standard()
        p[1] = {'lighton': anexa_paut('501', '05.10.2025', alt, stil='lighton'), 'mineru': anexa_paut('501', '05.10.2025', alt)}
        f = self.pdf(p)
        b = f['buletine'][0]
        self.assertEqual(b['stare'], 'local_sigur', b['motive'])
        r = [x for x in b['randuri'] if x['cod_raw'].startswith('GAZPET TR1 S438')]
        self.assertEqual([(x['cod'], x['refacuta'], x['remediere'], x['rezultat']) for x in r],
                         [('T1S438', False, 0, 'respins'), ('T1S438', True, 1, 'respins'), ('T1S438', True, 2, 'acceptat')])
        self.assertEqual(len(b['randuri']), 7)
        # verificarea PAUT ↔ PM: S438 e doar în PAUT (PM-ul standard n-o are) și remedierea R2 acceptată închide respinsele
        v = f['verificare_paut_pm']
        self.assertEqual(v['doar_paut'], ['T1S438'])
        self.assertNotIn({'metoda': 'PA-UT', 'cod': 'T1S438'}, v['respinse_fara_refacere_acceptata'])
        self.assertIn('T1S438', v['refaceri'])
        # R1 / R0 = nepotrivit remediere_ambigua (eroare de cod, pagina la AI), nu sudură nouă
        amb = copy.deepcopy(PAUT_RANDURI) + [('GAZPET TR1 S438R1', '-', '-', '-', '-', '-', 'Accepted', '05.10.2025', '')]
        p[1] = {'lighton': anexa_paut('501', '05.10.2025', amb, stil='lighton'), 'mineru': anexa_paut('501', '05.10.2025', amb)}
        b = self.pdf(p, nume='r1.pdf')['buletine'][0]
        self.assertEqual(b['stare'], 'ai_necesar')
        self.assertIn('pagina_2:extragere:mineru:cod_remediere_ambigua:GAZPET TR1 S438R1', b['motive'])
        self.assertEqual(extrage._eticheta('T1S438', 0), 'T1S438')
        self.assertEqual(extrage._eticheta('T1S438', 1), 'T1S438R')
        self.assertEqual(extrage._eticheta('T1S438', 2), 'T1S438R2')

    def test_remedierea_numerotata_citita_de_un_singur_cititor_ramane_in_json(self):
        # Jakarinos #1237 r1 P1: un rând citit DOAR de cititorul secundar trebuie să ajungă în JSON (marcat), indiferent de ordinea cititorilor;
        # aici: „S438R2” (R2 = a doua remediere, rând distinct față de S438 și S438R)
        r2 = ('GAZPET TR1 S438R2', '-', '-', '-', '-', '-', 'Accepted', '05.10.2025', '')
        for doar_in, oprit in (('lighton', None), ('mineru', None), ('lighton', 'mineru'), ('mineru', 'lighton')):
            p = pdf_standard()
            cu = copy.deepcopy(PAUT_RANDURI) + [r2]
            p[1] = {'lighton': anexa_paut('501', '05.10.2025', cu if doar_in == 'lighton' else PAUT_RANDURI, stil='lighton'),
                    'mineru': anexa_paut('501', '05.10.2025', cu if doar_in == 'mineru' else PAUT_RANDURI)}
            ok = {(2, oprit): False} if oprit else None
            b = self.pdf(p, ok, nume='r2_%s_%s.pdf' % (doar_in, oprit))['buletine'][0]
            self.assertEqual(b['stare'], 'ai_necesar', (doar_in, oprit))
            self.assertIn('pagina_2:rand_doar_in:%s:T1S438R2' % doar_in, b['motive'], (doar_in, oprit))
            r = [x for x in b['randuri'] if x['cod_raw'] == 'GAZPET TR1 S438R2']
            self.assertEqual(len(r), 1, (doar_in, oprit, [x['cod_raw'] for x in b['randuri']]))
            self.assertEqual((r[0]['cod'], r[0]['remediere'], r[0]['de_verificat']), ('T1S438', 2, ['lipsa_in_celalalt_cititor']), (doar_in, oprit))
            self.assertEqual(len(b['randuri']), 5, (doar_in, oprit))
        # și un rând cu EROARE citit doar de cititorul secundar rămâne în JSON, marcat (nu dispare): cod ambiguu „R1”
        p = pdf_standard()
        cu = copy.deepcopy(PAUT_RANDURI) + [('GAZPET TR1 S438R1', '-', '-', '-', '-', '-', 'Accepted', '05.10.2025', '')]
        p[1] = {'lighton': anexa_paut('501', '05.10.2025', cu, stil='lighton'), 'mineru': anexa_paut('501', '05.10.2025', PAUT_RANDURI)}
        b = self.pdf(p, nume='r1_secundar.pdf')['buletine'][0]
        r = [x for x in b['randuri'] if x['cod_raw'] == 'GAZPET TR1 S438R1']
        self.assertEqual(len(r), 1)
        self.assertEqual(r[0]['de_verificat'], ['extragere:cod_remediere_ambigua', 'lipsa_in_celalalt_cititor'])
        # un rând cu eroare FĂRĂ cod („?”) al cititorului secundar nu se dublează în rânduri (e în motive); un rând cu eroare și cod citit și de
        # cititorul preferat (același cod brut) nu se dublează
        p = pdf_standard()
        rau = copy.deepcopy(PAUT_RANDURI) + [('', '-', '-', '-', '-', '-', 'Accepted', '05.10.2025', '')]
        p[1] = {'lighton': anexa_paut('501', '05.10.2025', rau, stil='lighton'), 'mineru': anexa_paut('501', '05.10.2025', PAUT_RANDURI)}
        b = self.pdf(p, nume='gol.pdf')['buletine'][0]
        self.assertEqual([x['cod_raw'] for x in b['randuri']], [r[0] for r in PAUT_RANDURI])
        self.assertTrue(any('cod_lipsa' in m for m in b['motive']))

    def test_cititor_oprit_dar_identic_ramane_sigur(self):
        f = self.pdf(pdf_standard(), ok={(4, 'lighton'): False})
        self.assertEqual(f['buletine'][1]['stare'], 'local_sigur')
        self.assertTrue(any('cititor_oprit:lighton' in i for i in f['buletine'][1]['info']))

    def test_rezumat_tronson(self):
        d = extrage.extrage_tronson([scrie_citire(self.tmp, 'a.pdf', pdf_standard())], 'T1', 1)
        self.assertEqual((d['format'], d['versiune'], d['tronson']), ('gazpet-ndt-import-dosar', 1, {'cod': 'T1', 'nr': 1}))
        self.assertEqual({k: d['rezumat'][k] for k in ('buletine', 'local_sigur', 'ai_necesar', 'randuri', 'pagini_anexa', 'pagini_anexa_sigure')},
                         {'buletine': 2, 'local_sigur': 2, 'ai_necesar': 0, 'randuri': 7, 'pagini_anexa': 2, 'pagini_anexa_sigure': 2})


class TestAiNecesar(Baza):
    def stare_paut(self, pagini, ok=None):
        b = self.pdf(pagini, ok)['buletine'][0]
        return b['stare'], b['motive']

    def test_rand_lipsa_la_un_cititor(self):
        p = pdf_standard()
        p[1]['lighton'] = anexa_paut('501', '05.10.2025', PAUT_RANDURI[:3], stil='lighton')
        st, mot = self.stare_paut(p)
        self.assertEqual(st, 'ai_necesar')
        self.assertIn('pagina_2:rand_doar_in:mineru:T1S12', mot)

    def test_data_diferita(self):
        p = pdf_standard()
        alt = copy.deepcopy(PAUT_RANDURI)
        alt[0] = alt[0][:7] + ('07.10.2025', '')
        p[1]['lighton'] = anexa_paut('501', '05.10.2025', alt, stil='lighton')
        st, mot = self.stare_paut(p)
        self.assertEqual(st, 'ai_necesar')
        self.assertIn('pagina_2:diferit:T1S10:data_inspectie', mot)

    def test_rezultat_diferit(self):
        p = pdf_standard()
        alt = copy.deepcopy(PAUT_RANDURI)
        alt[3] = alt[3][:6] + ('Rejected',) + alt[3][7:]
        p[1]['mineru'] = anexa_paut('501', '05.10.2025', alt)
        st, mot = self.stare_paut(p)
        self.assertIn('pagina_2:diferit:T1S12:rezultat', mot)

    def test_indicatie_diferita(self):
        p = pdf_standard()
        alt = copy.deepcopy(PAUT_RANDURI)
        alt[1] = ('GAZPET TR1 S11', '40', '55', '15', '1', '7,7', 'Rejected', '01.10.2025', '')
        p[1]['mineru'] = anexa_paut('501', '05.10.2025', alt)
        st, mot = self.stare_paut(p)
        self.assertIn('pagina_2:diferit:T1S11:adancime_mm', mot)

    def test_ambii_cititori_opriti(self):
        st, mot = self.stare_paut(pdf_standard(), ok={(2, 'lighton'): False, (2, 'mineru'): False})
        self.assertIn('pagina_2:ambii_cititori_opriti', mot)

    def test_cititor_lipsa(self):
        p = pdf_standard()
        p[1]['lighton'] = None
        st, mot = self.stare_paut(p)
        self.assertEqual(st, 'ai_necesar')
        self.assertIn('pagina_2:cititor_lipsa:lighton', mot)

    def test_antet_anexa_diferit(self):
        p = pdf_standard()
        p[1]['mineru'] = anexa_paut('501', '06.10.2025', PAUT_RANDURI)
        st, mot = self.stare_paut(p)
        self.assertIn('pagina_2:antet_anexa_diferit', mot)

    def test_cod_alt_tronson(self):
        p = pdf_standard()
        alt = copy.deepcopy(PAUT_RANDURI) + [('GAZPET TR2 S5', '-', '-', '-', '-', '-', 'Accepted', '02.10.2025', '')]
        p[1] = {'lighton': anexa_paut('501', '05.10.2025', alt, stil='lighton'), 'mineru': anexa_paut('501', '05.10.2025', alt)}
        st, mot = self.stare_paut(p)
        self.assertTrue(any(m.startswith('pagina_2:extragere:mineru:cod_alt_tronson') for m in mot), mot)

    def test_rezultat_ilizibil(self):
        p = pdf_standard()
        alt = copy.deepcopy(PAUT_RANDURI)
        alt[0] = alt[0][:6] + ('Acceptd',) + alt[0][7:]
        p[1] = {'lighton': anexa_paut('501', '05.10.2025', alt, stil='lighton'), 'mineru': anexa_paut('501', '05.10.2025', alt)}
        st, mot = self.stare_paut(p)
        self.assertTrue(any('rezultat_lipsa' in m for m in mot), mot)

    def test_fara_marcaj_final(self):
        p = pdf_standard()
        p[1] = {'lighton': anexa_paut('501', '05.10.2025', PAUT_RANDURI, final=False, stil='lighton'),
                'mineru': anexa_paut('501', '05.10.2025', PAUT_RANDURI, final=False)}
        st, mot = self.stare_paut(p)
        self.assertIn('fara_marcaj_final', mot)

    def test_pagina_de_anexa_lipsa(self):
        p = pdf_standard()
        p[1] = {'lighton': anexa_paut('501', '05.10.2025', PAUT_RANDURI, pagina=(1, 2), stil='lighton'),
                'mineru': anexa_paut('501', '05.10.2025', PAUT_RANDURI, pagina=(1, 2))}
        st, mot = self.stare_paut(p)
        self.assertIn('pagini_anexa_incomplete:1', mot)

    def test_nr_crt_cu_gol(self):
        p = pdf_standard()
        p[3] = {k: anexa_mt('502', '05.10.2025', MT_RANDURI, start_crt=['1.', '2.', '4.']) for k in ('lighton', 'mineru')}
        b = self.pdf(p)['buletine'][1]
        self.assertEqual(b['stare'], 'ai_necesar')
        self.assertIn('nr_crt_discontinuu', b['motive'])
        self.assertIsNone(b['nr_randuri_tiparit'])

    def test_metoda_raport_contrazice_tabelul(self):
        p = pdf_standard()
        p[0] = {k: raport_mt('501', '05.10.2025') for k in ('lighton', 'mineru')}
        st, mot = self.stare_paut(p)
        self.assertIn('metoda_raport_MT_tabel_PAUT', mot)

    def test_rand_cu_rezultat_dar_fara_cod_nu_dispare(self):
        p = pdf_standard()
        alt = copy.deepcopy(PAUT_RANDURI)
        alt[3] = ('',) + alt[3][1:]
        p[1] = {'lighton': anexa_paut('501', '05.10.2025', alt, stil='lighton'), 'mineru': anexa_paut('501', '05.10.2025', alt)}
        b = self.pdf(p)['buletine'][0]
        self.assertEqual(b['stare'], 'ai_necesar')
        self.assertTrue(any('cod_lipsa' in m for m in b['motive']), b['motive'])
        self.assertIn('?', [r['cod_raw'] for r in b['randuri']])

    def test_seria_tevii_nu_e_cod(self):
        self.assertIsNone(extrage.RE_COD.match('Acc. Gazpet pipe book'))
        self.assertIsNotNone(extrage.RE_COD.match('GAZPET TR1 S148'))
        self.assertIsNotNone(extrage.RE_COD.match('T1S148R'))

    def test_rand_pierdut_de_ambii_cititori_la_paut_prins_de_pm(self):
        p = pdf_standard()
        p[1] = {'lighton': anexa_paut('501', '05.10.2025', PAUT_RANDURI[:3], stil='lighton'), 'mineru': anexa_paut('501', '05.10.2025', PAUT_RANDURI[:3])}
        paut, pm = self.pdf(p)['buletine']
        self.assertEqual(paut['stare'], 'ai_necesar')
        self.assertIn('suduri_lipsa_fata_de_pm:T1S12', paut['motive'])
        self.assertEqual(pm['stare'], 'local_sigur')

    def test_rand_pierdut_la_pm_prins_de_paut(self):
        p = pdf_standard()
        p[3] = {k: anexa_mt('502', '05.10.2025', MT_RANDURI[:2]) for k in ('lighton', 'mineru')}
        paut, pm = self.pdf(p)['buletine']
        self.assertEqual((paut['stare'], pm['stare']), ('local_sigur', 'ai_necesar'))
        self.assertIn('suduri_lipsa_fata_de_paut:T1S12', pm['motive'])

    def test_rand_ilizibil_la_ambii_cititori_nu_dispare(self):
        # Jakarinos r1 P1: cod și rezultat nerecunoscute la AMBII cititori → rândul nu mai poate dispărea
        p = pdf_standard()
        alt = copy.deepcopy(PAUT_RANDURI) + [('G4ZPET TR1 S13', '-', '-', '-', '-', '-', 'Rejectcd', '01.10.2025', '')]
        p[1] = {'lighton': anexa_paut('501', '05.10.2025', alt, stil='lighton'), 'mineru': anexa_paut('501', '05.10.2025', alt)}
        b = self.pdf(p)['buletine'][0]
        self.assertEqual(b['stare'], 'ai_necesar')
        self.assertTrue(any('rand_neinterpretat' in m for m in b['motive']), b['motive'])

    def test_rand_complet_ilizibil_cu_refacerea_prezenta_nu_dispare(self):
        # Jakarinos r2 P1: „64ZPE7 TR1 S11 / Reje cted / O1.1O.2O25” la ambii cititori; S11R acceptată rămâne și e și în PM
        p = pdf_standard()
        alt = copy.deepcopy(PAUT_RANDURI)
        alt[1] = ('64ZPE7 TR1 S11', '40', '55', '15', '1', '7,1', 'Reje cted', 'O1.1O.2O25', '')
        p[1] = {'lighton': anexa_paut('501', '05.10.2025', alt, stil='lighton'), 'mineru': anexa_paut('501', '05.10.2025', alt)}
        b = self.pdf(p)['buletine'][0]
        self.assertEqual(b['stare'], 'ai_necesar')
        self.assertTrue(any('rand_neinterpretat' in m for m in b['motive']), b['motive'])

    def test_rand_ilizibil_in_th_sau_cu_observatie_inspection_nu_e_antet(self):
        # Jakarinos r3 P1: rândul ilizibil citit în <th> sau cu observația „Inspection repeated” nu se mai ia drept antet
        rau = ('64ZPE7 TR1 S11', '40', '55', '15', '1', '7,1', 'Reje cted', 'O1.1O.2O25', 'Inspection repeated')
        for th, poz in ((False, 1), (True, 1), (False, 0), (True, 0)):   # și ca PRIM rând al corpului (înaintea oricărui rând bun)
            p = pdf_standard()
            alt = copy.deepcopy(PAUT_RANDURI)
            alt[1] = PAUT_RANDURI[0] if poz == 0 else alt[1]
            alt[poz] = rau
            def f(t):
                if not th:
                    return t
                s = ''.join('<td>%s</td>' % x for x in (rau[0], 'Acc. Gazpet pipe book') + rau[1:])
                return t.replace(s, s.replace('<td>', '<th>').replace('</td>', '</th>'))
            p[1] = {'lighton': f(anexa_paut('501', '05.10.2025', alt, stil='lighton')), 'mineru': f(anexa_paut('501', '05.10.2025', alt))}
            if th:
                self.assertIn('<th>64ZPE7 TR1 S11</th>', p[1]['mineru'])
            b = self.pdf(p, nume='th%d_%d.pdf' % (th, poz))['buletine'][0]
            self.assertEqual(b['stare'], 'ai_necesar', (th, poz))
            self.assertTrue(any('rand_neinterpretat' in m for m in b['motive']), (th, poz, b['motive']))

    def test_rand_respins_cu_observatie_iscir_nu_e_auxiliar(self):
        # Jakarinos r4 P1: „ISCIR” în observații nu face rândul auxiliar; tot rândul trebuie să fie de semnături
        p = pdf_standard()
        alt = copy.deepcopy(PAUT_RANDURI)
        alt[1] = ('64ZPE7 TR1 S11', '40', '55', '15', '1', '7,1', 'Reje cted', 'O1.1O.2O25', 'ISCIR')
        p[1] = {'lighton': anexa_paut('501', '05.10.2025', alt, stil='lighton'), 'mineru': anexa_paut('501', '05.10.2025', alt)}
        b = self.pdf(p)['buletine'][0]
        self.assertEqual(b['stare'], 'ai_necesar')
        self.assertTrue(any('rand_neinterpretat' in m for m in b['motive']), b['motive'])
        self.assertFalse(extrage._e_rand_auxiliar(['ISCIR', 'Head of NDT Laboratory', '01.10.2025']))
        self.assertFalse(extrage._e_rand_auxiliar(['Head of NDT Laboratory', '40']))
        self.assertFalse(extrage._e_rand_auxiliar(['Head of NDT Laboratory', 'fisura la radacina']))   # o celulă care nu e de laborator
        self.assertFalse(extrage._e_rand_auxiliar(['GAZPET TR1 S11 ISCIR', 'NDT Laboratory']))         # un cod de sudură, chiar cu „ISCIR”
        self.assertTrue(extrage._e_rand_auxiliar(['Head of NDT Laboratory', 'NDT Laboratory', '']))
        self.assertTrue(extrage._e_rand_auxiliar(['Eng. A B', 'Phys. C D']))

    def test_unitatea_indicatiilor_e_verificata(self):
        # Jakarinos r4 P1: „Depth (cm)” (sau fără unitate) → antet neconform, nu valoare în mm
        for alta in ('Depth (cm)', 'Depth'):
            p = pdf_standard()
            def f(t):
                return t.replace('<th>Depth (mm)</th>', '<th>%s</th>' % alta).replace('<td>Depth (mm)</td>', '<td>%s</td>' % alta)
            p[1] = {'lighton': f(anexa_paut('501', '05.10.2025', PAUT_RANDURI, stil='lighton')), 'mineru': f(anexa_paut('501', '05.10.2025', PAUT_RANDURI))}
            self.assertIn('<td>%s</td>' % alta, p[1]['mineru'])
            b = self.pdf(p, nume='u_%s.pdf' % alta.replace(' ', ''))['buletine'][0]
            self.assertEqual(b['stare'], 'ai_necesar', alta)
            self.assertTrue(any('antet_unitate' in m for m in b['motive']), (alta, b['motive']))

    def test_rand_ilizibil_dupa_marcaj_nu_dispare(self):
        # Jakarinos r5 P1: rândul respins ilizibil DUPĂ „****” → eroare, nu sărit
        p = pdf_standard()
        alt = [r for i, r in enumerate(PAUT_RANDURI) if i != 1]
        rau = ''.join('<td>%s</td>' % x for x in ('64ZPE7 TR1 S11', 'Acc. Gazpet pipe book', '40', '55', '15', '1', '7,1', 'Reje cted', 'O1.1O.2O25', ''))
        def f(stil):
            t = anexa_paut('501', '05.10.2025', alt, stil=stil)
            i = t.index('<td>**********</td>' if stil == 'mineru' else '<td>**********</td>')
            j = t.index('</tr>', i) + len('</tr>')
            return t[:j] + '<tr>' + rau + '</tr>' + t[j:]
        p[1] = {'lighton': f('lighton'), 'mineru': f('mineru')}
        self.assertIn('64ZPE7', p[1]['mineru'])
        b = self.pdf(p)['buletine'][0]
        self.assertEqual(b['stare'], 'ai_necesar')
        self.assertTrue(any('rand_dupa_final' in m for m in b['motive']), b['motive'])

    def test_rand_ca_text_in_afara_tabelului_nu_dispare(self):
        # Jakarinos r5 P1: rândul respins scris de cititor ca text simplu, după tabel → extragere incompletă
        p = pdf_standard()
        alt = [r for i, r in enumerate(PAUT_RANDURI) if i != 1]
        for text in ('64ZPE7 TR1 S11 | 40 | 55 | Reje cted | O1.1O.2O25', 'GAZPET TR1 S11 Rejected 01.10.2025'):
            p[1] = {k: anexa_paut('501', '05.10.2025', alt, stil=k) + '\n\n' + text + '\n' for k in ('lighton', 'mineru')}
            b = self.pdf(p, nume='afara_%d.pdf' % len(text))['buletine'][0]
            self.assertEqual(b['stare'], 'ai_necesar', text)
            self.assertTrue(any('date_in_afara_tabelului' in m for m in b['motive']), (text, b['motive']))
        # și text rătăcit în tabel, în afara celulelor; și un tabel separat, fără antet, cu un rând ilizibil
        # (fiecare gardă e verificată pe motivul ei, nu doar pe stare: numitorul de coduri ar prinde oricum aceste cazuri)
        for extra, motiv in (('<table><tr>64ZPE7 TR1 S11 Reje cted</tr></table>', 'date_in_afara_tabelului'),
                             ('<table><tr><td>64ZPE7 TR1 S11</td><td>Reje cted</td><td>O1.1O.2O25</td></tr></table>', 'rand_neinterpretat')):
            p[1] = {k: anexa_paut('501', '05.10.2025', alt, stil=k) + '\n' + extra for k in ('lighton', 'mineru')}
            b = self.pdf(p, nume='extra_%d.pdf' % len(extra))['buletine'][0]
            self.assertEqual(b['stare'], 'ai_necesar', extra)
            self.assertTrue(any(motiv in m for m in b['motive']), (extra, b['motive']))
        # Jakarinos r6 P1: codul fără „R” („T1S11”) în text liber; un rând <th> cu date într-un tabel separat
        for extra, motiv in (('\nT1S11 | 40 | 55 | Reje cted | O1.1O.2O25\n', 'date_in_afara_tabelului'),
                             ('<table><tr><th>GAZPET TR1 S11</th><th>Rejected</th><th>01.10.2025</th></tr></table>', 'antet_tabel_fara_antet')):
            p[1] = {k: anexa_paut('501', '05.10.2025', alt, stil=k) + '\n' + extra for k in ('lighton', 'mineru')}
            b = self.pdf(p, nume='r6_%d.pdf' % len(extra))['buletine'][0]
            self.assertEqual(b['stare'], 'ai_necesar', extra)
            self.assertTrue(any(motiv in m for m in b['motive']), (extra, b['motive']))
        # textul obișnuit din afara tabelului (subsol, autorizații) nu e semnal
        p[1] = {k: anexa_paut('501', '05.10.2025', PAUT_RANDURI, stil=k) + '\nThis report is only for the welds listed in it\nAUT. NR. 4023/12.05.2023\n' for k in ('lighton', 'mineru')}
        self.assertEqual(self.pdf(p, nume='subsol.pdf')['buletine'][0]['stare'], 'local_sigur')

    def test_cod_in_antet_cu_entitati_sau_etichete_interioare(self):
        # Jakarinos r7 P1: „Notes T1&nbsp;S11 Rejected” / „Notes T1<span>S11</span> Rejected” în antet → nu antet, rândul nu dispare
        alt = [r for i, r in enumerate(PAUT_RANDURI) if i != 1]
        for forma in ('T1&nbsp;S11', 'T1<span>S11</span>', 'T1S11'):
            p = pdf_standard()
            def f(t):
                return t.replace('<td rowspan="2">Notes</td>', '<td rowspan="2">Notes %s Rejected</td>' % forma).replace('<th>Notes</th>', '<th>Notes %s Rejected</th>' % forma)
            p[1] = {'lighton': f(anexa_paut('501', '05.10.2025', alt, stil='lighton')), 'mineru': f(anexa_paut('501', '05.10.2025', alt))}
            self.assertIn('Notes %s' % forma, p[1]['mineru'])
            b = self.pdf(p, nume='ent_%d.pdf' % len(forma))['buletine'][0]
            self.assertEqual(b['stare'], 'ai_necesar', forma)
            self.assertTrue(b['motive'], forma)
        # un rând cu cod nu e antet de anexă (cel mult „alt”, verificat apoi ca rând de date)
        self.assertNotEqual(extrage._e_antet([{'text': 'Notes T1 S11', 'th': True, 'colspan': 1}, {'text': 'Weld number', 'th': True, 'colspan': 1}]), 'anexa')

    def test_numitorul_independent_al_codurilor(self):
        # aparițiile de cod nu pot depăși rândurile găsite. (a) pe textul BRUT: un cod într-un comentariu HTML (parserul nu-l vede deloc)
        alt = [r for i, r in enumerate(PAUT_RANDURI) if i != 1]
        p = pdf_standard()
        p[1] = {k: anexa_paut('501', '05.10.2025', alt, stil=k) + '\n<!-- GAZPET TR1 S11 Rejected -->' for k in ('lighton', 'mineru')}
        b = self.pdf(p)['buletine'][0]
        self.assertEqual(b['stare'], 'ai_necesar')
        self.assertTrue(any('ancore_cod_4_peste_randuri_3' in m for m in b['motive']), b['motive'])
        # (b) pe textul DECODAT: „T1&nbsp;S12” într-o celulă de observații (brut nu se potrivește, decodat da)
        r = extrage.citeste_anexa(anexa_paut('501', '05.10.2025', [PAUT_RANDURI[0][:8] + ('vezi T1&nbsp;S12',)]), 1)
        self.assertTrue(any(e['eroare'] == 'ancore_cod_2_peste_randuri_1' for e in r['erori']), r['erori'])
        # (c) Jakarinos r8 P1, combinat: rândul respins doar în comentariu + un rând păstrat scris „GAZPET TR1&nbsp;S10”
        p = pdf_standard()
        pastrate = [('GAZPET TR1&nbsp;S10',) + PAUT_RANDURI[0][1:]] + alt[1:]
        p[1] = {k: anexa_paut('501', '05.10.2025', pastrate, stil=k) + '\n<!-- GAZPET TR1 S11 Rejected -->' for k in ('lighton', 'mineru')}
        self.assertIn('TR1&nbsp;S10', p[1]['mineru'])
        b = self.pdf(p, nume='combinat.pdf')['buletine'][0]
        self.assertEqual(b['stare'], 'ai_necesar')
        self.assertTrue(any('ancore_cod_4_peste_randuri_3' in m for m in b['motive']), b['motive'])

    def test_numitorul_cu_separatori_in_interiorul_codului(self):
        # Jakarinos r9 P1: rândul respins doar în comentariu + un rând păstrat scris „GAZPET TR1<br>S10” / cu rând nou literal / „&#10;”
        alt = [r for i, r in enumerate(PAUT_RANDURI) if i != 1]
        for i_sep, sep in enumerate(('<br>', '\n', '&#10;', '<br/>', '&nbsp;')):
            p = pdf_standard()
            pastrate = [('GAZPET TR1%sS10' % sep,) + PAUT_RANDURI[0][1:]] + alt[1:]
            p[1] = {k: anexa_paut('501', '05.10.2025', pastrate, stil=k) + '\n<!-- GAZPET TR1 S11 Rejected -->' for k in ('lighton', 'mineru')}
            b = self.pdf(p, nume='sep_%d.pdf' % i_sep)['buletine'][0]
            self.assertEqual(b['stare'], 'ai_necesar', repr(sep))
            self.assertTrue(any('ancore_cod_4_peste_randuri_3' in m for m in b['motive']), (repr(sep), b['motive']))

    def test_numitorul_cu_delimitare_html_corecta(self):
        # Jakarinos r10 P1: „>” în comentariu / atribut nu mai taie numărătoarea; și un cod citit ca nume de etichetă („<T1S11 Rejected>”)
        alt = [r for i, r in enumerate(PAUT_RANDURI) if i != 1]
        for i_x, extra in enumerate(('<!-- result > GAZPET TR1 S11 Rejected -->', '<span title="result > GAZPET TR1 S11 Rejected"></span>',
                                     '<T1S11 Rejected>', '<![CDATA[ GAZPET TR1 S11 Rejected ]]>', '<?x GAZPET TR1 S11 ?>',
                                     # Jakarinos r11 P1: codul fragmentat de parser în nume / atribute, sau aruncat dintr-o etichetă de închidere
                                     '<GAZPET TR1 S11 Rejected>', '</span GAZPET TR1 S11 Rejected>', '<GAZPET TR1 S11 Rejected/>',
                                     '<td GAZPET TR1 S11 Rejected></td>')):
            p = pdf_standard()
            p[1] = {k: anexa_paut('501', '05.10.2025', alt, stil=k) + '\n' + extra for k in ('lighton', 'mineru')}
            b = self.pdf(p, nume='html_%d.pdf' % i_x)['buletine'][0]
            self.assertEqual(b['stare'], 'ai_necesar', extra)
            self.assertTrue(any('ancore_cod_4_peste_randuri_3' in m for m in b['motive']), (extra, b['motive']))

    def test_numara_coduri(self):
        n = lambda s: extrage.numara_coduri('<table><tr>%s</tr></table>' % s)
        self.assertEqual(n('<td>GAZPET TR1 S10</td><td>T1<span>S11</span></td>'), 2)
        self.assertEqual(n('<td>GAZPET TR1&nbsp;S10</td><!-- GAZPET TR1 S11 -->'), 2)          # decodat + comentariu, fără dublare
        self.assertEqual(n('<td title="T1S12">x</td><td>T1S13</td>'), 2)                       # și din atribute; celulele nu se lipesc
        self.assertEqual(n('<td title="GAZPET TR1&nbsp;S12">x</td>'), 1)                      # atributul decodat ca o celulă
        self.assertEqual(n('<td>x</td><!-- a > GAZPET TR1 S12 -->'), 1)                         # „>” în comentariu
        self.assertEqual(n('<td title="a > GAZPET TR1 S12">x</td>'), 1)                        # „>” în atribut ghilimelat
        self.assertEqual(n('<td>x</td><GAZPET TR1 S12 Rejected>'), 1)                          # textul brut al etichetei, nefragmentat
        self.assertEqual(n('<td>x</td></span GAZPET TR1 S12>'), 1)                             # eticheta de închidere, integral
        self.assertEqual(n('<td>x<br/>y</td><img alt="x"/>'), 0)                               # etichetele obișnuite nu numără nimic
        self.assertEqual(n('<td>T1</td><td>S5</td>'), 0)                                       # două celule vecine nu fac un cod fals
        self.assertEqual(n('<td>GAZPET TR1<br>S10</td><td>TR1&#10;S11</td>'), 2)                # aceeași normalizare ca parserul
        n = extrage.numara_coduri
        # citire tăiată la mijlocul unei etichete / al unei declarații, la final (cititor oprit de gardă)
        self.assertEqual(n('<table><tr><td>x</td></tr></table><td title="GAZPET TR1 S12'), 1)
        self.assertEqual(n('<table><tr><td>x</td></tr></table><!-- GAZPET TR1 S12'), 1)
        self.assertEqual(n('<!DOCTYPE GAZPET TR1 S12><table></table>'), 1)
        self.assertEqual(n('abc <td GAZPET TR1 S12'), 1)
        self.assertEqual(n('<table></table></ GAZPET TR1 S12>'), 1)        # „bogus comment”: o singură dată (Jakarinos r12 P2)
        self.assertEqual(n('<table></table></td GAZPET TR1 S12>'), 1)      # etichetă de închidere obișnuită: o dată
        self.assertEqual(n('T1S14 în afara tabelului <table><tr><td>x</td></tr></table>'), 1)    # textul exterior
        self.assertEqual(n('GAZPET TR1 S10 GAZPET TR1 S10R'), 2)
        self.assertEqual(n('UT/PA-UT/TOFD-UT-Ed.1 AUT. NR. 4023/12.05.2023 ISIM CERT UT2-level II'), 0)

    def test_rand_fara_nicio_ancora_de_cod_cu_observatie_inspection_nu_e_antet(self):
        # codul citit atât de greșit încât nu mai are forma T…S… (nicio ancoră pentru numitor): doar garda „fiecare celulă e etichetă” îl prinde
        rau = ('G4ZPE7 7R1 511', '40', '55', '15', '1', '7,1', 'Reje cted', 'O1.1O.2O25', 'Inspection repeated')
        p = pdf_standard()
        alt = copy.deepcopy(PAUT_RANDURI)
        alt[1] = PAUT_RANDURI[0]
        alt[0] = rau
        p[1] = {'lighton': anexa_paut('501', '05.10.2025', alt, stil='lighton'), 'mineru': anexa_paut('501', '05.10.2025', alt)}
        self.assertIsNone(extrage.RE_COD_LIBER.search(rau[0]))
        b = self.pdf(p)['buletine'][0]
        self.assertEqual(b['stare'], 'ai_necesar')
        self.assertTrue(any('rand_neinterpretat' in m for m in b['motive']), b['motive'])

    def test_antet_repetat_in_corpul_tabelului_e_eroare(self):
        # după primul rând de date, un rând „de antet” nu mai e sărit (antetul se acceptă doar înaintea corpului)
        p = pdf_standard()
        t = anexa_mt('502', '05.10.2025', MT_RANDURI)
        rep = '<tr><td>Nr.Crt. /no.Crt</td><td>Nr. Sudura / Weldsposition</td><td colspan="2">Serii tevi /Series of pipes</td><td>Rezultat /Result</td><td>Data Verificarii/ Inspectiondate</td><td>Observatii /Notifications</td></tr>'
        t = t.replace('<tr><td>2.</td>', rep + '<tr><td>2.</td>', 1)
        p[3] = {k: t for k in ('lighton', 'mineru')}
        self.assertTrue(any('rand_neinterpretat' in m for m in self.pdf(p)['buletine'][1]['motive']))

    def test_schema_e_a_fiecarui_tabel(self):
        # Jakarinos r3 P1: al doilea tabel cu Depth înaintea lui Height își folosește PROPRIUL antet; un tabel fără antet = eroare
        p = pdf_standard()
        t1 = anexa_paut('501', '05.10.2025', PAUT_RANDURI[:2])
        doi = [('GAZPET TR1 S11R', '-', '-', '-', '7,1', '1', 'Accepted', '03.10.2025', ''), PAUT_RANDURI[3]]
        t2 = anexa_paut('501', '05.10.2025', doi).split('\n\n', 1)[1].replace('<td>Height (mm)</td><td>Depth (mm)</td>', '<td>Depth (mm)</td><td>Height (mm)</td>')
        # primul tabel se termină după rândurile lui (fără marcaj), al doilea tabel are antetul lui și marcajul de final
        p[1] = {k: t1.split('<tr><td>**********')[0] + '</table>\n' + t2 for k in ('lighton', 'mineru')}
        b = self.pdf(p)['buletine'][0]
        r = {x['cod_raw']: x for x in b['randuri']}
        self.assertEqual((r['GAZPET TR1 S11R']['inaltime_mm'], r['GAZPET TR1 S11R']['adancime_mm']), (1, 7.1))
        # al doilea tabel fără antet propriu
        t3 = '<table>' + ''.join('<tr>' + ''.join('<td>%s</td>' % x for x in (x0[0], 'Acc. Gazpet pipe book') + x0[1:]) + '</tr>' for x0 in doi) + '<tr>' + '<td>**********</td>' * 10 + '</tr></table>'
        p[1] = {k: t1.split('<tr><td>**********')[0] + '</table>\n' + t3 for k in ('lighton', 'mineru')}
        b = self.pdf(p, nume='c.pdf')['buletine'][0]
        self.assertEqual(b['stare'], 'ai_necesar')
        self.assertTrue(any('antet_tabel_fara_antet' in m for m in b['motive']), b['motive'])

    def test_rand_text_oarecare_in_corpul_tabelului_e_eroare(self):
        p = pdf_standard()
        t = anexa_mt('502', '05.10.2025', MT_RANDURI).replace('<tr><td>***</td>', '<tr><td>Observatie generala fara cod</td></tr><tr><td>***</td>')
        p[3] = {k: t for k in ('lighton', 'mineru')}
        self.assertTrue(any('rand_neinterpretat' in m for m in self.pdf(p)['buletine'][1]['motive']))

    def test_indicatiile_dupa_ordinea_din_antet(self):
        # Jakarinos r2 P1: „Depth” înaintea lui „Height” în antet → valorile se atribuie după antet, nu pozițional
        p = pdf_standard()
        doc = copy.deepcopy(PAUT_RANDURI)
        doc[1] = ('GAZPET TR1 S11', '40', '55', '15', '7,1', '1', 'Rejected', '01.10.2025', '')   # ordinea din document: adâncime, înălțime
        def inv(t):
            return (t.replace('<th>Height (mm)</th><th>Depth (mm)</th>', '<th>Depth (mm)</th><th>Height (mm)</th>')
                     .replace('<td>Height (mm)</td><td>Depth (mm)</td>', '<td>Depth (mm)</td><td>Height (mm)</td>'))
        p[1] = {'lighton': inv(anexa_paut('501', '05.10.2025', doc, stil='lighton')), 'mineru': inv(anexa_paut('501', '05.10.2025', doc))}
        self.assertIn('<td>Depth (mm)</td><td>Height (mm)</td>', p[1]['mineru'])
        b = self.pdf(p)['buletine'][0]
        self.assertEqual(b['stare'], 'local_sigur')
        r = b['randuri'][1]
        self.assertEqual((r['inaltime_mm'], r['adancime_mm']), (1, 7.1))

    def test_antet_cu_alta_ordine_a_coloanelor_principale_e_refuzat(self):
        p = pdf_standard()
        def inv(t):
            return (t.replace('<th>Results</th><th>Inspection date</th>', '<th>Inspection date</th><th>Results</th>')
                     .replace('<td rowspan="2">Results</td><td rowspan="2">Inspection date</td>', '<td rowspan="2">Inspection date</td><td rowspan="2">Results</td>'))
        p[1] = {'lighton': inv(anexa_paut('501', '05.10.2025', PAUT_RANDURI, stil='lighton')), 'mineru': inv(anexa_paut('501', '05.10.2025', PAUT_RANDURI))}
        self.assertIn('Inspection date</td><td rowspan="2">Results', p[1]['mineru'])
        b = self.pdf(p)['buletine'][0]
        self.assertEqual(b['stare'], 'ai_necesar')
        self.assertTrue(any('antet_ordine_coloane' in m for m in b['motive']), b['motive'])

    def test_sub_antet_fara_o_indicatie_e_refuzat(self):
        p = pdf_standard()
        def fara(t):   # „Depth” lipsește, „Height” apare de două ori (celula rămâne etichetă de antet)
            return t.replace('<th>Depth (mm)</th>', '<th>Height 2 (mm)</th>').replace('<td>Depth (mm)</td>', '<td>Height 2 (mm)</td>')
        p[1] = {'lighton': fara(anexa_paut('501', '05.10.2025', PAUT_RANDURI, stil='lighton')), 'mineru': fara(anexa_paut('501', '05.10.2025', PAUT_RANDURI))}
        b = self.pdf(p)['buletine'][0]
        self.assertTrue(any('antet_indicatii' in m for m in b['motive']), b['motive'])

    def test_schema_din_antet(self):
        s = extrage.schema_din_antet([['Weld number', 'Series of pipes', 'Indications', 'Results', 'Inspection date', 'Notes'],
                                      ['Start (mm)', 'End (mm)', 'Lengh (mm)', 'Height (mm)', 'Depth (mm)']])
        self.assertEqual(s, {'tip': 'PAUT', 'ordine': extrage.CAMPURI_IND, 'motiv': None})
        s = extrage.schema_din_antet([['Nr.Crt. /no.Crt', 'Nr. Sudura / Weldsposition', 'Serii tevi /Series of pipes', 'Rezultat /ResultAccepted /Rejected',
                                       'Data Verificarii/ Inspectiondate', 'Observatii /Notifications']])
        self.assertEqual(s, {'tip': 'MT', 'ordine': None, 'motiv': None})
        self.assertEqual(extrage.schema_din_antet([['Weld', 'Notes']])['motiv'], 'tip')

    def test_rand_paut_fara_indicatii_nu_e_acceptat(self):
        # Jakarinos r1 P1: antet PAUT, rând fără cele 5 celule de indicații → nu „fără indicații”, ci eroare
        p = pdf_standard()
        def fara_ind(stil):
            t = anexa_paut('501', '05.10.2025', PAUT_RANDURI, stil=stil)
            return t.replace('<td>GAZPET TR1 S12</td><td>Acc. Gazpet pipe book</td><td>-</td><td>-</td><td>-</td><td>-</td><td>-</td>',
                             '<td>GAZPET TR1 S12</td><td>Acc. Gazpet pipe book</td>')
        p[1] = {'lighton': fara_ind('lighton'), 'mineru': fara_ind('mineru')}
        self.assertNotEqual(p[1]['mineru'], anexa_paut('501', '05.10.2025', PAUT_RANDURI))
        b = self.pdf(p)['buletine'][0]
        self.assertEqual(b['stare'], 'ai_necesar')
        self.assertTrue(any('coloane_indicatii' in m for m in b['motive']), b['motive'])

    def test_semnaturile_din_acelasi_tabel_nu_sunt_randuri(self):
        # MinerU pune pe paginile de continuare semnăturile în tabelul anexei: nu sunt rânduri de date (nicio celulă dată / rezultat / cod)
        p = pdf_standard()
        t = anexa_mt('502', '05.10.2025', MT_RANDURI[:2], pagina=(1, 2), final=False).replace(
            '</table>', '<tr><td>Head of NDT Laboratory</td><td>NDT Laboratory</td></tr>'
                        '<tr><td>ISIM CERT No. 0157 / MT2-level II / 07.11.2027</td><td>Nivel 2 PT, MT</td></tr></table>')
        p[3] = {k: t for k in ('lighton', 'mineru')}
        p.append({k: anexa_mt('502', '05.10.2025', MT_RANDURI[2:], pagina=(2, 2), start_crt=3) for k in ('lighton', 'mineru')})
        b = self.pdf(p)['buletine'][1]
        self.assertEqual((b['stare'], b['motive'], len(b['randuri'])), ('local_sigur', [], 3))
        # iar un rând de date ilizibil în aceeași poziție e prins
        p[3] = {k: t.replace('<tr><td>Head of NDT', '<tr><td>3.</td><td>G4ZPET TR1 S12</td><td colspan="2">x</td><td>Acceptcd</td><td>02.10.2025</td><td></td></tr><tr><td>Head of NDT') for k in ('lighton', 'mineru')}
        b = self.pdf(p, nume='b.pdf')['buletine'][1]
        self.assertTrue(any('rand_neinterpretat' in m for m in b['motive']), b['motive'])

    def test_rand_dupa_marcajul_final(self):
        p = pdf_standard()
        t = anexa_mt('502', '05.10.2025', MT_RANDURI)
        t = t.replace('</table>', '<tr><td>4.</td><td>GAZPET TR1 S14</td><td colspan="2">x</td><td>Accepted</td><td>02.10.2025</td><td></td></tr></table>')
        p[3] = {k: t for k in ('lighton', 'mineru')}
        b = self.pdf(p)['buletine'][1]
        self.assertTrue(any('rand_dupa_final' in m for m in b['motive']), b['motive'])

    def test_sudura_dublata_intr_o_citire(self):
        p = pdf_standard()
        alt = copy.deepcopy(PAUT_RANDURI) + [PAUT_RANDURI[0]]
        p[1] = {'lighton': anexa_paut('501', '05.10.2025', alt, stil='lighton'), 'mineru': anexa_paut('501', '05.10.2025', alt)}
        st, mot = self.stare_paut(p)
        self.assertIn('pagina_2:sudura_dublata:lighton:T1S10', mot)


class TestContinuareOcr(Baza):
    """Lot 1 / T3 262 (04.12.2026): anexa PAUT pe 2 pagini, pagina 1/2 citită de OCR „202 / 24.10.2020”, pagina 2/2 „262 / 24.10.2025”."""

    def _pagini(self, nr1, data1, nr2='262', data2='24.10.2025'):
        r1, r2 = PAUT_RANDURI[:2], PAUT_RANDURI[2:]
        return [
            {'lighton': raport_paut('262', '24.10.2025'), 'mineru': raport_paut('262', '24.10.2025')},
            {'lighton': anexa_paut(nr1, data1, r1, pagina=(1, 2), final=False, stil='lighton'), 'mineru': anexa_paut(nr1, data1, r1, pagina=(1, 2), final=False)},
            {'lighton': anexa_paut(nr2, data2, r2, pagina=(2, 2), stil='lighton'), 'mineru': anexa_paut(nr2, data2, r2, pagina=(2, 2))},
            {'lighton': raport_mt('263', '24.10.2025'), 'mineru': raport_mt('263', '24.10.2025')},
            {'lighton': anexa_mt('263', '24.10.2025', MT_RANDURI), 'mineru': anexa_mt('263', '24.10.2025', MT_RANDURI)},
        ]

    def test_aceeasi_anexa_cu_ocr_diferit_e_un_buletin_marcat(self):
        f = self.pdf(self._pagini('202', '24.10.2020'), nume='T3 262 263 24.10.25.pdf')
        self.assertEqual([(b['metoda'], b['pagini']) for b in f['buletine']], [('PA-UT', [1, 2, 3]), ('PM', [4, 5])])
        b = f['buletine'][0]
        self.assertEqual(b['numar'], '262')                       # singurul candidat scris în numele fișierului
        self.assertTrue(any(m.startswith('antet_anexa_ocr_diferit:202|2020-10-24~262|2025-10-24') for m in b['motive']))
        self.assertNotEqual(b['stare'], 'local_sigur')

    def test_fara_numar_in_nume_numarul_ramane_nesigur(self):
        f = self.pdf(self._pagini('202', '24.10.2020'), nume='PAUT si MT.pdf')
        b = f['buletine'][0]
        self.assertIsNone(b['numar'])
        self.assertIn('numar_raport_nesigur', b['motive'])
        self.assertNotEqual(b['stare'], 'local_sigur')

    def test_numerotarea_paginii_2_necitita_de_un_cititor(self):
        # review r1 P1 (forma reală T3 262): MinerU citește „(page 2/2)” ca „(page 212)” → pagina fără numerotare; tot continuare
        pag = self._pagini('202', '24.10.2020')
        pag[2]['mineru'] = pag[2]['mineru'].replace('(page 2/2)', '(page 212)')
        pag[2]['lighton'] = pag[2]['lighton'].replace('(page 2/2)', '(page 212)')
        f = self.pdf(pag, nume='T3 262 263 24.10.25.pdf')
        self.assertEqual([(b['metoda'], b['pagini']) for b in f['buletine']], [('PA-UT', [1, 2, 3]), ('PM', [4, 5])])
        self.assertNotEqual(f['buletine'][0]['stare'], 'local_sigur')

    def test_data_din_numele_fisierului_nu_e_numar(self):
        # review r1 P2: candidații 24 / 26, numele „scan 24.10.2025.pdf” → data nu alege numărul
        f = self.pdf(self._pagini('24', '24.10.2025', nr2='26'), nume='scan 24.10.2025.pdf')
        b = f['buletine'][0]
        self.assertIsNone(b['numar'])
        self.assertIn('numar_raport_nesigur', b['motive'])

    def test_doua_cifre_diferite_sau_pagina_1_raman_buletine_separate(self):
        # numere diferite pe două cifre: nu e confuzie OCR plauzibilă → grupuri separate (comportamentul vechi)
        f = self.pdf(self._pagini('208', '24.10.2025', nr2='262'), nume='T3 262.pdf')
        self.assertEqual(len([b for b in f['buletine'] if b['metoda'] == 'PA-UT']), 2)


class TestRanduriDeVerificat(Baza):
    def test_randurile_ambelor_cititori_raman(self):
        p = pdf_standard()
        p[1]['lighton'] = anexa_paut('501', '05.10.2025', PAUT_RANDURI[:3], stil='lighton')
        r = self.pdf(p)['buletine'][0]['randuri']
        self.assertEqual(len(r), 4)
        self.assertEqual(r[3]['cod'], 'T1S12')
        self.assertIn('lipsa_in_celalalt_cititor', r[3]['de_verificat'])

    def test_indicatii_multiple_in_observatii(self):
        p = pdf_standard()
        alt = copy.deepcopy(PAUT_RANDURI)
        alt[1] = ('GAZPET TR1 S11', '231/740', '264/965', '33/225', '1', '7,1', 'Rejected', '01.10.2025', '')
        p[1] = {'lighton': anexa_paut('501', '05.10.2025', alt, stil='lighton'), 'mineru': anexa_paut('501', '05.10.2025', alt)}
        b = self.pdf(p)['buletine'][0]
        self.assertEqual(b['stare'], 'local_sigur')
        r = b['randuri'][1]
        self.assertEqual([r[k] for k in extrage.CAMPURI_IND], [None, None, None, 1, 7.1])
        self.assertEqual(r['observatii'], 'Indicații multiple: start 231/740; end 264/965; lungime 33/225')
        self.assertEqual(r['de_verificat'], ['indicatii_multiple'])
        self.assertEqual(r['indicatii_document']['start_mm'], '231/740')

    def test_numar_ambiguu_ramane_text(self):
        self.assertEqual(extrage._numar('1.500'), '1.500')
        self.assertEqual(extrage._numar('7,1'), 7.1)
        self.assertEqual(extrage._numar('-'), None)
        self.assertEqual(extrage._numar('15'), 15)

    def test_observatii_diferite_raman_sigure_dar_marcate(self):
        p = pdf_standard()
        a = copy.deepcopy(PAUT_RANDURI)
        a[0] = a[0][:8] + ('fisura',)
        b = copy.deepcopy(PAUT_RANDURI)
        b[0] = b[0][:8] + ('fizura',)
        p[1] = {'lighton': anexa_paut('501', '05.10.2025', a, stil='lighton'), 'mineru': anexa_paut('501', '05.10.2025', b)}
        bul = self.pdf(p)['buletine'][0]
        self.assertEqual(bul['stare'], 'local_sigur')
        self.assertEqual(bul['incerte'][0]['cod'], 'T1S10')
        self.assertIn('observatii_diferite', bul['randuri'][0]['de_verificat'])


class TestTabelHtml(unittest.TestCase):
    def texte(self, html):
        from tabel_html import tabele
        tabs, afara = tabele(html)
        return [[[c['text'] for c in r] for r in t] for t in tabs], afara

    def test_tr_sau_td_neinchise_nu_pierd_randul(self):
        # Jakarinos r6 P1: un </tr> (sau </td>) lipsă nu mai pierde rândul anterior
        t, _ = self.texte('<table><tr><td>a<td>b<tr><td>c</td></tr></table>')
        self.assertEqual(t, [[['a', 'b'], ['c']]])

    def test_tabel_imbricat_nu_pierde_randul_exterior(self):
        t, _ = self.texte('<table><tr><td>x</td><td><table><tr><td>y</td></tr></table></td><td>z</td></tr></table>')
        celule = [[c for r in tab for c in r] for tab in t]
        exterior = next(tab for tab in celule if 'z' in tab)
        self.assertIn('x', exterior)            # rândul exterior rămâne în tabelul lui, nu trece în cel imbricat
        self.assertEqual([tab for tab in celule if 'y' in tab], [['y']])

    def test_text_in_tabel_in_afara_celulelor_merge_la_exterior(self):
        _, afara = self.texte('<table><tr>T1S11 Rejected<td>a</td></tr></table>')
        self.assertIn('T1S11 Rejected', afara)

    def test_ancora_recunoaste_formele_normalizatorului(self):
        for s in ('T1S11', 't 1 - s 11', 'TR1 S11', 'GAZPET TR12-S5', 'Rejected', 'acceptat'):
            self.assertIsNotNone(extrage.RE_ANCORA_AFARA.search(s), s)
        for s in ('This report is only for the welds listed in it', 'AUT. NR. 4023/12.05.2023', 'UT/PA-UT/TOFD-UT-Ed.1, Rev.0', 'ISIM CERT UT2-level II'):
            self.assertIsNone(extrage.RE_ANCORA_AFARA.search(s), s)


class TestCoduriV3InNumarator(unittest.TestCase):
    """Jakarinos r3 P1 (#1246): numărătorul (numara_coduri) și ancora din textul liber (RE_ANCORA_AFARA) recunosc ACEEAȘI familie de coduri ca
    normalizatorul v3 (seriile SA / SW / SR, „S”+SR, BIS / NOU, „TD…”, o serie necunoscută): un cod în plus nu se mai pierde tăcut."""

    def pagina(self, text):
        return extrage.compara_pagina({'pagina': 1, 'cititori': {r: {'ok': True, 'text': text} for r in extrage.CITITORI}}, 1)

    def test_cod_de_serie_in_plus_in_text_liber_sau_comentariu_merge_la_ai(self):
        baza = anexa_mt('1', '01.10.2025', [('T1S1', 'Accepted', '01.10.2025', '')])
        self.assertEqual(self.pagina(baza)['stare'], 'local_sigur')
        for extra in ('<!-- T1S77 -->', '<!-- T1SA77 -->', ' T1SA77 ', '<!-- T1SW5 -->', '<!-- T1 SA 7 -->', '<!-- T1SSR20 -->', ' T1SR20 ',
                      '<!-- GAZPET TR1 SA77 Rejected -->', '<!-- TD1SW5 -->', '<!-- T1SX3 -->', '<!-- T1S77BIS -->', '<!-- T1S77NOU -->',
                      '<!-- T1S77#SA -->', '<span title="T1SA77"></span>', '<T1SA77 Rejected>'):
            p = self.pagina(baza + extra)
            self.assertEqual(p['stare'], 'ai_necesar', extra)
            # în comentariu / atribut / etichetă: numărătorul; în textul liber: ancora „date în afara tabelului” (care se numără și ea ca rând)
            motiv = 'date_in_afara_tabelului' if extra.startswith(' ') else 'ancore_cod_2_peste_randuri_1'
            self.assertTrue(any(motiv in m for m in p['motive']), (extra, p['motive']))
        # ancora singură, fără numărător: codul de serie din textul liber e văzut direct
        for s in ('T1SA77', 'T1 SA 7', 'T1SSR20', 'TD1SW5', 'T1SX3'):
            self.assertIsNotNone(extrage.RE_ANCORA_AFARA.search('vezi ' + s), s)

    def test_randurile_cu_serie_sunt_numarate_o_data_si_raman_sigure(self):
        # pozitiv (L13): o anexă cu S1, SA1, SW1, SSR20, BIS și NOU pe rânduri — fiecare cod e un rând, nimic în plus → local_sigur
        randuri = [(c, 'Accepted', '01.10.2025', '') for c in ('GAZPET TR1 S1', 'GAZPET TR1 SA1', 'T1SW1', 'T1SSR20', 'T1 SA 6', 'T1S191BIS', 'T1S210NOU')]
        text = anexa_mt('1', '01.10.2025', randuri)
        self.assertEqual(extrage.numara_coduri(text), len(randuri))
        p = self.pagina(text)
        self.assertEqual(p['stare'], 'local_sigur', p['motive'])
        # v3.1 (20270125a): traversarea de drum e citită (cheia ei ≠ cheia sudurii de pe traseu); formele TD fără număr / cu număr ciudat sunt
        # citite ca rânduri (nu sărite) și refuzate explicit
        r = extrage.citeste_anexa(anexa_mt('1', '01.10.2025', [('GAZPET TR1 TD14 SW1', 'Accepted', '01.10.2025', ''), ('GAZPET TR1 SW1', 'Accepted', '01.10.2025', ''),
                                                               ('TD1SW5', 'Accepted', '01.10.2025', ''), ('GAZPET TR1 TD SW2', 'Accepted', '01.10.2025', ''),
                                                               ('GAZPET TR1 TD0 SW3', 'Accepted', '01.10.2025', '')]), 1)
        self.assertEqual([(x.get('eroare'), x['_n'].get('cheie')) for x in r['randuri']],
                         [(None, 'T1S1#SW@TD14'), (None, 'T1S1#SW'), (None, 'T1S5#SW@TD1'), ('cod_td_fara_numar', None), ('cod_td_numar', None)])
        # „TR1 TD14 SW1” fără prefix: celula începe cu un cod, iar numărătorul îl vede o dată (nu „TR1” + „TD14 SW1”)
        text = anexa_mt('1', '01.10.2025', [('TR1 TD14 SW1', 'Accepted', '01.10.2025', ''), ('TR1 SW1', 'Accepted', '01.10.2025', '')])
        self.assertEqual(extrage.numara_coduri(text), 2)
        self.assertEqual(self.pagina(text)['stare'], 'local_sigur')
        # v3.2 (20270132a): sudura suplimentară „SW 65/2” e citită (cheia ei ≠ cheia sudurii de bază SW65); „/0” e citit ca rând și refuzat explicit
        r = extrage.citeste_anexa(anexa_mt('1', '01.10.2025', [('GAZPET TR1 SW 65/2', 'Accepted', '01.10.2025', ''), ('GAZPET TR1 SW65', 'Accepted', '01.10.2025', ''),
                                                               ('T1SW61/3', 'Accepted', '01.10.2025', ''), ('GAZPET TR1 SW65/0', 'Accepted', '01.10.2025', '')]), 1)
        self.assertEqual([(x.get('eroare'), x['_n'].get('cheie')) for x in r['randuri']],
                         [(None, 'T1S65#SW/2'), (None, 'T1S65#SW'), (None, 'T1S61#SW/3'), ('cod_suplimentara_numar', None)])
        text = anexa_mt('1', '01.10.2025', [('GAZPET TR1 SW 65/2', 'Accepted', '01.10.2025', ''), ('TR1 SW65', 'Accepted', '01.10.2025', '')])
        self.assertEqual(extrage.numara_coduri(text), 2)
        self.assertEqual(self.pagina(text)['stare'], 'local_sigur')

    def test_familia_numaratorului_acopera_tot_ce_accepta_normalizatorul(self):
        # „aceeași regulă” (L19): orice cod COMPLET acceptat de normalizatorul v3 (tabelul comun SQL / JS / Python + un set generat) e văzut
        # exact o dată de numărător, e ancoră în textul liber și începe o celulă de cod
        from cod_sudura import normalizeaza_cod
        with open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'cazuri_cod_sql.json'), encoding='utf-8') as f:
            coduri = [c['in'] for c in json.load(f)['cazuri'] if c['in']]
        prefixe, tronsoane, sep = ('', 'GAZPET ', 'GAZPET INSTAL '), ('T10', 'TR10', 'T 10', 'T-10', 'T7'), ('', ' ', '-', ' - ')
        serii, nr, rest = ('S', 'SA', 'SW', 'SR', 'SSA', 'SSR', 'S SA', 'S-SW'), ('1', '20', '191', '00191'), ('', 'A', '/A1', 'BIS', 'NOU', 'R', 'R2', 'AR3', 'BISR2', '#SA', '#SR')
        coduri += [p + t + s1 + s + s2 + n + r for p in prefixe for t in tronsoane for s1 in sep for s in serii for s2 in sep for n in nr for r in rest]
        # v3.1: traversarea de drum între tronson și sudură („TR10 TD14 SW1”) și în cheia canonică („T10S1#SW@TD14A”)
        coduri += [p + t + s1 + td + s1 + s + n + r for p in prefixe for t in ('T10', 'TR10', 'T 10') for s1 in sep for td in ('TD14', 'TD 1', 'TD-014')
                   for s in ('S', 'SW', 'SSR') for n in ('1', '20') for r in ('', 'A', 'BIS', 'R2', '#SA', '@TD14')]
        coduri += [t + n + m + r for t in ('T10S', 'TR10 S', 'GAZPET TR10 S') for n in ('1', '191') for m in ('@TD14', '#SW@TD14', '#SA@TD1')
                   for r in ('', 'A', '/A1', 'BIS', 'NOUR2', 'R')]
        # v3.2: sudura suplimentară „/k” (forma de pe buletine / acte „T10SW65/2”, „TR10 SW 65 / 2”, cu traversare, și cheia canonică „T10S65#SW@TD14/2”)
        coduri += [p + t + s1 + s + s2 + n + k + r for p in prefixe for t in ('T10', 'TR10', 'T 10') for s1 in sep for s in ('S', 'SW', 'SSR', 'S SA')
                   for s2 in ('', ' ') for n in ('65', '191') for k in ('/2', ' / 2', '/ 3', '/10') for r in ('', 'BIS', 'R2', 'NOU R')]
        coduri += [t + td + s + n + k for t in ('TR10 ', 'T10') for td in ('TD14 ', 'TD 14 ') for s in ('SW', 'S') for n in ('65', '20') for k in ('/2', ' /3')]
        coduri += [t + n + m + k + r for t in ('T10S', 'TR10 S', 'GAZPET TR10 S') for n in ('65', '191') for m in ('', '#SW', '#SA@TD1', '@TD14')
                   for k in ('/2', '/19') for r in ('', 'BIS', 'R')]
        vazute = 0
        for c in coduri:
            if normalizeaza_cod(c, None)['stare'] != 'ok':
                continue
            vazute += 1
            self.assertEqual(len(extrage.RE_COD_LIBER.findall(c)), 1, c)
            self.assertIsNotNone(extrage.RE_ANCORA_AFARA.search(c), c)
            self.assertIsNotNone(extrage.RE_COD.match(c.strip()), c)
        self.assertGreater(vazute, 3000)
        # și codurile refuzate care arată a cod (necunoscute / ambigue) sunt ancore: nu dispar tăcut (v3.1: TD fără număr / ciudat, „@” ambiguu)
        for c in ('TR10 TD SW1', 'TR10 TD0 SW1', 'TR10 TD1234 SW1', 'TR10 TD14.5 SW1', 'TR10 TD14 SW1RR', 'T10S1#SW@', 'T10S1@TD0',
                  'T10SX1', 'T10 S A1', 'T10SA1#SA', 'T10S1 #SA', 'T10SA1RR', 'T3S191/BIS', 'T12S88?1',
                  # v3.2: „/k” nul / cu zero / cu literă / ambiguu / „/” gol — tot o ancoră, un singur cod (rândul e citit și refuzat cu motiv)
                  'T10SW65/0', 'T10SW65/07', 'T10SW65/', 'T10SW65A/2', 'T10SW65/2A', 'T10SW65/66', 'T10SW65/2/3', 'TR10 TD0 SW65/2'):
            self.assertNotEqual(normalizeaza_cod(c, 10)['stare'], 'ok', c)
            self.assertEqual(len(extrage.RE_COD_LIBER.findall(c)), 1, c)
            self.assertIsNotNone(extrage.RE_ANCORA_AFARA.search(c), c)

    def test_textul_obisnuit_nu_devine_ancora(self):
        # negativ (L13): fără tronson + „S” + cifră nu e cod
        for s in ('UT/PA-UT/TOFD-UT-Ed.1 AUT. NR. 4023/12.05.2023 ISIM CERT UT2-level II', 'SR EN ISO 17640', 'Acc. Gazpet pipe book',
                  'TS 12 SEE', 'STAS 2 SR', 'This report is only for the welds listed in it'):
            self.assertEqual(extrage.RE_COD_LIBER.findall(s), [], s)
            self.assertIsNone(extrage.RE_COD.match(s), s)


class TestPautPm(unittest.TestCase):
    def buletin(self, metoda, randuri):
        return {'metoda': metoda, 'numar': '1', 'randuri': [{'cod': c, 'refacuta': bool(r), 'remediere': int(r), 'rezultat': z, 'data_inspectie': d} for c, r, z, d in randuri]}

    def test_remedierea_a_doua_inchide_respinsele(self):
        # S438 respinsă, S438R respinsă, S438R2 acceptată (în aceeași zi cu R: remedierea mai mare = ultimul rezultat)
        v = extrage.verifica_paut_pm([
            self.buletin('PA-UT', [('T1S438', 0, 'respins', '2025-01-01'), ('T1S438', 1, 'respins', '2025-01-05'), ('T1S438', 2, 'acceptat', '2025-01-05')]),
            self.buletin('PM', [('T1S438', 2, 'acceptat', '2025-01-05')]),
        ])
        self.assertTrue(v['ok'], v)
        self.assertEqual(v['refaceri'], ['T1S438'])
        # R2 respinsă după R acceptată: ultimul rezultat e respins
        v = extrage.verifica_paut_pm([self.buletin('PA-UT', [('T1S438', 1, 'acceptat', '2025-01-05'), ('T1S438', 2, 'respins', '2025-01-05')]),
                                      self.buletin('PM', [('T1S438', 1, 'acceptat', '2025-01-05')])])
        self.assertEqual(v['respinse_fara_refacere_acceptata'], [{'metoda': 'PA-UT', 'cod': 'T1S438'}])

    def test_sudura_doar_intr_o_metoda_si_respinsa_fara_refacere(self):
        v = extrage.verifica_paut_pm([
            self.buletin('PA-UT', [('T1S1', False, 'acceptat', '2025-01-01'), ('T1S2', False, 'respins', '2025-01-01')]),
            self.buletin('PM', [('T1S1', False, 'acceptat', '2025-01-01'), ('T1S3', False, 'acceptat', '2025-01-01')]),
        ])
        self.assertFalse(v['ok'])
        self.assertEqual((v['doar_paut'], v['doar_pm']), (['T1S2'], ['T1S3']))
        self.assertEqual(v['respinse_fara_refacere_acceptata'], [{'metoda': 'PA-UT', 'cod': 'T1S2'}])

    def test_refacerea_acceptata_inchide_respinsa(self):
        v = extrage.verifica_paut_pm([
            self.buletin('PA-UT', [('T1S2', False, 'respins', '2025-01-01'), ('T1S2', True, 'acceptat', '2025-01-05')]),
            self.buletin('PM', [('T1S2', True, 'acceptat', '2025-01-05')]),
        ])
        self.assertTrue(v['ok'])
        self.assertEqual(v['refaceri'], ['T1S2'])

    def test_o_singura_metoda_nu_e_aplicabil(self):
        v = extrage.verifica_paut_pm([self.buletin('PA-UT', [('T1S1', False, 'acceptat', '2025-01-01')])])
        self.assertFalse(v['aplicabil'])
        self.assertFalse(v['ok'])


# ── contractul cu ecranul (JS): JSON-ul extractorului pe citiri sintetice, comis ca fixture și citit de src/izoNdtImportDosar.test.js ──
AICI = os.path.dirname(os.path.abspath(__file__))
FIXTURE = os.path.join(AICI, 'fixtures', 'ndt_import_T1_sintetic.json')


def continut_pdf_fals(nume):
    """Conținutul PDF-ului fals din testele de ecran (aceeași amprentă în Python și JS)."""
    return ('%PDF-1.7 ' + nume).encode('utf-8')


def date_contract(tmp):
    """Două PDF-uri: „PAUT 501 si MT 502” (sigure, cu un rând cu indicații multiple) și „PAUT 503 si MT 504”
    (la PAUT 503 LightOn pierde un rând → AI necesar). PDF-urile „împărțite” au amprenta lui continut_pdf_fals(nume)."""
    import datetime as dt
    import hashlib
    from imparte_pdf import nume_parte
    a = pdf_standard()
    paut = copy.deepcopy(PAUT_RANDURI)
    paut[1] = ('GAZPET TR1 S11', '231/740', '264/965', '33/225', '1', '7,1', 'Rejected', '01.10.2025', '')
    a[1] = {'lighton': anexa_paut('501', '05.10.2025', paut, stil='lighton'), 'mineru': anexa_paut('501', '05.10.2025', paut)}
    r2 = [('GAZPET TR1 S%d' % n, '-', '-', '-', '-', '-', 'Accepted', '10.10.2025', '') for n in (20, 21, 22)]
    m2 = [('GAZPET TR1 S%d' % n, 'Accepted', '10.10.2025', '') for n in (20, 21, 22)]
    b = [
        {k: raport_paut('503', '12.10.2025') for k in ('lighton', 'mineru')},
        {'lighton': anexa_paut('503', '12.10.2025', r2[:2], stil='lighton'), 'mineru': anexa_paut('503', '12.10.2025', r2)},
        {k: raport_mt('504', '12.10.2025') for k in ('lighton', 'mineru')},
        {k: anexa_mt('504', '12.10.2025', m2) for k in ('lighton', 'mineru')},
    ]
    # al treilea PDF: un singur buletin PAUT 505, fără laborator citit, cu remedierea numerotată S438R2 (T9 real): aceeași sudură, remedierea 0 / 1 / 2
    r3 = [('GAZPET TR1 S438', '10', '20', '10', '1', '5', 'Rejected', '01.10.2025', ''), ('GAZPET TR1 S438R', '12', '18', '6', '1', '4', 'Rejected', '03.10.2025', ''),
          ('GAZPET TR1 S438R2', '-', '-', '-', '-', '-', 'Accepted', '05.10.2025', '')]
    c = [
        {k: raport_paut('505', '14.10.2025', laborator='Laborator NDT') for k in ('lighton', 'mineru')},
        {'lighton': anexa_paut('505', '14.10.2025', r3, stil='lighton'), 'mineru': anexa_paut('505', '14.10.2025', r3)},
    ]
    nume = ['PAUT 501 si MT 502.pdf', 'PAUT 503 si MT 504.pdf', 'PAUT 505.pdf']
    dirs = [scrie_citire(tmp, n, p, sha=hashlib.sha256(continut_pdf_fals(n)).hexdigest()) for n, p in zip(nume, (a, b, c))]
    d = extrage.extrage_tronson(dirs, 'T1', 1, acum=dt.datetime(2026, 11, 29, 8, 0, tzinfo=dt.timezone.utc))
    for f in d['fisiere']:
        for x in f['buletine']:
            np_ = nume_parte(f['nume'], x['metoda_document'], x['numar'])
            x['pdf'] = {'nume': np_, 'sha256': hashlib.sha256(continut_pdf_fals(np_)).hexdigest(), 'octeti': len(continut_pdf_fals(np_)), 'pagini': x['pagini'], 'impartit': True}
    d['rezumat']['buletine_cu_pdf'] = sum(1 for f in d['fisiere'] for x in f['buletine'] if x['pdf'])
    return d


def scrie_fixture():
    tmp = tempfile.mkdtemp(prefix='ndt_fixture_')
    try:
        d = date_contract(tmp)
    finally:
        shutil.rmtree(tmp, ignore_errors=True)
    os.makedirs(os.path.dirname(FIXTURE), exist_ok=True)
    with open(FIXTURE, 'w', encoding='utf-8', newline='\n') as f:
        json.dump(d, f, ensure_ascii=False, indent=1)
        f.write('\n')


class TestContractCuEcranul(Baza):
    def test_fixture_comis_e_iesirea_extractorului(self):
        with open(FIXTURE, encoding='utf-8') as f:
            comis = json.load(f)
        self.assertEqual(json.loads(json.dumps(date_contract(self.tmp), ensure_ascii=False)), comis,
                         'fixture-ul ecranului nu mai e ieșirea extractorului: regenerează-l (scrie_fixture) și revezi diff-ul')
        st = [(b['numar'], b['stare'], b['laborator']) for f in comis['fisiere'] for b in f['buletine']]
        self.assertEqual(st, [('501', 'local_sigur', LABORATOR_FALS), ('502', 'local_sigur', LABORATOR_FALS), ('503', 'ai_necesar', LABORATOR_FALS),
                              ('504', 'local_sigur', LABORATOR_FALS), ('505', 'local_sigur', None)])
        # al treilea PDF al contractului: S438 / S438R / S438R2 = aceeași sudură, remedierea 0 / 1 / 2 (ecranul le compară cu normalizarea lui)
        b505 = comis['fisiere'][2]['buletine'][0]
        self.assertEqual([(r['cod'], r['refacuta'], r['remediere']) for r in b505['randuri']], [('T1S438', False, 0), ('T1S438', True, 1), ('T1S438', True, 2)])
        self.assertIn('laborator_necitit', b505['info'])


try:
    import pymupdf
except ImportError:  # pragma: no cover
    pymupdf = None


@unittest.skipIf(pymupdf is None, 'PyMuPDF lipsește: împărțirea PDF-ului nu se poate testa')
class TestImpartireSiCli(Baza):
    def pdf_fals(self, cale, n=4):
        with pymupdf.open() as d:
            for i in range(n):
                d.new_page().insert_text((72, 72), 'pagina %d' % (i + 1))
            d.save(cale)

    def test_imparte_determinist_si_paginile_corecte(self):
        import imparte_pdf
        src = os.path.join(self.tmp, 'sursa.pdf')
        self.pdf_fals(src)
        a = imparte_pdf.imparte(src, [('a.pdf', [1, 2]), ('b.pdf', [3, 4])], os.path.join(self.tmp, 'o1'))
        b = imparte_pdf.imparte(src, [('a.pdf', [1, 2]), ('b.pdf', [3, 4])], os.path.join(self.tmp, 'o2'))
        self.assertEqual([x['sha256'] for x in a], [x['sha256'] for x in b])
        self.assertNotEqual(a[0]['sha256'], a[1]['sha256'])
        with pymupdf.open(os.path.join(self.tmp, 'o1', 'b.pdf')) as d:
            self.assertEqual(d.page_count, 2)
            self.assertIn('pagina 3', d[0].get_text())
        with self.assertRaises(ValueError):
            imparte_pdf.imparte(src, [('c.pdf', [4, 5])], os.path.join(self.tmp, 'o3'))

    def test_cli_imparte_si_scrie_json(self):
        import extrage as ex
        src_dir = os.path.join(self.tmp, 'sursa')
        os.makedirs(src_dir)
        nume = 'PAUT 501 si MT 502.pdf'
        self.pdf_fals(os.path.join(src_dir, nume))
        sha = ex.sha256_fisier(os.path.join(src_dir, nume))
        cit = scrie_citire(os.path.join(self.tmp, 'citiri'), nume, pdf_standard(), sha=sha)
        iesire = os.path.join(self.tmp, 'iesire')
        raport = os.path.join(self.tmp, 'raport.md')
        self.assertEqual(cli_main(['--tronson', 'T1', '--citiri', cit, '--iesire', iesire, '--pdf-sursa', src_dir, '--raport', raport]), 0)
        with open(os.path.join(iesire, 'ndt_import_T1.json'), encoding='utf-8') as f:
            d = json.load(f)
        b = d['fisiere'][0]['buletine']
        self.assertEqual([x['pdf']['nume'] for x in b], ['PAUT 501 si MT 502 - PAUT 501.pdf', 'PAUT 501 si MT 502 - MT 502.pdf'])
        for x in b:
            self.assertEqual(ex.sha256_fisier(os.path.join(iesire, x['pdf']['nume'])), x['pdf']['sha256'])
            self.assertTrue(x['pdf']['impartit'])
        self.assertEqual(d['rezumat']['buletine_cu_pdf'], 2)
        with open(raport, encoding='utf-8') as f:
            self.assertIn('Import NDT din dosar — tronsonul T1', f.read())

    def test_cli_alt_pdf_decat_cel_citit_nu_se_imparte(self):
        src_dir = os.path.join(self.tmp, 'sursa')
        os.makedirs(src_dir)
        nume = 'PAUT 501 si MT 502.pdf'
        self.pdf_fals(os.path.join(src_dir, nume))
        cit = scrie_citire(os.path.join(self.tmp, 'citiri'), nume, pdf_standard(), sha='b' * 64)
        iesire = os.path.join(self.tmp, 'iesire')
        cli_main(['--tronson', 'T1', '--citiri', cit, '--iesire', iesire, '--pdf-sursa', src_dir])
        with open(os.path.join(iesire, 'ndt_import_T1.json'), encoding='utf-8') as f:
            d = json.load(f)
        self.assertIn('pdf_sursa_alta_amprenta', d['fisiere'][0]['probleme'])
        self.assertTrue(all(x['pdf'] is None for x in d['fisiere'][0]['buletine']))
        self.assertEqual(sorted(os.listdir(iesire)), ['ndt_import_T1.json'])


if __name__ == '__main__':
    unittest.main()
