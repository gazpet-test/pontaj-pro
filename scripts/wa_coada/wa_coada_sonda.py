# Sonda tab-ului WhatsApp al asistentului (verificarea de la 07:30 a cozii; FARA trimitere, FARA navigare, FARA clic, FARA tastatura).
# Se instaleaza LANGA wa_send.py (importa wa_lacat.py de acolo, ca celelalte unelte): ia lacatul tab-ului (rol automat), se conecteaza la Edge-ul
# contului (CDP pe loopback), gaseste tab-ul web.whatsapp.com si citeste DOAR prezenta unor elemente (bara laterala = conectat; codul QR = delogat).
#   WA_CONT=milmoi python -I -X utf8 wa_coada_sonda.py
# Verifica si conditia portii din wa_coada_trimite.py (citit prin CDP, fara nicio schimbare in pagina): ascultatorii keydown / keypress / keyup de
# CAPTURA pe window se citesc in ordine, cu functia fiecaruia, si se deosebesc ai WhatsApp de o poarta a COZII ramasa (registrul WeakSet
# window.__waCoadaPorti al documentului sau window.__waCoadaPoarta). Ascultatorii WhatsApp sunt asteptati (pagina reala are 3 keydown in captura): lansatorul ii muta dupa poarta la
# fiecare trimitere. NESIGUR doar daca a ramas o poarta a cozii SAU exista ascultatori de tastatura in captura pe window intr-o ALTA lume JS a paginii
# (ex. o extensie: invizibili din lumea paginii, nu pot fi mutati, deci lansatorul ar refuza orice trimitere); NECITITI daca ascultatorii nu se pot
# citi sau unul nu poate fi mutat (fara functie).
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

TIPURI_TASTATURA = ("keydown", "keyup", "keypress")

# ACELASI text ca wa_coada_trimite.JS_AI_NOSTRI (paritate testata): doar citeste (identitate / marcaj), nu schimba nimic.
JS_AI_NOSTRI = r"""function (tok, ...h) {
  const g = window.__waCoadaPoarta, reg = window.__waCoadaPorti;
  const marcat = (x) => reg instanceof WeakSet && reg.has(x);
  return {poarta: g != null,
          ai_nostri: h.map(x => marcat(x) || (!!g && x === g.f)),
          a_portii: h.map(x => !!g && typeof tok === 'string' && g.tok === tok && x === g.f)};
}"""


def ascultatori_tastatura(listeners):
    """Din DOMDebugger.getEventListeners(window): [{type, passive, once, h}] pentru keydown / keyup / keypress in CAPTURA, in ordinea CDP. Fail-closed:
    None la o intrare necitibila sau la un ascultator de tastatura in captura fara functie (objectId) / passive / once (lansatorul nu l-ar putea muta
    dupa poarta). ACEEASI regula ca wa_coada_trimite.ascultatori_tastatura (paritate testata; sonda e instalata separat, langa wa_send.py)."""
    if not isinstance(listeners, list): return None
    r = []
    for x in listeners:
        if not isinstance(x, dict) or not isinstance(x.get("type"), str) or not isinstance(x.get("useCapture"), bool): return None
        if x["type"] in TIPURI_TASTATURA and x["useCapture"]:
            h = x.get("originalHandler")
            oid = h.get("objectId") if isinstance(h, dict) else None
            if not isinstance(oid, str) or not oid or not isinstance(x.get("passive"), bool) or not isinstance(x.get("once"), bool): return None
            r.append({"type": x["type"], "passive": x["passive"], "once": x["once"], "h": oid})
    return r


def marcaj_valid(m, n):
    """Ca wa_coada_trimite.marcaj_valid (paritate testata)."""
    if not isinstance(m, dict) or not isinstance(m.get("poarta"), bool): return False
    return all(isinstance(m.get(k), list) and len(m[k]) == n and all(isinstance(v, bool) for v in m[k]) for k in ("ai_nostri", "a_portii"))


def lumi_secundare(contexte, cadru):
    """Ca wa_coada_trimite.lumi_secundare (paritate testata)."""
    if not isinstance(contexte, list) or not isinstance(cadru, str) or not cadru: return None
    principale, altele = [], []
    for c in contexte:
        if not isinstance(c, dict) or not isinstance(c.get("auxData"), dict): return None
        aux, uid = c["auxData"], c.get("uniqueId")
        if not isinstance(aux.get("frameId"), str) or not aux["frameId"] or not isinstance(aux.get("isDefault"), bool): return None
        if not isinstance(uid, str) or not uid: return None
        if aux["frameId"] != cadru: continue
        (principale if aux["isDefault"] else altele).append(uid)
    return (principale[0], altele) if len(principale) == 1 else None


def numara_tastatura(listeners):
    """Ca wa_coada_trimite.numara_tastatura (paritate testata)."""
    if not isinstance(listeners, list): return None
    n = 0
    for x in listeners:
        if not isinstance(x, dict) or not isinstance(x.get("type"), str) or not isinstance(x.get("useCapture"), bool): return None
        n += x["type"] in TIPURI_TASTATURA and x["useCapture"]
    return n


def tastatura_alte_lumi(cdp, grup):
    """Ca wa_coada_trimite.tastatura_alte_lumi (paritate testata): ascultatorii de tastatura in captura pe window din celelalte lumi JS ale cadrului
    principal (extensii); nu se vad din lumea paginii si lansatorul nu-i poate muta dupa poarta. Doar citire. None = necitit."""
    cadru = cdp.send("Page.getFrameTree")["frameTree"]["frame"]["id"]
    contexte = []
    f = lambda e: contexte.append(e.get("context") if isinstance(e, dict) else None)
    cdp.on("Runtime.executionContextCreated", f)
    try: cdp.send("Runtime.enable")
    finally:
        try: cdp.send("Runtime.disable")
        except Exception: pass
        cdp.remove_listener("Runtime.executionContextCreated", f)
    lumi = lumi_secundare(contexte, cadru)
    if lumi is None: return None
    n = 0
    for i in lumi[1]:
        o = cdp.send("Runtime.evaluate", {"expression": "window", "uniqueContextId": i, "objectGroup": grup})
        oid = (o.get("result") or {}).get("objectId")
        if not oid: return None
        k = numara_tastatura(cdp.send("DOMDebugger.getEventListeners", {"objectId": oid}).get("listeners"))
        if k is None: return None
        n += k
    return lumi[0], n


def stare_ascultatori(lista, marcaj, alte_lumi):
    """Pur (testat): lista ascultatorilor de tastatura in captura (lumea paginii) + marcajul + cati sunt in alte lumi ->
    {"pagina": {tip: n}, "poarta_ramasa": bool, "alte_lumi": n} sau None (necitit)."""
    if lista is None or not marcaj_valid(marcaj, len(lista)): return None
    if not isinstance(alte_lumi, int) or isinstance(alte_lumi, bool) or alte_lumi < 0: return None
    pagina = {t: 0 for t in TIPURI_TASTATURA}
    for x, nostru in zip(lista, marcaj["ai_nostri"]):
        if not nostru: pagina[x["type"]] += 1
    return {"pagina": pagina, "poarta_ramasa": marcaj["poarta"] or any(marcaj["ai_nostri"]), "alte_lumi": alte_lumi}


def clasifica(n_taburi, stare, captura):
    """Pur (testat): numarul de tab-uri WhatsApp + rezultatul JS_STARE + stare_ascultatori (None = necitit) -> (cod, rc)."""
    if n_taburi == 0: return "SONDA_FARA_TAB", 1
    if n_taburi > 1: return "SONDA_TABURI_MULTIPLE", 1
    if not isinstance(stare, dict): return "SONDA_EROARE", 1
    if stare.get("qr") is True: return "SONDA_QR", 1
    if stare.get("bara") is not True: return "SONDA_NEINCARCAT", 1
    if (not isinstance(captura, dict) or not isinstance(captura.get("poarta_ramasa"), bool) or not isinstance(captura.get("alte_lumi"), int)
            or isinstance(captura.get("alte_lumi"), bool)):
        return "SONDA_ASCULTATORI_NECITITI", 1
    if captura["poarta_ramasa"]:
        return "SONDA_POARTA_NESIGURA (o poarta a cozii a ramas in tab: Enter-ul simplu poate fi blocat; reincarca tab-ul WhatsApp)", 1
    if captura["alte_lumi"] != 0:
        return (f"SONDA_POARTA_NESIGURA ({captura['alte_lumi']} ascultatori de tastatura in captura pe window din alta lume JS (extensie): "
                "poarta nu poate fi prima, trimiterile vor fi refuzate)"), 1
    return "SONDA_OK", 0


def captura_pe_window(page):
    """Citire prin CDP (lumile cadrului principal, apoi DOMDebugger.getEventListeners pe window-ul lumii principale + JS_AI_NOSTRI pe functiile
    gasite, apoi lumile din nou: aceeasi lume principala = acelasi document); nu schimba nimic in pagina. Eroare / document schimbat = None."""
    cdp = None
    try:
        cdp = page.context.new_cdp_session(page)
        l1 = tastatura_alte_lumi(cdp, "wa_coada_sonda")
        if l1 is None: return None
        o = cdp.send("Runtime.evaluate", {"expression": "window", "uniqueContextId": l1[0], "objectGroup": "wa_coada_sonda"})
        oid = (o.get("result") or {}).get("objectId")
        if not oid: return None
        lista = ascultatori_tastatura(cdp.send("DOMDebugger.getEventListeners", {"objectId": oid}).get("listeners"))
        if lista is None: return None
        r = cdp.send("Runtime.callFunctionOn", {"functionDeclaration": JS_AI_NOSTRI, "objectId": oid, "returnByValue": True, "silent": True,
                                                "arguments": [{"value": None}] + [{"objectId": x["h"]} for x in lista]})
        if not isinstance(r, dict) or r.get("exceptionDetails"): return None
        l2 = tastatura_alte_lumi(cdp, "wa_coada_sonda")
        if l2 is None or l2[0] != l1[0]: return None
        return stare_ascultatori(lista, (r.get("result") or {}).get("value"), max(l1[1], l2[1]))
    except Exception:
        return None
    finally:
        if cdp is not None:
            try: cdp.send("Runtime.releaseObjectGroup", {"objectGroup": "wa_coada_sonda"})
            except Exception: pass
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
