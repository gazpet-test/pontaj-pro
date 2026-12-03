// Cititorul PV-urilor istorice (CTC S4d). Fixturi SINTETICE (texte inventate, nume inventate, km inventați);
// valorile așteptate sunt scrise de mână din textul fixturii, nu calculate cu codul testat (L25).
import { describe, it, expect } from 'vitest'
import JSZip from 'jszip'
import {
  normalizeazaText, citesteData, citesteNumar, citesteLocalizare, clasificaFaza, citesteFaza, compileazaGramatica, tronsonDinCale,
  rolurileDinText, citesteDocx, citesteSursa, paragrafeDinXml, analizaParagrafXml,
  marcheazaDubluri, textCheieSemantica, sha256Hex, raportMd, FAZE_CITIRE, numaratori,
} from './pvlaIstoric.js'
import { codeazaTextXml } from './pvlaXmlText.js'
import { PREFIXE_WORD, EroareXml } from './pvlaXmlCitire.js'

// rubrica fazei citită pe gramatica fazei din catalog (codul din clasificaFaza)
const F = t => { const f = clasificaFaza(t); return f.cod ? citesteFaza(t, f.cod) : { motiv: `faza ${f.motiv}` } }

// rădăcina unei părți declară prefixele, ca în fișierele scrise de Word (analizorul strict refuză un prefix nedeclarat)
const NS_W = PREFIXE_WORD.w
const W = Object.entries(PREFIXE_WORD).map(([k, v]) => `xmlns:${k}="${v}"`).join(' ')
const esc = codeazaTextXml   // codarea comună (un singur pas), aceeași ca la generator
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
    // r15 (gramatică strictă): seria se scrie lipită; „63 A”, „63A-”, „063A” = în afara formei
    for (const t of ['63 A', '63A-', '-63A', '063A', '63A:']) expect(citesteNumar(t).ilizibil, t).toBe(true)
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
    // r16: ziua / luna cu exact 2 cifre; nimic după an
    for (const t of ['1.07.2025', '01.7.2025', '7 - 9.07.2025', '28.07.2025.', '28.07.2025…', '28.07.2025 2', '028.07.2025']) expect(citesteData(t).ilizibil, t).toBe(true)
    // r17 (review r16): „…” = trei puncte și ÎNĂUNTRUL datei, nu un separator
    for (const t of ['01…02…2026', '01.02…2026', '01…02.2026', '17…19.07.2025', '17.07…19.07.2025', '29.12… – 03.01.2026']) expect(citesteData(t).ilizibil, t).toBe(true)
    expect(citesteData('……….').lipsa).toBe(true)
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
  // formele REALE ale formularului (copiate din PV-urile „la SL”, fără nume): fiecare se citește complet, într-un singur fel
  it('tronsonul din text (formă completă) și din dosar', () => {
    expect(F('executie sant conducta – TRONSON 7').tronson).toBe('T7')
    expect(F('astupat sant conducta TRONSON 2').tronson).toBe('T2')
    expect(F('Realizarea culoarului de lucru cu decopertarea stratului vegetal pentru montajul conductei de transport gaze naturale cu diametrul Dn600-TRONSON 11.').tronson).toBe('T11')
    expect(F('readucere teren la starea initiala – TRONSON 4')).toEqual({ tronson: 'T4', subtraversare: null, obiect: null, cantitati: {} })
    expect(F('executie sant conducta').tronson).toBeNull()
    // „TR3” din codul sudurii nu e tronsonul; tronsonul e doar „TRONSON n” de la capăt
    expect(F('curatare suprafete metalice din zona sudurilor TR3 S1 ÷ TR3 S225 – 225 buc – TRONSON 3')).toEqual({
      tronson: 'T3', subtraversare: null, obiect: null, cantitati: { n_suduri: 225, intervale_suduri_brut: ['TR3 S1 ÷ TR3 S225'] } })
    expect(F('executie sant conducta – TRONSON 1 si TRONSON 2').motiv).toBe('text în afara formei: - TRONSON 1 SI TRONSON 2')
    expect(F('executie sant conducta – tronsonul nr. 3').motiv).toMatch(/^text în afara formei: /)
    expect(tronsonDinCale('X:\\dosar\\TRONSON 10\\fisier.docx')).toBe('T10')
    expect(tronsonDinCale('X:/dosar/PVLA TRONSON 2.docx')).toBeNull()
  })
  it('subtraversarea numită explicit (drum, apă, THC, CF)', () => {
    expect(F('Executie gropi de pozitie la subtraversare drum TD6 DC16 – TRONSON 4').subtraversare).toBe('TD6')
    expect(F('montare tub de protectie Dn800, L= 14m pentru subtraversare drum TD4 DJ 607A – TRONSON 3')).toMatchObject({ subtraversare: 'TD4', cantitati: { lungimi_m: [14] } })
    expect(F('executie sant conducta pentru montarea conductei si curbelor care formează subtraversarea THC 4 - TRONSON 8').subtraversare).toBe('THC4')
    expect(F('executie sant conducta pentru montarea conductei si curbelor care formează subtraversarea Pr. Zegaia TA1 - TRONSON 1').subtraversare).toBe('TA1')
    expect(F('astupat sant conducta pentru montarea conductei si curbelor care formează subtraversarea TA9 – P. Cosustea Mica - TRONSON 9').subtraversare).toBe('TA9')
    expect(F('executie pat din pamant maruntit la sant conducta pentru montarea conductei si curbelor care formează subtraversarea TD1 DE - TRONSON 2').subtraversare).toBe('TD1')
    expect(F('Executie gropi de pozitie la subtraversare CF Coridorul Orient/Est Meditaranean, varianta 3 de ocolire Balota, la km 336+ 160').subtraversare).toBe('CF')
    expect(F('astupat sant conducta la subtraversare drum TD1 si TD2 – TRONSON 4').motiv).toMatch(/^text în afara formei: /)
    expect(F('executie sant conducta – TRONSON 1').subtraversare).toBeNull()
  })
  it('lungimi (RO/EN), două lungimi; separator ambiguu / aproximare / lipsă = în afara formei', () => {
    expect(F('montare teava Dn600 (610 x 7.10 mm) protejata mecanic, L= 475,8m pe culoar de lucru – 39 buc suduri -TRONSON 1.').cantitati).toEqual({ lungimi_m: [475.8], n_suduri: 39 })
    expect(F('montare teava Dn600 (610 x 7.10 mm) protejata mecanic, L= 972 m pe culoar de lucru – 80 buc suduri – TRONSON 7').cantitati).toEqual({ lungimi_m: [972], n_suduri: 80 })
    expect(F('introducere teava Dn600 (610 x 7.10 mm) protejata mecanic, L= 27.2m prin tubul de protectie Dn800, L= 17m izolat si protejat mecanic subtraversare drum TD9 DJ671E – TRONSON 6.'))
      .toEqual({ tronson: 'T6', subtraversare: 'TD9', obiect: null, cantitati: { lungimi_m: [27.2, 17] } })
    for (const l of ['L= 1.068m', 'L= 1 068m', 'L ≈ 500m', 'L= ...m', 'L= m', 'L= 0561m', 'L= 97.60m']) {
      const t = `lansare teava Dn600 (610 x 7.10 mm, L360NE) protejata anticoroziv, ${l} – TRONSON 10`
      expect(F(t).motiv, l).toMatch(/^text în afara formei: L/)
    }
  })
  it('numărul de suduri / curbe doar în forma formularului „– N buc”', () => {
    const cur = x => `curatare suprafete metalice din zona sudurilor${x} – TRONSON 1`
    expect(F(cur(' – 37buc')).cantitati).toEqual({ n_suduri: 37 })
    expect(F('curatare suprafete metalice din zona sudurilor– 32buc – TRONSON 1').cantitati).toEqual({ n_suduri: 32 })
    expect(F('montare curba CMF Ø610 x 8.0 mm L360NE -2 buc – TRONSON 11').cantitati).toEqual({ nr_curbe: 2 })
    expect(F('montare curba CMF Ø610 x 8.0 mm L360NE-2 buc – TRONSON 11').motiv).toMatch(/^text în afara formei: /)   // „L360NE-2” lipit
    expect(F('curatare suprafete metalice din zona sudurilor-8 buc').motiv).toMatch(/^text în afara formei: /)
    for (const x of [' – 2,5 buc', ' – 2.5 buc', ' – 1 000 buc', ' – 2-5 buc', ' – 2 – 5 buc', ' intre 2 si 5 buc', ' ≤ 5 buc', ' max. 5 buc',
      ' aprox – 5 buc', ' (5 buc)', ' – 10845 buc', ' – 2 buc suduri si 3 buc', ' – 0 buc', ' – 05 buc', ' – 5 buc curbe']) {
      expect(F(cur(x)).motiv, x).toMatch(/^text în afara formei: /)
    }
    expect(F('montare curba CMF Ø610 x 8.0 mm L360NE 10° = 2 buc ; 30° = 1 buc - TRONSON 1').motiv).toMatch(/^text în afara formei: L360NE 10°/)
  })
  it('obiectul doar când e scris fără echivoc', () => {
    expect(F('curatare suprafete metalice din zona sudurilor tubului de protectie Dn800 – 4 buc').obiect).toBe('tub_protectie')
    expect(F('izolare portiuni de conducta din zona sudurilor – 8 buc').obiect).toBe('conducta')
    expect(F('izolare portiuni de conducta Dn600 (610 x 7.10 mm) din zona sudurilor – 5 buc').obiect).toBe('conducta')
    expect(F('izolare portiuni de conducta din zona sudurilor tubului de protectie Dn800 – 4 buc').obiect).toBeNull()   // amândouă pomenite
    expect(F('curatare suprafete metalice din zona sudurilor – 8 buc').obiect).toBeNull()
    expect(F('executie sant conducta – TRONSON 1').obiect).toBeNull()
  })
  it('toate formele reale ale „la SL” (schelete) se citesc într-un singur fel', () => {
    // un exemplu pe fiecare formă din gramatică; „mai multe forme posibile” ar fi tot în afara formei
    const forme = [
      'executie sant conducta – TRONSON 8', 'astupat si compactat sant conducta -TRONSON 10', 'astupat sant conducta - TRONSON 7',
      'Realizarea culoarului de lucru cu decopertarea stratului vegetal pentru montajul conductei de transport gaze naturale cu diametrul Dn600 -TRONSON 10.',
      'montare teava Dn600 (610 x 7.10 mm, L360NE) protejata anticoroziv, L= 561m pe culoar de lucru – TRONSON 2',
      'montare teava Dn600 (610 x 7.10 mm, L360NE) protejata anticoroziv, L= 23m', 'montare teava Dn600 (610 x 8.80 mm, L360NE) protejata anticoroziv, L= 35m',
      'lansare teava Dn600 (610 x 7.10 mm, L360NE) protejata anticoroziv, L= 631m pe culoar de lucru – TRONSON 11',
      'izolare portiuni de conducta din zona sudurilor – TR1 S1 ÷ TR1 S108 – 108 buc – TRONSON 1',
      'executie pat din pamant maruntit TRONSON 2', 'redare teren la starea initiala – TRONSON 1',
      'executie sant conducta pentru montarea tubului de protecție DN800 și a conductei Dn600 care formează subtraversare drum TD3 DC18',
      'executie sant conducta pentru montarea conductei si curbelor care formează subtraversarea TA2 P. Husnita - TRONSON 1',
      'astupat sant conducta la sant conducta pentru montarea conductei si curbelor care formează subtraversarea THC1 - TRONSON 2',
      'astupat sant conducta la subtraversarea CF Coridorul Orient/Est Meditaranean, varianta 3 de ocolire Balota, la km 336+ 160',
      'introducere teava Dn600 (610 x 7.10 mm) protejata mecanic, L= 69.7m prin tubul de protectie Dn800, L= 49m izolat si protejat mecanic.',
      'Executie gropi de pozitie la subtraversare drum TD12 DC – TRONSON 9',
    ]
    for (const t of forme) expect(F(t).motiv, t).toBeUndefined()
  })
  it('un text care se potrivește cu DOUĂ forme nu e citit (nici cu prima)', () => {
    const g = compileazaGramatica({ SANT: ['EXECUTIE SANT CONDUCTA(?: DESCHIS)?', 'EXECUTIE SANT CONDUCTA DESCHIS'] })
    expect(citesteFaza('executie sant conducta deschis – TRONSON 2', 'SANT', g)).toEqual({ motiv: '2 forme posibile pentru același text' })
    expect(citesteFaza('executie sant conducta – TRONSON 2', 'SANT', g).tronson).toBe('T2')
    expect(citesteFaza('executie sant conducta – TRONSON 2', 'PAT', g)).toEqual({ motiv: 'faza PAT nu are gramatică' })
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
    // faza nerecunoscută care pomenește un tronson: nici textul, nici dosarul nu dau tronsonul (r16), deci km fără limite
    expect(pvs[2].motive.map(m => m.cod).sort()).toEqual(['faza_nerecunoscuta', 'paragraf_nerecunoscut', 'tronson_necitit'])
    expect(pvs[2].tronson).toBeNull()
    expect(pvs[2].localizare.tip).toBe('interval')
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
    const rupt = pv({ data: '01.10.2025', faza: 'executie sant conducta – TRONSON 3', km: 'km5+000 – km5+100' }) +
      p('Text liber: PROCESE-VERBALE, apoi titlul vechi: LUCRARILOR CE DEVIN ASCUNSE fara antet')
    const d = await citesteDocx(await docx(rupt))
    const { sursa } = citesteSursa(d.paragrafe, { cale: 'X:/TRONSON 3/f.docx', subsol: d.subsol })
    expect(sursa.numitor_pvla).toBe(2)
    expect(sursa.pv_gasite).toBe(1)
    expect(sursa.incertitudini.map(i => i.cod)).toContain('numitor_diferit')
    expect(sursa.stare).toBe('citit_incomplet')
  })

  it('tronson din text contra dosar = contradictoriu, fără tronson ales', async () => {
    const d = await citesteDocx(await docx(pv({ data: '01.10.2025', faza: 'executie sant conducta – TRONSON 1', km: 'km5+000 – km5+100' })))
    const { pv: [x] } = citesteSursa(d.paragrafe, { cale: 'X:/TRONSON 2/f.docx', subsol: d.subsol })
    expect(x.tronson).toBeNull()
    expect(x.motive).toContainEqual({ cod: 'tronson_contradictoriu', detaliu: 'text T1, dosar T2' })
  })

  it('text după „Se poate trece la”, înaintea subsolului: numărat și semnalat, necopiat (poate fi un nume)', async () => {
    const d = await citesteDocx(await docx(pv({ data: '01.10.2025', faza: 'executie sant conducta – TRONSON 1', km: 'km1+000 – km1+100' }) + p('Intocmit, Zzsintetic Aasintetic') + p('')))
    const { pv: [x] } = citesteSursa(d.paragrafe, { cale: 'X:/TRONSON 1/f.docx', subsol: d.subsol })
    expect(x.stare).toBe('de_verificat')
    expect(x.motive).toEqual([{ cod: 'text_dupa_ultima_rubrica', detaliu: '1 rânduri înaintea subsolului (textul nu se copiază: poate conține nume)' }])
    expect(JSON.stringify(x)).not.toContain('Zzsintetic')
  })

  it('fără subsol cu roluri = de verificat', async () => {
    const d = await citesteDocx(await docx(pv({ data: '01.10.2025', faza: 'executie sant conducta – TRONSON 1', km: 'km1+000 – km1+100' }), { subsol: null }))
    const { pv: [x] } = citesteSursa(d.paragrafe, { cale: 'X:/f.docx', subsol: d.subsol })
    expect(x.motive.map(m => m.cod)).toEqual(['roluri_semnatari_negasite'])
  })

  it('r17: text ascuns / modificări urmărite / stil care ascunde = PV de verificat (ce citim poate să nu fie ce se vede)', async () => {
    const run = (t, rpr = '') => `<w:r>${rpr ? `<w:rPr>${rpr}</w:rPr>` : ''}<w:t xml:space="preserve">${t}</w:t></w:r>`
    const corpCu = fazaXml => [p('PROCES – VERBAL PENTRU VERIFICAREA CALITATII'), p('LUCRARILOR CE DEVIN ASCUNSE'), p('Nr. 1A Data 01.10.2025'),
      `<w:p>${run('Faza din lucrare supusa verificarii : executie sant conducta – TRONSON 1')}${fazaXml}</w:p>`,
      p('Elemente de identificare ( sector , portiune , ax , cota , etc. ) : km1+000 – km1+100'),
      p('Verificarile s-au facut pe baza prevederilor proiectului nr. 9999/2020 si a planselor nr. : Plan sau a dispozitiei de santier nr. … din data …'),
      p('Concluzii : Conform.'), p('Se poate trece la : pat.')].join('')
    const citeste = async (fazaXml, extra = {}) => {
      const z = new JSZip()
      z.file('word/document.xml', `<?xml version="1.0" encoding="UTF-8"?><w:document ${W}><w:body>${corpCu(fazaXml)}<w:sectPr/></w:body></w:document>`)
      z.file('word/footer1.xml', SUBSOL)
      for (const [k, v] of Object.entries(extra)) z.file(k, v)
      const d = await citesteDocx(await z.generateAsync({ type: 'uint8array' }))
      return citesteSursa(d.paragrafe, { cale: 'X:/TRONSON 1/f.docx', subsol: d.subsol, suspecte: d.suspecte, stil_ascuns: d.stil_ascuns }).pv[0]
    }
    expect((await citeste('')).stare).toBe('sigur')
    for (const x of [run('2', '<w:vanish/>'), run('2', '<w:vanish w:val="1"/>'), run('2', '<w:specVanish/>'), run('2', '<w:webHidden/>'),
      `<w:ins w:id="1" w:author="x">${run('2')}</w:ins>`, `<w:del w:id="1" w:author="x"><w:r><w:delText>2</w:delText></w:r></w:del>`,
      `<w:moveFrom w:id="1" w:author="x">${run('2')}</w:moveFrom>`]) {
      const r = await citeste(x)
      expect(r.stare, x).toBe('de_verificat')
      expect(r.motive.map(m => m.cod), x).toContain('text_ascuns_sau_modificari')
    }
    expect((await citeste(run('', '<w:vanish w:val="false"/>'))).stare).toBe('sigur')   // dezactivat explicit
    const st = await citeste('', { 'word/styles.xml': `<w:styles ${W}><w:style w:styleId="X"><w:rPr><w:vanish/></w:rPr></w:style></w:styles>` })
    expect(st.motive).toContainEqual({ cod: 'text_ascuns_sau_modificari', detaliu: 'un stil al documentului ascunde text' })
  })
  it('paragrafele: tab, rând nou, text șters ignorat, casete fără dublură', () => {
    const x = `<w:body><w:p><w:r><w:t>A</w:t></w:r><w:r><w:tab/></w:r><w:r><w:t>B</w:t><w:br/><w:t>C</w:t></w:r><w:del><w:r><w:delText>STERS</w:delText></w:r></w:del></w:p>` +
      `<w:p><w:r><mc:AlternateContent><mc:Choice><w:txbxContent><w:p><w:r><w:t>CASETA</w:t></w:r></w:p></w:txbxContent></mc:Choice><mc:Fallback><w:txbxContent><w:p><w:r><w:t>CASETA</w:t></w:r></w:p></w:txbxContent></mc:Fallback></mc:AlternateContent></w:r></w:p><w:p w14:paraId="1"/></w:body>`
    expect(paragrafeDinXml(x)).toEqual(['A\tB\nC', 'CASETA', ''])
  })

  // r18 (constatarea r17): semnele speciale din Word se recunosc în ORICE formă de scriere XML, iar un element nerecunoscut nu se
  // pierde tăcut — PV-ul iese de verificat cu motivul „semn nerecunoscut în fișier”.
  const SOFT = String.fromCharCode(0xAD)
  const FORME = (el, at = 'w14:x="1"') => [`<${el}/>`, `<${el} />`, `<${el}></${el}>`, `<${el} ></${el} >`, `<${el} ${at}/>`,
    `<${el}\n/>`, `<${el}>\n  </${el}>`, `<${el} ${at}></${el}>`]
  const SEMNE = [['w:tab', '\t'], ['w:br', '\n'], ['w:cr', '\n'], ['w:noBreakHyphen', '-'], ['w:softHyphen', SOFT]]
  const runR = (t, rpr = '') => `<w:r>${rpr ? `<w:rPr>${rpr}</w:rPr>` : ''}<w:t xml:space="preserve">${t}</w:t></w:r>`
  // semnul stă între „Nr. ” și „1” sau (intre) între „1” și „2”: pierdut tăcut, „Nr. 1<semn>2” ar ieși „sigur” 12
  const corpNr = (nrXml, intre = false) => [p('PROCES – VERBAL PENTRU VERIFICAREA CALITATII'), p('LUCRARILOR CE DEVIN ASCUNSE'),
    `<w:p>${runR(intre ? 'Nr. 1' : 'Nr. ')}${nrXml}${runR(`${intre ? '2' : '1'} Data 01.10.2025`)}</w:p>`,
    p('Faza din lucrare supusa verificarii : executie sant conducta – TRONSON 1'),
    p('Elemente de identificare ( sector , portiune , ax , cota , etc. ) : km1+000 – km1+100'),
    p('Verificarile s-au facut pe baza prevederilor proiectului nr. 9999/2020 si a planselor nr. : Plan sau a dispozitiei de santier nr. … din data …'),
    p('Concluzii : Conform.'), p('Se poate trece la : pat.')].join('')
  const citesteNr = async (nrXml, { document: docXml, subsol = SUBSOL, intre = false } = {}) => {
    const z = new JSZip()
    z.file('word/document.xml', docXml ?? `<?xml version="1.0" encoding="UTF-8"?><w:document ${W}><w:body>${corpNr(nrXml, intre)}<w:sectPr/></w:body></w:document>`)
    z.file('word/footer1.xml', subsol)
    const d = await citesteDocx(await z.generateAsync({ type: 'uint8array' }))
    return citesteSursa(d.paragrafe, { cale: 'X:/TRONSON 1/f.docx', subsol: d.subsol, suspecte: d.suspecte, stil_ascuns: d.stil_ascuns,
      nerecunoscute: d.nerecunoscute, semne_document: d.semne_document })
  }

  it('r18: fiecare semn special e tradus în caracterul lui, în toate formele de scriere (gol, cu spațiu, deschis + închis, cu atribute)', () => {
    for (const [el, car] of SEMNE) {
      for (const f of FORME(el)) {
        expect(analizaParagrafXml(`<w:p><w:r><w:t>A</w:t>${f}<w:t>B</w:t></w:r></w:p>`), f).toEqual({ text: `A${car}B`, necunoscute: [] })
        expect(analizaParagrafXml(`<w:p ><w:r ><w:t>A</w:t>${f}<w:t>B</w:t></w:r ></w:p >`).text, f).toBe(`A${car}B`)
      }
    }
    // textul: cu / fără atribute, gol, deschis + închis gol, CDATA, entități; spațiile de așezare între elemente nu contează
    for (const [x, t] of [['<w:t>A</w:t>', 'A'], ['<w:t xml:space="preserve"> A </w:t>', ' A '], ['<w:t >A</w:t >', 'A'], ['<w:t/>', ''],
      ['<w:t />', ''], ['<w:t></w:t>', ''], ['<w:t><![CDATA[A<B]]></w:t>', 'A<B'], ['<w:t>A&amp;B&#45;&#x2D;</w:t>', 'A&B--'],
      ['\n  <w:t>A</w:t>\n', 'A']]) {
      expect(analizaParagrafXml(`<w:p><w:r>${x}</w:r></w:p>`), x).toEqual({ text: t, necunoscute: [] })
    }
    // definițiile de tabulatori din formatarea paragrafului NU sunt text (o expresie tolerantă la scriere le-ar fi luat drept tab)
    expect(analizaParagrafXml('<w:p><w:pPr><w:tabs><w:tab w:val="left" w:pos="720"/><w:tab w:val="clear" w:pos="1440" /></w:tabs>' +
      '<w:rPr><w:b/></w:rPr></w:pPr><w:r><w:rPr><w:noProof/></w:rPr><w:t>A</w:t></w:r></w:p>')).toEqual({ text: 'A', necunoscute: [] })
    // elemente cunoscute fără text vizibil: câmpuri (doar rezultatul se vede), semne de carte, corectură, comentarii, pagină
    expect(analizaParagrafXml('<w:p><w:bookmarkStart w:id="0" w:name="x"/><w:proofErr w:type="spellStart"/><w:commentRangeStart w:id="1"/>' +
      '<w:r><w:fldChar w:fldCharType="begin"><w:ffData><w:name w:val="T"/><w:textInput><w:default w:val="ZZ"/></w:textInput></w:ffData></w:fldChar></w:r>' +
      '<w:r><w:instrText xml:space="preserve"> FORMTEXT </w:instrText></w:r><w:r><w:fldChar w:fldCharType="separate"/></w:r>' +
      '<w:r><w:lastRenderedPageBreak/><w:t>A</w:t></w:r><w:r><w:fldChar w:fldCharType="end"/></w:r><w:commentRangeEnd w:id="1"/>' +
      '<w:r><w:commentReference w:id="1"/></w:r><w:bookmarkEnd w:id="0"/>' +
      '<w:hyperlink r:id="x"><w:r><w:t>B</w:t></w:r></w:hyperlink><w:fldSimple w:instr="PAGE"><w:r><w:t>C</w:t></w:r></w:fldSimple>' +
      '<w:sdt><w:sdtPr><w:alias w:val="Q"/></w:sdtPr><w:sdtContent><w:r><w:t>D</w:t></w:r></w:sdtContent></w:sdt><!-- nota --></w:p>'))
      .toEqual({ text: 'ABCD', necunoscute: [] })
    // și paragraful însuși poate fi închis cu spațiu („</w:p >”): nu se pierde, nu se lipește de următorul
    expect(paragrafeDinXml('<w:body><w:p><w:r><w:t>A</w:t></w:r></w:p ><w:p ><w:r><w:t>B</w:t></w:r></w:p\n></w:body>')).toEqual(['A', 'B'])
  })

  it('r18: cratima nedespărțitoare / opțională, tab-ul și rândul nou în orice formă ajung în rubrică (Nr. -1 nu mai iese „sigur” 1)', async () => {
    const baza = (await citesteNr('')).pv[0]
    expect([baza.stare, baza.numar?.canonic]).toEqual(['sigur', '1'])
    const lipit = (await citesteNr('', { intre: true })).pv[0]
    expect([lipit.stare, lipit.numar?.canonic]).toEqual(['sigur', '12'])
    for (const [el] of SEMNE) {
      for (const f of FORME(el)) {
        // între cifre: semnul tradus rupe numărul → nu mai e „sigur” (nici 12, nici 1)
        const x = (await citesteNr(`<w:r>${f}</w:r>`, { intre: true })).pv[0]
        expect(x.stare, f).toBe('de_verificat')
        expect(x.motive.map(m => m.cod), f).not.toContain('semn_nerecunoscut')   // recunoscut: tradus, apoi refuzat de gramatică
        // înaintea numărului: cratimele (nedespărțitoare / opțională) nu sunt spațiu → „Nr. -1” nu iese „sigur” 1 (constatarea r17);
        // tab-ul / rândul nou sunt spațiu vizibil în act → „Nr. ⇥1” rămâne 1, citit sigur
        const y = (await citesteNr(`<w:r>${f}</w:r>`)).pv[0]
        if (['w:noBreakHyphen', 'w:softHyphen'].includes(el)) expect(y.stare, f).toBe('de_verificat')
        else expect([y.stare, y.numar?.canonic], f).toEqual(['sigur', '1'])
      }
    }
  })

  // r19 (constatarea r18): entitățile XML se decodează O SINGURĂ DATĂ. Un act care are scris literal „Nr. &#49;” nu iese „sigur”
  // cu numărul 1; o referință invalidă nu se ghicește (de verificat, semn nerecunoscut).
  it('r19: text literal cu forme de entități rămâne literal (decodare într-un singur pas)', async () => {
    const cazuri = [   // [XML-ul din <w:t>, textul pe care îl vede omul în Word]
      ['&#x26;#49;', '&#49;'], ['&amp;#49;', '&#49;'], ['&#38;#x31;', '&#x31;'], ['&amp;amp;', '&amp;'], ['&amp;amp;#49;', '&amp;#49;'],
      ['&amp;lt;w:t&amp;gt;', '&lt;w:t&gt;'], ['&lt;w:t&gt;', '<w:t>'], ['&#60;w:t&#62;', '<w:t>'], ['&#x3C;&#x2F;w:t&#x3E;', '</w:t>'],
    ]
    for (const [x, t] of cazuri) {
      expect(analizaParagrafXml(`<w:p><w:r><w:t>A${x}B</w:t></w:r></w:p>`), x).toEqual({ text: `A${t}B`, necunoscute: [] })
      // în PV: „Nr. <literal>” nu dă niciodată numărul 1 „sigur”
      const v = (await citesteNr(`<w:r><w:t>${x}</w:t></w:r>`)).pv[0]
      expect(v.stare, x).toBe('de_verificat')
      expect(v.numar?.canonic ?? null, x).not.toBe('1')
    }
    // forma exactă din constatare: „Nr. &#x26;#49; Data …” într-un singur <w:t>
    const doc = `<?xml version="1.0" encoding="UTF-8"?><w:document ${W}><w:body>` + corpNr('').replace('<w:t xml:space="preserve">Nr. </w:t></w:r><w:r><w:t xml:space="preserve">1 Data', '<w:t xml:space="preserve">Nr. &#x26;#49; Data') + '<w:sectPr/></w:body></w:document>'
    expect(doc).toContain('Nr. &#x26;#49; Data 01.10.2025')
    const exact = (await citesteNr('', { document: doc })).pv[0]
    expect(exact.stare).toBe('de_verificat')
    expect(exact.numar?.canonic ?? null).not.toBe('1')
    // martorul: numărul scris ca referință validă (o singură dată) se citește normal
    // („Nr. ” + „2” din referință + „1 Data …” = „Nr. 21”)
    const martor = (await citesteNr('<w:r><w:t>&#50;</w:t></w:r>')).pv[0]
    expect([martor.stare, martor.numar?.canonic]).toEqual(['sigur', '21'])
  })

  // r20 (decizia owner-ului, varianta A): o referință invalidă face XML-ul invalid → analizorul strict refuză fișierul întreg
  // („necitit” cu motiv), în loc de „de verificat” cu textul ghicit pe jumătate.
  it('r20: referință XML invalidă (entitate necunoscută, „&” singur, cod nepermis, majuscule) = XML invalid, fișier necitit', async () => {
    for (const x of ['&foo;', '&', '&#49', '&#0;', '&#xFFFE;', '&#xD800;', '&#1114112;', '&#x110000;', '&#99999999999;', '&nbsp;', '&AMP;', '&Lt;', '&#X31;', '& amp;']) {
      expect(() => analizaParagrafXml(`<w:p><w:r><w:t>A${x}B</w:t></w:r></w:p>`), x).toThrow(EroareXml)
      await expect(citesteNr(`<w:r><w:t>${x}</w:t></w:r>`), x).rejects.toThrow(EroareXml)
    }
    // sfârșitul de rând literal se citește ca la orice cititor XML; CDATA nu se decodează
    expect(analizaParagrafXml('<w:p><w:r><w:t>A\r\nB\rC</w:t></w:r></w:p>').text).toBe('A\nB\nC')
    expect(analizaParagrafXml('<w:p><w:r><w:t>A&#13;B</w:t></w:r></w:p>').text).toBe('A\rB')
    expect(analizaParagrafXml('<w:p><w:r><w:t><![CDATA[&#49;&amp;]]></w:t></w:r></w:p>')).toEqual({ text: '&#49;&amp;', necunoscute: [] })
  })

  it('r18: element nerecunoscut (simbol, element inventat, desen, formulă, text în afara lui <w:t>) = de verificat, „semn nerecunoscut în fișier”', async () => {
    const cazuri = [
      ['<w:r><w:sym w:font="Symbol" w:char="F02D"/></w:r>', '<w:sym>'],
      ['<w:r><w:zzInventat /></w:r>', '<w:zzInventat>'],
      ['<w:r><w:ptab w:relativeTo="margin" w:alignment="center" w:leader="none"/></w:r>', '<w:ptab>'],
      ['<w:r><w:drawing><wp:inline><a:graphic/></wp:inline></w:drawing></w:r>', '<w:drawing>'],
      ['<w:r><mc:AlternateContent><mc:Choice Requires="w14"><w14:x/></mc:Choice><mc:Fallback><w:t>-</w:t></mc:Fallback></mc:AlternateContent></w:r>', '<mc:AlternateContent>'],
      ['<m:oMath><m:r><m:t>-</m:t></m:r></m:oMath>', '<m:oMath>'],
      ['<w:r>-</w:r>', 'text în afara lui <w:t>'],
      ['<w:r><w:tab>-</w:tab></w:r>', 'w:tab cu conținut'],
      ['<w:r><w:noBreakHyphen><w:t>-</w:t></w:noBreakHyphen></w:r>', 'w:noBreakHyphen cu conținut'],
      ['<w:zzNecunoscutInParagraf/>', '<w:zzNecunoscutInParagraf>'],
    ]
    for (const [xml, semn] of cazuri) {
      const x = (await citesteNr(xml)).pv[0]
      expect(x.stare, xml).toBe('de_verificat')
      expect(x.motive, xml).toContainEqual({ cod: 'semn_nerecunoscut', detaliu: `semn nerecunoscut în fișier: ${semn} (paragraful 2)` })
    }
  })

  it('r18: ce nu se poate citi în tot documentul (antet / subsol, casetă de text, alt prefix Word) = PV-uri de verificat, sursa „citit incomplet”', async () => {
    const subsolSym = SUBSOL.replace('<w:t xml:space="preserve">CTC</w:t>', '<w:t xml:space="preserve">C</w:t><w:sym w:char="F054"/><w:t xml:space="preserve">C</w:t>')
    expect(subsolSym).not.toBe(SUBSOL)
    const a = await citesteNr('', { subsol: subsolSym })
    expect(a.pv[0].stare).toBe('de_verificat')
    expect(a.pv[0].motive).toContainEqual({ cod: 'semn_nerecunoscut', detaliu: 'semn nerecunoscut în fișier: <w:sym> în word/footer1.xml' })
    expect(a.sursa.stare).toBe('citit_incomplet')
    const caseta = `<w:p><w:r><w:t>Nota </w:t></w:r><w:r><w:pict><v:shape><v:textbox><w:txbxContent>${p('CASETA')}</w:txbxContent></v:textbox></v:shape></w:pict></w:r></w:p>`
    const b = await citesteNr('', { document: `<w:document ${W}><w:body>${corpNr('')}${caseta}<w:sectPr/></w:body></w:document>` })
    expect(b.pv[0].motive).toContainEqual({ cod: 'semn_nerecunoscut', detaliu: 'semn nerecunoscut în fișier: 1 paragrafe cu casetă de text (textul lor nu se citește)' })
    // r20: elementele se recunosc după SPAȚIUL DE NUME, nu după textul „w:” — alt prefix legat de Word = citit normal
    const altPrefix = `<x:document xmlns:x="${NS_W}"><x:body>${corpNr('').replace(/w:/g, 'x:')}</x:body></x:document>`
    expect(altPrefix).not.toContain('<w:')
    const c = await citesteNr('', { document: altPrefix })
    expect([c.sursa.stare, c.pv[0].stare, c.pv[0].numar?.canonic]).toEqual(['citit', 'sigur', '1'])
    const implicit = `<document xmlns="${NS_W}"><body>${corpNr('').replace(/<(\/?)w:/g, '<$1').replace(/ xml:space="preserve"/g, '')}</body></document>`
    expect(implicit).not.toContain('w:')
    expect((await citesteNr('', { document: implicit })).pv[0].stare).toBe('sigur')   // spațiul de nume implicit (fără prefix)
    const strict = `<w:document xmlns:w="http://purl.oclc.org/ooxml/wordprocessingml/main"><w:body>${corpNr('')}</w:body></w:document>`
    expect((await citesteNr('', { document: strict })).pv[0].stare).toBe('sigur')   // formatul „Strict”
    // „w:” legat de alt spațiu de nume: nimic nu e Word → niciun PV citit, dar fișierul NU iese „fără PVLA”
    const altSpatiu = `<w:document xmlns:w="urn:altceva"><w:body>${corpNr('')}</w:body></w:document>`
    const e = await citesteNr('', { document: altSpatiu })
    expect(e.pv).toEqual([])
    expect(e.sursa.stare).toBe('citit_incomplet')
    expect(e.sursa.incertitudini).toContainEqual({ cod: 'semn_nerecunoscut', detaliu: 'semn nerecunoscut în fișier: rădăcina părții e <w:document> (urn:altceva), nu <w:document> din spațiul de nume Word' })
  })

  // ── r20: analizorul XML real (sax, mod strict) — clasele închise prin construcție ──
  const DOC = corp => `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document ${W}><w:body>${corp}<w:sectPr/></w:body></w:document>`
  const zipCu = async (docXml, extra = {}) => {
    const z = new JSZip()
    z.file('word/document.xml', docXml)
    z.file('word/footer1.xml', SUBSOL)
    for (const [k, v] of Object.entries(extra)) z.file(k, v)
    return z.generateAsync({ type: 'uint8array' })
  }
  const citesteOcteti = async octeti => {
    const d = await citesteDocx(octeti)
    return citesteSursa(d.paragrafe, { cale: 'X:/TRONSON 1/f.docx', subsol: d.subsol, suspecte: d.suspecte, stil_ascuns: d.stil_ascuns,
      nerecunoscute: d.nerecunoscute, semne_document: d.semne_document })
  }
  // „Nr. ” + <XML> + „1 Data …” (XML-ul pus direct în primul <w:t>, nu ca text codat)
  const docNr = x => DOC(corpNr('').replace('<w:t xml:space="preserve">Nr. </w:t>', `<w:t xml:space="preserve">Nr. ${x}</w:t>`))

  it('r20: CDATA = text literal, oricât ar semăna cu marcajul (constatarea r19: <mc:Fallback> în CDATA nu mai dispare)', async () => {
    const cazul = docNr('<![CDATA[<mc:Fallback>-</mc:Fallback>]]>')
    expect(cazul).toContain('Nr. <![CDATA[<mc:Fallback>-</mc:Fallback>]]></w:t>')
    const a = (await citesteNr('', { document: cazul })).pv[0]
    expect(a.stare).toBe('de_verificat')
    expect(a.numar).toEqual({ ilizibil: true, brut: 'Nr. <mc:Fallback>-</mc:Fallback>1'.slice(4) })
    // forma exactă din constatare: tot rândul într-un singur CDATA
    const exact = DOC(corpNr('').replace(/<w:p><w:r><w:t xml:space="preserve">Nr\. <\/w:t><\/w:r><w:r><w:t xml:space="preserve">1 Data 01\.10\.2025<\/w:t><\/w:r><\/w:p>/,
      `<w:p><w:r><w:t><![CDATA[Nr. <mc:Fallback>-</mc:Fallback>1 Data 01.10.2025]]></w:t></w:r></w:p>`))
    expect(exact).toContain('<![CDATA[Nr. <mc:Fallback>-</mc:Fallback>1 Data 01.10.2025]]>')
    const b = (await citesteNr('', { document: exact })).pv[0]
    expect(b.stare).toBe('de_verificat')
    expect(b.numar?.canonic ?? null).not.toBe('1')
    // CDATA cu marcaj de paragraf / rulaj înăuntru: rămâne text în același paragraf
    expect(paragrafeDinXml('<w:p><w:r><w:t><![CDATA[A</w:t></w:r></w:p><w:p><w:r><w:t>B]]></w:t></w:r></w:p>'))
      .toEqual(['A</w:t></w:r></w:p><w:p><w:r><w:t>B'])
    // martorul: CDATA cu text obișnuit (și rupt în două secțiuni) se citește ca textul lui
    const m = (await citesteNr('', { document: docNr('<![CDATA[]]><![CDATA[2]]>') })).pv[0]
    expect([m.stare, m.numar?.canonic]).toEqual(['sigur', '21'])
    // CDATA în afara lui <w:t> = text în afara locului lui (de verificat), CDATA în afara rădăcinii = XML invalid
    expect(analizaParagrafXml('<w:p><w:r><![CDATA[9]]></w:r></w:p>').necunoscute).toEqual(['text în afara lui <w:t>'])
    await expect(citesteOcteti(await zipCu(`${DOC('')}<![CDATA[x]]>`))).rejects.toThrow(/CDATA în afara elementului rădăcină/)
  })

  it('r20: comentariile nu sunt text (nici cele care conțin marcaj); instrucțiunile de procesare = semn nerecunoscut', async () => {
    const a = (await citesteNr('', { document: docNr('<!-- <w:t>9</w:t> -->') })).pv[0]
    expect([a.stare, a.numar?.canonic]).toEqual(['sigur', '1'])
    const b = (await citesteNr('<!-- 9 --><w:r><!--x--><w:t>2</w:t></w:r>', {})).pv[0]
    expect([b.stare, b.numar?.canonic]).toEqual(['sigur', '21'])
    expect(analizaParagrafXml('<w:p><w:r><w:t>A<!--B-->C</w:t></w:r></w:p>')).toEqual({ text: 'AC', necunoscute: [] })
    // în paragraf: motivul spune și unde (paragraful), pe lângă semnul pe tot documentul
    expect(analizaParagrafXml('<w:p><w:r><w:t>A<?x B?>C</w:t></w:r><?y?></w:p>')).toEqual({ text: 'AC', necunoscute: ['instrucțiune de procesare <?x?>', 'instrucțiune de procesare <?y?>'] })
    // instrucțiune de procesare: în paragraf, în formatare (pPr) sau înaintea rădăcinii → semn pe tot documentul
    for (const doc of [docNr('<?x 9?>'), DOC(corpNr('').replace('<w:r>', '<w:r><w:rPr><?x?></w:rPr>')),
      `<?xml version="1.0"?><?mso-application progid="Word.Document"?>${DOC('').replace(/^<\?xml[^>]*>/, '').replace('<w:sectPr/>', corpNr('') + '<w:sectPr/>')}`]) {
      const r = await citesteNr('', { document: doc })
      expect(r.pv[0].stare, doc.slice(0, 80)).toBe('de_verificat')
      expect(r.sursa.stare).toBe('citit_incomplet')
      expect(r.pv[0].motive.some(m => m.cod === 'semn_nerecunoscut' && m.detaliu.includes('instrucțiune de procesare'))).toBe(true)
    }
    // r21 (Jakarinos r20, P2): și în word/styles.xml
    const st = await citesteOcteti(await zipCu(DOC(corpNr('')), { 'word/styles.xml': `<w:styles ${W}><?audit x?></w:styles>` }))
    expect(st.pv[0].stare).toBe('de_verificat')
    expect(st.sursa.incertitudini).toContainEqual({ cod: 'semn_nerecunoscut', detaliu: 'semn nerecunoscut în fișier: instrucțiune de procesare <?audit?> în word/styles.xml' })
    expect((await citesteOcteti(await zipCu(DOC(corpNr('')), { 'word/styles.xml': `<w:styles ${W}/>` }))).pv[0].stare).toBe('sigur')
  })

  it('r20: entități numerice / numite / codate de două ori — o singură decodare, de analizor', () => {
    for (const [x, t] of [['&#49;', '1'], ['&#x31;', '1'], ['&#x0031;', '1'], ['&#0049;', '1'], ['&amp;#49;', '&#49;'], ['&#38;#49;', '&#49;'],
      ['&#x26;amp;', '&amp;'], ['&amp;amp;amp;', '&amp;amp;'], ['&lt;w:t&gt;', '<w:t>'], ['&quot;&apos;', `"'`], ['&#x219;&#537;', 'șș'],
      ['&#x1F600;', String.fromCodePoint(0x1F600)]]) {
      expect(analizaParagrafXml(`<w:p><w:r><w:t>${x}</w:t></w:r></w:p>`), x).toEqual({ text: t, necunoscute: [] })
    }
  })

  it('r20: alt prefix decât „w:” (amestecat în același paragraf), atribute în altă ordine / cu apostrof', async () => {
    // un rulaj scris cu alt prefix legat de Word, în mijlocul unui paragraf „w:”
    expect(analizaParagrafXml(`<w:p><w:r><w:t>A</w:t></w:r><x:r xmlns:x="${NS_W}"><x:tab/><x:t>B</x:t></x:r></w:p>`)).toEqual({ text: 'A\tB', necunoscute: [] })
    // un element cu nume Word dar din ALT spațiu de nume nu e luat drept Word (nici text, nici semn)
    expect(analizaParagrafXml('<w:p><w:r><y:t xmlns:y="urn:altceva">9</y:t></w:r></w:p>')).toEqual({ text: '', necunoscute: ['<y:t>'] })
    expect(analizaParagrafXml('<w:p><w:r xmlns:w="urn:altceva"><w:t>9</w:t></w:r></w:p>')).toEqual({ text: '', necunoscute: ['<w:r>'] })
    // atributele: ordinea, apostroful, spațiile din jurul „=”, prefixul atributului (după spațiul de nume)
    const cu = vanish => DOC(corpNr('').replace('<w:r><w:t xml:space="preserve">1 Data', `<w:r><w:rPr>${vanish}</w:rPr><w:t xml:space="preserve">1 Data`))
    for (const v of [`<w:vanish w:val='false'/>`, '<w:vanish  w:val = "0" />', '<w:vanish w14:x="1" w:val="off"/>', `<w:vanish q:val="false" xmlns:q="${NS_W}"/>`]) {
      expect((await citesteNr('', { document: cu(v) })).pv[0].stare, v).toBe('sigur')
    }
    for (const v of ['<w:vanish w:val="1" w14:x="1"/>', '<w:vanish w14:val="false"/>', '<w:vanish w:val="False"/>', '<w:vanish></w:vanish>',
      `<q:vanish xmlns:q="${NS_W}"/>`]) {
      expect((await citesteNr('', { document: cu(v) })).pv[0].motive.map(m => m.cod), v).toContain('text_ascuns_sau_modificari')
    }
  })

  it('r20: XML trunchiat — oricare început al documentului = XML invalid, niciodată citire parțială', async () => {
    const doc = DOC(corpNr(''))
    await expect(citesteOcteti(await zipCu(doc))).resolves.toBeTruthy()
    let refuzate = 0
    for (let k = 1; k < doc.length; k++) {
      await expect(citesteOcteti(await zipCu(doc.slice(0, k))), String(k)).rejects.toThrow(EroareXml)
      refuzate++
    }
    expect(refuzate).toBe(doc.length - 1)
    // și un subsol trunchiat refuză tot fișierul
    await expect(citesteOcteti(await zipCu(doc, { 'word/footer1.xml': SUBSOL.slice(0, -10) }))).rejects.toThrow(/footer1\.xml/)
  }, 120000)

  it('r20: BOM și codarea octeților (UTF-8 strict, UTF-16 cu BOM, declarația potrivită)', async () => {
    const doc = DOC(corpNr(''))
    const utf8 = new TextEncoder().encode(doc)
    const cu = (...parti) => { const u = new Uint8Array(parti.reduce((n, x) => n + x.length, 0)); let o = 0; for (const x of parti) { u.set(x, o); o += x.length } return u }
    const zipOcteti = async u8 => { const z = new JSZip(); z.file('word/document.xml', u8); z.file('word/footer1.xml', SUBSOL); return z.generateAsync({ type: 'uint8array' }) }
    const BOM8 = new Uint8Array([0xEF, 0xBB, 0xBF])
    expect((await citesteOcteti(await zipOcteti(cu(BOM8, utf8)))).pv[0].stare).toBe('sigur')
    await expect(citesteOcteti(await zipOcteti(cu(BOM8, BOM8, utf8)))).rejects.toThrow(EroareXml)   // BOM dublu
    // UTF-16 LE cu BOM: declarația trebuie să spună UTF-16
    const utf16 = s => { const u = new Uint8Array(2 + s.length * 2); u[0] = 0xFF; u[1] = 0xFE; for (let i = 0; i < s.length; i++) { u[2 + 2 * i] = s.charCodeAt(i) & 255; u[3 + 2 * i] = s.charCodeAt(i) >> 8 } return u }
    expect((await citesteOcteti(await zipOcteti(utf16(doc.replace('UTF-8', 'UTF-16'))))).pv[0].stare).toBe('sigur')
    await expect(citesteOcteti(await zipOcteti(utf16(doc)))).rejects.toThrow(/codarea UTF-8/)
    // octeți care nu sunt UTF-8 valid (în loc de „�” tăcut)
    const stricat = utf8.slice()
    stricat[doc.indexOf('Nr. ')] = 0xFF
    await expect(citesteOcteti(await zipOcteti(stricat))).rejects.toThrow(/UTF-8 valid/)
    await expect(citesteOcteti(await zipOcteti(new TextEncoder().encode(doc.replace('UTF-8', 'ISO-8859-2'))))).rejects.toThrow(EroareXml)
  })

  it('r20: XML invalid de orice fel = fișier necitit cu motiv (DOCTYPE, entitate proprie, rădăcini, nume, atribute, caractere)', async () => {
    const corp = corpNr('')
    const ctrl = String.fromCharCode(1), nonchar = String.fromCharCode(0xFFFF)
    const cazuri = [
      [`<!DOCTYPE d [<!ENTITY e "1">]>${DOC(corp).replace(/^<\?xml[^>]*>/, '').replace('Nr. </w:t>', 'Nr. &e;</w:t>')}`, /DOCTYPE/],
      [DOC(corp).replace('<w:sectPr/>', '<!ELEMENT x ANY><w:sectPr/>'), /declarație/],
      [DOC(corp) + `<w:document ${W}/>`, /al doilea element rădăcină/],
      [DOC(corp) + 'text', EroareXml],
      ['text' + DOC(corp), EroareXml],
      [' ' + DOC(corp), /nu e la începutul/],
      [DOC(corp).replace('?>', '?><!-- x --><?xml version="1.0"?>'), /nu e la începutul/],
      [DOC(corp).replace('<w:body>', '<w:body><w:p:x/>'), /nume de element/],
      [DOC(corp).replace('<w:body>', '<w:body><xmlns:p/>'), /nume de element/],
      [DOC(corp).replace('<w:body>', '<w:body><zz:p/>'), EroareXml],                     // prefix nedeclarat
      [DOC(corp).replace('<w:t xml:space="preserve">Nr. ', '<w:t xml:space="preserve" xml:space="default">Nr. '), /atribut dublu/],
      [DOC(corp).replace('<w:sectPr/>', `<w:sectPr w:rsidR="1" q:rsidR="2" xmlns:q="${NS_W}"/>`), /atribut dublu/],
      [DOC(corp).replace('</w:body>', '</w:Body>'), EroareXml],                         // închidere greșită
      [DOC(corp).replace('<w:sectPr/>', '<w:sectPr a=1/>'), EroareXml],                 // atribut fără ghilimele
      [DOC(corp).replace('Nr. ', `Nr. ${ctrl}`), /caracter nepermis/],
      [DOC(corp).replace('Nr. ', `Nr. ${nonchar}`), /caracter nepermis/],
      [DOC(corp).replace('Nr. ', `Nr. ${String.fromCharCode(0xD800)}`), EroareXml],      // surogat singur (TextEncoder îl face „�” → vezi mai jos)
      [DOC(corp).replace('<w:sectPr/>', `<w:sectPr w:x="${ctrl}"/>`), /caracter nepermis/],
      [DOC(corp).replace('<w:sectPr/>', `<!--${ctrl}--><w:sectPr/>`), /caracter nepermis/],
      [DOC(corp).replace('<w:sectPr/>', '<!-- a -- b --><w:sectPr/>'), EroareXml],      // „--” în comentariu
      ['<?xml version="1.0"?>', /fără element rădăcină|Unexpected end|rădăcină/],
      // r21 (Jakarinos r20, P2): spațiu după „<” / „</” și CDATA gol după rădăcină = XML invalid, nu „sigur”
      [DOC(corp).replace('Nr. </w:t>', 'Nr. </ w:t>'), /spațiu după/],
      [DOC(corp).replace('<w:sectPr/>', '< w:sectPr/>'), /spațiu după/],
      [DOC(corp) + '<![CDATA[]]>', /CDATA în afara/],
      ['', EroareXml],
    ]
    for (const [doc, eroare] of cazuri) {
      if (doc.includes(String.fromCharCode(0xD800))) continue   // TextEncoder înlocuiește surogatul singur (nu ajunge în fișier)
      await expect(citesteOcteti(await zipCu(doc)), doc.slice(0, 60)).rejects.toThrow(eroare)
    }
  })

  it('r20: în afara paragrafelor — tabelele se citesc, orice alt element / text = semn pe tot documentul', async () => {
    const corp = corpNr('')
    const tabel = `<w:tbl><w:tblPr/><w:tblGrid><w:gridCol w:w="1"/></w:tblGrid><w:tr><w:trPr/><w:tc><w:tcPr/>${p('Celula')}</w:tc></w:tr></w:tbl>`
    const a = await citesteNr('', { document: DOC(corp + tabel) })
    expect([a.sursa.stare, a.pv[0].stare]).toEqual(['citit', 'de_verificat'])   // „Celula” după „Se poate trece la” = text după ultima rubrică
    expect(a.pv[0].motive.map(m => m.cod)).toEqual(['text_dupa_ultima_rubrica'])
    for (const [x, semn] of [['text strain', 'text în afara paragrafelor'], ['<w:altChunk r:id="x"/>', '<w:altChunk> în afara paragrafelor'],
      ['<w:zz><w:p><w:r><w:t>Q</w:t></w:r></w:p></w:zz>', '<w:zz> în afara paragrafelor'],
      ['<mc:AlternateContent><mc:Choice Requires="w14"><w:p/></mc:Choice></mc:AlternateContent>', '<mc:AlternateContent> în afara paragrafelor'],
      ['<w:bookmarkStart w:id="1" w:name="x">t</w:bookmarkStart>', 'w:bookmarkStart cu conținut']]) {
      const r = await citesteNr('', { document: DOC(corp).replace('<w:body>', `<w:body>${x}`) })
      expect(r.sursa.incertitudini, x).toContainEqual({ cod: 'semn_nerecunoscut', detaliu: `semn nerecunoscut în fișier: ${semn}` })
      expect(r.pv[0].stare, x).toBe('de_verificat')
    }
    // marcajele goale și proprietățile din afara paragrafelor nu schimbă nimic
    const b = await citesteNr('', { document: DOC(corp).replace('<w:body>', '<w:body><w:bookmarkStart w:id="1" w:name="x"/><w:proofErr w:type="gramStart"/>') })
    expect([b.sursa.stare, b.pv[0].stare]).toEqual(['citit', 'sigur'])
  })

  // PROPRIETATE pe XML: oriunde s-ar pune un comentariu între două marcaje, textul citit e același; oriunde s-ar pune o
  // instrucțiune de procesare sau un element necunoscut în afara formatării, PV-ul NU mai iese „sigur”.
  it('r20: proprietate — comentariu / instrucțiune / element necunoscut pus după fiecare marcaj al corpului', async () => {
    const corp = corpNr('')
    const baza = await citesteNr('', { document: DOC(corp) })
    expect(baza.pv[0].stare).toBe('sigur')
    const pozitii = [...corp.matchAll(/>/g)].map(m => m.index + 1)
    // în interiorul formatării (*Pr) un element necunoscut nu e text vizibil: proprietățile se sar întregi (ca în Word)
    const inFormatare = k => { const inainte = corp.slice(0, k); return /<w:(?:pPr|rPr)>(?:(?!<\/w:(?:pPr|rPr)>)[\s\S])*$/.test(inainte) }
    let probe = 0
    for (const k of pozitii) {
      const pune = x => DOC(corp.slice(0, k) + x + corp.slice(k))
      const c = await citesteNr('', { document: pune('<!--<w:t>9</w:t>-->') })
      expect(JSON.stringify(c.pv), `comentariu la ${k}`).toBe(JSON.stringify(baza.pv))
      const i = await citesteNr('', { document: pune('<?x 9?>') })
      expect(i.pv[0].stare, `instrucțiune la ${k}`).toBe('de_verificat')
      if (!inFormatare(k)) {
        const e = await citesteNr('', { document: pune('<w:zz/>') })
        expect(e.pv[0]?.stare ?? 'fara_pv', `element la ${k}: ${corp.slice(Math.max(0, k - 30), k)}`).not.toBe('sigur')
      }
      probe++
    }
    expect(probe).toBeGreaterThan(40)
  }, 120000)
})

describe('PDF cu text (rânduri, continuare pe rânduri rupte)', () => {
  const linii = [
    'Cod il_000_001', 'S.C FIRMA SINTETICA SRL', 'OBIECTIVUL: „CONDUCTA SINTETICA', 'PE TRASEU INVENTAT”',
    'PROCES – VERBAL PENTRU VERIFICAREA CALITATII', 'LUCRARILOR CE DEVIN ASCUNSE', 'Nr. … …… . Data 19.07.2025',
    'Faza din lucrare supusa verificarii : Realizarea culoarului de lucru cu decopertarea', 'stratului vegetal pentru montajul conductei de transport gaze naturale', 'cu diametrul Dn600 -TRONSON 1.',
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
    expect(F('curatare suprafete metalice din zona sudurilor – 2,5 buc suduri').motiv).toBe('text în afara formei: - 2,5 BUC SUDURI')
    expect(F('montare curba CMF Ø610 x 8.0 mm L360NE - 1,5 buc – TRONSON 3').motiv).toMatch(/^text în afara formei: /)
    expect(citesteLocalizare('intre km1+000.1234 – km1+100').ilizibil).toBe(true)
    expect(citesteLocalizare('intre km1+000 - 1+100')).toEqual({ ilizibil: true, motiv: 'text în afara formei: INTRE KM1+000 - 1+100', brut: 'intre km1+000 - 1+100' })
  })
  it('PDF: capul tabelului de semnături pe rânduri separate nu intră în concluzii (fără nume în rezultat)', () => {
    const l = ['PROCES – VERBAL PENTRU VERIFICAREA CALITATII', 'LUCRARILOR CE DEVIN ASCUNSE', 'Nr. … Data 01.02.2026',
      'Faza din lucrare supusa verificarii : executie sant conducta – TRONSON 1', 'Elemente de identificare : km1+000 – km1+100',
      'Verificarile s-au facut pe baza prevederilor proiectului nr. 0/2020 si a planselor nr. : Plan sau a dispozitiei de santier nr. … din data …',
      'Concluzii: Conform.', 'CTC', 'Zzsintetic Aasintetic', 'RTE']
    const { pv: [x] } = citesteSursa(l, { cale: 'X:/f.pdf', continuare: true })
    expect(x.concluzii).toBe('Conform.')
    expect(JSON.stringify(x)).not.toContain('Zzsintetic')
    expect(x.semnatari_roluri).toEqual(['ctc', 'rte'])
  })
  it('PDF: PV pe două pagini — rubricile de pe pagina 2 (după subsol + antet) se citesc; continuarea concluziilor se numără', () => {
    const l = ['PROCES – VERBAL PENTRU VERIFICAREA CALITATII', 'LUCRARILOR CE DEVIN ASCUNSE', 'Nr. … Data 01.02.2026',
      'Faza din lucrare supusa verificarii : executie sant conducta – TRONSON 1', 'Elemente de identificare : km1+000 – km1+100',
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
      'Faza din lucrare supusa verificarii : executie sant conducta – TRONSON 1', 'Concluzii : a.', 'CTC Sef Santier DIRIGINTE RTE',
      'Cod il_000_001', 'r1', 'r2', 'r3', 'r4', 'r5', 'r6']
    const { pv: [x] } = citesteSursa(l, { cale: 'X:/f.pdf', continuare: true, pagini: l.map((_, i) => (i < 6 ? 1 : 2)) })
    expect(x.motive.map(m => m.cod)).toContain('antet_pagina_neinchis')
  })
  it('r2: km cu coadă numerică lipită; cantități repetate / ambigue semnalate', () => {
    expect(citesteLocalizare('intre km1+000.12.34 - km1+100').ilizibil).toBe(true)
    expect(citesteLocalizare('km1+000,5,1 - km1+100').ilizibil).toBe(true)
    const cur = x => F(`curatare suprafete metalice din zona sudurilor${x}`)
    expect(cur(' - 2 buc suduri si 3 buc').motiv).toBe('text în afara formei: SUDURI SI 3 BUC')
    expect(cur(' - 1.000,5 buc').motiv).toMatch(/^text în afara formei: /)
    expect(F('montare curba CMF Ø610 x 8.0 mm L360NE - 2 buc curbe si 3 buc curbe').motiv).toMatch(/^text în afara formei: /)
  })
  it('r3: numere cu spațiu luate întregi (ilizibile), „L ≈” nu e valoare, „L =” fără număr semnalat', () => {
    expect(F('curatare suprafete metalice din zona sudurilor - 1 000 buc').motiv).toMatch(/^text în afara formei: /)
    expect(F('montare teava Dn600 (610 x 7.10 mm) protejata anticoroziv, L= 1 068m').motiv).toBe('text în afara formei: L= 1 068M')
    expect(F('curatare suprafete metalice din zona sudurilor – 84 buc – TRONSON 6').cantitati.n_suduri).toBe(84)
    expect(F('curatare suprafete metalice din zona sudurilor TRONSON 6 – 84 buc').motiv).toMatch(/^text în afara formei: /)   // „6 – 84” = posibil interval
  })
  it('r3: PDF — rândurile de după concluzii se lipesc doar dacă urmează o rubrică; lângă subsol se numără (fără nume)', () => {
    const baza = ['PROCES – VERBAL PENTRU VERIFICAREA CALITATII', 'LUCRARILOR CE DEVIN ASCUNSE', 'Nr. … Data 01.02.2026',
      'Faza din lucrare supusa verificarii : executie sant conducta – TRONSON 1', 'Elemente de identificare : km1+000 – km1+100',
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
  // r12–r14 (aceleași cazuri, acum pe gramatica strictă): orice formă care nu consumă TOT textul = în afara formei, fără valoare
  it('r12–r14: tronsonul, codul subtraversării și intervalul de suduri se iau doar din forma completă', () => {
    const sant = x => F(`executie sant conducta – ${x}`)
    for (const x of ['TRONSON 12A', 'TRONSON 1-2', 'TRONSON 1/2', 'TRONSONUL', 'TRONSON 1.2', 'TRONSON 1,2', 'TRONSON 1 - 2', 'TRONSON 11, km 3',
      'TRONSON 07', 'TRONSON 1 .', 'TRONSON 1..']) {
      expect(sant(x).motiv, x).toMatch(/^text în afara formei: /)
    }
    expect(sant('TRONSON 3.').tronson).toBe('T3')
    const gropi = x => F(`Executie gropi de pozitie la subtraversare drum ${x} DC16 – TRONSON 4`)
    for (const x of ['TD5.6', 'TD5,6', 'TD5 / 6', 'TD5A', 'TD5/6', 'TD5 R', 'TD05', 'TD5 6']) expect(gropi(x).motiv, x).toMatch(/^text în afara formei: /)
    expect(gropi('TD5').subtraversare).toBe('TD5')
    // runda 14: „S5 . 2” și „S5 - 6” nu mai sunt citite ca „S5”
    const cur = x => F(`curatare suprafete metalice din zona sudurilor TR1 S1 ÷ ${x} – TRONSON 1`)
    for (const x of ['TR1 S5 . 2', 'TR1 S5 - 6', 'TR1 S5/1', 'TR1 S5.2', 'TR1 S5 / 1', 'TR1 S5 R', 'TR1 S5R', 'TR1 S5-6', 'TR1 S5 - 6 - 4 buc', 'TR1 S05']) {
      expect(cur(x).motiv, x).toMatch(/^text în afara formei: /)
    }
    expect(cur('TR1 S5 - 6 buc').cantitati).toEqual({ n_suduri: 6, intervale_suduri_brut: ['TR1 S1 ÷ TR1 S5'] })
    expect(cur('TR1 S5 . 2').motiv).toBe('text în afara formei: . 2 - TRONSON 1')
    expect(F('curatare suprafete metalice din zona sudurilor TR1 S1 ÷ TR1 S108 – 108 buc – TRONSON 1').cantitati)
      .toEqual({ n_suduri: 108, intervale_suduri_brut: ['TR1 S1 ÷ TR1 S108'] })
    // două intervale, un cod de sudură în plus, liniuță în loc de „÷”: nu sunt în gramatică
    for (const x of ['TR1 S1 ÷ TR1 S5 si TR1 S8 ÷ TR1 S12 – 10 buc', 'TR1 S1 ÷ TR1 S5 si S9 – 6 buc', 'TR1 S1 - TR1 S5 – 5 buc', 'S1 ÷ S5 – 5 buc']) {
      expect(F(`curatare suprafete metalice din zona sudurilor ${x} – TRONSON 1`).motiv, x).toMatch(/^text în afara formei: /)
    }
  })
  it('r14: în PV-ul întreg, forma incompletă dă „de verificat” fără valori citite din text', () => {
    const baza = f => ['PROCES - VERBAL LUCRARILOR CE DEVIN ASCUNSE', 'Nr. 1 Data 01.02.2026', `Faza din lucrare supusa verificarii: ${f}`,
      'Elemente de identificare: km1+000 - km1+100', 'Verificarile s-au facut pe baza proiectului nr. 1/2020 si a planselor nr. Plan X',
      'Concluzii: Conform.', 'Se poate trece la: pat.']
    for (const cap of ['S5 . 2', 'S5 - 6']) {
      const r = citesteSursa(baza(`curatare suprafete metalice din zona sudurilor TR1 S1 ÷ TR1 ${cap} - TRONSON 1`), { subsol: 'CTC' }).pv[0]
      expect(r.stare, cap).toBe('de_verificat')
      expect(r.cantitati, cap).toEqual({})
      expect(r.motive.map(m => m.cod), cap).toEqual(['faza_in_afara_formei', 'tronson_necitit'])
      expect(r.tronson, cap).toBeNull()
    }
    const ok = citesteSursa(baza('curatare suprafete metalice din zona sudurilor TR1 S1 ÷ TR1 S5 - 5 buc - TRONSON 1'), { subsol: 'CTC' }).pv[0]
    expect(ok).toMatchObject({ stare: 'sigur', tronson: { cod: 'T1', sursa: 'text' }, cantitati: { n_suduri: 5, intervale_suduri_brut: ['TR1 S1 ÷ TR1 S5'] } })
  })
  it('r16: eticheta „Elemente de identificare” e exactă (nu înghite text până la „:”); faza în afara formei nu ia tronsonul din dosar', () => {
    const pvCu = (ident, faza = 'executie sant conducta - TRONSON 1') => citesteSursa(['PROCES - VERBAL LUCRARILOR CE DEVIN ASCUNSE', 'Nr. 1 Data 01.02.2026',
      `Faza din lucrare supusa verificarii: ${faza}`, ident, 'Verificarile s-au facut pe baza proiectului nr. 1/2020 si a planselor nr. Plan X',
      'Concluzii: Conform.', 'Se poate trece la: pat.'], { subsol: 'CTC', cale: 'X:/TRONSON 1/f.docx' }).pv[0]
    const a = pvCu('Elemente de identificare km1+000 - km1+100: km2+000 - km2+100')
    expect(a.stare).toBe('de_verificat')
    expect(a.localizare).toBeNull()
    expect(a.texte_brute.identificare).toBe('km1+000 - km1+100: km2+000 - km2+100')
    expect(a.motive).toEqual([{ cod: 'km_ilizibili', detaliu: 'text în afara formei: : KM2+000 - KM2+100' }])
    for (const e of ['Elemente de identificare ( sector , portiune , ax , cota , etc. ) : : km1+000 - km1+100', 'Elemente de identificare ( sector ) : km1+000 - km1+100',
      'Elemente de identificare ( km0+500 ) : km1+000 - km1+100', 'Elemente de identificare sector 3: km1+000 - km1+100']) {
      expect(pvCu(e).stare, e).toBe('de_verificat')
    }
    for (const e of ['Elemente de identificare ( sector , portiune , ax , cota , etc. ) : km1+000 - km1+100', 'Elemente de identificare: km1+000 - km1+100',
      'Elementele de identificare (sector, portiune, ax, cota, etc.): km1+000 - km1+100', 'Elemente de identificare km1+000 - km1+100']) {
      expect(pvCu(e), e).toMatchObject({ stare: 'sigur', localizare: { segmente: [{ de_la_m: 1000, pana_la_m: 1100 }] } })
    }
    const f = pvCu('Elemente de identificare: km1+000 - km1+100', 'executie sant conducta - TRONSON 2…')
    expect(f.tronson).toBeNull()
    expect(f.motive.map(m => m.cod)).toEqual(['faza_in_afara_formei', 'tronson_necitit'])
    expect(f.motive[1].detaliu).toBe('faza pomenește un tronson în afara formei; dosarul: T1')
    // „:” în plus după eticheta fazei nu se mai scoate: faza iese din formă
    const g = pvCu('Elemente de identificare: km1+000 - km1+100', ': executie sant conducta - TRONSON 1')
    expect(g.motive.map(m => m.cod)).toEqual(['faza_in_afara_formei', 'tronson_necitit'])
    // faza în afara formei care NU pomenește tronsonul: rămâne dosarul (sursa „dosar”)
    expect(pvCu('Elemente de identificare: km1+000 - km1+100', 'executie sant conducta X').tronson).toEqual({ cod: 'T1', sursa: 'dosar' })
  })
  it('r6: localizarea doar în forma „[între] km a – km b” / „[la] km a” (listă albă, tot textul)', () => {
    for (const t of ['km1+000 sau km1+100', 'intre km1+000 ori km1+100', 'aprox. km1+000', 'km1+000 (traversare drum)', 'intre km1+000 – km1+100 – km1+200',
      'zona podului', 'intre km1+000 si zona podului', 'intre km1+000 si km1+100', 'de la km1+000 si km1+100', 'intre km1+000', 'de la km1+000',
      // r15: forme rare scoase din gramatică (nu apar în „la SL”), separator / punct final în plus, zerouri în față
      'de la km1+000 pana la km1+100', 'intre km0+000 – km0+834 si km1+584 - km1+850 ;', 'intre km1+000 - km1+100 .', 'intre km1+000 - km1+100..',
      'intre km01+000 - km1+100', 'intre km1+000.50 - km1+100']) {
      expect(citesteLocalizare(t).ilizibil, t).toBe(true)
    }
    expect(citesteLocalizare('intre km1+000 ÷ km1+100').segmente).toEqual([{ de_la_m: 1000, pana_la_m: 1100 }])
    expect(citesteLocalizare('la km1+000.').segmente).toEqual([{ km_m: 1000 }])
    expect(citesteLocalizare('km1+849').segmente).toEqual([{ km_m: 1849 }])
    expect(citesteLocalizare('km1+006 ; km1+143 ; km1+207').segmente).toEqual([{ km_m: 1006 }, { km_m: 1143 }, { km_m: 1207 }])
    expect(citesteLocalizare('intre km0+000 – km0+834 si km1+584 - km1+850').segmente).toHaveLength(2)
    expect(citesteLocalizare('intre km1+000 – km1+100 si .')).toMatchObject({ ilizibil: true, motiv: 'text în afara formei: SI .' })
  })
  it('r4: km cu capăt necitit = semnalat, fără valoare', () => {
    expect(citesteLocalizare('intre km1+000 - km?+100')).toMatchObject({ ilizibil: true })
    expect(citesteLocalizare('intre km1+000 - km 1 + abc')).toMatchObject({ ilizibil: true })
    expect(citesteLocalizare('intre km1+000 - km1+100')).toMatchObject({ tip: 'interval' })
  })
  it('r2: antet de pagină neînchis până la sfârșitul PV-ului = semnalat (textul nu dispare tacit)', () => {
    const l = ['PROCES – VERBAL PENTRU VERIFICAREA CALITATII', 'LUCRARILOR CE DEVIN ASCUNSE', 'Nr. … Data 01.02.2026',
      'Faza din lucrare supusa verificarii : executie sant conducta – TRONSON 1', 'Elemente de identificare : km1+000 – km1+100',
      'Verificarile s-au facut pe baza prevederilor proiectului nr. 0/2020 si a planselor nr. : Plan sau a dispozitiei de santier nr. … din data …',
      'Concluzii : a.', 'Se poate trece la : b.', 'CTC', 'Cod il_000_001', 'OBIECTIVUL fara inchidere', 'Lucrarea necesita refacere.']
    const { pv: [x] } = citesteSursa(l, { cale: 'X:/f.pdf', continuare: true, pagini: l.map((_, i) => (i < 9 ? 1 : 2)) })
    expect(x.stare).toBe('de_verificat')
    expect(x.motive).toContainEqual({ cod: 'antet_pagina_neinchis', detaliu: '3 rânduri de antet neînchis până la sfârșitul PV-ului' })
  })
  it('cheia semantică ține toată rubrica „Verificările” (alt proiect = alt document)', async () => {
    const a = pv({ data: '01.10.2025', faza: 'executie sant conducta – TRONSON 2', km: 'km2+000 – km2+390' })
    const b = a.replace('proiectului nr. 9999/2020', 'proiectului nr. 8888/2020')
    const d = await citesteDocx(await docx(a + b))
    const { pv: [x, y] } = citesteSursa(d.paragrafe, { cale: 'X:/TRONSON 2/f.docx', subsol: d.subsol })
    expect(x.proiect_nr).toBe('9999/2020')
    expect(y.proiect_nr).toBe('8888/2020')
    expect(textCheieSemantica(x)).not.toBe(textCheieSemantica(y))
    expect(x.texte_brute.data).toBe('01.10.2025')
  })
  it('r8: „Verificările” doar cu punctele formularului = planșe și proiect necompletate (de verificat)', async () => {
    const a = pv({ data: '01.10.2025', faza: 'executie sant conducta – TRONSON 1', km: 'km1+000 – km1+100' })
      .replace('proiectului nr. 9999/2020', 'proiectului nr. ....').replace('Ds. nr. X-01 Plan sintetic', '....')
    const d = await citesteDocx(await docx(a))
    const { pv: [x] } = citesteSursa(d.paragrafe, { cale: 'X:/TRONSON 1/f.docx', subsol: d.subsol })
    expect(x.planse_brut).toBeNull()
    expect(x.proiect_nr).toBeNull()
    expect(x.motive.map(m => m.cod)).toEqual(['proiect_necompletat', 'planse_necompletate'])
  })
  it('r9: „Verificările” pe structura fixă: proiect gol, proiect repetat, altă formă = semnalate', async () => {
    const baza = pv({ data: '01.10.2025', faza: 'executie sant conducta – TRONSON 1', km: 'km1+000 – km1+100' })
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
    const d = await citesteDocx(await docx(pv({ data: '01.10.2025', faza: 'executie sant conducta – TRONSON 1', km: 'km1+000 – km1+100', concluzii: '…….' })))
    const { pv: [x] } = citesteSursa(d.paragrafe, { cale: 'X:/TRONSON 1/f.docx', subsol: d.subsol })
    expect(x.motive.map(m => m.cod)).toEqual(['concluzii_necompletate'])
  })
})

describe('subtraversare dedusă din poziție, dubluri, variante, raport', () => {
  it('dedusă doar între două PV-uri ale aceleiași subtraversări, aceeași zi', async () => {
    const corp = [
      pv({ data: '05.05.2026', faza: 'executie sant conducta pentru montarea tubului de protecție DN800 și a conductei Dn600 care formează subtraversare drum TD9 DC16 – TRONSON 4', km: 'km11+000 – km11+030' }),
      pv({ data: '05.05.2026', faza: 'curatare suprafete metalice din zona sudurilor – 4 buc', km: 'km11+000 – km11+030' }),
      pv({ data: '05.05.2026', faza: 'astupat sant conducta la subtraversare drum TD9 DC16 – TRONSON 4', km: 'km11+000 – km11+030' }),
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
    const a = pv({ data: '01.10.2025', faza: 'executie sant conducta – TRONSON 2', km: 'km2+000 – km2+390', sePoate: 'montarea tevilor' })
    const b = pv({ data: '01.10.2025', faza: 'executie sant conducta – TRONSON 2', km: 'km2+000 – km2+390', sePoate: 'montarea tevilor.' })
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
    const d = await citesteDocx(await docx(pv({ data: '01.10.2025', faza: 'executie sant conducta – TRONSON 2', km: 'km2+000 – km2+390' }) + pv({ data: '0x.10.2025', faza: 'executie sant conducta – TRONSON 2', km: 'km2+000 – km2+390' })))
    const r = citesteSursa(d.paragrafe, { cale: 'X:/TRONSON 2/f.docx', subsol: d.subsol, tip_sursa: 'la_sl' })
    const pvs = r.pv.map((q, k) => ({ ...q, id: `f#${k}`, tip_sursa: 'la_sl' }))
    expect(numaratori(pvs).peTronson.T2).toEqual({ sigur: 1, de_verificat: 1, necitit: 0, total: 2 })
    const md = raportMd({ versiune: 'v', surse: [r.sursa], pv: pvs })
    expect(md).toContain('| T2 | 1 | 1 | 0 | 2 | 0 | 0 |')
    expect(md).toContain('data_ilizibila: 0x.10.2025')
  })
})

// r15 — PROPRIETATE (după runda 14): pentru fiecare formă acceptată și fiecare valoare citită din ea, un afix din
// [. , / ÷ - litere cifre] pus înainte / după valoare, cu și fără spații, NU mai dă „sigur” cu aceeași valoare.
// Mai mult: un afix despărțit prin spațiu, sau unul fără literă / cifră, nu mai dă „sigur” deloc. Singurul caz în care
// rezultatul poate rămâne „sigur” e o literă / cifră LIPITĂ care formează alt token complet al gramaticii (ex. „TRONSON 7” →
// „TRONSON 17”, „63A” → „263A”, „L= 561m” → „L= 561.5m”): atunci valoarea citită e cea nouă, întreagă, nu cea veche.
// Formele de bază au deja cuvintele opționale ale gramaticii (ex. „– TR1 S1”, „între km a – km b”, punctul final), ca un
// afix să nu poată completa doar o variantă opțională. La „Nr.” punctele sunt locul de completat al formularului (nu afix).
describe('r15: proprietate — afix lângă o valoare citită', () => {
  const faza = cheie => t => { const r = F(t); return r.motiv ? null : (r[cheie] ?? r.cantitati?.[cheie] ?? null) }
  const km = t => { const l = citesteLocalizare(t); return l.segmente ?? null }
  const nr = t => citesteNumar(t).canonic ?? null
  const data = t => { const d = citesteData(t); return d.inceput ? [d.inceput, d.sfarsit] : null }
  const CAZURI = [
    ['tronson (număr)', 'executie sant conducta – TRONSON ⟦7⟧.', faza('tronson')],
    ['tronson (cuvânt + număr)', 'executie sant conducta – ⟦TRONSON 7⟧.', faza('tronson')],
    ['tronson după culoar', 'Realizarea culoarului de lucru cu decopertarea stratului vegetal pentru montajul conductei de transport gaze naturale cu diametrul Dn600 -TRONSON ⟦10⟧.', faza('tronson')],
    ['subtraversare (drum)', 'Executie gropi de pozitie la subtraversare drum ⟦TD6⟧ DC16 – TRONSON 4.', faza('subtraversare')],
    ['subtraversare (THC cu spațiu)', 'executie sant conducta pentru montarea conductei si curbelor care formează subtraversarea ⟦THC 4⟧ - TRONSON 8.', faza('subtraversare')],
    ['subtraversare (apă)', 'astupat sant conducta pentru montarea conductei si curbelor care formează subtraversarea ⟦TA9⟧ – P. Cosustea Mica - TRONSON 9.', faza('subtraversare')],
    ['subtraversare (nume + cod)', 'executie sant conducta pentru montarea conductei si curbelor care formează subtraversarea Pr. Zegaia ⟦TA1⟧ - TRONSON 1.', faza('subtraversare')],
    ['interval suduri (început)', 'curatare suprafete metalice din zona sudurilor – ⟦TR1 S1⟧ ÷ TR1 S108 – 108 buc – TRONSON 1.', faza('intervale_suduri_brut')],
    ['interval suduri (sfârșit)', 'curatare suprafete metalice din zona sudurilor – TR1 S1 ÷ ⟦TR1 S108⟧ – 108 buc – TRONSON 1.', faza('intervale_suduri_brut')],
    ['interval suduri (număr sudură)', 'izolare portiuni de conducta din zona sudurilor – TR1 S1 ÷ TR1 S⟦5⟧ – 5 buc – TRONSON 1.', faza('intervale_suduri_brut')],
    ['număr de suduri', 'curatare suprafete metalice din zona sudurilor – ⟦84⟧ buc – TRONSON 6.', faza('n_suduri')],
    ['număr de suduri (montaj)', 'montare teava Dn600 (610 x 7.10 mm) protejata mecanic, L= 97.6m pe culoar de lucru – ⟦7⟧ buc suduri – TRONSON 1.', faza('n_suduri')],
    ['număr de curbe', 'montare curba CMF Ø610 x 8.0 mm L360NE - ⟦2⟧ buc – TRONSON 11.', faza('nr_curbe')],
    ['lungime', 'lansare teava Dn600 (610 x 7.10 mm, L360NE) protejata anticoroziv, L= ⟦561⟧m pe culoar de lucru – TRONSON 10.', faza('lungimi_m')],
    ['lungime cu zecimale', 'montare teava Dn600 (610 x 7.10 mm) protejata mecanic, L= ⟦97.6⟧m pe culoar de lucru – 7 buc suduri – TRONSON 1.', faza('lungimi_m')],
    ['km (început)', 'intre ⟦km1+000⟧ – km1+100.', km],
    ['km (sfârșit)', 'intre km1+000 – ⟦km1+100⟧.', km],
    ['km cu zecimale', 'intre ⟦km1+000.5⟧ – km1+100.', km],
    ['km punct', 'la ⟦km1+849⟧.', km],
    ['număr PV', '……⟦63A⟧……', nr],
    ['număr PV fără serie', '……⟦635⟧……', nr],
    ['data', '⟦28.07.2025⟧', data],
    ['data cu zero în față', '⟦07.07.2025⟧', data],
    ['data (început de interval)', '⟦17.07.2025⟧ – 19.07.2025', data],
    ['data (sfârșit de interval)', '17.07.2025 – ⟦19.07.2025⟧', data],
  ]
  const CARACTERE = ['.', ',', '/', '÷', '-', 'A', 'R', 'x', 'ș', '0', '2', '9']
  const AFIXE = [...CARACTERE, '. 2', '.2', '- 6', '-6', '/1', ',5', '.5', '÷ 3', 'BIS', 'A2', '2A', '..', '--', 'S5', 'TR2', '…', '–', '—']
  const gol = /^[^\p{L}\p{N}]+$/u
  it.each(CAZURI)('%s', (nume, sablon, citeste) => {
    const [pre, rest] = sablon.split('⟦'), [tok, post] = rest.split('⟧')
    const v0 = citeste(pre + tok + post)
    expect(v0, 'forma de bază trebuie să fie acceptată').not.toBeNull()
    let probe = 0
    for (const a of AFIXE) {
      if (citeste === nr && /^[.…]+$/.test(a)) continue   // punctele formularului din jurul numărului
      for (const [v, lipit] of [[a, true], [a + ' ', false], [' ' + a, null], [' ' + a + ' ', false]]) {
        // înainte: lipit de valoare dacă nu se termină cu spațiu; după: lipit dacă nu începe cu spațiu
        for (const [t, glued] of [[pre + v + tok + post, lipit !== false && !v.endsWith(' ')], [pre + tok + v + post, !v.startsWith(' ')]]) {
          probe++
          const r = citeste(t)
          expect(r !== null && JSON.stringify(r) === JSON.stringify(v0), `${nume}: „${t}” citit sigur cu aceeași valoare`).toBe(false)
          if (!glued || gol.test(a)) expect(r, `${nume}: „${t}” nu trebuia să fie sigur`).toBeNull()
        }
      }
    }
    expect(probe).toBeGreaterThan(100)
  })
})
