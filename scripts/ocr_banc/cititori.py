"""Citirea benzilor setului cu UN model nou (GPU, local, in WSL). Nimic din productie nu se atinge:
- GPU: gpu.lock comun luat exclusiv (proprietar 'ocr_banc'), cererea E3 (gpu.cerere) verificata inaintea fiecarei benzi -> la
  cerere: oprire curata (server oprit, lacat eliberat), reluarea sare benzile gata (gpu_cedare.py, regula comuna);
- server vLLM PROPRIU pe port separat (8027+), pornit si oprit de banc; portul ocupat = refuz (nu folosim serverul altcuiva);
  doar IP loopback, fara proxy, telemetria vLLM oprita, HF offline la citire (imaginile nu pleaca de pe masina);
- Paddle in proces, cu modelele din dosarul bancului (PADDLE_PDX_CACHE_HOME sub dosar_modele, altfel refuz);
- iesirea DOAR in <iesire>/citiri/<model>/<plan>/<banda>/ (raw.txt = octetii exacti, text.md = forma evaluata, result.json).
Reluare: banda cu result.json se sare (cu --reia-esuate se recitesc cele esuate). Termen depasit la Paddle (fir blocat) = oprire."""
import base64
import contextlib
import datetime
import hashlib
import http.client
import json
import os
import pathlib
import signal
import socket
import subprocess
import sys
import tempfile
import threading
import time

from ocr_local.gpu_cedare import cerere_activa

from . import cai

PROPRIETAR = 'ocr_banc'
PROXY = ('HTTP_PROXY', 'HTTPS_PROXY', 'ALL_PROXY', 'http_proxy', 'https_proxy', 'all_proxy')
MEMORIE_LIBERA_MIB = 1500  # peste atat folosit la pornire = altceva tine placa (servicii OCR / E3): refuz


def sha(b): return hashlib.sha256(b).hexdigest()


def salveaza(p, v):
    p = pathlib.Path(p); tmp = p.with_name(p.name + '.tmp')
    tmp.write_text(json.dumps(v, ensure_ascii=False, indent=1), encoding='utf-8'); os.replace(tmp, p)


# ---------- GPU: lacat, fereastra, memorie ----------
@contextlib.contextmanager
def lacat_gpu(cale, run_id):
    """Acelasi protocol ca read.gpu_lock: creat exclusiv, sters la final doar daca e tot al nostru (token)."""
    cale = pathlib.Path(cale); token = os.urandom(16).hex()
    try:
        with cale.open('x', encoding='utf-8') as f:
            json.dump({'owner': PROPRIETAR, 'run_id': run_id, 'token': token, 'pid': os.getpid(), 'since': time.time()}, f)
    except FileExistsError:
        raise SystemExit('GPU ocupat: %s exista (%s) - nu pornesc' % (cale, cale.read_text(encoding='utf-8', errors='replace')[:200]))
    try: yield token
    finally:
        try:
            if json.loads(cale.read_text(encoding='utf-8')).get('token') == token: cale.unlink()
        except (OSError, ValueError): pass


def e_noapte(acum=None):
    """Fereastra de noapte 22:00-06:00 ora Romaniei (ziua GPU-ul e al serviciului OCR Izometrie). Fus indisponibil = exceptie."""
    from zoneinfo import ZoneInfo
    t = acum or datetime.datetime.now(ZoneInfo('Europe/Bucharest'))
    return t.hour >= 22 or t.hour < 6


def memorie_gpu():
    """(folosit_mib, total_mib) din nvidia-smi sau None (necunoscut, NU zero)."""
    try:
        r = subprocess.run(['nvidia-smi', '--query-gpu=memory.used,memory.total', '--format=csv,noheader,nounits'],
                           capture_output=True, text=True, timeout=15)
    except (OSError, subprocess.TimeoutExpired): return None
    if r.returncode != 0 or not r.stdout.strip(): return None
    try:
        u, t = [int(x.strip()) for x in r.stdout.strip().splitlines()[0].split(',')]
    except ValueError: return None
    return u, t


class EsantionMemorie:
    """Maximul memoriei folosite pe placa, esantionat la 1 s pe toata rularea (server vLLM sau Paddle in proces)."""
    def __init__(self, pas=1.0):
        self.pas, self.max, self.esantioane, self.esecuri = pas, None, 0, 0
        self._stop = threading.Event(); self._fir = threading.Thread(target=self._bucla, daemon=True)
    def _bucla(self):
        while not self._stop.is_set():
            m = memorie_gpu()
            if m is None: self.esecuri += 1
            else:
                self.esantioane += 1; self.max = m[0] if self.max is None else max(self.max, m[0])
            self._stop.wait(self.pas)
    def porneste(self): self._fir.start(); return self
    def opreste(self): self._stop.set(); self._fir.join(10)


# ---------- server vLLM propriu ----------
def port_ocupat(port):
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        s.settimeout(1)
        return s.connect_ex(('127.0.0.1', port)) == 0


def mediu_fara_retea(baza=None):
    env = dict(os.environ if baza is None else baza)
    for k in PROXY: env.pop(k, None)
    env.update(NO_PROXY='127.0.0.1,::1,localhost', no_proxy='127.0.0.1,::1,localhost', HF_HUB_OFFLINE='1', TRANSFORMERS_OFFLINE='1',
               HF_DATASETS_OFFLINE='1', VLLM_NO_USAGE_STATS='1', DO_NOT_TRACK='1', HF_HUB_DISABLE_TELEMETRY='1')
    return env


def _get_json(port, cale, timeout=10):
    c = http.client.HTTPConnection('127.0.0.1', port, timeout=timeout)
    try:
        c.request('GET', cale); r = c.getresponse(); body = r.read()
        return r.status, (json.loads(body) if r.status == 200 else None)
    finally: c.close()


class ServerVllm:
    def __init__(self, cfg, dosar, jurnal):
        self.cfg, self.dosar, self.jurnal = cfg, pathlib.Path(dosar), pathlib.Path(jurnal)
        self.port = int(cfg['server']['port']); self.nume = cfg['server']['nume_servit']; self.p = None

    def comanda(self):
        exe = pathlib.Path(sys.executable).with_name('vllm')  # vllm-ul DIN mediul bancului, nu altul din PATH
        if not exe.exists(): raise SystemExit('nu gasesc %s (ruleaza cu python-ul din venv-ul vLLM al bancului)' % exe)
        args = [a.replace('{dosar}', str(self.dosar)) for a in self.cfg['server']['argumente']]
        if args.count('--port') != 1 or args[args.index('--port') + 1] != str(self.port): raise SystemExit('--port din argumente != server.port')
        if args.count('--host') != 1 or args[args.index('--host') + 1] != '127.0.0.1': raise SystemExit('serverul bancului asculta doar pe 127.0.0.1')
        return [str(exe)] + args

    def porneste(self, termen=900):
        if not (1024 < self.port < 65536) or self.port in (8017, 8018): raise SystemExit('port interzis pentru banc: %d' % self.port)
        if port_ocupat(self.port): raise SystemExit('portul %d raspunde deja: nu folosesc serverul altcuiva - refuz' % self.port)
        cmd = self.comanda(); f = self.jurnal.open('ab')
        self.p = subprocess.Popen(cmd, stdout=f, stderr=subprocess.STDOUT, stdin=subprocess.DEVNULL, start_new_session=True, env=mediu_fara_retea())
        f.close(); end = time.monotonic() + termen
        while time.monotonic() < end:
            if self.p.poll() is not None: raise SystemExit('serverul vLLM s-a oprit la pornire (cod %s) - vezi %s' % (self.p.returncode, self.jurnal))
            try:
                st, data = _get_json(self.port, '/v1/models', 5)
                if st == 200:
                    got = [(m.get('id'), m.get('root')) for m in (data or {}).get('data') or []]
                    if got != [(self.nume, str(self.dosar))]: raise SystemExit('pe portul %d ruleaza altceva: %s' % (self.port, got))
                    return cmd
            except (OSError, http.client.HTTPException, ValueError): pass
            time.sleep(3)
        raise SystemExit('serverul vLLM nu a pornit in %d s - vezi %s' % (termen, self.jurnal))

    def opreste(self):
        """Tot grupul de procese (vLLM porneste copii): SIGTERM, apoi SIGKILL; portul trebuie sa ramana inchis."""
        if self.p is None: return True
        for sig, astept in ((signal.SIGTERM, 60), (signal.SIGKILL, 30)):
            try: os.killpg(self.p.pid, sig)
            except ProcessLookupError: break
            try: self.p.wait(astept); break
            except subprocess.TimeoutExpired: continue
        for _ in range(20):
            if not port_ocupat(self.port): return True
            time.sleep(1)
        return False


# ---------- adaptoare ----------
class CititorVllm:
    """O cerere OpenAI chat/completions in flux, ca read.read_lighton: imaginea (+ promptul modelului, daca are), termen strict."""
    def __init__(self, cfg, prompt):
        self.cfg, self.prompt = cfg, prompt; self.port = int(cfg['server']['port'])

    def citeste(self, img, termen):
        content = [{'type': 'image_url', 'image_url': {'url': 'data:image/png;base64,' + base64.b64encode(img).decode()}}]
        if self.prompt: content.append({'type': 'text', 'text': self.prompt})
        payload = {'model': self.cfg['server']['nume_servit'], 'messages': [{'role': 'user', 'content': content}], **self.cfg.get('cerere', {}),
                   'stream': True, 'stream_options': {'include_usage': True}}
        conn = http.client.HTTPConnection('127.0.0.1', self.port, timeout=termen)
        expirat = threading.Event(); t0 = time.monotonic()
        def taie():
            expirat.set()
            try:
                if conn.sock: conn.sock.shutdown(socket.SHUT_RDWR)
            except OSError: pass
        tm = threading.Timer(termen, taie); tm.daemon = True; tm.start()
        raw, fin, err, usage = '', None, None, None
        try:
            conn.request('POST', '/v1/chat/completions', json.dumps(payload).encode(), {'Content-Type': 'application/json'})
            r = conn.getresponse()
            if r.status != 200: raise RuntimeError('HTTP_%d' % r.status)
            while True:
                line = r.readline()
                if expirat.is_set() or not line: break
                if not line.startswith(b'data: '): continue
                d = line[6:].strip()
                if d == b'[DONE]': break
                pk = json.loads(d)
                if pk.get('usage'): usage = pk['usage']
                for c in pk.get('choices', []):
                    raw += (c.get('delta') or {}).get('content') or ''; fin = c.get('finish_reason') or fin
        except Exception as e:
            err = '%s:%s' % (type(e).__name__, str(e)[:200])
        finally:
            tm.cancel(); conn.close()
        sem = 'deadline' if expirat.is_set() else None
        return raw, {'ok': fin == 'stop' and not err and not sem, 'finish_reason': fin, 'signal': sem, 'error': None if sem else err,
                     'seconds': round(time.monotonic() - t0, 2), 'usage': usage}


def markdown_paddle(rezultate, dosar_tmp):
    """Markdown-ul fiecarui rezultat Paddle: proprietatea `markdown` (dict cu 'markdown_texts' sau text), altfel save_to_markdown.
    Nimic gasit = eroare explicita (nu text gol tacit)."""
    parti = []
    for k, res in enumerate(rezultate):
        md = getattr(res, 'markdown', None)
        if isinstance(md, dict) and isinstance(md.get('markdown_texts'), str): parti.append(md['markdown_texts']); continue
        if isinstance(md, str): parti.append(md); continue
        d = pathlib.Path(dosar_tmp) / ('r%d' % k); d.mkdir(parents=True, exist_ok=True)
        res.save_to_markdown(save_path=str(d))
        f = sorted(d.rglob('*.md'))
        if not f: raise RuntimeError('rezultatul Paddle %d nu are markdown' % k)
        parti.append('\n\n'.join(x.read_text(encoding='utf-8') for x in f))
    if not parti: raise RuntimeError('Paddle nu a intors niciun rezultat')
    return '\n\n'.join(parti)


class CititorPaddle:
    def __init__(self, cfg, dosar_modele):
        cache = os.environ.get('PADDLE_PDX_CACHE_HOME')
        rad = cai.locala(dosar_modele).resolve()
        if not cache or rad not in pathlib.Path(cache).resolve().parents:
            raise SystemExit('PADDLE_PDX_CACHE_HOME trebuie sa fie sub %s (modelele bancului, nu ~/.paddlex)' % rad)
        os.environ.update({k: v for k, v in mediu_fara_retea({}).items()})
        os.environ.setdefault('PADDLE_PDX_DISABLE_MODEL_SOURCE_CHECK', 'True')
        for k in PROXY: os.environ.pop(k, None)
        from paddleocr import PaddleOCRVL  # parametrii necunoscuti -> TypeError explicit, nu ignorati
        self.cfg = cfg; self.p = PaddleOCRVL(**cfg.get('constructor', {}))

    def citeste(self, img, termen):
        box = {}; t0 = time.monotonic()
        with tempfile.TemporaryDirectory(prefix='ocr_banc_') as tmp:
            cale = pathlib.Path(tmp) / 'banda.png'; cale.write_bytes(img)
            def lucru():
                try: box['md'] = markdown_paddle(list(self.p.predict(str(cale), **self.cfg.get('predict', {}))), tmp)
                except BaseException as e: box['e'] = e
            th = threading.Thread(target=lucru, daemon=True); th.start(); th.join(termen)
            sec = round(time.monotonic() - t0, 2)
            if th.is_alive(): return '', {'ok': False, 'signal': 'deadline', 'error': None, 'seconds': sec, 'blocat': True}
        if 'e' in box: return '', {'ok': False, 'signal': None, 'error': '%s:%s' % (type(box['e']).__name__, str(box['e'])[:300]), 'seconds': sec}
        return box['md'], {'ok': True, 'signal': None, 'error': None, 'seconds': sec, 'finish_reason': 'stop'}

    def opreste(self):
        self.p = None
        try:
            import paddle
            paddle.device.cuda.empty_cache()
        except Exception: pass
        return True


# ---------- formatul iesirii ----------
def text_evaluat(raw, fmt):
    """Forma pe care o evalueaza bancul. 'markdown' = raw neschimbat. 'dots_json' = lista de blocuri {category, text} a lui dots.ocr
    (prompt layout) -> textul blocurilor in ordinea data (tabelele raman HTML, imaginile fara text sar). Neparsabil = raw + semnal."""
    if fmt == 'markdown': return raw, None
    if fmt == 'dots_json':
        s = raw.strip()
        if s.startswith('```'): s = s.split('\n', 1)[1] if '\n' in s else ''; s = s.rsplit('```', 1)[0]
        try: blocuri = json.loads(s)
        except ValueError: return raw, 'json_neparsabil'
        if not isinstance(blocuri, list) or not all(isinstance(b, dict) for b in blocuri): return raw, 'json_forma_neasteptata'
        return '\n\n'.join(b['text'] for b in blocuri if isinstance(b.get('text'), str) and b['text'].strip()), None
    raise SystemExit('format necunoscut: %s' % fmt)


# ---------- rularea ----------
def mediu_pip():
    try:
        r = subprocess.run([sys.executable, '-m', 'pip', 'freeze'], capture_output=True, text=True, timeout=120)
        return r.stdout if r.returncode == 0 else None
    except (OSError, subprocess.TimeoutExpired): return None


def ruleaza(set_doc, cheie, cfg_all, iesire, *, permite_zi=False, ignora_memorie=False, reia_esuate=False, max_benzi=None, manifest=None):
    cfg = cfg_all['modele'][cheie]; iesire = cai.locala(iesire)
    out = iesire / 'citiri' / cheie; out.mkdir(parents=True, exist_ok=True)
    try: noapte = e_noapte()
    except Exception as e: raise SystemExit('nu pot stabili ora Romaniei (%s): fara fereastra sigura, folosesti --permite-zi doar cu acordul chat-ului' % e)
    if not noapte and not permite_zi: raise SystemExit('ziua (06-22) GPU-ul e al serviciului OCR Izometrie: rulare doar noaptea sau cu --permite-zi')
    mem = memorie_gpu()
    if mem is None and not ignora_memorie: raise SystemExit('nvidia-smi indisponibil: nu pot verifica daca placa e libera')
    if mem and mem[0] > MEMORIE_LIBERA_MIB and not ignora_memorie:
        raise SystemExit('pe placa sunt deja %d MiB folositi (servicii OCR / E3 pornite?) - refuz' % mem[0])
    prompt, prompt_sha = None, None
    if cfg.get('prompt_fisier'):
        pf = iesire / 'prompturi' / cfg['prompt_fisier']
        if not pf.is_file(): raise SystemExit('lipseste promptul %s (copiat VERBATIM din depozitul modelului, vezi README)' % pf)
        prompt = pf.read_text(encoding='utf-8').strip()
        if not prompt or 'COMPLETEAZA' in prompt: raise SystemExit('promptul %s e gol / sablon' % pf)
        prompt_sha = sha(prompt.encode())
    elif cfg.get('prompt'): prompt = cfg['prompt']; prompt_sha = sha(prompt.encode())
    lock = cai.locala(cfg_all['gpu_lock']); run_id = '%s_%d' % (cheie, int(time.time()))
    benzi = set_doc['benzi'][:max_benzi] if max_benzi else set_doc['benzi']
    stare = {'model': cheie, 'repo': cfg['repo'], 'run_id': run_id, 'adaptor': cfg['adaptor'], 'pornit': time.time(),
             'memorie_inainte_mib': mem[0] if mem else None, 'memorie_total_mib': mem[1] if mem else None, 'benzi': len(benzi),
             'citite': 0, 'sarite': 0, 'esuate': 0, 'imagini_schimbate': 0, 'prompt_sha256': prompt_sha,
             'revizie': (manifest or {}).get('revizie_sha'), 'greutati_sha256': (manifest or {}).get('greutati_sha256'), 'status': 'pornire'}
    pip = mediu_pip()
    if pip is not None: (out / 'mediu_pip.txt').write_text(pip, encoding='utf-8'); stare['mediu_pip_sha256'] = sha(pip.encode())
    salveaza(out / 'stare.json', stare)
    with lacat_gpu(lock, run_id):
        if cerere_activa(lock): stare['status'] = 'cedat_e3_inainte_de_pornire'; salveaza(out / 'stare.json', stare); return stare
        esant = EsantionMemorie().porneste(); server = None; cititor = None
        try:
            t0 = time.monotonic()
            if cfg['adaptor'] == 'vllm':
                dosar = cai.locala(cfg_all['dosar_modele']) / cfg['dosar']
                server = ServerVllm(cfg, dosar, out / 'server_vllm.log'); stare['comanda_server'] = server.porneste()
                cititor = CititorVllm(cfg, prompt)
            elif cfg['adaptor'] == 'paddle':
                cititor = CititorPaddle(cfg, cfg_all['dosar_modele'])
                import paddleocr
                stare['paddleocr'] = getattr(paddleocr, '__version__', None); stare['constructor'] = cfg.get('constructor', {})
            else: raise SystemExit('adaptor necunoscut: %s' % cfg['adaptor'])
            stare['incarcare_s'] = round(time.monotonic() - t0, 1); stare['status'] = 'citire'; salveaza(out / 'stare.json', stare)
            incalzit = False
            for b in benzi:
                if cerere_activa(lock): stare['status'] = 'cedat_e3'; stare['banda_urmatoare'] = '%s/%s' % (b['plan'], b['band']); break
                d = out / b['plan'] / b['band']; rp = d / 'result.json'
                if rp.exists():
                    vechi = json.loads(rp.read_text(encoding='utf-8'))
                    if vechi.get('image_sha256') == b['image_sha256'] and vechi.get('greutati_sha256') == stare['greutati_sha256'] \
                            and vechi.get('prompt_sha256') == prompt_sha and (vechi.get('ok') or not reia_esuate):
                        stare['sarite'] += 1; continue
                img = cai.sub(b['plan_dir'], b['image']).read_bytes()
                if sha(img) != b['image_sha256']: stare['imagini_schimbate'] += 1; continue  # numarata, raportata
                if not incalzit:  # prima cerere (compilari, cache) nu intra in timp
                    _, mi = cititor.citeste(img, cfg_all['termen_s']); incalzit = True; stare['incalzire'] = mi
                    if mi.get('blocat'): stare['status'] = 'oprit_termen_paddle'; break
                d.mkdir(parents=True, exist_ok=True)
                raw, meta = cititor.citeste(img, cfg_all['termen_s'])
                text, semnal_format = text_evaluat(raw, cfg.get('format', 'markdown'))
                (d / 'raw.txt').write_bytes(raw.encode('utf-8')); (d / 'text.md').write_bytes(text.encode('utf-8'))
                meta.update(band=b['band'], plan=b['plan'], page=b['page'], image_sha256=b['image_sha256'], model=cheie,
                            greutati_sha256=stare['greutati_sha256'], prompt_sha256=prompt_sha, raw_sha256=sha(raw.encode()),
                            text_sha256=sha(text.encode()), semnal_format=semnal_format, run_id=run_id)
                salveaza(rp, meta); stare['citite'] += 1; stare['esuate'] += 0 if meta['ok'] else 1
                if meta.get('blocat'): stare['status'] = 'oprit_termen_paddle'; break  # firul Paddle nu se poate opri: iesim, procesul elibereaza placa
                if stare['citite'] % 20 == 0: stare['memorie_max_mib'] = esant.max; salveaza(out / 'stare.json', stare)
            else:
                stare['status'] = 'complet'
        finally:
            oprit = cititor.opreste() if isinstance(cititor, CititorPaddle) else True
            if server is not None: oprit = server.opreste()
            esant.opreste()
            stare.update(memorie_max_mib=esant.max, esantioane_memorie=esant.esantioane, esecuri_nvidia_smi=esant.esecuri,
                         oprit_curat=oprit, terminat=time.time())
            if stare['status'] in ('pornire', 'citire'): stare['status'] = 'intrerupt'
            salveaza(out / 'stare.json', stare)
    return stare
