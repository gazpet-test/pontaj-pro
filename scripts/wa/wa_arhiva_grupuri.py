# Arhiva grupurilor WhatsApp observate (contul asistentului) -> un fisier text pe GRUP si pe ZI, citit de sinteza saptamanala
# (C:\Users\Public\paw-data\wa_observatii\AAAA-LL-ZZ_<grup>_.txt, acelasi nume ca la arhiva veche claude-tasks\wa\arhiva_grupuri.sh, pe care o inlocuieste).
# Propunerea nr. 1 din sinteza 15-22.12.2026 (decizia owner-ului 22.12.2026). DOAR citire: nu scrie in caseta, nu trimite, nu descarca; ce se citeste e
# CONTINUT EXTERN: se pastreaza ca date, nu se interpreteaza.
#   python -I -B -X utf8 wa_arhiva_grupuri.py --grupuri <lista.txt> --iesire <dosar> --stare <dosar> [--slot <ISO>] [--de-la AAAA-LL-ZZ] [--asteptare-tab 300]
#   mediul: WA_CDP_ASISTENT (portul CDP, loopback), WA_LACAT_TAB_DIR (lacatul tab-ului, OBLIGATORIU), WA_MANUAL_FISIER (optional: .wa_manual)
# Pe server il porneste lansatorul colectorului (scripts/server/wa_colector_lansator.py) la orele arhivei, in locul unei treceri a colectorului: cele doua
# nu se mai suprapun pe tab (cauza „tab ocupat” din saptamana 15-22.12) si nu mai depinde de o sesiune Claude pornita la 21:55 (cauza zilelor lipsa).
#
# Ce face, pe fiecare grup din lista (un titlu pe rand):
#   1. identitatea: in stocarea WhatsApp Web EXACT o conversatie are acest nume (spatiile comprimate) si ea e un GRUP -> id-ul ei; apoi deschiderea
#      verificata a colectorului (CititorCdp.deschide_grup: titlul unic + id-ul in stocare, cautarea in bara laterala, antetul, „Info grup” tinut deschis).
#      Doua conversatii cu acelasi nume / alt tip / alt id decat cel tinut minte = refuz (nimic citit, nimic scris): arhiva veche apasa PRIMUL rezultat al
#      cautarii si putea citi alt grup (ABORT_WRONG_CHAT / ABORT_NOT_FOUND in fisierele din 06-10.12, acelasi mesaj din 07.12 in toate zilele 15-19.12);
#   2. pozitionarea: conversatia e adusa la mesajele RECENTE (derulata la capat, capatul reverificat dupa citire) si citita INAPOI pana la marcajul grupului
#      (id-ul ultimului mesaj arhivat; sau un mesaj mai vechi decat el; sau inceputul conversatiei) — fereastra creste 60 -> 180 -> 500 de mesaje;
#      marcajul neatins nici la 500 = GOL tinut minte in stare si scris ca avertisment in fisierele zilelor atinse (nu se pierde tacit);
#   3. deduplicarea: cheia unui mesaj = id-ul lui WhatsApp (data-id); o cheie deja arhivata nu se mai scrie (doua mesaje identice „Nu!” de la acelasi om in
#      acelasi minut sunt DOUA mesaje: ora + autor + text nu e identitate); fiecare mesaj intra in fisierul ZILEI LUI calendaristice, Europe/Bucharest;
#   4. starea grupului (<stare>\<grup>.json: marcajul, mesajele ultimelor PASTREAZA_ZILE zile, golurile) se scrie ATOMIC (fisier temporar + fsync +
#      os.replace), apoi fisierele zilelor din fereastra acoperita se REGENEREAZA din stare (scrise doar daca s-au schimbat): o cadere intre cele doua se
#      repara la rularea urmatoare; zilele ratate (sarcina oprita, tab ocupat) se recupereaza din marcaj, nu raman goale.
# Tab-ul: lacatul wa_jurnal.LacatTab („wa_arhiva”); ocupat = se reincearca la PAS_TAB_S, cel mult --asteptare-tab secunde (fara sa atinga lacatul altuia,
# fara sa opreasca vreun proces); lucrul manual (.wa_manual proaspat) = tot ocupat, iar intre grupuri opreste arhiva (grupurile ramase se reiau).
# Noaptea (22:00-07:00 ora Romaniei) nu porneste si nu deschide alt grup.
# Raportul rularii: o linie JSON pe grup la iesire (DOAR numaratori si coduri: o preia jurnalul lansatorului) + <stare>\jurnal_arhiva_AAAALL.log (titlul grupului,
# numaratorile, codul erorii; niciodata textul mesajelor).
# Codul de iesire: 0 = toate grupurile citite complet; 4 = toate citite, cel putin unul cu gol / mesaje necitite complet; 1 = cel putin un grup esuat;
# 2 = configurare; 5 = oprita la lucrul manual / la ora de noapte (grupurile ramase se reiau); 6 = tab-ul ocupat pana la termen (nimic citit); 7 = noapte;
# 8 = alta rulare a arhivei tine dosarul de stare (nimic citit, nimic scris).
import os, re, sys, json, time, argparse, datetime
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import wa_jurnal as J
import wa_colector as C
from wa_lista_propunere import conversatii as _conversatii_stocare, Ilizibil as _StocareIlizibila

VERSIUNE_STARE = 1
CONT = "asistent"
UNEALTA = "wa_arhiva"
N_INITIAL, N_MAX = 60, 500                 # fereastra citirii: 60 -> 180 -> 500 de mesaje, pana la marcaj
PASTREAZA_ZILE = 14                        # mesajele tinute in stare (zilele regenerate la fiecare rulare)
PRIMA_ACOPERIRE_ZILE = 3                   # prima rulare a unui grup (fara stare): azi si 2 zile in urma
PASTREAZA_FISIERE_ZILE = 90                # fisierele de iesire mai vechi se sterg (ca la arhiva veche: find -mtime +90)
ASTEPTARE_TAB_S, PAS_TAB_S = 300, 20
AUTOR_PROPRIU = "Miloi"                    # mesajele trimise de pe contul asistentului (asa apareau si in arhiva veche)
ETICHETE_MEDIA = {"poza": "[poză]", "document": "[document]", "vocal": "[vocal]", "video": "[video]", "sticker": "[sticker]", "altul": "[afișare unică]"}
RE_ZI = re.compile(r"^\d{4}-\d{2}-\d{2}$")
RE_ISO = re.compile(r"^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,6})?Z$")
BOM = chr(0xFEFF)


# ----------------------------------------------------------------------------------------------------------------------- logica pura (testabila)
def comprima(s):
    """Textul fara marcajele invizibile de directie, cu spatiile comprimate (lista e scrisa de mana; WhatsApp poate avea doua spatii in nume, NBSP in title /
    antet). ACEEASI regula ca deschiderea grupului din colector (C.titlu_comparabil, 24.12.2026; egala cu vechiul " ".join(fara_marcaje(s).split()))."""
    return C.titlu_comparabil(s)


def slug(titlu):
    """Partea de nume a fisierului, ACEEASI ca la arhiva veche (`echo "$g" | tr -c 'A-Za-z0-9' '_'`): fiecare octet UTF-8 in afara A-Z a-z 0-9 -> „_”,
    plus „_” de la linia noua adaugata de echo."""
    return "".join(chr(b) if (48 <= b <= 57 or 65 <= b <= 90 or 97 <= b <= 122) else "_" for b in titlu.encode("utf-8")) + "_"


def nume_fisier(zi, titlu):
    return f"{zi.isoformat()}_{slug(titlu)}.txt"


def titluri_din_lista(text):
    """Titlurile din lista grupurilor: un titlu pe rand (BOM / CR / spatiile de la capete scoase, randurile goale si cele cu „#” sarite), in ordine. Doua
    titluri care dau acelasi nume de fisier sau acelasi titlu comprimat = ValueError (doua grupuri ar scrie in acelasi fisier)."""
    if not isinstance(text, str): raise ValueError("lista grupurilor ilizibila")
    out, nume, comp = [], set(), set()
    for linie in text.replace(BOM, "").splitlines():
        t = linie.strip(" \t\r")
        if not t or t.startswith("#"): continue
        if any(ord(ch) < 32 or ord(ch) == 127 for ch in t): raise ValueError("lista grupurilor: caracter de control intr-un titlu")
        if slug(t) in nume or comprima(t) in comp: raise ValueError(f"lista grupurilor: titlul de pe pozitia {len(out) + 1} se suprapune cu altul")
        nume.add(slug(t)); comp.add(comprima(t)); out.append(t)
    return out


def rezolva_grup(stocare, titlu):
    """(id, numele exact, None) sau (None, None, motiv): in stocarea WhatsApp Web EXACT o conversatie are un nume egal cu titlul din lista (comparat cu
    `comprima`) si ea e un GRUP cu id valid (cifre@g.us). Zero / mai multe conversatii (doua grupuri cu acelasi nume nu se pot deosebi in DOM) / alt tip =
    refuz. Numele EXACT (din stocare) e cel cautat apoi in bara laterala si verificat in antet (pe titlu_comparabil). Formele aceluiasi grup (ex. chat.name cu
    doua spatii si gm.subject cu doua NBSP; jak #1503 r1 P2-3) au toate acelasi `comprima` (o singura identitate) -> se alege DETERMINIST forma cu cele mai
    putine spatii ne-ASCII, apoi cea mai mica lexicografic (textul scris in caseta de cautare)."""
    t = comprima(titlu)
    if not t: return None, None, "titlu gol"
    try: conv = _conversatii_stocare(stocare)
    except _StocareIlizibila as e: return None, None, f"stocarea ilizibila ({str(e)[:80]})"
    cand = []
    for c in conv:
        nume = sorted({C.fara_marcaje(x) for x in c.get("nume") or () if isinstance(x, str) and comprima(x) == t})
        if nume: cand.append((c, nume))
    if not cand: return None, None, "titlul nu apare in stocare"
    if len(cand) > 1: return None, None, f"titlul apare la {len(cand)} conversatii"
    c, nume = cand[0]
    if c.get("tip") != "grup" or not (isinstance(c.get("id"), str) and C.RE_GRUP_JID.match(c["id"])): return None, None, "conversatia cu acest titlu nu e un grup"
    return c["id"], min(nume, key=lambda x: (sum(1 for ch in x if ch != " " and ch.isspace()), x)), None


def moment(iso):
    return datetime.datetime.fromisoformat(iso.replace("Z", "+00:00"))


def zi_ro(m):
    """Ziua calendaristica Europe/Bucharest a unui moment aware (fara tzdata: regula UE din wa_jurnal)."""
    return J.ora_locala(m).date()


def inceput_zi(z):
    """Momentul aware al orei 00:00 ora Romaniei din ziua z (miezul noptii exista mereu: trecerile de ora sunt la 03:00 / 04:00)."""
    return J.moment_local_spre_aware(datetime.datetime(z.year, z.month, z.day))


def stare_noua(titlu, de_la):
    return {"versiune": VERSIUNE_STARE, "titlu": titlu, "jid": None, "acoperit_de_la": de_la.isoformat(), "reper_cheie": None, "reper_ora": None, "seq": 0,
            "mesaje": {}, "goluri": [], "ultima_rulare": None, "ultima_reusita": None}


def _iso_sau_none(v):
    return v is None or (isinstance(v, str) and bool(RE_ISO.match(v)))


def valideaza_stare(d, titlu):
    """Starea citita de pe disc, verificata pe forma (ValueError la orice abatere: o stare stricata NU se suprascrie, verificare umana)."""
    if not isinstance(d, dict) or d.get("versiune") != VERSIUNE_STARE: raise ValueError("versiune / forma necunoscuta")
    if d.get("titlu") != titlu: raise ValueError("starea e a altui titlu")
    if not (d.get("jid") is None or (isinstance(d["jid"], str) and C.RE_GRUP_JID.match(d["jid"]))): raise ValueError("id de grup invalid")
    if not (isinstance(d.get("acoperit_de_la"), str) and RE_ZI.match(d["acoperit_de_la"])): raise ValueError("acoperit_de_la invalid")
    datetime.date.fromisoformat(d["acoperit_de_la"])
    if not (d.get("reper_cheie") is None or (isinstance(d["reper_cheie"], str) and C.RE_ID_MESAJ.match(d["reper_cheie"]))): raise ValueError("marcaj invalid")
    if not _iso_sau_none(d.get("reper_ora")) or (d.get("reper_cheie") is None) != (d.get("reper_ora") is None): raise ValueError("ora marcajului invalida")
    if not (isinstance(d.get("seq"), int) and not isinstance(d["seq"], bool) and d["seq"] >= 0): raise ValueError("seq invalid")
    if not isinstance(d.get("mesaje"), dict) or not isinstance(d.get("goluri"), list): raise ValueError("mesaje / goluri invalide")
    for k, m in d["mesaje"].items():
        if not (C.RE_ID_MESAJ.match(k) and isinstance(m, dict) and isinstance(m.get("ora"), str) and RE_ISO.match(m["ora"])
                and isinstance(m.get("seq"), int) and m.get("directie") in ("primit", "trimis") and m.get("tip") in J.TIPURI
                and isinstance(m.get("text"), str) and isinstance(m.get("atasament"), str)
                and all(m.get(x) is None or isinstance(m.get(x), str) for x in ("autor_nume", "autor_numar"))
                and m.get("trunchiat", False) in (True, False)): raise ValueError("mesaj invalid in stare")
    for g in d["goluri"]:
        if not (isinstance(g, dict) and isinstance(g.get("de_la"), str) and RE_ISO.match(g["de_la"]) and isinstance(g.get("pana_la"), str)
                and RE_ISO.match(g["pana_la"]) and isinstance(g.get("motiv"), str) and g.get("tip", "gol") in ("gol", "incomplet")):
            raise ValueError("gol invalid in stare")
    for x in ("ultima_rulare", "ultima_reusita"):
        if not _iso_sau_none(d.get(x)): raise ValueError(f"{x} invalid")
    return d


def citeste_stare(cale, titlu):
    """None = nu exista (prima rulare); dict = starea valida; ValueError = ilizibila / stricata (nu se suprascrie)."""
    try:
        with open(cale, encoding="utf-8") as f: d = json.load(f)
    except FileNotFoundError:
        return None
    except (OSError, ValueError) as e:
        raise ValueError(f"starea ilizibila ({type(e).__name__})") from None
    return valideaza_stare(d, titlu)


def scrie_atomic(cale, date):
    """Scrie octetii complet intr-un fisier temporar din acelasi dosar, fsync, apoi os.replace (atomic): cititorul vede fie vechiul, fie noul continut."""
    tmp = f"{cale}.{os.getpid()}.{os.urandom(4).hex()}.tmp"
    try:
        with open(tmp, "wb") as f:
            f.write(date); f.flush(); os.fsync(f.fileno())
        os.replace(tmp, cale)
    finally:
        if os.path.exists(tmp):
            try: os.unlink(tmp)
            except OSError: pass


def marcaj_atins(stare, chei_citite, lot, inceput):
    """Citirea a ajuns INAPOI pana la marcaj: inceputul conversatiei confirmat; sau id-ul marcajului e printre cheile citite; sau s-a citit un mesaj mai vechi
    decat marcajul (marcajul sters intre timp) — fara marcaj (prima rulare): un mesaj mai vechi decat inceputul zilei acoperit_de_la."""
    if inceput: return True
    if stare["reper_cheie"]:
        if stare["reper_cheie"] in chei_citite: return True
        prag = moment(stare["reper_ora"])
    else:
        prag = inceput_zi(datetime.date.fromisoformat(stare["acoperit_de_la"]))
    return any(moment(m["ora_mesaj"]) < prag for m in lot if isinstance(m.get("ora_mesaj"), str))


def chei_trunchiate(inst, titlu):
    """Cheile pe care clasificatorul colectorului le-a TRUNCHIAT (text peste LIMITA_TEXT / atasament peste LIMITA_ATASAMENT) in orice captura confirmata."""
    tc = C.fara_marcaje(titlu); out = set()
    for s in inst:
        if not C.instantaneu_confirmat(s, tc, None, grup=True): continue
        for r in s["randuri"]:
            _cat, m, semne, k = C.clasifica_rand(r, tc, grup=True)
            if k and m is not None and semne.get("trunchiat"): out.add(k)
    return out


def imbina(stare, lot, trunchiate=frozenset()):
    """Adauga in stare mesajele NOI din lot (in ordinea lotului = cronologica): cheia = id-ul mesajului; o cheie deja tinuta NU se rescrie (dedup); doar
    mesajele din zilele >= acoperit_de_la (ziua = ora Romaniei a mesajului). Un mesaj din `trunchiate` e marcat „trunchiat” (fisierul il arata). Intoarce
    (noi, zilele lor)."""
    de_la = datetime.date.fromisoformat(stare["acoperit_de_la"])
    noi, zile = 0, set()
    for m in lot:
        k, ora = m.get("cheie_sursa"), m.get("ora_mesaj")
        if not (isinstance(k, str) and C.RE_ID_MESAJ.match(k) and isinstance(ora, str)): continue
        z = zi_ro(moment(ora))
        if z < de_la or k in stare["mesaje"]: continue
        stare["seq"] += 1
        stare["mesaje"][k] = {"ora": J.iso(moment(ora)), "seq": stare["seq"], "directie": m["directie"], "tip": m["tip"], "text": m.get("text") or "",
                              "atasament": m.get("atasament_ref") or "", "autor_nume": m.get("autor_nume"), "autor_numar": m.get("autor_numar")}
        if k in trunchiate: stare["mesaje"][k]["trunchiat"] = True
        noi += 1; zile.add(z)
    return noi, zile


def muta_reperul(stare):
    """Marcajul = cel mai nou mesaj tinut (ora, apoi ordinea de citire); fara mesaje noi ramane cel vechi (un grup linistit pastreaza marcajul si dupa ce
    mesajul lui iese din fereastra de PASTREAZA_ZILE)."""
    if not stare["mesaje"]: return
    k, m = max(stare["mesaje"].items(), key=lambda x: (moment(x[1]["ora"]), x[1]["seq"]))
    if stare["reper_ora"] is None or (moment(m["ora"]), k) >= (moment(stare["reper_ora"]), stare["reper_cheie"] or ""):
        stare["reper_cheie"], stare["reper_ora"] = k, m["ora"]


def necitite_noi(inst, titlu, lot, reper_cheie):
    """Mesajele din fereastra citita care NU au ajuns in lot (fara ora dedusa, restranse neextinse, directie incerta, conflicte, schelete nerezolvate ...) si nu
    sunt randuri de sistem (anunturi, mesaje sterse): pe ordinea imbinata (fara marginea dinaintea primei chei incarcate), DOAR dupa marcajul vechi (zona
    veche a fost semnalata la rularea ei). Intoarce [(cheie, ora mesajului persistat dinainte | None, ora celui de dupa | None)]: intervalul in care lipseste
    (jak r1 P1-2: semnalarea trebuie sa ramana in fisierele zilelor, nu doar in jurnalul rularii)."""
    tc = C.fara_marcaje(titlu)
    sistem = set()
    for s in inst:
        if not C.instantaneu_confirmat(s, tc, None, grup=True): continue
        for r in s["randuri"]:
            k = C.cheie_rand(r)
            if k and ((isinstance(r, dict) and r.get("sistem") is True) or C.clasifica_rand(r, tc, grup=True)[0] == "nemesaj"): sistem.add(k)
    ordine = C.ordine_imbinata(inst)
    prima, _ = C.chei_nerezolvate(ordine, C.chei_incarcate(inst))
    ordine = ordine[prima:]
    ore = {m["cheie_sursa"]: m["ora_mesaj"] for m in lot if isinstance(m.get("ora_mesaj"), str)}
    start = ordine.index(reper_cheie) + 1 if reper_cheie in ordine else 0
    out = []
    for i in range(start, len(ordine)):
        k = ordine[i]
        if k in ore or k in sistem: continue
        inainte = next((ore[ordine[j]] for j in range(i - 1, -1, -1) if ordine[j] in ore), None)
        dupa = next((ore[ordine[j]] for j in range(i + 1, len(ordine)) if ordine[j] in ore), None)
        out.append((k, inainte, dupa))
    return out


def taie_vechi(stare, azi):
    """Pastreaza in stare doar ultimele PASTREAZA_ZILE zile (mesaje, goluri); acoperit_de_la nu coboara niciodata sub fereastra."""
    lim = azi - datetime.timedelta(days=PASTREAZA_ZILE - 1)
    if datetime.date.fromisoformat(stare["acoperit_de_la"]) < lim: stare["acoperit_de_la"] = lim.isoformat()
    stare["mesaje"] = {k: m for k, m in stare["mesaje"].items() if zi_ro(moment(m["ora"])) >= lim}
    stare["goluri"] = [g for g in stare["goluri"] if zi_ro(moment(g["pana_la"])) >= lim]


def _ora_ro(iso, fmt="%d.%m.%Y %H:%M"):
    return J.ora_locala(moment(iso)).strftime(fmt)


def linie_mesaj(m):
    """„[ZZ.LL.AAAA HH:MM] Autor: <media> text”; randurile urmatoare ale textului sunt INDENTATE (un text care incepe cu „[” sau „CHAT:” nu poate arata ca un
    mesaj nou sau ca un antet)."""
    if m["directie"] == "trimis": autor = AUTOR_PROPRIU
    elif m.get("autor_nume"): autor = m["autor_nume"]
    elif m.get("autor_numar"): autor = "+" + m["autor_numar"]
    else: autor = "(autor necunoscut)"
    media = ""
    if m["tip"] == "document": media = f"[document: {m['atasament']}]" if m["atasament"] else ETICHETE_MEDIA["document"]
    elif m["tip"] in ETICHETE_MEDIA: media = ETICHETE_MEDIA[m["tip"]]
    corp = " ".join(x for x in (media, m["text"].replace("\r", ""), "[TRUNCHIAT: mesajul original e mai lung]" if m.get("trunchiat") else "") if x)
    linii = corp.split("\n")
    return "\n".join([f"[{_ora_ro(m['ora'])}] {autor}: {linii[0]}".rstrip()] + ["    " + l for l in linii[1:]])


def randeaza_zi(stare, zi, titlu):
    """Continutul fisierului unei zile, DETERMINIST din stare (aceeasi stare = aceiasi octeti): antetul, avertismentele golurilor care ating ziua, mesajele
    zilei in ordine (ora, ordinea citirii) si linia de final cu numarul lor (0 mesaje = zi citita fara mesaje, nu zi lipsa). Ziua ultimei citiri reusite
    spune pana la ce ora a fost citita (mesajele de dupa intra la rularea urmatoare); zilele dinainte sunt citite intregi (sau au avertismentul golului)."""
    a, b = inceput_zi(zi), inceput_zi(zi + datetime.timedelta(days=1))
    msg = sorted((m for m in stare["mesaje"].values() if a <= moment(m["ora"]) < b), key=lambda m: (moment(m["ora"]), m["seq"]))
    linii = [f"CHAT: {titlu}"]
    for g in stare["goluri"]:
        if moment(g["de_la"]) < b and moment(g["pana_la"]) >= a:
            if g.get("tip") == "incomplet":
                linii.append(f"-- ATENTIE: intre {_ora_ro(g['de_la'])} si {_ora_ro(g['pana_la'])} {g['motiv']}; ziua poate fi incompleta")
            else:
                linii.append(f"-- ATENTIE: mesajele dintre {_ora_ro(g['de_la'])} si {_ora_ro(g['pana_la'])} nu au putut fi citite ({g['motiv']}); ziua poate fi incompleta")
    linii += [linie_mesaj(m) for m in msg]
    ultima = stare.get("ultima_reusita")
    pana = f"citit pana la {_ora_ro(ultima, '%H:%M')}" if ultima and zi_ro(moment(ultima)) == zi else "ziua intreaga"
    linii.append(f"CITIT_OK ({len(msg)} mesaje; {pana})")
    return "\n".join(linii) + "\n"


def scrie_zilele(stare, iesire, titlu, azi):
    """Regenereaza fisierele zilelor acoperit_de_la .. ziua ultimei citiri REUSITE (cel mult azi) din stare; scrie DOAR cele care difera (atomic). Un grup
    care n-a fost citit azi NU primeste fisierul de azi (ar arata ca o zi citita fara mesaje). Intoarce numarul fisierelor scrise."""
    if not stare.get("ultima_reusita"): return 0
    z = datetime.date.fromisoformat(stare["acoperit_de_la"]); scrise = 0
    capat = min(azi, zi_ro(moment(stare["ultima_reusita"])))
    while z <= capat:
        cale = os.path.join(iesire, nume_fisier(z, titlu)); date = randeaza_zi(stare, z, titlu).encode("utf-8")
        try:
            with open(cale, "rb") as f: vechi = f.read()
        except FileNotFoundError:
            vechi = None
        if vechi != date: scrie_atomic(cale, date); scrise += 1
        z += datetime.timedelta(days=1)
    return scrise


def fisiere_expirate(nume, titluri, azi, zile=PASTREAZA_FISIERE_ZILE):
    """Din numele unui dosar: fisierele DOAR ale grupurilor din lista (AAAA-LL-ZZ_<slug>.txt, data din nume) mai vechi de `zile` zile."""
    slugs = {slug(t) for t in titluri}; out = []
    for n in nume:
        m = re.fullmatch(r"(\d{4}-\d{2}-\d{2})_(.+)\.txt", n)
        if not m or m.group(2) not in slugs: continue
        try: z = datetime.date.fromisoformat(m.group(1))
        except ValueError: continue
        if (azi - z).days > zile: out.append(n)
    return sorted(out)


def ia_tabul(intra, asteptare_s, pas_s, ceas, dormi, log, manual=None):
    """Lacatul tab-ului cu reincercare: intra() = CititorCdp.__enter__ (ia lacatul O_EXCL, apoi se conecteaza). RuntimeError „TAB_OCUPAT…” = ocupat de alta
    unealta: se reincearca la pas_s secunde, cel mult asteptare_s (lacatul altuia nu se atinge, niciun proces nu se opreste); lucrul manual activ (manual())
    = tot ocupat, fara sa se ia lacatul. Orice alta eroare se propaga. Cel mult asteptare_s // pas_s + 1 incercari (si cu un ceas care nu avanseaza).
    Intoarce (luat, incercari)."""
    t0, incercari, maxim = ceas(), 0, asteptare_s // max(1, pas_s) + 1
    while True:
        incercari += 1
        motiv = None
        if manual is not None and manual(): motiv = "lucru manual"
        else:
            try:
                intra(); return True, incercari
            except RuntimeError as e:
                if not str(e).startswith("TAB_OCUPAT"): raise
                motiv = "tab ocupat"
        # log primeste OBIECTE (afis le serializeaza o singura data; jak r1 P2-3)
        if incercari >= maxim or ceas() - t0 + pas_s > asteptare_s:
            log({"tab": "TAB_OCUPAT", "incercari": incercari, "asteptat_s": int(ceas() - t0)}); return False, incercari
        if incercari == 1 or incercari % 3 == 0: log({"tab": "ASTEPT", "motiv": "MANUAL" if motiv == "lucru manual" else "OCUPAT", "incercari": incercari})
        dormi(pas_s)


def cod_iesire(rezultate, tab_luat=True, oprit=False):
    if not tab_luat: return 6
    if any(r.get("eroare") for r in rezultate): return 1
    if oprit: return 5
    if any(r.get("gol") or r.get("lipsa") or r.get("necitite") or r.get("trunchiate") for r in rezultate): return 4
    return 0


# ----------------------------------------------------------------------------------------------------------------------- un grup
def arhiveaza_grup(cititor, titlu, stare_dir, iesire, acum, de_la_initial=None, log=print):
    """Un grup: identitate -> citire pana la marcaj -> imbinare (dedup pe id, ziua Romaniei) -> stare (atomic) -> fisierele zilelor. Intoarce rezumatul (fara
    texte de mesaje): ok, noi, citite, lipsa (randuri citite dar necitibile complet: ore nededuse, extinderi esuate, conflicte ...), gol, incomplet, zile_scrise,
    n (fereastra finala), eroare (COD: detalii)."""
    rez = {"titlu": titlu, "ok": False, "noi": 0, "citite": 0, "lipsa": 0, "necitite": 0, "trunchiate": 0, "gol": False, "incomplet": False, "zile_scrise": 0, "n": 0}
    cale = os.path.join(stare_dir, slug(titlu) + ".json")
    try: stare = citeste_stare(cale, titlu)
    except ValueError as e:
        rez["eroare"] = f"STARE_ILIZIBILA: {str(e)[:120]} (verificare umana; nimic suprascris)"; return rez
    azi = zi_ro(acum)
    if stare is None: stare = stare_noua(titlu, de_la_initial or azi - datetime.timedelta(days=PRIMA_ACOPERIRE_ZILE - 1))
    try:
        jid, nume, motiv = rezolva_grup(cititor.stocare(), titlu)
        if jid is None:
            rez["eroare"] = f"IDENTITATE: {motiv}; nimic citit"; return rez
        if stare["jid"] is not None and stare["jid"] != jid:
            rez["eroare"] = "GRUP_SCHIMBAT: titlul arata acum alt grup decat cel arhivat pana acum (verificare umana); nimic citit"; return rez
        titlu_wa = cititor.deschide_grup(CONT, nume, jid)
    except Exception as e:
        rez["eroare"] = f"DESCHIDERE: {type(e).__name__}: {str(e)[:120]}"; return rez
    if getattr(cititor, "grup_verificat", False) is not True or not isinstance(titlu_wa, str) or not C.fara_marcaje(titlu_wa):
        rez["eroare"] = "IDENTITATE: grupul nu e verificat (titlu exact / stocare / Info grup); nimic citit"; return rez
    inst, motive, n = [], [], N_INITIAL
    try:
        while True:
            c = C.normalizeaza_citire(cititor.mesaje(n))
            inst += c["instantanee"]
            if c["motiv"]: motive.append(c["motiv"])
            p = C.planifica(inst, stare["reper_cheie"], titlu_wa, acum, None, grup=True)
            if p["numar"]["straina"] or p["numar"]["antet_nepotrivit"]:
                rez["eroare"] = f"IDENTITATE: {p['numar']['antet_nepotrivit']} capturi fara grupul confirmat; nimic scris"; return rez
            chei = set(C.ordine_imbinata(inst))
            inceput = any(C.este_inceput_conversatie(s["randuri"]) for s in inst)
            atins = marcaj_atins(stare, chei, p["lot"], inceput)
            # jak r1 P1-1: o captura fara cheie comuna (discontinua) iese din ordine; inceputul / marcajul vazut DOAR in ea nu dovedeste continuitatea
            if p["numar"]["discontinuu"]: atins = False
            # fereastra mai mare DOAR daca citirea s-a oprit la n mesaje (o citire incompleta — limita derularii, inceput neconfirmat — nu creste cu n)
            if atins or c["incomplet"] or n >= N_MAX: break
            n = min(N_MAX, n * 3)
    except Exception as e:
        rez["eroare"] = f"CITIRE: {type(e).__name__}: {str(e)[:120]}"; return rez
    # incomplet = diagnostic (motivele derularii); ce conteaza pentru fisiere e golul (marcaj neatins) si lipsa (randuri citite dar necitibile complet)
    rez["n"] = n; rez["citite"] = p["citite"]; rez["lipsa"] = C.lipsa_din(p["numar"]); rez["incomplet"] = bool(motive)
    lot = p["lot"]
    # jak r1 P1-2: mesajele necitibile din zona noua (dupa marcajul vechi) raman semnalate DURABIL in stare -> avertisment in fisierele zilelor lor
    lipsa_noi = necitite_noi(inst, titlu_wa, lot, stare["reper_cheie"])
    rez["necitite"] = len(lipsa_noi)
    # jak r2 P1-2: mesajele pastrate TRUNCHIAT (text / nume de atasament peste limita clasificatorului) sunt marcate pe mesaj, durabil (fisierul le arata)
    trunchiate, existente = chei_trunchiate(inst, titlu_wa), set(stare["mesaje"])
    noi, _zile = imbina(stare, lot, trunchiate)
    rez["trunchiate"] = sum(1 for k in trunchiate if k in stare["mesaje"] and k not in existente)     # doar cele arhivate ACUM (cod 4)
    if lipsa_noi:
        jos = stare["reper_ora"] or J.iso(inceput_zi(datetime.date.fromisoformat(stare["acoperit_de_la"])))
        de_la = min((x or jos for _k, x, _y in lipsa_noi), key=moment)
        pana_la = max((y or J.iso(acum) for _k, _x, y in lipsa_noi), key=moment)
        stare["goluri"].append({"de_la": de_la, "pana_la": pana_la, "tip": "incomplet",
                                "motiv": f"{len(lipsa_noi)} mesaje nu au putut fi citite complet (fara ora / restranse / directie incerta / conflict)"})
    if not atins:
        vechi = [moment(m["ora_mesaj"]) for m in lot if isinstance(m.get("ora_mesaj"), str)]
        de_la = stare["reper_ora"] or J.iso(inceput_zi(datetime.date.fromisoformat(stare["acoperit_de_la"])))
        pana_la = J.iso(min(vechi)) if vechi else J.iso(acum)
        # jak r2 P1-1: o captura rupta (spre trecut SAU spre prezent: CAPAT_MUTAT) poate ascunde mesaje oriunde dupa marcaj -> golul acopera tot pana acum;
        # la fel daca intervalul ar iesi inversat (marcajul e in partea citita, dar continuitatea nu e dovedita)
        if p["numar"]["discontinuu"] or moment(pana_la) <= moment(de_la): pana_la = J.iso(acum)
        if moment(pana_la) > moment(de_la):
            stare["goluri"].append({"de_la": de_la, "pana_la": pana_la, "motiv": ", ".join(motive) or f"marcajul nu e in ultimele {n} mesaje"})
        rez["gol"] = True
    muta_reperul(stare)
    stare["jid"] = jid; stare["ultima_rulare"] = J.iso(acum); stare["ultima_reusita"] = J.iso(acum)
    taie_vechi(stare, azi)
    try:
        # starea INTAI (atomic), apoi fisierele (regenerate din stare: o cadere intre ele se repara la rularea urmatoare)
        scrie_atomic(cale, json.dumps(stare, ensure_ascii=False, sort_keys=True).encode("utf-8"))
        rez["zile_scrise"] = scrie_zilele(stare, iesire, titlu, azi)
    except OSError as e:
        rez["eroare"] = f"SCRIERE: {type(e).__name__}"; return rez
    rez.update({"ok": True, "noi": noi})
    return rez


CHEI_SONDA = ("nemesaj", "nerecunoscut", "fara_ora", "cheie_invalida", "directie_incerta", "restrans", "ore_nededuse", "nerezolvate", "conflicte",
              "autor_necunoscut")


def sondeaza_grup(cititor, titlu, acum):
    """--sonda (prima trecere, cu omul de fata): identitatea si O citire de N_INITIAL mesaje, FARA stare si fara fisiere: ce ar vedea arhiva (numaratorile
    clasificarii, ora celui mai nou mesaj citit, inceputul conversatiei vazut). Nimic scris pe disc."""
    rez = {"titlu": titlu, "ok": False}
    try:
        jid, nume, motiv = rezolva_grup(cititor.stocare(), titlu)
        if jid is None:
            rez["eroare"] = f"IDENTITATE: {motiv}"; return rez
        t = cititor.deschide_grup(CONT, nume, jid)
        if getattr(cititor, "grup_verificat", False) is not True:
            rez["eroare"] = "IDENTITATE: grupul nu e verificat (titlu exact / stocare / Info grup)"; return rez
        c = C.normalizeaza_citire(cititor.mesaje(N_INITIAL))
        p = C.planifica(c["instantanee"], None, t, acum, None, grup=True)
    except Exception as e:
        rez["eroare"] = f"SONDA: {type(e).__name__}: {str(e)[:120]}"; return rez
    nr, lot = p["numar"], p["lot"]
    if nr["straina"] or nr["antet_nepotrivit"]:
        rez["eroare"] = f"IDENTITATE: {nr['antet_nepotrivit']} capturi fara grupul confirmat"; return rez
    rez.update({"ok": True, "citite": p["citite"], "mesaje": len(lot), "lipsa": C.lipsa_din(nr), "incomplet": c["incomplet"],
                "inceput_vazut": any(C.este_inceput_conversatie(s["randuri"]) for s in c["instantanee"]),
                "ultimul": _ora_ro(lot[-1]["ora_mesaj"]) if lot else None, **{k: nr[k] for k in CHEI_SONDA}})
    return rez


def regenereaza(titlu, stare_dir, iesire, azi):
    """Fisierele zilelor unui grup refacute DOAR din stare (fara browser): grupurile sarite / amanate in aceasta rulare raman la zi. Intoarce (scrise, eroare):
    o stare ilizibila / o scriere esuata = eroare (jak r1 P2-1: un grup „sarit” cu fisierele nescrise nu poate inchide slotul ca reusit)."""
    try: stare = citeste_stare(os.path.join(stare_dir, slug(titlu) + ".json"), titlu)
    except ValueError as e: return 0, f"STARE_ILIZIBILA: {str(e)[:120]}"
    if stare is None: return 0, None
    try: return scrie_zilele(stare, iesire, titlu, azi), None
    except OSError as e: return 0, f"SCRIERE: {type(e).__name__}"


class LacatArhiva:
    """O singura rulare a arhivei pe un dosar de stare (jak r1 P1-3: o rulare care regenereaza dintr-o stare veche nu poate suprascrie fisierele scrise de alta):
    zona de un octet blocata pe <stare>\\arhiva.lock (msvcrt / fcntl, fara asteptare), eliberata de sistem si la caderea procesului."""

    def __init__(self, dosar):
        self.cale = os.path.join(dosar, "arhiva.lock"); self.f = None

    def ia(self):
        f = open(self.cale, "a+")
        try:
            f.seek(0)
            if os.name == "nt":
                import msvcrt; msvcrt.locking(f.fileno(), msvcrt.LK_NBLCK, 1)
            else:
                import fcntl; fcntl.flock(f.fileno(), fcntl.LOCK_EX | fcntl.LOCK_NB)
        except OSError:
            f.close(); return False
        self.f = f; return True

    def elibereaza(self):
        if self.f is None: return
        try:
            self.f.seek(0)
            if os.name == "nt":
                import msvcrt; msvcrt.locking(self.f.fileno(), msvcrt.LK_UNLCK, 1)
        except OSError:
            pass
        finally:
            self.f.close(); self.f = None


# ----------------------------------------------------------------------------------------------------------------------- cititorul real
class CititorArhiva(C.CititorCdp):
    """Cititorul colectorului (aceleasi verificari si aceleasi actiuni permise in pagina), cu lacatul tab-ului pe numele „wa_arhiva” si citirea stocarii
    WhatsApp Web (readonly) inaintea deschiderii, pentru id-ul grupului."""

    def __init__(self, port, dosar_lacat):
        super().__init__(port, CONT, dosar_lacat, unealta=UNEALTA)

    def stocare(self):
        self._pregateste()
        return self.page.evaluate(C._JS_STOCARE_GRUP)


def _jurnal_rulare(stare_dir, acum, rezultate, cod):
    """Raportul scurt al rularii in <stare>\\jurnal_arhiva_AAAALL.log: titlul grupului, numaratorile, codul erorii (fara textul mesajelor)."""
    try:
        loc = J.ora_locala(acum)
        with open(os.path.join(stare_dir, loc.strftime("jurnal_arhiva_%Y%m.log")), "a", encoding="utf-8") as f:
            for r in rezultate:
                stare_r = (r["eroare"].split(":", 1)[0] if r.get("eroare") else "AMANAT" if r.get("amanat") else "SARIT" if r.get("sarit") else
                           "GOL" if r.get("gol") else "OK")
                f.write(f"{loc:%Y-%m-%d %H:%M} | {r['titlu']} | noi {r.get('noi', 0)} | citite {r.get('citite', 0)} | lipsa {r.get('lipsa', 0)} | "
                        f"zile scrise {r.get('zile_scrise', 0)} | {stare_r}\n")
            f.write(f"{loc:%Y-%m-%d %H:%M} | RULARE | cod {cod}\n")
    except OSError:
        pass


def main(argv=None, ceas=None, dormi=time.sleep, fabrica_cititor=None):
    """ceas / dormi / fabrica_cititor: doar pentru teste."""
    ap = argparse.ArgumentParser(prog="wa_arhiva_grupuri", description="Arhiva grupurilor WhatsApp observate (fisiere pe zi)")
    ap.add_argument("--grupuri", required=True); ap.add_argument("--iesire", required=True); ap.add_argument("--stare", required=True)
    ap.add_argument("--slot"); ap.add_argument("--de-la"); ap.add_argument("--asteptare-tab", type=int, default=ASTEPTARE_TAB_S)
    ap.add_argument("--sonda", action="store_true", help="doar identitatea + o citire pe fiecare grup; nimic scris (prima trecere, cu omul de fata)")
    a = ap.parse_args(argv)
    ceas = ceas or (lambda: datetime.datetime.now(J.UTC))
    afis = lambda o: print(json.dumps(o, ensure_ascii=False), flush=True)
    acum = ceas()
    if J.e_noapte(acum): afis({"cod": "NOAPTE"}); return 7
    try:
        with open(a.grupuri, encoding="utf-8") as f: titluri = titluri_din_lista(f.read())
        if not titluri: raise ValueError("lista grupurilor e goala")
        azi = zi_ro(acum)
        de_la = None
        if a.de_la:
            if not RE_ZI.match(a.de_la): raise ValueError("--de-la = AAAA-LL-ZZ")
            de_la = datetime.date.fromisoformat(a.de_la)
            if not (azi - datetime.timedelta(days=PASTREAZA_ZILE - 1) <= de_la <= azi): raise ValueError(f"--de-la intre azi si {PASTREAZA_ZILE - 1} zile in urma")
        if a.slot is not None and not RE_ISO.match(a.slot): raise ValueError("--slot = ISO UTC")
        if not 0 <= a.asteptare_tab <= 1800: raise ValueError("--asteptare-tab intre 0 si 1800")
        if not a.sonda: os.makedirs(a.iesire, exist_ok=True); os.makedirs(a.stare, exist_ok=True)
        port, dosar_lacat = os.environ.get("WA_CDP_ASISTENT", "").strip(), os.environ.get("WA_LACAT_TAB_DIR", "").strip()
        if not dosar_lacat: raise ValueError("WA_LACAT_TAB_DIR lipseste (exclusivitatea tab-ului e obligatorie)")
        cititor = (fabrica_cititor or (lambda: CititorArhiva(port, dosar_lacat)))()
    except (OSError, ValueError) as e:
        afis({"cod": "CONFIGURARE", "mesaj": str(e)[:200]}); return 2
    manual_f = os.environ.get("WA_MANUAL_FISIER", "").strip()
    manual = (lambda: C.manual_activ(manual_f, time.time())[0]) if manual_f else None
    ceas_s = lambda: ceas().timestamp()
    if a.sonda:
        # prima trecere, cu omul de fata: identitatea + o citire pe fiecare grup; pe ecran titlul si numaratorile; nimic scris pe disc
        luat, _inc = ia_tabul(cititor.__enter__, a.asteptare_tab, PAS_TAB_S, ceas_s, dormi, afis, manual)
        if not luat: return 6
        rez, oprita = [], False
        try:
            for i, t in enumerate(titluri):
                # jak r1 P2-4: si sonda cedeaza intre grupuri lucrului manual / orei 22:00
                try: oprita = (manual is not None and bool(manual())) or J.e_noapte(ceas())
                except Exception: oprita = True
                if oprita:
                    afis({"titlu": t, "grup_nr": i, "ok": False, "amanat": True}); break
                try: r = sondeaza_grup(cititor, t, ceas())
                finally:
                    try: cititor.termina()
                    except Exception: pass
                r["grup_nr"] = i; rez.append(r); afis(r)
        finally:
            try: cititor.__exit__(None, None, None)
            except Exception: pass
        return 1 if any(not r.get("ok") for r in rez) else (5 if oprita else 0)
    # o singura rulare a arhivei pe dosarul de stare, pe TOATA durata (citire, stare, regenerare); ocupat = cod 8, nimic scris (jak r1 P1-3)
    lacat_arhiva = LacatArhiva(a.stare)
    try: luat_arhiva = lacat_arhiva.ia()
    except OSError: luat_arhiva = False
    if not luat_arhiva:
        afis({"cod": "ALTA_ARHIVA"}); return 8
    try:
        return _ruleaza(a, titluri, cititor, ceas, ceas_s, dormi, afis, manual, de_la, acum)
    finally:
        lacat_arhiva.elibereaza()


def _ruleaza(a, titluri, cititor, ceas, ceas_s, dormi, afis, manual, de_la, acum):
    """Corpul rularii (sub LacatArhiva): grupurile de citit, lacatul tab-ului, arhivarea pe grup, regenerarea din stare, raportul."""
    # grupurile deja arhivate in slotul curent (o reincercare a lansatorului) nu se mai deschid
    de_citit, rezultate = [], []
    for i, t in enumerate(titluri):
        try: s = citeste_stare(os.path.join(a.stare, slug(t) + ".json"), t)
        except ValueError: s = None
        if a.slot and s and s.get("ultima_reusita") and moment(s["ultima_reusita"]) >= moment(a.slot):
            rezultate.append({"titlu": t, "grup_nr": i, "ok": True, "sarit": True})
        else:
            de_citit.append((i, t))
    luat, oprit = True, False
    if de_citit:
        luat, _inc = ia_tabul(cititor.__enter__, a.asteptare_tab, PAS_TAB_S, ceas_s, dormi, afis, manual)
    if luat and de_citit:
        try:
            for i, t in de_citit:
                if not oprit:
                    try: oprit = (manual is not None and bool(manual())) or J.e_noapte(ceas())
                    except Exception: oprit = True
                if oprit:
                    rezultate.append({"titlu": t, "grup_nr": i, "ok": False, "amanat": True}); continue
                try:
                    r = arhiveaza_grup(cititor, t, a.stare, a.iesire, ceas(), de_la, log=afis)
                except Exception as e:  # plasa de siguranta: un grup nu opreste arhiva
                    r = {"titlu": t, "ok": False, "eroare": f"NEASTEPTAT: {type(e).__name__}: {str(e)[:120]}"}
                finally:
                    try: cititor.termina()
                    except Exception: pass
                r["grup_nr"] = i; rezultate.append(r)
        finally:
            try: cititor.__exit__(None, None, None)
            except Exception: pass
    elif not luat:
        rezultate += [{"titlu": t, "grup_nr": i, "ok": False, "amanat": True} for i, t in de_citit]
    # fisierele TUTUROR grupurilor refacute din stare (si ale celor sarite / amanate: ziua de azi exista si fara mesaje noi)
    azi = zi_ro(ceas())
    for r in rezultate:
        if not r.get("ok") or r.get("sarit"):
            n, err = regenereaza(r["titlu"], a.stare, a.iesire, azi)
            r["zile_scrise"] = r.get("zile_scrise", 0) + n
            if err and not r.get("eroare"): r["eroare"] = err; r["ok"] = False
    try:
        for n in fisiere_expirate(os.listdir(a.iesire), titluri, azi): os.unlink(os.path.join(a.iesire, n))
    except OSError:
        pass
    cod = cod_iesire(rezultate, luat, oprit)
    for r in sorted(rezultate, key=lambda x: x["grup_nr"]):
        afis({k: v for k, v in r.items() if k != "titlu"})
    afis({"trecere": J.iso(acum), "grupuri": len(titluri), "ok": sum(1 for r in rezultate if r.get("ok")), "noi": sum(r.get("noi", 0) for r in rezultate),
          "goluri": sum(1 for r in rezultate if r.get("gol")), "erori": sum(1 for r in rezultate if r.get("eroare")),
          "sarite": sum(1 for r in rezultate if r.get("sarit")), "amanate": sum(1 for r in rezultate if r.get("amanat")), "cod": cod})
    _jurnal_rulare(a.stare, acum, sorted(rezultate, key=lambda x: x["grup_nr"]), cod)
    return cod


if __name__ == "__main__":
    sys.exit(main())
