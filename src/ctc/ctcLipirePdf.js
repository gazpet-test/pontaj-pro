// ════════════════════════════════════════════════════════════════
// ctcLipirePdf.js — lipirea mai multor fișiere (PDF / imagini) într-UN singur PDF, în ordinea aleasă, pentru o poziție a cărții CTC.
// De ce așa: pdf-lib NU merge în frontend pe Vercel (anti-bug CLAUDE.md), deci nu copiem paginile PDF; le randăm cu pdf.js (deja folosit la
// „✂ Pagini”, TKT-2026-0399, cu protecția CVE-2024-4367) și le punem ca imagine (~160 dpi, JPEG) într-un PDF jsPDF, cu mărimea paginii originale.
// Numărul de pagini al documentului = suma EXACTĂ a paginilor citite de pdf.js (nu euristica din octeți) → borderoul numără corect.
// Dependențele de browser (pdf.js, canvas, jsPDF, conversia imaginilor) se primesc ca argumente: logica (ordine, plafoane, numărare, erori) se testează.
// ════════════════════════════════════════════════════════════════
import { MAX_PAGINI_LIPITE, esteImagine, estePdf } from './ctcIncarcare.js'

/**
 * @param {File[]} fisiere — în ordinea din document
 * @param {object} dep
 *   deschide(file) → Promise<{ numPages, destroy? }>        (PDF deschis cu pdf.js; imaginile vin deja convertite de `convertesteImagine`)
 *   convertesteImagine(file) → Promise<File|Blob>            (imaginea → PDF, decizia „TOTUL PDF”)
 *   randeaza(pdf, nr) → Promise<{ jpeg, latime, inaltime, elibereaza? }>   (pagina `nr` ca imagine JPEG, latime / inaltime în pt)
 *   nouPdf(latime, inaltime, orient) → obiect jsPDF;  pdf.addPage([l, h], orient); pdf.addImage(...); pdf.output('blob')
 *   onProgres(k, total), esteValid() — fereastra încă deschisă pe aceeași cerere (L24): fals = oprire fără rezultat
 * @returns {Promise<{ blob, pagini: number, paginiPeFisier: number[] }>}
 */
export async function lipesteFisiere(fisiere, { deschide, convertesteImagine, randeaza, nouPdf, onProgres, esteValid = () => true, plafonPagini = MAX_PAGINI_LIPITE }) {
  const l = fisiere || []
  if (l.length < 2) throw new Error('Lipirea cere cel puțin două fișiere.')
  const deschise = []
  const opreste = () => { const e = new Error('Încărcarea a fost oprită (fereastra s-a închis): nu s-a scris nimic.'); e.abandonat = true; return e }
  try {
    // 1) toate fișierele se deschid și se numără ÎNAINTE de randare: un fișier stricat / parolat sau peste plafon oprește tot (nu un document cu bucăți lipsă)
    for (const f of l) {
      if (!esteValid()) throw opreste()
      let sursa = f
      if (esteImagine(f)) {
        try { sursa = await convertesteImagine(f) } catch (e) { throw new Error(`Imaginea „${f.name}” nu s-a putut converti în PDF (${e?.message || e}).`) }
      } else if (!estePdf(f)) throw new Error(`„${f.name}” nu e PDF sau imagine.`)
      let pdf
      try { pdf = await deschide(sursa) } catch (e) {
        throw new Error(/password/i.test(e?.name || e?.message || '') ? `„${f.name}” e protejat cu parolă: salvează-l fără parolă și încearcă din nou.` : `„${f.name}” nu se poate citi ca PDF (${e?.message || e}).`)
      }
      deschise.push(pdf)
      const n = pdf?.numPages
      if (!Number.isInteger(n) || n < 1) throw new Error(`„${f.name}” nu are pagini care să se poată citi.`)
    }
    const paginiPeFisier = deschise.map(p => p.numPages)
    const total = paginiPeFisier.reduce((s, n) => s + n, 0)
    if (total > plafonPagini) throw new Error(`Fișierele au împreună ${total} pagini; se pot lipi cel mult ${plafonPagini} într-un document. Împarte-le pe două poziții.`)
    // 2) paginile, în ordinea fișierelor și a paginilor din fiecare
    let doc = null, k = 0
    for (let i = 0; i < deschise.length; i++) {
      for (let p = 1; p <= deschise[i].numPages; p++) {
        if (!esteValid()) throw opreste()
        k++
        onProgres && onProgres(k, total)
        let r
        try { r = await randeaza(deschise[i], p) } catch (e) { throw new Error(`Pagina ${p} din „${l[i].name}” nu s-a putut citi (${e?.message || e}): nu am lipit nimic.`) }
        const orient = r.latime > r.inaltime ? 'l' : 'p'
        if (!doc) doc = nouPdf(r.latime, r.inaltime, orient)
        else doc.addPage([r.latime, r.inaltime], orient)
        doc.addImage(r.jpeg, 'JPEG', 0, 0, r.latime, r.inaltime, undefined, 'FAST')
        r.elibereaza && r.elibereaza()
      }
    }
    if (k !== total) throw new Error(`S-au lipit ${k} pagini din ${total}: documentul nu e complet, nu îl încarc.`)
    if (!esteValid()) throw opreste()
    return { blob: doc.output('blob'), pagini: total, paginiPeFisier }
  } finally {
    for (const p of deschise) { try { p?.destroy && p.destroy() } catch (_) { /* eliberare best-effort */ } }
  }
}
