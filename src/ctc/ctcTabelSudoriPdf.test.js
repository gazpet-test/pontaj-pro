// Teste — macheta PDF „Tabel sudori autorizați” (HTML-ul paginilor; randarea propriu-zisă e cea comună, testată la celelalte generatoare).
import { describe, it, expect } from 'vitest'
import { paginiTabelHtml, genereazaPdfTabelSudori } from './ctcTabelSudoriPdf.js'
import { CONFIG_SUDORI } from './ctcTabelSudori.js'

const randuri = (n) => Array.from({ length: n }, (_, i) => ({ nr: i + 1, nume: `SUDOR ${i + 1}`, autorizatie: `AUT-${i + 1} (111)`, poanson: `P${i + 1}` }))

describe('macheta', () => {
  it('o pagină: antetul cu obiectivul din carte, titlul, capul de tabel cu cele 4 coloane, rubrica RTS goală dacă nu s-a scris nume', () => {
    const [p] = paginiTabelHtml({ randuri: randuri(3) }, { obiectiv: 'Obiectiv test' })
    expect(p).toContain('OBIECTIVUL:</b> „Obiectiv test”')
    expect(p).toContain('TABEL CU SUDORII AUTORIZAȚI')
    for (const c of ['Nr. crt.', 'Nume și prenume', 'Autorizație', 'Poanson']) expect(p).toContain(c)
    expect(p).toContain('data-rts="1"')
    expect(p).toMatch(/<div data-nume="1"[^>]*><\/div>/)
    expect(p.match(/data-rand=/g)).toHaveLength(3)
  })
  it('fără nume implicite: doar numele RTS scris în fereastră; textul e escapat', () => {
    const [p] = paginiTabelHtml({ randuri: [{ nr: 1, nume: 'A <b>', autorizatie: '-', poanson: 'P1' }] }, { obiectiv: null, rts: '  ING  TEST ' })
    expect(p).toContain('ING TEST')
    expect(p).toContain('A &lt;b&gt;')
    expect(p).toContain('<b>OBIECTIVUL:</b> </div>')   // fără obiectiv în carte: rubrica rămâne goală, nimic inventat
  })
  it('45 de rânduri: două pagini, capul de tabel repetat, titlul doar pe prima, RTS doar pe ultima, numerotarea continuă', () => {
    const p = paginiTabelHtml({ randuri: randuri(45) }, { obiectiv: 'O' })
    expect(p).toHaveLength(2)
    for (const x of p) expect(x.match(/<thead>/g)).toHaveLength(1)
    expect(p[0]).toContain('TABEL CU SUDORII AUTORIZAȚI'); expect(p[1]).not.toContain('TABEL CU SUDORII AUTORIZAȚI')
    expect(p[0]).not.toContain('data-rts'); expect(p[1]).toContain('data-rts')
    expect(p[1]).toContain(`data-rand="${CONFIG_SUDORI.randuriPrimaPagina + 1}"`)
    expect(p[0]).toContain('pag. 1 / 2')
  })
  it('tabel gol = eroare (nu un PDF gol)', async () => {
    await expect(genereazaPdfTabelSudori({ tabel: { gol: true, randuri: [] }, ctx: {} })).rejects.toThrow(/niciun sudor/)
  })
})
