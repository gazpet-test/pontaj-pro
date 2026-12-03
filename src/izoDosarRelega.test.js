// Teste pentru logica pură a re-legării (src/lib/izoDosarRelega.js): forma răspunsurilor (L18), tranzițiile, mesajele erorilor (L05).
// Fixturile = contractul din docs/ctc/S1_IMPORT_SUDURI_DOSAR.md §7, scrise de mână (L25); date inventate (doar coduri).
import { describe, it, expect } from 'vitest'
import { relegaPlanAreForma, relegaRezultatAreForma, mapeazaEroareRelega, listaTranzitii, etichetaLegatura, departajari } from './lib/izoDosarRelega.js'

const Z = { teava: 0, bucata: 0, nerezolvata: 0, ambigua: 0, fara_serie: 0 }
const PLAN = () => ({
  tronson_nr: 5, amprenta: 'e'.repeat(64),
  numar: { total: 4, schimbate: 2, neschimbate: 2 },
  inainte: { ...Z, nerezolvata: 3, fara_serie: 1 }, dupa: { ...Z, teava: 1, ambigua: 1, nerezolvata: 1, fara_serie: 1 },
  tranzitii: { 'nerezolvata>teava': 1, 'nerezolvata>ambigua': 1 },
  randuri: [
    { dosar_id: 11, sudura_id: 101, cheie: 'T5S1', rand: 14, serie: '254CA00001', din: { legatura: 'nerezolvata', teava_id: null, bucata_id: null, cod_pachet: null }, in: { legatura: 'teava', teava_id: 9, bucata_id: null, cod_pachet: 'T5S1' } },
    { dosar_id: 12, sudura_id: 102, cheie: 'T5S2', rand: 15, serie: '254CA00004', din: { legatura: 'nerezolvata', teava_id: null, bucata_id: null, cod_pachet: null }, in: { legatura: 'ambigua', teava_id: null, bucata_id: null, cod_pachet: null } }],
  avertismente: [{ cod: 'serie_ambigua_pachete', detaliu: '254CA00004', rand: 15, cheie: 'T5S2', sudura_id: 102 }],
})

describe('relegaPlanAreForma', () => {
  it('acceptă previzualizarea completă și coerentă (și fără nicio schimbare)', () => {
    expect(relegaPlanAreForma(PLAN())).toBe(true)
    expect(relegaPlanAreForma({ ...PLAN(), numar: { total: 4, schimbate: 0, neschimbate: 4 }, dupa: PLAN().inainte, tranzitii: {}, randuri: [], avertismente: [] })).toBe(true)
    // același tip, altă țeavă / alt cod din pachet
    const p = PLAN(); p.numar = { total: 4, schimbate: 1, neschimbate: 3 }; p.inainte = { ...Z, teava: 3, fara_serie: 1 }; p.dupa = { ...p.inainte }; p.tranzitii = { 'teava>teava': 1 }
    p.randuri = [{ ...PLAN().randuri[0], din: { legatura: 'teava', teava_id: 8, bucata_id: null, cod_pachet: 'T5S1' } }]
    expect(relegaPlanAreForma(p)).toBe(true)
  })
  it('refuză lipsurile și incoerențele (eroare ≠ gol, L18)', () => {
    const cazuri = [
      p => { delete p.amprenta }, p => { p.amprenta = 'E'.repeat(64) }, p => { p.tronson_nr = '5' },
      p => { p.numar.total = 5 }, p => { p.numar.schimbate = -1 }, p => { delete p.numar.neschimbate },
      p => { delete p.inainte.bucata }, p => { p.dupa.alta = 0 }, p => { p.inainte.teava = 1 },      // sume diferite de total
      p => { p.tranzitii = { 'nerezolvata>teava': 2 } }, p => { p.tranzitii = { 'nerezolvata>altceva': 1, 'nerezolvata>teava': 1 } }, p => { p.tranzitii = { constructor: 2 } },
      p => { p.randuri.pop() }, p => { p.randuri[0].in.legatura = 'necunoscuta' }, p => { p.randuri[0].in.teava_id = '9' }, p => { p.randuri[1].din = null },
      p => { p.randuri[0].cheie = null }, p => { p.avertismente = null }, p => { p.avertismente[0].cod = 7 }, p => { p.randuri[0].dosar_id = 1.5 },
    ]
    for (const f of cazuri) { const p = PLAN(); f(p); expect(relegaPlanAreForma(p), f.toString()).toBe(false) }
    for (const x of [null, undefined, [], 'text', 0]) expect(relegaPlanAreForma(x)).toBe(false)
  })
})

describe('relegaRezultatAreForma', () => {
  it('relegare_id întreg când s-a scris, null la 0 schimbări', () => {
    expect(relegaRezultatAreForma({ relegare_id: 7, schimbate: 2, numar: { total: 4 } })).toBe(true)
    expect(relegaRezultatAreForma({ relegare_id: '7', schimbate: 2, numar: { total: 4 } })).toBe(true)
    expect(relegaRezultatAreForma({ relegare_id: null, schimbate: 0, numar: { total: 4 } })).toBe(true)
  })
  it('altceva = rezultat nedovedit', () => {
    for (const d of [{ relegare_id: null, schimbate: 2, numar: { total: 4 } }, { relegare_id: 7, schimbate: 0, numar: { total: 4 } }, { relegare_id: 0, schimbate: 1, numar: { total: 4 } },
      { relegare_id: '07', schimbate: 1, numar: { total: 4 } }, { relegare_id: 7, schimbate: '2', numar: { total: 4 } }, { relegare_id: 7, schimbate: 2 }, null, {}])
      expect(relegaRezultatAreForma(d), JSON.stringify(d)).toBe(false)
  })
})

describe('listaTranzitii / etichetaLegatura', () => {
  it('cele mai multe întâi, cu etichete; același tip = altă referință', () => {
    expect(listaTranzitii({ 'nerezolvata>ambigua': 1, 'nerezolvata>teava': 405, 'teava>teava': 2 }).map(t => `${t.text}=${t.n}`))
      .toEqual(['nerezolvată → țeavă (pachet)=405', 'țeavă (pachet): altă țeavă / bucată sau alt cod din pachet=2', 'nerezolvată → serie ambiguă=1'])
    expect(listaTranzitii(null)).toEqual([])
    expect(etichetaLegatura('constructor')).toBe('—')
  })
})

describe('mapeazaEroareRelega', () => {
  it('transportul întâi: fără status / 0 / 5xx = necunoscut, cu îndemnul de a previzualiza din nou', () => {
    for (const st of [null, 0, 502]) {
      const m = mapeazaEroareRelega({ code: '40001', message: 'x' }, st)
      expect(m.tip).toBe('necunoscut'); expect(m.mesaj).toMatch(/previzualizează din nou/)
    }
  })
  it('refuzurile certe (4xx): confirmarea veche, dreptul, funcția lipsă, validarea', () => {
    // confirmarea veche a re-legării = PT412 (HTTP 412, statusul real al căii); 40001 (clasa 40) ar veni ca HTTP 500 → necunoscut
    expect(mapeazaEroareRelega({ code: 'PT412', message: 'izo_dosar: starea' }, 412)).toMatchObject({ tip: 'concurenta' })
    expect(mapeazaEroareRelega({ code: 'PT412' }, 412).mesaj).toMatch(/Nimic nu s-a scris/)
    expect(mapeazaEroareRelega({ code: '40001' }, 500).tip).toBe('necunoscut')
    expect(mapeazaEroareRelega({ code: '42501' }, 403).mesaj).toMatch(/managerul de proiect sau owner-ul/)
    expect(mapeazaEroareRelega({ code: 'PGRST202' }, 404).mesaj).toMatch(/20270133a/)
    // refuzul NOWAIT (rând ținut de o scriere în curs): serverul ridică PT409, pe care PostgREST îl trimite cu HTTP 409 (statusul REAL al căii) →
    // refuz cert, distinct. 55P03 vine de la PostgREST cu HTTP 500 (clasa 55) → rămâne necunoscut, ca orice 5xx; fără status = necunoscut (transportul întâi)
    const OCUPAT = { code: 'PT409', message: 'izo_dosar: ocupat: pachetele proiectului au o modificare in curs; nimic scris, reincearca' }
    expect(mapeazaEroareRelega(OCUPAT, 409)).toMatchObject({ tip: 'ocupat' })
    expect(mapeazaEroareRelega(OCUPAT, 409).mesaj).toMatch(/Nimic nu s-a scris: reîncearcă/)
    expect(mapeazaEroareRelega(OCUPAT, null).tip).toBe('necunoscut')
    expect(mapeazaEroareRelega({ code: '55P03', message: 'canceling statement due to lock timeout' }, 500).tip).toBe('necunoscut')
    expect(mapeazaEroareRelega({ code: '22023', message: 'izo_dosar: motivul re-legarii e obligatoriu (3..500)' }, 400)).toEqual({ tip: 'validare', mesaj: 'motivul re-legarii e obligatoriu (3..500)' })
    expect(mapeazaEroareRelega(null)).toBe(null)
  })
})

describe('departajari (r5: seria pe mai multe poziții = țeavă tăiată; regula e pe server)', () => {
  const A = (cod, rand) => ({ cod, detaliu: 'x', rand, cheie: 'T2S' + rand, sudura_id: rand })
  it('numără legăturile după cod / după lungime și conflictele; textul le spune pe toate', () => {
    const d = departajari([A('departajat_sudura', 1), A('departajat_sudura', 2), A('departajat_lungime', 3), A('serie_ambigua_pachete', 4), A('departajare_conflict', 4), A('cod_diferit_pachet', 3)])
    expect(d).toMatchObject({ sudura: 2, lungime: 1, conflict: 1 })
    expect(d.text).toMatch(/^3 suduri legate prin departajare \(aceeași serie pe mai multe poziții — țeavă tăiată\): 2 după codul sudurii din pachet, 1 după lungime/)
    expect(d.text).toMatch(/1 sudură rămâne ambiguă: codul din pachet și lungimea arată poziții diferite/)
  })
  it('singular; fără departajări = text null (nimic afișat); intrări nevalide ignorate', () => {
    expect(departajari([A('departajat_lungime', 1)]).text).toMatch(/^1 sudură legată prin departajare/)
    expect(departajari([A('serie_ambigua_pachete', 1), A('cod_diferit_pachet', 2)])).toEqual({ sudura: 0, lungime: 0, conflict: 0, text: null })
    expect(departajari(null).text).toBe(null)
    expect(departajari([null, 'x', { cod: 'departajat_sudura' }]).sudura).toBe(1)
  })
})
