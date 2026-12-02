// Normalizatorul v3 (20270124a, decizia proprietarului 01.12.2026): seriile SA / SW / SR intră în sufixul cheii ca „#S?” (T10SA1 → T10S1#SA),
// BIS / NOU = sudură nouă care o înlocuiește pe cea tăiată. Aici: fiecare CONSUMATOR al cheii din ecran / export / import ține SA1 separat de S1
// (nimic nu se amestecă), cheia canonică se citește înapoi, afișarea pentru om. Valorile așteptate sunt scrise de mână din decizie (L25);
// paritatea completă SQL / Python / JS e în scripts/pglite/test_ndt_import_cod_local.mjs + src/izoNdtImportDosar.test.js. Coduri inventate.
import { describe, it, expect } from 'vitest'
import { normalizeazaRandBuletin, afisareCodSudura, starePeSudura, stareMetoda, coloaneCentralizator, verificaExport } from './lib/izoNdt.js'
import { randArhivaPentruStare, cheieDinServer, codDinCheie, calculeazaVerificari, valideazaEliminare } from './izoBuletineNdtLogica.js'
import { randuriPentruStare } from './lib/izoExportIzo.js'
import { previzualizeazaLocal } from './lib/izoImportSuduriDosar.js'
import { parseazaCoordonate, lantSuduri, etichetaSudura } from './lib/izoCoordonate.js'
import { construiesteRanduriInventar } from './exportInventarXlsx.js'

describe('normalizarea v3 în ecran (replica JS a lui fn_sud_cod_normalizeaza)', () => {
  it('SA1 / SW1 / SR20 au cheia lor, distinctă de S1 / S20', () => {
    const sa = normalizeazaRandBuletin('T10SA1', 'T10'), s = normalizeazaRandBuletin('T10S1', 'T10')
    expect([sa.stare, sa.cod, sa.cheie, sa.nr, sa.sufix, sa.serie, sa.inlocuieste]).toEqual(['ok', 'T10S1#SA', '10|1|#SA', 1, '#SA', 'SA', null])
    expect(s.serie).toBe('S')
    expect(sa.cheie).not.toBe(s.cheie)
    expect(normalizeazaRandBuletin('T10SW1', 10).cod).toBe('T10S1#SW')
    expect(normalizeazaRandBuletin('T7SSR20', 7).cod).toBe('T7S20#SR')
    expect(normalizeazaRandBuletin('GAZPET TR10 SA 6', 10).cod).toBe('T10S6#SA')
    expect(normalizeazaRandBuletin('SA1', 'TR10').cod).toBe('T10S1#SA')
  })
  it('cheia canonică se citește înapoi identic; remedierile rămân în afara cheii; combinațiile documentate', () => {
    expect(normalizeazaRandBuletin('T10S1#SA', 10).cod).toBe('T10S1#SA')
    const r2 = normalizeazaRandBuletin('T10SA1R2', 10)
    expect([r2.cod, r2.refacuta, r2.remediere]).toEqual(['T10S1#SA', true, 2])
    expect(normalizeazaRandBuletin('T7SSR20R', 7).remediere).toBe(1)
    expect(normalizeazaRandBuletin('T7SSR20R', 7).cod).toBe('T7S20#SR')
    expect(normalizeazaRandBuletin('T10SA1A', 10).cod).toBe('T10S1#SAA')
    expect([normalizeazaRandBuletin('T10SA1AR3', 10).cod, normalizeazaRandBuletin('T10SA1AR3', 10).remediere]).toEqual(['T10S1#SAA', 3])
  })
  it('BIS / NOU: sudură nouă, cu cheia sudurii tăiate în „inlocuieste”', () => {
    const b = normalizeazaRandBuletin('GAZPET TR3 S191BIS', 3)
    expect([b.cod, b.sufix, b.inlocuieste, b.refacuta]).toEqual(['T3S191BIS', 'BIS', 'T3S191', false])
    expect(normalizeazaRandBuletin('TR9 S210NOU', 9).inlocuieste).toBe('T9S210')
    expect([normalizeazaRandBuletin('S191BISR2', 3).cod, normalizeazaRandBuletin('S191BISR2', 3).remediere]).toEqual(['T3S191BIS', 2])
    expect(normalizeazaRandBuletin('T10SA1BIS', 10).inlocuieste).toBe('T10S1#SA')
  })
  it('ce nu e clar = nepotrivit cu motiv explicit (nu se ghicește)', () => {
    // (v3.1, 20270125a: „TD…” nu mai e refuzat în bloc — traversarea de drum are cheia ei, src/izoCodSudurav31.test.js; aici TD fără număr)
    for (const [c, motiv] of [['TD SW5', 'td_fara_numar'], ['T10SA1#SA', 'serie_ambigua'], ['T10S1 #SA', 'serie_ambigua'], ['T10SA1R1', 'remediere_ambigua'],
      ['T10 S A1', 'format'], ['T3S191/BIS', 'format'], ['T11SA1', 'alt_tronson']]) {
      const n = normalizeazaRandBuletin(c, 10)
      expect([c, n.stare, n.motiv, n.cheie]).toEqual([c, 'nepotrivit', motiv, null])
    }
  })
  it('„RR” (sufixul rămas terminat în R după remediere) = remediere_ambigua pe toate ramurile; cheia canonică e idempotentă (Jakarinos r3 P2)', () => {
    for (const c of ['T10SA1RR', 'T10SA1RR2', 'T10S1RR', 'T10S1RR2', 'T10S1/RR', 'SA1RR', 'T10S1#SARR']) {
      const n = normalizeazaRandBuletin(c, 10)
      expect([c, n.stare, n.motiv, n.cheie]).toEqual([c, 'nepotrivit', 'remediere_ambigua', null])
    }
    expect(normalizeazaRandBuletin('T10S1#SAR', 10).cod).toBe('T10S1#SA')
    expect(normalizeazaRandBuletin('T10S1RA', 10).cod).toBe('T10S1RA')
    // idempotența pe cazurile acceptate de aici (setul complet + generat: scripts/pglite/test_ndt_import_cod_local.mjs)
    for (const [c, t] of [['T10SA1', 10], ['T10 SA 6', 10], ['T7SSR20R2', 7], ['T10SA1AR3', 10], ['S191BISR2', 3], ['T10SA1BIS', 10], ['T12S5/AR2', 12],
      ['T12S5SA', 12], ['GAZPET TR9 S438R2', 9], ['T10S1AR', 10], ['T10S1/R', 10], ['T9S210NOU', 9]]) {
      const n = normalizeazaRandBuletin(c, t), b = normalizeazaRandBuletin(n.cod, t)
      expect([c, b.stare, b.cod, b.cheie, b.remediere, b.inlocuieste]).toEqual([c, 'ok', n.cod, n.cheie, 0, n.inlocuieste])
    }
  })
  it('afișarea pentru om: „T10S1#SA” → „T10 SA1”; seria S și BIS rămân cum sunt; cheia JS la fel', () => {
    expect(afisareCodSudura('T10S1#SA')).toBe('T10 SA1')
    expect(afisareCodSudura('T10S1#SAA')).toBe('T10 SA1A')
    expect(afisareCodSudura('10|1|#SA')).toBe('T10 SA1')
    expect(afisareCodSudura('T7S20#SR')).toBe('T7 SR20')
    expect(afisareCodSudura('T10S1')).toBe('T10S1')
    expect(afisareCodSudura('12|126|A')).toBe('T12S126A')
    expect(afisareCodSudura('T3S191BIS')).toBe('T3S191BIS')
    expect(afisareCodSudura(null)).toBe('')
    // afișarea se citește înapoi la aceeași sudură (omul o poate copia într-un câmp de cod)
    expect(normalizeazaRandBuletin(afisareCodSudura('T10S1#SA'), 10).cod).toBe('T10S1#SA')
  })
})

describe('consumatorii cheii: SA1 nu se amestecă cu S1', () => {
  // rândurile serverului (sud_buletin_randuri: tronson_nr / nr / sufix, cheia refăcută din ele), două buletine PA-UT confirmate
  const buletin = { id: 1, metoda: 'PA-UT', numar: '362', data_buletin: '2026-10-06', stare: 'confirmat', fisier_path: 'x.pdf' }
  const randS1 = { buletin_id: 1, stare_cod: 'ok', tronson_nr: 10, nr: 1, sufix: '', refacuta: false, remediere: 0, rezultat: 'respins', data_inspectie: '2026-10-05' }
  const randSA1 = { buletin_id: 1, stare_cod: 'ok', tronson_nr: 10, nr: 1, sufix: '#SA', refacuta: false, remediere: 0, rezultat: 'acceptat', data_inspectie: '2026-10-05' }

  it('ecranul NDT (randArhivaPentruStare → starePeSudura): un „admis” pe SA1 nu acceptă S1', () => {
    const s = starePeSudura([randArhivaPentruStare(randS1, buletin), randArhivaPentruStare(randSA1, buletin)])
    expect(stareMetoda(s, '10|1|', 'PA-UT').stare).toBe('respins_fara_refacere')
    expect(stareMetoda(s, '10|1|#SA', 'PA-UT').stare).toBe('acceptat')
    expect(Object.keys(s.suduri).sort()).toEqual(['10|1|', '10|1|#SA'])
    expect(s.ignorate).toEqual([])
  })
  it('exportul IZO (randuriPentruStare → centralizator): coloana sudurii SA1 arată buletinul SA1, S1 rămâne respinsă', () => {
    const { randuri, nepotrivite } = randuriPentruStare([buletin], [randS1, randSA1])
    expect(nepotrivite).toEqual([])
    const s = starePeSudura(randuri)
    expect(coloaneCentralizator({ tip_rand: 'teava', sudura_cod: 'T10SA1' }, s, 10).pa_ut).toBe('362/06.10.2026')
    expect(stareMetoda(s, normalizeazaRandBuletin('T10S1', 10).cheie, 'PA-UT').stare).toBe('respins_fara_refacere')
    expect(stareMetoda(s, normalizeazaRandBuletin('T10SA1', 10).cheie, 'PA-UT').stare).toBe('acceptat')
  })
  it('sudurile eliminate: marcajul pe T10S1#SA scoate doar SA1; „#SR” nu e luat drept refacere', () => {
    const stare = starePeSudura([randArhivaPentruStare(randSA1, buletin), randArhivaPentruStare({ ...randS1, rezultat: 'acceptat' }, buletin)])
    const pachet = { km_start_m: 0, total_lungime_m: 23, tronson_cod: 'T10' }
    const randuri = [{ poz_in_pachet: 1, tip_rand: 'teava', serie_unica: 'X-1', tip: 'TEAVA', dimensiune: 'DN 100x5', sarja: 'SJ1', lungime_m: 11.5, sudura_cod: 'T10S1' },
      { poz_in_pachet: 2, tip_rand: 'teava', serie_unica: 'X-2', tip: 'TEAVA', dimensiune: 'DN 100x5', sarja: 'SJ1', lungime_m: 11.5, sudura_cod: 'T10SA1' }]
    const v = elim => verificaExport({ pachet, randuri, stare, metodeObligatorii: ['PA-UT'], eliminate: elim })
    const r = v(['T10S1#SA', 'T10S20#SR'])
    expect(r.blocaje.filter(b => b.cod === 'eliminata_invalida')).toEqual([])
    expect(r.blocaje.filter(b => b.cod === 'eliminata_invalida' && /T10S20/.test(b.mesaj))).toEqual([])
    expect(cheieDinServer('T10S1#SA')).toBe('10|1|#SA')
    expect(cheieDinServer('T10S1#SAA')).toBe('10|1|#SAA')
    expect(cheieDinServer('T10S1#XA')).toBe(null)
    expect(codDinCheie('10|1|#SA')).toBe('T10 SA1')
    expect(codDinCheie('12|126|A')).toBe('T12S126A')
  })
  it('verificările de confirmare: S1 și SA1 în același buletin NU sunt „dublate”; mesajele arată „T10 SA1”', () => {
    const v = calculeazaVerificari({
      randuri: [{ cod_raw: 'T10S1', rezultat: 'acceptat', data_inspectie: '2026-10-05' }, { cod_raw: 'T10SA1', rezultat: 'acceptat', data_inspectie: '2026-10-05' }],
      buletin: { id: 9, metoda: 'PA-UT', numar: '1', data_buletin: '2026-10-06' }, tronsonCod: 'T10', coduriPachete: new Set(['10|1|']), eliminate: ['T10S1#SA'], arhiva: [],
    })
    expect(v.probleme.filter(p => p.cod === 'cod_dublat')).toEqual([])
    expect(v.probleme.filter(p => p.cod === 'cod_lipsa_pachet').map(p => p.mesaj)).toEqual(['Sudura T10 SA1 nu există în pachetele tronsonului.'])
    expect(v.probleme.filter(p => p.cod === 'sudura_eliminata').map(p => p.index)).toEqual([1])
  })
  it('formularul de eliminare acceptă SA1 (cheia canonică trimisă serverului) și refuză SA1R', () => {
    const e = valideazaEliminare({ cod: 'T10SA1', motiv: 'cupon', inlocuitaDe: 'T10SA1BIS' }, 'T10')
    expect([e.ok, e.valori.cod]).toEqual([true, 'T10S1#SA'])
    expect(valideazaEliminare({ cod: 'T10SA1R', motiv: 'cupon' }, 'T10').ok).toBe(false)
  })
  it('importul din dosar (previzualizarea locală S1): SA1, S1, S191BIS sunt trei suduri; BIS anunță ce înlocuiește; TD = necitit', () => {
    const rand = (r, indicativ) => ({ rand: r, indicativ, serie: `SER${r}`, sarja: 'SJ', lungime_m: 12, poanson: 'P', km_m: null, data_sudura: null })
    const p = previzualizeazaLocal({ necunoscuta: false, probleme: [], sarite: [], tronson_text: 'T10',
      randuri: [rand(1, 'T10S1'), rand(2, 'T10SA1'), rand(3, 'T10S191BIS'), rand(4, 'T10SA1R2'), rand(5, 'T10SW1')] }, { tronsonCod: 'T10' })
    expect(p.blocante).toEqual([])
    expect(p.randuri.map(x => `${x.stare}:${x.cheie}:${x.sufix}`)).toEqual(['ok:T10S1:', 'ok:T10S1#SA:#SA', 'ok:T10S191BIS:BIS', 'remediere:null:#SAR2', 'ok:T10S1#SW:#SW'])
    expect(p.avertismente.filter(a => a.cod === 'inlocuieste').map(a => a.rand)).toEqual([3])
    expect(p.avertismente.find(a => a.cod === 'inlocuieste').detaliu).toMatch(/T10S191BIS înlocuiește sudura tăiată T10S191/)
    // (v3.1: TD cu număr = traversare citită; TD0 = refuz cu motivul lui)
    const td = previzualizeazaLocal({ necunoscuta: false, probleme: [], sarite: [], tronson_text: 'T10', randuri: [rand(1, 'TD0SW5'), rand(2, 'T10S1')] }, { tronsonCod: 'T10' })
    expect(td.blocante).toEqual([{ cod: 'indicativ_necitit', rand: 1, detaliu: 'TD0SW5 (td_numar)' }])
    // dublura reală pe aceeași serie rămâne dublură
    const dub = previzualizeazaLocal({ necunoscuta: false, probleme: [], sarite: [], tronson_text: 'T10', randuri: [rand(1, 'T10SA1'), rand(2, 'T10 SA 1')] }, { tronsonCod: 'T10' })
    expect(dub.blocante.map(b => b.cod)).toEqual(['indicativ_dublat'])
  })
})

// Jakarinos r3 P1: coordonatele (fișierul MP) și inventarul (lanțul din pachete → exportul Excel) folosesc normalizatorul v3, aceeași cheie ca serverul
describe('coordonatele și inventarul pe normalizatorul v3: S1 și SA1 rămân separate', () => {
  const linii = [
    'T10S1 584100 412300 120', 'T10SA1 584101 412300 120', 'T10 SA2 584102 412300 120', 'T10S2#SA 584102 412300 120', 'GAZPET TR10 SW3 584103 412300 120',
    'T10SA4R2 584104 412300 120', 'T10SA5RR 584105 412300 120', 'TD0SW5 584106 412300 120', 'T10S6 584107 412300 120 9', 'T11SA1 584108 412300 120',
    'T10 SA 7 584109 412300 120',
  ]
  it('fișierul de coordonate: T10SA1 / „T10 SA2” / T10S2#SA = cheia seriei; RR / TD0 refuzate cu motiv; o coloană numerică în plus nu se lipește', () => {
    const r = parseazaCoordonate(linii.join('\n'), 'T10')
    expect(r.map(x => [x.linie, x.stare, x.cheie, x.canon, x.motiv])).toEqual([
      [1, 'ok', '10|1|', 'T10S1', null],
      [2, 'ok', '10|1|#SA', 'T10S1#SA', null],
      [3, 'ok', '10|2|#SA', 'T10S2#SA', null],
      [4, 'repetata', '10|2|#SA', 'T10S2#SA', 'repeta_linia_3'],
      [5, 'ok', '10|3|#SW', 'T10S3#SW', null],
      [6, 'ok', '10|4|#SA', 'T10S4#SA', null],
      [7, 'nesigur', null, null, 'cod_remediere_ambigua'],
      [8, 'nesigur', null, null, 'cod_td_numar'],
      [9, 'ilizibil', null, null, 'campuri_5'],
      [10, 'nepotrivit', '11|1|#SA', 'T11S1#SA', 'tronson_11'],
      [11, 'ilizibil', null, null, 'campuri_6'],
    ])
    expect(r[2].codRaw).toBe('T10 SA2')
    expect([r[5].refacuta, r[5].remediere]).toEqual([true, 2])
  })

  const rand = (poz, sud, serie, lung) => ({ poz_in_pachet: poz, tip_rand: 'teava', serie_unica: serie, sarja: 'SJ-' + serie, dimensiune: '610X7.1', lungime_m: lung, sudura_cod: sud, poz_km_m: null })
  const pachet = { id: 1, cod_document_full: 'DOC-V3', revizie: 0, km_start_m: 0, tronson: 'T10',
    tevi: [rand(1, 'T10S1', 'E1', 12), rand(2, 'T10SA1', 'E2', 11), rand(3, 'T10SW1', 'E3', 10), rand(4, 'T10S2', 'E4', 9), rand(5, 'T10SA3RR', 'E5', 8)] }
  it('lanțul: S1, SA1, SW1 sunt trei suduri cu vecinii lor; eticheta „T10 SA1”; RR = cod nevalid cu motivul lui', () => {
    const l = lantSuduri([pachet])
    expect(l.suduri.map(s => [s.cheie, s.nrSudura, s.amonte?.serie_unica ?? null, s.aval?.serie_unica ?? null, s.urmatoareaCheie])).toEqual([
      ['10|1|', 'T10S1', 'E1', 'E2', '10|1|#SA'],
      ['10|1|#SA', 'T10 SA1', 'E2', 'E3', '10|1|#SW'],
      ['10|1|#SW', 'T10 SW1', 'E3', 'E4', '10|2|'],
      ['10|2|', 'T10S2', 'E4', 'E5', null],
    ])
    expect(l.conflicte).toEqual([])
    expect(l.probleme).toEqual([expect.objectContaining({ motiv: 'cod_sudura_nevalid', cod: 'T10SA3RR', detaliu: 'remediere_ambigua', poz: 5 })])
    expect(lantSuduri([pachet], { prefixSudura: 'TR' }).suduri[1].nrSudura).toBe('TR10 SA1')
    expect(etichetaSudura({ tronson: 10, nr: 1, sufix: '#SABIS', serie: 'SA' })).toBe('T10 SA1BIS')
  })
  it('lanțul: SA1R2 e aceeași sudură cu SA1 (dublată), nu cu S1', () => {
    const p = { ...pachet, tevi: [rand(1, 'T10S1', 'E1', 12), rand(2, 'T10SA1', 'E2', 11), rand(3, 'T10SA1R2', 'E3', 10)] }
    const l = lantSuduri([p])
    expect(l.suduri.map(s => [s.cheie, s.nrSudura, s.refacuta])).toEqual([['10|1|', 'T10S1', false], ['10|1|#SA', 'T10 SA1', true]])
    expect(l.conflicte.map(c => [c.motiv, c.cheie, c.nrSudura, c.ignorate.map(x => x.cod)])).toEqual([['sudura_dublata_in_pachete', '10|1|#SA', 'T10 SA1', ['T10SA1']]])
  })
  it('inventarul: coordonatele S1 și SA1 merg fiecare la sudura ei; eliminarea SA1 nu scoate S1; eticheta în Excel „T10 SA1”', () => {
    const coordonate = parseazaCoordonate(linii.slice(0, 3).join('\n'), 'T10').filter(c => c.stare === 'ok')
    const inv = construiesteRanduriInventar({ pachete: [pachet], coordonate })
    expect(inv.randuri.map(r => [r.cheie, r.nrSudura, r.x, r.amonte?.serie, r.aval?.serie])).toEqual([
      ['10|1|', 'T10S1', 584100, 'E1', 'E2'],
      ['10|1|#SA', 'T10 SA1', 584101, 'E2', 'E3'],
    ])
    // SW1 și S2 n-au coordonate (fără ele nu intră); coordonata „T10 SA2” n-are sudură în pachet
    expect(inv.lipsuri.filter(x => x.motiv === 'fara_coordonate').map(x => x.nrSudura)).toEqual(['T10 SW1', 'T10S2'])
    expect(inv.lipsuri.filter(x => x.motiv === 'coordonate_fara_sudura').map(x => x.cheie)).toEqual(['10|2|#SA'])
    const fara = construiesteRanduriInventar({ pachete: [pachet], coordonate, eliminate: ['10|1|#SA'] })
    expect(fara.randuri.map(r => r.nrSudura)).toEqual(['T10S1'])
    expect(fara.lipsuri.filter(x => x.motiv === 'sudura_eliminata').map(x => x.nrSudura)).toEqual(['T10 SA1'])
  })
})
