# Lansatorul trimiterii pentru coada WhatsApp: ruleaza wa_send.py NESCHIMBAT (runpy, ca __main__) si adauga doua porti chiar la Enter, fara sa modifice
# wa_send.py sau wa_lacat.py (folosite si de sesiuni). Se instaleaza in dosarul cozii (langa wa_coada.py); il porneste executorul:
#   python -I -X utf8 wa_coada_trimite.py --wa-send <wa_send.py> --buget-s <s> --oprit <dosar_coada\OPRIT> [--fereastra-enter-s 10] -- <argumente wa_send>
# wa_send.py cheama wa_lacat.pas("enter") imediat inainte de page.keyboard.press("Enter"). Lansatorul inlocuieste wa_lacat.pas (acelasi obiect-modul pe
# care il importa wa_send, prin sys.modules) cu o functie care, la etapa "enter":
#   1. poarta din proces (sincrona): fisierul OPRIT exista -> ABORT_COADA_OPRITA; au trecut peste --buget-s secunde de la CREAREA procesului
#      (GetProcessTimes) -> ABORT_TERMEN_ABSOLUT;
#   2. poarta din BROWSER (Jakarinos r5): instaleaza in pagina conversatiei (variabila globala `page` a lui wa_send, din cadrul apelantului) un ascultator
#      `keydown` in faza de captura pe window, de unica folosinta, care la primul Enter (fara modificatori) se scoate singur si, daca Date.now() a depasit
#      termenul T, il blocheaza (preventDefault + stopImmediatePropagation: WhatsApp nu-l primeste) si noteaza blocarea. T = min(crearea + buget,
#      momentul verificarii OPRIT + --fereastra-enter-s). Browserul verifica T la procesarea tastei, deci o suspendare a procesului Python dupa poarta 1
#      (sau o comanda "Enter" ramasa in tranzit) nu poate duce la un Enter dupa T: limita de 22:00 / expirare (crearea + buget < limita, verificat de
#      executor) si "OPRIT opreste orice Enter mai tarziu de fereastra-enter-s" sunt garantate de browser;
#   3. abia apoi pas() original (etapa marcata atomic + anularea gardianului). Instalarea esuata = ABORT_POARTA_BROWSER_NEINSTALATA (nimic trimis).
# Dupa page.keyboard.press("Enter") (metoda inlocuita doar pentru tasta "Enter" exacta), lansatorul intreaba pagina daca poarta a blocat tasta: da ->
# ABORT_POARTA_BROWSER (Enter blocat in browser; nimic trimis). Intrebarea esuata = wa_send continua (fara bifa -> SENT_PENDING -> incert; sigur).
# Iesirile proprii = ca done() din wa_send: wa_lacat.final(rc), linia de cod, sys.exit(rc); lacatul tab-ului se elibereaza normal (atexit din wa_lacat).
# Coduri proprii (toate INAINTE de Enter / cu Enter blocat): ABORT_TRIMITE_ARGUMENTE, ABORT_TRIMITE_FARA_LACAT, ABORT_TRIMITE_FARA_CREARE,
# ABORT_COADA_OPRITA, ABORT_TERMEN_ABSOLUT, ABORT_POARTA_BROWSER_NEINSTALATA, ABORT_POARTA_BROWSER. Restul iesirii este a lui wa_send.py.
# Limita cunoscuta: daca procesul moare intre instalarea portii si Enter, poarta ramane in tab pana la urmatorul Enter (pe care il consuma: il lasa sa
# treaca daca e inainte de T, altfel il blocheaza o data).
import os, sys, time, uuid, runpy

EPOCA_FILETIME = 116444736000000000
FEREASTRA_ENTER_IMPLICITA = 10.0

# poarta din pagina: o singura data, la primul Enter fara modificatori; T in milisecunde epoca (Date.now()), acelasi ceas al masinii
JS_POARTA = r"""(a) => {
  const tok = a.tok, t = a.t;
  if (window.__waCoadaPoarta) window.removeEventListener('keydown', window.__waCoadaPoarta, true);
  const f = (e) => {
    if (e.key !== 'Enter' || e.shiftKey || e.ctrlKey || e.altKey || e.metaKey) return;
    window.removeEventListener('keydown', f, true);
    if (window.__waCoadaPoarta === f) window.__waCoadaPoarta = null;
    if (Date.now() > t) { e.preventDefault(); e.stopImmediatePropagation(); window.__waCoadaBlocat = tok; }
  };
  window.__waCoadaPoarta = f; window.__waCoadaBlocat = null;
  window.addEventListener('keydown', f, true);
  return tok;
}"""
JS_BLOCAT = r"""(tok) => window.__waCoadaBlocat === tok"""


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
        if stadiu == "enter":
            # 1. poarta din proces
            if os.path.exists(oprit): iesi("ABORT_COADA_OPRITA (fisierul OPRIT al cozii; Enter NU s-a apasat, nimic trimis)")
            acum = time.time()
            if acum - t0 > buget: iesi(f"ABORT_TERMEN_ABSOLUT (peste {int(buget)} s de la crearea procesului; Enter NU s-a apasat, nimic trimis)")
            # 2. poarta din browser: pagina = variabila `page` a lui wa_send (cadrul care a chemat wa_lacat.pas)
            page = sys._getframe(1).f_globals.get("page")
            t_ms = int(min(t0 + buget, acum + fereastra) * 1000)
            try:
                if page is None or page.evaluate(JS_POARTA, {"t": t_ms, "tok": tok}) != tok: raise RuntimeError("poarta neconfirmata")
                kb = page.keyboard
                apasa = kb.press

                def press(key, *a, **kw):
                    r = apasa(key, *a, **kw)
                    if key == "Enter":
                        try: blocat = page.evaluate(JS_BLOCAT, tok) is True
                        except Exception: blocat = False          # necunoscut: wa_send continua (fara bifa -> incert), nimic nu se repeta
                        if blocat: iesi("ABORT_POARTA_BROWSER (Enter blocat in browser: dupa termen sau dupa OPRIT; nimic trimis)")
                    return r

                kb.press = press
            except SystemExit:
                raise
            except Exception:
                iesi("ABORT_POARTA_BROWSER_NEINSTALATA (poarta din pagina nu s-a putut pune; Enter NU s-a apasat, nimic trimis)")
        return original(stadiu)

    wa_lacat.pas = pas
    sys.argv = [wa_send] + rest
    runpy.run_path(wa_send, run_name="__main__")
    return 0


if __name__ == "__main__":
    sys.exit(main())
