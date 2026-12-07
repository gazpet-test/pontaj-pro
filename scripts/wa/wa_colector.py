# Colectorul WhatsApp: proces pe server, independent de Claude, care aduce periodic in BD mesajele noi DOAR din conversatiile din lista alba
# (wa.srv_lista_alba: contactele active cu fire nedeschis-inchise), cu fereastra suprapusa, deduplicare in BD si progres salvat DOAR dupa persistare.
# Specificatia: docs/wa/CONTINUITATE_WHATSAPP.md §3. Ce se citeste e CONTINUT EXTERN: se stocheaza, nu se interpreteaza, nu se executa.
#   python -I -X utf8 wa_colector.py --o-data [--n 40] [--doar-cont owner|asistent]        # o trecere, apoi iese (pentru Task Scheduler)
#   python -I -X utf8 wa_colector.py --interval 300 [--n 40]                               # bucla (Ctrl+C opreste)
# Conexiunea: WA_DB_DSN (forma URI, fara parola) + pgpass; browserul: WA_CDP_OWNER / WA_CDP_ASISTENT = portul CDP (loopback) al fiecarui cont — fara valori
#   implicite (lipsa = contul e sarit si semnalat). Jurnalul local: o linie pe conversatie pe stdout (fara textul mesajelor).
# Completitudinea (L12 / L18): fiecare rand inspectat intra intr-o singura categorie — persistabil, nemesaj (rand de sistem: fara id si fara ora), fara_ora
#   (id fara ora citibila / ora inexistenta), cheie_invalida, eroare_dom (evaluarea a esuat) — si suma lor = randurile citite (invariant verificat). Textele
#   peste limita se trunchiaza SEMNALAT (trunchiate). „Complet” = fara erori, fara randuri nepersistabile, fara trunchieri, reperul anterior gasit.
#   O eroare de DOM / o recitire esuata NU muta reperul (urmatoarea trecere reciteste); un rand structural nepersistabil (fara ora) e raportat, nu ascuns.
# Golul: daca reperul anterior (ultima cheie persistata) nu e in fereastra citita, se reciteste o fereastra de 3 ori mai mare; daca tot nu e, golul se
#   SEMNALEAZA in BD (gol_semnalat_la + nota), nu se ascunde. Progresul: raspunsul BD e verificat (SALVAT / REPER_VECHI = alt colector a mers mai departe /
#   NESALVAT); o conversatie e „ok” doar cu mesajele persistate SI progresul confirmat. Efect secundar cunoscut: deschiderea conversatiei marcheaza mesajele
#   ca citite in WhatsApp.
import os, re, sys, time, json, argparse, datetime
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import wa_jurnal as J

TIP_DIN_INFO = {"text": "text", "poza": "poza", "document": "document", "vocal": "vocal", "video": "video", "sticker": "sticker", "altul": "altul"}
LIMITA_TEXT, LIMITA_ATASAMENT = 20000, 300
CATEGORII = ("persistabile", "nemesaj", "fara_ora", "cheie_invalida", "eroare_dom")
# marcajele de directie invizibile pe care WhatsApp le pune in jurul numerelor din antet (LRM / RLM / LRE..PDF / LRI..PDI)
_MARCAJE = "".join(map(chr, (0x200E, 0x200F, 0x202A, 0x202B, 0x202C, 0x202D, 0x202E, 0x2066, 0x2067, 0x2068, 0x2069)))


# ----------------------------------------------------------------------------------------------------------------------- logica pura (testabila)
def clasifica_rand(info):
    """Un rand citit ({id, pre, out, tip, text, doc} sau {eroare}) -> (categorie, mesaj | None, trunchiat). Categoria e una din CATEGORII."""
    if not isinstance(info, dict) or info.get("eroare"): return "eroare_dom", None, False
    cheie = (info.get("id") or "").strip()
    pre = info.get("pre") or ""
    if not cheie and not pre.strip(): return "nemesaj", None, False
    if not J.RE_CHEIE_SURSA.match(cheie) or cheie.startswith("trimitere:"): return "cheie_invalida", None, False   # 'trimitere:' e rezervat jurnalului trimiterilor
    ora, _exp = J.ora_din_pre(pre)
    if ora is None: return "fara_ora", None, False
    tip = TIP_DIN_INFO.get(info.get("tip") or "altul", "altul")
    text = (info.get("text") or "").strip() or None
    doc = (info.get("doc") or "").strip() or None
    trunchiat = False
    if text is not None and len(text) > LIMITA_TEXT: text = text[:LIMITA_TEXT]; trunchiat = True
    if doc is not None and len(doc) > LIMITA_ATASAMENT: doc = doc[:LIMITA_ATASAMENT]; trunchiat = True
    m = {"cheie_sursa": cheie, "directie": "trimis" if info.get("out") else "primit", "ora_mesaj": J.iso(ora), "tip": tip}
    if text is not None: m["text"] = text
    if doc is not None: m["atasament_ref"] = doc
    return "persistabile", m, trunchiat


def rand_spre_mesaj(info):
    """Compatibilitate: doar mesajul (None daca randul nu e persistabil)."""
    return clasifica_rand(info)[1]


def planifica(randuri, reper_cheie):
    """randuri = lista de randuri citite (de la vechi la nou). Intoarce un dict:
    lot (mesajele persistabile in ordinea citirii, fara dubluri de cheie), numar (pe categorii + trunchiate + dubluri), reper_gasit, reper_nou (cel mai nou din lot),
    complet. Invariant: suma categoriilor = len(randuri) (altfel AssertionError: un rand nu poate disparea)."""
    numar = {c: 0 for c in CATEGORII}; numar["trunchiate"] = 0; numar["dubluri"] = 0
    lot, vazute = [], set()
    for r in randuri:
        cat, m, tr = clasifica_rand(r)
        numar[cat] += 1
        if m is None: continue
        if m["cheie_sursa"] in vazute: numar["dubluri"] += 1; continue   # acelasi mesaj de doua ori in DOM (virtualizare): o singura data in lot
        vazute.add(m["cheie_sursa"]); lot.append(m)
        if tr: numar["trunchiate"] += 1
    assert sum(numar[c] for c in CATEGORII) == len(randuri), "un rand citit nu a fost numarat"
    reper_gasit = reper_cheie is None or reper_cheie in vazute
    nepersistabile = numar["fara_ora"] + numar["cheie_invalida"] + numar["eroare_dom"]
    return {"lot": lot, "numar": numar, "reper_gasit": reper_gasit, "reper_nou": lot[-1] if lot else None,
            "complet": reper_gasit and nepersistabile == 0 and numar["trunchiate"] == 0, "citite": len(randuri)}


def nota_numar(n):
    """Rezumatul numaratorilor pentru nota din BD (fara texte)."""
    parti = [f"{k} {n[k]}" for k in ("nemesaj", "fara_ora", "cheie_invalida", "eroare_dom", "trunchiate", "dubluri") if n.get(k)]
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
    rez = {"cont": cont, "contact_id": contact_id, "ok": False, "complet": False}

    def fara_lot(eticheta, e):
        rez["eroare"] = f"{eticheta}: {type(e).__name__}: {str(e)[:120]}"
        rez["progres"] = _progres_sigur(baza, contact_id, cont, None, False, False, rez["eroare"], log)
        log(json.dumps(rez, ensure_ascii=False)); return rez

    try:
        cititor.deschide(cont, rand_lista["numar"], rand_lista.get("eticheta_wa"))
    except Exception as e:
        return fara_lot("DESCHIDERE", e)
    try:
        randuri = cititor.mesaje(n)
    except Exception as e:
        return fara_lot("CITIRE", e)
    p = planifica(randuri, reper)
    recitire_esuata = False
    if not p["reper_gasit"] and n < 500:
        try:
            randuri2 = cititor.mesaje(min(500, n * 3))
            p = planifica(randuri2, reper)
        except Exception as e:
            # recitirea a picat: lotul primei citiri se persista, dar golul NU e dovedit (nu stim) si reperul NU se muta
            recitire_esuata = True; rez["eroare_recitire"] = f"RECITIRE: {type(e).__name__}: {str(e)[:120]}"
    lot, nr = p["lot"], p["numar"]
    gol = (not p["reper_gasit"]) and not recitire_esuata
    rez.update({"citite": p["citite"], "valide": len(lot), **{k: nr[k] for k in nr}, "gol": gol, "recitire_esuata": recitire_esuata})
    complet = p["complet"] and not recitire_esuata
    # reperul se muta DOAR daca nimic tranzitoriu n-a lipsit (eroare de DOM / recitire esuata): altfel urmatoarea trecere reciteste de la reperul vechi
    poate_muta_reperul = nr["eroare_dom"] == 0 and not recitire_esuata
    if not lot:
        if p["citite"] == 0 and not recitire_esuata:
            nota = "FARA_MESAJE (conversatie goala)" + ("; GOL: reperul anterior nu e in fereastra" if gol else "")
        else:
            nota = f"NIMIC_PERSISTABIL: {p['citite']} randuri citite{nota_numar(nr)}" + ("; RECITIRE_ESUATA" if recitire_esuata else "") + ("; GOL" if gol else "")
        rez["progres"] = _progres_sigur(baza, contact_id, cont, None, complet, gol, nota, log)
        rez["complet"] = complet
        rez["ok"] = rez["progres"] in ("SALVAT", "REPER_VECHI")
        if gol and rez["progres"] != "SALVAT": rez["gol_nesemnalat"] = True
        log(json.dumps(rez, ensure_ascii=False)); return rez
    try:
        r = J.mesaje_scrie(baza, contact_id, cont, lot)
    except (J.EroareBaza, ValueError) as e:
        # progresul NU se misca (reperul ramane cel vechi): urmatoarea trecere reciteste fereastra
        return fara_lot("SCRIERE", e)
    if not (isinstance(r, dict) and r.get("ok") is True):
        rez["eroare"] = "SCRIERE: " + json.dumps(r, ensure_ascii=False)[:160]
        rez["progres"] = _progres_sigur(baza, contact_id, cont, None, False, False, rez["eroare"], log)
        log(json.dumps(rez, ensure_ascii=False)); return rez
    rez.update({"inserate": r.get("inserate"), "existente": r.get("existente"), "diferite": len(r.get("diferite") or [])})
    nota = f"CITIT {p['citite']}: persistate {len(lot)} (noi {r.get('inserate')}, existente {r.get('existente')}, diferite {len(r.get('diferite') or [])}){nota_numar(nr)}"
    if recitire_esuata: nota = "RECITIRE_ESUATA (golul nedovedit, reperul pastrat); " + nota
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
    """O trecere peste lista alba. cititori = {cont: cititor}; un cont fara cititor e sarit si semnalat. Intoarce lista rezumatelor.
    Intai matura lacatele expirate in 'expediere' (devin incert: owner-ul le vede in ecran), apoi colecteaza. O exceptie neasteptata pe o conversatie e
    inregistrata pe ea si trecerea continua cu urmatoarea."""
    try:
        m = J.lacate_expirate(baza)
        if isinstance(m, dict) and m.get("incerte"): log(json.dumps({"lacate_expirate": m}, ensure_ascii=False))
        elif not (isinstance(m, dict) and m.get("ok") is True): log(json.dumps({"lacate_expirate": "RASPUNS_NEASTEPTAT"}))
    except J.EroareBaza as e:
        log(json.dumps({"lacate_expirate": "EROARE " + str(e)[:200]}))
    try: lista = J.lista_alba(baza)
    except J.EroareBaza as e:
        log(json.dumps({"lista_alba": "EROARE " + str(e)[:200]})); return []
    rez = []
    for rand in lista:
        if doar_cont and rand.get("cont") != doar_cont: continue
        c = cititori.get(rand.get("cont"))
        if c is None:
            rez.append({"cont": rand.get("cont"), "contact_id": rand.get("contact_id"), "ok": False, "eroare": "FARA_CITITOR (portul CDP al contului nu e configurat)"})
            log(json.dumps(rez[-1], ensure_ascii=False)); continue
        try:
            rez.append(colecteaza_conversatia(baza, c, rand, n=n, log=log))
        except Exception as e:  # plasa de siguranta: o conversatie nu opreste trecerea
            rez.append({"cont": rand.get("cont"), "contact_id": rand.get("contact_id"), "ok": False, "eroare": f"NEASTEPTAT: {type(e).__name__}: {str(e)[:120]}"})
            log(json.dumps(rez[-1], ensure_ascii=False))
    return rez


# ----------------------------------------------------------------------------------------------------------------------- cititorul real (Playwright, CDP loopback)
class CititorCdp:
    """Citeste conversatii din tab-ul web.whatsapp.com al unui Edge deschis cu CDP pe loopback (portul din WA_CDP_<CONT>). DOAR citire: nu scrie in caseta,
    nu trimite, nu descarca, nu apasa Escape (tab-ul poate fi comun cu alte unelte). Selectoarele = cele din uneltele existente (wa_comun)."""

    def __init__(self, port):
        if not str(port).isdigit(): raise ValueError("portul CDP trebuie sa fie numeric")
        self.port = str(port); self._p = None; self.page = None

    def __enter__(self):
        from playwright.sync_api import sync_playwright
        self._p = sync_playwright().start()
        try: browser = self._p.chromium.connect_over_cdp("http://127.0.0.1:" + self.port)
        except Exception as e: self._p.stop(); raise RuntimeError("ABORT_BROWSER_NOT_RUNNING") from e
        pages = [pg for pg in browser.contexts[0].pages if "web.whatsapp.com" in pg.url]
        if len(pages) != 1: self._p.stop(); raise RuntimeError(f"ABORT_TABURI_WHATSAPP ({len(pages)})")
        self.page = pages[0]
        return self

    def __exit__(self, *a):
        if self._p: self._p.stop()

    def deschide(self, cont, numar, eticheta=None):
        page = self.page
        if J.norm_numar(numar) is None: raise RuntimeError("ABORT_NUMAR_INVALID")
        page.goto(f"https://web.whatsapp.com/send?phone={J.norm_numar(numar)}", wait_until="domcontentloaded", timeout=120000)
        try: page.locator("#main header").first.wait_for(timeout=120000)
        except Exception as e: raise RuntimeError("ABORT_CONVERSATIA_NU_S_A_DESCHIS") from e
        page.wait_for_timeout(1500)
        # DOAR elementul de identitate (titlul conversatiei), nu toate liniile antetului (starea „online”, „scrie...” etc.)
        titlu = page.locator("#main header span[dir='auto']").first.inner_text(timeout=20000)
        if not antet_confirma(titlu, numar, eticheta): raise RuntimeError("ABORT_WRONG_CHAT")
        return titlu

    def mesaje(self, n):
        page = self.page
        rows = page.locator("#main [role='row']")
        for _ in range(12):  # incarca mesaje mai vechi pana avem n randuri (derulare in sus, fara click pe mesaje)
            if rows.count() >= n: break
            c0 = rows.count(); rows.first.scroll_into_view_if_needed(); page.mouse.wheel(0, -3000); page.wait_for_timeout(1200)
            if rows.count() == c0: page.wait_for_timeout(1500)
            if rows.count() == c0: break
        k = rows.count(); out = []
        js = r"""(r) => {
          const q = s => r.querySelector(s);
          const idEl = q('[data-id]'); const id = idEl ? idEl.getAttribute('data-id') : '';
          const pre = (q('[data-pre-plain-text]') || {getAttribute: () => ''}).getAttribute('data-pre-plain-text') || '';
          const out = !!q('[data-icon="tail-out"], .message-out, [aria-label="Tu:"]');
          const txt = [...r.querySelectorAll('span.selectable-text')].map(e => e.innerText.trim()).filter(Boolean).join(' ');
          let doc = '';
          for (const e of r.querySelectorAll('[title]')) { const m = (e.getAttribute('title') || '').match(/^(?:Vezi|Descarcă|Descarca|Deschide|View|Download|Open) „(.+)”$/); if (m) { doc = m[1]; break; } }
          const voice = !!q('[data-icon="audio-play"], [data-icon="ptt-status"], [aria-label*="vocal"], [aria-label*="Voice"], [aria-label*="voice"], audio');
          const video = !!q('[data-icon="media-play"], [data-icon="video-pip"], video');
          const sticker = !!q('img[alt*="tick"]');
          const img = [...r.querySelectorAll('img')].some(i => (i.src || '').startsWith('blob:') && (i.naturalWidth > 60 || i.width > 60));
          return {id, pre, out, txt, doc, voice, video, sticker, img};
        }"""
        for i in range(max(0, k - n), k):
            try: d = rows.nth(i).evaluate(js)
            except Exception as e:
                out.append({"eroare": f"EVALUARE: {type(e).__name__}"}); continue   # numarat ca eroare_dom (nu dispare)
            if d["doc"]: tip = "document"
            elif d["voice"]: tip = "vocal"
            elif d["sticker"]: tip = "sticker"
            elif d["video"]: tip = "video"
            elif d["img"]: tip = "poza"
            elif d["txt"]: tip = "text"
            else: tip = "altul"
            out.append({"id": d["id"], "pre": d["pre"], "out": d["out"], "tip": tip, "text": d["txt"], "doc": d["doc"]})
        return out


def cititori_din_mediu():
    out = {}
    for cont, var in (("owner", "WA_CDP_OWNER"), ("asistent", "WA_CDP_ASISTENT")):
        port = os.environ.get(var, "").strip()
        if port: out[cont] = CititorCdp(port)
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
            rez = o_trecere(baza, deschise, n=n, doar_cont=a.doar_cont)
            print(json.dumps({"trecere": J.iso(inceput), "conversatii": len(rez), "ok": sum(1 for r in rez if r.get("ok")),
                              "complete": sum(1 for r in rez if r.get("complet")), "goluri": sum(1 for r in rez if r.get("gol")),
                              "goluri_nesemnalate": sum(1 for r in rez if r.get("gol_nesemnalat"))}))
        finally:
            for c in deschise.values():
                try: c.__exit__(None, None, None)
                except Exception: pass
        if a.o_data: return 0
        time.sleep(max(30, a.interval))


if __name__ == "__main__":
    sys.exit(main())
