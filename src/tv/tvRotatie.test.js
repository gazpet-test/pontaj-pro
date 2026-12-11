import { describe, it, expect } from 'vitest'
import {
  intervalDinParam, durataAlerta, culoareTermen, alerteCareIntrerup, slideuriInRotatie,
  pasUrmator, normalizeazaStare, durataPas, stareDate, STARE_INITIALA, INTERVAL_IMPLICIT, DATE_VECHI_MS,
} from './tvRotatie.js'

// Parcurge k pași și întoarce secvența afișată, ca etichete „S0”, „A1”…
function secventa(k, n, a, stare = STARE_INITIALA) {
  const out = []
  let s = stare
  for (let i = 0; i < k; i++) { out.push((s.tip === 'alerta' ? 'A' : 'S') + (s.tip === 'alerta' ? s.alerta : s.slide)); s = pasUrmator(s, n, a) }
  return out
}

describe('intervalul din adresă', () => {
  it('implicit pentru lipsă / text / negativ / zecimal', () => {
    for (const v of [undefined, null, '', 'abc', '-5', '12.5', '1e3', ' ']) expect(intervalDinParam(v)).toBe(INTERVAL_IMPLICIT)
  })
  it('valorile valide trec, cele din afara plajei se taie', () => {
    expect(intervalDinParam('30')).toBe(30)
    expect(intervalDinParam('3')).toBe(10)
    expect(intervalDinParam('9999')).toBe(120)
  })
  it('alerta stă mai puțin, dar minimum 10 s', () => {
    expect(durataAlerta(25)).toBe(15)
    expect(durataAlerta(10)).toBe(10)
    expect(durataPas({ tip: 'alerta' }, 25)).toBe(15000)
    expect(durataPas({ tip: 'slide' }, 25)).toBe(25000)
  })
})

describe('culoarea termenului (verde > 30, galben 10–30, roșu < 10)', () => {
  it('pragurile exacte', () => {
    expect(culoareTermen(31)).toBe('verde')
    expect(culoareTermen(30)).toBe('galben')
    expect(culoareTermen(10)).toBe('galben')
    expect(culoareTermen(9)).toBe('rosu')
    expect(culoareTermen(0)).toBe('rosu')
    expect(culoareTermen(-4)).toBe('rosu')
  })
  it('fără termen nu e verde', () => {
    expect(culoareTermen(null)).toBe('necunoscut')
    expect(culoareTermen(NaN)).toBe('necunoscut')
  })
})

describe('alertele care întrerup rotația', () => {
  it('doar cele roșii', () => {
    const r = alerteCareIntrerup([{ id: 1, prioritate: 'critical' }, { id: 2, prioritate: 'week' }, null, { id: 3, prioritate: 'critical' }])
    expect(r.map(x => x.id)).toEqual([1, 3])
    expect(alerteCareIntrerup(undefined)).toEqual([])
  })
})

describe('slide-urile „în curând”', () => {
  it('se strâng într-un singur slide, la final', () => {
    const r = slideuriInRotatie([{ id: 'a', titlu: 'A' }, { id: 'v', titlu: 'Vremea', inCurand: true }, { id: 'b', titlu: 'B' }, { id: 'c', titlu: 'Comenzi', inCurand: true }])
    expect(r.map(s => s.id)).toEqual(['a', 'b', 'in_curand'])
    expect(r[2].elemente).toEqual(['Vremea', 'Comenzi'])
  })
  it('fără slide-uri „în curând” nu apare slide-ul colector', () => {
    expect(slideuriInRotatie([{ id: 'a', titlu: 'A' }]).map(s => s.id)).toEqual(['a'])
  })
})

describe('rotația', () => {
  it('fără alerte: slide-urile pe rând, circular', () => {
    expect(secventa(7, 3, 0)).toEqual(['S0', 'S1', 'S2', 'S0', 'S1', 'S2', 'S0'])
  })
  it('o alertă roșie apare după FIECARE slide', () => {
    expect(secventa(6, 3, 1)).toEqual(['S0', 'A0', 'S1', 'A0', 'S2', 'A0'])
  })
  it('mai multe alerte se arată pe rând, una între două slide-uri', () => {
    expect(secventa(10, 2, 3)).toEqual(['S0', 'A0', 'S1', 'A1', 'S0', 'A2', 'S1', 'A0', 'S0', 'A1'])
  })
  it('fără niciun slide, alertele se rotesc între ele', () => {
    let s = pasUrmator(STARE_INITIALA, 0, 2)
    expect(s).toMatchObject({ tip: 'alerta', alerta: 0 })
    s = pasUrmator(s, 0, 2)
    expect(s).toMatchObject({ tip: 'alerta', alerta: 1 })
    expect(pasUrmator(s, 0, 0)).toEqual(STARE_INITIALA)
  })
  it('index în afara listei (lista s-a micșorat) nu blochează', () => {
    expect(pasUrmator({ tip: 'slide', slide: 7, alerta: 9 }, 3, 2)).toEqual({ tip: 'alerta', slide: 1, alerta: 1 })
  })
})

describe('reîmprospătarea în timpul rotației', () => {
  it('alerta rezolvată dispare imediat și rotația merge mai departe', () => {
    expect(normalizeazaStare({ tip: 'alerta', slide: 1, alerta: 0 }, 3, 0)).toEqual({ tip: 'slide', slide: 2, alerta: 0 })
  })
  it('indexurile se aduc în plajă', () => {
    expect(normalizeazaStare({ tip: 'alerta', slide: 5, alerta: 4 }, 3, 2)).toEqual({ tip: 'alerta', slide: 2, alerta: 0 })
    expect(normalizeazaStare({ tip: 'slide', slide: 5, alerta: 0 }, 0, 0)).toEqual({ tip: 'slide', slide: 0, alerta: 0 })
  })
})

describe('starea datelor (L18: eroarea nu devine „gol”)', () => {
  const acum = 1_800_000_000_000
  it('încărcare / eroare fără nicio citire reușită', () => {
    expect(stareDate(null, null, acum)).toBe('incarcare')
    expect(stareDate(null, 'x', acum)).toBe('eroare')
  })
  it('vechi după eroare sau după prag', () => {
    expect(stareDate(acum - 1000, null, acum)).toBe('ok')
    expect(stareDate(acum - 1000, 'retea', acum)).toBe('vechi')
    expect(stareDate(acum - DATE_VECHI_MS - 1, null, acum)).toBe('vechi')
    expect(stareDate(acum - DATE_VECHI_MS, null, acum)).toBe('ok')
  })
})
