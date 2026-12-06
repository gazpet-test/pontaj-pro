// Parserul v1 al exportului WinMentor Expert (supabase/functions/_shared/wmeAnalizaDescriptiva.mjs), pe workbook-uri SINTETICE construite cu xlsx-js-style
// (aceeași structură SheetJS ca `xlsx` din edge). Valorile așteptate sunt scrise de mână din spec (docs/FINANCIAR/IMPORT_EXPERT_SPEC.md §5, §13), nu din cod.
// Fără date reale: parteneri / persoane sintetice. Cele 3 fișiere originale NU sunt în repo (conțin nume); rularea pe ele se face local (raport).
import { describe, it, expect } from 'vitest'
import * as XLSX_mod from 'xlsx-js-style'
import { parseazaWorkbook, inspecteazaZip, suma, data, nrCrt, persoana, norm, laScalat, dinScalat, loturi, subiectExport, ANTET_1, ANTET_2, PARSER_VERSIUNE, LIMITE } from '../supabase/functions/_shared/wmeAnalizaDescriptiva.mjs'

const XLSX = XLSX_mod.default ?? XLSX_mod
const SHA = 'a'.repeat(64)
const ANTET = [[...ANTET_1], [...ANTET_2]]
// un rând de detaliu sintetic: [nr, doc nr, data, partener, articol, gestiune, contract, venit, chelt, tronson, cont, personal]
const R = (nr, extra = {}) => Object.assign([nr, 'F' + nr, '0' + ((nr % 9) + 1) + '.10.2026', 'FURNIZOR ' + nr, 'ARTICOL', 'GESTIUNE', 'ORSOVA', null, 100, null, '628', null], extra)
function wbDin(aoa, { foi = [], ascunse = {}, cellStyles = true } = {}) {
  const ws = XLSX.utils.aoa_to_sheet(aoa, { cellDates: false })
  if (ascunse.rows) ws['!rows'] = ascunse.rows
  if (ascunse.cols) ws['!cols'] = ascunse.cols
  if (ascunse.formule) for (const [ref, f] of ascunse.formule) ws[ref] = { t: 'n', v: 1, f }
  const wb = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(wb, ws, 'Sheet1')
  for (const f of foi) XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(f.aoa || [['x']]), f.nume)
  if (foi.length) wb.Workbook = { Sheets: [{ Hidden: 0 }, ...foi.map(f => ({ Hidden: f.hidden ? 1 : 0 }))] }
  // prin fișier: ca în edge (octeți → SheetJS cu cellStyles / cellNF)
  const buf = XLSX.write(wb, { type: 'array', bookType: 'xlsx' })
  return { bytes: new Uint8Array(buf), wb: XLSX.read(buf, { type: 'array', cellStyles, cellNF: true }) }
}
const parseaza = (aoa, o) => parseazaWorkbook(wbDin(aoa, o).wb, { sha256: SHA })

describe('conversii stricte (§5.3)', () => {
  it('sume: număr, text EN, text RO, zero, negativ, gol', () => {
    expect(suma(1234.56)).toEqual({ scalat: 12345600n, text: '1234.5600' })
    expect(suma('1234.56').text).toBe('1234.5600')
    expect(suma('1.234,56').text).toBe('1234.5600')
    expect(suma('-39114,89').text).toBe('-39114.8900')
    expect(suma(0).text).toBe('0.0000')
    expect(suma(-0.001).text).toBe('-0.0010')
    expect(suma(null)).toBeNull(); expect(suma('')).toBeNull(); expect(suma('  ')).toBeNull()
  })
  it('sume refuzate: ambiguu, 5 zecimale, 13 cifre, text liber, NaN, infinit', () => {
    expect(suma('1.234').eroare).toMatch(/ambigua/)
    expect(suma(1.12345).eroare).toMatch(/4 zecimale/)
    expect(suma('1234567890123').eroare).toMatch(/12 cifre/)
    expect(suma('#VALUE!').eroare).toMatch(/neconvertibila/)
    expect(suma('12 lei').eroare).toMatch(/neconvertibila/)
    expect(suma(NaN).eroare).toMatch(/finit/); expect(suma(Infinity).eroare).toMatch(/finit/)
  })
  it('aritmetica scalată e exactă (3 zecimale din iulie, 4 zecimale maxim)', () => {
    expect(dinScalat(laScalat('6567399.405') + laScalat('0.0005'))).toBe('6567399.4055')
    expect(laScalat('1.12345')).toBeNull(); expect(laScalat('1234567890123')).toBeNull()
  })
  it('date: DD.MM.YYYY validat calendaristic, serial Excel 1900, refuzuri', () => {
    expect(data('15.06.2026')).toEqual({ iso: '2026-06-15' })
    expect(data('29.02.2024')).toEqual({ iso: '2024-02-29' })
    expect(data('31.02.2026').eroare).toMatch(/necalendaristica/)
    expect(data('2026-07-03').eroare).toMatch(/DD\.MM\.YYYY/)
    expect(data(46204)).toEqual({ iso: '2026-07-01' })   // serialul Excel al zilei 01.07.2026
    expect(data(60).eroare).toMatch(/serial/)             // „29.02.1900” inexistent → refuz
    expect(data(100).eroare).toMatch(/1990-2100/)         // serial din 1900: în afara intervalului plauzibil
    expect(data(0).eroare).toMatch(/serial/); expect(data(1.5).eroare).toMatch(/serial/)
    expect(data(null)).toBeNull()
  })
  it('nr_crt, persoană, normalizare', () => {
    expect(nrCrt(12)).toBe(12); expect(nrCrt('12')).toBe(12); expect(nrCrt('12.0')).toBe(12)
    expect(nrCrt(0)).toBeNull(); expect(nrCrt(1.5)).toBeNull(); expect(nrCrt('Total')).toBeNull(); expect(nrCrt(null)).toBeNull()
    expect(persoana('... ...')).toBeNull(); expect(persoana('.')).toBeNull(); expect(persoana(' ION  POP ')).toBe('ION POP'); expect(persoana(null)).toBeNull()
    expect(norm(' a  b  c ')).toBe('a b c'); expect(norm('')).toBeNull(); expect(norm(5)).toBe('5')
  })
})

describe('parserul v1 pe fișiere sintetice (§5.1, §5.2, §5.4)', () => {
  it('fișier bun: linii, manifest, avertismente (fără total general, goluri nr_crt, sume goale)', () => {
    const r = parseaza([...ANTET, R(1, { 7: 10.5, 8: null }), R(2, { 10: 303 }), R(4, { 7: null, 8: null }), R(5, { 3: null, 10: '625', 11: 'PERSOANA DE PROBA' }), [], R(6, { 8: '1.234,56' })])
    expect(r.ok).toBe(true)
    expect(r.linii.length).toBe(5)
    expect(r.manifest).toMatchObject({ parser_versiune: PARSER_VERSIUNE, sha256_fisier: SHA, foi: 1, foi_vizibile: 1, formule: 0, ascunse: 0, total_general: null, nr_linii: 5,
      randuri: { antet: 2, detaliu: 5, subtotal: 0, total_general: 0, gol: 1, necunoscut: 0 }, suma_venit: '10.5000', suma_chelt: '1434.5600' })
    expect(r.linii[0]).toMatchObject({ rand_fizic: 3, nr_crt: 1, document_nr: 'F1', document_data: '2026-10-02', venit: '10.5000', cheltuiala: null, cont: '628', persoana_nume: null })
    expect(r.linii[1].cont).toBe('303')                      // cont numeric → text
    expect(r.linii[2]).toMatchObject({ venit: null, cheltuiala: null })
    expect(r.linii[3]).toMatchObject({ partener: null, cont: '625', persoana_nume: 'PERSOANA DE PROBA' })
    expect(r.linii[4]).toMatchObject({ rand_fizic: 8, nr_crt: 6, cheltuiala: '1234.5600' })
    expect(r.avertismente.map(a => a.cod).sort()).toEqual(['fara_total_general', 'goluri_nr_crt', 'sume_goale'])
    expect(r.avertismente.find(a => a.cod === 'goluri_nr_crt').nr).toBe(1)
  })
  it('subtotaluri, celule îmbinate-stil (B..G goale) și total general corect (iulie)', () => {
    const r = parseaza([...ANTET, R(1, { 8: 100 }), ['Total 02.10.2026', null, null, null, null, null, null, 0, 100], R(2, { 8: 200.005 }), ['T O T A L   G E N E R A L', null, null, null, null, null, null, 0, 300.005]])
    expect(r.ok).toBe(true)
    expect(r.manifest.randuri).toEqual({ antet: 2, detaliu: 2, subtotal: 1, total_general: 1, gol: 0, necunoscut: 0 })
    expect(r.manifest.total_general).toEqual({ venit: '0.0000', chelt: '300.0050' })
    expect(r.avertismente.some(a => a.cod === 'fara_total_general')).toBe(false)
  })
  it('total general greșit / repetat → invalid', () => {
    expect(parseaza([...ANTET, R(1, { 8: 100 }), ['TOTAL GENERAL', null, null, null, null, null, null, 0, 101]]).motiv).toMatch(/totalul general din fisier difera/)
    const r = parseaza([...ANTET, R(1, { 8: 100 }), ['TOTAL GENERAL', null, null, null, null, null, null, 0, 100], ['TOTAL GENERAL', null, null, null, null, null, null, 0, 100]])
    expect(r.ok).toBe(false); expect(r.motiv).toMatch(/repetat/)
  })
  it('antet diferit (coloană mutată / lipsă / în plus / „Inca”+„drare” schimbate) → invalid cu semnătura găsită', () => {
    const a1 = [...ANTET_1]; a1[6] = '.Contract'
    const r = parseaza([a1, [...ANTET_2], R(1)])
    expect(r.ok).toBe(false); expect(r.motiv).toMatch(/antetul difera/); expect(r.detalii.antet_1[6]).toBe('.Contract')
    expect(parseaza([[...ANTET_1].slice(0, 11), [...ANTET_2].slice(0, 11), R(1).slice(0, 11)]).motiv).toMatch(/antetul difera/)
    expect(parseaza([[...ANTET_1, 'Extra'], [...ANTET_2, ''], [...R(1), 'x']]).motiv).toMatch(/afara coloanelor A-L/)
    const a1b = [...ANTET_1]; a1b[7] = 'Incasare'; a1b[8] = ''
    expect(parseaza([a1b, [...ANTET_2], R(1)]).motiv).toMatch(/antetul difera/)
  })
  it('B1 „Document” (celula îmbinată desfăcută) e acceptat; B1 cu altceva nu', () => {
    const a1 = [...ANTET_1]; a1[1] = 'Document'
    expect(parseaza([a1, [...ANTET_2], R(1)]).ok).toBe(true)
    a1[1] = 'Nr'
    expect(parseaza([a1, [...ANTET_2], R(1)]).ok).toBe(false)
  })
  it('rând necunoscut, nr_crt repetat, dată lipsă / invalidă, cont lipsă, venit și cheltuială nenule → invalid cu rândul', () => {
    expect(parseaza([...ANTET, R(1), ['Observatii', 'x']])).toMatchObject({ ok: false, motiv: 'rand necunoscut la 4', detalii: { rand: 4 } })
    expect(parseaza([...ANTET, R(1), R(1)]).motiv).toMatch(/nr_crt repetat \(1\) la randul 4/)
    expect(parseaza([...ANTET, R(1, { 2: null })]).motiv).toMatch(/fara data la randul 3/)
    expect(parseaza([...ANTET, R(1, { 2: '31.02.2026' })]).motiv).toMatch(/necalendaristica/)
    expect(parseaza([...ANTET, R(1, { 10: null })]).motiv).toMatch(/cont lipsa/)
    expect(parseaza([...ANTET, R(1, { 7: 5, 8: 5 })]).motiv).toMatch(/venit si cheltuiala nenule/)
    expect(parseaza([...ANTET, R(1, { 8: '1.234' })]).motiv).toMatch(/cheltuiala: suma ambigua/)
    expect(parseaza([...ANTET, R(1, { 8: 1.12345 })]).motiv).toMatch(/4 zecimale/)
    expect(parseaza([...ANTET, R(1, { 8: 1234567890123 })]).motiv).toMatch(/12 cifre/)
  })
  it('zero detalii, doar antet → invalid', () => {
    expect(parseaza([...ANTET]).motiv).toMatch(/antet pe 2 randuri \+ detalii/)
    expect(parseaza([...ANTET, []]).motiv).toMatch(/zero randuri de detaliu|antet pe 2 randuri/)
  })
  it('foi ascunse / două foi vizibile / rânduri ascunse / coloane ascunse / formule → invalid (format necunoscut)', () => {
    expect(parseaza([...ANTET, R(1)], { foi: [{ nume: 'Ascuns', hidden: true }] }).motiv).toMatch(/foi ascunse/)
    expect(parseaza([...ANTET, R(1)], { foi: [{ nume: 'Alta', hidden: false }] }).motiv).toMatch(/nu e exact o foaie/)
    expect(parseaza([...ANTET, R(1), R(2)], { ascunse: { rows: [null, null, null, { hidden: true }] } })).toMatchObject({ ok: false, motiv: expect.stringMatching(/randuri ascunse/), detalii: { randuri: [4] } })
    expect(parseaza([...ANTET, R(1)], { ascunse: { cols: [{ hidden: true }] } }).motiv).toMatch(/coloane ascunse/)
    expect(parseaza([...ANTET, R(1)], { ascunse: { formule: [['I3', 'H3*2']] } }).motiv).toMatch(/formule/)
  })
  it('limitele: rânduri, text, celule nevide', () => {
    const multe = [...ANTET]; for (let i = 1; i <= 30; i++) multe.push(R(i))
    expect(parseazaWorkbook(wbDin(multe).wb, { sha256: SHA, limite: { ...LIMITE, randuri: 20 } }).motiv).toMatch(/32 randuri \(cel mult 20\)/)
    expect(parseaza([...ANTET, R(1, { 4: 'x'.repeat(501) })]).motiv).toMatch(/text peste 500/)
    expect(parseazaWorkbook(wbDin([...ANTET, R(1)]).wb, { sha256: SHA, limite: { ...LIMITE, celule_nevide: 10 } }).motiv).toMatch(/celule nevide/)
    expect(parseazaWorkbook(wbDin([...ANTET, R(1)]).wb, { sha256: 'xyz' }).motiv).toMatch(/sha256/)
  })
  it('loturile de ≤ 500', () => {
    const l = loturi(Array.from({ length: 1199 }, (_, i) => i))
    expect(l.map(x => x.length)).toEqual([500, 500, 199])
  })
})

describe('inspecția arhivei (§5.4 P18) — înaintea SheetJS', () => {
  it('xlsx valid: intrări, mărimi; nu-xlsx / gol / prea mare / nu ZIP → refuz', async () => {
    const { bytes } = wbDin([...ANTET, R(1)])
    const z = await inspecteazaZip(bytes)
    expect(z.ok).toBe(true); expect(z.intrari).toBeGreaterThan(3); expect(z.decomprimat).toBeGreaterThan(0); expect(z.comprimat).toBe(bytes.length)
    expect((await inspecteazaZip(new Uint8Array(0))).motiv).toMatch(/gol/)
    expect((await inspecteazaZip(new Uint8Array([1, 2, 3, 4, 5]))).motiv).toMatch(/nu e o arhiva ZIP/)
    expect((await inspecteazaZip(bytes, { ...LIMITE, fisier_comprimat: 100 })).motiv).toMatch(/peste 100 octeti comprimat/)
    expect((await inspecteazaZip(bytes, { ...LIMITE, fisier_decomprimat: 1000 })).motiv).toMatch(/bomba ZIP/)
    expect((await inspecteazaZip('nu octeti')).motiv).toMatch(/sir de octeti/)
  })
  it('un ZIP fără workbook.xml → refuz', async () => {
    // arhivă minimă „stored” cu o singură intrare `a.txt` (antet local + director central + sfârșit), construită de mână
    const nume = new TextEncoder().encode('a.txt'), cont = new TextEncoder().encode('x')
    const le = (n, b) => { const a = new Uint8Array(b); for (let i = 0; i < b; i++) a[i] = (n >>> (8 * i)) & 255; return a }
    const local = [le(0x04034b50, 4), le(20, 2), le(0, 2), le(0, 2), le(0, 2), le(0, 2), le(0x8bb98b93, 4), le(1, 4), le(1, 4), le(nume.length, 2), le(0, 2), nume, cont]
    const central = [le(0x02014b50, 4), le(20, 2), le(20, 2), le(0, 2), le(0, 2), le(0, 2), le(0, 2), le(0x8bb98b93, 4), le(1, 4), le(1, 4), le(nume.length, 2), le(0, 2), le(0, 2), le(0, 2), le(0, 2), le(0, 4), le(0, 4), nume]
    const l = local.reduce((s, x) => s + x.length, 0), c = central.reduce((s, x) => s + x.length, 0)
    const fin = [le(0x06054b50, 4), le(0, 2), le(0, 2), le(1, 2), le(1, 2), le(c, 4), le(l, 4), le(0, 2)]
    const tot = [...local, ...central, ...fin]; const b = new Uint8Array(tot.reduce((s, x) => s + x.length, 0)); let p = 0
    for (const x of tot) { b.set(x, p); p += x.length }
    expect((await inspecteazaZip(b)).motiv).toMatch(/workbook\.xml/)
  })
})

describe('subiectul mailului contabilității', () => {
  it('recunoaște luna, anul și varianta; respinge restul', () => {
    expect(subiectExport('export WinMentor (Analiza Descriptivă) – Octombrie 2026 VARIANTA FINALĂ')).toEqual({ luna: '2026-10-01', varianta: 'final' })
    expect(subiectExport('RE: export winmentor (analiza descriptiva) - august 2026 varianta intermediara')).toEqual({ luna: '2026-08-01', varianta: 'intermediar' })
    expect(subiectExport('export WinMentor (Analiza Descriptivă) – Noiembrie 2026 VARIANTA INTERMEDIARĂ')).toEqual({ luna: '2026-11-01', varianta: 'intermediar' })
    expect(subiectExport('export WinMentor – octombrie 2026 varianta finala')).toBeNull()     // fără „Analiza descriptivă”
    expect(subiectExport('export WinMentor (Analiza Descriptivă) – octombrie 2026')).toBeNull()   // fără variantă
    expect(subiectExport('Fwd: factura octombrie 2026')).toBeNull()
    expect(subiectExport(null)).toBeNull(); expect(subiectExport('')).toBeNull()
    // gramatica ancorată (Jakarinos mail r1 P1.3): două perioade, două variante, text în plus, prefix străin, subiect prea lung = nerecunoscut (nu se alege „prima potrivire”)
    expect(subiectExport('export WinMentor (Analiza Descriptivă) – OCTOMBRIE 2026 VARIANTA FINALA; corectie NOIEMBRIE 2026 VARIANTA INTERMEDIARA')).toBeNull()
    expect(subiectExport('export WinMentor (Analiza Descriptivă) – OCTOMBRIE 2026 VARIANTA FINALA VARIANTA INTERMEDIARA')).toBeNull()
    expect(subiectExport('export WinMentor (Analiza Descriptivă) – OCTOMBRIE 2026 VARIANTA FINALA (refacut)')).toBeNull()
    expect(subiectExport('URGENT export WinMentor (Analiza Descriptivă) – OCTOMBRIE 2026 VARIANTA FINALA')).toBeNull()
    expect(subiectExport('export WinMentor (Analiza Descriptivă) – OCTOMBRIE 2026 VARIANTA FINALA ' + 'x'.repeat(300))).toBeNull()
    expect(subiectExport('FW: Re: export WinMentor (Analiza Descriptiva) OCTOMBRIE 2026 VARIANTA FINALA')).toEqual({ luna: '2026-10-01', varianta: 'final' })   // prefixe repetate, fără liniuță
  })
})
