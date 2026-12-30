# Teste pentru coada WhatsApp catre owner (pasul 1). Fara WhatsApp, fara Edge, fara BD, fara retea: uneltele (wa_send / wa_citeste / sonda) sunt
# FALSE, generate intr-un dosar temporar; conversatia owner-ului e un fisier JSON-lines; destinatarul e un numar fals (40700000001).
#   python -X utf8 -m unittest scripts/wa_coada/test_wa_coada.py -v        (din radacina repo-ului; doar Windows: procese, msvcrt)
# Ce se dovedeste: dry-run complet (mod uscat), noaptea, expirarea, destinatar interzis (la adaugare si rand alterat in coada), tab ocupat, esecuri
# inainte de Enter, incert -> verificare (gasit / absent -> o singura retrimitere "(retrimis)" / neconcludent), executor mort inainte si dupa
# lansarea trimiterii (proces omorat cu os._exit), server repornit (randuri in_curs ale unui proces mort), 07:30, 08:15, paznicul, un singur anunt pe zi.
import os, sys, json, time, shutil, sqlite3, tempfile, unittest, subprocess, importlib.util, datetime

AICI = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, AICI)
import wa_coada as W
import wa_coada_sonda as S

OWNER = "40700000001"           # numar FALS (nu exista); nimic din teste nu atinge WhatsApp
PROPRIU = "Asistent Test"

FALS_LACAT = r'''
# wa_lacat FALS (doar teste): pas() / final() inregistrate in apeluri.jsonl; lansatorul wa_coada_trimite.py il inlocuieste pe pas, ca pe cel real
import os, json
def _scrie(d):
    with open(os.path.join(os.environ["FALS_DIR"], "apeluri.jsonl"), "a", encoding="utf-8") as f: f.write(json.dumps(d) + "\n")
def pas(stadiu=None): _scrie({"unealta": "lacat", "pas": stadiu})
def final(rc=0): _scrie({"unealta": "lacat", "final": rc})
'''

FALS_SEND = r'''
import os, sys, json, time
D = os.environ["FALS_DIR"]; sys.path.insert(0, os.environ["FALS_MOD_DIR"]); import wa_coada as W
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__))); import wa_lacat   # ca wa_send.py: modulul de langa el
a = sys.argv[1:]
arg = lambda n: a[a.index(n) + 1] if n in a else None
msg = open(arg("--msg-file"), encoding="utf-8").read()
with open(os.path.join(D, "apeluri.jsonl"), "a", encoding="utf-8") as f:
    f.write(json.dumps({"unealta": "send", "argv": a, "text": msg, "wa_cont": os.environ.get("WA_CONT"), "rol": os.environ.get("WA_LACAT_ROL"),
                        "termen": os.environ.get("WA_TERMEN_INTERN"), "pid": os.getpid()}) + "\n")
p = os.path.join(D, "scenariu_send.json")
sc = json.load(open(p, encoding="utf-8")) if os.path.exists(p) else []
pas = sc.pop(0) if sc else {"cod": "SENT_OK", "rc": 0, "enter": True}
json.dump(sc, open(p, "w", encoding="utf-8"))
import wa_coada_trimite as L                                            # constantele JS ale portii (browserul fals le recunoaste)
def _conv():
    with open(os.path.join(D, "conv.jsonl"), "a", encoding="utf-8") as f:
        f.write(json.dumps({"la": os.environ["WA_COADA_ACUM"], "exp": "Asistent Test", "text": msg.strip()}) + "\n")
TIPURI = ("keydown", "keypress", "keyup")
def _arg_js(s, sfarsit):                                                  # argumentul JSON din expresie_poarta (dupa "({", inainte de ", gel)" / ", null)")
    return json.loads(s[s.rindex(")({") + 2:s.rindex(sfarsit)])
class _Pagina:                                                            # `page` global, ca in wa_send.py (lansatorul il ia din cadrul apelantului)
    def __init__(self, esec):
        self.poarta = None; self.esec = esec; self.keyboard = _Kb(self); self.doc = 1; self.script = None
        self.incarca()
    def incarca(self):
        # ascultatorii de pe window, IN ORDINEA inregistrarii (ai "WhatsApp" din scenariu, pusi la incarcare); "trimite" = unul care ar trimite la Enter
        self.lst = [{"id": f"wa-{i}", "passive": False, "once": False, **x} for i, x in enumerate(pas.get("ascultatori_wa", []))]
    def navigheaza(self):                                                 # document nou: alt context; scriptul de pornire (daca e) pune poarta INAINTEA paginii
        self.doc += 1; self.poarta = None; self.incarca()
        if self.script is not None:
            a = self.script[1]
            self.poarta = {"t": a["t"], "tok": a["tok"], "n": 0, "ultim": None, "nu": 0, "ultim_up": None}
            self.lst = [{"id": "poarta-" + a["tok"], "type": t, "useCapture": True, "passive": False, "once": False} for t in TIPURI] + self.lst
    def tasta_enter(self):                                                # browserul fals: keydown + keyup; poarta ARMATA decide; ce trece trimite caseta
        g = self.poarta
        tarziu = g is not None and time.time() * 1000 > g["t"]
        if g is not None:
            g["n"] += 1; g["nu"] += 1; g["ultim"] = g["ultim_up"] = "blocat" if tarziu else "trecut"
            if pas.get("keyup_trece"): g["ultim_up"] = "trecut"                # keydown inainte de T, keyup dupa (sau invers): fara dovada completa
        # captura pe window, in ordine (keydown): un ascultator al paginii care trimite si e INAINTEA portii trimite oricum; poarta tarzie opreste restul
        for x in self.lst:
            if x["type"] != "keydown" or x.get("useCapture") is not True: continue
            if x["id"].startswith("poarta-"):
                if tarziu: return
            elif x.get("trimite"): _conv(); return
        if tarziu: return
        _conv()
    def scoate_poarta(self):                                              # doar poarta curenta (window.__waCoadaPoarta); o poarta orfana ramane
        if self.poarta is not None: self.lst = [x for x in self.lst if x["id"] != "poarta-" + self.poarta["tok"]]
        self.poarta = None
    def evaluate(self, js, arg=None):
        if js == L.JS_STARE:
            g = self.poarta
            return {k: g[k] for k in ("n", "ultim", "nu", "ultim_up")} if g and g["tok"] == arg else None
        if js == L.JS_SCOATE:
            r = False
            if self.poarta and self.poarta["tok"] == arg: self.scoate_poarta(); r = True
            if pas.get("navigare_dupa_scoate") and not getattr(self, "navigat_la_scoatere", False):   # reincarcare chiar dupa scoatere
                self.navigat_la_scoatere = True; self.navigheaza()
            return r
        raise RuntimeError("js necunoscut")
class _Kb:
    def __init__(self, pg): self.pg = pg
    def press(self, key):
        if key == "Enter": self.pg.tasta_enter()
class _Cdp:                                                               # CDP fals: window cu ascultatorii in ordine (WhatsApp din scenariu + poarta)
    def __init__(self, pg): self.pg = pg; self.asc = []; self.script = False
    def on(self, ev, f): self.asc.append((ev, f))
    def remove_listener(self, ev, f): self.asc.remove((ev, f))
    def pune(self, a):                                                    # JS_POARTA cu inventar (gel): totul intr-un pas, ca in pagina
        pg = self.pg
        p = [x for x in pg.lst if x["type"] in TIPURI and x.get("useCapture") is True]
        pg.scoate_poarta(); p = [x for x in p if x in pg.lst]
        pagina = {t: sum(1 for x in p if x["type"] == t) for t in TIPURI}
        if any(x["id"].startswith("poarta-") for x in p): return {"tok": None, "ok": False, "pagina": pagina, "motiv": "alta poarta a cozii in pagina"}
        scosi = p if not pas.get("nu_muta") else []                       # nu_muta: scoaterea fara efect -> poarta ajunge DUPA ascultatorii paginii
        pg.lst = [x for x in pg.lst if x not in scosi]
        pg.poarta = {"t": a["t"], "tok": a["tok"], "n": 0, "ultim": None, "nu": 0, "ultim_up": None}
        pg.lst += [{"id": "poarta-" + a["tok"], "type": t, "useCapture": True, "passive": False, "once": False} for t in TIPURI]
        if not pas.get("nu_repune"): pg.lst += scosi
        ok = True
        for t in TIPURI:
            s = [x["id"] for x in pg.lst if x["type"] == t and x.get("useCapture") is True]
            if not s or s[0] != "poarta-" + a["tok"] or s[1:] != [x["id"] for x in p if x["type"] == t]: ok = False
        if pas.get("js_refuza"): ok = False                               # verificarea din pagina refuza (CDP ar trece): se respecta
        if pas.get("js_minte"): ok = True                                 # verificarea din pagina gresita: o prinde citirea CDP independenta
        return {"tok": a["tok"], "ok": ok, "pagina": pagina}
    def send(self, metoda, par=None):
        pg = self.pg
        if pas.get("cdp_esec"): raise RuntimeError("cdp")
        if metoda == "Page.getFrameTree": return {"frameTree": {"frame": {"id": "F"}}}
        if metoda == "Page.enable": return {}
        if metoda == "Page.addScriptToEvaluateOnNewDocument":
            if pas.get("script_esec"): return {}
            pg.script = (self, _arg_js(par["source"], ", null)")); self.script = True; return {"identifier": "1"}
        if metoda == "Runtime.enable":                                    # contextele existente: principala (= documentul) + (din scenariu) o lume izolata
            # id-ul numeric e acelasi la fiecare document (refolosit, ca in CDP); doar uniqueId deosebeste documentele
            ctx = [{"id": 1, "uniqueId": f"D{pg.doc}", "auxData": {"isDefault": True, "type": "default", "frameId": "F"}}]
            if "alta_lume" in pas: ctx.append({"id": 2, "uniqueId": "X700", "auxData": {"isDefault": False, "type": "isolated", "frameId": "F"}})
            if pas.get("context_fara_cadru"): ctx.append({"id": 3, "uniqueId": "Y", "auxData": {}})
            for ev, f in list(self.asc):
                if ev == "Runtime.executionContextCreated":
                    for c in ctx: f({"context": c})
            return {}
        if metoda == "Page.removeScriptToEvaluateOnNewDocument":
            if pg.script is not None and pg.script[0] is self: pg.script = None
            return {}
        if metoda == "Runtime.evaluate":
            if "contextId" in par: raise RuntimeError("contextId numeric interzis (se poate refolosi)")
            c = par.get("uniqueContextId")
            if c not in (f"D{pg.doc}", "X700"): raise RuntimeError("uniqueContextId not found")
            if par.get("includeCommandLineAPI"):
                if pg.esec: return {"exceptionDetails": {"text": "pagina inchisa"}}
                v = self.pune(_arg_js(par["expression"], ", gel)"))
                if pas.get("alta_lume_la_punere"): pas["alta_lume"] = [{"type": "keydown", "useCapture": True}]   # extensie aparuta dupa punere
                if pas.get("navigare_la_punere"): pg.navigheaza()                                             # document nou inainte de verificare
                return {"result": {"value": v}}
            return {"result": {"objectId": "window-700" if c == "X700" else f"window-{pg.doc}"}}
        if metoda == "DOMDebugger.getEventListeners" and par["objectId"] == "window-700": return {"listeners": pas["alta_lume"]}
        if metoda == "DOMDebugger.getEventListeners":
            if par["objectId"] != f"window-{pg.doc}": raise RuntimeError("obiect din alt document")
            l = []
            for x in pg.lst:
                e = {k: x[k] for k in ("type", "useCapture", "passive", "once") if k in x}
                if not x.get("fara_functie"): e["originalHandler"] = {"type": "function", "objectId": x["id"]}
                l.append(e)
            return {"listeners": l}
        if metoda == "Runtime.callFunctionOn":
            arg = par["arguments"]
            if par["functionDeclaration"] == L.JS_AI_NOSTRI:
                tok, ids = arg[0]["value"], [a["objectId"] for a in arg[1:]]
                g = pg.poarta
                return {"result": {"value": {"poarta": g is not None, "ai_nostri": [i.startswith("poarta-") for i in ids],
                                             "a_portii": [g is not None and i == "poarta-" + g["tok"] and g["tok"] == tok for i in ids]}}}
            raise RuntimeError("functie necunoscuta")
        return {}
    def detach(self):                                                     # sesiunea inchisa: scriptul ei pentru documente noi dispare
        if self.script and self.pg.script is not None and self.pg.script[0] is self: self.pg.script = None
        with open(os.path.join(D, "apeluri.jsonl"), "a", encoding="utf-8") as f: f.write(json.dumps({"unealta": "cdp", "inchis": True}) + "\n")
class _Ctx:
    def __init__(self, pg): self.pg = pg
    def new_cdp_session(self, p): return _Cdp(self.pg)
page = _Pagina(pas.get("poarta_esec", False))
page.context = _Ctx(page)
if pas.get("pune_oprit_inainte_enter"): open(pas["pune_oprit_inainte_enter"], "w").close()
if pas.get("enter"):
    if pas.get("dormi_inainte_enter"): time.sleep(pas["dormi_inainte_enter"])
    wa_lacat.pas("enter")                                                  # ca wa_send.py: chiar inainte de page.keyboard.press("Enter")
    if pas.get("om_enter_inainte"): page.tasta_enter()                     # omul apasa Enter in tab dupa poarta (o "consuma" daca ar fi de unica folosinta)
    if pas.get("dormi_dupa_poarta"): time.sleep(pas["dormi_dupa_poarta"])  # procesul "suspendat" intre verificare si tasta
    if pas.get("om_enter_dupa_somn"): page.tasta_enter()
    if pas.get("navigare_inainte_enter"): page.navigheaza()               # pagina se reincarca DUPA verificare, inainte de tasta
    page.keyboard.press("Enter")
    with open(os.path.join(D, "apeluri.jsonl"), "a", encoding="utf-8") as f:
        f.write(json.dumps({"unealta": "pagina", "poarta_ramasa": page.poarta is not None, "script_ramas": page.script is not None}) + "\n")
if pas.get("pune_oprit"): open(pas["pune_oprit"], "w").close()      # OPRIT pus de om in timpul trecerii
if pas.get("dormi"): time.sleep(pas["dormi"])
print("CHAT: Owner Test")
if pas.get("fara_cod"): print("Traceback (most recent call last): RuntimeError: driver mort"); sys.exit(1)
print(pas["cod"]); sys.exit(pas["rc"])
'''

FALS_CITESTE = r'''
import os, sys, json
D = os.environ["FALS_DIR"]; sys.path.insert(0, os.environ["FALS_MOD_DIR"]); import wa_coada as W
a = sys.argv[1:]
with open(os.path.join(D, "apeluri.jsonl"), "a", encoding="utf-8") as f:
    f.write(json.dumps({"unealta": "citeste", "argv": a, "wa_cont": os.environ.get("WA_CONT"), "rol": os.environ.get("WA_LACAT_ROL"),
                        "termen": os.environ.get("WA_TERMEN_INTERN")}) + "\n")
p = os.path.join(D, "scenariu_citeste.json")
sc = json.load(open(p, encoding="utf-8")) if os.path.exists(p) else []
pas = sc.pop(0) if sc else {}
json.dump(sc, open(p, "w", encoding="utf-8"))
if pas.get("cod"): print(pas["cod"]); sys.exit(pas.get("rc", 1))
n = int(a[a.index("--n") + 1])
linii = [json.loads(l) for l in open(os.path.join(D, "conv.jsonl"), encoding="utf-8")] if os.path.exists(os.path.join(D, "conv.jsonl")) else []
print("ANTET_OK: numar in antet")
print("CHAT: Owner Test")
for m in linii[-n:]:
    loc = W.ora_locala(W.din_iso(m["la"]))
    if m.get("fara_data"): ora = loc.strftime("%H:%M")                     # media fara data-pre-plain-text: doar ora
    else: ora = loc.strftime("%d.%m.%Y %H:%M")                             # wa_comun.rand_info: "<data> <ora>" din data-pre-plain-text
    if pas.get("forma_bruta") and not m.get("fara_data"): ora = loc.strftime("%H:%M, %d.%m.%Y")
    # exact expresia din wa_citeste.py (media implicita pe contul asistentului); textul cu LF iese pe mai multe randuri
    print(f"[{ora}] {m['exp']}: {m.get('eticheta', '')} {m['text']}".replace("  ", " ").strip())
if not pas.get("fara_citit_ok"): print(f"CITIT_OK ({min(n, len(linii))} randuri)")
sys.exit(0)
'''

FALS_SONDA = r'''
import os, sys, json
D = os.environ["FALS_DIR"]
with open(os.path.join(D, "apeluri.jsonl"), "a", encoding="utf-8") as f:
    f.write(json.dumps({"unealta": "sonda", "wa_cont": os.environ.get("WA_CONT"), "rol": os.environ.get("WA_LACAT_ROL")}) + "\n")
p = os.path.join(D, "scenariu_sonda.json")
sc = json.load(open(p, encoding="utf-8")) if os.path.exists(p) else []
pas = sc.pop(0) if sc else {"cod": "SONDA_OK", "rc": 0}
json.dump(sc, open(p, "w", encoding="utf-8"))
print(pas["cod"]); sys.exit(pas["rc"])
'''


def T(local):
    return W.parse_local(local)


def citeste_b(p):
    with open(p, "rb") as f: return f.read()


def scrie_b(p, b):
    with open(p, "wb") as f: f.write(b)


class Baza(unittest.TestCase):
    def setUp(self):
        self.d = tempfile.mkdtemp(prefix="wa_coada_test_")
        self.fals = os.path.join(self.d, "unelte"); os.makedirs(self.fals)
        for nume, cod in (("fals_wa_send.py", FALS_SEND), ("fals_wa_citeste.py", FALS_CITESTE), ("fals_sonda.py", FALS_SONDA), ("wa_lacat.py", FALS_LACAT)):
            with open(os.path.join(self.fals, nume), "w", encoding="utf-8") as f: f.write(cod)
        os.environ["FALS_DIR"] = self.fals; os.environ["FALS_MOD_DIR"] = AICI
        self.cfg = self.config()

    def tearDown(self):
        shutil.rmtree(self.d, ignore_errors=True)

    def config(self, **extra):
        d = {"versiune": 1, "mod": "test", "owner_numar": OWNER, "dosar_coada": os.path.join(self.d, "coada"), "python": sys.executable,
             "wa_send": os.path.join(self.fals, "fals_wa_send.py"), "wa_coada_trimite": os.path.join(AICI, "wa_coada_trimite.py"), "wa_citeste": os.path.join(self.fals, "fals_wa_citeste.py"),
             "sonda": os.path.join(self.fals, "fals_sonda.py"), "wa_cont": "milmoi", "expeditor_propriu": [PROPRIU], "termen_trimitere_s": 30,
             "termen_citire_s": 30, "termen_sonda_s": 30}
        d.update(extra)
        self.cale_cfg = os.path.join(self.d, "config.json")
        with open(self.cale_cfg, "w", encoding="utf-8") as f: json.dump(d, f)
        self.cfg = W.incarca_config(self.cale_cfg)
        return self.cfg

    def scenariu(self, unealta, pasi):
        with open(os.path.join(self.fals, f"scenariu_{unealta}.json"), "w", encoding="utf-8") as f: json.dump(pasi, f)

    def apeluri(self, unealta=None):
        p = os.path.join(self.fals, "apeluri.jsonl")
        if not os.path.exists(p): return []
        with open(p, encoding="utf-8") as f: r = [json.loads(l) for l in f]
        return [x for x in r if unealta is None or x["unealta"] == unealta]

    def asteapta_apel(self, n=1):
        for _ in range(100):
            if len(self.apeluri("send")) >= n: return self.apeluri("send")[n - 1]["pid"]
            time.sleep(0.1)
        self.fail("unealta falsa nu a pornit")

    def asteapta_mort(self, pid):
        for _ in range(150):
            if W._proces(pid)[0] == "mort": return
            time.sleep(0.1)
        self.fail("unealta falsa nu s-a terminat")

    def conv_adauga(self, la_local, exp, text, **extra):
        with open(os.path.join(self.fals, "conv.jsonl"), "a", encoding="utf-8") as f:
            f.write(json.dumps({"la": W.iso(T(la_local)), "exp": exp, "text": text, **extra}) + "\n")

    def uscat(self, **extra):
        return self.config(mod="uscat", dosar_coada=os.path.join(self.d, "coada_proba"), **extra)

    def adauga(self, tip="rezumat", data="2026-12-21", text="Rezumat test\n1. punct unu\n2. punct doi", acum="2026-12-21 06:00", **kw):
        c = W.Coada(self.cfg.dosar)
        try: return W.adauga(self.cfg, c, tip, data, text, acum=T(acum), **kw)
        finally: c.inchide()

    def ruleaza(self, local):
        fix = T(local)
        return W.ruleaza(self.cfg, lambda: fix)

    def ruleaza_proces(self, local, opriri):
        env = dict(os.environ); env["WA_COADA_TEST_OPRIRE"] = opriri
        return subprocess.run([sys.executable, "-X", "utf8", os.path.join(AICI, "wa_coada.py"), "ruleaza", "--config", self.cale_cfg,
                               "--acum", W.iso(T(local))], env=env, capture_output=True, timeout=120)

    def rand(self, id_):
        c = W.Coada(self.cfg.dosar)
        try: return dict(c.rand(id_))
        finally: c.inchide()

    def randuri(self):
        c = W.Coada(self.cfg.dosar)
        try: return [dict(r) for r in c.db.execute("SELECT * FROM mesaje ORDER BY id")]
        finally: c.inchide()

    def sql(self, q, par=()):
        db = sqlite3.connect(os.path.join(self.cfg.dosar, "coada.sqlite")); db.execute(q, par); db.commit(); db.close()

    def mailuri(self):
        p = os.path.join(self.cfg.dosar, "mail_de_trimis")
        return sorted(os.listdir(p)) if os.path.isdir(p) else []


# ------------------------------------------------------------------------------------------------------------------------------- adaugarea
class TestAdauga(Baza):
    def test_owner_implicit_cod_in_text(self):
        r = self.adauga()
        self.assertTrue(r["ok"]); self.assertEqual(r["cod"], "#D2112"); self.assertFalse(r["existent"])
        row = self.rand(r["id"])
        self.assertEqual(row["text"], "#D2112 Rezumat test\n1) punct unu\n2) punct doi")   # rescris exact ca wa_send (ce se tasteaza)
        self.assertEqual(row["destinatar"], OWNER); self.assertEqual(row["stare"], "de_trimis")
        self.assertEqual(row["expira_la"], W.iso(T("2026-12-21 11:00")))          # rezumatul expira la 11:00

    def test_rezumat_de_maine_pus_aseara_nu_pleaca_aseara(self):
        r = self.adauga(data="2026-12-22", text="Rezumat de maine", acum="2026-12-21 20:00")
        self.assertEqual(self.rand(r["id"])["ora_tinta"], W.iso(T("2026-12-22 07:00")))
        self.ruleaza("2026-12-21 20:05"); self.ruleaza("2026-12-21 21:55")
        self.assertEqual(self.apeluri("send"), [])
        self.ruleaza("2026-12-22 07:00")
        self.assertEqual(self.rand(r["id"])["stare"], "trimis")
        self.assertEqual(self.apeluri("send")[0]["termen"], "30")
        self.config(verificare_0730=True, termen_citire_s=60, termen_sonda_s=40)
        self.ruleaza("2026-12-22 07:31")
        self.assertEqual(len(self.apeluri("sonda")), 1)

    def test_destinatar_interzis(self):
        for alt in ("40700000002", "0700000002", "+40 700 000 002", "grup-123", ""):
            with self.assertRaises(W.Refuz) as e: self.adauga(destinatar=alt)
            self.assertEqual(e.exception.cod, "REFUZ_DESTINATAR")
        self.assertEqual(self.randuri(), [])
        r = self.adauga(destinatar="+40 700 000 001")                             # acelasi numar, alta forma: acceptat
        self.assertEqual(self.rand(r["id"])["destinatar"], OWNER)

    def test_cli_destinatar_interzis(self):
        f = os.path.join(self.d, "t.txt"); scrie_b(f, b"text")
        p = subprocess.run([sys.executable, "-X", "utf8", os.path.join(AICI, "wa_coada.py"), "adauga", "--config", self.cale_cfg, "--tip", "mesaj",
                            "--data", "2099-01-02", "--text-file", f, "--destinatar", "40711111111"], capture_output=True, timeout=60)
        self.assertEqual(p.returncode, 1); self.assertEqual(json.loads(p.stdout)["cod"], "REFUZ_DESTINATAR")
        self.assertEqual(self.randuri(), [])

    def test_idempotent_si_alt_text(self):
        a = self.adauga(); b = self.adauga()
        self.assertTrue(b["existent"]); self.assertEqual(a["id"], b["id"])
        with self.assertRaises(W.Refuz) as e: self.adauga(text="alt rezumat")
        self.assertEqual(e.exception.cod, "REFUZ_CHEIE_ALT_TEXT")
        self.assertEqual(len(self.randuri()), 1)

    def test_reamintiri_si_coduri(self):
        with self.assertRaises(W.Refuz) as e: self.adauga(tip="reamintire", text="x")
        self.assertEqual(e.exception.cod, "REFUZ_ID_PROGRAMARE")
        a = self.adauga(tip="reamintire", text="Suna la X", id_programare="p1", ora_tinta="2026-12-21 09:00")
        b = self.adauga(tip="reamintire", text="Suna la Y", id_programare="p2", ora_tinta="2026-12-21 10:00")
        self.assertEqual((a["cod"], b["cod"]), ("#R2112", "#R2112b"))
        self.assertIsNone(W.re_cod("#R2112").search("#R2112b text"))
        self.assertIsNotNone(W.re_cod("#R2112").search("x #R2112 text"))
        with self.assertRaises(W.Refuz): self.adauga(tip="rezumat", id_programare="p1")

    def test_validari_text_si_ora(self):
        for t, cod in (("", "REFUZ_TEXT_GOL"), ("a\x07b", "REFUZ_TEXT_CONTROL"), ("a‮b", "REFUZ_TEXT_CONTROL"), ("x" * 4000, "REFUZ_TEXT_LUNG")):
            with self.assertRaises(W.Refuz) as e: self.adauga(tip="mesaj", text=t)
            self.assertEqual(e.exception.cod, cod)
        with self.assertRaises(W.Refuz) as e: self.adauga(acum="2026-12-21 11:30")    # rezumatul de azi deja expirat
        self.assertEqual(e.exception.cod, "REFUZ_EXPIRAT")
        with self.assertRaises(W.Refuz) as e: self.adauga(tip="mesaj", ora_tinta="2026-03-29 03:30", data="2026-03-29", acum="2026-03-28 10:00")
        self.assertEqual(e.exception.cod, "REFUZ_ORA")                              # ora inexistenta (ora de vara)
        with self.assertRaises(W.Refuz) as e: self.adauga(tip="mesaj", ora_tinta="2026-12-21 12:00", expira="2026-12-21 11:00")
        self.assertEqual(e.exception.cod, "REFUZ_ORA")

    def test_config_mod_test_cere_unelte_false(self):
        with self.assertRaises(W.EroareConfig): self.config(wa_send=os.path.join(self.fals, "wa_send.py"))
        with self.assertRaises(W.EroareConfig): self.config(wa_cont="razvan")
        with self.assertRaises(W.EroareConfig): self.config(owner_numar="123")


# ------------------------------------------------------------------------------------------------------------------------------- executorul
class TestExecutor(Baza):
    def test_dry_run_complet_mod_uscat(self):
        self.uscat()
        a = self.adauga(); b = self.adauga(tip="reamintire", text="Reamintire test", id_programare="p1", ora_tinta="2026-12-21 08:00")
        self.scenariu("send", [{"cod": "DRY_RUN_OK (nu s-a trimis, ciorna stearsa)", "rc": 0}, {"cod": "DRY_RUN_OK (nu s-a trimis)", "rc": 0}])
        r = self.ruleaza("2026-12-21 08:10")
        self.assertEqual(r["trimise"], 2)
        for id_ in (a["id"], b["id"]):
            row = self.rand(id_); self.assertEqual((row["stare"], row["simulat"], row["rezultat"]), ("trimis", 1, "DRY_RUN_OK"))
        ap = self.apeluri("send")
        self.assertEqual(len(ap), 2)
        for x in ap:
            self.assertIn("--dry-run", x["argv"]); self.assertEqual(x["argv"][x["argv"].index("--phone") + 1], OWNER)
            self.assertEqual((x["wa_cont"], x["rol"], x["termen"]), ("milmoi", "automat", "30"))
        self.assertEqual(ap[0]["text"], self.rand(a["id"])["text"])                  # textul EXACT din coada
        self.assertEqual(os.listdir(os.path.join(self.cfg.dosar, "lucru")), [])     # fisierele de lucru sterse
        jurnal = citeste_b(os.path.join(self.cfg.dosar, "jurnal", "executor_202612.log")).decode("utf-8")
        self.assertNotIn("Rezumat test", jurnal); self.assertNotIn("punct unu", jurnal)   # jurnalul fara text

    def test_dry_run_cli_cap_coada(self):
        """Calea pe care o folosesc sesiunile: adauga / ruleaza / listeaza / stare prin linia de comanda, mod uscat, destinatar fals."""
        self.uscat()
        self.scenariu("send", [{"cod": "DRY_RUN_OK (nu s-a trimis, ciorna stearsa)", "rc": 0}])
        f = os.path.join(self.d, "r.txt"); scrie_b(f, "Rezumat CLI\r\n1. unu\r\n".encode("utf-8"))
        cli = lambda *a: subprocess.run([sys.executable, "-X", "utf8", os.path.join(AICI, "wa_coada.py")] + list(a) + ["--config", self.cale_cfg],
                                        capture_output=True, timeout=120)
        p = cli("adauga", "--tip", "rezumat", "--data", "2099-12-21", "--text-file", f, "--ora-tinta", "2099-12-21 08:00")
        self.assertEqual(p.returncode, 0, p.stdout); r = json.loads(p.stdout); self.assertEqual(r["cod"], "#D2112")
        p = cli("ruleaza", "--acum", W.iso(T("2099-12-21 08:06")))
        self.assertEqual(p.returncode, 0); self.assertEqual(json.loads(p.stdout)["trimise"], 1)
        p = cli("listeaza", "--data", "2099-12-21")
        m = json.loads(p.stdout)["mesaje"]; self.assertEqual([(x["cod"], x["stare"], x["simulat"]) for x in m], [("#D2112", "trimis", 1)])
        self.assertNotIn("text", m[0])                                               # fara --cu-text, textul nu iese
        p = cli("stare", "--cod", "#D2112")
        self.assertEqual([e["eveniment"] for e in json.loads(p.stdout)["jurnal"]], ["adaugat", "revendicat", "lansat", "trimis"])
        self.assertEqual(self.apeluri("send")[0]["text"], "#D2112 Rezumat CLI\n1) unu")   # CRLF normalizat, albul final scos, rescris ca wa_send
        arh = os.path.join(self.d, "arhiva.sqlite")                                  # arhiva coerenta (dupa OPRIT) + citirea ei fara configurare
        open(os.path.join(self.cfg.dosar, "OPRIT"), "w").close()
        p = subprocess.run([sys.executable, "-X", "utf8", os.path.join(AICI, "wa_coada.py"), "arhiveaza", "--dosar", self.cfg.dosar, "--tinta", arh],
                           capture_output=True, timeout=60)
        self.assertEqual(p.returncode, 0, p.stdout)
        d2 = os.path.join(self.d, "arhiva_dosar"); os.makedirs(d2); shutil.move(arh, os.path.join(d2, "coada.sqlite"))
        p = subprocess.run([sys.executable, "-X", "utf8", os.path.join(AICI, "wa_coada.py"), "listeaza", "--dosar", d2], capture_output=True, timeout=60)
        self.assertEqual([x["cod"] for x in json.loads(p.stdout)["mesaje"]], ["#D2112"])

    def test_sent_ok_real_si_ordine(self):
        a = self.adauga()
        r = self.ruleaza("2026-12-21 08:06")
        self.assertEqual(self.rand(a["id"])["stare"], "trimis"); self.assertEqual(self.rand(a["id"])["simulat"], 0)
        self.assertNotIn("--dry-run", self.apeluri("send")[0]["argv"])
        self.ruleaza("2026-12-21 08:11")
        self.assertEqual(len(self.apeluri("send")), 1)                               # nimic retrimis

    def test_noapte_nu_trimite(self):
        a = self.adauga(tip="mesaj", text="m", data="2026-12-21", ora_tinta="2026-12-21 06:00", expira="2026-12-21 20:00", acum="2026-12-20 20:00")
        for ora in ("2026-12-21 06:59", "2026-12-20 22:00", "2026-12-21 00:30"):
            self.assertEqual(self.ruleaza(ora)["rezultat"], "NOAPTE")
        self.assertEqual(self.apeluri(), []); self.assertEqual(self.rand(a["id"])["stare"], "de_trimis")
        self.ruleaza("2026-12-21 07:00")
        self.assertEqual(self.rand(a["id"])["stare"], "trimis")

    def test_expirat_nu_pleaca_si_ora_tinta(self):
        a = self.adauga()                                                            # expira 11:00
        b = self.adauga(tip="mesaj", text="mai tarziu", ora_tinta="2026-12-21 15:00")
        self.ruleaza("2026-12-21 11:00")
        self.assertEqual((self.rand(a["id"])["stare"], self.rand(a["id"])["rezultat"]), ("esuat", "EXPIRAT"))
        self.assertEqual(self.rand(b["id"])["stare"], "de_trimis"); self.assertEqual(self.apeluri("send"), [])

    def test_rand_alterat_in_coada(self):
        a = self.adauga(); b = self.adauga(tip="mesaj", text="b")
        self.sql("UPDATE mesaje SET destinatar = '40799999999' WHERE id = ?", (a["id"],))
        self.sql("UPDATE mesaje SET text = text || ' injectat' WHERE id = ?", (b["id"],))
        self.ruleaza("2026-12-21 08:06")
        self.assertEqual(self.rand(a["id"])["rezultat"], "REFUZ_DESTINATAR"); self.assertEqual(self.rand(b["id"])["rezultat"], "REFUZ_TEXT_ALTERAT")
        self.assertEqual(self.apeluri("send"), [])

    def test_tab_ocupat_nu_conteaza_si_opreste(self):
        a = self.adauga(); b = self.adauga(tip="mesaj", text="b")
        self.scenariu("send", [{"cod": "ABORT_TAB_OCUPAT (cont asistent: wa_colector pid 1; nimic atins)", "rc": 4}])
        r = self.ruleaza("2026-12-21 08:06")
        self.assertTrue(r["trimitere"].startswith("OPRIT_ABORT_TAB_OCUPAT"))
        self.assertEqual(len(self.apeluri("send")), 1)                               # al doilea mesaj nu s-a mai incercat
        row = self.rand(a["id"]); self.assertEqual((row["stare"], row["incercari"]), ("de_trimis", 0))
        self.ruleaza("2026-12-21 08:11")
        self.assertEqual((self.rand(a["id"])["stare"], self.rand(b["id"])["stare"]), ("trimis", "trimis"))

    def test_esecuri_inainte_de_enter_pana_la_esuat(self):
        a = self.adauga(tip="mesaj", text="m")
        self.scenariu("send", [{"cod": "ABORT_WRONG_CHAT (alt antet)", "rc": 1}] * 4)
        for i, ora in enumerate(("08:00", "08:05", "08:10", "08:15")):
            self.ruleaza("2026-12-21 " + ora)
        row = self.rand(a["id"]); self.assertEqual((row["stare"], row["incercari"], row["rezultat"]), ("esuat", 4, "ABORT_WRONG_CHAT"))
        self.assertEqual(self.apeluri("citeste"), [])                                # esec dovedit: fara verificare, fara retrimitere

    def test_cod_necunoscut_si_cod_contrazis_sunt_incerte(self):
        self.assertEqual(W.clasifica_trimitere("ABORT_SEND_FAILED_UNKNOWN", 1, False)[0], "incert")
        self.assertEqual(W.clasifica_trimitere("SENT_OK", 1, False)[0], "incert")
        self.assertEqual(W.clasifica_trimitere("ABORT_WRONG_CHAT (x)", 0, False)[0], "incert")
        self.assertEqual(W.clasifica_trimitere("SENT_OK", 0, True)[0], "incert")        # uscat: un SENT_OK nu e asteptat
        self.assertEqual(W.clasifica_trimitere("", 1, False)[0], "incert")
        self.assertEqual(W.clasifica_trimitere("SENT_PENDING (fara bifa dupa 60s)", 1, False)[0], "incert")
        self.assertEqual(W.clasifica_trimitere("SENT_INCERT_TERMEN (termen intern)", 1, False)[0], "incert")
        self.assertEqual(W.clasifica_trimitere("ABORT_TERMEN_INTERN (inainte de Enter)", 1, False)[0], "inainte")
        self.assertEqual(W.clasifica_trimitere("PAUZA_MANUAL (.wa_manual activ)", 4, False), ("tab", True))
        self.assertEqual(W.clasifica_trimitere("ABORT_BROWSER_NOT_RUNNING (Edge 9334)", 1, False), ("inainte", True))

    def test_incert_verificat_gasit(self):
        self.conv_adauga("2026-12-21 07:40", "Owner Test", "buna dimineata")
        a = self.adauga()
        self.scenariu("send", [{"cod": "SENT_PENDING (fara bifa dupa 60s - verifica pe telefon)", "rc": 1, "enter": True}])
        self.ruleaza("2026-12-21 08:06")
        self.assertEqual(self.rand(a["id"])["stare"], "incert")
        self.ruleaza("2026-12-21 08:11")
        row = self.rand(a["id"]); self.assertEqual((row["stare"], row["rezultat"]), ("trimis", "VERIFICAT_IN_CONVERSATIE"))
        self.assertEqual(len(self.apeluri("send")), 1)
        c = self.apeluri("citeste")[0]; self.assertEqual(c["argv"][c["argv"].index("--phone") + 1], OWNER)
        self.assertEqual((c["wa_cont"], c["rol"], c["termen"]), ("milmoi", "automat", "10"))   # termenul citirii sub asteptarea executorului

    def test_incert_absent_implicit_fara_retrimitere(self):
        """Implicit (retrimitere_automata lipsa): absenta din fereastra randata NU duce la retrimitere; incert + "mail" (Jakarinos r1 P0)."""
        self.conv_adauga("2026-12-21 07:40", "Owner Test", "mesaj vechi")
        a = self.adauga()
        self.scenariu("send", [{"fara_cod": True, "rc": 1}])
        self.ruleaza("2026-12-21 08:06"); self.ruleaza("2026-12-21 08:11"); self.ruleaza("2026-12-21 08:16")
        row = self.rand(a["id"]); self.assertEqual((row["stare"], row["rezultat"], row["retrimis"]), ("incert", "ABSENT_FARA_RETRIMITERE_AUTOMATA", 0))
        self.assertEqual(len(self.apeluri("send")), 1); self.assertEqual(len(self.apeluri("citeste")), 1)
        self.assertIn(f"2026-12-21_incert_{a['id']}.json", self.mailuri())

    def test_incert_absent_o_singura_retrimitere(self):
        self.config(retrimitere_automata=True)
        self.conv_adauga("2026-12-21 07:40", "Owner Test", "mesaj vechi")           # acopera momentul de dinaintea lansarii
        a = self.adauga()
        self.scenariu("send", [{"fara_cod": True, "rc": 1}, {"fara_cod": True, "rc": 1}])   # mort inainte de Enter, de doua ori
        self.ruleaza("2026-12-21 08:06")
        self.assertEqual(self.rand(a["id"])["stare"], "incert")
        self.ruleaza("2026-12-21 08:11")                                             # prima absenta: inca nimic
        row = self.rand(a["id"]); self.assertEqual((row["stare"], row["absente"], row["retrimis"]), ("incert", 1, 0))
        self.assertEqual(len(self.apeluri("send")), 1)
        self.ruleaza("2026-12-21 08:16")                                             # a doua absenta, alta trecere: retrimis -> moare iar -> incert
        row = self.rand(a["id"]); self.assertEqual((row["stare"], row["retrimis"]), ("incert", 1))
        ap = self.apeluri("send"); self.assertEqual(len(ap), 2)
        self.assertTrue(ap[1]["text"].endswith("\n(retrimis)")); self.assertFalse(ap[0]["text"].endswith("(retrimis)"))
        self.ruleaza("2026-12-21 08:21")                                             # absent si dupa retrimitere: fara a treia, incert + "mail"
        row = self.rand(a["id"]); self.assertEqual((row["stare"], row["rezultat"]), ("incert", "ABSENT_DUPA_RETRIMITERE"))
        self.ruleaza("2026-12-21 08:26")
        self.assertEqual(len(self.apeluri("send")), 2)
        self.assertIn(f"2026-12-21_incert_{a['id']}.json", self.mailuri())

    def test_incert_absent_dupa_expirare_fara_retrimitere(self):
        self.config(retrimitere_automata=True)
        self.conv_adauga("2026-12-21 07:40", "Owner Test", "mesaj vechi")
        a = self.adauga()                                                            # rezumatul expira la 11:00
        self.scenariu("send", [{"fara_cod": True, "rc": 1}])
        self.ruleaza("2026-12-21 10:58")                                             # verificarea vine abia la trecerea urmatoare, dupa 11:00
        self.assertEqual(self.rand(a["id"])["stare"], "incert")
        self.ruleaza("2026-12-21 11:05"); self.ruleaza("2026-12-21 11:10")
        row = self.rand(a["id"]); self.assertEqual((row["stare"], row["rezultat"], row["retrimis"]), ("incert", "ABSENT_EXPIRAT", 0))
        self.assertEqual(len(self.apeluri("send")), 1)

    def test_retrimis_gasit_dupa_absent(self):
        self.config(retrimitere_automata=True)
        self.conv_adauga("2026-12-21 07:40", "Owner Test", "mesaj vechi")
        a = self.adauga()
        self.scenariu("send", [{"fara_cod": True, "rc": 1}, {"cod": "SENT_OK", "rc": 0, "enter": True}])
        self.ruleaza("2026-12-21 08:06"); self.ruleaza("2026-12-21 08:11"); self.ruleaza("2026-12-21 08:16")
        self.assertEqual(self.rand(a["id"])["stare"], "trimis")
        self.assertEqual(len(self.apeluri("send")), 2)

    def test_gasit_pe_forma_bruta_si_text_pe_mai_multe_randuri(self):
        """Iesirea reala: rezumat pe mai multe randuri (LF in innerText), forma bruta [HH:MM, ZZ.LL.AAAA] (Jakarinos r1 P1)."""
        self.conv_adauga("2026-12-21 07:40", "Owner Test", "vechi")
        a = self.adauga()
        self.scenariu("send", [{"cod": "SENT_PENDING (fara bifa)", "rc": 1, "enter": True}])
        self.scenariu("citeste", [{"forma_bruta": True}])
        self.ruleaza("2026-12-21 08:06"); self.ruleaza("2026-12-21 08:11")
        self.assertEqual((self.rand(a["id"])["stare"], self.rand(a["id"])["rezultat"]), ("trimis", "VERIFICAT_IN_CONVERSATIE"))
        self.assertIn("--media", self.apeluri("citeste")[0]["argv"])

    def test_absent_neconcludent_fara_acoperire_apoi_mail(self):
        a = self.adauga()                                                            # conversatia goala: absenta nu se poate dovedi
        self.scenariu("send", [{"fara_cod": True, "rc": 1}])
        self.ruleaza("2026-12-21 08:06")
        for ora in ("08:11", "08:16", "08:21", "08:26"):
            self.ruleaza("2026-12-21 " + ora)
        row = self.rand(a["id"]); self.assertEqual((row["stare"], row["verificari"]), ("incert", 3))
        self.assertEqual(len(self.apeluri("send")), 1)                               # fara retrimitere fara dovada
        self.assertEqual(len(self.apeluri("citeste")), 3)
        self.assertIn(f"2026-12-21_incert_{a['id']}.json", self.mailuri())

    def test_analiza_citirii(self):
        pl = W.iso(T("2026-12-21 08:06")); P = [PROPRIU, W.EXPEDITOR_EU]
        txt = "#D2112 Rezumat test\n1) punct unu"
        az = lambda corp: W.analizeaza_citire(corp, 0, "#D2112", txt, pl, P)
        baza = "ANTET_OK: numar in antet\nCHAT: x\n[21.12.2026 07:00] Owner Test: alt mesaj\n[20.12.2025 08:06] Asistent Test: #D2112 de anul trecut\n"
        self.assertEqual(az(baza + "CITIT_OK (2 randuri)"), "absent")                                   # cod de anul trecut: sub prag
        gasit = baza + "[21.12.2026 08:06] Asistent Test: #D2112 Rezumat test\n1) punct unu\nCITIT_OK (3 randuri)"
        self.assertEqual(az(gasit), "gasit")                                                            # text pe doua randuri, lipit
        self.assertEqual(az(gasit.replace("[21.12.2026 08:06]", "[08:06, 21/12/2026]")), "gasit")       # forma bruta, separator /
        self.assertEqual(az(gasit.replace("punct unu", "punct unu (retrimis)")), "gasit")
        # citatul owner-ului: codul apare dupa prag, dar nu intr-un mesaj propriu -> NU absent, NU gasit
        self.assertEqual(az(baza + "[21.12.2026 08:07] Owner Test: #D2112 Rezumat test (citat) ok\nCITIT_OK"), "neconcludent")
        # mesaj PROPRIU care doar citeaza / discuta codul (alt text) -> neconcludent, nu gasit (Jakarinos r1 P1)
        self.assertEqual(az(baza + "[21.12.2026 08:30] Asistent Test: #D2112 Rezumat test 1) punct unu - am corectat\nCITIT_OK"), "neconcludent")
        self.assertEqual(az(baza + "[21.12.2026 08:30] Asistent Test: vezi #D2112\nCITIT_OK"), "neconcludent")
        self.assertEqual(az(baza + "[08:30] Asistent Test: #D2112 Rezumat test\nCITIT_OK"), "neconcludent")   # fara data
        self.assertEqual(az(gasit.replace("#D2112 R", "#D2112b R")), "absent")                          # alt cod (sufix)
        self.assertEqual(W.analizeaza_citire(gasit, 1, "#D2112", txt, pl, P), "neconcludent")
        self.assertEqual(az(gasit.replace("CITIT_OK (3 randuri)", "")), "neconcludent")
        self.assertEqual(az("CHAT: x\n[21.12.2026 08:20] Owner Test: alt mesaj\nCITIT_OK"), "neconcludent")   # fara acoperire (nimic sub prag)
        self.assertEqual(W.analizeaza_citire("ABORT_TAB_OCUPAT (x)", 4, "#D2112", txt, pl, P), "tab")
        lung = "#D2112 " + "Rezumat foarte lung cu multe puncte de verificat. " * 5
        trunchiat = baza + "[21.12.2026 08:06] Asistent Test: " + W.norm_spatii(lung)[:90] + "… Citește mai mult\nCITIT_OK"
        self.assertEqual(W.analizeaza_citire(trunchiat, 0, "#D2112", lung, pl, P), "gasit")              # prefix trunchiat de WhatsApp
        self.assertEqual(W.analizeaza_citire(trunchiat.replace("Rezumat foarte", "Alt rezumat"), 0, "#D2112", lung, pl, P), "neconcludent")

    def test_semn_rosu_fara_verificare_fara_retrimitere(self):
        self.conv_adauga("2026-12-21 07:40", "Owner Test", "vechi")
        a = self.adauga()
        self.scenariu("send", [{"cod": "ABORT_SEND_FAILED (semn rosu pe mesaj)", "rc": 1, "enter": True}])
        self.ruleaza("2026-12-21 08:06"); self.ruleaza("2026-12-21 08:11")
        self.assertEqual(self.rand(a["id"])["stare"], "incert")
        self.assertEqual(self.apeluri("citeste"), []); self.assertEqual(len(self.apeluri("send")), 1)
        self.assertIn(f"2026-12-21_incert_{a['id']}.json", self.mailuri())

    def test_executor_mort_inainte_de_lansare(self):
        a = self.adauga()
        p = self.ruleaza_proces("2026-12-21 08:06", "dupa_revendicare")
        self.assertEqual(p.returncode, 9)
        row = self.rand(a["id"]); self.assertEqual((row["stare"], row["pas"]), ("in_curs", "revendicat"))
        self.assertEqual(self.apeluri("send"), [])
        self.ruleaza("2026-12-21 08:11")                                             # executorul mort -> inapoi in coada -> trimis o data
        self.assertEqual(self.rand(a["id"])["stare"], "trimis"); self.assertEqual(len(self.apeluri("send")), 1)

    def test_executor_mort_dupa_lansare_unealta_vie(self):
        a = self.adauga()
        self.scenariu("send", [{"cod": "SENT_OK", "rc": 0, "enter": True, "dormi": 6}])
        p = self.ruleaza_proces("2026-12-21 08:06", "dupa_pornire")
        self.assertEqual(p.returncode, 9)
        row = self.rand(a["id"]); self.assertEqual((row["stare"], row["pas"]), ("in_curs", "lansat"))
        pid = self.asteapta_apel()
        self.ruleaza("2026-12-21 08:07")                                             # unealta inca ruleaza: nu se atinge, nu se retrimite
        self.assertEqual(self.rand(a["id"])["stare"], "in_curs"); self.assertEqual(len(self.apeluri("send")), 1)
        self.asteapta_mort(pid)
        self.ruleaza("2026-12-21 08:12")                                           # unealta a terminat: codul ei (din fisier) decide
        row = self.rand(a["id"]); self.assertEqual((row["stare"], row["rezultat"]), ("trimis", "SENT_OK"))
        self.assertEqual(len(self.apeluri("send")), 1); self.assertEqual(self.apeluri("citeste"), [])

    def orfan(self):
        """Procesul lasat de un executor omorat intr-un punct de test (pid + ora crearii); oprit la sfarsitul testului."""
        p = os.path.join(self.cfg.dosar, "test_copil_orfan.txt")
        pid, creat = citeste_b(p).decode().split()
        pid, creat = int(pid), int(creat)
        self.addCleanup(W.opreste_proces, pid, creat)
        return pid, creat

    def test_executor_mort_intre_pornire_si_pid(self):
        """Jakarinos r1/r2 P0: executorul moare DUPA Popen, INAINTE de salvarea pid-ului. Unealta e creata SUSPENDATA si reluata doar dupa salvarea
        pid-ului, deci n-a executat nimic: randul revine in coada si pleaca O data (de la urmatoarea trecere); orfanul suspendat nu ruleaza niciodata."""
        a = self.adauga()
        p = self.ruleaza_proces("2026-12-21 08:06", "dupa_popen_inainte_de_pid")
        self.assertEqual(p.returncode, 9)
        pid, creat = self.orfan()
        row = self.rand(a["id"]); self.assertEqual((row["stare"], row["pas"], row["copil_pid"]), ("in_curs", "lansat", None))
        time.sleep(1.5)
        self.assertEqual(self.apeluri("send"), [])                                   # suspendat: unealta n-a rulat nicio linie
        self.assertEqual(W.proces_stare(pid, creat), "viu")
        self.ruleaza("2026-12-21 08:07")
        row = self.rand(a["id"]); self.assertEqual((row["stare"], row["rezultat"]), ("trimis", "SENT_OK"))
        time.sleep(1.0)
        self.assertEqual(len(self.apeluri("send")), 1)                               # doar trimiterea noua; orfanul tot suspendat

    def test_executor_mort_dupa_pid_inainte_de_reluare(self):
        """pid salvat, procesul suspendat nereluat (executor mort intre salvare si reluare): randul nu se atinge pana la lansare + termen + marja,
        apoi procesul e OPRIT (pid + ora crearii) si randul devine incert (nu se stie ca nu fusese reluat); fara retrimitere implicita."""
        self.conv_adauga("2026-12-21 07:40", "Owner Test", "vechi")
        a = self.adauga()
        p = self.ruleaza_proces("2026-12-21 08:06", "dupa_pid_inainte_de_reluare")
        self.assertEqual(p.returncode, 9)
        pid, creat = self.orfan()
        self.assertEqual(self.rand(a["id"])["copil_pid"], pid)
        self.ruleaza("2026-12-21 08:11")                                             # 08:06 + 30 s + 300 s = 08:11:30: inca nimic
        self.assertEqual(self.rand(a["id"])["stare"], "in_curs"); self.assertEqual(W.proces_stare(pid, creat), "viu")
        self.ruleaza("2026-12-21 08:12")
        self.assertEqual(W.proces_stare(pid, creat), "mort")                         # oprit dupa termen
        row = self.rand(a["id"]); self.assertEqual((row["stare"], row["incert_vreodata"]), ("incert", 1))
        self.assertEqual(self.apeluri("send"), [])

    def trimite_direct(self, buget, oprit_exista=False, fereastra=None):
        oprit = os.path.join(self.d, "OPRIT_test")
        if oprit_exista: open(oprit, "w").close()
        f = os.path.join(self.d, "m.txt"); scrie_b(f, b"#M2112 text")
        env = dict(os.environ); env["WA_COADA_ACUM"] = W.iso(T("2026-12-21 08:06"))
        fer = ["--fereastra-enter-s", str(fereastra)] if fereastra else []
        return subprocess.run([sys.executable, "-I", "-X", "utf8", os.path.join(AICI, "wa_coada_trimite.py"), "--wa-send",
                               os.path.join(self.fals, "fals_wa_send.py"), "--buget-s", str(buget), "--oprit", oprit] + fer
                              + ["--", "--phone", OWNER, "--msg-file", f], capture_output=True, timeout=60, env=env)

    def test_poarta_din_browser(self):
        """Jakarinos r5 P0/P1: procesul 'suspendat' DUPA verificarea din Python (inainte de tasta): poarta din pagina blocheaza Enter-ul tarziu
        (T = min(crearea + buget, verificarea + fereastra)); lansatorul raporteaza ABORT_POARTA_BROWSER (nimic trimis). Instalarea esuata = refuz."""
        conv = os.path.join(self.fals, "conv.jsonl")
        self.scenariu("send", [{"cod": "SENT_OK", "rc": 0, "enter": True, "dormi_dupa_poarta": 1.6}])
        p = self.trimite_direct(30, fereastra=1)
        self.assertEqual(p.returncode, 1, p.stdout); self.assertTrue(W.ultima_linie(p.stdout.decode()).startswith("ABORT_POARTA_BROWSER ("))
        self.assertFalse(os.path.exists(conv))
        # Jakarinos r1 P1-1 (#1482): blocarea nu dovedeste netrimiterea (un ascultator neraportat de Chromium poate rula inaintea portii) -> incert
        self.assertEqual(W.clasifica_trimitere(W.ultima_linie(p.stdout.decode()), 1, False), ("incert", False))
        self.scenariu("send", [{"cod": "SENT_OK", "rc": 0, "enter": True, "dormi_dupa_poarta": 0.2}])
        p = self.trimite_direct(30, fereastra=5)                                     # in fereastra: trece
        self.assertEqual(W.ultima_linie(p.stdout.decode()), "SENT_OK"); self.assertTrue(os.path.exists(conv)); os.unlink(conv)
        self.scenariu("send", [{"cod": "SENT_OK", "rc": 0, "enter": True, "dormi_inainte_enter": 1.0, "dormi_dupa_poarta": 1.0}])
        p = self.trimite_direct(1.5, fereastra=30)                                   # bugetul (crearea + 1.5 s) mai strict decat fereastra
        self.assertTrue(W.ultima_linie(p.stdout.decode()).startswith("ABORT_POARTA_BROWSER (")); self.assertFalse(os.path.exists(conv))
        self.scenariu("send", [{"cod": "SENT_OK", "rc": 0, "enter": True, "poarta_esec": True}])
        p = self.trimite_direct(30)
        self.assertTrue(W.ultima_linie(p.stdout.decode()).startswith("ABORT_POARTA_BROWSER_NEINSTALATA")); self.assertFalse(os.path.exists(conv))
        self.assertEqual(self.apeluri("lacat")[-1], {"unealta": "lacat", "final": 1})
        self.assertTrue(all(x["poarta_ramasa"] is False for x in self.apeluri("pagina")))   # poarta scoasa dupa fiecare Enter al cozii

    WA_REAL = [{"type": "keydown", "useCapture": True}, {"type": "keydown", "useCapture": True, "passive": True},
               {"type": "keydown", "useCapture": True}]                     # ca pe WhatsApp Web real (sonda 21.12.2026): 3 keydown in captura pe window

    def test_poarta_prima_cu_ascultatorii_whatsapp(self):
        """Sonda 21.12.2026: WhatsApp Web are 3 ascultatori keydown in captura pe window, pusi INAINTEA portii. Lansatorul ii muta DUPA poarta (aceeasi
        ordine), deci: in termen trimite normal; dupa T nici un ascultator al paginii care ar trimite din captura pe window nu mai apuca evenimentul."""
        conv = os.path.join(self.fals, "conv.jsonl")
        self.scenariu("send", [{"cod": "SENT_OK", "rc": 0, "enter": True, "ascultatori_wa": self.WA_REAL + [{"type": "keyup", "useCapture": True}],
                                "alta_lume": [{"type": "click", "useCapture": True}, {"type": "keydown", "useCapture": False}]}])   # ca lumea Playwright
        p = self.trimite_direct(30)
        self.assertEqual(W.ultima_linie(p.stdout.decode()), "SENT_OK", p.stdout)
        with open(conv, encoding="utf-8") as f: self.assertEqual(len(f.readlines()), 1)
        os.unlink(conv)
        # dupa T: un ascultator WhatsApp din captura pe window care ar trimite e mutat dupa poarta -> blocat, netrimitere dovedita
        wa = [{**self.WA_REAL[0], "trimite": True}] + self.WA_REAL[1:]
        self.scenariu("send", [{"cod": "SENT_OK", "rc": 0, "enter": True, "dormi_dupa_poarta": 1.6, "ascultatori_wa": wa}])
        p = self.trimite_direct(30, fereastra=1)
        self.assertTrue(W.ultima_linie(p.stdout.decode()).startswith("ABORT_POARTA_BROWSER ("), p.stdout); self.assertFalse(os.path.exists(conv))
        self.assertTrue(all(x["poarta_ramasa"] is False for x in self.apeluri("pagina")))

    def test_document_nou_dupa_verificare_are_poarta(self):
        """Jakarinos r1 P1-2: pagina se reincarca DUPA verificare, inainte de tasta. Documentul nou primeste poarta la pornire (scriptul pentru
        documente noi, tinut de sesiunea CDP a portii pana dupa Enter), inaintea ascultatorilor WhatsApp: Enter-ul tarziu e blocat. Dupa Enter
        sesiunea se inchide (scriptul dispare)."""
        conv = os.path.join(self.fals, "conv.jsonl")
        wa = [{**self.WA_REAL[0], "trimite": True}] + self.WA_REAL[1:]
        self.scenariu("send", [{"cod": "SENT_OK", "rc": 0, "enter": True, "dormi_dupa_poarta": 1.6, "navigare_inainte_enter": True, "ascultatori_wa": wa}])
        p = self.trimite_direct(30, fereastra=1)
        self.assertTrue(W.ultima_linie(p.stdout.decode()).startswith("ABORT_POARTA_BROWSER ("), p.stdout); self.assertFalse(os.path.exists(conv))
        self.assertTrue(self.apeluri("cdp"))                                                   # sesiunea portii inchisa (iesirea din press)
        # in termen: documentul nou trimite normal (poarta lasa sa treaca); dupa Enter poarta e scoasa si scriptul dispare (sesiunea inchisa)
        self.scenariu("send", [{"cod": "SENT_OK", "rc": 0, "enter": True, "navigare_inainte_enter": True, "ascultatori_wa": self.WA_REAL}])
        p = self.trimite_direct(30)
        self.assertEqual(W.ultima_linie(p.stdout.decode()), "SENT_OK", p.stdout); self.assertTrue(os.path.exists(conv))
        self.assertEqual([(x["poarta_ramasa"], x["script_ramas"]) for x in self.apeluri("pagina")], [(False, False)])
        # Jakarinos r2 P2: reincarcare chiar dupa scoaterea portii din documentul curent. Scriptul pentru documente noi e scos INAINTE, deci
        # documentul nou nu mai primeste poarta (altfel ar fi ramas in tab, blocand Enter-ul dupa T, desi procesul s-a terminat normal)
        os.unlink(conv); os.unlink(os.path.join(self.fals, "apeluri.jsonl"))
        self.scenariu("send", [{"cod": "SENT_OK", "rc": 0, "enter": True, "navigare_dupa_scoate": True, "ascultatori_wa": self.WA_REAL}])
        p = self.trimite_direct(30)
        self.assertEqual(W.ultima_linie(p.stdout.decode()), "SENT_OK", p.stdout)
        self.assertEqual([(x["poarta_ramasa"], x["script_ramas"]) for x in self.apeluri("pagina")], [(False, False)])

    def test_poarta_nesigura_cand_nu_e_prima(self):
        """Poarta care NU ajunge prima pe fiecare tip / ascultatori necititi / pagina fara ascultatorii ei dupa mutare = refuz inainte de Enter
        (ABORT_POARTA_BROWSER_NESIGURA, nimic trimis, poarta scoasa), chiar daca ascultatorul inaintea ei ar trimite."""
        conv = os.path.join(self.fals, "conv.jsonl")
        wa_trimite = [{**self.WA_REAL[0], "trimite": True}] + self.WA_REAL[1:]
        for extra in ({"ascultatori_wa": wa_trimite, "nu_muta": True},                     # mutarea n-a avut efect: WhatsApp ramane inaintea portii
                      {"ascultatori_wa": wa_trimite, "nu_repune": True},                   # ascultatorii paginii pierduti (WhatsApp stricat)
                      {"ascultatori_wa": wa_trimite, "navigare_la_punere": True},          # document nou intre punere si verificare
                      {"ascultatori_wa": wa_trimite, "js_refuza": True},                   # verificarea din pagina refuza
                      {"ascultatori_wa": wa_trimite, "context_fara_cadru": True},          # un context fara frameId: nu se poate dovedi ca e al altui cadru
                      {"ascultatori_wa": wa_trimite, "nu_muta": True, "js_minte": True},   # doar citirea CDP vede ca poarta nu e prima
                      {"ascultatori_wa": wa_trimite + [{"id": "poarta-orfana", "type": "keydown", "useCapture": True}]},   # poarta veche orfana
                      {"ascultatori_wa": [{"type": "keyup", "useCapture": True, "fara_functie": True}]},   # fara functie: nu poate fi mutat
                      {"ascultatori_wa": [{"type": "keydown", "useCapture": True, "passive": None}]},
                      {"ascultatori_wa": self.WA_REAL, "alta_lume": [{"type": "keyup", "useCapture": True}]},     # extensie: invizibila, nemutabila
                      {"ascultatori_wa": self.WA_REAL, "alta_lume": [{"type": "keydown"}]},                       # lume necitibila
                      {"ascultatori_wa": self.WA_REAL, "alta_lume_la_punere": True},                             # extensie intre citire si punere
                      {"ascultatori_wa": [{"type": "keydown"}]}, {"cdp_esec": True}):
            self.scenariu("send", [{"cod": "SENT_OK", "rc": 0, "enter": True, **extra}])
            p = self.trimite_direct(30)
            self.assertEqual(p.returncode, 1, extra); self.assertTrue(W.ultima_linie(p.stdout.decode()).startswith("ABORT_POARTA_BROWSER_NESIGURA"), (extra, p.stdout))
            self.assertFalse(os.path.exists(conv), extra)
            self.assertEqual(W.clasifica_trimitere(W.ultima_linie(p.stdout.decode()), 1, False), ("inainte", True))
        self.assertEqual(self.apeluri("pagina"), [])                                          # Enter-ul cozii nu s-a apasat niciodata
        # scriptul pentru documente noi nu se poate pune = poarta neinstalata (nimic apasat)
        self.scenariu("send", [{"cod": "SENT_OK", "rc": 0, "enter": True, "ascultatori_wa": self.WA_REAL, "script_esec": True}])
        p = self.trimite_direct(30)
        self.assertTrue(W.ultima_linie(p.stdout.decode()).startswith("ABORT_POARTA_BROWSER_NEINSTALATA"), p.stdout); self.assertFalse(os.path.exists(conv))
        # ascultatori care nu conteaza: alt tip, fara captura
        self.scenariu("send", [{"cod": "SENT_OK", "rc": 0, "enter": True,
                                "ascultatori_wa": [{"type": "click", "useCapture": True, "fara_functie": True}, {"type": "keydown", "useCapture": False}]}])
        p = self.trimite_direct(30)
        self.assertEqual(W.ultima_linie(p.stdout.decode()), "SENT_OK"); self.assertTrue(os.path.exists(conv))

    def test_poarta_prima_pur(self):
        import wa_coada_trimite as L
        pg = {"keydown": 2, "keypress": 0, "keyup": 1}
        self.assertTrue(L.numaratoare_valida(pg))
        for rau in (None, {}, {"keydown": 2, "keyup": 1}, {**pg, "click": 0}, {**pg, "keydown": -1}, {**pg, "keydown": True}, {**pg, "keydown": 1.0}):
            self.assertFalse(L.numaratoare_valida(rau), rau)
        P = lambda *t: [{"type": x} for x in t]
        def m(a, nostri=None): return {"poarta": True, "ai_nostri": nostri or a, "a_portii": a}
        dupa = P("keydown", "keypress", "keyup", "keydown", "keydown", "keyup")
        ok = m([True, True, True, False, False, False])
        self.assertTrue(L.poarta_prima(pg, dupa, ok))
        self.assertFalse(L.poarta_prima(pg, P("keydown", "keydown", "keypress", "keyup", "keydown", "keyup"),
                                        m([False, True, True, True, False, False])))         # un keydown al paginii inaintea portii
        self.assertFalse(L.poarta_prima(pg, P("keypress", "keyup", "keydown", "keydown", "keyup"), m([True, True, False, False, False])))  # keydown fara poarta
        self.assertFalse(L.poarta_prima(pg, P("keydown", "keypress", "keyup", "keydown", "keyup"), m([True, True, True, False, False])))   # un keydown pierdut
        self.assertFalse(L.poarta_prima(pg, dupa + P("keydown"), m(ok["a_portii"] + [False], ok["a_portii"] + [True])))  # alta poarta a cozii
        self.assertFalse(L.poarta_prima(pg, dupa + P("keydown"), m(ok["a_portii"] + [True])))                         # poarta de doua ori
        # cazuri care izoleaza cate o regula (numarul de ascultatori al paginii iese corect, deci doar regula respectiva refuza):
        self.assertFalse(L.poarta_prima(pg, dupa, m([True, True, True, True, False, False])))        # poarta de doua ori in locul unui ascultator
        self.assertFalse(L.poarta_prima(pg, dupa, m(ok["a_portii"], [True, True, True, True, False, False])))   # alta poarta a cozii in locul lui
        self.assertFalse(L.marcaj_valid({"poarta": True, "ai_nostri": [True], "a_portii": [True, False]}, 2))
        self.assertFalse(L.marcaj_valid({"poarta": 1, "ai_nostri": [], "a_portii": []}, 0))
        self.assertFalse(L.marcaj_valid({"poarta": True, "ai_nostri": [1], "a_portii": [True]}, 1))
        self.assertTrue(L.marcaj_valid({"poarta": False, "ai_nostri": [], "a_portii": []}, 0))

    def test_lumi_secundare_si_paritate(self):
        import wa_coada_trimite as L
        c = lambda u, d, fr="F": {"id": 1, "uniqueId": u, "auxData": {"isDefault": d, "frameId": fr}}
        cazuri = [([c("a", True)], ("a", [])), ([c("a", True), c("b", False), c("z", False, "alt")], ("a", ["b"])),
                  ([c("b", False)], None),                                             # fara lumea principala = necitit
                  ([c("a", True, "alt"), c("b", False)], None), ([c("a", True), {"id": 3, "uniqueId": "b"}], None),
                  ([c("a", True), c(3, False)], None), ([c("a", True), c("", False)], None), ([c("a", True), c(None, False)], None),
                  (None, None), ([None], None), ([], None),
                  ([c("a", True), c("b", True)], None),                                # doua lumi principale (doua documente) = necitit
                  ([c("b", False), c("a", True)], ("a", ["b"])),
                  ([c("a", True), {"id": 3, "uniqueId": "y", "auxData": {}}], None),   # Jakarinos r2 P2: context fara frameId = necitit, nu ignorat
                  ([c("a", True), c("y", False, "")], None), ([c("a", True), c("y", False, 5)], None),
                  ([c("a", True), c("y", None)], None), ([c("a", "da")], None)]
        for ctx, asteptat in cazuri:
            self.assertEqual(L.lumi_secundare(ctx, "F"), asteptat, ctx); self.assertEqual(S.lumi_secundare(ctx, "F"), asteptat, ctx)
        for cadru in (None, "", 5): self.assertIsNone(L.lumi_secundare([c("a", True)], cadru)); self.assertIsNone(S.lumi_secundare([c("a", True)], cadru))
        for l, n in (([], 0), ([{"type": "keydown", "useCapture": True}, {"type": "keyup", "useCapture": True}, {"type": "keypress", "useCapture": True}], 3),
                     ([{"type": "keydown", "useCapture": False}, {"type": "click", "useCapture": True}], 0), ([{"type": "keydown"}], None), (None, None),
                     ([{"type": "keyup", "useCapture": 1}], None)):
            self.assertEqual(L.numara_tastatura(l), n, l); self.assertEqual(S.numara_tastatura(l), n, l)

    def test_dovada_de_blocare_cere_si_keyup_blocat(self):
        """Jakarinos r8: ABORT_POARTA_BROWSER (netrimitere dovedita) doar cu apasarea INTREAGA blocata (keydown SI keyup); keyup trecut = ambiguu."""
        self.scenariu("send", [{"cod": "SENT_PENDING (fara bifa)", "rc": 1, "enter": True, "dormi_dupa_poarta": 1.6, "keyup_trece": True}])
        p = self.trimite_direct(30, fereastra=1)
        self.assertEqual(W.ultima_linie(p.stdout.decode()), "SENT_PENDING (fara bifa)")
        self.assertEqual(W.clasifica_trimitere("SENT_PENDING (fara bifa)", 1, False)[0], "incert")

    def test_paritate_ascultatori_lansator_sonda(self):
        import wa_coada_trimite as L
        f = lambda t, c=True, **k: {"type": t, "useCapture": c, "passive": False, "once": False, "originalHandler": {"objectId": "o-" + t}, **k}
        cazuri = [None, [], ["x"], [f("keydown")], [f("keyup"), f("keypress", passive=True, once=True)],
                  [{"type": "keydown"}], [{"type": "keydown", "useCapture": "true"}], [{"type": 1, "useCapture": True}],
                  [f("click", originalHandler=None), f("keydown", False, originalHandler=None)],
                  [f("keydown", originalHandler=None)], [f("keyup", originalHandler={"objectId": ""})], [f("keydown", passive=None)],
                  [f("keypress", once="da")], [f("keydown", originalHandler={"type": "function"})]]
        for c in cazuri: self.assertEqual(L.ascultatori_tastatura(c), S.ascultatori_tastatura(c), c)
        e = lambda t, p=False, o=False: {"type": t, "passive": p, "once": o, "h": "o-" + t}
        self.assertEqual([L.ascultatori_tastatura(c) for c in cazuri],
                         [None, [], None, [e("keydown")], [e("keyup"), e("keypress", True, True)], None, None, None, [], None, None, None, None, None])
        self.assertEqual(L.JS_AI_NOSTRI, S.JS_AI_NOSTRI)
        for m, n in (({"poarta": True, "ai_nostri": [True], "a_portii": [False]}, 1), ({"poarta": "x", "ai_nostri": [], "a_portii": []}, 0),
                     ({"poarta": False, "ai_nostri": [True], "a_portii": []}, 1), (None, 0), ({"poarta": False, "ai_nostri": [], "a_portii": []}, 0)):
            self.assertEqual(L.marcaj_valid(m, n), S.marcaj_valid(m, n), m)

    def test_poarta_nu_se_consuma_la_enterul_omului(self):
        """Jakarinos r6 P0: un Enter al omului in tab NU consuma poarta. Inainte de T trece (si trimite caseta: in realitate mesajul nostru), iar
        Enter-ul tarziu al cozii e blocat; dupa T sunt blocate amandoua. Doua Enter-uri vazute = ambiguu: fara ABORT_POARTA_BROWSER (nu e dovada
        de netrimitere), wa_send continua -> SENT_PENDING -> incert (verificarea il gaseste sau nu)."""
        conv = os.path.join(self.fals, "conv.jsonl")
        self.scenariu("send", [{"cod": "SENT_PENDING (fara bifa)", "rc": 1, "enter": True, "om_enter_inainte": True, "dormi_dupa_poarta": 1.6}])
        p = self.trimite_direct(30, fereastra=1)
        self.assertEqual(W.ultima_linie(p.stdout.decode()), "SENT_PENDING (fara bifa)")
        with open(conv, encoding="utf-8") as f: self.assertEqual(len(f.readlines()), 1)   # doar Enter-ul omului (inainte de T); al cozii blocat
        os.unlink(conv)
        self.scenariu("send", [{"cod": "SENT_PENDING (fara bifa)", "rc": 1, "enter": True, "dormi_dupa_poarta": 1.6, "om_enter_dupa_somn": True}])
        p = self.trimite_direct(30, fereastra=1)
        self.assertEqual(W.ultima_linie(p.stdout.decode()), "SENT_PENDING (fara bifa)"); self.assertFalse(os.path.exists(conv))
        self.assertTrue(all(x["poarta_ramasa"] is False for x in self.apeluri("pagina")))

    def test_poarta_js_reala_in_node(self):
        """JavaScript-ul EXACT al portii (JS_POARTA / JS_BLOCAT din lansator), rulat in Node pe un EventTarget ca window: inainte de T Enter-ul ajunge
        la WhatsApp; dupa T e blocat (preventDefault + stopImmediatePropagation) si notat; o singura folosinta; Shift+Enter ignorat."""
        import shutil as sh
        if not sh.which("node"): self.skipTest("node lipsa")
        import wa_coada_trimite as L
        # window = model minimal dupa specificatia DOM (EventTarget-ul din Node nu respecta scoaterea unui ascultator de captura in timpul
        # dispatch-ului): ascultatorii scosi in timpul dispatch-ului nu mai sunt chemati; stopImmediatePropagation opreste restul; captura pe window
        # vine INAINTEA tintei (ascultatorul WhatsApp de pe caseta = `wa`, chemat doar daca propagarea n-a fost oprita)
        # Sonda 21.12.2026: `cap` = ascultatorul paginii pus in captura pe window INAINTEA portii (ca cei 3 ai WhatsApp); poarta il primeste in
        # `pagina` si il muta dupa ea -> dupa T nu mai e chemat; inainte de T e chemat, dupa poarta. `aliat` = alt ascultator al paginii (alt tip) neatins.
        # gel = getEventListeners modelat (ordinea inregistrarii, optiunile, `once` scos dupa prima chemare); `lipicios` = un ascultator pe care
        # removeEventListener nu-l scoate (verificarea din acelasi pas JS trebuie sa vada ca poarta nu e prima si sa intoarca ok = false).
        js = ("class W { constructor() { this.l = []; this.lipicios = null; }\n"
              "  addEventListener(t, f, o) { const c = typeof o === 'object' ? !!o.capture : !!o;\n"
              "    if (this.inlocuieste && t === 'keypress' && this.__waCoadaPorti && this.__waCoadaPorti.has(f)) f = this.inlocuieste;\n"   # punere stricata
              "    if (!this.l.some(x => x.t === t && x.f === f && x.c === c)) this.l.push({t, f, c, p: !this.fara_optiuni && typeof o === 'object' && !!o.passive,\n"
              "      once: !this.fara_optiuni && typeof o === 'object' && !!o.once, scos: false}); }\n"
              "  removeEventListener(t, f, o) { const c = typeof o === 'object' ? !!o.capture : !!o; if (f === this.lipicios) return;\n"
              "    const i = this.l.findIndex(x => x.t === t && x.f === f && x.c === c); if (i >= 0) { this.l[i].scos = true; this.l.splice(i, 1); } }\n"
              "  dispatchEvent(e) { for (const x of this.l.slice()) { if (x.scos || x.t !== e.type) continue;\n"
              "    if (x.once) this.removeEventListener(x.t, x.f, x.c); (typeof x.f === 'function' ? x.f : x.f.handleEvent.bind(x.f))(e); if (e.oprit) break; } } }\n"
              "globalThis.window = new W();\n"
              "const gel = (w) => { const r = {}; for (const x of w.l) (r[x.t] = r[x.t] || []).push({type: x.t, listener: x.f, useCapture: x.c, passive: x.p, once: x.once}); return r; };\n"
              f"const poarta = ({L.JS_POARTA});\nconst stare = ({L.JS_STARE});\nconst scoate = ({L.JS_SCOATE});\nconst nostri = ({L.JS_AI_NOSTRI});\n"
              "const rez = [];\n"
              "let primit = 0, prins = 0, unic = 0; const wa = () => { primit++; }; const cap = () => { prins++; }; const aliat = () => {};\n"
              "window.addEventListener('keydown', cap, true); window.addEventListener('click', aliat, true);\n"
              "window.addEventListener('keyup', {handleEvent() { unic++; }}, {capture: true, once: true, passive: true});\n"   # consumat de prima tasta
              "const R = (t, tok) => poarta({t, tok}, gel);\n"
              "function ev(type, shift) { const e = {type, key: 'Enter', shiftKey: !!shift, ctrlKey: false, altKey: false, metaKey: false,\n"
              "  defaultPrevented: false, oprit: false, preventDefault() { this.defaultPrevented = true; }, stopImmediatePropagation() { this.oprit = true; }};\n"
              "  window.dispatchEvent(e); if (!e.oprit) wa(e); return e.defaultPrevented; }\n"
              "function tasta(shift) { return [ev('keydown', shift), ev('keyup', shift)]; }\n"
              "const ordine = () => window.l.map(x => x.f === cap ? 'cap' : x.f === aliat ? 'aliat' : typeof x.f === 'object' ? 'unic'\n"
              "  : (window.__waCoadaPorti && window.__waCoadaPorti.has(x.f)) ? 'poarta-' + x.t : '?');\n"
              "rez.push(['inceput', ordine()]);\n"
              "let r = R(Date.now() + 60000, 'a');\n"                                   # cap (keydown) si unic (keyup, once) mutati DUPA poarta
              "rez.push(['prima', r, ordine(), nostri('a', cap, window.__waCoadaPoarta.f), nostri(null, cap)]);\n"
              "rez.push(['inainte', tasta(false), primit, prins, unic, stare('a')]);\n"    # unic chemat o data si consumat (once pastrat)
              "rez.push(['inainte_2', tasta(false), primit, prins, unic, stare('a')]);\n"  # NU se consuma: al doilea Enter e tot numarat
              "rez.push(['scoate_alt_tok', scoate('x'), stare('a')]);\n"
              "r = R(Date.now() - 1, 'b');\n"                                           # inlocuieste poarta veche; unic (consumat) NU e readus
              "rez.push(['vechi', r, stare('a'), ordine()]);\n"
              "rez.push(['shift', tasta(true), primit, prins, stare('b')]);\n"
              "rez.push(['dupa', tasta(false), primit, prins, stare('b')]);\n"           # cap (al paginii, mutat dupa poarta) NU e chemat
              "rez.push(['dupa_2', tasta(false), primit, prins, stare('b')]);\n"         # tot blocat: Enter-ul omului nu o deschide
              "rez.push(['scoate', scoate('b'), stare('b'), ordine(), nostri(null, cap)]);\n"
              "rez.push(['fara_poarta', tasta(false), primit, prins]);\n"
              "const pasiv = () => {}; window.addEventListener('keyup', pasiv, {capture: true, passive: true}); window.fara_optiuni = true;\n"
              "r = R(Date.now() - 1, 'p'); rez.push(['optiuni', r.ok]); scoate('p'); window.fara_optiuni = false;\n"   # passive pierdut la repunere -> ok false
              "window.removeEventListener('keyup', pasiv, true);\n"
              # punerea portii pe keypress inlocuita cu alt ascultator (Y): numarul iese corect, dar primul pe keypress nu e poarta -> ok false
              "const Y = () => {}; window.inlocuieste = Y; r = R(Date.now() - 1, 'w'); rez.push(['inlocuit', r.ok]);\n"
              "window.inlocuieste = null; scoate('w'); window.removeEventListener('keypress', Y, true);\n"
              "window.lipicios = cap; r = R(Date.now() - 1, 'c');\n"                      # cap nu poate fi scos: poarta NU e prima -> ok = false
              "rez.push(['lipicios', r, ordine()]); scoate('c'); window.lipicios = null;\n"
              # Jakarinos r2 P2: o functie-proxy a paginii cu capcane care ar consuma un `once` (dispatch reintrant) - marcajul nu mai atinge
              # proprietatile ascultatorilor (registru WeakSet, doar identitate), deci nicio capcana nu ruleaza in pasul portii
              "let capcane = 0, prox_once = 0; const prox = new Proxy(function () {}, {get(t, k) { capcane++; return Reflect.get(t, k); },\n"
              "  getOwnPropertyDescriptor(t, k) { capcane++; window.dispatchEvent({type: 'keyup', key: 'x'}); return Reflect.getOwnPropertyDescriptor(t, k); },\n"
              "  has(t, k) { capcane++; return Reflect.has(t, k); }, getPrototypeOf(t) { capcane++; return Reflect.getPrototypeOf(t); }});\n"
              "window.addEventListener('keydown', prox, true); window.addEventListener('keyup', () => prox_once++, {capture: true, once: true});\n"
              "r = R(Date.now() + 60000, 'q'); rez.push(['proxy', r.ok, capcane, prox_once, ordine()]); scoate('q');\n"
              "window.removeEventListener('keydown', prox, true); window.dispatchEvent({type: 'keyup', key: 'x'});\n"   # consuma once-ul de proba
              # inventarul s-a schimbat intre cele doua citiri (cod al paginii rulat de getEventListeners insusi): refuz, nimic mutat
              "let k = 0; const gel2 = (w) => { const o = gel(w); if (++k === 2) delete o.keydown; return o; };\n"
              "r = poarta({t: 0, tok: 's'}, gel2); rez.push(['schimbat', r, ordine(), window.__waCoadaPoarta]);\n"
              "const orf = () => {}; window.__waCoadaPorti.add(orf); window.addEventListener('keydown', orf, true);\n"
              "r = R(Date.now() - 1, 'd');\n"                                           # poarta orfana a cozii in pagina: refuz, nimic schimbat
              "rez.push(['orfana', r, ordine(), window.__waCoadaPoarta]);\n"
              "globalThis.window = new W(); r = poarta({t: Date.now() - 1, tok: 'e'}, null);\n"   # inceputul unui document nou: fara inventar
              "rez.push(['document_nou', r, ordine()]);\n"
              "console.log(JSON.stringify(rez));\n")
        f = os.path.join(self.d, "poarta.cjs"); scrie_b(f, js.encode("utf-8"))
        p = subprocess.run(["node", f], capture_output=True, timeout=60)
        self.assertEqual(p.returncode, 0, p.stderr)
        s = lambda n, u: {"n": n, "ultim": u, "nu": n, "ultim_up": u}
        g = ["poarta-keydown", "poarta-keypress", "poarta-keyup"]
        n = lambda kd, ku=0: {"keydown": kd, "keypress": 0, "keyup": ku}
        self.assertEqual(json.loads(p.stdout), [
            ["inceput", ["cap", "aliat", "unic"]],
            ["prima", {"tok": "a", "ok": True, "pagina": n(1, 1)}, ["aliat"] + g + ["cap", "unic"],
             {"poarta": True, "ai_nostri": [False, True], "a_portii": [False, True]}, {"poarta": True, "ai_nostri": [False], "a_portii": [False]}],
            ["inainte", [False, False], 2, 1, 1, s(1, "trecut")], ["inainte_2", [False, False], 4, 2, 1, s(2, "trecut")],
            ["scoate_alt_tok", False, s(2, "trecut")], ["vechi", {"tok": "b", "ok": True, "pagina": n(1)}, None, ["aliat"] + g + ["cap"]],
            ["shift", [False, False], 6, 3, s(0, None)], ["dupa", [True, True], 6, 3, s(1, "blocat")], ["dupa_2", [True, True], 6, 3, s(2, "blocat")],
            ["scoate", True, None, ["aliat", "cap"], {"poarta": False, "ai_nostri": [False], "a_portii": [False]}],
            ["fara_poarta", [False, False], 8, 4], ["optiuni", False], ["inlocuit", False],
            ["lipicios", {"tok": "c", "ok": False, "pagina": n(1)}, ["aliat", "cap"] + g],
            ["proxy", True, 0, 0, ["aliat"] + g + ["cap", "?", "?"]],
            ["schimbat", {"tok": None, "ok": False, "pagina": n(1), "motiv": "ascultatorii paginii s-au schimbat in timpul citirii"}, ["aliat", "cap"], None],
            ["orfana", {"tok": None, "ok": False, "pagina": n(2), "motiv": "alta poarta a cozii in pagina"}, ["aliat", "cap", "poarta-keydown"], None],
            ["document_nou", {"tok": "e", "ok": True, "pagina": n(0)}, g]])

    def test_sonda_ascultatori_captura(self):
        """Sonda 21.12.2026: ascultatorii WhatsApp de captura pe window (3 keydown pe pagina reala) NU mai fac sonda nesigura; doar o poarta a cozii
        ramasa (marcaj / window.__waCoadaPoarta) -> SONDA_POARTA_NESIGURA; ascultator fara functie / marcaj necitit -> SONDA_ASCULTATORI_NECITITI."""
        f = lambda t, c=True, i="x", **k: {"type": t, "useCapture": c, "passive": False, "once": False, "originalHandler": {"objectId": i}, **k}
        lista = S.ascultatori_tastatura([f("keydown", i="a"), f("keydown", False, i="b"), f("click", i="c"), f("keypress", i="d"), f("keydown", i="e")])
        self.assertEqual([x["h"] for x in lista], ["a", "d", "e"])
        self.assertIsNone(S.ascultatori_tastatura([{"type": "keydown"}]))               # fara useCapture = necitit (fail-closed)
        self.assertIsNone(S.ascultatori_tastatura([f("keydown", originalHandler=None)]))  # fara functie: lansatorul nu l-ar putea muta
        self.assertIsNone(S.ascultatori_tastatura(None)); self.assertIsNone(S.ascultatori_tastatura(["x"]))
        ok = {"bara": True, "qr": False}
        nimic = {"poarta": False, "ai_nostri": [False] * 3, "a_portii": [False] * 3}
        st = S.stare_ascultatori(lista, nimic, 0)
        self.assertEqual(st, {"pagina": {"keydown": 2, "keyup": 0, "keypress": 1}, "poarta_ramasa": False, "alte_lumi": 0})
        self.assertEqual(S.clasifica(1, ok, st), ("SONDA_OK", 0))
        wa3 = S.ascultatori_tastatura([f("keydown", i=str(i)) for i in range(3)])     # ca pe pagina reala
        self.assertEqual(S.clasifica(1, ok, S.stare_ascultatori(wa3, {"poarta": False, "ai_nostri": [False] * 3, "a_portii": [False] * 3}, 0)),
                         ("SONDA_OK", 0))
        for m, alte in (({"poarta": False, "ai_nostri": [False, True, False], "a_portii": [False] * 3}, 0),   # functie marcata ramasa (window curatat)
                        ({"poarta": True, "ai_nostri": [False] * 3, "a_portii": [False] * 3}, 0),            # window.__waCoadaPoarta ramasa
                        (nimic, 1)):                                                                        # ascultator de extensie (alta lume)
            c = S.clasifica(1, ok, S.stare_ascultatori(lista, m, alte))
            self.assertTrue(c[0].startswith("SONDA_POARTA_NESIGURA"), m); self.assertEqual(W.clasifica_sonda(c[0], c[1]), "problema")
        self.assertEqual(S.clasifica(1, ok, None)[0], "SONDA_ASCULTATORI_NECITITI")
        self.assertIsNone(S.stare_ascultatori(lista, {"poarta": False, "ai_nostri": [False], "a_portii": [False]}, 0))   # marcaj cu alta lungime
        self.assertIsNone(S.stare_ascultatori(None, nimic, 0))
        for alte in (None, -1, True, "0"): self.assertIsNone(S.stare_ascultatori(lista, nimic, alte), alte)   # alte lumi necitite
        self.assertEqual(S.clasifica(1, ok, {"pagina": {}})[0], "SONDA_ASCULTATORI_NECITITI")
        self.assertEqual(S.clasifica(1, ok, {"pagina": {}, "poarta_ramasa": False})[0], "SONDA_ASCULTATORI_NECITITI")

    def test_lansator_verificare_sincrona_la_enter(self):
        """Jakarinos r4: verificarea SINCRONA chiar inainte de Enter (wa_lacat.pas("enter") inlocuit in memorie, wa_send.py neschimbat):
        bugetul de la crearea procesului depasit sau OPRIT -> cod inainte de Enter, nimic in conversatie, final(1) ca done()."""
        conv = os.path.join(self.fals, "conv.jsonl")
        self.scenariu("send", [{"cod": "SENT_OK", "rc": 0, "enter": True}])
        p = self.trimite_direct(30)
        self.assertEqual((p.returncode, W.ultima_linie(p.stdout.decode())), (0, "SENT_OK")); self.assertTrue(os.path.exists(conv))
        self.assertIn({"unealta": "lacat", "pas": "enter"}, self.apeluri("lacat"))  # pas() original chemat dupa verificare
        os.unlink(conv)
        self.scenariu("send", [{"cod": "SENT_OK", "rc": 0, "enter": True, "dormi_inainte_enter": 2.5}])
        p = self.trimite_direct(1)
        self.assertEqual(p.returncode, 1); self.assertTrue(W.ultima_linie(p.stdout.decode()).startswith("ABORT_TERMEN_ABSOLUT"))
        self.assertFalse(os.path.exists(conv)); self.assertEqual(self.apeluri("lacat")[-1], {"unealta": "lacat", "final": 1})
        self.scenariu("send", [{"cod": "SENT_OK", "rc": 0, "enter": True}])
        p = self.trimite_direct(30, oprit_exista=True)
        self.assertTrue(W.ultima_linie(p.stdout.decode()).startswith("ABORT_COADA_OPRITA")); self.assertFalse(os.path.exists(conv))
        self.assertEqual(W.clasifica_trimitere(W.ultima_linie(p.stdout.decode()), p.returncode, False), ("tab", True))
        self.assertEqual(W.clasifica_trimitere("ABORT_TERMEN_ABSOLUT (x)", 1, False), ("inainte", False))
        p = subprocess.run([sys.executable, "-I", "-X", "utf8", os.path.join(AICI, "wa_coada_trimite.py"), "--buget-s", "5"], capture_output=True, timeout=60)
        self.assertEqual((p.returncode, W.ultima_linie(p.stdout.decode())), (2, "ABORT_TRIMITE_ARGUMENTE"))

    def test_oprit_pus_dupa_reluare_inainte_de_enter(self):
        """Jakarinos r4 P1: OPRIT pus cand unealta rula deja (dupa ultima verificare a executorului): lansatorul il vede la Enter -> nimic trimis,
        randul ramane in coada, incercarea nu conteaza."""
        a = self.adauga()
        self.scenariu("send", [{"cod": "SENT_OK", "rc": 0, "enter": True, "pune_oprit_inainte_enter": os.path.join(self.cfg.dosar, "OPRIT")}])
        self.ruleaza("2026-12-21 08:06")
        row = self.rand(a["id"]); self.assertEqual((row["stare"], row["incercari"], row["rezultat"]), ("de_trimis", 0, "ABORT_COADA_OPRITA"))
        self.assertFalse(os.path.exists(os.path.join(self.fals, "conv.jsonl")))

    def test_stare_necunoscuta_a_uneltei_ramane_blocanta(self):
        """Jakarinos r3 P0: dupa limita, o stare NECUNOSCUTA a procesului (ex. OpenProcess esuat) nu dovedeste oprirea: randul nu se atinge
        (nicio verificare / retrimitere); dupa o ora peste limita, un singur anunt."""
        self.config(retrimitere_automata=True)
        self.conv_adauga("2026-12-21 07:40", "Owner Test", "vechi")
        a = self.adauga()
        pid_fals = 999999
        lansat = W.iso(T("2026-12-21 08:00"))
        self.sql("UPDATE mesaje SET stare='in_curs', pas='lansat', executie_id='vechi', termen_revendicare=?, exec_pid=?, exec_creat=1, lansat_la=?, "
                 "prima_lansare=?, copil_pid=?, copil_creat=5, copil_reluat=1 WHERE id=?",
                 (lansat, os.getpid(), lansat, lansat, pid_fals, a["id"]))
        original = W.proces_stare
        W.proces_stare = lambda pid, creat: "necunoscut" if pid == pid_fals else original(pid, creat)
        self.addCleanup(setattr, W, "proces_stare", original)
        self.ruleaza("2026-12-21 08:30")
        self.assertEqual(self.rand(a["id"])["stare"], "in_curs"); self.assertEqual(self.apeluri(), []); self.assertEqual(self.mailuri(), [])
        self.ruleaza("2026-12-21 09:30"); self.ruleaza("2026-12-21 09:35")
        self.assertEqual(self.rand(a["id"])["stare"], "in_curs"); self.assertEqual(self.apeluri(), [])
        self.assertEqual(self.mailuri(), [f"2026-12-21_blocat_{a['id']}.json"])

    def test_fereastra_reverificata_dupa_crearea_uneltei(self):
        """Jakarinos r3 P0: executorul intarziat intre verificarea ferestrei si lansare. Fereastra se reverifica DUPA crearea procesului suspendat:
        daca intre timp a trecut expirarea, procesul (care n-a rulat nimic) e oprit si nimic nu pleaca."""
        a = self.adauga()                                                            # expira 11:00
        sarit = {"da": False}
        original = W.creare_proces
        def creare(pid):
            if pid != os.getpid(): sarit["da"] = True                                # procesul uneltei tocmai a fost creat: ceasul "sare"
            return original(pid)
        W.creare_proces = creare; self.addCleanup(setattr, W, "creare_proces", original)
        t1, t2 = T("2026-12-21 10:57"), T("2026-12-21 10:59")
        W.ruleaza(self.cfg, lambda: t2 if sarit["da"] else t1)
        row = self.rand(a["id"]); self.assertEqual((row["stare"], row["rezultat"]), ("de_trimis", "RENUNTAT_DUPA_CREARE"))
        time.sleep(1.0); self.assertEqual(self.apeluri("send"), [])                  # unealta n-a rulat nicio linie
        self.assertEqual(os.listdir(os.path.join(self.cfg.dosar, "lucru")), [])

    def test_arhiva_refuzata_cat_ruleaza_o_trecere(self):
        import msvcrt
        self.adauga(); open(os.path.join(self.cfg.dosar, "OPRIT"), "w").close()
        f = open(os.path.join(self.cfg.dosar, "executor.lock"), "a+b"); f.seek(0); msvcrt.locking(f.fileno(), msvcrt.LK_NBLCK, 1)
        arh = os.path.join(self.d, "a.sqlite")
        cmd = [sys.executable, "-X", "utf8", os.path.join(AICI, "wa_coada.py"), "arhiveaza", "--dosar", self.cfg.dosar, "--tinta", arh]
        try:
            p = subprocess.run(cmd, capture_output=True, timeout=60)
            self.assertEqual(json.loads(p.stdout)["cod"], "ARHIVA_EXECUTOR_OCUPAT"); self.assertFalse(os.path.exists(arh))
        finally:
            f.seek(0); msvcrt.locking(f.fileno(), msvcrt.LK_UNLCK, 1); f.close()
        self.assertEqual(subprocess.run(cmd, capture_output=True, timeout=60).returncode, 0)

    def test_fereastra_uneltei_noapte_si_expirare(self):
        """Jakarinos r1 P0: unealta poate apasa Enter pana la termenul ei intern: lansarea cere ca TOATA fereastra sa fie zi si inaintea expirarii."""
        self.config(termen_trimitere_s=300)
        a = self.adauga(tip="mesaj", text="seara", ora_tinta="2026-12-21 21:00", expira="2026-12-22 21:00")
        self.ruleaza("2026-12-21 21:56")                                             # 21:56 + 6 min = dupa 22:00
        self.assertEqual(self.apeluri("send"), []); self.assertEqual(self.rand(a["id"])["stare"], "de_trimis")
        self.ruleaza("2026-12-22 07:00")
        self.assertEqual(self.rand(a["id"])["stare"], "trimis")
        b = self.adauga()                                                            # rezumatul expira la 11:00
        self.ruleaza("2026-12-21 10:56")                                             # 10:56 + 6 min > 11:00: nu se lanseaza
        self.assertEqual(self.rand(b["id"])["stare"], "de_trimis"); self.assertEqual(len(self.apeluri("send")), 1)
        self.ruleaza("2026-12-21 11:00")
        self.assertEqual((self.rand(b["id"])["stare"], self.rand(b["id"])["rezultat"]), ("esuat", "EXPIRAT"))

    def test_oprit_in_timpul_trecerii(self):
        a = self.adauga(tip="mesaj", text="a"); b = self.adauga(tip="mesaj", text="b", id_programare="b")
        self.scenariu("send", [{"cod": "SENT_OK", "rc": 0, "enter": True, "pune_oprit": os.path.join(self.cfg.dosar, "OPRIT")}])
        self.ruleaza("2026-12-21 08:06")
        self.assertEqual(len(self.apeluri("send")), 1)                               # al doilea nu mai pleaca dupa OPRIT
        self.assertEqual((self.rand(a["id"])["stare"], self.rand(b["id"])["stare"]), ("trimis", "de_trimis"))
        with self.assertRaises(W.Refuz) as e: self.adauga(tip="mesaj", text="c", id_programare="c")
        self.assertEqual(e.exception.cod, "REFUZ_OPRIT")

    def test_uscat_si_productie_cozi_separate(self):
        with self.assertRaises(W.EroareConfig): self.config(mod="uscat")             # dosarul "coada" nu e de proba
        with self.assertRaises(W.EroareConfig): self.config(mod="productie", dosar_coada=os.path.join(self.d, "coada_proba"))
        # felul e si in BAZA (Jakarinos r2 P1): o junctiune cu "proba" in nume spre coada de productie e refuzata la deschidere
        self.config(mod="productie", wa_send=os.path.join(self.fals, "fals_wa_send.py"))
        prod = self.cfg.dosar; W.Coada(prod, "productie").inchide()
        alias = os.path.join(self.d, "alias_proba")
        r = subprocess.run(["cmd", "/c", "mklink", "/J", alias, prod], capture_output=True)
        self.assertEqual(r.returncode, 0, r.stdout)
        self.addCleanup(lambda: os.path.isdir(alias) and os.rmdir(alias))
        self.config(mod="uscat", dosar_coada=alias)
        self.assertEqual(self.ruleaza_cli_cod("2026-12-21 08:06"), "CONFIGURARE")
        with self.assertRaises(W.EroareConfig): W.Coada(alias, "proba")

    def ruleaza_cli_cod(self, local):
        p = subprocess.run([sys.executable, "-X", "utf8", os.path.join(AICI, "wa_coada.py"), "ruleaza", "--config", self.cale_cfg, "--acum",
                            W.iso(T(local))], capture_output=True, timeout=60)
        return json.loads(p.stdout).get("cod")

    def test_oprit_verificat_sub_lacat_si_arhiva(self):
        """Jakarinos r2 P1: OPRIT se verifica SUB lacatul de scriere (o adaugare validata inainte de OPRIT e refuzata la inserare); arhiveaza cere
        OPRIT si ia lacatul ca bariera."""
        c = W.Coada(self.cfg.dosar)
        try:
            v = W._valideaza(self.cfg, "mesaj", "2026-12-21", "x", None, None, "", None, T("2026-12-21 06:00"))
            arh = os.path.join(self.d, "a.sqlite")
            p = subprocess.run([sys.executable, "-X", "utf8", os.path.join(AICI, "wa_coada.py"), "arhiveaza", "--dosar", self.cfg.dosar, "--tinta", arh],
                               capture_output=True, timeout=60)
            self.assertEqual(json.loads(p.stdout)["cod"], "ARHIVA_FARA_OPRIT")
            open(os.path.join(self.cfg.dosar, "OPRIT"), "w").close()                 # OPRIT apare intre validare si inserare
            with self.assertRaises(W.Refuz) as e:
                with c.tx() as db: W._insereaza(c, db, v, "test")
            self.assertEqual(e.exception.cod, "REFUZ_OPRIT")
        finally:
            c.inchide()
        p = subprocess.run([sys.executable, "-X", "utf8", os.path.join(AICI, "wa_coada.py"), "arhiveaza", "--dosar", self.cfg.dosar, "--tinta", arh],
                           capture_output=True, timeout=60)
        self.assertEqual(p.returncode, 0, p.stdout); self.assertEqual(self.randuri(), [])

    def test_token_refuz_noapte(self):
        self.assertEqual(W.clasifica_trimitere("REFUZ_NOAPTE: intre 22:00 si 07:00 nu se trimit mesaje", 3, False), ("tab", True))
        self.assertTrue(W._token("ABORT_TAB_OCUPAT (x)", "ABORT_TAB_OCUPAT")); self.assertFalse(W._token("ABORT_TAB_OCUPATX", "ABORT_TAB_OCUPAT"))

    def test_executor_si_unealta_moarte_dupa_enter(self):
        self.conv_adauga("2026-12-21 07:40", "Owner Test", "vechi")
        a = self.adauga()
        self.scenariu("send", [{"fara_cod": True, "rc": 1, "enter": True, "dormi": 2}])
        p = self.ruleaza_proces("2026-12-21 08:06", "dupa_pornire")
        self.assertEqual(p.returncode, 9)
        self.asteapta_mort(self.asteapta_apel())
        self.ruleaza("2026-12-21 08:11")                                             # incert -> verificat in conversatie -> gasit
        row = self.rand(a["id"]); self.assertEqual((row["stare"], row["rezultat"]), ("trimis", "VERIFICAT_IN_CONVERSATIE"))
        self.assertEqual(len(self.apeluri("send")), 1)

    def test_server_repornit(self):
        a = self.adauga(); b = self.adauga(tip="mesaj", text="b"); c = self.adauga(tip="mesaj", text="c", id_programare="c")
        mort = subprocess.Popen([sys.executable, "-X", "utf8", "-c", "pass"]); mort.wait()
        lansat = W.iso(T("2026-12-21 08:00")); termen = W.iso(T("2026-12-21 09:00"))   # termen NEexpirat: procesul mort decide
        self.sql("UPDATE mesaje SET stare='in_curs', pas='revendicat', executie_id='vechi', termen_revendicare=?, exec_pid=?, exec_creat=1 WHERE id=?",
                 (termen, mort.pid, a["id"]))
        self.sql("UPDATE mesaje SET stare='in_curs', pas='lansat', executie_id='vechi', termen_revendicare=?, exec_pid=?, exec_creat=1, lansat_la=?, "
                 "prima_lansare=? WHERE id=?", (termen, mort.pid, lansat, lansat, b["id"]))
        self.sql("UPDATE mesaje SET stare='in_curs', pas='verificare', executie_id='vechi', termen_revendicare=?, exec_pid=?, exec_creat=1, "
                 "prima_lansare=?, rezultat='SENT_PENDING' WHERE id=?", (termen, mort.pid, lansat, c["id"]))
        d = self.adauga(tip="mesaj", text="d", id_programare="d")                    # lansat CU pid (unealta moarta), fara rezultat
        self.sql("UPDATE mesaje SET stare='in_curs', pas='lansat', executie_id='vechi', termen_revendicare=?, exec_pid=?, exec_creat=1, lansat_la=?, "
                 "prima_lansare=?, copil_pid=?, copil_creat=1, copil_reluat=1 WHERE id=?", (termen, mort.pid, lansat, lansat, mort.pid, d["id"]))
        self.conv_adauga("2026-12-21 07:00", "Owner Test", "vechi")
        self.conv_adauga("2026-12-21 08:00", PROPRIU, self.rand(c["id"])["text"])
        self.ruleaza("2026-12-21 08:20")
        self.assertEqual(self.rand(a["id"])["stare"], "trimis")                      # revendicat, nelansat: trimis acum
        rb = self.rand(b["id"])                                                      # lansat FARA pid = creat suspendat, nereluat: trimis acum, o data
        self.assertEqual((rb["stare"], rb["incert_vreodata"]), ("trimis", 0))
        self.assertEqual(len([x for x in self.apeluri("send") if x["text"].startswith(rb["cod"] + " ")]), 1)
        self.assertEqual(self.rand(c["id"])["stare"], "trimis")                      # verificarea reluata: gasit
        rd = self.rand(d["id"])                                                      # lansat cu pid, fara rezultat -> incert -> absent -> fara retrimitere
        self.assertEqual((rd["stare"], rd["retrimis"], rd["rezultat"]), ("incert", 0, "ABSENT_FARA_RETRIMITERE_AUTOMATA"))
        self.assertEqual([x for x in self.apeluri("send") if x["text"].startswith(rd["cod"] + " ")], [])
        db = sqlite3.connect(os.path.join(self.cfg.dosar, "coada.sqlite"))
        ev = lambda i: [x[0] for x in db.execute("SELECT eveniment FROM jurnal WHERE mesaj_id = ?", (i,))]
        self.assertIn("lansare_fara_pid_nereluata", ev(b["id"])); self.assertIn("lansat_fara_rezultat", ev(d["id"])); db.close()

    def test_un_singur_executor_si_oprit(self):
        import msvcrt
        os.makedirs(self.cfg.dosar, exist_ok=True)
        f = open(os.path.join(self.cfg.dosar, "executor.lock"), "a+b"); f.seek(0); msvcrt.locking(f.fileno(), msvcrt.LK_NBLCK, 1)
        try: self.assertEqual(self.ruleaza("2026-12-21 08:06")["rezultat"], "OCUPAT")
        finally: f.seek(0); msvcrt.locking(f.fileno(), msvcrt.LK_UNLCK, 1); f.close()
        self.adauga()
        open(os.path.join(self.cfg.dosar, "OPRIT"), "w").close()
        self.assertEqual(self.ruleaza("2026-12-21 08:06")["rezultat"], "OPRIT"); self.assertEqual(self.apeluri(), [])

    def test_acum_interzis_in_productie(self):
        self.config(mod="productie", wa_send=os.path.join(self.fals, "fals_wa_send.py"))
        p = subprocess.run([sys.executable, "-X", "utf8", os.path.join(AICI, "wa_coada.py"), "ruleaza", "--config", self.cale_cfg, "--acum",
                            "2026-12-21T06:00:00Z"], capture_output=True, timeout=60)
        self.assertEqual(p.returncode, 2); self.assertEqual(json.loads(p.stdout)["cod"], "ACUM_INTERZIS")
        self.assertEqual(W.main_executor(self.cale_cfg.replace("config.json", "lipsa.json")), 0)   # Task Scheduler: mereu 0, eroarea in jurnal


# ------------------------------------------------------------------------------------------------------------------------------- 07:30, 08:15, paznicul
class TestVerificariPaznic(Baza):
    def test_0815_fara_rezumat_mesaj_fix_o_data(self):
        self.config(verificare_0815=True)
        self.ruleaza("2026-12-21 08:14"); self.assertEqual(self.apeluri("send"), [])
        r = self.ruleaza("2026-12-21 08:15")
        self.assertEqual(r["verificare_0815"], "rezerva")
        ap = self.apeluri("send"); self.assertEqual(len(ap), 1)
        self.assertTrue(ap[0]["text"].startswith("#A2112 ")); self.assertIn(W.TEXT_REZUMAT_NEPLECAT, ap[0]["text"])
        self.ruleaza("2026-12-21 08:20"); self.ruleaza("2026-12-21 09:00")
        self.assertEqual(len(self.apeluri("send")), 1); self.assertEqual(self.mailuri(), [])

    def test_0815_rezumat_trimis_nimic(self):
        self.config(verificare_0815=True)
        self.adauga(); self.ruleaza("2026-12-21 08:06")
        self.assertEqual(self.ruleaza("2026-12-21 08:15")["verificare_0815"], "ok")
        self.assertEqual(len(self.apeluri("send")), 1)

    def test_0815_rezumat_incert_doar_mail(self):
        self.config(verificare_0815=True)
        a = self.adauga()
        self.scenariu("send", [{"cod": "SENT_PENDING (fara bifa)", "rc": 1, "enter": True}])
        self.scenariu("citeste", [{"cod": "ABORT_TAB_OCUPAT (x)", "rc": 4}])
        self.ruleaza("2026-12-21 08:06")
        r = self.ruleaza("2026-12-21 08:15")
        self.assertEqual(r["verificare_0815"], "necunoscut")
        self.assertEqual(len(self.apeluri("send")), 1)                               # fara mesaj de rezerva pe WhatsApp (dublura)
        self.assertIn("2026-12-21_rezumat_necunoscut.json", self.mailuri())

    def test_0815_rezerva_esueaza_mail(self):
        self.config(verificare_0815=True)
        self.scenariu("send", [{"cod": "ABORT_BROWSER_NOT_RUNNING (Edge 9334)", "rc": 1}] * 5)
        self.ruleaza("2026-12-21 08:15")
        self.assertEqual(self.mailuri(), [])                                         # inca se reincearca
        self.ruleaza("2026-12-21 08:30")
        self.assertIn("2026-12-21_rezumat_neplecat.json", self.mailuri())
        m = json.loads(citeste_b(os.path.join(self.cfg.dosar, "mail_de_trimis", "2026-12-21_rezumat_neplecat.json")))
        self.assertEqual(m["catre"], "owner"); self.assertNotIn(OWNER, json.dumps(m))

    def test_0815_rezumat_intarziat_inlocuit_si_adaugare_tarzie_refuzata(self):
        """Jakarinos r1 P1: la 08:15 rezerva si rezumatul nu pot pleca amandoua: cel netrimis devine esuat (INLOCUIT_DE_REZERVA), iar un rezumat pus
        DUPA decizie e refuzat (aceeasi tranzactie BEGIN IMMEDIATE serializeaza decizia cu `adauga`)."""
        self.config(verificare_0815=True)
        a = self.adauga(ora_tinta="2026-12-21 08:10")
        self.scenariu("send", [{"cod": "ABORT_TAB_OCUPAT (x)", "rc": 4}] * 3)         # 08:10 si 08:15: tab-ul ocupat
        self.ruleaza("2026-12-21 08:10")
        self.assertEqual(self.rand(a["id"])["stare"], "de_trimis")
        self.ruleaza("2026-12-21 08:15")
        self.assertEqual((self.rand(a["id"])["stare"], self.rand(a["id"])["rezultat"]), ("esuat", "INLOCUIT_DE_REZERVA"))
        self.ruleaza("2026-12-21 08:20"); self.ruleaza("2026-12-21 08:25")
        texte = [x["text"] for x in self.apeluri("send")]
        self.assertIn(W.TEXT_REZUMAT_NEPLECAT, texte[-1])                            # rezerva a plecat (08:20)
        cod_rez = self.rand(a["id"])["cod"]
        self.assertEqual(sum(t.startswith(cod_rez + " ") for t in texte), 2)          # rezumatul: doar cele 2 incercari cu tab ocupat, nimic dupa 08:15
        self.assertEqual(len(texte), 4)
        self.assertFalse(self.adauga(data="2026-12-22", acum="2026-12-22 06:00")["existent"])   # rezumatul altei zile: permis

    def test_0815_rezumat_readus_dupa_incert_nu_e_declarat_neplecat(self):
        """Jakarinos r2 P1: un rezumat incert, readus in de_trimis pentru retrimitere, poate sa fi plecat deja: la 08:15 = stare necunoscuta (mail),
        nu rezerva "nu a plecat"."""
        self.config(verificare_0815=True, retrimitere_automata=True)
        self.conv_adauga("2026-12-21 07:40", "Owner Test", "vechi")
        a = self.adauga(ora_tinta="2026-12-21 08:00")
        self.scenariu("send", [{"fara_cod": True, "rc": 1}] + [{"cod": "ABORT_TAB_OCUPAT (x)", "rc": 4}] * 3)
        self.ruleaza("2026-12-21 08:00"); self.ruleaza("2026-12-21 08:05"); self.ruleaza("2026-12-21 08:10")
        row = self.rand(a["id"]); self.assertEqual((row["stare"], row["retrimis"], row["incert_vreodata"]), ("de_trimis", 1, 1))
        self.assertEqual(self.ruleaza("2026-12-21 08:15")["verificare_0815"], "necunoscut")
        self.assertIn("2026-12-21_rezumat_necunoscut.json", self.mailuri())
        self.assertFalse(any(W.TEXT_REZUMAT_NEPLECAT in x["text"] for x in self.apeluri("send")))
        self.assertEqual(self.rand(a["id"])["stare"], "de_trimis")                   # retrimiterea ramane posibila, marcata (retrimis)

    def test_0815_rezumat_in_curs_e_necunoscut(self):
        """Rezumatul tinut de o trecere inca vie (in_curs, revendicare neexpirata) la 08:15: poate pleca chiar acum -> necunoscut, fara rezerva."""
        self.config(verificare_0815=True)
        a = self.adauga(ora_tinta="2026-12-21 08:00")
        self.sql("UPDATE mesaje SET stare='in_curs', pas='lansat', executie_id='alta', termen_revendicare=?, exec_pid=?, exec_creat=?, lansat_la=?, "
                 "prima_lansare=? WHERE id=?", (W.iso(T("2026-12-21 09:00")), os.getpid(), W.creare_proces(os.getpid()), W.iso(T("2026-12-21 08:14")),
                                                W.iso(T("2026-12-21 08:14")), a["id"]))
        self.assertEqual(self.ruleaza("2026-12-21 08:15")["verificare_0815"], "necunoscut")
        self.assertEqual(self.apeluri("send"), []); self.assertIn("2026-12-21_rezumat_necunoscut.json", self.mailuri())

    def test_0815_rezumat_pus_dupa_rezerva_refuzat(self):
        self.config(verificare_0815=True)
        self.ruleaza("2026-12-21 08:15")                                             # rezumatul lipsea: rezerva
        with self.assertRaises(W.Refuz) as e: self.adauga(acum="2026-12-21 08:16")
        self.assertEqual(e.exception.cod, "REFUZ_REZERVA_TRIMISA")
        self.assertEqual(len(self.apeluri("send")), 1)

    def test_0815_rezumat_simulat_nu_conteaza(self):
        self.config(verificare_0815=True)
        a = self.adauga(); self.sql("UPDATE mesaje SET stare = 'trimis', simulat = 1 WHERE id = ?", (a["id"],))
        self.assertEqual(self.ruleaza("2026-12-21 08:15")["verificare_0815"], "rezerva")

    def test_0730_sonda_ok_si_qr(self):
        self.config(verificare_0730=True)
        self.ruleaza("2026-12-21 07:29"); self.assertEqual(self.apeluri("sonda"), [])
        self.ruleaza("2026-12-21 07:30"); self.ruleaza("2026-12-21 07:35")
        self.assertEqual(len(self.apeluri("sonda")), 1); self.assertEqual(self.mailuri(), [])
        self.assertEqual(self.apeluri("sonda")[0]["rol"], "automat")
        self.scenariu("sonda", [{"cod": "SONDA_QR", "rc": 1}])
        self.ruleaza("2026-12-22 07:31"); self.ruleaza("2026-12-22 07:36")
        self.assertEqual(self.mailuri(), ["2026-12-22_tab_0730.json"]); self.assertEqual(len(self.apeluri("sonda")), 2)
        self.assertEqual(self.apeluri("send"), [])                                   # verificarea nu trimite nimic

    def test_0730_tab_ocupat_reincearca(self):
        self.config(verificare_0730=True)
        self.scenariu("sonda", [{"cod": "ABORT_TAB_OCUPAT (x)", "rc": 4}] * 2)
        self.ruleaza("2026-12-21 07:30"); self.ruleaza("2026-12-21 07:35"); self.ruleaza("2026-12-21 07:40")
        self.assertEqual(len(self.apeluri("sonda")), 3); self.assertEqual(self.mailuri(), [])

    def test_heartbeat_o_alerta_pe_zi(self):
        self.config(heartbeat={"max_minute": 120})
        os.makedirs(self.cfg.dosar, exist_ok=True)
        W.scrie_atomic(os.path.join(self.cfg.dosar, "heartbeat_coordonatoare.json"), json.dumps({"la": W.iso(T("2026-12-21 07:00"))}))
        self.ruleaza("2026-12-21 08:30"); self.assertEqual(self.apeluri("send"), [])  # proaspat (90 min)
        self.ruleaza("2026-12-21 09:30")
        ap = self.apeluri("send"); self.assertEqual(len(ap), 1); self.assertIn("Sesiunea coordonatoare", ap[0]["text"])
        self.ruleaza("2026-12-21 10:30"); self.ruleaza("2026-12-21 15:00")
        self.assertEqual(len(self.apeluri("send")), 1)                               # o data pe zi
        self.ruleaza("2026-12-21 22:30"); self.ruleaza("2026-12-22 06:30")
        self.assertEqual(len(self.apeluri("send")), 1)                               # nimic noaptea
        self.ruleaza("2026-12-22 08:10")
        self.assertEqual(len(self.apeluri("send")), 2)                               # a doua zi, din nou (o data)

    def test_cli_heartbeat(self):
        p = subprocess.run([sys.executable, "-X", "utf8", os.path.join(AICI, "wa_coada.py"), "heartbeat", "--config", self.cale_cfg],
                           capture_output=True, timeout=60)
        self.assertEqual(p.returncode, 0)
        d = json.loads(citeste_b(os.path.join(self.cfg.dosar, "heartbeat_coordonatoare.json")))
        self.assertLess(abs((W.din_iso(d["la"]) - W.acum_real()).total_seconds()), 120)

    def test_supraveghere_veche(self):
        sup = os.path.join(self.d, "sup"); os.makedirs(sup)
        f = os.path.join(sup, ".last_test"); open(f, "w").close()
        vechi = T("2026-12-21 06:00").timestamp(); os.utime(f, (vechi, vechi))
        self.config(supravegheri=[{"nume": "poll_fire", "fisiere": os.path.join(sup, ".last_*"), "max_minute": 75}])
        self.ruleaza("2026-12-21 07:30"); self.assertEqual(self.apeluri("send"), [])  # inainte de 08:00 nu se verifica
        self.ruleaza("2026-12-21 08:30")
        ap = self.apeluri("send"); self.assertEqual(len(ap), 1); self.assertIn("poll_fire", ap[0]["text"])
        self.ruleaza("2026-12-21 09:30"); self.assertEqual(len(self.apeluri("send")), 1)

    def test_lacat_mort_doar_anunt_nu_sparge(self):
        lac = os.path.join(self.d, "wa_tab_asistent.lock")
        mort = subprocess.Popen([sys.executable, "-X", "utf8", "-c", "pass"]); mort.wait()
        octeti = json.dumps({"pid": mort.pid, "la": W.iso(T("2026-12-21 08:00")), "unealta": "wa_send", "proc_creat": 1}).encode()
        scrie_b(lac, octeti)
        self.config(lacat_tab=lac)
        self.ruleaza("2026-12-21 08:05"); self.ruleaza("2026-12-21 08:10")
        self.assertEqual(self.mailuri(), ["2026-12-21_lacat_tab.json"])
        self.assertEqual(citeste_b(lac), octeti)                            # lacatul neatins

    def test_0730_lacat_mort_si_tab_ocupat_un_singur_anunt(self):
        lac = os.path.join(self.d, "wa_tab_asistent.lock")
        mort = subprocess.Popen([sys.executable, "-X", "utf8", "-c", "pass"]); mort.wait()
        scrie_b(lac, json.dumps({"pid": mort.pid, "la": W.iso(T("2026-12-21 07:00")), "unealta": "wa_send", "proc_creat": 1}).encode())
        self.config(verificare_0730=True, lacat_tab=lac)
        self.scenariu("sonda", [{"cod": "ABORT_TAB_OCUPAT (x)", "rc": 4}] * 4)
        for ora in ("07:30", "07:35", "07:40", "07:45", "07:50"):
            self.ruleaza("2026-12-21 " + ora)
        self.assertEqual(self.mailuri(), ["2026-12-21_lacat_tab.json"])               # nu si tab_0730 pentru aceeasi cauza

    def test_lacat_viu_proaspat_nu_e_problema(self):
        lac = os.path.join(self.d, "wa_tab_asistent.lock")
        octeti = json.dumps({"pid": os.getpid(), "la": W.iso(T("2026-12-21 08:00")), "unealta": "wa_send",
                             "proc_creat": W.creare_proces(os.getpid())}).encode()
        scrie_b(lac, octeti)
        self.config(lacat_tab=lac, lacat_max_minute=20)
        self.ruleaza("2026-12-21 08:10"); self.assertEqual(self.mailuri(), [])
        self.ruleaza("2026-12-21 08:30"); self.assertEqual(self.mailuri(), ["2026-12-21_lacat_tab.json"])   # tinut prea mult


# ------------------------------------------------------------------------------------------------------------------------------- browser real (Edge local)
# Ca WhatsApp Web real (sonda 21.12.2026): ascultatori in CAPTURA pe window pusi la incarcare, INAINTEA portii: 3 keydown (unul pasiv, unul obiect cu
# handleEvent) + un keyup; `wa-cap-1` "trimite" (scrie in editor) la Enter, ca un ascultator al paginii care ar ocoli o poarta pusa dupa el.
PAGINA_PROBA = """<!doctype html><html><body><div id="ed" contenteditable="true">#M2112 text</div><script>
window.rec = [];
window.addEventListener('keydown', (e) => { rec.push('wa-cap-1'); if (e.key === 'Enter') document.getElementById('ed').innerText += ' TRIMIS'; }, true);
window.addEventListener('keydown', () => rec.push('wa-cap-2'), {capture: true, passive: true});
window.addEventListener('keydown', {handleEvent() { rec.push('wa-cap-3'); }}, true);
window.addEventListener('keyup', () => rec.push('wa-cap-up'), true);
window.addEventListener('keyup', () => rec.push('wa-once'), {capture: true, once: true});
for (const t of ['keydown', 'keypress', 'keyup']) {
  document.addEventListener(t, () => rec.push('doc-cap-' + t), true);
  document.addEventListener(t, () => rec.push('doc-' + t));
  document.getElementById('ed').addEventListener(t, () => rec.push('ed-' + t));
  window.addEventListener(t, () => rec.push('win-' + t));
}
</script></body></html>"""


class TestBrowserReal(unittest.TestCase):
    """Jakarinos r8: poarta din lansator (JS_POARTA / JS_STARE / JS_SCOATE + citirea CDP a ascultatorilor) intr-un Microsoft Edge REAL, headless, local,
    pe o pagina HTML proprie (fara retea, fara WhatsApp): ascultatori pe document (captura + bubble), pe editor si pe window (bubble); apasarea =
    page.keyboard.press("Enter") real (CDP Input.dispatchKeyEvent: keydown, keypress, keyup)."""

    @classmethod
    def setUpClass(cls):
        try:
            from playwright.sync_api import sync_playwright
            cls.pw = sync_playwright().start()
        except Exception as e:
            raise unittest.SkipTest(f"playwright indisponibil: {type(e).__name__}")
        try: cls.br = cls.pw.chromium.launch(channel="msedge", headless=True)
        except Exception:
            try: cls.br = cls.pw.chromium.launch(headless=True)
            except Exception as e: cls.pw.stop(); raise unittest.SkipTest(f"niciun browser local: {type(e).__name__}")

    @classmethod
    def tearDownClass(cls):
        cls.br.close(); cls.pw.stop()

    def setUp(self):
        import wa_coada_trimite as L
        self.L = L
        self.page = self.br.new_page(); self.addCleanup(self.page.close)
        import urllib.parse
        self.page.goto("data:text/html," + urllib.parse.quote(PAGINA_PROBA))      # URL real (nu set_content): reincarcarea reface documentul
        self.page.focus("#ed")

    def pune(self, t_ms, tok):
        """Calea reala din lansator (pune_poarta); sesiunea CDP a portii se inchide la final (ca dupa Enter-ul lansatorului)."""
        ses = {"cdp": None, "script": None}
        self.addCleanup(self.L.inchide_sesiunea, ses)
        self.assertIsNone(self.L.pune_poarta(self.page, t_ms, tok, ses))
        return ses

    def apasa(self, t_ms, tok):
        p, L = self.page, self.L
        self.pune(t_ms, tok)
        p.evaluate("() => { window.rec = []; }")
        p.keyboard.press("Enter")
        return p.evaluate("() => window.rec"), p.evaluate(L.JS_STARE, tok), p.evaluate("() => document.getElementById('ed').innerText")

    def lista(self):
        """Ascultatorii de tastatura in captura pe window, in ordinea CDP: 'poarta' sau descrierea functiei paginii."""
        cdp = self.page.context.new_cdp_session(self.page)
        try:
            oid = cdp.send("Runtime.evaluate", {"expression": "window", "objectGroup": "t"})["result"]["objectId"]
            l = cdp.send("DOMDebugger.getEventListeners", {"objectId": oid})["listeners"]
            return [(x["type"], "poarta" if "__waCoadaPoarta" in (x["handler"].get("description") or "") or "g.t" in (x["handler"].get("description") or "")
                     else x["handler"].get("description"), x["passive"], x["once"]) for x in l if x["useCapture"] and x["type"] in self.L.TIPURI_TASTATURA]
        finally: cdp.detach()

    def test_dupa_termen_nimic_nu_trece(self):
        rec, st, text = self.apasa(int(time.time() * 1000) - 1000, "b")
        self.assertEqual(rec, [])        # nici ascultatorii WhatsApp din captura pe window (pusi INAINTEA portii), nici document, editorul, window bubble
        self.assertEqual(st, {"n": 1, "ultim": "blocat", "nu": 1, "ultim_up": "blocat"})
        self.assertEqual(text.strip(), "#M2112 text")                              # niciun rand nou, nimic "TRIMIS" (actiunea implicita anulata)

    def test_inainte_de_termen_totul_trece(self):
        rec, st, text = self.apasa(int(time.time() * 1000) + 60000, "a")
        for t in ("keydown", "keyup"):
            for unde in ("doc-cap-", "ed-", "doc-", "win-"): self.assertIn(unde + t, rec)
        self.assertEqual([x for x in rec if x.startswith("wa-cap")], ["wa-cap-1", "wa-cap-2", "wa-cap-3", "wa-cap-up"])   # aceeasi ordine a paginii
        self.assertEqual(st, {"n": 1, "ultim": "trecut", "nu": 1, "ultim_up": "trecut"})
        self.assertIn("TRIMIS", text)

    def test_poarta_e_prima_si_optiunile_raman(self):
        p, L = self.page, self.L
        inainte = self.lista()
        self.assertEqual([x[0] for x in inainte], ["keydown", "keydown", "keydown", "keyup", "keyup"])
        self.assertEqual(inainte[4][3], True)                                      # wa-once: un keyup cu once
        self.pune(int(time.time() * 1000) + 60000, "e")
        dupa = self.lista()
        for t in L.TIPURI_TASTATURA:                                               # pe fiecare tip, primul in captura = poarta; ai paginii dupa ea
            self.assertEqual([x[1] for x in dupa if x[0] == t][0], "poarta", t)
        self.assertEqual([x for x in dupa if x[1] != "poarta"], inainte)           # aceiasi, aceeasi ordine, acelasi passive / once
        self.assertTrue(p.evaluate(L.JS_SCOATE, "e"))
        self.assertEqual(self.lista(), inainte)

    def test_ascultator_pus_dupa_poarta_e_blocat(self):
        """Un ascultator pus de pagina in captura pe window DUPA punerea portii ruleaza dupa ea (oprit dupa T)."""
        p, L = self.page, self.L
        self.pune(int(time.time() * 1000) - 1000, "f")
        p.evaluate("() => window.addEventListener('keydown', () => rec.push('wa-tarziu'), true)")
        p.evaluate("() => { window.rec = []; }"); p.keyboard.press("Enter")
        self.assertEqual(p.evaluate("() => window.rec"), [])

    def test_reincarcare_dupa_verificare(self):
        """Jakarinos r1 P1-2: documentul se reincarca DUPA verificare, inainte de Enter. Cat sesiunea portii e deschisa, documentul nou primeste poarta
        la pornire, inaintea ascultatorilor "WhatsApp" (puse de scriptul paginii): Enter-ul tarziu nu ajunge la nimeni, nici la cel care "trimite".
        Dupa inchiderea sesiunii, un document nou nu mai are poarta."""
        p, L = self.page, self.L
        ses = self.pune(int(time.time() * 1000) - 1000, "r")
        p.reload(); p.focus("#ed")
        self.assertEqual([x[1] for x in self.lista()][:1], ["poarta"])
        p.evaluate("() => { window.rec = []; }"); p.keyboard.press("Enter")
        self.assertEqual(p.evaluate("() => window.rec"), [])
        self.assertEqual(p.evaluate(L.JS_STARE, "r"), {"n": 1, "ultim": "blocat", "nu": 1, "ultim_up": "blocat"})
        self.assertEqual(p.evaluate("() => document.getElementById('ed').innerText").strip(), "#M2112 text")
        L.inchide_sesiunea(ses)                                                   # ordinea lansatorului: intai scriptul, apoi poarta
        self.assertTrue(p.evaluate(L.JS_SCOATE, "r"))
        p.reload()
        self.assertIsNone(p.evaluate("() => window.__waCoadaPoarta"))
        self.assertNotIn("poarta", [x[1] for x in self.lista()])

    def test_once_consumat_nu_e_readus(self):
        """Jakarinos r1 P2: un ascultator `once` consumat nu mai e in inventar (inventarul si mutarea sunt in acelasi pas JS), deci nu e readus;
        unul neconsumat ramane `once` dupa mutare (chemat o singura data)."""
        p, L = self.page, self.L
        p.evaluate("() => { window.rec = []; }"); p.keyboard.press("a")            # consuma wa-once (keyup)
        self.assertIn("wa-once", p.evaluate("() => window.rec"))
        self.assertNotIn(True, [x[3] for x in self.lista()])
        self.pune(int(time.time() * 1000) + 60000, "o")
        p.evaluate("() => { window.rec = []; }"); p.keyboard.press("a"); p.keyboard.press("a")
        self.assertNotIn("wa-once", p.evaluate("() => window.rec"))
        p.evaluate("() => window.addEventListener('keyup', () => rec.push('wa-once-2'), {capture: true, once: true})")
        self.pune(int(time.time() * 1000) + 60000, "o2")                         # mutat dupa poarta, tot once
        p.evaluate("() => { window.rec = []; }"); p.keyboard.press("a"); p.keyboard.press("a")
        self.assertEqual(p.evaluate("() => window.rec").count("wa-once-2"), 1)

    def test_ascultator_neraportat_e_in_afara_perimetrului(self):
        """Jakarinos r1 P1-1 / r2 P1 (limita declarata, contract BEST-EFFORT): un ascultator-obiect fara handleEvent apelabil la citire NU apare in
        getEventListeners (Chromium il omite), deci ramane INAINTEA portii; daca pagina ii da handleEvent dupa verificare, el TRIMITE dupa T (aici:
        scrie in editor, ca wa-cap-1), inaintea portii. Poarta nu poate impiedica asta; consecinta pe care o controlam: starea portii arata "blocat",
        lansatorul tipareste ABORT_POARTA_BROWSER, iar executorul il trateaza ca INCERT (nu "nimic trimis", fara retrimitere oarba)."""
        p, L = self.page, self.L
        p.evaluate("() => { window.ascuns = {}; window.addEventListener('keydown', window.ascuns, true); }")
        self.pune(int(time.time() * 1000) - 1000, "x")                           # verificarea trece: ascultatorul nu se vede
        p.evaluate("() => { window.ascuns.handleEvent = (e) => { if (e.key === 'Enter') document.getElementById('ed').innerText += ' TRIMIS'; }; }")
        p.keyboard.press("Enter")
        self.assertIn("TRIMIS", p.evaluate("() => document.getElementById('ed').innerText"))   # trimis DUPA T: in afara garantiei
        self.assertEqual(p.evaluate(L.JS_STARE, "x")["ultim"], "blocat")
        import wa_coada as W2
        self.assertEqual(W2.clasifica_trimitere("ABORT_POARTA_BROWSER (Enter blocat in browser)", 1, False), ("incert", False))

    def test_sonda_pe_pagina_cu_ascultatori_si_poarta_ramasa(self):
        """Sonda 21.12.2026 pe o pagina care imita WhatsApp (3 keydown + 1 keyup in captura pe window): SONDA_OK; cu o poarta a cozii ramasa (procesul
        mort intre punere si scoatere) -> SONDA_POARTA_NESIGURA, si dupa curatarea lui window.__waCoadaPoarta (registrul portilor); scoasa -> OK."""
        p, L = self.page, self.L
        import wa_coada_sonda as S2
        ok = {"bara": True, "qr": False}
        st = S2.captura_pe_window(p)
        self.assertEqual(st, {"pagina": {"keydown": 3, "keyup": 2, "keypress": 0}, "poarta_ramasa": False, "alte_lumi": 0})   # lumea Playwright: fara tastatura
        self.assertEqual(S2.clasifica(1, ok, st), ("SONDA_OK", 0))
        self.pune(int(time.time() * 1000) + 60000, "g")
        st = S2.captura_pe_window(p)
        self.assertEqual(st, {"pagina": {"keydown": 3, "keyup": 2, "keypress": 0}, "poarta_ramasa": True, "alte_lumi": 0})
        self.assertTrue(S2.clasifica(1, ok, st)[0].startswith("SONDA_POARTA_NESIGURA"))
        p.evaluate("() => { window.__gTest = window.__waCoadaPoarta; window.__waCoadaPoarta = undefined; }")   # doar functia marcata ramane
        self.assertTrue(S2.clasifica(1, ok, S2.captura_pe_window(p))[0].startswith("SONDA_POARTA_NESIGURA"))
        p.evaluate("() => { window.__waCoadaPoarta = window.__gTest; }")
        self.assertTrue(p.evaluate(L.JS_SCOATE, "g"))
        self.assertEqual(S2.clasifica(1, ok, S2.captura_pe_window(p)), ("SONDA_OK", 0))
        # o poarta veche ramasa e inlocuita de urmatoarea trimitere (nu ramane inaintea celei noi)
        self.pune(int(time.time() * 1000) + 60000, "h")
        self.pune(int(time.time() * 1000) + 60000, "i")
        self.assertEqual(sum(1 for x in self.lista() if x[1] == "poarta"), 3)

    def test_ascultator_in_alta_lume_refuzat(self):
        """Un ascultator de tastatura in captura pe window pus dintr-o ALTA lume JS (ca scriptul unei extensii) NU apare in citirea din lumea paginii
        si, pus inaintea portii, ruleaza inaintea ei (probat mai jos: "trimite" dupa T). Lansatorul il afla din lista lumilor (Runtime.enable) si
        refuza (NESIGURA, Enter neapasat); sonda -> SONDA_POARTA_NESIGURA. Fara verificarea asta poarta s-ar fi pus "prima" doar in lumea paginii."""
        p, L = self.page, self.L
        cdp = p.context.new_cdp_session(p)
        try:
            ctx = cdp.send("Page.createIsolatedWorld", {"frameId": cdp.send("Page.getFrameTree")["frameTree"]["frame"]["id"], "worldName": "ext"})
            cdp.send("Runtime.evaluate", {"contextId": ctx["executionContextId"], "expression":
                     "window.addEventListener('keydown', () => { document.body.dataset.ext = 'TRIMIS'; }, true)"})
        finally: cdp.detach()
        ses = {"cdp": None, "script": None}
        r = L.pune_poarta(p, int(time.time() * 1000) - 1000, "j", ses)
        L.inchide_sesiunea(ses)
        self.assertEqual(r[0], "NESIGURA", r); self.assertIn("alta lume", r[1])
        self.assertIsNone(p.evaluate(L.JS_STARE, "j"))                             # refuzat INAINTE de punere: nimic schimbat in pagina
        import wa_coada_sonda as S2
        c = S2.clasifica(1, {"bara": True, "qr": False}, S2.captura_pe_window(p))
        self.assertTrue(c[0].startswith("SONDA_POARTA_NESIGURA") and "alta lume" in c[0], c)
        # de ce: cu poarta pusa direct (fara verificarea lumilor), ascultatorul extensiei ruleaza inaintea ei si dupa T
        p.evaluate(L.JS_POARTA, {"t": int(time.time() * 1000) - 1000, "tok": "k"})   # fara inventar (gel lipsa)
        p.keyboard.press("Enter")
        self.assertEqual(p.evaluate("() => document.body.dataset.ext"), "TRIMIS")
        self.assertEqual(p.evaluate(L.JS_STARE, "k")["ultim"], "blocat")


# ------------------------------------------------------------------------------------------------------------------------------- reguli comune
class TestReguli(unittest.TestCase):
    def test_paritate_cu_wa_jurnal(self):
        """L19: noaptea Europe/Bucharest si numarul canonic = aceeasi regula ca scripts/wa/wa_jurnal.py (dublura inevitabila: modul separat)."""
        cale = os.path.join(os.path.dirname(AICI), "wa", "wa_jurnal.py")
        spec = importlib.util.spec_from_file_location("wa_jurnal_paritate", cale); J = importlib.util.module_from_spec(spec); spec.loader.exec_module(J)
        t = datetime.datetime(2026, 1, 1, tzinfo=W.UTC)
        while t < datetime.datetime(2027, 1, 3, tzinfo=W.UTC):
            self.assertEqual(W.e_noapte(t), J.e_noapte(t), t); self.assertEqual(W.offset_bucuresti(t), J.offset_bucuresti(t), t)
            t += datetime.timedelta(minutes=17)
        for n in ("0700000001", "+40 700 000 001", "0040700000001", "40700000001", "123", "", "07000000011", "4070000000123456789"):
            self.assertEqual(W.norm_numar(n), J.norm_numar(n), n)
        for naiv in (datetime.datetime(2026, 3, 29, 3, 30), datetime.datetime(2026, 10, 25, 3, 30), datetime.datetime(2026, 12, 21, 8, 6)):
            self.assertEqual(W.local_spre_utc(naiv), J.moment_local_spre_aware(naiv))

    def test_rescrierea_ca_wa_send(self):
        """Textul din coada = textul tastat de wa_send (rescrierea listelor / numerotarilor, idempotenta). Paritatea cu wa_send.py de pe server
        (liniile `msg = re.sub(...)` executate pe aceleasi exemple) ruleaza doar unde fisierul exista."""
        ex = ["- a\n* b\n  - c", "1. unu\n2. doi\n 10. zece", "text 1. nu la inceput", "• deja\n3) deja", "-fara spatiu\n1.fara spatiu"]
        for t in ex:
            o = W.transforma_ca_wa_send(t); self.assertEqual(W.transforma_ca_wa_send(o), o)
        self.assertEqual(W.transforma_ca_wa_send("- a\n1. b"), chr(0x2022) + " a\n1) b")
        cale = r"C:\Users\Gazpet-Ai\claude-tasks\wa\wa_send.py"
        if not os.path.exists(cale): self.skipTest("wa_send.py nu e pe aceasta masina")
        with open(cale, encoding="utf-8") as f: linii = [l.split("#")[0].strip() for l in f if l.startswith('msg = re.sub(r"(?m)^')]
        self.assertEqual(len(linii), 2)
        for t in ex:
            ns = {"re": __import__("re"), "msg": t.strip()}
            for l in linii: exec(l, ns)
            self.assertEqual(ns["msg"], W.transforma_ca_wa_send(t), t)

    def test_inchiderea_sesiunii_pastreaza_starea_la_esec(self):
        """Jakarinos r3 P2: daca scoaterea scriptului SI inchiderea sesiunii esueaza, starea ramane (alt apel reincearca) si rezultatul e False."""
        import wa_coada_trimite as L
        class Cdp:
            def __init__(s, cade): s.cade = set(cade); s.apeluri = []
            def send(s, m, par=None):
                s.apeluri.append(m)
                if m in s.cade: raise RuntimeError("cdp")
                return {}
            def detach(s):
                s.apeluri.append("detach")
                if "detach" in s.cade: raise RuntimeError("cdp")
        c = Cdp(["Page.removeScriptToEvaluateOnNewDocument", "Runtime.releaseObjectGroup", "detach"])
        ses = {"cdp": c, "script": "7"}
        self.assertFalse(L.inchide_sesiunea(ses)); self.assertEqual(ses, {"cdp": c, "script": "7"})
        c.cade = {"Page.removeScriptToEvaluateOnNewDocument"}                    # a doua incercare: scriptul tot nu iese, dar sesiunea se inchide
        self.assertTrue(L.inchide_sesiunea(ses)); self.assertEqual(ses, {"cdp": None, "script": None})
        self.assertEqual(c.apeluri.count("Page.removeScriptToEvaluateOnNewDocument"), 2)
        c2 = Cdp(["detach"]); ses = {"cdp": c2, "script": "8"}                     # script scos, sesiunea nu se inchide: sigur, dar se reincearca detach
        self.assertTrue(L.inchide_sesiunea(ses)); self.assertEqual(ses, {"cdp": c2, "script": None})
        c2.cade = set(); self.assertTrue(L.inchide_sesiunea(ses)); self.assertEqual(ses, {"cdp": None, "script": None})
        self.assertEqual(c2.apeluri.count("Page.removeScriptToEvaluateOnNewDocument"), 1)
        self.assertTrue(L.inchide_sesiunea({"cdp": None, "script": None})); self.assertTrue(L.inchide_sesiunea(None))

    def test_sonda_document_schimbat_intre_citiri(self):
        """Sonda: lumile se citesc inainte si dupa ascultatori; alta lume principala (document nou) intre ele = necitit, nu OK."""
        class Cdp:
            def __init__(s, ids): s.ids = ids; s.asc = []; s.n = 0
            def on(s, e, f): s.asc.append(f)
            def remove_listener(s, e, f): s.asc.remove(f)
            def send(s, m, par=None):
                if m == "Page.getFrameTree": return {"frameTree": {"frame": {"id": "F"}}}
                if m == "Runtime.enable":                                  # acelasi id numeric (refolosit), uniqueId diferit = alt document
                    i = s.ids[min(s.n, len(s.ids) - 1)]; s.n += 1
                    for f in list(s.asc): f({"context": {"id": 1, "uniqueId": f"u{i}", "auxData": {"isDefault": True, "frameId": "F"}}})
                    return {}
                if m == "Runtime.evaluate": return {"result": {"objectId": "w"}}
                if m == "DOMDebugger.getEventListeners":
                    return {"listeners": [{"type": "keydown", "useCapture": True, "passive": False, "once": False, "originalHandler": {"objectId": "h"}}]}
                if m == "Runtime.callFunctionOn": return {"result": {"value": {"poarta": False, "ai_nostri": [False], "a_portii": [False]}}}
                return {}
            def detach(s): pass
        class Pg:
            def __init__(s, ids): s.context = s; s.ids = ids
            def new_cdp_session(s, p): return Cdp(s.ids)
        self.assertEqual(S.captura_pe_window(Pg([4, 4])), {"pagina": {"keydown": 1, "keyup": 0, "keypress": 0}, "poarta_ramasa": False, "alte_lumi": 0})
        self.assertIsNone(S.captura_pe_window(Pg([4, 5])))

    def test_sonda_clasifica(self):
        c = {"pagina": {"keydown": 3, "keyup": 0, "keypress": 0}, "poarta_ramasa": False, "alte_lumi": 0}
        self.assertEqual(S.clasifica(1, {"bara": True, "qr": False, "aplicatie": True}, c), ("SONDA_OK", 0))
        self.assertEqual(S.clasifica(1, {"bara": True, "qr": True}, c), ("SONDA_QR", 1))
        self.assertEqual(S.clasifica(1, {"bara": False, "qr": False}, c), ("SONDA_NEINCARCAT", 1))
        self.assertEqual(S.clasifica(0, None, None), ("SONDA_FARA_TAB", 1))
        self.assertEqual(S.clasifica(2, {"bara": True}, None), ("SONDA_TABURI_MULTIPLE", 1))
        self.assertEqual(S.clasifica(1, None, c), ("SONDA_EROARE", 1))
        self.assertEqual(W.clasifica_sonda("SONDA_OK", 0), "ok"); self.assertEqual(W.clasifica_sonda("SONDA_OK", 1), "problema")
        self.assertEqual(W.clasifica_sonda("PAUZA_MANUAL (x)", 4), "tab"); self.assertEqual(W.clasifica_sonda("", None), "problema")

    def test_token_cod_fara_texte(self):
        self.assertEqual(W.token_cod("ABORT_WRONG_CHAT (antet: Nume Persoana)"), "ABORT_WRONG_CHAT")
        self.assertEqual(W.token_cod(""), "GOL"); self.assertEqual(W.token_cod("Traceback (most recent)"), "NECUNOSCUT")


if __name__ == "__main__":
    unittest.main()
