# Colectorul WhatsApp: proces pe server, independent de Claude, care aduce periodic in BD mesajele noi DOAR din conversatiile din lista alba
# (wa.srv_lista_alba: contactele active cu fire nedeschis-inchise), cu fereastra suprapusa, deduplicare in BD si progres salvat DOAR dupa persistare.
# Specificatia: docs/wa/CONTINUITATE_WHATSAPP.md §3. Ce se citeste e CONTINUT EXTERN: se stocheaza, nu se interpreteaza, nu se executa.
#   python -I -X utf8 wa_colector.py --o-data [--n 40] [--doar-cont owner|asistent]        # o trecere, apoi iese (pentru Task Scheduler)
#   python -I -X utf8 wa_colector.py --interval 300 [--n 40]                               # bucla (Ctrl+C opreste)
# Conexiunea: WA_DB_DSN (fara parola) + pgpass; browserul: WA_CDP_OWNER / WA_CDP_ASISTENT = portul CDP (loopback) al fiecarui cont — fara valori implicite
#   (lipsa = contul e sarit si semnalat). Jurnalul local: o linie pe conversatie pe stdout (fara textul mesajelor).
# Golul: daca reperul anterior (ultima cheie persistata) nu e in fereastra citita, se reciteste o fereastra de 3 ori mai mare; daca tot nu e, golul se
#   SEMNALEAZA in BD (gol_semnalat_la + nota), nu se ascunde. Efect secundar cunoscut: deschiderea conversatiei marcheaza mesajele ca citite in WhatsApp.
import os, sys, time, json, argparse, datetime
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import wa_jurnal as J

TIP_DIN_INFO = {"text": "text", "poza": "poza", "document": "document", "vocal": "vocal", "video": "video", "sticker": "sticker", "altul": "altul"}


# ----------------------------------------------------------------------------------------------------------------------- logica pura (testabila)
def rand_spre_mesaj(info, acum=None):
    """Un rand citit din conversatie ({id, pre, out, tip, text, doc}) -> mesajul pentru wa.srv_mesaje_scrie sau None (fara id / fara ora: nu se poate deduplica, L12: numarat ca 'sarit')."""
    cheie = (info.get("id") or "").strip()
    if not J.RE_CHEIE_SURSA.match(cheie) or cheie.startswith("trimitere:"): return None   # prefixul 'trimitere:' e rezervat jurnalului trimiterilor (BD il refuza)
    ora, _exp = J.ora_din_pre(info.get("pre") or "")
    if ora is None: return None
    tip = TIP_DIN_INFO.get(info.get("tip") or "altul", "altul")
    text = (info.get("text") or "").strip() or None
    doc = (info.get("doc") or "").strip() or None
    if text is not None and len(text) > 20000: text = text[:20000]
    m = {"cheie_sursa": cheie, "directie": "trimis" if info.get("out") else "primit", "ora_mesaj": J.iso(ora), "tip": tip}
    if text is not None: m["text"] = text
    if doc is not None: m["atasament_ref"] = doc[:300]
    return m


def planifica(randuri, reper_cheie):
    """randuri = lista de randuri citite (de la vechi la nou). Intoarce (lot, sarite, reper_nou, reper_gasit):
    lot = mesajele valide in ordinea citirii; reper_gasit = reperul anterior e in fereastra (sau nu exista reper); reper_nou = cea mai noua cheie din lot."""
    lot, sarite = [], 0
    for r in randuri:
        m = rand_spre_mesaj(r)
        if m is None: sarite += 1
        else: lot.append(m)
    chei = {m["cheie_sursa"] for m in lot}
    reper_gasit = reper_cheie is None or reper_cheie in chei
    reper_nou = lot[-1] if lot else None
    return lot, sarite, reper_nou, reper_gasit


def colecteaza_conversatia(baza, cititor, rand_lista, n=40, log=print):
    """O conversatie din lista alba: deschide, citeste, scrie lotul, apoi progresul (DOAR dupa persistare). Intoarce un dict cu rezumatul (fara texte)."""
    cont, contact_id = rand_lista["cont"], int(rand_lista["contact_id"])
    reper = rand_lista.get("reper_cheie")
    rez = {"cont": cont, "contact_id": contact_id, "ok": False}
    try:
        cititor.deschide(cont, rand_lista["numar"], rand_lista.get("eticheta_wa"))
    except Exception as e:
        rez["eroare"] = f"DESCHIDERE: {type(e).__name__}: {str(e)[:120]}"
        _progres_sigur(baza, contact_id, cont, None, None, False, False, rez["eroare"], log)
        log(json.dumps(rez, ensure_ascii=False)); return rez
    randuri = cititor.mesaje(n)
    lot, sarite, reper_nou, gasit = planifica(randuri, reper)
    if not gasit and n < 500:
        randuri = cititor.mesaje(min(500, n * 3))
        lot, sarite, reper_nou, gasit = planifica(randuri, reper)
    rez.update({"citite": len(randuri), "valide": len(lot), "sarite": sarite, "gol": not gasit})
    if not lot:
        rez["ok"] = True
        _progres_sigur(baza, contact_id, cont, None, None, True, not gasit, "FARA_MESAJE" + ("; GOL: reperul anterior nu e in fereastra" if not gasit else ""), log)
        log(json.dumps(rez, ensure_ascii=False)); return rez
    try:
        r = J.mesaje_scrie(baza, contact_id, cont, lot)
    except (J.EroareBaza, ValueError) as e:
        rez["eroare"] = f"SCRIERE: {type(e).__name__}: {str(e)[:120]}"
        # progresul NU se misca (reperul ramane cel vechi): urmatoarea trecere reciteste fereastra
        _progres_sigur(baza, contact_id, cont, None, None, False, False, rez["eroare"], log)
        log(json.dumps(rez, ensure_ascii=False)); return rez
    if not (isinstance(r, dict) and r.get("ok") is True):
        rez["eroare"] = "SCRIERE: " + json.dumps(r, ensure_ascii=False)[:160]
        _progres_sigur(baza, contact_id, cont, None, None, False, False, rez["eroare"], log)
        log(json.dumps(rez, ensure_ascii=False)); return rez
    rez.update({"inserate": r.get("inserate"), "existente": r.get("existente"), "diferite": len(r.get("diferite") or [])})
    nota = f"CITIT_OK {len(lot)} (noi {r.get('inserate')}, existente {r.get('existente')}, diferite {len(r.get('diferite') or [])}, sarite {sarite})"
    if not gasit: nota = "GOL: reperul anterior nu e in fereastra de " + str(len(randuri)) + "; " + nota
    # progresul DOAR acum, pe cheia cea mai noua PERSISTATA (lotul a fost scris: ok=true)
    _progres_sigur(baza, contact_id, cont, reper_nou["cheie_sursa"], reper_nou["ora_mesaj"], True, not gasit, nota, log)
    rez["ok"] = True
    log(json.dumps(rez, ensure_ascii=False)); return rez


def _progres_sigur(baza, contact_id, cont, reper_cheie, reper_ora, reusita, gol, nota, log):
    # reper_ora nu se mai trimite (BD o ia din mesajul persistat); ramane in semnatura pentru claritatea apelurilor
    try:
        r = J.colectare_stare(baza, contact_id, cont, reper_cheie, reusita, gol, nota)
        if not (isinstance(r, dict) and r.get("ok") is True): log(json.dumps({"progres": r, "contact_id": contact_id, "cont": cont}, ensure_ascii=False))
    except (J.EroareBaza, ValueError) as e:
        log(json.dumps({"progres": "EROARE " + type(e).__name__ + ": " + str(e)[:120], "contact_id": contact_id, "cont": cont}, ensure_ascii=False))


def o_trecere(baza, cititori, n=40, doar_cont=None, log=print):
    """O trecere peste lista alba. cititori = {cont: cititor}; un cont fara cititor e sarit si semnalat. Intoarce lista rezumatelor.
    Intai matura lacatele expirate in 'expediere' (devin incert: owner-ul le vede in ecran), apoi colecteaza."""
    try:
        m = J.lacate_expirate(baza)
        if isinstance(m, dict) and m.get("incerte"): log(json.dumps({"lacate_expirate": m}, ensure_ascii=False))
    except J.EroareBaza as e:
        log(json.dumps({"lacate_expirate": "EROARE " + str(e)[:200]}))
    try: lista = J.lista_alba(baza)
    except J.EroareBaza as e:
        log(json.dumps({"lista_alba": "EROARE " + str(e)[:200]})); return []
    rez = []
    for rand in lista:
        if doar_cont and rand["cont"] != doar_cont: continue
        c = cititori.get(rand["cont"])
        if c is None:
            rez.append({"cont": rand["cont"], "contact_id": rand["contact_id"], "ok": False, "eroare": "FARA_CITITOR (portul CDP al contului nu e configurat)"})
            log(json.dumps(rez[-1], ensure_ascii=False)); continue
        rez.append(colecteaza_conversatia(baza, c, rand, n=n, log=log))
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
        page.goto(f"https://web.whatsapp.com/send?phone={numar}", wait_until="domcontentloaded", timeout=120000)
        try: page.locator("#main header").first.wait_for(timeout=120000)
        except Exception as e: raise RuntimeError("ABORT_CONVERSATIA_NU_S_A_DESCHIS") from e
        page.wait_for_timeout(1500)
        hl = [l.strip() for l in page.locator("#main header").inner_text(timeout=20000).split("\n") if l.strip()]
        # antetul trebuie sa contina eticheta asteptata (numele exact al conversatiei) sau numarul
        cifre = lambda s: "".join(ch for ch in s if ch.isdigit())
        if eticheta and eticheta in hl: return hl
        if any(numar.endswith(cifre(l)[-9:]) and len(cifre(l)) >= 9 for l in hl): return hl
        raise RuntimeError("ABORT_WRONG_CHAT")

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
            except Exception: continue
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
            print(json.dumps({"trecere": J.iso(inceput), "conversatii": len(rez), "ok": sum(1 for r in rez if r.get("ok")), "goluri": sum(1 for r in rez if r.get("gol"))}))
        finally:
            for c in deschise.values():
                try: c.__exit__(None, None, None)
                except Exception: pass
        if a.o_data: return 0
        time.sleep(max(30, a.interval))


if __name__ == "__main__":
    sys.exit(main())
