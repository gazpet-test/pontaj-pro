import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { liniiCuCostCitit, liniiPentruRpc } from './bonLinii.js'

// audit 26.12 (P1): la creare / editare, „1.234,56” trecea prin parseFloat(replace(',', '.')) → 1.234 lei (de ~1.000 de ori mai puțin);
// preluarea citea apoi valoarea numerică deja stricată. Cititorul comun se aplică la intrare, nu doar la preluare.
const toNum = v => { if (v === '' || v == null) return null; const n = parseFloat(String(v).replace(',', '.')); return isFinite(n) ? n : null }
const tipuri = {}

describe('costul unitar al liniilor de bon, la creare / editare', () => {
  it('1.234,56 → 1234.56 (nu 1.234), 12,5 → 12.5, 1250 → 1250, gol → null', () => {
    const r = liniiCuCostCitit([{ denumire: 'A', cost_unitar: '1.234,56' }, { denumire: 'B', cost_unitar: '12,5' }, { denumire: 'C', cost_unitar: 1250 }, { denumire: 'D', cost_unitar: '' }], 'gazpet')
    expect(r.eroare).toBe('')
    expect(r.linii.map(l => l.cost_unitar)).toEqual([1234.56, 12.5, 1250, null])
    // ce pleacă efectiv spre RPC
    expect(liniiPentruRpc(r.linii, 'gazpet', tipuri, toNum).map(l => l.cost_unitar)).toEqual([1234.56, 12.5, 1250, null])
  })
  it('„12.500” (ambiguu) sau „abc” pe o linie oprește tot bonul, cu rândul și denumirea', () => {
    const r = liniiCuCostCitit([{ denumire: 'A', cost_unitar: '10' }, { serie: 'S7', cost_unitar: '12.500' }], 'gazpet')
    expect(r.eroare).toMatch(/rândul 2 \(S7\)/)
    expect(r.eroare).toMatch(/poate însemna 12500 sau 12,5/)
    expect(r.linii).toEqual([])
    expect(liniiCuCostCitit([{ denumire: 'A', cost_unitar: 'abc' }], 'gazpet').eroare).toMatch(/nu e o sumă validă/)
  })
  it('bon beneficiar: costul nu există (null), orice ar fi scris', () => {
    expect(liniiCuCostCitit([{ denumire: 'A', cost_unitar: 'abc' }], 'beneficiar')).toEqual({ eroare: '', linii: [{ denumire: 'A', cost_unitar: null }] })
  })
  it('ecranul trece liniile prin cititor înainte de RPC (creare / editare) și la preluare', () => {
    const src = readFileSync(new URL('../ConsumuriBonuriTab.jsx', import.meta.url), 'utf8').split('\r').join('')
    expect(src).toMatch(/const cc = liniiCuCostCitit\(m\.linii, m\.provenienta\)\n\s*if \(cc\.eroare\) \{ flash\('err', cc\.eroare\); return \}/)
    expect(src).toMatch(/p_linii: liniiPentruRpc\(cc\.linii, m\.provenienta, tipuriMap, toNum\)/)
    expect(src).not.toMatch(/liniiPentruRpc\(m\.linii/)
    expect(src).toMatch(/const c = citesteSumaRo\(l\.cost_unitar\)/)   // preluarea
  })
})
