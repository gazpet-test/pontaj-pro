// Codarea textului la SCRIERE în XML-ul din DOCX (CTC S4): un singur pas, simetrică cu citirea făcută de analizorul XML
// real (src/ctc/pvlaXmlCitire.js). Valorile așteptate sunt scrise de mână (L25).
import { describe, it, expect } from 'vitest'
import { codeazaTextXml, esteCaracterXml } from './pvlaXmlText.js'
import { textDinXml } from './pvlaXmlCitire.js'

describe('codare într-un singur pas, simetrică', () => {
  it('caracterele speciale devin referințe o singură dată', () => {
    expect(codeazaTextXml(`&#49; & &amp; <w:t> "x" 'y'`)).toBe('&amp;#49; &amp; &amp;amp; &lt;w:t&gt; &quot;x&quot; &apos;y&apos;')
    expect(codeazaTextXml('a\r\nb')).toBe('a&#13;\nb')
    expect(codeazaTextXml(null)).toBe('')
  })

  it('dus-întors cu analizorul: citire(codare(t)) = t; codare(citire(x)) = x canonic', () => {
    const texte = ['&#49;', '&amp;#49;', '&amp;amp;', '&lt;w:t&gt;', '<w:t>', '&#x26;#49;', '&', '&&;;', 'Nr. &#49; Data 01.10.2025',
      'Ș„”–…', 'a\tb\nc\rd\r\ne', String.fromCodePoint(0x1F600), '<![CDATA[x]]>', ']]>', '&#0;', '<!-- x -->', '<?x y?>']
    for (const t of texte) {
      const c = codeazaTextXml(t)
      expect(textDinXml(c), t).toBe(t)
      expect(codeazaTextXml(textDinXml(c)), t).toBe(c)
      expect(c.includes('<') || /&(?!amp;|lt;|gt;|quot;|apos;|#13;)/.test(c), t).toBe(false)
    }
  })

  it('caracter care nu poate exista în XML = eroare la scriere (nu document stricat)', () => {
    for (const cp of [0x0, 0x1, 0x8, 0xB, 0x1F, 0xFFFE, 0xFFFF]) expect(() => codeazaTextXml(`a${String.fromCharCode(cp)}b`), String(cp)).toThrow(RangeError)
    expect(() => codeazaTextXml(String.fromCharCode(0xD800))).toThrow(RangeError)   // surogat singur
    expect([0x9, 0xA, 0xD, 0x20, 0xD7FF, 0xE000, 0xFFFD, 0x10000, 0x10FFFF].every(esteCaracterXml)).toBe(true)
    expect([0x0, 0x8, 0xB, 0xC, 0x1F, 0xD800, 0xDFFF, 0xFFFE, 0xFFFF, 0x110000].some(esteCaracterXml)).toBe(false)
  })
})
