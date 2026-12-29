// Teste pentru logica pură a generatoarelor „Tabel de execuție a sudurilor” / „Buletin VT” (ctcGenerareSudura.js).
// Așteptările sunt scrise de mână din fixtura de mai jos (sursă independentă de cod, L25): ce e în ERP apare, ce nu e rămâne GOL (null), nimic inventat;
// sursele necitite (fără drept / eroare) se raportează ca „necitit”, nu ca lipsă; anulatele / rândurile NDT fără sudură se numără (L12).
import { describe, it, expect } from 'vitest'
import {
  tipGenerare, propuneTronson, decizieCiorna, esteCiornaGenerata, caleCiorna, numeCiorna, construiesteRanduri, rezumatLipsuri, antetDocument, dataSituatie,
  construiesteRanduriVt, blocajVt, optiuneAdmisVt, randuriBuletinVt, rezumatVt, propuneProdusVt, cheieMemorieVt, citesteMemorieVt, scrieMemorieVt,
  dateDocumentVt, validareCampuriVt,
} from './ctcGenerareSudura.js'
import { numeProba } from './ctcUtil.js'

const TR = { id: 7, cod: 'T3', proiect_id: 5 }
const fixtura = (o = {}) => ({
  citit_la: Date.UTC(2026, 11, 7, 22, 30),
  tronson: TR,
  suduri: [
    { sudura_id: 101, tronson_id: 7, nr: 1, sufix: '', stare_sudura: 'aprobata', data_sudura: null, poanson_brut: 'AB1;CD2' },
    { sudura_id: 102, tronson_id: 7, nr: 2, sufix: '', stare_sudura: 'aprobata', data_sudura: '2026-05-03', poanson_brut: null },
    { sudura_id: 103, tronson_id: 7, nr: 3, sufix: '', stare_sudura: 'anulata', data_sudura: null, poanson_brut: 'ZZ9' },
    { sudura_id: 104, tronson_id: 7, nr: 10, sufix: 'A', stare_sudura: 'aprobata', data_sudura: null, poanson_brut: 'AB1' },
  ],
  executii: [
    { id: 201, sudura_id: 101, tronson_id: 7, remediere: 0, data_executie: '2026-04-10', procedura_id: 301, diametru_ctc_mm: 406.4, grosime_ctc_mm: 7.9, stare: 'activa' },
    { id: 202, sudura_id: 101, tronson_id: 7, remediere: 1, data_executie: '2026-04-20', procedura_id: null, diametru_ctc_mm: null, grosime_ctc_mm: null, stare: 'activa' },
  ],
  verificare: [
    { executie_id: 201, sudor_id: 401, cheie_sudor: 401, titular: 'POPESCU ION', rezultat: 'trecut' },
    { executie_id: 202, sudor_id: null, cheie_sudor: 0, titular: null, rezultat: 'necunoscut' },
  ],
  sudori: [{ id: 401, executie_id: 201, poanson_id: 501, stare: 'activa' }],
  poansoane: [{ id: 501, cod: 'PI7' }],
  proceduri: [{ id: 301, tip: 'wps', numar: '12', revizie: '1', stare: 'activa' }],
  izo: {
    stare: 'ok', negasite: 0,
    dosar: [{ sudura_id: 101, serie_teava: 'S-0001', teava_id: 601, remediere: 0, legatura: 'teava' }],
    tevi: [{ id: 601, dimensiune: 'Ø406,4x7,9' }],
    capete: [{ sudura_id: 102, parte: 'aval', bucata_id: 701, activ: true }, { sudura_id: 102, parte: 'amonte', bucata_id: 702, activ: true }],
    bucati: [{ id: 701, serie: 'B-2' }, { id: 702, serie: 'B-1' }],
  },
  ndt: {
    stare: 'ok',
    buletine: [
      { id: 801, metoda: 'PA-UT', numar: '403', data_buletin: '2026-04-25', stare: 'confirmat' },
      { id: 802, metoda: 'VT', numar: '12', data_buletin: '2026-04-11', stare: 'confirmat' },
    ],
    randuri: [
      { buletin_id: 801, stare_cod: 'ok', tronson_nr: 3, nr: 1, sufix: '', refacuta: true, remediere: 1, rezultat: 'acceptat', data_inspectie: '2026-04-25' },
      { buletin_id: 802, stare_cod: 'ok', tronson_nr: 3, nr: 1, sufix: '', refacuta: false, remediere: 0, rezultat: 'acceptat', data_inspectie: '2026-04-11' },
      { buletin_id: 801, stare_cod: 'ok', tronson_nr: 3, nr: 99, sufix: '', refacuta: false, remediere: 0, rezultat: 'acceptat', data_inspectie: '2026-04-25' },
      { buletin_id: 801, stare_cod: 'necitit', tronson_nr: null, nr: null, sufix: '', refacuta: false, remediere: 0, rezultat: 'acceptat', data_inspectie: '2026-04-25' },
    ],
  },
  ...o,
})
const VALORI = ['serii', 'dimensiune', 'data', 'sudori', 'poanson', 'wps', 'ndt', 'vt', 'remedieri']

describe('tipGenerare — pozițiile care se pot genera', () => {
  const d = (denumire, tronson = 'T3') => ({ denumire_document: denumire, tronson })
  it('recunoaște tabelul de execuție și buletinul VT (cu / fără diacritice, majuscule)', () => {
    expect(tipGenerare(d('Tabel de execuție a sudurilor'))).toBe('tabel_sudura')
    expect(tipGenerare(d('TABELUL SUDURILOR EXECUTATE'))).toBe('tabel_sudura')
    expect(tipGenerare(d('Buletin de examinare vizuală a sudurilor'))).toBe('buletin_vt')
    expect(tipGenerare(d('Buletin VT suduri'))).toBe('buletin_vt')
  })
  it('nu confundă alte documente: centralizatorul NDT, sudorii, buletinele NDT, pozițiile generale / probele', () => {
    expect(tipGenerare(d('Tabel centralizator buletine NDT suduri'))).toBe(null)
    expect(tipGenerare(d('Tabel sudori autorizați'))).toBe(null)
    expect(tipGenerare(d('Buletin de examinare cu ultrasunete'))).toBe(null)
    expect(tipGenerare(d('Tabel de execuție a sudurilor', null))).toBe(null)
    expect(tipGenerare(d('Tabel de execuție a sudurilor', numeProba('etanșeitate')))).toBe(null)
    expect(tipGenerare(d('Lista WPS'))).toBe(null)
  })
})

describe('propuneTronson — eticheta poziției → tronsonul din Execuție (doar propunere)', () => {
  const L = [{ id: 1, cod: 'T1' }, { id: 3, cod: 'TR3' }, { id: 4, cod: 'T4 FOD' }]
  it('cod identic sau același număr pe exact un tronson', () => {
    expect(propuneTronson('T1', L).tronson.id).toBe(1)
    expect(propuneTronson('Tronson 3', L).tronson.id).toBe(3)
    expect(propuneTronson('T3', L).tronson.id).toBe(3)
    expect(propuneTronson('t4 fod', L).tronson.id).toBe(4)
  })
  it('fără număr / fără potrivire / ambiguu = null (alege omul)', () => {
    expect(propuneTronson('Mal drept', L).tronson).toBe(null)
    expect(propuneTronson('T9', L).tronson).toBe(null)
    expect(propuneTronson('T1', [...L, { id: 9, cod: 'TR1' }]).tronson.id).toBe(1)   // codul identic decide
    expect(propuneTronson('Tronson 1', [...L, { id: 9, cod: 'TR1' }]).tronson).toBe(null)   // același număr pe două tronsoane = ambiguu
    expect(propuneTronson('', L).tronson).toBe(null)
  })
})

describe('decizieCiorna — unde se poate pune ciorna', () => {
  const baza = { id: 55, carte_id: 2, sursa: 'upload', fisier_bucket: 'ctc-documente', referinta_id: null }
  it('poziție goală: da; peste propria ciornă: da, cu înlocuire', () => {
    expect(decizieCiorna({ ...baza, status: 'lipsa', fisier_path: null }, 2)).toEqual({ permis: true, inlocuieste: false })
    const c = { ...baza, status: 'incarcat', fisier_path: caleCiorna(2, 55, 'tabel_sudura', 'x1') }
    expect(esteCiornaGenerata(c, 2)).toBe(true)
    expect(decizieCiorna(c, 2)).toEqual({ permis: true, inlocuieste: true })
  })
  it('document încărcat de om, poziție verificată, N/A, altă sursă, ciorna altei poziții / cărți: nu', () => {
    expect(decizieCiorna({ ...baza, status: 'incarcat', fisier_path: 'carte-2/55_1_scan.pdf' }, 2).permis).toBe(false)
    expect(decizieCiorna({ ...baza, status: 'verificat', fisier_path: caleCiorna(2, 55, 'buletin_vt', 'x') }, 2).permis).toBe(false)
    expect(decizieCiorna({ ...baza, status: 'na', fisier_path: null }, 2).permis).toBe(false)
    expect(decizieCiorna({ ...baza, sursa: 'registru', referinta_id: 9, status: 'incarcat', fisier_path: null }, 2).permis).toBe(false)
    expect(decizieCiorna({ ...baza, status: 'incarcat', fisier_path: caleCiorna(2, 56, 'tabel_sudura', 'x') }, 2).permis).toBe(false)
    expect(decizieCiorna({ ...baza, status: 'incarcat', fisier_path: caleCiorna(3, 55, 'tabel_sudura', 'x') }, 2).permis).toBe(false)
    expect(decizieCiorna({ ...baza, status: 'incarcat', fisier_path: null }, 2).permis).toBe(false)
    expect(decizieCiorna(null, 2).permis).toBe(false)
  })
  it('numele fișierului spune că e ciornă; calea e în dosarul „generat” al cărții', () => {
    expect(numeCiorna('tabel_sudura', 'T3')).toBe('CIORNA_Tabel_executie_suduri_T3.pdf')
    expect(numeCiorna('buletin_vt', 'Mal stâng')).toBe('CIORNA_Buletin_examinare_vizuala_Mal_stang.pdf')
    expect(caleCiorna(2, 55, 'buletin_vt', 'u')).toBe('carte-2/generat/55_buletin_vt_u.pdf')
  })
})

describe('construiesteRanduri — din ERP în tabel, fără valori inventate', () => {
  it('rândurile au exact datele din ERP (CTC, Izometrie, arhiva NDT), în ordinea sudurilor; anulatele nu intră', () => {
    const r = construiesteRanduri(fixtura())
    expect(r.randuri.map(x => x.indicativ)).toEqual(['T3S1', 'T3S2', 'T3S10A'])
    expect(r.anulate).toBe(1)
    const [a, b, c] = r.randuri
    expect(a).toMatchObject({ serii: 'S-0001', dimensiune: 'Ø406,4 × g 7,9 mm', data: '10.04.2026', sudori: 'POPESCU ION', poanson: 'PI7', wps: 'WPS 12 rev. 1',
      ndt: 'PA-UT 403/25.04.2026: acceptat', vt: { rezultat: 'acceptat', buletin: '12/11.04.2026' }, remedieri: 'R (20.04.2026)' })
    // sudura de teren: seriile capetelor (amonte întâi), data din Izometrie; restul nu există în ERP → gol
    expect(b).toMatchObject({ serii: 'B-1 / B-2', dimensiune: null, data: '03.05.2026', sudori: null, poanson: null, wps: null, ndt: null, vt: null, remedieri: null })
    // fără execuție CTC: poansonul din celula schemei (date ERP), restul gol
    expect(c).toMatchObject({ serii: null, dimensiune: null, data: null, sudori: null, poanson: 'AB1', wps: null, ndt: null, vt: null, remedieri: null })
    expect(r.ndtFaraSudura).toBe(1)
    expect(r.ndtNecitite).toBe(1)
  })
  it('dimensiunea: corectura CTC înaintea textului din pachet; fără corectură = textul țevii legate, neschimbat', () => {
    const f = fixtura()
    f.executii[0] = { ...f.executii[0], diametru_ctc_mm: null, grosime_ctc_mm: null }
    expect(construiesteRanduri(f).randuri[0].dimensiune).toBe('Ø406,4x7,9')
  })
  it('surse necitite: celulele lor rămân goale (nu „0”, nu text), iar rezumatul spune „necitit” cu motivul', () => {
    const f = fixtura({ izo: { stare: 'fara_drept' }, ndt: { stare: 'eroare', mesaj: 'timeout' } })
    const r = construiesteRanduri(f)
    for (const x of r.randuri) { expect(x.serii).toBe(null); expect(x.ndt).toBe(null); expect(x.vt).toBe(null) }
    // dimensiunea corectată de CTC e dată CTC (rămâne); restul dimensiunilor veneau din Izometrie → goale
    expect(r.randuri.map(x => x.dimensiune)).toEqual(['Ø406,4 × g 7,9 mm', null, null])
    const z = rezumatLipsuri('tabel_sudura', r, f)
    const col = Object.fromEntries(z.coloane.map(c => [c.cheie, c]))
    expect(col.serii).toMatchObject({ goale: 3, total: 3, necitit: true })
    expect(col.serii.motiv).toContain('contul nu are drept de citire')
    expect(col.ndt.motiv).toContain('citirea a eșuat (timeout)')
    expect(col.vt).toMatchObject({ goale: 3, necitit: true })   // VT e coloană și în tabel
    expect(col.sudori).toMatchObject({ goale: 2, necitit: false, motiv: null })   // lipsă reală în ERP, nu necitit
    expect(col.data.goale).toBe(1)
  })
  it('fără niciun dat opțional: toate celulele de valori sunt null (nimic inventat)', () => {
    const f = fixtura({ executii: [], verificare: [], sudori: [], izo: { stare: 'ok', dosar: [], tevi: [], capete: [], bucati: [] }, ndt: { stare: 'ok', buletine: [], randuri: [] } })
    f.suduri = f.suduri.map(s => ({ ...s, data_sudura: null, poanson_brut: null }))
    const r = construiesteRanduri(f)
    expect(r.randuri.length).toBe(3)
    for (const x of r.randuri) for (const k of VALORI) expect(x[k]).toBe(null)
  })
  it('codul tronsonului fără număr: indicativul cu codul tronsonului, NDT nelegat și raportat ca atare', () => {
    const f = fixtura({ tronson: { id: 7, cod: 'FOD' } })
    const r = construiesteRanduri(f)
    expect(r.randuri[0].indicativ).toBe('FOD S1')
    expect(r.randuri.every(x => x.ndt === null && x.vt === null)).toBe(true)
    const z = rezumatLipsuri('tabel_sudura', r, f)
    expect(z.coloane.find(c => c.cheie === 'vt').motiv).toContain('numărul tronsonului nu se poate deduce')
  })
  it('rezultate VT contradictorii: rubrica rămâne goală și rezumatul o spune', () => {
    const f = fixtura()
    f.ndt.buletine.push({ id: 803, metoda: 'VT', numar: '13', data_buletin: '2026-04-11', stare: 'confirmat' })
    f.ndt.randuri.push({ buletin_id: 803, stare_cod: 'ok', tronson_nr: 3, nr: 1, sufix: '', refacuta: false, remediere: 0, rezultat: 'respins', data_inspectie: '2026-04-11' })
    const r = construiesteRanduri(f)
    expect(r.randuri[0].vt).toBe(null)
    // tabelul de execuție are coloana VT: conflictul se spune în rezumat, iar coloana apare cu celulele goale
    const zt = rezumatLipsuri('tabel_sudura', r, f)
    expect(zt.note.join(' ')).toContain('rezultate VT contradictorii')
    expect(zt.coloane.find(c => c.cheie === 'vt')).toMatchObject({ goale: 3, total: 3 })
  })
  it('rezultate NDT contradictorii: în tabel „de verificat”, iar rezumatul tabelului o spune', () => {
    const f = fixtura()
    f.ndt.buletine.push({ id: 804, metoda: 'PA-UT', numar: '404', data_buletin: '2026-04-25', stare: 'confirmat' })
    f.ndt.randuri.push({ buletin_id: 804, stare_cod: 'ok', tronson_nr: 3, nr: 1, sufix: '', refacuta: true, remediere: 1, rezultat: 'respins', data_inspectie: '2026-04-25' })
    const r = construiesteRanduri(f)
    expect(r.randuri[0].ndt).toBe('PA-UT: de verificat în arhiva NDT')
    expect(rezumatLipsuri('tabel_sudura', r, f).note.join(' ')).toContain('1 suduri au rezultate NDT contradictorii')
  })
  it('rezumatul numără anulatele și rândurile NDT fără sudură; tronson gol = document gol', () => {
    const f = fixtura()
    const z = rezumatLipsuri('tabel_sudura', construiesteRanduri(f), f)
    expect(z.total).toBe(3)
    expect(z.note.join(' ')).toContain('1 suduri anulate')
    expect(z.note.join(' ')).toContain('1 suduri din buletinele NDT')
    const g = fixtura({ suduri: [] })
    expect(rezumatLipsuri('tabel_sudura', construiesteRanduri(g), g).gol).toBe(true)
  })
  it('sudurile altui tronson (răspuns greșit) nu intră în document', () => {
    const f = fixtura()
    f.suduri.push({ sudura_id: 999, tronson_id: 8, nr: 5, sufix: '', stare_sudura: 'aprobata', data_sudura: null, poanson_brut: null })
    expect(construiesteRanduri(f).randuri.some(x => x.sudura_id === 999)).toBe(false)
  })
})

// ── Buletinul VT pe macheta CTC (29.12.2026). Fixtura e sintetică; așteptările sunt scrise de mână din ea (L25). ──
const TEVI_VT = [
  { id: 1, tip_rand: 'teava', sudura_cod: 'T3S10', dimensiune: '610X7.1' },
  { id: 2, tip_rand: 'separator', sudura_cod: null, dimensiune: null },
  { id: 3, tip_rand: 'teava', sudura_cod: ' T3S2 ', dimensiune: '610X7.1' },
  { id: 4, tip_rand: 'teava', sudura_cod: 'T3S3', dimensiune: '610X8' },                   // anulată în Izometrie
  { id: 5, tip_rand: 'curba', sudura_cod: 'T3S4', dimensiune: '610.00X8.00 15 grade' },    // eliminată prin tăiere
  { id: 6, tip_rand: 'teava', sudura_cod: 'T3S5', dimensiune: '610X7.1' },                 // VT respins
  { id: 7, tip_rand: 'teava', sudura_cod: 'T3S6R', dimensiune: '610X7.1' },                // respinsă, refăcută, apoi acceptată
  { id: 8, tip_rand: 'teava', sudura_cod: 'XYZ?', dimensiune: null },                      // cod nerecunoscut
  { id: 9, tip_rand: 'teava', sudura_cod: '', dimensiune: '610X7.1' },                     // rând fără cod de sudură
  { id: 10, tip_rand: 'teava', sudura_cod: 'T3S7', dimensiune: null },                     // rezultate VT contradictorii
]
const fixturaVt = (o = {}) => ({
  citit_la: 1, tronson: TR, tevi: TEVI_VT, izo: { stare: 'ok', dosar: [] },
  suduri: [
    { sudura_id: 1, tronson_id: 7, nr: 3, sufix: '', stare_sudura: 'anulata' },
    { sudura_id: 2, tronson_id: 7, nr: 2, sufix: '', stare_sudura: 'aprobata' },
    { sudura_id: 3, tronson_id: 7, nr: 99, sufix: '', stare_sudura: 'aprobata' },      // declarată, dar nu e în pachete
    { sudura_id: 4, tronson_id: 7, nr: 10, sufix: '', stare_sudura: 'anulata' },        // anulată, apoi redeclarată → vie
    { sudura_id: 5, tronson_id: 7, nr: 10, sufix: '', stare_sudura: 'declarata' },
  ],
  ndt: {
    stare: 'ok',
    buletine: [
      { id: 901, metoda: 'VT', numar: '1', data_buletin: '2026-04-10', stare: 'confirmat' },
      { id: 902, metoda: 'VT', numar: '2', data_buletin: '2026-04-20', stare: 'confirmat' },
      { id: 903, metoda: 'PA-UT', numar: '3', data_buletin: '2026-04-25', stare: 'confirmat' },
    ],
    randuri: [
      { buletin_id: 901, stare_cod: 'ok', tronson_nr: 3, nr: 5, sufix: '', refacuta: false, remediere: 0, rezultat: 'respins', data_inspectie: '2026-04-10' },
      { buletin_id: 901, stare_cod: 'ok', tronson_nr: 3, nr: 6, sufix: '', refacuta: false, remediere: 0, rezultat: 'respins', data_inspectie: '2026-04-10' },
      { buletin_id: 902, stare_cod: 'ok', tronson_nr: 3, nr: 6, sufix: '', refacuta: true, remediere: 1, rezultat: 'acceptat', data_inspectie: '2026-04-20' },
      { buletin_id: 901, stare_cod: 'ok', tronson_nr: 3, nr: 7, sufix: '', refacuta: false, remediere: 0, rezultat: 'acceptat', data_inspectie: '2026-04-10' },
      { buletin_id: 902, stare_cod: 'ok', tronson_nr: 3, nr: 7, sufix: '', refacuta: false, remediere: 0, rezultat: 'respins', data_inspectie: '2026-04-10' },
      { buletin_id: 901, stare_cod: 'ok', tronson_nr: 3, nr: 2, sufix: '', refacuta: false, remediere: 0, rezultat: 'acceptat', data_inspectie: '2026-04-10' },
      { buletin_id: 903, stare_cod: 'ok', tronson_nr: 3, nr: 10, sufix: '', refacuta: false, remediere: 0, rezultat: 'respins', data_inspectie: '2026-04-25' },   // NU e VT
    ],
    eliminate: [{ id: 1, tronson_id: 7, cheie: 'T3S4', activ: true }],
  },
  ...o,
})
const NORM = 'SR EN ISO 5817 nivel B'

describe('Buletin VT — rândurile din pachetele de lansare', () => {
  it('ordinea din pachet, codul exact ca în pachet; fără separatoare, anulate, eliminate; o sudură anulată și redeclarată rămâne', () => {
    const r = construiesteRanduriVt(fixturaVt())
    expect(r.randuri.map(x => x.cod)).toEqual(['T3S10', 'T3S2', 'T3S5', 'T3S6R', 'XYZ?', 'T3S7'])
    expect(r.anulate).toEqual(['T3S3'])
    expect(r.eliminate).toEqual(['T3S4'])
    expect(r.faraCod).toBe(1)
    expect(r.nerecunoscute).toEqual(['XYZ?'])
    expect(r.izoFaraPachet).toEqual(['T3S99'])
  })
  it('remedierea din schema izometrică se scrie după cod („R” / „R2”), fără să se dubleze și fără sudurile anulate; Izometria necitită = avertisment', () => {
    const suduri = [
      { sudura_id: 2, tronson_id: 7, nr: 2, sufix: '', stare_sudura: 'aprobata' }, { sudura_id: 5, tronson_id: 7, nr: 5, sufix: '', stare_sudura: 'aprobata' },
      { sudura_id: 6, tronson_id: 7, nr: 6, sufix: '', stare_sudura: 'aprobata' }, { sudura_id: 7, tronson_id: 7, nr: 7, sufix: '', stare_sudura: 'aprobata' },
      { sudura_id: 8, tronson_id: 7, nr: 7, sufix: '', stare_sudura: 'anulata' },
    ]
    const dosar = [{ sudura_id: 2, remediere: 1 }, { sudura_id: 5, remediere: 0 }, { sudura_id: 5, remediere: 2 }, { sudura_id: 6, remediere: 1 }, { sudura_id: 7, remediere: 0 }, { sudura_id: 8, remediere: 1 }]
    const r = construiesteRanduriVt(fixturaVt({ suduri, izo: { stare: 'ok', dosar } }))
    expect(r.randuri.map(x => x.cod)).toEqual(['T3S10', 'T3S2R', 'T3S3', 'T3S5R2', 'T3S6R', 'XYZ?', 'T3S7'])
    expect(r.remediate).toBe(2)
    expect(rezumatVt(r).alerte.some(x => x.includes('Remedierile'))).toBe(false)
    const n = construiesteRanduriVt(fixturaVt({ suduri, izo: { stare: 'eroare', mesaj: 'x' } }))
    expect(n.randuri.map(x => x.cod)).toContain('T3S2')
    expect(rezumatVt(n).alerte.some(x => x.includes('Remedierile'))).toBe(true)
  })
  it('sudura de îmbinare cu numărul altui tronson nu intră aici (altfel ar ieși în două buletine) și e anunțată în rezumat', () => {
    const r = construiesteRanduriVt(fixturaVt({ tevi: [...TEVI_VT, { id: 11, tip_rand: 'teava', sudura_cod: 'T4S1', dimensiune: '610X7.1' }] }))
    expect(r.altTronson).toEqual(['T4S1'])
    expect(r.randuri.map(x => x.cod)).toEqual(['T3S10', 'T3S2', 'T3S5', 'T3S6R', 'XYZ?', 'T3S7'])
    expect(r.nerecunoscute).toEqual(['XYZ?'])
    expect(rezumatVt(r).note.some(x => x.includes('altui tronson') && x.includes('T4S1'))).toBe(true)
    // fără astfel de rânduri: nicio notă
    expect(rezumatVt(construiesteRanduriVt(fixturaVt())).note.some(x => x.includes('altui tronson'))).toBe(false)
  })
  it('rezultatul VT curent pe sudură = regula modulului (cea mai recentă inspecție / remediere); alte metode nu contează; conflict = neclar', () => {
    const r = construiesteRanduriVt(fixturaVt())
    expect(r.randuri.map(x => [x.cod, x.vt])).toEqual([['T3S10', 'lipsa'], ['T3S2', 'acceptat'], ['T3S5', 'respins'], ['T3S6R', 'acceptat'], ['XYZ?', 'neclar'], ['T3S7', 'neclar']])
  })
  it('bifa OPRITĂ: coloanele 3–5 goale la toate sudurile', () => {
    const b = randuriBuletinVt(construiesteRanduriVt(fixturaVt()))
    expect(b.randuri.every(x => x.defecte === '' && x.normativ === '' && x.rezultat === '')).toBe(true)
    expect(b.admis).toBe(0)
    expect(randuriBuletinVt(construiesteRanduriVt(fixturaVt()), { admis: 'da', normativ: NORM }).admis).toBe(0)   // doar true bifează
  })
  it('bifa dată: „-” / normativ / „ADMIS”, dar NU pe „respins” și pe neclare (rămân goale și se listează)', () => {
    const b = randuriBuletinVt(construiesteRanduriVt(fixturaVt()), { admis: true, normativ: `  ${NORM} ` })
    expect(b.randuri.map(x => [x.cod, x.defecte, x.normativ, x.rezultat])).toEqual([
      ['T3S10', '-', NORM, 'ADMIS'], ['T3S2', '-', NORM, 'ADMIS'], ['T3S5', '', '', ''], ['T3S6R', '-', NORM, 'ADMIS'], ['XYZ?', '', '', ''], ['T3S7', '', '', ''],
    ])
    expect(b.respinse).toEqual(['T3S5'])
    expect(b.neclare).toEqual(['XYZ?', 'T3S7'])
    expect([b.admis, b.goale]).toEqual([3, 3])
    // fără normativ scris bifa nu completează nimic (și validarea ferestrei o spune)
    expect(randuriBuletinVt(construiesteRanduriVt(fixturaVt()), { admis: true, normativ: '  ' }).admis).toBe(0)
    expect(validareCampuriVt({ nr: '1', normativ: '' }, true)).toContain('normativul')
    expect(validareCampuriVt({ nr: ' ', normativ: NORM }, false)).toContain('numărul')
    expect(validareCampuriVt({ nr: '1', normativ: '' }, false)).toBe(null)
  })
  it('arhiva VT necitită (fără drept / eroare) sau parțială = bifa BLOCATĂ, cu motiv; nimic „ADMIS”', () => {
    for (const ndt of [{ stare: 'fara_drept' }, { stare: 'eroare', mesaj: 'timeout' }]) {
      const r = construiesteRanduriVt(fixturaVt({ ndt }))
      expect(r.randuri.every(x => x.vt === null)).toBe(true)
      const o = optiuneAdmisVt(r)
      expect(o.permisa).toBe(false)
      expect(o.motiv).toMatch(ndt.stare === 'eroare' ? /nu s-au putut citi \(timeout\)/ : /drept de citire/)
      expect(randuriBuletinVt(r, { admis: true, normativ: NORM }).admis).toBe(0)
    }
    // un rând dintr-un buletin VT confirmat cu codul necitit = date VT parțiale
    const f = fixturaVt()
    f.ndt.randuri.push({ buletin_id: 902, stare_cod: 'necitit', tronson_nr: null, nr: null, sufix: '', refacuta: false, remediere: 0, rezultat: 'respins', data_inspectie: '2026-04-20' })
    const r = construiesteRanduriVt(f)
    expect(optiuneAdmisVt(r)).toMatchObject({ permisa: false })
    expect(optiuneAdmisVt(r).motiv).toContain('parțiale')
    expect(randuriBuletinVt(r, { admis: true, normativ: NORM }).admis).toBe(0)
    // același lucru într-un buletin PA-UT nu atinge VT
    const g = fixturaVt()
    g.ndt.randuri.push({ buletin_id: 903, stare_cod: 'necitit', tronson_nr: null, nr: null, sufix: '', refacuta: false, remediere: 0, rezultat: 'respins', data_inspectie: '2026-04-25' })
    expect(optiuneAdmisVt(construiesteRanduriVt(g)).permisa).toBe(true)
  })
  it('generarea oprită când nu se pot verifica sudurile eliminate / tronsonul fără număr / documentul ar fi gol', () => {
    expect(blocajVt(construiesteRanduriVt(fixturaVt()), 'T3')).toBe(null)
    expect(blocajVt(construiesteRanduriVt(fixturaVt({ ndt: { stare: 'fara_drept' } })), 'T3')).toContain('sudurilor eliminate')
    expect(blocajVt(construiesteRanduriVt(fixturaVt({ ndt: { ...fixturaVt().ndt, eliminate: [{ id: 2, cheie: '???', activ: true }] } })), 'T3')).toContain('codul nerecunoscut')
    const fod = fixturaVt({ tronson: { id: 7, cod: 'FOD' } })
    expect(blocajVt(construiesteRanduriVt(fod), 'FOD')).toContain('Numărul tronsonului')
    expect(blocajVt(construiesteRanduriVt(fixturaVt({ tevi: [] })), 'T3')).toContain('documentul ar fi gol')
  })
  it('rezumatul: câte suduri, ce nu intră, câte „ADMIS” și câte goale, lista celor respinse', () => {
    const r = construiesteRanduriVt(fixturaVt())
    const z0 = rezumatVt(r)
    expect([z0.total, z0.anulate, z0.eliminate, z0.admis, z0.goale]).toEqual([6, 1, 1, 0, 6])
    expect(z0.completare).toContain('rămân goale la toate cele 6 suduri')
    expect(z0.alerte.join(' ')).toContain('„respins”: rubrica rămâne goală — T3S5')
    const z = rezumatVt(r, { admis: true, normativ: NORM })
    expect(z.completare).toBe('3 suduri vor avea „ADMIS”, 3 rămân cu rubricile goale.')
    const note = z.note.join(' ')
    for (const t of ['anulate în Izometrie nu intră: T3S3', 'eliminate prin tăiere nu intră: T3S4', 'nu apar în pachetele de lansare', 'T3S99', 'XYZ?']) expect(note).toContain(t)
  })
})

describe('Buletin VT — „Produsul” propus și câmpurile ținute minte', () => {
  it('dimensiunea dominantă din pachete + tronsonul; egalitate / fără date = gol cu motiv (nimic inventat)', () => {
    expect(propuneProdusVt(TEVI_VT, 'T3')).toEqual({ text: 'Conductă Ø610 x 7,1 mm, tronson T3', motiv: null })
    const egal = propuneProdusVt([{ dimensiune: '610X7.1' }, { dimensiune: '610X8' }], 'T3')
    expect(egal.text).toBe(null)
    expect(egal.motiv).toContain('dominantă')
    expect(propuneProdusVt([{ dimensiune: null }, { tip_rand: 'separator', dimensiune: '610X8' }], 'T3').text).toBe(null)
  })
  it('memoria: pe utilizator + poziție + tronson, fără bifă, tolerantă la erori', () => {
    const m = new Map()
    const st = { getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, v) }
    const k = cheieMemorieVt('u1', 55, 7)
    expect(k).not.toBe(cheieMemorieVt('u2', 55, 7))
    expect(k).not.toBe(cheieMemorieVt('u1', 56, 7))
    expect(k).not.toBe(cheieMemorieVt('u1', 55, 8))
    expect(cheieMemorieVt(null, 55, 7)).toBe(null)
    expect(scrieMemorieVt(st, k, { nr: '4', produs: 'P', sefSantier: 'Nume Test', normativ: NORM, admis: true })).toBe(true)
    expect(JSON.parse(m.get(k))).not.toHaveProperty('admis')
    expect(citesteMemorieVt(st, k)).toMatchObject({ nr: '4', produs: 'P', sefSantier: 'Nume Test', normativ: NORM, pozitie: '' })
    m.set(k, '{stricat')
    expect(citesteMemorieVt(st, k)).toEqual({})
    const rau = { getItem: () => { throw new Error('SecurityError') }, setItem: () => { throw new Error('QuotaExceeded') } }
    expect(citesteMemorieVt(rau, k)).toEqual({})
    expect(scrieMemorieVt(rau, k, { nr: '1' })).toBe(false)
    expect(citesteMemorieVt(null, k)).toEqual({})
    expect(dateDocumentVt({ nr: ' 3 ', produs: '', sefSantier: '  A  B ' })).toEqual({ nr: '3', produs: null, pozitie: null, proiectMontaj: null, schemaPag: null, sefSantier: 'A B', examinatorVt: null })
  })
})

describe('antetul și data situației', () => {
  it('antetul ia doar ce e pe carte; lipsurile rămân null', () => {
    expect(antetDocument({ beneficiar_nume: 'SNTGN', denumire_obiectiv: 'Conductă X', numar_contract: '30/2025', data_contract: '2025-03-14', localitate: null, judet: 'PH' }, TR))
      .toEqual({ beneficiar: 'SNTGN', obiectiv: 'Conductă X', contract: '30/2025 / 14.03.2025', amplasament: 'PH', tronson: 'T3' })
    expect(antetDocument({ denumire_obiectiv: 'O' }, { cod: 'T1' })).toEqual({ beneficiar: null, obiectiv: 'O', contract: null, amplasament: null, tronson: 'T1' })
  })
  it('data situației e ziua din București (22:30 UTC pe 07.12 = 08.12 la București)', () => {
    expect(dataSituatie(Date.UTC(2026, 11, 7, 22, 30))).toBe('08.12.2026')
    expect(dataSituatie(Date.UTC(2026, 6, 31, 20, 59))).toBe('31.07.2026')
  })
})
