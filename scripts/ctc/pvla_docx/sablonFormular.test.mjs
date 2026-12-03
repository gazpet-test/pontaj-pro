// Pregătirea șablonului din formular + generarea pe fișiere. Formular SINTETIC (firmă, obiectiv, nume inventate).
import { describe, it, expect } from 'vitest'
import JSZip from 'jszip'
import { sablonDinFormular } from './sablonFormular.mjs'
import { genereazaFisiere } from './genereaza.mjs'
import { analizeazaSablon, CAMPURI_CORP } from '../../../src/ctc/pvlaDocx.js'
import { codeazaTextXml as esc } from '../../../src/ctc/pvlaXmlText.js'   // codarea comună (un singur pas)

const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:w14="http://schemas.microsoft.com/office/word/2010/wordml" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"'
const r = (t, b) => `<w:r><w:rPr>${b ? '<w:b/><w:bCs/>' : ''}<w:lang w:val="fr-FR"/></w:rPr>${t.split('\t').map((x, i) => (i ? '<w:tab/>' : '') + (x ? `<w:t xml:space="preserve">${esc(x)}</w:t>` : '')).join('')}</w:r>`
const p = (...runs) => `<w:p w14:paraId="1A2B3C4D"><w:pPr><w:jc w:val="both"/></w:pPr>${runs.join('')}</w:p>`
const PV = (data, faza) => [
  p(r('PROCES – VERBAL PENTRU VERIFICAREA CALITATII')), p(r('LUCRARILOR CE DEVIN ASCUNSE')), '<w:p/>',
  p(r('Nr. ', true), r('………….'), r(' Data ', true), r(data, true)),
  p(r('       \tFaza din lucrare supusa verificarii :'), r(` ${faza}`, true)),
  p(r('\tElemente de identificare ( sector , portiune , ax , cota , etc. ) : '), r('intre km1+000 – km1+500', true)),
  p(r('\tVerificarile s-au facut pe baza prevederilor proiectului nr. '), r('0000/2020  ', true), r('si a planselor nr. : '), r('Plan sintetic', true), r(' sau a dispozitiei de santier nr.  …….…… din data …………….')),
  p(r('Concluzii :'), r(' Prima fraza.', true)), p(r('A doua fraza a concluziilor.', true)),
  p(r('Se poate trece la'), r(' : faza urmatoare', true)),
].join('')
const cel = t => `<w:tc><w:tcPr><w:tcW w:w="1800" w:type="dxa"/></w:tcPr>${p(r(t, true))}</w:tc>`
const FTR = `<w:ftr ${W}><w:tbl><w:tblPr/><w:tblGrid><w:gridCol w:w="1200"/><w:gridCol w:w="1800"/><w:gridCol w:w="1800"/><w:gridCol w:w="1800"/><w:gridCol w:w="1800"/></w:tblGrid>` +
  `<w:tr>${cel('')}${cel('CTC')}${cel('Sef Santier')}${cel('DIRIGINTE')}${cel('RTE')}</w:tr>` +
  `<w:tr>${cel('Numele')}${cel('Zzsintetic')}${cel('Qqfictiv')}${cel('Wwinventat')}${cel('Kkimaginar')}</w:tr>` +
  `<w:tr>${cel('Prenumele')}${cel('Aasintetic')}${cel('Bbfictiv')}${cel('Ccinventat')}${cel('Ddimaginar')}</w:tr>` +
  `<w:tr>${cel('Semnatura')}${cel('')}${cel('')}${cel('')}${cel('')}</w:tr></w:tbl>${p(r('Atestam refacerea ( remedierea ) lucrarilor conform proiectului .'))}` +
  `<w:tbl><w:tr>${cel('')}${cel('CONSTRUCTOR')}${cel('BENEFICIAR')}</w:tr><w:tr>${cel('Numele')}${cel('-')}${cel('-')}</w:tr></w:tbl></w:ftr>`

async function formular() {
  const z = new JSZip()
  z.file('[Content_Types].xml', '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"/>')
  z.file('_rels/.rels', '<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"/>')
  z.file('docProps/core.xml', '<?xml version="1.0"?><cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:creator>Persoana Sintetica</dc:creator></cp:coreProperties>')
  z.file('word/document.xml', `<?xml version="1.0"?><w:document ${W}><w:body>${PV('17.07.2025', 'Realizarea culoarului – TRONSON 1.')}${PV('18.07.2025', 'executie sant – TRONSON 1')}<w:sectPr><w:footerReference w:type="default" r:id="rId9"/></w:sectPr></w:body></w:document>`)
  z.file('word/header1.xml', `<w:hdr ${W}>${p(r('Cod il_000_001'))}${p(r('OBIECTIVUL: SINTETIC'))}</w:hdr>`)
  z.file('word/footer1.xml', FTR)
  return z.generateAsync({ type: 'uint8array' })
}
const deschide = async (u8, p) => (await JSZip.loadAsync(u8)).file(p).async('string')
const text = x => [...x.matchAll(/<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>/g)].map(m => m[1]).join('')

describe('șablonul din formular', () => {
  it('primul PV → câmpuri; subsolul fără nume; varianta cu 5 roluri', async () => {
    const r5 = await sablonDinFormular(await formular(), { firma: 'FIRMA SINTETICA' })
    const a4 = await analizeazaSablon(r5.patru), a5 = await analizeazaSablon(r5.cinci)
    expect(a4.corp).toEqual(CAMPURI_CORP)
    expect(a4.cu_proiectant).toBe(false)
    expect(a5.cu_proiectant).toBe(true)
    const doc = text(await deschide(r5.patru, 'word/document.xml'))
    expect(doc).toContain('Nr. {{nr}} Data {{data}}')
    expect(doc).toContain('Faza din lucrare supusa verificarii : {{faza}}')
    expect(doc).toContain('proiectului nr. {{proiect_nr}}  si a planselor nr. : {{planse}} sau a dispozitiei de santier nr.  {{dispozitie_nr}} din data {{dispozitie_data}}')
    expect(doc).toContain('Concluzii : {{concluzii}}')
    expect(doc).toContain('Se poate trece la : {{se_poate_trece_la}}')
    expect(doc).not.toMatch(/Prima fraza|A doua fraza|executie sant|17\.07\.2025|km1\+000/)   // doar primul PV, fără valori
    expect((doc.match(/PROCES – VERBAL/g) || []).length).toBe(1)
    for (const v of [r5.patru, r5.cinci]) {
      const f = text(await deschide(v, 'word/footer1.xml'))
      for (const n of ['Zzsintetic', 'Qqfictiv', 'Aasintetic', 'Ddimaginar']) expect(f).not.toContain(n)
      expect(f).toContain('CONSTRUCTOR')
      expect(await deschide(v, 'docProps/core.xml')).not.toContain('Persoana')
    }
    const f5 = await deschide(r5.cinci, 'word/footer1.xml')
    expect(text(f5)).toContain('RTEPROIECTANT')
    expect(text(f5)).toContain('{{rte.nume}}{{proiectant.nume}}')
    expect((f5.match(/<w:gridCol /g) || []).length).toBe(6)
    expect(r5.jurnal.join(' ')).toMatch(/continuarea concluziilor/)
  })

  it('formular fără tabelul semnatarilor / fără o rubrică = refuz', async () => {
    const z = await JSZip.loadAsync(await formular())
    z.file('word/footer1.xml', `<w:ftr ${W}>${p(r('fara tabel'))}</w:ftr>`)
    await expect(sablonDinFormular(await z.generateAsync({ type: 'uint8array' }), { firma: 'F' })).rejects.toThrow(/tabelul semnatarilor/)
    const y = await JSZip.loadAsync(await formular())
    const d = (await y.file('word/document.xml').async('string')).replace(/Elemente de identificare/g, 'Altceva de identificare')
    y.file('word/document.xml', d)
    await expect(sablonDinFormular(await y.generateAsync({ type: 'uint8array' }), { firma: 'F' })).rejects.toThrow(/neprevăzut|identificare/)
  })

  it('un nume rămas în alt tabel (blocul de remediere) = refuz (regresie r1)', async () => {
    const z = await JSZip.loadAsync(await formular())
    const f = (await z.file('word/footer1.xml').async('string')).replace(/<w:t xml:space="preserve">-<\/w:t>/, '<w:t xml:space="preserve">Zzsintetic</w:t>')
    z.file('word/footer1.xml', f)
    await expect(sablonDinFormular(await z.generateAsync({ type: 'uint8array' }), { firma: 'F' })).rejects.toThrow(/posibil un nume/)
  })

  it('șablonul pregătit generează; PV-urile cu semnatari diferiți ies în fișiere separate', async () => {
    const { patru } = await sablonDinFormular(await formular(), { firma: 'FIRMA SINTETICA' })
    const campuri = { nr: '5A', data: '01.02.2027', faza: 'execuție șanț – TRONSON 1', identificare: 'între km1+000 – km1+100', proiect_nr: '0000/2020', planse: 'Plan', dispozitie_nr: { forma: 'necompletat_formular' }, dispozitie_data: { forma: 'necompletat_formular' }, concluzii: 'Conform.', se_poate_trece_la: 'pat.' }
    const s = { ctc: { nume: 'A', prenume: 'a' }, sef_santier: { nume: 'B', prenume: 'b' }, diriginte: { nume: 'C', prenume: 'c' }, rte: { nume: 'D', prenume: 'd' } }
    const s2 = { ...s, rte: { nume: 'E', prenume: 'e' } }
    const rez = await genereazaFisiere({ sablon: patru, date: { titlu: 'PV sant T1', firma: 'FIRMA SINTETICA', pvuri: [{ campuri, semnatari: s }, { campuri, semnatari: s }, { campuri, semnatari: s2 }] }, iesire: 'x/PV.docx' })
    expect(rez.map(x => [x.fisier, x.pvuri])).toEqual([['x/PV.docx', 2], ['x/PV_2.docx', 1]])
    expect(text(await deschide(rez[1].octeti, 'word/footer1.xml'))).toContain('E')
    expect(text(await deschide(rez[0].octeti, 'word/document.xml'))).toContain('execuție șanț – TRONSON 1')
  })
})
