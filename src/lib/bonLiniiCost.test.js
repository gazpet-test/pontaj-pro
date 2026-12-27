import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { liniiCuNumereCitite, liniiPentruRpc } from './bonLinii.js'

// audit 26.12 (P1): la creare / editare, „1.234,56” trecea prin parseFloat(replace(',', '.')) → 1.234 lei (de ~1.000 de ori mai puțin);
// preluarea citea apoi valoarea numerică deja stricată. Cititorul comun se aplică la intrare, nu doar la preluare.
// review r2 (P1): același defect la CANTITATE — 1.234,56 la 10 lei pleca drept 1,234 (≈ 12,34 lei în loc de 12.345,60); acum trece și ea.
const toNum = v => { if (v === '' || v == null) return null; const n = parseFloat(String(v).replace(',', '.')); return isFinite(n) ? n : null }
const tipuri = {}

describe('cantitatea și costul unitar al liniilor de bon, la creare / editare', () => {
  it('cost: 1.234,56 → 1234.56 (nu 1.234), 12,5 → 12.5, 1250 → 1250, gol → null', () => {
    const r = liniiCuNumereCitite([{ denumire: 'A', cantitate: 1, cost_unitar: '1.234,56' }, { denumire: 'B', cantitate: 1, cost_unitar: '12,5' }, { denumire: 'C', cantitate: 1, cost_unitar: 1250 }, { denumire: 'D', cantitate: 1, cost_unitar: '' }], 'gazpet')
    expect(r.eroare).toBe('')
    expect(r.linii.map(l => l.cost_unitar)).toEqual([1234.56, 12.5, 1250, null])
    // ce pleacă efectiv spre RPC
    expect(liniiPentruRpc(r.linii, 'gazpet', tipuri, toNum).map(l => l.cost_unitar)).toEqual([1234.56, 12.5, 1250, null])
  })
  it('cantitate: 1.234,56 → 1234.56 (nu 1.234) și pleacă așa spre RPC; 12,5 / 7 / „1 250” trec; pe bonul beneficiar la fel', () => {
    const linii = [{ denumire: 'A', cantitate: '1.234,56', cost_unitar: '10' }, { denumire: 'B', cantitate: '12,5', cost_unitar: '' }, { denumire: 'C', cantitate: 7, cost_unitar: '' }, { denumire: 'D', cantitate: '1 250', cost_unitar: '' }]
    const r = liniiCuNumereCitite(linii, 'gazpet')
    expect(r.eroare).toBe('')
    expect(r.linii.map(l => l.cantitate)).toEqual([1234.56, 12.5, 7, 1250])
    const rpc = liniiPentruRpc(r.linii, 'gazpet', tipuri, toNum)
    expect(rpc.map(l => l.cantitate)).toEqual([1234.56, 12.5, 7, 1250])
    expect(rpc[0].cantitate * rpc[0].cost_unitar).toBeCloseTo(12345.6, 6)   // nu 12,34
    // cantitatea veche (number din bază) rămâne neschimbată la editare
    expect(liniiCuNumereCitite([{ denumire: 'E', cantitate: 3.25, cost_unitar: null }], 'beneficiar')).toEqual({ eroare: '', linii: [{ denumire: 'E', cantitate: 3.25, cost_unitar: null }] })
    expect(liniiCuNumereCitite(linii, 'beneficiar').linii.map(l => l.cantitate)).toEqual([1234.56, 12.5, 7, 1250])
  })
  it('cantitate goală / 0 / negativă / „abc” / ambiguă (12.500) oprește bonul, cu rândul și denumirea', () => {
    expect(liniiCuNumereCitite([{ denumire: 'A', cantitate: '', cost_unitar: '' }], 'gazpet').eroare).toMatch(/Cantitate, rândul 1 \(A\): trebuie să fie mai mare ca 0/)
    expect(liniiCuNumereCitite([{ denumire: 'A', cantitate: 1, cost_unitar: '' }, { serie: 'S2', cantitate: '0', cost_unitar: '' }], 'gazpet').eroare).toMatch(/rândul 2 \(S2\): trebuie să fie mai mare ca 0/)
    expect(liniiCuNumereCitite([{ denumire: 'A', cantitate: '-2', cost_unitar: '' }], 'beneficiar').eroare).toMatch(/Cantitate, rândul 1 \(A\)/)
    expect(liniiCuNumereCitite([{ denumire: 'A', cantitate: 'abc', cost_unitar: '' }], 'beneficiar').eroare).toMatch(/nu e o sumă validă/)
    const amb = liniiCuNumereCitite([{ denumire: 'A', cantitate: '12.500', cost_unitar: '' }], 'gazpet')
    expect(amb.eroare).toMatch(/Cantitate, rândul 1 \(A\): „12\.500” poate însemna 12500 sau 12,5/)
    expect(amb.linii).toEqual([])
  })
  it('„12.500” (ambiguu) sau „abc” la cost pe o linie oprește tot bonul, cu rândul și denumirea', () => {
    const r = liniiCuNumereCitite([{ denumire: 'A', cantitate: 1, cost_unitar: '10' }, { serie: 'S7', cantitate: 1, cost_unitar: '12.500' }], 'gazpet')
    expect(r.eroare).toMatch(/Cost unitar, rândul 2 \(S7\)/)
    expect(r.eroare).toMatch(/poate însemna 12500 sau 12,5/)
    expect(r.linii).toEqual([])
    expect(liniiCuNumereCitite([{ denumire: 'A', cantitate: 1, cost_unitar: 'abc' }], 'gazpet').eroare).toMatch(/nu e o sumă validă/)
  })
  it('bon beneficiar: costul nu există (null), orice ar fi scris', () => {
    expect(liniiCuNumereCitite([{ denumire: 'A', cantitate: 2, cost_unitar: 'abc' }], 'beneficiar')).toEqual({ eroare: '', linii: [{ denumire: 'A', cantitate: 2, cost_unitar: null }] })
  })
  it('ecranul trece liniile prin cititor înainte de RPC (creare / editare), fără a doua verificare a cantității cu parseFloat; preluarea la fel', () => {
    const src = readFileSync(new URL('../ConsumuriBonuriTab.jsx', import.meta.url), 'utf8').split('\r').join('')
    expect(src).toMatch(/const cc = liniiCuNumereCitite\(m\.linii, m\.provenienta\)\n\s*if \(cc\.eroare\) \{ flash\('err', cc\.eroare\); return \}/)
    expect(src).toMatch(/p_linii: liniiPentruRpc\(cc\.linii, m\.provenienta, tipuriMap, toNum\)/)
    expect(src).not.toMatch(/liniiPentruRpc\(m\.linii/)
    expect(src).not.toMatch(/liniiCuCostCitit/)
    expect(src).not.toMatch(/const c = toNum\(l\.cantitate\); if \(c == null \|\| c <= 0\)/)
    expect(src).toMatch(/const c = citesteSumaRo\(l\.cost_unitar\)/)   // preluarea
  })
})
