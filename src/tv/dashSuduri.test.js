// Suduri și respingeri (fila „📈 Dashboard”): regulile, fiecare cu proba inversă, pe date SINTETICE (coduri de poanson inventate: AA, BB, CC…).
// Așteptările vin din definiția din brief (nu din cod): nerezolvată = respins confirmat fără „acceptat” ulterior, aceeași cheie și metodă;
// doar buletine confirmate; poansonul e al echipei; procent doar de la 20 de suduri controlate; citire completă peste plafonul de 1000.
import { describe, it, expect } from 'vitest'
import * as XLSXmod from 'xlsx-js-style'
import {
  echipaDinPoanson, calculeazaSuduri, citesteSuduri, textAcoperire, construiesteExcelEchipe, randuriExcel, numeFisierExcel, COLOANE_EXCEL, PRAG_CONTROLATE,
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
    expect(aoa[5]).toEqual(COLOANE_EXCEL)
    expect(aoa[6].slice(0, 6)).toEqual(['AA / BB', 22, 22, 2, 9.1, 2])
    expect(aoa[6][6]).toBe('T1S1, T1S2')
    expect(aoa[7].slice(0, 5)).toEqual(['fără sudor trecut', 1, 0, 0, 'prea puține'])
    expect(randuriExcel(rez)).toHaveLength(2)
    expect(numeFisierExcel('TST/25 Ă', '2026-12-31')).toBe('Suduri_pe_echipe_TST_25_A_2026-12-31.xlsx')
  })
})
