import { strict as assert } from 'node:assert'
import { PDFDocument, PDFName } from 'npm:pdf-lib@1.17.1'
import { parseazaToUnicode, textDinContinut, textPagini } from './pdfText.ts'
import { clasificaPaginaText } from './antet.ts'
import { pdfDinPagini } from './fixturi_pdf.ts'

Deno.test('textul paginilor unui PDF exportat (Helvetica / WinAnsi): antetul anexei și titlul raportului se recunosc', async () => {
  const b = await pdfDinPagini([['PHASED ARRAY ULTRASONIC TESTING REPORT', 'Report no. 331'], ['Annex no. 1 to Report no. 331 / 12.11.2026 (page 1/1)', 'GAZPET TR12 S126  Accepted'], []])
  const t = textPagini(await PDFDocument.load(b))
  assert.equal(t.length, 3)
  assert.match(t[0].text, /PHASED ARRAY ULTRASONIC TESTING REPORT/)
  assert.match(t[1].text, /Annex no\. 1 to Report no\. 331 \/ 12\.11\.2026 \(page 1\/1\)/)
  assert.equal(t[2].text.trim(), '')
  assert.deepEqual(t.map(x => clasificaPaginaText(x).tip), ['raport', 'anexa', 'fara_text'])
})

Deno.test('ToUnicode: bfchar + bfrange (destinație simplă și listă), cod pe 2 octeți (Type0)', () => {
  const cmap = `/CIDInit /ProcSet findresource begin
begincmap
1 begincodespacerange <0000> <FFFF> endcodespacerange
2 beginbfchar <0003> <0020> <0010> <0041> endbfchar
2 beginbfrange <0011> <0013> <0042> <0020> <0021> [<004D> <0054>] endbfrange
endcmap`
  const h = parseazaToUnicode(cmap)
  assert.equal(h.octeti, 2)
  assert.equal(h.harta.get(0x10), 'A'); assert.equal(h.harta.get(0x13), 'D'); assert.equal(h.harta.get(0x21), 'T'); assert.equal(h.harta.get(0x03), ' ')
  const fonturi = new Map([['/F1', { octeti: 2, harta: h.harta }]])
  const cont = new TextEncoder().encode('BT /F1 9 Tf 10 10 Td <00100011001200130003> Tj [<0020>-50<0021>] TJ ET')
  assert.equal(textDinContinut(cont, fonturi).replace(/\s+/g, ' ').trim(), 'ABCD MT')
})

Deno.test('șiruri literale: escape-uri octale, paranteze imbricate, spațiere TJ mare = spațiu; imagine inline sărită', () => {
  const f = new Map([['/F1', { octeti: 1, harta: null }]])
  const cont = new TextEncoder().encode('BT /F1 9 Tf (Report \\(no.\\) 3\\0631) Tj 0 -12 Td [(Annex)-300(no.)] TJ ET BI /W 2 /H 2 /BPC 8 /CS /G ID \x00\xff(Tj) EI BT (gata) Tj ET')
  const t = textDinContinut(cont, f).replace(/\s+/g, ' ').trim()
  assert.equal(t, 'Report (no.) 331 Annex no. gata')
})

Deno.test('un cod pe 2 octeți fără hartă nu inventează caractere; textul fără ToUnicode pe font simplu = Latin-1', () => {
  const f = new Map([['/F2', { octeti: 2, harta: null }], ['/F1', { octeti: 1, harta: null }]])
  assert.equal(textDinContinut(new TextEncoder().encode('BT /F2 9 Tf <00410042> Tj ET'), f).trim(), '')
  assert.equal(textDinContinut(new TextEncoder().encode('BT /F1 9 Tf <4142> Tj ET'), f).trim(), 'AB')
})

Deno.test('conținutul unei pagini care referă un obiect lipsă = pagină fără text (nu excepție, nu text inventat)', async () => {
  const d = await PDFDocument.create()
  const p = d.addPage([100, 100])
  // conținut care referă un obiect inexistent: decodarea pică → pagina iese cu eroare
  p.node.set(PDFName.of('Contents'), d.context.obj([d.context.nextRef()]))
  const t = textPagini(await PDFDocument.load(await d.save()))
  assert.equal(t.length, 1)
  assert.equal(t[0].text, '')
})
