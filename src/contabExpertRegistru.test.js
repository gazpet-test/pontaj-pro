// Registrul de profiluri de raport WinMentor (supabase/functions/_shared/rapoarte/registru.mjs, felia F1 din docs/FINANCIAR/WINMENTOR_IMPORT.md §1 / §5) și
// alegerea parserului prin registru în contabExpertHandler.mjs. Fișiere SINTETICE construite cu xlsx-js-style (aceeași structură SheetJS ca în edge); fără date
// reale. Semnătura așteptată e calculată AICI, independent de cod: textul antetului scris de mână din spec v5.1 §5.1 + sha256 din node:crypto.
import { describe, it, expect } from 'vitest'
import { createHash } from 'node:crypto'
import * as XLSX_mod from 'xlsx-js-style'
import { detecteaza, valideazaRegistru, formaWorkbook, verificaTipSubiect, raportDetectie, PROFILURI, MOTIVE, ALGORITM_SEMNATURA } from '../supabase/functions/_shared/rapoarte/registru.mjs'
import JSZip from 'jszip'
import { parseazaWorkbook, loturi, ANTET_1, ANTET_2, PARSER_VERSIUNE, TIP_SUBIECT, SEMNATURA_ANTET, raportInvalidSigur, TIPURI_INVALID, motivArhivaSigur, inspecteazaZip } from '../supabase/functions/_shared/wmeAnalizaDescriptiva.mjs'
import { propune, uuidObiect, CAPABILITATE_PROPUNE } from '../supabase/functions/_shared/contabExpertHandler.mjs'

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

// Jakarinos #1425 r1: P1 (text din rânduri în raportul de invalidare), P1 (tipul din subiect legat de cerere), P2 (invalidarea confirmată doar la data.ok === true)
const SECRET = 'PERSOANA SINTETICA TEST'
const fara = (obiect, texte) => { const s = JSON.stringify(obiect); for (const t of texte) expect(s).not.toContain(t) }
describe('P1: raportul de invalidare nu conține text din celule', () => {
  it('antet valid + rând neclasificabil cu un nume sintetic → INVALID; nici p_motiv, nici p_raport, nici răspunsul nu conțin textul', async () => {
    const bytes = octeti([[...SPEC_1], [...SPEC_2], R(1), [SECRET, 'ALT TEXT SINTETIC', 'AL TREILEA SINTETIC'], R(2)])
    const d = deps(RPC_OK)
    const r = await propune({ jwt: 'j', cerere: cerere(bytes) }, d)
    expect(r).toMatchObject({ status: 422, body: { ok: false, cod: 'INVALID', import_id: 7, motiv: 'rand necunoscut la 4' } })
    expect(d.apeluri.map(a => a.nume)).toEqual(['contab_expert_intern_creeaza', 'contab_expert_intern_invalideaza'])
    const inv = d.apeluri[1].args
    expect(inv.p_motiv).toBe('rand necunoscut la 4')
    expect(inv.p_raport).toEqual({ cod: 'PARSER_REFUZ', tip: 'RAND_NECUNOSCUT', rand: 4, probleme: ['rand necunoscut la 4'] })
    fara([inv, r.body], [SECRET, 'SINTETIC', 'FURNIZOR', 'ORSOVA', 'inceput'])
    // parserul direct păstrează motivul lui (diagnostic local), dar fără începutul rândului
    const p = parseazaWorkbook(citeste(bytes), { sha256: 'a'.repeat(64) })
    expect(p).toMatchObject({ ok: false, tip: 'RAND_NECUNOSCUT', detalii: { rand: 4 } }); fara(p, [SECRET])
  })
  it('sumă / dată / cont cu text sintetic în celulă → doar tipul + celula (H, C), fără valoarea din celulă', async () => {
    for (const [rand, tip, celula] of [[R(1, { 7: SECRET }), 'VENIT_INVALID', 'H3'], [R(1, { 8: '1.234 ' + SECRET }), 'CHELTUIALA_INVALIDA', 'I3'], [R(1, { 2: SECRET }), 'DATA_INVALIDA', 'C3'], [R(1, { 8: '1.234' }), 'CHELTUIALA_INVALIDA', 'I3']]) {
      const d = deps(RPC_OK)
      const r = await propune({ jwt: 'j', cerere: cerere(octeti([[...SPEC_1], [...SPEC_2], rand])) }, d)
      expect(r.status).toBe(422)
      const inv = d.apeluri.find(a => a.nume === 'contab_expert_intern_invalideaza').args
      expect(inv.p_raport).toMatchObject({ cod: 'PARSER_REFUZ', tip, rand: 3, celula })
      expect(Object.keys(inv.p_raport).sort()).toEqual(['celula', 'cod', 'probleme', 'rand', 'tip'])
      fara([inv, r.body], [SECRET, 'SINTETIC', '1.234'])
    }
  })
  it('excepția cititorului XLSX și mesajele BD la loturi (care pot repeta valori) nu intră în raport; doar codul / SQLSTATE / rândul', async () => {
    const d = deps(RPC_OK); d.citesteWorkbook = () => { throw new Error('foaia ' + SECRET + ' corupta') }
    const r = await propune({ jwt: 'j', cerere: cerere(octeti(BUN)) }, d)
    expect(r.body).toMatchObject({ cod: 'INVALID', motiv: 'fisier corupt sau necitibil' }); fara([d.apeluri, r.body], [SECRET])
    const d2 = deps({ ...RPC_OK, contab_expert_intern_adauga_sursa: { error: { status: 400, code: '22P02', message: `invalid input syntax for type numeric: "${SECRET}"` } } })
    const r2 = await propune({ jwt: 'j', cerere: cerere(octeti(BUN)) }, d2)
    expect(r2.body).toMatchObject({ cod: 'INVALID', motiv: 'lot refuzat de BD (22P02)' })
    expect(d2.apeluri.at(-1).args.p_raport).toEqual({ cod: 'LOT_REFUZAT', cod_bd: '22P02', probleme: ['lot refuzat de BD (22P02)'] }); fara([d2.apeluri.at(-1), r2.body], [SECRET])
    const d3 = deps({ ...RPC_OK, contab_expert_intern_adauga_sursa: { data: { ok: false, cod: 'RAND_INVALID', mesaj: `cont ${SECRET} lipsa la randul 5` } } })
    const r3 = await propune({ jwt: 'j', cerere: cerere(octeti(BUN)) }, d3)
    expect(r3.body).toMatchObject({ cod: 'INVALID', motiv: 'lot refuzat (RAND_INVALID) la 5' })
    expect(d3.apeluri.at(-1).args.p_raport).toEqual({ cod: 'LOT_REFUZAT', cod_bd: 'RAND_INVALID', rand: 5, probleme: ['lot refuzat (RAND_INVALID) la 5'] }); fara([d3.apeluri.at(-1), r3.body], [SECRET])
    const d4 = deps({ ...RPC_OK, contab_expert_intern_adauga_sursa: { data: { ok: false, cod: SECRET, mesaj: SECRET } } })
    const r4 = await propune({ jwt: 'j', cerere: cerere(octeti(BUN)) }, d4)
    expect(r4.body.motiv).toBe('lot refuzat'); fara([d4.apeluri.at(-1), r4.body], [SECRET])
  })
  it('totalul general diferit de suma detaliilor → raportul NU poartă sumele din fișier (parserul le are în detalii, pentru diagnostic local)', async () => {
    const bytes = octeti([[...SPEC_1], [...SPEC_2], R(1, { 8: 123.45 }), ['TOTAL GENERAL', null, null, null, null, null, null, null, 98765.43, null, null, null]])
    const p = parseazaWorkbook(citeste(bytes), { sha256: 'a'.repeat(64) })
    expect(p).toMatchObject({ ok: false, tip: 'TOTAL_DIFERA_DE_SUMA', detalii: { total_general: { chelt: '98765.4300' }, suma_chelt: '123.4500' } })   // premisa: detaliile brute au sumele
    const d = deps(RPC_OK)
    const r = await propune({ jwt: 'j', cerere: cerere(bytes) }, d)
    const inv = d.apeluri.find(a => a.nume === 'contab_expert_intern_invalideaza').args
    expect(inv.p_raport).toEqual({ cod: 'PARSER_REFUZ', tip: 'TOTAL_DIFERA_DE_SUMA', probleme: [TIPURI_INVALID.TOTAL_DIFERA_DE_SUMA] })
    fara([inv, r.body], ['98765', '123.45', 'total_general', 'suma_'])
  })
  it('arhivă cu o intrare criptată al cărei NUME e text sintetic → 422 fisier_respins cu textul fix, fără numele intrării; nimic urcat', async () => {
    const z = new JSZip(); z.file('xl/workbook.xml', '<workbook/>'); z.file(SECRET + '.xml', 'x')
    const b = new Uint8Array(await z.generateAsync({ type: 'uint8array', compression: 'STORE' }))
    const nume = new TextEncoder().encode(SECRET + '.xml')
    let poz = -1
    for (let i = 30; i < b.length - nume.length && poz < 0; i++) if (b[i - 30] === 0x50 && b[i - 29] === 0x4b && b[i - 28] === 3 && b[i - 27] === 4 && nume.every((x, k) => b[i + k] === x)) poz = i - 30
    expect(poz).toBeGreaterThanOrEqual(0)
    b[poz + 6] |= 1                                                                                   // antetul local: bitul „criptat”
    const zr = await inspecteazaZip(b); expect(zr).toMatchObject({ ok: false, tip: 'INTRARI_NESUPORTATE' }); expect(zr.motiv).toContain(SECRET)   // premisa: motivul brut are numele
    const d = deps(RPC_OK)
    const r = await propune({ jwt: 'j', cerere: cerere(b) }, d)
    expect(r).toMatchObject({ status: 422, body: { cod: 'fisier_respins', motiv: 'intrari nesuportate in arhiva' } }); fara(r.body, [SECRET])
    expect(d.urcate).toEqual([]); expect(d.apeluri).toEqual([])
  })
  it('raportInvalidSigur: listă albă (tip cunoscut, rând / celulă / coloană / numărători validate); orice alt câmp ignorat', () => {
    expect(raportInvalidSigur({ tip: 'ANTET_DIFERIT', motiv: SECRET, detalii: { antet_1: [SECRET], antet_2: [] } })).toEqual({ tip: 'ANTET_DIFERIT', motiv: TIPURI_INVALID.ANTET_DIFERIT, detalii: {} })
    expect(raportInvalidSigur({ tip: 'TOTAL_DIFERA_DE_SUMA', detalii: { total_general: { venit: '12.0000' }, suma_venit: '1.0000' } })).toEqual({ tip: 'TOTAL_DIFERA_DE_SUMA', motiv: TIPURI_INVALID.TOTAL_DIFERA_DE_SUMA, detalii: {} })
    expect(raportInvalidSigur({ tip: 'CELULA_EROARE', detalii: { celula: 'B7' } }).motiv).toBe('celula cu eroare Excel (celula B7)')
    expect(raportInvalidSigur({ tip: 'RANDURI_ASCUNSE', detalii: { randuri: [4, 'x', -1, 9] } }).detalii).toEqual({ randuri: [4, 9] })
    expect(raportInvalidSigur({ tip: 'X', motiv: SECRET, detalii: { rand: 2.5, celula: 'A1; ' + SECRET, coloana: 'Z', foi: 2 } })).toEqual({ tip: 'PARSER_REFUZ', motiv: TIPURI_INVALID.PARSER_REFUZ, detalii: { foi: 2 } })
    expect(raportInvalidSigur(null).tip).toBe('PARSER_REFUZ')
  })
  it('arhiva respinsă: răspunsul are textul FIX al tipului, fără numele intrărilor din arhivă', () => {
    expect(motivArhivaSigur({ tip: 'INTRARI_NESUPORTATE', motiv: `intrari nesuportate in arhiva: ${SECRET}.xml: criptata` })).toBe('intrari nesuportate in arhiva')
    expect(motivArhivaSigur({ tip: 'NEPARCURSA', motiv: `arhiva nu se poate parcurge: ${SECRET}` })).toBe('arhiva nu se poate parcurge')
    expect(motivArhivaSigur({ motiv: SECRET })).toBe('arhiva respinsa')
  })
})

/** intern_creeaza simulat ca în migrarea 20270301a: aceeași cerere_id = existent DOAR cu același hash al cererii (luna, varianta, perioada, CALEA, sha, nume, gmail) și același actor. */
function creeazaCaBd(bd) {
  return args => {
    const h = JSON.stringify([args.p_luna, args.p_varianta, args.p_perioada_pana, args.p_storage_path, args.p_sha256_fisier, args.p_fisier_nume, args.p_gmail_message_id])
    const e = bd.importuri.find(i => i.cerere_id === args.p_cerere_id)
    if (e) return e.hash === h && e.propus_de === args.p_actor ? { data: { ok: true, import_id: e.import_id, stare: e.stare, existent: true } } : { data: { ok: false, cod: 'CONFLICT_CERERE', mesaj: 'cerere_id folosit pentru alta cerere sau alt cont' } }
    const n = { import_id: bd.nextId++, stare: 'procesare', cerere_id: args.p_cerere_id, propus_de: args.p_actor, hash: h }
    bd.importuri.push(n); return { data: { ok: true, import_id: n.import_id, stare: 'procesare', existent: false } }
  }
}
describe('P1: tipul din subiect e legat de cerere (calea obiectului intră în hash-ul cererii) — calea manuală (propune)', () => {
  const pornire = async (tip, rpcPrima) => {
    const bd = { importuri: [], nextId: 7 }
    const d1 = deps({ ...RPC_OK, contab_expert_intern_creeaza: creeazaCaBd(bd), ...rpcPrima })
    const r1 = await propune({ jwt: 'j', cerere: cerere(octeti(BUN), tip ? { tip_subiect: tip } : {}) }, d1)
    expect(bd.importuri).toHaveLength(1); expect(bd.importuri[0].stare).toBe('procesare')
    return { bd, r1, d1 }
  }
  const reluare = async (bd, tip) => {
    const d = deps({ ...RPC_OK, contab_expert_intern_creeaza: creeazaCaBd(bd) })
    return { d, r: await propune({ jwt: 'j', cerere: cerere(octeti(BUN), tip === undefined ? {} : { tip_subiect: tip }) }, d) }
  }
  it('import rămas în procesare (lot necunoscut) cu tip: reluare FĂRĂ tip sau cu ALT tip → 409 CONFLICT_CERERE, parserul / loturile nu mai rulează', async () => {
    for (const alt of [undefined, 'balanta_verificare']) {
      const { bd, r1 } = await pornire(TIP_SUBIECT, { contab_expert_intern_adauga_sursa: { error: { status: 503 } } })
      expect([r1.status, r1.body.cod]).toEqual([503, 'necunoscut'])
      const { d, r } = await reluare(bd, alt)
      expect([r.status, r.body.cod]).toEqual([409, 'CONFLICT_CERERE'])
      expect(d.apeluri.map(a => a.nume)).toEqual(['contab_expert_intern_creeaza'])
      expect(d.urcate[0].cale).not.toBe(JSON.parse(bd.importuri[0].hash)[3])   // altă cale decât cea din cererea creată
    }
  })
  it('cazul din review: NEPOTRIVIT cu invalidarea neconfirmată (import încă în procesare) → reluarea fără tip NU ajunge la parser (CONFLICT_CERERE)', async () => {
    const { bd, r1, d1 } = await pornire('balanta_verificare', { contab_expert_intern_invalideaza: { error: { status: 503 } } })
    expect([r1.status, r1.body.cod]).toEqual([503, 'invalidare_neconfirmata']); expect(d1.apeluri.map(a => a.nume)).not.toContain('contab_expert_intern_adauga_sursa')
    const { d, r } = await reluare(bd, undefined)
    expect([r.status, r.body.cod]).toEqual([409, 'CONFLICT_CERERE']); expect(d.apeluri.map(a => a.nume)).toEqual(['contab_expert_intern_creeaza'])
  })
  it('reluare cu ACELAȘI tip (sau fără tip, ambele dăți) → idempotent ca înainte: existent în procesare → loturi + sigilare, același import', async () => {
    for (const tip of [TIP_SUBIECT, null]) {
      const { bd } = await pornire(tip, { contab_expert_intern_adauga_sursa: { error: { status: 503 } } })
      const { d, r } = await reluare(bd, tip ?? undefined)
      expect(r.body).toMatchObject({ cod: 'propus', import_id: 7 }); expect(bd.importuri).toHaveLength(1)
      expect(d.apeluri.map(a => a.nume)).toEqual(['contab_expert_intern_creeaza', 'contab_expert_intern_adauga_sursa', 'contab_expert_intern_sigileaza'])
    }
  })
  it('calea: fără tip = baza (neschimbată față de încărcarea manuală de până acum); cu tip = uuid derivat din (bază, tip), prefix scris aici', async () => {
    const baza = '11111111-1111-4111-8111-111111111111'
    const dF = deps(RPC_OK); await propune({ jwt: 'j', cerere: cerere(octeti(BUN)) }, dF)
    expect(dF.apeluri[0].args.p_storage_path).toBe(`GAZPET/2026-10/${baza}.xlsx`)
    const dT = deps(RPC_OK); await propune({ jwt: 'j', cerere: cerere(octeti(BUN), { tip_subiect: TIP_SUBIECT }) }, dT)
    const h = createHash('sha256').update(`contab-expert:obiect-tip:v1:${baza}:${TIP_SUBIECT}`, 'utf8').digest('hex')
    const asteptat = `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-${((parseInt(h[16], 16) & 3) | 8).toString(16)}${h.slice(17, 20)}-${h.slice(20, 32)}`
    expect(dT.apeluri[0].args.p_storage_path).toBe(`GAZPET/2026-10/${asteptat}.xlsx`); expect(dT.urcate[0].cale).toBe(dT.apeluri[0].args.p_storage_path)
    expect(await uuidObiect(baza, null, dT.sha256)).toBe(baza)
    expect(await uuidObiect(baza, 'balanta_verificare', dT.sha256)).not.toBe(asteptat)
  })
})

describe('P2: intern_invalideaza confirmat DOAR la data.ok === true', () => {
  it('refuz de business {ok:false} (și data lipsă) → 500 invalidare_neconfirmata cu codul BD, NU „INVALID”', async () => {
    for (const raspuns of [{ data: { ok: false, cod: 'STARE_INVALIDA', mesaj: 'doar un import in procesare se poate invalida' } }, { data: null }, { data: { ok: 'true' } }]) {
      const d = deps({ ...RPC_OK, contab_expert_intern_invalideaza: raspuns })
      const r = await propune({ jwt: 'j', cerere: cerere(octeti([[...SPEC_1], [...SPEC_2], R(1), [SECRET]])) }, d)
      expect(r.status).toBe(500); expect(r.body).toMatchObject({ ok: false, cod: 'invalidare_neconfirmata', import_id: 7 }); expect(r.body.cod).not.toBe('INVALID')
      expect(r.body.cod_bd).toBe(raspuns.data?.cod === 'STARE_INVALIDA' ? 'STARE_INVALIDA' : null)
    }
    const ok = deps({ ...RPC_OK, contab_expert_intern_invalideaza: { data: { ok: true, stare: 'invalid', deja: false } } })
    expect((await propune({ jwt: 'j', cerere: cerere(octeti([[...SPEC_1], [...SPEC_2], R(1), [SECRET]])) }, ok)).body.cod).toBe('INVALID')
  })
})
