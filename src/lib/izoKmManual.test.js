import { describe, it, expect } from 'vitest'
import { parseazaKmManual, calculeazaPozKm } from './izoKmManual.js'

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
    expect(pozitii(randuri)).toEqual([1000, 1000, 1012.5, null, 1012.5, 1015.5])
  })
  it('continuă de la ancora manuală și ignoră separatorul', () => {
    const rows = randuri.map((r, i) => ({ ...r, ...(i === 1 ? { poz_km_manual_m: 1200 } : {}), ...(i === 3 ? { poz_km_manual_m: 9000 } : {}) }))
    expect(pozitii(rows)).toEqual([1000, 1200, 1212.5, null, 1212.5, 1215.5])
    // fmtKm existent rotunjește restul: 1212.5 este afișat 1+213.
  })
  it('folosește ancora de pe primul rând', () => {
    expect(pozitii([{ ...randuri[0], poz_km_manual_m: 1500 }, ...randuri.slice(1)])[0]).toBe(1500)
  })
})