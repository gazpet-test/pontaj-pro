// Registrul de profiluri de raport WinMentor (supabase/functions/_shared/rapoarte/registru.mjs, felia F1 din docs/FINANCIAR/WINMENTOR_IMPORT.md §1 / §5) și
// alegerea parserului prin registru în contabExpertHandler.mjs. Fișiere SINTETICE construite cu xlsx-js-style (aceeași structură SheetJS ca în edge); fără date
// reale. Semnătura așteptată e calculată AICI, independent de cod: textul antetului scris de mână din spec v5.1 §5.1 + sha256 din node:crypto.
import { describe, it, expect } from 'vitest'
import { createHash } from 'node:crypto'
import * as XLSX_mod from 'xlsx-js-style'
import { detecteaza, valideazaRegistru, formaWorkbook, verificaTipSubiect, raportDetectie, PROFILURI, MOTIVE, ALGORITM_SEMNATURA } from '../supabase/functions/_shared/rapoarte/registru.mjs'
import { parseazaWorkbook, loturi, ANTET_1, ANTET_2, PARSER_VERSIUNE, TIP_SUBIECT, SEMNATURA_ANTET } from '../supabase/functions/_shared/wmeAnalizaDescriptiva.mjs'
import { propune, CAPABILITATE_PROPUNE } from '../supabase/functions/_shared/contabExpertHandler.mjs'

const XLSX = XLSX_mod.default ?? XLSX_mod
const NBSP = String.fromCharCode(160)
// antetul din spec §5.1, scris de mână (NU din constantele parserului)
const SPEC_1 = ['Nr', '', 'Document', '.Parteneri', '.Articole stoc', '.Gestiuni', '.CONTRACT', 'Inca', 'drare', '.TRONSON', '.Plan conturi', '.Personal']
const SPEC_2 = ['crt', 'Nr', 'Data', '', '', '', '', 'Venit', 'Chelt', '', '', '']
const shaHex = t => createHash('sha256').update(Buffer.from(t, 'utf8')).digest('hex')
const semnaturaIndependenta = (antet, coloane = 12, foi = 1) => shaHex(JSON.stringify({ algoritm: 'antet_v1', foi_vizibile: foi, coloane, antet }))

const R = (nr, extra = {}) => Object.assign([nr, 'F' + nr, '0' + ((nr % 9) + 1) + '.10.2026', 'FURNIZOR ' + nr, 'ARTICOL', 'GESTIUNE', 'ORSOVA', null, 100, null, '628', null], extra)
function octeti(aoa, foi = []) {
  const wb = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(aoa), 'Sheet1')
  for (const f of foi) XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(f.aoa || [['x']]), f.nume)
  if (foi.length) wb.Workbook = { Sheets: [{ Hidden: 0 }, ...foi.map(f => ({ Hidden: f.hidden ? 1 : 0 }))] }
  return new Uint8Array(XLSX.write(wb, { type: 'array', bookType: 'xlsx' }))
}
const citeste = b => XLSX.read(b, { type: 'array', cellStyles: true, cellNF: true })
const wbDin = (aoa, foi) => citeste(octeti(aoa, foi))
const BUN = [[...SPEC_1], [...SPEC_2], R(1), R(2, { 8: 50.25 }), R(3, { 7: 10, 8: null })]

describe('registrul: un singur profil, semnătura din forma parserului', () => {
  it('registrul livrat trece validarea; un singur profil activ, familia miscari_dimensiuni', async () => {
    expect(await valideazaRegistru(PROFILURI)).toEqual({ ok: true, erori: [] })
    expect(PROFILURI.length).toBe(1)
    expect(PROFILURI[0]).toMatchObject({ cod_parser: 'wme_analiza_descriptiva_v1', familie: 'miscari_dimensiuni', versiune: 1, stare: 'activ', tip_subiect: 'analiza_descriptiva' })
    expect(PROFILURI[0].cod_parser).toBe(PARSER_VERSIUNE)
    expect(PROFILURI[0].forma).toBe(SEMNATURA_ANTET)             // o singură sursă: forma exportată de parser
    expect(PROFILURI[0].parseaza).toBe(parseazaWorkbook)
    expect(ALGORITM_SEMNATURA).toBe('antet_v1')
  })
  it('semnătura scrisă în registru = sha256 calculat independent din textul spec-ului (B1 gol) + varianta B1 = „Document”', () => {
    expect(PROFILURI[0].semnatura_sha256).toBe(semnaturaIndependenta([SPEC_1, SPEC_2]))
    expect(PROFILURI[0].variante_sha256).toEqual([semnaturaIndependenta([SPEC_1.map((v, i) => (i === 1 ? 'Document' : v)), SPEC_2])])
    // constantele parserului au același text ca spec-ul (altfel registrul și parserul ar diverge)
    expect([...ANTET_1]).toEqual(SPEC_1); expect([...ANTET_2]).toEqual(SPEC_2)
  })
  it('semnătura e stabilă: același fișier de două ori, alte rânduri de date, alt număr de rânduri → aceeași; e cea din registru', async () => {
    const a = await detecteaza(wbDin(BUN)), b = await detecteaza(wbDin(BUN))
    const c = await detecteaza(wbDin([[...SPEC_1], [...SPEC_2], R(7, { 3: 'ALT FURNIZOR', 8: 1.5 })]))
    expect(a).toBe(PROFILURI[0]); expect(b).toBe(PROFILURI[0]); expect(c).toBe(PROFILURI[0])
    const f = formaWorkbook(wbDin(BUN))
    expect(f).toMatchObject({ foi: 1, foi_vizibile: 1, coloane: 12 })
    expect(shaHex(JSON.stringify({ algoritm: 'antet_v1', foi_vizibile: f.foi_vizibile, coloane: f.coloane, antet: f.antet }))).toBe(PROFILURI[0].semnatura_sha256)
  })
  it('normalizarea din spec §5.1: spații la capete, NBSP, spații multiple → același profil (și parserul acceptă fișierul)', async () => {
    const a1 = [...SPEC_1]; a1[4] = '  .Articole' + NBSP + NBSP + 'stoc '; a1[10] = '.Plan   conturi'; a1[0] = NBSP + 'Nr'
    const a2 = [...SPEC_2]; a2[7] = ' Venit  '; a2[3] = '   ' + NBSP        // celulă doar cu spații / NBSP = goală (D2 e gol în spec)
    const wb = wbDin([a1, a2, R(1)])
    expect(await detecteaza(wb)).toBe(PROFILURI[0])
    expect(parseazaWorkbook(wb, { sha256: 'a'.repeat(64) }).ok).toBe(true)      // parserul normalizează la fel
  })
  it('B2 gol (doar spații) sau „V enit” → FORMAT_NECUNOSCUT, nu potrivire aproximativă', async () => {
    const a2 = [...SPEC_2]; a2[1] = '   '
    expect((await detecteaza(wbDin([[...SPEC_1], a2, R(1)]))).eroare).toBe('FORMAT_NECUNOSCUT')
    const b2 = [...SPEC_2]; b2[7] = 'V enit'
    expect((await detecteaza(wbDin([[...SPEC_1], b2, R(1)]))).eroare).toBe('FORMAT_NECUNOSCUT')
  })
})

describe('detecția: format necunoscut, ambiguu, registru invalid', () => {
  it('antet schimbat (majuscule, literă, coloană lipsă / în plus) → FORMAT_NECUNOSCUT cu semnătura găsită + numărători', async () => {
    const cazuri = [
      [[SPEC_1.map((v, i) => (i === 6 ? '.Contract' : v)), SPEC_2, R(1)], 12],                 // majuscule schimbate
      [[SPEC_1.map((v, i) => (i === 7 ? 'Incas' : v)), SPEC_2, R(1)], 12],
      [[SPEC_1.slice(0, 11), SPEC_2.slice(0, 11), R(1).slice(0, 11)], 11],                      // coloană lipsă
    ]
    for (const [aoa, coloane] of cazuri) {
      const r = await detecteaza(wbDin(aoa))
      expect(r.eroare).toBe('FORMAT_NECUNOSCUT')
      expect(r.semnatura).toMatch(/^[0-9a-f]{64}$/)
      expect(r.semnatura).not.toBe(PROFILURI[0].semnatura_sha256)
      expect(r).toMatchObject({ nr_foi: 1, nr_foi_vizibile: 1, nr_coloane: coloane })
      expect(r.semnatura).toBe(semnaturaIndependenta([aoa[0], aoa[1]], coloane))
    }
    const r = await detecteaza(wbDin([[...SPEC_1, 'Extra'], [...SPEC_2], R(1)]))
    expect(r).toMatchObject({ eroare: 'FORMAT_NECUNOSCUT', nr_coloane: 13 })
    expect(r.semnatura).toBe(semnaturaIndependenta([[...SPEC_1, 'Extra'], [...SPEC_2, '']], 13))   // semnătura raportată = cea calculată independent
  })
  it('o celulă nevidă în afara A–L (oriunde în foaie) sau două foi vizibile → FORMAT_NECUNOSCUT; o foaie ascunsă nu schimbă semnătura (o refuză parserul)', async () => {
    const r1 = await detecteaza(wbDin([[...SPEC_1], [...SPEC_2], R(1), [...R(2), 'nota']]))
    expect(r1).toMatchObject({ eroare: 'FORMAT_NECUNOSCUT', nr_coloane: 13 })
    const r2 = await detecteaza(wbDin(BUN, [{ nume: 'Foaia2' }]))
    expect(r2).toMatchObject({ eroare: 'FORMAT_NECUNOSCUT', nr_foi: 2, nr_foi_vizibile: 2 })
    const wb3 = wbDin(BUN, [{ nume: 'Ascunsa', hidden: true }])
    expect(await detecteaza(wb3)).toBe(PROFILURI[0])
    expect(parseazaWorkbook(wb3, { sha256: 'a'.repeat(64) })).toMatchObject({ ok: false, motiv: expect.stringMatching(/foi ascunse/) })
  })
  it('workbook fără structură → FORMAT_NECUNOSCUT cu semnătură nulă', async () => {
    expect(await detecteaza(null)).toEqual({ eroare: 'FORMAT_NECUNOSCUT', semnatura: null, nr_foi: 0, nr_foi_vizibile: 0, nr_coloane: 0 })
    expect((await detecteaza({ SheetNames: [], Sheets: {} })).eroare).toBe('FORMAT_NECUNOSCUT')
  })
  const copie = (p, extra) => Object.freeze({ ...p, ...extra })
  it('două profiluri cu aceeași semnătură: registrul refuză coliziunea; fișierul potrivit → AMBIGUU, oricare altul → REGISTRU_INVALID', async () => {
    const reg = Object.freeze([PROFILURI[0], copie(PROFILURI[0], { cod_parser: 'wme_analiza_descriptiva_v9', versiune: 9 })])
    const v = await valideazaRegistru(reg)
    expect(v.ok).toBe(false)
    expect(v.erori).toContainEqual({ cod: 'COLIZIUNE', cod_parser: 'wme_analiza_descriptiva_v9', cu: 'wme_analiza_descriptiva_v1' })
    expect(await detecteaza(wbDin(BUN), { profiluri: reg })).toMatchObject({ eroare: 'AMBIGUU', semnatura: PROFILURI[0].semnatura_sha256 })
    expect((await detecteaza(wbDin([[...SPEC_1.slice(0, 11)], [...SPEC_2.slice(0, 11)], R(1).slice(0, 11)]), { profiluri: reg })).eroare).toBe('REGISTRU_INVALID')
  })
  it('coliziunea cu un profil RETRAS e refuzată la fel; un profil doar retras nu recunoaște nimic', async () => {
    const reg = Object.freeze([PROFILURI[0], copie(PROFILURI[0], { cod_parser: 'wme_vechi_v0', stare: 'retras' })])
    expect((await valideazaRegistru(reg)).erori.map(e => e.cod)).toEqual(['COLIZIUNE', 'COLIZIUNE'])   // semnătura principală + varianta
    expect((await detecteaza(wbDin(BUN), { profiluri: reg })).eroare).toBe('REGISTRU_INVALID')        // un singur activ potrivit, dar registrul e invalid
    const doarRetras = Object.freeze([copie(PROFILURI[0], { stare: 'retras' })])
    expect(await valideazaRegistru(doarRetras)).toEqual({ ok: true, erori: [] })
    expect((await detecteaza(wbDin(BUN), { profiluri: doarRetras })).eroare).toBe('FORMAT_NECUNOSCUT')
  })
  it('semnătură scrisă care nu corespunde formei, cod duplicat, câmpuri greșite → registru invalid (nu se procesează nimic)', async () => {
    const gresit = Object.freeze([copie(PROFILURI[0], { semnatura_sha256: 'b'.repeat(64) })])
    expect((await valideazaRegistru(gresit)).erori).toEqual([{ cod: 'SEMNATURA_NECONCORDANTA', cod_parser: PARSER_VERSIUNE }])
    expect((await detecteaza(wbDin(BUN), { profiluri: gresit })).eroare).toBe('REGISTRU_INVALID')
    const faraVarianta = Object.freeze([copie(PROFILURI[0], { variante_sha256: [] })])
    expect((await valideazaRegistru(faraVarianta)).erori.map(e => e.cod)).toEqual(['SEMNATURA_NECONCORDANTA'])
    expect((await valideazaRegistru([PROFILURI[0], PROFILURI[0]])).erori.map(e => e.cod)).toEqual(['COD_DUPLICAT', 'COLIZIUNE', 'COLIZIUNE'])
    for (const extra of [{ stare: 'pilot' }, { familie: '' }, { versiune: 0 }, { parseaza: null }, { tip_subiect: 'Tip Liber' }, { forma: { ...SEMNATURA_ANTET, coloane: 11 } }]) {
      expect((await valideazaRegistru([copie(PROFILURI[0], extra)])).erori.map(e => e.cod)).toEqual(['PROFIL_INVALID'])
    }
    expect((await valideazaRegistru([])).ok).toBe(false)
  })
  it('tipul din subiect: lipsă = fără subiect; egal = potrivit; altul = nepotrivit', () => {
    expect(verificaTipSubiect(PROFILURI[0], null)).toBe('fara_subiect')
    expect(verificaTipSubiect(PROFILURI[0], TIP_SUBIECT)).toBe('potrivit')
    expect(verificaTipSubiect(PROFILURI[0], 'balanta_verificare')).toBe('nepotrivit')
  })
  it('raportDetectie: listă albă (cod, semnătură, numărători); orice alt câmp e ignorat', () => {
    expect(raportDetectie({ eroare: 'FORMAT_NECUNOSCUT', semnatura: 'c'.repeat(64), nr_foi: 1, nr_foi_vizibile: 1, nr_coloane: 12, antet: [['X']], text: 'y' }))
      .toEqual({ cod: 'FORMAT_NECUNOSCUT', semnatura: 'c'.repeat(64), nr_foi: 1, nr_foi_vizibile: 1, nr_coloane: 12 })
    expect(raportDetectie({ eroare: 'AMBIGUU', semnatura: 'nu e hex', nr_foi: -1 })).toEqual({ cod: 'AMBIGUU', semnatura: null, nr_foi: null, nr_foi_vizibile: null, nr_coloane: null })
  })
})

// handler-ul cu dependențele simulate (ca în contabExpertHandler.test.js)
const UID = '00000000-0000-4000-8000-00000000c0de', CER = 'a0000000-0000-4000-8000-000000000001'
function deps(rpc = {}) {
  const apeluri = [], sterse = [], urcate = []
  return {
    apeluri, sterse, urcate,
    getUser: async () => ({ data: { user: { id: UID } } }),
    profil: async () => ({ data: { is_owner: false } }),
    acces: async () => ({ data: [{ module: CAPABILITATE_PROPUNE, access_level: 'editor' }] }),
    sha256: async b => createHash('sha256').update(b).digest(),
    uuid: () => '11111111-1111-4111-8111-111111111111',
    urca: async (bucket, cale, b) => { urcate.push({ bucket, cale, n: b.length }); return { error: null } },
    sterge: async (bucket, cale) => { sterse.push(cale); return { error: null } },
    rpcServer: async (nume, args) => { apeluri.push({ nume, args }); const f = rpc[nume]; return typeof f === 'function' ? f(args) : (f ?? { data: { ok: true } }) },
    citesteWorkbook: b => citeste(b),
  }
}
const RPC_OK = {
  contab_expert_intern_creeaza: { data: { ok: true, import_id: 7, stare: 'procesare', existent: false } },
  contab_expert_intern_adauga_sursa: args => ({ data: { ok: true, inserate: args.p_batch.length, existente: 0 } }),
  contab_expert_intern_sigileaza: { data: { ok: true, stare: 'propus', snapshot_hash: 'f'.repeat(64), nr_linii: 3, blocante: [], avertismente: [] } },
}
const cerere = (bytes, extra = {}) => ({ luna: '2026-10-01', varianta: 'final', cerere_id: CER, fisier_nume: 'export.xlsx', bytes, ...extra })

describe('handler-ul alege parserul prin registru', () => {
  it('fișierul valid iese IDENTIC: aceleași loturi și același manifest ca parserul direct (același sha), cu și fără tip din subiect', async () => {
    for (const [aoa, tip] of [[BUN, null], [BUN, TIP_SUBIECT], [[SPEC_1.map((v, i) => (i === 1 ? 'Document' : v)), [...SPEC_2], ...BUN.slice(2)], null]]) {
      const bytes = octeti(aoa)
      const sha = createHash('sha256').update(bytes).digest('hex')
      const direct = parseazaWorkbook(citeste(bytes), { sha256: sha })
      expect(direct.ok).toBe(true)
      const d = deps(RPC_OK)
      const r = await propune({ jwt: 'j', cerere: cerere(bytes, tip ? { tip_subiect: tip } : {}) }, d)
      expect(r.status).toBe(200); expect(r.body).toMatchObject({ cod: 'propus', import_id: 7, inserate: 3 })
      expect(d.apeluri.map(a => a.nume)).toEqual(['contab_expert_intern_creeaza', 'contab_expert_intern_adauga_sursa', 'contab_expert_intern_sigileaza'])
      expect(d.apeluri[0].args.p_sha256_fisier).toBe(sha)
      expect(d.apeluri.filter(a => a.nume === 'contab_expert_intern_adauga_sursa').map(a => a.args.p_batch)).toEqual(loturi(direct.linii))
      expect(d.apeluri.find(a => a.nume === 'contab_expert_intern_sigileaza').args.p_manifest).toEqual(direct.manifest)
      expect(d.sterse).toEqual([])
    }
  })
  it('format necunoscut: import invalid DURABIL, raport = doar cod + semnătură + numărători; fără text de antet sau rânduri de date; fișierul rămâne în bucket', async () => {
    const a1 = SPEC_1.map((v, i) => (i === 11 ? 'PERSOANA SINTETICA ANTET' : v))
    const bytes = octeti([a1, [...SPEC_2], R(1, { 3: 'PARTENER SINTETIC RAND', 11: 'NUME SINTETIC RAND' })])
    const d = deps(RPC_OK)
    const r = await propune({ jwt: 'j', cerere: cerere(bytes) }, d)
    expect(r.status).toBe(422); expect(r.body).toMatchObject({ ok: false, cod: 'INVALID', import_id: 7, motiv: MOTIVE.FORMAT_NECUNOSCUT })
    expect(d.apeluri.map(a => a.nume)).toEqual(['contab_expert_intern_creeaza', 'contab_expert_intern_invalideaza'])
    const inv = d.apeluri[1].args
    expect(inv).toMatchObject({ p_import_id: 7, p_motiv: MOTIVE.FORMAT_NECUNOSCUT, p_actor: UID, p_identitate_tehnica: 'edge:contab-expert-propune' })
    expect(Object.keys(inv.p_raport).sort()).toEqual(['cod', 'nr_coloane', 'nr_foi', 'nr_foi_vizibile', 'semnatura'])
    expect(inv.p_raport).toMatchObject({ cod: 'FORMAT_NECUNOSCUT', nr_foi: 1, nr_foi_vizibile: 1, nr_coloane: 12 })
    expect(inv.p_raport.semnatura).toBe(semnaturaIndependenta([a1, SPEC_2]))
    const tot = JSON.stringify([inv, r.body])
    for (const t of ['SINTETIC', '.Parteneri', 'Venit', 'ORSOVA', 'FURNIZOR', 'GESTIUNE']) expect(tot).not.toContain(t)
    expect(d.sterse).toEqual([])                                                       // dovada rămâne în bucket
    expect(d.urcate.length).toBe(1)
  })
  it('tip din subiect nepotrivit → import invalid durabil cu cod NEPOTRIVIT, fără loturi; tip cu formă greșită → 400 înainte de upload', async () => {
    const d = deps(RPC_OK)
    const r = await propune({ jwt: 'j', cerere: cerere(octeti(BUN), { tip_subiect: 'balanta_verificare' }) }, d)
    expect(r.status).toBe(422); expect(r.body).toMatchObject({ cod: 'INVALID', motiv: MOTIVE.NEPOTRIVIT })
    expect(d.apeluri.map(a => a.nume)).toEqual(['contab_expert_intern_creeaza', 'contab_expert_intern_invalideaza'])
    expect(d.apeluri[1].args.p_raport).toEqual({ cod: 'NEPOTRIVIT', cod_parser: PARSER_VERSIUNE, tip_detectat: TIP_SUBIECT, tip_subiect: 'balanta_verificare' })
    expect(d.sterse).toEqual([])
    const d2 = deps(RPC_OK)
    const r2 = await propune({ jwt: 'j', cerere: cerere(octeti(BUN), { tip_subiect: 'Balanta; DROP' }) }, d2)
    expect(r2).toMatchObject({ status: 400, body: { cod: 'cerere_invalida', camp: 'tip_subiect' } })
    expect(d2.urcate).toEqual([]); expect(d2.apeluri).toEqual([])
  })
  it('invalidarea cu rezultat necunoscut (5xx) rămâne „invalidare_neconfirmata” (L05), ca la refuzurile parserului', async () => {
    const d = deps({ ...RPC_OK, contab_expert_intern_invalideaza: { error: { status: 503 } } })
    const r = await propune({ jwt: 'j', cerere: cerere(octeti([SPEC_1.slice(0, 11), SPEC_2.slice(0, 11), R(1).slice(0, 11)])) }, d)
    expect(r).toMatchObject({ status: 503, body: { cod: 'invalidare_neconfirmata', import_id: 7 } })
  })
})
