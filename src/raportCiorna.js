// Ciorna raportului zilnic de pe telefon (/m), ținută pe telefon (localStorage) (audit teren 26.12.2026, T3 + T10): pe un Android ieftin
// aplicația camerei închide fila browserului, iar la întoarcere pagina pornea de la zero — tot textul scris era pierdut.
// REGULA SIMPLĂ (după review-urile r1–r3 + verificarea 6.3, 27.12.2026 — „nimic mai deștept”):
//   - o ciornă pe cheie = cont + lucrare + ziua raportului (textul unei lucrări nu se mută niciodată pe alta — T10);
//   - ecranul o scrie la fiecare schimbare a formularului (nu se creează doar dacă formularul e identic cu ce e pe server și nu există deja una);
//   - rămâne pe telefon PÂNĂ CÂND: (a) omul o închide („Renunț la ciornă”) sau (b) după o salvare confirmată de server ea e identică cu ce
//     s-a salvat. Nimic altceva nu o șterge (nici o trimitere în curs, nici răspunsul serverului pentru alt conținut, nici alt ecran). La
//     deschidere, o ciornă identică cu raportul recitit de pe server doar nu se aplică (rămâne pe telefon: ar putea fi alegerea omului de a
//     reveni la textul vechi cât o salvare mai veche încă nu s-a confirmat — review r4 P1);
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

export const cheiaCiorna = (uid, siteId, zi) => `${PREFIX_CIORNA}${uid}|${siteId}|${zi}`

const text = v => (typeof v === 'string' ? v : '')

/** Forma canonică a conținutului (doar câmpurile păstrate, tipuri sigure): aceeași funcție pentru ce e pe server și pentru ciornă. */
export function continutCiorna(c) {
  const o = c && typeof c === 'object' ? c : {}
  const out = {}
  for (const k of CAMPURI_TEXT) out[k] = text(o[k])
  // cantitățile pe obiecte: [{ unitateId, valori, toate }], fără cheia internă a blocului (se reface la restaurare)
  out.blocuri = Array.isArray(o.blocuri)
    ? o.blocuri.filter(b => b && typeof b === 'object').map(b => ({
      unitateId: Number.isInteger(Number(b.unitateId)) && b.unitateId !== null && b.unitateId !== '' ? Number(b.unitateId) : null,
      valori: b.valori && typeof b.valori === 'object' ? Object.fromEntries(Object.entries(b.valori).filter(([, v]) => v !== '' && v != null).map(([k, v]) => [k, String(v)])) : {},
      toate: b.toate === true,
    }))
    : []
  return out
}

export const egalCiorna = (a, b) => JSON.stringify(continutCiorna(a)) === JSON.stringify(continutCiorna(b))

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
 * Decizia la deschiderea ecranului, cu ciorna citită (sau null), conținutul de pe server și versiunea lui:
 *   'nimic'    — nu există ciornă;
 *   'identica' — ciorna e identică cu ce e pe server (recitit): nu e nimic de aplicat; rămâne pe telefon (nu se șterge — review r4 P1);
 *   'aplica'   — ciorna e pe aceeași versiune a raportului: formularul pornește din ea (cu notă);
 *   'veche'    — raportul a fost salvat între timp (altă versiune): NU se aplică singură, omul alege.
 */
export function deciziaCiorna(ciorna, continutServer, versiuneServer) {
  if (!ciorna) return 'nimic'
  if (egalCiorna(ciorna.continut, continutServer)) return 'identica'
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
