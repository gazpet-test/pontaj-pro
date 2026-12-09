# Lansatorul workerului „grafic automat” (Ofertare, etapa 2) pe serverul AI — rulat de Task Scheduler prin scripts/server/task_nou.sh:
#   "C:\Program Files\Python313\pythonw.exe" -I -B C:\ProgramData\Gazpet\grafic-automat\lansator.py      (la 2 minute)
# Copia de pe server trebuie să fie identică byte cu byte cu acest fișier din origin/main (task_nou.sh refuză altfel).
#
# La fiecare rulare: o singură preluare din coadă (node main.mjs --o-data), apoi iese. Coada goală = ieșire imediată, fără apel AI.
#
# PERIMETRUL DE ÎNCREDERE (review r2): dosarul RADACINA = C:\ProgramData\Gazpet\grafic-automat, cu ACL doar pentru contul serverului,
# SYSTEM și Administrators. Cine poate scrie acolo poate schimba și lansatorul, deci verificările de mai jos NU autentifică proveniența
# împotriva unui administrator: ele prind DERIVA (cod editat, fișiere în plus, alt commit) și refuză să pornească pe ea. Lansatorul
# verifică el însuși că niciun grup larg (Users, Everyone, Authenticated Users, INTERACTIVE, CodexSandboxUsers…) nu are drept de
# scriere pe RADACINA. Referința „commit autorizat” = refs/remotes/origin/main din clona `cod`, actualizată doar printr-un pas deliberat.
#
#   - oprire de urgență: fișierul RADACINA\OPRIT (orice conținut) → nu pornește nimic;
#   - o singură instanță: lacăt pe fișier + Job Object cu „kill on job close” în care lansatorul SE PUNE PE SINE înainte de orice proces
#     copil (git, node): copiii intră în job la creare, deci nu există fereastră fără supraveghere; dacă lansatorul moare, Windows închide
#     jobul și oprește tot arborele (inclusiv lacătul se eliberează DUPĂ ce workerul nu mai rulează);
#   - codul executat: HEAD conținut în refs/remotes/origin/main; FIECARE fișier din worker/grafic-automat/ și src/graficMotor/ plus
#     package.json (rădăcină) e comparat byte cu byte, în Python (sha1 de blob git calculat aici, fără filtre / config git), cu arborele
#     commit-ului HEAD; fișiere în plus pe disc în aceste dosare = refuz; package.json-uri care ar schimba tipul modulelor
#     (src/package.json, worker/package.json) = refuz; git rulează cu fsmonitor oprit și doar comenzi care nu pornesc hook-uri;
#   - secretele se citesc din C:\Users\Gazpet-Ai\.secrete (GRAFIC_WORKER_SECRET, cheia API dedicată) și trec DOAR în mediul procesului
#     node; nu se scriu în jurnal, în argumente sau pe disc; mediul lui node e construit de la zero (fără NODE_OPTIONS / alte chei);
#   - limită de timp: 45 de minute; la depășire se scrie în jurnal, apoi TerminateJobObject(job, 0) oprește tot jobul — inclusiv lansatorul,
#     care iese astfel cu codul 0; dacă apelul eșuează, eșecul se scrie distinct și la ieșirea lansatorului kill-on-close oprește jobul;
#   - ieșire 0 mereu (Task Scheduler): orice eroare se prinde la intrare; jurnalul indisponibil (open / write / flush) nu oprește nimic;
#   - jurnal lunar: RADACINA\jurnal\grafic_AAAALL.log (ieșirea workerului, care nu conține secrete).
#   python lansator.py --proba   verifică tot (ACL, cod, secrete prezente și în format) și NU pornește workerul.
import sys


def _principal():
    import ctypes, hashlib, msvcrt, os, pathlib, re, subprocess, time
    from ctypes import wintypes

    RADACINA = pathlib.Path(os.path.abspath(sys.argv[0])).parent
    COD = RADACINA / 'cod'
    WORKER = COD / 'worker' / 'grafic-automat' / 'main.mjs'
    JURNAL = RADACINA / 'jurnal'
    SECRETE = pathlib.Path(r'C:\Users\Gazpet-Ai\.secrete')
    NODE = r'C:\Program Files\nodejs\node.exe'
    GIT = r'C:\Program Files\Git\cmd\git.exe'
    ICACLS = os.path.join(os.environ.get('SystemRoot', r'C:\Windows'), 'System32', 'icacls.exe')
    GIT_SIGUR = [GIT, '-c', 'core.fsmonitor=false', '-c', 'core.untrackedCache=false', '-C', str(COD)]
    DOSARE_COD = ('worker/grafic-automat/', 'src/graficMotor/')
    FISIERE_COD = ('package.json',)
    INTERZISE = ('src/package.json', 'worker/package.json')
    URL = 'https://dxczwkbciseqniprspcu.supabase.co'
    CHEIE_PUBLICA = 'sb_publishable_s2KdYbRDiSsl3BUxBSiqqw_TWnbR7gH'  # cheia publică a proiectului (ca în aplicația web), nu un secret
    LIMITA_S = 45 * 60
    FARA_FEREASTRA = 0x08000000  # CREATE_NO_WINDOW
    GRUPURI_LARGI = ('everyone', 'builtin\\users', 'nt authority\\authenticated users', 'nt authority\\interactive',
                     'nt authority\\service', 'nt authority\\batch', 'codexsandboxusers')
    proba = '--proba' in sys.argv[1:]

    def fisier_jurnal():
        return JURNAL / time.strftime('grafic_%Y%m.log')

    def jurnal(mesaj):
        try:
            JURNAL.mkdir(exist_ok=True)
            with open(fisier_jurnal(), 'a', encoding='utf-8') as f:
                f.write(time.strftime('%Y-%m-%dT%H:%M:%S ') + 'lansator: ' + mesaj + '\n')
        except OSError:
            pass

    # ── Job Object ──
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

    def intra_in_job():
        h = k32.CreateJobObjectW(None, None)
        if not h:
            raise OSError('CreateJobObject a eșuat (%d)' % ctypes.get_last_error())
        info = _EXT()
        info.BasicLimitInformation.LimitFlags = 0x2000  # JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE (fără BREAKAWAY: copiii nu pot ieși din job)
        if not k32.SetInformationJobObject(h, 9, ctypes.byref(info), ctypes.sizeof(info)):  # 9 = JobObjectExtendedLimitInformation
            raise OSError('SetInformationJobObject a eșuat (%d)' % ctypes.get_last_error())
        if not k32.AssignProcessToJobObject(h, k32.GetCurrentProcess()):
            raise OSError('lansatorul nu a putut intra în job (%d) — nu pornesc nimic fără supraveghere' % ctypes.get_last_error())
        return h  # handle-ul NU se închide: rămâne deschis cât trăiește lansatorul; la moartea lui, kill-on-close oprește tot jobul

    # ── verificări ──
    def acl_strict():
        r = subprocess.run([ICACLS, str(RADACINA)], capture_output=True, text=True, timeout=60, creationflags=FARA_FEREASTRA,
                           stdin=subprocess.DEVNULL)
        if r.returncode != 0:
            raise ValueError('icacls a eșuat pe dosarul lansatorului')
        for linie in r.stdout.lower().splitlines():
            for g in GRUPURI_LARGI:
                if g + ':' in linie and re.search(r'\((?:[^)]*,)?(f|m|w|wd|ad|wdac|wo)(?:,[^)]*)?\)', linie):
                    raise ValueError(f'dosarul lansatorului e scriibil de un grup larg ({g}) — refuz')

    def git(*arg):
        r = subprocess.run(GIT_SIGUR + list(arg), capture_output=True, timeout=120, creationflags=FARA_FEREASTRA, stdin=subprocess.DEVNULL)
        return r.returncode, r.stdout

    def blob_sha1(date):
        return hashlib.sha1(b'blob %d\0' % len(date) + date).hexdigest()

    def cod_verificat():
        rc, head = git('rev-parse', '--verify', 'HEAD^{commit}')
        head = head.decode('ascii', 'replace').strip()
        if rc != 0 or not re.fullmatch(r'[0-9a-f]{40}', head):
            raise ValueError('dosarul cod nu are un commit valid')
        rc, _ = git('merge-base', '--is-ancestor', head, 'refs/remotes/origin/main')
        if rc != 0:
            raise ValueError(f'commit-ul {head[:12]} nu e conținut în origin/main — refuz')
        rc, arbore = git('ls-tree', '-r', '-z', '--full-tree', head)
        if rc != 0:
            raise ValueError('ls-tree a eșuat pe dosarul cod')
        asteptat = {}
        for intrare in arbore.split(b'\0'):
            if not intrare:
                continue
            meta, cale = intrare.split(b'\t', 1)
            mod, tip, sha = meta.split(b' ')
            cale = cale.decode('utf-8')
            if cale.startswith(DOSARE_COD) or cale in FISIERE_COD or cale in INTERZISE:
                if tip != b'blob' or mod not in (b'100644', b'100755'):
                    raise ValueError(f'{cale}: tip neașteptat în commit ({mod.decode()} {tip.decode()})')
                asteptat[cale] = sha.decode('ascii')
        for c in INTERZISE:
            if c in asteptat or (COD / c).exists():
                raise ValueError(f'{c} există — ar schimba încărcarea modulelor; refuz')
        if not all(c in asteptat for c in FISIERE_COD) or not any(c.startswith(DOSARE_COD[0]) for c in asteptat):
            raise ValueError('commit-ul nu conține workerul')
        pe_disc = set()
        for d in DOSARE_COD:
            baza = COD / d
            for radacina, dosare, fisiere in os.walk(baza, followlinks=False):
                for nume in dosare + fisiere:
                    p = pathlib.Path(radacina) / nume
                    if p.is_symlink() or (os.lstat(p).st_file_attributes & 0x400):  # FILE_ATTRIBUTE_REPARSE_POINT
                        raise ValueError(f'legătură / junction în cod: {p.relative_to(COD).as_posix()} — refuz')
                for nume in fisiere:
                    pe_disc.add((pathlib.Path(radacina) / nume).relative_to(COD).as_posix())
        pe_disc.update(c for c in FISIERE_COD if (COD / c).is_file())
        in_plus = pe_disc - set(asteptat)
        if in_plus:
            raise ValueError(f'fișiere în plus față de commit: {sorted(in_plus)[:5]} — refuz')
        for cale, sha in asteptat.items():
            p = COD / cale
            if not p.is_file() or blob_sha1(p.read_bytes()) != sha:
                raise ValueError(f'{cale} diferă de commit (byte cu byte) — refuz')
        return head[:12]

    def citeste(nume, tipar):
        p = SECRETE / nume
        if not p.is_file():
            raise ValueError(f'lipsește fișierul {nume}')
        v = p.read_text(encoding='utf-8').strip()
        if not re.fullmatch(tipar, v):
            raise ValueError(f'{nume} nu are formatul așteptat (valoarea nu se afișează)')
        return v

    def mediu(secret, cheie_api):
        baza = {k: os.environ[k] for k in ('SystemRoot', 'SystemDrive', 'WINDIR', 'TEMP', 'TMP', 'USERPROFILE') if k in os.environ}
        baza['PATH'] = os.path.dirname(NODE) + ';' + os.path.join(os.environ.get('SystemRoot', r'C:\Windows'), 'System32')
        baza.update({'GRAFIC_SUPABASE_URL': URL, 'GRAFIC_SUPABASE_ANON_KEY': CHEIE_PUBLICA, 'GRAFIC_WORKER_SECRET': secret,
                     'GRAFIC_ANTHROPIC_API_KEY': cheie_api})
        return baza

    # ── pornirea ──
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
        job = intra_in_job()  # ÎNAINTEA oricărui proces copil (icacls, git, node)
        acl_strict()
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
        print(f'OK: în job, ACL strict, cod {commit} identic byte cu byte cu commit-ul din main, secretele există și au formatul cerut; '
              'workerul NU a fost pornit (--proba)')
        return

    try:
        iesire = open(fisier_jurnal(), 'a', encoding='utf-8')
        iesire.write(time.strftime('%Y-%m-%dT%H:%M:%S ') + f'lansator: pornesc workerul (cod {commit})\n')
        iesire.flush()
    except OSError:
        iesire = subprocess.DEVNULL  # jurnal indisponibil: workerul pornește oricum, supravegheat de job
    p = subprocess.Popen([NODE, str(WORKER), '--o-data'], cwd=str(COD), env=mediu(secret, cheie), stdin=subprocess.DEVNULL,
                         stdout=iesire, stderr=subprocess.STDOUT, creationflags=FARA_FEREASTRA)  # intră în job la creare (moștenit)
    del secret, cheie
    try:
        cod_iesire = p.wait(timeout=LIMITA_S)
        if cod_iesire != 0:
            jurnal(f'workerul a ieșit cu codul {cod_iesire}')
    except subprocess.TimeoutExpired:
        jurnal(f'limita de {LIMITA_S // 60} minute depășită: opresc tot jobul (preluarea expiră în BD)')
        if not k32.TerminateJobObject(job, 0):  # la succes, lansatorul însuși se oprește aici, cu codul 0
            jurnal(f'ATENȚIE: TerminateJobObject a eșuat ({ctypes.get_last_error()}); jobul se închide la ieșirea lansatorului (kill-on-close)')


if __name__ == '__main__':
    try:
        _principal()
    except BaseException as e:  # ieșire 0 mereu; jobul (dacă există) oprește orice copil când procesul se închide
        try:
            import os, time, pathlib
            d = pathlib.Path(os.path.abspath(sys.argv[0])).parent / 'jurnal'
            d.mkdir(exist_ok=True)
            with open(d / time.strftime('grafic_%Y%m.log'), 'a', encoding='utf-8') as f:
                f.write(time.strftime('%Y-%m-%dT%H:%M:%S ') + f'lansator: eroare neprevăzută: {type(e).__name__}\n')
        except BaseException:
            pass
    sys.exit(0)
