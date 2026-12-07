import { strict as assert } from 'node:assert'
import { PDFDocument } from 'npm:pdf-lib@1.17.1'
import { type AntetNdt, type FelieCitita, MAX_ABATERI_SERIE, MAX_FELII, MAX_INCERT, MAX_MEMORIE_INTREG, PAGINI_FARA_FELII, memorieIntreg, feliiPdf, lipesteFelii, planFelii, verificaSerie } from './felii.ts'
import { textPagini } from './pdfText.ts'
import { criptat, pdfDinPagini } from './fixturi_pdf.ts'

// Valorile așteptate sunt scrise de mână (nu derivate din codul testat).
Deno.test('planFelii: ≤ 3 pagini = o singură citire; 2 pagini pe felie; peste 12 pagini felia crește ca să rămână ≤ 6 felii', () => {
  for (const n of [0, 1, 2, 3, -1, 2.5, NaN]) assert.equal(planFelii(n), null, String(n))
  assert.deepEqual(planFelii(4), [[1, 2], [3, 4]])
  assert.deepEqual(planFelii(7), [[1, 2], [3, 4], [5, 6], [7, 7]])
  assert.deepEqual(planFelii(12), [[1, 2], [3, 4], [5, 6], [7, 8], [9, 10], [11, 12]])
  assert.deepEqual(planFelii(13), [[1, 3], [4, 6], [7, 9], [10, 12], [13, 13]])
  assert.deepEqual(planFelii(40), [[1, 7], [8, 14], [15, 21], [22, 28], [29, 35], [36, 40]])
  // proprietatea, pe toate mărimile: intervale consecutive, acoperă exact 1…n, cel mult MAX_FELII
  for (let n = PAGINI_FARA_FELII + 1; n <= 300; n++) {
    const f = planFelii(n)!
    assert.ok(f.length >= 2 && f.length <= MAX_FELII, `n=${n}`)
    assert.equal(f[0][0], 1); assert.equal(f.at(-1)![1], n)
    for (let i = 1; i < f.length; i++) assert.equal(f[i][0], f[i - 1][1] + 1, `n=${n}`)
  }
})

Deno.test('feliiPdf: paginile copiate exact (textul fiecărei felii); 3 pagini / PDF necitibil = null (o singură citire)', async () => {
  const pagini = Array.from({ length: 5 }, (_, i) => [`PAGINA ${i + 1}`, `rand ${i + 1}`])
  const plan = (await feliiPdf(await pdfDinPagini(pagini)))!
  assert.equal(plan.n, 5)
  assert.deepEqual(plan.felii.map(f => f.pagini), [[1, 2], [3, 4], [5, 5]])
  for (const f of plan.felii) {
    const t = textPagini(await PDFDocument.load(f.bytes)).map(x => /PAGINA (\d+)/.exec(x.text)?.[1])
    assert.deepEqual(t, Array.from({ length: f.pagini[1] - f.pagini[0] + 1 }, (_, i) => String(f.pagini[0] + i)))
  }
  assert.deepEqual(plan.felii.map(f => [f.paginiPdf, f.decalaj]), [[2, 0], [2, 2], [1, 4]])
  assert.equal(plan.mod, 'copiate')
  assert.equal(await feliiPdf(await pdfDinPagini(pagini.slice(0, 3))), null)
  assert.equal(await feliiPdf(new TextEncoder().encode('%PDF-1.7 nu e un PDF')), null)
})

Deno.test('feliiPdf: PDF cu restricții = modul „intreg” (PDF-ul întreg pe fiecare felie, decalaj 0); peste MAX_OCTETI_INTREG = o singură citire', async () => {
  const fara = { useObjectStreams: false }
  const sursa = criptat(await pdfDinPagini(Array.from({ length: 7 }, (_, i) => [`PAGINA ${i + 1}`]), fara))
  const plan = (await feliiPdf(sursa))!
  assert.equal(plan.mod, 'intreg'); assert.equal(plan.n, 7)
  assert.deepEqual(plan.felii.map(f => f.pagini), [[1, 2], [3, 4], [5, 6], [7, 7]])
  for (const f of plan.felii) { assert.equal(f.bytes, sursa); assert.equal(f.paginiPdf, 7); assert.equal(f.decalaj, 0) }
  assert.equal(await feliiPdf(criptat(await pdfDinPagini([['a'], ['b'], ['c']], fara))), null)
  // memoria estimată, calculată de mână pentru 4 felii: octeți × (1 + 4/3 × 9) = 13 × octeți ≤ 64 MiB → PDF ≤ 5.162.220 octeți
  assert.equal(memorieIntreg(3, 4), 39); assert.equal(MAX_MEMORIE_INTREG, 67_108_864)
  const laLimita = new Uint8Array(5_162_220); laLimita.set(sursa)          // umplutură după %%EOF (pdf-lib o ignoră)
  assert.equal((await feliiPdf(laLimita))?.mod, 'intreg')
  const peste = new Uint8Array(5_162_221); peste.set(sursa)
  assert.equal(await feliiPdf(peste), null)
})

const P = (a: number, b: number): [number, number] => [a, b]
Deno.test('verificaSerie: dovedită doar pentru 1…N; goluri, repetări, început ≠ 1, rânduri fără număr = nedovedită, cu locul', () => {
  const pg = (n: number) => Array.from({ length: n }, () => P(1, 2))
  assert.deepEqual(verificaSerie([1, 2, 3], pg(3)), { dovedita: true, ultim: 3, probleme: [] })
  assert.deepEqual(verificaSerie([1, 2, 5], pg(3)), { dovedita: false, ultim: null,
    probleme: ['După nr. crt. 2 (rândul 2, pag. 1–2) urmează 5 (rândul 3, pag. 1–2): lipsesc nr. crt. 3–4.'] })
  assert.deepEqual(verificaSerie([1, 2, 4], pg(3)).probleme, ['După nr. crt. 2 (rândul 2, pag. 1–2) urmează 4 (rândul 3, pag. 1–2): lipsesc nr. crt. 3.'])
  assert.deepEqual(verificaSerie([1, 2, 2], pg(3)).probleme, ['După nr. crt. 2 (rândul 2, pag. 1–2) urmează 2 (rândul 3, pag. 1–2): rând repetat sau în altă ordine.'])
  assert.deepEqual(verificaSerie([2, 3], pg(2)).probleme, ['Seria nr. crt. începe la 2 (rândul 1, pag. 1–2), nu la 1: pot lipsi rânduri înainte.'])
  const f = verificaSerie([1, null, 3], [P(1, 2), P(3, 3), P(3, 3)])
  assert.equal(f.dovedita, false); assert.equal(f.ultim, null)
  assert.deepEqual(f.probleme, ['Completitudine nedovedită: 1 din 3 rânduri fără nr. crt. citit (primul: rândul 2, pag. 3); numără rândurile pe PDF.'])
  assert.equal(verificaSerie([], []).dovedita, false)
  // multe întreruperi: cel mult MAX_ABATERI_SERIE mențiuni + una de total
  const rupt = Array.from({ length: 2 * MAX_ABATERI_SERIE + 3 }, (_, i) => 1 + 2 * i)
  const m = verificaSerie(rupt, pg(rupt.length))
  assert.equal(m.probleme.length, MAX_ABATERI_SERIE + 1)
  assert.equal(m.probleme.at(-1), `Încă ${rupt.length - 1 - MAX_ABATERI_SERIE} întreruperi ale seriei nr. crt.; verifică pe PDF.`)
})

const ANTET = (o: Partial<AntetNdt> = {}): AntetNdt => ({ firma: null, metoda: null, numar: null, data: null, tronson: null, nr_randuri_tiparit: null, partial: false, pagini_necitite: [], ...o })
// felia „copiată”: PDF-ul trimis are doar paginile ei (paginiPdf = b − a + 1, decalaj = a − 1)
const FELIE = (pagini: [number, number], nr: (number | null)[], o: Partial<AntetNdt> = {}, incerte: string[] = [], incertMetoda: string | null = null): FelieCitita =>
  ({ pagini, paginiPdf: pagini[1] - pagini[0] + 1, decalaj: pagini[0] - 1, citire: { antet: ANTET(o), randuri: nr.map(n => ({ cod_raw: `T1S${n}` })), incerte }, nrCrt: nr, incertMetoda })

Deno.test('lipesteFelii: concatenare în ordine, mențiunile feliei cu paginile în față (doar dacă încap întregi), metoda lungă o dată', () => {
  const lung = 'x'.repeat(MAX_INCERT)
  const l = lipesteFelii([
    FELIE(P(1, 2), [], { numar: '331', metoda: 'PA-UT', data: '2026-11-12' }, ['Nr. crt. 1: cod'], 'Antet: metoda tipărită: „M”'),
    FELIE(P(3, 4), [1, 2], { numar: '331' }, [lung], 'Antet: metoda tipărită: „M”'),
    FELIE(P(5, 5), [3], { pagini_necitite: [1], partial: true }),
  ])
  assert.ok(l.ok)
  if (!l.ok) return
  assert.deepEqual(l.citire.randuri.map(r => r.cod_raw), ['T1S1', 'T1S2', 'T1S3'])
  assert.equal(l.citire.antet.numar, '331'); assert.equal(l.citire.antet.metoda, 'PA-UT'); assert.equal(l.citire.antet.data, '2026-11-12')
  assert.deepEqual(l.citire.incerte, ['Pag. 1–2: Nr. crt. 1: cod', lung, 'Antet: metoda tipărită: „M”',
    'Sfârșitul tabelului nu e dovedit (niciun total tipărit citit): ultimul nr. crt. citit e 3; verifică pe PDF că nu urmează alte rânduri.'])
  assert.deepEqual(l.citire.pagini_necitite, [5]); assert.deepEqual(l.citire.antet.pagini_necitite, [5])
  assert.equal(l.citire.partial, true); assert.equal(l.citire.antet.partial, true)
  assert.equal(l.citire.antet.nr_randuri_tiparit, null)     // fără total tipărit: necunoscut (nu se fabrică din rândurile citite)
  // pagină necitită în afara PDF-ului trimis = refuz (nu se mută tăcut)
  const r = lipesteFelii([FELIE(P(1, 2), [1], { pagini_necitite: [3] })])
  assert.deepEqual(r, { ok: false, detaliu: 'pag. 1–2: pagina necitită 3 nu e în PDF-ul trimis' })
  // modul „intreg” (PDF-ul întreg în fiecare apel, decalaj 0): paginile rămân în numerotarea buletinului, inclusiv una din afara feliei
  const intreg = (pagini: [number, number], nr: number[], pn: number[]): FelieCitita => ({ ...FELIE(pagini, nr, { pagini_necitite: pn }), paginiPdf: 7, decalaj: 0 })
  const li = lipesteFelii([intreg(P(1, 4), [1], [4]), intreg(P(5, 7), [2], [7, 2])])
  assert.ok(li.ok && JSON.stringify(li.citire.pagini_necitite) === '[2,4,7]')
  assert.deepEqual(lipesteFelii([intreg(P(1, 4), [1], [8])]), { ok: false, detaliu: 'pag. 1–4: pagina necitită 8 nu e în PDF-ul trimis' })
  // concordanța unui câmp lung: mențiunea scurtă dacă cea lungă depășește 500
  const f = 'F'.repeat(200)
  const c = lipesteFelii([FELIE(P(1, 2), [1], { firma: f + 'A' }), FELIE(P(3, 4), [2], { firma: f + 'B' }), FELIE(P(5, 6), [3], { firma: f + 'C' })])
  assert.ok(c.ok && c.citire.antet.firma === null && c.citire.incerte.includes('Antet: firma diferă între pagini (pag. 1–2, pag. 3–4, pag. 5–6); verifică pe PDF.'))
})

Deno.test('lipesteFelii (review #1311 r1 P1): coada omisă fără total = parțial; pagină necitită cu steagul fals = parțial; total egal = complet', () => {
  // documentul are 4 rânduri; modelul a omis coada (felia 3–4 goală, partial=false) și nu există total tipărit
  const coada = lipesteFelii([FELIE(P(1, 2), [1, 2]), FELIE(P(3, 4), [])])
  assert.ok(coada.ok && coada.citire.partial === true && coada.citire.antet.nr_randuri_tiparit === null)
  // pagină necitită raportată, dar steagul feliei fals: lipirea impune parțial
  const pn = lipesteFelii([FELIE(P(1, 2), [1, 2], { nr_randuri_tiparit: 2 }), FELIE(P(3, 4), [], { pagini_necitite: [2] })])
  assert.ok(pn.ok && pn.citire.partial === true && JSON.stringify(pn.citire.pagini_necitite) === '[4]')
  // singurul caz complet: serie 1…N + total tipărit = N, nicio pagină necitită, niciun conflict la lipire
  const ok = lipesteFelii([FELIE(P(1, 2), [1, 2], { nr_randuri_tiparit: 3 }), FELIE(P(3, 4), [3])])
  assert.ok(ok.ok && ok.citire.partial === false && ok.citire.antet.nr_randuri_tiparit === 3 && ok.citire.incerte.length === 0)
  // conflict de antet (review #1311 r2 P2): parțial, chiar cu seria și totalul în regulă
  const conf = lipesteFelii([FELIE(P(1, 2), [1], { numar: '331', nr_randuri_tiparit: 2 }), FELIE(P(3, 4), [2], { numar: '332' })])
  assert.ok(conf.ok && conf.citire.partial === true && conf.citire.antet.numar === null)
})

Deno.test('lipesteFelii: peste 2000 de mențiuni după lipire = refuz (nu tăiere)', () => {
  const multe = Array.from({ length: 1000 }, (_, i) => `m${i}`)
  const l = lipesteFelii([FELIE(P(1, 2), [1], {}, multe), FELIE(P(3, 4), [2], {}, multe), FELIE(P(5, 6), [4], {})])
  assert.deepEqual(l, { ok: false, detaliu: 'incerte: peste 2000 (după lipirea feliilor)' })
})
