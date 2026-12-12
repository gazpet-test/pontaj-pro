# Instalarea si revenirea uneltelor WhatsApp de pe server cu lacatul tab-ului, SUB GARDA DE MENTENANTA (r2, dupa Jakarinos r1 P1-3 / P2-4).
#   python -I -X utf8 wa_mentenanta.py instaleaza --config <instalare.json> --da [--accepta-nevazute <pid,pid>]
#   python -I -X utf8 wa_mentenanta.py revino     --config <instalare.json> --backup <dosar backup> --da [--accepta-nevazute ...]
#   python -I -X utf8 wa_mentenanta.py recupereaza --config <instalare.json> --backup <dosar backup> --da [--accepta-nevazute ...]
#      (r4, Jakarinos r4 P2: calea manuala dupa STARE_BLOCATA — vezi recupereaza())
# instalare.json: {"live": <dosarul uneltelor>, "nou": <copiile noi>, "lacat": <dosarul lacatului tab-ului>, "fisiere": [ordinea],
#                  "baza_sha256": <fisier sha256sum al live de dinainte>, "nou_sha256": <fisier sha256sum al copiilor>, "nume_extra": [...]}
# Garda (aceeasi la instalare si la revenire):
#   1. marcaj de mentenanta creat atomic in dosarul lacatului (o singura mentenanta odata) + AMBELE lacate de tab (uneltele noi si colectorul asteapta /
#      refuza); ocupat = refuz, nimic atins.
#   2. fisierele vechi se MUTA (rename atomic) in dosarul de backup: din clipa asta nicio lansare a versiunii vechi nu mai poate porni (fisier lipsa);
#   3. abia DUPA mutare, enumerarea Windows VERIFICATA a proceselor (canar propriu vazut, propriul pid vazut, JSON valid, interpretoare fara linie
#      de comanda = refuz, daca omul nu le accepta explicit): orice proces WhatsApp (pornit inainte de mutare) = revenire + refuz;
#   4. copiile noi se pun (copie temporara + sha256 + rename fara suprascriere), se verifica (sha256, sintaxa), apoi se elibereaza garda.
# Esec intermediar: revenire automata in ordinea „scot TOATE fisierele noi, apoi pun la loc vechile” (niciodata vechi + noi impreuna); daca nici
# revenirea nu reuseste: STARE_BLOCATA — garda (marcajul + lacatele tab-ului) RAMANE, deci nicio unealta noua nu porneste; detalii in stare.json.
# Revenirea (revino) cere manifestul complet: fiecare original din backup cu sha256-ul din manifest, fiecare fisier live = exact versiunea instalata.
# Nu porneste nicio unealta, nu deschide Edge, nu trimite nimic, nu scrie in BD.
import os, sys, json, time, hashlib, shutil, subprocess, uuid, argparse, ast, datetime

AICI = os.path.dirname(os.path.abspath(__file__))
COD_REFUZ, COD_BLOCAT, COD_CONFIG = 3, 5, 2
_HOOKS = {}
PS_ENUM = ("[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding $false; "
           "Get-CimInstance Win32_Process | Select-Object ProcessId,ParentProcessId,Name,CommandLine,"
           "@{n='Creat';e={$_.CreationDate.ToUniversalTime().ToString('o')}} | ConvertTo-Json -Compress")
INTERPRETOARE = ("python.exe", "pythonw.exe", "py.exe", "bash.exe", "sh.exe", "node.exe", "cmd.exe", "powershell.exe", "pwsh.exe", "wscript.exe", "cscript.exe")


class Refuz(Exception):
    pass


class Blocat(Exception):
    pass


def _punct(n):
    f = _HOOKS.get(n)
    if f is not None: f()


def sha(cale):
    h = hashlib.sha256()
    with open(cale, "rb") as f:
        for b in iter(lambda: f.read(1 << 20), b""): h.update(b)
    return h.hexdigest()


def citeste_sha256sum(cale):
    """fisier `sha256sum`: <hex>  <nume> -> {nume: hex}"""
    r = {}
    for l in open(cale, encoding="utf-8"):
        l = l.strip()
        if not l: continue
        h, _, n = l.partition(" ")
        n = n.strip().lstrip("*").strip()
        if len(h) != 64 or not n or os.path.basename(n) != n: raise Refuz(f"manifest invalid: {cale}")
        r[n] = h.lower()
    return r


def _scrie_json_atomic(cale, d):
    tmp = f"{cale}.tmp.{uuid.uuid4().hex}"
    with open(tmp, "w", encoding="utf-8") as f: json.dump(d, f, ensure_ascii=False, indent=1); f.flush(); os.fsync(f.fileno())
    os.replace(tmp, cale)


def _muta(src, dst):
    """rename atomic fara suprascriere (Windows: MoveFileEx fara REPLACE)."""
    if os.path.exists(dst): raise FileExistsError(dst)
    os.rename(src, dst)


# ----------------------------------------------------------------------------------------------------------------------- procesele (verificat)
def _imagine(pid):
    try:
        import ctypes
        from ctypes import wintypes
        k = ctypes.WinDLL("kernel32", use_last_error=True)
        k.OpenProcess.restype = wintypes.HANDLE
        h = k.OpenProcess(0x1000, False, int(pid))
        if not h: return None
        try:
            buf = ctypes.create_unicode_buffer(1024); n = wintypes.DWORD(1024)
            return buf.value if k.QueryFullProcessImageNameW(h, 0, buf, ctypes.byref(n)) else None
        finally: k.CloseHandle(h)
    except Exception: return None


def enumera(comanda=None):
    """[{ProcessId, ParentProcessId, Name, CommandLine}] VERIFICAT: comanda reusita, JSON valid, propriul pid si un canar pornit acum vizibile
    cu linia de comanda. Altfel Refuz (enumerarea nu dovedeste nimic)."""
    nonce = "WA_CANAR_" + uuid.uuid4().hex
    canar = subprocess.Popen([sys.executable, "-I", "-c", "import time; time.sleep(120)", nonce], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    try:
        cmd = comanda or ["powershell", "-NoProfile", "-NonInteractive", "-Command", PS_ENUM]
        try: r = subprocess.run(cmd, capture_output=True, timeout=120)
        except (OSError, subprocess.TimeoutExpired) as e: raise Refuz(f"enumerarea proceselor a esuat ({type(e).__name__})")
        if r.returncode != 0: raise Refuz(f"enumerarea proceselor a esuat (cod {r.returncode})")
        try: lst = json.loads(r.stdout.decode("utf-8"))
        except (UnicodeDecodeError, ValueError): raise Refuz("enumerarea proceselor: iesire invalida (JSON / codare)")
        if isinstance(lst, dict): lst = [lst]
        if not isinstance(lst, list) or not all(isinstance(x, dict) and isinstance(x.get("ProcessId"), int) for x in lst):
            raise Refuz("enumerarea proceselor: forma neasteptata")
        pids = {x["ProcessId"]: x for x in lst}
        if canar.pid not in pids or nonce not in (pids[canar.pid].get("CommandLine") or ""):
            raise Refuz("enumerarea proceselor nu vede canarul (linia de comanda a unui proces pornit acum) - nu dovedeste nimic")
        if os.getpid() not in pids or not pids[os.getpid()].get("CommandLine"): raise Refuz("enumerarea proceselor nu vede procesul curent")
        return lst, canar.pid
    finally:
        canar.kill(); canar.wait()


def procese_wa(nume, accepta_nevazute=(), comanda=None):
    """(gasite, nevazute): procesele a caror linie de comanda contine un nume de unealta / script WhatsApp (in afara de noi si de enumerator) si
    interpretoarele FARA linie de comanda vizibila (alt utilizator / protejate) neacceptate explicit de om."""
    lst, canar = enumera(comanda)
    eu = {os.getpid(), canar}
    # stramosii (shell-ul care a pornit instalarea): parintele e acceptat doar daca e creat INAINTEA copilului (pid refolosit = nu e parinte)
    stramosi = set(); p = os.getpid(); dupa_pid = {x["ProcessId"]: x for x in lst}
    while p in dupa_pid and p not in stramosi:
        stramosi.add(p); pp = dupa_pid[p].get("ParentProcessId")
        if pp not in dupa_pid or not dupa_pid[pp].get("Creat") or not dupa_pid[p].get("Creat") or dupa_pid[pp]["Creat"] > dupa_pid[p]["Creat"]: break
        p = pp
    chei = [n.lower() for n in nume if n]
    gasite, nevazute = _clasifica(lst, eu, stramosi, chei, accepta_nevazute)
    if nevazute:   # un proces abia pornit / pe cale sa iasa poate aparea fara linie de comanda: a doua enumerare decide pentru acele pid-uri
        time.sleep(1.5)
        lst2, canar2 = enumera(comanda)
        al_doilea = {x["ProcessId"]: x for x in lst2}
        nev_pid = {x["pid"] for x in nevazute}
        g2, n2 = _clasifica([al_doilea[p] for p in nev_pid if p in al_doilea], eu | {canar2}, stramosi, chei, accepta_nevazute)
        gasite += g2; nevazute = n2
    return gasite, nevazute


def _clasifica(lst, eu, stramosi, chei, accepta_nevazute):
    gasite, nevazute = [], []
    for x in lst:
        pid = x["ProcessId"]
        if pid in eu or pid in stramosi: continue
        cl = x.get("CommandLine")
        if not isinstance(cl, str) or not cl.strip():                 # lipsa / goala / doar spatii = nevazuta (nu „nimic de cautat”)
            if str(x.get("Name") or "").lower() in INTERPRETOARE and pid not in accepta_nevazute:
                nevazute.append({"pid": pid, "nume": x.get("Name"), "parinte": x.get("ParentProcessId"), "imagine": _imagine(pid)})
            continue
        if "powershell" in str(x.get("Name") or "").lower() and "Get-CimInstance Win32_Process" in cl: continue   # enumeratorul
        if "wa_mentenanta.py" in cl.lower(): continue                 # lansarea instalarii (shell-ul parinte din Git Bash nu e mereu in lantul de ppid)
        if any(k in cl.lower() for k in chei): gasite.append({"pid": pid, "nume": x.get("Name"), "linie": cl[:200]})
    return gasite, nevazute


def nume_de_cautat(cfg):
    n = set(cfg.get("nume_extra") or [])
    for d in (cfg["live"],):
        try:
            for f in os.listdir(d):
                if f.endswith((".py", ".sh")): n.add(f)
        except OSError: raise Refuz(f"dosarul live nu se poate lista: {d}")
    n.update(f for f in cfg["fisiere"] if f.endswith((".py", ".sh")))
    return sorted(n)


# ----------------------------------------------------------------------------------------------------------------------- garda de mentenanta
class Garda:
    """marcaj de mentenanta + ambele lacate de tab, luate atomic (acelasi format ca wa_lacat)."""

    def __init__(self, dosar_lacat, scop):
        self.d = dosar_lacat; self.scop = scop; self.tok = uuid.uuid4().hex; self.luate = []
        sys.path.insert(0, AICI)
        import wa_lacat as WL
        self.WL = WL

    def _continut(self, ce):
        return json.dumps({"pid": os.getpid(), "la": self.WL._iso_acum(), "unealta": f"mentenanta:{self.scop}", "token": self.tok,
                           "proc_creat": self.WL.creare_proprie(), "ce": ce}).encode("utf-8")

    def ia(self):
        os.makedirs(self.d, exist_ok=True)
        try:
            for nume in ("wa_mentenanta.lock", "wa_tab_owner.lock", "wa_tab_asistent.lock"):
                cale = os.path.join(self.d, nume); c = self._continut(nume)
                self.luate.append((cale, c))                          # inainte de creare: o intrerupere dupa rename e curatata (scoatere verificata)
                if not self.WL.creeaza_atomic(cale, c, self.tok):
                    self.luate.pop()
                    info = self.WL.citeste_lacat(cale)
                    raise Refuz(f"ocupat: {nume} ({json.dumps(info, ensure_ascii=False)[:200]}) - asteapta sa se termine / verificare umana (wa_lacat.py stare)")
        except BaseException:
            self.elibereaza(); raise

    def elibereaza(self):
        ok = True
        for cale, c in reversed(self.luate):
            o = self.WL.citeste_octeti(cale)
            if o is None: continue                                    # nu a apucat sa fie creat
            if o != c or self.WL.sterge_daca_identic(cale, c) != "scos": ok = False   # al altcuiva / nescos: nu se atinge, se raporteaza
        self.luate = []
        return ok


# ----------------------------------------------------------------------------------------------------------------------- instalarea
def _verifica_sintaxa(cale):
    if cale.endswith(".py"):
        ast.parse(open(cale, encoding="utf-8").read(), filename=cale)
    elif cale.endswith(".sh"):
        b = shutil.which("bash")
        if b and subprocess.run([b, "-n", cale], capture_output=True).returncode != 0: raise Refuz(f"sintaxa bash invalida: {os.path.basename(cale)}")


def _pune(src, dst, h):
    """copie temporara + sha256 + rename fara suprascriere."""
    tmp = f"{dst}.tmp_inst.{uuid.uuid4().hex}"
    shutil.copyfile(src, tmp)
    try:
        if sha(tmp) != h: raise Refuz(f"copia lui {os.path.basename(src)} nu are sha256-ul asteptat")
        _muta(tmp, dst)
    finally:
        if os.path.exists(tmp): os.unlink(tmp)


def _stare(bak, **kw):
    p = os.path.join(bak, "stare.json")
    d = json.load(open(p, encoding="utf-8")) if os.path.exists(p) else {}
    d.update(kw); d["actualizat"] = datetime.datetime.now().isoformat(timespec="seconds"); _scrie_json_atomic(p, d)


def _stare_sigur(bak, **kw):
    try: _stare(bak, **kw)
    except Exception: pass


def _incarca_cfg(cale):
    cfg = json.load(open(cale, encoding="utf-8"))
    for k in ("live", "nou", "lacat", "fisiere", "baza_sha256", "nou_sha256"):
        if k not in cfg: raise Refuz(f"config: lipseste {k}")
    if not cfg["fisiere"] or len(set(cfg["fisiere"])) != len(cfg["fisiere"]) or any(os.path.basename(f) != f or f.startswith(".") for f in cfg["fisiere"]):
        raise Refuz("config: lista de fisiere invalida")
    return cfg


def verifica(cfg, accepta_nevazute=(), comanda_enum=None):
    """Doar citire: pasul 0 al instalarii + enumerarea proceselor. Nu scrie nimic, nu ia garda."""
    _verifica_baza(cfg)
    return procese_wa(nume_de_cautat(cfg) + list(cfg["fisiere"]), accepta_nevazute, comanda_enum)


def _verifica_baza(cfg):
    L, N, F = cfg["live"], cfg["nou"], cfg["fisiere"]
    baza, nou = citeste_sha256sum(cfg["baza_sha256"]), citeste_sha256sum(cfg["nou_sha256"])
    for f in F:
        if f not in nou: raise Refuz(f"{f} lipseste din manifestul copiilor noi")
        if sha(os.path.join(N, f)) != nou[f]: raise Refuz(f"copia noua {f} nu mai e cea testata (sha256)")
        lv = os.path.join(L, f)
        if f in baza:
            if not os.path.isfile(lv) or sha(lv) != baza[f]: raise Refuz(f"{f} live s-a schimbat fata de baza (refa pachetul, nu suprascrie)")
        elif os.path.exists(lv): raise Refuz(f"{f} exista deja live, dar nu e in baza")
    return baza, nou


def instaleaza(cfg, accepta_nevazute=(), comanda_enum=None):
    L, N, F = cfg["live"], cfg["nou"], cfg["fisiere"]
    # 0. verificari fara nicio scriere: copiile noi = cele testate; live = baza din care s-au facut (sau lipsa pentru fisierele noi)
    baza, nou = _verifica_baza(cfg)
    bak = os.path.join(L, ".bak_lacat_" + datetime.datetime.now().strftime("%m%d_%H%M%S") + "_" + uuid.uuid4().hex[:6])
    os.makedirs(bak)                                                  # inaintea garzii: un esec aici nu lasa garda luata
    g = Garda(cfg["lacat"], "instalare"); g.ia()
    mutate, puse = [], []
    try:
        manifest = {"versiune": 2, "live": L, "fisiere": {f: {"original": baza.get(f), "instalat": nou[f]} for f in F},
                    "ordine": F, "creat_la": datetime.datetime.now().isoformat(timespec="seconds")}
        _scrie_json_atomic(os.path.join(bak, "manifest.json"), manifest)
        _stare(bak, faza="mutare_vechi", complet=False)
        # 2. vechile se MUTA in backup (o lansare noua a versiunii vechi nu mai gaseste fisierul)
        for f in F:
            if f in baza:
                _muta(os.path.join(L, f), os.path.join(bak, f)); mutate.append(f); _stare(bak, mutate=mutate)
                _punct("dupa_mutare_" + f)
        _punct("dupa_mutari")
        for f in mutate:
            if sha(os.path.join(bak, f)) != baza[f]: raise Refuz(f"backup-ul lui {f} nu are sha256-ul bazei")
        # 3. enumerarea verificata DUPA mutare: orice proces WhatsApp pornit inainte = refuz
        gasite, nevazute = procese_wa(nume_de_cautat(cfg) + list(F), accepta_nevazute, comanda_enum)
        if gasite or nevazute:
            raise Refuz("ruleaza procese WhatsApp / neverificabile: " + json.dumps({"gasite": gasite, "nevazute": nevazute}, ensure_ascii=False)[:1500]
                        + (" — daca omul a verificat procesele nevazute: --accepta-nevazute " + ",".join(str(x["pid"]) for x in nevazute) if nevazute and not gasite else ""))
        # 4. copiile noi
        _stare(bak, faza="punere_noi")
        for f in F:
            _pune(os.path.join(N, f), os.path.join(L, f), nou[f]); puse.append(f); _stare(bak, puse=puse)
            _punct("dupa_punere_" + f)
        for f in F:
            lv = os.path.join(L, f)
            if sha(lv) != nou[f]: raise Refuz(f"verificare esuata: {f}")
            _verifica_sintaxa(lv)
        _stare(bak, faza="instalat", complet=True)
    except BaseException as e:
        motiv = f"{type(e).__name__}: {e}" if not isinstance(e, Refuz) else str(e)
        try:
            _revino_partial(L, bak, F, baza, nou, mutate, puse)
        except Exception as e2:
            _stare_sigur(bak, faza="STARE_BLOCATA", motiv=motiv, eroare_revenire=f"{type(e2).__name__}: {e2}")
            raise Blocat(f"{motiv}; revenirea automata a esuat ({type(e2).__name__}: {e2}). Garda (marcaj + lacatele tab-ului) RAMANE: nicio unealta noua "
                         f"nu porneste. Detalii: {os.path.join(bak, 'stare.json')}") from None
        _stare_sigur(bak, faza="revenit_automat", motiv=motiv)
        g.elibereaza()
        if isinstance(e, (Refuz, KeyboardInterrupt, SystemExit)): raise Refuz(f"{motiv} (nimic schimbat: live revenit la baza; backup {bak})") from None
        raise Refuz(f"{motiv} (live revenit la baza; backup {bak})") from None
    if not g.elibereaza(): raise Blocat("instalat, dar garda nu s-a putut elibera (wa_lacat.py stare)")
    return bak


def _revino_partial(L, bak, F, baza, nou, mutate, puse):
    """intai scot TOATE fisierele noi puse (in backup, ca .nou_scos), abia apoi pun la loc vechile mutate; verific live = baza."""
    _punct("revenire_partiala")
    for f in reversed(puse):
        lv = os.path.join(L, f)
        if os.path.exists(lv): _muta(lv, os.path.join(bak, f + ".nou_scos." + uuid.uuid4().hex[:8]))
    _punct("revenire_dupa_scoatere_noi")
    for f in reversed(mutate):
        _muta(os.path.join(bak, f), os.path.join(L, f))
    for f in F:
        lv = os.path.join(L, f)
        if f in baza:
            if not os.path.isfile(lv) or sha(lv) != baza[f]: raise RuntimeError(f"{f} nu e la baza dupa revenire")
        elif os.path.exists(lv): raise RuntimeError(f"{f} (nou) inca exista dupa revenire")


# ----------------------------------------------------------------------------------------------------------------------- recuperarea dupa STARE_BLOCATA
def _manifest_verificat(cfg, bak):
    """manifestul backup-ului, verificat fata de inventarul APROBAT (config: fisiere, baza_sha256, nou_sha256) si fata de dosarul live."""
    mp = os.path.join(bak, "manifest.json")
    if not os.path.isfile(mp): raise Refuz(f"lipseste manifestul: {mp}")
    try: m = json.load(open(mp, encoding="utf-8"))
    except ValueError: raise Refuz("manifest invalid (JSON)")
    if m.get("versiune") != 2 or not isinstance(m.get("fisiere"), dict) or not m.get("ordine"): raise Refuz("manifest invalid")
    if os.path.normcase(os.path.abspath(m.get("live", ""))) != os.path.normcase(os.path.abspath(cfg["live"])): raise Refuz("manifestul e pentru alt dosar live")
    F = m["ordine"]
    if sorted(F) != sorted(m["fisiere"]) or sorted(F) != sorted(cfg["fisiere"]): raise Refuz("manifest incomplet fata de inventarul aprobat")
    baza, nou = citeste_sha256sum(cfg["baza_sha256"]), citeste_sha256sum(cfg["nou_sha256"])
    for f in F:
        e = m["fisiere"][f]
        if not isinstance(e, dict) or e.get("original") != baza.get(f) or e.get("instalat") != nou.get(f):
            raise Refuz(f"manifestul nu corespunde inventarului aprobat (sha256) la {f}: modificat dupa instalare")
    return m, F


def _garda_ramasa(dosar_lacat, WL):
    """[(cale, octeti)] ale garzii ramase, DOAR daca: marcajul de mentenanta exista (se elibereaza ULTIMUL, deci cat exista nicio unealta nu ia
    tab-ul si nicio mentenanta noua nu porneste), lacatele de tab prezente sunt ale ACELEIASI mentenante (acelasi token si pid) — un lacat de tab
    lipsa e acceptat doar cu marcajul prezent (eliberare intrerupta a unei recuperari anterioare / luare intrerupta) —, iar titularul e dovedit
    mort. Altfel Refuz."""
    r, info0 = [], None
    cm = os.path.join(dosar_lacat, "wa_mentenanta.lock"); om = WL.citeste_octeti(cm)
    if om is None: raise Refuz("lipseste marcajul de mentenanta (wa_mentenanta.lock): nu e starea lasata de o mentenanta blocata; verificare umana")
    info0 = WL.interpreteaza(om)
    if not info0 or not str(info0.get("unealta", "")).startswith("mentenanta:") or not info0.get("token"): raise Refuz("wa_mentenanta.lock nu e garda unei mentenante")
    r.append((cm, om))
    for nume in ("wa_tab_owner.lock", "wa_tab_asistent.lock"):
        cale = os.path.join(dosar_lacat, nume); o = WL.citeste_octeti(cale)
        if o is None: continue
        info = WL.interpreteaza(o)
        if not info or info.get("token") != info0["token"] or info.get("pid") != info0.get("pid") or not str(info.get("unealta", "")).startswith("mentenanta:"):
            raise Refuz(f"{nume} e al altei mentenante / al unei unelte (token / pid diferit): verificare umana")
        r.append((cale, o))
    s = WL.stare_titular(info0)
    if s != "mort": raise Refuz(f"titularul garzii (pid {info0.get('pid')}) e {s}: mentenanta poate fi inca in curs; nu se recupereaza")
    return r, info0


def _surse(cfg, bak, F):
    """{sha256: cale} pentru fisierele care pot servi ca sursa: live, backup (recursiv: originale, .nou_scos, revenire_*), copiile noi."""
    ok = set(); src = {}
    for d, rec in ((cfg["live"], False), (bak, True), (cfg["nou"], False)):
        for rad, dirs, fis in (os.walk(d) if rec else [(d, [], os.listdir(d))]):
            for x in fis:
                if not any(x == f or x.startswith(f + ".") for f in F): continue
                c = os.path.join(rad, x)
                if os.path.isfile(c): src.setdefault(sha(c), c)
    return src


def recupereaza(cfg, bak, accepta_nevazute=(), comanda_enum=None):
    """Calea manuala sigura dupa STARE_BLOCATA (instalare sau revenire). (0) INTAI lacatul propriu de recuperare (o singura recuperare odata;
    al unei recuperari moarte se sparge doar cu titular dovedit mort, prin CAS); toate citirile decisive se fac SUB el. Apoi, inainte de orice
    scriere: (1) garda ramasa: marcajul + lacatele de tab ale ACELEIASI mentenante, titular dovedit mort (lacatele de tab lipsa sunt acceptate:
    eliberare intrerupta, marcajul tine tot); (2) manifestul backup-ului = inventarul aprobat (fisiere + sha256 din config); (3) enumerarea
    verificata: niciun proces WhatsApp / interpretor nevazut; (4) reconciliere: tinta = BAZA daca toate originalele se gasesc (live / backup /
    copiile noi, dupa sha256), altfel versiunea INSTALATA; fisier live cu alt sha256 = refuz; (5) intai se scot din live toate fisierele care nu
    sunt tinta, abia apoi se pun cele lipsa — niciodata versiuni amestecate; (6) verificare + a doua enumerare; (7) garda eliberata prin CAS DOAR
    pe octetii verificati, lacatele de tab intai, MARCAJUL ULTIMUL (o intrerupere lasa marcajul: recuperarea se poate relua); (8) jurnal.
    Refuz = nimic schimbat."""
    sys.path.insert(0, AICI)
    import wa_lacat as WL
    L = cfg["live"]
    os.makedirs(cfg["lacat"], exist_ok=True)
    tok = uuid.uuid4().hex; gr = os.path.join(cfg["lacat"], "wa_mentenanta_recuperare.lock")
    gc = json.dumps({"pid": os.getpid(), "la": WL._iso_acum(), "unealta": "mentenanta:recuperare", "token": tok, "proc_creat": WL.creare_proprie()}).encode("utf-8")
    if not WL.creeaza_atomic(gr, gc, tok):
        o = WL.citeste_octeti(gr); info = WL.interpreteaza(o)
        if not o or WL.stare_titular(info) != "mort" or WL.sterge_daca_identic(gr, o) != "scos" or not WL.creeaza_atomic(gr, gc, tok):
            raise Refuz("o alta recuperare e in curs (wa_mentenanta_recuperare.lock, titular viu / necunoscut)")
    _punct("recupereaza_lacat_luat")
    scris, jurnal, rec = False, {"pasi": []}, None
    try:
        garda, titular = _garda_ramasa(cfg["lacat"], WL)
        m, F = _manifest_verificat(cfg, bak)
        gasite, nevazute = procese_wa(nume_de_cautat(cfg) + list(F), accepta_nevazute, comanda_enum)
        if gasite or nevazute:
            raise Refuz("ruleaza procese WhatsApp / neverificabile: " + json.dumps({"gasite": gasite, "nevazute": nevazute}, ensure_ascii=False)[:1500])
        src = _surse(cfg, bak, F)
        live = {f: (sha(os.path.join(L, f)) if os.path.isfile(os.path.join(L, f)) else None) for f in F}
        for f in F:
            if os.path.exists(os.path.join(L, f)) and live[f] is None: raise Refuz(f"{f} live nu e un fisier obisnuit")
            if live[f] is not None and live[f] not in (m["fisiere"][f]["original"], m["fisiere"][f]["instalat"]):
                raise Refuz(f"{f} live are un continut necunoscut (nici original, nici instalat): verificare umana")
        def tinta(cheie): return {f: m["fisiere"][f][cheie] for f in F}
        alegere = None
        for cheie in ("original", "instalat"):
            t = tinta(cheie)
            if all(t[f] is None or t[f] in src for f in F): alegere = cheie; break
        if alegere is None: raise Refuz("nici versiunea de baza, nici cea instalata nu se pot reface complet din fisierele gasite (sha256): verificare umana")
        T = tinta(alegere)
        jurnal = {"la": datetime.datetime.now().isoformat(timespec="seconds"), "titular_mort": titular, "tinta": alegere, "inainte": live, "pasi": []}
        rec = os.path.join(bak, "recuperare_" + datetime.datetime.now().strftime("%H%M%S") + "_" + uuid.uuid4().hex[:6])
        scris = True
        os.makedirs(rec)
        for f in F:                                                   # (5a) scot tot ce nu e tinta
            if live[f] is not None and live[f] != T[f]:
                d = os.path.join(rec, f); _muta(os.path.join(L, f), d); jurnal["pasi"].append(["scos", f, live[f], d])
        _punct("recupereaza_dupa_scoatere")
        for f in F:                                                   # (5b) pun ce lipseste
            if T[f] is not None and not os.path.exists(os.path.join(L, f)):
                _pune(src[T[f]], os.path.join(L, f), T[f]); jurnal["pasi"].append(["pus", f, T[f], src[T[f]]])
        for f in F:                                                   # (6) verificare
            lv = os.path.join(L, f)
            if T[f] is None:
                if os.path.exists(lv): raise Refuz(f"{f} trebuia sa lipseasca")
            elif not os.path.isfile(lv) or sha(lv) != T[f]: raise Refuz(f"verificare esuata dupa recuperare: {f}")
            else: _verifica_sintaxa(lv)
        g2, n2 = procese_wa(nume_de_cautat(cfg) + list(F), accepta_nevazute, comanda_enum)
        if g2 or n2: raise Refuz("procese WhatsApp pornite in timpul recuperarii: " + json.dumps({"gasite": g2, "nevazute": n2}, ensure_ascii=False)[:600])
        for cale, o in reversed(garda):                               # (7) CAS doar pe garda verificata; marcajul (primul in lista) ULTIMUL
            r = WL.sterge_daca_identic(cale, o); jurnal["pasi"].append(["garda", os.path.basename(cale), r])
            if r != "scos": raise Refuz(f"garda {os.path.basename(cale)} nu s-a putut elibera ({r}): s-a schimbat intre timp")
            _punct("recupereaza_garda_" + os.path.basename(cale))
    except BaseException as e:
        if not scris: raise                                           # refuz inainte de orice scriere: nimic schimbat
        jurnal["eroare"] = f"{type(e).__name__}: {e}"
        cj = os.path.join(bak, f"recuperare_{os.path.basename(rec)}.json")
        try: _scrie_json_atomic(cj, jurnal)
        except Exception: pass
        _stare_sigur(bak, faza="STARE_BLOCATA", recuperare_esuata=jurnal["eroare"])
        raise Blocat(f"recuperarea s-a oprit ({jurnal['eroare']}); marcajul de mentenanta RAMANE daca nu apare „scos” in jurnal — se poate relua "
                     f"`recupereaza`; detalii: {cj}") from None
    finally:
        WL.sterge_daca_identic(gr, gc)
    jurnal["dupa"] = {f: T[f] for f in F}
    _scrie_json_atomic(os.path.join(bak, f"recuperare_{os.path.basename(rec)}.json"), jurnal)
    _stare(bak, faza=f"recuperat_{alegere}", complet=(alegere == "instalat"))
    return alegere, rec


# ----------------------------------------------------------------------------------------------------------------------- revenirea (manifest)
def revino(cfg, bak, accepta_nevazute=(), comanda_enum=None):
    L = cfg["live"]
    mp = os.path.join(bak, "manifest.json")
    if not os.path.isfile(mp): raise Refuz(f"lipseste manifestul: {mp}")
    m = json.load(open(mp, encoding="utf-8"))
    st = json.load(open(os.path.join(bak, "stare.json"), encoding="utf-8")) if os.path.exists(os.path.join(bak, "stare.json")) else {}
    if m.get("versiune") != 2 or not isinstance(m.get("fisiere"), dict) or not m.get("ordine"): raise Refuz("manifest invalid")
    if os.path.normcase(os.path.abspath(m.get("live", ""))) != os.path.normcase(os.path.abspath(L)): raise Refuz("manifestul e pentru alt dosar live")
    if st.get("faza") != "instalat" or st.get("complet") is not True: raise Refuz(f"backup-ul nu e al unei instalari complete (faza {st.get('faza')!r})")
    F = m["ordine"]
    if sorted(F) != sorted(m["fisiere"]): raise Refuz("manifest incomplet")
    if sorted(F) != sorted(cfg["fisiere"]):                           # completitudinea fata de inventarul APROBAT (config), nu doar intern
        raise Refuz("manifest incomplet fata de inventarul aprobat: lipsesc " + ", ".join(sorted(set(cfg["fisiere"]) - set(F)))
                    + ("; in plus " + ", ".join(sorted(set(F) - set(cfg["fisiere"]))) if set(F) - set(cfg["fisiere"]) else ""))
    # 1. completitudine + integritate INAINTE de orice scriere
    for f in F:
        e = m["fisiere"][f]; lv = os.path.join(L, f)
        if e.get("original"):
            b = os.path.join(bak, f)
            if not os.path.isfile(b): raise Refuz(f"backup incomplet: lipseste {f}")
            if sha(b) != e["original"]: raise Refuz(f"backup corupt: {f} (sha256)")
        if not os.path.isfile(lv) or sha(lv) != e["instalat"]: raise Refuz(f"{f} live nu mai e versiunea instalata (modificat dupa instalare); revenirea nu suprascrie")
    rev = os.path.join(bak, "revenire_" + datetime.datetime.now().strftime("%H%M%S") + "_" + uuid.uuid4().hex[:6])
    os.makedirs(rev)                                                  # inaintea garzii: un esec aici nu lasa garda luata
    g = Garda(cfg["lacat"], "revenire"); g.ia()
    scoase, puse = [], []
    try:
        for f in F:
            _muta(os.path.join(L, f), os.path.join(rev, f)); scoase.append(f)
            _punct("revino_dupa_scoatere_" + f)
        gasite, nevazute = procese_wa(nume_de_cautat(cfg) + list(F), accepta_nevazute, comanda_enum)
        if gasite or nevazute:
            raise Refuz("ruleaza procese WhatsApp / neverificabile: " + json.dumps({"gasite": gasite, "nevazute": nevazute}, ensure_ascii=False)[:1500])
        for f in F:
            e = m["fisiere"][f]
            if e.get("original"): _pune(os.path.join(bak, f), os.path.join(L, f), e["original"]); puse.append(f)
            _punct("revino_dupa_punere_" + f)
        for f in F:
            e = m["fisiere"][f]; lv = os.path.join(L, f)
            if e.get("original"):
                if sha(lv) != e["original"]: raise Refuz(f"verificare esuata dupa revenire: {f}")
            elif os.path.exists(lv): raise Refuz(f"{f} (nou) inca exista")
    except BaseException as e:
        motiv = str(e) if isinstance(e, Refuz) else f"{type(e).__name__}: {e}"
        try:
            for f in reversed(puse): _muta(os.path.join(L, f), os.path.join(rev, f + ".orig_scos." + uuid.uuid4().hex[:8]))
            if puse:
                # originalele au fost executabile o vreme: o unealta VECHE (fara lacat) poate rula acum. Versiunea instalata nu se republica
                # langa ea: intai enumerarea verificata; proces gasit / enumerare esuata = STARE_BLOCATA (garda ramane, fisierele lipsesc)
                _punct("revino_inainte_de_republicare")
                g2, n2 = procese_wa(nume_de_cautat(cfg) + list(F), accepta_nevazute, comanda_enum)
                if g2 or n2: raise RuntimeError("procese pornite cat originalele erau publicate: " + json.dumps({"gasite": g2, "nevazute": n2}, ensure_ascii=False)[:600])
            for f in reversed(scoase): _muta(os.path.join(rev, f), os.path.join(L, f))
            for f in F:
                if sha(os.path.join(L, f)) != m["fisiere"][f]["instalat"]: raise RuntimeError(f"{f} nu e la versiunea instalata")
        except Refuz as e2:
            raise Blocat(f"{motiv}; enumerarea de dinaintea republicarii a refuzat ({e2}). Garda RAMANE; fisierele instalate sunt in {rev}") from None
        except Exception as e2:
            raise Blocat(f"{motiv}; refacerea starii instalate a esuat / a fost oprita ({type(e2).__name__}: {e2}). Garda RAMANE (nicio unealta noua "
                         f"nu porneste); fisierele instalate sunt in {rev}") from None
        g.elibereaza()
        raise Refuz(f"{motiv} (nimic schimbat: live ramas la versiunea instalata)") from None
    if not g.elibereaza(): raise Blocat("revenit, dar garda nu s-a putut elibera (wa_lacat.py stare)")
    return rev


def main(argv=None):
    ap = argparse.ArgumentParser(prog="wa_mentenanta")
    ap.add_argument("comanda", choices=("verifica", "instaleaza", "revino", "recupereaza"))
    ap.add_argument("--config", required=True); ap.add_argument("--backup"); ap.add_argument("--da", action="store_true")
    ap.add_argument("--accepta-nevazute", default="", help="pid-urile interpretoarelor fara linie de comanda vizibila, verificate de om")
    a = ap.parse_args(argv)
    if not a.da and a.comanda != "verifica": print("Ruleaza cu --da (dupa pasii din RAPORT_r2.md)"); return COD_CONFIG
    try:
        acc = tuple(int(x) for x in a.accepta_nevazute.split(",") if x.strip())
        cfg = _incarca_cfg(a.config)
        if a.comanda == "verifica":
            gasite, nevazute = verifica(cfg, acc)
            print(json.dumps({"baza_si_copii": "OK", "procese_whatsapp": gasite, "interpretoare_nevazute": nevazute}, ensure_ascii=False, indent=1))
            print("VERIFICAT: se poate instala acum" if not gasite and not nevazute else
                  "VERIFICAT: NU acum (procese WhatsApp care ruleaza / interpretoare nevazute de verificat de om)")
            return 0 if not gasite and not nevazute else COD_REFUZ
        if a.comanda == "instaleaza":
            bak = instaleaza(cfg, acc); print(f"INSTALAT (backup + manifest: {bak}). Revenire: wa_mentenanta.py revino --config {a.config} --backup {bak} --da"); return 0
        if not a.backup: print(f"{a.comanda} cere --backup <dosarul afisat la instalare>"); return COD_CONFIG
        if a.comanda == "recupereaza":
            alegere, rec = recupereaza(cfg, a.backup, acc)
            print(f"RECUPERAT (live = versiunea {'de baza' if alegere == 'original' else 'instalata'}; fisierele scoase in {rec}; jurnal in backup; garda eliberata)")
            return 0
        rev = revino(cfg, a.backup, acc); print(f"REVENIT (fisierele instalate mutate in {rev})"); return 0
    except Refuz as e: print(f"REFUZ: {e}"); return COD_REFUZ
    except Blocat as e: print(f"STARE_BLOCATA: {e}"); return COD_BLOCAT
    except (ValueError, OSError) as e: print(f"REFUZ: {type(e).__name__}: {e}"); return COD_REFUZ


if __name__ == "__main__":
    sys.exit(main())
