// Teste (fără DOM) pentru încărcarea autorizațiilor NDT din CTC (20270212a): regula datelor / CUI-ului pe tabelul COMUN cu BD-ul (L19),
// fișierul, registrul cererilor (L05), maparea erorilor și apelul edge-ului, plus logica pură a edge-ului (aceeași ca în Deno).
// Valorile așteptate vin din tabelul scris de mână (supabase/tests/20270212a_ctc_ndt_incarcare_cazuri.json), nu din codul testat (L25).
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { valideazaDate, cuiValid, verificaPdf, registru, clasificaEroareRpc, incarcaFisier, poateScrie, MAX_PDF, CHEI_DATE, textMotiv, MOTIVE,
  aplicatValid, rezultatScriere, stocareLocala, decizieReconciliere, cheieNoua, incarcaFirme } from './ctc/ctcNdtIncarcareUtil.js'
import { valideazaCerere, trateazaIncarcare, caleAsteptata, statusDinEroareRpc, estePdf, LIMITA_OCTETI, BUCKET } from '../supabase/functions/_shared/ctcNdtIncarca.ts'

const TABEL = JSON.parse(readFileSync(new URL('../supabase/tests/20270212a_ctc_ndt_incarcare_cazuri.json', import.meta.url), 'utf8'))
const decodeaza = s => (typeof s !== 'string' ? s
  : Object.entries(TABEL._marcaje).reduce((t, [k, cod]) => t.split(k).join(String.fromCharCode(cod)), s).replace(/\{N(\d+)\}/g, (_, n) => 'N'.repeat(Number(n)))
    .replace(/\{U(\d+)\}/g, (_, n) => String.fromCodePoint(0x1d400).repeat(Number(n))))
const decodeazaObiect = o => (o && typeof o === 'object' && !Array.isArray(o) ? Object.fromEntries(Object.entries(o).map(([k, v]) => [k, decodeaza(v)])) : o)
const ordonat = o => (o && typeof o === 'object' ? Object.fromEntries(Object.entries(o).sort()) : o)

describe('tabelul comun de cazuri (aceleași în BD, PGlite secțiunea 2b)', () => {
  it('datele: acceptat = forma normalizată scrisă de mână; refuzat = eroare', () => {
    expect(TABEL.date.length).toBeGreaterThanOrEqual(25)
    for (const c of TABEL.date) {
      const r = valideazaDate(decodeazaObiect(c.date))
      expect([c.nume, r.ok ? ordonat(r.date) : null]).toEqual([c.nume, c.rezultat ? ordonat(decodeazaObiect(c.rezultat)) : null])
      if (!r.ok) expect(typeof r.eroare).toBe('string')
    }
  })
  it('CUI: cifrele sau null (coduri publice reale valide, cifra de control greșită refuzată)', () => {
    for (const c of TABEL.cui) expect([c.cui, cuiValid(decodeaza(c.cui))]).toEqual([c.cui, c.cifre])
    expect(cuiValid(null)).toBe(null)
    expect(cuiValid(1590082)).toBe(null)
  })
  it('cheile datelor = cele din BD', () => {
    expect(CHEI_DATE).toEqual(['data_emitere', 'data_valabilitate', 'emitent', 'fara_expirare', 'metoda', 'numar_document'])
  })
})

describe('fișierul PDF', () => {
  const f = (octeti, type = 'application/pdf', size = null) => {
    const b = new Blob([octeti], { type })
    return size == null ? b : { type, size, slice: (a, z) => b.slice(a, z) }
  }
  it('PDF valid trece; tip, gol, mărime, semnătură refuzate', async () => {
    expect(await verificaPdf(f('%PDF-1.7 ...'))).toBe(null)
    expect(await verificaPdf(null)).toMatch(/Alege fișierul/)
    expect(await verificaPdf(f('%PDF-1.7', 'image/png'))).toBe('Doar fișiere PDF.')
    expect(await verificaPdf(f('', 'application/pdf'))).toBe('Fișierul e gol.')
    expect(await verificaPdf(f('%PDF-', 'application/pdf', MAX_PDF + 1))).toMatch(/limita e 20 MB/)
    expect(await verificaPdf(f('%PDF-', 'application/pdf', MAX_PDF))).toBe(null)
    expect(await verificaPdf(f('<html>%PDF-'))).toBe('Fișierul nu e un PDF valid.')
    expect(MAX_PDF).toBe(20 * 1024 * 1024)
    expect(LIMITA_OCTETI).toBe(MAX_PDF)
  })
})

describe('registrul cererilor (localStorage, L05)', () => {
  const stocare = () => {
    const m = new Map()
    return { m, setItem: (k, v) => m.set(k, String(v)), getItem: k => (m.has(k) ? m.get(k) : null), removeItem: k => m.delete(k), key: i => [...m.keys()][i] ?? null, get length() { return m.size } }
  }
  const U1 = '00000000-0000-4000-8000-0000000000aa', U2 = '00000000-0000-4000-8000-0000000000bb'
  it('scrisă și recitită înainte de trimitere; scoasă la rezultat dovedit; o intrare pe cheie; SEPARATĂ PE CONT', () => {
    const s = stocare(), r = registru(s, U1), r2 = registru(s, U2)
    expect(r.adauga('k1', { tip: 'corecteaza', descriere: 'x' })).toBe(true)
    expect(r.adauga('k2', { tip: 'incarca_nou', descriere: 'y' })).toBe(true)
    expect(r2.adauga('k9', { tip: 'incarca_nou', descriere: 'altul' })).toBe(true)
    s.setItem('alta_cheie', '1'); s.setItem(`ctc_ndt_intentie:${U1}:k3`, 'nu e json'); s.setItem(`ctc_ndt_intentie:${U1}:k4`, JSON.stringify({ cheie: 'alta' }))
    expect(r.toate().map(x => x.cheie).sort()).toEqual(['k1', 'k2'])
    expect(r2.toate().map(x => x.cheie)).toEqual(['k9'])
    r.scoate('k1')
    r.scoate('k9')   // cheia altui cont nu e atinsă
    expect(r.toate().map(x => x.cheie)).toEqual(['k2'])
    expect(r2.toate().map(x => x.cheie)).toEqual(['k9'])
  })
  it('stocarea care refuză / nu păstrează / lipsește, sau contul necunoscut = false (ecranul nu trimite)', () => {
    expect(registru({ setItem() { throw new Error('quota') }, getItem: () => null }, U1).adauga('k', {})).toBe(false)
    expect(registru({ setItem() {}, getItem: () => null }, U1).adauga('k', {})).toBe(false)
    expect(registru(undefined, U1).toate()).toEqual([])
    for (const u of [null, undefined, '', 'nu-uuid']) {
      const r = registru(stocare(), u)
      expect([r.disponibil, r.adauga('k', {}), r.toate()]).toEqual([false, false, []])
    }
  })
  it('stocareLocala: getter-ul care aruncă = undefined (nu cade)', () => {
    const vechi = globalThis.window
    globalThis.window = Object.defineProperty({}, 'localStorage', { get() { throw new Error('SecurityError') } })
    try { expect(stocareLocala()).toBe(undefined) } finally { globalThis.window = vechi }
  })
  it('(ecran r2) decizieReconciliere: doar dovada serverului scoate cheia; ceasul ecranului nu decide; absent / {} = necunoscut', () => {
    const c = { cheie: 'k', descriere: 'X', la: '2000-01-01T00:00:00Z' }   // o cheie „veche” după ceasul ecranului: nu contează
    const dec = r => decizieReconciliere(c, r).decizie
    expect(dec({ data: { stare: 'aplicat' } })).toBe('scoate')
    expect(dec({ data: { stare: 'abandonat', motiv: 'conflict' } })).toBe('scoate')
    expect(dec({ data: { stare: 'necunoscuta', expirata: true } })).toBe('scoate')
    expect(dec({ data: { stare: 'rezervat' } })).toBe('renunta')
    expect(dec({ data: { stare: 'necunoscuta', expirata: false } })).toBe('pastreaza')
    for (const r of [{ data: null }, {}, undefined, null, { data: undefined }, { eroare: { cert: false } }, { data: { stare: 'abandonat' } },
      { data: { stare: 'necunoscuta' } }, { data: { stare: 'necunoscuta', expirata: 'true' } }, { data: 'aplicat' }, { data: 5 }, { data: [] },
      { data: { stare: 'ciudat' } }, { data: { stare: 'APLICAT' } }]) expect([r, dec(r)]).toEqual([r, 'pastreaza'])
  })
  it('(ecran r2) cheia nouă = UUID v7 cu momentul creării în primii 48 de biți', () => {
    const t = Date.parse('2026-12-07T12:00:00.123Z')
    const k = cheieNoua(t)
    expect(k).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/)
    expect(parseInt(k.replace(/-/g, '').slice(0, 12), 16)).toBe(t)
    expect(cheieNoua(t)).not.toBe(k)
  })
  it('(ecran r2) paginarea firmelor se oprește înaintea următoarei cereri când formularul s-a închis', async () => {
    let cereri = 0, deschis = true
    const sb = { rpc: () => { cereri++; const b = { order: () => b, limit: () => b, gt: () => b, then: (res, rej) => Promise.resolve({ data: [{ id: cereri }], error: null }).then(res, rej) }; deschis = cereri < 2; return b } }
    await expect(incarcaFirme(sb, 1, () => deschis)).rejects.toThrow(/oprit/)
    expect(cereri).toBe(2)
  })
})

describe('erorile RPC (L18 / L05)', () => {
  it('refuz cert vs necunoscut', () => {
    expect(clasificaEroareRpc({ code: '42501' })).toMatchObject({ tip: 'fara_drept', cert: true })
    expect(clasificaEroareRpc({ code: 'PGRST202' })).toMatchObject({ tip: 'neactivat', cert: true })
    for (const c of ['22023', 'PT404', 'PT409', 'PT412']) expect(clasificaEroareRpc({ code: c, message: 'ndt: mesaj' })).toEqual({ tip: 'refuz', cert: true, mesaj: 'mesaj' })
    for (const c of ['57014', '', '40001', '55P03', 'XX000']) expect(clasificaEroareRpc({ code: c, message: 'x' })).toMatchObject({ tip: 'necunoscut', cert: false })
  })
  it('dreptul de scriere: true / false / eroarea aruncată (nu „fără drept”)', async () => {
    const sb = r => ({ rpc: async (n, a) => { expect([n, a]).toEqual(['fn_ctc_drept', { p_scriere: true }]); return r } })
    expect(await poateScrie(sb({ data: true, error: null }))).toBe(true)
    expect(await poateScrie(sb({ data: false, error: null }))).toBe(false)
    expect(await poateScrie(sb({ data: 'true', error: null }))).toBe(false)
    await expect(poateScrie(sb({ data: null, error: { code: '57014' } }))).rejects.toMatchObject({ code: '57014' })
  })
  it('motivele abandonului au text pentru om; necunoscutul are text generic', () => {
    for (const m of Object.keys(MOTIVE)) expect(textMotiv(m)).toBe(MOTIVE[m])
    expect(textMotiv('altceva')).toMatch(/Nimic salvat/)
  })
})

describe('apelul edge-ului (incarcaFisier)', () => {
  const pdf = new Blob(['%PDF-1.7'], { type: 'application/pdf' })
  const client = (raspuns, prinde = []) => ({ functions: { invoke: async (n, o) => { prinde.push([n, o]); if (raspuns instanceof Error) throw raspuns; return raspuns } } })
  const eroare = (status, corp) => ({ data: null, error: { message: 'Edge Function returned a non-2xx status code', context: { status, json: async () => { if (corp === undefined) throw new Error('nu e json'); return corp } } } })
  it('cererea: FormData cu EXACT cerere (JSON) + fisier; document nou vs fișier înlocuit', async () => {
    const p = []
    const r = await incarcaFisier(client({ data: { stare: 'aplicat', document_id: 5 }, error: null }, p), { cheie: 'k', partener_id: '3', date: { a: 1 }, file: pdf })
    expect(r).toEqual({ stare: 'aplicat', document_id: 5 })
    expect(p[0][0]).toBe('ctc-ndt-incarca')
    const fd = p[0][1].body
    expect([...fd.keys()].sort()).toEqual(['cerere', 'fisier'])
    expect(JSON.parse(fd.get('cerere'))).toEqual({ cheie: 'k', partener_id: 3, date: { a: 1 } })
    const p2 = []
    await incarcaFisier(client({ data: { stare: 'aplicat', document_id: 9 }, error: null }, p2), { cheie: 'k2', document_id: 9, versiune: 'v', file: pdf })
    expect(JSON.parse(p2[0][1].body.get('cerere'))).toEqual({ cheie: 'k2', document_id: 9, versiune: 'v' })
  })
  it('răspunsurile: abandonat / 4xx = cert; 404 fără corp / neactivat = „încă neactivă” cert; 5xx / rețea = necunoscut', async () => {
    const c = { cheie: 'k', partener_id: 1, date: {}, file: pdf }
    expect(await incarcaFisier(client(eroare(409, { stare: 'abandonat', motiv: 'conflict', error: 'x' })), c)).toEqual({ eroare: MOTIVE.conflict, cert: true, stareIntentie: true })
    expect(await incarcaFisier(client(eroare(403, { error: 'Fără drept de scriere în CTC' })), c)).toEqual({ eroare: 'Fără drept de scriere în CTC', cert: true })
    expect(await incarcaFisier(client(eroare(400, { error: 'Date invalide' })), c)).toEqual({ eroare: 'Date invalide', cert: true })
    expect(await incarcaFisier(client(eroare(404, undefined)), c)).toMatchObject({ cert: true, eroare: expect.stringMatching(/nu e încă activă/) })
    expect(await incarcaFisier(client(eroare(503, { error: 'x', neactivat: true })), c)).toMatchObject({ cert: true, eroare: expect.stringMatching(/nu e încă activă/) })
    expect(await incarcaFisier(client(eroare(503, { error: 'Fișierul nu a ajuns', necunoscut: true })), c)).toMatchObject({ cert: false })
    expect(await incarcaFisier(client(eroare(500, { error: 'Eroare internă', necunoscut: true })), c)).toMatchObject({ cert: false })
    expect(await incarcaFisier(client(eroare(502, undefined)), c)).toMatchObject({ cert: false })
    expect(await incarcaFisier(client(new Error('Failed to fetch')), c)).toMatchObject({ cert: false })
    expect(await incarcaFisier(client({ data: { stare: 'rezervat' }, error: null }), c)).toMatchObject({ cert: false })
  })
})

// ── logica pură a edge-ului ctc-ndt-incarca (aceleași scenarii și în supabase/functions/_shared/ctcNdtIncarca_test.ts, Deno) ──
const CHEIE = '3f2504e0-4f89-41d3-9a0c-0305e82c3301'
const PDF = new TextEncoder().encode('%PDF-1.7\n%test\n')
const fisier = (b = PDF, type = 'application/pdf', size = b.length) => ({ type, size, bytes: async () => b })
function dep({ rez = { data: { stare: 'rezervat', cale: `parteneri/1/ndt/${CHEIE}.pdf` }, error: null }, fin = { data: { stare: 'aplicat', document_id: 7 }, error: null }, urca = { error: null } } = {}) {
  const st = { rpc: [], urca: [] }
  return {
    st, rpc: async (n, a) => { st.rpc.push([n, a]); return n === 'fn_ndt_aut_rezerva' ? rez : fin },
    urca: async (b, c, o, t) => { st.urca.push([b, c, o.length, t]); return urca },
    confirma: async (k, s) => { st.rpc.push(['fn_ndt_aut_confirma', { p_cheie: k, p_sha256: s }]); return { data: { stare: 'rezervat', verificat: true }, error: null } },
  }
}
describe('edge ctc-ndt-incarca: trateazaIncarcare', () => {
  const nou = JSON.stringify({ cheie: CHEIE, partener_id: 1, date: { numar_document: 'X' } })
  it('acceptat: rezervare ca utilizatorul → urcare DOAR pe calea rezervată (bucket ofertare, PDF) → finalizare', async () => {
    const d = dep()
    const r = await trateazaIncarcare(nou, fisier(), d)
    expect(r).toEqual({ status: 200, corp: { stare: 'aplicat', document_id: 7, repetat: false } })
    expect(d.st.rpc.map(x => x[0])).toEqual(['fn_ndt_aut_rezerva', 'fn_ndt_aut_confirma', 'fn_ndt_aut_finalizeaza'])
    expect(d.st.rpc[0][1]).toMatchObject({ p_cheie: CHEIE, p_partener_id: 1, p_document_id: null, p_versiune: null, p_marime: PDF.length })
    expect(d.st.rpc[0][1].p_sha256).toMatch(/^[0-9a-f]{64}$/)
    expect(d.st.urca).toEqual([[BUCKET, `parteneri/1/ndt/${CHEIE}.pdf`, PDF.length, 'application/pdf']])
    expect(BUCKET).toBe('ofertare')
  })
  it('refuzat în BD (anon / viewer / Ofertare fără CTC = 42501): 403 și NIMIC urcat', async () => {
    const d = dep({ rez: { data: null, error: { code: '42501', message: 'x' } } })
    expect((await trateazaIncarcare(nou, fisier(), d)).status).toBe(403)
    expect(d.st.urca).toEqual([])
    expect(d.st.rpc.map(x => x[0])).toEqual(['fn_ndt_aut_rezerva'])
  })
  it('PDF invalid / alt tip / prea mare / gol: refuzat înainte de BD', async () => {
    for (const [f, s] of [[fisier(new TextEncoder().encode('<html>')), 422], [fisier(PDF, 'image/png'), 415], [fisier(PDF, 'application/pdf', LIMITA_OCTETI + 1), 413],
      [fisier(new Uint8Array(0)), 413], [fisier(PDF, 'application/pdf', PDF.length + 1), 400], [null, 400]]) {
      const d = dep()
      expect((await trateazaIncarcare(nou, f, d)).status).toBe(s)
      expect(d.st.rpc).toEqual([])
      expect(d.st.urca).toEqual([])
    }
    expect(estePdf(new TextEncoder().encode('%PDF'))).toBe(false)
  })
  it('cererea: chei exacte (fără categorie / cale / bucket), cheie UUID, id-uri întregi', () => {
    expect(valideazaCerere({ cheie: CHEIE, partener_id: 1, date: {} }).ok).toBe(true)
    expect(valideazaCerere({ cheie: CHEIE, document_id: 2, versiune: 'a'.repeat(32) }).ok).toBe(true)
    for (const c of [{ cheie: CHEIE, partener_id: 1, date: {}, categorie: 'iso' }, { cheie: CHEIE, partener_id: 1, date: {}, cale: 'x' },
      { cheie: CHEIE, partener_id: 1 }, { cheie: 'nu-uuid', partener_id: 1, date: {} }, { cheie: CHEIE.toUpperCase(), partener_id: 1, date: {} },
      { cheie: CHEIE, partener_id: '1', date: {} }, { cheie: CHEIE, partener_id: 1.5, date: {} }, { cheie: CHEIE, partener_id: 1, date: [] },
      { cheie: CHEIE, document_id: 2, versiune: 'x' }, { cheie: CHEIE, document_id: 2, versiune: 'a'.repeat(32), partener_id: 1 }, null, []])
      expect(valideazaCerere(c).ok).toBe(false)
  })
  it('calea întoarsă de BD trebuie să fie EXACT parteneri/<firma cererii>/ndt/<cheia cererii>.pdf; altfel nimic urcat', async () => {
    for (const cale of [`parteneri/2/ndt/${CHEIE}.pdf`, `parteneri/1/ndt/alta.pdf`, `parteneri/1/${CHEIE}.pdf`, `licitatii/103/${CHEIE}.pdf`, `parteneri/1/ndt/${CHEIE}.pdf/..`, null]) {
      const d = dep({ rez: { data: { stare: 'rezervat', cale }, error: null } })
      const r = await trateazaIncarcare(nou, fisier(), d)
      expect([cale, r.status]).toEqual([cale, 500])
      expect(d.st.urca).toEqual([])
    }
    expect(caleAsteptata(`parteneri/9/ndt/${CHEIE}.pdf`, { tip: 'inlocuieste', cheie: CHEIE })).toBe(`parteneri/9/ndt/${CHEIE}.pdf`)
  })
  it('reluările: aplicat = 200 fără urcare; abandonat = 409 fără urcare; urcarea / finalizarea eșuată = necunoscut', async () => {
    let d = dep({ rez: { data: { stare: 'aplicat', document_id: 7, repetat: true }, error: null } })
    expect(await trateazaIncarcare(nou, fisier(), d)).toEqual({ status: 200, corp: { stare: 'aplicat', document_id: 7, repetat: true } })
    expect(d.st.urca).toEqual([])
    d = dep({ rez: { data: { stare: 'abandonat', motiv: 'conflict' }, error: null } })
    expect((await trateazaIncarcare(nou, fisier(), d))).toMatchObject({ status: 409, corp: { stare: 'abandonat', motiv: 'conflict' } })
    expect(d.st.urca).toEqual([])
    d = dep({ urca: { error: { message: 'x' } } })
    expect(await trateazaIncarcare(nou, fisier(), d)).toMatchObject({ status: 502, corp: { necunoscut: true } })
    expect(d.st.rpc.map(x => x[0])).toEqual(['fn_ndt_aut_rezerva'])
    d = dep({ fin: { data: null, error: { code: 'PT412', message: 'ndt: fișierul nu a ajuns' } } })
    expect(await trateazaIncarcare(nou, fisier(), d)).toMatchObject({ status: 503, corp: { necunoscut: true } })
    d = dep({ fin: { data: { stare: 'abandonat', motiv: 'fisier_diferit' }, error: null } })
    expect(await trateazaIncarcare(nou, fisier(), d)).toMatchObject({ status: 409, corp: { motiv: 'fisier_diferit' } })
  })
  it('r2: obiect deja pe cale — același SHA = reluare; alt conținut = 409 fără finalizare (nimic suprascris)', async () => {
    const mk = existent => { const d = dep({ urca: { error: null, exista: true } }); d.st.descarca = []; d.descarca = async (_b, c) => { d.st.descarca.push(c); return existent }; return d }
    let d = mk({ data: PDF, error: null })
    expect((await trateazaIncarcare(nou, fisier(), d)).status).toBe(200)
    expect(d.st.rpc.map(x => x[0])).toEqual(['fn_ndt_aut_rezerva', 'fn_ndt_aut_confirma', 'fn_ndt_aut_finalizeaza'])
    d = mk({ data: new TextEncoder().encode('%PDF-1.7 alt'), error: null })
    expect((await trateazaIncarcare(nou, fisier(), d)).status).toBe(409)
    expect(d.st.rpc.map(x => x[0])).toEqual(['fn_ndt_aut_rezerva'])
    d = mk({ data: null, error: new Error('x') })
    expect(await trateazaIncarcare(nou, fisier(), d)).toMatchObject({ status: 502, corp: { necunoscut: true } })
  })
  it('erorile RPC → HTTP', () => {
    expect(statusDinEroareRpc({ code: '42501' }).status).toBe(403)
    expect(statusDinEroareRpc({ code: '22023', message: 'ndt: x' })).toEqual({ status: 400, corp: { error: 'x' } })
    expect(statusDinEroareRpc({ code: 'PT404' }).status).toBe(404)
    expect(statusDinEroareRpc({ code: 'PT409' }).status).toBe(409)
    expect(statusDinEroareRpc({ code: 'PGRST202' })).toMatchObject({ status: 503, corp: { neactivat: true } })
    expect(statusDinEroareRpc({ code: '40001' })).toMatchObject({ status: 500, corp: { necunoscut: true } })
  })
})

describe('forma contractului (200 fără formă = necunoscut)', () => {
  it('aplicatValid / rezultatScriere', () => {
    expect(aplicatValid({ stare: 'aplicat', document_id: 5 }, 'document_id')).toBe(true)
    expect(aplicatValid({ stare: 'aplicat', document_id: 5 }, 'document_id', 5)).toBe(true)
    expect(aplicatValid({ stare: 'aplicat', document_id: 6 }, 'document_id', 5)).toBe(false)
    for (const d of [null, {}, { stare: 'rezervat', document_id: 5 }, { stare: 'aplicat', document_id: '5' }, { stare: 'aplicat', document_id: 0 }, { stare: 'aplicat' }])
      expect(aplicatValid(d, 'document_id')).toBe(false)
    expect(rezultatScriere({ data: { stare: 'aplicat', partener_id: 3 } }, 'partener_id')).toEqual({ ok: { stare: 'aplicat', partener_id: 3 } })
    expect(rezultatScriere({ data: { stare: 'aplicat' } }, 'partener_id').eroare.cert).toBe(false)
    const e = { eroare: { cert: true, mesaj: 'x' } }
    expect(rezultatScriere(e, 'partener_id')).toBe(e)
  })
  it('edge-ul: 200 cu alt document la înlocuire = necunoscut', async () => {
    const pdf = new Blob(['%PDF-1.7'], { type: 'application/pdf' })
    const sb = { functions: { invoke: async () => ({ data: { stare: 'aplicat', document_id: 8 }, error: null }) } }
    expect(await incarcaFisier(sb, { cheie: 'k', document_id: 9, versiune: 'v', file: pdf })).toMatchObject({ cert: false })
    expect(await incarcaFisier(sb, { cheie: 'k', document_id: 8, versiune: 'v', file: pdf })).toEqual({ stare: 'aplicat', document_id: 8 })
  })
})
