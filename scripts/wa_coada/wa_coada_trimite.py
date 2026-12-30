# Lansatorul trimiterii pentru coada WhatsApp: ruleaza wa_send.py NESCHIMBAT (runpy, ca __main__) si adauga doua porti chiar la Enter, fara sa modifice
# wa_send.py sau wa_lacat.py (folosite si de sesiuni). Se instaleaza in dosarul cozii (langa wa_coada.py); il porneste executorul:
#   python -I -X utf8 wa_coada_trimite.py --wa-send <wa_send.py> --buget-s <s> --oprit <dosar_coada\OPRIT> [--fereastra-enter-s 10] -- <argumente wa_send>
# wa_send.py cheama wa_lacat.pas("enter") imediat inainte de page.keyboard.press("Enter"). Lansatorul inlocuieste wa_lacat.pas (acelasi obiect-modul pe
# care il importa wa_send, prin sys.modules) cu o functie care, la etapa "enter":
#   1. poarta din proces (sincrona): ceasul citit INTAI, apoi fisierul OPRIT -> ABORT_COADA_OPRITA; peste --buget-s secunde de la CREAREA procesului
#      (GetProcessTimes) -> ABORT_TERMEN_ABSOLUT;
#   2. pas() original (etapa marcata atomic + anularea gardianului: un fir anulat se opreste aici, inainte de poarta);
#   3. poarta din BROWSER (Jakarinos r5 - r8): in pagina conversatiei (variabila globala `page` a lui wa_send, din cadrul apelantului) un ascultator pe
#      keydown, keypress SI keyup, in faza de captura pe window, ARMAT pana il scoate lansatorul dupa Enter-ul lui (sau pana la reincarcarea paginii):
#      ORICE eveniment al tastei Enter fara modificatori dupa termenul T e oprit (preventDefault + stopImmediatePropagation: WhatsApp nu-l primeste, la
#      oricare dintre cele trei ar trimite), cele de dinainte trec; keydown si keyup se numara. T = min(crearea + buget, ceasul citit la pasul 1 + --fereastra-enter-s). Browserul verifica T la procesarea tastei, deci nici o suspendare
#      a procesului Python, nici o comanda ramasa in tranzit, nici un Enter al omului in tab (poarta nu se consuma) nu pot duce la un Enter dupa T
#      care sa ajunga la un ascultator RAPORTAT de Chromium: limita de 22:00 / expirare (crearea + buget < limita, verificat de executor) si "OPRIT
#      opreste orice Enter mai tarziu de fereastra-enter-s" sunt impuse de browser in acest perimetru; dincolo de el (ascultatori neraportati, mai jos)
#      contractul e BEST-EFFORT (Jakarinos r2 P1, decizie de luat de owner pentru varianta stricta). POARTA E PRIMA (sonda 21.12.2026: WhatsApp Web are el insusi 3 ascultatori keydown in captura pe window, pusi la incarcare;
#      ascultatorii de pe acelasi obiect si aceeasi faza ruleaza in ordinea inregistrarii, deci o poarta adaugata dupa ei ar rula DUPA ei). Pasii
#      (pune_poarta; Jakarinos r1 pe #1482): (1) sesiune CDP proprie + Page.addScriptToEvaluateOnNewDocument: cat e deschisa (pana DUPA Enter), orice
#      document nou (reincarcare) primeste poarta la pornire, inaintea scripturilor paginii; (2) lumile cadrului principal (Runtime.enable): lumea
#      principala = documentul D; celelalte lumi (scriptul unei extensii: invizibil din lumea paginii, nemutabil) trebuie sa aiba 0 ascultatori de
#      tastatura in captura pe window; (3) in D, INTR-UN SINGUR pas JS sincron (getEventListeners din Command Line API): inventarul ascultatorilor de
#      tastatura in captura pe window, scoaterea lor, poarta, punerea lor la loc in aceeasi ordine si cu aceleasi optiuni, si verificarea: pe fiecare
#      tip poarta e prima, urmata exact de ei (identitate, ordine, passive, once); (4) lumile din nou: aceeasi lume principala (acelasi D), alte lumi 0;
#      (5) citirea CDP independenta in D: poarta acestei trimiteri (identitate + tok) e prima pe fiecare tip, o singura data, ai paginii tot atatia.
#      Orice abatere / necitit -> ABORT_POARTA_BROWSER_NESIGURA (poarta scoasa, Enter neapasat). Window in captura e primul nod al drumului oricarui
#      eveniment de tastatura din cadrul principal, deci poarta prima ruleaza inaintea oricarui ascultator RAPORTAT de Chromium. PERIMETRU (declarat):
#      un ascultator pe care Chromium nu-l raporteaza deloc (obiect fara handleEvent apelabil la citire; ascultatori nativi) poate ramane inaintea
#      portii; de aceea blocarea nu e dovada de netrimitere (mai jos). Probat intr-un Edge real (test_wa_coada.py, TestBrowserReal), cu ascultatori
#      "WhatsApp" pusi in captura pe window inaintea portii: dupa T, nici ei, nici document (captura / bubble), nici editorul, nici window bubble nu
#      primesc nimic, iar editorul ramane neschimbat; si dupa o reincarcare intre verificare si Enter. Instalarea esuata = ABORT_POARTA_BROWSER_NEINSTALATA.
# Dupa page.keyboard.press("Enter") (metoda inlocuita doar pentru tasta "Enter" exacta; press se intoarce dupa procesarea tastei), lansatorul citeste
# starea portii, o scoate si inchide sesiunea portii: exact o apasare vazuta si blocata INTREG (keydown si keyup) -> ABORT_POARTA_BROWSER, pe care
# executorul il trateaza ca INCERT (verificare in conversatie, fara retrimitere oarba); orice altceva (alt Enter in tab, keyup trecut, stare necitita)
# = ambiguu: wa_send continua (fara bifa -> SENT_PENDING -> incert; sigur).
# Iesirile proprii = ca done() din wa_send: wa_lacat.final(rc), linia de cod, sys.exit(rc); lacatul tab-ului se elibereaza normal (atexit din wa_lacat).
# Coduri proprii INAINTE de Enter: ABORT_TRIMITE_ARGUMENTE, ABORT_TRIMITE_FARA_LACAT, ABORT_TRIMITE_FARA_CREARE, ABORT_COADA_OPRITA,
# ABORT_TERMEN_ABSOLUT, ABORT_POARTA_BROWSER_NEINSTALATA, ABORT_POARTA_BROWSER_NESIGURA; DUPA Enter (blocat de poarta, incert): ABORT_POARTA_BROWSER.
# Restul iesirii este a lui wa_send.py.
# Limite cunoscute: daca procesul moare intre punerea portii si scoaterea ei, poarta ramane in tab pana la reincarcarea paginii si blocheaza Enter-ul
# simplu dupa T (lacatul tab-ului ramane si el al procesului mort -> paznicul anunta omul, care reincarca tab-ul; sonda o vede in registrul portilor).
# Ascultatorii paginii pusi la loc NU mai sunt legati de un eventual AbortSignal al paginii (CDP nu-l arata): un abort ulterior al paginii nu-i mai
# scoate (raman pana la reincarcarea tab-ului). Cat poarta e pusa, ei ruleaza dupa ea (Enter-ul tarziu nu ajunge la ei); in afara ei, un astfel de
# ascultator ramas poate rula cand pagina nu-l mai astepta - efect asupra paginii, nu asupra termenului. O tasta intr-un iframe nu trece prin poarta.
import os, sys, time, uuid, runpy

EPOCA_FILETIME = 116444736000000000
FEREASTRA_ENTER_IMPLICITA = 10.0

# Poarta din pagina (Jakarinos r6): ARMATA pana o scoate lansatorul (JS_SCOATE, dupa Enter-ul lui) sau pana la reincarcarea paginii; NU se consuma la
# primul Enter. Fiecare Enter fara modificatori e numarat (n) si: Date.now() > T -> blocat (preventDefault + stopImmediatePropagation), altfel trece.
# T in milisecunde epoca (Date.now()), acelasi ceas al masinii.
# Jakarinos r8: poarta acopera TOATE evenimentele tastei (keydown, keypress, keyup): oricare dintre ele, cu Enter fara modificatori dupa T, e oprit
# (preventDefault + stopImmediatePropagation) - nu conteaza la care eveniment trimite WhatsApp. keydown si keyup se numara separat (n / nu).
# Poarta PRIMA (sonda 21.12.2026 + Jakarinos r1 P2): INVENTARUL, MUTAREA si VERIFICAREA sunt in ACELASI pas JavaScript sincron (nicio tasta si niciun
# alt cod al paginii nu ruleaza intre ele): gel = getEventListeners din Command Line API (Runtime.evaluate cu includeCommandLineAPI; aceeasi sursa ca
# DOMDebugger.getEventListeners). Ascultatorii paginii de tastatura in captura pe window, in ordinea lor, se scot, se pune poarta, se pun la loc
# (in `finally`, ca o eroare la jumatate sa nu lase pagina fara ei) cu aceleasi optiuni; un `once` deja consumat nu mai e in inventar, deci nu e
# readus. Apoi, tot in acel pas: pe fiecare tip, poarta e prima si dupa ea exact ascultatorii paginii (identitate, ordine, passive, once).
# gel = null: punerea de la inceputul unui document NOU (Page.addScriptToEvaluateOnNewDocument, Jakarinos r1 P1-2), inaintea oricarui script al
# paginii, deci fara ascultatori de mutat. O alta poarta a cozii gasita in inventar = refuz. Portile cozii se tin minte intr-un WeakSet al
# documentului (window.__waCoadaPorti, nescriibil): apartenenta se afla prin identitate, FARA cod al paginii (Jakarinos r2 P2: citirea unei proprietati
# a unei functii-proxy putea rula cod in mijlocul pasului). Inventarul se citeste de DOUA ori si trebuie sa fie identic (cod al paginii rulat de
# getEventListeners insusi - un handleEvent getter / proxy - care schimba ascultatorii = refuz); verificarea finala prinde schimbarile ulterioare.
JS_POARTA = r"""function (a, gel) {
  const tipuri = ['keydown', 'keypress', 'keyup'];
  let reg = window.__waCoadaPorti;
  if (!(reg instanceof WeakSet)) { reg = new WeakSet(); Object.defineProperty(window, '__waCoadaPorti', {value: reg}); }
  const captura = () => { const r = gel(window) || {}, o = [];
    for (const t of tipuri) for (const x of (r[t] || [])) if (x.useCapture === true) o.push(x);
    return o; };
  const la_fel = (u, v) => u.length === v.length && u.every((x, i) => x.type === v[i].type && x.listener === v[i].listener
    && x.passive === v[i].passive && x.once === v[i].once);
  const vechi = window.__waCoadaPoarta;
  if (vechi) for (const t of tipuri) window.removeEventListener(t, vechi.f, true);
  const p = gel ? captura() : [];
  const pagina = {keydown: 0, keypress: 0, keyup: 0};
  for (const x of p) pagina[x.type]++;
  if (gel && !la_fel(p, captura())) return {tok: null, ok: false, pagina, motiv: 'ascultatorii paginii s-au schimbat in timpul citirii'};
  if (p.some(x => reg.has(x.listener))) return {tok: null, ok: false, pagina, motiv: 'alta poarta a cozii in pagina'};
  const g = {tok: a.tok, t: a.t, n: 0, ultim: null, nu: 0, ultim_up: null};
  g.f = (e) => {
    if (e.key !== 'Enter' || e.shiftKey || e.ctrlKey || e.altKey || e.metaKey) return;
    const tarziu = Date.now() > g.t;
    if (e.type === 'keydown') { g.n++; g.ultim = tarziu ? 'blocat' : 'trecut'; }
    else if (e.type === 'keyup') { g.nu++; g.ultim_up = tarziu ? 'blocat' : 'trecut'; }
    if (tarziu) { e.preventDefault(); e.stopImmediatePropagation(); }
  };
  reg.add(g.f);
  try {
    for (const x of p) window.removeEventListener(x.type, x.listener, true);
    window.__waCoadaPoarta = g;
    for (const t of tipuri) window.addEventListener(t, g.f, true);
  } finally {
    for (const x of p) window.addEventListener(x.type, x.listener, {capture: true, passive: x.passive === true, once: x.once === true});
  }
  let ok = true;
  if (gel) {
    const d = captura();
    for (const t of tipuri) {
      const s = d.filter(x => x.type === t), q = p.filter(x => x.type === t);
      if (s.length !== q.length + 1 || s[0].listener !== g.f) { ok = false; continue; }
      for (let i = 0; i < q.length; i++)
        if (s[i + 1].listener !== q[i].listener || s[i + 1].passive !== q[i].passive || s[i + 1].once !== q[i].once) ok = false;
    }
  }
  return {tok: a.tok, ok, pagina};
}"""
# Marcajul ascultatorilor (h, in ordinea CDP): ai_nostri = orice poarta a cozii (registrul WeakSet al documentului sau poarta curenta din window);
# a_portii = EXACT poarta cu tok-ul dat (identitate). poarta = exista poarta in window. Doar identitate (fara proprietati ale functiilor paginii).
# ACELASI text in wa_coada_sonda.py (paritate testata).
JS_AI_NOSTRI = r"""function (tok, ...h) {
  const g = window.__waCoadaPoarta, reg = window.__waCoadaPorti;
  const marcat = (x) => reg instanceof WeakSet && reg.has(x);
  return {poarta: g != null,
          ai_nostri: h.map(x => marcat(x) || (!!g && x === g.f)),
          a_portii: h.map(x => !!g && typeof tok === 'string' && g.tok === tok && x === g.f)};
}"""


def expresie_poarta(t_ms, tok, cu_inventar):
    """Expresia pentru Runtime.evaluate (cu_inventar: includeCommandLineAPI, getEventListeners luat la inceput) sau sursa scriptului de la inceputul
    unui document nou (fara inventar; doar cadrul principal, ca sa nu ramana porti in iframe-uri)."""
    import json
    arg = json.dumps({"t": int(t_ms), "tok": tok})
    if cu_inventar: return f"(() => {{ const gel = getEventListeners; return ({JS_POARTA})({arg}, gel); }})()"
    return f"if (window === window.top) {{ try {{ ({JS_POARTA})({arg}, null); }} catch (e) {{}} }}"
JS_STARE = r"""(tok) => { const g = window.__waCoadaPoarta;
  return (g && g.tok === tok) ? {n: g.n, ultim: g.ultim, nu: g.nu, ultim_up: g.ultim_up} : null; }"""
JS_SCOATE = r"""(tok) => { const g = window.__waCoadaPoarta;
  if (g && g.tok === tok) { for (const t of ['keydown', 'keypress', 'keyup']) window.removeEventListener(t, g.f, true); window.__waCoadaPoarta = null; return true; }
  return false; }"""


TIPURI_TASTATURA = ("keydown", "keyup", "keypress")


def ascultatori_tastatura(listeners):
    """Din DOMDebugger.getEventListeners(window): lista ascultatorilor keydown / keyup / keypress in faza de CAPTURA, in ordinea CDP (= ordinea
    inregistrarii = ordinea in care ii cheama browserul), ca [{type, passive, once, h}] (h = objectId-ul functiei date la addEventListener).
    Fail-closed: lista sau o intrare fara `type` text / `useCapture` boolean = None; la un ascultator de tastatura in captura si fara
    originalHandler.objectId / `passive` / `once` booleene = None (nu poate fi mutat dupa poarta). ACEEASI regula ca wa_coada_sonda (paritate testata)."""
    if not isinstance(listeners, list): return None
    r = []
    for x in listeners:
        if not isinstance(x, dict) or not isinstance(x.get("type"), str) or not isinstance(x.get("useCapture"), bool): return None
        if x["type"] in TIPURI_TASTATURA and x["useCapture"]:
            h = x.get("originalHandler")
            oid = h.get("objectId") if isinstance(h, dict) else None
            if not isinstance(oid, str) or not oid or not isinstance(x.get("passive"), bool) or not isinstance(x.get("once"), bool): return None
            r.append({"type": x["type"], "passive": x["passive"], "once": x["once"], "h": oid})
    return r


def marcaj_valid(m, n):
    """Rezultatul JS_AI_NOSTRI pentru n ascultatori: {poarta: bool, ai_nostri: [bool]*n, a_portii: [bool]*n}. Altfel False (necitit)."""
    if not isinstance(m, dict) or not isinstance(m.get("poarta"), bool): return False
    return all(isinstance(m.get(k), list) and len(m[k]) == n and all(isinstance(v, bool) for v in m[k]) for k in ("ai_nostri", "a_portii"))


def numaratoare_valida(p):
    """Numaratoarea ascultatorilor paginii intoarsa de JS_POARTA: {keydown, keypress, keyup: int >= 0}. Altfel False."""
    return (isinstance(p, dict) and set(p) == set(TIPURI_TASTATURA)
            and all(isinstance(v, int) and not isinstance(v, bool) and v >= 0 for v in p.values()))


def poarta_prima(pagina, dupa, marcaj):
    """Pur (testat). Verificarea CDP de dupa punere (`dupa` + `marcaj`, independenta de verificarea din pagina): pe FIECARE tip (keydown / keypress /
    keyup) primul ascultator in captura pe window e poarta acestei trimiteri (a_portii), ea apare o singura data, nicio alta poarta a cozii nu e in
    lista, iar ascultatorii paginii sunt exact cati a mutat JS_POARTA (`pagina` = {tip: n}). Altfel False."""
    if any(n and not a for n, a in zip(marcaj["ai_nostri"], marcaj["a_portii"])): return False
    for t in TIPURI_TASTATURA:
        seq = [a for x, a in zip(dupa, marcaj["a_portii"]) if x["type"] == t]
        if not seq or seq[0] is not True or seq.count(True) != 1 or len(seq) - 1 != pagina[t]: return False
    return True


GRUP_CDP = "wa_coada_poarta"


def _cheama(cdp, oid, functie, argumente):
    """Runtime.callFunctionOn pe window (lumea principala a paginii); valoarea intoarsa sau None (exceptie in pagina)."""
    r = cdp.send("Runtime.callFunctionOn", {"functionDeclaration": functie, "objectId": oid, "arguments": argumente, "returnByValue": True,
                                            "silent": True})
    if not isinstance(r, dict) or r.get("exceptionDetails"): return None
    return (r.get("result") or {}).get("value")


def lumi_secundare(contexte, cadru):
    """Pur (testat): contextele JS raportate la Runtime.enable -> (uniqueId-ul lumii principale, [uniqueId-urile celorlalte lumi: extensii,
    Playwright]) ale cadrului principal. uniqueId (nu id-ul numeric, care se poate refolosi; Jakarinos r2 P2) identifica DOCUMENTUL: un document nou
    are alt context, iar o evaluare pe uniqueContextId-ul vechi e refuzata de browser. Fail-closed (None): orice context fara uniqueId text, fara
    frameId text sau fara isDefault boolean (nu se poate dovedi ca e al altui cadru), sau lumea principala a cadrului nu apare exact o data."""
    if not isinstance(contexte, list) or not isinstance(cadru, str) or not cadru: return None
    principale, altele = [], []
    for c in contexte:
        if not isinstance(c, dict) or not isinstance(c.get("auxData"), dict): return None
        aux, uid = c["auxData"], c.get("uniqueId")
        if not isinstance(aux.get("frameId"), str) or not aux["frameId"] or not isinstance(aux.get("isDefault"), bool): return None
        if not isinstance(uid, str) or not uid: return None
        if aux["frameId"] != cadru: continue
        (principale if aux["isDefault"] else altele).append(uid)
    return (principale[0], altele) if len(principale) == 1 else None


def numara_tastatura(listeners):
    """Cate ascultatoare keydown / keyup / keypress in captura are lista CDP; None daca lista / o intrare nu e citibila."""
    if not isinstance(listeners, list): return None
    n = 0
    for x in listeners:
        if not isinstance(x, dict) or not isinstance(x.get("type"), str) or not isinstance(x.get("useCapture"), bool): return None
        n += x["type"] in TIPURI_TASTATURA and x["useCapture"]
    return n


def tastatura_alte_lumi(cdp, grup):
    """(id-ul lumii principale, cati ascultatori de tastatura in captura pe window au CELELALTE lumi JS ale cadrului principal) sau None (necitit).
    Ascultatorii altor lumi (ex. scriptul unei extensii) NU apar in citirea din lumea paginii, nu pot fi mutati dupa poarta si, pusi inaintea ei,
    ruleaza inaintea ei (probat in Edge real) -> trebuie sa fie 0. Lumile se afla din Runtime.enable (browserul raporteaza toate contextele
    existente inaintea raspunsului). Doar citire."""
    cadru = cdp.send("Page.getFrameTree")["frameTree"]["frame"]["id"]
    contexte = []
    f = lambda e: contexte.append(e.get("context") if isinstance(e, dict) else None)
    cdp.on("Runtime.executionContextCreated", f)
    try: cdp.send("Runtime.enable")
    finally:
        try: cdp.send("Runtime.disable")
        except Exception: pass
        cdp.remove_listener("Runtime.executionContextCreated", f)
    lumi = lumi_secundare(contexte, cadru)
    if lumi is None: return None
    n = 0
    for i in lumi[1]:
        o = cdp.send("Runtime.evaluate", {"expression": "window", "uniqueContextId": i, "objectGroup": grup})
        oid = (o.get("result") or {}).get("objectId")
        if not oid: return None
        k = numara_tastatura(cdp.send("DOMDebugger.getEventListeners", {"objectId": oid}).get("listeners"))
        if k is None: return None
        n += k
    return lumi[0], n


def _citeste(cdp, tok, ctx):
    """Citirea CDP a ascultatorilor de tastatura in captura pe window din lumea principala `ctx` (acelasi document) + marcajul: (lista, marcaj) sau
    None (necitit; inclusiv daca documentul lui `ctx` nu mai exista). Doar citire."""
    o = cdp.send("Runtime.evaluate", {"expression": "window", "uniqueContextId": ctx, "objectGroup": GRUP_CDP})
    oid = (o.get("result") or {}).get("objectId")
    if not oid: return None
    lista = ascultatori_tastatura(cdp.send("DOMDebugger.getEventListeners", {"objectId": oid}).get("listeners"))
    if lista is None: return None
    m = _cheama(cdp, oid, JS_AI_NOSTRI, [{"value": tok}] + [{"objectId": x["h"]} for x in lista])
    if not marcaj_valid(m, len(lista)): return None
    return lista, m


def inchide_sesiunea(ses):
    """Sesiunea portii ({cdp, script}): INTAI scoate scriptul pentru documente noi (Page.removeScriptToEvaluateOnNewDocument), apoi inchide sesiunea
    CDP (care oricum il scoate; la moartea procesului browserul inchide sesiunea singur). Apelantul scoate poarta din documentul curent DUPA aceasta
    (Jakarinos r2 P2: o reincarcare intre scoaterea portii si inchidere ar fi primit inca poarta, ramasa apoi in tab). Intoarce True daca scriptul e
    sigur scos (cererea de scoatere sau inchiderea sesiunii au reusit, ori nu era niciun script); la esec dublu starea RAMANE, ca un apel ulterior sa
    reincerce (Jakarinos r3 P2). Fara sesiune = True (nimic de scos)."""
    if not ses or ses.get("cdp") is None: return True
    cdp, scos = ses["cdp"], not ses.get("script")
    if not scos:
        try: cdp.send("Page.removeScriptToEvaluateOnNewDocument", {"identifier": ses["script"]}); scos = True; ses["script"] = None
        except Exception: pass
    try: cdp.send("Runtime.releaseObjectGroup", {"objectGroup": GRUP_CDP})
    except Exception: pass
    try:
        cdp.detach(); ses["cdp"] = None; ses["script"] = None
        return True
    except Exception:
        return scos


def pune_poarta(page, t_ms, tok, ses):
    """Pune poarta PRIMA in captura pe window si o verifica. Intoarce None = pusa si verificata; altfel (fel, motiv), fel = "NEINSTALATA" |
    "NESIGURA" (apelantul inchide sesiunea, scoate poarta, nu apasa Enter). `ses` (dict al apelantului, completat chiar si la eroare) = sesiunea CDP
    care tine scriptul pentru documente noi: apelantul o inchide DUPA Enter-ul lui (Jakarinos r1 P1-2: o reincarcare dupa verificare primeste poarta
    la pornire). Pasi: (1) Page.enable + scriptul pentru documente noi (de acum orice document nou are poarta inaintea scripturilor lui); (2) lumile
    cadrului principal: uniqueId-ul lumii principale = documentul D; alte lumi fara ascultatori de tastatura in captura; (3) in D (uniqueContextId),
    intr-un singur pas JS: inventar (de doua ori, identic) + mutare + verificare (JS_POARTA); (4) lumile din nou: aceeasi lume principala (acelasi D),
    alte lumi tot 0; (5) citirea CDP independenta in D: poarta prima pe fiecare tip (poarta_prima)."""
    try:
        cdp = ses["cdp"] = page.context.new_cdp_session(page)
        cdp.send("Page.enable")
        s = cdp.send("Page.addScriptToEvaluateOnNewDocument", {"source": expresie_poarta(t_ms, tok, False)})
        if not isinstance(s, dict) or not s.get("identifier"): return "NEINSTALATA", "scriptul pentru documente noi nu s-a putut pune"
        ses["script"] = s["identifier"]
        l1 = tastatura_alte_lumi(cdp, GRUP_CDP)
        if l1 is None: return "NESIGURA", "lumile JS ale paginii nu se pot citi"
        if l1[1] != 0:
            return "NESIGURA", f"{l1[1]} ascultatori de tastatura in captura pe window din alta lume JS (extensie): poarta nu poate fi prima"
        r = cdp.send("Runtime.evaluate", {"expression": expresie_poarta(t_ms, tok, True), "uniqueContextId": l1[0], "includeCommandLineAPI": True,
                                          "returnByValue": True, "silent": True})
        v = (r.get("result") or {}).get("value") if isinstance(r, dict) and not r.get("exceptionDetails") else None
        if isinstance(v, dict) and v.get("tok") is None and isinstance(v.get("motiv"), str): return "NESIGURA", v["motiv"]
        if not isinstance(v, dict) or v.get("tok") != tok or not numaratoare_valida(v.get("pagina")):
            return "NEINSTALATA", "poarta din pagina nu s-a putut pune"
        if v.get("ok") is not True: return "NESIGURA", "poarta nu e prima (verificarea din pagina)"
        l2 = tastatura_alte_lumi(cdp, GRUP_CDP)
        if l2 is None or l2[0] != l1[0]: return "NESIGURA", "documentul paginii s-a schimbat in timpul punerii portii"
        if l2[1] != 0: return "NESIGURA", "ascultatori de tastatura din alta lume JS aparuti in timpul punerii"
        c2 = _citeste(cdp, tok, l1[0])
        if c2 is None: return "NESIGURA", "ascultatorii de dupa punere nu se pot citi"
        if not poarta_prima(v["pagina"], c2[0], c2[1]): return "NESIGURA", "poarta nu e prima pe fiecare tip de tasta in captura pe window"
        return None
    except Exception:
        return "NESIGURA", "citirea CDP a esuat"


def _creare_proprie_epoca():
    """Ora crearii acestui proces (secunde epoca) sau None (nu se poate citi = refuz, fail-closed)."""
    if os.name != "nt": return None
    try:
        import ctypes
        from ctypes import wintypes
        k = ctypes.WinDLL("kernel32", use_last_error=True)
        k.GetCurrentProcess.restype = wintypes.HANDLE
        k.GetProcessTimes.argtypes = (wintypes.HANDLE,) + (ctypes.POINTER(wintypes.FILETIME),) * 4
        c, e, kk, u = wintypes.FILETIME(), wintypes.FILETIME(), wintypes.FILETIME(), wintypes.FILETIME()
        if not k.GetProcessTimes(k.GetCurrentProcess(), ctypes.byref(c), ctypes.byref(e), ctypes.byref(kk), ctypes.byref(u)): return None
        return (((c.dwHighDateTime << 32) | c.dwLowDateTime) - EPOCA_FILETIME) / 1e7
    except Exception:
        return None


def _argumente(a):
    if "--" not in a: return None
    i = a.index("--"); opt, rest = a[:i], a[i + 1:]
    d = {}
    while opt:
        if len(opt) < 2 or opt[0] not in ("--wa-send", "--buget-s", "--oprit", "--fereastra-enter-s") or opt[0] in d: return None
        d[opt[0]] = opt[1]; opt = opt[2:]
    if not {"--wa-send", "--buget-s", "--oprit"} <= set(d): return None
    try: buget = float(d["--buget-s"]); fer = float(d.get("--fereastra-enter-s", FEREASTRA_ENTER_IMPLICITA))
    except ValueError: return None
    if not (0 < buget < 3600) or not (0 < fer <= 60) or not os.path.isabs(d["--wa-send"]) or not os.path.isabs(d["--oprit"]): return None
    return d["--wa-send"], buget, d["--oprit"], fer, rest


def main(argv=None):
    p = _argumente(sys.argv[1:] if argv is None else argv)
    if p is None: print("ABORT_TRIMITE_ARGUMENTE"); return 2
    wa_send, buget, oprit, fereastra, rest = p
    t0 = _creare_proprie_epoca()
    if t0 is None: print("ABORT_TRIMITE_FARA_CREARE (ora crearii procesului nu se poate citi; nimic trimis)"); return 1
    sys.path.insert(0, os.path.dirname(os.path.abspath(wa_send)))
    try:
        import wa_lacat
    except Exception:
        print("ABORT_TRIMITE_FARA_LACAT (wa_lacat.py lipsa langa wa_send.py; nimic trimis)"); return 1
    original = wa_lacat.pas
    tok = uuid.uuid4().hex
    ses = {"cdp": None, "script": None}               # sesiunea CDP a portii (scriptul pentru documente noi), inchisa dupa Enter
    pusa = {"page": None}                             # pagina in care poarta poate fi inca pusa (pana la scoaterea ei)

    def curata():
        """Ordinea (Jakarinos r2 P2): INTAI scriptul pentru documente noi (sesiunea), APOI poarta din documentul curent. Idempotent."""
        inchide_sesiunea(ses)
        if pusa["page"] is not None:
            pg, pusa["page"] = pusa["page"], None
            try: pg.evaluate(JS_SCOATE, tok)
            except Exception: pass

    def iesi(motiv):
        curata()
        wa_lacat.final(1); print(motiv); sys.exit(1)

    def pas(stadiu=None):
        if stadiu != "enter": return original(stadiu)
        # 1. poarta din proces. Ceasul se citeste INAINTEA verificarii OPRIT (Jakarinos r6 P1): un OPRIT aparut dupa citire e vazut de verificare,
        #    iar unul aparut dupa verificare lasa Enter-ul doar pana la acum + fereastra <= aparitia lui + fereastra.
        acum = time.time()
        if os.path.exists(oprit): iesi("ABORT_COADA_OPRITA (fisierul OPRIT al cozii; Enter NU s-a apasat, nimic trimis)")
        if acum - t0 > buget: iesi(f"ABORT_TERMEN_ABSOLUT (peste {int(buget)} s de la crearea procesului; Enter NU s-a apasat, nimic trimis)")
        # pas() original INAINTEA portii: daca gardianul wa_lacat a anulat, firul se opreste aici si nicio poarta nu ramane in tab
        r = original(stadiu)
        # 2. poarta din browser: pagina = variabila `page` a lui wa_send (cadrul care a chemat wa_lacat.pas)
        page = sys._getframe(1).f_globals.get("page")
        t_ms = int(min(t0 + buget, acum + fereastra) * 1000)
        try:
            if page is None: raise RuntimeError("fara pagina")
            # Poarta PRIMA (sonda 21.12.2026, inlocuieste "singurul ascultator" din Jakarinos r7): ascultatorii WhatsApp de captura pe window sunt mutati
            # DUPA poarta si ordinea e verificata (in pagina si prin CDP). Unul pus de pagina DUPA aceasta verificare ruleaza dupa poarta (oprit de
            # stopImmediatePropagation); un document nou primeste poarta la pornire cat sesiunea e deschisa. Refuz = poarta scoasa, Enter neapasat.
            pusa["page"] = page
            refuz = pune_poarta(page, t_ms, tok, ses)
            if refuz is not None:
                curata()
                if refuz[0] == "NEINSTALATA": raise RuntimeError(refuz[1])
                iesi(f"ABORT_POARTA_BROWSER_NESIGURA ({refuz[1]}; Enter NU s-a apasat, nimic trimis)")
            kb = page.keyboard
            apasa = kb.press

            def press(key, *a, **kw):
                try:
                    rez = apasa(key, *a, **kw)
                finally:
                    if key == "Enter":
                        # dupa procesarea tastei: INTAI fara poarta pentru documente noi, apoi starea si scoaterea din documentul curent
                        inchide_sesiunea(ses)
                        try: st = page.evaluate(JS_STARE, tok)
                        except Exception: st = None
                        curata()
                if key == "Enter":
                    # Enter-ul blocat de poarta NU mai e dovada de netrimitere (Jakarinos r1 P1-1: un ascultator pe care Chromium nu-l raporteaza - obiect
                    # fara handleEvent apelabil la citire - poate rula inaintea portii): exact o apasare vazuta si blocata INTREG -> ABORT_POARTA_BROWSER,
                    # pe care executorul il trateaza ca INCERT (verificare in conversatie, fara retrimitere oarba). Altfel ambiguu: wa_send continua.
                    if (isinstance(st, dict) and st.get("n") == 1 and st.get("ultim") == "blocat" and st.get("nu") == 1
                            and st.get("ultim_up") == "blocat"):
                        iesi("ABORT_POARTA_BROWSER (Enter blocat in browser: dupa termen sau dupa OPRIT; trimiterea e incerta, se verifica)")
                return rez

            kb.press = press
        except SystemExit:
            raise
        except Exception:
            iesi("ABORT_POARTA_BROWSER_NEINSTALATA (poarta din pagina nu s-a putut pune; Enter NU s-a apasat, nimic trimis)")
        return r

    wa_lacat.pas = pas
    sys.argv = [wa_send] + rest
    try:
        runpy.run_path(wa_send, run_name="__main__")
    finally:
        curata()                                      # orice iesire a lui wa_send intre punere si press (best-effort: pagina poate fi deja inchisa)
    return 0


if __name__ == "__main__":
    sys.exit(main())
