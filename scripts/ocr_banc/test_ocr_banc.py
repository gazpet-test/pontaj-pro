"""Teste pe date SINTETICE (nimic din documente reale). Din scripts/:  python3 -B -m unittest ocr_banc.test_ocr_banc -v"""
import hashlib
import io
import json
import pathlib
import tempfile
import unittest
from unittest import mock

from ocr_local.compare import compare_band, item_hash

from ocr_banc import cai, cititori, evalueaza, setul, verifica, zone

TEXT_L = ('Lucrări de construcție pentru beneficiar\n\nCantitate totală estimată 1.250,50 m conductă DN600 pentru rețeaua de '
          'distribuție a gazelor naturale în municipiu.\n\n| Nr | Denumire | UM | Cant |\n|---|---|---|---|\n'
          '| 1 | Conductă PE | m | 120 |\n| 2 | Robinet | buc | 4 |\n')
TEXT_M = TEXT_L.replace('construcție', 'constructie').replace('1.250,50', '1.250,60').replace('| buc | 4 |', '| buc | 5 |')
TEXT_NOU = ('Lucrări de construcție pentru beneficiar\nCantitate totală estimată 1.250,50 m conductă DN600 pentru rețeaua de '
            'distribuție a gazelor naturale în municipiu.\n<table><tr><th>Nr</th><th>Denumire</th><th>UM</th><th>Cant</th></tr>'
            '<tr><td>1</td><td>Conductă PE</td><td>m</td><td>120</td></tr><tr><td>2</td><td>Robinet</td><td>buc</td><td>5</td></tr></table>')
BAND = {'id': 'p0001_b0', 'page': 1, 'kind': 'continuous_text', 'image': 'page0001/p0001_b0.png', 'image_sha256': 'a' * 64}
OK = {'ok': True, 'seconds': 2.0}


def itemi(raw_l=TEXT_L, raw_m=TEXT_M):
    _, its = compare_band(BAND, raw_l, OK, raw_m, OK)
    return {i['id']: i for i in its}


def extrage_text(it, raw_nou, raw_l=TEXT_L, raw_m=TEXT_M):
    sa, sb, _ = zone.forma_comparatie(raw_l, raw_m)
    alte = [tuple(x['pozitie']['lighton']) for x in itemi(raw_l, raw_m).values() if x['tip'] == 'text' and x['id'] != it['id']]
    sus, jos, motiv = zone.ancore_consens(it, alte, sa)
    assert motiv is None, motiv
    return zone.zona_text(sus, jos, zone.flux(raw_nou))


class TestZone(unittest.TestCase):
    def test_itemi_sintetici(self):
        its = itemi()
        self.assertEqual(sorted(its), ['p0001_b0_r2', 'p0001_b0_t0', 'p0001_b0_t1'])
        self.assertEqual(its['p0001_b0_t1']['citire_lighton'], '1.250,50')

    def test_autoextragere_text(self):
        # fiecare cititor vechi isi regaseste EXACT propria citire (baza autoverificarii)
        for it in (x for x in itemi().values() if x['tip'] == 'text'):
            self.assertEqual(extrage_text(it, TEXT_L), (it['citire_lighton'], 'ok'))
            self.assertEqual(extrage_text(it, TEXT_M), (it['citire_mineru'], 'ok'))

    def test_extragere_text_cititor_nou_tabel_html(self):
        self.assertEqual(extrage_text(itemi()['p0001_b0_t1'], TEXT_NOU), ('1.250,50', 'ok'))
        self.assertEqual(extrage_text(itemi()['p0001_b0_t0'], TEXT_NOU), ('construcție', 'ok'))

    def test_ancora_negasita_si_neunica(self):
        it = itemi()['p0001_b0_t1']
        self.assertEqual(extrage_text(it, TEXT_NOU.replace('estimată', 'estimata')), (None, 'ancora_sus_negasita'))
        # text inventat intre ancore: ancora de sus se lungeste pana e unica, iar inventia ramane IN zona -> numarata ca eroare
        dublu = TEXT_NOU.replace('Cantitate totală estimată 1.250,50 m', 'Cantitate totală estimată 7 m conductă. Cantitate totală estimată 1.250,50 m')
        self.assertEqual(extrage_text(it, dublu), ('7 m conductă. Cantitate totală estimată 1.250,50', 'ok'))
        # tot consensul de deasupra repetat: nicio ancora unica -> nelocalizata (esec), nu ghicita
        triplu = ('Lucrări de construcție pentru beneficiar Cantitate totală estimată 9 m conductă DN600 pentru rețeaua de distribuție '
                  'a gazelor naturale în municipiu. ' + TEXT_NOU)
        self.assertEqual(extrage_text(it, triplu), (None, 'ancora_sus_neunica'))

    def test_rand(self):
        it = itemi()['p0001_b0_r2']; sa, sb, _ = zone.forma_comparatie(TEXT_L, TEXT_M)
        self.assertEqual(zone.zona_rand(it, sa, sb, TEXT_NOU), (['2', 'Robinet', 'buc', '5'], 'ok'))
        self.assertEqual(zone.zona_rand(it, sa, sb, TEXT_L)[0], it['celule_lighton'])
        self.assertEqual(zone.zona_rand(it, sa, sb, 'fara tabel aici'), (None, 'fara_tabel'))

    def test_scor_text(self):
        s = zone.scor_text('Execuția  lucrărilor 1,5 m', 'Execuţia lucrărilor 1,5 m')
        self.assertFalse(s['exact']); self.assertTrue(s['exact_norm']); self.assertTrue(s['cifre_egale'])
        self.assertEqual(s['diacritice'], [2, 2])
        s = zone.scor_text('Execuția 1,5 m', 'Executia 15 m')
        self.assertFalse(s['cifre_egale']); self.assertEqual(s['diacritice'], [0, 1]); self.assertGreater(s['cer'], 0)
        s = zone.scor_text('x', None)
        self.assertEqual((s['localizat'], s['cer']), (False, 1.0))

    def test_scor_rand_coada_si_absent(self):
        s = zone.scor_rand(['1', 'Robinet', 'buc', '4', ''], ['1', 'Robinet', 'buc', '4'])
        self.assertTrue(s['exact'])
        s = zone.scor_rand(['1', '', 'Robinet'], ['1', 'Robinet', ''])
        self.assertFalse(s['exact']); self.assertTrue(s['continut'])
        self.assertTrue(zone.scor_rand_absent(['9', 'x'], TEXT_NOU)['exact'])
        self.assertFalse(zone.scor_rand_absent(['2', 'Robinet', 'buc', '5'], TEXT_NOU)['exact'])

    def test_diacritice_in_plus(self):
        self.assertEqual(zone.diacritice_in_plus('JUDETUL', 'JUDEȚUL'), 1)
        self.assertEqual(zone.diacritice_in_plus('JUDEȚUL', 'JUDETUL'), 0)

    def test_lev(self):
        self.assertEqual(zone.lev('kitten', 'sitting'), (3, False))
        self.assertEqual(zone.lev('', 'abc'), (3, False))

    def test_consens(self):
        m, tot, mc, tc = zone.consens_pastrat(TEXT_L, TEXT_M, TEXT_L)
        self.assertEqual(m, tot); self.assertEqual(mc, tc); self.assertGreater(tot, 20)


class TestSet(unittest.TestCase):
    def test_decizia_prefera_claude(self):
        d = setul.decizia([{'sursa': 'filtru', 'decizie': 'fara_ai'}, {'sursa': 'claude', 'decizie': 'ales_mineru'}])
        self.assertEqual(d['decizie'], 'ales_mineru')
        self.assertIsNone(setul.decizia([]))

    def test_adevarul(self):
        its = itemi()
        a, m = setul.adevarul(its['p0001_b0_t1'], {'decizie': 'ales_lighton', 'text': '1.250,50'})
        self.assertEqual((a, m), ({'text': '1.250,50'}, None))
        self.assertEqual(setul.adevarul(its['p0001_b0_t1'], {'decizie': 'ales_lighton', 'text': 'altceva'})[1], 'text_ales_diferit_de_citire')
        a, _ = setul.adevarul(its['p0001_b0_r2'], {'decizie': 'text_propus', 'text': '2 |  | buc | 5'})
        self.assertEqual(a, {'celule': ['2', '', 'buc', '5']})
        rl = dict(its['p0001_b0_r2'], tip='rand_lipsa_lighton', celule_lighton=None)
        self.assertEqual(setul.adevarul(rl, {'decizie': 'ales_lighton', 'text': ''})[0], {'absent': True, 'rand_fals': rl['celule_mineru']})


def plan_sintetic(rad):
    """rad/lic/ocr/d1 cu plan.json, citirile vechi, dezacorduri.jsonl si decizii.jsonl ca in coada OCR."""
    d = rad / 'lic' / 'ocr' / 'd1'; (d / 'page0001').mkdir(parents=True)
    (d / 'plan.json').write_text(json.dumps({'status': 'plan_complete', 'input_sha256': 'b' * 64, 'bands': [BAND]}), encoding='utf-8')
    for r, raw in (('lighton', TEXT_L), ('mineru', TEXT_M)):
        x = d / 'page0001' / 'p0001_b0' / r; x.mkdir(parents=True)
        (x / 'raw.txt').write_bytes(raw.encode('utf-8')); (x / 'result.json').write_text(json.dumps(OK), encoding='utf-8')
    its = list(itemi().values())
    for it in its: it['plan_input_sha256'] = 'b' * 64; it['item_sha256'] = item_hash(it)
    (d / 'dezacorduri.jsonl').write_text(''.join(json.dumps(i, ensure_ascii=False) + '\n' for i in its), encoding='utf-8')
    by = {i['id']: i for i in its}
    decs = [{'id': 'p0001_b0_t0', 'item_sha256': by['p0001_b0_t0']['item_sha256'], 'decizie': 'fara_ai', 'sursa': 'filtru', 'text': ''},
            {'id': 'p0001_b0_t1', 'item_sha256': by['p0001_b0_t1']['item_sha256'], 'decizie': 'ales_lighton', 'sursa': 'claude', 'text': '1.250,50'},
            {'id': 'p0001_b0_r2', 'item_sha256': by['p0001_b0_r2']['item_sha256'], 'decizie': 'ales_mineru', 'sursa': 'claude', 'text': '2 | Robinet | buc | 5'}]
    (d / 'decizii.jsonl').write_text(''.join(json.dumps(x, ensure_ascii=False) + '\n' for x in decs), encoding='utf-8')
    return rad / 'lic' / 'ocr'


class TestCapCoada(unittest.TestCase):
    def test_set_si_evaluare(self):
        with tempfile.TemporaryDirectory() as tmp:
            tmp = pathlib.Path(tmp); radacina = plan_sintetic(tmp); iesire = tmp / 'out'
            doc = setul.construieste([radacina], 150, 1)
            self.assertEqual(doc['numarare']['per_selectie'], {'aur': 2, 'diacritice': 1})
            setul.scrie(doc, iesire / 'set.json'); doc = setul.incarca(iesire / 'set.json')
            with self.assertRaises(SystemExit): setul.scrie(doc, iesire / 'set.json')  # inghetat
            c = iesire / 'citiri' / 'nou' / 'lic__ocr__d1' / 'p0001_b0'; c.mkdir(parents=True)
            (c / 'text.md').write_bytes(TEXT_NOU.encode('utf-8')); (c / 'result.json').write_text(json.dumps({'ok': True, 'seconds': 1.0}))
            R = evalueaza.ruleaza(doc, iesire, ['nou'])
            self.assertEqual(R['autoverificare']['gresite'], 0, R['autoverificare'])
            self.assertEqual(R['autoverificare']['zone'], 2)
            aur = {c: R['pe_cititor'][c]['aur']['toate'] for c in ('lighton', 'mineru', 'nou')}
            self.assertEqual([aur[c]['exact'] for c in ('lighton', 'mineru', 'nou')], [1, 1, 2])
            self.assertEqual((aur['nou']['acord_corect_lighton'], aur['nou']['acord_corect_mineru']), (1, 1))
            self.assertEqual((aur['nou']['acord_fals_lighton'], aur['nou']['acord_fals_mineru']), (0, 0))
            dia = R['pe_cititor']['nou']['diacritice']['toate']
            self.assertEqual((dia['n'], dia['egal_cu_bogatul'], dia['diacritice']), (1, 1, [1, 1]))
            self.assertEqual(R['consens']['nou']['benzi'], 1)
            self.assertTrue((iesire / 'raport.md').read_text(encoding='utf-8').startswith('# Banc OCR'))

    def test_set_modificat_refuzat(self):
        with tempfile.TemporaryDirectory() as tmp:
            p = pathlib.Path(tmp) / 'set.json'; setul.scrie({'zone': [], 'benzi': []}, p)
            p.write_text('{"zone": [1], "benzi": []}', encoding='utf-8')
            with self.assertRaises(SystemExit): setul.incarca(p)


class TestLicente(unittest.TestCase):
    P = {'apache-2.0', 'mit'}

    def test_verdict(self):
        v = verifica.verdict_licenta
        self.assertEqual(v('apache-2.0', None, self.P, {}, 'a/b'), 'permisa')
        self.assertEqual(v('cc-by-nc-4.0', None, self.P, {}, 'a/b'), 'interzisa')
        self.assertEqual(v('other', 'dots license', self.P, {}, 'a/b'), 'neclara')
        self.assertEqual(v('other', 'dots license', self.P, {'a/b': 'other'}, 'a/b'), 'acceptata_om')
        self.assertEqual(v('other', 'Research only license', self.P, {'a/b': 'other'}, 'a/b'), 'interzisa')
        self.assertEqual(v(None, None, self.P, {}, 'a/b'), 'neclara')

    def _deschide(self, raspunsuri):
        def f(req, timeout):
            for k, v in raspunsuri.items():
                if req.full_url.startswith(verifica.API + k): return io.BytesIO(json.dumps(v).encode())
            raise AssertionError(req.full_url)
        return f

    def test_id_diferit_si_licenta(self):
        cfg = {'licente_permise': ['apache-2.0'], 'dosar_modele': '/nu/exista',
               'modele': {'m': {'repo': 'org/Model-1', 'adaptor': 'vllm', 'dosar': 'm'}}}
        info = {'id': 'org/Model-2', 'sha': 'c' * 40, 'cardData': {'license': 'apache-2.0'}, 'siblings': []}
        man = verifica.verifica('m', cfg, doar_licenta=True, deschide=self._deschide({'org/Model-1': info}))
        self.assertTrue(any('alt id' in x for x in man['refuz']))
        info = dict(info, id='org/Model-1', cardData={'license': 'cc-by-nc-sa-4.0'})
        man = verifica.verifica('m', cfg, doar_licenta=True, deschide=self._deschide({'org/Model-1': info}))
        self.assertTrue(any('interzisa' in x for x in man['refuz']))

    def test_greutati_comparate_cu_hf(self):
        with tempfile.TemporaryDirectory() as tmp:
            d = pathlib.Path(tmp) / 'm'; d.mkdir(); (d / 'model.safetensors').write_bytes(b'abc'); (d / 'config.json').write_text('{}')
            good = hashlib.sha256(b'abc').hexdigest()
            cfg = {'licente_permise': ['mit'], 'dosar_modele': tmp, 'modele': {'m': {'repo': 'o/m', 'adaptor': 'vllm', 'dosar': 'm'}}}
            for sha_hf, refuz in ((good, False), ('0' * 64, True)):
                info = {'id': 'o/m', 'sha': 'c' * 40, 'cardData': {'license': 'mit'},
                        'siblings': [{'rfilename': 'model.safetensors', 'lfs': {'sha256': sha_hf}}]}
                man = verifica.verifica('m', cfg, deschide=self._deschide({'o/m': info}))
                self.assertEqual(bool(man['refuz']), refuz, man['refuz'])
            man['refuz'] = []
            self.assertTrue(verifica.reverifica(man, cfg, 'm'))
            (d / 'model.safetensors').write_bytes(b'abd')
            with self.assertRaises(SystemExit): verifica.reverifica(man, cfg, 'm')

    def test_revizie_invalida(self):
        with self.assertRaises(SystemExit): verifica.info_hf('o/m', 'main', deschide=lambda *a, **k: None)
        with self.assertRaises(SystemExit): verifica.info_hf('../x', None, deschide=lambda *a, **k: None)


class TestDiverse(unittest.TestCase):
    def test_text_evaluat_dots(self):
        raw = json.dumps([{'category': 'Title', 'text': 'Titlu'}, {'category': 'Picture'}, {'category': 'Table', 'text': '<table></table>'}])
        self.assertEqual(cititori.text_evaluat(raw, 'dots_json'), ('Titlu\n\n<table></table>', None))
        self.assertEqual(cititori.text_evaluat('nu e json', 'dots_json'), ('nu e json', 'json_neparsabil'))
        self.assertEqual(cititori.text_evaluat('```json\n[{"text": "a"}]\n```', 'dots_json'), ('a', None))
        self.assertEqual(cititori.text_evaluat('# x', 'markdown'), ('# x', None))

    @unittest.skipIf(cai.os.name == 'nt', 'conversia spre /mnt/c se face in WSL')
    def test_cai(self):
        self.assertEqual(str(cai.locala('C:/Users/Public/x')), '/mnt/c/Users/Public/x')
        with self.assertRaises(ValueError): cai.locala('//gazpet-tnas/x')
        with tempfile.TemporaryDirectory() as tmp:
            with self.assertRaises(ValueError): cai.sub(tmp, '../iesire')

    def test_server_refuza_alt_host_si_port_productie(self):
        cfg = {'server': {'port': 8027, 'nume_servit': 'x', 'argumente': ['serve', '{dosar}', '--host', '0.0.0.0', '--port', '8027']}}
        s = cititori.ServerVllm(cfg, '/m', '/tmp/j.log')
        with mock.patch.object(pathlib.Path, 'exists', return_value=True):
            with self.assertRaises(SystemExit): s.comanda()
        s = cititori.ServerVllm(dict(cfg, server=dict(cfg['server'], port=8017)), '/m', '/tmp/j.log')
        with self.assertRaises(SystemExit): s.porneste()

    def test_lacat_gpu(self):
        with tempfile.TemporaryDirectory() as tmp:
            p = pathlib.Path(tmp) / 'gpu.lock'
            with cititori.lacat_gpu(p, 'r1'):
                self.assertTrue(p.exists())
                with self.assertRaises(SystemExit):
                    with cititori.lacat_gpu(p, 'r2'): pass
                self.assertTrue(p.exists())  # al doilea nu sterge lacatul primului
            self.assertFalse(p.exists())

    def test_noapte(self):
        import datetime
        self.assertTrue(cititori.e_noapte(datetime.datetime(2026, 12, 22, 23, 0)))
        self.assertTrue(cititori.e_noapte(datetime.datetime(2026, 12, 22, 5, 59)))
        self.assertFalse(cititori.e_noapte(datetime.datetime(2026, 12, 22, 12, 0)))


if __name__ == '__main__':
    unittest.main()
