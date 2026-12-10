import { describe, it, expect } from 'vitest'
import { parseazaKmManual, calculeazaPozKm, lungimeMm } from './izoKmManual.js'

describe('km manual', () => {
  it.each([['52+485', 52485], ['52485', 52485], ['52 + 485', 52485],
    ['52+485,4', 52485], ['52+485.6', 52486], ['', null], ['  ', null]])('parsează %s', (text, valoare) => {
    expect(parseazaKmManual(text)).toEqual({ valoare })
  })
  it.each(['abc', '-1', '52+1000', '52+0000', '10000001', '52+485x', '1\n+2'])('respinge %s', text => {
    expect(parseazaKmManual(text).eroare).toBeTruthy()
  })
  const randuri = [
    { tip_rand: 'teava', lungime_m: 12 }, { tip_rand: 'teava', lungime_m: null },
    { tip_rand: 'teava', lungime_m: 12.5 }, { tip_rand: 'separator' },
    { tip_rand: 'legare' }, { tip_rand: 'curba', lungime_m: 3 },
  ]
  const pozitii = rows => calculeazaPozKm(rows, 1000).map(r => r._poz_km)
  it('păstrează formula existentă', () => {
    expect(pozitii(randuri)).toEqual([1000, 1000, 1013, null, 1013, 1016])
  })
  it('continuă de la ancora manuală și ignoră separatorul', () => {
    const rows = randuri.map((r, i) => ({ ...r, ...(i === 1 ? { poz_km_manual_m: 1200 } : {}), ...(i === 3 ? { poz_km_manual_m: 9000 } : {}) }))
    expect(pozitii(rows)).toEqual([1000, 1200, 1213, null, 1213, 1216])   // = serverul (proba pe clonă: 1000,1200,1213,n,1213,1216)
  })
  it('folosește ancora de pe primul rând', () => {
    expect(pozitii([{ ...randuri[0], poz_km_manual_m: 1500 }, ...randuri.slice(1)])[0]).toBe(1500)
  })
  it('km start NULL: toate NULL, ca pe server (și cu km manual)', () => {
    expect(calculeazaPozKm([{ ...randuri[0], poz_km_manual_m: 1500 }, ...randuri.slice(1)], null).map(r => r._poz_km)).toEqual([null, null, null, null, null, null])
  })
  it('rotunjirea la metru ca serverul: 999,5 → 1000 (nu 0+1000 din rest)', () => {
    expect(calculeazaPozKm([{ tip_rand: 'teava', lungime_m: 1 }, { tip_rand: 'teava', lungime_m: 0.5 }], 999).map(r => r._poz_km)).toEqual([999, 1000])
  })
  it('acumularea fracțiilor e exactă (Jakarinos r2): 1200 + 5 × 0,1 = 1200,5 → 1201, ca serverul', () => {
    const r = [{ tip_rand: 'teava', lungime_m: 9 }, ...Array.from({ length: 5 }, () => ({ tip_rand: 'teava', lungime_m: '0.100' }))]
    expect(calculeazaPozKm(r, 1200).map(x => x._poz_km)).toEqual([1200, 1200, 1200, 1200, 1200, 1201])
  })
  it('lungimea în mm din text', () => {
    expect([lungimeMm('12.49'), lungimeMm(12.5), lungimeMm('0.100'), lungimeMm(null), lungimeMm('12,345')]).toEqual([12490, 12500, 100, 0, 12345])
    expect([lungimeMm('0.5005'), lungimeMm(0.5005), lungimeMm('0.5004'), lungimeMm('1.9996')]).toEqual([501, 501, 500, 2000])
    expect(calculeazaPozKm([{ tip_rand: 'teava', lungime_m: 1 }, { tip_rand: 'teava', lungime_m: '0.5005' }], 1200).map(x => x._poz_km)).toEqual([1200, 1201])
  })
})
