// Generatorul DOCX al PVLA (CTC S4c). Șablon SINTETIC construit în test (firmă, obiectiv și nume inventate).
import { describe, it, expect } from 'vitest'
import JSZip from 'jszip'
import {
  genereazaPvlaDocx, analizeazaSablon, grupeazaPeFisiere, redaCamp, cheieSemnatari, CAMPURI_CORP,
  TEXT_NECUNOSCUT, TEXT_NECOMPLETAT, TEXT_PROIECTANT_ABSENT, AVERTIZARE_CIORNA, EroareDate, EroareSablon,
} from './pvlaDocx.js'
import { citesteDocx, citesteSursa } from './pvlaIstoric.js'

const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:w14="http://schemas.microsoft.com/office/word/2010/wordml" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"'
const run = (t, b = false) => `<w:r><w:rPr>${b ? '<w:b/>' : ''}<w:lang w:val="ro-RO"/></w:rPr><w:t xml:space="preserve">${t}</w:t></w:r>`
const par = (...r) => `<w:p w14:paraId="0000ABCD"><w:pPr><w:jc w:val="both"/></w:pPr>${r.join('')}</w:p>`
const CORP = [
  par(run('PROCES – VERBAL PENTRU VERIFICAREA CALITĂȚII')),
  par(run('LUCRĂRILOR CE DEVIN ASCUNSE')),
  par(run('Nr. ', true), run('{{nr}}', true), run(' Data ', true), run('{{data}}', true)),
  par(run('Faza din lucrare supusă verificării :'), run(' {{faza}}', true)),
  par(run('Elemente de identificare : '), run('{{identificare}}', true)),
  par(run('Verificările s-au făcut pe baza proiectului nr. '), run('{{proiect_nr}}', true), run(' și a planșelor nr. : '), run('{{planse}}', true),
    run(' sau a dispoziției de șantier nr. '), run('{{dispozitie_nr}}'), run(' din data '), run('{{dispozitie_data}}')),
  par(run('Concluzii :'), run(' {{concluzii}}', true)),
  par(run('Se poate trece la : '), run('{{se_poate_trece_la}}', true)),
  '<w:bookmarkStart w:id="0" w:name="_GoBack"/><w:bookmarkEnd w:id="0"/>',
].join('')
const coloana = (rol, eticheta) => ({ cap: `<w:tc>${par(run(eticheta))}</w:tc>`, nume: `<w:tc>${par(run(`{{${rol}.nume}}`, true))}</w:tc>`, prenume: `<w:tc>${par(run(`{{${rol}.prenume}}`, true))}</w:tc>` })
function subsol(cuProiectant) {
  const c = [coloana('ctc', 'CTC'), coloana('sef_santier', 'Șef Șantier'), coloana('diriginte', 'DIRIGINTE'), coloana('rte', 'RTE')]
  if (cuProiectant) c.push(coloana('proiectant', 'PROIECTANT'))
  return `<w:ftr ${W}><w:tbl><w:tr><w:tc>${par()}</w:tc>${c.map(x => x.cap).join('')}</w:tr><w:tr><w:tc>${par(run('Numele'))}</w:tc>${c.map(x => x.nume).join('')}</w:tr>` +
    `<w:tr><w:tc>${par(run('Prenumele'))}</w:tc>${c.map(x => x.prenume).join('')}</w:tr></w:tbl>${par(run('Atestăm refacerea ( remedierea ) lucrărilor conform proiectului .'))}</w:ftr>`
}
const ANTET = `<w:hdr ${W}>${par(run('Cod il_000_001'))}${par(run('S.C. FIRMA SINTETICĂ S.R.L.'))}${par(run('OBIECTIVUL: CONDUCTĂ INVENTATĂ'))}</w:hdr>`

async function sablon({ corp = CORP, cuProiectant = false, ftr = null, extra = {} } = {}) {
  const z = new JSZip()
  z.file('[Content_Types].xml', '<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/>' +
    '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>' +
    '<Override PartName="/docProps/custom.xml" ContentType="application/vnd.openxmlformats-officedocument.custom-properties+xml"/><Override PartName="/customXml/itemProps1.xml" ContentType="application/vnd.openxmlformats-officedocument.customXmlProperties+xml"/></Types>')
  z.file('_rels/.rels', '<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>' +
    '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/><Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/custom-properties" Target="docProps/custom.xml"/></Relationships>')
  z.file('docProps/core.xml', '<?xml version="1.0"?><cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><dc:creator>Ionescu Persoana</dc:creator><dcterms:created xsi:type="dcterms:W3CDTF">2026-03-04T10:11:00Z</dcterms:created></cp:coreProperties>')
  z.file('docProps/app.xml', '<?xml version="1.0"?><Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties"><Template>C:\\Users\\cineva\\Normal.dotm</Template><Company>Alta</Company></Properties>')
  z.file('docProps/custom.xml', '<?xml version="1.0"?><Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/custom-properties"><property name="ascuns"/></Properties>')
  z.file('customXml/item1.xml', '<x>ascuns</x>')
  z.file('customXml/itemProps1.xml', '<x/>')
  z.file('word/_rels/document.xml.rels', '<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId8" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/header" Target="header1.xml"/>' +
    '<Relationship Id="rId9" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/footer" Target="footer1.xml"/><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/customXml" Target="../customXml/item1.xml"/></Relationships>')
  z.file('word/settings.xml', `<?xml version="1.0"?><w:settings ${W}><w:attachedTemplate r:id="rId1"/><w:docVars><w:docVar w:name="x" w:val="ascuns"/></w:docVars></w:settings>`)
  z.file('word/document.xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document ${W}><w:body>${corp}<w:sectPr><w:headerReference w:type="default" r:id="rId8"/><w:footerReference w:type="default" r:id="rId9"/></w:sectPr></w:body></w:document>`)
  z.file('word/header1.xml', ANTET)
  z.file('word/footer1.xml', ftr ?? subsol(cuProiectant))
  for (const [k, v] of Object.entries(extra)) z.file(k, v)
  return z.generateAsync({ type: 'uint8array' })
}

const CAMPURI = {
  nr: '1042A', data: '14.05.2027',
  faza: 'lansare țeavă Dn600 (610 x 7.10 mm, L360NE) protejată anticoroziv, L= 812m – TRONSON 7',
  identificare: 'între km31+180 – km31+992', proiect_nr: 'P-000/2020', planse: 'schema de montaj sintetică T7',
  dispozitie_nr: { forma: 'necompletat_formular' }, dispozitie_data: { forma: 'necompletat_formular' },
  concluzii: 'Lansarea conductei s-a realizat prin așezarea în șanț.\nȘanțul a fost verificat: „ok” & <fără probleme>.',
  se_poate_trece_la: 'astuparea șanțului.',
}
const SEMN = {
  ctc: { nume: 'NUMEA', prenume: 'Prenumea' }, sef_santier: { nume: 'NUMEB', prenume: 'Prenumeb' },
  diriginte: { nume: 'NUMEC', prenume: 'Prenumec' }, rte: { nume: 'NUMED', prenume: 'Prenumed' },
}
const DATE = (pvuri = [{ campuri: CAMPURI, semnatari: SEMN }]) => ({ pvuri, titlu: 'PV lansare T7 14.05.2027', firma: 'FIRMA SINTETICĂ S.R.L.' })

const deschide = async octeti => {
  const z = await JSZip.loadAsync(octeti)
  const t = async p => (z.file(p) ? z.file(p).async('string') : null)
  return { z, doc: await t('word/document.xml'), ftr: await t('word/footer1.xml'), core: await t('docProps/core.xml'), app: await t('docProps/app.xml'), set: await t('word/settings.xml'), rels: await t('word/_rels/document.xml.rels'), ct: await t('[Content_Types].xml'), radRels: await t('_rels/.rels') }
}
const text = xml => [...xml.matchAll(/<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>/g)].map(m => m[1]).join('')
// XML bine format (perechi de etichete), fără parser extern
function bineFormat(xml) {
  const st = []
  for (const m of xml.replace(/<\?xml[^>]*\?>/, '').matchAll(/<(\/?)([A-Za-z0-9_:.-]+)(?:\s[^>]*?)?(\/?)>/g)) {
    if (m[3] === '/') continue
    if (m[1] === '/') { if (st.pop() !== m[2]) return false } else st.push(m[2])
  }
  return st.length === 0
}

describe('analiza șablonului', () => {
  it('șablonul cu 4 roluri și cel cu 5', async () => {
    expect(await analizeazaSablon(await sablon())).toEqual({ corp: CAMPURI_CORP, subsol: ['ctc.nume', 'sef_santier.nume', 'diriginte.nume', 'rte.nume', 'ctc.prenume', 'sef_santier.prenume', 'diriginte.prenume', 'rte.prenume'], cu_proiectant: false })
    expect((await analizeazaSablon(await sablon({ cuProiectant: true }))).cu_proiectant).toBe(true)
  })
  it('refuză: câmp rupt între bucăți, câmp necunoscut, comentarii, text ascuns, galben, modificări urmărite', async () => {
    const rupt = CORP.replace(run('{{nr}}', true), run('{{n', true) + run('r}}', true))
    await expect(analizeazaSablon(await sablon({ corp: rupt }))).rejects.toThrow(/rupte/)
    await expect(analizeazaSablon(await sablon({ corp: CORP + par(run('{{obiectiv}}')) }))).rejects.toThrow(/necunoscut.*obiectiv/)
    await expect(analizeazaSablon(await sablon({ extra: { 'word/comments.xml': '<x/>' } }))).rejects.toThrow(/comentarii/)
    await expect(analizeazaSablon(await sablon({ corp: CORP.replace('<w:lang w:val="ro-RO"/>', '<w:vanish/><w:lang w:val="ro-RO"/>') }))).rejects.toThrow(/ascuns/)
    await expect(analizeazaSablon(await sablon({ corp: CORP.replace('<w:lang w:val="ro-RO"/>', '<w:highlight w:val="yellow"/><w:lang w:val="ro-RO"/>') }))).rejects.toThrow(/evidențiat/)
    await expect(analizeazaSablon(await sablon({ corp: CORP + '<w:ins w:id="1"><w:r><w:t>x</w:t></w:r></w:ins>' }))).rejects.toThrow(/urmărite/)
  })
  it('refuză o mențiune nepermisă în șablon', async () => {
    await expect(analizeazaSablon(await sablon({ corp: CORP + par(run('Document generat automat')) }))).rejects.toThrow(/nepermisă/)
  })
})

describe('generarea', () => {
  it('determinist: aceleași date → același sha256; date diferite → alt sha256', async () => {
    const s = await sablon()
    const a = await genereazaPvlaDocx(s, DATE())
    const b = await genereazaPvlaDocx(s, DATE())
    expect(a.sha256).toMatch(/^[0-9a-f]{64}$/)
    expect(b.sha256).toBe(a.sha256)
    expect(Buffer.from(b.octeti).equals(Buffer.from(a.octeti))).toBe(true)
    const c = await genereazaPvlaDocx(s, DATE([{ campuri: { ...CAMPURI, nr: '1043A' }, semnatari: SEMN }]))
    expect(c.sha256).not.toBe(a.sha256)
    // regenerarea dintr-un artefact citit înapoi (octeți copiați) dă același rezultat
    const d = await genereazaPvlaDocx(new Uint8Array(s).slice().buffer, JSON.parse(JSON.stringify(DATE())))
    expect(d.sha256).toBe(a.sha256)
  })

  it('valorile intră în locul câmpurilor; caractere românești, „&”, „<”, rând nou; subsolul cu nume', async () => {
    const { octeti, campuri } = await genereazaPvlaDocx(await sablon(), DATE())
    const { doc, ftr } = await deschide(octeti)
    expect(bineFormat(doc)).toBe(true)
    expect(bineFormat(ftr)).toBe(true)
    const t = text(doc)
    expect(t).toContain('Nr. 1042A Data 14.05.2027')
    expect(t).toContain('lansare țeavă Dn600 (610 x 7.10 mm, L360NE) protejată anticoroziv, L= 812m – TRONSON 7')
    expect(t).toContain('PROCES – VERBAL PENTRU VERIFICAREA CALITĂȚII')
    expect(doc).toContain('Șanțul a fost verificat: „ok” &amp; &lt;fără probleme&gt;.')
    expect(doc).toContain('în șanț.</w:t><w:br/><w:t xml:space="preserve">Șanțul')
    expect(t).toContain(`nr. ${TEXT_NECOMPLETAT} din data ${TEXT_NECOMPLETAT}`)
    expect(t).not.toMatch(/\{\{/)
    expect(text(ftr)).toContain('NumeleNUMEANUMEBNUMECNUMEDPrenumelePrenumeaPrenumebPrenumecPrenumed')
    expect(campuri[0].dispozitie_nr).toEqual({ forma: 'necompletat_formular', text: TEXT_NECOMPLETAT })
    expect(doc).not.toMatch(/<w:highlight/)
    expect(doc).not.toContain(AVERTIZARE_CIORNA)
  })

  // r19 (constatarea Jakarinos r18): codarea la scriere și decodarea la citire = un singur pas, în același modul (pvlaXmlText.js)
  it('r19: text literal cu forme de entități iese neschimbat după generare + recitire (dus-întors)', async () => {
    const LITERALE = ['&#49;', '&amp;#49;', '&amp;amp;', '&lt;w:t&gt;', '&#x26;#49;', '<w:t>', 'a & b', 'Nr. &#49; Data 01.10.2025']
    const concluzii = LITERALE.join(' | ')
    const { octeti, campuri } = await genereazaPvlaDocx(await sablon(), DATE([{ campuri: { ...CAMPURI, nr: '&#49;', concluzii }, semnatari: SEMN }]))
    expect(campuri[0].concluzii.text).toBe(concluzii)
    const { doc } = await deschide(octeti)
    expect(bineFormat(doc)).toBe(true)
    // în XML: fiecare „&” al textului devine „&amp;” o singură dată, niciun „<” al textului nu ajunge marcaj
    expect(doc).toContain('&amp;#49; | &amp;amp;#49; | &amp;amp;amp; | &amp;lt;w:t&amp;gt; | &amp;#x26;#49; | &lt;w:t&gt; | a &amp; b | Nr. &amp;#49; Data 01.10.2025')
    // recitit cu cititorul PV-urilor istorice: exact textul scris, fără nicio referință invalidă
    const d = await citesteDocx(octeti)
    expect(d.paragrafe).toContain(`Concluzii : ${concluzii}`)
    expect(d.paragrafe).toContain('Nr. &#49; Data 14.05.2027')
    expect(d.nerecunoscute).toEqual([])
    // și citit ca PV: „Nr. &#49;” nu devine numărul 1 „sigur”
    const s = citesteSursa(d.paragrafe, { cale: 'X:/TRONSON 7/f.docx', subsol: d.subsol, suspecte: d.suspecte, stil_ascuns: d.stil_ascuns,
      nerecunoscute: d.nerecunoscute, semne_document: d.semne_document })
    expect(s.pv).toHaveLength(1)
    expect(s.pv[0].numar?.canonic ?? null).not.toBe('1')
    expect(s.pv[0].stare).not.toBe('sigur')
  })

  it('r19: caracter care nu poate exista în Word = eroare de date, nimic generat; șablon cu referință invalidă / marcaj în text = refuzat', async () => {
    await expect(genereazaPvlaDocx(await sablon(), DATE([{ campuri: { ...CAMPURI, concluzii: `a${String.fromCharCode(1)}b` }, semnatari: SEMN }]))).rejects.toThrow(EroareDate)
    await expect(analizeazaSablon(await sablon({ corp: CORP.replace('LUCRĂRILOR CE DEVIN ASCUNSE', 'LUCRĂRILOR &foo; ASCUNSE') }))).rejects.toThrow(/referință XML invalidă/)
    await expect(analizeazaSablon(await sablon({ corp: CORP.replace(run('{{nr}}', true), run('<![CDATA[{{nr}}]]>', true)) }))).rejects.toThrow(EroareSablon)
    // o referință validă în textul fix al șablonului rămâne exact textul ei (o singură decodare)
    const s = await sablon({ corp: CORP.replace(run(' Data ', true), run(' &#x44;ata ', true)) })
    const { octeti } = await genereazaPvlaDocx(s, DATE())
    expect((await citesteDocx(octeti)).paragrafe).toContain('Nr. 1042A Data 14.05.2027')
  })

  it('mai multe PV-uri: un PV pe pagină, fără identificatori dublați', async () => {
    const pvuri = [1, 2, 3].map(k => ({ campuri: { ...CAMPURI, nr: `${1041 + k}A` }, semnatari: SEMN }))
    const { octeti } = await genereazaPvlaDocx(await sablon(), DATE(pvuri))
    const { doc } = await deschide(octeti)
    expect((doc.match(/<w:br w:type="page"\/>/g) || []).length).toBe(2)
    expect((doc.match(/PROCES – VERBAL/g) || []).length).toBe(3)
    expect(text(doc).indexOf('1042A')).toBeLessThan(text(doc).indexOf('1043A'))
    expect(doc).not.toMatch(/w14:paraId|bookmarkStart/)
  })

  it('tipărit: câmp lipsă / gol = eroare, nimic generat; câmp în plus = eroare', async () => {
    const s = await sablon()
    const { concluzii, ...faraConcluzii } = CAMPURI
    await expect(genereazaPvlaDocx(s, DATE([{ campuri: faraConcluzii, semnatari: SEMN }]))).rejects.toThrow(EroareDate)
    await expect(genereazaPvlaDocx(s, DATE([{ campuri: { ...CAMPURI, faza: '  ' }, semnatari: SEMN }]))).rejects.toThrow(/gol/)
    await expect(genereazaPvlaDocx(s, DATE([{ campuri: { ...CAMPURI, lungime: '5' }, semnatari: SEMN }]))).rejects.toThrow(/nu sunt în șablon: lungime/)
    await expect(genereazaPvlaDocx(s, DATE([{ campuri: CAMPURI, semnatari: { ...SEMN, rte: null } }]))).rejects.toThrow(/rte/)
  })

  it('ciornă: lipsa apare „[necunoscut]” pe galben, valorile deduse pe galben, rândul de avertizare', async () => {
    const { concluzii, ...faraConcluzii } = CAMPURI
    const c = { ...faraConcluzii, identificare: { forma: 'valoare', text: 'între km31+180 – km31+992', dedus: true } }
    const { octeti, campuri } = await genereazaPvlaDocx(await sablon(), DATE([{ campuri: c, semnatari: { ...SEMN, rte: null } }]), { ciorna: true })
    const { doc, ftr } = await deschide(octeti)
    expect(text(doc)).toContain(AVERTIZARE_CIORNA)
    expect(campuri[0].concluzii).toEqual({ forma: 'lipsa', text: TEXT_NECUNOSCUT })
    expect(doc).toMatch(/<w:highlight w:val="yellow"\/><w:lang w:val="ro-RO"\/><\/w:rPr><w:t xml:space="preserve"> \[necunoscut\]<\/w:t>/)
    expect(doc).toMatch(/<w:highlight w:val="yellow"\/><w:lang w:val="ro-RO"\/><\/w:rPr><w:t xml:space="preserve">între km31\+180/)
    expect(text(ftr)).toContain(`NUMEC${TEXT_NECUNOSCUT}`)
    expect(text(ftr)).toContain(`Prenumec${TEXT_NECUNOSCUT}`)
    expect(bineFormat(doc)).toBe(true)
  })

  it('proprietățile fișierului: firma, fără date, fără persoană, fără părți ascunse', async () => {
    const { octeti } = await genereazaPvlaDocx(await sablon(), DATE())
    const { z, core, app, set, rels, ct, radRels } = await deschide(octeti)
    expect(core).toContain('<dc:title>PV lansare T7 14.05.2027</dc:title>')
    expect(core).toContain('<dc:creator>FIRMA SINTETICĂ S.R.L.</dc:creator>')
    expect(core).toContain('<cp:lastModifiedBy>FIRMA SINTETICĂ S.R.L.</cp:lastModifiedBy>')
    expect(core).not.toMatch(/Ionescu|dcterms:created|dcterms:modified/)
    expect(app).not.toMatch(/Template|cineva|Alta/)
    expect(z.file('docProps/custom.xml')).toBeNull()
    expect(Object.keys(z.files).some(p => p.startsWith('customXml/'))).toBe(false)
    expect(rels).not.toContain('customXml')
    expect(ct).not.toMatch(/custom\.xml|customXml/)
    expect(radRels).not.toContain('custom.xml')
    expect(set).not.toMatch(/attachedTemplate|docVars/)
    for (const f of Object.values(z.files)) expect(f.date.getTime()).toBe(Date.UTC(2026, 0, 1))
  })

  it('nicio mențiune despre unelte / autor în document: o valoare care ar aduce-o = eroare', async () => {
    const s = await sablon()
    await expect(genereazaPvlaDocx(s, DATE([{ campuri: { ...CAMPURI, concluzii: 'Text pregătit de asistent' }, semnatari: SEMN }]))).rejects.toThrow(/nepermisă/)
    await expect(genereazaPvlaDocx(s, { ...DATE(), titlu: 'PV generat automat' })).rejects.toThrow(/nepermisă/)
    const { octeti } = await genereazaPvlaDocx(s, DATE())
    const { doc, ftr, core } = await deschide(octeti)
    for (const x of [doc, ftr, core]) expect(x).not.toMatch(/claude|rocky|\bAI\b|\bERP\b|generat automat/i)
  })
})

describe('locul proiectantului (condiționat)', () => {
  it('a participat → numele; absent la sondaj → mențiunea fixă', async () => {
    const s5 = await sablon({ cuProiectant: true })
    const a = await genereazaPvlaDocx(s5, DATE([{ campuri: CAMPURI, semnatari: { ...SEMN, proiectant: { participare: 'a_participat', nume: 'NUMEP', prenume: 'Prenumep' } } }]))
    expect(text((await deschide(a.octeti)).ftr)).toContain('NUMEDNUMEP')
    const b = await genereazaPvlaDocx(s5, DATE([{ campuri: CAMPURI, semnatari: { ...SEMN, proiectant: { participare: 'absent_sondaj' } } }]))
    expect(text((await deschide(b.octeti)).ftr)).toContain(TEXT_PROIECTANT_ABSENT.prenume)
    expect(b.subsol['proiectant.nume']).toEqual({ forma: 'valoare', text: TEXT_PROIECTANT_ABSENT.nume })
  })
  it('varianta greșită de șablon = eroare; participarea necunoscută: ciornă [necunoscut], tipărit eroare', async () => {
    const s4 = await sablon(), s5 = await sablon({ cuProiectant: true })
    await expect(genereazaPvlaDocx(s4, DATE([{ campuri: CAMPURI, semnatari: { ...SEMN, proiectant: { participare: 'absent_sondaj' } } }]))).rejects.toThrow(/5 roluri/)
    await expect(genereazaPvlaDocx(s5, DATE([{ campuri: CAMPURI, semnatari: SEMN }]))).rejects.toThrow(/4 roluri/)
    const nec = { ...SEMN, proiectant: { participare: 'necunoscut' } }
    await expect(genereazaPvlaDocx(s5, DATE([{ campuri: CAMPURI, semnatari: nec }]))).rejects.toThrow(/necunoscută/)
    const c = await genereazaPvlaDocx(s5, DATE([{ campuri: CAMPURI, semnatari: nec }]), { ciorna: true })
    expect(c.subsol['proiectant.nume'].text).toBe(TEXT_NECUNOSCUT)
    await expect(genereazaPvlaDocx(s5, DATE([{ campuri: CAMPURI, semnatari: { ...SEMN, proiectant: { participare: 'poate' } } }]))).rejects.toThrow(/necunoscută: poate/)
  })
})

describe('fișierele unui pachet', () => {
  it('semnatari diferiți = fișiere separate; un singur apel cu semnatari diferiți = eroare', async () => {
    const alt = { ...SEMN, rte: { nume: 'NUMEX', prenume: 'Prenumex' } }
    const pvuri = [{ campuri: CAMPURI, semnatari: SEMN }, { campuri: CAMPURI, semnatari: SEMN }, { campuri: CAMPURI, semnatari: alt }, { campuri: CAMPURI, semnatari: SEMN }]
    expect(grupeazaPeFisiere(pvuri).map(g => g.length)).toEqual([2, 1, 1])
    expect(cheieSemnatari(SEMN)).toBe(cheieSemnatari(JSON.parse(JSON.stringify(SEMN))))
    await expect(genereazaPvlaDocx(await sablon(), DATE(pvuri))).rejects.toThrow(/semnatari diferiți/)
  })
  it('formele valorilor', () => {
    expect(redaCamp('x')).toEqual({ forma: 'valoare', text: 'x', galben: false })
    expect(redaCamp({ forma: 'text_act', text: '17.07 – 19.07.2025' })).toEqual({ forma: 'text_act', text: '17.07 – 19.07.2025', galben: false })
    expect(() => redaCamp({ forma: 'necompletat_formular', text: 'a' })).toThrow(EroareDate)
    expect(() => redaCamp({ forma: 'ghicit', text: 'a' })).toThrow(/Formă necunoscută/)
    expect(() => redaCamp(undefined)).toThrow(EroareDate)
    expect(redaCamp(null, { ciorna: true })).toEqual({ forma: 'lipsa', text: TEXT_NECUNOSCUT, galben: true })
  })
  it('regresii r1: acolade care nu formează un câmp; valoare cu acolade; <w:rPr/> scurt la galben', async () => {
    await expect(analizeazaSablon(await sablon({ corp: CORP + '<w:p><w:r><w:t>{{ camp-gresit }}</w:t></w:r></w:p>' }))).rejects.toThrow(/nu formează un câmp valid/)
    await expect(analizeazaSablon(await sablon({ corp: CORP + '<w:p><w:r><w:t>text {{ rătăcit</w:t></w:r></w:p>' }))).rejects.toThrow(EroareSablon)
    await expect(genereazaPvlaDocx(await sablon(), DATE([{ campuri: { ...CAMPURI, concluzii: 'vezi {{nr}}' }, semnatari: SEMN }]))).rejects.toThrow(/acolade/)
    const corp = CORP.replace(run('{{nr}}', true), '<w:r><w:rPr/><w:t>{{nr}}</w:t></w:r>')
    const { nr, ...faraNr } = CAMPURI
    const { octeti } = await genereazaPvlaDocx(await sablon({ corp }), DATE([{ campuri: faraNr, semnatari: SEMN }]), { ciorna: true })
    const doc = (await deschide(octeti)).doc
    expect(doc).toContain('<w:r><w:rPr><w:highlight w:val="yellow"/></w:rPr><w:t xml:space="preserve">[necunoscut]</w:t></w:r>')
    for (const r of doc.match(/<w:r(?:\s[^>]*)?>(?:(?!<w:r[\s>])[\s\S])*?<\/w:r>/g)) expect((r.match(/<w:rPr[\s/>]/g) || []).length).toBeLessThanOrEqual(1)
  })
  it('r6: text ascuns în orice formă (și prin stil) = șablon refuzat; „vanish” dezactivat explicit e permis', async () => {
    for (const v of ['<w:vanish></w:vanish>', '<w:vanish w:val="true"/>', '<w:vanish w:val="1"></w:vanish>', '<w:specVanish/>']) {
      await expect(analizeazaSablon(await sablon({ corp: CORP.replace('<w:lang w:val="ro-RO"/>', v + '<w:lang w:val="ro-RO"/>') })), v).rejects.toThrow(/ascuns/)
    }
    await expect(analizeazaSablon(await sablon({ extra: { 'word/styles.xml': `<w:styles ${W}><w:style w:styleId="X"><w:rPr><w:vanish/></w:rPr></w:style></w:styles>` } }))).rejects.toThrow(/stil cu text ascuns/)
    expect((await analizeazaSablon(await sablon({ corp: CORP.replace('<w:lang w:val="ro-RO"/>', '<w:vanish w:val="false"/><w:lang w:val="ro-RO"/>') }))).cu_proiectant).toBe(false)
  })
  it('șablon cu mai multe secțiuni = refuzat', async () => {
    const corp = CORP + '<w:p><w:pPr><w:sectPr/></w:pPr></w:p>'
    await expect(genereazaPvlaDocx(await sablon({ corp }), DATE())).rejects.toThrow(EroareSablon)
  })
})
