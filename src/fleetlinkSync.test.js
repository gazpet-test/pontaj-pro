// Teste pentru supabase/functions/_shared/fleetlink.mjs (funcția edge fleetlink-sync, FleetLink faza 1 = orele). Fără rețea, fără BD:
// fetch fals (răspunsuri FleetLink inventate — seriile NU sunt ale utilajelor reale) + client BD fals care înregistrează apelurile RPC.
// Decizia pe citire (legată / nelegată / suspectă: ore mai mici, plafon, ritm) e în BD (fn_fleetlink_rulare_inchide) și se testează pe SQL-ul
// real în scripts/pglite/test_logistica_fleetlink_local.mjs; aici: că funcția edge trimite exact citirile din răspuns și întoarce verdictul BD.
import { describe, it, expect, vi } from 'vitest'
import {
  serieCanonica, oreValide, momentValid, citesteConfig, paginaUrmatoare, extrageCitiri, citesteFleetLink, ruleazaSync, poarta, handler, LIMITE, SECRETE,
  diagnosticRaspuns, CHEI_CUNOSCUTE, SEMNALE, parseazaXml, fleetDinXml, citesteCorpFleet, LIMITE_XML, NS_ISO,
} from '../supabase/functions/_shared/fleetlink.mjs'

const TOKEN_URL = 'https://auth.flota.test/oauth/token'
const ENDPOINT = 'https://api.flota.test/aemp/2.0-ext/Fleet'
const ENV = { FLEETLINK_TOKEN_URL: TOKEN_URL, FLEETLINK_USERNAME: 'utilizator-test', FLEETLINK_PASSWORD: 'parola-test', FLEETLINK_ENDPOINT_EXT: ENDPOINT }
const env = (o = {}) => k => ({ ...ENV, ...o })[k]
const TOK = 'tok-abc.123'

// 2 compresoare Y35 + 1 uscător CDR+ 980 (serii inventate), forma AEMP 2.0: fiecare element = un obiect cu o singură cheie (seria)
const utilaj = (serie, ore, moment, extra = {}) => ({ [serie]: { CumulativeOperatingHours: { datetime: moment, Hour: ore }, ...extra } })
const FLOTA_3 = {
  Fleet: {
    version: '2', snapshotTime: '2026-12-17T05:30:00Z', Links: [{ rel: 'self', href: ENDPOINT + '/1' }],
    Equipment: [
      utilaj('TST900001', 1523.4, '2026-12-17T05:12:00Z', { Maintenance: { x: 1 }, DischargePressure: { Bar: 7.1 } }),
      utilaj('TST 900002', '987.25', '2026-12-17T07:10:00+02:00'),
      utilaj('tst-cdr-980', 412, '2026-12-16T22:00:00.123456Z', { DewPoint: { C: 3 } }),
    ],
  },
}
const raspuns = (status, corp, hdr = {}) => new Response(typeof corp === 'string' ? corp : JSON.stringify(corp), { status, headers: { 'Content-Type': 'application/json', ...hdr } })

// fetch fals pe URL: rute = { url: () => Response }; înregistrează toate apelurile
function fetchFals(rute) {
  const apeluri = []
  const f = vi.fn(async (url, init) => {
    apeluri.push({ url: String(url), init })
    const r = rute[String(url)]
    if (!r) throw new TypeError('retea: ' + url)
    return r(init)
  })
  f.apeluri = apeluri
  return f
}
const tokenOk = () => raspuns(200, { access_token: TOK, token_type: 'Bearer', expires_in: 3600 })

// client BD fals: rpc(fn, args) → răspunsurile programate; înregistrează apelurile
function bdFals({ porneste = { data: { ok: true, rulare: 7 }, error: null }, inchide = null, secretOk = false, user = null, drept = true } = {}) {
  const apeluri = []
  const sb = {
    rpc: vi.fn(async (fn, args) => {
      apeluri.push({ fn, args })
      if (fn === 'fn_fleetlink_rulare_porneste') return porneste
      if (fn === 'fn_fleetlink_rulare_inchide') return inchide || { data: { ok: true, rulare: args.p_rulare, stare: 'ok', eroare: null, legate: 2, nelegate: 1, ambigue: 0, noi_valide: 1, suspecte: 1, repetate: 0, conflicte: 0 }, error: null }
      return { data: null, error: { code: 'X' } }
    }),
    auth: { getUser: vi.fn(async jwt => (user && jwt === 'jwt-bun' ? { data: { user: { id: user } }, error: null } : { data: { user: null }, error: { message: 'invalid' } })) },
  }
  const sbUtilizator = vi.fn(() => ({ rpc: vi.fn(async fn => (fn === 'fn_fleetlink_poate_porni' ? (drept instanceof Error ? { data: null, error: { code: '500' } } : { data: drept, error: null }) : { data: null, error: { code: 'X' } })) }))
  const esteApelIntern = vi.fn(async req => secretOk && req.headers.get('x-intern-secret') === 'a'.repeat(64))
  return { sb, sbUtilizator, esteApelIntern, apeluri }
}
const inchis = apeluri => apeluri.find(a => a.fn === 'fn_fleetlink_rulare_inchide')?.args.p_rezultat
const UID = '11111111-2222-4333-8444-555555555555'

describe('forma canonică a seriei (aceeași regulă ca fn_fleetlink_serie_canonica)', () => {
  it('scoate spațiile ASCII, majuscule, păstrează . _ / -', () => {
    expect(serieCanonica(' tst 900002 ')).toBe('TST900002')
    expect(serieCanonica('app\t570\r\n190')).toBe('APP570190')
    expect(serieCanonica('cai-812.5/x_1')).toBe('CAI-812.5/X_1')
  })
  it('refuză gol, non-ASCII, început cu semn, prea lung, non-text', () => {
    for (const s of ['', '   ', '-ABC', 'ABĂ1', 'straße', 'A'.repeat(65), 'A B?', null, 12345, undefined]) expect(serieCanonica(s)).toBe(null)
    expect(serieCanonica('A'.repeat(64))).toBe('A'.repeat(64))
  })
  it('spațiul fără întrerupere (NBSP) NU se scoate (aceeași clasă ASCII ca în SQL) → serie invalidă', () => {
    expect(serieCanonica('TST' + String.fromCharCode(160) + '1')).toBe(null)
  })
})

describe('orele și momentul', () => {
  it('ore: număr sau text zecimal, rotunjit explicit la 2 zecimale; negativ / NaN / ≥ 1.000.000 = null', () => {
    expect(oreValide(1523.4)).toBe(1523.4)
    expect(oreValide('987.25')).toBe(987.25)
    expect(oreValide(10.005 + 0.001)).toBe(10.01)
    expect(oreValide(0)).toBe(0)
    for (const v of [-1, NaN, Infinity, 1000000, 999999.996, '1,5', '1e3', '', null, {}, true]) expect(oreValide(v)).toBe(null)
  })
  it('moment: ISO cu fus → UTC; fără fus / dată imposibilă / an în afara 2000–2100 = null', () => {
    expect(momentValid('2026-12-17T07:10:00+02:00')).toBe('2026-12-17T05:10:00.000Z')
    expect(momentValid('2026-12-17T07:10:00+0200')).toBe('2026-12-17T05:10:00.000Z')
    expect(momentValid('2026-12-16T22:00:00.123456Z')).toBe('2026-12-16T22:00:00.123Z')
    expect(momentValid('2026-12-17T05:12Z')).toBe('2026-12-17T05:12:00.000Z')
    for (const v of ['2026-12-17T05:12:00', '2026-02-30T00:00:00Z', '2026-13-01T00:00:00Z', '1999-12-31T23:59:59Z', '2026-12-17 05:12:00Z',
      '2026-12-17T24:00:00Z', 'ieri', '', null, 1734412320000]) expect(momentValid(v)).toBe(null)
  })
})

describe('configurarea (Edge Secrets)', () => {
  it('lipsă / http / credențiale în URL / query = refuz; altfel config', () => {
    expect(SECRETE).toEqual(['FLEETLINK_TOKEN_URL', 'FLEETLINK_USERNAME', 'FLEETLINK_PASSWORD', 'FLEETLINK_ENDPOINT_EXT'])
    expect(citesteConfig(env({ FLEETLINK_PASSWORD: '' })).eroare).toBe('configurare_lipsa')
    expect(citesteConfig(env({ FLEETLINK_TOKEN_URL: 'http://auth.flota.test/t' })).eroare).toBe('configurare_invalida')
    expect(citesteConfig(env({ FLEETLINK_ENDPOINT_EXT: 'https://u:p@api.flota.test/F' })).eroare).toBe('configurare_invalida')
    expect(citesteConfig(env({ FLEETLINK_ENDPOINT_EXT: 'https://api.flota.test/F?x=1' })).eroare).toBe('configurare_invalida')
    expect(citesteConfig(env({ FLEETLINK_ENDPOINT_EXT: 'nu e url' })).eroare).toBe('configurare_invalida')
    const c = citesteConfig(env({ FLEETLINK_ENDPOINT_EXT: ENDPOINT + '/' }))
    expect(c.ok).toBe(true)
    expect(c.cfg.endpoint).toBe(ENDPOINT)
    expect(c.cfg.origine).toBe('https://api.flota.test')
  })
})

describe('citirea FleetLink (token + toate paginile + extragere)', () => {
  const d = f => ({ fetch: f, acum: () => 1000, termen: 1000 + LIMITE.termenTotalMs })

  it('răspuns cu 3 utilaje (2 × Y35 + CDR+ 980): token Basic, GET Bearer pe /1, 3 citiri canonice', async () => {
    const f = fetchFals({ [TOKEN_URL]: tokenOk, [ENDPOINT + '/1']: () => raspuns(200, FLOTA_3) })
    const r = await citesteFleetLink(env(), d(f))
    expect(r).toEqual({
      eroare: null, pagini: 1, utilaje_citite: 3, fara_ore: 0, invalide: 0,
      campuri: ['CumulativeOperatingHours', 'DewPoint', 'DischargePressure', 'Maintenance'],
      citiri: [
        { serie: 'TST900001', citit_la: '2026-12-17T05:12:00.000Z', ore: 1523.4 },
        { serie: 'TST900002', citit_la: '2026-12-17T05:10:00.000Z', ore: 987.25 },
        { serie: 'TST-CDR-980', citit_la: '2026-12-16T22:00:00.123Z', ore: 412 },
      ],
    })
    const [tok, fl] = f.apeluri
    expect(tok.init.method).toBe('POST')
    expect(tok.init.body).toBe('grant_type=client_credentials')
    expect(tok.init.headers.Authorization).toBe('Basic ' + Buffer.from('utilizator-test:parola-test').toString('base64'))
    expect(tok.init.headers['Content-Type']).toBe('application/x-www-form-urlencoded')
    expect(fl.init.method).toBe('GET')
    expect(fl.init.headers.Authorization).toBe('Bearer ' + TOK)
    for (const a of f.apeluri) expect(a.init.redirect).toBe('manual')   // nicio redirecționare urmată cu antetul de autorizare
  })

  it('paginare: Links rel=next (relativ și absolut) → toate paginile, în ordine', async () => {
    const p1 = { Fleet: { Links: [{ rel: 'self', href: ENDPOINT + '/1' }, { rel: 'Next', href: '2' }], Equipment: [utilaj('A1', 1, '2026-12-17T05:00:00Z')] } }
    const p2 = { Fleet: { Links: [{ rel: 'next', href: ENDPOINT + '/3' }], Equipment: [utilaj('A2', 2, '2026-12-17T05:00:00Z')] } }
    const p3 = { Fleet: { Links: [{ rel: 'last', href: ENDPOINT + '/3' }], Equipment: [utilaj('A3', 3, '2026-12-17T05:00:00Z')] } }
    const f = fetchFals({ [TOKEN_URL]: tokenOk, [ENDPOINT + '/1']: () => raspuns(200, p1), [ENDPOINT + '/2']: () => raspuns(200, p2), [ENDPOINT + '/3']: () => raspuns(200, p3) })
    const r = await citesteFleetLink(env(), d(f))
    expect(r.eroare).toBe(null)
    expect(r.pagini).toBe(3)
    expect(r.citiri.map(c => c.serie)).toEqual(['A1', 'A2', 'A3'])
    expect(f.apeluri.map(a => a.url)).toEqual([TOKEN_URL, ENDPOINT + '/1', ENDPOINT + '/2', ENDPOINT + '/3'])
  })

  it('next spre altă origine / http / buclă / două next = paginare_invalida, tokenul NU pleacă spre altă adresă', async () => {
    for (const [href, rute] of [
      ['https://alt.exemplu.test/Fleet/2', {}],
      ['http://api.flota.test/aemp/2.0-ext/Fleet/2', {}],
      [ENDPOINT + '/1', {}],
    ]) {
      const p1 = { Fleet: { Links: [{ rel: 'next', href }], Equipment: [] } }
      const f = fetchFals({ [TOKEN_URL]: tokenOk, [ENDPOINT + '/1']: () => raspuns(200, p1), ...rute })
      const r = await citesteFleetLink(env(), d(f))
      expect(r.eroare).toBe('paginare_invalida')
      expect(f.apeluri.every(a => a.url.startsWith('https://auth.flota.test/') || a.url.startsWith(ENDPOINT))).toBe(true)
      expect(f.apeluri.length).toBe(2)
    }
    expect(paginaUrmatoare([{ rel: 'next', href: '2' }, { rel: 'next', href: '3' }], ENDPOINT + '/1', 'https://api.flota.test').ok).toBe(false)
    expect(paginaUrmatoare('2', ENDPOINT + '/1', 'https://api.flota.test').ok).toBe(false)
    expect(paginaUrmatoare(undefined, ENDPOINT + '/1', 'https://api.flota.test')).toEqual({ ok: true, url: null })
  })

  it('răspuns gol: Equipment [] sau lipsă = 0 utilaje, fără eroare; Fleet lipsă / JSON stricat / Equipment ne-listă = raspuns_invalid', async () => {
    for (const corp of [{ Fleet: { version: '2', Equipment: [] } }, { Fleet: { version: '2' } }]) {
      const f = fetchFals({ [TOKEN_URL]: tokenOk, [ENDPOINT + '/1']: () => raspuns(200, corp) })
      expect(await citesteFleetLink(env(), d(f))).toEqual({ eroare: null, pagini: 1, utilaje_citite: 0, fara_ore: 0, invalide: 0, campuri: [], citiri: [] })
    }
    for (const corp of [{ altceva: 1 }, '{nu e json', { Fleet: { Equipment: { x: 1 } } }, '']) {
      const f = fetchFals({ [TOKEN_URL]: tokenOk, [ENDPOINT + '/1']: () => raspuns(200, corp) })
      expect((await citesteFleetLink(env(), d(f))).eroare).toBe('raspuns_invalid')
    }
  })

  it('401 la token = token_refuzat (http 401), flota NU se cere; 500 = token_indisponibil; fără access_token = token_invalid; rețea = indisponibil', async () => {
    let f = fetchFals({ [TOKEN_URL]: () => raspuns(401, { error: 'invalid_client' }) })
    expect(await citesteFleetLink(env(), d(f))).toEqual({ eroare: 'token_refuzat', http_status: 401 })
    expect(f.apeluri.length).toBe(1)
    f = fetchFals({ [TOKEN_URL]: () => raspuns(503, 'x') })
    expect(await citesteFleetLink(env(), d(f))).toEqual({ eroare: 'token_indisponibil', http_status: 503 })
    for (const corp of [{ token_type: 'Bearer' }, { access_token: 'are spatiu', token_type: 'Bearer' }, { access_token: TOK, token_type: 'mac' }, 'x']) {
      f = fetchFals({ [TOKEN_URL]: () => raspuns(200, corp) })
      expect((await citesteFleetLink(env(), d(f))).eroare).toBe('token_invalid')
    }
    f = fetchFals({})
    expect(await citesteFleetLink(env(), d(f))).toEqual({ eroare: 'token_indisponibil', http_status: null })
  })

  it('flota: 401/403 = flota_refuzata; 302 (neurmat) / 500 = flota_indisponibila; corp peste plafon = raspuns_invalid', async () => {
    const caz = async (r) => citesteFleetLink(env(), d(fetchFals({ [TOKEN_URL]: tokenOk, [ENDPOINT + '/1']: () => r })))
    expect(await caz(raspuns(403, {}))).toEqual({ eroare: 'flota_refuzata', http_status: 403, pagini: 0 })
    expect((await caz(raspuns(302, '', { Location: 'https://alt.exemplu.test/' }))).eroare).toBe('flota_indisponibila')
    expect((await caz(raspuns(500, {}))).eroare).toBe('flota_indisponibila')
    expect((await caz(raspuns(200, 'x'.repeat(LIMITE.octetiRaspuns + 1)))).eroare).toBe('raspuns_invalid')
  })

  it('termenul total depășit = timp_depasit (nu se mai cere nimic)', async () => {
    let t = 0
    const f = fetchFals({ [TOKEN_URL]: () => { t = LIMITE.termenTotalMs + 1; return tokenOk() }, [ENDPOINT + '/1']: () => raspuns(200, FLOTA_3) })
    const r = await citesteFleetLink(env(), { fetch: f, acum: () => t, termen: LIMITE.termenTotalMs })
    expect(r.eroare).toBe('timp_depasit')
    expect(f.apeluri.length).toBe(1)
  })

  it('cererea agățată e întreruptă la timeout (AbortController) = timp_depasit', async () => {
    vi.useFakeTimers()
    try {
      const f = vi.fn((url, init) => new Promise((_, rej) => init.signal.addEventListener('abort', () => rej(new Error('abort')))))
      const p = citesteFleetLink(env(), { fetch: f, acum: () => 0, termen: LIMITE.termenTotalMs })
      await vi.advanceTimersByTimeAsync(LIMITE.timeoutCerereMs + 1)
      expect(await p).toEqual({ eroare: 'timp_depasit', http_status: null })
    } finally { vi.useRealTimers() }
  })

  it('nimic nu dispare tacit: fără ore = fara_ore; element cu 2 chei / serie invalidă / dată fără fus / ore negative = invalide', () => {
    const r = extrageCitiri([
      utilaj('OK1', 5, '2026-12-17T05:00:00Z'),
      { FARA1: { Location: { Latitude: 1 } } },
      { A: { CumulativeOperatingHours: { datetime: '2026-12-17T05:00:00Z', Hour: 1 } }, B: {} },
      utilaj('serie cu?semn', 1, '2026-12-17T05:00:00Z'),
      utilaj('DATA1', 1, '2026-12-17T05:00:00'),
      utilaj('NEG1', -3, '2026-12-17T05:00:00Z'),
      { STR1: 'nu e obiect' },
      null, 7, [],
    ])
    expect(r.citiri).toEqual([{ serie: 'OK1', citit_la: '2026-12-17T05:00:00.000Z', ore: 5 }])
    expect(r.fara_ore).toBe(1)
    expect(r.invalide).toBe(8)
    expect(r.campuri).toEqual(['CumulativeOperatingHours', 'Location'])
  })
})

describe('rularea (BD fals: porneste → citire → inchide)', () => {
  const rulare = async (o = {}, rute = { [TOKEN_URL]: tokenOk, [ENDPOINT + '/1']: () => raspuns(200, FLOTA_3) }) => {
    const b = bdFals(o)
    const r = await ruleazaSync({ sb: b.sb, env: env(), fetch: fetchFals(rute), apelant: o.apelant || 'cron', userId: o.userId ?? null, acum: () => 0 })
    return { r, b }
  }

  it('cron: pornește fără utilizator, trimite la închidere EXACT citirile din răspuns; răspunsul = verdictul BD (nelegată / suspectă)', async () => {
    const { r, b } = await rulare()
    expect(b.apeluri[0]).toEqual({ fn: 'fn_fleetlink_rulare_porneste', args: { p_apelant: 'cron', p_user: null } })
    const rez = inchis(b.apeluri)
    expect(b.apeluri[1].args.p_rulare).toBe(7)
    expect(rez.eroare).toBe(null)
    expect(rez.citiri.map(c => c.serie)).toEqual(['TST900001', 'TST900002', 'TST-CDR-980'])
    expect(r.status).toBe(200)
    expect(r.body).toEqual({ ok: true, rulare: 7, stare: 'ok', eroare: null, deja: false,
      contoare: { pagini: 1, utilaje_citite: 3, fara_ore: 0, invalide: 0, legate: 2, nelegate: 1, ambigue: 0, noi_valide: 1, suspecte: 1, repetate: 0, conflicte: 0 } })
  })

  it('buton: p_user = contul verificat; cron nu trimite niciodată p_user', async () => {
    const { b } = await rulare({ apelant: 'buton', userId: UID })
    expect(b.apeluri[0].args).toEqual({ p_apelant: 'buton', p_user: UID })
    const { b: b2 } = await rulare({ apelant: 'cron', userId: UID })
    expect(b2.apeluri[0].args).toEqual({ p_apelant: 'cron', p_user: null })
  })

  it('401 la token: rularea se închide cu eroarea (cod + http), fără citiri', async () => {
    const { r, b } = await rulare({ inchide: { data: { ok: false, rulare: 7, stare: 'eroare', eroare: 'token_refuzat' }, error: null } }, { [TOKEN_URL]: () => raspuns(401, {}) })
    expect(inchis(b.apeluri)).toEqual({ eroare: 'token_refuzat', http_status: 401 })
    expect(r.body.ok).toBe(false)
    expect(r.body.eroare).toBe('token_refuzat')
  })

  it('altă rulare în curs / prea des = 409, FleetLink NU se cere; fără drept în BD = 403', async () => {
    for (const motiv of ['ocupat', 'prea_des']) {
      const b = bdFals({ porneste: { data: { ok: false, motiv }, error: null } })
      const f = fetchFals({})
      const r = await ruleazaSync({ sb: b.sb, env: env(), fetch: f, apelant: 'buton', userId: UID })
      expect(r).toEqual({ status: 409, body: { ok: false, error: motiv } })
      expect(f).not.toHaveBeenCalled()
      expect(b.apeluri.length).toBe(1)
    }
    const b = bdFals({ porneste: { data: null, error: { code: '42501' } } })
    expect((await ruleazaSync({ sb: b.sb, env: env(), fetch: fetchFals({}), apelant: 'buton', userId: UID })).status).toBe(403)
  })

  it('eroare la închidere = rezultat NECUNOSCUT (500), fără reîncercare', async () => {
    const { r, b } = await rulare({ inchide: { data: null, error: { code: '57014' } } })
    expect(r).toEqual({ status: 500, body: { ok: false, rulare: 7, error: 'rezultat_necunoscut' } })
    expect(b.apeluri.filter(a => a.fn === 'fn_fleetlink_rulare_inchide').length).toBe(1)
  })
})

describe('poarta + handler', () => {
  const req = (h = {}, method = 'POST') => new Request('https://edge.test/functions/v1/fleetlink-sync', { method, headers: h, body: method === 'POST' ? '{}' : undefined })
  const deps = (o = {}) => { const b = bdFals(o); return { ...b, env: env(), fetch: fetchFals({ [TOKEN_URL]: tokenOk, [ENDPOINT + '/1']: () => raspuns(200, FLOTA_3) }), acum: () => 0 } }

  it('fără antete = 401; JWT invalid (ex. cheia anon) = 401; utilizator fără drept = 403; eroare la verificarea dreptului = 403', async () => {
    expect((await poarta(req(), deps())).status).toBe(401)
    expect((await poarta(req({ Authorization: 'Bearer cheia-anon' }), deps({ user: UID }))).status).toBe(401)
    expect((await poarta(req({ Authorization: 'Bearer jwt-bun' }), deps({ user: UID, drept: false }))).status).toBe(403)
    expect((await poarta(req({ Authorization: 'Bearer jwt-bun' }), deps({ user: UID, drept: new Error('x') }))).status).toBe(403)
    expect((await poarta(req({ Authorization: 'Bearer jwt-bun' }), deps({ user: 'nu-e-uuid', drept: true }))).status).toBe(401)
  })
  it('secret intern = cron; JWT cu drept = buton (dreptul cerut CU JWT-ul utilizatorului)', async () => {
    expect(await poarta(req({ 'x-intern-secret': 'a'.repeat(64) }), deps({ secretOk: true }))).toEqual({ ok: true, apelant: 'cron', userId: null })
    const dp = deps({ user: UID, drept: true })
    expect(await poarta(req({ Authorization: 'Bearer jwt-bun' }), dp)).toEqual({ ok: true, apelant: 'buton', userId: UID })
    expect(dp.sbUtilizator).toHaveBeenCalledWith('jwt-bun')
    // secret greșit, fără JWT = 401 (nu cron)
    expect((await poarta(req({ 'x-intern-secret': 'b'.repeat(64) }), deps({ secretOk: true }))).status).toBe(401)
  })
  it('handler: OPTIONS / GET / refuz fără să atingă BD-ul rulărilor; jurnalul nu conține serii, token sau parola', async () => {
    const d0 = deps()
    expect((await handler(req({}, 'OPTIONS'), d0)).status).toBe(200)
    expect((await handler(req({}, 'GET'), d0)).status).toBe(405)
    expect((await handler(req(), d0)).status).toBe(401)
    expect(d0.apeluri.length).toBe(0)
    const log = vi.spyOn(console, 'log').mockImplementation(() => {})
    try {
      const r = await handler(req({ 'x-intern-secret': 'a'.repeat(64) }), deps({ secretOk: true }))
      expect(r.status).toBe(200)
      const corp = await r.json()
      expect(corp.apelant).toBe('cron')
      expect(corp.ok).toBe(true)
      const tot = JSON.stringify(log.mock.calls) + JSON.stringify(corp)
      for (const s of ['TST900001', 'TST900002', TOK, 'parola-test', 'utilizator-test', 'flota.test']) expect(tot).not.toContain(s)
    } finally { log.mockRestore() }
  })
})

// 19.12.2026: rularea din edge-ul Supabase a dat raspuns_invalid (HTTP 200) unde node-ul de pe server merge → diagnosticul STRUCTURAL
// (review #1445 r1: fără text din corp — niciun filtru nu garantează că un corp arbitrar nu conține secrete)
describe('diagnosticul la un răspuns de neînțeles (structural, fără text din corp, nu intră în BD)', () => {
  // exemplele de scurgere din review (r1) + altele: niciunul nu are voie să apară în diagnostic / jurnal / răspuns
  const SECRETE_IN_CORP = ['p@ss-sec', 'abc123tok', 'sid-xyz789', 'dXNlcjpw', 'eyJhbGciOi.eyJzdWIi.c2ln', TOK, 'parola-test']
  const html = '<!DOCTYPE html><html><head><title>Attention Required! | Cloudflare</title></head><body>{"credential":"p@ss-sec"} access%5Ftoken=abc123tok ' +
    '<input name="password" value="p@ss-sec"> Set-Cookie: sid=sid-xyz789 dXNlcjpw eyJhbGciOi.eyJzdWIi.c2ln Bearer ' + TOK + '</body></html>'
  const faraSecrete = o => { const j = JSON.stringify(o); for (const x of SECRETE_IN_CORP) expect(j).not.toContain(x) }
  it('HTML 200: forma html, primul caracter „<”, tip MIME de bază, semnale DOAR din lista fixă; nimic din corp', () => {
    const d = diagnosticRaspuns({ status: 200, ct: 'text/html', text: html })
    expect(d).toEqual({ http: 200, content_type: 'text/html', octeti: new TextEncoder().encode(html).byteLength, primul_caracter: '<', forma: 'html',
      semnale: ['cloudflare'] })
    expect(d.semnale.every(w => SEMNALE.includes(w))).toBe(true)
    faraSecrete(d)
  })
  it('JSON cu altă formă: doar cheile dintr-o LISTĂ FIXĂ + câte sunt altele; un SECRET ca nume de cheie (ambele niveluri) nu apare (r2)', () => {
    const corp = JSON.stringify({ fleet: 1, Fleet: { equipment: [], abc123tok: 1, Links: [] }, message: 'p@ss-sec', abc123tok: 2, 'eyJhbGciOi.eyJzdWIi.c2ln': 1, sid_xyz789: 3 })
    const d = diagnosticRaspuns({ status: 200, ct: 'application/json', text: corp })
    expect(d).toEqual({ http: 200, content_type: 'application/json', octeti: new TextEncoder().encode(corp).byteLength, primul_caracter: '{', forma: 'json',
      chei: ['Fleet', 'fleet', 'message'], alte_chei: 3, tip_json: 'object', tip_fleet: 'object', chei_fleet: ['Links', 'equipment'], alte_chei_fleet: 1, semnale: ['fleet', 'equipment'] })
    expect([...d.chei, ...d.chei_fleet].every(k => CHEI_CUNOSCUTE.includes(k))).toBe(true)
    faraSecrete(d)
  })
  it('tipul conținutului: doar tipul MIME de bază din listă; parametrii și tipurile necunoscute nu trec (antet extern)', async () => {
    const f = fetchFals({ [TOKEN_URL]: tokenOk, [ENDPOINT + '/1']: () => raspuns(200, 'x', { 'Content-Type': 'text/html; charset=utf-8; token=abc123tok' }) })
    const r1 = await ruleazaSync({ sb: bdFals().sb, env: env(), fetch: f, apelant: 'cron' })
    expect(r1.body.diagnostic.content_type).toBe('text/html')
    const g = fetchFals({ [TOKEN_URL]: tokenOk, [ENDPOINT + '/1']: () => raspuns(200, 'x', { 'Content-Type': 'x-secret/abc123tok' }) })
    const r2 = await ruleazaSync({ sb: bdFals().sb, env: env(), fetch: g, apelant: 'cron' })
    expect(r2.body.diagnostic).toMatchObject({ content_type: 'altul', forma: 'text', primul_caracter: 'altul' })
    faraSecrete(r1.body); faraSecrete(r2.body)
  })
  it('rularea: raspuns_invalid în BD fără diagnostic; diagnosticul în răspuns; răspunsul corect NU are diagnostic', async () => {
    const f = fetchFals({ [TOKEN_URL]: tokenOk, [ENDPOINT + '/1']: () => raspuns(200, html, { 'Content-Type': 'text/html' }) })
    const b = bdFals()
    const r = await ruleazaSync({ sb: b.sb, env: env(), fetch: f, apelant: 'cron' })
    expect(inchis(b.apeluri)).toEqual({ eroare: 'raspuns_invalid', http_status: 200, pagini: 0 })
    expect(r.body.diagnostic).toMatchObject({ forma: 'html', semnale: ['cloudflare'] })
    faraSecrete(r.body)
    const g = fetchFals({ [TOKEN_URL]: tokenOk, [ENDPOINT + '/1']: () => raspuns(200, FLOTA_3) })
    expect((await ruleazaSync({ sb: bdFals().sb, env: env(), fetch: g, apelant: 'cron' })).body).not.toHaveProperty('diagnostic')
  })
  it('token de neînțeles: diagnostic doar cu status / tip / mărime (fără formă, chei, semnale)', async () => {
    const f = fetchFals({ [TOKEN_URL]: () => raspuns(200, '{"acces":"' + TOK + '"', { 'Content-Type': 'application/json' }) })
    const b = bdFals()
    const r = await ruleazaSync({ sb: b.sb, env: env(), fetch: f, apelant: 'cron' })
    expect(inchis(b.apeluri)).toEqual({ eroare: 'token_invalid', http_status: 200 })
    expect(r.body.diagnostic).toEqual({ http: 200, content_type: 'application/json', octeti: new TextEncoder().encode('{"acces":"' + TOK + '"').byteLength })
    faraSecrete(r.body)
  })
  it('corp peste plafon: doar status / tip / „peste_plafon”', () => {
    expect(diagnosticRaspuns({ status: 200, ct: 'text/html', preaMare: true })).toEqual({ http: 200, content_type: 'text/html', octeti: 'peste_plafon' })
  })
  it('handler: CRON (pg_net păstrează corpul în BD) → răspunsul FĂRĂ diagnostic; jurnalul îl are, fără secrete (r2)', async () => {
    const f = fetchFals({ [TOKEN_URL]: tokenOk, [ENDPOINT + '/1']: () => raspuns(200, html, { 'Content-Type': 'text/html' }) })
    const b = bdFals({ secretOk: true })
    const log = vi.spyOn(console, 'log').mockImplementation(() => {})
    try {
      const res = await handler(new Request('https://x.test', { method: 'POST', headers: { 'x-intern-secret': 'a'.repeat(64) } }), { ...b, env: env(), fetch: f })
      const corp = await res.json()
      expect(corp.apelant).toBe('cron'); expect(corp.eroare).toBe(null)
      expect(corp).not.toHaveProperty('diagnostic')
      const scris = log.mock.calls.map(c => c.join(' ')).join('\n')
      expect(scris).toContain('"semnale":["cloudflare"]')
      for (const x of SECRETE_IN_CORP) expect(scris).not.toContain(x)
      faraSecrete(corp)
    } finally { log.mockRestore() }
  })
  it('handler: BUTON (utilizator cu drept) → răspunsul ARE diagnosticul structural, fără secrete', async () => {
    const f = fetchFals({ [TOKEN_URL]: tokenOk, [ENDPOINT + '/1']: () => raspuns(200, html, { 'Content-Type': 'text/html' }) })
    const b = bdFals({ user: '11111111-2222-4333-8444-555555555555', drept: true })
    const log = vi.spyOn(console, 'log').mockImplementation(() => {})
    try {
      const res = await handler(new Request('https://x.test', { method: 'POST', headers: { Authorization: 'Bearer jwt-bun' } }), { ...b, env: env(), fetch: f })
      const corp = await res.json()
      expect(corp.apelant).toBe('buton')
      expect(corp.diagnostic).toMatchObject({ forma: 'html', semnale: ['cloudflare'] })
      faraSecrete(corp)
    } finally { log.mockRestore() }
  })
})

// 19.12.2026: din edge FleetLink răspunde text/xml (ISO 15143-3) → parserul XML (fixture SINTETIC, aceeași structură ca răspunsul real;
// serii inventate). Pe răspunsul real (local, nevenit în repo) citirile din XML = cele din JSON (serie, moment, ore).
const echXml = (serie, ore, moment, extra = '') => `<Equipment><EquipmentHeader><OEMName>Atlas Copco</OEMName><Model>Y35</Model>${serie === null ? '' : `<SerialNumber>${serie}</SerialNumber>`}<TelematicsSerialNumber>1</TelematicsSerialNumber></EquipmentHeader>` +
  `<Location datetime="${moment}"><Latitude>44.1</Latitude><Longitude>26.1</Longitude></Location>` +
  (ore === null ? '' : `<CumulativeOperatingHours datetime="${moment}"><Hour>${ore}</Hour></CumulativeOperatingHours>`) +
  `<Maintenance><DaysUntilService>10</DaysUntilService></Maintenance><VesselPressure datetime="${moment}" unit="bar"><Value>7.1</Value></VesselPressure>${extra}</Equipment>`
const flotaXml = (ech, links = [['self', ENDPOINT + '/1'], ['last', ENDPOINT + '/1']]) => `<?xml version="1.0" encoding="UTF-8"?>\n<Fleet xmlns="http://standards.iso.org/iso/15143/-3" version="2" snapshotTime="2026-12-19T13:00:00Z">` +
  links.map(([r, h]) => `<Links><rel>${r}</rel><href>${h}</href></Links>`).join('') + ech.join('') + '</Fleet>'
const XML_3 = flotaXml([echXml('TST900001', '1523.4', '2026-12-17T05:12:00Z'), echXml('TST 900002', '987.25', '2026-12-17T07:10:00+02:00'), echXml('tst-cdr-980', '412', '2026-12-16T22:00:00.123456Z')])
describe('răspunsul XML (ISO 15143-3) — JSON rămâne calea principală', () => {
  it('XML cu 3 utilaje → exact aceleași citiri ca JSON-ul echivalent (FLOTA_3)', async () => {
    const fx = fetchFals({ [TOKEN_URL]: tokenOk, [ENDPOINT + '/1']: () => raspuns(200, XML_3, { 'Content-Type': 'text/xml;charset=UTF-8' }) })
    const fj = fetchFals({ [TOKEN_URL]: tokenOk, [ENDPOINT + '/1']: () => raspuns(200, FLOTA_3) })
    const rx = await citesteFleetLink(env(), { fetch: fx, acum: () => Date.now(), termen: Date.now() + 60000 })
    const rj = await citesteFleetLink(env(), { fetch: fj, acum: () => Date.now(), termen: Date.now() + 60000 })
    expect(rx.eroare).toBe(null); expect(rj.eroare).toBe(null)
    expect(rx.citiri).toEqual(rj.citiri)
    expect(rx.citiri.map(c => c.serie)).toEqual(['TST900001', 'TST900002', 'TST-CDR-980'])
    expect(rx.campuri).toEqual(expect.arrayContaining(['CumulativeOperatingHours', 'Location', 'Maintenance', 'VesselPressure']))
  })
  it('rularea cu XML: BD-ul primește citirile, fără „diagnostic”', async () => {
    const f = fetchFals({ [TOKEN_URL]: tokenOk, [ENDPOINT + '/1']: () => raspuns(200, XML_3, { 'Content-Type': 'text/xml' }) })
    const b = bdFals()
    const r = await ruleazaSync({ sb: b.sb, env: env(), fetch: f, apelant: 'cron' })
    const rez = inchis(b.apeluri)
    expect(rez.eroare).toBe(null); expect(rez.citiri).toHaveLength(3)
    expect(Object.keys(rez)).not.toContain('diagnostic')
    expect(r.body).not.toHaveProperty('diagnostic')
  })
  it('paginare în XML (Links rel=next) + utilaj fără serie (= invalid) + fără ore (= fara_ore)', async () => {
    const p1 = flotaXml([echXml('TST000001', '10', '2026-12-17T05:00:00Z'), echXml(null, '5', '2026-12-17T05:00:00Z')], [['self', ENDPOINT + '/1'], ['next', ENDPOINT + '/2']])
    const p2 = flotaXml([echXml('TST000002', null, '2026-12-17T05:00:00Z')], [['self', ENDPOINT + '/2']])
    const f = fetchFals({ [TOKEN_URL]: tokenOk, [ENDPOINT + '/1']: () => raspuns(200, p1, { 'Content-Type': 'text/xml' }), [ENDPOINT + '/2']: () => raspuns(200, p2, { 'Content-Type': 'text/xml' }) })
    const r = await citesteFleetLink(env(), { fetch: f, acum: () => Date.now(), termen: Date.now() + 60000 })
    expect(r).toMatchObject({ eroare: null, pagini: 2, utilaje_citite: 3, invalide: 1, fara_ore: 1 })
    expect(r.citiri.map(c => c.serie)).toEqual(['TST000001'])
  })
  it('next spre altă origine în XML = paginare_invalida (aceeași regulă ca la JSON)', async () => {
    const p1 = flotaXml([echXml('TST000001', '10', '2026-12-17T05:00:00Z')], [['next', 'https://rau.test/x']])
    const f = fetchFals({ [TOKEN_URL]: tokenOk, [ENDPOINT + '/1']: () => raspuns(200, p1, { 'Content-Type': 'text/xml' }) })
    expect((await citesteFleetLink(env(), { fetch: f, acum: () => Date.now(), termen: Date.now() + 60000 })).eroare).toBe('paginare_invalida')
  })
  it('parserul: entități de bază / numerice / CDATA / prefix de namespace; text și atribute decodate', () => {
    const rad = parseazaXml('<?xml version="1.0"?><!-- c --><a:Fleet xmlns:a="u" v="x&amp;y"><a:SerialNumber>A&lt;B&#65;&#x42;<![CDATA[<z>]]></a:SerialNumber></a:Fleet>')
    expect(rad.nume).toBe('Fleet'); expect(rad.atr).toEqual({ v: 'x&y' }); expect(rad.copii[0].text).toBe('A<BAB<z>')
  })
  it('refuză (→ raspuns_invalid): DOCTYPE / ENTITY, entitate necunoscută, închidere nepotrivită, două rădăcini, prea adânc, prea multe noduri', () => {
    const rau = ['<!DOCTYPE Fleet [<!ENTITY x SYSTEM "file:///etc/passwd">]><Fleet>&x;</Fleet>', '<Fleet>&x;</Fleet>', '<Fleet><a></b></Fleet>', '<Fleet/><Fleet/>',
      '<a>'.repeat(LIMITE_XML.adancime + 2) + '</a>'.repeat(LIMITE_XML.adancime + 2), '<Fleet>' + '<x/>'.repeat(LIMITE_XML.noduri + 1) + '</Fleet>', '<Fleet><?php x ?></Fleet>', '<Fleet>']
    for (const x of rau) { expect(() => parseazaXml(x)).toThrow(); expect(citesteCorpFleet(x, 'text/xml')).toBe(null) }
  })
  it('XML cu altă rădăcină decât Fleet sau text oarecare = de neînțeles (raspuns_invalid, cu diagnostic)', async () => {
    expect(citesteCorpFleet('<Error><Message>x</Message></Error>', 'text/xml')).toBe(null)
    expect(citesteCorpFleet('nu e nici json nici xml', 'text/plain')).toBe(null)
    const f = fetchFals({ [TOKEN_URL]: tokenOk, [ENDPOINT + '/1']: () => raspuns(200, '<html><body>x</body></html>', { 'Content-Type': 'text/html' }) })
    const b = bdFals()
    const r = await ruleazaSync({ sb: b.sb, env: env(), fetch: f, apelant: 'cron' })
    expect(inchis(b.apeluri)).toEqual({ eroare: 'raspuns_invalid', http_status: 200, pagini: 0 })
    expect(r.body.diagnostic).toMatchObject({ forma: 'html', content_type: 'text/html' })
  })
  it('JSON rămâne principal: un corp JSON valid nu trece prin parserul XML', () => {
    expect(citesteCorpFleet(JSON.stringify(FLOTA_3), 'text/xml').format).toBe('json')
  })
})

describe('XML — review r1: ambiguitatea nu dă o citire ghicită; namespace-uri, atribute, comentarii', () => {
  const NS = 'xmlns="http://standards.iso.org/iso/15143/-3"'
  const fl = ech => `<Fleet ${NS}>${ech}</Fleet>`
  const cit = x => extrageCitiri(fleetDinXml(parseazaXml(x)).Fleet.Equipment)
  const coh = (ore, m = '2026-12-17T05:00:00Z') => `<CumulativeOperatingHours datetime="${m}"><Hour>${ore}</Hour></CumulativeOperatingHours>`
  it('două SerialNumber / două EquipmentHeader / două CumulativeOperatingHours / două Hour → utilajul INVALID, nicio citire', () => {
    for (const eq of [
      `<Equipment><EquipmentHeader><SerialNumber>A1</SerialNumber><SerialNumber>B1</SerialNumber></EquipmentHeader>${coh(10)}</Equipment>`,
      `<Equipment><EquipmentHeader><SerialNumber>A1</SerialNumber></EquipmentHeader><EquipmentHeader><SerialNumber>B1</SerialNumber></EquipmentHeader>${coh(10)}</Equipment>`,
      `<Equipment><EquipmentHeader><SerialNumber>A1</SerialNumber></EquipmentHeader>${coh(10)}${coh(99, '2026-12-18T05:00:00Z')}</Equipment>`,
      `<Equipment><EquipmentHeader><SerialNumber>A1</SerialNumber></EquipmentHeader><CumulativeOperatingHours datetime="2026-12-17T05:00:00Z"><Hour>10</Hour><Hour>99</Hour></CumulativeOperatingHours></Equipment>`]) {
      const x = cit(fl(eq)); expect(x.citiri).toEqual([]); expect(x.invalide).toBe(1)
    }
  })
  it('atribut duplicat (ex. două datetime) = refuz; după namespace tot duplicat = refuz', () => {
    expect(() => parseazaXml(`<Fleet ${NS}><x datetime="1" datetime="2"/></Fleet>`)).toThrow()
    expect(() => parseazaXml(`<Fleet ${NS} xmlns:i="${NS_ISO}"><x datetime="1" i:datetime="2"/></Fleet>`)).toThrow()
  })
  it('închiderea pe numele CALIFICAT: <a:x></b:x> = refuz; prefix nedeclarat = refuz', () => {
    expect(() => parseazaXml('<r xmlns:a="u" xmlns:b="u"><a:x></b:x></r>')).toThrow()
    expect(() => parseazaXml('<p:Fleet></p:Fleet>')).toThrow()
  })
  it('element din alt namespace nu e confundat cu un câmp FleetLink (seria / orele lui ignorate)', () => {
    const x = fl(`<Equipment><EquipmentHeader><SerialNumber>A1</SerialNumber><o:SerialNumber xmlns:o="urn:altul">Z9</o:SerialNumber></EquipmentHeader>${coh(10)}` +
      `<o:CumulativeOperatingHours xmlns:o="urn:altul" datetime="2026-12-18T05:00:00Z"><o:Hour>99</o:Hour></o:CumulativeOperatingHours></Equipment>`)
    const c = cit(x); expect(c.citiri).toHaveLength(1); expect(c.citiri[0]).toMatchObject({ serie: 'A1', ore: 10 })
    expect(fleetDinXml(parseazaXml('<Fleet xmlns="urn:altul"><Equipment/></Fleet>'))).toBe(null)
  })
  it('„>” în valoarea unui atribut nu închide tagul; comentariu cu „--” = refuz; text / CDATA în afara rădăcinii = refuz; &constructor; = refuz', () => {
    expect(parseazaXml('<Fleet a="x>y"/>').atr).toEqual({ a: 'x>y' })
    expect(() => parseazaXml('<Fleet><!-- a -- b --></Fleet>')).toThrow()
    expect(() => parseazaXml('x<Fleet/>')).toThrow()
    expect(() => parseazaXml('<![CDATA[x]]><Fleet/>')).toThrow()
    expect(() => parseazaXml('<Fleet>&constructor;</Fleet>')).toThrow()
    expect(() => parseazaXml('<Fleet>&toString;</Fleet>')).toThrow()
  })
  it('fixture-ul real ca structură (namespace implicit ISO) rămâne citit', () => {
    expect(cit(XML_3).citiri).toHaveLength(3)
  })
})

describe('XML — review r2: câmpuri frunză, legături ambigue, atribute (cost / limite), namespace-uri', () => {
  const NS = 'xmlns="http://standards.iso.org/iso/15143/-3"'
  const cit = x => extrageCitiri(fleetDinXml(parseazaXml(x)).Fleet.Equipment)
  it('SerialNumber / Hour cu element copil (text lipit în jurul lui) = utilaj INVALID, nu „A1” / 10 ore', () => {
    for (const eq of ['<Equipment><EquipmentHeader><SerialNumber>A<z/>1</SerialNumber></EquipmentHeader><CumulativeOperatingHours datetime="2026-12-17T05:00:00Z"><Hour>10</Hour></CumulativeOperatingHours></Equipment>',
      '<Equipment><EquipmentHeader><SerialNumber>A1</SerialNumber></EquipmentHeader><CumulativeOperatingHours datetime="2026-12-17T05:00:00Z"><Hour>1<z/>0</Hour></CumulativeOperatingHours></Equipment>']) {
      const x = cit(`<Fleet ${NS}>${eq}</Fleet>`); expect(x.citiri).toEqual([]); expect(x.invalide).toBe(1)
    }
  })
  it('legătură ambiguă (două rel / rel cu copil / href lipsă) = răspuns de neînțeles (raspuns_invalid), NU sfârșitul paginării', async () => {
    for (const l of ['<Links><rel>next</rel><rel>self</rel><href>' + ENDPOINT + '/2</href></Links>', '<Links><rel>ne<z/>xt</rel><href>' + ENDPOINT + '/2</href></Links>', '<Links><rel>next</rel></Links>',
      '<Links><rel> </rel><href>' + ENDPOINT + '/2</href></Links>', '<Links rel="next"><rel>next</rel><href>' + ENDPOINT + '/2</href></Links>', '<Links rel=" " href="' + ENDPOINT + '/2"/>']) {
      const x = `<Fleet ${NS}>${l}<Equipment><EquipmentHeader><SerialNumber>A1</SerialNumber></EquipmentHeader></Equipment></Fleet>`
      expect(citesteCorpFleet(x, 'text/xml')).toBe(null)
      const f = fetchFals({ [TOKEN_URL]: tokenOk, [ENDPOINT + '/1']: () => raspuns(200, x, { 'Content-Type': 'text/xml' }) })
      expect((await citesteFleetLink(env(), { fetch: f, acum: () => Date.now(), termen: Date.now() + 60000 })).eroare).toBe('raspuns_invalid')
    }
  })
  it('atribute: peste limita pe element = refuz RAPID (fără cost pătratic); peste limita de xmlns = refuz', () => {
    const multe = n => '<Fleet ' + Array.from({ length: n }, (_, i) => `a${i}="1"`).join(' ') + '/>'
    expect(() => parseazaXml(multe(LIMITE_XML.atributePeElement))).not.toThrow()
    const t0 = Date.now(); expect(() => parseazaXml(multe(20000))).toThrow(); expect(Date.now() - t0).toBeLessThan(500)
    expect(() => parseazaXml('<Fleet ' + Array.from({ length: LIMITE_XML.nsPeElement + 1 }, (_, i) => `xmlns:p${i}="u${i}"`).join(' ') + '/>')).toThrow()
  })
  it('prefixul xml e predefinit (xml:lang acceptat); xml / xmlns nu se redeclară; duplicat prin două prefixe spre ACELAȘI namespace străin = refuz', () => {
    expect(parseazaXml('<Fleet xml:lang="en"/>').nume).toBe('Fleet')
    expect(() => parseazaXml('<Fleet xmlns:xml="u"/>')).toThrow()
    expect(() => parseazaXml('<Fleet xmlns:a="urn:x" xmlns:b="urn:x" a:t="1" b:t="2"/>')).toThrow()
  })
})

describe('XML — review r3: legăturile ca atribute pe Links (o singură sursă) merg la fel', () => {
  it('Links rel / href ca atribute → paginarea urmează next', async () => {
    const NS = 'xmlns="http://standards.iso.org/iso/15143/-3"'
    const eq = s => `<Equipment><EquipmentHeader><SerialNumber>${s}</SerialNumber></EquipmentHeader><CumulativeOperatingHours datetime="2026-12-17T05:00:00Z"><Hour>5</Hour></CumulativeOperatingHours></Equipment>`
    const p1 = `<Fleet ${NS}><Links rel="self" href="${ENDPOINT}/1"/><Links rel="next" href="${ENDPOINT}/2"/>${eq('TST000101')}</Fleet>`
    const p2 = `<Fleet ${NS}><Links rel="self" href="${ENDPOINT}/2"/>${eq('TST000102')}</Fleet>`
    const f = fetchFals({ [TOKEN_URL]: tokenOk, [ENDPOINT + '/1']: () => raspuns(200, p1, { 'Content-Type': 'text/xml' }), [ENDPOINT + '/2']: () => raspuns(200, p2, { 'Content-Type': 'text/xml' }) })
    const r = await citesteFleetLink(env(), { fetch: f, acum: () => Date.now(), termen: Date.now() + 60000 })
    expect(r).toMatchObject({ eroare: null, pagini: 2 }); expect(r.citiri.map(c => c.serie)).toEqual(['TST000101', 'TST000102'])
  })
})
