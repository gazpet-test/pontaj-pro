// Doar pentru teste (nu e importat de index.ts, deci nu intră în funcția publicată): PDF-uri inventate, generate cu pdf-lib.
import { PDFDocument, StandardFonts } from 'npm:pdf-lib@1.17.1'

/** Fiecare pagină = rânduri de text (Helvetica / WinAnsi, ca un export Word / Excel); [] = pagină „scanată” (doar un dreptunghi, fără text). */
export async function pdfDinPagini(pagini: string[][], salvare: { useObjectStreams?: boolean } = {}): Promise<Uint8Array> {
  const d = await PDFDocument.create()
  const f = await d.embedFont(StandardFonts.Helvetica)
  for (const randuri of pagini) {
    const p = d.addPage([595, 842])
    if (!randuri.length) p.drawRectangle({ x: 50, y: 50, width: 400, height: 600, borderWidth: 1 })
    randuri.forEach((r, i) => p.drawText(r, { x: 40, y: 800 - i * 14, size: 9, font: f }))
  }
  return await d.save(salvare)
}

/** PDF cu restricții de editare (parola de deschidere goală): dicționarul /Encrypt în trailer, după tabelul xref (offset-urile rămân
 *  valabile), ca în imparte_test.ts. Sursa se salvează cu { useObjectStreams: false } (trailer clasic). pdf-lib refuză să-l deschidă fără ignoreEncryption; conținutul rămâne lizibil pentru modelul fals. */
// Pe OCTEȚI: TextDecoder('latin1') e de fapt windows-1252 (0x80–0x9F devin alte caractere) și ar strica fluxurile comprimate.
// Decodarea servește doar la găsirea poziției (un octet = un caracter), inserarea / scoaterea se face pe octeții originali.
const ENCRYPT = new TextEncoder().encode(' /Encrypt << /Filter /Standard /V 2 /R 3 /P -1340 >> ')
const lipeste = (...p: Uint8Array[]) => { const o = new Uint8Array(p.reduce((s, x) => s + x.length, 0)); let i = 0; for (const x of p) { o.set(x, i); i += x.length } return o }
export function criptat(b: Uint8Array): Uint8Array {
  const m = /trailer\s*<</.exec(new TextDecoder('latin1').decode(b))
  if (!m) throw new Error('fixtura: trailer negăsit')
  const i = m.index + m[0].length
  return lipeste(b.subarray(0, i), ENCRYPT, b.subarray(i))
}
/** Inversul lui `criptat` (doar pentru modelul fals din teste: pdfText nu citește conținutul unui PDF marcat criptat, modelul AI da). */
export function decriptat(b: Uint8Array): Uint8Array {
  const s = new TextDecoder('latin1').decode(b), i = s.indexOf(new TextDecoder().decode(ENCRYPT))
  return i < 0 ? b : lipeste(b.subarray(0, i), b.subarray(i + ENCRYPT.length))
}
