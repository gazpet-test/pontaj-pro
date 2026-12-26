// Anti-dublura importului în masă de documente personale (HR → Documente personale → Import), funcție pură, fără React / Supabase.
// Review #1530 r1 P1: fișierele alese cât lista documentelor existente încă se încărca primeau isDuplicate=false și action='ready'
// pentru totdeauna; acum rândurile se remarchează când lista completă ajunge și încă o dată chiar înaintea importului.
export const MSG_DUBLURA = '🔁 Duplicat — există deja în BD'

/**
 * Reverifică dublurile pe TOATE rândurile față de lista completă `existingDocs` (Set de `${employee_id}::${fisier_nume}`).
 * `existingDocs` null / undefined = lista necitită → rândurile rămân cum sunt (importul e oricum blocat în ecran).
 * Rândurile deja importate (statusFinal 'success') nu se ating. Întoarce ACELAȘI tablou dacă nimic nu s-a schimbat.
 */
export function marcheazaDubluri(rows, existingDocs) {
  if (!existingDocs) return rows
  let schimbat = false
  const out = rows.map(r => {
    if (r.statusFinal === 'success') return r
    const isDuplicate = !!(r.employeeId && r.file?.name && existingDocs.has(`${r.employeeId}::${r.file.name}`))
    if (isDuplicate === !!r.isDuplicate) return r
    schimbat = true
    if (isDuplicate) return { ...r, isDuplicate: true, action: 'skip', errorMsg: MSG_DUBLURA }
    const fostDublura = r.errorMsg === MSG_DUBLURA
    return { ...r, isDuplicate: false, errorMsg: fostDublura ? null : r.errorMsg, action: fostDublura ? (r.employeeId && r.tipId ? 'ready' : 'review') : r.action }
  })
  return schimbat ? out : rows
}
