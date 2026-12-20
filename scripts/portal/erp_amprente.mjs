// Generatorul constantelor C_AMPRENTE_ERP din poarta caii ERP (supabase/migrations/20270307a_portal_calea_erp.sql): aplica F1a + F1c + migrarea
// pe baza de proba PGlite (fara postconditii), calculeaza pentru fiecare functie din listele c_redef / c_dep ale portii
// md5(corp | DEFINER | proprietar | configuratie | volatilitate) (formula portilor F1 / F1c) si rescrie constantele intre marcajele C_AMPRENTE_ERP.
// Se ruleaza dupa ORICE schimbare de corp / metadate a unei functii din liste (altfel postconditia migrarii refuza):
//   node scripts/portal/erp_amprente.mjs            (scrie in migrare)
//   node scripts/portal/erp_amprente.mjs --verifica (doar compara; cod 1 la diferenta)
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { ROOT, bazaF1c, aplicaMig } from '../pglite/portal_erp_baza.mjs'

const F = join(ROOT, 'supabase/migrations/20270307a_portal_calea_erp.sql')
const brut = readFileSync(F, 'utf8')
const mig = brut.replace(/\r/g, '')
const fara = mig.slice(0, mig.indexOf('-- --- 7. Postconditii'))
const db = await bazaF1c('')
try { await aplicaMig(db, fara) } catch (e) { console.log('EROARE la aplicare', e.message); process.exit(2) }
const bloc = mig.slice(mig.indexOf('  c_redef CONSTANT text[]'), mig.indexOf('  -- C_AMPRENTE_ERP inceput'))
const lista = bloc.match(/'public\.[^']+'/g).map(s => s.slice(1, -1))
const out = {}
for (const s of lista) {
  const r = (await db.query(`SELECT md5(replace(p.prosrc, chr(13), '') || '|' || p.prosecdef::text || '|' || pg_get_userbyid(p.proowner) || '|'
    || coalesce(p.proconfig::text, '') || '|' || p.provolatile::text) AS m FROM pg_proc p WHERE p.oid = to_regprocedure($1)`, [s])).rows[0]
  if (!r || !r.m) { console.log('LIPSA', s); process.exit(2) }
  out[s] = r.m
}
const json = '{' + Object.keys(out).sort().map(k => `"${k}":"${out[k]}"`).join(',\n    ') + '}'
const a = mig.indexOf('  -- C_AMPRENTE_ERP inceput\n'), b = mig.indexOf('  -- C_AMPRENTE_ERP sfarsit')
const nou = mig.slice(0, a) + `  -- C_AMPRENTE_ERP inceput\n  c_amprente CONSTANT jsonb := '${json}'::jsonb;\n` + mig.slice(b)
if (process.argv.includes('--verifica')) {
  console.log(nou === mig ? `OK ${Object.keys(out).length} amprente = constantele din migrare` : 'DIFERENTA: constantele C_AMPRENTE_ERP nu corespund')
  process.exit(nou === mig ? 0 : 1)
}
// pastreaza finalurile de linie ale fisierului de pe disc (CRLF in checkout-ul Windows, LF in depozit)
writeFileSync(F, brut.includes('\r\n') ? nou.replace(/\n/g, '\r\n') : nou)
console.log(Object.keys(out).length, 'amprente scrise')
