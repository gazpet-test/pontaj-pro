// Pagina QR (alimentări), sursele FĂRĂ cheie de cerere (Rompetrol / Alte stații / bon comun) — T4 r2 (review #1550 r1 P1):
// o trimitere al cărei rezultat nu se știe (rețea, timeout, 5xx, răspuns necitibil) POATE fi deja înregistrată pe server. Funcția de pe
// server nu are cheie de cerere pe aceste surse (aceea e altă livrare), deci o a doua apăsare ar putea dubla alimentarea.
// REGULA: rezultatul necunoscut lasă pe telefon un MARCAJ pe utilaj; cât marcajul există, pagina nu trimite nicio alimentare pentru acel
// utilaj, până când omul bifează explicit „Am verificat, nu s-a înregistrat”. Marcajul supraviețuiește reîncărcării paginii (localStorage),
// iar fără localStorage (mod privat / plin) rămâne doar cât pagina e deschisă, și ecranul o spune.
// Refuz SIGUR = răspuns 4xx cu JSON și mesaj de eroare de la funcția noastră (toate refuzurile ei vin înaintea scrierii alimentării).
// Regulile sunt pure (fără DOM), testate în qrNecunoscut.test.js.

export const PREFIX_NECUNOSCUT = 'qr_alim_necunoscut|'
export const ORE_PASTRARE = 48   // după atât, alimentarea se vede de mult în listele biroului; marcajul vechi se aruncă

export const cheiaNecunoscut = idUtilaj => `${PREFIX_NECUNOSCUT}${idUtilaj}`

/** Storage-ul telefonului; lipsă / blocat = null (fără marcaj păstrat, pagina merge doar cu starea din memorie). */
export function storageTelefon(win = typeof window !== 'undefined' ? window : null) {
  try { return win?.localStorage || null } catch { return null }
}

/**
 * Felul răspunsului la sursele fără cheie: 'ok' (alimentare înregistrată, cu id), 'refuz' (4xx cu mesajul funcției — nimic scris) sau
 * 'necunoscut' (orice altceva: rețea, 5xx, 2xx fără id, 4xx fără JSON / fără mesaj, de ex. pagina de eroare a unui proxy).
 */
export function felRaspunsFaraCheie({ status, corp, eroareRetea }) {
  if (eroareRetea || !Number.isInteger(status)) return 'necunoscut'
  if (status === 200) return corp && corp.success === true && Number.isSafeInteger(corp.alimentare_id) && corp.alimentare_id > 0 ? 'ok' : 'necunoscut'
  if (status >= 400 && status < 500 && corp && typeof corp === 'object' && typeof corp.error === 'string' && corp.error.trim()) return 'refuz'
  return 'necunoscut'
}

/** Marcajul utilajului: { la, sursa, litri } sau null (lipsă / stricat / mai vechi de ORE_PASTRARE — acestea se șterg). */
export function citesteNecunoscut(storage, idUtilaj, acum = Date.now()) {
  if (!storage || idUtilaj == null) return null
  const k = cheiaNecunoscut(idUtilaj)
  let brut = null
  try { brut = storage.getItem(k) } catch { return null }
  if (brut == null) return null
  try {
    const j = JSON.parse(brut)
    if (!j || typeof j !== 'object' || !Number.isFinite(j.la) || acum - j.la > ORE_PASTRARE * 3600000 || j.la - acum > 3600000) throw new Error('vechi / stricat')
    return { la: j.la, sursa: typeof j.sursa === 'string' ? j.sursa : null, litri: Number.isFinite(j.litri) ? j.litri : null }
  } catch { stergeNecunoscut(storage, idUtilaj); return null }
}

/** Scrie marcajul; întoarce 'scris' sau 'fara' (fără storage / plin / blocat). */
export function scrieNecunoscut(storage, idUtilaj, { sursa = null, litri = null, la = Date.now() } = {}) {
  if (!storage || idUtilaj == null) return 'fara'
  try { storage.setItem(cheiaNecunoscut(idUtilaj), JSON.stringify({ la, sursa, litri: Number.isFinite(litri) ? litri : null })); return 'scris' } catch { return 'fara' }
}

export function stergeNecunoscut(storage, idUtilaj) {
  if (!storage || idUtilaj == null) return false
  try { storage.removeItem(cheiaNecunoscut(idUtilaj)); return true } catch { return false }
}

export const NUME_SURSA = { rompetrol: 'Rompetrol', benzinarie: 'Alte stații', oscar: 'Rezervor șantier' }

/** Ora (Europe/Bucharest) a trimiterii cu rezultat necunoscut: „HH:MM”, cu ziua dacă nu e azi. */
export function oraTrimiterii(la, acum = Date.now()) {
  const zi = o => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Bucharest', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(o))
  const f = opt => new Intl.DateTimeFormat('ro-RO', { timeZone: 'Europe/Bucharest', ...opt }).format(new Date(la))
  const ora = f({ hour: '2-digit', minute: '2-digit' })
  return zi(la) === zi(acum) ? ora : `${f({ day: '2-digit', month: '2-digit' })} ${ora}`
}
