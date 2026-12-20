# Canal Copilot (GPT in ChatGPT) prin Playwright atasat la Edge-ul existent (CDP 9333, sesiunea logata a lui Razvan).
# Inlocuieste cgpt_force.mjs (CDP brut). NU inchide Edge (fara browser.close), NU da reload.
# uz:  python cgpt_pw.py stare | ultim | taburi | trimite <fisier.txt> [secunde_max=600]
# iesire: si in C:\Users\Public\cgpt_pw_out.txt (utf-8); raspunsul in cgpt_ultim_raspuns.txt; jurnal in cgpt_conversatii.log
# 09.10.2026: copiat pe serverul AI Gazpet-Claude (identic cu varianta de pe laptop).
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

def main():
    cmd = sys.argv[1] if len(sys.argv) > 1 else "stare"
    with sync_playwright() as p:
        if cmd == "taburi":
            taburi(p)
            return
        pg = pagina(p)
        if cmd == "stare":
            spune("URL:", pg.url)
            spune("genereaza:", genereaza(pg), "| editor vizibil:", pg.locator(EDITOR).count(), "| mesaje asistent:", pg.locator(ASIST).count())
        elif cmd == "ultim":
            m = mesaje(pg)
            spune(m[-1] if m else "(niciun mesaj de la asistent)")
        elif cmd == "trimite":
            text = pathlib.Path(sys.argv[2]).read_text(encoding="utf-8-sig").strip()
            maxs = int(sys.argv[3]) if len(sys.argv) > 3 else 600
            if not text:
                raise SystemExit("mesaj gol")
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
