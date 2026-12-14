# Bariera FALSA (doar teste; aleasa cu WA_LACAT_BARIERA_MODUL, acceptat de wa_lacat.py numai din test_fals/). Cu FAKE_BROWSER_PORT trimite
# „BARIERA <tok>” browserului fals (fake_browser.py), care raspunde abia dupa ce a aplicat tot ce primise inainte si toate celelalte conexiuni s-au
# inchis. Fara browser fals: nimic de asteptat (tok). FAKE_BARIERA=esec: browserul nu confirma (None).
import os, socket


def bariera(cont, tok, timeout):
    if os.environ.get("FAKE_BARIERA") == "esec": return None
    port = os.environ.get("FAKE_BROWSER_PORT")
    if not port: return tok
    with socket.create_connection(("127.0.0.1", int(port)), timeout=timeout) as s:
        s.settimeout(timeout); s.sendall(f"BARIERA {tok}\n".encode("utf-8"))
        r = s.makefile("r", encoding="utf-8").readline().split()
    return r[1] if len(r) == 2 and r[0] == "OK" else None
