// ═══════════════════════════════════════════════════════════════════════════
// pvlaXmlText.js — SINGURUL loc unde textul din XML-ul Word (DOCX) se decodează la citire și se codează la scriere
// (CTC S4: cititorul PV-urilor istorice src/ctc/pvlaIstoric.js, generatorul src/ctc/pvlaDocx.js și unealta șablonului).
//
// Reguli (review Jakarinos r18: „&#x26;#49;” ieșea „1” pentru că entitățile se înlocuiau în mai mulți pași):
//  • decodarea e UN SINGUR PAS, cu o singură expresie: fiecare referință din textul XML (&lt; &gt; &amp; &quot; &apos;,
//    &#NNN; &#xHH;) se înlocuiește o dată, iar rezultatul nu mai e citit a doua oară → „&amp;#49;” rămâne textul „&#49;”;
//  • o referință invalidă (entitate necunoscută, „&” singur, cod de caracter nepermis în XML) NU se ghicește: rămâne
//    literal și se raportează în `invalide` (cititorul o marchează „de verificat”, șablonul o refuză);
//  • sfârșitul de rând scris literal (CR LF / CR) devine LF, ca la orice cititor XML; un CR scris ca referință (&#13;)
//    rămâne CR (regula XML);
//  • codarea e tot UN SINGUR PAS, simetrică: & < > " ' și CR devin referințe, restul rămâne; un caracter care nu poate
//    exista într-un document XML (control, surogat singur, U+FFFE / U+FFFF) = eroare, nu document stricat;
//  • dus-întors: decodeazaTextXml(codeazaTextXml(t)).text === t pentru orice text permis.
// ═══════════════════════════════════════════════════════════════════════════

// caracterele permise în XML 1.0 (Char): #x9 | #xA | #xD | [#x20-#xD7FF] | [#xE000-#xFFFD] | [#x10000-#x10FFFF]
export const esteCaracterXml = cp => cp === 0x9 || cp === 0xA || cp === 0xD ||
  (cp >= 0x20 && cp <= 0xD7FF) || (cp >= 0xE000 && cp <= 0xFFFD) || (cp >= 0x10000 && cp <= 0x10FFFF)

const ENTITATI = { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" }
// o singură expresie pentru tot ce se înlocuiește la citire; „&” care nu începe o referință validă se potrivește singur
const RX_DECODARE = /\r\n?|&(?:#x([0-9A-Fa-f]+);|#([0-9]+);|(lt|gt|amp|quot|apos);)?/g

/** Textul dintre elemente (sau valoarea unui atribut) → { text, invalide: [referințele lăsate literal, în ordine] }. */
export function decodeazaTextXml(s) {
  const invalide = []
  const text = String(s ?? '').replace(RX_DECODARE, (m, hex, zec, nume) => {
    if (m[0] === '\r') return '\n'
    if (nume) return ENTITATI[nume]
    if (hex !== undefined || zec !== undefined) {
      const cifre = (hex ?? zec).replace(/^0+(?=.)/, '')   // zerourile din față sunt permise; > 7 cifre = în afara Unicode
      const cp = cifre.length > 7 ? NaN : parseInt(cifre, hex !== undefined ? 16 : 10)
      if (Number.isFinite(cp) && esteCaracterXml(cp)) return String.fromCodePoint(cp)
    }
    invalide.push(m)
    return m
  })
  return { text, invalide }
}

/** Conținutul unei secțiuni CDATA: fără nicio decodare (doar sfârșitul de rând, ca la orice cititor XML). */
export const textCdata = s => String(s ?? '').replace(/\r\n?/g, '\n')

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
