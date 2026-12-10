// Anunțuri din corespondență — nucleu (docs/executie/ANUNTURI_CORESPONDENTA_SPEC.md §9.5).
// Funcții pure: fără fișiere, rețea sau ceas. Tot ce vine din mail / document e DATE, niciodată instrucțiune.

// Spații orizontale de orice fel (inclusiv neîntreruptibile și de lățime zero) → un singur spațiu; rândurile se păstrează.
const SPATII = /[\t    -​  　﻿]+/g
const LINIUTE = /[‐-―−﹘﹣－]/g

/** Litere mici, fără diacritice (și formele cu sedilă), spații reduse, liniuțe de orice fel → '-'. Păstrează rândurile. */
export function normalizeaza(s) {
  return String(s ?? '')
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/\r\n?/g, '\n')
    .replace(LINIUTE, '-')
    .replace(SPATII, ' ')
    .split('\n').map(r => r.trim()).join('\n')
}

/** Numele de fișier ca text de căutat: separatorii uzuali devin spații. */
export function normalizeazaNume(nume) {
  return normalizeaza(String(nume ?? '').replace(/[_.()[\]]+/g, ' ')).replace(/ +/g, ' ').trim()
}

// ── Date calendaristice ca șiruri 'AAAA-LL-ZZ' (fără fus orar, fără ceas) ──
export function esteDataIso(s) {
  if (typeof s !== 'string') return false
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s)
  if (!m) return false
  return dataValida(+m[1], +m[2], +m[3])
}

export function dataValida(an, luna, zi) {
  if (!(an >= 1900 && an <= 2200 && luna >= 1 && luna <= 12 && zi >= 1)) return false
  const d = new Date(Date.UTC(an, luna - 1, zi))
  return d.getUTCFullYear() === an && d.getUTCMonth() === luna - 1 && d.getUTCDate() === zi
}

export function iso(an, luna, zi) {
  return `${String(an).padStart(4, '0')}-${String(luna).padStart(2, '0')}-${String(zi).padStart(2, '0')}`
}

/** Data ISO + n zile (n poate fi negativ). */
export function adunaZile(dataIso, n) {
  const [a, l, z] = dataIso.split('-').map(Number)
  const d = new Date(Date.UTC(a, l - 1, z + n))
  return iso(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate())
}

/** 'AAAA-LL-ZZ' → 'ZZ.LL.AAAA' (forma din anunț). */
export function dataRo(dataIso) {
  const [a, l, z] = dataIso.split('-')
  return `${z}.${l}.${a}`
}
