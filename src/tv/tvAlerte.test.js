// Regula alertelor (31.12.2026): pe tot ecranul DOAR ITP / RCA expirat la utilajele de pe șantier care nu stau + meteo roșu cu nivel;
// grupate (un ecran pe tip, max. 6 numere + „încă N”, max. 3 ecrane); restul grupat pe slide-ul „Alerte”. Date sintetice.
import { describe, it, expect } from 'vitest'
import { calculeazaAlerte, cheieTipUrgent, meteoRosie, MAX_ECRANE_URGENTE } from './tvAlerte.js'
import { alerteCareIntrerup } from './tvRotatie.js'

const AZI = '2026-12-31'
const TIPURI = [{ id: 1, nume: 'ITP' }, { id: 2, nume: 'R.C.A.' }, { id: 3, nume: 'Rovinietă' }, { id: 4, nume: 'Verificare ISCIR' }]
const activ = (id, x = {}) => ({ id, nr_inmatriculare: `TST-${String(id).padStart(2, '0')}`, stare: 'Functional', ...x })
const doc = (id, active_id, tip_id, data_expirare) => ({ id, active_id, entitate_tip: 'activ', tip_id, data_expirare, fara_expirare: false })

describe('tipurile urgente, după nume (fără diacritice / majuscule / punctuație)', () => {
  it('ITP / RCA recunoscute în orice scriere; altele nu', () => {
    for (const n of ['ITP', 'itp', 'I.T.P.', ' Itp ']) expect(cheieTipUrgent(n)).toBe('itp')
    for (const n of ['RCA', 'r.c.a', 'Rca']) expect(cheieTipUrgent(n)).toBe('rca')
    for (const n of ['Rovinietă', 'CASCO', 'Verificare ISCIR', '', null, 'ITP vechi']) expect(cheieTipUrgent(n)).toBe(null)
  })
  it('meteo roșu DOAR cu nivelul scris', () => {
    expect(meteoRosie({ titlu: 'Cod roșu vânt' })).toBe(false)          // fără nivel = nu (titlul nu e nivel)
    expect(meteoRosie({ titlu: 'x', nivel: 'Roșu' })).toBe(true)
    expect(meteoRosie({ titlu: 'x', nivel: 'red' })).toBe(true)
    expect(meteoRosie({ titlu: 'x', nivel: 'portocaliu' })).toBe(false)
  })
})

describe('ecranele urgente: grupate, cu numere', () => {
  it('ITP expirat la 5 utilaje = UN singur ecran, cu cele 5 numere', () => {
    const active = [1, 2, 3, 4, 5].map(i => activ(i))
    const r = calculeazaAlerte({ docs: active.map(a => doc(a.id, a.id, 1, '2026-12-01')), active, tipuri: TIPURI, idsSantier: active.map(a => a.id), azi: AZI })
    expect(r.urgente).toHaveLength(1)
    expect(r.urgente[0]).toMatchObject({ titlu: 'ITP expirat la 5 utilaje', elemente: ['TST-01', 'TST-02', 'TST-03', 'TST-04', 'TST-05'], rest: 0 })
    expect([r.nrUrgente, r.nrTotal]).toEqual([5, 5])
  })
  it('peste 6 utilaje: 6 numere + „încă N”', () => {
    const active = Array.from({ length: 9 }, (_, i) => activ(i + 1))
    const r = calculeazaAlerte({ docs: active.map(a => doc(a.id, a.id, 2, '2026-12-30')), active, tipuri: TIPURI, idsSantier: active.map(a => a.id), azi: AZI })
    expect(r.urgente[0].titlu).toBe('RCA expirat la 9 utilaje')
    expect(r.urgente[0].elemente).toHaveLength(6); expect(r.urgente[0].rest).toBe(3)
  })
  it('ITP + RCA + meteo roșu = 3 ecrane, în ordinea ITP, RCA, vreme; cel mult 3', () => {
    const active = [activ(1), activ(2)]
    const r = calculeazaAlerte({ docs: [doc(1, 1, 1, '2026-12-01'), doc(2, 2, 2, '2026-12-01')], active, tipuri: TIPURI, idsSantier: [1, 2],
      meteo: { alerte: [{ titlu: 'Vânt puternic', nivel: 'rosu' }, { titlu: 'Ceață' }] }, azi: AZI })
    expect(r.urgente.map(u => u.titlu)).toEqual(['ITP expirat la 1 utilaj', 'RCA expirat la 1 utilaj', 'Avertizare meteo roșie'])
    expect(r.urgente.length).toBeLessThanOrEqual(MAX_ECRANE_URGENTE)
    expect(r.grupuri.find(g => g.cheie === 'meteo')).toMatchObject({ titlu: 'Avertizare meteo', urgent: false, nr: 1 })
  })
})

describe('ce NU intră pe tot ecranul (proba inversă pe fiecare condiție)', () => {
  const baza = () => ({ docs: [doc(1, 1, 1, '2026-12-01')], active: [activ(1)], tipuri: TIPURI, idsSantier: [1], azi: AZI })
  it('cazul de referință chiar e urgent', () => { expect(calculeazaAlerte(baza()).nrUrgente).toBe(1) })
  it('utilaj care NU e pe șantier', () => { expect(calculeazaAlerte({ ...baza(), idsSantier: [] }).nrTotal).toBe(0) })
  it('utilaj care stă în Logistică (în service / nefuncțional / deep sleep / vândut): nicio alertă', () => {
    for (const x of [{ stare: 'In service' }, { stare: 'Nefunctional' }, { deep_sleep: true }, { vandut: true }]) {
      expect(calculeazaAlerte({ ...baza(), active: [activ(1, x)] }).nrTotal).toBe(0)
    }
  })
  it('utilaj trecut nefuncțional în raport: rămâne pe slide, dar NU pe tot ecranul', () => {
    const r = calculeazaAlerte({ ...baza(), stauInRaport: ['1'] })
    expect(r.urgente).toEqual([]); expect(r.nrUrgente).toBe(0); expect(r.nrTotal).toBe(1)
    expect(r.grupuri[0]).toMatchObject({ titlu: 'ITP: expirat (utilaj trecut defect în raport)', prioritate: 'critical', urgent: false })
  })
  it('ITP care expiră (nu expirat) = slide, nu ecran', () => {
    const r = calculeazaAlerte({ ...baza(), docs: [doc(1, 1, 1, '2027-01-04')] })
    expect(r.urgente).toEqual([]); expect(r.grupuri[0].titlu).toBe('ITP: expiră în cel mult 7 zile')
  })
  it('ITP reînnoit (document mai nou pe același utilaj + tip): nicio alertă', () => {
    expect(calculeazaAlerte({ ...baza(), docs: [doc(1, 1, 1, '2026-12-01'), doc(2, 1, 1, '2027-12-01')] }).nrTotal).toBe(0)
  })
  it('rovinietă / verificări expirate: roșu pe slide, grupate, NU pe tot ecranul', () => {
    const active = [activ(1), activ(2), activ(3)]
    const r = calculeazaAlerte({ docs: [doc(1, 1, 3, '2026-12-01'), doc(2, 2, 3, '2026-12-01'), doc(3, 3, 4, '2026-11-01')], active, tipuri: TIPURI, idsSantier: [1, 2, 3], azi: AZI })
    expect(r.urgente).toEqual([])
    expect(r.grupuri.map(g => [g.titlu, g.nr, g.prioritate])).toEqual([['Rovinietă: expirat', 2, 'critical'], ['Verificare ISCIR: expirat', 1, 'critical']])
  })
  it('avertizare meteo fără nivel = slide, nu ecran', () => {
    const r = calculeazaAlerte({ meteo: { alerte: [{ titlu: 'Cod roșu de vânt' }] }, azi: AZI })
    expect(r.urgente).toEqual([]); expect(r.grupuri[0]).toMatchObject({ titlu: 'Avertizare meteo', nr: 1 })
  })
})

describe('lucrarea cu 48 de alerte (31 roșii) din 30.12', () => {
  it('ecranele urgente rămân ≤ 3; reviziile depășite sunt UN rând pe slide, cu număr', () => {
    const active = Array.from({ length: 40 }, (_, i) => activ(i + 1))
    const ids = active.map(a => a.id)
    const logistica = [
      ...Array.from({ length: 26 }, (_, i) => ({ tip: i % 2 ? 'revizie_km' : 'revizie_ore', nivel: 'critic', asset_id: i + 1, mesaj: 'm' })),
      ...Array.from({ length: 10 }, (_, i) => ({ tip: 'revizie_data', nivel: 'aproape', asset_id: i + 27, mesaj: 'm' })),
      { tip: 'telemetrie_veche', nivel: 'urgent', asset_id: 39, mesaj: 'm' },
      { tip: 'revizie_km', nivel: 'critic', asset_id: 999, mesaj: 'alt șantier' },
    ]
    const docs = [...[1, 2, 3, 4, 5].map(i => doc(100 + i, i, 1, '2026-12-01')), ...[6, 7, 8, 9, 10, 11].map(i => doc(200 + i, i, 3, '2027-01-20'))]
    const r = calculeazaAlerte({ docs, active, tipuri: TIPURI, logistica, idsSantier: ids, azi: AZI })
    expect(r.nrTotal).toBe(48)
    expect(alerteCareIntrerup(r.urgente)).toHaveLength(1)                     // înainte: 31 de alerte pe tot ecranul
    expect(r.urgente[0].titlu).toBe('ITP expirat la 5 utilaje')
    expect([r.nrUrgente, r.nrTotal]).toEqual([5, 48])
    expect(r.grupuri.find(g => g.titlu === 'Revizie depășită').nr).toBe(26)
    expect(r.grupuri.map(g => g.titlu)).toEqual(['ITP expirat', 'Revizie depășită', 'Fără date GPS recente', 'Revizie în curând', 'Rovinietă: expiră în cel mult 30 de zile'])
  })
})

describe('review r1 #1565: tipul scris în mai multe feluri', () => {
  it('„ITP” + „I.T.P.” + „RCA” + meteo roșu → 3 ecrane, meteo nu se pierde', () => {
    const active = [1, 2, 3].map(id => ({ id, cod_intern: `TST-${id}`, stare: 'Functional' }))
    const d = (id, tip_id) => ({ id, active_id: id, entitate_tip: 'activ', tip_id, data_expirare: '2026-12-01' })
    const r = calculeazaAlerte({ docs: [d(1, 71), d(2, 72), d(3, 73)], active, tipuri: [{ id: 71, nume: 'ITP' }, { id: 72, nume: 'I.T.P.' }, { id: 73, nume: 'RCA' }],
      idsSantier: [1, 2, 3], azi: '2026-12-31', meteo: { alerte: [{ titlu: 'Viscol', nivel: 'roșu' }] } })
    expect(r.urgente.map(u => u.titlu)).toEqual(['ITP expirat la 2 utilaje', 'RCA expirat la 1 utilaj', 'Avertizare meteo roșie'])
  })
})
