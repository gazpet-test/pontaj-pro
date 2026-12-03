// Normalizatorul v3.2 (20270132a, decizia proprietarului 03.12.2026, varianta B): în Lot 1 / T10 există suduri suplimentare NORMALE (nu remedieri,
// confirmat de inginerul CTC), numite pe buletine și pe actele semnate „T10SW65/2”, „T10SW61/3”, „SW 65/2”. Numele rămâne exact ca pe acte → „/k” intră
// în sufixul cheii după serie și traversare (T10S65#SW/2 ≠ T10S65#SW ≠ T10S65#SWB). Aici: fiecare CONSUMATOR al cheii din ecran / export / import /
// coordonate / inventar ține sudura suplimentară separat de sudura de bază, cheia canonică se citește înapoi, afișarea pentru om „T10 SW65/2”.
// Valorile așteptate sunt scrise de mână din decizie (L25); paritatea completă SQL / Python / JS e în scripts/pglite/test_ndt_import_cod_local.mjs.
// Coduri pe tiparul celor reale (fără date personale).
import { describe, it, expect } from 'vitest'
import { normalizeazaRandBuletin, afisareCodSudura, starePeSudura, stareMetoda, coloaneCentralizator, verificaExport, codSuduraExport } from './lib/izoNdt.js'
import { generateCentralizatorXlsx } from './exportCentralizatorXlsx.js'
import * as XLSX_mod from 'xlsx-js-style'
import { randArhivaPentruStare, cheieDinServer, codDinCheie, calculeazaVerificari, valideazaEliminare } from './izoBuletineNdtLogica.js'
import { randuriPentruStare } from './lib/izoExportIzo.js'
import { previzualizeazaLocal } from './lib/izoImportSuduriDosar.js'
import { parseazaCoordonate, lantSuduri, etichetaSudura } from './lib/izoCoordonate.js'
import { construiesteRanduriInventar } from './exportInventarXlsx.js'
import { sudurePeTraversare } from './ctc/ctcSubtraversari.js'

// câmpurile obiectului JS v3 (src/lib/izoNdt.js, 50816b28), scrise de mână: v3.2 nu adaugă niciun câmp
const CAMPURI_V3 = ['stare', 'cheie', 'cod', 'tronson', 'nr', 'sufix', 'serie', 'inlocuieste', 'refacuta', 'remediere', 'motiv', 'original'].sort()

describe('normalizarea v3.2 în ecran (replica JS a lui fn_sud_cod_normalizeaza)', () => {
  it('cazurile reale T10: „T10SW65/2”, „T10SW61/3”, „SW 65/2” = chei distincte de sudura de bază și de forma cu literă', () => {
    for (const [c, cod, cheie, nr, sufix] of [['T10SW65/2', 'T10S65#SW/2', '10|65|#SW/2', 65, '#SW/2'], ['T10SW61/3', 'T10S61#SW/3', '10|61|#SW/3', 61, '#SW/3'],
      ['SW 65/2', 'T10S65#SW/2', '10|65|#SW/2', 65, '#SW/2'], ['GAZPET TR10 SW 65/2', 'T10S65#SW/2', '10|65|#SW/2', 65, '#SW/2']]) {
      const n = normalizeazaRandBuletin(c, 'T10')
      expect([c, n.stare, n.cod, n.cheie, n.nr, n.sufix, n.serie, n.remediere, n.inlocuieste]).toEqual([c, 'ok', cod, cheie, nr, sufix, 'SW', 0, null])
      expect([c, Object.keys(n).sort()]).toEqual([c, CAMPURI_V3])
    }
    const chei = ['T10SW65/2', 'T10SW65', 'T10SW65B', 'T10SW65/3', 'T10S65/2', 'TR10 TD14 SW65/2'].map(c => normalizeazaRandBuletin(c, 10).cheie)
    expect(chei).toEqual(['10|65|#SW/2', '10|65|#SW', '10|65|#SWB', '10|65|#SW/3', '10|65|/2', '10|65|#SW@TD14/2'])
    expect(new Set(chei).size).toBe(6)
  })
  it('formele: spații în jurul „/”, scurt, cheia canonică, traversare, seria S / SA / SR; cheia canonică se citește înapoi', () => {
    for (const [c, cod] of [['TR10 SW 65 / 2', 'T10S65#SW/2'], ['T10 SW65 /2', 'T10S65#SW/2'], ['T10 SW65/ 2', 'T10S65#SW/2'], ['SW65/2', 'T10S65#SW/2'],
      ['T10S65#SW/2', 'T10S65#SW/2'], ['S65#SW/2', 'T10S65#SW/2'], ['TR10 TD14 SW65/2', 'T10S65#SW@TD14/2'], ['T10S65#SW@TD14/2', 'T10S65#SW@TD14/2'],
      ['TD14 S5/2', 'T10S5@TD14/2'], ['T10S65/2', 'T10S65/2'], ['S65/2', 'T10S65/2'], ['T10SSR20/2', 'T10S20#SR/2'], ['T10SA6/1', 'T10S6#SA/1'], ['T10SW165/99', 'T10S165#SW/99']]) {
      const n = normalizeazaRandBuletin(c, 10)
      expect([c, n.stare, n.cod]).toEqual([c, 'ok', cod])
      const b = normalizeazaRandBuletin(n.cod, 10)
      expect([c, b.stare, b.cod, b.cheie, b.remediere, b.localizare]).toEqual([c, 'ok', n.cod, n.cheie, 0, n.localizare])
    }
  })
  it('remedierile rămân în afara cheii; BIS / NOU pe „/k” înlocuiesc EXACT sudura „/k”', () => {
    const r2 = normalizeazaRandBuletin('T10SW65/2R2', 10)
    expect([r2.cod, r2.refacuta, r2.remediere]).toEqual(['T10S65#SW/2', true, 2])
    expect(normalizeazaRandBuletin('T10SW65/2R', 10).remediere).toBe(1)
    expect(normalizeazaRandBuletin('T10SW65 / 2 R2', 10).cod).toBe('T10S65#SW/2')
    const b = normalizeazaRandBuletin('T10SW65/2BISR2', 10)
    expect([b.cod, b.inlocuieste, b.remediere]).toEqual(['T10S65#SW/2BIS', 'T10S65#SW/2', 2])
    expect(normalizeazaRandBuletin('T10S65/2NOU', 10).inlocuieste).toBe('T10S65/2')
    expect(normalizeazaRandBuletin('TR10 TD14 SW65/2BIS', 10).inlocuieste).toBe('T10S65#SW@TD14/2')
  })
  it('ce nu e clar = nepotrivit cu motiv explicit (nu se ghicește)', () => {
    for (const [c, motiv] of [['T10SW65/0', 'suplimentara_numar'], ['T10SW65/00', 'suplimentara_numar'], ['T10SW65/07', 'suplimentara_numar'], ['T10SW65/100', 'suplimentara_numar'],
      ['T10SW65/2.5', 'suplimentara_numar'], ['T10SW65/', 'suplimentara_fara_numar'], ['T10SW65 /', 'suplimentara_fara_numar'],
      ['T10SW65A/2', 'suplimentara_litera'], ['T10SW65/2A', 'suplimentara_litera'], ['T10SW65BIS/2', 'suplimentara_litera'], ['T10SW65/2AR', 'suplimentara_litera'],
      ['T10SW65/66', 'suplimentara_ambigua'], ['T10SW1/2', 'suplimentara_ambigua'], ['T10SW65/99', 'suplimentara_ambigua'],
      ['65/2', 'suplimentara_format'], ['T10SW65/2/3', 'suplimentara_format'], ['T10SW/2', 'suplimentara_format'],
      ['T10SW65/2RR', 'remediere_ambigua'], ['T10SW65/2R1', 'remediere_ambigua'], ['TR10 TD0 SW65/2', 'td_numar'], ['TR10 TD SW65/2', 'td_fara_numar'],
      ['T10SA65#SW/2', 'serie_ambigua'], ['T10S65#SW@/2', 'localizare_ambigua'], ['T11SW65/2', 'alt_tronson']]) {
      const n = normalizeazaRandBuletin(c, 10)
      expect([c, n.stare, n.motiv, n.cheie]).toEqual([c, 'nepotrivit', motiv, null])
    }
    expect(normalizeazaRandBuletin('T11SW65/2', 10).sufix).toBe('#SW/2')
    // „/” urmat de literă rămâne forma v1 („/A1”), neschimbată
    expect(normalizeazaRandBuletin('T12S5/A1', 12).cod).toBe('T12S5/A1')
    expect(normalizeazaRandBuletin('T3S191/BIS', 3).motiv).toBe('format')
  })
  it('r3 (granițele de rând): „/k” peste un sfârșit de rând / tab / NBSP / U+2009 = suplimentara_format în ecran, ca în SQL / Python', () => {
    const C = String.fromCharCode, nl = C(10), cr = C(13), tab = C(9), nbsp = C(0xa0), thin = C(0x2009)
    // Jakarinos r2: „SW65\n/2” dădea T10S65#SW/2, „SW65/2\nR2” remedierea 2; „SW65 NBSP /2” și „\tGAZPET TR10 SW65/2” erau ok doar în JS
    for (const c of ['SW65' + nl + '/2', 'SW65/2' + nl + 'R2', 'SW65' + nbsp + '/2', tab + 'GAZPET TR10 SW65/2', 'SW65' + cr + nl + '/2', 'SW65/' + cr + nl + '2',
      'SW65' + tab + '/2', 'SW65 /' + tab + '2', 'SW65/2' + tab + 'BIS', 'SW65/2' + nbsp + 'R', 'SW65' + thin + '/2', 'SW65/' + thin + '2', 'T10SW65/2' + nl,
      nl + 'T10SW65/2', 'TR10 TD14' + tab + 'SW65/2', 'TR10' + nl + 'TD14 SW65/2', 'T10S65#SW' + nl + '/2', 'SW65' + nl + '/0', C(0x17f) + 'W65/2']) {
      const n = normalizeazaRandBuletin(c, 10)
      expect([JSON.stringify(c), n.stare, n.motiv, n.cheie, n.remediere]).toEqual([JSON.stringify(c), 'nepotrivit', 'suplimentara_format', null, 0])
    }
    // fără „/<cifră>” rămâne motivul v3.1; spațiile simple se citesc ca înainte
    expect(normalizeazaRandBuletin('SW65/' + nl, 10).motiv).toBe('format')
    expect(normalizeazaRandBuletin('SW65/', 10).motiv).toBe('suplimentara_fara_numar')
    for (const c of ['sw65/2', '  T10SW65/2  ', 'SW 65 / 2', 'T10 - SW - 65 / 2', 'GAZPET INSTAL T10SW65/2']) expect([c, normalizeazaRandBuletin(c, 10).cod]).toEqual([c, 'T10S65#SW/2'])
    expect(normalizeazaRandBuletin('SW65/2 R2', 10).remediere).toBe(2)
  })
  it('afișarea pentru om: „T10 SW65/2”, „T10 TD14 SW65/2”; seria S „T10S65/2”; se recitește în aceeași cheie', () => {
    expect(afisareCodSudura('T10S65#SW/2')).toBe('T10 SW65/2')
    expect(afisareCodSudura('10|65|#SW/2')).toBe('T10 SW65/2')
    expect(afisareCodSudura('T10S65#SW@TD14/2')).toBe('T10 TD14 SW65/2')
    expect(afisareCodSudura('T10S65#SW/2BIS')).toBe('T10 SW65/2BIS')
    expect(afisareCodSudura('T10S65/2')).toBe('T10S65/2')
    expect(afisareCodSudura('10|65|/2')).toBe('T10S65/2')
    for (const k of ['T10S65#SW/2', 'T10S65#SW@TD14/2', 'T10S65#SW/2BIS', 'T10S65/2', 'T10S20#SR/2', 'T10S5@TD14/2']) {
      expect(normalizeazaRandBuletin(afisareCodSudura(k), 10).cod).toBe(k)
    }
    expect(cheieDinServer('T10S65#SW/2')).toBe('10|65|#SW/2')
    expect(cheieDinServer('T10S65#SW@TD14/2')).toBe('10|65|#SW@TD14/2')
    expect(codDinCheie('10|65|#SW/2')).toBe('T10 SW65/2')
  })
})

describe('consumatorii cheii: SW65/2 nu se amestecă cu SW65 (sudura de bază)', () => {
  const bA = { id: 501, metoda: 'PA-UT', numar: '501', data_buletin: '2026-10-06', stare: 'confirmat', fisier_path: 'a.pdf' }
  const bB = { id: 502, metoda: 'PA-UT', numar: '502', data_buletin: '2026-10-07', stare: 'confirmat', fisier_path: 'b.pdf' }
  const baza = { buletin_id: 501, stare_cod: 'ok', tronson_nr: 10, nr: 65, sufix: '#SW', refacuta: false, remediere: 0, rezultat: 'respins', data_inspectie: '2026-10-05' }
  const sup = { buletin_id: 502, stare_cod: 'ok', tronson_nr: 10, nr: 65, sufix: '#SW/2', refacuta: false, remediere: 0, rezultat: 'acceptat', data_inspectie: '2026-10-06' }

  it('ecranul NDT (randArhivaPentruStare → starePeSudura): „acceptat” pe SW65/2 nu acceptă SW65', () => {
    const s = starePeSudura([randArhivaPentruStare(baza, bA), randArhivaPentruStare(sup, bB)])
    expect(Object.keys(s.suduri).sort()).toEqual(['10|65|#SW', '10|65|#SW/2'])
    expect(stareMetoda(s, '10|65|#SW', 'PA-UT').stare).toBe('respins_fara_refacere')
    expect(stareMetoda(s, '10|65|#SW/2', 'PA-UT').stare).toBe('acceptat')
    expect(s.ignorate).toEqual([])
  })
  it('exportul IZO (randuriPentruStare → centralizator): fiecare rând de pachet își vede buletinul lui', () => {
    const { randuri, nepotrivite } = randuriPentruStare([bA, bB], [baza, sup])
    expect(nepotrivite).toEqual([])
    const s = starePeSudura(randuri)
    expect(coloaneCentralizator({ tip_rand: 'teava', sudura_cod: 'T10SW65/2' }, s, 10).pa_ut).toBe('502/07.10.2026')
    expect(coloaneCentralizator({ tip_rand: 'teava', sudura_cod: 'GAZPET TR10 SW 65/2' }, s, 10).pa_ut).toBe('502/07.10.2026')
    expect(coloaneCentralizator({ tip_rand: 'teava', sudura_cod: 'T10SW65' }, s, 10).pa_ut).toBe('501/06.10.2026')
  })
  it('sudurile eliminate: marcajul pe T10S65#SW/2 scoate doar sudura suplimentară; cheile cu „/k” sunt valide, cele cu R final nu', () => {
    const stare = starePeSudura([randArhivaPentruStare({ ...baza, rezultat: 'acceptat' }, bA), randArhivaPentruStare(sup, bB)])
    const pachet = { km_start_m: 0, total_lungime_m: 23, tronson_cod: 'T10' }
    const randuri = [{ poz_in_pachet: 1, tip_rand: 'teava', serie_unica: 'X-1', tip: 'TEAVA', dimensiune: 'DN 100x5', sarja: 'SJ1', lungime_m: 11.5, sudura_cod: 'T10SW65' },
      { poz_in_pachet: 2, tip_rand: 'teava', serie_unica: 'X-2', tip: 'TEAVA', dimensiune: 'DN 100x5', sarja: 'SJ1', lungime_m: 11.5, sudura_cod: 'T10SW65/2' }]
    const r = verificaExport({ pachet, randuri, stare, metodeObligatorii: ['PA-UT'], eliminate: ['T10S65#SW/2', '10|61|#SW/3', 'T10S20#SR/2'] })
    expect(r.blocaje.filter(b => b.cod === 'eliminata_invalida')).toEqual([])
    expect(r.blocaje.filter(b => b.cod === 'sudura_dublata')).toEqual([])
    expect(r.avertismente.filter(a => a.cod === 'sudura_eliminata').map(a => a.rand)).toEqual([2])
    expect(verificaExport({ pachet, randuri, stare, metodeObligatorii: [], eliminate: ['T10S65#SW/2R'] }).blocaje.map(b => b.cod)).toContain('eliminata_invalida')
  })
  it('verificările de confirmare: SW65 și SW65/2 în același buletin NU sunt „dublate”; mesajele arată „T10 SW65/2”', () => {
    const v = calculeazaVerificari({
      randuri: [{ cod_raw: 'GAZPET TR10 SW65', rezultat: 'acceptat', data_inspectie: '2026-10-05' }, { cod_raw: 'GAZPET TR10 SW 65/2', rezultat: 'acceptat', data_inspectie: '2026-10-05' }],
      buletin: { id: 9, metoda: 'PA-UT', numar: '1', data_buletin: '2026-10-06' }, tronsonCod: 'T10', coduriPachete: new Set(['10|65|#SW']), eliminate: ['T10S65#SW/2'], arhiva: [],
    })
    expect(v.probleme.filter(p => p.cod === 'cod_dublat')).toEqual([])
    expect(v.probleme.filter(p => p.cod === 'cod_lipsa_pachet').map(p => p.mesaj)).toEqual(['Sudura T10 SW65/2 nu există în pachetele tronsonului.'])
    expect(v.probleme.filter(p => p.cod === 'sudura_eliminata').map(p => p.index)).toEqual([1])
  })
  it('formularul de eliminare acceptă SW65/2 (cheia canonică trimisă serverului) și refuză remedierea / „/0”; înlocuitoarea „/k” e o singură sudură', () => {
    const e = valideazaEliminare({ cod: 'T10SW65/2', motiv: 'cupon', inlocuitaDe: 'T10SW65/2BIS, SW61/3' }, 'T10')
    expect([e.ok, e.valori.cod, e.valori.inlocuitaDe]).toEqual([true, 'T10S65#SW/2', ['T10SW65/2BIS', 'SW61/3']])
    expect(valideazaEliminare({ cod: 'T10SW65/2R', motiv: 'cupon' }, 'T10').ok).toBe(false)
    expect(valideazaEliminare({ cod: 'T10SW65/0', motiv: 'cupon' }, 'T10').ok).toBe(false)
    // forma cu traversare scrisă cu spații rămâne un cod și cu „/k”
    const t = valideazaEliminare({ cod: 'T10S1', motiv: 'cupon', inlocuitaDe: 'TR10 TD14 SW65/2BIS' }, 'T10')
    expect([t.ok, t.valori.inlocuitaDe.map(x => normalizeazaRandBuletin(x, 10).cod)]).toEqual([true, ['T10S65#SW@TD14/2BIS']])
  })
  it('importul din dosar (previzualizarea locală S1): SW65, SW65/2, SW65/3 = trei suduri; „/0” = necitit; aceeași „/k” de două ori = dublură', () => {
    const rand = (r, indicativ) => ({ rand: r, indicativ, serie: `SER${r}`, sarja: 'SJ', lungime_m: 12, poanson: 'P', km_m: null, data_sudura: null })
    const p = previzualizeazaLocal({ necunoscuta: false, probleme: [], sarite: [], tronson_text: 'T10',
      randuri: [rand(1, 'T10SW65'), rand(2, 'T10SW65/2'), rand(3, 'T10SW65/3'), rand(4, 'T10SW61/3'), rand(5, 'TR10 TD14 SW65/2'), rand(6, 'T10SW65/2BIS')] },
    { tronsonCod: 'T10' })
    expect(p.blocante).toEqual([])
    expect(p.randuri.map(x => `${x.stare}:${x.cheie}:${x.sufix}`)).toEqual(['ok:T10S65#SW:#SW', 'ok:T10S65#SW/2:#SW/2', 'ok:T10S65#SW/3:#SW/3',
      'ok:T10S61#SW/3:#SW/3', 'ok:T10S65#SW@TD14/2:#SW@TD14/2', 'ok:T10S65#SW/2BIS:#SW/2BIS'])
    expect(p.avertismente.find(a => a.cod === 'inlocuieste').detaliu).toMatch(/T10 SW65\/2BIS înlocuiește sudura tăiată T10 SW65\/2/)
    const r2 = previzualizeazaLocal({ necunoscuta: false, probleme: [], sarite: [], tronson_text: 'T10', randuri: [rand(1, 'T10SW65/2R2'), rand(2, 'T10SW65/0')] }, { tronsonCod: 'T10' })
    expect(r2.randuri.map(x => `${x.stare}:${x.sufix}`)).toEqual(['remediere:#SW/2R2', 'necitit:'])
    expect(r2.blocante).toEqual([{ cod: 'indicativ_necitit', rand: 2, detaliu: 'T10SW65/0 (suplimentara_numar)' }])
    const dub = previzualizeazaLocal({ necunoscuta: false, probleme: [], sarite: [], tronson_text: 'T10', randuri: [rand(1, 'T10SW65/2'), rand(2, 'T10S65#SW/2')] }, { tronsonCod: 'T10' })
    expect(dub.blocante.map(b => b.cod)).toEqual(['indicativ_dublat'])
  })
  it('CTC subtraversări: sudura „/k” de pe TD14 e văzută pe traversare (marcajul „@TD14” urmat de „/”), cea de pe traseu nu', () => {
    // opțiunile din fn_ctc_subtraversari_optiuni (20270129a), scrise de mână ca în src/ctc/ctcSubtraversari.test.js
    const optiuni = { categorii: ['TA', 'TD', 'THC', 'CF'], cod_re: '^(TA|TD|THC|CF)([1-9][0-9]{0,2})?$', tipuri: ['lest', 'tub_protectie', 'fir_curent', 'necunoscut'],
      tipuri_cu_tub: ['tub_protectie'], metode: ['sapatura_deschisa', 'foraj_orizontal', 'necunoscut'], executie: ['planificat', 'executat'], lungime_max_m: 100000,
      izometrie_cheie: { TD: '@TD' }, operatii: ['salveaza', 'anuleaza'] }
    const suduri = [{ id: 1, sufix: '#SW@TD14/2' }, { id: 2, sufix: '#SW/2' }, { id: 3, sufix: '#SW@TD140/2' }, { id: 4, sufix: '@TD14/3BIS' }]
    expect(sudurePeTraversare(suduri, 'TD14', optiuni).map(s => s.id)).toEqual([1, 4])
  })
})

describe('coordonatele și inventarul pe v3.2: sudura suplimentară și sudura de bază rămân separate', () => {
  const linii = ['GAZPET TR10 SW65 584100 412300 120', 'T10SW65/2 584200 412300 121', 'TR10 SW65/3 584201 412300 121', 'T10SW65/0 584202 412300 121',
    'TR10 TD14 SW65/2 584203 412300 121']
  it('fișierul de coordonate: „T10SW65/2” = cheia sudurii suplimentare, ≠ SW65; „/0” = cod nesigur cu motiv', () => {
    const r = parseazaCoordonate(linii.join('\n'), 'T10')
    expect(r.map(x => [x.linie, x.stare, x.cheie, x.canon, x.motiv])).toEqual([
      [1, 'ok', '10|65|#SW', 'T10S65#SW', null],
      [2, 'ok', '10|65|#SW/2', 'T10S65#SW/2', null],
      [3, 'ok', '10|65|#SW/3', 'T10S65#SW/3', null],
      [4, 'nesigur', null, null, 'cod_suplimentara_numar'],
      [5, 'ok', '10|65|#SW@TD14/2', 'T10S65#SW@TD14/2', null],
    ])
    expect(r[4].codRaw).toBe('TR10 TD14 SW65/2')
  })
  const rand = (poz, sud, serie, lung) => ({ poz_in_pachet: poz, tip_rand: 'teava', serie_unica: serie, sarja: 'SJ-' + serie, dimensiune: '610X7.1', lungime_m: lung, sudura_cod: sud, poz_km_m: null })
  const pachet = { id: 1, cod_document_full: 'DOC-T10', revizie: 0, km_start_m: 0, tronson: 'T10',
    tevi: [rand(1, 'T10SW64', 'E1', 12), rand(2, 'T10SW65', 'E2', 11), rand(3, 'T10SW65/2', 'E3', 6), rand(4, 'T10SW65/0', 'E4', 6)] }
  it('lanțul: SW65 și SW65/2 sunt două suduri (fără „dublată în pachete”); eticheta „T10 SW65/2”; „/0” = cod nevalid', () => {
    const l = lantSuduri([pachet])
    expect(l.suduri.map(s => [s.cheie, s.nrSudura])).toEqual([['10|64|#SW', 'T10 SW64'], ['10|65|#SW', 'T10 SW65'], ['10|65|#SW/2', 'T10 SW65/2']])
    expect(l.conflicte).toEqual([])
    expect(l.probleme).toEqual([expect.objectContaining({ motiv: 'cod_sudura_nevalid', cod: 'T10SW65/0', detaliu: 'suplimentara_numar' })])
    expect(etichetaSudura({ tronson: 10, nr: 65, sufix: '#SW@TD14/2', serie: 'SW', localizare: 'TD14' })).toBe('T10 TD14 SW65/2')
    expect(etichetaSudura({ tronson: 10, nr: 65, sufix: '/2', serie: 'S' })).toBe('T10S65/2')
  })
  it('inventarul: coordonatele merg fiecare la sudura ei; eliminarea sudurii „/k” nu scoate sudura de bază; eticheta în Excel „T10 SW65/2”', () => {
    const coordonate = parseazaCoordonate(linii.slice(0, 2).join('\n'), 'T10').filter(c => c.stare === 'ok')
    const inv = construiesteRanduriInventar({ pachete: [pachet], coordonate })
    expect(inv.randuri.filter(r => r.x !== null && r.x !== undefined).map(r => [r.cheie, r.nrSudura, r.x])).toEqual([['10|65|#SW', 'T10 SW65', 584100], ['10|65|#SW/2', 'T10 SW65/2', 584200]])
    const fara = construiesteRanduriInventar({ pachete: [pachet], coordonate, eliminate: ['10|65|#SW/2'] })
    expect(fara.randuri.map(r => r.nrSudura)).not.toContain('T10 SW65/2')
    expect(fara.randuri.map(r => r.nrSudura)).toContain('T10 SW65')
    expect(fara.lipsuri.filter(x => x.motiv === 'sudura_eliminata').map(x => x.nrSudura)).toEqual(['T10 SW65/2'])
  })
})

describe('exporturile: „T10 SW65/2” (forma pentru om), seria S exact cum e scrisă', () => {
  it('codSuduraExport: serie / traversare cu „/k” → forma pentru om cu remedierea la coadă; seria S / necitit = exact cum e scris', () => {
    for (const [c, t, asteptat] of [['T10SW65/2', 'T10', 'T10 SW65/2'], ['GAZPET TR10 SW 65/2', 'T10', 'T10 SW65/2'], ['T10SW65/2R2', 'T10', 'T10 SW65/2R2'],
      ['TR10 TD14 SW65/2', 'T10', 'T10 TD14 SW65/2'], ['T10SW65/2BIS', 'T10', 'T10 SW65/2BIS'],
      ['T10S65/2', 'T10', 'T10S65/2'], ['T10SW65/0', 'T10', 'T10SW65/0'], ['T10SW65', 'T10', 'T10 SW65']]) {
      expect([c, codSuduraExport(c, t)]).toEqual([c, asteptat])
    }
    for (const [c, t] of [['T10SW65/2R2', 10], ['TR10 TD14 SW65/2', 10], ['T10SW65/2BIS', 10], ['T10S65/2', 10]]) {
      const a = normalizeazaRandBuletin(c, t), b = normalizeazaRandBuletin(codSuduraExport(c, t), t)
      expect([c, b.stare, b.cod, b.remediere]).toEqual([c, 'ok', a.cod, a.remediere])
    }
  })
  it('centralizatorul pachetului (CENTRALIZATOR + IZOMETRIE) tipărește „T10 SW65/2”', async () => {
    const XLSX = XLSX_mod.default || XLSX_mod
    const el = (poz, sudura_cod, o = {}) => ({ id: 100 + poz, poz_in_pachet: poz, tip_rand: 'teava', lot: null, serie_unica: `S-${poz}`, tip: 'L', dimensiune: 'DN300x8',
      sarja: 'SJ', lungime_m: 12, sudura_cod, pm_cod: null, pa_ut_cod: null, ut_cod: null, observatii: null, ...o })
    const tevi = [el(1, 'T10SW65'), el(2, 'T10SW65/2'), el(3, 'T10S66/2'), el(4, 'T10SW61/3', { sudura_refacuta: true })]
    const bytes = await generateCentralizatorXlsx({ pachet: { id: 9, proiect_id: 1, tronson_id: 5, km_start_m: 0, cod_document_full: 'DOC-K', revizie: 0 },
      tronson: { id: 5, cod: 'T10' }, proiect: { nume: 'Probă' }, tevi })
    const wb = XLSX.read(bytes, { type: 'array', cellFormula: true })
    const iz = wb.Sheets.IZOMETRIE, c = wb.Sheets.CENTRALIZATOR
    const asteptat = ['T10 SW65', 'T10 SW65/2', 'T10S66/2', 'T10 SW61/3 R']
    expect([17, 18, 19, 20].map(n => iz[`BY${n}`]?.v)).toEqual(asteptat)
    expect([14, 15, 16, 17].map(n => c[`J${n}`]?.v)).toEqual(asteptat)
  })
})
