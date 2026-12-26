// Ciorna raportului zilnic de pe telefon (/m), ținută pe telefon (localStorage) până la salvarea confirmată (audit teren 26.12.2026, T3 + T10):
// pe un Android ieftin aplicația camerei închide fila browserului, iar la întoarcere pagina pornea de la zero — tot textul scris era pierdut.
// Regulile (pure, fără DOM; testate în raportCiorna.test.js):
//   - o ciornă pe cheie = cont + lucrare + ziua raportului (textul unei lucrări nu se mută niciodată pe alta — T10);
//   - se scrie doar când conținutul diferă de ce e pe server (baza încărcată); egal cu baza = ciorna se șterge (nu rămâne „reluată” degeaba);
//   - după salvarea confirmată de server ecranul o șterge; o ciornă stricată (JSON invalid, formă neașteptată) se aruncă, nu pică ecranul;
//   - fără localStorage (mod privat, browser vechi) totul e „fără ciornă”, ecranul merge ca înainte.
// Nu intră în ciornă: pozele (fișierele nu se pot păstra), utilajele (vin din Logistica / raportul anterior), distribuția.

export const PREFIX_CIORNA = 'rz_ciorna|'
export const ZILE_PASTRARE = 14   // o ciornă mai veche de atât nu mai e de folos (raportul se poate face doar 7 zile în urmă)
const CAMPURI_TEXT = ['lucrari', 'masini', 'probleme', 'subcontractori', 'aprovizionare', 'planMaine']

export const cheiaCiorna = (uid, siteId, zi) => `${PREFIX_CIORNA}${uid}|${siteId}|${zi}`

const text = v => (typeof v === 'string' ? v : '')
const intreg = v => { const n = Number(v); return Number.isInteger(n) && n >= 0 ? n : 0 }

/** Forma canonică a conținutului (doar câmpurile păstrate, tipuri sigure): aceeași funcție pentru baza de pe server și pentru ciornă. */
export function continutCiorna(c) {
  const o = c && typeof c === 'object' ? c : {}
  const out = {}
  for (const k of CAMPURI_TEXT) out[k] = text(o[k])
  const p = o.personal && typeof o.personal === 'object' ? o.personal : null
  out.personal = p ? Object.fromEntries(Object.keys(p).sort().map(k => [k, intreg(p[k])])) : null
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

/** Ciorna de pe cheie: { la, continut } sau null (lipsă / stricată — cea stricată se șterge). */
export function citesteCiorna(storage, cheie) {
  if (!storage) return null
  let brut = null
  try { brut = storage.getItem(cheie) } catch { return null }
  if (brut == null) return null
  try {
    const j = JSON.parse(brut)
    if (!j || typeof j !== 'object' || !Number.isFinite(j.la) || !j.continut || typeof j.continut !== 'object') throw new Error('formă')
    return { la: j.la, continut: continutCiorna(j.continut) }
  } catch { stergeCiorna(storage, cheie); return null }
}

/**
 * Scrie ciorna dacă diferă de bază, altfel o șterge. Întoarce 'scris' | 'sters' | 'fara' (fără storage sau storage plin / blocat).
 * `la` = momentul (ms) de când e textul, arătat omului la reluare.
 */
export function scrieCiorna(storage, cheie, continut, baza, la = Date.now()) {
  if (!storage) return 'fara'
  if (egalCiorna(continut, baza)) return stergeCiorna(storage, cheie) ? 'sters' : 'fara'
  try { storage.setItem(cheie, JSON.stringify({ la, continut: continutCiorna(continut) })); return 'scris' } catch { return 'fara' }
}

export function stergeCiorna(storage, cheie) {
  if (!storage) return false
  try { storage.removeItem(cheie); return true } catch { return false }
}

// ── Trimiterea în curs (review r2 P1): cât serverul nu a confirmat încă salvarea, ce s-a trimis stă pe telefon ca „trimis, neconfirmat”.
// Dacă omul iese din ecran în acest timp și îl redeschide, formularul pornește din ce a trimis (nu din ce e încă pe server), iar baza față de
// care se judecă ciorna e tot ce a trimis: revenirea la textul vechi rămâne o alegere a lui, păstrată. Marcajul dispare la confirmare / eroare
// (atunci, fără ciornă, conținutul trimis redevine ciornă) sau, dacă nu mai vine niciun răspuns, după MINUTE_TRIMIS (tot ca ciornă).
export const PREFIX_TRIMIS = 'rz_trimis|'
export const MINUTE_TRIMIS = 15
export const cheiaTrimis = cheieCiorna => PREFIX_TRIMIS + String(cheieCiorna).slice(PREFIX_CIORNA.length)

export function scrieTrimis(storage, cheieCiorna, id, continut, la = Date.now()) {
  if (!storage) return false
  try { storage.setItem(cheiaTrimis(cheieCiorna), JSON.stringify({ la, id: String(id), continut: continutCiorna(continut) })); return true } catch { return false }
}

/** Marcajul trimiterii în curs: { la, id, continut, expirat, esuat } sau null (lipsă / stricat — cel stricat se șterge). */
export function citesteTrimis(storage, cheieCiorna, acum = Date.now()) {
  if (!storage) return null
  const k = cheiaTrimis(cheieCiorna)
  let brut = null
  try { brut = storage.getItem(k) } catch { return null }
  if (brut == null) return null
  try {
    const j = JSON.parse(brut)
    if (!j || typeof j !== 'object' || !Number.isFinite(j.la) || typeof j.id !== 'string' || !j.continut || typeof j.continut !== 'object') throw new Error('formă')
    return { la: j.la, id: j.id, continut: continutCiorna(j.continut), expirat: acum - j.la > MINUTE_TRIMIS * 60000, esuat: j.esuat === true }
  } catch { stergeTrimis(storage, cheieCiorna); return null }
}

/**
 * Trimiterea a picat într-un ecran deja închis: marcajul (doar dacă e al aceleiași trimiteri) rămâne cu `esuat`, ca ecranul redeschis între
 * timp — care a pornit din conținutul trimis — să afle că baza lui nu s-a salvat și să revină la ce e pe server. Întoarce true dacă l-a marcat.
 */
export function marcheazaEsuat(storage, cheieCiorna, id) {
  if (!storage) return false
  try {
    const j = JSON.parse(storage.getItem(cheiaTrimis(cheieCiorna)) || 'null')
    if (!j || j.id !== String(id)) return false
    storage.setItem(cheiaTrimis(cheieCiorna), JSON.stringify({ ...j, esuat: true })); return true
  } catch { return false }
}

/** Șterge marcajul; cu `id` dat, doar dacă e al aceleiași trimiteri (o trimitere mai nouă din alt ecran nu e atinsă). */
export function stergeTrimis(storage, cheieCiorna, id = null) {
  if (!storage) return false
  try {
    if (id != null) { const j = JSON.parse(storage.getItem(cheiaTrimis(cheieCiorna)) || 'null'); if (j && j.id !== String(id)) return false }
    storage.removeItem(cheiaTrimis(cheieCiorna)); return true
  } catch { return false }
}

/** Șterge ciornele și marcajele mai vechi de ZILE_PASTRARE (orice cont / lucrare); întoarce câte a șters. Erorile de storage = 0. */
export function curataCiorneVechi(storage, acum = Date.now()) {
  if (!storage) return 0
  const deSters = []
  try {
    for (let i = 0; i < storage.length; i++) {
      const k = storage.key(i)
      if (!k || !(k.startsWith(PREFIX_CIORNA) || k.startsWith(PREFIX_TRIMIS))) continue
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
