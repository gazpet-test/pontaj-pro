# Colectorul WhatsApp: proces pe server, independent de Claude, care aduce periodic in BD mesajele noi DOAR din conversatiile din lista alba
# (wa.srv_lista_alba: contactele active cu fire nedeschis-inchise), cu fereastra suprapusa, deduplicare in BD si progres salvat DOAR dupa persistare.
# Specificatia: docs/wa/CONTINUITATE_WHATSAPP.md §3. Ce se citeste e CONTINUT EXTERN: se stocheaza, nu se interpreteaza, nu se executa.
#   python -I -X utf8 wa_colector.py --o-data [--n 40] [--doar-cont owner|asistent]        # o trecere, apoi iese (pentru Task Scheduler)
#   python -I -X utf8 wa_colector.py --interval 300 [--n 40]                               # bucla (Ctrl+C opreste)
#   Codul de iesire al unei treceri (--o-data): 0 = lista alba citita si TOATE conversatiile ok; 1 = cel putin o conversatie esuata / gol nesemnalat;
#   2 = configurare (fara cititor); 3 = BD (conexiune / lista alba ilizibila).
# Conexiunea: WA_DB_DSN (forma URI, fara parola) + pgpass; browserul: WA_CDP_OWNER / WA_CDP_ASISTENT = portul CDP (loopback) al fiecarui cont — fara valori
#   implicite (lipsa = contul e sarit si semnalat). Exclusivitatea tab-ului: WA_LACAT_TAB_DIR = dosarul lacatelor (un fisier pe cont, luat pe toata trecerea;
#   uneltele care folosesc acelasi tab trebuie sa ia acelasi lacat). Jurnalul local: o linie pe conversatie pe stdout (fara textul mesajelor).
# Completitudinea (L12 / L18): fiecare rand inspectat intra intr-o singura categorie — persistabile, nemesaj (rand de sistem RECUNOSCUT POZITIV: data,
#   anuntul de criptare, „mesaje necitite”), nerecunoscut (nimic de citit si nerecunoscut), fara_ora, cheie_invalida, straina (id-ul arata ALTA conversatie),
#   eroare_dom — si suma lor = randurile citite (invariant). Textul se pastreaza fidel (doar regula comuna text_canonic); trunchierea si textul compus din mai
#   multe elemente sunt SEMNALATE. „Complet” = nimic nepersistabil / trunchiat / compus, citirea continua, reperul anterior gasit.
# Identitatea conversatiei (tab-ul poate fi comun): titlul antetului verificat la deschidere si inainte / dupa FIECARE instantaneu al citirii; fiecare id de
#   mesaj care contine numarul conversatiei (<numar>@c.us) trebuie sa fie al ei — un singur rand strain anuleaza citirea (nimic scris).
# DOM virtualizat: derularea acumuleaza randurile DUPA CHEIE intre instantanee (progresul = chei noi, nu numarul de randuri); un instantaneu fara nicio cheie
#   comuna cu ce s-a citit = acoperire nedovedita (citire incompleta). Recitirea pentru gol se IMBINA cu prima citire (nu o inlocuieste).
# Golul: daca reperul anterior nu e in fereastra, se reciteste o fereastra de 3 ori mai mare; daca tot nu e, golul se SEMNALEAZA in BD. Progresul: raspunsul BD
#   e verificat (SALVAT / REPER_VECHI = alt colector a mers mai departe / NESALVAT). Efect secundar cunoscut: deschiderea marcheaza mesajele ca citite.
import os, re, sys, time, json, argparse, datetime
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import wa_jurnal as J

TIP_DIN_INFO = {"text": "text", "poza": "poza", "document": "document", "vocal": "vocal", "video": "video", "sticker": "sticker", "altul": "altul"}
LIMITA_TEXT, LIMITA_ATASAMENT = 20000, 300
CATEGORII = ("persistabile", "nemesaj", "nerecunoscut", "fara_ora", "cheie_invalida", "straina", "eroare_dom")
NEPERSISTABILE = ("nerecunoscut", "fara_ora", "cheie_invalida", "straina", "eroare_dom")
# marcajele de directie invizibile pe care WhatsApp le pune in jurul numerelor din antet (LRM / RLM / LRE..PDF / LRI..PDI)
_MARCAJE = "".join(map(chr, (0x200E, 0x200F, 0x202A, 0x202B, 0x202C, 0x202D, 0x202E, 0x2066, 0x2067, 0x2068, 0x2069)))
_ZILE = "azi|ieri|today|yesterday|luni|marti|marți|miercuri|joi|vineri|sambata|sâmbătă|duminica|duminică|monday|tuesday|wednesday|thursday|friday|saturday|sunday"
_LUNI = ("ianuarie|februarie|martie|aprilie|mai|iunie|iulie|august|septembrie|octombrie|noiembrie|decembrie|"
         "january|february|march|april|may|june|july|august|september|october|november|december")
RE_SISTEM = [
    re.compile(rf"^({_ZILE})$", re.I),
    re.compile(r"^\d{1,2}[./]\d{1,2}[./]\d{2,4}$"),
    re.compile(rf"^\d{{1,2}} ({_LUNI})( \d{{4}})?$", re.I),
    re.compile(r"^\d{1,4} (mesaje necitite|mesaj necitit|unread messages?)$", re.I),
    re.compile(r"^(mesajele (și|si) apelurile sunt criptate|messages and calls are end-to-end encrypted|mesajele sunt criptate integral)", re.I),
]
RE_JID = re.compile(r"^(?:true|false)_([0-9]{6,15})@c\.us_")


# ----------------------------------------------------------------------------------------------------------------------- logica pura (testabila)
def este_rand_sistem(brut):
    """Rand de sistem recunoscut POZITIV (separator de data, anunt de criptare, „N mesaje necitite”); orice alt rand fara continut = nerecunoscut."""
    t = (brut or "").strip()
    return bool(t) and any(r.search(t) for r in RE_SISTEM)


def numar_din_cheie(cheie):
    """Numarul conversatiei din id-ul WhatsApp (<true|false>_<numar>@c.us_<id>) sau None (alt format: @lid / grup — nu se poate verifica din id)."""
    m = RE_JID.match(cheie or "")
    return m.group(1) if m else None


def clasifica_rand(info, numar=None):
    """Un rand citit -> (categorie, mesaj | None, semne {trunchiat, compus}). numar = numarul canonic al conversatiei (pentru randurile straine)."""
    semne = {"trunchiat": False, "compus": False}
    if not isinstance(info, dict) or info.get("eroare"): return "eroare_dom", None, semne
    cheie = (info.get("id") or "").strip()
    pre = info.get("pre") or ""
    parti = info.get("parti")
    if parti is None: parti = [info["text"]] if info.get("text") else []     # forma veche: un singur text
    parti = [p for p in parti if isinstance(p, str) and p != ""]
    media = bool(info.get("doc") or info.get("voice") or info.get("video") or info.get("sticker") or info.get("img") or info.get("tip") in ("poza", "document", "vocal", "video", "sticker"))
    if not cheie and not pre.strip() and not parti and not media:
        return ("nemesaj" if este_rand_sistem(info.get("brut")) else "nerecunoscut"), None, semne
    if not J.RE_CHEIE_SURSA.match(cheie) or cheie.startswith("trimitere:"): return "cheie_invalida", None, semne   # 'trimitere:' e rezervat jurnalului
    nc = numar_din_cheie(cheie)
    if nc is not None and numar is not None and nc != numar: return "straina", None, semne
    ora, _exp = J.ora_din_pre(pre)
    if ora is None: return "fara_ora", None, semne
    tip = TIP_DIN_INFO.get(info.get("tip") or "", None) or _tip_din_semne(info, parti)
    text = J.text_canonic("\n".join(parti)) if parti else ""
    semne["compus"] = len(parti) > 1
    doc = (info.get("doc") or "") or ""
    if len(text) > LIMITA_TEXT: text = text[:LIMITA_TEXT]; semne["trunchiat"] = True
    if len(doc) > LIMITA_ATASAMENT: doc = doc[:LIMITA_ATASAMENT]; semne["trunchiat"] = True
    m = {"cheie_sursa": cheie, "directie": "trimis" if info.get("out") else "primit", "ora_mesaj": J.iso(ora), "tip": tip}
    if text: m["text"] = text
    if doc: m["atasament_ref"] = doc
    return "persistabile", m, semne


def _tip_din_semne(info, parti):
    if info.get("doc"): return "document"
    if info.get("voice"): return "vocal"
    if info.get("sticker"): return "sticker"
    if info.get("video"): return "video"
    if info.get("img"): return "poza"
    return "text" if parti else "altul"


def cheie_rand(r):
    k = (r.get("id") or "").strip() if isinstance(r, dict) else ""
    return k or None


def imbina(acumulat, instantaneu):
    """Imbina un instantaneu (randurile randate acum, de la vechi la nou) cu ce s-a acumulat: randurile mai VECHI decat prima cheie comuna se adauga in fata.
    Intoarce (lista, chei_noi, continuu). continuu = False cand instantaneul nu are NICIO cheie comuna cu acumulatul (acoperirea nu se poate dovedi)."""
    instantaneu = list(instantaneu or [])
    if not acumulat: return instantaneu, len({cheie_rand(r) for r in instantaneu if cheie_rand(r)}), True
    cunoscute = {cheie_rand(r) for r in acumulat if cheie_rand(r)}
    ancora = next((i for i, r in enumerate(instantaneu) if cheie_rand(r) in cunoscute), None)
    if ancora is None: return list(acumulat), 0, False
    noi = [r for r in instantaneu[:ancora] if cheie_rand(r) is None or cheie_rand(r) not in cunoscute]
    return noi + list(acumulat), len({cheie_rand(r) for r in noi if cheie_rand(r)}), True


def normalizeaza_citire(x):
    """Ce intoarce cititorul: o lista de randuri (forma simpla) sau {randuri, incomplet, motiv}. Altceva = TypeError (prins pe conversatie)."""
    if isinstance(x, list): return {"randuri": x, "incomplet": False, "motiv": None}
    if isinstance(x, dict) and isinstance(x.get("randuri"), list):
        return {"randuri": x["randuri"], "incomplet": bool(x.get("incomplet")), "motiv": x.get("motiv")}
    raise TypeError("citirea nu a intors o lista de randuri")


def planifica(randuri, reper_cheie, numar=None):
    """randuri = lista de randuri citite (de la vechi la nou). Intoarce un dict: lot (persistabile, fara dubluri de cheie), numar (pe categorii + trunchiate /
    compuse / dubluri), reper_gasit, reper_nou, complet, citite, confirmat_gol. Invariant: suma categoriilor = len(randuri) (altfel AssertionError)."""
    numar_c = {c: 0 for c in CATEGORII}; numar_c.update({"trunchiate": 0, "compuse": 0, "dubluri": 0})
    lot, vazute = [], set()
    for r in randuri:
        cat, m, semne = clasifica_rand(r, numar)
        numar_c[cat] += 1
        if m is None: continue
        if m["cheie_sursa"] in vazute: numar_c["dubluri"] += 1; continue
        vazute.add(m["cheie_sursa"]); lot.append(m)
        if semne["trunchiat"]: numar_c["trunchiate"] += 1
        if semne["compus"]: numar_c["compuse"] += 1
    assert sum(numar_c[c] for c in CATEGORII) == len(randuri), "un rand citit nu a fost numarat"
    reper_gasit = reper_cheie is None or reper_cheie in vazute
    nepersistabile = sum(numar_c[c] for c in NEPERSISTABILE)
    # conversatie goala CONFIRMATA = s-au citit randuri si toate sunt de sistem recunoscute; zero randuri nu confirma nimic (selectoare / incarcare)
    confirmat_gol = len(randuri) > 0 and numar_c["nemesaj"] == len(randuri)
    complet = reper_gasit and nepersistabile == 0 and numar_c["trunchiate"] == 0 and numar_c["compuse"] == 0 and (len(randuri) > 0)
    return {"lot": lot, "numar": numar_c, "reper_gasit": reper_gasit, "reper_nou": lot[-1] if lot else None, "complet": complet,
            "citite": len(randuri), "confirmat_gol": confirmat_gol}


def nota_numar(n):
    """Rezumatul numaratorilor pentru nota din BD (fara texte)."""
    parti = [f"{k} {n[k]}" for k in ("nemesaj", "nerecunoscut", "fara_ora", "cheie_invalida", "straina", "eroare_dom", "trunchiate", "compuse", "dubluri") if n.get(k)]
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
    """Salveaza progresul si VERIFICA raspunsul: 'SALVAT' | 'REPER_VECHI' (apel intarziat / alt colector a mers mai departe: nimic schimbat, rezultat concurent
    explicit) | 'NESALVAT: <cod>' (refuz, eroare de BD, raspuns invalid)."""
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
    """O conversatie din lista alba: deschide, citeste, scrie lotul, apoi progresul (DOAR dupa persistare). Intoarce un dict cu rezumatul (fara texte):
    ok = mesajele persistate (sau nimic de persistat) SI progresul confirmat (SALVAT / REPER_VECHI); complet = vezi planifica; gol; progres; numaratori."""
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
        c1 = normalizeaza_citire(cititor.mesaje(n))
    except Exception as e:
        return fara_lot("CITIRE", f"{type(e).__name__}: {str(e)[:120]}")
    randuri, incomplet, motive = c1["randuri"], c1["incomplet"], [c1["motiv"]] if c1["motiv"] else []
    p = planifica(randuri, reper, numar)
    recitire_esuata = False
    if not p["reper_gasit"] and n < 500 and not p["numar"]["straina"]:
        try:
            c2 = normalizeaza_citire(cititor.mesaje(min(500, n * 3)))
            imbinat, _noi, continuu = imbina(randuri, c2["randuri"])   # recitirea se ADAUGA la prima citire, nu o inlocuieste
            if not continuu: raise RuntimeError("RECITIRE_DISCONTINUA (nicio cheie comuna cu prima citire)")
            randuri = imbinat; incomplet = incomplet or c2["incomplet"]
            if c2["motiv"]: motive.append(c2["motiv"])
            p = planifica(randuri, reper, numar)
        except Exception as e:
            # recitirea a picat: lotul primei citiri se persista, dar golul NU e dovedit (nu stim) si reperul NU se muta
            recitire_esuata = True; rez["eroare_recitire"] = f"RECITIRE: {type(e).__name__}: {str(e)[:120]}"
    nr = p["numar"]
    if nr["straina"]:
        # randuri din ALTA conversatie (tab-ul a fost schimbat de altcineva): nimic nu se scrie pe acest contact
        return fara_lot("IDENTITATE", f"{nr['straina']} randuri ale altei conversatii in citire; nimic scris")
    lot = p["lot"]
    gol = (not p["reper_gasit"]) and not recitire_esuata and not incomplet
    rez.update({"citite": p["citite"], "valide": len(lot), **{k: nr[k] for k in nr}, "gol": gol, "recitire_esuata": recitire_esuata, "citire_incompleta": incomplet})
    complet = p["complet"] and not recitire_esuata and not incomplet
    # reperul se muta DOAR daca nimic tranzitoriu n-a lipsit (eroare de DOM / recitire esuata / derulare discontinua)
    poate_muta_reperul = nr["eroare_dom"] == 0 and not recitire_esuata and not incomplet
    sufix = (f"; CITIRE_INCOMPLETA ({', '.join(motive) or 'derulare'})" if incomplet else "") + ("; RECITIRE_ESUATA" if recitire_esuata else "")
    if not lot:
        if p["confirmat_gol"] and not recitire_esuata and not incomplet:
            nota = "FARA_MESAJE (doar randuri de sistem)" + ("; GOL: reperul anterior nu e in fereastra" if gol else "")
        elif p["citite"] == 0:
            nota = "ZERO_RANDURI: nicio linie citita (conversatia nu e confirmata goala)" + sufix
        else:
            nota = f"NIMIC_PERSISTABIL: {p['citite']} randuri citite{nota_numar(nr)}" + sufix + ("; GOL" if gol else "")
        complet = complet and p["confirmat_gol"]
        rez["progres"] = _progres_sigur(baza, contact_id, cont, None, complet, gol, nota, log)
        rez["complet"] = complet
        rez["ok"] = rez["progres"] in ("SALVAT", "REPER_VECHI")
        if gol and rez["progres"] != "SALVAT": rez["gol_nesemnalat"] = True
        log(json.dumps(rez, ensure_ascii=False)); return rez
    try:
        r = J.mesaje_scrie(baza, contact_id, cont, lot)
    except (J.EroareBaza, ValueError) as e:
        # progresul NU se misca (reperul ramane cel vechi): urmatoarea trecere reciteste fereastra
        return fara_lot("SCRIERE", f"{type(e).__name__}: {str(e)[:120]}")
    if not (isinstance(r, dict) and r.get("ok") is True):
        return fara_lot("SCRIERE", json.dumps(r, ensure_ascii=False)[:160])
    rez.update({"inserate": r.get("inserate"), "existente": r.get("existente"), "diferite": len(r.get("diferite") or [])})
    nota = f"CITIT {p['citite']}: persistate {len(lot)} (noi {r.get('inserate')}, existente {r.get('existente')}, diferite {len(r.get('diferite') or [])}){nota_numar(nr)}{sufix}"
    if gol: nota = f"GOL: reperul anterior nu e in fereastra de {p['citite']}; " + nota
    if not complet: nota = "INCOMPLET; " + nota
    # progresul DOAR acum, dupa persistarea confirmata (ok=true); reperul = cea mai noua cheie PERSISTATA, doar daca nimic tranzitoriu n-a lipsit
    reper_nou = p["reper_nou"]["cheie_sursa"] if poate_muta_reperul else None
    rez["progres"] = _progres_sigur(baza, contact_id, cont, reper_nou, complet, gol, nota, log)
    rez["reper_mutat"] = reper_nou is not None and rez["progres"] == "SALVAT"
    rez["complet"] = complet
    rez["ok"] = rez["progres"] in ("SALVAT", "REPER_VECHI")
    if gol and rez["progres"] != "SALVAT": rez["gol_nesemnalat"] = True
    log(json.dumps(rez, ensure_ascii=False)); return rez


def o_trecere(baza, cititori, n=40, doar_cont=None, log=print):
    """O trecere peste lista alba. cititori = {cont: cititor}; un cont fara cititor e sarit si semnalat. Intoarce {lista_ok, eroare, rezultate}.
    Intai matura lacatele expirate in 'expediere' (devin incert: owner-ul le vede in ecran), apoi colecteaza. O exceptie neasteptata pe o conversatie e
    inregistrata pe ea si trecerea continua cu urmatoarea. Lista alba ilizibila = lista_ok False (NU „zero conversatii”)."""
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
            rez.append({"cont": rand.get("cont"), "contact_id": rand.get("contact_id"), "ok": False, "eroare": "FARA_CITITOR (portul CDP al contului nu e configurat / tab ocupat)"})
            log(json.dumps(rez[-1], ensure_ascii=False)); continue
        try:
            rez.append(colecteaza_conversatia(baza, c, rand, n=n, log=log))
        except Exception as e:  # plasa de siguranta: o conversatie nu opreste trecerea
            rez.append({"cont": rand.get("cont"), "contact_id": rand.get("contact_id"), "ok": False, "eroare": f"NEASTEPTAT: {type(e).__name__}: {str(e)[:120]}"})
            log(json.dumps(rez[-1], ensure_ascii=False))
    return {"lista_ok": True, "eroare": None, "rezultate": rez}


def cod_iesire(trecere):
    """0 = lista citita si toate conversatiile ok (fara gol nesemnalat); 1 = cel putin o conversatie esuata; 3 = lista alba ilizibila (BD)."""
    if not trecere.get("lista_ok"): return 3
    if any(not r.get("ok") or r.get("gol_nesemnalat") for r in trecere.get("rezultate") or []): return 1
    return 0


# ----------------------------------------------------------------------------------------------------------------------- cititorul real (Playwright, CDP loopback)
_JS_RAND = None


def _js_extractor():
    global _JS_RAND
    if _JS_RAND is None:
        with open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "wa_extrage_rand.js"), encoding="utf-8") as f:
            t = f.read()
        _JS_RAND = "\n".join(l for l in t.splitlines() if not l.lstrip().startswith("//")).strip()
    return _JS_RAND


class LacatTab:
    """Exclusivitatea tab-ului unui cont pe durata trecerii: fisierul <dosar>/wa_tab_<cont>.lock creat cu O_EXCL (pid + ora). Ocupat = RuntimeError(TAB_OCUPAT);
    un lacat ramas de la un proces mort NU se sparge automat (verificare umana). Fara WA_LACAT_TAB_DIR = fara lacat (documentat)."""

    def __init__(self, dosar, cont):
        self.cale = os.path.join(dosar, f"wa_tab_{cont}.lock") if dosar else None; self.luat = False

    def ia(self):
        if not self.cale: return self
        os.makedirs(os.path.dirname(self.cale), exist_ok=True)
        try: fd = os.open(self.cale, os.O_WRONLY | os.O_CREAT | os.O_EXCL)
        except FileExistsError: raise RuntimeError(f"TAB_OCUPAT ({os.path.basename(self.cale)})") from None
        with os.fdopen(fd, "w", encoding="utf-8") as f: f.write(json.dumps({"pid": os.getpid(), "la": J.iso(datetime.datetime.now(J.UTC)), "de": "wa_colector"}))
        self.luat = True; return self

    def elibereaza(self):
        if self.luat:
            try: os.unlink(self.cale)
            except OSError: pass
            self.luat = False


class CititorCdp:
    """Citeste conversatii din tab-ul web.whatsapp.com al unui Edge deschis cu CDP pe loopback (portul din WA_CDP_<CONT>). DOAR citire: nu scrie in caseta,
    nu trimite, nu descarca, nu apasa Escape. Selectoarele = cele din uneltele existente (wa_comun), NEVALIDATE pe WhatsApp real in acest PR."""

    MAX_PASI = 12

    def __init__(self, port, cont=None, dosar_lacat=None):
        if not str(port).isdigit(): raise ValueError("portul CDP trebuie sa fie numeric")
        self.port = str(port); self._p = None; self.page = None; self._titlu = None; self._numar = None; self._eticheta = None
        self._lacat = LacatTab(dosar_lacat, cont or "cont")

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

    def _titlu_acum(self):
        return self.page.locator("#main header span[dir='auto']").first.inner_text(timeout=20000)

    def _verifica_identitatea(self):
        """Titlul antetului e tot cel confirmat la deschidere (alt proces n-a schimbat conversatia in tab)."""
        t = self._titlu_acum()
        if t != self._titlu or not antet_confirma(t, self._numar, self._eticheta): raise RuntimeError("ABORT_CONVERSATIA_SCHIMBATA")

    def deschide(self, cont, numar, eticheta=None):
        page = self.page
        if J.norm_numar(numar) is None: raise RuntimeError("ABORT_NUMAR_INVALID")
        self._titlu = None; self._numar = J.norm_numar(numar); self._eticheta = eticheta
        page.goto(f"https://web.whatsapp.com/send?phone={self._numar}", wait_until="domcontentloaded", timeout=120000)
        try: page.locator("#main header").first.wait_for(timeout=120000)
        except Exception as e: raise RuntimeError("ABORT_CONVERSATIA_NU_S_A_DESCHIS") from e
        page.wait_for_timeout(1500)
        # DOAR elementul de identitate (titlul conversatiei), nu toate liniile antetului (starea „online”, „scrie...” etc.)
        titlu = self._titlu_acum()
        if not antet_confirma(titlu, numar, eticheta): raise RuntimeError("ABORT_WRONG_CHAT")
        self._titlu = titlu
        return titlu

    def _instantaneu(self):
        self._verifica_identitatea()
        r = self.page.locator("#main [role='row']").evaluate_all(_js_extractor())
        self._verifica_identitatea()
        if not isinstance(r, list): raise RuntimeError("EXTRACTOR_RASPUNS_INVALID")
        return r

    def mesaje(self, n):
        """Ultimele >= n randuri, acumulate DUPA CHEIE pe parcursul derularii (DOM virtualizat). {randuri, incomplet, motiv}."""
        if self._titlu is None: raise RuntimeError("ABORT_CONVERSATIA_NEDESCHISA")
        page = self.page
        acum, _, _ = imbina([], self._instantaneu())
        for pas in range(self.MAX_PASI):
            if len({cheie_rand(r) for r in acum if cheie_rand(r)}) >= n: break
            page.locator("#main [role='row']").first.scroll_into_view_if_needed(); page.mouse.wheel(0, -3000); page.wait_for_timeout(1200)
            acum, noi, continuu = imbina(acum, self._instantaneu())
            if not continuu: return {"randuri": acum[-max(n, 1):], "incomplet": True, "motiv": "DERULARE_DISCONTINUA"}
            if noi == 0:
                page.wait_for_timeout(1500)
                acum, noi, continuu = imbina(acum, self._instantaneu())
                if not continuu: return {"randuri": acum[-max(n, 1):], "incomplet": True, "motiv": "DERULARE_DISCONTINUA"}
                if noi == 0: break     # inceputul conversatiei (sau nimic mai vechi incarcat): fereastra are mai putin de n mesaje
        return {"randuri": acum, "incomplet": False, "motiv": None}


def cititori_din_mediu():
    out = {}
    dosar = os.environ.get("WA_LACAT_TAB_DIR", "").strip() or None
    for cont, var in (("owner", "WA_CDP_OWNER"), ("asistent", "WA_CDP_ASISTENT")):
        port = os.environ.get(var, "").strip()
        if port: out[cont] = CititorCdp(port, cont, dosar)
    return out


def main(argv=None):
    ap = argparse.ArgumentParser(prog="wa_colector", description="Colectorul WhatsApp (20270209a)")
    g = ap.add_mutually_exclusive_group(required=True); g.add_argument("--o-data", action="store_true"); g.add_argument("--interval", type=int)
    ap.add_argument("--n", type=int, default=40); ap.add_argument("--doar-cont", choices=J.CONTURI)
    a = ap.parse_args(argv)
    n = max(5, min(a.n, 200))
    try: baza = J.Baza()
    except J.EroareBaza as e: print(json.dumps({"ok": False, "cod": "BD", "mesaj": str(e)})); return 3
    cititori = cititori_din_mediu()
    if not cititori: print(json.dumps({"ok": False, "cod": "FARA_CITITOR", "mesaj": "WA_CDP_OWNER / WA_CDP_ASISTENT lipsesc"})); return 2
    while True:
        inceput = datetime.datetime.now(J.UTC)
        deschise = {}
        try:
            for cont, c in cititori.items():
                try: deschise[cont] = c.__enter__()
                except Exception as e: print(json.dumps({"cont": cont, "ok": False, "eroare": f"BROWSER: {type(e).__name__}: {str(e)[:120]}"}))
            t = o_trecere(baza, deschise, n=n, doar_cont=a.doar_cont)
            rez = t["rezultate"]
            cod = cod_iesire(t)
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
