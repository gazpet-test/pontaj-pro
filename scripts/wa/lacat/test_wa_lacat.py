# Testele lacatului tab-ului WhatsApp (r2), FARA WhatsApp si FARA Edge: dosar de lacat temporar, Playwright FALS cu driver copil (test_fals/).
#   python -X utf8 test_wa_lacat.py [--pr-jurnal <dosar cu wa_jurnal.py din PR #1295>]     -> iesire = numarul de esecuri
# Fiecare test porneste procese reale (Windows); intercalarile din verdictul Jakarinos r1 sunt reproduse cu puncte de intercalare (_HOOKS).
import os, sys, json, time, shutil, subprocess, tempfile, glob, re, argparse

MOD = os.path.dirname(os.path.abspath(__file__)); FALS = os.path.join(MOD, "test_fals"); PY = sys.executable
sys.path.insert(0, MOD); import wa_lacat as WL
ap = argparse.ArgumentParser(); ap.add_argument("--pr-jurnal"); ap.add_argument("--doar"); ARG = ap.parse_args()
REZ = {"PASS": 0, "FAIL": 0}; ESUATE = []


def ok(nume, cond, detalii=""):
    if cond: REZ["PASS"] += 1; print("PASS", nume, flush=True)
    else: REZ["FAIL"] += 1; ESUATE.append(nume); print("FAIL", nume, ("   [" + str(detalii)[:600] + "]") if detalii else "", flush=True)


class Caz:
    def __init__(self):
        self.T = tempfile.mkdtemp(prefix="wa_lacat_t_"); self.L = os.path.join(self.T, "lacat"); self.J = os.path.join(self.T, "jurnal.txt")
        self.M = os.path.join(self.T, ".wa_manual")
        self.env = {k: v for k, v in os.environ.items() if not k.startswith(("WA_", "FAKE_", "PROBA_"))}
        self.env.update(WA_LACAT_TAB_DIR=self.L, WA_MANUAL_FISIER=self.M, FAKE_JURNAL=self.J, WA_LACAT_MODUL=MOD, PYTHONDONTWRITEBYTECODE="1",
                        WA_TERMEN_INTERN="0")
        open(self.J, "w").close()

    def e(self, **kw):
        x = dict(self.env); x.update({k: str(v) for k, v in kw.items()}); return x

    def porneste(self, u, cont, mod, par="", **kw):
        return subprocess.Popen([PY, "-X", "utf8", os.path.join(FALS, "unealta_proba.py"), u, cont, mod, str(par)], env=self.e(**kw),
                                stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True, encoding="utf-8", errors="replace")

    def ruleaza(self, u, cont, mod, par="", timeout=90, **kw):
        p = self.porneste(u, cont, mod, par, **kw)
        try: o, e = p.communicate(timeout=timeout)
        except subprocess.TimeoutExpired: p.kill(); o, e = p.communicate(); return -999, o, e
        return p.returncode, o, e

    def cli(self, *a):
        r = subprocess.run([PY, "-X", "utf8", os.path.join(MOD, "wa_lacat.py"), *a], env=self.env, capture_output=True, text=True, encoding="utf-8")
        return r.returncode, r.stdout, r.stderr

    def lacat(self, cont="asistent"): return os.path.join(self.L, f"wa_tab_{cont}.lock")

    def fara_lacat(self):
        return not glob.glob(os.path.join(self.L, "wa_tab_*.lock")) and not glob.glob(os.path.join(self.L, "*.tmp.*")) and not glob.glob(os.path.join(self.L, "*.scos.*"))

    def jurnal(self):
        r = []
        for l in open(self.J, encoding="utf-8"):
            p = l.split()
            if len(p) >= 4: r.append((p[0], p[1], int(p[2]), float(p[3]), p[4] if len(p) > 4 else ""))
        return r

    def asteapta_fisier(self, f, sec=15):
        t = time.time() + sec
        while time.time() < t:
            if os.path.exists(f): return True
            time.sleep(0.05)
        return False

    def sterge(self): shutil.rmtree(self.T, ignore_errors=True)


def ultima(o):
    l = [x for x in (o or "").splitlines() if x.strip()]
    return l[-1] if l else ""


def fara_suprapunere(rand, minim=2):
    """intervalele de folosire a tab-ului (prima..ultima linie de driver, pe pid-ul uneltei) nu se suprapun"""
    iv = {}
    for tip, et, pid, ts, x in rand:
        if tip in ("IN", "OUT", "START", "EF", "END"):
            a, b = iv.get(pid, (ts, ts)); iv[pid] = (min(a, ts), max(b, ts))
    s = sorted(iv.values())
    return len(s) >= minim and all(s[i][1] <= s[i + 1][0] for i in range(len(s) - 1)), s


def proces_viu(pid):
    return WL._proces(pid)[0] == "viu"


def sectiune(t): print("==", t, flush=True)


def vrea(lit): return not ARG.doar or ARG.doar in lit


# ----------------------------------------------------------------------------------------------------------------------------------------
if vrea("A"):
    sectiune("A: luare / eliberare, inclusiv ferestrele de intrerupere (P2-5)")
    c = Caz()
    rc, o, e = c.ruleaza("proba", "asistent", "tine", 1); ok("A1 iesire normala: rc 0, lacat eliberat, fara resturi", rc == 0 and c.fara_lacat(), (rc, o, e))
    rc, o, e = c.ruleaza("proba", "asistent", "exceptie"); ok("A2 exceptie neprinsa: lacat eliberat", rc == 1 and c.fara_lacat(), (rc, e))
    rc, o, e = c.ruleaza("proba", "asistent", "exit3"); ok("A3 sys.exit(3): rc 3, ultima linie a uneltei, lacat eliberat", rc == 3 and ultima(o) == "COD_FINAL" and c.fara_lacat(), (rc, o))
    for h in ("inregistrat", "dupa_tmp", "dupa_rename", "luat"):
        rc, o, e = c.ruleaza("proba", "asistent", "kbint", h)
        ok(f"A4 Ctrl+C in fereastra '{h}' a luarii: niciun lacat / temporar ramas", c.fara_lacat() and "LUAT" not in o, (rc, o, e[-300:], os.listdir(c.L) if os.path.isdir(c.L) else None))
    # A5: lacatul nostru nu e niciodata vizibil gol / partial (cititor continuu cat 12 procese il iau si il elibereaza)
    goale, citiri, ps = 0, 0, [c.porneste(f"p{i}", "asistent", "tine", 0, WA_LACAT_ASTEPTARE=60) for i in range(12)]
    while any(p.poll() is None for p in ps):
        try:
            with open(c.lacat(), "rb") as f: o = f.read()
        except OSError: o = None                                  # lipsa / in curs de mutare (Windows): nu e o lectura
        if o is not None:
            citiri += 1
            i = WL.interpreteaza(o)
            if not i or not i.get("token"): goale += 1
    for p in ps: p.communicate()
    ok("A5 luare atomica: zero lecturi goale / partiale ale lacatului (cititor continuu)", goale == 0 and citiri > 0 and c.fara_lacat(), (goale, citiri))
    # A6: stergerea esueaza (fisierul tinut deschis) -> NU se ignora: stderr + wa_lacat_erori.log, lacatul ramane al titularului
    p = c.porneste("tinut", "asistent", "tine", 2)
    c.asteapta_fisier(c.lacat()); time.sleep(0.5)
    f = open(c.lacat(), "rb")                                    # Windows: fara FILE_SHARE_DELETE -> rename / unlink refuzat
    o, e = p.communicate(timeout=30); time.sleep(0.2)
    pastrat = WL.interpreteaza(f.read()); f.close()
    log = open(os.path.join(c.L, "wa_lacat_erori.log"), encoding="utf-8").read() if os.path.exists(os.path.join(c.L, "wa_lacat_erori.log")) else ""
    ok("A6 eliberare esuata = raportata (LACAT_NEELIBERAT + jurnal eliberare_esuata), nu marcata eliberata", "LACAT_NEELIBERAT" in e and "eliberare_esuata" in log and os.path.exists(c.lacat()) and pastrat and pastrat.get("unealta") == "tinut", (e[-300:], log[-300:]))
    os.unlink(c.lacat())
    p = c.porneste("tinut2", "asistent", "tine", 1)
    c.asteapta_fisier(c.lacat()); time.sleep(0.6)
    f = open(c.lacat(), "rb"); time.sleep(1.2); f.close()           # tinut 1.2 s < REINCERCARI_S: eliberarea reincearca si reuseste
    o, e = p.communicate(timeout=30)
    ok("A7 cititor care tine fisierul deschis scurt: eliberarea reincearca si reuseste", p.returncode == 0 and c.fara_lacat() and "NEELIBERAT" not in e, (e[-300:],))
    c.sterge()

if vrea("B"):
    sectiune("B: concurenta")
    c = Caz()
    pa = c.porneste("A", "asistent", "tine", 4); c.asteapta_fisier(c.lacat())
    rc, o, e = c.ruleaza("B", "asistent", "tine", 0, WA_LACAT_ASTEPTARE=20); pa.communicate()
    ok("B1 al doilea asteapta si ia tab-ul dupa primul", rc == 0 and "astept" in e and "GATA" in o and c.fara_lacat(), (rc, o, e))
    pa = c.porneste("A", "asistent", "tine", 6); c.asteapta_fisier(c.lacat())
    rc, o, e = c.ruleaza("B", "asistent", "tine", 0, WA_LACAT_ASTEPTARE=2)
    info = WL.citeste_lacat(c.lacat()); pa.communicate()
    ok("B2 asteptare scurta: ABORT_TAB_OCUPAT cod 4, lacatul primului intact", rc == 4 and ultima(o).startswith("ABORT_TAB_OCUPAT") and "LUAT" not in o and info and info.get("unealta") == "A", (rc, o))
    pa = c.porneste("A", "asistent", "tine", 3); c.asteapta_fisier(c.lacat())
    rc, o, e = c.ruleaza("B", "owner", "tine", 0, WA_LACAT_ASTEPTARE=1); pa.communicate()
    ok("B3 conturi diferite nu se blocheaza", rc == 0 and c.fara_lacat(), (rc, o))
    open(c.J, "w").close()
    # C: 6 procese, fiecare tine tab-ul (HOLD 1 s prin driverul fals) -> pe rand
    ps = []
    for i in range(6):
        ps.append(subprocess.Popen([PY, "-X", "utf8", "-c",
            "import os,sys; sys.path.insert(0, os.environ['WA_LACAT_MODUL']); sys.path.insert(0, sys.argv[1]); import wa_lacat; "
            "from playwright.sync_api import sync_playwright; wa_lacat.ia('stres', cont='asistent')\n"
            "with sync_playwright() as p:\n  try: p.chromium.connect_over_cdp('http://127.0.0.1:59334')\n  except Exception: pass\n"
            "wa_lacat.final(0); print('GATA')", FALS], env=c.e(WA_LACAT_ASTEPTARE=60, FAKE_TINE=1, FAKE_ETICHETA=f"s{i}"),
            stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True))
    outs = [p.communicate(timeout=120) for p in ps]
    fs, iv = fara_suprapunere(c.jurnal(), 6)
    ok("C1 6 procese simultan: tab-ul folosit pe rand, FARA suprapunere (inclusiv efectele driverului)", fs and all(p.returncode == 0 for p in ps) and c.fara_lacat(), (iv, [o[1][-200:] for o in outs]))
    c.sterge()

if vrea("E"):
    sectiune("E: .wa_manual")
    c = Caz()
    open(c.M, "w").close()
    rc, o, e = c.ruleaza("auto", "asistent", "tine", 0, WA_LACAT_ROL="automat")
    ok("E1 automat + .wa_manual proaspat: PAUZA_MANUAL cod 4, fara lacat", rc == 4 and ultima(o).startswith("PAUZA_MANUAL") and c.fara_lacat(), (rc, o))
    rc, o, e = c.ruleaza("man", "asistent", "tine", 0)
    ok("E2 manual ignora .wa_manual", rc == 0 and "GATA" in o, (rc, o))
    os.utime(c.M, (time.time() - 1200, time.time() - 1200))
    rc, o, e = c.ruleaza("vechi", "asistent", "tine", 0, WA_LACAT_ROL="automat")
    ok("E3 .wa_manual mai vechi de 15 min ignorat", rc == 0, (rc, o))
    os.unlink(c.M)
    rc, o, e = c.ruleaza("auto2", "asistent", "luat_marker", c.M, WA_LACAT_ROL="automat")
    ok("E4 .wa_manual aparut in timpul luarii: PAUZA_MANUAL, tab neatins, lacat eliberat", rc == 4 and "PAUZA_MANUAL" in o and "LUAT" not in o and c.fara_lacat(), (rc, o, e))
    c.sterge()

if vrea("F"):
    sectiune("F: termenul intern = oprire coordonata (P1-1)")
    c = Caz()
    p = c.porneste("K", "asistent", "tine", 30); c.asteapta_fisier(c.lacat()); time.sleep(0.3); p.kill(); p.communicate()
    ok("F0 fara gardian, kill brusc: lacatul RAMANE (motivul gardianului)", os.path.exists(c.lacat()))
    os.unlink(c.lacat())
    rc, o, e = c.ruleaza("G", "asistent", "tine", 30, WA_TERMEN_INTERN=3, timeout=25)
    ok("F1 gardian, fir principal fara driver: ABORT_TERMEN_INTERN cod 1, ultima linie, lacat eliberat", rc == 1 and ultima(o).startswith("ABORT_TERMEN_INTERN") and c.fara_lacat(), (rc, o, e))
    # F2: firul principal BLOCAT intr-o comanda Playwright lunga; B asteapta tab-ul. Niciun efect al lui A dupa ce B a luat tab-ul.
    open(c.J, "w").close()
    pa = c.porneste("A", "asistent", "driver_lung", 30, WA_TERMEN_INTERN=3)
    c.asteapta_fisier(c.lacat()); time.sleep(0.5)
    pb = c.porneste("B", "asistent", "tine", 0, WA_LACAT_ASTEPTARE=40)
    oa, ea = pa.communicate(timeout=40); ob, eb = pb.communicate(timeout=60)
    r = c.jurnal()
    ef_a = [ts for tip, et, pid, ts, x in r if pid == pa.pid and tip in ("EF", "START", "END")]
    luat_b = [ts for tip, et, pid, ts, x in r if pid == pb.pid and tip == "LUAT"]
    ok("F2 comanda Playwright in curs la termen: driverul oprit INAINTE de eliberare; zero efecte ale lui A dupa ce B a luat tab-ul",
       ef_a and luat_b and max(ef_a) < luat_b[0] and pa.returncode == 1 and ultima(oa).startswith("ABORT_TERMEN_INTERN") and c.fara_lacat(),
       (pa.returncode, oa, ea[-300:], max(ef_a) if ef_a else None, luat_b))
    ok("F3 dupa anulare, firul principal nu mai scrie dupa linia gardianului (ERR_DUPA / INCA_SCRIU nu apar dupa ea) si nu mai porneste comenzi",
       not re.search(r"ABORT_TERMEN_INTERN[\s\S]*(ERR_DUPA|INCA_SCRIU)", oa) and not any(x == "DUPA" for tip, et, pid, ts, x in r if pid == pa.pid), (oa,))
    # F4: cursa „inainte / dupa Enter” — decizia gardianului e consecventa cu efectul real (ENTER in jurnal <=> INCERT)
    gresite = []
    for k, la in enumerate((1.6, 1.8, 1.9, 1.95, 2.0, 2.02, 2.05, 2.1, 2.2, 2.4)):
        open(c.J, "w").close()
        rc, o, e = c.ruleaza(f"E{k}", "asistent", "enter_la", "", WA_TERMEN_INTERN=2, PROBA_ENTER_LA=la, timeout=40)
        enter = any(tip == "START" and x == "ENTER" for tip, et, pid, ts, x in c.jurnal())
        u = ultima(o)
        bun = (u == "SENT_OK" and enter and rc == 0) or (u.startswith("SENT_INCERT_TERMEN") and rc == 1) or (u.startswith("ABORT_TERMEN_INTERN") and not enter and rc == 1)
        if not bun or not c.fara_lacat(): gresite.append((la, rc, u, enter))
    ok("F4 cursa pas('enter') / termen (10 momente): niciodata „nimic trimis” cu ENTER executat; lacat eliberat", not gresite, gresite)
    open(c.J, "w").close()
    rc, o, e = c.ruleaza("GL", "asistent", "gardian_lent", 1.5, WA_TERMEN_INTERN=2, PROBA_ENTER_LA=2.3, timeout=40)
    enter = any(tip == "START" and x == "ENTER" for tip, et, pid, ts, x in c.jurnal())
    ok("F5 intercalarea Jakarinos: gardianul a decis „inainte de Enter” si e intarziat; firul principal ajunge la pas('enter') -> se opreste, ENTER NU se executa",
       not enter and ultima(o).startswith("ABORT_TERMEN_INTERN (nimic trimis)") and rc == 1 and c.fara_lacat(), (rc, o, e))
    t0 = time.time(); rc, o, e = c.ruleaza("CB", "asistent", "cb_blocat", "", WA_TERMEN_INTERN=2, timeout=40); dt = time.time() - t0
    ok("F6 callback / jurnal blocate la termen: gardianul nu se blocheaza (iese, lacat eliberat, < 15 s)", rc == 1 and c.fara_lacat() and dt < 15 and ultima(o).startswith("ABORT_TERMEN_INTERN"), (rc, o, dt))
    open(c.J, "w").close()
    rc, o, e = c.ruleaza("JT", "asistent", "jurnal_termen", "", WA_TERMEN_INTERN=2, timeout=40)
    ok("F7 jurnalul uneltei scris la termen (dupa oprirea tab-ului)", rc == 1 and any(tip == "JURNAL_TERMEN" for tip, *_ in c.jurnal()), (rc, o))
    rc, o, e = c.ruleaza("CPU", "asistent", "fara_pas", "", WA_TERMEN_INTERN=2, timeout=40)
    ok("F8 fir principal fara puncte de control (doar calcul): gardianul iese oricum, lacat eliberat", rc == 1 and c.fara_lacat(), (rc, o))
    pa = c.porneste("A", "asistent", "tine", 12); c.asteapta_fisier(c.lacat())
    t0 = time.time(); rc, o, e = c.ruleaza("B", "asistent", "tine", 0, WA_TERMEN_INTERN=12, WA_LACAT_ASTEPTARE=60); dt = time.time() - t0; pa.communicate()
    ok("F9 asteptarea nu mananca termenul: refuz curat (~6 s), nu luare + gardian imediat", rc == 4 and "ABORT_TAB_OCUPAT" in o and "LUAT" not in o and dt < 10, (rc, o, dt))
    c.sterge()

if vrea("G"):
    sectiune("G: lacat ramas, spargere (P1-2)")
    c = Caz()
    def mort(u="K"):
        p = c.porneste(u, "asistent", "tine", 30); c.asteapta_fisier(c.lacat()); time.sleep(0.3); p.kill(); p.communicate()
        return WL.citeste_octeti(c.lacat())
    o0 = mort()
    rc, o, e = c.ruleaza("B", "asistent", "tine", 0, WA_LACAT_ASTEPTARE=2)
    ok("G1 implicit (B): lacatul mort NU se sparge automat; refuz cu indicatia de verificare umana", rc == 4 and "MORT" in o and "stare" in o and WL.citeste_octeti(c.lacat()) == o0, (rc, o))
    rc, o, e = c.cli("stare"); st = [json.loads(x) for x in o.splitlines() if x.startswith("{\"cont")]
    a = [x for x in st if x["cont"] == "asistent"][0]
    ok("G2 `stare` arata titularul mort si amprenta", a["titular"] == "mort" and a["amprenta"] == WL.amprenta(o0), (o,))
    rc, o, e = c.cli("elibereaza-mort", "--cont", "asistent", "--amprenta", "0" * 16)
    ok("G3 CLI cu amprenta gresita: REFUZ, lacat neatins", rc == 1 and o.startswith("REFUZ") and WL.citeste_octeti(c.lacat()) == o0, (rc, o))
    rc, o, e = c.cli("elibereaza-mort", "--cont", "asistent", "--amprenta", a["amprenta"])
    ok("G4 CLI cu amprenta verificata + titular mort: SPART, jurnal wa_lacat_sparte.log", rc == 0 and o.startswith("SPART") and c.fara_lacat() and "titular_mort" in open(os.path.join(c.L, "wa_lacat_sparte.log"), encoding="utf-8").read(), (rc, o))
    pa = c.porneste("A", "asistent", "tine", 5); c.asteapta_fisier(c.lacat()); time.sleep(0.3)
    ov = WL.citeste_octeti(c.lacat())
    rc, o, e = c.cli("elibereaza-mort", "--cont", "asistent", "--amprenta", WL.amprenta(ov)); pa.communicate()
    ok("G5 CLI refuza un titular VIU (chiar cu amprenta corecta)", rc == 1 and "viu" in o, (rc, o))
    mort()
    rc, o, e = c.ruleaza("B", "asistent", "tine", 0, WA_LACAT_SPARGE_MORT=1, WA_LACAT_ASTEPTARE=5)
    ok("G6 WA_LACAT_SPARGE_MORT=1 (A): sparge doar lacatul dovedit mort si continua", rc == 0 and "GATA" in o and c.fara_lacat(), (rc, o, e))
    os.makedirs(c.L, exist_ok=True); open(c.lacat(), "w").close()
    rc, o, e = c.ruleaza("B", "asistent", "tine", 0, WA_LACAT_SPARGE_MORT=1, WA_LACAT_ASTEPTARE=2)
    ok("G7 lacat gol = necunoscut: nespart nici automat", rc == 4 and os.path.exists(c.lacat()), (rc, o)); os.unlink(c.lacat())
    # G8: pid mort, dar driverul (copil) inca viu -> necunoscut, nespart
    q = subprocess.Popen([PY, "-c", "import subprocess,sys,time; c=subprocess.Popen([sys.executable,'-c','import time; time.sleep(40)']); print(c.pid, flush=True); time.sleep(40)"],
                         stdout=subprocess.PIPE, text=True)
    copil = int(q.stdout.readline()); qpid = q.pid; creat = WL._proces(qpid)[1]
    q.kill(); q.wait()
    open(c.lacat(), "w").write(json.dumps({"pid": qpid, "la": WL._iso_acum(), "unealta": "orfan", "token": "x", "proc_creat": creat}))
    s1 = WL.stare_titular(WL.citeste_lacat(c.lacat()))
    rc, o, e = c.ruleaza("B", "asistent", "tine", 0, WA_LACAT_SPARGE_MORT=1, WA_LACAT_ASTEPTARE=2)
    ok("G8 titular mort dar cu proces copil VIU (driverul): necunoscut, nespart nici cu SPARGE_MORT=1", s1 == "necunoscut" and rc == 4 and os.path.exists(c.lacat()), (s1, rc, o))
    subprocess.run(["taskkill", "/F", "/PID", str(copil)], capture_output=True); time.sleep(0.5)
    ok("G9 acelasi lacat dupa ce copilul a murit: mort", WL.stare_titular(WL.citeste_lacat(c.lacat())) == "mort"); os.unlink(c.lacat())
    # G10: pid refolosit (proc_creat diferit) = mort; pid viu cu proc_creat egal = viu
    v = subprocess.Popen([PY, "-c", "import time; time.sleep(30)"]); vc = WL._proces(v.pid)[1]
    ok("G10 pid viu, proc_creat diferit (pid refolosit) = mort", WL.stare_titular({"pid": v.pid, "la": WL._iso_acum(), "proc_creat": vc - 10**7}) == "mort")
    ok("G11 pid viu, proc_creat egal = viu", WL.stare_titular({"pid": v.pid, "la": WL._iso_acum(), "proc_creat": vc}) == "viu")
    ok("G12 lacat fara proc_creat (colector), pid pornit inainte de lacat = viu", WL.stare_titular({"pid": v.pid, "la": "2999-01-01T00:00:00Z"}) == "viu")
    ok("G13 pid inexistent = mort", WL.stare_titular({"pid": 999999, "la": WL._iso_acum()}) == "mort")
    v.kill(); v.wait()
    # G14 (Jakarinos P1-2): A sparge, e suspendat SUB mutex dupa verificare; mutexul „vechi” NU se fura (A e viu); intre timp lacatul mort e
    # inlocuit (incalcare de protocol: om) cu lacatul unui titular VIU -> A, la revenire, nu-l sterge (identitate octet cu octet) si il pune la loc.
    mort()
    sc = os.path.join(c.T, "spargator.py")
    open(sc, "w").write("import os,sys,time; sys.path.insert(0, os.environ['WA_LACAT_MODUL']); import wa_lacat as W\n"
                        "W._HOOKS['sub_mutex_dupa_verificare'] = lambda: (print('SUSPENDAT', flush=True), time.sleep(6))\n"
                        "print('REZ', W._sparge_daca_mort(W.cale_lacat('asistent')), flush=True)\n")
    pa = subprocess.Popen([PY, "-X", "utf8", sc], env=c.env, stdout=subprocess.PIPE, text=True)
    ok("G14a A a verificat titularul mort si e suspendat sub mutex", pa.stdout.readline().strip() == "SUSPENDAT")
    m = c.lacat() + ".sparge"; os.utime(m, (time.time() - 3600, time.time() - 3600))       # mutex „vechi de o ora”
    sb = subprocess.run([PY, "-X", "utf8", "-c", "import os,sys; sys.path.insert(0, os.environ['WA_LACAT_MODUL']); import wa_lacat as W; print(W._sparge_daca_mort(W.cale_lacat('asistent')))"],
                        env=c.env, capture_output=True, text=True)
    ok("G14b B: mutexul vechi dar cu titular VIU nu se fura (mutex_ocupat), lacatul nu e atins", sb.stdout.strip() == "mutex_ocupat" and os.path.exists(m), (sb.stdout, sb.stderr[-300:]))
    viu = subprocess.Popen([PY, "-c", "import time; time.sleep(30)"])
    nou = json.dumps({"pid": viu.pid, "la": WL._iso_acum(), "unealta": "NEW_LIVE_OWNER", "token": "t", "proc_creat": WL._proces(viu.pid)[1]}).encode()
    os.unlink(c.lacat()); open(c.lacat(), "wb").write(nou)
    oa = pa.communicate(timeout=30)[0]
    ok("G14c A revine: NU sterge lacatul titularului nou (identitate diferita), il pune la loc; mutexul eliberat",
       "REZ schimbat" in oa and WL.citeste_octeti(c.lacat()) == nou and not os.path.exists(m)
       and "identitate_diferita" in open(os.path.join(c.L, "wa_lacat_erori.log"), encoding="utf-8").read(), (oa,))
    viu.kill(); viu.wait(); os.unlink(c.lacat())
    # G15: mutex ramas de la un proces MORT = recuperat doar cu dovada; cu titular viu = niciodata (oricat de vechi)
    mort()
    os.makedirs(c.L, exist_ok=True)
    open(m, "w").write(json.dumps({"pid": 999999, "la": WL._iso_acum(), "unealta": "sparge:x", "token": "m", "proc_creat": 1}))
    rc, o, e = c.ruleaza("B", "asistent", "tine", 0, WA_LACAT_SPARGE_MORT=1, WA_LACAT_ASTEPTARE=6)
    ok("G15 mutex de spargere ramas de la un proces mort: recuperat (dovada), apoi lacatul mort spart", rc == 0 and "GATA" in o and c.fara_lacat() and not os.path.exists(m), (rc, o, e))
    # G16: 4 asteptatori sparg concurent acelasi lacat mort: o singura spargere, apoi pe rand
    mort(); n0 = open(os.path.join(c.L, "wa_lacat_sparte.log"), encoding="utf-8").read().count("titular_mort"); open(c.J, "w").close()
    ps = [subprocess.Popen([PY, "-X", "utf8", "-c",
        "import os,sys; sys.path.insert(0, os.environ['WA_LACAT_MODUL']); sys.path.insert(0, sys.argv[1]); import wa_lacat; "
        "from playwright.sync_api import sync_playwright; wa_lacat.ia('sp', cont='asistent')\n"
        "with sync_playwright() as p:\n  try: p.chromium.connect_over_cdp('http://127.0.0.1:59334')\n  except Exception: pass\n"
        "wa_lacat.final(0); print('GATA')", FALS], env=c.e(WA_LACAT_SPARGE_MORT=1, WA_LACAT_ASTEPTARE=60, FAKE_TINE=1, FAKE_ETICHETA=f"sp{i}"),
        stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True) for i in range(4)]
    for p in ps: p.communicate(timeout=120)
    n1 = open(os.path.join(c.L, "wa_lacat_sparte.log"), encoding="utf-8").read().count("titular_mort"); fs, iv = fara_suprapunere(c.jurnal(), 4)
    ok("G16 4 asteptatori concurenti: o singura spargere, apoi pe rand fara suprapunere", n1 == n0 + 1 and fs and c.fara_lacat(), (n0, n1, iv))
    c.sterge()

if vrea("H") and ARG.pr_jurnal:
    sectiune("H: compatibil cu colectorul (wa_jurnal.LacatTab ORIGINAL din PR #1295)")
    c = Caz()
    col = os.path.join(c.T, "colector.py")
    open(col, "w").write("import sys,time; sys.path.insert(0, sys.argv[1]); import wa_jurnal as J\n"
                         "if sys.argv[3] == 'tine':\n  with J.LacatTab(sys.argv[2], 'asistent', 'wa_colector'):\n    print('COLECTOR_LUAT', flush=True); time.sleep(float(sys.argv[4]))\n  print('COLECTOR_ELIBERAT')\n"
                         "else:\n  try: J.LacatTab(sys.argv[2], 'asistent', 'wa_colector').ia(); print('COLECTOR_A_LUAT')\n  except RuntimeError as e: print('COLECTOR_REFUZAT', e)\n")
    pc = subprocess.Popen([PY, "-X", "utf8", col, ARG.pr_jurnal, c.L, "tine", "4"], stdout=subprocess.PIPE, text=True)
    pc.stdout.readline()
    rc, o, e = c.ruleaza("u", "asistent", "tine", 0, WA_LACAT_ASTEPTARE=1)
    ok("H1 colectorul tine tab-ul: unealta refuza (ABORT_TAB_OCUPAT, cod 4)", rc == 4 and "wa_colector" in o, (rc, o))
    rc, o, e = c.ruleaza("u2", "asistent", "tine", 0, WA_LACAT_ASTEPTARE=20); oc = pc.communicate()[0]
    ok("H2 unealta asteapta si ia tab-ul dupa colector", rc == 0 and "COLECTOR_ELIBERAT" in oc and c.fara_lacat(), (rc, o))
    pu = c.porneste("u3", "asistent", "tine", 3); c.asteapta_fisier(c.lacat()); time.sleep(0.3)
    r = subprocess.run([PY, "-X", "utf8", col, ARG.pr_jurnal, c.L, "ia"], capture_output=True, text=True); pu.communicate()
    ok("H3 unealta tine tab-ul: colectorul (LacatTab din PR) primeste TAB_OCUPAT", "COLECTOR_REFUZAT TAB_OCUPAT" in r.stdout and c.fara_lacat(), (r.stdout,))
    c.sterge()

print(f"== REZULTAT: {REZ['PASS']} PASS, {REZ['FAIL']} FAIL" + (f"  esuate: {ESUATE}" if ESUATE else ""), flush=True)
sys.exit(REZ["FAIL"])
