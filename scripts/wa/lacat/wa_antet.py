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
