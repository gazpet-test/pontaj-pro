# „Browserul” fals (doar teste): proces INDEPENDENT de unealta, ca Edge-ul real. Driverul ii trimite comenzile pe un socket local;
# browserul le APLICA pe tab (rand EF in FAKE_JURNAL) abia dupa FAKE_LATENTA secunde — o comanda deja ajunsa in browser se termina si dupa ce
# driverul / unealta au murit. Asculta doar pe 127.0.0.1.
#   python -X utf8 fake_browser.py <fisier_port> <jurnal> <latenta>
import socket, sys, threading, time

fp, J, LAT = sys.argv[1], sys.argv[2], float(sys.argv[3])
s = socket.socket(); s.bind(("127.0.0.1", 0)); s.listen(64)
open(fp, "w").write(str(s.getsockname()[1]))
blocare = threading.Lock()


def aplica(linie, primit):
    time.sleep(max(0.0, primit + LAT - time.time()))
    et, pid, nume = (linie.split(" ") + ["?", "0", "?"])[:3]
    with blocare, open(J, "a", encoding="utf-8") as f: f.write(f"EF {et} {pid} {time.time():.4f} {nume}\n")


def client(c):
    try:
        with c, c.makefile("r", encoding="utf-8") as r:
            for linie in r:
                threading.Thread(target=aplica, args=(linie.strip(), time.time()), daemon=True).start()
    except OSError: pass                                              # driverul omorat: conexiunea se rupe (comenzile deja primite se aplica)


while True:
    c, _ = s.accept()
    threading.Thread(target=client, args=(c,), daemon=True).start()
