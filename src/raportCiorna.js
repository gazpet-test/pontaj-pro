// Ciorna raportului zilnic de pe telefon (/m), ținută pe telefon (localStorage) (audit teren 26.12.2026, T3 + T10): pe un Android ieftin
// aplicația camerei închide fila browserului, iar la întoarcere pagina pornea de la zero — tot textul scris era pierdut.
// REGULA SIMPLĂ (după review-urile r1–r3 + verificarea 6.3, 27.12.2026 — „nimic mai deștept”):
//   - o ciornă pe cheie = cont + lucrare + ziua raportului (textul unei lucrări nu se mută niciodată pe alta — T10);
//   - ciorna e PARȚIALĂ (review r7 Jakarinos, P1 cantitățile): păstrează DOAR câmpurile pe care omul le-a atins = cele care diferă de ce e pe
//     server la deschidere (un câmp readus la valoarea de pe server iese din ciornă). La redeschidere se aplică PESTE ce e pe server atunci:
//     ce n-a atins omul rămâne ce e salvat (cei 120 m salvați nu sunt acoperiți de un bloc gol dintr-o ciornă scrisă cât cantitățile nu se
//     putuseră citi);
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
/** Câmpurile care pot sta în ciornă (textele + cantitățile pe obiecte). */
export const CAMPURI_CIORNA = [...CAMPURI_TEXT, 'blocuri']

export const cheiaCiorna = (uid, siteId, zi) => `${PREFIX_CIORNA}${uid}|${siteId}|${zi}`

const text = v => (typeof v === 'string' ? v : '')
// cantitățile pe obiecte: [{ unitateId, valori, toate }], fără cheia internă a blocului (se reface la restaurare)
const blocuri = a => (Array.isArray(a)
  ? a.filter(b => b && typeof b === 'object').map(b => ({
    unitateId: Number.isInteger(Number(b.unitateId)) && b.unitateId !== null && b.unitateId !== '' ? Number(b.unitateId) : null,
    valori: b.valori && typeof b.valori === 'object' ? Object.fromEntries(Object.entries(b.valori).filter(([, v]) => v !== '' && v != null).map(([k, v]) => [k, String(v)])) : {},
    toate: b.toate === true,
  }))
  : [])
const canon = (k, v) => (k === 'blocuri' ? blocuri(v) : text(v))

/**
 * Forma canonică PARȚIALĂ a unei ciorne: DOAR câmpurile prezente (nedefinite = neatinse), cu tipuri sigure, plus marcajul
 * `cantitatiNecitite` dacă e adevărat. Ce nu e câmp al ciornei (personal, poze, utilaje) lipsește.
 */
export function continutCiorna(c) {
  const o = c && typeof c === 'object' ? c : {}
  const out = {}
  for (const k of CAMPURI_CIORNA) if (o[k] !== undefined) out[k] = canon(k, o[k])
  if (o.cantitatiNecitite === true) out.cantitatiNecitite = true
  return out
}

/** Forma canonică COMPLETĂ a unui formular / a ce e pe server: toate câmpurile, lipsă = gol. */
export function continutComplet(c) {
  const o = c && typeof c === 'object' ? c : {}
  const out = {}
  for (const k of CAMPURI_CIORNA) out[k] = canon(k, o[k])
  return out
}

/** Ciorna are măcar un câmp (marcajul singur nu e conținut). */
export const areContinut = c => CAMPURI_CIORNA.some(k => continutCiorna(c)[k] !== undefined)

const egalValoare = (a, b) => JSON.stringify(a) === JSON.stringify(b)

/**
 * Ce intră în ciornă acum: câmpurile formularului `curent` care diferă de `server` (forma completă a raportului citit / salvat).
 * `cantitatiNecitite` = ecranul nu a putut citi cantitățile: blocurile curente NU se compară (ecranul nu le are), în ciornă rămân cele
 * din ciorna de dinainte (`blocuriPastrate`, dacă există) și se pune marcajul.
 */
export function diferentaCiorna(curent, server, { cantitatiNecitite = false, blocuriPastrate } = {}) {
  const a = continutComplet(curent), b = continutComplet(server)
  const out = {}
  for (const k of CAMPURI_TEXT) if (a[k] !== b[k]) out[k] = a[k]
  if (cantitatiNecitite) {
    if (blocuriPastrate !== undefined) out.blocuri = blocuri(blocuriPastrate)
    out.cantitatiNecitite = true
  } else if (!egalValoare(a.blocuri, b.blocuri)) out.blocuri = a.blocuri
  return out
}

/** Ce e pe server (forma completă) cu câmpurile ciornei deasupra; marcajul nu e câmp. */
export function aplicaPeste(server, continut) {
  const out = continutComplet(server), c = continutCiorna(continut)
  for (const k of CAMPURI_CIORNA) if (c[k] !== undefined) out[k] = c[k]
  return out
}

/** Ciorna e cuprinsă în `complet` (fiecare câmp al ei are exact valoarea de acolo) — ex. „identică cu ce s-a trimis”. */
export const cuprinsaIn = (continut, complet) => egalValoare(aplicaPeste(complet, continut), continutComplet(complet))

/** Două ciorne (parțiale) sunt egale: aceleași câmpuri, aceleași valori, același marcaj. */
export const egalCiorna = (a, b) => egalValoare(continutCiorna(a), continutCiorna(b))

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
