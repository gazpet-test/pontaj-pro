# Ajutatoare comune pentru scripturile telefonului Miloi (copiaza_media.py, alarma_sms.py). Python 3.13, doar biblioteca standard.
# - Adb: apelul adb cu timeout pe FIECARE apel si LISTA ALBA de verbe (fiecare script isi da lista lui; orice alt verb = refuz INAINTE de apel).
#   adb-ul vine din --adb sau TELEFON_ADB (implicit „adb” din PATH); o cale .py e pornita cu interpretorul curent (asa ruleaza adb-ul FALS din teste).
# - citeaza_sh: citarea unui argument pentru shell-ul telefonului (sh POSIX / mksh): intre apostrofuri, apostroful ca '\''; NUL = refuz.
# - Lacat: o singura instanta (lacat de SO pe fisier: se elibereaza singur daca procesul moare).
# - scrie_atomic: temporar + fsync + os.replace.
# - Ora Romaniei: ACELASI ajutator ca scripts/wa/wa_jurnal.py (regula UE, fara tzdata), importat de acolo, nu rescris (L17 / L19).
import os, re, sys, json, datetime, subprocess

AICI = os.path.dirname(os.path.abspath(__file__))
_WA = os.path.join(os.path.dirname(AICI), "wa")
if _WA not in sys.path: sys.path.insert(0, _WA)
from wa_jurnal import offset_bucuresti, ora_locala, e_noapte, norm_numar  # noqa: E402  (ajutatorul existent, nemodificat)

UTC = datetime.timezone.utc


# ----------------------------------------------------------------------------------------------------------------------- ora
def acum_utc():
    return datetime.datetime.now(UTC)


def iso_ro(dt):
    """Moment aware -> „AAAA-LL-ZZTHH:MM:SS+02:00” in ora Romaniei (decalajul real al momentului)."""
    off = offset_bucuresti(dt)
    return (dt.astimezone(UTC) + datetime.timedelta(hours=off)).replace(tzinfo=datetime.timezone(datetime.timedelta(hours=off))).isoformat(timespec="seconds")


def din_iso(s):
    """ISO cu fus -> moment aware; fara fus / forma gresita = ValueError (nu se presupune un fus)."""
    if not isinstance(s, str): raise ValueError("ora lipsa")
    d = datetime.datetime.fromisoformat(s)
    if d.tzinfo is None: raise ValueError("ora fara fus")
    return d


def zi_ro(dt):
    """Ziua calendaristica a Romaniei pentru un moment aware."""
    return ora_locala(dt).date()


RE_DATA = re.compile(r"^(\d{4})-(\d{2})-(\d{2})$")


def data_strict(s):
    """„AAAA-LL-ZZ” -> date; orice alta forma = ValueError."""
    m = RE_DATA.match(s or "")
    if not m: raise ValueError(f"data trebuie sa fie AAAA-LL-ZZ: {s!r}")
    return datetime.date(int(m.group(1)), int(m.group(2)), int(m.group(3)))


# ----------------------------------------------------------------------------------------------------------------------- shell telefon
def citeaza_sh(s):
    """Un singur argument pentru sh-ul telefonului. Textul (nume de fisier = continut extern) nu poate iesi din apostrofuri: nu exista expansiune
    ($, `, \\, *, ;, linie noua raman litere). NUL nu poate fi trecut deloc -> ValueError."""
    if not isinstance(s, str): raise TypeError("argumentul trebuie sa fie text")
    if "\x00" in s: raise ValueError("argument cu NUL")
    return "'" + s.replace("'", "'\\''") + "'"


# ----------------------------------------------------------------------------------------------------------------------- adb
class AdbEroare(Exception):
    """Apel adb esuat inainte de un rezultat (timeout, executabil lipsa)."""


class AdbTimeout(AdbEroare):
    pass


class AdbRefuzat(Exception):
    """Apel in afara listei albe: refuzat INAINTE de pornirea procesului."""


class Rezultat:
    __slots__ = ("rc", "out", "err")

    def __init__(self, rc, out, err):
        self.rc, self.out, self.err = rc, out, err

    def text(self):
        return self.out.decode("utf-8", "replace").replace("\r\n", "\n")

    def eroare(self):
        return self.err.decode("utf-8", "replace").replace("\r\n", "\n").strip()


def rezolva_adb(cale=None):
    """Prefixul comenzii adb: --adb, apoi TELEFON_ADB, apoi „adb”. Un .py (adb-ul fals din teste) se porneste cu interpretorul curent."""
    c = cale or os.environ.get("TELEFON_ADB") or "adb"
    if c.lower().endswith(".py"): return [sys.executable, "-X", "utf8", c]
    return [c]


class Adb:
    """Apelul adb. verifica(args) e poarta listei albe: o da fiecare script (copiaza_media = doar citire, alarma_sms = doar pasii SMS).
    ruleaza() cheama verifica() INAINTE de subprocess, pe fiecare apel; un apel refuzat nu porneste niciun proces."""

    def __init__(self, cale=None, serial=None, timeout=60, verifica=None):
        if verifica is None: raise ValueError("Adb fara lista alba")
        self.prefix = rezolva_adb(cale)
        self.serial = serial
        self.timeout = timeout
        self.verifica = verifica

    def ruleaza(self, args, timeout=None):
        args = list(args)
        self.verifica(args)                                           # refuz = AdbRefuzat, nimic pornit
        cmd = self.prefix + (["-s", self.serial] if self.serial else []) + args
        try:
            p = subprocess.run(cmd, stdin=subprocess.DEVNULL, stdout=subprocess.PIPE, stderr=subprocess.PIPE, timeout=timeout or self.timeout)
        except subprocess.TimeoutExpired:
            raise AdbTimeout(f"adb {args[0]}: timeout {timeout or self.timeout}s")
        except FileNotFoundError:
            raise AdbEroare("adb negasit (--adb / TELEFON_ADB)")
        return Rezultat(p.returncode, p.stdout, p.stderr)

    def prezent(self):
        """True doar daca `adb get-state` raspunde exact „device” (neautorizat / offline / lipsa / timeout = False)."""
        try: r = self.ruleaza(["get-state"])
        except AdbEroare: return False
        return r.rc == 0 and r.text().strip() == "device"


# ----------------------------------------------------------------------------------------------------------------------- fisiere
class LacatOcupat(Exception):
    pass


class Lacat:
    """O singura instanta: lacat de SO pe primul octet al fisierului (msvcrt pe Windows, fcntl in rest). Procesul mort = lacat eliberat de SO."""

    def __init__(self, cale):
        self.cale = cale
        self.f = None

    def __enter__(self):
        os.makedirs(os.path.dirname(os.path.abspath(self.cale)), exist_ok=True)
        f = open(self.cale, "a+b")
        try:
            if os.name == "nt":
                import msvcrt
                f.seek(0)
                msvcrt.locking(f.fileno(), msvcrt.LK_NBLCK, 1)
            else:
                import fcntl
                fcntl.flock(f.fileno(), fcntl.LOCK_EX | fcntl.LOCK_NB)
        except OSError:
            f.close()
            raise LacatOcupat(self.cale)
        self.f = f
        return self

    def __exit__(self, *_):
        try:
            if os.name == "nt":
                import msvcrt
                self.f.seek(0)
                msvcrt.locking(self.f.fileno(), msvcrt.LK_UNLCK, 1)
        except OSError:
            pass
        self.f.close()
        return False


def scrie_atomic(cale, continut):
    """Fisier complet sau deloc: temporar in acelasi dosar + fsync + os.replace."""
    tmp = f"{cale}.tmp.{os.getpid()}"
    with open(tmp, "wb") as f:
        f.write(continut); f.flush(); os.fsync(f.fileno())
    os.replace(tmp, cale)


def scrie_json_atomic(cale, obiect):
    scrie_atomic(cale, (json.dumps(obiect, ensure_ascii=False, sort_keys=True, indent=1) + "\n").encode("utf-8"))


def adauga_jsonl(cale, obiect):
    """Un rand JSONL adaugat la sfarsit (append-only) + fsync."""
    with open(cale, "ab") as f:
        f.write((json.dumps(obiect, ensure_ascii=False, sort_keys=True) + "\n").encode("utf-8"))
        f.flush(); os.fsync(f.fileno())
