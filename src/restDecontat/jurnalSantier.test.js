// Teste pentru cititorul jurnalului de șantier (jurnalSantier.js) — foaie SINTETICĂ; așteptările sunt numărate de mână în comentarii (L25).
import { describe, it, expect } from 'vitest'
import XLSX from 'xlsx-js-style'
import { citesteJurnalFoaie, parseJurnalSantier, ziDinSerial, cantitateCelula, stadiuDin, decodeAdresa, literaColoana, MOTIV_FORMAT_JURNAL } from './jurnalSantier.js'
import { foaieJurnal, serial, COL } from './jurnalOferta.fixture.js'

const Z = ['2026-03-02', '2026-03-03', '2026-03-04', '2026-03-05']
// stadiul 1: 4 articole (unul cu #VALUE!, unul cu cod numeric, o notă); stadiul 2 cu codul devizului și capitol cu spațiu
const RANDURI = [
  { b: 'Obiect nr. ', c: '3 TRONSON FICTIV 3' },
  { b: 'STADIUL FIZIC :', c: '4.1.3/1 Firul conductei' },
  { b: 'QA01X1    [ 1]', c: 'SAPATURA SINTETICA', d: '100 MC.', e: 12.5, h: 12.5, q: 3, s: 9.5, zile: { [Z[0]]: 1, [Z[1]]: 2 }, saptamana: [1, 2, 0, 0, 0, 0, 0] },
  { b: 'QB02X1', c: 'MONTAJ SINTETIC', d: 'HM.', e: 3, f: 1, g: 0, h: 2, q: 1.5, zile: { [Z[2]]: 1.5 } },
  { c: 'nota sintetica a articolului de deasupra' },
  { b: 'QB02X1', c: 'MONTAJ SINTETIC 2', d: 'HM.', e: 2, h: 2, q: 0, zile: { [Z[3]]: { t: 'e', v: 15, w: '#VALUE!' } } },
  { b: 7000001, c: 'Piesa sintetica', d: 'BUC.', e: 4, h: 5, q: 2, zile: { [Z[1]]: 2 } },
  { b: 'STADIUL FIZIC :', c: ' ZZ0302 4.1.20 /1 Subtraversare sintetica TD1' },
  { b: 'TRZ01', c: 'TRANSPORT SINTETIC', d: 'TONA', e: 20, h: 20, q: 5, zile: { [Z[0]]: 4, [Z[2]]: 0 } },
]

describe('citesteJurnalFoaie — forma bună', () => {
  const r = citesteJurnalFoaie(foaieJurnal({ randuri: RANDURI }), { azi: '2026-03-10' })
  it('antetul găsit (nu presupus): etichetele pe rândul 22, zilele pe 21 din coloana T', () => {
    expect(r.antet).toEqual({ rand_etichete: 22, rand_zile: 21, prima_coloana_zi: 'T', ultima_coloana_zi: 'W', data_raportului: '2026-03-05', referinta_azi: '2026-03-10' })
  })
  it('grupurile: obiectul 3, stadiul cu și fără codul devizului', () => {
    expect(r.grupuri.map(g => [g.obiect_nr, g.deviz_cod, g.capitol, g.stadiu_text, g.articole])).toEqual([
      [3, null, '4.1.3/1', '4.1.3/1 Firul conductei', 4],
      [3, 'ZZ0302', '4.1.20/1', '4.1.20 /1 Subtraversare sintetica TD1', 1],
    ])
  })
  it('articolele: poziția în stadiu, cod fără fază, cod numeric, coloanele fixe', () => {
    expect(r.articole.map(a => [a.pozitie, a.cod, a.faza, a.um, a.cantitate_oferta, a.nr_renuntare, a.ncs, a.revizuit])).toEqual([
      [1, 'QA01X1', 1, '100 MC.', 12.5, null, null, 12.5],
      [2, 'QB02X1', null, 'HM.', 3, 1, 0, 2],
      [3, 'QB02X1', null, 'HM.', 2, null, null, 2],
      [4, '7000001', null, 'BUC.', 4, null, null, 5],
      [1, 'TRZ01', null, 'TONA', 20, null, null, 20],
    ])
    expect(r.articole[1].nota).toBe('nota sintetica a articolului de deasupra')
  })
  it('zilele: doar matricea de la T; copiile săptămânii (J–P) nu se adună; zero sărit', () => {
    expect(r.articole[0].zile.map(z => z.slice(0, 2))).toEqual([[Z[0], 1], [Z[1], 2]])
    expect(r.articole[0].total_zile).toBe(3)
    expect(r.articole[4].zile.map(z => z.slice(0, 2))).toEqual([[Z[0], 4]])
  })
  it('#VALUE! = de verificat pe articol, cu sursa; matricea se reconciliază (7 = 5 cantități + 1 zero + 1 de verificat)', () => {
    expect(r.articole[2].incert).toEqual([{ motiv: 'eroare Excel (#VALUE!)', sursa: 'W29', zi: Z[3] }]) // etichetele pe rândul 22, numerotarea 23, articolele de la 24; RANDURI[5] → 29
    expect(r.numaratori).toMatchObject({ celule_zi: 7, cantitati: 5, zero: 1, de_verificat: 1, viitoare: 0, note: 1, articole: 5, stadii: 2, reconciliere: true })
    expect(r.complet).toBe(false)
  })
  it('controalele pe articol: revizuit ≠ CANT. − NR + NCS, suma zilelor ≠ REALIZAT TOTAL (avertismente)', () => {
    expect(r.avertismente.filter(a => a.tip).map(a => [a.tip, a.motiv.match(/articolul (\S+)/)[1]])).toEqual([
      ['revizuit_diferit', '7000001'], ['realizat_diferit', 'TRZ01'],
    ])
  })
  it('timpul e măsurat', () => { expect(Number.isFinite(r.durata_ms)).toBe(true) })
})

describe('citesteJurnalFoaie — capcanele', () => {
  it('cantitate pe o zi viitoare = semnalată (problemă + lista articolului)', () => {
    const r = citesteJurnalFoaie(foaieJurnal({ randuri: [RANDURI[0], RANDURI[1], { ...RANDURI[2], zile: { [Z[0]]: 1, [Z[3]]: 2 } }] }), { azi: '2026-03-04' })
    expect(r.articole[0].viitoare.map(v => v.slice(0, 2))).toEqual([[Z[3], 2]])
    expect(r.numaratori.viitoare).toBe(1)
    expect(r.probleme.map(p => p.motiv)).toContain(`cantitate pe o zi viitoare (${Z[3]}, după 2026-03-04)`)
  })
  it('fără „azi”: referința e data raportului (avertisment)', () => {
    const r = citesteJurnalFoaie(foaieJurnal({ randuri: RANDURI.slice(0, 3) }))
    expect(r.antet.referinta_azi).toBe('2026-03-05')
    expect(r.avertismente[0].motiv).toMatch(/după data raportului/)
  })
  it('antetul mutat mai jos și zilele din altă coloană: se găsesc', () => {
    const r = citesteJurnalFoaie(foaieJurnal({ L: 30, primaZi: 20, randuri: RANDURI.slice(0, 3) }), { azi: '2026-03-10' })
    expect(r.antet).toMatchObject({ rand_etichete: 31, rand_zile: 30, prima_coloana_zi: 'U' })
    expect(r.articole[0].total_zile).toBe(3)
    expect(r.avertismente.map(a => a.motiv)).toContain('zilele încep în coloana U (de obicei T)')
  })
  it('zeci de mii de rânduri goale (celule goale / formatate) nu se parcurg și nu schimbă rezultatul', () => {
    const extra = {}
    for (let i = 0; i < 60000; i++) extra[`A${200 + i}`] = i % 2 ? { t: 's', v: '' } : { t: 'z' }
    const t0 = Date.now()
    const r = citesteJurnalFoaie(foaieJurnal({ randuri: RANDURI, extra }), { azi: '2026-03-10' })
    expect(Date.now() - t0).toBeLessThan(3000)
    expect(r.numaratori.articole).toBe(5)
    expect(r.numaratori.ultimul_rand).toBeLessThan(200)
  })
  it('ziua dublată în antet: coloanele nu se folosesc, cantitățile din ele sunt de verificat', () => {
    const zile = [Z[0], Z[0], Z[1]]
    const r = citesteJurnalFoaie(foaieJurnal({ zile, randuri: [RANDURI[0], RANDURI[1], { ...RANDURI[2], zile: { 19: 1, 21: 2 } }] }), { azi: '2026-03-10' })
    expect(r.probleme.filter(p => /apare în 2 coloane/.test(p.motiv))).toHaveLength(2)
    expect(r.articole[0].zile.map(z => z.slice(0, 2))).toEqual([[Z[1], 2]])
    expect(r.articole[0].incert.map(x => x.motiv)).toEqual(['cantitate într-o coloană fără zi sigură (T)'])
  })
  it('cantitate pe un rând care nu e articol (rând cu formule goale) = de verificat', () => {
    const r = citesteJurnalFoaie(foaieJurnal({ randuri: [RANDURI[0], RANDURI[1], { h: 0, q: 0, zile: { [Z[0]]: 7 } }] }), { azi: '2026-03-10' })
    expect(r.probleme.map(p => p.motiv)).toContain('cantitate pe un rând care nu e articol')
    expect(r.numaratori).toMatchObject({ cantitati: 0, de_verificat: 1, reconciliere: true })
  })
  it('rând nerecunoscut: articolele de sub el, până la un stadiu nou, nu au context sigur', () => {
    const r = citesteJurnalFoaie(foaieJurnal({ randuri: [RANDURI[0], RANDURI[1], { b: 'TOTAL STADIU', c: 'x' }, RANDURI[2], RANDURI[7], RANDURI[8]] }), { azi: '2026-03-10' })
    expect(r.articole.map(a => [a.cod, a.context_incert])).toEqual([['QA01X1', true], ['TRZ01', false]])
    expect(r.articole[0].zile).toEqual([])
    expect(r.articole[0].incert.map(x => x.motiv)).toEqual(['cantitate pe un articol fără obiect / stadiu sigur', 'cantitate pe un articol fără obiect / stadiu sigur'])
  })
  it('prima zi scrisă ca TEXT în antet (T), următoarele numere-dată: coloana T = problemă, cantitatea ei = de verificat (nu pierdută)', () => {
    // T21 = „02.03.2026” text, U21.. = 03–04.03 numerice; T26 = 5 (articolul QA01X1), U26 = 2
    const zile = [{ t: 's', v: '02.03.2026' }, Z[1], Z[2]]
    const r = citesteJurnalFoaie(foaieJurnal({ zile, randuri: [RANDURI[0], RANDURI[1], { ...RANDURI[2], zile: { 19: 5, [Z[1]]: 2 } }] }), { azi: '2026-03-10' })
    expect(r.antet.prima_coloana_zi).toBe('U')
    expect(r.probleme.map(p => p.motiv)).toContain('coloana T (înaintea primei zile recunoscute): antetul nu e o zi („02.03.2026”) — cantitățile din ea nu pot fi datate')
    expect(r.articole[0].zile.map(z => z.slice(0, 2))).toEqual([[Z[1], 2]])
    expect(r.articole[0].incert.map(x => [x.motiv, x.sursa])).toEqual([['cantitate într-o coloană fără zi sigură (T)', 'T26']])
    expect(r.numaratori).toMatchObject({ cantitati: 1, de_verificat: 1, reconciliere: true })
    expect(r.complet).toBe(false)
  })
  it('coloană după „REST” fără antet, înaintea primei zile, cu cantitate: tot de verificat', () => {
    const r = citesteJurnalFoaie(foaieJurnal({ primaZi: 20, randuri: [RANDURI[0], RANDURI[1], { ...RANDURI[2], zile: { 19: 4, [Z[0]]: 1 } }] }), { azi: '2026-03-10' })
    expect(r.articole[0].zile.map(z => z.slice(0, 2))).toEqual([[Z[0], 1]])
    expect(r.articole[0].incert.map(x => x.motiv)).toEqual(['cantitate într-o coloană fără zi sigură (T)'])
    expect(r.complet).toBe(false)
  })
  it('două rânduri de calendar la fel de lungi, cu zile diferite (martie / aprilie) → refuz, nu alegem unul', () => {
    // rândul 21 (L − 1) = 02–05.03; rândul 20 (L − 2) = 02–05.04 în aceleași coloane T–W
    const aprilie = Object.fromEntries(['2026-04-02', '2026-04-03', '2026-04-04', '2026-04-05'].map((z, i) => [`${COL(19 + i)}20`, { t: 'n', v: serial(z) }]))
    expect(() => citesteJurnalFoaie(foaieJurnal({ randuri: RANDURI, extra: aprilie }), { azi: '2026-03-10' })).toThrow(/calendar ambiguu: rândurile 20 și 21/)
  })
  it('un al doilea rând cu ACELEAȘI zile în aceleași coloane (copie) nu e ambiguu', () => {
    const copie = Object.fromEntries(Z.map((z, i) => [`${COL(19 + i)}20`, { t: 'n', v: serial(z) }]))
    const r = citesteJurnalFoaie(foaieJurnal({ randuri: RANDURI, extra: copie }), { azi: '2026-03-10' })
    expect(r.articole[0].total_zile).toBe(3)
  })
  it('cantitate într-o celulă formatată ca DATĂ (02/03/2026 = 46083) → de verificat, nu 46083', () => {
    const data = { t: 'n', v: serial('2026-03-02'), z: 'dd/mm/yyyy', w: '02/03/2026' }
    const r = citesteJurnalFoaie(foaieJurnal({ randuri: [RANDURI[0], RANDURI[1], { ...RANDURI[2], zile: { [Z[0]]: data, [Z[1]]: 2 } }] }), { azi: '2026-03-10' })
    expect(r.articole[0].zile.map(z => z.slice(0, 2))).toEqual([[Z[1], 2]])
    expect(r.articole[0].incert.map(x => x.motiv)).toEqual(['celulă formatată ca dată („02/03/2026”), nu cantitate'])
    expect(r.complet).toBe(false)
  })
  it('NR / NCS / revizuit necitibile: null + motivul în `necitite` (necunoscut, nu gol)', () => {
    const r = citesteJurnalFoaie(foaieJurnal({ randuri: [RANDURI[0], RANDURI[1], { ...RANDURI[2], f: { t: 'e', v: 15, w: '#VALUE!' }, h: { t: 'n', v: 46083, z: 'd.m.yyyy', w: '2.3.2026' } }] }), { azi: '2026-03-10' })
    expect(r.articole[0]).toMatchObject({ nr_renuntare: null, revizuit: null })
    expect(Object.keys(r.articole[0].necitite)).toEqual(['nr_renuntare', 'revizuit'])
    expect(r.articole[0].necitite.nr_renuntare).toBe('NOTE DE RENUNȚARE: eroare Excel (#VALUE!) (F26)') // RANDURI[0] = 24, [1] = 25, articolul = 26
  })
  it('„Obiect nr. 19” cu numărul în coloana B (formularul de lucrări civile)', () => {
    const r = citesteJurnalFoaie(foaieJurnal({ randuri: [{ b: 'Obiect nr. 19', c: 'Organizare sintetica' }, RANDURI[1], RANDURI[2]] }), { azi: '2026-03-10' })
    expect(r.grupuri[0]).toMatchObject({ obiect_nr: 19, obiect_text: '19 Organizare sintetica' })
  })
})

describe('citesteJurnalFoaie — refuz clar (L18)', () => {
  it('coloana NR nu are eticheta așteptată', () => {
    expect(() => citesteJurnalFoaie(foaieJurnal({ randuri: RANDURI, eticheteStricate: { L: { 5: 'ALTCEVA' } } }))).toThrow(/F22 ≠ „NOTE DE RENUNȚARE”/)
  })
  it('„REST DE REALIZAT” mutat', () => {
    expect(() => citesteJurnalFoaie(foaieJurnal({ randuri: RANDURI, eticheteStricate: { rest: 'ALTCEVA' } }))).toThrow(/S21 ≠ „REST DE REALIZAT”/)
  })
  it('fără rândul de etichete / fără rândul zilelor', () => {
    expect(() => citesteJurnalFoaie(foaieJurnal({ randuri: RANDURI, eticheteStricate: { L: { 1: 'CAPITOL' } } }))).toThrow(/CAPITOL DE LUCRĂRI/)
    expect(() => citesteJurnalFoaie(foaieJurnal({ zile: [], randuri: RANDURI }))).toThrow(/rândul zilelor/)
    expect(() => citesteJurnalFoaie(null)).toThrow(MOTIV_FORMAT_JURNAL.slice(0, 30))
  })
  it('azi în alt format', () => {
    expect(() => citesteJurnalFoaie(foaieJurnal({ randuri: RANDURI }), { azi: '10.03.2026' })).toThrow(/AAAA-LL-ZZ/)
  })
})

describe('ajutoare', () => {
  it('ziDinSerial: calendarul 1900 și 1904, zilele de dinainte de 2000 și 60 refuzate', () => {
    expect(ziDinSerial(45782)).toBe('2025-05-05') // luni (antetul real are „MON” sub ea)
    expect(ziDinSerial(serial('2026-03-02'))).toBe('2026-03-02')
    expect(ziDinSerial(45782 - 1462, true)).toBe('2025-05-05')
    expect(ziDinSerial(60)).toBeNull()
    expect(ziDinSerial(100)).toBeNull()
    expect(ziDinSerial(45782.5)).toBeNull()
    expect(ziDinSerial('45782')).toBeNull()
  })
  it('cantitateCelula: număr, text clar, separator ambiguu, eroare, logică', () => {
    expect(cantitateCelula({ t: 'n', v: 2.5 })).toEqual({ valoare: 2.5 })
    expect(cantitateCelula({ t: 's', v: '1,5' })).toEqual({ valoare: 1.5 })
    expect(cantitateCelula({ t: 's', v: '1.234' }).motiv).toMatch(/ambiguu/)
    expect(cantitateCelula({ t: 's', v: 'CANTITATE DEPĂȘITĂ' }).motiv).toMatch(/text/)
    expect(cantitateCelula({ t: 'e', v: 15, w: '#VALUE!' }).motiv).toBe('eroare Excel (#VALUE!)')
    expect(cantitateCelula({ t: 'b', v: true }).motiv).toMatch(/logică/)
  })
  it('cantitateCelula: formatul de dată / oră se vede din z sau, fără z, din textul afișat; formatele de număr trec', () => {
    expect(cantitateCelula({ t: 'n', v: 46083, z: 'dd/mm/yyyy', w: '02/03/2026' }).motiv).toMatch(/formatată ca dată/)
    expect(cantitateCelula({ t: 'n', v: 46083, z: '[$-418]d mmmm yyyy;@' }).motiv).toMatch(/formatată ca dată/)
    expect(cantitateCelula({ t: 'n', v: 0.5, z: 'h:mm' }).motiv).toMatch(/formatată ca dată/)
    expect(cantitateCelula({ t: 'n', v: 46083, w: '2.3.26' }).motiv).toMatch(/formatată ca dată/)
    expect(cantitateCelula({ t: 'n', v: 46083, w: '2-Mar' }).motiv).toMatch(/formatată ca dată/)
    expect(cantitateCelula({ t: 'd', v: new Date(0) }).motiv).toMatch(/dată/)
    expect(cantitateCelula({ t: 'n', v: 2.5, z: '0.00', w: '2.50' })).toEqual({ valoare: 2.5 })
    expect(cantitateCelula({ t: 'n', v: 5, z: '#,##0.00\\ "mc"', w: '5.00 mc' })).toEqual({ valoare: 5 })
    expect(cantitateCelula({ t: 'n', v: 5, z: '[Red]0.00;[Blue]-0.00', w: '5.00' })).toEqual({ valoare: 5 })
    expect(cantitateCelula({ t: 'n', v: 12.5, z: 'General', w: '12.5' })).toEqual({ valoare: 12.5 })
  })
  it('stadiuDin: cu / fără codul devizului', () => {
    expect(stadiuDin(' ZZ0203 4.1.2/1 Firul conductei')).toEqual({ deviz_cod: 'ZZ0203', capitol: '4.1.2/1', nume: '4.1.2/1 Firul conductei' })
    expect(stadiuDin('1.2.1/1 Pregatire culoar')).toEqual({ deviz_cod: null, capitol: '1.2.1/1', nume: '1.2.1/1 Pregatire culoar' })
    expect(stadiuDin('ZZ02 4.1.2/1 X').deviz_cod).toBeNull()
  })
  it('adrese: ABZ = (1 × 26 + 2) × 26 + 26 = 754 → indexul 753, litera înapoi', () => {
    expect(decodeAdresa('ABZ2157')).toEqual({ r: 2156, c: 753 })
    expect(decodeAdresa('!ref')).toBeNull()
    expect(literaColoana(753)).toBe('ABZ')
    expect(literaColoana(19)).toBe(COL(19))
  })
})

describe('parseJurnalSantier — fișierul .xlsx (dus și întors prin SheetJS)', () => {
  const fisier = (nume, ws, foaie = 'Baza Date') => {
    const wb = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([['copertă']]), 'Raport')
    XLSX.utils.book_append_sheet(wb, ws, foaie)
    const buf = XLSX.write(wb, { type: 'array', bookType: 'xlsx' })
    return { name: nume, arrayBuffer: async () => buf }
  }
  it('foaia „Baza Date” citită, restul foilor ignorate', async () => {
    const r = await parseJurnalSantier(fisier('jurnal.xlsx', foaieJurnal({ randuri: RANDURI })), { azi: '2026-03-10' })
    expect(r.foaie).toBe('Baza Date')
    expect(r.numaratori).toMatchObject({ articole: 5, cantitati: 5, de_verificat: 1, reconciliere: true })
    expect(Number.isFinite(r.durata_totala_ms)).toBe(true)
  })
  it('prin fișier: formatul de dată al unei celule de cantitate ajunge la cititor (cellNF) → de verificat', async () => {
    const ws = foaieJurnal({ randuri: [RANDURI[0], RANDURI[1], { ...RANDURI[2], zile: { [Z[0]]: { t: 'n', v: serial('2026-03-02'), z: 'dd/mm/yyyy' }, [Z[1]]: 2 } }] })
    const r = await parseJurnalSantier(fisier('jurnal.xlsx', ws), { azi: '2026-03-10' })
    expect(r.articole[0].zile.map(z => z.slice(0, 2))).toEqual([[Z[1], 2]])
    expect(r.articole[0].incert[0].motiv).toMatch(/^celulă formatată ca dată/)
    expect(r.complet).toBe(false)
  })
  it('fără foaia „Baza Date” / alt tip de fișier → refuz', async () => {
    await expect(parseJurnalSantier(fisier('jurnal.xlsx', foaieJurnal({ randuri: RANDURI }), 'Altceva'))).rejects.toThrow(/nu are foaia „Baza Date”/)
    await expect(parseJurnalSantier({ name: 'jurnal.docx', arrayBuffer: async () => new ArrayBuffer(0) })).rejects.toThrow(/nu e registru Excel/)
  })
})
