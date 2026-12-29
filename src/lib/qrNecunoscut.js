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
// r2 (jak #1555 r1): decizia + scrierea marcajului sub lacăt, imediat înaintea trimiterii (subLacat); rezultatul unei trimiteri atinge
// marcajul doar dacă e încă al ei (actualizeazaMarcajCheie); urma cheilor confirmate (noteazaConfirmata); amprenta ca serverul (valoriCaServerul).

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
      token: typeof j.token === 'string' ? j.token : null, cerereAlta: j.cerereAlta === true,
      // r2: trimiterea era pe un bon comun existent („continui un bon”) — după reîncărcare, bonul închis nu mai apare în listă (vezi pagina)
      peBon: j.peBon === true, bonCod: typeof j.bonCod === 'string' ? j.bonCod : null }
  } catch { stergeNecunoscut(storage, idUtilaj); return null }
}

/** Scrie marcajul; întoarce 'scris' sau 'fara' (fără storage / plin / blocat). Cheia / amprenta doar împreună (altfel marcaj vechi). */
export function scrieNecunoscut(storage, idUtilaj, { sursa = null, litri = null, la = Date.now(), cheie = null, amprenta = null, nesigur = false, token = null, cerereAlta = false,
  peBon = false, bonCod = null } = {}) {
  if (!storage || idUtilaj == null) return 'fara'
  const corp = { la, sursa, litri: Number.isFinite(litri) ? litri : null }
  if (peBon === true) Object.assign(corp, { peBon: true, bonCod: typeof bonCod === 'string' ? bonCod : null })
  if (cerereAlta === true) corp.cerereAlta = true
  else if (typeof cheie === 'string' && typeof amprenta === 'string') Object.assign(corp, { cheie, amprenta, nesigur: nesigur === true, token })
  try { storage.setItem(cheiaNecunoscut(idUtilaj), JSON.stringify(corp)); return 'scris' } catch { return 'fara' }
}

/** Sursele / modurile la care funcția folosește cheia cererii (aceeași regulă ca pe server: cheiaSeAplica în qr-alimentare-submit). */
export const cuCheieStatie = (sursa, bonMode) => (sursa === 'rompetrol' || sursa === 'benzinarie') && (bonMode === 'individual' || bonMode === 'leaga_bon')

// Plafoanele constrângerii BD check_ore_km_sanity, aceleași ca în funcția qr-alimentare-submit (MAX_ORE_BD / MAX_KM_BD)
const MAX_ORE_BD = 100000
const MAX_KM_BD = 2000000

/**
 * r2 (jak #1555 r1 P3): valorile EXACT cum le compară serverul la aceeași cheie (qr-alimentare-submit, comparaCerereStatie):
 * litrii la 2 zecimale (sutimi, ca numeric(10,2)); orele / km rotunjite la întreg, doar în intervalul acceptat, cu protecția ore↔km
 * (orele peste 100.000 la un vehicul cu plăcuță devin km; altfel se aruncă); șantierul doar întreg; bonul: id-ul are prioritate față de cod,
 * iar la „Doar acest utilaj” bonul nu contează (serverul îl ignoră). Paritatea cu serverul: tabelul de cazuri din qrNecunoscut.test.js.
 */
export function valoriCaServerul({ litri, ore, km, arePlacuta, siteId, bonMode, bonId, bonCod }) {
  const n = x => (x == null ? NaN : Number(x))
  let o = n(ore) > 0 && n(ore) < 1000000 ? Math.round(n(ore)) : null
  let k = n(km) > 0 && n(km) < 10000000 ? Math.round(n(km)) : null
  if (o != null && o > MAX_ORE_BD) { if (arePlacuta && k == null && o <= MAX_KM_BD) k = o; o = null }
  if (k != null && k > MAX_KM_BD) k = null
  let bon = null
  if (bonMode === 'leaga_bon') {
    if (bonId && Number.isInteger(bonId)) bon = ['id', bonId]
    else if (bonCod && /^\d{3,6}$/.test(String(bonCod))) bon = ['cod', String(bonCod)]
  }
  return { sutimi: Number.isFinite(n(litri)) ? Math.round(n(litri) * 100) : null, ore: o, km: k, siteId: Number.isInteger(siteId) ? siteId : null, bon }
}

/**
 * Amprenta datelor pe care serverul le compară la aceeași cheie (utilaj, sursă, șantier, litri, ore / km, tronson, bon), normalizate ca pe
 * server (valoriCaServerul). FĂRĂ PIN: secretul nu se ține pe telefon; alt șofer pe aceeași cheie = CERERE_ALTA pe server, nimic scris.
 * Pozele nu intră (decizia coordonatorului: nu fac parte din identitatea cererii). 'v2' (r2): marcajele 'v1' nu se mai potrivesc → blocarea.
 */
export function amprentaStatie({ activeId, sursa, siteId, litri, ore, km, arePlacuta = false, tronsonId, tronsonNuStiu, bonMode, bonId, bonCod }) {
  const v = valoriCaServerul({ litri, ore, km, arePlacuta, siteId, bonMode, bonId, bonCod })
  return JSON.stringify(['v2', activeId ?? null, sursa ?? null, v.siteId, v.sutimi, v.ore, v.km, Number.isInteger(tronsonId) ? tronsonId : null,
    tronsonNuStiu === true, bonMode ?? null, v.bon])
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

/**
 * r2 (jak #1555 r1 P2): rezultatul unei trimiteri cu cheie (necunoscut / refuz după un necunoscut / CERERE_ALTA) se scrie pe telefon DOAR
 * dacă acolo e încă marcajul ACELEI trimiteri (aceeași cheie ȘI același token). Lipsă (ridicat de altă filă după succes sau de om) = nu
 * reînvie; marcajul altei trimiteri (altă cheie, sau aceeași cheie retrimisă de altă filă) = nu se suprascrie. 'scris' | 'neatins' | 'fara'.
 */
export function actualizeazaMarcajCheie(storage, idUtilaj, cheie, token, date) {
  const mk = citesteNecunoscut(storage, idUtilaj)
  if (!mk || mk.cheie !== cheie || mk.token !== token) return 'neatins'
  return scrieNecunoscut(storage, idUtilaj, date)
}

// r2 (jak #1555 r1 P2): urma SCURTĂ a cheilor confirmate pe acest telefon (succes, inclusiv „deja”), pe utilaj: un răspuns întârziat al altei
// file pentru aceeași cheie spune „înregistrată” (nu „nu știu”) și nu reînvie marcajul. Expiră; o urmă pierdută / expirată nu dublează nimic
// (retrimiterea folosește aceeași cheie, iar serverul răspunde „deja”).
export const PREFIX_CONFIRMAT = 'qr_alim_confirmat|'
export const ORE_URMA_CONFIRMARE = 12
const MAX_URME = 10
const citesteUrme = (storage, idUtilaj, acum) => {
  try {
    const j = JSON.parse(storage.getItem(`${PREFIX_CONFIRMAT}${idUtilaj}`) || '[]')
    return Array.isArray(j) ? j.filter(u => u && typeof u.cheie === 'string' && Number.isFinite(u.la) && acum - u.la <= ORE_URMA_CONFIRMARE * 3600000 && u.la - acum <= 3600000) : []
  } catch { return [] }
}
/** Notează cheia confirmată (cu id-ul alimentării); fără storage / plin = nimic. */
export function noteazaConfirmata(storage, idUtilaj, cheie, alimentareId = null, acum = Date.now(), amprenta = null) {
  if (!storage || idUtilaj == null || typeof cheie !== 'string') return false
  try {
    const urme = [{ cheie, la: acum, alimentare_id: Number.isSafeInteger(alimentareId) ? alimentareId : null, amprenta: typeof amprenta === 'string' ? amprenta : null },
      ...citesteUrme(storage, idUtilaj, acum).filter(u => u.cheie !== cheie)].slice(0, MAX_URME)
    storage.setItem(`${PREFIX_CONFIRMAT}${idUtilaj}`, JSON.stringify(urme))
    return true
  } catch { return false }
}
/** Urma cheii confirmate ({ cheie, la, alimentare_id }) sau null. */
export function urmaConfirmata(storage, idUtilaj, cheie, acum = Date.now()) {
  if (!storage || idUtilaj == null || typeof cheie !== 'string') return null
  return citesteUrme(storage, idUtilaj, acum).find(u => u.cheie === cheie) || null
}
/** r3 (jak #1555 r2 P1): cea mai nouă alimentare CONFIRMATĂ de pe acest telefon cu exact aceleași date (amprenta), sau null. */
export function urmaCuAmprenta(storage, idUtilaj, amprenta, acum = Date.now()) {
  if (!storage || idUtilaj == null || typeof amprenta !== 'string') return null
  return citesteUrme(storage, idUtilaj, acum).find(u => u.amprenta === amprenta) || null
}

/**
 * r2 (jak #1555 r1 P1): secțiunea „recitește marcajul + decide + scrie” rulează sub navigator.locks (excludere între filele aceluiași telefon)
 * acolo unde există; altfel direct. `f` e SINCRONĂ (fără await între citire și scriere). Întoarce rezultatul lui `f`.
 */
export async function subLacat(nume, f, nav = typeof navigator !== 'undefined' ? navigator : null) {
  const locks = nav?.locks
  if (locks && typeof locks.request === 'function') {
    let rulat = false
    try { return await locks.request(nume, () => { rulat = true; return f() }) }
    catch (e) { if (rulat) throw e }   // lacătul indisponibil (nu f) → secțiunea sincronă, mai jos
  }
  return f()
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
