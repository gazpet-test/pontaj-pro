// Teste pentru HTML-ul paginilor și paginarea PDF-urilor generate (ctcGenerareSuduraPdf.js), fără browser:
// colgroup în procente (suma 100), celulele fără date GOALE (fără „—” / „necunoscut” / „0”), rubricile de semnătură goale, nimic despre cum a fost produs
// documentul, textul din ERP scăpat (HTML), paginarea fără rânduri pierdute sau tăiate.
import { describe, it, expect } from 'vitest'
import { createHash } from 'node:crypto'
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

describe('paginaHtml — tabelul de execuție', () => {
  for (const tip of ['tabel_sudura']) {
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
    const h = paginaHtml({ tip: 'tabel_sudura', antet: ANTET, randuri, situatie: '08.12.2026', pagina: { start: 2, end: 3, subsol: true }, index: 1, total: 2 })
    expect(celule(h).slice(0, 2)).toEqual(['3', 'T3S3'])
    expect(h).toContain('(continuare)')
    expect(h).toContain('pagina 2/2')
  })
  it('NESCHIMBAT: HTML-ul, coloanele, rolurile și paginarea tabelului sunt identice cu cele de dinaintea machetei VT (amprentă luată pe origin/main)', () => {
    // fixtura și amprenta: .tmp/baza_tabel.mjs rulat pe codul de pe origin/main (284decc2), ÎNAINTEA modificărilor
    const A = { beneficiar: 'Beneficiar <test>', obiectiv: 'Obiectiv & test', contract: '1/2026 / 01.01.2026', amplasament: 'Loc, Județ', tronson: 'T3' }
    const randuri = Array.from({ length: 5 }, (_, i) => ({ indicativ: `T3S${i + 1}`, serii: i % 2 ? 'S-1 / S-2' : null, dimensiune: 'Ø406,4 × g 7,9 mm', data: '10.04.2026',
      sudori: 'SUDOR A', poanson: 'P1', wps: 'WPS 12 rev. 1', ndt: i === 2 ? 'PA-UT 403/25.04.2026: acceptat' : null,
      vt: i === 1 ? { rezultat: 'acceptat', buletin: '12/11.04.2026' } : null, remedieri: i === 3 ? 'R (20.04.2026)' : null }))
    const pag = [{ start: 0, end: 3, subsol: false }, { start: 3, end: 5, subsol: true }]
    const html = pag.map((p, i) => paginaHtml({ tip: 'tabel_sudura', antet: A, randuri, situatie: '08.12.2026', pagina: p, index: i, total: 2 })).join('\n')
    expect(createHash('sha256').update(html).digest('hex')).toBe('734d8046f959e43aaf7ad7f77e26a2fac7b76fb98c1f4bc94ec1070dd894e264')
    expect(COLOANE_PDF.tabel_sudura.map(c => [c[0], c[1]])).toEqual([['Nr. crt.', 3.5], ['Indicativ sudură', 8.5], ['Serii țevi', 13], ['Diametru / grosime', 8],
      ['Data execuției', 7], ['Sudor', 11], ['Poanson', 7], ['Procedura WPS', 8], ['Examinare vizuală (VT)', 8], ['Examinări nedistructive (NDT) / buletin', 15],
      ['Remedieri', 6], ['Observații', 5]])
    expect(ROLURI_SEMNATURA.tabel_sudura).toEqual(['Întocmit (CTC)', 'Verificat (RTE)', 'Diriginte de șantier / Reprezentant beneficiar'])
    const inc = (p, prima) => (p.end - p.start) + (p.subsol ? 2 : 0) <= (prima ? 3 : 5)
    expect(imparteInPagini(8, inc)).toEqual([{ start: 0, end: 3, subsol: false }, { start: 3, end: 8, subsol: false }, { start: 8, end: 8, subsol: true }])
  })
})

// ── Buletinul VT pe macheta responsabilului CTC (29.12.2026) ──
const DATE_VT = { nr: '7', produs: 'Conductă Ø610 x 7,1 mm, tronson T3', pozitie: 'Poziția A', proiectMontaj: 'PM-1', schemaPag: '4', sefSantier: 'Nume Sef', examinatorVt: 'Nume Vt' }
const rVt = (cod, admis = false) => ({ cod, defecte: admis ? '-' : '', normativ: admis ? 'SR EN ISO 5817' : '', rezultat: admis ? 'ADMIS' : '' })
const pagVt = (o = {}) => paginaHtml({ tip: 'buletin_vt', antet: DATE_VT, randuri: [rVt('T3S1', true), rVt('T3S2')], pagina: { start: 0, end: 2, subsol: true }, index: 0, total: 1, ...o })
const antete = (html) => [...html.matchAll(/<th style="[^"]*">([\s\S]*?)<\/th>/g)].map(m => m[1])

describe('paginaHtml — buletinul VT (macheta CTC)', () => {
  it('titlul cu numărul, antetul pe 4 rânduri, fraza fixă, 5 coloane cu titlurile exacte, lățimi 100%', () => {
    const h = pagVt()
    expect(h).toContain('BULETIN NR.7 DE EXAMINARE VIZUALĂ A SUDURILOR')
    expect(h).toContain('<b>Produsul:</b> Conductă Ø610 x 7,1 mm, tronson T3')
    expect(h).toContain('<b>Poziția de montaj:</b> Poziția A')
    expect(h).toContain('<b>Număr proiect de montaj:</b> PM-1')
    expect(h).toContain('<b>Număr schemă izometrică:</b> pag. 4')
    expect(h).toContain('Examinarea s-a efectuat pentru îmbinările sudate conform schemei izometrice anexate, rezultatele fiind următoarele:')
    expect(antete(h)).toEqual(['Nr. crt.', 'Număr de ordine al sudurii', 'Defecte constatate conform SR EN ISO 6520', 'Normativ de interpretare',
      'Rezultatul examinării admis/respins'])
    expect(COLOANE_PDF.buletin_vt.reduce((s, c) => s + c[1], 0)).toBe(100)
    expect(celule(h)).toEqual(['1', 'T3S1', '-', 'SR EN ISO 5817', 'ADMIS', '2', 'T3S2', '', '', ''])
  })
  it('celulele (și capul de tabel) sunt centrate pe verticală', () => {
    const h = pagVt()
    const stiluri = [...h.matchAll(/<t[dh] style="([^"]*)"/g)].map(m => m[1])
    expect(stiluri.length).toBe(15)
    for (const s of stiluri) expect(s).toContain('vertical-align:middle')
  })
  it('dispare ce nu e în machetă: beneficiar / contract / situația, data execuției, observații, standard / mijloace; fără mențiuni despre cum a fost produs', () => {
    const h = pagVt()
    expect(h).not.toMatch(/Beneficiar|Contract|Situația|Data execuției|Observații|Standard|Mijloace|Concluzie|Diriginte|GAZPET/)
    expect(h).not.toMatch(/<img|generat|automat|\bAI\b|Claude|Rocky|ciorn|undefined|null|NaN/i)
  })
  it('semnăturile: „ȘEF ȘANTIER - nume - semnătura” și „V.T. - nume - semnătura”, semnătura goală; numele lipsă = linie de completat', () => {
    const h = pagVt()
    expect(h).toContain('ȘEF ȘANTIER - Nume Sef - semnătura ____')
    expect(h).toContain('V.T. - Nume Vt - semnătura ____')
    const g = pagVt({ antet: { nr: '1' } })
    expect(g).toContain('ȘEF ȘANTIER - ____________________ - semnătura ____')
    expect(g).toContain('V.T. - ____________________ - semnătura ____')
    expect(g).toContain('<b>Produsul:</b> ____')
    expect(g).toContain('pag. __________')
    // blocul semnăturilor: un singur element care nu se rupe, sub tabel
    expect(h.indexOf('data-subsol')).toBeGreaterThan(h.indexOf('</table>'))
    expect(h).toMatch(/data-subsol="1" style="[^"]*break-inside:avoid/)
  })
  it('textul introdus de om e scăpat (HTML) peste tot: antet, nume, normativ, cod', () => {
    const rau = '<img src=x onerror=alert(1)> & "q" \'z\''
    const scapat = '&lt;img src=x onerror=alert(1)&gt; &amp; &quot;q&quot; &#39;z&#39;'
    const h = paginaHtml({ tip: 'buletin_vt', antet: { nr: rau, produs: rau, pozitie: rau, proiectMontaj: rau, schemaPag: rau, sefSantier: rau, examinatorVt: rau },
      randuri: [{ cod: rau, defecte: '-', normativ: rau, rezultat: 'ADMIS' }], pagina: { start: 0, end: 1, subsol: true }, index: 0, total: 2 })
    expect(h).not.toContain('<img')
    expect(h.split(scapat).length - 1).toBe(10)   // titlu, 4 rânduri de antet, 2 nume, cod, normativ, numerotarea paginii
  })
  it('pagina de continuare: fără titlu / antet, capul de tabel REPETAT, numerele continuă; numerotarea paginilor', () => {
    const randuri = [rVt('T3S1'), rVt('T3S2'), rVt('T3S3')]
    const h = paginaHtml({ tip: 'buletin_vt', antet: DATE_VT, randuri, pagina: { start: 2, end: 3, subsol: true }, index: 1, total: 2 })
    expect(h).not.toContain('BULETIN NR.')
    expect(antete(h).length).toBe(5)
    expect(celule(h).slice(0, 2)).toEqual(['3', 'T3S3'])
    expect(h).toContain('Buletin nr. 7 — pagina 2/2')
  })
})

describe('Buletin VT — ~180 de rânduri pe mai multe pagini', () => {
  // înălțimi simulate (px), ca măsurătoarea din browser: rânduri de 24 px, unele de 2–3 linii; antetul primei pagini 190, capul de tabel 40, semnăturile 90
  const N = 180
  const H = Array.from({ length: N }, (_, i) => (i % 17 === 0 ? 62 : i % 7 === 0 ? 43 : 24))
  const UTIL = 1123 - 30 - 18 - 18
  const incape = (p, prima) => (prima ? 190 : 0) + 40 + H.slice(p.start, p.end).reduce((s, h) => s + h, 0) + (p.subsol ? 90 : 0) <= UTIL
  it('toate rândurile, o singură dată, în ordine; niciun rând rupt; nicio pagină peste înălțime; semnăturile pe ultima pagină, sub ultimul rând', () => {
    const p = imparteInPagini(N, incape, { cuUltimulRand: true })
    expect(p.length).toBeGreaterThan(3)
    const vazute = p.flatMap(x => Array.from({ length: x.end - x.start }, (_, k) => x.start + k))
    expect(vazute).toEqual(Array.from({ length: N }, (_, i) => i))
    p.forEach((x, i) => { expect(incape(x, i === 0)).toBe(true); expect(x.end - x.start).toBeGreaterThan(0) })
    expect(p.filter(x => x.subsol)).toEqual([p[p.length - 1]])
    // HTML-ul fiecărei pagini: capul de tabel pe fiecare, rândurile paginii (numerotate global), nimic pierdut
    const randuri = Array.from({ length: N }, (_, i) => rVt(`T3S${i + 1}`))
    let total = 0
    p.forEach((pg, i) => {
      const h = paginaHtml({ tip: 'buletin_vt', antet: DATE_VT, randuri, pagina: pg, index: i, total: p.length })
      expect(antete(h).length).toBe(5)
      const c = celule(h)
      expect(c.length).toBe((pg.end - pg.start) * 5)
      expect(c[0]).toBe(String(pg.start + 1))
      expect(c[1]).toBe(`T3S${pg.start + 1}`)
      total += c.length / 5
    })
    expect(total).toBe(N)
  })
  it('semnăturile care nu mai încap coboară CU ultimul rând (nu stau singure pe o pagină); tabelul de execuție păstrează regula veche', () => {
    const inc = (cap1 = 3, cap = 5, sub = 2) => (p, prima) => (p.end - p.start) + (p.subsol ? sub : 0) <= (prima ? cap1 : cap)
    expect(imparteInPagini(8, inc(), { cuUltimulRand: true })).toEqual([{ start: 0, end: 3, subsol: false }, { start: 3, end: 7, subsol: false }, { start: 7, end: 8, subsol: true }])
    expect(imparteInPagini(8, inc())).toEqual([{ start: 0, end: 3, subsol: false }, { start: 3, end: 8, subsol: false }, { start: 8, end: 8, subsol: true }])
    // ultima pagină cu un singur rând: semnăturile pe o pagină nouă (nimic mutat, nimic pierdut)
    expect(imparteInPagini(4, inc(3, 1, 1), { cuUltimulRand: true })).toEqual([{ start: 0, end: 3, subsol: false }, { start: 3, end: 4, subsol: false }, { start: 4, end: 4, subsol: true }])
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
