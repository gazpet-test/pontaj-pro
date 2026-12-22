// deno test supabase/functions/wa-ocr-propuneri/handler_test.ts   (fost detect_plate_orphan_msgs; slug nou din 06.12.2026)
// Testul de handler (review PR #707): verifică la nivelul funcției întregi, nu doar al acces.ts, că nicio cerere fără drept
// — inclusiv cu vechiul antet intern de ocolire, cu orice valoare — nu citește mesaje/vehicule, nu descarcă poze, nu cheamă AI
// și nu scrie nimic. Dacă cineva reintroduce o cale care sare peste poartaPlate, testele „zero cost” pică.
// v6 (06.12.2026, OCR = doar propunere): baza de date falsă de aici are semantică reală de filtre și de UPDATE (CAS: rândurile
// care trec filtrele se modifică și se întorc la .select()), ca testele să dovedească: (1) nimic nu se scrie în logistica_alimentari,
// (2) propunerea stă pe mesaj (status 'ambig' + alimentare_id + plăcuță + încredere), (3) poza / decizia manuală / alt mesaj pe
// aceeași alimentare o scot din candidate, (4) 0 rânduri la CAS = conflict (nimic declarat), (5) o eroare de scriere / citire nu e
// raportată ca succes și nu marchează mesajul definitiv.
import { assert, assertEquals } from 'jsr:@std/assert@1'
import { alegeCandidata, EroareConfigurare, handler, valideazaRaspunsPlacuta, ziLocala } from './handler.ts'
import { MODEL_HAIKU } from '../_shared/modele.mjs'

const OWNER = 'u-owner', ADMINL = 'u-adminl', ADMINL_FARA = 'u-adminl-fara-modul', SUPER = 'u-super', SANTIER = 'u-santier'
const PROFILES = [
  { id: OWNER, is_owner: true, role: 'superadmin' },
  { id: ADMINL, is_owner: false, role: 'admin_logistica' },
  { id: ADMINL_FARA, is_owner: false, role: 'admin_logistica' },
  { id: SUPER, is_owner: false, role: 'superadmin' },
  { id: SANTIER, is_owner: false, role: 'manager_santier' },
]
const UMA = [
  { profile_id: ADMINL, module: 'logistica' }, { profile_id: SUPER, module: 'logistica' },
  { profile_id: SANTIER, module: 'logistica' }, { profile_id: ADMINL_FARA, module: 'magazie' },
]
const MSG_DT = '2026-10-02T06:34:33Z'
const ORFAN = { id: 1, status: 'pending_plate_detection', plate_detected: null, detection_confidence: null, alimentare_id: null,
  photo_path: 'orphan/2026-10/abcd1234.jpg', msg_dt: MSG_DT, autor: 'Sofer', caption_preview: '' }
const BYPASS = 'X-Internal-MCP-Bypass'
// plăcuță fictivă (repo public): vehiculul 7 din fixtură
const PLAC = 'XX 00 AAA'
const VEHICUL = { id: 7, nr_inmatriculare: PLAC, cod_intern: null, vandut: false, deep_sleep: false }
// alimentare fără șantier, fără dovadă, în fereastra de 96 h a mesajului
const alim = (id: number, data: string, extra: Record<string, unknown> = {}) => ({
  id, active_id: 7, site_id: null, data_alimentare: data, cantitate_litri: 120.5, whatsapp_poza_path: null, ocr_status: null,
  whatsapp_caption: null, whatsapp_autor: null, whatsapp_msg_dt: null, sursa_alocare_santier: null, ...extra,
})

// auth simulat: token „u-…” = utilizator real; orice altceva (cheia anon, JWT fals) = respins de Auth
const getUser = (jwt: string) => Promise.resolve(jwt.startsWith('u-')
  ? { data: { user: { id: jwt } }, error: null } : { data: { user: null }, error: { message: 'invalid JWT' } })

type Rand = Record<string, unknown>
type Scriere = { tabel: string; patch: Rand; filtre: [string, string, unknown][]; randuri: number }
type Contor = { ai: number; storage: number; scrieri: number; citiri: string[]; scrieriDetaliu: Scriere[]; usage: Rand[] }

// Baza falsă: tabele în memorie; select cu filtre reale (eq / is / in / neq / gte / lte / not), update cu filtre aplicate pe rânduri
// (mutează tabelul și întoarce rândurile atinse la .select()). `erori`: tabel → mesaj de eroare pentru operația dată.
function bdFalsa(tabele: Record<string, Rand[]>, o: { erori?: Record<string, string>; cuPoza?: boolean } = {}) {
  const n: Contor = { ai: 0, storage: 0, scrieri: 0, citiri: [], scrieriDetaliu: [], usage: [] }
  const eroare = (op: string, t: string) => o.erori?.[`${op}:${t}`] ?? null
  const from = (t: string) => {
    const toate = tabele[t] || (tabele[t] = [])
    const filtre: [string, string, unknown][] = []
    let patch: Rand | null = null
    const potriveste = (r: Rand) => filtre.every(([c, op, v]) => {
      const x = r[c] ?? null
      if (op === 'eq') return String(x) === String(v)
      if (op === 'neq') return String(x) !== String(v)
      if (op === 'is') return x === v
      if (op === 'in') return (v as unknown[]).some(y => String(y) === String(x))
      if (op === 'gte') return String(x) >= String(v)
      if (op === 'lte') return String(x) <= String(v)
      if (op === 'not_is') return x !== v
      return true
    })
    const rezolva = () => {
      if (patch) {
        const err = eroare('update', t)
        if (err) return { data: null, error: { message: err } }
        const atinse = toate.filter(potriveste)
        for (const r of atinse) Object.assign(r, patch)
        n.scrieriDetaliu.push({ tabel: t, patch, filtre: [...filtre], randuri: atinse.length })
        return { data: atinse.map(r => ({ id: r.id })), error: null }
      }
      const err = eroare('select', t)
      if (err) return { data: null, error: { message: err } }
      return { data: toate.filter(potriveste).map(r => ({ ...r })), error: null }
    }
    // deno-lint-ignore no-explicit-any
    const b: any = {
      select: () => b, order: () => b, limit: () => b, range: () => b,
      eq: (c: string, v: unknown) => { filtre.push([c, 'eq', v]); return b },
      neq: (c: string, v: unknown) => { filtre.push([c, 'neq', v]); return b },
      is: (c: string, v: unknown) => { filtre.push([c, 'is', v]); return b },
      in: (c: string, vs: unknown[]) => { filtre.push([c, 'in', vs]); return b },
      gte: (c: string, v: unknown) => { filtre.push([c, 'gte', v]); return b },
      lte: (c: string, v: unknown) => { filtre.push([c, 'lte', v]); return b },
      not: (c: string, op: string, v: unknown) => { if (op === 'is') filtre.push([c, 'not_is', v]); return b },
      update: (p: Rand) => { patch = p; n.scrieri++; return b },
      insert: (r: Rand) => {
        n.scrieri++
        if (t === 'ai_usage_log') n.usage.push(r)
        const err = eroare('insert', t)
        return Promise.resolve(err ? { data: null, error: { message: err } } : { data: null, error: null })
      },
      maybeSingle: () => { const r = rezolva(); return Promise.resolve(r.error ? r : { data: r.data?.[0] ?? null, error: null }) },
      // deno-lint-ignore no-explicit-any
      then: (ok: any, ko: any) => Promise.resolve(rezolva()).then(ok, ko),
    }
    n.citiri.push(t)
    return b
  }
  const supa = {
    from,
    auth: { getUser },
    storage: { from: () => ({ download: () => {
      n.storage++
      return Promise.resolve(o.cuPoza ? { data: new Blob([new Uint8Array([1, 2, 3])]), error: null } : { data: null, error: { message: 'fake' } })
    } }) },
  }
  return { supa, n, tabele }
}

// mediul standard: poarta + un mesaj orfan + vehiculul fixturii + alimentările date
function mediu(o: { orfane?: Rand[]; alimentari?: Rand[]; mesajeAlte?: Rand[]; cuPoza?: boolean; erori?: Record<string, string> } = {}) {
  return bdFalsa({
    profiles: PROFILES.map(p => ({ ...p })), user_module_access: UMA.map(u => ({ ...u })),
    whatsapp_messages_processed: [...(o.orfane ?? [{ ...ORFAN }]), ...(o.mesajeAlte ?? [])].map(r => ({ ...r })),
    logistica_active: [{ ...VEHICUL }],
    logistica_alimentari: (o.alimentari ?? []).map(r => ({ ...r })),
  }, { cuPoza: o.cuPoza, erori: o.erori })
}
// fetch AI care întoarce JSON-ul dat (sau o secvență, câte un element pe apel)
function aiCu(n: { ai: number }, raspunsuri: unknown | unknown[], stop = 'end_turn', status = 200): typeof fetch {
  const lista = Array.isArray(raspunsuri) ? raspunsuri : [raspunsuri]
  let i = 0
  return (() => {
    n.ai++
    const r = lista[Math.min(i++, lista.length - 1)]
    return Promise.resolve(new Response(JSON.stringify({ stop_reason: stop, usage: { input_tokens: 100, output_tokens: 20 },
      content: [{ type: 'text', text: typeof r === 'string' ? r : JSON.stringify(r) }] }), { status }))
  }) as typeof fetch
}
const PLACUTA_OK = { placuta: PLAC, confidence: 0.97, notes: 'spate auto' }

// cheie: null = ANTHROPIC_API_KEY lipsă (un `undefined` explicit ar lua valoarea implicită 'k')
async function ruleaza(headers: Record<string, string>, m = mediu(), cheie: string | null = 'k', doFetch?: typeof fetch) {
  const r = await handler(new Request('http://x/', { method: 'POST', headers }), () => ({ supa: m.supa, API_KEY: cheie ?? undefined, fetch: doFetch ?? aiCu(m.n, '{}') }))
  return { status: r.status, corp: await r.json(), n: m.n, usage: m.n.usage, tabele: m.tabele }
}
async function ruleazaOwner(m: ReturnType<typeof mediu>, raspunsuri: unknown | unknown[]) {
  return await ruleaza({ Authorization: `Bearer ${OWNER}` }, m, 'k', aiCu(m.n, raspunsuri))
}
// fabrică de dependențe care aruncă (ex. env lipsă la pornire) — numără de câte ori a fost chemată
function fabricaCareArunca() {
  const f = () => { f.chemari++; throw new EroareConfigurare('SUPABASE_URL lipsă') }
  f.chemari = 0
  return f
}
// refuz fără cost: nimic în afară de citirile porții (profiles, user_module_access), zero storage / AI / scrieri
function zeroCost(n: { ai: number; storage: number; scrieri: number; citiri: string[] }) {
  assertEquals(n.ai, 0, 'AI'); assertEquals(n.storage, 0, 'storage'); assertEquals(n.scrieri, 0, 'scrieri')
  const straine = n.citiri.filter((t) => t !== 'profiles' && t !== 'user_module_access')
  assertEquals(straine, [], 'citiri înaintea porții')
}
// v6: invariantul central — NICIO scriere pe logistica_alimentari, indiferent de rezultat
function nimicPeAlimentari(n: Contor, tabele: Record<string, Rand[]>, alimentariInitial: Rand[]) {
  assertEquals(n.scrieriDetaliu.filter(s => s.tabel === 'logistica_alimentari'), [], 'UPDATE pe logistica_alimentari')
  assertEquals(tabele.logistica_alimentari, alimentariInitial, 'rândurile alimentărilor s-au schimbat')
}
const mesaj = (t: Record<string, Rand[]>, id = 1) => t.whatsapp_messages_processed.find(r => r.id === id)!

// ─── poarta (neschimbată față de v4/v5) ───────────────────────────────────────────────────────────────────────────────

Deno.test('OPTIONS: 200, fără antetul de ocolire în CORS, zero citiri', async () => {
  const m = mediu()
  const r = await handler(new Request('http://x/', { method: 'OPTIONS' }), () => ({ supa: m.supa, API_KEY: 'k', fetch: aiCu(m.n, '{}') }))
  assertEquals(r.status, 200)
  assert(!(r.headers.get('Access-Control-Allow-Headers') || '').toLowerCase().includes('bypass'))
  assertEquals(m.n.citiri, [])
})

Deno.test('fabrica de dependențe aruncă: OPTIONS tot 200 cu CORS (fabrica nechemată), POST → 500 JSON cu CORS', async () => {
  const f1 = fabricaCareArunca()
  const o = await handler(new Request('http://x/', { method: 'OPTIONS' }), f1)
  assertEquals(o.status, 200); assertEquals(o.headers.get('Access-Control-Allow-Origin'), '*'); assertEquals(f1.chemari, 0)
  const f2 = fabricaCareArunca()
  const p = await handler(new Request('http://x/', { method: 'POST', headers: { Authorization: `Bearer ${OWNER}` } }), f2)
  assertEquals(p.status, 500); assertEquals(f2.chemari, 1)
  assertEquals(p.headers.get('Access-Control-Allow-Origin'), '*')
  assert((p.headers.get('Content-Type') || '').includes('application/json'))
  assertEquals((await p.json()).error, 'SUPABASE_URL lipsă')
})

Deno.test('fără Authorization → 401 „Neautorizat”, zero cost', async () => {
  const r = await ruleaza({})
  assertEquals(r.status, 401); assertEquals(r.corp.error, 'Neautorizat'); zeroCost(r.n); assertEquals(r.n.citiri, [])
})

Deno.test('cheia anon / JWT fals → 401, zero cost', async () => {
  for (const t of ['eyJhbGciOiJIUzI1NiJ9.eyJyb2xlIjoiYW5vbiJ9.semnatura', 'invalid']) {
    const r = await ruleaza({ Authorization: `Bearer ${t}`, apikey: t })
    assertEquals(r.status, 401); zeroCost(r.n)
  }
})

Deno.test('antetul vechi de ocolire, cu orice valoare, fără JWT → 401, zero cost', async () => {
  const valori = ['', 'orice', 'a'.repeat(40), crypto.randomUUID(), 'true']
  for (const v of valori) {
    const r = await ruleaza({ [BYPASS]: v })
    assertEquals(r.status, 401, `valoare de ${v.length} caractere`); zeroCost(r.n)
  }
})

Deno.test('antetul de ocolire + JWT fără drept → 403, zero cost', async () => {
  const r = await ruleaza({ [BYPASS]: 'a'.repeat(40), Authorization: `Bearer ${SANTIER}` })
  assertEquals(r.status, 403); zeroCost(r.n)
})

Deno.test('fără drept → 403 și zero cost: superadmin cu Logistică, manager_santier cu Logistică, admin_logistica fără modul', async () => {
  for (const u of [SUPER, SANTIER, ADMINL_FARA]) {
    const r = await ruleaza({ Authorization: `Bearer ${u}` })
    assertEquals(r.status, 403, u); zeroCost(r.n)
  }
})

Deno.test('poarta stă înaintea cheii Anthropic: fără JWT și fără cheie → 401, nu 500', async () => {
  const r = await ruleaza({}, mediu(), null)
  assertEquals(r.status, 401); zeroCost(r.n)
})

Deno.test('owner, fără mesaje orfane → 200 CU contractul în meta (terminarea normală nu e „edge vechi”), ajunge la citirea mesajelor', async () => {
  const r = await ruleaza({ Authorization: `Bearer ${OWNER}` }, mediu({ orfane: [] }))
  assertEquals(r.status, 200); assertEquals(r.corp.summary.total, 0); assertEquals(r.corp.summary.propuse, 0)
  assertEquals(r.corp.results, [])
  assertEquals(r.corp.meta.versiune, 6); assertEquals(r.corp.meta.doar_propunere, true); assertEquals(r.corp.meta.cost_usd, 0)
  assert(r.n.citiri.includes('whatsapp_messages_processed')); assertEquals(r.n.ai, 0)
})

Deno.test('r3 (L10): citirea cozii picată → 500 cu categorie, fără mesajul brut; excepție din fabrică → mesajul propriu (diagnostic)', async () => {
  const m = mediu({ erori: { 'select:whatsapp_messages_processed': 'permission denied for table whatsapp_messages_processed / select * from ...' } })
  const r = await ruleaza({ Authorization: `Bearer ${OWNER}` }, m)
  assertEquals(r.status, 500); assertEquals(r.corp.error, 'citirea cozii a eșuat')
  assertEquals(r.n.ai, 0); assertEquals(r.n.storage, 0); assertEquals(r.n.scrieri, 0)
  // excepție neprinsă dintr-o dependență (nu din fabrică): categorie generică
  const m2 = mediu()
  m2.supa.auth = { getUser: () => { throw new Error('select secret from vault where x=1') } }
  const r2 = await ruleaza({ Authorization: `Bearer ${OWNER}` }, m2)
  // poarta prinde excepția și refuză cu 403 „nu a putut fi verificat” (fail closed) — fără detaliu
  assertEquals(r2.status, 403); assert(!r2.corp.error.includes('vault'))
  // r4 (review r3): excepția EXTERIOARĂ care seamănă textual cu una de configurare („missing …”) NU ajunge la client — identificarea e pe tip
  const m3 = mediu({ cuPoza: true })
  const from0 = m3.supa.from
  m3.supa.from = (t: string) => { if (t === 'whatsapp_messages_processed') throw new Error('missing credential SECRET_TEST_123'); return from0(t) }
  const r3 = await ruleaza({ Authorization: `Bearer ${OWNER}` }, m3)
  assertEquals(r3.status, 500); assertEquals(r3.corp.error, 'eroare internă')
  // iar o Error obișnuită cu textul fabricii, aruncată de fabrică, tot nu trece (doar tipul EroareConfigurare trece)
  const r4 = await handler(new Request('http://x/', { method: 'POST', headers: { Authorization: `Bearer ${OWNER}` } }), () => { throw new Error('SUPABASE_URL lipsă') })
  assertEquals(r4.status, 500); assertEquals((await r4.json()).error, 'eroare internă')
})

Deno.test('admin_logistica cu modul, un mesaj orfan → 200, poza descărcată, un apel AI, consum jurnalizat', async () => {
  const r = await ruleaza({ Authorization: `Bearer ${ADMINL}` }, mediu({ cuPoza: true }))
  assertEquals(r.status, 200); assertEquals(r.corp.summary.total, 1)
  assertEquals(r.n.storage, 1); assertEquals(r.n.ai, 1)
  assertEquals(r.usage, [{ function_name: 'wa-ocr-propuneri', model: MODEL_HAIKU,
    tokens_in: 100, tokens_out: 20, cost_usd: 100 * (0.10 / 1e6) + 20 * (0.50 / 1e6), ref_table: 'whatsapp_messages_processed', ref_id: 1 }])
})

Deno.test('owner, cheia Anthropic lipsă → 500 doar DUPĂ poartă', async () => {
  const r = await ruleaza({ Authorization: `Bearer ${OWNER}` }, mediu(), null)
  assertEquals(r.status, 500); assertEquals(r.corp.error, 'ANTHROPIC_API_KEY missing'); zeroCost(r.n)
})

Deno.test('jurnal: HTTP eșuat cu usage se înregistrează; eroarea jurnalului nu schimbă detecția', async () => {
  for (const caz of ['http', 'throw', 'reject', 'result']) {
    const m = mediu({ cuPoza: true, erori: caz === 'result' ? { 'insert:ai_usage_log': 'jurnal indisponibil' } : undefined })
    const from0 = m.supa.from
    if (caz === 'throw' || caz === 'reject') m.supa.from = (t: string) => {
      if (t !== 'ai_usage_log') return from0(t)
      return { insert: () => {
        if (caz === 'throw') throw new Error('jurnal indisponibil')
        return Promise.reject(new Error('jurnal indisponibil'))
      } }
    }
    const r = await handler(new Request('http://x/', { method: 'POST', headers: { Authorization: `Bearer ${OWNER}` } }),
      () => ({ supa: m.supa, API_KEY: 'k', fetch: aiCu(m.n, { placuta: PLAC, confidence: 0.99 }, 'end_turn', caz === 'http' ? 400 : 200) }))
    const corp = await r.json()
    assertEquals(r.status, 200)
    if (caz === 'http') {
      assertEquals(corp.results[0].error, 'Anthropic 400'); assertEquals(corp.results[0].stare, 'eroare')
      assertEquals(m.n.usage.length, 1)
      assertEquals(mesaj(m.tabele).status, 'pending_plate_detection', 'HTTP picat = rămâne în coadă')
    } else {
      assertEquals(corp.summary.errors, 0)
      assertEquals(corp.results[0].placuta, PLAC)
    }
  }
})

// JSON-ul valid dintr-un raspuns max_tokens/refuzat nu devine placuta detectata.
for (const caz of [
  { stop_reason: 'max_tokens', text: `{"placuta":"${PLAC}","confidence":0.99}`, eroare: 'max_tokens' },
  { stop_reason: 'end_turn', text: ' \n ', eroare: 'parse_failed' },
  { stop_reason: 'refusal', text: `{"placuta":"${PLAC}","confidence":0.99}`, eroare: 'refuz_ai' },
  // v6 (L21): JSON valid dar în afara schemei = parse_failed, nu plăcuță
  { stop_reason: 'end_turn', text: `{"placuta":"${PLAC}","confidence":"mare"}`, eroare: 'parse_failed' },
  { stop_reason: 'end_turn', text: `{"placuta":"${PLAC}","confidence":1.7}`, eroare: 'parse_failed' },
  { stop_reason: 'end_turn', text: `{"placuta":123,"confidence":0.9}`, eroare: 'parse_failed' },
  // r2: lipsa rezultatului NU devine „nicio plăcuță” (no_match/NONE): {} / chei lipsă / plăcuță goală = FAILED
  { stop_reason: 'end_turn', text: `{}`, eroare: 'parse_failed' },
  { stop_reason: 'end_turn', text: `{"placuta":null}`, eroare: 'parse_failed' },
  { stop_reason: 'end_turn', text: `{"placuta":"","confidence":0.5}`, eroare: 'parse_failed' },
  { stop_reason: 'end_turn', text: `{"confidence":0.9}`, eroare: 'parse_failed' },
]) {
  Deno.test(`AI ${caz.eroare} (${caz.text.slice(0, 30)}): marcheaza FAILED, fara placuta sau alimentare`, async () => {
    const m = mediu({ cuPoza: true, alimentari: [alim(10, '2026-10-02')] })
    const alimentariInitial = structuredClone(m.tabele.logistica_alimentari)
    const r = await ruleaza({ Authorization: `Bearer ${OWNER}` }, m, 'k', aiCu(m.n, caz.text, caz.stop_reason))
    const corp = r.corp
    assertEquals(r.status, 200); assertEquals(corp.summary.errors, 1)
    assertEquals(corp.summary.plates_detected, 0); assertEquals(corp.summary.propuse, 0); assertEquals(corp.summary.matched, 0)
    assert(corp.results[0].error.includes(caz.eroare)); assertEquals(corp.results[0].placuta, null); assertEquals(corp.results[0].stare, 'esuat')
    assertEquals(m.n.scrieriDetaliu.map(s => ({ tabel: s.tabel, patch: s.patch, randuri: s.randuri })),
      [{ tabel: 'whatsapp_messages_processed', patch: { status: 'no_match', plate_detected: 'FAILED' }, randuri: 1 }])
    assertEquals(m.n.scrieri, 2); assertEquals(m.n.ai, 1); assertEquals(m.n.storage, 1)
    assertEquals(m.n.usage.length, 1); assertEquals(m.n.usage[0].tokens_in, 100)
    assert(!m.n.citiri.includes('logistica_alimentari'))
    nimicPeAlimentari(m.n, m.tabele, alimentariInitial)
  })
}

// ─── v6: OCR = doar propunere ────────────────────────────────────────────────────────────────────────────────────────

Deno.test('v6 propunere: candidată unică → doar mesajul primește plăcuța + încrederea + alimentare_id, status ambig; alimentarea NU se atinge', async () => {
  const m = mediu({ cuPoza: true, alimentari: [alim(10, '2026-10-02')] })
  const alimentariInitial = structuredClone(m.tabele.logistica_alimentari)
  const r = await ruleazaOwner(m, PLACUTA_OK)
  assertEquals(r.status, 200)
  assertEquals(r.corp.summary, { total: 1, plates_detected: 1, propuse: 1, fara_candidata: 0, fara_alimentare: 0, conflicte: 0, errors: 0, matched: 0 })
  const it = r.corp.results[0]
  assertEquals(it.stare, 'propus'); assertEquals(it.matched_alim_id, null)
  assertEquals(it.alimentare_candidata, { id: 10, data_alimentare: '2026-10-02', cantitate_litri: 120.5, distanta_zile: 0 })
  assertEquals(it.candidati, 1); assertEquals(it.candidati_cu_dovada, 0); assertEquals(it.candidati_ocupati, 0); assertEquals(it.candidati_echivalenti, 1)
  assertEquals(it.candidati_trunchiat, false)
  assertEquals(r.corp.meta.doar_propunere, true); assertEquals(r.corp.meta.versiune, 6)
  // o singură scriere pe mesaj, CAS pe starea de coadă
  assertEquals(m.n.scrieriDetaliu.length, 1)
  const s = m.n.scrieriDetaliu[0]
  assertEquals(s.tabel, 'whatsapp_messages_processed'); assertEquals(s.randuri, 1)
  assertEquals(s.patch, { plate_detected: PLAC, detection_confidence: 0.97, status: 'ambig', alimentare_id: 10 })
  assertEquals(s.filtre, [['id', 'eq', 1], ['status', 'eq', 'pending_plate_detection'], ['plate_detected', 'is', null]])
  const ms = mesaj(m.tabele)
  assertEquals([ms.status, ms.plate_detected, ms.detection_confidence, ms.alimentare_id], ['ambig', PLAC, 0.97, 10])
  assertEquals(ms.photo_path, ORFAN.photo_path, 'poza orfanului rămâne unde e')
  nimicPeAlimentari(m.n, m.tabele, alimentariInitial)
})

Deno.test('v6: candidata cu poză sau decizie OCR manuală nu se propune (dovada existentă e protejată)', async () => {
  for (const dovada of [{ whatsapp_poza_path: '2026-10/10_deadbeef.jpg' }, { ocr_status: 'accepted_manual' }, { ocr_status: 'rejected_manual' }]) {
    const m = mediu({ cuPoza: true, alimentari: [alim(10, '2026-10-02', dovada)] })
    const alimentariInitial = structuredClone(m.tabele.logistica_alimentari)
    const r = await ruleazaOwner(m, PLACUTA_OK)
    const it = r.corp.results[0]
    assertEquals(it.stare, 'fara_candidata', JSON.stringify(dovada)); assertEquals(it.alimentare_candidata, null)
    assertEquals(it.candidati, 1); assertEquals(it.candidati_cu_dovada, 1)
    assertEquals(r.corp.summary.propuse, 0); assertEquals(r.corp.summary.fara_candidata, 1)
    const ms = mesaj(m.tabele)
    assertEquals([ms.status, ms.plate_detected, ms.alimentare_id], ['ambig', PLAC, null], 'rămâne la om, fără candidată, nu no_match')
    nimicPeAlimentari(m.n, m.tabele, alimentariInitial)
  }
})

Deno.test('v6: alimentarea deja referită de alt mesaj (orice status) nu se mai propune — un bon pe alimentare', async () => {
  const m = mediu({ cuPoza: true, alimentari: [alim(10, '2026-10-02')],
    mesajeAlte: [{ id: 2, status: 'matched', plate_detected: null, alimentare_id: 10, photo_path: null, msg_dt: MSG_DT, autor: 'Altul', caption_preview: 'x' }] })
  const alimentariInitial = structuredClone(m.tabele.logistica_alimentari)
  const r = await ruleazaOwner(m, PLACUTA_OK)
  const it = r.corp.results[0]
  assertEquals(it.stare, 'fara_candidata'); assertEquals(it.candidati_ocupati, 1); assertEquals(it.alimentare_candidata, null)
  assertEquals(mesaj(m.tabele).alimentare_id, null)
  assertEquals(mesaj(m.tabele, 2).status, 'matched', 'celălalt mesaj neatins')
  nimicPeAlimentari(m.n, m.tabele, alimentariInitial)
})

Deno.test('v6: două poze cu același vehicul în același lot nu primesc aceeași candidată', async () => {
  const m = mediu({ cuPoza: true, alimentari: [alim(10, '2026-10-02')],
    orfane: [{ ...ORFAN }, { ...ORFAN, id: 3, photo_path: 'orphan/2026-10/ffff0000.jpg', msg_dt: '2026-10-02T09:00:00Z' }] })
  const alimentariInitial = structuredClone(m.tabele.logistica_alimentari)
  const r = await ruleazaOwner(m, PLACUTA_OK)
  const stari = r.corp.results.map((x: { msg_id: number; stare: string; alimentare_candidata: { id: number } | null }) => [x.msg_id, x.stare, x.alimentare_candidata?.id ?? null])
  assertEquals(stari, [[1, 'propus', 10], [3, 'fara_candidata', null]])
  assertEquals(r.corp.summary.propuse, 1); assertEquals(r.corp.summary.fara_candidata, 1)
  assertEquals(r.corp.results[1].candidati_ocupati, 1)
  nimicPeAlimentari(m.n, m.tabele, alimentariInitial)
})

Deno.test('v6: cea mai APROPIATĂ de ziua mesajului (nu cea mai recentă); două la aceeași distanță = fără candidată', async () => {
  // mesaj pe 02.10: alimentări pe 30.09 (2 zile) și 03.10 (1 zi) → 03.10, deși 30.09 ar fi „mai veche” și 03.10 „mai recentă” oricum;
  // inversăm: 01.10 (1 zi) și 04.10 (2 zile) → 01.10 câștigă deși e mai veche
  const m = mediu({ cuPoza: true, alimentari: [alim(11, '2026-10-04'), alim(10, '2026-10-01')] })
  const r = await ruleazaOwner(m, PLACUTA_OK)
  assertEquals(r.corp.results[0].stare, 'propus'); assertEquals(r.corp.results[0].alimentare_candidata.id, 10)
  assertEquals(r.corp.results[0].alimentare_candidata.distanta_zile, 1)
  // echivalente: 01.10 și 03.10 (ambele la 1 zi) → omul alege
  const m2 = mediu({ cuPoza: true, alimentari: [alim(10, '2026-10-01'), alim(11, '2026-10-03')] })
  const r2 = await ruleazaOwner(m2, PLACUTA_OK)
  assertEquals(r2.corp.results[0].stare, 'fara_candidata'); assertEquals(r2.corp.results[0].candidati_echivalenti, 2)
  assertEquals(mesaj(m2.tabele).alimentare_id, null); assertEquals(mesaj(m2.tabele).status, 'ambig')
  // echivalentă dar cu dovadă: rămâne una singură liberă → propusă
  const m3 = mediu({ cuPoza: true, alimentari: [alim(10, '2026-10-01'), alim(11, '2026-10-03', { ocr_status: 'accepted_manual' })] })
  const r3 = await ruleazaOwner(m3, PLACUTA_OK)
  assertEquals(r3.corp.results[0].stare, 'propus'); assertEquals(r3.corp.results[0].alimentare_candidata.id, 10)
})

Deno.test('v6 r2 (L17): ziua mesajului e cea din fusul României — 00:30 ora locală e „azi”, nu ieri (UTC)', async () => {
  // 2026-10-02T21:30:00Z = 03.10.2026 00:30 ora României (UTC+3 la începutul lui octombrie)
  const m = mediu({ cuPoza: true, orfane: [{ ...ORFAN, msg_dt: '2026-10-02T21:30:00Z' }], alimentari: [alim(10, '2026-10-02'), alim(11, '2026-10-03')] })
  const r = await ruleazaOwner(m, PLACUTA_OK)
  assertEquals(r.corp.results[0].stare, 'propus')
  assertEquals(r.corp.results[0].alimentare_candidata, { id: 11, data_alimentare: '2026-10-03', cantitate_litri: 120.5, distanta_zile: 0 })
  // și fereastra ±96 h se calculează pe zile locale: o alimentare pe 07.10 (4 zile după 03.10) e încă în fereastră, 08.10 nu
  const m2 = mediu({ cuPoza: true, orfane: [{ ...ORFAN, msg_dt: '2026-10-02T21:30:00Z' }], alimentari: [alim(12, '2026-10-07'), alim(13, '2026-10-08')] })
  const r2 = await ruleazaOwner(m2, PLACUTA_OK)
  assertEquals(r2.corp.results[0].stare, 'propus'); assertEquals(r2.corp.results[0].alimentare_candidata.id, 12)
})

Deno.test('v6 r2 (L12/L23): lista de candidate trunchiată (≥ 50 în fereastră) → fără candidată, marcat, omul alege', async () => {
  const multe = Array.from({ length: 50 }, (_, i) => alim(100 + i, '2026-10-02'))
  const m = mediu({ cuPoza: true, alimentari: multe })
  const alimentariInitial = structuredClone(m.tabele.logistica_alimentari)
  const r = await ruleazaOwner(m, PLACUTA_OK)
  const it = r.corp.results[0]
  assertEquals(it.stare, 'fara_candidata'); assertEquals(it.candidati_trunchiat, true); assertEquals(it.alimentare_candidata, null)
  assert(it.notes.includes('prea multe'))
  assertEquals([mesaj(m.tabele).status, mesaj(m.tabele).alimentare_id], ['ambig', null])
  nimicPeAlimentari(m.n, m.tabele, alimentariInitial)
})

Deno.test('v6 r2: sonda GET → 200 + { versiune: 6, doar_propunere: true }, fără drept cerut, fabrica nechemată, zero citiri / cost', async () => {
  const f = fabricaCareArunca()
  for (const headers of [{}, { Authorization: `Bearer ${OWNER}` }, { apikey: 'anon' }] as Record<string, string>[]) {
    const r = await handler(new Request('http://x/', { method: 'GET', headers }), f)
    assertEquals(r.status, 200); assertEquals(r.headers.get('Access-Control-Allow-Origin'), '*')
    assertEquals(await r.json(), { versiune: 6, doar_propunere: true })
  }
  assertEquals(f.chemari, 0)
  // cu dependențe reale simulate: tot zero citiri / AI / storage / scrieri (nimic procesat la GET, nici cu JWT de owner)
  const m = mediu({ cuPoza: true, alimentari: [alim(10, '2026-10-02')] })
  const r = await handler(new Request('http://x/', { method: 'GET', headers: { Authorization: `Bearer ${OWNER}` } }), () => ({ supa: m.supa, API_KEY: 'k', fetch: aiCu(m.n, PLACUTA_OK) }))
  assertEquals(r.status, 200); zeroCost(m.n); assertEquals(m.n.citiri, [])
})

Deno.test('v6: vehicul găsit, nicio alimentare fără șantier în fereastră → no_match cu plăcuța (ca înainte), nimic pe alimentări', async () => {
  const m = mediu({ cuPoza: true, alimentari: [alim(10, '2026-09-01'), alim(12, '2026-10-02', { site_id: 5 })] })
  const alimentariInitial = structuredClone(m.tabele.logistica_alimentari)
  const r = await ruleazaOwner(m, PLACUTA_OK)
  assertEquals(r.corp.results[0].stare, 'fara_alimentare'); assertEquals(r.corp.summary.fara_alimentare, 1)
  assertEquals([mesaj(m.tabele).status, mesaj(m.tabele).plate_detected], ['no_match', PLAC])
  nimicPeAlimentari(m.n, m.tabele, alimentariInitial)
})

Deno.test('v6: plăcuță necunoscută în BD vehicule → no_match cu plăcuța; încredere < 0,5 → no_match cu NONE / plăcuța', async () => {
  const m = mediu({ cuPoza: true, alimentari: [alim(10, '2026-10-02')] })
  const r = await ruleazaOwner(m, { placuta: 'YY 99 ZZZ', confidence: 0.9 })
  assertEquals(r.corp.results[0].stare, 'fara_vehicul'); assertEquals(mesaj(m.tabele).status, 'no_match')
  const m2 = mediu({ cuPoza: true })
  const r2 = await ruleazaOwner(m2, { placuta: PLAC, confidence: 0.3 })
  assertEquals(r2.corp.results[0].stare, 'fara_placuta'); assertEquals(mesaj(m2.tabele).plate_detected, PLAC)
  const m3 = mediu({ cuPoza: true })
  const r3 = await ruleazaOwner(m3, { placuta: null, confidence: 0.0 })
  assertEquals(r3.corp.results[0].stare, 'fara_placuta'); assertEquals(mesaj(m3.tabele).plate_detected, 'NONE')
})

Deno.test('v6 CAS: mesajul procesat între timp de alt apel → conflict, nimic scris, nimic declarat propus', async () => {
  const m = mediu({ cuPoza: true, alimentari: [alim(10, '2026-10-02')] })
  // după citirea cozii, alt apel marchează mesajul: simulăm schimbând rândul înainte de UPDATE (download-ul e momentul dintre citire și scriere)
  const st0 = m.supa.storage.from
  m.supa.storage.from = () => { mesaj(m.tabele).status = 'ambig'; mesaj(m.tabele).plate_detected = PLAC; mesaj(m.tabele).alimentare_id = 10; return st0() }
  const r = await ruleazaOwner(m, PLACUTA_OK)
  const it = r.corp.results[0]
  assertEquals(it.stare, 'conflict'); assertEquals(it.alimentare_candidata, null); assert(it.error.includes('între timp'))
  assertEquals(r.corp.summary.conflicte, 1); assertEquals(r.corp.summary.propuse, 0); assertEquals(r.corp.summary.errors, 1)
  assertEquals(m.n.scrieriDetaliu[0].randuri, 0)
})

Deno.test('v6: UPDATE-ul pe mesaj pică → eroare raportată (nu succes), mesajul rămâne în coadă', async () => {
  const m = mediu({ cuPoza: true, alimentari: [alim(10, '2026-10-02')], erori: { 'update:whatsapp_messages_processed': 'RLS / rețea' } })
  const r = await ruleazaOwner(m, PLACUTA_OK)
  const it = r.corp.results[0]
  assertEquals(it.stare, 'eroare'); assert(it.error.includes('scriere mesaj')); assert(it.error.includes('necunoscut')); assertEquals(it.alimentare_candidata, null)
  assert(!it.error.includes('RLS / rețea'), 'mesajul brut al BD nu ajunge în răspuns (L10)')
  assertEquals(r.corp.summary.propuse, 0); assertEquals(r.corp.summary.errors, 1)
  assertEquals(mesaj(m.tabele).status, 'pending_plate_detection')
})

Deno.test('v6: citirea alimentărilor sau a referințelor pică → eroare pe mesaj, NU no_match definitiv', async () => {
  for (const t of ['logistica_alimentari', 'whatsapp_messages_processed']) {
    const m = mediu({ cuPoza: true, alimentari: [alim(10, '2026-10-02')] })
    // eroare doar la a doua citire a tabelului de mesaje (prima e coada)
    const from0 = m.supa.from
    let citiriMsg = 0
    m.supa.from = (tabel: string) => {
      const b = from0(tabel)
      if (tabel !== t) return b
      if (t === 'whatsapp_messages_processed' && ++citiriMsg !== 2) return b
      const then0 = b.then
      // deno-lint-ignore no-explicit-any
      b.then = (ok: any, ko: any) => Promise.resolve({ data: null, error: { message: 'timeout' } }).then(ok, ko)
      void then0
      return b
    }
    const r = await ruleazaOwner(m, PLACUTA_OK)
    const it = r.corp.results[0]
    assertEquals(it.stare, 'eroare', t); assert(it.error.includes('a eșuat')); assert(!it.error.includes('timeout'), 'detaliul brut rămâne în jurnal (L10)')
    assertEquals(mesaj(m.tabele).status, 'pending_plate_detection', 'rămâne în coadă')
    assertEquals(m.n.scrieriDetaliu.length, 0)
  }
})

Deno.test('v6 r2 (L10): excepțiile (Storage, AI) ajung în răspuns doar ca categorie, nu cu mesajul brut', async () => {
  const m = mediu({ cuPoza: false })  // download → { error: 'fake' } → throw 'Storage: fake'
  const r = await ruleazaOwner(m, PLACUTA_OK)
  assertEquals(r.corp.results[0].stare, 'eroare'); assertEquals(r.corp.results[0].error, 'descărcarea pozei a eșuat')
  assertEquals(m.n.ai, 0)
})

Deno.test('v6: citirea vehiculelor pică → 500 înaintea oricărui apel AI / descărcări', async () => {
  const m = mediu({ cuPoza: true, erori: { 'select:logistica_active': 'indisponibil' } })
  const r = await ruleazaOwner(m, PLACUTA_OK)
  assertEquals(r.status, 500); assert(r.corp.error.includes('vehicule'))
  assertEquals(m.n.ai, 0); assertEquals(m.n.storage, 0); assertEquals(m.n.scrieriDetaliu.length, 0)
})

// ─── funcțiile pure ──────────────────────────────────────────────────────────────────────────────────────────────────

Deno.test('valideazaRaspunsPlacuta: schema strictă (L21) — ambele chei obligatorii', () => {
  assertEquals(valideazaRaspunsPlacuta({ placuta: ' XX 00 AAA ', confidence: 0.5, notes: 'n' }), { placuta: 'XX 00 AAA', confidence: 0.5, notes: 'n' })
  assertEquals(valideazaRaspunsPlacuta({ placuta: null, confidence: 0 }), { placuta: null, confidence: 0, notes: '' })
  assertEquals(valideazaRaspunsPlacuta({ placuta: 'X', confidence: '0.9' }), { placuta: 'X', confidence: 0.9, notes: '' })  // text numeric acceptat
  for (const rau of [null, [], {}, { placuta: null }, { confidence: 0.9 }, { placuta: '' }, { placuta: '', confidence: 0.5 }, { placuta: '  ', confidence: 0.5 },
    { placuta: 5, confidence: 0.5 }, { placuta: 'X', confidence: 'mare' }, { placuta: 'X', confidence: '' }, { placuta: 'X', confidence: -0.1 }, { placuta: 'X', confidence: 1.01 },
    { placuta: 'X', confidence: true }, { placuta: 'X', confidence: {} }, { placuta: 'X', confidence: NaN }, { placuta: 'X', confidence: null }]) {
    assertEquals(valideazaRaspunsPlacuta(rau as Record<string, unknown> | null), null, JSON.stringify(rau))
  }
})

Deno.test('ziLocala: ziua în fusul României (vară UTC+3, iarnă UTC+2) și traversarea schimbărilor de oră', () => {
  assertEquals(ziLocala(new Date('2026-10-02T21:30:00Z')), '2026-10-03')  // 00:30 ora de vară
  assertEquals(ziLocala(new Date('2026-10-02T20:59:00Z')), '2026-10-02')  // 23:59
  assertEquals(ziLocala(new Date('2026-12-06T22:30:00Z')), '2026-12-07')  // 00:30 ora de iarnă
  assertEquals(ziLocala(new Date('2026-12-06T21:59:00Z')), '2026-12-06')
  // 25.10.2026 = trecerea la ora de iarnă (01:00 UTC: 04:00 → 03:00): înainte UTC+3, după UTC+2, aceeași zi locală
  assertEquals(ziLocala(new Date('2026-10-24T21:30:00Z')), '2026-10-25')  // 00:30 EEST
  assertEquals(ziLocala(new Date('2026-10-25T00:30:00Z')), '2026-10-25')  // 03:30 EEST (înainte de schimbare)
  assertEquals(ziLocala(new Date('2026-10-25T01:30:00Z')), '2026-10-25')  // 03:30 EET (după schimbare)
  assertEquals(ziLocala(new Date('2026-10-25T21:30:00Z')), '2026-10-25')  // 23:30 EET
  assertEquals(ziLocala(new Date('2026-10-25T22:30:00Z')), '2026-10-26')  // 00:30 EET
  // 29.03.2026 = trecerea la ora de vară (01:00 UTC: 03:00 → 04:00)
  assertEquals(ziLocala(new Date('2026-03-28T22:30:00Z')), '2026-03-29')  // 00:30 EET
  assertEquals(ziLocala(new Date('2026-03-29T21:30:00Z')), '2026-03-30')  // 00:30 EEST
  assertEquals(ziLocala(new Date('2026-03-29T20:59:00Z')), '2026-03-29')  // 23:59 EEST
})

Deno.test('alegeCandidata: distanță pe zile locale, dovadă, ocupate, echivalente, dată nereprezentabilă, trunchiere', () => {
  const dt = new Date('2026-10-02T23:30:00Z')  // = 03.10 02:30 ora României
  const r = alegeCandidata(dt, [
    { id: 1, data_alimentare: '2026-10-02', cantitate_litri: '80.0' },
    { id: 2, data_alimentare: '2026-10-03', whatsapp_poza_path: 'p' },
    { id: 3, data_alimentare: '2026-10-03' },
    { id: 4, data_alimentare: 'n/a' },
  ], new Set([3]))
  assertEquals(r, { candidata: { id: 1, data_alimentare: '2026-10-02', cantitate_litri: 80, distanta_zile: 1 },
    candidati: 4, candidati_cu_dovada: 1, candidati_ocupati: 1, candidati_echivalenti: 1, candidati_trunchiat: false })
  const e = alegeCandidata(dt, [{ id: 1, data_alimentare: '2026-10-02' }, { id: 2, data_alimentare: '2026-10-04' }], new Set())
  assertEquals(e.candidata, null); assertEquals(e.candidati_echivalenti, 2)
  assertEquals(alegeCandidata(dt, [], new Set()).candidata, null)
  const t = alegeCandidata(dt, [{ id: 1, data_alimentare: '2026-10-03' }], new Set(), true)
  assertEquals(t.candidata, null); assertEquals(t.candidati_trunchiat, true); assertEquals(t.candidati_echivalenti, 0)
})
