# Colectorul WhatsApp: proces pe server, independent de Claude, care aduce periodic in BD mesajele noi DOAR din conversatiile din lista alba
# (wa.srv_lista_alba: contactele active cu fire nedeschis-inchise), cu fereastra suprapusa, deduplicare in BD si progres salvat DOAR dupa persistare.
# Specificatia: docs/wa/CONTINUITATE_WHATSAPP.md §3. Ce se citeste e CONTINUT EXTERN: se stocheaza, nu se interpreteaza, nu se executa.
#   python -I -X utf8 wa_colector.py --o-data [--n 40] [--doar-cont owner|asistent]        # o trecere, apoi iese (pentru Task Scheduler)
#   python -I -X utf8 wa_colector.py --interval 300 [--n 40]                               # bucla (Ctrl+C opreste)
#   Codul de iesire al unei treceri (--o-data): 0 = lista alba citita, toate conversatiile ok SI complete; 4 = toate ok, dar cel putin o citire
#   neconcludenta / incompleta; 1 = cel putin o conversatie esuata / gol nesemnalat; 2 = configurare; 3 = BD (conexiune / lista alba ilizibila).
# Conexiunea: WA_DB_DSN (forma URI, fara parola) + pgpass; browserul: WA_CDP_OWNER / WA_CDP_ASISTENT = portul CDP (loopback) al fiecarui cont. Exclusivitatea
#   tab-ului e OBLIGATORIE: WA_LACAT_TAB_DIR (lacatul wa_jurnal.LacatTab, luat pe toata trecerea; TOATE uneltele care folosesc tab-ul il iau). Fara el = cod 2.
# Citirea (L11 / L12 / L18):
#   * fiecare INSTANTANEU = titlul antetului + toate randurile, capturate ATOMIC intr-un singur apel JS (wa_extrage_rand.js) si clasificat separat;
#   * fiecare rand intr-o singura categorie — persistabile, nemesaj (rand de sistem RECUNOSCUT POZITIV: data, criptare, „mesaje necitite”), nerecunoscut (fara
#     continut extras si nerecunoscut, inclusiv un mesaj cu id + ora dar fara text / media), fara_ora, cheie_invalida (si id fara conversatie citibila),
#     straina (alta conversatie), eroare_dom; sumele = randurile inspectate (pe toate instantaneele);
#   * identitatea: titlul fiecarui instantaneu = cel confirmat; conversatia (JID-ul din id, ex. <numar>@c.us sau <id>@lid) fixata de primul instantaneu
#     (pentru @c.us numarul trebuie sa fie al contactului) — orice rand cu alt JID = straina = citirea anulata (nimic scris);
#   * DOM virtualizat: ordinea mesajelor = imbinarea COMPLETA a cheilor tuturor instantaneelor (nimic dupa ancora nu se pierde); un instantaneu fara cheie comuna =
#     discontinuu; aceeasi cheie cu alt continut intre instantanee = conflict; limita derularii / inceputul neconfirmat = citire incompleta.
#   * reperul se muta DOAR daca citirea e curata (nimic nepersistabil, fara conflicte, fara discontinuitate / limita / recitire esuata); altfel ramane si
#     golul se detecteaza fata de el la trecerile urmatoare. Trunchierea si textul compus (mai multe elemente) sunt persistate si SEMNALATE.
# Golul: daca reperul anterior nu e in fereastra, se reciteste o fereastra de 3 ori mai mare (instantaneele se ADAUGA); daca tot nu e, golul se SEMNALEAZA in BD.
# Progresul: raspunsul BD e verificat (SALVAT / REPER_VECHI / NESALVAT). Efect secundar cunoscut: deschiderea marcheaza mesajele ca citite in WhatsApp.
import os, re, sys, time, json, argparse, datetime, hashlib
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import wa_jurnal as J

LIMITA_TEXT, LIMITA_ATASAMENT = 20000, 300
CATEGORII = ("persistabile", "nemesaj", "nerecunoscut", "fara_ora", "cheie_invalida", "straina", "eroare_dom")
NEPERSISTABILE = ("nerecunoscut", "fara_ora", "cheie_invalida", "straina", "eroare_dom")
# marcajele de directie invizibile pe care WhatsApp le pune in jurul numerelor din antet (LRM / RLM / LRE..PDF / LRI..PDI)
_MARCAJE = "".join(map(chr, (0x200E, 0x200F, 0x202A, 0x202B, 0x202C, 0x202D, 0x202E, 0x2066, 0x2067, 0x2068, 0x2069)))
_ZILE = "azi|ieri|today|yesterday|luni|marti|marți|miercuri|joi|vineri|sambata|sâmbătă|duminica|duminică|monday|tuesday|wednesday|thursday|friday|saturday|sunday"
_LUNI = ("ianuarie|februarie|martie|aprilie|mai|iunie|iulie|august|septembrie|octombrie|noiembrie|decembrie|"
         "january|february|march|april|may|june|july|august|september|october|november|december")
RE_CRIPTARE = re.compile(r"^(mesajele (și|si) apelurile sunt criptate|messages and calls are end-to-end encrypted|mesajele sunt criptate integral)", re.I)
RE_SISTEM = [
    re.compile(rf"^({_ZILE})$", re.I),
    re.compile(r"^\d{1,2}[./]\d{1,2}[./]\d{2,4}$"),
    re.compile(rf"^\d{{1,2}} ({_LUNI})( \d{{4}})?$", re.I),
    re.compile(r"^\d{1,4} (mesaje necitite|mesaj necitit|unread messages?)$", re.I),
    RE_CRIPTARE,
]
# id-ul unui mesaj: <true|false>_<JID-ul conversatiei>_<id>[_...]; JID = <cifre>@c.us (numarul) sau <id>@lid / @g.us
RE_JID = re.compile(r"^(?:true|false)_([0-9A-Za-z.:-]{3,64}@(?:c\.us|lid|g\.us|s\.whatsapp\.net))_[A-Za-z0-9]")


# ----------------------------------------------------------------------------------------------------------------------- logica pura (testabila)
def este_rand_sistem(brut):
    """Rand de sistem recunoscut POZITIV (separator de data, anunt de criptare, „N mesaje necitite”); orice alt rand fara continut = nerecunoscut."""
    t = (brut or "").strip()
    return bool(t) and any(r.search(t) for r in RE_SISTEM)


def jid_din_cheie(cheie):
    """JID-ul conversatiei din id-ul WhatsApp sau None (forma necunoscuta)."""
    m = RE_JID.match(cheie or "")
    return m.group(1) if m else None


def numar_din_jid(jid):
    m = re.fullmatch(r"([0-9]{6,15})@c\.us", jid or "")
    return m.group(1) if m else None


def cheie_rand(r):
    k = (r.get("id") or "").strip() if isinstance(r, dict) else ""
    return k or None


def clasifica_rand(info, numar=None, jid=None):
    """Un rand -> (categorie, mesaj | None, semne {trunchiat, compus}, jid_rand). numar = numarul canonic al contactului; jid = JID-ul fixat al conversatiei."""
    semne = {"trunchiat": False, "compus": False, "amprenta": None}
    if not isinstance(info, dict) or info.get("eroare"): return "eroare_dom", None, semne, None
    cheie = (info.get("id") or "").strip()
    pre = info.get("pre") or ""
    parti = info.get("parti")
    if parti is None: parti = [info["text"]] if info.get("text") else []     # forma simpla (teste)
    parti = [p for p in parti if isinstance(p, str) and p != ""]
    doc = info.get("doc") or ""
    media = {"document": bool(doc), "vocal": bool(info.get("voice")), "sticker": bool(info.get("sticker")), "video": bool(info.get("video")), "poza": bool(info.get("img"))}
    are_continut = bool(parti) or any(media.values())
    if not cheie and not pre.strip() and not are_continut:
        return ("nemesaj" if este_rand_sistem(info.get("brut")) else "nerecunoscut"), None, semne, None
    if not J.RE_CHEIE_SURSA.match(cheie) or cheie.startswith("trimitere:"): return "cheie_invalida", None, semne, None   # 'trimitere:' e rezervat jurnalului
    jr = jid_din_cheie(cheie)
    if jr is None: return "cheie_invalida", None, semne, None                 # conversatia din id nu se poate verifica
    if (jid is not None and jr != jid) or (numar_din_jid(jr) is not None and numar is not None and numar_din_jid(jr) != numar): return "straina", None, semne, jr
    if not are_continut: return "nerecunoscut", None, semne, jr                # id + ora, dar nimic extras (selector rupt / mesaj neincarcat)
    ora, _exp = J.ora_din_pre(pre)
    if ora is None: return "fara_ora", None, semne, jr
    tip = next((t for t in ("document", "vocal", "sticker", "video", "poza") if media[t]), "text")
    text = J.text_canonic("\n".join(parti)) if parti else ""
    semne["compus"] = len(parti) > 1
    # amprenta continutului INTEGRAL (inainte de trunchiere): doua aparitii ale aceleiasi chei cu continut diferit = conflict, chiar daca dupa trunchiere arata la fel
    semne["amprenta"] = hashlib.sha256(json.dumps([text, doc, tip, bool(info.get("out")), pre], ensure_ascii=False).encode("utf-8")).hexdigest()
    if len(text) > LIMITA_TEXT: text = text[:LIMITA_TEXT]; semne["trunchiat"] = True
    if len(doc) > LIMITA_ATASAMENT: doc = doc[:LIMITA_ATASAMENT]; semne["trunchiat"] = True
    m = {"cheie_sursa": cheie, "directie": "trimis" if info.get("out") else "primit", "ora_mesaj": J.iso(ora), "tip": tip}
    if text: m["text"] = text
    if doc: m["atasament_ref"] = doc
    return "persistabile", m, semne, jr


def imbina_chei(ordine, chei):
    """Imbina COMPLET doua secvente ordonate de chei (de la vechi la nou): cheile noi dinaintea primei chei comune se pun in fata ei, cele de dupa o cheie comuna
    imediat dupa ea (inclusiv dupa ultima: mesajele noi de la capat). Intoarce (ordine_noua, chei_noi, continuu); continuu = False daca nu exista cheie comuna."""
    ordine = list(ordine); chei = [k for k in chei if k]
    if not ordine:
        vazute, out = set(), []
        for k in chei:
            if k not in vazute: vazute.add(k); out.append(k)
        return out, len(out), True
    exista = set(ordine)
    if not any(k in exista for k in chei): return ordine, 0, False
    noi, inainte, ultima = 0, [], None
    for k in chei:
        if k in exista:
            if ultima is None and inainte:
                i = ordine.index(k); ordine[i:i] = inainte; noi += len(inainte); exista.update(inainte); inainte = []
            ultima = k
        elif ultima is None:
            inainte.append(k)
        else:
            i = ordine.index(ultima) + 1; ordine.insert(i, k); exista.add(k); noi += 1; ultima = k
    return ordine, noi, True


def normalizeaza_citire(x):
    """Ce intoarce cititorul: o lista de randuri (= un instantaneu) sau {instantanee: [[...], ...], incomplet, motiv}. Altceva = TypeError."""
    if isinstance(x, list): return {"instantanee": [x], "incomplet": False, "motiv": None}
    if isinstance(x, dict) and isinstance(x.get("instantanee"), list) and x["instantanee"] and all(isinstance(s, list) for s in x["instantanee"]):
        return {"instantanee": x["instantanee"], "incomplet": bool(x.get("incomplet")), "motiv": x.get("motiv")}
    raise TypeError("citirea nu a intors instantanee de randuri")


def planifica(instantanee, reper_cheie, numar=None):
    """Clasifica FIECARE instantaneu, imbina cheile tuturor, detecteaza conflictele si discontinuitatea. Intoarce: lot (in ordinea imbinata), numar (categoriile
    insumate pe toate randurile inspectate + trunchiate / compuse / conflicte / discontinuu), reper_gasit, reper_nou, complet, citite, confirmat_gol, jid."""
    if instantanee and isinstance(instantanee[0], dict): instantanee = [instantanee]   # un singur instantaneu dat ca lista de randuri
    nr = {c: 0 for c in CATEGORII}; nr.update({"trunchiate": 0, "compuse": 0, "conflicte": 0, "discontinuu": 0})
    mesaje, semne_k, ordine, jid, citite = {}, {}, [], None, 0
    for s in instantanee:
        chei_s = []
        for r in s:
            citite += 1
            cat, m, semne, jr = clasifica_rand(r, numar, jid)
            if jid is None and jr is not None and cat != "straina": jid = jr        # JID-ul conversatiei: primul rand verificabil al primului instantaneu
            nr[cat] += 1
            if m is None: continue
            k = m["cheie_sursa"]
            if k in mesaje:
                if semne_k[k]["amprenta"] != semne["amprenta"]: nr["conflicte"] += 1; continue
                # semnalele se CUMULEAZA pe cheie din toate instantaneele (o aparitie compusa / trunchiata nu se pierde)
                semne_k[k]["trunchiat"] = semne_k[k]["trunchiat"] or semne["trunchiat"]; semne_k[k]["compus"] = semne_k[k]["compus"] or semne["compus"]
            else:
                mesaje[k] = m; semne_k[k] = dict(semne)
            chei_s.append(k)
        ordine, _noi, continuu = imbina_chei(ordine, chei_s)
        if not continuu and chei_s: nr["discontinuu"] += 1
    assert sum(nr[c] for c in CATEGORII) == citite, "un rand citit nu a fost numarat"
    lot = [mesaje[k] for k in ordine]
    nr["trunchiate"] = sum(1 for k in ordine if semne_k[k]["trunchiat"]); nr["compuse"] = sum(1 for k in ordine if semne_k[k]["compus"])
    reper_gasit = reper_cheie is None or reper_cheie in mesaje
    curat = sum(nr[c] for c in NEPERSISTABILE) == 0 and nr["conflicte"] == 0 and nr["discontinuu"] == 0
    confirmat_gol = citite > 0 and nr["nemesaj"] == citite
    complet = curat and reper_gasit and nr["trunchiate"] == 0 and nr["compuse"] == 0 and citite > 0
    return {"lot": lot, "numar": nr, "reper_gasit": reper_gasit, "reper_nou": lot[-1] if lot else None, "complet": complet, "curat": curat,
            "citite": citite, "confirmat_gol": confirmat_gol, "jid": jid}


def nota_numar(n):
    """Rezumatul numaratorilor pentru nota din BD (fara texte)."""
    parti = [f"{k} {n[k]}" for k in ("nemesaj", "nerecunoscut", "fara_ora", "cheie_invalida", "straina", "eroare_dom", "trunchiate", "compuse", "conflicte", "discontinuu") if n.get(k)]
    return ("; " + ", ".join(parti)) if parti else ""


def antet_confirma(titlu, numar, eticheta=None):
    """Conversatia deschisa e cea ceruta DOAR daca titlul antetului (elementul de identitate, nu toate liniile) este exact eticheta asteptata SAU este un numar
    de telefon (doar cifre / + / spatii / paranteze / cratime / marcaje de directie) al carui numar canonic COMPLET = numarul cerut. Altfel False (neconcludent = refuz)."""
    t = (titlu or "").translate({ord(ch): None for ch in _MARCAJE}).strip()
    if not t: return False
    if eticheta and t == eticheta.strip(): return True
    if re.fullmatch(r"[+0-9 ()\-.]{8,30}", t):
        a, b = J.norm_numar(t), J.norm_numar(numar)
        return a is not None and a == b
    return False


def _progres_sigur(baza, contact_id, cont, reper_cheie, reusita, gol, nota, log):
    """Salveaza progresul si VERIFICA raspunsul: 'SALVAT' | 'REPER_VECHI' (alt colector a mers mai departe: nimic schimbat, rezultat concurent explicit) |
    'NESALVAT: <cod>' (refuz, eroare de BD, raspuns invalid)."""
    try:
        r = J.colectare_stare(baza, contact_id, cont, reper_cheie, reusita, gol, nota)
    except (J.EroareBaza, ValueError) as e:
        st = "NESALVAT: " + type(e).__name__ + ": " + str(e)[:120]
        log(json.dumps({"progres": st, "contact_id": contact_id, "cont": cont}, ensure_ascii=False)); return st
    if isinstance(r, dict) and r.get("ok") is True: return "SALVAT"
    if isinstance(r, dict) and r.get("ok") is False and r.get("cod") == "REPER_VECHI": return "REPER_VECHI"
    st = "NESALVAT: " + (str(r.get("cod")) if isinstance(r, dict) else "RASPUNS_INVALID")
    log(json.dumps({"progres": st, "contact_id": contact_id, "cont": cont}, ensure_ascii=False)); return st


def colecteaza_conversatia(baza, cititor, rand_lista, n=40, log=print):
    """O conversatie din lista alba: deschide, citeste, scrie lotul, apoi progresul (DOAR dupa persistare). Intoarce rezumatul (fara texte):
    ok = mesajele persistate (sau nimic de persistat) SI progresul confirmat; complet = citire concludenta (vezi planifica + cititorul); gol; progres; numaratori."""
    cont, contact_id = rand_lista["cont"], int(rand_lista["contact_id"])
    reper = rand_lista.get("reper_cheie")
    numar = J.norm_numar(rand_lista.get("numar"))
    rez = {"cont": cont, "contact_id": contact_id, "ok": False, "complet": False}

    def fara_lot(eticheta, detalii):
        rez["eroare"] = f"{eticheta}: {detalii}"[:200]
        rez["progres"] = _progres_sigur(baza, contact_id, cont, None, False, False, rez["eroare"], log)
        log(json.dumps(rez, ensure_ascii=False)); return rez

    try:
        cititor.deschide(cont, rand_lista["numar"], rand_lista.get("eticheta_wa"))
    except Exception as e:
        return fara_lot("DESCHIDERE", f"{type(e).__name__}: {str(e)[:120]}")
    try:
        c = normalizeaza_citire(cititor.mesaje(n))
    except Exception as e:
        return fara_lot("CITIRE", f"{type(e).__name__}: {str(e)[:120]}")
    instantanee, incomplet, motive = list(c["instantanee"]), c["incomplet"], [c["motiv"]] if c["motiv"] else []
    p = planifica(instantanee, reper, numar)
    recitire_esuata = False
    if not p["reper_gasit"] and n < 500 and not p["numar"]["straina"]:
        try:
            c2 = normalizeaza_citire(cititor.mesaje(min(500, n * 3)))
            p2 = planifica(instantanee + c2["instantanee"], reper, numar)          # recitirea se ADAUGA (instantaneele se imbina, nimic nu se inlocuieste)
            instantanee += c2["instantanee"]; p = p2; incomplet = incomplet or c2["incomplet"]
            if c2["motiv"]: motive.append(c2["motiv"])
        except Exception as e:
            # recitirea a picat: lotul primei citiri se persista, dar golul NU e dovedit si reperul NU se muta
            recitire_esuata = True; rez["eroare_recitire"] = f"RECITIRE: {type(e).__name__}: {str(e)[:120]}"
    nr = p["numar"]
    if nr["straina"]:
        # randuri din ALTA conversatie: nimic nu se scrie pe acest contact
        return fara_lot("IDENTITATE", f"{nr['straina']} randuri ale altei conversatii in citire; nimic scris")
    if p["jid"] and p["jid"].endswith("@lid") and getattr(cititor, "titlu_numeric", False) is not True:
        # id-urile @lid nu contin numarul: legatura conversatie <-> contact e verificabila doar daca titlul e chiar numarul (eticheta nu ajunge, r4 P1-3)
        return fara_lot("IDENTITATE", "conversatie @lid confirmata doar prin eticheta (numarul nu se poate verifica); nimic scris")
    lot = p["lot"]
    neconcludent = incomplet or recitire_esuata or nr["discontinuu"] > 0
    gol_fereastra = (not p["reper_gasit"]) and not neconcludent
    # randurile citite dar NEPERSISTATE (nerecunoscut / fara_ora / cheie_invalida / eroare_dom / conflicte) se SEMNALEAZA durabil in BD ca lipsa (gol_semnalat_la +
    # nota), chiar la prima colectare: o trecere ulterioara curata nu le mai poate ascunde (r4 P1-1)
    lipsa = sum(nr[c] for c in ("nerecunoscut", "fara_ora", "cheie_invalida", "eroare_dom")) + nr["conflicte"]
    gol = gol_fereastra or lipsa > 0
    rez.update({"citite": p["citite"], "valide": len(lot), **{k: nr[k] for k in nr}, "gol": gol, "lipsa_semnalata": lipsa, "recitire_esuata": recitire_esuata, "citire_incompleta": incomplet})
    complet = p["complet"] and not neconcludent
    # reperul se muta DOAR pe o citire curata: nimic nepersistabil, fara conflicte / discontinuitate / limita / recitire esuata (r3 P1-3)
    poate_muta_reperul = p["curat"] and not neconcludent
    sufix = (f"; CITIRE_INCOMPLETA ({', '.join(motive) or 'derulare'})" if incomplet else "") + ("; RECITIRE_ESUATA" if recitire_esuata else "")
    if not lot:
        if p["confirmat_gol"] and not neconcludent:
            nota = "FARA_MESAJE (doar randuri de sistem)" + ("; GOL: reperul anterior nu e in fereastra" if gol else "")
        elif p["citite"] == 0:
            nota = "ZERO_RANDURI: nicio linie citita (conversatia nu e confirmata goala)" + sufix
        else:
            nota = f"NIMIC_PERSISTABIL: {p['citite']} randuri citite{nota_numar(nr)}" + sufix + (f"; LIPSA_SEMNALATA {lipsa}" if lipsa else "") + ("; GOL" if gol_fereastra else "")
        complet = complet and p["confirmat_gol"]
        rez["progres"] = _progres_sigur(baza, contact_id, cont, None, complet, gol, nota, log)
        rez["complet"] = complet; rez["reper_mutat"] = False
        rez["ok"] = rez["progres"] in ("SALVAT", "REPER_VECHI")
        if gol and rez["progres"] != "SALVAT": rez["gol_nesemnalat"] = True
        log(json.dumps(rez, ensure_ascii=False)); return rez
    try:
        r = J.mesaje_scrie(baza, contact_id, cont, lot)
    except (J.EroareBaza, ValueError) as e:
        return fara_lot("SCRIERE", f"{type(e).__name__}: {str(e)[:120]}")
    if not (isinstance(r, dict) and r.get("ok") is True):
        return fara_lot("SCRIERE", json.dumps(r, ensure_ascii=False)[:160])
    rez.update({"inserate": r.get("inserate"), "existente": r.get("existente"), "diferite": len(r.get("diferite") or [])})
    nota = f"CITIT {p['citite']}: persistate {len(lot)} (noi {r.get('inserate')}, existente {r.get('existente')}, diferite {len(r.get('diferite') or [])}){nota_numar(nr)}{sufix}"
    if lipsa: nota = f"LIPSA_SEMNALATA: {lipsa} randuri citite dar nepersistate; " + nota
    if gol_fereastra: nota = f"GOL: reperul anterior nu e in fereastra de {p['citite']}; " + nota
    if not poate_muta_reperul: nota = "REPER_PASTRAT; " + nota
    if not complet: nota = "INCOMPLET; " + nota
    reper_nou = p["reper_nou"]["cheie_sursa"] if poate_muta_reperul else None
    rez["progres"] = _progres_sigur(baza, contact_id, cont, reper_nou, complet, gol, nota, log)
    rez["reper_mutat"] = reper_nou is not None and rez["progres"] == "SALVAT"
    rez["complet"] = complet
    rez["ok"] = rez["progres"] in ("SALVAT", "REPER_VECHI")
    if gol and rez["progres"] != "SALVAT": rez["gol_nesemnalat"] = True
    log(json.dumps(rez, ensure_ascii=False)); return rez


def o_trecere(baza, cititori, n=40, doar_cont=None, log=print):
    """O trecere peste lista alba. cititori = {cont: cititor}; un cont fara cititor e sarit si semnalat. Intoarce {lista_ok, eroare, rezultate}.
    Intai matura lacatele expirate in 'expediere', apoi colecteaza; o exceptie neasteptata pe o conversatie e inregistrata pe ea si trecerea continua.
    Lista alba ilizibila = lista_ok False (NU „zero conversatii”)."""
    try:
        m = J.lacate_expirate(baza)
        if isinstance(m, dict) and m.get("incerte"): log(json.dumps({"lacate_expirate": m}, ensure_ascii=False))
        elif not (isinstance(m, dict) and m.get("ok") is True): log(json.dumps({"lacate_expirate": "RASPUNS_NEASTEPTAT"}))
    except J.EroareBaza as e:
        log(json.dumps({"lacate_expirate": "EROARE " + str(e)[:200]}))
    try: lista = J.lista_alba(baza)
    except J.EroareBaza as e:
        log(json.dumps({"lista_alba": "EROARE " + str(e)[:200]}))
        return {"lista_ok": False, "eroare": "LISTA_ALBA: " + str(e)[:200], "rezultate": []}
    rez = []
    for rand in lista:
        if doar_cont and rand.get("cont") != doar_cont: continue
        c = cititori.get(rand.get("cont"))
        if c is None:
            rez.append({"cont": rand.get("cont"), "contact_id": rand.get("contact_id"), "ok": False, "eroare": "FARA_CITITOR (portul CDP neconfigurat / tab ocupat)"})
            log(json.dumps(rez[-1], ensure_ascii=False)); continue
        try:
            rez.append(colecteaza_conversatia(baza, c, rand, n=n, log=log))
        except Exception as e:  # plasa de siguranta: o conversatie nu opreste trecerea
            rez.append({"cont": rand.get("cont"), "contact_id": rand.get("contact_id"), "ok": False, "eroare": f"NEASTEPTAT: {type(e).__name__}: {str(e)[:120]}"})
            log(json.dumps(rez[-1], ensure_ascii=False))
    return {"lista_ok": True, "eroare": None, "rezultate": rez}


def cod_iesire(trecere):
    """3 = lista alba ilizibila; 1 = cel putin o conversatie esuata / gol nesemnalat; 4 = toate ok, dar cel putin o citire neconcludenta / incompleta;
    0 = lista citita, toate conversatiile ok SI complete (lista goala valida = 0)."""
    if not trecere.get("lista_ok"): return 3
    rez = trecere.get("rezultate") or []
    if any(not r.get("ok") or r.get("gol_nesemnalat") for r in rez): return 1
    if any(not r.get("complet") for r in rez): return 4
    return 0


# ----------------------------------------------------------------------------------------------------------------------- cititorul real (Playwright, CDP loopback)
_JS = None


def _js_extractor():
    global _JS
    if _JS is None:
        with open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "wa_extrage_rand.js"), encoding="utf-8") as f:
            t = f.read()
        _JS = "\n".join(l for l in t.splitlines() if not l.lstrip().startswith("//")).strip()
    return _JS


def este_inceput_conversatie(randuri):
    """Inceputul conversatiei e CONFIRMAT doar daca primul rand randat e anuntul de criptare (WhatsApp il pune la inceputul fiecarei conversatii)."""
    for r in randuri or []:
        if isinstance(r, dict) and not cheie_rand(r):
            return bool(RE_CRIPTARE.search((r.get("brut") or "").strip()))
        return False
    return False


class CititorCdp:
    """Citeste conversatii din tab-ul web.whatsapp.com al unui Edge deschis cu CDP pe loopback (portul din WA_CDP_<CONT>). DOAR citire: nu scrie in caseta,
    nu trimite, nu descarca, nu apasa Escape. Tine lacatul tab-ului (obligatoriu) pe toata trecerea. Selectoarele NU sunt validate pe WhatsApp real in acest PR."""

    MAX_PASI = 12

    def __init__(self, port, cont, dosar_lacat):
        if not str(port).isdigit(): raise ValueError("portul CDP trebuie sa fie numeric")
        self.port = str(port); self._p = None; self.page = None; self._titlu = None; self._numar = None; self._eticheta = None
        self._prima = None; self.titlu_numeric = False
        self._lacat = J.LacatTab(dosar_lacat, cont, "wa_colector")

    def __enter__(self):
        self._lacat.ia()
        try:
            from playwright.sync_api import sync_playwright
            self._p = sync_playwright().start()
            try: browser = self._p.chromium.connect_over_cdp("http://127.0.0.1:" + self.port)
            except Exception as e: raise RuntimeError("ABORT_BROWSER_NOT_RUNNING") from e
            pages = [pg for pg in browser.contexts[0].pages if "web.whatsapp.com" in pg.url]
            if len(pages) != 1: raise RuntimeError(f"ABORT_TABURI_WHATSAPP ({len(pages)})")
            self.page = pages[0]
            return self
        except Exception:
            self.__exit__(); raise

    def __exit__(self, *a):
        try:
            if self._p: self._p.stop()
        finally:
            self._p = None; self._lacat.elibereaza()

    def _captura(self):
        """Titlul + randurile, ATOMIC (un singur apel sincron in pagina)."""
        r = self.page.evaluate(_js_extractor())
        if not (isinstance(r, dict) and isinstance(r.get("randuri"), list)): raise RuntimeError("EXTRACTOR_RASPUNS_INVALID")
        return r

    def deschide(self, cont, numar, eticheta=None):
        page = self.page
        if J.norm_numar(numar) is None: raise RuntimeError("ABORT_NUMAR_INVALID")
        self._titlu = None; self._numar = J.norm_numar(numar); self._eticheta = eticheta; self._prima = None; self.titlu_numeric = False
        page.goto(f"https://web.whatsapp.com/send?phone={self._numar}", wait_until="domcontentloaded", timeout=120000)
        try: page.locator("#main header").first.wait_for(timeout=120000)
        except Exception as e: raise RuntimeError("ABORT_CONVERSATIA_NU_S_A_DESCHIS") from e
        page.wait_for_timeout(1500)
        c = self._captura()
        titlu = c.get("titlu")
        if not antet_confirma(titlu, numar, eticheta): raise RuntimeError("ABORT_WRONG_CHAT")
        self._titlu = titlu
        # captura de la deschidere e PRIMUL instantaneu al citirii (JID-ul conversatiei se fixeaza de aici, r4 P1-3)
        self._prima = c["randuri"]
        # titlul = numarul (nu eticheta): singura legatura verificabila numar <-> conversatie pentru id-urile @lid
        self.titlu_numeric = antet_confirma(titlu, numar, None)
        return titlu

    def _instantaneu(self):
        c = self._captura()
        if c.get("titlu") != self._titlu or not antet_confirma(c.get("titlu"), self._numar, self._eticheta): raise RuntimeError("ABORT_CONVERSATIA_SCHIMBATA")
        return c["randuri"]

    def mesaje(self, n):
        """Instantaneele derularii (fiecare cu titlul verificat atomic). Oprire: >= n chei, inceputul conversatiei CONFIRMAT, sau limita / lipsa progresului
        (incomplet, cu motiv). {instantanee, incomplet, motiv}."""
        if self._titlu is None: raise RuntimeError("ABORT_CONVERSATIA_NEDESCHISA")
        page = self.page
        prima, self._prima = self._prima, None
        inst = ([prima] if prima is not None else []) + [self._instantaneu()]
        ordine = []
        for s in inst:
            ordine, _, continuu = imbina_chei(ordine, [cheie_rand(r) for r in s])
            if not continuu: return {"instantanee": inst, "incomplet": True, "motiv": "DERULARE_DISCONTINUA"}
        for _pas in range(self.MAX_PASI):
            if len(ordine) >= n: return {"instantanee": inst, "incomplet": False, "motiv": None}
            if este_inceput_conversatie(inst[-1]): return {"instantanee": inst, "incomplet": False, "motiv": None}
            page.locator("#main [role='row']").first.scroll_into_view_if_needed(); page.mouse.wheel(0, -3000); page.wait_for_timeout(1200)
            s = self._instantaneu(); inst.append(s)
            ordine, noi, continuu = imbina_chei(ordine, [cheie_rand(r) for r in s])
            if not continuu: return {"instantanee": inst, "incomplet": True, "motiv": "DERULARE_DISCONTINUA"}
            if noi == 0:
                page.wait_for_timeout(1500)
                s = self._instantaneu(); inst.append(s)
                ordine, noi, continuu = imbina_chei(ordine, [cheie_rand(r) for r in s])
                if not continuu: return {"instantanee": inst, "incomplet": True, "motiv": "DERULARE_DISCONTINUA"}
                if noi == 0:
                    if este_inceput_conversatie(s): return {"instantanee": inst, "incomplet": False, "motiv": None}
                    return {"instantanee": inst, "incomplet": True, "motiv": "INCEPUT_NECONFIRMAT"}
        if len(ordine) >= n or este_inceput_conversatie(inst[-1]): return {"instantanee": inst, "incomplet": False, "motiv": None}
        return {"instantanee": inst, "incomplet": True, "motiv": "LIMITA_DERULARE"}


def cititori_din_mediu():
    """{cont: CititorCdp}; fara WA_LACAT_TAB_DIR = RuntimeError (exclusivitatea tab-ului e obligatorie)."""
    dosar = os.environ.get("WA_LACAT_TAB_DIR", "").strip()
    out = {}
    for cont, var in (("owner", "WA_CDP_OWNER"), ("asistent", "WA_CDP_ASISTENT")):
        port = os.environ.get(var, "").strip()
        if port:
            if not dosar: raise RuntimeError("LACAT_NECONFIGURAT: WA_LACAT_TAB_DIR lipseste (exclusivitatea tab-ului e obligatorie)")
            out[cont] = CititorCdp(port, cont, dosar)
    return out


def main(argv=None):
    ap = argparse.ArgumentParser(prog="wa_colector", description="Colectorul WhatsApp (20270209a)")
    g = ap.add_mutually_exclusive_group(required=True); g.add_argument("--o-data", action="store_true"); g.add_argument("--interval", type=int)
    ap.add_argument("--n", type=int, default=40); ap.add_argument("--doar-cont", choices=J.CONTURI)
    a = ap.parse_args(argv)
    n = max(5, min(a.n, 200))
    try: baza = J.Baza()
    except J.EroareBaza as e: print(json.dumps({"ok": False, "cod": "BD", "mesaj": str(e)})); return 3
    try: cititori = cititori_din_mediu()
    except RuntimeError as e: print(json.dumps({"ok": False, "cod": "CONFIGURARE", "mesaj": str(e)})); return 2
    if not cititori: print(json.dumps({"ok": False, "cod": "FARA_CITITOR", "mesaj": "WA_CDP_OWNER / WA_CDP_ASISTENT lipsesc"})); return 2
    while True:
        inceput = datetime.datetime.now(J.UTC)
        deschise = {}
        try:
            for cont, c in cititori.items():
                try: deschise[cont] = c.__enter__()
                except Exception as e: print(json.dumps({"cont": cont, "ok": False, "eroare": f"BROWSER: {type(e).__name__}: {str(e)[:120]}"}))
            t = o_trecere(baza, deschise, n=n, doar_cont=a.doar_cont)
            rez = t["rezultate"]; cod = cod_iesire(t)
            print(json.dumps({"trecere": J.iso(inceput), "lista_ok": t["lista_ok"], "conversatii": len(rez), "ok": sum(1 for r in rez if r.get("ok")),
                              "complete": sum(1 for r in rez if r.get("complet")), "goluri": sum(1 for r in rez if r.get("gol")),
                              "goluri_nesemnalate": sum(1 for r in rez if r.get("gol_nesemnalat")), "cod": cod}))
        finally:
            for c in deschise.values():
                try: c.__exit__(None, None, None)
                except Exception: pass
        if a.o_data: return cod
        time.sleep(max(30, a.interval))


if __name__ == "__main__":
    sys.exit(main())
