// ═══════════════════════════════════════════════════════════════════════════
// pvlaXmlText.js — SCRIEREA textului în XML-ul Word (DOCX): generatorul src/ctc/pvlaDocx.js și unealta șablonului.
// CITIREA nu mai trece pe aici: tot XML-ul din DOCX se citește cu analizorul XML real (src/ctc/pvlaXmlCitire.js, `sax`
// în mod strict — decizia owner-ului 03.12.2026, varianta A). Aici rămân doar:
//  • codarea, într-un singur pas: & < > " ' și CR devin referințe, restul rămâne; un caracter care nu poate exista într-un
//    document XML (control, surogat singur, U+FFFE / U+FFFF) = eroare, nu document stricat;
//  • mulțimea caracterelor permise în XML 1.0 (folosită și de cititor, la verificarea textului dat de analizor);
//  • dus-întors (testat cu analizorul): textDinXml(codeazaTextXml(t)) === t pentru orice text permis.
// ═══════════════════════════════════════════════════════════════════════════

// caracterele permise în XML 1.0 (Char): #x9 | #xA | #xD | [#x20-#xD7FF] | [#xE000-#xFFFD] | [#x10000-#x10FFFF]
export const esteCaracterXml = cp => cp === 0x9 || cp === 0xA || cp === 0xD ||
  (cp >= 0x20 && cp <= 0xD7FF) || (cp >= 0xE000 && cp <= 0xFFFD) || (cp >= 0x10000 && cp <= 0x10FFFF)

const CODARE = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;', '\r': '&#13;' }
const RX_CODARE = /[&<>"'\r]/g

/** Text → text XML (pentru conținutul unui element sau valoarea unui atribut între ghilimele duble), într-un singur pas. */
export function codeazaTextXml(s) {
  const t = String(s ?? '')
  for (const c of t) {
    const cp = c.codePointAt(0)
    if (!esteCaracterXml(cp)) throw new RangeError(`Caracter nepermis într-un document Word (cod ${cp.toString(16).toUpperCase().padStart(4, '0')})`)
  }
  return t.replace(RX_CODARE, c => CODARE[c])
}
