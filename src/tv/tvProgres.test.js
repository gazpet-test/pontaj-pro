// Progresul din sudurile reale (31.12.2026): fără „0%” fals, fără „neînceput” cu suduri, zero ≠ „nu s-a sudat nimic”. Date sintetice.
import { describe, it, expect } from 'vitest'
import { progresLucrare, textSuduri, textLungime, cuConcurenta } from './tvProgres.js'

const T = (id, x = {}) => ({ id, cod: `T${id}`, status: 'neinceput', lungime_planificata_km: 1, nr_suduri_plan: 0, nr_suduri_exec: 0, ...x })
const peT = o => new Map(Object.entries(o))

describe('sursa sudurilor', () => {
  it('izo_suduri are rânduri → numărul real (nu fișa), pe tronsoane, plus cele fără tronson', () => {
    const r = progresLucrare([T(1, { nr_suduri_exec: 5 }), T(2)], { total: 130, peTronson: peT({ 1: 100, 2: 20 }) })
    expect(r.suduri).toMatchObject({ sursa: 'izo', inregistrate: 130, pct: null, faraTronson: 10 })
    expect(r.tronsoane.map(t => t.suduri)).toEqual([100, 20])
  })
  it('izo_suduri gol → valoarea din fișă, spusă ca atare', () => {
    const r = progresLucrare([T(1, { nr_suduri_exec: 40, nr_suduri_plan: 80 })], { total: 0, peTronson: new Map() })
    expect(r.suduri).toMatchObject({ sursa: 'fisa', inregistrate: 40, pct: 50 })
    expect(textSuduri(r.suduri).detaliu).toContain('din fișa tronsoanelor')
  })
  it('nimic nicăieri → „suduri neînregistrate”, NU „0” / „0%” / „nu s-a sudat” (zero poate veni din drepturi)', () => {
    const r = progresLucrare([T(1, { nr_suduri_plan: 200 })], { total: 0, peTronson: new Map() })
    expect(r.suduri).toMatchObject({ sursa: 'nimic', inregistrate: null, pct: null })
    const tx = textSuduri(r.suduri)
    expect(tx).toEqual({ valoare: '—', detaliu: 'Suduri neînregistrate în ERP', pct: null })
    expect(JSON.stringify(tx)).not.toMatch(/0%|nu s-a sudat|nicio sudur/)
  })
})

describe('procentul doar cu plan', () => {
  it('fără plan: numărul de suduri, fără procent (niciodată „0%”)', () => {
    const r = progresLucrare([T(1, { status: 'in_lucru' })], { total: 1200, peTronson: peT({ 1: 1200 }) })
    expect(r.suduri.pct).toBe(null)
    const tx = textSuduri(r.suduri)
    expect(tx.valoare).toBe('1.200'); expect(tx.detaliu).toContain('planul de suduri nu e completat'); expect(tx.pct).toBe(null)
  })
  it('cu plan: procent calculat din sudurile reale', () => {
    const r = progresLucrare([T(1, { nr_suduri_plan: 3000 }), T(2, { nr_suduri_plan: 1500 })], { total: 4500, peTronson: peT({ 1: 3000, 2: 1500 }) })
    expect(r.suduri.pct).toBe(100)
    expect(r.tronsoane.map(t => t.pct)).toEqual([100, 100])
    expect(textSuduri(r.suduri).detaliu).toBe('4.500 din 4.500 suduri')
  })
})

describe('tronsonul cu suduri nu apare „neînceput”', () => {
  it('neînceput în fișă + 37 de suduri → „37 suduri înregistrate”, fără „neînceput”', () => {
    const r = progresLucrare([T(1), T(2)], { total: 37, peTronson: peT({ 1: 37, 2: 0 }) })
    expect(r.tronsoane[0].text).toBe('37 suduri înregistrate')
    expect(r.tronsoane[0].text).not.toMatch(/neînceput/)
    expect(r.tronsoane[1].text).toBe('neînceput')                    // fără suduri: ce spune fișa
  })
  it('în lucru + suduri: ambele', () => {
    expect(progresLucrare([T(1, { status: 'in_lucru' })], { total: 1, peTronson: peT({ 1: 1 }) }).tronsoane[0].text).toBe('în lucru · 1 sudură înregistrată')
  })
})

describe('lungimea finalizată din statusul fișei', () => {
  it('niciun tronson finalizat dar există suduri → lungimea totală + nota, NU 0%', () => {
    const r = progresLucrare([T(1, { lungime_planificata_km: 2.5 }), T(2, { lungime_planificata_km: 1.25 })], { total: 10, peTronson: peT({ 1: 10 }) })
    expect(r.km).toMatchObject({ total: 3.75, finalizat: 0, pct: null, finalizareNecompletata: true })
    expect(textLungime(r.km)).toEqual({ valoare: '3,75 km', detaliu: 'lungime totală; finalizarea tronsoanelor nu e completată în fișă', pct: null })
  })
  it('cu tronsoane finalizate: procentul din fișă', () => {
    const r = progresLucrare([T(1, { status: 'finalizat', lungime_planificata_km: 2 }), T(2, { lungime_planificata_km: 3 })], { total: 10, peTronson: peT({ 1: 10 }) })
    expect(r.km).toMatchObject({ pct: 40, finalizareNecompletata: false })
    expect(textLungime(r.km).detaliu).toBe('2 din 5 km finalizați')
  })
  it('fără lungimi în fișă: „—”, nu 0%', () => {
    expect(textLungime(progresLucrare([T(1, { lungime_planificata_km: null })], { total: 0 }).km).valoare).toBe('—')
  })
  it('niciun tronson finalizat și nicio sudură: lungimea totală + „niciun tronson trecut finalizat”, nu 0%', () => {
    const r = progresLucrare([T(1, { status: 'in_lucru', lungime_planificata_km: 2 })], { total: 0 })
    expect(r.km.pct).toBe(null)
    expect(textLungime(r.km)).toEqual({ valoare: '2 km', detaliu: 'lungime totală; niciun tronson trecut „finalizat” în fișă', pct: null })
  })
})

describe('numărări cu concurență limitată', () => {
  it('nu depășește limita, păstrează ordinea', async () => {
    let inZbor = 0, max = 0
    const r = await cuConcurenta(Array.from({ length: 23 }, (_, i) => i), 4, async x => { inZbor++; max = Math.max(max, inZbor); await new Promise(res => setTimeout(res, 2)); inZbor--; return x * 2 })
    expect(max).toBeLessThanOrEqual(4); expect(r).toEqual(Array.from({ length: 23 }, (_, i) => i * 2))
  })
  it('o eroare oprește tot (nu un subset prezentat ca total) și nu mai pornește cereri noi', async () => {
    let pornite = 0
    await expect(cuConcurenta(Array.from({ length: 50 }, (_, i) => i), 4, async x => { pornite++; if (x === 2) throw new Error('500'); await new Promise(res => setTimeout(res, 2)); return x })).rejects.toThrow('500')
    expect(pornite).toBeLessThan(10)
  })
})

describe('review r1 #1565: plan parțial și lungimi lipsă', () => {
  const pl = (x = {}) => T(1, { nr_suduri_plan: 100, ...x })
  it('un tronson fără plan → fără procent pe lucrare (era 200%); procentul tronsonului cu plan rămâne', () => {
    const r = progresLucrare([pl(), T(2)], { total: 200, peTronson: peT({ 1: 50, 2: 150 }) })
    expect(r.suduri).toMatchObject({ pct: null, planPartial: true })
    expect(r.tronsoane.map(t => t.pct)).toEqual([50, null])
    expect(textSuduri(r.suduri).detaliu).toContain('nu e completat pentru toate sudurile')
  })
  it('suduri fără tronson → fără procent; plan complet → procent', () => {
    expect(progresLucrare([pl()], { total: 60, peTronson: peT({ 1: 50 }) }).suduri.pct).toBe(null)
    expect(progresLucrare([pl()], { total: 50, peTronson: peT({ 1: 50 }) }).suduri.pct).toBe(50)
  })
  it('toate lungimile lipsă → „necompletată”, nu „0 km”, și cu suduri, și cu tronson finalizat', () => {
    for (const status of ['neinceput', 'finalizat']) {
      const r = progresLucrare([T(1, { lungime_planificata_km: null, status })], { total: 9, peTronson: peT({ 1: 9 }) })
      expect(textLungime(r.km)).toEqual({ valoare: '—', detaliu: 'lungimea tronsoanelor nu e completată în fișă', pct: null })
    }
  })
  it('tronson finalizat fără lungime → nu se spune că finalizarea lipsește; o lungime lipsă scoate procentul', () => {
    const a = progresLucrare([T(1, { lungime_planificata_km: null, status: 'finalizat' }), T(2)], { total: 9, peTronson: peT({ 1: 9 }) })
    expect(a.km).toMatchObject({ pct: null, finalizareNecompletata: false, faraLungime: 1 })
    expect(textLungime(a.km)).toMatchObject({ valoare: '—', pct: null })
    expect(textLungime(a.km).detaliu).not.toMatch(/niciun tronson|nu e completată/)
    const c = progresLucrare([T(1, { lungime_planificata_km: null, status: 'finalizat' }), T(2, { status: 'finalizat' }), T(3)], { total: 9, peTronson: peT({ 1: 9 }) })
    expect(textLungime(c.km)).toMatchObject({ valoare: 'cel puțin 1 km', pct: null })
    const b = progresLucrare([T(1, { status: 'finalizat' }), T(2, { lungime_planificata_km: null })], { total: 9, peTronson: peT({ 1: 9 }) })
    expect(b.km.pct).toBe(null); expect(textLungime(b.km)).toMatchObject({ valoare: '1 km' }); expect(textLungime(b.km).detaliu).toContain('1 tronson fără lungime')
  })
})

it('invariantă: pe orice combinație de lungimi / statusuri nu apare niciodată „0 km” sau „0%”', () => {
  const L = [null, 0, 1.5], ST = ['neinceput', 'in_lucru', 'finalizat', null]
  const unul = L.flatMap(l => ST.map(st => [l, st]))
  for (const a of unul) for (const b of unul) for (const total of [0, 9]) {
    const r = progresLucrare([a, b].map(([l, status], i) => T(i + 1, { lungime_planificata_km: l, status })), { total, peTronson: peT({ 1: total }) })
    expect(textLungime(r.km).valoare).not.toMatch(/^(cel puțin )?0( km|%)/)
  }
})
