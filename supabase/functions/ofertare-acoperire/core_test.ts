// deno test -A --no-lock --no-check supabase/functions/ofertare-acoperire/core_test.ts  (--no-check: core.ts are erori TS vechi pe Map-urile de catalog, idsExp/idsAuth — nu țin de poartă)
// Poarta pe loturi în propuneAcoperiri (20261024b, review Jakarinos P1 #6): stă în CORE, deci prinde și workerul NAS
// (worker/ofertare/acoperire.ts cheamă core-ul direct, fără HTTP). Fără rețea: supabase simulat + fetch simulat.
import { assert, assertEquals, assertFalse } from 'jsr:@std/assert@1'
import { propuneAcoperiri } from './core.ts'
import { cuPoartaLot } from '../_test/poarta_lot.ts'

function supaFals(tabele: Record<string, any[]>) {
  return {
    rpc: (_n: string, _a?: any) => Promise.resolve({ data: null, error: { message: 'rpc neașteptat' } }),
    from(t: string) {
      const b: any = {
        select: () => b, eq: () => b, neq: () => b, is: () => b, not: () => b, in: () => b, order: () => b, limit: () => b,
        single: () => Promise.resolve({ data: (tabele[t] || [])[0] ?? null, error: null }),
        maybeSingle: () => Promise.resolve({ data: (tabele[t] || [])[0] ?? null, error: null }),
        insert: () => Promise.resolve({ data: null, error: null }),
        then: (ok: any, ko: any) => Promise.resolve({ data: tabele[t] || [], error: null }).then(ok, ko),
      }
      return b
    },
  }
}

const CER = [
  { id: 1, tip: 'eliminatorie', text_cerinta: 'RTE 8.4D pentru lotul 1', sursa_document_id: 10, lot_domeniu: 'lista', lot_nr: [1] },
  { id: 2, tip: 'eliminatorie', text_cerinta: 'RTE 9.1 pentru lotul 2', sursa_document_id: 10, lot_domeniu: 'lista', lot_nr: [2] },
  { id: 3, tip: 'eliminatorie', text_cerinta: 'Cerință din documentul netriat', sursa_document_id: 11, lot_domeniu: 'toate', lot_nr: null },
]
async function rulare(tabele: Record<string, any[]> = {}, opt: { motive?: Record<number, string>; cade?: boolean } = {}) {
  const baza = supaFals({
    ofertare_licitatii: [{ id: 7, nr_anunt: 'CN7', autoritate: 'AC', obiect: 'rețea gaze', stare_loturi: 'are_loturi' }],
    ofertare_licitatie_loturi: [{ nr: 1 }], ofertare_cerinte: CER,
    hr_autorizatii: [{ id: 100, numar_autorizatie: 'A1', fara_expirare: true, domenii: ['8.4 (D)'], tip: { denumire: 'RTE ISC', cod: 'RTE' }, emp: { name: 'POP ION', active: true } }],
    ...tabele,
  })
  const { supa, apeluri } = cuPoartaLot(baza, [10, 11], opt)
  const corpuri: string[] = []
  const vechi = globalThis.fetch
  globalThis.fetch = ((_u: unknown, init?: RequestInit) => {
    corpuri.push(String(init?.body || ''))
    return Promise.resolve(new Response(JSON.stringify({ content: [{ type: 'text', text: '{"acoperiri":[]}' }], usage: { input_tokens: 1, output_tokens: 1 }, stop_reason: 'end_turn' }), { status: 200 }))
  }) as typeof fetch
  try { return { r: await propuneAcoperiri(supa, { licitatie_id: 7, batch: 'eliminatorie' }), corpuri, apeluri } } finally { globalThis.fetch = vechi }
}

Deno.test('acoperire loturi: la AI pleacă doar cerința eligibilă; excluse numărate, nu „fără răspuns”', async () => {
  const { r, corpuri } = await rulare({}, { motive: { 11: 'de_triat' } })
  assertEquals(corpuri.length, 1, JSON.stringify(r))
  const variabil = JSON.parse(corpuri[0]).messages[0].content[1].text as string
  assert(variabil.includes('RTE 8.4D pentru lotul 1'))
  assertFalse(variabil.includes('lotul 2') || variabil.includes('netriat'), variabil)
  assertFalse(variabil.includes('lot_domeniu') || variabil.includes('sursa_document_id'), 'câmpurile porții nu intră în prompt')
  assertEquals(r.excluse_lot, 2)
  assertEquals(r.excluse_motive, { lot_in_afara: 1, document_de_triat: 1 })
  assertEquals(r.cerinte_fara_raspuns, [1], 'excluse nu ajung la reluare')
})

Deno.test('acoperire loturi: fără participare / poarta picată / nimic eligibil => niciun apel AI', async () => {
  const nicio = await rulare({ ofertare_licitatie_loturi: [] })
  assertEquals([nicio.corpuri.length, nicio.r.motiv_lot], [0, 'nicio_participare'])
  assert(String(nicio.r.error).startsWith('Blocat pe loturi'))
  const cade = await rulare({}, { cade: true })
  assertEquals([cade.corpuri.length, cade.r.motiv_lot], [0, 'eroare_poarta'])
  const gol = await rulare({ ofertare_cerinte: CER.slice(1) }, { motive: { 11: 'in_afara_loturilor' } })
  assertEquals(gol.corpuri.length, 0)
  assert(gol.r.ok && /nu s-a chemat AI-ul/.test(gol.r.skip), JSON.stringify(gol.r))
  assertEquals(gol.r.excluse_motive, { lot_in_afara: 1, document_in_afara_loturilor: 1 })
  // fără loturi: totul trece (comportamentul vechi), cu poarta tot întrebată
  const fara = await rulare({ ofertare_licitatii: [{ id: 7, nr_anunt: 'CN7', obiect: 'x', stare_loturi: 'fara_loturi' }] })
  assertEquals(fara.corpuri.length, 1)
  assertEquals(fara.r.excluse_lot, 0)
})

// ── F08 (audit edge 09.12.2026): răspunsul AI trunchiat / refuzat / incomplet = eroare ÎNAINTEA rescrierii acoperirilor ──
async function rulareF08(stop: unknown, text: string, fn: typeof propuneAcoperiri = propuneAcoperiri) {
  const baza = supaFals({
    ofertare_licitatii: [{ id: 7, nr_anunt: 'CN7', autoritate: 'AC', obiect: 'rețea gaze', stare_loturi: 'fara_loturi' }],
    ofertare_licitatie_loturi: [], ofertare_cerinte: CER.slice(0, 1),
    hr_autorizatii: [{ id: 100, numar_autorizatie: 'A1', fara_expirare: true, domenii: ['8.4 (D)'], tip: { denumire: 'RTE ISC', cod: 'RTE' }, emp: { name: 'POP ION', active: true } }],
  })
  const { supa } = cuPoartaLot(baza, [10], {})
  const rpcScriere: string[] = []
  let argsRescriere: Record<string, unknown> | null = null
  const urmarit = { ...supa, rpc: (n: string, a?: any) => {
    if (n !== 'fn_ofertare_eligibilitate' && n !== 'fn_ofertare_document_eligibil') rpcScriere.push(n)
    if (n === 'fn_ofertare_acoperire_rescrie') argsRescriere = a
    return supa.rpc(n, a)
  } }
  const vechi = globalThis.fetch
  globalThis.fetch = (() => Promise.resolve(new Response(JSON.stringify({ content: [{ type: 'text', text }], usage: { input_tokens: 1, output_tokens: 1 },
    ...(stop === undefined ? {} : { stop_reason: stop }) }), { status: 200 }))) as typeof fetch
  try { return { r: await fn(urmarit, { licitatie_id: 7, batch: 'eliminatorie' }), rpcScriere, get argsRescriere() { return argsRescriere } } } finally { globalThis.fetch = vechi }
}

Deno.test('F08: max_tokens / refusal / pause_turn / stop lipsă (chiar cu JSON VALID) = eroare, fără rescrierea acoperirilor', async () => {
  for (const stop of ['max_tokens', 'refusal', 'pause_turn', undefined]) {
    const { r, rpcScriere } = await rulareF08(stop, '{"acoperiri":[]}')
    assertEquals(typeof r.error, 'string', `${String(stop)}: ${JSON.stringify(r)}`)
    assertEquals(rpcScriere, [], String(stop))
  }
  // end_turn fără cheia „acoperiri” = format greșit (nu „zero acoperiri”); end_turn cu listă goală = felie goală, ca înainte
  assertEquals(typeof (await rulareF08('end_turn', '{"altceva":[]}')).r.error, 'string')
  const gol = await rulareF08('end_turn', '{"acoperiri":[]}')
  assert(gol.r.ok && gol.r.felie_goala === true, JSON.stringify(gol.r))
})

// r2 (jak F08 r1 P2): o acoperire VALIDĂ exercită traseul real de rescriere — cu end_turn ajunge la fn_ofertare_acoperire_rescrie
// (cu rândul cerinței), cu max_tokens / refusal, ACEEAȘI acoperire nu ajunge acolo
Deno.test('F08 r2: acoperire validă → rescrierea primește rândul (end_turn); același text cu max_tokens / refusal → nicio rescriere', async () => {
  const valid = JSON.stringify({ acoperiri: [{ cerinta_id: 1, status: 'nu_se_aplica', motiv: 'MOTIV_T' }] })
  const ok = await rulareF08('end_turn', valid)
  assertEquals(ok.rpcScriere[0], 'fn_ofertare_acoperire_rescrie', JSON.stringify(ok))
  const randuri = ok.argsRescriere?.p_randuri as any[]
  assertEquals(randuri.length, 1)
  assertEquals([randuri[0].cerinta_id, randuri[0].status, randuri[0].motiv], [1, 'nu_se_aplica', 'MOTIV_T'])
  for (const stop of ['max_tokens', 'refusal']) {
    const t = await rulareF08(stop, valid)
    assertEquals(typeof t.r.error, 'string', stop)
    assertEquals(t.rpcScriere, [], stop)
  }
})

Deno.test('F08: mutant fără verdict (codul vechi) → răspunsul tăiat la max_tokens trece drept felie validă (testul de refuz ar pica)', async () => {
  const sursa = new URL('./core.ts', import.meta.url)
  let src = (await Deno.readTextFile(sursa)).replace(/\r\n/g, '\n')
  const din = '    const verdict = verdictRaspunsAi(data)\n    if (!verdict.ok) return fail(verdict.mesaj)\n'
  assertEquals(src.split(din).length, 2, 'textul mutantului apare exact o dată')
  src = src.replace(din, () => "    const verdict = { ok: true as const, text: (data.content || []).filter((c: any) => c.type === 'text').map((c: any) => c.text).join('') }\n")
  const tmp = new URL(`./_mutant_${crypto.randomUUID().slice(0, 8)}.ts`, sursa)
  await Deno.writeTextFile(tmp, src)
  try {
    const m = await import(tmp.href)
    const { r } = await rulareF08('max_tokens', '{"acoperiri":[]}', m.propuneAcoperiri)
    assert(r.ok && !r.error, JSON.stringify(r))
  } finally { await Deno.remove(tmp).catch(() => {}) }
})
