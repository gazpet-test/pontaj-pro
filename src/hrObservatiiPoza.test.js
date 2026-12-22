// HR -> Observații, „Vezi poza” (src/hrObservatiiPoza.js): clienți falși, fără rețea. Răspunsurile au forma reală a supabase-js 2.x
// (functions.invoke -> { data, error }; la non-2xx error.context = Response-ul; la rețea error fără Response) și a storage-js
// (URL semnat `${SUPABASE_URL}/storage/v1/object/sign/<bucket>/<cale>?token=...`).
import { describe, it, expect } from 'vitest'
import { veziPozaObservatie, urlPozaValid, MESAJE_VEZI, MESAJ_RETEA, MESAJ_CONFIG, ACTIUNE_VEZI } from './hrObservatiiPoza.js'
import { FUNCTIE } from './lib/pozeIncarcare.js'

const P = '0f4c2a8e-1b2c-4d3e-8f90-123456789abc'
const BAZA = 'https://proiect.supabase.test'
const URL_OK = `${BAZA}/storage/v1/object/sign/portal-observatii/observatii/121/${P}.jpg?token=tok`
const ok = data => ({ data, error: null })
const http = (status, corp) => ({ data: null, error: { name: 'FunctionsHttpError', context: new Response(JSON.stringify(corp), { status }) } })
const retea = () => ({ data: null, error: { name: 'FunctionsFetchError', context: new TypeError('Failed to fetch') } })
const jpeg = () => new Blob([new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 0xff, 0xd9])], { type: 'image/jpeg' })

function clientFals(raspuns) {
  const j = []
  const client = {
    functions: { invoke: async (n, o) => { j.push(['invoke', n, o.body]); return typeof raspuns === 'function' ? raspuns() : raspuns } },
    rpc: () => { throw new Error('nu se cheamă RPC-uri direct') },
    from: () => { throw new Error('nu se citesc tabele') },
    storage: { from: () => { throw new Error('Storage-ul nu se atinge direct (bucket închis clienților)') } },
  }
  return { client, j }
}
function fetchFals(r = () => new Response(jpeg(), { status: 200, headers: { 'content-type': 'image/jpeg' } })) {
  const j = []
  const f = async (url, opt) => { j.push([url, opt]); return r() }
  return { f, j }
}

describe('veziPozaObservatie', () => {
  it('trimite DOAR id-ul observației; descarcă URL-ul semnat fără cookie-uri; întoarce blob-ul', async () => {
    const { client, j } = clientFals(ok({ ok: true, url: URL_OK, expira_in: 300 }))
    const fx = fetchFals()
    const r = await veziPozaObservatie(client, 1, { fetchFn: fx.f, baza: BAZA })
    expect(r.stare).toBe('ok')
    expect(r.blob.size).toBe(9)
    expect(j).toEqual([['invoke', FUNCTIE, { actiune: ACTIUNE_VEZI, id: 1 }]])
    expect(FUNCTIE).toBe('poze-upload')
    expect(ACTIUNE_VEZI).toBe('vezi_observatie')
    expect(fx.j).toEqual([[URL_OK, { cache: 'no-store', credentials: 'omit', redirect: 'error' }]])
  })
  it('id invalid = eroare, nimic trimis', async () => {
    for (const id of [0, -1, 1.5, '1', null, undefined, NaN]) {
      const { client, j } = clientFals(ok({ ok: true, url: URL_OK }))
      const r = await veziPozaObservatie(client, id, { fetchFn: fetchFals().f, baza: BAZA })
      expect(r.stare).toBe('eroare')
      expect(j).toEqual([])
    }
  })
  it('refuzurile serverului (4xx / 503 cu codul nostru) -> mesajul lor; nimic descărcat', async () => {
    for (const [st, cod] of [[403, 'POZE_ACCES_REFUZAT'], [404, 'POZE_NEGASITA'], [404, 'POZE_FARA_POZA'], [404, 'POZE_FISIER_LIPSA'], [503, 'POZE_INACTIV'], [503, 'POZE_NEACTIVAT'], [401, 'POZE_FARA_SESIUNE']]) {
      const { client } = clientFals(http(st, { ok: false, eroare: cod }))
      const fx = fetchFals()
      const r = await veziPozaObservatie(client, 1, { fetchFn: fx.f, baza: BAZA })
      expect(r).toEqual({ stare: 'eroare', mesaj: MESAJE_VEZI[cod] })
      expect(fx.j).toEqual([])
    }
  })
  it('rețea / 5xx / cod necunoscut -> mesajul de reîncercare; nimic descărcat', async () => {
    for (const raspuns of [retea(), http(500, { ok: false, eroare: 'POZE_EROARE' }), http(502, { ok: false, eroare: 'POZE_EROARE' }), http(400, { ok: false, eroare: 'ALTCEVA' }), http(503, null)]) {
      const { client } = clientFals(raspuns)
      const fx = fetchFals()
      expect(await veziPozaObservatie(client, 1, { fetchFn: fx.f, baza: BAZA })).toEqual({ stare: 'eroare', mesaj: MESAJ_RETEA })
      expect(fx.j).toEqual([])
    }
    const { client } = clientFals(() => { throw new Error('Failed to fetch') })
    expect((await veziPozaObservatie(client, 1, { fetchFn: fetchFals().f, baza: BAZA })).mesaj).toBe(MESAJ_RETEA)
  })
  it('URL străin / alt bucket / fără token / ok lipsă = eroare, NIMIC descărcat', async () => {
    const rele = [`https://rau.test/storage/v1/object/sign/portal-observatii/observatii/121/${P}.jpg?token=t`,
      `${BAZA}/storage/v1/object/sign/probe-citiri/teren/91/${P}.jpg?token=t`, `${BAZA}/storage/v1/object/sign/portal-observatii/observatii/121/${P}.jpg`,
      `${BAZA}/storage/v1/object/public/portal-observatii/observatii/121/${P}.jpg?token=t`, `${BAZA}/storage/v1/object/sign/portal-observatii/observatii/121/../x.jpg?token=t`,
      'javascript:alert(1)', `data:image/jpeg;base64,AAAA`, null]
    for (const url of rele) {
      const { client } = clientFals(ok({ ok: true, url }))
      const fx = fetchFals()
      expect((await veziPozaObservatie(client, 1, { fetchFn: fx.f, baza: BAZA })).stare, String(url)).toBe('eroare')
      expect(fx.j).toEqual([])
    }
    const { client } = clientFals(ok({ ok: false, url: URL_OK }))
    const fx = fetchFals()
    expect((await veziPozaObservatie(client, 1, { fetchFn: fx.f, baza: BAZA })).stare).toBe('eroare')
    expect(fx.j).toEqual([])
  })
  it('originea proiectului e OBLIGATORIE (fail-closed): fără ea / http / invalidă nimic nu e valid; cu ea doar aceeași origine https', () => {
    for (const b of [undefined, null, '', 'nu-e-url', 'http://proiect.supabase.test']) expect(urlPozaValid(URL_OK, b), String(b)).toBe(false)
    expect(urlPozaValid(URL_OK, BAZA)).toBe(true)
    expect(urlPozaValid(URL_OK, BAZA + '/')).toBe(true)
    expect(urlPozaValid(URL_OK.replace('https:', 'http:'), BAZA)).toBe(false)
    expect(urlPozaValid(URL_OK, 'https://alt.supabase.test')).toBe(false)
    expect(urlPozaValid(URL_OK.replace('https://', 'https://u:p@'), BAZA)).toBe(false)
  })
  it('fără originea configurată: mesaj de configurare, NIMIC cerut serverului / descărcat', async () => {
    for (const baza of [undefined, null, '', 'http://proiect.supabase.test']) {
      const { client, j } = clientFals(ok({ ok: true, url: `https://rau.test/storage/v1/object/sign/portal-observatii/observatii/121/${P}.jpg?token=t` }))
      const fx = fetchFals()
      expect(await veziPozaObservatie(client, 1, { fetchFn: fx.f, baza })).toEqual({ stare: 'eroare', mesaj: MESAJ_CONFIG })
      expect(j).toEqual([])
      expect(fx.j).toEqual([])
    }
  })
  // Clientul REAL supabase-js (versiunea din package-lock) cu fetch fals la rețea: la non-2xx, functions-js întoarce
  // { data: null, error: FunctionsHttpError } cu error.context = Response-ul NECITIT -> mesajul din codul serverului ajunge în ecran
  it('supabase-js real: 404 POZE_FISIER_LIPSA / 403 / 200 trec prin FunctionsHttpError.context ca în browser', async () => {
    const { createClient } = await import('@supabase/supabase-js')
    const { FunctionsHttpError } = await import('@supabase/functions-js')
    const cereri = []
    let urm = null
    const client = createClient(BAZA, 'cheie-anon-test', { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
      global: { fetch: async (url, opt) => { cereri.push([String(url), opt?.body]); return urm() } } })
    const json = (status, corp) => () => new Response(JSON.stringify(corp), { status, headers: { 'content-type': 'application/json' } })
    // verificarea formei reale: eroarea e FunctionsHttpError și context-ul e Response-ul
    urm = json(404, { ok: false, eroare: 'POZE_FISIER_LIPSA' })
    const brut = await client.functions.invoke(FUNCTIE, { body: { actiune: ACTIUNE_VEZI, id: 7 } })
    expect(brut.data).toBe(null)
    expect(brut.error).toBeInstanceOf(FunctionsHttpError)
    expect(brut.error.context).toBeInstanceOf(Response)
    expect(brut.error.context.status).toBe(404)
    for (const [raspuns, asteptat] of [[json(404, { ok: false, eroare: 'POZE_FISIER_LIPSA' }), { stare: 'eroare', mesaj: MESAJE_VEZI.POZE_FISIER_LIPSA }],
      [json(403, { ok: false, eroare: 'POZE_ACCES_REFUZAT' }), { stare: 'eroare', mesaj: MESAJE_VEZI.POZE_ACCES_REFUZAT }],
      [json(500, { ok: false, eroare: 'POZE_EROARE' }), { stare: 'eroare', mesaj: MESAJ_RETEA }]]) {
      urm = raspuns
      const fx = fetchFals()
      expect(await veziPozaObservatie(client, 7, { fetchFn: fx.f, baza: BAZA })).toEqual(asteptat)
      expect(fx.j).toEqual([])
    }
    urm = json(200, { ok: true, url: URL_OK, expira_in: 300 })
    const fx = fetchFals()
    expect((await veziPozaObservatie(client, 7, { fetchFn: fx.f, baza: BAZA })).stare).toBe('ok')
    expect(fx.j.map(x => x[0])).toEqual([URL_OK])
    expect(cereri.every(([u]) => u === `${BAZA}/functions/v1/${FUNCTIE}`)).toBe(true)
    expect(cereri.map(([, b]) => JSON.parse(b))).toEqual(Array(5).fill({ actiune: ACTIUNE_VEZI, id: 7 }))
  })
  it('descărcarea: 404 = fișier lipsă; altă eroare / rețea / gol / nu e imagine = reîncercare', async () => {
    const cazuri = [[() => new Response('x', { status: 404 }), MESAJE_VEZI.POZE_FISIER_LIPSA], [() => new Response('x', { status: 400 }), MESAJ_RETEA],
      [() => { throw new TypeError('Failed to fetch') }, MESAJ_RETEA], [() => new Response(new Blob([]), { status: 200 }), MESAJ_RETEA],
      [() => new Response(new Blob(['<html>'], { type: 'text/html' }), { status: 200 }), MESAJ_RETEA]]
    for (const [r, mesaj] of cazuri) {
      const { client } = clientFals(ok({ ok: true, url: URL_OK }))
      expect(await veziPozaObservatie(client, 1, { fetchFn: fetchFals(r).f, baza: BAZA })).toEqual({ stare: 'eroare', mesaj })
    }
  })
})

describe('veziPozaObservatie - redirecturi (Jakarinos r1, P1)', () => {
  it('raspuns redirectionat sau cu adresa finala pe alta origine = eroare, fara imagine', async () => {
    for (const mod of ['redirected', 'url']) {
      const { client } = clientFals(ok({ ok: true, url: URL_OK, expira_in: 300 }))
      const fx = fetchFals(() => {
        const r = new Response(jpeg(), { status: 200, headers: { 'content-type': 'image/jpeg' } })
        if (mod === 'redirected') Object.defineProperty(r, 'redirected', { value: true })
        else Object.defineProperty(r, 'url', { value: 'https://rau.test/x.jpg' })
        return r
      })
      expect(await veziPozaObservatie(client, 1, { fetchFn: fx.f, baza: BAZA }), mod).toEqual({ stare: 'eroare', mesaj: MESAJ_RETEA })
    }
  })
  it('fetch refuza redirectul (redirect: error -> TypeError) = eroare de retea', async () => {
    const { client } = clientFals(ok({ ok: true, url: URL_OK, expira_in: 300 }))
    const fx = fetchFals(() => { throw new TypeError('redirect mode is set to error') })
    expect(await veziPozaObservatie(client, 1, { fetchFn: fx.f, baza: BAZA })).toEqual({ stare: 'eroare', mesaj: MESAJ_RETEA })
  })
})
