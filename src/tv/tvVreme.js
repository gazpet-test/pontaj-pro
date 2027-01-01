// Dashboard pe lucrare (fila din Execuție + televizorul) — AVERTIZAREA DE PLOAIE pe următoarele 3 zile, funcție pură (fără React / Supabase).
// Sursa: rândul din meteo_cache al șantierului (prognoza zilnică: data, precip_mm, prob, rafale_kph, vreme, icon, min, max; actualizat_la).
// Regula (L18): avertizarea spune „plouă” doar din cifre; prognoza LIPSĂ / VECHE / INCOMPLETĂ se spune clar și NICIODATĂ nu devine „fără ploaie”.
// „Fără ploaie” apare DOAR când toate cele 3 zile sunt în prognoză, cu ambele cifre, iar prognoza e valabilă (luată azi; vezi ORA_TOLERANTA_IERI).
// Totul se judecă pe ceasul CURENT primit în `acum` (ecranele îl reîmprospătează la 1 minut), nu pe momentul ultimei citiri.
// Zilele se aleg după DATĂ (mâine, poimâine, răspoimâine, pe ziua României), nu după poziția în listă (L17).
import { ziBucuresti } from '../adminAlerte.js'

// Pragurile (propunerea din cerere): plouă dacă probabilitatea e cel puțin 60% ȘI cantitatea cel puțin 1 mm, sau cantitatea e cel puțin 5 mm
export const PRAG_PROB_PLOAIE = 60          // %
export const PRAG_MM_CU_PROB = 1            // mm pe zi, împreună cu probabilitatea de mai sus
export const PRAG_MM_SIGUR = 5              // mm pe zi, oricare ar fi probabilitatea
export const ZILE_AVERTIZARE = 3            // mâine + încă 2 zile
// VREMEA CURENTĂ (meteo_cache.actualizat_la, rescris la fiecare 2 ore): peste 6 ore fără actualizare = veche.
// actualizat_la NU dovedește prognoza: rândul se rescrie cu vremea curentă și când prognoza nu s-a mai luat (ea vine doar la 04/10/16/22 UTC).
export const VECHIME_MAX_VREME_ORE = 6
// PROGNOZA nu are oră proprie; singura dovadă e prognoza[0].data = ziua în care a fost luată (meteo-sync cere 4 zile de la azi).
// E valabilă dacă prognoza[0].data = azi (ziua României); între 00:00 și ORA_TOLERANTA_IERI (exclusiv) se acceptă și ieri
// (prognoza nouă se ia la 22 UTC = 00:00 / 01:00 ora României). Altfel: „nu se poate spune dacă plouă”.
export const ORA_TOLERANTA_IERI = 2
export const MESAJ_PREGATIRE = 'pregătiți lucrări în atelier / interior'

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

// ora (0–23) pe ceasul României
export function oraBucuresti(acum) {
  const h = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Bucharest', hour: '2-digit', hourCycle: 'h23' }).formatToParts(acum).find(p => p.type === 'hour')
  return h ? Number(h.value) : null
}
// „31.12.2026” din 'YYYY-MM-DD'
export const fmtZiRo = zi => (ZI_RE.test(String(zi || '')) ? `${zi.slice(8, 10)}.${zi.slice(5, 7)}.${zi.slice(0, 4)}` : '—')

/**
 * Ziua în care a fost luată prognoza = prognoza[0].data (prima zi din listă, exact cum o scrie meteo-sync).
 * Fără dată validă sau cu o zi din listă ÎNAINTEA ei (ordine neașteptată: dovada nu mai e sigură) = null.
 */
export function dataPrognozei(meteo) {
  const p = Array.isArray(meteo?.prognoza) ? meteo.prognoza : []
  const d = String(p[0]?.data || '')
  if (!ZI_RE.test(d)) return null
  return p.some(z => z && ZI_RE.test(String(z.data || '')) && z.data < d) ? null : d
}

/** Prognoza e valabilă acum? azi = prognoza[0].data; între 00:00 și ORA_TOLERANTA_IERI se acceptă și ieri. Fără dată = nu. */
export function prognozaValabila(dataP, acum) {
  if (!dataP) return false
  const azi = ziBucuresti(acum)
  if (dataP === azi) return true
  const ora = oraBucuresti(acum)
  return dataP === adunaZile(azi, -1) && ora != null && ora < ORA_TOLERANTA_IERI
}

/**
 * @param {object|null} meteo rândul din meteo_cache (sau null = vremea nu e urmărită pe șantier)
 * @param {Date} acum ceasul CURENT (ziua României + valabilitatea prognozei), nu momentul citirii
 * @returns {{ stare: 'neurmarit'|'ploaie'|'fara'|'necunoscut', zile: Array, zilePloaie: string[], mesaj: string|null, nota: string|null, proaspata: boolean, dataPrognoza: string|null }}
 *   stare 'ploaie' = cel puțin o zi cu ploaie (chiar dacă alte zile sunt necunoscute sau prognoza e veche — se spune în `nota`, cu data ei);
 *   'fara' = DOAR când toate zilele sunt complete și prognoza e valabilă; 'necunoscut' = lipsă / veche / incompletă.
 *   dataPrognoza = ziua în care a fost luată prognoza (fără oră: prognoza nu are oră proprie).
 */
export function avertizarePloaie(meteo, acum = new Date()) {
  const azi = ziBucuresti(acum)
  if (!meteo) return { stare: 'neurmarit', zile: [], zilePloaie: [], mesaj: null, nota: null, proaspata: false, dataPrognoza: null }
  const prognoza = Array.isArray(meteo.prognoza) ? meteo.prognoza.filter(z => z && ZI_RE.test(String(z.data || ''))) : []
  const dataPrognoza = dataPrognozei(meteo)
  const proaspata = prognozaValabila(dataPrognoza, acum)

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
    ? (dataPrognoza ? `prognoza e veche (din ${fmtZiRo(dataPrognoza)})` : 'prognoza nu are data zilei în care a fost luată')
    : null

  if (!prognoza.length) {
    return { stare: 'necunoscut', zile, zilePloaie: [], mesaj: 'Prognoza pe următoarele zile lipsește: nu se poate spune dacă plouă.', nota: null, proaspata, dataPrognoza }
  }
  if (zilePloaie.length) {
    const note = [
      necunoscute.length ? `pentru ${listaZile(necunoscute)} prognoza e incompletă` : null,
      motivVechi,
    ].filter(Boolean)
    return {
      stare: 'ploaie', zile, zilePloaie, proaspata, dataPrognoza,
      mesaj: `Ploaie ${listaZile(zilePloaie)}: ${MESAJ_PREGATIRE}.`,
      nota: note.length ? `Atenție: ${note.join('; ')}.` : null,
    }
  }
  if (!proaspata) {
    return { stare: 'necunoscut', zile, zilePloaie: [], proaspata, dataPrognoza, mesaj: `${motivVechi[0].toUpperCase()}${motivVechi.slice(1)}: nu se poate spune dacă plouă.`, nota: null }
  }
  if (necunoscute.length) {
    return { stare: 'necunoscut', zile, zilePloaie: [], proaspata, dataPrognoza, mesaj: `Prognoza e incompletă pentru ${listaZile(necunoscute)}: nu se poate spune dacă plouă.`, nota: null }
  }
  return { stare: 'fara', zile, zilePloaie: [], proaspata, dataPrognoza, mesaj: `Fără ploaie semnificativă în următoarele ${ZILE_AVERTIZARE} zile.`, nota: null }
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
