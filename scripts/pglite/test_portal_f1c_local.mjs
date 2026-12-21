// Proba LOCALA a migrarii 20270306b (portal angajat F1c: login B + conturi) pe PGlite 0.4.x (PostgreSQL 17.5) cu pgcrypto - NU atinge
// nicio baza reala. Baza: scripts/pglite/portal_f1c_baza.mjs (postgres NOSUPERUSER, roluri Supabase, securizarea reala, F1a aplicata).
// Sectiuni (--sectiune t0,t1,...; implicit toate):
//   t0  validatorul runnerului, refuzurile migrarii (fara F1a / fara marcaj / auth.jwt schimbat / identitatea F1a schimbata / a doua aplicare)
//   t1  drepturile: tabele fara drepturi client, EXECUTE exact, poarta F1c = poarta F1 dinainte, jobul dezactivat, comutatorul oprit
//   t2  utilitarele (nume, telefon, PIN slab) si PARITATEA predicatelor dublate (eligibilitatea server vs fn_teren_eligibil;
//       dreptul de creare vs fn_portal_cont_pregateste)
//   t3  comportamentul (VERIF): sesiunea de 15 minute, activarea C / B, limitele, raspunsurile uniforme, HR, coada + reconcilierea
//   t4  revenirea: refuz cu date, aplicare -> revenire -> stare identica (F1a) -> reaplicare
//   t5  MUTANTI ai migrarii: fiecare TREBUIE prins de comportament (aplicat fara postconditii) SI de poarta / postconditie (aplicat intreg)
// Concurenta reala (doua sesiuni): scripts/portal/test_f1c_concurenta_pg17.sh.
// Rulare (din radacina; python3 in PATH pentru validator): npm install --prefix .tmp/pglite @electric-sql/pglite@0.4 && node scripts/pglite/test_portal_f1c_local.mjs
import { execFileSync } from 'node:child_process'
import { randomUUID, createHash, randomBytes } from 'node:crypto'
import { join } from 'node:path'
import { writeFileSync } from 'node:fs'
import { ROOT, MIG, REV, F_MIG, F_REV, NUME, bazaF1a, aplicaF1a, aplicaMig, revino, caRunner, fixturaPG } from './portal_f1c_baza.mjs'

const arg = n => { const i = process.argv.indexOf(n); return i >= 0 ? process.argv[i + 1] : null }
const SECTIUNI = (arg('--sectiune') || 't0,t1,t2,t3,t4,t5').split(',')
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

// ---- identitati sintetice (fara date personale reale) ----
const u = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const P = {
  S1: u(110), L1: u(120), L2: u(121), U1: u(130), A1: u(140), A2: u(141), A3: u(142), M1: u(150), M2: u(151), M3: u(153), M4: u(154), M5: u(156), H1: u(160),
  G0: u(170), G1: u(171), G2: u(172), G3: u(173), G4: u(174), G5: u(175),
  HR1: u(300), OWN: u(301), X: u(302), HR2: u(303), VIEW: u(304)
}
const TEREN = { S1: 110, L1: 120, L2: 121, U1: 130, A1: 140, A2: 141, A3: 142, M1: 150, M2: 151, M3: 153, M4: 154, M5: 156, H1: 160, G0: 170, G1: 171, G2: 172, G3: 173, G4: 174, G5: 175 }
const DATE_BAZA = `
INSERT INTO public.employees (id, name, active, termination_date, telefon, data_nasterii, cnp) VALUES
  (110, 'SES UNU', true, NULL, '0722000110', NULL, NULL), (120, 'LIM UNU', true, NULL, '0722000120', NULL, NULL),
  (121, 'LIM DOI', true, NULL, '0722000121', NULL, NULL), (130, 'UNI UNU', true, NULL, '0722000130', NULL, NULL),
  (140, 'OMONIM ION', true, NULL, '0722000140', NULL, NULL), (141, 'ION OMONIM', true, NULL, '0722 000 141', NULL, NULL),
  (142, 'MAX DISP', true, NULL, '0722000142', NULL, NULL),
  (150, 'SMS UNU', true, NULL, '+40 722 000 150', DATE '1985-04-12', '1850412000000'), (151, 'SMS DUP', true, NULL, '0722000151', NULL, NULL),
  (152, 'ALT DUP', true, NULL, '0040722000151', NULL, NULL), (153, 'SMS TEL', true, NULL, '0722000153', NULL, NULL),
  (154, 'SMS LEG', true, NULL, '0722000154', NULL, NULL), (155, 'SMS ALT', true, NULL, '0722000155', NULL, NULL), (156, 'SMS ABA', true, NULL, '0722000156', NULL, NULL),
  (160, 'HR TINTA', true, NULL, '0722000160', NULL, NULL),
  (170, 'ELIG ZERO', true, NULL, NULL, NULL, NULL), (171, 'ELIG UNU', true, NULL, NULL, NULL, NULL), (172, 'ELIG DOI', true, NULL, NULL, NULL, NULL),
  (173, 'ELIG TREI', true, NULL, NULL, NULL, NULL), (174, 'ELIG PATRU', true, NULL, NULL, NULL, NULL), (175, 'ELIG CINCI', true, NULL, NULL, NULL, NULL),
  (200, 'FARA CONT', true, NULL, '0722000200', NULL, NULL), (201, 'FARA TEL', true, NULL, NULL, NULL, NULL),
  (300, 'HR UNU', true, NULL, NULL, NULL, NULL), (301, 'OWN T', true, NULL, NULL, NULL, NULL), (302, 'X T', true, NULL, NULL, NULL, NULL),
  (303, 'HR DOI', true, NULL, NULL, NULL, NULL), (304, 'VIEW T', true, NULL, NULL, NULL, NULL);
INSERT INTO auth.users (id, email, banned_until) SELECT x, 'u' || right(x::text, 4) || '@teren.gazpet.ro', NULL FROM unnest(ARRAY[
  ${Object.values(P).map(x => `'${x}'`).join(',')}]::uuid[]) x;
INSERT INTO public.profiles (id, name, role, is_owner, employee_id) VALUES
  ${Object.entries(TEREN).map(([k, e]) => `('${P[k]}', 'T', 'teren', false, ${e})`).join(', ')},
  ('${P.HR1}', 'HR UNU', 'hr', false, 300), ('${P.OWN}', 'OWN T', 'superadmin', true, 301), ('${P.X}', 'X T', 'manager', false, 302),
  ('${P.HR2}', 'HR DOI', 'hr', false, 303), ('${P.VIEW}', 'VIEW T', 'hr', false, 304);
INSERT INTO public.user_module_access (profile_id, module, access_level) VALUES ('${P.HR1}', 'hr', 'editor'), ('${P.HR2}', 'hr', 'viewer'),
  ('${P.VIEW}', 'hr.training', 'viewer'), ('${P.X}', 'logistica', 'editor');
INSERT INTO public.conturi_tip (auth_user_id, tip) SELECT id, CASE WHEN id IN (${Object.keys(TEREN).filter(k => k !== 'G5').map(k => `'${P[k]}'`).join(',')})
  THEN 'teren' ELSE 'erp' END FROM auth.users;
INSERT INTO public.conturi_teren (auth_user_id, employee_id, stare) VALUES
  ${Object.entries(TEREN).map(([k, e]) => `('${P[k]}', ${e}, '${k === 'G1' ? 'revocat' : 'activ'}')`).join(', ')};
UPDATE public.employees SET active = false WHERE id = 172;
UPDATE public.employees SET termination_date = (now() AT TIME ZONE 'Europe/Bucharest')::date WHERE id = 173;
UPDATE auth.users SET banned_until = now() + interval '10 years' WHERE id = '${P.G4}';`

const hex = n => randomBytes(n).toString('hex')
const S = () => hex(32)                                          // o sursa (HMAC pe IP) noua: nu se atinge plafonul pe sursa
const REFUZ = { ok: false }
const egal = (a, b) => JSON.stringify(a) === JSON.stringify(b)

async function bazaAplicata(text = MIG) {
  const db = await bazaF1a()
  await aplicaF1a(db)
  await db.exec(DATE_BAZA)
  await aplicaMig(db, text)
  return db
}
const q = async (db, sql, p) => { await db.exec('RESET ROLE'); return (await db.query(sql, p)).rows }
const val = async (db, sql, p) => { const r = (await q(db, sql, p))[0]; return r ? Object.values(r)[0] : undefined }
async function caRol(db, rol, uid, sid, sql, params) {
  await db.exec(`RESET ROLE; BEGIN; SET LOCAL ROLE ${rol};`)
  if (uid) {
    await db.query(`SELECT set_config('request.jwt.claim.sub', $1, true)`, [uid])
    await db.query(`SELECT set_config('request.jwt.claims', $1, true)`, [JSON.stringify(sid ? { sub: uid, session_id: sid } : { sub: uid })])
  }
  try { const r = await db.query(sql, params); await db.exec('COMMIT'); return { rows: r.rows } }
  catch (e) { await db.exec('ROLLBACK'); return { err: e.code || 'X', msg: e.message } }
}
const rez = r => r.err ? r : r.rows[0]?.r
const srv = (db, sql, p) => caRol(db, 'service_role', null, null, sql, p)
const erp = (db, uid, sql, p) => caRol(db, 'authenticated', uid, null, sql, p)
const teren = (db, uid, sid, sql, p) => caRol(db, 'teren', uid, sid, sql, p)

const emite = async (db, emp, tip = 'hartie', hr = P.HR1) => rez(await erp(db, hr, 'SELECT public.fn_portal_activare_emite($1, $2) AS r', [emp, tip]))
const confirma = async (db, nume, tel, cod, cheie, pin, sursa = S()) =>
  // (sursa explicita doar in testul plafonului; implicit una noua)
  rez(await srv(db, 'SELECT public.fn_portal_activare_confirma($1, $2, $3, $4, $5, $6) AS r', [nume, tel, cod, cheie, pin, sursa]))
const login = async (db, disp, cheie, nume, pin, sursa = S()) =>
  rez(await srv(db, 'SELECT public.fn_portal_login($1, $2, $3, $4, $5) AS r', [disp, cheie, nume, pin, sursa]))
const smsCere = async (db, nume, tel, sursa = S()) => rez(await srv(db, 'SELECT public.fn_portal_sms_cere($1, $2, $3) AS r', [nume, tel, sursa]))
const porneste = async (db, uid, sid, tichet) => rez(await teren(db, uid, sid, 'SELECT public.fn_portal_sesiune_porneste($1) AS r', [tichet]))
const sold = async (db, uid, sid) => { const r = await teren(db, uid, sid, 'SELECT * FROM public.fn_portal_concediu_sold()', []); return r.err ? r : r.rows[0] }
const telConfirma = async (db, emp, tel, hr = P.HR1) => rez(await erp(db, hr, 'SELECT public.fn_portal_telefon_confirma($1, $2) AS r', [emp, tel]))
// activare C completa + login + sesiune pornita
async function intra(db, emp, nume, pin = '583920', { tip = 'hartie' } = {}) {
  const uid = (await q(db, 'SELECT auth_user_id::text AS u FROM public.conturi_teren WHERE employee_id = $1', [emp]))[0].u
  const e = await emite(db, emp, tip)
  const cheie = hex(32)
  const a = await confirma(db, nume, null, e.cod, cheie, pin)
  const l = a?.ok ? await login(db, a.dispozitiv_id, cheie, nume, pin) : null
  const sid = randomUUID()
  const p = l?.ok ? await porneste(db, uid, sid, l.tichet) : null
  return { uid, cod: e.cod, cheie, disp: a?.dispozitiv_id, a, l, sid, p }
}

// =================================================================================================================================
// verificarile de comportament (folosite si pe mutanti): fiecare intoarce lista abaterilor (asteptarile scrise din spec 2.5 / 5 / 6)
// =================================================================================================================================
const VERIF = {
  // spec 2.5: sesiunea de 15 minute, TTL absolut, versiune CAS, tichet unic, dispozitiv activ
  async sesiune(db) {
    const ab = [], t = (c, m) => { if (!c) ab.push(m) }
    const i = await intra(db, 110, 'Unu Ses')
    t(i.a?.ok === true && typeof i.a.dispozitiv_id === 'string', 'activarea C cu numele in alta ordine reuseste: ' + JSON.stringify(i.a))
    t(i.l?.ok === true && /^[0-9a-f]{64}$/.test(i.l.tichet || '') && i.l.auth_user_id === P.S1, 'login reusit cu tichet: ' + JSON.stringify(i.l))
    t(i.p?.ok === true, 'sesiunea pornita: ' + JSON.stringify(i.p))
    t(typeof (await sold(db, P.S1, i.sid))?.drept_zile === 'number', 'RPC F1a merge cu sesiune valida')
    t((await sold(db, P.S1, null))?.err === '42501', 'fara session_id in JWT -> 42501')
    t((await sold(db, P.S1, randomUUID()))?.err === '42501', 'session_id necunoscut -> 42501')
    t((await sold(db, P.L1, i.sid))?.err === '42501', 'sesiunea altui cont -> 42501')
    t((await porneste(db, P.S1, randomUUID(), i.l.tichet))?.err === '42501', 'tichetul se foloseste o singura data')
    // login nou (alt GoTrue session) -> versiunea creste, sesiunea veche cade
    const l2 = await login(db, i.disp, i.cheie, 'SES UNU', '583920')
    t((await sold(db, P.S1, i.sid))?.err === '42501', 'login nou revoca sesiunea veche (inainte de pornirea celei noi)')
    t((await val(db, 'SELECT revocata_motiv FROM public.portal_sesiuni WHERE session_id = $1', [i.sid])) === 'login_nou', 'jurnalul sesiunii: revocata la login nou')
    const sid2 = randomUUID()
    t((await porneste(db, P.S1, sid2, l2.tichet))?.ok === true, 'a doua sesiune porneste')
    t((await porneste(db, P.S1, randomUUID(), i.l.tichet))?.err === '42501', 'tichetul vechi nu mai porneste nimic')
    // tichet pe versiune veche: login 3 emite tichet, login 4 il face vechi
    const l3 = await login(db, i.disp, i.cheie, 'SES UNU', '583920'); const l4 = await login(db, i.disp, i.cheie, 'SES UNU', '583920')
    t((await porneste(db, P.S1, randomUUID(), l3.tichet))?.err === '42501', 'tichet de pe o versiune veche -> 42501')
    const sid4 = randomUUID()
    t((await porneste(db, P.S1, sid4, l4.tichet))?.ok === true, 'tichetul curent porneste')
    t((await porneste(db, P.S1, sid4, l4.tichet))?.err === '42501', 'acelasi session_id nu se leaga de doua ori')
    // invariantul versiunii, separat de revocarea randurilor (doua mecanisme): versiunea contului mutata fara revocare
    await q(db, 'UPDATE public.portal_conturi_login SET sesiune_versiune = sesiune_versiune + 1 WHERE auth_user_id = $1', [P.S1])
    t((await sold(db, P.S1, sid4))?.err === '42501', 'sesiunea de pe o versiune veche nu e valida (fara revocarea randului)')
    await q(db, 'UPDATE public.portal_conturi_login SET sesiune_versiune = sesiune_versiune - 1 WHERE auth_user_id = $1', [P.S1])
    t(typeof (await sold(db, P.S1, sid4))?.drept_zile === 'number', 'versiunea refacuta -> sesiunea redevine valida (control)')
    const lv = await login(db, i.disp, i.cheie, 'SES UNU', '583920')
    await q(db, 'UPDATE public.portal_conturi_login SET sesiune_versiune = sesiune_versiune + 1 WHERE auth_user_id = $1', [P.S1])
    t((await porneste(db, P.S1, randomUUID(), lv.tichet))?.err === '42501', 'tichetul de pe o versiune veche nu porneste (fara revocarea randului)')
    await q(db, 'UPDATE public.portal_conturi_login SET sesiune_versiune = sesiune_versiune - 1 WHERE auth_user_id = $1', [P.S1])
    const sv = randomUUID()
    t((await porneste(db, P.S1, sv, lv.tichet))?.ok === true, 'versiunea refacuta -> tichetul porneste (control)')
    // sesiunea pornita din lv e cea curenta; o expiram mai jos (sid4 a fost revocata de login-ul lv)
    const sid4b = sv
    // expirarea (TTL absolut): sesiunea mutata in trecut
    await q(db, `UPDATE public.portal_sesiuni SET creata_la = creata_la - interval '16 minutes', tichet_expira_la = tichet_expira_la - interval '16 minutes',
      expira_la = expira_la - interval '16 minutes', pornita_la = pornita_la - interval '16 minutes' WHERE session_id = $1`, [sid4b])
    t((await sold(db, P.S1, sid4b))?.err === '42501', 'dupa minutul 15 nimic nu se deschide')
    t((await val(db, 'SELECT revocata_la IS NULL FROM public.portal_sesiuni WHERE session_id = $1', [sid4b])) === true, 'expirarea nu depinde de revocare (TTL)')
    t((await q(db, `SELECT 1 FROM public.portal_sesiuni WHERE expira_la > creata_la + interval '15 minutes'`)).length === 0, 'nicio sesiune peste 15 min')
    // tichet expirat (2 min)
    const l5 = await login(db, i.disp, i.cheie, 'SES UNU', '583920')
    await q(db, `UPDATE public.portal_sesiuni SET creata_la = creata_la - interval '3 minutes', tichet_expira_la = tichet_expira_la - interval '3 minutes',
      expira_la = expira_la - interval '3 minutes' WHERE tichet_sha256 = sha256(convert_to($1, 'UTF8'))`, [l5.tichet])
    t((await porneste(db, P.S1, randomUUID(), l5.tichet))?.err === '42501', 'tichet expirat -> 42501')
    // iesire
    const l6 = await login(db, i.disp, i.cheie, 'SES UNU', '583920'); const sid6 = randomUUID()
    await porneste(db, P.S1, sid6, l6.tichet)
    t((await rez(await teren(db, P.S1, sid6, 'SELECT public.fn_portal_sesiune_stare() AS r', [])))?.ok === true, 'starea sesiunii')
    t((rez(await teren(db, P.S1, sid6, 'SELECT public.fn_portal_sesiune_inchide() AS r', [])))?.ok === true, 'iesirea')
    t((await sold(db, P.S1, sid6))?.err === '42501', 'dupa iesire -> 42501')
    // invariantul dispozitivului, separat de revocarea sesiunilor: dispozitivul marcat revocat direct (fara revocarea sesiunilor)
    const l6b = await login(db, i.disp, i.cheie, 'SES UNU', '583920'); const sid6b = randomUUID()
    await porneste(db, P.S1, sid6b, l6b.tichet)
    await q(db, `UPDATE public.portal_dispozitive SET stare = 'revocat', revocat_la = now(), revocat_motiv = 'proba' WHERE id = $1`, [i.disp])
    t((await sold(db, P.S1, sid6b))?.err === '42501', 'sesiunea de pe un dispozitiv revocat nu e valida (fara revocarea randului de sesiune)')
    await q(db, `UPDATE public.portal_dispozitive SET stare = 'activ', revocat_la = NULL, revocat_motiv = NULL WHERE id = $1`, [i.disp])
    t(typeof (await sold(db, P.S1, sid6b))?.drept_zile === 'number', 'dispozitivul refacut -> sesiunea valida (control)')
    // dispozitivul revocat de HR -> sesiunea cade; fisa inactiva -> refuz
    const l7 = await login(db, i.disp, i.cheie, 'SES UNU', '583920'); const sid7 = randomUUID()
    await porneste(db, P.S1, sid7, l7.tichet)
    t((rez(await erp(db, P.HR1, 'SELECT public.fn_portal_dispozitiv_revoca($1, $2) AS r', [i.disp, 'telefon pierdut'])))?.ok === true, 'HR revoca dispozitivul')
    t((await sold(db, P.S1, sid7))?.err === '42501', 'sesiunea de pe dispozitivul revocat cade')
    t((await val(db, 'SELECT revocata_motiv FROM public.portal_sesiuni WHERE session_id = $1', [sid7])) === 'dispozitiv_revocat', 'jurnalul sesiunii: dispozitiv revocat')
    t(egal(await login(db, i.disp, i.cheie, 'SES UNU', '583920'), REFUZ), 'login de pe dispozitivul revocat -> refuz')
    return ab
  },
  // spec 5: limitele persistente (PIN 5 -> 30 min, 10 / 24 h -> dispozitiv revocat; sursa 30 / ora; coduri 5 -> blocare)
  async limite(db) {
    const ab = [], t = (c, m) => { if (!c) ab.push(m) }
    const i = await intra(db, 120, 'LIM UNU', '583920')
    for (let k = 1; k <= 4; k++) await login(db, i.disp, i.cheie, 'LIM UNU', '111112')
    t((await val(db, 'SELECT pin_esecuri FROM public.portal_conturi_login WHERE auth_user_id = $1', [P.L1])) === 4, '4 greseli numarate')
    t((await login(db, i.disp, i.cheie, 'LIM UNU', '583920'))?.ok === true, 'PIN corect dupa 4 greseli -> ok, contorul la zero')
    // gresit = si cheia / numele (fiecare consuma o incercare)
    await login(db, i.disp, hex(32), 'LIM UNU', '583920'); await login(db, i.disp, i.cheie, 'ALT NUME', '583920')
    t((await val(db, 'SELECT pin_esecuri FROM public.portal_conturi_login WHERE auth_user_id = $1', [P.L1])) === 2, 'cheia gresita si numele gresit consuma incercari')
    for (let k = 1; k <= 3; k++) await login(db, i.disp, i.cheie, 'LIM UNU', '111112')
    t(egal(await login(db, i.disp, i.cheie, 'LIM UNU', '583920'), REFUZ), 'dupa 5 greseli consecutive: blocat (si PIN-ul corect e refuzat)')
    t((await val(db, `SELECT pin_blocat_pana_la > now() + interval '29 minutes' AND pin_blocat_pana_la <= now() + interval '30 minutes'
      FROM public.portal_conturi_login WHERE auth_user_id = $1`, [P.L1])) === true, 'blocarea = 30 min')
    t((await val(db, `SELECT stare FROM public.portal_dispozitive WHERE id = $1`, [i.disp])) === 'activ', 'cele 9 greseli din 24 h nu revoca inca dispozitivul')
    await q(db, `UPDATE public.portal_conturi_login SET pin_blocat_pana_la = now() - interval '1 second' WHERE auth_user_id = $1`, [P.L1])
    t((await login(db, i.disp, i.cheie, 'LIM UNU', '583920'))?.ok === true, 'dupa expirarea blocarii PIN-ul corect merge')
    const z = await login(db, i.disp, i.cheie, 'LIM UNU', '111112')
    t(egal(z, REFUZ) && (await val(db, 'SELECT stare || revocat_motiv FROM public.portal_dispozitive WHERE id = $1', [i.disp])) === 'revocatpin_gresit_24h',
      'a 10-a greseala in 24 h -> dispozitiv revocat (refuz uniform): ' + JSON.stringify(z))
    t((await val(db, `SELECT count(*)::int FROM public.portal_acces_jurnal WHERE dispozitiv_id = $1 AND rezultat = 'dispozitiv_revocat_10_24h'`, [i.disp])) === 1,
      'revocarea e in jurnal')
    t(egal(await login(db, i.disp, i.cheie, 'LIM UNU', '583920'), REFUZ), 'dispozitivul revocat nu mai intra, nici cu PIN corect')
    // plafonul pe sursa: 30 / ora (refuzurile pe sursa nu se jurnalizeaza)
    const sursa = S()
    for (let k = 0; k < 30; k++) await login(db, randomUUID(), hex(32), 'NIMENI ALTUL', '583920', sursa)
    t((await val(db, 'SELECT count(*)::int FROM public.portal_acces_jurnal WHERE sursa_hmac = $1', [sursa])) === 30, '30 de incercari jurnalizate pe sursa')
    const i2 = await intra(db, 121, 'LIM DOI', '583920')
    t(egal(await login(db, i2.disp, i2.cheie, 'LIM DOI', '583920', sursa), REFUZ), 'a 31-a de pe aceeasi sursa e refuzata chiar cu date corecte')
    t((await val(db, 'SELECT count(*)::int FROM public.portal_acces_jurnal WHERE sursa_hmac = $1', [sursa])) === 30, 'refuzul pe sursa nu creste jurnalul')
    t((await login(db, i2.disp, i2.cheie, 'LIM DOI', '583920', S()))?.ok === true, 'alta sursa -> ok')
    // coduri: 5 gresite -> codul blocat + activarea blocata 24 h; HR emite din nou -> deblocat
    const e = await emite(db, 121, 'hartie')
    for (let k = 0; k < 5; k++) await confirma(db, 'LIM DOI', null, 'ABCDE-FGHJK', hex(32), '583920')
    t((await val(db, `SELECT stare FROM public.portal_coduri_activare WHERE auth_user_id = $1 AND tip = 'hartie' ORDER BY id DESC LIMIT 1`, [P.L2])) === 'blocat',
      '5 coduri gresite -> codul blocat')
    t(egal(await confirma(db, 'LIM DOI', null, e.cod, hex(32), '583920'), REFUZ), 'codul corect dupa blocare -> refuz')
    const e2 = await emite(db, 121, 'hartie')
    t((await confirma(db, 'LIM DOI', null, e2.cod, hex(32), '583920'))?.ok === true, 'cod nou de la HR -> activarea merge (al doilea dispozitiv)')
    return ab
  },
  // spec 5: raspunsuri identice pentru nu exista / blocat / cod gresit / dezactivat (fara enumerare)
  async uniform(db) {
    const ab = [], t = (c, m) => { if (!c) ab.push(m) }
    const i = await intra(db, 130, 'UNI UNU')
    // fiecare refuz: EXACT {"ok": false} SI trecut printr-un calcul bcrypt (cost 10, ~40 ms aici; o cale fara bcrypt raspunde in cateva ms)
    const cazuri = {
      dispozitiv_necunoscut: () => login(db, randomUUID(), i.cheie, 'UNI UNU', '583920'),
      cheie_gresita: () => login(db, i.disp, hex(32), 'UNI UNU', '583920'),
      nume_gresit: () => login(db, i.disp, i.cheie, 'UNI DOI', '583920'),
      pin_gresit: () => login(db, i.disp, i.cheie, 'UNI UNU', '111112'),
      format_invalid_login: () => login(db, i.disp, 'x', 'UNI UNU', '583920'),
      format_invalid_activare: () => confirma(db, 'UNI UNU', null, 'scurt', hex(32), '583920'),
      cod_inexistent: () => confirma(db, 'UNI UNU', null, 'ABCDE-FGHJK', hex(32), '583920'),
      pin_trivial_cod_gresit: () => confirma(db, 'UNI UNU', null, 'ABCDE-FGHJK', hex(32), '123456'),
      nume_inexistent: () => confirma(db, 'NIMENI NICIODATA', null, 'ABCDE-FGHJK', hex(32), '583920'),
      cont_neeligibil: () => confirma(db, 'ELIG DOI', null, 'ABCDE-FGHJK', hex(32), '583920'),
      sms_fara_telefon: () => confirma(db, 'UNI UNU', null, '123456', hex(32), '583920')
    }
    for (const [k, f] of Object.entries(cazuri)) {
      const t0 = performance.now(); const v = await f(); const ms = performance.now() - t0
      t(egal(v, REFUZ), `refuz identic (${k}): ${JSON.stringify(v)}`)
      t(ms >= 20, `refuzul ${k} trece prin bcrypt (${Math.round(ms)} ms)`)
    }
    // plafonul pe sursa: O intrare pe cerere, oricati candidati (omonimi) are numele (Jakarinos r1 P1-3)
    const so = S()
    await confirma(db, 'ION OMONIM', null, 'ABCDE-FGHJK', hex(32), '583920', so)
    t((await val(db, 'SELECT count(*)::int FROM public.portal_acces_jurnal WHERE sursa_hmac = $1', [so])) === 1, 'o cerere cu 2 candidati = o intrare pe sursa')
    t((await val(db, `SELECT count(*)::int FROM public.portal_acces_jurnal WHERE rezultat = 'gresit_cont' AND auth_user_id IN ($1, $2) AND sursa_hmac IS NULL`, [P.A1, P.A2])) >= 2,
      'auditul pe fiecare candidat ramane (fara sursa)')
    await q(db, `UPDATE public.employees SET active = false WHERE id = 130`)
    t(egal(await login(db, i.disp, i.cheie, 'UNI UNU', '583920'), REFUZ), 'fisa inactiva -> acelasi refuz')
    t((await sold(db, P.U1, i.sid))?.err === '42501', 'fisa inactiva -> sesiunea deja pornita cade')
    await q(db, `UPDATE public.employees SET active = true WHERE id = 130`)
    // SMS: mereu ok = true (cu comutatorul oprit nimic nu se emite)
    for (const [n, tel] of [['UNI UNU', '0722000130'], ['NIMENI NICIODATA', '0722999999'], ['SMS UNU', '0722000150']]) {
      const r = await smsCere(db, n, tel)
      t(egal(r, { ok: true, trimite: false }), `SMS cu comutatorul oprit (${n}): ${JSON.stringify(r)}`)
    }
    t((await val(db, `SELECT count(*)::int FROM public.portal_coduri_activare WHERE tip = 'sms'`)) === 0, 'comutatorul oprit: niciun cod SMS emis')
    return ab
  },
  // activarea: omonimi, cod consumat, expirat, max 2 dispozitive, PIN slab (dupa cod valid), canalele
  async activare(db) {
    const ab = [], t = (c, m) => { if (!c) ab.push(m) }
    const e1 = await emite(db, 140, 'hartie'), e2 = await emite(db, 141, 'qr')
    t(/^[2-9A-HJKMNP-Z]{5}-[2-9A-HJKMNP-Z]{5}$/.test(e1.cod) && /^[2-9A-HJKMNP-Z]{24}$/.test(e2.cod), 'formatul codurilor (hartie / QR)')
    const a2 = await confirma(db, 'ion omonim', null, e2.cod.toLowerCase(), hex(32), '583920')
    t(a2?.ok === true, 'omonimi: codul QR al lui 141 activeaza contul 141: ' + JSON.stringify(a2))
    t((await val(db, 'SELECT auth_user_id::text FROM public.portal_dispozitive WHERE id = $1', [a2.dispozitiv_id])) === P.A2, 'dispozitivul e al contului 141')
    t((await val(db, `SELECT stare FROM public.portal_coduri_activare WHERE auth_user_id = $1 AND tip = 'hartie'`, [P.A1])) === 'activ',
      'codul omonimului 140 neatins (o incercare reusita nu consuma alt cont)')
    t(egal(await confirma(db, 'ION OMONIM', null, e2.cod, hex(32), '583920'), REFUZ), 'codul consumat nu se refoloseste')
    // expirat
    await q(db, `UPDATE public.portal_coduri_activare SET emis_la = emis_la - interval '8 days', expira_la = expira_la - interval '8 days'
      WHERE auth_user_id = $1 AND stare = 'activ'`, [P.A1])
    t(egal(await confirma(db, 'OMONIM ION', null, e1.cod, hex(32), '583920'), REFUZ), 'cod expirat -> refuz')
    // PIN slab: dupa un cod valid, codul nu se consuma
    const e3 = await emite(db, 142, 'hartie')
    t(egal(await confirma(db, 'MAX DISP', null, e3.cod, hex(32), '123456'), { ok: false, pin_slab: true }), 'PIN secvential -> pin_slab')
    t(egal(await confirma(db, 'MAX DISP', null, e3.cod, hex(32), '000000'), { ok: false, pin_slab: true }), 'PIN aceeasi cifra -> pin_slab')
    t(egal(await confirma(db, 'MAX DISP', null, e3.cod, hex(32), '000142'), { ok: false, pin_slab: true }), 'PIN = ultimele 6 cifre ale telefonului -> pin_slab')
    t((await val(db, `SELECT stare FROM public.portal_coduri_activare WHERE auth_user_id = $1 AND tip = 'hartie'`, [P.A3])) === 'activ', 'pin_slab nu consuma codul')
    const ch1 = hex(32)
    t((await confirma(db, 'MAX DISP', null, e3.cod, ch1, '583920'))?.ok === true, 'primul dispozitiv')
    t(egal(await confirma(db, 'MAX DISP', null, (await emite(db, 142)).cod, ch1, '583921'), REFUZ), 'aceeasi cheie de dispozitiv nu se inregistreaza de doua ori')
    t((await confirma(db, 'MAX DISP', null, (await emite(db, 142)).cod, hex(32), '583921'))?.ok === true, 'al doilea dispozitiv')
    const e5 = await emite(db, 142)
    t(egal(await confirma(db, 'MAX DISP', null, e5.cod, hex(32), '583922'), { ok: false, dispozitive_maxim: true }), 'al treilea -> dispozitive_maxim')
    t((await val(db, `SELECT count(*)::int FROM public.portal_dispozitive WHERE auth_user_id = $1 AND stare = 'activ'`, [P.A3])) === 2, 'exact 2 dispozitive active')
    t((await val(db, 'SELECT stare FROM public.portal_coduri_activare WHERE cod_sha256 = sha256(convert_to($1 || \':\' || $2, \'UTF8\'))',
      [P.A3, e5.cod.replace('-', '')])) === 'activ', 'refuzul pe numar nu consuma codul')
    t((await val(db, `SELECT pin_hash ~ '^[$]2a[$]10[$]' FROM public.portal_conturi_login WHERE auth_user_id = $1`, [P.A3])) === true, 'PIN-ul = bcrypt cost 10')
    t((await val(db, `SELECT count(*)::int FROM public.portal_dispozitive WHERE cheie_sha256 = sha256(convert_to($1, 'UTF8'))`, [ch1])) === 1, 'in BD doar sha256 al cheii')
    return ab
  },
  // calea B (SMS): comutator, numar confirmat fata in fata, unic, schimbat, limita 3 / 24 h, codul SMS cere telefonul
  async sms(db) {
    const ab = [], t = (c, m) => { if (!c) ab.push(m) }
    t((await telConfirma(db, 150, '0722 000 999'))?.err === 'PT409', 'HR confirma alt numar decat cel din fisa -> PT409')
    t((await telConfirma(db, 150, '+40722000150'))?.ok === true, 'HR confirma numarul din fisa')
    t(egal(await smsCere(db, 'SMS UNU', '0722000150'), { ok: true, trimite: false }), 'comutatorul oprit -> nimic, chiar cu numar confirmat')
    t((await val(db, `SELECT count(*)::int FROM public.portal_acces_jurnal WHERE actiune = 'sms_cerere' AND rezultat = 'comutator_oprit'`)) >= 1, 'jurnal: comutator oprit')
    await q(db, 'UPDATE public.portal_setari SET sms_activare = true')
    t(egal(await smsCere(db, 'SMS TEL', '0722000153'), { ok: true, trimite: false }), 'numar neconfirmat -> nu se trimite')
    t((await telConfirma(db, 150, '+40722000150', P.HR2))?.err === '42501', 'HR fara drept de editare -> 42501')
    const r1 = await smsCere(db, 'Unu Sms', '0040722000150')
    t(r1?.trimite === true && /^[0-9]{6}$/.test(r1.cod) && r1.telefon === '+40722000150', 'confirmat -> cod SMS emis catre numarul din fisa: ' + JSON.stringify(r1))
    t(egal(await confirma(db, 'SMS UNU', null, r1.cod, hex(32), '583920'), REFUZ), 'codul SMS fara telefon -> refuz')
    t(egal(await confirma(db, 'SMS UNU', '0722000150', r1.cod, hex(32), '120485'), { ok: false, pin_slab: true }), 'PIN = data nasterii -> pin_slab')
    t(egal(await confirma(db, 'SMS UNU', '0722000150', r1.cod, hex(32), '850412'), { ok: false, pin_slab: true }), 'PIN = data din CNP -> pin_slab')
    t((await confirma(db, 'SMS UNU', '0722000150', r1.cod, hex(32), '583920'))?.ok === true, 'activare B (nume + telefon + cod SMS)')
    t((rez(await srv(db, 'SELECT public.fn_portal_sms_rezultat($1, $2) AS r', [r1.trimitere_id, 'esuat'])))?.stare === 'esuat', 'rezultatul trimiterii')
    t((rez(await srv(db, 'SELECT public.fn_portal_sms_rezultat($1, $2) AS r', [r1.trimitere_id, 'trimis'])))?.err === 'PT409', 'rezultatul final nu se rescrie')
    const r2 = await smsCere(db, 'SMS UNU', '0722000150'), r3 = await smsCere(db, 'SMS UNU', '0722000150')
    t(r2?.trimite === true && r3?.trimite === true, 'al doilea si al treilea cod in 24 h')
    t(egal(await smsCere(db, 'SMS UNU', '0722000150'), { ok: true, trimite: false }), 'al patrulea in 24 h -> nu')
    t((await val(db, `SELECT count(*)::int FROM public.portal_coduri_activare WHERE auth_user_id = $1 AND tip = 'sms' AND stare = 'activ'`, [P.M1])) === 1,
      'un singur cod SMS activ (cel nou il inlocuieste pe cel vechi)')
    // numar duplicat intre fisele active -> doar C
    await telConfirma(db, 151, '0722000151')
    t(egal(await smsCere(db, 'SMS DUP', '0722000151'), { ok: true, trimite: false }), 'numar comun cu alta fisa activa -> nu se trimite')
    // numar schimbat dupa confirmare -> invalid
    await telConfirma(db, 153, '0722000153')
    await q(db, `UPDATE public.employees SET telefon = '0722000999' WHERE id = 153`)
    t(egal(await smsCere(db, 'SMS TEL', '0722000999'), { ok: true, trimite: false }), 'numarul schimbat in fisa -> confirmarea nu mai e valabila')
    t(egal(await smsCere(db, 'SMS TEL', '0722000153'), { ok: true, trimite: false }), 'numarul vechi nu mai identifica fisa')
    await q(db, `UPDATE public.employees SET telefon = '0722000153' WHERE id = 153`)
    t(egal(await smsCere(db, 'SMS TEL', '0722000153'), { ok: true, trimite: false }), 'A -> B -> A: confirmarea NU revine (spec: orice schimbare o anuleaza)')
    t((await val(db, 'SELECT count(*)::int FROM public.portal_telefon_confirmat WHERE employee_id = 153')) === 0
      && (await val(db, `SELECT count(*)::int FROM public.portal_acces_jurnal WHERE actiune = 'telefon_schimbat' AND employee_id = 153`)) >= 1,
      'confirmarea stearsa la schimbarea numarului, cu jurnal')
    await q(db, `UPDATE public.employees SET telefon = '+40 722 000 153' WHERE id = 153`)
    await telConfirma(db, 153, '0722000153')
    await q(db, `UPDATE public.employees SET telefon = '0722-000-153' WHERE id = 153`)
    t((await smsCere(db, 'SMS TEL', '0722000153'))?.trimite === true, 'reconfirmat; o schimbare doar de forma (acelasi +40...) nu anuleaza confirmarea')
    // codul SMS legat de numar, verificat la CONSUM (spec 5; Jakarinos r1 P1-1)
    await telConfirma(db, 154, '0722000154')
    const c1 = await smsCere(db, 'SMS LEG', '0722000154')
    await telConfirma(db, 154, null)
    t(egal(await confirma(db, 'SMS LEG', '0722000154', c1.cod, hex(32), '583920'), REFUZ), 'confirmarea anulata dupa emitere -> codul nu mai activeaza')
    await telConfirma(db, 154, '0722000154')
    const c2 = await smsCere(db, 'SMS LEG', '0722000154')
    await q(db, `UPDATE public.employees SET telefon = '0722000154' WHERE id = 155`)
    t(egal(await confirma(db, 'SMS LEG', '0722000154', c2.cod, hex(32), '583920'), REFUZ), 'numarul a devenit comun cu alta fisa activa dupa emitere -> refuz')
    await q(db, `UPDATE public.employees SET telefon = '0722000155' WHERE id = 155`)
    const c3 = await smsCere(db, 'SMS LEG', '0722000154')
    t(c3?.trimite === true, 'al treilea cod (numarul din nou unic)')
    await q(db, `UPDATE public.employees SET telefon = '0722000194' WHERE id = 154`)
    await telConfirma(db, 154, '0722000194')
    t(egal(await confirma(db, 'SMS LEG', '0722000194', c3.cod, hex(32), '583920'), REFUZ),
      'codul trimis catre numarul vechi nu activeaza cu numarul nou (chiar confirmat)')
    t((await val(db, `SELECT count(*)::int FROM public.portal_dispozitive WHERE auth_user_id = $1`, [P.M4])) === 0, 'niciun dispozitiv pe contul SMS LEG')
    // A -> B -> A pe o fisa curata (156): nimic nu se trimite fara o noua confirmare fata in fata
    await telConfirma(db, 156, '0722000156')
    await q(db, `UPDATE public.employees SET telefon = '0722000196' WHERE id = 156`)
    await q(db, `UPDATE public.employees SET telefon = '0722000156' WHERE id = 156`)
    t(egal(await smsCere(db, 'SMS ABA', '0722000156'), { ok: true, trimite: false }), 'A -> B -> A (fisa 156) -> neconfirmat')
    // 5 coduri gresite -> activarea contului blocata 24 h: si cererile SMS se opresc (nu doar codul curent)
    for (let k = 0; k < 5; k++) await confirma(db, 'SMS TEL', '0722000153', '000001', hex(32), '583920')
    t(egal(await smsCere(db, 'SMS TEL', '0722000153'), { ok: true, trimite: false }), 'dupa 5 coduri gresite -> nici un SMS nou (blocare 24 h)')
    await q(db, 'UPDATE public.portal_setari SET sms_activare = false')
    t(egal(await smsCere(db, 'SMS TEL', '0722000153'), { ok: true, trimite: false }), 'comutatorul oprit din nou -> nimic')
    return ab
  },
  // HR: drepturi (inclusiv dupa lock), propria fisa, lista, reset, propuneri
  async hr(db) {
    const ab = [], t = (c, m) => { if (!c) ab.push(m) }
    t((await erp(db, P.X, 'SELECT public.fn_portal_activare_emite(160, $1) AS r', ['hartie']))?.err === '42501', 'fara drept HR -> 42501')
    t((await erp(db, P.HR2, 'SELECT public.fn_portal_activare_emite(160, $1) AS r', ['hartie']))?.err === '42501', 'HR viewer -> 42501')
    t((await erp(db, P.OWN, 'SELECT public.fn_portal_activare_emite(160, $1) AS r', ['hartie']))?.rows?.[0]?.r?.ok === true, 'owner -> ok')
    t((await erp(db, P.HR1, 'SELECT public.fn_portal_activare_emite(300, $1) AS r', ['hartie']))?.err === '42501', 'HR pe propria fisa -> 42501')
    t((await erp(db, P.HR1, 'SELECT public.fn_portal_activare_emite(200, $1) AS r', ['hartie']))?.err === 'PT404', 'fisa fara cont -> PT404')
    t((await erp(db, P.HR1, 'SELECT public.fn_portal_activare_emite(172, $1) AS r', ['hartie']))?.err === 'PT404', 'cont neeligibil -> PT404')
    t((await erp(db, P.HR1, 'SELECT public.fn_portal_activare_emite(160, $1) AS r', ['sms']))?.err === 'PT400', 'HR nu emite coduri SMS')
    t((await teren(db, P.H1, null, 'SELECT public.fn_portal_activare_emite(160, $1) AS r', ['hartie']))?.err === '42501', 'teren nu poate apela RPC-urile HR')
    t((await caRol(db, 'anon', null, null, 'SELECT public.fn_portal_login($1, $2, $3, $4, $5) AS r', [randomUUID(), hex(32), 'A B', '583920', S()]))?.err === '42501',
      'anon nu poate apela login-ul direct')
    t((await erp(db, P.HR1, 'SELECT public.fn_portal_login($1, $2, $3, $4, $5) AS r', [randomUUID(), hex(32), 'A B', '583920', S()]))?.err === '42501',
      'authenticated nu poate apela login-ul')
    // lista: keyset, telefonul doar ca stare + 3 cifre
    const l = (await erp(db, P.HR1, 'SELECT * FROM public.fn_portal_conturi_lista(NULL, 200)', [])).rows || []
    const r = id => l.find(x => x.employee_id === id) || {}
    t(r(160).telefon_stare === 'neconfirmat' && r(160).telefon_final === '160' && r(150).telefon_stare === 'confirmat', 'lista: telefon neconfirmat / confirmat, ultimele 3 cifre')
    t(r(151).telefon_stare === 'duplicat' && r(201).telefon_stare === 'lipsa', 'lista: duplicat / lipsa')
    t(r(200).cont_stare === null && r(160).cont_stare === 'activ' && r(300).cont_erp === true, 'lista: cont / fara cont / cont ERP')
    t(!JSON.stringify(l).includes('0722000'), 'lista nu contine numere de telefon')
    const p1 = (await erp(db, P.HR1, 'SELECT employee_id FROM public.fn_portal_conturi_lista(NULL, 2)', [])).rows
    const p2 = (await erp(db, P.HR1, 'SELECT employee_id FROM public.fn_portal_conturi_lista($1, 2)', [p1[1].employee_id])).rows
    t(p1.length === 2 && p2[0].employee_id > p1[1].employee_id, 'paginarea keyset')
    t((await erp(db, P.HR1, 'SELECT * FROM public.fn_portal_conturi_lista(NULL, 500)', []))?.err === 'PT400', 'limita peste 200 -> PT400')
    t((await erp(db, P.X, 'SELECT * FROM public.fn_portal_conturi_lista(NULL, 10)', []))?.err === '42501', 'lista fara drept HR -> 42501')
    // reset: PIN sters, dispozitive / coduri / sesiuni revocate
    const i = await intra(db, 160, 'HR TINTA')
    t((rez(await erp(db, P.HR1, 'SELECT public.fn_portal_acces_reseteaza(160, $1) AS r', ['   '])))?.err === 'PT400', 'reset fara motiv -> PT400')
    t((rez(await erp(db, P.HR1, 'SELECT public.fn_portal_acces_reseteaza(160, $1) AS r', ['PIN uitat'])))?.ok === true, 'reset HR')
    t((await sold(db, P.H1, i.sid))?.err === '42501' && egal(await login(db, i.disp, i.cheie, 'HR TINTA', '583920'), REFUZ), 'dupa reset nimic nu mai intra')
    t((await val(db, 'SELECT pin_hash IS NULL FROM public.portal_conturi_login WHERE auth_user_id = $1', [P.H1])) === true, 'PIN sters')
    t((await val(db, `SELECT count(*)::int FROM public.portal_acces_jurnal WHERE actiune = 'hr_reseteaza' AND actor = $1 AND motiv = 'PIN uitat'`, [P.HR1])) === 1, 'jurnal HR cu motiv')
    return ab
  },
  // coada de propuneri (trigger pe employees) + reconcilierea + inchiderea propunerilor + dreptul de creare
  async coada(db) {
    const ab = [], t = (c, m) => { if (!c) ab.push(m) }
    await q(db, `INSERT INTO public.employees (id, name, active, telefon) VALUES (900, 'NOU UNU', true, '0722000900'), (901, 'NOU DOI', false, NULL)`)
    t((await val(db, `SELECT count(*)::int FROM public.portal_cont_coada WHERE employee_id = 900 AND stare = 'propus' AND sursa = 'angajat_nou'`)) === 1, 'angajat nou activ -> propunere')
    t((await val(db, 'SELECT count(*)::int FROM public.portal_cont_coada WHERE employee_id = 901')) === 0, 'angajat nou inactiv -> nimic')
    await q(db, 'UPDATE public.employees SET active = true WHERE id = 901')
    t((await val(db, `SELECT sursa FROM public.portal_cont_coada WHERE employee_id = 901`)) === 'reactivare', 'activ fals -> adevarat -> propunere (reactivare)')
    await q(db, 'UPDATE public.employees SET active = false WHERE id = 901'); await q(db, 'UPDATE public.employees SET active = true WHERE id = 901')
    t((await val(db, 'SELECT count(*)::int FROM public.portal_cont_coada WHERE employee_id = 901')) === 1, 'o singura propunere deschisa pe fisa')
    await q(db, 'UPDATE public.employees SET active = false WHERE id = 110'); await q(db, 'UPDATE public.employees SET active = true WHERE id = 110')
    t((await val(db, 'SELECT count(*)::int FROM public.portal_cont_coada WHERE employee_id = 110')) === 0, 'fisa cu cont teren (orice stare) -> fara propunere')
    await q(db, 'UPDATE public.employees SET active = false WHERE id = 300'); await q(db, 'UPDATE public.employees SET active = true WHERE id = 300')
    t((await val(db, 'SELECT count(*)::int FROM public.portal_cont_coada WHERE employee_id = 300')) === 0, 'fisa cu cont ERP -> fara propunere')
    // stergerea unei fise cu propunere / telefon confirmat nu e blocata de portal (date derivate, ON DELETE CASCADE)
    await q(db, `INSERT INTO public.employees (id, name, active, telefon) VALUES (903, 'GRESIT CREAT', true, '0722000903')`)
    await telConfirma(db, 903, '0722000903')
    let sters = true
    try { await q(db, 'DELETE FROM public.employees WHERE id = 903') } catch { sters = false }
    t(sters && (await val(db, `SELECT (SELECT count(*) FROM public.portal_cont_coada WHERE employee_id = 903) + (SELECT count(*) FROM public.portal_telefon_confirmat WHERE employee_id = 903) AS n`)) === 0,
      'stergerea fisei (propunere + telefon confirmat) nu e blocata')
    // esecul inscrierii nu blocheaza scrierea HR: alerta owner + reconcilierea il vede
    await q(db, 'ALTER TABLE public.portal_cont_coada ADD CONSTRAINT proba_esec CHECK (employee_id < 0) NOT VALID')
    let scris = true
    try { await q(db, `INSERT INTO public.employees (id, name, active) VALUES (902, 'NOU TREI', true)`) } catch { scris = false }
    await q(db, 'ALTER TABLE public.portal_cont_coada DROP CONSTRAINT proba_esec')
    t(scris && (await val(db, 'SELECT count(*)::int FROM public.employees WHERE id = 902')) === 1, 'esecul propunerii nu blocheaza scrierea fisei')
    t((await val(db, `SELECT count(*)::int FROM public.notifications WHERE type = 'portal_cont_propunere_esuata' AND profile_id = $1`, [P.OWN])) === 1, 'owner-ul e alertat')
    const rc = await val(db, 'SELECT public.fn_portal_cont_reconciliere() AS r')
    t(rc?.propuneri_lipsa === 1 && rc?.alerte === 1, 'reconcilierea vede propunerea pierduta si alerteaza: ' + JSON.stringify(rc))
    t((await val(db, 'SELECT public.fn_portal_cont_reconciliere() AS r'))?.alerte === 0, 'alerta identica nu se repeta in 24 h')
    t((await val(db, 'SELECT count(*)::int FROM public.portal_cont_coada WHERE employee_id = 902')) === 0, 'reconcilierea NU inscrie (doar alerteaza)')
    // reactivarea unei fise existente la instalare (fara intentie initiala), cu propunerea esuata: reconcilierea o vede (Jakarinos r1 P2-6)
    await q(db, 'UPDATE public.employees SET active = false WHERE id = 200')
    await q(db, 'ALTER TABLE public.portal_cont_coada ADD CONSTRAINT proba_esec CHECK (employee_id < 0) NOT VALID')
    await q(db, 'UPDATE public.employees SET active = true WHERE id = 200')
    await q(db, 'ALTER TABLE public.portal_cont_coada DROP CONSTRAINT proba_esec')
    t((await val(db, 'SELECT public.fn_portal_cont_reconciliere() AS r'))?.propuneri_lipsa === 2, 'reactivare cu propunere pierduta -> numarata')
    // inchiderea propunerii: CAS, rezolvat doar cu cont, respins cu motiv
    const pid = await val(db, 'SELECT id FROM public.portal_cont_coada WHERE employee_id = 900')
    t((await erp(db, P.HR1, 'SELECT public.fn_portal_propunere_inchide($1, $2, NULL, 1) AS r', [pid, 'rezolvat']))?.err === 'PT409', 'rezolvat fara cont -> PT409')
    t((await erp(db, P.HR1, 'SELECT public.fn_portal_propunere_inchide($1, $2, NULL, 1) AS r', [pid, 'respins']))?.err === 'PT400', 'respins fara motiv -> PT400')
    t((await erp(db, P.X, 'SELECT public.fn_portal_propunere_inchide($1, $2, $3, 1) AS r', [pid, 'respins', 'colaborator']))?.err === '42501', 'fara drept HR -> 42501')
    t((rez(await erp(db, P.HR1, 'SELECT public.fn_portal_propunere_inchide($1, $2, $3, 1) AS r', [pid, 'respins', 'colaborator extern'])))?.versiune === 2, 'respins cu motiv')
    t((await erp(db, P.HR1, 'SELECT public.fn_portal_propunere_inchide($1, $2, $3, 1) AS r', [pid, 'respins', 'din nou']))?.err === 'PT409', 'versiunea veche -> PT409')
    // o propunere istorica (respinsa) nu ascunde o intentie noua pierduta
    await q(db, 'UPDATE public.employees SET active = false WHERE id = 900')
    await q(db, 'ALTER TABLE public.portal_cont_coada ADD CONSTRAINT proba_esec CHECK (employee_id < 0) NOT VALID')
    await q(db, 'UPDATE public.employees SET active = true WHERE id = 900')
    await q(db, 'ALTER TABLE public.portal_cont_coada DROP CONSTRAINT proba_esec')
    t((await val(db, 'SELECT public.fn_portal_cont_reconciliere() AS r'))?.propuneri_lipsa === 3, 'propunerea veche respinsa nu ascunde reactivarea noua')
    // o propunere creata normal si respinsa de HR nu e "lipsa" (creat_la = ceasul real, dupa starea fisei din acelasi trigger)
    // tranzactia porneste INAINTEA trigger-ului (now() < ceasul din trigger): creat_la trebuie sa fie ceasul real, nu inceputul tranzactiei
    await db.exec("RESET ROLE; BEGIN; SELECT pg_sleep(0.05); INSERT INTO public.employees (id, name, active) VALUES (906, 'NOU RESPINS', true); COMMIT;")
    const p906 = await val(db, 'SELECT id FROM public.portal_cont_coada WHERE employee_id = 906')
    await erp(db, P.HR1, 'SELECT public.fn_portal_propunere_inchide($1, $2, $3, 1) AS r', [p906, 'respins', 'colaborator'])
    t((await val(db, 'SELECT public.fn_portal_cont_reconciliere() AS r'))?.propuneri_lipsa === 3, 'propunere normala respinsa -> nu e lipsa')
    // AMBELE scrieri ale trigger-ului pierdute (starea fisei SI propunerea): fisa noua (fara rand) si reactivarea (randul spune "inactiv")
    await q(db, 'UPDATE public.employees SET active = false WHERE id = 201')
    await q(db, 'ALTER TABLE public.portal_cont_coada ADD CONSTRAINT proba_esec CHECK (employee_id < 0) NOT VALID')
    await q(db, 'ALTER TABLE public.portal_cont_intentii ADD CONSTRAINT proba_esec2 CHECK (employee_id < 0) NOT VALID')
    let ambele = true
    try {
      await q(db, `INSERT INTO public.employees (id, name, active) VALUES (904, 'NOU PIERDUT', true)`)
      await q(db, 'UPDATE public.employees SET active = true WHERE id = 201')
    } catch { ambele = false }
    await q(db, 'ALTER TABLE public.portal_cont_coada DROP CONSTRAINT proba_esec')
    await q(db, 'ALTER TABLE public.portal_cont_intentii DROP CONSTRAINT proba_esec2')
    t(ambele && (await val(db, 'SELECT count(*)::int FROM public.portal_cont_intentii WHERE employee_id = 904')) === 0, 'ambele scrieri pierdute, scrierea HR reusita')
    t((await val(db, 'SELECT public.fn_portal_cont_reconciliere() AS r'))?.propuneri_lipsa === 5, 'reconcilierea vede si activarile cu AMBELE scrieri pierdute')
    // DOAR starea pierduta, propunerea reusita (Jakarinos r3 P2): fisa noua (fara rand) si reactivare (rand "inactiv"); acoperite de propunere,
    // inainte si dupa respingere; starea inconsistenta raportata separat, fara alerta
    await q(db, `INSERT INTO public.employees (id, name, active) VALUES (908, 'NOU REACTIV', true)`)
    await q(db, 'UPDATE public.employees SET active = false WHERE id = 908')
    await q(db, `UPDATE public.portal_cont_coada SET stare = 'respins', inchis_la = clock_timestamp(), inchis_de = $1, motiv = 'proba' WHERE employee_id = 908`, [P.HR1])
    await q(db, 'ALTER TABLE public.portal_cont_intentii ADD CONSTRAINT proba_esec2 CHECK (employee_id < 0) NOT VALID')
    await q(db, `INSERT INTO public.employees (id, name, active) VALUES (907, 'NOU FARA STARE', true)`)
    await q(db, 'UPDATE public.employees SET active = true WHERE id = 908')
    await q(db, 'ALTER TABLE public.portal_cont_intentii DROP CONSTRAINT proba_esec2')
    t((await val(db, `SELECT count(*)::int FROM public.portal_cont_coada WHERE employee_id IN (907, 908) AND stare = 'propus'`)) === 2
      && (await val(db, 'SELECT count(*)::int FROM public.portal_cont_intentii WHERE employee_id = 907')) === 0, 'starea pierduta, propunerile scrise')
    let rc2 = await val(db, 'SELECT public.fn_portal_cont_reconciliere() AS r')
    t(rc2?.propuneri_lipsa === 5 && rc2?.stari_inconsistente === 4, 'propunerile reusite acopera ramurile fara stare / cu stare veche: ' + JSON.stringify(rc2))
    for (const e of [907, 908]) {
      const pid9 = await val(db, `SELECT id FROM public.portal_cont_coada WHERE employee_id = $1 AND stare = 'propus'`, [e])
      await erp(db, P.HR1, 'SELECT public.fn_portal_propunere_inchide($1, $2, $3, 1) AS r', [pid9, 'respins', 'colaborator'])
    }
    rc2 = await val(db, 'SELECT public.fn_portal_cont_reconciliere() AS r')
    t(rc2?.propuneri_lipsa === 5, 'si dupa respingerea lor (o respingere nu face activarea "lipsa"): ' + JSON.stringify(rc2))
    // creare: rezervarea prin fluxul existent (JWT HR), citita de edge doar de acelasi utilizator
    const pr = rez(await erp(db, P.HR1, 'SELECT public.fn_portal_cont_pregateste(901, $1) AS r', [randomUUID()]))
    t(pr?.stare === 'rezervat' && /@teren[.]gazpet[.]ro$/.test(pr.email || ''), 'fn_portal_cont_pregateste (neschimbata) rezerva: ' + JSON.stringify(pr))
    t((rez(await erp(db, P.HR1, 'SELECT public.fn_portal_cont_creare_drept($1) AS r', [pr.provisioning_id])))?.email === pr.email, 'creare_drept: acelasi HR -> rezervarea')
    t((await erp(db, P.OWN, 'SELECT public.fn_portal_cont_creare_drept($1) AS r', [pr.provisioning_id]))?.err === '42501', 'creare_drept: alt utilizator -> 42501')
    t((await erp(db, P.X, 'SELECT public.fn_portal_cont_creare_drept($1) AS r', [pr.provisioning_id]))?.err === '42501', 'creare_drept: fara drept -> 42501')
    t((await val(db, `SELECT count(*)::int FROM cron.job WHERE jobname = 'portal_cont_reconciliere' AND active IS FALSE`)) === 1, 'jobul de reconciliere e dezactivat')
    return ab
  }
}
async function toateVerif(db) {
  const ab = []
  for (const [k, f] of Object.entries(VERIF)) {
    try { for (const x of await f(db)) ab.push(`${k}: ${x}`) } catch (e) { ab.push(`${k}: EXCEPTIE ${e.message}`) }
  }
  return ab
}

// =================================================================================================================================
if (ruleaza('t0')) {
  console.log('t0 - validatorul runnerului si refuzurile migrarii')
  for (const f of [F_MIG, F_REV]) { const v = validator(join(ROOT, f)); ok(v.ok, `validator ${f}: ${v.out.split('\n').pop()}`) }
  ok(/^[\x09\x0a\x0d\x20-\x7e]*$/.test(MIG) && /^[\x09\x0a\x0d\x20-\x7e]*$/.test(REV), 'migrarea si revenirea sunt ASCII')
  {
    const db = await bazaF1a()
    await db.exec(DATE_BAZA)
    let e = null; try { await aplicaMig(db) } catch (x) { e = x }
    ok(/F1a \(20270305a\) nu e aplicata/.test(e?.message || '') || /obiectele de baza/.test(e?.message || ''), 'fara F1a -> refuz: ' + e?.message)
    await aplicaF1a(db)
    e = null; try { await aplicaMig(db, MIG, { marcaj: false }) } catch (x) { e = x }
    ok(/garda start invalida/.test(e?.message || ''), 'fara marcajul runnerului -> refuz')
    await db.exec(`RESET ROLE; SET SESSION AUTHORIZATION supabase_admin;
      CREATE OR REPLACE FUNCTION auth.jwt() RETURNS jsonb LANGUAGE sql STABLE AS $f$ SELECT '{}'::jsonb $f$; SET SESSION AUTHORIZATION postgres`)
    e = null; try { await aplicaMig(db) } catch (x) { e = x }
    ok(/auth.jwt\(\) nu e cea revizuita/.test(e?.message || ''), 'auth.jwt() schimbat -> refuz')
  }
  {
    const db = await bazaF1a(); await aplicaF1a(db); await db.exec(DATE_BAZA)
    await q(db, `CREATE OR REPLACE FUNCTION public.fn_portal_angajat_curent() RETURNS integer LANGUAGE plpgsql STABLE SECURITY DEFINER
      SET search_path = public, pg_temp AS $fn$ BEGIN RETURN 1; END $fn$`)
    let e = null; try { await aplicaMig(db) } catch (x) { e = x }
    ok(/nu e aplicata in forma revizuita/.test(e?.message || ''), 'punctul de identitate F1a schimbat -> refuz')
  }
  {
    const db = await bazaAplicata()
    ok(true, 'aplicarea pe baza F1a + date')
    let e = null; try { await aplicaMig(db) } catch (x) { e = x }
    ok(/exista deja/.test(e?.message || ''), 'a doua aplicare -> refuz')
  }
}

if (ruleaza('t1')) {
  console.log('t1 - drepturile, poarta, starea initiala')
  const db = await bazaF1a(); await aplicaF1a(db); await db.exec(DATE_BAZA)
  const inainte = await val(db, 'SELECT public.fn_portal_porti_lipsa_f1() AS g')
  await aplicaMig(db)
  ok(egal(await val(db, 'SELECT public.fn_portal_porti_lipsa_f1c() AS g'), inainte), 'poarta F1c dupa = poarta F1 dinainte')
  const f1dupa = await val(db, 'SELECT public.fn_portal_porti_lipsa_f1() AS g')
  ok(f1dupa.includes('f1 amprenta:public.fn_portal_angajat_curent()') && f1dupa.includes('functie:public.fn_portal_sesiune_porneste(text)'),
    'poarta F1 (neatinsa) vede exact schimbarile declarate (identitatea + functiile teren noi)')
  const tab = await q(db, `SELECT c.relname::text AS n, c.relrowsecurity AS rls,
      has_table_privilege('teren', c.oid, 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER') OR has_table_privilege('anon', c.oid, 'SELECT,INSERT,UPDATE,DELETE')
      OR has_table_privilege('authenticated', c.oid, 'SELECT,INSERT,UPDATE,DELETE') OR has_table_privilege('service_role', c.oid, 'SELECT,INSERT,UPDATE,DELETE') AS drept
    FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND c.relkind = 'r' AND c.relname LIKE 'portal\\_%' AND c.relname NOT IN
      ('portal_observatii', 'portal_observatii_jurnal', 'portal_destinatari', 'portal_provisioning', 'portal_public_baseline')`)
  ok(tab.length === 10 && tab.every(x => x.rls && !x.drept), `10 tabele F1c: RLS activ, zero drepturi client (${tab.filter(x => !x.rls || x.drept).map(x => x.n).join(',')})`)
  const ex = await q(db, `SELECT p.proname::text AS n, (SELECT array_agg(pg_get_userbyid(a.grantee)::text ORDER BY pg_get_userbyid(a.grantee)::text)
      FROM aclexplode(p.proacl) a WHERE a.privilege_type = 'EXECUTE') AS acl FROM pg_proc p
    WHERE p.pronamespace = 'public'::regnamespace AND p.proname IN ('fn_portal_login', 'fn_portal_sesiune_porneste', 'fn_portal_conturi_lista', 'fn_portal_pin_slab',
      'fn_portal_cont_reconciliere', 'fn_portal_cont_creare_drept')`)
  const acl = n => JSON.stringify(ex.find(x => x.n === n)?.acl)
  ok(acl('fn_portal_login') === '["postgres","service_role"]' && acl('fn_portal_sesiune_porneste') === '["postgres","teren"]'
    && acl('fn_portal_conturi_lista') === '["authenticated","postgres"]' && acl('fn_portal_pin_slab') === '["postgres"]'
    && acl('fn_portal_cont_reconciliere') === '["postgres"]' && acl('fn_portal_cont_creare_drept') === '["authenticated","postgres"]', 'EXECUTE exact pe fiecare clasa')
  ok((await val(db, `SELECT count(*)::int FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND has_function_privilege('teren', p.oid, 'EXECUTE')
      AND p.proname NOT IN ('fn_teren_eligibil', 'fn_portal_uid', 'fn_portal_concediu_sold', 'fn_portal_concediu_lista', 'fn_portal_concediu_depune',
        'fn_portal_concediu_anuleaza', 'fn_portal_observatie_depune', 'fn_portal_observatie_lista', 'fn_portal_sesiune_porneste', 'fn_portal_sesiune_inchide',
        'fn_portal_sesiune_stare')`)) === 0, 'teren executa in public doar E1 + F1a + cele 3 functii de sesiune')
  ok((await val(db, 'SELECT sms_activare FROM public.portal_setari')) === false, 'comutatorul SMS oprit la instalare')
  ok((await val(db, `SELECT count(*)::int FROM cron.job WHERE jobname = 'portal_cont_reconciliere' AND active IS FALSE`)) === 1, 'jobul creat dezactivat')
  ok((await val(db, 'SELECT count(*)::int FROM public.portal_cont_intentii')) === (await val(db, 'SELECT count(*)::int FROM public.employees'))
    && (await val(db, 'SELECT count(*)::int FROM public.portal_cont_intentii i, public.portal_setari s WHERE i.la <> s.instalat_la')) === 0, 'fotografia fiselor la instalare (fara backfill de propuneri)')
  let e = null; try { await q(db, `DELETE FROM public.portal_acces_jurnal`) } catch (x) { e = x }
  ok(/PORTAL_AUDIT_APPEND_ONLY/.test(e?.message || ''), 'jurnalul de acces e append-only')
  // amprentele constantelor = corpurile (generatorul)
  try { const o = execFileSync('node', [join(ROOT, 'scripts/portal/f1c_amprente.mjs'), '--verifica'], { encoding: 'utf8' }); ok(/^OK/.test(o.trim()), o.trim()) }
  catch (x) { ok(false, 'f1c_amprente --verifica: ' + String(x.stdout || x.message).trim()) }
}

if (ruleaza('t2')) {
  console.log('t2 - utilitare si paritatea predicatelor dublate')
  const db = await bazaAplicata()
  const nc = async s => val(db, 'SELECT public.fn_portal_nume_cheie($1) AS r', [s])
  ok(await nc('POPESCU ION') === 'ion popescu' && await nc('ion  Popescu') === 'ion popescu' && await nc('Ion-POPESCU') === 'ion popescu', 'numele: ordine / spatii / cratima')
  ok(await nc('ȘTEFĂNESCU ȚICĂ') === 'stefanescu tica' && await nc('ştefănescu ţică') === 'stefanescu tica', 'numele: diacritice (virgula si sedila)')
  ok(await nc('ION') === null && await nc('') === null && await nc('x'.repeat(201)) === null, 'numele: un singur cuvant / gol / prea lung -> NULL')
  const te = async s => val(db, 'SELECT public.fn_portal_telefon_e164($1) AS r', [s])
  ok(await te('0722 123 456') === '+40722123456' && await te('+40 (722) 123-456') === '+40722123456' && await te('0040722123456') === '+40722123456'
    && await te('40722123456') === '+40722123456', 'telefon: formele mobile RO')
  ok(await te('0244123456') === null && await te('072212345') === null && await te('+4407221234567') === null && await te(null) === null, 'telefon: fix / scurt / strain -> NULL')
  const ps = async (p, e = null) => val(db, 'SELECT public.fn_portal_pin_slab($1, $2) AS r', [p, e])
  const slabe = ['000000', '123456', '654321', '890123', '121212', '123123', '112233', '12345', '12345a', null]
  ok((await Promise.all(slabe.map(p => ps(p)))).every(x => x === true), 'PIN slab: aceeasi cifra / secvente / repetitii / forma')
  ok((await ps('583920')) === false && (await ps('120485', 150)) === true && (await ps('850412', 150)) === true && (await ps('041285', 150)) === true
    && (await ps('000150', 150)) === true && (await ps('120485', 110)) === false, 'PIN slab: data nasterii / CNP / telefon doar pe fisa lui')
  // paritatea eligibilitatii: fn_portal_cont_eligibil_server(uid) == fn_teren_eligibil(uid) apelata de contul insusi
  const cazuri = ['G0', 'G1', 'G2', 'G3', 'G4', 'G5', 'S1', 'HR1']
  for (const k of cazuri) {
    const s = await val(db, 'SELECT public.fn_portal_cont_eligibil_server($1) AS r', [P[k]])
    const c = (await teren(db, P[k], null, 'SELECT public.fn_teren_eligibil($1::uuid) AS r', [P[k]])).rows?.[0]?.r
    ok(s === c, `paritate eligibilitate ${k}: server ${s} = fn_teren_eligibil ${c}`)
  }
  ok((await val(db, 'SELECT public.fn_portal_cont_eligibil_server($1) AS r', [P.G0])) === true
    && (await val(db, 'SELECT public.fn_portal_cont_eligibil_server($1) AS r', [P.G3])) === false, 'eligibil: activ da, incetare azi nu (19a: din ziua incetarii)')
  // paritatea dreptului de creare: fn_portal_cont_creare_drept (pe rezervarea proprie) == fn_portal_cont_pregateste
  let n = 905
  for (const k of ['HR1', 'HR2', 'OWN', 'X', 'VIEW']) {
    await q(db, `INSERT INTO public.employees (id, name, active) VALUES ($1, 'PAR ITATE${n}', true)`, [n])
    const pr = await erp(db, P[k], 'SELECT public.fn_portal_cont_pregateste($1, $2) AS r', [n, randomUUID()])
    const poatePreg = !pr.err
    let poateCit = false
    if (poatePreg) poateCit = !(await erp(db, P[k], 'SELECT public.fn_portal_cont_creare_drept($1) AS r', [pr.rows[0].r.provisioning_id])).err
    else {
      // rezervarea o face owner-ul, apoi e mutata pe utilizator (cerut_de): ramane de probat doar predicatul de drept
      const po = rez(await erp(db, P.OWN, 'SELECT public.fn_portal_cont_pregateste($1, $2) AS r', [n, randomUUID()]))
      await q(db, 'UPDATE public.portal_provisioning SET cerut_de = $1 WHERE provisioning_id = $2', [P[k], po.provisioning_id])
      poateCit = !(await erp(db, P[k], 'SELECT public.fn_portal_cont_creare_drept($1) AS r', [po.provisioning_id])).err
    }
    ok(poatePreg === poateCit, `paritate drept creare ${k}: pregateste ${poatePreg} = creare_drept ${poateCit}`)
    n++
  }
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
    (SELECT array_agg(p.proname::text || ':' || md5(p.prosrc) ORDER BY p.proname) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace) AS f,
    (SELECT array_agg(c.relname::text ORDER BY c.relname) FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace) AS r,
    (SELECT array_agg(t.tgname::text ORDER BY t.tgname) FROM pg_trigger t WHERE t.tgrelid = 'public.employees'::regclass) AS t,
    (SELECT count(*) FROM cron.job) AS j, public.fn_portal_porti_lipsa_f1() AS g`))
  const db = await bazaF1a(); await aplicaF1a(db); await db.exec(DATE_BAZA)
  const a0 = await amprenta(db)
  await aplicaMig(db)
  await revino(db)
  ok(await amprenta(db) === a0, 'aplicare -> revenire = starea F1a identica (functii, relatii, trigger-e, cron, poarta F1)')
  await aplicaMig(db)
  ok(true, 'reaplicarea dupa revenire')
  await q(db, `INSERT INTO public.employees (id, name, active) VALUES (950, 'DUPA INSTALARE', true)`)
  let e = null; try { await revino(db) } catch (x) { e = x }
  ok(/exista date/.test(e?.message || '') && /propuneri=1/.test(e?.message || ''), 'revenirea cu date -> refuz: ' + e?.message)
  ok((await val(db, `SELECT count(*)::int FROM public.portal_cont_coada`)) === 1, 'refuzul nu a schimbat nimic')
  const db2 = await bazaAplicata()
  await q(db2, `UPDATE cron.job SET active = true WHERE jobname = 'portal_cont_reconciliere'`)
  e = null; try { await revino(db2) } catch (x) { e = x }
  ok(/job_pornit=1/.test(e?.message || ''), 'revenirea cu jobul pornit -> refuz')
  e = null; try { await revino(db2, REV, { marcaj: false }) } catch (x) { e = x }
  ok(/garda start invalida/.test(e?.message || ''), 'revenirea fara marcaj -> refuz')
}

if (ruleaza('t5')) {
  console.log('t5 - mutanti (prinsi de comportament SI de poarta / postconditie)')
  const M = [
    ['sesiune: fara verificarea sesiunii in identitate', 'OR public.fn_portal_sesiune_valida(v_uid) IS NOT TRUE THEN', 'THEN'],
    ['sesiune: expirarea ignorata', "AND s.expira_la > clock_timestamp());", ');'],
    ['sesiune: versiunea ignorata', 'AND c.sesiune_versiune = s.versiune\n', '\n'],
    ['sesiune: dispozitivul revocat ignorat', "JOIN public.portal_dispozitive d ON d.id = s.dispozitiv_id AND d.auth_user_id = s.auth_user_id AND d.stare = 'activ'",
      'JOIN public.portal_dispozitive d ON d.id = s.dispozitiv_id'],
    ['sesiune: tichetul refolosibil', 'AND s.auth_user_id = v_uid AND s.session_id IS NULL', 'AND s.auth_user_id = v_uid'],
    ['sesiune: tichetul pe versiune veche', "     AND s.versiune = (SELECT c.sesiune_versiune FROM public.portal_conturi_login c WHERE c.auth_user_id = v_uid)\n", ''],
    ['login: sesiunile vechi nu se revoca', "  UPDATE public.portal_sesiuni SET revocata_la = v_now, revocata_motiv = 'login_nou' WHERE auth_user_id = v_uid AND revocata_la IS NULL;\n", ''],
    ['login: PIN-ul nu se verifica', 'v_ok := (extensions.crypt(p_pin, v_c.pin_hash) = v_c.pin_hash);', 'v_ok := true;'],
    ['login: cheia nu se verifica', "v_ok := v_ok AND v_d.cheie_sha256 = sha256(convert_to(p_cheie, 'UTF8'))\n          AND", 'v_ok := v_ok AND'],
    ['login: numele nu se verifica', 'AND public.fn_portal_nume_cheie(p_nume) IS NOT DISTINCT FROM public.fn_portal_nume_cheie(v_nume);', ';'],
    ['login: blocarea ignorata', "  ELSIF v_c.pin_blocat_pana_la > v_now THEN v_motiv := 'blocat';\n", ''],
    ['login: pragul 5 -> 6', 'WHEN c.pin_esecuri + 1 >= 5 THEN 0', 'WHEN c.pin_esecuri + 1 >= 6 THEN 0'],
    ['login: revocarea 10 / 24 h lipsa', 'IF v_n >= 10 THEN', 'IF v_n >= 1000 THEN'],
    ['login: dispozitiv revocat acceptat', "  ELSIF v_d.stare IS DISTINCT FROM 'activ' OR v_d.auth_user_id IS DISTINCT FROM v_uid THEN v_motiv := 'dispozitiv_revocat';\n", ''],
    ['sursa: plafonul ignorat', 'AND j.la > clock_timestamp() - interval \'1 hour\') < 30;', 'AND j.la > clock_timestamp() - interval \'1 hour\') < 3000;'],
    ['login: neeligibil acceptat', "  ELSIF public.fn_portal_cont_eligibil_server(v_uid) IS NOT TRUE THEN v_motiv := 'cont_neeligibil';\n", ''],
    ['activare: codul expirat acceptat', '    IF r.expira_la > clock_timestamp()\n       AND r.cod_sha256', '    IF true\n       AND r.cod_sha256'],
    ['activare: dispozitive peste 2', 'IF v_n >= 2 THEN', 'IF v_n >= 3 THEN'],
    ['activare: blocarea contului (24 h) lipsa', "cod_blocat_pana_la = CASE WHEN c.cod_esecuri + 1 >= 5 THEN v_now + interval '24 hours' ELSE c.cod_blocat_pana_la END",
      'cod_blocat_pana_la = c.cod_blocat_pana_la'],
    ['activare: codul SMS fara telefon / nelegat de numar', "AND (r.tip <> 'sms' OR (r.telefon_e164 = v_tel\n", "AND (true OR (r.telefon_e164 = v_tel\n"],
    ['sms: codul nelegat de numarul catre care a plecat', "AND (r.tip <> 'sms' OR (r.telefon_e164 = v_tel\n", "AND (r.tip <> 'sms' OR (true\n"],
    ['activare: PIN slab acceptat dupa cod', '  IF public.fn_portal_pin_slab(p_pin, v_emp) THEN', '  IF false THEN'],
    ['activare: refuz neuniform', "    PERFORM public.fn_portal_jurnal('activare', 'necunoscut', NULL, NULL, NULL, NULL, p_sursa, NULL, NULL);\n    RETURN c_refuz;",
      "    PERFORM public.fn_portal_jurnal('activare', 'necunoscut', NULL, NULL, NULL, NULL, p_sursa, NULL, NULL);\n    RETURN '{\"ok\": false, \"necunoscut\": true}'::jsonb;"],
    ['sms: comutatorul ignorat', 'IF (SELECT s.sms_activare FROM public.portal_setari s WHERE s.id) IS NOT TRUE THEN', 'IF false THEN'],
    ['sms: confirmarea ignorata (emitere + consum)', 'RETURN EXISTS (SELECT 1 FROM public.portal_telefon_confirmat t WHERE t.employee_id = p_employee_id AND t.telefon_e164 = p_tel)\n     AND', 'RETURN true\n     AND'],
    ['telefon: confirmarea nu se anuleaza la schimbare', '    DELETE FROM public.portal_telefon_confirmat WHERE employee_id = NEW.id;\n', ''],
    ['sms: unicitatea numarului ignorata', '     AND NOT EXISTS (SELECT 1 FROM public.employees e2 WHERE e2.id <> p_employee_id AND e2.active IS TRUE\n                       AND public.fn_portal_telefon_e164(e2.telefon) = p_tel);', ';'],
    ['sms: limita 3 -> 4', 'IF v_n >= 3 THEN', 'IF v_n >= 4 THEN'],
    ['hr: propria fisa permisa', '  RETURN NOT EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = p_uid AND p.employee_id = p_employee_id);', '  RETURN true;'],
    ['hr: telefonul diferit confirmat', 'IF v_tel IS NULL OR v_tel IS DISTINCT FROM public.fn_portal_telefon_e164(v_fisa) THEN', 'IF v_tel IS NULL THEN'],
    ['coada: trigger fara EXCEPTION', '    EXCEPTION WHEN OTHERS THEN\n      v_err := coalesce(v_err, SQLSTATE);', '    EXCEPTION WHEN division_by_zero THEN\n      v_err := coalesce(v_err, SQLSTATE);'],
    ['structura: DEFAULT creat_la = inceputul tranzactiei', '  creat_la timestamptz NOT NULL DEFAULT clock_timestamp(),\n  inchis_la timestamptz,', '  creat_la timestamptz NOT NULL DEFAULT now(),\n  inchis_la timestamptz,'],
    ['coada: dezactivarea nu se inregistreaza', "  IF TG_OP = 'INSERT' OR OLD.active IS DISTINCT FROM NEW.active THEN", "  IF TG_OP = 'INSERT' OR NEW.active IS TRUE THEN"],
    ['coada: starea fisei nu se scrie', "      INSERT INTO public.portal_cont_intentii (employee_id, activ, la) VALUES (NEW.id, NEW.active IS TRUE, clock_timestamp())\n      ON CONFLICT (employee_id) DO UPDATE SET activ = EXCLUDED.activ, la = EXCLUDED.la;\n", '      NULL;\n'],
    ['coada: trigger cu WHEN (false)', 'ON public.employees\n  FOR EACH ROW EXECUTE FUNCTION public.fn_portal_cont_propune();', 'ON public.employees\n  FOR EACH ROW WHEN (false) EXECUTE FUNCTION public.fn_portal_cont_propune();'],
    ['reconciliere: propunerea istorica ascunde intentia', "AND (q.stare = 'propus' OR q.creat_la >= coalesce(i.la, (SELECT s.instalat_la FROM public.portal_setari s WHERE s.id)))))", 'AND true))'],
    ['reconciliere: fara acoperire cand randul de stare lipseste', 'q.creat_la >= coalesce(i.la, (SELECT s.instalat_la FROM public.portal_setari s WHERE s.id))', 'q.creat_la >= i.la'],
    ['sursa: o intrare pe fiecare candidat', "      PERFORM public.fn_portal_jurnal('activare', 'gresit_cont', v_uid, NULL, NULL, NULL, NULL, NULL, NULL);", "      PERFORM public.fn_portal_jurnal('activare', 'gresit_cont', v_uid, NULL, NULL, NULL, p_sursa, NULL, NULL);"],
    ['login: refuz de format fara bcrypt', "     OR public.fn_portal_nume_cheie(p_nume) IS NULL OR p_pin IS NULL OR p_pin !~ '^[0-9]{6}$' THEN\n    PERFORM public.fn_portal_bcrypt_fals(p_pin);\n", "     OR public.fn_portal_nume_cheie(p_nume) IS NULL OR p_pin IS NULL OR p_pin !~ '^[0-9]{6}$' THEN\n"],
    ['coada: propune si cu cont teren', '         AND NOT EXISTS (SELECT 1 FROM public.conturi_teren ct WHERE ct.employee_id = NEW.id) THEN', '         THEN'],
    ['coada: stergerea fisei blocata', 'employee_id integer NOT NULL REFERENCES public.employees(id) ON DELETE CASCADE,',
      'employee_id integer NOT NULL REFERENCES public.employees(id),'],
    ['reconciliere: inscrie propuneri', "    GET DIAGNOSTICS v_n = ROW_COUNT;\n  END IF;", "    GET DIAGNOSTICS v_n = ROW_COUNT;\n    INSERT INTO public.portal_cont_coada (employee_id, sursa) SELECT 902, 'angajat_nou' WHERE EXISTS (SELECT 1 FROM public.employees WHERE id = 902);\n  END IF;"],
    ['propunere: rezolvat fara cont', "  IF p_stare = 'rezolvat' AND NOT EXISTS (SELECT 1 FROM public.conturi_teren ct WHERE ct.employee_id = v_emp) THEN", "  IF false THEN"],
    ['creare_drept: alt utilizator', 'IF NOT FOUND OR r.cerut_de IS DISTINCT FROM v_uid THEN', 'IF NOT FOUND THEN'],
    ['drepturi: login executabil de authenticated', 'public.fn_portal_sms_cere(text, text, text), public.fn_portal_sms_rezultat(bigint, text)\n  TO service_role;',
      'public.fn_portal_sms_cere(text, text, text), public.fn_portal_sms_rezultat(bigint, text)\n  TO service_role, authenticated;'],
    ['tabel: drept de citire pentru authenticated', 'public.portal_cont_coada FROM PUBLIC, anon, authenticated, service_role, teren;',
      'public.portal_cont_coada FROM PUBLIC, anon, authenticated, service_role, teren;\nGRANT SELECT ON public.portal_dispozitive TO authenticated;'],
    ['job: pornit la instalare', '  PERFORM cron.alter_job(v_job, active := false);\n', '']
  ]
  const fara = t => t.slice(0, t.indexOf('-- --- 11. Postconditii'))
  // verificari statice pentru mutantii de drepturi / job (comportamentul lor nu apare in VERIF): parte din "comportament"
  const verifStatic = async db => {
    const ab = []
    if (await val(db, `SELECT has_function_privilege('authenticated', 'public.fn_portal_login(uuid, text, text, text, text)', 'EXECUTE') AS r`)) ab.push('authenticated executa login')
    if (await val(db, `SELECT has_table_privilege('authenticated', 'public.portal_dispozitive', 'SELECT') AS r`)) ab.push('authenticated citeste dispozitive')
    if ((await val(db, `SELECT count(*)::int FROM cron.job WHERE jobname = 'portal_cont_reconciliere' AND active`)) > 0) ab.push('jobul pornit')
    return ab
  }
  let prinse = 0
  for (const [nume, de, cu] of M) {
    if (arg('--mutanti') && !nume.includes(arg('--mutanti'))) continue   // subset la depanare; rularea completa = fara filtru
    if (MIG.split(de).length !== 2) { ok(false, `mutant "${nume}": textul cautat nu apare exact o data`); continue }
    const mut = MIG.split(de).join(cu)   // split / join: textul de inlocuire poate contine $ (replace l-ar interpreta)
    let compAb = []
    try {
      const db = await bazaF1a(); await aplicaF1a(db); await db.exec(DATE_BAZA); await aplicaMig(db, fara(mut))
      compAb = [...await verifStatic(db), ...await toateVerif(db)]
    } catch (e) { compAb = ['aplicarea fara postconditii a esuat: ' + e.message] }
    let poarta = false
    try { const db = await bazaF1a(); await aplicaF1a(db); await db.exec(DATE_BAZA); await aplicaMig(db, mut) } catch (e) { poarta = /20270306b/.test(e.message) }
    const prins = compAb.length > 0 && poarta
    if (prins) prinse++
    ok(prins, `mutant "${nume}": comportament ${compAb.length ? 'PRINS (' + compAb[0].slice(0, 90) + ')' : 'NEPRINS'}; poarta ${poarta ? 'PRINS' : 'NEPRINS'}`)
  }
  console.log(`  mutanti prinsi: ${prinse}/${M.length}`)
}

// Mutantii de CONCURENTA (se vad doar cu doua sesiuni): fixture-ul PG17 se poate scrie cu unul dintre ei (--mutant <nume>), fara postconditii;
// scripts/portal/test_f1c_concurenta_pg17.sh (F1C_MUTANT=<nume>) TREBUIE atunci sa pice pe scenariul lui.
const MC = {
  'sms: fara recitire dupa lock-uri': [["  IF NOT EXISTS (SELECT 1 FROM public.fn_portal_candidati(v_nume, v_tel, ARRAY[v_uid]) c) THEN", '  IF false THEN']],
  'activare: ceasul de dinaintea lock-urilor': [['    IF r.expira_la > clock_timestamp()\n       AND r.cod_sha256', '    IF r.expira_la > now()\n       AND r.cod_sha256'],
    ["   WHERE id = v_match.id AND stare = 'activ' AND expira_la > clock_timestamp();", "   WHERE id = v_match.id AND stare = 'activ' AND expira_la > now();"]]
}
if (process.argv.includes('--scrie-fixture')) {
  const f = arg('--scrie-fixture')
  let mig = MIG
  const nm = arg('--mutant')
  if (nm) {
    if (!MC[nm]) { console.log('mutant de concurenta necunoscut:', nm); process.exit(2) }
    for (const [de, cu] of MC[nm]) { if (mig.split(de).length !== 2) { console.log('mutant: text negasit', de); process.exit(2) } mig = mig.split(de).join(cu) }
    mig = mig.slice(0, mig.indexOf('-- --- 11. Postconditii'))
  }
  writeFileSync(f, fixturaPG(DATE_BAZA, mig))
  console.log('fixture PG17 scris in', f)
}
console.log(`\n${nrOk} OK, ${esec} NU`)
process.exit(esec ? 1 : 0)
