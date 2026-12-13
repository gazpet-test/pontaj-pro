# Identitatea conversatiei deschise in tab-ul WhatsApp, pentru reverificarea dinaintea lui Enter (wa_send.py; r4, dupa Jakarinos r4 P2).
# Identitatea si starea volatila sunt separate STRUCTURAL, nu prin filtru de text: identitatea = titlul conversatiei (elementul de titlu din
# antet), starea („online”, „scrie...”, „văzut ultima dată”) e alt element si nu se citeste deloc. Un titlu care incepe cu „Online”, „Typing”,
# „Scrie” etc. ramane identitate intreaga. Identitatea goala = refuz (nu se compara liste goale). Pentru --phone: numarul conversatiei se
# verifica exact (toate cifrele), din titlu (contact nesalvat) sau din „Detalii contact”.
# Nu trimite nimic, nu scrie nimic; fara date personale.
import re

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
SEL_CAUTARE = '#side input[type="text"], #side [contenteditable="true"][role="textbox"], input[aria-label*="earch"], input[aria-label*="aut"]'
SEL_CASETA = "#main footer [contenteditable='true']"


class CautareNesigura(Exception):
    """cautarea nu s-a putut face verificat (element lipsa / valoare diferita / ciorna conversatiei deschise atinsa): unealta se opreste."""


def _text(loc):
    try:
        v = loc.input_value() if loc.evaluate("e => e.tagName") == "INPUT" else loc.inner_text()
    except Exception:
        return None
    return re.sub(r"[​﻿]", "", v or "")


def ciorna_deschisa(page):
    """textul din caseta conversatiei deschise ('' = goala; None = nicio conversatie deschisa)."""
    c = page.locator(SEL_CASETA)
    return _text(c.last) if c.count() else None


def cauta(page, text, asteptare_ms=60000):
    """Pune `text` in cautarea din bara laterala FARA tastatura (fill pe element) si verifica: (1) valoarea cautarii = text (spatii
    comprimate); (2) ciorna conversatiei deschise neschimbata. Orice abatere = CautareNesigura (apelantul se opreste; fara Enter)."""
    inainte = ciorna_deschisa(page)
    s = page.locator(SEL_CAUTARE).first
    s.wait_for(timeout=asteptare_ms)
    tinta = " ".join(str(text).split())
    s.fill(tinta, timeout=10000)
    page.wait_for_timeout(300)
    v = _text(s)
    if v is None or " ".join(v.split()) != tinta:
        raise CautareNesigura(f"cautarea contine {v!r}, nu {tinta!r}")
    dupa = ciorna_deschisa(page)
    if inainte is not None and dupa != inainte:
        raise CautareNesigura("ciorna conversatiei deschise s-a schimbat in timpul cautarii")
    return s


def goleste_cautarea(page):
    """Goleste cautarea tot prin fill (fara Ctrl+A / Backspace pe focus); verifica ciorna conversatiei deschise neschimbata."""
    inainte = ciorna_deschisa(page)
    s = page.locator(SEL_CAUTARE).first
    if not s.count(): return
    s.fill("", timeout=10000)
    page.wait_for_timeout(200)
    if inainte is not None and ciorna_deschisa(page) != inainte:
        raise CautareNesigura("ciorna conversatiei deschise s-a schimbat la golirea cautarii")


def are_focus(loc):
    """True DOAR daca elementul (sau un descendent al lui) are focusul tastaturii: inainte de orice tastare (Ctrl+A, Backspace, text)."""
    try:
        return bool(loc.evaluate("e => e === document.activeElement || e.contains(document.activeElement)"))
    except Exception:
        return False
