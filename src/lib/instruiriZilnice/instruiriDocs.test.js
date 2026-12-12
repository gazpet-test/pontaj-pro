import { describe, it, expect } from 'vitest'
import { esc, imagineSigura, RANDURI_UTILAJE_PE_PAGINA, esteZiLucratoare, formatData, lucreazaCuFoc, numarText, etichetaLoc, grupeazaUtilaje, masuriPermis, paginiPermis, paginiUtilaje, paginiPv, paginiZi, RANDURI_PV_PE_PAGINA, EXECUTANTI_PERMIS_PE_PAGINA } from './instruiriDocs'

const COD = '29-30-TGN-HSE-DOC-00001'
const persoane = n => Array.from({ length: n }, (_, i) => ({ nume: `OM ${i + 1}`, functie: 'MUNCITOR' }))

describe('zile și date', () => {
  it('luni–sâmbătă da, duminică nu', () => {
    expect(esteZiLucratoare('2026-12-14')).toBe(true)    // luni
    expect(esteZiLucratoare('2026-12-18')).toBe(true)    // vineri
    expect(esteZiLucratoare('2026-12-19')).toBe(true)    // sâmbătă ca vinerea
    expect(esteZiLucratoare('2026-12-20')).toBe(false)   // duminică
  })
  it('format dd.mm.yyyy, fără salt de fus', () => {
    expect(formatData('2026-01-05')).toBe('05.01.2026')
    expect(formatData(new Date(2026, 8, 23, 12))).toBe('23.09.2026')
  })
  it('un instant se citește în Europe/Bucharest, oriunde ar rula codul (inclusiv la trecerea DST)', () => {
    expect(formatData(new Date('2026-03-28T22:30:00Z'))).toBe('29.03.2026')   // 00:30 în România
    expect(esteZiLucratoare(new Date('2026-03-28T22:30:00Z'))).toBe(false)    // 29.03.2026 = duminică
    expect(formatData(new Date('2026-10-24T21:30:00Z'))).toBe('25.10.2026')   // seara de dinaintea trecerii la ora de iarnă
  })
  it('data invalidă = eroare, nu „zi lucrătoare”', () => {
    for (const d of ['', null, undefined, 'abc', '2026-13-01', '2026-02-30', new Date('x'), '2026-03-29junk', '2026-03-29T23:30:00Z', ' 2026-03-29', '2026-03-29\n', 20260329, ['2026-03-29']]) {
      expect(() => esteZiLucratoare(d)).toThrow(/Data invalidă/)
      expect(() => formatData(d)).toThrow(/Data invalidă/)
    }
  })
})

describe('meserii cu foc și numere', () => {
  it('sudor / lăcătuș / izolator folosesc arzător; muncitorul nu', () => {
    for (const m of ['sudor', 'SUDOR', 'lacatus_mecanic', 'Lăcătuș', 'muncitor_izolator', 'IZOLATOR']) expect(lucreazaCuFoc(m)).toBe(true)
    for (const m of ['muncitor', 'sofer', 'deservent_utilaje', '', null]) expect(lucreazaCuFoc(m)).toBe(false)
    for (const m of ['sudor_neautorizat', 'sudorul', 'izolatori', 'lacatus_mecanic_auto', 'ajutor sudor']) expect(lucreazaCuFoc(m)).toBe(false)   // fără potrivire pe prefix
    expect(lucreazaCuFoc('  sudor  ')).toBe(true)
    expect(lucreazaCuFoc('muncitor izolator')).toBe(true)
  })
  it('numărul PV poartă litera echipei, permisul nu, utilajele nu au număr', () => {
    expect(numarText('pv_instruire', 85, 'C')).toBe('85C')
    expect(numarText('pv_instruire', 85)).toBe('85')
    expect(numarText('permis_foc', 86, 'C')).toBe('86')
    expect(numarText('utilaje', null)).toBe('')
    expect(etichetaLoc('T1', 'A')).toBe('T1 A')
    expect(etichetaLoc('OS')).toBe('OS')
  })
})

describe('lista de echipamente', () => {
  it('cantitate invalidă = eroare (nu se ghicește)', () => {
    for (const buc of [0, -1, 1.5, '2', 'x', NaN]) expect(() => grupeazaUtilaje([{ tip: 'Excavator', buc }])).toThrow(/Cantitate invalidă/)
  })
  it('paginează după rânduri; responsabilul doar pe ultima pagină', () => {
    const multe = Array.from({ length: RANDURI_UTILAJE_PE_PAGINA + 3 }, (_, i) => ({ tip: `Tip ${String(i).padStart(2, '0')}` }))
    const p = paginiUtilaje({ cod: COD, data: '2026-12-14', responsabil: 'R', utilaje: multe })
    expect(p).toHaveLength(2)
    expect(p[0]).not.toContain('Responsabil')
    expect(p[1]).toContain('Responsabil')
    expect((p[0].match(/<tr><td/g) || []).length).toBe(RANDURI_UTILAJE_PE_PAGINA)
  })
  it('grupează pe tip, însumează bucățile, păstrează ordinea din model', () => {
    const g = grupeazaUtilaje([{ tip: 'Autocamion', buc: 2 }, { tip: 'excavator' }, { tip: 'Excavator', buc: 3 }, { tip: 'Macara', buc: 1 }, { tip: 'Zzz special', buc: 1 }, { tip: '  ' }])
    expect(g.map(x => [x.tip, x.buc])).toEqual([['excavator', 4], ['Macara', 1], ['Autocamion', 2], ['Zzz special', 1]])
  })
})

describe('permis de lucru cu foc', () => {
  const ctx = { cod: COD, data: '2026-12-14', loc: 'T1', numarText: '86', eliberatLa: 'IOAN SORIN', ajutatDe: 'DUMITRESCU MARIUS', emitent: 'IOAN SORIN',
    sefSector: 'DUMITRESCU MARIUS', supraveghetor: 'JENO TITI', controlMasuri: 'IOAN SORIN', isu: 'ISU DR.TR.SEVERIN', executanti: [{ nume: 'A SUDOR' }, { nume: 'B SUDOR' }] }
  it('cele 15 măsuri, cu rolurile puse unde le cere modelul', () => {
    const m = masuriPermis(ctx)
    expect(m).toHaveLength(15)
    expect(m[8]).toContain('dl. JENO TITI')           // 9. supravegherea
    expect(m[10]).toContain('dl IOAN SORIN')          // 11. controlul măsurilor = șeful de șantier
    expect(m[11]).toContain('dl. JENO TITI')          // 12. supravegherea lucrărilor cu foc
    expect(m[12]).toContain('ISU DR.TR.SEVERIN')      // 13. ISU al proiectului
    expect(m[1]).toContain('……')                      // rubricile cu puncte rămân necompletate
    expect(m[6]).toContain('Stingatoare P6-6bc')
  })
  it('o pagină, antet, număr, dată, loc, executanți, cod în subsol', () => {
    const p = paginiPermis(ctx)
    expect(p).toHaveLength(1)
    expect(p[0]).toContain('PERMIS DE LUCRU CU FOC')
    expect(p[0]).toContain('Nr. <b>86</b> din <b>14.12.2026</b>')
    expect(p[0]).toContain('<b>T1</b>')
    expect(p[0]).toContain('1. A SUDOR')
    expect(p[0]).toContain(COD)
    expect((p[0].match(/<li>/g) || []).length).toBe(15)
  })
  it('peste 7 executanți: pagini în plus, fără a repeta măsurile', () => {
    const p = paginiPermis({ ...ctx, executanti: Array.from({ length: EXECUTANTI_PERMIS_PE_PAGINA + 1 }, (_, i) => ({ nume: `E${i + 1}` })) })
    expect(p).toHaveLength(2)
    expect(p[1]).not.toContain('<li>')
    expect(p[1]).toContain('8. E8')
  })
  it('rubricile „domnului” / „ajutat de” fără persoană rămân cu linie', () => {
    const p = paginiPermis({ ...ctx, eliberatLa: '', ajutatDe: '' })[0]
    expect(p).toContain('domnului: <b>____________________</b>')
    expect(p).toContain('ajutat de <b>____________________</b>')
  })
  it('numele cu caractere speciale sunt escapate', () => {
    const p = paginiPermis({ ...ctx, supraveghetor: '<img onerror=x>', executanti: [{ nume: 'A&B "x"' }] })[0]
    expect(p).not.toContain('<img onerror')
    expect(p).toContain('A&amp;B &quot;x&quot;')
  })
})

describe('lista de echipamente (pagina)', () => {
  it('titlu, dată, tipuri și bucăți, responsabil, cod', () => {
    const [p] = paginiUtilaje({ cod: COD, data: '2026-12-14', titluProiect: 'COTG Prunișor- Jupa', responsabil: 'IOAN SORIN', utilaje: [{ tip: 'Excavator', buc: 10 }, { tip: 'Macara', buc: 1 }] })
    expect(p).toContain('Listă echipamente utilizate Proiect COTG Prunișor- Jupa')
    expect(p).toContain('14.12.2026')
    expect(p).toContain('>Excavator<')
    expect(p).toContain('IOAN SORIN')
    expect(p).toContain(COD)
  })
})

describe('PV instruire', () => {
  const ctx = { cod: COD, data: '2026-12-14', titluProiect: 'COTG Prunișor – Jupa', numarText: '85C', lot: '1', tronson: 'T1', echipa: 'C', instructor: 'TOMA RAZVAN', persoane: persoane(3) }
  it('antet, număr cu literă, ADMIS și locația doar pe rândurile ocupate', () => {
    const [p] = paginiPv(ctx)
    expect(p).toContain('nr. <b>85C</b> / <b>14.12.2026</b>')
    expect((p.match(/ADMIS/g) || []).length).toBe(3)
    expect((p.match(/>T1 C</g) || []).length).toBe(3)
    expect(p).toContain('TOMA RAZVAN')
    expect(p).toContain(COD)
    expect((p.match(/<tr style="height:22px">/g) || []).length).toBe(RANDURI_PV_PE_PAGINA)
  })
  it('peste 24 de persoane: pagină nouă, numerotarea continuă', () => {
    const p = paginiPv({ ...ctx, persoane: persoane(RANDURI_PV_PE_PAGINA + 2) })
    expect(p).toHaveLength(2)
    expect(p[1]).toContain('>25<')
  })
  it('semnătura: doar data-URL de imagine; URL extern sau altă schemă = ignorat', () => {
    expect(imagineSigura('data:image/png;base64,AAA=')).toBe('data:image/png;base64,AAA=')
    for (const x of ['https://exemplu.ro/s.png', 'http://x/y.png', 'javascript:alert(1)', 'data:text/html;base64,AAA', 'data:image/svg+xml;base64,AAA', 'data:image/png;base64,AA"onerror=x', '', null, 42]) expect(imagineSigura(x)).toBe('')
    const [p] = paginiPv({ ...ctx, persoane: [{ nume: 'A', functie: 'S', semnatura: 'https://exemplu.ro/s.png' }] })
    expect(p).not.toContain('<img ')
    expect(p).not.toContain('exemplu.ro')
  })
  it('semnătura apare doar dacă a fost dată', () => {
    const [p] = paginiPv({ ...ctx, persoane: [{ nume: 'A', functie: 'SUDOR', semnatura: 'data:image/png;base64,AAA=' }, { nume: 'B', functie: 'SUDOR' }] })
    expect((p.match(/<img /g) || []).length).toBe(1)
  })
})

describe('PDF-ul zilei', () => {
  it('ordinea: permis → utilaje → PV; permisul lipsește când nu sunt cu foc', () => {
    const permis = { cod: COD, data: '2026-12-14', loc: 'T1', executanti: [{ nume: 'S' }] }
    const utilaje = { cod: COD, data: '2026-12-14', utilaje: [{ tip: 'Excavator', buc: 1 }] }
    const pv = [{ cod: COD, data: '2026-12-14', tronson: 'T1', persoane: persoane(1) }, { cod: COD, data: '2026-12-14', tronson: 'T2', persoane: persoane(1) }]
    const toate = paginiZi({ permise: [permis], utilaje, pv })
    expect(toate.map(h => h.match(/data-doc="(\w+)"/)[1])).toEqual(['permis_foc', 'utilaje', 'pv_instruire', 'pv_instruire'])
    expect(paginiZi({ permise: [], utilaje, pv }).map(h => h.match(/data-doc="(\w+)"/)[1])).toEqual(['utilaje', 'pv_instruire', 'pv_instruire'])
  })
  it('esc', () => { expect(esc(`<a href="x">'&`)).toBe('&lt;a href=&quot;x&quot;&gt;&#39;&amp;') })
})
