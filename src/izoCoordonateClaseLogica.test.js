// Logica ecranului „Coordonate & clase” (PR4). Valorile așteptate sunt calculate de mână din fixture (distanțe pe axa X, lungimi de 12 m),
// din contractul 20270116a (forma rândului, refuzuri, înlocuiri) și din BULETINE_NDT_SPEC §15 / §16 — nu din codul testat (L25).
import { describe, it, expect } from 'vitest'
import {
  analizeazaCoordonate, rezolvaCoordonate, rezumatIncarcare, pregatesteConfirmareCoord, codServerDinCheie, codAfisat, caleDocSud, valideazaFisierText,
  decodeazaText, mapeazaEroareSud, citesteDrepturiSud, motivValoareCoordonata, kmTextInMm, fmtKm, normalizeazaClasa, parseazaTabelClase,
  valideazaIntervale, acoperireSuduri, textFisierClase, citesteFisierClase, decizieImplicita, optiuniRand, MAX_REZUMAT_LISTA,
} from './izoCoordonateClaseLogica.js'
import { normalizeazaRandBuletin } from './lib/izoNdt.js'
import { lantSuduri } from './lib/izoCoordonate.js'

// tronsonul T10: un pachet, cinci țevi de 12 m; sudura de la capătul din aval al fiecăreia (S1, S2, S3, SA4, S5), POZ KM 12 / 24 / 36 / 48 / 60 m
const PACHETE = [{ id: 7, cod_document_full: 'P-1', revizie: 0, km_start_m: 0 }]
const TEVI = ['T10S1', 'T10S2', 'T10S3', 'T10SA4', 'T10S5'].map((c, i) => ({ id: 101 + i, pachet_id: 7, poz_in_pachet: i + 1, tip_rand: 'teava', lungime_m: 12, sudura_cod: c, poz_km_m: 12 * (i + 1) }))
const FISIER = [
  'T10S1 1000.000 2000.000 50.000',     // 1 ok
  'T10S2 1012.000 2000.000 50.000',     // 2 ok, 12 m de S1 = lungimea țevii
  'T10S3 1030.000 2000.000 50.000',     // 3 ok, 18 m de S2 față de 12 m → abatere 6 m (avertisment)
  'T10S?4 1042.000 2000.000 50.000',    // 4 cod nesigur
  'T10S1 1000.000 2000.000 50.000',     // 5 repetă linia 1
  'T10S7 1.0 2.0 3.0',                  // 6 nu e în pachete
  'T11S1 1 2 3',                        // 7 alt tronson
  'T10S8 1 2',                          // 8 ilizibil (3 câmpuri)
  'T10S9 1.2345 2 3',                   // 9 peste 3 zecimale
  'T10S10 5 5 5',                       // 10 dublură
  'T10S10 6 6 6',                       // 11 dublură
].join('\n')
const analiza = (o = {}) => analizeazaCoordonate({ text: FISIER, tronsonCod: 'T10', pachete: PACHETE, tevi: TEVI, eliminate: [], active: [], ...o })
const DECIZII = { 4: { act: 'cod', cod: 'T10S4#SA' }, 7: { act: 'exclude' }, 8: { act: 'exclude' }, 9: { act: 'exclude' }, 10: { act: 'include' }, 11: { act: 'exclude' } }

describe('cheia sudurii: forma ecranului ↔ forma serverului', () => {
  it('codServerDinCheie dă codul canonic pe care normalizatorul v3 îl citește înapoi la aceeași cheie', () => {
    expect(codServerDinCheie('10|1|#SA')).toBe('T10S1#SA')
    expect(codServerDinCheie('12|126|A')).toBe('T12S126A')
    expect(codServerDinCheie('3|191|BIS')).toBe('T3S191BIS')
    for (const [k, t] of [['10|1|#SA', 10], ['12|126|A', 12], ['3|191|BIS', 3], ['7|20|#SR', 7], ['12|5|', 12]]) {
      expect(normalizeazaRandBuletin(codServerDinCheie(k), t).cheie).toBe(k)
    }
    expect(codServerDinCheie('T10S1')).toBeNull()
    expect(codServerDinCheie(null)).toBeNull()
  })
  it('v3.1 / v3.2: cheile cu traversare și cu sudură suplimentară „/k” dau codul canonic citit înapoi la aceeași cheie', () => {
    // valorile scrise de mână din decizii (01.12 TD, 03.12 „/k”), nu din codul testat
    expect(codServerDinCheie('10|1|#SW@TD14')).toBe('T10S1#SW@TD14')
    expect(codServerDinCheie('10|65|#SW/2')).toBe('T10S65#SW/2')
    expect(codServerDinCheie('10|65|#SW@TD14/2')).toBe('T10S65#SW@TD14/2')
    expect(codServerDinCheie('10|65|/2BIS')).toBe('T10S65/2BIS')
    for (const [k, t] of [['10|1|#SW@TD14', 10], ['10|65|#SW/2', 10], ['10|65|#SW@TD14/2', 10], ['10|5|@TD14/2', 10], ['10|65|/2BIS', 10]]) {
      expect(normalizeazaRandBuletin(codServerDinCheie(k), t).cheie).toBe(k)
    }
    expect(codAfisat('10|65|#SW/2')).toBe('T10 SW65/2')
    expect(codServerDinCheie('10|65|@TD0/2')).toBeNull()
  })
  it('afișarea pentru om pune seria înaintea numărului', () => {
    expect(codAfisat('T10S1#SA')).toBe('T10 SA1')
    expect(codAfisat('10|4|#SA')).toBe('T10 SA4')
    expect(codAfisat('T12S126')).toBe('T12S126')
  })
})

describe('fișierul și calea din bucket', () => {
  it('calea <proiect>/<tronson>/<tip>-<uuid>.txt, altfel eroare', () => {
    const u = '0f8fad5b-d9cb-469f-a165-70867728950e'
    expect(caleDocSud(1, 50, 'coord', u)).toBe(`1/50/coord-${u}.txt`)
    expect(caleDocSud('1', '50', 'clase', u)).toBe(`1/50/clase-${u}.txt`)
    expect(() => caleDocSud(1, 50, 'alt', u)).toThrow()
    expect(() => caleDocSud(1, 50, 'coord', 'x')).toThrow()
    expect(() => caleDocSud(0, 50, 'coord', u)).toThrow()
    expect(() => caleDocSud(1, 50, 'coord', u, 'pdf')).toThrow()
  })
  it('fișierul text: tip, mărime, nume', () => {
    expect(valideazaFisierText(null)).toMatch(/Alege/)
    expect(valideazaFisierText({ name: 'a.pdf', type: 'application/pdf', size: 10 })).toMatch(/text/)
    expect(valideazaFisierText({ name: 'a.txt', type: 'text/plain', size: 0 })).toMatch(/gol/)
    expect(valideazaFisierText({ name: 'a.txt', type: 'text/plain', size: 52428801 })).toMatch(/50 MB/)
    expect(valideazaFisierText({ name: 'a.csv', type: '', size: 10 })).toBeNull()
  })
  it('UTF-8 strict: octeții invalizi sunt refuzați, nu înlocuiți tăcut', () => {
    expect(decodeazaText(new TextEncoder().encode('T10S1 1 2 3'))).toEqual({ ok: true, text: 'T10S1 1 2 3' })
    expect(decodeazaText(new Uint8Array([0x54, 0xff, 0x31])).ok).toBe(false)
  })
})

describe('valorile coordonatelor (fn_sud_coord_rand_valid)', () => {
  it('cel mult 3 zecimale, |x|,|y| < 10.000.000, |z| < 10.000; nimic nu se rotunjește', () => {
    expect(motivValoareCoordonata(512345.678, 'x')).toBeNull()
    expect(motivValoareCoordonata(-0.001, 'z')).toBeNull()
    expect(motivValoareCoordonata(1.2345, 'x')).toMatch(/3 zecimale/)
    expect(motivValoareCoordonata(10000000, 'y')).toMatch(/domeniului/)
    expect(motivValoareCoordonata(9999999.999, 'y')).toBeNull()
    expect(motivValoareCoordonata(10000, 'z')).toMatch(/domeniului/)
    expect(motivValoareCoordonata(NaN, 'x')).toMatch(/număr/)
  })
})

describe('analiza fișierului + deciziile omului (§16)', () => {
  it('stările rândurilor, deciziile implicite și ce poate alege omul', () => {
    const a = analiza()
    expect(a.tNr).toBe(10)
    expect(a.randuri.map(r => [r.linie, r.stare])).toEqual([[1, 'ok'], [2, 'ok'], [3, 'ok'], [4, 'nesigur'], [5, 'repetata'], [6, 'ok'], [7, 'nepotrivit'], [8, 'ilizibil'], [9, 'ok'], [10, 'dublura'], [11, 'dublura']])
    const r9 = a.randuri[8]
    expect(r9.valoare).toMatch(/x: peste 3 zecimale/)
    expect(decizieImplicita(a.randuri[0])).toEqual({ act: 'include' })
    expect(decizieImplicita(a.randuri[4])).toEqual({ act: 'exclude', auto: true })
    expect(decizieImplicita(a.randuri[3])).toBeNull()
    expect(decizieImplicita(r9)).toBeNull()
    expect(optiuniRand(a.randuri[6])).toEqual(['exclude'])
    expect(optiuniRand(r9)).toEqual(['exclude'])
    expect(optiuniRand(a.randuri[3])).toEqual(['cod', 'exclude'])
  })
  it('propunerea pentru codul nesigur: SA4 (prelungire 12 m după S3), apoi S5 (24 m)', () => {
    const p = analiza().propuneri.get(4)
    expect(p.cheie).toBe('10|4|#SA')
    expect(p.distanta).toBeCloseTo(0, 6)
    expect(p.urmatoarea.cheie).toBe('10|5|')
    expect(p.urmatoarea.distanta).toBeCloseTo(12, 6)
  })
  it('fără decizii: tot ce e nerezolvat blochează (nimic nu dispare tăcut)', () => {
    const r = rezolvaCoordonate(analiza(), {})
    expect(r.nerezolvate.map(x => x.linie)).toEqual([4, 7, 8, 9, 10, 11])
    expect(r.excluse.map(x => [x.linie, x.auto])).toEqual([[5, true]])
    expect(r.poateIncarca).toBe(false)
  })
  it('cu decizii: rândurile EXACT în forma serverului + verificările', () => {
    const r = rezolvaCoordonate(analiza(), DECIZII)
    expect(r.nerezolvate).toEqual([])
    expect(r.erori).toEqual([])
    expect(r.randuri).toEqual([
      { linie: 1, cod_raw: 'T10S1', cod: 'T10S1', x: 1000, y: 2000, z: 50 },
      { linie: 2, cod_raw: 'T10S2', cod: 'T10S2', x: 1012, y: 2000, z: 50 },
      { linie: 3, cod_raw: 'T10S3', cod: 'T10S3', x: 1030, y: 2000, z: 50 },
      { linie: 4, cod_raw: 'T10S?4', cod: 'T10S4#SA', x: 1042, y: 2000, z: 50 },
      { linie: 6, cod_raw: 'T10S7', cod: 'T10S7', x: 1, y: 2, z: 3 },
      { linie: 10, cod_raw: 'T10S10', cod: 'T10S10', x: 5, y: 5, z: 5 },
    ])
    for (const x of r.randuri) expect(Object.keys(x).sort()).toEqual(['cod', 'cod_raw', 'linie', 'x', 'y', 'z'])
    expect(r.excluse.map(x => x.linie)).toEqual([5, 7, 8, 9, 11])
    expect(r.corectate).toEqual([{ linie: 4, cod_raw: 'T10S?4', cod: 'T10S4#SA', cheie: 'T10S4#SA' }])
    const v = r.verificari
    expect(v.inFisierNuInPachete).toEqual([{ linie: 6, cod: 'T10S7' }, { linie: 10, cod: 'T10S10' }])
    expect(v.faraCoordonate).toEqual(['T10S5'])
    expect(v.abateri.map(a => [a.deAfisat, a.panaAfisat])).toEqual([['T10S2', 'T10S3']])
    expect(v.abateri[0].distanta).toBeCloseTo(18, 9)
    expect(v.abateri[0].lungime).toBe(12)
    expect(v.neverificate).toEqual([{ de: '10|4|#SA', pana: '10|5|', motiv: 'fara_coordonate' }])
    expect(v.inlocuiri).toEqual([])
    expect(r.avertismente).toBeGreaterThan(0)
    expect(r.poateIncarca).toBe(true)
  })
  it('codul ales care dublează altă sudură sau e din alt tronson = eroare (serverul ar refuza)', () => {
    const r1 = rezolvaCoordonate(analiza(), { ...DECIZII, 4: { act: 'cod', cod: 'T10S3' } })
    expect(r1.erori.some(e => /T10S3 ar intra de 2 ori \(liniile 3, 4\)/.test(e.mesaj))).toBe(true)
    expect(r1.poateIncarca).toBe(false)
    const r2 = rezolvaCoordonate(analiza(), { ...DECIZII, 4: { act: 'cod', cod: 'T11S3' } })
    expect(r2.erori[0].mesaj).toMatch(/nu e o sudură a tronsonului T10/)
    const r3 = rezolvaCoordonate(analiza(), { ...DECIZII, 4: { act: 'cod', cod: '123' } })
    expect(r3.erori[0].linie).toBe(4)
    // dubluri: ambele păstrate = aceeași cheie de două ori
    const r4 = rezolvaCoordonate(analiza(), { ...DECIZII, 11: { act: 'include' } })
    expect(r4.erori.some(e => /liniile 10, 11/.test(e.mesaj))).toBe(true)
    // o decizie nepermisă pe stare (păstrez un rând din alt tronson) rămâne nerezolvată
    const r5 = rezolvaCoordonate(analiza(), { ...DECIZII, 7: { act: 'include' } })
    expect(r5.nerezolvate.map(x => x.linie)).toEqual([7])
  })
  it('pozițiile active: identice / cu alte valori; sudurile cu poziție activă nu sunt „fără coordonate”', () => {
    const active = [
      { id: 1, incarcare_id: 9, cheie: 'T10S1', x: 1000, y: 2000, z: 50 },
      { id: 2, incarcare_id: 9, cheie: 'T10S2', x: '1012.500', y: '2000.000', z: '50.000' },
      { id: 3, incarcare_id: 9, cheie: 'T10S5', x: 1054, y: 2000, z: 50 },
    ]
    const a = analiza({ active })
    // S5 are poziție: propunerea pentru linia 4 = SA4 prin interpolare între S3 (1030) și S5 (1054), singurul candidat
    expect(a.propuneri.get(4).cheie).toBe('10|4|#SA')
    expect(a.propuneri.get(4).metoda).toBe('interpolare')
    expect(a.propuneri.get(4).urmatoarea).toBeNull()
    const r = rezolvaCoordonate(a, DECIZII)
    expect(r.verificari.identice).toBe(1)
    expect(r.verificari.inlocuiri).toEqual([{ cheie: 'T10S2', cod: 'T10S2', vechi: { x: 1012.5, y: 2000, z: 50, incarcare_id: 9 }, nou: { x: 1012, y: 2000, z: 50 } }])
    expect(r.verificari.faraCoordonate).toEqual([])
  })
  it('pachete / poziții necitite = neverificat (avertisment), nu „curat” (L18)', () => {
    const r = rezolvaCoordonate(analiza({ pachete: null, tevi: null, active: null }), DECIZII)
    expect(r.verificari.cititePachete).toBe(false)
    expect(r.verificari.cititeActive).toBe(false)
    expect(r.avertismente).toBe(2)
  })
  it('tronson fără număr în cod = eroare (fn_sud_tronson_nr refuză la fel)', () => {
    expect(analizeazaCoordonate({ text: FISIER, tronsonCod: 'FOD' }).eroare).toMatch(/Numărul tronsonului/)
  })
  it('sudurile eliminate (R4) nu sunt cerute: ies din „fără coordonate”', () => {
    const r = rezolvaCoordonate(analiza({ eliminate: ['T10S5'] }), DECIZII)
    expect(r.verificari.faraCoordonate).toEqual([])
  })
  it('rezumatul încărcării: numere și liste; listele lungi sunt marcate trunchiate', () => {
    const a = analiza(), r = rezolvaCoordonate(a, DECIZII)
    const z = rezumatIncarcare(a, r, { sursa: 'lipire' })
    expect(z).toMatchObject({ format: 'pr4-coord-v1', sursa: 'lipire', randuri_fisier: 11, trimise: 6 })
    expect(z.verificari).toMatchObject({ pachete_citite: true, distante_neverificate: 1, inlocuiri_prevazute: 0 })
    expect(z.excluse).toHaveLength(5)
    const mare = { ...r, excluse: Array.from({ length: MAX_REZUMAT_LISTA + 1 }, (_, i) => ({ linie: i + 1, codRaw: 'x', motiv: 'm' })) }
    expect(rezumatIncarcare(a, mare).excluse).toMatchObject({ total: MAX_REZUMAT_LISTA + 1, trunchiat: true })
    expect(JSON.stringify(z).length).toBeLessThan(500000)
  })
})

describe('confirmarea unei ciorne: lista exactă a înlocuirilor (fn_sud_coord_confirma)', () => {
  it('doar cheile cu ALTĂ poziție activă; identicele și sudurile noi nu cer confirmare', () => {
    const propuse = [
      { cheie: 'T10S1', incarcare_id: 20, linie: 1, x: '1000.000', y: '2000.000', z: '50.000' },
      { cheie: 'T10S2', incarcare_id: 20, linie: 2, x: 1012, y: 2000, z: 50 },
      { cheie: 'T10S1#SA', incarcare_id: 20, linie: 3, x: 1, y: 1, z: 1 },
      { cheie: 'T10S9', incarcare_id: 20, linie: 4, x: 9, y: 9, z: 9 },
    ]
    const active = [
      { cheie: 'T10S1', incarcare_id: 9, x: 1000, y: 2000, z: 50 },
      { cheie: 'T10S2', incarcare_id: 9, x: 1012.5, y: 2000, z: 50 },
      { cheie: 'T10S1#SA', incarcare_id: 8, x: 1, y: 1, z: 1.001 },
    ]
    const c = pregatesteConfirmareCoord(propuse, active)
    expect(c.identice).toBe(1)
    expect(c.noi).toBe(1)
    expect(c.inlocuiri).toEqual(['T10S1#SA', 'T10S2'])
    expect(c.diferite.map(d => d.cod)).toEqual(['T10 SA1', 'T10S2'])
    expect(c.diferite[1].vechi).toEqual({ x: 1012.5, y: 2000, z: 50, incarcare_id: 9 })
  })
})

describe('erorile RPC → mesaje (L05: necunoscut ≠ eșec)', () => {
  it('codurile contractului 20270116a', () => {
    expect(mapeazaEroareSud(null)).toBeNull()
    expect(mapeazaEroareSud({ code: '23505', message: 'sud: incarcare_in_lucru:12' })).toMatchObject({ tip: 'incarcare_in_lucru', id: 12 })
    expect(mapeazaEroareSud({ code: '23505', message: 'sud: clase_deja_incarcate:3' })).toMatchObject({ tip: 'clase_deja', id: 3 })
    expect(mapeazaEroareSud({ code: '23505', message: 'sud: fisier_deja_incarcat:4' })).toMatchObject({ tip: 'fisier_dublura', id: 4 })
    expect(mapeazaEroareSud({ code: '40001', message: 'sud: inlocuirile confirmate nu sunt cele de pe server (2 pozitii diferite de cele active); reincarca' }).tip).toBe('versiune')
    expect(mapeazaEroareSud({ code: '42501', message: 'sud: doar managerul de proiect' }).tip).toBe('drept')
    expect(mapeazaEroareSud({ code: '55000', message: 'sud: incarcarea nu e ciorna (confirmat)' }).tip).toBe('stare')
    expect(mapeazaEroareSud({ code: '22023', message: 'sud: fisierul nu e in arhiva tronsonului, nu e incarcat de tine sau e mai vechi de o ora (reincarca-l)' }).tip).toBe('fisier_expirat')
    expect(mapeazaEroareSud({ code: '22023', message: 'sud: intervalele 1 si 2 se suprapun' })).toMatchObject({ tip: 'validare', mesaj: 'intervalele 1 si 2 se suprapun' })
    expect(mapeazaEroareSud({ code: 'PGRST202', message: 'x' }).tip).toBe('lipsa_rpc')
    expect(mapeazaEroareSud({ message: 'Failed to fetch' }).tip).toBe('necunoscut')
    expect(mapeazaEroareSud({ code: 'XX000', message: 'boom' }, 503).tip).toBe('necunoscut')
    expect(mapeazaEroareSud({ code: 'P0001', message: 'sud: altceva' }, 400)).toMatchObject({ tip: 'eroare', mesaj: 'altceva' })
  })
})

describe('drepturile (R9; propunerea fn_sud_drept_clase cu rezervă pe „scriere”)', () => {
  const sb = r => ({ rpc: (n, a) => Promise.resolve(typeof r[n] === 'function' ? r[n](a) : r[n]) })
  it('azi (funcția claselor lipsește): clase = scriere', async () => {
    const lipsa = { data: null, error: { code: 'PGRST202', message: 'Could not find the function' }, status: 404 }
    expect(await citesteDrepturiSud(sb({ fn_sud_drept: { data: true, error: null }, fn_sud_drept_clase: lipsa }), 1)).toEqual({ scriere: true, clase: true, eroare: null })
    expect(await citesteDrepturiSud(sb({ fn_sud_drept: { data: false, error: null }, fn_sud_drept_clase: lipsa }), 1)).toEqual({ scriere: false, clase: false, eroare: null })
  })
  it('după migrare: responsabilul CTC are clasele fără coordonate', async () => {
    const apeluri = []
    const s = { rpc: (n, a) => { apeluri.push([n, a]); return Promise.resolve(n === 'fn_sud_drept' ? { data: false, error: null } : { data: true, error: null }) } }
    expect(await citesteDrepturiSud(s, 5)).toEqual({ scriere: false, clase: true, eroare: null })
    expect(apeluri).toEqual([['fn_sud_drept', { p_proiect: 5, p_nivel: 'scriere' }], ['fn_sud_drept_clase', { p_proiect: 5 }]])
  })
  it('eroare ≠ „n-ai drept” (L18)', async () => {
    const r = await citesteDrepturiSud(sb({ fn_sud_drept: { data: null, error: { message: 'Failed to fetch' } }, fn_sud_drept_clase: { data: true, error: null } }), 1)
    expect(r.scriere).toBe(false)
    expect(r.eroare).toMatch(/nu a ajuns/)
    const r2 = await citesteDrepturiSud(sb({ fn_sud_drept: { data: true, error: null }, fn_sud_drept_clase: { data: null, error: { code: 'XX000', message: 'x' }, status: 500 } }), 1)
    expect(r2).toMatchObject({ scriere: true, clase: true })
    expect(r2.eroare).toMatch(/nu a ajuns/)
  })
})

describe('clasele de locație: km, clasa, tabelul lipit (§15, fn_sud_clasa_interval_valid)', () => {
  it('km: km+metri prin helperul existent, metri simpli, ambiguitatea „1.250” refuzată (L17)', () => {
    expect(kmTextInMm('12+350')).toEqual({ mm: 12350000 })
    expect(kmTextInMm('12+350.125')).toEqual({ mm: 12350125 })
    expect(kmTextInMm('12+350,5')).toEqual({ mm: 12350500 })
    expect(kmTextInMm('1250')).toEqual({ mm: 1250000 })
    expect(kmTextInMm('1250,5')).toEqual({ mm: 1250500 })
    expect(kmTextInMm('0')).toEqual({ mm: 0 })
    expect(kmTextInMm('1.250').eroare).toMatch(/ambiguu/)
    expect(kmTextInMm('1,250').eroare).toMatch(/ambiguu/)
    expect(kmTextInMm('1.250.000').eroare).toBeTruthy()
    expect(kmTextInMm('12+35').eroare).toMatch(/km\+metri/)
    expect(kmTextInMm('-5').eroare).toBeTruthy()
    expect(kmTextInMm('12.3456').eroare).toBeTruthy()
    expect(kmTextInMm('').eroare).toBe('lipsă')
  })
  it('fmtKm: exact valoarea trimisă', () => {
    expect(fmtKm(12350125)).toBe('12+350.125')
    expect(fmtKm(12350000)).toBe('12+350')
    expect(fmtKm(1250500)).toBe('1+250.5')
    expect(fmtKm(0)).toBe('0+000')
    expect(fmtKm(-1)).toBe('—')
  })
  it('clasa: text scurt, majuscule, fără spații interne', () => {
    expect(normalizeazaClasa(' 1b ')).toBe('1B')
    expect(normalizeazaClasa('3')).toBe('3')
    expect(normalizeazaClasa('III')).toBe('III')
    expect(normalizeazaClasa('2/A+')).toBe('2/A+')
    expect(normalizeazaClasa('1 b')).toBeNull()
    expect(normalizeazaClasa('ă')).toBeNull()
    expect(normalizeazaClasa('12345678901')).toBeNull()
    expect(normalizeazaClasa('')).toBeNull()
  })
  it('tabelul lipit: tab / „;” / spații; antetul sărit DAR raportat; rândul cu alt număr de coloane rămâne, cu eroare', () => {
    const p = parseazaTabelClase('De la\tPână la\tClasa\n0+000\t1+250\t1b\n1+250;3+400;3\n3400 5000 2\n\n# comentariu\n5000 6000\n')
    expect(p.sarite).toEqual([{ linie: 1, text: 'De la\tPână la\tClasa', motiv: 'antet' }])
    expect(p.randuri.map(r => [r.linie, r.de, r.pana, r.clasa])).toEqual([[2, '0+000', '1+250', '1b'], [3, '1+250', '3+400', '3'], [4, '3400', '5000', '2'], [7, '5000 6000', '', '']])
    expect(p.randuri[3].eroareForma).toMatch(/2 coloane/)
  })
  it('validarea: capetele comune permise, suprapunerile și formele greșite refuzate; ordinea din tabel păstrată', () => {
    const ok = valideazaIntervale([{ de: '1+250', pana: '3+400', clasa: '3' }, { de: '0+000', pana: '1+250', clasa: '1b' }, { de: '', pana: '', clasa: '' }])
    expect(ok.ok).toBe(true)
    expect(ok.intervale).toEqual([{ km_de: 1250, km_pana: 3400, clasa: '3' }, { km_de: 0, km_pana: 1250, clasa: '1B' }])
    expect(ok.goluri).toEqual([])
    const supr = valideazaIntervale([{ de: '0', pana: '100', clasa: '1' }, { de: '50', pana: '150', clasa: '2' }, { de: '200', pana: '300', clasa: '2' }])
    expect(supr.ok).toBe(false)
    expect(supr.suprapuneri).toEqual([{ a: 1, b: 2, de_mm: 50000, pana_mm: 100000 }])
    expect(supr.goluri).toEqual([{ de_mm: 150000, pana_mm: 200000 }])
    const rele = valideazaIntervale([{ de: '100', pana: '100', clasa: '1' }, { de: '0', pana: '10', clasa: '1 b' }, { de: 'x', pana: '10', clasa: '1' }, { de: '5000 6000', pana: '', clasa: '', eroareForma: '2 coloane (trebuie 3: de, până, clasă)' }])
    expect(rele.ok).toBe(false)
    expect(rele.erori.map(e => e.poz)).toEqual([1, 2, 3, 4])
    expect(rele.erori[0].mesaj).toMatch(/după „de”/)
    expect(rele.erori[1].mesaj).toMatch(/clasa/)
    expect(valideazaIntervale([]).ok).toBe(false)
    const multe = valideazaIntervale(Array.from({ length: 501 }, (_, i) => ({ de: String(i * 10), pana: String(i * 10 + 10), clasa: '1' })))
    expect(multe.ok).toBe(false)
    expect(multe.erori.some(e => /limita e 500/.test(e.mesaj))).toBe(true)
  })
  it('fișierul sursei: tronsonul în antet (amprenta diferă pe tronson) și se recitește la aceleași intervale', () => {
    const v = valideazaIntervale([{ de: '0+000', pana: '1+250.125', clasa: '1b' }, { de: '1+250.125', pana: '3+400', clasa: '3' }])
    const t1 = textFisierClase({ id: 50, cod: 'T12' }, v.intervale), t2 = textFisierClase({ id: 51, cod: 'T13' }, v.intervale)
    expect(t1).not.toBe(t2)
    expect(t1).toBe('# clase de locatie - tronson T12 (id 50)\n# km_de\tkm_pana\tclasa\n0+000\t1+250.125\t1B\n1+250.125\t3+400\t3\n')
    const r = citesteFisierClase(t1)
    expect(r.ok).toBe(true)
    expect(valideazaIntervale(r.randuri).intervale).toEqual(v.intervale)
    expect(citesteFisierClase('# gol\n').ok).toBe(false)
  })
  it('dus-întors pe TOT domeniul acceptat la validare (Jak PR4 r1 P2): ce trece validarea se recitește din fișier la aceleași intervale', () => {
    const dusIntors = randuri => {
      const v = valideazaIntervale(randuri)
      expect(v.erori).toEqual([])
      expect(v.ok).toBe(true)
      const text = textFisierClase({ id: 50, cod: 'T10' }, v.intervale)
      const r = citesteFisierClase(text)
      expect(r.ok).toBe(true)
      const v2 = valideazaIntervale(r.randuri)
      expect(v2.erori).toEqual([])
      expect(v2.intervale).toEqual(v.intervale)
      return { intervale: v.intervale, text }
    }
    // granițele: 0, cel mai mic pas (1 mm), 999+999 și maximul acceptat 999+999.999 (în forma km+metri și în metri)
    const a = dusIntors([{ de: '0', pana: '0+000.001', clasa: '1' }, { de: '0+000.001', pana: '999+999', clasa: '2' }, { de: '999999', pana: '999+999.999', clasa: '3' }])
    expect(a.intervale).toEqual([{ km_de: 0, km_pana: 0.001, clasa: '1' }, { km_de: 0.001, km_pana: 999999, clasa: '2' }, { km_de: 999999, km_pana: 999999.999, clasa: '3' }])
    expect(a.text).toBe('# clase de locatie - tronson T10 (id 50)\n# km_de\tkm_pana\tclasa\n0+000\t0+000.001\t1\n0+000.001\t999+999\t2\n999+999\t999+999.999\t3\n')
    expect(dusIntors([{ de: '999999,99', pana: '999+999.999', clasa: '4' }]).intervale).toEqual([{ km_de: 999999.99, km_pana: 999999.999, clasa: '4' }])
    // baleiere deterministă: capete scrise independent de fmtKm (km+metri cu 3 zecimale mereu), toate sub 1.000 km
    let s = 12345
    const urm = () => { s = (s * 1103515245 + 12345) % 2147483648; return s }
    const scrie = mm => `${Math.floor(mm / 1000000)}+${String(Math.floor(mm / 1000) % 1000).padStart(3, '0')}.${String(mm % 1000).padStart(3, '0')}`
    for (let i = 0; i < 200; i++) {
      const x = urm() % 999999999, y = urm() % 999999999
      const de = Math.min(x, y), pana = Math.max(x, y) === de ? de + 1 : Math.max(x, y)
      const r = dusIntors([{ de: scrie(de), pana: scrie(pana), clasa: '1' }])
      expect(r.intervale).toEqual([{ km_de: de / 1000, km_pana: pana / 1000, clasa: '1' }])
    }
    // peste maxim: refuz la validare (nu o ciornă pe care n-o mai poate reciti nimeni), în orice formă
    for (const pana of ['1000000', '1000000,5', '1000000.001', '9999999', '1000+000', '1000+000.000']) {
      const v = valideazaIntervale([{ de: '0', pana, clasa: '1' }])
      expect(v.ok).toBe(false)
      expect(v.intervale).toEqual([])
      expect(v.erori).toHaveLength(1)
    }
    expect(valideazaIntervale([{ de: '0', pana: '1000000', clasa: '1' }]).erori[0].mesaj).toBe('în afara domeniului (cel mult 999+999.999, sub 1.000 km)')
    expect(valideazaIntervale([{ de: '999999.999', pana: '1000000', clasa: '1' }]).ok).toBe(false)
  })
  it('acoperirea sudurilor = regula exportului INVENTAR (intervale închise; granița o decide omul)', () => {
    const suduri = lantSuduri(PACHETE.map(p => ({ ...p, tronson: 10, tevi: TEVI })), {}).suduri
    const a = acoperireSuduri(suduri, [{ km_de: 0, km_pana: 24, clasa: '1B' }, { km_de: 24, km_pana: 50, clasa: '3' }])
    expect(a.cuClasa).toBe(3)                          // S1 (12), S3 (36), SA4 (48)
    expect(a.laGranita).toEqual([{ cod: 'T10S2', pozKm: 24, detaliu: '1B / 3' }])
    expect(a.faraClasa).toEqual([{ cod: 'T10S5', pozKm: 60 }])
    expect(acoperireSuduri(null, [])).toBeNull()
  })
})
