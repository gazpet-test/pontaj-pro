// Proba LOCALA a migrarii 20270305a (portal angajat F1a) pe PGlite 0.4.x (PostgreSQL 17.5) - NU atinge nicio baza reala.
// Baza: scripts/pglite/portal_f1a_baza.mjs (postgres NOSUPERUSER, roluri Supabase, drepturi implicite, schelet din dump-ul clonei 177,
// poarta E1 verbatim din 20261118a, securizarea = inlocuitorul de proba pana exista 20270304a).
// Sectiuni (--sectiune t0,t1,...; implicit toate):
//   t0  validatorul runnerului, refuzurile migrarii (fara marcaj / fara securizare / poarta E1 schimbata / trigger nou / a doua aplicare), aplicarea
//   t1  drepturile: teren fara niciun drept pe tabele (amprenta ACL), EXECUTE exact pe RPC-uri, poarta F1 = poarta E1 dinainte, izolarea rolurilor
//   t2  rutarea: fiecare caz din spec 4.1 (exemplele inclusiv), orele, fereastra de 14 zile, egalitatile, profilurile indisponibile
//   t3  concediul: depunere (ruta, motiv, idempotenta, refuzuri), sold, lista, anulare (CAS), fail-closed, decizii MP / HR cu versiune,
//       A -> B -> A, auto-aprobare, masina de stari pe toate caile (si RPC-urile securizarii), versiunea la orice UPDATE
//   t4  observatiile: depunere, sef de santier in copie, notificari, limita 10 / zi, idempotenta, validari, poza, izolare, HR (preia / raspunde)
//   t5  revenirea: refuz cu date, aplicare -> revenire -> stare identica -> reaplicare
//   t6  MUTANTI ai migrarii (fiecare TREBUIE prins de o verificare de comportament)
// Concurenta reala (doua sesiuni) nu se poate in PGlite (o conexiune): scripts/portal/test_f1a_concurenta_pg17.sh (pe clona PG17).
// Rulare (din radacina repo-ului; python3 in PATH pentru validator):
//   npm install --prefix .tmp/pglite @electric-sql/pglite@0.4 && node scripts/pglite/test_portal_f1a_local.mjs
import { execFileSync } from 'node:child_process'
import { randomUUID, createHash } from 'node:crypto'
import { join } from 'node:path'
import { writeFileSync } from 'node:fs'
import { ROOT, MIG, REV, F_MIG, F_REV, NUME, bazaNoua, caRunner, aplicaMig, revino, SECURIZARE_REALA, fixturaPG, citeste } from './portal_f1a_baza.mjs'

const arg = n => { const i = process.argv.indexOf(n); return i >= 0 ? process.argv[i + 1] : null }
const SECTIUNI = (arg('--sectiune') || 't0,t1,t2,t3,t4,t5,t6,t7').split(',')
const ruleaza = s => SECTIUNI.includes(s)
let esec = 0, nrOk = 0
const ok = (cond, msg) => { if (cond) { nrOk++; console.log('  OK  ' + msg) } else { esec++; console.log('  NU  ' + msg) } }

const validator = fisier => {
  try {
    const o = execFileSync('bash', ['-c', 'exec python3 "$@"', '_', join(ROOT, 'scripts/livrare_validator.py'), fisier, 'reg_0123456789abcdef'],
      { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
    return { ok: true, out: o.trim() }
  } catch (e) { return { ok: false, out: String(e.stderr || e.message).trim() } }
}

// ---- identitati sintetice (fara date personale) ----
const u = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const P = {
  A: u(100), B: u(101), C: u(102), D: u(103), E: u(104),                 // conturi teren (angajati 100..104)
  MP1: u(200), MP2: u(201), MP3a: u(202), MP3b: u(2021), MP4: u(203), MP5: u(204), MP7: u(206), MPS: u(207),
  HR1: u(300), OWN: u(301), VIEW: u(302), X: u(303), HR2: u(304), S1: u(310), HRANG: u(305)
}
const DATE_BAZA = `
INSERT INTO public.employees (id, name, active, termination_date, co_maxim_zile) VALUES
  (100, 'ANG_A T', true, NULL, 21), (101, 'ANG_B T', true, NULL, 21), (102, 'ANG_C T', true, NULL, 21), (103, 'ANG_D T', false, NULL, 21),
  (104, 'ANG_E T', true, NULL, 25),
  (200, 'MP_1 T', true, NULL, 21), (201, 'MP_2 T', true, NULL, 21), (202, 'MP_3 T', true, NULL, 21), (203, 'MP_4 T', true, NULL, 21),
  (204, 'MP_5 T', true, DATE '2020-01-01', 21), (205, 'MP_6 T', true, NULL, 21), (206, 'MP_7 T', true, NULL, 21), (207, 'MP_S T', true, NULL, 21),
  (300, 'HR_1 T', true, NULL, 21), (301, 'OWN T', true, NULL, 21), (302, 'VIEW T', true, NULL, 21), (303, 'X T', true, NULL, 21),
  (304, 'HR_2 T', true, NULL, 21), (305, 'HR_ANG T', true, NULL, 21), (310, 'SEF_1 T', true, NULL, 21);
INSERT INTO auth.users (id, email, banned_until) SELECT x, NULL, NULL FROM unnest(ARRAY[
  '${P.A}','${P.B}','${P.C}','${P.D}','${P.E}','${P.MP1}','${P.MP2}','${P.MP3a}','${P.MP3b}','${P.MP4}','${P.MP5}','${P.MP7}','${P.MPS}',
  '${P.HR1}','${P.OWN}','${P.VIEW}','${P.X}','${P.HR2}','${P.S1}','${P.HRANG}']::uuid[]) x;
UPDATE auth.users SET banned_until = now() + interval '10 years' WHERE id = '${P.MP4}';
INSERT INTO public.profiles (id, name, role, is_owner, employee_id) VALUES
  ('${P.A}', 'ANG_A T', 'teren', false, 100), ('${P.B}', 'ANG_B T', 'teren', false, 101), ('${P.C}', 'ANG_C T', 'teren', false, 102),
  ('${P.D}', 'ANG_D T', 'teren', false, 103), ('${P.E}', 'ANG_E T', 'teren', false, 104),
  ('${P.MP1}', 'MP_1 T', 'manager_santier', false, 200), ('${P.MP2}', 'MP_2 T', 'manager_santier', false, 201),
  ('${P.MP3a}', 'MP_3a T', 'manager_santier', false, 202), ('${P.MP3b}', 'MP_3b T', 'manager_santier', false, 202),
  ('${P.MP4}', 'MP_4 T', 'manager_santier', false, 203), ('${P.MP5}', 'MP_5 T', 'manager_santier', false, 204),
  ('${P.MP7}', 'MP_7 T', 'teren', false, 206), ('${P.MPS}', 'MP_S T', 'manager_santier', false, 207),
  ('${P.HR1}', 'HR_1 T', 'hr', false, 300), ('${P.OWN}', 'OWN T', 'superadmin', true, 301), ('${P.VIEW}', 'VIEW T', 'hr', false, 302),
  ('${P.X}', 'X T', 'manager', false, 303), ('${P.HR2}', 'HR_2 T', 'hr', false, 304), ('${P.S1}', 'SEF_1 T', 'manager_santier', false, 310),
  ('${P.HRANG}', 'HR_ANG T', 'hr', false, 305);
INSERT INTO public.user_module_access (profile_id, module, access_level) VALUES ('${P.HR1}', 'hr', 'editor'), ('${P.HR2}', 'hr', 'admin'),
  ('${P.VIEW}', 'hr.training', 'viewer'), ('${P.X}', 'logistica', 'editor'), ('${P.HRANG}', 'hr', 'editor');
INSERT INTO public.conturi_tip (auth_user_id, tip) SELECT id, CASE WHEN id IN ('${P.A}','${P.B}','${P.C}','${P.D}','${P.E}','${P.MP7}') THEN 'teren' ELSE 'erp' END
  FROM auth.users;
INSERT INTO public.conturi_teren (auth_user_id, employee_id, stare) VALUES ('${P.A}', 100, 'activ'), ('${P.B}', 101, 'activ'),
  ('${P.C}', 102, 'revocat'), ('${P.D}', 103, 'activ'), ('${P.E}', 104, 'activ'), ('${P.MP7}', 206, 'activ');
INSERT INTO public.executie_proiecte (id, nume, cod_intern, activ, mp_employee_id, sef_santier_employee_id) VALUES
  (10, 'P10', 'C10', true, 200, 310), (11, 'P11', 'C11', true, 201, NULL), (12, 'P12', 'C12', true, NULL, NULL), (13, 'P13', 'C13', false, 200, 310),
  (14, 'P14', 'C14', true, 200, NULL), (15, 'P15', 'C15', true, 202, NULL), (16, 'P16', 'C16', true, 203, NULL), (17, 'P17', 'C17', true, 204, NULL),
  (18, 'P18', 'C18', true, 205, NULL), (19, 'P19', 'C19', true, 206, NULL), (20, 'P20', 'C20', true, 100, NULL), (21, 'P21', 'C21', true, 207, NULL);
INSERT INTO public.sites (id, name, proiect_id) VALUES (1, 'S1', 10), (2, 'S2', 11), (3, 'S3', NULL), (4, 'S4', 12), (5, 'S5', 13), (6, 'S6', 14),
  (7, 'S7', 15), (8, 'S8', 16), (9, 'S9', 17), (10, 'S10', 18), (11, 'S11', 19), (12, 'S12', 20), (13, 'S13', 21), (14, 'S14', 999);
INSERT INTO public.calendar_days (date, type) VALUES (DATE '2027-03-03', 'legal');`

const ziuaRO = (d = new Date()) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Bucharest', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d)
const plusZile = (iso, n) => { const d = new Date(iso + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10) }
const AZI = ziuaRO()
const ts = (zi, ora) => ora.includes(' ') ? `${ora}:00+02` : `${zi} ${ora}:00+02`

async function bazaAplicata() {
  const db = await bazaNoua()
  await db.exec(DATE_BAZA)
  await aplicaMig(db)
  return db
}
const ex = async (db, sql) => { await db.exec('RESET ROLE'); await db.exec(sql) }
const q = async (db, sql, p) => { await db.exec('RESET ROLE'); return (await db.query(sql, p)).rows }
const val = async (db, sql, p) => { const r = (await q(db, sql, p))[0]; return r ? Object.values(r)[0] : undefined }
async function caRol(db, rol, uid, sql, params) {
  await db.exec(`RESET ROLE; BEGIN; SET LOCAL ROLE ${rol};`)
  if (uid) await db.query(`SELECT set_config('request.jwt.claim.sub', $1, true)`, [uid])
  try { const r = await db.query(sql, params); await db.exec('COMMIT'); return { rows: r.rows } }
  catch (e) { await db.exec('ROLLBACK'); return { err: e.code || 'X', msg: e.message } }
}
const rez = r => r.err ? r : r.rows[0]?.r
const teren = (db, uid, sql, p) => caRol(db, 'teren', uid, sql, p)
const erp = (db, uid, sql, p) => caRol(db, 'authenticated', uid, sql, p)
async function pontaj(db, emp, randuri) {
  await q(db, 'DELETE FROM public.pontaj_records WHERE employee_id = $1', [emp])
  for (const [zi, site, inn, out, pauza = true] of randuri)
    await q(db, 'INSERT INTO public.pontaj_records (employee_id, date, site_id, check_in, check_out, lunch_break) VALUES ($1,$2,$3,$4,$5,$6)',
      [emp, zi, site, inn === null ? null : ts(zi, inn), out === null ? null : ts(zi, out), pauza])
}
const ruta = async (db, emp, zi, rol = 'mp') => (await q(db, 'SELECT profil, motiv, zi_aleasa::text AS zi FROM public.fn_portal_ruta($1, $2, $3)', [emp, zi, rol]))[0]
const depune = async (db, uid, s, e, cheie = randomUUID()) =>
  rez(await teren(db, uid, 'SELECT public.fn_portal_concediu_depune($1::uuid, $2::date, $3::date) AS r', [cheie, s, e]))
const cerere = async (db, id) => (await q(db, 'SELECT * FROM public.hr_cereri_concediu WHERE id = $1', [id]))[0]
const mpDecide = async (db, uid, id, dec, motiv, stare, v) =>
  rez(await erp(db, uid, 'SELECT public.fn_concediu_mp_decide($1, $2, $3, $4, $5) AS r', [id, dec, motiv, stare, v]))
const hrDecide = async (db, uid, id, pas, motiv, stare, v) =>
  rez(await erp(db, uid, 'SELECT public.fn_concediu_hr_decide($1, $2, $3, $4, $5) AS r', [id, pas, motiv, stare, v]))
const reasigneaza = async (db, uid, id, nou, motiv, stare, vechi, v) =>
  rez(await erp(db, uid, 'SELECT public.fn_concediu_hr_reasigneaza($1, $2, $3, $4, $5, $6) AS r', [id, nou, motiv, stare, vechi, v]))
const obsDepune = async (db, uid, zi, tip, text, poza = null, cheie = randomUUID()) =>
  rez(await teren(db, uid, 'SELECT public.fn_portal_observatie_depune($1::uuid, $2::date, $3, $4, $5::uuid) AS r', [cheie, zi, tip, text, poza]))
// cerere de lucru in starea dorita, scrisa ca sistemul (fara JWT): sursa portal cu cheie, aprobator dat
async function cerereSistem(db, emp, s, e, aprobator, { sursa = 'portal', status = 'depusa' } = {}) {
  const portal = sursa === 'portal'
  if (!portal) return val(db, `INSERT INTO public.hr_cereri_concediu (employee_id, an, data_start, data_sfarsit, nr_zile_lucratoare, aprobator_id, status, sursa)
    VALUES ($1, extract(year FROM $2::date)::int, $2, $3, 1, $4, $5, $6) RETURNING id`, [emp, s, e, aprobator, status, sursa])
  return val(db, `INSERT INTO public.hr_cereri_concediu (employee_id, an, data_start, data_sfarsit, nr_zile_lucratoare, aprobator_id, status, sursa,
      motiv_rutare, portal_cheie, portal_hash) VALUES ($1, extract(year FROM $2::date)::int, $2, $3, 1, $4, $5, $6, $7, $8, $9) RETURNING id`,
    [emp, s, e, aprobator, status, sursa, portal ? (aprobator ? 'mp_din_pontaj' : 'hr_fara_mp') : null, portal ? randomUUID() : null,
     portal ? 'a'.repeat(64) : null])
}

// =================================================================================================================================
// verificarile de comportament (folosite si pe mutanti): fiecare intoarce lista abaterilor
// =================================================================================================================================
const VERIF = {
  // spec 4.1: fiecare caz si exemplele, cu pontajul angajatului 101 relativ la ziua D (luni 16.11.2026)
  async ruta(db) {
    const D = '2026-11-16', ieri = '2026-11-15', ab = []
    const caz = async (nume, randuri, asteptat, zi = D, rol = 'mp') => {
      await pontaj(db, 101, randuri)
      const r = await ruta(db, 101, zi, rol)
      const got = { profil: r.profil, motiv: r.motiv }
      if (JSON.stringify(got) !== JSON.stringify(asteptat)) ab.push(`${nume}: ${JSON.stringify(got)} != ${JSON.stringify(asteptat)}`)
    }
    await caz('(D, 8h, MP-A) -> mp_din_pontaj', [[D, 1, '07:00', '16:00']], { profil: P.MP1, motiv: 'din_pontaj' })
    await caz('nepontat in D, ieri 8h -> ultimul_pontaj', [[ieri, 1, '07:00', '16:00']], { profil: P.MP1, motiv: 'ultimul_pontaj' })
    await caz('D: 8h MP-A si 8h MP-B -> ambiguu', [[D, 1, '07:00', '16:00'], [D, 2, '07:00', '16:00']], { profil: null, motiv: 'ambiguu' })
    await caz('D: 8h MP-A si 8h alt santier al MP-A -> MP-A', [[D, 1, '07:00', '16:00'], [D, 6, '07:00', '16:00']], { profil: P.MP1, motiv: 'din_pontaj' })
    await caz('D: 8h fara proiect si 8h MP-A -> ambiguu', [[D, 3, '07:00', '16:00'], [D, 1, '07:00', '16:00']], { profil: null, motiv: 'ambiguu' })
    await caz('D: 0h pe MP-A, 0h pe MP-B -> ambiguu', [[D, 1, null, null], [D, 2, '09:00', '08:00']], { profil: null, motiv: 'ambiguu' })
    await caz('ieri doua randuri egale MP-A -> MP-A ultimul_pontaj', [[ieri, 1, '07:00', '12:00'], [ieri, 1, '13:00', '18:00']], { profil: P.MP1, motiv: 'ultimul_pontaj' })
    await caz('egale fara proiect + proiect fara MP -> fara_rol', [[D, 3, '07:00', '16:00'], [D, 4, '07:00', '16:00']], { profil: null, motiv: 'fara_rol' })
    await caz('MP(x) si INDISPONIBIL -> ambiguu', [[D, 1, '07:00', '16:00'], [D, 7, '07:00', '16:00']], { profil: null, motiv: 'ambiguu' })
    await caz('doua INDISPONIBIL diferite -> indisponibil', [[D, 7, '07:00', '16:00'], [D, 8, '07:00', '16:00']], { profil: null, motiv: 'indisponibil' })
    await caz('mai multe ore castiga (MP-B 9h > MP-A 8h)', [[D, 1, '07:00', '16:00'], [D, 2, '07:00', '17:00']], { profil: P.MP2, motiv: 'din_pontaj' })
    await caz('pauza de masa scade 1h (fara pauza 8h = cu pauza 9h)', [[D, 1, '07:00', '15:00', false], [D, 2, '07:00', '16:00', true]], { profil: null, motiv: 'ambiguu' })
    await caz('ore negative / NULL = 0, randul valid castiga', [[D, 1, '16:00', '07:00'], [D, 2, '07:00', '08:00', false]], { profil: P.MP2, motiv: 'din_pontaj' })
    await caz('peste 24 h = invalid = 0', [[D, 1, '07:00', plusZile(D, 1) + ' 08:00', false], [D, 2, '07:00', '08:00', false]], { profil: P.MP2, motiv: 'din_pontaj' })
    await caz('ziua cea mai recenta castiga, nu orele', [[ieri, 2, '06:00', '20:00'], [D, 1, '07:00', '08:00']], { profil: P.MP1, motiv: 'din_pontaj' })
    await caz('rand fara site_id ignorat', [[D, null, '07:00', '16:00'], [ieri, 1, '07:00', '16:00']], { profil: P.MP1, motiv: 'ultimul_pontaj' })
    await caz('fereastra: D-13 inclus', [[plusZile(D, -13), 1, '07:00', '16:00']], { profil: P.MP1, motiv: 'ultimul_pontaj' })
    await caz('fereastra: D-14 exclus -> fara_pontaj', [[plusZile(D, -14), 1, '07:00', '16:00']], { profil: null, motiv: 'fara_pontaj' })
    await caz('pontajul de dupa D ignorat', [[plusZile(D, 1), 1, '07:00', '16:00']], { profil: null, motiv: 'fara_pontaj' })
    await caz('santier fara proiect -> fara_rol', [[D, 3, '07:00', '16:00']], { profil: null, motiv: 'fara_rol' })
    await caz('proiect fara MP -> fara_rol', [[D, 4, '07:00', '16:00']], { profil: null, motiv: 'fara_rol' })
    await caz('proiect inactiv -> fara_rol', [[D, 5, '07:00', '16:00']], { profil: null, motiv: 'fara_rol' })
    await caz('proiect inexistent -> fara_rol', [[D, 14, '07:00', '16:00']], { profil: null, motiv: 'fara_rol' })
    await caz('MP cu doua profiluri -> indisponibil', [[D, 7, '07:00', '16:00']], { profil: null, motiv: 'indisponibil' })
    await caz('MP cu cont blocat (revocat) -> indisponibil', [[D, 8, '07:00', '16:00']], { profil: null, motiv: 'indisponibil' })
    await caz('MP cu fisa incetata -> indisponibil', [[D, 9, '07:00', '16:00']], { profil: null, motiv: 'indisponibil' })
    await caz('MP fara profil -> indisponibil', [[D, 10, '07:00', '16:00']], { profil: null, motiv: 'indisponibil' })
    await caz('MP cu cont teren -> indisponibil', [[D, 11, '07:00', '16:00']], { profil: null, motiv: 'indisponibil' })
    await caz('niciun pontaj -> fara_pontaj', [], { profil: null, motiv: 'fara_pontaj' })
    await caz('sef de santier: proiect cu sef -> profilul sefului', [[D, 1, '07:00', '16:00']], { profil: P.S1, motiv: 'din_pontaj' }, D, 'sef')
    await caz('sef de santier: proiect fara sef -> fara_rol', [[D, 2, '07:00', '16:00']], { profil: null, motiv: 'fara_rol' }, D, 'sef')
    // angajatul el insusi MP pe proiectul lui (100 pe santierul 12)
    await pontaj(db, 100, [[D, 12, '07:00', '16:00']])
    const r = await ruta(db, 100, D)
    if (r.profil !== null || r.motiv !== 'indisponibil') ab.push('angajatul MP pe propriul proiect: ' + JSON.stringify(r))
    await pontaj(db, 100, []); await pontaj(db, 101, [])
    return ab
  },
  // depunere -> MP -> HR, cu versiune; anulare; auto-aprobare; A -> B -> A
  async flux(db) {
    const ab = [], s = '2027-03-01', e = '2027-03-05'
    await pontaj(db, 101, [[AZI, 1, '07:00', '16:00']])
    const d = await depune(db, P.B, s, e)
    if (d?.err || d.destinatar_rol !== 'manager_proiect' || d.destinatar_nume !== 'MP_1 T' || d.nr_zile_lucratoare !== 4 || d.versiune !== 1)
      ab.push('depunere: ' + JSON.stringify(d))
    if (d?.err) return ab
    const c1 = await cerere(db, d.id)
    if (c1.aprobator_id !== P.MP1 || c1.motiv_rutare !== 'mp_din_pontaj' || c1.sursa !== 'portal' || c1.an !== 2027) ab.push('cererea: ' + JSON.stringify(c1))
    // alt MP / HR ca MP / solicitantul nu decid pe calea MP
    if ((await mpDecide(db, P.MP2, d.id, 'aproba', null, 'depusa', 1))?.err !== '42501') ab.push('alt MP a decis')
    if ((await mpDecide(db, P.HR1, d.id, 'aproba', null, 'depusa', 1))?.err !== '42501') ab.push('HR a decis pe calea MP')
    // versiune veche
    if ((await mpDecide(db, P.MP1, d.id, 'aproba', null, 'depusa', 7))?.err !== 'PT409') ab.push('MP pe versiune gresita nu a dat conflict')
    const m = await mpDecide(db, P.MP1, d.id, 'aproba', null, 'depusa', 1)
    if (m?.err || m.stare !== 'aprobata_mp' || m.versiune !== 2) ab.push('MP aproba: ' + JSON.stringify(m))
    const c2 = await cerere(db, d.id)
    if (c2.semnat_mp_de !== P.MP1 || !c2.semnat_mp_la) ab.push('semnatura MP lipsa')
    if ((await hrDecide(db, P.VIEW, d.id, 'hr', null, 'aprobata_mp', 2))?.err !== '42501') ab.push('viewer hr.training a decis')
    if ((await hrDecide(db, P.HR1, d.id, 'hr', null, 'aprobata_mp', 1))?.err !== 'PT409') ab.push('HR pe versiune veche nu a dat conflict')
    const h = await hrDecide(db, P.HR1, d.id, 'hr', null, 'aprobata_mp', 2)
    if (h?.err || h.stare !== 'aprobata' || h.versiune !== 3) ab.push('HR aproba: ' + JSON.stringify(h))
    // anularea: doar depusa, doar a lui, CAS pe versiune
    const d2 = await depune(db, P.B, '2027-04-05', '2027-04-06')
    if ((rez(await teren(db, P.A, 'SELECT public.fn_portal_concediu_anuleaza($1, $2) AS r', [d2.id, 1])))?.err !== 'PT404') ab.push('A a anulat cererea lui B')
    if ((rez(await teren(db, P.B, 'SELECT public.fn_portal_concediu_anuleaza($1, $2) AS r', [d2.id, 9])))?.err !== 'PT409') ab.push('anulare pe versiune gresita')
    const an = rez(await teren(db, P.B, 'SELECT public.fn_portal_concediu_anuleaza($1, $2) AS r', [d2.id, 1]))
    if (an?.err || an.stare !== 'anulata' || an.versiune !== 2) ab.push('anulare: ' + JSON.stringify(an))
    if ((rez(await teren(db, P.B, 'SELECT public.fn_portal_concediu_anuleaza($1, $2) AS r', [d.id, 3])))?.err !== 'PT409') ab.push('anulare dupa aprobare')
    // A -> B -> A (spec 4.1): decizia veche a lui A dupa doua reasignari, starea tot depusa -> conflict
    const d3 = await depune(db, P.B, '2027-05-03', '2027-05-04')
    if ((await reasigneaza(db, P.HR1, d3.id, P.MP2, 'mutat', 'depusa', P.MP1, 1))?.err) ab.push('reasignare A->B')
    if ((await reasigneaza(db, P.HR1, d3.id, P.MP1, 'inapoi', 'depusa', P.MP2, 2))?.err) ab.push('reasignare B->A')
    if ((await mpDecide(db, P.MP1, d3.id, 'aproba', null, 'depusa', 1))?.err !== 'PT409') ab.push('A->B->A: decizia veche a lui A a trecut')
    if ((await reasigneaza(db, P.HR2, d3.id, P.MP2, 'vechi', 'depusa', P.MP1, 1))?.err !== 'PT409') ab.push('A->B->A: reasignarea pe versiunea veche a trecut')
    if ((await mpDecide(db, P.MP1, d3.id, 'respinge', 'nu', 'depusa', 3))?.stare !== 'respinsa') ab.push('A pe versiunea curenta nu a putut respinge')
    // reasignare concurenta simulata: ambii operatori au vazut versiunea 1
    const d4 = await depune(db, P.B, '2027-06-07', '2027-06-08')
    const r1 = await reasigneaza(db, P.HR1, d4.id, P.MP2, 'op1', 'depusa', P.MP1, 1)
    const r2 = await reasigneaza(db, P.HR2, d4.id, null, 'op2', 'depusa', P.MP1, 1)
    if (r1?.err || r2?.err !== 'PT409') ab.push('doi operatori: ' + JSON.stringify([r1, r2]))
    // MP-ul vechi nu mai vede cererea; cel nou o vede cu versiunea
    const l1 = (await erp(db, P.MP1, 'SELECT id FROM public.fn_concediu_mp_lista()')).rows.map(x => x.id)
    const l2 = (await erp(db, P.MP2, 'SELECT id, versiune, stare, aprobator_id FROM public.fn_concediu_mp_lista()')).rows
    if (l1.includes(d4.id) || !l2.some(x => x.id === d4.id && x.versiune === 2 && x.aprobator_id === P.MP2)) ab.push('lista MP dupa reasignare')
    // HR pasul MP: motiv obligatoriu
    if ((await hrDecide(db, P.HR1, d4.id, 'mp', '  ', 'depusa', 2))?.err !== 'PT400') ab.push('HR pas MP fara motiv')
    const hm = await hrDecide(db, P.HR1, d4.id, 'mp', 'MP in concediu', 'depusa', 2)
    if (hm?.err || (await cerere(db, d4.id)).motiv_pas_mp !== 'MP in concediu') ab.push('HR pas MP cu motiv: ' + JSON.stringify(hm))
    await pontaj(db, 101, [])
    return ab
  },
  // nimeni nu-si aproba propria cerere; masina de stari pe caile securizarii si pe UPDATE direct ca postgres cu JWT
  async stari(db) {
    const ab = []
    // cererea angajatului HR_ANG (305) creata de sistem, aprobator = el insusi -> nici MP, nici HR
    const c = await cerereSistem(db, 305, '2030-07-05', '2030-07-06', P.HRANG, { sursa: 'erp' })
    if (!(await mpDecide(db, P.HRANG, c, 'aproba', null, 'depusa', 1))?.err) ab.push('auto-aprobare MP')
    if ((await hrDecide(db, P.HRANG, c, 'mp', 'eu', 'depusa', 1))?.err !== '42501') ab.push('auto-aprobare HR (decide)')
    if (!(rez(await erp(db, P.HRANG, 'SELECT public.fn_concediu_hr_semneaza($1, $2) AS r', [c, 'mp'])))?.err) ab.push('auto-aprobare HR (semneaza securizare)')
    if ((await reasigneaza(db, P.HRANG, c, P.MP1, 'x', 'depusa', P.HRANG, 1))?.err !== '42501') ab.push('HR reasigneaza propria cerere')
    if ((await reasigneaza(db, P.HR1, c, P.HRANG, 'x', 'depusa', P.HRANG, 1))?.err !== 'PT400') ab.push('reasignare fara schimbare acceptata')
    // calea veche a securizarii pe o cerere din portal: pasul MP de catre HR fara motiv = refuz (trigger); pe o cerere ERP = ca azi
    const cp = await cerereSistem(db, 104, '2030-07-12', '2030-07-13', P.MP1)
    if (!(rez(await erp(db, P.HR1, 'SELECT public.fn_concediu_hr_semneaza($1, $2) AS r', [cp, 'mp'])))?.err) ab.push('securizare: pas MP pe portal fara motiv')
    // reasignarea spre profiluri invalide: profil dublu, cont blocat, cont teren, solicitantul
    for (const [nume, p] of [['profil dublu', P.MP3a], ['cont blocat', P.MP4], ['cont teren', P.MP7], ['solicitantul', P.E]])
      if ((await reasigneaza(db, P.HR1, cp, p, 'x', 'depusa', P.MP1, 1))?.err !== 'PT400') ab.push('reasignare spre ' + nume)
    const ce = await cerereSistem(db, 104, '2030-07-19', '2030-07-20', P.MP1, { sursa: 'erp' })
    const s1 = rez(await erp(db, P.HR1, 'SELECT public.fn_concediu_hr_semneaza($1, $2) AS r', [ce, 'mp']))
    if (s1?.err) ab.push('securizare: pas MP pe cerere ERP: ' + JSON.stringify(s1))
    const s2 = rez(await erp(db, P.HR1, 'SELECT public.fn_concediu_hr_semneaza($1, $2) AS r', [ce, 'hr']))
    if (s2?.err || s2.versiune !== 3) ab.push('securizare: pas HR + versiune: ' + JSON.stringify(s2))
    // UPDATE direct ca postgres, cu JWT de MP / necunoscut: tranzitii si coloane interzise
    const cd = await cerereSistem(db, 104, '2030-08-02', '2030-08-03', P.MP1)
    const direct = async (uid, set) => {
      await db.exec('RESET ROLE; BEGIN'); await db.query(`SELECT set_config('request.jwt.claim.sub', $1, true)`, [uid])
      try { await db.query(`UPDATE public.hr_cereri_concediu SET ${set} WHERE id = ${cd}`); await db.exec('ROLLBACK'); return 'trecut' }
      catch (e) { await db.exec('ROLLBACK'); return e.message }
    }
    if (await direct(P.X, `status = 'aprobata_mp', semnat_mp_de = '${P.X}', semnat_mp_la = now()`) === 'trecut') ab.push('necunoscut a aprobat direct')
    if (await direct(P.MP1, `status = 'aprobata', semnat_hr_de = '${P.MP1}', semnat_hr_la = now()`) === 'trecut') ab.push('MP a sarit pasul HR')
    if (await direct(P.MP1, `status = 'aprobata_mp', semnat_mp_de = '${P.MP1}', semnat_mp_la = now(), data_sfarsit = DATE '2030-08-09'`) === 'trecut') ab.push('MP a schimbat perioada')
    if (await direct(P.MP1, `status = 'aprobata_mp', semnat_mp_de = '${P.MP2}', semnat_mp_la = now()`) === 'trecut') ab.push('MP a semnat in numele altuia')
    if (await direct(P.MP1, `status = 'respinsa'`) === 'trecut') ab.push('MP a respins fara motiv')
    if (await direct(P.HR1, `aprobator_id = '${P.MP2}'`) === 'trecut') ab.push('HR a schimbat aprobatorul fara reasignare')
    if (await direct(P.HR1, `employee_id = 101`) === 'trecut') ab.push('employee_id modificat')
    if (await direct(P.E, `status = 'aprobata_mp', semnat_mp_de = '${P.E}', semnat_mp_la = now()`) === 'trecut') ab.push('angajatul si-a aprobat cererea')
    if (await direct(P.E, `status = 'anulata', observatii = 'x'`) === 'trecut') ab.push('angajatul a schimbat si alte coloane')
    // consolidarea automata pornita de HR din ecran (fn_concediu_autogen -> fn_concediu_consolidare ruleaza cu JWT-ul omului): UPDATE-ul ei
    // (status 'anulata' + observatii) pe cererile 'reconciliere' trebuie sa treaca, si pe cererea proprie a omului HR; altfel = refuz
    const consolidare = async (uid, id) => {
      await db.exec('RESET ROLE; BEGIN'); await db.query(`SELECT set_config('request.jwt.claim.sub', $1, true)`, [uid])
      try {
        await db.query(`UPDATE public.hr_cereri_concediu cc SET status = 'anulata', observatii = coalesce(cc.observatii, '') || ' [auto] consolidata',
          updated_at = now() WHERE cc.id = $1 AND cc.status = 'depusa'`, [id])
        await db.exec('COMMIT'); return 'trecut'
      } catch (e) { await db.exec('ROLLBACK'); return e.message }
    }
    const rc1 = await cerereSistem(db, 104, '2030-10-07', '2030-10-07', null, { sursa: 'reconciliere' })
    const rc2 = await cerereSistem(db, 305, '2030-10-08', '2030-10-08', null, { sursa: 'reconciliere' })
    const rc3 = await cerereSistem(db, 104, '2030-10-09', '2030-10-09', null, { sursa: 'reconciliere' })
    const re1 = await cerereSistem(db, 104, '2030-10-10', '2030-10-10', null, { sursa: 'erp' })
    if (await consolidare(P.HR1, rc1) !== 'trecut') ab.push('consolidarea HR pe o cerere reconciliere')
    if (await consolidare(P.HRANG, rc2) !== 'trecut') ab.push('consolidarea HR pe propria cerere reconciliere')
    if (await consolidare(P.X, rc3) === 'trecut') ab.push('consolidarea de catre un cont oarecare')
    if (await consolidare(P.HR1, re1) === 'trecut') ab.push('HR a anulat o cerere ERP pe calea consolidarii')
    // versiunea: orice UPDATE o creste, si pe calea de sistem; clientul nu o poate alege
    await q(db, `UPDATE public.hr_cereri_concediu SET observatii = 'sistem', versiune = 77 WHERE id = $1`, [cd])
    if (Number(await val(db, 'SELECT versiune FROM public.hr_cereri_concediu WHERE id = $1', [cd])) !== 2) ab.push('versiunea nu e OLD + 1 pe calea de sistem')
    const ins = await val(db, `INSERT INTO public.hr_cereri_concediu (employee_id, an, data_start, data_sfarsit, nr_zile_lucratoare, versiune)
      VALUES (104, 2030, '2030-09-06', '2030-09-06', 1, 50) RETURNING versiune`)
    if (Number(ins) !== 1) ab.push('INSERT cu versiune aleasa de client')
    return ab
  },
  // portalul: idempotenta, refuzuri, sold, lista, izolare, fail-closed
  async portal(db) {
    const ab = []
    await pontaj(db, 100, [])
    const k = randomUUID()
    const a1 = await depune(db, P.A, '2027-10-04', '2027-10-05', k)
    const a2 = await depune(db, P.A, '2027-10-04', '2027-10-05', k)
    if (a1?.err || a2?.err || a2.id !== a1.id || a2.deja !== true || a1.deja !== false) ab.push('idempotenta: ' + JSON.stringify([a1, a2]))
    if (a1.destinatar_rol !== 'hr' || (await cerere(db, a1.id)).motiv_rutare !== 'hr_fara_pontaj' || (await cerere(db, a1.id)).aprobator_id !== null)
      ab.push('fara pontaj -> HR')
    if ((await depune(db, P.A, '2027-10-04', '2027-10-06', k))?.err !== 'PT409') ab.push('aceeasi cheie, alt continut')
    if ((await depune(db, P.B, '2027-10-04', '2027-10-05', k))?.err !== 'PT409') ab.push('aceeasi cheie, alt angajat')
    if (Number(await val(db, 'SELECT count(*) FROM public.hr_cereri_concediu WHERE portal_cheie = $1', [k])) !== 1) ab.push('duplicat')
    if ((await depune(db, P.A, '2027-10-05', '2027-10-08'))?.err !== 'PT409') ab.push('suprapunere')
    if ((await depune(db, P.A, '2027-12-30', '2028-01-04'))?.err !== 'PT400') ab.push('peste ani')
    if ((await depune(db, P.A, '2027-10-10', '2027-10-09'))?.err !== 'PT400') ab.push('interval inversat')
    if ((await depune(db, P.A, '2027-10-09', '2027-10-10'))?.err !== 'PT400') ab.push('fara zile lucratoare (weekend)')
    if ((await depune(db, P.A, '2027-03-03', '2027-03-03'))?.err !== 'PT400') ab.push('fara zile lucratoare (sarbatoare)')
    // fail-closed: cont revocat, fisa inactiva, cont blocat, fara JWT, rolul authenticated
    if ((await depune(db, P.C, '2027-11-01', '2027-11-02'))?.err !== '42501') ab.push('cont teren revocat')
    if ((await depune(db, P.D, '2027-11-01', '2027-11-02'))?.err !== '42501') ab.push('fisa inactiva')
    if ((await teren(db, null, 'SELECT * FROM public.fn_portal_concediu_lista()')).err !== '42501') ab.push('fara JWT')
    if ((await erp(db, P.A, 'SELECT * FROM public.fn_portal_concediu_lista()')).err !== '42501') ab.push('authenticated pe RPC teren')
    await q(db, `UPDATE auth.users SET banned_until = now() + interval '1 day' WHERE id = $1`, [P.E])
    if ((await teren(db, P.E, 'SELECT * FROM public.fn_portal_concediu_sold()')).err !== '42501') ab.push('cont blocat')
    await q(db, `UPDATE auth.users SET banned_until = NULL WHERE id = $1`, [P.E])
    // sold: drept 25, CO luate din pontaj (anul curent), in curs = depusa + aprobata_mp ale anului
    const an = Number(await val(db, 'SELECT extract(year FROM CURRENT_DATE)::int'))
    await q(db, `INSERT INTO public.pontaj_records (employee_id, date, norma, site_id) VALUES (104, make_date($1, 1, 5), 'CO', NULL),
      (104, make_date($1, 1, 6), 'CO', NULL), (104, make_date($1 - 1, 6, 6), 'CO', NULL), (104, make_date($1, 2, 2), 'CM', NULL)`, [an])
    const cs = await cerereSistem(db, 104, `${an}-03-02`, `${an}-03-04`, null, { sursa: 'erp' })
    await q(db, 'UPDATE public.hr_cereri_concediu SET nr_zile_lucratoare = 3 WHERE id = $1', [cs])
    await cerereSistem(db, 104, `${an}-04-06`, `${an}-04-06`, null, { sursa: 'erp', status: 'respinsa' })
    const sold = (await teren(db, P.E, 'SELECT * FROM public.fn_portal_concediu_sold()')).rows?.[0]
    if (!sold || sold.an !== an || sold.drept_zile !== 25 || sold.zile_luate !== 2 || sold.zile_in_curs !== 3 || sold.zile_ramase !== 20)
      ab.push('sold: ' + JSON.stringify(sold))
    // lista: doar ale lui, coloane fara pontaj
    const la = (await teren(db, P.A, 'SELECT * FROM public.fn_portal_concediu_lista()')).rows
    if (!la.length || la.some(x => x.id !== a1.id)) ab.push('lista A contine altceva')
    const col = Object.keys(la[0] || {}).sort().join(',')
    if (col !== 'an,data_sfarsit,data_start,depusa_la,destinatar_nume,destinatar_rol,id,motiv_respingere,nr_zile_lucratoare,se_poate_anula,stare,versiune')
      ab.push('coloanele listei: ' + col)
    // MP: lista nu da nimic altui cont; fn_concediu_mp_este_aprobator
    if ((await erp(db, P.X, 'SELECT * FROM public.fn_concediu_mp_lista()')).rows?.length !== 0) ab.push('lista MP pentru un cont oarecare')
    if ((await erp(db, P.MP1, 'SELECT public.fn_concediu_mp_este_aprobator() AS r')).rows?.[0]?.r !== true) ab.push('MP1 nu e aprobator desemnat')
    if ((await erp(db, P.X, 'SELECT public.fn_concediu_mp_este_aprobator() AS r')).rows?.[0]?.r !== false) ab.push('X apare aprobator')
    if ((await erp(db, P.MP4, 'SELECT public.fn_concediu_mp_este_aprobator() AS r')).rows?.[0]?.r !== false) ab.push('MP blocat apare aprobator')
    return ab
  },
  // Jakarinos r1: suprapunerea si auto-crearea pe caile HR, p_pas NULL, HR = aprobator, retry dupa miezul noptii, amprentele portii,
  // paginarea, calea fara JWT cu alt rol decat cel de sistem
  async r2(db) {
    const ab = []
    const hrCreeaza = async (uid, emp, s, e) => rez(await erp(db, uid,
      'SELECT public.fn_concediu_hr_creeaza($1, $2::date, $3::date, 1, $4, (SELECT pr.id FROM public.profiles pr ORDER BY pr.id LIMIT 1), NULL) AS r', [emp, s, e, 'erp']))
    const perioada = async (uid, id, s, e, stare, v) => rez(await erp(db, uid,
      'SELECT public.fn_concediu_hr_perioada($1, $2::date, $3::date, $4, $5) AS r', [id, s, e, stare, v]))
    // P1-3: HR nu creeaza cerere pentru sine; pentru altul da
    if ((await hrCreeaza(P.HRANG, 305, '2031-03-03', '2031-03-04'))?.err !== '42501') ab.push('HR si-a creat cerere')
    const c1 = await hrCreeaza(P.HR1, 104, '2031-03-03', '2031-03-05')
    if (c1?.err) ab.push('HR creeaza pentru altul: ' + JSON.stringify(c1))
    // cu JWT, o cerere noua porneste din 'depusa', fara semnaturi (INSERT direct ca postgres cu JWT de HR = forma unei functii DEFINER)
    await db.exec('RESET ROLE; BEGIN'); await db.query(`SELECT set_config('request.jwt.claim.sub', $1, true)`, [P.HR1])
    let ins = 'trecut'
    try { await db.query(`INSERT INTO public.hr_cereri_concediu (employee_id, an, data_start, data_sfarsit, nr_zile_lucratoare, status, semnat_hr_de, semnat_hr_la, sursa)
      VALUES (104, 2031, '2031-09-01', '2031-09-01', 1, 'aprobata', $1, now(), 'erp')`, [P.HR1]) } catch (e) { ins = e.message }
    await db.exec('ROLLBACK')
    if (!/CONCEDIU_STARE_INITIALA/.test(ins)) ab.push('cerere creata direct aprobata: ' + ins)
    // Jakarinos r6 P2: MP inlocuit pe toate proiectele, cu o cerere depusa inghetata pe el -> tabul ramane vizibil pana la reasignare
    {
      const cm = await cerereSistem(db, 104, '2031-12-01', '2031-12-02', P.MP2)
      await q(db, 'UPDATE public.executie_proiecte SET mp_employee_id = NULL WHERE mp_employee_id = 201')
      if ((await erp(db, P.MP2, 'SELECT public.fn_concediu_mp_este_aprobator() AS r')).rows?.[0]?.r !== true) ab.push('MP inlocuit cu cerere inghetata: tab ascuns')
      await q(db, `UPDATE public.hr_cereri_concediu SET status = 'anulata' WHERE id = $1`, [cm])
      if ((await erp(db, P.MP2, 'SELECT public.fn_concediu_mp_este_aprobator() AS r')).rows?.[0]?.r !== false) ab.push('MP inlocuit fara cereri depuse: tab vizibil')
      await q(db, 'UPDATE public.executie_proiecte SET mp_employee_id = 201 WHERE id = 11')
    }
    // Jakarinos r5 P1: anularea proprie cere contul teren ACTIV al fisei (contul revocat al lui 102 / profilul ERP al lui 305 = refuz)
    {
      const c102 = await cerereSistem(db, 102, '2031-11-03', '2031-11-04', P.MP1)
      const c305 = await cerereSistem(db, 305, '2031-11-10', '2031-11-11', null, { sursa: 'erp' })
      for (const [nume, uid, id] of [['cont teren revocat', P.C, c102], ['profil ERP propriu', P.HRANG, c305]]) {
        await db.exec('RESET ROLE; BEGIN'); await db.query(`SELECT set_config('request.jwt.claim.sub', $1, true)`, [uid])
        let m = 'trecut'
        try { await db.query(`UPDATE public.hr_cereri_concediu SET status = 'anulata' WHERE id = $1`, [id]) } catch (e) { m = e.message }
        await db.exec('ROLLBACK')
        if (!/CONCEDIU_ANULARE_REFUZATA/.test(m)) ab.push('anulare proprie cu ' + nume + ': ' + m)
      }
    }
    // Jakarinos r4 P1-1: autorizarea crearii in trigger (dupa toate asteptarile): non-HR cu JWT / HR pe sursa portal = refuz
    for (const [nume, uid, sursa, cheie] of [['non-HR erp', P.X, 'erp', null], ['HR pe sursa portal', P.HR1, 'portal', randomUUID()], ['non-HR reconciliere', P.X, 'reconciliere', null]]) {
      await db.exec('RESET ROLE; BEGIN'); await db.query(`SELECT set_config('request.jwt.claim.sub', $1, true)`, [uid])
      let m = 'trecut'
      try { await db.query(`INSERT INTO public.hr_cereri_concediu (employee_id, an, data_start, data_sfarsit, nr_zile_lucratoare, sursa, motiv_rutare, portal_cheie, portal_hash)
        VALUES (104, 2031, '2031-10-01', '2031-10-01', 1, $1, $2, $3, $4)`, [sursa, sursa === 'portal' ? 'hr_fara_pontaj' : null, cheie, cheie ? 'c'.repeat(64) : null]) }
      catch (e) { m = e.message }
      await db.exec('ROLLBACK')
      if (!/CONCEDIU_CREARE_REFUZATA/.test(m)) ab.push('creare cu JWT ' + nume + ': ' + m)
    }
    // P1-2: suprapunerea pe toate caile cu JWT (creare HR, perioada noua, perioada veche a securizarii)
    if ((await hrCreeaza(P.HR1, 104, '2031-03-05', '2031-03-06'))?.err !== 'PT409') ab.push('HR a creat o cerere suprapusa')
    const c2 = await hrCreeaza(P.HR1, 104, '2031-03-10', '2031-03-11')
    const v2 = Number(await val(db, 'SELECT versiune FROM public.hr_cereri_concediu WHERE id = $1', [c2]))
    if ((await perioada(P.HR1, c2, '2031-03-04', '2031-03-11', 'depusa', v2))?.err !== 'PT409') ab.push('perioada noua peste alta cerere')
    if (!(rez(await erp(db, P.HR1, 'SELECT public.fn_concediu_hr_actualizeaza_perioada($1, $2::date, $3::date, 2) AS r', [c2, '2031-03-04', '2031-03-11'])))?.err)
      ab.push('perioada veche (securizare) peste alta cerere')
    // portal vs HR: angajatul nu poate depune peste o cerere creata de HR
    if ((await depune(db, P.E, '2031-03-04', '2031-03-04'))?.err !== 'PT409') ab.push('portalul peste cererea HR')
    // P1-1: CAS la perioada si la decizie dupa schimbarea perioadei
    const p1 = await perioada(P.HR1, c2, '2031-03-12', '2031-03-13', 'depusa', v2)
    if (p1?.err || p1.versiune !== v2 + 1 || p1.nr_zile_lucratoare !== 2) ab.push('perioada cu versiune: ' + JSON.stringify(p1))
    if ((await perioada(P.HR2, c2, '2031-03-17', '2031-03-18', 'depusa', v2))?.err !== 'PT409') ab.push('perioada pe versiune veche')
    if ((await hrDecide(db, P.HR2, c2, 'mp', 'ok', 'depusa', v2))?.err !== 'PT409') ab.push('decizia pe versiunea dinaintea schimbarii perioadei')
    if ((await perioada(P.HRANG, c2, '2031-03-17', '2031-03-18', 'depusa', v2 + 1))?.err) ab.push('perioada de catre alt HR')
    // P1-4: p_pas / stare NULL = refuz, nimic schimbat
    const inainte = JSON.stringify(await cerere(db, c2))
    if ((await hrDecide(db, P.HR1, c2, null, null, 'depusa', v2 + 2))?.err !== 'PT400') ab.push('p_pas NULL')
    if ((await hrDecide(db, P.HR1, c2, 'mp', 'x', null, v2 + 2))?.err !== 'PT400') ab.push('stare NULL')
    if (JSON.stringify(await cerere(db, c2)) !== inainte) ab.push('randul s-a schimbat dupa argumente NULL')
    // P2-5: HR care e aprobatorul cererii foloseste calea HR (motivul pasului MP se salveaza)
    await pontaj(db, 101, [[AZI, 1, '07:00', '16:00']])
    const d = await depune(db, P.B, '2031-04-07', '2031-04-08')
    if ((await reasigneaza(db, P.HR1, d.id, P.HRANG, 'HR aproba', 'depusa', P.MP1, 1))?.err) ab.push('reasignare spre HR')
    // Jakarinos r2 P1-2: HR desemnat aprobator NU poate folosi calea MP (fara motiv) si nici calea HR fara motiv
    if ((await mpDecide(db, P.HRANG, d.id, 'aproba', null, 'depusa', 2))?.err !== '42501') ab.push('HR aprobator pe calea MP')
    if ((await hrDecide(db, P.HRANG, d.id, 'mp', ' ', 'depusa', 2))?.err !== 'PT400') ab.push('HR aprobator pe calea HR fara motiv')
    {
      // si direct (forma unei functii DEFINER cu JWT-ul lui): pasul MP pe o cerere din portal fara motiv = refuz in trigger
      await db.exec('RESET ROLE; BEGIN'); await db.query(`SELECT set_config('request.jwt.claim.sub', $1, true)`, [P.HRANG])
      let m = 'trecut'
      try { await db.query(`UPDATE public.hr_cereri_concediu SET status = 'aprobata_mp', semnat_mp_de = $1, semnat_mp_la = now() WHERE id = $2`, [P.HRANG, d.id]) }
      catch (e) { m = e.message }
      await db.exec('ROLLBACK')
      if (!/CONCEDIU_MOTIV_PAS_MP/.test(m)) ab.push('trigger: HR aprobator fara motiv pe portal: ' + m)
    }
    const hm = await hrDecide(db, P.HRANG, d.id, 'mp', 'aprob ca HR', 'depusa', 2)
    if (hm?.err || (await cerere(db, d.id)).motiv_pas_mp !== 'aprob ca HR') ab.push('HR = aprobator pe calea HR: ' + JSON.stringify(hm))
    await pontaj(db, 101, [])
    // P2-6: o observatie salvata ieri la marginea ferestrei; retry-ul azi cu aceeasi cheie si continut = observatia existenta
    const k = randomUUID(), zi = plusZile(AZI, -70), text = 'margine'
    const hash = createHash('sha256').update(['observatie', '100', zi, 'alta', text, ''].join('|')).digest('hex')
    const idv = await val(db, `INSERT INTO public.portal_observatii (employee_id, data, tip, mesaj, motiv_copie, ruta_detaliu, cheie_client, continut_sha256,
      zi_depunere) VALUES (100, $1, 'alta', $2, 'copie_fara_sef', 'fara_pontaj', $3, $4, $5) RETURNING id`, [zi, text, k, hash, plusZile(AZI, -9)])
    await q(db, `INSERT INTO public.portal_observatii (employee_id, data, tip, mesaj, motiv_copie, ruta_detaliu, cheie_client, continut_sha256,
      zi_depunere) VALUES (100, $1, 'alta', 'a doua', 'copie_fara_sef', 'fara_pontaj', $2, $3, $4)`, [zi, randomUUID(), 'b'.repeat(64), plusZile(AZI, -9)])
    const rr = await obsDepune(db, P.A, zi, 'alta', text, null, k)
    if (rr?.deja !== true || rr.id !== Number(idv)) ab.push('retry dupa fereastra: ' + JSON.stringify(rr))
    // P2-8: paginare keyset, limita in interval
    const p1l = (await teren(db, P.A, 'SELECT id FROM public.fn_portal_observatie_lista(NULL, 1)')).rows
    const p2l = (await teren(db, P.A, 'SELECT id FROM public.fn_portal_observatie_lista($1, 1)', [p1l[0]?.id])).rows
    if (p1l.length !== 1 || p2l.length !== 1 || !(p2l[0].id < p1l[0].id)) ab.push('paginare observatii: ' + JSON.stringify([p1l, p2l]))
    if ((await teren(db, P.A, 'SELECT id FROM public.fn_portal_observatie_lista(NULL, 201)')).err !== 'PT400') ab.push('limita 201 acceptata')
    if ((await teren(db, P.A, 'SELECT id FROM public.fn_portal_concediu_lista(NULL, 0)')).err !== 'PT400') ab.push('limita 0 acceptata')
    if ((await erp(db, P.MP1, 'SELECT id FROM public.fn_concediu_mp_lista(NULL, 500)')).err !== 'PT400') ab.push('limita MP 500 acceptata')
    // calea fara JWT: doar rolurile de sistem (fara SET ROLE / service_role); anon printr-o functie DEFINER veche = refuz
    await ex(db, `CREATE FUNCTION public.t_veche(p bigint) RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = public, pg_temp AS
      $f$ UPDATE public.hr_cereri_concediu SET observatii = 'veche' WHERE id = p $f$; GRANT EXECUTE ON FUNCTION public.t_veche(bigint) TO anon, service_role`)
    if ((await caRol(db, 'anon', null, 'SELECT public.t_veche($1)', [c1])).err !== '42501') ab.push('anon prin functie DEFINER veche')
    if ((await caRol(db, 'service_role', null, 'SELECT public.t_veche($1)', [c1])).err) ab.push('service_role (calea de sistem) refuzat')
    await ex(db, 'DROP FUNCTION public.t_veche(bigint)')
    // Jakarinos r2 P1-1: autorizarea UPDATE-ului pe observatie e in trigger (la momentul scrierii): non-HR / HR cu semnatura altuia = refuz
    const obs1 = Number(idv)
    const directObs = async (uid, set) => {
      await db.exec('RESET ROLE; BEGIN'); await db.query(`SELECT set_config('request.jwt.claim.sub', $1, true)`, [uid])
      try { await db.query(`UPDATE public.portal_observatii SET ${set} WHERE id = ${obs1}`); await db.exec('ROLLBACK'); return 'trecut' }
      catch (e) { await db.exec('ROLLBACK'); return e.message }
    }
    if (await directObs(P.X, `stare = 'preluata', preluat_de = '${P.X}', preluat_la = now()`) === 'trecut') ab.push('non-HR a preluat direct')
    if (await directObs(P.HR1, `stare = 'preluata', preluat_de = '${P.HR2}', preluat_la = now()`) === 'trecut') ab.push('HR a preluat in numele altuia')
    if (await directObs(P.HR1, `stare = 'preluata', preluat_de = '${P.HR1}', preluat_la = now()`) !== 'trecut') ab.push('HR nu poate prelua direct (calea legitima)')
    // P2-7 + r2 P2-3: o schimbare de metadate (INVOKER / search_path) sau de corp = poarta F1 rosie
    for (const [nume, alt, inapoi] of [
      ['INVOKER', 'ALTER FUNCTION public.fn_concediu_hr_perioada(bigint, date, date, text, integer) SECURITY INVOKER',
        'ALTER FUNCTION public.fn_concediu_hr_perioada(bigint, date, date, text, integer) SECURITY DEFINER'],
      ['search_path', 'ALTER FUNCTION public.fn_concediu_aprobator_valid(uuid, integer) SET search_path = public',
        'ALTER FUNCTION public.fn_concediu_aprobator_valid(uuid, integer) SET search_path = public, pg_temp']]) {
      await ex(db, alt)
      const g = await val(db, 'SELECT public.fn_portal_porti_lipsa_f1() AS g')
      if (!g.some(x => /^f1 amprenta:/.test(x))) ab.push('poarta nu vede schimbarea de metadate: ' + nume)
      await ex(db, inapoi)
    }
    // P2-7: o schimbare de corp care pastreaza proprietarul / DEFINER / ACL = poarta F1 rosie
    const g0 = await val(db, 'SELECT public.fn_portal_porti_lipsa_f1() AS g')
    await ex(db, `CREATE OR REPLACE FUNCTION public.fn_portal_concediu_destinatar(p_status text, p_sursa text, p_aprobator uuid)
      RETURNS TABLE(rol text, nume text) LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $f$ SELECT 'hr'::text, NULL::text $f$`)
    const g1 = await val(db, 'SELECT public.fn_portal_porti_lipsa_f1() AS g')
    // doar detectarea schimbarii facute aici (abaterile de dinainte, daca exista, le verifica t1 si postconditia migrarii)
    const tinta = 'f1 amprenta:public.fn_portal_concediu_destinatar(text, text, uuid)'
    if (g0.includes(tinta) || !g1.includes(tinta)) ab.push('amprenta corpului: ' + JSON.stringify(g1.filter(x => /^f1 /.test(x))))
    return ab
  },
  async observatii(db) {
    const ab = []
    await pontaj(db, 100, [[AZI, 1, '07:00', '16:00']])
    const o1 = await obsDepune(db, P.A, AZI, 'pontaj_gresit', '  ora de plecare  \r\n gresita ')
    if (o1?.err || o1.stare !== 'trimisa') ab.push('depunere: ' + JSON.stringify(o1))
    const r1 = (await q(db, 'SELECT * FROM public.portal_observatii WHERE id = $1', [o1.id]))[0]
    if (r1.mesaj !== 'ora de plecare  \n gresita' || r1.motiv_copie !== 'copie_sef' || r1.sef_santier_profile_id !== P.S1 || r1.sef_santier_employee_id !== 310)
      ab.push('randul: ' + JSON.stringify(r1))
    // notificari: fara destinatari configurati = ownerii + seful; doar intern, modul HR
    const n1 = (await q(db, 'SELECT profile_id FROM public.notifications WHERE title LIKE $1 ORDER BY profile_id', ['Observatie din portal%'])).map(x => x.profile_id)
    if (JSON.stringify(n1) !== JSON.stringify([P.OWN, P.S1].sort())) ab.push('notificari implicite: ' + JSON.stringify(n1))
    await q(db, `INSERT INTO public.portal_destinatari (profile_id, rol) VALUES ($1, 'preia'), ($2, 'copie')`, [P.HR1, P.OWN])
    await pontaj(db, 100, [[AZI, 2, '07:00', '16:00']])
    const o2 = await obsDepune(db, P.A, AZI, 'zi_nepontata', 'ieri lipsa')
    const n2 = (await q(db, `SELECT profile_id FROM public.notifications WHERE message LIKE '%ieri lipsa' ORDER BY profile_id`)).map(x => x.profile_id)
    if (JSON.stringify(n2) !== JSON.stringify([P.HR1, P.OWN].sort())) ab.push('notificari configurate, fara sef: ' + JSON.stringify(n2))
    if ((await q(db, 'SELECT motiv_copie FROM public.portal_observatii WHERE id = $1', [o2.id]))[0].motiv_copie !== 'copie_fara_sef') ab.push('copie_fara_sef')
    // idempotenta: retry fara notificare noua
    const k = randomUUID()
    const i1 = await obsDepune(db, P.A, AZI, 'alta', 'retry', null, k)
    const nn = Number(await val(db, 'SELECT count(*) FROM public.notifications'))
    const i2 = await obsDepune(db, P.A, AZI, 'alta', 'retry', null, k)
    if (i2?.deja !== true || i2.id !== i1.id || Number(await val(db, 'SELECT count(*) FROM public.notifications')) !== nn) ab.push('idempotenta observatie')
    if ((await obsDepune(db, P.A, AZI, 'alta', 'retry altul', null, k))?.err !== 'PT409') ab.push('cheie cu alt continut')
    // validari
    if ((await obsDepune(db, P.A, AZI, 'altceva', 'x'))?.err !== 'PT400') ab.push('tip invalid')
    if ((await obsDepune(db, P.A, AZI, 'alta', '   '))?.err !== 'PT400') ab.push('text gol')
    if ((await obsDepune(db, P.A, AZI, 'alta', 'x'.repeat(501)))?.err !== 'PT400') ab.push('text > 500')
    if ((await obsDepune(db, P.A, AZI, 'alta', 'a' + String.fromCharCode(7) + 'b'))?.err !== 'PT400') ab.push('caracter de control')
    if ((await obsDepune(db, P.A, plusZile(AZI, 1), 'alta', 'viitor'))?.err !== 'PT400') ab.push('data in viitor')
    if ((await obsDepune(db, P.A, plusZile(AZI, -62), 'alta', 'prea veche'))?.err !== 'PT400') ab.push('data > 62 zile')
    if ((await obsDepune(db, P.A, plusZile(AZI, -61), 'alta', 'limita 62'))?.err) ab.push('data = ziua 62 refuzata')
    // poza: obiect lipsa = refuz; obiect existent in bucket-ul privat la calea angajatului = acceptat
    const pz = randomUUID()
    if ((await obsDepune(db, P.A, AZI, 'alta', 'cu poza', pz))?.err !== 'PT400') ab.push('poza lipsa acceptata')
    await q(db, `INSERT INTO storage.objects (bucket_id, name) VALUES ('portal-observatii', $1)`, [`observatii/100/${pz}.jpg`])
    const op = await obsDepune(db, P.A, AZI, 'alta', 'cu poza', pz)
    if (op?.err || (await q(db, 'SELECT poza_path FROM public.portal_observatii WHERE id = $1', [op.id]))[0].poza_path !== `observatii/100/${pz}.jpg`) ab.push('poza existenta')
    if ((await obsDepune(db, P.B, AZI, 'alta', 'poza altuia', pz))?.err !== 'PT400') ab.push('B a folosit poza lui A')
    // limita 10 / zi (A are deja 5 azi)
    let n = Number(await val(db, `SELECT count(*) FROM public.portal_observatii WHERE employee_id = 100 AND zi_depunere = $1`, [AZI]))
    while (n < 10) { const r = await obsDepune(db, P.A, AZI, 'alta', 'umplere ' + n); if (r?.err) { ab.push('umplere: ' + r.err); break } n++ }
    if ((await obsDepune(db, P.A, AZI, 'alta', 'a 11-a'))?.err !== 'PT429') ab.push('a 11-a observatie')
    if ((await obsDepune(db, P.A, AZI, 'alta', 'retry', null, k))?.deja !== true) ab.push('retry dupa limita')
    // izolare: B nu vede nimic al lui A; lista fara coloane de rutare
    if ((await teren(db, P.B, 'SELECT * FROM public.fn_portal_observatie_lista()')).rows.length !== 0) ab.push('B vede observatiile lui A')
    const la = (await teren(db, P.A, 'SELECT * FROM public.fn_portal_observatie_lista()')).rows
    if (Object.keys(la[0] || {}).sort().join(',') !== 'are_poza,data,depusa_la,id,mesaj,raspuns_hr,stare,tip') ab.push('coloanele listei observatiilor')
    if ((await teren(db, P.A, 'SELECT count(*) FROM public.portal_observatii')).err !== '42501') ab.push('teren citeste tabelul')
    if ((await erp(db, P.X, 'SELECT count(*)::int AS n FROM public.portal_observatii')).rows?.[0]?.n !== 0) ab.push('non-HR citeste observatii')
    if (!((await erp(db, P.HR1, 'SELECT count(*)::int AS n FROM public.portal_observatii')).rows?.[0]?.n > 0)) ab.push('HR nu citeste observatii')
    // HR: preia / raspunde (CAS), non-HR refuzat, jurnal append-only
    if ((rez(await erp(db, P.X, 'SELECT public.fn_portal_obs_hr_preia($1, $2) AS r', [o1.id, 1])))?.err !== '42501') ab.push('non-HR preia')
    if ((rez(await erp(db, P.HR1, 'SELECT public.fn_portal_obs_hr_preia($1, $2) AS r', [o1.id, 5])))?.err !== 'PT409') ab.push('preia pe versiune gresita')
    const pr = rez(await erp(db, P.HR1, 'SELECT public.fn_portal_obs_hr_preia($1, $2) AS r', [o1.id, 1]))
    const rs = rez(await erp(db, P.HR1, 'SELECT public.fn_portal_obs_hr_raspunde($1, $2, $3, $4) AS r', [o1.id, 'rezolvata', 'Corectat prin tichet.', 2]))
    if (pr?.err || rs?.err || rs.versiune !== 3) ab.push('preia / raspunde: ' + JSON.stringify([pr, rs]))
    if ((rez(await erp(db, P.HR1, 'SELECT public.fn_portal_obs_hr_raspunde($1, $2, $3, $4) AS r', [o1.id, 'respinsa', 'x', 3])))?.err !== 'PT409') ab.push('raspuns dupa stare finala')
    const vaz = (await teren(db, P.A, 'SELECT raspuns_hr FROM public.fn_portal_observatie_lista() WHERE id = $1', [o1.id])).rows?.[0]
    if (vaz?.raspuns_hr !== 'Corectat prin tichet.') ab.push('angajatul nu vede raspunsul')
    if (!(await q(db, 'SELECT 1').then(async () => { try { await q(db, 'DELETE FROM public.portal_observatii_jurnal'); return false } catch { return true } }))) ab.push('jurnalul nu e append-only')
    if (!(await (async () => { try { await q(db, `UPDATE public.portal_observatii SET mesaj = 'alt' WHERE id = $1`, [o1.id]); return false } catch { return true } })())) ab.push('mesajul angajatului modificabil')
    await pontaj(db, 100, [])
    return ab
  }
}

// =================================================================================================================================
async function main() {
  // --scrie-fixture <fisier>: doar fixture-ul pentru clusterul PG17 real (scripts/portal/test_f1a_concurenta_pg17.sh), fara proba in memorie
  if (arg('--scrie-fixture')) {
    const sql = fixturaPG(DATE_BAZA)
    const db = await bazaNoua(); await db.exec(DATE_BAZA); await aplicaMig(db)   // aceeasi baza trece aplicarea pe PGlite
    writeFileSync(arg('--scrie-fixture'), sql)
    console.log('fixture scris: ' + arg('--scrie-fixture') + ' (' + sql.length + ' caractere)')
    process.exit(0)
  }
  if (ruleaza('t0')) {
    console.log('t0. validatorul, refuzurile migrarii, aplicarea' + (SECURIZARE_REALA ? ' (securizarea REALA 20270304a)' : ' (securizarea = inlocuitorul de proba)'))
    for (const f of [F_MIG, F_REV]) { const v = validator(join(ROOT, f)); ok(v.ok, `${f} trece validatorul: ${v.out.split('\n')[0]}`) }
    ok(!/[^\x00-\x7F]/.test(MIG) && !/[^\x00-\x7F]/.test(REV), 'fisierele SQL sunt ASCII')
    const db = await bazaNoua(); await db.exec(DATE_BAZA)
    const err = async p => { try { await p; return null } catch (e) { return e.message } }
    ok(/garda start invalida/.test(await err(aplicaMig(db, MIG, { marcaj: false })) || ''), 'fara marcajul runnerului = refuz')
    const fara = await bazaNoua({ cuSecurizare: false }); await fara.exec(DATE_BAZA)
    ok(/lipsesc obiectele de baza/.test(await err(aplicaMig(fara)) || ''), 'fara securizare (20270304a: jurnalul, predicatul HR) = refuz')
    await q(db, `CREATE OR REPLACE FUNCTION public.fn_portal_porti_lipsa() RETURNS text[] LANGUAGE sql AS $f$ SELECT '{}'::text[] $f$`).catch(e => console.log(e.message))
    ok(/poarta E1/.test(await err(aplicaMig(db)) || ''), 'poarta E1 schimbata = refuz')
    const db2 = await bazaNoua(); await db2.exec(DATE_BAZA)
    await ex(db2, `CREATE FUNCTION public.t_x() RETURNS trigger LANGUAGE plpgsql AS $f$ BEGIN RETURN NEW; END $f$;
      CREATE TRIGGER t_x BEFORE UPDATE ON public.hr_cereri_concediu FOR EACH ROW EXECUTE FUNCTION public.t_x()`)
    ok(/trigger-ele/.test(await err(aplicaMig(db2)) || ''), 'trigger nou pe hr_cereri_concediu = refuz')
    const db3 = await bazaNoua(); await db3.exec(DATE_BAZA)
    await q(db3, `CREATE OR REPLACE FUNCTION public.fn_concediu_este_hr(p_uid uuid DEFAULT auth.uid()) RETURNS boolean LANGUAGE sql STABLE
      SECURITY DEFINER SET search_path = public, pg_temp AS $f$ SELECT true $f$`)
    ok(/fn_concediu_este_hr/.test(await err(aplicaMig(db3)) || ''), 'predicatul HR altul decat cel revizuit = refuz')
    const db4 = await bazaNoua(); await db4.exec(DATE_BAZA)
    await q(db4, `GRANT UPDATE ON public.hr_cereri_concediu TO authenticated`)
    ok(/scriere directa/.test(await err(aplicaMig(db4)) || ''), 'UPDATE direct pentru authenticated = refuz')
    const curat = await bazaNoua(); await curat.exec(DATE_BAZA)
    const inainte = await val(curat, 'SELECT public.fn_portal_porti_lipsa() AS g')
    ok(await err(aplicaMig(curat)) === null, 'aplicarea ca runnerul (postgres NOSUPERUSER, READ COMMITTED, marcaj)')
    ok(/exista deja/.test(await err(aplicaMig(curat)) || ''), 'a doua aplicare = refuz')
    const dupa = await val(curat, 'SELECT public.fn_portal_porti_lipsa_f1() AS g')
    ok(JSON.stringify(dupa) === JSON.stringify(inainte), `poarta F1 dupa = poarta E1 inainte (${inainte.length} intrari ale bazei de proba)`)
  }
  let db = null
  if (['t1', 't2', 't3', 't4'].some(ruleaza)) db = await bazaAplicata()
  if (ruleaza('t1')) {
    console.log('t1. drepturile')
    const relTeren = await q(db, `SELECT c.relname::text FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = 'public' AND c.relkind IN ('r','p','v','m','f','S') AND public.fn_portal_teren_rel_drept(c.oid)`)
    ok(relTeren.length === 0, 'teren: zero drepturi pe tabele / vederi / secvente din public: ' + JSON.stringify(relTeren))
    const fTeren = await q(db, `SELECT p.oid::regprocedure::text AS f FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace
      AND has_function_privilege('teren', p.oid, 'EXECUTE') ORDER BY 1`)
    ok(JSON.stringify(fTeren.map(x => x.f)) === JSON.stringify(['fn_portal_concediu_anuleaza(bigint,integer)', 'fn_portal_concediu_depune(uuid,date,date)',
      'fn_portal_concediu_lista(bigint,integer)', 'fn_portal_concediu_sold()', 'fn_portal_observatie_depune(uuid,date,text,text,uuid)', 'fn_portal_observatie_lista(bigint,integer)',
      'fn_portal_uid()', 'fn_teren_eligibil(uuid)']), 'teren executa exact cele 6 RPC-uri + cele 2 din E1: ' + fTeren.map(x => x.f).join(' '))
    const fAnon = await q(db, `SELECT p.proname::text AS f FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND has_function_privilege('anon', p.oid, 'EXECUTE')
      AND (p.proname LIKE 'fn_portal_%' OR p.proname LIKE 'fn_concediu_%' OR p.proname = 'fn_hr_cereri_stare')`)
    ok(fAnon.length === 0, 'anon: nicio functie F1 / a concediului: ' + JSON.stringify(fAnon))
    const tabAcl = await q(db, `SELECT c.relname::text AS t, coalesce(c.relacl::text, '') AS acl, c.relrowsecurity AS rls FROM pg_class c
      WHERE c.relname IN ('portal_observatii','portal_observatii_jurnal','portal_destinatari') ORDER BY 1`)
    ok(tabAcl.every(x => x.rls && !/anon|teren|service_role/.test(x.acl) && (x.t === 'portal_destinatari' ? !/authenticated/.test(x.acl) : /authenticated=r\//.test(x.acl))),
      'tabelele noi: RLS, doar SELECT pentru authenticated (fara destinatari): ' + JSON.stringify(tabAcl))
    ok((await val(db, 'SELECT public.fn_portal_porti_lipsa_f1() AS g')).filter(x => /^f1 /.test(x)).length === 0, 'poarta F1 fara abateri proprii')
    ok((await teren(db, P.A, 'SELECT public.fn_concediu_mp_lista()')).err === '42501', 'teren nu poate apela RPC-urile MP')
    ok((await erp(db, P.HR1, 'SELECT * FROM public.fn_portal_ruta(100, CURRENT_DATE, $1)', ['mp'])).err === '42501', 'functiile interne: fara EXECUTE pentru authenticated')
    ok((await caRol(db, 'anon', null, 'SELECT public.fn_concediu_mp_lista()')).err === '42501', 'anon refuzat')
  }
  if (ruleaza('t2')) { console.log('t2. rutarea'); const a = await VERIF.ruta(db); ok(a.length === 0, 'toate cazurile de rutare: ' + (a.join(' | ') || 'ok')) }
  if (ruleaza('t3')) {
    console.log('t3. concediul')
    for (const k of ['flux', 'stari', 'portal']) { const a = await VERIF[k](db); ok(a.length === 0, `${k}: ` + (a.join(' | ') || 'ok')) }
  }
  if (ruleaza('t4')) {
    console.log('t4. observatiile + verificarile rundei 2 (Jakarinos r1)')
    for (const k of ['observatii', 'r2']) { const a = await VERIF[k](db); ok(a.length === 0, `${k}: ` + (a.join(' | ') || 'ok')) }
  }
  if (ruleaza('t5')) {
    console.log('t5. revenirea')
    const amprenta = async d => JSON.stringify(await q(d, `SELECT
      (SELECT string_agg(a.attname || ':' || format_type(a.atttypid, a.atttypmod), ',' ORDER BY a.attnum) FROM pg_attribute a
        WHERE a.attrelid = 'public.hr_cereri_concediu'::regclass AND a.attnum > 0 AND NOT a.attisdropped) AS col,
      (SELECT string_agg(conname || pg_get_constraintdef(oid), ',' ORDER BY conname) FROM pg_constraint WHERE conrelid = 'public.hr_cereri_concediu'::regclass) AS con,
      (SELECT string_agg(conname || pg_get_constraintdef(oid), ',' ORDER BY conname) FROM pg_constraint WHERE conrelid = 'public.hr_cereri_concediu_jurnal'::regclass) AS conj,
      (SELECT string_agg(tgname, ',' ORDER BY tgname) FROM pg_trigger WHERE tgrelid = 'public.hr_cereri_concediu'::regclass AND NOT tgisinternal) AS trg,
      (SELECT string_agg(indexrelid::regclass::text, ',' ORDER BY indexrelid::regclass::text) FROM pg_index WHERE indrelid = 'public.hr_cereri_concediu'::regclass) AS idx,
      (SELECT string_agg(p.oid::regprocedure::text || coalesce(p.proacl::text, ''), ',' ORDER BY p.oid::regprocedure::text) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace) AS fn,
      (SELECT string_agg(c.relname || coalesce(c.relacl::text, ''), ',' ORDER BY c.relname) FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace) AS rel,
      (SELECT string_agg(polname, ',' ORDER BY polname) FROM pg_policy) AS pol,
      (SELECT md5(string_agg(to_jsonb(c)::text, ',' ORDER BY id)) FROM public.hr_cereri_concediu c) AS date`))
    const d = await bazaNoua(); await d.exec(DATE_BAZA)
    await cerereSistem(d, 104, '2027-02-01', '2027-02-02', null, { sursa: 'erp' })
    const a0 = await amprenta(d)
    await aplicaMig(d)
    const err = async p => { try { await p; return null } catch (e) { return e.message } }
    ok(/garda start invalida/.test(await err(revino(d, REV, { marcaj: false })) || ''), 'revenirea fara marcaj = refuz')
    const k = await bazaNoua(); await k.exec(DATE_BAZA)
    ok(/nu e cea pusa de migrare/.test(await err(revino(k)) || ''), 'revenirea pe o baza fara migrare = refuz')
    ok(await err(revino(d)) === null, 'revenirea pe baza fara date F1')
    ok(await amprenta(d) === a0, 'aplicare -> revenire: schema, drepturile, politicile si datele = starea de dinainte')
    ok(await err(aplicaMig(d)) === null, 'reaplicarea dupa revenire')
    await pontaj(d, 100, [])
    await depune(d, P.A, '2027-02-08', '2027-02-09')
    const m1 = await err(revino(d)) || ''
    ok(/exista date \/ istoric F1/.test(m1) && /cereri_portal_sau_rutate=1/.test(m1) && /jurnal_cereri_f1=1/.test(m1), 'revenirea cu o cerere din portal = refuz (date + jurnal): ' + m1.slice(0, 120))
    const d2 = await bazaAplicata()
    await pontaj(d2, 100, [[AZI, 1, '07:00', '16:00']])
    await obsDepune(d2, P.A, AZI, 'alta', 'x')
    const m2 = await err(revino(d2)) || ''
    ok(/observatii=1/.test(m2) && /jurnal_observatii=1/.test(m2), 'revenirea cu o observatie = refuz: ' + m2.slice(0, 120))
    const d3 = await bazaAplicata()
    const ce = await cerereSistem(d3, 104, '2027-02-15', '2027-02-16', P.MP1, { sursa: 'erp' })
    await mpDecide(d3, P.MP1, ce, 'aproba', null, 'depusa', 1)
    ok(/jurnal_cereri_f1=1/.test(await err(revino(d3)) || ''), 'revenirea dupa o decizie MP pe o cerere ERP = refuz (istoric F1)')
    // 20270305b: retragerea RPC-urilor vechi ale securizarii (dupa F1b), ordinea reveniilor
    const NB = '20270305b_portal_f1a_retrage_rpc_vechi', MB = citeste(`supabase/migrations/${NB}.sql`), RB = citeste(`supabase/revenire/${NB}_ROLLBACK.sql`)
    for (const f of [`supabase/migrations/${NB}.sql`, `supabase/revenire/${NB}_ROLLBACK.sql`]) { const v = validator(join(ROOT, f)); ok(v.ok, `${f} trece validatorul`) }
    const b0 = await bazaNoua(); await b0.exec(DATE_BAZA)
    ok(/20270305a nu e aplicata/.test(await err(caRunner(b0, NB, MB)) || ''), '20270305b fara 20270305a = refuz')
    const b1 = await bazaAplicata()
    const cb = await cerereSistem(b1, 104, '2027-02-22', '2027-02-23', P.MP1, { sursa: 'erp' })
    ok(await err(caRunner(b1, NB, MB)) === null, '20270305b aplicata')
    ok((await erp(b1, P.HR1, 'SELECT public.fn_concediu_hr_semneaza($1, $2)', [cb, 'mp'])).err === '42501', 'dupa 305b: semnarea veche (fara versiune) refuzata')
    ok((await erp(b1, P.HR1, 'SELECT public.fn_concediu_hr_actualizeaza_perioada($1, $2::date, $3::date, 1)', [cb, '2027-02-24', '2027-02-24'])).err === '42501', 'dupa 305b: perioada veche refuzata')
    ok(!(await hrDecide(b1, P.HR1, cb, 'mp', 'pas MP', 'depusa', 1))?.err, 'dupa 305b: decizia cu versiune merge')
    ok(/20270305b e aplicata/.test(await err(revino(b1)) || ''), 'revenirea 305a cu 305b aplicata = refuz (ordinea)')
    ok(await err(caRunner(b1, NB + '_ROLLBACK', RB)) === null, 'revenirea 305b')
    ok(!(await erp(b1, P.HR1, 'SELECT public.fn_concediu_hr_semneaza($1, $2)', [cb, 'hr'])).err, 'dupa revenirea 305b: semnarea veche merge din nou')
    ok(/a doua|starea nu e cea pusa/.test(await err(caRunner(b1, NB + '_ROLLBACK', RB)) || ''), 'a doua revenire 305b = refuz')
  }
  if (ruleaza('t7')) {
    console.log('t7. constrangerea jurnalului securizarii (ck_hccj_actiune) dupa F1: valori vechi, valori f1_, limite, revenire, reaplicare')
    const err = async p => { try { await p; return null } catch (e) { return e.message } }
    const VECHI = ['creeaza', 'semneaza_mp', 'semneaza_hr', 'respinge', 'actualizeaza_perioada', 'seteaza_pdf_path', 'seteaza_scan_path', 'sterge', 'sterge_import_esuat']
    const F1_BUNE = ['f1_portal_depune', 'f1_portal_anuleaza', 'f1_mp_aproba', 'f1_hr_perioada', 'f1_x', 'f1_' + 'a'.repeat(40), 'f1_a_b_c']
    const F1_REA = ['f1_', 'F1_x', 'f1_X', 'x_f1_a', 'f1-a', 'f1_ a', 'f1_' + 'a'.repeat(41), '', 'creeaza ', 'Creeaza', 'f2_a', 'sterge2', 'f1_a1', ' f1_a', 'f1_a\n']
    const ins = (db, act) => err(q(db, `INSERT INTO public.hr_cereri_concediu_jurnal (cerere_id, actiune, facut_de, date_noi) VALUES (1, $1, '00000000-0000-4000-8000-0000000000aa', '{}'::jsonb)`, [act]))
    const f = await bazaAplicata()
    for (const v of VECHI) ok(await ins(f, v) === null, `dupa F1: actiunea veche "${v}" ramane acceptata`)
    for (const v of F1_BUNE) ok(await ins(f, v) === null, `dupa F1: "${v.slice(0, 24)}" (${v.length}) acceptata`)
    for (const v of F1_REA) ok(/ck_hccj_actiune/.test(await ins(f, v) || ''), `dupa F1: ${JSON.stringify(v.slice(0, 24))} (${v.length}) refuzata de ck_hccj_actiune`)
    ok(await val(f, "SELECT count(*) FROM pg_constraint WHERE conrelid = 'public.hr_cereri_concediu_jurnal'::regclass AND conname = 'ck_hccj_actiune' AND convalidated") == 1, 'constrangerea e validata (nu NOT VALID)')
    // revenirea (baza fara randuri f1_ in jurnalul cererilor: sterg randurile de proba ca trigger-ul append-only le blocheaza -> baza noua)
    const g = await bazaAplicata()
    for (const v of VECHI) await ins(g, v)
    ok(await err(revino(g)) === null, 'revenirea cu doar actiunile vechi in jurnal')
    ok(await ins(g, 'f1_portal_depune') !== null && /ck_hccj_actiune/.test(await ins(g, 'f1_portal_depune') || ''), 'dupa revenire: f1_* e refuzat din nou')
    for (const v of VECHI) ok(await ins(g, v) === null, `dupa revenire: "${v}" acceptata`)
    ok(await val(g, "SELECT pg_get_constraintdef(oid) FROM pg_constraint WHERE conrelid = 'public.hr_cereri_concediu_jurnal'::regclass AND conname = 'ck_hccj_actiune'") === "CHECK ((actiune = ANY (ARRAY['creeaza'::text, 'semneaza_mp'::text, 'semneaza_hr'::text, 'respinge'::text, 'actualizeaza_perioada'::text, 'seteaza_pdf_path'::text, 'seteaza_scan_path'::text, 'sterge'::text, 'sterge_import_esuat'::text])))", 'dupa revenire: constrangerea = exact cea a 20270304a')
    ok(await err(aplicaMig(g)) === null, 'reaplicarea dupa revenire (jurnalul are randuri vechi)')
    ok(await ins(g, 'f1_portal_depune') === null, 'dupa reaplicare: f1_* acceptat')
    // randurile f1_ ale jurnalului cererilor opresc revenirea (inainte de orice DROP)
    const h = await bazaAplicata()
    await ins(h, 'f1_portal_depune')
    const m = await err(revino(h)) || ''
    ok(/jurnal_cereri_f1=1/.test(m), 'revenirea cu un rand f1_ in jurnal = refuz: ' + m.slice(0, 100))
    ok(await val(h, "SELECT pg_get_constraintdef(oid) FROM pg_constraint WHERE conrelid = 'public.hr_cereri_concediu_jurnal'::regclass AND conname = 'ck_hccj_actiune'") .then(x => /f1_/.test(x)), 'dupa refuz: constrangerea F1 e neatinsa (nimic schimbat)')
    // preflight: constrangere alta decat cea revizuita = refuz
    const r = await bazaNoua()
    await r.exec('RESET ROLE'); await r.exec("ALTER TABLE public.hr_cereri_concediu_jurnal DROP CONSTRAINT ck_hccj_actiune; ALTER TABLE public.hr_cereri_concediu_jurnal ADD CONSTRAINT ck_hccj_actiune CHECK (actiune IS NOT NULL)")
    ok(/ck_hccj_actiune/.test(await err(aplicaMig(r)) || ''), 'preflight: ck_hccj_actiune diferit de cel al securizarii = refuz (nimic schimbat)')
  }
  if (ruleaza('t6')) {
    console.log('t6. MUTANTI (fiecare trebuie prins de o verificare de comportament)')
    const MUT = [
      ['versiunea nu creste', 'NEW.versiune := OLD.versiune + 1;\n  IF NEW.employee_id', 'NEW.versiune := OLD.versiune;\n  IF NEW.employee_id', ['stari', 'flux']],
      ['solicitantul nu e oprit (auto-aprobare)', "    ELSIF v_self THEN\n      IF NOT (OLD.status = 'depusa' AND NEW.status = 'anulata') THEN", "    ELSIF v_self AND false THEN\n      IF NOT (OLD.status = 'depusa' AND NEW.status = 'anulata') THEN", ['stari']],
      ['consolidarea HR refuzata', "IF v_hr AND OLD.sursa = 'reconciliere' AND OLD.status = 'depusa' AND NEW.status = 'anulata' THEN", "IF false THEN", ['stari']],
      ['consolidarea pe orice sursa', "IF v_hr AND OLD.sursa = 'reconciliere' AND OLD.status = 'depusa' AND NEW.status = 'anulata' THEN", "IF v_hr AND OLD.status = 'depusa' AND NEW.status = 'anulata' THEN", ['stari']],
      ['HR pasul MP fara motiv pe portal', "AND NEW.motiv_pas_mp IS NULL THEN", "AND NEW.motiv_pas_mp IS NULL AND false THEN", ['stari']],
      ['MP decide fara verificarea aprobatorului', 'IF NOT FOUND OR v_c.aprobator_id IS DISTINCT FROM v_uid OR', 'IF NOT FOUND OR', ['flux']],
      ['CAS fara versiune la MP', 'AND c.versiune = p_versiune_asteptata AND c.aprobator_id = v_uid', 'AND c.aprobator_id = v_uid', ['flux']],
      ['CAS fara versiune la reasignare', "AND c.aprobator_id IS NOT DISTINCT FROM p_aprobator_anterior_asteptat\n     AND c.versiune = p_versiune_asteptata", "AND c.aprobator_id IS NOT DISTINCT FROM p_aprobator_anterior_asteptat", ['flux']],
      ['egalitatea ia primul santier', 'SELECT CASE WHEN count(DISTINCT x) = 1 THEN min(x) END INTO v_unic', 'SELECT min(x) INTO v_unic', ['ruta']],
      ['fereastra de 15 zile', 'pr.date BETWEEN p_zi - 13 AND p_zi', 'pr.date BETWEEN p_zi - 14 AND p_zi', ['ruta']],
      ['pauza de masa nescazuta', 'CASE WHEN p_pauza IS TRUE THEN 1 ELSE 0 END', '0', ['ruta']],
      ['ziua rutarii = ziua din pontaj (motivul)', "CASE WHEN v_zi = p_zi THEN 'din_pontaj' ELSE 'ultimul_pontaj' END", "'din_pontaj'", ['ruta']],
      ['aprobator fara profil unic', '(SELECT count(*) FROM public.profiles q WHERE q.employee_id = p.employee_id) = 1', '(SELECT count(*) FROM public.profiles q WHERE q.employee_id = p.employee_id) >= 1', ['stari']],
      ['aprobator cont teren acceptat', "AND p.role IS DISTINCT FROM 'teren'\n       AND NOT EXISTS (SELECT 1 FROM public.conturi_teren ct WHERE ct.auth_user_id = p.id)", 'AND true', ['stari', 'ruta']],
      ['MP revocat acceptat', 'AND public.fn_identitate_revocata(p.id) IS NOT TRUE', 'AND true', ['ruta', 'portal']],
      ['idempotenta fara hash', 'IF v_c.employee_id IS DISTINCT FROM v_emp OR v_c.portal_hash IS DISTINCT FROM v_hash THEN', 'IF v_c.employee_id IS DISTINCT FROM v_emp THEN', ['portal']],
      ['suprapunerea nu e verificata (predicatul comun)', "AND c.data_start <= p_sfarsit AND c.data_sfarsit >= p_start);", "AND false);", ['portal', 'r2']],
      ['identitatea fara fn_teren_eligibil', 'IF v_uid IS NULL OR public.fn_teren_eligibil(v_uid) IS NOT TRUE THEN', 'IF v_uid IS NULL THEN', ['portal']],
      ['limita observatiilor 11', ') >= 10 THEN', ') >= 11 THEN', ['observatii']],
      ['seful de santier nu intra in notificare', 'UNION SELECT v_ruta.profil WHERE v_ruta.profil IS NOT NULL) d', ') d', ['observatii']],
      ['poza fara verificarea obiectului', "IF v_path IS NOT NULL AND NOT EXISTS", "IF false AND NOT EXISTS", ['observatii']],
      ['lista teren a altuia', 'WHERE o.employee_id = v_emp AND (p_dupa_id IS NULL OR o.id < p_dupa_id)', 'WHERE (p_dupa_id IS NULL OR o.id < p_dupa_id)', ['observatii']],
      // runda 2 (Jakarinos r1)
      // runda 3 (Jakarinos r2)
      ['HR pe calea MP', "  IF public.fn_concediu_este_hr(v_uid) IS TRUE THEN\n    RAISE EXCEPTION 'CONCEDIU_CALEA_HR' USING ERRCODE = '42501';", "  IF false THEN\n    RAISE EXCEPTION 'CONCEDIU_CALEA_HR' USING ERRCODE = '42501';", ['r2']],
      ['motivul HR doar cand nu e aprobator', "      IF NEW.status = 'aprobata_mp' AND OLD.sursa = 'portal' AND NEW.motiv_pas_mp IS NULL THEN", "      IF NEW.status = 'aprobata_mp' AND OLD.sursa = 'portal' AND OLD.aprobator_id IS DISTINCT FROM v_uid AND NEW.motiv_pas_mp IS NULL THEN", ['r2']],
      ['garda observatiei fara autorizare', "    IF public.fn_concediu_este_hr(v_uid) IS NOT TRUE\n       OR EXISTS (SELECT 1 FROM public.profiles pf WHERE pf.id = v_uid AND pf.employee_id = OLD.employee_id) THEN\n      RAISE EXCEPTION 'PORTAL_OBS_ACCES_REFUZAT'", "    IF false THEN\n      RAISE EXCEPTION 'PORTAL_OBS_ACCES_REFUZAT'", ['r2']],
      ['garda observatiei fara semnatura actorului', "    IF (NEW.preluat_de IS DISTINCT FROM OLD.preluat_de AND NEW.preluat_de IS DISTINCT FROM v_uid)", "    IF false AND (NEW.preluat_de IS DISTINCT FROM OLD.preluat_de AND NEW.preluat_de IS DISTINCT FROM v_uid)", ['r2']],
      ['poarta fara metadate', "    IF (SELECT md5(replace(p.prosrc, chr(13), '') || '|' || p.prosecdef::text || '|' || pg_get_userbyid(p.proowner) || '|'\n                   || coalesce(p.proconfig::text, '') || '|' || p.provolatile::text)", "    IF (SELECT md5(replace(p.prosrc, chr(13), ''))", ['r2']],
      // runda 7 (Jakarinos r6)
      ['tabul MP doar pe proiecte', "          OR EXISTS (SELECT 1 FROM public.hr_cereri_concediu c\n                      WHERE c.aprobator_id = auth.uid() AND c.status = 'depusa'", "          OR EXISTS (SELECT 1 FROM public.hr_cereri_concediu c\n                      WHERE false AND c.status = 'depusa'", ['r2']],
      // runda 6 (Jakarinos r5)
      ['anularea proprie fara contul activ', "      IF NOT EXISTS (SELECT 1 FROM public.conturi_teren ct WHERE ct.auth_user_id = v_uid AND ct.employee_id = OLD.employee_id AND ct.stare = 'activ')\n         OR public.fn_teren_eligibil(v_uid) IS NOT TRUE THEN\n        RAISE EXCEPTION 'CONCEDIU_ANULARE_REFUZATA'", "      IF false THEN\n        RAISE EXCEPTION 'CONCEDIU_ANULARE_REFUZATA'", ['r2']],
      // runda 5 (Jakarinos r4)
      ['crearea cu JWT fara HR', "    ELSIF public.fn_concediu_este_hr(v_uid) IS NOT TRUE THEN\n      RAISE EXCEPTION 'CONCEDIU_CREARE_REFUZATA'", "    ELSIF false THEN\n      RAISE EXCEPTION 'CONCEDIU_CREARE_REFUZATA'", ['r2']],
      ['crearea din portal fara contul fisei', "      IF NOT EXISTS (SELECT 1 FROM public.conturi_teren ct WHERE ct.auth_user_id = v_uid AND ct.employee_id = NEW.employee_id AND ct.stare = 'activ')\n         OR public.fn_teren_eligibil(v_uid) IS NOT TRUE THEN", "      IF false THEN", ['r2']],
      ['INSERT cu JWT in orice stare', "    IF NEW.status IS DISTINCT FROM 'depusa' OR NEW.semnat_mp_de IS NOT NULL OR NEW.semnat_mp_la IS NOT NULL\n       OR NEW.semnat_hr_de IS NOT NULL OR NEW.semnat_hr_la IS NOT NULL THEN", "    IF false THEN", ['r2']],
      ['auto-crearea HR permisa', "    IF NEW.sursa NOT IN ('portal', 'reconciliere')\n       AND (EXISTS", "    IF false\n       AND (EXISTS", ['r2']],
      ['suprapunerea la INSERT neverificata', "      IF public.fn_concediu_suprapunere(NEW.employee_id, NEW.data_start, NEW.data_sfarsit, NEW.id) THEN\n        RAISE EXCEPTION 'CONCEDIU_SUPRAPUNERE' USING ERRCODE = 'PT409';\n      END IF;\n    END IF;\n    RETURN NEW;", "    END IF;\n    RETURN NEW;", ['r2']],
      ['p_pas NULL trece (forma din runda 1)', "OR p_pas IS NULL OR p_stare_asteptata IS NULL\n     OR ((p_pas = 'mp' AND p_stare_asteptata = 'depusa') OR (p_pas = 'hr' AND p_stare_asteptata = 'aprobata_mp')\n         OR (p_pas = 'respinge' AND p_stare_asteptata IN ('depusa', 'aprobata_mp'))) IS NOT TRUE THEN",
        "OR NOT ((p_pas = 'mp' AND p_stare_asteptata = 'depusa') OR (p_pas = 'hr' AND p_stare_asteptata = 'aprobata_mp')\n         OR (p_pas = 'respinge' AND p_stare_asteptata IN ('depusa', 'aprobata_mp'))) THEN", ['r2']],
      ['ramura MP inaintea celei HR', "    ELSIF v_hr AND ((OLD.status = 'depusa' AND NEW.status IN ('aprobata_mp', 'respinsa'))", "    ELSIF v_mp AND NOT v_hr AND false THEN NULL;\n    ELSIF v_mp AND OLD.status = 'depusa' AND NEW.status IN ('aprobata_mp', 'respinsa') THEN v_lib := c_mp;\n    ELSIF v_hr AND ((OLD.status = 'depusa' AND NEW.status IN ('aprobata_mp', 'respinsa'))", ['r2']],
      ['calea fara JWT pentru orice rol', "  IF v_uid IS NULL AND v_rol NOT IN ('none', 'service_role') THEN\n    RAISE EXCEPTION 'CONCEDIU_CALE_NEAUTORIZATA'", "  IF false THEN\n    RAISE EXCEPTION 'CONCEDIU_CALE_NEAUTORIZATA'", ['r2']],
      ['poarta fara amprenta corpurilor', 'IS DISTINCT FROM (c_amprente ->> s) THEN', 'IS DISTINCT FROM (c_amprente ->> s) AND false THEN', ['r2']],
      ['perioada noua fara versiune', "   WHERE c.id = p_cerere AND c.status = p_stare_asteptata AND c.versiune = p_versiune_asteptata\n  RETURNING c.versiune INTO v_v;\n  IF v_v IS NULL THEN\n    RAISE EXCEPTION 'CONCEDIU_CONFLICT' USING ERRCODE = 'PT409';\n  END IF;\n  INSERT INTO public.hr_cereri_concediu_jurnal (cerere_id, actiune, facut_de, date_vechi, date_noi)\n  VALUES (p_cerere, 'f1_hr_perioada'", "   WHERE c.id = p_cerere AND c.status = p_stare_asteptata\n  RETURNING c.versiune INTO v_v;\n  IF v_v IS NULL THEN\n    RAISE EXCEPTION 'CONCEDIU_CONFLICT' USING ERRCODE = 'PT409';\n  END IF;\n  INSERT INTO public.hr_cereri_concediu_jurnal (cerere_id, actiune, facut_de, date_vechi, date_noi)\n  VALUES (p_cerere, 'f1_hr_perioada'", ['r2']]
    ]
    for (const [nume, din, in_, verif] of MUT) {
      const n = MIG.split(din).length - 1
      if (n !== 1) { ok(false, `mutantul "${nume}": textul apare de ${n} ori`); continue }
      // fara blocul de postconditii: altfel poarta F1 (amprentele corpurilor) refuza mutantul la aplicare si comportamentul nu s-ar mai vedea
      const mutComplet = MIG.replace(din, in_)
      const mut = mutComplet.slice(0, mutComplet.indexOf('-- --- 10. Postconditii'))
      let prins = null, poarta = ''
      try {
        const d = await bazaNoua(); await d.exec(DATE_BAZA)
        try { await aplicaMig(d, mut) } catch (e) { prins = 'refuzat la aplicare: ' + e.message }
        if (!prins) {
          poarta = (await val(d, 'SELECT public.fn_portal_porti_lipsa_f1() AS g')).filter(x => /^f1 amprenta:/.test(x)).length ? ' [+ poarta F1: amprenta]' : ''
          for (const v of verif) { const a = await VERIF[v](d); if (a.length) { prins = `${v}: ${a[0]}`; break } }
        }
      } catch (e) { prins = 'INVALID: ' + e.message }
      ok(prins && !prins.startsWith('INVALID') && !prins.startsWith('refuzat'), `mutantul "${nume}" e prins${poarta}: ${(prins || 'NEPRINS').slice(0, 150)}`)
    }
  }
  console.log(`\n${nrOk} OK, ${esec} NU`)
  process.exit(esec ? 1 : 0)
}
main().catch(e => { console.log('EROARE', e.message, e.code || '', (e.where || '').slice(0, 300)); process.exit(2) })
