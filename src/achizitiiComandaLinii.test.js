import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { liniiFormularDinComanda, randuriLiniiDeSalvat } from './achizitiiComandaLinii.js'

// review 26.12 r2 (P1, preexistent): un draft generat din cererea internă are comanda_linie_id pe linii; editarea prețului în formular
// rescria liniile FĂRĂ el → reperul reapărea „nerepartizat” în cerere și putea fi comandat a doua oară.
let n = 0
const cheie = () => 'k' + (++n)

describe('liniile comenzii furnizor prin formular: legătura cu cererea internă se păstrează', () => {
  const comanda = {
    id: 40, linii: [
      { id: 2, comanda_furnizor_id: 40, comanda_linie_id: 502, denumire: 'Robinet', um: 'buc', cantitate: 2, pret_unitar: null, termen_livrare: null, observatii: null, display_order: 1 },
      { id: 1, comanda_furnizor_id: 40, comanda_linie_id: 501, denumire: 'Țeavă', um: 'm', cantitate: 100, pret_unitar: 12.5, termen_livrare: '2026-12-30', observatii: 'PE100', display_order: 0 },
      { id: 3, comanda_furnizor_id: 40, comanda_linie_id: null, denumire: 'Adaos manual', um: 'buc', cantitate: 1, pret_unitar: 5, termen_livrare: null, observatii: null, display_order: 2 },
    ],
  }
  it('dus-întors: editez prețul reperului din cerere → rândul scris are același comanda_linie_id; rândul fără legătură rămâne null', () => {
    const f = liniiFormularDinComanda(comanda.linii, cheie)
    expect(f.map(l => l.denumire)).toEqual(['Țeavă', 'Robinet', 'Adaos manual'])   // ordinea de afișare
    expect(f.map(l => l.comanda_linie_id)).toEqual([501, 502, null])
    expect(f[0]).toEqual({ _k: 'k1', comanda_linie_id: 501, denumire: 'Țeavă', um: 'm', cantitate: 100, pret_unitar: 12.5, termen_livrare: '2026-12-30', observatii: 'PE100' })
    expect(f[1].pret_unitar).toBe('')   // null din bază → câmp gol
    // omul schimbă prețul primului reper și adaugă un rând nou (ca LINIE_GOALA / import Excel: fără comanda_linie_id)
    const editate = [{ ...f[0], pret_unitar: '13' }, f[1], f[2], { _k: 'k9', denumire: 'Nou', um: 'buc', cantitate: '4', pret_unitar: '', termen_livrare: '', observatii: '' }]
    const rows = randuriLiniiDeSalvat(editate, 40)
    expect(rows.map(r => r.comanda_linie_id)).toEqual([501, 502, null, null])
    expect(rows[0]).toEqual({ comanda_furnizor_id: 40, comanda_linie_id: 501, denumire: 'Țeavă', um: 'm', cantitate: 100, pret_unitar: 13, termen_livrare: '2026-12-30', observatii: 'PE100', display_order: 0 })
    expect(rows[3]).toEqual({ comanda_furnizor_id: 40, comanda_linie_id: null, denumire: 'Nou', um: 'buc', cantitate: 4, pret_unitar: null, termen_livrare: null, observatii: null, display_order: 3 })
    // nimic altceva din rândul bazei (id, comanda_furnizor_id vechi) nu trece prin formular
    expect(Object.keys(f[0]).sort()).toEqual(['_k', 'cantitate', 'comanda_linie_id', 'denumire', 'observatii', 'pret_unitar', 'termen_livrare', 'um'])
  })
  it('ecranul folosește dus-întorsul (liniile formularului și rândurile de salvat), nu copii locale fără legătură', () => {
    const src = readFileSync(new URL('./Achizitii.jsx', import.meta.url), 'utf8').replace(/\r/g, '')
    const form = src.slice(src.indexOf('function ComandaFormModal'), src.indexOf('\nfunction ', src.indexOf('function ComandaFormModal') + 30))
    expect(form).toMatch(/useState\(\(\) => editMode && comanda\.linii\?\.length \? liniiFormularDinComanda\(comanda\.linii, uniq8\) : \[LINIE_GOALA\(\)\]\)/)
    expect(form).toMatch(/const rows = randuriLiniiDeSalvat\(deSalvat, comandaId\)\n\s*const \{ error: eLin \} = await supabase\.from\('comenzi_furnizor_linii'\)\.insert\(rows\)/)
    expect(form).not.toMatch(/comanda_furnizor_id: comandaId,\n\s*denumire: l\.denumire\.trim\(\)/)
  })
})
