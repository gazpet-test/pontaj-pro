# Lansatorul trimiterii pentru coada WhatsApp: ruleaza wa_send.py NESCHIMBAT (runpy, ca __main__) si adauga o verificare SINCRONA chiar inainte de
# Enter, fara sa modifice wa_send.py sau wa_lacat.py (folosite si de sesiuni). Se instaleaza in dosarul cozii (langa wa_coada.py); il porneste executorul:
#   python -I -X utf8 wa_coada_trimite.py --wa-send <cale wa_send.py> --buget-s <secunde> --oprit <cale fisier OPRIT> -- <argumentele lui wa_send>
# wa_send.py cheama wa_lacat.pas("enter") imediat inainte de page.keyboard.press("Enter") (wa_send.py, linia cu `wa_lacat.pas("enter")`). Lansatorul
# inlocuieste wa_lacat.pas (acelasi obiect-modul pe care il importa wa_send, prin sys.modules) cu o functie care, la etapa "enter":
#   - fisierul OPRIT al cozii exista -> ABORT_COADA_OPRITA (nimic trimis; Enter NU se apasa);
#   - au trecut mai mult de --buget-s secunde de la CREAREA acestui proces (ceasul real, GetProcessTimes) -> ABORT_TERMEN_ABSOLUT (nimic trimis).
# Abia apoi cheama pas() original (etapa marcata atomic, anularea gardianului verificata). Iesirea = ca done() din wa_send: wa_lacat.final(rc), linia de
# cod, sys.exit(rc); lacatul tab-ului se elibereaza normal (atexit din wa_lacat). Procesul e creat de executor SUSPENDAT si reluat dupa salvarea pid-ului;
# bugetul numara si timpul de dinaintea reluarii, deci limita e cel mult cea calculata de executor (crearea precede verificarea ferestrei).
# Coduri proprii (toate INAINTE de Enter): ABORT_TRIMITE_ARGUMENTE, ABORT_TRIMITE_FARA_LACAT, ABORT_TRIMITE_FARA_CREARE, ABORT_COADA_OPRITA,
# ABORT_TERMEN_ABSOLUT. Restul iesirii este a lui wa_send.py.
import os, sys, time, runpy

EPOCA_FILETIME = 116444736000000000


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
        if len(opt) < 2 or opt[0] not in ("--wa-send", "--buget-s", "--oprit") or opt[0] in d: return None
        d[opt[0]] = opt[1]; opt = opt[2:]
    if set(d) != {"--wa-send", "--buget-s", "--oprit"}: return None
    try: buget = float(d["--buget-s"])
    except ValueError: return None
    if not (0 < buget < 3600) or not os.path.isabs(d["--wa-send"]) or not os.path.isabs(d["--oprit"]): return None
    return d["--wa-send"], buget, d["--oprit"], rest


def main(argv=None):
    p = _argumente(sys.argv[1:] if argv is None else argv)
    if p is None: print("ABORT_TRIMITE_ARGUMENTE"); return 2
    wa_send, buget, oprit, rest = p
    t0 = _creare_proprie_epoca()
    if t0 is None: print("ABORT_TRIMITE_FARA_CREARE (ora crearii procesului nu se poate citi; nimic trimis)"); return 1
    sys.path.insert(0, os.path.dirname(os.path.abspath(wa_send)))
    try:
        import wa_lacat
    except Exception:
        print("ABORT_TRIMITE_FARA_LACAT (wa_lacat.py lipsa langa wa_send.py; nimic trimis)"); return 1
    original = wa_lacat.pas

    def pas(stadiu=None):
        if stadiu == "enter":
            motiv = None
            if os.path.exists(oprit): motiv = "ABORT_COADA_OPRITA (fisierul OPRIT al cozii; Enter NU s-a apasat, nimic trimis)"
            elif time.time() - t0 > buget: motiv = f"ABORT_TERMEN_ABSOLUT (peste {int(buget)} s de la crearea procesului; Enter NU s-a apasat, nimic trimis)"
            if motiv:
                wa_lacat.final(1); print(motiv); sys.exit(1)
        return original(stadiu)

    wa_lacat.pas = pas
    sys.argv = [wa_send] + rest
    runpy.run_path(wa_send, run_name="__main__")
    return 0


if __name__ == "__main__":
    sys.exit(main())
