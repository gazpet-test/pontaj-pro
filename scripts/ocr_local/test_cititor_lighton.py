"""LightOn-3 in locul lui LightOn-2 (decizia owner-ului 22.12.2026, dupa bancul PR #1489): comutatorul din config, amprenta greutatilor
la pornire (fail-closed), recunoasterea vLLM-ului ramas din cealalta varianta, proveniența textului si proba de calitate.
python -B -m unittest ocr_local.test_cititor_lighton -v (PYTHONPATH=scripts). Fara GPU, fara WSL, fara retea; nu citeste config-ul real
al serverului (comutatorul e mutat pe un fisier temporar in fiecare test)."""
import hashlib, json, pathlib, re, tempfile, unittest
from unittest.mock import patch
from . import read as RD
from . import erp_local as E
from . import proba_cititor as PC
from .compare import check_result
from .e3_contract import E3Error
from .e3_gpu import WslModels, Coordinator, radacini_servite
from .plan import plan, load_plan
from .test_ocr_local import lines_image

PACKAGE = pathlib.Path(__file__).parent
# Valorile LightOn-2 din protocol.json de pe origin/main INAINTE de variante (sursa independenta: copiate din fisierul vechi, nu din cod)
LIGHTON2_MAIN = {
    'model': 'lightonai/LightOnOCR-2-1B bf16', 'served_model_name': 'LightOnOCR2',
    'served_root': '/mnt/c/Users/Public/paw-data/models/LightOnOCR-2-1B', 'endpoint': 'http://127.0.0.1:8017',
    'weights': 'C:/Users/Public/paw-data/models/LightOnOCR-2-1B/model.safetensors',
    'weights_sha256': 'cbe12d0831cca119facce91268fc7c5fb72babdf919a6e352e3131bda85c8fbb', 'prompt': None,
    'request_settings': {'temperature': 0, 'max_tokens': 8192},
    'vllm_serve': 'vllm serve /mnt/c/Users/Public/paw-data/models/LightOnOCR-2-1B --host 127.0.0.1 --port 8017 --tensor-parallel-size 1 --gpu-memory-utilization 0.85 --max-model-len 16384 --max-num-seqs 8 --served-model-name LightOnOCR2',
    'guard': 'streaming'}
MINERU_SHA_MAIN = 'f2650d91aaa619534980445034f62cde27fc3fa0430aaf5c3302b91179cad0c5'
# LightOn-3: SHA-256 al fisierului model.safetensors (= ETag-ul LFS de pe Hugging Face la revizia 23d54408..., fisa bancului
# paw-data/out/ocr_banc/modele/lighton3_1b.json -> fisiere_sha256); NU amprenta agregata a setului (7a1c577a...)
LIGHTON3_SHA = '32879861d5cdc3b2c3909d3f9a47dc8f7338685d13113c8c98c144f68b358dbb'
CONFIG_PROD = {'distributie': 'Ubuntu-24.04', 'python_control': '/usr/bin/python3', 'vram_baza_mb': 1400,
               'modele': {'lighton': {'python': '/opt/codex-dots/venv/bin/python', 'gpu_memory_utilization': 0.3},
                          'mineru': {'python': '/opt/codex-dots/venv/bin/python', 'gpu_memory_utilization': 0.4}},
               'gpu_mod': 'la_cerere', 'inactiv_minute': 10}


class Comutator(unittest.TestCase):
    """Fiecare test muta comutatorul pe un fisier temporar (config-ul real al serverului nu intra in teste)."""
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory(); self.addCleanup(self.tmp.cleanup)
        self.cfg = pathlib.Path(self.tmp.name) / 'config.json'
        brut = RD.protocol_brut(); brut['comutator'] = dict(brut['comutator'], config=str(self.cfg))
        p = patch('ocr_local.read.protocol_brut', side_effect=lambda: json.loads(json.dumps(brut))); p.start(); self.addCleanup(p.stop)

    def scrie(self, obj=None, raw=None):
        self.cfg.write_bytes(raw if raw is not None else json.dumps(obj).encode('utf-8'))

    def test_variantele_declarate(self):
        p2, p3 = RD.protocol('lighton2'), RD.protocol('lighton3')
        self.assertEqual(p2['readers']['lighton'], LIGHTON2_MAIN)                 # revenirea = exact LightOn-2 de pe main
        self.assertEqual(p2['version'], 'lighton-mineru-v2')                       # aceeasi versiune: citirile vechi raman valide la revenire
        l3 = p3['readers']['lighton']
        self.assertEqual(p3['version'], 'lighton3-mineru-v3'); self.assertNotEqual(p2['version'], p3['version'])
        self.assertEqual((l3['served_model_name'], l3['weights_sha256']), ('LightOnOCR3', LIGHTON3_SHA))
        self.assertTrue(l3['served_root'].endswith('/LightOnOCR-3-1B') and l3['weights'].endswith('/LightOnOCR-3-1B/model.safetensors'))
        self.assertTrue(l3['served_root'].startswith('/mnt/c/') and l3['weights'].replace('C:', '/mnt/c', 1).startswith(l3['served_root']))
        # acelasi apel ca in banc si ca LightOn-2: doar imaginea, temperatura 0, 8192 tokeni, acelasi port (nu ruleaza simultan)
        for k in ('prompt', 'request_settings', 'endpoint', 'guard'):
            self.assertEqual(l3[k], LIGHTON2_MAIN[k], k)
        self.assertIn('--served-model-name LightOnOCR3', l3['vllm_serve']); self.assertIn(l3['served_root'] + ' ', l3['vllm_serve'])
        self.assertEqual(p2['readers']['mineru'], p3['readers']['mineru'])         # MinerU ramane al doilea cititor, neschimbat
        self.assertEqual(p3['readers']['mineru']['weights_sha256'], MINERU_SHA_MAIN)
        self.assertEqual(list(p3['readers']), ['lighton', 'mineru'])               # ordinea pornirii ca inainte
        for x in (p2, p3):
            self.assertNotIn('variante_lighton', x); self.assertEqual(x['gpu_lock'], 'C:/Users/Public/paw-data/gpu.lock')
            self.assertEqual(set(x['radacini_servite']['lighton']), {LIGHTON2_MAIN['served_root'], l3['served_root']})

    def test_comutatorul_din_config(self):
        self.assertFalse(self.cfg.exists())
        self.assertEqual(RD.protocol()['cititor_lighton'], 'lighton3')            # fisier lipsa = implicit (decizia 22.12)
        self.scrie(dict(CONFIG_PROD)); self.assertEqual(RD.protocol()['cititor_lighton'], 'lighton3')   # cheie lipsa = implicit
        self.scrie(dict(CONFIG_PROD, cititor_lighton='lighton2'))
        p = RD.protocol(); self.assertEqual((p['cititor_lighton'], p['version'], p['readers']['lighton']['served_model_name']), ('lighton2', 'lighton-mineru-v2', 'LightOnOCR2'))
        self.scrie(dict(CONFIG_PROD, cititor_lighton='lighton3')); self.assertEqual(RD.protocol()['readers']['lighton']['weights_sha256'], LIGHTON3_SHA)

    def test_comutator_necunoscut_refuz(self):
        for v in ('lighton4', 'LightOn3', '', None, 3, ['lighton3'], {'x': 1}):
            self.scrie(dict(CONFIG_PROD, cititor_lighton=v))
            with self.assertRaises(ValueError, msg=repr(v)): RD.protocol()
        for raw in (b'{stricat', b'', b'[1, 2]', b'"lighton3"', '\ufeff{}'.encode('utf-8'), b'\xff\xfe{\x00}\x00'):
            self.scrie(raw=raw)
            with self.assertRaises(ValueError, msg=raw): RD.protocol()
        with self.assertRaises(ValueError): RD.protocol('lighton9')

    def test_config_ilizibil_nu_e_implicit(self):
        self.cfg.mkdir()   # cale existenta, dar nu se poate citi ca fisier: eroare, nu implicitul (L18)
        with self.assertRaises(OSError): RD.protocol()

    def test_varianta_fixata_la_pornirea_procesului(self):
        # Jakarinos #1497 r1 P1-2: config schimbat cat ruleaza coada / E3 = efect abia la repornire (modelul pornit si citirea raman la fel)
        with patch.dict(RD._FIXATA, clear=True):
            self.scrie(dict(CONFIG_PROD, cititor_lighton='lighton2'))
            self.assertEqual(RD.fixeaza_varianta(RD.protocol()['cititor_lighton']), 'lighton2')
            self.scrie(dict(CONFIG_PROD, cititor_lighton='lighton3'))
            p = RD.protocol(); self.assertEqual((p['cititor_lighton'], p['version']), ('lighton2', 'lighton-mineru-v2'))
            self.assertEqual(RD.protocol('lighton3')['cititor_lighton'], 'lighton3')   # explicit ramane explicit
            self.assertEqual(RD.fixeaza_varianta('lighton2'), 'lighton2')              # idempotent
            with self.assertRaises(ValueError): RD.fixeaza_varianta('lighton3')
            self.assertEqual(RD.varianta_fixata(), 'lighton2')
        with patch.dict(RD._FIXATA, clear=True):
            with self.assertRaises(ValueError): RD.fixeaza_varianta('lighton9')
            self.assertIsNone(RD.varianta_fixata())
            self.assertEqual(RD.protocol()['cititor_lighton'], 'lighton3')            # nefixat = comutatorul

    def test_e3_copilul_primeste_varianta_fixata(self):
        from . import e3_read as R3
        from PIL import Image
        trimis = {}

        class Pipe:
            def poll(self, t): return True
            def recv(self): return ('raw', None)
            def close(self): pass

        class Proc:
            pid = None
            def __init__(self, target, args, daemon): trimis['args'] = args
            def start(self): pass

        class Ctx:
            def Pipe(self, duplex): return Pipe(), Pipe()
            def Process(self, **k): return Proc(**k)
        with patch.dict(RD._FIXATA, {'v': 'lighton2'}, clear=True), patch.object(R3.multiprocessing, 'get_context', return_value=Ctx()):
            self.assertEqual(R3.Reader()('lighton', Image.new('RGB', (10, 10), 'white'), pathlib.Path(self.tmp.name) / 'r', 20), 'raw')
        self.assertEqual(trimis['args'][-1], 'lighton2')
        # in copilul `spawn` (fara fixare): varianta primita bate config-ul schimbat intre timp
        self.scrie(dict(CONFIG_PROD, cititor_lighton='lighton3')); vazut = []

        class Conn:
            def send(self, x): vazut.append(x)
            def close(self): pass

        def rr(out, name, **k):
            vazut.append(RD.protocol()['cititor_lighton']); raise RuntimeError('stop')
        with patch.object(RD, 'protocol', RD.protocol), patch.object(RD, 'run_reader', rr):
            R3._reader_process(pathlib.Path(self.tmp.name), 'lighton', 20, Conn(), 'lighton2')
        self.assertEqual(vazut[0], 'lighton2')

    def test_wsl_models_acelasi_cititor_ca_protocolul(self):
        for cfg, var, ok in ((CONFIG_PROD, 'lighton3', True), (dict(CONFIG_PROD, cititor_lighton='lighton3'), 'lighton3', True),
                             (dict(CONFIG_PROD, cititor_lighton='lighton2'), 'lighton2', True),
                             (dict(CONFIG_PROD, cititor_lighton='lighton2'), 'lighton3', False),
                             (CONFIG_PROD, 'lighton2', False), (dict(CONFIG_PROD, cititor_lighton='lighton3'), 'lighton2', False)):
            if ok:
                WslModels(cfg, RD.protocol(var))
            else:
                with self.assertRaises(E3Error) as e: WslModels(cfg, RD.protocol(var))
                self.assertEqual(e.exception.cod, 'config_cititor')
        # memoria: aceeasi impartire ca azi (LightOn-3 are arhitectura LightOn-2) si aceleasi limite de refuz
        with self.assertRaises(E3Error): WslModels(dict(CONFIG_PROD, modele={'lighton': {'python': 'x', 'gpu_memory_utilization': .5}, 'mineru': {'python': 'x', 'gpu_memory_utilization': .4}}), RD.protocol('lighton3'))

    def test_procesele_vllm_ale_ambelor_variante_sunt_recunoscute(self):
        p = RD.protocol('lighton3'); m = WslModels(CONFIG_PROD, p); trimis = []
        with patch.object(WslModels, 'py', lambda self, code, *a: trimis.append((code, a)) or '{"lighton": [7], "mineru": []}'):
            self.assertEqual(m.processes(), {'lighton': [7], 'mineru': []})
        code, args = trimis[0]; roots = json.loads(args[0])
        self.assertEqual(set(roots['lighton']), {LIGHTON2_MAIN['served_root'], p['readers']['lighton']['served_root']})
        self.assertEqual(roots['mineru'], [p['readers']['mineru']['served_root']])
        self.assertIn('any(x in a for x in r)', code)
        # protocoalele false din testele E3 (fara radacini_servite) raman pe radacina proprie
        self.assertEqual(radacini_servite({'readers': {'lighton': {'served_root': '/a'}}}), {'lighton': ['/a']})

    def test_pornirea_cu_lighton3(self):
        m = WslModels(CONFIG_PROD, RD.protocol('lighton3')); cmd = []
        with patch.object(WslModels, 'py', lambda self, code, *a: cmd.append(json.loads(a[0])) or '123'):
            self.assertEqual(m.start('lighton'), 123)
        a = cmd[0]
        self.assertEqual(a[a.index('serve') + 1], '/mnt/c/Users/Public/paw-data/models/LightOnOCR-3-1B')
        self.assertEqual(a[a.index('--served-model-name') + 1], 'LightOnOCR3')
        self.assertEqual(a[a.index('--gpu-memory-utilization') + 1], '0.3'); self.assertEqual(a[a.index('--max-model-len') + 1], '16384')
        self.assertEqual((a[a.index('--port') + 1], a[a.index('--max-num-seqs') + 1]), ('8017', '1'))

    def test_greutati_gresite_nu_pornesc_modelul(self):
        # amprenta la pornire, fail-closed: fisierul de greutati cu alt SHA = refuz INAINTE de orice vllm serve
        w = pathlib.Path(self.tmp.name) / 'model.safetensors'; w.write_bytes(b'nu e LightOn-3')
        p = RD.protocol('lighton3'); p['readers']['lighton']['weights'] = str(w)
        m = WslModels(CONFIG_PROD, p); pornite = []

        class Lacat:
            token = 't'
            def claim(self): return True
        with patch.object(WslModels, 'processes', lambda self: {'lighton': [], 'mineru': []}), \
             patch.object(WslModels, 'start', lambda self, n: pornite.append(n) or 1):
            with self.assertRaises(RuntimeError) as e:
                Coordinator(Lacat(), m, pathlib.Path(self.tmp.name) / 'servicii.json').reconcile(False)
        self.assertEqual(pornite, []); self.assertIn('refuz', str(e.exception))
        w.write_bytes(b'x'); p['readers']['lighton']['weights_sha256'] = hashlib.sha256(b'x').hexdigest()
        m.verify('lighton')   # amprenta potrivita = trece

    def _plan(self):
        d = pathlib.Path(self.tmp.name); lines_image().save(d / 'i.png')
        plan(d / 'i.png', d / 'out', clockwise=0, kind='continuous_text'); return d / 'out'

    def test_planul_si_citirea_poarta_varianta(self):
        self.scrie(dict(CONFIG_PROD, cititor_lighton='lighton2'))
        out = self._plan(); doc = load_plan(out)
        self.assertEqual((doc['versions']['protocol'], doc['versions']['cititor_lighton']), ('lighton-mineru-v2', 'lighton2'))
        def fake(data, o, cfg, dl):
            (o / 'request_started.json').write_text('{}'); return 'text 12,5', {'ok': True}
        with patch.dict(RD.FUNCS, {'lighton': fake}), patch('ocr_local.read.verify_weights', side_effect=lambda cfg: cfg['weights_sha256']):
            st = RD.run_reader(out, 'lighton', run_id='v2', check_server=False, lock=False)
            self.assertEqual((st['status'], st['protocol'], st['weights_sha256']), ('complete', 'lighton-mineru-v2', LIGHTON2_MAIN['weights_sha256']))
            # comutare cu cititul vechi pe disc: benzile LightOn-2 NU se refolosesc si NU se suprascriu (oprire de verificat), nu amestec
            self.scrie(dict(CONFIG_PROD, cititor_lighton='lighton3'))
            st = RD.run_reader(out, 'lighton', run_id='v3', check_server=False, lock=False)
            self.assertEqual((st['status'], st['motiv']), ('interrupted_needs_review', 'rezultat existent incompatibil'))
        b = doc['bands'][0]; res = json.loads((out / ('page%04d' % b['page']) / b['id'] / 'lighton' / 'result.json').read_text(encoding='utf-8'))
        self.assertEqual(res['weights_sha256'], LIGHTON2_MAIN['weights_sha256'])
        # compararea accepta doar citirea protocolului ACTIV: LightOn-2 sub LightOn-3 = respinsa, sub revenire = acceptata
        self.assertFalse(check_result(res, 'lighton', b, RD.protocol('lighton3')))
        self.assertTrue(check_result(res, 'lighton', b, RD.protocol('lighton2')))
        # un plan facut dupa comutare poarta varianta noua
        d3 = pathlib.Path(self.tmp.name) / 'p3'; d3.mkdir(); lines_image().save(d3 / 'i.png')
        plan(d3 / 'i.png', d3 / 'out', clockwise=0, kind='continuous_text')
        v = load_plan(d3 / 'out')['versions']
        self.assertEqual((v['protocol'], v['cititor_lighton']), ('lighton3-mineru-v3', 'lighton3'))
        # comutator stricat: planul (pas CPU, si al erp-local) NU pica - ar deveni esec definitiv al documentului in ERP - ci noteaza
        # „necunoscut”; citirea refuza (protocolul nu se poate rezolva)
        self.scrie(raw=b'{stricat')
        d4 = pathlib.Path(self.tmp.name) / 'p4'; d4.mkdir(); lines_image().save(d4 / 'i.png')
        plan(d4 / 'i.png', d4 / 'out', clockwise=0, kind='continuous_text')
        v = load_plan(d4 / 'out')['versions']
        self.assertEqual((v['protocol'], v['cititor_lighton']), (None, 'necunoscut'))
        with self.assertRaises(ValueError):
            RD.run_reader(d4 / 'out', 'lighton', run_id='x', check_weights=False, check_server=False, lock=False)

    def test_lansatorul_cozii_foloseste_configul_comutatorului(self):
        # paritate (L19): comutatorul citeste exact config-ul dat cozii de lansator (CONFIG din scripts/server/ocr_coada_lansator.py)
        src = (PACKAGE.parent / 'server' / 'ocr_coada_lansator.py').read_text(encoding='utf-8')
        m = re.search(r"^CONFIG = r'([^']+)'$", src, re.M)
        self.assertIsNotNone(m)
        brut = json.loads((PACKAGE / 'protocol.json').read_text(encoding='utf-8'))
        self.assertEqual(brut['comutator']['config'], m.group(1))
        self.assertEqual((brut['comutator']['cheie'], brut['comutator']['implicit']), ('cititor_lighton', 'lighton3'))
        self.assertNotIn('lighton', brut['readers'])   # LightOn doar in variante: nimeni nu-l poate citi ocolind comutatorul
        self.assertNotIn('version', brut)               # versiunea vine din varianta activa, nu dintr-o valoare globala


class Provenienta(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory(); self.addCleanup(self.tmp.cleanup)
        d = pathlib.Path(self.tmp.name); lines_image().save(d / 'i.png')
        with patch('ocr_local.read.varianta_activa', return_value='lighton3'):
            plan(d / 'i.png', d / 'out', clockwise=0, kind='continuous_text')
        self.out = d / 'out'; self.bands = load_plan(self.out)['bands']
        self.assertGreaterEqual(len(self.bands), 2)

    def rez(self, b, reader, sha, raw='x'):
        o = self.out / ('page%04d' % b['page']) / b['id'] / reader; o.mkdir(parents=True, exist_ok=True)
        (o / 'raw.txt').write_text(raw, encoding='utf-8')
        (o / 'result.json').write_text(json.dumps({'ok': True, 'reader': reader, 'weights_sha256': sha}) if sha != '!' else '{stricat', encoding='utf-8')

    def test_varianta_dupa_greutati(self):
        self.assertEqual(RD.varianta_dupa_greutati('lighton', LIGHTON3_SHA), 'lighton3')
        self.assertEqual(RD.varianta_dupa_greutati('lighton', LIGHTON3_SHA.upper()), 'lighton3')
        self.assertEqual(RD.varianta_dupa_greutati('lighton', LIGHTON2_MAIN['weights_sha256']), 'lighton2')
        self.assertEqual(RD.varianta_dupa_greutati('mineru', MINERU_SHA_MAIN), 'mineru')
        for r, s in (('lighton', MINERU_SHA_MAIN), ('lighton', None), ('lighton', ''), ('lighton', 5), ('mineru', LIGHTON3_SHA), ('alt', LIGHTON3_SHA)):
            self.assertIsNone(RD.varianta_dupa_greutati(r, s), (r, s))

    def test_cititori_folositi(self):
        self.assertEqual(E.cititori_folositi(self.out), {})                        # nicio banda citita
        for b in self.bands:
            self.rez(b, 'lighton', LIGHTON3_SHA); self.rez(b, 'mineru', MINERU_SHA_MAIN)
        n = len(self.bands)
        self.assertEqual(E.cititori_folositi(self.out), {'lighton': {'varianta': 'lighton3', 'benzi': n, 'variante': {'lighton3': n}},
                                                         'mineru': {'varianta': 'mineru', 'benzi': n, 'variante': {'mineru': n}}})
        self.rez(self.bands[0], 'lighton', LIGHTON2_MAIN['weights_sha256'])        # amestec (citit inainte si dupa comutare)
        self.rez(self.bands[1], 'mineru', '!')                                     # rezultat ilizibil = necunoscut, nu ghicit
        c = E.cititori_folositi(self.out)
        self.assertEqual(c['lighton'], {'varianta': 'amestec', 'benzi': n, 'variante': {'lighton2': 1, 'lighton3': n - 1}})
        self.assertEqual(c['mineru']['variante'], {'mineru': n - 1, 'necunoscut': 1})
        self.assertEqual(c['mineru']['varianta'], 'amestec')

    def test_producatorul_ramane_in_gramatica_bd(self):
        # fn_ofertare_ocrl_text_scrie (20270310a) si ecranul (ofertareProvenienta.js) accepta DOAR aceasta gramatica: varianta merge in
        # rezumat (ofertare_ocrl_cereri.rezumat), nu in producator, pana la o migrare separata
        sql = (PACKAGE.parent.parent / 'supabase' / 'migrations' / '20270310a_ofertare_ocr_local_implicit.sql').read_text(encoding='utf-8')
        m = re.search(r"p_producator !~ '([^']+)'", sql); self.assertIsNotNone(m)
        js = (PACKAGE.parent.parent / 'src' / 'ofertareProvenienta.js').read_text(encoding='utf-8')
        mj = re.search(r'const RE_OCR_LOCAL = /(.+)/\s*$', js, re.M); self.assertIsNotNone(mj)
        self.assertEqual(m.group(1), mj.group(1))
        for args in ((True, 0, None, {}), (True, 2, {'stare': 'complet'}, {}), (False, 0, None, {1: 'x'})):
            self.assertRegex(E.producator(*args), m.group(1))


class ProbaCalitate(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory(); self.addCleanup(self.tmp.cleanup)
        d = pathlib.Path(self.tmp.name); lines_image().save(d / 'i.png')
        with patch('ocr_local.read.varianta_activa', return_value='lighton2'):
            plan(d / 'i.png', d / 'vechi', clockwise=0, kind='continuous_text')
        self.vechi, self.nou = d / 'vechi', d / 'nou'; self.bands = load_plan(self.vechi)['bands']

    def scrie(self, plan_dir, b, reader, sha, raw, ok=True):
        o = plan_dir / ('page%04d' % b['page']) / b['id'] / reader; o.mkdir(parents=True, exist_ok=True)
        (o / 'raw.txt').write_text(raw, encoding='utf-8')
        (o / 'result.json').write_text(json.dumps({'ok': ok, 'reader': reader, 'weights_sha256': sha, 'signal': None if ok else 'bucla'}), encoding='utf-8')

    def toate(self, plan_dir, var):
        for b in self.bands:
            self.scrie(plan_dir, b, 'lighton', LIGHTON3_SHA if var == 'lighton3' else LIGHTON2_MAIN['weights_sha256'], 'Cantitate 12,5 mc')
            self.scrie(plan_dir, b, 'mineru', MINERU_SHA_MAIN, 'Cantitate 12,5 mc')

    def test_citiri_lipsa_nu_sunt_acord(self):
        # Jakarinos #1497 r1 P2: citirile lipsa nu devin „zero diferente”
        PC.pregateste(self.vechi, self.nou)
        for b in self.bands:
            self.scrie(self.nou, b, 'lighton', LIGHTON3_SHA, 'Cantitate 12,5 mc')   # doar LightOn nou; vechiul si MinerU lipsesc
        rez = PC.compara(self.vechi, self.nou)
        self.assertEqual(rez['total'].get('comparate', 0), 0)
        self.assertTrue(any('lipseste citirea' in x and 'vechi lighton' in x and 'nou mineru' in x for x in rez['probleme']))
        self.assertTrue(any('nicio banda comparabila' in x for x in rez['probleme']))
        self.assertNotIn('dif_mineru_nou', rez['benzi_detalii'][0])
        with patch('builtins.print'):
            self.assertEqual(PC.main(['compara', str(self.vechi), str(self.nou)]), 2)
        # banda oprita de garda (rezultat prezent, ok = false) = necomparabila, nu problema; scoasa din totaluri
        self.toate(self.vechi, 'lighton2'); self.toate(self.nou, 'lighton3')
        b0 = self.bands[0]; self.scrie(self.vechi, b0, 'mineru', MINERU_SHA_MAIN, '', ok=False)
        rez = PC.compara(self.vechi, self.nou)
        self.assertEqual(rez['probleme'], [])
        self.assertEqual((rez['total']['comparate'], rez['total']['necomparabile']), (len(self.bands) - 1, 1))
        self.assertIn('oprita: vechi mineru (bucla)', rez['benzi_detalii'][0]['necomparabila'])

    def test_raportul_nu_se_scrie_in_planuri(self):
        PC.pregateste(self.vechi, self.nou); self.toate(self.vechi, 'lighton2'); self.toate(self.nou, 'lighton3')
        plan_vechi = (self.vechi / 'plan.json').read_bytes()
        for t in (self.vechi / 'plan.json', self.nou / 'x.md', self.vechi, self.vechi / 'page0001' / 'r.md'):
            with patch('builtins.print'):
                self.assertEqual(PC.main(['compara', str(self.vechi), str(self.nou), '--iesire', str(t)]), 2, t)
        self.assertEqual((self.vechi / 'plan.json').read_bytes(), plan_vechi)
        self.assertFalse((self.nou / 'x.md').exists())
        bun = pathlib.Path(self.tmp.name) / 'raport.md'
        with patch('builtins.print'):
            self.assertEqual(PC.main(['compara', str(self.vechi), str(self.nou), '--iesire', str(bun)]), 0)
        self.assertIn('lighton3', bun.read_text(encoding='utf-8'))
        with self.assertRaises(ValueError): PC.pregateste(self.vechi, self.vechi / 'sub')

    def test_pregateste_copiaza_doar_planul_si_imaginile(self):
        for b in self.bands:
            self.scrie(self.vechi, b, 'lighton', LIGHTON2_MAIN['weights_sha256'], 'vechi')
        (self.vechi / 'text_conv.txt').write_text('vechi', encoding='utf-8')
        r = PC.pregateste(self.vechi, self.nou)
        self.assertEqual(r['benzi'], len(self.bands)); load_plan(self.nou)
        self.assertFalse(any(p.is_dir() for p in self.nou.glob('page*/*')))     # nicio citire copiata
        self.assertFalse((self.nou / 'text_conv.txt').exists())
        self.assertEqual((self.vechi / 'text_conv.txt').read_text(encoding='utf-8'), 'vechi')   # planul vechi neatins
        with self.assertRaises(ValueError): PC.pregateste(self.vechi, self.nou)  # destinatia existenta = refuz

    def test_compara(self):
        PC.pregateste(self.vechi, self.nou)
        b0 = self.bands[0]
        for b in self.bands:
            self.scrie(self.vechi, b, 'lighton', LIGHTON2_MAIN['weights_sha256'], 'Cantitate 12,5 mc si 3 buc')
            self.scrie(self.vechi, b, 'mineru', MINERU_SHA_MAIN, 'Cantitate 12,5 mc si 8 buc')
            self.scrie(self.nou, b, 'mineru', MINERU_SHA_MAIN, 'Cantitate 12,5 mc si 8 buc')
            self.scrie(self.nou, b, 'lighton', LIGHTON3_SHA, 'Cantitate 12,5 mc si 8 buc' if b is b0 else 'Cantitate 12,5 mc si 3 buc')
        rez = PC.compara(self.vechi, self.nou)
        self.assertEqual(rez['probleme'], [])
        r0 = rez['benzi_detalii'][0]
        self.assertEqual((r0['vechi'], r0['nou'], r0['pierdute'], r0['aparute']), ('lighton2', 'lighton3', ['3'], ['8']))
        self.assertEqual((r0['dif_mineru_vechi'], r0['dif_mineru_nou']), (2, 0))
        n = len(self.bands)
        self.assertEqual(rez['total']['comparate'], n); self.assertEqual(rez['total']['identice'], n - 1)
        self.assertIn('| %s | lighton2 | lighton3 |' % b0['id'], PC.raport_md(rez))
        # citirea noua facuta tot cu LightOn-2 (comutatorul uitat) = proba invalida, iesire 2
        self.scrie(self.nou, b0, 'lighton', LIGHTON2_MAIN['weights_sha256'], 'x')
        rez = PC.compara(self.vechi, self.nou); self.assertTrue(any('nu lighton3' in x for x in rez['probleme']))
        with patch('builtins.print'):
            self.assertEqual(PC.main(['compara', str(self.vechi), str(self.nou)]), 2)

    def test_compara_refuza_planuri_diferite(self):
        PC.pregateste(self.vechi, self.nou)
        doc = json.loads((self.nou / 'plan.json').read_text(encoding='utf-8')); doc['bands'] = doc['bands'][1:]
        (self.nou / 'plan.json').write_text(json.dumps(doc), encoding='utf-8')
        with self.assertRaises(ValueError): PC.compara(self.vechi, self.nou)


if __name__ == '__main__':
    unittest.main()
