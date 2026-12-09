import type { CitireLipita } from './felii.ts'

// Rapoartele fără tabel pe suduri (VT / PM, „45 Suduri 8.8: T4S2A, T4S4-T4S14, …”): modelul transcrie lista așa cum e tipărită
// (un interval = un element) și semnalează EXPLICIT formatul cu cheia de sus „lista_suduri”: true. Cheia nu intră în citirea salvată
// (forma din fn_sud_citire_valida rămâne aceeași): se scoate înainte de validare. Fără semnal = nicio desfacere (tabelele PA-UT
// rămân neatinse, chiar dacă un cod arată ca un interval) — Jak #1352 r1 P1.
export function scoateListaSuduri(p: unknown): { lista: boolean; rest: unknown } {
  if (!p || typeof p !== 'object' || Array.isArray(p) || !('lista_suduri' in (p as Record<string, unknown>))) return { lista: false, rest: p }
  const { lista_suduri, ...rest } = p as Record<string, unknown>
  return { lista: lista_suduri === true, rest }
}

// Desfacerea deterministă a intervalelor cu același prefix: T4S4-T4S14 / T4S4-14 → T4S4 … T4S14. Zerourile din față se păstrează
// (T4S004-T4S006 → T4S004, T4S005, T4S006); lățimi diferite cu zerouri = ambiguu, nu se rescrie (r1 P2). Un interval care nu se
// poate desface (prefix diferit, invers, ≥ 500, ambiguu) rămâne rândul tipărit, cu mențiune în „incerte” și citirea PARȚIALĂ —
// numărul de elemente nu dovedește completitudinea unui interval nerezolvat (r1 P2). Nu modifică intrarea; refuză peste limite.
export function desfaceIntervale(c: CitireLipita, maxRanduri: number):
  { ok: true; citire: CitireLipita } | { ok: false; detaliu: string } {
  const randuri: Record<string, unknown>[] = [], incerte = [...c.incerte]
  let nerezolvat = false
  for (const [i, rand] of c.randuri.entries()) {
    const cod = rand.cod_raw as string
    const m = /^(.+?\D)(\d+)-(.*?)(\d+)$/.exec(cod)
    if (!m) {
      randuri.push(rand)
    } else {
      const [sa, sb] = [m[2], m[4]]
      const a = Number(sa), b = Number(sb)
      const zerouri = (s: string) => s.length > 1 && s[0] === '0'
      const latime = zerouri(sa) || zerouri(sb) ? (sa.length === sb.length ? sa.length : -1) : 0
      if ((m[3] && m[3] !== m[1]) || latime < 0 || !Number.isSafeInteger(a) || !Number.isSafeInteger(b) || a >= b || b - a >= 500) {
        randuri.push(rand)
        nerezolvat = true
        incerte.push(`Rând ${i + 1}: intervalul ${cod} nu a putut fi desfăcut; verifică sudurile pe PDF`)
      } else {
        if (randuri.length + b - a + 1 > maxRanduri) return { ok: false, detaliu: `randuri: peste ${maxRanduri} după desfacerea intervalelor` }
        for (let n = a; n <= b; n++) randuri.push({ ...rand, cod_raw: `${m[1]}${latime ? String(n).padStart(latime, '0') : n}` })
        incerte.push(`Rând ${i + 1}: intervalul ${cod} desfăcut în ${b - a + 1} suduri`)
      }
    }
    if (randuri.length > maxRanduri) return { ok: false, detaliu: `randuri: peste ${maxRanduri} după desfacerea intervalelor` }
    if (incerte.length > 2000) return { ok: false, detaliu: 'incerte: peste 2000 după desfacerea intervalelor' }
  }
  const partial = c.partial || nerezolvat
  return { ok: true, citire: { ...c, randuri, incerte, partial, antet: { ...c.antet, partial: c.antet.partial || nerezolvat } } }
}
