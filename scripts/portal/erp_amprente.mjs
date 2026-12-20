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
// revenirea: md5 al corpului portii ERP (verificarea derivei inaintea oricarei schimbari). Corpul portii nu contine el insusi amprentele
// celorlalte functii decat prin constanta de mai sus, deci se calculeaza pe migrarea cu constantele NOI.
const db2 = await bazaF1c('')
try { await aplicaMig(db2, nou.slice(0, nou.indexOf('-- --- 7. Postconditii'))) } catch (e) { console.log('EROARE la aplicare (2)', e.message); process.exit(2) }
const md5Poarta = (await db2.query(`SELECT md5(replace(p.prosrc, chr(13), '')) AS m FROM pg_proc p WHERE p.oid = to_regprocedure('public.fn_portal_porti_lipsa_erp()')`)).rows[0].m
const FR = join(ROOT, 'supabase/revenire/20270307a_portal_calea_erp_ROLLBACK.sql')
const brutR = readFileSync(FR, 'utf8'), rev = brutR.replace(/\r/g, '')
const ra = rev.indexOf('       -- C_MD5_POARTA_ERP inceput\n'), rb = rev.indexOf('       -- C_MD5_POARTA_ERP sfarsit')
if (ra < 0 || rb < 0) { console.log('marcajele C_MD5_POARTA_ERP lipsesc din revenire'); process.exit(2) }
const nouR = rev.slice(0, ra) + `       -- C_MD5_POARTA_ERP inceput\n       '${md5Poarta}'\n` + rev.slice(rb)
if (process.argv.includes('--verifica')) {
  const ok = nou === mig && nouR === rev
  console.log(ok ? `OK ${Object.keys(out).length} amprente = constantele din migrare; md5 poarta ERP = constanta din revenire`
    : `DIFERENTA: ${nou !== mig ? 'C_AMPRENTE_ERP ' : ''}${nouR !== rev ? 'C_MD5_POARTA_ERP' : ''}`)
  process.exit(ok ? 0 : 1)
}
// pastreaza finalurile de linie ale fisierelor de pe disc (CRLF in checkout-ul Windows, LF in depozit)
writeFileSync(F, brut.includes('\r\n') ? nou.replace(/\n/g, '\r\n') : nou)
writeFileSync(FR, brutR.includes('\r\n') ? nouR.replace(/\n/g, '\r\n') : nouR)
console.log(Object.keys(out).length, 'amprente scrise; md5 poarta ERP', md5Poarta)
