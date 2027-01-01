// Descrierea vremii din meteo_cache (textul în engleză al furnizorului, ex. „Cloudy with Chance of Wintry Mix”) în română.
// Folosită de Meteo.jsx (vremeRo) și, prin el, de fila „📈 Dashboard” și de televizor. Textul e compus din bucăți:
//   <cer> [with <fenomen>] · <fenomen> · [Chance of | Slight Chance of | Scattered | Isolated | ...] <fenomen> · <a> and <b>
// Regula: dacă O SINGURĂ bucată nu e cunoscută, se afișează textul ORIGINAL, neschimbat (nu o traducere pe jumătate).

// cerul (starea norilor)
const CER = {
  'clear': 'Senin', 'mostly clear': 'Mai mult senin', 'partly clear': 'Parțial senin', 'sunny': 'Însorit', 'mostly sunny': 'Mai mult soare',
  'partly sunny': 'Parțial însorit', 'fair': 'Frumos', 'partly cloudy': 'Parțial noros', 'mostly cloudy': 'Mai mult noros', 'cloudy': 'Înnorat',
  'overcast': 'Cer acoperit',
}
// fenomenele (litere mici: apar și după „cu” / „posibil”)
const FENOMEN = {
  'rain': 'ploaie', 'light rain': 'ploaie slabă', 'heavy rain': 'ploaie puternică', 'showers': 'averse', 'rain showers': 'averse',
  'light showers': 'averse slabe', 'light rain showers': 'averse slabe', 'heavy showers': 'averse puternice', 'heavy rain showers': 'averse puternice',
  'drizzle': 'burniță', 'light drizzle': 'burniță slabă', 'freezing drizzle': 'burniță care îngheață', 'freezing rain': 'ploaie care îngheață (polei)',
  'light freezing rain': 'ploaie slabă care îngheață (polei)',
  'snow': 'ninsoare', 'light snow': 'ninsoare slabă', 'heavy snow': 'ninsoare puternică', 'snow showers': 'averse de ninsoare',
  'light snow showers': 'averse slabe de ninsoare', 'flurries': 'fulguială', 'snow flurries': 'fulguială', 'light flurries': 'fulguială',
  'blowing snow': 'viscol', 'wintry mix': 'lapoviță', 'rain and snow': 'lapoviță', 'rain/snow': 'lapoviță', 'rain and snow mix': 'lapoviță',
  'snow and rain': 'lapoviță', 'sleet': 'lapoviță', 'light sleet': 'lapoviță slabă', 'ice pellets': 'măzăriche', 'hail': 'grindină',
  'thunderstorms': 'furtuni', 'thunderstorm': 'furtună', 'storms': 'furtuni', 't-storms': 'furtuni', 'strong storms': 'furtuni puternice',
  'fog': 'ceață', 'freezing fog': 'ceață care îngheață (chiciură)', 'dense fog': 'ceață densă', 'mist': 'ceață slabă', 'haze': 'pâclă',
  'smoke': 'fum', 'dust': 'praf', 'blowing dust': 'praf ridicat de vânt', 'frost': 'brumă', 'ice': 'gheață', 'windy': 'vânt', 'breezy': 'vânt slab',
}
// prefixe de probabilitate / întindere: „Chance of Rain” → „posibil ploaie”; „Scattered Showers” → „averse pe alocuri”
const INAINTE = [['slight chance of ', 'puțin probabil '], ['chance of ', 'posibil '], ['possible ', 'posibil ']]
const PE_ALOCURI = ['scattered ', 'isolated ', 'patchy ', 'areas of ', 'periods of ', 'occasional ', 'widely scattered ']

const mare = s => (s ? s[0].toUpperCase() + s.slice(1) : s)

// un fenomen, cu prefixul lui (null = necunoscut)
function fenomen(p) {
  if (FENOMEN[p]) return FENOMEN[p]
  for (const [en, ro] of INAINTE) if (p.startsWith(en)) { const f = fenomen(p.slice(en.length)); return f ? ro + f : null }
  for (const en of PE_ALOCURI) if (p.startsWith(en)) { const f = fenomen(p.slice(en.length)); return f ? `${f} pe alocuri` : null }
  return null
}
// o listă de fenomene legate prin „and” (ex. „Light Rain and Fog”); întâi bucata întreagă (ex. „rain and snow” = lapoviță)
function fenomene(p) {
  const tot = fenomen(p)
  if (tot) return tot
  const parti = p.split(' and ')
  if (parti.length < 2) return null
  const ro = parti.map(fenomen)
  return ro.every(Boolean) ? ro.join(' și ') : null
}
// o bucată fără „with”: cer, fenomen sau „<cer> and <fenomen>” (ex. „Partly Cloudy and Windy”)
function bucata(p) {
  if (CER[p]) return CER[p]
  const f = fenomene(p)
  if (f) return mare(f)
  const i = p.indexOf(' and ')
  if (i > 0 && CER[p.slice(0, i)]) { const g = fenomene(p.slice(i + 5)); return g ? `${CER[p.slice(0, i)]}, ${g}` : null }
  return null
}

export function vremeRo(s = '') {
  const orig = s == null ? '' : String(s)
  const p = orig.trim().replace(/\s+/g, ' ').toLowerCase()
  if (!p) return orig
  const w = p.indexOf(' with ')
  if (w < 0) return bucata(p) ?? orig
  const cer = bucata(p.slice(0, w)), f = fenomene(p.slice(w + 6))
  if (!cer || !f) return orig
  // „Înnorat, posibil lapoviță” / „Înnorat cu averse”
  return /^(posibil|puțin probabil) /.test(f) ? `${cer}, ${f}` : `${cer} cu ${f}`
}
