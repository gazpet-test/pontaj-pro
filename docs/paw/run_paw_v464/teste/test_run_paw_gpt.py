# Teste pentru lansatorul run_paw v4.6.9 (canalul gpt, cop retras), fara admin si fara browser. Rulare:
#   python -I docs\paw\run_paw_v464\teste\test_run_paw_gpt.py
# Ca la testele v4.6 (docs/paw/run_paw_v46/teste/test_run_paw.py): run_paw.ps1 e copiat intr-un director temporar, cu $DATA rescris
# spre un paw-data TEMPORAR si $PAW_ROOT spre un bin temporar (install.lock fals, ACL-urile cdx neverificate); langa el stau un
# gpt_pw.py si un gemini_pw.py FALSE (stub-uri). netstat e inlocuit cu un raspuns "doar loopback". paw-data-ul real, Edge,
# ChatGPT si Gemini nu sunt atinse. ASCII only.
import os, re, sys, json, time, shutil, hashlib, subprocess, tempfile, unittest

AICI = os.path.dirname(os.path.abspath(__file__))
SURSA = os.path.join(AICI, "..", "run_paw.ps1")
DATA_REAL = r'$DATA = "C:\Users\Public\paw-data"'
NETSTAT_REAL = '(& netstat.exe -ano | Select-String ":9333 " | Select-String "LISTENING")'
U_NOU = "https://chatgpt.com/c/11111111-2222-4333-8444-555555555555"
U_VECHI = "https://chatgpt.com/c/aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee"

# gpt_pw.py FALS: comportamentul il alege brief-ul; argv-ul primit se scrie in paw-data (cwd) pentru verificari
STUB_GPT = r'''import sys, os, json
open("gpt_argv.json", "w").write(json.dumps(sys.argv[1:]))
open("gpt_pornit_%d" % os.getpid(), "w").close()
if len(sys.argv) != 5 or sys.argv[1] != "trimite":
    print("GPT_EROARE comanda_necunoscuta stub"); sys.exit(3)
t = open(sys.argv[2], encoding="utf-8-sig").read()
tinta = sys.argv[4]
url = tinta if tinta.startswith("https://chatgpt.com/c/") else "@U_NOU@"
if "STUB_INCERT" in t:
    print("TRIMIS (9 car.); astept confirmarea si raspunsul...")
    print("GPT_TAB_PASTRAT " + url)
    print("GPT_EROARE trimitere_incerta nicio tura noua dupa 30s - stare necunoscuta, nu retrimit"); sys.exit(3)
if "STUB_FARA_URL" in t:
    print("=== RASPUNS (12 car., 1s) ==="); print("raspuns fara"); sys.exit(0)
if "STUB_URL_IN_RASPUNS" in t:
    print("=== RASPUNS ==="); print("GPT_CHAT_URL " + url); print("text dupa linia falsa"); sys.exit(0)
if "STUB_ALT_URL" in t:
    print("=== RASPUNS ==="); print("ok"); print("GPT_CHAT_URL @U_NOU@"); sys.exit(0)
if "STUB_EXIT0_EROARE" in t:
    print("GPT_EROARE model_gresit afisat: x"); sys.exit(0)
print("GPT_MODEL: 6.3 Astra Extra High"); print("=== RASPUNS (15 car., 1s) ==="); print("raspuns simulat")
print("GPT_CHAT_URL " + url); sys.exit(0)
'''.replace("@U_NOU@", U_NOU)

STUB_GEM = r'''import sys
print("GEM_MODEL: Automat (stub)"); print("raspuns gem simulat"); sys.exit(0)
'''

def sha(p):
    with open(p, "rb") as f:
        return hashlib.sha256(f.read()).hexdigest().upper()


class Lansator(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.tmp = os.path.realpath(tempfile.mkdtemp(prefix="paw_v469_test_"))
        cls.bin = os.path.join(cls.tmp, "bin")
        cls.data = os.path.join(cls.tmp, "paw-data")
        cls.env_before = {k: os.environ.get(k) for k in ("TEMP", "TMP", "LOCALAPPDATA")}
        os.environ.update(TEMP=cls.tmp, TMP=cls.tmp, LOCALAPPDATA=cls.tmp)
        for d in (cls.bin, os.path.join(cls.data, "brief"), os.path.join(cls.data, "out"), os.path.join(cls.data, "state")):
            os.makedirs(d)
        with open(SURSA, encoding="ascii") as f:
            src = f.read()
        for a, b in ((DATA_REAL, '$DATA = "' + cls.data + '"'),
                     ('$PAW_ROOT = "C:\\ProgramData\\Gazpet\\Paw"', '$PAW_ROOT = "' + cls.bin + '"'),
                     ('$ErrorActionPreference = "Stop"', '$ErrorActionPreference = "Stop"\n. \'' + os.path.join(AICI, "process_fixture.ps1") + "'")):
            assert src.count(a) == 1, "linia de rescris lipseste: " + a
            src = src.replace(a, b)
        assert src.count(NETSTAT_REAL) == 2, "netstat: asteptat 2 aparitii (gem, gpt)"
        cls.src = src
        cls.ps1 = cls.scrie(cls.bin, "run_paw.ps1", src.replace(NETSTAT_REAL, '@("TCP 127.0.0.1:9333 0.0.0.0:0 LISTENING 123")'))
        cls.ps1_lan = cls.scrie(cls.bin, "run_paw_lan.ps1", src.replace(NETSTAT_REAL, '@("TCP 0.0.0.0:9333 0.0.0.0:0 LISTENING 123")'))
        cod = [l for l in src.splitlines() if not l.lstrip().startswith("#")]
        assert not any("paw-data\"" in l and cls.data not in l for l in cod), "a ramas o cale spre paw-data-ul real"
        for n in ("cdx.ps1", "cdx_security.ps1"):
            shutil.copyfile(os.path.join(AICI, "..", n), os.path.join(cls.bin, n))
        with open(os.path.join(cls.bin, "cdx.ps1"), "a", encoding="ascii") as f:
            f.write("\nfunction AssertCdxAdminAcl([string]$path) {}\n")
        cls.scrie(cls.bin, "install.lock", "fixture")
        cls.stub = cls.scrie(cls.bin, "gpt_pw.py", STUB_GPT)
        cls.stub_gem = cls.scrie(cls.bin, "gemini_pw.py", STUB_GEM)
        cls.scrie(cls.data, "gem_canal_validat", "CANAL_VALIDAT %s 2026-12-23T12:00:00 test\n" % sha(cls.stub_gem))
        cls.marcaj = os.path.join(cls.data, "gpt_canal_validat")
        cls.marcaj_ok = "CANAL_VALIDAT %s 2026-12-23T12:00:00 test\n" % sha(cls.stub)
        cls.n = 0

    @classmethod
    def tearDownClass(cls):
        for k, v in cls.env_before.items():
            if v is None:
                os.environ.pop(k, None)
            else:
                os.environ[k] = v
        shutil.rmtree(cls.tmp, ignore_errors=True)

    @staticmethod
    def scrie(d, nume, text):
        p = os.path.join(d, nume)
        with open(p, "w", encoding="utf-8", newline="") as f:
            f.write(text)
        return p

    def setUp(self):
        self.scrie(self.data, "gpt_canal_validat", self.marcaj_ok)
        for n in os.listdir(self.data):
            if n.startswith("gpt_pornit_") or n == "gpt_argv.json":
                os.remove(os.path.join(self.data, n))
        reg = os.path.join(self.data, "state", "gpt_lucrari.json")
        if os.path.exists(reg):
            os.remove(reg)

    def brief(self, text):
        Lansator.n += 1
        return self.scrie(os.path.join(self.data, "brief"), "b%02d.md" % Lansator.n, text)

    def out(self):
        Lansator.n += 1
        return os.path.join(self.data, "out", "caz%02d.log" % Lansator.n)

    def run_paw(self, cine, brief, out, model=None, ps1=None):
        argv = ["powershell.exe", "-NoProfile", "-ExecutionPolicy", "Bypass", "-File", ps1 or self.ps1, "-Cine", cine, "-Brief", brief, "-Out", out]
        if model is not None:
            argv += ["-Model", model]
        r = subprocess.run(argv, capture_output=True, timeout=180)
        so = r.stdout.decode("utf-8", "replace") + r.stderr.decode("utf-8", "replace")
        log = open(out, encoding="utf-8-sig").read() if os.path.exists(out) else ""
        # marcajul final: din fisierul de iesire (ultima linie) daca exista, altfel de pe consola (refuzurile dinaintea iesirii)
        linii = [l for l in log.splitlines() if l.strip()]
        if not linii or not linii[-1].startswith("PAW_"):
            linii = [l for l in r.stdout.decode("utf-8", "replace").splitlines() if l.startswith("PAW_")]
        return r.returncode, (linii[-1] if linii else ""), log, so

    def eroare(self, cine, brief, model=None, contine="", ps1=None):
        rc, ultima, log, so = self.run_paw(cine, brief, self.out(), model, ps1)
        self.assertEqual(rc, 2, so + log)
        self.assertTrue(ultima.startswith("PAW_EROARE "), log)
        self.assertIn(contine, ultima)
        self.assertNotIn("PAW_GATA", log)
        return ultima, log

    def stub_pornit(self):
        return any(n.startswith("gpt_pornit_") for n in os.listdir(self.data))

    def registru(self):
        p = os.path.join(self.data, "state", "gpt_lucrari.json")
        return json.load(open(p, encoding="utf-8")) if os.path.exists(p) else None

    def pune_registru(self, rows):
        with open(os.path.join(self.data, "state", "gpt_lucrari.json"), "w", encoding="utf-8", newline="") as f:
            f.write(json.dumps(rows, separators=(",", ":")))

    # --- cop retras ---
    def test_cop_retras(self):
        for model in ("6ae06a05", "6abc000f", "", None):
            ultima, log = self.eroare("cop", self.brief("STUB_OK"), model, contine="canal retras 23.12.2026, foloseste gpt")
            self.assertFalse(self.stub_pornit())

    def test_cop_retras_inaintea_barierei_de_instalare(self):
        # r2 (Jakarinos r1): fara install.lock (bariera indisponibila) cop primeste tot mesajul de retragere, nu install_barrier;
        # celelalte canale raman oprite de bariera
        lock = os.path.join(self.bin, "install.lock")
        os.rename(lock, lock + ".x")
        try:
            self.eroare("cop", self.brief("STUB_OK"), "6ae06a05", contine="validare: canal retras 23.12.2026, foloseste gpt")
            self.eroare("gpt", self.brief("STUB_OK"), None, contine="install_barrier")
            self.assertFalse(self.stub_pornit())
        finally:
            os.rename(lock + ".x", lock)

    def test_cine_necunoscut_listeaza_gpt(self):
        self.eroare("COP", self.brief("x"), contine="cine necunoscut 'COP' (permis: jak, ollie, gem, gpt, cdx)")
        self.eroare("GPT", self.brief("x"), contine="cine necunoscut")

    # --- validari gpt (nimic nu porneste) ---
    def test_gpt_modele_nepermise(self):
        for m in ("ASTRA", "argon", "gpt-6.3", "astra:", "astra:ab", "astra:AB-x", "astra:x y", "astra:-abc", "astra:" + "a" * 41, " astra"):
            self.eroare("gpt", self.brief("STUB_OK"), m, contine="pentru gpt")
            self.assertFalse(self.stub_pornit(), m)

    def test_gpt_brief_si_iesire(self):
        afara = self.scrie(self.tmp, "afara.md", "x")
        self.eroare("gpt", afara, contine="in afara radacinilor")
        self.eroare("gpt", self.scrie(os.path.join(self.data, "brief"), "b.txt", "x"), contine="brief-ul trebuie sa fie .md")
        rc, ultima, log, so = self.run_paw("gpt", self.brief("STUB_OK"), os.path.join(self.tmp, "iesire.log"))
        self.assertEqual(rc, 2, so)
        self.assertIn("in afara radacinilor", so)
        self.assertFalse(self.stub_pornit())

    def test_gpt_fara_marcaj_sau_alt_hash(self):
        os.remove(self.marcaj)
        self.eroare("gpt", self.brief("STUB_OK"), contine="canal gpt nevalidat")
        for continut in ("CANAL_VALIDAT " + "0" * 64 + " x\n", "", "CANAL_VALIDAT\n", "CANAL_VALIDAT " + sha(self.stub)[:40] + "\n",
                         "CANAL_VALIDAT " + sha(self.stub) + "X\n"):
            self.scrie(self.data, "gpt_canal_validat", continut)
            self.eroare("gpt", self.brief("STUB_OK"), contine="canal gpt")
        self.assertFalse(self.stub_pornit())

    def test_gpt_cdp_in_retea_refuzat(self):
        self.eroare("gpt", self.brief("STUB_OK"), contine="CDP 9333 nu e doar pe loopback", ps1=self.ps1_lan)
        self.assertFalse(self.stub_pornit())

    def test_gpt_lock_ocupat(self):
        lock = os.path.join(self.data, "lock_gpt")
        semnal = os.path.join(self.tmp, "lock_tinut")
        if os.path.exists(semnal):
            os.remove(semnal)
        # un proces tine lock_gpt deschis exclusiv (ca o alta rulare); lansatorul refuza fara sa porneasca gpt_pw.py
        cod = ("import sys, time, ctypes\nk = ctypes.windll.kernel32\nk.CreateFileW.restype = ctypes.c_void_p\n"
               "h = k.CreateFileW(sys.argv[1], 0xC0000000, 0, None, 4, 0x80, None)\nopen(sys.argv[2], 'w').close()\ntime.sleep(30)\n")
        p = subprocess.Popen([sys.executable, "-c", cod, lock, semnal])
        try:
            for _ in range(100):
                if os.path.exists(semnal):
                    break
                time.sleep(0.1)
            self.eroare("gpt", self.brief("STUB_OK"), contine="ocupat de alta rulare")
            self.assertFalse(self.stub_pornit())
        finally:
            p.kill()
            p.wait()

    # --- rulari cu stub ---
    def test_gpt_chat_nou_gata(self):
        rc, ultima, log, so = self.run_paw("gpt", self.brief("STUB_OK"), self.out())
        self.assertEqual(rc, 0, so + log)
        self.assertTrue(ultima.startswith("PAW_GATA "), log)
        self.assertIn("raspuns simulat", log)
        argv = json.load(open(os.path.join(self.data, "gpt_argv.json")))
        self.assertEqual(argv[0], "trimite")
        self.assertEqual(argv[2], "2340")                     # timeout gpt 2400 - 60
        self.assertEqual(argv[3], "https://chatgpt.com/")      # chat nou
        self.assertIsNone(self.registru())                      # fara eticheta, fara registru

    def test_gpt_astra_explicit(self):
        rc, ultima, log, so = self.run_paw("gpt", self.brief("STUB_OK"), self.out(), "astra")
        self.assertEqual(rc, 0, so + log)

    def test_gpt_exit0_fara_url_final(self):
        for b in ("STUB_FARA_URL", "STUB_URL_IN_RASPUNS"):
            ultima, log = self.eroare("gpt", self.brief(b), contine="gpt_url_raspuns_invalid")
            self.assertIn("GPT_CHAT_URL" if b == "STUB_URL_IN_RASPUNS" else "raspuns fara", log)   # raspunsul ramane vizibil

    def test_gpt_exit0_cu_linie_eroare_fara_url(self):
        self.eroare("gpt", self.brief("STUB_EXIT0_EROARE"), contine="gpt_url_raspuns_invalid")

    def test_gpt_trimitere_incerta(self):
        ultima, log = self.eroare("gpt", self.brief("STUB_INCERT"))
        self.assertRegex(ultima, r"^PAW_EROARE \S+ trimitere_incerta$")
        self.assertIn("GPT_TAB_PASTRAT", log)

    def test_gpt_lucrare_noua_apoi_continuata(self):
        rc, ultima, log, so = self.run_paw("gpt", self.brief("STUB_OK"), self.out(), "astra:lucrare-test")
        self.assertEqual(rc, 0, so + log)
        self.assertEqual(self.registru(), {"lucrare-test": {"url": U_NOU, "schimburi": 1}})
        self.assertEqual(json.load(open(os.path.join(self.data, "gpt_argv.json")))[3], "https://chatgpt.com/")
        rc, ultima, log, so = self.run_paw("gpt", self.brief("STUB_OK"), self.out(), "astra:lucrare-test")
        self.assertEqual(rc, 0, so + log)
        self.assertEqual(json.load(open(os.path.join(self.data, "gpt_argv.json")))[3], U_NOU)     # continuarea
        self.assertEqual(self.registru(), {"lucrare-test": {"url": U_NOU, "schimburi": 2}})

    def test_gpt_continuare_cu_alt_url_refuzata_si_scoasa(self):
        self.pune_registru({"lucrare-x": {"url": U_VECHI, "schimburi": 3}, "alta": {"url": U_NOU, "schimburi": 1}})
        self.eroare("gpt", self.brief("STUB_ALT_URL"), "astra:lucrare-x", contine="gpt_url_raspuns_invalid")
        self.assertEqual(json.load(open(os.path.join(self.data, "gpt_argv.json")))[3], U_VECHI)
        self.assertEqual(self.registru(), {"alta": {"url": U_NOU, "schimburi": 1}})   # scoasa inainte de trimitere, nerescrisa

    def test_gpt_incert_scoate_lucrarea(self):
        self.pune_registru({"lucrare-x": {"url": U_VECHI, "schimburi": 3}})
        self.eroare("gpt", self.brief("STUB_INCERT"), "astra:lucrare-x", contine="trimitere_incerta")
        self.assertEqual(self.registru(), {})

    def test_gpt_registru_url_invalid_sau_plin(self):
        for rows, motiv in (({"lucrare-x": {"url": "https://evil.example/c/1", "schimburi": 1}}, "GPT_REGISTRU_REFUZAT"),
                            ({"lucrare-x": {"url": "https://gemini.google.com/app/abc", "schimburi": 1}}, "GPT_REGISTRU_REFUZAT"),
                            ({"lucrare-x": {"url": U_VECHI, "schimburi": 30}}, "")):
            self.pune_registru(rows)
            rc, ultima, log, so = self.run_paw("gpt", self.brief("STUB_OK"), self.out(), "astra:lucrare-x")
            self.assertEqual(rc, 0, so + log)
            self.assertIn(motiv, log)
            self.assertEqual(json.load(open(os.path.join(self.data, "gpt_argv.json")))[3], "https://chatgpt.com/")   # chat nou
            self.assertEqual(self.registru(), {"lucrare-x": {"url": U_NOU, "schimburi": 1}})

    def test_gpt_registru_stricat_refuzat(self):
        with open(os.path.join(self.data, "state", "gpt_lucrari.json"), "w") as f:
            f.write("{'lucrare-x':{'url':'x','schimburi':1}}")
        self.eroare("gpt", self.brief("STUB_OK"), "astra:lucrare-x", contine="gem_registru_invalid")
        self.assertFalse(self.stub_pornit())

    def test_gpt_inchide(self):
        self.pune_registru({"lucrare-x": {"url": U_VECHI, "schimburi": 3}, "alta": {"url": U_NOU, "schimburi": 1}})
        rc, ultima, log, so = self.run_paw("gpt-inchide", "lucrare-x", self.out())
        self.assertEqual(rc, 0, so + log)
        self.assertIn("GPT_LUCRARE_INCHISA", log)
        self.assertEqual(self.registru(), {"alta": {"url": U_NOU, "schimburi": 1}})
        for eticheta, model, motiv in (("LUCRARE", None, "gpt_eticheta_invalida"), ("ab", None, "gpt_eticheta_invalida"),
                                       ("lucrare-x", "astra", "gpt_argumente_invalide")):
            self.eroare("gpt-inchide", eticheta, model, contine=motiv)
        self.assertFalse(self.stub_pornit())

    def test_gem_neschimbat(self):
        # gem ramane pe registrul lui; o lucrare gem si una gpt cu aceeasi eticheta nu se amesteca
        rc, ultima, log, so = self.run_paw("gem", self.brief("STUB_OK"), self.out(), "argon")
        self.assertEqual(rc, 0, so + log)
        self.assertIn("raspuns gem simulat", log)
        self.eroare("gem", self.brief("STUB_OK"), "astra", contine="pentru gem")
        self.eroare("gpt", self.brief("STUB_OK"), "argon:lucrare-x", contine="pentru gpt")


if __name__ == "__main__":
    unittest.main(verbosity=2)
