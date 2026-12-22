"""Coordonare E3 și reconciliere WSL. Nicio comandă derivată din conținutul OCR."""
import contextlib
import datetime as dt
import http.client
import json
import math
import os
import pathlib
import random
import socket
import subprocess
import threading
import time
import uuid
from .client import save
from .e3_contract import E3Error


@contextlib.contextmanager
def mutex(path):
    """Lacăt OS eliberat și la crash; serializează instanțele E3, nu lacătele laboratorului."""
    p = pathlib.Path(path)
    p.parent.mkdir(parents=True, exist_ok=True)
    with p.open('a+b') as f:
        if not p.stat().st_size:
            f.write(b'0')
            f.flush()
        f.seek(0)
        try:
            if os.name == 'nt':
                import msvcrt
                msvcrt.locking(f.fileno(), msvcrt.LK_NBLCK, 1)
            else:
                import fcntl
                fcntl.flock(f, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except OSError:
            raise E3Error('ocupat') from None
        try:
            yield
        finally:
            f.seek(0)
            if os.name == 'nt':
                msvcrt.locking(f.fileno(), msvcrt.LK_UNLCK, 1)
            else:
                fcntl.flock(f, fcntl.LOCK_UN)


def pid_alive(pid):
    if not isinstance(pid, int) or pid <= 0:
        return False
    if os.name == 'nt':
        import ctypes
        kernel = ctypes.windll.kernel32
        kernel.OpenProcess.restype = ctypes.c_void_p
        handle = kernel.OpenProcess(0x1000, False, pid)
        if not handle:
            return kernel.GetLastError() == 5  # access denied ≠ proces dispărut
        kernel.CloseHandle.argtypes = [ctypes.c_void_p]
        try:
            code = ctypes.c_ulong()
            return not kernel.GetExitCodeProcess(ctypes.c_void_p(handle), ctypes.byref(code)) or code.value == 259
        finally:
            kernel.CloseHandle(handle)
    try:
        os.kill(pid, 0)
        return True
    except ProcessLookupError:
        return False
    except PermissionError:
        return True


def boot_time():
    if os.name == 'nt':
        import ctypes
        ctypes.windll.kernel32.GetTickCount64.restype = ctypes.c_ulonglong
        return time.time() - ctypes.windll.kernel32.GetTickCount64() / 1000
    return time.time() - float(pathlib.Path('/proc/uptime').read_text().split()[0])


def process_start(pid):
    """Identitatea procesului: PID-ul singur poate fi reutilizat după crash."""
    if not isinstance(pid, int) or pid <= 0:
        return None
    if os.name == 'nt':
        import ctypes as c
        from ctypes import wintypes as w
        kernel = c.WinDLL('kernel32', use_last_error=True)
        kernel.OpenProcess.argtypes = [w.DWORD, w.BOOL, w.DWORD]
        kernel.OpenProcess.restype = w.HANDLE
        kernel.CloseHandle.argtypes = [w.HANDLE]
        kernel.GetProcessTimes.argtypes = [w.HANDLE] + [c.POINTER(w.FILETIME)] * 4
        handle = kernel.OpenProcess(0x1000, False, pid)
        if not handle:
            return None
        try:
            times = [w.FILETIME() for _ in range(4)]
            if not kernel.GetProcessTimes(handle, *(c.byref(t) for t in times)):
                return None
            return ((times[0].dwHighDateTime << 32) | times[0].dwLowDateTime) / 10000000 - 11644473600
        finally:
            kernel.CloseHandle(handle)
    try:
        ticks = int(pathlib.Path('/proc/%s/stat' % pid).read_text().rsplit(')', 1)[1].split()[19])
        boot = next(line.split()[1] for line in pathlib.Path('/proc/stat').read_text().splitlines() if line.startswith('btime '))
        return int(boot) + ticks / os.sysconf('SC_CLK_TCK')
    except (OSError, ValueError, IndexError, StopIteration):
        return None


class GpuLock:
    """`detinator` = cine ține lacătul: E3 (implicit) sau coada de citire (`ocr_coada`, coada.py). Fiecare preia
    DOAR lacătul vechi al propriului deținător (proces mort / repornire); lacătul altuia nu se atinge niciodată."""
    def __init__(self, path, *, alive=pid_alive, boot=boot_time, clock=time.time, start=process_start,
                 detinator='e3_serviciu'):
        self.path, self.alive, self.boot, self.clock = pathlib.Path(path), alive, boot, clock
        self.start, self.detinator = start, detinator
        self.token = uuid.uuid4().hex

    def claim(self):
        with mutex(str(self.path) + '.coord'):
            if self.path.exists():
                try:
                    old = json.loads(self.path.read_text(encoding='utf-8'))
                except ValueError:
                    # Sub .coord nu există un writer E3 viu; JSON-ul rupt este un crash vechi.
                    old = None
                except OSError:
                    return False
                if isinstance(old, dict):
                    if old.get('detinator') != self.detinator or old.get('gazda') != socket.gethostname():
                        return False
                    pid = old.get('pid')
                    actual_start = self.start(pid)
                    recorded_start = old.get('proces_pornit_la')
                    since = old.get('pornit_la')
                    stale = (not self.alive(pid) or not isinstance(since, (int, float)) or not math.isfinite(since)
                             or since < self.boot()
                             or (actual_start is not None and
                                 (actual_start != recorded_start if recorded_start is not None else actual_start > since)))
                    if not stale:
                        return old.get('token') == self.token
                self.path.unlink()
            # save = temp + flush/fsync + os.replace; fără fereastră cu lock JSON parțial.
            pending = self.path.with_name(self.path.name + '.pending')
            save(pending, {'detinator': self.detinator, 'pid': os.getpid(), 'pornit_la': self.clock(),
                           'proces_pornit_la': self.start(os.getpid()),
                           'gazda': socket.gethostname(), 'token': self.token})
            try:
                if os.name == 'nt':
                    os.rename(pending, self.path)  # Windows: atomic, refuză destinația existentă.
                else:
                    os.link(pending, self.path)  # POSIX rename ar suprascrie lacătul laboratorului.
            except FileExistsError:
                return False
            finally:
                pending.unlink(missing_ok=True)
            return True

    def release(self):
        with mutex(str(self.path) + '.coord'):
            try:
                old = json.loads(self.path.read_text(encoding='utf-8'))
                if old.get('token') == self.token and old.get('detinator') == self.detinator:
                    self.path.unlink()
            except FileNotFoundError:
                pass


def radacini_servite(protocol):
    """{cititor: [rădăcini vLLM recunoscute]}: pentru LightOn TOATE variantele declarate (read.rezolva_protocol), ca după o comutare
    LightOn-2 <-> LightOn-3 procesul rămas din varianta veche să fie văzut (și oprit cu dovadă), nu lăsat să țină placa și portul."""
    rad = protocol.get('radacini_servite')
    return {k: list(rad[k]) if rad and k in rad else [v['served_root']] for k, v in protocol['readers'].items()}


class WslModels:
    """Config locală verificată de operator: interpretoare WSL și fracții VRAM măsurate.

    Nu reutilizăm cele două valori 0.85 din protocol: împreună ar depăși GPU-ul.
    """
    def __init__(self, config, protocol):
        self.config, self.protocol = config, protocol
        self.verified = {}
        models = config['modele']
        if set(models) != {'lighton', 'mineru'} or sum(v['gpu_memory_utilization'] for v in models.values()) > .85:
            raise E3Error('config_memorie')
        if any(not .05 <= v['gpu_memory_utilization'] <= .8 for v in models.values()):
            raise E3Error('config_memorie')
        # Varianta LightOn (comutatorul din protocol.json): config-ul dat cu --config trebuie sa spuna ACEEASI varianta ca protocolul
        # rezolvat (citit din comutator.config); alt fisier / alta valoare = refuz la pornire, nu doua procese cu modele diferite.
        com = protocol.get('comutator')
        if com is not None and config.get(com['cheie'], com['implicit']) != protocol.get('cititor_lighton'):
            raise E3Error('config_cititor')
        self.baseline = config['vram_baza_mb']

    def wsl(self, args, timeout=15):
        command = ['wsl.exe']
        if self.config.get('distributie'):
            command += ['--distribution', self.config['distributie']]
        result = subprocess.run(command + ['--exec'] + args, capture_output=True, timeout=timeout,
                                creationflags=getattr(subprocess, 'CREATE_NO_WINDOW', 0))
        if result.returncode:
            raise E3Error('vllm_control')
        return result.stdout.decode('utf-8').strip()

    def py(self, code, *args):
        return self.wsl([self.config['python_control'], '-c', code, *map(str, args)])

    def processes(self):
        code = "import pathlib,json,sys; roots=json.loads(sys.argv[1]); out={k:[] for k in roots}\nfor p in pathlib.Path('/proc').iterdir():\n if not p.name.isdigit(): continue\n try: a=(p/'cmdline').read_bytes().decode().split('\\0')\n except (OSError,UnicodeError): continue\n if 'serve' not in a or not any(pathlib.Path(x).name=='vllm' for x in a[:2]): continue\n for k,r in roots.items():\n  if any(x in a for x in r): out[k].append(int(p.name))\nprint(json.dumps(out))"
        return json.loads(self.py(code, json.dumps(radacini_servite(self.protocol))))

    def healthy(self, name):
        from .read import verify_server, endpoint_parts
        cfg = self.protocol['readers'][name]
        host, port = endpoint_parts(cfg['endpoint'])
        c = http.client.HTTPConnection(host, port, timeout=2)
        try:
            c.request('GET', '/health')
            response = c.getresponse()
            response.read()
            return response.status == 200 and verify_server(cfg)
        except Exception:
            return False
        finally:
            c.close()

    def verify(self, name):
        from .read import verify_weights
        cfg = self.protocol['readers'][name]
        p = pathlib.Path(cfg['weights'])
        signature = (p.stat().st_mtime_ns, p.stat().st_size)
        if self.verified.get(name) != signature:
            verify_weights(cfg)
            self.verified[name] = signature

    def start(self, name):
        cfg, local = self.protocol['readers'][name], self.config['modele'][name]
        from .read import endpoint_parts
        _, port = endpoint_parts(cfg['endpoint'])
        args = [str(pathlib.PurePosixPath(local['python']).parent / 'vllm'), 'serve', cfg['served_root'],
                '--host', '127.0.0.1', '--port', str(port), '--tensor-parallel-size', '1',
                '--gpu-memory-utilization', str(local['gpu_memory_utilization']), '--max-model-len',
                '16384' if name == 'lighton' else '8192', '--max-num-seqs', '1', '--served-model-name', cfg['served_model_name']]
        code = "import subprocess,json,sys; p=subprocess.Popen(json.loads(sys.argv[1]),stdin=subprocess.DEVNULL,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL,start_new_session=True); print(p.pid)"
        return int(self.py(code, json.dumps(args)))

    def stop(self, name, pids):
        # Revalidează PID-urile înainte de signal; nu opri alt proces după reutilizarea unui PID.
        current = self.processes()[name]
        targets = [p for p in pids if p in current]
        code = "import os,signal,json,sys\nfor pid in json.loads(sys.argv[1]):\n try:\n  if os.getpgid(pid)==pid: os.killpg(pid,signal.SIGKILL)\n  else: os.kill(pid,signal.SIGKILL)\n except ProcessLookupError: pass"
        self.py(code, json.dumps(targets))

    def memory_mb(self):
        # wsl --exec nu trece prin shell: nvidia-smi nu e in PATH, calea WSL e fixa (config: nvidia_smi)
        raw = self.wsl([self.config.get('nvidia_smi', '/usr/lib/wsl/lib/nvidia-smi'), '--query-gpu=memory.used', '--format=csv,noheader,nounits'])
        return max(float(v) for v in raw.splitlines())


class Coordinator:
    def __init__(self, lock, models, state_path, *, clock=time.time):
        self.lock, self.models, self.path, self.clock = lock, models, pathlib.Path(state_path), clock
        self.last_lab = float('-inf')
        self.restart_requested = False

    def invalidate(self):
        self.restart_requested = True

    def reconcile(self, night):
        if self.clock() - self.last_lab < 300:
            return 'ocupat'
        if not self.lock.claim():
            self.last_lab = self.clock()
            return 'ocupat'
        running = self.models.processes()
        if night:
            for name, pids in running.items():
                if pids:
                    self.models.stop(name, pids)
            if any(self.models.processes().values()) or self.models.memory_mb() >= self.models.baseline + 1024:
                return 'eroare'  # păstrează lock-ul până se dovedește oprirea
            save(self.path, {})
            self.lock.release()
            return 'noapte'
        restart = self.restart_requested
        self.restart_requested = False
        try:
            old = json.loads(self.path.read_text(encoding='utf-8'))
        except (OSError, ValueError):
            old = {}
        state, ready = {}, True
        for name, cfg in self.models.protocol['readers'].items():
            self.models.verify(name)
            prior = old.get(name, {})
            pids = running[name]
            adopt = (not restart and len(pids) == 1 and prior.get('pid') == pids[0] and
                     prior.get('sha') == cfg['weights_sha256'] and self.models.healthy(name))
            # Un model pornit de această instanță poate fi încă în încălzire.
            warming = (not restart and len(pids) == 1 and prior.get('pid') == pids[0] and prior.get('sha') == cfg['weights_sha256']
                       and prior.get('starter') == self.lock.token and self.clock() - prior.get('pornit_la', 0) < 240)
            if adopt or warming:
                state[name] = prior
                ready &= adopt
            else:
                if pids:
                    self.models.stop(name, pids)
                state[name] = {'pid': self.models.start(name), 'pornit_la': self.clock(),
                               'sha': cfg['weights_sha256'], 'starter': self.lock.token}
                ready = False
            # Persistă fiecare pornire: o cădere între modele nu pierde identitatea primului.
            save(self.path, {**old, **state})
        save(self.path, state)
        return 'disponibil' if ready else 'pornire'

    MARCAJ_VRAM = 'vram_neconfirmat'

    def obligatie_vram(self):
        """Obligația de a dovedi eliberarea VRAM-ului, citită de pe disc (supraviețuiește reîncercărilor și unei căderi
        a serviciului): `servicii.json` lipsă sau `{}` = nicio obligație; orice alt conținut (modele pornite, marcajul
        unei descărcări neconfirmate, fișier stricat / ilizibil) = obligație. Necunoscut ≠ liber (L18)."""
        try:
            stare = json.loads(self.path.read_text(encoding='utf-8'))
        except FileNotFoundError:
            return False, {}
        except (OSError, ValueError):
            return True, {}
        return stare != {}, stare if isinstance(stare, dict) else {}

    def descarca(self, vram_inainte=None, verifica_memoria=False):
        """La cerere: oprește modelele E3 și eliberează lacătul DOAR după dovada opririi: fără procese și, când există
        obligația (procese găsite acum, modele pornite / găsite într-o încercare anterioară, inclusiv înainte de o
        cădere a serviciului), VRAM sub max(bază, nivelul de dinainte de încărcare) + 1024 MB.
        Obligația se scrie pe disc ÎNAINTE de oprire și se șterge (servicii.json = {}) DOAR odată cu eliberarea
        lacătului: o reîncercare în care procesele au dispărut deja tot citește memoria (Jakarinos #1147 r1 P1-2).
        False = lacătul rămâne, se reîncearcă; None = lacătul nu (mai) e al E3: nu se atinge nimic."""
        if not self.lock.claim():
            return None
        running = self.models.processes()
        pe_disc, stare = self.obligatie_vram()
        obligatie = verifica_memoria or any(running.values()) or pe_disc
        if obligatie and not stare.get(self.MARCAJ_VRAM):
            save(self.path, {**stare, self.MARCAJ_VRAM: True})
        for name, pids in running.items():
            if pids:
                self.models.stop(name, pids)
        if any(self.models.processes().values()):
            return False
        if obligatie:
            prag = max(self.models.baseline, vram_inainte if isinstance(vram_inainte, (int, float)) else 0) + 1024
            if self.models.memory_mb() >= prag:
                return False
        save(self.path, {})
        self.lock.release()
        return True


def cod_exceptie(exc):
    """Cauza locală pentru jurnal (nu pleacă la edge): codul E3Error, altfel numele tipului."""
    if isinstance(exc, E3Error):
        return str(exc.cod)[:40]
    return type(exc).__name__[:40]


class Pauza:
    """Backoff: treapta = min(baza * 2^k, plafon) s, plus jitter de cel mult 10%, tot sub plafon.
    Se resetează la primul succes. Fără oprire definitivă: serviciul revine singur după cădere."""
    def __init__(self, plafon=300, rnd=random.random, baza=1):
        self.plafon, self.rnd, self.baza, self.k, self.esecuri = plafon, rnd, baza, 0, 0

    def esec(self):
        treapta = min(self.baza * 2 ** self.k, self.plafon)
        if treapta < self.plafon:
            self.k += 1
        self.esecuri += 1
        return treapta, min(self.plafon, treapta * (1 + 0.1 * self.rnd()))

    def reset(self):
        self.k = self.esecuri = 0


class Bilet:
    """O lucrare E3: cerută (`cere`) -> admisă la citire (`asteapta` = True, cel mult o dată) -> încheiată (`gata`,
    cel mult o dată). Biletul ține socoteala lucrărilor ADMISE: modelele nu se descarcă sub o citire în curs."""
    __slots__ = ('admis', 'inchis')

    def __init__(self):
        self.admis = self.inchis = False


class GpuLaCerere:
    """E3 la cerere (decizia Răzvan 19.11.2026): fără modele încărcate și fără lacăt cât coada e goală.

    Faze: rece (fără lacăt, fără modele) -> incalzire (lacăt luat, modele pornite) -> cald (gata de citit)
    -> descarcare (indisponibilă citirii) -> rece; noapte; eroare (fereastră de pauză min(60 * 2^k, 3600) s).
    `pas()` îl cheamă DOAR firul de întreținere (singurul care atinge Coordinator-ul / WSL-ul); firul de preluare
    cere GPU-ul cu `cere()` (primește un Bilet), așteaptă admiterea cu `asteapta(bilet, ...)` și anunță finalul cu
    `gata(bilet)`.
    Atomicitate (Jakarinos #1147 r1 P1-1): admiterea la citire (`asteapta`) și decizia de descărcare (inactivitate,
    invalidare, noapte, oprire) se iau sub ACELAȘI `cv`, iar decizia trece faza în `descarcare` în același pas, înainte
    de orice oprire. Deci fie lucrarea e admisă întâi (și modelele rămân până la `gata`), fie descărcarea e decisă
    întâi (și lucrarea așteaptă reîncărcarea). Oprirea propriu-zisă pornește DOAR cu zero lucrări admise.
    Prioritatea: cât o lucrare așteaptă și lacătul e al altcuiva, E3 scrie gpu.cerere (gpu_cedare.py); celălalt proces
    cedează după pagina curentă. Lacătul altuia nu se atinge niciodată."""
    INCALZIRE_POLL_S = 2   # cât de des se verifică modelele în încălzire (WSL + /health)
    VRAM_POLL_S = 5        # memoria ținută fără lacăt: reverificare la 5 s, nu la fiecare secundă
    OCUPAT_S = 300         # după o așteptare ratată pe lacătul altcuiva: 5 min „ocupat” (UI merge direct pe Sonnet)

    def __init__(self, coordinator, cerere, *, inactiv_s=600, pornire_max_s=300, clock=time.monotonic,
                 jurnal=None, pauza=None):
        self.c, self.cerere, self.inactiv_s, self.pornire_max_s = coordinator, cerere, inactiv_s, pornire_max_s
        self.clock, self.jurnal = clock, jurnal or (lambda *a: None)
        self.pauza = pauza or Pauza(plafon=3600, baza=60)
        self.cv = threading.Condition()
        self.faza, self.cerut, self.citesc, self.ultima = 'rece', 0, 0, float('-inf')
        self.motiv = None  # motivul descărcării decise (inactiv / invalidat / noapte / oprire_serviciu)
        self.eroare_pana = self.ocupat_pana = self.reverifica_la = float('-inf')
        self.tine_lacatul, self.prima = False, True
        self.pornit_la = self.ultima_verificare = self.vram_inainte = None
        self.cerere_scrisa, self._ultim_esec = False, None

    # --- firul de preluare -------------------------------------------------------------------------------------
    def cere(self):
        bilet = Bilet()
        with self.cv:
            self.cerut += 1
            self.cv.notify_all()
        return bilet

    def asteapta(self, bilet, timeout, stop_event=None):
        """True = lucrarea e ADMISĂ la citire: modelele sunt calde și nu se descarcă până la `gata(bilet)`.
        Verificarea fazei și admiterea se fac sub `cv`, deci nu se pot intercala cu decizia de descărcare din `pas`.
        Renunțarea fără să fi primit lacătul (celălalt proces n-a cedat) deschide fereastra OCUPAT_S."""
        end = self.clock() + max(0.0, timeout)
        with self.cv:
            if bilet.inchis:
                return False
            while self.faza != 'cald':
                rest = end - self.clock()
                if self.faza == 'eroare' or rest <= 0 or (stop_event is not None and stop_event.is_set()):
                    if self.faza == 'rece' and not self.tine_lacatul and rest <= 0:
                        self.ocupat_pana = self.clock() + self.OCUPAT_S
                    return False
                self.cv.wait(min(rest, 0.5))
            if not bilet.admis:
                bilet.admis = True
                self.citesc += 1
            return True

    def gata(self, bilet):
        with self.cv:
            if bilet.inchis:
                return
            bilet.inchis = True
            self.cerut = max(0, self.cerut - 1)
            if bilet.admis:
                self.citesc = max(0, self.citesc - 1)
            self.ultima = self.clock()
            self.cv.notify_all()

    def invalidate(self):
        """Gardă / model / intern / termen în citire: modelele se descarcă; „repornirea” = încărcarea la lucrarea
        următoare. Trecerea în `descarcare` se face aici, sub `cv`: din clipa asta nicio lucrare nu mai e admisă pe
        modelele invalidate (înainte, una sosită până la pasul următor de întreținere era admisă). În alte faze
        (încălzire = modele noi, rece / noapte / eroare / descărcare) nu e nimic de invalidat."""
        with self.cv:
            if self.faza == 'cald':
                self.faza, self.motiv = 'descarcare', 'invalidat'
                self.cv.notify_all()

    # --- starea pentru edge ------------------------------------------------------------------------------------
    def stare(self, night):
        with self.cv:
            if self.faza == 'eroare':
                return 'eroare'
            if night:
                return 'noapte'
            if self.clock() < self.ocupat_pana:
                return 'ocupat'
            return 'disponibil'  # rece / incalzire / cald: admiterea unei lucrări trezește modelele

    def modele_gata(self):
        with self.cv:
            return self.faza == 'cald'

    # --- firul de întreținere ----------------------------------------------------------------------------------
    def _seteaza(self, faza):
        with self.cv:
            self.faza = faza
            self.cv.notify_all()

    def esec(self, cod):
        """Pauză crescătoare cu plafon: o defecțiune permanentă = cel mult ~24 de încercări pe zi, nu una pe minut.
        În jurnal: câte o linie pe treaptă (aceeași treaptă + aceeași cauză nu se repetă)."""
        treapta, asteptare = self.pauza.esec()
        with self.cv:
            self.eroare_pana = self.clock() + asteptare
            repetat = getattr(self, '_ultim_esec', None) == (treapta, cod)
            self._ultim_esec = (treapta, cod)
        self._seteaza('eroare')
        if not repetat:
            self.jurnal(None, 'gpu_pauza', cod, treapta)

    def _descarca(self, motiv):
        # Obligația de a verifica memoria o ține Coordinator-ul pe disc (reîncercări + cădere); vram_inainte doar
        # ridică pragul la nivelul de dinainte de încărcare. Apelantul garantează zero lucrări admise.
        ok = self.c.descarca(self.vram_inainte, verifica_memoria=self.vram_inainte is not None)
        if ok is None:
            # Lacătul nu mai e al E3 (șters de mână / preluat): nu oprim nimic sub lacătul altcuiva.
            self.tine_lacatul, self.vram_inainte = False, None
            self.jurnal(None, 'lacat_pierdut', motiv, None)
            return True
        if ok:
            self.tine_lacatul, self.vram_inainte = False, None
            self.jurnal(None, 'descarcat', motiv, None)
        return ok

    def _retrage_cererea(self):
        if self.cerere_scrisa:
            self.cerere.retrage()
            self.cerere_scrisa = False

    def _cere_prioritate(self):
        self.cerere.cere()
        self.cerere_scrisa = True

    def pas(self, night):
        now = self.clock()
        with self.cv:
            faza, citesc = self.faza, self.citesc
        if faza == 'eroare':
            # Faza `eroare` nu admite citiri; o lucrare admisă înainte își termină citirea, apoi se descarcă.
            if now < self.eroare_pana or citesc:
                return
            if self.tine_lacatul and not self._descarca('dupa_eroare'):
                self.esec('descarcare_neconfirmata')
                return
            self._seteaza('rece')
        if self.prima:
            # Pornirea serviciului: modele E3 rămase după o cădere / lacăt E3 vechi -> oprite, lacăt eliberat.
            # Lacătul altui deținător nu se atinge (claim refuză).
            self.prima = False
            if self.c.lock.claim():
                self.tine_lacatul = True
                if not self._descarca('pornire_serviciu'):
                    self.esec('descarcare_neconfirmata')
                    return
        if night:
            self._retrage_cererea()
            with self.cv:
                if self.faza not in ('noapte', 'descarcare'):
                    self.faza, self.motiv = 'descarcare', 'noapte'  # fără admiteri noi din clipa asta
                    self.cv.notify_all()
                faza, citesc, motiv = self.faza, self.citesc, self.motiv
            if faza == 'noapte' or citesc:
                return  # lucrarea deja admisă își termină citirea (are termen), apoi descărcarea
            if self.tine_lacatul and not self._descarca(motiv):
                self.esec('descarcare_neconfirmata')
                return
            self._seteaza('noapte')
            return
        with self.cv:
            if self.faza == 'noapte':
                self.faza = 'rece'
            # Decizia de descărcare la inactivitate și trecerea în `descarcare` = UN pas sub `cv`, atomic cu admiterea
            # din `asteapta` (Jakarinos #1147 r1 P1-1: înainte faza rămânea `cald` cât dura oprirea).
            if self.faza == 'cald' and self.citesc == 0 and self.cerut == 0 and now - self.ultima >= self.inactiv_s:
                self.faza, self.motiv = 'descarcare', 'inactiv'
                self.cv.notify_all()
            faza, cerut, citesc, motiv = self.faza, self.cerut, self.citesc, self.motiv
        if faza == 'cald':
            return
        if faza == 'descarcare':
            if citesc:
                return  # o lucrare admisă înainte de decizie citește încă: oprirea așteaptă `gata`
            if self._descarca(motiv):
                self._seteaza('rece')
            else:
                self.esec('descarcare_neconfirmata')
            return
        if faza == 'rece':
            if cerut == 0:
                self._retrage_cererea()
                return
            if now < self.reverifica_la:
                self._cere_prioritate()
                return
            if not self.c.lock.claim():
                self._cere_prioritate()  # celălalt proces cedează după pagina curentă
                return
            self.tine_lacatul = True
            running = self.c.models.processes()
            vram = self.c.models.memory_mb()
            if not any(running.values()) and vram >= self.c.models.baseline + 1024:
                # Memoria plăcii e ținută de cineva fără lacăt: nu pornim vLLM peste el (OOM). Lucrarea renunță la termen.
                self.c.lock.release()
                self.tine_lacatul = False
                self.reverifica_la = now + self.VRAM_POLL_S
                self._cere_prioritate()
                return
            self._retrage_cererea()
            self.vram_inainte, self.pornit_la, self.ultima_verificare = vram, now, None
            self._seteaza('incalzire')
            faza = 'incalzire'
        if faza == 'incalzire':
            if self.ultima_verificare is not None and now - self.ultima_verificare < self.INCALZIRE_POLL_S:
                return
            self.ultima_verificare = now
            try:
                state = self.c.reconcile(False)
            except Exception as exc:
                # Pornirea a picat (WSL, vLLM): lacătul se eliberează acum, dacă oprirea se dovedește, nu după pauză.
                self._esec_pornire(cod_exceptie(exc))
                return
            if state == 'disponibil':
                with self.cv:
                    self.ultima = now
                self.pauza.reset()
                self._ultim_esec = None
                self._seteaza('cald')
                self.jurnal(None, 'incarcat', None, round(now - self.pornit_la, 1))
            elif state != 'pornire' or now - self.pornit_la >= self.pornire_max_s:
                # Modelele nu devin gata în plafon (sau lacătul a dispărut): descărcare + pauză, nu reporniri la nesfârșit.
                self._esec_pornire('pornire_esuata' if state == 'pornire' else 'pornire_' + str(state))

    def _esec_pornire(self, cod):
        try:
            ok = self._descarca('pornire_esuata')
        except Exception:
            ok = False
        self.esec(cod if ok else 'descarcare_neconfirmata')

    def opreste_tot(self):
        """La oprirea serviciului (firele de preluare și întreținere s-au oprit): cererea retrasă, nicio admitere nouă,
        modelele descărcate. True = oprire dovedită."""
        self._retrage_cererea()
        with self.cv:
            self.faza, self.motiv = 'descarcare', 'oprire_serviciu'
            self.cv.notify_all()
        if self.tine_lacatul and not self._descarca('oprire_serviciu'):
            self._seteaza('eroare')
            return False
        self._seteaza('noapte')
        return True
