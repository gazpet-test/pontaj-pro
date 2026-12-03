// Doar pentru teste (nu e importat de index.ts, deci nu intră în funcția publicată): PDF-uri inventate, generate cu pdf-lib.
import { PDFDocument, StandardFonts } from 'npm:pdf-lib@1.17.1'

/** Fiecare pagină = rânduri de text (Helvetica / WinAnsi, ca un export Word / Excel); [] = pagină „scanată” (doar un dreptunghi, fără text). */
export async function pdfDinPagini(pagini: string[][]): Promise<Uint8Array> {
  const d = await PDFDocument.create()
  const f = await d.embedFont(StandardFonts.Helvetica)
  for (const randuri of pagini) {
    const p = d.addPage([595, 842])
    if (!randuri.length) p.drawRectangle({ x: 50, y: 50, width: 400, height: 600, borderWidth: 1 })
    randuri.forEach((r, i) => p.drawText(r, { x: 40, y: 800 - i * 14, size: 9, font: f }))
  }
  return await d.save()
}
