import { strict as assert } from 'node:assert'
import { MOTIVE_BLOCANTE, antetAnexa, canonNumar, clasificaPaginaText, grupeazaBuletine, imparteManual, metodaDinCamp, metodaDinPagina, numarRaport, type Pagina, textSuficient } from './antet.ts'
// copia ecranului (L19): aceleași cazuri trebuie să dea aceleași rezultate
import { canonNumar as canonNumarEcran, metodaDinCamp as metodaDinCampEcran } from '../../../src/lib/ndtAntet.js'
import { MOTIVE_BLOCANTE as MOTIVE_BLOCANTE_ECRAN } from '../../../src/izoNdtImparteLogica.js'

const CAZURI = JSON.parse(await Deno.readTextFile(new URL('./cazuri_antet.json', import.meta.url)))

Deno.test('paritate edge ↔ ecran: metoda din câmp, pe tabelul comun (așteptările scrise de mână)', () => {
  for (const [intrare, asteptat] of CAZURI.metoda) {
    assert.equal(metodaDinCamp(intrare), asteptat, `edge: ${intrare}`)
    assert.equal(metodaDinCampEcran(intrare), asteptat, `ecran: ${intrare}`)
  }
  assert.ok(CAZURI.metoda.length >= 20)
})
Deno.test('paritate edge ↔ ecran: forma canonică a numărului', () => {
  for (const [intrare, asteptat] of CAZURI.numar) {
    assert.equal(canonNumar(intrare), asteptat, `edge: ${intrare}`)
    assert.equal(canonNumarEcran(intrare), asteptat, `ecran: ${intrare}`)
  }
  assert.equal(canonNumar(null), null); assert.equal(canonNumar({}), null)
})

Deno.test('paritate edge ↔ ecran: motivele care blochează garda (contradicțiile din PDF)', () => {
  assert.deepEqual([...MOTIVE_BLOCANTE], CAZURI.motive_blocante)
  assert.deepEqual(MOTIVE_BLOCANTE_ECRAN, CAZURI.motive_blocante)
})

Deno.test('numărul raportului din textul paginii (P1 r1): forme EN / RO, zerourile din față, un singur număr distinct; două = ambiguu; negative', () => {
  assert.equal(numarRaport('MAGNETIC PARTICLE TESTING REPORT Report no. 331'), '331')
  assert.equal(numarRaport('PHASED ARRAY ULTRASONIC TESTING REPORT nr. 0331 / 12.11.2026'), '331')
  assert.equal(numarRaport('RAPORT DE EXAMINARE CU PARTICULE MAGNETICE NR: 45'), '45')
  assert.equal(numarRaport('Buletinul nr.7 din 12.11.2026'), '7')
  assert.equal(numarRaport('Report Number 12'), '12')
  assert.equal(numarRaport('Report no. 331 ... Report no. 331'), '331')                 // același număr de două ori = o apariție distinctă
  assert.equal(numarRaport('Report no. 331 ... conform Raport nr. 12'), 'ambiguu')       // două numere diferite = nedecis (L11)
  assert.equal(numarRaport('REPORT 2026 NONDESTRUCTIVE'), null)                          // fără NO / NR: nu se ghicește
  assert.equal(numarRaport('REPORTNO. 5'), null)                                         // cuvinte întregi
  assert.equal(numarRaport('Report no. 1234567'), null)                                  // peste 6 cifre = nu e un număr de buletin
  assert.equal(numarRaport(''), null)
})

Deno.test('antetul anexei: forma completă, fără pagină, ambiguu, dată inexistentă, negative', () => {
  assert.deepEqual(antetAnexa('xx Annex no. 1 to Report no. 0331 / 12.11.2026 (page 1/2) yy'), { numar: '331', data: '2026-11-12', pagina: 1, din: 2 })
  assert.deepEqual(antetAnexa('Annex no.2 to Report no.332/3.11.2026'), { numar: '332', data: '2026-11-03', pagina: null, din: null })
  // același antet de două ori = o singură apariție distinctă; două antete diferite = nedecis (L11)
  assert.deepEqual(antetAnexa('Annex no. 1 to Report no. 331 / 12.11.2026 ... Annex no. 1 to Report no. 331 / 12.11.2026'), { numar: '331', data: '2026-11-12', pagina: null, din: null })
  assert.equal(antetAnexa('Annex no. 1 to Report no. 331 / 12.11.2026 și Annex no. 1 to Report no. 332 / 12.11.2026'), 'ambiguu')
  assert.equal(antetAnexa('Annex no. 1 to Report no. 331 / 31.02.2026'), 'ambiguu')
  assert.equal(antetAnexa('Report no. 331 / 12.11.2026'), null)
  assert.equal(antetAnexa('Annex no. 1 to Report no. 331 / 12.11.26'), null)        // anul cu 2 cifre nu e acceptat
  assert.equal(antetAnexa(''), null)
})

Deno.test('metoda din textul paginii: doar cuvintele lungi; PAUT + MT pe aceeași pagină = nedecis; „ultrasunete” singur = nedecis', () => {
  assert.equal(metodaDinPagina('RAPORT DE EXAMINARE PHASED ARRAY'), 'PA-UT')
  assert.equal(metodaDinPagina('Examinare PA-UT conform SR EN ISO 13588'), 'PA-UT')
  assert.equal(metodaDinPagina('MAGNETIC PARTICLE TESTING REPORT'), 'PM')
  assert.equal(metodaDinPagina('Examinare cu particule magnetice'), 'PM')
  assert.equal(metodaDinPagina('Phased array și magnetic particle'), null)
  assert.equal(metodaDinPagina('Examinare cu ultrasunete'), null)
  assert.equal(metodaDinPagina('ora 3 PM, MT de lucru'), null)                     // siglele scurte nu decid pe pagina întreagă
})

const P = (pagina: number, o: Partial<Pagina> = {}): Pagina => ({ pagina, tip: 'alta', metoda: null, metoda_document: null, numar: null, data: null,
  anexa_pagina: null, anexa_din: null, sursa: 'text', motiv: null, ...o })
const RAP = (pagina: number, metoda: Pagina['metoda'], o: Partial<Pagina> = {}) => P(pagina, { tip: 'raport', metoda, ...o })
const ANX = (pagina: number, numar: string, a: number, din: number, o: Partial<Pagina> = {}) => P(pagina, { tip: 'anexa', numar, data: '2026-11-12', anexa_pagina: a, anexa_din: din, ...o })

Deno.test('granițe: raportul vizual autonom (VT, o pagină, fără anexă) lipit după un PA-UT = buletin separat (Lot 1 / T4, 04.12.2026)', () => {
  const A = (pg: number, nr: string, d: string, o: Partial<Pagina> = {}) => ANX(pg, nr, 2, 2, { data: d, metoda: 'PA-UT', sursa: 'ai', ...o })
  const R = (pg: number, nr: string, d: string) => RAP(pg, 'PA-UT', { numar: nr, data: d, sursa: 'ai' })
  const V = (pg: number, nr: string, d: string) => P(pg, { tip: 'alta', metoda: 'VT', metoda_document: 'Visual inspection of welds report', numar: nr, data: d, sursa: 'ai' })
  // forma exactă a citirii AI din producție (sud_impartiri 5): PA-UT 115 (p7–8), VT 31 (p9), PA-UT 103 (p10–11), VT 25 (p12), PA-UT 97 (p13–14), VT 24 (p15)
  const pag = [R(1, '115', '2026-03-16'), A(2, '115', '2026-03-16'), V(3, '31', '2026-03-16'), R(4, '103', '2025-12-09'), A(5, '103', '2025-12-09'),
    V(6, '25', '2025-12-09'), R(7, '97', '2025-11-27'), A(8, '97', '2025-11-27'), V(9, '24', '2025-11-24')]
  const b = grupeazaBuletine(pag)
  assert.deepEqual(b.map(x => [x.start, x.sfarsit, x.metoda, x.numar]), [[1, 2, 'PA-UT', '115'], [3, 3, 'VT', '31'], [4, 5, 'PA-UT', '103'],
    [6, 6, 'VT', '25'], [7, 8, 'PA-UT', '97'], [9, 9, 'VT', '24']])
  assert.ok(b.every(x => !x.motive.some(m => (MOTIVE_BLOCANTE as readonly string[]).includes(m))))
  // aceeași metodă, alt număr = NU autonom: rămâne în buletinul anexei și e blocant (protecția review-ului #1255 r1 neschimbată)
  const c = grupeazaBuletine([RAP(1, 'PM', { numar: '331' }), ANX(2, '332', 1, 1, { metoda: 'PM' })])
  assert.equal(c.length, 1)
  assert.ok(c[0].motive.includes('numar_raport_diferit_de_anexa'))
  // anexă fără metodă citită: „altă metodă” nu se poate dovedi → nimic despărțit (regula veche)
  const e = grupeazaBuletine([R(1, '115', '2026-03-16'), A(2, '115', '2026-03-16', { metoda: null }), V(3, '31', '2026-03-16')])
  assert.deepEqual(e.map(x => [x.start, x.sfarsit]), [[1, 3]])
  // review r1 P1: raport VT → pagină goală → anexă PM = raportul anexei (contradicție blocantă), nu autonom
  const f = grupeazaBuletine([R(1, '115', '2026-03-16'), A(2, '115', '2026-03-16'), V(3, '261', '2026-03-16'), P(4, { tip: 'fara_text' }),
    ANX(5, '262', 1, 1, { metoda: 'PM', sursa: 'ai' })])
  assert.deepEqual(f.map(x => [x.start, x.sfarsit]), [[1, 2], [3, 5]])
  assert.ok(f[1].motive.includes('metoda_contradictorie'))
  // review r1 P2: o pagină „alta” cu metodă și număr, dar fără titlu de raport (certificat / schiță) nu devine buletin
  const g = grupeazaBuletine([R(1, '115', '2026-03-16'), A(2, '115', '2026-03-16'), P(3, { metoda: 'VT', metoda_document: 'Certificat de calificare VT', numar: '77', sursa: 'ai' })])
  assert.deepEqual(g.map(x => [x.start, x.sfarsit]), [[1, 3]])
  // review r3 P2: „reporting” nu e titlu de raport, iar un certificat nu devine buletin nici cu „report” în titlu
  for (const titlu of ['Visual inspection reporting qualification certificate', 'VT report – certificat de calificare'])
    assert.deepEqual(grupeazaBuletine([R(1, '115', '2026-03-16'), A(2, '115', '2026-03-16'), P(3, { metoda: 'VT', metoda_document: titlu, numar: '77', sursa: 'ai' })])
      .map(x => [x.start, x.sfarsit]), [[1, 3]], titlu)
  // review r2 P1: aceleași protecții la împărțirea MANUALĂ (VT 261 „report” + anexa PM 262 = contradicție)
  const m = imparteManual([R(1, '115', '2026-03-16'), A(2, '115', '2026-03-16'), V(3, '261', '2026-03-16'), ANX(4, '262', 1, 1, { metoda: 'PM', sursa: 'ai' })], [[1, 2], [3, 4]])!
  assert.ok(m[1].motive.includes('metoda_contradictorie'))
  // review r2 P2: pagină „alta” de raport cu numărul unei anexe existente, reluată după anexa ei, nu mută granița
  const h = grupeazaBuletine([R(1, '115', '2026-03-16'), A(2, '115', '2026-03-16'),
    P(3, { metoda: 'PA-UT', metoda_document: 'Phased Array report', numar: '115', data: '2026-03-16', sursa: 'ai' }), R(4, '116', '2026-03-16'), A(5, '116', '2026-03-16')])
  assert.deepEqual(h.map(x => [x.start, x.sfarsit]), [[1, 3], [4, 5]])
  assert.ok(h.every(x => !x.motive.includes('numar_raport_diferit_de_anexa')))
  // pagina „alta” fără număr sau fără metodă nu desparte nimic
  const d = grupeazaBuletine([R(1, '115', '2026-03-16'), A(2, '115', '2026-03-16'), P(3, { metoda: 'VT' }), P(4, { numar: '9' })])
  assert.deepEqual(d.map(x => [x.start, x.sfarsit]), [[1, 4]])
})

Deno.test('granițe: PA-UT (raport + 2 anexe) + PM (raport + 1 anexă) = două buletine, cu metoda și numărul fiecăruia', () => {
  const b = grupeazaBuletine([RAP(1, 'PA-UT', { numar: '331' }), ANX(2, '331', 1, 2), ANX(3, '331', 2, 2), RAP(4, 'PM', { numar: '0332' }), ANX(5, '332', 1, 1)])
  assert.deepEqual(b.map(x => [x.pagini, x.metoda, x.numar, x.data, x.incredere, x.motive]), [
    [[1, 2, 3], 'PA-UT', '331', '2026-11-12', 'text', []],
    [[4, 5], 'PM', '332', '2026-11-12', 'text', []],
  ])
})

Deno.test('granițe: trei buletine; rapoarte pe două pagini; pagina „alta” de după anexă rămâne la buletinul ei', () => {
  const b = grupeazaBuletine([RAP(1, 'PA-UT'), RAP(2, 'PA-UT'), ANX(3, '10', 1, 1), P(4), RAP(5, 'PM'), ANX(6, '11', 1, 1), RAP(7, 'PA-UT'), ANX(8, '12', 1, 2), ANX(9, '12', 2, 2)])
  assert.deepEqual(b.map(x => [x.pagini, x.metoda, x.numar]), [[[1, 2, 3, 4], 'PA-UT', '10'], [[5, 6], 'PM', '11'], [[7, 8, 9], 'PA-UT', '12']])
  // toate paginile, o singură dată (L12)
  assert.deepEqual(b.flatMap(x => x.pagini), [1, 2, 3, 4, 5, 6, 7, 8, 9])
})

Deno.test('granițe: același număr cu altă dată = alt buletin (laboratorul reia numerotarea anual)', () => {
  const b = grupeazaBuletine([ANX(1, '5', 1, 1), ANX(2, '5', 1, 1, { data: '2025-11-12' })])
  assert.equal(b.length, 2)
})

Deno.test('granițe: metode contradictorii, număr diferit pe raport, anexă incompletă — semnalate, nu „rezolvate”', () => {
  const b = grupeazaBuletine([RAP(1, 'PA-UT', { numar: '330', sursa: 'ai' }), ANX(2, '331', 1, 2, { metoda: 'PM', sursa: 'ai' })])
  assert.equal(b.length, 1)
  assert.equal(b[0].metoda, null)
  assert.ok(b[0].motive.includes('metoda_contradictorie'))
  assert.ok(b[0].motive.includes('numar_raport_diferit_de_anexa'))
  assert.ok(b[0].motive.includes('pagini_anexa_incomplete'))
  assert.equal(b[0].incredere, 'scazuta')   // contradicția primează: niciodată „ai / text” fără blocaj
})

Deno.test('P1 r1: raport PM 331 + anexă 332 → numărul anexei, încredere scăzută, motiv explicit; raport fără număr = „numar_raport_necitit”', () => {
  const b = grupeazaBuletine([RAP(1, 'PM', { numar: '331' }), ANX(2, '332', 1, 1)])
  assert.deepEqual(b.map(x => [x.metoda, x.numar, x.incredere, x.motive]), [['PM', '332', 'scazuta', ['numar_raport_diferit_de_anexa']]])
  const n = grupeazaBuletine([RAP(1, 'PM'), ANX(2, '332', 1, 1)])
  assert.deepEqual(n.map(x => [x.numar, x.incredere, x.motive]), [['332', 'text', ['numar_raport_necitit']]])
  const a = grupeazaBuletine([RAP(1, 'PM', { motiv: 'numar_raport_ambiguu' }), ANX(2, '332', 1, 1)])
  assert.deepEqual(a.map(x => [x.incredere, x.motive]), [['scazuta', ['numar_raport_ambiguu']]])
  // fără anexe (citire AI): numerele diferite pe paginile aceluiași raport rămân contradicție, nu se aleg
  const c = imparteManual([RAP(1, 'PM', { numar: '5', sursa: 'ai' }), RAP(2, 'PM', { numar: '6', sursa: 'ai' })], [[1, 2]])!
  assert.deepEqual(c.map(x => [x.numar, x.incredere, x.motive.includes('numar_contradictoriu')]), [[null, 'scazuta', true]])
})

Deno.test('granițe fără anexe (citire AI): fiecare raport cu număr nou începe un buletin; nimic recunoscut = un singur buletin necitit', () => {
  const b = grupeazaBuletine([RAP(1, 'PA-UT', { numar: '331', sursa: 'ai' }), P(2, { sursa: 'ai' }), RAP(3, 'PM', { numar: '332', sursa: 'ai' }), RAP(4, 'PM', { numar: '332', sursa: 'ai' })])
  assert.deepEqual(b.map(x => [x.pagini, x.metoda, x.numar]), [[[1, 2], 'PA-UT', '331'], [[3, 4], 'PM', '332']])
  const nimic = grupeazaBuletine([P(1, { tip: 'fara_text' }), P(2, { tip: 'fara_text' })])
  assert.deepEqual(nimic.map(x => [x.pagini, x.incredere]), [[[1, 2], 'necitit']])
  assert.ok(nimic[0].motive.includes('pagini_fara_text:1,2'))
  assert.deepEqual(grupeazaBuletine([]), [])
})

Deno.test('textul ajunge doar cu text pe TOATE paginile și cel puțin o anexă cu număr + dată', () => {
  assert.equal(textSuficient([RAP(1, 'PA-UT', { numar: '331' }), ANX(2, '331', 1, 1)]), true)
  assert.equal(textSuficient([RAP(1, 'PA-UT', { numar: '330' }), ANX(2, '331', 1, 1)]), true)          // contradicția certă: fără AI, blocaj în gardă
  assert.equal(textSuficient([RAP(1, 'PA-UT'), ANX(2, '331', 1, 1)]), false)                            // numărul raportului necitit → AI
  assert.equal(textSuficient([RAP(1, 'PA-UT', { motiv: 'numar_raport_ambiguu' }), ANX(2, '331', 1, 1)]), false)
  assert.equal(textSuficient([ANX(1, '331', 1, 1)]), true)                                               // fără pagină de raport: nimic de comparat
  assert.equal(textSuficient([RAP(1, 'PA-UT'), ANX(2, '331', 1, 1), P(3, { tip: 'fara_text' })]), false)
  assert.equal(textSuficient([RAP(1, 'PA-UT'), P(2)]), false)
  assert.equal(textSuficient([]), false)
})

Deno.test('clasificarea din text: anexă, raport, pagină scurtă = fără text, eroare de parsare = fără text cu motiv', () => {
  assert.equal(clasificaPaginaText({ pagina: 1, text: 'Annex no. 1 to Report no. 331 / 12.11.2026 (page 1/1) T12S1 Accepted', eroare: null }).tip, 'anexa')
  const r = clasificaPaginaText({ pagina: 1, text: 'PHASED ARRAY ULTRASONIC TESTING REPORT nr. 331', eroare: null })
  assert.deepEqual([r.tip, r.metoda, r.numar, r.motiv], ['raport', 'PA-UT', '331', null])
  const ra = clasificaPaginaText({ pagina: 1, text: 'MAGNETIC PARTICLE TESTING REPORT no. 331, vezi și Report no. 12', eroare: null })
  assert.deepEqual([ra.tip, ra.numar, ra.motiv], ['raport', null, 'numar_raport_ambiguu'])
  assert.equal(clasificaPaginaText({ pagina: 1, text: '  12  ', eroare: null }).tip, 'fara_text')
  const e = clasificaPaginaText({ pagina: 1, text: '', eroare: 'continut_ilizibil' })
  assert.deepEqual([e.tip, e.motiv], ['fara_text', 'continut_ilizibil'])
})

Deno.test('împărțirea dată de om: acoperire exactă; goluri / suprapuneri / depășiri = null', () => {
  const pag = [RAP(1, 'PA-UT'), ANX(2, '331', 1, 1), RAP(3, 'PM'), ANX(4, '332', 1, 1)]
  const b = imparteManual(pag, [[1, 2], [3, 4]])!
  assert.deepEqual(b.map(x => [x.pagini, x.metoda, x.numar]), [[[1, 2], 'PA-UT', '331'], [[3, 4], 'PM', '332']])
  assert.ok(b.every(x => x.motive.includes('impartire_manuala')))
  assert.equal(imparteManual(pag, [[1, 2], [4, 4]]), null)
  assert.equal(imparteManual(pag, [[1, 3], [3, 4]]), null)
  assert.equal(imparteManual(pag, [[1, 5]]), null)
  assert.equal(imparteManual(pag, [[1, 2]]), null)
})
