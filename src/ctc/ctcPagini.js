// TKT-2026-0399: „✂ Din cartea scanată” — logica pură (intervale de pagini, nume de fișier, scara de randare).
// Partea de browser (pdf.js, canvas, jsPDF) stă în CtcPaginiCarte.jsx.

/**
 * „3-5, 8, 10–12” → { pagini: [3,4,5,8,10,11,12], eroare: null }. Paginile sunt 1..max, sortate, fără dubluri.
 * Text gol → listă goală. Orice bucată nevalidă sau în afara cărții → eroare (nu se atașează pe ghicite).
 */
export function parseIntervale(text, max) {
  const s = String(text ?? '').trim()
  if (!s) return { pagini: [], eroare: null }
  const set = new Set()
  for (const bucata of s.split(/[,;\s]+/).filter(Boolean)) {
    const m = bucata.match(/^(\d+)(?:\s*[-–—]\s*(\d+))?$/)
    if (!m) return { pagini: [], eroare: `„${bucata}” nu e o pagină sau un interval (ex. 3-5)` }
    let a = Number(m[1]), b = m[2] != null ? Number(m[2]) : a
    if (a > b) [a, b] = [b, a]
    if (a < 1 || (max && b > max)) return { pagini: [], eroare: `„${bucata}” e în afara cărții (1–${max})` }
    if (b - a > 5000) return { pagini: [], eroare: `„${bucata}” e prea lung` }
    for (let p = a; p <= b; p++) set.add(p)
  }
  return { pagini: [...set].sort((x, y) => x - y), eroare: null }
}

/** [3,4,5,8,10,11] → „3-5, 8, 10-11” */
export function formatIntervale(pagini) {
  const l = [...new Set((pagini || []).filter(p => Number.isInteger(p) && p > 0))].sort((a, b) => a - b)
  const out = []
  for (let i = 0; i < l.length; i++) {
    let j = i
    while (j + 1 < l.length && l[j + 1] === l[j] + 1) j++
    out.push(j > i ? `${l[i]}-${l[j]}` : String(l[i]))
    i = j
  }
  return out.join(', ')
}

/** Selecție cu Shift: intervalul dintre ultima pagină apăsată și cea curentă se pune pe aceeași stare. */
export function comutaPagina(selectate, pagina, { ultima = null, shift = false } = {}) {
  const n = new Set(selectate)
  const pune = !n.has(pagina)
  if (shift && ultima != null && ultima !== pagina) {
    const [a, b] = ultima < pagina ? [ultima, pagina] : [pagina, ultima]
    for (let p = a; p <= b; p++) { if (pune) n.add(p); else n.delete(p) }
  } else if (pune) n.add(pagina)
  else n.delete(pagina)
  return n
}

/** Numele fișierului urcat pe poziție: „<denumire>_p3-5,8.pdf” (fără caractere problematice, max ~120). */
export function numeFisierPagini(denumire, pagini) {
  const baza = String(denumire || 'document').normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/[^A-Za-z0-9 ._-]+/g, ' ').replace(/\s+/g, '_').replace(/^_+|_+$/g, '').slice(0, 90) || 'document'
  const p = formatIntervale(pagini).replace(/\s+/g, '')
  return `${baza}_p${p.length > 25 ? p.slice(0, 25) + '_etc' : p}.pdf`
}

/**
 * Scara de randare pentru o pagină de lățime × înălțime (puncte PDF, 72/inch): ținta ~160 dpi, dar latura cea mare
 * a imaginii nu trece de maxPx (planșele mari ar umple memoria browserului).
 */
export function scaraRandare(latime, inaltime, { dpi = 160, maxPx = 3500 } = {}) {
  const lat = Math.max(1, Number(latime) || 1), ina = Math.max(1, Number(inaltime) || 1)
  return Math.min(dpi / 72, maxPx / Math.max(lat, ina))
}

/**
 * „Atașează” e permis doar cu o carte deschisă, pagini bifate, fără eroare în câmpul de pagini, fără o construire în
 * curs și NU cât se deschide altă carte (paginile bifate ar fi ale cărții vechi, distrusă la înlocuire — Jak #1301 r2).
 */
export function poateAtasa({ pagini, lucrez, deschid, eroareText, areCarte }) {
  return !!areCarte && Array.isArray(pagini) && pagini.length > 0 && !lucrez && !deschid && !eroareText
}
