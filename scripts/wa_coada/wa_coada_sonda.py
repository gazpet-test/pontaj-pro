# Sonda tab-ului WhatsApp al asistentului (verificarea de la 07:30 a cozii; FARA trimitere, FARA navigare, FARA clic, FARA tastatura).
# Se instaleaza LANGA wa_send.py (importa wa_lacat.py de acolo, ca celelalte unelte): ia lacatul tab-ului (rol automat), se conecteaza la Edge-ul
# contului (CDP pe loopback), gaseste tab-ul web.whatsapp.com si citeste DOAR prezenta unor elemente (bara laterala = conectat; codul QR = delogat).
#   WA_CONT=milmoi python -I -X utf8 wa_coada_sonda.py
# Verifica si conditia portii din wa_coada_trimite.py: niciun ascultator keydown / keypress de CAPTURA pe window (citit prin CDP, doar citire).
# Ultima linie: SONDA_OK | SONDA_QR | SONDA_FARA_TAB | SONDA_TABURI_MULTIPLE | SONDA_NEINCARCAT | SONDA_EROARE | SONDA_POARTA_NESIGURA |
#   SONDA_ASCULTATORI_NECITITI | ABORT_BROWSER_NOT_RUNNING |
#   ABORT_CONT_NECUNOSCUT | (de la wa_lacat) ABORT_TAB_OCUPAT / PAUZA_MANUAL / ABORT_LACAT_*. Cod 0 doar la SONDA_OK.
# Nu citeste mesaje, nu scrie nimic in pagina, nu deschide tab-uri (un tab lipsa = SONDA_FARA_TAB, nu se deschide altul).
import os, sys

# Evaluarea din pagina: doar existenta elementelor (niciun text de mesaj nu iese din pagina)
JS_STARE = r"""() => ({
  bara: !!document.querySelector('#pane-side'),
  qr: !!(document.querySelector('canvas[aria-label]') || document.querySelector('[data-ref] canvas') || document.querySelector('[data-testid="qrcode"]')),
  aplicatie: !!document.querySelector('#app')
})"""


def ascultatori_captura_tastatura(listeners):
    """Din DOMDebugger.getEventListeners(window): {tip: cate ascultatoare de CAPTURA} pentru keydown / keyup / keypress. Fail-closed: lista sau o intrare
    fara `type` text / `useCapture` boolean = None (necitit). ACEEASI regula ca wa_coada_trimite.ascultatori_captura (paritate testata; sonda e instalata
    separat, langa wa_send.py). Lansatorul cere exact ascultatoarele portii lui la fiecare trimitere; sonda (fara poarta pusa) cere zero."""
    if not isinstance(listeners, list): return None
    n = {"keydown": 0, "keyup": 0, "keypress": 0}
    for x in listeners:
        if not isinstance(x, dict) or not isinstance(x.get("type"), str) or not isinstance(x.get("useCapture"), bool): return None
        if x["type"] in n and x["useCapture"]: n[x["type"]] += 1
    return n


def clasifica(n_taburi, stare, captura=0):
    """Pur (testat): numarul de tab-uri WhatsApp + rezultatul JS_STARE + ascultatoarele de captura pe window (None = necitite) -> (cod, rc)."""
    if n_taburi == 0: return "SONDA_FARA_TAB", 1
    if n_taburi > 1: return "SONDA_TABURI_MULTIPLE", 1
    if not isinstance(stare, dict): return "SONDA_EROARE", 1
    if stare.get("qr") is True: return "SONDA_QR", 1
    if stare.get("bara") is not True: return "SONDA_NEINCARCAT", 1
    if captura is None: return "SONDA_ASCULTATORI_NECITITI", 1
    total = sum(captura.values()) if isinstance(captura, dict) else captura
    if total > 0: return f"SONDA_POARTA_NESIGURA (ascultatori de tastatura in captura pe window: {captura})", 1
    return "SONDA_OK", 0


def captura_pe_window(page):
    """Citire prin CDP (DOMDebugger.getEventListeners pe obiectul window); nu schimba nimic in pagina. Poarta cozii nu e pusa cand ruleaza sonda
    (sonda tine lacatul tab-ului), deci orice ascultator gasit e al WhatsApp. Eroare = None."""
    cdp = None
    try:
        cdp = page.context.new_cdp_session(page)
        o = cdp.send("Runtime.evaluate", {"expression": "window", "objectGroup": "wa_coada_sonda"})
        oid = o.get("result", {}).get("objectId")
        if not oid: return None
        r = cdp.send("DOMDebugger.getEventListeners", {"objectId": oid})
        try: cdp.send("Runtime.releaseObjectGroup", {"objectGroup": "wa_coada_sonda"})
        except Exception: pass
        return ascultatori_captura_tastatura(r.get("listeners"))
    except Exception:
        return None
    finally:
        if cdp is not None:
            try: cdp.detach()
            except Exception: pass


def main():
    cont = os.environ.get("WA_CONT", "").strip().lower().replace("miloi", "milmoi")
    port = {"razvan": "9333", "milmoi": "9334"}.get(cont)
    if port is None: print("ABORT_CONT_NECUNOSCUT (WA_CONT=razvan|milmoi)"); return 1
    sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
    import wa_lacat                                   # inaintea oricarei folosiri a tab-ului
    from playwright.sync_api import sync_playwright

    def gata(cod, rc):
        wa_lacat.final(rc); print(cod); return rc

    wa_lacat.ia("wa_coada_sonda", wa_cont=cont)
    with sync_playwright() as p:
        wa_lacat.foloseste()
        try: browser = p.chromium.connect_over_cdp("http://127.0.0.1:" + port)
        except Exception: return gata(f"ABORT_BROWSER_NOT_RUNNING (Edge {port})", 1)
        pagini = [pg for ctx in browser.contexts for pg in ctx.pages if "web.whatsapp.com" in (pg.url or "")]
        stare, captura = None, None
        if len(pagini) == 1:
            try: stare = pagini[0].evaluate(JS_STARE)
            except Exception: stare = None
            captura = captura_pe_window(pagini[0])
        cod, rc = clasifica(len(pagini), stare, captura)
        return gata(cod, rc)


if __name__ == "__main__":
    sys.exit(main())
