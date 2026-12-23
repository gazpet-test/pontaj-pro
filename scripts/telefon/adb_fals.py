# adb FALS pentru teste (NU atinge niciun telefon): se da scripturilor prin --adb <calea acestui fisier> sau TELEFON_ADB.
# Telefonul simulat e un JSON (ADB_FALS_TELEFON), fiecare apel e scris in ADB_FALS_JURNAL (un rand JSON cu argv), ca testele sa verifice ce s-a cerut.
# Comenzile shell sunt desfacute cu shlex (POSIX), ca sh-ul telefonului: un nume citat gresit ajunge altfel aici si testul pica.
# Forma telefonului:
#   {"stare": "device", "fisiere": [{"cale": "...", "cale_hex": "<octeti hex, pentru nume ne-UTF-8>", "continut": "text" | {"repeta": "ab", "ori": 10},
#    "mtime": 1766500000, "mtime_ns": 0, "ctime": <implicit mtime>, "ctime_ns": 0, "inode": <implicit din cale, nenul>}], "stat_fara_ns": false,
#    "stat_fara_ns_ctime": false,
#    "efecte": {"pull_schimba": [cale], "pull_corupt": [cale], "pull_dormi": sec, "sha_esueaza": [cale], "find_rc": 0,
#    "stat_lot_rc": 0, "dispare_la_stat": [cale], "dispare_dupa_pull": [cale]}, "putere": "Awake", "ecrane": ["<xml>", ...], "ecran_index": 0, "am_rc": 0}
import os, sys, json, time, shlex, hashlib, datetime

SPEC = os.environ.get("ADB_FALS_TELEFON")
JURNAL = os.environ.get("ADB_FALS_JURNAL")


def incarca():
    with open(SPEC, "r", encoding="utf-8") as f: return json.load(f)


def salveaza(s):
    with open(SPEC, "w", encoding="utf-8") as f: json.dump(s, f, ensure_ascii=False)


def cale_octeti(f):
    return bytes.fromhex(f["cale_hex"]) if "cale_hex" in f else f["cale"].encode("utf-8")


def continut(f):
    c = f.get("continut", "")
    if isinstance(c, dict): return (c["repeta"] * c["ori"]).encode("utf-8")
    return c.encode("utf-8")


def gaseste(s, cale):
    for f in s["fisiere"]:
        if "cale_hex" not in f and f["cale"] == cale: return f
    return None


def _lizibil(t, ns):
    y = datetime.datetime.fromtimestamp(t, datetime.timezone.utc).strftime("%Y-%m-%d %H:%M:%S")
    return (y if ns is None else y + f".{ns:09d}") + " +0000"


def linie_stat(s, f):
    """Ca toybox `stat -c '%s %Y %Z %i %y|%z'`: marime, mtime, ctime, inode, mtime lizibil | ctime lizibil, cu nanosecunde
    (fara ele pe mtime daca stat_fara_ns, pe ctime daca stat_fara_ns_ctime)."""
    m = f["mtime"]
    c = f.get("ctime", m)
    inode = f["inode"] if "inode" in f else (int(hashlib.sha256(cale_octeti(f)).hexdigest()[:8], 16) | 1)
    y = _lizibil(m, None if s.get("stat_fara_ns") else f.get("mtime_ns", 0))
    z = _lizibil(c, None if s.get("stat_fara_ns_ctime") else f.get("ctime_ns", 0))
    return f"{len(continut(f))} {m} {c} {inode} {y}|{z}"


def iesi(rc, out=b"", err=b""):
    sys.stdout.buffer.write(out); sys.stdout.buffer.flush()
    sys.stderr.buffer.write(err); sys.stderr.buffer.flush()
    sys.exit(rc)


def shell(s, cmd, ef):
    t = shlex.split(cmd, posix=True)
    if not t: iesi(0)
    v = t[0]
    if v == "find" and t[2:] == ["-type", "f", "-print0"]:
        rad = t[1].encode("utf-8") + b"/"
        cai = [cale_octeti(f) for f in s["fisiere"] if cale_octeti(f).startswith(rad)]
        if ef.get("find_rc"): iesi(ef["find_rc"], b"", b"find: eroare simulata\n")
        if not cai: iesi(1, b"", b"find: " + t[1].encode() + b": No such file or directory\n")
        iesi(0, b"".join(c + b"\x00" for c in cai))
    if v == "stat" and t[1:4] == ["-c", "%s %Y %Z %i %y|%z", "--"]:
        cai = t[4:]
        if len(cai) > 1 and ef.get("stat_lot_rc"): iesi(ef["stat_lot_rc"], b"", b"stat: eroare simulata\n")
        out, err, rc = b"", b"", 0
        for c in cai:
            f = gaseste(s, c)
            if f is None or c in ef.get("dispare_la_stat", []): err += f"stat: '{c}': No such file or directory\n".encode(); rc = 1; continue
            out += (linie_stat(s, f) + "\n").encode()
        iesi(rc, out, err)
    if v == "sha256sum" and t[1] == "--" and len(t) == 3:
        f = gaseste(s, t[2])
        if f is None or t[2] in ef.get("sha_esueaza", []): iesi(1, b"", b"sha256sum: No such file or directory\n")
        nume = t[2]
        pre = "\\" if ("\n" in nume or "\\" in nume) else ""
        nume = nume.replace("\\", "\\\\").replace("\n", "\\n")
        iesi(0, f"{pre}{hashlib.sha256(continut(f)).hexdigest()}  {nume}\n".encode())
    if v == "dumpsys" and t[1:] == ["power"]:
        iesi(0, f"POWER MANAGER\n  mWakefulness={s.get('putere', 'Awake')}\n  mWakefulnessChanging=false\n".encode())
    if v == "am" and t[1] == "start":
        iesi(s.get("am_rc", 0), b"Starting: Intent { act=android.intent.action.SENDTO }\n")
    if v == "input" and t[1] == "tap" and len(t) == 4:
        s.setdefault("apasari", []).append([int(t[2]), int(t[3])]); salveaza(s); iesi(0)
    iesi(127, b"", f"/system/bin/sh: {v}: not found\n".encode())


def main():
    a = sys.argv[1:]
    if JURNAL:
        with open(JURNAL, "a", encoding="utf-8") as j: j.write(json.dumps({"argv": a}, ensure_ascii=False) + "\n")
    if a[:1] == ["-s"]: a = a[2:]
    s = incarca()
    ef = s.get("efecte", {})
    if not a: iesi(1, b"", b"adb: comanda lipsa\n")
    if a == ["get-state"]:
        st = s.get("stare", "device")
        if st == "device": iesi(0, b"device\n")
        iesi(1, b"", f"error: device {st}\n".encode())
    if s.get("stare", "device") != "device": iesi(1, b"", b"error: no devices/emulators found\n")
    if a[0] == "shell" and len(a) == 2: shell(s, a[1], ef)
    if a[:2] == ["exec-out", "uiautomator dump /dev/tty"] or a == ["exec-out", "uiautomator", "dump", "/dev/tty"]:
        ecrane = s.get("ecrane", [])
        i = s.get("ecran_index", 0)
        if i >= len(ecrane): iesi(1, b"", b"ERROR: null root node returned by UiTestAutomationBridge.\n")
        s["ecran_index"] = i + 1; salveaza(s)
        iesi(0, ecrane[i].encode("utf-8") + b"UI hierchary dumped to: /dev/tty\n")
    if a[0] == "pull" and len(a) == 3:
        f = gaseste(s, a[1])
        if f is None: iesi(1, b"", f"adb: error: failed to stat remote object '{a[1]}': No such file or directory\n".encode())
        if ef.get("pull_dormi"): time.sleep(ef["pull_dormi"])
        date = continut(f)
        if a[1] in ef.get("pull_corupt", []): date = date[:-1] + b"X" if date else b"X"
        with open(a[2], "wb") as o: o.write(date)
        if a[1] in ef.get("pull_schimba", []):
            f["continut"] = (continut(f) + b"+").decode("utf-8"); f["mtime"] += 7; f["ctime"] = f["mtime"]; salveaza(s)
        if a[1] in ef.get("dispare_dupa_pull", []):
            s["fisiere"].remove(f); salveaza(s)
        iesi(0, f"{a[1]}: 1 file pulled.\n".encode())
    iesi(1, b"", f"adb: comanda necunoscuta in adb-ul fals: {a[0]}\n".encode())


if __name__ == "__main__":
    main()
