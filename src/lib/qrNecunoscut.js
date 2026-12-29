// Pagina QR (alimentări), sursele FĂRĂ cheie de cerere (Rompetrol / Alte stații / bon comun) — T4 r2 (review #1550 r1 P1):
// o trimitere al cărei rezultat nu se știe (rețea, timeout, 5xx, răspuns necitibil) POATE fi deja înregistrată pe server. Funcția de pe
// server nu are cheie de cerere pe aceste surse (aceea e altă livrare), deci o a doua apăsare ar putea dubla alimentarea.
// REGULA: rezultatul necunoscut lasă pe telefon un MARCAJ pe utilaj; cât marcajul există, pagina nu trimite nicio alimentare pentru acel
// utilaj, până când omul bifează explicit „Am verificat, nu s-a înregistrat”. Marcajul supraviețuiește reîncărcării paginii (localStorage),
// iar fără localStorage (mod privat / plin) rămâne doar cât pagina e deschisă, și ecranul o spune.
// Refuz SIGUR = răspuns 4xx cu JSON și mesaj de eroare de la funcția noastră (toate refuzurile ei vin înaintea scrierii alimentării).
// Regulile sunt pure (fără DOM), testate în qrNecunoscut.test.js.
// 29.12.2026 (cheia cererii, după publicarea funcției): la Rompetrol / Alte stații, „individual” și „leagă de bon”, funcția de pe server
// folosește cheia cererii (qr_cerere_id). Marcajul utilajului ține atunci și CHEIA + AMPRENTA datelor trimise; e scris ÎNAINTEA trimiterii,
// deci o reîncărcare a paginii cât cererea e pe drum îl găsește. Cu aceleași date (formularul poate fi refăcut de om) → „Trimite din nou
// (nu se dublează)”, cu ACEEAȘI cheie; cu alte date → blocarea de mai sus. „Bon comun nou” și marcajele vechi (fără cheie) = ca înainte.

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

const RE_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/**
 * Marcajul utilajului: { la, sursa, litri, cheie, amprenta, nesigur, token, cerereAlta } sau null (lipsă / stricat / mai vechi de
 * ORE_PASTRARE — acestea se șterg). cheie / amprenta = null pe marcajele vechi (fără cheie) sau cu formă greșită → tratat ca marcaj vechi.
 */
export function citesteNecunoscut(storage, idUtilaj, acum = Date.now()) {
  if (!storage || idUtilaj == null) return null
  const k = cheiaNecunoscut(idUtilaj)
  let brut = null
  try { brut = storage.getItem(k) } catch { return null }
  if (brut == null) return null
  try {
    const j = JSON.parse(brut)
    if (!j || typeof j !== 'object' || !Number.isFinite(j.la) || acum - j.la > ORE_PASTRARE * 3600000 || j.la - acum > 3600000) throw new Error('vechi / stricat')
    const cuCheie = typeof j.cheie === 'string' && RE_UUID.test(j.cheie) && typeof j.amprenta === 'string' && j.amprenta !== '' && j.cerereAlta !== true
    return { la: j.la, sursa: typeof j.sursa === 'string' ? j.sursa : null, litri: Number.isFinite(j.litri) ? j.litri : null,
      cheie: cuCheie ? j.cheie : null, amprenta: cuCheie ? j.amprenta : null, nesigur: j.nesigur === true,
      token: typeof j.token === 'string' ? j.token : null, cerereAlta: j.cerereAlta === true }
  } catch { stergeNecunoscut(storage, idUtilaj); return null }
}

/** Scrie marcajul; întoarce 'scris' sau 'fara' (fără storage / plin / blocat). Cheia / amprenta doar împreună (altfel marcaj vechi). */
export function scrieNecunoscut(storage, idUtilaj, { sursa = null, litri = null, la = Date.now(), cheie = null, amprenta = null, nesigur = false, token = null, cerereAlta = false } = {}) {
  if (!storage || idUtilaj == null) return 'fara'
  const corp = { la, sursa, litri: Number.isFinite(litri) ? litri : null }
  if (cerereAlta === true) corp.cerereAlta = true
  else if (typeof cheie === 'string' && typeof amprenta === 'string') Object.assign(corp, { cheie, amprenta, nesigur: nesigur === true, token })
  try { storage.setItem(cheiaNecunoscut(idUtilaj), JSON.stringify(corp)); return 'scris' } catch { return 'fara' }
}

/** Sursele / modurile la care funcția folosește cheia cererii (aceeași regulă ca pe server: cheiaSeAplica în qr-alimentare-submit). */
export const cuCheieStatie = (sursa, bonMode) => (sursa === 'rompetrol' || sursa === 'benzinarie') && (bonMode === 'individual' || bonMode === 'leaga_bon')

/**
 * Amprenta datelor pe care serverul le compară la aceeași cheie (utilaj, sursă, șantier, litri, ore / km, tronson, bon). FĂRĂ PIN: secretul
 * nu se ține pe telefon; alt șofer pe aceeași cheie = CERERE_ALTA pe server, nimic scris. Pozele nu intră (serverul nu le compară).
 */
export function amprentaStatie({ activeId, sursa, siteId, litri, ore, km, tronsonId, tronsonNuStiu, bonMode, bonId, bonCod }) {
  const nr = x => (Number.isFinite(x) ? x : null)
  return JSON.stringify(['v1', activeId ?? null, sursa ?? null, siteId ?? null, nr(litri), nr(ore), nr(km), tronsonId ?? null, tronsonNuStiu === true,
    bonMode ?? null, bonId ?? null, bonCod ?? null])
}

/**
 * La apăsare, pe sursele cu cheie: { fel: 'nou' } (niciun marcaj: cheie nouă) | { fel: 'retrimite', cheie } (marcajul are cheie și ACEEAȘI
 * amprentă: aceeași cheie, serverul răspunde „deja” sau scrie o singură dată) | { fel: 'blocat' } (marcaj vechi, alte date, CERERE_ALTA).
 */
export function decizieTrimitere(mk, amprenta) {
  if (!mk) return { fel: 'nou' }
  if (typeof mk.cheie === 'string' && mk.cheie && !mk.cerereAlta && typeof amprenta === 'string' && mk.amprenta === amprenta) return { fel: 'retrimite', cheie: mk.cheie }
  return { fel: 'blocat' }
}

/** Ridică marcajul DOAR dacă e încă al acestei trimiteri (aceeași cheie și, dacă e dat, același token): altă filă poate să-l fi rescris. */
export function ridicaMarcajCheie(storage, idUtilaj, cheie, token = null) {
  const mk = citesteNecunoscut(storage, idUtilaj)
  if (!mk || mk.cheie !== cheie || (token != null && mk.token !== token)) return false
  return stergeNecunoscut(storage, idUtilaj)
}

/** Răspunsul CERERE_ALTA al funcției: cheia e deja folosită pe server, cu alte date (nimic scris acum). */
export const eCerereAlta = (status, corp) => status === 409 && !!corp && corp.cod === 'CERERE_ALTA'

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
