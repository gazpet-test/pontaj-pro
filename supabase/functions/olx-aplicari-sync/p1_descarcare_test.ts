// F06 (audit edge 09.12.2026): descarcare.ts — lista albă de gazde, tokenul doar spre *.olx.ro, redirecturi re-verificate, plafoane.
import { strict as assert } from 'node:assert'
import { clasaGazda, descarca, EroareDescarcare, urlPermis } from './descarcare.ts'

type Apel = { url: string; auth: string | null; redirect?: string }
const fals = (raspunsuri: Record<string, () => Response>) => {
  const apeluri: Apel[] = []
  const f = (u: string, init?: RequestInit) => {
    const h = new Headers(init?.headers)
    apeluri.push({ url: u, auth: h.get('Authorization'), redirect: init?.redirect })
    const r = raspunsuri[u]
    if (!r) return Promise.reject(new TypeError(`neașteptat: ${u}`))
    return Promise.resolve(r())
  }
  return { f, apeluri }
}
const pdf = (n = 10, antete: Record<string, string> = {}) => () => new Response(new Uint8Array(n), { status: 200, headers: { 'content-type': 'application/pdf', ...antete } })
const redirect = (loc: string, status = 302) => () => new Response(null, { status, headers: { location: loc } })
const refuz = async (p: Promise<unknown>, re: RegExp) => { await assert.rejects(p, (e: unknown) => e instanceof EroareDescarcare && re.test((e as Error).message)) }

Deno.test('lista albă: olx.ro și subdomeniile (token), olxcdn.com (fără token); prefixe / sufixe false respinse', () => {
  assert.equal(clasaGazda(new URL('https://www.olx.ro/x')), 'olx')
  assert.equal(clasaGazda(new URL('https://olx.ro/x')), 'olx')
  assert.equal(clasaGazda(new URL('https://WWW.OLX.RO./x')), 'olx')
  assert.equal(clasaGazda(new URL('https://frankfurt.apollo.olxcdn.com/v1/files/x')), 'cdn')
  for (const u of ['https://olx.ro.evil.com/x', 'https://evilolx.ro/x', 'https://olxcdn.com.evil.net/x', 'https://evil.com/olx.ro', 'https://xolx.ro/']) assert.equal(clasaGazda(new URL(u)), null, u)
})

Deno.test('urlPermis: doar https, fără credențiale, fără port neimplicit, doar gazde OLX', () => {
  assert.equal(urlPermis('https://www.olx.ro/cv.pdf').clasa, 'olx')
  // r2 (jak F06 r1 P2): `:443` explicit = portul implicit https, normalizat de parser (aceeași destinație) — permis
  assert.equal(urlPermis('https://www.olx.ro:443/cv.pdf').url.port, '')
  for (const u of ['http://www.olx.ro/cv.pdf', 'https://user:pw@www.olx.ro/cv.pdf', 'https://www.olx.ro:8443/cv.pdf', 'https://evil.com/cv.pdf', 'ftp://www.olx.ro/x', 'nu e url', 'javascript:alert(1)']) {
    assert.throws(() => urlPermis(u), EroareDescarcare, u)
  }
})

Deno.test('tokenul pleacă DOAR spre *.olx.ro; spre CDN cererea pleacă fără token; gazdă străină = refuz fără nicio cerere', async () => {
  let { f, apeluri } = fals({ 'https://www.olx.ro/cv.pdf': pdf() })
  await descarca('https://www.olx.ro/cv.pdf', 'TOKEN', { cuToken: true, fetch: f })
  assert.equal(apeluri[0].auth, 'Bearer TOKEN'); assert.equal(apeluri[0].redirect, 'manual')
  ;({ f, apeluri } = fals({ 'https://apollo.olxcdn.com/cv.pdf': pdf() }))
  await descarca('https://apollo.olxcdn.com/cv.pdf', 'TOKEN', { cuToken: true, fetch: f })
  assert.equal(apeluri[0].auth, null)
  ;({ f, apeluri } = fals({}))
  await refuz(descarca('https://attacker.example/cv.pdf', 'TOKEN', { cuToken: true, fetch: f }), /gazdă în afara listei/)
  assert.equal(apeluri.length, 0)
  // a doua încercare (fără token) nu trimite token nici spre olx.ro
  ;({ f, apeluri } = fals({ 'https://www.olx.ro/cv.pdf': pdf() }))
  await descarca('https://www.olx.ro/cv.pdf', 'TOKEN', { cuToken: false, fetch: f })
  assert.equal(apeluri[0].auth, null)
})

Deno.test('redirecturi: fiecare destinație re-verificată; spre gazdă străină = refuz (tokenul nu ajunge acolo); spre CDN fără token; prea multe = refuz', async () => {
  let { f, apeluri } = fals({ 'https://www.olx.ro/a': redirect('https://attacker.example/steal') })
  await refuz(descarca('https://www.olx.ro/a', 'TOKEN', { cuToken: true, fetch: f }), /gazdă în afara listei/)
  assert.deepEqual(apeluri.map((a) => a.url), ['https://www.olx.ro/a'])
  ;({ f, apeluri } = fals({ 'https://www.olx.ro/a': redirect('https://apollo.olxcdn.com/b'), 'https://apollo.olxcdn.com/b': pdf() }))
  await descarca('https://www.olx.ro/a', 'TOKEN', { cuToken: true, fetch: f })
  assert.deepEqual(apeluri.map((a) => [a.url, a.auth]), [['https://www.olx.ro/a', 'Bearer TOKEN'], ['https://apollo.olxcdn.com/b', null]])
  ;({ f } = fals({ 'https://www.olx.ro/a': redirect('/b'), 'https://www.olx.ro/b': redirect('/c'), 'https://www.olx.ro/c': redirect('/d'), 'https://www.olx.ro/d': redirect('/e'), 'https://www.olx.ro/e': pdf() }))
  await refuz(descarca('https://www.olx.ro/a', 'TOKEN', { cuToken: true, fetch: f }), /prea multe redirecturi/)
  ;({ f } = fals({ 'https://www.olx.ro/a': redirect('http://www.olx.ro/b') }))
  await refuz(descarca('https://www.olx.ro/a', 'TOKEN', { cuToken: true, fetch: f }), /doar https/)
})

Deno.test('plafoane: content-length peste limită, flux peste limită, timp depășit = refuz; sub limită = octeții întregi', async () => {
  let { f } = fals({ 'https://www.olx.ro/m': pdf(5, { 'content-length': String(50) }) })
  await refuz(descarca('https://www.olx.ro/m', 'T', { cuToken: true, fetch: f, maxOcteti: 20 }), /prea mare/)
  ;({ f } = fals({ 'https://www.olx.ro/m': () => new Response(new ReadableStream({ start(c) { for (let i = 0; i < 5; i++) c.enqueue(new Uint8Array(8)); c.close() } })) }))
  await refuz(descarca('https://www.olx.ro/m', 'T', { cuToken: true, fetch: f, maxOcteti: 20 }), /prea mare/)
  ;({ f } = fals({ 'https://www.olx.ro/m': pdf(20) }))
  assert.equal((await descarca('https://www.olx.ro/m', 'T', { cuToken: true, fetch: f, maxOcteti: 20 })).buf.byteLength, 20)
  const blocat = (_u: string, init?: RequestInit) => new Promise<Response>((_, rej) => init?.signal?.addEventListener('abort', () => rej(new DOMException('abort', 'AbortError'))))
  await refuz(descarca('https://www.olx.ro/m', 'T', { cuToken: true, fetch: blocat, timpMs: 30 }), /timp depășit/)
  // r2 (jak F06 r1 P2): antetele vin, corpul se blochează — semnalul (legat de flux, ca în fetch-ul nativ) oprește și citirea corpului
  const corpBlocat = (_u: string, init?: RequestInit) => {
    const flux = new ReadableStream<Uint8Array>({ start(c) {
      c.enqueue(new Uint8Array(4))
      init?.signal?.addEventListener('abort', () => c.error(new DOMException('abort', 'AbortError')))
    } })
    return Promise.resolve(new Response(flux, { status: 200 }))
  }
  await refuz(descarca('https://www.olx.ro/m', 'T', { cuToken: true, fetch: corpBlocat, timpMs: 30 }), /timp depășit/)
  ;({ f } = fals({ 'https://www.olx.ro/m': () => new Response('x', { status: 403 }) }))
  await refuz(descarca('https://www.olx.ro/m', 'T', { cuToken: true, fetch: f }), /^download 403$/)
})
