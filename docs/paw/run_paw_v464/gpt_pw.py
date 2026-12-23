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
#   se ating. Nu se inchide Edge, nu se da reload. Tabul se inchide la final DOAR daca nimic n-a plecat (refuz explicit al portii)
#   sau daca raspunsul e complet; in rest (inclusiv o eroare chiar in apelul care apasa Send) ramane deschis (GPT_TAB_PASTRAT).
# - inainte de orice scriere in caseta: autentificat, pagina noua (nu cea veche), conversatia ceruta (URL), o singura caseta,
#   conversatia primeste mesaje, modelul afisat = MODEL_CERUT (alt model / alt efort = refuz, nimic trimis), ChatGPT nu scrie,
#   fara atasamente, iar formularul casetei are EXACT o structura calibrata pe pagina reala (AMPRENTE_FORM; JS `amprenta`:
#   formularul si tot subarborele lui, vizibil sau ascuns, inclusiv shadow root-urile deschise, cu atribute exacte, starea
#   campurilor, CSS generat, imagini CSS cu numele proprietatii, template, texte exacte; fara continutul casetei): orice
#   diferenta = forma_necunoscuta (criteriul e "structura cunoscuta", nu "n-am gasit semne de atasament"). Continutul casetei:
#   doar P / BR / SPAN / DIV editabile, fara shadow root / template, iar dupa scriere fiecare rand (copil direct al casetei, cu
#   tot subarborele, in ordine) = o forma calibrata (LINII_CASETA). Continut CSS din contoare / ghilimele = refuz. Limite ramase: un atasament tinut DOAR in memoria aplicatiei (fara nicio urma in formular), intr-un shadow root
#   INCHIS, in AFARA elementului form, sau o restilizare din foile de stil a elementelor existente fara continut / imagine (fara
#   schimbare de structura / clase / atribute / stare) nu se vad; proba manuala cu fisier de la calibrare + verificarea de dupa
#   Send (tura mesajului nostru nu are semne de atasament).
# - textul intra intreg si cu structura lui: forma canonica a casetei (randuri, indentare, spatii interioare; doar randurile goale
#   si spatiile de la capat de rand se ignora, innerText pune randuri goale intre paragrafe) = forma canonica a brief-ului, iar
#   tot textul casetei (textContent, inclusiv ce e ascuns) fara spatii albe = brief-ul fara spatii albe. In caseta: doar P / BR /
#   SPAN / DIV editabile (o "pastila" needitabila = editor_continut_necunoscut), dupa scriere doar randurile calibrate.
# - ultima verificare (inclusiv URL-ul) si apasarea pe Send se fac in ACELASI apel JavaScript (nicio alta operatie intre ele).
# - dupa Send: trimiterea e confirmata doar de aparitia UNEI ture noi "You said:" cu EXACT brief-ul (forma canonica; un mesaj
#   restrans se extinde cu butonul "Show more" din tura STRICTA a mesajului, intr-un apel care verifica si conversatia / turele);
#   altfel GPT_EROARE trimitere_incerta, iar nimic nu se retrimite (nici aici, nici in lansator).
# - de la Send pana la rezultat, O SINGURA urmarire (clasa Urmarire) verifica FIECARE citire: autentificat, aceeasi conversatie
#   (prima vazuta dupa Send la chat nou, tinta la continuare), exact tura noastra, cel mult o tura noua de raspuns.
# - raspunsul = textul turei "ChatGPT said:" de dupa a noastra, fara titlul ei, fara mesajul nostru, fara barele paginii si fara
#   textul butoanelor / barelor de unelte din tura (structura textului, inclusiv in <pre>, ramane); gata dupa CITIRI_IDENTICE
#   citiri identice CONSECUTIVE fara buton Stop, apoi o verificare finala (tura noastra arata tot brief-ul, raspunsul neschimbat,
#   aceeasi conversatie).
# - o singura definitie a regulilor de refuz: functia JavaScript `refuz` (JS_BAZA), folosita si la verificarile dinainte, si in
#   poarta atomica de la Send. Forma canonica are doua implementari (JS `canon`, Python `canonic`): test de paritate.
# ASCII only.
import hashlib, json, os, re, sys, time
from urllib.parse import urlparse

CDP = "http://127.0.0.1:9333"
GAZDA = "chatgpt.com"
TINTA_NOU = "https://chatgpt.com/"
RE_CONV = re.compile(r"https://chatgpt\.com/c/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}")
MODEL_CERUT = "6.3 Astra Extra High"      # forma acceptata: [ChatGPT ]6.3 Astra Extra High (spatiile normalizate); orice altceva = refuz
# amprentele EXACTE ale formularului casetei (JS `amprenta`), calibrate pe pagina reala: RUNBOOK pasul 0, liniile AMPRENTA_JSON din
# `stare`, pe chat nou si pe o conversatie, cu caseta goala si cu un text scris de mana (netrimis). Se adauga DOAR prin PR, ca
# json.loads pe textul ASCII din AMPRENTA_JSON. Lista goala = orice formular e refuzat (forma_necunoscuta) pana la calibrare.
AMPRENTE_FORM = []
# formele de RAND permise in caseta dupa scriere (JS `caseta` / `schelet`: fiecare copil direct al casetei cu tot subarborele -
# elemente cu atribute, stare, CSS generat, in ordine; textul = "#t"), calibrate la pasul 0 din linia CASETA_JSON a lui `stare`
# cu un text lipit de mana (mai multe randuri, un rand gol, un rand indentat), netrimis. Tot prin PR. Lista goala = orice text
# scris e refuzat (editor_continut_necunoscut) pana la calibrare.
LINII_CASETA = []
BRIEF_ROOTS = [r"C:\Users\Public\paw-data\brief", r"C:\Users\Public\erp_review"]
MAX_CAR = 200000          # ca la gem
PAS_MS = 2000             # o citire a raspunsului la 2 s
CITIRI_IDENTICE = 5       # raspunsul e gata dupa 5 citiri identice consecutive, toate fara buton Stop
PAGINA_S = 60             # cat asteptam caseta + butonul modelului dupa deschiderea paginii
TEXT_S = 5                # cat asteptam ca editorul / tura noastra sa arate textul scris
CONFIRMARE_S = 30         # cat asteptam tura noua "You said:" dupa Send
PAS_SCURT_MS = 500
RE_GANDIRE = re.compile(r"(?:Thought|Reasoned|Worked) for [0-9][0-9a-z ]{0,20}")   # antetul ingropat al rationamentului
SPATII = re.compile("[ \t\n\r\f]+")
DEFINITIVE = ("login_cerut", "dom_vechi", "editor_multiplu", "url_invalid")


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


def canonic(t):
    # aceeasi regula ca `canon` din JS_BAZA (test de paritate): CR / CRLF -> LF; randurile goale (doar spatii / taburi) dispar;
    # spatiile / taburile de la CAPATUL fiecarui rand dispar. Indentarea, spatiile interioare si ordinea randurilor raman exact.
    linii = (t or "").replace("\r\n", "\n").replace("\r", "\n").split("\n")
    return "\n".join(l.rstrip(" \t") for l in linii if l.strip(" \t"))


def compact(t):
    # aceeasi regula ca `compact` din JS_BAZA: tot textul fara spatii albe HTML (spatiu, \t, \n, \r, \f)
    return SPATII.sub("", t or "")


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
const U = 'You said:', A = 'ChatGPT said:', NOU = 'https://chatgpt.com/';
const TAGURI_EDITOR = ['P', 'BR', 'SPAN', 'DIV'];
// in textul unei ture nu intra butoanele si barele de unelte (Copy / Retry / Show more / "Thought for ..." etc.)
const EXCLUS = 'button, [role="button"], [role="toolbar"], [role="menu"], [role="menubar"], [role="dialog"], [role="tooltip"]';
const norm = (t) => (t || '').replace(/[ \t\n\r\f]+/g, ' ').replace(/^ | $/g, '');
const canon = (t) => (t || '').replace(/\r\n?/g, '\n').split('\n').map((l) => l.replace(/[ \t]+$/, ''))
  .filter((l) => l.replace(/[ \t]/g, '') !== '').join('\n');
const compact = (t) => (t || '').replace(/[ \t\n\r\f]+/g, '');
const normModel = (t) => (t || '').replace(/\s+/g, ' ').trim();
const vizibil = (el) => {
  if (!el) return false;
  const b = el.getBoundingClientRect();
  return b.width > 0 && b.height > 0 && getComputedStyle(el).visibility === 'visible';
};
const randat = (el) => (el.checkVisibility ? el.checkVisibility() : el.getClientRects().length > 0);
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
// cautarea semnelor de atasament intra si in shadow root-urile DESCHISE, la orice adancime (querySelectorAll nu intra), r14
const adanc = (rad, sel) => {
  const rez = [];
  // si radacina insasi (ex. un semn pus chiar pe containerul turei), r15
  if (rad.nodeType === 1 && rad.matches(sel)) rez.push(rad);
  const umbla = (r) => {
    for (const x of r.querySelectorAll(sel)) rez.push(x);
    if (r.shadowRoot) umbla(r.shadowRoot);
    for (const h of r.querySelectorAll('*')) if (h.shadowRoot) umbla(h.shadowRoot);
  };
  umbla(rad);
  return rez;
};
const semn = (el) => el.tagName.toLowerCase() + (el.getAttribute('class') ? '.' + el.getAttribute('class').trim().split(/\s+/).join('.') : '') +
  (el.getAttribute('aria-label') ? '[aria-label=' + el.getAttribute('aria-label') + ']' : '') +
  (el.getAttribute('data-testid') ? '[data-testid=' + el.getAttribute('data-testid') + ']' : '');
// --- structura formularului casetei: AMPRENTA exacta, comparata cu cele calibrate pe pagina reala (r6-r7, Jakarinos r5-r6) ---
// Criteriul e "structura cunoscuta si verificata", nu "n-am gasit un canal de continut": amprenta cuprinde formularul INSUSI si
// TOT subarborele lui (vizibil sau ascuns), in afara continutului casetei, INCLUSIV interiorul shadow root-urilor deschise (la orice
// adancime, cu aceleasi verificari): fiecare element cu tagul, TOATE atributele cu valorile lor exacte (sortate), starea
// campurilor (.value, numarul de fisiere, .checked / .indeterminate, .selected pe fiecare optiune - deci selectia intreaga a
// unui select multiple), starea nativa de validare, continutul generat (content pe element si pe pseudo-elementele lui,
// inclusiv "" - existenta pseudo-elementului) si fiecare proprietate CSS cu imagine / url, cu NUMELE ei (vezi PSEUDO si
// RE_IMAGINE mai jos), continutul unui <template>, interiorul svg-urilor si fiecare nod text cu
// textul lui EXACT (spatiile incluse). Orice diferenta fata de TOATE amprentele calibrate = forma_necunoscuta.
// O singura normalizare: id-urile generate la fiecare incarcare (React ":r1:" / U+00AB...U+00BB, Radix "radix-...") din id / for /
// aria-* de referinta devin "<idN>", N = ordinea primei aparitii in amprenta; relatiile dintre referinte si tinte raman (un
// aria-labelledby mutat pe alt id schimba amprenta). style, texte, valori: exact, fara normalizare.
const ATR_REF = ['id', 'for', 'aria-controls', 'aria-labelledby', 'aria-describedby', 'aria-owns', 'aria-activedescendant',
  'aria-details', 'aria-errormessage', 'aria-flowto', 'form', 'list', 'popovertarget', 'headers'];
const idVolatil = (x) => /^:r[0-9a-z]+:$/.test(x) || /^radix-/.test(x) || (x.charCodeAt(0) === 171 && x.charCodeAt(x.length - 1) === 187);
const valAtr = (n, v, ids) => {
  if (ATR_REF.indexOf(n) < 0) return v;
  // literalul primeste "=" in fata (un id literal "<id1>" devine "=<id1>"), deci nu se confunda cu un id normalizat
  return v.split(/(\s+)/).map((x) => {
    if (x === '' || /^\s+$/.test(x)) return x;
    if (!idVolatil(x)) return '=' + x;
    if (!ids.has(x)) ids.set(x, '<id' + (ids.size + 1) + '>');
    return ids.get(x);
  }).join('');
};
// proprietatile CSS de imagine: oricare valoare diferita de none intra cu numele ei; in plus, ORICE alta proprietate calculata
// (toate, din lista browserului) a carei valoare contine o imagine / url (cursor, filter, clip-path ...) intra cu numele ei (r11)
const IMAGINI_CSS = ['background-image', 'mask-image', '-webkit-mask-image', 'mask-border-source', '-webkit-mask-box-image-source',
  'list-style-image', 'border-image-source', 'shape-outside'];
const RE_IMAGINE = /url\(|image\(|image-set\(|gradient\(|element\(|cross-fade\(|paint\(/i;
// pseudo-elementele citite: pe langa cele cu continut generat, si cele care pot purta imagini CSS (butonul unui input file,
// placeholderul ...); unul nesuportat de browser intoarce un stil gol (nimic in amprenta). Fiecare se citeste doar pe elementele
// unde poate exista (unde nu exista nu se afiseaza nimic): ::before / ::after doar cu `content` (verificat mai jos), ::marker doar
// pe un list-item, ::first-letter / ::first-line doar pe un element cu text, restul doar pe elementele lor. Pseudo-elementele
// de evidentiere (::selection, ::target-text, erorile de ortografie) nu pot afisa imagini sau continut (CSS Pseudo 4) si nu se citesc.
// r12: ::first-letter / ::first-line se citesc MEREU (textul lor poate veni din content-ul CSS al elementului sau al urmasilor,
// fara niciun nod text); controalele de derulare (::scroll-button in toate directiile, ::scroll-marker-group) pe orice container
// derulabil, ::scroll-marker pe orice element, ::picker(select) pe select, ::column pe un container cu coloane.
const DIRECTII = ['up', 'down', 'left', 'right', 'block-start', 'block-end', 'inline-start', 'inline-end'];
const PSEUDO = ['', '::before', '::after', '::marker', '::first-letter', '::first-line', '::placeholder', '::file-selector-button',
  '::backdrop', '::details-content', '::checkmark', '::picker-icon', '::picker(select)', '::scroll-marker',
  '::scroll-marker-group', '::column'].concat(DIRECTII.map((d) => '::scroll-button(' + d + ')'));
const potrivire = (el, s) => { try { return el.matches(s); } catch (e) { return false; } };
const derulant = (el, cs0) => /auto|scroll|hidden|overlay/.test((cs0.overflowX || '') + ' ' + (cs0.overflowY || ''));
const coloane = (el, cs0) => (cs0.columnCount && cs0.columnCount !== 'auto') || (cs0.columnWidth && cs0.columnWidth !== 'auto');
const PSEUDO_PE = {
  '::marker': (el, cs0) => /list-item/.test(cs0.display || ''),
  '::picker(select)': (el) => el.localName === 'select',
  '::scroll-marker-group': derulant,
  '::column': coloane,
  '::placeholder': (el) => el.localName === 'input' || el.localName === 'textarea',
  '::file-selector-button': (el) => el.localName === 'input' && el.type === 'file',
  '::backdrop': (el) => potrivire(el, ':modal') || potrivire(el, ':popover-open') || potrivire(el, ':fullscreen') || potrivire(el, ':open'),
  '::details-content': (el) => el.localName === 'details',
  '::checkmark': (el) => el.localName === 'option' || el.localName === 'input',
  '::picker-icon': (el) => el.localName === 'select'};
for (const d of DIRECTII) PSEUDO_PE['::scroll-button(' + d + ')'] = derulant;
// continutul generat si imaginile CSS ale unui element si ale pseudo-elementelor lui. Un `content` calculat din contoare
// (counter / counters) sau din ghilimele (open-quote / close-quote ...) depinde de stare din afara elementului (counter-reset /
// counter-increment ale stramosilor, quotes): textul afisat nu se poate citi din DOM, deci se numara in `dinamic` = refuz.
// Un element / pseudo-element afisat ca list-item are un marker cu text din list-style-type (si cu `content: normal`): tipul
// intra in amprenta (un sir = text exact); un tip calculat din contorul list-item (decimal, roman ...) = `dinamic` = refuz;
// doar simbolurile fixe (disc / circle / square / disclosure-*) si none sunt acceptate ca atare.
let dinamic = [];
const RE_DINAMIC = /counters?\(|open-quote|close-quote/;
const MARKER_FIX = ['none', 'disc', 'circle', 'square', 'disclosure-open', 'disclosure-closed'];
const cssGenerat = (el) => {
  const rez = [];
  const cs0 = getComputedStyle(el);
  // markerele de derulare ale coloanelor (::column::scroll-marker) nu se pot citi (stil gol) = refuz
  if (coloane(el, cs0) && cs0.scrollMarkerGroup && cs0.scrollMarkerGroup !== 'none')
    dinamic.push(el.localName + '::column::scroll-marker (scroll-marker-group=' + cs0.scrollMarkerGroup + ')');
  // r13: pseudo-elementele IMBRICATE (::details-content::before / ::after / ::marker, ::picker(select)::before / ::after /
  // ::backdrop / ::first-letter ...) nu se citesc fiabil: orice <details> si orice select personalizat (appearance:
  // base-select) din formular = refuz
  if (el.localName === 'details') dinamic.push('details (pseudo-elemente imbricate in ::details-content)');
  if (el.localName === 'select' && /base-select/.test(cs0.appearance || ''))
    dinamic.push('select appearance=' + cs0.appearance + ' (pseudo-elemente imbricate in ::picker(select))');
  for (const ps of PSEUDO) {
    if (PSEUDO_PE[ps] && !PSEUDO_PE[ps](el, cs0)) continue;
    const cs = ps ? getComputedStyle(el, ps) : cs0;
    const loc = ps || 'element';
    const c = cs.content;
    const areContinut = c && c !== 'none' && c !== 'normal';
    if (areContinut) {
      rez.push(loc + ' content=' + c);
      if (RE_DINAMIC.test(c)) dinamic.push(el.localName + loc + ' content=' + c);
    }
    // fara content nu exista pseudo-elementul (::before / ::after / ::scroll-marker / ::scroll-button)
    if ((ps === '::before' || ps === '::after' || ps === '::scroll-marker' || /^::scroll-button/.test(ps)) && !areContinut) continue;
    if (/list-item/.test(cs.display || '')) {
      const lt = cs.listStyleType;
      rez.push(loc + ' list-item list-style-type=' + lt + ' list-style-position=' + cs.listStylePosition);
      if (MARKER_FIX.indexOf(lt) < 0 && lt[0] !== '"') dinamic.push(el.localName + loc + ' marker list-style-type=' + lt);
      // markerul unui pseudo-element (::before::marker) nu se poate citi separat = refuz
      if (ps === '::before' || ps === '::after') dinamic.push(el.localName + loc + ' list-item (marker pe pseudo-element)');
    }
    for (let i = 0; i < cs.length; i++) {
      const p = cs[i];
      if (p === 'content') continue;
      const x = cs.getPropertyValue(p);
      if (IMAGINI_CSS.indexOf(p) >= 0 ? (x && x !== 'none') : RE_IMAGINE.test(x)) rez.push(loc + ' ' + p + '=' + x);
    }
  }
  return rez;
};
const REFLECTII = [['ariaLabelledByElements', 'aria-labelledby'], ['ariaDescribedByElements', 'aria-describedby'],
  ['ariaControlsElements', 'aria-controls'], ['ariaOwnsElements', 'aria-owns'], ['ariaFlowToElements', 'aria-flowto'],
  ['ariaDetailsElements', 'aria-details'], ['ariaErrorMessageElements', 'aria-errormessage'],
  ['ariaActiveDescendantElement', 'aria-activedescendant'], ['popoverTargetElement', 'popovertarget'],
  ['commandForElement', 'commandfor']];
const NS = { 'http://www.w3.org/1999/xhtml': '', 'http://www.w3.org/2000/svg': 'svg:', 'http://www.w3.org/1998/Math/MathML': 'math:' };
const numeNs = (ns, nume) => (ns === null ? '{}' : (Object.prototype.hasOwnProperty.call(NS, ns) ? NS[ns] : '{' + ns + '}')) + nume;
const amprentaEl = (el, ids) => {
  const p = [numeNs(el.namespaceURI, el.localName)];
  const atr = Array.from(el.attributes).map((a) => [(a.namespaceURI ? '{' + a.namespaceURI + '}' : '') + a.name, a])
    .sort((x, y) => (x[0] < y[0] ? -1 : (x[0] > y[0] ? 1 : 0)));
  for (const [k, a] of atr) p.push(k + '=' + JSON.stringify(a.namespaceURI ? a.value : valAtr(a.name, a.value, ids)));
  const t = el.localName;
  if (t === 'input' || t === 'textarea' || t === 'select') {
    p.push('.value=' + JSON.stringify(el.type === 'file' ? '' : String(el.value)));
    if (el.type === 'file') p.push('.fisiere=' + (el.files ? el.files.length : 0));
  }
  if (t === 'input') p.push('.checked=' + el.checked + ' .indeterminate=' + el.indeterminate);
  if (t === 'option') p.push('.selected=' + el.selected);      // selectia intreaga a unui select = .selected pe fiecare optiune
  // starea nativa de validare (setCustomValidity, required ...): steagurile adevarate + mesajul exact (r11); starea implicita
  // (valid, fara mesaj) nu se scrie
  if (el.validity && typeof el.validationMessage === 'string' && (!el.validity.valid || el.validationMessage !== '')) {
    const st = [];
    for (const k in el.validity) if (el.validity[k] === true) st.push(k);
    p.push('.validitate=' + st.join(',') + ' .mesaj=' + JSON.stringify(el.validationMessage));
  }
  // legaturi intre elemente setate prin PROPRIETATI (fara id-uri in atribut): tinta nu se vede in atribute = refuz ("dinamic").
  // Reflexia citeste atributul FARA namespace (un atribut cu acelasi nume intr-un namespace nu conteaza)
  for (const [prop, atrNume] of REFLECTII) {
    if (!(prop in el)) continue;
    const v = el[prop];
    const are = Array.isArray(v) ? v.length > 0 : !!v;
    if (are && !(el.getAttributeNS(null, atrNume) || '').trim()) dinamic.push(el.localName + ' .' + prop + ' fara atributul ' + atrNume);
  }
  for (const x of cssGenerat(el)) p.push('{' + x + '}');
  return p.join(' ');
};
// un rand pe nod: adancimea, apoi elementul / textul. Continutul casetei se inlocuieste cu un marcaj (casetei i se verifica
// separat structura, cu ACEEASI harta de id-uri - legaturile peste granita formular / caseta raman); shadow root-ul deschis al
// unui element si continutul unui <template> se parcurg ca un copil al lui ("#shadow-root open" / "#template-content"), cu
// aceleasi verificari (atribute, stare, CSS), inaintea copiilor obisnuiti.
const amprenta = (f, ed, ids) => {
  if (!f) return '';
  const linii = [];
  ids = ids || new Map();
  const umbla = (n, d) => {
    if (n.nodeType !== 1) { linii.push(d + ' ' + n.nodeName + ' ' + JSON.stringify(n.nodeValue)); return; }
    linii.push(d + ' ' + amprentaEl(n, ids));
    if (ed && n === ed) { linii.push((d + 1) + ' [continutul casetei]'); return; }
    if (n.shadowRoot) {
      // distribuirea MANUALA in sloturi (slot.assign) schimba continutul afisat fara urma in arbore = refuz
      if (n.shadowRoot.slotAssignment === 'manual') dinamic.push(n.localName + ' #shadow-root slotAssignment=manual');
      linii.push((d + 1) + ' #shadow-root ' + n.shadowRoot.mode + ' ' + n.shadowRoot.slotAssignment);
      for (const c of n.shadowRoot.childNodes) umbla(c, d + 2);
    }
    if (n.localName === 'template' && n.content) {
      linii.push((d + 1) + ' #template-content');
      for (const c of n.content.childNodes) umbla(c, d + 2);
    }
    for (const c of n.childNodes) umbla(c, d + 1);
  };
  umbla(f, 0);
  return linii.join('\n');
};
// continutul casetei (gramatica): (1) fiecare element = P / BR / SPAN / DIV editabil, fara shadow root (nici pe radacina casetei),
// fara id / referinte / atribute cu namespace, fara comentarii sau alte noduri (orice abatere = `straine`, refuz mereu); (2) MEREU
// (inainte si dupa scriere), fiecare COPIL DIRECT al
// casetei (un "rand": paragraf, sau text direct in radacina) are o forma = scheletul lui intreg - elementele cu toate atributele
// si valorile lor, starea si CSS-ul generat, in ordine, cu copiii in ordine si fiecare nod text inlocuit cu "#t" - care trebuie sa
// fie una calibrata (LINII_CASETA, pasul 0: text lipit de mana pe mai multe randuri, cu rand gol si indentat). Numarul de randuri
// e liber (depinde de text); structura fiecarui rand e exacta (un element in plus intr-un rand = alta forma). Lista goala =
// orice text scris e refuzat, si cand textul sta direct in radacina.
const schelet = (n, ids) => {
  if (n.nodeType === 3) return '#t';
  if (n.nodeType !== 1) return '';
  const k = Array.from(n.childNodes).map((c) => schelet(c, ids)).filter((x) => x);
  return amprentaEl(n, ids) + (k.length ? ' (' + k.join(', ') + ')' : '');
};
// formularul si caseta citite impreuna, cu O SINGURA harta de id-uri (legaturile peste granita formular / caseta raman)
const structura = (f, ed) => {
  const ids = new Map();
  return [amprenta(f, ed, ids), caseta(ed, ids)];
};
const caseta = (ed, ids) => {
  const rez = { straine: [], linii: [] };
  if (!ed) return rez;
  ids = ids || new Map();
  if (ed.shadowRoot) rez.straine.push(semn(ed) + '[shadow]');
  for (const x of Array.from(ed.querySelectorAll('*'))) {
    if (TAGURI_EDITOR.indexOf(x.tagName) < 0 || !x.isContentEditable) rez.straine.push(semn(x));
    if (x.shadowRoot) rez.straine.push(semn(x) + '[shadow]');
    // id-uri / referinte in caseta: legaturi formular <-> randuri pe care forma randurilor nu le poate lega de pozitie = refuz
    if (Array.from(x.attributes).some((a) => a.namespaceURI || ATR_REF.indexOf(a.name) >= 0)) rez.straine.push(semn(x) + '[id]');
  }
  // orice nod din caseta care nu e element sau text (comentariu, instructiune) = refuz
  const w = document.createTreeWalker(ed, NodeFilter.SHOW_ALL);
  for (let n = w.nextNode(); n; n = w.nextNode()) if (n.nodeType !== 1 && n.nodeType !== 3) rez.straine.push(n.nodeName);
  for (const c of ed.childNodes) {
    const l = schelet(c, ids);
    if (l && rez.linii.indexOf(l) < 0) rez.linii.push(l);
  }
  return rez;
};
// regula spatiilor albe a elementului (CSS white-space-collapse; la browserele vechi din white-space)
const colaps = (el) => {
  const cs = getComputedStyle(el);
  if (cs.whiteSpaceCollapse) return cs.whiteSpaceCollapse;
  const w = cs.whiteSpace;
  return /^(pre|pre-wrap|break-spaces)$/.test(w) ? 'preserve' : (w === 'pre-line' ? 'preserve-breaks' : 'collapse');
};
// textul unui nod text, cum il afiseaza browserul: doar daca e randat (dreptunghiurile textului insusi, nu ale parintelui) si
// vizibil; spatiile albe dupa regula parintelui (in <pre> / pre-wrap raman exact: randuri, indentare, spatii duble)
const textNod = (n) => {
  const p = n.parentElement;
  if (!p || getComputedStyle(p).visibility !== 'visible') return '';
  const rg = document.createRange();
  rg.selectNodeContents(n);
  if (!Array.from(rg.getClientRects()).some((x) => x.width > 0 || x.height > 0)) return '';
  const c = colaps(p);
  if (c === 'collapse') return n.data.replace(/[ \t\n\r\f]+/g, ' ');
  if (c === 'preserve-breaks') return n.data.replace(/[ \t\f]+/g, ' ');
  if (c === 'preserve-spaces') return n.data.replace(/[\n\r]/g, ' ');
  return n.data;
};
// textul unui element fara butoane / bare de unelte. Subarborii fara astfel de elemente (si randati) se citesc cu innerText
// (regulile exacte ale browserului). Unde exista un control exclus se parcurg copiii: nodurile text dupa textNod, elementele
// inline / display:contents lipite, cele bloc pe randul lor, <br> = rand nou. Ce nu e randat nu intra.
const textFara = (el) => {
  if (el.matches(EXCLUS)) return '';
  const cont = getComputedStyle(el).display === 'contents';
  if (!cont && !randat(el)) return '';
  if (el.tagName === 'BR') return '\n';
  if (!cont && !el.querySelector(EXCLUS)) return el.innerText || '';
  let rez = '';
  const rand = () => { rez = rez.replace(/[ \t]+$/, ''); if (rez && !rez.endsWith('\n')) rez += '\n'; };
  for (const c of el.childNodes) {
    if (c.nodeType === 3) {
      let t = textNod(c);
      if ((rez === '' || rez.endsWith('\n')) && colaps(c.parentElement) === 'collapse') t = t.replace(/^ /, '');
      rez += t;
    } else if (c.nodeType === 1) {
      const t = textFara(c);
      if (!t) continue;
      if (c.tagName === 'BR' || /^(inline|contents)/.test(getComputedStyle(c).display)) rez += t;
      else { rand(); rez += t; rand(); }
    }
  }
  return rez;
};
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
// tura STRICTA = cel mai mic stramos al titlului care are si alt text decat titlul (mesajul insusi), in limitele turei de mai sus.
// Delimiteaza DOAR butonul "Show more" pe care il apasam: un container larg (primul mesaj, inca fara raspuns) poate cuprinde si
// panouri vecine, care nu sunt ale mesajului. Atasamentele mesajului se cauta pe tura mare (pot sta in afara blocului de text).
const turaStricta = (h, toate, rad, ed) => {
  const mare = tura(h, toate, rad, ed);
  const n = compact(h.textContent).length;
  let c = h;
  while (c !== mare && c.parentElement && compact(c.textContent).length <= n) c = c.parentElement;
  return c;
};
// butoanele "Show more" ale turei stricte a mesajului nostru (vizibile, in afara formularului)
const showMore = (t) => t ? Array.from(t.querySelectorAll('button, [role="button"]'))
  .filter((x) => vizibil(x) && !x.closest('form') && norm(x.innerText) === 'Show more') : [];
const RE_CONV_JS = /^https:\/\/chatgpt\.com\/c\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const textTura = (h, toate, rad, ed, marcaj) => {
  const t = textFara(tura(h, toate, rad, ed));
  const i = t.indexOf(marcaj);
  return i >= 0 ? t.slice(i + marcaj.length) : t;
};
const stare = (model) => {
  const eds = editoare();
  const ed = candidat(eds);
  const f = ed ? ed.closest('form') : null;
  const rad = document.querySelector('main') || document.body;
  const s = { url: location.href, origine: location.origin, cale: location.pathname, editoare: eds.length, blocaj: blocaj(ed),
              text_editor: eds.length === 1 ? (eds[0].innerText || '') : null,
              text_editor_tot: eds.length === 1 ? (eds[0].textContent || '') : null };
  const mb = Array.from(document.querySelectorAll('button[aria-label="Select ChatGPT model"]')).filter(vizibil);
  s.model_n = mb.length;
  s.model_text = mb.length === 1 ? (mb[0].innerText || '') : '';
  const send = f ? Array.from(f.querySelectorAll('button[aria-label="Send"]')).filter(vizibil) : [];
  s.send_n = send.length;
  s.send_activ = send.length === 1 && !send[0].disabled && send[0].getAttribute('aria-disabled') !== 'true';
  s.stop_n = Array.from((f || document).querySelectorAll('button[aria-label^="Stop"]')).filter(vizibil).length;
  const at = f ? adanc(f, ATAS) : [];
  const fis = f ? adanc(f, 'input[type=file]').filter((x) => x.files && x.files.length > 0) : [];
  s.atasamente = at.length + fis.length;
  s.atasamente_detalii = at.concat(fis).slice(0, 5).map(semn);
  dinamic = [];
  const [am, cs] = structura(f, eds.length === 1 ? eds[0] : null);
  s.amprenta = am;
  s.straine_editor = cs.straine.slice(0, 5);
  s.linii_caseta = cs.linii;
  s.continut_dinamic = dinamic.slice(0, 5);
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
  const turaU = ultU ? turaStricta(ultU.el, m.rez, rad, ed) : null;
  s.show_more = showMore(turaU).length;
  // semne de atasament in mesajul nostru: pe tura MARE (tot ce tine de mesaj, inclusiv atasamentele de langa blocul de text; tura
  // stricta delimiteaza doar "Show more"); dupa confirmare, ultima tura "You said:" e a noastra. Un container prea larg da cel mult
  // un refuz in plus (partea sigura), niciodata un atasament scapat.
  const turaMareU = ultU ? tura(ultU.el, m.rez, rad, ed) : null;
  s.atasamente_u = turaMareU ? adanc(turaMareU, ATAS).length : 0;
  // pentru calibrare: textul turei stricte (cu titlul) trebuie sa cuprinda tot mesajul nostru
  s.lung_user_stricta = turaU ? canon(textFara(turaU)).length : 0;
  return [s, { send: send.length === 1 ? send[0] : null, ultU: turaU }];
};
// pagina e pe conversatia urmarita dupa Send: `conv` cunoscut = exact el; altfel (chat nou) "/" sau un /c/<uuid> (Python il adopta)
const peConversatie = (s, conv) => conv ? s.url === conv : (s.url === NOU || RE_CONV_JS.test(s.url));
// a = { model, url (null = nu se compara), text / compact (null = nu se compara), user_n / asist_n (-1 = nu se compara),
//       faza ('inainte' | 'trimite') }
const refuz = (s, a) => {
  if (s.login) return ['login_cerut', 'pagina cere autentificare in ChatGPT'];
  if (a.url !== null && a.url !== undefined) {
    const ok = a.url === NOU ? (s.origine === 'https://chatgpt.com' && s.cale === '/') : s.url === a.url;
    if (!ok) return ['url_invalid', 'pagina nu mai e pe conversatia ceruta'];
  }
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
  if (s.continut_dinamic.length) {
    return ['forma_necunoscuta', 'continut CSS calculat din contoare / ghilimele (textul afisat nu se poate verifica): ' +
      s.continut_dinamic.map((x) => x.slice(0, 120)).join(' | ')];
  }
  if (!a.amprente || a.amprente.indexOf(s.amprenta) < 0) {
    // diagnostic: randurile amprentei care nu apar in nicio amprenta calibrata (primele 6)
    const stiute = {};
    for (const x of (a.amprente || [])) for (const l of x.split('\n')) stiute[l] = 1;
    const noi = s.amprenta.split('\n').filter((l) => !stiute[l]);
    return ['forma_necunoscuta', 'structura formularului casetei nu e una calibrata (' + (a.amprente || []).length +
      ' calibrate); randuri noi: ' + noi.length + (noi.length ? ' | ' + noi.slice(0, 6).map((l) => l.slice(0, 140)).join(' | ') : ' (lipsesc randuri)')];
  }
  if (s.straine_editor.length) return ['editor_continut_necunoscut', 'in caseta: ' + s.straine_editor.join(' ')];
  {
    // MEREU (si inainte de scriere: o ciorna de forma necunoscuta nu se sterge, se refuza): calibrarea casetei e obligatorie, iar
    // fiecare rand (si cand textul sta direct in radacina) = o forma calibrata (caseta goala, ciorna scrisa de mana, dupa scriere)
    const cal = a.linii_caseta || [];
    if (!cal.length) return ['editor_continut_necunoscut', 'caseta necalibrata (0 calibrate): nu se scrie nimic pana la pasul 0'];
    const noi = s.linii_caseta.filter((x) => cal.indexOf(x) < 0);
    if (noi.length) {
      return ['editor_continut_necunoscut', 'randuri de forma necalibrata in caseta (' + cal.length +
        ' calibrate): ' + noi.length + ' | ' + noi.slice(0, 4).map((l) => l.slice(0, 160)).join(' | ')];
    }
  }
  if (a.user_n >= 0 && (s.user_n !== a.user_n || s.asist_n !== a.asist_n)) {
    return ['pagina_schimbata', 'ture ' + s.user_n + '/' + s.asist_n + ', asteptat ' + a.user_n + '/' + a.asist_n];
  }
  if (a.text !== null && a.text !== undefined) {
    const t = canon(s.text_editor);
    if (t !== a.text) {
      let i = 0;
      while (i < t.length && i < a.text.length && t[i] === a.text[i]) i++;
      return ['text_neintrat', 'caseta difera de brief (' + t.length + '/' + a.text.length + ' car. canonice, prima diferenta la ' + i + ')'];
    }
    if (compact(s.text_editor_tot) !== a.compact) return ['text_neintrat', 'caseta are text in plus fata de cel afisat (ascuns)'];
  }
  if (a.faza === 'trimite') {
    if (s.send_n !== 1) return ['buton_trimite', 'butoane "Send" vizibile: ' + s.send_n];
    if (!s.send_activ) return ['buton_trimite', 'butonul "Send" e inactiv'];
  }
  return null;
};
"""
JS_STARE = "(model) => {" + JS_BAZA + "\nreturn stare(model)[0];\n}"
JS_VERIFICA = "(a) => {" + JS_BAZA + "\nconst s = stare(a.model)[0];\nreturn { s: s, r: refuz(s, a) };\n}"
JS_CANON = "(t) => {" + JS_BAZA + "\nreturn [canon(t), compact(t)];\n}"      # doar pentru testul de paritate
# doar pentru testul formatului amprentei (primul formular din pagina, prima caseta editabila din el)
JS_AMPRENTA = ("() => {" + JS_BAZA + "\nconst f = document.querySelector('form');\n"
               "const [a, c] = structura(f, f.querySelector('[contenteditable=true]'));\n"
               "return a + '\\n== caseta' + c.straine.map((x) => '\\n! ' + x).join('') + c.linii.map((x) => '\\n' + x).join('');\n}")
# scrierea: focus pe caseta, apoi IN ACELASI APEL verificarea completa (aceeasi functie `refuz`, cu asteptarile dinainte de
# scriere: conversatia, formularul, forma ciornei, turele) - o ciorna aparuta intre verificari sau la focus nu se sterge -, apoi
# selecteaza tot continutul casetei, il sterge si insereaza brief-ul (o singura operatie insertText). x = { t: text, a: asteptari }
JS_SCRIE = "(x) => {" + JS_BAZA + r"""
const eds = editoare();
if (eds.length !== 1) return { r: null, e: 'casete editabile: ' + eds.length };
const ed = eds[0];
ed.focus();
const r = refuz(stare(x.a.model)[0], x.a);
if (r) return { r: r, e: '' };
const t = x.t;
const sel = window.getSelection();
const rg = document.createRange();
rg.selectNodeContents(ed);
sel.removeAllRanges();
sel.addRange(rg);
if (norm(ed.innerText) !== '') {
  document.execCommand('delete', false);
  // stergerea declanseaza sincron handlerele `input` ale paginii (execCommand nu emite beforeinput, deci acesta e singurul
  // interval in care pagina poate schimba caseta inaintea inserarii): inainte de insertText se reface verificarea completa
  // (aceeasi `refuz`, aceleasi asteptari: caseta golita = forma calibrata a casetei goale), aceeasi tinta, iar cursorul trebuie
  // sa fie un punct (selectie colapsata) in caseta - altfel insertText ar inlocui ce a pus pagina acolo (r11)
  const eds2 = editoare();
  if (eds2.length !== 1 || eds2[0] !== ed) return { r: ['editor_continut_necunoscut', 'caseta s-a schimbat la stergerea ciornei'], e: '' };
  const r2 = refuz(stare(x.a.model)[0], x.a);
  if (r2) return { r: r2, e: '' };
  if (norm(ed.innerText) !== '') return { r: ['editor_continut_necunoscut', 'caseta nu e goala dupa stergerea ciornei'], e: '' };
  const s2 = window.getSelection();
  if (s2.rangeCount !== 1 || !s2.isCollapsed || !ed.contains(s2.anchorNode) || document.activeElement !== ed)
    return { r: ['editor_continut_necunoscut', 'cursorul nu e in caseta golita'], e: '' };
}
if (!document.execCommand('insertText', false, t)) return { r: null, e: 'insertText refuzat de pagina' };
return { r: null, e: '' };
}"""
# poarta atomica: ultima verificare (aceeasi functie `refuz`, inclusiv URL-ul) si click pe Send in acelasi apel, fara nimic intre ele
JS_TRIMITE = "(a) => {" + JS_BAZA + r"""
const [s, el] = stare(a.model);
const r = refuz(s, a);
if (r) return { r: r, trimis: false };
el.send.click();
return { r: null, trimis: true };
}"""
# dupa confirmare: un mesaj lung al nostru poate fi afisat restrans; singurul click permis = butonul "Show more" din tura STRICTA a
# ultimului mesaj "You said:" (in afara formularului), apasat doar daca e exact unul si, in ACELASI apel, doar daca pagina e
# autentificata, pe conversatia urmarita, cu exact turele noastre (a = Urmarire.poarta()). Intoarce { n, s }: n = -1 (poarta a
# refuzat, nimic apasat) sau cate butoane a gasit; s = starea citita inainte de click (Python o verifica la randul ei).
JS_EXTINDE = "(a) => {" + JS_BAZA + r"""
const [s, el] = stare(a.model);
if (s.login || !peConversatie(s, a.conv) || s.user_n !== a.user_n || s.asist_n > a.asist_max) return { n: -1, s: s };
const b = showMore(el.ultU);
if (b.length === 1) b[0].click();
return { n: b.length, s: s };
}"""


def asteptari(model, text=None, user_n=-1, asist_n=-1, faza="inainte", url=None):
    return {"model": model, "url": url, "amprente": list(AMPRENTE_FORM), "linii_caseta": list(LINII_CASETA), "text": None if text is None else canonic(text),
            "compact": None if text is None else compact(text), "user_n": user_n, "asist_n": asist_n, "faza": faza}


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
        if r[0] in DEFINITIVE or ceas() - t0 >= secunde:
            raise GptEroare(r[0], r[1])
        pg.wait_for_timeout(PAS_SCURT_MS)


class Urmarire:
    """Continuitatea de la Send pana la rezultat (r3, Jakarinos r2 P1-1): FIECARE citire de dupa Send trece prin verifica():
    pagina autentificata; aceeasi conversatie (la chat nou: "/" pana la primul /c/<uuid> vazut, apoi DOAR acela; la continuare
    doar tinta); dupa aparitia turei noastre (tura_noua): exact inainte_user + 1 ture "You said:", cel mult o tura noua de raspuns
    si niciun semn de atasament in mesajul nostru. Eroarea: trimitere_incerta pana la confirmarea textului, apoi raspuns_necitit."""

    def __init__(self, tinta, inainte_user, inainte_asist, model=MODEL_CERUT):
        self.tinta = tinta
        self.conv = tinta if tinta != TINTA_NOU else None
        self.inainte_user = inainte_user
        self.inainte_asist = inainte_asist
        self.model = model
        self.tura_noua = False
        self.confirmat = False

    def cod(self):
        return "raspuns_necitit" if self.confirmat else "trimitere_incerta"

    def eroare(self, motiv):
        return GptEroare(self.cod(), motiv + (" (mesajul a plecat)" if self.confirmat else " - stare necunoscuta, nu retrimit"))

    def poarta(self):
        # aceleasi conditii, pentru poarta din JS_EXTINDE (verificate in apelul care apasa "Show more")
        return {"model": self.model, "conv": self.conv, "user_n": self.inainte_user + 1, "asist_max": self.inainte_asist + 1}

    def verifica(self, s):
        if s.get("login"):
            raise self.eroare("pagina cere autentificare")
        u = s.get("url") or ""
        if RE_CONV.fullmatch(u):
            if self.conv is None:
                self.conv = u
            elif u != self.conv:
                raise self.eroare("conversatia s-a schimbat")
        elif not (self.conv is None and u == TINTA_NOU):
            raise self.eroare("pagina a parasit conversatia")
        if self.tura_noua:
            if s["user_n"] != self.inainte_user + 1:
                raise self.eroare("turele noastre s-au schimbat (%d, asteptat %d)" % (s["user_n"], self.inainte_user + 1))
            if s["asist_n"] > self.inainte_asist + 1:
                raise self.eroare("%d ture noi de raspuns in loc de una" % (s["asist_n"] - self.inainte_asist))
            if s.get("atasamente_u", 0):
                raise self.eroare("mesajul nostru afiseaza %d semne de atasament" % s["atasamente_u"])
        return s


def confirma_trimiterea(citeste, asteapta, urm, secunde=None, ceas=time.monotonic):
    # Send a plecat doar daca apare EXACT o tura noua "You said:". Orice altceva in termen = stare necunoscuta (nu se retrimite).
    secunde = CONFIRMARE_S if secunde is None else secunde
    t0 = ceas()
    ultima = None
    while ceas() - t0 < secunde:
        asteapta(PAS_SCURT_MS)
        s = urm.verifica(citeste())
        ultima = s
        if s["user_n"] == urm.inainte_user + 1:
            urm.tura_noua = True
            return urm.verifica(s)
        if s["user_n"] > urm.inainte_user + 1:
            raise GptEroare("trimitere_incerta", "%d ture noi in loc de una - nu retrimit" % (s["user_n"] - urm.inainte_user))
    n = ultima["user_n"] if ultima else "?"
    raise GptEroare("trimitere_incerta", "nicio tura noua dupa %ds (ture: %s, inainte %d) - stare necunoscuta, nu retrimit"
                    % (secunde, n, urm.inainte_user))


def confirma_textul(citeste, asteapta, extinde, text, urm, secunde=None, ceas=time.monotonic):
    """Tura noua "You said:" trebuie sa arate EXACT brief-ul (forma canonica). Un mesaj restrans se extinde o singura data
    (extinde() = cate butoane "Show more" are tura stricta; apasa doar daca e unul). Diferenta = urm.cod() (trimitere_incerta
    inainte de confirmare, raspuns_necitit la verificarea finala), fara retrimitere. Intoarce ultima stare citita."""
    secunde = TEXT_S if secunde is None else secunde
    tinta = canonic(text)
    s = urm.verifica(citeste())
    if canonic(s["text_user"]) == tinta:
        return s
    n = extinde()
    t0 = ceas()
    while n == 1 and ceas() - t0 < secunde:
        asteapta(PAS_SCURT_MS)
        s = urm.verifica(citeste())
        if canonic(s["text_user"]) == tinta:
            return s
    afisat = canonic(s["text_user"])
    i = 0
    while i < len(afisat) and i < len(tinta) and afisat[i] == tinta[i]:
        i += 1
    raise urm.eroare("mesajul afisat difera de brief (%d/%d car. canonice, prima diferenta la %d, butoane 'Show more': %d) - "
                     "a plecat altceva sau nu se poate verifica" % (len(afisat), len(tinta), i, n))


def asteapta_raspuns(citeste, asteapta, urm, maxs, ceas=time.monotonic):
    """citeste() -> starea paginii (dict din JS_STARE), verificata de urm la FIECARE citire; intoarce (text, complet, conv).
    Raspunsul nou = a (inainte_asist + 1)-a tura "ChatGPT said:", ultima tura a paginii; complet = CITIRI_IDENTICE citiri
    identice CONSECUTIVE (nevide), toate fara buton Stop si cu o singura caseta."""
    t0 = ceas()
    ultim = None
    ultim_text = ""
    identice = 0
    while ceas() - t0 < maxs:
        asteapta(PAS_MS)
        s = urm.verifica(citeste())
        if s["asist_n"] != urm.inainte_asist + 1 or s["ultim_rol"] != "a":
            identice, ultim = 0, None
            continue
        cur = curata_raspuns(s["raspuns"])
        if cur:
            ultim_text = cur
        if s["stop_n"] or s.get("editoare", 1) != 1:
            identice, ultim = 0, None             # citirile cu Stop (sau fara caseta unica) nu numara si rup sirul
            continue
        if cur and cur == ultim:
            identice += 1
        else:
            identice = 1 if cur else 0
        ultim = cur
        if identice >= CITIRI_IDENTICE:
            return cur, True, urm.conv
    return ultim_text, False, urm.conv


def trimite(pg, text, maxs, tinta=TINTA_NOU, model=MODEL_CERUT, faza=None):
    """faza: lista cu un element, actualizata pe parcurs ('inainte' -> 'trimis' -> 'confirmat'), ca apelantul sa stie ce s-a
    intamplat daca apare o exceptie (inainte = nimic plecat). Devine 'trimis' INAINTE de apelul care apasa Send si revine la
    'inainte' doar la refuzul explicit al portii."""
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
        s = asteapta_pagina(pg, asteptari(model, url=tinta))
    except GptEroare:
        verifica_url()              # un url schimbat explica mai bine refuzul (ex. caseta lipsa pe pagina de eroare)
        raise
    verifica_url()
    if tinta == TINTA_NOU:
        if s["user_n"] or s["asist_n"]:
            raise GptEroare("pagina_schimbata", "chatul nou are deja mesaje")
    inainte_user, inainte_asist = s["user_n"], s["asist_n"]
    w = pg.evaluate(JS_SCRIE, {"t": text, "a": asteptari(model, None, inainte_user, inainte_asist, "inainte", tinta)})
    if w["r"]:
        raise GptEroare(w["r"][0], w["r"][1])       # nimic scris: poarta din pasul de scriere a refuzat
    if w["e"]:
        raise GptEroare("text_neintrat", w["e"])
    a = asteptari(model, text, inainte_user, inainte_asist, "trimite", tinta)
    t0 = time.monotonic()
    while True:                     # editorul poate aplica textul cu o mica intarziere
        pg.wait_for_timeout(PAS_SCURT_MS)
        s, r = verifica(pg, a)
        if not r or r[0] not in ("text_neintrat", "buton_trimite") or time.monotonic() - t0 >= TEXT_S:
            break
    if r:
        raise GptEroare(r[0], r[1])
    faza[0] = "trimis"              # de aici incolo orice exceptie = stare necunoscuta (click-ul poate sa se fi produs)
    rez = pg.evaluate(JS_TRIMITE, a)
    if not isinstance(rez, dict) or rez.get("trimis") is not True:
        r = rez.get("r") if isinstance(rez, dict) else None
        if isinstance(rez, dict) and rez.get("trimis") is False and r:
            faza[0] = "inainte"     # refuz explicit al portii: click-ul NU s-a facut
            raise GptEroare(r[0], r[1])
        raise GptEroare("trimitere_incerta", "raspuns neasteptat de la poarta de trimitere - nu retrimit")
    spune("GPT_MODEL:", ascii_(s["model_text"].strip(), 80))
    spune("TRIMIS (%d car.); astept confirmarea si raspunsul..." % len(text))
    # de aici, O SINGURA urmarire (conversatie, ture, autentificare) pana la rezultat
    urm = Urmarire(tinta, inainte_user, inainte_asist, model)

    def citeste():
        return pg.evaluate(JS_STARE, model)

    def extinde():
        rez = pg.evaluate(JS_EXTINDE, urm.poarta())
        urm.verifica(rez["s"])
        if rez["n"] < 0:
            raise urm.eroare("pagina s-a schimbat inainte de extinderea mesajului")
        return rez["n"]
    confirma_trimiterea(citeste, pg.wait_for_timeout, urm)
    confirma_textul(citeste, pg.wait_for_timeout, extinde, text, urm)
    faza[0] = "confirmat"
    urm.confirmat = True
    t1 = time.monotonic()
    rasp, complet, conv = asteapta_raspuns(citeste, pg.wait_for_timeout, urm, maxs)
    if not complet:
        spune("=== RASPUNS (%d car., %ds) ===" % (len(rasp), int(time.monotonic() - t1)))
        spune(rasp)
        raise GptEroare("timeout_raspuns", "raspuns incomplet dupa %ds (partial mai sus)" % maxs)
    # verificarea finala: raspunsul urmeaza tura NOASTRA (tot brief-ul in ea), pe aceeasi conversatie, neschimbat
    s = confirma_textul(citeste, pg.wait_for_timeout, extinde, text, urm)
    if s["ultim_rol"] != "a" or s["stop_n"] or curata_raspuns(s["raspuns"]) != rasp:
        raise GptEroare("raspuns_necitit", "raspunsul s-a schimbat la verificarea finala (mesajul a plecat)")
    url = url_final(pg.url, tinta)
    if conv is None or url != conv:
        raise GptEroare("url_invalid", "url-ul final difera de conversatia urmarita")
    spune("=== RASPUNS (%d car., %ds) ===" % (len(rasp), int(time.monotonic() - t1)))
    spune(rasp)
    return url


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
            raise GptEroare("trimitere_incerta", "eroare la / dupa Send, inainte de confirmare (" + det + ") - nu retrimit")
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
    am = s["amprenta"] or ""
    spune("structura formularului casetei:", len(am.split("\n")) if am else 0, "randuri | sha256",
          hashlib.sha256(am.encode("utf-8")).hexdigest().upper(), "| calibrata:", am in AMPRENTE_FORM)
    spune("AMPRENTA_JSON", json.dumps(am))          # ASCII (json.dumps scapa tot ce nu e ASCII); se lipeste in calibrare
    ec = s["linii_caseta"] or []
    spune("in caseta, elemente necunoscute:", " ".join(ascii_(x, 80) for x in s["straine_editor"]) or "-",
          "| forme de rand distincte:", len(ec), "| toate calibrate:", bool(LINII_CASETA) and all(x in LINII_CASETA for x in ec))
    spune("continut CSS din contoare / ghilimele:", " | ".join(ascii_(x, 100) for x in s["continut_dinamic"]) or "-")
    spune("CASETA_JSON", json.dumps(sorted(ec)))     # ASCII; se lipeste in calibrare (starea cu text scris de mana)
    spune("ture (titluri ascunse): You said:", s["user_n"], "/ ChatGPT said:", s["asist_n"], "| titluri VIZIBILE ignorate:",
          s["vizibile_u"], "/", s["vizibile_a"], "| ultima tura:", s["ultim_rol"] or "-")
    spune("semnatura titlu You said:", ascii_(s["semn_u"], 160) or "-")
    spune("semnatura titlu ChatGPT said:", ascii_(s["semn_a"], 160) or "-")
    spune("ultima tura a noastra: butoane 'Show more' (tura stricta):", s["show_more"], "| semne de atasament (toata tura):",
          s["atasamente_u"])
    spune("lungimi (fara text): ultimul mesaj al nostru", len(canonic(s["text_user"])), "car. canonice (tura stricta, cu titlul:",
          s["lung_user_stricta"], ") | ultimul raspuns", len(curata_raspuns(s["raspuns"])), "car. | caseta",
          len(canonic(s["text_editor"])), "car. canonice")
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
