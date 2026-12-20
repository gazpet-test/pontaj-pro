# Teste fara browser pentru cgpt_pw.py v4.6.7 (refuz clar pe conversatiile care nu primesc mesaje). Rulare:
#   python -I docs\paw\run_paw_v464\teste\test_cgpt_pw.py
# Nu se ataseaza la Edge: sync_playwright e inlocuit cu o pagina falsa; fisierele de iesire (C:\Users\Public\cgpt_*) sunt redirectate
# intr-un director temporar. ASCII only.
import os, sys, tempfile, shutil, pathlib, unittest, importlib.util
from unittest import mock

AICI = os.path.dirname(os.path.abspath(__file__))
spec = importlib.util.spec_from_file_location("cgpt_pw", os.path.join(AICI, "..", "cgpt_pw.py"))
cg = importlib.util.module_from_spec(spec)
spec.loader.exec_module(cg)


class FakeLoc:
    def __init__(self, pg, sel):
        self.pg, self.sel = pg, sel

    @property
    def first(self):
        return self

    def count(self):
        self.pg.jurnal.append("count " + self.sel)
        if self.sel == cg.EDITOR:
            return 1
        return 0

    def all_inner_texts(self):
        return list(self.pg.mesaje)

    def click(self, **kw):
        self.pg.jurnal.append("click " + self.sel)

    def inner_text(self):
        return self.pg.ciorna

    def is_enabled(self):
        return True


class FakeKb:
    def __init__(self, pg):
        self.pg = pg

    def insert_text(self, t):
        self.pg.jurnal.append("insert")
        self.pg.ciorna += t


class FakePg:
    def __init__(self, blocaj, url="https://chatgpt.com/g/g-x/c/6ae06a05-1100"):
        self.url, self.blocaj, self.jurnal, self.mesaje, self.ciorna = url, blocaj, [], [], ""
        self.keyboard = FakeKb(self)

    def evaluate(self, js):
        self.jurnal.append("evaluate")
        assert js == cg.JS_BLOCAJ
        return self.blocaj

    def locator(self, sel):
        return FakeLoc(self, sel)

    def wait_for_timeout(self, ms):
        self.jurnal.append("wait")


class FakePw:
    def __init__(self, pg):
        b = mock.Mock()
        b.contexts = [mock.Mock(pages=[pg])]
        self.chromium = mock.Mock()
        self.chromium.connect_over_cdp = mock.Mock(return_value=b)

    def __enter__(self):
        return self

    def __exit__(self, *a):
        return False


class TestBlocajV467(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.mkdtemp()
        self.p = [mock.patch.object(cg, "PUB", pathlib.Path(self.tmp)), mock.patch.object(cg, "OUT", pathlib.Path(self.tmp) / "out.txt")]
        for x in self.p:
            x.start()
        cg._buf.clear()

    def tearDown(self):
        for x in self.p:
            x.stop()
        shutil.rmtree(self.tmp, ignore_errors=True)

    def ruleaza(self, pg, *argv):
        with mock.patch.object(cg, "sync_playwright", lambda: FakePw(pg)), mock.patch.object(sys, "argv", ["cgpt_pw.py"] + list(argv)):
            try:
                cg.main()
                return None
            except SystemExit as e:
                return str(e)

    def test_motivele(self):
        # "" = primeste mesaje; motivele cunoscute trec asa; orice alt raspuns = forma_necunoscuta (fail-closed)
        self.assertEqual(cg.blocaj(FakePg("")), "")
        for m in ("read_only", "formular_inert", "editor_needitabil", "fara_formular"):
            self.assertEqual(cg.blocaj(FakePg(m)), m)
        for r in (None, 0, False, True, "altceva", " ", "READ_ONLY", ["read_only"], {"x": 1}):
            self.assertEqual(cg.blocaj(FakePg(r)), "forma_necunoscuta", msg=repr(r))

    def test_stare_blocata_fara_linia_genereaza(self):
        # conversatia read-only (20.12): EROARE COP_BLOCAT, fara "genereaza: False" (lansatorul cere linia ca sa continue)
        for m in ("read_only", "formular_inert", "editor_needitabil", "fara_formular", "x"):
            pg = FakePg(m)
            e = self.ruleaza(pg, "stare")
            self.assertTrue(e.startswith("COP_BLOCAT " + (m if m != "x" else "forma_necunoscuta") + ": "), e)
            self.assertFalse(any("genereaza" in l for l in cg._buf), cg._buf)
            self.assertEqual(pg.jurnal, ["evaluate"])                  # nicio alta citire inainte de refuz
            cg._buf.clear()

    def test_trimite_blocat_fara_actiuni(self):
        f = os.path.join(self.tmp, "b.txt")
        with open(f, "w", encoding="utf-8") as h:
            h.write("Test de canal. Raspunde doar cu: CANAL OK")
        pg = FakePg("read_only")
        e = self.ruleaza(pg, "trimite", f, "60")
        self.assertTrue(e.startswith("COP_BLOCAT read_only: "), e)
        self.assertEqual(pg.jurnal, ["evaluate"])                      # nici count, nici click, nici tastare
        self.assertEqual(pg.ciorna, "")
        self.assertFalse(os.path.exists(os.path.join(self.tmp, "cgpt_conversatii.log")))   # nimic jurnalizat ca TRIMIS

    def test_stare_libera_neschimbata(self):
        pg = FakePg("")
        self.assertIsNone(self.ruleaza(pg, "stare"))
        self.assertEqual(cg._buf[0], "URL: " + pg.url)
        self.assertTrue(cg._buf[1].startswith("genereaza: False | editor vizibil: 1"), cg._buf)

    def test_js_blocaj_forma(self):
        # citirea e doar citire (fara click / focus / scriere) si recunoaste eticheta reala din 20.12
        js = cg.JS_BLOCAJ
        for interzis in (".click(", ".focus(", "innerHTML =", "textContent =", "dispatchEvent", "setAttribute", "removeAttribute"):
            self.assertNotIn(interzis, js)
        for parte in ("/read-only/i.test(et)", "f.closest('[inert]')", "ed.getAttribute('contenteditable') !== 'true'",
                      "form[data-chatgpt-composer]"):
            self.assertIn(parte, js)
        # ordinea in main: refuzul inaintea oricarei alte citiri, in ambele comenzi
        src = open(os.path.join(AICI, "..", "cgpt_pw.py"), encoding="utf-8").read()     # originalul are un comentariu cu ghilimele romanesti
        self.assertEqual(src.count("opreste_daca_blocat(pg)"), 3)                 # definitia + stare + trimite
        self.assertLess(src.index("            opreste_daca_blocat(pg)       # v4.6.7: inainte de orice"), src.index("            if genereaza(pg):"))


if __name__ == "__main__":
    unittest.main(verbosity=2)
