# Propunerea listei de urmarire WhatsApp (runda 3, decizia owner-ului 09.12.2026: persoanele cu care contul ASISTENTULUI are deja conversatii individuale
# intra in lista; grupurile NU acum). Unealta DOAR citeste si scrie un CSV de previzualizare; inserarea in wa_contacte / wa_fire o face coordonatorul.
#   python -I -X utf8 scripts/wa/wa_lista_propunere.py --iesire <fisier.csv> [--port <CDP>]        (implicit portul din WA_CDP_ASISTENT)
# Ce face in pagina: NIMIC apasat, nicio conversatie deschisa (deschiderea ar marca mesajele citite si ar schimba conversatia din tab); doar derularea barei
# laterale (#pane-side) de sus pana jos ca sa vada toate randurile virtualizate, apoi pozitia initiala refacuta. Tine lacatul tab-ului (WA_LACAT_TAB_DIR,
# obligatoriu, ca toate uneltele care folosesc tab-ul). Fara BD: rolul wa_colector nu are SELECT pe wa_contacte (20270209a, verificat in postconditii) -> coloana
# deja_in_lista ramane goala (necunoscut, nu „nu”).
# Cele doua surse (DOM-ul real din 09.12.2026, sondat doar citire):
#   * bara laterala = numele AFISATE (#pane-side [role=row] [data-testid=cell-frame-title] span[title]); filtrul „Toate” activ si cautarea goala, altfel refuz;
#     lista e virtualizata (~24 de randuri randate din 28): randurile citite trebuie sa fie EXACT cat spune grila (aria-rowcount), altfel refuz;
#     randurile nu au niciun semn sigur de tip (un grup cunoscut aparea fara avatar de grup si fara „Expeditor:” in previzualizare);
#   * stocarea locala a WhatsApp Web (IndexedDB model-storage, doar citire; aceleasi date pe care le arata „Detalii contact”): conversatiile (chat: id cu
#     sufixul @g.us = grup, @lid / @c.us = individuala, @newsletter = canal), contactele (nume salvat, phoneNumber „<cifre>@c.us”), subiectele grupurilor,
#     contul propriu (localStorage last-wid-md). Un nume afisat se leaga de o conversatie DOAR daca e unic in bara SI se potriveste cu exact o conversatie;
#     altfel „neclar” (nepropus, numarat). Numarul vine din contactul conversatiei, validat cu regula wa_contacte (J.norm_numar); colectorul il
#     reverifica oricum in „Detalii contact” la fiecare citire (alt numar = nimic citit). Lipsa / forma necunoscuta = „număr nedeterminat”.
# Iesirea: CSV UTF-8 (cu BOM, pentru Excel) DOAR cu conversatiile individuale: nume_afisat, numar, sursa_numar, deja_in_lista, observatii (numarul intreg
# DOAR aici); pe ecran un rezumat JSON (numaratori pe tipuri si motive, numerele MASCATE, niciun nume). Celulele care incep cu = + - @ (formule in Excel)
# primesc un apostrof in fata si observatia „neutralizat_formula”.
# Codul de iesire: 0 = CSV scris; 2 = configurare (port, lacat, iesire); 3 = bara / stocarea ilizibila sau instabila (nimic scris); 1 = eroare neasteptata.
import os, re, sys, csv, json, argparse
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import wa_jurnal as J

NEDETERMINAT = "număr nedeterminat"
MAX_PASI_BARA = 80
RE_EU = re.compile(r"\((Tu|You)\)$")
RE_NUMERIC = re.compile(r"[+0-9 ()\-.]{8,30}")
RE_NUMAR_CONTACT = re.compile(r"^(\d{8,15})@(c\.us|s\.whatsapp\.net)$")
RE_PROPRIU = re.compile(r'^"?(\d{8,15})[:@]')
_MARCAJE = "".join(map(chr, (0x200E, 0x200F, 0x202A, 0x202B, 0x202C, 0x202D, 0x202E, 0x2066, 0x2067, 0x2068, 0x2069)))


class Ilizibil(Exception):
    """Bara laterala sau stocarea nu pot fi citite sigur: nimic nu se scrie (cod 3)."""


def fara_marcaje(s):
    return (s or "").translate({ord(ch): None for ch in _MARCAJE}).strip()


def mascheaza(nr):
    """Numarul pentru ecran / jurnal: primele 4 cifre si ultimele 2."""
    return nr[:4] + "*" * max(0, len(nr) - 6) + nr[-2:] if nr and len(nr) > 6 else "***"


def _sid(v):
    i = v.get("id") if isinstance(v, dict) else None
    if isinstance(i, dict): i = i.get("_serialized")
    return i if isinstance(i, str) else None


def numar_din_contact(contact):
    """Numarul unui contact din stocare: phoneNumber „<cifre>@c.us” / „@s.whatsapp.net” -> forma canonica (J.norm_numar) sau None."""
    pn = contact.get("phoneNumber") if isinstance(contact, dict) else None
    m = RE_NUMAR_CONTACT.match(pn) if isinstance(pn, str) else None
    return J.norm_numar(m.group(1)) if m else None


def cont_propriu(s):
    m = RE_PROPRIU.match(s.strip()) if isinstance(s, str) else None
    return J.norm_numar(m.group(1)) if m else None


def conversatii(stocare):
    """Conversatiile din stocare -> [{id, tip, nume: set, numar}]: tip grup (@g.us) / individuala (@lid, @c.us) / canal (@newsletter) / alt. Numele unei
    individuale = numele salvat al contactului ei (acelasi id; la @c.us si <cifre>@s.whatsapp.net); numarul = phoneNumber-ul contactului (la @c.us si id-ul).
    Forma neasteptata a stocarii = Ilizibil."""
    if not isinstance(stocare, dict) or stocare.get("eroare"): raise Ilizibil("STOCARE: " + str((stocare or {}).get("eroare") if isinstance(stocare, dict) else "raspuns invalid")[:80])
    for k in ("chat", "contact", "gm"):
        if not isinstance(stocare.get(k), list): raise Ilizibil(f"STOCARE: {k} lipsa")
    contacte = {}
    for c in stocare["contact"]:
        i = _sid(c)
        if i: contacte[i] = c
    subiecte = {_sid(g): g.get("subject") for g in stocare["gm"] if isinstance(g, dict) and _sid(g)}
    out = []
    for ch in stocare["chat"]:
        i = _sid(ch)
        if not i or "@" not in i: raise Ilizibil("STOCARE: conversatie fara id")
        user, srv = i.rsplit("@", 1)
        nume, numar = set(), None
        if srv == "g.us":
            tip = "grup"
            for n in (ch.get("name"), subiecte.get(i)):
                if isinstance(n, str) and n.strip(): nume.add(n)
        elif srv in ("lid", "c.us"):
            tip = "individuala"
            ct = contacte.get(i) or (contacte.get(user + "@s.whatsapp.net") if srv == "c.us" else None) or {}
            if isinstance(ct.get("name"), str) and ct["name"].strip(): nume.add(ct["name"])
            numar = numar_din_contact(ct) or (J.norm_numar(user) if srv == "c.us" and re.fullmatch(r"\d{8,15}", user) else None)
        else:
            tip = "canal" if srv == "newsletter" else "alt"                  # canal / stare (status@broadcast) / liste de difuzare / forme necunoscute
            if isinstance(ch.get("name"), str) and ch["name"].strip(): nume.add(ch["name"])
        out.append({"id": i, "tip": tip, "nume": nume, "numar": numar})
    return out


def propune(titluri, stocare):
    """titluri = numele afisate in bara laterala (in ordine, toate randurile); stocare = ce intoarce _JS_STOCARE. Intoarce (propuneri, rezumat):
    propuneri = [{nume_afisat, numar, sursa_numar, observatii}] DOAR pentru conversatiile individuale legate sigur (nume unic in bara, exact o conversatie
    potrivita, nu contul propriu); rezumat = numaratori pe tipuri si pe motivele „neclar” (nimic nu dispare tacit: suma = randurile barei)."""
    conv = conversatii(stocare)
    propriu = cont_propriu(stocare.get("propriu"))
    if propriu is None: raise Ilizibil("STOCARE: contul propriu necunoscut (nu se poate exclude „Tu”)")
    rez = {"randuri_bara": len(titluri), "individuale": 0, "cu_numar": 0, "fara_numar": 0, "grupuri": 0, "canale": 0, "eu": 0, "alt": 0, "neclare": {}}
    prop = []

    def neclar(motiv): rez["neclare"][motiv] = rez["neclare"].get(motiv, 0) + 1
    for t in titluri:
        if not isinstance(t, str) or not fara_marcaje(t): neclar("fara_titlu"); continue
        if titluri.count(t) > 1: neclar("nume_dublat_in_bara"); continue
        if RE_EU.search(fara_marcaje(t)): rez["eu"] += 1; continue
        cand = [c for c in conv if t in c["nume"]]
        tn = fara_marcaje(t)
        if RE_NUMERIC.fullmatch(tn) and J.norm_numar(tn):
            # titlul numeric (contact nesalvat): conversatia individuala cu acelasi numar, fara nume salvat (altfel bara ar arata numele)
            cand += [c for c in conv if c["tip"] == "individuala" and not c["nume"] and c["numar"] == J.norm_numar(tn) and c not in cand]
        if not cand: neclar("fara_pereche_in_stocare"); continue
        if len(cand) > 1: neclar("nume_ambiguu"); continue
        c = cand[0]
        if c["tip"] == "grup": rez["grupuri"] += 1; continue
        if c["tip"] == "canal": rez["canale"] += 1; continue
        if c["tip"] != "individuala": rez["alt"] += 1; continue
        if c["numar"] is not None and c["numar"] == propriu: rez["eu"] += 1; continue
        rez["individuale"] += 1
        obs = []
        if c["numar"]:
            rez["cu_numar"] += 1
            numeric = RE_NUMERIC.fullmatch(tn) and J.norm_numar(tn) == c["numar"]
            prop.append({"nume_afisat": t, "numar": c["numar"], "sursa_numar": "titlu+stocare_wa" if numeric else "stocare_wa", "observatii": obs})
        else:
            rez["fara_numar"] += 1
            prop.append({"nume_afisat": t, "numar": NEDETERMINAT, "sursa_numar": "", "observatii": obs})
    rez["neclare_total"] = sum(rez["neclare"].values())
    assert rez["individuale"] + rez["grupuri"] + rez["canale"] + rez["eu"] + rez["alt"] + rez["neclare_total"] == len(titluri), "un rand al barei nu a fost numarat"
    return prop, rez


def celula(v):
    """Celula CSV fara formule: textul care incepe cu = + - @ (sau tab / CR) primeste un apostrof in fata. Intoarce (valoare, neutralizat)."""
    v = "" if v is None else str(v)
    return ("'" + v, True) if v[:1] in ("=", "+", "-", "@", "\t", "\r") else (v, False)


def scrie_csv(cale, propuneri):
    """Scrie atomic (fisier temporar + os.replace) CSV-ul de previzualizare. deja_in_lista = gol (rolul wa_colector nu poate citi wa_contacte)."""
    tmp = cale + ".tmp"
    with open(tmp, "w", encoding="utf-8-sig", newline="") as f:
        w = csv.writer(f)
        w.writerow(["nume_afisat", "numar", "sursa_numar", "deja_in_lista", "observatii"])
        for p in propuneri:
            obs = list(p["observatii"])
            rand = []
            for v in (p["nume_afisat"], p["numar"], p["sursa_numar"]):
                x, n = celula(v); rand.append(x)
                if n and "neutralizat_formula" not in obs: obs.append("neutralizat_formula")
            w.writerow(rand + ["", ";".join(obs)])
    os.replace(tmp, cale)


# ------------------------------------------------------------------------------------------------------------------ pagina (Playwright, CDP loopback)
# starea barei: panoul, pozitia initiala, filtrul „Toate” activ (buton aria-pressed din #side), caseta de cautare goala si NUMITORUL listei (aria-rowcount
# al grilei din #pane-side: toate conversatiile, si cele nerandate — DOM-ul real 09.12.2026: 28, cat are si stocarea)
_JS_BARA_STARE = r"""() => {
  const ps = document.querySelector('#pane-side')
  if (!ps) return null
  const toate = [...document.querySelectorAll('#side button[aria-pressed]')].filter((b) => /^(Toate|All)$/.test(String(b.textContent || '').trim()))
  const cautare = [...document.querySelectorAll('#side [contenteditable="true"][role="textbox"], #side input[type="text"]')]
    .map((e) => String(e.value !== undefined && e.tagName === 'INPUT' ? e.value : e.textContent || '').trim())
  const g = ps.querySelectorAll('[role="grid"]')
  const rc = g.length === 1 && /^[0-9]{1,5}$/.test(g[0].getAttribute('aria-rowcount') || '') ? Number(g[0].getAttribute('aria-rowcount')) : null
  return { pozitie: ps.scrollTop, toate: toate.length === 1 && toate[0].getAttribute('aria-pressed') === 'true', cautare_goala: cautare.every((s) => s === ''), total: rc }
}"""
# randurile randate acum: titlul afisat + pozitia absoluta in lista (randurile virtualizate pastreaza aceeasi pozitie la orice derulare)
_JS_BARA_CITESTE = r"""() => {
  const ps = document.querySelector('#pane-side')
  if (!ps) return null
  const sus = ps.getBoundingClientRect().top
  return [...ps.querySelectorAll('[role="row"]')].map((r) => {
    const t = r.querySelector('[data-testid="cell-frame-title"] span[title]')
    return { titlu: t ? t.getAttribute('title') : null, pozitie: Math.round(r.getBoundingClientRect().top - sus + ps.scrollTop) }
  })
}"""
# derularea barei: a = null -> in jos cu ~50% din inaltime; a = numar -> la acea pozitie. Intoarce {inainte, dupa} sau null.
_JS_BARA_DERULEAZA = r"""(a) => {
  const ps = document.querySelector('#pane-side')
  if (!ps) return null
  const inainte = ps.scrollTop
  ps.scrollTop = a === null ? inainte + Math.floor(ps.clientHeight * 0.5) : a
  return { inainte, dupa: ps.scrollTop }
}"""
# stocarea locala (DOAR citire; baza model-storage trebuie sa existe — fara ea indexedDB.open ar crea una goala; o cerere de upgrade e anulata):
# conversatiile, contactele LOR (doar cele cu id-ul unei conversatii, plus perechea <cifre>@s.whatsapp.net a celor @c.us), subiectele grupurilor, contul propriu
_JS_STOCARE = r"""async () => {
  try {
    const dbs = indexedDB.databases ? await indexedDB.databases() : []
    if (!dbs.some((d) => d && d.name === 'model-storage')) return { eroare: 'FARA_MODEL_STORAGE' }
    const db = await new Promise((res, rej) => { const r = indexedDB.open('model-storage'); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); r.onupgradeneeded = () => { r.transaction.abort(); rej(new Error('UPGRADE')) } })
    try {
      // O SINGURA tranzactie readonly pe cele trei magazine: o fotografie coerenta (o actualizare WhatsApp nu poate intra intre citiri; jak r3-r1 P2-4)
      const tx = db.transaction(['chat', 'contact', 'group-metadata'], 'readonly')
      const toate = (s) => new Promise((res, rej) => { const q = tx.objectStore(s).getAll(); q.onsuccess = () => res(q.result); q.onerror = () => rej(q.error) })
      const sid = (v) => (v && typeof v.id === 'string') ? v.id : (v && v.id && typeof v.id._serialized === 'string' ? v.id._serialized : null)
      const [chatR, contactR, gmR] = await Promise.all([toate('chat'), toate('contact'), toate('group-metadata')])
      const chat = chatR.map((c) => ({ id: sid(c), name: typeof c.name === 'string' ? c.name : null }))
      const ids = new Set(); for (const c of chat) { if (c.id) { ids.add(c.id); if (c.id.endsWith('@c.us')) ids.add(c.id.split('@')[0] + '@s.whatsapp.net') } }
      const contact = contactR.filter((c) => ids.has(sid(c))).map((c) => ({ id: sid(c), name: typeof c.name === 'string' ? c.name : null, phoneNumber: typeof c.phoneNumber === 'string' ? c.phoneNumber : null }))
      const gm = gmR.filter((g) => ids.has(sid(g))).map((g) => ({ id: sid(g), subject: typeof g.subject === 'string' ? g.subject : null }))
      return { chat, contact, gm, propriu: localStorage.getItem('last-wid-md') }
    } finally { db.close() }
  } catch (e) { return { eroare: 'STOCARE ' + ((e && e.message) || 'eroare').slice(0, 40) } }
}"""


RECITIRI_CAPAT = 4


def citeste_bara(page, asteapta=700):
    """Toate numele afisate in bara laterala, in ordinea listei: derulare de sus pana jos cu jumatate de ecran (capturile se imbina pe pozitia absoluta a
    randului; la capat se mai citeste de RECITIRI_CAPAT ori, randurile de jos se randeaza cu intarziere), apoi pozitia initiala refacuta (si la eroare).
    Numitorul = aria-rowcount al grilei: randurile citite trebuie sa fie EXACT atatea (L12). Refuz (Ilizibil): bara lipsa / fara numitor, filtrul „Toate”
    inactiv / cautare activa (lista ar fi partiala), limita de pasi, aceeasi pozitie cu alt titlu intre capturi (lista s-a reordonat in timpul citirii),
    numar de randuri diferit de numitor (BARA_INCOMPLETA)."""
    st = page.evaluate(_JS_BARA_STARE)
    if not isinstance(st, dict) or not isinstance(st.get("pozitie"), (int, float)): raise Ilizibil("BARA_LIPSA")
    if st.get("toate") is not True: raise Ilizibil("FILTRU_ACTIV (filtrul „Toate” nu e activ: lista ar fi partiala)")
    if st.get("cautare_goala") is not True: raise Ilizibil("CAUTARE_ACTIVA (lista ar fi partiala)")
    total = st.get("total")
    if not (isinstance(total, int) and not isinstance(total, bool) and total >= 0): raise Ilizibil("BARA_FARA_NUMITOR (aria-rowcount lipsa)")
    vazute = {}

    def citeste():
        rs = page.evaluate(_JS_BARA_CITESTE)
        if not isinstance(rs, list): raise Ilizibil("BARA_LIPSA")
        for r in rs:
            if not (isinstance(r, dict) and isinstance(r.get("pozitie"), (int, float)) and not isinstance(r.get("pozitie"), bool)): raise Ilizibil("BARA_RAND_INVALID")
            p = int(r["pozitie"])
            if p in vazute and vazute[p] != r.get("titlu"): raise Ilizibil("BARA_INSTABILA (lista s-a schimbat in timpul citirii)")
            vazute[p] = r.get("titlu")
    try:
        if page.evaluate(_JS_BARA_DERULEAZA, 0) is None: raise Ilizibil("BARA_LIPSA")
        for _ in range(MAX_PASI_BARA):
            page.wait_for_timeout(asteapta)
            citeste()
            d = page.evaluate(_JS_BARA_DERULEAZA, None)
            if not isinstance(d, dict): raise Ilizibil("BARA_LIPSA")
            if d.get("dupa") == d.get("inainte"):
                for _r in range(RECITIRI_CAPAT):
                    if len(vazute) == total: break
                    page.wait_for_timeout(asteapta * 2); citeste()
                break
        else:
            raise Ilizibil("BARA_LIMITA (capatul listei neatins)")
        # jak r3-r1 P2-4: starea listei REVERIFICATA dupa citire (filtrul, cautarea, numitorul pot fi schimbate de un om / de un mesaj nou in timpul derularii)
        st2 = page.evaluate(_JS_BARA_STARE)
        if not (isinstance(st2, dict) and st2.get("toate") is True and st2.get("cautare_goala") is True and st2.get("total") == total):
            raise Ilizibil("BARA_INSTABILA (filtrul / cautarea / numitorul s-au schimbat in timpul citirii)")
    finally:
        # jak r3-r1 P2-5: refacerea pozitiei VERIFICATA (pozitia efectiva = cea initiala); esecul se raporteaza (daca nu e deja alta eroare in curs)
        r = page.evaluate(_JS_BARA_DERULEAZA, st["pozitie"])
        # scrollTop poate fi fractionar (ecran cu scalare): toleranta de 1 px
        refacut = (isinstance(r, dict) and isinstance(r.get("dupa"), (int, float)) and not isinstance(r.get("dupa"), bool)
                   and abs(r["dupa"] - st["pozitie"]) <= 1)
    if not refacut: raise Ilizibil("BARA_POZITIE_NEREFACUTA (bara laterala nu a revenit la pozitia initiala)")
    if len(vazute) != total: raise Ilizibil(f"BARA_INCOMPLETA (citite {len(vazute)} din {total})")
    return [vazute[p] for p in sorted(vazute)]


def citeste_tot(page, asteapta=700):
    """Bara, apoi stocarea (o singura tranzactie), apoi bara INCA o data: numele afisate trebuie sa fie aceleasi (ca multime cu repetitii; ordinea se poate
    schimba la un mesaj nou) inainte si dupa citirea stocarii, altfel BARA_SCHIMBATA (legarea s-ar face pe stari diferite; jak r3-r1 P2-4). (titluri, stocare)."""
    t1 = citeste_bara(page, asteapta)
    stocare = page.evaluate(_JS_STOCARE)
    t2 = citeste_bara(page, asteapta)
    if sorted(t1, key=lambda x: (x is None, x or "")) != sorted(t2, key=lambda x: (x is None, x or "")):
        raise Ilizibil("BARA_SCHIMBATA (lista s-a schimbat intre citirea barei si a stocarii)")
    return t1, stocare


def main(argv=None):
    ap = argparse.ArgumentParser(prog="wa_lista_propunere", description="Propunerea listei de urmarire WhatsApp (doar citire, CSV de previzualizare)")
    ap.add_argument("--iesire", required=True); ap.add_argument("--port")
    a = ap.parse_args(argv)
    port = (a.port or os.environ.get("WA_CDP_ASISTENT", "")).strip()
    if not port.isdigit(): print(json.dumps({"ok": False, "cod": "CONFIGURARE", "mesaj": "portul CDP al asistentului lipseste (--port / WA_CDP_ASISTENT)"})); return 2
    if not a.iesire.lower().endswith(".csv") or not os.path.isdir(os.path.dirname(os.path.abspath(a.iesire))):
        print(json.dumps({"ok": False, "cod": "CONFIGURARE", "mesaj": "--iesire = un fisier .csv intr-un dosar existent"})); return 2
    try: lacat = J.LacatTab.din_mediu("asistent", "wa_lista_propunere")
    except RuntimeError as e: print(json.dumps({"ok": False, "cod": "CONFIGURARE", "mesaj": str(e)})); return 2
    try: lacat.ia()
    except RuntimeError as e: print(json.dumps({"ok": False, "cod": "TAB_OCUPAT", "mesaj": str(e)})); return 2
    try:
        from playwright.sync_api import sync_playwright
        with sync_playwright() as p:
            try: browser = p.chromium.connect_over_cdp("http://127.0.0.1:" + port)
            except Exception: print(json.dumps({"ok": False, "cod": "ABORT_BROWSER_NOT_RUNNING"})); return 2
            pages = [pg for pg in browser.contexts[0].pages if "web.whatsapp.com" in pg.url]
            if len(pages) != 1: print(json.dumps({"ok": False, "cod": f"ABORT_TABURI_WHATSAPP ({len(pages)})"})); return 2
            page = pages[0]
            try:
                titluri, stocare = citeste_tot(page)
                prop, rez = propune(titluri, stocare)
            except Ilizibil as e:
                print(json.dumps({"ok": False, "cod": "ILIZIBIL", "mesaj": str(e)}, ensure_ascii=False)); return 3
        scrie_csv(a.iesire, prop)
        rez.update({"ok": True, "iesire": a.iesire, "numere_mascate": [mascheaza(x["numar"]) for x in prop if x["numar"] != NEDETERMINAT], "deja_in_lista": "necunoscut (fara SELECT pe wa_contacte)"})
        print(json.dumps(rez, ensure_ascii=False)); return 0
    finally:
        lacat.elibereaza()


if __name__ == "__main__":
    sys.exit(main())
