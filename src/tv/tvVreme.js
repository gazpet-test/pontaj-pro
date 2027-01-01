// Dashboard pe lucrare (fila din Execuție + televizorul) — AVERTIZAREA DE PLOAIE pe următoarele 3 zile, funcție pură (fără React / Supabase).
// Sursa: rândul din meteo_cache al șantierului (prognoza zilnică: data, precip_mm, prob, rafale_kph, vreme, icon, min, max; actualizat_la).
// Regula (L18): avertizarea spune „plouă” doar din cifre; prognoza LIPSĂ / VECHE / INCOMPLETĂ se spune clar și NICIODATĂ nu devine „fără ploaie”.
// „Fără ploaie” apare DOAR când toate cele 3 zile sunt în prognoză, cu ambele cifre, iar prognoza e proaspătă.
// Zilele se aleg după DATĂ (mâine, poimâine, răspoimâine, pe ziua României), nu după poziția în listă (L17).
import { ziBucuresti } from '../adminAlerte.js'

// Pragurile (propunerea din cerere): plouă dacă probabilitatea e cel puțin 60% ȘI cantitatea cel puțin 1 mm, sau cantitatea e cel puțin 5 mm
export const PRAG_PROB_PLOAIE = 60          // %
export const PRAG_MM_CU_PROB = 1            // mm pe zi, împreună cu probabilitatea de mai sus
export const PRAG_MM_SIGUR = 5              // mm pe zi, oricare ar fi probabilitatea
export const ZILE_AVERTIZARE = 3            // mâine + încă 2 zile
// vremea se actualizează la 2 ore, prognoza de 4 ori pe zi: peste 6 ore fără actualizare = veche
export const VECHIME_MAX_VREME_ORE = 6
export const MESAJ_PREGATIRE = 'pregătiți lucrări în atelier / interior'

const ORA_MS = 3600000
const ZI_RE = /^\d{4}-\d{2}-\d{2}$/
// 'YYYY-MM-DD' ± zile pe zi calendaristică (fără new Date('YYYY-MM-DD') local, L17)
const adunaZile = (zi, n) => { const t = Date.parse(`${zi}T00:00:00Z`); return Number.isFinite(t) ? new Date(t + n * 86400000).toISOString().slice(0, 10) : null }
// număr doar dacă valoarea există și e număr finit; null / '' / text = necunoscut (niciodată 0)
const numar = v => (typeof v === 'number' ? (Number.isFinite(v) ? v : null)
  : typeof v === 'string' && /^\s*-?\d+(\.\d+)?\s*$/.test(v) ? Number(v) : null)

// numele zilei în română („joi”), pe ziua României
export function numeZi(zi) {
  if (!ZI_RE.test(String(zi || ''))) return String(zi || '')
  return new Date(`${zi}T12:00:00Z`).toLocaleDateString('ro-RO', { timeZone: 'Europe/Bucharest', weekday: 'long' }).toLowerCase()
}
// „joi”, „joi și vineri”, „joi, vineri și sâmbătă”
export function listaZile(zile) {
  const n = zile.map(numeZi)
  return n.length <= 1 ? (n[0] || '') : `${n.slice(0, -1).join(', ')} și ${n[n.length - 1]}`
}

// o zi din prognoză: true = plouă, false = nu plouă (ambele cifre cunoscute), null = nu se poate spune
export function plouaInZi(z) {
  const prob = numar(z?.prob), mm = numar(z?.precip_mm)
  if (mm != null && mm >= PRAG_MM_SIGUR) return true
  if (prob != null && mm != null) return prob >= PRAG_PROB_PLOAIE && mm >= PRAG_MM_CU_PROB
  return null
}

/**
 * @param {object|null} meteo rândul din meteo_cache (sau null = vremea nu e urmărită pe șantier)
 * @param {Date} acum momentul citirii (ziua României + vechimea)
 * @returns {{ stare: 'neurmarit'|'ploaie'|'fara'|'necunoscut', zile: Array, zilePloaie: string[], mesaj: string|null, nota: string|null, proaspata: boolean, actualizat: string|null }}
 *   stare 'ploaie' = cel puțin o zi cu ploaie (chiar dacă alte zile sunt necunoscute sau prognoza e veche — se spune în `nota`);
 *   'fara' = DOAR când toate zilele sunt complete și prognoza e proaspătă; 'necunoscut' = lipsă / veche / incompletă.
 */
export function avertizarePloaie(meteo, acum = new Date()) {
  const azi = ziBucuresti(acum)
  if (!meteo) return { stare: 'neurmarit', zile: [], zilePloaie: [], mesaj: null, nota: null, proaspata: false, actualizat: null }
  const actualizatMs = Date.parse(meteo.actualizat_la || '')
  const actualizat = Number.isFinite(actualizatMs) ? new Date(actualizatMs).toISOString() : null
  const prognoza = Array.isArray(meteo.prognoza) ? meteo.prognoza.filter(z => z && ZI_RE.test(String(z.data || ''))) : []
  // prognoza e veche dacă rândul nu s-a actualizat de VECHIME_MAX_VREME_ORE, sau dacă prima ei zi e mai veche de ieri
  // (vremea curentă se scrie și când prognoza nu se mai reîmprospătează: data primei zile prinde și cazul acesta)
  const primaZi = prognoza.map(z => z.data).sort()[0] || null
  const rowVechi = !Number.isFinite(actualizatMs) || acum.getTime() - actualizatMs > VECHIME_MAX_VREME_ORE * ORA_MS
  const prognozaVeche = primaZi != null && primaZi < adunaZile(azi, -1)
  const proaspata = !rowVechi && !prognozaVeche

  const tinte = Array.from({ length: ZILE_AVERTIZARE }, (_, i) => adunaZile(azi, i + 1))
  const zile = tinte.map(data => {
    const gasite = prognoza.filter(z => z.data === data)
    const z = gasite.length === 1 ? gasite[0] : null              // zi lipsă sau de două ori = necunoscută
    return {
      data, numeZi: numeZi(data), lipsa: !z, ploua: z ? plouaInZi(z) : null,
      prob: numar(z?.prob), precip_mm: numar(z?.precip_mm), rafale_kph: numar(z?.rafale_kph),
      vreme: z?.vreme ?? null, icon: z?.icon ?? null, min: numar(z?.min), max: numar(z?.max),
    }
  })
  const zilePloaie = zile.filter(z => z.ploua === true).map(z => z.data)
  const necunoscute = zile.filter(z => z.ploua == null).map(z => z.data)
  const motivVechi = !proaspata
    ? (actualizat ? `prognoza e veche (ultima actualizare ${fmtMoment(actualizat)})` : 'prognoza nu are data actualizării')
    : null

  if (!prognoza.length) {
    return { stare: 'necunoscut', zile, zilePloaie: [], mesaj: 'Prognoza pe următoarele zile lipsește: nu se poate spune dacă plouă.', nota: null, proaspata, actualizat }
  }
  if (zilePloaie.length) {
    const note = [
      necunoscute.length ? `pentru ${listaZile(necunoscute)} prognoza e incompletă` : null,
      motivVechi,
    ].filter(Boolean)
    return {
      stare: 'ploaie', zile, zilePloaie, proaspata, actualizat,
      mesaj: `Ploaie ${listaZile(zilePloaie)}: ${MESAJ_PREGATIRE}.`,
      nota: note.length ? `Atenție: ${note.join('; ')}.` : null,
    }
  }
  if (!proaspata) {
    return { stare: 'necunoscut', zile, zilePloaie: [], proaspata, actualizat, mesaj: `${motivVechi[0].toUpperCase()}${motivVechi.slice(1)}: nu se poate spune dacă plouă.`, nota: null }
  }
  if (necunoscute.length) {
    return { stare: 'necunoscut', zile, zilePloaie: [], proaspata, actualizat, mesaj: `Prognoza e incompletă pentru ${listaZile(necunoscute)}: nu se poate spune dacă plouă.`, nota: null }
  }
  return { stare: 'fara', zile, zilePloaie: [], proaspata, actualizat, mesaj: `Fără ploaie semnificativă în următoarele ${ZILE_AVERTIZARE} zile.`, nota: null }
}

// „31.12.2026 08:05”, ora României
export function fmtMoment(iso) {
  const t = Date.parse(iso || '')
  if (!Number.isFinite(t)) return '—'
  const d = new Date(t)
  const zi = ziBucuresti(d)
  const ora = d.toLocaleTimeString('ro-RO', { timeZone: 'Europe/Bucharest', hour: '2-digit', minute: '2-digit' })
  return `${zi.slice(8, 10)}.${zi.slice(5, 7)}.${zi.slice(0, 4)} ${ora}`
}
