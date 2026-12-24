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
        self.assertEqual(L.manual_activ("x", acum, stat=self.st(acum + 120)), (True, ".wa_manual cu ora in viitor"))   # ora in viitor = activ, cu motivul ei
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
        # arhiva: doar lacatul ei („wa_arhiva”), nu al colectorului (si invers)
        self.assertTrue(L.lacat_al_copilului(json.dumps({"pid": 42, "unealta": "wa_arhiva"}), 42, "wa_arhiva"))
        self.assertFalse(L.lacat_al_copilului(json.dumps({"pid": 42, "unealta": "wa_colector"}), 42, "wa_arhiva"))
        self.assertFalse(L.lacat_al_copilului(json.dumps({"pid": 42, "unealta": "wa_arhiva"}), 42))


class OreleArhivei(unittest.TestCase):
    """Arhiva grupurilor (punctul 13): ultima ora programata, scadenta pe stare, incercarile, starea ilizibila."""

    def test_slotul(self):
        for moment, asteptat in ((utc(2026, 12, 22, 5, 29), "2026-12-21T19:30:00Z"),       # 07:29 RO: inca slotul de ieri 21:30
                                 (utc(2026, 12, 22, 5, 30), "2026-12-22T05:30:00Z"),       # 07:30 RO
                                 (utc(2026, 12, 22, 10, 29), "2026-12-22T05:30:00Z"),
                                 (utc(2026, 12, 22, 10, 30), "2026-12-22T10:30:00Z"),      # 12:30 RO
                                 (utc(2026, 12, 22, 19, 45), "2026-12-22T19:30:00Z"),      # 21:45 RO
                                 (utc(2026, 7, 1, 18, 30), "2026-07-01T18:30:00Z"),        # vara: 21:30 RO = 18:30 UTC
                                 (utc(2026, 7, 1, 4, 0), "2026-06-30T18:30:00Z"),
                                 (utc(2026, 3, 29, 5, 0), "2026-03-29T04:30:00Z"),         # ziua trecerii la ora de vara: 07:30 RO = 04:30 UTC
                                 (utc(2026, 10, 25, 6, 0), "2026-10-25T05:30:00Z")):       # ziua trecerii la ora de iarna: 07:30 RO = 05:30 UTC
            self.assertEqual(L.slot_arhiva(moment), asteptat, moment.isoformat())
        self.assertTrue(all(L.in_fereastra(L._local_spre_utc(datetime.datetime(2026, 12, 22, h, m))) for h, m in L.ORE_ARHIVA))   # toate in 07-22

    def test_scadenta_si_incercarile(self):
        t = utc(2026, 12, 22, 19, 45); s = "2026-12-22T19:30:00Z"
        st = lambda **k: json.dumps(dict({"slot": s, "incercari": 1, "reusita": False}, **k))
        self.assertEqual(L.arhiva_scadenta(t, ""), (True, s, 0))
        self.assertEqual(L.arhiva_scadenta(t, json.dumps({"slot": "2026-12-22T15:30:00Z", "incercari": 3, "reusita": True})), (True, s, 0))   # slot nou
        self.assertEqual(L.arhiva_scadenta(t, st()), (True, s, 1))
        self.assertEqual(L.arhiva_scadenta(t, st(incercari=2)), (True, s, 2))
        self.assertEqual(L.arhiva_scadenta(t, st(incercari=3)), (False, s, 3))                                    # cel mult 3 pe slot
        self.assertEqual(L.arhiva_scadenta(t, st(reusita=True)), (False, s, 1))
        self.assertEqual(L.arhiva_scadenta(t, st(reusita="true")), (True, s, 1))                                  # doar True e reusita
        for rau in ("{nu e json", "[]", "null", json.dumps({"slot": 5})):
            self.assertEqual(L.arhiva_scadenta(t, rau), (True, s, 0), rau)                                        # ilizibila = scadenta (se rescrie)
        for inc in ("2", -1, True, None):
            self.assertEqual(L.arhiva_scadenta(t, st(incercari=inc))[0], False, inc)                              # acelasi slot, forma ciudata: nu orbeste

    def test_comanda_si_mediul_arhivei(self):
        c = L.comanda_arhiva(r"C:\R\cod", "2026-12-22T19:30:00Z", r"C:\R\arhiva")
        self.assertEqual(c, [L.PYTHON, "-I", "-B", "-X", "utf8", os.path.join(r"C:\R\cod", "scripts", "wa", "wa_arhiva_grupuri.py"), "--grupuri", L.GRUPURI_ARHIVA,
                             "--iesire", L.IESIRE_ARHIVA, "--stare", r"C:\R\arhiva", "--slot", "2026-12-22T19:30:00Z", "--asteptare-tab", "300"])
        self.assertLess(L.ASTEPTARE_TAB_ARHIVA_S, L.LIMITA_S)
        m = L.mediu_arhiva({"SystemRoot": r"C:\Windows", "APPDATA": "a", "PGPASSWORD": "x", "WA_DB_DSN": "rau"})
        self.assertNotIn("WA_DB_DSN", m); self.assertNotIn("WA_PSQL", m); self.assertNotIn("PGPASSWORD", m)
        self.assertEqual((m["WA_CDP_ASISTENT"], m["WA_LACAT_TAB_DIR"], m["WA_MANUAL_FISIER"]), ("9334", L.LACAT_TAB_DIR, L.MANUAL))

    def test_starea_scrisa_atomic(self):
        d = tempfile.mkdtemp(prefix="wa_lans_"); f = os.path.join(d, "arhiva.json")
        try:
            L.scrie_stare_arhiva(f, "2026-12-22T19:30:00Z", 2, False)
            self.assertEqual(json.load(open(f, encoding="utf-8")), {"slot": "2026-12-22T19:30:00Z", "incercari": 2, "reusita": False})
            self.assertEqual(os.listdir(d), ["arhiva.json"])
            os.remove(f); os.mkdir(f)                                                                             # un dosar in locul fisierului
            with self.assertRaises(OSError): L.scrie_stare_arhiva(f, "x", 1, False)
            self.assertEqual(os.listdir(d), ["arhiva.json"])                                                     # temporarul sters
        finally:
            shutil.rmtree(d, ignore_errors=True)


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
        # liniile arhivei: titlul grupului si textele raman pe dinafara; asteptarea tab-ului ramane ca cod
        a = L.filtreaza_linie(json.dumps({"grup_nr": 2, "titlu": "Grup Secret", "ok": False, "noi": 0, "eroare": "IDENTITATE: titlul apare la 2 conversatii"}))
        self.assertEqual(a, {"grup_nr": 2, "ok": False, "noi": 0, "eroare": "IDENTITATE"})
        self.assertEqual(L.filtreaza_linie(json.dumps({"tab": "ASTEPT", "motiv": "OCUPAT", "incercari": 3})), {"tab": "ASTEPT", "motiv": "OCUPAT", "incercari": 3})
        self.assertEqual(L.filtreaza_linie(json.dumps({"tab": "astept pe Ion", "motiv": "lucru manual Ion"})), {})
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
        self.assertEqual((m["WA_CDP_ASISTENT"], m["WA_PSQL"], m["WA_LACAT_TAB_DIR"], m["WA_MANUAL_FISIER"]), ("9334", L.PSQL, L.LACAT_TAB_DIR, L.MANUAL))
        self.assertEqual(m["APPDATA"], sursa["APPDATA"])                                                         # pgpass-ul implicit al libpq
        self.assertEqual(m["PATH"], r"C:\Windows\System32;C:\Windows")
        self.assertEqual(J.valideaza_dsn(m["WA_DB_DSN"]), L.DSN)                                                 # forma URI fara parola (regula wa_jurnal)
        self.assertNotIn(":", m["WA_DB_DSN"].split("//", 1)[1].split("@", 1)[0])
        self.assertEqual(set(m) - {"WA_DB_DSN", "WA_PSQL", "WA_CDP_ASISTENT", "WA_LACAT_TAB_DIR", "WA_MANUAL_FISIER", "PATH"}, {"SystemRoot", "APPDATA", "USERPROFILE", "TEMP"})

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
          "manual": os.environ.get("WA_MANUAL_FISIER"),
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
# arhiva FALSA (punctul 13): modul din control.json["arhiva"]; marcajul cu argumentele si cheile mediului; o linie cu titlul si textul unei erori (nu trebuie
# sa ajunga in jurnal); codul de iesire dupa mod (normal = 4: citita cu goluri semnalate = reusita; esec = 1; cade_cu_lacat = 1 cu lacatul „wa_arhiva” lasat)
ARHIVA_FALS = r'''# arhiva FALSA pentru testele lansatorului
import json, os, sys
lac = os.environ["WA_LACAT_TAB_DIR"]; baza = os.path.dirname(lac)
mod = json.load(open(os.path.join(baza, "control.json"), encoding="utf-8")).get("arhiva", "normal")
json.dump({"argv": sys.argv[1:], "chei": sorted(os.environ), "pid": os.getpid(), "manual": os.environ.get("WA_MANUAL_FISIER"),
           "flags": [sys.flags.isolated, sys.flags.dont_write_bytecode, sys.flags.utf8_mode]}, open(os.path.join(baza, "marcaj_arhiva.json"), "w", encoding="utf-8"))
if mod == "cade_cu_lacat":
    os.makedirs(lac, exist_ok=True)
    fd = os.open(os.path.join(lac, "wa_tab_asistent.lock"), os.O_WRONLY | os.O_CREAT | os.O_EXCL)
    with os.fdopen(fd, "w", encoding="utf-8") as f: f.write(json.dumps({"pid": os.getpid(), "la": "2026-12-09T10:00:00Z", "unealta": "wa_arhiva"}))
print(json.dumps({"grup_nr": 0, "titlu": "Grup SECRET", "ok": False, "noi": 0, "eroare": "IDENTITATE: titlul SECRET apare la 2 conversatii"}))
print(json.dumps({"trecere": "2026-12-09T10:30:00Z", "grupuri": 1, "ok": 0, "noi": 0, "cod": 1}))
sys.exit({"normal": 4, "esec": 1, "cade_cu_lacat": 1}[mod])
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

    def mod(self, m, arhiva="normal"):
        json.dump({"mod": m, "arhiva": arhiva}, open(os.path.join(self.baza, "control.json"), "w", encoding="utf-8"))

    def adauga_arhiva(self):
        """Commit nou in `cod` (si in origin/main) cu arhiva FALSA langa colectorul fals."""
        with open(os.path.join(self.cod, "scripts", "wa", "wa_arhiva_grupuri.py"), "w", encoding="utf-8", newline="\n") as f: f.write(ARHIVA_FALS)
        git(self.cod, "add", "-A"); git(self.cod, "commit", "-q", "-m", "arhiva"); git(self.cod, "update-ref", "refs/remotes/origin/main", "HEAD")

    def marcaj_arhiva(self):
        p = os.path.join(self.baza, "marcaj_arhiva.json")
        if not os.path.exists(p): return None
        m = json.load(open(p, encoding="utf-8")); os.remove(p); return m

    def stare_arhiva(self):
        p = os.path.join(self.rad, "arhiva.json")
        return json.load(open(p, encoding="utf-8")) if os.path.isfile(p) else None

    def ruleaza(self, ora=utc(2026, 12, 9, 10, 0), argv=(), unelte=0, limita=120, mediu=None):
        cai = {"manual": self.manual, "lacat_dir": self.lacat, "grupuri": os.path.join(self.baza, "grupuri.txt"), "iesire_arhiva": os.path.join(self.baza, "iesire")}
        cod = ("import sys, os, datetime, json; sys.path.insert(0, sys.argv[1]); import lansator as L\n"
               "cai = json.loads(sys.argv[2]); n = json.loads(sys.argv[5]); ore = json.loads(sys.argv[4])\n"
               "def ceas():\n    t = ore.pop(0) if len(ore) > 1 else ore[0]\n    return datetime.datetime.fromisoformat(t)\n"
               "def efect(f):\n    def g():\n        f(); return 0\n    return g\n"
               "def oprit(): open(os.path.join(sys.argv[1], 'OPRIT'), 'w').close()\n"
               "def manual():\n    open(cai['manual'], 'w').close(); t = datetime.datetime.fromisoformat(ore[-1]).timestamp(); os.utime(cai['manual'], (t - 5, t - 5))\n"
               "if n == 'creeaza_oprit': cai['unelte_wa_active'] = efect(oprit)\n"
               "elif n == 'creeaza_manual': cai['unelte_wa_active'] = efect(manual)\n"
               "elif n == 'marcheaza': cai['unelte_wa_active'] = efect(lambda: open(os.path.join(os.path.dirname(sys.argv[1]), 'enumerat'), 'w').close())\n"
               "elif n != 'real': cai['unelte_wa_active'] = (lambda: n)\n"
               "L._principal(argv=json.loads(sys.argv[3]), ceas=ceas, cai=cai, limita_s=int(sys.argv[6]))\n")
        env = dict(os.environ, **(mediu or {}))
        ore = [o.isoformat() for o in (ora if isinstance(ora, (list, tuple)) else [ora])]
        return subprocess.run([PY, "-I", "-B", "-c", cod, self.rad, json.dumps(cai), json.dumps(list(argv)), json.dumps(ore), json.dumps(unelte), str(limita)],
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
        self.assertEqual((m["cdp"], m["dsn"], m["manual"]), ("9334", L.DSN, self.manual))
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
        # verificarea timpurie: inainte de perimetru / cod (cu un cod stricat, jurnalul arata DOAR amanarea)
        p = os.path.join(self.cod, "scripts", "wa", "wa_colector.py"); vechi = open(p, "rb").read()
        open(p, "ab").write(b"# stricat\n")
        self.ruleaza(ora=ora); self.assertNotIn("nu pornesc", self.jurnal()); self.assertNotIn("difera de commit", self.jurnal())
        open(p, "wb").write(vechi)
        os.utime(self.manual, (t + 600, t + 600))
        self.ruleaza(ora=ora); self.assertIsNone(self.marcaj()); self.assertIn("amanat: .wa_manual cu ora in viitor", self.jurnal())
        os.utime(self.manual, (t - 16 * 60, t - 16 * 60))
        self.ruleaza(ora=ora); self.assertIsNotNone(self.marcaj())

    def test_lacatul_tab_ului_si_uneltele_in_lucru(self):
        lac = os.path.join(self.lacat, "wa_tab_asistent.lock")
        open(lac, "w").write('{"pid": 1, "unealta": "wa_send"}')
        self.ruleaza(unelte="marcheaza"); self.assertIsNone(self.marcaj()); self.assertIn("amanat: lacatul tab-ului asistent e luat", self.jurnal())
        self.assertFalse(os.path.exists(os.path.join(self.baza, "enumerat")))                                      # enumerarea nu a rulat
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

    def test_proba_cu_lucru_manual_si_tab_liber(self):
        ora = utc(2026, 12, 9, 10, 0); t = ora.timestamp()
        open(self.manual, "w").close(); os.utime(self.manual, (t - 60, t - 60))
        r = self.ruleaza(argv=["--proba"], ora=ora)
        self.assertIn("lucru manual DA (lucru manual pe WhatsApp (.wa_manual proaspat)); tab liber", r.stdout, r.stdout + r.stderr); self.assertIsNone(self.marcaj())
        r = self.ruleaza(argv=["--proba"], ora=ora, unelte=None)
        self.assertIn("lucru manual DA (", r.stdout); self.assertIn("tab ocupat: enumerarea proceselor a esuat", r.stdout)

    def test_reverificare_imediat_inainte_de_pornire(self):
        # jak r4-r1 P1-2: OPRIT / lucrul manual / ora 22:00 aparute in timpul verificarilor lungi (perimetru, cod, procese) = nu porneste
        self.ruleaza(unelte="creeaza_oprit"); self.assertIsNone(self.marcaj()); self.assertIn("amanat: OPRIT aparut in timpul verificarilor", self.jurnal())
        os.remove(os.path.join(self.rad, "OPRIT"))
        self.ruleaza(unelte="creeaza_manual"); self.assertIsNone(self.marcaj()); self.assertIn("amanat: lucru manual pe WhatsApp", self.jurnal())
        os.remove(self.manual)
        self.ruleaza(ora=[utc(2026, 12, 9, 19, 59, 59), utc(2026, 12, 9, 20, 0, 1)]); self.assertIsNone(self.marcaj())
        self.assertIn("amanat: fereastra 07-22 s-a inchis in timpul verificarilor", self.jurnal())
        self.ruleaza(ora=[utc(2026, 12, 9, 19, 59, 0), utc(2026, 12, 9, 19, 59, 30)]); self.assertIsNotNone(self.marcaj())

    def test_proba_nu_porneste_colectorul(self):
        r = self.ruleaza(argv=["--proba"], ora=utc(2026, 12, 9, 23, 0))
        self.assertIn("OK: in job, perimetru strict", r.stdout); self.assertIn("fereastra inchisa", r.stdout); self.assertIsNone(self.marcaj())
        r = self.ruleaza(argv=["--proba"], ora=utc(2026, 12, 9, 10, 0))
        self.assertIn("fereastra deschisa; lucru manual nu; tab liber", r.stdout); self.assertIsNone(self.marcaj()); self.assertNotIn("pornesc", self.jurnal())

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

    # ---------------------------------------------------------------- arhiva grupurilor (punctul 13)
    def test_arhiva_la_ora_ei_in_locul_colectorului(self):
        ora = utc(2026, 12, 9, 10, 35)                                                                           # 12:35 RO: slotul 12:30
        self.ruleaza(ora=ora); self.assertIsNone(self.marcaj_arhiva()); self.assertIsNotNone(self.marcaj())   # fara arhiva in cod: doar colectorul
        self.assertIsNone(self.stare_arhiva()); os.remove(os.path.join(self.baza, "marcaj.json"))
        self.adauga_arhiva()
        r = self.ruleaza(ora=ora, argv=["--proba"]); self.assertIn("arhiva scadenta (slot 2026-12-09T10:30:00Z, incercari 0)", r.stdout, r.stdout + r.stderr)
        self.assertIsNone(self.stare_arhiva())                                                                   # --proba nu pretinde nimic
        self.ruleaza(ora=ora, mediu={"PGPASSWORD": "secret", "PYTHONPATH": r"C:\rau"})
        a = self.marcaj_arhiva(); j = self.jurnal()
        self.assertIsNotNone(a, j); self.assertIsNone(self.marcaj())                                             # arhiva IN LOCUL colectorului
        self.assertEqual(a["argv"], ["--grupuri", os.path.join(self.baza, "grupuri.txt"), "--iesire", os.path.join(self.baza, "iesire"),
                                     "--stare", os.path.join(self.rad, "arhiva"), "--slot", "2026-12-09T10:30:00Z", "--asteptare-tab", "300"])
        self.assertEqual(a["flags"], [1, 1, 1]); self.assertEqual(a["manual"], self.manual)
        self.assertFalse([k for k in a["chei"] if k.upper().startswith(("PYTHON", "NODE", "PG")) or k in ("WA_DB_DSN", "WA_PSQL", "WA_CDP_OWNER")], a["chei"])
        self.assertIn("pornesc arhiva grupurilor (cod ", j); self.assertIn("slot 2026-12-09T10:30:00Z, incercarea 1 din 3)", j)
        self.assertIn('arhiva: {"eroare": "IDENTITATE", "grup_nr": 0, "noi": 0, "ok": false}', j); self.assertNotIn("SECRET", j)
        self.assertIn("arhiva a iesit cu codul 4", j); self.assertIn("arhiva: reusita (slot 2026-12-09T10:30:00Z, incercarea 1 din 3)", j)
        self.assertEqual(self.stare_arhiva(), {"slot": "2026-12-09T10:30:00Z", "incercari": 1, "reusita": True})
        # acelasi slot, deja reusit: colectorul; slotul urmator (17:30 RO): iar arhiva
        self.ruleaza(ora=utc(2026, 12, 9, 10, 45)); self.assertIsNone(self.marcaj_arhiva()); self.assertIsNotNone(self.marcaj())
        self.ruleaza(ora=utc(2026, 12, 9, 15, 31)); self.assertIsNotNone(self.marcaj_arhiva())
        self.assertEqual(self.stare_arhiva()["slot"], "2026-12-09T15:30:00Z")

    def test_arhiva_esuata_se_reia_de_cel_mult_3_ori(self):
        self.adauga_arhiva(); self.mod("normal", arhiva="esec")
        for k in (1, 2, 3):
            self.ruleaza(ora=utc(2026, 12, 9, 19, 30 + 10 * (k - 1)))                                            # 21:30 / 21:40 / 21:50 RO
            self.assertIsNotNone(self.marcaj_arhiva(), k)
            self.assertEqual(self.stare_arhiva(), {"slot": "2026-12-09T19:30:00Z", "incercari": k, "reusita": False})
        self.assertIn("arhiva: nereusita (slot 2026-12-09T19:30:00Z, incercarea 3 din 3)", self.jurnal())
        self.ruleaza(ora=utc(2026, 12, 9, 19, 59)); self.assertIsNone(self.marcaj_arhiva()); self.assertIsNotNone(self.marcaj())   # a 4-a: colectorul
        self.ruleaza(ora=utc(2026, 12, 10, 5, 31)); self.assertIsNotNone(self.marcaj_arhiva())                 # slotul de 07:30 a doua zi

    def test_arhiva_amanata_nu_consuma_incercari_si_starea_nescriibila(self):
        self.adauga_arhiva(); ora = utc(2026, 12, 9, 10, 35)
        lac = os.path.join(self.lacat, "wa_tab_asistent.lock"); open(lac, "w").write('{"pid": 1, "unealta": "wa_send"}')
        self.ruleaza(ora=ora); self.assertIsNone(self.marcaj_arhiva()); self.assertIsNone(self.stare_arhiva())
        self.assertIn("amanat: lacatul tab-ului asistent e luat", self.jurnal()); os.remove(lac)
        os.mkdir(os.path.join(self.rad, "arhiva.json"))                                                        # starea nu poate fi scrisa
        self.ruleaza(ora=ora); self.assertIsNone(self.marcaj_arhiva()); self.assertIsNotNone(self.marcaj())    # nimic pretins = colectorul
        self.assertIn("arhiva: starea nu a putut fi scrisa", self.jurnal())
        self.assertEqual(sorted(os.listdir(self.rad)), ["arhiva.json", "cod", "jurnal", "lansator.lock", "lansator.py"])   # niciun temporar ramas
        os.rmdir(os.path.join(self.rad, "arhiva.json")); open(os.path.join(self.rad, "arhiva.json"), "w").write("{stricat")
        self.ruleaza(ora=ora); self.assertIsNotNone(self.marcaj_arhiva())                                       # ilizibila = scadenta, rescrisa
        self.assertEqual(self.stare_arhiva()["incercari"], 1)
        open(os.path.join(self.rad, "arhiva.json"), "wb").write(b'{"slot": "\xff\xfe"}')                       # jak r1 P2-2: UTF-8 invalid
        self.ruleaza(ora=ora); self.assertIsNotNone(self.marcaj_arhiva()); self.assertEqual(self.stare_arhiva()["incercari"], 1)

    def test_lacatul_lasat_de_arhiva_cazuta(self):
        self.adauga_arhiva(); self.mod("normal", arhiva="cade_cu_lacat")
        self.ruleaza(ora=utc(2026, 12, 9, 10, 35)); j = self.jurnal()
        self.assertIn("arhiva a iesit cu codul 1", j); self.assertIn("lacatul tab-ului lasat de arhiva a fost eliberat", j)
        self.assertFalse(os.path.exists(os.path.join(self.lacat, "wa_tab_asistent.lock")))
        self.assertEqual(self.stare_arhiva()["reusita"], False)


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


@unittest.skipUnless(os.name == "nt", "handle-uri Windows")
class EliberareAtomica(unittest.TestCase):
    """jak r4-r1 P2-3: verificarea si stergerea pe acelasi handle exclusiv; un lacat deschis / inlocuit de altcineva nu se sterge."""

    def setUp(self):
        self.d = tempfile.mkdtemp(prefix="wa_lans_"); self.f = os.path.join(self.d, "wa_tab_asistent.lock")

    def tearDown(self):
        shutil.rmtree(self.d, ignore_errors=True)

    def scrie(self, pid, unealta="wa_colector"):
        with open(self.f, "w", encoding="utf-8") as f: f.write(json.dumps({"pid": pid, "la": "2026-12-09T10:00:00Z", "unealta": unealta}))

    def test_al_copilului_se_sterge(self):
        self.scrie(4242)
        self.assertEqual(L.elibereaza_lacat_atomic(self.f, 4242), "lacatul tab-ului lasat de colector a fost eliberat")
        self.assertFalse(os.path.exists(self.f))

    def test_altul_ramane(self):
        for pid, unealta in ((4243, "wa_colector"), (4242, "wa_send")):
            self.scrie(pid, unealta)
            self.assertIn("al altui proces - ramane", L.elibereaza_lacat_atomic(self.f, 4242)); self.assertTrue(os.path.exists(self.f))
        open(self.f, "w").write("nu e json")
        self.assertIn("ramane", L.elibereaza_lacat_atomic(self.f, 4242)); self.assertTrue(os.path.exists(self.f))

    def test_lipsa(self):
        self.assertIsNone(L.elibereaza_lacat_atomic(self.f, 4242))

    def test_deschis_de_alt_proces_nu_se_sterge(self):
        # alt proces tine lacatul deschis (ex. tocmai l-a creat / il citeste): deschiderea exclusiva pica -> nimic sters, chiar daca arata pid-ul copilului
        self.scrie(4242)
        # deschis cu share COMPLET (citire | scriere | stergere): doar deschiderea exclusiva a lansatorului il poate refuza
        cod = ("import sys, time, ctypes; k = ctypes.WinDLL('kernel32'); k.CreateFileW.restype = ctypes.c_void_p; "
               "h = k.CreateFileW(sys.argv[1], 0x80000000, 7, None, 3, 0, None); print('DESCHIS' if h not in (None, ctypes.c_void_p(-1).value) else 'ESEC', flush=True); time.sleep(30)")
        tine = subprocess.Popen([PY, "-c", cod, self.f], stdout=subprocess.PIPE, text=True)
        try:
            self.assertEqual(tine.stdout.readline().strip(), "DESCHIS")
            self.assertIn("nu a putut fi deschis exclusiv (cod 32) - ramane", L.elibereaza_lacat_atomic(self.f, 4242))
            self.assertTrue(os.path.exists(self.f))
        finally:
            tine.kill(); tine.wait()
        self.assertIn("eliberat", L.elibereaza_lacat_atomic(self.f, 4242))


@unittest.skipUnless(os.name == "nt", "handle-uri Windows")
class EliberareLegatura(EliberareAtomica):
    """Separat de EliberareAtomica: pe contul serverului crearea legaturilor simbolice poate fi interzisa (testul e atunci sarit)."""
    test_al_copilului_se_sterge = test_altul_ramane = test_lipsa = test_deschis_de_alt_proces_nu_se_sterge = None

    def test_legatura_nu_e_urmata(self):
        # o legatura simbolica in locul lacatului: se deschide legatura insasi (continutul ei nu e JSON-ul copilului) -> ramane; tinta neatinsa
        tinta = os.path.join(self.d, "tinta.json"); open(tinta, "w").write(json.dumps({"pid": 4242, "unealta": "wa_colector"}))
        try: os.symlink(tinta, self.f)
        except OSError: self.skipTest("crearea legaturilor simbolice nu e permisa contului")
        L.elibereaza_lacat_atomic(self.f, 4242)
        self.assertTrue(os.path.exists(tinta))


class EnumerareInterpretata(unittest.TestCase):
    def test_doar_iesirea_curata_e_numar(self):
        self.assertEqual(L.interpreteaza_enumerarea(0, "NUMAR=0\n", ""), 0)
        self.assertEqual(L.interpreteaza_enumerarea(0, "NUMAR=3", "  "), 3)
        for cod, out, err in ((0, "NUMAR=0", "Get-CimInstance : Access denied"), (1, "NUMAR=0", ""), (0, "EROARE x", ""), (0, "", ""),
                              (0, "NUMAR=1\nNUMAR=2", ""), (0, "NUMAR=-1", ""), (0, "NUMAR=1 x", ""), (None, "NUMAR=0", "")):
            self.assertIsNone(L.interpreteaza_enumerarea(cod, out, err), (cod, out, err))

    @unittest.skipUnless(os.name == "nt", "PowerShell")
    def test_eroarea_cim_reala_nu_e_zero(self):
        self.assertIsNone(L.numara_unelte_wa(os.getpid(), clasa="Win32_ClasaInexistentaWa"))
        self.assertIsNone(L.numara_unelte_wa(os.getpid(), clasa="Win32_Process -Property Name"))           # text in plus in clasa = refuz (nu se ruleaza)


class ParitateManual(unittest.TestCase):
    def test_aceeasi_regula_in_lansator_si_colector(self):
        sys.path.insert(0, os.path.join(AICI, "..", "wa"))
        import wa_colector as C
        self.assertEqual(L.MANUAL_PROASPAT_S, C.MANUAL_PROASPAT_S)
        acum = 1_000_000.0
        for dif in (-3600, -1, 0, 1, 60, 899, 900, 901, 3600, 10 ** 6):
            st = (lambda m: (lambda c: type("S", (), {"st_mtime": m})()))(acum - dif)
            self.assertEqual(L.manual_activ("x", acum, stat=st), C.manual_activ("x", acum, stat=st), dif)
        for exc in (FileNotFoundError(), PermissionError(), OSError()):
            f = (lambda e: (lambda c: (_ for _ in ()).throw(e)))(exc)
            self.assertEqual(L.manual_activ("x", acum, stat=f), C.manual_activ("x", acum, stat=f), type(exc).__name__)


if __name__ == "__main__":
    unittest.main()
