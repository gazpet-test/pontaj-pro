# Lansatorul pasului „erp-local” (OCR local implicit pentru scanatele din Ofertare, migrarea 20270310a, PR #1486) pe serverul AI —
# rulat de Task Scheduler prin scripts/server/task_nou.sh (la 10 minute):
#   "C:\Program Files\Python313\pythonw.exe" -I -B C:\ProgramData\Gazpet\ocr-erp\lansator.py
# Copia de pe server trebuie să fie identică byte cu byte cu acest fișier din origin/main (task_nou.sh refuză altfel).
# Același model ca scripts/server/ocr_coada_lansator.py (coada OCR); diferențele sunt scrise mai jos.
#
# De ce există: verificarea Claude a diferențelor (arbitrajul) din `erp-local` citește cheia API DOAR din variabila de mediu
# ANTHROPIC_API_KEY. Lansatorul o pune DOAR în mediul procesului `erp-local --bucla` (nu în mediul utilizatorului, nu în argumente,
# nu pe disc, nu în jurnal). Cheia = aceeași ca a cozii: C:\Users\Gazpet-Ai\.secrete\ocr_anthropic_api_key.txt (spațiul de lucru
# Anthropic „OCR arbitraj”). Banii NU sunt controlați aici: fiecare apel plătit e rezervat întâi în BD, pe plafonul licitației aprobat de
# om (fn_ofertare_ocrl_porneste) și pe plafonul lunar `ofertare-ocr-local`; refuzul de buget = oprire curată (docs/ofertare/OCR_LOCAL_IMPLICIT.md).
# Secretul edge-ului (OCR_LOCAL_SECRET) NU trece prin lansator: `erp-local` îl citește singur din C:\Users\Gazpet-Ai\.secrete\ocr_local_secret.txt.
#
# La fiecare pornire, în ordine (orice refuz = ieșire fără să pornească nimic):
#   1. RADACINA\OPRIT există -> iese (oprire de urgență); pus CÂT RULEAZĂ procesul: lansatorul oprește tot jobul după OPRIRE_S
#      (pasul nu are o oprire „după banda curentă”; o cerere întreruptă e reluată de o preluare nouă după expirarea termenului ei —
#      scrierile sunt CAS pe token, deci nimic nu se scrie de două ori);
#   0. Job Object cu „kill on job close” în care lansatorul SE PUNE PE SINE înainte de orice proces copil (ca la coadă);
#   2. codul: depozitul de lucru COD (gazpet-erp-ocrlab, aceeași clonă ca a cozii) are HEAD conținut în refs/remotes/origin/main și
#      nicio modificare locală sub scripts/ocr_local/ -> altfel refuz;
#   3. o singură instanță: `erp-local` își ia singur mutexul (C:\Users\Public\paw-data\ocr_erp\erp_local.lock; a doua instanță iese
#      imediat); Task Scheduler cu „IgnoreNew” nu pornește a doua copie cât lansatorul așteaptă după proces;
#   4. cheia: lipsă / alt format -> procesul pornește FĂRĂ cheie (citire locală fără verificare Claude; producătorul textului o spune);
#   5. pornește `python -B -m ocr_local erp-local --bucla` cu Python-ul mediului env_mineru, cwd = COD\scripts, mediul = al procesului
#      curent fără ANTHROPIC_* / PYTHON*, plus ANTHROPIC_API_KEY; așteaptă procesul și iese cu codul lui (Task Scheduler îl repornește).
# Jurnal: RADACINA\jurnal\lansator_AAAALL.log — doar ora, evenimentul și codul; niciodată cheia, secretul sau conținut din documente.
#   python -I -B lansator.py --proba   verifică tot (OPRIT, cod, Python, cheie, secretul edge-ului prezent) și NU pornește procesul.
# Coduri de ieșire: 0 = OPRIT / proba OK / procesul a ieșit cu 0; 2 = refuz (cod, Python lipsă, secret lipsă, job); altfel codul procesului.
import ctypes, datetime, json, os, pathlib, re, subprocess, sys, time
from ctypes import wintypes

RADACINA = pathlib.Path(r'C:\ProgramData\Gazpet\ocr-erp')
COD = pathlib.Path(r'C:\Users\Gazpet-Ai\gazpet-erp-ocrlab')
PY_MINERU = pathlib.Path(r'C:\Users\Gazpet-Ai\Documents\Codex\2026-10-10\git\work\env_mineru\Scripts\python.exe')
SECRETE = pathlib.Path(os.environ.get('USERPROFILE', r'C:\Users\Gazpet-Ai')) / '.secrete'
CHEIE = SECRETE / 'ocr_anthropic_api_key.txt'
SECRET_EDGE = SECRETE / 'ocr_local_secret.txt'
TIPAR_CHEIE = r'sk-ant-[A-Za-z0-9_\-]{20,300}'
TIPAR_SECRET = r'[0-9a-f]{64}'
GIT = r'C:\Program Files\Git\cmd\git.exe'
OPRIRE_S = 60                    # după OPRIT, cât așteptăm ieșirea singură a procesului înainte de TerminateJobObject
REFUZ = 2


# ── Job Object (același model ca ocr_coada_lansator.py / grafic_worker_lansator.py) ──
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


def citeste(cale, tipar):
    try:
        v = cale.read_bytes().decode('utf-8').strip()
    except (OSError, ValueError):   # lipsă / ilizibil / UTF-8 invalid
        return None
    return v if re.fullmatch(tipar, v) else None


def mediu(cheie):
    m = {k: v for k, v in os.environ.items() if not k.upper().startswith(('ANTHROPIC', 'PYTHON', 'OCR_LOCAL'))}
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
    try:
        e = verifica_cod()
    except (OSError, subprocess.SubprocessError, ValueError):   # git lipsă / fără drept / timeout = refuz explicit, nu excepție netratată
        e = 'git_executie'
    if e:
        jurnal('refuz', motiv=e); print('REFUZ:', e); return REFUZ
    if not PY_MINERU.is_file():
        jurnal('refuz', motiv='python_mineru_lipsa'); print('REFUZ: python_mineru_lipsa'); return REFUZ
    # fără secretul edge-ului procesul ar cădea la fiecare tură (ValueError în client.citeste_secret) — refuz explicit, jurnalizat
    if citeste(SECRET_EDGE, TIPAR_SECRET) is None:
        jurnal('refuz', motiv='secret_edge_lipsa'); print('REFUZ: secret_edge_lipsa'); return REFUZ
    cheie = citeste(CHEIE, TIPAR_CHEIE)
    stare = {'cheie': bool(cheie)}
    if proba:
        print('OK:', json.dumps(stare)); return 0
    jurnal('pornire', **stare)
    cmd = [str(PY_MINERU), '-B', '-m', 'ocr_local', 'erp-local', '--bucla']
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
        if oprire_la is not None and time.monotonic() - oprire_la > OPRIRE_S:
            jurnal('oprire_fortata'); k32.TerminateJobObject(job, 1)
            rc = p.wait(); break
    jurnal('iesire', cod=rc)
    return rc


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
