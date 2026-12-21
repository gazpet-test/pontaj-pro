# Lansatorul trimiterii pentru coada WhatsApp: ruleaza wa_send.py NESCHIMBAT (runpy, ca __main__) si adauga doua porti chiar la Enter, fara sa modifice
# wa_send.py sau wa_lacat.py (folosite si de sesiuni). Se instaleaza in dosarul cozii (langa wa_coada.py); il porneste executorul:
#   python -I -X utf8 wa_coada_trimite.py --wa-send <wa_send.py> --buget-s <s> --oprit <dosar_coada\OPRIT> [--fereastra-enter-s 10] -- <argumente wa_send>
# wa_send.py cheama wa_lacat.pas("enter") imediat inainte de page.keyboard.press("Enter"). Lansatorul inlocuieste wa_lacat.pas (acelasi obiect-modul pe
# care il importa wa_send, prin sys.modules) cu o functie care, la etapa "enter":
#   1. poarta din proces (sincrona): ceasul citit INTAI, apoi fisierul OPRIT -> ABORT_COADA_OPRITA; peste --buget-s secunde de la CREAREA procesului
#      (GetProcessTimes) -> ABORT_TERMEN_ABSOLUT;
#   2. pas() original (etapa marcata atomic + anularea gardianului: un fir anulat se opreste aici, inainte de poarta);
#   3. poarta din BROWSER (Jakarinos r5 - r8): in pagina conversatiei (variabila globala `page` a lui wa_send, din cadrul apelantului) un ascultator pe
#      keydown, keypress SI keyup, in faza de captura pe window, ARMAT pana il scoate lansatorul dupa Enter-ul lui (sau pana la reincarcarea paginii):
#      ORICE eveniment al tastei Enter fara modificatori dupa termenul T e oprit (preventDefault + stopImmediatePropagation: WhatsApp nu-l primeste, la
#      oricare dintre cele trei ar trimite), cele de dinainte trec; keydown si keyup se numara. T = min(crearea + buget, ceasul citit la pasul 1 + --fereastra-enter-s). Browserul verifica T la procesarea tastei, deci nici o suspendare
#      a procesului Python, nici o comanda ramasa in tranzit, nici un Enter al omului in tab (poarta nu se consuma) nu pot duce la un Enter dupa T:
#      limita de 22:00 / expirare (crearea + buget < limita, verificat de executor) si "OPRIT opreste orice Enter mai tarziu de fereastra-enter-s" sunt
#      impuse de browser. POARTA E PRIMA (sonda 21.12.2026: WhatsApp Web are el insusi 3 ascultatori keydown in captura pe window, pusi la incarcare;
#      ascultatorii de pe acelasi obiect si aceeasi faza ruleaza in ordinea inregistrarii, deci o poarta adaugata dupa ei ar rula DUPA ei): prin CDP se
#      citesc ascultatorii de tastatura in captura pe window, in ordine (DOMDebugger.getEventListeners, cu obiectul functiei fiecaruia), apoi INTR-UN
#      SINGUR apel sincron in pagina se scot ai paginii, se pune poarta, se pun la loc ai paginii in aceeasi ordine si cu aceleasi optiuni (capture /
#      passive / once). Verificat la FIECARE trimitere, prin a doua citire CDP: pe fiecare tip (keydown / keypress / keyup) primul ascultator in
#      captura pe window e poarta ACESTEI trimiteri (identitate + tok), o singura data, iar ai paginii sunt tot atatia; altfel / necitit ->
#      ABORT_POARTA_BROWSER_NESIGURA (poarta scoasa, Enter neapasat). Window in captura e primul nod al drumului oricarui eveniment de tastatura, deci
#      poarta prima ruleaza inaintea ORICARUI ascultator al paginii. Ascultatorii din ALTE lumi JS ale paginii (scriptul unei extensii) nu apar in
#      citirea din lumea paginii si nu pot fi mutati: lumile se enumera (Runtime.enable) si trebuie sa aiba 0 ascultatori de tastatura in captura pe
#      window, inainte si dupa punere (altfel NESIGURA). Probat intr-un Edge real (test_wa_coada.py, TestBrowserReal), cu 3 ascultatori
#      "WhatsApp" pusi in captura pe window inaintea portii: dupa T, nici ei, nici document (captura / bubble), nici editorul, nici window bubble nu
#      primesc nimic, iar editorul ramane neschimbat. Instalarea esuata = ABORT_POARTA_BROWSER_NEINSTALATA (nimic trimis).
# Dupa page.keyboard.press("Enter") (metoda inlocuita doar pentru tasta "Enter" exacta; press se intoarce dupa procesarea tastei), lansatorul citeste
# starea portii si o scoate: exact o apasare vazuta si blocata INTREG (keydown si keyup) -> ABORT_POARTA_BROWSER (nimic trimis); orice altceva (alt Enter
# in tab, keyup trecut, stare necitita) = ambiguu: wa_send continua (fara bifa -> SENT_PENDING -> incert; sigur).
# Iesirile proprii = ca done() din wa_send: wa_lacat.final(rc), linia de cod, sys.exit(rc); lacatul tab-ului se elibereaza normal (atexit din wa_lacat).
# Coduri proprii (toate INAINTE de Enter / cu Enter blocat): ABORT_TRIMITE_ARGUMENTE, ABORT_TRIMITE_FARA_LACAT, ABORT_TRIMITE_FARA_CREARE,
# ABORT_COADA_OPRITA, ABORT_TERMEN_ABSOLUT, ABORT_POARTA_BROWSER_NEINSTALATA, ABORT_POARTA_BROWSER_NESIGURA, ABORT_POARTA_BROWSER. Restul iesirii este
# a lui wa_send.py.
# Limite cunoscute: daca procesul moare intre punerea portii si scoaterea ei, poarta ramane in tab pana la reincarcarea paginii si blocheaza Enter-ul
# simplu dupa T (lacatul tab-ului ramane si el al procesului mort -> paznicul anunta omul, care reincarca tab-ul; sonda o vede dupa marcaj).
# Ascultatorii paginii pusi la loc NU mai sunt legati de un eventual AbortSignal al paginii (CDP nu-l arata): un abort ulterior al paginii nu-i mai
# scoate (raman pana la reincarcarea tab-ului). Nu atinge siguranta (raman dupa poarta); doar comportamentul paginii.
import os, sys, time, uuid, runpy

EPOCA_FILETIME = 116444736000000000
FEREASTRA_ENTER_IMPLICITA = 10.0

# Poarta din pagina (Jakarinos r6): ARMATA pana o scoate lansatorul (JS_SCOATE, dupa Enter-ul lui) sau pana la reincarcarea paginii; NU se consuma la
# primul Enter. Fiecare Enter fara modificatori e numarat (n) si: Date.now() > T -> blocat (preventDefault + stopImmediatePropagation), altfel trece.
# T in milisecunde epoca (Date.now()), acelasi ceas al masinii.
# Jakarinos r8: poarta acopera TOATE evenimentele tastei (keydown, keypress, keyup): oricare dintre ele, cu Enter fara modificatori dupa T, e oprit
# (preventDefault + stopImmediatePropagation) - nu conteaza la care eveniment trimite WhatsApp. keydown si keyup se numara separat (n / nu).
# Poarta PRIMA (sonda 21.12.2026): `a.pagina` = ascultatorii paginii de tastatura in captura pe window ({type, passive, once}, in ordinea CDP),
# iar h = functiile lor (obiectele trimise prin CDP, in aceeasi ordine). Totul sincron: scoate-i, pune poarta, pune-i la loc (in `finally`, ca o
# eroare la jumatate sa nu lase pagina fara ei; re-adaugarea unui ascultator deja prezent nu face nimic). Functia portii poarta marcajul
# __waCoadaPoarta (nescriibil), ca sonda sa deosebeasca o poarta ramasa de ascultatorii paginii.
JS_POARTA = r"""function (a, ...h) {
  const tipuri = ['keydown', 'keypress', 'keyup'];
  if (!Array.isArray(a.pagina) || a.pagina.length !== h.length) throw new Error('pagina');
  const vechi = window.__waCoadaPoarta;
  if (vechi) for (const t of tipuri) window.removeEventListener(t, vechi.f, true);
  const g = {tok: a.tok, t: a.t, n: 0, ultim: null, nu: 0, ultim_up: null};
  g.f = (e) => {
    if (e.key !== 'Enter' || e.shiftKey || e.ctrlKey || e.altKey || e.metaKey) return;
    const tarziu = Date.now() > g.t;
    if (e.type === 'keydown') { g.n++; g.ultim = tarziu ? 'blocat' : 'trecut'; }
    else if (e.type === 'keyup') { g.nu++; g.ultim_up = tarziu ? 'blocat' : 'trecut'; }
    if (tarziu) { e.preventDefault(); e.stopImmediatePropagation(); }
  };
  Object.defineProperty(g.f, '__waCoadaPoarta', {value: true});
  const p = a.pagina.map((x, i) => ({type: x.type, h: h[i], o: {capture: true, passive: x.passive === true, once: x.once === true}}));
  try {
    for (const x of p) window.removeEventListener(x.type, x.h, true);
    window.__waCoadaPoarta = g;
    for (const t of tipuri) window.addEventListener(t, g.f, true);
  } finally {
    for (const x of p) window.addEventListener(x.type, x.h, x.o);
  }
  return a.tok;
}"""
# Marcajul ascultatorilor (h, in ordinea CDP): ai_nostri = orice poarta a cozii (marcaj sau poarta curenta din window); a_portii = EXACT poarta cu
# tok-ul dat (identitate). poarta = exista poarta in window. ACELASI text in wa_coada_sonda.py (paritate testata).
JS_AI_NOSTRI = r"""function (tok, ...h) {
  const g = window.__waCoadaPoarta;
  return {poarta: g != null,
          ai_nostri: h.map(x => !!x && (x.__waCoadaPoarta === true || (!!g && x === g.f))),
          a_portii: h.map(x => !!g && typeof tok === 'string' && g.tok === tok && x === g.f)};
}"""
JS_STARE = r"""(tok) => { const g = window.__waCoadaPoarta;
  return (g && g.tok === tok) ? {n: g.n, ultim: g.ultim, nu: g.nu, ultim_up: g.ultim_up} : null; }"""
JS_SCOATE = r"""(tok) => { const g = window.__waCoadaPoarta;
  if (g && g.tok === tok) { for (const t of ['keydown', 'keypress', 'keyup']) window.removeEventListener(t, g.f, true); window.__waCoadaPoarta = null; return true; }
  return false; }"""


TIPURI_TASTATURA = ("keydown", "keyup", "keypress")


def ascultatori_tastatura(listeners):
    """Din DOMDebugger.getEventListeners(window): lista ascultatorilor keydown / keyup / keypress in faza de CAPTURA, in ordinea CDP (= ordinea
    inregistrarii = ordinea in care ii cheama browserul), ca [{type, passive, once, h}] (h = objectId-ul functiei date la addEventListener).
    Fail-closed: lista sau o intrare fara `type` text / `useCapture` boolean = None; la un ascultator de tastatura in captura si fara
    originalHandler.objectId / `passive` / `once` booleene = None (nu poate fi mutat dupa poarta). ACEEASI regula ca wa_coada_sonda (paritate testata)."""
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
    """Rezultatul JS_AI_NOSTRI pentru n ascultatori: {poarta: bool, ai_nostri: [bool]*n, a_portii: [bool]*n}. Altfel False (necitit)."""
    if not isinstance(m, dict) or not isinstance(m.get("poarta"), bool): return False
    return all(isinstance(m.get(k), list) and len(m[k]) == n and all(isinstance(v, bool) for v in m[k]) for k in ("ai_nostri", "a_portii"))


def poarta_prima(pagina, dupa, marcaj):
    """Pur (testat). Dupa punere (`dupa` + `marcaj` = a doua citire CDP): pe FIECARE tip (keydown / keypress / keyup) primul ascultator in captura pe
    window e poarta acestei trimiteri (a_portii), ea apare o singura data, nicio alta poarta a cozii nu e in lista, iar ascultatorii paginii sunt
    tot atatia cat in `pagina` (prima citire, fara portile cozii). Altfel False."""
    if any(n and not a for n, a in zip(marcaj["ai_nostri"], marcaj["a_portii"])): return False
    for t in TIPURI_TASTATURA:
        seq = [a for x, a in zip(dupa, marcaj["a_portii"]) if x["type"] == t]
        if not seq or seq[0] is not True or seq.count(True) != 1 or len(seq) - 1 != sum(1 for x in pagina if x["type"] == t): return False
    return True


GRUP_CDP = "wa_coada_poarta"


def _cheama(cdp, oid, functie, argumente):
    """Runtime.callFunctionOn pe window (lumea principala a paginii); valoarea intoarsa sau None (exceptie in pagina)."""
    r = cdp.send("Runtime.callFunctionOn", {"functionDeclaration": functie, "objectId": oid, "arguments": argumente, "returnByValue": True,
                                            "silent": True})
    if not isinstance(r, dict) or r.get("exceptionDetails"): return None
    return (r.get("result") or {}).get("value")


def lumi_secundare(contexte, cadru):
    """Pur (testat): contextele JS raportate la Runtime.enable -> id-urile celorlalte lumi (izolate: extensii, Playwright) ale cadrului principal.
    None (necitit) daca lumea principala a cadrului nu apare (lista incompleta) sau o intrare nu e citibila."""
    if not isinstance(contexte, list): return None
    principala, altele = False, []
    for c in contexte:
        if not isinstance(c, dict) or not isinstance(c.get("auxData"), dict): return None
        if c["auxData"].get("frameId") != cadru: continue
        if c["auxData"].get("isDefault") is True: principala = True
        elif isinstance(c.get("id"), int) and not isinstance(c.get("id"), bool): altele.append(c["id"])
        else: return None
    return altele if principala else None


def numara_tastatura(listeners):
    """Cate ascultatoare keydown / keyup / keypress in captura are lista CDP; None daca lista / o intrare nu e citibila."""
    if not isinstance(listeners, list): return None
    n = 0
    for x in listeners:
        if not isinstance(x, dict) or not isinstance(x.get("type"), str) or not isinstance(x.get("useCapture"), bool): return None
        n += x["type"] in TIPURI_TASTATURA and x["useCapture"]
    return n


def tastatura_alte_lumi(cdp, grup):
    """Ascultatorii de tastatura in captura pe window din CELELALTE lumi JS ale cadrului principal (ex. scriptul unei extensii). Ei NU apar in citirea
    din lumea paginii, nu pot fi mutati dupa poarta si, pusi inaintea ei, ruleaza inaintea ei (probat in Edge real) -> trebuie sa fie 0.
    Lumile se afla din Runtime.enable (browserul raporteaza toate contextele existente inaintea raspunsului). Doar citire. None = necitit."""
    cadru = cdp.send("Page.getFrameTree")["frameTree"]["frame"]["id"]
    contexte = []
    f = lambda e: contexte.append(e.get("context") if isinstance(e, dict) else None)
    cdp.on("Runtime.executionContextCreated", f)
    try: cdp.send("Runtime.enable")
    finally:
        try: cdp.send("Runtime.disable")
        except Exception: pass
        cdp.remove_listener("Runtime.executionContextCreated", f)
    altele = lumi_secundare(contexte, cadru)
    if altele is None: return None
    n = 0
    for i in altele:
        o = cdp.send("Runtime.evaluate", {"expression": "window", "contextId": i, "objectGroup": grup})
        oid = (o.get("result") or {}).get("objectId")
        if not oid: return None
        k = numara_tastatura(cdp.send("DOMDebugger.getEventListeners", {"objectId": oid}).get("listeners"))
        if k is None: return None
        n += k
    return n


def _citeste(cdp, tok):
    """(oid window, lista ascultatorilor de tastatura in captura, marcaj, n din alte lumi) sau None (necitit). Doar citire."""
    o = cdp.send("Runtime.evaluate", {"expression": "window", "objectGroup": GRUP_CDP})
    oid = (o.get("result") or {}).get("objectId")
    if not oid: return None
    lista = ascultatori_tastatura(cdp.send("DOMDebugger.getEventListeners", {"objectId": oid}).get("listeners"))
    if lista is None: return None
    m = _cheama(cdp, oid, JS_AI_NOSTRI, [{"value": tok}] + [{"objectId": x["h"]} for x in lista])
    if not marcaj_valid(m, len(lista)): return None
    alte = tastatura_alte_lumi(cdp, GRUP_CDP)
    if alte is None: return None
    return oid, lista, m, alte


def pune_poarta(page, t_ms, tok):
    """Pune poarta PRIMA in captura pe window si o verifica. None = pusa si verificata; altfel (fel, motiv), fel = "NEINSTALATA" | "NESIGURA"
    (apelantul scoate poarta si nu apasa Enter)."""
    cdp = None
    try:
        cdp = page.context.new_cdp_session(page)
        c = _citeste(cdp, tok)
        if c is None: return "NESIGURA", "ascultatorii de tastatura din captura pe window nu se pot citi"
        oid, lista, m, alte = c
        if alte != 0: return "NESIGURA", f"{alte} ascultatori de tastatura in captura pe window din alta lume JS (extensie): poarta nu poate fi prima"
        pagina = [x for x, nostru in zip(lista, m["ai_nostri"]) if not nostru]
        try:
            r = _cheama(cdp, oid, JS_POARTA, [{"value": {"t": t_ms, "tok": tok, "pagina": [{k: x[k] for k in ("type", "passive", "once")} for x in pagina]}}]
                        + [{"objectId": x["h"]} for x in pagina])
        except Exception:
            r = None
        if r != tok: return "NEINSTALATA", "poarta din pagina nu s-a putut pune"
        c2 = _citeste(cdp, tok)
        if c2 is None: return "NESIGURA", "ascultatorii de dupa punere nu se pot citi"
        if c2[3] != 0 or not poarta_prima(pagina, c2[1], c2[2]): return "NESIGURA", "poarta nu e prima pe fiecare tip de tasta in captura pe window"
        return None
    except Exception:
        return "NESIGURA", "citirea CDP a esuat"
    finally:
        if cdp is not None:
            try: cdp.send("Runtime.releaseObjectGroup", {"objectGroup": GRUP_CDP})
            except Exception: pass
            try: cdp.detach()
            except Exception: pass


def _creare_proprie_epoca():
    """Ora crearii acestui proces (secunde epoca) sau None (nu se poate citi = refuz, fail-closed)."""
    if os.name != "nt": return None
    try:
        import ctypes
        from ctypes import wintypes
        k = ctypes.WinDLL("kernel32", use_last_error=True)
        k.GetCurrentProcess.restype = wintypes.HANDLE
        k.GetProcessTimes.argtypes = (wintypes.HANDLE,) + (ctypes.POINTER(wintypes.FILETIME),) * 4
        c, e, kk, u = wintypes.FILETIME(), wintypes.FILETIME(), wintypes.FILETIME(), wintypes.FILETIME()
        if not k.GetProcessTimes(k.GetCurrentProcess(), ctypes.byref(c), ctypes.byref(e), ctypes.byref(kk), ctypes.byref(u)): return None
        return (((c.dwHighDateTime << 32) | c.dwLowDateTime) - EPOCA_FILETIME) / 1e7
    except Exception:
        return None


def _argumente(a):
    if "--" not in a: return None
    i = a.index("--"); opt, rest = a[:i], a[i + 1:]
    d = {}
    while opt:
        if len(opt) < 2 or opt[0] not in ("--wa-send", "--buget-s", "--oprit", "--fereastra-enter-s") or opt[0] in d: return None
        d[opt[0]] = opt[1]; opt = opt[2:]
    if not {"--wa-send", "--buget-s", "--oprit"} <= set(d): return None
    try: buget = float(d["--buget-s"]); fer = float(d.get("--fereastra-enter-s", FEREASTRA_ENTER_IMPLICITA))
    except ValueError: return None
    if not (0 < buget < 3600) or not (0 < fer <= 60) or not os.path.isabs(d["--wa-send"]) or not os.path.isabs(d["--oprit"]): return None
    return d["--wa-send"], buget, d["--oprit"], fer, rest


def main(argv=None):
    p = _argumente(sys.argv[1:] if argv is None else argv)
    if p is None: print("ABORT_TRIMITE_ARGUMENTE"); return 2
    wa_send, buget, oprit, fereastra, rest = p
    t0 = _creare_proprie_epoca()
    if t0 is None: print("ABORT_TRIMITE_FARA_CREARE (ora crearii procesului nu se poate citi; nimic trimis)"); return 1
    sys.path.insert(0, os.path.dirname(os.path.abspath(wa_send)))
    try:
        import wa_lacat
    except Exception:
        print("ABORT_TRIMITE_FARA_LACAT (wa_lacat.py lipsa langa wa_send.py; nimic trimis)"); return 1
    original = wa_lacat.pas
    tok = uuid.uuid4().hex

    def iesi(motiv):
        wa_lacat.final(1); print(motiv); sys.exit(1)

    def pas(stadiu=None):
        if stadiu != "enter": return original(stadiu)
        # 1. poarta din proces. Ceasul se citeste INAINTEA verificarii OPRIT (Jakarinos r6 P1): un OPRIT aparut dupa citire e vazut de verificare,
        #    iar unul aparut dupa verificare lasa Enter-ul doar pana la acum + fereastra <= aparitia lui + fereastra.
        acum = time.time()
        if os.path.exists(oprit): iesi("ABORT_COADA_OPRITA (fisierul OPRIT al cozii; Enter NU s-a apasat, nimic trimis)")
        if acum - t0 > buget: iesi(f"ABORT_TERMEN_ABSOLUT (peste {int(buget)} s de la crearea procesului; Enter NU s-a apasat, nimic trimis)")
        # pas() original INAINTEA portii: daca gardianul wa_lacat a anulat, firul se opreste aici si nicio poarta nu ramane in tab
        r = original(stadiu)
        # 2. poarta din browser: pagina = variabila `page` a lui wa_send (cadrul care a chemat wa_lacat.pas)
        page = sys._getframe(1).f_globals.get("page")
        t_ms = int(min(t0 + buget, acum + fereastra) * 1000)
        try:
            if page is None: raise RuntimeError("fara pagina")
            # Poarta PRIMA (sonda 21.12.2026, inlocuieste "singurul ascultator" din Jakarinos r7): ascultatorii WhatsApp de captura pe window sunt mutati
            # DUPA poarta, iar a doua citire CDP verifica ordinea. Unul pus de pagina DUPA aceasta verificare ruleaza dupa poarta (oprit de
            # stopImmediatePropagation). Citire esuata / poarta nu e prima = refuz, poarta scoasa, Enter neapasat.
            refuz = pune_poarta(page, t_ms, tok)
            if refuz is not None:
                try: page.evaluate(JS_SCOATE, tok)
                except Exception: pass
                if refuz[0] == "NEINSTALATA": raise RuntimeError(refuz[1])
                iesi(f"ABORT_POARTA_BROWSER_NESIGURA ({refuz[1]}; Enter NU s-a apasat, nimic trimis)")
            kb = page.keyboard
            apasa = kb.press

            def press(key, *a, **kw):
                rez = apasa(key, *a, **kw)
                if key == "Enter":
                    try: st = page.evaluate(JS_STARE, tok)
                    except Exception: st = None
                    try: page.evaluate(JS_SCOATE, tok)
                    except Exception: pass
                    # dovada de blocare DOAR daca poarta a vazut exact o apasare (al nostru: press se intoarce dupa procesarea lui keyup) si a blocat-o
                    # INTREAGA: keydown SI keyup (keypress e anulat de keydown blocat). Alt Enter in tab, keyup netrecut prin poarta sau stare necitita =
                    # ambiguu: wa_send continua (fara bifa -> incert), nimic nu se repeta
                    if (isinstance(st, dict) and st.get("n") == 1 and st.get("ultim") == "blocat" and st.get("nu") == 1
                            and st.get("ultim_up") == "blocat"):
                        iesi("ABORT_POARTA_BROWSER (Enter blocat in browser: dupa termen sau dupa OPRIT; nimic trimis)")
                return rez

            kb.press = press
        except SystemExit:
            raise
        except Exception:
            try: page.evaluate(JS_SCOATE, tok)
            except Exception: pass
            iesi("ABORT_POARTA_BROWSER_NEINSTALATA (poarta din pagina nu s-a putut pune; Enter NU s-a apasat, nimic trimis)")
        return r

    wa_lacat.pas = pas
    sys.argv = [wa_send] + rest
    runpy.run_path(wa_send, run_name="__main__")
    return 0


if __name__ == "__main__":
    sys.exit(main())
