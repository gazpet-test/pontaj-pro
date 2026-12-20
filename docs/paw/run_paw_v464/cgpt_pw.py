# Canal Copilot (GPT in ChatGPT) prin Playwright atasat la Edge-ul existent (CDP 9333, sesiunea logata a lui Razvan).
# Inlocuieste cgpt_force.mjs (CDP brut). NU inchide Edge (fara browser.close), NU da reload.
# uz:  python cgpt_pw.py stare | ultim | taburi | trimite <fisier.txt> [secunde_max=600]
# iesire: si in C:\Users\Public\cgpt_pw_out.txt (utf-8); raspunsul in cgpt_ultim_raspuns.txt; jurnal in cgpt_conversatii.log
# 09.10.2026: copiat pe serverul AI Gazpet-Claude (identic cu varianta de pe laptop).
# v4.6.7 (20.12.2026): GPT-ul "AI CODER" (g-2DQzU5UZl) da 404, iar ChatGPT a pus TOATE conversatiile lui pe "This conversation is
#   read-only." (formularul compozitorului are `inert`, editorul ProseMirror contenteditable="false", inaltime 0). Scriptul astepta 30 s
#   un click pe un editor inexistent (TimeoutError). Acum `stare` si `trimite` citesc intai starea compozitorului (JS_BLOCAJ, doar citire)
#   si, daca nu primeste mesaje, ies imediat cu "EROARE: COP_BLOCAT <motiv> ..." (fara linia "genereaza: False", deci lansatorul
#   refuza cu PAW_EROARE si mesajul clar). Nimic altceva schimbat.
import sys, time, datetime, pathlib
from playwright.sync_api import sync_playwright

PUB = pathlib.Path(r"C:\Users\Public")
import os, re
_T = re.sub(r"[^A-Za-z0-9-]", "", os.environ.get("CGPT_TINTA", "").strip())[:40]
_SUF = ("_" + _T) if _T else ""
OUT = PUB / f"cgpt_pw_out{_SUF}.txt"
ASIST = '[data-markdown-text-style="assistant-message"]'
EDITOR = '#prompt-textarea:visible, form .ProseMirror[contenteditable=true]:visible'  # 04.12.2026: doar compozitorul din form, nu documentul editabil din raspuns (ProseMirror „Start writing”)
SEND = 'button[data-testid="send-button"]:visible, button[aria-label="Send"]:visible, button[aria-label="Send prompt"]:visible'
STOP = 'button[data-testid="stop-button"]:visible, button[aria-label*="Stop"]:visible'
# v4.6.7: starea compozitorului (doar citire). "" = primeste mesaje; altfel motivul: read_only (eticheta / placeholder "read-only",
# vazut pe 20.12 pe toate conversatiile GPT-ului), formular_inert, editor_needitabil, editor_ascuns, fara_formular. Orice alta forma =
# forma_necunoscuta.
JS_BLOCAJ = r"""() => {
  const f = document.querySelector('form[data-chatgpt-composer]') || document.querySelector('form');
  if (!f) return 'fara_formular';
  const ed = f.querySelector('.ProseMirror[role=textbox]') || f.querySelector('.ProseMirror') || f.querySelector('#prompt-textarea');
  const ph = ed ? ed.querySelector('[data-placeholder]') : null;
  const et = ed ? (ed.getAttribute('aria-label') || '') + ' ' + (ph ? ph.getAttribute('data-placeholder') || '' : '') : '';
  if (/read-only/i.test(et)) return 'read_only';
  if (f.closest('[inert]') || (ed && ed.closest('[inert]'))) return 'formular_inert';
  if (!ed || ed.getAttribute('contenteditable') !== 'true' || !ed.isContentEditable) return 'editor_needitabil';
  const b = ed.getBoundingClientRect();
  if (!(b.width > 0 && b.height > 0) || getComputedStyle(ed).visibility !== 'visible') return 'editor_ascuns';
  return '';
}"""
# r2 (Jakarinos r1 P2): inert verificat si pe stramosii EDITORULUI (nu doar ai formularului), starea efectiva isContentEditable,
# editorul vizibil (latime si inaltime > 0; pe 20.12 formularul read-only avea inaltimea 0); r3 (Jakarinos r2 P2): si visibility efectiva
MOTIVE_BLOCAJ = ("read_only", "formular_inert", "editor_needitabil", "editor_ascuns", "fara_formular")
_buf = []

def spune(*a):
    s = " ".join(str(x) for x in a)
    _buf.append(s)
    OUT.write_text("\n".join(_buf), encoding="utf-8")

def jurnal(url, ce, n):
    with open(PUB / "cgpt_conversatii.log", "a", encoding="utf-8") as f:
        f.write(f"{datetime.datetime.now().isoformat(timespec='seconds')}\t{url}\t{ce}\t{n} car.\n")

def pagina(p):
    b = p.chromium.connect_over_cdp("http://127.0.0.1:9333")
    pg = [x for c in b.contexts for x in c.pages if "chatgpt.com" in x.url]
    if not pg:
        raise SystemExit("nu exista tab ChatGPT in Edge 9333")
    tinta = os.environ.get("CGPT_TINTA", "").strip()
    if tinta:
        pg = [x for x in pg if tinta in x.url]
        if not pg:
            raise SystemExit("nu exista tab ChatGPT cu CGPT_TINTA=" + tinta)
    return pg[0]

def taburi(p):
    b = p.chromium.connect_over_cdp("http://127.0.0.1:9333")
    for c in b.contexts:
        for x in c.pages:
            if "chatgpt.com" in x.url:
                try:
                    t = x.title()
                except Exception:
                    t = "?"
                spune("TAB:", x.url, "|", t.encode("ascii", "replace").decode("ascii"))

def genereaza(pg):
    return pg.locator(STOP).count() > 0

def mesaje(pg):
    return pg.locator(ASIST).all_inner_texts()

def blocaj(pg):
    # v4.6.7: motivul pentru care conversatia NU primeste mesaje ("" = primeste); fail-closed pe orice raspuns neasteptat
    r = pg.evaluate(JS_BLOCAJ)
    if r == "":
        return ""
    return r if r in MOTIVE_BLOCAJ else "forma_necunoscuta"

def opreste_daca_blocat(pg):
    b = blocaj(pg)
    if b:
        raise SystemExit("COP_BLOCAT " + b + ": conversatia nu primeste mesaje (ChatGPT: read-only / GPT indisponibil) - nu trimit")

def main():
    cmd = sys.argv[1] if len(sys.argv) > 1 else "stare"
    with sync_playwright() as p:
        if cmd == "taburi":
            taburi(p)
            return
        pg = pagina(p)
        if cmd == "stare":
            spune("URL:", pg.url)
            opreste_daca_blocat(pg)       # v4.6.7: fara linia "genereaza: ..." -> lansatorul refuza
            spune("genereaza:", genereaza(pg), "| editor vizibil:", pg.locator(EDITOR).count(), "| mesaje asistent:", pg.locator(ASIST).count())
        elif cmd == "ultim":
            m = mesaje(pg)
            spune(m[-1] if m else "(niciun mesaj de la asistent)")
        elif cmd == "trimite":
            text = pathlib.Path(sys.argv[2]).read_text(encoding="utf-8-sig").strip()
            maxs = int(sys.argv[3]) if len(sys.argv) > 3 else 600
            if not text:
                raise SystemExit("mesaj gol")
            opreste_daca_blocat(pg)       # v4.6.7: inainte de orice citire / click / tastare
            if genereaza(pg):
                raise SystemExit("Copilot inca scrie - nu trimit peste el")
            inainte = pg.locator(ASIST).count()
            _m0 = mesaje(pg)
            ultim_inainte = _m0[-1] if _m0 else ""
            ed = pg.locator(EDITOR).first
            ed.click()
            pg.keyboard.insert_text(text)
            pg.wait_for_timeout(800)
            lung = len(ed.inner_text())
            if lung < len(text) * 0.8:
                raise SystemExit(f"textul nu a intrat in editor ({lung}/{len(text)})")
            buton = pg.locator(SEND).first
            for _ in range(20):
                if buton.count() and buton.is_enabled():
                    break
                pg.wait_for_timeout(500)
            buton.click()
            jurnal(pg.url, "TRIMIS", len(text))
            spune(f"TRIMIS ({len(text)} car.); astept raspunsul...")
            t0 = time.time(); ultim = ""; stabil = 0
            while time.time() - t0 < maxs:
                pg.wait_for_timeout(3000)
                m = mesaje(pg)
                cur = m[-1] if m else ""
                if len(m) <= inainte and cur == ultim_inainte:
                    continue
                if not genereaza(pg) and cur.strip() and cur == ultim:
                    stabil += 1
                    if stabil >= 2:
                        break
                else:
                    stabil = 0
                ultim = cur
            else:
                spune(f"TIMEOUT dupa {maxs}s; partial:")
            (PUB / f"cgpt_ultim_raspuns{_SUF}.txt").write_text(ultim, encoding="utf-8")
            jurnal(pg.url, "RASPUNS", len(ultim))
            spune(f"=== RASPUNS ({len(ultim)} car., {int(time.time() - t0)}s) ===")
            spune(ultim)
        else:
            raise SystemExit("comanda necunoscuta: " + cmd)

if __name__ == "__main__":
    try:
        main()
    except SystemExit as e:
        spune("EROARE:", e)
        raise
