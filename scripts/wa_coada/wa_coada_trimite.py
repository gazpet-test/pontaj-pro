# Lansatorul trimiterii pentru coada WhatsApp: ruleaza wa_send.py NESCHIMBAT (runpy, ca __main__) si adauga doua porti chiar la Enter, fara sa modifice
# wa_send.py sau wa_lacat.py (folosite si de sesiuni). Se instaleaza in dosarul cozii (langa wa_coada.py); il porneste executorul:
#   python -I -X utf8 wa_coada_trimite.py --wa-send <wa_send.py> --buget-s <s> --oprit <dosar_coada\OPRIT> [--fereastra-enter-s 10] -- <argumente wa_send>
# wa_send.py cheama wa_lacat.pas("enter") imediat inainte de page.keyboard.press("Enter"). Lansatorul inlocuieste wa_lacat.pas (acelasi obiect-modul pe
# care il importa wa_send, prin sys.modules) cu o functie care, la etapa "enter":
#   1. poarta din proces (sincrona): ceasul citit INTAI, apoi fisierul OPRIT -> ABORT_COADA_OPRITA; peste --buget-s secunde de la CREAREA procesului
#      (GetProcessTimes) -> ABORT_TERMEN_ABSOLUT;
#   2. pas() original (etapa marcata atomic + anularea gardianului: un fir anulat se opreste aici, inainte de poarta);
#   3. poarta din BROWSER (Jakarinos r5 / r6): in pagina conversatiei (variabila globala `page` a lui wa_send, din cadrul apelantului) un ascultator
#      `keydown` in faza de captura pe window, ARMAT pana il scoate lansatorul dupa Enter-ul lui (sau pana la reincarcarea paginii): ORICE Enter fara
#      modificatori dupa termenul T e blocat (preventDefault + stopImmediatePropagation: WhatsApp nu-l primeste), cele de dinainte trec; fiecare Enter e
#      numarat. T = min(crearea + buget, ceasul citit la pasul 1 + --fereastra-enter-s). Browserul verifica T la procesarea tastei, deci nici o suspendare
#      a procesului Python, nici o comanda ramasa in tranzit, nici un Enter al omului in tab (poarta nu se consuma) nu pot duce la un Enter dupa T:
#      limita de 22:00 / expirare (crearea + buget < limita, verificat de executor) si "OPRIT opreste orice Enter mai tarziu de fereastra-enter-s" sunt
#      impuse de browser. PRECONDITIE verificata la FIECARE trimitere, imediat dupa punerea portii (CDP DOMDebugger.getEventListeners pe window, doar
#      citire): poarta e SINGURUL ascultator de tastatura in captura pe window (unul pus de WhatsApp inaintea ei ar rula primul); altfel / necitit ->
#      ABORT_POARTA_BROWSER_NESIGURA (poarta scoasa, Enter neapasat). Instalarea esuata = ABORT_POARTA_BROWSER_NEINSTALATA (nimic trimis).
# Dupa page.keyboard.press("Enter") (metoda inlocuita doar pentru tasta "Enter" exacta; press se intoarce dupa procesarea tastei), lansatorul citeste
# starea portii si o scoate: exact un Enter vazut si acela blocat -> ABORT_POARTA_BROWSER (nimic trimis); orice altceva (alt Enter in tab, stare necitita)
# = ambiguu: wa_send continua (fara bifa -> SENT_PENDING -> incert; sigur).
# Iesirile proprii = ca done() din wa_send: wa_lacat.final(rc), linia de cod, sys.exit(rc); lacatul tab-ului se elibereaza normal (atexit din wa_lacat).
# Coduri proprii (toate INAINTE de Enter / cu Enter blocat): ABORT_TRIMITE_ARGUMENTE, ABORT_TRIMITE_FARA_LACAT, ABORT_TRIMITE_FARA_CREARE,
# ABORT_COADA_OPRITA, ABORT_TERMEN_ABSOLUT, ABORT_POARTA_BROWSER_NEINSTALATA, ABORT_POARTA_BROWSER_NESIGURA, ABORT_POARTA_BROWSER. Restul iesirii este
# a lui wa_send.py.
# Limita cunoscuta: daca procesul moare intre punerea portii si scoaterea ei, poarta ramane in tab pana la reincarcarea paginii si blocheaza Enter-ul
# simplu dupa T (lacatul tab-ului ramane si el al procesului mort -> paznicul anunta omul, care reincarca tab-ul).
import os, sys, time, uuid, runpy

EPOCA_FILETIME = 116444736000000000
FEREASTRA_ENTER_IMPLICITA = 10.0

# Poarta din pagina (Jakarinos r6): ARMATA pana o scoate lansatorul (JS_SCOATE, dupa Enter-ul lui) sau pana la reincarcarea paginii; NU se consuma la
# primul Enter. Fiecare Enter fara modificatori e numarat (n) si: Date.now() > T -> blocat (preventDefault + stopImmediatePropagation), altfel trece.
# T in milisecunde epoca (Date.now()), acelasi ceas al masinii.
JS_POARTA = r"""(a) => {
  if (window.__waCoadaPoarta) window.removeEventListener('keydown', window.__waCoadaPoarta.f, true);
  const g = {tok: a.tok, t: a.t, n: 0, ultim: null};
  g.f = (e) => {
    if (e.key !== 'Enter' || e.shiftKey || e.ctrlKey || e.altKey || e.metaKey) return;
    g.n++;
    if (Date.now() > g.t) { e.preventDefault(); e.stopImmediatePropagation(); g.ultim = 'blocat'; } else { g.ultim = 'trecut'; }
  };
  window.__waCoadaPoarta = g;
  window.addEventListener('keydown', g.f, true);
  return a.tok;
}"""
JS_STARE = r"""(tok) => { const g = window.__waCoadaPoarta; return (g && g.tok === tok) ? {n: g.n, ultim: g.ultim} : null; }"""
JS_SCOATE = r"""(tok) => { const g = window.__waCoadaPoarta;
  if (g && g.tok === tok) { window.removeEventListener('keydown', g.f, true); window.__waCoadaPoarta = null; return true; } return false; }"""


TIPURI_TASTATURA = ("keydown", "keyup", "keypress")


def ascultatori_captura(listeners):
    """Din DOMDebugger.getEventListeners(window): cate ascultatoare de tastatura (keydown / keyup / keypress) in faza de CAPTURA are window. Fail-closed:
    lista sau o intrare fara `type` text / `useCapture` boolean = None (necitit). Aceeasi regula ca wa_coada_sonda.ascultatori_captura_tastatura
    (paritate testata)."""
    if not isinstance(listeners, list): return None
    n = 0
    for x in listeners:
        if not isinstance(x, dict) or not isinstance(x.get("type"), str) or not isinstance(x.get("useCapture"), bool): return None
        if x["type"] in TIPURI_TASTATURA and x["useCapture"]: n += 1
    return n


def captura_pe_window(page):
    """Citire prin CDP (Runtime.evaluate("window") + DOMDebugger.getEventListeners); nu schimba nimic in pagina. Eroare = None (necitit)."""
    cdp = None
    try:
        cdp = page.context.new_cdp_session(page)
        o = cdp.send("Runtime.evaluate", {"expression": "window", "objectGroup": "wa_coada_poarta"})
        oid = (o.get("result") or {}).get("objectId")
        if not oid: return None
        r = cdp.send("DOMDebugger.getEventListeners", {"objectId": oid})
        try: cdp.send("Runtime.releaseObjectGroup", {"objectGroup": "wa_coada_poarta"})
        except Exception: pass
        return ascultatori_captura(r.get("listeners"))
    except Exception:
        return None
    finally:
        if cdp is not None:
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
            if page is None or page.evaluate(JS_POARTA, {"t": t_ms, "tok": tok}) != tok: raise RuntimeError("poarta neconfirmata")
            # Precondita (Jakarinos r7): poarta trebuie sa fie SINGURUL ascultator de tastatura in captura pe window. Un ascultator pus de WhatsApp
            # INAINTEA ei ar rula primul (si ar putea trimite inaintea blocarii); unul pus DUPA aceasta citire ruleaza dupa poarta (blocat de
            # stopImmediatePropagation). Citire esuata / alt numar decat 1 = refuz, poarta scoasa, Enter neapasat.
            n_captura = captura_pe_window(page)
            if n_captura != 1:
                try: page.evaluate(JS_SCOATE, tok)
                except Exception: pass
                iesi(f"ABORT_POARTA_BROWSER_NESIGURA ({'ascultatori necititi' if n_captura is None else str(n_captura) + ' ascultatori de captura'} "
                     f"pe window; Enter NU s-a apasat, nimic trimis)")
            kb = page.keyboard
            apasa = kb.press

            def press(key, *a, **kw):
                rez = apasa(key, *a, **kw)
                if key == "Enter":
                    try: st = page.evaluate(JS_STARE, tok)
                    except Exception: st = None
                    try: page.evaluate(JS_SCOATE, tok)
                    except Exception: pass
                    # dovada de blocare DOAR daca poarta a vazut exact un Enter (al nostru: press se intoarce dupa procesarea tastei) si l-a blocat;
                    # alt Enter in tab (n != 1) sau stare necitita = ambiguu: wa_send continua (fara bifa -> incert), nimic nu se repeta
                    if isinstance(st, dict) and st.get("n") == 1 and st.get("ultim") == "blocat":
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
