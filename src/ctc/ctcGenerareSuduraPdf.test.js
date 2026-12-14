// Teste pentru HTML-ul paginilor și paginarea PDF-urilor generate (ctcGenerareSuduraPdf.js), fără browser:
// colgroup în procente (suma 100), celulele fără date GOALE (fără „—” / „necunoscut” / „0”), rubricile de semnătură goale, nimic despre cum a fost produs
// documentul, textul din ERP scăpat (HTML), paginarea fără rânduri pierdute sau tăiate.
import { describe, it, expect } from 'vitest'
import { paginaHtml, imparteInPagini, COLOANE_PDF, ROLURI_SEMNATURA, esc } from './ctcGenerareSuduraPdf.js'

const ANTET = { beneficiar: null, obiectiv: 'Conductă test', contract: null, amplasament: null, tronson: 'T3' }
const gol = { indicativ: 'T3S1', serii: null, dimensiune: null, data: null, sudori: null, poanson: null, wps: null, ndt: null, vt: null, remedieri: null }
const celule = (html) => [...html.matchAll(/<td[^>]*>([\s\S]*?)<\/td>/g)].map(m => m[1])

describe('coloanele', () => {
  it('lățimile sunt în procente și dau 100%', () => {
    for (const tip of Object.keys(COLOANE_PDF)) expect(Math.round(COLOANE_PDF[tip].reduce((s, c) => s + c[1], 0) * 1000) / 1000).toBe(100)
    const h = paginaHtml({ tip: 'tabel_sudura', antet: ANTET, randuri: [gol], situatie: '08.12.2026', pagina: { start: 0, end: 1, subsol: true }, index: 0, total: 1 })
    expect(h).toContain('<colgroup>')
    expect([...h.matchAll(/<col style="width:([0-9.]+)%">/g)].length).toBe(COLOANE_PDF.tabel_sudura.length)
  })
})

describe('paginaHtml', () => {
  for (const tip of ['tabel_sudura', 'buletin_vt']) {
    it(`${tip}: rândul fără date în ERP are celulele de valori GOALE (doar nr. crt. și indicativul)`, () => {
      const h = paginaHtml({ tip, antet: ANTET, randuri: [gol], situatie: '08.12.2026', pagina: { start: 0, end: 1, subsol: true }, index: 0, total: 1 })
      const c = celule(h)
      expect(c.length).toBe(COLOANE_PDF[tip].length)
      expect(c[0]).toBe('1')
      expect(c[1]).toBe('T3S1')
      for (const x of c.slice(2)) expect(x).toBe('')
      expect(h).not.toMatch(/necunoscut|undefined|null|NaN/)
    })
    it(`${tip}: rubricile de semnătură sunt goale, fără nume, fără mențiuni despre cum a fost produs`, () => {
      const h = paginaHtml({ tip, antet: ANTET, randuri: [gol], situatie: '08.12.2026', pagina: { start: 0, end: 1, subsol: true }, index: 0, total: 1 })
      for (const rol of ROLURI_SEMNATURA[tip]) expect(h).toContain(esc(rol))
      expect(h).toContain('Semnătura: ____')
      expect(h).not.toMatch(/<img|generat|automat|\bAI\b|Claude|Rocky|ciorn/i)
      // antetul: câmpurile lipsă din carte = linie de completat, nu valoare
      expect(h).toContain('<b>Beneficiar:</b> ____')
      expect(h).toContain('Conductă test')
    })
  }
  it('valorile din ERP apar scăpate (HTML)', () => {
    const r = { ...gol, serii: '<b>S1</b> & "x"', vt: { rezultat: 'acceptat', buletin: '12/11.04.2026' } }
    const h = paginaHtml({ tip: 'tabel_sudura', antet: ANTET, randuri: [r], situatie: '08.12.2026', pagina: { start: 0, end: 1, subsol: false }, index: 0, total: 2 })
    expect(h).toContain('&lt;b&gt;S1&lt;/b&gt; &amp; &quot;x&quot;')
    expect(h).toContain('12/11.04.2026: acceptat')
    expect(h).not.toContain('data-subsol')
  })
  it('paginile de continuare numerotează rândurile mai departe', () => {
    const randuri = [gol, { ...gol, indicativ: 'T3S2' }, { ...gol, indicativ: 'T3S3' }]
    const h = paginaHtml({ tip: 'buletin_vt', antet: ANTET, randuri, situatie: '08.12.2026', pagina: { start: 2, end: 3, subsol: true }, index: 1, total: 2 })
    expect(celule(h).slice(0, 2)).toEqual(['3', 'T3S3'])
    expect(h).toContain('(continuare)')
    expect(h).toContain('pagina 2/2')
  })
})

describe('imparteInPagini', () => {
  // „încape” simulat: prima pagină are loc de 3 rânduri, celelalte de 5; subsolul ocupă locul a 2 rânduri
  const incape = (cap1 = 3, cap = 5, sub = 2) => (p, prima) => (p.end - p.start) + (p.subsol ? sub : 0) <= (prima ? cap1 : cap)
  it('toate rândurile, o singură dată, în ordine; subsolul pe ultima pagină dacă încape', () => {
    const p = imparteInPagini(9, incape())
    expect(p).toEqual([{ start: 0, end: 3, subsol: false }, { start: 3, end: 8, subsol: false }, { start: 8, end: 9, subsol: true }])
  })
  it('subsolul care nu mai încape trece pe o pagină nouă (nu se taie)', () => {
    const p = imparteInPagini(8, incape())
    expect(p[p.length - 1]).toEqual({ start: 8, end: 8, subsol: true })
    expect(p.slice(0, -1).reduce((s, x) => s + x.end - x.start, 0)).toBe(8)
  })
  it('zero rânduri = o pagină cu antet + subsol; un rând prea mare = eroare explicită', () => {
    expect(imparteInPagini(0, incape())).toEqual([{ start: 0, end: 0, subsol: true }])
    expect(() => imparteInPagini(2, () => false)).toThrow('nu încape')
  })
})
