# Curatarea fisierelor WhatsApp de pe server (regula aprobata de owner 23.12.2026). Python 3.13, doar biblioteca standard.
# Radacinile sunt o LISTA FIXA in cod (RADACINI); nu exista argument pentru ele (testele le dau prin parametrul `radacini` al functiei ruleaza).
#
#   python -X utf8 scripts/telefon/curata_media.py                         # PROBA (implicit): listeaza ce ar muta / sterge, nu schimba nimic
#   python -X utf8 scripts/telefon/curata_media.py --aplica                # muta in cos / sterge definitiv din cos
#   python -X utf8 scripts/telefon/curata_media.py --restaureaza <cale din cos> [--aplica]    # pune inapoi (fara suprascriere)
#   [--confirma <amprenta>]   trece peste UN refuz de plafon / ceas, doar cu amprenta afisata de refuz (acelasi plan, aceeasi zi)
#
# Regula:
# - termen: poze / filme / vocale 30 de zile, documente (si orice extensie necunoscuta) 90 de zile; varsta = cea mai recenta dintre data copierii
#   (manifest.jsonl, daca exista), mtime local si data unei restaurari (jurnal).
# - doua trepte: (1) expirat -> mutat in <radacina>\.cos\AAAA-LL-ZZ\<cale relativa> (ziua mutarii, ora Romaniei); (2) dupa 7 zile intregi in cos
#   (de la a 8-a zi calendaristica) -> sters definitiv. Nu exista stergere directa in afara cosului.
# - nu se ating: fisierele din radacina (manifest.jsonl, jurnalul, pastreaza.txt, starea alarmei SMS), tot ce incepe cu „.” (.cos, .parti, lacatele,
#   fisiere ascunse), *.lacat, *.part, manifest.jsonl / PASTREAZA.txt oriunde, dosarele cu PASTREAZA.txt (tot subarborele), caile din
#   <radacina>\pastreaza.txt (relative; fisier sau dosar), fisierele a caror cale completa sau SHA-256 e in lista de folosite (FOLOSITE).
#   Lista de folosite lipsa = fara protectie suplimentara (spus in rezumat); ilizibila / rand nevalid = refuz. La fel pastreaza.txt ilizibil.
# - legaturile (symlink / junction / alt punct de reparare) nu se urmeaza: sarite si raportate; inainte de FIECARE mutare / stergere se reverifica
#   ca nicio componenta a caii nu e legatura si ca, rezolvata, calea sta sub radacina rezolvata.
# - plafon pe rulare, pe fiecare treapta: peste PLAFON_FISIERE fisiere sau PLAFON_OCTETI octeti = refuz (nimic schimbat), cu cifrele.
# - ceas: in urma fata de ultima rulare (jurnal) / ultima copiere (manifest) / o zi de cos din viitor, sau sarit cu peste 45 de zile de la ultima
#   rulare = refuz (nimic schimbat).
# - jurnal append-only <radacina>\curatare_jurnal.jsonl (rulare / mutare / stergere / restaurare; ora, treapta, marime, sha256); randul „inceput”
#   se scrie INAINTE de operatie, „gata” dupa. Fara jurnal nu se face nimic (scriere esuata = oprire).
# - o singura instanta: lacat <radacina>\.curata_media.lacat + lacatul copierii (.copiaza_media.lacat) unde exista copierea.
# - eroare pe un fisier (blocat, drepturi, coliziune) = numarata, restul continua, cod 4. Rezumat JSON la final (cifre pe tip si pe treapta).
# Coduri de iesire: 0 ok | 2 argumente / configurare / lista ilizibila | 3 refuz de plafon | 4 eroare partiala | 5 refuz de ceas | 6 alta instanta.
import os, re, sys, json, stat, hashlib, argparse, datetime, contextlib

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
RANDURI_JURNAL = ("rulare", "mutare", "stergere", "restaurare")
FILE_ATTRIBUTE_REPARSE_POINT = 0x400


class Eroare(Exception):
    pass


class Schimbat(Exception):
    """Fisierul nu mai e cel din plan (alta marime / mtime / inode): nu se atinge, se reevalueaza la rularea urmatoare."""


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


def termen(cat):
    """Termenul in secunde: documente 90 de zile, restul 30."""
    return (ZILE_DOCUMENTE if cat == "documente" else ZILE_MEDIA) * ZI


def expirat(acum_ts, ref_ts, cat):
    """Expirat strict DUPA termen, pe momentul exact (L17)."""
    return acum_ts - ref_ts > termen(cat)


def gata_de_sters(azi, zi_cos):
    """Ziua cosului e ziua mutarii: stergerea definitiva vine dupa 7 zile intregi (de la a 8-a zi calendaristica)."""
    return (azi - zi_cos).days > ZILE_COS


# ----------------------------------------------------------------------------------------------------------------------- cai
def e_legatura(cale):
    """Legatura simbolica, junction sau ALT punct de reparare NTFS: nu se urmeaza si nu se atinge."""
    if cm.e_legatura(cale): return True
    try: st = os.lstat(cale)
    except OSError: return False
    return bool(getattr(st, "st_file_attributes", 0) & FILE_ATTRIBUTE_REPARSE_POINT)


def cheie_cale(c):
    return os.path.normcase(os.path.abspath(c))


def cheie_rel(r):
    return os.path.normcase(os.path.normpath(r))


def verifica_cale(r, cale):
    """IMEDIAT inainte de o mutare / stergere: calea sta sub radacina, nicio componenta (de la radacina la fisier) nu e legatura / junction, iar calea
    rezolvata sta sub radacina rezolvata. Altfel Eroare (nimic atins)."""
    rel = os.path.relpath(cale, r.cale)
    parti = rel.split(os.sep)
    if os.path.isabs(rel) or rel == "." or ".." in parti: raise Eroare("cale in afara radacinii: nimic atins")
    cur = r.cale
    for p in parti:
        cur = os.path.join(cur, p)
        if e_legatura(cur): raise Eroare("legatura / junction pe cale: nimic atins")
    if not cm.sub_radacina(r.real, cale): raise Eroare("cale reala in afara radacinii: nimic atins")


def in_lista(rel, lista):
    k = cheie_rel(rel)
    return any(k == p or k.startswith(p + os.sep) for p in lista)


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


def citeste_folosite(cale):
    """Lista de folosite: (cai complete, sha256-uri) sau None daca lipseste. Cate un rand: cale completa sau SHA-256; gol / „#” = sarit.
    Ilizibila sau rand care nu e nici cale completa, nici SHA-256 = ValueError / OSError (refuz: o protectie scrisa gresit nu se ignora)."""
    try: t = citeste_text(cale)
    except FileNotFoundError: return None
    cai, shauri = set(), set()
    for i, l in enumerate(t.splitlines(), 1):
        s = _rand_lista(l)
        if not s or s.startswith("#"): continue
        if RE_SHA.fullmatch(s): shauri.add(s.lower())
        elif os.path.isabs(s): cai.add(cheie_cale(s))
        else: raise ValueError(f"lista de folosite: randul {i} nu e nici cale completa, nici SHA-256")
    return cai, shauri


def citeste_lista_pastrare(cale):
    """<radacina>\\pastreaza.txt: cai RELATIVE la radacina (fisier sau dosar). Lipsa = []. Cale completa / „..” / ilizibila = ValueError (refuz)."""
    if not os.path.lexists(cale): return []
    rez = []
    for i, l in enumerate(citeste_text(cale).splitlines(), 1):
        s = _rand_lista(l)
        if not s or s.startswith("#"): continue
        n = os.path.normpath(s.replace("/", os.sep))
        if os.path.isabs(n) or os.path.splitdrive(n)[0] or n.startswith(os.sep) or n in (".", "..") or n.startswith(".." + os.sep):
            raise ValueError(f"pastreaza.txt: randul {i} nu e o cale relativa sub radacina")
        rez.append(cheie_rel(n))
    return rez


def date_copiere(cale):
    """manifest.jsonl al copierii: {cheie_cale(cale_locala): cea mai recenta copiat_la (ts)}, randuri nevalide. Lipsa = gol."""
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
            if not isinstance(c, str) or not c: raise ValueError
        except (ValueError, KeyError, TypeError, AttributeError):
            nevalide += 1; continue
        k = cheie_cale(c)
        idx[k] = max(idx.get(k, t), t)
    return idx, nevalide


def citeste_jurnal(cale):
    """(ora ultimului rand (ts) sau None, restaurari {cheie_rel: ts}, randuri taiate). Un rand care nu e JSON deloc = scriere intrerupta (dupa
    reparare ramane in mijloc): numarat si spus. Un rand JSON cu alta forma = ValueError (refuz: jurnalul e al nostru, ceasul se verifica pe el)."""
    ultima, restaurari, taiate = None, {}, 0
    if not os.path.lexists(cale): return ultima, restaurari, taiate
    with open(cale, "rb") as f: date = f.read()
    linii = date.split(b"\n")
    if linii and linii[-1] == b"": linii.pop()
    for i, l in enumerate(linii, 1):
        try: o = json.loads(l.decode("utf-8"))
        except ValueError:                                            # JSONDecodeError / UnicodeDecodeError: rand taiat
            taiate += 1; continue
        try:
            if not isinstance(o, dict) or o.get("rand") not in RANDURI_JURNAL: raise ValueError
            t = tc.din_iso(o["ora"]).timestamp()
            if o["rand"] == "restaurare" and not (isinstance(o.get("cale"), str) and o["cale"]): raise ValueError
        except (ValueError, KeyError, TypeError):
            raise ValueError(f"jurnalul are randul {i} nevalid")
        ultima = t if ultima is None else max(ultima, t)
        if o["rand"] == "restaurare":
            k = cheie_rel(o["cale"])
            restaurari[k] = max(restaurari.get(k, t), t)
    return ultima, restaurari, taiate


# ----------------------------------------------------------------------------------------------------------------------- radacini
class Rad:
    def __init__(self, cale):
        self.cale = os.path.abspath(cale)
        self.real = os.path.realpath(self.cale)
        self.cos = os.path.join(self.cale, COS)
        self.jurnal = os.path.join(self.cale, JURNAL)
        self.lista, self.copiat_la, self.manifest_nevalide, self.ultima, self.restaurari, self.jurnal_taiate = [], {}, 0, None, {}, 0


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
        r.lista = citeste_lista_pastrare(os.path.join(r.cale, LISTA_PASTRARE))
        r.copiat_la, r.manifest_nevalide = date_copiere(os.path.join(r.cale, cm.MANIFEST))
        r.ultima, r.restaurari, r.jurnal_taiate = citeste_jurnal(r.jurnal)
    except (OSError, ValueError) as e:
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
        if (rel or not e_radacina) and any(e.name.casefold() == MARCAJ for e in intrari): marcat = True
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
            n = e.name.casefold()
            if n in NEATINSE or n.endswith(SUFIXE_NEATINSE): continue
            yield e.path, r, marcat


def marcat_in_original(r, rel):
    """Fisier din cos: un dosar de pe drumul ORIGINAL (sub radacina) are PASTREAZA.txt. Dosar necitit = tratat ca marcat (nu se sterge)."""
    cur = r.cale
    for p in rel.split(os.sep)[:-1]:
        cur = os.path.join(cur, p)
        if e_legatura(cur) or not os.path.isdir(cur): return False
        try:
            if any(n.casefold() == MARCAJ for n in os.listdir(cur)): return True
        except OSError:
            return True
    return False


def protejat(r, rel, marcat, fol, cai):
    """Motivul de pastrare (fara SHA) sau None."""
    if marcat: return "dosar_pastreaza"
    if in_lista(rel, r.lista): return "lista_pastreaza"
    if fol is not None and any(cheie_cale(c) in fol[0] for c in cai): return "folosite"
    return None


def _id(st):
    return (st.st_size, st.st_mtime_ns, st.st_ino)


def _element(r, treapta, cale, rel, cos_rel, st, h):
    return {"rad": r, "treapta": treapta, "cale": cale, "rel": rel, "cos": cos_rel, "tip": categorie(os.path.basename(cale)),
            "marime": st.st_size, "id": _id(st), "sha256": h}


def _sha_sau_eroare(cale, rez):
    try: return cm.sha_local(cale)
    except OSError as e:
        rez["erori"] += 1; cm._afis({"eroare": f"fisier necitit: {type(e).__name__}", "cale": cale}); return None


def scaneaza_treapta1(r, acum_ts, azi, fol, rez, plan):
    for cale, rel, marcat in parcurge(r.cale, rez, True):
        try: st = os.lstat(cale)
        except OSError as e:
            rez["erori"] += 1; cm._afis({"eroare": f"stat: {type(e).__name__}", "cale": cale}); continue
        cat = categorie(os.path.basename(cale))
        ref = max(st.st_mtime, r.copiat_la.get(cheie_cale(cale), st.st_mtime), r.restaurari.get(cheie_rel(rel), st.st_mtime))
        if not expirat(acum_ts, ref, cat):
            rez["in_termen"] += 1; continue
        motiv = protejat(r, rel, marcat, fol, (cale,))
        if motiv:
            rez["protejate"][motiv] += 1; continue
        h = _sha_sau_eroare(cale, rez)
        if h is None: continue
        if fol is not None and h in fol[1]:
            rez["protejate"]["folosite"] += 1; continue
        plan.append(_element(r, 1, cale, rel, os.path.join(COS, azi.isoformat(), rel), st, h))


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
        sterge = gata_de_sters(azi, zi)
        for cale, rel, marcat in parcurge(z.path, rez, False):
            try: st = os.lstat(cale)
            except OSError as e:
                rez["erori"] += 1; cm._afis({"eroare": f"stat: {type(e).__name__}", "cale": cale}); continue
            if not sterge:
                rez["cos_in_asteptare"]["fisiere"] += 1; rez["cos_in_asteptare"]["octeti"] += st.st_size; continue
            orig = os.path.join(r.cale, rel)
            motiv = protejat(r, rel, marcat or marcat_in_original(r, rel), fol, (orig, cale))
            if motiv:
                rez["protejate"][motiv] += 1
                cm._afis({"avertisment": "in cos, dar marcat de pastrat: nesters (restaureaza-l cu --restaureaza)", "cale": cale}); continue
            h = _sha_sau_eroare(cale, rez)
            if h is None: continue
            if fol is not None and h in fol[1]:
                rez["protejate"]["folosite"] += 1
                cm._afis({"avertisment": "in cos, dar folosit (SHA-256): nesters (restaureaza-l cu --restaureaza)", "cale": cale}); continue
            plan.append(_element(r, 2, cale, rel, os.path.join(COS, z.name, rel), st, h))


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


def executa(x, azi_s, ora):
    """Un element din plan. Treapta 1 = mutare in cos (fara suprascriere), treapta 2 = stergere definitiva din cos."""
    r = x["rad"]
    verifica_cale(r, x["cale"])
    st = os.lstat(x["cale"])
    if not stat.S_ISREG(st.st_mode) or _id(st) != x["id"]: raise Schimbat()
    baza = {"treapta": x["treapta"], "cale": x["rel"], "cos": x["cos"], "marime": x["marime"], "sha256": x["sha256"], "tip": x["tip"], "ora": ora}
    if x["treapta"] == 1:
        parti = x["rel"].split(os.sep)
        dosar = cm.dosar_sigur(r.cale, r.real, COS, azi_s, *parti[:-1])
        dest = os.path.join(dosar, parti[-1])
        if os.path.lexists(dest): raise Eroare("exista deja in cos: nesuprascris")
        verifica_cale(r, x["cale"])                                   # din nou, imediat inainte de mutare (L03)
        cm.verifica_nivel(r.real, dosar)
        if not cm.sub_radacina(r.real, dest): raise Eroare("destinatie in afara radacinii: nimic atins")
        _jurnal(r, dict(baza, rand="mutare", stare="inceput"))
        cm._muta_fara_suprascriere(x["cale"], dest)
        _jurnal(r, dict(baza, rand="mutare", stare="gata"))
    else:
        if not gata_de_sters(datetime.date.fromisoformat(azi_s), tc.data_strict(x["cos"].split(os.sep)[1])): raise Eroare("cos inca in asteptare")
        _jurnal(r, dict(baza, rand="stergere", stare="inceput"))
        os.unlink(x["cale"])
        _jurnal(r, dict(baza, rand="stergere", stare="gata"))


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
            "cos_in_asteptare": {"fisiere": 0, "octeti": 0},
            "protejate": {"dosar_pastreaza": 0, "lista_pastreaza": 0, "folosite": 0},
            "in_termen": 0, "legaturi_sarite": 0, "ascunse_sarite": 0, "cos_nerecunoscute": 0, "schimbate": 0, "erori": 0,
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
    else: rez["folosite"] = f"{len(fol[0]) + len(fol[1])} randuri"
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
    acum_ts, azi = acum.timestamp(), tc.zi_ro(acum)
    try:
        for r in rads: incarca(r)
    except Refuz as e:
        cm._afis({"eroare": f"{e} (refuz, nimic atins)"}); return _gata(rez, e.cod)
    for r in rads:
        rez["manifest_randuri_nevalide"] += r.manifest_nevalide
        rez["jurnal_randuri_taiate"] += r.jurnal_taiate
        if r.manifest_nevalide: cm._afis({"avertisment": f"{r.manifest_nevalide} randuri nevalide in manifest: pentru ele conteaza doar mtime", "radacina": r.cale})
        if r.jurnal_taiate: cm._afis({"avertisment": f"{r.jurnal_taiate} randuri taiate in jurnal (scriere intrerupta)", "radacina": r.cale})
    plan, viitor = [], []
    for r in rads:
        scaneaza_treapta2(r, azi, fol, rez, plan, viitor)
        scaneaza_treapta1(r, acum_ts, azi, fol, rez, plan)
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
    ora, azi_s = tc.iso_ro(acum), azi.isoformat()
    try:
        for r in rads:
            cm.repara_coada_manifest(r.jurnal)                        # un rand taiat la final nu se lipeste de urmatorul
            _jurnal(r, {"rand": "rulare", "ora": ora, "confirmat": rez["confirmat"],
                        "plan": {"treapta1": sum(1 for x in plan if x["rad"] is r and x["treapta"] == 1),
                                 "treapta2": sum(1 for x in plan if x["rad"] is r and x["treapta"] == 2)}})
    except (JurnalEroare, OSError) as e:
        rez["erori"] += 1; cm._afis({"eroare": f"jurnal nescris: {e} (nimic atins)"}); return _gata(rez, COD_PARTIAL)
    if dupa_plan is not None: dupa_plan(plan)
    zile_cos = set()
    for x in plan:
        t = f"treapta{x['treapta']}"
        try:
            executa(x, azi_s, ora)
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
            dosar = cm.dosar_sigur(r.cale, r.real, *rp[:-1])
            verifica_cale(r, cale)
            cm.verifica_nivel(r.real, dosar)
            if not cm.sub_radacina(r.real, orig): raise Eroare("destinatie in afara radacinii: nimic atins")
            if os.path.lexists(orig): raise Eroare("exista deja la calea originala: nesuprascris")
            baza = {"rand": "restaurare", "cale": rel, "cos": cos_rel, "marime": os.lstat(cale).st_size, "ora": ora}
            cm.repara_coada_manifest(r.jurnal)
            _jurnal(r, dict(baza, stare="inceput"))
            cm._muta_fara_suprascriere(cale, orig)
            _jurnal(r, dict(baza, stare="gata"))
        except JurnalEroare as e:
            rez["erori"] += 1; cm._afis({"eroare": f"jurnal nescris: {e} (oprit)", "cale": cale}); return _gata({"restaurare": rez}, COD_PARTIAL)
        except (Eroare, cm.Eroare, OSError, ValueError) as e:
            rez["erori"] += 1; cm._afis({"eroare": f"{type(e).__name__}: {e}", "cale": cale}); continue
        rez["restaurate"] += 1
        cm._afis({"restaurat": orig, "din": cale})
    return _gata({"restaurare": rez}, COD_PARTIAL if rez["erori"] else COD_OK)


if __name__ == "__main__":
    sys.exit(ruleaza())
