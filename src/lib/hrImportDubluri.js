// Anti-dublura importului în masă de documente personale (HR → Documente personale → Import), funcție pură, fără React / Supabase.
// Review #1530 r1 P1: fișierele alese cât lista documentelor existente încă se încărca primeau isDuplicate=false și action='ready'
// pentru totdeauna; acum rândurile se remarchează când lista completă ajunge și încă o dată chiar înaintea importului.
// Review r2: același fișier de două ori în ACELAȘI lot (sau după un rând deja importat din lot) e tot dublură — primul rămâne, restul „skip”.
// Review r3 P2: se remarchează și după ștergerea unui rând / schimbarea angajatului, ca dublura rămasă singură să redevină ce era.
// Review Astra 6.3 P1 (27.12.2026): „ce era” se ȚINE pe rând (`baza` = { action, errorMsg } fără dublură), nu se reinventează din
// employeeId && tipId — un rând cu încredere mică („⚠ Verifică”) rămas singur după ștergerea geamănului redevenea „ready” și intra la import.
export const MSG_DUBLURA = '🔁 Duplicat — există deja în BD'
export const MSG_DUBLURA_LOT = '🔁 Duplicat — același fișier apare de două ori în acest lot'
export const MSG_MARIME = '⏭ Peste 10 MB'
// cheia față de BD: angajat + numele fișierului (atât păstrează hr_documente_personale; aceeași regulă ca pe main)
const cheiaRandului = r => r.employeeId && r.file?.name ? `${r.employeeId}::${r.file.name}` : null
// review Jakarinos #1530 r63 P2: în LOT „același fișier” = același nume ȘI aceeași mărime ȘI același tip — două documente diferite numite
// amândouă scan.pdf (mărimi / tipuri diferite) se importă amândouă, ca pe main, nu „primul rămâne, al doilea skip”
const cheiaInLot = r => { const k = cheiaRandului(r); return k ? `${k}::${r.file.size ?? ''}::${r.file.type ?? ''}` : null }

/**
 * Ce ar fi rândul FĂRĂ dublură: { action, errorMsg }. Ecranul o pune la crearea rândului și o recalculează când omul alege angajatul / tipul;
 * un rând fără `baza` marcat dublură (nu știm ce era) rămâne „review” — omul verifică, nu se promovează la „ready”.
 */
export const bazaRandului = r => r.baza || (r.isDuplicate ? { action: 'review', errorMsg: null } : { action: r.action, errorMsg: r.errorMsg ?? null })

/**
 * Reverifică dublurile pe TOATE rândurile față de lista completă `existingDocs` (Set de `${employee_id}::${fisier_nume}`) și față de
 * rândurile de dinaintea lor din același lot. `existingDocs` null / undefined = lista necitită → rândurile rămân cum sunt (importul e
 * oricum blocat în ecran). Rândurile deja importate (statusFinal 'success') nu se ating, dar cheia lor contează ca „există în BD”.
 * Rezultatul fiecărui rând e DETERMINIST din baza lui + starea de dublură (acțiunea, mesajul, flagul); întoarce ACELAȘI tablou dacă nimic nu s-a schimbat.
 */
export function marcheazaDubluri(rows, existingDocs) {
  if (!existingDocs) return rows
  const importate = new Set(rows.filter(r => r.statusFinal === 'success').map(cheiaInLot).filter(Boolean))   // importate din acest lot: pe cheia completă
  let schimbat = false
  const inLot = new Set()
  const out = rows.map(r => {
    if (r.statusFinal === 'success') return r
    const cheie = cheiaRandului(r), cheieLot = cheiaInLot(r)
    const inBd = !!(cheie && (existingDocs.has(cheie) || importate.has(cheieLot)))
    const inLotDeja = !!(cheieLot && !inBd && inLot.has(cheieLot))
    if (cheieLot) inLot.add(cheieLot)
    const baza = bazaRandului(r)
    const tinta = inBd || inLotDeja
      ? { isDuplicate: true, action: 'skip', errorMsg: inBd ? MSG_DUBLURA : MSG_DUBLURA_LOT }
      : { isDuplicate: false, action: baza.action, errorMsg: baza.errorMsg }
    if (r.baza === baza && !!r.isDuplicate === tinta.isDuplicate && r.action === tinta.action && (r.errorMsg ?? null) === tinta.errorMsg) return r
    schimbat = true
    return { ...r, baza, ...tinta }
  })
  return schimbat ? out : rows
}
