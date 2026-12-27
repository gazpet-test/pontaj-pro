// Ciorna raportului zilnic de pe telefon (/m), ținută pe telefon (localStorage) (audit teren 26.12.2026, T3 + T10): pe un Android ieftin
// aplicația camerei închide fila browserului, iar la întoarcere pagina pornea de la zero — tot textul scris era pierdut.
// REGULA SIMPLĂ (după review-urile r1–r3 + verificarea 6.3, 27.12.2026 — „nimic mai deștept”):
//   - o ciornă pe cheie = cont + lucrare + ziua raportului (textul unei lucrări nu se mută niciodată pe alta — T10);
//   - ciorna e PARȚIALĂ (review r7 Jakarinos, P1 cantitățile): păstrează DOAR câmpurile pe care omul le-a atins = cele care diferă de ce e pe
//     server la deschidere (un câmp readus la valoarea de pe server iese din ciornă). La redeschidere se aplică PESTE ce e pe server atunci:
//     ce n-a atins omul rămâne ce e salvat (cei 120 m salvați nu sunt acoperiți de un bloc gol dintr-o ciornă scrisă cât cantitățile nu se
//     putuseră citi);
//   - cantitățile intră în ciornă PE CELULĂ (obiect + activitate), nu ca listă de blocuri (review r7 r1 Jakarinos, P1): ciorna cu „A = 160”
//     aplicată peste serverul care are între timp „A = 120, B = 50” dă „A = 160, B = 50” — B nu dispare și nu e șters la salvare; o celulă golită
//     de om e „” (ștergere), o celulă neatinsă lipsește;
//   - marcajul `cantitatiNecitite: true`: ciorna a fost scrisă cât ecranul NU putuse citi cantitățile (proiectul / activitățile / obiectele);
//     atunci cantitățile din ciornă (dacă există, de la o deschidere anterioară) se păstrează neatinse, nu se compară și nu se rescriu;
//   - ecranul o scrie la fiecare schimbare a formularului (nu se creează doar dacă formularul e identic cu ce e pe server și nu există deja una);
//   - rămâne pe telefon PÂNĂ CÂND: (a) omul o închide („Renunț la ciornă”) sau (b) după o salvare confirmată de server ea e cuprinsă în ce
//     s-a salvat (fiecare câmp al ei = valoarea trimisă). Nimic altceva nu o șterge (nici o trimitere în curs, nici răspunsul serverului pentru
//     alt conținut, nici alt ecran). La deschidere, o ciornă care aplicată peste raportul recitit nu schimbă nimic doar nu se aplică (rămâne
//     pe telefon: ar putea fi alegerea omului de a reveni la textul vechi cât o salvare mai veche încă nu s-a confirmat — review r4 P1);
//   - poartă VERSIUNEA raportului pe care a fost scrisă: la deschidere, dacă serverul are altă versiune (alt telefon / altă salvare a schimbat
//     raportul între timp), ciorna NU se aplică singură peste ce a salvat colegul — omul alege („Folosește ciorna” / „Renunț la ciornă”);
//     până alege, ecranul nu scrie nimic în ciornă (ce tastează între timp nu o înlocuiește — review r4 P1);
//   - o ciornă stricată (JSON invalid, formă neașteptată, fără versiune) se aruncă, nu pică ecranul; fără localStorage (mod privat, browser
//     vechi) totul e „fără ciornă”, ecranul merge ca înainte.
// Nu intră în ciornă: pozele (fișierele nu se pot păstra), utilajele (vin din Logistica / raportul anterior), distribuția și PERSONALUL
// (vine mereu din pontaj / raportul salvat: o ciornă cu „0 oameni” nu poate trece drept pontajul de azi și nu poate ascunde minimul de poze).
// Regulile sunt pure (fără DOM) și testate în raportCiorna.test.js.

export const PREFIX_CIORNA = 'rz_ciorna|'
export const ZILE_PASTRARE = 14   // o ciornă mai veche de atât nu mai e de folos (raportul se poate face doar 7 zile în urmă)
const CAMPURI_TEXT = ['lucrari', 'masini', 'probleme', 'subcontractori', 'aprovizionare', 'planMaine']
/** Câmpurile care pot sta în ciornă (textele + cantitățile pe celule obiect × activitate). */
export const CAMPURI_CIORNA = [...CAMPURI_TEXT, 'cantitati']

export const cheiaCiorna = (uid, siteId, zi) => `${PREFIX_CIORNA}${uid}|${siteId}|${zi}`

const text = v => (typeof v === 'string' ? v : '')
const idObiect = u => (Number.isInteger(Number(u)) && u !== null && u !== '' && u !== undefined ? Number(u) : null)
/** Cheia unei celule: „<obiect sau ->:<activitate>” (obiectul lipsă = „-”). */
export const cheiaCelula = (unitateId, activitateId) => `${idObiect(unitateId) == null ? '-' : idObiect(unitateId)}:${Number(activitateId)}`
const RE_CELULA = /^(-|\d+):(\d+)$/
/** Celulele cu valoare din blocurile ecranului ([{ unitateId, valori }]): { cheie: 'valoare' } — fără valorile goale. */
export function celuleCantitati(blocuri) {
  const out = {}
  for (const b of Array.isArray(blocuri) ? blocuri : []) {
    if (!b || typeof b !== 'object' || !b.valori || typeof b.valori !== 'object') continue
    for (const [act, v] of Object.entries(b.valori)) {
      if (v === '' || v == null || !Number.isInteger(Number(act))) continue
      out[cheiaCelula(b.unitateId, act)] = String(v)
    }
  }
  return out
}
// forma canonică a celulelor unei ciorne: chei valide, valori text; „” = celulă golită de om (ștergere), păstrată
const celule = c => {
  if (Array.isArray(c)) return celuleCantitati(c)   // blocurile ecranului
  const out = {}
  if (c && typeof c === 'object') for (const [k, v] of Object.entries(c)) if (RE_CELULA.test(k) && v != null) out[k] = String(v)
  return out
}
/** Celulele → blocurile ecranului ([{ unitateId, valori, toate: false }]), un bloc pe obiect, în ordinea primei apariții. */
export function blocuriDinCantitati(cantitati) {
  const m = new Map()
  for (const [k, v] of Object.entries(celule(cantitati))) {
    if (v === '') continue
    const [, u, a] = k.match(RE_CELULA)
    const uk = u === '-' ? null : Number(u)
    const ck = String(uk)
    if (!m.has(ck)) m.set(ck, { unitateId: uk, valori: {}, toate: false })
    m.get(ck).valori[Number(a)] = v
  }
  return [...m.values()]
}
// `cantitati` dacă e dat, altfel din `blocuri` (forma ecranului)
const cantitatiDin = o => (o.cantitati !== undefined ? celule(o.cantitati) : o.blocuri !== undefined ? celuleCantitati(o.blocuri) : undefined)

/**
 * Forma canonică PARȚIALĂ a unei ciorne: DOAR câmpurile prezente (nedefinite = neatinse), cu tipuri sigure, plus marcajul
 * `cantitatiNecitite` dacă e adevărat. Ce nu e câmp al ciornei (personal, poze, utilaje) lipsește.
 */
export function continutCiorna(c) {
  const o = c && typeof c === 'object' ? c : {}
  const out = {}
  for (const k of CAMPURI_TEXT) if (o[k] !== undefined) out[k] = text(o[k])
  const q = cantitatiDin(o)
  if (q !== undefined) out.cantitati = q
  if (o.cantitatiNecitite === true) out.cantitatiNecitite = true
  return out
}

/** Forma canonică COMPLETĂ a unui formular / a ce e pe server: toate câmpurile, lipsă = gol; celulele doar cu valoare. */
export function continutComplet(c) {
  const o = c && typeof c === 'object' ? c : {}
  const out = {}
  for (const k of CAMPURI_TEXT) out[k] = text(o[k])
  out.cantitati = Object.fromEntries(Object.entries(cantitatiDin(o) || {}).filter(([, v]) => v !== ''))
  return out
}

/** Ciorna are măcar un câmp (marcajul singur nu e conținut). */
export const areContinut = c => CAMPURI_CIORNA.some(k => continutCiorna(c)[k] !== undefined)

const egalValoare = (a, b) => JSON.stringify(a) === JSON.stringify(b)
const sortat = o => Object.fromEntries(Object.entries(o).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)))

/**
 * Ce intră în ciornă acum: câmpurile formularului `curent` care diferă de `server` (forma completă a raportului citit / salvat); cantitățile
 * PE CELULĂ (celula golită de om = „”). `cantitatiNecitite` = ecranul nu a putut citi cantitățile: celulele curente NU se compară (ecranul nu
 * le are), în ciornă rămân cele din ciorna de dinainte (`cantitatiPastrate`, dacă există) și se pune marcajul.
 * Două repere în plus (T3, verificarea 6.3 / review r4 P1 — „revenirea la textul vechi nu se pierde”):
 *   - `trimis` = ce a plecat spre server și încă nu e confirmat: un câmp diferit de el e tot o alegere a omului, chiar dacă e egal cu ce era
 *     pe server la deschidere (a trimis TEXT NOU, s-a răzgândit la textul vechi → ciorna îl ține; la confirmare „pe server” devine TEXT NOU);
 *   - `existenta` = ciorna deja de pe telefon: câmpurile ei care sunt EXACT ce arată formularul acum rămân (omul nu le-a contrazis), chiar dacă
 *     sunt egale cu serverul — o ciornă „identică” nu e aruncată de o simplă redeschidere (o salvare mai veche poate fi încă pe drum).
 */
export function diferentaCiorna(curent, server, { cantitatiNecitite = false, cantitatiPastrate, trimis, existenta } = {}) {
  const a = continutComplet(curent), b = continutComplet(server)
  const t = trimis !== undefined ? continutComplet(trimis) : null, e = continutCiorna(existenta)
  const out = {}
  for (const k of CAMPURI_TEXT) if (a[k] !== b[k] || (t && a[k] !== t[k]) || e[k] === a[k]) out[k] = a[k]
  if (cantitatiNecitite) {
    if (cantitatiPastrate !== undefined) out.cantitati = celule(cantitatiPastrate)
    out.cantitatiNecitite = true
  } else {
    const d = {}
    const chei = new Set([...Object.keys(b.cantitati), ...Object.keys(a.cantitati), ...Object.keys(t?.cantitati || {}), ...Object.keys(e.cantitati || {})])
    for (const k of chei) {
      const v = a.cantitati[k] ?? ''
      if (v !== (b.cantitati[k] ?? '') || (t && v !== (t.cantitati[k] ?? '')) || (e.cantitati && e.cantitati[k] === v)) d[k] = v
    }
    if (Object.keys(d).length) out.cantitati = d
  }
  return out
}

/** Ce e pe server (forma completă) cu câmpurile ciornei deasupra: textele înlocuite, celulele ciornei peste cele de pe server („” = scoasă). */
export function aplicaPeste(server, continut) {
  const out = continutComplet(server), c = continutCiorna(continut)
  for (const k of CAMPURI_TEXT) if (c[k] !== undefined) out[k] = c[k]
  if (c.cantitati !== undefined) {
    const q = { ...out.cantitati }
    for (const [k, v] of Object.entries(c.cantitati)) { if (v === '') delete q[k]; else q[k] = v }
    out.cantitati = q
  }
  return out
}

/**
 * Ciorna e cuprinsă în `complet` (fiecare câmp / celulă a ei are exact valoarea de acolo) — ex. „identică cu ce s-a trimis”.
 * `cantitatiTrimise: false` = la salvare cantitățile NU au plecat (`p_linii` null: liniile de pe server nu s-au atins): o ciornă cu celule
 * (inclusiv golirea „”) nu poate fi „cuprinsă” în așa ceva — golirea nu a ajuns pe server (review Jakarinos r7 r2, P1).
 */
export const cuprinsaIn = (continut, complet, { cantitatiTrimise = true } = {}) => {
  if (!cantitatiTrimise && Object.keys(continutCiorna(continut).cantitati || {}).length) return false
  const a = aplicaPeste(complet, continut), b = continutComplet(complet)
  return egalValoare({ ...a, cantitati: sortat(a.cantitati) }, { ...b, cantitati: sortat(b.cantitati) })
}

/** Două ciorne (parțiale) sunt egale: aceleași câmpuri, aceleași valori (celulele indiferent de ordine), același marcaj. */
export const egalCiorna = (a, b) => {
  const x = continutCiorna(a), y = continutCiorna(b)
  if (x.cantitati) x.cantitati = sortat(x.cantitati)
  if (y.cantitati) y.cantitati = sortat(y.cantitati)
  return egalValoare(x, y)
}

/** Ciorna de pe cheie: { la, versiune, continut } sau null (lipsă / stricată — cea stricată se șterge). */
export function citesteCiorna(storage, cheie) {
  if (!storage) return null
  let brut = null
  try { brut = storage.getItem(cheie) } catch { return null }
  if (brut == null) return null
  try {
    const j = JSON.parse(brut)
    if (!j || typeof j !== 'object' || !Number.isFinite(j.la) || !(Number.isInteger(j.versiune) && j.versiune >= 0) || !j.continut || typeof j.continut !== 'object') throw new Error('formă')
    return { la: j.la, versiune: j.versiune, continut: continutCiorna(j.continut) }
  } catch { stergeCiorna(storage, cheie); return null }
}

/**
 * Scrie ciorna (necondiționat) cu versiunea raportului pe care e făcută. Întoarce 'scris' | 'fara' (fără storage, storage plin / blocat sau
 * versiune nevalidă). `la` = momentul (ms) de când e textul, arătat omului la reluare.
 */
export function scrieCiorna(storage, cheie, continut, versiune, la = Date.now()) {
  if (!storage || !(Number.isInteger(versiune) && versiune >= 0)) return 'fara'
  try { storage.setItem(cheie, JSON.stringify({ la, versiune, continut: continutCiorna(continut) })); return 'scris' } catch { return 'fara' }
}

export function stergeCiorna(storage, cheie) {
  if (!storage) return false
  try { storage.removeItem(cheie); return true } catch { return false }
}

/**
 * Decizia la deschiderea ecranului, cu ciorna citită (sau null), conținutul de pe server (forma completă) și versiunea lui:
 *   'nimic'    — nu există ciornă;
 *   'identica' — ciorna aplicată peste ce e pe server (recitit) nu schimbă nimic (sau e goală): nu e nimic de aplicat; rămâne pe telefon
 *                (nu se șterge — review r4 P1);
 *   'aplica'   — ciorna e pe aceeași versiune a raportului: formularul pornește din ea, peste ce e pe server (cu notă);
 *   'veche'    — raportul a fost salvat între timp (altă versiune): NU se aplică singură, omul alege.
 */
export function deciziaCiorna(ciorna, continutServer, versiuneServer) {
  if (!ciorna) return 'nimic'
  if (!areContinut(ciorna.continut) || cuprinsaIn(ciorna.continut, continutServer)) return 'identica'
  return ciorna.versiune === versiuneServer ? 'aplica' : 'veche'
}

/** Șterge ciornele mai vechi de ZILE_PASTRARE (orice cont / lucrare) și cele fără moment; întoarce câte a șters. Erorile de storage = 0. */
export function curataCiorneVechi(storage, acum = Date.now()) {
  if (!storage) return 0
  const deSters = []
  try {
    for (let i = 0; i < storage.length; i++) {
      const k = storage.key(i)
      if (!k || !k.startsWith(PREFIX_CIORNA)) continue
      let la = null
      try { la = JSON.parse(storage.getItem(k))?.la } catch { la = null }
      if (!Number.isFinite(la) || acum - la > ZILE_PASTRARE * 86400000) deSters.push(k)
    }
    for (const k of deSters) storage.removeItem(k)
  } catch { return 0 }
  return deSters.length
}

/** Ora (Europe/Bucharest) la care s-a scris ciorna, pentru mesajul „ce scriseseși la HH:MM”; cu ziua dacă nu e azi. */
export function etichetaMoment(la, acum = Date.now()) {
  const f = (opt) => new Intl.DateTimeFormat('ro-RO', { timeZone: 'Europe/Bucharest', ...opt }).format(new Date(la))
  const zi = o => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Bucharest', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(o))
  const ora = f({ hour: '2-digit', minute: '2-digit' })
  return zi(la) === zi(acum) ? ora : `${f({ day: '2-digit', month: '2-digit' })} ${ora}`
}
