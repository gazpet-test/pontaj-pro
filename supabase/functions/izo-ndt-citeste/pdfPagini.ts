// izo-ndt-citeste / pdfPagini.ts — copierea unor pagini dintr-un PDF într-un PDF nou (pdf-lib), comună pentru împărțirea dosarelor
// (imparte.ts) și citirea pe felii a buletinelor lungi (felii.ts). Paginile se COPIAZĂ (fără re-scanare), fără metadate noi: aceleași
// pagini = aceeași amprentă. O singură definiție (L19): imparte.ts o reexportă neschimbată.
import { PDFDocument } from 'npm:pdf-lib@1.17.1'

/** pagini = numerele paginilor de copiat, de la 1, în ordinea dorită. */
export async function copiazaPagini(sursa: PDFDocument, pagini: number[]): Promise<Uint8Array> {
  const nou = await PDFDocument.create({ updateMetadata: false })
  const copii = await nou.copyPages(sursa, pagini.map(p => p - 1))
  for (const p of copii) nou.addPage(p)
  return await nou.save({ useObjectStreams: false, addDefaultPage: false })
}
