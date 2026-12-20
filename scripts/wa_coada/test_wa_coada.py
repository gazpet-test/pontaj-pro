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

FALS_SEND = r'''
import os, sys, json, time
D = os.environ["FALS_DIR"]; sys.path.insert(0, os.environ["FALS_MOD_DIR"]); import wa_coada as W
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
if pas.get("enter"):
    with open(os.path.join(D, "conv.jsonl"), "a", encoding="utf-8") as f:
        f.write(json.dumps({"la": os.environ["WA_COADA_ACUM"], "exp": "Asistent Test", "text": " ".join(msg.split())}) + "\n")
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
print("CHAT: Owner Test")
for m in linii[-n:]:
    loc = W.ora_locala(W.din_iso(m["la"]))
    print(f"[{loc.strftime('%d.%m.%Y %H:%M')}] {m['exp']}: {m['text']}")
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
        for nume, cod in (("fals_wa_send.py", FALS_SEND), ("fals_wa_citeste.py", FALS_CITESTE), ("fals_sonda.py", FALS_SONDA)):
            with open(os.path.join(self.fals, nume), "w", encoding="utf-8") as f: f.write(cod)
        os.environ["FALS_DIR"] = self.fals; os.environ["FALS_MOD_DIR"] = AICI
        self.cfg = self.config()

    def tearDown(self):
        shutil.rmtree(self.d, ignore_errors=True)

    def config(self, **extra):
        d = {"versiune": 1, "mod": "test", "owner_numar": OWNER, "dosar_coada": os.path.join(self.d, "coada"), "python": sys.executable,
             "wa_send": os.path.join(self.fals, "fals_wa_send.py"), "wa_citeste": os.path.join(self.fals, "fals_wa_citeste.py"),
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

    def conv_adauga(self, la_local, exp, text):
        with open(os.path.join(self.fals, "conv.jsonl"), "a", encoding="utf-8") as f:
            f.write(json.dumps({"la": W.iso(T(la_local)), "exp": exp, "text": text}) + "\n")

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
        self.assertTrue(row["text"].startswith("#D2112 Rezumat test\n1. punct unu"))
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
        self.config(mod="uscat", wa_send=os.path.join(self.fals, "fals_wa_send.py"))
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
        self.config(mod="uscat", wa_send=os.path.join(self.fals, "fals_wa_send.py"))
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
        self.assertEqual(self.apeluri("send")[0]["text"], "#D2112 Rezumat CLI\n1. unu")   # CRLF normalizat, albul final scos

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

    def test_incert_absent_o_singura_retrimitere(self):
        self.conv_adauga("2026-12-21 07:40", "Owner Test", "mesaj vechi")           # acopera momentul de dinaintea lansarii
        a = self.adauga()
        self.scenariu("send", [{"fara_cod": True, "rc": 1}, {"fara_cod": True, "rc": 1}])   # mort inainte de Enter, de doua ori
        self.ruleaza("2026-12-21 08:06")
        self.assertEqual(self.rand(a["id"])["stare"], "incert")
        self.ruleaza("2026-12-21 08:11")                                             # verificare: absent -> retrimis -> moare iar -> incert
        row = self.rand(a["id"]); self.assertEqual((row["stare"], row["retrimis"]), ("incert", 1))
        ap = self.apeluri("send"); self.assertEqual(len(ap), 2)
        self.assertTrue(ap[1]["text"].endswith("\n(retrimis)")); self.assertFalse(ap[0]["text"].endswith("(retrimis)"))
        self.ruleaza("2026-12-21 08:16")                                             # absent si dupa retrimitere: esuat, fara a treia
        row = self.rand(a["id"]); self.assertEqual((row["stare"], row["rezultat"]), ("esuat", "ABSENT_DUPA_RETRIMITERE"))
        self.ruleaza("2026-12-21 08:21")
        self.assertEqual(len(self.apeluri("send")), 2)

    def test_incert_absent_dupa_expirare_fara_retrimitere(self):
        self.conv_adauga("2026-12-21 07:40", "Owner Test", "mesaj vechi")
        a = self.adauga()                                                            # rezumatul expira la 11:00
        self.scenariu("send", [{"fara_cod": True, "rc": 1}])
        self.ruleaza("2026-12-21 10:58")                                             # verificarea vine abia la trecerea urmatoare, dupa 11:00
        self.assertEqual(self.rand(a["id"])["stare"], "incert")
        self.ruleaza("2026-12-21 11:05")
        row = self.rand(a["id"]); self.assertEqual((row["stare"], row["rezultat"], row["retrimis"]), ("esuat", "ABSENT_EXPIRAT", 0))
        self.ruleaza("2026-12-21 11:10")
        self.assertEqual(len(self.apeluri("send")), 1)

    def test_retrimis_gasit_dupa_absent(self):
        self.conv_adauga("2026-12-21 07:40", "Owner Test", "mesaj vechi")
        a = self.adauga()
        self.scenariu("send", [{"fara_cod": True, "rc": 1}, {"cod": "SENT_OK", "rc": 0, "enter": True}])
        self.ruleaza("2026-12-21 08:06"); self.ruleaza("2026-12-21 08:11")
        self.assertEqual(self.rand(a["id"])["stare"], "trimis")
        self.assertEqual(len(self.apeluri("send")), 2)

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

    def test_citatul_owner_nu_e_dovada_si_cod_vechi(self):
        pl = W.iso(T("2026-12-21 08:06"))
        out = ("CHAT: x\n[21.12.2026 07:00] Owner Test: alt mesaj\n[21.12.2026 08:07] Owner Test: #D2112 Rezumat test (citat)\n"
               "[20.12.2025 08:06] Asistent Test: #D2112 de anul trecut\nCITIT_OK (3 randuri)")
        self.assertEqual(W.analizeaza_citire(out, 0, "#D2112", pl, [PROPRIU, W.EXPEDITOR_EU]), "absent")
        out2 = out.replace("CITIT_OK", "[21.12.2026 08:06] Asistent Test: #D2112 Rezumat test\nCITIT_OK")
        self.assertEqual(W.analizeaza_citire(out2, 0, "#D2112", pl, [PROPRIU, W.EXPEDITOR_EU]), "gasit")
        self.assertEqual(W.analizeaza_citire(out2.replace("#D2112 R", "#D2112b R"), 0, "#D2112", pl, [PROPRIU]), "absent")
        self.assertEqual(W.analizeaza_citire(out2, 1, "#D2112", pl, [PROPRIU]), "neconcludent")
        self.assertEqual(W.analizeaza_citire(out2.replace("CITIT_OK (3 randuri)", ""), 0, "#D2112", pl, [PROPRIU]), "neconcludent")
        self.assertEqual(W.analizeaza_citire("ABORT_TAB_OCUPAT (x)", 4, "#D2112", pl, [PROPRIU]), "tab")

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
        self.conv_adauga("2026-12-21 07:00", "Owner Test", "vechi")
        self.conv_adauga("2026-12-21 08:00", PROPRIU, self.rand(c["id"])["text"])
        self.ruleaza("2026-12-21 08:20")
        self.assertEqual(self.rand(a["id"])["stare"], "trimis")                      # revendicat, nelansat: trimis acum
        rb = self.rand(b["id"]); self.assertEqual((rb["stare"], rb["retrimis"]), ("trimis", 1))   # incert -> absent dovedit -> o retrimitere
        self.assertTrue([x for x in self.apeluri("send") if x["text"].startswith(rb["cod"] + " ")][0]["text"].endswith("\n(retrimis)"))
        self.assertEqual(self.rand(c["id"])["stare"], "trimis")                      # verificarea reluata: gasit
        db = sqlite3.connect(os.path.join(self.cfg.dosar, "coada.sqlite"))
        ev = [x[0] for x in db.execute("SELECT eveniment FROM jurnal WHERE mesaj_id = ?", (b["id"],))]; db.close()
        self.assertIn("lansat_fara_rezultat", ev)                                    # lansat fara rezultat = incert (nu de_trimis)

    def test_un_singur_executor_si_oprit(self):
        import msvcrt
        os.makedirs(self.cfg.dosar, exist_ok=True)
        f = open(os.path.join(self.cfg.dosar, "executor.lock"), "a+b"); f.seek(0); msvcrt.locking(f.fileno(), msvcrt.LK_NBLCK, 1)
        try: self.assertEqual(self.ruleaza("2026-12-21 08:06")["rezultat"], "OCUPAT")
        finally: f.seek(0); msvcrt.locking(f.fileno(), msvcrt.LK_UNLCK, 1); f.close()
        open(os.path.join(self.cfg.dosar, "OPRIT"), "w").close()
        self.adauga()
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

    def test_lacat_viu_proaspat_nu_e_problema(self):
        lac = os.path.join(self.d, "wa_tab_asistent.lock")
        octeti = json.dumps({"pid": os.getpid(), "la": W.iso(T("2026-12-21 08:00")), "unealta": "wa_send",
                             "proc_creat": W.creare_proces(os.getpid())}).encode()
        scrie_b(lac, octeti)
        self.config(lacat_tab=lac, lacat_max_minute=20)
        self.ruleaza("2026-12-21 08:10"); self.assertEqual(self.mailuri(), [])
        self.ruleaza("2026-12-21 08:30"); self.assertEqual(self.mailuri(), ["2026-12-21_lacat_tab.json"])   # tinut prea mult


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

    def test_sonda_clasifica(self):
        self.assertEqual(S.clasifica(1, {"bara": True, "qr": False, "aplicatie": True}), ("SONDA_OK", 0))
        self.assertEqual(S.clasifica(1, {"bara": True, "qr": True}), ("SONDA_QR", 1))
        self.assertEqual(S.clasifica(1, {"bara": False, "qr": False}), ("SONDA_NEINCARCAT", 1))
        self.assertEqual(S.clasifica(0, None), ("SONDA_FARA_TAB", 1))
        self.assertEqual(S.clasifica(2, {"bara": True}), ("SONDA_TABURI_MULTIPLE", 1))
        self.assertEqual(S.clasifica(1, None), ("SONDA_EROARE", 1))
        self.assertEqual(W.clasifica_sonda("SONDA_OK", 0), "ok"); self.assertEqual(W.clasifica_sonda("SONDA_OK", 1), "problema")
        self.assertEqual(W.clasifica_sonda("PAUZA_MANUAL (x)", 4), "tab"); self.assertEqual(W.clasifica_sonda("", None), "problema")

    def test_token_cod_fara_texte(self):
        self.assertEqual(W.token_cod("ABORT_WRONG_CHAT (antet: Nume Persoana)"), "ABORT_WRONG_CHAT")
        self.assertEqual(W.token_cod(""), "GOL"); self.assertEqual(W.token_cod("Traceback (most recent)"), "NECUNOSCUT")


if __name__ == "__main__":
    unittest.main()
