# FALS (doar teste): inlocuieste Playwright; NU deschide nicio conexiune de retea, nu atinge niciun Edge.
# Ca Playwright-ul real, porneste un PROCES COPIL („driverul”, fake_driver.py) care executa comenzile; tab-ul e simulat de FAKE_JURNAL:
#   IN/OUT = conectarea (tine FAKE_TINE secunde), START/EF/END = o comanda (EF = efect pe tab la fiecare 50 ms). Driverul omorat = fara efecte noi.
# FAKE_MOD=pagina: connect_over_cdp reuseste si intoarce un browser fals; altfel (implicit) ridica ConnectionError dupa FAKE_TINE.
import os, sys, subprocess, time

_DRIVER = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "fake_driver.py")


class _Driver:
    def __init__(self):
        self.p = subprocess.Popen([sys.executable, "-X", "utf8", _DRIVER], stdin=subprocess.PIPE, stdout=subprocess.PIPE,
                                  text=True, encoding="utf-8", bufsize=1, env=os.environ.copy())

    def cmd(self, nume, durata=0.0, url=""):
        try:
            self.p.stdin.write(f"{nume}\t{durata}\t{url}\n"); self.p.stdin.flush()
            r = self.p.stdout.readline()
        except (OSError, ValueError): r = ""
        if r.strip() != "OK": raise ConnectionError(f"FALS: driverul nu mai raspunde ({nume})")

    def stop(self):
        try: self.p.stdin.close()
        except OSError: pass
        try: self.p.wait(5)
        except subprocess.TimeoutExpired: self.p.kill()


class _Pagina:
    url = "https://web.whatsapp.com/"
    def __init__(self, d): self._d = d
    def comanda(self, nume, durata=0.0): self._d.cmd(nume, durata)


class _Ctx:
    def __init__(self, d): self.pages = [_Pagina(d)]


class _Browser:
    def __init__(self, d): self.contexts = [_Ctx(d)]


class _Chromium:
    def __init__(self, d): self._d = d
    def connect_over_cdp(self, url):
        if os.environ.get("FAKE_MOD") == "pagina":
            self._d.cmd("CONNECT", 0, url); return _Browser(self._d)
        self._d.cmd("HOLD", float(os.environ.get("FAKE_TINE", "0")), url)
        raise ConnectionError("FALS: fara browser in teste")


class _P:
    def __init__(self): self._d = _Driver(); self.chromium = _Chromium(self._d)
    def stop(self): self._d.stop()


class sync_playwright:
    def __enter__(self): self._p = _P(); return self._p
    def __exit__(self, *a): self._p.stop(); return False
    def start(self): self._p = _P(); return self._p
