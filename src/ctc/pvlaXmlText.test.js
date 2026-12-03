// Codarea / decodarea textului XML din DOCX (CTC S4, review Jakarinos r18): un singur pas, simetrică.
// Valorile așteptate sunt scrise de mână (L25).
import { describe, it, expect } from 'vitest'
import { decodeazaTextXml, codeazaTextXml, textCdata, esteCaracterXml } from './pvlaXmlText.js'

describe('decodare într-un singur pas', () => {
  it('fiecare referință se înlocuiește o dată; rezultatul nu se mai citește a doua oară', () => {
    const cazuri = [
      ['&#x26;#49;', '&#49;'], ['&amp;#49;', '&#49;'], ['&amp;amp;', '&amp;'], ['&amp;amp;amp;', '&amp;amp;'], ['&#38;amp;', '&amp;'],
      ['&amp;lt;w:t&amp;gt;', '&lt;w:t&gt;'], ['&lt;w:t&gt;', '<w:t>'], ['&#38;#38;', '&#38;'], ['&#x26;amp;#x31;', '&amp;#x31;'],
      ['&quot;&apos;&lt;&gt;&amp;', `"'<>&`], ['&#49;&#x31;&#X31;', '11&#X31;'], ['&#0049;&#x0031;', '11'], ['Ș&#x219;', 'Șș'],
      ['&#x1F600;', String.fromCodePoint(0x1F600)], ['fără referințe', 'fără referințe'], ['', ''],
    ]
    for (const [x, t] of cazuri) {
      const d = decodeazaTextXml(x)
      expect(d.text, x).toBe(t)
      expect(d.invalide, x).toEqual(x === '&#49;&#x31;&#X31;' ? ['&'] : [])
    }
  })

  it('referințele invalide rămân literal și se raportează (nu se ghicesc, nu aruncă)', () => {
    for (const x of ['&foo;', '&nbsp;', '&', '&#49', '&#;', '&#x;', '&#0;', '&#x1F;', '&#xFFFE;', '&#xFFFF;', '&#xD800;', '&#xDFFF;',
      '&#1114112;', '&#x110000;', '&#99999999999;', '&AMP;', '& amp;']) {
      const d = decodeazaTextXml(`a${x}b`)
      expect(d.text, x).toBe(`a${x}b`)
      expect(d.invalide.length, x).toBeGreaterThan(0)
    }
    // limitele: ultimul caracter permis, tab / rând nou / CR ca referință
    expect(decodeazaTextXml('&#x10FFFF;&#9;&#10;&#13;&#xFFFD;')).toEqual({ text: String.fromCodePoint(0x10FFFF) + '\t\n\r' + String.fromCharCode(0xFFFD), invalide: [] })
  })

  it('sfârșitul de rând literal → LF (ca orice cititor XML); CDATA fără decodare', () => {
    expect(decodeazaTextXml('a\r\nb\rc\nd').text).toBe('a\nb\nc\nd')
    expect(textCdata('&#49;&amp;\r\nx')).toBe('&#49;&amp;\nx')
  })
})

describe('codare într-un singur pas, simetrică', () => {
  it('caracterele speciale devin referințe o singură dată', () => {
    expect(codeazaTextXml(`&#49; & &amp; <w:t> "x" 'y'`)).toBe('&amp;#49; &amp; &amp;amp; &lt;w:t&gt; &quot;x&quot; &apos;y&apos;')
    expect(codeazaTextXml('a\r\nb')).toBe('a&#13;\nb')
    expect(codeazaTextXml(null)).toBe('')
  })

  it('dus-întors: decodare(codare(t)) = t; codare(decodare(x)) = x canonic', () => {
    const texte = ['&#49;', '&amp;#49;', '&amp;amp;', '&lt;w:t&gt;', '<w:t>', '&#x26;#49;', '&', '&&;;', 'Nr. &#49; Data 01.10.2025',
      'Ș„”–…', 'a\tb\nc\rd\r\ne', String.fromCodePoint(0x1F600), '<![CDATA[x]]>', ']]>', '&#0;']
    for (const t of texte) {
      const c = codeazaTextXml(t)
      expect(decodeazaTextXml(c), t).toEqual({ text: t, invalide: [] })
      expect(codeazaTextXml(decodeazaTextXml(c).text), t).toBe(c)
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
