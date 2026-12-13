# Exclusivitatea tab-ului WhatsApp pentru uneltele de pe server: un singur proces foloseste tab-ul unui cont odata.
# Lacatul e ACELASI fisier ca wa_jurnal.LacatTab (colectorul): <dosar>/wa_tab_<owner|asistent>.lock, JSON cu {pid, la, unealta} (+ token, proc_creat aici),
# deci colectorul si uneltele de aici se exclud reciproc. Conturi: WA_CONT=razvan -> owner, milmoi / miloi -> asistent.
#
# Folosire intr-o unealta (eliberarea e automata):
#   import wa_lacat                       # SUS, inaintea oricarei garzi care cheama wa_lacat.final()
#   wa_lacat.la_termen(fn)                # optional: fn(stadiu) -> (text, rc), FARA I/O: codul uneltei la termenul intern
#   wa_lacat.la_termen_jurnal(fn)         # optional: fn(text) scrie jurnalul uneltei (rulat cu limita de timp)
#   wa_lacat.ia("wa_send", wa_cont=...)   # INAINTE de orice folosire a tab-ului
#   wa_lacat.foloseste()                  # chiar INAINTE de connect_over_cdp (dupa ea, eliberarea cere bariera confirmata)
#   wa_lacat.pas("enter")                 # punct de control INAINTE de o actiune ireversibila (marcheaza atomic etapa; anulat = firul se opreste aici)
#   wa_lacat.final(rc); print(cod)        # chiar inainte de linia finala
#
# Garantii (r3, dupa Jakarinos r1 + r2):
# - Luarea e atomica: continutul complet se scrie intr-un fisier temporar propriu, apoi rename fara suprascriere -> nu exista lacat gol al nostru.
#   Curatarea (atexit + semnale) e inregistrata INAINTE de prima scriere; la iesire se sterge doar fisierul cu octetii nostri.
# - Orice stergere de lacat e CAS (sterge_daca_identic): fisierul deschis EXCLUSIV, octetii comparati prin acelasi handle, sters la inchidere
#   doar daca sunt cei asteptati. Numele nu dispare niciodata inaintea verificarii; nu exista mutex de spargere.
# - Eliberarea la iesirea normala: intai se opreste orice proces copil (driverul Playwright), apoi BARIERA (r4, Jakarinos r4 P1), apoi CAS;
#   esecul NU se ignora. Bariera = o comanda no-op trimisa browserului si CONFIRMATA de tab (wa_lacat_bariera.py: scrie / citeste un marcaj in
#   pagina); browserul aplica comenzile in ordinea primirii, deci confirmarea dovedeste ca toate comenzile titularului (inclusiv cele deja ajunse
#   in browser cand driverul a murit) s-au aplicat. Fara confirmare (browser oprit / nu raspunde / modul lipsa), lacatul NU se preda: ramane, iar
#   omul il elibereaza (elibereaza-mort --tab-verificat). Bariera e obligatorie daca tab-ul putea fi folosit: foloseste() declarat de unealta
#   inaintea conectarii SAU un proces copil (driver) gasit la eliberare; ajutorul de la termen si spargerea o fac MEREU (nu se stie ce a facut titularul).
# - Termenul intern (gardianul): marcheaza ANULAREA sub mutex (firul principal se opreste la urmatorul pas()/final()/print), decide codul din
#   etapa marcata atomic cu pas(), tipareste / jurnalizeaza cu limita de timp si iese (os._exit). Lacatul il elibereaza un proces AJUTATOR,
#   abia DUPA moartea procesului (nimic din el nu mai poate porni sau folosi driverul): opreste descendentii ramasi, bariera, apoi CAS.
# - Spargerea unui lacat ramas (proces mort): implicit DOAR omul, cu `elibereaza-mort --cont X --amprenta <din stare>` (decizia B, 07.12.2026).
#   WA_LACAT_SPARGE_MORT=1 o face automat. In ambele cazuri: titular DOVEDIT mort (proces inexistent / alt proces pe pid si niciun proces copil
#   viu), BARIERA confirmata (sau, doar omul, --tab-verificat "<ce a verificat>"), stergere CAS pe octetii verificati; garda de mentenanta (wa_mentenanta.lock / unealta „mentenanta:”) nu se ia si nu se sparge
#   niciodata din unealta. Stare necunoscuta = refuz.
# Variabile: WA_LACAT_TAB_DIR (altfel prima linie din wa_lacat_dosar.txt de langa modul; fara ele = refuz), WA_LACAT_ROL (manual | automat),
#   WA_LACAT_ASTEPTARE (s), WA_TERMEN_INTERN (s de la pornirea procesului; 0 = fara gardian), WA_LACAT_SPARGE_MORT (1 = automat; implicit 0).
# CLI:  python -I -X utf8 wa_lacat.py stare   |   python -I -X utf8 wa_lacat.py elibereaza-mort --cont owner|asistent --amprenta <hex>
#        [--tab-verificat "<ce a verificat omul in tab>"]   (doar cand browserul nu confirma bariera; scris in wa_lacat_sparte.log)
# Doar Windows (serverul). Nu citeste WhatsApp, nu scrie in BD, nu trimite nimic; fara secrete.
import os, sys, json, time, atexit, signal, threading, datetime, hashlib, uuid

D = os.path.dirname(os.path.abspath(__file__))
CONTURI = ("owner", "asistent")
MANUAL_PROASPAT = 900            # s: .wa_manual mai nou de atat = lucru manual in curs (aceeasi regula ca poll_fire.sh)
COD_OCUPAT = 4                   # refuz curat: tab ocupat / pauza manuala (nimic atins)
COD_TERMEN = 1
TERMEN_IMPLICIT = {"wa_citeste": 130, "wa_descarca_media": 180}   # sub `timeout 150` / `timeout 200` din poll_fire.sh, cu loc pentru oprire
TERMEN_ALTFEL = 900
ASTEPTARE_IMPLICITA = {"manual": 240, "automat": 45}
GRATIE = 4.0                     # s: cat asteapta gardianul firul principal sa ajunga la un punct de control
BARIERA_S = 30.0                 # s: cat se asteapta confirmarea barierei de la browser (nu e o garantie de timp: fara confirmare = lacatul ramane)
REINCERCARI_S = 3.0              # s: rename / unlink reincercate (un cititor tine fisierul deschis cateva ms)
LIMITA_IO = 2.0                  # s: tiparirea / jurnalul gardianului
_T0 = time.monotonic()

_st = {"token": None, "cale": None, "luat": False, "eliberat": False, "final": False, "rc": 0, "anulat": False, "stadiu": None,
       "cb": [], "cb_jurnal": [], "gardian": None, "fir_gardian": None, "unealta": None, "stdout_real": None, "inregistrat": False,
       "folosit": False}
_parcat = threading.Event()
_mutex = threading.RLock()
_HOOKS = {}                      # doar teste: puncte de intercalare (nume -> functie)


def _punct(nume):
    f = _HOOKS.get(nume)
    if f is not None: f()


# ----------------------------------------------------------------------------------------------------------------------- configurare
def dosar():
    v = os.environ.get("WA_LACAT_TAB_DIR", "").strip()
    if v: return v
    try:
        with open(os.path.join(D, "wa_lacat_dosar.txt"), encoding="utf-8") as f: v = f.readline().strip()
    except OSError: v = ""
    if not v: raise ValueError("dosarul lacatului lipseste (WA_LACAT_TAB_DIR sau wa_lacat_dosar.txt)")
    return v

def fisier_manual():
    return os.environ.get("WA_MANUAL_FISIER", "").strip() or os.path.join(D, ".wa_manual")

def rol():
    r = os.environ.get("WA_LACAT_ROL", "manual").strip().lower() or "manual"
    if r not in ASTEPTARE_IMPLICITA: raise ValueError(f"WA_LACAT_ROL necunoscut: {r!r} (manual | automat)")
    return r

def _nr_env(nume, implicit):
    v = os.environ.get(nume, "").strip()
    if not v: return implicit
    try: x = float(v)
    except ValueError: raise ValueError(f"{nume} trebuie sa fie un numar de secunde") from None
    if not (x >= 0 and x < 1e7): raise ValueError(f"{nume} in afara limitelor")
    return x

def cont_din_wa_cont(v):
    v = str(v or "").strip().lower()
    if v in ("razvan", "owner"): return "owner"
    if v in ("milmoi", "miloi", "asistent"): return "asistent"
    raise ValueError(f"WA_CONT necunoscut: {v!r}")

def manual_activ():
    try: return (time.time() - os.stat(fisier_manual()).st_mtime) < MANUAL_PROASPAT
    except OSError: return False

def cale_lacat(cont):
    if cont not in CONTURI: raise ValueError("contul trebuie sa fie owner sau asistent")
    return os.path.join(dosar(), f"wa_tab_{cont}.lock")

def citeste_octeti(cale):
    """octetii fisierului sau None (lipsa). PermissionError (fisier in curs de mutare / stergere pe Windows) se reincearca;
    eroare persistenta = b'' (necunoscut, niciodata „liber”)."""
    t_lim = time.monotonic() + REINCERCARI_S
    while True:
        try:
            with open(cale, "rb") as f: return f.read()
        except FileNotFoundError: return None
        except PermissionError:
            if time.monotonic() > t_lim: return b""
            time.sleep(0.02)
        except OSError: return b""

def interpreteaza(o):
    """{pid, la, unealta, ...} sau {} (gol / invalid) sau None (lipsa)."""
    if o is None: return None
    try: d = json.loads(o.decode("utf-8"))
    except (ValueError, UnicodeDecodeError): return {}
    return d if isinstance(d, dict) else {}

def citeste_lacat(cale):
    return interpreteaza(citeste_octeti(cale))

def amprenta(o):
    return hashlib.sha256(o or b"").hexdigest()[:16]

def _jurnal_erori(tip, **date):
    try:
        with open(os.path.join(dosar(), "wa_lacat_erori.log"), "a", encoding="utf-8") as f:
            f.write(json.dumps({"la": _iso_acum(), "tip": tip, "pid": os.getpid(), "unealta": _st["unealta"], **date}, ensure_ascii=False) + "\n")
    except Exception: pass

def _iso_acum():
    return datetime.datetime.now(datetime.timezone.utc).isoformat().replace("+00:00", "Z")


# ----------------------------------------------------------------------------------------------------------------------- procese (Windows)
if os.name == "nt":
    import ctypes
    from ctypes import wintypes
    _k = ctypes.WinDLL("kernel32", use_last_error=True)
    _k.OpenProcess.restype = wintypes.HANDLE; _k.OpenProcess.argtypes = (wintypes.DWORD, wintypes.BOOL, wintypes.DWORD)
    _k.CloseHandle.argtypes = (wintypes.HANDLE,)
    _k.GetExitCodeProcess.argtypes = (wintypes.HANDLE, ctypes.POINTER(wintypes.DWORD))
    _k.GetProcessTimes.argtypes = (wintypes.HANDLE,) + (ctypes.POINTER(wintypes.FILETIME),) * 4
    _k.TerminateProcess.argtypes = (wintypes.HANDLE, wintypes.UINT)
    _k.WaitForSingleObject.argtypes = (wintypes.HANDLE, wintypes.DWORD); _k.WaitForSingleObject.restype = wintypes.DWORD
    _k.CreateToolhelp32Snapshot.restype = wintypes.HANDLE; _k.CreateToolhelp32Snapshot.argtypes = (wintypes.DWORD, wintypes.DWORD)

    class _PE32(ctypes.Structure):
        _fields_ = [("dwSize", wintypes.DWORD), ("cntUsage", wintypes.DWORD), ("th32ProcessID", wintypes.DWORD),
                    ("th32DefaultHeapID", ctypes.c_size_t), ("th32ModuleID", wintypes.DWORD), ("cntThreads", wintypes.DWORD),
                    ("th32ParentProcessID", wintypes.DWORD), ("pcPriClassBase", wintypes.LONG), ("dwFlags", wintypes.DWORD),
                    ("szExeFile", wintypes.WCHAR * 260)]
    _k.Process32FirstW.argtypes = (wintypes.HANDLE, ctypes.POINTER(_PE32)); _k.Process32NextW.argtypes = (wintypes.HANDLE, ctypes.POINTER(_PE32))
    _INVALID = ctypes.c_void_p(-1).value

def _proces(pid, drepturi=0x1000):
    """('viu' | 'mort' | 'necunoscut', creat_filetime_int | None). 'mort' = pid inexistent sau proces iesit."""
    if os.name != "nt": return "necunoscut", None
    h = _k.OpenProcess(drepturi, False, int(pid))
    if not h:
        err = ctypes.get_last_error()
        return ("mort" if err == 87 else "necunoscut"), None          # 87 = pid inexistent; 5 = acces refuzat (viu, alt utilizator)
    try:
        cod = wintypes.DWORD()
        if not _k.GetExitCodeProcess(h, ctypes.byref(cod)): return "necunoscut", None
        c, e, kk, u = wintypes.FILETIME(), wintypes.FILETIME(), wintypes.FILETIME(), wintypes.FILETIME()
        creat = ((c.dwHighDateTime << 32) | c.dwLowDateTime) if _k.GetProcessTimes(h, ctypes.byref(c), ctypes.byref(e), ctypes.byref(kk), ctypes.byref(u)) else None
        if cod.value != 259: return "mort", creat                     # STILL_ACTIVE = 259
        return "viu", creat
    finally:
        _k.CloseHandle(h)

def creare_proprie():
    s, c = _proces(os.getpid())
    return c

def _filetime_dt(ft):
    return datetime.datetime(1601, 1, 1, tzinfo=datetime.timezone.utc) + datetime.timedelta(microseconds=ft // 10)

def _instantaneu():
    """[(pid, ppid)] pentru toate procesele sau None (enumerare esuata = necunoscut)."""
    if os.name != "nt": return None
    h = _k.CreateToolhelp32Snapshot(0x2, 0)
    if not h or h == _INVALID: return None
    try:
        e = _PE32(); e.dwSize = ctypes.sizeof(_PE32); r = []
        if not _k.Process32FirstW(h, ctypes.byref(e)): return None
        while True:
            r.append((int(e.th32ProcessID), int(e.th32ParentProcessID)))
            if not _k.Process32NextW(h, ctypes.byref(e)): break
        f = _HOOKS.get("instantaneu_extra")                           # doar teste: perechi (pid, ppid) in plus
        if f is not None and r: r += list(f())
        return r if r else None
    finally:
        _k.CloseHandle(h)

def _creari_sistem():
    """{pid: (ppid, ora_crearii FILETIME)} pentru TOATE procesele, dintr-o singura fotografie a sistemului (NtQuerySystemInformation,
    SystemProcessInformation), FARA sa deschida vreun proces — deci si pentru procesele protejate / ale altui utilizator (csrss, wininit),
    pe care OpenProcess le refuza. None = nu se poate citi (necunoscut). 13.12.2026: incidentul pid 1256 (ppid ramas de la pornirea Windows)."""
    if os.name != "nt" or ctypes.sizeof(ctypes.c_void_p) != 8: return None
    import struct
    try:
        nt = ctypes.WinDLL("ntdll")
        nt.NtQuerySystemInformation.argtypes = (ctypes.c_ulong, ctypes.c_void_p, ctypes.c_ulong, ctypes.POINTER(ctypes.c_ulong))
        n = 1 << 20
        for _ in range(6):
            buf = ctypes.create_string_buffer(n); r = ctypes.c_ulong(0)
            st = nt.NtQuerySystemInformation(5, buf, n, ctypes.byref(r)) & 0xFFFFFFFF
            if st == 0xC0000004: n = max(n * 2, r.value + 65536); continue   # STATUS_INFO_LENGTH_MISMATCH
            break
        if st != 0: return None
        raw, off, rez = buf.raw, 0, {}
        while True:                                                   # SYSTEM_PROCESS_INFORMATION x64: CreateTime @32, pid @80, ppid @88
            nxt = struct.unpack_from("<I", raw, off)[0]
            rez[struct.unpack_from("<Q", raw, off + 80)[0]] = (struct.unpack_from("<Q", raw, off + 88)[0], struct.unpack_from("<q", raw, off + 32)[0])
            if not nxt: break
            off += nxt
        if _HOOKS.get("creari_esec"): return None                    # doar teste: fotografia nu se poate citi
        f = _HOOKS.get("creari_extra")                                # doar teste: (ppid, ora) inlocuite; None = procesul lipseste din fotografie
        if f is not None:
            for k, v in f().items():
                if v is None: rez.pop(k, None)
                else: rez[k] = v
        return rez or None
    except Exception:
        return None

def _mai_vechi_decat(c, parinte, creat_parinte, sist):
    """True DOAR daca fotografia sistemului arata procesul c cu acelasi parinte si creat INAINTEA parintelui: deci nu e copilul lui (ppid
    ramas, pid-ul parintelui refolosit). Lipsa din fotografie / alt parinte / creat dupa = False (nu se poate dovedi)."""
    if sist is None or creat_parinte is None or c not in sist: return False
    pp, cr = sist[c]
    return pp == int(parinte) and isinstance(cr, int) and cr < creat_parinte

def _copii_vii(pid, creat_minim=None):
    """pid-urile (cu ora crearii) ale descendentilor VII ai lui pid; creat_minim filtreaza procesele mai vechi (ppid refolosit). None = nu se stie."""
    snap = _instantaneu()
    if snap is None: return None
    sist = None
    rez, coada, vazut = [], [int(pid)], {int(pid)}
    while coada:
        p = coada.pop()
        for c, pp in snap:
            if pp != p or c in vazut or c == 0 or c == os.getpid(): continue   # niciodata procesul curent (ajutorul e copilul titularului)
            s, creat = _proces(c)
            if s == "mort": continue
            if s == "necunoscut" and p == int(pid) and creat_minim is not None:   # inaccesibil (ex. csrss): ora crearii din fotografia sistemului
                if sist is None: sist = _creari_sistem()
                if _mai_vechi_decat(c, p, creat_minim, sist):        # creat INAINTEA titularului: ppid ramas, nu copilul lui
                    _jurnal_erori("copil_mai_vechi_sarit", parinte=int(pid), copil=c); continue
            if s == "necunoscut" or creat is None: return None
            if creat_minim is not None and creat < creat_minim: continue
            vazut.add(c); coada.append(c); rez.append((c, creat))
    return rez

def _creare_h(h):
    c, e, kk, u = wintypes.FILETIME(), wintypes.FILETIME(), wintypes.FILETIME(), wintypes.FILETIME()
    if not _k.GetProcessTimes(h, ctypes.byref(c), ctypes.byref(e), ctypes.byref(kk), ctypes.byref(u)): return None
    return (c.dwHighDateTime << 32) | c.dwLowDateTime

def _opreste_descendenti(pid=None, creat=None):
    """Opreste descendentii VII ai procesului pid (implicit acesta) — driverul Playwright. (ok, cate); ok=False: nu se poate dovedi.
    Identitatea, nu doar pid-ul numeric (Jakarinos r3): APELANTUL tine deschis un handle pe pid (sau pid = procesul curent), deci pid-ul
    radacinii nu poate fi refolosit; fiecare copil se deschide si se TINE deschis din clipa gasirii pana la oprire; un copil mai vechi decat
    parintele e un ppid ramas (nu e al lui); dupa deschidere, un al doilea instantaneu trebuie sa arate aceeasi pereche (copil, parinte) —
    un pid refolosit intre timp de un proces strain are alt parinte si nu se opreste."""
    if os.name != "nt": return False, 0
    if pid is None: pid, creat = os.getpid(), creare_proprie()
    snap = _instantaneu()
    if creat is None or snap is None: return False, 0
    tinute, coada, vazut, ok, sist = [], [(int(pid), creat)], {int(pid)}, True, None
    try:
        while coada:
            p, pc = coada.pop()
            for c, pp in snap:
                if pp != p or c in vazut or c in (0, os.getpid()): continue
                vazut.add(c)
                h = _k.OpenProcess(0x0001 | 0x100000 | 0x1000, False, c)  # TERMINATE | SYNCHRONIZE | QUERY_LIMITED
                if not h:
                    err = ctypes.get_last_error()
                    if err == 87: continue                            # disparut intre timp
                    if err == 5:                                      # acces refuzat (ex. csrss): ora crearii din fotografia sistemului, fara handle
                        if sist is None: sist = _creari_sistem()
                        if _mai_vechi_decat(c, p, pc, sist):          # creat INAINTEA parintelui: ppid ramas, nu copilul lui
                            _jurnal_erori("copil_mai_vechi_sarit", parinte=int(p), copil=c); continue
                    ok = False; continue                              # altceva = nu se poate dovedi
                cc = _creare_h(h)
                if cc is None: _k.CloseHandle(h); ok = False; continue
                if cc < pc: _k.CloseHandle(h); continue               # mai vechi decat parintele: ppid ramas, nu e copilul lui
                tinute.append((c, p, h)); coada.append((c, cc))
        _punct("descendenti_deschisi")
        snap2 = _instantaneu()
        if snap2 is None: return False, 0
        perechi = set(snap2)
        for c, p, h in reversed(tinute):
            if (c, p) not in perechi:                                 # nu (mai) e copilul lui p: pid refolosit de un proces strain
                cod = wintypes.DWORD()
                if _k.GetExitCodeProcess(h, ctypes.byref(cod)) and cod.value != 259: continue   # iesit deja: nimic de oprit
                continue
            cod = wintypes.DWORD()
            if not _k.GetExitCodeProcess(h, ctypes.byref(cod)): ok = False; continue
            if cod.value == 259: _k.TerminateProcess(h, 1)
            if _k.WaitForSingleObject(h, 3000) != 0: ok = False
        return ok, len(tinute)
    finally:
        for c, p, h in tinute: _k.CloseHandle(h)

def stare_titular(info):
    """'viu' | 'mort' | 'necunoscut'. 'mort' DOAR dovedit: procesul nu mai exista / pid refolosit de alt proces, SI niciun proces copil viu
    (driverul Playwright al titularului ar mai putea trimite comenzi). Orice indoiala = 'necunoscut'."""
    if not info or not isinstance(info.get("pid"), int) or isinstance(info.get("pid"), bool) or info["pid"] <= 0: return "necunoscut"
    pid = info["pid"]
    if pid == os.getpid(): return "viu" if info.get("token") and info.get("token") == _st["token"] else "necunoscut"
    try: s, creat = _proces(pid)
    except Exception: return "necunoscut"
    if s == "necunoscut": return "necunoscut"
    if s == "viu":
        pc = info.get("proc_creat")
        if isinstance(pc, int) and not isinstance(pc, bool):
            if creat is None: return "necunoscut"
            if creat == pc: return "viu"
        else:                                                         # lacat fara proc_creat (colectorul): pid refolosit = proces creat dupa lacat
            if creat is None: return "viu"
            try: la = datetime.datetime.fromisoformat(str(info.get("la", "")).replace("Z", "+00:00"))
            except ValueError: return "viu"
            if la.tzinfo is None or _filetime_dt(creat) <= la + datetime.timedelta(seconds=2): return "viu"
    pc = info.get("proc_creat")                                       # mort / pid refolosit: si fara copii vii (driverul); fara proc_creat orice copil conteaza
    copii = _copii_vii(pid, pc if isinstance(pc, int) and not isinstance(pc, bool) else None)
    if copii is None or copii: return "necunoscut"
    return "mort"


# ----------------------------------------------------------------------------------------------------------------------- fisiere atomice
def _reincearca(fn):
    """fn() cu reincercari la PermissionError (un cititor tine fisierul deschis). Ridica ultima eroare."""
    t_lim = time.monotonic() + REINCERCARI_S
    while True:
        try: return fn()
        except PermissionError:
            if time.monotonic() > t_lim: raise
            time.sleep(0.05)

def _muta_fara_suprascriere(src, dst):
    if os.name == "nt": os.rename(src, dst)                           # MoveFileEx fara REPLACE_EXISTING: FileExistsError daca dst exista
    else: os.link(src, dst); os.unlink(src)

def creeaza_atomic(cale, continut, token):
    """True = creat (continut complet, vizibil dintr-o data); False = exista deja. Alte erori se ridica (temporarul e sters)."""
    tmp = f"{cale}.tmp.{token}"
    try:
        with open(tmp, "xb") as f: f.write(continut); f.flush(); os.fsync(f.fileno())
        _punct("dupa_tmp")
        try: _reincearca(lambda: _muta_fara_suprascriere(tmp, cale))
        except FileExistsError: return False
        _punct("dupa_rename")
        return True
    finally:
        try: os.unlink(tmp)
        except FileNotFoundError: pass
        except OSError: pass

if os.name == "nt":
    class _FDI(ctypes.Structure):
        _fields_ = [("DeleteFile", wintypes.BOOLEAN)]
    _k.CreateFileW.restype = wintypes.HANDLE
    _k.CreateFileW.argtypes = (wintypes.LPCWSTR, wintypes.DWORD, wintypes.DWORD, ctypes.c_void_p, wintypes.DWORD, wintypes.DWORD, wintypes.HANDLE)
    _k.ReadFile.argtypes = (wintypes.HANDLE, ctypes.c_void_p, wintypes.DWORD, ctypes.POINTER(wintypes.DWORD), ctypes.c_void_p)
    _k.SetFileInformationByHandle.argtypes = (wintypes.HANDLE, ctypes.c_int, ctypes.c_void_p, wintypes.DWORD)

def sterge_daca_identic(cale, asteptat):
    """CAS pe fisier (Windows): deschide `cale` EXCLUSIV (fara partajare: nimeni nu-l poate citi, redenumi sau sterge cat e deschis),
    compara octetii prin ACELASI handle si, doar daca sunt exact `asteptat`, il marcheaza de sters la inchidere. Numele nu dispare
    niciodata inaintea verificarii (fara „mut, apoi verific”). -> 'scos' | 'lipsa' | 'altul' | 'eroare'."""
    if os.name != "nt": return "eroare"
    t_lim = time.monotonic() + REINCERCARI_S
    while True:
        h = _k.CreateFileW(cale, 0x80000000 | 0x00010000, 0, None, 3, 0x80, None)   # GENERIC_READ | DELETE, share 0, OPEN_EXISTING
        if h and h != _INVALID: break
        err = ctypes.get_last_error()
        if err in (2, 3): return "lipsa"
        if err in (5, 32, 33) and time.monotonic() < t_lim: time.sleep(0.02); continue   # deschis de un cititor / in curs de stergere
        _jurnal_erori("cas_deschidere_esuata", lacat=os.path.basename(cale), eroare=err); return "eroare"
    try:
        _punct("cas_deschis")
        buf = ctypes.create_string_buffer(65536); n = wintypes.DWORD(0)
        if not _k.ReadFile(h, buf, 65536, ctypes.byref(n), None): return "eroare"
        got = buf.raw[:n.value]
        if got != asteptat:
            _jurnal_erori("identitate_diferita", lacat=os.path.basename(cale), asteptat=amprenta(asteptat), gasit=amprenta(got))
            return "altul"
        d = _FDI(True)
        if not _k.SetFileInformationByHandle(h, 4, ctypes.byref(d), ctypes.sizeof(d)): return "eroare"   # FileDispositionInfo
        return "scos"
    finally:
        _k.CloseHandle(h)


# ----------------------------------------------------------------------------------------------------------------------- bariera (r4)
def cont_din_cale(cale):
    n = os.path.basename(str(cale))
    for c in CONTURI:
        if n == f"wa_tab_{c}.lock": return c
    return None

def _modul_bariera():
    """Implementarea barierei: wa_lacat_bariera.py de langa modul (Playwright / CDP pe Edge-ul contului). WA_LACAT_BARIERA_MODUL e acceptat
    DOAR pentru un fisier din test_fals/ de langa modul (testele; dosarul nu se instaleaza live). None = lipsa."""
    import importlib.util
    p = os.path.join(D, "wa_lacat_bariera.py")
    v = os.environ.get("WA_LACAT_BARIERA_MODUL", "").strip()
    if v:
        teste = os.path.normcase(os.path.realpath(os.path.join(D, "test_fals"))) + os.sep
        if not os.path.normcase(os.path.realpath(v)).startswith(teste): _jurnal_erori("bariera_modul_refuzat", modul=v[:200]); return None
        p = v
    if not os.path.isfile(p): return None
    spec = importlib.util.spec_from_file_location("wa_lacat_bariera_impl", p)
    m = importlib.util.module_from_spec(spec); spec.loader.exec_module(m)
    return m

def bariera(cont, motiv=""):
    """True DOAR daca tab-ul contului a confirmat un marcaj nou (token unic): browserul a aplicat tot ce primise inaintea lui. Eroare, raspuns
    gresit, browser oprit, modul lipsa, depasirea BARIERA_S = False (necunoscut; apelantul NU preda lacatul)."""
    tok = uuid.uuid4().hex; rez = []
    def ruleaza():
        try:
            m = _modul_bariera()
            rez.append(None if m is None else m.bariera(cont, tok, BARIERA_S))
        except BaseException as e: rez.append(e)
    _punct("bariera")
    if cont in CONTURI: _limitat(ruleaza, BARIERA_S + 5)
    r = rez[0] if rez else None
    if r == tok: return True
    _jurnal_erori("bariera_neconfirmata", cont=cont, motiv=motiv, raspuns=(type(r).__name__ if isinstance(r, BaseException) else str(r)[:60]))
    return False

def foloseste():
    """Chemata de unealta chiar INAINTE de conectarea la browser. Anulat (termen intern) -> firul se opreste aici, fara sa se conecteze."""
    with _mutex:
        anulat = _st["anulat"] and not _e_gardian()
        if not anulat: _st["folosit"] = True
    if anulat: _parcheaza()


# ----------------------------------------------------------------------------------------------------------------------- spargerea (doar titular dovedit mort)
def marcaj_mentenanta():
    return os.path.join(dosar(), "wa_mentenanta.lock")

def _e_mentenanta(info):
    return isinstance(info, dict) and str(info.get("unealta", "")).startswith("mentenanta:")

def _sparge_daca_mort(cale, asteptat=None, tab_verificat=None):
    """Sparge lacatul DOAR daca titularul e dovedit mort; asteptat (octeti) = identitatea confirmata de om (CLI). Stergerea e CAS pe
    octetii verificati (sterge_daca_identic): o observatie veche nu poate sterge lacatul altcuiva. Garda de mentenanta nu se sparge niciodata
    din unealta. Inainte de stergere: BARIERA confirmata (comenzile titularului mort deja ajunse in browser s-au aplicat); fara ea -> 'browser'
    (lacatul ramane), cu exceptia omului care a verificat tab-ul (tab_verificat = textul lui, scris in jurnal).
    -> 'spart' | 'liber' | 'viu' | 'necunoscut' | 'schimbat' | 'mentenanta' | 'browser' | 'eroare'."""
    o = citeste_octeti(cale)
    if o is None: return "liber"
    if asteptat is not None and o != asteptat: return "schimbat"
    info = interpreteaza(o)
    if _e_mentenanta(info) or os.path.exists(marcaj_mentenanta()): return "mentenanta"
    s = stare_titular(info)
    if s != "mort": return s
    _punct("dupa_verificare_mort")
    confirmat = bariera(cont_din_cale(cale), "spargere")
    if not confirmat and not tab_verificat: return "browser"
    r = sterge_daca_identic(cale, o)
    if r == "lipsa": return "liber"
    if r == "altul": return "schimbat"
    if r != "scos": return "eroare"
    try:
        with open(os.path.join(dosar(), "wa_lacat_sparte.log"), "a", encoding="utf-8") as f:
            f.write(json.dumps({"la": _iso_acum(), "lacat": os.path.basename(cale), "titular_mort": info, "amprenta": amprenta(o),
                                "bariera": "confirmata" if confirmat else "omul: " + str(tab_verificat)[:200],
                                "spart_de": {"pid": os.getpid(), "unealta": _st["unealta"]}}, ensure_ascii=False) + "\n")
    except OSError: pass
    return "spart"


# ----------------------------------------------------------------------------------------------------------------------- luarea / eliberarea
def _iesi(text, rc):
    print(text, flush=True); sys.exit(rc)

def _varsta():
    c = creare_proprie() if os.name == "nt" else None
    if c is None: return time.monotonic() - _T0
    return max(0.0, (datetime.datetime.now(datetime.timezone.utc) - _filetime_dt(c)).total_seconds())

def ia(unealta, wa_cont=None, cont=None, asteptare=None, termen=None):
    """Ia lacatul tab-ului (idempotent in acelasi proces). Ocupat -> asteapta; apoi ABORT_TAB_OCUPAT (cod 4). Rol automat + .wa_manual activ -> PAUZA_MANUAL."""
    with _mutex:
        if _st["luat"] and not _st["eliberat"]: return _st["cale"]
    unealta = os.path.splitext(os.path.basename(str(unealta or "wa")))[0][:40]
    _st["unealta"] = unealta
    try:
        if os.name != "nt": raise ValueError("lacatul tab-ului e doar pentru Windows (serverul)")
        if cont is None: cont = cont_din_wa_cont(wa_cont if wa_cont is not None else os.environ.get("WA_CONT", "razvan"))
        r = rol()
        asteptare = _nr_env("WA_LACAT_ASTEPTARE", ASTEPTARE_IMPLICITA[r]) if asteptare is None else float(asteptare)
        termen = _nr_env("WA_TERMEN_INTERN", TERMEN_IMPLICIT.get(unealta, TERMEN_ALTFEL)) if termen is None else float(termen)
        sparge = os.environ.get("WA_LACAT_SPARGE_MORT", "0").strip() == "1"
        cale = cale_lacat(cont)
        os.makedirs(os.path.dirname(cale), exist_ok=True)
    except (ValueError, OSError) as e:
        _iesi(f"ABORT_LACAT_CONFIGURARE ({str(e)[:160]})", 2)
    if termen > 0:   # asteptarea nu mananca termenul: dupa luare raman cel putin min(60s, termen/2) de lucru, altfel refuz curat
        asteptare = min(asteptare, max(0.0, termen - min(60.0, termen / 2) - _varsta()))
    tok = uuid.uuid4().hex
    continut = json.dumps({"pid": os.getpid(), "la": _iso_acum(), "unealta": unealta, "token": tok, "proc_creat": creare_proprie()}).encode("utf-8")
    with _mutex:   # curatarea se inregistreaza INAINTE de prima scriere: orice iesire de aici incolo sterge doar fisierul cu tokenul nostru
        _st.update(token=tok, cale=cale, luat=False, eliberat=False, final=False, anulat=False, stadiu=None)
        if not _st["inregistrat"]:
            atexit.register(_la_iesire); _semnale(); _st["inregistrat"] = True
    _punct("inregistrat")
    if r == "automat" and manual_activ(): _iesi("PAUZA_MANUAL (.wa_manual activ: lucru manual pe WhatsApp; tab-ul nu a fost atins)", COD_OCUPAT)
    t_start = time.monotonic(); anuntat = False
    while True:
        if os.path.exists(marcaj_mentenanta()):                       # instalare / revenire in curs (sau blocata): nu iau tab-ul, nu sparg nimic
            info = interpreteaza(citeste_octeti(marcaj_mentenanta())) or {"unealta": "mentenanta"}; titular = "mentenanta"
        else:
            _punct("inainte_de_creare")
            try:
                creat = creeaza_atomic(cale, continut, tok)
            except OSError as e:
                _iesi(f"ABORT_LACAT_DOSAR ({type(e).__name__}: {os.path.dirname(cale)})", 2)
            if creat:
                # r5 (Jakarinos r6): marcajul de mentenanta poate fi aparut INTRE verificarea de mai sus si creare (mentenanta oprita inainte sa ia
                # lacatul acestui tab). Ambele parti scriu intai, apoi verifica partea cealalta: mentenanta isi ia lacatele de tab DUPA marcaj (esec =
                # se retrage), unealta reverifica marcajul DUPA lacat. Marcaj prezent = unealta se retrage (CAS pe propriul lacat, tab-ul neatins).
                if not os.path.exists(marcaj_mentenanta()): break
                r_ret = sterge_daca_identic(cale, continut)
                if r_ret != "scos":
                    _jurnal_erori("retragere_mentenanta_esuata", lacat=os.path.basename(cale), rezultat=r_ret)
                    _iesi(f"ABORT_LACAT_MENTENANTA (marcaj de mentenanta aparut la luare; retragerea a esuat: {r_ret}; verificare umana: wa_lacat.py stare)", 2)
                continue
            o = citeste_octeti(cale)
            if o is None: continue                                    # eliberat intre timp: reincerc imediat
            info = interpreteaza(o)
            titular = stare_titular(info)
            if titular == "mort" and sparge and _sparge_daca_mort(cale) in ("spart", "liber"): continue
        if r == "automat" and manual_activ(): _iesi("PAUZA_MANUAL (.wa_manual activ: lucru manual pe WhatsApp; tab-ul nu a fost atins)", COD_OCUPAT)
        astept = time.monotonic() - t_start
        if not anuntat:
            print(f"(tab {cont} ocupat de {info.get('unealta', '?') if info else '?'} pid {info.get('pid', '?') if info else '?'}; astept pana la {int(asteptare)}s)",
                  file=sys.stderr, flush=True)
            anuntat = True
        if astept >= asteptare:
            extra = ""
            if titular in ("mort", "necunoscut"):
                extra = (f"; titularul pare {'MORT' if titular == 'mort' else 'NECUNOSCUT'} - verificare umana: "
                         f"python -I -X utf8 {os.path.join(D, 'wa_lacat.py')} stare")
            i = info or {}
            _iesi(f"ABORT_TAB_OCUPAT (cont {cont}: {i.get('unealta', '?')} pid {i.get('pid', '?')} din {i.get('la', '?')}; "
                  f"am asteptat {int(astept)}s; nimic atins{extra})", COD_OCUPAT)
        time.sleep(1.0)
    with _mutex: _st["luat"] = True
    _punct("luat")
    if r == "automat" and manual_activ():                            # .wa_manual aparut in timpul luarii: renunt, tab-ul neatins
        elibereaza(); _iesi("PAUZA_MANUAL (.wa_manual aparut in timpul luarii; tab-ul nu a fost atins)", COD_OCUPAT)
    _poarta_iesire()
    if termen > 0: _porneste_gardian(max(1.0, termen - _varsta()))
    return cale

def elibereaza():
    """Elibereaza lacatul acestui proces la iesirea normala (atexit; firul principal nu mai lucreaza): (1) opreste procesele copil (driverul
    Playwright), (2) bariera confirmata daca tab-ul putea fi folosit, (3) sterge fisierul DOAR daca are octetii nostri (CAS, sterge_daca_identic). La termenul intern NU se
    foloseste: acolo elibereaza ajutorul, dupa moartea procesului. True = eliberat / nimic de eliberat; False = esec raportat (stderr + wa_lacat_erori.log)."""
    with _mutex:
        tok, cale = _st["token"], _st["cale"]
        if tok is None or _st["eliberat"]: return True
        o = citeste_octeti(cale)
        if o == b"":                                                  # nu se poate citi: NU se considera eliberat
            _jurnal_erori("eliberare_esuata", lacat=os.path.basename(cale), rezultat="citire")
            print(f"LACAT_NEELIBERAT ({os.path.basename(cale)}: nu se poate citi; verificare umana: wa_lacat.py stare)", file=sys.stderr, flush=True)
            return False
        info = interpreteaza(o)
        if not (isinstance(info, dict) and info.get("token") == tok):   # nu exista / nu e al nostru (luare neterminata): nu ating nimic
            if _st["luat"]:
                _jurnal_erori("lacat_disparut", lacat=os.path.basename(cale), gasit=amprenta(o) if o else None)
                print(f"LACAT_DISPARUT (lacatul {os.path.basename(cale)} nu mai era al acestui proces)", file=sys.stderr, flush=True)
            _st["eliberat"] = True; return True
        ok, cate = _opreste_descendenti()
        if not ok:
            _jurnal_erori("eliberare_refuzata_driver_neoprit", lacat=os.path.basename(cale))
            print(f"LACAT_NEELIBERAT ({os.path.basename(cale)}: un proces copil nu a putut fi oprit; verificare umana: wa_lacat.py stare)", file=sys.stderr, flush=True)
            return False
        if (_st["folosit"] or cate) and not bariera(cont_din_cale(cale), "eliberare"):   # comenzi deja in browser: confirmare, nu timp
            _jurnal_erori("eliberare_refuzata_bariera", lacat=os.path.basename(cale))
            print(f"LACAT_NEELIBERAT ({os.path.basename(cale)}: browserul nu a confirmat bariera; verificare umana: wa_lacat.py stare / "
                  f"elibereaza-mort --tab-verificat)", file=sys.stderr, flush=True)
            return False
        _punct("inainte_de_scoatere")
        r = sterge_daca_identic(cale, o)
        if r == "scos":
            _st["eliberat"] = True; _st["luat"] = False
            g = _st["gardian"]
            if g is not None and threading.current_thread() is not _st["fir_gardian"]: g.cancel()
            return True
        _jurnal_erori("eliberare_esuata", lacat=os.path.basename(cale), rezultat=r)
        print(f"LACAT_NEELIBERAT ({os.path.basename(cale)}: {r}; verificare umana: wa_lacat.py stare)", file=sys.stderr, flush=True)
        return False

def _la_iesire():
    try: elibereaza()
    except BaseException as e:   # nici aici nu se ignora: urma in jurnal
        _jurnal_erori("eliberare_exceptie", eroare=type(e).__name__)


# ----------------------------------------------------------------------------------------------------------------------- oprirea coordonata
def _e_gardian():
    return threading.current_thread() is _st["fir_gardian"]

def _parcheaza():
    """Firul principal (sau altul) se opreste definitiv aici: nu mai atinge tab-ul. Gardianul inchide procesul."""
    if _e_gardian(): return
    _parcat.set()
    while True:
        try: time.sleep(3600)
        except BaseException: pass

def pas(stadiu=None):
    """Punct de control INAINTE de o actiune pe tab. Anulat (termen intern) -> firul se opreste aici. stadiu = intrarea ATOMICA intr-o etapa
    ireversibila (ex. 'enter'): gardianul o vede in aceeasi sectiune critica in care decide codul."""
    with _mutex:
        anulat = _st["anulat"]
        if not anulat and stadiu: _st["stadiu"] = str(stadiu)
    if anulat: _parcheaza()

def final(rc=0):
    """Chemat chiar inainte de linia finala. Daca gardianul a anulat deja, firul se opreste aici (linia finala e a gardianului)."""
    with _mutex:
        anulat = _st["anulat"] and not _e_gardian()
        if not anulat: _st["final"] = True; _st["rc"] = int(rc)
    if anulat: _parcheaza()

def la_termen(fn):
    """fn(stadiu) -> (text, rc): codul uneltei la termenul intern. FARA I/O (ruleaza in gardian)."""
    with _mutex: _st["cb"].append(fn)

def la_termen_jurnal(fn):
    """fn(text): jurnalul uneltei la termenul intern; ruleaza cu limita de timp, dupa ce tab-ul nu mai e folosit."""
    with _mutex: _st["cb_jurnal"].append(fn)

class _Poarta:
    """sys.stdout dupa luare: dupa anulare, firele care nu sunt gardianul se opresc la prima scriere (linia finala ramane a gardianului)."""
    def __init__(self, f): self._f = f
    def write(self, t):
        if _st["anulat"] and not _e_gardian(): _parcheaza()
        return self._f.write(t)
    def writelines(self, l):
        for x in l: self.write(x)
    def flush(self):
        if _st["anulat"] and not _e_gardian(): _parcheaza()
        return self._f.flush()
    def __getattr__(self, n): return getattr(self._f, n)

def _poarta_iesire():
    if _st["stdout_real"] is None and sys.stdout is not None:
        _st["stdout_real"] = sys.stdout; sys.stdout = _Poarta(sys.stdout)

def _limitat(fn, sec=LIMITA_IO):
    t = threading.Thread(target=fn, daemon=True); t.start(); t.join(sec)

def _cod_la_termen(stadiu):
    text, rc = None, None
    for fn in list(_st["cb"]):                                        # fiecare callback cu limita de timp: unul blocat nu tine gardianul
        rez = []
        def ruleaza(fn=fn):
            try: rez.append(fn(stadiu))
            except Exception: pass
        _limitat(ruleaza)
        r = rez[0] if rez else None
        if isinstance(r, tuple) and len(r) == 2 and isinstance(r[0], str) and isinstance(r[1], int) and not isinstance(r[1], bool): text, rc = r
    if text is None:
        text = (f"ABORT_TERMEN_INTERN (unealta {_st['unealta']}: termenul intern a expirat inainte de orice etapa ireversibila)" if stadiu is None
                else f"INCERT_TERMEN_INTERN (unealta {_st['unealta']}: termen intern in etapa '{stadiu}' - verifica, NU repeta)")
        rc = COD_TERMEN
    return text, rc

def _la_termen_gardian():
    _st["fir_gardian"] = threading.current_thread()
    try:
        with _mutex:                                                  # decizia si anularea in ACEEASI sectiune critica cu pas()/final()
            deja_final, rc, stadiu = _st["final"], _st["rc"], _st["stadiu"]
            if not deja_final: _st["anulat"] = True
        _punct("gardian_dupa_decizie")
        text = None
        if not deja_final: text, rc = _cod_la_termen(stadiu)
        _parcat.wait(GRATIE)                                          # firul principal la un punct de control (sau iese singur, daca a terminat)
        # Lacatul NU se elibereaza din acest proces: firul principal ar mai putea porni / folosi driverul. Il elibereaza un proces ajutator
        # DUPA moartea acestui proces (os._exit mai jos): opreste descendentii ramasi (driverul), bariera, apoi CAS pe octetii nostri.
        ok = _porneste_ajutor()
        if text is not None:
            if not ok: text += " [lacatul tab-ului NEeliberat: verificare umana, wa_lacat.py stare]"
            real = _st["stdout_real"] or sys.__stdout__
            def scrie():
                try: real.write(text + "\n"); real.flush()
                except Exception: pass
            _limitat(scrie)
            for fn in list(_st["cb_jurnal"]):
                _limitat(lambda fn=fn: fn(text))
        _punct("gardian_inainte_de_iesire")
    finally:
        os._exit(rc if isinstance(rc, int) else COD_TERMEN)

def _porneste_ajutor():
    """Porneste procesul care elibereaza lacatul dupa moartea acestuia si ASTEAPTA confirmarea lui ca tine deschis un handle pe acest proces
    (pid-ul nu mai poate fi refolosit pana termina). False = nu a pornit / nu a confirmat in 5 s (lacatul ramane; verificare umana)."""
    tok, cale = _st["token"], _st["cale"]
    if tok is None or _st["eliberat"]: return True
    info = interpreteaza(citeste_octeti(cale))
    if not (isinstance(info, dict) and info.get("token") == tok): return True       # nu (mai) e al nostru: nimic de eliberat
    if _HOOKS.get("ajutor_esuat"): return False
    import subprocess
    cmd = [sys.executable, "-I", "-X", "utf8", os.path.abspath(__file__), "_elibereaza-dupa", "--pid", str(os.getpid()),
           "--creat", str(creare_proprie()), "--token", tok, "--cale", cale]
    p, err = None, None
    for flag in (0x01000000 | 0x00000008 | 0x00000200, 0x00000008 | 0x00000200):   # BREAKAWAY_FROM_JOB | DETACHED | NEW_PROCESS_GROUP; fara breakaway
        try:
            # stdout = un pipe NOU doar pentru confirmare (close_fds: nu mosteneste pipe-ul lui bash, deci nu tine `$(...)` din poll_fire.sh)
            p = subprocess.Popen(cmd, stdin=subprocess.DEVNULL, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, close_fds=True,
                                 creationflags=flag, env=os.environ.copy())
            break
        except OSError as e: err = e
    if p is None:
        _jurnal_erori("ajutor_nepornit", eroare=type(err).__name__); return False
    rasp = []
    t = threading.Thread(target=lambda: rasp.append(p.stdout.readline()), daemon=True); t.start(); t.join(5.0)
    if not rasp or rasp[0].strip() != b"TIN_HANDLE":
        _jurnal_erori("ajutor_neconfirmat", raspuns=(rasp[0][:40].decode("ascii", "replace") if rasp else None)); return False
    return True

def _elibereaza_dupa(pid, creat, tok, cale):
    """Procesul ajutator: (1) deschide un handle pe titular si verifica ora crearii — cat il tine, pid-ul nu poate fi refolosit; confirma pe
    stdout; (2) asteapta moartea titularului; (3) opreste descendentii lui ramasi (prin handle-uri verificate); (4) BARIERA confirmata, MEREU
    (nu se stie ce a trimis titularul browserului); fara ea lacatul ramane; (5) sterge lacatul DOAR daca e inca al titularului (token, CAS)."""
    if os.name != "nt": return 2
    h = _k.OpenProcess(0x100000 | 0x1000, False, pid)                # SYNCHRONIZE | QUERY_LIMITED
    if not h: _jurnal_erori("ajutor_fara_handle", pid=pid, eroare=ctypes.get_last_error()); return 1
    try:
        if _creare_h(h) != creat: _jurnal_erori("ajutor_alt_proces", pid=pid); return 1           # pid deja refolosit: nu ating nimic
        try: sys.stdout.buffer.write(b"TIN_HANDLE\n"); sys.stdout.flush(); sys.stdout.close()
        except Exception: pass
        if _k.WaitForSingleObject(h, 120000) != 0: _jurnal_erori("ajutor_titular_inca_viu", pid=pid); return 1
        ok, cate = _opreste_descendenti(pid, creat)
        if not ok: _jurnal_erori("ajutor_driver_neoprit", pid=pid); return 1
        if not bariera(cont_din_cale(cale), "ajutor"): _jurnal_erori("ajutor_bariera_neconfirmata", pid=pid); return 1
        o = citeste_octeti(cale); info = interpreteaza(o)
        if not (isinstance(info, dict) and info.get("token") == tok and info.get("pid") == pid): return 0
        _punct("ajutor_inainte_de_stergere")
        r = sterge_daca_identic(cale, o)
        if r != "scos": _jurnal_erori("ajutor_eliberare_esuata", rezultat=r); return 1
        return 0
    finally:
        _k.CloseHandle(h)
def _porneste_gardian(ramas):
    g = threading.Timer(ramas, _la_termen_gardian); g.daemon = True
    _st["gardian"] = g; g.start()

def _semnale():
    if threading.current_thread() is not threading.main_thread(): return
    def h(sig, frm): raise SystemExit(128 + int(sig))
    for nume in ("SIGTERM", "SIGBREAK", "SIGHUP"):
        s = getattr(signal, nume, None)
        if s is None: continue
        try: signal.signal(s, h)
        except (ValueError, OSError): pass


# ----------------------------------------------------------------------------------------------------------------------- CLI (pentru om)
def main(argv=None):
    import argparse
    ap = argparse.ArgumentParser(prog="wa_lacat")
    sub = ap.add_subparsers(dest="cmd", required=True)
    sub.add_parser("stare")
    p = sub.add_parser("elibereaza-mort"); p.add_argument("--cont", required=True, choices=CONTURI)
    p.add_argument("--amprenta", required=True, help="amprenta lacatului verificat de om (din `stare`)")
    p.add_argument("--tab-verificat", help="DOAR omul, cand browserul nu confirma bariera: ce a verificat in tab (nicio comanda veche in curs)")
    q = sub.add_parser("_elibereaza-dupa")                            # intern: procesul ajutator al gardianului
    q.add_argument("--pid", type=int, required=True); q.add_argument("--creat", type=int, required=True)
    q.add_argument("--token", required=True); q.add_argument("--cale", required=True)
    a = ap.parse_args(argv)
    if a.cmd == "_elibereaza-dupa":
        _st["unealta"] = "wa_lacat_ajutor"
        return _elibereaza_dupa(a.pid, a.creat, a.token, a.cale)
    _st["unealta"] = "wa_lacat_cli"
    try: dosar()
    except ValueError as e: print(f"ABORT_LACAT_CONFIGURARE ({e})"); return 2
    if a.cmd == "stare":
        print(json.dumps({"dosar": dosar(), "wa_manual_activ": manual_activ()}, ensure_ascii=False))
        for c in CONTURI:
            o = citeste_octeti(cale_lacat(c)); info = interpreteaza(o)
            print(json.dumps({"cont": c, "lacat": "liber" if o is None else info, "titular": None if o is None else stare_titular(info),
                              "amprenta": None if o is None else amprenta(o)}, ensure_ascii=False))
        return 0
    cale = cale_lacat(a.cont); o = citeste_octeti(cale)
    if o is None: print("LIBER (nu exista lacat)"); return 0
    if amprenta(o) != a.amprenta.strip().lower(): print("REFUZ: lacatul s-a schimbat fata de amprenta verificata; ruleaza din nou `stare`"); return 1
    tv = (a.tab_verificat or "").strip() or None
    r = _sparge_daca_mort(cale, asteptat=o, tab_verificat=tv)
    if r == "spart": print("SPART (titular dovedit mort, amprenta verificata" + (", tab verificat de om)" if tv else ", bariera confirmata)")); return 0
    if r == "browser":
        print("REFUZ: browser (titular mort, dar tab-ul nu a confirmat bariera: comenzi vechi pot fi inca in browser). Verifica tab-ul, apoi "
              "elibereaza-mort ... --tab-verificat \"<ce ai verificat>\""); return 1
    if r == "liber": print("LIBER (eliberat intre timp)"); return 0
    print(f"REFUZ: {r} ({json.dumps(interpreteaza(o), ensure_ascii=False)}); un lacat cu titular viu / necunoscut nu se sparge din unealta")
    return 1


if __name__ == "__main__":
    sys.exit(main())
