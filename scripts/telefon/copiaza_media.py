# Copiaza de pe telefonul Miloi (Android, prin adb) pe server fisierele primite pe WhatsApp, la calitatea originala. Python 3.13, doar biblioteca standard.
# DOAR CITIRE pe telefon: get-state, shell find / stat / sha256sum, pull. Orice alt apel adb (push, rm, mv, input, am, ...) e refuzat INAINTE de pornire
# (verifica_doar_citire). Numele de fisiere sunt CONTINUT EXTERN: trec in shell-ul telefonului doar citate (citeaza_sh), local doar prin nume_sigur().
#
#   python -X utf8 scripts/telefon/copiaza_media.py --de-la 2026-12-01 [--dest <dosar>] [--limita-mb 500] [--adb <cale>] [--serial <id>]
#          [--timeout-adb 120] [--leaga <arhiva.jsonl>] [--proba]
#
# Destinatia: <dest>\AAAA-LL-ZZ\<tip>\<nume> (ziua = data modificarii pe telefon, ora Romaniei). In <dest>: manifest.jsonl (append-only),
# .copiaza_media.lacat (o singura instanta), .parti\ (copii in curs). Fluxul unui fisier: stat (din listare) -> sha256 pe telefon -> pull in .part ->
# marime + sha256 local = telefon -> stat din nou pe telefon (neschimbat) -> redenumire atomica fara suprascriere -> rand in manifest.
# Fisierul schimbat pe parcurs NU intra in manifest: se reia la rularea urmatoare.
# Coduri de iesire: 0 ok | 2 argumente / configurare | 3 telefon absent | 4 eroare partiala | 5 limita pe rulare atinsa | 6 alta instanta ruleaza.
# Prioritate cand apar mai multe: 3 > 4 > 5.
import os, re, sys, json, shutil, hashlib, argparse, datetime

AICI = os.path.dirname(os.path.abspath(__file__))
if AICI not in sys.path: sys.path.insert(0, AICI)
import telefon_comun as tc  # noqa: E402

COD_OK, COD_ARGUMENTE, COD_TELEFON_ABSENT, COD_PARTIAL, COD_LIMITA, COD_OCUPAT = 0, 2, 3, 4, 5, 6

MEDIA = "/sdcard/Android/media/com.whatsapp/WhatsApp/Media"
SURSE = (  # lista FIXA: dosarul de pe telefon -> subdosarul local
    ("WhatsApp Documents", "documente"),
    ("WhatsApp Images", "imagini"),
    ("WhatsApp Video", "video"),
    ("WhatsApp Voice Notes", "vocale"),
)
SARITE = ("Sent", "Private")  # subdosare sarite oriunde sub o sursa; tot ce incepe cu „.” (ascuns) e sarit
DEST_IMPLICIT = r"C:\Users\Public\paw-data\telefon_miloi"
MANIFEST = "manifest.jsonl"
LACAT = ".copiaza_media.lacat"
PARTI = ".parti"
LOT_STAT = 100
CALE_MAX = 259           # MAX_PATH (260) fara NUL, in unitati UTF-16
VITEZA_MIN = 1 << 20     # pull: timeout = timeout-adb + marime / 1 MiB/s

# ----------------------------------------------------------------------------------------------------------------------- poarta: doar citire
# Formele EXACTE de comanda shell pe care le produce scriptul (nimic in plus: fara -delete / -exec / redirectari / ;). Q = un argument citat de citeaza_sh.
Q = r"'(?:[^']|'\\'')*'"
RE_CMD_FIND = re.compile("find " + re.escape(tc.citeaza_sh(MEDIA)) + " -type f -print0")
RE_CMD_STAT = re.compile(r"stat -c '%s %Y' --((?: " + Q + ")+)")
RE_CMD_SHA = re.compile(r"sha256sum -- (" + Q + ")")
RE_ARG = re.compile(" (" + Q + ")")


def _decitat(t):
    return t[1:-1].replace("'\\''", "'")


def _sub_media(t):
    return _decitat(t).startswith(MEDIA + "/")


def verifica_doar_citire(args):
    """Poarta pe FIECARE apel adb al acestui script (Adb.ruleaza o cheama inainte de subprocess). Permise, exact:
    get-state | pull <sursa sub MEDIA> <local> | shell "find '<MEDIA>' -type f -print0" | shell "stat -c '%s %Y' -- '<f>'..." | shell "sha256sum -- '<f>'"
    cu fisierele sub MEDIA. Orice altceva (push, rm, mv, input, am, find -delete, ...) = AdbRefuzat, procesul nu porneste."""
    if not args or not all(isinstance(x, str) for x in args): raise tc.AdbRefuzat("apel adb gol / nevalid")
    v = args[0]
    if v == "get-state" and len(args) == 1: return
    if v == "pull" and len(args) == 3 and args[1].startswith(MEDIA + "/"): return
    if v == "shell" and len(args) == 2:
        c = args[1]
        if RE_CMD_FIND.fullmatch(c): return
        m = RE_CMD_STAT.fullmatch(c)
        if m and all(_sub_media(t) for t in RE_ARG.findall(m.group(1))): return
        m = RE_CMD_SHA.fullmatch(c)
        if m and _sub_media(m.group(1)): return
    raise tc.AdbRefuzat(f"apel adb nepermis (doar citire): {args[:1]!r}")


# ----------------------------------------------------------------------------------------------------------------------- nume locale
INTERZISE = set('<>:"/\\|?*')
REZERVATE = {"CON", "PRN", "AUX", "NUL", "CONIN$", "CONOUT$"} | {f"{p}{c}" for p in ("COM", "LPT") for c in "123456789\u00b9\u00b2\u00b3"}


def lung_utf16(s):
    return len(s.encode("utf-16-le")) // 2


def nume_sigur(nume):
    """Nume de fisier valid pe Windows, fara cale: caracterele interzise / de control -> „_”, fara punct / spatiu la final, „.”, „..” si gol -> „_”,
    nume rezervat (CON, NUL, COM1, ... si cu extensie: „CON.txt”) -> prefix „_”."""
    s = "".join("_" if (c in INTERZISE or ord(c) < 32 or ord(c) == 127) else c for c in nume)
    s = s.rstrip(" .")
    if s in ("", ".", ".."): s = "_"
    if s.split(".")[0].rstrip(" ").upper() in REZERVATE: s = "_" + s
    return s


def _imparte(nume):
    stem, ext = os.path.splitext(nume)
    if not stem or lung_utf16(ext) > 16: return nume, ""
    return stem, ext


def _taie_utf16(s, maxim):
    while lung_utf16(s) > maxim: s = s[:-1]
    return s


def potriveste_lungimea(dosar, nume, rezerva=0):
    """Taie radacina numelui (pastrand extensia) ca dosar\\nume + `rezerva` caractere sa incapa in CALE_MAX. Nu incape nici cu 8 caractere = ValueError."""
    stem, ext = _imparte(nume)
    loc = CALE_MAX - lung_utf16(os.path.join(dosar, "")) - lung_utf16(ext) - rezerva
    if loc < 8: raise ValueError("dosarul destinatie e prea lung pentru un nume de fisier")
    if lung_utf16(stem) > loc:
        stem = _taie_utf16(stem, loc).rstrip(" .") or "_"
    return nume_sigur(stem + ext)


def in_dosar(dosar, cale):
    """Aparare suplimentara: calea finala sta EXACT in dosar (nimic de tip .. sau separator scapat)."""
    return os.path.dirname(os.path.abspath(cale)) == os.path.abspath(dosar)


# ----------------------------------------------------------------------------------------------------------------------- surse
def clasifica(cale):
    """Calea de pe telefon -> (tip, sursa) sau None. Doar sub cele 4 surse; sar Sent / Private (oriunde dedesubt) si tot ce e ascuns (componenta cu „.”)."""
    if not cale.startswith(MEDIA + "/"): return None
    rest = cale[len(MEDIA) + 1:].split("/")
    if len(rest) < 2: return None
    for sursa, tip in SURSE:
        if rest[0] == sursa:
            sub = rest[1:]
            if any(p == "" or p.startswith(".") for p in sub): return None
            if any(p in SARITE for p in sub[:-1]): return None
            return tip, sursa
    return None


class Eroare(Exception):
    pass


class TelefonAbsent(Exception):
    pass


class Telefon:
    """Citirile de pe telefon, toate prin Adb cu poarta doar-citire."""

    def __init__(self, adb):
        self.adb = adb

    def _shell(self, cmd, timeout=None):
        return self.adb.ruleaza(["shell", cmd], timeout=timeout)

    def listeaza(self):
        """Toate fisierele obisnuite de sub MEDIA (find -print0: nume cu linie noua raman intregi; fara urmarirea legaturilor).
        Rezultat: (cai valide, nume nevalide UTF-8). Iesire care nu arata ca o listare (rand in afara MEDIA) = Eroare (nu se continua tacit)."""
        r = self._shell(f"find {tc.citeaza_sh(MEDIA)} -type f -print0")
        if r.rc != 0: raise Eroare(f"listarea a esuat (rc={r.rc}): {r.eroare()[:200]}")
        cai, nevalide = [], 0
        bucati = r.out.split(b"\x00")
        if bucati and bucati[-1] == b"": bucati.pop()
        else:
            if bucati and bucati != [b""]: raise Eroare("listare trunchiata (fara terminatorul final)")
        for b in bucati:
            try: s = b.decode("utf-8")
            except UnicodeDecodeError: nevalide += 1; continue
            if not s.startswith(MEDIA + "/"): raise Eroare("listare neasteptata (rand in afara dosarului Media)")
            cai.append(s)
        return cai, nevalide

    def stat_lot(self, cai):
        """[(marime, mtime) sau None (disparut)] in ordinea cailor. Lotul intreg intr-un apel; orice nepotrivire -> pe rand."""
        if not cai: return []
        r = self._shell("stat -c '%s %Y' -- " + " ".join(tc.citeaza_sh(c) for c in cai))
        if r.rc == 0:
            linii = r.text().rstrip("\n").split("\n")
            if len(linii) == len(cai):
                rez = [_stat_linie(l) for l in linii]
                if all(x is not None for x in rez): return rez
        return [self.stat_unu(c) for c in cai]

    def stat_unu(self, cale):
        r = self._shell("stat -c '%s %Y' -- " + tc.citeaza_sh(cale))
        if r.rc != 0:
            if "No such file" in r.eroare(): return None
            raise Eroare(f"stat a esuat (rc={r.rc})")
        x = _stat_linie(r.text().rstrip("\n"))
        if x is None: raise Eroare("stat: raspuns neasteptat")
        return x

    def sha256(self, cale, marime):
        r = self._shell("sha256sum -- " + tc.citeaza_sh(cale), timeout=self.adb.timeout + marime // VITEZA_MIN)
        if r.rc != 0: raise Eroare(f"sha256sum a esuat (rc={r.rc})")
        m = RE_SHA.match(r.text())
        if not m: raise Eroare("sha256sum: raspuns neasteptat")
        return m.group(1)

    def pull(self, cale, local, marime):
        r = self.adb.ruleaza(["pull", cale, local], timeout=self.adb.timeout + marime // VITEZA_MIN)
        if r.rc != 0: raise Eroare(f"pull a esuat (rc={r.rc})")


RE_STAT = re.compile(r"^(\d+) (\d+)$")
RE_SHA = re.compile(r"^\\?([0-9a-f]{64}) [ *]")


def _stat_linie(l):
    m = RE_STAT.match(l)
    return (int(m.group(1)), int(m.group(2))) if m else None


# ----------------------------------------------------------------------------------------------------------------------- manifest
def citeste_manifest(cale):
    """(chei copiate {(sursa, marime, mtime)}, ultima data de pornire sau None, avertismente). Lipsa = gol. Un rand invalid NU opreste rularea:
    efectul e doar o recopiere (dedup pe sha la destinatie), dar e numarat si spus (nimic tacit)."""
    chei, de_la, avert = set(), None, []
    if not os.path.exists(cale): return chei, de_la, avert
    with open(cale, "rb") as f: date = f.read()
    linii = date.split(b"\n")
    if linii and linii[-1] == b"": linii.pop()
    elif linii: avert.append("ultimul rand din manifest e incomplet (scriere intrerupta): ignorat")
    for i, l in enumerate(linii, 1):
        try:
            o = json.loads(l.decode("utf-8"))
            if o.get("rand") == "fisier":
                k = (o["sursa"], o["marime"], o["mtime"])
                if not (isinstance(k[0], str) and type(k[1]) is int and type(k[2]) is int): raise ValueError
                chei.add(k)
            elif o.get("rand") == "pornire":
                de_la = tc.data_strict(o["de_la"])
            else: raise ValueError
        except (ValueError, KeyError, TypeError, AttributeError, UnicodeDecodeError):
            if i == len(linii) and not date.endswith(b"\n"): continue
            avert.append(f"rand {i} din manifest nevalid: ignorat")
    return chei, de_la, avert


def repara_coada_manifest(cale):
    """Un rand incomplet la final (scriere intrerupta) ar lipi randul urmator de el: inainte de prima adaugare se pune un LF."""
    if os.path.exists(cale) and os.path.getsize(cale) > 0:
        with open(cale, "rb") as f:
            f.seek(-1, os.SEEK_END)
            if f.read(1) != b"\n":
                with open(cale, "ab") as g: g.write(b"\n"); g.flush(); os.fsync(g.fileno())


# ----------------------------------------------------------------------------------------------------------------------- legare
def citeste_arhiva(cale):
    """Arhiva grupurilor (JSONL): randuri {"sha256": <64 hex>, "conversatie": <text nevid>, ...}. Rezultat: sha -> set(conversatii), randuri nevalide.
    Fisier lipsa / ilizibil = ValueError (refuz, nu se continua fara legare)."""
    harta, nevalide = {}, 0
    with open(cale, "rb") as f:
        for l in f.read().split(b"\n"):
            if not l.strip(): continue
            try:
                o = json.loads(l.decode("utf-8"))
                sha, conv = o["sha256"], o["conversatie"]
                if not (isinstance(sha, str) and re.fullmatch(r"[0-9a-f]{64}", sha) and isinstance(conv, str) and conv.strip()): raise ValueError
            except (ValueError, KeyError, TypeError, UnicodeDecodeError):
                nevalide += 1; continue
            harta.setdefault(sha, set()).add(conv)
    return harta, nevalide


def leaga(harta, sha):
    """DOAR sha256 identic si o singura conversatie. Altfel „conversatie necunoscuta” (fara ghicit dupa ora / nume)."""
    if harta is None: return None, "necunoscuta"
    c = harta.get(sha)
    if not c: return None, "necunoscuta"
    if len(c) > 1: return None, "necunoscuta_ambigua"
    return next(iter(c)), "sha256"


# ----------------------------------------------------------------------------------------------------------------------- copiere
def sha_local(cale):
    h = hashlib.sha256()
    with open(cale, "rb") as f:
        for b in iter(lambda: f.read(1 << 20), b""): h.update(b)
    return h.hexdigest()


def _muta_fara_suprascriere(src, dst):
    if os.name == "nt": os.rename(src, dst)        # MoveFileEx fara REPLACE_EXISTING: FileExistsError daca dst exista
    else: os.link(src, dst); os.unlink(src)


def _sterge(cale):
    try:
        if os.path.isdir(cale) and not os.path.islink(cale): shutil.rmtree(cale)
        else: os.unlink(cale)
    except FileNotFoundError: pass


def plaseaza(part, dosar, nume, sha):
    """Muta .part in dosar sub un nume sigur, fara sa suprascrie nimic. Rezultat: (cale finala, „nou” | „exista_identic”).
    Coliziune cu alt continut = sufix cu primele 8 din sha; acelasi continut deja acolo (rulare intrerupta inainte de manifest) = refolosit."""
    os.makedirs(dosar, exist_ok=True)
    baza = potriveste_lungimea(dosar, nume_sigur(nume), rezerva=9)
    stem, ext = _imparte(baza)
    for cand in (baza, nume_sigur(f"{stem}_{sha[:8]}{ext}")):
        final = os.path.join(dosar, cand)
        if not in_dosar(dosar, final): raise Eroare("nume local in afara dosarului")
        if lung_utf16(os.path.abspath(final)) > CALE_MAX: raise Eroare("cale locala prea lunga")
        if os.path.exists(final):
            if os.path.isfile(final) and sha_local(final) == sha:
                _sterge(part); return final, "exista_identic"
            continue
        try:
            _muta_fara_suprascriere(part, final); return final, "nou"
        except FileExistsError:
            if os.path.isfile(final) and sha_local(final) == sha:
                _sterge(part); return final, "exista_identic"
            continue
    raise Eroare("coliziune de nume nerezolvata")


def copiaza_unul(tel, f, dest, parti, harta):
    """Un fisier. Rezultat: randul de manifest (copiat) sau None (schimbat pe parcurs: se reia data viitoare). Eroare = esec al fisierului."""
    sha_tel = tel.sha256(f["sursa"], f["marime"])
    part = os.path.join(parti, hashlib.sha256(f["sursa"].encode("utf-8")).hexdigest()[:24] + ".part")
    _sterge(part)
    try:
        tel.pull(f["sursa"], part, f["marime"])
        if not os.path.isfile(part): raise Eroare("pull nu a produs un fisier")
        if os.path.getsize(part) != f["marime"] or sha_local(part) != sha_tel:
            _sterge(part); return None                                 # schimbat in timpul copierii (sau intre listare si sha)
        dupa = tel.stat_unu(f["sursa"])
        if dupa != (f["marime"], f["mtime"]):
            _sterge(part); return None
        try: os.utime(part, (f["mtime"], f["mtime"]))
        except OSError: pass
        dosar = os.path.join(dest, f["zi"], f["tip"])
        final, cum = plaseaza(part, dosar, f["nume"], sha_tel)
    finally:
        if os.path.exists(part): _sterge(part)
    conv, legare = leaga(harta, sha_tel)
    return {"rand": "fisier", "sursa": f["sursa"], "tip": f["tip"], "marime": f["marime"], "mtime": f["mtime"], "sha256": sha_tel,
            "cale_locala": final, "copiat_la": tc.iso_ro(tc.acum_utc()), "conversatie": conv, "legare": legare, "plasare": cum}


def _afis(o):
    print(json.dumps(o, ensure_ascii=True), flush=True)   # numele (continut extern) ies escapate: fara caractere de control in jurnal


def ruleaza(argv=None):
    ap = argparse.ArgumentParser(description="Copiaza media WhatsApp de pe telefon (doar citire pe telefon).")
    ap.add_argument("--dest", default=DEST_IMPLICIT)
    ap.add_argument("--de-la", dest="de_la")
    ap.add_argument("--limita-mb", type=int, default=500)
    ap.add_argument("--adb")
    ap.add_argument("--serial")
    ap.add_argument("--timeout-adb", type=int, default=120)
    ap.add_argument("--leaga")
    ap.add_argument("--proba", action="store_true")
    try: a = ap.parse_args(argv)
    except SystemExit as e: return COD_ARGUMENTE if e.code else COD_OK
    if a.limita_mb <= 0 or a.timeout_adb <= 0:
        _afis({"eroare": "limita si timeout trebuie sa fie pozitive"}); return COD_ARGUMENTE
    try: de_la_arg = tc.data_strict(a.de_la) if a.de_la is not None else None
    except ValueError as e: _afis({"eroare": str(e)}); return COD_ARGUMENTE
    harta = None
    if a.leaga:
        try: harta, nev = citeste_arhiva(a.leaga)
        except (OSError, ValueError) as e: _afis({"eroare": f"arhiva --leaga nu poate fi citita: {type(e).__name__}"}); return COD_ARGUMENTE
        if nev: _afis({"avertisment": f"arhiva --leaga: {nev} randuri nevalide ignorate"})
    dest = os.path.abspath(a.dest)
    manifest = os.path.join(dest, MANIFEST)
    adb = tc.Adb(a.adb, a.serial, a.timeout_adb, verifica=verifica_doar_citire)
    if a.proba:
        return _ruleaza_sub_lacat(a, adb, dest, manifest, de_la_arg, harta)
    try:
        with tc.Lacat(os.path.join(dest, LACAT)):
            return _ruleaza_sub_lacat(a, adb, dest, manifest, de_la_arg, harta)
    except tc.LacatOcupat:
        _afis({"eroare": "alta instanta ruleaza deja"}); return COD_OCUPAT


def _ruleaza_sub_lacat(a, adb, dest, manifest, de_la_arg, harta):
    chei, de_la_man, avert = citeste_manifest(manifest)
    for x in avert: _afis({"avertisment": x})
    de_la = de_la_arg or de_la_man
    if de_la is None:
        _afis({"eroare": "prima rulare cere --de-la AAAA-LL-ZZ"}); return COD_ARGUMENTE
    if not adb.prezent():
        _afis({"eroare": "telefon absent / neautorizat"}); return COD_TELEFON_ABSENT
    tel = Telefon(adb)
    erori = 0
    try:
        cai, nevalide = tel.listeaza()
    except (Eroare, tc.AdbEroare) as e:
        _afis({"eroare": f"listare: {e}"})
        return COD_PARTIAL if adb.prezent() else COD_TELEFON_ABSENT
    if nevalide:
        erori += nevalide; _afis({"eroare": f"{nevalide} nume de fisier care nu sunt UTF-8 valid: necopiate"})
    alese = [(c, clasifica(c)) for c in sorted(cai)]
    alese = [(c, k) for c, k in alese if k]
    fisiere = []
    for i in range(0, len(alese), LOT_STAT):
        lot = alese[i:i + LOT_STAT]
        try: st = tel.stat_lot([c for c, _ in lot])
        except (Eroare, tc.AdbEroare) as e:
            erori += len(lot); _afis({"eroare": f"stat: {e}"}); continue
        for (c, (tip, _s)), x in zip(lot, st):
            if x is None: continue                                    # disparut intre listare si stat
            marime, mtime = x
            zi = tc.zi_ro(datetime.datetime.fromtimestamp(mtime, tc.UTC))
            if zi < de_la: continue
            if (c, marime, mtime) in chei: continue
            fisiere.append({"sursa": c, "tip": tip, "marime": marime, "mtime": mtime, "zi": zi.isoformat(), "nume": c.rsplit("/", 1)[1]})
    fisiere.sort(key=lambda f: (f["mtime"], f["sursa"]))
    limita = a.limita_mb * (1 << 20)
    copiat, limita_atinsa, copiate, reluate = 0, False, 0, 0
    if not a.proba:
        os.makedirs(dest, exist_ok=True)
        parti = os.path.join(dest, PARTI)
        if os.path.isdir(parti): shutil.rmtree(parti)                 # resturi ale unei rulari intrerupte (sub lacat: sunt ale noastre)
        os.makedirs(parti)
        repara_coada_manifest(manifest)
        if de_la_arg is not None and de_la_arg != de_la_man:
            tc.adauga_jsonl(manifest, {"rand": "pornire", "de_la": de_la_arg.isoformat(), "ora": tc.iso_ro(tc.acum_utc())})
    for f in fisiere:
        if f["marime"] > limita:
            limita_atinsa = True; _afis({"limita": "fisier mai mare decat limita pe rulare (mareste --limita-mb)", "sursa": f["sursa"], "marime": f["marime"]})
            continue
        if copiat + f["marime"] > limita:
            limita_atinsa = True; break
        if a.proba:
            copiat += f["marime"]
            _afis({"ar_copia": f["sursa"], "tip": f["tip"], "marime": f["marime"], "zi": f["zi"], "nume_propus": nume_sigur(f["nume"])})
            continue
        try:
            rand = copiaza_unul(tel, f, dest, parti, harta)
        except (Eroare, tc.AdbEroare, OSError, ValueError) as e:
            erori += 1; _afis({"eroare": f"{type(e).__name__}: {e}", "sursa": f["sursa"]})
            if not adb.prezent():
                _afis({"eroare": "telefonul a disparut in timpul rularii"}); return COD_TELEFON_ABSENT
            continue
        copiat += f["marime"]
        if rand is None:
            reluate += 1; _afis({"reluat_data_viitoare": f["sursa"], "motiv": "fisierul s-a schimbat in timpul copierii"}); continue
        tc.adauga_jsonl(manifest, rand)
        copiate += 1
        _afis({"copiat": f["sursa"], "cale_locala": rand["cale_locala"], "legare": rand["legare"]})
    if not a.proba and os.path.isdir(os.path.join(dest, PARTI)):
        shutil.rmtree(os.path.join(dest, PARTI), ignore_errors=True)
    _afis({"rezumat": {"de_copiat": len(fisiere), "copiate": copiate, "reluate": reluate, "erori": erori, "octeti": copiat,
                       "limita_atinsa": limita_atinsa, "proba": a.proba}})
    if erori: return COD_PARTIAL
    if limita_atinsa: return COD_LIMITA
    return COD_OK


if __name__ == "__main__":
    sys.exit(ruleaza())
