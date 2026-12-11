// Teste pentru clientul Rompetrol Fill&Go (felia R1, docs/logistica/ROMPETROL_API.md §3, §7, §9).
// Mock-ul folosește numele de câmpuri și formele văzute la proba reală din 11.12.2026 (vezi rompetrolNormalizare.mjs); valorile sunt inventate.
// Valorile așteptate sunt scrise de mână aici, nu calculate cu codul testat (L25).
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { gzipSync } from 'node:zlib'
import { createHash } from 'node:crypto'
import { creeazaClient, decomprima, urlOperatie, fereastraValida, EroareRompetrol, LIMITE, ERORI_FURNIZOR_CUNOSCUTE } from '../supabase/functions/_shared/rompetrolApi.mjs'
import { normalizeazaRand, normalizeazaLot, dataTranzactiei, numarStrict, formaRaspunsului } from '../supabase/functions/_shared/rompetrolNormalizare.mjs'

const USER = 'utilizator-de-test', PAROLA = 'Parola#De!Test-9431', CHEIE = 'AGDH1607-0Y5C-4RAB-8869-A5E3DVBAFX89'
const INTERZISE = ['sendFleetLimits', 'sendVehicleDRYActiveLevel', 'sendVehicleDRYLimits', 'sendVehicleWETLimits']
const comprima = v => gzipSync(Buffer.from(JSON.stringify(v), 'utf8')).toString('base64')
const plic = v => ({ error: { errorID: null, errorDescription: null }, responseCompressed: comprima(v) })
// login: cheia vine ca TEXT SIMPLU comprimat (proba reală), nu ca JSON
const plicText = s => ({ error: { errorID: null, errorDescription: null }, responseCompressed: gzipSync(Buffer.from(s, 'utf8')).toString('base64') })
const raspuns = (corp, status = 200, headers = {}) => new Response(typeof corp === 'string' ? corp : JSON.stringify(corp), { status, headers })
const F = { deLa: '2026-12-04', panaLa: '2026-12-07' }
const cod = async p => { try { await p; return 'fara_eroare' } catch (e) { expect(e).toBeInstanceOf(EroareRompetrol); return e.cod } }

// fetch fals: coadă de răspunsuri (funcții sau Response), cu jurnalul apelurilor
function retea(coada) {
  const apeluri = []
  const fetchFn = async (url, init) => {
    apeluri.push({ url, init, corp: JSON.parse(init.body), text: init.body })
    const urm = coada.shift()
    if (urm === undefined) throw new Error('mock: coadă goală')
    const r = typeof urm === 'function' ? await urm(url, init) : urm
    if (r instanceof Error) throw r
    return r
  }
  return { fetchFn, apeluri }
}
const client = (coada, extra = {}) => {
  const r = retea(coada), pauze = []
  const c = creeazaClient({ user: USER, parola: PAROLA, fetchFn: r.fetchFn, asteapta: async ms => { pauze.push(ms) }, ...extra })
  return { c, apeluri: r.apeluri, pauze }
}
const TRANZ = [
  { Transaction_ID: 'T-1001', Transaction_Date: '2026-12-05 08:17:39', Device_Code: '7001', Plate_Number: 'PH 03 GAZ', Station_Name: 'Rompetrol Ploiesti Sud', Fuel: 'Efix Motorina', Transaction_Volume: 52.37, Transaction_Total: 398.01, Transaction_KmOnBoard: 184532 },
  { Transaction_ID: 'T-1002', Transaction_Date: '2026-12-06 17:02:10', Device_Code: '7014', Plate_Number: 'GAZPET14', Station_Name: 'Rompetrol Baicoi', Fuel: 'Efix Motorina', Transaction_Volume: '20,5', Transaction_Total: '155,80' },
]

describe('doar citire: lista albă de operații', () => {
  it('există exact două operații, pe gazda și calea fixe', () => {
    expect(urlOperatie('login')).toBe('https://manager.fillandgo.ro/API/API.svc/login')
    expect(urlOperatie('tranzactii')).toBe('https://manager.fillandgo.ro/API/API.svc/getTransactions')
  })
  it('orice alt nume e refuzat: metodele care schimbă limite, nume construite, capitalizări, căi, prototip', () => {
    const construite = INTERZISE.map(n => n.slice(0, 4) + n.slice(4))
    const altele = ['Login', 'LOGIN', 'getTransactions', 'gettransactions', 'getVehicles', 'login/../' + INTERZISE[0], 'login?x=1', 'login#', 'login%2F', ' login', 'login ',
      '__proto__', 'constructor', 'toString', 'hasOwnProperty', '', null, undefined, 0, {}, ['login'], Symbol.iterator]
    for (const n of [...INTERZISE, ...construite, ...INTERZISE.map(s => s.toLowerCase()), ...altele]) {
      let c = null
      try { urlOperatie(n) } catch (e) { c = e.cod }
      expect(c, String(n)).toBe('metoda')
    }
  })
  it('sursele modulelor nu conțin metodele de scriere și nici parametrul de regenerare', () => {
    for (const f of ['rompetrolApi.mjs', 'rompetrolNormalizare.mjs']) {
      const s = readFileSync(new URL('../supabase/functions/_shared/' + f, import.meta.url), 'utf8')
      expect(/send/i.test(s), f + ': „send”').toBe(false)
      expect(/regen/i.test(s), f + ': „regen”').toBe(false)
      expect(/Limits|ActiveLevel/.test(s), f).toBe(false)
    }
  })
  it('clientul expune o singură operație și e înghețat', () => {
    const { c } = client([])
    expect(Object.keys(c)).toEqual(['citesteTranzactii'])
    expect(Object.isFrozen(c)).toBe(true)
  })
  it('o citire reușită face exact două apeluri POST, cu corpuri construite câmp cu câmp', async () => {
    const { c, apeluri } = client([raspuns(plic(CHEIE)), raspuns(plic(TRANZ))])
    const r = await c.citesteTranzactii({ ...F })
    expect(r.randuri).toEqual(TRANZ)
    expect(apeluri.map(a => a.url)).toEqual(['https://manager.fillandgo.ro/API/API.svc/login', 'https://manager.fillandgo.ro/API/API.svc/getTransactions'])
    expect(apeluri[0].corp).toEqual({ user: USER, password: PAROLA })
    expect(apeluri[1].corp).toEqual({ authKey: CHEIE, fromDate: '2026-12-04', toDate: '2026-12-07' })
    for (const a of apeluri) { expect(a.init.method).toBe('POST'); expect(a.init.redirect).toBe('error'); expect(a.init.signal).toBeInstanceOf(AbortSignal) }
    expect(Object.keys(r)).toEqual(['randuri']) // cheia de autentificare nu iese din client
  })
})

describe('parametri', () => {
  const rele = [
    null, 'x', [], {}, { deLa: '2026-12-04' }, { deLa: '2026-12-04', panaLa: '2026-12-07', regen: '1' }, { deLa: '2026-12-04', panaLa: '2026-12-07', device_Code: '1' },
    { deLa: '20261204', panaLa: '2026-12-07' }, { deLa: '2026-02-30', panaLa: '2026-03-01' }, { deLa: '2026-12-08', panaLa: '2026-12-07' },
    { deLa: '2026-10-01', panaLa: '2026-12-07' }, { deLa: 20261204, panaLa: '2026-12-07' }, { deLa: '2026-12-04\n', panaLa: '2026-12-07' },
  ]
  it('fereastra invalidă sau cu câmpuri în plus e refuzată cu zero apeluri de rețea', async () => {
    for (const p of rele) {
      const { c, apeluri } = client([])
      expect(await cod(c.citesteTranzactii(p)), JSON.stringify(p)).toBe('parametri')
      expect(apeluri.length).toBe(0)
    }
  })
  it('câmpurile moștenite prin prototip nu trec', () => {
    const p = Object.create({ deLa: '2026-12-04', panaLa: '2026-12-07' })
    expect(() => fereastraValida(p)).toThrow(EroareRompetrol)
  })
  it('35 de zile trec, 36 nu', () => {
    expect(fereastraValida({ deLa: '2026-11-03', panaLa: '2026-12-07' })).toEqual({ deLa: '2026-11-03', panaLa: '2026-12-07' })
    expect(() => fereastraValida({ deLa: '2026-11-02', panaLa: '2026-12-07' })).toThrow(EroareRompetrol)
  })
  it('fără secrete: cod config, niciun apel', async () => {
    for (const s of [{ user: '', parola: PAROLA }, { user: USER, parola: undefined }]) {
      const { c, apeluri } = client([], s)
      expect(await cod(c.citesteTranzactii({ ...F }))).toBe('config')
      expect(apeluri.length).toBe(0)
    }
  })
})

describe('GZip + Base64', () => {
  it('decomprimă conținutul valid, inclusiv diacritice', async () => {
    expect(await decomprima(comprima([{ a: 'Băicoi', b: 1.5 }]))).toEqual([{ a: 'Băicoi', b: 1.5 }])
  })
  it('refuză: gol, non-text, Base64 stricat, trunchiat, GZip stricat, JSON stricat, UTF-8 invalid', async () => {
    const bun = comprima(TRANZ)
    const stricate = ['', null, 42, bun.slice(0, -3), bun.slice(0, 40), bun + '!!!!', 'AAAA', Buffer.from('nu e gzip deloc, doar text').toString('base64'),
      gzipSync(Buffer.from('{"a":', 'utf8')).toString('base64'), gzipSync(Buffer.from([0x22, 0xff, 0xfe, 0x22])).toString('base64')]
    for (const s of stricate) expect(await cod(decomprima(s)), String(s).slice(0, 20)).toBe('format')
  })
  it('bombă: conținut mic comprimat, uriaș decomprimat → oprit la limită', async () => {
    const bomba = gzipSync(Buffer.alloc(8 * 1024 * 1024, 0x20)).toString('base64')
    expect(bomba.length).toBeLessThan(20_000)
    expect(await cod(decomprima(bomba, { ...LIMITE, octetiDecomprimat: 1024 * 1024 }))).toBe('format')
  })
  it('răspuns HTTP peste limita de mărime → format', async () => {
    const mare = raspuns(JSON.stringify({ error: null, responseCompressed: 'A'.repeat(300_000) }))
    const { c } = client([raspuns(plic(CHEIE)), mare], { limite: { ...LIMITE, octetiComprimat: 100_000 } })
    expect(await cod(c.citesteTranzactii({ ...F }))).toBe('format')
  })
})

describe('erori (§7)', () => {
  const net = () => new TypeError('fetch failed: ' + PAROLA)
  it('rețea / 5xx la tranzacții: reîncercări la 2 s, 8 s, 30 s, apoi retea; Login nu se repetă', async () => {
    const { c, apeluri, pauze } = client([raspuns(plic(CHEIE)), net(), raspuns('x', 503), net(), raspuns('x', 500)])
    expect(await cod(c.citesteTranzactii({ ...F }))).toBe('retea')
    expect(pauze).toEqual([2000, 8000, 30000])
    expect(apeluri.filter(a => a.url.endsWith('/login')).length).toBe(1)
    expect(apeluri.length).toBe(5)
  })
  it('rețea trecătoare: a doua încercare reușește', async () => {
    const { c, pauze } = client([raspuns(plic(CHEIE)), net(), raspuns(plic(TRANZ))])
    expect((await c.citesteTranzactii({ ...F })).randuri.length).toBe(2)
    expect(pauze).toEqual([2000])
  })
  it('rețea la Login: o singură reîncercare după 30 s, apoi retea_login', async () => {
    const { c, apeluri, pauze } = client([net(), raspuns('x', 502)])
    expect(await cod(c.citesteTranzactii({ ...F }))).toBe('retea_login')
    expect(pauze).toEqual([30000]); expect(apeluri.length).toBe(2)
  })
  it('eroare de autentificare (errorID sau 401 / 403): fără reîncercare', async () => {
    for (const r of [raspuns({ error: { errorID: '12', errorDescription: 'Invalid user' }, responseCompressed: null }), raspuns('x', 401), raspuns('x', 403)]) {
      const { c, apeluri, pauze } = client([r])
      expect(await cod(c.citesteTranzactii({ ...F }))).toBe('autentificare')
      expect(apeluri.length).toBe(1); expect(pauze).toEqual([])
    }
  })
  it('errorID la tranzacții → api; identificatorul furnizorului nu se păstrează cât timp nu e pe lista cunoscută (nici cu formă „curată”)', async () => {
    const er = id => raspuns({ error: { errorID: id, errorDescription: 'ceva' }, responseCompressed: '' })
    let x = client([raspuns(plic(CHEIE)), er('AUTH_07')])
    try { await x.c.citesteTranzactii({ ...F }); expect.unreachable() } catch (e) { expect(e.cod).toBe('api'); expect(e.errorId).toBe(null) }
    x = client([raspuns(plic(CHEIE)), er('cheia ' + CHEIE + ' e invalidă')])
    try { await x.c.citesteTranzactii({ ...F }); expect.unreachable() } catch (e) { expect(e.cod).toBe('api'); expect(e.errorId).toBe(null) }
  })
  it('429: o reîncercare doar cu Retry-After ≤ 60 s', async () => {
    let x = client([raspuns(plic(CHEIE)), raspuns('x', 429, { 'retry-after': '7' }), raspuns(plic(TRANZ))])
    expect((await x.c.citesteTranzactii({ ...F })).randuri.length).toBe(2); expect(x.pauze).toEqual([7000])
    x = client([raspuns(plic(CHEIE)), raspuns('x', 429, { 'retry-after': '7' }), raspuns('x', 429, { 'retry-after': '7' })])
    expect(await cod(x.c.citesteTranzactii({ ...F }))).toBe('limita'); expect(x.apeluri.length).toBe(3)
    for (const h of [{ 'retry-after': '600' }, {}, { 'retry-after': 'Wed, 09 Dec 2026 07:00:00 GMT' }]) {
      x = client([raspuns(plic(CHEIE)), raspuns('x', 429, h)])
      expect(await cod(x.c.citesteTranzactii({ ...F }))).toBe('limita'); expect(x.pauze).toEqual([])
    }
  })
  it('alt 4xx → cerere; redirecționare urmată → cerere', async () => {
    let x = client([raspuns(plic(CHEIE)), raspuns('x', 404)])
    expect(await cod(x.c.citesteTranzactii({ ...F }))).toBe('cerere')
    const mutat = raspuns(plic(CHEIE)); Object.defineProperty(mutat, 'url', { value: 'https://alt.exemplu.invalid/API/API.svc/login' })
    x = client([mutat])
    expect(await cod(x.c.citesteTranzactii({ ...F }))).toBe('cerere'); expect(x.apeluri.length).toBe(1)
  })
  it('formă neașteptată → format: nu e JSON, nu e obiect, fără responseCompressed, cheie cu altă formă, tranzacții care nu sunt listă', async () => {
    for (const r of ['<html>', '[]', '"x"', JSON.stringify({ error: null }), JSON.stringify({ error: 'x', responseCompressed: comprima(CHEIE) }), JSON.stringify(plic('scurt')), JSON.stringify(plic({ altceva: 1 }))]) {
      const { c } = client([raspuns(r)])
      expect(await cod(c.citesteTranzactii({ ...F })), r.slice(0, 30)).toBe('format')
    }
    for (const v of ['text', 7, null, { a: 1 }, { a: [], b: [] }]) {
      const { c } = client([raspuns(plic(CHEIE)), raspuns(plic(v))])
      expect(await cod(c.citesteTranzactii({ ...F })), JSON.stringify(v)).toBe('format')
    }
  })
  it('listă goală = reușită cu zero rânduri; listă într-un singur câmp e acceptată', async () => {
    let x = client([raspuns(plic({ authKey: CHEIE })), raspuns(plic([]))])
    expect((await x.c.citesteTranzactii({ ...F })).randuri).toEqual([])
    x = client([raspuns(plic([CHEIE])), raspuns(plic({ Transactions: TRANZ }))])
    expect((await x.c.citesteTranzactii({ ...F })).randuri).toEqual(TRANZ)
  })
  it('secretele reflectate de furnizor sau de excepții nu apar în nicio eroare', async () => {
    const reflectat = `user ${USER} parola ${PAROLA} cheie ${CHEIE}`
    const scenarii = [
      [raspuns({ error: { errorID: reflectat, errorDescription: reflectat }, responseCompressed: null })],
      [raspuns(plic(CHEIE)), raspuns({ error: { errorID: 'E1', errorDescription: reflectat }, responseCompressed: null })],
      [raspuns(plic(CHEIE)), raspuns(reflectat, 400)],
      [raspuns(plic(CHEIE)), raspuns(reflectat)],
      [raspuns(plic(CHEIE)), raspuns(plic(reflectat))],
      [new Error(reflectat), new Error(reflectat)],
      [raspuns(plic(CHEIE)), new Error(reflectat), new Error(reflectat), new Error(reflectat), new Error(reflectat)],
    ]
    for (const s of scenarii) {
      const { c } = client(s)
      let e = null
      try { await c.citesteTranzactii({ ...F }) } catch (x) { e = x }
      expect(e).toBeInstanceOf(EroareRompetrol)
      const tot = [e.message, e.cod, String(e.errorId), String(e), JSON.stringify(e), JSON.stringify(Object.getOwnPropertyNames(e).filter(k => k !== 'stack').map(k => e[k])), String(e.cause ?? '')].join(' ')
      for (const secret of [USER, PAROLA, CHEIE]) expect(tot.includes(secret), secret).toBe(false)
      expect(e.stack.includes(PAROLA) || e.stack.includes(CHEIE)).toBe(false)
    }
  })
})

describe('normalizare (nume de câmpuri din proba reală)', () => {
  const sha = s => createHash('sha256').update(s, 'utf8').digest('hex')
  it('rând complet: valori, zi locală, amprentă calculată independent', async () => {
    const r = await normalizeazaRand(TRANZ[0], F)
    expect(r.ok).toBe(true)
    expect(r.tranzactie).toMatchObject({
      tranzactie_ref: 'T-1001', tranzactie_la: '2026-12-05T06:17:39.000Z', ora_ambigua: false, data_alimentare: '2026-12-05', device_code: '7001',
      eticheta_vehicul: 'PH 03 GAZ', statie: 'Rompetrol Ploiesti Sud', produs: 'Efix Motorina', litri: 52.37, valoare: 398.01, km: 184532,
    })
    expect(r.tranzactie.amprenta).toBe(sha('["7001","2026-12-05T06:17:39.000Z","52.37","Rompetrol Ploiesti Sud"]'))
    expect(r.tranzactie.continut).toBe(TRANZ[0])
  })
  it('zecimale cu virgulă; valoare și km lipsă = null, nu 0', async () => {
    const r = await normalizeazaRand(TRANZ[1], F)
    expect(r.tranzactie).toMatchObject({ litri: 20.5, valoare: 155.8, km: null, eticheta_vehicul: 'GAZPET14' })
    const fara = await normalizeazaRand({ Transaction_Date: '2026-12-05 08:00:00', Device_Code: '7001', Transaction_Volume: 10 }, F)
    expect(fara.tranzactie).toMatchObject({ valoare: null, km: null, tranzactie_ref: null, statie: null, eticheta_vehicul: null })
  })
  it('numere: formă strictă, restul neînțeles', () => {
    expect(numarStrict('1234,56')).toEqual({ n: 1234.56 }); expect(numarStrict(-3)).toEqual({ n: -3 }); expect(numarStrict(undefined)).toEqual({ lipsa: true })
    for (const v of ['1.234,56', '1,234.56', '12 L', '1e3', 'NaN', NaN, Infinity, true, {}, '']) expect(numarStrict(v), String(v)).toEqual({ neinteles: true })
  })
  it('date: formatele acceptate dau același instant', () => {
    const asteptat = Date.UTC(2026, 6, 15, 9, 30, 0) // 12:30 ora României, vara (UTC+3)
    for (const s of ['2026-07-15 12:30:00', '2026-07-15T12:30:00', '2026-07-15T12:30', '15.07.2026 12:30:00', '15.07.2026 12:30', '2026-07-15T09:30:00Z', '2026-07-15T11:30:00+02:00', '2026-07-15T12:30:00.000+0300', `/Date(${asteptat}+0300)/`]) {
      expect(dataTranzactiei(s), s).toEqual({ ms: asteptat, ambigua: false })
    }
    expect(dataTranzactiei('2026-01-15 12:30:00').ms).toBe(Date.UTC(2026, 0, 15, 10, 30, 0)) // iarna, UTC+2
    for (const s of ['2026-07-15', '15/07/2026 12:30', 'ieri', '', 5, null, '2026-13-01 10:00:00', '2026-02-30 10:00:00', '2026-07-15 25:00:00']) {
      const d = dataTranzactiei(s); expect(d.neinteleasa === true || d.inexistenta === true, String(s)).toBe(true)
    }
  })
  it('schimbarea orei: ora inexistentă (29.03.2026 03:30) refuzată; ora repetată (25.10.2026 03:30) = prima apariție, marcată ambiguă', () => {
    expect(dataTranzactiei('2026-03-29 03:30:00')).toEqual({ inexistenta: true })
    expect(dataTranzactiei('2026-03-29 02:59:59')).toEqual({ ms: Date.UTC(2026, 2, 29, 0, 59, 59), ambigua: false })
    expect(dataTranzactiei('2026-03-29 04:00:00')).toEqual({ ms: Date.UTC(2026, 2, 29, 1, 0, 0), ambigua: false })
    expect(dataTranzactiei('2026-10-25 03:30:00')).toEqual({ ms: Date.UTC(2026, 9, 25, 0, 30, 0), ambigua: true })
    expect(dataTranzactiei('2026-10-25 02:30:00')).toEqual({ ms: Date.UTC(2026, 9, 24, 23, 30, 0), ambigua: false })
    expect(dataTranzactiei('2026-10-25 04:00:00')).toEqual({ ms: Date.UTC(2026, 9, 25, 2, 0, 0), ambigua: false })
  })
  it('ziua alimentării e cea din România, nu cea UTC', async () => {
    const r = await normalizeazaRand({ Transaction_Date: '2026-12-05T22:30:00Z', Device_Code: '1', Transaction_Volume: 5 }, F)
    expect(r.tranzactie.data_alimentare).toBe('2026-12-06')
  })
  it('fiecare motiv de respingere', async () => {
    const b = { Transaction_Date: '2026-12-05 08:00:00', Device_Code: '7001', Transaction_Volume: 10 }
    const cazuri = [
      [null, 'nu_e_obiect'], ['x', 'nu_e_obiect'], [[b], 'nu_e_obiect'],
      [{ ...b, Transaction_Date: undefined }, 'data_lipsa'], [{ ...b, Transaction_Date: '  ' }, 'data_lipsa'],
      [{ ...b, Transaction_Date: 'ieri' }, 'data_neinteleasa'], [{ ...b, Transaction_Date: '2026-03-29 03:30:00' }, 'ora_inexistenta'],
      [{ ...b, Transaction_Date: '2026-12-02 23:59:59' }, 'in_afara_ferestrei'], [{ ...b, Transaction_Date: '2026-12-09 00:00:00' }, 'in_afara_ferestrei'],
      [{ ...b, Transaction_Volume: undefined }, 'litri_lipsa'], [{ ...b, Transaction_Volume: '1.234,5' }, 'numar_neinteles'], [{ ...b, Transaction_Total: 'mult' }, 'numar_neinteles'],
      [{ ...b, Transaction_Volume: 0 }, 'litri_nepozitivi'], [{ ...b, Transaction_Volume: -40 }, 'litri_nepozitivi'],
      [{ ...b, Device_Code: undefined }, 'fara_card_vehicul'],
    ]
    for (const [rand, motiv] of cazuri) expect(await normalizeazaRand(rand, F), JSON.stringify(rand)).toEqual({ ok: false, motiv })
    // marginea ferestrei (±1 zi) trece
    expect((await normalizeazaRand({ ...b, Transaction_Date: '2026-12-03 00:00:00' }, F)).ok).toBe(true)
    expect((await normalizeazaRand({ ...b, Transaction_Date: '2026-12-08 23:59:59' }, F)).ok).toBe(true)
  })
  it('lotul: nimic nu dispare — fiecare rând e valid sau invalid; plinurile identice primesc apariții 1, 2', async () => {
    const dublu = { Transaction_Date: '2026-12-05 08:00:00', Device_Code: '7001', Transaction_Volume: 10, Station_Name: 'A' }
    const lot = [TRANZ[0], dublu, { ...dublu }, 'gunoi', { ...dublu, Transaction_Volume: -10 }, TRANZ[1]]
    const r = await normalizeazaLot(lot, F)
    expect(r.valide.length + r.invalide.length).toBe(lot.length)
    expect(r.valide.map(v => v.aparitie)).toEqual([1, 1, 2, 1])
    expect(r.valide[1].amprenta).toBe(r.valide[2].amprenta)
    expect(r.invalide).toEqual([{ index: 3, motiv: 'nu_e_obiect', continut: 'gunoi' }, { index: 4, motiv: 'litri_nepozitivi', continut: { ...dublu, Transaction_Volume: -10 } }])
    expect(r.complet).toBe(false)
    expect((await normalizeazaLot([TRANZ[0]], F)).complet).toBe(true)
    expect(await normalizeazaLot([], F)).toEqual({ valide: [], invalide: [], complet: true })
  })
  it('același rând cu chei în altă ordine are același continut_hash; alt conținut, alt hash', async () => {
    const a = await normalizeazaRand({ Transaction_Date: '2026-12-05 08:00:00', Device_Code: '7001', Transaction_Volume: 10 }, F)
    const b = await normalizeazaRand({ Transaction_Volume: 10, Device_Code: '7001', Transaction_Date: '2026-12-05 08:00:00' }, F)
    const c = await normalizeazaRand({ Transaction_Volume: 10.01, Device_Code: '7001', Transaction_Date: '2026-12-05 08:00:00' }, F)
    expect(a.tranzactie.continut_hash).toBe(b.tranzactie.continut_hash)
    expect(a.tranzactie.continut_hash).not.toBe(c.tranzactie.continut_hash)
  })
  it('forma răspunsului pentru proba dry: doar nume sigure, nicio valoare', () => {
    const f = formaRaspunsului([{ Transaction_Volume: 5, 'nume cu spatii si date': 'x', Station_Name: 'Secret SRL' }, null, { Transaction_Volume: 1, ['a'.repeat(41)]: 1 }])
    expect(f).toEqual({ nr_randuri: 3, campuri: ['Station_Name', 'Transaction_Volume'], nr_campuri_cu_nume_nesigur: 2 })
    expect(JSON.stringify(f).includes('Secret')).toBe(false)
  })
})

describe('întăriri după review (r1 pe cod)', () => {
  const sha = s => createHash('sha256').update(s, 'utf8').digest('hex')
  const b = { Transaction_Date: '2026-12-05 08:00:00', Device_Code: '7001', Transaction_Volume: 10 }
  it('fereastra cu getter (valoare care se schimbă între citiri) e refuzată, fără apel', async () => {
    let n = 0
    const p = { panaLa: '2026-12-07' }
    Object.defineProperty(p, 'deLa', { enumerable: true, get() { return n++ === 0 ? '2026-12-04' : '2020-01-01' } })
    const { c, apeluri } = client([])
    expect(await cod(c.citesteTranzactii(p))).toBe('parametri')
    expect(apeluri.length).toBe(0); expect(n).toBe(0)
    expect(Object.isFrozen(fereastraValida({ deLa: '2026-12-04', panaLa: '2026-12-07' }))).toBe(true)
    expect(() => fereastraValida({ deLa: '2026-12-04', panaLa: '2026-12-07', [Symbol('x')]: 1 })).toThrow(EroareRompetrol)
  })
  it('un toJSON pus pe prototip nu poate schimba corpul cererii', async () => {
    const pregatite = [raspuns(plic(CHEIE)), raspuns(plic([]))] // răspunsurile se construiesc înaintea otrăvirii prototipului
    Object.prototype.toJSON = function () { return { authKey: 'x', regen: '1' } }
    String.prototype.toJSON = function () { return 'otravit' }
    let texte
    try {
      const { c, apeluri } = client(pregatite)
      await c.citesteTranzactii({ ...F })
      texte = apeluri.map(a => a.text)
    } finally { delete Object.prototype.toJSON; delete String.prototype.toJSON }
    expect(texte).toEqual([
      '{"user":"utilizator-de-test","password":"Parola#De!Test-9431"}',
      '{"authKey":"AGDH1607-0Y5C-4RAB-8869-A5E3DVBAFX89","fromDate":"2026-12-04","toDate":"2026-12-07"}',
    ])
  })
  it('un secret reflectat într-un errorID cu formă „curată” nu ajunge în eroare', async () => {
    expect(ERORI_FURNIZOR_CUNOSCUTE).toEqual([])
    for (const secret of ['Parola9431', 'utilizator-de-test', 'AGDH1607-0Y5C']) {
      const { c } = client([raspuns(plic(CHEIE)), raspuns({ error: { errorID: secret, errorDescription: '' }, responseCompressed: null })])
      let e; try { await c.citesteTranzactii({ ...F }) } catch (x) { e = x }
      expect(e.cod).toBe('api'); expect(e.errorId).toBe(null)
      expect(JSON.stringify(Object.getOwnPropertyNames(e).filter(k => k !== 'stack').map(k => e[k])).includes(secret)).toBe(false)
    }
  })
  it('o pauză care aruncă (chiar cu un secret în mesaj) devine cod intern', async () => {
    const r = retea([new Error('x'), new Error('x')])
    const c = creeazaClient({ user: USER, parola: PAROLA, fetchFn: r.fetchFn, asteapta: async () => { throw new Error('pauza ' + PAROLA) } })
    let e; try { await c.citesteTranzactii({ ...F }) } catch (x) { e = x }
    expect(e).toBeInstanceOf(EroareRompetrol); expect(e.cod).toBe('retea_login'); expect(String(e) + e.stack).not.toContain(PAROLA)
  })
  it('corp întrerupt în timpul citirii = rețea, se reîncearcă', async () => {
    const rupt = () => new Response(new ReadableStream({ pull(ctl) { ctl.error(new Error('conexiune ruptă ' + CHEIE)) } }), { status: 200 })
    let x = client([raspuns(plic(CHEIE)), rupt(), raspuns(plic(TRANZ))])
    expect((await x.c.citesteTranzactii({ ...F })).randuri.length).toBe(2); expect(x.pauze).toEqual([2000])
    x = client([raspuns(plic(CHEIE)), rupt(), rupt(), rupt(), rupt()])
    expect(await cod(x.c.citesteTranzactii({ ...F }))).toBe('retea'); expect(x.pauze).toEqual([2000, 8000, 30000])
  })
  it('429 la login: o reîncercare cu Retry-After scurt, altfel limita', async () => {
    let x = client([raspuns('x', 429, { 'retry-after': '5' }), raspuns(plic(CHEIE)), raspuns(plic([]))])
    expect((await x.c.citesteTranzactii({ ...F })).randuri).toEqual([]); expect(x.pauze).toEqual([5000])
    x = client([raspuns('x', 429, { 'retry-after': '5' }), raspuns('x', 429, { 'retry-after': '5' })])
    expect(await cod(x.c.citesteTranzactii({ ...F }))).toBe('limita'); expect(x.apeluri.length).toBe(2)
  })
  it('limitele pot fi doar strânse: lărgite sau invalide = config, fără apel', async () => {
    for (const l of [{ octetiComprimat: LIMITE.octetiComprimat + 1 }, { timeoutMs: 0 }, { octetiDecomprimat: Infinity }, { timeoutMs: '5' }, { get timeoutMs() { return 1 } }]) {
      const { c, apeluri } = client([], { limite: l })
      expect(await cod(c.citesteTranzactii({ ...F }))).toBe('config'); expect(apeluri.length).toBe(0)
    }
    // pauzele nu se pot schimba din afară
    const x = client([raspuns(plic(CHEIE)), new Error('x'), raspuns(plic([]))], { limite: { pauzeReteaMs: [], retryAfterMaxS: 9999 } })
    await x.c.citesteTranzactii({ ...F }); expect(x.pauze).toEqual([2000])
  })
  it('Base64: umplutură necanonică refuzată; limita comprimată se aplică pe octeții decodați, exact', async () => {
    const bun = comprima('abc') // se termină cu „=” sau „==” în funcție de lungime; construiesc explicit un caz necanonic
    expect(await decomprima(bun)).toBe('abc')
    expect(await cod(decomprima('QUJDRA=='.replace('A==', 'B==')))).toBe('format') // „QUJDRB==” are biți de umplutură nenuli
    const octeti = Buffer.from(bun, 'base64').length
    expect(await decomprima(bun, { ...LIMITE, octetiComprimat: octeti })).toBe('abc')
    expect(await cod(decomprima(bun, { ...LIMITE, octetiComprimat: octeti - 1 }))).toBe('format')
  })
  it('date: zi inexistentă cu fus, fracțiuni de secundă, valori în afara domeniului', () => {
    for (const s of ['2026-02-30T10:00:00Z', '2026-13-01T10:00:00+02:00', '2026-07-15T24:00:00Z', '2026-07-15T12:30:00+15:00', '2026-07-15T12:30:00.1234567Z', '/Date(99999999999999)/', '/Date(-1)/', '/Date(1)/', '1999-12-31 10:00:00']) {
      expect(dataTranzactiei(s), s).toEqual({ neinteleasa: true })
    }
    const baza = Date.UTC(2026, 6, 15, 9, 30, 0)
    expect(dataTranzactiei('2026-07-15T09:30:00.123Z')).toEqual({ ms: baza + 123, ambigua: false })
    expect(dataTranzactiei('2026-07-15T09:30:00.5Z')).toEqual({ ms: baza + 500, ambigua: false })
    expect(dataTranzactiei('2026-07-15T09:30:00.1230000Z')).toEqual({ ms: baza + 123, ambigua: false })
    expect(dataTranzactiei('2026-07-15 12:30:00.250')).toEqual({ ms: baza + 250, ambigua: false })
    expect(dataTranzactiei('2026-07-15T12:30:00-02:30')).toEqual({ ms: Date.UTC(2026, 6, 15, 15, 0, 0), ambigua: false })
  })
  it('două momente diferite doar prin milisecunde au amprente diferite', async () => {
    const x = await normalizeazaRand({ ...b, Transaction_Date: '2026-12-05T06:00:00.100Z' }, F)
    const y = await normalizeazaRand({ ...b, Transaction_Date: '2026-12-05T06:00:00.200Z' }, F)
    expect(x.tranzactie.amprenta).not.toBe(y.tranzactie.amprenta)
  })
  it('nimic nu se ghicește: câmpuri contradictorii, text care nu e text, text prea lung, cantitate care se rotunjește la 0, km negativ', async () => {
    const cazuri = [
      [{ ...b, transaction_volume: 11 }, 'campuri_contradictorii'], [{ ...b, DEVICE_CODE: '7002' }, 'campuri_contradictorii'],
      [{ ...b, Station_Name: { a: 1 } }, 'camp_neinteles'], [{ ...b, Device_Code: ['7001'] }, 'camp_neinteles'], [{ ...b, Plate_Number: true }, 'camp_neinteles'],
      [{ ...b, Station_Name: 'S'.repeat(201) }, 'text_prea_lung'],
      [{ ...b, Transaction_Volume: 0.004 }, 'litri_nepozitivi'], [{ ...b, Transaction_KmOnBoard: -5 }, 'numar_neinteles'],
    ]
    for (const [rand, motiv] of cazuri) expect(await normalizeazaRand(rand, F), JSON.stringify(rand).slice(0, 80)).toEqual({ ok: false, motiv })
    // aceeași valoare sub două nume nu e contradicție; text de exact 200 trece; km 0 = necunoscut; km cu zecimale se rotunjește
    expect((await normalizeazaRand({ ...b, transaction_volume: 10 }, F)).ok).toBe(true)
    expect((await normalizeazaRand({ ...b, Station_Name: 'S'.repeat(200) }, F)).tranzactie.statie.length).toBe(200)
    expect((await normalizeazaRand({ ...b, Transaction_KmOnBoard: 0 }, F)).tranzactie.km).toBe(null)
    expect((await normalizeazaRand({ ...b, Transaction_KmOnBoard: '184532,6' }, F)).tranzactie.km).toBe(184533)
    expect((await normalizeazaRand({ ...b, Device_Code: 7001 }, F)).tranzactie.device_code).toBe('7001')
  })
  it('separatorul din text nu poate face două tranzacții să aibă aceeași amprentă', async () => {
    const x = await normalizeazaRand({ ...b, Device_Code: 'A|B', Station_Name: 'C' }, F)
    const y = await normalizeazaRand({ ...b, Device_Code: 'A', Station_Name: 'B|C' }, F)
    expect(x.ok && y.ok).toBe(true)
    expect(x.tranzactie.amprenta).not.toBe(y.tranzactie.amprenta)
    expect((await normalizeazaRand(b, F)).tranzactie.amprenta).toBe(sha('["7001","2026-12-05T06:00:00.000Z","10.00",null]'))
  })
  it('continut_hash = SHA-256 pe JSON-ul cu chei sortate (valoare calculată independent)', async () => {
    const r = await normalizeazaRand({ Transaction_Date: '2026-12-05 08:00:00', Transaction_Volume: 10, Device_Code: '7001', Extra: { z: 1, a: [2, null] } }, F)
    expect(r.tranzactie.continut_hash).toBe(sha('{"Device_Code":"7001","Extra":{"a":[2,null],"z":1},"Transaction_Date":"2026-12-05 08:00:00","Transaction_Volume":10}'))
  })
  it('numere uriașe nu devin Infinity / null tacit: rând invalid', async () => {
    for (const camp of ['Transaction_Volume', 'Transaction_Total', 'Transaction_KmOnBoard']) {
      for (const v of [1e308, 1.0000001e9, -1e308, '99999999999', Number.MAX_VALUE]) {
        const r = await normalizeazaRand({ ...b, [camp]: v }, F)
        expect(r, camp + ' ' + v).toEqual({ ok: false, motiv: 'numar_neinteles' })
      }
    }
    const r = await normalizeazaRand({ ...b, Transaction_Volume: 1e9, Transaction_Total: '1000000000', Transaction_KmOnBoard: 999999999.4 }, F)
    expect(r.tranzactie).toMatchObject({ litri: 1e9, valoare: 1e9, km: 999999999 })
    expect(JSON.parse(JSON.stringify(r.tranzactie)).litri).toBe(1e9)
    expect(numarStrict(1e9 + 1)).toEqual({ neinteles: true }); expect(numarStrict('1000000000,5')).toEqual({ neinteles: true })
  })
  it('fusul din dată: doar decalaje reale (−12:00 … +14:00)', () => {
    for (const s of ['2026-07-15T12:30:00+14:59', '2026-07-15T12:30:00+14:01', '2026-07-15T12:30:00-12:01', '2026-07-15T12:30:00-13:00', '2026-07-15T12:30:00+02:60']) expect(dataTranzactiei(s), s).toEqual({ neinteleasa: true })
    expect(dataTranzactiei('2026-07-15T12:30:00+14:00')).toEqual({ ms: Date.UTC(2026, 6, 14, 22, 30, 0), ambigua: false })
    for (const s of ['/Date(1784107800000+1459)/', '/Date(1784107800000-1300)/', '/Date(1784107800000+9999)/', '/Date(1784107800000+0260)/', '/Date(1784107800000+300)/']) expect(dataTranzactiei(s), s).toEqual({ neinteleasa: true })
    for (const s of ['/Date(1784107800000)/', '/Date(1784107800000+0300)/', '/Date(1784107800000+1400)/', '/Date(1784107800000-1200)/']) expect(dataTranzactiei(s), s).toEqual({ ms: 1784107800000, ambigua: false })
    expect(dataTranzactiei('2026-07-15T12:30:00-12:00')).toEqual({ ms: Date.UTC(2026, 6, 16, 0, 30, 0), ambigua: false })
  })
  it('un rând care ar face codul să arunce nu oprește lotul', async () => {
    const capcana = { ...b }
    Object.defineProperty(capcana, 'Station_Name', { enumerable: true, get() { throw new Error('bum') } })
    const r = await normalizeazaLot([b, capcana, b], F)
    expect(r.valide.length).toBe(2); expect(r.invalide.map(i => [i.index, i.motiv])).toEqual([[1, 'eroare_interna']])
  })
})

describe('forma reală a răspunsurilor (proba din 11.12.2026)', () => {
  it('login întoarce cheia ca text simplu comprimat: e acceptată, cu sau fără spații / linie nouă', async () => {
    for (const s of [CHEIE, CHEIE + String.fromCharCode(10), '  ' + CHEIE + String.fromCharCode(13, 10)]) {
      const { c, apeluri } = client([raspuns(plicText(s)), raspuns(plic([]))])
      expect((await c.citesteTranzactii({ ...F })).randuri).toEqual([])
      expect(apeluri[1].corp.authKey).toBe(CHEIE)
    }
  })
  it('login cu text care nu e cheie (nici JSON valid) → format, fără al doilea apel', async () => {
    for (const s of ['', 'OK', 'cheie cu spatii in ea', '<html>eroare</html>', CHEIE + ' ' + CHEIE]) {
      const { c, apeluri } = client([raspuns(plicText(s))])
      expect(await cod(c.citesteTranzactii({ ...F })), JSON.stringify(s)).toBe('format')
      expect(apeluri.length).toBe(1)
    }
  })
  it('tranzacțiile trebuie să fie JSON: text simplu → format', async () => {
    const { c } = client([raspuns(plicText(CHEIE)), raspuns(plicText('nu e json'))])
    expect(await cod(c.citesteTranzactii({ ...F }))).toBe('format')
  })
  it('un rând cu exact câmpurile reale se normalizează complet', async () => {
    const rand = { Transaction_ID: 912345678, Transaction_Date: '2026-12-06 14:05:33', Transaction_Total: 412.37, Transaction_Volume: 54.2,
      Transaction_PricePerLiter: 7.61, Plate_Number: 'PH 03 GAZ', Device_Code: '7001', Transaction_KmOnBoard: 184600, Invoice_Number: null,
      Station_Name: 'Rompetrol Ploiesti Sud', Station_ID: 1234, Pump_Number: 3, Fuel: 'Efix Motorina', Fleet_Code: 214748, Fleet_Name: 'Flota' }
    const r = await normalizeazaRand(rand, F)
    expect(r.ok).toBe(true)
    expect(r.tranzactie).toMatchObject({
      tranzactie_ref: '912345678', tranzactie_la: '2026-12-06T12:05:33.000Z', ora_ambigua: false, data_alimentare: '2026-12-06',
      device_code: '7001', eticheta_vehicul: 'PH 03 GAZ', statie: 'Rompetrol Ploiesti Sud', produs: 'Efix Motorina', litri: 54.2, valoare: 412.37, km: 184600,
    })
    expect(r.tranzactie.continut).toBe(rand) // câmpurile nefolosite (preț pe litru, pompă, flotă, factură) rămân în conținutul brut
  })
})

