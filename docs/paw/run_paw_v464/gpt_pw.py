# gpt_pw.py - canalul gpt al lansatorului Paw (v4.6.9, 23.12.2026): ChatGPT obisnuit prin Edge-ul existent (CDP 9333, loopback),
# in locul canalului cop (Copilot = custom GPT, nefunctional din 05.12.2026; decizia lui Razvan 23.12.2026).
#
# uz:  python gpt_pw.py stare [<url tab>]                         - DOAR citire (calibrare / diagnostic), pe un tab chatgpt.com existent
#      python gpt_pw.py trimite <brief.md> <secunde_max> [<tinta>] - tinta: https://chatgpt.com/ (chat nou, implicit)
#                                                                    sau https://chatgpt.com/c/<uuid> (continuarea unei lucrari)
# Iesire pe stdout (lansatorul o pune in fisierul de iesire): GPT_MODEL, TRIMIS, "=== RASPUNS ... ===", raspunsul, iar ULTIMA linie
# fizica = "GPT_CHAT_URL <url>". La eroare: "GPT_EROARE <cod> <detaliu>" si exit 3.
#
# Pagina din 23.12.2026 (constatarile chat-ului pe Edge 9333): fara #prompt-textarea, fara data-testid send-button / stop-button,
# fara data-message-author-role. Caseta = singurul element [contenteditable=true] (scrierea merge cu document.execCommand
# insertText); butoanele din formular au aria-label "Send" / "Stop"; modelul = butonul cu aria-label "Select ChatGPT model" si
# textul "6.3 Astra Extra High"; fiecare tura incepe cu un titlu ascuns vizual "You said:" / "ChatGPT said:".
#
# Reguli:
# - un TAB NOU pentru fiecare trimitere (in contextul existent al Edge-ului, deci aceeasi sesiune logata); taburile lui Razvan nu
#   se ating. Nu se inchide Edge, nu se da reload. Tabul se inchide la final daca nimic n-a plecat sau daca raspunsul e complet;
#   dupa o trimitere incerta / incompleta ramane deschis, ca omul sa vada ce s-a intamplat (GPT_TAB_PASTRAT).
# - inainte de orice scriere in caseta: autentificat, pagina noua (nu cea veche), o singura caseta, conversatia primeste mesaje,
#   modelul afisat = MODEL_CERUT (alt model sau alt efort = refuz, nimic trimis), ChatGPT nu scrie, fara atasamente.
# - textul intra intreg: caseta, dupa normalizarea spatiilor albe HTML, este EXACT brief-ul (nimic lipsa, nimic in plus).
# - ultima verificare si apasarea pe Send se fac in ACELASI apel JavaScript (nicio alta operatie intre ele).
# - dupa Send: trimiterea e confirmata doar de aparitia UNEI ture noi "You said:"; altfel GPT_EROARE trimitere_incerta, iar
#   nimic nu se retrimite (nici aici, nici in lansator).
# - raspunsul = textul ultimei ture "ChatGPT said:", fara titlul ei, fara mesajul nostru si fara barele paginii; gata dupa
#   CITIRI_IDENTICE citiri identice consecutive fara buton Stop.
# - o singura definitie a regulilor de refuz: functia JavaScript `refuz` (JS_BAZA), folosita si la verificarile dinainte, si in
#   poarta atomica de la Send.
# ASCII only.
import os, re, sys, time
from urllib.parse import urlparse

CDP = "http://127.0.0.1:9333"
GAZDA = "chatgpt.com"
TINTA_NOU = "https://chatgpt.com/"
RE_CONV = re.compile(r"https://chatgpt\.com/c/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}")
MODEL_CERUT = "6.3 Astra Extra High"      # forma acceptata: [ChatGPT ]6.3 Astra Extra High (spatiile normalizate); orice altceva = refuz
BRIEF_ROOTS = [r"C:\Users\Public\paw-data\brief", r"C:\Users\Public\erp_review"]
MAX_CAR = 200000          # ca la gem
PAS_MS = 2000             # o citire a raspunsului la 2 s
CITIRI_IDENTICE = 5       # raspunsul e gata dupa 5 citiri identice consecutive si fara buton Stop
PAGINA_S = 60             # cat asteptam caseta + butonul modelului dupa deschiderea paginii
TEXT_S = 5                # cat asteptam ca editorul sa arate textul scris
CONFIRMARE_S = 30         # cat asteptam tura noua "You said:" dupa Send
PAS_SCURT_MS = 500
RE_GANDIRE = re.compile(r"(?:Thought|Reasoned) for [0-9][0-9a-z ]{0,20}")   # antetul ingropat al rationamentului ("Thought for 12s")
SPATII = re.compile("[ \t\n\r\f]+")


class GptEroare(Exception):
    def __init__(self, cod, detaliu=""):
        super().__init__(cod)
        self.cod = cod
        self.detaliu = detaliu


def spune(*a):
    sys.stdout.write(" ".join(str(x) for x in a) + "\n")
    sys.stdout.flush()


def ascii_(s, n=200):
    return (s or "").encode("ascii", "replace").decode("ascii")[:n]


def normalizeaza(t):
    # aceeasi regula ca `norm` din JS_BAZA: orice sir de spatii albe HTML (spatiu, \t, \n, \r, \f) -> un spatiu, capetele fara el.
    # Nimic altceva nu se elimina (NBSP, caractere fara latime etc. se compara exact).
    return SPATII.sub(" ", t or "").strip(" ")


def citeste_brief(cale, roots=None):
    # aparare in adancime: lansatorul a validat deja calea (UNC/ADS/reparse/radacini); aici doar radacina + .md + marime
    roots = BRIEF_ROOTS if roots is None else roots
    try:
        full = os.path.realpath(cale)
    except Exception:
        raise GptEroare("brief_invalid", "cale nerezolvabila")
    ok = any(os.path.normcase(full).startswith(os.path.normcase(os.path.realpath(r)).rstrip("\\") + "\\") for r in roots)
    if not ok:
        raise GptEroare("brief_invalid", "in afara radacinilor: " + full)
    if not full.lower().endswith(".md"):
        raise GptEroare("brief_invalid", "nu e .md")
    try:
        if os.path.getsize(full) > MAX_CAR * 4 + 3:
            raise GptEroare("brief_invalid", "peste %d caractere" % MAX_CAR)
        with open(full, "r", encoding="utf-8-sig") as f:
            brut = f.read(MAX_CAR + 1)
    except GptEroare:
        raise
    except Exception as e:
        raise GptEroare("brief_invalid", "necitibil: " + type(e).__name__)
    if len(brut) > MAX_CAR:
        raise GptEroare("brief_invalid", "peste %d caractere" % MAX_CAR)
    text = brut.strip()
    if not text:
        raise GptEroare("brief_invalid", "gol")
    return text


def tinta_valida(t):
    return t == TINTA_NOU or bool(RE_CONV.fullmatch(t or ""))


def e_tab_chatgpt(url):
    try:
        u = urlparse(url)
    except Exception:
        return False
    return u.scheme == "https" and (u.hostname or "").lower() == GAZDA


def curata_raspuns(t):
    # doar antetul rationamentului de pe PRIMA linie ("Thought for 1m 5s"); restul raspunsului ramane neatins
    linii = (t or "").strip().split("\n")
    if linii and RE_GANDIRE.fullmatch(linii[0].strip()):
        linii = linii[1:]
    return "\n".join(linii).strip()


def url_final(real, tinta):
    # dupa trimitere, URL-ul real al tabului e singura sursa a GPT_CHAT_URL; o lucrare continuata ramane pe aceeasi conversatie
    if not RE_CONV.fullmatch(real or ""):
        raise GptEroare("url_invalid", "url-ul conversatiei lipseste dupa trimitere")
    if tinta != TINTA_NOU and real != tinta:
        raise GptEroare("url_invalid", "conversatia s-a schimbat")
    return real


# --- JavaScript: o singura definitie pentru citirea paginii si pentru regulile de refuz ---
JS_BAZA = r"""
const U = 'You said:', A = 'ChatGPT said:';
const norm = (t) => (t || '').replace(/[ \t\n\r\f]+/g, ' ').replace(/^ | $/g, '');
const normModel = (t) => (t || '').replace(/\s+/g, ' ').trim();
const vizibil = (el) => {
  if (!el) return false;
  const b = el.getBoundingClientRect();
  return b.width > 0 && b.height > 0 && getComputedStyle(el).visibility === 'visible';
};
// titlul unei ture e ascuns VIZUAL (clasa sr-only: randat, 1x1 px). Un paragraf vizibil cu acelasi text (ex. in raspuns) nu e titlu.
const srAscuns = (el) => {
  if (!el.getClientRects().length) return false;
  const b = el.getBoundingClientRect();
  const cs = getComputedStyle(el);
  return (b.width <= 1 && b.height <= 1) || /^rect\(0(px)?,? 0(px)?,? 0(px)?,? 0(px)?\)$/.test(cs.clip);
};
// radacinile zonelor editabile (un editor ProseMirror are copii editabili; se numara doar radacina)
const editoare = () => Array.from(document.querySelectorAll('[contenteditable]'))
  .filter((e) => e.isContentEditable && !(e.parentElement && e.parentElement.isContentEditable));
const candidat = (eds) => {
  if (eds.length === 1) return eds[0];
  if (eds.length > 1) return null;
  return document.querySelector('form .ProseMirror, form [role=textbox], form [contenteditable]');
};
const blocaj = (ed) => {
  if (!ed) return '';
  const f = ed.closest('form');
  if (!f) return 'fara_formular';
  const ph = ed.querySelector('[data-placeholder]');
  const et = (ed.getAttribute('aria-label') || '') + ' ' + (ph ? ph.getAttribute('data-placeholder') || '' : '');
  if (/read-only/i.test(et)) return 'read_only';
  if (f.closest('[inert]') || ed.closest('[inert]')) return 'formular_inert';
  if (!ed.isContentEditable) return 'editor_needitabil';
  if (!vizibil(ed)) return 'editor_ascuns';
  return '';
};
const ATAS = 'img, picture, video, audio, canvas, object, embed, iframe, [data-testid*="attachment" i], ' +
  '[data-testid*="file-tile" i], [aria-label^="Remove" i]';
const semn = (el) => el.tagName.toLowerCase() + (el.getAttribute('class') ? '.' + el.getAttribute('class').trim().split(/\s+/).join('.') : '') +
  (el.getAttribute('aria-label') ? '[aria-label=' + el.getAttribute('aria-label') + ']' : '') +
  (el.getAttribute('data-testid') ? '[data-testid=' + el.getAttribute('data-testid') + ']' : '');
const marcaje = (rad, ed) => {
  const rez = [], vizibile = { u: 0, a: 0 };
  const w = document.createTreeWalker(rad, NodeFilter.SHOW_TEXT);
  for (let n = w.nextNode(); n; n = w.nextNode()) {
    const t = n.data.trim();
    if (t !== U && t !== A) continue;
    let el = n.parentElement;
    if (!el || el.textContent.trim() !== t) continue;
    if ((ed && ed.contains(el)) || el.closest('form')) continue;
    let ascuns = false;
    for (let x = el, k = 0; x && x !== rad && k < 4 && x.textContent.trim() === t; x = x.parentElement, k++) {
      if (srAscuns(x)) { ascuns = true; el = x; break; }
    }
    if (!ascuns) { vizibile[t === U ? 'u' : 'a']++; continue; }
    rez.push({ el, rol: t === U ? 'u' : 'a' });
  }
  return { rez, vizibile };
};
// tura = cel mai mare stramos al titlului care nu mai contine alt titlu, caseta sau formularul
const tura = (h, toate, rad, ed) => {
  let c = h;
  while (c.parentElement && c.parentElement !== rad) {
    const p = c.parentElement;
    if (toate.some((m) => m.el !== h && p.contains(m.el))) break;
    if ((ed && p.contains(ed)) || p.tagName === 'FORM' || p.querySelector('form')) break;
    c = p;
  }
  return c;
};
const textTura = (h, toate, rad, ed, marcaj) => {
  const t = tura(h, toate, rad, ed).innerText || '';
  const i = t.indexOf(marcaj);
  return i >= 0 ? t.slice(i + marcaj.length) : t;
};
const stare = () => {
  const eds = editoare();
  const ed = candidat(eds);
  const f = ed ? ed.closest('form') : null;
  const rad = document.querySelector('main') || document.body;
  const s = { url: location.href, editoare: eds.length, blocaj: blocaj(ed),
              text_editor: eds.length === 1 ? (eds[0].innerText || '') : null };
  const mb = Array.from(document.querySelectorAll('button[aria-label="Select ChatGPT model"]')).filter(vizibil);
  s.model_n = mb.length;
  s.model_text = mb.length === 1 ? (mb[0].innerText || '') : '';
  const send = f ? Array.from(f.querySelectorAll('button[aria-label="Send"]')).filter(vizibil) : [];
  s.send_n = send.length;
  s.send_activ = send.length === 1 && !send[0].disabled && send[0].getAttribute('aria-disabled') !== 'true';
  s.stop_n = Array.from((f || document).querySelectorAll('button[aria-label^="Stop"]')).filter(vizibil).length;
  const at = f ? Array.from(f.querySelectorAll(ATAS)) : [];
  const fis = f ? Array.from(f.querySelectorAll('input[type=file]')).filter((x) => x.files && x.files.length > 0) : [];
  s.atasamente = at.length + fis.length;
  s.atasamente_detalii = at.concat(fis).slice(0, 5).map(semn);
  s.login = location.pathname.indexOf('/auth') === 0 || !!document.querySelector('[data-testid="login-button"]') ||
    Array.from(document.querySelectorAll('button, a')).some((b) => vizibil(b) && /^log in$/i.test((b.innerText || '').trim()));
  s.dom_vechi = !!document.querySelector('#prompt-textarea, [data-testid="send-button"], [data-testid="stop-button"], [data-message-author-role]');
  const m = marcaje(rad, ed);
  s.user_n = m.rez.filter((x) => x.rol === 'u').length;
  s.asist_n = m.rez.filter((x) => x.rol === 'a').length;
  s.vizibile_u = m.vizibile.u;
  s.vizibile_a = m.vizibile.a;
  const ult = m.rez.length ? m.rez[m.rez.length - 1] : null;
  const ultU = m.rez.filter((x) => x.rol === 'u').pop();
  s.ultim_rol = ult ? ult.rol : '';
  s.text_user = ultU ? textTura(ultU.el, m.rez, rad, ed, U) : null;
  s.raspuns = ult && ult.rol === 'a' ? textTura(ult.el, m.rez, rad, ed, A) : null;
  s.semn_u = ultU ? semn(ultU.el) : '';
  s.semn_a = ult && ult.rol === 'a' ? semn(ult.el) : '';
  return [s, { send: send.length === 1 ? send[0] : null }];
};
// a = { model, text (normalizat sau null = nu se compara), user_n / asist_n (-1 = nu se compara), faza ('inainte' | 'trimite') }
const refuz = (s, a) => {
  if (s.login) return ['login_cerut', 'pagina cere autentificare in ChatGPT'];
  if (s.dom_vechi) return ['dom_vechi', 'pagina are elementele de dinainte de 23.12 (#prompt-textarea / send-button / data-message-author-role)'];
  if (s.editoare > 1) return ['editor_multiplu', s.editoare + ' casete editabile - nu stiu care e ciorna'];
  if (s.blocaj) return ['conversatie_blocata', s.blocaj];
  if (s.editoare !== 1) return ['editor_lipsa', 'caseta de mesaj nu exista'];
  if (s.model_n !== 1) return ['model_gresit', 'butoane "Select ChatGPT model" vizibile: ' + s.model_n];
  const esc = a.model.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  if (!new RegExp('^(?:ChatGPT )?' + esc + '$').test(normModel(s.model_text))) {
    return ['model_gresit', 'afisat: "' + normModel(s.model_text).slice(0, 80) + '", cerut: "' + a.model + '"'];
  }
  if (s.stop_n > 0) return ['gpt_ocupat', 'ChatGPT inca scrie (buton Stop)'];
  if (s.atasamente > 0) return ['ciorna_cu_atasamente', s.atasamente + ' semne de atasament: ' + s.atasamente_detalii.join(' ')];
  if (a.user_n >= 0 && (s.user_n !== a.user_n || s.asist_n !== a.asist_n)) {
    return ['pagina_schimbata', 'ture ' + s.user_n + '/' + s.asist_n + ', asteptat ' + a.user_n + '/' + a.asist_n];
  }
  if (a.text !== null) {
    const t = norm(s.text_editor);
    if (t !== a.text) {
      let i = 0;
      while (i < t.length && i < a.text.length && t[i] === a.text[i]) i++;
      return ['text_neintrat', 'caseta difera de brief (' + t.length + '/' + a.text.length + ' car. normalizate, prima diferenta la ' + i + ')'];
    }
  }
  if (a.faza === 'trimite') {
    if (s.send_n !== 1) return ['buton_trimite', 'butoane "Send" vizibile: ' + s.send_n];
    if (!s.send_activ) return ['buton_trimite', 'butonul "Send" e inactiv'];
  }
  return null;
};
"""
JS_STARE = "() => {" + JS_BAZA + "\nreturn stare()[0];\n}"
JS_VERIFICA = "(a) => {" + JS_BAZA + "\nconst s = stare()[0];\nreturn { s: s, r: refuz(s, a) };\n}"
# scrierea: selecteaza tot continutul casetei, il sterge si insereaza brief-ul (o singura operatie insertText)
JS_SCRIE = "(t) => {" + JS_BAZA + r"""
const eds = editoare();
if (eds.length !== 1) return 'casete editabile: ' + eds.length;
const ed = eds[0];
ed.focus();
const sel = window.getSelection();
const rg = document.createRange();
rg.selectNodeContents(ed);
sel.removeAllRanges();
sel.addRange(rg);
if (norm(ed.innerText) !== '') document.execCommand('delete', false);
if (!document.execCommand('insertText', false, t)) return 'insertText refuzat de pagina';
return '';
}"""
# poarta atomica: ultima verificare (aceeasi functie `refuz`) si click pe Send in acelasi apel, fara nimic intre ele
JS_TRIMITE = "(a) => {" + JS_BAZA + r"""
const [s, el] = stare();
const r = refuz(s, a);
if (r) return { r: r, trimis: false };
el.send.click();
return { r: null, trimis: true };
}"""


def asteptari(model, text=None, user_n=-1, asist_n=-1, faza="inainte"):
    return {"model": model, "text": text, "user_n": user_n, "asist_n": asist_n, "faza": faza}


def verifica(pg, a):
    v = pg.evaluate(JS_VERIFICA, a)
    return v["s"], v["r"]


def asteapta_pagina(pg, a, secunde=None, ceas=time.monotonic):
    # pagina proaspat deschisa: caseta si butonul modelului apar dupa incarcare. Refuzurile definitive opresc imediat;
    # celelalte se reiau pana la `secunde`, apoi ultimul refuz devine eroarea.
    secunde = PAGINA_S if secunde is None else secunde
    t0 = ceas()
    while True:
        s, r = verifica(pg, a)
        if not r:
            return s
        if r[0] in ("login_cerut", "dom_vechi", "editor_multiplu") or ceas() - t0 >= secunde:
            raise GptEroare(r[0], r[1])
        pg.wait_for_timeout(PAS_SCURT_MS)


def confirma_trimiterea(citeste, asteapta, inainte_user, secunde=None, ceas=time.monotonic):
    # Send a plecat doar daca apare EXACT o tura noua "You said:". Orice altceva in termen = stare necunoscuta (nu se retrimite).
    secunde = CONFIRMARE_S if secunde is None else secunde
    t0 = ceas()
    ultima = None
    while ceas() - t0 < secunde:
        asteapta(PAS_SCURT_MS)
        s = citeste()
        ultima = s
        if s["user_n"] == inainte_user + 1:
            return s
        if s["user_n"] > inainte_user + 1:
            raise GptEroare("trimitere_incerta", "%d ture noi in loc de una - nu retrimit" % (s["user_n"] - inainte_user))
    n = ultima["user_n"] if ultima else "?"
    raise GptEroare("trimitere_incerta", "nicio tura noua dupa %ds (ture: %s, inainte %d) - stare necunoscuta, nu retrimit"
                    % (secunde, n, inainte_user))


def asteapta_raspuns(citeste, asteapta, inainte_asist, maxs, ceas=time.monotonic):
    """citeste() -> starea paginii (dict din JS_STARE); intoarce (text, complet). Raspunsul nou = o tura "ChatGPT said:" in plus fata
    de inainte de trimitere, ultima tura a paginii; complet = CITIRI_IDENTICE citiri identice consecutive (nevide), fara buton Stop."""
    t0 = ceas()
    ultim = None
    identice = 0
    while ceas() - t0 < maxs:
        asteapta(PAS_MS)
        s = citeste()
        if s["asist_n"] <= inainte_asist or s["ultim_rol"] != "a":
            identice = 0
            continue
        cur = curata_raspuns(s["raspuns"])
        if cur and cur == ultim:
            identice += 1
        else:
            identice = 1 if cur else 0
        ultim = cur
        if identice >= CITIRI_IDENTICE and s["stop_n"] == 0:
            return cur, True
    return (ultim or ""), False


def trimite(pg, text, maxs, tinta=TINTA_NOU, model=MODEL_CERUT, faza=None):
    """faza: lista cu un element, actualizata pe parcurs ('inainte' -> 'trimis' -> 'confirmat'), ca apelantul sa stie ce s-a
    intamplat daca apare o exceptie (inainte = nimic plecat)."""
    faza = faza if faza is not None else ["inainte"]
    if not tinta_valida(tinta):
        raise GptEroare("url_invalid", "tinta refuzata")
    pg.goto(tinta, wait_until="domcontentloaded", timeout=60000)

    def verifica_url():
        # o conversatie disparuta / a altui cont ajunge la alt url (redirect al serverului sau al aplicatiei web): refuz
        if tinta != TINTA_NOU and pg.url != tinta:
            raise GptEroare("url_invalid", "conversatia nu mai e disponibila (pagina a ajuns la alt url)")
        if tinta == TINTA_NOU and (urlparse(pg.url).path != "/" or not e_tab_chatgpt(pg.url)):
            raise GptEroare("url_invalid", "chatul nou a ajuns la alt url")
    verifica_url()
    try:
        s = asteapta_pagina(pg, asteptari(model))
    except GptEroare:
        verifica_url()              # un url schimbat explica mai bine refuzul (ex. caseta lipsa pe pagina de eroare)
        raise
    verifica_url()
    if tinta == TINTA_NOU:
        if s["user_n"] or s["asist_n"]:
            raise GptEroare("pagina_schimbata", "chatul nou are deja mesaje")
    inainte_user, inainte_asist = s["user_n"], s["asist_n"]
    norm = normalizeaza(text)
    r = pg.evaluate(JS_SCRIE, text)
    if r:
        raise GptEroare("text_neintrat", r)
    a = asteptari(model, norm, inainte_user, inainte_asist, "trimite")
    t0 = time.monotonic()
    while True:                     # editorul poate aplica textul cu o mica intarziere
        pg.wait_for_timeout(PAS_SCURT_MS)
        s, r = verifica(pg, a)
        if not r or r[0] not in ("text_neintrat", "buton_trimite") or time.monotonic() - t0 >= TEXT_S:
            break
    if r:
        raise GptEroare(r[0], r[1])
    rez = pg.evaluate(JS_TRIMITE, a)
    if not rez.get("trimis"):
        r = rez.get("r") or ["pagina_schimbata", "poarta de trimitere a refuzat"]
        raise GptEroare(r[0], r[1])
    faza[0] = "trimis"
    spune("GPT_MODEL:", ascii_(s["model_text"].strip(), 80))
    spune("TRIMIS (%d car.); astept confirmarea si raspunsul..." % len(text))
    sc = confirma_trimiterea(lambda: pg.evaluate(JS_STARE), pg.wait_for_timeout, inainte_user)
    faza[0] = "confirmat"
    if normalizeaza(sc["text_user"]) != norm:
        spune("GPT_AVERTISMENT text_afisat_diferit: tura noua are %d car. normalizate, brief-ul %d (mesajul a plecat; se continua)"
              % (len(normalizeaza(sc["text_user"])), len(norm)))
    t1 = time.monotonic()
    rasp, complet = asteapta_raspuns(lambda: pg.evaluate(JS_STARE), pg.wait_for_timeout, inainte_asist, maxs)
    spune("=== RASPUNS (%d car., %ds) ===" % (len(rasp), int(time.monotonic() - t1)))
    spune(rasp)
    if not complet:
        raise GptEroare("timeout_raspuns", "raspuns incomplet dupa %ds (partial mai sus)" % maxs)
    return url_final(pg.url, tinta)


def ruleaza_trimite(ctx, text, maxs, tinta=TINTA_NOU, model=MODEL_CERUT):
    # tab nou in contextul dat; inchis daca nimic n-a plecat sau daca totul e complet; altfel pastrat pentru om
    pg = ctx.new_page()
    faza = ["inainte"]
    ok = False
    try:
        try:
            pg.bring_to_front()
        except Exception:
            pass
        url = trimite(pg, text, maxs, tinta, model, faza)
        ok = True
        return url
    except GptEroare:
        raise
    except Exception as e:
        det = (type(e).__name__ + ": " + str(e)).splitlines()[0][:300] if str(e) else type(e).__name__
        if faza[0] == "trimis":
            raise GptEroare("trimitere_incerta", "eroare dupa Send, inainte de confirmare (" + det + ") - nu retrimit")
        if faza[0] == "confirmat":
            raise GptEroare("raspuns_necitit", "mesajul a plecat, raspunsul nu a putut fi citit (" + det + ")")
        raise GptEroare("eroare_playwright", det)
    finally:
        if ok or faza[0] == "inainte":
            try:
                pg.close()
            except Exception:
                pass
        else:
            try:
                spune("GPT_TAB_PASTRAT", pg.url)
            except Exception:
                pass


def stare(pg):
    s, r = verifica(pg, asteptari(MODEL_CERUT))
    spune("URL:", ascii_(s["url"], 120))
    spune("model afisat:", ascii_(" ".join((s["model_text"] or "").split()), 80), "| butoane model:", s["model_n"],
          "| cerut:", MODEL_CERUT)
    spune("casete editabile:", s["editoare"], "| blocaj:", s["blocaj"] or "-", "| login cerut:", s["login"],
          "| DOM vechi:", s["dom_vechi"])
    spune("Send vizibile:", s["send_n"], "(activ: %s)" % s["send_activ"], "| Stop vizibile:", s["stop_n"],
          "| semne de atasament:", s["atasamente"], " ".join(ascii_(x, 120) for x in s["atasamente_detalii"]))
    spune("ture (titluri ascunse): You said:", s["user_n"], "/ ChatGPT said:", s["asist_n"], "| titluri VIZIBILE ignorate:",
          s["vizibile_u"], "/", s["vizibile_a"], "| ultima tura:", s["ultim_rol"] or "-")
    spune("semnatura titlu You said:", ascii_(s["semn_u"], 160) or "-")
    spune("semnatura titlu ChatGPT said:", ascii_(s["semn_a"], 160) or "-")
    spune("lungimi (fara text): ultimul mesaj al nostru", len(s["text_user"] or ""), "car. | ultimul raspuns",
          len(curata_raspuns(s["raspuns"])), "car. | caseta", len(s["text_editor"] or ""), "car.")
    if r:
        spune("paza: REFUZ", r[0], ascii_(r[1], 300))
    else:
        spune("paza: OK (trimite ar continua pe o pagina ca aceasta)")


def alege_tab(pagini, url=None):
    pg = [x for x in pagini if e_tab_chatgpt(x.url)]
    if url:
        pg = [x for x in pg if x.url == url]
    if not pg:
        raise GptEroare("fara_tab_chatgpt", "nu exista tab https://" + GAZDA + (" cu url-ul dat" if url else "") + " in Edge 9333")
    if len(pg) > 1:
        raise GptEroare("mai_multe_taburi_chatgpt", "%d taburi; da url-ul exact: %s" % (len(pg), " ".join(ascii_(x.url, 80) for x in pg)))
    return pg[0]


def main(argv):
    cmd = argv[1] if len(argv) > 1 else "stare"
    if cmd not in ("stare", "trimite"):
        raise GptEroare("comanda_necunoscuta", ascii_(cmd, 40))
    text, maxs, tinta = None, 600, TINTA_NOU
    if cmd == "trimite":
        if len(argv) < 3:
            raise GptEroare("brief_invalid", "lipseste calea brief-ului")
        text = citeste_brief(argv[2])
        if len(argv) > 3:
            try:
                maxs = max(30, min(int(argv[3]), 3600))
            except ValueError:
                raise GptEroare("brief_invalid", "secunde_max invalid")
        if len(argv) > 4:
            tinta = argv[4]
        if not tinta_valida(tinta):
            raise GptEroare("url_invalid", "tinta refuzata")
    from playwright.sync_api import sync_playwright
    with sync_playwright() as p:
        try:
            b = p.chromium.connect_over_cdp(CDP)
        except Exception as e:
            raise GptEroare("cdp_indisponibil", type(e).__name__)
        if cmd == "stare":
            stare(alege_tab([x for c in b.contexts for x in c.pages], argv[2] if len(argv) > 2 else None))
            return
        if not b.contexts:
            raise GptEroare("cdp_indisponibil", "Edge fara context de navigare")
        url = ruleaza_trimite(b.contexts[0], text, maxs, tinta)
        spune("GPT_CHAT_URL", url)


if __name__ == "__main__":
    try:
        if hasattr(sys.stdout, "reconfigure"):
            sys.stdout.reconfigure(encoding="utf-8")
        main(sys.argv)
    except GptEroare as e:
        spune("GPT_EROARE", e.cod, e.detaliu)
        sys.exit(3)
    except Exception as e:
        spune("GPT_EROARE", "eroare_playwright", (type(e).__name__ + ": " + str(e)).splitlines()[0][:300] if str(e) else type(e).__name__)
        sys.exit(3)
