// _shared/qrPinLimita.ts (09.12.2026, F04 / F05): limita pe PIN-uri greșite + rezervarea încercării, comune trimiterii și căutării bonurilor.
// Fișier IDENTIC în PR-urile F04 și F05 (același modul). Bază falsă minimă aici (fără bancul comun); valorile așteptate scrise de mână (L25).
// Mutanții se scriu lângă modul (fișier temporar, șters) → cer drept de scriere în folder; fără el, testul mutanților e sărit și o spune.
import { strict as assert } from 'node:assert'
import * as Q from './qrPinLimita.ts'

type Op = { tip: string; date?: unknown; filtre: Array<[string, string, unknown]> }
type Cfg = { numar?: (filtre: Op['filtre']) => unknown; eroareNumar?: boolean; eroareInsert?: boolean; idInsert?: unknown; randuriUpdate?: unknown; eroareUpdate?: boolean; arunca?: boolean }
function baza(cfg: Cfg = {}) {
  const ops: Op[] = []
  const from = (tabel: string) => {
    assert.equal(tabel, 'logistica_qr_submit_log')
    const op: Op = { tip: 'select', filtre: [] }
    ops.push(op)
    const rez = () => {
      if (cfg.arunca) throw new Error('rețea')
      if (op.tip === 'select') return cfg.eroareNumar ? { count: null, error: { message: 'x' } } : { count: cfg.numar ? cfg.numar(op.filtre) : 0, error: null }
      if (op.tip === 'insert') return cfg.eroareInsert ? { data: null, error: { message: 'x' } } : { data: { id: 'idInsert' in cfg ? cfg.idInsert : 55 }, error: null }
      return cfg.eroareUpdate ? { data: null, error: { message: 'x' } } : { data: 'randuriUpdate' in cfg ? cfg.randuriUpdate : [{ id: 55 }], error: null }
    }
    // deno-lint-ignore no-explicit-any
    const b: any = {
      select: () => b, insert: (d: unknown) => { op.tip = 'insert'; op.date = d; return b }, update: (d: unknown) => { op.tip = 'update'; op.date = d; return b },
      eq: (c: string, v: unknown) => { op.filtre.push(['eq', c, v]); return b }, gte: (c: string, v: unknown) => { op.filtre.push(['gte', c, v]); return b },
      single: () => Promise.resolve().then(rez), then: (ok: (v: unknown) => unknown, er?: (e: unknown) => unknown) => Promise.resolve().then(rez).then(ok, er),
    }
    return b
  }
  return { supabase: { from }, ops }
}
const are = (f: Op['filtre'], c: string, v: unknown) => f.some((x) => x[1] === c && x[2] === v)

Deno.test('pragurile și textele: 15 minute, 10 pe utilaj, 10 pe IP; rândul numărat = pin_invalid + „no match”', () => {
  assert.deepEqual([Q.FEREASTRA_PIN_MIN, Q.MAX_ESECURI_PIN_UTILAJ, Q.MAX_ESECURI_PIN_IP], [15, 10, 10])
  assert.deepEqual([Q.MSG_NUMARAT, Q.MSG_ELIBERAT_OK, Q.MSG_ELIBERAT_INDISPONIBIL], ['no match', 'pin ok (rezervare)', 'pin: verificarea a picat (rezervare)'])
})

Deno.test('limitaEsecuriPin: numără pe utilaj și pe IP (pin_invalid + no match, ultimele 15 min); 9 trece, 10 blochează', async () => {
  for (const [u, i, ok] of [[9, 9, true], [10, 0, false], [0, 10, false], [0, 0, true]] as const) {
    const b = baza({ numar: (f) => (are(f, 'ip_address', '10.0.0.1') ? i : u) })
    assert.deepEqual(await Q.limitaEsecuriPin(b.supabase, 101, '10.0.0.1'), { ok })
  }
  const b = baza()
  await Q.limitaEsecuriPin(b.supabase, 101, '10.0.0.1')
  assert.deepEqual(b.ops.map((o) => o.filtre.map((f) => `${f[0]}:${f[1]}=${f[0] === 'gte' ? 't' : f[2]}`)), [
    ['eq:active_id=101', 'eq:rezultat=pin_invalid', 'eq:error_msg=no match', 'gte:created_at=t'],
    ['eq:ip_address=10.0.0.1', 'eq:rezultat=pin_invalid', 'eq:error_msg=no match', 'gte:created_at=t'],
  ])
  const t = Date.parse(String(b.ops[0].filtre.find((f) => f[0] === 'gte')?.[2]))
  assert.ok(Math.abs(Date.now() - 15 * 60 * 1000 - t) < 60_000)
  // fără IP: doar pe utilaj
  const fara = baza(); await Q.limitaEsecuriPin(fara.supabase, 101, null); assert.equal(fara.ops.length, 1)
})

Deno.test('limitaEsecuriPin: eroare / numărătoare nevalidă (NaN, null, -1, 1.5, Infinity, text) = { eroare }, nu „0” și nici „limită atinsă”', async () => {
  assert.deepEqual(await Q.limitaEsecuriPin(baza({ eroareNumar: true }).supabase, 101, '10.0.0.1'), { ok: false, eroare: true })
  for (const v of [NaN, null, -1, 1.5, Infinity, '3']) assert.deepEqual(await Q.limitaEsecuriPin(baza({ numar: () => v }).supabase, 101, '10.0.0.1'), { ok: false, eroare: true }, String(v))
})

Deno.test('rezervaIncercarePin: rândul numărat, fără PIN; id doar dacă scrierea e confirmată (eroare / id nevalid / excepție = null)', async () => {
  const b = baza()
  assert.equal(await Q.rezervaIncercarePin(b.supabase, { active_id: 101, ip: '10.0.0.1', ua: 'UA', qr_sursa: 'rompetrol', cantitate: 50 }), 55)
  assert.deepEqual(b.ops[0].date, {
    active_id: 101, pin_provided: null, sofer_id_match: null, cantitate_litri: 50, qr_sursa: 'rompetrol', rezultat: 'pin_invalid', alimentare_id: null,
    geolocation_lat: null, geolocation_lng: null, ip_address: '10.0.0.1', user_agent: 'UA', error_msg: 'no match',
  })
  assert.equal(await Q.rezervaIncercarePin(baza({ eroareInsert: true }).supabase, { active_id: 101, ip: null, ua: null }), null)
  for (const id of [null, undefined, '55', 1.5, NaN]) assert.equal(await Q.rezervaIncercarePin(baza({ idInsert: id }).supabase, { active_id: 101, ip: null, ua: null }), null, String(id))
  assert.equal(await Q.rezervaIncercarePin(baza({ arunca: true }).supabase, { active_id: 101, ip: null, ua: null }), null)
})

Deno.test('elibereazaRezervarePin: CAS pe rândul rezervat (id + pin_invalid + no match); true doar pentru exact un rând', async () => {
  for (const [motiv, msg] of [['ok', 'pin ok (rezervare)'], ['indisponibil', 'pin: verificarea a picat (rezervare)']] as const) {
    const b = baza()
    assert.equal(await Q.elibereazaRezervarePin(b.supabase, 55, motiv), true)
    assert.deepEqual(b.ops[0].date, { error_msg: msg })
    assert.deepEqual(b.ops[0].filtre.map((f) => `${f[1]}=${f[2]}`), ['id=55', 'rezultat=pin_invalid', 'error_msg=no match'])
  }
  for (const cfg of [{ eroareUpdate: true }, { randuriUpdate: [] }, { randuriUpdate: null }, { randuriUpdate: [{ id: 55 }, { id: 56 }] }, { arunca: true }]) {
    assert.equal(await Q.elibereazaRezervarePin(baza(cfg).supabase, 55, 'ok'), false, JSON.stringify(cfg))
  }
})

Deno.test('ipDin: primul din x-forwarded-for, curățat; lipsă = null', () => {
  assert.equal(Q.ipDin(new Request('http://x/', { headers: { 'x-forwarded-for': ' 10.0.0.1 , 172.16.0.1' } })), '10.0.0.1')
  assert.equal(Q.ipDin(new Request('http://x/')), null)
})

const DIR = new URL('.', import.meta.url)
const PERM = (() => {
  try { return Deno.permissions.querySync({ name: 'write', path: DIR }).state === 'granted' } catch { return false }
})()
if (!PERM) console.warn('[p1_qrPinLimita] mutanții SĂRIȚI: lipsește dreptul de scriere în supabase/functions/_shared')
Deno.test({ name: 'mutanți pe modulul comun: fiecare prins de proba lui; martorul (sursa curată) le trece pe toate', ignore: !PERM, fn: async () => {
  const src = Deno.readTextFileSync(new URL('./qrPinLimita.ts', import.meta.url)).replace(/\r\n/g, '\n')
  const inl = (din: string, in_: string) => { if (src.split(din).length !== 2) throw new Error(`mutant: „${din.slice(0, 60)}” nu apare exact o dată`); return src.replace(din, () => in_) }
  type M = typeof Q
  const probe: Record<string, (q: M) => Promise<boolean>> = {
    nanCaLimita: async (q) => (await q.limitaEsecuriPin(baza({ numar: () => NaN }).supabase, 101, '1')).eroare !== true,
    eroareCa0: async (q) => (await q.limitaEsecuriPin(baza({ eroareNumar: true }).supabase, 101, '1')).ok === true,
    rezervareFaraConfirmare: async (q) => (await q.rezervaIncercarePin(baza({ eroareInsert: true }).supabase, { active_id: 1, ip: null, ua: null })) !== null,
    eliberareFaraCas: async (q) => { const b = baza(); await q.elibereazaRezervarePin(b.supabase, 55, 'ok'); return !are(b.ops[0].filtre, 'error_msg', 'no match') },
    pinInJurnal: async (q) => { const b = baza(); await q.rezervaIncercarePin(b.supabase, { active_id: 1, ip: null, ua: null }); return (b.ops[0].date as Record<string, unknown>).pin_provided !== null },
  }
  const mutanti: Array<[string, string, string]> = [
    ['NaN tratat ca număr', inl('typeof n === "number" && Number.isSafeInteger(n) && n >= 0', 'typeof n === "number"'), 'nanCaLimita'],
    ['eroarea numărătorii = 0', inl('if (pu.error || pi.error || !numarValid(pu.count) || !numarValid(pi.count)) return { ok: false, eroare: true };', ''), 'eroareCa0'],
    ['rezervarea fără confirmarea scrierii', inl('if (error || !data || !Number.isSafeInteger(data.id)) return null;\n    return data.id;', 'return 1;'), 'rezervareFaraConfirmare'],
    ['eliberarea fără CAS pe „no match”', inl('.eq("rezultat", "pin_invalid").eq("error_msg", MSG_NUMARAT)\n      .select("id");', '.select("id");'), 'eliberareFaraCas'],
    ['PIN-ul în jurnal', inl('active_id: d.active_id, pin_provided: null,', 'active_id: d.active_id, pin_provided: "1234",'), 'pinInJurnal'],
  ]
  const incarca = async (text: string) => {
    const f = new URL(`./.mutant_qrpin_${crypto.randomUUID().slice(0, 8)}.ts`, import.meta.url)
    Deno.writeTextFileSync(f, text)
    try { return await import(f.href) as M } finally { Deno.removeSync(f) }
  }
  const martor = await incarca(src)
  for (const [nume, proba] of Object.entries(probe)) assert.equal(await proba(martor), false, `martorul are abatere pe ${nume}`)
  for (const [nume, text, proba] of mutanti) {
    assert.ok(text !== src, `${nume}: nu s-a aplicat`)
    let prins: boolean
    try { prins = await probe[proba](await incarca(text)) } catch (e) { throw new Error(`${nume}: probă INVALIDĂ: ${e}`) }
    assert.ok(prins, `${nume}: NEPRINS pe ${proba}`)
  }
} })
