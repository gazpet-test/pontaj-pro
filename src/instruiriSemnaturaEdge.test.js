// Teste pentru supabase/functions/_shared/instruiriSemnatura.mjs (logica pură a funcțiilor edge de semnătură — E3b / S2). Fără rețea: toate dependențele sunt injectate.
import { describe, it, expect, vi } from 'vitest'
import zlib from 'node:zlib'
import {
  MAX_PNG, esteTokenHex, sha256Hex, hmacHex, ipDinAntete, parseDataUrlPng, bytesLaDataUrl, valideazaPng, tipImagine, caleSemnatura,
  proceseazaDepunere, proceseazaSemnaturiZi, esteFisierInexistent, listaSigura, fisierSigur, MESAJE,
} from '../supabase/functions/_shared/instruiriSemnatura.mjs'

const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0 } return t })()
const crc = (b) => { let c = 0xffffffff; for (const v of b) c = CRC[(c ^ v) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0 }
const be32 = (n) => Uint8Array.of((n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255)
const cat = (...xs) => { const o = new Uint8Array(xs.reduce((s, x) => s + x.length, 0)); let p = 0; for (const x of xs) { o.set(x, p); p += x.length } return o }
const chunk = (tip, data, crcGresit = false) => { const t = new TextEncoder().encode(tip); const c = crc(cat(t, data)); return cat(be32(data.length), t, data, be32(crcGresit ? c ^ 1 : c)) }
const SIG = Uint8Array.of(137, 80, 78, 71, 13, 10, 26, 10)
// PNG RGBA de w×h, cu zgomot ca să treacă pragul de 100 de octeți chiar și când e comprimat
function png(w = 600, h = 200, { crcGresit = false, faraIend = false, faraIdat = false, extra = null, ihdrTip = 'IHDR', idat = null } = {}) {
  const ihdr = cat(be32(w), be32(h), Uint8Array.of(8, 6, 0, 0, 0))
  const rand = new Uint8Array((w * 4 + 1) * h)   // filtru 0 pe fiecare rând + pixeli „în dungi” (compresibil, dar real decodabil)
  for (let y = 0; y < h; y++) for (let x = 0; x < w * 4; x++) rand[y * (w * 4 + 1) + 1 + x] = ((x >> 3) + y) % 5 === 0 ? 255 : 0
  const idatData = idat ? idat(rand) : new Uint8Array(zlib.deflateSync(rand))
  const parts = [SIG, chunk(ihdrTip, ihdr, crcGresit)]
  if (!faraIdat) parts.push(chunk('IDAT', idatData))
  if (extra) parts.push(extra)
  if (!faraIend) parts.push(chunk('IEND', new Uint8Array(0)))
  return cat(...parts)
}
const durl = (b) => bytesLaDataUrl(b, 'image/png')
const TOKEN = 'a'.repeat(64)
const PAD = chunk('tEXt', new TextEncoder().encode('x'.repeat(120)))   // umple fișierul peste pragul minim când IDAT-ul de test e mic

describe('helpers', () => {
  it('esteTokenHex: doar 64 hex minuscule', () => {
    expect(esteTokenHex(TOKEN)).toBe(true)
    expect(esteTokenHex('A'.repeat(64))).toBe(false)
    expect(esteTokenHex('a'.repeat(63))).toBe(false)
    expect(esteTokenHex(null)).toBe(false)
  })
  it('sha256Hex / hmacHex deterministe, hmac depinde de cheie', async () => {
    expect(await sha256Hex('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad')
    const a = await hmacHex('k1', 'ip:1.2.3.4'), b = await hmacHex('k2', 'ip:1.2.3.4')
    expect(a).toMatch(/^[0-9a-f]{64}$/); expect(a).not.toBe(b); expect(a).toBe(await hmacHex('k1', 'ip:1.2.3.4'))
  })
  it('ipDinAntete: primul element, altfel „necunoscut”', () => {
    const antete = (o) => (n) => o[n] ?? null
    expect(ipDinAntete(antete({ 'x-forwarded-for': '1.1.1.1, 203.0.113.7' }))).toBe('203.0.113.7')               // ultimul element (adăugat de proxy), nu primul (scris de client)
    expect(ipDinAntete(antete({ 'x-forwarded-for': '9.9.9.9, 203.0.113.7', 'cf-connecting-ip': '198.51.100.4' }))).toBe('198.51.100.4')   // antet de proxy are prioritate
    expect(ipDinAntete(antete({ 'x-real-ip': '198.51.100.5', 'x-forwarded-for': '6.6.6.6' }))).toBe('198.51.100.5')
    expect(ipDinAntete(antete({ 'x-forwarded-for': '203.0.113.7, garbage<' }))).toBe('necunoscut')
    expect(ipDinAntete(() => '2001:DB8::1')).toBe('2001:db8::1')
    expect(ipDinAntete(() => null)).toBe('necunoscut')
    expect(ipDinAntete(() => '<script>')).toBe('necunoscut')
  })
  it('parseDataUrlPng: prefix strict, base64 strict, plafon', () => {
    const b = png()
    expect(parseDataUrlPng(durl(b))).toEqual(b)
    expect(parseDataUrlPng('data:image/jpeg;base64,AAAA')).toBeNull()
    expect(parseDataUrlPng('data:image/png;base64,AAA')).toBeNull()
    expect(parseDataUrlPng('data:image/png;base64,AA*A')).toBeNull()
    expect(parseDataUrlPng('data:image/png;base64,' + 'A'.repeat(420000))).toBeNull()
    expect(parseDataUrlPng(5)).toBeNull()
  })
  it('caleSemnatura: <angajat>/<data București>_<hex>.png; data urmează fusul Europe/Bucharest', () => {
    expect(caleSemnatura(42, new Date('2026-12-12T10:00:00Z'), 'deadbeefdeadbeef')).toBe('42/2026-12-12_deadbeefdeadbeef.png')
    expect(caleSemnatura(7, new Date('2026-12-12T22:30:00Z'), 'x')).toBe('7/2026-12-13_x.png')   // 00:30 în România
    expect(caleSemnatura('9; DROP', new Date(), 'x')).toMatch(/^NaN\//)                          // id nenumeric nu se strecoară în cale
  })
})

describe('valideazaPng (strict)', () => {
  it('acceptă un PNG corect și întoarce dimensiunile', async () => {
    const b = png(600, 200); const v = await valideazaPng(b)
    expect(v).toMatchObject({ ok: true, w: 600, h: 200, marime: b.length })
  })
  it('refuză: prea mic / prea mare / semnătură / CRC / lipsă IEND / lipsă IDAT / bucăți după IEND / IHDR lipsă / dimensiuni', async () => {
    expect((await valideazaPng(new Uint8Array(10))).motiv).toBe('marime')
    expect((await valideazaPng(new Uint8Array(MAX_PNG + 1))).motiv).toBe('marime')
    const rau = png(); rau[0] = 0; expect((await valideazaPng(rau)).motiv).toBe('semnatura')
    expect((await valideazaPng(png(600, 200, { crcGresit: true }))).motiv).toBe('crc')
    expect((await valideazaPng(png(600, 200, { faraIend: true }))).motiv).toBe('structura')
    expect((await valideazaPng(png(600, 200, { faraIdat: true, extra: chunk('tEXt', new TextEncoder().encode('x'.repeat(120))) }))).motiv).toBe('structura')   // fără IDAT (umplut cu o bucată auxiliară ca să nu pice pe mărime)
    expect((await valideazaPng(png(600, 200, { extra: chunk('tEXt', new TextEncoder().encode('x'.repeat(40))), faraIend: false }))).ok).toBe(true)
    const dupaIend = cat(png(), chunk('IDAT', new Uint8Array(20)))
    expect((await valideazaPng(dupaIend)).ok).toBe(false)
    expect((await valideazaPng(png(600, 200, { ihdrTip: 'IDHR' }))).motiv).toBe('ihdr')
    expect((await valideazaPng(png(100, 200))).motiv).toBe('dimensiuni')
    expect((await valideazaPng(png(600, 20))).motiv).toBe('dimensiuni')
    expect((await valideazaPng(png(2500, 200))).motiv).toBe('dimensiuni')
    expect((await valideazaPng(png(600, 900))).motiv).toBe('dimensiuni')
  })
  it('refuză lungime de bucată mincinoasă și trunchiere', async () => {
    const b = png(); expect((await valideazaPng(b.subarray(0, b.length - 5))).ok).toBe(false)
    const m = png(); m[8 + 4 + 4 + 13 + 4 + 0] = 0xff; expect((await valideazaPng(m)).ok).toBe(false)
  })
})

describe('valideazaPng — decodare zlib', () => {
  it('IDAT cu CRC corect dar date care nu sunt zlib → decodare', async () => {
    expect((await valideazaPng(png(600, 200, { idat: () => new Uint8Array(500).fill(7) }))).motiv).toBe('decodare')
  })
  it('IDAT trunchiat (mai puține rânduri decât declară IHDR) → decodare', async () => {
    const mic = new Uint8Array(zlib.deflateSync(new Uint8Array(4000)))
    expect((await valideazaPng(png(600, 200, { idat: () => mic, extra: PAD }))).motiv).toBe('decodare')
  })
  it('date decomprimate PESTE mărimea declarată (bombă) → decodare', async () => {
    const mare = new Uint8Array(zlib.deflateSync(new Uint8Array((600 * 4 + 1) * 200 + 5000)))
    expect((await valideazaPng(png(600, 200, { idat: () => mare }))).motiv).toBe('decodare')
  })
  it('octet de filtru > 4 → decodare', async () => {
    const buf = new Uint8Array((600 * 4 + 1) * 200); buf[0] = 9
    expect((await valideazaPng(png(600, 200, { idat: () => new Uint8Array(zlib.deflateSync(buf)) }))).motiv).toBe('decodare')
  })
})

describe('valideazaPng — structură PNG', () => {
  const ihdrBytes = (b) => b.subarray(8, 8 + 12 + 13)
  it('combinație culoare × adâncime nepermisă (RGBA pe 1 bit) → ihdr', async () => {
    const b = png(600, 200); b[8 + 8 + 8] = 1   // adâncime 1; CRC-ul IHDR devine greșit, deci refacem CRC-ul
    const c = crc(b.subarray(12, 8 + 8 + 13)); b.set(be32(c), 8 + 8 + 13)
    expect((await valideazaPng(b)).motiv).toBe('ihdr')
  })
  it('al doilea IHDR, bucată critică necunoscută, PLTE după IDAT, IDAT neconsecutive → structura', async () => {
    const dateIhdr = cat(be32(600), be32(200), Uint8Array.of(8, 6, 0, 0, 0))
    const inchide = (x) => png(600, 200, { extra: x })
    expect((await valideazaPng(inchide(chunk('IHDR', dateIhdr)))).motiv).toBe('structura')
    expect((await valideazaPng(inchide(chunk('ABCD', new Uint8Array(120))))).motiv).toBe('structura')
    expect((await valideazaPng(inchide(chunk('PLTE', new Uint8Array(120))))).motiv).toBe('structura')
    // IDAT – tEXt – IDAT: construim manual
    const mic = new Uint8Array(zlib.deflateSync(new Uint8Array((600 * 4 + 1) * 200)))
    const ihdr = chunk('IHDR', dateIhdr)
    const nec = cat(SIG, ihdr, chunk('IDAT', mic.subarray(0, 20)), chunk('tEXt', new Uint8Array(120)), chunk('IDAT', mic.subarray(20)), chunk('IEND', new Uint8Array(0)))
    expect((await valideazaPng(nec)).motiv).toBe('structura')
    const cons = cat(SIG, ihdr, chunk('tEXt', new Uint8Array(120)), chunk('IDAT', mic.subarray(0, 20)), chunk('IDAT', mic.subarray(20)), chunk('IEND', new Uint8Array(0)))
    expect((await valideazaPng(cons)).ok).toBe(true)
  })
  const indexat = (depth, intrari, indici) => {
    const w = 600, h = 200, octeti = Math.ceil(w * depth / 8), brut = new Uint8Array((octeti + 1) * h)
    for (let y = 0; y < h; y++) for (let px = 0; px < w; px++) { const bit = px * depth, k = y * (octeti + 1) + 1 + (bit >> 3); brut[k] |= (indici(px, y) & ((1 << depth) - 1)) << (8 - depth - (bit & 7)) }
    return cat(SIG, chunk('IHDR', cat(be32(w), be32(h), Uint8Array.of(depth, 3, 0, 0, 0))), chunk('PLTE', new Uint8Array(intrari * 3)), chunk('IDAT', new Uint8Array(zlib.deflateSync(brut))), chunk('IEND', new Uint8Array(0)))
  }
  it('indexat valid: indici în paletă → ok; paletă prea mare pentru adâncime sau indice în afara paletei → respins', async () => {
    expect((await valideazaPng(indexat(8, 5, (px) => px % 5))).ok).toBe(true)
    expect((await valideazaPng(indexat(2, 4, (px) => px % 4))).ok).toBe(true)
    expect((await valideazaPng(indexat(2, 5, (px) => px % 4))).motiv).toBe('structura')   // 5 intrări > 2^2
    expect((await valideazaPng(indexat(8, 5, (px) => px % 6))).motiv).toBe('decodare')    // indice 5 ≥ 5 intrări
    expect((await valideazaPng(indexat(4, 3, (px, y) => (y === 199 && px === 599 ? 3 : 0)))).motiv).toBe('decodare')   // doar ultimul pixel e în afara paletei
  })
  it('culoare indexată fără PLTE → structura', async () => {
    const ihdr = chunk('IHDR', cat(be32(600), be32(200), Uint8Array.of(8, 3, 0, 0, 0)))
    const idat = chunk('IDAT', new Uint8Array(zlib.deflateSync(new Uint8Array((600 + 1) * 200))))
    const f = cat(SIG, ihdr, chunk('tEXt', new Uint8Array(120)), idat, chunk('IEND', new Uint8Array(0)))
    expect((await valideazaPng(f)).motiv).toBe('structura')
  })
  void ihdrBytes
})

describe('tipImagine (semnături active existente)', () => {
  it('png / jpeg / webp după magic bytes; altceva → null', () => {
    const z = new Uint8Array(20)
    expect(tipImagine(Uint8Array.of(137, 80, 78, 71, ...z))).toBe('image/png')
    expect(tipImagine(Uint8Array.of(0xff, 0xd8, 0xff, ...z))).toBe('image/jpeg')
    expect(tipImagine(Uint8Array.of(0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50, ...z))).toBe('image/webp')
    expect(tipImagine(Uint8Array.of(1, 2, 3, ...z))).toBeNull()
    expect(tipImagine(new Uint8Array(1048577))).toBeNull()
  })
})

// ── F1
function mediuF1(over = {}) {
  const apeluri = []
  const rpc = vi.fn(async (nume, args) => {
    apeluri.push(nume)
    if (over[nume]) return over[nume](args)
    return {
      fn_instruiri_semnatura_admite: { data: 11, error: null },
      fn_instruiri_semnatura_rezultat: { data: null, error: null },
      fn_instruiri_invitatie_valideaza: { data: 321, error: null },
      fn_instruiri_semnatura_depune: { data: 99, error: null },
    }[nume]
  })
  const urca = vi.fn(async () => (over.urca ? over.urca() : { error: null }))
  const sterge = vi.fn(async () => {})
  return { apeluri, rpc, urca, sterge, base: { get: () => '203.0.113.7', cheieHmac: 'cheie', rpc, urca, sterge, acum: () => new Date('2026-12-12T10:00:00Z'), hexAleator: () => '0123456789abcdef' } }
}
const motive = (m) => m.rpc.mock.calls.filter(c => c[0] === 'fn_instruiri_semnatura_rezultat').map(c => c[1].p_motiv)
const corpBun = () => ({ token: TOKEN, imagine: durl(png()) })

describe('proceseazaDepunere (F1)', () => {
  it('calea fericită: 200, urcare la calea construită de server, depunere cu dimensiunile validate, rezultat ok', async () => {
    const m = mediuF1(); const r = await proceseazaDepunere({ ...m.base, corp: corpBun() })
    expect(r).toEqual({ status: 200, corp: { ok: true, mesaj: MESAJE.ok } })
    expect(m.urca).toHaveBeenCalledTimes(1)
    expect(m.urca.mock.calls[0][0]).toBe('321/2026-12-12_0123456789abcdef.png')
    const dep = m.rpc.mock.calls.find(c => c[0] === 'fn_instruiri_semnatura_depune')[1]
    expect(dep).toMatchObject({ p_token_hash: await sha256Hex(TOKEN), p_cale: '321/2026-12-12_0123456789abcdef.png', p_w: 600, p_h: 200 })
    expect(motive(m)).toEqual(['ok'])
    const adm = m.rpc.mock.calls[0][1]
    expect(adm.p_ip_hash).toBe(await hmacHex('cheie', 'ip:203.0.113.7')); expect(adm.p_token_hash).toBe(await sha256Hex(TOKEN))
  })
  it('fără cheie HMAC → 503, nicio altă acțiune (fail-closed)', async () => {
    const m = mediuF1(); const r = await proceseazaDepunere({ ...m.base, cheieHmac: '', corp: corpBun() })
    expect(r.status).toBe(503); expect(m.rpc).not.toHaveBeenCalled(); expect(m.urca).not.toHaveBeenCalled()
  })
  it('corp lipsă / fără token / fără imagine → 400 fără apeluri', async () => {
    for (const corp of [null, {}, { token: TOKEN }, { imagine: 'x' }, { token: 5, imagine: 'x' }]) {
      const m = mediuF1(); const r = await proceseazaDepunere({ ...m.base, corp })
      expect(r.status).toBe(400); expect(m.rpc).not.toHaveBeenCalled()
    }
  })
  it('limită depășită (admite → NULL) → 429, nimic altceva', async () => {
    const m = mediuF1({ fn_instruiri_semnatura_admite: async () => ({ data: null, error: null }) })
    const r = await proceseazaDepunere({ ...m.base, corp: corpBun() })
    expect(r.status).toBe(429); expect(m.apeluri).toEqual(['fn_instruiri_semnatura_admite']); expect(m.urca).not.toHaveBeenCalled()
  })
  it('eroare la admite → 500 fără scrieri', async () => {
    const m = mediuF1({ fn_instruiri_semnatura_admite: async () => ({ data: null, error: { message: 'x' } }) })
    const r = await proceseazaDepunere({ ...m.base, corp: corpBun() })
    expect(r.status).toBe(500); expect(m.urca).not.toHaveBeenCalled()
  })
  it('token cu format greșit → același mesaj ca la token expirat, rezultat „token”, fără validare / urcare', async () => {
    const m = mediuF1(); const r = await proceseazaDepunere({ ...m.base, corp: { token: 'nu-e-hex', imagine: durl(png()) } })
    expect(r).toEqual({ status: 400, corp: { ok: false, mesaj: MESAJE.link } })
    expect(m.apeluri).toEqual(['fn_instruiri_semnatura_admite', 'fn_instruiri_semnatura_rezultat']); expect(motive(m)).toEqual(['token'])
    expect(m.rpc.mock.calls[0][1].p_token_hash).toBeNull()
  })
  it('token necunoscut / expirat / folosit (valideaza → NULL) → același răspuns, fără urcare', async () => {
    const m = mediuF1({ fn_instruiri_invitatie_valideaza: async () => ({ data: null, error: null }) })
    const r = await proceseazaDepunere({ ...m.base, corp: corpBun() })
    expect(r).toEqual({ status: 400, corp: { ok: false, mesaj: MESAJE.link } }); expect(m.urca).not.toHaveBeenCalled(); expect(motive(m)).toEqual(['token'])
  })
  it('eroare la valideaza → 500, rezultat „alta”', async () => {
    const m = mediuF1({ fn_instruiri_invitatie_valideaza: async () => ({ data: null, error: { message: 'x' } }) })
    const r = await proceseazaDepunere({ ...m.base, corp: corpBun() })
    expect(r.status).toBe(500); expect(motive(m)).toEqual(['alta'])
  })
  it('imagine invalidă (nu-i PNG, CRC greșit, dimensiuni) → 400 „imagine” și NICIO urcare / depunere', async () => {
    for (const imagine of ['data:image/png;base64,AAAA', durl(png(600, 200, { crcGresit: true })), durl(png(50, 20)), 'text']) {
      const m = mediuF1(); const r = await proceseazaDepunere({ ...m.base, corp: { token: TOKEN, imagine } })
      expect(r).toEqual({ status: 400, corp: { ok: false, mesaj: MESAJE.imagine } })
      expect(m.urca).not.toHaveBeenCalled(); expect(m.apeluri).not.toContain('fn_instruiri_semnatura_depune'); expect(motive(m)).toEqual(['imagine'])
    }
  })
  it('eroare la urcare → 500, fără depunere', async () => {
    const m = mediuF1({ urca: () => ({ error: { message: 'x' } }) })
    const r = await proceseazaDepunere({ ...m.base, corp: corpBun() })
    expect(r.status).toBe(500); expect(m.apeluri).not.toContain('fn_instruiri_semnatura_depune'); expect(motive(m)).toEqual(['alta'])
  })
  it('depune → NULL curat (cursă pierdută): fișierul urcat se șterge, răspuns „link”', async () => {
    const m = mediuF1({ fn_instruiri_semnatura_depune: async () => ({ data: null, error: null }) })
    const r = await proceseazaDepunere({ ...m.base, corp: corpBun() })
    expect(r.status).toBe(400); expect(m.sterge).toHaveBeenCalledWith('321/2026-12-12_0123456789abcdef.png'); expect(motive(m)).toEqual(['token'])
  })
  it('depune → eroare (rezultat ambiguu): fișierul NU se șterge', async () => {
    const m = mediuF1({ fn_instruiri_semnatura_depune: async () => ({ data: null, error: { message: 'timeout' } }) })
    const r = await proceseazaDepunere({ ...m.base, corp: corpBun() })
    expect(r.status).toBe(500); expect(m.sterge).not.toHaveBeenCalled(); expect(motive(m)).toEqual(['alta'])
  })
  it('jurnalul de rezultat care aruncă nu strică răspunsul', async () => {
    const m = mediuF1({ fn_instruiri_semnatura_rezultat: async () => { throw new Error('jurnal') } })
    const r = await proceseazaDepunere({ ...m.base, corp: corpBun() })
    expect(r.status).toBe(200)
  })
  it('calea fișierului nu depinde de nimic din corp (token / imagine nu pot injecta segmente)', async () => {
    const m = mediuF1({ fn_instruiri_invitatie_valideaza: async () => ({ data: '5', error: null }) })
    await proceseazaDepunere({ ...m.base, corp: corpBun() })
    expect(m.urca.mock.calls[0][0]).toMatch(/^5\/\d{4}-\d{2}-\d{2}_[0-9a-f]{16}\.png$/)
  })
})

// ── F2
const PNG_OK = png(300, 100)
function mediuF2({ rows, active = [], asteptari = [], fisiere = {} }) {
  return {
    ziId: 5,
    rpcUser: vi.fn(async () => (rows instanceof Error ? { data: null, error: { code: '42501', message: 'drept' } } : { data: rows, error: null })),
    citesteActive: vi.fn(async () => active),
    citesteAsteptare: vi.fn(async () => asteptari),
    descarca: vi.fn(async (c) => fisiere[c] ?? null),
  }
}
describe('proceseazaSemnaturiZi (F2)', () => {
  it('zi_id invalid → 400 fără apeluri', async () => {
    for (const z of [0, -1, 1.5, NaN, undefined]) {
      const m = mediuF2({ rows: [] }); const r = await proceseazaSemnaturiZi({ ...m, ziId: z })
      expect(r.status).toBe(400); expect(m.rpcUser).not.toHaveBeenCalled()
    }
  })
  it('fără drept (eroare din BD) → 403 și nicio citire cu service_role', async () => {
    const m = mediuF2({ rows: new Error('x') }); const r = await proceseazaSemnaturiZi(m)
    expect(r.status).toBe(403); expect(m.citesteActive).not.toHaveBeenCalled(); expect(m.citesteAsteptare).not.toHaveBeenCalled(); expect(m.descarca).not.toHaveBeenCalled()
  })
  it('activă + în așteptare + lipsă, per om', async () => {
    const m = mediuF2({
      rows: [{ employee_id: 1, are_activa: true, asteptare_id: 10 }, { employee_id: 2, are_activa: false, asteptare_id: null }, { employee_id: 3, are_activa: true, asteptare_id: null }],
      active: [{ employee_id: 1, fisier_path: '1/a.png', id: 7 }, { employee_id: 3, fisier_path: '3/a.png', id: 8 }],
      asteptari: [{ id: 10, employee_id: 1, fisier_path: '1/nou.png' }],
      fisiere: { '1/a.png': PNG_OK, '3/a.png': Uint8Array.of(0xff, 0xd8, 0xff, ...new Uint8Array(30)), '1/nou.png': PNG_OK },
    })
    const r = await proceseazaSemnaturiZi(m)
    expect(r.status).toBe(200)
    const s = r.corp.semnaturi
    expect(s[1].activa).toBe(durl(PNG_OK)); expect(s[1].asteptare).toEqual({ id: 10, imagine: durl(PNG_OK) })
    expect(s[2]).toEqual({ activa: null, asteptare: null })
    expect(s[3].activa).toMatch(/^data:image\/jpeg;base64,/); expect(s[3].asteptare).toBeNull()
  })
  it('rând în așteptare al ALTUI angajat decât cel arătat de BD → 502 (stare inconsistentă), fără descărcare', async () => {
    const m = mediuF2({ rows: [{ employee_id: 1, are_activa: false, asteptare_id: 10 }], asteptari: [{ id: 10, employee_id: 99, fisier_path: 'x.png' }], fisiere: { 'x.png': PNG_OK } })
    const r = await proceseazaSemnaturiZi(m)
    expect(r.status).toBe(502); expect(m.descarca).not.toHaveBeenCalled()
  })
  it('rând în așteptare decis între cele două citiri (nu mai există) → fără „în așteptare”, 200', async () => {
    const m = mediuF2({ rows: [{ employee_id: 1, are_activa: false, asteptare_id: 10 }], asteptari: [] })
    const r = await proceseazaSemnaturiZi(m)
    expect(r.status).toBe(200); expect(r.corp.semnaturi[1]).toEqual({ activa: null, asteptare: null })
  })
  it('în așteptare ilizibil (corupt / lipsă din Storage) → 502, nu „fără imagine”', async () => {
    const rau = png(300, 100, { crcGresit: true })
    for (const fisiere of [{ 'rau.png': rau }, {}]) {
      const m = mediuF2({ rows: [{ employee_id: 1, are_activa: false, asteptare_id: 10 }], asteptari: [{ id: 10, employee_id: 1, fisier_path: 'rau.png' }], fisiere })
      expect((await proceseazaSemnaturiZi(m)).status).toBe(502)
    }
  })
  it('semnătură declarată ACTIVĂ dar fără rând / fișier lipsă / imagine nerecunoscută → 502 (nu „activa: null”)', async () => {
    const rows = [{ employee_id: 1, are_activa: true, asteptare_id: null }]
    expect((await proceseazaSemnaturiZi(mediuF2({ rows, active: [] }))).status).toBe(502)
    expect((await proceseazaSemnaturiZi(mediuF2({ rows, active: [{ employee_id: 1, fisier_path: 'a.png', id: 1 }], fisiere: {} }))).status).toBe(502)
    expect((await proceseazaSemnaturiZi(mediuF2({ rows, active: [{ employee_id: 1, fisier_path: 'a.png', id: 1 }], fisiere: { 'a.png': new Uint8Array(40) } }))).status).toBe(502)
  })
  it('mai multe rânduri active pe același om: se folosește primul (cel mai nou, citirea vine descrescător)', async () => {
    const m = mediuF2({ rows: [{ employee_id: 1, are_activa: true, asteptare_id: null }], active: [{ employee_id: 1, fisier_path: 'nou.png', id: 9 }, { employee_id: 1, fisier_path: 'vechi.png', id: 2 }], fisiere: { 'nou.png': PNG_OK, 'vechi.png': Uint8Array.of(0xff, 0xd8, 0xff, ...new Uint8Array(30)) } })
    const r = await proceseazaSemnaturiZi(m)
    expect(r.corp.semnaturi[1].activa).toBe(durl(PNG_OK))
  })
  it('eroare la descărcare din Storage → 502 (nu 200 cu imagini lipsă); răspuns RPC cu formă neașteptată → 502', async () => {
    const m = mediuF2({ rows: [{ employee_id: 1, are_activa: true, asteptare_id: null }], active: [{ employee_id: 1, fisier_path: 'a.png', id: 1 }] })
    m.descarca = vi.fn(async () => { throw new Error('storage jos') })
    expect((await proceseazaSemnaturiZi(m)).status).toBe(502)
    const n = mediuF2({ rows: [] }); n.rpcUser = vi.fn(async () => ({ data: { x: 1 }, error: null }))
    expect((await proceseazaSemnaturiZi(n)).status).toBe(502)
    const o = mediuF2({ rows: [{ employee_id: 1, are_activa: true, asteptare_id: null }] }); o.citesteActive = vi.fn(async () => { throw new Error('db') })
    expect((await proceseazaSemnaturiZi(o)).status).toBe(502)
  })
  it('eroare RPC: 42501 → 403; orice altă eroare → 502', async () => {
    const m = mediuF2({ rows: [] }); m.rpcUser = vi.fn(async () => ({ data: null, error: { code: '42501', message: 'x' } }))
    expect((await proceseazaSemnaturiZi(m)).status).toBe(403)
    for (const error of [{ code: '08006', message: 'retea' }, { message: 'fetch failed' }]) {
      m.rpcUser = vi.fn(async () => ({ data: null, error })); expect((await proceseazaSemnaturiZi(m)).status).toBe(502)
    }
  })
  it('esteFisierInexistent: doar 404 precis, nu orice 400', () => {
    expect(esteFisierInexistent({ statusCode: '404', message: 'x' })).toBe(true)
    expect(esteFisierInexistent({ status: 404 })).toBe(true)
    expect(esteFisierInexistent({ message: 'Object not found' })).toBe(true)
    expect(esteFisierInexistent({ status: 400, statusCode: '400', message: 'Bad Request' })).toBe(false)
    expect(esteFisierInexistent({ message: 'bucket not found' })).toBe(false)
    expect(esteFisierInexistent(null)).toBe(false)
  })
  it('adaptoare: {data:null,error:null} / eroare / formă greșită aruncă; doar 404 precis dă null', async () => {
    expect(() => listaSigura({ data: null, error: null })).toThrow()
    expect(() => listaSigura({ data: {}, error: null })).toThrow()
    expect(() => listaSigura({ data: [], error: { message: 'x' } })).toThrow()
    expect(() => listaSigura(undefined)).toThrow()
    expect(listaSigura({ data: [1], error: null })).toEqual([1])
    await expect(fisierSigur({ data: null, error: null })).rejects.toThrow()
    await expect(fisierSigur({ data: {}, error: null })).rejects.toThrow()
    await expect(fisierSigur({ data: null, error: { status: 400, message: 'Bad Request' } })).rejects.toBeTruthy()
    expect(await fisierSigur({ data: null, error: { statusCode: '404', message: 'Object not found' } })).toBeNull()
    expect(await fisierSigur({ data: new Blob([Uint8Array.of(1, 2, 3)]), error: null })).toEqual(Uint8Array.of(1, 2, 3))
  })
  it('prea mulți oameni într-un dosar → 400; dosar fără prezenți → 200 gol fără citiri', async () => {
    const multi = Array.from({ length: 301 }, (_, i) => ({ employee_id: i + 1, are_activa: false, asteptare_id: null }))
    expect((await proceseazaSemnaturiZi(mediuF2({ rows: multi }))).status).toBe(400)
    const m = mediuF2({ rows: [] }); const r = await proceseazaSemnaturiZi(m)
    expect(r).toEqual({ status: 200, corp: { ok: true, semnaturi: {} } }); expect(m.citesteActive).not.toHaveBeenCalled()
  })
})
