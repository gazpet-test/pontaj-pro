# Lansatorul workerului „grafic automat” (Ofertare, etapa 2) pe serverul AI — rulat de Task Scheduler prin scripts/server/task_nou.sh:
#   "C:\Program Files\Python313\pythonw.exe" -I -B C:\ProgramData\Gazpet\grafic-automat\lansator.py      (la 2 minute)
# Copia de pe server trebuie să fie identică byte cu byte cu acest fișier din origin/main (task_nou.sh refuză altfel).
#
# La fiecare rulare: o singură preluare din coadă (node main.mjs --o-data), apoi iese. Coada goală = ieșire imediată, fără apel AI.
#   - RADACINA = dosarul lansatorului (C:\ProgramData\Gazpet\grafic-automat, ACL strict); codul = RADACINA\cod (clonă git a repo-ului,
#     fixată pe un commit din main; se actualizează doar printr-un pas deliberat, nu de lansator);
#   - oprire de urgență: fișierul RADACINA\OPRIT (orice conținut) → nu pornește nimic;
#   - o singură instanță (lacăt pe fișier, eliberat automat la moartea procesului) — dublează setarea IgnoreNew a task-ului;
#   - codul trebuie să fie curat (git status fără modificări la fișierele urmărite), altfel refuză;
#   - secretele se citesc din C:\Users\Gazpet-Ai\.secrete (GRAFIC_WORKER_SECRET, cheia API dedicată) și trec DOAR în mediul procesului
#     node; nu se scriu în jurnal, în argumente sau pe disc;
#   - mediul procesului node e construit de la zero (fără variabilele contului, deci fără alte chei API moștenite);
#   - limită de timp: 45 de minute, apoi se oprește tot arborele de procese (preluarea expiră în BD; un apel AI în zbor = cost necunoscut,
#     fără reîncercare plătită automată — regula workerului);
#   - jurnal lunar: RADACINA\jurnal\grafic_AAAALL.log (ieșirea workerului, care nu conține secrete).
#   python lansator.py --proba   verifică tot (dosare, cod curat, secrete prezente și în format) și NU pornește workerul.
import msvcrt, os, pathlib, re, subprocess, sys, time

RADACINA = pathlib.Path(os.path.abspath(sys.argv[0])).parent
COD = RADACINA / 'cod'
WORKER = COD / 'worker' / 'grafic-automat' / 'main.mjs'
JURNAL = RADACINA / 'jurnal'
SECRETE = pathlib.Path(r'C:\Users\Gazpet-Ai\.secrete')
NODE = r'C:\Program Files\nodejs\node.exe'
GIT = r'C:\Program Files\Git\cmd\git.exe'
URL = 'https://dxczwkbciseqniprspcu.supabase.co'
CHEIE_PUBLICA = 'sb_publishable_s2KdYbRDiSsl3BUxBSiqqw_TWnbR7gH'  # cheia publică a proiectului (aceeași ca în aplicația web), nu un secret
LIMITA_S = 45 * 60
FARA_FEREASTRA = 0x08000000  # CREATE_NO_WINDOW


def jurnal(mesaj):
    JURNAL.mkdir(exist_ok=True)
    with open(JURNAL / time.strftime('grafic_%Y%m.log'), 'a', encoding='utf-8') as f:
        f.write(time.strftime('%Y-%m-%dT%H:%M:%S ') + 'lansator: ' + mesaj + '\n')


def citeste(nume, tipar):
    p = SECRETE / nume
    if not p.is_file():
        raise ValueError(f'lipsește fișierul {nume}')
    v = p.read_text(encoding='utf-8').strip()
    if not re.fullmatch(tipar, v):
        raise ValueError(f'{nume} nu are formatul așteptat (valoarea nu se afișează)')
    return v


def cod_curat():
    r = subprocess.run([GIT, '-C', str(COD), 'status', '--porcelain', '--untracked-files=no'], capture_output=True, text=True,
                       timeout=60, creationflags=FARA_FEREASTRA)
    if r.returncode != 0:
        raise ValueError('git status a eșuat pe dosarul cod')
    if r.stdout.strip():
        raise ValueError('dosarul cod are modificări locale — refuz (se reface din main)')
    h = subprocess.run([GIT, '-C', str(COD), 'rev-parse', 'HEAD'], capture_output=True, text=True, timeout=60, creationflags=FARA_FEREASTRA)
    return h.stdout.strip()[:12]


def mediu(secret, cheie_api):
    baza = {k: os.environ[k] for k in ('SystemRoot', 'SystemDrive', 'WINDIR', 'TEMP', 'TMP', 'USERPROFILE') if k in os.environ}
    baza['PATH'] = os.path.dirname(NODE) + ';' + os.path.join(os.environ.get('SystemRoot', r'C:\Windows'), 'System32')
    baza.update({'GRAFIC_SUPABASE_URL': URL, 'GRAFIC_SUPABASE_ANON_KEY': CHEIE_PUBLICA, 'GRAFIC_WORKER_SECRET': secret,
                 'GRAFIC_ANTHROPIC_API_KEY': cheie_api})
    return baza


def main():
    proba = '--proba' in sys.argv[1:]
    if (RADACINA / 'OPRIT').exists():
        if proba: print('OPRIT există — workerul nu pornește')
        return 0
    JURNAL.mkdir(exist_ok=True)
    lacat = open(RADACINA / 'lansator.lock', 'a+')
    try:
        msvcrt.locking(lacat.fileno(), msvcrt.LK_NBLCK, 1)
    except OSError:
        if proba: print('altă rulare e în curs')
        return 0
    try:
        if not WORKER.is_file():
            raise ValueError('lipsește cod\\worker\\grafic-automat\\main.mjs')
        commit = cod_curat()
        secret = citeste('grafic_worker_secret.txt', r'[0-9a-f]{64}')
        cheie = citeste('grafic_anthropic_api_key.txt', r'sk-ant-[A-Za-z0-9_\-]{20,300}')
    except (ValueError, OSError, subprocess.SubprocessError) as e:
        jurnal('nu pornesc: ' + str(e))
        if proba: print('REFUZ:', e)
        return 0
    if proba:
        print(f'OK: cod curat la {commit}, secretele există și au formatul cerut; workerul NU a fost pornit (--proba)')
        return 0
    with open(JURNAL / time.strftime('grafic_%Y%m.log'), 'a', encoding='utf-8') as iesire:
        iesire.write(time.strftime('%Y-%m-%dT%H:%M:%S ') + f'lansator: pornesc workerul (cod {commit})\n'); iesire.flush()
        p = subprocess.Popen([NODE, str(WORKER), '--o-data'], cwd=str(COD), env=mediu(secret, cheie), stdin=subprocess.DEVNULL,
                             stdout=iesire, stderr=subprocess.STDOUT, creationflags=FARA_FEREASTRA)
        del secret, cheie
        try:
            cod_iesire = p.wait(timeout=LIMITA_S)
        except subprocess.TimeoutExpired:
            subprocess.run(['taskkill', '/PID', str(p.pid), '/T', '/F'], capture_output=True, creationflags=FARA_FEREASTRA)
            p.wait(timeout=60)
            jurnal(f'oprit după limita de {LIMITA_S // 60} minute (preluarea expiră în BD)')
            return 0
    if cod_iesire != 0:
        jurnal(f'workerul a ieșit cu codul {cod_iesire}')
    return 0


if __name__ == '__main__':
    sys.exit(main())
