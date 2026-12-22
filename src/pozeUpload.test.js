// Funcția edge poze-upload (migrarea 20270307c, NEAPLICATĂ; edge NEPUBLICAT): logica din supabase/functions/_shared/pozeUpload.mjs, fără rețea.
// Așteptările vin din brief (rocky_poze_edge_upload: cale construită de server, imagine, mărime maximă, URL scurt, un fișier pe cerere, jurnal,
// comutator oprit implicit) și din forma căilor pe care le acceptă RPC-urile EXISTENTE (probe_teren_poza, portal_observatii_poza_ck), citite
// din migrări (L25: sursă independentă de codul testat).
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { createHash, randomUUID } from 'node:crypto'
import { trateaza, valideazaCerere, caiAsteptate, caleFinala, esteJpeg, dinEroareRpc, esteDuplicat, pozaDinRand, urlCitireValid, esteLipsa,
  BUCKET_INCARCARE, BUCKET_OBSERVATII, DURATA_CITIRE, MARIME_MAXIMA } from '../supabase/functions/_shared/pozeUpload.mjs'

const citeste = rel => readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8').replace(/\r/g, '')
const P = '0f4c2a8e-1b2c-4d3e-8f90-123456789abc'
const N = 200
const CHEIE = 'abcdef11-2222-4333-8444-555555555555'
// un JPEG minimal STRUCTURAL valid de n octeți: SOI, APP0 (JFIF), DQT, SOF0 (16x16, 3 componente), DHT, SOS, date de scanare, EOI
function jpeg(n = 200, { h = 16, w = 16 } = {}) {
  const seg = (m, corp) => [0xff, m, (corp.length + 2) >> 8, (corp.length + 2) & 0xff, ...corp]
  const antet = [0xff, 0xd8, ...seg(0xe0, [0x4a, 0x46, 0x49, 0x46, 0, 1, 1, 0, 0, 1, 0, 1, 0, 0]), ...seg(0xdb, [0, ...new Array(64).fill(1)]),
    ...seg(0xc0, [8, h >> 8, h & 0xff, w >> 8, w & 0xff, 3, 1, 0x22, 0, 2, 0x11, 0, 3, 0x11, 0]), ...seg(0xc4, [0, ...new Array(16).fill(0), 0]),
    ...seg(0xda, [3, 1, 0, 2, 0x11, 3, 0x11, 0, 63, 0])]
  if (n < antet.length + 3) throw new Error('jpeg prea mic')
  const b = new Uint8Array(n); b.set(antet); b.fill(0x55, antet.length, n - 2); b[n - 2] = 0xff; b[n - 1] = 0xd9
  return b
}
const sha = b => createHash('sha256').update(b).digest('hex')
const ENV = { POZE_UPLOAD_ACTIV: 'da', POZE_UPLOAD_ORIGINE: 'https://app.test', SUPABASE_URL: 'https://proiect.supabase.test' }

// dependențe false: înregistrează ordinea apelurilor (L02: ștergerea doar după încheierea scrisă)
function dep({ user = {}, srv = {}, storage = {}, randuri = null } = {}) {
  const jurnal = []
  const caUtilizator = auth => ({
    rpc: async (n, a) => { jurnal.push(['user.rpc', n, a, auth]); const r = user[n]; return typeof r === 'function' ? r(a) : (r ?? { data: null, error: { code: 'PGRST202' } }) },
    // citirea rândului ca utilizatorul: `randuri` = funcție id -> răspuns (RLS simulat de test); lipsă = nimic văzut
    citesteObservatie: async id => { jurnal.push(['user.citeste', id, auth]); return randuri ? randuri(id) : { data: null, error: null } },
  })
  const server = {
    rpc: async (n, a) => { jurnal.push(['srv.rpc', n, a]); const r = srv[n]; return typeof r === 'function' ? r(a) : (r ?? { data: null, error: { code: 'PGRST202' } }) },
    semneaza: async (b, c) => { jurnal.push(['semneaza', b, c]); return storage.semneaza ? storage.semneaza(b, c) : { data: { token: 'tok-1', signedUrl: 'x' }, error: null } },
    descarca: async (b, c) => { jurnal.push(['descarca', b, c]); return storage.descarca ? storage.descarca(b, c) : { data: jpeg(), error: null } },
    urca: async (b, c, o) => { jurnal.push(['urca', b, c, o.length]); return storage.urca ? storage.urca(b, c, o) : { error: null } },
    sterge: async (b, c) => { jurnal.push(['sterge', b, c]); return storage.sterge ? storage.sterge(b, c) : { error: null } },
    // forma reală a storage-js createSignedUrl: `${SUPABASE_URL}/storage/v1/object/sign/<bucket>/<cale>?token=...`
    semneazaCitire: async (b, c, s) => { jurnal.push(['semneazaCitire', b, c, s]); return storage.semneazaCitire ? storage.semneazaCitire(b, c, s)
      : { data: { signedUrl: `${ENV.SUPABASE_URL}/storage/v1/object/sign/${b}/${c}?token=tok-citire` }, error: null } },
  }
  return { deps: { env: k => ENV[k], caUtilizator, server }, jurnal }
}
const cerereHttp = (corp, { auth = 'Bearer eyJ.x.y', metoda = 'POST', origin = 'https://app.test', text } = {}) => new Request('https://f.test/functions/v1/poze-upload', {
  method: metoda, headers: { ...(auth ? { authorization: auth } : {}), origin, 'content-type': 'application/json' },
  ...(metoda === 'POST' ? { body: text ?? JSON.stringify(corp) } : {}) })
const ruleaza = async (corp, d, o) => { const r = await trateaza(cerereHttp(corp, o), d.deps); return { status: r.status, corp: r.status === 204 ? null : await r.json(), antete: r.headers } }
const emis = (calc = 91) => ({ data: { stare: 'emis', poza_id: P, bucket_incarcare: 'poze-incarcare', cale_incarcare: `probe/${calc}/${P}.jpg`, marime: N, expira_la: '2026-12-20T10:10:00+00:00' }, error: null })
const deVerificat = (o = {}) => ({ data: { stare: 'de_verificat', poza_id: P, bucket_incarcare: 'poze-incarcare', cale_incarcare: `probe/91/${P}.jpg`, bucket: 'probe-citiri', cale: `teren/91/${P}.jpg`, marime: N, ...o }, error: null })
const RESPINS = a => ({ data: { stare: 'respins', motiv: a.p_motiv, poza_id: P, bucket: 'probe-citiri', cale: `teren/91/${P}.jpg`, repetat: false }, error: null })
const confirmat = { data: { stare: 'confirmat', poza_id: P, bucket: 'probe-citiri', cale: `teren/91/${P}.jpg`, repetat: false }, error: null }

describe('cererea: doar formele exacte, nicio cale / bucket de la client', () => {
  it('formele acceptate', () => {
    expect(valideazaCerere({ actiune: 'cere', tip: 'probe', calc_id: 91, cheie: CHEIE, marime: 10 })).toEqual({ actiune: 'cere', tip: 'probe', calc_id: 91, cheie: CHEIE, marime: 10 })
    expect(valideazaCerere({ actiune: 'cere', tip: 'observatie', cheie: CHEIE, marime: MARIME_MAXIMA })).toEqual({ actiune: 'cere', tip: 'observatie', calc_id: null, cheie: CHEIE, marime: MARIME_MAXIMA })
    expect(valideazaCerere({ actiune: 'confirma', cheie: CHEIE })).toEqual({ actiune: 'confirma', cheie: CHEIE })
  })
  it('refuzuri: chei în plus (cale, bucket, tip MIME), cheie / id / mărime invalide, tip necunoscut', () => {
    const baza = { actiune: 'cere', tip: 'probe', calc_id: 91, cheie: CHEIE, marime: 10 }
    for (const x of [{ ...baza, cale: 'teren/91/x.jpg' }, { ...baza, bucket: 'probe-citiri' }, { ...baza, mime: 'image/png' }, { ...baza, cheie: 'x' },
      { ...baza, cheie: CHEIE.toUpperCase() }, { ...baza, calc_id: '91' }, { ...baza, calc_id: 0 }, { ...baza, calc_id: 1.5 }, { ...baza, marime: 0 },
      { ...baza, marime: MARIME_MAXIMA + 1 }, { ...baza, marime: '10' }, { ...baza, tip: 'alt' }, { actiune: 'cere', tip: 'observatie', calc_id: 91, cheie: CHEIE, marime: 10 },
      { actiune: 'confirma', cheie: CHEIE, cale: 'x' }, { actiune: 'sterge', cheie: CHEIE }, null, [], 'x']) expect(valideazaCerere(x)).toBe(null)
  })
})

describe('căile întoarse de BD, reverificate înainte de orice operație service_role', () => {
  it('așteptare + finală: aceeași poză, entitatea cererii, bucket-ul tipului', () => {
    expect(caiAsteptate({ poza_id: P, cale_incarcare: `probe/91/${P}.jpg` }, { tip: 'probe', calc_id: 91 })?.cale_incarcare).toBe(`probe/91/${P}.jpg`)
    expect(caiAsteptate({ poza_id: P, cale_incarcare: `probe/92/${P}.jpg` }, { tip: 'probe', calc_id: 91 })).toBe(null)
    expect(caiAsteptate({ poza_id: P, cale_incarcare: `observatii/520/${P}.jpg` }, { tip: 'probe', calc_id: 91 })).toBe(null)
    expect(caiAsteptate({ poza_id: P, cale_incarcare: `probe/91/${randomUUID()}.jpg` }, null)).toBe(null)
    for (const c of [`probe/91/../${P}.jpg`, `probe/091/${P}.jpg`, `/probe/91/${P}.jpg`, `probe/91/${P}.png`, `probe/91/${P}.jpg/x`]) expect(caiAsteptate({ poza_id: P, cale_incarcare: c }, null)).toBe(null)
    expect(caiAsteptate({ poza_id: P, cale_incarcare: `probe/91/${P}.jpg`, bucket: 'probe-citiri', cale: `teren/91/${P}.jpg` }, null)?.cale).toBe(`teren/91/${P}.jpg`)
    expect(caiAsteptate({ poza_id: P, cale_incarcare: `probe/91/${P}.jpg`, bucket: 'portal-observatii', cale: `teren/91/${P}.jpg` }, null)).toBe(null)
    expect(caiAsteptate({ poza_id: P, cale_incarcare: `probe/91/${P}.jpg`, bucket: 'probe-citiri', cale: `teren/92/${P}.jpg` }, null)).toBe(null)
    expect(caiAsteptate({ poza_id: P, cale_incarcare: `observatii/520/${P}.jpg`, bucket: 'portal-observatii', cale: `observatii/520/${P}.jpg` }, null)?.tip).toBe('observatie')
    expect(caleFinala({ poza_id: P, bucket: 'probe-citiri', cale: `teren/91/${P}.jpg` }, { tip: 'probe', calc_id: 91 })?.cale).toBe(`teren/91/${P}.jpg`)
    expect(caleFinala({ poza_id: P, bucket: 'probe-citiri', cale: `teren/91/${P}.jpg` }, { tip: 'observatie' })).toBe(null)
  })
  it('forma = cea acceptată de RPC-urile EXISTENTE (probe_teren_poza din 20261114a, CHECK-ul observației din 20270305a) și de CHECK-ul jurnalului', () => {
    const m1114 = citeste('supabase/migrations/20261114a_probe_teren.sql')
    expect(m1114).toContain("IF p_path !~ ('^teren/' || p_calc_id || '/[^/]+$')")
    expect(new RegExp('^teren/' + 91 + '/[^/]+$').test(`teren/91/${P}.jpg`)).toBe(true)
    const m0305 = citeste('supabase/migrations/20270305a_portal_f1a_concediu_observatii.sql')
    const ck = m0305.match(/poza_path ~ \('\^observatii\/' \|\| employee_id::text \|\| '(\/\[0-9a-f\]\{8\}-[^']+)'\)/)
    expect(ck).toBeTruthy()
    expect(new RegExp('^observatii/' + 520 + ck[1].replace('[.]', '[.]')).test(`observatii/520/${P}.jpg`)).toBe(true)
    expect(m0305).toContain("v_path := CASE WHEN p_poza IS NOT NULL THEN 'observatii/' || v_emp::text || '/' || p_poza::text || '.jpg' END;")
    const mig = citeste('supabase/migrations/20270307c_poze_upload.sql')
    expect(mig).toContain("AND cale_final = 'teren/' || calc_id::text || '/' || poza_id::text || '.jpg'")
    expect(mig).toContain("AND cale_incarcare = 'probe/' || calc_id::text || '/' || poza_id::text || '.jpg')")
    expect(mig).toContain("AND cale_final = 'observatii/' || employee_id::text || '/' || poza_id::text || '.jpg'")
  })
})

describe('JPEG, erori, duplicat', () => {
  it('semnătura JPEG la început și la sfârșit', () => {
    expect(esteJpeg(jpeg())).toBe(true)
    const t = jpeg(); t[t.length - 1] = 0; expect(esteJpeg(t)).toBe(false)
    const p = jpeg(); p[0] = 0x89; expect(esteJpeg(p)).toBe(false)
    expect(esteJpeg(new Uint8Array([0xff, 0xd8, 0xff]))).toBe(false)
  })
  it('(Jakarinos r1 P2) structura JPEG: markerii de capăt singuri NU ajung', () => {
    expect(esteJpeg(new Uint8Array([0xff, 0xd8, 0xff, 0xd9]))).toBe(false)                         // cazul din review: 4 octeți
    const doarCapete = new Uint8Array(200); doarCapete.fill(7); doarCapete.set([0xff, 0xd8, 0xff, 0xe0, 0, 4, 0, 0], 0); doarCapete[198] = 0xff; doarCapete[199] = 0xd9
    expect(esteJpeg(doarCapete)).toBe(false)                                                       // segment APP0, apoi gunoi: fără SOF / SOS
    const mod = (f, ...a) => { const b = jpeg(200, ...a); f(b); return esteJpeg(b) }
    const sof = b => { for (let i = 2; i < b.length - 1; i++) if (b[i] === 0xff && b[i + 1] === 0xc0) return i; return -1 }
    const sos = b => { for (let i = 2; i < b.length - 1; i++) if (b[i] === 0xff && b[i + 1] === 0xda) return i; return -1 }
    expect(esteJpeg(jpeg())).toBe(true)
    expect(esteJpeg(jpeg(200, { h: 0 }))).toBe(false)                                               // înălțime 0
    expect(esteJpeg(jpeg(200, { w: 13000 }))).toBe(false)                                           // peste latura maximă
    expect(mod(b => { b[sof(b) + 4] = 9 })).toBe(false)                                             // precizie 9
    expect(mod(b => { b[sof(b) + 1] = 0xc3 })).toBe(false)                                          // cadru fără pierderi
    expect(mod(b => { b[sof(b) + 9] = 5 })).toBe(false)                                             // 5 componente
    expect(mod(b => { b[sof(b) + 1] = 0xe1 })).toBe(false)                                          // SOS fără cadru înainte
    expect(mod(b => { b[sof(b) + 2] = 0x7f })).toBe(false)                                          // lungime în afara fișierului
    expect(mod(b => { b[sos(b) + 4] = 0 })).toBe(false)                                             // SOS cu 0 componente
    const scurt = jpeg(144 + 3); expect(esteJpeg(scurt)).toBe(true)                                // 1 octet de date de scanare
    const fara = jpeg(144 + 3).slice(0, 144 + 2); fara[fara.length - 2] = 0xff; fara[fara.length - 1] = 0xd9
    expect(esteJpeg(fara)).toBe(false)                                                             // fără date de scanare
  })
  it('erorile RPC -> HTTP (fără drept ≠ invalid ≠ inexistent ≠ conflict ≠ neîncărcat ≠ neactivat ≠ eroare)', () => {
    expect(dinEroareRpc({ code: '42501', message: 'PORTAL_ACCESS_DENIED' }).status).toBe(403)
    expect(dinEroareRpc({ code: 'PT400', message: 'POZE_CERERE_INVALIDA' }).corp.eroare).toBe('POZE_CERERE_INVALIDA')
    expect(dinEroareRpc({ code: 'PT409', message: 'POZE_RESPINSA', details: 'expirat' }).corp).toEqual({ ok: false, eroare: 'POZE_RESPINSA', motiv: 'expirat' })
    expect(dinEroareRpc({ code: 'PT412', message: 'POZE_NEINCARCATA' }).corp.necunoscut).toBe(true)
    expect(dinEroareRpc({ code: 'PT413', message: 'POZE_MARIME' }).status).toBe(413)
    expect(dinEroareRpc({ code: 'PT429', message: 'POZE_LIMITA' }).status).toBe(429)
    expect(dinEroareRpc({ code: 'PGRST202' }).status).toBe(503)
    expect(dinEroareRpc({ code: 'XX000', message: 'secret connection string' }).corp).toEqual({ ok: false, eroare: 'POZE_EROARE', necunoscut: true })
    expect(dinEroareRpc({ code: 'PT409', message: 'detaliu brut cu date' }).corp.eroare).toBe('POZE_CONFLICT')
  })
  it('duplicatul storage-js', () => {
    expect(esteDuplicat({ statusCode: '409' })).toBe(true)
    expect(esteDuplicat({ error: 'Duplicate' })).toBe(true)
    expect(esteDuplicat({ message: 'The resource already exists' })).toBe(true)
    expect(esteDuplicat({ statusCode: '500' })).toBe(false)
    expect(esteDuplicat(null)).toBe(false)
  })
})

describe('handler: comutator, sesiune, CORS', () => {
  it('comutatorul oprit (implicit) = 503 pentru orice cerere, nimic chemat', async () => {
    for (const v of [undefined, '', 'nu', 'DA', 'true']) {
      const d = dep()
      d.deps.env = k => (k === 'POZE_UPLOAD_ACTIV' ? v : ENV[k])
      const r = await ruleaza({ actiune: 'cere', tip: 'probe', calc_id: 91, cheie: CHEIE, marime: N }, d)
      expect(r.status).toBe(503)
      expect(d.jurnal).toEqual([])
    }
  })
  it('fără Bearer = 401; corp prea mare / JSON invalid / formă greșită = 400; metodă = 405; nimic chemat', async () => {
    const d = dep()
    expect((await ruleaza({ actiune: 'confirma', cheie: CHEIE }, d, { auth: null })).status).toBe(401)
    expect((await ruleaza({ actiune: 'confirma', cheie: CHEIE }, d, { auth: 'Basic x' })).status).toBe(401)
    expect((await ruleaza(null, d, { text: '{' })).status).toBe(400)
    expect((await ruleaza(null, d, { text: JSON.stringify({ actiune: 'confirma', cheie: CHEIE, x: 'a'.repeat(3000) }) })).status).toBe(400)
    expect((await ruleaza({ actiune: 'cere', tip: 'probe', calc_id: 91, cheie: CHEIE, marime: N, cale: 'teren/91/a.jpg' }, d)).status).toBe(400)
    expect((await trateaza(cerereHttp(null, { metoda: 'GET' }), d.deps)).status).toBe(405)
    expect(d.jurnal).toEqual([])
  })
  it('CORS doar pentru originea configurată', async () => {
    const d = dep()
    const ok = await trateaza(cerereHttp(null, { metoda: 'OPTIONS' }), d.deps)
    expect(ok.status).toBe(204)
    expect(ok.headers.get('access-control-allow-origin')).toBe('https://app.test')
    const alt = await trateaza(cerereHttp(null, { metoda: 'OPTIONS', origin: 'https://rau.test' }), d.deps)
    expect(alt.headers.get('access-control-allow-origin')).toBe(null)
  })
})

describe('handler: cere', () => {
  it('RPC-ul ca UTILIZATORUL (JWT-ul cererii), apoi URL semnat DOAR pe calea de așteptare a BD; răspunsul fără URL complet', async () => {
    const d = dep({ user: { fn_poze_upload_cere: emis() } })
    const r = await ruleaza({ actiune: 'cere', tip: 'probe', calc_id: 91, cheie: CHEIE, marime: N }, d)
    expect(r.status).toBe(200)
    expect(r.corp).toEqual({ ok: true, stare: 'emis', poza_id: P, bucket: 'poze-incarcare', cale: `probe/91/${P}.jpg`, token: 'tok-1', expira_la: '2026-12-20T10:10:00+00:00' })
    expect(d.jurnal).toEqual([['user.rpc', 'fn_poze_upload_cere', { p_tip: 'probe', p_calc_id: 91, p_cheie: CHEIE, p_marime: N }, 'Bearer eyJ.x.y'],
      ['semneaza', BUCKET_INCARCARE, `probe/91/${P}.jpg`]])
  })
  it('observația: p_calc_id = NULL; fișa o alege BD-ul', async () => {
    const d = dep({ user: { fn_poze_upload_cere: { data: { ...emis().data, cale_incarcare: `observatii/520/${P}.jpg` }, error: null } } })
    const r = await ruleaza({ actiune: 'cere', tip: 'observatie', cheie: CHEIE, marime: N }, d)
    expect(r.status).toBe(200)
    expect(d.jurnal[0][2]).toEqual({ p_tip: 'observatie', p_calc_id: null, p_cheie: CHEIE, p_marime: N })
    expect(d.jurnal[1]).toEqual(['semneaza', BUCKET_INCARCARE, `observatii/520/${P}.jpg`])
  })
  it('refuzul BD (fără drept / limită / cheie folosită) = 4xx și NICIO semnare', async () => {
    for (const [e, st] of [[{ code: '42501', message: 'POZE_ACCES_REFUZAT' }, 403], [{ code: 'PT429', message: 'POZE_LIMITA' }, 429],
      [{ code: 'PT409', message: 'POZE_CHEIE_FOLOSITA' }, 409], [{ code: 'PT404', message: 'POZE_TINTA' }, 404], [{ code: 'PT409', message: 'POZE_EXPIRATA' }, 409]]) {
      const d = dep({ user: { fn_poze_upload_cere: { data: null, error: e } } })
      const r = await ruleaza({ actiune: 'cere', tip: 'probe', calc_id: 91, cheie: CHEIE, marime: N }, d)
      expect(r.status).toBe(st)
      expect(d.jurnal.map(x => x[0])).toEqual(['user.rpc'])
    }
  })
  it('cale cu altă probă / altă poză / alt bucket / altă mărime de la BD = necunoscut, NICIO semnare', async () => {
    for (const x of [{ cale_incarcare: `probe/92/${P}.jpg` }, { cale_incarcare: `probe/91/${randomUUID()}.jpg` }, { bucket_incarcare: 'probe-citiri' }, { marime: 65 }, { stare: 'altceva' }]) {
      const d = dep({ user: { fn_poze_upload_cere: { data: { ...emis().data, ...x }, error: null } } })
      const r = await ruleaza({ actiune: 'cere', tip: 'probe', calc_id: 91, cheie: CHEIE, marime: N }, d)
      expect(r.status).toBe(500)
      expect(r.corp.necunoscut).toBe(true)
      expect(d.jurnal.map(y => y[0])).toEqual(['user.rpc'])
    }
  })
  it('semnarea eșuată / rețea la RPC = necunoscut (se reia cu aceeași cheie)', async () => {
    const d = dep({ user: { fn_poze_upload_cere: emis() }, storage: { semneaza: () => ({ data: null, error: { message: 'x' } }) } })
    expect((await ruleaza({ actiune: 'cere', tip: 'probe', calc_id: 91, cheie: CHEIE, marime: N }, d)).corp).toEqual({ ok: false, eroare: 'POZE_EROARE', necunoscut: true })
    const d2 = dep({ user: { fn_poze_upload_cere: () => { throw new Error('fetch failed') } } })
    expect((await ruleaza({ actiune: 'cere', tip: 'probe', calc_id: 91, cheie: CHEIE, marime: N }, d2)).corp.necunoscut).toBe(true)
  })
  it('(Jakarinos r1 P1) poza acestei chei deja urcată (răspuns pierdut) = „incarcat”, FĂRĂ URL nou; formă greșită = necunoscut', async () => {
    const inc = x => ({ data: { stare: 'incarcat', poza_id: P, bucket_incarcare: 'poze-incarcare', cale_incarcare: `probe/91/${P}.jpg`, ...x }, error: null })
    const d = dep({ user: { fn_poze_upload_cere: inc() } })
    const r = await ruleaza({ actiune: 'cere', tip: 'probe', calc_id: 91, cheie: CHEIE, marime: N }, d)
    expect(r.corp).toEqual({ ok: true, stare: 'incarcat', poza_id: P })
    expect(d.jurnal.map(x => x[0])).toEqual(['user.rpc'])
    for (const x of [{ cale_incarcare: `probe/92/${P}.jpg` }, { bucket_incarcare: 'probe-citiri' }, { poza_id: 'x' }]) {
      const d2 = dep({ user: { fn_poze_upload_cere: inc(x) } })
      expect((await ruleaza({ actiune: 'cere', tip: 'probe', calc_id: 91, cheie: CHEIE, marime: N }, d2)).corp.necunoscut).toBe(true)
    }
  })
  it('cererea deja confirmată (reluare) = calea finală, fără semnare', async () => {
    const d = dep({ user: { fn_poze_upload_cere: confirmat } })
    const r = await ruleaza({ actiune: 'cere', tip: 'probe', calc_id: 91, cheie: CHEIE, marime: N }, d)
    expect(r.corp).toEqual({ ok: true, stare: 'confirmat', poza_id: P, cale: `teren/91/${P}.jpg` })
    expect(d.jurnal.map(x => x[0])).toEqual(['user.rpc'])
  })
})

describe('handler: confirma', () => {
  const corp = { actiune: 'confirma', cheie: CHEIE }
  it('verificare (utilizator) -> octeți -> copia finală -> încheiere (service_role, cu SHA-256) -> ștergerea așteptării DUPĂ încheiere', async () => {
    const b = jpeg()
    const d = dep({ user: { fn_poze_upload_verifica: deVerificat() }, srv: { fn_poze_upload_incheie: confirmat }, storage: { descarca: () => ({ data: b, error: null }) } })
    const r = await ruleaza(corp, d)
    expect(r.status).toBe(200)
    expect(r.corp).toEqual({ ok: true, stare: 'confirmat', poza_id: P, cale: `teren/91/${P}.jpg` })
    expect(d.jurnal).toEqual([['user.rpc', 'fn_poze_upload_verifica', { p_cheie: CHEIE }, 'Bearer eyJ.x.y'], ['descarca', BUCKET_INCARCARE, `probe/91/${P}.jpg`],
      ['urca', 'probe-citiri', `teren/91/${P}.jpg`, N], ['srv.rpc', 'fn_poze_upload_incheie', { p_cheie: CHEIE, p_rezultat: 'confirmat', p_motiv: null, p_sha256: sha(b) }],
      ['sterge', BUCKET_INCARCARE, `probe/91/${P}.jpg`]])
  })
  it('nu e JPEG -> respins „continut” (încheiere ÎNTÂI, apoi ștergere), nimic pe calea finală', async () => {
    const b = jpeg(); b[0] = 0x89
    const d = dep({ user: { fn_poze_upload_verifica: deVerificat() }, srv: { fn_poze_upload_incheie: RESPINS }, storage: { descarca: () => ({ data: b, error: null }) } })
    const r = await ruleaza(corp, d)
    expect(r.status).toBe(422)
    expect(r.corp).toEqual({ ok: false, eroare: 'POZE_RESPINSA', motiv: 'continut' })
    expect(d.jurnal.map(x => x[0] + ':' + (x[1] || ''))).toEqual(['user.rpc:fn_poze_upload_verifica', 'descarca:poze-incarcare', 'srv.rpc:fn_poze_upload_incheie', 'sterge:poze-incarcare'])
    expect(d.jurnal[2][2]).toEqual({ p_cheie: CHEIE, p_rezultat: 'respins', p_motiv: 'continut', p_sha256: null })
  })
  it('lungimea citită ≠ mărimea deja confirmată de BD = citire ambiguă -> necunoscut (NU respingere), nimic scris / șters', async () => {
    const d = dep({ user: { fn_poze_upload_verifica: deVerificat() }, srv: { fn_poze_upload_incheie: { data: {}, error: null } }, storage: { descarca: () => ({ data: jpeg(N + 1), error: null }) } })
    const r = await ruleaza(corp, d)
    expect(r.corp).toEqual({ ok: false, eroare: 'POZE_EROARE', necunoscut: true })
    expect(d.jurnal.some(x => ['urca', 'srv.rpc', 'sterge'].includes(x[0]))).toBe(false)
  })
  it('BD spune de_respins (expirat / mărime / tip) -> încheiere + ștergere, fără citire de octeți', async () => {
    for (const motiv of ['expirat', 'marime', 'tip']) {
      const d = dep({ user: { fn_poze_upload_verifica: { data: { stare: 'de_respins', motiv, poza_id: P, bucket_incarcare: 'poze-incarcare', cale_incarcare: `probe/91/${P}.jpg` }, error: null } },
        srv: { fn_poze_upload_incheie: RESPINS } })
      const r = await ruleaza(corp, d)
      expect(r.corp).toEqual({ ok: false, eroare: 'POZE_RESPINSA', motiv })
      expect(d.jurnal.map(x => x[0])).toEqual(['user.rpc', 'srv.rpc', 'sterge'])
    }
  })
  it('(Jakarinos r1 P2) încheierea respingerii fără răspuns complet (gol / altă poză / alt motiv / altă stare) = necunoscut, NIMIC șters', async () => {
    for (const raspuns of [{ data: null, error: null }, { data: {}, error: null }, { data: { stare: 'respins', motiv: 'continut', poza_id: 'abcdef11-2222-4333-8444-000000000000' }, error: null },
      { data: { stare: 'respins', motiv: 'tip', poza_id: P }, error: null }, { data: { stare: 'confirmat', motiv: 'continut', poza_id: P }, error: null }]) {
      const b = jpeg(); b[0] = 0
      const d = dep({ user: { fn_poze_upload_verifica: deVerificat() }, srv: { fn_poze_upload_incheie: raspuns }, storage: { descarca: () => ({ data: b, error: null }) } })
      const r = await ruleaza(corp, d)
      expect(r.corp.necunoscut).toBe(true)
      expect(d.jurnal.some(x => x[0] === 'sterge')).toBe(false)
    }
  })
  it('(Jakarinos r1 P1) POZE_STARE la încheiere = necunoscut (aceeași cheie), nu refuz', async () => {
    const d = dep({ user: { fn_poze_upload_verifica: deVerificat() }, srv: { fn_poze_upload_incheie: { data: null, error: { code: 'PT409', message: 'POZE_STARE' } } } })
    const r = await ruleaza(corp, d)
    expect(r.status).toBe(409)
    expect(r.corp).toEqual({ ok: false, eroare: 'POZE_STARE', necunoscut: true })
    expect(d.jurnal.some(x => x[0] === 'sterge')).toBe(false)
  })
  it('încheierea eșuată / necunoscută: obiectul de așteptare NU se șterge (L02 / L05)', async () => {
    for (const inc of [{ data: null, error: { code: 'PT412', message: 'POZE_FINAL_LIPSA' } }, () => { throw new Error('retea') }, { data: { stare: 'confirmat', poza_id: P, cale: 'teren/92/x.jpg' }, error: null }]) {
      const d = dep({ user: { fn_poze_upload_verifica: deVerificat() }, srv: { fn_poze_upload_incheie: inc } })
      const r = await ruleaza(corp, d)
      expect(r.corp.necunoscut).toBe(true)
      expect(d.jurnal.some(x => x[0] === 'sterge')).toBe(false)
    }
    // respingerea cu încheierea eșuată: nici aici ștergere
    const b = jpeg(); b[0] = 0
    const d = dep({ user: { fn_poze_upload_verifica: deVerificat() }, srv: { fn_poze_upload_incheie: () => { throw new Error('retea') } }, storage: { descarca: () => ({ data: b, error: null }) } })
    expect((await ruleaza(corp, d)).corp.necunoscut).toBe(true)
    expect(d.jurnal.some(x => x[0] === 'sterge')).toBe(false)
  })
  it('calea finală ocupată: acceptată doar cu ACEIAȘI octeți; altfel 409 și nicio încheiere', async () => {
    const b = jpeg()
    const d = dep({ user: { fn_poze_upload_verifica: deVerificat() }, srv: { fn_poze_upload_incheie: confirmat },
      storage: { descarca: () => ({ data: b, error: null }), urca: () => ({ error: null, exista: true }) } })
    expect((await ruleaza(corp, d)).status).toBe(200)
    let n = 0
    const d2 = dep({ user: { fn_poze_upload_verifica: deVerificat() }, srv: { fn_poze_upload_incheie: confirmat },
      storage: { descarca: () => ({ data: n++ === 0 ? b : jpeg(N).map((x, i) => (i === 10 ? 9 : x)), error: null }), urca: () => ({ error: null, exista: true }) } })
    const r = await ruleaza(corp, d2)
    expect(r.status).toBe(409)
    expect(r.corp.eroare).toBe('POZE_FINAL_DIFERIT')
    expect(d2.jurnal.some(x => x[0] === 'srv.rpc')).toBe(false)
  })
  it('urcarea / citirea eșuată = necunoscut, fără încheiere și fără ștergere', async () => {
    for (const storage of [{ urca: () => ({ error: { message: 'x' } }) }, { descarca: () => ({ data: null, error: { message: 'x' } }) }]) {
      const d = dep({ user: { fn_poze_upload_verifica: deVerificat() }, srv: { fn_poze_upload_incheie: confirmat }, storage })
      const r = await ruleaza(corp, d)
      expect(r.corp.necunoscut).toBe(true)
      expect(d.jurnal.some(x => x[0] === 'srv.rpc' || x[0] === 'sterge')).toBe(false)
    }
  })
  it('BD: poza încă neajunsă = 412 necunoscut; fără drept = 403; nimic din Storage atins', async () => {
    for (const [e, st] of [[{ code: 'PT412', message: 'POZE_NEINCARCATA' }, 412], [{ code: '42501', message: 'POZE_ACCES_REFUZAT' }, 403], [{ code: 'PT404', message: 'POZE_NEGASITA' }, 404]]) {
      const d = dep({ user: { fn_poze_upload_verifica: { data: null, error: e } } })
      const r = await ruleaza(corp, d)
      expect(r.status).toBe(st)
      expect(d.jurnal.map(x => x[0])).toEqual(['user.rpc'])
    }
  })
  it('răspuns BD cu căi incoerente (altă probă în calea finală / alt bucket) = necunoscut, nimic atins', async () => {
    for (const x of [{ cale: `teren/92/${P}.jpg` }, { bucket: 'portal-observatii' }, { bucket_incarcare: 'probe-citiri' }, { marime: 0 }]) {
      const d = dep({ user: { fn_poze_upload_verifica: deVerificat(x) } })
      expect((await ruleaza(corp, d)).corp.necunoscut).toBe(true)
      expect(d.jurnal.map(y => y[0])).toEqual(['user.rpc'])
    }
  })
  it('deja confirmată (reluare) = calea finală, nimic atins', async () => {
    const d = dep({ user: { fn_poze_upload_verifica: confirmat } })
    expect((await ruleaza(corp, d)).corp).toEqual({ ok: true, stare: 'confirmat', poza_id: P, cale: `teren/91/${P}.jpg` })
    expect(d.jurnal.map(y => y[0])).toEqual(['user.rpc'])
  })
})

// ── vezi_observatie (HR -> Observații, „Vezi poza”, 22.12.2026) ──
// Așteptările vin din migrări (L25): predicatul HR (20270304a: owner SAU 'hr' editor / admin), politica SELECT a tabelului pe același predicat și
// CHECK-ul căii pozei (20270305a: observatii/<fișa rândului>/<uuid>.jpg). „Owner” și „HR” sunt două cazuri ale ACELUIAȘI predicat din BD:
// edge-ul nu le deosebește (doar `true` de la fn_concediu_este_hr trece), deci testul pe handler = predicatul true / false / eroare.
describe('vezi_observatie: citire controlată (rolul HR din BD, rândul prin RLS, URL de descărcare doar pe calea rândului)', () => {
  const ID = 1, EMP = 121
  const CALE = `observatii/${EMP}/${P}.jpg`
  const rand = (o = {}) => ({ data: { id: ID, employee_id: EMP, poza_path: CALE, ...o }, error: null })
  const vezi = { actiune: 'vezi_observatie', id: ID }
  const HR_DA = { fn_concediu_este_hr: { data: true, error: null } }

  it('sursa independentă: predicatul HR = owner sau hr editor / admin; politica SELECT folosește același predicat; CHECK-ul căii', () => {
    const m0304 = citeste('supabase/migrations/20270304a_hr_cereri_concediu_securizare.sql')
    expect(m0304).toContain("EXISTS (SELECT 1 FROM public.profiles pr WHERE pr.id = p_uid AND pr.is_owner IS TRUE)")
    expect(m0304).toContain("u.module = 'hr' AND u.access_level IN ('editor', 'admin')")
    expect(m0304).toMatch(/GRANT EXECUTE ON FUNCTION public\.fn_concediu_este_hr\(uuid\) TO authenticated;/)
    const m0305 = citeste('supabase/migrations/20270305a_portal_f1a_concediu_observatii.sql')
    expect(m0305).toContain('CREATE POLICY portal_observatii_sel_hr ON public.portal_observatii FOR SELECT TO authenticated USING (public.fn_concediu_este_hr());')
    expect(m0305).toContain('REVOKE ALL ON public.portal_observatii FROM PUBLIC, anon, authenticated, service_role, teren;')
    expect(m0305).toContain("OR poza_path ~ ('^observatii/' || employee_id::text || '/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}[.]jpg$')")
    // bucket-ul pozelor e închis clienților (politica restrictivă), deci singura cale de citire e URL-ul semnat de server
    const m0307c = citeste('supabase/migrations/20270307c_poze_upload.sql')
    expect(m0307c).toContain("USING (bucket_id IS DISTINCT FROM 'poze-incarcare' AND bucket_id IS DISTINCT FROM 'portal-observatii')")
  })

  it('cererea: EXACT { actiune, id } cu id întreg pozitiv; orice cale / bucket / cheie în plus = 400, nimic chemat', async () => {
    expect(valideazaCerere(vezi)).toEqual(vezi)
    for (const x of [{ ...vezi, cale: CALE }, { ...vezi, bucket: BUCKET_OBSERVATII }, { ...vezi, poza_path: CALE }, { ...vezi, cheie: CHEIE },
      { actiune: 'vezi_observatie', id: '1' }, { actiune: 'vezi_observatie', id: 0 }, { actiune: 'vezi_observatie', id: -1 }, { actiune: 'vezi_observatie', id: 1.5 },
      { actiune: 'vezi_observatie' }, { actiune: 'vezi_observatie', id: null }, { actiune: 'vezi', id: 1 }]) expect(valideazaCerere(x)).toBe(null)
    const d = dep({ user: HR_DA, randuri: () => rand() })
    const r = await ruleaza({ ...vezi, cale: 'observatii/122/' + P + '.jpg' }, d)
    expect(r.status).toBe(400)
    expect(d.jurnal).toEqual([])
  })

  it('owner / HR (predicatul true): rolul ÎNTÂI, apoi rândul ca utilizatorul, apoi URL de descărcare 5 min DOAR pe calea rândului', async () => {
    const d = dep({ user: HR_DA, randuri: id => (id === ID ? rand() : { data: null, error: null }) })
    const r = await ruleaza(vezi, d)
    expect(r.status).toBe(200)
    expect(r.corp).toEqual({ ok: true, url: `${ENV.SUPABASE_URL}/storage/v1/object/sign/portal-observatii/${CALE}?token=tok-citire`, expira_in: 300 })
    expect(DURATA_CITIRE).toBe(300)
    expect(d.jurnal).toEqual([['user.rpc', 'fn_concediu_este_hr', {}, 'Bearer eyJ.x.y'], ['user.citeste', ID, 'Bearer eyJ.x.y'],
      ['semneazaCitire', 'portal-observatii', CALE, 300]])
    expect(r.antete.get('cache-control')).toBe('no-store')
    // nimic scris: niciun RPC service_role, nicio urcare / ștergere / semnare de încărcare
    expect(d.jurnal.some(x => ['srv.rpc', 'urca', 'sterge', 'semneaza', 'descarca'].includes(x[0]))).toBe(false)
  })

  it('alt utilizator (predicatul false / null / altceva) = 403; rândul NU se citește, Storage neatins', async () => {
    for (const raspuns of [{ data: false, error: null }, { data: null, error: null }, { data: 'true', error: null }, { data: [true], error: null }]) {
      const d = dep({ user: { fn_concediu_este_hr: raspuns }, randuri: () => rand() })
      const r = await ruleaza(vezi, d)
      expect(r.status).toBe(403)
      expect(r.corp).toEqual({ ok: false, eroare: 'POZE_ACCES_REFUZAT' })
      expect(d.jurnal.map(x => x[0])).toEqual(['user.rpc'])
    }
  })

  it('contul teren / cheia anon (fără EXECUTE pe predicat: 42501) = 403; rețea = 502; funcția lipsă = 503; Storage neatins', async () => {
    for (const [e, st] of [[{ code: '42501', message: 'permission denied for function fn_concediu_este_hr' }, 403], [{ code: 'PGRST202' }, 503], [{ code: 'XX000', message: 'detaliu' }, 502]]) {
      const d = dep({ user: { fn_concediu_este_hr: { data: null, error: e } }, randuri: () => rand() })
      const r = await ruleaza(vezi, d)
      expect(r.status).toBe(st)
      expect(JSON.stringify(r.corp)).not.toContain('detaliu')
      expect(d.jurnal.map(x => x[0])).toEqual(['user.rpc'])
    }
    const d = dep({ user: { fn_concediu_este_hr: () => { throw new Error('fetch failed') } } })
    expect((await ruleaza(vezi, d)).status).toBe(502)
    expect(d.jurnal.some(x => x[0] === 'semneazaCitire')).toBe(false)
  })

  it('id inexistent (sau nevăzut prin RLS) = 404 POZE_NEGASITA; citirea refuzată = 403; Storage neatins', async () => {
    const d = dep({ user: HR_DA, randuri: () => ({ data: null, error: null }) })
    const r = await ruleaza({ actiune: 'vezi_observatie', id: 999999 }, d)
    expect(r.status).toBe(404)
    expect(r.corp).toEqual({ ok: false, eroare: 'POZE_NEGASITA' })
    expect(d.jurnal.map(x => x[0])).toEqual(['user.rpc', 'user.citeste'])
    const d2 = dep({ user: HR_DA, randuri: () => ({ data: null, error: { code: '42501', message: 'permission denied for table portal_observatii' } }) })
    expect((await ruleaza(vezi, d2)).status).toBe(403)
    expect(d2.jurnal.some(x => x[0] === 'semneazaCitire')).toBe(false)
    const d3 = dep({ user: HR_DA, randuri: () => { throw new Error('retea') } })
    expect((await ruleaza(vezi, d3)).status).toBe(502)
    expect(d3.jurnal.some(x => x[0] === 'semneazaCitire')).toBe(false)
  })

  it('observația fără poză = 404 POZE_FARA_POZA, nimic semnat', async () => {
    const d = dep({ user: HR_DA, randuri: () => rand({ poza_path: null }) })
    const r = await ruleaza(vezi, d)
    expect(r.status).toBe(404)
    expect(r.corp.eroare).toBe('POZE_FARA_POZA')
    expect(d.jurnal.some(x => x[0] === 'semneazaCitire')).toBe(false)
  })

  it('calea manipulată în rând (altă fișă / alt bucket / traversare / alt rând / formă străină) = 500, NIMIC semnat', async () => {
    const strica = [{ poza_path: `observatii/122/${P}.jpg` }, { poza_path: `teren/91/${P}.jpg` }, { poza_path: `observatii/${EMP}/../122/${P}.jpg` },
      { poza_path: `observatii/${EMP}/${P}.jpg/x` }, { poza_path: `/observatii/${EMP}/${P}.jpg` }, { poza_path: `observatii/${EMP}/${P.toUpperCase()}.jpg` },
      { poza_path: `observatii/${EMP}/${P}.png` }, { poza_path: `poze-incarcare/observatii/${EMP}/${P}.jpg` }, { poza_path: `observatii/0${EMP}/${P}.jpg` },
      { poza_path: '' }, { poza_path: 5 }, { id: 2 }, { id: '1' }, { employee_id: null }, { employee_id: '121' }]
    for (const x of strica) {
      const d = dep({ user: HR_DA, randuri: () => rand(x) })
      const r = await ruleaza(vezi, d)
      expect(r.status, JSON.stringify(x)).toBe(500)
      expect(d.jurnal.some(y => y[0] === 'semneazaCitire'), JSON.stringify(x)).toBe(false)
    }
    expect(pozaDinRand(rand().data, ID)).toEqual({ cale: CALE })
    expect(pozaDinRand([rand().data], ID)).toBe(null)
  })

  it('Storage: obiectul lipsă = 404 POZE_FISIER_LIPSA; altă eroare / excepție = 502; URL străin întors de Storage = 500, netrimis', async () => {
    const d = dep({ user: HR_DA, randuri: () => rand(), storage: { semneazaCitire: () => ({ data: null, error: { statusCode: '404', error: 'not_found', message: 'Object not found' } }) } })
    expect((await ruleaza(vezi, d)).corp).toEqual({ ok: false, eroare: 'POZE_FISIER_LIPSA' })
    const d2 = dep({ user: HR_DA, randuri: () => rand(), storage: { semneazaCitire: () => ({ data: null, error: { statusCode: '500', message: 'internal' } }) } })
    expect((await ruleaza(vezi, d2)).status).toBe(502)
    const d3 = dep({ user: HR_DA, randuri: () => rand(), storage: { semneazaCitire: () => { throw new Error('retea') } } })
    expect((await ruleaza(vezi, d3)).status).toBe(502)
    const S = ENV.SUPABASE_URL
    for (const url of [`https://rau.test/storage/v1/object/sign/portal-observatii/${CALE}?token=t`, `${S}/storage/v1/object/sign/probe-citiri/${CALE}?token=t`,
      `${S}/storage/v1/object/sign/portal-observatii/observatii/122/${P}.jpg?token=t`, `${S}/storage/v1/object/sign/portal-observatii/${CALE}`,
      `${S}/storage/v1/object/public/portal-observatii/${CALE}?token=t`, `${S}/storage/v1/object/sign/portal-observatii/${CALE}?token=t#x`, 'nu-e-url', null]) {
      const dx = dep({ user: HR_DA, randuri: () => rand(), storage: { semneazaCitire: () => ({ data: { signedUrl: url }, error: null }) } })
      const r = await ruleaza(vezi, dx)
      expect(r.status, String(url)).toBe(500)
      expect(JSON.stringify(r.corp)).not.toContain('token')
    }
    expect(urlCitireValid(`${S}/storage/v1/object/sign/portal-observatii/${CALE}?token=t`, CALE, S)).toBe(true)
    expect(urlCitireValid(`${S}/storage/v1/object/sign/portal-observatii/${CALE}?token=t`, CALE, undefined)).toBe(false)
    expect(esteLipsa({ message: 'Object not found' })).toBe(true)
    expect(esteLipsa({ statusCode: '500' })).toBe(false)
  })

  it('comutatorul oprit = 503 și pentru citire, nimic chemat', async () => {
    const d = dep({ user: HR_DA, randuri: () => rand() })
    d.deps.env = k => (k === 'POZE_UPLOAD_ACTIV' ? 'nu' : ENV[k])
    expect((await ruleaza(vezi, d)).status).toBe(503)
    expect(d.jurnal).toEqual([])
  })

  it('static: citirea rândului pleacă pe clientul cu JWT-ul cererii (RLS), coloane explicite; semnarea de citire doar în vezi_observatie', () => {
    const idx = citeste('supabase/functions/poze-upload/index.ts')
    expect(idx).toContain("citesteObservatie: (id: number) => c.from('portal_observatii').select('id, employee_id, poza_path').eq('id', id).maybeSingle(),")
    expect(idx).toContain('semneazaCitire: (bucket: string, cale: string, secunde: number) => sb!.storage.from(bucket).createSignedUrl(cale, secunde),')
    // sb (service_role) nu citește tabele: doar rpc + storage
    expect(idx).not.toMatch(/sb!\.from\(/)
    const shared = citeste('supabase/functions/_shared/pozeUpload.mjs')
    expect([...shared.matchAll(/server\.semneazaCitire\(([^)]*)\)/g)].map(m => m[1])).toEqual(['BUCKET_OBSERVATII, p.cale, DURATA_CITIRE'])
  })
})

describe('static: edge-ul, publicarea, secretele', () => {
  const idx = citeste('supabase/functions/poze-upload/index.ts')
  it('verify_jwt implicit (NU în lista NO_JWT); nepublicat; doar nume de variabile', () => {
    const wf = citeste('.github/workflows/deploy-edge-function.yml')
    expect(wf.match(/NO_JWT="([^"]*)"/)[1].split(/\s+/)).not.toContain('poze-upload')
    expect(idx).toMatch(/NEPUBLICAT/)
    expect(idx).not.toMatch(/eyJ[A-Za-z0-9_-]{10,}|sk_[a-z]+_|service_role_key\s*=\s*['"]/i)
    for (const v of ['POZE_UPLOAD_ACTIV', 'POZE_UPLOAD_ORIGINE']) expect(citeste('supabase/functions/_shared/pozeUpload.mjs')).toContain(`'${v}'`)
  })
  it('RPC-urile cere / verifica pleacă pe clientul cu JWT-ul cererii; service_role doar pentru Storage + încheiere', () => {
    expect(idx).toMatch(/createClient\(URL_SB, ANON, \{ \.\.\.optiuni, global: \{ headers: \{ Authorization: auth \} \} \}\)/)
    const shared = citeste('supabase/functions/_shared/pozeUpload.mjs')
    expect([...shared.matchAll(/utilizator\.rpc\('([a-z_]+)'/g)].map(m => m[1]).sort()).toEqual(['fn_concediu_este_hr', 'fn_poze_upload_cere', 'fn_poze_upload_verifica'])
    expect([...shared.matchAll(/server\.rpc\('([a-z_]+)'/g)].map(m => m[1])).toEqual(['fn_poze_upload_incheie', 'fn_poze_upload_incheie'])
    expect(shared).not.toMatch(/console\./)
  })
})
