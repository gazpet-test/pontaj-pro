// Local, in-memory PostgreSQL WASM only. No sockets, credentials, database connection or deployment.
// Reuses the real gate bodies / synthetic base from the reconciliation harness.
// E3/E3b/E4 lipsa are stamp-check stubs in that fixture; E2 and all five definition bodies are real.
// Requires PGlite >= 0.6 (older builds return an empty pg_locks and cannot exercise the runner guard).
// Run: node scripts/pglite/test_izometrie_porti_ordine_local.mjs
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { PGlite } from '@electric-sql/pglite'
import { construiestePortiReale } from './fixturi/porti_reale_e2.mjs'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const read = p => readFileSync(resolve(ROOT, p), 'utf8').replace(/\r/g, '')
const hash = t => createHash('md5').update(t, 'utf8').digest('hex')
const NAME = '20270202a_izometrie_porti_ordine_stabila'
const MIG = read(`supabase/migrations/${NAME}.sql`), REV = read(`supabase/revenire/${NAME}_ROLLBACK.sql`)
const DRY = read(`supabase/tests/${NAME}_dryrun.sql`)
const scalar = async (db, q) => Object.values((await db.query(q)).rows[0])[0]
const decl = 'CREATE OR REPLACE FUNCTION public.fn_izo_porti_definitii() RETURNS text\n    LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $f$'
const body = t => { const a = t.indexOf(decl) + decl.length; assert(a >= decl.length); return t.slice(a, t.indexOf('$f$;', a)) }
const old = body(REV), next = body(MIG)
// Independent contract, never use generator output as the expected value.
assert.equal(hash(old), 'ad3b94b0eb39955db07e6ec1bd5b5e8f')
assert.equal(next, old.replace('ORDER BY g.tgname)', 'ORDER BY g.tgname, g.tgrelid::regclass::text)')
  .replace('ORDER BY p.polname)', 'ORDER BY p.polname, p.polrelid::regclass::text)'))
assert.equal(hash(next), '4f206071f104bbd581c25fcbe4dbb5f4')

const { db } = await construiestePortiReale(PGlite, ROOT, `
  REVOKE ALL ON FUNCTION public.fn_izo_porti_definitii() FROM PUBLIC;
  GRANT EXECUTE ON FUNCTION public.fn_izo_porti_definitii() TO izo_registru_writer, izo_receptie_writer;`)
let checks = 0
const check = (v, msg) => { assert(v, msg); checks++; console.log('ok ' + msg) }
const lipsa = () => scalar(db, 'SELECT public.fn_izo_porti_lipsa()')
const definitions = () => scalar(db, `SELECT jsonb_build_array(public.fn_izo_porti_definitii(), public.fn_izo_porti_e3_definitii(),
  public.fn_izo_porti_e3b_definitii(), public.fn_izo_porti_e4_definitii(), public.fn_izo_porti_e4b_definitii())`)
const snapshot = () => scalar(db, `SELECT jsonb_build_object(
  'functii', (SELECT jsonb_agg(to_jsonb(p) ORDER BY p.oid) FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname IN ('public','auth','storage')),
  'comentarii', (SELECT jsonb_agg(to_jsonb(d) ORDER BY d.classoid,d.objoid,d.objsubid) FROM pg_description d),
  'triggere', (SELECT jsonb_agg(to_jsonb(t) ORDER BY t.oid) FROM pg_trigger t),
  'politici', (SELECT jsonb_agg(to_jsonb(p) ORDER BY p.oid) FROM pg_policy p))`)

// Real L15 query, one shared definition; temp objects excluded by its canonical perimeter.
const ag = read('scripts/amprenta_globala_v2.sql')
const cat = ag.split('-- >>> AG_CATALOG v2\n')[1].split('-- <<< AG_CATALOG v2')[0]
await db.exec(`CREATE FUNCTION pg_temp.ordine_catalog() RETURNS TABLE(familie text, eticheta text, amprenta text, detaliu text)
 LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp SET TimeZone = 'UTC' SET DateStyle = 'ISO, YMD'
 SET IntervalStyle = 'postgres' SET extra_float_digits = 1 SET bytea_output = 'hex' SET quote_all_identifiers = off
 SET standard_conforming_strings = on SET lc_monetary = 'C' AS $ag$ ${cat} $ag$;`)
const global = async () => (await db.query('SELECT familie, eticheta, amprenta FROM pg_temp.ordine_catalog() ORDER BY familie, eticheta')).rows
function differences(a, b) {
  const key = r => r.familie + '\t' + r.eticheta
  const before = new Map(a.map(r => [key(r), r.amprenta])), after = new Map(b.map(r => [key(r), r.amprenta]))
  return [...new Set([...before.keys(), ...after.keys()])].filter(k => before.get(k) !== after.get(k))
    .map(k => k + '\t' + (before.has(k) ? after.has(k) ? 'schimbat' : 'sters' : 'nou')).sort()
}
const expectedL15 = read(`supabase/tests/${NAME}.l15.obiecte.tsv`).split('\n').filter(l => l && !l.startsWith('#')).sort()

async function runner(text, { rollback = false, marker = true, plafond = true, globalTable = true, setup = '', staleTable = false } = {}) {
  const limit = rollback ? 2000 : 5000
  await db.exec(`SET transaction_timeout = ${limit};`)
  if (staleTable) await db.exec('CREATE TEMP TABLE ag_ina_0123456789abcdef (familie text);')
  await db.exec('BEGIN')
  const started = performance.now()
  try {
    if (marker) await db.query(`SELECT set_config('gazpet.livrare_migrare', '${NAME}${rollback ? '_ROLLBACK' : ''}:' || txid_current(), true)`)
    if (plafond) await db.query(`SELECT set_config('gazpet.plafon_tranzactie', '${limit}:' || txid_current(), true)`)
    if (globalTable && !staleTable) await db.exec('CREATE TEMP TABLE ag_ina_0123456789abcdef (familie text) ON COMMIT DROP;')
    if (globalTable) await db.query('SELECT count(*) FROM ag_ina_0123456789abcdef')
    if (setup) await db.exec(setup)
    const before = await global()
    await db.exec(text)
    const after = await global()
    assert.deepEqual(differences(before, after), expectedL15, 'L15: only the reviewed function changes')
    await db.exec('COMMIT')
    return { error: null, ms: performance.now() - started }
  } catch (e) {
    await db.exec('ROLLBACK')
    return { error: String(e.message || e), ms: performance.now() - started }
  } finally {
    if (staleTable) await db.exec('DROP TABLE ag_ina_0123456789abcdef;')
    await db.exec('RESET transaction_timeout;')
  }
}
async function reject(text, opts, reason, label) {
  const before = await snapshot(), result = await runner(text, opts)
  check(result.error !== null && reason.test(result.error), label + ': expected refusal: ' + result.error)
  assert.deepEqual(await snapshot(), before, label + ': no committed change')
  checks++
}

// Test assertion is identical for OLD, NEW and order mutants. OLD must FAIL equality.
// ROLLBACK also restores catalog order for every separate probe.
async function probe(kind, fnBody) {
  await db.exec('BEGIN')
  try {
    // Exercise heap/catalog order rather than an incidental index ordering of equal names.
    await db.exec('SET LOCAL enable_indexscan = off; SET LOCAL enable_bitmapscan = off;')
    await db.exec(`${decl}${fnBody}$f$;
      CREATE TEMP TABLE ordine_a(id integer); CREATE TEMP TABLE ordine_b(id integer);
      CREATE FUNCTION pg_temp.ordine_trigger() RETURNS trigger LANGUAGE plpgsql AS $f$ BEGIN RETURN NEW; END $f$;
      CREATE TRIGGER a0_izo_ordine_proba BEFORE INSERT ON ordine_a FOR EACH ROW EXECUTE FUNCTION pg_temp.ordine_trigger();
      CREATE TRIGGER a0_izo_ordine_proba BEFORE INSERT ON ordine_b FOR EACH ROW EXECUTE FUNCTION pg_temp.ordine_trigger();
      CREATE POLICY izo_ordine_proba ON ordine_a USING (true); CREATE POLICY izo_ordine_proba ON ordine_b USING (true);`)
    const catalog = kind === 'triggere' ? 'pg_trigger' : 'pg_policy'
    const filter = kind === 'triggere' ? "tgname = 'a0_izo_ordine_proba'" : "polname = 'izo_ordine_proba'"
    const physical = () => scalar(db, `SELECT string_agg(oid::text, ',' ORDER BY ctid) FROM ${catalog} WHERE ${filter}`)
    const beforePhysical = await physical()
    const before = await scalar(db, 'SELECT public.fn_izo_porti_definitii()')
    await db.exec(kind === 'triggere' ? 'ALTER TABLE ordine_a DISABLE TRIGGER a0_izo_ordine_proba;' : 'ALTER POLICY izo_ordine_proba ON ordine_a USING (false);')
    assert.notEqual(await scalar(db, 'SELECT public.fn_izo_porti_definitii()'), before, 'real semantic change must remain visible')
    await db.exec(kind === 'triggere' ? 'ALTER TABLE ordine_a ENABLE TRIGGER a0_izo_ordine_proba;' : 'ALTER POLICY izo_ordine_proba ON ordine_a USING (true);')
    assert.notEqual(await physical(), beforePhysical, 'physical tuple order must really change')
    const after = await scalar(db, 'SELECT public.fn_izo_porti_definitii()')
    console.log(`  ${kind} body=${hash(fnBody)} before=${before} after=${after}`)
    assert.equal(after, before, `ordine instabila ${kind}`)
  } finally { await db.exec('ROLLBACK') }
}

try {
  console.log(await scalar(db, 'SELECT version()'))
  assert.deepEqual(await lipsa(), [])
  for (const kind of ['triggere', 'politici']) {
    await assert.rejects(probe(kind, old), new RegExp('ordine instabila ' + kind))
    check(true, 'OLD fails the stability assertion: ' + kind)
    await probe(kind, next)
    check(true, 'NEW stable after physical rewrite, semantic changes detected: ' + kind)
  }
  const before = await snapshot()
  const definitionsBefore = await definitions()
  for (const [opts, re, label] of [
    [{ marker: false }, /garda start invalida/, 'missing runner marker'],
    [{ plafond: false }, /PLAFON_TRANZACTIE/, 'missing plafond marker'],
    [{ globalTable: false }, /AMPRENTA_GLOBALA_LIPSA/, 'missing global snapshot'],
    [{ staleTable: true }, /AMPRENTA_GLOBALA_LIPSA/, 'global table from previous transaction'],
    [{ setup: "COMMENT ON FUNCTION public.fn_izo_porti_e3_definitii() IS 'porti_e3=00000000000000000000000000000000';" }, /stampila/, 'wrong stamp'],
    [{ setup: 'ALTER FUNCTION public.fn_izo_porti_definitii() OWNER TO izo_registru_writer;' }, /proprietati neasteptate/, 'wrong owner PRE'],
    [{ setup: `${decl}${old}\n-- drift\n$f$;` }, /corp neasteptat/, 'wrong old body'],
    [{ setup: 'GRANT SELECT ON public.izo_documente_intrare TO anon;' }, /stampila|porti neverzi/, 'catalog drift'],
  ]) await reject(MIG, opts, re, label)
  await reject(REV, { rollback: true }, /corp neasteptat/, 'rollback before apply')

  const applied = await runner(MIG)
  assert.equal(applied.error, null)
  check(applied.ms < 5000, `apply incl. two L15 catalog reads: ${applied.ms.toFixed(1)} ms < 5000 (PGlite, not production)`)
  assert.deepEqual(await lipsa(), [])
  const after = await snapshot()
  const definitionsAfter = await definitions()
  assert.notEqual(definitionsAfter[0], definitionsBefore[0])
  assert.notEqual(definitionsAfter[4], definitionsBefore[4])
  assert.deepEqual(definitionsAfter.slice(1, 4), definitionsBefore.slice(1, 4))
  check(true, 'E2a / E4b fingerprints change; E3 / E3b / E4 stay identical')
  const target = rows => rows.functii.find(p => p.proname === 'fn_izo_porti_definitii')
  const { prosrc: oldSrc, ...oldMeta } = target(before), { prosrc: newSrc, ...newMeta } = target(after)
  assert.equal(oldSrc, old); assert.equal(newSrc, next); assert.deepEqual(newMeta, oldMeta)
  check(true, 'exact body and all pg_proc metadata / ACL preserved')
  await reject(MIG, {}, /corp neasteptat/, 'repeat apply')
  await db.exec(DRY)
  assert.deepEqual(await snapshot(), after)
  check(true, 'dry-run semantic probes passed; ROLLBACK left original state')
  for (const [opts, re, label] of [
    [{ marker: false }, /garda start invalida/, 'rollback missing marker'],
    [{ globalTable: false }, /AMPRENTA_GLOBALA_LIPSA/, 'rollback missing global snapshot'],
    [{ setup: "COMMENT ON FUNCTION public.fn_izo_porti_e4b_definitii() IS 'bad';" }, /stampila/, 'rollback wrong stamp'],
  ]) await reject(REV, { ...opts, rollback: true }, re, label)
  const reverted = await runner(REV, { rollback: true })
  assert.equal(reverted.error, null)
  assert.deepEqual(await snapshot(), before)
  check(true, `rollback restores all functions/comments/ACL/stamps: ${reverted.ms.toFixed(1)} ms`)

  // Postcondition mutants: hash unchanged so missing ORDER BY is refused even before behavioral proof.
  for (const [a, b, label] of [
    ['ORDER BY g.tgname, g.tgrelid::regclass::text)', 'ORDER BY g.tgname)', 'trigger order'],
    ['ORDER BY p.polname, p.polrelid::regclass::text)', 'ORDER BY p.polname)', 'policy order'],
  ]) {
    await reject(MIG.replace(a, b), {}, /corp neasteptat/, 'mutant ' + label)
    // Install the mutant body directly: the behavioral oracle must fail independently of MD5 guards/stamps.
    await assert.rejects(probe(label.startsWith('trigger') ? 'triggere' : 'politici', next.replace(a, b)), /ordine instabila/)
    check(true, 'behavioral oracle catches mutant independently of MD5 guards: ' + label)
  }
  for (const f of ['fn_izo_porti_definitii', 'fn_izo_porti_e4b_definitii']) {
    const line = MIG.split('\n').find(l => l.startsWith("  EXECUTE format('COMMENT ON FUNCTION public." + f + '()'))
    assert(line)
    await reject(MIG.replace(line, ''), {}, /stampila/, 'mutant skip recompute ' + f)
  }
  await reject(MIG.replace('DO $post$', 'ALTER FUNCTION public.fn_izo_porti_definitii() OWNER TO izo_registru_writer;\nDO $post$'), {}, /metadate \/ owner \/ ACL schimbate/, 'mutant wrong owner POST')
  await reject(MIG.replace('DO $post$', "GRANT EXECUTE ON FUNCTION public.fn_izo_porti_definitii() TO anon;\nDO $post$"), {}, /metadate \/ owner \/ ACL schimbate/, 'mutant wrong ACL POST')
  await reject(MIG.replace('DO $post$', "COMMENT ON FUNCTION public.handle_new_user() IS 'unreviewed';\nDO $post$"), {}, /alta functie sau alt comentariu/, 'mutant unrelated comment')
  await reject(MIG.replace('DO $post$', 'CREATE TABLE public.ordine_neanalizata(id integer);\nDO $post$'), {}, /L15: only the reviewed function changes/, 'mutant unrelated table (real global L15)')
  assert.equal((await runner(MIG)).error, null)
  assert.deepEqual(await snapshot(), after)
  check(true, 're-apply produces exactly the initial applied state')
  await reject(REV.replace("  EXECUTE format('COMMENT ON FUNCTION public.fn_izo_porti_e4b_definitii() IS %L', 'porti_e4b=' || public.fn_izo_porti_e4b_definitii());", ''), { rollback: true }, /stampila/, 'rollback mutant missing stamp')
  await reject(REV.replace('DO $post$', 'ALTER FUNCTION public.fn_izo_porti_definitii() OWNER TO izo_registru_writer;\nDO $post$'), { rollback: true }, /metadate \/ owner \/ ACL schimbate/, 'rollback mutant wrong owner')
  console.log(`PASS ${checks} checks; PGlite only. Timers/concurrency/full production schema not certified.`)
} finally { await db.close() }
