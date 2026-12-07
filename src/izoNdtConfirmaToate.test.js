// Teste pentru „Confirmă buletinele curate” (izoNdtConfirmaToate.js): eligibilitatea unei ciorne și bucla de confirmare în lot.
// Date inventate. Așteptările sunt scrise de mână (rândurile p_randuri, motivele), nu derivate din codul testat (L25).
import { describe, it, expect, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import {
  randuriInitialeCiorna, evalueazaCiorna, evalueazaCiorneTronson, confirmaCiorneInLot as confirmaLot, contextComplet, citireLocalaInitiala, amprentaSurse,
  motivFaraPrecompletare, precompletareLocala, cheiEliminateActive, MOTIVE_MANUALE,
} from './izoNdtConfirmaToate.js'
import { citesteJsonImport, citireLocalaPentruServer } from './izoNdtImportDosar.js'
import { coduriDinPachete } from './izoBuletineNdtLogica.js'

// ── fixturi: tronsonul T12 cu pachetul T12S125–T12S127; ciornele PA-UT ──
const TRONSON = 'T12'
// cheile izoNdt ale sudurilor din pachete, construite cum le construiește ecranul (executie_tevi.sudura_cod → coduriDinPachete)
const dinPachete = (coduri, tronson) => coduriDinPachete(coduri.map((c, i) => ({ id: i + 1, tip_rand: 'teava', sudura_cod: c })), tronson).chei
const PACHETE = dinPachete(['T12S125', 'T12S126', 'T12S127'], 'T12')
const CTX = (o = {}) => ({ coduriPachete: PACHETE, arhiva: [], eliminate: [], eroare: null, gata: true, ...o })
const BUL = (id, o = {}) => ({ id, metoda: 'PA-UT', numar: `40${id}`, data_buletin: '2026-10-28', stare: 'ciorna', versiune: 3, fisier_path: 'x.pdf', ...o })
const RAND = (cod, o = {}) => ({ cod_raw: cod, rezultat: 'acceptat', data_inspectie: '2026-10-20', start_mm: null, end_mm: null, lungime_mm: null, inaltime_mm: null, adancime_mm: null, observatii: null, ...o })
const CITIRE_AI = (id, randuri, o = {}) => ({ id, buletin_id: 1, tip: 'principal', stare: 'gata', model: 'm1', creat_la: '2026-12-01T10:00:00Z', cheie_idempotenta: null, eroare_cod: null,
  citire: { antet: { numar: '401', data: '2026-10-28', metoda: 'PA-UT', nr_randuri_tiparit: randuri.length }, randuri }, ...o })
const FARA_BROWSER = { intrari: [], invalide: 0, eroare: null }
const P_RAND = (cod, o = {}) => ({ cod_raw: cod, rezultat: 'acceptat', data_inspectie: '2026-10-20', start_mm: null, end_mm: null, lungime_mm: null, inaltime_mm: null, adancime_mm: null, observatii: null, ...o })

const evalueaza = ({ buletin = BUL(1), citiri = null, citiriAi = [], pastrate = FARA_BROWSER, context = CTX() } = {}) =>
  evalueazaCiorna({ buletin, tronsonCod: TRONSON, context, initiala: randuriInitialeCiorna({ buletin, citiri, citiriAi, pastrate }) })

// citirile locale din fixture-ul comun cu extractorul Python (tronsonul T1)
const IMPORT = citesteJsonImport(readFileSync(new URL('../scripts/ctc/ndt_import/fixtures/ndt_import_T1_sintetic.json', import.meta.url), 'utf8')).date.buletine
const CTX_T1 = (o = {}) => CTX({ coduriPachete: dinPachete(['T1S10', 'T1S11', 'T1S12', 'T1S20', 'T1S21', 'T1S22'], 'T1'), ...o })
const BUL_T1 = (id, i, o = {}) => BUL(id, { metoda: IMPORT[i].metoda, numar: IMPORT[i].numar, data_buletin: IMPORT[i].data, ...o })
const LOCALA = i => citireLocalaPentruServer(IMPORT[i], { jsonSha256: 'b'.repeat(64) })

describe('eligibilitatea unei ciorne (evalueazaCiorna + randuriInitialeCiorna)', () => {
  it('curată: citirea AI salvată, 0 erori, 0 avertismente → argumentele RPC cu versiunea citită și rândurile pregătite', () => {
    const e = evalueaza({ citiriAi: [CITIRE_AI(5, [RAND('T12S125'), RAND('T12S126', { rezultat: 'Admis' })])] })
    expect(e).toEqual({ eligibil: true, sursa: 'ai', args: { p_id: 1, p_versiune: 3, p_randuri: [P_RAND('T12S125'), P_RAND('T12S126')] } })
  })

  it('curată din citirea locală „local_sigur” păstrată la buletin (fără citiri AI)', () => {
    const b = BUL_T1(2, 1)
    const e = evalueazaCiorna({ buletin: b, tronsonCod: 'T1', context: CTX_T1(), initiala: randuriInitialeCiorna({ buletin: b, citiri: LOCALA(1), citiriAi: [], pastrate: FARA_BROWSER }) })
    expect(e.eligibil).toBe(true)
    expect(e.sursa).toBe('locala')
    expect(e.args.p_randuri).toEqual([
      { cod_raw: 'GAZPET TR1 S10', rezultat: 'acceptat', data_inspectie: '2025-10-01', start_mm: null, end_mm: null, lungime_mm: null, inaltime_mm: null, adancime_mm: null, observatii: null },
      { cod_raw: 'GAZPET TR1 S11R', rezultat: 'acceptat', data_inspectie: '2025-10-03', start_mm: null, end_mm: null, lungime_mm: null, inaltime_mm: null, adancime_mm: null, observatii: null },
      { cod_raw: 'GAZPET TR1 S12', rezultat: 'acceptat', data_inspectie: '2025-10-02', start_mm: null, end_mm: null, lungime_mm: null, inaltime_mm: null, adancime_mm: null, observatii: null },
    ])
  })

  it('fără citire: nicio citire locală, niciun rând sud_citiri → manual „fara_citire”', () => {
    expect(evalueaza()).toEqual({ eligibil: false, motiv: 'fara_citire' })
  })

  it('citire AI doar „in_curs” / „esuat” → manual (nu e o citire salvată)', () => {
    expect(evalueaza({ citiriAi: [CITIRE_AI(5, [RAND('T12S125')], { stare: 'in_curs', citire: null })] })).toEqual({ eligibil: false, motiv: 'citire_ai_neterminata' })
    expect(evalueaza({ citiriAi: [CITIRE_AI(5, [RAND('T12S125')], { stare: 'esuat' })] })).toEqual({ eligibil: false, motiv: 'citire_ai_neterminata' })
  })

  it('cu erori de format (rezultat necunoscut, dată invalidă) → manual „erori_format”', () => {
    expect(evalueaza({ citiriAi: [CITIRE_AI(5, [RAND('T12S125', { rezultat: 'poate' })])] })).toMatchObject({ eligibil: false, motiv: 'erori_format', nr: 1 })
    expect(evalueaza({ citiriAi: [CITIRE_AI(5, [RAND('T12S125', { data_inspectie: '31.02.2026' })])] })).toMatchObject({ eligibil: false, motiv: 'erori_format' })
    expect(evalueaza({ citiriAi: [CITIRE_AI(5, [])] })).toMatchObject({ eligibil: false, motiv: 'erori_format' })   // niciun rând
  })

  it('cu avertismente → manual „avertismente” (sudură lipsă din pachete, total tipărit diferit, citire parțială, număr diferit, respins fără R)', () => {
    const av = x => expect(x).toMatchObject({ eligibil: false, motiv: 'avertismente' })
    av(evalueaza({ citiriAi: [CITIRE_AI(5, [RAND('T12S999')])] }))
    const tiparitDiferit = CITIRE_AI(5, [RAND('T12S125')]); tiparitDiferit.citire.antet.nr_randuri_tiparit = 2
    av(evalueaza({ citiriAi: [tiparitDiferit] }))
    const partiala = CITIRE_AI(5, [RAND('T12S125')]); partiala.citire.partial = true
    av(evalueaza({ citiriAi: [partiala] }))
    const altNumar = CITIRE_AI(5, [RAND('T12S125')]); altNumar.citire.antet.numar = '999'
    av(evalueaza({ citiriAi: [altNumar] }))
    av(evalueaza({ citiriAi: [CITIRE_AI(5, [RAND('T12S125', { rezultat: 'respins' })])] }))
    av(evalueaza({ citiriAi: [CITIRE_AI(5, [RAND('T12S125', { data_inspectie: '' })])] }))
  })

  it('citirea locală cu rânduri „de verificat” (indicații multiple) → avertismente, nu curată', () => {
    const b = BUL_T1(2, 0)
    const e = evalueazaCiorna({ buletin: b, tronsonCod: 'T1', context: CTX_T1(), initiala: randuriInitialeCiorna({ buletin: b, citiri: LOCALA(0), citiriAi: [], pastrate: FARA_BROWSER }) })
    expect(e).toMatchObject({ eligibil: false, motiv: 'avertismente' })
  })

  it('context incomplet (pachete / arhivă / eliminate necitite, eroare, încă în citire) → nimic eligibil, nici ciorna curată', () => {
    const citiriAi = [CITIRE_AI(5, [RAND('T12S125')])]
    expect(evalueaza({ citiriAi }).eligibil).toBe(true)   // martorul: aceeași ciornă, cu contextul complet
    for (const context of [CTX({ coduriPachete: null }), CTX({ arhiva: null }), CTX({ eliminate: null }), CTX({ eroare: 'arhivă: timeout' }), CTX({ gata: false }), null]) {
      expect(evalueaza({ citiriAi, context })).toEqual({ eligibil: false, motiv: 'context_incomplet' })
    }
  })

  it('o a doua citire AI mai nouă (comparația cere omul) → manual; mai veche → se ignoră, ca în detaliu', () => {
    const alt = CITIRE_AI(6, [RAND('T12S125')], { tip: 'alternativ' })
    expect(evalueaza({ citiriAi: [CITIRE_AI(5, [RAND('T12S125')]), alt] })).toEqual({ eligibil: false, motiv: 'doua_citiri' })
    expect(evalueaza({ citiriAi: [{ ...alt, id: 4 }, CITIRE_AI(5, [RAND('T12S125')])] }).eligibil).toBe(true)
  })

  it('cerere AI păstrată în browser (sau stocarea nu se poate citi) → manual: detaliul o reconciliază', () => {
    const citiriAi = [CITIRE_AI(5, [RAND('T12S125')])]
    expect(evalueaza({ citiriAi, pastrate: { intrari: [{ cerere: 'x' }], invalide: 0, eroare: null } })).toEqual({ eligibil: false, motiv: 'cerere_browser' })
    expect(evalueaza({ citiriAi, pastrate: { intrari: [], invalide: 0, eroare: 'SecurityError' } })).toEqual({ eligibil: false, motiv: 'cerere_browser' })
    expect(evalueaza({ citiriAi, pastrate: null })).toEqual({ eligibil: false, motiv: 'cerere_browser' })
  })

  it('citire locală „local_sigur” + citire AI pe server → AI-ul are prioritate (ca în detaliu); local + AI neterminat → manual', () => {
    const b = BUL_T1(2, 1, { numar: '401', data_buletin: '2026-10-28', metoda: 'PA-UT' })
    const loc = citireLocalaPentruServer({ ...IMPORT[1], numar: '401', data: '2026-10-28', metoda: 'PA-UT' }, {})
    const i1 = randuriInitialeCiorna({ buletin: b, citiri: loc, citiriAi: [CITIRE_AI(5, [RAND('T12S125')])], pastrate: FARA_BROWSER })
    expect(i1.sursa).toBe('ai')
    const i2 = randuriInitialeCiorna({ buletin: b, citiri: loc, citiriAi: [CITIRE_AI(5, [RAND('T12S125')], { stare: 'in_curs' })], pastrate: FARA_BROWSER })
    expect(i2).toEqual({ sursa: null, motiv: 'citire_ai_neterminata' })
  })

  it('citire locală nesigură („ai_necesar”) fără AI → manual; citire locală a altui buletin → manual; rândul citiri necitit → „necitit”', () => {
    const b = BUL_T1(3, 2)
    expect(randuriInitialeCiorna({ buletin: b, citiri: LOCALA(2), citiriAi: [], pastrate: FARA_BROWSER })).toEqual({ sursa: null, motiv: 'citire_locala_nesigura' })
    expect(randuriInitialeCiorna({ buletin: BUL_T1(3, 1, { numar: '999' }), citiri: LOCALA(1), citiriAi: [], pastrate: FARA_BROWSER })).toEqual({ sursa: null, motiv: 'citire_locala_eroare' })
    expect(randuriInitialeCiorna({ buletin: b, citiri: undefined, citiriAi: [], pastrate: FARA_BROWSER })).toEqual({ sursa: null, motiv: 'necitit' })
    expect(randuriInitialeCiorna({ buletin: b, citiri: null, citiriAi: null, pastrate: FARA_BROWSER })).toEqual({ sursa: null, motiv: 'necitit' })
  })

  it('nu e ciornă / versiune necunoscută → nu se atinge', () => {
    const citiriAi = [CITIRE_AI(5, [RAND('T12S125')])]
    expect(evalueaza({ buletin: BUL(1, { stare: 'confirmat' }), citiriAi })).toEqual({ eligibil: false, motiv: 'nu_e_ciorna' })
    expect(evalueaza({ buletin: BUL(1, { versiune: null }), citiriAi })).toEqual({ eligibil: false, motiv: 'versiune' })
  })
})

describe('funcțiile comune cu detaliul (L19)', () => {
  it('motivFaraPrecompletare: eroare > citiri AI > cerere în browser > nimic', () => {
    expect(motivFaraPrecompletare({ eroareCitiriAi: 'x', nrCitiriAi: 1 })).toMatch(/nu s-au putut verifica \(x\)/)
    expect(motivFaraPrecompletare({ nrCitiriAi: 1, pastrate: FARA_BROWSER })).toMatch(/are deja o citire AI/)
    expect(motivFaraPrecompletare({ nrCitiriAi: 0, pastrate: { intrari: [{}], eroare: null } })).toMatch(/în acest browser/)
    expect(motivFaraPrecompletare({ nrCitiriAi: 0, pastrate: FARA_BROWSER })).toBeNull()
  })
  it('citireLocalaInitiala: eroarea de citire și citirea altui buletin cad pe memoria importului (doar a acestui buletin)', () => {
    const b = BUL_T1(2, 1)
    const mem = { stare: 'local_sigur', antet: { metoda: b.metoda, data: b.data_buletin, numar: ` ${b.numar.toLowerCase()} ` }, randuri: [] }
    expect(citireLocalaInitiala({ buletin: b, eroare: 'timeout', memorie: mem })).toMatchObject({ citire: mem, dinServer: false })
    expect(citireLocalaInitiala({ buletin: b, citiri: LOCALA(1) })).toMatchObject({ dinServer: true, eroare: null })
    expect(citireLocalaInitiala({ buletin: b, citiri: LOCALA(3), memorie: { ...mem, antet: { ...mem.antet, numar: 'alt' } } })).toMatchObject({ citire: null, dinServer: false })
  })
  it('precompletareLocala doar pentru „local_sigur” fără motiv de oprire; cheiEliminateActive: doar cele active, null = necitite', () => {
    const loc = citireLocalaInitiala({ buletin: BUL_T1(2, 1), citiri: LOCALA(1) }).citire
    expect(precompletareLocala(loc).randuri).toHaveLength(3)
    expect(precompletareLocala(loc, { faraPrecompletare: 'are AI' })).toBeNull()
    expect(cheiEliminateActive([{ cheie: 'T12S1', activ: true }, { cheie: 'T12S2', activ: false }])).toEqual(['T12S1'])
    expect(cheiEliminateActive(null)).toBeNull()
  })
  it('contextComplet cere Set + liste, fără eroare', () => {
    expect(contextComplet(CTX())).toBe(true)
    expect(contextComplet(CTX({ coduriPachete: ['T12S125'] }))).toBe(false)
  })
})

describe('evalueazaCiorneTronson: împărțirea pe curate și manuale', () => {
  const buletine = [BUL(3), BUL(1), BUL(2), BUL(4, { stare: 'confirmat' }), BUL(5, { stare: 'anulat' }), BUL(6)]
  const citiriAi = new Map([
    [1, [CITIRE_AI(11, [RAND('T12S125')])]],
    [2, [CITIRE_AI(12, [RAND('T12S999')])]],
    [3, [CITIRE_AI(13, [RAND('T12S126')], { buletin_id: 3, citire: { antet: { numar: '403', data: '2026-10-28', metoda: 'PA-UT', nr_randuri_tiparit: 1 }, randuri: [RAND('T12S126')] } })]],
  ])
  const citiri = new Map([[1, null], [2, null], [3, null], [6, null]])
  it('curatele în ordinea id-ului; restul pe motive; confirmatele / anulatele nu contează', () => {
    const r = evalueazaCiorneTronson({ buletine, tronsonCod: TRONSON, context: CTX(), citiri, citiriAi, pastrate: () => FARA_BROWSER })
    expect(r.ciorne).toBe(4)
    expect(r.contextComplet).toBe(true)
    expect(r.eligibile.map(x => x.buletin.id)).toEqual([1, 3])
    expect(r.eligibile.map(x => x.args.p_versiune)).toEqual([3, 3])
    expect(Object.fromEntries(Object.entries(r.manuale).map(([k, v]) => [k, v.map(b => b.id)]))).toEqual({ avertismente: [2], fara_citire: [6] })
  })
  it('citirile ciornelor necitite (Map lipsă) sau context incomplet → toate „context_incomplet”', () => {
    for (const x of [{ citiri: null }, { citiriAi: null }, { context: CTX({ arhiva: null }) }]) {
      const r = evalueazaCiorneTronson({ buletine, tronsonCod: TRONSON, context: CTX(), citiri, citiriAi, pastrate: () => FARA_BROWSER, ...x })
      expect(r.eligibile).toEqual([])
      expect(r.manuale.context_incomplet.map(b => b.id)).toEqual([1, 2, 3, 6])
    }
  })
  it('fiecare motiv are o etichetă afișată', () => {
    for (const k of ['context_incomplet', 'fara_citire', 'erori_format', 'avertismente', 'doua_citiri', 'cerere_browser', 'citire_ai_neterminata', 'citire_locala_nesigura', 'citire_locala_eroare', 'citire_format', 'necitit', 'versiune']) {
      expect(typeof MOTIVE_MANUALE[k]).toBe('string')
    }
  })
})

describe('amprentaSurse (r1 P1): ce s-a verificat, comparabil înainte / după scriere', () => {
  const ARH = (buletin_id, nr, rezultat = 'acceptat') => ({ tronson: 12, nr, sufix: '', refacuta: false, remediere: 0, rezultat, data_inspectie: '2026-10-20',
    metoda: 'PM', numar: `9${buletin_id}`, data_buletin: '2026-10-21', buletin_id, buletin_stare: 'confirmat', are_pdf: true })
  const S = (o = {}) => ({ context: CTX({ arhiva: [ARH(7, 125)], eliminate: ['T12S1'] }), citiri: new Map([[1, null]]), citiriAi: new Map([[1, [CITIRE_AI(5, [RAND('T12S125')])]]]), ...o })
  const a0 = amprentaSurse(S(), 1)
  it('aceleași surse (și în altă ordine) → aceeași amprentă; rândurile buletinului însuși în arhivă (după confirmare) nu contează', () => {
    expect(typeof a0).toBe('string')
    expect(amprentaSurse(S({ context: CTX({ arhiva: [ARH(1, 125), ARH(7, 125), ARH(1, 126)], eliminate: ['T12S1'] }) }), 1)).toBe(a0)
  })
  it('o citire AI nouă, alt rezultat în arhiva altui buletin, pachete / eliminate schimbate, citirea locală schimbată → altă amprentă', () => {
    expect(amprentaSurse(S({ citiriAi: new Map([[1, [CITIRE_AI(5, [RAND('T12S125')]), CITIRE_AI(6, [RAND('T12S126')])]]]) }), 1)).not.toBe(a0)
    expect(amprentaSurse(S({ context: CTX({ arhiva: [ARH(7, 125, 'respins')], eliminate: ['T12S1'] }) }), 1)).not.toBe(a0)
    expect(amprentaSurse(S({ context: CTX({ arhiva: [ARH(7, 125)], eliminate: [] }) }), 1)).not.toBe(a0)
    expect(amprentaSurse(S({ context: CTX({ arhiva: [ARH(7, 125)], eliminate: ['T12S1'], coduriPachete: dinPachete(['T12S125'], 'T12') }) }), 1)).not.toBe(a0)
    expect(amprentaSurse(S({ citiri: new Map([[1, { format: 'x' }]]) }), 1)).not.toBe(a0)
  })
  it('surse necitite complet → null', () => {
    expect(amprentaSurse(S({ context: CTX({ arhiva: null }) }), 1)).toBeNull()
    expect(amprentaSurse(S({ citiri: new Map() }), 1)).toBeNull()
    expect(amprentaSurse(S({ citiriAi: null }), 1)).toBeNull()
  })
})

describe('confirmaCiorneInLot: pe rând, recitire înainte, oprire la prima problemă', () => {
  const ARGS = id => ({ p_id: id, p_versiune: 3, p_randuri: [P_RAND('T12S125')] })
  const LISTA = [1, 2, 3].map(id => ({ buletin: BUL(id), args: ARGS(id) }))
  const ok = id => ({ eligibil: true, args: ARGS(id), amprenta: `A${id}` })
  const confirmaCiorneInLot = o => confirmaLot({ verificaDupa: async id => `A${id}`, ...o })

  it('toate trec: recitire → scriere → verificare după, strict secvențial, cu argumentele arătate', async () => {
    const jurnal = []
    const r = await confirmaCiorneInLot({
      lista: LISTA, valid: () => true,
      reevalueaza: async id => { jurnal.push(`citeste ${id}`); return ok(id) },
      scrie: async a => { jurnal.push(`scrie ${a.p_id}`); return { data: 1, error: null } },
      verificaDupa: async id => { jurnal.push(`dupa ${id}`); return `A${id}` },
    })
    expect(r).toEqual({ reusite: 3, oprit: null })
    expect(jurnal).toEqual(['citeste 1', 'scrie 1', 'dupa 1', 'citeste 2', 'scrie 2', 'dupa 2', 'citeste 3', 'scrie 3', 'dupa 3'])
  })

  it('r1 P1: sursele s-au schimbat în timpul confirmării (amprenta de după ≠ cea de dinainte) → buletinul semnalat, oprire', async () => {
    const scrie = vi.fn(async () => ({ data: 1, error: null }))
    const r = await confirmaCiorneInLot({ lista: LISTA, valid: () => true, reevalueaza: async id => ok(id), scrie, verificaDupa: async id => (id === 1 ? 'B1' : `A${id}`) })
    expect(r).toMatchObject({ reusite: 1, oprit: 'sursa_schimbata' })
    expect(r.buletin.id).toBe(1)
    expect(scrie).toHaveBeenCalledTimes(1)
    const r2 = await confirmaCiorneInLot({ lista: LISTA, valid: () => true, reevalueaza: async id => ok(id), scrie: async () => ({ data: 1, error: null }), verificaDupa: async () => { throw new Error('timeout') } })
    expect(r2).toMatchObject({ reusite: 1, oprit: 'dupa', mesaj: 'timeout' })
    const r3 = await confirmaCiorneInLot({ lista: LISTA, valid: () => true, reevalueaza: async id => ok(id), scrie: async () => ({ data: 1, error: null }), verificaDupa: async () => null })
    expect(r3).toMatchObject({ reusite: 1, oprit: 'sursa_schimbata' })
  })

  it('fără amprentă înaintea scrierii → nimic trimis', async () => {
    const scrie = vi.fn(async () => ({ data: 1, error: null }))
    const r = await confirmaCiorneInLot({ lista: LISTA, valid: () => true, reevalueaza: async id => ({ ...ok(id), amprenta: null }), scrie })
    expect(r).toMatchObject({ reusite: 0, oprit: 'recitire' })
    expect(scrie).not.toHaveBeenCalled()
  })

  it('conflict de versiune la al doilea → oprire; primul rămâne confirmat, al treilea nu se trimite', async () => {
    const scrie = vi.fn(async a => (a.p_id === 2 ? { data: null, error: { code: '40001', message: 'versiune' }, status: 409 } : { data: 1, error: null }))
    const r = await confirmaCiorneInLot({ lista: LISTA, valid: () => true, reevalueaza: async id => ok(id), scrie })
    expect(r).toMatchObject({ reusite: 1, oprit: 'eroare', tip: 'versiune' })
    expect(r.buletin.id).toBe(2)
    expect(scrie.mock.calls.map(c => c[0].p_id)).toEqual([1, 2])
  })

  it('rezultat necunoscut (excepție / 5xx) → oprire fără retrimitere', async () => {
    const scrie = vi.fn(async a => { if (a.p_id === 1) throw new Error('Failed to fetch'); return { data: 1, error: null } })
    const r = await confirmaCiorneInLot({ lista: LISTA, valid: () => true, reevalueaza: async id => ok(id), scrie })
    expect(r).toMatchObject({ reusite: 0, oprit: 'eroare', tip: 'necunoscut' })
    expect(scrie).toHaveBeenCalledTimes(1)
    const s5 = vi.fn(async () => ({ data: null, error: { code: 'XX000', message: 'boom' }, status: 503 }))
    expect(await confirmaCiorneInLot({ lista: LISTA, valid: () => true, reevalueaza: async id => ok(id), scrie: s5 })).toMatchObject({ reusite: 0, tip: 'necunoscut' })
    expect(s5).toHaveBeenCalledTimes(1)
    const gol = vi.fn(async () => undefined)
    expect(await confirmaCiorneInLot({ lista: LISTA, valid: () => true, reevalueaza: async id => ok(id), scrie: gol })).toMatchObject({ reusite: 0, tip: 'necunoscut' })
  })

  it('starea recitită diferă (nu mai e curată / alte rânduri / altă versiune) → oprire fără scriere', async () => {
    for (const reev of [
      async () => ({ eligibil: false, motiv: 'avertismente' }),
      async id => ({ eligibil: true, args: { ...ARGS(id), p_versiune: 4 } }),
      async id => ({ eligibil: true, args: { ...ARGS(id), p_randuri: [P_RAND('T12S126')] } }),
    ]) {
      const scrie = vi.fn(async () => ({ data: 1, error: null }))
      const r = await confirmaCiorneInLot({ lista: LISTA, valid: () => true, reevalueaza: reev, scrie })
      expect(r).toMatchObject({ reusite: 0, oprit: 'schimbat' })
      expect(scrie).not.toHaveBeenCalled()
    }
  })

  it('recitirea picată → oprire, nimic trimis pentru acel buletin', async () => {
    const scrie = vi.fn(async () => ({ data: 1, error: null }))
    const r = await confirmaCiorneInLot({ lista: LISTA, valid: () => true, reevalueaza: async () => { throw new Error('timeout') }, scrie })
    expect(r).toMatchObject({ reusite: 0, oprit: 'recitire', mesaj: 'timeout' })
    expect(scrie).not.toHaveBeenCalled()
  })

  it('ecranul s-a schimbat în timpul recitirii → nu se mai scrie nimic', async () => {
    let viu = true
    const scrie = vi.fn(async () => ({ data: 1, error: null }))
    const r = await confirmaCiorneInLot({ lista: LISTA, valid: () => viu, reevalueaza: async id => { viu = false; return ok(id) }, scrie })
    expect(r).toEqual({ reusite: 0, oprit: 'ecran' })
    expect(scrie).not.toHaveBeenCalled()
  })
})
