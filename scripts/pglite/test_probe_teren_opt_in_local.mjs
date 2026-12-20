// Proba LOCALA a migrarii 20270307b (Probe teren: deschiderea opt-in pentru rolul teren) pe PGlite 0.4.x (PostgreSQL 17.5) - NU atinge nicio
// baza reala. Baza: scripts/pglite/probe_teren_opt_in_baza.mjs (postgres NOSUPERUSER, roluri Supabase, F1a + F1c + calea ERP prin runner,
// migrarile Probe REALE 20261114a / 20261115a, politicile de productie din dump-ul clonei 177).
// Asteptarile vin din brief (rocky_probe_teren_opt_in, cazurile a-j) si din RLS-ul de AZI (oracolul independent: aceleasi citiri directe pe
// tabele pe care le face azi ecranul, cu rolul authenticated si politicile reale), nu din codul testat (L25).
// Sectiuni (--sectiune t0,t1,...; implicit toate):
//   t0  validatorul runnerului; refuzurile migrarii (fara marcaj / fara 20270307a / ACL schimbat / politica schimbata / a doua aplicare)
//   t1  drepturile, poarta Probe = poarta ERP dinainte, amprentele (generator), paritatea cu dump-ul de productie
//   t3  comportamentul (VERIF): a) paritate ERP, b) teren cu sesiune, c) sesiune expirata, d) fara modul, e) fisa incetata / cont banat,
//       f) viewer, g) anon / service_role, h) teren fara tabele, j) izolarea pe proiect, + calea teren pe rolul authenticated
//   t4  revenirea: aplicare -> date -> revenire -> stare identica (datele raman) -> reaplicare; deriva -> refuz
//   t5  MUTANTI ai migrarii: fiecare prins de comportament (aplicat fara postconditii) SI / SAU de poarta / postconditie (aplicat intreg)
// Concurenta reala (doua sesiuni, cazul i): scripts/portal/test_probe_concurenta_pg17.sh (fixture-ul il scrie --scrie-fixture).
// Rulare (din radacina; python3 in PATH pentru validator): npm install --prefix .tmp/pglite @electric-sql/pglite@0.4 && node scripts/pglite/test_probe_teren_opt_in_local.mjs
import { execFileSync } from 'node:child_process'
import { randomUUID, randomBytes } from 'node:crypto'
import { join } from 'node:path'
import { writeFileSync } from 'node:fs'
import { ROOT, MIG, REV, F_MIG, F_REV, bazaProbe, aplicaMig, revino, faraPost, fixturaPG } from './probe_teren_opt_in_baza.mjs'

const arg = n => { const i = process.argv.indexOf(n); return i >= 0 ? process.argv[i + 1] : null }
const SECTIUNI = (arg('--sectiune') || 't0,t1,t3,t4,t5').split(',')
const ruleaza = s => SECTIUNI.includes(s)
let esec = 0, nrOk = 0
const ok = (cond, msg) => { if (cond) { nrOk++; console.log('  OK  ' + msg) } else { esec++; console.log('  NU  ' + msg) } }
const egal = (a, b) => JSON.stringify(a) === JSON.stringify(b)

const validator = fisier => {
  try {
    const o = execFileSync('bash', ['-c', 'exec python3 "$@"', '_', join(ROOT, 'scripts/livrare_validator.py'), fisier, 'reg_0123456789abcdef'],
      { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
    return { ok: true, out: o.trim() }
  } catch (e) { return { ok: false, out: String(e.stderr || e.message).trim() } }
}

import { P, CONTURI, DATE_IDENTITATI, DATE_PROBE } from './probe_teren_opt_in_date.mjs'

const hex = n => randomBytes(n).toString('hex')
const q = async (db, sql, p) => { await db.exec('RESET ROLE'); return (await db.query(sql, p)).rows }
const val = async (db, sql, p) => { const r = (await q(db, sql, p))[0]; return r ? Object.values(r)[0] : undefined }
async function caRol(db, rol, uid, sid, sql, params) {
  await db.exec(`RESET ROLE; BEGIN; ${rol ? `SET LOCAL ROLE ${rol};` : ''}`)
  if (uid) {
    await db.query(`SELECT set_config('request.jwt.claim.sub', $1, true)`, [uid])
    await db.query(`SELECT set_config('request.jwt.claims', $1, true)`, [JSON.stringify(sid ? { sub: uid, session_id: sid } : { sub: uid })])
  }
  try { const r = await db.query(sql, params); await db.exec('COMMIT'); return { rows: r.rows } }
  catch (e) { await db.exec('ROLLBACK'); return { err: e.code || 'X', msg: e.message } }
}
const rez = r => r.err ? r : r.rows[0]?.r
const srv = (db, sql, p) => caRol(db, 'service_role', null, null, sql, p)
const refuzat = r => r?.err === '42501' && /pt_acces/.test(r.msg || '')
const faraDrept = r => r?.err === '42501' && /permission denied/.test(r.msg || '')

// contul teren: activare C (cod pe hartie emis de HR, o data pe cont si baza) + login + sesiune pornita (fluxul F1c real); un login nou
// incrementeaza versiunea contului, deci sesiunile vechi ale contului cad (F1c)
const DISPOZITIVE = new WeakMap()
async function intraTeren(db, k, pin = '583920') {
  const [, emp, nume] = CONTURI.find(c => c[0] === k)
  const uid = P[k]
  if (!DISPOZITIVE.has(db)) DISPOZITIVE.set(db, {})
  const disp = DISPOZITIVE.get(db)
  let e = null, a = null
  if (!disp[k]) {
    e = rez(await caRol(db, 'authenticated', P.H1, null, `SELECT public.fn_portal_activare_emite($1, 'hartie') AS r`, [emp]))
    const cheie = hex(32)
    a = rez(await srv(db, 'SELECT public.fn_portal_activare_confirma($1, $2, $3, $4, $5, $6) AS r', [nume, null, e?.cod, cheie, pin, hex(32)]))
    if (a?.ok) disp[k] = { id: a.dispozitiv_id, cheie }
  }
  const d = disp[k]
  const l = d ? rez(await srv(db, 'SELECT public.fn_portal_login($1, $2, $3, $4, $5) AS r', [d.id, d.cheie, nume, pin, hex(32)])) : null
  const sid = randomUUID()
  const p = l?.ok ? rez(await caRol(db, 'teren', uid, sid, 'SELECT public.fn_portal_sesiune_porneste($1) AS r', [l.tichet])) : null
  if (p?.ok !== true) throw new Error('intraTeren ' + k + ': ' + JSON.stringify({ e, a, l, p }))
  return { uid, sid }
}

// apelurile celor 13 functii ale lui teren (+ completarea) cu argumente plauzibile; rol / sid ca un client real
const APELURI = {
  acces: ['SELECT public.probe_teren_acces(true) AS r', []],
  proiecte: ['SELECT public.fn_probe_teren_proiecte() AS r', []],
  active: ['SELECT public.fn_probe_teren_active() AS r', []],
  tronsoane: ['SELECT public.fn_probe_teren_tronsoane(50) AS r', []],
  calcule: ['SELECT public.fn_probe_teren_calcule(50) AS r', []],
  referinte: [`SELECT public.fn_probe_teren_referinte('contract') AS r`, []],
  stare: ['SELECT public.fn_probe_teren_stare(92) AS r', []],
  creeaza: [`SELECT public.fn_probe_creeaza_teren(51, NULL, 'apa', 'gazpet', NULL, NULL, NULL, NULL, $1) AS r`, () => [randomUUID()]],
  porneste: [`SELECT public.fn_probe_porneste(91, '[]'::jsonb, NULL, NULL, $1) AS r`, () => [randomUUID()]],
  citire: [`SELECT public.fn_probe_citire(91, 1, 'teren/91/x.jpg', '[]'::jsonb, NULL, false, NULL, $1) AS r`, () => [randomUUID()]],
  schimba: [`SELECT public.fn_probe_schimba_faza(91, 'presurizare', 1, 'teren/91/x.jpg', '[]'::jsonb, NULL, false, NULL, $1) AS r`, () => [randomUUID()]],
  opreste: [`SELECT public.fn_probe_opreste_utilaj(91, 70, 1, 'teren/91/x.jpg', 'terminat', NULL, NULL, $1) AS r`, () => [randomUUID()]],
  inchide: [`SELECT public.fn_probe_inchide(91, 'respins', NULL, NULL, '[]'::jsonb, 'motiv', $1) AS r`, () => [randomUUID()]],
}
const apel = (db, nume, rol, uid, sid) => { const [sql, p] = APELURI[nume]; return caRol(db, rol, uid, sid, sql, typeof p === 'function' ? p() : p) }
const CITIRI = ['proiecte', 'active', 'tronsoane', 'calcule', 'referinte', 'stare'], SCRIERI = ['creeaza', 'porneste', 'citire', 'schimba', 'opreste', 'inchide']

// ORACOLUL: citirile de AZI ale ecranului (direct pe tabele, rolul authenticated, politicile reale), ca jsonb comparabil
const ORACOL = {
  proiecte: [`SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY x.nume, x.id), '[]') AS r FROM (SELECT id, nume, cod_intern FROM public.executie_proiecte WHERE activ = true) x`, []],
  active: [`SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY x.cod_intern, x.id), '[]') AS r FROM (SELECT id, cod_intern, marca, model, nr_inmatriculare FROM public.logistica_active) x`, []],
  tronsoane: p => [`SELECT coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'cod', x.cod, 'denumire', x.denumire) ORDER BY x.ordine, x.id), '[]') AS r FROM (SELECT id, cod, denumire, ordine FROM public.executie_tronsoane WHERE proiect_id = $1) x`, [p]],
  calcule: p => [`SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY x.id DESC), '[]') AS r FROM (SELECT id, proiect_id, tronson_id, tip_fluid, status, beneficiar_tip, tert_client, tert_ref_tip, tert_ref_id, tert_ref_text, faza_curenta, ora_start FROM public.probe_calcule WHERE proiect_id = $1 AND status IN ('planificata', 'in_executie')) x`, [p]],
  oferte: [`SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY x.id DESC), '[]') AS r FROM (SELECT id, nr_oferta, client FROM public.probe_oferte) x`, []],
  contracte: [`SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY x.id DESC), '[]') AS r FROM (SELECT id, numar_contract, denumire, partener_text FROM public.contracte_terti) x`, []],
  stare: c => [`SELECT jsonb_build_object(
      'calcul', (SELECT to_jsonb(x) FROM (SELECT id, tip_fluid, status, faza_curenta, ora_start, beneficiar_tip, tert_client FROM public.probe_calcule WHERE id = $1) x),
      'utilaje', (SELECT coalesce(jsonb_agg(jsonb_build_object('active_id', x.active_id, 'rol', x.rol) ORDER BY x.id), '[]') FROM (SELECT id, active_id, rol FROM public.probe_exec_utilaje WHERE calc_id = $1 AND ora_stop IS NULL) x),
      'citiri', (SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY x.ora_citire, x.id), '[]') FROM (SELECT id, faza, limita_faza, ora_citire, presiune_citita_bar FROM public.probe_log_executie WHERE calc_id = $1) x),
      'raport', (SELECT to_jsonb(x) FROM (SELECT calc_id, status, durata_reala_h, faze, citiri_hidraulice FROM public.v_probe_raport WHERE calc_id = $1) x)) AS r`, [c]],
}
const oracol = async (db, uid, cheie, arg) => { const [sql, p] = typeof ORACOL[cheie] === 'function' ? ORACOL[cheie](arg) : ORACOL[cheie]; return rez(await caRol(db, 'authenticated', uid, null, sql, p)) }
const rpc = async (db, rol, uid, sid, sql, p = []) => rez(await caRol(db, rol, uid, sid, sql, p))

// paritatea pentru un cont: toate citirile RPC (cu rolul dat) = citirile de azi ale aceluiasi cont (authenticated, RLS)
async function paritate(db, k, rol, sid, ab) {
  const t = (c, m) => { if (!c) ab.push(k + ': ' + m) }
  const r = (sql, p) => rpc(db, rol, P[k], sid, sql, p)
  t(egal(await r('SELECT public.fn_probe_teren_proiecte() AS r'), await oracol(db, P[k], 'proiecte')), 'proiectele = citirea de azi')
  t(egal(await r('SELECT public.fn_probe_teren_active() AS r'), await oracol(db, P[k], 'active')), 'utilajele = citirea de azi')
  for (const p of [50, 51, 53]) {
    t(egal(await r('SELECT public.fn_probe_teren_tronsoane($1) AS r', [p]), await oracol(db, P[k], 'tronsoane', p)), `tronsoanele ${p} = citirea de azi`)
    t(egal(await r('SELECT public.fn_probe_teren_calcule($1) AS r', [p]), await oracol(db, P[k], 'calcule', p)), `calculele ${p} = citirea de azi`)
  }
  t(egal(await r(`SELECT public.fn_probe_teren_referinte('oferta') AS r`), await oracol(db, P[k], 'oferte')), 'ofertele = citirea de azi')
  t(egal(await r(`SELECT public.fn_probe_teren_referinte('contract') AS r`), await oracol(db, P[k], 'contracte')), 'contractele = citirea de azi')
  for (const c of [90, 91, 92, 94]) t(egal(await r('SELECT public.fn_probe_teren_stare($1) AS r', [c]), await oracol(db, P[k], 'stare', c)), `starea ${c} = citirea de azi`)
}

// =================================================================================================================================
// verificarile de comportament (folosite si pe mutanti): fiecare intoarce lista abaterilor
// =================================================================================================================================
const VERIF = {
  // (a) conturile ERP cu modulul / owner: citesc exact ce citesc azi si scriu ca azi; (f) viewer citeste, nu scrie; N1 fara modul = refuz
  async erp(db) {
    const ab = [], t = (c, m) => { if (!c) ab.push(m) }
    for (const k of ['O1', 'E1', 'V1', 'R1', 'OF']) await paritate(db, k, 'authenticated', null, ab)
    t((await rpc(db, 'authenticated', P.E1, null, 'SELECT public.probe_teren_acces(true) AS r')) === true, 'acces(true) = true pentru editorul ERP')
    t((await rpc(db, 'authenticated', P.V1, null, 'SELECT public.probe_teren_acces(true) AS r')) === false
      && (await rpc(db, 'authenticated', P.V1, null, 'SELECT public.probe_teren_acces(false) AS r')) === true, 'viewer: citire da, scriere nu')
    // (a) scrierile ERP: creare + pornire (apa) + o schimbare de faza cu poza (obiectul urcat de client, pus aici de postgres)
    const id = await rpc(db, 'authenticated', P.E1, null, `SELECT public.fn_probe_creeaza_teren(51, NULL, 'apa', 'gazpet', NULL, NULL, NULL, NULL, $1) AS r`, [randomUUID()])
    t(typeof id === 'number' && id > 1000, 'editorul ERP creeaza o proba: ' + JSON.stringify(id))
    if (typeof id === 'number') {
      const p = await rpc(db, 'authenticated', P.E1, null, `SELECT public.fn_probe_porneste($1, '[]'::jsonb, NULL, NULL, $2) AS r`, [id, randomUUID()])
      t(p?.ok === true, 'editorul ERP porneste proba: ' + JSON.stringify(p))
      await q(db, `INSERT INTO storage.objects (bucket_id, name) VALUES ('probe-citiri', $1)`, [`teren/${id}/m1.jpg`])
      const s = await rpc(db, 'authenticated', P.E1, null, `SELECT public.fn_probe_schimba_faza($1, 'presurizare', 2.5, $2, '[]'::jsonb, NULL, false, NULL, $3) AS r`,
        [id, `teren/${id}/m1.jpg`, randomUUID()])
      t(s?.ok === true, 'editorul ERP trece la presurizare: ' + JSON.stringify(s))
      const st = await rpc(db, 'authenticated', P.E1, null, 'SELECT public.fn_probe_teren_stare($1) AS r', [id])
      t(st?.calcul?.faza_curenta === 'presurizare' && st?.calcul?.status === 'in_executie' && st?.citiri?.length === 1, 'starea dupa scrieri: ' + JSON.stringify(st?.calcul))
    }
    // idempotenta pe cheie neschimbata (acelasi payload catre writer)
    const cheie = randomUUID()
    const a1 = await rpc(db, 'authenticated', P.O1, null, `SELECT public.fn_probe_creeaza_teren(53, NULL, 'aer', 'gazpet', NULL, NULL, NULL, NULL, $1) AS r`, [cheie])
    const a2 = await rpc(db, 'authenticated', P.O1, null, `SELECT public.fn_probe_creeaza_teren(53, NULL, 'aer', 'gazpet', NULL, NULL, NULL, NULL, $1) AS r`, [cheie])
    t(typeof a1 === 'number' && a1 === a2, 'retry cu aceeasi cheie = acelasi calcul (owner): ' + JSON.stringify([a1, a2]))
    for (const n of SCRIERI) t(refuzat(await apel(db, n, 'authenticated', P.V1, null)), `viewer ERP: ${n} -> 42501`)
    for (const n of [...CITIRI, ...SCRIERI]) t(refuzat(await apel(db, n, 'authenticated', P.N1, null)), `ERP fara modul: ${n} -> 42501`)
    t((await rpc(db, 'authenticated', P.N1, null, 'SELECT public.probe_teren_acces(false) AS r')) === false, 'ERP fara modul: acces = false')
    // referinte: tip invalid = eroare, nu lista goala; calcul inexistent = pt_proba
    const ti = await caRol(db, 'authenticated', P.E1, null, `SELECT public.fn_probe_teren_referinte('altceva') AS r`, [])
    t(ti.err === '22023' && /pt_date/.test(ti.msg), 'tip de referinta invalid -> eroare 22023')
    const ne = await caRol(db, 'authenticated', P.E1, null, 'SELECT public.fn_probe_teren_stare(999999) AS r', [])
    t(ne.err === 'P0002' && /pt_proba/.test(ne.msg), 'calcul inexistent -> pt_proba')
    return ab
  },
  // (b) teren cu modul + sesiune: citeste = ce vedea acelasi cont azi (authenticated); scrie; (f) viewer teren; (j) restrans pe proiect
  async teren(db) {
    const ab = [], t = (c, m) => { if (!c) ab.push(m) }
    const s1 = await intraTeren(db, 'T1'), sv = await intraTeren(db, 'TV'), sr = await intraTeren(db, 'TR')
    await paritate(db, 'T1', 'teren', s1.sid, ab)
    await paritate(db, 'TV', 'teren', sv.sid, ab)
    await paritate(db, 'TR', 'teren', sr.sid, ab)
    t(egal((await rpc(db, 'teren', P.TR, sr.sid, 'SELECT public.fn_probe_teren_proiecte() AS r')).map(x => x.id), [50]), '(j) contul restrans vede doar lucrarea lui')
    t(egal(await rpc(db, 'teren', P.TR, sr.sid, 'SELECT public.fn_probe_teren_tronsoane(51) AS r'), []), '(j) contul restrans nu vede tronsoanele altei lucrari')
    t((await rpc(db, 'teren', P.T1, s1.sid, 'SELECT public.probe_teren_acces(true) AS r')) === true, 'acces(true) = true pentru teren cu sesiune')
    const id = await rpc(db, 'teren', P.T1, s1.sid, `SELECT public.fn_probe_creeaza_teren(51, NULL, 'apa', 'gazpet', NULL, NULL, NULL, NULL, $1) AS r`, [randomUUID()])
    t(typeof id === 'number' && id > 1000, '(b) teren creeaza o proba: ' + JSON.stringify(id))
    if (typeof id === 'number') {
      const p = await rpc(db, 'teren', P.T1, s1.sid, `SELECT public.fn_probe_porneste($1, '[]'::jsonb, NULL, NULL, $2) AS r`, [id, randomUUID()])
      t(p?.ok === true, '(b) teren porneste proba: ' + JSON.stringify(p))
      await q(db, `INSERT INTO storage.objects (bucket_id, name) VALUES ('probe-citiri', $1)`, [`teren/${id}/m1.jpg`])
      const s = await rpc(db, 'teren', P.T1, s1.sid, `SELECT public.fn_probe_schimba_faza($1, 'presurizare', 2.5, $2, '[]'::jsonb, NULL, false, NULL, $3) AS r`,
        [id, `teren/${id}/m1.jpg`, randomUUID()])
      t(s?.ok === true, '(b) teren trece la presurizare (cu poza): ' + JSON.stringify(s))
      await q(db, `INSERT INTO storage.objects (bucket_id, name) VALUES ('probe-citiri', $1)`, [`teren/${id}/m2.jpg`])
      const ins = await rpc(db, 'teren', P.T1, s1.sid, `SELECT public.fn_probe_inchide($1, 'respins', 2.4, $2, '[]'::jsonb, 'proba', $3) AS r`,
        [id, `teren/${id}/m2.jpg`, randomUUID()])
      t(ins?.ok === true, '(b) teren inchide proba (respins): ' + JSON.stringify(ins))
      t((await val(db, 'SELECT created_by::text FROM public.probe_calcule WHERE id = $1', [id])) === P.T1, 'autorul = contul teren (auth.uid)')
    }
    for (const n of SCRIERI) t(refuzat(await apel(db, n, 'teren', P.TV, sv.sid)), `(f) viewer teren: ${n} -> 42501`)
    // contul teren pe rolul authenticated (token emis inainte de hook / fara hook): NU cade pe calea ERP, chiar cu sesiunea pornita
    const sa = await intraTeren(db, 'TA')
    for (const n of ['acces', ...CITIRI, ...SCRIERI]) {
      const r = await apel(db, n, 'authenticated', P.TA, sa.sid)
      t(n === 'acces' ? r.rows?.[0]?.r === false : refuzat(r), `cont teren cu rolul authenticated: ${n} -> refuz`)
    }
    t(refuzat(await apel(db, 'proiecte', 'teren', P.T1, null)), 'teren fara session_id -> 42501')
    return ab
  },
  // (c) sesiunea expirata / revocata -> 42501 pe TOATE; (d) fara modul; (e) fisa incetata / cont banat (dupa ce a mers)
  async poarta(db) {
    const ab = [], t = (c, m) => { if (!c) ab.push(m) }
    const s1 = await intraTeren(db, 'T1')
    t(!refuzat(await apel(db, 'proiecte', 'teren', P.T1, s1.sid)), '(c) control: sesiunea valida citeste')
    // sesiunea pornita acum 16 minute (TTL absolut 15 minute): tot intervalul mutat inapoi, ca in proba F1c
    await q(db, `UPDATE public.portal_sesiuni SET creata_la = creata_la - interval '16 minutes', tichet_expira_la = tichet_expira_la - interval '16 minutes',
      expira_la = expira_la - interval '16 minutes', pornita_la = pornita_la - interval '16 minutes' WHERE session_id = $1`, [s1.sid])
    for (const n of [...CITIRI, ...SCRIERI]) t(refuzat(await apel(db, n, 'teren', P.T1, s1.sid)), `(c) sesiune expirata: ${n} -> 42501`)
    t((await rpc(db, 'teren', P.T1, s1.sid, 'SELECT public.probe_teren_acces(false) AS r')) === false, '(c) sesiune expirata: acces = false')
    const s1b = await intraTeren(db, 'T1')
    await q(db, `UPDATE public.portal_sesiuni SET revocata_la = now(), revocata_motiv = 'proba_revocare' WHERE session_id = $1`, [s1b.sid])
    for (const n of [...CITIRI, ...SCRIERI]) t(refuzat(await apel(db, n, 'teren', P.T1, s1b.sid)), `(c) sesiune revocata: ${n} -> 42501`)
    const s2 = await intraTeren(db, 'T2')
    for (const n of [...CITIRI, ...SCRIERI]) t(refuzat(await apel(db, n, 'teren', P.T2, s2.sid)), `(d) teren fara modul: ${n} -> 42501`)
    const si = await intraTeren(db, 'TI'), sb = await intraTeren(db, 'TB')
    t(!refuzat(await apel(db, 'proiecte', 'teren', P.TI, si.sid)) && !refuzat(await apel(db, 'proiecte', 'teren', P.TB, sb.sid)), '(e) control: inainte de incetare / ban merge')
    await q(db, `UPDATE public.employees SET termination_date = (now() AT TIME ZONE 'Europe/Bucharest')::date - 1 WHERE id = 522`)
    await q(db, `UPDATE auth.users SET banned_until = now() + interval '1 day' WHERE id = $1`, [P.TB])
    for (const n of [...CITIRI, ...SCRIERI]) {
      t(refuzat(await apel(db, n, 'teren', P.TI, si.sid)), `(e) fisa incetata: ${n} -> 42501`)
      t(refuzat(await apel(db, n, 'teren', P.TB, sb.sid)), `(e) cont banat: ${n} -> 42501`)
    }
    // contul teren revocat (orice stare in conturi_teren) nu trece pe calea ERP, nici cu rolul authenticated
    await q(db, `UPDATE public.conturi_teren SET stare = 'revocat' WHERE auth_user_id = $1`, [P.TA])
    t(refuzat(await apel(db, 'proiecte', 'authenticated', P.TA, null)), 'cont teren revocat pe rolul authenticated -> 42501')
    return ab
  },
  // (g) anon / service_role: fara EXECUTE; (h) teren fara drepturi pe tabele (citirea directa = permission denied)
  async roluri(db) {
    const ab = [], t = (c, m) => { if (!c) ab.push(m) }
    for (const n of ['acces', ...CITIRI, ...SCRIERI]) {
      t(faraDrept(await apel(db, n, 'anon', P.E1, null)), `(g) anon: ${n} -> permission denied`)
      t(faraDrept(await apel(db, n, 'service_role', P.E1, null)), `(g) service_role: ${n} -> permission denied`)
    }
    t(faraDrept(await caRol(db, 'teren', P.T1, null, `SELECT public.fn_probe_completeaza_executie(90, NULL, NULL, NULL, NULL, NULL, NULL, NULL, 'k') AS r`, [])),
      'teren NU executa completarea (PV / responsabil)')
    for (const f of ['probe_teren_drept(true)', 'probe_teren_bazin(90)', 'probe_teren_norma(70)', `probe_teren_referinta_exista('contract', 80)`, 'probe_teren_statii_externe(90)'])
      t(faraDrept(await caRol(db, 'teren', P.T1, null, `SELECT public.${f} AS r`, [])), `teren NU executa ajutatorul ${f}`)
    const s1 = await intraTeren(db, 'T1')
    for (const tab of ['executie_proiecte', 'logistica_active', 'contracte_terti', 'probe_calcule', 'probe_log_executie', 'probe_exec_utilaje', 'v_probe_raport', 'probe_oferte'])
      t(faraDrept(await caRol(db, 'teren', P.T1, s1.sid, `SELECT count(*) AS r FROM public.${tab}`, [])), `(h) teren cu sesiune: SELECT direct pe ${tab} -> permission denied`)
    const n = await val(db, `SELECT count(*)::int FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND c.relkind IN ('r', 'p', 'v', 'm', 'f', 'S')
      AND public.fn_portal_teren_rel_drept(c.oid) IS NOT FALSE`)
    t(n === 0, '(h) teren: niciun drept pe tabele / vederi / secvente din public: ' + n)
    t(faraDrept(await caRol(db, 'teren', P.T1, s1.sid, `SELECT count(*) AS r FROM storage.objects`, [])), '(h) teren: fara acces la storage.objects')
    return ab
  },
}
async function toateVerif(db) { const ab = []; for (const [k, f] of Object.entries(VERIF)) { try { ab.push(...(await f(db)).map(x => k + ': ' + x)) } catch (e) { ab.push(k + ': EXCEPTIE ' + e.message) } } return ab }

const TEREN_13 = ['public.probe_teren_acces(boolean)', 'public.fn_probe_teren_proiecte()', 'public.fn_probe_teren_active()', 'public.fn_probe_teren_tronsoane(bigint)',
  'public.fn_probe_teren_calcule(bigint)', 'public.fn_probe_teren_referinte(text)', 'public.fn_probe_teren_stare(bigint)',
  'public.fn_probe_creeaza_teren(bigint, bigint, text, text, text, bigint, text, text, text)', 'public.fn_probe_porneste(bigint, jsonb, numeric, text, text)',
  'public.fn_probe_citire(bigint, numeric, text, jsonb, text, boolean, text, text)', 'public.fn_probe_schimba_faza(bigint, text, numeric, text, jsonb, text, boolean, text, text)',
  'public.fn_probe_opreste_utilaj(bigint, bigint, numeric, text, text, text, jsonb, text, boolean, text)', 'public.fn_probe_inchide(bigint, text, numeric, text, jsonb, text, text)']
async function verifStatic(db) {
  const ab = []
  const acl = async s => val(db, `SELECT array_agg(pg_get_userbyid(a.grantee)::text || ':' || a.is_grantable::text ORDER BY pg_get_userbyid(a.grantee)::text) AS r FROM pg_proc p
    CROSS JOIN LATERAL aclexplode(p.proacl) a WHERE p.oid = to_regprocedure($1) AND a.privilege_type = 'EXECUTE'`, [s])
  for (const s of TEREN_13) if (!egal(await acl(s), ['authenticated:false', 'postgres:false', 'teren:false'])) ab.push('ACL ' + s + ' = ' + JSON.stringify(await acl(s)))
  const c = 'public.fn_probe_completeaza_executie(bigint, bigint, numeric, text, text, text, timestamp with time zone, text, text)'
  if (!egal(await acl(c), ['authenticated:false', 'postgres:false'])) ab.push('ACL completare = ' + JSON.stringify(await acl(c)))
  if (!egal(await acl('public.fn_portal_porti_lipsa_probe()'), ['postgres:false'])) ab.push('ACL poarta')
  const extra = await val(db, `SELECT array_agg(p.oid::regprocedure::text ORDER BY 1) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace
    AND p.proname ~ '^(probe_teren_|fn_probe_)' AND has_function_privilege('teren', p.oid, 'EXECUTE')
    AND NOT (p.oid::regprocedure::text = ANY ($1::text[]))`, [TEREN_13.map(s => s.replace('public.', '').replace(/, /g, ','))])
  if (extra) ab.push('teren executa in plus: ' + extra)
  const tab = await val(db, `SELECT count(*)::int FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND c.relkind IN ('r', 'v', 'p', 'm', 'f', 'S')
    AND public.fn_portal_teren_rel_drept(c.oid) IS NOT FALSE`)
  if (tab !== 0) ab.push('teren are drepturi pe ' + tab + ' relatii')
  return ab
}
const bazaDate = () => bazaProbe(DATE_IDENTITATI, DATE_PROBE)
async function bazaAplicata(text = MIG) { const db = await bazaDate(); await aplicaMig(db, text); return db }

// md5(prosrc) de PRODUCTIE (dump-ul de schema al clonei 177, 15.12.2026) al functiilor redefinite si al dependentelor Probe / Executie / Ofertare:
// corpurile din proba (migrarile din depozit) trebuie sa fie exact cele de productie, altfel amprentele de preflight nu ar fi cele reale
const DUMP_MD5 = {
  'public.probe_teren_drept(boolean)': '9873647ecb1a8aedad274e24e6d32da9', 'public.probe_teren_scrie(text, bigint, jsonb, text)': '02642f856b150b21babe34aee2a3bac0',
  'public.probe_teren_scrie_e1(text, bigint, jsonb, text)': 'e7fa2d870a2614a1f26509fad4a2d1f2', 'public.probe_teren_poza(bigint, text, text)': 'fb87f92c281e572b687f65dd9ac0801f',
  'public.probe_teren_bord(bigint, numeric, boolean, text)': '6fcff8da2524a925500c5d7cd408bb84', 'public.probe_teren_referinta_exista(text, bigint)': '91cfbf2fd2bb7df7449624dd5b5028d9',
  'public.probe_teren_bazin(bigint)': '72ab22aa3b32d26269842a8e8c24ac57', 'public.probe_teren_norma(bigint)': '70832ec0704f8df195e6ef2220447b47',
  'public.probe_teren_statii_externe(bigint)': '80dcf87bf15799b3f87393d0b68100d6', 'public.probe_teren_protejeaza()': 'e0e132c5c8b481819a3a8529340b34f9',
  'public.probe_teren_faze_guard()': '76c7180bf78068c81efad070dd15aad8',
  'public.fn_probe_porneste(bigint, jsonb, numeric, text, text)': '3f30d4b21a495f414e6d8aca68b4c927',
  'public.fn_probe_citire(bigint, numeric, text, jsonb, text, boolean, text, text)': '4b4e59fc9c2dd95469ae2dbda002b6c8',
  'public.fn_probe_schimba_faza(bigint, text, numeric, text, jsonb, text, boolean, text, text)': '1db61fbd4c463bfae8d5783810432901',
  'public.fn_probe_opreste_utilaj(bigint, bigint, numeric, text, text, text, jsonb, text, boolean, text)': '9ce317ba1aece1e037253ba97bc6402f',
  'public.fn_probe_inchide(bigint, text, numeric, text, jsonb, text, text)': '20f9527351cb2346bea63764a7116f82',
  'public.fn_probe_completeaza_executie(bigint, bigint, numeric, text, text, text, timestamp with time zone, text, text)': '950390b63cab0b917e9e23866825d490',
  'public.fn_probe_creeaza_teren(bigint, bigint, text, text, text, bigint, text, text, text)': 'a1989193d5136e7751106d63dead7aa1',
  'public.fn_executie_acces_nerestrans()': 'b863c5324684dbf4eb9af81474fbc4e1', 'public.fn_executie_acces_proprii_citire()': '5b98134ac198c85aa30b6dad945c888c',
  'public.fn_executie_acces_nerestrans_cont(uuid)': '9a07e0089139e54ba5c6a0cfaaf093cc', 'public.fn_executie_acces_lista_cont(uuid, boolean)': 'e7cf9b852002a1c1cbe781772c33bf0c',
  'public.fn_are_acces_ofertare()': '429d28e2a61fb24c8009d67050c16c85' }

if (ruleaza('t0')) {
  console.log('t0 - validatorul runnerului si refuzurile migrarii')
  for (const f of [F_MIG, F_REV]) { const v = validator(join(ROOT, f)); ok(v.ok, `validatorul runnerului accepta ${f}: ${v.out}`) }
  const db = await bazaDate()
  let e = null; try { await aplicaMig(db, MIG, { marcaj: false }) } catch (x) { e = x }
  ok(/garda start invalida/.test(e?.message || ''), 'fara marcajul runnerului -> refuz')
  await q(db, 'GRANT EXECUTE ON FUNCTION public.fn_probe_porneste(bigint, jsonb, numeric, text, text) TO teren')
  e = null; try { await aplicaMig(db) } catch (x) { e = x }
  ok(/ACL-ul public.fn_probe_porneste/.test(e?.message || ''), 'ACL deja schimbat -> refuz: ' + e?.message)
  await q(db, 'REVOKE EXECUTE ON FUNCTION public.fn_probe_porneste(bigint, jsonb, numeric, text, text) FROM teren')
  await q(db, 'GRANT EXECUTE ON FUNCTION public.fn_probe_porneste(bigint, jsonb, numeric, text, text) TO authenticated WITH GRANT OPTION')
  e = null; try { await aplicaMig(db) } catch (x) { e = x }
  ok(/ACL-ul public.fn_probe_porneste/.test(e?.message || ''), 'WITH GRANT OPTION pe un beneficiar existent -> refuz')
  await q(db, 'REVOKE GRANT OPTION FOR EXECUTE ON FUNCTION public.fn_probe_porneste(bigint, jsonb, numeric, text, text) FROM authenticated')
  await q(db, 'CREATE POLICY proba_noua ON public.logistica_active FOR SELECT TO authenticated USING (id > 0)')
  e = null; try { await aplicaMig(db) } catch (x) { e = x }
  ok(/politicile de citire \/ definitia logistica_active/.test(e?.message || ''), 'o politica de citire noua -> refuz: ' + e?.message)
  await q(db, 'DROP POLICY proba_noua ON public.logistica_active')
  // (Jakarinos r1 P1) tabelul citit DOAR prin v_probe_raport: o politica restrictiva noua pe probe_log_utilaje -> refuz
  await q(db, 'CREATE POLICY proba_restr ON public.probe_log_utilaje AS RESTRICTIVE FOR SELECT TO authenticated USING (active_id <> 70)')
  e = null; try { await aplicaMig(db) } catch (x) { e = x }
  ok(/politicile de citire \/ definitia probe_log_utilaje/.test(e?.message || ''), 'o politica restrictiva noua pe probe_log_utilaje (citit prin vedere) -> refuz: ' + e?.message)
  await q(db, 'DROP POLICY proba_restr ON public.probe_log_utilaje')
  await q(db, `CREATE OR REPLACE FUNCTION public.fn_executie_acces_nerestrans() RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $f$ SELECT true $f$`)
  e = null; try { await aplicaMig(db) } catch (x) { e = x }
  ok(/fn_executie_acces_nerestrans\(\) lipseste sau nu e in forma revizuita/.test(e?.message || ''), 'o dependenta schimbata -> refuz')
  const db1 = await bazaDate()
  await aplicaMig(db1)
  ok(true, 'aplicarea pe baza (F1a + F1c + ERP + E1 + E2a)')
  e = null; try { await aplicaMig(db1) } catch (x) { e = x }
  ok(/exista deja/.test(e?.message || ''), 'a doua aplicare -> refuz')
  // fara 20270307a: poarta ERP lipseste
  const db2 = await bazaDate()
  await revinoErp(db2)
  e = null; try { await aplicaMig(db2) } catch (x) { e = x }
  ok(/lipsesc obiectele de baza/.test(e?.message || ''), 'fara 20270307a -> refuz: ' + e?.message)
}
async function revinoErp(db) {
  const { revino: rev } = await import('./portal_erp_baza.mjs')
  await rev(db)
}

if (ruleaza('t1')) {
  console.log('t1 - drepturile, poarta, amprentele')
  const db = await bazaDate()
  for (const [s, m] of Object.entries(DUMP_MD5))
    ok((await val(db, `SELECT md5(replace(p.prosrc, chr(13), '')) FROM pg_proc p WHERE p.oid = to_regprocedure($1)`, [s])) === m, `corpul din proba = productie (dump): ${s}`)
  await db.exec(`SET search_path = ''`)
  ok((await db.query(`SELECT md5(pg_get_viewdef('public.v_probe_raport'::regclass)) AS m`)).rows[0].m === '31889232d02da23688f33b2ee107d7a6',
    'vederea v_probe_raport din proba = productie (dump, nume calificate)')
  await db.exec('RESET search_path')
  const inainte = await val(db, 'SELECT public.fn_portal_porti_lipsa_erp() AS g')
  await aplicaMig(db)
  ok(egal(await val(db, 'SELECT public.fn_portal_porti_lipsa_probe() AS g'), inainte), 'poarta Probe dupa = poarta ERP dinainte')
  const erp = await val(db, 'SELECT public.fn_portal_porti_lipsa_erp() AS g')
  const noi = erp.filter(x => !inainte.includes(x)).sort()
  const asteptate = TEREN_13.map(s => 'functie:' + s).sort()
  ok(egal(noi, asteptate), `poarta ERP (neatinsa) vede EXACT cele 13 functii noi ale lui teren (${noi.length}): ` + JSON.stringify(noi.filter(x => !asteptate.includes(x))))
  const ab = await verifStatic(db)
  ok(ab.length === 0, 'EXECUTE exact (13 = authenticated + teren; completarea = authenticated; poarta = postgres; teren fara tabele): ' + ab.join(' | '))
  const pr = await q(db, `SELECT p.proname::text AS n, p.prosecdef AS d, p.provolatile::text AS v, p.proconfig::text AS c, pg_get_userbyid(p.proowner)::text AS o
    FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND (p.proname = 'probe_teren_acces' OR p.proname ~ '^fn_probe_teren_') ORDER BY 1`)
  ok(pr.length === 7 && pr.every(x => x.d === true && x.v === 's' && x.c === '{"search_path=public, pg_temp"}' && x.o === 'postgres'),
    'accesul si cele 6 citiri: DEFINER, STABLE, search_path fix, proprietar postgres')
  const w = await q(db, `SELECT p.proname::text AS n, p.prosecdef AS d, p.provolatile::text AS v, l.lanname::text AS l FROM pg_proc p JOIN pg_language l ON l.oid = p.prolang
    WHERE p.pronamespace = 'public'::regnamespace AND p.proname IN ('fn_probe_porneste', 'fn_probe_citire', 'fn_probe_schimba_faza', 'fn_probe_opreste_utilaj',
      'fn_probe_inchide', 'fn_probe_completeaza_executie', 'fn_probe_creeaza_teren')`)
  ok(w.length === 7 && w.every(x => x.d === true && x.v === 'v' && x.l === 'plpgsql'), 'scrierile: DEFINER, VOLATILE, plpgsql (instantaneu nou la reverificare)')
  try { const o = execFileSync('node', [join(ROOT, 'scripts/portal/probe_amprente.mjs'), '--verifica'], { encoding: 'utf8' }); ok(/^OK/.test(o.trim()), o.trim()) }
  catch (x) { ok(false, 'probe_amprente --verifica: ' + String(x.stdout || x.message).trim()) }
}

if (ruleaza('t3')) {
  console.log('t3 - comportamentul (VERIF)')
  const db = await bazaAplicata()
  for (const [k, f] of Object.entries(VERIF)) {
    let ab
    try { ab = await f(db) } catch (e) { ab = ['EXCEPTIE ' + e.message] }
    ok(ab.length === 0, `${k}: ${ab.length ? ab.join(' | ') : 'toate asteptarile'}`)
  }
}

if (ruleaza('t4')) {
  console.log('t4 - revenirea')
  const db = await bazaDate()
  const stare = async () => ({
    f: await q(db, `SELECT p.oid::regprocedure::text AS s, md5(replace(p.prosrc, chr(13), '')) AS m, p.prosecdef AS d, p.provolatile::text AS v, p.proacl::text AS a,
      l.lanname::text AS l FROM pg_proc p JOIN pg_language l ON l.oid = p.prolang WHERE p.pronamespace = 'public'::regnamespace
      AND p.proname ~ '^(probe_teren_|fn_probe_|fn_portal_porti_lipsa)' ORDER BY 1`),
    g: await val(db, 'SELECT public.fn_portal_porti_lipsa_erp() AS g'),
  })
  const s0 = await stare()
  await aplicaMig(db)
  // date scrise pe calea noua (ERP + teren)
  const s1 = await intraTeren(db, 'T1')
  const idT = await rpc(db, 'teren', P.T1, s1.sid, `SELECT public.fn_probe_creeaza_teren(51, NULL, 'apa', 'gazpet', NULL, NULL, NULL, NULL, $1) AS r`, [randomUUID()])
  ok(typeof idT === 'number', 'teren a creat o proba inainte de revenire')
  const jur = await revino(db)
  ok(jur.some(x => /raman \(nu se sterg\) 1 calcule/.test(x)), 'revenirea numara datele teren (raman): ' + jur.join(' | '))
  const s2 = await stare()
  ok(egal(s2.f, s0.f), 'functiile Probe (corp, DEFINER, volatilitate, ACL, limbaj) = exact ca inainte')
  ok(egal(s2.g, s0.g), 'poarta ERP = exact ca inainte')
  ok((await val(db, 'SELECT count(*)::int FROM public.probe_calcule WHERE id = $1', [idT])) === 1, 'datele scrise raman')
  ok((await apel(db, 'proiecte', 'authenticated', P.E1, null)).err === '42883', 'dupa revenire: citirile noi nu mai exista (functie lipsa)')
  ok(faraDrept(await apel(db, 'creeaza', 'teren', P.T1, s1.sid)), 'dupa revenire: teren nu mai executa scrierile')
  const e1 = rez(await caRol(db, 'authenticated', P.E1, null, `SELECT public.fn_probe_creeaza_teren(51, NULL, 'apa', 'gazpet', NULL, NULL, NULL, NULL, $1) AS r`, [randomUUID()]))
  ok(typeof e1 === 'number', 'dupa revenire: scrierea ERP merge ca inainte')
  await aplicaMig(db)
  ok(egal(await val(db, 'SELECT public.fn_portal_porti_lipsa_probe() AS g'), s0.g), 'reaplicarea: poarta Probe = poarta ERP de la inceput')
  let e = null; try { await revino(db, REV, { marcaj: false }) } catch (x) { e = x }
  ok(/garda start invalida/.test(e?.message || ''), 'revenirea fara marcaj -> refuz')
  // DERIVA dupa aplicare -> revenirea refuza, nimic suprascris
  const DERIVE = [
    ['corp schimbat pe un invelis', `CREATE OR REPLACE FUNCTION public.fn_probe_inchide(p_calc_id bigint,p_rezultat text,p_presiune_finala_bar numeric,p_poza_manometru text,p_utilaje jsonb,p_observatii text,p_cheie text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public','pg_temp' AS $x$ BEGIN RETURN NULL; END $x$`],
    ['corp schimbat pe acces', `CREATE OR REPLACE FUNCTION public.probe_teren_acces(p_scriere boolean DEFAULT false) RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $x$ BEGIN RETURN true; END $x$`],
    ['GRANT nou pentru anon', 'GRANT EXECUTE ON FUNCTION public.fn_probe_teren_active() TO anon'],
    ['WITH GRANT OPTION pentru teren', 'GRANT EXECUTE ON FUNCTION public.fn_probe_teren_active() TO teren WITH GRANT OPTION'],
  ]
  for (const [nume, sql] of DERIVE) {
    const dbd = await bazaDate(); await aplicaMig(dbd)
    await q(dbd, sql)
    let er = null; try { await revino(dbd) } catch (x) { er = x }
    ok(/deriva|nimic schimbat/.test(er?.message || ''), `deriva (${nume}) -> revenirea refuza: ` + (er?.message || 'a trecut'))
    ok((await val(dbd, `SELECT count(*)::int FROM pg_proc WHERE proname = 'fn_portal_porti_lipsa_probe'`)) === 1, `deriva (${nume}): nimic suprascris`)
  }
}

// =================================================================================================================================
// t5 - mutantii migrarii: [nume, [[cauta, inlocuieste], ...], prins de comportament?, abaterea ASTEPTATA in poarta Probe]
// =================================================================================================================================
const ACC = /^probe amprenta:public\.probe_teren_acces\(boolean\)$/
const VERIF_ACCES = `  IF public.probe_teren_acces(true) IS NOT TRUE THEN RAISE EXCEPTION 'pt_acces: acces refuzat' USING ERRCODE='42501'; END IF;\n`
const MUTANTI = [
  ['acces fara drept', [[`IF p_scriere IS NULL OR v_uid IS NULL OR public.probe_teren_drept(p_scriere) IS NOT TRUE THEN`, `IF p_scriere IS NULL OR v_uid IS NULL THEN`]], true, ACC],
  ['acces fara eligibilitate', [[`       AND public.fn_teren_eligibil(v_uid) IS TRUE AND public.fn_portal_sesiune_valida(v_uid) IS TRUE;`, `       AND public.fn_portal_sesiune_valida(v_uid) IS TRUE;`]], true, ACC],
  ['acces fara sesiunea de 15 minute', [[`       AND public.fn_teren_eligibil(v_uid) IS TRUE AND public.fn_portal_sesiune_valida(v_uid) IS TRUE;`, `       AND public.fn_teren_eligibil(v_uid) IS TRUE;`]], true, ACC],
  ['acces fara rolul real teren', [[`    RETURN current_setting('role', true) IS NOT DISTINCT FROM 'teren'\n       AND`, `    RETURN`]], true, ACC],
  ['acces: calea teren doar dupa rol (contul teren pe authenticated cade pe ERP)', [[`     OR EXISTS (SELECT 1 FROM public.conturi_teren ct WHERE ct.auth_user_id = v_uid) THEN`, `     THEN`]], true, ACC],
  ['acces: viewer poate scrie', [[`public.probe_teren_drept(p_scriere) IS NOT TRUE`, `public.probe_teren_drept(false) IS NOT TRUE`]], true, ACC],
  ['proiectele fara filtrul de proiect', [[`   WHERE e.activ IS TRUE AND (v_toate IS TRUE OR e.id = ANY (v_lista));`, `   WHERE e.activ IS TRUE;`]], true, /^probe amprenta:public\.fn_probe_teren_proiecte\(\)$/],
  ['proiectele si cele inactive', [[`   WHERE e.activ IS TRUE AND (v_toate IS TRUE OR e.id = ANY (v_lista));`, `   WHERE (v_toate IS TRUE OR e.id = ANY (v_lista));`]], true, /^probe amprenta:public\.fn_probe_teren_proiecte\(\)$/],
  ['tronsoanele fara filtrul de proiect', [[`   WHERE t.proiect_id = p_proiect_id AND (v_toate IS TRUE OR t.proiect_id = ANY (v_lista));`, `   WHERE t.proiect_id = p_proiect_id;`]], true, /^probe amprenta:public\.fn_probe_teren_tronsoane\(bigint\)$/],
  ['ofertele fara dreptul Ofertare', [[`    IF public.fn_are_acces_ofertare() IS TRUE THEN`, `    IF true THEN`]], true, /^probe amprenta:public\.fn_probe_teren_referinte\(text\)$/],
  ['starea fara acces', [[`  IF public.probe_teren_acces(false) IS NOT TRUE THEN\n    RAISE EXCEPTION 'pt_acces: acces refuzat' USING ERRCODE = '42501';\n  END IF;\n  SELECT jsonb_build_object('id', c.id`, `  SELECT jsonb_build_object('id', c.id`]], true, /^probe amprenta:public\.fn_probe_teren_stare\(bigint\)$/],
  ['calculele fara acces', [[`  IF public.probe_teren_acces(false) IS NOT TRUE THEN\n    RAISE EXCEPTION 'pt_acces: acces refuzat' USING ERRCODE = '42501';\n  END IF;\n  IF p_proiect_id IS NULL THEN\n    RAISE EXCEPTION 'pt_proiect: proiect obligatoriu' USING ERRCODE = '22023';\n  END IF;\n  SELECT count(*), coalesce(jsonb_agg(jsonb_build_object('id', c.id`,
    `  IF p_proiect_id IS NULL THEN\n    RAISE EXCEPTION 'pt_proiect: proiect obligatoriu' USING ERRCODE = '22023';\n  END IF;\n  SELECT count(*), coalesce(jsonb_agg(jsonb_build_object('id', c.id`]], true, /^probe amprenta:public\.fn_probe_teren_calcule\(bigint\)$/],
  // verificarea de la intrare inlocuita cu dreptul vechi: reverificarea de dupa lacat o prinde in continuare (comportament neschimbat), deci doar poarta
  ['crearea cu dreptul vechi la intrare', [[`${VERIF_ACCES}  IF p_cheie IS NULL`, `  IF NOT public.probe_teren_drept(true) THEN RAISE EXCEPTION 'pt_acces: drept' USING ERRCODE='42501'; END IF;\n  IF p_cheie IS NULL`]], false,
    /^probe amprenta:public\.fn_probe_creeaza_teren\(/],
  ['crearea fara nicio verificare de acces', [[`${VERIF_ACCES}  IF p_cheie IS NULL`, `  IF p_cheie IS NULL`],
    [`    -- L01: dupa lacatul global\n${VERIF_ACCES.replace(/^ {2}/, '    ')}    RETURN op.calc_id;`, `    RETURN op.calc_id;`],
    [`  -- L01: dupa toate asteptarile (lacatul global, proiectul, tronsonul, cheile straine ale INSERT-ului)\n${VERIF_ACCES}  RETURN v_id;`, `  RETURN v_id;`]], true,
    /^probe amprenta:public\.fn_probe_creeaza_teren\(/],
  // reverificarea de dupa writer: in PGlite (o sesiune) nu exista asteptare; o prind poarta (amprenta) si proba PG17 (concurenta, PROBE_MUTANT=1)
  ['pornirea fara reverificarea de dupa writer', [[`  -- L01: dupa toate asteptarile writer-ului (lacatul global, randul calculului, utilajele, pozele)\n${VERIF_ACCES}  RETURN v_rez;\nEND $pt3_porneste_20270307b$;`,
    `  RETURN v_rez;\nEND $pt3_porneste_20270307b$;`]], false, /^probe amprenta:public\.fn_probe_porneste\(/],
  ['pornirea fara verificarea de la intrare', [[`${VERIF_ACCES}  v_rez := public.probe_teren_scrie('porneste'`, `  v_rez := public.probe_teren_scrie('porneste'`]], false, /^probe amprenta:public\.fn_probe_porneste\(/],
  ['pornirea fara nicio verificare de acces (doar dreptul din writer)', [[`${VERIF_ACCES}  v_rez := public.probe_teren_scrie('porneste'`, `  v_rez := public.probe_teren_scrie('porneste'`],
    [`  -- L01: dupa toate asteptarile writer-ului (lacatul global, randul calculului, utilajele, pozele)\n${VERIF_ACCES}  RETURN v_rez;\nEND $pt3_porneste_20270307b$;`, `  RETURN v_rez;\nEND $pt3_porneste_20270307b$;`]], true,
    /^probe amprenta:public\.fn_probe_porneste\(/],
  ['GRANT SELECT pe logistica_active pentru teren', [[`-- --- 6. Postconditii`, `GRANT SELECT ON public.logistica_active TO teren;\n-- --- 6. Postconditii`]], true, /^relatie:logistica_active$/],
  ['GRANT SELECT pe o coloana din executie_proiecte pentru teren', [[`-- --- 6. Postconditii`, `GRANT SELECT (id, nume) ON public.executie_proiecte TO teren;\n-- --- 6. Postconditii`]], true, /^relatie:executie_proiecte$/],
  ['completarea deschisa lui teren', [[`  public.fn_probe_inchide(bigint, text, numeric, text, jsonb, text, text)\n  TO teren;`,
    `  public.fn_probe_inchide(bigint, text, numeric, text, jsonb, text, text),\n  public.fn_probe_completeaza_executie(bigint, bigint, numeric, text, text, text, timestamp with time zone, text, text)\n  TO teren;`]], true,
    /^probe functie:public\.fn_probe_completeaza_executie\(/],
  ['ajutatorul dreptului deschis lui teren', [[`-- --- 6. Postconditii`, `GRANT EXECUTE ON FUNCTION public.probe_teren_drept(boolean) TO teren;\n-- --- 6. Postconditii`]], true, /^functie:public\.probe_teren_drept\(boolean\)$/],
  ['o citire deschisa lui anon', [[`  TO authenticated, teren;\nGRANT EXECUTE ON FUNCTION public.fn_probe_creeaza_teren`, `  TO authenticated, teren, anon;\nGRANT EXECUTE ON FUNCTION public.fn_probe_creeaza_teren`]], true, /^probe functie:anon /],
  ['o scriere a lui teren cu WITH GRANT OPTION', [[`  public.fn_probe_inchide(bigint, text, numeric, text, jsonb, text, text)\n  TO teren;`, `  public.fn_probe_inchide(bigint, text, numeric, text, jsonb, text, text)\n  TO teren WITH GRANT OPTION;`]], false,
    /^probe functie:public\.fn_probe_inchide\(/],
]
function mutant(inlocuiri) {
  let t = MIG
  for (const [din, inl] of inlocuiri) {
    const i = t.indexOf(din)
    if (i < 0 || t.indexOf(din, i + 1) >= 0) return null
    t = t.slice(0, i) + inl + t.slice(i + din.length)
  }
  return t
}
if (ruleaza('t5')) {
  console.log('t5 - mutantii')
  for (const [nume, inlocuiri, comportament, inPoarta] of MUTANTI) {
    const text = mutant(inlocuiri)
    if (!text) { ok(false, `mutantul "${nume}": un text cautat nu apare exact o data`); continue }
    // 1. comportamentul: migrarea mutanta FARA postconditii; 2. poarta Probe vede EXACT abaterea asteptata (fata de poarta ERP dinainte)
    const db = await bazaDate()
    const inainte = await val(db, 'SELECT public.fn_portal_porti_lipsa_erp() AS g')
    let ab, noi = []
    try {
      await aplicaMig(db, faraPost(text))
      noi = (await val(db, 'SELECT public.fn_portal_porti_lipsa_probe() AS g')).filter(x => !inainte.includes(x))
      ab = [...await toateVerif(db), ...await verifStatic(db)]
    } catch (e) { ab = ['aplicare: ' + e.message] }
    if (comportament) ok(ab.length > 0, `mutantul "${nume}" prins de comportament / drepturi: ${ab.slice(0, 2).join(' | ')}`)
    else console.log(`  --  mutantul "${nume}": comportamentul in PGlite nu il vede (${ab.length} abateri) - asteptat: poarta / PG17`)
    ok(noi.some(x => inPoarta.test(x)), `mutantul "${nume}" vazut de poarta Probe: ${JSON.stringify(noi)}`)
    // 3. migrarea mutanta INTREAGA: postconditia refuza
    const db2 = await bazaDate()
    let e = null; try { await aplicaMig(db2, text) } catch (x) { e = x }
    ok(!!e && /20270307b: (poarta Probe difera|drepturile EXECUTE|rolul teren are drepturi)/.test(e.message), `mutantul "${nume}" refuzat de postconditie`)
  }
}

// fixture-ul probei PG17 (scripts/portal/test_probe_concurenta_pg17.sh): --scrie-fixture <fisier> [--mutant] (mutantul de concurenta: pornirea
// fara reverificarea de dupa writer; proba PG17 TREBUIE sa pice pe el)
if (arg('--scrie-fixture')) {
  const m = MUTANTI.find(x => x[0] === 'pornirea fara reverificarea de dupa writer')
  // mutantul FARA postconditii (postconditia l-ar refuza la aplicare: poarta il vede; aici se proba comportamentul sub concurenta)
  const text = process.argv.includes('--mutant') ? (mutant(m[1]) && faraPost(mutant(m[1]))) : MIG
  if (!text) { console.log('mutantul de concurenta nu se aplica'); process.exit(2) }
  writeFileSync(arg('--scrie-fixture'), fixturaPG(DATE_IDENTITATI, DATE_PROBE, text))
  console.log('fixture PG17 scris:', arg('--scrie-fixture'))
}
console.log(`\n${nrOk} OK, ${esec} NU`)
process.exit(esec ? 1 : 0)
