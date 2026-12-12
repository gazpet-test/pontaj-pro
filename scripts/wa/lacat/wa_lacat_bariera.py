# Bariera lacatului tab-ului WhatsApp (r4, dupa Jakarinos r4 P1): o comanda no-op trimisa tab-ului WhatsApp al contului si CONFIRMATA de el.
# Chromium aplica mesajele DevTools ale unui tab pe firul principal al paginii, in ordinea in care browserul le-a primit: cand tab-ul raspunde cu
# marcajul nou (token unic), toate comenzile primite inaintea barierei (inclusiv ale unui driver deja mort) s-au aplicat. Orice esec = None
# (apelantul NU preda lacatul). Scrie in pagina doar window.__wa_lacat_bariera (token); nu citeste conversatii, nu apasa nimic.
# Folosit DOAR de wa_lacat.py (eliberare, ajutorul de la termen, spargerea unui lacat mort). Edge CDP doar pe loopback.
PORT = {"owner": "9333", "asistent": "9334"}


def bariera(cont, tok, timeout):
    from playwright.sync_api import sync_playwright
    if cont not in PORT: return None
    with sync_playwright() as p:
        b = p.chromium.connect_over_cdp("http://127.0.0.1:" + PORT[cont], timeout=int(timeout * 1000))
        pagini = [pg for ctx in b.contexts for pg in ctx.pages if "web.whatsapp.com" in (pg.url or "")]
        if len(pagini) != 1: return None                              # niciun tab / mai multe: nu se poate dovedi nimic
        r = pagini[0].evaluate("t => { window.__wa_lacat_bariera = t; return window.__wa_lacat_bariera; }", tok)
        return r if r == tok else None
