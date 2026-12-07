import { describe, it, expect } from 'vitest'
import { citesteWorkbook, cantitate, verificaIesire, main } from './citeste.mjs'
import { fixture, roundtrip } from './fixture.mjs'
import { propuneri, catalogS4, tabelCsv, tabelMd, MARCAJ } from './propuneri.mjs'
const sheet = wb => wb.Sheets['Baza Date']

describe('citire Excel J0 prin XLSX real, cu date sintetice', () => {
  it('păstrează fiecare celulă, semnul, UM, stadiul și proveniența; nu adună codurile repetate', () => {
    const r = citesteWorkbook(roundtrip(fixture()))
    expect(r.complet).toBe(true)
    expect(r.inregistrari.map(x => [x.zi, x.cantitate, x.sursa.celula])).toEqual([
      ['2025-05-05', 2.25, 'T26'], ['2025-05-06', -0.5, 'U26'], ['2025-05-06', 3.75, 'U27'],
    ])
    expect(r.inregistrari[0]).toMatchObject({ unitate: 'HM.', tronson: '99 TRONSON FICTIV', stadiu: '9.9.9/1 Firul conductei',
      km_de_la: null, km_pana_la: null, zi_confirmata: false, sursa: { fisier: 'sintetic.xlsx', foaie: 'Baza Date', rand: 26, coloana: 'T' } })
    expect(r.numaratori).toMatchObject({ celule_matrice: 10, celule_goale: 6, celule_ignorate: 1, inregistrari: 3,
      articole_randuri: 2, articole_coduri_distincte: 1, zile_cu_cantitati: 2, tronsoane_obiecte: 1, stadii: 1, reconciliere: true })
    expect(r.ignorate[0]).toMatchObject({ motiv: 'zero_explicit', sursa: { celula: 'T27' } })
  })
  it.each([
    [{ t: 's', v: '1,234' }, 'separator_ambiguu'], [{ t: 's', v: '1000 m' }, 'text_cantitate_invalid'],
    [{ t: 's', v: '10\n20' }, 'text_cantitate_invalid'], [{ t: 's', v: '2%' }, 'text_cantitate_invalid'],
    [{ t: 'b', v: true }, 'tip_cantitate_necunoscut'], [{ t: 'e', v: 7 }, 'eroare_excel'],
    [{ t: 'n', f: '1+1', v: 2 }, 'formula_necalculata_local'], [{ t: 'n', f: '1+1' }, 'formula_necalculata_local'],
    [{ t: 'n', v: NaN }, 'tip_cantitate_necunoscut'],
  ])('marchează explicit celula incertă %j', (cell, motiv) => {
    const wb = fixture(); sheet(wb).T26 = cell
    const r = citesteWorkbook(wb)
    expect(r.complet).toBe(false)
    expect(r.de_verificat).toContainEqual({ stare: 'de verificat', motiv, sursa: { fisier: 'sintetic.xlsx', foaie: 'Baza Date', rand: 26, coloana: 'T', celula: 'T26' } })
    expect(r.numaratori.reconciliere).toBe(true)
  })
  it('folosește helperul existent numai după validarea tokenului complet', () => {
    expect(cantitate({ t: 's', v: '-12,25' })).toEqual({ valoare: -12.25 })
    expect(cantitate({ t: 's', v: '12.25' })).toEqual({ valoare: 12.25 })
    expect(cantitate({ t: 's', v: '1.234,56' }).motiv).toBe('text_cantitate_invalid')
  })
  it('nu atribuie o zi pe baza poziției coloanei; duplicatele sunt incerte pe ambele coloane', () => {
    const wb = fixture(); sheet(wb).U21.v = 45782
    const r = citesteWorkbook(wb)
    expect(r.inregistrari).toHaveLength(0)
    expect(r.de_verificat.filter(x => x.motiv === 'zi_duplicata')).toHaveLength(2)
    expect(r.numaratori.reconciliere).toBe(true)
  })
  it('nu deduce o dată lipsă din vecine și marchează cache-ul formulelor de antet', () => {
    const wb = fixture(); delete sheet(wb).T21; sheet(wb).U21.f = 'T21+1'
    const r = citesteWorkbook(wb)
    expect(r.complet).toBe(false)
    expect(r.inregistrari.every(x => x.zi === '2025-05-06')).toBe(true)
    expect(r.avertismente).toContainEqual({ motiv: 'date_din_cache_excel_neactualizat_local', numar: 1 })
  })
  it('respectă sistemul de date 1904 fără fus orar local și refuză data Excel fictivă', () => {
    const wb = fixture(); wb.Workbook = { WBProps: { date1904: true } }
    expect(citesteWorkbook(wb).inregistrari[0].zi).toBe('2029-05-06')
    sheet(wb).T21.v = 60; delete wb.Workbook
    expect(citesteWorkbook(wb).de_verificat.some(x => x.motiv === 'antet_zi_invalid')).toBe(true)
  })
  it('nu pierde UM necunoscută, rând slab la EOF sau cantitate în afara unui articol', () => {
    const wb = fixture(); sheet(wb).D26.v = 'GALON'; sheet(wb).B28 = { t: 's', v: 'STADIU NOU ILIZIBIL' }; sheet(wb).T28 = { t: 'n', v: 8 }
    const r = citesteWorkbook(wb)
    expect(r.complet).toBe(false)
    expect(r.de_verificat.map(x => x.motiv)).toEqual(expect.arrayContaining(['unitate_necunoscuta', 'rand_nerecunoscut_context_resetat', 'cantitate_pe_rand_nerecunoscut']))
    expect(r.numaratori.reconciliere).toBe(true)
  })
  it('nu propagă tronsonul precedent peste un obiect gol', () => {
    const wb = fixture(); sheet(wb).C24.v = ''
    const r = citesteWorkbook(wb)
    expect(r.inregistrari).toHaveLength(0)
    expect(r.complet).toBe(false)
  })
  it('antet schimbat, foaie lipsă și dimensiune trunchiată sunt refuzate', () => {
    expect(() => citesteWorkbook({ Sheets: {} })).toThrow(/Lipsește/)
    const wb = fixture(); sheet(wb).D22.v = 'PREȚ'
    expect(() => citesteWorkbook(wb)).toThrow(/Antet/)
    sheet(wb)['!ref'] = 'A1:D5'
    expect(() => citesteWorkbook(wb)).toThrow(/Dimensiune/)
  })
  it('refuză celulele omise din !ref și nu completează antete fuzionate', () => {
    const wb = fixture(); sheet(wb).V26 = { t: 'n', v: 4 }
    expect(() => citesteWorkbook(wb)).toThrow(/trunchiat/)
    delete sheet(wb).V26
    sheet(wb)['!merges'] = [{ s: { r: 20, c: 19 }, e: { r: 20, c: 20 } }]
    const r = citesteWorkbook(wb)
    expect(r.inregistrari).toHaveLength(0)
    expect(r.de_verificat.some(x => x.motiv === 'antet_zi_fuzionat')).toBe(true)
  })
  it('cantitățile fuzionate rămân incerte, fără distribuire inventată', () => {
    const wb = fixture(); sheet(wb)['!merges'] = [{ s: { r: 25, c: 19 }, e: { r: 25, c: 20 } }]
    const r = citesteWorkbook(wb)
    expect(r.inregistrari.map(x => x.sursa.celula)).toEqual(['U27'])
    expect(r.numaratori.reconciliere).toBe(true)
  })
  it('acceptă coduri numerice și sufixe complete; note F3 separate sunt raportate, UM monetară nu este cantitate fizică', () => {
    const wb = fixture(); sheet(wb).C24 = { t: 'n', v: 99 }; sheet(wb).B26 = { t: 'n', v: 1234567 }
    sheet(wb).B27.v = 'ABC123    [ 2]'; sheet(wb).C28 = { t: 's', v: 'Explicație sintetică a articolului' }
    let r = citesteWorkbook(roundtrip(wb))
    expect(r.articole.map(x => x.articol)).toEqual(['1234567', 'ABC123    [ 2]'])
    expect(r.inregistrari.every(x => x.tronson === '99')).toBe(true)
    expect(r.de_verificat.map(x => x.motiv)).toContain('nota_articol_neimportata')
    sheet(wb).D26.v = 'LEI.'; r = citesteWorkbook(wb)
    expect(r.inregistrari.map(x => x.sursa.celula)).toEqual(['U27'])
  })
  it('numărul formatat procent sau monedă nu este cantitate fizică (roundtrip XLSX real)', () => {
    const wb = fixture(); sheet(wb).T26 = { t: 'n', v: 0.02, z: '0%' }; sheet(wb).U27 = { t: 'n', v: 3.75, z: '#,##0.00 "lei"' }
    sheet(wb).U26 = { t: 'n', v: -0.5, z: '[$-418]0.00' }
    const r = citesteWorkbook(roundtrip(wb))
    expect(r.complet).toBe(false)
    expect(r.inregistrari.map(x => x.sursa.celula)).toEqual(['U26'])
    expect(r.de_verificat).toContainEqual({ stare: 'de verificat', motiv: 'format_procent', sursa: { fisier: 'sintetic.xlsx', foaie: 'Baza Date', rand: 26, coloana: 'T', celula: 'T26' } })
    expect(r.de_verificat).toContainEqual(expect.objectContaining({ motiv: 'format_moneda', sursa: expect.objectContaining({ celula: 'U27' }) }))
    expect(r.numaratori.reconciliere).toBe(true)
  })
  it('valoarea ascunsă sub o fuziune în B/C/D face rândul de verificat (roundtrip XLSX real)', () => {
    const wb = fixture(); sheet(wb)['!merges'] = [{ s: { r: 25, c: 1 }, e: { r: 26, c: 1 } }]
    const r = citesteWorkbook(roundtrip(wb))
    expect(r.complet).toBe(false)
    expect(r.articole.map(x => x.sursa.celula)).toEqual(['B26'])
    expect(r.inregistrari.map(x => x.sursa.celula)).toEqual(['T26', 'U26'])
    expect(r.de_verificat).toContainEqual({ stare: 'de verificat', motiv: 'metadata_in_fuziune', sursa: { fisier: 'sintetic.xlsx', foaie: 'Baza Date', rand: 27, coloana: 'B', celula: 'B27' } })
    expect(r.de_verificat).toContainEqual(expect.objectContaining({ motiv: 'metadata_in_fuziune', sursa: expect.objectContaining({ celula: 'U27' }) }))
    expect(r.numaratori.reconciliere).toBe(true)
  })
  it('antet metadata calculat nu este tratat drept dovadă', () => {
    const wb = fixture(); sheet(wb).D22.f = '"U.M."'
    expect(() => citesteWorkbook(wb)).toThrow(/Antet/)
  })
  it('zero cantități nu este o dovadă de completitudine', () => {
    const wb = fixture(); for (const addr of ['T26', 'U26', 'U27']) delete sheet(wb)[addr]
    expect(citesteWorkbook(wb).complet).toBe(false)
  })
})

describe('propunere S4 cu confirmare umană', () => {
  const a = (cod, stadiu = '9.9/1 Firul conductei') => ({ articol: cod, stadiu, unitate: 'HM.', denumire: 'Sintetic', tronson: 'TEST', sursa: { rand: 26, foaie: 'Baza Date', celula: 'B26' } })
  it('aceeași lansare are fază diferită la fir și subtraversare; catalogul rămâne sursa codurilor', () => {
    const rows = propuneri([a('GA04J1'), a('GA04J1', '9.9/2 Subtraversare obiect fictiv')])
    expect(rows.map(x => [x.faza, x.loc_cerut])).toEqual([['LANSARE', 'km de la-la'], ['SUBTR_MONTAJ', 'subtraversare']])
    expect(() => propuneri([a('GA04J1')], new Set(['SANT']))).toThrow(/lipsește/)
    expect(() => catalogS4('date fără tabel')).toThrow(/nerecunoscut/)
    expect(rows.every(x => x.marcaj === MARCAJ)).toBe(true)
  })
  it('nu confundă controlul, izolarea și curățarea; tubul are obiect separat', () => {
    const rows = propuneri([a('M1L05I1'), a('IZMTT'), a('GA09C1', '9.9/2 Subtraversare fictivă'), a('IZMTT', '9.9/2 Subtraversare fictivă')])
    expect(rows.map(x => x.faza)).toEqual(['', 'IZOLARE_SUDURI', 'SUBTR_MONTAJ_TUB', ''])
    expect(rows[2].obiect).toBe('tub_protectie')
    expect(rows[3].stare).toBe('de verificat')
  })
  it('articole nemapate sau context necunoscut rămân necunoscute; transportul e fără PV propus', () => {
    const rows = propuneri([a('GA04J100'), a('GA04J1', 'text necunoscut'), a('TRA03A01')])
    expect(rows.map(x => x.stare)).toEqual(['de verificat', 'de verificat', 'propus'])
    expect(rows[2].loc_cerut).toBe('nimic')
  })
  it('păstrează toate rândurile inclusiv cele fără cantitate; escapează conținutul extern', () => {
    const rows = propuneri(citesteWorkbook(fixture()).articole)
    expect(rows).toHaveLength(2)
    rows[0].denumire = '=1+1\n<script>|"'
    expect(tabelCsv(rows)).toContain('"\'=1+1')
    expect(tabelCsv(rows)).toContain('""')
    expect(tabelMd(rows)).toContain('&lt;script&gt;&#124;')
  })
})

describe('CLI local', () => {
  it('refuză ieșirea în repo sau pe NAS înainte să citească sursa', () => {
    for (const dir of ['.', 'scripts', '\\\\server\\partaj', '//server/partaj', 'Y:/out', 'Z:/out', 'G:/out', 'X:/out']) expect(() => verificaIesire(dir)).toThrow()
    expect(() => main(['inexistent.xlsx', '--iesire', '.'])).toThrow(/repo/)
    expect(() => main(['inexistent.xlsx', '--altceva'])).toThrow(/Utilizare/)
  })
})
