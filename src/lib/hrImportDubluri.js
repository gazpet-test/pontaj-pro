// Anti-dublura importului în masă de documente personale (HR → Documente personale → Import), funcție pură, fără React / Supabase.
// Review #1530 r1 P1: fișierele alese cât lista documentelor existente încă se încărca primeau isDuplicate=false și action='ready'
// pentru totdeauna; acum rândurile se remarchează când lista completă ajunge și încă o dată chiar înaintea importului.
// Review r2: același fișier de două ori în ACELAȘI lot (sau după un rând deja importat din lot) e tot dublură — primul rămâne, restul „skip”.
// Review r3 P2: se remarchează și după ștergerea unui rând / schimbarea angajatului, ca dublura rămasă singură să redevină „ready”.
export const MSG_DUBLURA = '🔁 Duplicat — există deja în BD'
export const MSG_DUBLURA_LOT = '🔁 Duplicat — același fișier apare de două ori în acest lot'
const E_DUBLURA = msg => msg === MSG_DUBLURA || msg === MSG_DUBLURA_LOT
const cheiaRandului = r => r.employeeId && r.file?.name ? `${r.employeeId}::${r.file.name}` : null

/**
 * Reverifică dublurile pe TOATE rândurile față de lista completă `existingDocs` (Set de `${employee_id}::${fisier_nume}`) și față de
 * rândurile de dinaintea lor din același lot. `existingDocs` null / undefined = lista necitită → rândurile rămân cum sunt (importul e
 * oricum blocat în ecran). Rândurile deja importate (statusFinal 'success') nu se ating, dar cheia lor contează ca „există în BD”.
 * Întoarce ACELAȘI tablou dacă nimic nu s-a schimbat.
 */
export function marcheazaDubluri(rows, existingDocs) {
  if (!existingDocs) return rows
  const importate = new Set(rows.filter(r => r.statusFinal === 'success').map(cheiaRandului).filter(Boolean))
  let schimbat = false
  const inLot = new Set()
  const out = rows.map(r => {
    if (r.statusFinal === 'success') return r
    const cheie = cheiaRandului(r)
    const inBd = !!(cheie && (existingDocs.has(cheie) || importate.has(cheie)))
    const inLotDeja = !!(cheie && !inBd && inLot.has(cheie))
    if (cheie) inLot.add(cheie)
    const isDuplicate = inBd || inLotDeja
    const msg = inBd ? MSG_DUBLURA : MSG_DUBLURA_LOT
    if (isDuplicate === !!r.isDuplicate && (!isDuplicate || r.errorMsg === msg)) return r
    schimbat = true
    if (isDuplicate) return { ...r, isDuplicate: true, action: 'skip', errorMsg: msg }
    const fostDublura = E_DUBLURA(r.errorMsg)
    return { ...r, isDuplicate: false, errorMsg: fostDublura ? null : r.errorMsg, action: fostDublura ? (r.employeeId && r.tipId ? 'ready' : 'review') : r.action }
  })
  return schimbat ? out : rows
}
