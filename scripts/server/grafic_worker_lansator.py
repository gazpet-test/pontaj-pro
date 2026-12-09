# Lansatorul workerului „grafic automat” (Ofertare, etapa 2) pe serverul AI — rulat de Task Scheduler prin scripts/server/task_nou.sh:
#   "C:\Program Files\Python313\pythonw.exe" -I -B C:\ProgramData\Gazpet\grafic-automat\lansator.py      (la 2 minute)
# Copia de pe server trebuie să fie identică byte cu byte cu acest fișier din origin/main (task_nou.sh refuză altfel).
#
# La fiecare rulare: o singură preluare din coadă (node main.mjs --o-data), apoi iese. Coada goală = ieșire imediată, fără apel AI.
#
# PERIMETRUL DE ÎNCREDERE (review r2–r3; RISC ACCEPTAT de owner 09.12.2026, varianta A): dosarul RADACINA =
# C:\ProgramData\Gazpet\grafic-automat, scriibil DOAR de contul serverului, SYSTEM și Administrators. Cine poate scrie acolo poate schimba
# și lansatorul, deci verificările de mai jos NU autentifică proveniența împotriva unui administrator / a contului serverului: ele prind
# DERIVA (cod editat, fișiere în plus, alt commit, drepturi lărgite) și refuză să pornească pe ea. Referința „commit autorizat” =
# refs/remotes/origin/main din clona `cod`, actualizată doar printr-un pas deliberat — autentificarea ei e o responsabilitate operațională
# (cine face fetch-ul), nu o proprietate verificată de lansator.
# Lansatorul verifică perimetrul pe SID-uri (listă PERMISĂ, nu listă de grupuri interzise): pe RADACINA, lansator.py, `cod`, `.git`
# (config, HEAD, packed-refs, refs/**, objects), worker/, src/ și pe fiecare fișier executat, orice ACE de tip „allow” cu drept de
# scriere / ștergere / schimbare de drepturi pentru alt SID decât SYSTEM, Administrators sau contul curent = refuz; la fel proprietarul.
# Pe dosarul părinte al RADACINA se refuză orice drept de ștergere / redenumire a lui RADACINA (DELETE_CHILD, WRITE_DAC…) pentru alte SID-uri.
# Nicio componentă a acestor căi (inclusiv strămoșii RADACINA) nu poate fi legătură simbolică / junction.
#
#   - oprire de urgență: fișierul RADACINA\OPRIT (orice conținut) → nu pornește nimic; calea lui trece și workerului (GRAFIC_FISIER_OPRIT),
#     care îl verifică înaintea fiecărei preluări și a fiecărei rezervări de apel AI: pus în timpul unei rulări, apelul AI în zbor se termină
#     și se decontează, următorul nu mai pleacă, iar cererea se închide cu „eroare” (review adversarial P1-4, 09.12.2026);
#   - o singură instanță: lacăt pe fișier + Job Object cu „kill on job close” în care lansatorul SE PUNE PE SINE înainte de orice proces
#     copil (git, node): copiii intră în job la creare, deci nu există fereastră fără supraveghere; dacă lansatorul moare, Windows închide
#     jobul și oprește tot arborele (inclusiv lacătul se eliberează DUPĂ ce workerul nu mai rulează);
#   - codul executat: HEAD conținut în refs/remotes/origin/main; FIECARE fișier din worker/grafic-automat/ și src/graficMotor/ plus
#     package.json (rădăcină) e comparat byte cu byte, în Python (sha1 de blob git calculat aici, fără filtre / config git), cu arborele
#     commit-ului HEAD; fișiere în plus pe disc în aceste dosare = refuz; package.json-uri care ar schimba tipul modulelor
#     (src/package.json, worker/package.json) = refuz; git rulează cu fsmonitor oprit și doar comenzi care nu pornesc hook-uri;
#   - secretele se citesc din C:\Users\Gazpet-Ai\.secrete (GRAFIC_WORKER_SECRET, cheia API dedicată) și trec DOAR în mediul procesului
#     node; nu se scriu în jurnal, în argumente sau pe disc; mediul lui node e construit de la zero (fără NODE_OPTIONS / alte chei);
#   - limită de timp: 45 de minute; la depășire se scrie în jurnal și în stare.json, apoi TerminateJobObject(job, 1) oprește tot jobul —
#     inclusiv lansatorul, care iese astfel cu codul 1; dacă apelul eșuează, eșecul se scrie distinct și la ieșirea lansatorului kill-on-close oprește jobul;
#   - starea fiecărei rulări (review adversarial P2-8, 09.12.2026): RADACINA\stare.json, scris atomic (fișier temporar PROPRIU procesului +
#     replace), cu ora, rezultatul (in_lucru la pornirea workerului; apoi ok / oprit / refuz / fara_jurnal / eroare_worker / timeout /
#     eroare_lansator), detaliul (fără secrete), commit-ul și ora ultimei rulări „ok”; workerul iese cu 0 ok / 1 eșec / 3 OPRIT;
#     scripts/server/grafic_worker_verifica.py îl citește și dă ALERTĂ (cod de ieșire 1) la rulări care lipsesc sau eșuează;
#   - codul de ieșire: 0 = ok / oprit / altă rulare în curs; 1 = refuz, jurnal indisponibil, worker ieșit cu eroare, limită de timp (Task
#     Scheduler îl arată în „Last Run Result”); orice excepție se prinde la intrare;
#   - jurnalul indisponibil (open / write) = workerul NU pornește (o rulare plătită nu rămâne fără urmă);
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
    WHOAMI = os.path.join(os.environ.get('SystemRoot', r'C:\Windows'), 'System32', 'whoami.exe')
    GIT_SIGUR = [GIT, '-c', 'core.fsmonitor=false', '-c', 'core.untrackedCache=false', '-C', str(COD)]
    DOSARE_COD = ('worker/grafic-automat/', 'src/graficMotor/')
    FISIERE_COD = ('package.json',)
    INTERZISE = ('src/package.json', 'worker/package.json')
    URL = 'https://dxczwkbciseqniprspcu.supabase.co'
    CHEIE_PUBLICA = 'sb_publishable_s2KdYbRDiSsl3BUxBSiqqw_TWnbR7gH'  # cheia publică a proiectului (ca în aplicația web), nu un secret
    LIMITA_S = 45 * 60
    FARA_FEREASTRA = 0x08000000  # CREATE_NO_WINDOW
    SID_PERMISE_FIX = {'SY', 'BA', 'S-1-5-18', 'S-1-5-32-544'}  # SYSTEM, Administrators (alias SDDL + forma numerică)
    # biți care permit modificarea obiectului sau a drepturilor lui (fișier / dosar): scriere, adăugare, EA, ștergere copil, atribute,
    # DELETE, WRITE_DAC, WRITE_OWNER, GENERIC_ALL, GENERIC_WRITE, MAXIMUM_ALLOWED, ACCESS_SYSTEM_SECURITY
    MASCA_SCRIERE = 0x2 | 0x4 | 0x10 | 0x40 | 0x100 | 0x10000 | 0x40000 | 0x80000 | 0x10000000 | 0x40000000 | 0x02000000 | 0x01000000
    MASCA_PARINTE = 0x40 | 0x40000 | 0x80000 | 0x10000000  # pe părintele RADACINA: ștergere copil (redenumire / înlocuire), drepturi, GA
    DREPT_SDDL = {'GA': 0x10000000, 'GR': 0x80000000, 'GW': 0x40000000, 'GX': 0x20000000, 'RC': 0x20000, 'SD': 0x10000, 'WD': 0x40000,
                  'WO': 0x80000, 'CC': 0x1, 'DC': 0x2, 'LC': 0x4, 'SW': 0x8, 'RP': 0x10, 'WP': 0x20, 'DT': 0x40, 'LO': 0x80,
                  'CR': 0x100, 'FA': 0x1F01FF, 'FR': 0x120089, 'FW': 0x120116, 'FX': 0x1200A0}
    proba = '--proba' in sys.argv[1:]

    def fisier_jurnal():
        return JURNAL / time.strftime('grafic_%Y%m.log')

    STARE = RADACINA / 'stare.json'

    def stare(rezultat, detaliu='', commit=''):
        # P2-8: starea ultimei rulări, pentru verificarea independentă (grafic_worker_verifica.py); niciodată secrete; eșecul scrierii nu oprește nimic
        if proba:
            return
        try:
            import json
            vechi = {}
            try:
                vechi = json.loads(STARE.read_text(encoding='utf-8'))
            except (OSError, ValueError):
                pass
            acum = __import__('datetime').datetime.now().astimezone().strftime('%Y-%m-%dT%H:%M:%S%z')
            nou = {'ultima_rulare': acum, 'rezultat': rezultat, 'detaliu': str(detaliu)[:300], 'commit': commit,
                   'ultimul_ok': acum if rezultat == 'ok' else (vechi.get('ultimul_ok') if isinstance(vechi, dict) else None)}
            tmp = RADACINA / f'stare.json.{os.getpid()}.tmp'  # temporar propriu fiecărui proces: două scrieri concurente nu-și amestecă fișierul
            tmp.write_text(json.dumps(nou, ensure_ascii=False), encoding='utf-8')
            os.replace(tmp, STARE)
        except OSError:
            pass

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
    adv = ctypes.WinDLL('advapi32', use_last_error=True)
    adv.GetNamedSecurityInfoW.restype = wintypes.DWORD
    adv.GetNamedSecurityInfoW.argtypes = [wintypes.LPCWSTR, ctypes.c_int, wintypes.DWORD, ctypes.c_void_p, ctypes.c_void_p,
                                          ctypes.c_void_p, ctypes.c_void_p, ctypes.POINTER(ctypes.c_void_p)]
    adv.ConvertSecurityDescriptorToStringSecurityDescriptorW.restype = wintypes.BOOL
    adv.ConvertSecurityDescriptorToStringSecurityDescriptorW.argtypes = [ctypes.c_void_p, wintypes.DWORD, wintypes.DWORD,
                                                                          ctypes.POINTER(wintypes.LPWSTR), ctypes.POINTER(wintypes.ULONG)]
    k32.LocalFree.restype = ctypes.c_void_p
    k32.LocalFree.argtypes = [ctypes.c_void_p]

    def sddl(cale):
        sd = ctypes.c_void_p()
        rc = adv.GetNamedSecurityInfoW(str(cale), 1, 0x1 | 0x4, None, None, None, None, ctypes.byref(sd))  # SE_FILE_OBJECT; OWNER | DACL
        if rc != 0:
            raise ValueError(f'nu pot citi drepturile pe {cale} ({rc})')
        try:
            s, n = wintypes.LPWSTR(), wintypes.ULONG()
            if not adv.ConvertSecurityDescriptorToStringSecurityDescriptorW(sd, 1, 0x1 | 0x4, ctypes.byref(s), ctypes.byref(n)):
                raise ValueError(f'nu pot converti drepturile pe {cale} ({ctypes.get_last_error()})')
            try:
                return s.value
            finally:
                k32.LocalFree(s)
        finally:
            k32.LocalFree(sd)

    def masca(drepturi):
        if re.fullmatch(r'0[xX][0-9a-fA-F]+', drepturi):
            return int(drepturi, 16)
        if len(drepturi) % 2:
            return 0xFFFFFFFF
        m = 0
        for i in range(0, len(drepturi), 2):
            m |= DREPT_SDDL.get(drepturi[i:i + 2].upper(), 0xFFFFFFFF)  # cod necunoscut = tratat ca scriere (fail-closed)
        return m

    def sid_curent():
        r = subprocess.run([WHOAMI, '/user', '/fo', 'csv', '/nh'], capture_output=True, text=True, timeout=60,
                           creationflags=FARA_FEREASTRA, stdin=subprocess.DEVNULL)
        m = re.search(r'"(S-1-5-21-[0-9-]+)"', r.stdout or '')
        if r.returncode != 0 or not m:
            raise ValueError('nu pot afla SID-ul contului curent')
        return m.group(1)

    def drepturi_stricte(cale, permise, masca_interzisa, verifica_proprietar=True):
        s = sddl(cale)
        if verifica_proprietar:
            m = re.match(r'O:([^:]+?)(?=[DGS]:|$)', s)
            if not m or m.group(1) not in permise:
                raise ValueError(f'proprietar nepermis pe {cale} — refuz')
        d = re.search(r'D:([^(]*)(.*?)(?=S:|$)', s)
        if not d:
            raise ValueError(f'fără DACL pe {cale} (acces total) — refuz')
        if 'NO_ACCESS_CONTROL' in d.group(1):
            raise ValueError(f'DACL nul pe {cale} — refuz')
        for tip, steaguri, drepturi, _, _, sid in re.findall(r'\(([^;()]*);([^;()]*);([^;()]*);([^;()]*);([^;()]*);([^;()]*)(?:;[^()]*)?\)', d.group(2)):
            if tip.upper() in ('D', 'OD', 'XD'):
                continue  # ACE de refuz: nu lărgește accesul
            if sid in permise or (sid in ('CO', 'S-1-3-0') and 'IO' in steaguri.upper()):
                continue  # CREATOR OWNER moștenit: se aplică doar celor care pot deja crea (adică celor permiși)
            if masca(drepturi) & masca_interzisa:
                raise ValueError(f'drept de scriere pentru {sid} pe {cale} — refuz (doar SYSTEM, Administrators și contul serverului)')

    def fara_legatura(cale):
        if cale.is_symlink() or (os.lstat(cale).st_file_attributes & 0x400):  # FILE_ATTRIBUTE_REPARSE_POINT
            raise ValueError(f'legătură / junction pe cale: {cale} — refuz')

    def perimetru():
        permise = SID_PERMISE_FIX | {sid_curent()}
        for a in reversed(RADACINA.parents):
            if a.parent != a:
                fara_legatura(a)
        drepturi_stricte(RADACINA.parent, permise, MASCA_PARINTE, verifica_proprietar=False)
        obiecte = [RADACINA, RADACINA / 'lansator.py', COD, COD / '.git', COD / '.git' / 'config', COD / '.git' / 'HEAD',
                   COD / '.git' / 'objects', COD / 'worker', COD / 'src', COD / 'package.json']
        if (COD / '.git' / 'packed-refs').exists():
            obiecte.append(COD / '.git' / 'packed-refs')
        for baza in (COD / '.git' / 'refs', COD / 'worker' / 'grafic-automat', COD / 'src' / 'graficMotor'):
            obiecte.append(baza)
            for r, dosare, fisiere in os.walk(baza, followlinks=False):
                obiecte.extend(pathlib.Path(r) / n for n in dosare + fisiere)
        for o in obiecte:
            fara_legatura(o)
            drepturi_stricte(o, permise, MASCA_SCRIERE)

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
                     'GRAFIC_ANTHROPIC_API_KEY': cheie_api, 'GRAFIC_FISIER_OPRIT': str(RADACINA / 'OPRIT')})
        return baza

    # ── pornirea ──
    if (RADACINA / 'OPRIT').exists():
        if proba: print('OPRIT există — workerul nu pornește')
        stare('oprit', 'fișierul OPRIT există')
        return 0
    lacat = open(RADACINA / 'lansator.lock', 'a+')
    try:
        msvcrt.locking(lacat.fileno(), msvcrt.LK_NBLCK, 1)
    except OSError as e:
        if getattr(e, 'errno', None) in (13, 36):  # EACCES / EDEADLOCK = lacăt ținut de altă rulare; starea („in_lucru”) o ține rularea aceea
            if proba: print('altă rulare e în curs')
            return 0
        jurnal(f'nu pornesc: lacătul nu poate fi luat ({type(e).__name__} {getattr(e, "errno", "")})')
        stare('refuz', f'lacătul nu poate fi luat ({type(e).__name__})')
        return 1
    try:
        job = intra_in_job()  # ÎNAINTEA oricărui proces copil (whoami, git, node)
        if not WORKER.is_file():
            raise ValueError('lipsește cod\\worker\\grafic-automat\\main.mjs')
        perimetru()
        commit = cod_verificat()
        secret = citeste('grafic_worker_secret.txt', r'[0-9a-f]{64}')
        cheie = citeste('grafic_anthropic_api_key.txt', r'sk-ant-[A-Za-z0-9_\-]{20,300}')
    except (ValueError, OSError, subprocess.SubprocessError) as e:
        jurnal('nu pornesc: ' + str(e))
        if proba: print('REFUZ:', e)
        stare('refuz', e)
        return 1
    if proba:
        print(f'OK: în job, perimetru strict (SID-uri, fără legături), cod {commit} identic byte cu byte cu commit-ul din main, secretele există și au formatul cerut; '
              'workerul NU a fost pornit (--proba)')
        return 0

    try:
        JURNAL.mkdir(exist_ok=True)
        iesire = open(fisier_jurnal(), 'a', encoding='utf-8')
        iesire.write(time.strftime('%Y-%m-%dT%H:%M:%S ') + f'lansator: pornesc workerul (cod {commit})\n')
        iesire.flush()
    except OSError as e:
        stare('fara_jurnal', f'jurnalul nu poate fi scris ({type(e).__name__}); workerul NU pornește', commit)
        return 1  # P2-8: o rulare (posibil plătită) nu pornește fără urmă
    stare('in_lucru', f'workerul pornit; limita {LIMITA_S // 60} minute', commit)  # rularea activă e vizibilă (verificatorul nu dă alertă falsă)
    p = subprocess.Popen([NODE, str(WORKER), '--o-data'], cwd=str(COD), env=mediu(secret, cheie), stdin=subprocess.DEVNULL,
                         stdout=iesire, stderr=subprocess.STDOUT, creationflags=FARA_FEREASTRA)  # intră în job la creare (moștenit)
    del secret, cheie
    try:
        cod_iesire = p.wait(timeout=LIMITA_S)
        if cod_iesire == 3:  # workerul a văzut OPRIT în timpul rulării (main.mjs): oprire voită, nu defecțiune
            jurnal('workerul s-a oprit: fișierul OPRIT')
            stare('oprit', 'OPRIT observat în timpul rulării', commit)
            return 0
        if cod_iesire != 0:
            jurnal(f'workerul a ieșit cu codul {cod_iesire}')
            stare('eroare_worker', f'workerul a ieșit cu codul {cod_iesire} (detalii în jurnal)', commit)
            return 1
        stare('ok', '', commit)
        return 0
    except subprocess.TimeoutExpired:
        jurnal(f'limita de {LIMITA_S // 60} minute depășită: opresc tot jobul (preluarea expiră în BD)')
        stare('timeout', f'limita de {LIMITA_S // 60} minute depășită; jobul oprit', commit)
        if not k32.TerminateJobObject(job, 1):  # la succes, lansatorul însuși se oprește aici, cu codul 1
            jurnal(f'ATENȚIE: TerminateJobObject a eșuat ({ctypes.get_last_error()}); jobul se închide la ieșirea lansatorului (kill-on-close)')
        return 1


if __name__ == '__main__':
    cod = 1
    try:
        cod = _principal()
    except BaseException as e:  # ieșire 1; jobul (dacă există) oprește orice copil când procesul se închide
        try:
            import os, time, pathlib
            d = pathlib.Path(os.path.abspath(sys.argv[0])).parent / 'jurnal'
            d.mkdir(exist_ok=True)
            with open(d / time.strftime('grafic_%Y%m.log'), 'a', encoding='utf-8') as f:
                f.write(time.strftime('%Y-%m-%dT%H:%M:%S ') + f'lansator: eroare neprevăzută: {type(e).__name__}\n')
        except BaseException:
            pass
        try:  # P2-8: starea se scrie INDEPENDENT de jurnal (fără mesajul excepției: poate conține căi / date)
            import os, json, pathlib
            r = pathlib.Path(os.path.abspath(sys.argv[0])).parent
            s = r / 'stare.json'
            try:
                vechi = json.loads(s.read_text(encoding='utf-8'))
            except (OSError, ValueError):
                vechi = {}
            acum = __import__('datetime').datetime.now().astimezone().strftime('%Y-%m-%dT%H:%M:%S%z')
            tmp = r / f'stare.json.{os.getpid()}.tmp'
            tmp.write_text(json.dumps({'ultima_rulare': acum, 'rezultat': 'eroare_lansator', 'detaliu': type(e).__name__,
                'commit': '', 'ultimul_ok': vechi.get('ultimul_ok') if isinstance(vechi, dict) else None}, ensure_ascii=False), encoding='utf-8')
            os.replace(tmp, s)
        except BaseException:
            pass
    sys.exit(cod if cod in (0, 1) else 1)
