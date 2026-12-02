// Cititorul PV-urilor istorice (CTC S4d). Fixturi SINTETICE (texte inventate, nume inventate, km inventați);
// valorile așteptate sunt scrise de mână din textul fixturii, nu calculate cu codul testat (L25).
import { describe, it, expect } from 'vitest'
import JSZip from 'jszip'
import {
  normalizeazaText, citesteData, citesteNumar, citesteLocalizare, clasificaFaza, tronsonDinText, tronsonDinCale,
  subtraversareDinText, citesteCantitati, obiectDinText, rolurileDinText, citesteDocx, citesteSursa, paragrafeDinXml,
  marcheazaDubluri, textCheieSemantica, sha256Hex, raportMd, FAZE_CITIRE, numaratori,
} from './pvlaIstoric.js'

const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"'
const esc = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
// un paragraf; „\t” devine <w:tab/>, ca în formularul real
const p = (...bucati) => `<w:p>${bucati.map(b => b.split('\t').map(x => `<w:r><w:t xml:space="preserve">${esc(x)}</w:t></w:r>`).join('<w:r><w:tab/></w:r>')).join('')}</w:p>`
const pv = ({ nr = '………….', data, faza, km, planse = 'Ds. nr. X-01 Plan sintetic', concluzii = 'Lucrarea s-a executat conform proiect.', sePoate = 'urmatoarea faza', extra = [], strain = [] }) => [
  p('PROCES – VERBAL PENTRU VERIFICAREA CALITATII'), p('LUCRARILOR CE DEVIN ASCUNSE'),
  p(`Nr. ${nr} Data ${data}`), ...strain,
  p(`       \tFaza din lucrare supusa verificarii : ${faza}`),
  p(`\tElemente de identificare ( sector , portiune , ax , cota , etc. ) : ${km}`),
  p(`\tVerificarile s-au facut pe baza prevederilor proiectului nr. 9999/2020  si a planselor nr. : ${planse} sau a dispozitiei de santier nr.  …….…… din data …………….`),
  p(`Concluzii : ${concluzii}`), ...extra,
  ...(sePoate === null ? [] : [p(`Se poate trece la : ${sePoate}`)]),
].join('')

const SUBSOL = `<w:ftr ${W}><w:tbl><w:tr><w:tc><w:p/></w:tc><w:tc>${p('CTC')}</w:tc><w:tc>${p('Sef Santier')}</w:tc><w:tc>${p('DIRIGINTE')}</w:tc><w:tc>${p('RTE')}</w:tc></w:tr>` +
  `<w:tr><w:tc>${p('Numele')}</w:tc><w:tc>${p('Zzsintetic')}</w:tc><w:tc>${p('Qqfictiv')}</w:tc><w:tc>${p('Wwinventat')}</w:tc><w:tc>${p('Kkimaginar')}</w:tc></w:tr></w:tbl></w:ftr>`

async function docx(corp, { subsol = SUBSOL } = {}) {
  const z = new JSZip()
  z.file('[Content_Types].xml', '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"/>')
  z.file('word/document.xml', `<?xml version="1.0" encoding="UTF-8"?><w:document ${W}><w:body>${corp}<w:sectPr/></w:body></w:document>`)
  if (subsol) z.file('word/footer1.xml', subsol)
  return z.generateAsync({ type: 'uint8array' })
}

describe('normalizare', () => {
  it('păstrează lungimea (pozițiile de pe textul normalizat taie textul brut)', () => {
    for (const s of ['Execuție șanț – TRONSON 5', 'Faza din lucrare supusă verificării : ÎȘȚĂÂ', 'Nr……635A….. Data 1–2.03.2026', 'a\u00a0b']) {
      expect(normalizeazaText(s).length).toBe(s.length)
    }
    expect(normalizeazaText('execuție șanț – ţ')).toBe('EXECUTIE SANT - T')
  })
})

describe('numărul PV-ului', () => {
  it('număr cu serie, peste punctele formularului', () => {
    expect(citesteNumar('…63A….')).toMatchObject({ canonic: '63A', serie: 'A' })
    expect(citesteNumar('……635A…..')).toMatchObject({ canonic: '635A', serie: 'A' })
    expect(citesteNumar(' 7 ')).toMatchObject({ canonic: '7', serie: null })
  })
  it('doar punctele formularului = fără număr', () => {
    expect(citesteNumar('………….')).toEqual({ fara_numar: true, brut: '………….' })
  })
  it('altă formă = ilizibil, nu ghicit', () => {
    expect(citesteNumar('61/62').ilizibil).toBe(true)
    expect(citesteNumar('6 3 A x').ilizibil).toBe(true)
    expect(citesteNumar('63AB').ilizibil).toBe(true)
    expect(citesteNumar('63 A')).toMatchObject({ canonic: '63A' })
  })
})

describe('data / intervalul de zile', () => {
  it('formele formularului', () => {
    expect(citesteData('28.07.2025')).toMatchObject({ inceput: '2025-07-28', sfarsit: '2025-07-28' })
    expect(citesteData('17.07.2025 – 19.07.2025')).toMatchObject({ inceput: '2025-07-17', sfarsit: '2025-07-19' })
    expect(citesteData('11.09 – 13.09.2025')).toMatchObject({ inceput: '2025-09-11', sfarsit: '2025-09-13' })
    expect(citesteData('15.09. - 16.09.2025')).toMatchObject({ inceput: '2025-09-15', sfarsit: '2025-09-16' })
    expect(citesteData('17 - 19.07.2025')).toMatchObject({ inceput: '2025-07-17', sfarsit: '2025-07-19' })
  })
  it('peste anul nou: anul începutului e dedus și marcat', () => {
    expect(citesteData('29.12 – 03.01.2026')).toMatchObject({ inceput: '2025-12-29', sfarsit: '2026-01-03', motiv: 'an_inceput_nescris' })
  })
  it('interval inversat: păstrat cum e scris, marcat', () => {
    expect(citesteData('19.07.2025 – 17.07.2025')).toMatchObject({ inceput: '2025-07-19', sfarsit: '2025-07-17', motiv: 'interval_inversat' })
  })
  it('dată imposibilă / formă străină = ilizibil; puncte = necompletat', () => {
    expect(citesteData('31.02.2025').ilizibil).toBe(true)
    expect(citesteData('2025-07-28').ilizibil).toBe(true)
    expect(citesteData('iulie 2025').ilizibil).toBe(true)
    expect(citesteData('…………….').lipsa).toBe(true)
  })
})

describe('km', () => {
  it('interval scris descrescător: segment ordonat, marcat', () => {
    expect(citesteLocalizare('intre km1+584 – km0+834')).toMatchObject({ tip: 'interval', segmente: [{ de_la_m: 834, pana_la_m: 1584, inversat: true }] })
  })
  it('mai multe intervale („si”, „;”)', () => {
    expect(citesteLocalizare('intre km0+000 – km0+834 si km1+584  - km1+850').segmente).toEqual([{ de_la_m: 0, pana_la_m: 834 }, { de_la_m: 1584, pana_la_m: 1850 }])
    expect(citesteLocalizare('km3+100 ÷ km3+200 ; km3+400 ÷ km3+450').segmente).toHaveLength(2)
  })
  it('punct și zecimale', () => {
    expect(citesteLocalizare('la km 12+345.5')).toMatchObject({ tip: 'punct', segmente: [{ km_m: 12345.5 }] })
  })
  it('metri scriși greșit / fără „km” = ilizibil (nu reparat)', () => {
    expect(citesteLocalizare('intre km36+822 – km36+8487').ilizibil).toBe(true)
    expect(citesteLocalizare('intre km1+50 – km1+90').ilizibil).toBe(true)
    expect(citesteLocalizare('intre 0+600 – 1+130').ilizibil).toBe(true)
    expect(citesteLocalizare('conform plan').ilizibil).toBe(true)
    expect(citesteLocalizare('……').lipsa).toBe(true)
  })
  it('față de limitele tronsonului: capetele exacte = „ca_in_document”, în afară = marcat', () => {
    const lim = { de_la_m: 5000, pana_la_m: 10000 }
    expect(citesteLocalizare('intre km5+000 – km10+000', lim).tip).toBe('ca_in_document')
    expect(citesteLocalizare('intre km5+000 – km6+000', lim).tip).toBe('interval')
    expect(citesteLocalizare('intre km35+000 – km40+000', lim).in_afara).toEqual([35000, 40000])
    expect(citesteLocalizare('intre km10+000 – km10+040', lim).in_afara).toEqual([10040])
  })
})

describe('faza din catalog', () => {
  const cazuri = [
    ['Realizarea culoarului de lucru cu decopertarea stratului vegetal - TRONSON 2.', 'CULOAR'],
    ['montare teava Dn600 (610 x 7.10 mm) protejata mecanic, L= 97.6m pe culoar de lucru – 7 buc suduri -TRONSON 1.', 'MONTAJ_FIR'],
    ['montare teava Dn600 (610 x 8.80 mm) protejata anticoroziv, L= 26m', 'SUBTR_MONTAJ'],
    ['lansare teava Dn600 (610 x 7.10 mm, L360NE) protejata anticoroziv, L= 631m', 'LANSARE'],
    ['montare curba CMF Ø610 x 8.0 mm 10° = 1 buc - TRONSON 3', 'MONTAJ_CURBA'],
    ['montare tub de protectie DN800 subtraversare drum TD9', 'SUBTR_MONTAJ_TUB'],
    ['introducere teava Dn600 in tubul de protectie', 'SUBTR_INTRODUCERE'],
    ['executie gropi de pozitie subtraversare CF', 'SUBTR_GROPI_POZITIE'],
    ['executie sant conducta – TRONSON 1', 'SANT'],
    ['executie pat din pamant maruntit – TRONSON 2', 'PAT'],
    ['curatare suprafete metalice din zona sudurilor – 84 buc – TRONSON 6', 'CURATARE_SUDURI'],
    ['izolare portiuni de conducta din zona sudurilor – 84 buc – TRONSON 6', 'IZOLARE_SUDURI'],
    ['astupat sant conducta - TRONSON 11', 'ASTUPARE'],
    ['readucere teren la starea initiala – TRONSON 4', 'REDARE_TEREN'],
    ['redare teren la starea initiala – TRONSON 1', 'REDARE_TEREN'],
    ['Execuție șanț conductă – TRONSON 1', 'SANT'],
  ]
  it.each(cazuri)('%s → %s', (t, cod) => expect(clasificaFaza(t)).toEqual({ cod }))
  it('expresiile catalogului sunt mutual exclusive pe toate cazurile', () => {
    for (const [t] of cazuri) {
      const n = normalizeazaText(t).replace(/\s+/g, ' ').trim()
      expect(FAZE_CITIRE.filter(([, rx]) => rx.test(n)).length, t).toBe(1)
    }
  })
  it('fazele fără formă în catalog rămân nerecunoscute (nu se aleg după asemănare)', () => {
    expect(clasificaFaza('Executie lest din beton la conducta Dn 600 subtraversare TA2')).toEqual({ cod: null, motiv: 'nerecunoscută' })
    expect(clasificaFaza('montaj conducta lestata Dn600, curbe R= 5 x Dn')).toEqual({ cod: null, motiv: 'nerecunoscută' })
    expect(clasificaFaza('')).toEqual({ cod: null, motiv: 'fără text' })
  })
})

describe('tronson, subtraversare, cantități, obiect, roluri', () => {
  it('tronsonul din text și din dosar', () => {
    expect(tronsonDinText('executie sant – TRONSON 7')).toEqual({ cod: 'T7' })
    expect(tronsonDinText('tronsonul nr. 3')).toEqual({ cod: 'T3' })
    expect(tronsonDinText('TRONSON 1 si TRONSON 2')).toEqual({ ambiguu: ['T1', 'T2'] })
    expect(tronsonDinText('suduri TR3 S1 ÷ TR3 S225')).toBeNull()
    expect(tronsonDinCale('X:\\dosar\\TRONSON 10\\fisier.docx')).toBe('T10')
    expect(tronsonDinCale('X:/dosar/PVLA TRONSON 2.docx')).toBeNull()
  })
  it('subtraversarea numită explicit', () => {
    expect(subtraversareDinText('subtraversare drum TD6 DC16')).toEqual({ cod: 'TD6' })
    expect(subtraversareDinText('subtraversare CF km 123+456')).toEqual({ cod: 'CF' })
    expect(subtraversareDinText('THC 4')).toEqual({ cod: 'THC4' })
    expect(subtraversareDinText('TA1 si TA2')).toEqual({ ambiguu: ['TA1', 'TA2'] })
    expect(subtraversareDinText('executie sant conducta')).toBeNull()
  })
  it('lungimi (RO/EN), două lungimi, separator ambiguu', () => {
    expect(citesteCantitati('montare teava, L=  475,8m pe culoar').cantitati.lungimi_m).toEqual([475.8])
    expect(citesteCantitati('L= 97.6m').cantitati.lungimi_m).toEqual([97.6])
    expect(citesteCantitati('introducere teava L= 40m prin tub L= 34m').cantitati.lungimi_m).toEqual([40, 34])
    const amb = citesteCantitati('L= 1.068m')
    expect(amb.cantitati.lungimi_m).toEqual([])
    expect(amb.probleme[0]).toMatch(/ambiguă/)
  })
  it('numărul de suduri: „N buc suduri”; la curățare / izolare și „– N buc”; nu curbele', () => {
    expect(citesteCantitati('L= 97.6m pe culoar de lucru – 7 buc suduri').cantitati.n_suduri).toBe(7)
    expect(citesteCantitati('curatare suprafete – 84 buc – TRONSON 6', 'CURATARE_SUDURI').cantitati.n_suduri).toBe(84)
    expect(citesteCantitati('curatare suprafete – 84 buc – TRONSON 6').cantitati.n_suduri).toBeUndefined()
    expect(citesteCantitati('montare curba 10° = 3 buc curbe', 'CURATARE_SUDURI').cantitati.n_suduri).toBeUndefined()
    expect(citesteCantitati('curatare TR2 S1 ÷ TR2 S121', 'CURATARE_SUDURI').cantitati.intervale_suduri_brut).toEqual(['TR2 S1 ÷ TR2 S121'])
  })
  it('obiectul doar când e scris', () => {
    expect(obiectDinText('CURATARE_SUDURI', 'curatare suduri tub de protectie DN800')).toBe('tub_protectie')
    expect(obiectDinText('IZOLARE_SUDURI', 'izolare portiuni de conducta')).toBe('conducta')
    expect(obiectDinText('IZOLARE_SUDURI', 'izolare – 8 buc')).toBeNull()
    expect(obiectDinText('SANT', 'executie sant conducta')).toBeNull()
  })
  it('rolurile, niciodată numele', () => {
    expect(rolurileDinText('CTC Sef Santier DIRIGINTE RTE Numele Zzsintetic')).toEqual(['ctc', 'sef_santier', 'diriginte', 'rte'])
    expect(rolurileDinText('C.T.C. ... R.T.E. ... PROIECTANT')).toEqual(['ctc', 'rte', 'proiectant'])
  })
})

describe('DOCX „la SL” sintetic → PV-uri', () => {
  const corp = [
    pv({ nr: '…63A….', data: '11.09 – 13.09.2025', faza: 'executie sant conducta – TRONSON 3', km: 'intre km5+000 – km5+600' }),
    pv({ data: '20.09.2025', faza: 'executie sant conducta – TRONSON 3', km: 'intre km35+000 – km40+000' }),
    pv({ data: '21.09.2025', faza: 'Executie lest din beton – TRONSON 3', km: 'intre km5+000 – km10+000', sePoate: null, strain: [p('Text strain fara eticheta')] }),
    pv({ data: '22.09.2025', faza: 'curatare suprafete metalice din zona sudurilor – 12 buc – TRONSON 3', km: 'intre km5+000 – km10+000',
      concluzii: 'Prima fraza.', extra: [p('A doua fraza a concluziilor.')] }),
  ].join('')
  const lim = { T3: { de_la_m: 5000, pana_la_m: 10000 } }

  it('numitor = PV-uri găsite; stări și motive', async () => {
    const d = await citesteDocx(await docx(corp))
    const { sursa, pv: pvs } = citesteSursa(d.paragrafe, { cale: 'X:/dosar/TRONSON 3/PROCESE VERBALE LA SL.docx', subsol: d.subsol, limite_tronsoane: lim })
    expect(sursa).toMatchObject({ numitor_pvla: 4, pv_gasite: 4, stare: 'citit', tronson_dosar: 'T3', roluri_subsol: ['ctc', 'sef_santier', 'diriginte', 'rte'] })
    expect(pvs.map(x => x.stare)).toEqual(['sigur', 'de_verificat', 'de_verificat', 'sigur'])
    expect(pvs[0]).toMatchObject({
      tronson: { cod: 'T3', sursa: 'text' }, faza: { cod: 'SANT' }, numar: { canonic: '63A', serie: 'A' },
      data: { inceput: '2025-09-11', sfarsit: '2025-09-13' }, localizare: { tip: 'interval', segmente: [{ de_la_m: 5000, pana_la_m: 5600 }] },
      planse_brut: 'Ds. nr. X-01 Plan sintetic', proiect_nr: '9999/2020', dispozitie: null, se_poate_trece_la: 'urmatoarea faza',
      semnatari_roluri: ['ctc', 'sef_santier', 'diriginte', 'rte'],
    })
    expect(pvs[1].numar).toEqual({ fara_numar: true })
    expect(pvs[1].motive).toEqual([{ cod: 'km_in_afara_tronsonului', detaliu: '35000 m, 40000 m' }])
    expect(pvs[2].motive.map(m => m.cod).sort()).toEqual(['faza_nerecunoscuta', 'paragraf_nerecunoscut'])
    expect(pvs[2].localizare.tip).toBe('ca_in_document')
    expect(pvs[2].observatii).toContain('fără „Se poate trece la”')
    expect(pvs[3]).toMatchObject({ faza: { cod: 'CURATARE_SUDURI' }, cantitati: { n_suduri: 12 }, concluzii: 'Prima fraza.\nA doua fraza a concluziilor.' })
  })

  it('numele din subsol nu apar nicăieri în rezultat', async () => {
    const d = await citesteDocx(await docx(corp))
    const r = citesteSursa(d.paragrafe, { cale: 'X:/TRONSON 3/f.docx', subsol: d.subsol })
    const tot = JSON.stringify(r)
    for (const n of ['Zzsintetic', 'Qqfictiv', 'Wwinventat', 'Kkimaginar']) expect(tot).not.toContain(n)
  })

  it('un titlu rupt altfel decât împărțirea = numitor diferit (nimic nu dispare tacit)', async () => {
    const rupt = pv({ data: '01.10.2025', faza: 'executie sant – TRONSON 3', km: 'km5+000 – km5+100' }) +
      p('Text liber: PROCESE-VERBALE, apoi titlul vechi: LUCRARILOR CE DEVIN ASCUNSE fara antet')
    const d = await citesteDocx(await docx(rupt))
    const { sursa } = citesteSursa(d.paragrafe, { cale: 'X:/TRONSON 3/f.docx', subsol: d.subsol })
    expect(sursa.numitor_pvla).toBe(2)
    expect(sursa.pv_gasite).toBe(1)
    expect(sursa.incertitudini.map(i => i.cod)).toContain('numitor_diferit')
    expect(sursa.stare).toBe('citit_incomplet')
  })

  it('tronson din text contra dosar = contradictoriu, fără tronson ales', async () => {
    const d = await citesteDocx(await docx(pv({ data: '01.10.2025', faza: 'executie sant – TRONSON 1', km: 'km5+000 – km5+100' })))
    const { pv: [x] } = citesteSursa(d.paragrafe, { cale: 'X:/TRONSON 2/f.docx', subsol: d.subsol })
    expect(x.tronson).toBeNull()
    expect(x.motive).toContainEqual({ cod: 'tronson_contradictoriu', detaliu: 'text T1, dosar T2' })
  })

  it('text după „Se poate trece la”, înaintea subsolului: numărat și semnalat, necopiat (poate fi un nume)', async () => {
    const d = await citesteDocx(await docx(pv({ data: '01.10.2025', faza: 'executie sant – TRONSON 1', km: 'km1+000 – km1+100' }) + p('Intocmit, Zzsintetic Aasintetic') + p('')))
    const { pv: [x] } = citesteSursa(d.paragrafe, { cale: 'X:/TRONSON 1/f.docx', subsol: d.subsol })
    expect(x.stare).toBe('de_verificat')
    expect(x.motive).toEqual([{ cod: 'text_dupa_ultima_rubrica', detaliu: '1 rânduri înaintea subsolului (textul nu se copiază: poate conține nume)' }])
    expect(JSON.stringify(x)).not.toContain('Zzsintetic')
  })

  it('fără subsol cu roluri = de verificat', async () => {
    const d = await citesteDocx(await docx(pv({ data: '01.10.2025', faza: 'executie sant – TRONSON 1', km: 'km1+000 – km1+100' }), { subsol: null }))
    const { pv: [x] } = citesteSursa(d.paragrafe, { cale: 'X:/f.docx', subsol: d.subsol })
    expect(x.motive.map(m => m.cod)).toEqual(['roluri_semnatari_negasite'])
  })

  it('paragrafele: tab, rând nou, text șters ignorat, casete fără dublură', () => {
    const x = `<w:body><w:p><w:r><w:t>A</w:t></w:r><w:r><w:tab/></w:r><w:r><w:t>B</w:t><w:br/><w:t>C</w:t></w:r><w:del><w:r><w:delText>STERS</w:delText></w:r></w:del></w:p>` +
      `<w:p><w:r><mc:AlternateContent><mc:Choice><w:txbxContent><w:p><w:r><w:t>CASETA</w:t></w:r></w:p></w:txbxContent></mc:Choice><mc:Fallback><w:txbxContent><w:p><w:r><w:t>CASETA</w:t></w:r></w:p></w:txbxContent></mc:Fallback></mc:AlternateContent></w:r></w:p><w:p w14:paraId="1"/></w:body>`
    expect(paragrafeDinXml(x)).toEqual(['A\tB\nC', 'CASETA', ''])
  })
})

describe('PDF cu text (rânduri, continuare pe rânduri rupte)', () => {
  const linii = [
    'Cod il_000_001', 'S.C FIRMA SINTETICA SRL', 'OBIECTIVUL: „CONDUCTA SINTETICA', 'PE TRASEU INVENTAT”',
    'PROCES – VERBAL PENTRU VERIFICAREA CALITATII', 'LUCRARILOR CE DEVIN ASCUNSE', 'Nr. … …… . Data 19.07.2025',
    'Faza din lucrare supusa verificarii : Realizarea culoarului de lucru cu decopertarea', 'stratului vegetal pentru montajul conductei', '-TRONSON 1.',
    'Elemente de identificare ( sector , portiune , ax , cota , etc. ) : intre km0+000 –', 'km0+750',
    'Verificarile s-au facut pe baza prevederilor proiectului nr. 9999/2020 si a planselor', 'nr. : Ds. nr. X-01 Plan sintetic sau a', 'dispozitiei de santier nr. 1 / Iulie 2025',
    'Concluzii : Realizarea culoarului s-a facut', 'conform proiectului.', 'Se poate trece la : montajul tevilor.',
    'CTC Sef Santier DIRIGINTE RTE', 'Numele Zzsintetic Qqfictiv Wwinventat Kkimaginar', 'Prenumele Aasintetic Bbfictiv Ccinventat Ddimaginar', 'Semnatura',
  ]
  it('rubricile pe mai multe rânduri se reunesc; subsolul nu iese în rezultat', () => {
    const { pv: [x], sursa } = citesteSursa(linii, { cale: 'X:/f.pdf', continuare: true, pagini: linii.map(() => 1), total_pagini: 1 })
    expect(sursa.incertitudini).toEqual([])
    // concluziile din PDF = doar rândul rubricii; rândul al doilea se numără (nu se poate deosebi de un nume)
    expect(x.concluzii).toBe('Realizarea culoarului s-a facut')
    expect(x.motive).toEqual([{ cod: 'text_neatribuit', detaliu: '1 rânduri fără etichetă lângă subsol (textul nu se copiază: poate conține nume)' }])
    expect(x).toMatchObject({
      stare: 'de_verificat', faza: { cod: 'CULOAR' }, tronson: { cod: 'T1', sursa: 'text' },
      localizare: { segmente: [{ de_la_m: 0, pana_la_m: 750 }] }, planse_brut: 'Ds. nr. X-01 Plan sintetic',
      dispozitie: { nr_brut: '1 / Iulie 2025' }, se_poate_trece_la: 'montajul tevilor.', ancora: { pagini: [1] },
      semnatari_roluri: ['ctc', 'sef_santier', 'diriginte', 'rte'],
    })
    const tot = JSON.stringify(x)
    for (const n of ['Zzsintetic', 'Aasintetic', 'Kkimaginar']) expect(tot).not.toContain(n)
  })
  it('PDF: niciun rând fără etichetă nu se lipește la „Se poate trece la” (numărat, necopiat), nici cu literă mică', () => {
    for (const rand of ['Zzsintetic Qqfictiv', 'zzsintetic qqfictiv', 'si executia santului.']) {
      const l = linii.slice(0, 17).concat(['Se poate trece la : montajul tevilor', rand, ...linii.slice(18)])
      const { pv: [x] } = citesteSursa(l, { cale: 'X:/f.pdf', continuare: true })
      expect(x.se_poate_trece_la).toBe('montajul tevilor')
      expect(x.motive.map(m => m.cod)).toEqual(['text_neatribuit'])
      expect(JSON.stringify(x).toLowerCase()).not.toContain('zzsintetic')
    }
  })
  it('PDF: după o frază încheiată în concluzii, un rând fără etichetă nu se lipește (poate fi un nume)', () => {
    const l = linii.slice(0, 15).concat(['Concluzii : Lucrarea s-a facut.', 'popescu sintetic', ...linii.slice(17)])
    const { pv: [x] } = citesteSursa(l, { cale: 'X:/f.pdf', continuare: true })
    expect(x.concluzii).toBe('Lucrarea s-a facut.')
    expect(x.motive.map(m => m.cod)).toEqual(['text_neatribuit'])
    expect(JSON.stringify(x)).not.toContain('popescu')
  })
  it('text OCR stricat: PV necitit, fișierul semnalat', () => {
    const rau = ['PROCES – VERBAL PENTRU VERIFICAREA CALITATII', 'LUCRARILOR CE DEVIN ASCUNSE', 'Nr. 5A Data 1.1.2025', 'Fa1.a din lucrarc supusa vcrilicarii : curntarc', 'Elcmcntc de idcntificarc km2-H00O']
    const { pv: [x], sursa } = citesteSursa(rau, { cale: 'X:/scan.pdf', continuare: true })
    expect(x.stare).toBe('necitit')
    expect(sursa.incertitudini.map(i => i.cod)).toContain('text_necitibil')
  })
})

describe('regresii review r1 (Jakarinos)', () => {
  it('numere luate întregi: „2,5 buc”, km cu 4 zecimale, al doilea km fără prefix', () => {
    const a = citesteCantitati('curatare – 2,5 buc suduri', 'CURATARE_SUDURI')
    expect(a.cantitati.n_suduri).toBeUndefined()
    expect(a.probleme).toEqual(['număr de suduri ilizibil (altă formă decât „– N buc”)'])
    expect(citesteCantitati('curatare – 2.5 buc', 'CURATARE_SUDURI').cantitati.n_suduri).toBeUndefined()
    expect(citesteCantitati('curbe 1,5 buc curbe').cantitati.nr_curbe).toBeUndefined()
    expect(citesteLocalizare('intre km1+000.1234 – km1+100').ilizibil).toBe(true)
    expect(citesteLocalizare('intre km1+000 - 1+100')).toMatchObject({ ilizibil: true })
    expect(citesteLocalizare('intre km1+000 - 1+100').motiv).toMatch(/fără prefix/)
  })
  it('PDF: capul tabelului de semnături pe rânduri separate nu intră în concluzii (fără nume în rezultat)', () => {
    const l = ['PROCES – VERBAL PENTRU VERIFICAREA CALITATII', 'LUCRARILOR CE DEVIN ASCUNSE', 'Nr. … Data 01.02.2026',
      'Faza din lucrare supusa verificarii : executie sant – TRONSON 1', 'Elemente de identificare : km1+000 – km1+100',
      'Verificarile s-au facut pe baza prevederilor proiectului nr. 0/2020 si a planselor nr. : Plan sau a dispozitiei de santier nr. … din data …',
      'Concluzii: Conform.', 'CTC', 'Zzsintetic Aasintetic', 'RTE']
    const { pv: [x] } = citesteSursa(l, { cale: 'X:/f.pdf', continuare: true })
    expect(x.concluzii).toBe('Conform.')
    expect(JSON.stringify(x)).not.toContain('Zzsintetic')
    expect(x.semnatari_roluri).toEqual(['ctc', 'rte'])
  })
  it('PDF: PV pe două pagini — rubricile de pe pagina 2 (după subsol + antet) se citesc; continuarea concluziilor se numără', () => {
    const l = ['PROCES – VERBAL PENTRU VERIFICAREA CALITATII', 'LUCRARILOR CE DEVIN ASCUNSE', 'Nr. … Data 01.02.2026',
      'Faza din lucrare supusa verificarii : executie sant – TRONSON 1', 'Elemente de identificare : km1+000 – km1+100',
      'Verificarile s-au facut pe baza prevederilor proiectului nr. 0/2020 si a planselor nr. : Plan sau a dispozitiei de santier nr. … din data …',
      'Concluzii : Prima parte.', 'CTC Sef Santier DIRIGINTE RTE', 'Numele Zzsintetic Qqfictiv', 'Semnatura',
      'Cod il_000_001', 'S.C FIRMA SINTETICA SRL', 'OBIECTIVUL: „CONDUCTA SINTETICA', 'PE TRASEU INVENTAT”',
      'Continuarea concluziilor: lucrarea necesita refacere.', 'Se poate trece la : pat.', 'CTC Sef Santier DIRIGINTE RTE', 'Numele Zzsintetic']
    const pagini = l.map((_, i) => (i < 10 ? 1 : 2))
    const { pv: [x] } = citesteSursa(l, { cale: 'X:/f.pdf', continuare: true, pagini })
    expect(x.concluzii).toBe('Prima parte.')
    expect(x.se_poate_trece_la).toBe('pat.')
    expect(x.ancora.pagini).toEqual([1, 2])
    expect(x.stare).toBe('de_verificat')
    expect(x.motive.map(m => m.cod)).toEqual(['text_neatribuit'])
    expect(JSON.stringify(x)).not.toContain('Zzsintetic')
  })
  it('PDF: antetul paginii fără ghilimeaua de închidere = semnalat, nu înghițit tacit', () => {
    const l = ['PROCES – VERBAL PENTRU VERIFICAREA CALITATII', 'LUCRARILOR CE DEVIN ASCUNSE', 'Nr. … Data 01.02.2026',
      'Faza din lucrare supusa verificarii : executie sant – TRONSON 1', 'Concluzii : a.', 'CTC Sef Santier DIRIGINTE RTE',
      'Cod il_000_001', 'r1', 'r2', 'r3', 'r4', 'r5', 'r6']
    const { pv: [x] } = citesteSursa(l, { cale: 'X:/f.pdf', continuare: true, pagini: l.map((_, i) => (i < 6 ? 1 : 2)) })
    expect(x.motive.map(m => m.cod)).toContain('antet_pagina_neinchis')
  })
  it('r2: km cu coadă numerică lipită; cantități repetate / ambigue semnalate', () => {
    expect(citesteLocalizare('intre km1+000.12.34 - km1+100').ilizibil).toBe(true)
    expect(citesteLocalizare('km1+000,5,1 - km1+100').ilizibil).toBe(true)
    const a = citesteCantitati('curatare - 2 buc suduri si 3 buc', 'CURATARE_SUDURI')
    expect(a.cantitati.n_suduri).toBeUndefined()
    expect(a.probleme).toEqual(['număr de suduri ilizibil (altă formă decât „– N buc”)'])
    const b = citesteCantitati('1.000,5 buc suduri')
    expect(b.cantitati.n_suduri).toBeUndefined()
    expect(b.probleme).toEqual(['număr de suduri ilizibil (altă formă decât „– N buc”)'])
    const c = citesteCantitati('2 buc curbe si 3 buc curbe')
    expect(c.cantitati.nr_curbe).toBeUndefined()
    expect(c.probleme).toEqual(['număr de curbe ilizibil (altă formă decât „– N buc”)'])
    expect(citesteCantitati('montare curba 10° = 2 buc ; 30° = 1 buc', 'MONTAJ_CURBA')).toEqual({ cantitati: {}, probleme: [] })
  })
  it('r3: numere cu spațiu luate întregi (ilizibile), „L ≈” nu e valoare, „L =” fără număr semnalat', () => {
    const a = citesteCantitati('curatare - 1 000 buc suduri', 'CURATARE_SUDURI')
    expect(a.cantitati.n_suduri).toBeUndefined()
    expect(a.probleme).toEqual(['număr de suduri ilizibil (altă formă decât „– N buc”)'])
    const b = citesteCantitati('montare teava L= 1 068m')
    expect(b.cantitati.lungimi_m).toEqual([])
    expect(b.probleme[0]).toMatch(/ambiguă/)
    expect(citesteCantitati('lansare L ≈ 500m').probleme).toEqual(['lungime aproximativă („L ≈”): nu se ia ca valoare'])
    expect(citesteCantitati('lansare L= ...m').probleme).toEqual(['lungime ilizibilă (1 × „L =” fără număr + m)'])
    expect(citesteCantitati('curatare din zona sudurilor – 84 buc – TRONSON 6', 'CURATARE_SUDURI').cantitati.n_suduri).toBe(84)
    expect(citesteCantitati('TRONSON 6 – 84 buc', 'CURATARE_SUDURI').cantitati.n_suduri).toBeUndefined()   // „6 – 84” = posibil interval
  })
  it('r3: PDF — rândurile de după concluzii se lipesc doar dacă urmează o rubrică; lângă subsol se numără (fără nume)', () => {
    const baza = ['PROCES – VERBAL PENTRU VERIFICAREA CALITATII', 'LUCRARILOR CE DEVIN ASCUNSE', 'Nr. … Data 01.02.2026',
      'Faza din lucrare supusa verificarii : executie sant – TRONSON 1', 'Elemente de identificare : km1+000 – km1+100',
      'Verificarile s-au facut pe baza prevederilor proiectului nr. 0/2020 si a planselor nr. : Plan sau a dispozitiei de santier nr. … din data …']
    const a = citesteSursa([...baza, 'Concluzii : Lucrarea este conforma', 'Popescu Sintetic', 'CTC'], { cale: 'X:/f.pdf', continuare: true }).pv[0]
    expect(a.concluzii).toBe('Lucrarea este conforma')
    expect(a.stare).toBe('de_verificat')
    expect(a.motive.map(m => m.cod)).toContain('text_neatribuit')
    expect(JSON.stringify(a)).not.toContain('Popescu')
    // r4: și între două rubrici (urmat de „Se poate trece la”), rândul nu se copiază
    const b = citesteSursa([...baza, 'Concluzii : Lucrarea este conforma', 'Popescu Sintetic', 'Se poate trece la : pat.', 'CTC'], { cale: 'X:/f.pdf', continuare: true }).pv[0]
    expect(b.concluzii).toBe('Lucrarea este conforma')
    expect(b.se_poate_trece_la).toBe('pat.')
    expect(b.stare).toBe('de_verificat')
    expect(JSON.stringify(b)).not.toContain('Popescu')
    const c = citesteSursa([...baza, 'Concluzii : Conform.', 'Se poate trece la : pat.', 'CTC'], { cale: 'X:/f.pdf', continuare: true }).pv[0]
    expect(c.stare).toBe('sigur')
  })
  it('r12 (auto): tronsonul, codul subtraversării și obiectul se iau întregi / fără echivoc', () => {
    expect(tronsonDinText('executie sant – TRONSON 12A')).toEqual({ ilizibil: true })
    expect(tronsonDinText('executie sant – TRONSON 1-2')).toEqual({ ilizibil: true })
    expect(tronsonDinText('executie sant – TRONSON 1/2')).toEqual({ ilizibil: true })
    expect(tronsonDinText('executie sant – TRONSONUL')).toEqual({ ilizibil: true })
    expect(tronsonDinText('executie sant – TRONSON 3.')).toEqual({ cod: 'T3' })
    // r13
    for (const t of ['TRONSON 1.2', 'TRONSON 1,2', 'TRONSON 1 - 2']) expect(tronsonDinText(t), t).toEqual({ ilizibil: true })
    for (const t of ['subtraversare TD5.6', 'subtraversare TD5,6', 'subtraversare TD5 / 6']) expect(subtraversareDinText(t).ambiguu, t).toBeTruthy()
    expect(tronsonDinText('astupat sant – TRONSON 11, km 3')).toEqual({ cod: 'T11' })
    expect(citesteCantitati('curatare TR1 S1 - TR1 S5 R', 'CURATARE_SUDURI').probleme.some(p => p.startsWith('interval de suduri cu altă formă'))).toBe(true)
    expect(citesteCantitati('curatare TR1 S1 - TR1 S5-6 - 4 buc', 'CURATARE_SUDURI').probleme.some(p => p.startsWith('interval de suduri cu altă formă'))).toBe(true)
    expect(citesteCantitati('curatare din zona sudurilor TR1 S1 ÷ TR1 S108 – 108 buc – TRONSON 1', 'CURATARE_SUDURI').probleme).toEqual([])
    expect(subtraversareDinText('subtraversare TD5A')).toEqual({ ambiguu: ['TD5A'] })
    expect(subtraversareDinText('subtraversare TD5/6')).toEqual({ ambiguu: ['TD5/6'] })
    expect(subtraversareDinText('subtraversare drum TD6 DC16')).toEqual({ cod: 'TD6' })
    expect(obiectDinText('IZOLARE_SUDURI', 'izolare suduri conducta si tub de protectie')).toBeNull()
    expect(obiectDinText('IZOLARE_SUDURI', 'izolare suduri tubului de protectie')).toBe('tub_protectie')
  })
  it('r11: toate intervalele de suduri se păstrează; un cod de sudură în afara lor = problemă', () => {
    const a = citesteCantitati('curatare suduri TR1 S1 - TR1 S5 si TR1 S8 - TR1 S12 - 10 buc - TRONSON 1', 'CURATARE_SUDURI')
    expect(a.cantitati.intervale_suduri_brut).toEqual(['TR1 S1 - TR1 S5', 'TR1 S8 - TR1 S12'])
    expect(a.probleme).toEqual([])
    const b = citesteCantitati('curatare suduri TR1 S1 - TR1 S5 si S9 - 6 buc', 'CURATARE_SUDURI')
    expect(b.probleme).toEqual(['cod de sudură în afara unui interval „S a ÷ S b”'])
    // r12: capătul lipit de altceva nu se taie
    for (const t of ['curatare suduri TR1 S1 - TR1 S5/1 - TRONSON 1', 'curatare TR1 S1 - TR1 S5.2 - 4 buc', 'curatare TR1 S1 - TR1 S5 / 1']) {
      expect(citesteCantitati(t, 'CURATARE_SUDURI').probleme.some(p => p.startsWith('interval de suduri cu altă formă')), t).toBe(true)
    }
    expect(citesteCantitati('curatare TR1 S1 - TR1 S5 - 5 buc', 'CURATARE_SUDURI').probleme).toEqual([])
    expect(citesteCantitati('curatare TR1 S1 - TR1 S5R - 5 buc', 'CURATARE_SUDURI').probleme).toEqual([])
  })
  it('r6: localizarea doar în forma „(între) km a – km b” / „(la) km a” (listă albă)', () => {
    for (const t of ['km1+000 sau km1+100', 'intre km1+000 ori km1+100', 'aprox. km1+000', 'km1+000 (traversare drum)', 'intre km1+000 – km1+100 – km1+200',
      'zona podului', 'intre km1+000 si zona podului', 'intre km1+000 si km1+100', 'de la km1+000 si km1+100', 'intre km1+000', 'de la km1+000']) {
      expect(citesteLocalizare(t).ilizibil, t).toBe(true)
    }
    expect(citesteLocalizare('intre km1+000 ÷ km1+100').segmente).toEqual([{ de_la_m: 1000, pana_la_m: 1100 }])
    expect(citesteLocalizare('de la km1+000 pana la km1+100').segmente).toEqual([{ de_la_m: 1000, pana_la_m: 1100 }])
    expect(citesteLocalizare('la km1+000.').segmente).toEqual([{ km_m: 1000 }])
    expect(citesteLocalizare('intre km0+000 – km0+834 si km1+584 - km1+850 ;').segmente).toHaveLength(2)
  })
  it('r5: cantitatea se ia doar în forma formularului „– N buc” (listă albă)', () => {
    for (const t of ['curatare intre 2 si 5 buc suduri - TRONSON 1', 'curatare ≤ 5 buc suduri - TRONSON 1', 'curatare max. 5 buc suduri',
      'curatare aprox – 5 buc', 'curatare –5 buc', 'curatare – 10845 buc', 'curatare (5 buc)']) {
      const r = citesteCantitati(t, 'CURATARE_SUDURI')
      expect(r.cantitati.n_suduri, t).toBeUndefined()
      expect(r.probleme, t).toEqual(['număr de suduri ilizibil (altă formă decât „– N buc”)'])
    }
    expect(citesteCantitati('montare teava L= 97.6m pe culoar de lucru – 7 buc suduri -TRONSON 1.', 'MONTAJ_FIR').cantitati).toEqual({ lungimi_m: [97.6], n_suduri: 7 })
    expect(citesteCantitati('curba – 3 buc curbe').cantitati.nr_curbe).toBe(3)
    // formele reale: „buc” lipit, liniuță lipită de cuvânt
    expect(citesteCantitati('curatare din zona sudurilor TR1 S109 ÷ TR1 S146 – 37buc – TRONSON 1', 'CURATARE_SUDURI').cantitati.n_suduri).toBe(37)
    expect(citesteCantitati('curatare din zona sudurilor– 32buc – TRONSON 1', 'CURATARE_SUDURI').cantitati.n_suduri).toBe(32)
    expect(citesteCantitati('curatare TR1 S1-5 buc', 'CURATARE_SUDURI').cantitati.n_suduri).toBeUndefined()
    expect(citesteCantitati('curatare 2-5buc', 'CURATARE_SUDURI').probleme).toHaveLength(1)
  })
  it('r4: interval în fața lui „buc” și km cu capăt necitit = semnalate, fără valoare', () => {
    const a = citesteCantitati('curatare - 2-5 buc suduri - TRONSON 1', 'CURATARE_SUDURI')
    expect(a.cantitati.n_suduri).toBeUndefined()
    expect(a.probleme).toEqual(['număr de suduri ilizibil (altă formă decât „– N buc”)'])
    expect(citesteCantitati('curatare 2 - 5 buc', 'CURATARE_SUDURI').cantitati.n_suduri).toBeUndefined()
    expect(citesteCantitati('curatare din zona sudurilor TR1 S1 ÷ TR1 S108 – 108 buc – TRONSON 1', 'CURATARE_SUDURI'))
      .toEqual({ cantitati: { n_suduri: 108, intervale_suduri_brut: ['TR1 S1 ÷ TR1 S108'] }, probleme: [] })
    const b = citesteCantitati('curatare 2-5 buc si 3 buc suduri', 'CURATARE_SUDURI')
    expect(b.cantitati.n_suduri).toBeUndefined()
    expect(citesteLocalizare('intre km1+000 - km?+100')).toMatchObject({ ilizibil: true })
    expect(citesteLocalizare('intre km1+000 - km 1 + abc')).toMatchObject({ ilizibil: true })
    expect(citesteLocalizare('intre km1+000 - km1+100')).toMatchObject({ tip: 'interval' })
  })
  it('r2: antet de pagină neînchis până la sfârșitul PV-ului = semnalat (textul nu dispare tacit)', () => {
    const l = ['PROCES – VERBAL PENTRU VERIFICAREA CALITATII', 'LUCRARILOR CE DEVIN ASCUNSE', 'Nr. … Data 01.02.2026',
      'Faza din lucrare supusa verificarii : executie sant – TRONSON 1', 'Elemente de identificare : km1+000 – km1+100',
      'Verificarile s-au facut pe baza prevederilor proiectului nr. 0/2020 si a planselor nr. : Plan sau a dispozitiei de santier nr. … din data …',
      'Concluzii : a.', 'Se poate trece la : b.', 'CTC', 'Cod il_000_001', 'OBIECTIVUL fara inchidere', 'Lucrarea necesita refacere.']
    const { pv: [x] } = citesteSursa(l, { cale: 'X:/f.pdf', continuare: true, pagini: l.map((_, i) => (i < 9 ? 1 : 2)) })
    expect(x.stare).toBe('de_verificat')
    expect(x.motive).toContainEqual({ cod: 'antet_pagina_neinchis', detaliu: '3 rânduri de antet neînchis până la sfârșitul PV-ului' })
  })
  it('cheia semantică ține toată rubrica „Verificările” (alt proiect = alt document)', async () => {
    const a = pv({ data: '01.10.2025', faza: 'executie sant – TRONSON 2', km: 'km2+000 – km2+390' })
    const b = a.replace('proiectului nr. 9999/2020', 'proiectului nr. 8888/2020')
    const d = await citesteDocx(await docx(a + b))
    const { pv: [x, y] } = citesteSursa(d.paragrafe, { cale: 'X:/TRONSON 2/f.docx', subsol: d.subsol })
    expect(x.proiect_nr).toBe('9999/2020')
    expect(y.proiect_nr).toBe('8888/2020')
    expect(textCheieSemantica(x)).not.toBe(textCheieSemantica(y))
    expect(x.texte_brute.data).toBe('01.10.2025')
  })
  it('r8: „Verificările” doar cu punctele formularului = planșe și proiect necompletate (de verificat)', async () => {
    const a = pv({ data: '01.10.2025', faza: 'executie sant – TRONSON 1', km: 'km1+000 – km1+100' })
      .replace('proiectului nr. 9999/2020', 'proiectului nr. ....').replace('Ds. nr. X-01 Plan sintetic', '....')
    const d = await citesteDocx(await docx(a))
    const { pv: [x] } = citesteSursa(d.paragrafe, { cale: 'X:/TRONSON 1/f.docx', subsol: d.subsol })
    expect(x.planse_brut).toBeNull()
    expect(x.proiect_nr).toBeNull()
    expect(x.motive.map(m => m.cod)).toEqual(['proiect_necompletat', 'planse_necompletate'])
  })
  it('r9: „Verificările” pe structura fixă: proiect gol, proiect repetat, altă formă = semnalate', async () => {
    const baza = pv({ data: '01.10.2025', faza: 'executie sant – TRONSON 1', km: 'km1+000 – km1+100' })
    const citeste = async x => { const d = await citesteDocx(await docx(x)); return citesteSursa(d.paragrafe, { cale: 'X:/TRONSON 1/f.docx', subsol: d.subsol }).pv[0] }
    const a = await citeste(baza.replace('proiectului nr. 9999/2020  si', 'proiectului nr.   si'))
    expect(a.proiect_nr).toBeNull()
    expect(a.motive.map(m => m.cod)).toEqual(['proiect_necompletat'])
    const b = await citeste(baza.replace('proiectului nr. 9999/2020', 'proiectului nr. P1 si proiectului nr. P2'))
    expect(b.proiect_nr).toBeNull()
    expect(b.motive).toEqual([{ cod: 'verificari_forma_neasteptata', detaliu: 'etichetă repetată' }])
    const c = await citeste(baza.replace('proiectului nr. 9999/2020', 'proiectului nr. 9999/2020 si 8888/2021'))
    expect(c.proiect_nr).toBeNull()
    expect(c.motive.map(m => m.cod)).toEqual(['proiect_ilizibil'])
    // r10: o etichetă incompletă a dispoziției nu e înghițită de planșe
    const f = await citeste(baza.replace(/sau a dispozitiei de santier nr\.[^<]*/, 'sau a dispozitiei de santier 7 din data 01.10.2025'))
    expect(f.planse_brut).toBeNull()
    expect(f.dispozitie).toBeNull()
    expect(f.motive.map(m => m.cod)).toEqual(['verificari_forma_neasteptata'])
    const g = await citeste(baza.replace('Ds. nr. X-01 Plan sintetic', 'Plan X conform dispozitiei 3'))
    expect(g.motive.map(m => m.cod)).toEqual(['verificari_forma_neasteptata'])
    const h = await citeste(baza.replace(/sau a dispozitiei de santier nr\.[^<]*/, 'sau a dispozitiei de santier nr. 1 din data 02.10.2025'))
    expect(h.dispozitie).toEqual({ nr_brut: '1', data_brut: '02.10.2025' })
    const e = await citeste(baza)
    expect(e).toMatchObject({ proiect_nr: '9999/2020', planse_brut: 'Ds. nr. X-01 Plan sintetic', dispozitie: null, stare: 'sigur' })
  })
  it('„Concluzii :” fără text = de verificat', async () => {
    const d = await citesteDocx(await docx(pv({ data: '01.10.2025', faza: 'executie sant – TRONSON 1', km: 'km1+000 – km1+100', concluzii: '…….' })))
    const { pv: [x] } = citesteSursa(d.paragrafe, { cale: 'X:/TRONSON 1/f.docx', subsol: d.subsol })
    expect(x.motive.map(m => m.cod)).toEqual(['concluzii_necompletate'])
  })
})

describe('subtraversare dedusă din poziție, dubluri, variante, raport', () => {
  it('dedusă doar între două PV-uri ale aceleiași subtraversări, aceeași zi', async () => {
    const corp = [
      pv({ data: '05.05.2026', faza: 'executie sant subtraversare drum TD9 – TRONSON 4', km: 'km11+000 – km11+030' }),
      pv({ data: '05.05.2026', faza: 'curatare suprafete metalice din zona sudurilor – 4 buc', km: 'km11+000 – km11+030' }),
      pv({ data: '05.05.2026', faza: 'astupat sant subtraversare drum TD9 – TRONSON 4', km: 'km11+000 – km11+030' }),
      pv({ data: '06.05.2026', faza: 'curatare suprafete metalice din zona sudurilor – 4 buc', km: 'km11+000 – km11+030' }),
    ].join('')
    const d = await citesteDocx(await docx(corp))
    const { pv: x } = citesteSursa(d.paragrafe, { cale: 'X:/TRONSON 4/f.docx', subsol: d.subsol })
    expect(x[1].subtraversare).toBeNull()
    expect(x[1].subtraversare_dedusa).toEqual({ cod: 'TD9', motiv: 'între două PV-uri ale aceleiași subtraversări, aceeași zi' })
    expect(x[3].subtraversare_dedusa).toBeUndefined()
    expect(x[1].stare).toBe('sigur')
  })

  it('dubluri identice și variante; nimic șters', async () => {
    const a = pv({ data: '01.10.2025', faza: 'executie sant – TRONSON 2', km: 'km2+000 – km2+390', sePoate: 'montarea tevilor' })
    const b = pv({ data: '01.10.2025', faza: 'executie sant – TRONSON 2', km: 'km2+000 – km2+390', sePoate: 'montarea tevilor.' })
    const d = await citesteDocx(await docx(a + a + b))
    const { pv: x } = citesteSursa(d.paragrafe, { cale: 'X:/TRONSON 2/f.docx', subsol: d.subsol })
    let i = 0
    for (const q of x) { q.id = `f#${i++}`; q.tip_sursa = 'la_sl'; q.cheie_semantica = await sha256Hex(textCheieSemantica(q)) }
    marcheazaDubluri(x)
    expect(x.map(q => q.dublura_identica_a ?? null)).toEqual([null, 'f#0', null])
    expect(x.map(q => q.grup_varianta)).toEqual(['V001', 'V001', 'V001'])
    expect(x).toHaveLength(3)
  })

  it('raportul numără pe tronson × stare', async () => {
    const d = await citesteDocx(await docx(pv({ data: '01.10.2025', faza: 'executie sant – TRONSON 2', km: 'km2+000 – km2+390' }) + pv({ data: '0x.10.2025', faza: 'executie sant – TRONSON 2', km: 'km2+000 – km2+390' })))
    const r = citesteSursa(d.paragrafe, { cale: 'X:/TRONSON 2/f.docx', subsol: d.subsol, tip_sursa: 'la_sl' })
    const pvs = r.pv.map((q, k) => ({ ...q, id: `f#${k}`, tip_sursa: 'la_sl' }))
    expect(numaratori(pvs).peTronson.T2).toEqual({ sigur: 1, de_verificat: 1, necitit: 0, total: 2 })
    const md = raportMd({ versiune: 'v', surse: [r.sursa], pv: pvs })
    expect(md).toContain('| T2 | 1 | 1 | 0 | 2 | 0 | 0 |')
    expect(md).toContain('data_ilizibila: 0x.10.2025')
  })
})
