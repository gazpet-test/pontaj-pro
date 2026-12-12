# „Browserul” fals (doar teste): proces INDEPENDENT de unealta, ca Edge-ul real. Driverul ii trimite comenzile pe un socket local;
# browserul le APLICA pe tab (rand EF in FAKE_JURNAL) abia dupa FAKE_LATENTA secunde — o comanda deja ajunsa in browser se termina si dupa ce
# driverul / unealta au murit. BARIERA <tok> (bariera lacatului, r4): raspunsul „OK <tok>” pleaca abia dupa ce TOATE comenzile primite pana atunci
# s-au aplicat si toate celelalte conexiuni s-au inchis (ordinea in care browserul real aplica mesajele unui tab); rand BAR in jurnal.
# Asculta doar pe 127.0.0.1.
#   python -X utf8 fake_browser.py <fisier_port> <jurnal> <latenta>
import socket, sys, threading, time

fp, J, LAT = sys.argv[1], sys.argv[2], float(sys.argv[3])
s = socket.socket(); s.bind(("127.0.0.1", 0)); s.listen(64)
open(fp, "w").write(str(s.getsockname()[1]))
blocare = threading.Lock()
cond = threading.Condition(); st = {"pend": 0, "deschise": 0}


def scrie(t):
    with blocare, open(J, "a", encoding="utf-8") as f: f.write(t)


def aplica(linie, primit):
    try:
        time.sleep(max(0.0, primit + LAT - time.time()))
        et, pid, nume = (linie.split(" ") + ["?", "0", "?"])[:3]
        scrie(f"EF {et} {pid} {time.time():.4f} {nume}\n")
    finally:
        with cond: st["pend"] -= 1; cond.notify_all()


def client(c):
    with cond: st["deschise"] += 1
    numarat = True
    try:
        with c, c.makefile("r", encoding="utf-8") as r:
            for linie in r:
                linie = linie.strip()
                if linie.startswith("BARIERA "):
                    with cond:
                        st["deschise"] -= 1; numarat = False; cond.notify_all()
                        gata = cond.wait_for(lambda: st["pend"] == 0 and st["deschise"] == 0, timeout=60)
                    if gata:
                        scrie(f"BAR bariera 0 {time.time():.4f} {linie.split()[1]}\n")
                        c.sendall(f"OK {linie.split()[1]}\n".encode("utf-8"))
                    return
                with cond: st["pend"] += 1
                threading.Thread(target=aplica, args=(linie, time.time()), daemon=True).start()
    except OSError: pass                                              # driverul omorat: conexiunea se rupe (comenzile deja primite se aplica)
    finally:
        if numarat:
            with cond: st["deschise"] -= 1; cond.notify_all()


while True:
    c, _ = s.accept()
    threading.Thread(target=client, args=(c,), daemon=True).start()
