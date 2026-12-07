// Teste pentru logica pură a generatoarelor „Tabel de execuție a sudurilor” / „Buletin VT” (ctcGenerareSudura.js).
// Așteptările sunt scrise de mână din fixtura de mai jos (sursă independentă de cod, L25): ce e în ERP apare, ce nu e rămâne GOL (null), nimic inventat;
// sursele necitite (fără drept / eroare) se raportează ca „necitit”, nu ca lipsă; anulatele / rândurile NDT fără sudură se numără (L12).
import { describe, it, expect } from 'vitest'
import {
  tipGenerare, propuneTronson, decizieCiorna, esteCiornaGenerata, caleCiorna, numeCiorna, construiesteRanduri, rezumatLipsuri, antetDocument, dataSituatie,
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
    const z = rezumatLipsuri('buletin_vt', r, f)
    expect(z.coloane.find(c => c.cheie === 'vt').motiv).toContain('numărul tronsonului nu se poate deduce')
  })
  it('rezultate VT contradictorii: rubrica rămâne goală și rezumatul o spune', () => {
    const f = fixtura()
    f.ndt.buletine.push({ id: 803, metoda: 'VT', numar: '13', data_buletin: '2026-04-11', stare: 'confirmat' })
    f.ndt.randuri.push({ buletin_id: 803, stare_cod: 'ok', tronson_nr: 3, nr: 1, sufix: '', refacuta: false, remediere: 0, rezultat: 'respins', data_inspectie: '2026-04-11' })
    const r = construiesteRanduri(f)
    expect(r.randuri[0].vt).toBe(null)
    expect(rezumatLipsuri('buletin_vt', r, f).note.join(' ')).toContain('rezultate VT contradictorii')
    // tabelul de execuție are și el coloana VT: conflictul se spune și acolo, iar coloana apare în rezumat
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
