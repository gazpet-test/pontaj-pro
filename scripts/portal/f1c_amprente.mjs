// Generatorul constantelor C_AMPRENTE_F1C din poarta F1c (supabase/migrations/20270306b_portal_f1c_login_conturi.sql):
// aplica F1a + migrarea F1c pe baza de proba PGlite (fara jobul cron si fara postconditii), calculeaza pentru fiecare functie F1c din listele
// portii (si fn_portal_angajat_curent, redefinita) md5(corp | DEFINER | proprietar | configuratie | volatilitate) si rescrie constantele
// intre marcajele C_AMPRENTE_F1C. Se ruleaza dupa ORICE schimbare de corp / metadate a unei functii F1c (altfel postconditia refuza):
//   node scripts/portal/f1c_amprente.mjs            (scrie in migrare)
//   node scripts/portal/f1c_amprente.mjs --verifica (doar compara; cod 1 la diferenta)
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { ROOT, bazaF1a, aplicaF1a, aplicaMig } from '../pglite/portal_f1c_baza.mjs'

const F = join(ROOT, 'supabase/migrations/20270306b_portal_f1c_login_conturi.sql')
const mig = readFileSync(F, 'utf8').replace(/\r/g, '')
const fara = mig.slice(0, mig.indexOf('-- --- 10. Jobul de reconciliere'))
const db = await bazaF1a()
await aplicaF1a(db)
try { await aplicaMig(db, fara) } catch (e) { console.log('EROARE la aplicare', e.message); process.exit(2) }
const bloc = mig.slice(mig.indexOf('c_teren CONSTANT text[]'), mig.indexOf('-- C_AMPRENTE_F1C inceput'))
const lista = ['public.fn_portal_angajat_curent()', ...bloc.slice(0, bloc.indexOf('c_tabele')).match(/'public\.[^']+'/g).map(s => s.slice(1, -1))]
const out = {}
for (const s of lista) {
  if (s === 'public.fn_portal_porti_lipsa_f1c()') continue
  const r = (await db.query(`SELECT md5(replace(p.prosrc, chr(13), '') || '|' || p.prosecdef::text || '|' || pg_get_userbyid(p.proowner) || '|'
    || coalesce(p.proconfig::text, '') || '|' || p.provolatile::text) AS m FROM pg_proc p WHERE p.oid = to_regprocedure($1)`, [s])).rows[0]
  if (!r || !r.m) { console.log('LIPSA', s); process.exit(2) }
  out[s] = r.m
}
const json = '{' + Object.keys(out).sort().map(k => `"${k}":"${out[k]}"`).join(',\n    ') + '}'
const a = mig.indexOf('  -- C_AMPRENTE_F1C inceput\n'), b = mig.indexOf('  -- C_AMPRENTE_F1C sfarsit')
const nou = mig.slice(0, a) + `  -- C_AMPRENTE_F1C inceput\n  c_amprente CONSTANT jsonb := '${json}'::jsonb;\n` + mig.slice(b)
if (process.argv.includes('--verifica')) {
  console.log(nou === mig ? `OK ${Object.keys(out).length} amprente = constantele din migrare` : 'DIFERENTA: constantele C_AMPRENTE_F1C nu corespund corpurilor')
  process.exit(nou === mig ? 0 : 1)
}
writeFileSync(F, nou)
console.log(Object.keys(out).length, 'amprente scrise')
