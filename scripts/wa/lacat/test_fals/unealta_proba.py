# Unealta de proba (doar teste): ia lacatul ca o unealta reala si simuleaza lucrul pe tab prin Playwright-ul FALS (driver copil). Fara browser.
#   python -X utf8 unealta_proba.py <unealta> <cont> <mod> [parametru]
import os, sys, time
AICI = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.environ["WA_LACAT_MODUL"]); sys.path.insert(0, AICI)
import wa_lacat
import playwright
from playwright.sync_api import sync_playwright
if not os.path.abspath(playwright.__file__).startswith(os.path.join(AICI, "playwright")): print("PERICOL: nu e Playwright-ul fals"); sys.exit(9)

u, cont, mod = sys.argv[1], sys.argv[2], sys.argv[3]; par = sys.argv[4] if len(sys.argv) > 4 else ""
J = os.environ.get("FAKE_JURNAL")


def jurnal(t):
    if J:
        with open(J, "a", encoding="utf-8") as f: f.write(f"{t} {u} {os.getpid()} {time.time():.4f} -\n")


def pana_la(varsta):
    while wa_lacat._varsta() < varsta: time.sleep(0.01)


if mod == "kbint":                       # P2-5: Ctrl+C intr-o fereastra a luarii
    def boom(): raise KeyboardInterrupt
    wa_lacat._HOOKS[par] = boom
if mod == "luat_marker":                 # .wa_manual aparut in timpul luarii
    wa_lacat._HOOKS["luat"] = lambda: open(par, "w").close()
if mod == "gardian_lent":                # fereastra larga intre decizia gardianului si restul (intercalarea Jakarinos)
    wa_lacat._HOOKS["gardian_dupa_decizie"] = lambda: time.sleep(float(par or 1))
if mod in ("enter_la", "gardian_lent"):
    wa_lacat.la_termen(lambda st: ("SENT_INCERT_TERMEN" if st == "enter" else "ABORT_TERMEN_INTERN (nimic trimis)", 1))
if mod == "cb_blocat":
    wa_lacat.la_termen(lambda st: time.sleep(3600))
    wa_lacat.la_termen_jurnal(lambda t: time.sleep(3600))
if mod == "driver_tarziu":               # fereastra larga intre pasii gardianului si iesire (acolo r2 elibera deja lacatul)
    wa_lacat._HOOKS["gardian_inainte_de_iesire"] = lambda: time.sleep(4)
if mod == "ajutor_esuat":                # procesul ajutator nu poate porni: lacatul ramane, linia finala o spune
    wa_lacat._HOOKS["ajutor_esuat"] = True
if mod == "copil_sistem":                # 13.12.2026: un proces de sistem inaccesibil apare ca „copil” (ppid refolosit), ca pid 1256
    wa_lacat._HOOKS["instantaneu_extra"] = lambda: [(int(os.environ["PROBA_PID_SISTEM"]), os.getpid())]
    _ps = int(os.environ["PROBA_PID_SISTEM"]); _cr = (wa_lacat._creari_sistem() or {}).get(_ps, (0, None))[1]
    _var = os.environ.get("PROBA_VARIANTA", "")                    # #1408 r2: variantele care TREBUIE refuzate
    _eu = wa_lacat.creare_proprie()
    _val = {"": (os.getpid(), _cr), "mai_nou": (os.getpid(), (_eu or 0) + 10), "egal": (os.getpid(), _eu), "alt_ppid": (os.getpid() + 1, _cr),
            "lipsa": None, "fara_ora": (os.getpid(), None)}.get(_var, (os.getpid(), _cr))
    wa_lacat._HOOKS["creari_extra"] = lambda: {_ps: _val}       # ca in incident: fotografia arata ppid = pid-ul uneltei
    if _var == "esec": wa_lacat._HOOKS["creari_esec"] = True
if mod == "jurnal_termen":
    wa_lacat.la_termen_jurnal(lambda t: jurnal("JURNAL_TERMEN"))

wa_lacat.ia(u, cont=cont)
jurnal("LUAT")
print("LUAT", os.getpid(), flush=True)

if mod in ("tine", "copil_sistem", "kbint", "luat_marker", "cb_blocat", "jurnal_termen", "ajutor_esuat"):
    time.sleep(float(par or 0) if mod == "tine" else (30 if mod in ("cb_blocat", "jurnal_termen", "ajutor_esuat") else 0))
elif mod == "exceptie":
    raise RuntimeError("proba exceptie")
elif mod == "exit3":
    wa_lacat.final(3); print("COD_FINAL", flush=True); sys.exit(3)
elif mod == "driver_lung":               # firul principal blocat intr-o comanda Playwright lunga (driverul scrie efecte pe tab)
    wa_lacat.foloseste()
    with sync_playwright() as p:
        os.environ["FAKE_MOD"] = "pagina"
        pg = p.chromium.connect_over_cdp("http://127.0.0.1:59334").contexts[0].pages[0]
        try: pg.comanda("LUNG", float(par or 30))
        except Exception as e: print("ERR_DUPA", type(e).__name__, flush=True)   # nu respecta anularea: incearca sa scrie dupa
        print("INCA_SCRIU", flush=True)
        try: pg.comanda("DUPA", 1)
        except Exception: pass
        time.sleep(30)
elif mod in ("enter_la", "gardian_lent"):  # pas("enter") exact in jurul termenului; ENTER = efect ireversibil pe tab
    wa_lacat.foloseste()
    with sync_playwright() as p:
        os.environ["FAKE_MOD"] = "pagina"
        pg = p.chromium.connect_over_cdp("http://127.0.0.1:59334").contexts[0].pages[0]
        pana_la(float(os.environ.get("PROBA_ENTER_LA", "2")))
        wa_lacat.pas("enter")
        pg.comanda("ENTER", 0.3)
        wa_lacat.final(0); print("SENT_OK", flush=True); sys.exit(0)
elif mod == "driver_tarziu":             # intercalarea Jakarinos r2: firul principal porneste driverul abia DUPA anulare (fara pas / print)
    termen = float(os.environ.get("WA_TERMEN_INTERN", "2"))
    while wa_lacat._varsta() < termen + float(par or 1): sum(range(1000))
    with sync_playwright() as p:
        os.environ["FAKE_MOD"] = "pagina"
        pg = p.chromium.connect_over_cdp("http://127.0.0.1:59334").contexts[0].pages[0]
        pg.comanda("TARZIU", 30)
elif mod == "efect_pendinte":            # Jakarinos r3: driverul trimite o comanda si e INCHIS normal; browserul o aplica dupa iesire
    wa_lacat.foloseste()
    with sync_playwright() as p:
        os.environ["FAKE_MOD"] = "pagina"
        pg = p.chromium.connect_over_cdp("http://127.0.0.1:59334").contexts[0].pages[0]
        pg.comanda("SCURT", 0.06)
elif mod == "trimite_si_mori":           # Jakarinos r4: comanda trimisa, apoi procesul moare brusc (fara atexit): lacatul ramane, titular mort
    wa_lacat.foloseste()
    p = sync_playwright().start()
    os.environ["FAKE_MOD"] = "pagina"
    pg = p.chromium.connect_over_cdp("http://127.0.0.1:59334").contexts[0].pages[0]
    pg.comanda("ORFAN", 0.06)
    p.stop(); os._exit(0)
elif mod == "fara_pas":                  # proces care lucreaza fara puncte de control (doar CPU), dupa termen
    t = time.time() + 30
    while time.time() < t: sum(range(1000))
wa_lacat.final(0); print("GATA", flush=True)
