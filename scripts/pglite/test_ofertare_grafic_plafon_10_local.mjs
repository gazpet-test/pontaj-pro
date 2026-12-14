// Proba locală pentru 20270218a (plafon pe cerere ≤ 10 $): apply → refuz la reaplicare → revenire (refuz cu cerere > 5, apoi reușită) → re-apply,
// plus refuzul pe o constrângere NOT VALID. Rulare (din rădăcina repo-ului): node scripts/pglite/test_ofertare_grafic_plafon_10_local.mjs
//   (PGLITE_DIR=<folder cu node_modules/@electric-sql/pglite 0.4.x>, implicit .tmp/pglite). NU atinge nicio bază reală.
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
const { PGlite } = await import(pathToFileURL(resolve(process.env.PGLITE_DIR || '.tmp/pglite', 'node_modules/@electric-sql/pglite/dist/index.js')).href)
const MIG = readFileSync('supabase/migrations/20270218a_ofertare_grafic_plafon_10.sql', 'utf8')
const REV = readFileSync('supabase/revenire/20270218a_ofertare_grafic_plafon_10_ROLLBACK.sql', 'utf8')
const def = async db => (await db.query(`SELECT pg_get_constraintdef(oid) d, convalidated v FROM pg_constraint WHERE conname = 'ofertare_grafic_coada_plafon_ck'`)).rows[0]
const refuza = async (db, sql, ce) => {
  try { await db.exec(sql) } catch (e) { await db.exec('ROLLBACK').catch(() => {}); if (!String(e.message).includes(ce)) throw e; return }
  throw new Error('trebuia refuzat: ' + ce)
}
const nou = async (notValid = false) => {
  const db = new PGlite()
  await db.exec(`CREATE TABLE public.ofertare_grafic_coada (id bigint PRIMARY KEY, plafon_usd numeric(10,2) NOT NULL DEFAULT 5);
    INSERT INTO public.ofertare_grafic_coada VALUES (1, 5), (2, 5);
    ALTER TABLE public.ofertare_grafic_coada ADD CONSTRAINT ofertare_grafic_coada_plafon_ck CHECK (plafon_usd > 0 AND plafon_usd <= 5)${notValid ? ' NOT VALID' : ''};`)
  return db
}
const ok = (c, m) => { if (!c) throw new Error('ESUAT: ' + m); console.log('OK ', m) }
const are = async (db, n) => { const r = await def(db); return r.d.includes(`<= (${n})`) && r.v }

const db = await nou()
await db.exec(MIG); ok(await are(db, 10), 'apply: CHECK ≤ 10, validat')
await refuza(db, MIG, 'nu e cea din 20270215a'); ok(await are(db, 10), 'reaplicarea refuzată, starea neschimbată')
await db.exec('UPDATE public.ofertare_grafic_coada SET plafon_usd = 10 WHERE id = 2'); ok(true, 'o cerere poate avea 10 $')
await refuza(db, 'UPDATE public.ofertare_grafic_coada SET plafon_usd = 10.01 WHERE id = 2', 'violates check'); ok(true, 'peste 10 $ refuzat de CHECK')
await refuza(db, REV, 'peste 5'); ok(await are(db, 10), 'revenirea refuzată cât există o cerere peste 5 $')
await db.exec('UPDATE public.ofertare_grafic_coada SET plafon_usd = 5 WHERE id = 2')
await db.exec(REV); ok(await are(db, 5), 'revenirea: CHECK ≤ 5, validat')
await refuza(db, REV, 'nu e cea din 20270218a'); ok(await are(db, 5), 'a doua revenire refuzată')
await db.exec(MIG); ok(await are(db, 10), 're-apply după revenire')
const db2 = await nou(true)
await refuza(db2, MIG, 'nu e cea din 20270215a'); ok(!(await def(db2)).v, 'constrângere NOT VALID cu aceeași expresie: migrarea refuză')
console.log('PROBA_20270218A OK')
