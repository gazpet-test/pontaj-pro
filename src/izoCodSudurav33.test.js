// Normalizatorul v3.3 (20270229a, cartea Lot 1, 16.12.2026): sudurile NOI de pe T10 scrise pe buletine ca „T10S82/ANOU” și „T10SX1NOU” se citesc
// în ecran (import din dosar, verificarea buletinelor, export) cu cheile convenite: T10S82/ANOU (înlocuiește T10S82/A) și T10S1#SXNOU (înlocuiește
// T10S1#SX); formele vechi rămân EXACT ca înainte. Valorile așteptate sunt scrise de mână din decizie (L25); paritatea completă SQL / Python / JS
// e în scripts/pglite/test_ndt_import_cod_local.mjs. Coduri inventate în afara celor 4 indicative din cerere.
import { describe, it, expect } from 'vitest'
import { normalizeazaRandBuletin, afisareCodSudura, codSuduraExport } from './lib/izoNdt.js'
import { previzualizeazaLocal } from './lib/izoImportSuduriDosar.js'

const campuri = r => [r.stare, r.cod, r.cheie, r.nr, r.sufix, r.serie, r.inlocuieste, r.refacuta, r.remediere, r.motiv]

describe('v3.3: cele 4 indicative de pe T10', () => {
  it('T10S82/ANOU → T10S82/ANOU, înlocuiește T10S82/A', () => {
    expect(campuri(normalizeazaRandBuletin('T10S82/ANOU', 'T10'))).toEqual(['ok', 'T10S82/ANOU', '10|82|/ANOU', 82, '/ANOU', 'S', 'T10S82/A', false, 0, null])
  })
  it('T10SX1NOU / SX2NOU / SX3NOU → T10S<n>#SXNOU, înlocuiesc T10S<n>#SX', () => {
    for (const n of [1, 2, 3]) {
      expect(campuri(normalizeazaRandBuletin(`T10SX${n}NOU`, 'T10'))).toEqual(['ok', `T10S${n}#SXNOU`, `10|${n}|#SXNOU`, n, '#SXNOU', 'SX', `T10S${n}#SX`, false, 0, null])
    }
  })
  it('cheia canonică se citește înapoi identic; afișarea și exportul arată codul ca pe buletin', () => {
    expect(normalizeazaRandBuletin('T10S1#SXNOU', 10).cod).toBe('T10S1#SXNOU')
    expect(afisareCodSudura('T10S1#SXNOU')).toBe('T10 SX1NOU')
    expect(afisareCodSudura('10|2|#SXNOU')).toBe('T10 SX2NOU')
    expect(afisareCodSudura('T10S82/ANOU')).toBe('T10S82/ANOU')
    expect(codSuduraExport('T10SX3NOU', 10)).toBe('T10 SX3NOU')
    expect(normalizeazaRandBuletin(codSuduraExport('T10SX3NOU', 10), 10).cod).toBe('T10S3#SXNOU')
    expect(codSuduraExport('T10S82/ANOU', 10)).toBe('T10S82/ANOU')
  })
  it('alt tronson = racord, nu cheie', () => {
    const r = normalizeazaRandBuletin('T10SX1NOU', 9)
    expect([r.stare, r.motiv, r.cheie, r.tronson, r.sufix, r.inlocuieste]).toEqual(['nepotrivit', 'alt_tronson', null, 10, '#SXNOU', 'T10S1#SX'])
  })
  it('nimic în afara celor 4 forme: SX fără NOU, BIS, remedierea, litera R, două litere, forma scurtă rămân refuzate ca azi', () => {
    for (const c of ['T10SX1', 'T10SX1BIS', 'T10SX1NOUR', 'SX1NOU', 'T10S82/RNOU', 'T10S82/A1NOU', 'T10S82/ANOUR', 'T10S82/ABNOU']) {
      expect([c, normalizeazaRandBuletin(c, 10).stare]).toEqual([c, 'nepotrivit'])
    }
    expect(normalizeazaRandBuletin('T10SX0NOU', 10).motiv).toBe('numar')
  })
})

describe('v3.3: formele vechi NESCHIMBATE (aceleași valori ca înainte)', () => {
  it.each([
    ['T10S82', ['ok', 'T10S82', '10|82|', 82, '', 'S', null, false, 0, null]],
    ['T10S82/A', ['ok', 'T10S82/A', '10|82|/A', 82, '/A', 'S', null, false, 0, null]],
    ['T10S82NOU', ['ok', 'T10S82NOU', '10|82|NOU', 82, 'NOU', 'S', 'T10S82', false, 0, null]],
    ['T10SA1', ['ok', 'T10S1#SA', '10|1|#SA', 1, '#SA', 'SA', null, false, 0, null]],
    ['T10SA1NOU', ['ok', 'T10S1#SANOU', '10|1|#SANOU', 1, '#SANOU', 'SA', 'T10S1#SA', false, 0, null]],
    ['T10SW65/2', ['ok', 'T10S65#SW/2', '10|65|#SW/2', 65, '#SW/2', 'SW', null, false, 0, null]],
    ['GAZPET TR10 TD14 SW1', ['ok', 'T10S1#SW@TD14', '10|1|#SW@TD14', 1, '#SW@TD14', 'SW', null, false, 0, null]],
    ['T10S82R2', ['ok', 'T10S82', '10|82|', 82, '', 'S', null, true, 2, null]],
  ])('%s', (cod, asteptat) => {
    expect(campuri(normalizeazaRandBuletin(cod, 10))).toEqual(asteptat)
  })
  it('afișarea seriilor vechi rămâne aceeași', () => {
    expect(afisareCodSudura('T10S1#SA')).toBe('T10 SA1')
    expect(afisareCodSudura('T10S65#SW/2')).toBe('T10 SW65/2')
    expect(codSuduraExport('T7SSR20R2', 7)).toBe('T7 SR20R2')
  })
})

describe('v3.3 în importul din dosar (previzualizarea locală)', () => {
  const rand = (r, indicativ) => ({ rand: r, indicativ, serie: `SER${r}`, sarja: 'SJ', lungime_m: 12, poanson: 'P', km_m: null, data_sudura: null })
  it('cele 4 indicative nu mai sunt „indicativ necitit”; NOU anunță ce înlocuiește', () => {
    const p = previzualizeazaLocal({ necunoscuta: false, probleme: [], sarite: [], tronson_text: 'T10',
      randuri: [rand(1, 'T10S82/ANOU'), rand(2, 'T10SX1NOU'), rand(3, 'T10SX2NOU'), rand(4, 'T10SX3NOU'), rand(5, 'T10S82')] }, { tronsonCod: 'T10' })
    expect(p.blocante).toEqual([])
    expect(p.randuri.map(x => `${x.stare}:${x.cheie}:${x.sufix}`)).toEqual(['ok:T10S82/ANOU:/ANOU', 'ok:T10S1#SXNOU:#SXNOU', 'ok:T10S2#SXNOU:#SXNOU',
      'ok:T10S3#SXNOU:#SXNOU', 'ok:T10S82:'])
    expect(p.avertismente.filter(a => a.cod === 'inlocuieste').map(a => a.rand)).toEqual([1, 2, 3, 4])
  })
  it('SX fără NOU rămâne blocant, ca azi', () => {
    const p = previzualizeazaLocal({ necunoscuta: false, probleme: [], sarite: [], tronson_text: 'T10', randuri: [rand(1, 'T10SX1'), rand(2, 'T10S1')] }, { tronsonCod: 'T10' })
    expect(p.blocante.map(b => `${b.cod}:${b.rand}`)).toEqual(['indicativ_necitit:1'])
  })
})
