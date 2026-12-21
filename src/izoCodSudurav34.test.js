// Normalizatorul v3.4 (20270229c, cartea Lot 1, 17.12.2026): seria „SCP” — pachetul final al unui tronson scrie „T4SCP1” / „T4SCP2”, buletinele NDT
// „GAZPET TR4 SCP1” — se citește în ecran (import din dosar, verificarea buletinelor, export) cu cheia T4S1#SCP, diferită de T4S1 (sudura de pe
// traseu cu același număr, prezentă în același pachet); formele vechi rămân EXACT ca înainte. Valorile așteptate sunt scrise de mână din decizie (L25);
// paritatea completă SQL / Python / JS e în scripts/pglite/test_ndt_import_cod_local.mjs. Codurile sunt forme, nu date.
import { describe, it, expect } from 'vitest'
import { normalizeazaRandBuletin, afisareCodSudura, codSuduraExport } from './lib/izoNdt.js'
import { previzualizeazaLocal } from './lib/izoImportSuduriDosar.js'
import { cheieDinServer, coduriDinPachete } from './izoBuletineNdtLogica.js'
import { codServerDinCheie } from './izoCoordonateClaseLogica.js'

const campuri = r => [r.stare, r.cod, r.cheie, r.nr, r.sufix, r.serie, r.inlocuieste, r.refacuta, r.remediere, r.motiv]

describe('v3.4: seria SCP', () => {
  it('T4SCP1 / TR4 SCP1 / GAZPET TR4 SCP1 → T4S1#SCP (≠ T4S1)', () => {
    for (const c of ['T4SCP1', 'TR4 SCP1', 'GAZPET TR4 SCP1', 'T4 SCP 1', 'T-4-SCP-1']) {
      expect([c, ...campuri(normalizeazaRandBuletin(c, 'T4'))]).toEqual([c, 'ok', 'T4S1#SCP', '4|1|#SCP', 1, '#SCP', 'SCP', null, false, 0, null])
    }
    expect(normalizeazaRandBuletin('GAZPET TR4 SCP2', 4).cheie).toBe('4|2|#SCP')
    expect(normalizeazaRandBuletin('T4S1', 4).cheie).toBe('4|1|')
  })
  it('remedierea ca la toate seriile: R = 1, R2…R9, pe aceeași cheie; R0 / R1 = ambiguu', () => {
    expect(campuri(normalizeazaRandBuletin('T4SCP1R', 4))).toEqual(['ok', 'T4S1#SCP', '4|1|#SCP', 1, '#SCP', 'SCP', null, true, 1, null])
    expect(campuri(normalizeazaRandBuletin('GAZPET TR4 SCP1R2', 4))).toEqual(['ok', 'T4S1#SCP', '4|1|#SCP', 1, '#SCP', 'SCP', null, true, 2, null])
    expect(normalizeazaRandBuletin('T4SCP1R1', 4).motiv).toBe('remediere_ambigua')
    expect(normalizeazaRandBuletin('T4SCP1R0', 4).motiv).toBe('remediere_ambigua')
  })
  it('cheia canonică se citește înapoi identic; afișarea și exportul arată codul ca pe pachet', () => {
    expect(normalizeazaRandBuletin('T4S1#SCP', 4).cod).toBe('T4S1#SCP')
    expect(afisareCodSudura('T4S1#SCP')).toBe('T4 SCP1')
    expect(afisareCodSudura('4|2|#SCP')).toBe('T4 SCP2')
    expect(codSuduraExport('GAZPET TR4 SCP1', 4)).toBe('T4 SCP1')
    expect(codSuduraExport('T4SCP1R2', 4)).toBe('T4 SCP1R2')
    const re = normalizeazaRandBuletin(codSuduraExport('T4SCP1R2', 4), 4)
    expect([re.cod, re.remediere]).toEqual(['T4S1#SCP', 2])
  })
  it('alt tronson = racord, nu cheie', () => {
    const r = normalizeazaRandBuletin('T4SCP1', 5)
    expect([r.stare, r.motiv, r.cheie, r.tronson, r.sufix, r.serie]).toEqual(['nepotrivit', 'alt_tronson', null, 4, '#SCP', 'SCP'])
  })
  it('forma minimă: literă, „/k”, BIS / NOU, forma scurtă, SC / SP rămân refuzate ca azi; SCP0 = număr', () => {
    for (const c of ['SCP1', 'T4SCP1A', 'T4SCP1/2', 'T4SCP1NOU', 'T4SCP1BIS', 'T4SC1', 'T4SP1', 'T4SCP', 'T4SCP1R12', 'T4SSCP1']) {
      expect([c, normalizeazaRandBuletin(c, 4).stare]).toEqual([c, 'nepotrivit'])
    }
    expect(normalizeazaRandBuletin('T4SCP0', 4).motiv).toBe('numar')
  })
})

describe('v3.4: cheia serverului ↔ ecranul (și seria SX din v3.3, citită până acum ca necunoscută)', () => {
  it('cheieDinServer / codServerDinCheie acceptă #SCP și #SX', () => {
    expect(cheieDinServer('T4S1#SCP')).toBe('4|1|#SCP')
    expect(cheieDinServer('T10S1#SXNOU')).toBe('10|1|#SXNOU')
    expect(codServerDinCheie('4|1|#SCP')).toBe('T4S1#SCP')
    expect(codServerDinCheie('10|1|#SXNOU')).toBe('T10S1#SXNOU')
    expect(cheieDinServer('T10S1#SA')).toBe('10|1|#SA')
    expect(cheieDinServer('T4S1#SC')).toBe(null)
  })
  it('coduriDinPachete: SCP1 / SCP2 nu mai sunt „nerecunoscute”', () => {
    const r = coduriDinPachete([{ sudura_cod: 'T4SCP1' }, { sudura_cod: 'T4SCP2' }, { sudura_cod: 'T4S1' }], 'T4')
    expect([...r.chei].sort()).toEqual(['4|1|', '4|1|#SCP', '4|2|#SCP'])
    expect(r.nerecunoscute).toBe(0)
  })
})

describe('v3.4 în importul din dosar (previzualizarea locală)', () => {
  const rand = (r, indicativ) => ({ rand: r, indicativ, serie: `SER${r}`, sarja: 'SJ', lungime_m: 12, poanson: 'P', km_m: null, data_sudura: null })
  it('T4SCP1 / T4SCP2 nu mai sunt „indicativ necitit”; T4S1 rămâne o sudură separată', () => {
    const p = previzualizeazaLocal({ necunoscuta: false, probleme: [], sarite: [], tronson_text: 'T4',
      randuri: [rand(1, 'T4S1'), rand(2, 'T4SCP1'), rand(3, 'T4SCP2')] }, { tronsonCod: 'T4' })
    expect(p.blocante).toEqual([])
    expect(p.randuri.map(x => `${x.stare}:${x.cheie}:${x.sufix}`)).toEqual(['ok:T4S1:', 'ok:T4S1#SCP:#SCP', 'ok:T4S2#SCP:#SCP'])
  })
  it('SCP fără tronson rămâne blocant, ca azi', () => {
    const p = previzualizeazaLocal({ necunoscuta: false, probleme: [], sarite: [], tronson_text: 'T4', randuri: [rand(1, 'SCP1'), rand(2, 'T4S1')] }, { tronsonCod: 'T4' })
    expect(p.blocante.map(b => `${b.cod}:${b.rand}`)).toEqual(['indicativ_necitit:1'])
  })
})
