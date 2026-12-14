// Teste Deno pentru logica edge fn ctc-ndt-incarca (20270212a): refuzurile (anon / viewer / Ofertare fără CTC = 42501 din BD, nimic urcat),
// acceptul (ctc admin: rezervare → urcare pe EXACT calea rezervată, bucket ofertare, PDF → finalizare), PDF invalid, calea și categoria
// forțate (cererea nu poate purta categorie / cale / bucket; o cale întoarsă în altă formă nu se urcă), reluările.
// Dependențele (RPC-ul cu JWT-ul utilizatorului, urcarea cu service_role) sunt false și înregistrează apelurile; fără rețea.
// Rulare: deno test -A --no-check --no-lock supabase/functions/_shared/ctcNdtIncarca_test.ts
import { assert, assertEquals } from 'jsr:@std/assert@1'
import { BUCKET, LIMITA_CERERE, LIMITA_OCTETI, PLAFON_CORP, caleAsteptata, citesteCorpLimitat, estePdf, esteDuplicat, sha256Hex, statusDinEroareRpc, trateazaIncarcare, valideazaCerere } from './ctcNdtIncarca.ts'
import type { Dependente, Fisier } from './ctcNdtIncarca.ts'

const CHEIE = '3f2504e0-4f89-41d3-9a0c-0305e82c3301'
const PDF = new TextEncoder().encode('%PDF-1.7\n%test\n')
const fisier = (b: Uint8Array = PDF, type = 'application/pdf', size = b.length): Fisier => ({ type, size, bytes: () => Promise.resolve(b) })
type Rez = { data: unknown; error: { code?: string; message?: string } | null }
function dep(o: { rez?: Rez; fin?: Rez; urca?: { error: unknown; exista?: boolean }; existent?: { data: Uint8Array | null; error: unknown }; conf?: Rez; aruncaRpc?: boolean } = {}) {
  const rez = o.rez ?? { data: { stare: 'rezervat', cale: `parteneri/1/ndt/${CHEIE}.pdf` }, error: null }
  const fin = o.fin ?? { data: { stare: 'aplicat', document_id: 7 }, error: null }
  const st = { rpc: [] as [string, Record<string, unknown>][], urca: [] as [string, string, number, string][], descarca: [] as string[] }
  const d: Dependente = {
    rpc: (n, a) => { st.rpc.push([n, a]); if (o.aruncaRpc) return Promise.reject(new Error('retea')); return Promise.resolve(n === 'fn_ndt_aut_rezerva' ? rez : fin) },
    urca: (b, c, x, t) => { st.urca.push([b, c, x.length, t]); return Promise.resolve(o.urca ?? { error: null }) },
    descarca: (_b, c) => { st.descarca.push(c); return Promise.resolve(o.existent ?? { data: null, error: new Error('lipsă') }) },
    // r3: confirmarea (service_role) — înregistrată în aceeași listă de RPC-uri, ca ordinea să fie verificabilă
    confirma: (k, s) => { st.rpc.push(['fn_ndt_aut_confirma', { p_cheie: k, p_sha256: s }]); return Promise.resolve(o.conf ?? { data: { stare: 'rezervat', verificat: true }, error: null }) },
  }
  return { d, st }
}

Deno.test('r2: obiect deja existent pe cale — același SHA-256 = reluare acceptată; alt conținut = 409, nimic finalizat; citire eșuată = necunoscut', async () => {
  let x = dep({ urca: { error: null, exista: true }, existent: { data: PDF, error: null } })
  assertEquals((await trateazaIncarcare(nou, fisier(), x.d)).status, 200)
  assertEquals(x.st.rpc.map(y => y[0]), ['fn_ndt_aut_rezerva', 'fn_ndt_aut_confirma', 'fn_ndt_aut_finalizeaza'])
  assertEquals(x.st.descarca, [`parteneri/1/ndt/${CHEIE}.pdf`])
  x = dep({ urca: { error: null, exista: true }, existent: { data: new TextEncoder().encode('%PDF-1.7 ALT CONTINUT'), error: null } })
  const r = await trateazaIncarcare(nou, fisier(), x.d)
  assertEquals(r.status, 409)
  assertEquals(r.corp.necunoscut, undefined)
  assertEquals(x.st.rpc.map(y => y[0]), ['fn_ndt_aut_rezerva'])
  x = dep({ urca: { error: null, exista: true } })
  const r2 = await trateazaIncarcare(nou, fisier(), x.d)
  assertEquals([r2.status, r2.corp.necunoscut], [502, true])
  assertEquals(x.st.rpc.map(y => y[0]), ['fn_ndt_aut_rezerva'])
})

Deno.test('r3: confirmarea DOAR după verificare; refuzul ei (alt SHA / lipsă) = nicio finalizare', async () => {
  let x = dep({ urca: { error: null, exista: true }, existent: { data: new TextEncoder().encode('%PDF-1.7 ALT'), error: null } })
  await trateazaIncarcare(nou, fisier(), x.d)
  assertEquals(x.st.rpc.map(y => y[0]), ['fn_ndt_aut_rezerva'])
  x = dep({ conf: { data: null, error: { code: 'PT409', message: 'ndt: fișierul verificat nu e cel rezervat' } } })
  assertEquals((await trateazaIncarcare(nou, fisier(), x.d)).status, 409)
  assertEquals(x.st.rpc.map(y => y[0]), ['fn_ndt_aut_rezerva', 'fn_ndt_aut_confirma'])
  x = dep({ conf: { data: null, error: { code: '57014', message: 'timeout' } } })
  assertEquals((await trateazaIncarcare(nou, fisier(), x.d)).corp.necunoscut, true)
  assertEquals(x.st.rpc.map(y => y[0]), ['fn_ndt_aut_rezerva', 'fn_ndt_aut_confirma'])
})

Deno.test('r3 P2: corpul citit cu plafon de octeți, independent de antet; cererea prea mare refuzată', async () => {
  const flux = (bucati: number[]) => new ReadableStream<Uint8Array>({ start(c) { for (const n of bucati) c.enqueue(new Uint8Array(n)); c.close() } })
  let anulat = false
  const infinit = new ReadableStream<Uint8Array>({ pull(c) { c.enqueue(new Uint8Array(65536)) }, cancel() { anulat = true } })
  assertEquals(await citesteCorpLimitat(infinit, 200000), null)
  assert(anulat, 'citirea se oprește și fluxul e anulat la depășire')
  assertEquals((await citesteCorpLimitat(flux([100, 50]), 150))?.length, 150)
  assertEquals(await citesteCorpLimitat(flux([100, 51]), 150), null)
  assertEquals((await citesteCorpLimitat(null, 10))?.length, 0)
  assertEquals(PLAFON_CORP, LIMITA_OCTETI + 65536)
  const { d, st } = dep()
  const mare = JSON.stringify({ cheie: CHEIE, partener_id: 1, date: { numar_document: 'x'.repeat(LIMITA_CERERE) } })
  assertEquals((await trateazaIncarcare(mare, fisier(), d)).status, 400)
  assertEquals(st.rpc, [])
  assertEquals((await trateazaIncarcare(null, fisier(), d)).status, 400)
})

Deno.test('esteDuplicat: doar „obiectul există”, nu alte erori', () => {
  assert(esteDuplicat({ statusCode: '409', message: 'The resource already exists' }))
  assert(esteDuplicat({ status: 409 }))
  assert(esteDuplicat({ error: 'Duplicate' }))
  assert(esteDuplicat({ message: 'The resource already exists' }))
  for (const e of [null, undefined, 'x', {}, { statusCode: '400', message: 'invalid' }, { status: 500 }, { statusCode: '413' }]) assert(!esteDuplicat(e))
})
const nou = JSON.stringify({ cheie: CHEIE, partener_id: 1, date: { numar_document: 'X' } })
const inlocuire = JSON.stringify({ cheie: CHEIE, document_id: 4, versiune: 'a'.repeat(32) })

Deno.test('accept (ctc admin): rezervare ca utilizatorul → urcare DOAR pe calea rezervată → finalizare', async () => {
  const { d, st } = dep()
  const r = await trateazaIncarcare(nou, fisier(), d)
  assertEquals(r, { status: 200, corp: { stare: 'aplicat', document_id: 7, repetat: false } })
  assertEquals(st.rpc.map(x => x[0]), ['fn_ndt_aut_rezerva', 'fn_ndt_aut_confirma', 'fn_ndt_aut_finalizeaza'])
  assertEquals(st.rpc[0][1].p_cheie, CHEIE)
  assertEquals(st.rpc[0][1].p_partener_id, 1)
  assertEquals(st.rpc[0][1].p_document_id, null)
  assertEquals(st.rpc[0][1].p_sha256, await sha256Hex(PDF))
  assertEquals(st.rpc[0][1].p_marime, PDF.length)
  assertEquals(st.rpc[1][1], { p_cheie: CHEIE, p_sha256: await sha256Hex(PDF) })
  assertEquals(st.rpc[2][1], { p_cheie: CHEIE })
  assertEquals(st.urca, [['ofertare', `parteneri/1/ndt/${CHEIE}.pdf`, PDF.length, 'application/pdf']])
  assertEquals(BUCKET, 'ofertare')
})

Deno.test('fișierul înlocuit: document + versiune, fără date; calea pe firma documentului (din BD)', async () => {
  const { d, st } = dep({ rez: { data: { stare: 'rezervat', cale: `parteneri/12/ndt/${CHEIE}.pdf` }, error: null }, fin: { data: { stare: 'aplicat', document_id: 4 }, error: null } })
  assertEquals((await trateazaIncarcare(inlocuire, fisier(), d)).status, 200)
  assertEquals([st.rpc[0][1].p_partener_id, st.rpc[0][1].p_document_id, st.rpc[0][1].p_versiune, st.rpc[0][1].p_date], [null, 4, 'a'.repeat(32), null])
  assertEquals(st.urca[0][1], `parteneri/12/ndt/${CHEIE}.pdf`)
})

Deno.test('refuz: anon / viewer / Ofertare fără CTC (42501 din BD) = 403, nimic urcat, nicio finalizare', async () => {
  for (const cont of ['anon', 'viewer', 'ofertare_fara_ctc']) {
    const { d, st } = dep({ rez: { data: null, error: { code: '42501', message: 'ndt: ... ' + cont } } })
    const r = await trateazaIncarcare(nou, fisier(), d)
    assertEquals(r.status, 403, cont)
    assertEquals(st.urca, [], cont)
    assertEquals(st.rpc.map(x => x[0]), ['fn_ndt_aut_rezerva'], cont)
  }
})

Deno.test('PDF invalid / alt tip / prea mare / gol / incomplet / lipsă: refuz înainte de BD', async () => {
  const cazuri: [Fisier | null, number][] = [
    [fisier(new TextEncoder().encode('<html>%PDF-')), 422], [fisier(PDF, 'image/png'), 415], [fisier(PDF, 'application/pdf', LIMITA_OCTETI + 1), 413],
    [fisier(new Uint8Array(0)), 413], [fisier(PDF, 'application/pdf', PDF.length + 1), 400], [null, 400],
  ]
  for (const [f, s] of cazuri) {
    const { d, st } = dep()
    assertEquals((await trateazaIncarcare(nou, f, d)).status, s)
    assertEquals(st.rpc, [])
    assertEquals(st.urca, [])
  }
  assert(estePdf(PDF))
  assert(!estePdf(new TextEncoder().encode('%PDF')))
})

Deno.test('categoria și calea forțate: cererea nu poate purta categorie / cale / bucket; chei exacte', async () => {
  for (const c of [
    { cheie: CHEIE, partener_id: 1, date: {}, categorie: 'iso' }, { cheie: CHEIE, partener_id: 1, date: {}, cale: 'licitatii/103/x.pdf' },
    { cheie: CHEIE, partener_id: 1, date: {}, bucket: 'autorizatii' }, { cheie: CHEIE, document_id: 2, versiune: 'a'.repeat(32), date: {} },
    { cheie: 'nu-uuid', partener_id: 1, date: {} }, { cheie: CHEIE, partener_id: '1', date: {} }, { cheie: CHEIE, partener_id: 0, date: {} },
  ]) {
    assert(!valideazaCerere(c).ok, JSON.stringify(c))
    const { d, st } = dep()
    assertEquals((await trateazaIncarcare(JSON.stringify(c), fisier(), d)).status, 400)
    assertEquals(st.rpc, [])
  }
  const { d } = dep()
  assertEquals((await trateazaIncarcare('{nu e json', fisier(), d)).status, 400)
})

Deno.test('calea întoarsă de BD în altă formă (altă firmă / altă cheie / alt dosar) = nimic urcat', async () => {
  for (const cale of [`parteneri/2/ndt/${CHEIE}.pdf`, 'parteneri/1/ndt/alta.pdf', `parteneri/1/${CHEIE}.pdf`, `licitatii/103/${CHEIE}.pdf`, `parteneri/01/ndt/${CHEIE}.pdf`, 5]) {
    const { d, st } = dep({ rez: { data: { stare: 'rezervat', cale }, error: null } })
    assertEquals((await trateazaIncarcare(nou, fisier(), d)).status, 500, String(cale))
    assertEquals(st.urca, [], String(cale))
  }
  assertEquals(caleAsteptata(`parteneri/9/ndt/${CHEIE}.pdf`, { tip: 'inlocuieste', cheie: CHEIE, document_id: 1, versiune: 'a'.repeat(32) }), `parteneri/9/ndt/${CHEIE}.pdf`)
})

Deno.test('reluări și rezultate necunoscute (L05): aplicat / abandonat fără urcare; urcare / finalizare eșuate = necunoscut', async () => {
  let x = dep({ rez: { data: { stare: 'aplicat', document_id: 7, repetat: true }, error: null } })
  assertEquals(await trateazaIncarcare(nou, fisier(), x.d), { status: 200, corp: { stare: 'aplicat', document_id: 7, repetat: true } })
  assertEquals(x.st.urca, [])
  x = dep({ rez: { data: { stare: 'abandonat', motiv: 'conflict' }, error: null } })
  assertEquals((await trateazaIncarcare(nou, fisier(), x.d)).status, 409)
  assertEquals(x.st.urca, [])
  x = dep({ urca: { error: new Error('storage') } })
  const r = await trateazaIncarcare(nou, fisier(), x.d)
  assertEquals([r.status, r.corp.necunoscut], [502, true])
  assertEquals(x.st.rpc.map(y => y[0]), ['fn_ndt_aut_rezerva'])
  x = dep({ aruncaRpc: true })
  assertEquals((await trateazaIncarcare(nou, fisier(), x.d)).corp.necunoscut, true)
  x = dep({ fin: { data: null, error: { code: 'PT412' } } })
  assertEquals((await trateazaIncarcare(nou, fisier(), x.d)).status, 503)
})

Deno.test('erorile RPC → HTTP (L18)', () => {
  assertEquals(statusDinEroareRpc({ code: '42501' }).status, 403)
  assertEquals(statusDinEroareRpc({ code: '22023', message: 'ndt: data' }), { status: 400, corp: { error: 'data' } })
  assertEquals(statusDinEroareRpc({ code: 'PT404' }).status, 404)
  assertEquals(statusDinEroareRpc({ code: 'PT409' }).status, 409)
  assertEquals(statusDinEroareRpc({ code: 'PGRST202' }).corp.neactivat, true)
  assertEquals(statusDinEroareRpc({ code: '57014' }).corp.necunoscut, true)
})
