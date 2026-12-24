// Chat pe telefon cu tastatura deschisă: cadrul ocupă doar partea vizibilă. Fără browser real, valori inventate.
import { describe, it, expect } from 'vitest'
import { zonaVizibila, stilZona, ramaneJos } from './zonaVizibila.js'

describe('zonaVizibila', () => {
  it('tastatura deschisă: înălțimea vizibilă și deplasarea paginii', () => {
    const z = zonaVizibila({ visualViewport: { height: 412.4, offsetTop: 88.6, scale: 1 } })
    expect(z).toEqual({ sus: 89, inaltime: 412 })
    expect(stilZona(z)).toMatchObject({ position: 'fixed', top: 89, height: 412, left: 0, right: 0 })
  })
  it('tastatura închisă: tot ecranul, de sus', () => {
    expect(zonaVizibila({ visualViewport: { height: 915, offsetTop: 0, scale: 1 } })).toEqual({ sus: 0, inaltime: 915 })
  })
  it('fără visualViewport, pagină mărită cu degetele sau valori nefolosibile → rămâne CSS-ul', () => {
    for (const w of [undefined, {}, { visualViewport: null }, { visualViewport: { height: 0, scale: 1 } }, { visualViewport: { height: 400, scale: 2 } }]) expect(zonaVizibila(w)).toBeNull()
    expect(stilZona(null)).toEqual({})
  })
})

describe('ramaneJos: la deschiderea tastaturii ultimul mesaj rămâne vizibil', () => {
  it('era jos și înălțimea s-a schimbat (mai mică sau mai mare) → sare la ultimul mesaj', () => {
    expect(ramaneJos({ jos: true, vizibil: 700 }, 380)).toBe(true)
    expect(ramaneJos({ jos: true, vizibil: 380 }, 700)).toBe(true)
  })
  it('citea mai sus, înălțime neschimbată sau prima randare → nu mișcă nimic', () => {
    expect(ramaneJos({ jos: false, vizibil: 700 }, 380)).toBe(false)
    expect(ramaneJos({ jos: true, vizibil: 700 }, 700)).toBe(false)
    expect(ramaneJos({ jos: true, vizibil: 0 }, 380)).toBe(false)
    expect(ramaneJos(undefined, 380)).toBe(false)
  })
})
