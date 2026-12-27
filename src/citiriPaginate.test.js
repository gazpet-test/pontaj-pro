import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { liniiExpertToate, sumarExpert, completitudineExpert } from './financiarExpertSumar.js'
import { citesteToate } from './citireToate.js'

// Client fals cu plafonul serverului: orice cerere întoarce cel mult 1.000 de rânduri, ca PostgREST (max-rows).
function clientCuPlafon(randuri, { eroareLaPagina = null } = {}) {
  const cereri = []
  return {
    cereri,
    from: tabel => {
      const st = { tabel, eq: [], gt: null, lim: 1000, ord: [] }
      const q = {
        select: () => q,
        eq: (c, v) => { st.eq.push([c, v]); return q },
        order: (c, o) => { st.ord.push([c, o?.ascending]); return q },
        limit: n => { st.lim = Math.min(n, 1000); return q },
        gt: (c, v) => { st.gt = v; return q },
        then: (ok, ko) => {
          cereri.push({ ...st })
          if (eroareLaPagina != null && cereri.length === eroareLaPagina) return Promise.resolve({ data: null, error: { message: 'timeout' } }).then(ok, ko)
          const d = randuri
            .filter(r => st.eq.every(([c, v]) => r[c] === v))
            .filter(r => st.gt == null || r.id > st.gt)
            .sort((a, b) => a.id - b.id)
            .slice(0, st.lim)
          return Promise.resolve({ data: d, error: null }).then(ok, ko)
        },
      }
      return q
    },
  }
}

// luna din producție: 1.684 de documente (cifra verificată de coordonatoare pe baza reală)
const luna = Array.from({ length: 1684 }, (_, i) => ({
  id: 5000 + i, import_id: 7, proiect_id: i % 3 ? 11 : null, santier_text: i % 3 ? 'X' : 'SANTIER',
  venit: i % 2 ? 100 : 0, cheltuiala: i % 2 ? 0 : 40,
}))

describe('Financiar → analiza WinMentor: toate documentele lunii', () => {
  it('citește toate cele 1.684 de linii (nu doar primele 1.000) și sumele ies din toate', async () => {
    const c = clientCuPlafon([...luna, { id: 1, import_id: 8, venit: 1e9, cheltuiala: 0 }])
    const linii = await liniiExpertToate(c, 7)
    expect(linii).toHaveLength(1684)
    const s = sumarExpert(linii)
    expect(s.reduce((a, x) => a + x.venit, 0)).toBe(842 * 100)
    expect(s.reduce((a, x) => a + x.chelt, 0)).toBe(842 * 40)
    expect(s.reduce((a, x) => a + x.doc, 0)).toBe(1684)
    expect(c.cereri.every(q => q.ord[0][0] === 'id')).toBe(true)
  })

  it('o pagină picată = eroare, nu sume din ce s-a citit până atunci', async () => {
    await expect(liniiExpertToate(clientCuPlafon(luna, { eroareLaPagina: 2 }), 7)).rejects.toMatchObject({ message: 'timeout' })
  })

  it('comparația cu numărul din import', () => {
    expect(completitudineExpert(1684, 1684).stare).toBe('complet')
    const p = completitudineExpert(1000, 1684)
    expect(p.stare).toBe('partial')
    expect(p.mesaj).toMatch(/1000 din 1684/)
    expect(completitudineExpert(1700, 1684).stare).toBe('peste')
    expect(completitudineExpert(5, null).stare).toBe('necunoscut')
  })

  // r2 (P2): titlul spunea „nepotrivire” la grămadă; regula exactă e: eroare sau „peste” = fără sume; „parțial” = sume marcate „(parțial)”
  it('ecranul folosește citirea paginată; la eroare / „peste” nu afișează sume, la „parțial” le marchează „(parțial)”', () => {
    const src = readFileSync(new URL('./Financiar.jsx', import.meta.url), 'utf8')
    const i = src.indexOf('function ContabilitateWMTab')
    const tab = src.slice(i, src.indexOf('\nfunction ', i + 30))
    expect(tab).toMatch(/liniiExpertToate\(supabase, lunaSel\)/)
    expect(tab).toMatch(/completitudineExpert\(nrCitite, imp\?\.nr_linii\)/)
    expect(tab).toMatch(/const sumeVizibile = !eroare && compl != null && compl\.stare !== 'peste'/)
    expect(tab).toMatch(/const etPartial = compl && compl\.stare !== 'complet' \? ' \(parțial\)' : ''/)
    expect(tab).toMatch(/sumeVizibile && sumar\.map/)
    expect(tab).not.toMatch(/const \{ data \} = await supabase\.from\('contab_expert_linii'\)/)
  })
})

describe('Catalog piese: istoricul montărilor peste 1.000 de rânduri', () => {
  it('citesteToate aduce toate cele 1.432 de rânduri, cu filtrele aplicate', async () => {
    const ist = Array.from({ length: 1432 }, (_, i) => ({ id: i + 1, activ: true }))
    const c = clientCuPlafon([...ist, { id: 9999, activ: false }])
    expect(await citesteToate(c, 'logistica_piese_istoric', 'active_id, piesa_cod_id')).toHaveLength(1433)
    expect(await citesteToate(c, 'logistica_piese_catalog', '*', q => q.eq('activ', true))).toHaveLength(1432)
  })

  it('ecranul citește istoricul paginat și arată eroarea', () => {
    const src = readFileSync(new URL('./PieseCatalogSection.jsx', import.meta.url), 'utf8')
    expect(src).toMatch(/toate\('logistica_piese_istoric'/)
    expect(src).not.toMatch(/supabase\.from\('logistica_piese_istoric'\)\.select\('id, active_id/)
    expect(src).toMatch(/eroareIncarcare && \(/)
  })
})

describe('Comanda furnizor: moneda nu mai are valoare implicită', () => {
  const src = readFileSync(new URL('./Achizitii.jsx', import.meta.url), 'utf8')
  const form = src.slice(src.indexOf('function ComandaFormModal'), src.indexOf('const save = async (apoiTrimite)'))
  it('formularul nou pornește fără monedă, iar salvarea cere RON sau EUR', () => {
    expect(form).not.toMatch(/moneda:\s*'EUR'/)
    expect(form).not.toMatch(/comanda\.moneda \|\| 'EUR'/)
    expect(form).toMatch(/if \(!MONEDE_COMANDA\.includes\(form\.moneda\)\)/)
    expect(src).toMatch(/const MONEDE_COMANDA = \['RON', 'EUR'\]/)
  })
})

describe('Sumele românești: cele 3 ecrane folosesc cititorul comun', () => {
  // MagazieProductie: lotul citește cu citesteSumaRo / sumaSauNull, iar mișcarea prin valoareMiscare (același cititor, în modulul ei)
  const fisiere = { 'MagazieProductie.jsx': 1, 'GeneratorContractMontaj.jsx': 2, 'ConsumuriBonuriTab.jsx': 1 }
  it.each(Object.keys(fisiere))('%s nu mai citește valorile cu replace(",", ".")', f => {
    const src = readFileSync(new URL('./' + f, import.meta.url), 'utf8')
    expect(src).not.toMatch(/(valoare_lei|retentie_pct)\)\.replace\(',', '\.'\)/)
    expect(src).not.toMatch(/parseFloat\(String\(l\.cost_unitar\)/)
    expect((src.match(/citesteSumaRo\(/g) || []).length).toBeGreaterThanOrEqual(fisiere[f])
  })
  it('MagazieProductie: mișcarea trece prin campuriMiscare (valoarea cu același cititor), lotul prin sumaSauNull', () => {
    const src = readFileSync(new URL('./MagazieProductie.jsx', import.meta.url), 'utf8')
    expect(src).toMatch(/const campuri = campuriMiscare\(f\)/)
    expect(src).toMatch(/sumaSauNull\(f\.valoare_lei\)/)
  })
})
