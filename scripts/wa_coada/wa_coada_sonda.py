# Sonda tab-ului WhatsApp al asistentului (verificarea de la 07:30 a cozii; FARA trimitere, FARA navigare, FARA clic, FARA tastatura).
# Se instaleaza LANGA wa_send.py (importa wa_lacat.py de acolo, ca celelalte unelte): ia lacatul tab-ului (rol automat), se conecteaza la Edge-ul
# contului (CDP pe loopback), gaseste tab-ul web.whatsapp.com si citeste DOAR prezenta unor elemente (bara laterala = conectat; codul QR = delogat).
#   WA_CONT=milmoi python -I -X utf8 wa_coada_sonda.py
# Ultima linie: SONDA_OK | SONDA_QR | SONDA_FARA_TAB | SONDA_TABURI_MULTIPLE | SONDA_NEINCARCAT | SONDA_EROARE | ABORT_BROWSER_NOT_RUNNING |
#   ABORT_CONT_NECUNOSCUT | (de la wa_lacat) ABORT_TAB_OCUPAT / PAUZA_MANUAL / ABORT_LACAT_*. Cod 0 doar la SONDA_OK.
# Nu citeste mesaje, nu scrie nimic in pagina, nu deschide tab-uri (un tab lipsa = SONDA_FARA_TAB, nu se deschide altul).
import os, sys

# Evaluarea din pagina: doar existenta elementelor (niciun text de mesaj nu iese din pagina)
JS_STARE = r"""() => ({
  bara: !!document.querySelector('#pane-side'),
  qr: !!(document.querySelector('canvas[aria-label]') || document.querySelector('[data-ref] canvas') || document.querySelector('[data-testid="qrcode"]')),
  aplicatie: !!document.querySelector('#app')
})"""


def clasifica(n_taburi, stare):
    """Pur (testat): numarul de tab-uri WhatsApp + rezultatul JS_STARE -> (cod, rc)."""
    if n_taburi == 0: return "SONDA_FARA_TAB", 1
    if n_taburi > 1: return "SONDA_TABURI_MULTIPLE", 1
    if not isinstance(stare, dict): return "SONDA_EROARE", 1
    if stare.get("qr") is True: return "SONDA_QR", 1
    if stare.get("bara") is True: return "SONDA_OK", 0
    return "SONDA_NEINCARCAT", 1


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
        stare = None
        if len(pagini) == 1:
            try: stare = pagini[0].evaluate(JS_STARE)
            except Exception: stare = None
        cod, rc = clasifica(len(pagini), stare)
        return gata(cod, rc)


if __name__ == "__main__":
    sys.exit(main())
