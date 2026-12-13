# Identitatea conversatiei deschise in tab-ul WhatsApp, pentru reverificarea dinaintea lui Enter (wa_send.py; r4, dupa Jakarinos r4 P2).
# Identitatea si starea volatila sunt separate STRUCTURAL, nu prin filtru de text: identitatea = titlul conversatiei (elementul de titlu din
# antet), starea („online”, „scrie...”, „văzut ultima dată”) e alt element si nu se citeste deloc. Un titlu care incepe cu „Online”, „Typing”,
# „Scrie” etc. ramane identitate intreaga. Identitatea goala = refuz (nu se compara liste goale). Pentru --phone: numarul conversatiei se
# verifica exact (toate cifrele), din titlu (contact nesalvat) sau din „Detalii contact”.
# Nu trimite nimic, nu scrie nimic; fara date personale.
import re
NL = chr(10)

# titlul conversatiei: elementul dedicat; altfel PRIMUL span cu atribut title din antet (titlul e primul in antet; subtitlul de stare nu are title)
JS_TITLU = r"""() => {
  const h = document.querySelector('#main header'); if (!h) return null;
  const t = h.querySelector('[data-testid="conversation-info-header-chat-title"]');
  if (t) return (t.getAttribute('title') || t.textContent || '');
  const s = h.querySelector('span[title]'); return s ? (s.getAttribute('title') || '') : null; }"""

# numerele din panoul „Detalii contact” (fara bara laterala si fara conversatie), ca wa_comun.numere_din_detalii
JS_NUMERE = r"""() => { const out = [];
  for (const e of document.querySelectorAll('span, div')) {
    if (e.children.length) continue; const t = (e.textContent || '').trim();
    if (!/^\+\d[\d \-]{7,}$/.test(t)) continue;
    if (e.closest('#pane-side') || e.closest('#main') || e.closest('#side')) continue;
    out.push(t); } return out; }"""


def doar_cifre(s):
    return re.sub(r"\D", "", str(s or ""))


def identitate(titlu):
    """titlul conversatiei normalizat (spatii comprimate, fara caractere invizibile) sau None daca e gol / lipsa."""
    if titlu is None: return None
    t = re.sub(r"[​-‏‪-‮⁦-⁩﻿]", "", str(titlu))
    t = re.sub(r"\s+", " ", t).strip()
    return t or None


def aceeasi(id1, id2):
    """aceeasi conversatie DOAR daca ambele identitati exista si sunt egale exact."""
    return id1 is not None and id2 is not None and id1 == id2


def numar_potrivit(telefon, titlu, numere):
    """telefonul (cifre, cu prefixul tarii) e EXACT numarul conversatiei: titlul (contact nesalvat) sau un numar din Detalii contact.
    Fara potriviri pe sufix: 0726... nu e 40726..., iar un titlu „Firma 726123456” nu e un numar."""
    tel = doar_cifre(telefon)
    if len(tel) < 9: return False
    t = identitate(titlu) or ""
    if re.fullmatch(r"\+?[\d \-()]{9,}", t) and doar_cifre(t) == tel: return True
    return any(doar_cifre(n) == tel for n in (numere or []))


def citeste_identitate(page):
    return identitate(page.evaluate(JS_TITLU))


def numere_contact(page):
    """Deschide „Detalii contact”, citeste numerele, inchide panoul cu butonul Inchide."""
    btn = page.locator('#main header [data-testid="conversation-info-header-button"], #main header [aria-label="Detalii contact"], '
                       '#main header [aria-label="Contact info"]').first
    if not btn.count(): return []
    btn.click(); page.wait_for_timeout(2000)
    nr = page.evaluate(JS_NUMERE)
    for b in page.locator('[aria-label="Închide"], [aria-label="Close"]').all():
        try:
            if b.is_visible(): b.click(timeout=5000); page.wait_for_timeout(600); break
        except Exception: pass
    return list(nr or [])


# ---------------------------------------------------------------------------------------------------------------- cautarea in bara laterala
# 13.12.2026 (incident: numele unui grup a ajuns ca ciorna in caseta conversatiei deschise, „Titi”): uneltele faceau search.click() +
# Ctrl+A + Backspace + keyboard.insert_text(nume) — tastatura scrie UNDE E FOCUSUL, deci, daca clicul nu muta focusul in cautare, numele intra
# in caseta conversatiei deschise (iar Ctrl+A + Backspace sterge ciorna altcuiva). Acum: textul se pune DIRECT in elementul de cautare
# (locator.fill, ca la colector), se verifica valoarea lui si se verifica ca ciorna conversatiei deschise a ramas EXACT cum era.
SEL_CAUTARE = '#side input[type="text"], #side [contenteditable="true"][role="textbox"]'   # DOAR in bara laterala (Jakarinos r1 P1)
SEL_CASETA = "#main footer [contenteditable='true']"


class CautareNesigura(Exception):
    """cautarea / tastarea nu se poate face verificat (element lipsa / ambiguu / citire esuata / valoare diferita / ciorna sau conversatia
    deschisa schimbata / focus in alta parte): unealta se opreste, fara Enter."""


def _text(loc):
    """textul exact al elementului (input: valoarea); eroare de citire = CautareNesigura (niciodata „lipsa”)."""
    try:
        return loc.input_value() if loc.evaluate("e => e.tagName") == "INPUT" else loc.inner_text()
    except Exception as e:
        raise CautareNesigura(f"citire esuata ({type(e).__name__})") from None


def _unic_vizibil(page, sel, ce):
    try:
        v = [x for x in page.locator(sel).all() if x.is_visible()]
    except Exception as e:
        raise CautareNesigura(f"{ce}: {type(e).__name__}") from None
    if len(v) != 1: raise CautareNesigura(f"{ce}: {len(v)} elemente vizibile (trebuie exact 1)")
    return v[0]


def stare_deschisa(page):
    """(titlul conversatiei deschise, textul EXACT al casetei ei) sau (None, None) daca nicio conversatie nu e deschisa. Caseta ambigua /
    citire esuata = CautareNesigura."""
    try:
        n = page.locator(SEL_CASETA).count()
    except Exception as e:
        raise CautareNesigura(f"caseta: {type(e).__name__}") from None
    if n == 0: return None, None
    c = _unic_vizibil(page, SEL_CASETA, "caseta conversatiei")
    try: titlu = citeste_identitate(page)
    except Exception as e: raise CautareNesigura(f"titlul conversatiei: {type(e).__name__}") from None
    if titlu is None: raise CautareNesigura("conversatie deschisa fara titlu citibil (identitatea nu se poate dovedi)")
    return titlu, _text(c)


def ciorna_deschisa(page):
    return stare_deschisa(page)[1]


def cauta(page, text, asteptare_ms=60000):
    """Pune `text` in cautarea din bara laterala FARA tastatura (fill pe elementul unic vizibil din #side) si verifica: (1) valoarea =
    text (spatii comprimate); (2) conversatia deschisa si ciorna ei EXACT neschimbate. Orice abatere / eroare = CautareNesigura."""
    inainte = stare_deschisa(page)
    try: page.locator(SEL_CAUTARE).first.wait_for(timeout=asteptare_ms)
    except Exception as e: raise CautareNesigura(f"cautarea nu apare ({type(e).__name__})") from None
    s = _unic_vizibil(page, SEL_CAUTARE, "cautarea")
    tinta = " ".join(str(text).split())
    try: s.fill(tinta, timeout=10000); page.wait_for_timeout(300)
    except Exception as e: raise CautareNesigura(f"fill esuat ({type(e).__name__})") from None
    v = _text(s)
    if " ".join(v.split()) != tinta: raise CautareNesigura(f"cautarea contine {v!r}, nu {tinta!r}")
    if stare_deschisa(page) != inainte: raise CautareNesigura("conversatia deschisa / ciorna ei s-a schimbat in timpul cautarii")
    return s


def goleste_cautarea(page):
    """Goleste cautarea prin fill('') pe elementul unic din #side; verifica valoarea goala si conversatia + ciorna neschimbate."""
    inainte = stare_deschisa(page)
    s = _unic_vizibil(page, SEL_CAUTARE, "cautarea")
    try: s.fill("", timeout=10000); page.wait_for_timeout(200)
    except Exception as e: raise CautareNesigura(f"golire esuata ({type(e).__name__})") from None
    v = _text(s)
    if v not in ("", NL): raise CautareNesigura(f"cautarea nu s-a golit ({v!r})")   # exact goala (contenteditable gol: un singur rand nou)
    if stare_deschisa(page) != inainte: raise CautareNesigura("conversatia deschisa / ciorna ei s-a schimbat la golirea cautarii")


def are_focus(loc):
    """True DOAR daca elementul (sau un descendent al lui) are focusul tastaturii."""
    try:
        return bool(loc.evaluate("e => e === document.activeElement || e.contains(document.activeElement)"))
    except Exception:
        return False


def _inainte_de_actiune(page, loc, titlu, asteptat, ce):
    if titlu is None: raise CautareNesigura(f"titlul conversatiei tinta lipseste (inainte de {ce})")
    if not are_focus(loc): raise CautareNesigura(f"focusul nu e in caseta tinta (inainte de {ce})")
    if citeste_identitate(page) != titlu: raise CautareNesigura(f"conversatia s-a schimbat (inainte de {ce})")
    if asteptat is not None:
        v = _text(loc)
        if v not in (asteptat, asteptat + NL): raise CautareNesigura(f"textul casetei s-a schimbat (inainte de {ce})")


def tasta(page, loc, tasta_, titlu, asteptat=None):
    """O SINGURA tasta, doar daca, chiar inainte: titlul conversatiei tinta e cunoscut si neschimbat, focusul e in `loc` si (daca e dat)
    textul casetei e EXACT `asteptat`. Altfel CautareNesigura, nimic apasat."""
    _inainte_de_actiune(page, loc, titlu, asteptat, tasta_)
    page.keyboard.press(tasta_)


def scrie(page, loc, text, titlu, asteptat=None):
    """Text, cu aceleasi verificari ca tasta(), facute chiar inainte."""
    _inainte_de_actiune(page, loc, titlu, asteptat, "text")
    page.keyboard.insert_text(text)
