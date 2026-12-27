// Sume de bani și cantități scrise de om într-un câmp text (scriere românească): UN singur cititor pentru toate ecranele cu valori.
// Acceptă: 12500 · 12500,50 · 12500.50 · 1,5 · 12.500,00 · 1.250.000 · 1 250 / 1 250,50 (spațiu ca separator de mii).
// Nu ghicește: „12.500” poate fi douăsprezece mii cinci sute (românește) sau 12,5 (punct zecimal) → răspunsul e
// „ambiguu” și ecranul îi cere omului să scrie fără echivoc (12500 sau 12,5). Orice altă formă = eroare, nu zero tăcut.
// Pasul final trece prin normalizeazaNumar (helperul existent, refuză numerele care nu încap exact în JS).
// Cantitățile (review r3 #1527: „1 250” pleca drept 1, „1.234,56” drept 1,234, „1,5” drept NULL) trec prin ACELAȘI cititor,
// doar cuvântul din mesaj diferă (citesteCantitateRo).
import { normalizeazaNumar } from './eipIntrareLogica.js'

const SPATII = /[\u0020\u00a0\u202f]/g
const FEL = {
  suma: { ce: 'o sumă', exemple: '12500 · 12.500,00 · 12500,50' },
  cantitate: { ce: 'o cantitate', exemple: '1250 · 1 250 · 1234,56 · 1,5' },
}

/**
 * citesteSumaRo(text) → { valoare, eroare, ambiguu }
 *  - gol → { valoare: null, eroare: '', ambiguu: null } (câmpul necompletat; apelantul decide dacă e obligatoriu)
 *  - corect → { valoare: număr ≥ 0, eroare: '', ambiguu: null }
 *  - ambiguu → { valoare: null, eroare: <întrebarea>, ambiguu: [mii, zecimal] }
 *  - invalid → { valoare: null, eroare: <mesaj>, ambiguu: null }
 */
export const citesteSumaRo = text => citesteNumarRo(text, FEL.suma)
/** Același cititor pentru cantități (bucăți, metri, kg): aceleași forme acceptate, mesajul vorbește de „cantitate”. */
export const citesteCantitateRo = text => citesteNumarRo(text, FEL.cantitate)

function citesteNumarRo(text, fel) {
  const invalid = brut => ({ valoare: null, eroare: `„${brut}” nu e ${fel.ce} validă. Exemple: ${fel.exemple}.`, ambiguu: null })
  if (text == null) return { valoare: null, eroare: '', ambiguu: null }
  if (typeof text === 'number') {
    return Number.isFinite(text) && text >= 0 ? { valoare: text, eroare: '', ambiguu: null } : invalid(String(text))
  }
  const brut = String(text).trim()
  if (!brut) return { valoare: null, eroare: '', ambiguu: null }
  let s = brut
  // spațiul e permis DOAR ca separator de mii corect grupat (1 250 / 1 250 000,5), nu oriunde
  if (/[\u0020\u00a0\u202f]/.test(s)) {
    if (!/^\d{1,3}(?:[\u0020\u00a0\u202f]\d{3})+(?:,\d+)?$/.test(s)) return invalid(brut)
    s = s.replace(SPATII, '')
  }
  let zecimal
  if (/^\d+$/.test(s)) zecimal = s
  else if (/^\d+,\d+$/.test(s)) zecimal = s.replace(',', '.')                       // 1,5 · 12500,50 · 12,500 (= 12,5 românește)
  else if (/^\d{1,3}(?:\.\d{3})+,\d+$/.test(s)) zecimal = s.replace(/\./g, '').replace(',', '.') // 12.500,00
  else if (/^\d{1,3}(?:\.\d{3}){2,}$/.test(s)) zecimal = s.replace(/\./g, '')       // 1.250.000 (două grupuri = sigur mii)
  else if (/^\d{1,3}\.\d{3}$/.test(s)) {
    const mii = Number(s.replace('.', ''))
    const zec = Number(s)
    return {
      valoare: null, ambiguu: [mii, zec],
      eroare: `„${brut}” poate însemna ${mii} sau ${String(zec).replace('.', ',')}. Scrie fără echivoc: ${mii} sau ${String(zec).replace('.', ',')}.`,
    }
  }
  else if (/^\d+\.\d+$/.test(s)) zecimal = s                                          // 12500.50 · 12.5 · 1.2345 (punct zecimal)
  else return invalid(brut)
  const valoare = normalizeazaNumar(zecimal)
  return Number.isFinite(valoare) ? { valoare, eroare: '', ambiguu: null } : invalid(brut)
}

/** Pentru afișări de previzualizare: valoarea sau null (ambiguu / invalid / gol nu produc o cifră inventată). */
export const sumaSauNull = text => citesteSumaRo(text).valoare
