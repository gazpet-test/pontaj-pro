# Lansatorul workerului „coada OCR local” pe serverul AI — rulat de Task Scheduler prin scripts/server/task_nou.sh (la 10 minute):
#   "C:\Program Files\Python313\pythonw.exe" -I -B C:\ProgramData\Gazpet\ocr-coada\lansator.py
# Copia de pe server trebuie să fie identică byte cu byte cu acest fișier din origin/main (task_nou.sh refuză altfel).
#
# De ce există (decizia owner-ului 09.12.2026, PR #1353): arbitrajul Claude din coadă citește cheia API DOAR din variabila de mediu
# ANTHROPIC_API_KEY. Lansatorul o pune DOAR în mediul procesului `coada lucreaza` (nu în mediul utilizatorului, nu în argumente, nu pe disc,
# nu în jurnal). Cheia stă în C:\Users\Gazpet-Ai\.secrete\ocr_anthropic_api_key.txt (ACL: contul serverului, SYSTEM, Administrators),
# dintr-un spațiu de lucru Anthropic separat („OCR arbitraj”, plafon lunar propriu).
#
# La fiecare pornire, în ordine (orice refuz = ieșire fără să pornească nimic):
#   1. RADACINA\OPRIT există -> iese (oprire de urgență); pus CÂT RULEAZĂ workerul: lansatorul îi cere oprirea curată a cozii
#      (fișierul ROOT\opreste, ca `coada opreste`: după banda curentă, modelul oprit, lacătul eliberat) și, dacă workerul nu iese în
#      OPRIRE_FORTATA_S, oprește tot jobul (TerminateJobObject);
#   0. Job Object cu „kill on job close” în care lansatorul SE PUNE PE SINE înainte de orice proces copil: dacă lansatorul moare (oprit de
#      Task Scheduler, căzut), Windows oprește tot arborele (workerul nu rămâne orfan cu cheia și lacătul de instanță);
#   2. codul: depozitul de lucru COD (gazpet-erp-ocrlab) are HEAD conținut în refs/remotes/origin/main și nicio modificare locală sub
#      scripts/ocr_local/ (git status --porcelain gol pe acea cale) -> altfel refuz (prinde DERIVA: cod editat / alt commit);
#   3. o singură instanță: coada își ia singură lacătul de instanță (ocr_coada.instanta.lock); Task Scheduler cu „IgnoreNew” nu pornește
#      a doua copie cât lansatorul așteaptă după worker;
#   4. cheia: dacă fișierul lipsește / are alt format -> workerul pornește FĂRĂ cheie (arbitrajul se sare: `fara_cheie`, ca până acum);
#   5. comutatorul arbitrajului = RADACINA\arbitraj.json ({"activ": true, ...}); lipsa lui = arbitraj OPRIT (citit de coadă la fiecare cerere);
#   6. pornește `python -B -m ocr_local coada lucreaza --root ROOT --config CONFIG --arbitraj RADACINA\arbitraj.json` cu Python-ul
#      mediului env_mineru, cwd = COD\scripts, mediul = al procesului curent fără ANTHROPIC_* / PYTHON*, plus ANTHROPIC_API_KEY;
#      așteaptă workerul și iese cu codul lui (Task Scheduler îl repornește la următorul interval).
# Jurnal: RADACINA\jurnal\lansator_AAAALL.log — doar ora, evenimentul și codul; niciodată cheia sau conținut din documente.
#   python -I -B lansator.py --proba   verifică tot (OPRIT, cod, cheie, comutator) și NU pornește workerul.
# Coduri de ieșire: 0 = OPRIT / proba OK / workerul a ieșit cu 0; 2 = refuz (cod, Python lipsă, job); altfel codul workerului.
import ctypes, datetime, json, os, pathlib, re, subprocess, sys, time
from ctypes import wintypes

RADACINA = pathlib.Path(r'C:\ProgramData\Gazpet\ocr-coada')
COD = pathlib.Path(r'C:\Users\Gazpet-Ai\gazpet-erp-ocrlab')
PY_MINERU = pathlib.Path(r'C:\Users\Gazpet-Ai\Documents\Codex\2026-10-10\git\work\env_mineru\Scripts\python.exe')
ROOT = r'C:/Users/Public/paw-data/ocr_coada'
CONFIG = r'C:/Users/Gazpet-Ai/e3_ocr/config.json'
CHEIE = pathlib.Path(os.environ.get('USERPROFILE', r'C:\Users\Gazpet-Ai')) / '.secrete' / 'ocr_anthropic_api_key.txt'
TIPAR_CHEIE = r'sk-ant-[A-Za-z0-9_\-]{20,300}'
GIT = r'C:\Program Files\Git\cmd\git.exe'
OPRIRE_FORTATA_S = 15 * 60       # după cererea de oprire curată, cât așteptăm workerul înainte de TerminateJobObject
REFUZ = 2


# ── Job Object (același model ca grafic_worker_lansator.py) ──
class _IO(ctypes.Structure):
    _fields_ = [(n, ctypes.c_ulonglong) for n in ('ReadOperationCount', 'WriteOperationCount', 'OtherOperationCount',
                                                  'ReadTransferCount', 'WriteTransferCount', 'OtherTransferCount')]


class _BASIC(ctypes.Structure):
    _fields_ = [('PerProcessUserTimeLimit', ctypes.c_longlong), ('PerJobUserTimeLimit', ctypes.c_longlong),
                ('LimitFlags', wintypes.DWORD), ('MinimumWorkingSetSize', ctypes.c_size_t), ('MaximumWorkingSetSize', ctypes.c_size_t),
                ('ActiveProcessLimit', wintypes.DWORD), ('Affinity', ctypes.c_size_t), ('PriorityClass', wintypes.DWORD),
                ('SchedulingClass', wintypes.DWORD)]


class _EXT(ctypes.Structure):
    _fields_ = [('BasicLimitInformation', _BASIC), ('IoInfo', _IO), ('ProcessMemoryLimit', ctypes.c_size_t),
                ('JobMemoryLimit', ctypes.c_size_t), ('PeakProcessMemoryUsed', ctypes.c_size_t), ('PeakJobMemoryUsed', ctypes.c_size_t)]


def intra_in_job():
    """Job nou cu KILL_ON_JOB_CLOSE (fără BREAKAWAY), lansatorul intră în el înaintea oricărui copil. Handle-ul rămâne deschis cât trăiește
    lansatorul; la moartea lui Windows închide handle-ul și oprește tot jobul."""
    k32 = ctypes.WinDLL('kernel32', use_last_error=True)
    k32.CreateJobObjectW.restype = wintypes.HANDLE
    k32.CreateJobObjectW.argtypes = [ctypes.c_void_p, wintypes.LPCWSTR]
    k32.SetInformationJobObject.restype = wintypes.BOOL
    k32.SetInformationJobObject.argtypes = [wintypes.HANDLE, ctypes.c_int, ctypes.c_void_p, wintypes.DWORD]
    k32.AssignProcessToJobObject.restype = wintypes.BOOL
    k32.AssignProcessToJobObject.argtypes = [wintypes.HANDLE, wintypes.HANDLE]
    k32.TerminateJobObject.restype = wintypes.BOOL
    k32.TerminateJobObject.argtypes = [wintypes.HANDLE, wintypes.UINT]
    k32.GetCurrentProcess.restype = wintypes.HANDLE
    h = k32.CreateJobObjectW(None, None)
    if not h: raise OSError('CreateJobObject %d' % ctypes.get_last_error())
    info = _EXT(); info.BasicLimitInformation.LimitFlags = 0x2000  # JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE
    if not k32.SetInformationJobObject(h, 9, ctypes.byref(info), ctypes.sizeof(info)): raise OSError('SetInformationJobObject %d' % ctypes.get_last_error())
    if not k32.AssignProcessToJobObject(h, k32.GetCurrentProcess()): raise OSError('AssignProcessToJobObject %d' % ctypes.get_last_error())
    return k32, h


def jurnal(ev, **x):
    try:
        d = RADACINA / 'jurnal'; d.mkdir(exist_ok=True)
        acum = datetime.datetime.now(datetime.timezone.utc)
        linie = json.dumps({'la': acum.isoformat(timespec='seconds'), 'ev': ev, **x}, ensure_ascii=True)
        with open(d / f'lansator_{acum:%Y%m}.log', 'a', encoding='utf-8') as f: f.write(linie + '\n')
    except OSError:
        pass


def git(*a):
    r = subprocess.run([GIT, '-c', 'core.fsmonitor=false', '-C', str(COD), *a], capture_output=True, text=True, timeout=60,
                       stdin=subprocess.DEVNULL, env=mediu(None))
    return r.returncode, r.stdout.strip()


def verifica_cod():
    rc, head = git('rev-parse', 'HEAD')
    if rc != 0 or not re.fullmatch(r'[0-9a-f]{40}', head): return 'git_head'
    rc, _ = git('merge-base', '--is-ancestor', head, 'refs/remotes/origin/main')
    if rc != 0: return 'head_in_afara_main'
    rc, st = git('status', '--porcelain', '--', 'scripts/ocr_local')
    if rc != 0: return 'git_status'
    if st: return 'modificari_locale'
    return None


def citeste_cheie():
    try:
        v = CHEIE.read_bytes().decode('utf-8').strip()
    except (OSError, ValueError):   # lipsă / ilizibil / UTF-8 invalid = fără cheie (arbitrajul se sare), niciodată căderea workerului
        return None
    return v if re.fullmatch(TIPAR_CHEIE, v) else None


def mediu(cheie):
    m = {k: v for k, v in os.environ.items() if not k.upper().startswith(('ANTHROPIC', 'PYTHON'))}
    if cheie: m['ANTHROPIC_API_KEY'] = cheie
    return m


def main(argv):
    proba = '--proba' in argv
    if (RADACINA / 'OPRIT').exists():
        print('OPRIT: nu pornesc nimic'); return 0
    try:
        k32, job = (None, None) if proba else intra_in_job()
    except OSError as e:
        jurnal('refuz', motiv='job'); print('REFUZ: job', e); return REFUZ
    e = verifica_cod()
    if e:
        jurnal('refuz', motiv=e); print('REFUZ:', e); return REFUZ
    if not PY_MINERU.is_file():
        jurnal('refuz', motiv='python_mineru_lipsa'); print('REFUZ: python_mineru_lipsa'); return REFUZ
    cheie = citeste_cheie()
    comutator = RADACINA / 'arbitraj.json'
    activ = False
    try: activ = json.loads(comutator.read_bytes().decode('utf-8')).get('activ') is True
    except (OSError, ValueError, AttributeError): pass
    stare = {'cheie': bool(cheie), 'arbitraj_activ': activ}
    if proba:
        print('OK:', json.dumps(stare)); return 0
    jurnal('pornire', **stare)
    cmd = [str(PY_MINERU), '-B', '-m', 'ocr_local', 'coada', 'lucreaza', '--root', ROOT, '--config', CONFIG, '--arbitraj', str(comutator)]
    p = subprocess.Popen(cmd, cwd=str(COD / 'scripts'), env=mediu(cheie), stdin=subprocess.DEVNULL)
    del cheie
    oprire_la = None
    while True:
        try:
            rc = p.wait(timeout=5); break
        except subprocess.TimeoutExpired:
            pass
        if oprire_la is None and (RADACINA / 'OPRIT').exists():
            oprire_la = time.monotonic(); jurnal('oprire_ceruta')
        if oprire_la is not None:
            # oprirea curată a cozii (ca `coada opreste`), REÎNCERCATĂ la fiecare verificare (Jak #1354 r2): workerul aflat încă la pornire
            # șterge fișierul `opreste`, iar o scriere eșuată nu trebuie să piardă semnalul; termenul forțat rămâne cel de la prima cerere
            try: pathlib.Path(ROOT, 'opreste').touch()
            except OSError: jurnal('oprire_semnal_esuat')
        if oprire_la is not None and time.monotonic() - oprire_la > OPRIRE_FORTATA_S:
            jurnal('oprire_fortata'); k32.TerminateJobObject(job, 1)
            rc = p.wait(); break
    jurnal('iesire', cod=rc)
    return rc


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
