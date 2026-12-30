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
        for m in ("read_only", "formular_inert", "editor_needitabil", "editor_ascuns", "fara_formular"):
            self.assertEqual(cg.blocaj(FakePg(m)), m)
        for r in (None, 0, False, True, "altceva", " ", "READ_ONLY", ["read_only"], {"x": 1}):
            self.assertEqual(cg.blocaj(FakePg(r)), "forma_necunoscuta", msg=repr(r))

    def test_stare_blocata_fara_linia_genereaza(self):
        # conversatia read-only (20.12): EROARE COP_BLOCAT, fara "genereaza: False" (lansatorul cere linia ca sa continue)
        for m in ("read_only", "formular_inert", "editor_needitabil", "editor_ascuns", "fara_formular", "x"):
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
        for parte in ("/read-only/i.test(et)", "f.closest('[inert]') || (ed && ed.closest('[inert]'))",
                      "ed.getAttribute('contenteditable') !== 'true' || !ed.isContentEditable", "form[data-chatgpt-composer]"):
            self.assertIn(parte, js)
        # ordinea in main: refuzul inaintea oricarei alte citiri, in ambele comenzi
        src = open(os.path.join(AICI, "..", "cgpt_pw.py"), encoding="utf-8").read()     # originalul are un comentariu cu ghilimele romanesti
        self.assertEqual(src.count("opreste_daca_blocat(pg)"), 3)                 # definitia + stare + trimite
        self.assertLess(src.index("            opreste_daca_blocat(pg)       # v4.6.7: inainte de orice"), src.index("            if genereaza(pg):"))


# r2 (Jakarinos r1 P2: "testele simuleaza rezultatul JS"): JS_BLOCAJ EXECUTAT intr-un browser real (Edge headless local, Playwright,
# set_content - fara retea, fara CDP 9333) pe HTML-uri cu rezultatul asteptat scris de mana. Formularul read-only = forma reala din
# 20.12 (atributele formularului si ale editorului copiate din pagina, continutul taiat).
HTML_COMPOZITOR = {
    "activ (ChatGPT simplu, 20.12)": ('<form data-chatgpt-composer=""><div contenteditable="true" role="textbox" class="ProseMirror" '
                                      'aria-label="Ask ChatGPT"><p data-placeholder="Ask ChatGPT"><br></p></div></form>', ""),
    "read-only real (20.12)": ('<form class="relative flex flex-col gap-2" data-composer-placement="thread" data-chatgpt-composer="" '
                               'inert=""><div style="height:0;overflow:hidden"><div contenteditable="false" aria-multiline="true" '
                               'role="textbox" class="ProseMirror" aria-label="This conversation is read-only."><p data-placeholder='
                               '"This conversation is read-only."><br></p></div></div></form>', "read_only"),
    "formular inert": ('<form data-chatgpt-composer="" inert=""><div contenteditable="true" role="textbox" class="ProseMirror">'
                       '<p>x</p></div></form>', "formular_inert"),
    "div inert intre formular si editor (Jakarinos r1)": ('<form data-chatgpt-composer=""><div inert=""><div contenteditable="true" '
                                                          'role="textbox" class="ProseMirror"><p>x</p></div></div></form>',
                                                          "formular_inert"),
    "stramos inert al formularului": ('<div inert=""><form data-chatgpt-composer=""><div contenteditable="true" role="textbox" '
                                      'class="ProseMirror"><p>x</p></div></form></div>', "formular_inert"),
    "editor contenteditable=false": ('<form data-chatgpt-composer=""><div contenteditable="false" role="textbox" class="ProseMirror">'
                                     '<p>x</p></div></form>', "editor_needitabil"),
    "editor fara contenteditable": ('<form data-chatgpt-composer=""><div role="textbox" class="ProseMirror"><p>x</p></div></form>',
                                    "editor_needitabil"),
    "editor ascuns (display:none)": ('<form data-chatgpt-composer=""><div contenteditable="true" role="textbox" class="ProseMirror" '
                                     'style="display:none"><p>x</p></div></form>', "editor_ascuns"),
    "formular de inaltime 0": ('<form data-chatgpt-composer="" style="height:0;overflow:hidden"><div style="height:0">'
                               '<div contenteditable="true" role="textbox" class="ProseMirror" style="height:0;overflow:hidden">'
                               '</div></div></form>', "editor_ascuns"),
    "editor visibility:hidden (Jakarinos r2)": ('<form data-chatgpt-composer=""><div contenteditable="true" role="textbox" '
                                                'class="ProseMirror" style="visibility:hidden"><p>x</p></div></form>', "editor_ascuns"),
    "stramos visibility:hidden": ('<form data-chatgpt-composer="" style="visibility:hidden"><div contenteditable="true" role="textbox" '
                                  'class="ProseMirror"><p>x</p></div></form>', "editor_ascuns"),
    "fara formular": ('<div contenteditable="true" class="ProseMirror"><p>x</p></div>', "fara_formular"),
    "formular fara editor": ('<form data-chatgpt-composer=""><textarea></textarea></form>', "editor_needitabil"),
}


class TestBlocajBrowserReal(unittest.TestCase):
    def test_js_blocaj_in_browser(self):
        from playwright.sync_api import sync_playwright
        with sync_playwright() as p:
            try:
                b = p.chromium.launch(channel="msedge", headless=True)
            except Exception as e:
                self.skipTest("Edge headless indisponibil: %s" % type(e).__name__)
            try:
                pg = b.new_page()
                for nume, (html, asteptat) in HTML_COMPOZITOR.items():
                    pg.set_content("<!DOCTYPE html><html><body>" + html + "</body></html>")
                    self.assertEqual(pg.evaluate(cg.JS_BLOCAJ), asteptat, msg=nume)
                    self.assertEqual(cg.blocaj(pg), asteptat, msg=nume)
            finally:
                b.close()


if __name__ == "__main__":
    unittest.main(verbosity=2)
