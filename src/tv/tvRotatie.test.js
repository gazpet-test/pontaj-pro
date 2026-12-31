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
  // regula din 31.12.2026: urgentele vin DUPĂ UN CICLU COMPLET, fiecare o singură dată (înainte: după FIECARE slide)
  it('o urgentă apare o singură dată pe ciclu, după ultimul slide — nu după fiecare slide', () => {
    expect(secventa(9, 3, 1)).toEqual(['S0', 'S1', 'S2', 'A0', 'S0', 'S1', 'S2', 'A0', 'S0'])
  })
  it('mai multe urgente (max. 3 ecrane) se arată una după alta la capătul ciclului, apoi rotația reia de la primul slide', () => {
    expect(secventa(12, 2, 3)).toEqual(['S0', 'S1', 'A0', 'A1', 'A2', 'S0', 'S1', 'A0', 'A1', 'A2', 'S0', 'S1'])
  })
  it('proba inversă: într-un ciclu complet nicio urgentă nu apare de două ori și numărul de ecrane urgente = numărul lor', () => {
    for (const [n, a] of [[8, 1], [8, 3], [1, 2], [5, 0]]) {
      const s = secventa(n + a, n, a)
      expect(s.filter(x => x.startsWith('A')).sort()).toEqual(Array.from({ length: a }, (_, i) => `A${i}`))
      expect(s.filter(x => x.startsWith('S'))).toHaveLength(n)
    }
  })
  it('fără niciun slide, alertele se rotesc între ele', () => {
    let s = pasUrmator(STARE_INITIALA, 0, 2)
    expect(s).toMatchObject({ tip: 'alerta', alerta: 0 })
    s = pasUrmator(s, 0, 2)
    expect(s).toMatchObject({ tip: 'alerta', alerta: 1 })
    expect(pasUrmator(s, 0, 0)).toEqual(STARE_INITIALA)
  })
  it('index în afara listei (lista s-a micșorat) nu blochează', () => {
    expect(pasUrmator({ tip: 'slide', slide: 7, alerta: 9 }, 3, 2)).toEqual({ tip: 'slide', slide: 2, alerta: 0 })
    expect(pasUrmator({ tip: 'slide', slide: 8, alerta: 9 }, 3, 2)).toEqual({ tip: 'alerta', slide: 2, alerta: 0 })
    expect(pasUrmator({ tip: 'alerta', slide: 2, alerta: 7 }, 3, 2)).toEqual({ tip: 'slide', slide: 0, alerta: 0 })
  })
})

describe('reîmprospătarea în timpul rotației', () => {
  it('urgenta rezolvată dispare imediat și rotația reia ciclul', () => {
    expect(normalizeazaStare({ tip: 'alerta', slide: 2, alerta: 0 }, 3, 0)).toEqual({ tip: 'slide', slide: 0, alerta: 0 })
  })
  it('urgentele rămase s-au arătat deja (lista s-a micșorat): nu se repetă, ciclul reia', () => {
    expect(normalizeazaStare({ tip: 'alerta', slide: 2, alerta: 2 }, 3, 2)).toEqual({ tip: 'slide', slide: 0, alerta: 0 })
    expect(normalizeazaStare({ tip: 'alerta', slide: 2, alerta: 1 }, 3, 2)).toEqual({ tip: 'alerta', slide: 2, alerta: 1 })
  })
  it('indexurile se aduc în plajă', () => {
    expect(normalizeazaStare({ tip: 'slide', slide: 5, alerta: 0 }, 3, 2)).toEqual({ tip: 'slide', slide: 2, alerta: 0 })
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
