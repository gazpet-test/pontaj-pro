# Lansatorul colectorului WhatsApp (contul asistentului) pe serverul AI — rulat de Task Scheduler prin scripts/server/task_nou.sh, la 30 de minute:
#   "C:\Program Files\Python313\pythonw.exe" -I -B C:\ProgramData\Gazpet\wa-colector\lansator.py
# Copia de pe server trebuie sa fie identica byte cu byte cu acest fisier din origin/main (task_nou.sh refuza altfel). Decizia owner-ului (W3, 09.12.2026):
# pornire automata zilnica 07:00–22:00 ora Romaniei, la 30 de minute. Instalarea: scripts/wa/README.md, sectiunea „Pornirea automata (W3)”.
#
# La fiecare pornire, in ordine (orice refuz = iesire fara sa porneasca nimic; codul de iesire e mereu 0 pentru Task Scheduler):
#   1. fisierul RADACINA\OPRIT exista -> iese (oprire de urgenta, fara jurnal);
#   2. ora Romaniei in afara [07:00, 22:00) -> iese (fara jurnal; regula ora de vara / iarna fara tzdata, paritate testata cu wa_jurnal.e_noapte);
#   3. lucru manual pe WhatsApp: C:\Users\Gazpet-Ai\claude-tasks\wa\.wa_manual mai nou de 15 minute (sau cu ora in viitor, sau ilizibil) -> amanat;
#   4. o singura instanta: lacat pe RADACINA\lansator.lock (msvcrt, fara asteptare); ocupat -> iese (o trecere anterioara inca ruleaza);
#   5. Job Object cu „kill on job close” in care lansatorul SE PUNE PE SINE inainte de orice proces copil (whoami, git, powershell, colectorul,
#      driverul Playwright): daca lansatorul moare, Windows opreste tot arborele;
#   6. perimetrul (ca la grafic_worker_lansator.py, RISC ACCEPTAT acelasi: prinde DERIVA, nu autentifica provenienta fata de cine poate deja scrie in
#      RADACINA): pe RADACINA, lansator.py, cod, .git (config, HEAD, packed-refs, refs/**, objects) si scripts/wa/** orice ACE „allow” cu drept de
#      scriere / stergere / schimbare de drepturi pentru alt SID decat SYSTEM, Administrators sau contul curent = refuz, la fel proprietarul; pe
#      parintele RADACINA, dreptul altora de a sterge / redenumi RADACINA = refuz; nicio componenta a cailor nu poate fi legatura / junction;
#   7. codul executat: HEAD din `cod` continut in refs/remotes/origin/main; FIECARE fisier din cod\scripts\wa\ comparat byte cu byte (sha1 de blob git
#      calculat aici) cu arborele commit-ului HEAD; fisiere in plus pe disc (inclusiv __pycache__) = refuz (colectorul isi pune dosarul in sys.path);
#   8. lacatul tab-ului (WA_LACAT_TAB_DIR\wa_tab_asistent.lock) exista -> amanat (colectorul il ia oricum exclusiv; asta evita o trecere zgomotoasa);
#   9. alta unealta WhatsApp in lucru (python cu wa_citeste / wa_send / wa_descarca / wa_colector / wa_lista_propunere in linia de comanda) -> amanat;
#      enumerarea esuata (cod != 0, stderr, iesire neasteptata) = amanat (fail-closed). Uneltele care nu iau inca lacatul tab-ului sunt vazute doar la
#      pornire (risc rezidual: README); IMEDIAT inainte de pornire se reverifica OPRIT, fereastra, .wa_manual si lacatul tab-ului (jak r4-r1 P1-2), iar
#      colectorul primeste WA_MANUAL_FISIER si se opreste singur intre conversatii daca incepe lucrul manual (AMANAT_MANUAL, cod 5);
#  10. ruleaza `python -I -B -X utf8 cod\scripts\wa\wa_colector.py --o-data --n 40 --doar-cont asistent` cu un mediu construit de la zero
#      (WA_DB_DSN fara parola — parola din pgpass-ul implicit al libpq, %APPDATA%\postgresql\pgpass.conf —, WA_PSQL, WA_CDP_ASISTENT=9334,
#      WA_LACAT_TAB_DIR; fara WA_CDP_OWNER, fara PYTHON* / NODE_OPTIONS / PG*), cu limita de LIMITA_S secunde;
#  11. la depasirea limitei: opreste TOATE celelalte procese din job (colectorul si driverul Playwright; fiecare verificat ca e in job), asteapta
#      disparitia lor + o decantare (comanda deja ajunsa in browser), apoi lacatul tab-ului e eliberat DOAR daca fisierul arata pid-ul copilului
#      mort si unealta „wa_colector” (acelasi lucru dupa orice iesire a copilului care a lasat lacatul in urma); un lacat al altui pid nu se atinge;
#      verificarea si stergerea se fac pe UN handle deschis exclusiv (elibereaza_lacat_atomic: nimeni nu-l poate inlocui intre ele);
#  12. jurnal lunar RADACINA\jurnal\wa_colector_AAAALL.log (se pastreaza ultimele PASTREAZA_LUNI fisiere): DOAR numaratori si coduri — fiecare linie a
#      colectorului e filtrata pe o lista alba de chei (numere, booleene, coduri de forma MAJUSCULE); orice alt text (erori, mesaje) nu ajunge pe disc.
#  13. ARHIVA GRUPURILOR (scripts/wa/wa_arhiva_grupuri.py, 22.12.2026: inlocuieste arhiva_grupuri.sh pornita de bucla de urmarire la 21:55, care pica pe
#      tab-ul ocupat de colector si lipsea in zilele fara sesiune): la orele ORE_ARHIVA (ora Romaniei) pornirea de dupa ora respectiva ruleaza ARHIVA in locul
#      colectorului (acelasi job, aceeasi limita, acelasi jurnal filtrat — liniile ei cu „arhiva: ”; cele doua nu se pot suprapune pe tab). Starea
#      RADACINA\arhiva.json ({slot, incercari, reusita}) e scrisa ATOMIC INAINTE de pornire (incercarea pretinsa); reusita = codul 0 / 4 al arhivei; altfel
#      se reia la pornirile urmatoare, cel mult INCERCARI_ARHIVA pe slot (un grup stricat nu poate tine colectorul oprit). Pornirile amanate (tab ocupat,
#      lucru manual) nu consuma incercari. Starea ilizibila = arhiva scadenta (se rescrie); nescriibila = colectorul (nimic pretins). Codul fara arhiva
#      (commit vechi) = doar colectorul. Arhiva primeste --slot (grupurile deja arhivate in slot nu se redeschid) si propriul lacat de tab („wa_arhiva”).
#   python -I -B lansator.py --proba   verifica tot (perimetru, cod, caile, fereastra, lacatele, arhiva scadenta) si NU porneste nimic.
import datetime, json, os, re, sys, time

LIMITA_S = 25 * 60                      # sub intervalul de 30 de minute al task-ului
MANUAL_PROASPAT_S = 15 * 60             # aceeasi regula ca poll_fire.sh / wa_lacat (.wa_manual mai nou de atat = lucru manual in curs)
DECANTARE_S = 3                         # dupa oprirea fortata: o comanda CDP deja primita de browser se termina inainte de eliberarea lacatului
PASTREAZA_LUNI = 3
CONT = 'asistent'
PORT_CDP = '9334'
DSN = 'postgresql://wa_colector.dxczwkbciseqniprspcu@aws-1-eu-central-1.pooler.supabase.com:5432/postgres?sslmode=require&application_name=wa_colector'
PSQL = r'C:\Users\Public\pgsql\bin\psql.exe'
PYTHON = r'C:\Program Files\Python313\python.exe'
GIT = r'C:\Program Files\Git\cmd\git.exe'
MANUAL = r'C:\Users\Gazpet-Ai\claude-tasks\wa\.wa_manual'
LACAT_TAB_DIR = r'C:\Users\Public\paw-data\wa_lacat'
ARGUMENTE = ['--o-data', '--n', '40', '--doar-cont', CONT]
DOSAR_COD = 'scripts/wa/'
COLECTOR = 'scripts/wa/wa_colector.py'
ARHIVA = 'scripts/wa/wa_arhiva_grupuri.py'
GRUPURI_ARHIVA = r'C:\Users\Gazpet-Ai\claude-tasks\wa\grupuri_observate.txt'
IESIRE_ARHIVA = r'C:\Users\Public\paw-data\wa_observatii'
ORE_ARHIVA = ((7, 30), (12, 30), (17, 30), (21, 30))   # ora Romaniei; 21:30 lasa 3 porniri (21:30 / 21:40 / 21:50) inainte de 22:00
INCERCARI_ARHIVA = 3
ASTEPTARE_TAB_ARHIVA_S = 300                            # arhiva asteapta tab-ul (alta unealta in lucru) cel mult atat, in limita LIMITA_S
RE_UNELTE_WA = r'wa_(citeste|send|descarca|colector|lista_propunere|arhiva_grupuri)'
UTC = datetime.timezone.utc


# ----------------------------------------------------------------------------------------------------------------- logica pura (testabila)
def _ultima_duminica(an, luna):
    d = datetime.date(an, luna, 31)
    while d.weekday() != 6: d -= datetime.timedelta(days=1)
    return d


def offset_romania(moment):
    """+3 intre ultima duminica din martie 01:00 UTC si ultima duminica din octombrie 01:00 UTC, altfel +2 (regula UE, fara tzdata). Aceeasi regula ca
    wa_jurnal.offset_bucuresti (dublura inevitabila: lansatorul nu importa cod inainte de verificarea lui; paritatea e testata)."""
    if moment.tzinfo is None: raise ValueError('momentul trebuie sa fie aware')
    u = moment.astimezone(UTC)
    start = datetime.datetime(u.year, 3, _ultima_duminica(u.year, 3).day, 1, tzinfo=UTC)
    sfarsit = datetime.datetime(u.year, 10, _ultima_duminica(u.year, 10).day, 1, tzinfo=UTC)
    return 3 if start <= u < sfarsit else 2


def in_fereastra(moment):
    """Ora Romaniei in [07:00, 22:00) = fereastra in care colectorul poate porni (complementul lui wa_jurnal.e_noapte)."""
    local = moment.astimezone(UTC) + datetime.timedelta(hours=offset_romania(moment))
    return 7 <= local.hour < 22


def _local_spre_utc(local):
    """Ora Romaniei (naiva) -> moment UTC; in ora dublata de la trecerea la ora de iarna, prima aparitie (orele arhivei nu cad acolo)."""
    for off in (3, 2):
        m = (local - datetime.timedelta(hours=off)).replace(tzinfo=UTC)
        if offset_romania(m) == off: return m
    return (local - datetime.timedelta(hours=2)).replace(tzinfo=UTC)


def slot_arhiva(moment, ore=ORE_ARHIVA):
    """Ultima ora programata a arhivei (ora Romaniei, din `ore`) <= moment, ca ISO UTC („2026-12-22T19:30:00Z”): azi sau, inaintea primei ore, ieri."""
    local = (moment.astimezone(UTC) + datetime.timedelta(hours=offset_romania(moment))).replace(tzinfo=None)
    for zile in (0, 1):
        d = local.date() - datetime.timedelta(days=zile)
        cand = [datetime.datetime(d.year, d.month, d.day, h, m) for h, m in ore]
        cand = [c for c in cand if c <= local]
        if cand: return _local_spre_utc(max(cand)).strftime('%Y-%m-%dT%H:%M:%SZ')
    return None


def arhiva_scadenta(moment, stare_text, incercari_max=INCERCARI_ARHIVA):
    """(scadenta, slot, incercari_facute) din RADACINA\\arhiva.json = {slot, incercari, reusita}: alt slot (sau stare lipsa / ilizibila / de alta forma) =
    scadenta cu 0 incercari; acelasi slot: reusita = nu; altfel scadenta cat timp incercarile < incercari_max."""
    slot = slot_arhiva(moment)
    if slot is None: return False, None, 0
    try: s = json.loads(stare_text) if stare_text else None
    except (ValueError, TypeError): s = None
    if not isinstance(s, dict) or s.get('slot') != slot: return True, slot, 0
    inc = s.get('incercari')
    if not (isinstance(inc, int) and not isinstance(inc, bool) and inc >= 0): inc = incercari_max     # forma ciudata pe ACELASI slot: nu reincerca orbeste
    if s.get('reusita') is True: return False, slot, inc
    return inc < incercari_max, slot, inc


def manual_activ(cale, acum_s, stat=os.stat):
    """(activ, motiv). Lipsa fisierului = inactiv. Mai nou de 15 minute = activ; ora in viitor (ceas dat inapoi / fisier pus cu alta ora) = activ;
    orice eroare la citire in afara de „nu exista” = activ (fail-closed)."""
    try: st = stat(cale)
    except FileNotFoundError: return False, None
    except OSError as e: return True, f'.wa_manual ilizibil ({type(e).__name__})'
    varsta = acum_s - st.st_mtime
    if varsta < 0: return True, '.wa_manual cu ora in viitor'
    if varsta < MANUAL_PROASPAT_S: return True, 'lucru manual pe WhatsApp (.wa_manual proaspat)'
    return False, None


def lacat_tab_ocupat(dosar, cont=CONT, exista=os.path.lexists):
    """(ocupat, motiv): fisierul lacatului tab-ului exista (orice forma) = ocupat; eroare = ocupat (fail-closed)."""
    try:
        if exista(os.path.join(dosar, f'wa_tab_{cont}.lock')): return True, f'lacatul tab-ului {cont} e luat'
    except OSError as e:
        return True, f'lacatul tab-ului ilizibil ({type(e).__name__})'
    return False, None


CHEI_NUMERICE_EXCLUSE = ('contact_id',)       # identificator intern, pastrat (nu e text liber)
RE_COD = re.compile(r'^[A-Z][A-Z_]{1,40}$')
RE_ISO = re.compile(r'^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,6})?Z$')


def _cod_din(text):
    """Eticheta de cod de la inceputul unui text („IDENTITATE: …” -> „IDENTITATE”, „NESALVAT: …” -> „NESALVAT”) sau None."""
    if not isinstance(text, str): return None
    c = text.split(':', 1)[0].strip()
    return c if RE_COD.match(c) else None


def filtreaza_linie(linie):
    """O linie a colectorului -> dict cu DOAR numere (int), booleene, coduri MAJUSCULE (cont, progres, eroare -> eticheta) si ora trecerii; None daca nu e
    un obiect JSON. Orice alt text (mesaje de eroare, nume, texte) e aruncat: in jurnal nu ajunge nimic in afara numaratorilor."""
    try: o = json.loads(linie)
    except (ValueError, TypeError): return None
    if not isinstance(o, dict): return None
    out = {}
    for k, v in o.items():
        if not (isinstance(k, str) and re.fullmatch(r'[a-z_]{1,40}', k)): continue
        if isinstance(v, bool): out[k] = v
        elif isinstance(v, int): out[k] = v
        elif k == 'cont' and v in ('owner', 'asistent'): out[k] = v
        elif k == 'trecere' and isinstance(v, str) and RE_ISO.match(v): out[k] = v
        elif k in ('progres', 'eroare', 'eroare_recitire', 'cod', 'lista_alba', 'lacate_expirate', 'inchidere_detalii', 'tab', 'motiv') and _cod_din(v): out[k] = _cod_din(v)
        elif k == 'apasari' and isinstance(v, dict):
            out[k] = {a: b for a, b in v.items() if isinstance(a, str) and re.fullmatch(r'[a-z_]{1,40}', a) and isinstance(b, int) and not isinstance(b, bool)}
    return out


def mediu_colector(sursa, lacat_dir=LACAT_TAB_DIR, manual=MANUAL):
    """Mediul colectorului, construit de la zero: doar variabilele de sistem necesare (Windows, profilul pentru pgpass / Playwright) + configurarea WA.
    Fara PYTHON*, NODE_OPTIONS, PG*, WA_CDP_OWNER sau alte chei mostenite. lacat_dir / manual = alte cai doar din teste."""
    pastrate = ('SystemRoot', 'SystemDrive', 'WINDIR', 'TEMP', 'TMP', 'USERPROFILE', 'APPDATA', 'LOCALAPPDATA', 'HOMEDRIVE', 'HOMEPATH', 'USERNAME',
                'USERDOMAIN', 'COMPUTERNAME', 'ProgramData', 'ProgramFiles', 'ProgramFiles(x86)', 'ProgramW6432', 'CommonProgramFiles',
                'NUMBER_OF_PROCESSORS', 'PROCESSOR_ARCHITECTURE', 'PATHEXT', 'ComSpec')
    m = {k: sursa[k] for k in pastrate if k in sursa}
    sist = os.path.join(sursa.get('SystemRoot', r'C:\Windows'), 'System32')
    m['PATH'] = sist + ';' + sursa.get('SystemRoot', r'C:\Windows')
    m.update({'WA_DB_DSN': DSN, 'WA_PSQL': PSQL, 'WA_CDP_ASISTENT': PORT_CDP, 'WA_LACAT_TAB_DIR': lacat_dir,
             'WA_MANUAL_FISIER': manual})   # colectorul cedeaza singur intre conversatii daca incepe lucrul manual
    return m


def mediu_arhiva(sursa, lacat_dir=LACAT_TAB_DIR, manual=MANUAL):
    """Mediul arhivei: ca al colectorului, FARA conexiunea la BD (arhiva nu atinge baza de date)."""
    m = mediu_colector(sursa, lacat_dir, manual)
    for k in ('WA_DB_DSN', 'WA_PSQL'): m.pop(k, None)
    return m


def comanda_colector(cod):
    return [PYTHON, '-I', '-B', '-X', 'utf8', os.path.join(str(cod), *COLECTOR.split('/'))] + ARGUMENTE


def comanda_arhiva(cod, slot, stare_dir, grupuri=GRUPURI_ARHIVA, iesire=IESIRE_ARHIVA):
    return [PYTHON, '-I', '-B', '-X', 'utf8', os.path.join(str(cod), *ARHIVA.split('/')), '--grupuri', str(grupuri), '--iesire', str(iesire),
            '--stare', str(stare_dir), '--slot', slot, '--asteptare-tab', str(ASTEPTARE_TAB_ARHIVA_S)]


def fisier_jurnal(dosar, acum_local):
    return os.path.join(str(dosar), acum_local.strftime('wa_colector_%Y%m.log'))


def jurnale_de_sters(nume, pastreaza=PASTREAZA_LUNI):
    """Din numele unui dosar de jurnal: fisierele wa_colector_AAAALL.log mai vechi decat ultimele `pastreaza` (ordinea = luna din nume)."""
    j = sorted(n for n in nume if re.fullmatch(r'wa_colector_\d{6}\.log', n))
    return j[:-pastreaza] if len(j) > pastreaza else []


def interpreteaza_enumerarea(cod, iesire, erori):
    """Rezultatul enumerarii: numarul DOAR daca PowerShell a iesit cu 0, stderr e gol si iesirea e EXACT „NUMAR=<n>” (si nu „EROARE”); altfel None
    (jak r4-r1 P1-1: o eroare ne-terminanta a Get-CimInstance nu poate deveni „zero procese”)."""
    if cod != 0 or (erori or '').strip(): return None
    m = re.fullmatch(r'NUMAR=([0-9]+)', (iesire or '').strip())
    return int(m.group(1)) if m else None


def numara_unelte_wa(exclus, clasa='Win32_Process'):
    """Numarul proceselor python vizibile (alt pid decat `exclus`) cu o unealta WhatsApp in linia de comanda; None = enumerarea a esuat. PowerShell cu
    $ErrorActionPreference = 'Stop' + -ErrorAction Stop + try/catch: orice eroare (si cele ne-terminante) iese pe stderr cu cod 1, fara linia NUMAR.
    clasa = doar pentru teste (o clasa CIM inexistenta = calea de eroare reala). Procesele fara linie de comanda vizibila NU se vad: risc rezidual."""
    import subprocess
    if not re.fullmatch(r'[A-Za-z0-9_]{1,64}', clasa): return None
    ps_exe = os.path.join(os.environ.get('SystemRoot', r'C:\Windows'), 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')
    ps = ("$ErrorActionPreference = 'Stop'; [Console]::OutputEncoding = [Text.Encoding]::UTF8; try { $p = @(Get-CimInstance -ClassName " + clasa + " -ErrorAction Stop); "
          "$n = @($p | Where-Object { $_.Name -match '^pythonw?(3(\\.[0-9]+)?)?\\.exe$' -and $_.ProcessId -ne " + str(int(exclus)) + " -and $_.CommandLine -match '" + RE_UNELTE_WA + "' }).Count; "
          "'NUMAR=' + $n } catch { [Console]::Error.WriteLine('EROARE ' + $_.Exception.GetType().Name); exit 1 }")
    try:
        r = subprocess.run([ps_exe, '-NoProfile', '-NonInteractive', '-Command', ps], capture_output=True, text=True, encoding='utf-8', errors='replace',
                           timeout=90, creationflags=0x08000000, stdin=subprocess.DEVNULL)
    except (OSError, subprocess.SubprocessError):
        return None
    return interpreteaza_enumerarea(r.returncode, r.stdout, r.stderr)


def lacat_al_copilului(continut, pid, unealta='wa_colector'):
    """Fisierul lacatului tab-ului e al copilului DOAR daca e JSON cu pid-ul lui si unealta pornita („wa_colector” / „wa_arhiva”; forma wa_jurnal.LacatTab)."""
    try: o = json.loads(continut)
    except (ValueError, TypeError): return False
    return isinstance(o, dict) and o.get('pid') == pid and not isinstance(o.get('pid'), bool) and o.get('unealta') == unealta


def scrie_stare_arhiva(cale, slot, incercari, reusita):
    """RADACINA\\arhiva.json scris ATOMIC (temporar + fsync + os.replace); OSError se propaga (apelantul nu porneste arhiva fara incercarea pretinsa)."""
    tmp = str(cale) + '.%d.tmp' % os.getpid()
    try:
        with open(tmp, 'w', encoding='utf-8') as f:
            f.write(json.dumps({'slot': slot, 'incercari': incercari, 'reusita': bool(reusita)})); f.flush(); os.fsync(f.fileno())
        os.replace(tmp, str(cale))
    finally:
        if os.path.exists(tmp):
            try: os.unlink(tmp)
            except OSError: pass


def elibereaza_lacat_atomic(cale, pid, unealta='wa_colector'):
    """Sterge lacatul tab-ului lasat de copil (jak r4-r1 P2-3: fara fereastra intre verificare si stergere): UN singur handle deschis EXCLUSIV (share 0:
    nimeni nu-l poate citi / inlocui / sterge cat e deschis; fara urmarirea legaturilor), continutul citit prin el, verificat (pid-ul copilului + unealta
    wa_colector), apoi marcat pentru stergere pe ACELASI handle (FileDispositionInfo) si sters la inchidere. Intoarce mesajul pentru jurnal sau None (lipsa)."""
    import ctypes
    from ctypes import wintypes
    k32 = ctypes.WinDLL('kernel32', use_last_error=True)
    k32.CreateFileW.restype = wintypes.HANDLE
    k32.CreateFileW.argtypes = [wintypes.LPCWSTR, wintypes.DWORD, wintypes.DWORD, ctypes.c_void_p, wintypes.DWORD, wintypes.DWORD, wintypes.HANDLE]
    k32.ReadFile.restype = wintypes.BOOL
    k32.ReadFile.argtypes = [wintypes.HANDLE, ctypes.c_void_p, wintypes.DWORD, ctypes.POINTER(wintypes.DWORD), ctypes.c_void_p]
    k32.SetFileInformationByHandle.restype = wintypes.BOOL
    k32.SetFileInformationByHandle.argtypes = [wintypes.HANDLE, ctypes.c_int, ctypes.c_void_p, wintypes.DWORD]
    k32.CloseHandle.restype = wintypes.BOOL
    k32.CloseHandle.argtypes = [wintypes.HANDLE]
    # GENERIC_READ | DELETE, share 0, OPEN_EXISTING, FILE_FLAG_OPEN_REPARSE_POINT (o legatura nu e urmata: se deschide legatura insasi)
    h = k32.CreateFileW(str(cale), 0x80000000 | 0x00010000, 0, None, 3, 0x00200000, None)
    if h is None or h == ctypes.c_void_p(-1).value:
        e = ctypes.get_last_error()
        if e in (2, 3): return None                                      # nu exista
        return f'lacatul tab-ului nu a putut fi deschis exclusiv (cod {e}) - ramane'
    try:
        buf = ctypes.create_string_buffer(4096); citit = wintypes.DWORD(0)
        if not k32.ReadFile(h, buf, 4096, ctypes.byref(citit), None): return 'lacatul tab-ului ilizibil - ramane'
        if not lacat_al_copilului(buf.raw[:citit.value].decode('utf-8', 'replace'), pid, unealta): return 'lacatul tab-ului e al altui proces - ramane'

        class _DISPOZITIE(ctypes.Structure):
            _fields_ = [('DeleteFile', wintypes.BOOLEAN)]
        d = _DISPOZITIE(True)
        if not k32.SetFileInformationByHandle(h, 4, ctypes.byref(d), ctypes.sizeof(d)):   # 4 = FileDispositionInfo
            return f'lacatul tab-ului nu a putut fi sters (cod {ctypes.get_last_error()}) - ramane'
        return 'lacatul tab-ului lasat de ' + ('arhiva' if unealta == 'wa_arhiva' else 'colector') + ' a fost eliberat'
    finally:
        k32.CloseHandle(h)


# ----------------------------------------------------------------------------------------------------------------- pornirea (Windows)
def _principal(argv=None, ceas=None, cai=None, limita_s=LIMITA_S):
    """argv / ceas / cai / limita_s: doar pentru teste (din cod, nu din mediu sau linia de comanda); Task Scheduler ruleaza fara argumente."""
    import ctypes, hashlib, msvcrt, pathlib, subprocess
    from ctypes import wintypes

    argv = sys.argv[1:] if argv is None else argv
    proba = '--proba' in argv
    ceas = ceas or (lambda: datetime.datetime.now(UTC))
    cai = dict(cai or {})
    RADACINA = pathlib.Path(cai.get('radacina') or os.path.dirname(os.path.abspath(__file__)))
    COD = RADACINA / 'cod'
    JURNAL = RADACINA / 'jurnal'
    manual, lacat_dir = cai.get('manual', MANUAL), cai.get('lacat_dir', LACAT_TAB_DIR)
    python, git = cai.get('python', PYTHON), cai.get('git', GIT)
    WHOAMI = os.path.join(os.environ.get('SystemRoot', r'C:\Windows'), 'System32', 'whoami.exe')
    GIT_SIGUR = [git, '-c', 'core.fsmonitor=false', '-c', 'core.untrackedCache=false', '-C', str(COD)]
    FARA_FEREASTRA = 0x08000000  # CREATE_NO_WINDOW
    SID_PERMISE_FIX = {'SY', 'BA', 'S-1-5-18', 'S-1-5-32-544'}
    MASCA_SCRIERE = 0x2 | 0x4 | 0x10 | 0x40 | 0x100 | 0x10000 | 0x40000 | 0x80000 | 0x10000000 | 0x40000000 | 0x02000000 | 0x01000000
    MASCA_PARINTE = 0x40 | 0x40000 | 0x80000 | 0x10000000
    DREPT_SDDL = {'GA': 0x10000000, 'GR': 0x80000000, 'GW': 0x40000000, 'GX': 0x20000000, 'RC': 0x20000, 'SD': 0x10000, 'WD': 0x40000,
                  'WO': 0x80000, 'CC': 0x1, 'DC': 0x2, 'LC': 0x4, 'SW': 0x8, 'RP': 0x10, 'WP': 0x20, 'DT': 0x40, 'LO': 0x80,
                  'CR': 0x100, 'FA': 0x1F01FF, 'FR': 0x120089, 'FW': 0x120116, 'FX': 0x1200A0}

    def spune(mesaj):
        if proba: print(mesaj)

    def jurnal(mesaj):
        try:
            JURNAL.mkdir(exist_ok=True)
            with open(fisier_jurnal(JURNAL, datetime.datetime.now()), 'a', encoding='utf-8') as f:
                f.write(time.strftime('%Y-%m-%dT%H:%M:%S ') + mesaj + '\n')
        except OSError:
            pass

    # 1-3: iesiri ieftine, inainte de orice proces
    if (RADACINA / 'OPRIT').exists():
        spune('OPRIT exista - colectorul nu porneste'); return
    acum = ceas()
    fereastra = in_fereastra(acum)
    if not fereastra and not proba: return
    activ, motiv_manual = manual_activ(manual, acum.timestamp())
    if activ and not proba:
        jurnal(f'amanat: {motiv_manual}'); return

    # 4: o singura instanta
    try:
        lacat = open(RADACINA / 'lansator.lock', 'a+')
        lacat.seek(0)
        msvcrt.locking(lacat.fileno(), msvcrt.LK_NBLCK, 1)
    except OSError:
        spune('alta rulare e in curs'); return

    # 5: Job Object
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
    k32.QueryInformationJobObject.restype = wintypes.BOOL
    k32.QueryInformationJobObject.argtypes = [wintypes.HANDLE, ctypes.c_int, ctypes.c_void_p, wintypes.DWORD, ctypes.c_void_p]
    k32.AssignProcessToJobObject.restype = wintypes.BOOL
    k32.AssignProcessToJobObject.argtypes = [wintypes.HANDLE, wintypes.HANDLE]
    k32.IsProcessInJob.restype = wintypes.BOOL
    k32.IsProcessInJob.argtypes = [wintypes.HANDLE, wintypes.HANDLE, ctypes.POINTER(wintypes.BOOL)]
    k32.OpenProcess.restype = wintypes.HANDLE
    k32.OpenProcess.argtypes = [wintypes.DWORD, wintypes.BOOL, wintypes.DWORD]
    k32.TerminateProcess.restype = wintypes.BOOL
    k32.TerminateProcess.argtypes = [wintypes.HANDLE, wintypes.UINT]
    k32.WaitForSingleObject.restype = wintypes.DWORD
    k32.WaitForSingleObject.argtypes = [wintypes.HANDLE, wintypes.DWORD]
    k32.CloseHandle.restype = wintypes.BOOL
    k32.CloseHandle.argtypes = [wintypes.HANDLE]
    k32.GetCurrentProcess.restype = wintypes.HANDLE
    k32.LocalFree.restype = ctypes.c_void_p
    k32.LocalFree.argtypes = [ctypes.c_void_p]

    def intra_in_job():
        h = k32.CreateJobObjectW(None, None)
        if not h: raise OSError('CreateJobObject a esuat (%d)' % ctypes.get_last_error())
        info = _EXT()
        info.BasicLimitInformation.LimitFlags = 0x2000  # JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE (fara BREAKAWAY)
        if not k32.SetInformationJobObject(h, 9, ctypes.byref(info), ctypes.sizeof(info)):
            raise OSError('SetInformationJobObject a esuat (%d)' % ctypes.get_last_error())
        if not k32.AssignProcessToJobObject(h, k32.GetCurrentProcess()):
            raise OSError('lansatorul nu a putut intra in job (%d) - nu pornesc nimic fara supraveghere' % ctypes.get_last_error())
        return h  # ramane deschis cat traieste lansatorul

    def procese_din_job(job):
        n = 256

        class _LISTA(ctypes.Structure):
            _fields_ = [('NumberOfAssignedProcesses', wintypes.DWORD), ('NumberOfProcessIdsInList', wintypes.DWORD),
                        ('ProcessIdList', ctypes.c_size_t * n)]
        lst = _LISTA()
        if not k32.QueryInformationJobObject(job, 3, ctypes.byref(lst), ctypes.sizeof(lst), None):  # 3 = JobObjectBasicProcessIdList
            raise OSError('QueryInformationJobObject a esuat (%d)' % ctypes.get_last_error())
        return [int(lst.ProcessIdList[i]) for i in range(lst.NumberOfProcessIdsInList)]

    def opreste_restul_jobului(job):
        """Opreste toate procesele din job in afara lansatorului (fiecare verificat ca e in job - un pid refolosit de alt proces nu e); True = au disparut."""
        eu = os.getpid()
        for _ in range(5):
            altele = [p for p in procese_din_job(job) if p != eu]
            if not altele: return True
            for pid in altele:
                h = k32.OpenProcess(0x0001 | 0x00100000 | 0x1000, False, pid)  # TERMINATE | SYNCHRONIZE | QUERY_LIMITED_INFORMATION
                if not h: continue
                try:
                    in_job = wintypes.BOOL(False)
                    if k32.IsProcessInJob(h, job, ctypes.byref(in_job)) and in_job.value:
                        k32.TerminateProcess(h, 1)
                        k32.WaitForSingleObject(h, 10000)
                finally:
                    k32.CloseHandle(h)
            time.sleep(0.5)
        return not [p for p in procese_din_job(job) if p != eu]

    adv = ctypes.WinDLL('advapi32', use_last_error=True)
    adv.GetNamedSecurityInfoW.restype = wintypes.DWORD
    adv.GetNamedSecurityInfoW.argtypes = [wintypes.LPCWSTR, ctypes.c_int, wintypes.DWORD, ctypes.c_void_p, ctypes.c_void_p,
                                          ctypes.c_void_p, ctypes.c_void_p, ctypes.POINTER(ctypes.c_void_p)]
    adv.ConvertSecurityDescriptorToStringSecurityDescriptorW.restype = wintypes.BOOL
    adv.ConvertSecurityDescriptorToStringSecurityDescriptorW.argtypes = [ctypes.c_void_p, wintypes.DWORD, wintypes.DWORD,
                                                                          ctypes.POINTER(wintypes.LPWSTR), ctypes.POINTER(wintypes.ULONG)]

    def sddl(cale):
        sd = ctypes.c_void_p()
        rc = adv.GetNamedSecurityInfoW(str(cale), 1, 0x1 | 0x4, None, None, None, None, ctypes.byref(sd))  # SE_FILE_OBJECT; OWNER | DACL
        if rc != 0: raise ValueError(f'nu pot citi drepturile pe {cale} ({rc})')
        try:
            s, n = wintypes.LPWSTR(), wintypes.ULONG()
            if not adv.ConvertSecurityDescriptorToStringSecurityDescriptorW(sd, 1, 0x1 | 0x4, ctypes.byref(s), ctypes.byref(n)):
                raise ValueError(f'nu pot converti drepturile pe {cale} ({ctypes.get_last_error()})')
            try: return s.value
            finally: k32.LocalFree(s)
        finally:
            k32.LocalFree(sd)

    def masca(drepturi):
        if re.fullmatch(r'0[xX][0-9a-fA-F]+', drepturi): return int(drepturi, 16)
        if len(drepturi) % 2: return 0xFFFFFFFF
        m = 0
        for i in range(0, len(drepturi), 2): m |= DREPT_SDDL.get(drepturi[i:i + 2].upper(), 0xFFFFFFFF)  # cod necunoscut = scriere (fail-closed)
        return m

    def sid_curent():
        r = subprocess.run([WHOAMI, '/user', '/fo', 'csv', '/nh'], capture_output=True, text=True, timeout=60, creationflags=FARA_FEREASTRA, stdin=subprocess.DEVNULL)
        m = re.search(r'"(S-1-5-21-[0-9-]+)"', r.stdout or '')
        if r.returncode != 0 or not m: raise ValueError('nu pot afla SID-ul contului curent')
        return m.group(1)

    def drepturi_stricte(cale, permise, masca_interzisa, verifica_proprietar=True):
        s = sddl(cale)
        if verifica_proprietar:
            m = re.match(r'O:([^:]+?)(?=[DGS]:|$)', s)
            if not m or m.group(1) not in permise: raise ValueError(f'proprietar nepermis pe {cale} - refuz')
        d = re.search(r'D:([^(]*)(.*?)(?=S:|$)', s)
        if not d: raise ValueError(f'fara DACL pe {cale} (acces total) - refuz')
        if 'NO_ACCESS_CONTROL' in d.group(1): raise ValueError(f'DACL nul pe {cale} - refuz')
        for tip, steaguri, drepturi, _, _, sid in re.findall(r'\(([^;()]*);([^;()]*);([^;()]*);([^;()]*);([^;()]*);([^;()]*)(?:;[^()]*)?\)', d.group(2)):
            if tip.upper() in ('D', 'OD', 'XD'): continue
            if sid in permise or (sid in ('CO', 'S-1-3-0') and 'IO' in steaguri.upper()): continue
            if masca(drepturi) & masca_interzisa:
                raise ValueError(f'drept de scriere pentru {sid} pe {cale} - refuz (doar SYSTEM, Administrators si contul serverului)')

    def fara_legatura(cale):
        if cale.is_symlink() or (os.lstat(cale).st_file_attributes & 0x400):
            raise ValueError(f'legatura / junction pe cale: {cale} - refuz')

    def perimetru():
        permise = SID_PERMISE_FIX | {sid_curent()}
        for a in reversed(RADACINA.parents):
            if a.parent != a: fara_legatura(a)
        drepturi_stricte(RADACINA.parent, permise, MASCA_PARINTE, verifica_proprietar=False)
        obiecte = [RADACINA, RADACINA / 'lansator.py', COD, COD / '.git', COD / '.git' / 'config', COD / '.git' / 'HEAD', COD / '.git' / 'objects',
                   COD / 'scripts', COD / 'scripts' / 'wa']
        if (COD / '.git' / 'packed-refs').exists(): obiecte.append(COD / '.git' / 'packed-refs')
        for baza in (COD / '.git' / 'refs', COD / 'scripts' / 'wa'):
            obiecte.append(baza)
            for r, dosare, fisiere in os.walk(baza, followlinks=False):
                obiecte.extend(pathlib.Path(r) / n for n in dosare + fisiere)
        for o in obiecte:
            fara_legatura(o)
            drepturi_stricte(o, permise, MASCA_SCRIERE)

    def git_(*arg):
        r = subprocess.run(GIT_SIGUR + list(arg), capture_output=True, timeout=120, creationflags=FARA_FEREASTRA, stdin=subprocess.DEVNULL)
        return r.returncode, r.stdout

    def blob_sha1(date):
        return hashlib.sha1(b'blob %d\0' % len(date) + date).hexdigest()

    def cod_verificat():
        rc, head = git_('rev-parse', '--verify', 'HEAD^{commit}')
        head = head.decode('ascii', 'replace').strip()
        if rc != 0 or not re.fullmatch(r'[0-9a-f]{40}', head): raise ValueError('dosarul cod nu are un commit valid')
        rc, _ = git_('merge-base', '--is-ancestor', head, 'refs/remotes/origin/main')
        if rc != 0: raise ValueError(f'commit-ul {head[:12]} nu e continut in origin/main - refuz')
        rc, arbore = git_('ls-tree', '-r', '-z', '--full-tree', head)
        if rc != 0: raise ValueError('ls-tree a esuat pe dosarul cod')
        asteptat = {}
        for intrare in arbore.split(b'\0'):
            if not intrare: continue
            meta, cale = intrare.split(b'\t', 1)
            mod, tip, sha = meta.split(b' ')
            cale = cale.decode('utf-8')
            if cale.startswith(DOSAR_COD):
                if tip != b'blob' or mod not in (b'100644', b'100755'): raise ValueError(f'{cale}: tip neasteptat in commit ({mod.decode()} {tip.decode()})')
                asteptat[cale] = sha.decode('ascii')
        if COLECTOR not in asteptat: raise ValueError('commit-ul nu contine colectorul')
        pe_disc = set()
        for radacina, dosare, fisiere in os.walk(COD / DOSAR_COD, followlinks=False):
            for nume in dosare + fisiere:
                p = pathlib.Path(radacina) / nume
                if p.is_symlink() or (os.lstat(p).st_file_attributes & 0x400): raise ValueError(f'legatura / junction in cod: {p.relative_to(COD).as_posix()} - refuz')
            for nume in fisiere: pe_disc.add((pathlib.Path(radacina) / nume).relative_to(COD).as_posix())
            for nume in dosare:  # un dosar in plus (ex. __pycache__) = refuz, chiar gol
                rel = (pathlib.Path(radacina) / nume).relative_to(COD).as_posix() + '/'
                if not any(c.startswith(rel) for c in asteptat): raise ValueError(f'dosar in plus fata de commit: {rel} - refuz')
        in_plus = pe_disc - set(asteptat)
        if in_plus: raise ValueError(f'fisiere in plus fata de commit: {sorted(in_plus)[:5]} - refuz')
        for cale, sha in asteptat.items():
            p = COD / cale
            if not p.is_file() or blob_sha1(p.read_bytes()) != sha: raise ValueError(f'{cale} difera de commit (byte cu byte) - refuz')
        return head[:12]

    def motiv_de_oprire():
        """Reverificarea IMEDIAT inainte de pornire (jak r4-r1 P1-2: OPRIT / ora / lucrul manual / lacatul pot aparea in timpul verificarilor lungi):
        motivul pentru care NU se porneste, sau None."""
        if (RADACINA / 'OPRIT').exists(): return 'OPRIT aparut in timpul verificarilor'
        t = ceas()
        if not in_fereastra(t): return 'fereastra 07-22 s-a inchis in timpul verificarilor'
        a, m = manual_activ(manual, t.timestamp())
        if a: return m
        o, m = lacat_tab_ocupat(lacat_dir)
        return m if o else None

    try:
        try:
            nume = os.listdir(JURNAL)
            for n in jurnale_de_sters(nume): os.unlink(JURNAL / n)
        except OSError:
            pass
        job = intra_in_job()  # INAINTEA oricarui proces copil
        if not (COD / COLECTOR).is_file(): raise ValueError('lipseste cod\\scripts\\wa\\wa_colector.py')
        perimetru()
        commit = cod_verificat()
        for cale, ce in ((python, 'python'), (PSQL, 'psql')):
            if not os.path.isfile(cale): raise ValueError(f'lipseste {ce}')
    except (ValueError, OSError, subprocess.SubprocessError) as e:
        jurnal('nu pornesc: ' + str(e)[:300])
        spune('REFUZ: ' + str(e))
        return
    ocupat, motiv_tab = lacat_tab_ocupat(lacat_dir)
    if not ocupat:
        n = cai['unelte_wa_active']() if 'unelte_wa_active' in cai else numara_unelte_wa(os.getpid())
        if n is None: ocupat, motiv_tab = True, 'enumerarea proceselor a esuat'
        elif n: ocupat, motiv_tab = True, f'{n} unelte WhatsApp in lucru'
    # 13: arhiva grupurilor (doar daca e in commit-ul verificat: cod_verificat a comparat TOT dosarul scripts/wa cu arborele lui)
    STARE_ARHIVA = RADACINA / 'arhiva.json'
    are_arhiva = (COD / ARHIVA).is_file()

    def text_stare_arhiva():
        try: return STARE_ARHIVA.read_text(encoding='utf-8')
        except (OSError, ValueError): return ''        # lipsa / ilizibila / UTF-8 invalid (jak r1 P2-2) = scadenta (arhiva_scadenta); se rescrie la pornire
    if proba:
        sc = arhiva_scadenta(ceas(), text_stare_arhiva()) if are_arhiva else None
        txt_arhiva = 'lipsa din cod' if sc is None else (f'scadenta (slot {sc[1]}, incercari {sc[2]})' if sc[0] else f'la zi (slot {sc[1]})')
        # motivele separate (jak r4-r1 P2-4: motivul lucrului manual nu mai e suprascris de cel al tab-ului)
        print(f'OK: in job, perimetru strict, cod {commit} identic byte cu byte cu commit-ul din main; fereastra {"deschisa" if fereastra else "inchisa"}; '
              f'lucru manual {"DA (" + str(motiv_manual) + ")" if activ else "nu"}; tab {"ocupat: " + str(motiv_tab) if ocupat else "liber"}; arhiva {txt_arhiva}; '
              'colectorul NU a fost pornit (--proba)')
        return
    if ocupat:
        jurnal(f'amanat: {motiv_tab}'); return
    motiv = motiv_de_oprire()
    if motiv:
        jurnal(f'amanat: {motiv}'); return

    arhiva = None                                      # (slot, incercarea) cand porneste arhiva in locul colectorului
    if are_arhiva:
        scad, slot, inc = arhiva_scadenta(ceas(), text_stare_arhiva())
        if scad:
            try:
                scrie_stare_arhiva(STARE_ARHIVA, slot, inc + 1, False)      # incercarea pretinsa INAINTE de pornire
                arhiva = (slot, inc + 1)
            except OSError as e:
                jurnal(f'arhiva: starea nu a putut fi scrisa ({type(e).__name__}) - pornesc colectorul')
    if arhiva:
        jurnal(f'pornesc arhiva grupurilor (cod {commit}, slot {arhiva[0]}, incercarea {arhiva[1]} din {INCERCARI_ARHIVA})')
        cmd = comanda_arhiva(COD, arhiva[0], RADACINA / 'arhiva', cai.get('grupuri', GRUPURI_ARHIVA), cai.get('iesire_arhiva', IESIRE_ARHIVA))
        mediu, unealta, eticheta, nume_copil = mediu_arhiva(os.environ, lacat_dir, manual), 'wa_arhiva', 'arhiva', 'arhiva'
    else:
        jurnal(f'pornesc colectorul (cod {commit})')
        cmd = comanda_colector(COD)
        mediu, unealta, eticheta, nume_copil = mediu_colector(os.environ, lacat_dir, manual), 'wa_colector', 'colector', 'colectorul'
    cmd[0] = python
    p = subprocess.Popen(cmd, cwd=str(COD), env=mediu, stdin=subprocess.DEVNULL, stdout=subprocess.PIPE,
                         stderr=subprocess.PIPE, creationflags=FARA_FEREASTRA)  # intra in job la creare (mostenit)
    depasit = False
    iesire = erori = b''
    try:
        iesire, erori = p.communicate(timeout=limita_s)
    except subprocess.TimeoutExpired:
        depasit = True
        jurnal(f'limita de {limita_s} s depasita: opresc {nume_copil} si driverul browserului')
    # dupa iesirea copilului (sau la limita): tot ce a ramas in job (colectorul, driverul Playwright) se opreste, apoi jobul e RECITIT — lacatul tab-ului
    # se poate elibera doar daca in job nu mai ruleaza nimic in afara lansatorului (verificarea e separata de oprire: o oprire incompleta nu elibereaza)
    try:
        opreste_restul_jobului(job)
        ramase = [x for x in procese_din_job(job) if x != os.getpid()]
    except OSError:
        ramase = None
    if depasit:
        try: iesire, erori = p.communicate(timeout=30)
        except (subprocess.TimeoutExpired, ValueError, OSError): pass
    linii = (iesire or b'').decode('utf-8', 'replace').splitlines()
    ignorate = 0
    for l in linii:
        f = filtreaza_linie(l)
        if f is None: ignorate += 1; continue
        jurnal(eticheta + ': ' + json.dumps(f, ensure_ascii=True, sort_keys=True))
    n_err = len((erori or b'').decode('utf-8', 'replace').splitlines())
    jurnal(f'{nume_copil} a iesit cu codul {p.returncode}' + (' (oprit la limita)' if depasit else '') + (f'; {ignorate} linii nefiltrabile' if ignorate else '')
           + (f'; {n_err} linii pe stderr' if n_err else ''))
    if arhiva:
        # reusita = arhiva a citit toate grupurile (0) sau le-a citit cu goluri semnalate (4); altfel se reia la pornirile urmatoare (cel mult INCERCARI_ARHIVA)
        reusita = not depasit and p.returncode in (0, 4)
        try: scrie_stare_arhiva(STARE_ARHIVA, arhiva[0], arhiva[1], reusita)
        except OSError as e: jurnal(f'arhiva: starea finala nu a putut fi scrisa ({type(e).__name__})')
        jurnal(f'arhiva: {"reusita" if reusita else "nereusita"} (slot {arhiva[0]}, incercarea {arhiva[1]} din {INCERCARI_ARHIVA})')
    if ramase is None or ramase or p.poll() is None:
        jurnal(f'ATENTIE: {"jobul ilizibil" if ramase is None else str(len(ramase)) + " procese ale colectorului inca ruleaza"}; lacatul tab-ului ramane (verificare umana)')
        return
    if depasit: time.sleep(DECANTARE_S)          # o comanda CDP deja primita de browser se termina inainte ca alta unealta sa ia tab-ul
    r = elibereaza_lacat_atomic(os.path.join(lacat_dir, f'wa_tab_{CONT}.lock'), p.pid, unealta)
    if r: jurnal(r + ' (0 procese ramase in job)')


if __name__ == '__main__':
    try:
        _principal()
    except BaseException as e:  # iesire 0 mereu; jobul (daca exista) opreste orice copil cand procesul se inchide
        try:
            d = os.path.join(os.path.dirname(os.path.abspath(sys.argv[0])), 'jurnal')
            os.makedirs(d, exist_ok=True)
            with open(os.path.join(d, time.strftime('wa_colector_%Y%m.log')), 'a', encoding='utf-8') as f:
                f.write(time.strftime('%Y-%m-%dT%H:%M:%S ') + f'eroare neprevazuta: {type(e).__name__}\n')
        except BaseException:
            pass
    sys.exit(0)
