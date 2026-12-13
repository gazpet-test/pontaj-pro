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
    expect(p[1]).toContain(`data-rand="${CONFIG_SUDORI.liniiPrimaPagina + 1}"`)
    expect(p[0]).toContain('pag. 1 / 2')
  })
  it('randarea găsește o pagină care nu încape: se reface împărțirea cu pagini mai mici (tabelul continuă, nu se taie)', async () => {
    const vazute = []
    const randeaza = async (pagini) => {
      vazute.push(pagini.length)
      if (pagini.some(x => (x.match(/data-rand=/g) || []).length > 8)) throw new Error('PV-ul 1 nu încape pe o pagină A4.')
      return { blob: { size: 1 }, pagini: pagini.length }
    }
    const r = await genereazaPdfTabelSudori({ tabel: { randuri: randuri(40) }, ctx: {}, randeaza })
    expect(vazute.length).toBeGreaterThan(1)
    expect(r.pagini).toBe(vazute.at(-1))
    expect(r.pagini).toBeGreaterThan(2)
  })
  it('o eroare care nu e „nu încape” nu se reîncearcă; un rând care nu încape nici singur = eroare explicită', async () => {
    await expect(genereazaPdfTabelSudori({ tabel: { randuri: randuri(3) }, ctx: {}, randeaza: async () => { throw new Error('canvas') } })).rejects.toThrow('canvas')
    await expect(genereazaPdfTabelSudori({ tabel: { randuri: randuri(3) }, ctx: {}, randeaza: async () => { throw new Error('PV-ul 1 nu încape pe o pagină A4.') } }))
      .rejects.toThrow(/nu încape nici singur/)
  })
  it('tabel gol = eroare (nu un PDF gol)', async () => {
    await expect(genereazaPdfTabelSudori({ tabel: { gol: true, randuri: [] }, ctx: {} })).rejects.toThrow(/niciun sudor/)
  })
})
