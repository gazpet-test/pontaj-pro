// Normalizatorul v3.1 (20270125a, răspunsul CTC + decizia proprietarului 01.12.2026): „TD<n>” = traversare de drum. În datele Lot 1, pe T10,
// „GAZPET TR10 TD14 SW1”…„SW10” (buletinele 442 / 443) sunt ALTE suduri decât „TR10 SW1”…„SW10” de pe traseu (buletinele 395 / 396) → traversarea intră
// în sufixul cheii, după serie, ca „@TD<n>” (T10S1#SW@TD14 ≠ T10S1#SW). Aici: fiecare CONSUMATOR al cheii din ecran / export / import / coordonate /
// inventar ține cele două suduri separat, cheia canonică se citește înapoi, afișarea pentru om („T10 TD14 SW1”, „T7 SR20”). Valorile așteptate sunt
// scrise de mână din decizie (L25); paritatea completă SQL / Python / JS e în scripts/pglite/test_ndt_import_cod_local.mjs. Coduri inventate pe
// tiparul celor reale (fără date personale).
import { describe, it, expect } from 'vitest'
import { normalizeazaRandBuletin, afisareCodSudura, starePeSudura, stareMetoda, coloaneCentralizator, verificaExport } from './lib/izoNdt.js'
import { randArhivaPentruStare, cheieDinServer, codDinCheie, calculeazaVerificari, valideazaEliminare } from './izoBuletineNdtLogica.js'
import { randuriPentruStare } from './lib/izoExportIzo.js'
import { previzualizeazaLocal } from './lib/izoImportSuduriDosar.js'
import { parseazaCoordonate, lantSuduri, etichetaSudura } from './lib/izoCoordonate.js'
import { construiesteRanduriInventar } from './exportInventarXlsx.js'

const NR = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]

describe('normalizarea v3.1 în ecran (replica JS a lui fn_sud_cod_normalizeaza)', () => {
  it('cazurile reale T10: „TR10 TD14 SW1…SW10” ≠ „TR10 SW1…SW10” (zece chei distincte de fiecare parte)', () => {
    const td = NR.map(i => normalizeazaRandBuletin(`GAZPET TR10 TD14 SW${i}`, 'T10'))
    const traseu = NR.map(i => normalizeazaRandBuletin(`GAZPET TR10 SW${i}`, 'T10'))
    expect(td.map(n => [n.stare, n.cod, n.cheie, n.nr, n.sufix, n.serie, n.localizare])).toEqual(NR.map(i => ['ok', `T10S${i}#SW@TD14`, `10|${i}|#SW@TD14`, i, '#SW@TD14', 'SW', 'TD14']))
    expect(traseu.map(n => [n.stare, n.cod, n.localizare])).toEqual(NR.map(i => ['ok', `T10S${i}#SW`, null]))
    expect(new Set([...td, ...traseu].map(n => n.cheie)).size).toBe(20)
  })
  it('formele: spații / lipit / scurt, seria S, „S”+SR, litera după număr, zerourile din față; cheia canonică se citește înapoi', () => {
    for (const [c, cod] of [['TR10 TD14 SW1', 'T10S1#SW@TD14'], ['T10TD14SW1', 'T10S1#SW@TD14'], ['TR 10 - TD 14 - SW 1', 'T10S1#SW@TD14'], ['TD14 SW1', 'T10S1#SW@TD14'],
      ['TD10SW5', 'T10S5#SW@TD10'], ['TR10 TD14 S5', 'T10S5@TD14'], ['TD14 S5', 'T10S5@TD14'], ['TR10 TD14 SSR20', 'T10S20#SR@TD14'], ['TR10 TD14 SW1A', 'T10S1#SW@TD14A'],
      ['TR10 TD014 SW1', 'T10S1#SW@TD14'], ['T10S1#SW@TD14', 'T10S1#SW@TD14'], ['T10S5@TD14', 'T10S5@TD14'], ['S1#SW@TD14', 'T10S1#SW@TD14'], ['T10S1#SW@TD14A', 'T10S1#SW@TD14A']]) {
      const n = normalizeazaRandBuletin(c, 10)
      expect([c, n.stare, n.cod]).toEqual([c, 'ok', cod])
      const b = normalizeazaRandBuletin(n.cod, 10)
      expect([c, b.stare, b.cod, b.cheie, b.remediere, b.localizare]).toEqual([c, 'ok', n.cod, n.cheie, 0, n.localizare])
    }
  })
  it('remedierile rămân în afara cheii; BIS / NOU înlocuiesc sudura tăiată DE PE TRAVERSARE', () => {
    const r2 = normalizeazaRandBuletin('TR10 TD14 SW1R2', 10)
    expect([r2.cod, r2.refacuta, r2.remediere]).toEqual(['T10S1#SW@TD14', true, 2])
    expect(normalizeazaRandBuletin('TR10 TD14 SW1R', 10).remediere).toBe(1)
    const b = normalizeazaRandBuletin('TR10 TD14 SW1BISR2', 10)
    expect([b.cod, b.inlocuieste, b.remediere]).toEqual(['T10S1#SW@TD14BIS', 'T10S1#SW@TD14', 2])
    expect(normalizeazaRandBuletin('TR10 TD14 S5NOU', 10).inlocuieste).toBe('T10S5@TD14')
  })
  it('ce nu e clar = nepotrivit cu motiv explicit (nu se ghicește)', () => {
    for (const [c, motiv] of [['TR10 TD SW1', 'td_fara_numar'], ['TR10 TD0 SW1', 'td_numar'], ['TR10 TD1234 SW1', 'td_numar'], ['TR10 TD14.5 SW1', 'td_numar'],
      ['TR10 SW1 TD14', 'td_format'], ['TR10 TD14', 'td_format'], ['TR10 TD14 SW1RR', 'remediere_ambigua'], ['TR10 TD14 SW1R1', 'remediere_ambigua'],
      ['T10S1#SW@', 'localizare_ambigua'], ['T10S1@SW', 'localizare_ambigua'], ['TR11 TD14 SW1', 'alt_tronson']]) {
      const n = normalizeazaRandBuletin(c, 10)
      expect([c, n.stare, n.motiv, n.cheie]).toEqual([c, 'nepotrivit', motiv, null])
    }
    expect(normalizeazaRandBuletin('TR11 TD14 SW1', 10).sufix).toBe('#SW@TD14')
  })
  it('afișarea pentru om: „T10 TD14 SW1”, „T10 TD14 S5”, „T7 SR20” (niciodată „SSR20”); se recitește în aceeași cheie', () => {
    expect(afisareCodSudura('T10S1#SW@TD14')).toBe('T10 TD14 SW1')
    expect(afisareCodSudura('T10S1#SW@TD14A')).toBe('T10 TD14 SW1A')
    expect(afisareCodSudura('T10S5@TD14')).toBe('T10 TD14 S5')
    expect(afisareCodSudura('10|1|#SW@TD14')).toBe('T10 TD14 SW1')
    expect(afisareCodSudura('T10S1#SW')).toBe('T10 SW1')
    expect(afisareCodSudura('T7S20#SR')).toBe('T7 SR20')
    expect(afisareCodSudura(normalizeazaRandBuletin('T7SSR20', 7).cod)).toBe('T7 SR20')
    expect(afisareCodSudura('T10S1')).toBe('T10S1')
    for (const k of ['T10S1#SW@TD14', 'T10S1#SW@TD14A', 'T10S5@TD14', 'T10S1#SW@TD14BIS', 'T7S20#SR']) {
      expect(normalizeazaRandBuletin(afisareCodSudura(k), Number(k.slice(1, k.indexOf('S')))).cod).toBe(k)
    }
    expect(cheieDinServer('T10S1#SW@TD14')).toBe('10|1|#SW@TD14')
    expect(cheieDinServer('T10S5@TD14A')).toBe('10|5|@TD14A')
    expect(cheieDinServer('T10S5@TD0')).toBe(null)
    expect(codDinCheie('10|1|#SW@TD14')).toBe('T10 TD14 SW1')
  })
})

describe('consumatorii cheii: SW1 de pe TD14 nu se amestecă cu SW1 de pe traseu', () => {
  // rândurile serverului (sud_buletin_randuri: tronson_nr / nr / sufix): buletinul de traseu (395) respinge SW1, cel al traversării (442) o acceptă
  const b395 = { id: 395, metoda: 'PA-UT', numar: '395', data_buletin: '2026-10-06', stare: 'confirmat', fisier_path: 'a.pdf' }
  const b442 = { id: 442, metoda: 'PA-UT', numar: '442', data_buletin: '2026-10-07', stare: 'confirmat', fisier_path: 'b.pdf' }
  const traseu = { buletin_id: 395, stare_cod: 'ok', tronson_nr: 10, nr: 1, sufix: '#SW', refacuta: false, remediere: 0, rezultat: 'respins', data_inspectie: '2026-10-05' }
  const td14 = { buletin_id: 442, stare_cod: 'ok', tronson_nr: 10, nr: 1, sufix: '#SW@TD14', refacuta: false, remediere: 0, rezultat: 'acceptat', data_inspectie: '2026-10-06' }

  it('ecranul NDT (randArhivaPentruStare → starePeSudura): „admis” pe TD14 SW1 nu acceptă SW1 de pe traseu', () => {
    const s = starePeSudura([randArhivaPentruStare(traseu, b395), randArhivaPentruStare(td14, b442)])
    expect(Object.keys(s.suduri).sort()).toEqual(['10|1|#SW', '10|1|#SW@TD14'])
    expect(stareMetoda(s, '10|1|#SW', 'PA-UT').stare).toBe('respins_fara_refacere')
    expect(stareMetoda(s, '10|1|#SW@TD14', 'PA-UT').stare).toBe('acceptat')
    expect(s.ignorate).toEqual([])
  })
  it('exportul IZO (randuriPentruStare → centralizator): fiecare rând de pachet își vede buletinul lui', () => {
    const { randuri, nepotrivite } = randuriPentruStare([b395, b442], [traseu, td14])
    expect(nepotrivite).toEqual([])
    const s = starePeSudura(randuri)
    expect(coloaneCentralizator({ tip_rand: 'teava', sudura_cod: 'GAZPET TR10 TD14 SW1' }, s, 10).pa_ut).toBe('442/07.10.2026')
    expect(coloaneCentralizator({ tip_rand: 'teava', sudura_cod: 'GAZPET TR10 SW1' }, s, 10).pa_ut).toBe('395/06.10.2026')
  })
  it('sudurile eliminate: marcajul pe T10S1#SW@TD14 scoate doar sudura traversării; cheile cu „@TD” sunt valide', () => {
    const stare = starePeSudura([randArhivaPentruStare({ ...traseu, rezultat: 'acceptat' }, b395), randArhivaPentruStare(td14, b442)])
    const pachet = { km_start_m: 0, total_lungime_m: 23, tronson_cod: 'T10' }
    const randuri = [{ poz_in_pachet: 1, tip_rand: 'teava', serie_unica: 'X-1', tip: 'TEAVA', dimensiune: 'DN 100x5', sarja: 'SJ1', lungime_m: 11.5, sudura_cod: 'T10SW1' },
      { poz_in_pachet: 2, tip_rand: 'teava', serie_unica: 'X-2', tip: 'TEAVA', dimensiune: 'DN 100x5', sarja: 'SJ1', lungime_m: 11.5, sudura_cod: 'TR10 TD14 SW1' }]
    const r = verificaExport({ pachet, randuri, stare, metodeObligatorii: ['PA-UT'], eliminate: ['T10S1#SW@TD14', '10|2|@TD14', 'T10S20#SR@TD14'] })
    expect(r.blocaje.filter(b => b.cod === 'eliminata_invalida')).toEqual([])
    expect(r.blocaje.filter(b => b.cod === 'sudura_dublata')).toEqual([])
    expect(r.avertismente.filter(a => a.cod === 'sudura_eliminata').map(a => a.rand)).toEqual([2])
    // o cheie „@TD” cu R final rămâne refacere (invalidă ca eliminare)
    expect(verificaExport({ pachet, randuri, stare, metodeObligatorii: [], eliminate: ['T10S1#SW@TD14R'] }).blocaje.map(b => b.cod)).toContain('eliminata_invalida')
  })
  it('verificările de confirmare: TD14 SW1 și SW1 în același buletin NU sunt „dublate”; mesajele arată „T10 TD14 SW1”', () => {
    const v = calculeazaVerificari({
      randuri: [{ cod_raw: 'GAZPET TR10 SW1', rezultat: 'acceptat', data_inspectie: '2026-10-05' }, { cod_raw: 'GAZPET TR10 TD14 SW1', rezultat: 'acceptat', data_inspectie: '2026-10-05' }],
      buletin: { id: 9, metoda: 'PA-UT', numar: '1', data_buletin: '2026-10-06' }, tronsonCod: 'T10', coduriPachete: new Set(['10|1|#SW']), eliminate: ['T10S1#SW@TD14'], arhiva: [],
    })
    expect(v.probleme.filter(p => p.cod === 'cod_dublat')).toEqual([])
    expect(v.probleme.filter(p => p.cod === 'cod_lipsa_pachet').map(p => p.mesaj)).toEqual(['Sudura T10 TD14 SW1 nu există în pachetele tronsonului.'])
    expect(v.probleme.filter(p => p.cod === 'sudura_eliminata').map(p => p.index)).toEqual([1])
  })
  it('formularul de eliminare acceptă TD14 SW1 (cheia canonică trimisă serverului) și refuză remedierea / TD fără număr', () => {
    const e = valideazaEliminare({ cod: 'TR10 TD14 SW1', motiv: 'cupon', inlocuitaDe: 'TR10 TD14 SW1BIS' }, 'T10')
    expect([e.ok, e.valori.cod]).toEqual([true, 'T10S1#SW@TD14'])
    expect(valideazaEliminare({ cod: 'TR10 TD14 SW1R', motiv: 'cupon' }, 'T10').ok).toBe(false)
    expect(valideazaEliminare({ cod: 'TR10 TD SW1', motiv: 'cupon' }, 'T10').ok).toBe(false)
  })
  it('importul din dosar (previzualizarea locală S1): TD14 SW1…SW3 și SW1…SW3 = șase suduri; TD fără număr = necitit', () => {
    const rand = (r, indicativ) => ({ rand: r, indicativ, serie: `SER${r}`, sarja: 'SJ', lungime_m: 12, poanson: 'P', km_m: null, data_sudura: null })
    const p = previzualizeazaLocal({ necunoscuta: false, probleme: [], sarite: [], tronson_text: 'T10',
      randuri: [rand(1, 'T10SW1'), rand(2, 'T10SW2'), rand(3, 'T10SW3'), rand(4, 'TR10 TD14 SW1'), rand(5, 'TR10 TD14 SW2'), rand(6, 'TR10 TD14 SW3'), rand(7, 'TR10 TD14 SW1BIS')] },
    { tronsonCod: 'T10' })
    expect(p.blocante).toEqual([])
    expect(p.randuri.map(x => `${x.stare}:${x.cheie}:${x.sufix}`)).toEqual(['ok:T10S1#SW:#SW', 'ok:T10S2#SW:#SW', 'ok:T10S3#SW:#SW',
      'ok:T10S1#SW@TD14:#SW@TD14', 'ok:T10S2#SW@TD14:#SW@TD14', 'ok:T10S3#SW@TD14:#SW@TD14', 'ok:T10S1#SW@TD14BIS:#SW@TD14BIS'])
    expect(p.avertismente.find(a => a.cod === 'inlocuieste').detaliu).toMatch(/T10 TD14 SW1BIS înlocuiește sudura tăiată T10 TD14 SW1/)
    const r2 = previzualizeazaLocal({ necunoscuta: false, probleme: [], sarite: [], tronson_text: 'T10', randuri: [rand(1, 'TR10 TD14 SW1R2'), rand(2, 'TR10 TD SW5')] }, { tronsonCod: 'T10' })
    expect(r2.randuri.map(x => `${x.stare}:${x.sufix}`)).toEqual(['remediere:#SW@TD14R2', 'necitit:'])
    expect(r2.blocante).toEqual([{ cod: 'indicativ_necitit', rand: 2, detaliu: 'TR10 TD SW5 (td_fara_numar)' }])
    // aceeași sudură a traversării de două ori = dublură reală
    const dub = previzualizeazaLocal({ necunoscuta: false, probleme: [], sarite: [], tronson_text: 'T10', randuri: [rand(1, 'TR10 TD14 SW1'), rand(2, 'T10S1#SW@TD14')] }, { tronsonCod: 'T10' })
    expect(dub.blocante.map(b => b.cod)).toEqual(['indicativ_dublat'])
  })
})

describe('coordonatele și inventarul pe v3.1: sudura traversării și sudura traseului rămân separate', () => {
  const linii = ['GAZPET TR10 SW1 584100 412300 120', 'TR10 TD14 SW1 584200 412300 121', 'T10S2#SW@TD14 584201 412300 121', 'TR10 TD0 SW3 584202 412300 121',
    'TR10 TD14 S5 584203 412300 121']
  it('fișierul de coordonate: „TR10 TD14 SW1” (cu spații) = cheia traversării, ≠ SW1 de pe traseu; TD0 refuzat cu motiv', () => {
    const r = parseazaCoordonate(linii.join('\n'), 'T10')
    expect(r.map(x => [x.linie, x.stare, x.cheie, x.canon, x.motiv])).toEqual([
      [1, 'ok', '10|1|#SW', 'T10S1#SW', null],
      [2, 'ok', '10|1|#SW@TD14', 'T10S1#SW@TD14', null],
      [3, 'ok', '10|2|#SW@TD14', 'T10S2#SW@TD14', null],
      [4, 'ilizibil', null, null, 'campuri_6'],
      [5, 'ok', '10|5|@TD14', 'T10S5@TD14', null],
    ])
    expect(r[1].codRaw).toBe('TR10 TD14 SW1')
  })
  const rand = (poz, sud, serie, lung) => ({ poz_in_pachet: poz, tip_rand: 'teava', serie_unica: serie, sarja: 'SJ-' + serie, dimensiune: '610X7.1', lungime_m: lung, sudura_cod: sud, poz_km_m: null })
  const traseu = { id: 1, cod_document_full: 'DOC-TRASEU', revizie: 0, km_start_m: 0, tronson: 'T10',
    tevi: [rand(1, 'GAZPET TR10 SW1', 'E1', 12), rand(2, 'GAZPET TR10 SW2', 'E2', 11)] }
  const subtraversare = { id: 2, cod_document_full: 'DOC-TD14', revizie: 0, km_start_m: 500, tronson: 'T10',
    tevi: [rand(1, 'GAZPET TR10 TD14 SW1', 'F1', 6), rand(2, 'GAZPET TR10 TD14 SW2', 'F2', 6), rand(3, 'TR10 TD SW3', 'F3', 6)] }
  it('lanțul: SW1 / SW2 de pe traseu și de pe TD14 sunt patru suduri (fără „dublată în pachete”); eticheta „T10 TD14 SW1”; TD fără număr = cod nevalid', () => {
    const l = lantSuduri([traseu, subtraversare])
    expect(l.suduri.map(s => [s.cheie, s.nrSudura])).toEqual([['10|1|#SW', 'T10 SW1'], ['10|2|#SW', 'T10 SW2'], ['10|1|#SW@TD14', 'T10 TD14 SW1'], ['10|2|#SW@TD14', 'T10 TD14 SW2']])
    expect(l.conflicte).toEqual([])
    expect(l.probleme).toEqual([expect.objectContaining({ motiv: 'cod_sudura_nevalid', cod: 'TR10 TD SW3', detaliu: 'td_fara_numar' })])
    expect(lantSuduri([subtraversare], { prefixSudura: 'TR' }).suduri[0].nrSudura).toBe('TR10 TD14 SW1')
    expect(etichetaSudura({ tronson: 10, nr: 5, sufix: '@TD14A', serie: 'S', localizare: 'TD14' })).toBe('T10 TD14 S5A')
    expect(etichetaSudura({ tronson: 7, nr: 20, sufix: '#SR', serie: 'SR' })).toBe('T7 SR20')
  })
  it('inventarul: coordonatele merg fiecare la sudura ei; eliminarea sudurii de pe TD14 nu scoate sudura traseului; eticheta în Excel „T10 TD14 SW1”', () => {
    const coordonate = parseazaCoordonate(linii.slice(0, 2).join('\n'), 'T10').filter(c => c.stare === 'ok')
    const inv = construiesteRanduriInventar({ pachete: [traseu, subtraversare], coordonate })
    expect(inv.randuri.map(r => [r.cheie, r.nrSudura, r.x])).toEqual([['10|1|#SW', 'T10 SW1', 584100], ['10|1|#SW@TD14', 'T10 TD14 SW1', 584200]])
    const fara = construiesteRanduriInventar({ pachete: [traseu, subtraversare], coordonate, eliminate: ['10|1|#SW@TD14'] })
    expect(fara.randuri.map(r => r.nrSudura)).toEqual(['T10 SW1'])
    expect(fara.lipsuri.filter(x => x.motiv === 'sudura_eliminata').map(x => x.nrSudura)).toEqual(['T10 TD14 SW1'])
  })
  it('SR: eticheta din lanț / inventar e „T7 SR20” pentru codul scris „T7SSR20” (forma canonică SR)', () => {
    const p = { id: 3, cod_document_full: 'DOC-SR', revizie: 0, km_start_m: 0, tronson: 'T7', tevi: [rand(1, 'T7SSR20', 'G1', 5), rand(2, 'T7SR21', 'G2', 5)] }
    expect(lantSuduri([p]).suduri.map(s => [s.cheie, s.nrSudura])).toEqual([['7|20|#SR', 'T7 SR20'], ['7|21|#SR', 'T7 SR21']])
  })
})
