import { describe, it } from 'vitest'
import assert from 'node:assert/strict'
import {
  ziUtc, zileIntre, adunaZile, dataRo, inSutimi, lipsesteFactura, avizDinObservatii, dataFacturiiDinObservatii,
  observatiiCuAviz, observatiiLibere, gasesteDubluri, fereastraDubluri, textAvertizareDubluri, valideazaFactura,
  notaFactura, construiesteCompletare, aplicaCas, ordoneazaIntrari,
} from './intrariVrac.js'

// Așteptările sunt scrise de mână din cererea lui Răzvan (10.12.2026), nu calculate cu codul testat (L25).

describe('date pe zile (fără fus orar)', () => {
  it('validează zilele reale', () => {
    assert.equal(ziUtc('2026-02-30'), null)
    assert.equal(ziUtc('2026-13-01'), null)
    assert.equal(ziUtc('10.12.2026'), null)
    assert.notEqual(ziUtc('2028-02-29'), null)
  })
  it('numără zilele peste lună și an', () => {
    assert.equal(zileIntre('2026-12-30', '2027-01-02'), 3)
    assert.equal(zileIntre('2026-03-01', '2026-02-27'), -2)
    assert.equal(zileIntre('2026-03-29', '2026-03-30'), 1)   // schimbarea orei de vară nu contează
    assert.equal(zileIntre('x', '2026-01-01'), null)
    assert.equal(adunaZile('2026-12-30', 3), '2027-01-02')
    assert.equal(adunaZile('2026-03-02', -3), '2026-02-27')
    assert.equal(dataRo('2026-12-07'), '07.12.2026')
  })
})

describe('cantități în sutimi', () => {
  it('acceptă cel mult 2 zecimale, refuză restul', () => {
    assert.equal(inSutimi('8000'), 800000)
    assert.equal(inSutimi('7980.5'), 798050)
    assert.equal(inSutimi('0.01'), 1)
    assert.equal(inSutimi(8000), 800000)
    assert.equal(inSutimi('8000.005'), null)
    assert.equal(inSutimi('8.000,5'), null)
    assert.equal(inSutimi('-5'), null)
    assert.equal(inSutimi(''), null)
    assert.equal(inSutimi('1e3'), null)
  })
})

describe('factura lipsă și avizul din observații', () => {
  it('gol, null și spații = lipsește factura', () => {
    assert.equal(lipsesteFactura({ numar_factura: null }), true)
    assert.equal(lipsesteFactura({ numar_factura: '' }), true)
    assert.equal(lipsesteFactura({ numar_factura: '   ' }), true)
    assert.equal(lipsesteFactura({ numar_factura: 'OSC 1234' }), false)
  })
  it('rândul avizului se scrie primul și se citește înapoi', () => {
    assert.equal(observatiiCuAviz('  AV-778 ', ''), 'Aviz nr. AV-778')
    assert.equal(observatiiCuAviz('AV-778', 'livrat seara'), 'Aviz nr. AV-778\nlivrat seara')
    assert.equal(observatiiCuAviz('', '  '), null)
    assert.equal(observatiiCuAviz('', 'doar text'), 'doar text')
    assert.equal(observatiiCuAviz('A\nB', ''), 'Aviz nr. A B')
    assert.equal(avizDinObservatii('Aviz nr. AV-778\nlivrat seara'), 'AV-778')
    assert.equal(avizDinObservatii('livrat seara\r\nAviz nr. 12 / 2026'), '12 / 2026')
    assert.equal(avizDinObservatii('am pus aviz nr. 55 în dosar'), null)   // doar rândul marcat, nu un subșir
    assert.equal(avizDinObservatii(null), null)
  })
  it('data facturii și textul liber', () => {
    const obs = 'Aviz nr. AV-1\nlivrat seara\nFactură completată: data 2026-12-09, cantitate aviz 8.000 L, facturată 7.980 L (diferență −20 L)'
    assert.equal(dataFacturiiDinObservatii(obs), '2026-12-09')
    assert.equal(dataFacturiiDinObservatii('Factură completată: data 2026-12-09'), '2026-12-09')
    assert.equal(dataFacturiiDinObservatii('Factură completată: data 2026-02-30'), null)
    assert.equal(dataFacturiiDinObservatii('Factură completată: data 2026-12-091'), null)
    assert.equal(observatiiLibere(obs), 'livrat seara')
  })
})

describe('dublurile la „Înregistrează achiziția”', () => {
  const intrari = [
    { id: 1, rezervor_id: 1, data_achizitie: '2026-12-07', cantitate_litri: 8000 },
    { id: 2, rezervor_id: 2, data_achizitie: '2026-12-07', cantitate_litri: 8000 },   // alt rezervor
    { id: 3, rezervor_id: 1, data_achizitie: '2026-12-03', cantitate_litri: 8000 },   // 7 zile
    { id: 4, rezervor_id: 1, data_achizitie: '2026-12-09', cantitate_litri: 7900 },   // 1,25% față de 8000
    { id: 5, rezervor_id: 1, data_achizitie: '2026-12-13', cantitate_litri: 8080 },   // exact +1%, +3 zile
  ]
  it('același rezervor, ±3 zile, ±1%', () => {
    const d = gasesteDubluri(intrari, { rezervor_id: 1, data_achizitie: '2026-12-10', cantitate_litri: 8000 })
    assert.deepEqual(d.map(x => x.id), [5, 1])   // 3 zile fiecare; la egalitate cea mai nouă întâi (id 4: −1,25% nu intră)
  })
  it('limitele: 4 zile și 1,01% nu mai sunt dubluri', () => {
    const d = gasesteDubluri([
      { id: 7, rezervor_id: 1, data_achizitie: '2026-12-06', cantitate_litri: 8000 },
      { id: 8, rezervor_id: 1, data_achizitie: '2026-12-10', cantitate_litri: 8080.8 },
      { id: 9, rezervor_id: 1, data_achizitie: '2026-12-10', cantitate_litri: 7920 },
    ], { rezervor_id: '1', data_achizitie: '2026-12-10', cantitate_litri: '8000' })
    assert.deepEqual(d.map(x => x.id), [9])
  })
  it('date sau cantități invalide nu dau nimic', () => {
    assert.deepEqual(gasesteDubluri(intrari, { rezervor_id: 1, data_achizitie: '', cantitate_litri: 8000 }), [])
    assert.deepEqual(gasesteDubluri(intrari, { rezervor_id: 1, data_achizitie: '2026-12-07', cantitate_litri: 0 }), [])
    assert.deepEqual(gasesteDubluri(intrari, { rezervor_id: 1, data_achizitie: '2026-12-06', cantitate_litri: 8000 }, { exceptId: 1 }).map(x => x.id), [3])
  })
  it('fereastra pe server și mesajul', () => {
    assert.deepEqual(fereastraDubluri('2027-01-01'), { de: '2026-12-29', pana: '2027-01-04' })
    assert.equal(fereastraDubluri('2027-02-30'), null)
    assert.equal(
      textAvertizareDubluri([{ data_achizitie: '2026-12-07', cantitate_litri: 8000 }]),
      'Pare aceeași livrare cu intrarea din 07.12.2026 (8.000 L). Dacă ai primit factura pentru ea, folosește „Completează factura” pe acel rând.')
    assert.match(textAvertizareDubluri([{ data_achizitie: '2026-12-07', cantitate_litri: 8000 }, { data_achizitie: '2026-12-08', cantitate_litri: 8000 }]), /Mai sunt 1 intrări/)
    assert.equal(textAvertizareDubluri([]), '')
  })
})

describe('„Completează factura”', () => {
  const intrare = { id: 41, rezervor_id: 1, data_achizitie: '2026-12-07', cantitate_litri: 8000, numar_factura: null, observatii: 'Aviz nr. AV-1', cost_total: null, pret_per_litru: null }
  it('cantitate egală: fără diferență, fără avertizări', () => {
    const v = valideazaFactura({ numar: ' OSC 991 ', data: '2026-12-09', cantitate: '8000', cost: '' }, intrare, '2026-12-10')
    assert.deepEqual(v.erori, [])
    assert.deepEqual(v.avertizari, [])
    assert.equal(v.diferentaSutimi, 0)
    assert.deepEqual(v.valori, { numar: 'OSC 991', data: '2026-12-09', cantitate: 8000, cost: null })
  })
  it('cantitate diferită: diferența exactă, în sutimi', () => {
    const v = valideazaFactura({ numar: 'X', data: '2026-12-09', cantitate: '7980.35', cost: '' }, { ...intrare, cantitate_litri: 8000.1 }, '2026-12-10')
    assert.equal(v.diferentaSutimi, -1975)   // 7980,35 − 8000,10 = −19,75 L
  })
  it('erori: număr gol, dată viitoare / invalidă, cantitate cu 3 zecimale, peste plafon, cost invalid', () => {
    assert.equal(valideazaFactura({ numar: '  ', data: '2026-12-09', cantitate: '8000' }, intrare, '2026-12-10').erori.length, 1)
    assert.equal(valideazaFactura({ numar: 'X', data: '2026-12-11', cantitate: '8000' }, intrare, '2026-12-10').erori[0], 'Data facturii nu poate fi în viitor.')
    assert.equal(valideazaFactura({ numar: 'X', data: '2026-11-31', cantitate: '8000' }, intrare, '2026-12-10').erori[0], 'Alege data facturii.')
    assert.equal(valideazaFactura({ numar: 'X', data: '2026-12-09', cantitate: '8000.123' }, intrare, '2026-12-10').erori.length, 1)
    assert.equal(valideazaFactura({ numar: 'X', data: '2026-12-09', cantitate: '50000.01' }, intrare, '2026-12-10').erori.length, 1)
    assert.equal(valideazaFactura({ numar: 'X', data: '2026-12-09', cantitate: '0' }, intrare, '2026-12-10').erori.length, 1)
    assert.equal(valideazaFactura({ numar: 'X', data: '2026-12-09', cantitate: '8000', cost: '-1' }, intrare, '2026-12-10').erori.length, 1)
    assert.equal(valideazaFactura({ numar: 'A\nB', data: '2026-12-09', cantitate: '8000' }, intrare, '2026-12-10').erori.length, 1)
    assert.equal(valideazaFactura({ numar: 'X'.repeat(101), data: '2026-12-09', cantitate: '8000' }, intrare, '2026-12-10').erori.length, 1)
  })
  it('factura datată înaintea avizului = avertizare, nu eroare', () => {
    const v = valideazaFactura({ numar: 'X', data: '2026-12-05', cantitate: '8000' }, intrare, '2026-12-10')
    assert.deepEqual(v.erori, [])
    assert.deepEqual(v.avertizari, ['Data facturii (05.12.2026) e înaintea datei intrării (07.12.2026).'])
  })
  it('nota din observații păstrează cantitatea avizului când diferă', () => {
    assert.equal(notaFactura('2026-12-09', 8000, 8000), 'Factură completată: data 2026-12-09')
    assert.equal(notaFactura('2026-12-09', 8000, 7980), 'Factură completată: data 2026-12-09, cantitate aviz 8.000 L, facturată 7.980 L (diferență −20 L)')
    assert.equal(notaFactura('2026-12-09', 8000, 8012.5), 'Factură completată: data 2026-12-09, cantitate aviz 8.000 L, facturată 8.012,5 L (diferență +12,5 L)')
  })
  it('UPDATE pe același rând, cu CAS pe ce a citit', () => {
    const { patch, cas } = construiesteCompletare(intrare, { numar: 'OSC 991', data: '2026-12-09', cantitate: 7980, cost: 59850 })
    assert.deepEqual(patch, {
      numar_factura: 'OSC 991',
      cantitate_litri: 7980,
      observatii: 'Aviz nr. AV-1\nFactură completată: data 2026-12-09, cantitate aviz 8.000 L, facturată 7.980 L (diferență −20 L)',
      cost_total: 59850,
      pret_per_litru: 7.5,
    })
    assert.deepEqual(cas, { id: 41, rezervor_id: 1, cantitate_litri: 8000, numar_factura: null, observatii: 'Aviz nr. AV-1' })
    assert.equal(dataFacturiiDinObservatii(patch.observatii), '2026-12-09')
    assert.equal(avizDinObservatii(patch.observatii), 'AV-1')
  })
  it('fără cost nou: costul existent rămâne, prețul pe litru se recalculează pe cantitatea nouă', () => {
    const { patch } = construiesteCompletare({ ...intrare, observatii: null, cost_total: 60000, numar_factura: '' }, { numar: 'F1', data: '2026-12-09', cantitate: 8000, cost: null })
    assert.deepEqual(patch, { numar_factura: 'F1', cantitate_litri: 8000, observatii: 'Factură completată: data 2026-12-09', pret_per_litru: 7.5 })
  })
  it('fără niciun cost: prețul pe litru nu se atinge', () => {
    const { patch, cas } = construiesteCompletare({ ...intrare, numar_factura: '' }, { numar: 'F1', data: '2026-12-09', cantitate: 8000, cost: null })
    assert.equal('pret_per_litru' in patch, false)
    assert.equal('cost_total' in patch, false)
    assert.equal(cas.numar_factura, '')
  })
  it('aplicaCas: null → is, restul → eq', () => {
    const apeluri = []
    const q = { is: (k, v) => (apeluri.push(['is', k, v]), q), eq: (k, v) => (apeluri.push(['eq', k, v]), q) }
    aplicaCas(q, { id: 41, numar_factura: null, observatii: 'a' })
    assert.deepEqual(apeluri, [['eq', 'id', 41], ['is', 'numar_factura', null], ['eq', 'observatii', 'a']])
  })
})

describe('ordinea listei', () => {
  it('cele mai noi primele, apoi id desc', () => {
    const r = ordoneazaIntrari([
      { id: 1, data_achizitie: '2026-12-01' }, { id: 3, data_achizitie: '2026-12-07' }, { id: 2, data_achizitie: '2026-12-07' },
    ])
    assert.deepEqual(r.map(x => x.id), [3, 2, 1])
  })
})
