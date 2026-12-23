# Copiaza de pe telefonul Miloi (Android, prin adb) pe server fisierele primite pe WhatsApp, la calitatea originala. Python 3.13, doar biblioteca standard.
# DOAR CITIRE pe telefon: get-state, shell find / stat / sha256sum, pull. Orice alt apel adb (push, rm, mv, input, am, ...) e refuzat INAINTE de pornire
# (verifica_doar_citire). Numele de fisiere sunt CONTINUT EXTERN: trec in shell-ul telefonului doar citate (citeaza_sh), local doar prin nume_sigur().
#
#   python -X utf8 scripts/telefon/copiaza_media.py --de-la 2026-12-01 [--dest <dosar>] [--limita-mb 500] [--adb <cale>] [--serial <id>]
#          [--timeout-adb 120] [--leaga <arhiva.jsonl>] [--reverifica-zile 7] [--proba]
#
# Destinatia: <dest>\AAAA-LL-ZZ\<tip>\<nume> (ziua = data modificarii pe telefon, ora Romaniei). In <dest>: manifest.jsonl (append-only),
# .copiaza_media.lacat (o singura instanta), .parti\ (copii in curs). Fluxul unui fisier: stat (din listare) -> sha256 pe telefon -> pull in .part ->
# marime + sha256 local = telefon -> stat din nou pe telefon (neschimbat) -> redenumire atomica fara suprascriere -> rand in manifest.
# Fisierul schimbat pe parcurs NU intra in manifest: se reia la rularea urmatoare.
# Identitatea unui fisier deja copiat (L03 / L16): (sursa, marime, mtime + nanosecunde, ctime + nanosecunde, inode). Un fisier inlocuit pe telefon primeste
# alt ctime (scrierea il muta la „acum”, nu se poate pune inapoi ca mtime-ul); cu nanosecunde, si o inlocuire in aceeasi secunda cu copierea se vede.
# In plus, fisierele din ultimele --reverifica-zile zile si cele cu identitate incompleta (fara nanosecunde pe mtime SAU pe ctime, ctime / inode 0)
# se reverifica prin sha256 pe telefon: alt continut = copiat ca versiune noua.
# Destinatia REALA (dupa rezolvarea legaturilor / junction-urilor) trebuie sa fie sub radacina rezolvata: verificat la crearea fiecarui dosar si chiar inainte
# de redenumire; un nivel care e legatura / junction = refuz (nimic scris in afara).
# Fisier disparut intre listare si stat / copiere = numarat, jurnalizat, cod 4.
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
REVERIFICA_ZILE = 7      # fisierele cu mtime din ultimele N zile: sha256 pe telefon chiar daca identitatea din stat e aceeasi
REVERIFICA_MAX = 3650
# stat: marime, mtime (s), ctime (s), inode, mtime lizibil | ctime lizibil (pentru nanosecunde: toybox / coreutils le scriu „AAAA-LL-ZZ HH:MM:SS.nnnnnnnnn +ZZZZ”;
# masurat pe telefonul real 23.12.2026: ambele campuri vin cu nanosecunde)
FORMAT_STAT = "%s %Y %Z %i %y|%z"

# ----------------------------------------------------------------------------------------------------------------------- poarta: doar citire
# Formele EXACTE de comanda shell pe care le produce scriptul (nimic in plus: fara -delete / -exec / redirectari / ;). Q = un argument citat de citeaza_sh.
Q = r"'(?:[^']|'\\'')*'"
RE_CMD_FIND = re.compile("find " + re.escape(tc.citeaza_sh(MEDIA)) + " -type f -print0")
RE_CMD_STAT = re.compile("stat -c " + re.escape(tc.citeaza_sh(FORMAT_STAT)) + r" --((?: " + Q + ")+)")
RE_CMD_SHA = re.compile(r"sha256sum -- (" + Q + ")")
RE_ARG = re.compile(" (" + Q + ")")


def _decitat(t):
    return t[1:-1].replace("'\\''", "'")


def _sub_media(t):
    return _decitat(t).startswith(MEDIA + "/")


def verifica_doar_citire(args):
    """Poarta pe FIECARE apel adb al acestui script (Adb.ruleaza o cheama inainte de subprocess). Permise, exact:
    get-state | pull <sursa sub MEDIA> <local> | shell "find '<MEDIA>' -type f -print0" | shell "stat -c '<FORMAT_STAT>' -- '<f>'..." | shell "sha256sum -- '<f>'"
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


# ----------------------------------------------------------------------------------------------------------------------- destinatia reala
def e_legatura(cale):
    """Legatura simbolica sau junction (punct de reparare NTFS): nu se urmeaza niciodata in destinatie."""
    if os.path.islink(cale): return True
    j = getattr(os.path, "isjunction", None)   # Python 3.12+
    return bool(j and j(cale))


def sub_radacina(rad_real, cale):
    """Calea REZOLVATA (legaturi / junction-uri urmate de realpath) sta strict sub radacina rezolvata."""
    r = os.path.realpath(cale)
    try: return os.path.normcase(os.path.commonpath([rad_real, r])) == os.path.normcase(rad_real) and os.path.normcase(r) != os.path.normcase(rad_real)
    except ValueError: return False                                   # alt disc


def verifica_nivel(rad_real, cale):
    """Un nivel existent din destinatie: dosar real (nu legatura / junction) si, rezolvat, sub radacina. Altfel Eroare."""
    if e_legatura(cale) or not os.path.isdir(cale) or not sub_radacina(rad_real, cale):
        raise Eroare("destinatie in afara radacinii (legatura / junction sau nu e dosar): nimic scris")


def dosar_sigur(rad, rad_real, *niveluri):
    """rad\\n1\\n2...: creat nivel cu nivel; fiecare nivel e verificat IMEDIAT dupa creare / gasire, inainte sa se creeze ceva in el
    (o legatura la <zi> nu poate duce la crearea lui <tip> in afara radacinii). rad = calea data (apare in manifest), rad_real = realpath(rad)."""
    cur = rad
    for n in niveluri:
        cur = os.path.join(cur, n)
        try: os.mkdir(cur)
        except FileExistsError: pass
        verifica_nivel(rad_real, cur)
    return cur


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
        """[identitate (vezi _stat_linie) sau None (disparut)] in ordinea cailor. Lotul intreg intr-un apel; orice nepotrivire -> pe rand."""
        if not cai: return []
        r = self._shell(f"stat -c {tc.citeaza_sh(FORMAT_STAT)} -- " + " ".join(tc.citeaza_sh(c) for c in cai))
        if r.rc == 0:
            linii = r.text().rstrip("\n").split("\n")
            if len(linii) == len(cai):
                rez = [_stat_linie(l) for l in linii]
                if all(x is not None for x in rez): return rez
        return [self.stat_unu(c) for c in cai]

    def stat_unu(self, cale):
        r = self._shell(f"stat -c {tc.citeaza_sh(FORMAT_STAT)} -- " + tc.citeaza_sh(cale))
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


_DATA = r"\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}(?:\.(\d{1,9}))?(?: [+-]\d{4})?"
RE_STAT = re.compile(r"^(\d+) (\d+) (\d+) (\d+) " + _DATA + r"\|" + _DATA + "$")
RE_SHA = re.compile(r"^\\?([0-9a-f]{64}) [ *]")


def _ns(g):
    return int(g.ljust(9, "0")) if g else None


def _stat_linie(l):
    """Un rand stat -> (marime, mtime, mtime_ns, ctime, ctime_ns, inode); *_ns = None cand telefonul nu da fractiunea. Alta forma = None."""
    m = RE_STAT.match(l)
    if not m: return None
    return (int(m.group(1)), int(m.group(2)), _ns(m.group(5)), int(m.group(3)), _ns(m.group(6)), int(m.group(4)))


def identitate_completa(x):
    """Identitatea din stat e completa doar cu nanosecunde pe mtime SI pe ctime, ctime si inode nenule; altfel fisierul se reverifica mereu prin sha256
    (ctime in secunde nu deosebeste o inlocuire facuta in aceeasi secunda cu copierea precedenta)."""
    return x[2] is not None and x[4] is not None and x[3] > 0 and x[5] > 0


def cheie(sursa, x):
    """Cheia de dedup: sursa + TOATA identitatea din stat (aceeasi functie pentru manifest si pentru listare)."""
    return (sursa,) + tuple(x)


# ----------------------------------------------------------------------------------------------------------------------- manifest
CAMPURI_ID = ("marime", "mtime", "mtime_ns", "ctime", "ctime_ns", "inode")


def citeste_manifest(cale):
    """(chei copiate {(sursa, marime, mtime, mtime_ns, ctime, inode)}, sha-uri copiate pe sursa {sursa: set(sha)}, ultima data de pornire sau None,
    avertismente). Lipsa = gol. Un rand invalid NU opreste rularea: efectul e doar o recopiere (dedup pe sha la destinatie), dar e numarat si spus."""
    chei, sha_sursa, de_la, avert = set(), {}, None, []
    if not os.path.exists(cale): return chei, sha_sursa, de_la, avert
    with open(cale, "rb") as f: date = f.read()
    linii = date.split(b"\n")
    if linii and linii[-1] == b"": linii.pop()
    elif linii: avert.append("ultimul rand din manifest e incomplet (scriere intrerupta): ignorat")
    for i, l in enumerate(linii, 1):
        try:
            o = json.loads(l.decode("utf-8"))
            if o.get("rand") == "fisier":
                x = tuple(o[c] for c in CAMPURI_ID)
                marime, mtime, ns, ctime, cns, inode = x
                if not isinstance(o["sursa"], str) or not all(type(v) is int for v in (marime, mtime, ctime, inode)): raise ValueError
                if not all(v is None or type(v) is int for v in (ns, cns)): raise ValueError
                sha = o["sha256"]
                if not (isinstance(sha, str) and re.fullmatch(r"[0-9a-f]{64}", sha)): raise ValueError
                chei.add(cheie(o["sursa"], x))                        # ACEEASI functie ca la listare (L19)
                sha_sursa.setdefault(o["sursa"], set()).add(sha)
            elif o.get("rand") == "pornire":
                de_la = tc.data_strict(o["de_la"])
            else: raise ValueError
        except (ValueError, KeyError, TypeError, AttributeError, UnicodeDecodeError):
            if i == len(linii) and not date.endswith(b"\n"): continue
            avert.append(f"rand {i} din manifest nevalid: ignorat")
    return chei, sha_sursa, de_la, avert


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


def _identic_local(final, sha):
    """Un fisier OBISNUIT (nu legatura / junction) cu acelasi continut deja la destinatie."""
    return not e_legatura(final) and os.path.isfile(final) and sha_local(final) == sha


def plaseaza(part, dest, rad_real, zi, tip, nume, sha):
    """Muta .part in <dest>\\<zi>\\<tip> sub un nume sigur, fara sa suprascrie nimic. Rezultat: (cale finala, „nou” | „exista_identic”).
    Coliziune cu alt continut = sufix cu primele 8 din sha; acelasi continut deja acolo (rulare intrerupta inainte de manifest) = refolosit.
    Dosarul e creat nivel cu nivel si verificat (dosar_sigur); chiar inainte de redenumire se reverifica dosarul si calea finala rezolvata."""
    dosar = dosar_sigur(dest, rad_real, zi, tip)
    baza = potriveste_lungimea(dosar, nume_sigur(nume), rezerva=9)
    stem, ext = _imparte(baza)
    for cand in (baza, nume_sigur(f"{stem}_{sha[:8]}{ext}")):
        final = os.path.join(dosar, cand)
        if not in_dosar(dosar, final): raise Eroare("nume local in afara dosarului")
        if lung_utf16(os.path.abspath(final)) > CALE_MAX: raise Eroare("cale locala prea lunga")
        if os.path.lexists(final):                                    # lexists: si legatura fara tinta e „ocupat”
            if _identic_local(final, sha):
                _sterge(part); return final, "exista_identic"
            continue
        verifica_nivel(rad_real, dosar)                               # IMEDIAT inainte de redenumire (L03: nu pe ce s-a vazut la creare)
        if not sub_radacina(rad_real, final): raise Eroare("destinatie in afara radacinii: nimic scris")
        try:
            _muta_fara_suprascriere(part, final); return final, "nou"
        except FileExistsError:
            if _identic_local(final, sha):
                _sterge(part); return final, "exista_identic"
            continue
    raise Eroare("coliziune de nume nerezolvata")


def copiaza_unul(tel, f, dest, rad_real, parti, harta, sha_tel=None):
    """Un fisier. Rezultat: randul de manifest (copiat) sau None (schimbat pe parcurs: se reia data viitoare). Eroare = esec al fisierului
    (inclusiv fisier disparut de pe telefon in timpul copierii). sha_tel = deja calculat la reverificare."""
    if sha_tel is None: sha_tel = tel.sha256(f["sursa"], f["marime"])
    verifica_nivel(rad_real, parti)                                   # .part-ul se scrie doar intr-un dosar real sub radacina
    part = os.path.join(parti, hashlib.sha256(f["sursa"].encode("utf-8")).hexdigest()[:24] + ".part")
    _sterge(part)
    try:
        tel.pull(f["sursa"], part, f["marime"])
        if not os.path.isfile(part): raise Eroare("pull nu a produs un fisier")
        if os.path.getsize(part) != f["marime"] or sha_local(part) != sha_tel:
            _sterge(part); return None                                 # schimbat in timpul copierii (sau intre listare si sha)
        dupa = tel.stat_unu(f["sursa"])
        if dupa is None: raise Eroare("fisier disparut de pe telefon in timpul copierii")
        if dupa != f["id"]:
            _sterge(part); return None
        try: os.utime(part, (f["mtime"], f["mtime"]))
        except OSError: pass
        final, cum = plaseaza(part, dest, rad_real, f["zi"], f["tip"], f["nume"], sha_tel)
    finally:
        if os.path.exists(part): _sterge(part)
    conv, legare = leaga(harta, sha_tel)
    marime, mtime, ns, ctime, cns, inode = f["id"]
    return {"rand": "fisier", "sursa": f["sursa"], "tip": f["tip"], "marime": marime, "mtime": mtime, "mtime_ns": ns, "ctime": ctime, "ctime_ns": cns,
            "inode": inode,
            "sha256": sha_tel, "cale_locala": final, "copiat_la": tc.iso_ro(tc.acum_utc()), "conversatie": conv, "legare": legare, "plasare": cum,
            "reverificat": f["reverifica"]}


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
    ap.add_argument("--reverifica-zile", dest="reverifica_zile", type=int, default=REVERIFICA_ZILE)
    ap.add_argument("--proba", action="store_true")
    try: a = ap.parse_args(argv)
    except SystemExit as e: return COD_ARGUMENTE if e.code else COD_OK
    if a.limita_mb <= 0 or a.timeout_adb <= 0:
        _afis({"eroare": "limita si timeout trebuie sa fie pozitive"}); return COD_ARGUMENTE
    if not 0 <= a.reverifica_zile <= REVERIFICA_MAX:
        _afis({"eroare": f"--reverifica-zile intre 0 si {REVERIFICA_MAX}"}); return COD_ARGUMENTE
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
    if os.path.lexists(dest) and (e_legatura(dest) and not os.path.isdir(dest)):
        _afis({"eroare": "--dest e o legatura fara dosar tinta"}); return COD_ARGUMENTE
    for x in (LACAT, MANIFEST, PARTI):                                # fisierele proprii din radacina nu pot fi legaturi spre altundeva
        if e_legatura(os.path.join(dest, x)):
            _afis({"eroare": f"{x} din destinatie e legatura / junction: refuz (nimic scris)"}); return COD_ARGUMENTE
    try:
        with tc.Lacat(os.path.join(dest, LACAT)):
            return _ruleaza_sub_lacat(a, adb, dest, manifest, de_la_arg, harta)
    except tc.LacatOcupat:
        _afis({"eroare": "alta instanta ruleaza deja"}); return COD_OCUPAT


def _ruleaza_sub_lacat(a, adb, dest, manifest, de_la_arg, harta):
    chei, sha_sursa, de_la_man, avert = citeste_manifest(manifest)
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
    fisiere, disparute, prag_recent = [], 0, tc.acum_utc().timestamp() - a.reverifica_zile * 86400
    for i in range(0, len(alese), LOT_STAT):
        lot = alese[i:i + LOT_STAT]
        try: st = tel.stat_lot([c for c, _ in lot])
        except (Eroare, tc.AdbEroare) as e:
            erori += len(lot); _afis({"eroare": f"stat: {e}"}); continue
        for (c, (tip, _s)), x in zip(lot, st):
            if x is None:                                             # disparut intre listare si stat: numarat, spus, cod 4 (L12 / L18)
                disparute += 1; erori += 1; _afis({"eroare": "fisier disparut intre listare si stat (necopiat)", "sursa": c}); continue
            marime, mtime = x[0], x[1]
            zi = tc.zi_ro(datetime.datetime.fromtimestamp(mtime, tc.UTC))
            if zi < de_la: continue
            reverifica = False
            if cheie(c, x) in chei:
                if identitate_completa(x) and mtime < prag_recent: continue    # identitate completa, mai vechi de N zile: sarit fara sha
                reverifica = True                                     # recent sau identitate incompleta: sha256 pe telefon
            fisiere.append({"sursa": c, "tip": tip, "id": x, "marime": marime, "mtime": mtime, "zi": zi.isoformat(), "nume": c.rsplit("/", 1)[1],
                            "reverifica": reverifica})
    fisiere.sort(key=lambda f: (f["mtime"], f["sursa"]))
    limita = a.limita_mb * (1 << 20)
    copiat, limita_atinsa, copiate, reluate, neschimbate = 0, False, 0, 0, 0
    if not a.proba:
        os.makedirs(dest, exist_ok=True)
        rad_real = os.path.realpath(dest)
        parti = os.path.join(dest, PARTI)
        try:
            if e_legatura(parti): raise Eroare(f"{PARTI} e legatura / junction")
            if os.path.isdir(parti): shutil.rmtree(parti)             # resturi ale unei rulari intrerupte (sub lacat: sunt ale noastre)
            dosar_sigur(dest, rad_real, PARTI)
            if e_legatura(manifest) or (os.path.lexists(manifest) and not os.path.isfile(manifest)) or not sub_radacina(rad_real, manifest):
                raise Eroare("manifestul nu e fisier obisnuit sub radacina")
        except Eroare as e:
            _afis({"eroare": f"destinatie: {e} (nimic scris)"}); return COD_ARGUMENTE
        repara_coada_manifest(manifest)
        if de_la_arg is not None and de_la_arg != de_la_man:
            tc.adauga_jsonl(manifest, {"rand": "pornire", "de_la": de_la_arg.isoformat(), "ora": tc.iso_ro(tc.acum_utc())})
    for f in fisiere:
        if a.proba and f["reverifica"]:
            _afis({"ar_reverifica": f["sursa"], "motiv": "deja copiat; recent sau identitate incompleta: sha256 pe telefon la rularea reala"})
            continue
        sha_tel = None
        if f["reverifica"]:
            try: sha_tel = tel.sha256(f["sursa"], f["marime"])
            except (Eroare, tc.AdbEroare) as e:
                erori += 1; _afis({"eroare": f"reverificare: {type(e).__name__}: {e}", "sursa": f["sursa"]})
                if not adb.prezent():
                    _afis({"eroare": "telefonul a disparut in timpul rularii"}); return COD_TELEFON_ABSENT
                continue
            if sha_tel in sha_sursa.get(f["sursa"], ()):
                neschimbate += 1; continue                            # acelasi continut ca o copie deja facuta
            _afis({"avertisment": "fisier deja copiat, dar cu alt continut acum (aceeasi identitate din stat): copiat ca versiune noua", "sursa": f["sursa"]})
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
            rand = copiaza_unul(tel, f, dest, rad_real, parti, harta, sha_tel)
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
    if not a.proba and os.path.isdir(os.path.join(dest, PARTI)) and not e_legatura(os.path.join(dest, PARTI)):
        shutil.rmtree(os.path.join(dest, PARTI), ignore_errors=True)
    _afis({"rezumat": {"de_copiat": len(fisiere), "copiate": copiate, "reluate": reluate, "reverificate_neschimbate": neschimbate,
                       "disparute": disparute, "erori": erori, "octeti": copiat, "limita_atinsa": limita_atinsa, "proba": a.proba}})
    if erori: return COD_PARTIAL
    if limita_atinsa: return COD_LIMITA
    return COD_OK


if __name__ == "__main__":
    sys.exit(ruleaza())
