# Curatarea fisierelor WhatsApp de pe server (regula aprobata de owner 23.12.2026). Python 3.13, doar biblioteca standard.
# Radacinile sunt o LISTA FIXA in cod (RADACINI); nu exista argument pentru ele (testele le dau prin parametrul `radacini` al functiei ruleaza).
#
#   python -X utf8 scripts/telefon/curata_media.py                         # PROBA (implicit): listeaza ce ar muta / sterge, nu schimba nimic
#   python -X utf8 scripts/telefon/curata_media.py --aplica                # muta in cos / sterge definitiv din cos
#   python -X utf8 scripts/telefon/curata_media.py --restaureaza <cale din cos> [--aplica]    # pune inapoi (fara suprascriere)
#   [--confirma <amprenta>]   trece peste UN refuz de plafon / ceas, doar cu amprenta afisata de refuz (acelasi plan, aceeasi zi)
#
# Regula:
# - termen: poze / filme / vocale 30 de zile, documente (si orice extensie necunoscuta) 90 de zile; in copia telefonului, TOT ce sta sub
#   <zi>\documente are 90 de zile (si un .jpg trimis ca document; decizia owner-ului 23.12.2026). Varsta = cea mai recenta dintre data copierii
#   (manifest.jsonl, daca exista randul), mtime local, data crearii fisierului pe server si data unei restaurari (jurnal). Daca manifestul unei
#   radacini are randuri nevalide, fisierele fara rand valid din acea radacina NU se muta (numarate: fara_dovada_copiere).
# - doua trepte: (1) expirat -> mutat in <radacina>\.cos\AAAA-LL-ZZ\<cale relativa>; (2) dupa 7 zile intregi in cos (de la a 8-a zi calendaristica)
#   -> sters definitiv. Varsta in cos = data INTRARII din jurnalul nostru pentru ACEL fisier (cale din cos + identitate volum / file id + SHA-256),
#   nu numele dosarului: un fisier din cos fara inregistrare (sau alt fisier / alt continut decat cel inregistrat) nu se sterge, primeste acum o
#   inregistrare si asteapta 7 zile intregi. Inregistrarea se inchide la stergerea sau restaurarea fisierului (jurnal): un fisier reaparut la aceeasi
#   cale, chiar cu acelasi continut, primeste inregistrare noua.
# - nu se ating: fisierele din radacina (manifest.jsonl, jurnalul, pastreaza.txt, starea alarmei SMS), tot ce incepe cu „.” (.cos, .parti, lacatele,
#   fisiere ascunse), *.lacat, *.part, manifest.jsonl / PASTREAZA.txt oriunde, dosarele cu PASTREAZA.txt (tot subarborele), caile din
#   <radacina>\pastreaza.txt (relative; fisier sau dosar), fisierele a caror cale completa sau SHA-256 e in lista de folosite (FOLOSITE).
#   Caile se compara dupa normalizare completa (\\?\, UNC, / sau \, majuscule, punct / spatiu final, nume scurte 8.3 prin calea reala), la fel
#   in folosite.txt, in <radacina>\pastreaza.txt (cai relative: forma textuala + calea reala cand exista) si la numele marcajului PASTREAZA.txt.
#   Lista de folosite lipsa = fara protectie suplimentara (spus in rezumat); ilizibila / rand neinterpretabil = refuz cu numarul randului.
# - legaturile (symlink / junction / alt punct de reparare) nu se urmeaza: sarite si raportate. Operatia: fisierul se DESCHIDE fara urmarirea
#   legaturilor, cu drept de stergere si fara partajare la scriere / stergere (nimeni nu-l poate schimba, muta sau sterge cat e deschis); se
#   compara identitatea (volum + file id + marime + mtime) cu cea din plan si calea lui reala cu cea asteptata; stergerea si mutarea se fac
#   PRIN HANDLE-UL deschis (Windows). La mutare, dosarele destinatiei (de la radacina) sunt tinute deschise si verificate pana dupa redenumire.
# - plafon pe rulare, pe fiecare treapta: peste PLAFON_FISIERE fisiere sau PLAFON_OCTETI octeti = refuz (nimic schimbat), cu cifrele.
# - ceas: in urma fata de ultima rulare (jurnal) / ultima copiere (manifest) / o zi de cos din viitor, sau sarit cu peste 45 de zile de la ultima
#   rulare = refuz (nimic schimbat).
# - jurnal append-only <radacina>\curatare_jurnal.jsonl (rulare / mutare / stergere / restaurare / intrare_cos / reconciliere). Operatiile au un id
#   („op”) si identitatea fisierului („id_fisier” = [volum, file id]); randul „inceput” se scrie INAINTE de operatie, „gata” dupa. Un rand fara
#   „op” / „id_fisier” (sau cu alta forma) = format necunoscut: refuz, nimic atins. La pornire, operatiile ramase „inceput” se reconciliaza cu discul
#   (mutat / nemutat / sters / nesters / neclar), rezultatul se scrie in jurnal si in rezumat; „neclar” nu se reia automat (fisierul cu acel
#   continut ramane neatins, numarat in neclare_blocate). Fara jurnal nu se face nimic (scriere esuata = oprire).
# - o singura instanta: lacat <radacina>\.curata_media.lacat + lacatul copierii (.copiaza_media.lacat) unde exista copierea.
# - eroare pe un fisier (blocat, drepturi, coliziune) = numarata, restul continua, cod 4. Rezumat JSON la final (cifre pe tip si pe treapta).
# Coduri de iesire: 0 ok | 2 argumente / configurare / lista ilizibila | 3 refuz de plafon | 4 eroare partiala | 5 refuz de ceas | 6 alta instanta.
import os, re, sys, json, stat, uuid, ntpath, hashlib, argparse, datetime, contextlib

AICI = os.path.dirname(os.path.abspath(__file__))
if AICI not in sys.path: sys.path.insert(0, AICI)
import telefon_comun as tc  # noqa: E402
import copiaza_media as cm  # noqa: E402  (acelasi lacat, manifest, verificari de destinatie si mutare fara suprascriere: L19)

COD_OK, COD_ARGUMENTE, COD_PLAFON, COD_PARTIAL, COD_CEAS, COD_OCUPAT = 0, 2, 3, 4, 5, 6

RADACINI = (r"C:\Users\Public\paw-data\telefon_miloi", r"C:\Users\Public\paw-data\wa_descarcari")   # lista FIXA
FOLOSITE = r"C:\Users\Gazpet-Ai\claude-tasks\telefon\folosite.txt"
COS = ".cos"
JURNAL = "curatare_jurnal.jsonl"
LACAT = ".curata_media.lacat"
LISTA_PASTRARE = "pastreaza.txt"   # in radacina: lista de cai relative
MARCAJ = "pastreaza.txt"           # intr-un dosar (orice majuscule): tot dosarul, cu subdosare
DOSAR_DOCUMENTE = "documente"      # copia telefonului: <zi>\documente\... (copiaza_media.SURSE)
ZI = 86400
ZILE_MEDIA, ZILE_DOCUMENTE, ZILE_COS = 30, 90, 7
PLAFON_FISIERE, PLAFON_OCTETI = 500, 2_000_000_000
SALT_CEAS_MAX = 45 * ZI

EXT_POZE = frozenset("jpg jpeg png gif webp heic heif bmp".split())
EXT_FILME = frozenset("mp4 3gp mov mkv avi webm m4v".split())
EXT_VOCALE = frozenset("opus ogg m4a mp3 aac amr wav".split())
EXT_DOCUMENTE = frozenset("pdf doc docx xls xlsx ppt pptx csv txt zip rar 7z dwg dxf xml".split())   # + orice extensie necunoscuta
TIPURI = ("poze", "filme", "vocale", "documente")
NEATINSE = frozenset((cm.MANIFEST, MARCAJ, JURNAL))     # nume (casefold) neatinse oriunde
SUFIXE_NEATINSE = (".lacat", ".part")
RE_SHA = re.compile(r"[0-9a-fA-F]{64}")
RE_SHA_JURNAL = re.compile(r"[0-9a-f]{64}")
RE_INTERZISE = re.compile(r'[<>"|?*\x00-\x1f]')
RE_SCURT = re.compile(r'[^.~]{1,6}~\d{1,6}(\.[^.]{0,3})?')   # forma unui nume scurt Windows 8.3
OPERATII = ("mutare", "stergere", "restaurare")
RANDURI_JURNAL = ("rulare", "intrare_cos", "reconciliere") + OPERATII
REZULTATE = ("mutat", "nemutat", "sters", "nesters", "neclar")
FILE_ATTRIBUTE_DIRECTORY = 0x10
FILE_ATTRIBUTE_REPARSE_POINT = 0x400


class Eroare(Exception):
    pass


class Schimbat(Exception):
    """Fisierul nu mai e cel din plan (alt volum / file id / marime / mtime): nu se atinge, se reevalueaza la rularea urmatoare."""


class Refuz(Exception):
    def __init__(self, cod, motiv):
        super().__init__(motiv)
        self.cod = cod


class JurnalEroare(Exception):
    pass


# ----------------------------------------------------------------------------------------------------------------------- reguli
def categorie(nume):
    ext = os.path.splitext(nume)[1][1:].lower()
    if ext in EXT_POZE: return "poze"
    if ext in EXT_FILME: return "filme"
    if ext in EXT_VOCALE: return "vocale"
    return "documente"            # EXT_DOCUMENTE si orice extensie necunoscuta / lipsa


def categorie_fisier(r, rel):
    """Tipul unui fisier din radacina r (rel = calea relativa ORIGINALA): in copia telefonului, orice fisier de sub <zi>\\documente e document
    (90 de zile, si daca e .jpg); in rest, dupa extensie."""
    parti = rel.split(os.sep)
    if r.copie and len(parti) >= 3 and _fara_final(parti[1]).casefold() == DOSAR_DOCUMENTE: return "documente"
    return categorie(parti[-1])


def termen(cat):
    """Termenul in secunde: documente 90 de zile, restul 30."""
    return (ZILE_DOCUMENTE if cat == "documente" else ZILE_MEDIA) * ZI


def expirat(acum_ts, ref_ts, cat):
    """Expirat strict DUPA termen, pe momentul exact (L17)."""
    return acum_ts - ref_ts > termen(cat)


def gata_de_sters(azi, zi_intrare):
    """Ziua intrarii in cos (din jurnal): stergerea definitiva vine dupa 7 zile intregi (de la a 8-a zi calendaristica)."""
    return (azi - zi_intrare).days > ZILE_COS


def zi_din_ts(ts):
    return tc.zi_ro(datetime.datetime.fromtimestamp(ts, tc.UTC))


def data_creare(st):
    """Data crearii fisierului pe server (Windows: st_birthtime; in rest st_ctime, mai recent sau egal)."""
    return getattr(st, "st_birthtime", st.st_ctime)


# ----------------------------------------------------------------------------------------------------------------------- forma cailor
def _fara_final(p):
    """Win32: punctele si spatiile de la finalul unei componente nu fac parte din nume (doar pe Windows)."""
    return p.rstrip(" .") if os.name == "nt" and p not in (".", "..") else p


def forma_cale(s):
    """O cale completa in forma comuna sau None daca nu e o cale completa interpretabila. Windows: fara prefix \\\\?\\ / \\??\\ (UNC -> \\\\server\\share),
    / -> \\, componente fara punct / spatiu final, „.” / „..” rezolvate; litera de disc sau \\\\server\\share obligatorii; caractere interzise,
    „:” in afara discului (flux alternativ), dispozitive (\\\\.\\) sau componente doar din puncte / spatii = None."""
    if not isinstance(s, str) or not s: return None
    if os.name != "nt":
        return os.path.normpath(s) if os.path.isabs(s) and "\x00" not in s else None
    s = s.replace("/", "\\")
    if s[:8].upper() in ("\\\\?\\UNC\\", "\\??\\UNC\\"): s = "\\\\" + s[8:]
    elif s[:4] in ("\\\\?\\", "\\??\\"): s = s[4:]
    elif s[:4] == "\\\\.\\": return None
    disc, rest = ntpath.splitdrive(s)
    if not rest.startswith("\\"): return None
    if len(disc) == 2:
        if not (disc[1] == ":" and disc[0].isascii() and disc[0].isalpha()): return None
    else:
        p = disc[2:].split("\\")
        if not disc.startswith("\\\\") or len(p) != 2 or not all(p) or any(RE_INTERZISE.search(x) or ":" in x for x in p): return None
    if RE_INTERZISE.search(rest) or ":" in rest: return None
    parti = rest.split("\\")
    if any(x and x not in (".", "..") and not _fara_final(x) for x in parti): return None
    return ntpath.normpath(disc + "\\".join(_fara_final(x) for x in parti))


def cheie_text(c):
    """Cheia de comparare a unei cai complete (aceeasi functie pentru liste, manifest, plan si caile reale ale handle-urilor: L19)."""
    f = forma_cale(c)
    return (f if f is not None else os.path.abspath(c)).casefold()


def chei_cale(c):
    """Cheile unei cai: forma textuala + forma reala (os.path.realpath: nume scurte 8.3 si dosarele existente rezolvate)."""
    k = {cheie_text(c)}
    try: k.add(cheie_text(os.path.realpath(c)))
    except (OSError, ValueError): pass
    return k


def cheie_rel(r):
    """Cheia unei cai RELATIVE la radacina (liste, jurnal): / sau \\, componente fara punct / spatiu final, majuscule ignorate."""
    n = os.path.normpath(r.replace("/", os.sep) if os.name == "nt" else r)
    return os.sep.join(_fara_final(p) for p in n.split(os.sep)).casefold()


def cheie_nume(n):
    """Cheia unui NUME de fisier (marcajul PASTREAZA.txt, fisierele scripturilor): fara punct / spatiu final, majuscule ignorate."""
    return _fara_final(n).casefold()


def chei_rel(r, rel):
    """Cheile unei cai RELATIVE la radacina r: forma textuala + forma reala (os.path.realpath din radacina: nume scurte 8.3 rezolvate cand calea
    sau o parte din ea exista), daca ramane sub radacina reala. Aceeasi functie pentru randurile din pastreaza.txt si pentru fisierele comparate (L19)."""
    k = {cheie_rel(rel)}
    try: rr = os.path.relpath(os.path.realpath(os.path.join(r.cale, rel)), r.real)
    except (OSError, ValueError): return k
    if not (os.path.isabs(rr) or rr in (".", "..") or rr.startswith(".." + os.sep)): k.add(cheie_rel(rr))
    return k


def verifica_cale(r, cale):
    """Verificarea ieftina pe cale (inainte de deschiderea handle-ului): calea sta sub radacina, nicio componenta (de la radacina la fisier) nu e
    legatura / junction, iar calea rezolvata sta sub radacina rezolvata. Altfel Eroare (nimic atins)."""
    rel = os.path.relpath(cale, r.cale)
    parti = rel.split(os.sep)
    if os.path.isabs(rel) or rel == "." or ".." in parti: raise Eroare("cale in afara radacinii: nimic atins")
    cur = r.cale
    for p in parti:
        cur = os.path.join(cur, p)
        if e_legatura(cur): raise Eroare("legatura / junction pe cale: nimic atins")
    if not cm.sub_radacina(r.real, cale): raise Eroare("cale reala in afara radacinii: nimic atins")


def in_lista(r, rel):
    """Calea relativa rel (fisier) e in <radacina>\\pastreaza.txt (ca fisier sau sub un dosar listat), pe oricare dintre cheile ei."""
    return any(k == p or k.startswith(p + os.sep) for k in chei_rel(r, rel) for p in r.lista)


def e_legatura(cale):
    """Legatura simbolica, junction sau ALT punct de reparare NTFS: nu se urmeaza si nu se atinge."""
    if cm.e_legatura(cale): return True
    try: st = os.lstat(cale)
    except OSError: return False
    return bool(getattr(st, "st_file_attributes", 0) & FILE_ATTRIBUTE_REPARSE_POINT)


# ----------------------------------------------------------------------------------------------------------------------- operatii prin handle
# Windows: fisierul se deschide FARA urmarirea legaturilor (FILE_FLAG_OPEN_REPARSE_POINT), cu DELETE si partajare doar la citire: cat e deschis,
# nimeni nu il poate scrie, redenumi sau sterge. Identitatea si calea reala se citesc DIN handle; stergerea (FileDispositionInfo) si mutarea
# (FileRenameInfo, fara inlocuire) se fac PRIN handle, deci ating exact fisierul verificat, oricum s-ar schimba caile intre timp.
if os.name == "nt":
    import ctypes
    from ctypes import wintypes

    _K = ctypes.WinDLL("kernel32", use_last_error=True)
    _K.CreateFileW.argtypes = (wintypes.LPCWSTR, wintypes.DWORD, wintypes.DWORD, ctypes.c_void_p, wintypes.DWORD, wintypes.DWORD, wintypes.HANDLE)
    _K.CreateFileW.restype = wintypes.HANDLE
    _K.CloseHandle.argtypes = (wintypes.HANDLE,)
    _K.CloseHandle.restype = wintypes.BOOL
    _K.GetFileInformationByHandle.argtypes = (wintypes.HANDLE, ctypes.c_void_p)
    _K.GetFileInformationByHandle.restype = wintypes.BOOL
    _K.GetFinalPathNameByHandleW.argtypes = (wintypes.HANDLE, wintypes.LPWSTR, wintypes.DWORD, wintypes.DWORD)
    _K.GetFinalPathNameByHandleW.restype = wintypes.DWORD
    _K.SetFileInformationByHandle.argtypes = (wintypes.HANDLE, ctypes.c_int, ctypes.c_void_p, wintypes.DWORD)
    _K.SetFileInformationByHandle.restype = wintypes.BOOL

    DELETE, FILE_READ_ATTRIBUTES, SYNCHRONIZE = 0x00010000, 0x0080, 0x00100000
    FILE_SHARE_READ, FILE_SHARE_WRITE, FILE_SHARE_DELETE = 1, 2, 4
    OPEN_EXISTING = 3
    FILE_FLAG_BACKUP_SEMANTICS, FILE_FLAG_OPEN_REPARSE_POINT = 0x02000000, 0x00200000
    FILE_RENAME_INFO_CLASS, FILE_DISPOSITION_INFO_CLASS = 3, 4
    _INVALID = ctypes.c_void_p(-1).value

    class _InfoFisier(ctypes.Structure):
        _fields_ = [("atribute", wintypes.DWORD), ("creat", wintypes.FILETIME), ("accesat", wintypes.FILETIME), ("scris", wintypes.FILETIME),
                    ("volum", wintypes.DWORD), ("marime_sus", wintypes.DWORD), ("marime_jos", wintypes.DWORD), ("legaturi", wintypes.DWORD),
                    ("index_sus", wintypes.DWORD), ("index_jos", wintypes.DWORD)]

    def _eroare_win():
        return ctypes.WinError(ctypes.get_last_error())

    def _deschide(cale, acces, partajare, dosar=False):
        h = _K.CreateFileW(cale, acces, partajare, None, OPEN_EXISTING,
                           FILE_FLAG_OPEN_REPARSE_POINT | (FILE_FLAG_BACKUP_SEMANTICS if dosar else 0), None)
        if h is None or h == _INVALID: raise _eroare_win()
        return h

    def _inchide(h):
        _K.CloseHandle(h)

    def _info(h):
        i = _InfoFisier()
        if not _K.GetFileInformationByHandle(h, ctypes.byref(i)): raise _eroare_win()
        return i

    def _id_info(i):
        """(volum, file id, marime, mtime in unitati de 100 ns): aceeasi functie la plan si la operatie (L19)."""
        return (i.volum, (i.index_sus << 32) | i.index_jos, (i.marime_sus << 32) | i.marime_jos, (i.scris.dwHighDateTime << 32) | i.scris.dwLowDateTime)

    def _cale_finala(h):
        n = 32768
        b = ctypes.create_unicode_buffer(n)
        k = _K.GetFinalPathNameByHandleW(h, b, n, 0)              # 0 = FILE_NAME_NORMALIZED | VOLUME_NAME_DOS: calea REALA, nume lungi
        if k == 0 or k >= n: raise _eroare_win()
        return b.value

    def _sterge_handle(h):
        """Stergere prin handle (FileDispositionInfo): fisierul dispare la inchiderea handle-ului; doar-citire = eroare (nimic sters)."""
        d = ctypes.c_ubyte(1)
        if not _K.SetFileInformationByHandle(h, FILE_DISPOSITION_INFO_CLASS, ctypes.byref(d), 1): raise _eroare_win()

    def _redenumeste_handle(h, dest):
        """Mutare prin handle (FileRenameInfo, ReplaceIfExists = 0: destinatie existenta = eroare, nimic suprascris). Calea completa obisnuita;
        daca sistemul o refuza ca nume (87 / 123 / 161), aceeasi cale in forma NT „\\??\\” (redenumirea e atomica: o incercare refuzata nu muta nimic)."""
        for nume in (dest, "\\??\\" + dest):
            b = nume.encode("utf-16-le")

            class _Redenumire(ctypes.Structure):
                _fields_ = [("flags", wintypes.DWORD), ("radacina", wintypes.HANDLE), ("lungime", wintypes.DWORD), ("nume", ctypes.c_byte * (len(b) + 2))]
            x = _Redenumire(0, None, len(b))
            ctypes.memmove(ctypes.addressof(x) + _Redenumire.nume.offset, b, len(b))
            if _K.SetFileInformationByHandle(h, FILE_RENAME_INFO_CLASS, ctypes.byref(x), ctypes.sizeof(x)): return
            cod = ctypes.get_last_error()
            if cod not in (87, 123, 161): break
        raise ctypes.WinError(cod)

    def identitate(cale):
        """Identitatea unui fisier obisnuit, citita din handle-ul deschis fara urmarirea legaturilor. Legatura / dosar = Eroare."""
        h = _deschide(cale, FILE_READ_ATTRIBUTES | SYNCHRONIZE, FILE_SHARE_READ | FILE_SHARE_WRITE | FILE_SHARE_DELETE)
        try:
            i = _info(h)
            if i.atribute & (FILE_ATTRIBUTE_REPARSE_POINT | FILE_ATTRIBUTE_DIRECTORY): raise Eroare("nu e fisier obisnuit (legatura / dosar): nimic atins")
            return _id_info(i)
        finally:
            _inchide(h)

    @contextlib.contextmanager
    def fisier_verificat(r, cale, rel, id_asteptat):
        """Handle-ul fisierului din plan, verificat: fisier obisnuit, aceeasi identitate (altfel Schimbat), calea reala = radacina reala + rel."""
        h = _deschide(cale, DELETE | FILE_READ_ATTRIBUTES | SYNCHRONIZE, FILE_SHARE_READ)
        try:
            i = _info(h)
            if i.atribute & (FILE_ATTRIBUTE_REPARSE_POINT | FILE_ATTRIBUTE_DIRECTORY): raise Eroare("nu e fisier obisnuit (legatura / dosar): nimic atins")
            if _id_info(i) != id_asteptat: raise Schimbat()
            if cheie_text(_cale_finala(h)) != cheie_text(os.path.join(r.real, rel)): raise Eroare("fisierul deschis nu e la calea reala din plan: nimic atins")
            yield h
        finally:
            _inchide(h)

    @contextlib.contextmanager
    def lant_dosare(r, niveluri):
        """Radacina si fiecare nivel de sub ea, tinute DESCHISE fara FILE_SHARE_DELETE (nu pot fi redenumite, sterse sau inlocuite cu o legatura cat
        sunt tinute) si verificate pe rand: dosar real (nu punct de reparare), calea reala = radacina reala + niveluri. Abatere = Eroare."""
        hs = []
        try:
            cur, asteptat = r.cale, r.real
            for n in ("",) + tuple(niveluri):
                if n: cur, asteptat = os.path.join(cur, n), os.path.join(asteptat, n)
                h = _deschide(cur, FILE_READ_ATTRIBUTES | SYNCHRONIZE, FILE_SHARE_READ | FILE_SHARE_WRITE, dosar=True)
                hs.append(h)
                a = _info(h).atribute
                if a & FILE_ATTRIBUTE_REPARSE_POINT or not a & FILE_ATTRIBUTE_DIRECTORY: raise Eroare("destinatie prin legatura / junction: nimic mutat")
                if cheie_text(_cale_finala(h)) != cheie_text(asteptat): raise Eroare("destinatie in afara radacinii reale: nimic mutat")
            yield None
        finally:
            for h in reversed(hs): _inchide(h)
else:
    # In afara Windows (doar pentru portabilitate; serverul e Windows): aceleasi verificari, pe cale, fara garantia handle-ului.
    def identitate(cale):
        st = os.lstat(cale)
        if not stat.S_ISREG(st.st_mode): raise Eroare("nu e fisier obisnuit (legatura / dosar): nimic atins")
        return (st.st_dev, st.st_ino, st.st_size, st.st_mtime_ns)

    def _cale_finala(cale):
        return os.path.realpath(cale)

    def _sterge_handle(cale):
        os.unlink(cale)

    def _redenumeste_handle(cale, dest):
        cm._muta_fara_suprascriere(cale, dest)

    @contextlib.contextmanager
    def fisier_verificat(r, cale, rel, id_asteptat):
        if identitate(cale) != id_asteptat: raise Schimbat()
        if cheie_text(_cale_finala(cale)) != cheie_text(os.path.join(r.real, rel)): raise Eroare("fisierul nu e la calea reala din plan: nimic atins")
        yield cale

    @contextlib.contextmanager
    def lant_dosare(r, niveluri):
        cur = r.cale
        for n in niveluri:
            cur = os.path.join(cur, n)
            cm.verifica_nivel(r.real, cur)
        yield None


def sterge_verificat(r, rel, id_asteptat, inainte):
    """Sterge <radacina>\\rel daca e exact fisierul din plan; inainte() (randul „inceput”) se cheama dupa toate verificarile, cu handle-ul tinut."""
    cale = os.path.join(r.cale, rel)
    verifica_cale(r, cale)
    with fisier_verificat(r, cale, rel, id_asteptat) as h:
        inainte()
        _sterge_handle(h)


def muta_verificat(r, rel, niveluri_dest, id_asteptat, inainte):
    """Muta <radacina>\\rel in <radacina>\\<niveluri_dest> fara suprascriere, prin handle-ul fisierului verificat, cu dosarele destinatiei tinute
    deschise; dupa redenumire calea reala a handle-ului trebuie sa fie exact destinatia asteptata (altfel Eroare -> reconciliere)."""
    cale = os.path.join(r.cale, rel)
    verifica_cale(r, cale)
    with fisier_verificat(r, cale, rel, id_asteptat) as h:
        dosar = cm.dosar_sigur(r.cale, r.real, *niveluri_dest[:-1])
        dest = os.path.join(dosar, niveluri_dest[-1])
        if os.path.lexists(dest): raise Eroare("exista deja la destinatie: nesuprascris")
        with lant_dosare(r, niveluri_dest[:-1]):
            inainte()
            _redenumeste_handle(h, dest)
            if cheie_text(_cale_finala(h if os.name == "nt" else dest)) != cheie_text(os.path.join(r.real, *niveluri_dest)):
                raise Eroare("dupa mutare fisierul nu e la destinatia asteptata")


# ----------------------------------------------------------------------------------------------------------------------- liste
def citeste_text(cale):
    """Text UTF-8 (cu sau fara BOM) sau UTF-16 cu BOM (Notepad). Altceva / NUL = ValueError; fisier lipsa = FileNotFoundError."""
    with open(cale, "rb") as f: b = f.read()
    if b.startswith(b"\xef\xbb\xbf"): t = b[3:].decode("utf-8")
    elif b.startswith((b"\xff\xfe", b"\xfe\xff")): t = b.decode("utf-16")
    else: t = b.decode("utf-8")
    if "\x00" in t: raise ValueError("caracter NUL in lista")
    return t


def _rand_lista(l):
    s = l.strip()
    if len(s) >= 2 and s[0] == s[-1] == '"': s = s[1:-1].strip()   # „Copiaza ca cale” din Windows pune ghilimele
    return s


def scurt_nerezolvat(cale):
    """O componenta cu forma de nume scurt 8.3 care NU exista acum pe disc (ex. fisierul e deja in cos): numele lung nu se mai poate afla, deci randul
    nu ar proteja nimic, pe tacute. Un prefix scurt care exista (dosarul utilizatorului) se rezolva normal."""
    cap, coada = os.path.splitdrive(cale)
    cur = cap + os.sep
    for p in coada.split(os.sep):
        if not p: continue
        cur = os.path.join(cur, p)
        if RE_SCURT.fullmatch(_fara_final(p)) and not os.path.lexists(cur): return True
    return False


def citeste_folosite(cale):
    """Lista de folosite: (chei de cale, sha256-uri, randuri) sau None daca lipseste. Cate un rand: cale completa (orice forma Windows) sau
    SHA-256; gol / „#” = sarit. Ilizibila sau rand care nu e nici cale completa interpretabila, nici SHA-256 = ValueError cu numarul randului."""
    try: t = citeste_text(cale)
    except FileNotFoundError: return None
    cai, shauri, n = set(), set(), 0
    for i, l in enumerate(t.splitlines(), 1):
        s = _rand_lista(l)
        if not s or s.startswith("#"): continue
        n += 1
        if RE_SHA.fullmatch(s): shauri.add(s.lower()); continue
        f = forma_cale(s)
        if f is None: raise ValueError(f"lista de folosite: randul {i} nu e nici cale completa interpretabila, nici SHA-256")
        if scurt_nerezolvat(f): raise ValueError(f"lista de folosite: randul {i} are un nume scurt 8.3 care nu mai exista pe disc; scrie numele lung")
        cai |= chei_cale(f)
    return cai, shauri, n


def citeste_lista_pastrare(r):
    """<radacina>\\pastreaza.txt: cai RELATIVE la radacina (fisier sau dosar) -> cheile lor (chei_rel: textuala + reala). Lipsa = [].
    Cale completa / „..” / caractere interzise / ilizibila = ValueError cu numarul randului (refuz)."""
    cale = os.path.join(r.cale, LISTA_PASTRARE)
    if not os.path.lexists(cale): return []
    rez = []
    for i, l in enumerate(citeste_text(cale).splitlines(), 1):
        s = _rand_lista(l)
        if not s or s.startswith("#"): continue
        n = os.path.normpath(s.replace("/", os.sep))
        if os.path.isabs(n) or os.path.splitdrive(n)[0] or n.startswith(os.sep) or n in (".", "..") or n.startswith(".." + os.sep) \
                or RE_INTERZISE.search(n) or ":" in n or any(p not in (".", "..") and not _fara_final(p) for p in n.split(os.sep)):
            raise ValueError(f"pastreaza.txt: randul {i} nu e o cale relativa interpretabila sub radacina")
        if scurt_nerezolvat(os.path.join(os.path.abspath(r.cale), n)):
            raise ValueError(f"pastreaza.txt: randul {i} are un nume scurt 8.3 care nu mai exista pe disc; scrie numele lung")
        rez.extend(sorted(chei_rel(r, n)))
    return rez


def date_copiere(cale):
    """manifest.jsonl al copierii: {cheie_text(cale_locala): cea mai recenta copiat_la (ts)}, randuri nevalide (inclusiv cale neinterpretabila).
    Lipsa = gol."""
    idx, nevalide = {}, 0
    if not os.path.lexists(cale): return idx, nevalide
    with open(cale, "rb") as f: date = f.read()
    linii = date.split(b"\n")
    if linii and linii[-1] == b"": linii.pop()
    for l in linii:
        try:
            o = json.loads(l.decode("utf-8"))
            if o.get("rand") != "fisier": continue
            c, t = o["cale_locala"], tc.din_iso(o["copiat_la"]).timestamp()
            if forma_cale(c) is None: raise ValueError
        except (ValueError, KeyError, TypeError, AttributeError):
            nevalide += 1; continue
        k = cheie_text(c)
        idx[k] = max(idx.get(k, t), t)
    return idx, nevalide


# ----------------------------------------------------------------------------------------------------------------------- jurnal
def _rel_jurnal(s, din_cos):
    """O cale relativa din jurnal: sub radacina, fara „..”; in cos = .cos\\<zi>\\..., altfel o cale originala (cel putin dosar + fisier, nu ascunsa)."""
    if not isinstance(s, str) or not s: raise ValueError
    n = os.path.normpath(s)
    p = n.split(os.sep)
    if os.path.isabs(n) or os.path.splitdrive(n)[0] or n.startswith(os.sep) or ".." in p or "." in p: raise ValueError
    if din_cos:
        if p[0] != COS or len(p) < 3: raise ValueError
        tc.data_strict(p[1])
    elif len(p) < 2 or p[0].startswith("."): raise ValueError


def _id_jurnal(v):
    """Identitatea fisierului din jurnal: [volum, file id], intregi nenegativi -> tuplu (forma comparata cu identitate(cale)[:2]). Altfel ValueError."""
    if not (isinstance(v, list) and len(v) == 2 and all(type(x) is int and x >= 0 for x in v)): raise ValueError
    return tuple(v)


def _valideaza_rand(o):
    """Forma unui rand din jurnal; ora (ts). Alta forma = ValueError / KeyError / TypeError."""
    if not isinstance(o, dict) or o.get("rand") not in RANDURI_JURNAL: raise ValueError
    t = tc.din_iso(o["ora"]).timestamp()
    if o["rand"] == "rulare": return t
    _rel_jurnal(o["cos"], True)
    if not (isinstance(o["sha256"], str) and RE_SHA_JURNAL.fullmatch(o["sha256"])): raise ValueError
    _id_jurnal(o["id_fisier"])
    if o["rand"] == "intrare_cos": return t
    _rel_jurnal(o["cale"], False)
    if not (isinstance(o["op"], str) and o["op"]): raise ValueError
    if o["rand"] == "reconciliere":
        if o["tip"] not in OPERATII or o["rezultat"] not in REZULTATE: raise ValueError
    elif o["stare"] not in ("inceput", "gata"): raise ValueError
    return t


def _intrare_cos(r, cos, ts, sha, idf):
    """Inregistrarea de intrare in cos pentru UN fisier: cale din cos (cheie_rel) -> (ts, sha256, (volum, file id)). Randurile se citesc in ordinea
    jurnalului: o inregistrare noua pe aceeasi cale o inlocuieste pe cea veche (pentru acelasi fisier si acelasi continut ramane cea mai recenta ora)."""
    k = cheie_rel(cos)
    v = r.intrari_cos.get(k)
    if v is not None and v[1:] == (sha, idf): ts = max(ts, v[0])
    r.intrari_cos[k] = (ts, sha, idf)


def _inchide_cos(r, cos):
    """Fisierul a iesit din cos prin noi (sters / restaurat): inregistrarea caii se inchide; ce reapare acolo primeste inregistrare noua."""
    r.intrari_cos.pop(cheie_rel(cos), None)


def aplica_reconciliere(r, tip, cale, cos, sha, idf, rezultat, ts):
    """Efectul unui rezultat de reconciliere (din jurnal sau de acum; aceeasi functie: L19): mutat in cos = intrare in cos la `ts`; restaurat =
    termen nou + inregistrarea din cos inchisa; sters = inregistrarea inchisa; neclar = continutul nu se mai atinge automat pe niciuna dintre cai."""
    if rezultat == "mutat" and tip == "mutare": _intrare_cos(r, cos, ts, sha, idf)
    if rezultat == "mutat" and tip == "restaurare":
        k = cheie_rel(cale)
        r.restaurari[k] = max(r.restaurari.get(k, ts), ts)
        _inchide_cos(r, cos)
    if rezultat == "sters" and tip == "stergere": _inchide_cos(r, cos)
    if rezultat == "neclar":
        for p in (cale, cos): r.neclare.setdefault(cheie_rel(p), set()).add(sha)


def citeste_jurnal(r):
    """Jurnalul radacinii -> r.ultima (ts), r.restaurari, r.intrari_cos, r.neclare, r.deschise (randuri „inceput” fara „gata” / reconciliere),
    r.jurnal_taiate. Un rand care nu e JSON deloc = scriere intrerupta (dupa reparare ramane in mijloc): numarat si spus. Un rand JSON cu alta
    forma = ValueError (refuz: jurnalul e al nostru, ceasul si varsta in cos se citesc din el)."""
    r.ultima, r.restaurari, r.intrari_cos, r.neclare, r.deschise, r.jurnal_taiate = None, {}, {}, {}, [], 0
    if not os.path.lexists(r.jurnal): return
    with open(r.jurnal, "rb") as f: date = f.read()
    linii = date.split(b"\n")
    if linii and linii[-1] == b"": linii.pop()
    inceputuri, inchise = {}, set()
    for i, l in enumerate(linii, 1):
        try: o = json.loads(l.decode("utf-8"))
        except ValueError:                                            # JSONDecodeError / UnicodeDecodeError: rand taiat
            r.jurnal_taiate += 1; continue
        try: t = _valideaza_rand(o)
        except (ValueError, KeyError, TypeError):
            raise ValueError(f"jurnalul are randul {i} nevalid")
        r.ultima = t if r.ultima is None else max(r.ultima, t)
        rand = o["rand"]
        if rand in OPERATII:
            if o["stare"] == "inceput": inceputuri.setdefault(o["op"], o)
            else: inchise.add(o["op"])
            if rand == "mutare" and o["stare"] == "gata": _intrare_cos(r, o["cos"], t, o["sha256"], _id_jurnal(o["id_fisier"]))
            if rand in ("stergere", "restaurare") and o["stare"] == "gata": _inchide_cos(r, o["cos"])
            if rand == "restaurare":
                k = cheie_rel(o["cale"])
                r.restaurari[k] = max(r.restaurari.get(k, t), t)
        elif rand == "intrare_cos":
            _intrare_cos(r, o["cos"], t, o["sha256"], _id_jurnal(o["id_fisier"]))
        elif rand == "reconciliere":
            inchise.add(o["op"])
            aplica_reconciliere(r, o["tip"], o["cale"], o["cos"], o["sha256"], _id_jurnal(o["id_fisier"]), o["rezultat"], t)
    r.deschise = [o for op, o in inceputuri.items() if op not in inchise]


def _pe_disc(r, rel, sha):
    """Starea unei cai din jurnal: „lipsa”, „acelasi” (fisier obisnuit, fara legaturi pe drum, acelasi SHA-256) sau „altul” (orice altceva)."""
    cale = os.path.join(r.cale, rel)
    try: verifica_cale(r, cale)
    except Eroare: return "altul"
    if not os.path.lexists(cale): return "lipsa"
    try:
        if not stat.S_ISREG(os.lstat(cale).st_mode): return "altul"
        return "acelasi" if cm.sha_local(cale) == sha else "altul"
    except OSError:
        return "altul"


def reconciliaza(r, o):
    """O operatie ramasa „inceput”, comparata cu discul: mutare / restaurare -> mutat | nemutat | neclar; stergere -> sters | nesters | neclar."""
    if o["rand"] == "stergere":
        return {"lipsa": "sters", "acelasi": "nesters"}.get(_pe_disc(r, o["cos"], o["sha256"]), "neclar")
    sursa, dest = (o["cale"], o["cos"]) if o["rand"] == "mutare" else (o["cos"], o["cale"])
    s, d = _pe_disc(r, sursa, o["sha256"]), _pe_disc(r, dest, o["sha256"])
    if s == "acelasi" and d != "acelasi": return "nemutat"                # redenumirea nu suprascrie: sursa intacta = nemutat
    if s == "lipsa" and d == "acelasi": return "mutat"
    return "neclar"


def rand_reconciliere(o, rezultat, ora):
    return {"rand": "reconciliere", "op": o["op"], "tip": o["rand"], "cale": o["cale"], "cos": o["cos"], "sha256": o["sha256"],
            "id_fisier": o["id_fisier"], "rezultat": rezultat, "ora": ora}


# ----------------------------------------------------------------------------------------------------------------------- radacini
class Rad:
    def __init__(self, cale):
        self.cale = os.path.abspath(cale)
        self.real = os.path.realpath(self.cale)
        self.cos = os.path.join(self.cale, COS)
        self.jurnal = os.path.join(self.cale, JURNAL)
        # copia telefonului (copiaza_media.py): dosarul destinatiei implicite sau o radacina cu manifestul copierii
        self.copie = (os.path.basename(self.cale).casefold() == os.path.basename(cm.DEST_IMPLICIT).casefold()
                      or os.path.lexists(os.path.join(self.cale, cm.MANIFEST)))
        self.lista, self.copiat_la, self.manifest_nevalide = [], {}, 0
        self.ultima, self.restaurari, self.intrari_cos, self.neclare, self.deschise, self.jurnal_taiate = None, {}, {}, {}, [], 0
        self.intrari_noi, self.reconcilieri = [], []


def verifica_radacina(cale):
    """Rad (fara citiri) sau None daca radacina lipseste. Radacina legatura / nu e dosar, fisierele proprii ca legaturi = Refuz (nimic atins)."""
    c = os.path.abspath(cale)
    if not os.path.lexists(c): return None
    if e_legatura(c) or not os.path.isdir(c): raise Refuz(COD_ARGUMENTE, f"radacina e legatura / junction sau nu e dosar: {c}")
    for x in (COS, JURNAL, LACAT, LISTA_PASTRARE, cm.LACAT, cm.MANIFEST, cm.PARTI):
        if e_legatura(os.path.join(c, x)): raise Refuz(COD_ARGUMENTE, f"{x} din {c} e legatura / junction")
    r = Rad(c)
    if os.path.lexists(r.cos) and not os.path.isdir(r.cos): raise Refuz(COD_ARGUMENTE, f"{COS} din {c} nu e dosar")
    return r


def incarca(r):
    """Listele si istoricul radacinii, citite SUB lacat. Ilizibile = Refuz."""
    try:
        r.lista = citeste_lista_pastrare(r)
        r.copiat_la, r.manifest_nevalide = date_copiere(os.path.join(r.cale, cm.MANIFEST))
        citeste_jurnal(r)
    except (OSError, ValueError) as e:                               # include randurile fara „op” / „id_fisier”: format necunoscut
        raise Refuz(COD_ARGUMENTE, f"{r.cale}: {type(e).__name__}: {e}")


def lacate(stiva, rads):
    """O singura instanta: lacatul propriu in fiecare radacina + lacatul copierii unde copierea exista (manifest sau lacat), ca o mutare sa nu se
    intercaleze cu o copiere. Ocupat = tc.LacatOcupat."""
    for r in rads:
        stiva.enter_context(tc.Lacat(os.path.join(r.cale, LACAT)))
        if os.path.lexists(os.path.join(r.cale, cm.MANIFEST)) or os.path.lexists(os.path.join(r.cale, cm.LACAT)):
            stiva.enter_context(tc.Lacat(os.path.join(r.cale, cm.LACAT)))


# ----------------------------------------------------------------------------------------------------------------------- parcurgere
def parcurge(baza, rez, e_radacina):
    """Fisierele obisnuite de sub `baza`: (cale, rel, marcat). Legaturile nu se urmeaza (sarite + raportate); numele ascunse („.” la inceput:
    .cos, .parti, lacatele) si fisierele scripturilor (manifest.jsonl, PASTREAZA.txt, jurnalul, *.lacat, *.part) nu se ating.
    e_radacina: fisierele aflate direct in radacina nu se ating, iar pastreaza.txt din radacina e lista, nu marcaj.
    marcat = un dosar de pe drum (sub baza) are PASTREAZA.txt."""
    stiva = [(baza, "", False)]
    while stiva:
        dosar, rel, marcat = stiva.pop()
        try:
            with os.scandir(dosar) as it: intrari = sorted(it, key=lambda e: e.name)
        except OSError as e:
            rez["erori"] += 1; cm._afis({"eroare": f"dosar necitit: {type(e).__name__}", "dosar": dosar}); continue
        if (rel or not e_radacina) and any(cheie_nume(e.name) == MARCAJ for e in intrari): marcat = True
        for e in intrari:
            r = os.path.join(rel, e.name) if rel else e.name
            if e.name.startswith("."):
                if rel or not e_radacina: rez["ascunse_sarite"] += 1
                continue
            if e_legatura(e.path):
                rez["legaturi_sarite"] += 1; cm._afis({"legatura_sarita": e.path}); continue
            if e.is_dir(follow_symlinks=False):
                stiva.append((e.path, r, marcat)); continue
            if not e.is_file(follow_symlinks=False): continue
            if e_radacina and not rel: continue                       # fisierele din radacina: niciodata
            n = cheie_nume(e.name)
            if n in NEATINSE or n.endswith(SUFIXE_NEATINSE): continue
            yield e.path, r, marcat


def marcat_in_original(r, rel):
    """Fisier din cos: un dosar de pe drumul ORIGINAL (sub radacina) are PASTREAZA.txt. Dosar necitit = tratat ca marcat (nu se sterge)."""
    cur = r.cale
    for p in rel.split(os.sep)[:-1]:
        cur = os.path.join(cur, p)
        if e_legatura(cur) or not os.path.isdir(cur): return False
        try:
            if any(cheie_nume(n) == MARCAJ for n in os.listdir(cur)): return True
        except OSError:
            return True
    return False


def protejat(r, rel, marcat, fol, cai):
    """Motivul de pastrare (fara SHA) sau None."""
    if marcat: return "dosar_pastreaza"
    if in_lista(r, rel): return "lista_pastreaza"
    if fol is not None and any(k in fol[0] for c in cai for k in chei_cale(c)): return "folosite"
    return None


def neclar_blocat(r, rel_rad, h, rez):
    """Continutul unei operatii „neclare” nu se reia automat pe aceeasi cale."""
    if h in r.neclare.get(cheie_rel(rel_rad), ()):
        rez["neclare_blocate"] += 1
        cm._afis({"avertisment": "operatie neclara pe acest fisier (vezi reconcilierea din jurnal): neatins, decide omul", "cale": os.path.join(r.cale, rel_rad)})
        return True
    return False


def _element(r, treapta, rel_rad, rel, cos_rel, marime, idf, h, zi_intrare=None):
    return {"rad": r, "treapta": treapta, "cale": os.path.join(r.cale, rel_rad), "rel_rad": rel_rad, "rel": rel, "cos": cos_rel,
            "tip": categorie_fisier(r, rel), "marime": marime, "id": idf, "sha256": h, "zi_intrare": zi_intrare}


def _sha_id(cale, rez):
    """(identitate din handle, sha256) — identitatea INAINTEA continutului: o scriere intre ele schimba mtime-ul si e vazuta la operatie."""
    try:
        idf = identitate(cale)
        return idf, cm.sha_local(cale)
    except (OSError, Eroare) as e:
        rez["erori"] += 1; cm._afis({"eroare": f"fisier necitit: {type(e).__name__}", "cale": cale}); return None, None


def scaneaza_treapta1(r, acum_ts, azi, fol, rez, plan):
    for cale, rel, marcat in parcurge(r.cale, rez, True):
        try: st = os.lstat(cale)
        except OSError as e:
            rez["erori"] += 1; cm._afis({"eroare": f"stat: {type(e).__name__}", "cale": cale}); continue
        cat = categorie_fisier(r, rel)
        copiat = r.copiat_la.get(cheie_text(cale))
        ref = max(st.st_mtime, data_creare(st), copiat if copiat is not None else st.st_mtime,
                  r.restaurari.get(cheie_rel(rel), st.st_mtime))
        if not expirat(acum_ts, ref, cat):
            rez["in_termen"] += 1; continue
        if copiat is None and r.manifest_nevalide:
            rez["fara_dovada_copiere"] += 1; continue                 # manifest cu randuri nevalide: data copierii nu se poate dovedi
        motiv = protejat(r, rel, marcat, fol, (cale,))
        if motiv:
            rez["protejate"][motiv] += 1; continue
        idf, h = _sha_id(cale, rez)
        if h is None: continue
        if fol is not None and h in fol[1]:
            rez["protejate"]["folosite"] += 1; continue
        if neclar_blocat(r, rel, h, rez): continue
        plan.append(_element(r, 1, rel, rel, os.path.join(COS, azi.isoformat(), rel), idf[2], idf, h))


def scaneaza_treapta2(r, azi, fol, rez, plan, viitor):
    if not os.path.isdir(r.cos): return
    try:
        with os.scandir(r.cos) as it: zile = sorted(it, key=lambda e: e.name)
    except OSError as e:
        rez["erori"] += 1; cm._afis({"eroare": f"cos necitit: {type(e).__name__}", "dosar": r.cos}); return
    for z in zile:
        if e_legatura(z.path):
            rez["legaturi_sarite"] += 1; cm._afis({"legatura_sarita": z.path}); continue
        try: zi = tc.data_strict(z.name) if z.is_dir(follow_symlinks=False) else None
        except ValueError: zi = None
        if zi is None:
            rez["cos_nerecunoscute"] += 1; cm._afis({"avertisment": "intrare din cos care nu e o zi AAAA-LL-ZZ: neatinsa", "cale": z.path}); continue
        if zi > azi:
            viitor.append(z.name); continue
        for cale, rel, marcat in parcurge(z.path, rez, False):
            cos_rel = os.path.join(COS, z.name, rel)
            try: st = os.lstat(cale)
            except OSError as e:
                rez["erori"] += 1; cm._afis({"eroare": f"stat: {type(e).__name__}", "cale": cale}); continue
            inreg = r.intrari_cos.get(cheie_rel(cos_rel))                # (ts, sha, id) din jurnal: varsta in cos, NU numele dosarului
            try: id_acum = identitate(cale)[:2]
            except (OSError, Eroare) as e:
                rez["erori"] += 1; cm._afis({"eroare": f"fisier necitit: {type(e).__name__}", "cale": cale}); continue
            if inreg is not None and inreg[2] != id_acum: inreg = None       # alt fisier la aceeasi cale: inregistrarea nu e a lui
            if inreg is not None and not gata_de_sters(azi, zi_din_ts(inreg[0])):
                rez["cos_in_asteptare"]["fisiere"] += 1; rez["cos_in_asteptare"]["octeti"] += st.st_size; continue
            orig = os.path.join(r.cale, rel)
            motiv = protejat(r, rel, marcat or marcat_in_original(r, rel), fol, (orig, cale))
            if motiv:
                rez["protejate"][motiv] += 1
                cm._afis({"avertisment": "in cos, dar marcat de pastrat: nesters (restaureaza-l cu --restaureaza)", "cale": cale}); continue
            idf, h = _sha_id(cale, rez)
            if h is None: continue
            if inreg is None or inreg[1:] != (h, idf[:2]):                # fara inregistrare / alt fisier / alt continut: inregistrat acum, 7 zile
                rez["cos_fara_inregistrare"] += 1
                rez["cos_in_asteptare"]["fisiere"] += 1; rez["cos_in_asteptare"]["octeti"] += st.st_size
                r.intrari_noi.append({"cos": cos_rel, "sha256": h, "id_fisier": list(idf[:2]), "marime": st.st_size})
                cm._afis({"avertisment": "in cos fara inregistrare de intrare (sau alt fisier / alt continut): nesters, asteapta 7 zile de acum",
                          "cale": cale})
                continue
            if fol is not None and h in fol[1]:
                rez["protejate"]["folosite"] += 1
                cm._afis({"avertisment": "in cos, dar folosit (SHA-256): nesters (restaureaza-l cu --restaureaza)", "cale": cale}); continue
            if neclar_blocat(r, cos_rel, h, rez): continue
            plan.append(_element(r, 2, cos_rel, rel, cos_rel, idf[2], idf, h, zi_din_ts(inreg[0])))


# ----------------------------------------------------------------------------------------------------------------------- porti
def _iso(ts):
    return tc.iso_ro(datetime.datetime.fromtimestamp(ts, tc.UTC))


def verifica_ceas(rads, acum_ts, viitor):
    """Refuzurile de ceas (lista goala = ceas plauzibil). Prima rulare (fara jurnal) nu are referinta de rulare."""
    ref = []
    ultime = [r.ultima for r in rads if r.ultima is not None]
    copieri = [max(r.copiat_la.values()) for r in rads if r.copiat_la]
    if ultime and acum_ts < max(ultime):
        ref.append({"motiv": "ceas_in_urma_fata_de_ultima_rulare", "ultima_rulare": _iso(max(ultime))})
    if ultime and acum_ts - max(ultime) > SALT_CEAS_MAX:
        ref.append({"motiv": "ceas_sarit_peste_45_de_zile", "ultima_rulare": _iso(max(ultime))})
    if copieri and acum_ts < max(copieri):
        ref.append({"motiv": "ceas_in_urma_fata_de_ultima_copiere", "ultima_copiere": _iso(max(copieri))})
    if viitor:
        ref.append({"motiv": "ceas_in_urma_fata_de_cos", "zile_cos_din_viitor": sorted(set(viitor))})
    return ref


def verifica_plafon(plan):
    ref = []
    for t in (1, 2):
        p = [x for x in plan if x["treapta"] == t]
        n, o = len(p), sum(x["marime"] for x in p)
        if n > PLAFON_FISIERE or o > PLAFON_OCTETI:
            ref.append({"motiv": f"plafon_treapta{t}", "fisiere": n, "octeti": o, "plafon_fisiere": PLAFON_FISIERE, "plafon_octeti": PLAFON_OCTETI})
    return ref


def amprenta(refuzuri, azi, plan):
    """Amprenta refuzului: motivele + ziua + planul exact (cale, marime, treapta, sha). Alt plan / alta zi = alta amprenta."""
    o = {"azi": azi.isoformat(), "refuzuri": refuzuri, "plan": sorted([x["cale"], x["marime"], x["treapta"], x["sha256"]] for x in plan)}
    return hashlib.sha256(json.dumps(o, sort_keys=True, ensure_ascii=True).encode("ascii")).hexdigest()[:16]


# ----------------------------------------------------------------------------------------------------------------------- operatii
def _jurnal(r, o):
    try: tc.adauga_jsonl(r.jurnal, o)
    except OSError as e: raise JurnalEroare(f"{r.jurnal}: {type(e).__name__}")


def _op_cu_reconciliere(r, inceput, ora, rez, operatie):
    """Ruleaza operatie(inainte); daca randul „inceput” a fost scris si operatia arunca, operatia se reconciliaza IMEDIAT cu discul (rand
    „reconciliere” in jurnal + rezumat), apoi exceptia merge mai departe. Fara „inceput” scris nu e nimic de reconciliat."""
    scris = []

    def inainte():
        _jurnal(r, inceput); scris.append(True)
    try:
        operatie(inainte)
    except JurnalEroare:
        raise
    except Exception:
        if scris: inregistreaza_reconciliere(r, inceput, reconciliaza(r, inceput), ora, rez, scrie=True)
        raise


def inregistreaza_reconciliere(r, o, rezultat, ora, rez, scrie):
    aplica_reconciliere(r, o["rand"], o["cale"], o["cos"], o["sha256"], _id_jurnal(o["id_fisier"]), rezultat, tc.din_iso(ora).timestamp())
    rez["reconciliate"][rezultat] += 1
    rand = rand_reconciliere(o, rezultat, ora)
    if scrie: _jurnal(r, rand)
    else: r.reconcilieri.append(rand)
    cm._afis({"reconciliere": rezultat, "operatie": o["rand"], "cale": o["cale"], "cos": o["cos"], "radacina": r.cale})


def executa(x, azi, ora, rez):
    """Un element din plan. Treapta 1 = mutare in cos (fara suprascriere), treapta 2 = stergere definitiva din cos; amandoua prin handle."""
    r = x["rad"]
    rand = "mutare" if x["treapta"] == 1 else "stergere"
    baza = {"op": uuid.uuid4().hex, "treapta": x["treapta"], "cale": x["rel"], "cos": x["cos"], "marime": x["marime"], "sha256": x["sha256"],
            "id_fisier": list(x["id"][:2]), "tip": x["tip"], "ora": ora}
    if x["treapta"] == 1:
        def operatie(inainte): muta_verificat(r, x["rel_rad"], x["cos"].split(os.sep), x["id"], inainte)
    else:
        if not gata_de_sters(azi, x["zi_intrare"]): raise Eroare("cos inca in asteptare")

        def operatie(inainte): sterge_verificat(r, x["rel_rad"], x["id"], inainte)
    _op_cu_reconciliere(r, dict(baza, rand=rand, stare="inceput"), ora, rez, operatie)
    _jurnal(r, dict(baza, rand=rand, stare="gata"))


def sterge_dosare_goale(dosar):
    """Dosarele goale de sub `dosar` (si el), de jos in sus. Legaturile nu se ating; os.rmdir refuza un dosar ne-gol."""
    if e_legatura(dosar): return
    try:
        with os.scandir(dosar) as it: intrari = list(it)
    except OSError: return
    for e in intrari:
        if not e_legatura(e.path) and e.is_dir(follow_symlinks=False): sterge_dosare_goale(e.path)
    try: os.rmdir(dosar)
    except OSError: pass


# ----------------------------------------------------------------------------------------------------------------------- rezumat
def rezumat_gol(proba, azi):
    t = lambda: {"fisiere": 0, "octeti": 0, "efectuate": 0}   # noqa: E731
    return {"proba": proba, "azi": azi.isoformat(), "radacini": {}, "folosite": None,
            "pe_tip": {k: {"treapta1": t(), "treapta2": t()} for k in TIPURI},
            "treapta1": dict(t(), erori=0), "treapta2": dict(t(), erori=0),
            "cos_in_asteptare": {"fisiere": 0, "octeti": 0}, "cos_fara_inregistrare": 0,
            "protejate": {"dosar_pastreaza": 0, "lista_pastreaza": 0, "folosite": 0},
            "in_termen": 0, "fara_dovada_copiere": 0, "neclare_blocate": 0, "reconciliate": {k: 0 for k in REZULTATE},
            "legaturi_sarite": 0, "ascunse_sarite": 0, "cos_nerecunoscute": 0, "schimbate": 0, "erori": 0,
            "manifest_randuri_nevalide": 0, "jurnal_randuri_taiate": 0, "refuz": None, "confirmat": None}


def _gata(rez, cod):
    cm._afis({"rezumat": rez})
    return cod


# ----------------------------------------------------------------------------------------------------------------------- rulare
def ruleaza(argv=None, radacini=None, folosite=None, acum=None, dupa_plan=None):
    """radacini / folosite / acum / dupa_plan: DOAR pentru teste (dosare temporare, ceas fix, interventie intre plan si operatii).
    Din linia de comanda radacinile sunt mereu RADACINI, iar lista de folosite FOLOSITE."""
    ap = argparse.ArgumentParser(description="Curata fisierele WhatsApp de pe server (implicit proba).", allow_abbrev=False)
    ap.add_argument("--aplica", action="store_true")
    ap.add_argument("--restaureaza")
    ap.add_argument("--confirma")
    try: a = ap.parse_args(argv)
    except SystemExit as e: return COD_ARGUMENTE if e.code else COD_OK
    radacini = RADACINI if radacini is None else tuple(radacini)
    folosite = FOLOSITE if folosite is None else folosite
    acum = tc.acum_utc() if acum is None else acum
    if acum.tzinfo is None: raise ValueError("acum fara fus")
    if a.restaureaza is not None: return _restaureaza(a, radacini, acum)
    return _curata(a, radacini, folosite, acum, dupa_plan)


def _curata(a, radacini, folosite, acum, dupa_plan):
    rez = rezumat_gol(not a.aplica, tc.zi_ro(acum))
    try: fol = citeste_folosite(folosite)
    except (OSError, ValueError) as e:
        cm._afis({"eroare": f"lista de folosite ilizibila: {type(e).__name__}: {e} (refuz, nimic atins)"}); return _gata(rez, COD_ARGUMENTE)
    if fol is None:
        rez["folosite"] = "lipsa"; cm._afis({"avertisment": "lista de folosite lipseste: fara protectie suplimentara"})
    else: rez["folosite"] = f"{fol[2]} randuri"
    rads = []
    try:
        for c in radacini:
            r = verifica_radacina(c)
            rez["radacini"][os.path.abspath(c)] = "lipsa" if r is None else "ok"
            if r is not None: rads.append(r)
    except Refuz as e:
        cm._afis({"eroare": f"{e} (refuz, nimic atins)"}); return _gata(rez, e.cod)
    if not a.aplica:
        return _curata_sub_lacat(a, rads, fol, acum, rez, dupa_plan)   # proba: nimic scris, nici lacatul
    try:
        with contextlib.ExitStack() as stiva:
            lacate(stiva, rads)
            return _curata_sub_lacat(a, rads, fol, acum, rez, dupa_plan)
    except tc.LacatOcupat:
        cm._afis({"eroare": "alta instanta (curatare sau copiere) ruleaza deja"}); return _gata(rez, COD_OCUPAT)


def _curata_sub_lacat(a, rads, fol, acum, rez, dupa_plan):
    acum_ts, azi, ora = acum.timestamp(), tc.zi_ro(acum), tc.iso_ro(acum)
    try:
        for r in rads: incarca(r)
    except Refuz as e:
        cm._afis({"eroare": f"{e} (refuz, nimic atins)"}); return _gata(rez, e.cod)
    for r in rads:
        rez["manifest_randuri_nevalide"] += r.manifest_nevalide
        rez["jurnal_randuri_taiate"] += r.jurnal_taiate
        if r.manifest_nevalide:
            cm._afis({"avertisment": f"{r.manifest_nevalide} randuri nevalide in manifest: fisierele fara rand valid NU se muta", "radacina": r.cale})
        if r.jurnal_taiate: cm._afis({"avertisment": f"{r.jurnal_taiate} randuri taiate in jurnal (scriere intrerupta)", "radacina": r.cale})
        for o in r.deschise:                                          # operatiile ramase „inceput”: reconciliate cu discul INAINTE de plan
            inregistreaza_reconciliere(r, o, reconciliaza(r, o), ora, rez, scrie=False)
    plan, viitor = [], []
    for r in rads:
        scaneaza_treapta2(r, azi, fol, rez, plan, viitor)
        scaneaza_treapta1(r, acum_ts, azi, fol, rez, plan)
    if rez["fara_dovada_copiere"]:
        cm._afis({"avertisment": f"{rez['fara_dovada_copiere']} fisiere expirate dupa datele lor, dar fara rand valid in manifestul cu randuri nevalide: nemutate"})
    if rez["reconciliate"]["neclar"]:
        cm._afis({"avertisment": "operatii neclare dupa o intrerupere: nu se reiau automat, decide omul (vezi randurile „reconciliere” din jurnal)"})
    plan.sort(key=lambda x: (x["treapta"] != 2, x["rad"].cale, x["cale"]))   # treapta 2 intai: cosul de azi nu se sterge azi
    for x in plan:
        t = f"treapta{x['treapta']}"
        for d in (rez[t], rez["pe_tip"][x["tip"]][t]):
            d["fisiere"] += 1; d["octeti"] += x["marime"]
        if not a.aplica:
            cm._afis({("ar_muta" if x["treapta"] == 1 else "ar_sterge"): x["cale"], "tip": x["tip"], "marime": x["marime"], "cos": x["cos"]})
    ref_ceas = verifica_ceas(rads, acum_ts, viitor)
    refuzuri = ref_ceas + verifica_plafon(plan)
    if refuzuri:
        amp = amprenta(refuzuri, azi, plan)
        if a.confirma != amp:
            rez["refuz"] = {"motive": refuzuri, "amprenta": amp}
            cm._afis({"eroare": "refuz: nimic mutat / sters (verifica ceasul si cifrele; doar omul poate confirma cu --confirma <amprenta>)",
                      "motive": refuzuri, "amprenta": amp})
            return _gata(rez, COD_CEAS if ref_ceas else COD_PLAFON)
        rez["confirmat"] = amp
        cm._afis({"avertisment": "refuz confirmat de om cu amprenta: continui", "motive": refuzuri})
    if not a.aplica:
        return _gata(rez, COD_OK)
    try:
        for r in rads:
            cm.repara_coada_manifest(r.jurnal)                        # un rand taiat la final nu se lipeste de urmatorul
            _jurnal(r, {"rand": "rulare", "ora": ora, "confirmat": rez["confirmat"],
                        "plan": {"treapta1": sum(1 for x in plan if x["rad"] is r and x["treapta"] == 1),
                                 "treapta2": sum(1 for x in plan if x["rad"] is r and x["treapta"] == 2)}})
            for rand in r.reconcilieri: _jurnal(r, rand)
            for e in r.intrari_noi: _jurnal(r, dict(e, rand="intrare_cos", ora=ora))
    except (JurnalEroare, OSError) as e:
        rez["erori"] += 1; cm._afis({"eroare": f"jurnal nescris: {e} (nimic atins)"}); return _gata(rez, COD_PARTIAL)
    if dupa_plan is not None: dupa_plan(plan)
    zile_cos = set()
    for x in plan:
        t = f"treapta{x['treapta']}"
        try:
            executa(x, azi, ora, rez)
        except JurnalEroare as e:
            rez[t]["erori"] += 1; rez["erori"] += 1
            cm._afis({"eroare": f"jurnal nescris: {e} (oprit: fara jurnal nu se face nimic)", "cale": x["cale"]}); return _gata(rez, COD_PARTIAL)
        except Schimbat:
            rez["schimbate"] += 1; cm._afis({"avertisment": "fisier schimbat de la planificare: neatins", "cale": x["cale"]}); continue
        except (Eroare, cm.Eroare, OSError, ValueError) as e:
            rez[t]["erori"] += 1; rez["erori"] += 1
            cm._afis({"eroare": f"{type(e).__name__}: {e}", "cale": x["cale"], "treapta": x["treapta"]}); continue
        rez[t]["efectuate"] += 1; rez["pe_tip"][x["tip"]][t]["efectuate"] += 1
        cm._afis({("mutat" if x["treapta"] == 1 else "sters"): x["cale"], "cos": x["cos"]})
        if x["treapta"] == 2: zile_cos.add((x["rad"].cos, x["cos"].split(os.sep)[1]))
    for cos, zi in sorted(zile_cos):
        sterge_dosare_goale(os.path.join(cos, zi))
    return _gata(rez, COD_PARTIAL if rez["erori"] else COD_OK)


def _restaureaza(a, radacini, acum):
    """Pune inapoi un fisier (sau tot un dosar) din cos la calea originala, fara suprascriere. Fara --aplica doar listeaza."""
    rez = {"proba": not a.aplica, "de_restaurat": 0, "restaurate": 0, "erori": 0}
    c = os.path.abspath(a.restaureaza)
    rad = None
    for x in radacini:
        cos = os.path.join(os.path.abspath(x), COS)
        if os.path.normcase(c).startswith(os.path.normcase(cos) + os.sep): rad = x; break
    if rad is None:
        cm._afis({"eroare": "calea nu e in cosul unei radacini permise (refuz)"}); return _gata({"restaurare": rez}, COD_ARGUMENTE)
    try:
        r = verifica_radacina(rad)
        if r is None: raise Refuz(COD_ARGUMENTE, "radacina lipseste")
        parti = os.path.relpath(c, r.cos).split(os.sep)
        if ".." in parti: raise Refuz(COD_ARGUMENTE, "cale in afara cosului")
        try: tc.data_strict(parti[0])
        except ValueError: raise Refuz(COD_ARGUMENTE, "calea trebuie sa fie sub o zi a cosului (AAAA-LL-ZZ)")
        try: verifica_cale(r, c)
        except Eroare as e: raise Refuz(COD_ARGUMENTE, str(e))
    except Refuz as e:
        cm._afis({"eroare": f"{e} (refuz)"}); return _gata({"restaurare": rez}, e.cod)
    if not a.aplica: return _restaureaza_sub_lacat(r, c, parti, acum, rez, True)
    try:
        with contextlib.ExitStack() as stiva:
            lacate(stiva, [r])
            return _restaureaza_sub_lacat(r, c, parti, acum, rez, False)
    except tc.LacatOcupat:
        cm._afis({"eroare": "alta instanta (curatare sau copiere) ruleaza deja"}); return _gata({"restaurare": rez}, COD_OCUPAT)


def _restaureaza_sub_lacat(r, c, parti, acum, rez, proba):
    try: incarca(r)
    except Refuz as e:
        cm._afis({"eroare": f"{e} (refuz)"}); return _gata({"restaurare": rez}, e.cod)
    prefix = os.sep.join(parti[1:])
    tmp = rezumat_gol(proba, tc.zi_ro(acum))
    if os.path.isfile(c) and not e_legatura(c): fisiere = [(c, prefix)]
    elif os.path.isdir(c) and not e_legatura(c):
        fisiere = [(p, os.path.join(prefix, rel) if prefix else rel) for p, rel, _m in parcurge(c, tmp, False)]
    else:
        cm._afis({"eroare": "nu exista in cos (refuz)"}); return _gata({"restaurare": rez}, COD_ARGUMENTE)
    rez["erori"] += tmp["erori"] + tmp["legaturi_sarite"]
    ora = tc.iso_ro(acum)
    for cale, rel in fisiere:
        rp = rel.split(os.sep) if rel else []
        orig = os.path.join(r.cale, rel)
        if len(rp) < 2 or any(p.startswith(".") for p in rp):
            rez["erori"] += 1; cm._afis({"eroare": "cale originala nepermisa (radacina / nume ascuns): nerestaurat", "cale": cale}); continue
        if os.path.lexists(orig):
            rez["erori"] += 1; cm._afis({"eroare": "exista deja la calea originala: nesuprascris", "cale": cale, "original": orig}); continue
        rez["de_restaurat"] += 1
        if proba:
            cm._afis({"ar_restaura": cale, "original": orig}); continue
        cos_rel = os.path.join(COS, os.path.relpath(cale, r.cos))
        try:
            idf = identitate(cale)
            baza = {"rand": "restaurare", "op": uuid.uuid4().hex, "cale": rel, "cos": cos_rel, "marime": os.lstat(cale).st_size,
                    "sha256": cm.sha_local(cale), "id_fisier": list(idf[:2]), "ora": ora}
            cm.repara_coada_manifest(r.jurnal)
            _op_cu_reconciliere(r, dict(baza, stare="inceput"), ora, {"reconciliate": {k: 0 for k in REZULTATE}},
                                lambda inainte: muta_verificat(r, cos_rel, rp, idf, inainte))
            _jurnal(r, dict(baza, stare="gata"))
        except JurnalEroare as e:
            rez["erori"] += 1; cm._afis({"eroare": f"jurnal nescris: {e} (oprit)", "cale": cale}); return _gata({"restaurare": rez}, COD_PARTIAL)
        except Schimbat:
            rez["erori"] += 1; cm._afis({"eroare": "fisier schimbat in timpul restaurarii: nerestaurat", "cale": cale}); continue
        except (Eroare, cm.Eroare, OSError, ValueError) as e:
            rez["erori"] += 1; cm._afis({"eroare": f"{type(e).__name__}: {e}", "cale": cale}); continue
        rez["restaurate"] += 1
        cm._afis({"restaurat": orig, "din": cale})
    return _gata({"restaurare": rez}, COD_PARTIAL if rez["erori"] else COD_OK)


if __name__ == "__main__":
    sys.exit(ruleaza())
