// Teste pentru generatorul „PVRC materiale” pe lot (ctcGenerarePvrc.js + pagina PDF). Date SINTETICE; așteptările scrise de mână din regulile CTC
// (12.12.2026): un PVRC pe lot pentru fiecare material, țeava pe grosimi cu lungimea totală, curbele pe grosime și unghi, WPQR din registru, data recepției.
import { describe, it, expect } from 'vitest'
import { CONFIG_PVRC, TIP_PVRC, tipMaterial, unghiDin, liniiTeava, liniiCurbe, linieTuburi, documenteElectrozi, construiestePvrc, dataReceptie, PUNCTE_DATA,
  traversariTub, amprentaLot } from './ctcGenerarePvrc.js'
import { paginaPvrcHtml } from './ctcGenerarePvrcPdf.js'
import { tipGenerare, decizieCiorna } from './ctcGenerareSudura.js'

const t = (dim, l) => ({ tip_rand: 'teava', dimensiune: dim, lungime_m: l })
const c = (dim) => ({ tip_rand: 'curba', dimensiune: dim, lungime_m: '3' })

describe('poziția și materialul', () => {
  it('doar pozițiile generale „PVRC materiale — <material>”; certificatele și pozițiile pe tronson nu', () => {
    const cazuri = {
      'PVRC materiale — Țeavă de linie': 'teava', 'PVRC materiale — Curbe': 'curbe', 'PVRC materiale — Tuburi de protecție': 'tuburi',
      'PVRC materiale — Izolație țeavă (stație)': 'izolatie', 'PVRC materiale — Manșoane și benzi': 'mansoane',
      'PVRC materiale — Electrozi și materiale de adaos': 'electrozi', 'PVRC materiale — Robinete': 'robinete',
      'Țeavă de linie — PVRC + certificate inspecție 3.1 + declarații': null, 'PVRC materiale — Mastic': null, 'PVRC materiale — Bicomponent': null,
    }
    for (const [d, e] of Object.entries(cazuri)) expect([d, tipMaterial(d)]).toEqual([d, e])
    expect(tipGenerare({ denumire_document: 'PVRC materiale — Curbe', tronson: null })).toBe(TIP_PVRC)
    expect(tipGenerare({ denumire_document: 'PVRC materiale — Curbe', tronson: 'T3' })).toBe(null)
    expect(tipGenerare({ denumire_document: 'Curbe / reducții — PVRC + certificate', tronson: null })).toBe(null)
  })
  it('ciorna nu înlocuiește un document pus de om (regula comună); poziția PVRC goală se poate scrie', () => {
    const goala = { id: 9, sursa: 'upload', referinta_id: null, status: 'lipsa', fisier_path: null, denumire_document: 'PVRC materiale — Curbe', tronson: null }
    expect(decizieCiorna(goala, 2).permis).toBe(true)
    expect(decizieCiorna({ ...goala, status: 'incarcat', fisier_bucket: 'ctc-documente', fisier_path: 'carte-2/9_1_certificat.pdf' }, 2).permis).toBe(false)
  })
})

describe('țeava pe lot', () => {
  it('4 grosimi pe 3 tronsoane → 4 linii, sume exacte; „7.1”, „7,1”, „7.10” se unesc', () => {
    const r = liniiTeava([t('610X7.1', '12.010'), t('610X7,1', '11.990'), t('610X7.10', '6.500'), t('610X8', '12'), t('610X8.8', '10.125'), t('610X10', '3.333'),
      c('610X8 15 grade'), t('610X8.8', null)])
    expect(r.linii.map(x => [x.grosime, x.cantitate])).toEqual([['7,1', '30,50'], ['8', '12,00'], ['8,8', '10,125'], ['10', '3,333']])
    expect(r.avertismente.join(' ')).toMatch(/1 țevi fără lungime/)
  })
  it('linia de pe PV: textul din configurare cu diametrul, grosimea și lungimea', () => {
    const p = construiestePvrc('teava', { randuri: [t('610X7.1', '500.5')] })
    expect(p.linii).toEqual(['ȚEAVĂ SAWH  Ø 610 x 7,1 mm, L360NE PSL 2, conform SR EN ISO 3183, izolată exterior cu polietilenă tip HDPE B3 conform SR EN ISO 21809-1 = 500,50 ml'])
    expect(p.constatare).toBe(CONFIG_PVRC.materiale.teava.constatare)
  })
})

describe('curbe pe lot', () => {
  it('unghiul din text: „15 grade”, „5 grade” cu virgule, spații duble, „°”', () => {
    expect(unghiDin('610.00X8.00 15 grade')).toBe('15')
    expect(unghiDin('610,00X8,00 5 grade')).toBe('5')
    expect(unghiDin('610X8  15  grade')).toBe('15')
    expect(unghiDin('610X8 22,5°')).toBe('22,5')
    expect(unghiDin('610X8')).toBe(null)
    expect(unghiDin('610X8 1015 grade')).toBe(null)
    expect(unghiDin('610X8 15.0 grade')).toBe('15')
    expect(unghiDin('610X8 15,00 grade')).toBe('15')
  })
  it('grupare pe grosime și unghi, crescător; „curbă” fără unghi sau accesoriu → nu intră, listată în avertisment (B1)', () => {
    const r = liniiCurbe([c('610X8 15 grade'), c('610.00X8.00 5 grade'), c('610X8 15 grade'), c('610X10 30 grade'), c('610X8'),
      { tip_rand: 'curba', tip: 'IMBINARE ELEC.', dimensiune: '610 X 10', sudura_cod: 'TxS9B' }, t('610X8', '12')])
    expect(r.linii.map(x => [x.grosime, x.unghiuri])).toEqual([['8', '5 grade = 1 buc, 15 grade = 2 buc'], ['10', '30 grade = 1 buc']])
    const a = r.avertismente.join(' ')
    expect(a).toMatch(/2 rânduri de tip „curbă” nu sunt curbe/)
    expect(a).toContain('TxS9B (IMBINARE ELEC., 610 X 10)')
    expect(a).not.toMatch(/unghi necitit/)
  })
})

describe('tuburi, electrozi, manuale', () => {
  it('tuburi: suma traversărilor; cantitatea scrisă are prioritate; nicio traversare → avertisment', () => {
    expect(linieTuburi([{ de: 1000, pana: 1030.5 }, { de: 2000, pana: 2012 }]).linii[0].cantitate).toBe('42,50')
    expect(construiestePvrc('tuburi', { traversari: [{ de: 1000, pana: 1010 }], cantitateManuala: '99,9' }).linii[0]).toMatch(/= 99,90 m$/)
    const ex = linieTuburi([{ de: 1000, pana: 1010 }, { de: NaN, pana: 2000 }, { de: 3000, pana: 2990 }])
    expect(ex.linii[0].cantitate).toBe('10,00')
    expect(ex.avertismente.join(' ')).toMatch(/2 traversări cu tub au km lipsă sau inversați/)
    expect(construiestePvrc('tuburi', { traversari: [{ de: 1000, pana: 1010 }], cantitateManuala: 'abc' }).gol).toBe(true)
    expect(construiestePvrc('tuburi', { traversari: [], cantitateManuala: '-5' }).avertismente.join(' ')).toMatch(/nu e validă/)
    expect(construiestePvrc('tuburi', { cantitateManuala: '120,5' }).linii[0]).toMatch(/= 120,50 m$/)
    expect(construiestePvrc('tuburi', { cantitateManuala: '120.5' }).gol).toBe(true)          // punct ambiguu: refuzat cu motiv
    expect(construiestePvrc('tuburi', { cantitateManuala: '120,123' }).gol).toBe(true)        // peste 2 zecimale: refuzat
    expect(construiestePvrc('tuburi', { cantitateManuala: '1.234' }).avertismente.join(' ')).toMatch(/cel mult 2 zecimale/)
    const g = construiestePvrc('tuburi', { traversari: [] })
    expect(g.gol).toBe(true)
    expect(traversariTub([{ stare: 'activa', tip: 'tub_protectie', km_start_m: 5, km_end_m: 9 }, { stare: 'activa', tip: 'lest', km_start_m: 1, km_end_m: 2 }, { stare: 'activa', tip: 'tub_protectie', km_start_m: null, km_end_m: 3 }])).toEqual([{ de: 5, pana: 9 }, { de: NaN, pana: 3 }])
  })
  it('electrozi: WPQR active din registru, sortate; registru gol → avertisment', () => {
    const d = documenteElectrozi([{ tip: 'wpqr', numar: '10', revizie: '', stare: 'activa' }, { tip: 'wpqr', numar: '2', revizie: '1', stare: 'activa' },
      { tip: 'wps', numar: '1', stare: 'activa' }, { tip: 'wpqr', numar: '3', stare: 'retrasa' }])
    expect(d.documente).toEqual(['WPQR 2 rev. 1', 'WPQR 10'])
    expect(documenteElectrozi([]).avertismente.join(' ')).toMatch(/niciun WPQR/)
    const p = construiestePvrc('electrozi', { proceduri: [{ tip: 'wpqr', numar: '7', stare: 'activa' }] })
    expect(p.linii).toEqual([CONFIG_PVRC.materiale.electrozi.linieImplicita])
    expect(p.documente).toEqual(['WPQR 7'])
  })
  it('robinete: fără linie scrisă → gol + avertisment; cu linie și cantitate → „linie = cantitate”', () => {
    expect(construiestePvrc('robinete', {}).gol).toBe(true)
    expect(construiestePvrc('robinete', { linieManuala: 'Robinet test DN600', cantitateManuala: '2 buc' }).linii).toEqual(['Robinet test DN600 = 2 buc'])
  })
  it('data recepției: ISO valid → ZZ.LL.AAAA; lipsă / invalid → puncte', () => {
    expect(dataReceptie('2026-12-12')).toBe('12.12.2026')
    expect(dataReceptie('')).toBe(PUNCTE_DATA)
    expect(dataReceptie('2026-02-30')).toBe(PUNCTE_DATA)
  })
  it('mastic / bicomponent nu există ca tip', () => {
    expect(Object.keys(CONFIG_PVRC.materiale).some(k => /mastic|bicomp/.test(k))).toBe(false)
    expect(() => construiestePvrc('mastic', {})).toThrow()
  })
})

describe('pagina PDF', () => {
  const p = construiestePvrc('curbe', { randuri: [c('610X8 15 grade')] })
  const html = paginaPvrcHtml(p, { obiectiv: 'Obiectiv test', proiectNr: '0000/2000', dataIso: '2026-12-12', documente: ['Certificat test 1'], semnatari: { sefSantier: 'Nume Sef' } })
  const text = html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ')
  it('patru rubrici de semnătură (CTC, șef de șantier, diriginte, RTE), cu numele din fereastră; fără nume = rubrici goale', () => {
    const h = paginaPvrcHtml(p, { semnatari: { ctc: 'Nume Ctc', rte: 'Nume Rte' } })
    const semn = h.slice(h.indexOf('<div data-semnaturi')).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()
    expect(semn).toBe('CTC Nume Ctc ȘEF DE ȘANTIER DIRIGINTE DE ȘANTIER RTE Nume Rte')
    expect(CONFIG_PVRC.semnatari.map(r => r.cheie)).toEqual(['ctc', 'sefSantier', 'diriginte', 'rte'])
    expect(text).toContain('Ø 610 x 8 mm')
    expect(text).not.toContain('diam.')
  })
  it('o pagină cu textele, data recepției, documentele, numele din fereastră; fără nume implicite', () => {
    expect((html.match(/data-pagina="1"/g) || []).length).toBe(1)
    for (const s of ['PROCES VERBAL DE RECEPȚIE CALITATIVĂ', 'data: 12.12.2026', '1. Curbă R= 5 x Dn', '15 grade = 1 buc', 'Proiect nr: 0000/2000', 'Certificat test 1',
      CONFIG_PVRC.materiale.curbe.constatare, CONFIG_PVRC.materiale.curbe.concluzie, 'Nu este cazul', 'OBIECTIVUL:', 'Obiectiv test', 'Nume Sef']) expect(text).toContain(s)
    const fara = paginaPvrcHtml(p, {}).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ')
    expect(fara).toContain(`data: ${PUNCTE_DATA}`)
    expect(fara).toContain('Proiect nr: ..................')
  })
})

describe('amprenta surselor (varianta B)', () => {
  const f = { pachete: [{ id: 2, tronson_id: 8, status: 'aprobat' }, { id: 1, tronson_id: 7, status: 'draft' }], randuri: [{ id: 5, pachet_id: 1, tip_rand: 'teava', dimensiune: '610X7.1', lungime_m: '12' }],
    tronsoaneFaraPachet: [], sub: { stare: 'ok', randuri: [] }, proceduri: { stare: 'ok', randuri: [{ id: 1, tip: 'wpqr', numar: '1', revizie: '', stare: 'activa' }] } }
  it('fiecare câmp folosit, schimbat pe rând, schimbă amprenta; null ≠ gol', () => {
    const cuSub = { ...f, sub: { stare: 'ok', randuri: [{ id: 1, tip: 'tub_protectie', stare: 'activa', km_start_m: 1, km_end_m: 2 }] } }
    // subtraversările: fiecare câmp schimbat față de un rând de bază
    for (const c of ['id', 'tip', 'stare', 'km_start_m', 'km_end_m']) {
      expect(amprentaLot({ ...cuSub, sub: { stare: 'ok', randuri: [{ ...cuSub.sub.randuri[0], [c]: 'X' }] } })).not.toBe(amprentaLot(cuSub))
    }
    const baza = amprentaLot(f)
    const variante = [
      ...['id', 'tronson_id', 'status'].map(c => ({ ...f, pachete: [{ ...f.pachete[0], [c]: 'X' }, f.pachete[1]] })),
      ...['id', 'pachet_id', 'tip_rand', 'dimensiune', 'lungime_m'].map(c => ({ ...f, randuri: [{ ...f.randuri[0], [c]: 'X' }] })),
      ...['id', 'tip', 'numar', 'revizie', 'stare'].map(c => ({ ...f, proceduri: { stare: 'ok', randuri: [{ ...f.proceduri.randuri[0], [c]: 'X' }] } })),
      ...['id', 'tip', 'stare', 'km_start_m', 'km_end_m'].map(c => ({ ...f, sub: { stare: 'ok', randuri: [{ id: 1, tip: 'tub_protectie', stare: 'activa', km_start_m: 1, km_end_m: 2, [c]: 'X' }] } })),
      { ...f, sub: { stare: 'eroare' } },
      { ...f, tronsoaneFaraPachet: ['T9'] },
      { ...f, randuri: [{ ...f.randuri[0], lungime_m: null }] },
      { ...f, randuri: [{ ...f.randuri[0], lungime_m: '' }] },
    ]
    const toate = variante.map(amprentaLot)
    for (const a of toate) expect(a).not.toBe(baza)
    expect(new Set(toate.slice(-2)).size).toBe(2)   // null și '' sunt diferite
  })
  it('câmp lipsă ≠ orice valoare (inclusiv textul unui marcaj), ≠ null, ≠ gol', () => {
    const r = (v) => ({ ...f, randuri: [{ id: 5, pachet_id: 1, tip_rand: 'teava', dimensiune: '610X7.1', lungime_m: v }] })
    const lipsa = amprentaLot({ ...f, randuri: [{ id: 5, pachet_id: 1, tip_rand: 'teava', dimensiune: '610X7.1' }] })
    for (const v of ['∅', null, '', '[0]', 0]) expect(amprentaLot(r(v))).not.toBe(lipsa)
  })
  it('fără coliziuni din separatori: „a|b” + „c” ≠ „a” + „b|c”', () => {
    const r = (d, l) => ({ ...f, randuri: [{ id: 5, pachet_id: 1, tip_rand: 'teava', dimensiune: d, lungime_m: l }] })
    expect(amprentaLot(r('610X7.1|12', '3'))).not.toBe(amprentaLot(r('610X7.1', '12|3')))
    expect(amprentaLot(r('a;b', '1'))).not.toBe(amprentaLot(r('a', 'b;1')))
  })
  it('aceleași date în altă ordine = aceeași amprentă; orice câmp folosit schimbat = altă amprentă', () => {
    expect(amprentaLot({ ...f, pachete: f.pachete.slice().reverse() })).toBe(amprentaLot(f))
    expect(amprentaLot({ ...f, randuri: [{ ...f.randuri[0], lungime_m: '12.5' }] })).not.toBe(amprentaLot(f))
    expect(amprentaLot({ ...f, pachete: [...f.pachete, { id: 3, tronson_id: 9, status: 'draft' }] })).not.toBe(amprentaLot(f))
    expect(amprentaLot({ ...f, proceduri: { stare: 'eroare' } })).not.toBe(amprentaLot(f))
    expect(amprentaLot({ ...f, sub: { stare: 'ok', randuri: [{ id: 1, tip: 'tub_protectie', stare: 'activa', km_start_m: 1, km_end_m: 2 }] } })).not.toBe(amprentaLot(f))
  })
})
