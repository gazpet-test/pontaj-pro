import { strict as assert } from 'node:assert'
import { antetAnexa, canonNumar, clasificaPaginaText, grupeazaBuletine, imparteManual, metodaDinCamp, metodaDinPagina, type Pagina, textSuficient } from './antet.ts'
// copia ecranului (L19): aceleași cazuri trebuie să dea aceleași rezultate
import { canonNumar as canonNumarEcran, metodaDinCamp as metodaDinCampEcran } from '../../../src/lib/ndtAntet.js'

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

Deno.test('granițe: PA-UT (raport + 2 anexe) + PM (raport + 1 anexă) = două buletine, cu metoda și numărul fiecăruia', () => {
  const b = grupeazaBuletine([RAP(1, 'PA-UT'), ANX(2, '331', 1, 2), ANX(3, '331', 2, 2), RAP(4, 'PM'), ANX(5, '332', 1, 1)])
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
  assert.equal(b[0].incredere, 'ai')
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
  assert.equal(textSuficient([RAP(1, 'PA-UT'), ANX(2, '331', 1, 1)]), true)
  assert.equal(textSuficient([RAP(1, 'PA-UT'), ANX(2, '331', 1, 1), P(3, { tip: 'fara_text' })]), false)
  assert.equal(textSuficient([RAP(1, 'PA-UT'), P(2)]), false)
  assert.equal(textSuficient([]), false)
})

Deno.test('clasificarea din text: anexă, raport, pagină scurtă = fără text, eroare de parsare = fără text cu motiv', () => {
  assert.equal(clasificaPaginaText({ pagina: 1, text: 'Annex no. 1 to Report no. 331 / 12.11.2026 (page 1/1) T12S1 Accepted', eroare: null }).tip, 'anexa')
  assert.equal(clasificaPaginaText({ pagina: 1, text: 'PHASED ARRAY ULTRASONIC TESTING REPORT nr. 331', eroare: null }).metoda, 'PA-UT')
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
