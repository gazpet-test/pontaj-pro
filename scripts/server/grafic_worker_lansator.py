# Lansatorul workerului „grafic automat” (Ofertare, etapa 2) pe serverul AI — rulat de Task Scheduler prin scripts/server/task_nou.sh:
#   "C:\Program Files\Python313\pythonw.exe" -I -B C:\ProgramData\Gazpet\grafic-automat\lansator.py      (la 2 minute)
# Copia de pe server trebuie să fie identică byte cu byte cu acest fișier din origin/main (task_nou.sh refuză altfel).
#
# La fiecare rulare: o singură preluare din coadă (node main.mjs --o-data), apoi iese. Coada goală = ieșire imediată, fără apel AI.
#   - RADACINA = dosarul lansatorului (C:\ProgramData\Gazpet\grafic-automat, ACL strict); codul = RADACINA\cod (clonă git a repo-ului,
#     fixată pe un commit din main; actualizarea = pas deliberat: fetch + checkout, NU o face lansatorul);
#   - oprire de urgență: fișierul RADACINA\OPRIT (orice conținut) → nu pornește nimic;
#   - o singură instanță: lacăt pe fișier ținut de lansator + workerul într-un Job Object Windows cu „kill on job close”: dacă lansatorul
#     moare din orice motiv, Windows închide jobul și oprește workerul (nu poate rămâne un worker orfan care să se dubleze cu rularea următoare);
#   - codul se verifică înainte de fiecare pornire (review r1 P1): HEAD = un commit conținut în refs/remotes/origin/main; arborele complet
#     curat, INCLUSIV fișiere netracked și ignorate; niciun fișier marcat assume-unchanged / skip-worktree; git rulat cu fsmonitor și
#     hook-uri dezactivate (configul clonei nu poate porni alt program);
#   - secretele se citesc din C:\Users\Gazpet-Ai\.secrete (GRAFIC_WORKER_SECRET, cheia API dedicată) și trec DOAR în mediul procesului
#     node; nu se scriu în jurnal, în argumente sau pe disc; mediul lui node e construit de la zero (fără alte chei moștenite);
#   - limită de timp: 45 de minute, apoi TerminateJobObject (tot arborele; rezultatul se verifică); preluarea expiră în BD;
#   - ieșire 0 mereu (Task Scheduler): orice eroare se prinde la intrare; jurnalul indisponibil nu oprește supravegherea copilului;
#   - jurnal lunar: RADACINA\jurnal\grafic_AAAALL.log (ieșirea workerului, care nu conține secrete).
#   python lansator.py --proba   verifică tot (dosare, cod, secrete prezente și în format) și NU pornește workerul.
import ctypes, msvcrt, os, pathlib, re, subprocess, sys, time
from ctypes import wintypes

RADACINA = pathlib.Path(os.path.abspath(sys.argv[0])).parent
COD = RADACINA / 'cod'
WORKER = COD / 'worker' / 'grafic-automat' / 'main.mjs'
JURNAL = RADACINA / 'jurnal'
SECRETE = pathlib.Path(r'C:\Users\Gazpet-Ai\.secrete')
NODE = r'C:\Program Files\nodejs\node.exe'
GIT = r'C:\Program Files\Git\cmd\git.exe'
GIT_SIGUR = [GIT, '-c', 'core.fsmonitor=false', '-c', 'core.untrackedCache=false', '-c', 'core.hooksPath=NUL', '-C', str(COD)]
URL = 'https://dxczwkbciseqniprspcu.supabase.co'
CHEIE_PUBLICA = 'sb_publishable_s2KdYbRDiSsl3BUxBSiqqw_TWnbR7gH'  # cheia publică a proiectului (aceeași ca în aplicația web), nu un secret
LIMITA_S = 45 * 60
FARA_FEREASTRA = 0x08000000  # CREATE_NO_WINDOW


def fisier_jurnal():
    return JURNAL / time.strftime('grafic_%Y%m.log')


def jurnal(mesaj):
    # jurnalul indisponibil nu e o eroare fatală: supravegherea workerului continuă (review r1 P2)
    try:
        JURNAL.mkdir(exist_ok=True)
        with open(fisier_jurnal(), 'a', encoding='utf-8') as f:
            f.write(time.strftime('%Y-%m-%dT%H:%M:%S ') + 'lansator: ' + mesaj + '\n')
    except OSError:
        pass


def citeste(nume, tipar):
    p = SECRETE / nume
    if not p.is_file():
        raise ValueError(f'lipsește fișierul {nume}')
    v = p.read_text(encoding='utf-8').strip()
    if not re.fullmatch(tipar, v):
        raise ValueError(f'{nume} nu are formatul așteptat (valoarea nu se afișează)')
    return v


def git(*arg):
    r = subprocess.run(GIT_SIGUR + list(arg), capture_output=True, text=True, timeout=120, creationflags=FARA_FEREASTRA,
                       stdin=subprocess.DEVNULL)
    return r.returncode, r.stdout


def cod_verificat():
    rc, head = git('rev-parse', '--verify', 'HEAD^{commit}')
    if rc != 0 or not re.fullmatch(r'[0-9a-f]{40}', head.strip()):
        raise ValueError('dosarul cod nu are un commit valid')
    head = head.strip()
    rc, _ = git('merge-base', '--is-ancestor', head, 'refs/remotes/origin/main')
    if rc != 0:
        raise ValueError(f'commit-ul {head[:12]} nu e conținut în origin/main — refuz')
    rc, st = git('status', '--porcelain', '--untracked-files=all', '--ignored')
    if rc != 0:
        raise ValueError('git status a eșuat pe dosarul cod')
    if st.strip():
        raise ValueError('dosarul cod are fișiere modificate, netracked sau ignorate — refuz (se reface din main)')
    rc, ls = git('ls-files', '-v')
    if rc != 0 or any(l[:1].islower() or l[:1] == 'S' for l in ls.splitlines()):
        raise ValueError('dosarul cod are fișiere marcate assume-unchanged / skip-worktree — refuz')
    return head[:12]


def mediu(secret, cheie_api):
    baza = {k: os.environ[k] for k in ('SystemRoot', 'SystemDrive', 'WINDIR', 'TEMP', 'TMP', 'USERPROFILE') if k in os.environ}
    baza['PATH'] = os.path.dirname(NODE) + ';' + os.path.join(os.environ.get('SystemRoot', r'C:\Windows'), 'System32')
    baza.update({'GRAFIC_SUPABASE_URL': URL, 'GRAFIC_SUPABASE_ANON_KEY': CHEIE_PUBLICA, 'GRAFIC_WORKER_SECRET': secret,
                 'GRAFIC_ANTHROPIC_API_KEY': cheie_api})
    return baza


# ── Job Object: kill-on-close (moartea lansatorului oprește workerul) + oprirea întregului arbore la timeout ──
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


_k32 = ctypes.WinDLL('kernel32', use_last_error=True)
_k32.CreateJobObjectW.restype = wintypes.HANDLE
_k32.CreateJobObjectW.argtypes = [ctypes.c_void_p, wintypes.LPCWSTR]
_k32.SetInformationJobObject.argtypes = [wintypes.HANDLE, ctypes.c_int, ctypes.c_void_p, wintypes.DWORD]
_k32.AssignProcessToJobObject.argtypes = [wintypes.HANDLE, wintypes.HANDLE]
_k32.TerminateJobObject.argtypes = [wintypes.HANDLE, wintypes.UINT]
_k32.CloseHandle.argtypes = [wintypes.HANDLE]
KILL_ON_JOB_CLOSE = 0x2000


def job_nou():
    h = _k32.CreateJobObjectW(None, None)
    if not h:
        raise OSError('CreateJobObject a eșuat: %d' % ctypes.get_last_error())
    info = _EXT()
    info.BasicLimitInformation.LimitFlags = KILL_ON_JOB_CLOSE
    if not _k32.SetInformationJobObject(h, 9, ctypes.byref(info), ctypes.sizeof(info)):  # 9 = JobObjectExtendedLimitInformation
        raise OSError('SetInformationJobObject a eșuat: %d' % ctypes.get_last_error())
    return h


def ruleaza(secret, cheie, commit):
    job = job_nou()  # handle-ul rămâne deschis cât trăiește lansatorul; la moartea lui, Windows îl închide și oprește workerul
    try:
        iesire = open(fisier_jurnal(), 'a', encoding='utf-8')
    except OSError:
        iesire = subprocess.DEVNULL  # fără jurnal, dar cu supraveghere
    p = None
    try:
        if iesire is not subprocess.DEVNULL:
            iesire.write(time.strftime('%Y-%m-%dT%H:%M:%S ') + f'lansator: pornesc workerul (cod {commit})\n'); iesire.flush()
        # asignarea în job urmează imediat după pornire (workerul nu creează procese copil)
        p = subprocess.Popen([NODE, str(WORKER), '--o-data'], cwd=str(COD), env=mediu(secret, cheie), stdin=subprocess.DEVNULL,
                             stdout=iesire, stderr=subprocess.STDOUT, creationflags=FARA_FEREASTRA)
        if not _k32.AssignProcessToJobObject(job, int(p._handle)):
            err = ctypes.get_last_error()
            p.kill(); p.wait(timeout=60)
            jurnal(f'workerul NU a putut fi pus în job ({err}) — oprit, nu rulez fără supraveghere')
            return
        try:
            cod_iesire = p.wait(timeout=LIMITA_S)
            if cod_iesire != 0:
                jurnal(f'workerul a ieșit cu codul {cod_iesire}')
        except subprocess.TimeoutExpired:
            ok = _k32.TerminateJobObject(job, 1)
            try:
                p.wait(timeout=60)
                jurnal(f'oprit după limita de {LIMITA_S // 60} minute (preluarea expiră în BD)')
            except subprocess.TimeoutExpired:
                jurnal(f'ATENȚIE: workerul nu s-a oprit la timeout (TerminateJobObject={ok}, eroare {ctypes.get_last_error()}); '
                       'jobul se închide odată cu lansatorul')
    finally:
        if p is not None and p.poll() is None:
            _k32.TerminateJobObject(job, 1)
        if iesire is not subprocess.DEVNULL:
            try: iesire.close()
            except OSError: pass
        _k32.CloseHandle(job)


def main():
    proba = '--proba' in sys.argv[1:]
    if (RADACINA / 'OPRIT').exists():
        if proba: print('OPRIT există — workerul nu pornește')
        return
    lacat = open(RADACINA / 'lansator.lock', 'a+')
    try:
        msvcrt.locking(lacat.fileno(), msvcrt.LK_NBLCK, 1)
    except OSError:
        if proba: print('altă rulare e în curs')
        return
    try:
        if not WORKER.is_file():
            raise ValueError('lipsește cod\\worker\\grafic-automat\\main.mjs')
        commit = cod_verificat()
        secret = citeste('grafic_worker_secret.txt', r'[0-9a-f]{64}')
        cheie = citeste('grafic_anthropic_api_key.txt', r'sk-ant-[A-Za-z0-9_\-]{20,300}')
    except (ValueError, OSError, subprocess.SubprocessError) as e:
        jurnal('nu pornesc: ' + str(e))
        if proba: print('REFUZ:', e)
        return
    if proba:
        print(f'OK: cod {commit} din main, arbore curat, secretele există și au formatul cerut; workerul NU a fost pornit (--proba)')
        return
    ruleaza(secret, cheie, commit)


if __name__ == '__main__':
    try:
        main()
    except BaseException as e:  # ieșire 0 mereu; Job Object-ul oprește orice copil rămas când procesul se închide
        jurnal(f'eroare neprevăzută în lansator: {type(e).__name__}')
    sys.exit(0)
