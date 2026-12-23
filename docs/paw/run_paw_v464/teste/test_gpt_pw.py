# Teste pentru gpt_pw.py (canalul gpt, v4.6.9). Rulare:
#   python -I docs\paw\run_paw_v464\teste\test_gpt_pw.py
# Partea cu browser: Edge headless LOCAL (Playwright launch, profil temporar), fara CDP 9333 si fara retea: orice cerere e
# interceptata; https://chatgpt.com/ si /c/<uuid> primesc o pagina FALSA construita aici (forma din 23.12 sau cea veche), restul e
# abandonat. Nimic nu ajunge la ChatGPT. Daca Edge headless lipseste, testele de browser PICA (nu se sar): fara ele canalul nu e
# verificat. ASCII only.
import io, os, re, sys, json, shutil, tempfile, unittest, contextlib, importlib.util
from unittest import mock
from urllib.parse import urlparse

AICI = os.path.dirname(os.path.abspath(__file__))
spec = importlib.util.spec_from_file_location("gpt_pw", os.path.join(AICI, "..", "gpt_pw.py"))
gp = importlib.util.module_from_spec(spec)
spec.loader.exec_module(gp)

UUID = "6a1b2c3d-4e5f-4a6b-8c7d-0e1f2a3b4c5d"
UUID_VECHI = "0f0e0d0c-0b0a-4909-8807-060504030201"
MODEL = gp.MODEL_CERUT
# brief "ca in realitate": mai multe linii, linii goale, markdown, diacritice (prin chr, fara escape-uri in sursa), ~20 mii de caractere
DIACRITICE = "".join(map(chr, (0x103, 0xee, 0x219, 0x21b, 0xe2)))
BRIEF = ("# REVIEW (test)\n\nContext: " + DIACRITICE + " - linia 1\n- punct A\n- punct B\n\n```\ncod x = 1\n```\n"
         + "\n".join("Rand %04d: text de umplutura pentru lungime, cu cifre 12,5 si 1.000." % i for i in range(260)) + "\nFINAL")
PARTI = ["<p>VERDICT: GO</p>", "<p>Motiv: totul e in regula.</p>",
         "<p>You said:</p><p>ChatGPT said:</p>",          # paragrafe VIZIBILE cu textul titlurilor: nu sunt ture
         "<ul><li>punct 1</li><li>punct 2</li></ul>"]
# asteptat scris de mana dupa regulile innerText (rand gol intre paragrafe <p>, rand simplu intre <li>), nu din codul testat
RASPUNS = "VERDICT: GO\n\nMotiv: totul e in regula.\n\nYou said:\n\nChatGPT said:\n\npunct 1\npunct 2"

CSS = (".sr-only{position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip:rect(0,0,0,0);"
       "white-space:nowrap;border-width:0}")

PAGINA_NOUA = """<!DOCTYPE html><html><head><style>%(css)s</style></head><body>
<header><span>Titlu conversatie</span><button type="button">Share</button>%(model)s%(login)s</header>
<main><div id="fir"></div>
<form id="f" %(form_attr)s>%(atasament)s<div id="ed" class="ProseMirror" role="textbox" %(ed_attr)s>%(ciorna)s</div>
<button type="button" aria-label="Send" id="send">&uarr;</button>%(stop)s</form>
%(extra)s<div>ChatGPT can make mistakes. Check important info.</div></main>
<script>
const C = %(config)s;
const raport = (e) => { try { window.raport(e); } catch (x) {} };
const fir = document.getElementById('fir'), f = document.getElementById('f'), ed = document.getElementById('ed');
const send = document.getElementById('send');
if (C.redirect && location.pathname !== '/') history.replaceState({}, '', '/');
function tura(rol, continut) {
  const a = document.createElement('article');
  const h = document.createElement(rol === 'u' ? 'h5' : 'h6');
  h.className = 'sr-only'; h.textContent = rol === 'u' ? 'You said:' : 'ChatGPT said:';
  a.appendChild(h);
  const d = document.createElement('div');
  if (rol === 'u') { d.style.whiteSpace = 'pre-wrap'; d.textContent = continut; } else { d.innerHTML = continut; }
  a.appendChild(d);
  fir.appendChild(a);
  return d;
}
for (const [rol, t] of C.ture) tura(rol, t);
const vizSend = () => { send.style.display = (ed.innerText || '').trim() ? '' : 'none'; };
vizSend();
ed.addEventListener('input', () => {
  raport('input');
  if (C.trunchiaza && ed.innerText.length > C.trunchiaza) ed.textContent = ed.innerText.slice(0, C.trunchiaza);
  vizSend();
});
send.addEventListener('click', () => {
  raport('send_click');
  if (C.trimite === 'nimic') return;
  const txt = ed.innerText;
  tura('u', C.user_afisat || txt);
  ed.innerHTML = '<p><br></p>';
  if (location.pathname === '/') history.pushState({}, '', '/c/' + C.uuid);
  send.style.display = 'none';
  const stop = document.createElement('button');
  stop.type = 'button'; stop.setAttribute('aria-label', 'Stop'); stop.textContent = 'x';
  f.appendChild(stop);
  setTimeout(() => {
    const d = tura('a', '<div><button type="button">Thought for 3s</button></div><div class="markdown"></div>');
    const md = d.querySelector('.markdown');
    let k = 0;
    const pas = () => {
      k++;
      md.innerHTML = C.parti.slice(0, k).join('');
      if (k < C.parti.length) setTimeout(pas, 150);
      else if (!C.stop_mereu) { stop.remove(); }
    };
    pas();
  }, 200);
});
</script></body></html>"""

PAGINA_VECHE = """<!DOCTYPE html><html><body>
<header><button type="button" data-testid="model-switcher-dropdown-button" aria-label="Model selector, current model is 4o">ChatGPT 4o</button></header>
<main><div data-message-author-role="assistant">raspuns vechi</div>
<form><div id="prompt-textarea" contenteditable="true" class="ProseMirror"><p><br></p></div>
<button type="button" data-testid="send-button" aria-label="Send prompt">&uarr;</button></form></main>
<script>
const raport = (e) => { try { window.raport(e); } catch (x) {} };
document.querySelector('[data-testid=send-button]').addEventListener('click', () => raport('send_click'));
document.getElementById('prompt-textarea').addEventListener('input', () => raport('input'));
</script></body></html>"""


def pagina(sc, cale):
    if sc.get("veche"):
        return PAGINA_VECHE
    model = sc.get("model", MODEL)
    if model is None:
        m = ""
    else:
        cuv = model.split(" ")
        m = ('<button type="button" aria-label="Select ChatGPT model"><span>%s</span> <span>%s</span></button>'
             % (" ".join(cuv[:2]), " ".join(cuv[2:])))
    ro = sc.get("read_only")
    cfg = {"ture": sc.get("ture", []) if cale != "/" else [], "trunchiaza": sc.get("trunchiaza", 0),
           "trimite": sc.get("trimite", "ok"), "uuid": UUID, "parti": sc.get("parti", PARTI),
           "stop_mereu": sc.get("stop_mereu", False), "user_afisat": sc.get("user_afisat", ""), "redirect": sc.get("redirect", False)}
    return PAGINA_NOUA % {
        "css": CSS, "model": m,
        "login": '<button type="button">Log in</button>' if sc.get("login") else "",
        "form_attr": 'inert=""' if ro else "",
        "ed_attr": ('contenteditable="false" aria-label="This conversation is read-only."' if ro else 'contenteditable="true"'),
        "ciorna": sc.get("ciorna", "<p><br></p>"),
        "atasament": ('<div data-testid="composer-attachment"><img alt="" src="data:image/gif;base64,R0lGODlhAQABAAAAACw=">'
                      '<button type="button" aria-label="Remove file 1">x</button></div>') if sc.get("atasament") else "",
        "stop": '<button type="button" aria-label="Stop">x</button>' if sc.get("ocupat") else "",
        "extra": '<div contenteditable="true">document editabil</div>' if sc.get("doua_casete") else "",
        "config": json.dumps(cfg),
    }


class Browser(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        from playwright.sync_api import sync_playwright
        cls.pw = sync_playwright().start()
        try:
            cls.b = cls.pw.chromium.launch(channel="msedge", headless=True)
        except Exception:
            cls.pw.stop()
            raise
        cls.timpi = [mock.patch.object(gp, k, v) for k, v in
                     (("PAS_MS", 100), ("PAS_SCURT_MS", 100), ("PAGINA_S", 2), ("TEXT_S", 1), ("CONFIRMARE_S", 2))]
        for t in cls.timpi:
            t.start()

    @classmethod
    def tearDownClass(cls):
        for t in cls.timpi:
            t.stop()
        cls.b.close()
        cls.pw.stop()

    def setUp(self):
        self.sc = {}
        self.cereri, self.ev = [], []
        self.ctx = self.b.new_context()
        self.ctx.expose_binding("raport", lambda src, e: self.ev.append(e))
        self.ctx.route("**/*", self.ruta)

    def tearDown(self):
        self.ctx.close()

    def ruta(self, route):
        url = route.request.url
        self.cereri.append(url)
        u = urlparse(url)
        if u.scheme == "https" and u.hostname == "chatgpt.com" and (u.path == "/" or re.fullmatch(r"/c/[0-9a-f-]{36}", u.path)):
            route.fulfill(status=200, content_type="text/html; charset=utf-8", body=pagina(self.sc, u.path))
        else:
            route.abort()

    def trimite(self, tinta=gp.TINTA_NOU, text=BRIEF, maxs=20):
        buf = io.StringIO()
        with contextlib.redirect_stdout(buf):
            try:
                url = gp.ruleaza_trimite(self.ctx, text, maxs, tinta)
                return url, None, buf.getvalue()
            except gp.GptEroare as e:
                return None, e, buf.getvalue()

    def refuz_fara_trimitere(self, cod, contine=""):
        url, e, out = self.trimite()
        self.assertIsNotNone(e, out)
        self.assertEqual(e.cod, cod, (e.cod, e.detaliu, out))
        self.assertIn(contine, e.detaliu)
        self.assertNotIn("send_click", self.ev)                   # nimic n-a plecat
        self.assertNotIn("TRIMIS", out)
        self.assertEqual(self.ctx.pages, [])                       # tabul nou e inchis
        return e

    # --- DOM nou (23.12): drumul complet ---
    def test_dom_nou_chat_nou(self):
        url, e, out = self.trimite()
        self.assertIsNone(e, out)
        self.assertEqual(url, "https://chatgpt.com/c/" + UUID)
        self.assertEqual(self.ev.count("send_click"), 1)
        self.assertIn("GPT_MODEL: " + MODEL, out)
        r = out.split("=== RASPUNS", 1)[1].split("\n", 1)[1].rstrip("\n")
        self.assertEqual(r, RASPUNS)                                 # exact raspunsul, cu paragrafele "You said:" vizibile
        for strain in ("Rand 0001", "FINAL", "Share", "Titlu conversatie", "can make mistakes", "Thought for", "Astra"):
            self.assertNotIn(strain, r)
        self.assertNotIn("GPT_AVERTISMENT", out)
        self.assertEqual(self.ctx.pages, [])                         # complet -> tabul se inchide
        self.assertTrue(all(urlparse(c).hostname == "chatgpt.com" for c in self.cereri), self.cereri)

    def test_dom_nou_ciorna_veche_inlocuita(self):
        self.sc = {"ciorna": "<p>ciorna ramasa de la operator</p>"}
        url, e, out = self.trimite()
        self.assertIsNone(e, out)
        self.assertEqual(self.ev.count("send_click"), 1)

    def test_continuare_lucrare(self):
        self.sc = {"ture": [["u", "intrebarea 1"], ["a", "<p>raspuns vechi 1</p>"], ["u", "intrebarea 2"], ["a", "<p>raspuns vechi 2</p>"]]}
        tinta = "https://chatgpt.com/c/" + UUID_VECHI
        url, e, out = self.trimite(tinta=tinta)
        self.assertIsNone(e, out)
        self.assertEqual(url, tinta)                                  # aceeasi conversatie
        r = out.split("=== RASPUNS", 1)[1].split("\n", 1)[1].rstrip("\n")
        self.assertEqual(r, RASPUNS)
        self.assertNotIn("raspuns vechi", out)

    def test_text_afisat_diferit_e_doar_avertisment(self):
        self.sc = {"user_afisat": "text scurtat de pagina"}
        url, e, out = self.trimite()
        self.assertIsNone(e, out)
        self.assertIn("GPT_AVERTISMENT text_afisat_diferit", out)

    # --- refuzuri INAINTE de orice trimitere ---
    def test_dom_vechi(self):
        self.sc = {"veche": True}
        self.refuz_fara_trimitere("dom_vechi")
        self.assertNotIn("input", self.ev)                           # nici macar scris in caseta

    def test_model_gresit_efort(self):
        self.sc = {"model": "6.3 Astra High"}
        self.refuz_fara_trimitere("model_gresit", 'afisat: "6.3 Astra High"')
        self.assertNotIn("input", self.ev)

    def test_model_gresit_alt_model(self):
        self.sc = {"model": "6.2 Astra Extra High"}
        self.refuz_fara_trimitere("model_gresit")

    def test_model_cu_sufix(self):
        self.sc = {"model": "6.3 Astra Extra High Pro"}
        self.refuz_fara_trimitere("model_gresit")

    def test_fara_buton_model(self):
        self.sc = {"model": None}
        self.refuz_fara_trimitere("model_gresit", "vizibile: 0")

    def test_caseta_trunchiata(self):
        self.sc = {"trunchiaza": 1000}
        self.refuz_fara_trimitere("text_neintrat", "prima diferenta la")
        self.assertIn("input", self.ev)

    def test_login_cerut(self):
        self.sc = {"login": True, "model": None}
        self.refuz_fara_trimitere("login_cerut")
        self.assertNotIn("input", self.ev)

    def test_atasament_in_caseta(self):
        self.sc = {"atasament": True}
        self.refuz_fara_trimitere("ciorna_cu_atasamente")
        self.assertNotIn("input", self.ev)

    def test_conversatie_read_only(self):
        self.sc = {"read_only": True}
        self.refuz_fara_trimitere("conversatie_blocata", "read_only")

    def test_doua_casete(self):
        self.sc = {"doua_casete": True}
        self.refuz_fara_trimitere("editor_multiplu")

    def test_chatgpt_ocupat(self):
        self.sc = {"ocupat": True}
        self.refuz_fara_trimitere("gpt_ocupat")

    def test_poarta_atomica_prinde_schimbarea_de_dupa_verificare(self):
        # dupa ULTIMA verificare din Python, cineva schimba caseta: poarta din JS_TRIMITE (aceeasi functie refuz) refuza, nimic nu pleaca
        orig = gp.verifica
        stare = {"n": 0}

        def verifica_si_strica(pg, a):
            s, r = orig(pg, a)
            if a["faza"] == "trimite" and not r and stare["n"] == 0:
                stare["n"] = 1
                pg.evaluate("() => { const p = document.createElement('p'); p.textContent = 'ADAOS'; document.getElementById('ed').appendChild(p); }")
            return s, r
        with mock.patch.object(gp, "verifica", verifica_si_strica):
            self.refuz_fara_trimitere("text_neintrat")
        self.assertEqual(stare["n"], 1)

    # --- dupa Send ---
    def test_trimitere_neconfirmata_e_incerta_si_nu_se_retrimite(self):
        self.sc = {"trimite": "nimic"}
        url, e, out = self.trimite()
        self.assertEqual(e.cod, "trimitere_incerta", out)
        self.assertEqual(self.ev.count("send_click"), 1)              # un singur click, fara reincercare
        self.assertIn("GPT_TAB_PASTRAT", out)
        self.assertEqual(len(self.ctx.pages), 1)                     # tabul ramane pentru om

    def test_raspuns_neterminat_timeout(self):
        self.sc = {"stop_mereu": True}
        url, e, out = self.trimite(maxs=3)
        self.assertEqual(e.cod, "timeout_raspuns", out)
        self.assertEqual(self.ev.count("send_click"), 1)
        self.assertEqual(len(self.ctx.pages), 1)

    def test_conversatie_disparuta_la_continuare(self):
        # tinta valida, dar pagina ajunge in alta parte (redirect simulat prin url-ul paginii) -> refuz inainte de scriere
        self.sc = {}
        orig = self.ruta

        def ruta_redirect(route):
            u = urlparse(route.request.url)
            if u.path.startswith("/c/"):
                route.fulfill(status=302, headers={"Location": "https://chatgpt.com/"})
            else:
                orig(route)
        self.ctx.unroute("**/*")
        self.ctx.route("**/*", ruta_redirect)
        url, e, out = self.trimite(tinta="https://chatgpt.com/c/" + UUID_VECHI)
        self.assertEqual(e.cod, "url_invalid", out)
        self.assertNotIn("send_click", self.ev)
        self.assertNotIn("input", self.ev)

    def test_conversatie_disparuta_redirect_in_pagina(self):
        # aplicatia web muta singura pagina pe chatul nou (history.replaceState), cu o caseta perfect utilizabila: tot refuz
        self.sc = {"redirect": True}
        url, e, out = self.trimite(tinta="https://chatgpt.com/c/" + UUID_VECHI)
        self.assertEqual(e.cod, "url_invalid", out)
        self.assertNotIn("send_click", self.ev)
        self.assertNotIn("input", self.ev)
        self.assertEqual(self.ctx.pages, [])


class FaraBrowser(unittest.TestCase):
    def test_normalizeaza(self):
        self.assertEqual(gp.normalizeaza(" a\r\n\n b\t\fc  "), "a b c")
        self.assertEqual(gp.normalizeaza("a" + chr(0xa0) + "b"), "a" + chr(0xa0) + "b")   # NBSP nu e spatiu alb HTML
        self.assertEqual(gp.normalizeaza("a" + chr(0x200b) + "b"), "a" + chr(0x200b) + "b")

    def test_tinte(self):
        self.assertTrue(gp.tinta_valida("https://chatgpt.com/"))
        self.assertTrue(gp.tinta_valida("https://chatgpt.com/c/" + UUID))
        for t in ("https://chatgpt.com", "http://chatgpt.com/", "https://chatgpt.com/c/" + UUID.upper(), "https://chatgpt.com/c/x",
                  "https://chatgpt.com/g/g-abc/c/" + UUID, "https://chatgpt.com.evil/c/" + UUID, "https://chatgpt.com/c/" + UUID + "/",
                  "https://chatgpt.com/c/" + UUID + "?x=1", "", None):
            self.assertFalse(gp.tinta_valida(t), t)

    def test_url_final(self):
        nou = "https://chatgpt.com/c/" + UUID
        self.assertEqual(gp.url_final(nou, gp.TINTA_NOU), nou)
        self.assertEqual(gp.url_final(nou, nou), nou)
        for real, tinta in (("https://chatgpt.com/", gp.TINTA_NOU), (nou, "https://chatgpt.com/c/" + UUID_VECHI), (nou + "#x", gp.TINTA_NOU)):
            with self.assertRaises(gp.GptEroare) as c:
                gp.url_final(real, tinta)
            self.assertEqual(c.exception.cod, "url_invalid")

    def test_curata_raspuns(self):
        self.assertEqual(gp.curata_raspuns("Thought for 12s\nVERDICT: GO"), "VERDICT: GO")
        self.assertEqual(gp.curata_raspuns("Thought for 1m 5s\n\nA"), "A")
        self.assertEqual(gp.curata_raspuns("VERDICT: GO\nThought for 12s"), "VERDICT: GO\nThought for 12s")   # doar prima linie
        self.assertEqual(gp.curata_raspuns("Thought for the day: x"), "Thought for the day: x")
        self.assertEqual(gp.curata_raspuns(None), "")

    def test_brief(self):
        d = tempfile.mkdtemp()
        try:
            rad = os.path.join(d, "brief")
            os.makedirs(rad)
            p = os.path.join(rad, "b.md")
            with open(p, "w", encoding="utf-8") as f:
                f.write("\ufeff  continut  \n")
            self.assertEqual(gp.citeste_brief(p, [rad]), "continut")
            for nume, cont, motiv in (("g.md", "  \n", "gol"), ("t.txt", "x", "nu e .md"), ("m.md", "x" * (gp.MAX_CAR + 1), "peste")):
                q = os.path.join(rad, nume)
                with open(q, "w", encoding="utf-8") as f:
                    f.write(cont)
                with self.assertRaises(gp.GptEroare) as c:
                    gp.citeste_brief(q, [rad])
                self.assertIn(motiv, c.exception.detaliu)
            with self.assertRaises(gp.GptEroare) as c:
                gp.citeste_brief(p, [os.path.join(d, "alta")])
            self.assertIn("in afara radacinilor", c.exception.detaliu)
        finally:
            shutil.rmtree(d, ignore_errors=True)

    @staticmethod
    def stari(*lista):
        it = iter(lista)
        ultim = [None]

        def citeste():
            try:
                ultim[0] = next(it)
            except StopIteration:
                pass
            return ultim[0]
        return citeste

    @staticmethod
    def ceas():
        t = [0.0]

        def asteapta(ms):
            t[0] += ms / 1000.0
        return (lambda: t[0]), asteapta

    def s(self, user_n=1, asist_n=1, rol="a", rasp="x", stop=0):
        return {"user_n": user_n, "asist_n": asist_n, "ultim_rol": rol, "raspuns": rasp, "stop_n": stop}

    def test_asteapta_raspuns_complet(self):
        ceas, asteapta = self.ceas()
        sec = [self.s(1, 0, "u", None, 1), self.s(1, 1, "a", "Thought for 2s\nVER", 1), self.s(rasp="Thought for 2s\nVERDICT", stop=1)] + \
              [self.s(rasp="Thought for 2s\nVERDICT: GO", stop=1)] * 3 + [self.s(rasp="Thought for 2s\nVERDICT: GO")] * 5
        r, complet = gp.asteapta_raspuns(self.stari(*sec), asteapta, 0, 600, ceas)
        self.assertTrue(complet)
        self.assertEqual(r, "VERDICT: GO")

    def test_asteapta_raspuns_cu_stop_nu_e_gata(self):
        ceas, asteapta = self.ceas()
        r, complet = gp.asteapta_raspuns(self.stari(self.s(rasp="A", stop=1)), asteapta, 0, 60, ceas)
        self.assertFalse(complet)
        self.assertEqual(r, "A")

    def test_asteapta_raspuns_ignora_raspunsul_vechi(self):
        # inainte de trimitere existau 2 raspunsuri; cat timp nu apare al treilea (ultima tura e a noastra), nimic nu e "gata"
        ceas, asteapta = self.ceas()
        r, complet = gp.asteapta_raspuns(self.stari(self.s(3, 2, "u", None), self.s(3, 2, "a", "vechi")), asteapta, 2, 60, ceas)
        self.assertFalse(complet)
        self.assertEqual(r, "")

    def test_confirmare(self):
        ceas, asteapta = self.ceas()
        s = gp.confirma_trimiterea(self.stari(self.s(0, 0), self.s(1, 0)), asteapta, 0, 30, ceas)
        self.assertEqual(s["user_n"], 1)
        for sec, motiv in (((self.s(0, 0),), "nicio tura noua"), ((self.s(0, 0), self.s(2, 0)), "2 ture noi")):
            ceas, asteapta = self.ceas()
            with self.assertRaises(gp.GptEroare) as c:
                gp.confirma_trimiterea(self.stari(*sec), asteapta, 0, 30, ceas)
            self.assertEqual(c.exception.cod, "trimitere_incerta")
            self.assertIn(motiv, c.exception.detaliu)

    def test_main_argumente(self):
        for argv, cod in ((["x", "sterge"], "comanda_necunoscuta"), (["x", "trimite"], "brief_invalid")):
            with self.assertRaises(gp.GptEroare) as c:
                gp.main(argv)
            self.assertEqual(c.exception.cod, cod)
        d = os.path.realpath(tempfile.mkdtemp())          # calea lunga (fara 8.3), ca realpath din citeste_brief
        try:
            p = os.path.join(d, "b.md")
            with open(p, "w", encoding="utf-8") as f:
                f.write("x")
            with mock.patch.object(gp, "BRIEF_ROOTS", [d]):
                for argv, cod in ((["x", "trimite", p, "abc"], "brief_invalid"),
                                  (["x", "trimite", p, "60", "https://chatgpt.com/c/zz"], "url_invalid"),
                                  (["x", "trimite", p, "60", "https://evil.example/"], "url_invalid")):
                    with self.assertRaises(gp.GptEroare) as c:
                        gp.main(argv)
                    self.assertEqual(c.exception.cod, cod, argv)
        finally:
            shutil.rmtree(d, ignore_errors=True)

    def test_o_singura_definitie_a_regulilor(self):
        src = open(os.path.join(AICI, "..", "gpt_pw.py"), encoding="ascii").read()
        self.assertEqual(src.count("const refuz = "), 1)
        self.assertIn("const r = refuz(s, a);\nif (r) return { r: r, trimis: false };\nel.send.click();", gp.JS_TRIMITE)
        self.assertEqual(gp.JS_TRIMITE.count(".click()"), 1)
        for js in (gp.JS_STARE, gp.JS_VERIFICA):                   # citirile nu scriu si nu apasa nimic
            for interzis in (".click(", "execCommand", ".focus(", "dispatchEvent", "innerHTML =", "textContent =", "setAttribute"):
                self.assertNotIn(interzis, js)


if __name__ == "__main__":
    unittest.main(verbosity=2)
