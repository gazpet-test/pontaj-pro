// Ajutorul din browser pentru funcția edge poze-upload (src/lib/pozeIncarcare.js; 20270307c, NEAPLICATĂ / NEPUBLICATĂ): clienți falși, fără rețea.
// Răspunsurile au forma reală a supabase-js 2.x: functions.invoke -> { data, error }; la non-2xx error.context = Response-ul (status + corp);
// la rețea error fără Response (status necunoscut). Așteptările: L04 / L05 (aceeași cheie la necunoscut; cheie nouă doar după un refuz care
// închide încercarea), clientul nu trimite nicio cale, rezultatul acceptat doar cu forma așteptată a țintei.
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { incarcaPoza, clasifica, citesteRaspuns, rezultatValid, FUNCTIE, BUCKET_INCARCARE, MARIME_MAXIMA } from './lib/pozeIncarcare.js'

const P = '0f4c2a8e-1b2c-4d3e-8f90-123456789abc'
const CHEIE = 'abcdef11-2222-4333-8444-555555555555'
const blob = (n = 64) => new Blob([new Uint8Array(n)], { type: 'image/jpeg' })
const ok = data => ({ data, error: null })
const http = (status, corp) => ({ data: null, error: { name: 'FunctionsHttpError', context: new Response(JSON.stringify(corp), { status }) } })
const retea = () => ({ data: null, error: { name: 'FunctionsFetchError', context: new TypeError('Failed to fetch') } })
const emis = (o = {}) => ok({ ok: true, stare: 'emis', poza_id: P, bucket: 'poze-incarcare', cale: `probe/91/${P}.jpg`, token: 'tok', expira_la: 'x', ...o })
const gata = (o = {}) => ok({ ok: true, stare: 'confirmat', poza_id: P, cale: `teren/91/${P}.jpg`, ...o })

function clientFals(raspunsuri, upload = ok({ path: 'x' })) {
  const j = []
  const coada = [...raspunsuri]
  const client = {
    functions: { invoke: async (n, o) => { j.push(['invoke', n, o.body]); const r = coada.shift(); if (typeof r === 'function') return r(); return r } },
    storage: { from: b => ({ uploadToSignedUrl: async (cale, tok, bl, opt) => { j.push(['upload', b, cale, tok, bl.size, opt]); return typeof upload === 'function' ? upload() : upload } }) },
    rpc: () => { throw new Error('incarcaPoza nu cheama RPC-uri direct') },
  }
  return { client, j }
}

describe('incarcaPoza: Probe (contul teren)', () => {
  it('cere -> urcare pe calea + tokenul serverului -> confirma; corpurile fără nicio cale', async () => {
    const { client, j } = clientFals([emis(), gata()])
    const r = await incarcaPoza(client, { tip: 'probe', calcId: 91 }, CHEIE, blob())
    expect(r).toEqual({ stare: 'ok', poza_id: P, cale: `teren/91/${P}.jpg` })
    expect(j).toEqual([['invoke', FUNCTIE, { actiune: 'cere', tip: 'probe', calc_id: 91, cheie: CHEIE, marime: 64 }],
      ['upload', BUCKET_INCARCARE, `probe/91/${P}.jpg`, 'tok', 64, { contentType: 'image/jpeg', upsert: false }],
      ['invoke', FUNCTIE, { actiune: 'confirma', cheie: CHEIE }]])
  })
  it('„există deja” la urcare (încercare anterioară a aceleiași chei) -> confirma', async () => {
    const { client, j } = clientFals([emis(), gata()], { data: null, error: { statusCode: '409', error: 'Duplicate' } })
    expect((await incarcaPoza(client, { tip: 'probe', calcId: 91 }, CHEIE, blob())).stare).toBe('ok')
    expect(j.length).toBe(3)
  })
  it('altă eroare la urcare / rețea = necunoscut (aceeași cheie), fără confirma', async () => {
    for (const up of [{ data: null, error: { statusCode: '500', message: 'x' } }, () => { throw new TypeError('Failed to fetch') }]) {
      const { client, j } = clientFals([emis(), gata()], up)
      const r = await incarcaPoza(client, { tip: 'probe', calcId: 91 }, CHEIE, blob())
      expect(r.stare).toBe('necunoscut')
      expect(j.filter(x => x[0] === 'invoke').length).toBe(1)
    }
  })
  it('răspunsul „cere” cu altă probă / alt bucket / fără token = necunoscut, NIMIC urcat', async () => {
    for (const x of [{ cale: `probe/92/${P}.jpg` }, { bucket: 'probe-citiri' }, { token: '' }, { poza_id: 'x' }, { cale: `teren/91/${P}.jpg` }]) {
      const { client, j } = clientFals([emis(x), gata()])
      expect((await incarcaPoza(client, { tip: 'probe', calcId: 91 }, CHEIE, blob())).stare).toBe('necunoscut')
      expect(j.some(y => y[0] === 'upload')).toBe(false)
    }
  })
  it('rezultatul final pentru altă probă / altă poză = necunoscut (nu se leagă)', async () => {
    for (const x of [{ cale: `teren/92/${P}.jpg` }, { poza_id: 'abcdef11-2222-4333-8444-000000000000' }, { ok: false }]) {
      const { client } = clientFals([emis(), gata(x)])
      expect((await incarcaPoza(client, { tip: 'probe', calcId: 91 }, CHEIE, blob())).stare).toBe('necunoscut')
    }
  })
  it('(Jakarinos r1 P1) reluarea după o urcare reușită cu răspuns pierdut: „incarcat” -> direct confirma, fără URL / urcare nouă', async () => {
    const { client, j } = clientFals([ok({ ok: true, stare: 'incarcat', poza_id: P }), gata()])
    expect(await incarcaPoza(client, { tip: 'probe', calcId: 91 }, CHEIE, blob())).toEqual({ stare: 'ok', poza_id: P, cale: `teren/91/${P}.jpg` })
    expect(j.map(x => x[0] + ':' + (x[2]?.actiune || ''))).toEqual(['invoke:cere', 'invoke:confirma'])
    const { client: c2, j: j2 } = clientFals([ok({ ok: true, stare: 'incarcat', poza_id: 'x' })])
    expect((await incarcaPoza(c2, { tip: 'probe', calcId: 91 }, CHEIE, blob())).stare).toBe('necunoscut')
    expect(j2.length).toBe(1)
  })
  it('(Jakarinos r1 P1) POZE_STARE (stare schimbată concurent) = necunoscut, ACEEAȘI cheie', async () => {
    const { client } = clientFals([emis(), http(409, { ok: false, eroare: 'POZE_STARE', necunoscut: true })])
    expect((await incarcaPoza(client, { tip: 'probe', calcId: 91 }, CHEIE, blob())).stare).toBe('necunoscut')
    expect(clasifica({ status: 409, corp: { ok: false, eroare: 'POZE_STARE' } })).toMatchObject({ stare: 'refuz', cheieNoua: false })
  })
  it('deja confirmată la „cere” (reluare) = ok fără urcare', async () => {
    const { client, j } = clientFals([gata()])
    expect(await incarcaPoza(client, { tip: 'probe', calcId: 91 }, CHEIE, blob())).toEqual({ stare: 'ok', poza_id: P, cale: `teren/91/${P}.jpg` })
    expect(j.length).toBe(1)
  })
})

describe('incarcaPoza: observația din portal', () => {
  it('calea de așteptare și cea finală în dosarul fișei (ales de server)', async () => {
    const { client, j } = clientFals([emis({ cale: `observatii/520/${P}.jpg` }), gata({ cale: `observatii/520/${P}.jpg` })])
    expect(await incarcaPoza(client, { tip: 'observatie' }, CHEIE, blob())).toEqual({ stare: 'ok', poza_id: P, cale: `observatii/520/${P}.jpg` })
    expect(j[0][2]).toEqual({ actiune: 'cere', tip: 'observatie', cheie: CHEIE, marime: 64 })
  })
  it('calea finală care nu se termină cu id-ul pozei = necunoscut', async () => {
    const { client } = clientFals([emis({ cale: `observatii/520/${P}.jpg` }), gata({ cale: `observatii/520/abcdef11-2222-4333-8444-000000000000.jpg` })])
    expect((await incarcaPoza(client, { tip: 'observatie' }, CHEIE, blob())).stare).toBe('necunoscut')
  })
})

describe('clasificarea (L05: doar 4xx cu codul nostru = refuz)', () => {
  it('refuzuri care închid încercarea -> cheie nouă', async () => {
    for (const cod of ['POZE_RESPINSA', 'POZE_EXPIRATA', 'POZE_CHEIE_FOLOSITA', 'POZE_FINAL_DIFERIT', 'POZE_CERERE_INVALIDA']) {
      const { client } = clientFals([emis(), http(cod === 'POZE_RESPINSA' ? 422 : cod === 'POZE_CERERE_INVALIDA' ? 400 : 409, { ok: false, eroare: cod })])
      const r = await incarcaPoza(client, { tip: 'probe', calcId: 91 }, CHEIE, blob())
      expect(r).toMatchObject({ stare: 'refuz', cod, cheieNoua: true })
    }
  })
  it('fără drept / limită / funcția oprită -> refuz fără cheie nouă', async () => {
    for (const [st, cod] of [[403, 'POZE_ACCES_REFUZAT'], [429, 'POZE_LIMITA'], [503, 'POZE_INACTIV'], [503, 'POZE_NEACTIVAT'], [401, 'POZE_FARA_SESIUNE']]) {
      const { client, j } = clientFals([http(st, { ok: false, eroare: cod })])
      expect(await incarcaPoza(client, { tip: 'probe', calcId: 91 }, CHEIE, blob())).toMatchObject({ stare: 'refuz', cod, cheieNoua: false })
      expect(j.length).toBe(1)
    }
  })
  it('necunoscut: rețea, 5xx, 412 (poza încă neajunsă), 503 fără cod, corp ilizibil, `necunoscut: true`', async () => {
    for (const r of [retea(), http(500, { ok: false, eroare: 'POZE_EROARE', necunoscut: true }), http(502, {}), http(412, { ok: false, eroare: 'POZE_NEINCARCATA', necunoscut: true }),
      http(503, { message: 'gateway' }), { data: null, error: { context: new Response('<html>', { status: 504 }) } }, http(409, { ok: false, eroare: 'POZE_X', necunoscut: true }),
      http(400, { error: 'alt format' })]) {
      const { client } = clientFals([emis(), r])
      expect((await incarcaPoza(client, { tip: 'probe', calcId: 91 }, CHEIE, blob())).stare).toBe('necunoscut')
    }
    expect(clasifica({ status: 0, corp: null }).stare).toBe('necunoscut')
    expect(await citesteRaspuns(null)).toEqual({ status: 0, corp: null })
  })
  it('intrări invalide: nicio cerere (cheie, mărime 0 / peste 5 MB, țintă)', async () => {
    for (const [t, c, b] of [[{ tip: 'probe', calcId: 91 }, 'x', blob()], [{ tip: 'probe', calcId: 91 }, CHEIE, blob(0)], [{ tip: 'probe', calcId: 91 }, CHEIE, blob(MARIME_MAXIMA + 1)],
      [{ tip: 'probe', calcId: 0 }, CHEIE, blob()], [{ tip: 'probe' }, CHEIE, blob()], [{ tip: 'alt' }, CHEIE, blob()]]) {
      const { client, j } = clientFals([])
      expect((await incarcaPoza(client, t, c, b)).stare).toBe('refuz')
      expect(j).toEqual([])
    }
  })
  it('rezultatValid: forma exactă a țintei', () => {
    expect(rezultatValid({ ok: true, stare: 'confirmat', poza_id: P, cale: `teren/91/${P}.jpg` }, { tip: 'probe', calcId: 91 })).toEqual({ stare: 'ok', poza_id: P, cale: `teren/91/${P}.jpg` })
    expect(rezultatValid({ ok: true, stare: 'confirmat', poza_id: P, cale: `teren/91/${P}.jpg` }, { tip: 'observatie' })).toBe(null)
    expect(rezultatValid({ ok: true, stare: 'emis', poza_id: P, cale: `teren/91/${P}.jpg` }, { tip: 'probe', calcId: 91 })).toBe(null)
  })
})

describe('static: ecranele folosesc ajutorul, nu Storage direct', () => {
  const cit = rel => readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8').replace(/\r/g, '')
  it('ajutorul: doar funcția poze-upload și uploadToSignedUrl pe bucket-ul de așteptare', () => {
    const c = cit('src/lib/pozeIncarcare.js')
    expect([...c.matchAll(/\.storage\.from\(([^)]*)\)\.([a-zA-Z]+)\(/g)].map(m => m[1] + '.' + m[2])).toEqual(['BUCKET_INCARCARE.uploadToSignedUrl'])
    expect([...c.matchAll(/functions\.invoke\(([^,]+),/g)].map(m => m[1])).toEqual(['FUNCTIE', 'FUNCTIE'])
    expect(c).not.toMatch(/\.rpc\(|\.from\('|fetch\(/)
  })
  it('observația din portal și ecranul Probe în modul portal urcă DOAR prin ajutor', () => {
    const obs = cit('src/portal/PortalObservatii.jsx')
    expect(obs).toMatch(/incarcaPoza\(client, \{ tip: 'observatie' \}, p\.cheie, p\.blob\)/)
    expect(obs).not.toMatch(/\.storage\b/)
    const probe = cit('src/ProbeTerenMobil.jsx')
    expect(probe).toMatch(/incarcaPoza\(sb, \{ tip: 'probe', calcId \}, item\.cheie, item\.blob\)/)
    expect(cit('src/portal/PortalProbe.jsx')).toMatch(/<ProbeTerenMobil clientSupabase=\{client\} profile=\{\{ id: uid \}\} pozePrinEdge onBack=\{onBack\} \/>/)
    // calea ERP a portalului NU primește Probe; doar intrarea contului teren
    expect(cit('src/portal/PortalIntrare.jsx')).toMatch(/<PortalAngajat [^>]*cuProbe /)
    expect(cit('src/AppMobilManageri.jsx')).not.toMatch(/cuProbe/)
  })
})
