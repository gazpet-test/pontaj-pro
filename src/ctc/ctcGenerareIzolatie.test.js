// Teste pentru logica pură a generatorului „PV verificare izolație” (ctcGenerareIzolatie.js).
// Date SINTETICE care reproduc sumele reale ale tronsoanelor T1 / T3 / T7 (fără serii sau nume reale); așteptările sunt scrise de mână din regulile CTC
// (sursă independentă de cod, L25): 500 m la rând pe tot tronsonul, restul exact; fiecare altă grosime separat, tot la 500 m (regula CTC 12.12.2026); curbele = un PV cu 2 × nr. curbe.
import { describe, it, expect } from 'vitest'
import {
  CONFIG_IZOLATIE, estePozitieIzolatie, citesteDimensiune, lungimeMm, afisMetri, ordoneazaRanduri, alegeAparat, imparteInPv, textePv, dimensiuneText,
  lungimeText, tronsonDinCod, rezumatIzolatie, unghiDin, eAccesoriu, nuECurba, descriereAccesorii,
} from './ctcGenerareIzolatie.js'
import { tipGenerare } from './ctcGenerareSudura.js'

// țevi de max 12 m care însumează exact `totalMm` (ultima = restul), cu dimensiunea dată; `n` = forțează numărul de bucăți
function tevi(dim, totalMm, n = null) {
  const buc = n || Math.ceil(totalMm / 12000)
  const baza = Math.floor(totalMm / buc)
  return Array.from({ length: buc }, (_, i) => ({ tip_rand: 'teava', dimensiune: dim, lungime_m: ((i === buc - 1 ? totalMm - baza * (buc - 1) : baza) / 1000).toFixed(3) }))
}
// curbele reale au unghiul în dimensiune (ca toate curbele din pachetele Lot 1); fără unghi = nu e curbă (accesoriu), vezi testele de mai jos
const curbe = (dim, n) => Array.from({ length: n }, () => ({ tip_rand: 'curba', tip: 'CIC', dimensiune: `${dim} 15 grade`, lungime_m: '3.100' }))
const rezumat = (r) => r.pv.map(p => (p.fel === 'curbe' ? `curbe:${p.bucati}` : `${p.grosimi[0]}:${afisMetri(p.lungimeMm)}`))

describe('poziția din carte', () => {
  it('recunoaște PV-ul de izolație după denumire, cu sau fără diacritice', () => {
    expect(estePozitieIzolatie('PV verificare izolatie (defectoscop cu scanteie)')).toBe(true)
    expect(estePozitieIzolatie('PV verificare izolație (defectoscop cu scânteie)')).toBe(true)
    expect(estePozitieIzolatie('Proces-verbal de control al izolației')).toBe(true)
    expect(estePozitieIzolatie('Certificat izolatie teava')).toBe(false)
    expect(estePozitieIzolatie('PV receptie protectie mecanica')).toBe(false)
  })
  it('tipGenerare întoarce pv_izolatie pe tronson; tabelul / buletinul VT rămân neschimbate', () => {
    expect(tipGenerare({ denumire_document: 'PV verificare izolatie (defectoscop cu scanteie)', tronson: 'T3' })).toBe('pv_izolatie')
    expect(tipGenerare({ denumire_document: 'PV verificare izolatie (defectoscop cu scanteie)', tronson: '' })).toBe(null)
    expect(tipGenerare({ denumire_document: 'Tabel executie suduri', tronson: 'T3' })).toBe('tabel_sudura')
    expect(tipGenerare({ denumire_document: 'Buletin examinare vizuala', tronson: 'T3' })).toBe('buletin_vt')
  })
})

describe('numere și dimensiuni', () => {
  it('citește dimensiunea cu punct, virgulă, spații și unghi', () => {
    expect(citesteDimensiune('610X7.1')).toMatchObject({ diametru: '610', grosime: '7,1' })
    expect(citesteDimensiune('610X7,1')).toMatchObject({ diametru: '610', grosime: '7,1' })
    expect(citesteDimensiune('610 X 10')).toMatchObject({ diametru: '610', grosime: '10' })
    expect(citesteDimensiune('610.00X8.00 15 grade')).toMatchObject({ diametru: '610', grosime: '8' })
    expect(citesteDimensiune('DN600')).toBe(null)
    expect(citesteDimensiune('')).toBe(null)
  })
  it('lungimea în milimetri exacți, afișarea fără rotunjire', () => {
    expect(lungimeMm('12.345')).toBe(12345)
    expect(lungimeMm(12.34)).toBe(12340)
    expect(lungimeMm('12.3456')).toBe(null)
    expect(lungimeMm(null)).toBe(null)
    expect(afisMetri(413050)).toBe('413,05')
    expect(afisMetri(500000)).toBe('500,00')
    expect(afisMetri(1005)).toBe('1,005')
  })
  it('numărul tronsonului din cod', () => {
    expect(tronsonDinCod('T3')).toBe('3')
    expect(tronsonDinCod('TR 12')).toBe('12')
    expect(tronsonDinCod('Tronson 7')).toBe('7')
    expect(tronsonDinCod('TA2')).toBe('TA2')
  })
})

describe('împărțirea în PV-uri — cifrele tronsoanelor', () => {
  it('T1: 7,1 = 1881,12 m; 8,8 = 28,67 m (7 buc); 17 curbe → 6 PV', () => {
    const r = imparteInPv([...tevi('610X7.1', 1881120), ...tevi('610X8.8', 28670, 7), ...curbe('610X8', 9), ...curbe('610X10', 8)])
    expect(rezumat(r)).toEqual(['7,1:500,00', '7,1:500,00', '7,1:500,00', '7,1:381,12', '8,8:28,67', 'curbe:34'])
    expect(r.pv.at(-1).grosimi).toEqual(['8', '10'])
    expect(r.totaluri.find(t => t.grosime === '8,8').bucati).toBe(7)
  })
  it('T3: 7,1 = 4464,74 m; 8,8 = 429,23 m; 25 curbe → 11 PV', () => {
    const r = imparteInPv([...tevi('610X7.1', 4464740), ...tevi('610X8.8', 429230), ...curbe('610X10', 25)])
    expect(r.pv).toHaveLength(11)
    expect(rezumat(r)).toEqual([...Array(8).fill('7,1:500,00'), '7,1:464,74', '8,8:429,23', 'curbe:50'])
  })
  it('T7: două pachete 3920,17 + 992,88 m → 9 × 500 + 413,05 (la rând, nu 8 + 2), 18 curbe → 11 PV', () => {
    const pachete = [{ id: 2, km_start_m: 5000 }, { id: 1, km_start_m: 1000 }]
    const r1 = tevi('610X7.1', 3920170).map((t, i) => ({ ...t, id: 100 + i, pachet_id: 1, poz_in_pachet: i }))
    const r2 = tevi('610X7.1', 992880).map((t, i) => ({ ...t, id: 500 + i, pachet_id: 2, poz_in_pachet: i }))
    const c = [...curbe('610X8', 12).map((t, i) => ({ ...t, id: 900 + i, pachet_id: 1, poz_in_pachet: 1000 + i })),
      ...curbe('610X8', 6).map((t, i) => ({ ...t, id: 950 + i, pachet_id: 2, poz_in_pachet: 1000 + i }))]
    const ord = ordoneazaRanduri(pachete, [...r2, ...c, ...r1])
    expect(ord[0].pachet_id).toBe(1)
    const r = imparteInPv(ord)
    expect(rezumat(r)).toEqual([...Array(9).fill('7,1:500,00'), '7,1:413,05', 'curbe:36'])
  })
})

describe('celelalte grosimi la 500 m (regula CTC 12.12)', () => {
  it('T9: 8 mm = 1802,97 m -> 500/500/500/302,97; 8,8 mm = 506,61 m -> 500/6,61', () => {
    const r = imparteInPv([...tevi('610X7.1', 4000000), ...tevi('610X8', 1802970), ...tevi('610X8.8', 506610)])
    expect(rezumat(r)).toEqual([...Array(8).fill('7,1:500,00'), '8:500,00', '8:500,00', '8:500,00', '8:302,97', '8,8:500,00', '8,8:6,61'])
  })
  it('grosime secundară multiplu exact de pas: fără PV de 0 m', () => {
    const r = imparteInPv([...tevi('610X7.1', 1500000), ...tevi('610X8.8', 1000000)])
    expect(rezumat(r)).toEqual(['7,1:500,00', '7,1:500,00', '7,1:500,00', '8,8:500,00', '8,8:500,00'])
  })
  it('imparteToateGrosimile: false = un PV cu lungimea totală (regula veche)', () => {
    const r = imparteInPv([...tevi('610X7.1', 1000000), ...tevi('610X8.8', 506610)], { ...CONFIG_IZOLATIE, imparteToateGrosimile: false })
    expect(rezumat(r)).toEqual(['7,1:500,00', '7,1:500,00', '8,8:506,61'])
  })
})

describe('rânduri importate ca „curbă” care nu sunt curbe (B1, 12.12.2026)', () => {
  it('îmbinările electroizolante / robinetele și „curbele” fără unghi nu intră în PV-ul de curbe și sunt listate în avertisment', () => {
    const acc = [
      { tip_rand: 'curba', tip: 'IMBINARE ELEC.', dimensiune: '610 X 10', sudura_cod: 'TxS1B' },
      { tip_rand: 'curba', tip: 'ANSI600', dimensiune: '610X10', sudura_cod: 'TxR1S1' },
      { tip_rand: 'curba', tip: 'CIC', dimensiune: '610X10', sudura_cod: 'TxS2' },          // fără unghi
      { tip_rand: 'curba', tip: 'IMBINARE ELEC.', dimensiune: '610X10 15 grade', sudura_cod: 'TxS3' },   // marcat accesoriu, chiar cu unghi
    ]
    const r = imparteInPv([...tevi('610X7.1', 12000), ...curbe('610X10', 2), ...acc])
    expect(r.pv.at(-1)).toMatchObject({ fel: 'curbe', bucati: 4 })   // doar cele 2 curbe reale × 2 suduri
    const t = r.avertismente.join(' ')
    expect(t).toMatch(/4 rânduri de tip „curbă” nu sunt curbe/)
    for (const c of ['TxS1B (IMBINARE ELEC., 610 X 10)', 'TxR1S1 (ANSI600, 610X10)', 'TxS2 (CIC, 610X10)', 'TxS3']) expect(t).toContain(c)
  })
  it('doar accesorii, fără curbe reale: niciun PV de curbe', () => {
    const r = imparteInPv([{ tip_rand: 'curba', tip: 'ANSI600', dimensiune: '610X10', sudura_cod: 'A' }])
    expect(r.pv).toEqual([])
    expect(r.avertismente.join(' ')).toMatch(/nu sunt curbe/)
  })
  it('familiile de accesorii: pozitive și negative', () => {
    for (const x of ['IMBINARE ELEC.', 'Îmbinare electroizolantă', 'ELECTROIZOLANT', 'Robinet sferic', 'ROBINETI', 'ANSI600', 'ansi 300', 'Flanșă', 'FLANSA', 'Teu egal', 'TEURI', 'Reducție', 'REDUCTIE', 'reductii'])
      expect([x, eAccesoriu(x)]).toEqual([x, true])
    for (const x of ['CIC', 'CURBA', 'curba 15', 'Teava', 'TEUAVA', 'transilvania', 'reductibil', 'flaneta', '', null])
      expect([x, eAccesoriu(x)]).toEqual([x, false])
    expect(nuECurba({ tip_rand: 'curba', tip: 'CIC', dimensiune: '610X10 15 grade' })).toBe(false)
    expect(nuECurba({ tip_rand: 'teava', tip: 'ANSI600', dimensiune: '610X10' })).toBe(false)   // doar rândurile „curbă”
  })
  it('avertismentul listează TOATE rândurile, și peste 10', () => {
    const lista = Array.from({ length: 13 }, (_, i) => ({ tip_rand: 'curba', tip: 'ANSI600', dimensiune: '610X10', sudura_cod: `A${i + 1}` }))
    const t = descriereAccesorii(lista)
    expect(t).toMatch(/^13 rânduri/)
    for (let i = 1; i <= 13; i++) expect(t).toContain(`A${i} (`)
    expect(t).not.toMatch(/și încă/)
  })
  it('unghiDin e definiția comună (PVRC o reexportă)', () => {
    expect(unghiDin('610.00X10. 15°')).toBe('15')
    expect(unghiDin('610X8 1015 grade')).toBe(null)
  })
})

describe('margini', () => {
  it('total multiplu exact de pas: fără PV de 0 m', () => {
    expect(rezumat(imparteInPv(tevi('610X7.1', 1000000)))).toEqual(['7,1:500,00', '7,1:500,00'])
  })
  it('doar curbe: un singur PV de curbe', () => {
    const r = imparteInPv(curbe('610X10', 3))
    expect(rezumat(r)).toEqual(['curbe:6'])
    expect(r.liniei).toBe(null)
  })
  it('fără curbe: niciun PV de curbe', () => {
    expect(imparteInPv(tevi('610X7.1', 120000)).pv.every(p => p.fel !== 'curbe')).toBe(true)
  })
  it('nimic în pachete = gol', () => {
    expect(imparteInPv([]).gol).toBe(true)
  })
  it('rând fără lungime: avertisment, nu intră în sumă', () => {
    const r = imparteInPv([...tevi('610X7.1', 12000), { tip_rand: 'teava', dimensiune: '610X7.1', lungime_m: null }])
    expect(rezumat(r)).toEqual(['7,1:12,00'])
    expect(r.avertismente.join(' ')).toMatch(/1 țevi fără lungime/)
  })
  it('rând fără dimensiune ȘI fără lungime: numărat la ambele lipsuri', () => {
    const r = imparteInPv([...tevi('610X7.1', 12000), { tip_rand: 'teava', dimensiune: null, lungime_m: null }])
    expect(r.avertismente.join(' ')).toMatch(/1 țevi fără lungime/)
    expect(r.avertismente.join(' ')).toMatch(/1 țevi au dimensiunea necitibilă/)
  })
  it('dimensiune cu cifre lipite după grosime nu se citește pe jumătate', () => {
    expect(citesteDimensiune('610X7.1A')).toBe(null)
  })
  it('dimensiune necitibilă: avertisment, nu intră', () => {
    const r = imparteInPv([...tevi('610X7.1', 12000), { tip_rand: 'teava', dimensiune: '??', lungime_m: '12' }])
    expect(r.totaluri.reduce((s, t) => s + t.mm, 0)).toBe(12000)
    expect(r.avertismente.join(' ')).toMatch(/dimensiunea necitibilă/)
  })
  it('rest cu milimetri: afișat cu 3 zecimale și semnalat', () => {
    const r = imparteInPv(tevi('610X7.1', 501005))
    expect(rezumat(r)).toEqual(['7,1:500,00', '7,1:1,005'])
    expect(r.avertismente.join(' ')).toMatch(/3 zecimale/)
  })
  it('parametrii schimbați dau rezultatul corespunzător (nu sunt cifre în cod)', () => {
    const r = imparteInPv([...tevi('610X7.1', 1000000), ...curbe('610X8', 5)], { ...CONFIG_IZOLATIE, pasLungimeM: 400, suduriPeCurba: 1 })
    expect(rezumat(r)).toEqual(['7,1:400,00', '7,1:400,00', '7,1:200,00', 'curbe:5'])
  })
  it('linia = grosimea cu lungimea cea mai mare, chiar dacă nu e cea mai subțire', () => {
    const r = imparteInPv([...tevi('610X7.1', 100000), ...tevi('610X8.8', 700000)])
    expect(rezumat(r)).toEqual(['8,8:500,00', '8,8:200,00', '7,1:100,00'])
  })
  it('Dn din diametrul exterior; diametru necunoscut = gol + avertisment', () => {
    expect(dimensiuneText(imparteInPv(tevi('610X7.1', 12000)).pv[0])).toBe('Dn600 ( 610 x 7,1mm)')
    const r = imparteInPv(tevi('600X7.1', 12000))
    expect(r.pv[0].dn).toBe(null)
    expect(r.avertismente.join(' ')).toMatch(/Dn/)
  })
})

describe('aparatul', () => {
  // listă SINTETICĂ (fără seriile reale), cu aceeași formă: două perioade care se ating într-o zi de graniță
  const A = [{ denumire: 'Aparat vechi', serie: 'SER-A', deLa: '2024-01-01', panaLa: '2025-06-30' }, { denumire: 'Aparat nou', serie: 'SER-B', deLa: '2025-06-30', panaLa: '2027-12-31' }]
  it('alegerea după perioadă; ziua de graniță = aparatul vechi (primul din listă)', () => {
    expect(alegeAparat(A, { prima: '2024-03-01', ultima: '2025-01-15' }).aparat.serie).toBe('SER-A')
    expect(alegeAparat(A, { prima: '2025-07-01' }).aparat.serie).toBe('SER-B')
    expect(alegeAparat(A, { prima: '2025-06-30' }).aparat.serie).toBe('SER-A')
  })
  it('fără dată: primul aparat, cu avertisment', () => {
    const r = alegeAparat(A, {})
    expect(r.aparat.serie).toBe('SER-A')
    expect(r.avertisment).toBe(true)
    expect(r.motiv).toMatch(/implicit/)
  })
  it('date pe aparate diferite / în afara perioadelor / invalide / inexistente în calendar', () => {
    expect(alegeAparat(A, { prima: '2025-05-01', ultima: '2025-08-01' })).toMatchObject({ avertisment: true })
    expect(alegeAparat(A, { prima: '2023-01-01' }).aparat).toBe(null)
    expect(alegeAparat(A, { prima: '01.03.2024' }).aparat).toBe(null)
    expect(alegeAparat(A, { prima: '2025-02-30' }).aparat).toBe(null)
    expect(alegeAparat(A, { prima: '2025-05-01', ultima: '2025-01-01' }).aparat).toBe(null)
  })
  it('configurarea implicită are perioade ordonate și care se ating', () => {
    const c = CONFIG_IZOLATIE.aparate
    expect(c.length).toBeGreaterThan(0)
    for (let i = 0; i < c.length; i++) { expect(c[i].deLa <= c[i].panaLa).toBe(true); if (i) expect(c[i].deLa).toBe(c[i - 1].panaLa) }
  })
})

describe('textele PV-ului și rezumatul', () => {
  it('textele fixe, fără dată, cu aparatul ales', () => {
    const r = imparteInPv([...tevi('610X7.1', 12000), ...curbe('610X8', 1), ...curbe('610X10', 1)])
    const t = textePv(r.pv[0], { tronsonNr: '3', aparat: { denumire: 'Aparat test', serie: 'SER-T' } })
    expect(t.subtitlu).toBe('LA ȚEAVA  Dn600 ( 610 x 7,1mm) -TRONSON 3')
    expect(t).toMatchObject({ lungime: '12m', tensiuneKv: '25', serie: 'SER-T', uniformitate: 'F.BUNĂ', aspect: 'CORESPUNDE' })
    expect(JSON.stringify(t)).not.toMatch(/\d{2}\.\d{2}\.\d{4}|\d{4}-\d{2}-\d{2}/)
    const c = textePv(r.pv[1], { tronsonNr: '3', aparat: null })
    expect(c.dimensiuni).toBe('Dn600 ( 610 x 8 / 10mm)')
    expect(c.lungime).toBe('4 buc')
    expect(c.aparat).toBe('')
    expect(lungimeText(r.pv[1])).toBe('4 buc')
    expect(lungimeText({ fel: 'linie', lungimeMm: 381120 })).toBe('381,12m')
  })
  it('rezumatul: lista, totalurile, pachetele draft și aparatul', () => {
    const imp = imparteInPv([...tevi('610X7.1', 600000), ...curbe('610X8', 2)])
    const z = rezumatIzolatie(imp, { aparatAles: alegeAparat(CONFIG_IZOLATIE.aparate, {}), pachete: [{ status: 'draft' }, { status: 'aprobat' }] })
    expect(z.nrPv).toBe(3)
    expect(z.lista.map(x => x.lungime)).toEqual(['500m', '100m', '4 buc'])
    expect(z.totaluri).toEqual([{ grosime: '7,1', lungime: '600,00 m', bucati: 50, liniei: true }])
    expect(z.avertismente.join(' ')).toMatch(/1 pachete de lansare sunt încă în stare „draft”/)
    expect(z.avertismente.join(' ')).toMatch(/implicit/)
  })
})
