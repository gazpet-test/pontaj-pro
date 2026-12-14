// F05 r2b (review jak r2 P2): bugetul de PIN-uri greșite e COMUN pentru căutarea bonurilor (qr-bon-comun-lookup) și trimiterea
// alimentării (qr-alimentare-submit) — ambele entrypoint-uri reale, pe ACEEAȘI bază simulată (bancul comun), cu încercări amestecate.
// Cere ca trimiterea să folosească modulul comun _shared/qrPinLimita.ts (PR F04). Cât timp F04 nu e în același arbore, testul e
// marcat IGNORAT (vizibil în raport: „ignored”), nu trecut în tăcere.
import { strict as assert } from 'node:assert'
import { createClient } from 'jsr:@supabase/supabase-js@2'
import { cerere, CHEIE_SERVICE, incarcaEntrypoint, pregateste, SUPA, tabele, type Stare } from '../_test/edgeHarness.ts'

const SURSA_SUBMIT = new URL('../qr-alimentare-submit/handler.ts', import.meta.url)
const submitFolosesteModululComun = (() => {
  try { return /from "\.\.\/_shared\/qrPinLimita\.ts"/.test(Deno.readTextFileSync(SURSA_SUBMIT)) } catch { return false }
})()
if (!submitFolosesteModululComun) console.warn('[p1_buget_comun] IGNORAT: qr-alimentare-submit nu folosește încă _shared/qrPinLimita.ts (PR F04 neîmbinat)')

const PIN_BUN = '2468'
const baza = (): Stare => ({
  tabele: {
    logistica_active: [{ id: 101, marca: 'M', model: 'EXCAVATOR_T', nr_inmatriculare: null, cod_intern: 'UT_T', deep_sleep: false, vandut: false, non_motor: false }],
    logistica_qr_submit_log: [],
    v_bonuri_comune_status: [],
  },
  rpc: { fn_qr_lookup_pin: (a: { p_pin: string }) => (a.p_pin === PIN_BUN ? [{ employee_id: 9, nume: 'SOFER TEST' }] : []) },
})
// created_at îl pune BD (DEFAULT now()); bancul nu are valori implicite → îl punem după fiecare cerere
const stampila = () => { for (const r of tabele().logistica_qr_submit_log) r.created_at ??= new Date().toISOString() }

Deno.test({ name: 'buget comun: încercările greșite din căutare și din trimitere se adună; la 10, ambele refuză și PIN-ul bun (429)', ignore: !submitFolosesteModululComun, fn: async () => {
  const lookup = await incarcaEntrypoint(new URL('./index.ts', import.meta.url))
  const { handler } = await import(SURSA_SUBMIT.href) as { handler: (r: Request, d: () => { supabase: unknown }) => Promise<Response> }
  const db = createClient(SUPA, CHEIE_SERVICE)
  const submit = (pin: string) => handler(cerere({ active_id: 101, pin, qr_sursa: 'rompetrol', cantitate_litri: 50, site_id: 4, ore_la_alimentare: 1300 },
    { 'x-forwarded-for': '10.0.0.1', 'user-agent': 'UA_T' }), () => ({ supabase: db }))
  const cauta = (pin: string) => lookup(cerere({ active_id: 101, pin, site_id: 4 }, { 'x-forwarded-for': '10.0.0.1', 'user-agent': 'UA_T' }))
  pregateste(baza())
  const coduri: number[] = []
  for (let i = 0; i < 9; i++) { const r = await (i % 2 ? submit('1111') : cauta('1111')); await r.body?.cancel(); coduri.push(r.status); stampila() }
  assert.deepEqual(coduri, [401, 401, 401, 401, 401, 401, 401, 401, 401])
  // 9 greșite: PIN-ul bun mai trece la căutare (rezervarea lui se eliberează, nu se numără)
  let r = await cauta(PIN_BUN); await r.body?.cancel(); stampila()
  assert.equal(r.status, 200)
  // a 10-a greșită, la trimitere → ambele funcții refuză acum și PIN-ul bun
  r = await submit('1111'); await r.body?.cancel(); stampila()
  assert.equal(r.status, 401)
  r = await cauta(PIN_BUN); assert.equal(r.status, 429); assert.equal((await r.json()).cod, 'PIN_BLOCAT')
  r = await submit(PIN_BUN); assert.equal(r.status, 429); assert.equal((await r.json()).cod, 'PIN_BLOCAT')
  const numarate = tabele().logistica_qr_submit_log.filter((x) => x.rezultat === 'pin_invalid' && x.error_msg === 'no match')
  assert.equal(numarate.length, 10)
  assert.ok(numarate.every((x) => x.pin_provided === null))
} })
