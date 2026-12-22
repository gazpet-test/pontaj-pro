// ofertare-ocrl cap-coadă cu BD și Storage simulate (fără rețea): poarta pe secret ÎNAINTEA oricărui RPC, lista închisă de operații
// cu EXACT cheile lor, validarea fiecărui parametru (nimic chemat la o abatere), RPC-ul și parametrii trimiși, codurile de refuz cert
// (42501 / 55000 / 22023) separate de necunoscut (500), pdf: URL semnat doar după „permis”, pe calea din BD, 300 s.
import { strict as assert } from 'node:assert'
import { ANTET_OCR } from '../_shared/ocrLocal.ts'
import { apelDinCorp, MAX_TEXT, OPERATII, trateaza, VALABIL_SEC } from './handler.ts'

const SECRET = 'a'.repeat(64)
const TOK = '0b4e7c2a-1111-4c3d-8e9f-0123456789ab'
const CHEIE = '7f1e2d3c-2222-4b5a-9c8d-abcdef012345'
const SHA = 'b'.repeat(64)

type Opt = { rpc?: (fn: string, a: any) => { data: unknown; error: unknown }; arunca?: boolean; semnare?: { data: unknown; error: unknown } }
function mediu(o: Opt = {}) {
  const apeluri: { fn: string; args: any }[] = []; const semnari: { b: string; cale: string; sec: number }[] = []
  const sb = {
    rpc: async (fn: string, args: Record<string, unknown>) => {
      apeluri.push({ fn, args })
      if (fn === 'fn_verifica_secret') return { data: args.p_nume === 'OCR_LOCAL_SECRET' && args.p_secret === SECRET, error: null }
      if (o.arunca) throw new Error('retea')
      return o.rpc ? o.rpc(fn, args) : { data: { ok: true }, error: null }
    },
    storage: {
      from: (b: string) => ({
        createSignedUrl: async (cale: string, sec: number) => { semnari.push({ b, cale, sec }); return o.semnare ?? { data: { signedUrl: 'https://x/semnat' }, error: null } },
      }),
    },
  }
  return { m: { sb }, apeluri, semnari }
}
const cerere = (corp: unknown, antet: string | null = SECRET, metoda = 'POST') =>
  new Request('http://local/ofertare-ocrl', { method: metoda, headers: antet === null ? {} : { [ANTET_OCR]: antet, 'content-type': 'application/json' },
    body: metoda === 'POST' ? JSON.stringify(corp) : undefined })
const rpcFara = (ap: { fn: string }[]) => ap.filter((a) => a.fn !== 'fn_verifica_secret')

const VALIDE: Record<string, Record<string, unknown>> = {
  preia: { lucrator: 'gazpet-claude' },
  pdf: { cerere_id: 5, token: TOK },
  heartbeat: { cerere_id: 5, token: TOK, faza: 'citire' },
  rezerva: { cerere_id: 5, token: TOK, cheie: CHEIE, suma: 0.0213, scop: 'arbitraj' },
  deconteaza: { cheie: CHEIE, cost: null },
  text_scrie: { cerere_id: 5, token: TOK, text: '⟦PAGINA 1⟧\nText', pagini_necitite: [2], producator: 'ocr-local-lighton-mineru', rezumat: { pagini: 2 } },
  esec: { cerere_id: 5, token: TOK, motiv: 'sha256 diferit' },
}

Deno.test('poarta: fără secret / secret greșit / formă greșită = 401, niciun RPC de operație', async () => {
  for (const antet of [null, 'b'.repeat(64), 'A'.repeat(64), 'a'.repeat(63)]) {
    const { m, apeluri } = mediu()
    const r = await trateaza(cerere({ op: 'preia', args: VALIDE.preia }, antet), m as any)
    assert.equal(r.status, 401)
    assert.equal(rpcFara(apeluri).length, 0)
  }
  const { m } = mediu()
  assert.equal((await trateaza(cerere(null, SECRET, 'GET'), m as any)).status, 405)
})

Deno.test('fiecare operație cheamă EXACT RPC-ul ei, cu parametrii p_*', async () => {
  const asteptat: Record<string, [string, Record<string, unknown>]> = {
    preia: ['fn_ofertare_ocrl_preia', { p_lucrator: 'gazpet-claude' }],
    heartbeat: ['fn_ofertare_ocrl_heartbeat', { p_cerere_id: 5, p_token: TOK, p_faza: 'citire' }],
    rezerva: ['fn_ofertare_ocrl_rezerva', { p_cerere_id: 5, p_token: TOK, p_cheie: CHEIE, p_suma: 0.0213, p_scop: 'arbitraj' }],
    deconteaza: ['fn_ofertare_ocrl_deconteaza', { p_cheie: CHEIE, p_cost: null }],
    text_scrie: ['fn_ofertare_ocrl_text_scrie', { p_cerere_id: 5, p_token: TOK, p_text: '⟦PAGINA 1⟧\nText', p_pagini_necitite: [2], p_producator: 'ocr-local-lighton-mineru', p_rezumat: { pagini: 2 } }],
    esec: ['fn_ofertare_ocrl_esec', { p_cerere_id: 5, p_token: TOK, p_motiv: 'sha256 diferit' }],
  }
  for (const [op, [fn, args]] of Object.entries(asteptat)) {
    const { m, apeluri } = mediu({ rpc: () => ({ data: { ok: true, op }, error: null }) })
    const r = await trateaza(cerere({ op, args: VALIDE[op] }), m as any)
    assert.equal(r.status, 200, op)
    assert.deepEqual(await r.json(), { rezultat: { ok: true, op } })
    assert.deepEqual(rpcFara(apeluri), [{ fn, args }], op)
  }
  // lista e închisă și completă (7 operații, fiecare pe un RPC fn_ofertare_ocrl_*)
  assert.deepEqual(Object.keys(OPERATII).sort(), ['deconteaza', 'esec', 'heartbeat', 'pdf', 'preia', 'rezerva', 'text_scrie'])
  assert.ok(Object.values(OPERATII).every((o) => /^fn_ofertare_ocrl_[a-z_]+$/.test(o.fn)))
})

Deno.test('parametri invalizi = 400, nimic chemat (inclusiv chei în plus / lipsă, op necunoscut)', async () => {
  const rele: [string, Record<string, unknown>][] = [
    ['preia', { lucrator: 'Gazpet Claude' }], ['preia', { lucrator: '' }], ['preia', { lucrator: 'x', alt: 1 }], ['preia', {}],
    ['pdf', { cerere_id: 0, token: TOK }], ['pdf', { cerere_id: '5', token: TOK }], ['pdf', { cerere_id: 5, token: TOK.toUpperCase() }],
    ['pdf', { cerere_id: 5.5, token: TOK }],
    ['heartbeat', { cerere_id: 5, token: TOK, faza: 'altceva' }],
    ['rezerva', { ...VALIDE.rezerva, suma: 0 }], ['rezerva', { ...VALIDE.rezerva, suma: 1.0001 }], ['rezerva', { ...VALIDE.rezerva, suma: 0.00011 }],
    ['rezerva', { ...VALIDE.rezerva, suma: '0.02' }], ['rezerva', { ...VALIDE.rezerva, scop: 'citire' }], ['rezerva', { ...VALIDE.rezerva, cheie: 'x' }],
    ['deconteaza', { cheie: CHEIE, cost: -0.01 }], ['deconteaza', { cheie: CHEIE, cost: 0.12345 }], ['deconteaza', { cheie: CHEIE }],
    ['text_scrie', { ...VALIDE.text_scrie, text: 'fara marcaj' }], ['text_scrie', { ...VALIDE.text_scrie, text: ' ⟦PAGINA 1⟧' }],
    ['text_scrie', { ...VALIDE.text_scrie, text: '⟦PAGINA 1⟧' + 'x'.repeat(MAX_TEXT) }],
    ['text_scrie', { ...VALIDE.text_scrie, pagini_necitite: [0] }], ['text_scrie', { ...VALIDE.text_scrie, pagini_necitite: [null] }],
    ['text_scrie', { ...VALIDE.text_scrie, pagini_necitite: null }], ['text_scrie', { ...VALIDE.text_scrie, producator: 'laborator-ocr' }],
    ['text_scrie', { ...VALIDE.text_scrie, producator: 'ocr-local-LightOn' }], ['text_scrie', { ...VALIDE.text_scrie, rezumat: [1] }],
    ['text_scrie', { ...VALIDE.text_scrie, pagini_necitite: [99999 + 9999 + 1] }],
    ['esec', { cerere_id: 5, token: TOK, motiv: '   ' }], ['esec', { cerere_id: 5, token: TOK, motiv: 'x'.repeat(301) }],
  ]
  for (const [op, args] of rele) {
    const { m, apeluri } = mediu()
    const r = await trateaza(cerere({ op, args }), m as any)
    assert.equal(r.status, 400, op + ' ' + JSON.stringify(args).slice(0, 80))
    assert.equal(rpcFara(apeluri).length, 0)
  }
  for (const corp of [{ op: 'stergere', args: {} }, { op: 'preia' }, { op: 'preia', args: VALIDE.preia, x: 1 }, [1], 'text']) {
    const { m, apeluri } = mediu()
    assert.equal((await trateaza(cerere(corp), m as any)).status, 400)
    assert.equal(rpcFara(apeluri).length, 0)
  }
  // rezumat null și cost 0 sunt valide
  assert.equal(apelDinCorp({ op: 'text_scrie', args: { ...VALIDE.text_scrie, rezumat: null } }).ok, true)
  assert.equal(apelDinCorp({ op: 'deconteaza', args: { cheie: CHEIE, cost: 0 } }).ok, true)
  assert.equal(apelDinCorp({ op: 'deconteaza', args: { cheie: CHEIE, cost: 0.0213 } }).ok, true)
  // Jakarinos r1 P2: bucata unui PDF spart, numerotarea originalului peste 9999 (offset 10000 + pagina 1); intervalul exact îl verifică BD
  assert.equal(apelDinCorp({ op: 'text_scrie', args: { ...VALIDE.text_scrie, text: '⟦PAGINA 10001⟧\nText', pagini_necitite: [10001, 109998] } }).ok, true)
})

Deno.test('refuz cert al BD trece cu codul lui; transport căzut / răspuns ciudat = 500 (necunoscut)', async () => {
  for (const [cod, st] of [['42501', 403], ['55000', 409], ['22023', 422]] as const) {
    const { m } = mediu({ rpc: () => ({ data: null, error: { code: cod, message: 'Cererea nu mai e a acestui lucrator' } }) })
    const r = await trateaza(cerere({ op: 'text_scrie', args: VALIDE.text_scrie }), m as any)
    assert.equal(r.status, st)
    const j = await r.json()
    assert.equal(j.cod, cod)
    assert.match(j.error, /lucrator/)
  }
  const { m: m1 } = mediu({ rpc: () => ({ data: null, error: { code: 'XX000', message: 'detaliu intern' } }) })
  const r1 = await trateaza(cerere({ op: 'rezerva', args: VALIDE.rezerva }), m1 as any)
  assert.equal(r1.status, 500)
  assert.deepEqual(await r1.json(), { error: 'Eroare internă' })
  const { m: m2 } = mediu({ arunca: true })
  assert.equal((await trateaza(cerere({ op: 'rezerva', args: VALIDE.rezerva }), m2 as any)).status, 500)
  const { m: m3 } = mediu({ rpc: () => ({ data: 'text', error: null }) })
  assert.equal((await trateaza(cerere({ op: 'preia', args: VALIDE.preia }), m3 as any)).status, 500)
  // refuzul de buget e un REZULTAT (200), nu o eroare: pasul se oprește curat
  const { m: m4 } = mediu({ rpc: () => ({ data: { refuz: 'plafon', motiv: 'plafonul licitatiei atins' }, error: null }) })
  const r4 = await trateaza(cerere({ op: 'rezerva', args: VALIDE.rezerva }), m4 as any)
  assert.equal(r4.status, 200)
  assert.equal((await r4.json()).rezultat.refuz, 'plafon')
})

Deno.test('pdf: URL semnat 300 s pe calea din BD doar la „permis”; respins / limită / cale rea / semnare căzută', async () => {
  const permis = { rezultat: 'permis', fisier_path: '103/atribuire/abc_fisa.pdf', pdf_sha256: SHA }
  const { m, apeluri, semnari } = mediu({ rpc: () => ({ data: permis, error: null }) })
  const r = await trateaza(cerere({ op: 'pdf', args: VALIDE.pdf }), m as any)
  assert.equal(r.status, 200)
  assert.deepEqual(await r.json(), { url: 'https://x/semnat', expira_in_sec: VALABIL_SEC, pdf_sha256: SHA })
  assert.deepEqual(rpcFara(apeluri), [{ fn: 'fn_ofertare_ocrl_pdf', args: { p_cerere_id: 5, p_token: TOK } }])
  assert.deepEqual(semnari, [{ b: 'ofertare', cale: '103/atribuire/abc_fisa.pdf', sec: 300 }])
  for (const [data, st] of [[{ rezultat: 'respins' }, 403], [{ rezultat: 'limita' }, 429], [{ rezultat: 'altceva' }, 500],
    [{ ...permis, pdf_sha256: 'x' }, 500], [{ ...permis, fisier_path: '../alt/fisier.pdf' }, 422], [{ ...permis, fisier_path: '/abs.pdf' }, 422]] as const) {
    const t = mediu({ rpc: () => ({ data, error: null }) })
    assert.equal((await trateaza(cerere({ op: 'pdf', args: VALIDE.pdf }), t.m as any)).status, st, JSON.stringify(data))
    assert.equal(t.semnari.length, 0)
  }
  const t2 = mediu({ rpc: () => ({ data: permis, error: null }), semnare: { data: null, error: { message: 'storage' } } })
  assert.equal((await trateaza(cerere({ op: 'pdf', args: VALIDE.pdf }), t2.m as any)).status, 502)
})

Deno.test('corp prea mare = 413 înainte de orice RPC de operație', async () => {
  const { m, apeluri } = mediu()
  // Jakarinos r2 P2: corpul EFECTIV peste plafonul de 4 MiB, fără să depindă de lungimea în octeți a diacriticelor (5 MB ASCII)
  const mare = { op: 'text_scrie', args: { ...VALIDE.text_scrie, text: '⟦PAGINA 1⟧' + 'x'.repeat(5_000_000) } }
  const r = await trateaza(cerere(mare), m as any)
  assert.equal(r.status, 413)
  assert.equal(rpcFara(apeluri).length, 0)
})

Deno.test('text peste MAX_TEXT, corp sub plafon = 400 (parametru invalid), nimic chemat', async () => {
  const { m, apeluri } = mediu()
  const lung = { op: 'text_scrie', args: { ...VALIDE.text_scrie, text: '⟦PAGINA 1⟧' + 'x'.repeat(MAX_TEXT) } }
  const r = await trateaza(cerere(lung), m as any)
  assert.equal(r.status, 400)
  assert.equal(rpcFara(apeluri).length, 0)
})
