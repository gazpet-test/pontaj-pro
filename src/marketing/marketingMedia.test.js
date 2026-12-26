// Logica fișierelor din postarea liberă: tipul real, clipul (cutiile MP4), limitele și urcarea care se poate opri și relua.
import { describe, it, expect } from 'vitest'
import {
  LIMITE, MESAJ_MOV, UrcareOprita, caleMedia, cheieUrcare, citesteUrcare, curataUrcariVechi, formatDurata, inspecteazaMp4,
  textConfirmare, tipReal, urcaReluabil, verificaFisiere,
} from './marketingMedia.js'

// ── clipuri MP4 construite în test (cutii ISO BMFF) ──
const enc = (s) => new TextEncoder().encode(s)
const be32 = (n) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255]
const lipeste = (...p) => { const t = p.reduce((a, x) => a + x.length, 0); const o = new Uint8Array(t); let i = 0; for (const x of p) { o.set(x, i); i += x.length } return o }
const cutie = (tip, ...copii) => { const c = lipeste(...copii); return lipeste(new Uint8Array(be32(8 + c.length)), enc(tip), c) }
const zero = (n) => new Uint8Array(n)
const ftyp = (marca = 'isom') => cutie('ftyp', enc(marca), new Uint8Array(be32(512)), enc('isomavc1mp41'))
const mvhd = (scala, durata) => cutie('mvhd', zero(4), zero(8), new Uint8Array(be32(scala)), new Uint8Array(be32(durata)), zero(80))
const pista = (fel, cod) => cutie('trak', cutie('mdia',
  cutie('hdlr', zero(8), enc(fel), zero(12)),
  cutie('minf', cutie('stbl', cutie('stsd', zero(4), new Uint8Array(be32(1)), cutie(cod, zero(78)))))))
const mp4 = ({ marca = 'isom', video = 'avc1', audio = 'mp4a', scala = 1000, durata = 42000, moovLaFinal = false, mdat = 64 } = {}) => {
  const moov = cutie('moov', mvhd(scala, durata), ...(video ? [pista('vide', video)] : []), ...(audio ? [pista('soun', audio)] : []))
  const date = cutie('mdat', zero(mdat))
  return moovLaFinal ? lipeste(ftyp(marca), date, moov) : lipeste(ftyp(marca), moov, date)
}
const fisier = (bytes, nume, type = '') => new File([bytes], nume, { type, lastModified: 1700000000000 })
const JPG = lipeste(new Uint8Array([0xFF, 0xD8, 0xFF, 0xE0]), zero(60))
const PNG = lipeste(new Uint8Array([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]), zero(60))
const HEIC = lipeste(new Uint8Array(be32(24)), enc('ftypheic'), zero(52))
const WEBP = lipeste(enc('RIFF'), zero(4), enc('WEBPVP8 '), zero(40))
// fișier „mare” fără să alocăm sute de MB: mărimea declarată, conținutul mic
const mare = (bytes, nume, size, type = '') => { const f = fisier(bytes, nume, type); return { name: f.name, type: f.type, lastModified: f.lastModified, size, slice: (a, b) => f.slice(a, b) } }

describe('tipul real și clipul', () => {
  it('recunoaște jpg / png / heic / webp / mov / mp4 după primii octeți, nu după nume', async () => {
    expect(await tipReal(fisier(JPG, 'x.png'))).toBe('jpg')
    expect(await tipReal(fisier(PNG, 'x.jpg'))).toBe('png')
    expect(await tipReal(fisier(HEIC, 'x.jpg'))).toBe('heic')
    expect(await tipReal(fisier(WEBP, 'x.jpg'))).toBe('webp')
    expect(await tipReal(fisier(mp4({ marca: 'qt  ' }), 'x.mp4'))).toBe('mov')
    expect(await tipReal(fisier(mp4(), 'x.mov'))).toBe('mp4')
  })
  it('clip H.264 + AAC: durata din antet (și cu antetul la finalul fișierului)', async () => {
    expect(await inspecteazaMp4(fisier(mp4(), 'a.mp4'))).toMatchObject({ ok: true, durataSec: 42, video: 'h264', audio: 'aac' })
    expect(await inspecteazaMp4(fisier(mp4({ moovLaFinal: true, scala: 600, durata: 39000 }), 'a.mp4'))).toMatchObject({ ok: true, durataSec: 65 })
    expect(await inspecteazaMp4(fisier(mp4({ audio: null }), 'a.mp4'))).toMatchObject({ ok: true, audio: null })
  })
  it('refuzuri clare: mov, HEVC, alt sunet, fără imagine, fără durată, peste 4 ore, fișier tăiat', async () => {
    expect((await inspecteazaMp4(fisier(mp4({ marca: 'qt  ' }), 'a.mp4'))).motiv).toBe(MESAJ_MOV)
    expect((await inspecteazaMp4(fisier(mp4({ video: 'hvc1' }), 'a.mp4'))).motiv).toMatch(/HEVC/)
    expect((await inspecteazaMp4(fisier(mp4({ audio: 'ac-3' }), 'a.mp4'))).motiv).toMatch(/Sunetul/)
    expect((await inspecteazaMp4(fisier(mp4({ video: null }), 'a.mp4'))).motiv).toMatch(/imagine/)
    expect((await inspecteazaMp4(fisier(mp4({ durata: 0 }), 'a.mp4'))).motiv).toMatch(/durata/)
    expect((await inspecteazaMp4(fisier(mp4({ scala: 1, durata: 14401 }), 'a.mp4'))).motiv).toMatch(/4 ore/)
    const intreg = mp4({ moovLaFinal: true })
    expect((await inspecteazaMp4(fisier(intreg.slice(0, intreg.length - 20), 'a.mp4'))).ok).toBe(false)
  })
})

describe('alegerea fișierelor', () => {
  it('poze jpg / png → ok, cu tipul de conținut după octeți', async () => {
    const r = await verificaFisiere([fisier(JPG, 'a.JPG'), fisier(PNG, 'b.png')])
    expect(r.ok).toBe(true); expect(r.tip).toBe('poze')
    expect(r.elemente.map((e) => [e.ext, e.contentType])).toEqual([['jpg', 'image/jpeg'], ['png', 'image/png']])
  })
  it('un clip mp4 → ok cu durata rotunjită', async () => {
    const r = await verificaFisiere([fisier(mp4({ scala: 1000, durata: 12400 }), 'c.mp4', 'video/mp4')])
    expect(r).toMatchObject({ ok: true, tip: 'clip' }); expect(r.elemente[0]).toMatchObject({ ext: 'mp4', contentType: 'video/mp4', durataSec: 12 })
  })
  it('refuzuri cu mesaj pe înțeles: mov, heic, webp, peste 10 poze, poză > 15 MB, clip > 200 MB, poze + clip, două clipuri', async () => {
    expect((await verificaFisiere([fisier(mp4({ marca: 'qt  ' }), 'IMG_1.MOV', 'video/quicktime')])).erori).toEqual([MESAJ_MOV])
    expect((await verificaFisiere([fisier(mp4(), 'IMG_1.mov')])).erori).toEqual([MESAJ_MOV])
    expect((await verificaFisiere([fisier(HEIC, 'IMG_2.jpg')])).erori[0]).toMatch(/HEIC/)
    expect((await verificaFisiere([fisier(WEBP, 'x.webp')])).erori[0]).toMatch(/JPG sau PNG/)
    expect((await verificaFisiere(Array.from({ length: 11 }, (_, i) => fisier(JPG, `p${i}.jpg`)))).erori[0]).toMatch(/cel mult 10/)
    expect((await verificaFisiere([mare(JPG, 'mare.jpg', LIMITE.pozaOcteti + 1)])).erori[0]).toMatch(/15 MB/)
    expect((await verificaFisiere([mare(mp4(), 'lung.mp4', LIMITE.clipOcteti + 1, 'video/mp4')])).erori[0]).toMatch(/200 MB/)
    expect((await verificaFisiere([fisier(JPG, 'a.jpg'), fisier(mp4(), 'c.mp4')])).erori[0]).toMatch(/fie poze, fie un singur clip/)
    expect((await verificaFisiere([fisier(mp4(), 'c.mp4'), fisier(mp4(), 'd.mp4')])).ok).toBe(false)
    expect((await verificaFisiere([])).ok).toBe(false)
  })
  it('limita de 200 MB e exactă (200 MB trec), la fel 15 MB pentru o poză', async () => {
    expect((await verificaFisiere([mare(mp4(), 'c.mp4', LIMITE.clipOcteti, 'video/mp4')])).ok).toBe(true)
    expect((await verificaFisiere([mare(JPG, 'a.jpg', LIMITE.pozaOcteti)])).ok).toBe(true)
  })
})

describe('calea, durata, confirmarea', () => {
  const U = '0f0e0d0c-0b0a-4908-8706-050403020100'
  it('calea în bucket are forma cerută de bază', () => {
    expect(caleMedia(42, 'mp4', U)).toBe(`42/${U}.mp4`)
    for (const [id, ext, u] of [[0, 'jpg', U], [42, 'mov', U], [42, 'jpg', 'x'], ['42', 'jpg', U]]) expect(() => caleMedia(id, ext, u)).toThrow()
  })
  it('durata', () => { expect(formatDurata(5)).toBe('0:05'); expect(formatDurata(65)).toBe('1:05'); expect(formatDurata(3725)).toBe('1:02:05') })
  it('confirmarea spune textul și numărul de poze sau clipul cu durata', () => {
    expect(textConfirmare({ tip: 'libera', titlu: 'Crăciun', clip: '1/x.mp4', clip_durata_sec: 65, poze: [], text_postare: 'Sărbători fericite!' }))
      .toMatch(/„Crăciun”, cu un clip de 1:05\?[\s\S]*Sărbători fericite!/)
    expect(textConfirmare({ tip: 'santier', poze: ['a', 'b', 'c'], text_postare: 'Lucrăm' }, 'Șantier X')).toMatch(/„Șantier X”, cu 3 poze/)
    expect(textConfirmare({ tip: 'libera', titlu: 'T', poze: ['a'], text_postare: 'x' })).toMatch(/cu o poză/)
  })
})

// ── Storage simulat (protocolul de urcare cu reluare) ──
function serverUrcare({ origine = 'https://proiect.supabase.co', locatie } = {}) {
  const urcari = new Map()
  const jurnal = []
  let n = 0
  const raspuns = (status, antete = {}) => new Response(null, { status, headers: antete })
  const fetch = async (url, init = {}) => {
    const u = new URL(url)
    const h = Object.fromEntries(Object.entries(init.headers || {}).map(([k, v]) => [k.toLowerCase(), v]))
    jurnal.push({ metoda: init.method, url: u.toString(), antete: h, redirect: init.redirect })
    if (init.signal?.aborted) throw new DOMException('oprit', 'AbortError')
    if (u.origin !== origine) throw new Error('cerere spre altă origine: ' + u.origin)
    if (h.authorization !== 'Bearer tok') return raspuns(401)
    if (init.method === 'POST' && u.pathname === '/storage/v1/upload/resumable') {
      const meta = Object.fromEntries(h['upload-metadata'].split(',').map((x) => { const [k, v] = x.split(' '); return [k, atob(v)] }))
      const id = `u${++n}`
      urcari.set(id, { meta, total: Number(h['upload-length']), date: new Uint8Array(0) })
      return raspuns(201, { location: locatie || `${origine}/storage/v1/upload/resumable/${id}` })
    }
    const id = u.pathname.split('/').pop()
    const x = urcari.get(id)
    if (!x) return raspuns(404)
    if (init.method === 'HEAD') return raspuns(200, { 'upload-offset': String(x.date.length), 'upload-length': String(x.total) })
    if (init.method === 'PATCH') {
      if (Number(h['upload-offset']) !== x.date.length) return raspuns(409)
      const b = new Uint8Array(await init.body.arrayBuffer())
      x.date = lipeste(x.date, b)
      return raspuns(204, { 'upload-offset': String(x.date.length) })
    }
    return raspuns(405)
  }
  return { fetch, urcari, jurnal }
}
const stocareMemorie = () => {
  const m = new Map()
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k), key: (i) => [...m.keys()][i] ?? null, get length() { return m.size }, m }
}
const identic = (a, b) => a.length === b.length && Buffer.compare(Buffer.from(a.buffer, a.byteOffset, a.length), Buffer.from(b.buffer, b.byteOffset, b.length)) === 0
const continut = (n) => { const b = new Uint8Array(n); for (let i = 0; i < n; i++) b[i] = (i * 7 + 3) & 255; return b }
const CALE = '42/0f0e0d0c-0b0a-4908-8706-050403020100.mp4'
const CALE2 = '42/1f0e0d0c-0b0a-4908-8706-050403020100.mp4'
const baza = (srv, stocare, extra = {}) => ({ baza: 'https://proiect.supabase.co', apikey: 'anon', token: 'tok', bucket: 'marketing-media', contentType: 'video/mp4', stocare, fetch: srv.fetch, ...extra })

describe('urcarea care se poate opri și relua', () => {
  it('urcă în bucăți de 6 MB, cu progres, metadatele corecte; registrul se golește la final', async () => {
    const srv = serverUrcare(); const st = stocareMemorie()
    const date = continut(13 * 1024 * 1024 + 5); const f = fisier(date, 'c.mp4')
    const progres = []
    const cale = await urcaReluabil(baza(srv, st, { fisier: f, cale: CALE, cheie: cheieUrcare(42, f), laProgres: (a, t) => progres.push([a, t]) }))
    expect(cale).toBe(CALE)
    const x = srv.urcari.get('u1')
    expect(x.meta).toEqual({ bucketName: 'marketing-media', objectName: CALE, contentType: 'video/mp4', cacheControl: '3600' })
    expect(identic(x.date, date)).toBe(true)
    expect(srv.jurnal.filter((j) => j.metoda === 'PATCH').length).toBe(3)
    expect(progres.map((p) => p[0])).toEqual([0, 6 * 1024 * 1024, 12 * 1024 * 1024, date.length])
    // urcat, încă neatașat: intrarea rămâne marcată (o șterge ecranul după atașare)
    expect(citesteUrcare(st, cheieUrcare(42, f))).toMatchObject({ cale: CALE, urcat: true })
    expect(srv.jurnal.every((j) => j.redirect === 'error')).toBe(true)
  })
  it('lotul reluat: un fișier deja urcat (neatașat) nu se mai trimite — doar se confirmă poziția', async () => {
    const srv = serverUrcare(); const st = stocareMemorie()
    const f = fisier(continut(1000), 'a.jpg'); const cheie = cheieUrcare(42, f)
    await urcaReluabil(baza(srv, st, { fisier: f, cale: CALE, cheie, contentType: 'image/jpeg' }))
    const n = srv.jurnal.length
    expect(await urcaReluabil(baza(srv, st, { fisier: fisier(continut(1000), 'a.jpg'), cale: CALE2, cheie, contentType: 'image/jpeg' }))).toBe(CALE)
    expect(srv.jurnal.slice(n).map((j) => j.metoda)).toEqual(['HEAD'])
    expect(srv.urcari.size).toBe(1)
  })
  it('adresă străină în registrul local → nicio cerere spre ea (nici HEAD), intrarea se ignoră și urcarea începe curat', async () => {
    for (const strain of ['https://altundeva.test/storage/v1/upload/resumable/x', 'https://proiect.supabase.co/alt/drum', 'https://proiect.supabase.co/storage/v1/upload/resumable/x?u=1', 'nu e adresa']) {
      const srv = serverUrcare(); const st = stocareMemorie()
      const f = fisier(continut(100), 'c.mp4'); const cheie = cheieUrcare(42, f)
      st.setItem(cheie, JSON.stringify({ url: strain, cale: CALE, la: Date.now() }))
      expect(await urcaReluabil(baza(srv, st, { fisier: f, cale: CALE2, cheie }))).toBe(CALE2)
      expect(srv.jurnal.map((j) => [j.metoda, new URL(j.url).pathname.split('/').slice(0, 5).join('/')])[0]).toEqual(['POST', '/storage/v1/upload/resumable'])
      expect(srv.jurnal.every((j) => new URL(j.url).origin === 'https://proiect.supabase.co' && !j.url.includes('/alt/'))).toBe(true)
    }
  })
  it('oprită după prima bucată → UrcareOprita, registrul rămâne; reluată (același fișier) continuă de unde a rămas, pe aceeași cale', async () => {
    const srv = serverUrcare(); const st = stocareMemorie()
    const date = continut(13 * 1024 * 1024); const f = fisier(date, 'c.mp4'); const cheie = cheieUrcare(42, f)
    const ctrl = new AbortController()
    await expect(urcaReluabil(baza(srv, st, { fisier: f, cale: CALE, cheie, semnal: ctrl.signal, laProgres: (a) => { if (a > 0) ctrl.abort() } })))
      .rejects.toBeInstanceOf(UrcareOprita)
    expect(citesteUrcare(st, cheie)).toMatchObject({ cale: CALE })
    expect(srv.urcari.get('u1').date.length).toBe(6 * 1024 * 1024)
    // după reîncărcarea paginii omul alege același fișier: cheia e aceeași, calea nouă propusă se ignoră
    const fDinNou = fisier(date, 'c.mp4')
    const cale = await urcaReluabil(baza(srv, st, { fisier: fDinNou, cale: CALE2, cheie: cheieUrcare(42, fDinNou) }))
    expect(cale).toBe(CALE)
    expect(srv.urcari.size).toBe(1); expect(identic(srv.urcari.get('u1').date, date)).toBe(true)
    const patch = srv.jurnal.filter((j) => j.metoda === 'PATCH').map((j) => Number(j.antete['upload-offset']))
    expect(patch).toEqual([0, 6 * 1024 * 1024, 12 * 1024 * 1024])   // nimic urcat de două ori
    expect(citesteUrcare(st, cheie)).toMatchObject({ cale: CALE, urcat: true })
  })
  it('urcare veche expirată (404 la reluare) → începe din nou, pe calea nouă', async () => {
    const srv = serverUrcare(); const st = stocareMemorie()
    const f = fisier(continut(100), 'c.mp4'); const cheie = cheieUrcare(42, f)
    st.setItem(cheie, JSON.stringify({ url: 'https://proiect.supabase.co/storage/v1/upload/resumable/disparut', cale: CALE, la: Date.now() }))
    expect(await urcaReluabil(baza(srv, st, { fisier: f, cale: CALE2, cheie }))).toBe(CALE2)
    expect(srv.urcari.get('u1').meta.objectName).toBe(CALE2)
  })
  it('poziția mutată de altă cerere (409) → citește poziția și continuă', async () => {
    const srv = serverUrcare(); const st = stocareMemorie()
    const date = continut(7 * 1024 * 1024); const f = fisier(date, 'c.mp4'); const cheie = cheieUrcare(42, f)
    const f0 = srv.fetch
    let prima = true
    srv.fetch = async (url, init) => {
      if (init.method === 'PATCH' && prima) { prima = false; const x = srv.urcari.get('u1'); x.date = date.slice(0, 1024) }   // alt tab a urcat 1 KB
      return f0(url, init)
    }
    await urcaReluabil(baza(srv, st, { fisier: f, cale: CALE, cheie }))
    expect(identic(srv.urcari.get('u1').date, date)).toBe(true)
  })
  it('adresa de urcare pe altă origine → refuz, tokenul nu pleacă acolo', async () => {
    const srv = serverUrcare({ locatie: 'https://altundeva.test/storage/v1/upload/resumable/u1' }); const st = stocareMemorie()
    const f = fisier(continut(100), 'c.mp4')
    await expect(urcaReluabil(baza(srv, st, { fisier: f, cale: CALE, cheie: cheieUrcare(42, f) }))).rejects.toThrow(/neașteptat/)
    expect(srv.jurnal.every((j) => new URL(j.url).origin === 'https://proiect.supabase.co')).toBe(true)
    expect(st.m.size).toBe(0)
  })
  it('refuzuri ale Storage → mesaj pe înțeles (prea mare / fără drept)', async () => {
    for (const [status, re] of [[413, /mai mare/], [403, /Nu ai voie/], [500, /nu a mers \(500\)/]]) {
      const st = stocareMemorie(); const f = fisier(continut(10), 'c.mp4')
      const fetch = async () => new Response('x', { status })
      await expect(urcaReluabil({ ...baza({ fetch }, st), fisier: f, cale: CALE, cheie: cheieUrcare(42, f) })).rejects.toThrow(re)
    }
  })
  it('registrul: intrările mai vechi de 23 h se ignoră și se curăță; cheia ține de postare și de fișier', () => {
    const st = stocareMemorie()
    const f = fisier(continut(10), 'c.mp4')
    expect(cheieUrcare(42, f)).not.toBe(cheieUrcare(43, f))
    st.setItem(cheieUrcare(42, f), JSON.stringify({ url: 'https://p/x', cale: CALE, la: Date.now() - 24 * 3600e3 }))
    st.setItem(cheieUrcare(43, f), JSON.stringify({ url: 'https://p/y', cale: CALE, la: Date.now() }))
    st.setItem('alt_modul', 'x')
    expect(citesteUrcare(st, cheieUrcare(42, f))).toBe(null)
    curataUrcariVechi(st)
    expect([...st.m.keys()].sort()).toEqual([cheieUrcare(43, f), 'alt_modul'].sort())
  })
})
