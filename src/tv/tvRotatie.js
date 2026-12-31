// Dashboard TV de șantier (MVP, doar citire) — logica pură: rotația slide-urilor,
// alertele care întrerup rotația, culoarea termenului, starea datelor (proaspete / vechi).
// Fără React și fără Supabase, ca să se poată testa separat (tvRotatie.test.js).
// Specificația: docs/proiectare/DASHBOARD_TV_SANTIER.md

export const INTERVAL_IMPLICIT = 25        // secunde pe slide (spec: 20–30 s)
export const INTERVAL_MIN = 10
export const INTERVAL_MAX = 120
export const REIMPROSPATARE_MS = 2 * 60 * 1000   // spec: actualizare la 1–5 minute
export const DATE_VECHI_MS = 10 * 60 * 1000      // fără citire reușită de 10 min = date vechi, marcate pe ecran

// ?interval=30 din adresă → secunde; ce nu e număr întreg valid = implicit; în afara plajei = tăiat la plajă.
export function intervalDinParam(v) {
  const s = v == null ? '' : String(v).trim()
  if (!/^\d{1,4}$/.test(s)) return INTERVAL_IMPLICIT
  const n = Number(s)
  return Math.min(INTERVAL_MAX, Math.max(INTERVAL_MIN, n))
}

// Alerta stă mai puțin decât un slide normal, dar destul cât să fie citită de la câțiva metri.
export function durataAlerta(intervalSec) {
  return Math.max(INTERVAL_MIN, Math.round(intervalSec * 0.6))
}

// Spec: verde > 30 zile, galben 10–30, roșu < 10 (inclusiv depășit). Fără termen = necunoscut (nu verde).
export function culoareTermen(zile) {
  if (!Number.isFinite(zile)) return 'necunoscut'
  if (zile < 10) return 'rosu'
  if (zile <= 30) return 'galben'
  return 'verde'
}

// Doar alertele roșii (critical) întrerup rotația; celelalte rămân pe slide-ul de alerte.
export function alerteCareIntrerup(alerte) {
  return (Array.isArray(alerte) ? alerte : []).filter(a => a && a.prioritate === 'critical')
}

// Slide-urile fără sursă în ERP (sau cu sursă indisponibilă) se strâng într-un singur slide „În curând”,
// ca să nu ocupe câte un loc în rotație.
export function slideuriInRotatie(slideuri) {
  const lista = Array.isArray(slideuri) ? slideuri : []
  const cuDate = lista.filter(s => s && !s.inCurand)
  const curand = lista.filter(s => s && s.inCurand)
  return curand.length
    ? [...cuDate, { id: 'in_curand', titlu: 'În curând', inCurand: true, elemente: curand.map(s => s.titlu) }]
    : cuDate
}

// Starea rotației: { tip: 'slide' | 'alerta', slide: index, alerta: index, dupaSlide: bool }
export const STARE_INITIALA = { tip: 'slide', slide: 0, alerta: 0 }

// Pasul următor (regula din 31.12.2026): ecranele urgente (grupate, cel mult 3) vin DUPĂ UN CICLU COMPLET de slide-uri, fiecare
// o singură dată, apoi rotația o ia de la primul slide: S0 S1 … S(n-1) A0 A1 A2 S0 … (înainte: o alertă după FIECARE slide —
// 31 de alerte roșii pe o lucrare = nu se mai uita nimeni). O alertă rezolvată între timp dispare la următoarea reîmprospătare.
export function pasUrmator(stare, nrSlideuri, nrAlerte) {
  const n = Math.max(0, nrSlideuri | 0), a = Math.max(0, nrAlerte | 0)
  const s = stare || STARE_INITIALA
  if (n === 0) return a > 0 ? { tip: 'alerta', slide: 0, alerta: ((s.tip === 'alerta' ? s.alerta + 1 : s.alerta) % a + a) % a } : STARE_INITIALA
  const slideCurent = ((s.slide | 0) % n + n) % n
  if (s.tip === 'slide') {
    if (slideCurent === n - 1 && a > 0) return { tip: 'alerta', slide: slideCurent, alerta: 0 }   // capătul ciclului → urgentele
    return { tip: 'slide', slide: (slideCurent + 1) % n, alerta: 0 }
  }
  const urm = (s.alerta | 0) + 1
  if (urm < a) return { tip: 'alerta', slide: slideCurent, alerta: urm }
  return { tip: 'slide', slide: 0, alerta: 0 }   // toate urgentele arătate o dată → ciclul nou
}

// Normalizează starea când listele s-au schimbat (reîmprospătare): o alertă dispărută nu rămâne pe ecran și nu se repetă.
export function normalizeazaStare(stare, nrSlideuri, nrAlerte) {
  const s = stare || STARE_INITIALA
  const n = Math.max(0, nrSlideuri | 0), a = Math.max(0, nrAlerte | 0)
  if (s.tip === 'alerta' && (a === 0 || (n > 0 && (s.alerta | 0) >= a))) return { tip: 'slide', slide: 0, alerta: 0 }
  return {
    tip: s.tip === 'alerta' ? 'alerta' : 'slide',
    slide: n ? ((s.slide | 0) % n + n) % n : 0,
    alerta: a ? ((s.alerta | 0) % a + a) % a : 0,
  }
}

export function durataPas(stare, intervalSec) {
  return (stare?.tip === 'alerta' ? durataAlerta(intervalSec) : intervalSec) * 1000
}

// Datele afișate: proaspete, vechi (ultima citire reușită e mai veche de prag sau ultima a eșuat) sau lipsă.
// L18: eroarea nu se transformă în „0” sau „gol” — ecranul păstrează ultimele date și le marchează vechi.
export function stareDate(ultimaReusitaMs, ultimaEroare, acumMs = Date.now()) {
  if (!Number.isFinite(ultimaReusitaMs)) return ultimaEroare ? 'eroare' : 'incarcare'
  if (ultimaEroare || acumMs - ultimaReusitaMs > DATE_VECHI_MS) return 'vechi'
  return 'ok'
}
