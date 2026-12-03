// Analizorul XML al cititorului DOCX (CTC S4, decizia owner-ului 03.12.2026: varianta A — `sax` în mod strict).
// Valorile așteptate sunt scrise de mână (L25). Cazurile la nivel de PV sunt în pvlaIstoric.test.js („r20: …”).
import { describe, it, expect } from 'vitest'
import { analizeazaXml, analizeazaParte, analizeazaFragmentXml, textDinXml, octetiInText, EroareXml, NS_WORD, PREFIXE_WORD } from './pvlaXmlCitire.js'

const text = el => el.copii.map(c => (c.tip === 'text' ? c.text : c.tip === 'el' ? text(c) : '')).join('')

describe('analizorul: o singură decodare, de analizor', () => {
  it('entitățile: fiecare referință o dată; rezultatul nu se mai citește a doua oară', () => {
    for (const [x, t] of [
      ['&#x26;#49;', '&#49;'], ['&amp;#49;', '&#49;'], ['&amp;amp;', '&amp;'], ['&amp;amp;amp;', '&amp;amp;'], ['&#38;amp;', '&amp;'],
      ['&amp;lt;w:t&amp;gt;', '&lt;w:t&gt;'], ['&lt;w:t&gt;', '<w:t>'], ['&#38;#38;', '&#38;'], ['&#x26;amp;#x31;', '&amp;#x31;'],
      ['&quot;&apos;&lt;&gt;&amp;', `"'<>&`], ['&#49;&#x31;', '11'], ['&#0049;&#x0031;&#x00031;', '111'], ['Ș&#x219;', 'Șș'],
      ['&#x1F600;', String.fromCodePoint(0x1F600)], ['&#x10FFFF;&#9;&#10;&#13;&#xFFFD;', String.fromCodePoint(0x10FFFF) + '\t\n\r' + String.fromCharCode(0xFFFD)],
      ['fără referințe', 'fără referințe'], ['', ''],
    ]) expect(textDinXml(x), x).toBe(t)
  })

  it('referințe invalide = EroareXml (nu se ghicesc, nu rămân literal)', () => {
    for (const x of ['&foo;', '&nbsp;', '&', '&#49', '&#;', '&#x;', '&#0;', '&#x1F;', '&#xFFFE;', '&#xFFFF;', '&#xD800;', '&#xDFFF;',
      '&#1114112;', '&#x110000;', '&#99999999999;', '&AMP;', '&Amp;', '&LT;', '&#X31;', '&#X26;', '& amp;', '&#x-1;', '&#1e2;']) {
      expect(() => textDinXml(`a${x}b`), x).toThrow(EroareXml)
    }
  })

  it('sfârșitul de rând → LF înaintea analizei (XML 1.0 §2.11), inclusiv în CDATA și atribute; „&#13;” rămâne CR', () => {
    expect(textDinXml('a\r\nb\rc\nd')).toBe('a\nb\nc\nd')
    expect(textDinXml('<![CDATA[&#49;&amp;\r\nx]]>')).toBe('&#49;&amp;\nx')
    expect(textDinXml('a&#13;&#10;b')).toBe('a\r\nb')
    const { radacina } = analizeazaXml('<a b="x\r\ny"/>')
    expect(radacina.atribute[0].valoare).toBe('x\ny')
  })

  it('CDATA, comentarii, instrucțiuni: analizorul le deosebește de marcaj', () => {
    const { radacina, instructiuni, comentarii } = analizeazaXml('<?xml version="1.0"?><?p1 a?><r><![CDATA[<x>&amp;</x>]]><!-- <y/> --><?p2 b?>t</r><!--z-->')
    expect(radacina.copii).toEqual([{ tip: 'text', text: '<x>&amp;</x>', cdata: true }, { tip: 'pi', nume: 'p2', corp: 'b' }, { tip: 'text', text: 't', cdata: false }])
    expect(instructiuni.map(i => i.nume)).toEqual(['p1', 'p2'])
    expect(comentarii).toBe(2)
    expect(() => textDinXml('a<!--b-->c')).toThrow(/marcaj/)
    expect(() => textDinXml('a<b/>c')).toThrow(/marcaj/)
  })
})

describe('analizorul: spații de nume, nume, atribute', () => {
  it('elementele poartă spațiul de nume real, oricare ar fi prefixul', () => {
    const { radacina } = analizeazaXml(`<x:a xmlns:x="${NS_WORD[0]}"><b xmlns="${NS_WORD[1]}"><x:c/></b><y:d xmlns:y="urn:q"/></x:a>`)
    const scurt = el => [el.nume, el.local, el.uri]
    expect(scurt(radacina)).toEqual(['x:a', 'a', NS_WORD[0]])
    expect(scurt(radacina.copii[0])).toEqual(['b', 'b', NS_WORD[1]])
    expect(scurt(radacina.copii[0].copii[0])).toEqual(['x:c', 'c', NS_WORD[0]])
    expect(scurt(radacina.copii[1])).toEqual(['y:d', 'd', 'urn:q'])
  })

  it('atributele: ordinea păstrată, spațiul de nume al prefixului, fără spațiul implicit', () => {
    const { radacina } = analizeazaXml(`<w:a xmlns:w="${NS_WORD[0]}" xmlns="urn:implicit" w:val='1' b = "2"/>`)
    expect(radacina.atribute.map(a => [a.nume, a.uri, a.valoare])).toEqual([
      ['xmlns:w', 'http://www.w3.org/2000/xmlns/', NS_WORD[0]], ['xmlns', 'http://www.w3.org/2000/xmlns/', 'urn:implicit'], ['w:val', NS_WORD[0], '1'], ['b', '', '2']])
  })

  it('abateri refuzate (sax în mod strict + verificările modulului)', () => {
    for (const [x, eroare] of [
      ['<a><b></a>', EroareXml], ['<a>', EroareXml], ['<a/><b/>', /al doilea element rădăcină/], ['<a/>x', EroareXml], ['x<a/>', EroareXml],
      ['<a/><![CDATA[x]]>', /CDATA în afara/], ['<a/><![CDATA[]]>', /CDATA în afara/],          // r21: și gol (sax nu dă oncdata)
      ['<a></ a>', /spațiu după „<\/”/], ['<a></\na>', /spațiu după/], ['< a/>', /spațiu după „<”/], ['<a>< b/></a>', /spațiu după/],
      // r22 (Jakarinos r21, P2): CDATA doar cu majuscule; spațiile de nume rezervate; declarația doar cu spațiul XML
      ['<a><![cdata[x]]></a>', /CDATA scris altfel/], ['<a><![CData[]]></a>', /CDATA scris altfel/],
      ['<a xmlns:q="http://www.w3.org/XML/1998/namespace"/>', /spațiu de nume nepermisă/],
      ['<a xmlns:q="http://www.w3.org/2000/xmlns/"/>', /spațiu de nume nepermisă/], ['<a xmlns="http://www.w3.org/XML/1998/namespace"/>', /spațiu de nume nepermisă/],
      ['<a xmlns:xmlns="http://www.w3.org/2000/xmlns/"/>', EroareXml], ['<a xmlns:xml="urn:x"/>', EroareXml], ['<a xmlns:q=""/>', /spațiu de nume nepermisă/],
      [`<?xml version${String.fromCharCode(0xA0)}="1.0"?><a/>`, /nu are forma XML/], [`<?xml version="1.0"${String.fromCharCode(0x2003)}?><a/>`, /nu are forma XML/],
      ['<a><? x?></a>', /spațiu după „<\?”/], ['<a>< !-- x --></a>', /spațiu după/], ['<a>< !----></a>', /spațiu după/], ['<!DOCTYPE a><a/>', /DOCTYPE/], ['<a><!ELEMENT a ANY></a>', /declarație/],
      ['<a><!ENTITY e "x"></a>', EroareXml],   // (sax înghite restul după ghilimele: tot refuzat, cu „Unclosed root tag”)
      ['<a/><!ENTITY e "x">', EroareXml],
      ['<p:a/>', EroareXml], ['<a p:b="1"/>', EroareXml], ['<a b="1" b="2"/>', /atribut dublu/],
      ['<a xmlns:p="urn:x" xmlns:q="urn:x" p:b="1" q:b="2"/>', /atribut dublu/], ['<a:b:c xmlns:a="urn:x"/>', /nume de element/],
      ['<a b:c:d="1" xmlns:b="urn:x"/>', /nume de atribut/], ['<xmlns:a/>', /nume de element/], ['<a b=1/>', EroareXml], ['<a b/>', EroareXml],
      [' <?xml version="1.0"?><a/>', /nu e la începutul/], ['<a/><?xml version="1.0"?>', /nu e la începutul/], ['<?XML version="1.0"?><a/>', /nu e la începutul/],
      ['<?xml encoding="UTF-8"?><a/>', /nu are forma XML/], ['<?xml version="1.0" standalone="yes" encoding="UTF-8"?><a/>', /nu are forma XML/],
      ['<?xml version="1.0" encoding="UTF-16"?><a/>', /codarea UTF-16/], [String.fromCharCode(0xFEFF) + '<a/>', /BOM/],
      [`<a>${String.fromCharCode(0xB)}</a>`, /caracter nepermis/], [`<a b="${String.fromCharCode(0x1F)}"/>`, /caracter nepermis/],
      [`<a>${String.fromCharCode(0xDC00)}</a>`, /caracter nepermis/], ['<a><!-- x -- y --></a>', EroareXml], ['', /fără element rădăcină/],
    ]) expect(() => analizeazaXml(x), x).toThrow(eroare)
    // „<” în text CDATA, comentariu, instrucțiune sau atribut-referință nu e început de marcaj: spațiul după el e permis
    expect(textDinXml('<![CDATA[< a </ b <? c]]>')).toBe('< a </ b <? c')
    const { radacina, comentarii } = analizeazaXml('<a b="&lt; x"><!-- < y --><?p < z?><c >t</c ></a >')
    expect([radacina.atribute[0].valoare, comentarii, text(radacina)]).toEqual(['< x', 1, 't'])
    // martori valizi: CDATA exact, „xml” legat de URI-ul lui, spațiul implicit „dezlegat”, declarația cu tab / rând nou
    expect(textDinXml('<![CDATA[x]]>')).toBe('x')
    expect(analizeazaXml('<a xmlns:xml="http://www.w3.org/XML/1998/namespace"><b xmlns=""/></a>').radacina.copii[0].uri).toBe('')
    expect(analizeazaXml('<?xml version="1.0"\tencoding="UTF-8"\nstandalone="yes" ?><a/>').radacina.nume).toBe('a')
  })

  it('octeții: UTF-8 strict, UTF-16 după BOM, BOM-ul UTF-8 scos', () => {
    expect(octetiInText(new Uint8Array([0xEF, 0xBB, 0xBF, 0x3C, 0x61, 0x2F, 0x3E]))).toEqual({ text: '<a/>', codare: 'utf-8' })
    expect(octetiInText(new Uint8Array([0xFF, 0xFE, 0x3C, 0, 0x61, 0, 0x2F, 0, 0x3E, 0]))).toEqual({ text: '<a/>', codare: 'utf-16le' })
    expect(octetiInText(new Uint8Array([0xFE, 0xFF, 0, 0x3C, 0, 0x61, 0, 0x2F, 0, 0x3E]))).toEqual({ text: '<a/>', codare: 'utf-16be' })
    expect(() => octetiInText(new Uint8Array([0x3C, 0x61, 0xC3, 0x3E]))).toThrow(/UTF-8 valid/)
    expect(analizeazaParte(new Uint8Array([0xEF, 0xBB, 0xBF, 0x3C, 0x61, 0x2F, 0x3E]), 'p').radacina.nume).toBe('a')
    expect(() => analizeazaParte(new Uint8Array([0x3C, 0x61, 0xFF, 0x2F, 0x3E]), 'word/x.xml')).toThrow(/word\/x\.xml/)
  })

  it('fragmentele (teste, unealta șablonului) au prefixele Word declarate; un fragment le poate redeclara', () => {
    const fr = analizeazaFragmentXml('<w:p w14:paraId="1"><w:r><w:t>A</w:t></w:r></w:p><w:p xmlns:w="urn:alt"/>')
    expect(fr.copii.map(c => [c.local, c.uri])).toEqual([['p', PREFIXE_WORD.w], ['p', 'urn:alt']])
    expect(text(fr)).toBe('A')
    expect(() => analizeazaFragmentXml('<zz:p/>')).toThrow(EroareXml)
  })
})
