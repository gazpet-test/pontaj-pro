// Generatorul constantelor migrarii 20270307b (Probe teren, deschiderea pentru rolul teren) si ale revenirii ei, calculate pe baza de proba
// PGlite (scripts/pglite/probe_teren_opt_in_baza.mjs: obiectele REALE ale E1 / E2a / caii ERP, aplicate prin runner):
//   C_PREFLIGHT (migrarea): c_inainte = amprenta (corp | DEFINER | proprietar | configuratie | volatilitate, formula portilor F1 / F1c / ERP)
//     a celor 7 RPC-uri redefinite si a dependentelor, INAINTE de migrare; c_politici = amprenta politicilor de citire ale lui authenticated
//     pe cele 9 tabele citite (direct sau prin v_probe_raport) + definitia vederii v_probe_raport (aceleasi expresii ca preflight-ul);
//   C_AMPRENTE_PROBE (poarta): amprenta functiilor noi / redefinite + dependentele, DUPA migrare; c_vedere;
//   C_INAINTE_REV (revenirea) = c_inainte; C_MD5_POARTA_PROBE (revenirea) = md5 al corpului portii Probe cu constantele noi.
// Se ruleaza dupa ORICE schimbare a unei functii din liste:
//   node scripts/portal/probe_amprente.mjs            (scrie in migrare si in revenire)
//   node scripts/portal/probe_amprente.mjs --verifica (doar compara; cod 1 la diferenta)
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { ROOT, bazaProbe, aplicaMig, faraPost } from '../pglite/probe_teren_opt_in_baza.mjs'

const REDEF = ['public.fn_probe_creeaza_teren(bigint, bigint, text, text, text, bigint, text, text, text)',
  'public.fn_probe_porneste(bigint, jsonb, numeric, text, text)', 'public.fn_probe_citire(bigint, numeric, text, jsonb, text, boolean, text, text)',
  'public.fn_probe_schimba_faza(bigint, text, numeric, text, jsonb, text, boolean, text, text)',
  'public.fn_probe_opreste_utilaj(bigint, bigint, numeric, text, text, text, jsonb, text, boolean, text)',
  'public.fn_probe_inchide(bigint, text, numeric, text, jsonb, text, text)',
  'public.fn_probe_completeaza_executie(bigint, bigint, numeric, text, text, text, timestamp with time zone, text, text)']
export const DEP = ['public.probe_teren_drept(boolean)', 'public.probe_teren_scrie(text, bigint, jsonb, text)',
  'public.probe_teren_scrie_e1(text, bigint, jsonb, text)', 'public.probe_teren_poza(bigint, text, text)',
  'public.probe_teren_bord(bigint, numeric, boolean, text)', 'public.probe_teren_referinta_exista(text, bigint)',
  'public.probe_teren_bazin(bigint)', 'public.probe_teren_norma(bigint)', 'public.probe_teren_statii_externe(bigint)',
  'public.probe_teren_protejeaza()', 'public.probe_teren_faze_guard()', 'public.fn_portal_sesiune_valida(uuid)', 'public.fn_portal_jwt_sesiune()',
  'public.fn_teren_eligibil(uuid)', 'public.fn_portal_angajat_eligibil(integer)', 'public.fn_executie_acces_nerestrans()',
  'public.fn_executie_acces_proprii_citire()', 'public.fn_executie_acces_nerestrans_cont(uuid)', 'public.fn_executie_acces_lista_cont(uuid, boolean)',
  'public.fn_are_acces_ofertare()']
export const NOI = ['public.probe_teren_acces(boolean)', 'public.fn_probe_teren_proiecte()', 'public.fn_probe_teren_active()',
  'public.fn_probe_teren_tronsoane(bigint)', 'public.fn_probe_teren_calcule(bigint)', 'public.fn_probe_teren_referinte(text)',
  'public.fn_probe_teren_stare(bigint)']
export const TABELE = ['contracte_terti', 'executie_proiecte', 'executie_tronsoane', 'logistica_active', 'probe_calcule', 'probe_exec_utilaje',
  'probe_log_executie', 'probe_log_utilaje', 'probe_oferte']

const AMPRENTA = `SELECT md5(replace(p.prosrc, chr(13), '') || '|' || p.prosecdef::text || '|' || pg_get_userbyid(p.proowner) || '|'
  || coalesce(p.proconfig::text, '') || '|' || p.provolatile::text) AS m FROM pg_proc p WHERE p.oid = to_regprocedure($1)`
// aceleasi expresii ca preflight-ul migrarii (testul static le compara textual)
export const POLITICI_SQL = `SELECT md5(coalesce(string_agg(po.polname::text || '|' || po.polcmd::text || '|' || po.polpermissive::text || '|'
                   || coalesce(pg_get_expr(po.polqual, po.polrelid), ''), chr(30) ORDER BY po.polname COLLATE "C"), '')
                 || '#' || c.relrowsecurity::text || c.relforcerowsecurity::text) AS m
        FROM pg_class c LEFT JOIN pg_policy po ON po.polrelid = c.oid AND po.polcmd IN ('r', '*')
          AND (0::oid = ANY (po.polroles) OR 'authenticated'::regrole = ANY (po.polroles))
       WHERE c.oid = to_regclass('public.' || $1) GROUP BY c.relrowsecurity, c.relforcerowsecurity`
export const VEDERE_PRE_SQL = `SELECT md5(pg_get_viewdef('public.v_probe_raport'::regclass) || '|' || coalesce(c.reloptions::text, '')) AS m
        FROM pg_class c WHERE c.oid = 'public.v_probe_raport'::regclass`
export const VEDERE_POARTA_SQL = `SELECT md5(pg_get_viewdef(c.oid) || '|' || coalesce(c.reloptions::text, '') || '|' || pg_get_userbyid(c.relowner)) AS m
           FROM pg_class c WHERE c.oid = to_regclass('public.v_probe_raport')`

async function amprente(db, lista) {
  const out = {}
  for (const s of lista) {
    const r = (await db.query(AMPRENTA, [s])).rows[0]
    if (!r || !r.m) throw new Error('LIPSA ' + s)
    out[s] = r.m
  }
  return out
}
const jsonConst = o => '{' + Object.keys(o).sort().map(k => `"${k}":"${o[k]}"`).join(',\n    ') + '}'
function inlocuiesteBloc(text, inceput, sfarsit, nou) {
  const a = text.indexOf(inceput), b = text.indexOf(sfarsit)
  if (a < 0 || b < 0 || text.indexOf(inceput, a + 1) >= 0 || b < a) throw new Error('marcaj lipsa / dublu: ' + inceput.trim())
  return text.slice(0, a) + inceput + nou + text.slice(b)
}

const F = join(ROOT, 'supabase/migrations/20270307b_probe_teren_opt_in_teren.sql')
const FR = join(ROOT, 'supabase/revenire/20270307b_probe_teren_opt_in_teren_ROLLBACK.sql')
export async function genereaza() {
  const brut = readFileSync(F, 'utf8'), mig = brut.replace(/\r/g, '')
  const brutR = readFileSync(FR, 'utf8'), rev = brutR.replace(/\r/g, '')
  // 1. INAINTE: baza fara migrare
  const db0 = await bazaProbe()
  const inainte = await amprente(db0, [...REDEF, ...DEP])
  const politici = {}
  for (const t of TABELE) politici[t] = (await db0.query(POLITICI_SQL, [t])).rows[0].m
  politici.v_probe_raport = (await db0.query(VEDERE_PRE_SQL)).rows[0].m
  let nou = inlocuiesteBloc(mig, '  -- C_PREFLIGHT inceput\n', '  -- C_PREFLIGHT sfarsit',
    `  c_inainte CONSTANT jsonb := '${jsonConst(inainte)}'::jsonb;\n  c_politici CONSTANT jsonb := '${jsonConst(politici)}'::jsonb;\n`)
  // 2. DUPA: migrarea fara postconditii (constantele portii inca vechi; amprentele functiilor nu depind de ele)
  const db1 = await bazaProbe()
  await aplicaMig(db1, faraPost(nou))
  const dupa = await amprente(db1, [...NOI, ...REDEF, ...DEP])
  const vedere = (await db1.query(VEDERE_POARTA_SQL)).rows[0].m
  nou = inlocuiesteBloc(nou, '  -- C_AMPRENTE_PROBE inceput\n', '  -- C_AMPRENTE_PROBE sfarsit',
    `  c_amprente CONSTANT jsonb := '${jsonConst(dupa)}'::jsonb;\n  c_vedere CONSTANT text := '${vedere}';\n`)
  // 3. md5 al corpului portii cu constantele noi (pentru verificarea derivei din revenire)
  const db2 = await bazaProbe()
  await aplicaMig(db2, faraPost(nou))
  const md5Poarta = (await db2.query(`SELECT md5(replace(p.prosrc, chr(13), '')) AS m FROM pg_proc p WHERE p.oid = to_regprocedure('public.fn_portal_porti_lipsa_probe()')`)).rows[0].m
  let nouR = inlocuiesteBloc(rev, '       -- C_MD5_POARTA_PROBE inceput\n', '       -- C_MD5_POARTA_PROBE sfarsit', `       '${md5Poarta}'\n`)
  nouR = inlocuiesteBloc(nouR, '  -- C_INAINTE_REV inceput\n', '  -- C_INAINTE_REV sfarsit', `  c_inainte CONSTANT jsonb := '${jsonConst(inainte)}'::jsonb;\n`)
  return { brut, mig, nou, brutR, rev, nouR, inainte, dupa, politici, vedere, md5Poarta }
}

if (process.argv[1] && process.argv[1].replace(/\\/g, '/').endsWith('scripts/portal/probe_amprente.mjs')) {
  let g
  try { g = await genereaza() } catch (e) { console.log('EROARE', e.message); process.exit(2) }
  if (process.argv.includes('--verifica')) {
    const ok = g.nou === g.mig && g.nouR === g.rev
    console.log(ok ? `OK ${Object.keys(g.inainte).length} amprente inainte, ${Object.keys(g.dupa).length} dupa, ${Object.keys(g.politici).length} politici = constantele; md5 poarta Probe = constanta din revenire`
      : `DIFERENTA: ${g.nou !== g.mig ? 'migrare ' : ''}${g.nouR !== g.rev ? 'revenire' : ''}`)
    process.exit(ok ? 0 : 1)
  }
  writeFileSync(F, g.brut.includes('\r\n') ? g.nou.replace(/\n/g, '\r\n') : g.nou)
  writeFileSync(FR, g.brutR.includes('\r\n') ? g.nouR.replace(/\n/g, '\r\n') : g.nouR)
  console.log(Object.keys(g.inainte).length, 'inainte,', Object.keys(g.dupa).length, 'dupa; md5 poarta Probe', g.md5Poarta)
}
