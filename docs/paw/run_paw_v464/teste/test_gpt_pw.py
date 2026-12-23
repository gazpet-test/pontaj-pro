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
MODEL = "6.3 Astra Extra High"            # valoarea contractuala din decizia owner-ului, scrisa aici (nu luata din cod)
# brief "ca in realitate": mai multe linii, linii goale, markdown, diacritice (prin chr, fara escape-uri in sursa), ~20 mii de caractere
DIACRITICE = "".join(map(chr, (0x103, 0xee, 0x219, 0x21b, 0xe2)))
BRIEF = ("# REVIEW (test)\n\nContext: " + DIACRITICE + " - linia 1\n- punct A\n- punct B\n\n```\ncod x = 1\n```\n"
         + "\n".join("Rand %04d: text de umplutura pentru lungime, cu cifre 12,5 si 1.000." % i for i in range(260)) + "\nFINAL")
PARTI = ["<p>VERDICT: GO</p>", "<p>Motiv: totul e in regula.</p>",
         "<p>You said:</p><p>ChatGPT said:</p>",          # paragrafe VIZIBILE cu textul titlurilor: nu sunt ture
         "<ul><li>punct 1</li><li>punct 2</li></ul>"]
# asteptat scris de mana dupa regulile innerText (rand gol intre paragrafe <p>, rand simplu intre <li>), nu din codul testat
RASPUNS = "VERDICT: GO\n\nMotiv: totul e in regula.\n\nYou said:\n\nChatGPT said:\n\npunct 1\npunct 2"

# forma canonica: asteptari scrise de mana (randuri goale si spatii de la capat ignorate; indentarea / spatiile interioare / NBSP /
# ordinea randurilor pastrate). Aceeasi tabela verifica si paritatea JS `canon` <-> Python `canonic`.
CANON = [
    ("a\n\n\nb", "a\nb"),
    ("a  \t\nb\t", "a\nb"),
    ("\r\n  x\r\n\ty  z\r", "  x\n\ty  z"),
    ("def f():\n    return 1", "def f():\n    return 1"),
    ("def f(): return 1", "def f(): return 1"),
    ("a" + chr(0xa0) + "\nb", "a" + chr(0xa0) + "\nb"),
    ("  \n \t \n", ""),
    ("x\fy\n\f", "x\fy\n\f"),
    ("", ""),
]

SVG = '<svg width="16" height="16"><path d="M0 0h16v16H0z"></path></svg>'
GIF = "data:image/gif;base64,R0lGODlhAQABAAAAACw="
CSS = (".sr-only{position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip:rect(0,0,0,0);"
       "white-space:nowrap;border-width:0}")

PAGINA_NOUA = """<!DOCTYPE html><html><head><style>%(css)s</style></head><body>
<header><span>Titlu conversatie</span><button type="button">Share</button>%(model)s%(login)s</header>
<main><div id="fir"></div>
<form id="f" %(form_attr)s>%(atasament)s<div id="ed" class="ProseMirror" role="textbox" style="white-space:pre-wrap" %(ed_attr)s>%(ciorna)s</div>
<button type="button" aria-label="Send" id="send">%(svg_send)s</button>%(stop)s%(fisier)s</form>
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
  if (rol === 'u' && C.img_in_articol) {   // atasamentul mesajului IN AFARA blocului de text (titlu + mesaj intr-un div propriu)
    const w = document.createElement('div');
    a.insertBefore(w, h); w.appendChild(h); w.appendChild(d);
    a.insertAdjacentHTML('beforeend', '<img alt="" src="data:image/gif;base64,R0lGODlhAQABAAAAACw=">');
  }
  // r15: semnul chiar pe containerul turei mari (pe chat nou, pana la raspuns, firul contine doar tura noastra), nimic in urmasi
  if (rol === 'u' && C.semn_pe_tura) fir.setAttribute('data-testid', 'attachment');
  if (rol === 'u' && C.img_umbra_in_articol) {   // r14: imaginea intr-un shadow root deschis al unui element din tura
    const g = document.createElement('div');
    a.appendChild(g);
    g.attachShadow({ mode: 'open' }).innerHTML = '<img alt="" src="data:image/gif;base64,R0lGODlhAQABAAAAACw=">';
  }
  if (rol === 'u') {
    // mesajul nostru: bara cu butoane text (Copy / Edit message) in aceeasi tura; un mesaj lung poate fi afisat restrans
    const bara = document.createElement('div');
    bara.innerHTML = '<button type="button">Copy</button><button type="button">Edit message</button>';
    a.appendChild(bara);
    if (C.restrans && continut.length > 400) {
      d.textContent = continut.slice(0, 400);
      const b = document.createElement('button');
      b.type = 'button'; b.textContent = 'Show more';
      b.addEventListener('click', () => { raport('extinde'); d.textContent = continut; b.textContent = 'Show less'; });
      a.appendChild(b);
    }
  }
  fir.appendChild(a);
  return d;
}
for (const [rol, t] of C.ture) tura(rol, t);
if (C.slot_manual) {
  const h = document.createElement('div');
  h.innerHTML = '<span>Fara fisier</span><span>contract.pdf</span>';
  f.appendChild(h);
  const r = h.attachShadow({ mode: 'open', slotAssignment: 'manual' });
  r.innerHTML = '<slot></slot>';
  r.querySelector('slot').assign(h.firstChild);
}
if (C.card_la_focus) ed.addEventListener('focus', () => {
  if (!ed.querySelector('[data-file-id]')) ed.insertAdjacentHTML('beforeend', '<p><span data-file-id="uploaded-123">contract.pdf</span></p>');
});
if (C.reflectie) {
  const d = document.createElement('div');
  d.innerHTML = '<span>Fara fisier</span><span>contract.pdf</span><div></div>';
  f.appendChild(d);
  d.lastChild.ariaLabelledByElements = [d.children[1]];
}
if (C.reflectie_ns) {        // r11: atribut cu namespace si acelasi nume, pus inaintea celui real (gol, creat de setter)
  const d = document.createElement('div');
  d.innerHTML = '<span>Fara fisier</span><span>contract.pdf</span><div></div>';
  f.appendChild(d);
  d.lastChild.setAttributeNS('urn:paw:test', 'aria-labelledby', 'masca');
  d.lastChild.ariaLabelledByElements = [d.children[1]];
}
if (C.umbra_atas) {          // r14: canvas / iframe gol intr-un shadow root deschis IMBRICAT din formular
  const g = document.createElement('div');
  f.appendChild(g);
  const r1 = g.attachShadow({ mode: 'open' });
  r1.innerHTML = '<div></div>';
  r1.firstChild.attachShadow({ mode: 'open' }).innerHTML = C.umbra_atas;
}
// r11: handlerul `input` al stergerii reconstruieste sincron caseta (card / alt text) si selecteaza tot continutul
if (C.la_stergere) ed.addEventListener('input', (e) => {
  if (C.la_stergere_pus || !/^delete/.test(e.inputType)) return;
  C.la_stergere_pus = 1;
  ed.innerHTML = C.la_stergere;
  const r = document.createRange(); r.selectNodeContents(ed);
  const s = window.getSelection(); s.removeAllRanges(); s.addRange(r);
});
if (C.umbra_caseta) ed.attachShadow({ mode: 'open' }).innerHTML = '<slot></slot><input type="hidden">';
const vizSend = () => { send.style.display = (ed.innerText || '').trim() ? '' : 'none'; };
vizSend();
ed.addEventListener('input', () => {
  raport('input');
  const unRand = (t) => { const q = document.createElement('p'); q.textContent = t; ed.replaceChildren(q); };
  if (C.trunchiaza && ed.innerText.length > C.trunchiaza) unRand(ed.innerText.slice(0, C.trunchiaza));
  if (C.aplatizeaza) unRand(ed.innerText.replace(/\\n+/g, ' '));
  if (C.ascuns && !C.ascuns_pus) { C.ascuns_pus = 1; ed.insertAdjacentHTML('beforeend', '<p>ADAOS ASCUNS</p>'); }
  if (C.pastila_editor && !ed.querySelector('[contenteditable=false]')) ed.insertAdjacentHTML('afterbegin', '<span contenteditable="false">Coder</span>');
  if (C.editor_card) ed.setAttribute('data-file-id', 'uploaded-123');      // r6: atasamentul pe radacina casetei, dupa scriere
  if (C.atr_in_caseta && !ed.querySelector('[data-file-id]')) ed.insertAdjacentHTML('beforeend', '<span data-file-id="uploaded-123"></span>');
  if (C.clasa_in_caseta && !ed.querySelector('.uploaded-file-123')) ed.insertAdjacentHTML('beforeend', '<span class="uploaded-file-123"></span>');
  if (C.span_in_rand && ed.firstElementChild && !ed.querySelector('span')) ed.firstElementChild.appendChild(document.createElement('span'));
  if (C.umbra_rand && ed.firstElementChild && !ed.firstElementChild.shadowRoot) {
    ed.firstElementChild.attachShadow({ mode: 'open' }).innerHTML = '<slot></slot><input type="hidden">';
  }
  vizSend();
});
send.addEventListener('click', () => {
  raport('send_click');
  if (C.trimite === 'nimic') return;
  const txt = ed.innerText;
  tura('u', C.user_afisat || txt);
  if (C.panou_vecin) {                  // panou vecin mesajului (in afara turei lui), cu propriul "Show more"
    const p = document.createElement('div');
    p.innerHTML = '<p>Sugestii</p><button type="button">Show more</button>';
    p.querySelector('button').addEventListener('click', () => raport('panou'));
    fir.appendChild(p);
  }
  ed.innerHTML = '<p><br></p>';
  if (location.pathname === '/') history.pushState({}, '', '/c/' + C.uuid);
  send.style.display = 'none';
  const stop = document.createElement('button');
  stop.type = 'button'; stop.setAttribute('aria-label', 'Stop'); stop.innerHTML = C.svg;
  f.appendChild(stop);
  setTimeout(() => {
    // tura raspunsului: antetul rationamentului (buton), continutul si bara de unelte cu butoane TEXT (Copy / Good response / Retry)
    const d = tura('a', '<div><button type="button">Thought for 3s</button></div><div class="markdown"></div>' +
      '<div><button type="button">Copy</button><button type="button">Good response</button><button type="button">Retry</button></div>');
    const md = d.querySelector('.markdown');
    let k = 0;
    const pas = () => {
      k++;
      md.innerHTML = C.parti.slice(0, k).join('');
      if (C.login_dupa) {                 // sesiunea expira dupa prima bucata: apare "Log in", Stop dispare, textul ramane
        document.querySelector('header').insertAdjacentHTML('beforeend', '<button type="button">Log in</button>');
        stop.remove();
        return;
      }
      if (k < C.parti.length) setTimeout(pas, 150);
      else {
        if (!C.stop_mereu) stop.remove();
        if (C.alta_conv) history.replaceState({}, '', '/c/' + C.alta_conv);
      }
    };
    pas();
  }, C.intarziere);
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
           "stop_mereu": sc.get("stop_mereu", False), "user_afisat": sc.get("user_afisat", ""), "redirect": sc.get("redirect", False),
           "restrans": sc.get("restrans", False), "aplatizeaza": sc.get("aplatizeaza", False), "ascuns": sc.get("ascuns", False),
           "pastila_editor": sc.get("pastila_editor", False), "login_dupa": sc.get("login_dupa", False),
           "alta_conv": UUID_VECHI if sc.get("alta_conv") else "", "svg": SVG, "intarziere": sc.get("intarziere", 200),
           "panou_vecin": sc.get("panou_vecin", False), "img_in_articol": sc.get("img_in_articol", False),
           "editor_card": sc.get("editor_card", False), "atr_in_caseta": sc.get("atr_in_caseta", False),
           "clasa_in_caseta": sc.get("clasa_in_caseta", False), "span_in_rand": sc.get("span_in_rand", False),
           "umbra_rand": sc.get("umbra_rand", False), "umbra_caseta": sc.get("umbra_caseta", False),
           "slot_manual": sc.get("slot_manual", False), "card_la_focus": sc.get("card_la_focus", False),
           "reflectie": sc.get("reflectie", False), "reflectie_ns": sc.get("reflectie_ns", False),
           "la_stergere": sc.get("la_stergere", ""), "umbra_atas": sc.get("umbra_atas", ""),
           "img_umbra_in_articol": sc.get("img_umbra_in_articol", False), "semn_pe_tura": sc.get("semn_pe_tura", False)}
    forma = {"card": ('<div class="card"><svg width="16" height="16"><rect width="16" height="16"></rect></svg><span>contract.pdf</span>'
                      '<button type="button" aria-label="Delete file">x</button></div>'),
             "pastila": '<span class="pill">Coder: Websites, Apps &amp; Agents</span>',
             "buton": '<button type="button" aria-label="Add files and more">+</button>',
             # r3 (Jakarinos r2 P1-2): cardul ascuns dupa upload, text fara dreptunghi propriu, continut strain intr-un buton permis
             "card_ascuns": ('<div class="card" style="display:none"><svg width="16" height="16"><rect width="16" height="16"></rect>'
                             '</svg><span>contract.pdf</span><button type="button" aria-label="Delete file">x</button></div>'),
             "contents": '<span style="display:contents">contract.pdf</span>',
             "stop_cu_text": '<button type="button" aria-label="Stop" style="display:none"><span>contract.pdf</span></button>',
             # r4 (Jakarinos r3 P1-1): continut purtat prin atribute / CSS, fara nod text, control, svg sau imagine
             "card_css": ('<style>.file-card::before { content: attr(aria-label); }</style>'
                          '<div class="file-card" data-file-id="uploaded-123" aria-label="contract.pdf"></div>'),
             "doar_pseudo": '<style>.chip::after { content: "contract.pdf"; }</style><div class="chip"></div>',
             "doar_date": '<div data-file-id="uploaded-123"></div>',
             "element_propriu": '<file-chip></file-chip>',
             "masca": '<div style="width:16px;height:16px;-webkit-mask-image:url(data:image/gif;base64,R0lGODlhAQABAAAAACw=)"></div>',
             # r5 (Jakarinos r4 P1-1): miniatura pe ::before cu content "" (fixtura exacta din verdict)
             "pseudo_fundal": ('<style>.file-card::before { content: ""; display: block; width: 64px; height: 64px; '
                               'background-image: url("data:image/gif;base64,R0lGODlhAQABAAAAACw="); }</style><div class="file-card"></div>'),
             # r5 (P1-2): atasamentul pe radacina formularului (atribute + ::before); vezi form_attr mai jos
             "pe_radacina": '<style>form.file-card::before { content: attr(aria-label); }</style>',
             "div_id": '<div id="uploaded-123" class="file-card"></div>',
             "desen_css": '<div class="doc" style="width:20px;height:26px;border:1px solid #000;box-shadow:2px 2px #888"></div>',
             "fundal": '<div style="width:16px;height:16px;background-image:url(data:image/gif;base64,R0lGODlhAQABAAAAACw=)"></div>'}
    return PAGINA_NOUA % {
        "css": CSS + sc.get("css", ""), "model": m, "svg": SVG,
        "svg_send": sc.get("svg_send", SVG),
        "fisier": sc.get("fisier", '<input type="file" hidden>'),
        "login": '<button type="button">Log in</button>' if sc.get("login") else "",
        "form_attr": 'inert=""' if ro else ('class="file-card" data-file-id="uploaded-123" aria-label="contract.pdf"'
                                             if sc.get("forma") == "pe_radacina" else ""),
        "ed_attr": ('contenteditable="false" aria-label="This conversation is read-only."' if ro else 'contenteditable="true"'),
        "ciorna": sc.get("ciorna", "<p><br></p>"),
        "atasament": ('<div data-testid="composer-attachment"><img alt="" src="data:image/gif;base64,R0lGODlhAQABAAAAACw=">'
                      '<button type="button" aria-label="Remove file 1">x</button></div>') if sc.get("atasament") else forma.get(sc.get("forma"), ""),
        "stop": '<button type="button" aria-label="Stop">' + SVG + '</button>' if sc.get("ocupat") else "",
        "extra": '<div contenteditable="true">document editabil</div>' if sc.get("doua_casete") else "",
        "config": json.dumps(cfg),
    }


# scrierea "de mana" a calibrarii (pasul 0 al operatorului): selectie + insertText, fara poarta canalului
SCRIE_DE_MANA = """(t) => { const ed = document.getElementById('ed'); ed.focus(); const r = document.createRange();
  r.selectNodeContents(ed); const s = window.getSelection(); s.removeAllRanges(); s.addRange(r);
  document.execCommand('delete', false); document.execCommand('insertText', false, t); }"""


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
        cls.amprente, cls.linii = cls.calibreaza()
        cls.timpi = [mock.patch.object(gp, k, v) for k, v in
                     (("PAS_MS", 100), ("PAS_SCURT_MS", 100), ("PAGINA_S", 2), ("TEXT_S", 1), ("CONFIRMARE_S", 2),
                      ("AMPRENTE_FORM", cls.amprente), ("LINII_CASETA", cls.linii))]
        for t in cls.timpi:
            t.start()

    @classmethod
    def calibreaza(cls):
        # ca pasul 0 al RUNBOOK-ului: `stare` pe pagina (falsa) implicita, cu caseta goala si cu un text scris, pe chat nou si pe o
        # conversatie; amprentele rezultate sunt "calibrarea" paginii false. Formatul amprentei e fixat separat, scris de mana.
        ctx = cls.b.new_context()
        rez, el, sc = [], set(), {"ture": [["u", "x"], ["a", "<p>y</p>"]]}
        ctx.route("**/*", lambda r: r.fulfill(status=200, content_type="text/html; charset=utf-8",
                                              body=pagina(sc, urlparse(r.request.url).path))
                  if urlparse(r.request.url).hostname == "chatgpt.com" else r.abort())
        try:
            for ciorna in ("<p><br></p>", "<p>scris de mana, netrimis</p>"):      # caseta goala / cu o ciorna a operatorului
                sc["ciorna"] = ciorna
                for url in ("https://chatgpt.com/", "https://chatgpt.com/c/" + UUID_VECHI):
                    pg = ctx.new_page()
                    pg.goto(url)
                    pg.wait_for_selector("#ed")
                    st0 = pg.evaluate(gp.JS_STARE, MODEL)
                    rez.append(st0["amprenta"])
                    el.update(st0["linii_caseta"])
                    # si dupa ce scriem noi: mai multe randuri, un rand gol, un rand indentat (ca textul lipit de mana)
                    pg.evaluate(SCRIE_DE_MANA, "calibrare\n\nrandul 2\n    indentat")
                    pg.wait_for_timeout(200)
                    st = pg.evaluate(gp.JS_STARE, MODEL)
                    rez.append(st["amprenta"])
                    el.update(st["linii_caseta"])
                    pg.close()
        finally:
            ctx.close()
        assert all(rez) and el, "calibrarea paginii false: amprenta / elementele casetei goale"
        return sorted(set(rez)), sorted(el)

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
        for strain in ("Rand 0001", "FINAL", "Share", "Titlu conversatie", "can make mistakes", "Thought for", "Astra",
                       "Copy", "Good response", "Retry", "Edit message"):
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

    def test_text_afisat_diferit_e_trimitere_incerta(self):
        # r2 (Jakarinos r1 P1-4): tura noua nu arata brief-ul -> a plecat altceva sau nu se poate verifica: incert, fara retrimitere
        self.sc = {"user_afisat": "text scurtat de pagina"}
        url, e, out = self.trimite()
        self.assertEqual(e.cod, "trimitere_incerta", out)
        self.assertIn("mesajul afisat difera de brief", e.detaliu)
        self.assertEqual(self.ev.count("send_click"), 1)
        self.assertNotIn("=== RASPUNS", out)
        self.assertIn("GPT_TAB_PASTRAT", out)
        self.assertEqual(len(self.ctx.pages), 1)

    def test_mesaj_restrans_se_extinde_si_se_verifica(self):
        # mesajul nostru lung e afisat restrans (400 car. + "Show more"): se apasa o data "Show more", apoi textul intreg = brief-ul
        self.sc = {"restrans": True}
        url, e, out = self.trimite()
        self.assertIsNone(e, out)
        self.assertEqual(self.ev.count("extinde"), 1)
        self.assertEqual(self.ev.count("send_click"), 1)

    def test_brief_cu_indentare_trece(self):
        # structura semnificativa (indentare, spatii interioare, randuri) se pastreaza in caseta pre-wrap -> trimis
        cod = "def f(x):\n    if x:\n        return  x\n    return 0"
        url, e, out = self.trimite(text="Verifica:\n\n" + cod)
        self.assertIsNone(e, out)

    def test_caseta_aplatizata_refuzata(self):
        # r2 (P1-4): editorul uneste randurile (cod / YAML aplatizat) -> aceleasi cuvinte, alt sens -> refuz, nimic trimis
        self.sc = {"aplatizeaza": True}
        cod = "def f(x):\n    if x:\n        return  x\n    return 0"
        url, e, out = self.trimite(text="Verifica:\n\n" + cod)
        self.assertEqual(e.cod, "text_neintrat", out)
        self.assertNotIn("send_click", self.ev)

    def test_text_ascuns_in_caseta_refuzat(self):
        # un paragraf obisnuit (element calibrat), ascuns din foaia de stil: trece de verificarea structurii, il prinde textul intreg
        self.sc = {"ascuns": True, "css": "#ed > p:last-child:not(:first-child) { display: none; }"}
        e = self.refuz_fara_trimitere("text_neintrat", "ascuns")
        self.assertIn("input", self.ev)

    def test_pastila_in_caseta_refuzata(self):
        self.sc = {"pastila_editor": True}
        self.refuz_fara_trimitere("editor_continut_necunoscut", "span")

    def test_pastila_in_ciorna_refuzata_inainte_de_scriere(self):
        # o "pastila" needitabila deja in caseta: refuz INAINTE de orice scriere, din verificarea pe taguri / editabil - si cand forma
        # randului ei ar fi calibrata (se adauga la calibrare)
        self.sc = {"ciorna": '<p><span contenteditable="false">Coder</span></p>'}
        pg = self.ctx.new_page()
        pg.goto("https://chatgpt.com/")
        pg.wait_for_selector("#ed")
        linii = pg.evaluate(gp.JS_STARE, MODEL)["linii_caseta"]
        pg.close()
        with mock.patch.object(gp, "LINII_CASETA", self.linii + linii):
            e = self.refuz_fara_trimitere("editor_continut_necunoscut", "in caseta: span")
        self.assertNotIn("input", self.ev)

    def test_card_de_fisier_necunoscut_refuzat(self):
        # r2 (P1-3): card de fisier fara semnele stiute (div + svg + "Delete file", fara data-testid / img / input cu fisiere)
        self.sc = {"forma": "card"}
        e = self.refuz_fara_trimitere("forma_necunoscuta")
        for x in ('div class="card"', '#text "contract.pdf"', 'aria-label="Delete file"'):
            self.assertIn(x, e.detaliu)
        self.assertNotIn("input", self.ev)

    def test_pastila_in_formular_refuzata(self):
        self.sc = {"forma": "pastila"}
        e = self.refuz_fara_trimitere("forma_necunoscuta", '#text "Coder: Websites, Apps & Agents"')

    def test_buton_necalibrat_in_formular_refuzat(self):
        # un buton nevazut inca pe pagina reala (chiar daca pare inofensiv) = refuz pana la calibrare
        self.sc = {"forma": "buton"}
        self.refuz_fara_trimitere("forma_necunoscuta", 'aria-label="Add files and more"')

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

    def schimba_url_dupa_verificare(self, cale):
        orig = gp.verifica
        stare = {"n": 0}

        def verifica_si_muta(pg, a):
            s, r = orig(pg, a)
            if a["faza"] == "trimite" and not r and stare["n"] == 0:
                stare["n"] = 1
                pg.evaluate("(c) => history.replaceState({}, '', c)", cale)
            return s, r
        return verifica_si_muta, stare

    def test_poarta_atomica_verifica_conversatia_chat_nou(self):
        # r2 (P1-2): dupa ultima verificare aplicatia muta pagina pe ALTA conversatie (model, text, ture identice): poarta refuza
        f, stare = self.schimba_url_dupa_verificare("/c/" + UUID_VECHI)
        with mock.patch.object(gp, "verifica", f):
            self.refuz_fara_trimitere("url_invalid", "conversatia ceruta")
        self.assertEqual(stare["n"], 1)

    def test_poarta_atomica_verifica_conversatia_la_continuare(self):
        self.sc = {"ture": [["u", "intrebarea 1"], ["a", "<p>raspuns vechi 1</p>"]]}
        f, stare = self.schimba_url_dupa_verificare("/c/" + UUID)
        with mock.patch.object(gp, "verifica", f):
            url, e, out = self.trimite(tinta="https://chatgpt.com/c/" + UUID_VECHI)
        self.assertEqual(stare["n"], 1)
        self.assertEqual(e.cod, "url_invalid", out)
        self.assertNotIn("send_click", self.ev)
        self.assertEqual(self.ctx.pages, [])

    def test_eroare_in_apelul_care_apasa_send_e_incerta(self):
        # r2 (P1-1): click-ul s-a produs, dar rezultatul apelului nu ajunge in Python (context distrus): incert, tab pastrat
        js = gp.JS_TRIMITE.replace("return { r: null, trimis: true };", "throw new Error('context distrus simulat');")
        self.assertNotEqual(js, gp.JS_TRIMITE)
        with mock.patch.object(gp, "JS_TRIMITE", js):
            url, e, out = self.trimite()
        self.assertEqual(e.cod, "trimitere_incerta", out)
        self.assertEqual(self.ev.count("send_click"), 1)
        self.assertIn("GPT_TAB_PASTRAT", out)
        self.assertEqual(len(self.ctx.pages), 1)

    def test_paritate_forma_canonica_js_python(self):
        # L19: doua implementari (JS `canon` / `compact` in pagina, Python `canonic` / `compact`) pe aceeasi tabela
        pg = self.ctx.new_page()
        pg.set_content("<html><body></body></html>")
        for t, asteptat in CANON + [(BRIEF, gp.canonic(BRIEF))]:
            self.assertEqual(pg.evaluate(gp.JS_CANON, t), [asteptat, gp.compact(t)], repr(t[:40]))
        pg.close()

    # --- dupa Send ---
    def test_trimitere_neconfirmata_e_incerta_si_nu_se_retrimite(self):
        self.sc = {"trimite": "nimic"}
        url, e, out = self.trimite()
        self.assertEqual(e.cod, "trimitere_incerta", out)
        self.assertIn("nicio tura noua", e.detaliu)                   # oprit de confirmarea turei, nu abia de compararea textului
        self.assertEqual(self.ev.count("send_click"), 1)              # un singur click, fara reincercare
        self.assertIn("GPT_TAB_PASTRAT", out)
        self.assertEqual(len(self.ctx.pages), 1)                     # tabul ramane pentru om

    def test_raspuns_neterminat_timeout(self):
        self.sc = {"stop_mereu": True}
        url, e, out = self.trimite(maxs=3)
        self.assertEqual(e.cod, "timeout_raspuns", out)
        self.assertEqual(self.ev.count("send_click"), 1)
        self.assertEqual(len(self.ctx.pages), 1)

    def test_login_expirat_in_timpul_raspunsului(self):
        # r2 (P1-6): dupa prima bucata apare "Log in", Stop dispare, textul partial ramane stabil -> NU e succes
        self.sc = {"login_dupa": True}
        url, e, out = self.trimite(maxs=5)
        self.assertEqual(e.cod, "raspuns_necitit", out)
        self.assertIn("autentificare", e.detaliu)
        self.assertNotIn("GPT_CHAT_URL", out)
        self.assertEqual(self.ev.count("send_click"), 1)
        self.assertEqual(len(self.ctx.pages), 1)

    def test_conversatia_se_schimba_in_timpul_raspunsului(self):
        self.sc = {"alta_conv": True}
        url, e, out = self.trimite(maxs=5)
        self.assertEqual(e.cod, "raspuns_necitit", out)
        self.assertIn("conversatia s-a schimbat", e.detaliu)
        self.assertEqual(len(self.ctx.pages), 1)

    def test_butoanele_din_bloc_de_cod_nu_intra_in_raspuns(self):
        # r2 (P1-5): butoane TEXT in interiorul continutului (bloc de cod cu "Copy code") si bara de unelte a turei
        parti = ["<p>Inainte.</p>", "<pre><div><span>python</span><button type=\"button\">Copy code</button></div>"
                 "<code>x = 1</code></pre>", "<p>Dupa.</p>"]
        self.sc = {"parti": parti}
        url, e, out = self.trimite()
        self.assertIsNone(e, out)
        r = out.split("=== RASPUNS", 1)[1].split("\n", 1)[1].rstrip("\n")
        # asteptat scris de mana: blocurile fara butoane cu regulile innerText, granita cu un buton exclus = un rand nou
        self.assertEqual(r, "Inainte.\npython\nx = 1\nDupa.")

    # --- r3 (Jakarinos r2) ---
    def test_card_ascuns_dupa_upload_refuzat(self):
        # P1-2: cardul de fisier e ascuns (display:none), dar ramane in formular -> inventarul il vede, refuz, nimic scris
        self.sc = {"forma": "card_ascuns"}
        e = self.refuz_fara_trimitere("forma_necunoscuta")
        for x in ('style="display:none"', '#text "contract.pdf"', 'aria-label="Delete file"'):
            self.assertIn(x, e.detaliu)
        self.assertNotIn("input", self.ev)

    def test_text_fara_dreptunghi_propriu_refuzat(self):
        # P1-2: <span style="display:contents"> nu are dreptunghi propriu, dar textul se afiseaza
        self.sc = {"forma": "contents"}
        self.refuz_fara_trimitere("forma_necunoscuta", '#text "contract.pdf"')

    def test_eticheta_permisa_nu_acopera_continutul_butonului(self):
        # P1-2: un buton "Stop" (eticheta permisa, ascuns -> nu e "ocupat") cu un nume de fisier inauntru = continut necunoscut
        self.sc = {"forma": "stop_cu_text"}
        e = self.refuz_fara_trimitere("forma_necunoscuta", '#text "contract.pdf"')

    def test_imagine_de_fundal_in_formular_refuzata(self):
        self.sc = {"forma": "fundal"}
        self.refuz_fara_trimitere("forma_necunoscuta", "element background-image=url(")

    def test_cod_cu_buton_in_pre_pastreaza_structura(self):
        # P1-3: nod text direct in <pre>, langa butonul "Copy code": randurile, indentarea si spatiile duble raman exact
        self.sc = {"parti": ["<p>Cod:</p>", "<pre><button type=\"button\">Copy code</button>def f():\n    return  1\n</pre>",
                             "<p>Gata <button type=\"button\">i</button>aici.</p>"]}
        url, e, out = self.trimite()
        self.assertIsNone(e, out)
        r = out.split("=== RASPUNS", 1)[1].split("\n", 1)[1].rstrip("\n")
        # asteptat scris de mana: butoanele lipsesc, codul e neatins, paragraful cu buton inline ramane pe un rand
        self.assertEqual(r, "Cod:\ndef f():\n    return  1\nGata aici.")

    def test_conversatia_se_schimba_dupa_confirmarea_textului(self):
        # P1-1: imediat dupa confirmarea textului (inaintea primei citiri a raspunsului) pagina trece pe alta conversatie
        self.sc = {"intarziere": 1000}
        orig = gp.confirma_textul
        mutat = []

        def confirma_si_muta(citeste, asteapta, extinde, text, urm, *a, **k):
            s = orig(citeste, asteapta, extinde, text, urm, *a, **k)
            if not urm.confirmat and not mutat:
                mutat.append(1)
                self.ctx.pages[0].evaluate("(c) => history.replaceState({}, '', c)", "/c/" + UUID_VECHI)
            return s
        orig_r = gp.asteapta_raspuns
        oprit = []

        def asteapta_r(*a, **k):
            try:
                return orig_r(*a, **k)
            except gp.GptEroare as x:
                oprit.append(x.cod)
                raise
        with mock.patch.object(gp, "confirma_textul", confirma_si_muta), mock.patch.object(gp, "asteapta_raspuns", asteapta_r):
            url, e, out = self.trimite(maxs=5)
        self.assertEqual(mutat, [1])
        self.assertEqual(oprit, ["raspuns_necitit"])                 # oprit chiar in asteptarea raspunsului, nu abia la final
        self.assertEqual(e.cod, "raspuns_necitit", out)
        self.assertIn("conversatia s-a schimbat", e.detaliu)
        self.assertNotIn("GPT_CHAT_URL", out)
        self.assertNotIn("=== RASPUNS", out)
        self.assertEqual(len(self.ctx.pages), 1)

    def test_raspunsul_schimbat_la_verificarea_finala(self):
        # dupa citirile identice, raspunsul se schimba inaintea verificarii finale -> nu e succes
        orig = gp.asteapta_raspuns

        def asteapta_si_schimba(*a, **k):
            rez = orig(*a, **k)
            self.ctx.pages[0].evaluate("() => { const m = document.querySelectorAll('.markdown'); "
                                       "m[m.length - 1].insertAdjacentHTML('beforeend', '<p>ADAOS TARZIU</p>'); }")
            return rez
        with mock.patch.object(gp, "asteapta_raspuns", asteapta_si_schimba):
            url, e, out = self.trimite()
        self.assertEqual(e.cod, "raspuns_necitit", out)
        self.assertIn("verificarea finala", e.detaliu)
        self.assertNotIn("GPT_CHAT_URL", out)
        self.assertNotIn("=== RASPUNS", out)

    def test_show_more_al_panoului_vecin_nu_se_apasa(self):
        # P2-4: primul mesaj, inca fara raspuns; langa el un panou cu UNICUL "Show more" din container -> nu e al mesajului
        self.sc = {"panou_vecin": True, "intarziere": 3000}
        url, e, out = self.trimite(maxs=5)
        self.assertEqual(e.cod, "trimitere_incerta", out)
        self.assertIn("'Show more': 0", e.detaliu)
        self.assertNotIn("panou", self.ev)
        self.assertEqual(self.ev.count("send_click"), 1)

    def test_extinderea_verifica_conversatia_in_acelasi_apel(self):
        # P2-4: pagina trece pe alta conversatie chiar in apelul care ar apasa "Show more" -> nimic apasat
        self.sc = {"restrans": True}
        js = gp.JS_EXTINDE.replace("const [s, el] = stare(a.model);",
                                   "history.replaceState({}, '', '/c/" + UUID_VECHI + "');\nconst [s, el] = stare(a.model);")
        self.assertNotEqual(js, gp.JS_EXTINDE)
        with mock.patch.object(gp, "JS_EXTINDE", js):
            url, e, out = self.trimite()
        self.assertEqual(e.cod, "trimitere_incerta", out)
        self.assertNotIn("extinde", self.ev)
        self.assertEqual(self.ev.count("send_click"), 1)

    # --- r4 (Jakarinos r3) ---
    def test_card_purtat_de_atribute_si_css_refuzat(self):
        # P1-1, fixtura exacta din verdict: numele fisierului afisat prin ::before { content: attr(aria-label) }, id in data-file-id
        self.sc = {"forma": "card_css"}
        e = self.refuz_fara_trimitere("forma_necunoscuta")
        for x in ('data-file-id="uploaded-123"', 'aria-label="contract.pdf"', '{::before content="contract.pdf"}'):
            self.assertIn(x, e.detaliu)
        self.assertNotIn("input", self.ev)

    def test_continut_doar_din_css_refuzat(self):
        self.sc = {"forma": "doar_pseudo"}
        self.refuz_fara_trimitere("forma_necunoscuta", '{::after content="contract.pdf"}')

    def test_atribut_de_date_refuzat(self):
        self.sc = {"forma": "doar_date"}
        self.refuz_fara_trimitere("forma_necunoscuta", 'div data-file-id="uploaded-123"')

    def test_element_propriu_refuzat(self):
        self.sc = {"forma": "element_propriu"}
        self.refuz_fara_trimitere("forma_necunoscuta", " file-chip")

    def test_masca_refuzata(self):
        self.sc = {"forma": "masca"}
        self.refuz_fara_trimitere("forma_necunoscuta", "mask-image=url(")

    def test_atasament_in_tura_in_afara_blocului_de_text(self):
        # P1-2, structura exacta din verdict: article > div(titlu, mesaj) + img; raspunsul intr-o tura separata dupa articol.
        # Tura stricta = div-ul fara imagine; atasamentele se cauta pe tura mare -> oprit, fara GPT_CHAT_URL
        self.sc = {"img_in_articol": True}
        url, e, out = self.trimite()
        self.assertIsNotNone(e, out)
        self.assertEqual(e.cod, "trimitere_incerta", out)
        self.assertIn("semne de atasament", e.detaliu)
        self.assertNotIn("GPT_CHAT_URL", out)
        self.assertNotIn("=== RASPUNS", out)
        self.assertEqual(self.ev.count("send_click"), 1)

    # --- r5 (Jakarinos r4) ---
    def test_miniatura_pe_pseudo_element_cu_content_gol_refuzata(self):
        self.sc = {"forma": "pseudo_fundal"}
        e = self.refuz_fara_trimitere("forma_necunoscuta", "{::before background-image=url(")
        self.assertNotIn("input", self.ev)

    def test_atasament_pe_radacina_formularului_refuzat(self):
        self.sc = {"forma": "pe_radacina"}
        e = self.refuz_fara_trimitere("forma_necunoscuta")
        for x in ('0 form aria-label="contract.pdf"', 'data-file-id="uploaded-123"', '{::before content="contract.pdf"}'):
            self.assertIn(x, e.detaliu)
        self.assertNotIn("input", self.ev)

    # --- r6 (Jakarinos r5): structura exacta calibrata ---
    def amprenta_pe(self, html, pregateste=""):
        pg = self.ctx.new_page()
        pg.set_content("<html><head><style>" + CSS + "</style></head><body>" + html + "</body></html>")
        if pregateste:
            pg.evaluate(pregateste)
        a = pg.evaluate(gp.JS_AMPRENTA)
        pg.close()
        return a

    def test_amprenta_forma_scrisa_de_mana(self):
        # formatul amprentei, asteptat scris de mana: atribute sortate cu valorile lor, referintele generate -> <id>, cifrele din
        # style -> #, svg integral, texte, continutul casetei inlocuit cu un marcaj
        html = ('<form id="x" data-a="1"><div contenteditable="true" class="ed"><p>abc</p></div>'
                '<button type="button" aria-label="Send" style="height:12px"><svg width="16"><path d="M0 0"></path></svg></button>'
                '<span id=":r5:" aria-labelledby=":r5: lbl">text</span></form>')
        asteptat = "\n".join([
            '0 form data-a="1" id="=x"',
            '1 div class="ed" contenteditable="true"',
            '2 [continutul casetei]',
            '1 button aria-label="Send" style="height:12px" type="button"',
            '2 svg:svg width="16"',
            '3 svg:path d="M0 0"',
            '1 span aria-labelledby="<id1> =lbl" id="<id1>"',
            '2 #text "text"',
            '== caseta',
            'p (#t)'])
        self.assertEqual(self.amprenta_pe(html), asteptat)

    def test_amprenta_proprietati_template_umbra_pseudo(self):
        # P1-4: ce nu e atribut si nici nod text schimba totusi amprenta: .value, fisierele, <template>, shadow root, un
        # pseudo-element cu content "" (existenta lui) adaugat din foaia de stil
        baza = ('<form><div contenteditable="true"></div><input id="iv" type="text" aria-label="Send">'
                '<input id="fi" type="file" hidden><template id="t"></template><div id="g"></div><button id="b">x</button></form>')
        a0 = self.amprenta_pe(baza)
        for js, semn in (
                ("() => { document.getElementById('iv').value = 'contract.pdf'; }", '.value="contract.pdf"'),
                ("() => { const d = new DataTransfer(); d.items.add(new File(['x'], 'a.txt')); document.getElementById('fi').files = d.files; }",
                 ".fisiere=1"),
                ("() => { document.getElementById('t').innerHTML = '<div data-file-id=\"u1\">contract.pdf</div>'; }", "#template-content"),
                ("() => { document.getElementById('g').attachShadow({ mode: 'open' }).innerHTML = '<span>contract.pdf</span>'; }",
                 "#shadow-root open"),
                ("() => { const s = document.createElement('style'); s.textContent = '#b::after { content: \"\"; border: 1px solid; }'; "
                 "document.head.appendChild(s); }", '{::after content=""}')):
            a1 = self.amprenta_pe(baza, js)
            self.assertNotEqual(a1, a0, semn)
            self.assertIn(semn, a1)

    def test_atasament_pe_radacina_casetei_dupa_scriere_refuzat(self):
        # P1-1: radacina casetei primeste un id de fisier si o miniatura pe ::before, care raman dupa scriere -> refuz la poarta
        # (separat: atributul aparut dupa scriere; miniatura pe ::before al radacinii, din foaia de stil)
        self.sc = {"editor_card": True}
        self.refuz_fara_trimitere("forma_necunoscuta", 'data-file-id="uploaded-123"')
        self.assertIn("input", self.ev)                              # scris, dar nimic trimis
        self.ev.clear()
        self.sc = {"css": ".ProseMirror::before { content: \"\"; display: block; width: 64px; height: 64px; "
                          "background-image: url('%s'); }" % GIF}
        self.refuz_fara_trimitere("forma_necunoscuta", "{::before c")

    def test_atribut_in_continutul_casetei_refuzat(self):
        self.sc = {"atr_in_caseta": True}
        self.refuz_fara_trimitere("editor_continut_necunoscut", "data-file-id")

    def test_svg_cu_imagine_si_text_in_butonul_send_refuzat(self):
        # P1-2: svg-ul unui buton permis nu mai e "desen" acceptat implicit: <image> si <text> schimba structura
        self.sc = {"svg_send": '<svg width="64" height="64"><image href="%s" width="64" height="64"></image>'
                               '<text y="60">contract.pdf</text></svg>' % GIF}
        e = self.refuz_fara_trimitere("forma_necunoscuta", '#text "contract.pdf"')
        self.assertIn(" svg:image ", e.detaliu)

    def test_camp_de_fisier_gol_cu_date_refuzat(self):
        # P1-3: campul de fisier gol, dar cu id, nume si miniatura
        self.sc = {"fisier": '<input type="file" hidden data-file-id="uploaded-123" aria-label="contract.pdf" '
                             'style="background-image:url(%s)">' % GIF}
        self.refuz_fara_trimitere("forma_necunoscuta", 'data-file-id="uploaded-123"')

    def test_element_de_asezare_cu_id_refuzat(self):
        self.sc = {"forma": "div_id"}
        self.refuz_fara_trimitere("forma_necunoscuta", 'id="=uploaded-123"')

    def test_desen_din_chenare_refuzat(self):
        self.sc = {"forma": "desen_css"}
        self.refuz_fara_trimitere("forma_necunoscuta", 'div class="doc"')

    def test_css_din_foaia_de_stil_pe_elemente_existente(self):
        # fara niciun element nou: miniatura pe ::before al butonului Send, masca pe formular, content pe ::before al formularului
        for css, semn in (("#send::before { content: \"\"; display: block; width: 64px; height: 64px; background-image: url('%s'); }" % GIF,
                           "{::before background-image=url("),
                          ("#f { -webkit-mask-image: url('%s'); }" % GIF, "{element mask-image=url("),
                          ("#f::before { content: 'contract.pdf'; }", '{::before content="contract.pdf"}')):
            with self.subTest(semn=semn):
                self.ev.clear()
                self.sc = {"css": css}
                self.refuz_fara_trimitere("forma_necunoscuta", semn)

    def test_fara_calibrare_totul_e_refuzat(self):
        with mock.patch.object(gp, "AMPRENTE_FORM", []):
            e = self.refuz_fara_trimitere("forma_necunoscuta", "(0 calibrate)")
        self.assertNotIn("input", self.ev)

    # --- r7 (Jakarinos r6): probe DIFERENTIALE - doua stari distincte trebuie sa dea amprente diferite ---
    def test_amprenta_deosebeste_starile_r6(self):
        cazuri = [
            # P1-1: style exact (proprietati personalizate, dimensiuni, chenar)
            ('<form><div contenteditable="true"></div><div id="d" style="--file-id:0;width:0px;height:0px;border:0px solid"></div></form>',
             "() => { document.getElementById('d').setAttribute('style', '--file-id:123;width:20px;height:26px;border:1px solid'); }",
             "--file-id:123"),
            # P1-1: relatia dintre referinta si tinta se pastreaza (alt id generat = alta amprenta)
            ('<form><div contenteditable="true"></div><span id=":r1:">Send</span><span id=":r2:">contract.pdf</span>'
             '<button id="b" aria-labelledby=":r1:">x</button></form>',
             "() => { document.getElementById('b').setAttribute('aria-labelledby', ':r2:'); }", 'aria-labelledby="<id2>"'),
            # P1-1: texte exacte (spatii in pre / in date JSON)
            ('<form><div contenteditable="true"></div><pre id="p">a b</pre></form>',
             "() => { document.getElementById('p').textContent = 'a  b'; }", '#text "a  b"'),
            ('<form><div contenteditable="true"></div><script type="application/json" id="j">{"f": "a b"}</script></form>',
             "() => { document.getElementById('j').textContent = '{\"f\": \"a  b\"}'; }", 'a  b'),
            # P1-2: shadow root deschis, markup constant, starea unui camp din el (si imbricat)
            ('<form><div contenteditable="true"></div><div id="h"></div></form>',
             "() => { const r = document.getElementById('h').shadowRoot; r.querySelector('input').value = 'contract.pdf'; }",
             '.value="contract.pdf"'),
            ('<form><div contenteditable="true"></div><div id="h"></div></form>',
             "() => { const r = document.getElementById('h').shadowRoot.querySelector('div').shadowRoot; "
             "r.querySelector('input').checked = true; }", ".checked=true"),
            # P1-4: selectia intreaga a unui select multiple
            ('<form><div contenteditable="true"></div><select id="s" multiple><option value="a" selected>a</option>'
             '<option value="b">b</option></select></form>',
             "() => { document.getElementById('s').options[1].selected = true; }", ".selected=true"),
            # P2-5: aceeasi resursa mutata din background-image in border-image-source
            ('<form><div contenteditable="true"></div><div id="i" style="width:10px;height:10px;border:2px solid;'
             'background-image:url(%s)"></div></form>' % GIF,
             "() => { const e = document.getElementById('i'); e.style.backgroundImage = 'none'; "
             "e.style.borderImageSource = 'url(%s)'; }" % GIF, "border-image-source=url("),
            # r8 (Jakarinos r7 P2): aceeasi schimbare DOAR din foaia de stil (atributele neschimbate)
            ('<style id="st">#i { width: 10px; height: 10px; border: 2px solid; background-image: url(%s); }</style>'
             '<form><div contenteditable="true"></div><div id="i"></div></form>' % GIF,
             "() => { document.getElementById('st').textContent = '#i { width: 10px; height: 10px; border: 2px solid; "
             "border-image-source: url(%s); }'; }" % GIF, "{element border-image-source=url("),
            # r8 (P1-3): starea unui camp din <template> (markup constant)
            ('<form><div contenteditable="true"></div><template id="t"><input name="file-id" value=""></template></form>',
             "() => { document.getElementById('t').content.querySelector('input').value = 'u1'; }", '.value="u1"'),
            # r8 (P2-4): legatura din formular spre un id din caseta mutata pe alt id
            ('<form><div contenteditable="true"><p><span id=":r1:">a</span><span id=":r2:">b</span></p></div>'
             '<button id="b" aria-labelledby=":r1:">x</button></form>',
             "() => { document.getElementById('b').setAttribute('aria-labelledby', ':r2:'); }", 'span id="<id2>" (#t)'),
            # r8 (P1-2): un element in plus intr-un rand al casetei (fiecare element luat separat era deja permis)
            ('<form><div contenteditable="true"><p><span>brief</span></p></div></form>',
             "() => { document.querySelector('p').appendChild(document.createElement('span')); }", "p (span (#t), span)"),
            # r9 (Jakarinos r8 P1-2): datele unui comentariu din formular
            ('<form><div contenteditable="true"></div><!--pending-context:[]--></form>',
             "() => { const w = document.createTreeWalker(document.querySelector('form'), NodeFilter.SHOW_COMMENT); "
             "w.nextNode().data = 'pending-context:[\"uploaded-123\"]'; }", '#comment "pending-context:[\\"uploaded-123\\"]"'),
            # r9 (P2-6): atributul cu namespace schimbat, cel fara namespace (acelasi nume) neschimbat
            ('<form><div contenteditable="true"></div><div id="n"></div></form>',
             "() => { document.getElementById('n').setAttributeNS('urn:paw:context', 'file-id', 'uploaded-123'); }",
             '{urn:paw:context}file-id="uploaded-123"'),
            # r9 (P2-5): textul markerului unui list-item schimbat doar din foaia de stil
            ('<style id="st">#m { display: list-item; list-style-type: ""; }</style><form><div contenteditable="true"></div>'
             '<div id="m"></div></form>',
             "() => { document.getElementById('st').textContent = '#m { display: list-item; list-style-type: \"contract.pdf\"; }'; }",
             'list-style-type="contract.pdf"'),
            # r10 (Jakarinos r9 P2-3): imagine pe ::first-letter doar din foaia de stil
            ('<style id="st"></style><form><div contenteditable="true"></div><p id="q">Status</p></form>',
             "() => { document.getElementById('st').textContent = '#q::first-letter { background-image: url(%s); }'; }" % GIF,
             "{::first-letter background-image=url("),
            # r10 (P2-4): referinta mutata de pe un id generat pe un id LITERAL "<id1>"
            ('<form><div contenteditable="true"></div><span id=":r1:">a</span><span id="&lt;id1&gt;">b</span>'
             '<div id="g" aria-labelledby=":r1:"></div></form>',
             "() => { document.getElementById('g').setAttribute('aria-labelledby', '<id1>'); }", 'aria-labelledby="=<id1>"'),
            # r10 (P2-5): element HTML inlocuit cu unul cu namespace nul (acelasi nume, aceleasi atribute si text)
            ('<form><div contenteditable="true"></div><span id="s0">x</span></form>',
             "() => { const a = document.getElementById('s0'); const b = document.createElementNS(null, 'span'); "
             "b.setAttribute('id', 's0'); b.textContent = 'x'; a.replaceWith(b); }", "{}span"),
            # r11 (Jakarinos r10 P2-3): imagine pe butonul unui input file gol, doar din foaia de stil
            ('<style id="st"></style><form><div contenteditable="true"></div><input type="file"></form>',
             "() => { document.getElementById('st').textContent = 'input::file-selector-button { background-image: url(%s); }'; }" % GIF,
             "{::file-selector-button background-image=url("),
            # r11 (P2-3): imagine pe ::placeholder-ul unui camp existent
            ('<style id="st"></style><form><div contenteditable="true"></div><input placeholder="Mesaj"></form>',
             "() => { document.getElementById('st').textContent = 'input::placeholder { background-image: url(%s); }'; }" % GIF,
             "{::placeholder background-image=url("),
            # r11 (P2-3): cursor cu imagine (proprietate care nu era in lista)
            ('<style id="st"></style><form><div contenteditable="true"></div><span id="c">x</span></form>',
             "() => { document.getElementById('st').textContent = '#c { cursor: url(\"contract.png\"), auto; }'; }",
             "{element cursor=url("),
            # r11 (P2-4): starea nativa de validare (setCustomValidity), fara alta schimbare
            ('<form><div contenteditable="true"></div><input id="v" type="text"></form>',
             "() => { document.getElementById('v').setCustomValidity('contract.pdf: incarcare incompleta'); }",
             '.validitate=customError .mesaj="contract.pdf: incarcare incompleta"'),
        ]
        # r12 (Jakarinos r11): reguli ADAUGATE doar in foaia de stil (st), DOM neschimbat
        adauga = "() => { document.getElementById('st').textContent += '%s'; }"
        for baza, regula, semn in (
                # P2-1: element fara nod text, cu text doar din ::before
                ('.status::before { content: "F"; }', '.status::first-letter { background-image: url(%s); }' % GIF,
                 "{::first-letter background-image=url("),
                ('.status::before { content: "F"; }', '.status::first-line { background-image: url(%s); }' % GIF,
                 "{::first-line background-image=url("),
                # P2-2: controalele de derulare, picker-ul unui select, coloanele
                ('.l { overflow: auto; height: 20px; }', '.l::scroll-button(right) { content: "contract.pdf"; }',
                 '{::scroll-button(right) content="contract.pdf"}'),
                ('.l { overflow: auto; height: 20px; scroll-marker-group: after; }',
                 '.l > div::scroll-marker { content: "contract.pdf"; }', '{::scroll-marker content="contract.pdf"}'),
                ('.l { overflow: auto; height: 20px; scroll-marker-group: after; }',
                 '.l::scroll-marker-group { background-image: url(%s); }' % GIF, "{::scroll-marker-group background-image=url("),
                ('select { appearance: base-select; }', 'select::picker(select) { background-image: url(%s); }' % GIF,
                 "{::picker(select) background-image=url("),
                ('.c { columns: 2; }', '.c::column { background-image: url(%s); }' % GIF, "{::column background-image=url(")):
            cazuri.append(('<style id="st">%s</style><form><div contenteditable="true"></div><div class="status"></div>'
                           '<div class="l"><div>a</div><div>b</div></div><select><option>x</option></select>'
                           '<div class="c">t</div></form>' % baza, adauga % regula.replace("'", "\\'"), semn))
        umbra = ("() => { const n = document.getElementById('n'); if (n) { n.setAttribute('file-id', ''); "
                 "n.setAttributeNS('urn:paw:context', 'file-id', ''); } "
                 "const h = document.getElementById('h'); if (!h) return; const r = h.attachShadow({ mode: 'open' }); "
                 "r.innerHTML = '<input type=\"text\"><div></div>'; "
                 "r.querySelector('div').attachShadow({ mode: 'open' }).innerHTML = '<input type=\"checkbox\">'; }")
        for html, schimba, semn in cazuri:
            with self.subTest(semn=semn):
                a0 = self.amprenta_pe(html, umbra)
                pg = self.ctx.new_page()
                pg.set_content("<html><head><style>" + CSS + "</style></head><body>" + html + "</body></html>")
                pg.evaluate(umbra)
                self.assertEqual(pg.evaluate(gp.JS_AMPRENTA), a0)            # aceeasi stare = aceeasi amprenta
                pg.evaluate(schimba)
                a1 = pg.evaluate(gp.JS_AMPRENTA)
                pg.close()
                self.assertNotEqual(a1, a0)
                self.assertIn(semn, a1)

    def test_clasa_noua_in_caseta_dupa_scriere_refuzata(self):
        # P1-3: un element permis (span editabil) cu o clasa necalibrata, adaugat de aplicatie la scriere -> refuz, nimic trimis
        self.sc = {"clasa_in_caseta": True}
        self.refuz_fara_trimitere("editor_continut_necunoscut", "uploaded-file-123")
        self.assertIn("input", self.ev)

    def test_fara_calibrarea_casetei_textul_scris_e_refuzat(self):
        # r9: refuzul vine INAINTE de scriere (forma ciornei se verifica si ea)
        with mock.patch.object(gp, "LINII_CASETA", []):
            self.refuz_fara_trimitere("editor_continut_necunoscut", "(0 calibrate)")
        self.assertNotIn("input", self.ev)

    # --- r8 (Jakarinos r7) ---
    def test_shadow_root_pe_caseta_refuzat(self):
        # P1-1: radacina casetei cu shadow root deschis (slot + camp ascuns) -> refuz inainte de scriere
        self.sc = {"umbra_caseta": True}
        self.refuz_fara_trimitere("editor_continut_necunoscut", "[shadow]")
        self.assertNotIn("input", self.ev)

    def test_shadow_root_pe_un_rand_al_casetei_refuzat(self):
        self.sc = {"umbra_rand": True}
        self.refuz_fara_trimitere("editor_continut_necunoscut", "[shadow]")
        self.assertIn("input", self.ev)

    def test_element_in_plus_intr_un_rand_refuzat(self):
        # P1-2: un span gol adaugat de aplicatie intr-un paragraf: p si span erau fiecare permise, forma randului e noua
        self.sc = {"span_in_rand": True}
        self.refuz_fara_trimitere("editor_continut_necunoscut", "span")
        self.assertIn("input", self.ev)

    def test_continut_css_din_contoare_refuzat(self):
        # P2-5: textul afisat dintr-un contor nu se poate citi din DOM -> refuz, oricare ar fi calibrarea
        self.sc = {"css": "#f::before { content: counter(fisiere); }"}
        self.refuz_dinamic_si_calibrat("contoare")

    def test_fara_calibrarea_casetei_si_text_direct_in_radacina(self):
        # P2-6: caseta fara paragrafe (textul ajunge direct in radacina) -> tot refuz fara calibrare
        self.sc = {"ciorna": ""}
        with mock.patch.object(gp, "LINII_CASETA", []):
            url, e, out = self.trimite(text="o linie")
        self.assertEqual(e.cod, "editor_continut_necunoscut", out)
        self.assertIn("(0 calibrate)", e.detaliu)
        self.assertNotIn("send_click", self.ev)

    # --- r9 (Jakarinos r8) ---
    def test_ciorna_de_forma_necunoscuta_refuzata_inainte_de_scriere(self):
        # P1-1: un "card" editabil in ciorna (span cu id de fisier): refuz INAINTE de scriere, ciorna nu se sterge
        self.sc = {"ciorna": '<p><span data-file-id="uploaded-123">contract.pdf</span></p>'}
        self.refuz_fara_trimitere("editor_continut_necunoscut", "data-file-id")
        self.assertNotIn("input", self.ev)

    def test_comentariu_sau_id_in_caseta_refuzat(self):
        for ciorna, semn in (('<p>a<!--fisier:uploaded-123--></p>', "#comment"), ('<p id=":r1:">a</p>', "[id]")):
            with self.subTest(semn=semn):
                self.ev.clear()
                self.sc = {"ciorna": ciorna}
                self.refuz_fara_trimitere("editor_continut_necunoscut", semn)
                self.assertNotIn("input", self.ev)

    def refuz_dinamic_si_calibrat(self, semn):
        # forma paginii de test e adaugata la calibrare (caseta goala): refuzul trebuie sa vina din regula "dinamic", nu din calibrare
        pg = self.ctx.new_page()
        pg.goto("https://chatgpt.com/")
        pg.wait_for_selector("#ed")
        am = pg.evaluate(gp.JS_STARE, MODEL)["amprenta"]
        pg.close()
        self.ev.clear()
        with mock.patch.object(gp, "AMPRENTE_FORM", self.amprente + [am]):
            self.refuz_fara_trimitere("forma_necunoscuta", semn)
        self.assertNotIn("input", self.ev)

    def test_slot_cu_distribuire_manuala_refuzat(self):
        # P1-3: continutul afisat se alege cu slot.assign(), fara urma in arbore -> refuz, oricare ar fi calibrarea
        self.sc = {"slot_manual": True}
        self.refuz_dinamic_si_calibrat("slotAssignment=manual")

    def test_marker_numerotat_refuzat(self):
        # P2-5: un marker din contorul list-item (decimal) nu se poate citi din DOM -> refuz, oricare ar fi calibrarea
        self.sc = {"css": "#f { display: list-item; list-style-type: decimal; }"}
        self.refuz_dinamic_si_calibrat("marker list-style-type=decimal")

    # --- r10 (Jakarinos r9) ---
    def test_card_aparut_la_focus_nu_se_sterge(self):
        # P1-1: ciorna se schimba chiar la focus (inainte de stergere): poarta din pasul de scriere refuza, nimic sters / scris
        self.sc = {"card_la_focus": True}
        self.refuz_fara_trimitere("editor_continut_necunoscut", "data-file-id")
        self.assertNotIn("input", self.ev)

    def test_scrierea_are_poarta_proprie(self):
        # P1-1: ciorna necunoscuta aparuta DUPA verificarea de dinainte: JS_SCRIE singur refuza si nu atinge ciorna
        self.sc = {"ciorna": '<p><span data-file-id="uploaded-123">contract.pdf</span></p>'}
        pg = self.ctx.new_page()
        pg.goto("https://chatgpt.com/")
        pg.wait_for_selector("#ed")
        w = pg.evaluate(gp.JS_SCRIE, {"t": BRIEF, "a": gp.asteptari(MODEL, None, 0, 0, "inainte", gp.TINTA_NOU)})
        self.assertEqual(w["r"][0], "editor_continut_necunoscut", w)
        self.assertIn("data-file-id", pg.evaluate("() => document.getElementById('ed').innerHTML"))
        pg.close()
        self.assertNotIn("input", self.ev)

    def test_legatura_setata_prin_proprietate_refuzata(self):
        # P2-2: ariaLabelledByElements fara id-uri in atribut: tinta nu se vede in amprenta -> refuz, oricare ar fi calibrarea
        self.sc = {"reflectie": True}
        self.refuz_dinamic_si_calibrat("ariaLabelledByElements")

    def test_marker_pe_pseudo_element_refuzat(self):
        # P2-3: ::before afisat ca list-item: markerul lui (::before::marker) nu se poate citi -> refuz, oricare ar fi calibrarea
        self.sc = {"css": '#f::before { content: ""; display: list-item; list-style-type: none; }'}
        self.refuz_dinamic_si_calibrat("marker pe pseudo-element")

    # --- r11 (Jakarinos r10) ---
    def test_card_aparut_la_stergere_nu_se_sterge(self):
        # P1-1: handlerul `input` al stergerii pune un card in caseta si selecteaza tot: verificarea de dupa stergere refuza,
        # insertText nu mai ruleaza (un singur eveniment input = cel al stergerii), nimic trimis
        self.sc = {"ciorna": "<p>ciorna ramasa de la operator</p>",
                   "la_stergere": '<p>x<span data-file-id="uploaded-123">contract.pdf</span>y</p>'}
        self.refuz_fara_trimitere("editor_continut_necunoscut", "data-file-id")
        self.assertEqual(self.ev.count("input"), 1, self.ev)

    def test_text_aparut_la_stergere_nu_se_inlocuieste(self):
        # P1-1: acelasi handler pune un rand de forma calibrata (text) si il selecteaza: caseta nu e goala -> refuz, nimic inserat
        self.sc = {"ciorna": "<p>ciorna ramasa de la operator</p>", "la_stergere": "<p>alt text pus de pagina</p>"}
        self.refuz_fara_trimitere("editor_continut_necunoscut", "nu e goala")
        self.assertEqual(self.ev.count("input"), 1, self.ev)

    def test_legatura_prin_proprietate_cu_atribut_in_namespace_refuzata(self):
        # P2-2: un atribut cu namespace si acelasi nume nu tine locul atributului real (gol) -> tot refuz
        self.sc = {"reflectie_ns": True}
        self.refuz_dinamic_si_calibrat("ariaLabelledByElements")

    # --- r12 (Jakarinos r11) ---
    def test_markere_de_coloana_refuzate(self):
        # P2-2: ::column::scroll-marker nu se poate citi (stil gol) -> refuz, oricare ar fi calibrarea
        self.sc = {"css": "#f { columns: 2; overflow: auto; scroll-marker-group: after; }"}
        self.refuz_dinamic_si_calibrat("::column::scroll-marker")

    # --- r13 (Jakarinos r12) ---
    def test_details_si_select_personalizat_refuzate(self):
        # P2: pseudo-elementele imbricate (::details-content::after, ::picker(select)::before ...) nu se citesc -> refuz,
        # oricare ar fi calibrarea (exemplul exact din verdict + regula lui din foaia de stil)
        for extra, css, semn in (
                ('<details open><summary>Stare</summary><p>Documente</p></details>',
                 'details::details-content::after { content: "contract.pdf"; }', "details (pseudo-elemente imbricate"),
                ('<select><option>x</option></select>', 'select { appearance: base-select; }', "appearance=base-select")):
            with self.subTest(semn=semn):
                self.ev.clear()
                self.sc = {"fisier": '<input type="file" hidden>' + extra, "css": css}
                self.refuz_dinamic_si_calibrat(semn)

    # --- r14 (Jakarinos r13) ---
    def test_canvas_sau_iframe_in_shadow_root_imbricat_refuzat(self):
        # P2: canvas / iframe gol intr-un shadow root deschis imbricat din formular; forma paginii e adaugata la calibrare, deci
        # refuzul vine din cautarea semnelor de atasament (care intra acum si in shadow root-uri)
        for html, semn in (("<canvas></canvas>", "canvas"), ("<iframe></iframe>", "iframe")):
            with self.subTest(semn=semn):
                self.ev.clear()
                self.sc = {"umbra_atas": html}
                pg = self.ctx.new_page()
                pg.goto("https://chatgpt.com/")
                pg.wait_for_selector("#ed")
                am = pg.evaluate(gp.JS_STARE, MODEL)["amprenta"]
                pg.close()
                self.ev.clear()
                with mock.patch.object(gp, "AMPRENTE_FORM", self.amprente + [am]):
                    self.refuz_fara_trimitere("ciorna_cu_atasamente", semn)
                self.assertNotIn("input", self.ev)

    def test_imagine_in_shadow_root_din_tura_noastra(self):
        # P2: dupa Send, o imagine intr-un shadow root deschis din tura mesajului nostru -> incert, fara succes
        self.sc = {"img_umbra_in_articol": True}
        url, e, out = self.trimite()
        self.assertIsNotNone(e, out)
        self.assertEqual(e.cod, "trimitere_incerta", out)
        self.assertIn("semne de atasament", e.detaliu)
        self.assertNotIn("GPT_CHAT_URL", out)
        self.assertEqual(self.ev.count("send_click"), 1)

    # --- r15 (Jakarinos r14) ---
    def test_semn_de_atasament_pe_containerul_turei(self):
        # P2: semnul de atasament doar pe containerul turei noastre (niciun urmas marcat), text exact -> incert, fara succes
        self.sc = {"semn_pe_tura": True}
        url, e, out = self.trimite()
        self.assertIsNotNone(e, out)
        self.assertEqual(e.cod, "trimitere_incerta", out)
        self.assertIn("semne de atasament", e.detaliu)
        self.assertNotIn("GPT_CHAT_URL", out)
        self.assertEqual(self.ev.count("send_click"), 1)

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
        self.assertIn("nu mai e disponibila", e.detaliu)              # verificarea din Python (strat separat de poarta JS)
        self.assertNotIn("send_click", self.ev)
        self.assertNotIn("input", self.ev)
        self.assertEqual(self.ctx.pages, [])


class FaraBrowser(unittest.TestCase):
    def test_model_contractual(self):
        self.assertEqual(gp.MODEL_CERUT, "6.3 Astra Extra High")

    def test_canonic(self):
        for t, asteptat in CANON:
            self.assertEqual(gp.canonic(t), asteptat, repr(t))
        self.assertEqual(gp.compact(" a\r\n\n b\t\fc  "), "abc")
        self.assertEqual(gp.compact("a" + chr(0xa0) + "b"), "a" + chr(0xa0) + "b")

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

    def s(self, user_n=1, asist_n=1, rol="a", rasp="x", stop=0, url="https://chatgpt.com/c/" + UUID, login=False, editoare=1,
          text_user=None, atas=0):
        return {"user_n": user_n, "asist_n": asist_n, "ultim_rol": rol, "raspuns": rasp, "stop_n": stop, "url": url,
                "login": login, "editoare": editoare, "text_user": text_user, "atasamente_u": atas}

    @staticmethod
    def urm(tinta=gp.TINTA_NOU, user=0, asist=0, tura_noua=True, confirmat=True):
        u = gp.Urmarire(tinta, user, asist)
        u.tura_noua, u.confirmat = tura_noua, confirmat
        return u

    def test_asteapta_raspuns_stop_rupe_sirul(self):
        # r2 (P1-6): 5 citiri identice CU Stop + o singura citire fara Stop nu inseamna "gata"
        ceas, asteapta = self.ceas()
        sec = [self.s(rasp="GO", stop=1)] * 5 + [self.s(rasp="GO")] + [self.s(rasp="GO", stop=1)]
        r, complet, conv = gp.asteapta_raspuns(self.stari(*sec), asteapta, self.urm(), 60, ceas)
        self.assertFalse(complet)
        self.assertEqual(r, "GO")

    def test_asteapta_raspuns_login_sau_alta_conversatie(self):
        nou = "https://chatgpt.com/c/" + UUID
        vechi = "https://chatgpt.com/c/" + UUID_VECHI
        for sec, tinta, motiv in (
                ([self.s(rasp="GO")] * 2 + [self.s(rasp="GO", login=True)], gp.TINTA_NOU, "autentificare"),
                ([self.s(rasp="GO")] * 2 + [self.s(rasp="GO", url=vechi)], gp.TINTA_NOU, "s-a schimbat"),
                ([self.s(rasp="GO", url=vechi)], nou, "s-a schimbat"),
                ([self.s(rasp="GO")] * 2 + [self.s(rasp="GO", url="https://chatgpt.com/")], gp.TINTA_NOU, "a parasit"),
                ([self.s(rasp="GO", url="https://chatgpt.com/auth/login")], gp.TINTA_NOU, "a parasit"),
                # r3 (Jakarinos r2 P1-1): dupa tura noastra, numarul turelor nu se mai schimba; un singur raspuns nou
                ([self.s(rasp="GO")] * 2 + [self.s(2, 1, rasp="GO")], gp.TINTA_NOU, "turele noastre s-au schimbat"),
                ([self.s(rasp="GO")] * 2 + [self.s(1, 2, rasp="GO")], gp.TINTA_NOU, "2 ture noi de raspuns"),
                ([self.s(rasp="GO", atas=1)], gp.TINTA_NOU, "semne de atasament")):
            ceas, asteapta = self.ceas()
            with self.assertRaises(gp.GptEroare) as c:
                gp.asteapta_raspuns(self.stari(*sec), asteapta, self.urm(tinta), 600, ceas)
            self.assertEqual(c.exception.cod, "raspuns_necitit")
            self.assertIn(motiv, c.exception.detaliu)

    def test_conversatia_confirmata_se_pastreaza_pana_la_raspuns(self):
        # r3 (Jakarinos r2 P1-1): mesajul e confirmat in conversatia A (chat nou); inaintea PRIMEI citiri a raspunsului pagina
        # trece in B, care are deja un raspuns stabil. Aceeasi urmarire (adoptata la confirmare) refuza B.
        a_ = "https://chatgpt.com/c/" + UUID
        b_ = "https://chatgpt.com/c/" + UUID_VECHI
        urm = gp.Urmarire(gp.TINTA_NOU, 0, 0)
        ceas, asteapta = self.ceas()
        gp.confirma_trimiterea(self.stari(self.s(0, 0, "", None, 1, url=a_), self.s(1, 0, "u", None, 1, url=a_)), asteapta, urm, 30, ceas)
        self.assertTrue(urm.tura_noua)
        self.assertEqual(urm.conv, a_)
        gp.confirma_textul(self.stari(self.s(1, 0, "u", None, 1, url=a_, text_user="BRIEF")), asteapta, lambda: 0, "BRIEF", urm, 5, ceas)
        urm.confirmat = True
        with self.assertRaises(gp.GptEroare) as c:
            gp.asteapta_raspuns(self.stari(*([self.s(rasp="GO de la B", url=b_)] * 6)), asteapta, urm, 600, ceas)
        self.assertEqual(c.exception.cod, "raspuns_necitit")
        self.assertIn("conversatia s-a schimbat", c.exception.detaliu)
        # la fel daca B apare chiar in timpul confirmarii textului (inainte de confirmat: trimitere_incerta)
        urm = gp.Urmarire(gp.TINTA_NOU, 0, 0)
        gp.confirma_trimiterea(self.stari(self.s(1, 0, "u", None, 1, url=a_)), asteapta, urm, 30, ceas)
        with self.assertRaises(gp.GptEroare) as c:
            gp.confirma_textul(self.stari(self.s(1, 1, url=b_, text_user="BRIEF")), asteapta, lambda: 0, "BRIEF", urm, 5, ceas)
        self.assertEqual(c.exception.cod, "trimitere_incerta")

    def test_asteapta_raspuns_chat_nou_inainte_de_url(self):
        # la chat nou, "/" e acceptat doar pana apare url-ul conversatiei; apoi doar acela
        ceas, asteapta = self.ceas()
        sec = [self.s(1, 0, "u", None, 1, url=gp.TINTA_NOU)] + [self.s(rasp="GO")] * 5
        r, complet, conv = gp.asteapta_raspuns(self.stari(*sec), asteapta, self.urm(), 600, ceas)
        self.assertTrue(complet)
        self.assertEqual(conv, "https://chatgpt.com/c/" + UUID)

    def test_confirma_textul(self):
        st = lambda t: self.s(1, 0, "u", None, 1, text_user=t)
        ceas, asteapta = self.ceas()
        apasari = []
        s = gp.confirma_textul(self.stari(st("\nA  \n\nB")), asteapta, lambda: apasari.append(1) or 0, "A\nB",
                               self.urm(confirmat=False), 5, ceas)
        self.assertEqual(s["text_user"], "\nA  \n\nB")
        self.assertEqual(apasari, [])                                   # egal din prima: nimic apasat
        ceas, asteapta = self.ceas()
        s = gp.confirma_textul(self.stari(st("A"), st("A\nB")), asteapta, lambda: 1, "A\nB", self.urm(confirmat=False), 5, ceas)
        self.assertEqual(s["text_user"], "A\nB")
        for sec, extinde, confirmat, cod in (((st("A B"),), 0, False, "trimitere_incerta"), ((st("A"),), 1, False, "trimitere_incerta"),
                                             ((st("A"),), 2, False, "trimitere_incerta"), ((st("A"),), 0, True, "raspuns_necitit")):
            ceas, asteapta = self.ceas()
            with self.assertRaises(gp.GptEroare) as c:
                gp.confirma_textul(self.stari(*sec), asteapta, lambda: extinde, "A\nB", self.urm(confirmat=confirmat), 5, ceas)
            self.assertEqual(c.exception.cod, cod)
            self.assertIn("mesajul afisat difera de brief", c.exception.detaliu)

    def test_asteapta_raspuns_complet(self):
        ceas, asteapta = self.ceas()
        sec = [self.s(1, 0, "u", None, 1), self.s(1, 1, "a", "Thought for 2s\nVER", 1), self.s(rasp="Thought for 2s\nVERDICT", stop=1)] + \
              [self.s(rasp="Thought for 2s\nVERDICT: GO", stop=1)] * 3 + [self.s(rasp="Thought for 2s\nVERDICT: GO")] * 5
        r, complet, _ = gp.asteapta_raspuns(self.stari(*sec), asteapta, self.urm(), 600, ceas)
        self.assertTrue(complet)
        self.assertEqual(r, "VERDICT: GO")

    def test_asteapta_raspuns_cu_stop_nu_e_gata(self):
        ceas, asteapta = self.ceas()
        r, complet, _ = gp.asteapta_raspuns(self.stari(self.s(rasp="A", stop=1)), asteapta, self.urm(), 60, ceas)
        self.assertFalse(complet)
        self.assertEqual(r, "A")

    def test_asteapta_raspuns_ignora_raspunsul_vechi(self):
        # inainte de trimitere existau 2 raspunsuri; cat timp nu apare al treilea (ultima tura e a noastra), nimic nu e "gata"
        ceas, asteapta = self.ceas()
        r, complet, _ = gp.asteapta_raspuns(self.stari(self.s(3, 2, "u", None), self.s(3, 2, "a", "vechi")), asteapta,
                                            self.urm(user=2, asist=2), 60, ceas)
        self.assertFalse(complet)
        self.assertEqual(r, "")

    def test_confirmare(self):
        ceas, asteapta = self.ceas()
        urm = self.urm(tura_noua=False, confirmat=False)
        s = gp.confirma_trimiterea(self.stari(self.s(0, 0), self.s(1, 0)), asteapta, urm, 30, ceas)
        self.assertEqual(s["user_n"], 1)
        self.assertTrue(urm.tura_noua)
        for sec, motiv in (((self.s(0, 0),), "nicio tura noua"), ((self.s(0, 0), self.s(2, 0)), "2 ture noi"),
                           ((self.s(0, 0), self.s(1, 0, atas=1)), "semne de atasament"),
                           ((self.s(0, 0, login=True),), "autentificare")):
            ceas, asteapta = self.ceas()
            with self.assertRaises(gp.GptEroare) as c:
                gp.confirma_trimiterea(self.stari(*sec), asteapta, self.urm(tura_noua=False, confirmat=False), 30, ceas)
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
        self.assertEqual(src.count("const canon = "), 1)
        self.assertEqual(src.count("def canonic("), 1)
        # singurul alt click: "Show more" din ultima tura a noastra, in afara formularului, doar daca e exact unul
        self.assertEqual(gp.JS_EXTINDE.count(".click()"), 1)
        self.assertEqual(gp.JS_BAZA.count("norm(x.innerText) === 'Show more'"), 1)
        self.assertIn("!x.closest('form') && norm(x.innerText) === 'Show more'", gp.JS_BAZA)
        self.assertIn("const b = showMore(el.ultU);", gp.JS_EXTINDE)
        self.assertIn("if (b.length === 1) b[0].click();", gp.JS_EXTINDE)
        # r3: poarta extinderii (conversatia, turele, autentificarea) e in ACELASI apel, inaintea click-ului; tura STRICTA
        self.assertLess(gp.JS_EXTINDE.index("if (s.login || !peConversatie(s, a.conv) || s.user_n !== a.user_n || "
                                            "s.asist_n > a.asist_max) return { n: -1, s: s };"), gp.JS_EXTINDE.index(".click()"))
        self.assertIn("const turaU = ultU ? turaStricta(ultU.el, m.rez, rad, ed) : null;", gp.JS_BAZA)
        self.assertEqual(src.count("class Urmarire"), 1)
        for js in (gp.JS_STARE, gp.JS_VERIFICA, gp.JS_CANON):      # citirile nu scriu si nu apasa nimic
            for interzis in (".click(", "execCommand", ".focus(", "dispatchEvent", "innerHTML =", "textContent =", "setAttribute",
                             "appendChild", ".remove(", "insertAdjacent", "replaceState", "pushState"):
                self.assertNotIn(interzis, js)


if __name__ == "__main__":
    unittest.main(verbosity=2)
