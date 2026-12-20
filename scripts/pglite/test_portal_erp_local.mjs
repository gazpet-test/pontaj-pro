// Proba LOCALA a migrarii 20270307a (portal angajat, CALEA ERP) pe PGlite 0.4.x (PostgreSQL 17.5) cu pgcrypto - NU atinge nicio baza reala.
// Baza: scripts/pglite/portal_erp_baza.mjs (postgres NOSUPERUSER, roluri Supabase, securizarea reala, F1a + F1c aplicate prin runner).
// Asteptarile sunt scrise din brief (rocky_portal_calea_erp, cazurile pilotului a-l) si din spec v7 sectiunile 2 / 4.1 / 4.2, nu din cod (L25).
// Sectiuni (--sectiune t0,t1,...; implicit toate):
//   t0  validatorul runnerului, refuzurile migrarii (fara marcaj / fara F1c / ACL diferit / indicele lipsa / a doua aplicare)
//   t1  drepturile: EXECUTE exact, poarta ERP = poarta F1c dinainte, portile F1 / F1c (neatinse) vad exact schimbarile declarate, amprentele
//   t3  comportamentul (VERIF): identitatea (f-j + rolurile), rutarea (a-d), observatiile (e), izolarea (k), regresia teren, trigger-ul, unicitatea
//   t4  revenirea: aplicare -> date pe calea ERP -> revenire -> stare F1c identica (datele raman) -> reaplicare
//   t5  MUTANTI ai migrarii: fiecare TREBUIE prins de comportament (aplicat fara postconditii) SI de poarta / postconditie (aplicat intreg)
// Concurenta reala (doua sesiuni, cazul l): scripts/portal/test_erp_concurenta_pg17.sh (fixture-ul il scrie --scrie-fixture).
// Rulare (din radacina; python3 in PATH pentru validator): npm install --prefix .tmp/pglite @electric-sql/pglite@0.4 && node scripts/pglite/test_portal_erp_local.mjs
import { execFileSync } from 'node:child_process'
import { randomUUID, randomBytes } from 'node:crypto'
import { join } from 'node:path'
import { writeFileSync } from 'node:fs'
import { ROOT, MIG, REV, F_MIG, F_REV, bazaF1c, aplicaMig, revino, fixturaPG } from './portal_erp_baza.mjs'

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

// ---- identitati sintetice (fara date personale reale) ----
const u = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
export const P = {
  E1: u(400), E2: u(401), O1: u(402), O2: u(403), MPA: u(404), H1: u(405), H2: u(406), FF: u(407), IN: u(408), TD: u(409), MP1: u(410),
  BN: u(411), IC: u(412), EX: u(413), TS: u(414), SY: u(415), T1: u(420), TR: u(421), TC: u(422), NA: u(423), DB: u(424), DBT: u(4240),
  NP: u(425), RT: u(426), SEF: u(430)
}
// [cheie, fisa, rol profil, owner, tip_cont, conturi_tip]
const CONTURI = [
  ['E1', 400, 'manager', false, null, 'erp'], ['E2', 401, 'manager', false, 'angajat', 'erp'], ['O1', 402, 'superadmin', true, null, 'erp'],
  ['O2', 403, 'superadmin', true, null, 'erp'], ['MPA', 404, 'manager', false, null, 'erp'], ['H1', 405, 'hr', false, null, 'erp'],
  ['H2', 406, 'hr', false, null, 'erp'], ['FF', null, 'manager', false, null, 'erp'], ['IN', 408, 'manager', false, null, 'erp'],
  ['TD', 409, 'manager', false, null, 'erp'], ['MP1', 410, 'manager', false, null, 'erp'], ['BN', 411, 'manager', false, null, 'erp'],
  ['IC', 412, 'manager', false, null, 'erp'], ['EX', 413, 'manager', false, 'extern', 'erp'], ['TS', 414, 'manager', false, 'test', 'erp'],
  ['SY', 415, 'manager', false, 'sistem', 'erp'], ['T1', 420, 'teren', false, null, 'teren'], ['TR', 421, 'manager', false, null, 'erp'],
  ['TC', 422, 'manager', false, null, 'erp'], ['NA', 423, 'manager', false, null, 'neaprobat'], ['DB', 424, 'manager', false, null, 'erp'],
  ['NP', 425, 'manager', false, null, 'erp'], ['RT', 426, 'teren', false, null, 'erp'], ['SEF', 430, 'manager', false, null, 'erp']]
const ZI = `(now() AT TIME ZONE 'Europe/Bucharest')::date`
const ora = h => `((${ZI} + time '${h}') AT TIME ZONE 'Europe/Bucharest')`
export const DATE_BAZA = `
INSERT INTO public.employees (id, name, active, termination_date, telefon, data_nasterii, cnp) VALUES
  (400, 'ERP UNU', true, NULL, NULL, NULL, NULL), (401, 'ERP DOI', true, NULL, NULL, NULL, NULL), (402, 'OWN UNU', true, NULL, NULL, NULL, NULL),
  (403, 'OWN DOI', true, NULL, NULL, NULL, NULL), (404, 'MP SINE', true, NULL, NULL, NULL, NULL), (405, 'HR UNU', true, NULL, NULL, NULL, NULL),
  (406, 'HR DOI', true, NULL, NULL, NULL, NULL), (408, 'ERP INACTIV', false, NULL, NULL, NULL, NULL), (409, 'ERP INCETAT', true, ${ZI}, NULL, NULL, NULL),
  (410, 'MP PROIECT', true, NULL, NULL, NULL, NULL), (411, 'ERP BANAT', true, NULL, NULL, NULL, NULL), (412, 'ERP INCHIS', true, NULL, NULL, NULL, NULL),
  (413, 'ERP EXTERN', true, NULL, NULL, NULL, NULL), (414, 'ERP TEST', true, NULL, NULL, NULL, NULL), (415, 'ERP SISTEM', true, NULL, NULL, NULL, NULL),
  (420, 'TEREN ACTIV', true, NULL, NULL, NULL, NULL), (421, 'TEREN REVOCAT', true, NULL, NULL, NULL, NULL), (422, 'TEREN CREARE', true, NULL, NULL, NULL, NULL),
  (423, 'ERP NEAPROBAT', true, NULL, NULL, NULL, NULL), (424, 'ERP DUBLU', true, NULL, NULL, NULL, NULL), (425, 'FARA PONTAJ', true, NULL, NULL, NULL, NULL),
  (426, 'ROL TEREN', true, NULL, NULL, NULL, NULL), (430, 'SEF SANTIER', true, NULL, NULL, NULL, NULL);
INSERT INTO auth.users (id, email, banned_until) SELECT x, 'u' || right(x::text, 4) || '@proba.local', NULL FROM unnest(ARRAY[
  ${Object.values(P).map(x => `'${x}'`).join(',')}]::uuid[]) x;
INSERT INTO public.profiles (id, name, role, is_owner, employee_id, tip_cont) VALUES
  ${CONTURI.map(([k, e, r, o, t]) => `('${P[k]}', '${k}', '${r}', ${o}, ${e === null ? 'NULL' : e}, ${t === null ? 'NULL' : `'${t}'`})`).join(',\n  ')};
INSERT INTO public.conturi_tip (auth_user_id, tip) VALUES
  ${CONTURI.map(([k, , , , , t]) => `('${P[k]}', '${t}')`).join(', ')}, ('${P.DBT}', 'teren');
INSERT INTO public.conturi_teren (auth_user_id, employee_id, stare) VALUES ('${P.T1}', 420, 'activ'), ('${P.TR}', 421, 'revocat'),
  ('${P.TC}', 422, 'in_creare'), ('${P.DBT}', 424, 'activ');
INSERT INTO public.user_module_access (profile_id, module, access_level) VALUES ('${P.H1}', 'hr', 'editor'), ('${P.H2}', 'hr', 'admin');
UPDATE auth.users SET banned_until = now() + interval '10 years' WHERE id = '${P.BN}';
INSERT INTO public.conturi_inchideri_jurnal (profile_id, restaurat_la) VALUES ('${P.IC}', NULL);
INSERT INTO public.executie_proiecte (id, nume, cod_intern, activ, mp_employee_id, sef_santier_employee_id) VALUES
  (50, 'PE1', 'CE1', true, 410, 430), (51, 'PE2', 'CE2', true, 404, NULL);
INSERT INTO public.sites (id, name, proiect_id) VALUES (60, 'SE1', 50), (61, 'SE2', 51);
INSERT INTO public.pontaj_records (employee_id, date, site_id, check_in, check_out, lunch_break)
  SELECT e, ${ZI}, s, ${ora('07:00')}, ${ora('16:00')}, true FROM (VALUES (400, 60), (401, 60), (402, 60), (405, 60), (420, 60), (404, 61)) x(e, s);
INSERT INTO public.portal_destinatari (profile_id, rol) VALUES ('${P.H1}', 'preia'), ('${P.O1}', 'copie');`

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
const erp = (db, uid, sql, p) => caRol(db, 'authenticated', uid, null, sql, p)
const teren = (db, uid, sid, sql, p) => caRol(db, 'teren', uid, sid, sql, p)
const srv = (db, sql, p) => caRol(db, 'service_role', null, null, sql, p)
const refuzat = r => r?.err === '42501' && /PORTAL_ACCESS_DENIED/.test(r.msg || '')
const faraDrept = r => r?.err === '42501' && /permission denied/.test(r.msg || '')

const sold = async (db, uid, rol = 'authenticated', sid = null) => { const r = await caRol(db, rol, uid, sid, 'SELECT * FROM public.fn_portal_concediu_sold()', []); return r.err ? r : r.rows[0] }
const acces = async (db, uid, rol = 'authenticated', sid = null) => rez(await caRol(db, rol, uid, sid, 'SELECT public.fn_portal_acces_disponibil() AS r', []))
const depune = async (db, uid, start, sfarsit, { cheie = randomUUID(), rol = 'authenticated', sid = null } = {}) =>
  rez(await caRol(db, rol, uid, sid, 'SELECT public.fn_portal_concediu_depune($1::uuid, $2::date, $3::date) AS r', [cheie, start, sfarsit]))
const lista = async (db, uid, rol = 'authenticated', sid = null) => { const r = await caRol(db, rol, uid, sid, 'SELECT * FROM public.fn_portal_concediu_lista(NULL, 200)', []); return r.err ? r : r.rows }
const anuleaza = async (db, uid, id, v, rol = 'authenticated', sid = null) =>
  rez(await caRol(db, rol, uid, sid, 'SELECT public.fn_portal_concediu_anuleaza($1, $2) AS r', [id, v]))
const obs = async (db, uid, text, { rol = 'authenticated', sid = null, cheie = randomUUID() } = {}) =>
  rez(await caRol(db, rol, uid, sid, `SELECT public.fn_portal_observatie_depune($1::uuid, ${ZI}, 'alta', $2, NULL) AS r`, [cheie, text]))
const obsLista = async (db, uid, rol = 'authenticated', sid = null) => { const r = await caRol(db, rol, uid, sid, 'SELECT * FROM public.fn_portal_observatie_lista(NULL, 200)', []); return r.err ? r : r.rows }
const mpDecide = async (db, uid, id, v, decizie = 'aproba') =>
  rez(await erp(db, uid, `SELECT public.fn_concediu_mp_decide($1, $2, $3, 'depusa', $4) AS r`, [id, decizie, decizie === 'respinge' ? 'motiv' : null, v]))
const hrDecide = async (db, uid, id, pas, stare, v) =>
  rez(await erp(db, uid, 'SELECT public.fn_concediu_hr_decide($1, $2, $3, $4, $5) AS r', [id, pas, pas === 'hr' ? null : 'motiv pas', stare, v]))
const cerere = async (db, id) => (await q(db, 'SELECT status, versiune, aprobator_id::text AS aprobator, motiv_rutare, sursa, employee_id FROM public.hr_cereri_concediu WHERE id = $1', [id]))[0]
const destinatari = async (db, text) => (await q(db, 'SELECT profile_id::text AS p FROM public.notifications WHERE message LIKE $1 ORDER BY profile_id', ['%' + text])).map(x => x.p)

// contul teren: activare C (cod pe hartie emis de HR) + login + sesiune pornita (fluxul F1c real)
async function intraTeren(db, emp, nume, pin = '583920') {
  const uid = (await q(db, 'SELECT auth_user_id::text AS u FROM public.conturi_teren WHERE employee_id = $1', [emp]))[0].u
  const e = rez(await erp(db, P.H1, `SELECT public.fn_portal_activare_emite($1, 'hartie') AS r`, [emp]))
  const cheie = hex(32)
  const a = rez(await srv(db, 'SELECT public.fn_portal_activare_confirma($1, $2, $3, $4, $5, $6) AS r', [nume, null, e?.cod, cheie, pin, hex(32)]))
  const l = a?.ok ? rez(await srv(db, 'SELECT public.fn_portal_login($1, $2, $3, $4, $5) AS r', [a.dispozitiv_id, cheie, nume, pin, hex(32)])) : null
  const sid = randomUUID()
  const p = l?.ok ? rez(await teren(db, uid, sid, 'SELECT public.fn_portal_sesiune_porneste($1) AS r', [l.tichet])) : null
  return { uid, sid, ok: p?.ok === true, detalii: JSON.stringify({ e, a, l, p }) }
}

// =================================================================================================================================
// verificarile de comportament (folosite si pe mutanti): fiecare intoarce lista abaterilor
// =================================================================================================================================
const VERIF = {
  // brief A1 (f)-(j) + rolurile: cine trece pe calea ERP si cine nu; fn_portal_acces_disponibil = exact aceeasi decizie, fara sa arunce
  async identitate(db) {
    const ab = [], t = (c, m) => { if (!c) ab.push(m) }
    const s = await sold(db, P.E1)
    t(typeof s?.drept_zile === 'number' && s.drept_zile === 21, 'contul ERP obisnuit vede soldul propriu: ' + JSON.stringify(s))
    t((await acces(db, P.E1)) === true, 'disponibil = true pentru contul ERP eligibil')
    for (const [k, motiv] of [['FF', 'profil fara fisa (f)'], ['IN', 'fisa inactiva (f)'], ['TD', 'fisa incetata azi (f)'], ['BN', 'cont banat (g)'],
      ['IC', 'cont inchis nerestaurat (g)'], ['EX', 'tip_cont extern (h)'], ['TS', 'tip_cont test (h)'], ['SY', 'tip_cont sistem (h)'],
      ['TR', 'cont teren revocat, chiar clasificat erp si cu profil legat (i)'], ['TC', 'cont teren in_creare (i)'], ['NA', 'cont neaprobat'],
      ['DB', 'fisa cu alt cont teren viu (ambiguu)'], ['RT', 'profil cu rolul teren']]) {
      t(refuzat(await sold(db, P[k])), `${motiv} -> 42501 PORTAL_ACCESS_DENIED`)
      t((await acces(db, P[k])) === false, `${motiv} -> disponibil = false`)
    }
    // contul teren revocat nu cade pe calea ERP nici cu rolul teren
    t(refuzat(await sold(db, P.TR, 'teren')), 'cont teren revocat cu rolul teren -> 42501')
    // rolul SQL real: contul ERP cu alt rol decat authenticated -> refuz (teren are EXECUTE; postgres fara SET ROLE = rol "none")
    t(refuzat(await sold(db, P.E1, 'teren')), 'contul ERP cu rolul teren -> 42501 (rolul real, nu claim-ul)')
    t(refuzat(await sold(db, P.E1, null)), 'contul ERP fara rolul authenticated (sesiune postgres cu claims) -> 42501')
    t((await acces(db, P.E1, 'teren')) === false, 'disponibil cu rolul teren pentru contul ERP = false')
    // (j) anon / service_role: fara EXECUTE; fara JWT -> refuz
    t(faraDrept(await sold(db, null, 'anon')), 'anon -> permission denied (fara EXECUTE)')
    t(faraDrept(rez(await caRol(db, 'anon', null, null, 'SELECT public.fn_portal_acces_disponibil() AS r', []))), 'anon -> fara EXECUTE pe disponibil')
    t(faraDrept(await sold(db, null, 'service_role')), 'service_role -> fara EXECUTE')
    t(refuzat(await sold(db, null)), 'authenticated fara JWT -> 42501')
    t((await acces(db, null)) === false, 'disponibil fara JWT = false')
    // eligibilitatea la FIECARE apel: fisa incetata / cont banat DUPA ce a mers -> refuz imediat
    t(typeof (await sold(db, P.E2))?.drept_zile === 'number', 'E2 vede soldul (control)')
    await q(db, `UPDATE public.employees SET termination_date = ${ZI} WHERE id = 401`)
    t(refuzat(await sold(db, P.E2)) && (await acces(db, P.E2)) === false, 'E2 cu fisa incetata azi -> refuz imediat')
    await q(db, 'UPDATE public.employees SET termination_date = NULL WHERE id = 401')
    await q(db, `UPDATE auth.users SET banned_until = now() + interval '1 day' WHERE id = $1`, [P.E2])
    t(refuzat(await sold(db, P.E2)), 'E2 banat -> refuz imediat')
    await q(db, 'UPDATE auth.users SET banned_until = NULL WHERE id = $1', [P.E2])
    await q(db, `UPDATE public.conturi_tip SET tip = 'neaprobat' WHERE auth_user_id = $1`, [P.E2])
    t(refuzat(await sold(db, P.E2)), 'E2 declasificat (conturi_tip neaprobat) -> refuz')
    await q(db, `UPDATE public.conturi_tip SET tip = 'erp' WHERE auth_user_id = $1`, [P.E2])
    t(typeof (await sold(db, P.E2))?.drept_zile === 'number', 'E2 refacut -> soldul din nou (control)')
    // un cont teren VIU creat pe fisa unui cont ERP -> legatura devine ambigua -> refuz; revocat -> ERP din nou
    await q(db, `INSERT INTO auth.users (id, email) VALUES ('${u(4010)}', 'x4010@proba.local') ON CONFLICT DO NOTHING`)
    await q(db, `INSERT INTO public.conturi_tip (auth_user_id, tip) VALUES ('${u(4010)}', 'teren') ON CONFLICT DO NOTHING`)
    await q(db, `INSERT INTO public.conturi_teren (auth_user_id, employee_id, stare) VALUES ('${u(4010)}', 401, 'in_creare')`)
    t(refuzat(await sold(db, P.E2)), 'cont teren in_creare pe aceeasi fisa -> calea ERP refuza (ambiguu)')
    await q(db, `UPDATE public.conturi_teren SET stare = 'revocat' WHERE auth_user_id = $1`, [u(4010)])
    t(typeof (await sold(db, P.E2))?.drept_zile === 'number', 'contul teren al fisei revocat -> calea ERP merge din nou')
    await q(db, 'DELETE FROM public.conturi_teren WHERE auth_user_id = $1', [u(4010)])
    return ab
  },
  // brief A3 (a)-(d): rutarea F1a neatinsa; nimeni nu-si aproba cererea
  async rutare(db) {
    const ab = [], t = (c, m) => { if (!c) ab.push(m) }
    // (a) angajat cu cont ERP care e el insusi MP-ul proiectului unde e pontat -> MP "indisponibil" -> HR
    const a = await depune(db, P.MPA, '2027-02-01', '2027-02-02')
    const ca = a?.id && await cerere(db, a.id)
    t(ca?.motiv_rutare === 'hr_mp_indisponibil' && ca?.aprobator === null && a.destinatar_rol === 'hr' && ca?.sursa === 'portal',
      '(a) MP-ul insusi -> hr_mp_indisponibil, fara aprobator: ' + JSON.stringify({ a, ca }))
    if (a?.id) {
      t((await mpDecide(db, P.MPA, a.id, ca.versiune))?.err === '42501', '(a) MP-ul nu-si decide propria cerere (mp_decide -> 42501)')
      t((await hrDecide(db, P.MPA, a.id, 'mp', 'depusa', ca.versiune))?.err === '42501', '(a) nici pe calea HR (nu e HR) -> 42501')
      t((await cerere(db, a.id))?.status === 'depusa', '(a) cererea ramane depusa')
    }
    // (b) fara pontaj -> HR (hr_fara_pontaj)
    const b = await depune(db, P.NP, '2027-02-01', '2027-02-02')
    const cb = b?.id && await cerere(db, b.id)
    t(cb?.motiv_rutare === 'hr_fara_pontaj' && cb?.aprobator === null && b.destinatar_rol === 'hr', '(b) fara pontaj -> hr_fara_pontaj: ' + JSON.stringify({ b, cb }))
    // (c) owner -> MP din pontaj, apoi pasul HR facut de ALTCINEVA
    const c = await depune(db, P.O1, '2027-02-01', '2027-02-02')
    let cc = c?.id && await cerere(db, c.id)
    t(cc?.motiv_rutare === 'mp_din_pontaj' && cc?.aprobator === P.MP1 && c.destinatar_rol === 'manager_proiect', '(c) owner -> MP din pontaj: ' + JSON.stringify({ c, cc }))
    if (c?.id) {
      t((await hrDecide(db, P.O1, c.id, 'mp', 'depusa', cc.versiune))?.err === '42501', '(c) owner-ul (HR) nu semneaza pasul MP pe propria cerere')
      t((await mpDecide(db, P.MP1, c.id, cc.versiune))?.stare === 'aprobata_mp', '(c) MP-ul aproba')
      cc = await cerere(db, c.id)
      t((await hrDecide(db, P.O1, c.id, 'hr', 'aprobata_mp', cc.versiune))?.err === '42501', '(c) owner-ul nu face pasul HR pe propria cerere')
      t((await hrDecide(db, P.O2, c.id, 'hr', 'aprobata_mp', cc.versiune))?.stare === 'aprobata', '(c) pasul HR facut de ALT owner -> aprobata')
    }
    // (d) angajat HR (fisa lui) nu decide pe propria cerere
    const d = await depune(db, P.H1, '2027-02-01', '2027-02-02')
    let cd = d?.id && await cerere(db, d.id)
    t(cd?.aprobator === P.MP1, '(d) HR -> MP din pontaj: ' + JSON.stringify(cd))
    if (d?.id) {
      t((await hrDecide(db, P.H1, d.id, 'mp', 'depusa', cd.versiune))?.err === '42501', '(d) HR nu semneaza pasul MP pe propria cerere')
      t((await mpDecide(db, P.MP1, d.id, cd.versiune))?.stare === 'aprobata_mp', '(d) MP-ul aproba')
      cd = await cerere(db, d.id)
      t((await hrDecide(db, P.H1, d.id, 'hr', 'aprobata_mp', cd.versiune))?.err === '42501', '(d) HR nu face pasul HR pe propria cerere')
      t((await hrDecide(db, P.H2, d.id, 'hr', 'aprobata_mp', cd.versiune))?.stare === 'aprobata', '(d) alt HR -> aprobata')
    }
    // anularea proprie pe calea ERP (trigger-ul de stare) + idempotenta depunerii
    const k = randomUUID()
    const e1 = await depune(db, P.E1, '2027-03-01', '2027-03-02', { cheie: k })
    const e1b = await depune(db, P.E1, '2027-03-01', '2027-03-02', { cheie: k })
    t(e1?.id && e1b?.id === e1.id && e1b.deja === true, 'idempotenta: aceeasi cheie = aceeasi cerere (deja = true)')
    t((await depune(db, P.E1, '2027-03-08', '2027-03-09', { cheie: k }))?.err === 'PT409', 'aceeasi cheie, alt continut -> PT409')
    const an = e1?.id && await anuleaza(db, P.E1, e1.id, e1.versiune)
    t(an?.stare === 'anulata' && (await cerere(db, e1.id))?.status === 'anulata', 'anularea proprie pe calea ERP: ' + JSON.stringify(an))
    return ab
  },
  // brief A3 (e): observatia depusa de un owner / HR nu-l notifica pe el; seful de santier ca in F1a
  async observatii(db) {
    const ab = [], t = (c, m) => { if (!c) ab.push(m) }
    const o1 = await obs(db, P.O1, 'obs owner unu')
    t(o1?.stare === 'trimisa', 'owner-ul depune o observatie: ' + JSON.stringify(o1))
    t(egal(await destinatari(db, 'obs owner unu'), [P.H1, P.SEF].sort()), '(e) owner (copie) -> HR (preia) + seful de santier, NU el insusi: ' + JSON.stringify(await destinatari(db, 'obs owner unu')))
    const h1 = await obs(db, P.H1, 'obs hr unu')
    t(h1?.stare === 'trimisa', 'HR-ul depune o observatie')
    t(egal(await destinatari(db, 'obs hr unu'), [P.O1, P.O2, P.SEF].sort()), '(e) HR-ul (singurul preia) -> ownerii + seful, NU el insusi: ' + JSON.stringify(await destinatari(db, 'obs hr unu')))
    const e1 = await obs(db, P.E1, 'obs erp unu')
    t(egal(await destinatari(db, 'obs erp unu'), [P.H1, P.O1, P.SEF].sort()), 'angajatul ERP obisnuit -> HR + copia + seful (ca F1a): ' + JSON.stringify(await destinatari(db, 'obs erp unu')))
    const lo = await obsLista(db, P.O1)
    t(Array.isArray(lo) && lo.length === 1 && lo[0].mesaj === 'obs owner unu', 'owner-ul isi vede DOAR observatia lui: ' + JSON.stringify(lo))
    // HR nu poate prelua propria observatie (garda F1a), alt HR da
    const oid = h1?.id
    if (oid) {
      t(rez(await erp(db, P.H1, 'SELECT public.fn_portal_obs_hr_preia($1, 1) AS r', [oid]))?.err === '42501', 'HR nu-si preia propria observatie')
      t(rez(await erp(db, P.H2, 'SELECT public.fn_portal_obs_hr_preia($1, 1) AS r', [oid]))?.stare === 'preluata', 'alt HR o preia')
    }
    return ab
  },
  // brief A3 (k): niciun cont nu vede / nu atinge datele altuia
  async izolare(db) {
    const ab = [], t = (c, m) => { if (!c) ab.push(m) }
    const a = await depune(db, P.E1, '2027-04-05', '2027-04-06')
    const b = await depune(db, P.E2, '2027-04-05', '2027-04-06')
    t(a?.id && b?.id && a.id !== b.id, 'E1 si E2 depun (aceeasi perioada, fise diferite)')
    const la = await lista(db, P.E1), lb = await lista(db, P.E2)
    t(Array.isArray(la) && la.length > 0 && la.every(x => x.id !== b?.id), 'lista lui E1 nu contine cererea lui E2')
    t(Array.isArray(lb) && lb.some(x => x.id === b?.id) && lb.every(x => x.id !== a?.id), 'lista lui E2 = doar ale lui')
    t((await anuleaza(db, P.E2, a?.id, a?.versiune))?.err === 'PT404', 'E2 nu poate anula cererea lui E1 (PT404, nimic schimbat)')
    t((await cerere(db, a?.id))?.status === 'depusa', 'cererea lui E1 ramane depusa')
    await obs(db, P.E2, 'obs erp doi izolare')
    const ol = await obsLista(db, P.E1)
    t(Array.isArray(ol) && ol.every(x => x.mesaj !== 'obs erp doi izolare'), 'observatiile lui E2 nu apar la E1')
    // soldul: in curs = DOAR cererile proprii
    const s1 = await sold(db, P.E1), s2 = await sold(db, P.E2)
    t(s1?.zile_in_curs === (await val(db, `SELECT coalesce(sum(nr_zile_lucratoare), 0)::int FROM public.hr_cereri_concediu WHERE employee_id = 400 AND status IN ('depusa', 'aprobata_mp') AND an = extract(year FROM CURRENT_DATE)`)),
      'soldul lui E1 = doar cererile lui')
    t(s2?.drept_zile === 21, 'soldul lui E2 (control)')
    return ab
  },
  // regresia: contul teren F1c merge exact ca inainte, DOAR cu rolul teren + sesiunea de 15 minute
  async teren(db) {
    const ab = [], t = (c, m) => { if (!c) ab.push(m) }
    const i = await intraTeren(db, 420, 'TEREN ACTIV')
    t(i.ok, 'activarea + login-ul + sesiunea contului teren: ' + i.detalii)
    t(typeof (await sold(db, P.T1, 'teren', i.sid))?.drept_zile === 'number', 'teren cu sesiune vede soldul')
    t((await acces(db, P.T1, 'teren', i.sid)) === true, 'teren cu sesiune: disponibil = true')
    t(refuzat(await sold(db, P.T1, 'teren', null)), 'teren fara sesiune -> 42501 (poarta de 15 minute ramane)')
    t((await acces(db, P.T1, 'teren', null)) === false, 'teren fara sesiune: disponibil = false')
    t(refuzat(await sold(db, P.T1, 'authenticated', i.sid)), 'contul teren cu rolul authenticated (hook neactivat) -> 42501, nu cade pe calea ERP')
    t((await acces(db, P.T1, 'authenticated', i.sid)) === false, 'contul teren cu rolul authenticated: disponibil = false')
    const d = await depune(db, P.T1, '2027-05-03', '2027-05-04', { rol: 'teren', sid: i.sid })
    const cd = d?.id && await cerere(db, d.id)
    t(cd?.aprobator === P.MP1 && cd?.motiv_rutare === 'mp_din_pontaj', 'teren depune -> MP din pontaj (F1a): ' + JSON.stringify(cd))
    t((await anuleaza(db, P.T1, d?.id, d?.versiune, 'teren', i.sid))?.stare === 'anulata', 'teren isi anuleaza cererea')
    const o = await obs(db, P.T1, 'obs teren unu', { rol: 'teren', sid: i.sid })
    t(egal(await destinatari(db, 'obs teren unu'), [P.H1, P.O1, P.SEF].sort()), 'observatia teren -> HR + copia + seful (F1a): ' + JSON.stringify(o))
    const lt = await lista(db, P.T1, 'teren', i.sid)
    t(Array.isArray(lt) && lt.every(x => x.id === d?.id), 'teren isi vede DOAR cererile lui')
    return ab
  },
  // trigger-ul de stare (L07): o ALTA cale DEFINER care scrie cu JWT-ul apelantului nu ocoleste identitatea portalului
  async trigger(db) {
    const ab = [], t = (c, m) => { if (!c) ab.push(m) }
    const altaFisa = rez(await erp(db, P.E1, `SELECT teste_fix.ins_portal(401, DATE '2027-06-07') AS r`, []))
    t(altaFisa?.err === '42501', 'cerere "portal" pentru ALTA fisa pe alta cale -> 42501: ' + JSON.stringify(altaFisa))
    const banat = rez(await erp(db, P.BN, `SELECT teste_fix.ins_portal(411, DATE '2027-06-07') AS r`, []))
    t(banat?.err === '42501', 'cerere "portal" a unui cont banat pe alta cale -> 42501')
    const ok1 = rez(await erp(db, P.E1, `SELECT teste_fix.ins_portal(400, DATE '2027-06-14') AS r`, []))
    t(typeof ok1 === 'number', 'control: pe propria fisa, contul ERP eligibil trece trigger-ul: ' + JSON.stringify(ok1))
    if (typeof ok1 === 'number') {
      await q(db, `UPDATE auth.users SET banned_until = now() + interval '1 day' WHERE id = $1`, [P.E1])
      const an = rez(await erp(db, P.E1, 'SELECT teste_fix.anuleaza($1) AS r', [ok1]))
      await q(db, 'UPDATE auth.users SET banned_until = NULL WHERE id = $1', [P.E1])
      t(an?.err === '42501' && (await cerere(db, ok1))?.status === 'depusa', 'anularea proprie a unui cont banat pe alta cale -> 42501, cererea neschimbata')
      t(rez(await erp(db, P.E2, 'SELECT teste_fix.anuleaza($1) AS r', [ok1]))?.err === '42501', 'anularea cererii altcuiva pe alta cale -> 42501')
    }
    return ab
  },
  // unicitatea legaturii: fara indicele unic (deriva), doua profiluri pe aceeasi fisa -> refuz (functia nu se bazeaza doar pe indice)
  async unicitate(db) {
    const ab = [], t = (c, m) => { if (!c) ab.push(m) }
    await q(db, 'DROP INDEX public.uniq_profiles_employee_id')
    await q(db, `INSERT INTO auth.users (id, email) VALUES ('${u(4001)}', 'x4001@proba.local') ON CONFLICT DO NOTHING`)
    await q(db, `INSERT INTO public.profiles (id, name, role, is_owner, employee_id) VALUES ('${u(4001)}', 'DUP', 'manager', false, 400)`)
    t(refuzat(await sold(db, P.E1)), 'doua profiluri pe aceeasi fisa (indicele lipsa) -> refuz')
    await q(db, 'DELETE FROM public.profiles WHERE id = $1', [u(4001)])
    await q(db, 'CREATE UNIQUE INDEX uniq_profiles_employee_id ON public.profiles USING btree (employee_id) WHERE (employee_id IS NOT NULL)')
    t(typeof (await sold(db, P.E1))?.drept_zile === 'number', 'profilul unic refacut -> merge (control)')
    return ab
  },
}
async function toateVerif(db) { const ab = []; for (const [k, f] of Object.entries(VERIF)) { try { ab.push(...(await f(db)).map(x => k + ': ' + x)) } catch (e) { ab.push(k + ': EXCEPTIE ' + e.message) } } return ab }
// drepturile EXECUTE exacte (folosite si pe mutantii de drepturi)
async function verifStatic(db) {
  const ab = []
  const acl = async s => val(db, `SELECT array_agg(pg_get_userbyid(a.grantee)::text ORDER BY pg_get_userbyid(a.grantee)::text) AS r FROM pg_proc p
    CROSS JOIN LATERAL aclexplode(p.proacl) a WHERE p.oid = to_regprocedure($1) AND a.privilege_type = 'EXECUTE'`, [s])
  for (const s of ['public.fn_portal_concediu_sold()', 'public.fn_portal_concediu_lista(bigint, integer)', 'public.fn_portal_concediu_depune(uuid, date, date)',
    'public.fn_portal_concediu_anuleaza(bigint, integer)', 'public.fn_portal_observatie_depune(uuid, date, text, text, uuid)',
    'public.fn_portal_observatie_lista(bigint, integer)', 'public.fn_portal_acces_disponibil()'])
    if (!egal(await acl(s), ['authenticated', 'postgres', 'teren'])) ab.push('ACL ' + s + ' = ' + JSON.stringify(await acl(s)))
  for (const s of ['public.fn_portal_angajat_curent()', 'public.fn_hr_cereri_stare()', 'public.fn_portal_porti_lipsa_erp()'])
    if (!egal(await acl(s), ['postgres'])) ab.push('ACL ' + s + ' = ' + JSON.stringify(await acl(s)))
  const extra = await val(db, `SELECT array_agg(p.proname::text ORDER BY p.proname) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace
    AND p.proname IN ('fn_portal_sesiune_porneste', 'fn_portal_sesiune_inchide', 'fn_portal_sesiune_stare', 'fn_portal_login', 'fn_portal_angajat_curent',
      'fn_portal_ruta', 'fn_portal_sesiune_valida', 'fn_portal_jwt_sesiune')
    AND (has_function_privilege('authenticated', p.oid, 'EXECUTE') OR has_function_privilege('anon', p.oid, 'EXECUTE'))`)
  if (extra) ab.push('authenticated / anon executa: ' + extra)
  const tab = await val(db, `SELECT count(*)::int FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND c.relkind IN ('r', 'v')
    AND public.fn_portal_teren_rel_drept(c.oid) IS TRUE`)
  if (tab !== 0) ab.push('teren are drepturi pe ' + tab + ' tabele')
  return ab
}

async function bazaAplicata(text = MIG) { const db = await bazaF1c(DATE_BAZA); await aplicaMig(db, text); return db }

if (ruleaza('t0')) {
  console.log('t0 - validatorul runnerului si refuzurile migrarii')
  for (const f of [F_MIG, F_REV]) { const v = validator(join(ROOT, f)); ok(v.ok, `validatorul runnerului accepta ${f}: ${v.out}`) }
  const db = await bazaF1c(DATE_BAZA)
  let e = null; try { await aplicaMig(db, MIG, { marcaj: false }) } catch (x) { e = x }
  ok(/garda start invalida/.test(e?.message || ''), 'fara marcajul runnerului -> refuz')
  await q(db, 'GRANT EXECUTE ON FUNCTION public.fn_portal_concediu_sold() TO authenticated')
  e = null; try { await aplicaMig(db) } catch (x) { e = x }
  ok(/ACL-ul public.fn_portal_concediu_sold\(\) nu e cel F1a/.test(e?.message || ''), 'ACL deja schimbat -> refuz: ' + e?.message)
  await q(db, 'REVOKE EXECUTE ON FUNCTION public.fn_portal_concediu_sold() FROM authenticated')
  await q(db, 'DROP INDEX public.uniq_profiles_employee_id')
  e = null; try { await aplicaMig(db) } catch (x) { e = x }
  ok(/uniq_profiles_employee_id/.test(e?.message || ''), 'fara indicele unic pe profiles -> refuz')
  await q(db, 'CREATE INDEX uniq_profiles_employee_id ON public.profiles USING btree (employee_id) WHERE (employee_id IS NOT NULL)')
  e = null; try { await aplicaMig(db) } catch (x) { e = x }
  ok(/uniq_profiles_employee_id/.test(e?.message || ''), 'indicele cu acelasi nume dar NEUNIC -> refuz')
  await q(db, 'DROP INDEX public.uniq_profiles_employee_id')
  await q(db, 'CREATE UNIQUE INDEX uniq_profiles_employee_id ON public.profiles USING btree (employee_id) WHERE (employee_id IS NOT NULL AND id IS NOT NULL)')
  e = null; try { await aplicaMig(db) } catch (x) { e = x }
  ok(/uniq_profiles_employee_id/.test(e?.message || ''), 'indicele unic cu alt predicat -> refuz')
  await q(db, 'DROP INDEX public.uniq_profiles_employee_id')
  await q(db, 'CREATE UNIQUE INDEX uniq_profiles_employee_id ON public.profiles USING btree (employee_id) WHERE (employee_id IS NOT NULL)')
  await aplicaMig(db)
  ok(true, 'aplicarea pe baza F1c')
  e = null; try { await aplicaMig(db) } catch (x) { e = x }
  ok(/exista deja/.test(e?.message || ''), 'a doua aplicare -> refuz')
  // fara F1c (doar F1a): punctul de identitate nu e cel F1c
  const { bazaF1a, aplicaF1a } = await import('./portal_f1c_baza.mjs')
  const db2 = await bazaF1a(); await aplicaF1a(db2)
  e = null; try { await aplicaMig(db2) } catch (x) { e = x }
  ok(/lipsesc obiectele de baza|nu e in forma F1a \/ F1c/.test(e?.message || ''), 'fara F1c -> refuz: ' + e?.message)
}

if (ruleaza('t1')) {
  console.log('t1 - drepturile si poarta')
  const db = await bazaF1c(DATE_BAZA)
  const inainte = await val(db, 'SELECT public.fn_portal_porti_lipsa_f1c() AS g')
  await aplicaMig(db)
  ok(egal(await val(db, 'SELECT public.fn_portal_porti_lipsa_erp() AS g'), inainte), 'poarta ERP dupa = poarta F1c dinainte: ' + JSON.stringify(inainte))
  const f1c = await val(db, 'SELECT public.fn_portal_porti_lipsa_f1c() AS g'), f1 = await val(db, 'SELECT public.fn_portal_porti_lipsa_f1() AS g')
  ok(f1c.includes('f1c amprenta:public.fn_portal_angajat_curent()') && f1c.includes('f1 functie:public.fn_portal_concediu_sold()')
    && f1c.includes('f1 amprenta:public.fn_hr_cereri_stare()') && f1c.includes('functie:public.fn_portal_acces_disponibil()'),
    'poarta F1c (neatinsa) vede exact schimbarile declarate: ' + JSON.stringify(f1c.filter(x => !inainte.includes(x))))
  const noi = f1c.filter(x => !inainte.includes(x)).sort()
  // F1c scotea 'f1 amprenta:' al identitatii doar pentru corpul F1c; acum ambele intrari (F1 si F1c) apar, le scoate poarta ERP
  const asteptate = ['f1c amprenta:public.fn_portal_angajat_curent()', 'f1 amprenta:public.fn_portal_angajat_curent()', 'f1 amprenta:public.fn_hr_cereri_stare()',
    'f1 amprenta:public.fn_portal_observatie_depune(uuid, date, text, text, uuid)', 'functie:public.fn_portal_acces_disponibil()',
    ...['fn_portal_concediu_sold()', 'fn_portal_concediu_lista(bigint, integer)', 'fn_portal_concediu_depune(uuid, date, date)',
      'fn_portal_concediu_anuleaza(bigint, integer)', 'fn_portal_observatie_depune(uuid, date, text, text, uuid)', 'fn_portal_observatie_lista(bigint, integer)']
      .flatMap(s => ['functie:public.' + s, 'f1 functie:public.' + s])].sort()
  ok(egal(noi, asteptate), `abaterile noi ale portii F1c = EXACT cele declarate (${noi.length}): ` + JSON.stringify(noi.filter(x => !asteptate.includes(x))))
  ok(f1.includes('f1 amprenta:public.fn_portal_angajat_curent()'), 'poarta F1 (neatinsa) vede identitatea schimbata')
  const ab = await verifStatic(db)
  ok(ab.length === 0, 'EXECUTE exact (6 RPC + disponibil = authenticated + teren; identitatea / trigger-ul / poarta = doar postgres; teren fara tabele): ' + ab.join(' | '))
  ok((await val(db, `SELECT count(*)::int FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND has_function_privilege('teren', p.oid, 'EXECUTE')
      AND p.proname NOT IN ('fn_teren_eligibil', 'fn_portal_uid', 'fn_portal_concediu_sold', 'fn_portal_concediu_lista', 'fn_portal_concediu_depune',
        'fn_portal_concediu_anuleaza', 'fn_portal_observatie_depune', 'fn_portal_observatie_lista', 'fn_portal_sesiune_porneste', 'fn_portal_sesiune_inchide',
        'fn_portal_sesiune_stare', 'fn_portal_acces_disponibil')`)) === 0, 'teren executa in public doar E1 + F1a + F1c + disponibilitatea')
  // proprietatile functiilor redefinite: aceeasi semnatura, DEFINER, STABLE, search_path fix
  const pr = await q(db, `SELECT p.proname::text AS n, p.prosecdef AS d, p.provolatile::text AS v, p.proconfig::text AS c, pg_get_userbyid(p.proowner)::text AS o
    FROM pg_proc p WHERE p.oid IN (to_regprocedure('public.fn_portal_angajat_curent()'), to_regprocedure('public.fn_portal_acces_disponibil()')) ORDER BY 1`)
  ok(pr.length === 2 && pr.every(x => x.d === true && x.v === 's' && x.c === '{"search_path=public, pg_temp"}' && x.o === 'postgres'),
    'identitatea si disponibilitatea: DEFINER, STABLE, search_path fix, proprietar postgres')
  try { const o = execFileSync('node', [join(ROOT, 'scripts/portal/erp_amprente.mjs'), '--verifica'], { encoding: 'utf8' }); ok(/^OK/.test(o.trim()), o.trim()) }
  catch (x) { ok(false, 'erp_amprente --verifica: ' + String(x.stdout || x.message).trim()) }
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
  const amprenta = async db => JSON.stringify(await q(db, `SELECT
    (SELECT array_agg(p.proname::text || ':' || md5(p.prosrc) || ':' || coalesce(p.proacl::text, '') ORDER BY p.proname) FROM pg_proc p
      WHERE p.pronamespace = 'public'::regnamespace) AS f,
    (SELECT array_agg(c.relname::text ORDER BY c.relname) FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace) AS r,
    public.fn_portal_porti_lipsa_f1c() AS g`))
  const db = await bazaF1c(DATE_BAZA)
  const a0 = await amprenta(db)
  await aplicaMig(db)
  // date create pe calea ERP (raman dupa revenire)
  const c = await depune(db, P.E1, '2027-07-05', '2027-07-06')
  const o = await obs(db, P.E1, 'obs inainte de revenire')
  ok(c?.id && o?.id, 'date pe calea ERP inainte de revenire')
  const jurnal = await revino(db)
  ok(await amprenta(db) === a0, 'aplicare -> revenire = starea F1c identica (functii cu corp + ACL, relatii, poarta F1c)')
  ok(jurnal.some(x => /raman \(nu se sterg\) 1 cereri si 1 observatii/.test(x)), 'revenirea numara datele care raman: ' + jurnal.join(' | '))
  ok((await cerere(db, c.id))?.status === 'depusa' && (await val(db, 'SELECT count(*)::int FROM public.portal_observatii WHERE id = $1', [o.id])) === 1,
    'cererea si observatia ERP raman dupa revenire')
  ok(faraDrept(await sold(db, P.E1)), 'dupa revenire contul ERP nu mai are EXECUTE')
  await aplicaMig(db)
  ok(typeof (await sold(db, P.E1))?.drept_zile === 'number', 'reaplicarea dupa revenire: calea ERP merge din nou')
  let e = null; try { await revino(db, REV, { marcaj: false }) } catch (x) { e = x }
  ok(/garda start invalida/.test(e?.message || ''), 'revenirea fara marcaj -> refuz')
  await revino(db)
  e = null; try { await revino(db) } catch (x) { e = x }
  ok(/starea nu e cea pusa de migrare/.test(e?.message || ''), 'a doua revenire -> refuz')
  // Jakarinos r1 P2: deriva DUPA aplicare (corectie ulterioara) -> revenirea refuza INAINTE de orice schimbare, nimic suprascris
  const corectie = async (dbx, sig) => {
    const def = await val(dbx, 'SELECT pg_get_functiondef(to_regprocedure($1)) AS d', [sig])
    await dbx.exec(def.replace('\nBEGIN\n', '\nBEGIN\n  -- corectie ulterioara\n'))
    return val(dbx, `SELECT md5(p.prosrc) AS m FROM pg_proc p WHERE p.oid = to_regprocedure($1)`, [sig])
  }
  for (const sig of ['public.fn_portal_angajat_curent()', 'public.fn_hr_cereri_stare()', 'public.fn_portal_observatie_depune(uuid, date, text, text, uuid)',
    'public.fn_portal_acces_disponibil()', 'public.fn_portal_porti_lipsa_erp()']) {
    const dbx = await bazaAplicata()
    const m = await corectie(dbx, sig)
    e = null; try { await revino(dbx) } catch (x) { e = x }
    const ramas = await val(dbx, `SELECT md5(p.prosrc) AS m FROM pg_proc p WHERE p.oid = to_regprocedure($1)`, [sig])
    ok(/deriva|nu e cea instalata/.test(e?.message || '') && ramas === m && faraDrept(await sold(dbx, P.T1, 'anon')) === true,
      `deriva pe ${sig} -> revenirea refuza, corectia ramane: ${(e?.message || 'FARA REFUZ').slice(0, 120)}`)
  }
  const dba = await bazaAplicata()
  await q(dba, 'GRANT EXECUTE ON FUNCTION public.fn_portal_concediu_sold() TO anon')
  e = null; try { await revino(dba) } catch (x) { e = x }
  ok(/deriva/.test(e?.message || '') && (await val(dba, `SELECT has_function_privilege('authenticated', 'public.fn_portal_concediu_sold()', 'EXECUTE') AS r`)) === true,
    'ACL schimbat dupa aplicare -> revenirea refuza, nimic retras: ' + (e?.message || 'FARA REFUZ').slice(0, 120))
  // Jakarinos r2 P2: aceeasi lista de beneficiari, dar authenticated primeste WITH GRANT OPTION dupa aplicare -> refuz, optiunea ramane
  const dbg = await bazaAplicata()
  await q(dbg, 'GRANT EXECUTE ON FUNCTION public.fn_portal_concediu_sold() TO authenticated WITH GRANT OPTION')
  e = null; try { await revino(dbg) } catch (x) { e = x }
  const optiune = await val(dbg, `SELECT bool_or(a.is_grantable) AS r FROM pg_proc p CROSS JOIN LATERAL aclexplode(p.proacl) a
    WHERE p.oid = to_regprocedure('public.fn_portal_concediu_sold()') AND pg_get_userbyid(a.grantee) = 'authenticated'`)
  ok(/deriva/.test(e?.message || '') && optiune === true,
    'WITH GRANT OPTION pe un beneficiar existent dupa aplicare -> revenirea refuza, ACL-ul ulterior pastrat: ' + (e?.message || 'FARA REFUZ').slice(0, 120))
}

// mutantii migrarii: [nume, text cautat (exact o data), inlocuire]
const M = [
  ['ERP: fara verificarea tip_cont', "   WHERE p.id = v_uid AND p.employee_id IS NOT NULL AND coalesce(p.tip_cont, 'angajat') = 'angajat'", '   WHERE p.id = v_uid AND p.employee_id IS NOT NULL'],
  ['ERP: fara revocare (ban / inchidere)', ' OR public.fn_identitate_revocata(v_uid) IS NOT FALSE THEN', ' THEN'],
  ['ERP: fara eligibilitatea fisei', '     OR public.fn_portal_angajat_eligibil(v_emp) IS NOT TRUE\n', ''],
  ['ERP: cont teren revocat cade pe calea ERP', 'IF EXISTS (SELECT 1 FROM public.conturi_teren ct WHERE ct.auth_user_id = v_uid)\n',
    "IF EXISTS (SELECT 1 FROM public.conturi_teren ct WHERE ct.auth_user_id = v_uid AND ct.stare = 'activ')\n"],
  ['ERP: fara rolul authenticated', "  IF current_setting('role', true) IS DISTINCT FROM 'authenticated' OR ", '  IF '],
  ['ERP: fara clasificarea erp (conturi_tip)', "     OR NOT EXISTS (SELECT 1 FROM public.conturi_tip t WHERE t.auth_user_id = v_uid AND t.tip = 'erp') THEN", ' THEN'],
  ['ERP: fara unicitatea profilului', '     OR (SELECT count(*) FROM public.profiles q WHERE q.employee_id = v_emp) <> 1\n', ''],
  ['ERP: fara contul teren viu pe fisa', "     OR EXISTS (SELECT 1 FROM public.conturi_teren ct WHERE ct.employee_id = v_emp AND ct.stare <> 'revocat') THEN", ' THEN'],
  ['ERP: profil cu rolul teren acceptat', " AND p.role IS DISTINCT FROM 'teren';", ';'],
  ['teren: fara rolul teren', "    IF current_setting('role', true) IS DISTINCT FROM 'teren'\n       OR ", '    IF '],
  ['teren: fara sesiunea de 15 minute', ' OR public.fn_portal_sesiune_valida(v_uid) IS NOT TRUE THEN\n      RAISE', ' THEN\n      RAISE'],
  ['disponibil: mereu adevarat', '  RETURN public.fn_portal_angajat_curent() IS NOT NULL;', '  RETURN true;'],
  ['trigger: depunerea fara identitate', '      IF public.fn_portal_angajat_curent() IS DISTINCT FROM NEW.employee_id THEN', '      IF false THEN'],
  ['trigger: anularea fara identitate', '      IF public.fn_portal_angajat_curent() IS DISTINCT FROM OLD.employee_id THEN', '      IF false THEN'],
  ['observatie: autorul se notifica pe sine', "   WHERE d.pid IS NOT NULL AND d.pid IS DISTINCT FROM v_uid\n     AND NOT EXISTS (SELECT 1 FROM public.profiles s WHERE s.id = d.pid AND s.employee_id = v_emp)\n",
    '   WHERE d.pid IS NOT NULL\n'],
  ['observatie: autorul conteaza ca preia', "\n                   AND pd2.profile_id IS DISTINCT FROM v_uid\n                   AND NOT EXISTS (SELECT 1 FROM public.profiles q WHERE q.id = pd2.profile_id AND q.employee_id = v_emp))", ')'],
  ['drepturi: GRANT pe alta functie (sesiunea de 15 minute)', 'public.fn_portal_observatie_lista(bigint, integer)\n  TO authenticated;',
    'public.fn_portal_observatie_lista(bigint, integer), public.fn_portal_sesiune_stare()\n  TO authenticated;'],
  ['drepturi: disponibilitatea pentru anon', 'GRANT EXECUTE ON FUNCTION public.fn_portal_acces_disponibil() TO authenticated, teren;',
    'GRANT EXECUTE ON FUNCTION public.fn_portal_acces_disponibil() TO authenticated, teren, anon;'],
  ['drepturi: identitatea executabila de authenticated', 'GRANT EXECUTE ON FUNCTION public.fn_portal_acces_disponibil() TO authenticated, teren;',
    'GRANT EXECUTE ON FUNCTION public.fn_portal_acces_disponibil() TO authenticated, teren;\nGRANT EXECUTE ON FUNCTION public.fn_portal_angajat_curent() TO authenticated;'],
]

if (ruleaza('t5')) {
  console.log('t5 - mutanti (prinsi de comportament SI de poarta / postconditie)')
  const fara = t => t.slice(0, t.indexOf('-- --- 7. Postconditii'))
  let prinse = 0
  for (const [nume, de, cu] of M) {
    if (arg('--mutanti') && !nume.includes(arg('--mutanti'))) continue   // subset la depanare; rularea completa = fara filtru
    if (MIG.split(de).length !== 2) { ok(false, `mutant "${nume}": textul cautat nu apare exact o data`); continue }
    const mut = MIG.split(de).join(cu)
    let compAb = []
    try { const db = await bazaF1c(DATE_BAZA); await aplicaMig(db, fara(mut)); compAb = [...await verifStatic(db), ...await toateVerif(db)] }
    catch (e) { compAb = ['aplicarea fara postconditii a esuat: ' + e.message] }
    let poarta = false
    try { const db = await bazaF1c(DATE_BAZA); await aplicaMig(db, mut) } catch (e) { poarta = /20270307a/.test(e.message) }
    const prins = compAb.length > 0 && poarta
    if (prins) prinse++
    ok(prins, `mutant "${nume}": comportament ${compAb.length ? 'PRINS (' + compAb[0].slice(0, 110) + ')' : 'NEPRINS'}; poarta ${poarta ? 'PRINS' : 'NEPRINS'}`)
  }
  console.log(`  mutanti prinsi: ${prinse}/${M.length}`)
}

// fixture-ul PG17 (scripts/portal/test_erp_concurenta_pg17.sh): aceleasi date + migrarea (sau un mutant de concurenta, fara postconditii)
// Mutantul de CONCURENTA (se vede doar cu doua sesiuni): observatia (singurul RPC al angajatului continut in 20270307a) fara cele doua
// reverificari ale identitatii de dupa lock-uri; scripts/portal/test_erp_concurenta_pg17.sh (ERP_MUTANT=1) TREBUIE atunci sa pice pe E3.
const MC_DE = '  IF public.fn_portal_angajat_eligibil(v_emp) IS NOT TRUE OR public.fn_portal_angajat_curent() IS DISTINCT FROM v_emp THEN\n'
if (process.argv.includes('--scrie-fixture')) {
  const f = arg('--scrie-fixture')
  let mig = MIG
  if (process.argv.includes('--mutant')) {
    if (mig.split(MC_DE).length !== 3) { console.log('mutant de concurenta: textul nu apare exact de doua ori'); process.exit(2) }
    mig = mig.split(MC_DE).join('  IF false THEN\n')
    mig = mig.slice(0, mig.indexOf('-- --- 7. Postconditii'))
  }
  writeFileSync(f, fixturaPG(DATE_BAZA, mig))
  console.log('fixture PG17 scris in', f)
}
console.log(`\n${nrOk} OK, ${esec} NU`)
process.exit(esec ? 1 : 0)
