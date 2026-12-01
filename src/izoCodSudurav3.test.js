// Normalizatorul v3 (20270124a, decizia proprietarului 01.12.2026): seriile SA / SW / SR intră în sufixul cheii ca „#S?” (T10SA1 → T10S1#SA),
// BIS / NOU = sudură nouă care o înlocuiește pe cea tăiată. Aici: fiecare CONSUMATOR al cheii din ecran / export / import ține SA1 separat de S1
// (nimic nu se amestecă), cheia canonică se citește înapoi, afișarea pentru om. Valorile așteptate sunt scrise de mână din decizie (L25);
// paritatea completă SQL / Python / JS e în scripts/pglite/test_ndt_import_cod_local.mjs + src/izoNdtImportDosar.test.js. Coduri inventate.
import { describe, it, expect } from 'vitest'
import { normalizeazaRandBuletin, afisareCodSudura, starePeSudura, stareMetoda, coloaneCentralizator, verificaExport } from './lib/izoNdt.js'
import { randArhivaPentruStare, cheieDinServer, codDinCheie, calculeazaVerificari, valideazaEliminare } from './izoBuletineNdtLogica.js'
import { randuriPentruStare } from './lib/izoExportIzo.js'
import { previzualizeazaLocal } from './lib/izoImportSuduriDosar.js'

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
    for (const [c, motiv] of [['TD10SW5', 'prefix_td_neclar'], ['T10SA1#SA', 'serie_ambigua'], ['T10S1 #SA', 'serie_ambigua'], ['T10SA1R1', 'remediere_ambigua'],
      ['T10 S A1', 'format'], ['T3S191/BIS', 'format'], ['T11SA1', 'alt_tronson']]) {
      const n = normalizeazaRandBuletin(c, 10)
      expect([c, n.stare, n.motiv, n.cheie]).toEqual([c, 'nepotrivit', motiv, null])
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
    const td = previzualizeazaLocal({ necunoscuta: false, probleme: [], sarite: [], tronson_text: 'T10', randuri: [rand(1, 'TD10SW5'), rand(2, 'T10S1')] }, { tronsonCod: 'T10' })
    expect(td.blocante).toEqual([{ cod: 'indicativ_necitit', rand: 1, detaliu: 'TD10SW5 (prefix_td_neclar)' }])
    // dublura reală pe aceeași serie rămâne dublură
    const dub = previzualizeazaLocal({ necunoscuta: false, probleme: [], sarite: [], tronson_text: 'T10', randuri: [rand(1, 'T10SA1'), rand(2, 'T10 SA 1')] }, { tronsonCod: 'T10' })
    expect(dub.blocante.map(b => b.cod)).toEqual(['indicativ_dublat'])
  })
})
