"""Pasul erp-local (Faza 2 OCR local implicit, erp_local.py). Offline: edge-ul ofertare-ocrl, coada, planul, randarea si API-ul
Anthropic sunt FALSE (nicio retea, niciun model, nicio cheie reala); arbitrajul (arbitraj.Arbitraj) si reconcilierea sunt cele reale,
cu banii in „BD”-ul fals (BancaERP). Rulare: PYTHONPATH=scripts python -m unittest ocr_local.test_erp_local"""
import hashlib
import json
import pathlib
import unittest
from ocr_local import arbitraj as ARB
from ocr_local import client as CL
from ocr_local import coada as Q
from ocr_local import erp_local as E
from ocr_local.tests.coada.test_arbitraj import Api, CHEIE, items_sintetice, linii, raspuns
from ocr_local.tests.coada.test_coada import temporar

PDF = b'%PDF-1.7\n' + b'x' * 200 + b'\n%%EOF\n'
SHA = hashlib.sha256(PDF).hexdigest()
TOK = '0b4e7c2a-1111-4c3d-8e9f-0123456789ab'
CONTRACT = {'model': 'claude-sonnet-5-5', 'gandire': {'type': 'between_tools'}, 'prompt': 'P', 'versiune': 'arb-v3-local1'}


class EdgeFals:
    """client.Edge fals: post(fn, corp) -> (status, json) dupa handler-ul operatiei; retine apelurile (op, args)."""
    def __init__(self, h=None):
        self.h, self.apeluri = dict(h or {}), []

    def post(self, fn, corp, timeout=60):
        assert fn == 'ofertare-ocrl'
        op, args = corp['op'], corp['args']
        self.apeluri.append((op, json.loads(json.dumps(args))))
        f = self.h.get(op)
        if f is None:
            return 200, {'rezultat': {'ok': True, 'acceptat': True}}
        r = f(args, len([a for a in self.apeluri if a[0] == op]))
        if isinstance(r, BaseException):
            raise r
        return r

    def ops(self, op=None):
        return [a for a in self.apeluri if op is None or a[0] == op]


def ok(rez):
    return 200, {'rezultat': rez}


def cerere(critic=False, plafon=None, cid=41, doc=1700):
    return {'cerere': {'id': cid, 'licitatie_id': 103, 'document_id': doc, 'pdf_sha256': SHA, 'pdf_octeti': len(PDF), 'pagini': 2,
                       'critic': critic, 'token': TOK, 'lease_pana': 'x', 'preluari': 1}, 'plafon': plafon}


class CoadaFalsa:
    def __init__(self, stare='gata'):
        self.adaugate, self.stare_ = [], stare

    def adauga(self, planuri, cine):
        assert cine == E.CINE
        self.adaugate.append(planuri)
        return {'id': 'c%06d' % (100 + len(self.adaugate))}

    def citeste(self, id):
        return {'id': id, 'stare': self.stare_}


def planifica(benzi=1):
    def f(pdf, plan_dir):
        assert CL.sha(pathlib.Path(pdf).read_bytes()) == SHA
        plan_dir.mkdir(parents=True)
        (plan_dir / 'plan.json').write_text(json.dumps({'status': 'plan_complete', 'pages': [{'page': 1, 'route': 'ocr'}, {'page': 2, 'route': 'ocr'}],
                                                        'bands': [], 'summary': {'pages': 2, 'bands': benzi}}), encoding='utf-8')
        return {'pagini': 2, 'benzi': benzi, 'rute': {'ocr': 2}, 'orientari': {'cerneala': 1, 'nerezolvata': 1}}
    return f


TEXT2 = '⟦PAGINA 1⟧\nCantitate 105 mc\n\n⟦PAGINA 2⟧\n[BANDĂ NECITITĂ p0002_b0: fără citire validă la ambii cititori]'


def pas(tmp, edge, coada=None, text=TEXT2, aplicate=0, arbitreaza=None, transcrie=None, cheie=CHEIE, **k):
    def descarca(url, dest):
        pathlib.Path(dest).write_bytes(PDF)
        return {'sha256': SHA, 'octeti': len(PDF), 'etag': None}
    jur = []
    p = E.Pas(E.ApelErp(edge, dormi=lambda s: None), lucru=tmp / 'ocr_erp', coada=coada or CoadaFalsa(), descarca=descarca,
              planifica=k.pop('planifica', planifica()), text_coada=lambda d, st, r: (text, {1: 'ocr', 2: 'ocr'}, aplicate),
              arbitreaza=arbitreaza or (lambda d, st, b, viu, c, ct: {'stare': 'complet', 'dezacorduri': 3, 'arbitrate': 2, 'la_om': 1}),
              transcrie=transcrie or (lambda png, c, ch, b, **kk: None), randeaza=lambda pdf, n: b'png', cheie=cheie, contract=CONTRACT,
              dormi=lambda s: None, jurnal=lambda ev, **kk: jur.append((ev, kk)), **k)
    p.jur = jur
    return p


def url_ok(a, n):
    return 200, {'url': CL.SEMNAT + '103/atribuire/x.pdf?token=abc', 'expira_in_sec': 300, 'pdf_sha256': SHA}


class ApelErpTests(unittest.TestCase):
    def test_200_refuz_cert_necunoscut(self):
        e = EdgeFals({'preia': lambda a, n: ok({'cerere': None}), 'heartbeat': lambda a, n: (409, {'error': 'ocupat', 'cod': '55000'}),
                      'rezerva': lambda a, n: (502, {'error': 'gateway'}), 'esec': lambda a, n: ConnectionError('cazut'),
                      'text_scrie': lambda a, n: (200, {'altceva': 1})})
        api = E.ApelErp(e, dormi=lambda s: None)
        self.assertEqual(api.op('preia', {'lucrator': E.LUCRATOR}), {'cerere': None})
        with self.assertRaises(E.Refuz) as r:
            api.op('heartbeat', {})
        self.assertEqual((r.exception.status, r.exception.cod), (409, '55000'))
        for op in ('rezerva', 'esec', 'text_scrie'):
            with self.assertRaises(E.Necunoscut):
                api.op(op, {})

    def test_reluabil_acelasi_corp_refuzul_nu_se_reia(self):
        e = EdgeFals({'text_scrie': lambda a, n: (504, {}) if n < 3 else ok({'ok': True}), 'esec': lambda a, n: (422, {'cod': '22023'})})
        pauze = []
        api = E.ApelErp(e, dormi=pauze.append)
        args = {'cerere_id': 1, 'token': TOK, 'text': '⟦PAGINA 1⟧\nx'}
        self.assertEqual(api.op_reluabil('text_scrie', args), {'ok': True})
        self.assertEqual([a for _, a in e.ops('text_scrie')], [args] * 3)   # acelasi corp de fiecare data
        self.assertEqual(pauze, [5, 20])
        with self.assertRaises(E.Refuz):
            api.op_reluabil('esec', {'motiv': 'x'})
        self.assertEqual(len(e.ops('esec')), 1)


class BancaTests(unittest.TestCase):
    def banca(self, h):
        e = EdgeFals(h)
        return E.BancaERP(E.ApelErp(e, dormi=lambda s: None), 41, TOK), e

    def test_rezerva_inainte_cheia_uuid_si_refuzul_de_buget(self):
        b, e = self.banca({'rezerva': lambda a, n: ok({'ok': True, 'cheie': a['cheie'], 'existenta': False}) if n == 1
                           else ok({'refuz': 'plafon', 'motiv': 'plafonul licitatiei atins'})})
        a1 = 'ab' * 16
        b.rezerva(a1, 1, 0.00351)
        op, args = e.ops('rezerva')[0]
        self.assertEqual(args, {'cerere_id': 41, 'token': TOK, 'cheie': 'abababab-abab-abab-abab-abababababab', 'suma': 0.0036, 'scop': 'arbitraj'})
        self.assertEqual(b.cost_apel(a1, None), 0.0036)
        with self.assertRaises(ARB.Oprire) as o:
            b.rezerva('cd' * 16, 1, 0.003)
        self.assertEqual(o.exception.stare, 'plafon')
        self.assertFalse(b.pierduta)

    def test_token_pierdut_si_rezultat_necunoscut(self):
        b, _ = self.banca({'rezerva': lambda a, n: ok({'refuz': 'token', 'motiv': 'x'})})
        with self.assertRaises(ARB.Oprire):
            b.rezerva('ab' * 16, 1, 0.003)
        self.assertTrue(b.pierduta)
        b2, e2 = self.banca({'rezerva': lambda a, n: (503, {})})
        with self.assertRaises(ARB.Oprire) as o:
            b2.rezerva('ef' * 16, 1, 0.003)
        self.assertEqual(o.exception.stare, 'eroare')
        self.assertEqual(len({json.dumps(a) for _, a in e2.ops('rezerva')}), 1)   # 4 incercari, ACEEASI cheie
        self.assertEqual(len(e2.ops('rezerva')), 4)

    def test_decontarea(self):
        b, e = self.banca({'rezerva': lambda a, n: ok({'ok': True}),
                           'deconteaza': lambda a, n: (422, {'cod': '22023'}) if a['cost'] == 0.002 else ok({'ok': True})})
        a = '12' * 16
        b.rezerva(a, 1, 0.003)
        b.deconteaza(a, 1, 0.0021)              # rotunjit in sus la 4 zecimale
        b.deconteaza(a, 1, 0.009)               # peste rezervare -> necunoscut (None), nu Math.min
        self.assertEqual([x['cost'] for _, x in e.ops('deconteaza')], [0.0021, None])
        b.rezerva('34' * 16, 1, 0.003)
        b.deconteaza('34' * 16, 1, 0.002)       # BD refuza (22023) -> reluat ca necunoscut
        self.assertEqual([x['cost'] for _, x in e.ops('deconteaza')][-2:], [0.002, None])
        b.necunoscut('56' * 16, 0.004)
        self.assertEqual(e.ops('deconteaza')[-1][1]['cost'], None)


class ArbitrajCuBancaERP(unittest.TestCase):
    """arbitraj.Arbitraj REAL, cu BancaERP pe „BD”-ul fals: rezervarea inaintea fiecarui apel, oprirea curata la plafon, pragul pe fereastra."""

    def ruleaza(self, n, decide, rezerva=None, **k):
        with temporar() as tmp:
            d = tmp / 'p'
            d.mkdir()
            items_sintetice(d, n)
            e = EdgeFals({'rezerva': rezerva or (lambda a, i: ok({'ok': True})), 'deconteaza': lambda a, i: ok({'ok': True})})
            banca = E.BancaERP(E.ApelErp(e, dormi=lambda s: None), 41, TOK)
            api = Api(decide)
            arb = ARB.Arbitraj(tmp / 'coada', 'c000101', {'activ': True, 'plafon_cerere_usd': 0.01, 'plafon_zi_usd': 0.01},
                               CHEIE, CONTRACT, http=api, banca=banca, **k)
            rez = arb.plan(d, {'bands': []})
            self.assertFalse((tmp / 'coada' / ARB.FISIER_COST).exists())   # registrul LOCAL nu se atinge pe drumul ERP
            return rez, arb, e, api, linii(d / 'decizii.jsonl')

    def test_rezerva_inainte_de_fiecare_apel_si_oprire_la_plafon(self):
        rez, arb, e, api, dec = self.ruleaza(4, lambda c, n: raspuns('ales_mineru'),
                                             rezerva=lambda a, i: ok({'ok': True}) if i <= 2 else ok({'refuz': 'plafon', 'motiv': 'atins'}))
        self.assertEqual(len(api.cereri), 2)                          # doar apelurile cu rezervare confirmata
        self.assertEqual(len(e.ops('rezerva')), 3)
        self.assertEqual([x['cost'] for _, x in e.ops('deconteaza')], [0.0036, 0.0036])
        self.assertEqual((rez['arbitrate'], rez['nearbitrate']), (2, 2))
        self.assertEqual(arb.oprire.stare, 'plafon')
        # ordinea: rezervarea i precede apelul i (cheile rezervate = apelurile din decizii)
        chei = [x['cheie'] for _, x in e.ops('rezerva')[:2]]
        self.assertEqual([E.BancaERP.cheie(x['a']) for x in dec if x.get('sursa') == 'claude'], chei)

    def test_fereastra_nu_opreste_documentul_greu_pe_alocuri(self):
        # 30% la om: regula veche (15% dupa 20) ar fi oprit dupa 20; fereastra (> 85% din ultimele 40) le arbitreaza pe toate 60
        decide = lambda c, n: raspuns('needs_human') if n % 10 in (1, 4, 7) else raspuns('ales_lighton')
        rez, arb, *_ = self.ruleaza(60, decide, fereastra=E.FEREASTRA, prag=E.PRAG, minim=E.MINIM)
        self.assertIsNone(arb.oprire)
        self.assertEqual((rez['arbitrate'], rez['nearbitrate']), (60, 0))
        rez2, arb2, *_ = self.ruleaza(60, decide)                       # regula veche, pentru comparatie
        self.assertEqual(arb2.oprire.stare, 'oprit_needs_human')
        self.assertLess(rez2['arbitrate'], 30)

    def test_fereastra_opreste_defectul_sistematic(self):
        rez, arb, _, api, _ = self.ruleaza(30, lambda c, n: raspuns('needs_human'), fereastra=E.FEREASTRA, prag=E.PRAG, minim=E.MINIM)
        self.assertEqual(arb.oprire.stare, 'oprit_needs_human')
        self.assertEqual(len(api.cereri), E.MINIM)

    def test_rezultat_ambiguu_decontat_ca_necunoscut(self):
        rez, arb, e, api, dec = self.ruleaza(1, lambda c, n: ARB.EroareRetea('timeout'))
        self.assertEqual(rez['necunoscut'], 1)
        self.assertEqual([x['cost'] for _, x in e.ops('deconteaza')], [None])
        self.assertEqual(len(api.cereri), 1)                           # fara reincercare a apelului platit


class TextTests(unittest.TestCase):
    def test_pagini_si_necitite(self):
        t = '⟦PAGINA 1⟧\nabc\n\n⟦PAGINA 2⟧\n[BANDĂ GOALĂ DE VERIFICAT p0002_b0: x]\n\n⟦PAGINA 3⟧\n\n\n⟦PAGINA 4⟧\n'
        p = E.pagini_text(t)
        self.assertEqual([n for n, _ in p], [1, 2, 3, 4])
        self.assertEqual(E.pagini_necitite(p, {1: 'ocr', 2: 'ocr', 3: 'orientare_nerezolvata', 4: 'exclus_pagina_alba'}), [2, 3])

    def test_compune_nota_vizibila_transcriere_si_plafon(self):
        p = [(1, 'abc'), (2, ''), (3, 'x' * 50), (4, 'y' * 50)]
        text, nec = E.compune_text(p, [2], {})
        self.assertTrue(text.startswith('⟦PAGINA 1⟧\nabc'))
        self.assertIn(E.NOTA_NECITITA % 2, text)
        self.assertEqual(nec, [2])
        text, nec = E.compune_text(p, [2], {2: 'Transcris 12,5 mc'})
        self.assertIn(E.NOTA_TRANSCRISA % 2 + '\nTranscris 12,5 mc', text)
        self.assertEqual(nec, [])
        p2 = [(1, 'abc'), (2, 'z' * 40), (3, 'x' * 50), (4, 'y' * 50)]
        text, nec = E.compune_text(p2, [], {}, max_text=300)    # loc = 100: paginile 1-2 incap, 3-4 nu
        self.assertEqual(nec, [3, 4])
        self.assertIn('z' * 40, text)
        self.assertIn('paginile 3-4 necitite', text)
        self.assertNotIn('⟦PAGINA 3⟧', text)
        self.assertLessEqual(len(text), 300)

    def test_compune_bucata_numerotarea_originalului(self):
        # bucata unui PDF spart (pagina_offset 10): marcajele, notele si paginile necitite in numerotarea originalului (ca citire_mare)
        p = [(1, 'abc'), (2, ''), (3, 'x' * 50), (4, 'y' * 50)]
        text, nec = E.compune_text(p, [2], {}, offset=10)
        self.assertTrue(text.startswith('⟦PAGINA 11⟧\nabc'))
        self.assertIn('⟦PAGINA 12⟧\n' + E.NOTA_NECITITA % 12, text)
        self.assertNotIn('⟦PAGINA 1⟧', text)
        self.assertEqual(nec, [12])
        text, nec = E.compune_text(p, [2], {2: 'Transcris'}, offset=10)
        self.assertIn(E.NOTA_TRANSCRISA % 12, text)
        self.assertEqual(nec, [])
        text, nec = E.compune_text([(1, 'abc'), (2, 'z' * 40), (3, 'x' * 50)], [], {}, max_text=300, offset=10)
        self.assertEqual(nec, [13])
        self.assertIn('paginile 13-13 necitite', text)
        with self.assertRaises(ValueError):
            E.compune_text(p, [], {}, offset=-1)


class PasTests(unittest.TestCase):
    def test_cap_coada_text_scris_cu_proveninta_si_fara_text_in_rezumat(self):
        with temporar() as tmp:
            e = EdgeFals({'preia': lambda a, n: ok(cerere(plafon={'plafon_usd': 25, 'activ': True, 'disponibil_usd': 25}) if n == 1 else {'cerere': None}),
                          'pdf': url_ok, 'text_scrie': lambda a, n: ok({'ok': True, 'status': 'partial'})})
            q = CoadaFalsa('citeste_lighton')
            p = pas(tmp, e, coada=q, aplicate=1)
            p.tura()
            st, = p.active()
            self.assertEqual((st['pas'], st['coada_id']), ('asteapta', 'c000101'))
            self.assertEqual(e.ops('preia')[0][1], {'lucrator': E.LUCRATOR})
            self.assertEqual(len(q.adaugate), 1)
            self.assertFalse(e.ops('text_scrie'))
            q.stare_ = 'gata'
            p.tura(preia=False)
            (_, a), = e.ops('text_scrie')
            # arbitrajul simulat lasa o diferenta la om (la_om 1): verificare PARTIALA (r10 P2), nu „toate diferentele verificate”
            self.assertEqual(a['producator'], 'ocr-local-lighton-mineru-claude-partial')
            self.assertEqual(a['pagini_necitite'], [2])
            self.assertTrue(a['text'].startswith('⟦PAGINA 1⟧\nCantitate 105 mc'))
            self.assertIn(E.NOTA_NECITITA % 2, a['text'])
            self.assertNotIn('105', json.dumps(a['rezumat']))              # rezumatul = doar numere, fara text din document
            self.assertEqual(a['token'], TOK)
            self.assertFalse(p.active())
            # fazele raportate la ERP, in ordine
            self.assertEqual([x['faza'] for _, x in e.ops('heartbeat')], ['descarcare', 'plan', 'citire', 'arbitraj', 'scriere'])

    def test_sha_diferit_esec_fara_text(self):
        with temporar() as tmp:
            e = EdgeFals({'preia': lambda a, n: ok(cerere()) if n == 1 else ok({'cerere': None}), 'pdf': url_ok})
            p = pas(tmp, e)
            p.descarca = lambda url, dest: (pathlib.Path(dest).write_bytes(b'%PDF-alt\n%%EOF'), {'sha256': 'c' * 64, 'octeti': 14})[1]
            p.tura()
            (_, a), = e.ops('esec')
            self.assertIn('sha256', a['motiv'])
            self.assertFalse(e.ops('text_scrie'))

    def test_url_strain_esec(self):
        with temporar() as tmp:
            e = EdgeFals({'preia': lambda a, n: ok(cerere()) if n == 1 else ok({'cerere': None}),
                          'pdf': lambda a, n: (200, {'url': 'https://alt.exemplu/x.pdf', 'pdf_sha256': SHA})})
            pas(tmp, e).tura()
            self.assertEqual(len(e.ops('esec')), 1)

    def test_heartbeat_respins_nimic_scris(self):
        with temporar() as tmp:
            e = EdgeFals({'preia': lambda a, n: ok(cerere()) if n == 1 else ok({'cerere': None}), 'pdf': url_ok,
                          'heartbeat': lambda a, n: ok({'acceptat': n < 3})})
            p = pas(tmp, e)
            p.tura()
            self.assertFalse(p.active())
            self.assertFalse(e.ops('text_scrie') or e.ops('esec'))
            self.assertIn('erp_pierduta', [ev for ev, _ in p.jur])

    def test_fara_plafon_niciun_apel_claude(self):
        with temporar() as tmp:
            chemat = []
            e = EdgeFals({'preia': lambda a, n: ok(cerere(critic=True, plafon=None)) if n == 1 else ok({'cerere': None}), 'pdf': url_ok})
            p = pas(tmp, e, arbitreaza=lambda *a: chemat.append(1), transcrie=lambda *a: chemat.append(2))
            p.tura(); p.tura(preia=False)
            self.assertEqual(chemat, [])
            self.assertFalse(e.ops('rezerva'))
            (_, a), = e.ops('text_scrie')
            self.assertEqual(a['producator'], 'ocr-local-lighton-mineru')

    def test_plasa_critic_transcrie_pagina_necitita(self):
        with temporar() as tmp:
            e = EdgeFals({'preia': lambda a, n: ok(cerere(critic=True, plafon={'activ': True, 'disponibil_usd': 5})) if n == 1 else ok({'cerere': None}),
                          'pdf': url_ok})
            pagini = []
            p = pas(tmp, e, transcrie=lambda png, c, ch, b, **kk: (pagini.append(b.scop), 'Pagina doi: 7 buc')[1])
            p.tura(); p.tura(preia=False)
            (_, a), = e.ops('text_scrie')
            self.assertEqual(pagini, ['transcriere'])
            self.assertEqual(a['pagini_necitite'], [])
            self.assertIn(E.NOTA_TRANSCRISA % 2 + '\nPagina doi: 7 buc', a['text'])
            # (r9 P2) doar transcriere, zero diferente arbitrate: NU „diferente verificate”
            self.assertEqual(a['producator'], 'ocr-local-lighton-mineru-transcriere')
            self.assertEqual(a['rezumat']['transcrise_claude'], 1)

    def test_plasa_oprita_la_plafon_pagina_ramane_necitita(self):
        with temporar() as tmp:
            e = EdgeFals({'preia': lambda a, n: ok(cerere(critic=True, plafon={'activ': True, 'disponibil_usd': 5})) if n == 1 else ok({'cerere': None}),
                          'pdf': url_ok})

            def opreste(png, c, ch, b, **kk):
                raise ARB.Oprire('plafon', 'atins')
            p = pas(tmp, e, transcrie=opreste)
            p.tura(); p.tura(preia=False)
            (_, a), = e.ops('text_scrie')
            self.assertEqual(a['pagini_necitite'], [2])
            self.assertEqual(a['producator'], 'ocr-local-lighton-mineru')

    def test_plasa_reluare_dupa_cadere_cel_mult_un_apel_pe_pagina(self):
        # Jakarinos r1 P1: caderea procesului (a) dupa 'start' / in timpul apelului -> la reluare NICIUN apel nou, rezervarea decontata
        # ca necunoscuta (cost None), pagina ramane necitita; (b) dupa raspuns (textul in registru), inainte de scriere -> la reluare
        # textul refolosit, fara apel
        class Cadere(BaseException):
            pass
        with temporar() as tmp:
            e = EdgeFals({'preia': lambda a, n: ok(cerere(critic=True, plafon={'activ': True, 'disponibil_usd': 5})) if n == 1 else ok({'cerere': None}),
                          'pdf': url_ok})

            def cade_in_apel(png, c, ch, b, a=None, la_start=None, dupa_rezervare=None, la_cost=None):
                la_start(a, 0.01)
                b.rezerva(a, 1, 0.01)
                dupa_rezervare(a)
                raise Cadere()
            p = pas(tmp, e, transcrie=cade_in_apel)
            p.tura()
            with self.assertRaises(Cadere):
                p.tura(preia=False)
            (_, r1), = e.ops('rezerva')
            apeluri = []
            p2 = pas(tmp, e, transcrie=lambda png, c, ch, b, **kk: (apeluri.append(1), 'nu trebuia')[1])
            p2.tura(preia=False)
            self.assertEqual(apeluri, [], 'niciun al doilea apel platit pe pagina dupa cadere')
            self.assertEqual(len(e.ops('rezerva')), 1)
            self.assertIn(('deconteaza', {'cheie': r1['cheie'], 'cost': None}), e.ops('deconteaza'))
            (_, a), = e.ops('text_scrie')
            self.assertEqual(a['pagini_necitite'], [2])
        with temporar() as tmp:
            e = EdgeFals({'preia': lambda a, n: ok(cerere(critic=True, plafon={'activ': True, 'disponibil_usd': 5})) if n == 1 else ok({'cerere': None}),
                          'pdf': url_ok, 'text_scrie': lambda a, n: Cadere() if n == 1 else ok({'ok': True, 'status': 'procesat'})})
            apeluri = []
            p = pas(tmp, e, transcrie=lambda png, c, ch, b, **kk: (apeluri.append(1), 'Pagina doi: 7 buc')[1])
            p.tura()
            with self.assertRaises(Cadere):
                p.tura(preia=False)
            p2 = pas(tmp, e, transcrie=lambda png, c, ch, b, **kk: (apeluri.append(2), 'alt text')[1])
            p2.tura(preia=False)
            self.assertEqual(apeluri, [1], 'textul transcris din registru, fara al doilea apel')
            scrieri = [x for _, x in e.ops('text_scrie')]
            self.assertEqual(len(scrieri), 2)
            self.assertIn('Pagina doi: 7 buc', scrieri[1]['text'])
            self.assertEqual(scrieri[1]['pagini_necitite'], [])

    def test_pdf_peste_limita_cozii_esec_fara_descarcare(self):
        # Jakarinos #1486 r3 P2: limita drumului ERP = limita la care coada asambleaza textul; peste ea -> esec explicit, fara PDF / bani
        from ocr_local import coada as Q
        self.assertEqual(E.MAX_PDF_OCTETI, Q.MAX_PDF_TEXT_OCTETI)
        with temporar() as tmp:
            mare = cerere()
            mare['cerere']['pdf_octeti'] = E.MAX_PDF_OCTETI + 1
            e = EdgeFals({'preia': lambda a, n: ok(mare) if n == 1 else ok({'cerere': None})})
            p = pas(tmp, e)
            p.tura(); p.tura(preia=False)
            self.assertEqual(e.ops('pdf'), [])
            self.assertEqual(e.ops('rezerva'), [])
            (_, a), = e.ops('esec')
            self.assertIn('se sparge in bucati', a['motiv'])

    def test_plan_fara_benzi_pastreaza_textul_nativ(self):
        # Jakarinos #1486 r3 P2: zero benzi (orientare nerezolvata peste tot), dar o pagina are text nativ -> asamblarea comuna il pastreaza;
        # PDF-ul necitibil (text_plan „sarit”) -> doar marcajele goale
        from unittest import mock
        from ocr_local import coada as Q
        with temporar() as tmp:
            pd = tmp / 'd1'
            pd.mkdir()
            (pd / 'plan.json').write_text(json.dumps({'pages': [{'page': 1, 'route': 'nerezolvat'}, {'page': 2, 'route': 'nerezolvat'}],
                                                      'bands': []}), encoding='utf-8')

            def text_plan(plan_dir, doc, texte_benzi=None, nume='text_conv.txt'):
                (pathlib.Path(plan_dir) / nume).write_text('⟦PAGINA 1⟧\nText nativ al paginii unu, peste pragul de cincizeci de caractere\n\n⟦PAGINA 2⟧\n',
                                                           encoding='utf-8')
                return {'cale': str(pathlib.Path(plan_dir) / nume)}
            with mock.patch.object(Q, 'text_plan', text_plan):
                text, rute, aplicate = E.text_fara_benzi(pd, {})
            self.assertIn('Text nativ al paginii unu', text)
            self.assertEqual(E.pagini_necitite(E.pagini_text(text), rute), [2])
            (pd / 'text_conv.txt').unlink()
            with mock.patch.object(Q, 'text_plan', lambda *a, **k: {'sarit': 'sursa PDF negasita'}):
                text, rute, _ = E.text_fara_benzi(pd, {})
            self.assertEqual(text, '⟦PAGINA 1⟧\n\n\n⟦PAGINA 2⟧\n')

    def test_pagina_incompleta_e_necitita(self):
        # Jakarinos r2 P2: o banda citita + una necitita pe aceeasi pagina -> pagina in pagini_necitite (document partial), nu „integral”
        p = [(1, 'Text banda 1\n[BANDĂ NECITITĂ p0001_b1: fără citire validă la ambii cititori]'), (2, 'Complet'),
             (3, '[BANDĂ GOALĂ DE VERIFICAT p0003_b0: niciun text citit; se verifică imaginea benzii]\nrest'), (4, '')]
        self.assertEqual(E.pagini_necitite(p, {1: 'ocr', 2: 'ocr', 3: 'ocr', 4: 'exclus_pagina_alba'}), [1, 3])
        with temporar() as tmp:
            e = EdgeFals({'preia': lambda a, n: ok(cerere()) if n == 1 else ok({'cerere': None}), 'pdf': url_ok})
            p2 = pas(tmp, e, text='⟦PAGINA 1⟧\nCantitate 105 mc\n[BANDĂ NECITITĂ p0001_b1: fără citire validă la ambii cititori]\n\n⟦PAGINA 2⟧\nAlt text')
            p2.tura(); p2.tura(preia=False)
            (_, a), = e.ops('text_scrie')
            self.assertEqual(a['pagini_necitite'], [1])
            self.assertIn('Cantitate 105 mc', a['text'])

    def test_rezultatele_platite_se_recupereaza_fara_buget(self):
        # Jakarinos r2 P1: cadere dupa ce transcrierea / deciziile au fost platite si salvate; preluarea urmatoare are plafonul OPRIT ->
        # acelasi text recuperat, zero apeluri / rezervari noi; apelul ramas deschis se deconteaza ca necunoscut si fara buget
        class Cadere(BaseException):
            pass
        with temporar() as tmp:
            def preia(a, n):
                if n == 1:
                    return ok(cerere(critic=True, plafon={'activ': True, 'disponibil_usd': 5}))
                if n == 3:
                    return ok(cerere(critic=True, plafon={'activ': False, 'disponibil_usd': 0}))
                return ok({'cerere': None})
            e = EdgeFals({'preia': preia, 'pdf': url_ok, 'text_scrie': lambda a, n: Cadere() if n == 1 else ok({'ok': True, 'status': 'procesat'})})
            apeluri = []
            p = pas(tmp, e, transcrie=lambda png, c, ch, b, **kk: (apeluri.append(1), 'Pagina doi: 7 buc')[1])
            p.tura()
            with self.assertRaises(Cadere):
                p.tura(preia=False)
            rez0 = len(e.ops('rezerva'))
            # o pagina cu apel inceput si neincheiat (start fara rezultat) in registru
            d = next((tmp / 'ocr_erp').glob('e41_*'))
            E.RegistruTranscriere(d).scrie(9, 'start', 'cd' * 16, limita=0.02)
            st = json.loads((d / 'stare.json').read_text(encoding='utf-8'))
            st['local'] = 'pierduta'
            E.scrie_stare(d, st)
            reconciliate = []
            p2 = pas(tmp, e, transcrie=lambda png, c, ch, b, **kk: (apeluri.append(2), 'nu')[1],
                     text='⟦PAGINA 1⟧\nCantitate 105 mc\n\n⟦PAGINA 2⟧\n[BANDĂ NECITITĂ p0002_b0: fără citire validă la ambii cititori]\n\n⟦PAGINA 9⟧\n',
                     reconciliaza=lambda pd, s: (reconciliate.append(1), {'stare': 'reconciliat', 'aplicate_claude': 2})[1])
            p2.tura(preia=True); p2.tura(preia=False)
            self.assertEqual(apeluri, [1], 'transcrierea salvata refolosita, niciun apel nou')
            self.assertEqual(len(e.ops('rezerva')), rez0, 'fara buget: nicio rezervare noua')
            self.assertIn(('deconteaza', {'cheie': E.BancaERP.cheie('cd' * 16), 'cost': None}), e.ops('deconteaza'))
            scrieri = [x for _, x in e.ops('text_scrie')]
            self.assertIn('Pagina doi: 7 buc', scrieri[-1]['text'])
            self.assertEqual(reconciliate, [1], 'deciziile salvate se reconciliaza fara buget')

    def test_pragul_ferestrei_granita(self):
        # pragul drumului ERP (docs/ofertare/OCR_LOCAL_IMPLICIT.md §3): pe ultimele 40, „peste 85 %” la om opreste -> 34/40 continua, 35/40 opreste
        self.assertEqual((E.FEREASTRA, E.PRAG, E.MINIM), (40, 0.85, 20))

        def dupa(la_om, total=E.FEREASTRA):
            a = ARB.Arbitraj('.', 'c', {}, 'k', CONTRACT, prag=E.PRAG, minim=E.MINIM, fereastra=E.FEREASTRA)
            for i in range(total):
                a._numara({'cerere': 'c', 'sursa': 'claude', 'decizie': 'needs_human' if i < la_om else ARB.DECIZII_CLAUDE[0]})
            return a.peste_prag()
        self.assertFalse(dupa(34))
        self.assertTrue(dupa(35))
        self.assertFalse(dupa(19, total=19), 'sub minimul de 20 nu se opreste')
        self.assertFalse(dupa(26), 'un document greu ca Cahul (65 %) e verificat complet')

    def test_plasa_rezervare_neconfirmata_si_cadere_inainte_de_apel(self):
        # Jakarinos #1486 r4 P2: (a) rezervarea se comite, raspunsurile se pierd (necunoscut) -> zero apeluri Claude, rezervarea inchisa cu 0;
        # (b) cadere dupa 'rezervare', inainte de 'start' -> la reluare rezervarea veche inchisa cu 0 si pagina transcrisa O DATA (cheie noua)
        class Cadere(BaseException):
            pass
        with temporar() as tmp:
            e = EdgeFals({'preia': lambda a, n: ok(cerere(critic=True, plafon={'activ': True, 'disponibil_usd': 5})) if n == 1 else ok({'cerere': None}),
                          'pdf': url_ok, 'rezerva': lambda a, n: (502, {'error': 'gateway'})})
            apeluri = []

            def transcrie(png, c, ch, b, a=None, la_start=None, dupa_rezervare=None, la_cost=None):
                la_start(a, 0.01)
                b.rezerva(a, 1, 0.01)
                dupa_rezervare(a)
                apeluri.append(a)
                return 'nu trebuia'
            p = pas(tmp, e, transcrie=transcrie)
            p.tura(); p.tura(preia=False)
            self.assertEqual(apeluri, [], 'rezervare neconfirmata: niciun apel Claude')
            cheie_rez = {x['cheie'] for _, x in e.ops('rezerva')}
            self.assertEqual(len(cheie_rez), 1, 'aceeasi cheie la toate reincercarile')
            self.assertIn(('deconteaza', {'cheie': cheie_rez.pop(), 'cost': 0.0}), e.ops('deconteaza'))
            (_, a), = e.ops('text_scrie')
            self.assertEqual(a['pagini_necitite'], [2])
        with temporar() as tmp:
            e = EdgeFals({'preia': lambda a, n: ok(cerere(critic=True, plafon={'activ': True, 'disponibil_usd': 5})) if n in (1, 3) else ok({'cerere': None}),
                          'pdf': url_ok})
            apeluri = []

            def cade_dupa_rezervare(png, c, ch, b, a=None, la_start=None, dupa_rezervare=None, la_cost=None):
                la_start(a, 0.01)
                b.rezerva(a, 1, 0.01)
                raise Cadere()
            p = pas(tmp, e, transcrie=cade_dupa_rezervare)
            p.tura()
            with self.assertRaises(Cadere):
                p.tura(preia=False)
            (_, r1), = e.ops('rezerva')
            d = next((tmp / 'ocr_erp').glob('e41_*'))
            st = json.loads((d / 'stare.json').read_text(encoding='utf-8'))
            st['local'] = 'pierduta'
            E.scrie_stare(d, st)

            def transcrie_ok(png, c, ch, b, a=None, la_start=None, dupa_rezervare=None, la_cost=None):
                la_start(a, 0.01)
                b.rezerva(a, 1, 0.01)
                dupa_rezervare(a)
                apeluri.append(a)
                return 'Pagina doi: 7 buc'
            p2 = pas(tmp, e, transcrie=transcrie_ok)
            p2.tura(preia=True); p2.tura(preia=False)
            self.assertIn(('deconteaza', {'cheie': r1['cheie'], 'cost': 0.0}), e.ops('deconteaza'), 'rezervarea fara apel inchisa cu 0')
            self.assertEqual(len(apeluri), 1, 'pagina transcrisa o singura data')
            self.assertNotEqual(E.BancaERP.cheie(apeluri[0]), r1['cheie'])
            self.assertIn('Pagina doi: 7 buc', [x for _, x in e.ops('text_scrie')][-1]['text'])

    def test_rezervare_fara_apel_decontare_indisponibila_apoi_recuperata(self):
        # Jakarinos #1486 r5 P2: rezervare comisa -> cadere inainte de 'start' -> la reluare decontarea e indisponibila (cheia NU e marcata
        # rezolvata, restanta persistenta) -> cererea se termina -> o tura urmatoare (conexiunea revenita) inchide rezervarea cu 0
        class Cadere(BaseException):
            pass
        with temporar() as tmp:
            jos = {'v': False}
            e = EdgeFals({'preia': lambda a, n: ok(cerere(critic=True, plafon={'activ': True, 'disponibil_usd': 5})) if n in (1, 3) else ok({'cerere': None}),
                          'pdf': url_ok, 'deconteaza': lambda a, n: (502, {'error': 'gateway'}) if jos['v'] else ok({'ok': True})})

            def cade_dupa_rezervare(png, c, ch, b, a=None, la_start=None, dupa_rezervare=None, la_cost=None):
                la_start(a, 0.01)
                b.rezerva(a, 1, 0.01)
                raise Cadere()
            p = pas(tmp, e, transcrie=cade_dupa_rezervare)
            p.tura()
            with self.assertRaises(Cadere):
                p.tura(preia=False)
            (_, r1), = e.ops('rezerva')
            d = next((tmp / 'ocr_erp').glob('e41_*'))
            st = json.loads((d / 'stare.json').read_text(encoding='utf-8'))
            st['local'] = 'pierduta'
            E.scrie_stare(d, st)
            jos['v'] = True
            apeluri = []
            p2 = pas(tmp, e, transcrie=lambda png, c, ch, b, **kk: (apeluri.append(1), 'x')[1])
            p2.tura(preia=True); p2.tura(preia=False)
            self.assertEqual(apeluri, [], 'cheia nereconciliata: pagina nu se transcrie din nou')
            (_, a), = e.ops('text_scrie')
            self.assertEqual(a['pagini_necitite'], [2])
            self.assertEqual(p2.reconciliaza_restante(), 1, 'restanta ramane cat decontarea e indisponibila')
            jos['v'] = False
            p3 = pas(tmp, e)
            p3.tura(preia=False)
            self.assertEqual(p3.reconciliaza_restante(), 0)
            self.assertEqual(e.ops('deconteaza')[-1], ('deconteaza', {'cheie': r1['cheie'], 'cost': 0.0}), 'inchisa cu 0 dupa revenire')

    def test_cadere_dupa_gata_inainte_de_decontare(self):
        # Jakarinos #1486 r6 P2: decizia si 'gata' scrise, procesul cade INAINTE de decontare -> la reluare decontarea se face O DATA, cu costul
        # salvat in decizie si aceeasi cheie (marcaj 'decontat'), fara niciun apel Claude; a doua reluare nu mai deconteaza nimic
        with temporar() as tmp:
            d = tmp / 'plan'
            d.mkdir()
            a1, a2 = 'a1' * 16, 'b2' * 16
            (d / 'arbitraj_apeluri.jsonl').write_text(''.join(json.dumps(x) + '\n' for x in (
                {'a': a1, 'faza': 'rezervare'}, {'a': a1, 'faza': 'start'}, {'a': a1, 'faza': 'gata', 'rezultat': 'decizie'},
                {'a': a2, 'faza': 'rezervare'}, {'a': a2, 'faza': 'start'}, {'a': a2, 'faza': 'gata', 'rezultat': 'decizie'},
                {'a': a2, 'faza': 'decontat'})), encoding='utf-8')
            (d / 'decizii.jsonl').write_text(json.dumps({'a': a1, 'item_sha256': 'x', 'cost_usd': 0.0123}) + '\n'
                                             + json.dumps({'a': a2, 'item_sha256': 'y', 'cost_usd': 0.02}) + '\n', encoding='utf-8')
            e = EdgeFals({})
            b = E.BancaERP(E.ApelErp(e, dormi=lambda s: None), 41, TOK)
            E.inchide_apeluri_necunoscute(d, b)
            self.assertEqual(e.ops('deconteaza'), [('deconteaza', {'cheie': E.BancaERP.cheie(a1), 'cost': 0.0123})], 'doar a1, o data')
            E.inchide_apeluri_necunoscute(d, b)
            self.assertEqual(len(e.ops('deconteaza')), 1, 'a doua reluare: nimic de decontat')
            self.assertEqual(e.ops('rezerva'), [])

    def test_transcriere_refuz_429_cost_zero_si_cu_decontare_indisponibila(self):
        # Jakarinos #1486 r7 P2: functia REALA transcrie_pagina, raspuns 429 (nefacturat), decontarea 0 indisponibila apoi recuperata ->
        # costul final 0 (restanta cu 0, nu None), un singur apel Claude
        import functools
        from ocr_local.tests.coada.test_arbitraj import png
        with temporar() as tmp:
            jos = {'v': True}
            e = EdgeFals({'preia': lambda a, n: ok(cerere(critic=True, plafon={'activ': True, 'disponibil_usd': 5})) if n == 1 else ok({'cerere': None}),
                          'pdf': url_ok, 'deconteaza': lambda a, n: (502, {'error': 'gateway'}) if jos['v'] else ok({'ok': True})})
            apeluri = []

            def http(cheie, corp):
                apeluri.append(1)
                return 429, {'error': {'type': 'rate_limit_error'}}
            p = pas(tmp, e, transcrie=functools.partial(E.transcrie_pagina, http=http))
            p.randeaza = lambda pdf, n: png(200, 100)
            p.tura(); p.tura(preia=False)
            self.assertEqual(len(apeluri), 1)
            (_, r1), = e.ops('rezerva')
            restante = [json.loads(l) for l in (tmp / 'ocr_erp' / 'decontari_restante.jsonl').read_text(encoding='utf-8').splitlines()]
            self.assertEqual({x['cost'] for x in restante if x['cheie'] == r1['cheie']}, {0.0}, 'restanta cu costul cunoscut 0, niciodata None')
            jos['v'] = False
            self.assertEqual(p.reconciliaza_restante(), 0)
            self.assertEqual(e.ops('deconteaza')[-1], ('deconteaza', {'cheie': r1['cheie'], 'cost': 0.0}))
            self.assertNotIn(('deconteaza', {'cheie': r1['cheie'], 'cost': None}), e.ops('deconteaza'))

    def test_transcriere_cost_cunoscut_salvat_inainte_de_decontare(self):
        # Jakarinos #1486 r8 P2: 429 -> costul 0 salvat in registru ('cost') -> cadere inainte de marcaj -> la reluare decontarea e inca
        # indisponibila (restanta CU 0), apoi conexiunea revine -> cost final 0, niciodata None, niciun apel nou
        class Cadere(BaseException):
            pass
        import functools
        from ocr_local.tests.coada.test_arbitraj import png
        with temporar() as tmp:
            jos = {'v': True}
            e = EdgeFals({'preia': lambda a, n: ok(cerere(critic=True, plafon={'activ': True, 'disponibil_usd': 5})) if n in (1, 3) else ok({'cerere': None}),
                          'pdf': url_ok, 'deconteaza': lambda a, n: (502, {'error': 'gateway'}) if jos['v'] else ok({'ok': True})})
            apeluri = []

            def http(cheie, corp):
                apeluri.append(1)
                return 429, {'error': {'type': 'rate_limit_error'}}

            def cade_dupa_cost(png_, c, ch, b, **kk):
                inainte = kk['la_cost']

                def la_cost(a_, cost_, text_):
                    inainte(a_, cost_, text_)
                    raise Cadere()          # cadere imediat dupa salvarea costului, inaintea decontarii si a marcajului
                return E.transcrie_pagina(png_, c, ch, b, http=http, **dict(kk, la_cost=la_cost))
            p = pas(tmp, e, transcrie=cade_dupa_cost)
            p.randeaza = lambda pdf, n: png(200, 100)
            p.tura()
            with self.assertRaises(Cadere):
                p.tura(preia=False)
            (_, r1), = e.ops('rezerva')
            d = next((tmp / 'ocr_erp').glob('e41_*'))
            st = json.loads((d / 'stare.json').read_text(encoding='utf-8'))
            st['local'] = 'pierduta'
            E.scrie_stare(d, st)
            p2 = pas(tmp, e, transcrie=functools.partial(E.transcrie_pagina, http=http))
            p2.randeaza = lambda pdf, n: png(200, 100)
            p2.tura(preia=True); p2.tura(preia=False)
            self.assertEqual(len(apeluri), 1, 'un singur apel Claude')
            self.assertNotIn(('deconteaza', {'cheie': r1['cheie'], 'cost': None}), e.ops('deconteaza'))
            jos['v'] = False
            self.assertEqual(p2.reconciliaza_restante(), 0)
            self.assertEqual(e.ops('deconteaza')[-1], ('deconteaza', {'cheie': r1['cheie'], 'cost': 0.0}))
            self.assertNotIn(('deconteaza', {'cheie': r1['cheie'], 'cost': None}), e.ops('deconteaza'))

    def test_coada_necitibila_termenul_36h_se_aplica(self):
        # Jakarinos #1486 r8 P2: coada.citeste() esueaza persistent; peste 36 h cererea se lasa ('pierduta'), fara alte prelungiri
        class CoadaRupta(CoadaFalsa):
            def citeste(self, id):
                raise OSError('lipsa')
        with temporar() as tmp:
            ceas = {'t': 1_000_000.0}
            e = EdgeFals({'preia': lambda a, n: ok(cerere()) if n == 1 else ok({'cerere': None}), 'pdf': url_ok,
                          'heartbeat': lambda a, n: ok({'acceptat': True})})
            p = pas(tmp, e, coada=CoadaRupta(), acum=lambda: ceas['t'])
            p.tura()
            st, = p.active()
            self.assertEqual(st['pas'], 'asteapta')
            p.tura(preia=False)
            self.assertEqual(p.active()[0]['local'], 'activa', 'inainte de termen: inca asteapta')
            ceas['t'] += E.MAX_ASTEPTARE_COADA_S + 1
            hb0 = len(e.ops('heartbeat'))
            p.tura(preia=False)
            self.assertEqual(p.active(), [], 'dupa termen: cererea lasata')
            self.assertEqual(len(e.ops('heartbeat')), hb0, 'nicio prelungire dupa termen')
            p.tura(preia=False)
            self.assertEqual(len(e.ops('heartbeat')), hb0)

    def test_producatorul_spune_exact_ce_s_a_facut(self):
        # Jakarinos #1486 r9 P2: aceeasi gramatica ca fn_ofertare_ocrl_text_scrie (regex-ul din migrare)
        import re
        regex = re.compile(r'^ocr-local-(lighton-mineru|fara-benzi)(-claude|-claude-partial)?(-transcriere)?$')
        cazuri = [((True, 0, {'stare': 'complet'}, {}), 'ocr-local-lighton-mineru'),
                  ((True, 3, {'stare': 'complet', 'nearbitrate': 0}, {}), 'ocr-local-lighton-mineru-claude'),
                  ((True, 3, {'stare': 'plafon', 'nearbitrate': 40}, {}), 'ocr-local-lighton-mineru-claude-partial'),
                  ((True, 2, {'stare': 'complet', 'nearbitrate': 5}, {}), 'ocr-local-lighton-mineru-claude-partial'),
                  ((True, 2, {'stare': 'reconciliat'}, {}), 'ocr-local-lighton-mineru-claude-partial'),
                  # (r10 P2) o decizie aplicata + un rezultat necunoscut (502) / o diferenta ramasa la om = NU „toate verificate”
                  ((True, 1, {'stare': 'complet', 'nearbitrate': 0, 'necunoscut': 1}, {}), 'ocr-local-lighton-mineru-claude-partial'),
                  ((True, 1, {'stare': 'complet', 'nearbitrate': 0, 'necunoscut': 0, 'la_om': 1}, {}), 'ocr-local-lighton-mineru-claude-partial'),
                  ((True, 2, {'stare': 'complet', 'nearbitrate': 0, 'necunoscut': 0, 'la_om': 0}, {}), 'ocr-local-lighton-mineru-claude'),
                  ((False, 0, None, {2: 'x'}), 'ocr-local-fara-benzi-transcriere'),
                  ((True, 1, {'stare': 'complet'}, {2: 'x'}), 'ocr-local-lighton-mineru-claude-transcriere')]
        for args, asteptat in cazuri:
            self.assertEqual(E.producator(*args), asteptat, args)
            self.assertTrue(regex.fullmatch(asteptat))
            self.assertLessEqual(len(asteptat), 60)   # CHECK-ul provenientei: ^[a-z0-9-]{1,60}$

    def test_costul_raportat_din_registrele_persistente(self):
        # Jakarinos #1486 r9 P2: apeluri decontate si salvate, cadere inainte de scriere, reluare fara apeluri noi -> acelasi cost total
        with temporar() as tmp:
            d = tmp / 'e41'
            pd = d / 'd1'
            pd.mkdir(parents=True)
            (pd / 'decizii.jsonl').write_text(''.join(json.dumps(x) + '\n' for x in (
                {'a': 'a' * 32, 'sursa': 'claude', 'cost_usd': 0.0123}, {'a': 'b' * 32, 'sursa': 'claude', 'cost_usd': 0.02},
                {'item_sha256': 'x', 'sursa': 'fara_ai', 'cost_usd': 0})), encoding='utf-8')
            # (r10 P2) arbitrajul: un apel PORNIT fara decizie salvata (cadere) = limita rezervata; o rezervare fara apel = 0; cheia cu
            # decizie apare o singura data (deduplicare)
            (pd / 'arbitraj_apeluri.jsonl').write_text(''.join(json.dumps(x) + chr(10) for x in (
                {'a': 'a' * 32, 'faza': 'rezervare', 'limita': 0.05}, {'a': 'a' * 32, 'faza': 'start', 'limita': 0.05},
                {'a': 'f' * 32, 'faza': 'rezervare', 'limita': 0.03}, {'a': 'f' * 32, 'faza': 'start', 'limita': 0.03},
                {'a': '9' * 32, 'faza': 'rezervare', 'limita': 0.03})), encoding='utf-8')
            reg = E.RegistruTranscriere(d)
            reg.scrie(2, 'rezervare', 'c' * 32, limita=0.05)
            reg.scrie(2, 'start', 'c' * 32, limita=0.05)
            reg.scrie(2, 'cost', 'c' * 32, cost=0.031, text='t')
            reg.scrie(2, 'gata', 'c' * 32, text='t')
            reg.scrie(3, 'rezervare', 'd' * 32, limita=0.04)
            reg.scrie(3, 'start', 'd' * 32, limita=0.04)          # apel pornit fara cost cunoscut -> limita (conservator)
            reg.scrie(4, 'rezervare', 'e' * 32, limita=0.04)      # rezervare fara apel -> 0
            self.assertEqual(E.cost_persistent(pd, d), round(0.0123 + 0.02 + 0.03 + 0.031 + 0.04, 4))

    def test_refuz_api_nefacturat_cost_raportat_zero(self):
        # Jakarinos #1486 r11 P2: arbitrajul REAL primeste 401 / 403 / 429 (nefacturat) -> costul persistent raportat = 0, si cu decontarea
        # temporar indisponibila (restanta), si dupa repornire (recalcul din registre)
        for status in (401, 403, 429):
            with temporar() as tmp:
                d = tmp / 'plan'
                items_sintetice(d, 1)
                e = EdgeFals({'rezerva': lambda a, n: ok({'ok': True, 'existenta': False}), 'deconteaza': lambda a, n: (502, {'error': 'gateway'})})
                banca = E.BancaERP(E.ApelErp(e, dormi=lambda s: None), 41, TOK)
                arb = ARB.Arbitraj(tmp / 'coada', 'c000001', {'activ': True, 'plafon_cerere_usd': 5, 'plafon_zi_usd': 5, 'motiv': None}, CHEIE,
                                   ARB.contract_arbitru(), http=Api(lambda c, n, s=status: (s, {'error': {'type': 'x'}})), banca=banca)
                arb.plan(d, None)
                self.assertTrue(e.ops('rezerva'), 'apelul a fost rezervat si trimis')
                self.assertEqual(E.cost_persistent(d, tmp / 'fara_plasa'), 0.0, status)
                # repornire: acelasi calcul din registre
                self.assertEqual(E.cost_persistent(d, tmp / 'fara_plasa'), 0.0, status)

    def test_cadere_intre_decizie_si_gata_costul_real(self):
        # Jakarinos #1486 r7 P2: decizia (cost 0,0123) salvata, procesul cade INAINTE de 'gata' -> la reluare decontarea cu 0,0123 (nu None),
        # fara apel nou; 'gata' + 'decontat' scrise dupa confirmare
        with temporar() as tmp:
            d = tmp / 'plan'
            d.mkdir()
            a1 = 'c3' * 16
            (d / 'arbitraj_apeluri.jsonl').write_text(''.join(json.dumps(x) + '\n' for x in (
                {'a': a1, 'faza': 'rezervare', 'limita': 0.02}, {'a': a1, 'faza': 'start', 'limita': 0.02})), encoding='utf-8')
            (d / 'decizii.jsonl').write_text(json.dumps({'a': a1, 'item_sha256': 'x', 'cost_usd': 0.0123}) + '\n', encoding='utf-8')
            e = EdgeFals({})
            b = E.BancaERP(E.ApelErp(e, dormi=lambda s: None), 41, TOK)
            E.inchide_apeluri_necunoscute(d, b)
            self.assertEqual(e.ops('deconteaza'), [('deconteaza', {'cheie': E.BancaERP.cheie(a1), 'cost': 0.0123})])
            faze = [json.loads(l)['faza'] for l in (d / 'arbitraj_apeluri.jsonl').read_text(encoding='utf-8').splitlines()]
            self.assertEqual(faze[-2:], ['gata', 'decontat'])
            E.inchide_apeluri_necunoscute(d, b)
            self.assertEqual(len(e.ops('deconteaza')), 1, 'a doua reluare: nimic')

    def test_pdf_502_la_cererea_noua_nu_opreste_procesul(self):
        # Jakarinos #1486 r7 P2: prima operatie pdf a unei cereri nou-preluate raspunde 502 (necunoscut) -> tura continua, cererea ramane
        # activa; tura urmatoare reia si descarca
        with temporar() as tmp:
            e = EdgeFals({'preia': lambda a, n: ok(cerere()) if n == 1 else ok({'cerere': None}),
                          'pdf': lambda a, n: (502, {'error': 'gateway'}) if n == 1 else url_ok(a, n)})
            p = pas(tmp, e)
            p.tura()
            st, = p.active()
            self.assertEqual(st['pas'], 'descarcare')
            p.tura(preia=False)
            self.assertNotEqual(p.active()[0]['pas'] if p.active() else 'gata', 'descarcare')

    def test_rezervare_existenta_refuzata_se_inchide_cu_cost_zero(self):
        # Jakarinos r1 P1: reluarea aceleiasi chei primeste refuz (autorizarea retrasa intre timp) -> fara apel, rezervarea inchisa cu 0
        e = EdgeFals({'rezerva': lambda a, n: ok({'refuz': 'plafon_oprit', 'existenta': True, 'motiv': 'oprit'})})
        b = E.BancaERP(E.ApelErp(e, dormi=lambda s: None), 41, TOK)
        a = 'ab' * 16
        with self.assertRaises(ARB.Oprire) as o:
            b.rezerva(a, 1, 0.02)
        self.assertEqual(o.exception.stare, 'plafon')
        self.assertEqual(e.ops('deconteaza'), [('deconteaza', {'cheie': E.BancaERP.cheie(a), 'cost': 0.0})])
        e2 = EdgeFals({'rezerva': lambda a, n: ok({'refuz': 'inchisa', 'existenta': True, 'stare': 'decontata'})})
        b2 = E.BancaERP(E.ApelErp(e2, dormi=lambda s: None), 41, TOK)
        with self.assertRaises(ARB.Oprire):
            b2.rezerva(a, 1, 0.02)
        self.assertEqual(e2.ops('deconteaza'), [], 'rezervarea inchisa nu se mai deconteaza')

    def test_scriere_ambigua_reluata_cu_acelasi_text(self):
        with temporar() as tmp:
            e = EdgeFals({'preia': lambda a, n: ok(cerere()) if n == 1 else ok({'cerere': None}), 'pdf': url_ok,
                          'text_scrie': lambda a, n: (500, {})})
            p = pas(tmp, e)
            p.tura(); p.tura(preia=False)
            scrieri = [a for _, a in e.ops('text_scrie')]
            self.assertEqual(len(scrieri), 4)
            self.assertEqual(len({json.dumps(x, sort_keys=True) for x in scrieri}), 1)
            self.assertFalse(e.ops('esec'))                                 # necunoscut != esec
            st = json.loads(next((tmp / 'ocr_erp').glob('e41_*/stare.json')).read_text(encoding='utf-8'))
            self.assertEqual(st['local'], 'scriere_necunoscuta')

    def test_reluare_aceeasi_cerere_pastreaza_coada(self):
        with temporar() as tmp:
            e = EdgeFals({'preia': lambda a, n: ok(cerere()) if n in (1, 3) else ok({'cerere': None}), 'pdf': url_ok,
                          'heartbeat': lambda a, n: ok({'acceptat': True})})
            q = CoadaFalsa('citeste_mineru')
            p = pas(tmp, e, coada=q)
            p.tura(preia=True)
            st, = p.active()
            st['local'] = 'pierduta'                                   # ex. termen expirat: o preluare noua (token nou) o reia
            E.scrie_stare(p.dir_cerere(st), st)
            p.tura(preia=True)
            st2, = p.active()
            self.assertEqual((st2['coada_id'], len(q.adaugate)), (st['coada_id'], 1))
            self.assertEqual(len(e.ops('pdf')), 1)                     # PDF-ul din cache (aceeasi amprenta), fara a doua descarcare

    def test_coada_eroare_esec(self):
        with temporar() as tmp:
            e = EdgeFals({'preia': lambda a, n: ok(cerere()) if n == 1 else ok({'cerere': None}), 'pdf': url_ok})
            p = pas(tmp, e, coada=CoadaFalsa('eroare'))
            p.tura(); p.tura(preia=False)
            (_, a), = e.ops('esec')
            self.assertIn('coada', a['motiv'])
            self.assertFalse(e.ops('text_scrie'))


class CoadaSareArbitrajulERP(unittest.TestCase):
    def test_cererile_erp_nu_se_arbitreaza_in_coada(self):
        scrise = []

        class Fals:
            coada = type('X', (), {'scrie': lambda self, c: scrise.append(json.loads(json.dumps(c)))})()
            arbitraj_config = None

            def jurnal(self, *a, **k):
                raise AssertionError('fara jurnal de arbitraj')
        c = {'id': 'c000101', 'cine': E.CINE, 'planuri': [{'cale': 'x', 'dezacorduri': 5}]}
        Q.Lucrator.arbitreaza(Fals(), c)
        self.assertEqual(c['planuri'][0]['arbitraj']['stare'], 'oprit')
        self.assertTrue(Q.e_cerere_erp(c))
        self.assertFalse(Q.e_cerere_erp({'cine': 'chat'}))
        self.assertEqual(len(scrise), 1)


if __name__ == '__main__':
    unittest.main()
