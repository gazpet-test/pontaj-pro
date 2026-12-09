# Teste pentru lansatorul colectorului WhatsApp (scripts/server/wa_colector_lansator.py), fara WhatsApp si fara BD:
#   * logica pura: fereastra 07:00–22:00 ora Romaniei (si paritatea cu wa_jurnal.e_noapte pe doi ani, cu trecerile la ora de vara / iarna), lucrul manual
#     (.wa_manual), lacatul tab-ului, filtrul jurnalului (doar numaratori), mediul colectorului (fara parola, fara mostenire), rotirea jurnalului;
#   * integrarea REALA pe Windows: lansatorul copiat intr-un dosar temporar, cu o clona git (`cod`) al carei origin/main contine un colector FALS (scrie un
#     marcaj cu argumentele si cheile mediului; modul lui = control.json langa dosarul lacatului), rulat ca proces separat (Job Object, perimetru ACL, cod
#     verificat byte cu byte): OPRIT, fereastra, .wa_manual, lacatul propriu (suprapunerea), lacatul tab-ului, uneltele WhatsApp in lucru, deriva codului,
#     ACL largit, limita de timp (colectorul SI copilul lui oprite, lacatul tab-ului eliberat doar daca e al copilului), lacatul strain pastrat.
#   python -X utf8 -m unittest scripts/server/test_wa_colector_lansator.py
#   WA_LANSATOR_SURSA = alt fisier de lansator (doar runner-ul de mutanti: scripts/server/mutanti_wa_colector_lansator.py)
import datetime, json, os, shutil, subprocess, sys, tempfile, time, unittest

AICI = os.path.dirname(os.path.abspath(__file__))
SURSA = os.environ.get("WA_LANSATOR_SURSA") or os.path.join(AICI, "wa_colector_lansator.py")
sys.path.insert(0, os.path.join(AICI, "..", "wa"))
import wa_jurnal as J
import importlib.util
_spec = importlib.util.spec_from_file_location("lansator_testat", SURSA)
L = importlib.util.module_from_spec(_spec); _spec.loader.exec_module(L)

UTC = datetime.timezone.utc
PY = sys.executable
GIT = r"C:\Program Files\Git\cmd\git.exe"


def utc(*a):
    return datetime.datetime(*a, tzinfo=UTC)


class Fereastra(unittest.TestCase):
    def test_marginile_iarna_si_vara(self):
        for moment, asteptat in ((utc(2026, 12, 9, 4, 59, 59), False), (utc(2026, 12, 9, 5, 0), True),         # iarna: +2
                                 (utc(2026, 12, 9, 19, 59, 59), True), (utc(2026, 12, 9, 20, 0), False),
                                 (utc(2026, 7, 1, 3, 59, 59), False), (utc(2026, 7, 1, 4, 0), True),            # vara: +3
                                 (utc(2026, 7, 1, 18, 59, 59), True), (utc(2026, 7, 1, 19, 0), False),
                                 (utc(2026, 3, 29, 3, 59), False), (utc(2026, 3, 29, 4, 0), True),              # ziua trecerii la ora de vara
                                 (utc(2026, 10, 25, 4, 59), False), (utc(2026, 10, 25, 5, 0), True),            # ziua trecerii la ora de iarna
                                 (utc(2026, 12, 31, 22, 30), False)):
            self.assertEqual(L.in_fereastra(moment), asteptat, moment.isoformat())
        self.assertTrue(L.in_fereastra(datetime.datetime(2026, 12, 9, 9, 0, tzinfo=datetime.timezone(datetime.timedelta(hours=2)))))
        with self.assertRaises(ValueError): L.in_fereastra(datetime.datetime(2026, 12, 9, 9, 0))

    def test_paritate_cu_wa_jurnal_doi_ani(self):
        # dublura inevitabila (lansatorul nu importa cod neverificat): aceeasi regula ca wa_jurnal.e_noapte, la fiecare 7 minute pe doi ani
        t, sfarsit, n = utc(2026, 1, 1), utc(2028, 1, 1), 0
        while t < sfarsit:
            self.assertEqual(L.in_fereastra(t), not J.e_noapte(t), t.isoformat()); t += datetime.timedelta(minutes=7); n += 1
        self.assertGreater(n, 150000)
        for an in (2026, 2027, 2030):
            for luna in (3, 10):
                d = L._ultima_duminica(an, luna); u = J._ultima_duminica(an, luna)
                self.assertEqual(d, u.date() if isinstance(u, datetime.datetime) else u)


class LucruManualSiLacat(unittest.TestCase):
    def st(self, mtime):
        return lambda cale: type("S", (), {"st_mtime": mtime})()

    def test_wa_manual(self):
        acum = 1_000_000.0
        self.assertEqual(L.manual_activ("x", acum, stat=lambda c: (_ for _ in ()).throw(FileNotFoundError())), (False, None))
        self.assertTrue(L.manual_activ("x", acum, stat=self.st(acum - 60))[0])
        self.assertTrue(L.manual_activ("x", acum, stat=self.st(acum - 899))[0])
        self.assertFalse(L.manual_activ("x", acum, stat=self.st(acum - 900))[0])
        self.assertTrue(L.manual_activ("x", acum, stat=self.st(acum + 120))[0])                                   # ora in viitor = activ
        self.assertTrue(L.manual_activ("x", acum, stat=lambda c: (_ for _ in ()).throw(PermissionError()))[0])     # ilizibil = activ
        d = tempfile.mkdtemp(prefix="wa_lans_"); f = os.path.join(d, ".wa_manual")
        self.assertFalse(L.manual_activ(f, time.time())[0])
        open(f, "w").close(); self.assertTrue(L.manual_activ(f, time.time())[0])
        os.utime(f, (time.time() - 1000, time.time() - 1000)); self.assertFalse(L.manual_activ(f, time.time())[0])
        shutil.rmtree(d)

    def test_lacat_tab(self):
        d = tempfile.mkdtemp(prefix="wa_lans_")
        self.assertEqual(L.lacat_tab_ocupat(d), (False, None))
        open(os.path.join(d, "wa_tab_owner.lock"), "w").close()
        self.assertFalse(L.lacat_tab_ocupat(d)[0])                                                               # lacatul altui cont
        open(os.path.join(d, "wa_tab_asistent.lock"), "w").close()
        self.assertTrue(L.lacat_tab_ocupat(d)[0])
        self.assertTrue(L.lacat_tab_ocupat(d, exista=lambda c: (_ for _ in ()).throw(PermissionError()))[0])
        shutil.rmtree(d)

    def test_lacatul_copilului(self):
        self.assertTrue(L.lacat_al_copilului(json.dumps({"pid": 42, "la": "x", "unealta": "wa_colector"}), 42))
        for c in (json.dumps({"pid": 43, "unealta": "wa_colector"}), json.dumps({"pid": 42, "unealta": "wa_send"}), json.dumps({"pid": True, "unealta": "wa_colector"}),
                  "", "nu e json", json.dumps([42]), json.dumps({"pid": "42", "unealta": "wa_colector"})):
            self.assertFalse(L.lacat_al_copilului(c, 42 if "True" not in c else 1), c)


LINIE_REALA = {"cont": "asistent", "contact_id": 3, "ok": False, "complet": False, "eroare": "IDENTITATE: numarul conversatiei nu e verificat; nimic citit",
               "progres": "NESALVAT: EroareBaza: textul erorii cu Nume Prenume", "citite": 12, "gol": True, "apasari": {"incercate": 1, "x y": 2, "apasate": True},
               "nota": "text liber al unui mesaj", "eroare_recitire": "RECITIRE: RuntimeError: ABORT_FUS_BROWSER", "inchidere_detalii": "RuntimeError: ceva"}


class Filtru(unittest.TestCase):
    def test_doar_numere_booleene_si_coduri(self):
        f = L.filtreaza_linie(json.dumps(LINIE_REALA))
        self.assertEqual(f, {"cont": "asistent", "contact_id": 3, "ok": False, "complet": False, "eroare": "IDENTITATE", "progres": "NESALVAT", "citite": 12,
                             "gol": True, "apasari": {"incercate": 1}, "eroare_recitire": "RECITIRE"})
        self.assertNotIn("Nume", json.dumps(f)); self.assertNotIn("text liber", json.dumps(f))
        r = L.filtreaza_linie(json.dumps({"trecere": "2026-12-09T12:24:13.158508Z", "lista_ok": True, "conversatii": 15, "cod": 1}))
        self.assertEqual(r, {"trecere": "2026-12-09T12:24:13.158508Z", "lista_ok": True, "conversatii": 15, "cod": 1})
        self.assertEqual(L.filtreaza_linie(json.dumps({"ok": False, "cod": "BD", "mesaj": "parola gresita pentru utilizatorul x"})), {"ok": False, "cod": "BD"})
        self.assertEqual(L.filtreaza_linie(json.dumps({"trecere": "azi la 10 cu Ion"})), {})
        self.assertEqual(L.filtreaza_linie(json.dumps({"cont": "Ion Popescu", "eroare": "fara cod la inceput", "lista_alba": "EROARE conexiune Ion"})), {})
        for x in ("nu e json", "", "[1, 2]", "null", "{\"a\": 1"):
            self.assertIsNone(L.filtreaza_linie(x), x)

    def test_mediu_de_la_zero(self):
        sursa = {"SystemRoot": r"C:\Windows", "APPDATA": r"C:\U\AppData\Roaming", "USERPROFILE": r"C:\U", "TEMP": r"C:\T", "PATH": r"C:\rau;C:\Windows",
                 "PYTHONPATH": r"C:\rau", "PYTHONSTARTUP": "x", "NODE_OPTIONS": "--require rau", "PGPASSWORD": "secret", "PGHOST": "rau", "WA_CDP_OWNER": "9333",
                 "WA_DB_DSN": "postgresql://rau:parola@h/p", "WA_PSQL": r"C:\rau\psql.exe", "WA_LACAT_TAB_DIR": r"C:\rau"}
        m = L.mediu_colector(sursa)
        self.assertFalse([k for k in m if k.upper().startswith(("PYTHON", "NODE", "PG")) or k == "WA_CDP_OWNER"])
        self.assertEqual((m["WA_CDP_ASISTENT"], m["WA_PSQL"], m["WA_LACAT_TAB_DIR"]), ("9334", L.PSQL, L.LACAT_TAB_DIR))
        self.assertEqual(m["APPDATA"], sursa["APPDATA"])                                                         # pgpass-ul implicit al libpq
        self.assertEqual(m["PATH"], r"C:\Windows\System32;C:\Windows")
        self.assertEqual(J.valideaza_dsn(m["WA_DB_DSN"]), L.DSN)                                                 # forma URI fara parola (regula wa_jurnal)
        self.assertNotIn(":", m["WA_DB_DSN"].split("//", 1)[1].split("@", 1)[0])
        self.assertEqual(set(m) - {"WA_DB_DSN", "WA_PSQL", "WA_CDP_ASISTENT", "WA_LACAT_TAB_DIR", "PATH"}, {"SystemRoot", "APPDATA", "USERPROFILE", "TEMP"})

    def test_comanda_si_jurnalul(self):
        c = L.comanda_colector(r"C:\R\cod")
        self.assertEqual(c, [L.PYTHON, "-I", "-B", "-X", "utf8", os.path.join(r"C:\R\cod", "scripts", "wa", "wa_colector.py"), "--o-data", "--n", "40", "--doar-cont", "asistent"])
        self.assertEqual(os.path.basename(L.fisier_jurnal("d", datetime.datetime(2026, 12, 9, 7, 0))), "wa_colector_202612.log")
        nume = ["wa_colector_202609.log", "wa_colector_202612.log", "wa_colector_202610.log", "wa_colector_202611.log", "altceva.log", "wa_colector_2026.log"]
        self.assertEqual(L.jurnale_de_sters(nume), ["wa_colector_202609.log"])
        self.assertEqual(L.jurnale_de_sters(nume[:3]), [])
        self.assertLess(L.LIMITA_S, 30 * 60)                                                                     # sub intervalul task-ului


# ----------------------------------------------------------------------------------------------------------------------- integrarea (Windows)
COLECTOR_FALS = r'''# colector FALS pentru testele lansatorului: modul din control.json (langa dosarul lacatului), marcaj cu argumentele si mediul
import json, os, subprocess, sys, time
lac = os.environ["WA_LACAT_TAB_DIR"]; baza = os.path.dirname(lac)
mod = json.load(open(os.path.join(baza, "control.json"), encoding="utf-8"))["mod"]
marcaj = {"argv": sys.argv[1:], "chei": sorted(os.environ), "dsn": os.environ.get("WA_DB_DSN"), "cdp": os.environ.get("WA_CDP_ASISTENT"), "pid": os.getpid(),
          "flags": [sys.flags.isolated, sys.flags.dont_write_bytecode, sys.flags.utf8_mode]}
def ia_lacat(pid, unealta="wa_colector"):
    os.makedirs(lac, exist_ok=True)
    fd = os.open(os.path.join(lac, "wa_tab_asistent.lock"), os.O_WRONLY | os.O_CREAT | os.O_EXCL)
    with os.fdopen(fd, "w", encoding="utf-8") as f: f.write(json.dumps({"pid": pid, "la": "2026-12-09T10:00:00Z", "unealta": unealta}))
if mod == "lent":
    ia_lacat(os.getpid())
    copil = subprocess.Popen([sys.executable, "-c", "import time; time.sleep(90)"])
    marcaj["copil"] = copil.pid
if mod == "cade_cu_lacat": ia_lacat(os.getpid())
if mod == "lacat_strain": ia_lacat(999999)
json.dump(marcaj, open(os.path.join(baza, "marcaj.json"), "w", encoding="utf-8"))
if mod == "lent":
    print(json.dumps({"cont": "asistent", "contact_id": 1, "ok": True}), flush=True)
    time.sleep(90)
print(json.dumps({"cont": "asistent", "contact_id": 3, "ok": False, "eroare": "IDENTITATE: Nume Secret", "nota": "text SECRET al mesajului", "citite": 7}))
print("o linie care nu e JSON, cu SECRET")
print(json.dumps({"trecere": "2026-12-09T10:00:00Z", "lista_ok": True, "conversatii": 1, "ok": 0, "cod": 1}))
sys.stderr.write("Traceback: eroare cu SECRET\n")
sys.exit(1 if mod == "cade_cu_lacat" else 4)
'''


def git(cod, *a):
    r = subprocess.run([GIT, "-c", "core.autocrlf=false", "-c", "user.name=t", "-c", "user.email=t@t", "-C", cod] + list(a), capture_output=True, text=True)
    assert r.returncode == 0, r.stderr
    return r.stdout


def sid_curent():
    if os.name != "nt": return None
    r = subprocess.run(["whoami", "/user", "/fo", "csv", "/nh"], capture_output=True, text=True)
    return r.stdout.strip().split(",")[-1].strip('"') if r.returncode == 0 else None


SID = sid_curent()


def viu(pid):
    r = subprocess.run(["tasklist", "/FI", f"PID eq {pid}", "/NH", "/FO", "CSV"], capture_output=True, text=True)
    return f'"{pid}"' in r.stdout


@unittest.skipUnless(os.name == "nt" and os.path.isfile(GIT) and os.path.isfile(L.PSQL) and os.path.isfile(L.PYTHON), "integrarea cere serverul Windows (git, psql, Python 3.13)")
class Integrare(unittest.TestCase):
    def setUp(self):
        # os.mkdir (ACL mostenit din %TEMP%), nu tempfile.mkdtemp: in Python 3.13 acela pune pe dosar ACE-ul OWNER RIGHTS, pe care perimetrul il refuza
        self.baza = os.path.join(tempfile.gettempdir(), "wa_lans_" + os.urandom(6).hex()); os.mkdir(self.baza)
        # ACL ca in productie (README): fara mostenire, doar SYSTEM, Administrators si contul curent (%TEMP% poate avea ACE-uri mostenite pentru alte SID-uri)
        r = subprocess.run(["icacls", self.baza, "/inheritance:r", "/grant:r", "*S-1-5-18:(OI)(CI)F", "*S-1-5-32-544:(OI)(CI)F", f"*{SID}:(OI)(CI)F"], capture_output=True, text=True)
        assert r.returncode == 0, r.stdout + r.stderr
        self.rad = os.path.join(self.baza, "wa-colector"); os.makedirs(self.rad)
        shutil.copyfile(SURSA, os.path.join(self.rad, "lansator.py"))
        self.cod = os.path.join(self.rad, "cod"); os.makedirs(os.path.join(self.cod, "scripts", "wa"))
        git(self.cod, "init", "-q")
        with open(os.path.join(self.cod, "scripts", "wa", "wa_colector.py"), "w", encoding="utf-8", newline="\n") as f: f.write(COLECTOR_FALS)
        with open(os.path.join(self.cod, "scripts", "wa", "wa_jurnal.py"), "w", encoding="utf-8", newline="\n") as f: f.write("# gol\n")
        with open(os.path.join(self.cod, "README.md"), "w", encoding="utf-8", newline="\n") as f: f.write("x\n")
        git(self.cod, "add", "-A"); git(self.cod, "commit", "-q", "-m", "c"); git(self.cod, "update-ref", "refs/remotes/origin/main", "HEAD")
        self.lacat = os.path.join(self.baza, "lacat"); os.makedirs(self.lacat)
        self.manual = os.path.join(self.baza, ".wa_manual")
        self.mod("normal")

    def tearDown(self):
        for _ in range(5):
            try: shutil.rmtree(self.baza); return
            except OSError: time.sleep(1)

    def mod(self, m):
        json.dump({"mod": m}, open(os.path.join(self.baza, "control.json"), "w", encoding="utf-8"))

    def ruleaza(self, ora=utc(2026, 12, 9, 10, 0), argv=(), unelte=0, limita=120, mediu=None):
        cai = {"manual": self.manual, "lacat_dir": self.lacat}
        cod = ("import sys, datetime, json; sys.path.insert(0, sys.argv[1]); import lansator as L\n"
               "cai = json.loads(sys.argv[2]); n = json.loads(sys.argv[5])\n"
               "if n != 'real': cai['unelte_wa_active'] = (lambda: n)\n"
               "L._principal(argv=json.loads(sys.argv[3]), ceas=lambda: datetime.datetime.fromisoformat(sys.argv[4]), cai=cai, limita_s=int(sys.argv[6]))\n")
        env = dict(os.environ, **(mediu or {}))
        return subprocess.run([PY, "-I", "-B", "-c", cod, self.rad, json.dumps(cai), json.dumps(list(argv)), ora.isoformat(), json.dumps(unelte), str(limita)],
                              capture_output=True, text=True, encoding="utf-8", timeout=600, env=env)

    def marcaj(self):
        p = os.path.join(self.baza, "marcaj.json")
        return json.load(open(p, encoding="utf-8")) if os.path.exists(p) else None

    def jurnal(self):
        d = os.path.join(self.rad, "jurnal")
        if not os.path.isdir(d): return ""
        return "".join(open(os.path.join(d, n), encoding="utf-8").read() for n in sorted(os.listdir(d)))

    def test_rulare_normala_mediu_argumente_si_jurnal_filtrat(self):
        r = self.ruleaza(mediu={"PYTHONPATH": r"C:\rau", "NODE_OPTIONS": "--require rau", "PGPASSWORD": "secret", "WA_CDP_OWNER": "9333"})
        m = self.marcaj(); j = self.jurnal()
        self.assertIsNotNone(m, r.stderr + j)
        self.assertEqual(m["argv"], ["--o-data", "--n", "40", "--doar-cont", "asistent"])
        self.assertEqual(m["flags"], [1, 1, 1])
        self.assertEqual((m["cdp"], m["dsn"]), ("9334", L.DSN))
        self.assertFalse([k for k in m["chei"] if k.upper().startswith(("PYTHON", "NODE", "PG")) or k == "WA_CDP_OWNER"], m["chei"])
        self.assertIn("pornesc colectorul (cod ", j)
        self.assertIn('colector: {"citite": 7, "cont": "asistent", "contact_id": 3, "eroare": "IDENTITATE", "ok": false}', j)
        self.assertIn("colectorul a iesit cu codul 4; 1 linii nefiltrabile; 1 linii pe stderr", j)
        self.assertNotIn("SECRET", j); self.assertNotIn("Secret", j)
        self.assertFalse(os.path.exists(os.path.join(self.lacat, "wa_tab_asistent.lock")))
        self.assertFalse(os.path.exists(os.path.join(self.cod, "scripts", "wa", "__pycache__")))                    # -B: nimic scris in cod

    def test_oprit_si_fereastra(self):
        open(os.path.join(self.rad, "OPRIT"), "w").close()
        self.ruleaza(); self.assertIsNone(self.marcaj()); self.assertEqual(self.jurnal(), "")
        os.remove(os.path.join(self.rad, "OPRIT"))
        for ora in (utc(2026, 12, 9, 4, 59), utc(2026, 12, 9, 20, 0), utc(2026, 7, 1, 19, 30), utc(2026, 12, 9, 1, 0)):
            self.ruleaza(ora=ora); self.assertIsNone(self.marcaj(), ora); self.assertEqual(self.jurnal(), "")
        self.ruleaza(ora=utc(2026, 12, 9, 5, 0)); self.assertIsNotNone(self.marcaj())

    def test_lucru_manual(self):
        ora = utc(2026, 12, 9, 10, 0); t = ora.timestamp()                                                       # varsta fata de ceasul lansatorului
        open(self.manual, "w").close(); os.utime(self.manual, (t - 60, t - 60))
        self.ruleaza(ora=ora); self.assertIsNone(self.marcaj()); self.assertIn("amanat: lucru manual", self.jurnal())
        os.utime(self.manual, (t + 600, t + 600))
        self.ruleaza(ora=ora); self.assertIsNone(self.marcaj()); self.assertIn("amanat: .wa_manual cu ora in viitor", self.jurnal())
        os.utime(self.manual, (t - 16 * 60, t - 16 * 60))
        self.ruleaza(ora=ora); self.assertIsNotNone(self.marcaj())

    def test_lacatul_tab_ului_si_uneltele_in_lucru(self):
        lac = os.path.join(self.lacat, "wa_tab_asistent.lock")
        open(lac, "w").write('{"pid": 1, "unealta": "wa_send"}')
        self.ruleaza(); self.assertIsNone(self.marcaj()); self.assertIn("amanat: lacatul tab-ului asistent e luat", self.jurnal())
        self.assertEqual(open(lac).read(), '{"pid": 1, "unealta": "wa_send"}')                                        # neatins
        os.remove(lac)
        self.ruleaza(unelte=2); self.assertIsNone(self.marcaj()); self.assertIn("amanat: 2 unelte WhatsApp in lucru", self.jurnal())
        self.ruleaza(unelte=None); self.assertIsNone(self.marcaj()); self.assertIn("amanat: enumerarea proceselor a esuat", self.jurnal())
        self.ruleaza(unelte=0); self.assertIsNotNone(self.marcaj())

    def test_o_singura_instanta(self):
        tine = subprocess.Popen([PY, "-c", "import msvcrt, sys, time; f = open(sys.argv[1], 'a+'); f.seek(0); msvcrt.locking(f.fileno(), msvcrt.LK_NBLCK, 1); print('LUAT', flush=True); time.sleep(60)",
                                 os.path.join(self.rad, "lansator.lock")], stdout=subprocess.PIPE, text=True)
        try:
            self.assertEqual(tine.stdout.readline().strip(), "LUAT")
            r = self.ruleaza(argv=["--proba"]); self.assertIn("alta rulare e in curs", r.stdout)
            self.ruleaza(); self.assertIsNone(self.marcaj()); self.assertNotIn("pornesc", self.jurnal())
        finally:
            tine.kill(); tine.wait()
        self.ruleaza(); self.assertIsNotNone(self.marcaj())

    def test_proba_nu_porneste_colectorul(self):
        r = self.ruleaza(argv=["--proba"], ora=utc(2026, 12, 9, 23, 0))
        self.assertIn("OK: in job, perimetru strict", r.stdout); self.assertIn("fereastra inchisa", r.stdout); self.assertIsNone(self.marcaj())

    def test_deriva_codului(self):
        p = lambda: os.path.join(self.cod, "scripts", "wa", "wa_colector.py")                                  # calea DUPA refacerea dosarului
        cazuri = [("editat", lambda: open(p(), "a", encoding="utf-8").write("# editat\n"), "difera de commit"),
                  ("fisier in plus", lambda: open(os.path.join(self.cod, "scripts", "wa", "json.py"), "w").write("x"), "fisiere in plus"),
                  ("__pycache__", lambda: os.makedirs(os.path.join(self.cod, "scripts", "wa", "__pycache__")), "dosar in plus"),
                  ("commit in afara main", lambda: (open(os.path.join(self.cod, "README.md"), "a").write("y\n"), git(self.cod, "commit", "-qam", "d")), "nu e continut in origin/main"),
                  ("CRLF", lambda: open(p(), "wb").write(open(p(), "rb").read().replace(b"\n", b"\r\n")), "difera de commit")]
        for nume, strica, motiv in cazuri:
            with self.subTest(nume):
                self.setUp_curat()
                strica()
                r = self.ruleaza(argv=["--proba"]); self.assertIn(motiv, r.stdout, nume)
                self.ruleaza(); self.assertIsNone(self.marcaj(), nume); self.assertIn("nu pornesc: ", self.jurnal())

    def setUp_curat(self):
        self.tearDown(); self.setUp()

    def test_acl_largit_refuza(self):
        r = subprocess.run(["icacls", self.rad, "/grant", "*S-1-1-0:(W)"], capture_output=True, text=True)
        self.assertEqual(r.returncode, 0, r.stdout + r.stderr)
        try:
            r = self.ruleaza(argv=["--proba"]); self.assertIn("drept de scriere pentru WD", r.stdout)
            self.ruleaza(); self.assertIsNone(self.marcaj())
        finally:
            subprocess.run(["icacls", self.rad, "/remove", "*S-1-1-0"], capture_output=True)
        self.ruleaza(); self.assertIsNotNone(self.marcaj())

    def test_limita_de_timp_opreste_tot_si_elibereaza_lacatul_copilului(self):
        self.mod("lent")
        t0 = time.time(); self.ruleaza(limita=8); durata = time.time() - t0
        m = self.marcaj(); j = self.jurnal()
        self.assertIsNotNone(m, j)
        self.assertIn("limita de 8 s depasita", j); self.assertIn("(oprit la limita)", j)
        self.assertIn("lacatul tab-ului lasat de colector a fost eliberat (0 procese ramase in job)", j)
        self.assertFalse(os.path.exists(os.path.join(self.lacat, "wa_tab_asistent.lock")))
        self.assertFalse(viu(m["pid"])); self.assertFalse(viu(m["copil"]))                                       # colectorul SI copilul lui
        self.assertIn('colector: {"cont": "asistent", "contact_id": 1, "ok": true}', j)                         # ce a apucat sa scrie
        self.assertLess(durata, 120)

    def test_lacatul_lasat_de_colectorul_cazut(self):
        self.mod("cade_cu_lacat"); self.ruleaza()
        j = self.jurnal()
        self.assertIn("colectorul a iesit cu codul 1", j); self.assertIn("lacatul tab-ului lasat de colector a fost eliberat", j)
        self.assertFalse(os.path.exists(os.path.join(self.lacat, "wa_tab_asistent.lock")))

    def test_lacatul_altui_proces_ramane(self):
        self.mod("lacat_strain"); self.ruleaza()
        self.assertIn("lacatul tab-ului e al altui proces", self.jurnal())
        self.assertTrue(os.path.exists(os.path.join(self.lacat, "wa_tab_asistent.lock")))


@unittest.skipUnless(os.name == "nt", "enumerarea proceselor Windows")
class EnumerareaUneltelor(unittest.TestCase):
    def test_vede_o_unealta_whatsapp_pornita(self):
        inainte = L.numara_unelte_wa(os.getpid())
        self.assertIsInstance(inainte, int)
        d = tempfile.mkdtemp(prefix="wa_lans_"); s = os.path.join(d, "wa_citeste.py")
        open(s, "w").write("import time; time.sleep(60)\n")
        p = subprocess.Popen([PY, "-I", s])
        try:
            time.sleep(1)
            self.assertGreaterEqual(L.numara_unelte_wa(os.getpid()), inainte + 1)
            self.assertEqual(L.numara_unelte_wa(0) - L.numara_unelte_wa(p.pid), 1)                               # pid-ul exclus nu se numara
        finally:
            p.kill(); p.wait(); shutil.rmtree(d, ignore_errors=True)


if __name__ == "__main__":
    unittest.main()
