// ════════════════════════════════════════════════════════════════════════════
// Chat Web Gazpet: „Trimite locația” (meniul agrafei), funcții pure.
// CONTRACTUL mesajului (se trimite ca mesaj TEXT obișnuit, deci îl văd și clienții vechi și panoul din ERP):
//   📍 Locație (±<N> m): https://www.google.com/maps?q=<LAT>,<LNG>
// N = precizia în metri (întreg, cel puțin 1); LAT / LNG cu exact 6 zecimale (punct), LAT în [-90, 90], LNG în [-180, 180].
// Bula recunoaște STRICT acest format (tot textul, coordonate valide) și arată un card cu „Deschide harta”; orice altceva (alt
// domeniu, text în plus, coordonate în afara intervalului, alt număr de zecimale) rămâne text simplu. Linkul cardului se reface din
// numerele citite, nu se ia din text. Fără hărți încărcate de la terți în chat.
// ════════════════════════════════════════════════════════════════════════════

export const PIN = String.fromCodePoint(0x1F4CD)              // 📍
const PLUS_MINUS = String.fromCharCode(0xB1)                  // ±
export const PREFIX_LOCATIE = `${PIN} Locație (${PLUS_MINUS}`
const HARTA = 'https://www.google.com/maps?q='

const coordonateValide = (lat, lng) => Number.isFinite(lat) && Number.isFinite(lng) && lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180

/** precizia afișată / trimisă: metri întregi, cel puțin 1; null dacă nu e un număr valid */
export function metriPrecizie(precizie) {
  const p = Number(precizie)
  return Number.isFinite(p) && p >= 0 ? Math.max(1, Math.round(p)) : null
}

/** adresa hărții pentru coordonate (6 zecimale) */
export const adresaHarta = (lat, lng) => `${HARTA}${Number(lat).toFixed(6)},${Number(lng).toFixed(6)}`

/** textul mesajului pentru o poziție; null dacă poziția nu e validă (nu se trimite nimic) */
export function textLocatie(lat, lng, precizie) {
  // doar numere adevărate (null / '' / text NU devin 0, adică un punct inventat)
  const la = typeof lat === 'number' ? lat : NaN, lo = typeof lng === 'number' ? lng : NaN
  const m = typeof precizie === 'number' ? metriPrecizie(precizie) : null
  if (!coordonateValide(la, lo) || m == null) return null
  return `${PREFIX_LOCATIE}${m} m): ${adresaHarta(la, lo)}`
}

// tot textul, ancorat: precizia 1–7 cifre și coordonatele fără zerouri în față (ca toFixed), cu semn opțional și exact 6 zecimale
const NUMAR = '(-?(?:0|[1-9][0-9]{0,2})\\.[0-9]{6})'
const TIPAR = new RegExp('^' + PIN + ' Locație \\(' + PLUS_MINUS + '([1-9][0-9]{0,6}) m\\): https://www\\.google\\.com/maps\\?q=' + NUMAR + ',' + NUMAR + '$', 'u')

/** { lat, lng, precizie, url } dacă textul e EXACT un mesaj de locație valid; altfel null */
export function citesteLocatie(text) {
  if (typeof text !== 'string') return null
  const m = TIPAR.exec(text)
  if (!m) return null
  const lat = Number(m[2]), lng = Number(m[3])
  if (!coordonateValide(lat, lng)) return null
  return { lat, lng, precizie: Number(m[1]), url: adresaHarta(lat, lng) }
}

/** motivul pe înțelesul omului când poziția nu se poate afla (codurile GeolocationPositionError) */
export function textEroareLocatie(eroare) {
  const cod = Number(eroare?.code)
  if (cod === 1) return 'Nu ai dat voie la locație. Permite-o din setările browserului (iconița de lângă adresă → Permisiuni → Locație) sau ale telefonului, apoi încearcă din nou.'
  if (cod === 2) return 'Poziția nu s-a putut afla (fără semnal). Pornește locația telefonului, ieși în aer liber dacă poți, apoi încearcă din nou.'
  if (cod === 3) return 'Poziția nu a venit la timp. Încearcă din nou, eventual în aer liber.'
  return 'Locația nu se poate afla pe acest dispozitiv / browser.'
}
