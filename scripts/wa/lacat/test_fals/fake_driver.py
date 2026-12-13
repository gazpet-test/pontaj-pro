# „Driverul” fals (proces copil, ca node.exe-ul Playwright): executa comenzile pe tab-ul SIMULAT = randuri in FAKE_JURNAL.
#   HOLD <durata> <url>  -> IN ... OUT (conectarea care tine tab-ul; vechiul fals)   |   CONNECT -> IN
#   <nume> <durata>      -> START, EF la fiecare 50 ms, END (o comanda in curs; omorat = nu mai pleaca niciun EF)
# Cu FAKE_BROWSER_PORT, efectele EF NU se scriu direct: se trimit „browserului” fals (fake_browser.py, proces separat), care le aplica cu
# intarziere (comenzi deja ajunse in browser). Randul: <tip> <eticheta> <pid unealta> <ora> <url|nume>. Fara retea in afara de 127.0.0.1.
import os, sys, time, socket

J = os.environ.get("FAKE_JURNAL"); ET = os.environ.get("FAKE_ETICHETA", "?"); PP = os.getppid()
PORT = os.environ.get("FAKE_BROWSER_PORT")
sock = socket.create_connection(("127.0.0.1", int(PORT))) if PORT else None


def scrie(tip, x):
    if tip == "EF" and sock is not None:
        sock.sendall(f"{ET} {PP} {x}\n".encode("utf-8")); return
    if J:
        with open(J, "a", encoding="utf-8") as f: f.write(f"{tip} {ET} {PP} {time.time():.4f} {x}\n")


for linie in sys.stdin:
    nume, durata, url = (linie.rstrip("\n").split("\t") + ["", "", ""])[:3]
    d = float(durata or 0)
    if nume == "HOLD":
        scrie("IN", url); t = time.time() + d
        while time.time() < t: scrie("EF", "HOLD"); time.sleep(0.05)
        scrie("OUT", url)
    elif nume == "CONNECT":
        scrie("IN", url)
    else:
        scrie("START", nume); t = time.time() + d
        while time.time() < t: scrie("EF", nume); time.sleep(0.05)
        scrie("END", nume)
    sys.stdout.write("OK\n"); sys.stdout.flush()
