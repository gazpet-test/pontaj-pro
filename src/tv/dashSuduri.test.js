// Suduri și respingeri (fila „📈 Dashboard”): regulile, fiecare cu proba inversă, pe date SINTETICE (coduri de poanson inventate: AA, BB, CC…).
// Așteptările vin din definiția din brief (nu din cod): nerezolvată = respins confirmat fără „acceptat” ulterior, aceeași cheie și metodă;
// doar buletine confirmate; poansonul e al echipei; procent doar de la 20 de suduri controlate; citire completă peste plafonul de 1000.
import { describe, it, expect } from 'vitest'
import * as XLSXmod from 'xlsx-js-style'
import {
  echipaDinPoanson, calculeazaSuduri, citesteSuduri, textAcoperire, construiesteExcelEchipe, randuriExcel, numeFisierExcel, COLOANE_EXCEL, PRAG_CONTROLATE,
  textProcent, textProgres, inParalel, citesteToateKeyset, CONCURENTA, LIMITA_CERERI, ETICHETA_NEATRIBUIBILE,
} from './dashSuduri.js'
import { clientFals } from './tvClientFals.testutil.js'

const XLSX = XLSXmod.default || XLSXmod
const T1 = { id: 11, cod: 'T1', ordine: 1 }, T2 = { id: 12, cod: 'T2', ordine: 2 }
const sud = (id, tronson_id, nr, poanson = null, sufix = '') => ({ id, tronson_id, nr, sufix, tip_sudura: 'linie', stare: 'aprobata', poanson })
const bul = (id, metoda, stare = 'confirmat', data = '2026-11-01') => ({ id, proiect_id: 25, tronson_id: 11, metoda, numar: `B${id}`, data_buletin: data, stare })
let idR = 1
const rand = (buletin_id, tronson_nr, nr, rezultat, data_inspectie, extra = {}) => ({ id: idR++, buletin_id, stare_cod: 'ok', tronson_nr, nr, sufix: '', refacuta: false, remediere: 0, rezultat, data_inspectie, ...extra })
const raw = ({ tronsoane = [T1, T2], suduri = [], buletine = [], randuri = [], eliminate = [], ctc = { stare: 'ok', executii: [], sudori: [], poansoane: [] }, ndt = null } = {}) =>
  ({ tronsoane, suduri, ctc, ndt: ndt || { stare: 'ok', buletine, randuri, eliminate } })

describe('echipa din poanson (poansonul e al ECHIPEI)', () => {
  it('aceeași echipă oricum ar fi scrisă; gol = fără sudor', () => {
    expect(echipaDinPoanson('AA/BB;CC')).toBe('AA / BB / CC')
    expect(echipaDinPoanson(' cc ; bb/aa ')).toBe('AA / BB / CC')
    expect(echipaDinPoanson('AA')).toBe('AA')
    expect(echipaDinPoanson('AA/AA')).toBe('AA')
    // proba inversă: altă componență = altă echipă
    expect(echipaDinPoanson('AA/BB')).not.toBe(echipaDinPoanson('AA/CC'))
    for (const v of [null, undefined, '', ' / ; ']) expect(echipaDinPoanson(v)).toBe(null)
  })
})

describe('starea pe sudură (doar buletine confirmate, aceeași cheie și metodă)', () => {
  it('respins, apoi acceptat (refacere): respinsă la primul control + refăcută și acceptată, NU nerezolvată', () => {
    const r = calculeazaSuduri(raw({ suduri: [sud(1, 11, 5, 'AA')], buletine: [bul(1, 'PA-UT'), bul(2, 'PA-UT')],
      randuri: [rand(1, 1, 5, 'respins', '2026-11-01'), rand(2, 1, 5, 'acceptat', '2026-11-05', { refacuta: true, remediere: 1 })] }))
    expect(r.lucrare).toMatchObject({ inregistrate: 1, controlate: 1, respinsePrim: 1, refacuteAcceptate: 1, nerezolvate: [] })
  })
  it('acceptat, apoi respins: nerezolvată (cu codul), dar NU respinsă la primul control', () => {
    const r = calculeazaSuduri(raw({ suduri: [sud(1, 11, 5, 'AA')], buletine: [bul(1, 'PA-UT'), bul(2, 'PA-UT')],
      randuri: [rand(1, 1, 5, 'acceptat', '2026-11-01'), rand(2, 1, 5, 'respins', '2026-11-05')] }))
    expect(r.lucrare).toMatchObject({ controlate: 1, respinsePrim: 0, refacuteAcceptate: 0, nerezolvate: ['T1S5'] })
    expect(r.tronsoane.find(t => t.id === 11).ndt.nerezolvate).toEqual(['T1S5'])
    expect(r.tronsoane.find(t => t.id === 12).ndt.nerezolvate).toEqual([])
    expect(r.echipe[0]).toMatchObject({ echipa: 'AA', nerezolvate: 1, respinse: 0, coduriNerezolvate: ['T1S5'] })
  })
  it('buletin ANULAT (sau ciornă): respingerea din el nu contează; proba inversă: același buletin confirmat contează', () => {
    const date = s => raw({ suduri: [sud(1, 11, 5, 'AA')], buletine: [bul(1, 'PA-UT', s)], randuri: [rand(1, 1, 5, 'respins', '2026-11-01')] })
    for (const s of ['anulat', 'ciorna']) expect(calculeazaSuduri(date(s)).lucrare).toMatchObject({ controlate: 0, nerezolvate: [] })
    expect(calculeazaSuduri(date('confirmat')).lucrare).toMatchObject({ controlate: 1, nerezolvate: ['T1S5'] })
  })
  it('aceeași cheie la ALTĂ metodă: un PM acceptat nu rezolvă un PA-UT respins; pe PM sudura e acceptată', () => {
    const d = raw({ suduri: [sud(1, 11, 5, 'AA')], buletine: [bul(1, 'PA-UT'), bul(2, 'PM')],
      randuri: [rand(1, 1, 5, 'respins', '2026-11-01'), rand(2, 1, 5, 'acceptat', '2026-11-09')] })
    expect(calculeazaSuduri(d, 'PA-UT').lucrare.nerezolvate).toEqual(['T1S5'])
    const pm = calculeazaSuduri(d, 'PM')
    expect(pm.lucrare).toMatchObject({ controlate: 1, nerezolvate: [], respinsePrim: 0 })
    expect(pm.metode).toEqual(['PA-UT', 'PM'])
  })
  it('alt tronson, același număr de sudură: cheie diferită (nu se amestecă)', () => {
    const r = calculeazaSuduri(raw({ suduri: [sud(1, 11, 5, 'AA'), sud(2, 12, 5, 'BB')], buletine: [bul(1, 'PA-UT')], randuri: [rand(1, 2, 5, 'respins', '2026-11-01')] }))
    expect(r.lucrare.nerezolvate).toEqual(['T2S5'])
    expect(r.echipe.find(e => e.echipa === 'BB').nerezolvate).toBe(1)
    expect(r.echipe.find(e => e.echipa === 'AA').controlate).toBe(0)
  })
  it('sudură eliminată prin tăiere: nu mai e nerezolvată (se numără separat); retrasă (activ false) = rămâne nerezolvată', () => {
    const d = el => raw({ suduri: [sud(1, 11, 5, 'AA')], buletine: [bul(1, 'PA-UT')], randuri: [rand(1, 1, 5, 'respins', '2026-11-01')], eliminate: el })
    expect(calculeazaSuduri(d([{ id: 1, tronson_id: 11, cheie: 'T1S5', activ: true }])).lucrare).toMatchObject({ nerezolvate: [], eliminate: 1 })
    expect(calculeazaSuduri(d([{ id: 1, tronson_id: 11, cheie: 'T1S5', activ: false }])).lucrare).toMatchObject({ nerezolvate: ['T1S5'], eliminate: 0 })
  })
  it('rezultate care nu se pot ordona (aceeași inspecție, rezultate diferite): „de verificat”, nu ghicite', () => {
    const r = calculeazaSuduri(raw({ suduri: [sud(1, 11, 5, 'AA')], buletine: [bul(1, 'PA-UT'), bul(2, 'PA-UT')],
      randuri: [rand(1, 1, 5, 'respins', '2026-11-01'), rand(2, 1, 5, 'acceptat', '2026-11-01')] }))
    expect(r.lucrare).toMatchObject({ controlate: 1, nerezolvate: [], respinsePrim: 0, deVerificat: ['T1S5'] })
  })
  it('controlată fără sudură înregistrată: intră pe lucrare, se spune separat; rândurile fără cod citit nu intră', () => {
    const r = calculeazaSuduri(raw({ suduri: [], buletine: [bul(1, 'PA-UT')],
      randuri: [rand(1, 1, 9, 'respins', '2026-11-01'), rand(1, null, null, 'respins', '2026-11-01', { stare_cod: 'cod_ilizibil' })] }))
    expect(r.lucrare).toMatchObject({ inregistrate: 0, controlate: 1, faraInregistrare: 1, nerezolvate: ['T1S9'], necitite: 1 })
  })
})

describe('pe echipă: procent din cele CONTROLATE, prag 20, acoperire la vedere', () => {
  // echipa „AA/BB” scrisă în două feluri: 25 de suduri controlate, 5 respinse la primul control → 20%
  const multe = () => {
    const suduri = [], randuri = []
    for (let i = 1; i <= 30; i++) suduri.push(sud(i, 11, i, i % 2 ? 'AA/BB' : 'bb ; aa'))
    for (let i = 1; i <= 25; i++) randuri.push(rand(1, 1, i, i <= 5 ? 'respins' : 'acceptat', '2026-11-01'))
    suduri.push(sud(100, 11, 100, 'CC'), sud(101, 11, 101, null), sud(102, 11, 102, '  '))
    randuri.push(rand(1, 1, 100, 'respins', '2026-11-01'), rand(1, 1, 101, 'respins', '2026-11-01'))
    return raw({ suduri, buletine: [bul(1, 'PA-UT')], randuri })
  }
  it('echipa cu 2 poansoane = o singură echipă; procent = respinse / controlate', () => {
    const r = calculeazaSuduri(multe())
    const ab = r.echipe.find(e => e.echipa === 'AA / BB')
    expect(ab).toMatchObject({ facute: 30, controlate: 25, respinse: 5, procent: 20, putine: false, nerezolvate: 5 })
    expect(r.echipe.map(e => e.echipa)).toEqual(['AA / BB', 'CC'])
  })
  it('sub 20 de suduri controlate: fără procent („prea puține”); proba inversă: la exact 20 se dă', () => {
    const r = calculeazaSuduri(multe())
    expect(r.echipe.find(e => e.echipa === 'CC')).toMatchObject({ controlate: 1, respinse: 1, procent: null, putine: true })
    expect(PRAG_CONTROLATE).toBe(20)
    const suduri = [], randuri = []
    for (let i = 1; i <= 20; i++) { suduri.push(sud(i, 11, i, 'DD')); randuri.push(rand(1, 1, i, i === 1 ? 'respins' : 'acceptat', '2026-11-01')) }
    expect(calculeazaSuduri(raw({ suduri, buletine: [bul(1, 'PA-UT')], randuri })).echipe[0]).toMatchObject({ controlate: 20, procent: 5 })
    suduri.pop(); randuri.pop()
    expect(calculeazaSuduri(raw({ suduri, buletine: [bul(1, 'PA-UT')], randuri })).echipe[0]).toMatchObject({ controlate: 19, procent: null })
  })
  it('fără sudor trecut: rând separat (cu respingerile lui), iar acoperirea o spune', () => {
    const r = calculeazaSuduri(multe())
    expect(r.faraSudor).toMatchObject({ echipa: 'fără sudor trecut', facute: 2, controlate: 1, respinse: 1, nerezolvate: 1 })
    expect(r.acoperire).toMatchObject({ cuSudor: 31, total: 33 })
    expect(textAcoperire(r.acoperire)).toBe('Sudorul e trecut la 31 din 33 de suduri.')
    expect(textAcoperire({ cuSudor: 178, total: 4442 })).toBe('Sudorul e trecut la 178 din 4.442 de suduri.')
  })
  it('poansoanele din CTC (execuția inițială, active) au întâietate; cele retrase sau de pe remediere nu', () => {
    const ctc = { stare: 'ok', executii: [{ id: 1, sudura_id: 1, remediere: 0, stare: 'activa' }, { id: 2, sudura_id: 2, remediere: 1, stare: 'activa' }],
      sudori: [{ id: 1, executie_id: 1, poanson_id: 7, stare: 'activa' }, { id: 2, executie_id: 1, poanson_id: 8, stare: 'retrasa' }, { id: 3, executie_id: 2, poanson_id: 8, stare: 'activa' }],
      poansoane: [{ id: 7, cod: 'EE' }, { id: 8, cod: 'FF' }] }
    const r = calculeazaSuduri(raw({ suduri: [sud(1, 11, 1, 'AA'), sud(2, 11, 2, 'BB')], ctc }))
    expect(r.echipe.map(e => e.echipa).sort()).toEqual(['BB', 'EE'])
    expect(r.acoperire).toMatchObject({ dinCtc: 1, dinIzo: 1 })
    const pica = calculeazaSuduri(raw({ suduri: [sud(1, 11, 1, 'AA')], ctc: { stare: 'eroare', mesaj: 'cod 42501' } }))
    expect(pica.echipe[0].echipa).toBe('AA')
    expect(pica.avertismente.join(' ')).toContain('CTC nu s-au putut citi')
  })
  it('arhiva NDT necitită: controlul e necunoscut (null), nu zero', () => {
    const r = calculeazaSuduri(raw({ suduri: [sud(1, 11, 1, 'AA')], ndt: { stare: 'fara_drept', mesaj: 'fără drept' } }))
    expect(r.ndtStare).toBe('fara_drept')
    expect(r.lucrare.controlate).toBe(undefined)
    expect(r.echipe[0]).toMatchObject({ facute: 1, controlate: null, respinse: null, procent: null })
    expect(r.tronsoane[0].ndt).toBe(null)
  })
  it('tronson fără număr în cod / două tronsoane cu același număr: se spune', () => {
    const r = calculeazaSuduri(raw({ tronsoane: [T1, { id: 13, cod: 'Racord', ordine: 3 }, { id: 14, cod: 'TR1 FOD', ordine: 4 }], suduri: [sud(1, 13, 1, 'AA')] }))
    expect(r.lucrare.faraCheie).toBe(1)
    expect(r.avertismente.join(' ')).toMatch(/fără număr în cod.*Racord/)
    expect(r.avertismente.join(' ')).toMatch(/T1, TR1 FOD au același număr/)
  })
})

describe('citirea (client fals): completă peste 1000 de rânduri, doar citire, drepturile spuse', () => {
  const P = { id: 25, cod_intern: 'TST-25' }
  const NB = 30
  function baza(extra = {}) {
    const suduri = Array.from({ length: 2500 }, (_, i) => sud(i + 1, 11, i + 1, i % 3 ? 'AA/BB' : null))
    const buletine = Array.from({ length: NB }, (_, i) => bul(i + 1, 'PA-UT'))
    let id = 1
    const randuri = Array.from({ length: 2300 }, (_, i) => ({ id: id++, buletin_id: (i % NB) + 1, stare_cod: 'ok', tronson_nr: 1, nr: i + 1, sufix: '', refacuta: false, remediere: 0, rezultat: i < 46 ? 'respins' : 'acceptat', data_inspectie: '2026-11-01' }))
    const peBuletine = st => { const ids = new Set(st.filtre.find(f => f[0] === 'in' && f[1] === 'buletin_id')[2]); return randuri.filter(r => ids.has(r.buletin_id)) }
    return {
      'rpc:fn_izo_citire': true, 'rpc:fn_sud_drept': true,
      executie_tronsoane: [T1, T2], izo_suduri: suduri, 'izo_suduri#count': suduri.length,
      sud_buletine: buletine, sud_buletin_randuri: peBuletine, 'sud_buletin_randuri#count': st => peBuletine(st).length, sud_suduri_eliminate: [],
      ctc_sudura_executii: [], ctc_sudura_sudori: [], ctc_poansoane: [],
      ...extra,
    }
  }
  it('2500 de suduri și 2300 de rânduri de buletin: toate citite (keyset), calculul pe toate; doar select / rpc de drept', async () => {
    const c = clientFals(baza())
    const d = await citesteSuduri(c, P)
    expect(d.suduri).toHaveLength(2500)
    expect(d.ndt.randuri).toHaveLength(2300)
    const r = calculeazaSuduri(d)
    expect(r.lucrare).toMatchObject({ inregistrate: 2500, controlate: 2300, respinsePrim: 46 })
    expect(r.lucrare.nerezolvate).toHaveLength(46)
    expect(r.acoperire).toMatchObject({ cuSudor: 1666, total: 2500 })
    expect(c.apeluri.every(a => a.metoda === 'select' || (a.metoda === 'rpc' && ['rpc:fn_izo_citire', 'rpc:fn_sud_drept'].includes(a.tabel)))).toBe(true)
    // sudurile cerute pe server cu tipurile / stările numărate (aceeași regulă ca progresul)
    const s = c.apeluri.find(a => a.tabel === 'izo_suduri' && !a.optiuni?.head)
    expect(s.filtre).toEqual(expect.arrayContaining([['eq', 'proiect_id', 25], ['in', 'tip_sudura', ['linie', 'cuplare']], ['in', 'stare', ['declarata', 'aprobata']]]))
    expect(c.apeluri.find(a => a.tabel === 'sud_buletine').filtre).toEqual(expect.arrayContaining([['eq', 'stare', 'confirmat']]))
    // proba inversă a paginării: s-au cerut mai multe pagini (plafonul serverului e 1000)
    expect(c.apeluri.filter(a => a.tabel === 'izo_suduri' && !a.optiuni?.head).length).toBeGreaterThanOrEqual(3)
  })
  it('citire incompletă (numărul de pe server diferă): eroare, nu rezultat tăiat', async () => {
    await expect(citesteSuduri(clientFals(baza({ 'izo_suduri#count': 2600 })), P)).rejects.toThrow(/citire incompletă: 2500 din 2600/)
    await expect(citesteSuduri(clientFals(baza({ 'sud_buletin_randuri#count': () => 999 })), P)).resolves.toMatchObject({ ndt: { stare: 'eroare' } })
  })
  it('fără drept pe suduri (Izometrie) = neverificat (eroare), nu zero; dreptul necunoscut la fel', async () => {
    await expect(citesteSuduri(clientFals(baza({ 'rpc:fn_izo_citire': false })), P)).rejects.toThrow(/neverificat: contul nu are drept/)
    await expect(citesteSuduri(clientFals(baza({ 'rpc:fn_izo_citire': { error: { code: '500' } } })), P)).rejects.toThrow(/neverificat/)
  })
  it('fără drept pe arhiva NDT: sudurile se văd, controlul e „fără drept” (nu 0); rândurile nu se mai citesc', async () => {
    const c = clientFals(baza({ 'rpc:fn_sud_drept': false }))
    const d = await citesteSuduri(c, P)
    expect(d.ndt.stare).toBe('fara_drept')
    expect(c.apeluri.some(a => a.tabel === 'sud_buletin_randuri')).toBe(false)
    expect(calculeazaSuduri(d).echipe[0].controlate).toBe(null)
  })
  it('CTC picat: sudurile merg, echipa din Izometrie, se spune', async () => {
    const d = await citesteSuduri(clientFals(baza({ ctc_sudura_executii: { error: { code: '42501' } } })), P)
    expect(d.ctc).toEqual({ stare: 'eroare', mesaj: 'cod 42501' })
    expect(d.suduri).toHaveLength(2500)
  })
})

describe('export Excel pe echipe (xlsx-js-style, citit înapoi)', () => {
  it('antet cu metoda, acoperirea și nota despre echipă; rânduri = echipele + „fără sudor trecut”', async () => {
    const suduri = [], randuri = []
    for (let i = 1; i <= 22; i++) { suduri.push(sud(i, 11, i, 'AA/BB')); randuri.push(rand(1, 1, i, i <= 2 ? 'respins' : 'acceptat', '2026-11-01')) }
    suduri.push(sud(50, 11, 50, null))
    const rez = calculeazaSuduri(raw({ suduri, buletine: [bul(1, 'PA-UT')], randuri }))
    const wb = XLSX.read(await construiesteExcelEchipe(rez, { codProiect: 'TST-25', azi: '2026-12-31' }), { type: 'array' })
    const aoa = XLSX.utils.sheet_to_json(wb.Sheets['Suduri pe echipe'], { header: 1, defval: '' })
    expect(aoa[0][0]).toBe('Suduri pe echipă — TST-25 — 2026-12-31')
    expect(aoa[1][0]).toContain('Sudorul e trecut la 22 din 23 de suduri.')
    expect(aoa[2][0]).toContain('nu ale unui om anume')
    expect(aoa[6]).toEqual(COLOANE_EXCEL)
    expect(aoa[7].slice(0, 8)).toEqual(['AA / BB', 22, 22, 2, 9.1, 0, 2, 0])
    expect(aoa[7][8]).toBe('T1S1, T1S2')
    expect(aoa[8].slice(0, 5)).toEqual(['fără sudor trecut', 1, 0, 0, 'prea puține'])
    expect(randuriExcel(rez)).toHaveLength(2)   // fără „neatribuibile” când nu are nimic
    expect(numeFisierExcel('TST/25 Ă', '2026-12-31')).toBe('Suduri_pe_echipe_TST_25_A_2026-12-31.xlsx')
  })
})

// ---- Runda 2 (review r1 NO-GO + proba pe date reale) ----
describe('r2 P1 — cheie ambiguă: o singură dată pe lucrare, „neatribuibile” pe tronson și pe echipă', () => {
  const TA = { id: 21, cod: 'T1 A', ordine: 1 }, TB = { id: 22, cod: 'T1 B', ordine: 2 }
  const suduri = [sud(1, 21, 1, 'SYN-A'), sud(2, 22, 1, 'SYN-B')]
  const ndt = { buletine: [bul(1, 'PA-UT')], randuri: [rand(1, 1, 1, 'respins', '2026-12-01')] }
  it('două tronsoane cu același număr, sudura nr. 1 la echipe diferite, UN control respins: nu se dublează și nu se atribuie nimănui', () => {
    const r = calculeazaSuduri(raw({ tronsoane: [TA, TB], suduri, ...ndt }))
    expect(r.lucrare).toMatchObject({ controlate: 1, respinsePrim: 1, nerezolvate: ['T1S1'] })
    for (const t of r.tronsoane) expect(t).toMatchObject({ ndt: null, numarComun: true })
    expect(r.tronsoaneNeatribuibile).toMatchObject({ controlate: 1, respinsePrim: 1, nerezolvate: ['T1S1'], motive: { numarComun: 1, tronsonNecunoscut: 0 } })
    for (const e of ['SYN-A', 'SYN-B']) expect(r.echipe.find(x => x.echipa === e)).toMatchObject({ facute: 1, controlate: 0, respinse: 0, nerezolvate: 0 })
    expect(r.neatribuibile).toMatchObject({ echipa: ETICHETA_NEATRIBUIBILE, facute: null, controlate: 1, respinse: 1, nerezolvate: 1, motive: { cheieComuna: 1, neinregistrate: 0 } })
    expect(randuriExcel(r).map(x => x[0])).toEqual(['SYN-A', 'SYN-B', 'fără sudor trecut', ETICHETA_NEATRIBUIBILE])
    expect(r.avertismente.join(' ')).toMatch(/Un cod de sudură apare la mai multe suduri înregistrate \(T1S1\)/)
  })
  it('proba inversă: tronsoane cu numere diferite → controlul e al echipei SYN-A și al tronsonului ei, nimic neatribuibil', () => {
    const r = calculeazaSuduri(raw({ tronsoane: [TA, { ...TB, cod: 'T2 B' }], suduri, ...ndt }))
    expect(r.echipe.find(x => x.echipa === 'SYN-A')).toMatchObject({ controlate: 1, respinse: 1, nerezolvate: 1 })
    expect(r.echipe.find(x => x.echipa === 'SYN-B')).toMatchObject({ controlate: 0 })
    expect(r.neatribuibile.controlate).toBe(0)
    expect(r.tronsoane.find(t => t.id === 21).ndt).toMatchObject({ controlate: 1, respinsePrim: 1 })
    expect(r.tronsoane.find(t => t.id === 22).ndt).toMatchObject({ controlate: 0 })
    expect(r.tronsoaneNeatribuibile.controlate).toBe(0)
    expect(randuriExcel(r).map(x => x[0])).not.toContain(ETICHETA_NEATRIBUIBILE)
  })
  it('aceeași cheie la DOUĂ suduri din același tronson (dublură în Izometrie): tronsonul o are o dată, echipa nu', () => {
    const r = calculeazaSuduri(raw({ suduri: [sud(1, 11, 4, 'AA'), sud(2, 11, 4, 'BB')], buletine: [bul(1, 'PA-UT')], randuri: [rand(1, 1, 4, 'respins', '2026-12-01')] }))
    expect(r.tronsoane.find(t => t.id === 11).ndt).toMatchObject({ controlate: 1, respinsePrim: 1 })
    expect(r.echipe.every(e => e.controlate === 0)).toBe(true)
    expect(r.neatribuibile).toMatchObject({ controlate: 1, motive: { cheieComuna: 1 } })
  })
  it('controlată fără sudură înregistrată: pe tronsonul ei (cu „neînregistrate”) și la „neatribuibile” pe echipă', () => {
    const r = calculeazaSuduri(raw({ suduri: [sud(1, 11, 1, 'AA')], buletine: [bul(1, 'PA-UT')],
      randuri: [rand(1, 1, 1, 'acceptat', '2026-12-01'), rand(1, 1, 7, 'respins', '2026-12-01'), rand(1, 1, 8, 'acceptat', '2026-12-01')] }))
    const t1 = r.tronsoane.find(t => t.id === 11)
    expect(t1).toMatchObject({ inregistrate: 1, ndt: { controlate: 3, faraInregistrare: 2 } })
    expect(r.neatribuibile).toMatchObject({ controlate: 2, respinse: 1, motive: { neinregistrate: 2, cheieComuna: 0 } })
    expect(r.echipe[0]).toMatchObject({ echipa: 'AA', controlate: 1 })
  })
})

describe('r2 P2 — conflictele NDT pe echipă și în Excel: „de verificat”, procentul nu e dat ca sigur', () => {
  it('20 de suduri cu acceptat + respins la aceeași inspecție: 20 „de verificat”, procent = interval (nu 0%)', () => {
    const suduri = [], randuri = []
    for (let i = 1; i <= 20; i++) { suduri.push(sud(i, 11, i, 'SYN')); randuri.push(rand(1, 1, i, 'acceptat', '2026-12-01'), rand(2, 1, i, 'respins', '2026-12-01')) }
    const r = calculeazaSuduri(raw({ suduri, buletine: [bul(1, 'PA-UT'), bul(2, 'PA-UT')], randuri }))
    expect(r.lucrare.deVerificat).toHaveLength(20)
    const e = r.echipe[0]
    expect(e).toMatchObject({ controlate: 20, respinse: 0, nerezolvate: 0, deVerificat: 20, primNeclar: 20, procent: null, interval: [0, 100] })
    expect(textProcent(e)).toBe('între 0% și 100% (20 cu primul control neclar)')
    const x = randuriExcel(r)[0]
    expect(x[4]).toBe(textProcent(e))
    expect(x[COLOANE_EXCEL.indexOf('De verificat')]).toBe(20)
    expect(x[COLOANE_EXCEL.indexOf('Coduri de verificat')]).toMatch(/^T1S1, T1S2, /)
    // proba inversă: aceleași suduri, doar acceptate → 0% sigur, nimic de verificat
    const inv = calculeazaSuduri(raw({ suduri, buletine: [bul(1, 'PA-UT')], randuri: randuri.filter(z => z.buletin_id === 1) }))
    expect(inv.echipe[0]).toMatchObject({ procent: 0, interval: null, deVerificat: 0 })
    expect(randuriExcel(inv)[0][4]).toBe(0)
  })
  it('25 controlate, 5 respinse, 2 neclare: interval 20% – 28%; textul și Excelul spun intervalul', () => {
    const suduri = [], randuri = []
    for (let i = 1; i <= 25; i++) {
      suduri.push(sud(i, 11, i, 'SYN'))
      if (i <= 5) randuri.push(rand(1, 1, i, 'respins', '2026-12-01'))
      else if (i <= 7) randuri.push(rand(1, 1, i, 'acceptat', '2026-12-01'), rand(2, 1, i, 'respins', '2026-12-01'))
      else randuri.push(rand(1, 1, i, 'acceptat', '2026-12-01'))
    }
    const e = calculeazaSuduri(raw({ suduri, buletine: [bul(1, 'PA-UT'), bul(2, 'PA-UT')], randuri })).echipe[0]
    expect(e).toMatchObject({ controlate: 25, respinse: 5, primNeclar: 2, deVerificat: 2, procent: null, interval: [20, 28] })
    expect(textProcent(e)).toBe('între 20% și 28% (2 cu primul control neclar)')
  })
  it('stare de ACUM neclară dar primul control clar (respins, apoi acceptat + respins): respinsă la primul control + de verificat', () => {
    const r = calculeazaSuduri(raw({ suduri: [sud(1, 11, 5, 'AA')], buletine: [bul(1, 'PA-UT'), bul(2, 'PA-UT'), bul(3, 'PA-UT')],
      randuri: [rand(1, 1, 5, 'respins', '2026-12-01'), rand(2, 1, 5, 'acceptat', '2026-12-03', { remediere: 1 }), rand(3, 1, 5, 'respins', '2026-12-03', { remediere: 1 })] }))
    expect(r.lucrare).toMatchObject({ respinsePrim: 1, primNeclar: [], deVerificat: ['T1S5'], nerezolvate: [], refacuteAcceptate: 0 })
    expect(r.echipe[0]).toMatchObject({ respinse: 1, deVerificat: 1, nerezolvate: 0 })
  })
})

describe('r2 P2 — primul control contradictoriu: „primul control neclar”, independent de id-ul buletinului', () => {
  it('acceptat + respins la 1 dec., acceptat la 2 dec.: neclar, oricum ar fi legate rezultatele de id-uri', () => {
    for (const [a, b] of [[1, 2], [2, 1]]) {
      const r = calculeazaSuduri(raw({ suduri: [sud(1, 11, 5, 'AA')], buletine: [bul(1, 'PA-UT'), bul(2, 'PA-UT'), bul(3, 'PA-UT')],
        randuri: [rand(a, 1, 5, 'acceptat', '2026-12-01'), rand(b, 1, 5, 'respins', '2026-12-01'), rand(3, 1, 5, 'acceptat', '2026-12-02')] }))
      expect(r.lucrare).toMatchObject({ controlate: 1, respinsePrim: 0, primNeclar: ['T1S5'], deVerificat: [], nerezolvate: [] })
      expect(r.echipe[0]).toMatchObject({ respinse: 0, primNeclar: 1, deVerificat: 1 })
    }
  })
  it('proba inversă: respins la 1 dec., acceptat la 2 dec. → respinsă la primul control (clar); acceptat apoi respins → nu', () => {
    const d = (r1, r2) => calculeazaSuduri(raw({ suduri: [sud(1, 11, 5, 'AA')], buletine: [bul(1, 'PA-UT'), bul(2, 'PA-UT')],
      randuri: [rand(1, 1, 5, r1, '2026-12-01'), rand(2, 1, 5, r2, '2026-12-02')] })).lucrare
    expect(d('respins', 'acceptat')).toMatchObject({ respinsePrim: 1, primNeclar: [], refacuteAcceptate: 1 })
    expect(d('acceptat', 'respins')).toMatchObject({ respinsePrim: 0, primNeclar: [], nerezolvate: ['T1S5'] })
  })
  it('primul control ia cea mai veche inspecție, la ea remedierea cea mai mică; fără dată: clar doar dacă toate rezultatele coincid', () => {
    // la aceeași dată: original respins + remediere 1 acceptată → primul control = originalul (respins), nu e neclar
    const r = calculeazaSuduri(raw({ suduri: [sud(1, 11, 5, 'AA')], buletine: [bul(1, 'PA-UT'), bul(2, 'PA-UT')],
      randuri: [rand(1, 1, 5, 'respins', '2026-12-01'), rand(2, 1, 5, 'acceptat', '2026-12-01', { remediere: 1, refacuta: true })] }))
    expect(r.lucrare).toMatchObject({ respinsePrim: 1, primNeclar: [], refacuteAcceptate: 1, nerezolvate: [] })
    const faraData = (r1, r2) => calculeazaSuduri(raw({ suduri: [sud(1, 11, 5, 'AA')], buletine: [bul(1, 'PA-UT'), bul(2, 'PA-UT')],
      randuri: [rand(1, 1, 5, r1, null), rand(2, 1, 5, r2, '2026-12-02')] })).lucrare
    expect(faraData('respins', 'respins')).toMatchObject({ respinsePrim: 1, primNeclar: [] })
    expect(faraData('respins', 'acceptat')).toMatchObject({ respinsePrim: 0, primNeclar: ['T1S5'], deVerificat: ['T1S5'] })
  })
})

// Invariante pe date ALEATOARE (generator cu sămânță, reproductibil): fiecare cheie controlată ajunge la exact un loc
const aleator = seed => { let s = seed >>> 0; return () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 2 ** 32 } }
function dateAleatoare(seed) {
  const R = aleator(seed)
  const alege = l => l[Math.floor(R() * l.length)]
  // T2 și „T2 bis” au același număr; tronsonul 3 nu există în Execuție; „Racord” n-are număr
  const tronsoane = [{ id: 31, cod: 'T1', ordine: 1 }, { id: 32, cod: 'T2', ordine: 2 }, { id: 33, cod: 'T2 bis', ordine: 3 }, { id: 34, cod: 'Racord', ordine: 4 }]
  const suduri = Array.from({ length: 70 }, (_, i) => sud(i + 1, alege([31, 31, 32, 33, 34]), 1 + Math.floor(R() * 25), alege(['AA', 'BB/CC', 'cc;bb', null, 'DD', ''])))
  const buletine = Array.from({ length: 7 }, (_, i) => bul(100 + i, alege(['PA-UT', 'PA-UT', 'PM']), alege(['confirmat', 'confirmat', 'confirmat', 'anulat']), alege(['2026-11-01', '2026-11-02'])))
  const randuri = Array.from({ length: 180 }, (_, i) => ({ id: 1000 + i, buletin_id: alege(buletine).id, stare_cod: R() < 0.05 ? 'cod_ilizibil' : 'ok',
    tronson_nr: alege([1, 1, 2, 3]), nr: 1 + Math.floor(R() * 25), sufix: '', refacuta: false, remediere: alege([0, 0, 0, 1]),
    rezultat: alege(['acceptat', 'acceptat', 'respins']), data_inspectie: alege(['2026-11-01', '2026-11-03', '2026-11-05', '2026-11-05', null]) }))
  return raw({ tronsoane, suduri, buletine, randuri, eliminate: [{ id: 1, tronson_id: 31, cheie: 'T1S3', activ: true }] })
}
function permuta(d, seed) {
  const R = aleator(seed)
  const amesteca = l => { const a = l.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(R() * (i + 1)); [a[i], a[j]] = [a[j], a[i]] } return a }
  const noiB = amesteca(d.ndt.buletine.map(b => b.id + 5000))
  const harta = new Map(d.ndt.buletine.map((b, i) => [b.id, noiB[i]]))
  const noiR = amesteca(d.ndt.randuri.map(r => r.id))
  return { ...d, suduri: amesteca(d.suduri), tronsoane: amesteca(d.tronsoane),
    ndt: { ...d.ndt, buletine: amesteca(d.ndt.buletine.map(b => ({ ...b, id: harta.get(b.id) }))),
      randuri: amesteca(d.ndt.randuri.map((r, i) => ({ ...r, id: noiR[i], buletin_id: harta.get(r.buletin_id) }))) } }
}
const sumaPe = (lista, f) => lista.reduce((s, x) => s + f(x), 0)

describe('r2 — invariante pe date aleatoare (sume și permutări)', () => {
  const SEMINTE = Array.from({ length: 40 }, (_, i) => 7 + i * 101)
  it('Σ echipe + fără sudor + neatribuibile = lucrare, pentru controlate / respinse / refăcute / nerezolvate / de verificat / primul control neclar', () => {
    let cuAmbigue = 0, cuNeclare = 0
    for (const s of SEMINTE) for (const m of ['PA-UT', 'PM']) {
      const r = calculeazaSuduri(dateAleatoare(s), m)
      const L = r.lucrare, toate = [...r.echipe, r.faraSudor, r.neatribuibile]
      expect(sumaPe(toate, e => e.controlate)).toBe(L.controlate)
      expect(sumaPe(toate, e => e.respinse)).toBe(L.respinsePrim)
      expect(sumaPe(toate, e => e.refacute)).toBe(L.refacuteAcceptate)
      expect(sumaPe(toate, e => e.nerezolvate)).toBe(L.nerezolvate.length)
      expect(sumaPe(toate, e => e.primNeclar)).toBe(L.primNeclar.length)
      expect(sumaPe(toate, e => e.deVerificat)).toBe(new Set([...L.deVerificat, ...L.primNeclar]).size)
      expect(toate.flatMap(e => e.coduriNerezolvate).sort()).toEqual([...L.nerezolvate].sort())
      expect(sumaPe([...r.echipe, r.faraSudor], e => e.facute)).toBe(L.inregistrate)
      // pe tronson: Σ tronsoane (cele cu număr unic) + neatribuibile = lucrare
      const tr = [...r.tronsoane.filter(t => t.ndt).map(t => t.ndt), r.tronsoaneNeatribuibile]
      for (const k of ['controlate', 'respinsePrim', 'refacuteAcceptate', 'eliminate', 'faraInregistrare']) expect(sumaPe(tr, t => t[k])).toBe(L[k])
      for (const k of ['nerezolvate', 'deVerificat', 'primNeclar']) expect(tr.flatMap(t => t[k]).sort()).toEqual([...L[k]].sort())
      if (r.neatribuibile.motive.cheieComuna && r.tronsoaneNeatribuibile.motive.numarComun) cuAmbigue++
      if (L.primNeclar.length) cuNeclare++
    }
    // datele chiar conțin cazurile grele (altfel invariantele ar trece în gol)
    expect(cuAmbigue).toBeGreaterThan(10)
    expect(cuNeclare).toBeGreaterThan(10)
  })
  it('rezultatul nu se schimbă la permutarea rândurilor, a sudurilor, a tronsoanelor și a id-urilor (rânduri + buletine)', () => {
    for (const s of SEMINTE) {
      const d = dateAleatoare(s)
      for (const m of ['PA-UT', 'PM']) {
        const baza = JSON.stringify(calculeazaSuduri(d, m))
        for (const p of [1, 2, 3]) expect(JSON.stringify(calculeazaSuduri(permuta(d, s * 13 + p), m))).toBe(baza)
      }
    }
  })
})

describe('r2 — citirea în paralel (aceeași garanție de completitudine) + progres', () => {
  const P = { id: 25, cod_intern: 'TST-25' }
  it('inParalel: cel mult n deodată, rezultatele în ordinea listei, eroarea se aruncă', async () => {
    let acum = 0, max = 0
    const out = await inParalel([...Array(11).keys()], async x => { acum++; max = Math.max(max, acum); await new Promise(r => setTimeout(r, 3 + (x % 3))); acum--; return x * 2 })
    expect(out).toEqual([...Array(11).keys()].map(x => x * 2))
    expect(max).toBe(CONCURENTA)
    await expect(inParalel([1, 2, 3], async x => { if (x === 2) throw new Error('pica'); return x })).rejects.toThrow('pica')
  })
  it('id-uri rare și inegale (goluri, salturi mari): toate rândurile, pe felii de id-uri citite în paralel; progresul ajunge la total', async () => {
    const rows = []
    for (let i = 0; i < 3200; i++) rows.push({ id: i < 3000 ? 1 + i * 7 : 5000000 + i, v: i })
    const c = clientFals({ t: rows, 't#count': rows.length })
    let pagini = 0, total = null
    const r = await citesteToateKeyset(() => c.from('t').select('id,v'), () => c.from('t').select('id', { count: 'exact', head: true }), 'rânduri', n => { pagini += n }, n => { total = n })
    expect(r.map(x => x.id)).toEqual(rows.map(x => x.id))
    expect(total).toBe(3200)
    expect(pagini).toBe(3200)
    // proba inversă: chiar s-au folosit felii (lt / gte pe id), nu o singură citire secvențială
    expect(c.apeluri.filter(a => a.filtre.some(f => f[0] === 'lt' && f[1] === 'id')).length).toBeGreaterThan(0)
    expect(new Set(c.apeluri.filter(a => a.filtre.some(f => f[1] === 'id')).map(a => JSON.stringify(a.filtre))).size).toBeGreaterThanOrEqual(3)
  })
  it('rând nou cu id peste capătul citit la început (apărut între cereri, numărat de server): ultima felie e deschisă, rândul e citit', async () => {
    const rows = Array.from({ length: 2500 }, (_, i) => ({ id: i + 1 }))
    // cererea capătului de sus (ordine descrescătoare) încă nu vede rândurile 2401–2500; numărarea și paginile le văd
    // (100 de rânduri noi: rotunjirea lățimii feliilor nu le mai poate acoperi din întâmplare)
    const c = clientFals({ t: st => (st.ordini?.[0] === 'id' && st.ordineId === 'desc' ? rows.slice(0, 2400) : rows), 't#count': rows.length })
    const r = await citesteToateKeyset(() => c.from('t').select('id'), () => c.from('t').select('id', { count: 'exact', head: true }), 'rânduri')
    expect(r).toHaveLength(2500)
    expect(r.at(-1).id).toBe(2500)
  })
  it('L23 — server cu plafon sub 1000 (300 pe pagină): pagina scurtă NU încheie citirea; numărul nepotrivit → feliile continuă până la pagina goală', async () => {
    const rows = Array.from({ length: 1500 }, (_, i) => ({ id: i + 1 }))
    const plafon300 = st => {
      let o = rows
      for (const [op, k, v] of st.filtre) if (k === 'id' && (op === 'gte' || op === 'lt')) o = o.filter(x => (op === 'gte' ? x.id >= v : x.id < v))
      if (st.ordineId === 'desc') o = o.slice().reverse()
      if (st.gt) o = o.filter(x => x.id > st.gt[1])
      return o.slice(0, 300)
    }
    const c = clientFals({ t: plafon300, 't#count': rows.length })
    const r = await citesteToateKeyset(() => c.from('t').select('id'), () => c.from('t').select('id', { count: 'exact', head: true }), 'rânduri')
    expect(r.map(x => x.id)).toEqual(rows.map(x => x.id))
    // citirea chiar a mers până la pagina goală (cereri cu cursorul gt după prima pagină scurtă)
    expect(c.apeluri.filter(a => a.tabel === 't' && a.gt).length).toBeGreaterThanOrEqual(2)
    // proba inversă: tot nepotrivit la final (server care numără un rând în plus) → eroare, nu listă tăiată
    const c2 = clientFals({ t: plafon300, 't#count': 1501 })
    await expect(citesteToateKeyset(() => c2.from('t').select('id'), () => c2.from('t').select('id', { count: 'exact', head: true }), 'rânduri')).rejects.toThrow(/citire incompletă: 1500 din 1501/)
  })
  it('număr de pe server diferit (rând apărut / dispărut în timpul citirii): eroare, nu listă tăiată', async () => {
    const rows = Array.from({ length: 2100 }, (_, i) => ({ id: i + 1 }))
    for (const n of [2099, 2101]) {
      const c = clientFals({ t: rows, 't#count': n })
      await expect(citesteToateKeyset(() => c.from('t').select('id'), () => c.from('t').select('id', { count: 'exact', head: true }), 'rânduri')).rejects.toThrow(/citire incompletă: 2100 din/)
    }
  })
  it('citesteSuduri: progresul raportat (suduri și rânduri de buletin, cu totalurile), 450 de buletine pe bucăți paralele', async () => {
    const suduri = Array.from({ length: 2500 }, (_, i) => sud(i + 1, 11, i + 1, 'AA'))
    const buletine = Array.from({ length: 450 }, (_, i) => bul(i + 1, 'PA-UT'))
    const randuri = Array.from({ length: 2300 }, (_, i) => ({ id: i + 1, buletin_id: (i % 450) + 1, stare_cod: 'ok', tronson_nr: 1, nr: i + 1, sufix: '', refacuta: false, remediere: 0, rezultat: 'acceptat', data_inspectie: '2026-11-01' }))
    const peB = st => { const ids = new Set(st.filtre.find(f => f[0] === 'in' && f[1] === 'buletin_id')[2]); return randuri.filter(r => ids.has(r.buletin_id)) }
    const c = clientFals({ 'rpc:fn_izo_citire': true, 'rpc:fn_sud_drept': true, executie_tronsoane: [T1], izo_suduri: suduri, 'izo_suduri#count': 2500,
      sud_buletine: buletine, sud_buletin_randuri: peB, 'sud_buletin_randuri#count': st => peB(st).length, sud_suduri_eliminate: [],
      ctc_sudura_executii: [], ctc_sudura_sudori: [], ctc_poansoane: [] })
    const pasi = []
    const d = await citesteSuduri(c, P, { onProgres: p => pasi.push(p) })
    expect(d.suduri).toHaveLength(2500)
    expect(d.ndt.randuri).toHaveLength(2300)
    expect(new Set(d.ndt.randuri.map(r => r.id)).size).toBe(2300)
    expect(pasi.at(-1)).toEqual({ suduri: { citite: 2500, total: 2500 }, randuri: { citite: 2300, total: 2300 } })
    expect(pasi.length).toBeGreaterThan(4)
    expect(textProgres(pasi.at(-1))).toBe('suduri 2.500 din 2.500 · rânduri de buletin 2.300 din 2.300')
    expect(textProgres({ suduri: { citite: 1000, total: null }, randuri: { citite: 0, total: null } })).toBe('suduri 1.000 · rânduri de buletin 0')
    // 3 bucăți de buletine (200 + 200 + 50), toate citite
    expect(new Set(c.apeluri.filter(a => a.tabel === 'sud_buletin_randuri').map(a => JSON.stringify(a.filtre.find(f => f[1] === 'buletin_id')[2]))).size).toBe(3)
  })
  it('o bucată de rânduri incompletă: arhiva NDT = eroare (nu rezultat parțial), chiar dacă celelalte bucăți au mers', async () => {
    const buletine = Array.from({ length: 250 }, (_, i) => bul(i + 1, 'PA-UT'))
    const randuri = Array.from({ length: 500 }, (_, i) => ({ id: i + 1, buletin_id: (i % 250) + 1, stare_cod: 'ok', tronson_nr: 1, nr: i + 1, sufix: '', refacuta: false, remediere: 0, rezultat: 'acceptat', data_inspectie: '2026-11-01' }))
    const peB = st => { const ids = new Set(st.filtre.find(f => f[0] === 'in' && f[1] === 'buletin_id')[2]); return randuri.filter(r => ids.has(r.buletin_id)) }
    const c = clientFals({ 'rpc:fn_izo_citire': true, 'rpc:fn_sud_drept': true, executie_tronsoane: [T1], izo_suduri: [], 'izo_suduri#count': 0,
      sud_buletine: buletine, sud_buletin_randuri: peB, 'sud_buletin_randuri#count': st => peB(st).length + (st.filtre.find(f => f[1] === 'buletin_id')[2].includes(201) ? 1 : 0),
      sud_suduri_eliminate: [], ctc_sudura_executii: [], ctc_sudura_sudori: [], ctc_poansoane: [] })
    const d = await citesteSuduri(c, P)
    expect(d.ndt).toMatchObject({ stare: 'eroare' })
    expect(d.ndt.mesaj).toMatch(/citire incompletă/)
  })
})

describe('r3 (review r2 #1566)', () => {
  it('P1: număr comun la două tronsoane, sudura înregistrată doar la unul → tot „neatribuibile” pe echipă', () => {
    const TA = { id: 21, cod: 'T1 A', ordine: 1 }, TB = { id: 22, cod: 'T1 B', ordine: 2 }
    const ndt = { suduri: [sud(1, 21, 1, 'AA')], buletine: [bul(1, 'PA-UT')], randuri: [rand(1, 1, 1, 'respins', '2026-12-01')] }
    const r = calculeazaSuduri(raw({ tronsoane: [TA, TB], ...ndt }))
    expect(r.echipe.find(x => x.echipa === 'AA')).toMatchObject({ facute: 1, controlate: 0, respinse: 0, nerezolvate: 0 })
    expect(r.neatribuibile).toMatchObject({ controlate: 1, respinse: 1, nerezolvate: 1 })
    // proba inversă: fără al doilea tronson cu același număr, controlul e al echipei
    expect(calculeazaSuduri(raw({ tronsoane: [TA], ...ndt })).echipe.find(x => x.echipa === 'AA')).toMatchObject({ controlate: 1, respinse: 1 })
  })
  it('P2: rând apărut după numărare, pe server cu plafon 800 → eroare, nu listă fără el', async () => {
    const rows = Array.from({ length: 1601 }, (_, i) => ({ id: i + 1 }))
    const srv = st => {
      let o = st.ordineId === 'desc' ? rows.slice(0, 1600).reverse() : rows
      for (const [op, k, v] of st.filtre) if (k === 'id') o = o.filter(x => (op === 'gte' ? x.id >= v : op === 'lt' ? x.id < v : true))
      if (st.gt) o = o.filter(x => x.id > st.gt[1])
      return o.slice(0, 800)
    }
    const c = clientFals({ t: srv, 't#count': 1600 })
    await expect(citesteToateKeyset(() => c.from('t').select('id'), () => c.from('t').select('id', { count: 'exact', head: true }), 'rânduri')).rejects.toThrow(/citire incompletă: 1601 din 1600/)
  })
  it('P2: pe toată citirea cardului, cel mult LIMITA_CERERI cereri deodată (și chiar se ajunge la limită)', async () => {
    let acum = 0, max = 0
    const buletine = Array.from({ length: 900 }, (_, i) => bul(i + 1, 'PA-UT'))
    const randuri = Array.from({ length: 9000 }, (_, i) => ({ id: i + 1, buletin_id: (i % 900) + 1, stare_cod: 'ok', tronson_nr: 1, nr: i + 1, sufix: '', refacuta: false, remediere: 0, rezultat: 'acceptat', data_inspectie: '2026-11-01' }))
    const peB = st => { const ids = new Set(st.filtre.find(f => f[0] === 'in' && f[1] === 'buletin_id')[2]); return randuri.filter(r => ids.has(r.buletin_id)) }
    const c = clientFals({ 'rpc:fn_izo_citire': true, 'rpc:fn_sud_drept': true, executie_tronsoane: [T1], izo_suduri: Array.from({ length: 4500 }, (_, i) => sud(i + 1, 11, i + 1, 'AA')), 'izo_suduri#count': 4500,
      sud_buletine: buletine, sud_buletin_randuri: peB, 'sud_buletin_randuri#count': st => peB(st).length, sud_suduri_eliminate: [], ctc_sudura_executii: [], ctc_sudura_sudori: [], ctc_poansoane: [] },
    { intarziere: async () => { acum++; max = Math.max(max, acum); await new Promise(r => setTimeout(r, 2)); acum-- } })
    const d = await citesteSuduri(c, { id: 25 })
    expect(d.suduri).toHaveLength(4500); expect(d.ndt.randuri).toHaveLength(9000)
    expect(max).toBe(LIMITA_CERERI)
  })
})
