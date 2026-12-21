// Proba LOCALĂ a migrării 20270308a (HR: invitații de semnătură prin SMS) pe PGlite (Postgres în WASM, în memorie) — NU atinge nicio bază reală.
// Baza: schema falsă supabase/tests/20270308a_hr_semnaturi_invitatii_sms_schelet.sql + funcțiile REALE extrase verbatim din migrările care le-au creat
//   (SMS: 20261130a / 20261130b / 20261220a; semnături: 20270224a). Simplificările scheletului sunt declarate în antetul lui.
// Ce verifică (valorile așteptate scrise de mână, L25; conturile sunt rolul `authenticated` cu JWT fals, edge-ul = `service_role` fără JWT):
//   A. aplicarea ca runnerul (marcaj + plafon 5000/session + tabela temporară a amprentei globale) și refuzurile (fără marcaj, fără amprentă, reaplicare);
//   B. lista (drept HR: owner / date personale + hr editor; refuz pentru restul), stările calculate în BD;
//   C. crearea lotului (previzualizare fără scriere, excluderi, refuzuri: inactiv / gol / dublură / > 300 / deja în coadă / fără nivel SMS / fără drept HR);
//   D. emiterea tokenului (doar service_role; lot cu șablon în trimitere; mesaj rezervat acum; creator cu drept HR; telefon neschimbat; angajat activ;
//      o invitație pe mesaj; cel mult 5 active; tokenul NU e în BD, doar sha256; 7 zile);
//   E. scrierea directă a unei invitații 'sms' de către un client = refuz;
//   F. stările până la capăt (invitat → asteptare → aprobat; respins; expirat; sms_esuat; are_semnatura; fara);
//   G. revenirea (refuz cu invitații 'sms'; refuz cu funcție / ACL schimbate; apoi revenire → starea 20270224a → re-aplicare);
//   H. amprentele corpurilor din revenire = cele calculate aici (`--scrie-amprente` le scrie în fișierul de revenire);
//   I. MUTANȚI ai migrării: fiecare trebuie să pice (la aplicare sau la verificările de comportament);
//   J. dry-run-ul pentru clonă (supabase/tests/20270308a_hr_semnaturi_invitatii_sms_dryrun.sql), rulat întreg pe baza probei.
// Ce NU probează PGlite (o singură conexiune, PG 19 aici vs PG 17 în producție): concurența reală și triggerele reale ale modulului SMS — pe clonă.
// Rulare (din rădăcina repo-ului): node scripts/pglite/test_hr_semnaturi_invitatii_local.mjs [--pglite <dir cu node_modules/@electric-sql/pglite>] [--scrie-amprente]
import { readFileSync, writeFileSync } from 'node:fs'
import { createHash, randomBytes, randomUUID } from 'node:crypto'
import { dirname, resolve, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')
const arg = n => { const i = process.argv.indexOf(n); return i > 0 ? process.argv[i + 1] : null }
const PGL = arg('--pglite')
const { PGlite } = await import(PGL ? pathToFileURL(join(resolve(PGL), 'node_modules', '@electric-sql', 'pglite', 'dist', 'index.js')).href : '@electric-sql/pglite')
const SCRIE = process.argv.includes('--scrie-amprente')

const citeste = rel => readFileSync(join(ROOT, rel), 'utf8').replace(/\r/g, '')
const NUME = '20270308a_hr_semnaturi_invitatii_sms'
const MIG = citeste(`supabase/migrations/${NUME}.sql`)
const REV_CALE = `supabase/revenire/${NUME}_ROLLBACK.sql`
let REV = citeste(REV_CALE)
const SCHELET = citeste(`supabase/tests/${NUME}_schelet.sql`)
const DRY = citeste(`supabase/tests/${NUME}_dryrun.sql`)
const M30A = citeste('supabase/migrations/20261130a_sms_mvp.sql')
const M30B = citeste('supabase/migrations/20261130b_sms_acces_modul.sql')
const M20A = citeste('supabase/migrations/20261220a_sms_numere_serviciu.sql')
const M24A = citeste('supabase/migrations/20270224a_instruiri_semnaturi_bd.sql')

let esec = 0
const ok = (cond, msg) => { if (cond) console.log('  OK  ' + msg); else { esec++; console.log('  NU  ' + msg) } }

// funcția „CREATE FUNCTION <cap>…” cu corpul ei, din textul unei migrări (verbatim)
function functie(text, cap) {
  const i = text.indexOf(cap)
  if (i < 0) throw new Error('nu găsesc ' + cap)
  const a = /\bAS\s+(\$[A-Za-z_]*\$)/.exec(text.slice(i))
  const startCorp = i + a.index + a[0].length
  const sfarsit = text.indexOf(';', text.indexOf(a[1], startCorp) + a[1].length) + 1
  return text.slice(i, sfarsit).replace('CREATE OR REPLACE FUNCTION', 'CREATE FUNCTION')
}
const SQL_REALE = [
  functie(M30A, 'CREATE FUNCTION public.fn_sms_tel_normalizat('), functie(M30A, 'CREATE FUNCTION public.fn_sms_text_final('),
  functie(M30A, 'CREATE FUNCTION public.fn_sms_text_verifica('), functie(M30A, 'CREATE FUNCTION public.fn_sms_text_valid('),
  functie(M30B, 'CREATE FUNCTION public.fn_sms_nivel_cont('), functie(M30B, 'CREATE FUNCTION public.fn_sms_test_coada_max('),
  functie(M30B, 'CREATE FUNCTION public.fn_sms_test_coada('), functie(M30B, 'CREATE FUNCTION public.fn_sms_test_coada_lock('),
  functie(M30B, 'CREATE FUNCTION public.fn_sms_test_coada_cere('), functie(M30B, 'CREATE FUNCTION public.fn_sms_cere_nivel('),
  functie(M20A, 'CREATE FUNCTION public.fn_sms_lot_intern_creeaza('),
  functie(M24A, 'CREATE FUNCTION public.fn_instruiri_poate_semnatura('), functie(M24A, 'CREATE FUNCTION public.fn_instruiri_semnatura_confirma('),
  functie(M24A, 'CREATE FUNCTION public.fn_instruiri_semnatura_respinge('), functie(M24A, 'CREATE FUNCTION public.fn_instruiri_semnatura_depune('),
].join('\n\n') + `
REVOKE ALL ON FUNCTION public.fn_sms_lot_intern_creeaza(text, text[], integer[], boolean, integer[]) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.fn_sms_lot_intern_creeaza(text, text[], integer[], boolean, integer[]) TO authenticated;
REVOKE ALL ON FUNCTION public.fn_instruiri_poate_semnatura(integer), public.fn_instruiri_semnatura_depune(text, text, integer, integer, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fn_instruiri_semnatura_confirma(bigint), public.fn_instruiri_semnatura_respinge(bigint) TO authenticated;
-- triggerul de lot, redus la ce scrie la INSERT (vezi antetul scheletului)
CREATE FUNCTION public.fn_schelet_lot_ins() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $fn$
BEGIN
  NEW.creat_de := auth.uid(); NEW.creat_nivel := public.fn_sms_nivel_cont(auth.uid()); NEW.creat_la := now(); NEW.versiune := 1; NEW.stare := 'draft';
  RETURN NEW;
END $fn$;
CREATE TRIGGER schelet_lot_ins BEFORE INSERT ON public.sms_loturi FOR EACH ROW EXECUTE FUNCTION public.fn_schelet_lot_ins();
`

// ── conturi și date (fictive) ──
const U = { O: 'a0000000-0000-4000-8000-0000000000a1', H: 'a0000000-0000-4000-8000-0000000000a2', HN: 'a0000000-0000-4000-8000-0000000000a3',
  HV: 'a0000000-0000-4000-8000-0000000000a4', X: 'a0000000-0000-4000-8000-0000000000a5', N: 'a0000000-0000-4000-8000-0000000000a6' }
const DATE = `
INSERT INTO public.employees (id, name, department, active, telefon) VALUES
  (101, 'ALFA ION', 'Executie', true, '0700 000 101'), (102, 'BETA ANA', 'Executie', true, '0700000102'), (103, 'GAMA DAN', 'Executie', true, NULL),
  (104, 'DELTA VIO', 'Executie', false, '0700000104'), (105, 'EPSILON RAZ', 'Birou', true, '0700000105'), (106, 'ZETA MIA', 'Birou', true, '0700000106'),
  (107, 'ETA LIA', 'Executie', true, '0700000107'), (108, 'TETA NOR', 'Executie', true, '0700000108');
INSERT INTO auth.users (id) VALUES ('${U.O}'), ('${U.H}'), ('${U.HN}'), ('${U.HV}'), ('${U.X}'), ('${U.N}');
INSERT INTO public.profiles (id, is_owner, can_access_personal_data, role) VALUES
  ('${U.O}', true, false, 'admin'), ('${U.H}', false, true, 'hr'), ('${U.HN}', false, true, 'hr'), ('${U.HV}', false, true, 'hr'), ('${U.X}', false, false, 'admin'), ('${U.N}', false, false, 'teren');
INSERT INTO public.user_module_access (profile_id, module, access_level) VALUES
  ('${U.H}', 'hr', 'editor'), ('${U.H}', 'sms', 'editor'), ('${U.HN}', 'hr', 'admin'), ('${U.HV}', 'hr', 'viewer'), ('${U.HV}', 'sms', 'editor'),
  ('${U.X}', 'hr', 'admin'), ('${U.X}', 'sms', 'editor');
INSERT INTO public.sms_optout (telefon) VALUES ('+40700000105');
INSERT INTO public.hr_semnaturi_electronice (employee_id, fisier_path, activ) VALUES (106, '106/2026-01-01_aaaaaaaa.png', true);
`

// ── aplicarea ca runnerul: plafon pe sesiune, marcajele legate de txid, tabela temporară a amprentei globale (ON COMMIT DROP) ──
async function aplica(db, sql, nume, { plafon = 5000, marcaj = true, amprenta = true } = {}) {
  await db.exec(`SET transaction_timeout = ${plafon}`)
  await db.exec('BEGIN')
  try {
    if (marcaj) await db.query(`SELECT set_config('gazpet.livrare_migrare', $1 || ':' || txid_current(), true), set_config('gazpet.plafon_tranzactie', $2 || ':' || txid_current(), true)`, [nume, String(plafon)])
    if (amprenta) await db.exec(`CREATE TEMP TABLE ag_ina_${randomBytes(8).toString('hex')} (x int) ON COMMIT DROP`)
    await db.exec(sql)
    await db.exec('COMMIT')
  } catch (e) { await db.exec('ROLLBACK'); throw e } finally { await db.exec('RESET transaction_timeout') }
}
// un apel ca rol (authenticated cu JWT / service_role fără JWT / postgres), în tranzacția lui
async function ca(db, rol, uid, sql, params = []) {
  await db.exec('BEGIN')
  try {
    await db.query(`SELECT set_config('request.jwt.claim.sub', $1, true)`, [uid || ''])
    if (rol) await db.exec(`SET LOCAL ROLE ${rol}`)
    const r = await db.query(sql, params)
    await db.exec('COMMIT')
    return r.rows
  } catch (e) { await db.exec('ROLLBACK'); throw e }
}
async function cod(p) { try { await p; return 'ok' } catch (e) { return e.code || ('?' + e.message) } }
const sha = t => createHash('sha256').update(t, 'utf8').digest('hex')
const lista = async (db, uid = U.H) => {
  const r = (await ca(db, 'authenticated', uid, 'SELECT public.fn_hr_semnaturi_invitatii_lista() AS j'))[0].j
  return { ...r, dupa: Object.fromEntries(r.randuri.map(x => [x.id, x])) }
}
// crearea cere cheia intenției (r2, L04): o cheie nouă la fiecare apel, dacă nu se dă una (reîncercarea o refolosește explicit)
const lot = async (db, uid, ids, preview, cheie = preview ? null : randomUUID()) =>
  (await ca(db, 'authenticated', uid, 'SELECT public.fn_hr_semnatura_sms_lot_creeaza($1::integer[], $2, $3::uuid) AS j', [`{${ids.join(',')}}`, preview, cheie]))[0].j
const emite = async (db, mesaj, rol = 'service_role') => (await ca(db, rol, null, 'SELECT public.fn_hr_semnatura_sms_emite($1::uuid) AS j', [mesaj]))[0].j
const mesajDe = async (db, lotId, emp) => (await db.query(`SELECT id FROM public.sms_mesaje WHERE lot_id = $1 AND destinatar_id = $2`, [lotId, String(emp)])).rows[0]?.id
// rezervarea simulată (ce face fn_sms_rezerva înaintea edge-ului): lot în trimitere, mesajele necunoscut + furnizor + rezervat acum
const rezerva = async (db, lotId, minute = 0) => db.exec(`UPDATE public.sms_loturi SET stare = 'in_trimitere', aprobat_de = creat_de, aprobat_la = now() WHERE id = '${lotId}';
  UPDATE public.sms_mesaje SET stare = 'necunoscut', furnizor = 'simulator', rezervat_la = now() - interval '${minute} minutes' WHERE lot_id = '${lotId}' AND stare = 'in_coada';`)

async function bazaNoua() {
  const db = new PGlite()
  await db.exec(SCHELET)
  await db.exec(SQL_REALE)
  await db.exec(DATE)
  return db
}

// ── B–F: comportamentul (folosit și pentru mutanți: întoarce numărul de abateri) ──
async function comportament(db, raport = true) {
  const inainte = esec
  const v = (c, m) => (raport ? ok(c, m) : (c ? null : esec++))
  // B. lista + dreptul
  const L0 = await lista(db)
  v(L0.total === 7 && L0.randuri.length === 7 && !L0.dupa[104], 'B lista: 7 angajați activi (inactivul lipsește), total = rânduri')
  v(L0.dupa[103].mobil === false && L0.dupa[105].optout === true && L0.dupa[101].telefon_mascat === '07** *** 101', 'B lista: fără mobil / opt-out / telefon mascat')
  v(L0.dupa[106].stare === 'are_semnatura' && L0.dupa[101].stare === 'fara' && L0.dupa[103].stare === 'fara', 'B lista: are_semnatura / fara')
  v((await lista(db, U.O)).total === 7 && (await lista(db, U.HN)).total === 7, 'B lista: owner și HR fără SMS văd lista')
  for (const [k, u] of [['HV (hr viewer)', U.HV], ['X (fără date personale)', U.X], ['N (fără drept)', U.N], ['fără JWT', null]])
    v(await cod(ca(db, 'authenticated', u, 'SELECT public.fn_hr_semnaturi_invitatii_lista()')) === '42501', `B lista refuzată: ${k}`)
  v(await cod(ca(db, 'anon', null, 'SELECT public.fn_hr_semnaturi_invitatii_lista()')) === '42501', 'B lista: anon n-are EXECUTE')
  // C. lotul
  const P = await lot(db, U.H, [101, 102, 103, 105], true)
  const nLot0 = (await db.query('SELECT count(*)::int AS n FROM public.sms_loturi')).rows[0].n
  v(P.preview === true && P.lot_id === null && P.nr_destinatari === 2 && P.excluse_fara_mobil === 1 && P.excluse_optout === 1 && P.alesi === 4 && nLot0 === 0,
    'C previzualizare: 2 destinatari, 1 fără mobil, 1 opt-out, nimic scris')
  v(P.text_final === 'Gazpet: inregistreaza-ti semnatura in ERP (1 minut): <link> Link personal, 7 zile', 'C previzualizare: textul lotului = șablonul')
  v(await cod(lot(db, U.HN, [101], true)) === '42501', 'C refuz: HR fără nivel SMS (al modulului SMS)')
  v(await cod(lot(db, U.X, [101], true)) === '42501', 'C refuz: SMS fără drept HR')
  v(await cod(lot(db, U.HV, [101], true)) === '42501', 'C refuz: hr viewer')
  for (const [k, ids] of [['inactiv', [101, 104]], ['inexistent', [101, 999]], ['gol', []], ['dublură', [101, 101]], ['> 300', Array.from({ length: 301 }, (_, i) => 1000 + i)]])
    v(await cod(lot(db, U.H, ids, true)) === '22023', `C refuz: ${k}`)
  v(await cod(ca(db, 'authenticated', U.H, `SELECT public.fn_hr_semnatura_sms_lot_creeaza('{101,NULL}'::integer[], true)`)) === '22023', 'C refuz: gol în listă (NULL)')
  v(await cod(lot(db, U.H, [101], false, null)) === '22023', 'C refuz: creare fără cheia intenției')
  const C1 = await lot(db, U.H, [101, 102], false)
  const lot1 = (await db.query(`SELECT * FROM public.sms_loturi WHERE id = $1`, [C1.lot_id])).rows[0]
  const ms1 = (await db.query(`SELECT destinatar_id, telefon, stare FROM public.sms_mesaje WHERE lot_id = $1 ORDER BY destinatar_id`, [C1.lot_id])).rows
  v(lot1 && lot1.stare === 'draft' && lot1.creat_de === U.H && lot1.categorie === 'intern' && lot1.text === P.text_final, 'C creare: lot draft, intern, creat de HR, textul-șablon')
  v(ms1.length === 2 && ms1[0].destinatar_id === '101' && ms1[0].telefon === '+40700000101' && ms1.every(m => m.stare === 'in_coada'), 'C creare: 2 mesaje în coadă, telefon normalizat')
  v((await lista(db)).dupa[101].stare === 'sms_in_coada', 'C lista: sms_in_coada după creare')
  v(await cod(lot(db, U.H, [102, 107], false)) === '22023', 'C refuz: un ales are deja invitația în coada unui lot neanulat')
  // D. emiterea
  const m101 = await mesajDe(db, C1.lot_id, 101), m102 = await mesajDe(db, C1.lot_id, 102)
  v(await cod(emite(db, m101)) === '42501', 'D refuz: lotul e încă draft (nu e în trimitere)')
  await rezerva(db, C1.lot_id)
  v(await cod(ca(db, 'authenticated', U.H, 'SELECT public.fn_hr_semnatura_sms_emite($1::uuid)', [m101])) === '42501', 'D refuz: clientul (authenticated) n-are EXECUTE')
  v(await cod(emite(db, null)) === '22023' && await cod(emite(db, '00000000-0000-4000-8000-000000000000')) === 'P0002', 'D refuz: mesaj lipsă / necunoscut')
  const E1 = await emite(db, m101)
  const inv1 = (await db.query(`SELECT *, (expira_la - creat_la) = interval '7 days' AS sapte FROM public.instruiri_semnatura_invitatii WHERE sms_mesaj_id = $1`, [m101])).rows
  v(/^[0-9a-f]{64}$/.test(E1.token) && E1.employee_id === 101, 'D emitere: token hex64 pentru angajatul mesajului')
  v(inv1.length === 1 && inv1[0].canal === 'sms' && inv1[0].employee_id === 101 && inv1[0].creat_de === U.H && inv1[0].sapte === true && inv1[0].folosit_la === null,
    'D emitere: invitația sms, creată în numele HR-ului, 7 zile, nefolosită')
  v(inv1.length === 1 && inv1[0].token_hash === sha(E1.token), 'D emitere: în BD = sha256(token) (calculat independent în Node)')
  const inClar = (await db.query(`SELECT count(*)::int AS n FROM public.instruiri_semnatura_invitatii WHERE token_hash = $1`, [E1.token])).rows[0].n
  v(inClar === 0, 'D emitere: tokenul în clar nu e în BD')
  v(await cod(emite(db, m101)) === '23505', 'D refuz: a doua emitere pe același mesaj')
  await db.exec(`UPDATE public.employees SET telefon = '0700000199' WHERE id = 102`)
  v(await cod(emite(db, m102)) === '22023', 'D refuz: telefonul angajatului nu mai e cel din lot')
  await db.exec(`UPDATE public.employees SET telefon = '0700000102' WHERE id = 102; UPDATE public.sms_mesaje SET rezervat_la = now() - interval '20 minutes' WHERE id = '${m102}'`)
  v(await cod(emite(db, m102)) === '55000', 'D refuz: mesaj rezervat acum 20 de minute (nu mai e trimiterea curentă)')
  await db.exec(`UPDATE public.sms_mesaje SET rezervat_la = now(), furnizor_id = 'X1' WHERE id = '${m102}'`)
  v(await cod(emite(db, m102)) === '55000', 'D refuz: mesaj cu id de furnizor (deja trimis)')
  await db.exec(`UPDATE public.sms_mesaje SET furnizor_id = NULL WHERE id = '${m102}'`)
  const E2 = await emite(db, m102)
  v(/^[0-9a-f]{64}$/.test(E2.token) && E2.token !== E1.token, 'D emitere: al doilea angajat, token diferit')
  let L = await lista(db)
  // r2 (Jakarinos P2-1): link emis, rezultatul furnizorului încă nescris = „în lucru”, NU „link trimis”
  v(L.dupa[101].stare === 'sms_in_lucru' && L.dupa[101].invitatie?.canal === 'sms' && L.dupa[101].invitatii_active === 1, 'F lista: link emis, rezultat nescris → sms_in_lucru')
  v(await cod(lot(db, U.H, [101], true)) === '22023', 'C refuz: SMS în lucru (nu se retrimite peste el)')
  await db.exec(`UPDATE public.sms_mesaje SET stare = 'trimis', furnizor_id = 'F101', trimis_la = now() WHERE id = '${m101}'`)
  v((await lista(db)).dupa[101].stare === 'invitat', 'F lista: furnizorul a confirmat trimiterea → invitat')
  await db.exec(`UPDATE public.sms_mesaje SET stare = 'necunoscut', furnizor_id = NULL, trimis_la = NULL, rezervat_la = now() - interval '20 minutes' WHERE id = '${m101}'`)
  v((await lista(db)).dupa[101].stare === 'sms_necunoscut', 'F lista: link emis, rezultat necunoscut după fereastră → sms_necunoscut (nu „trimis”, nu „eșuat”)')
  v(await cod(lot(db, U.H, [101], false)) === '22023', 'C refuz: SMS neconfirmat (nu se retrimite până la lămurire / expirare)')
  await db.exec(`UPDATE public.sms_mesaje SET stare = 'trimis', furnizor_id = 'F101', trimis_la = now() WHERE id = '${m101}'`)
  await db.exec(`UPDATE public.sms_mesaje SET stare = 'esuat', cod_eroare = 'x' WHERE id = '${m102}'`)
  v((await lista(db)).dupa[102].stare === 'sms_esuat', 'F lista: SMS-ul invitației a eșuat → sms_esuat')
  // lot creat direct prin modulul SMS (fără drept HR), cu textul-șablon: tokenul NU se emite
  const CX = (await ca(db, 'authenticated', U.X, `SELECT public.fn_sms_lot_intern_creeaza(p_text => $1, p_angajati => '{107}'::integer[], p_doar_preview => false) AS j`, [P.text_final]))[0].j
  await rezerva(db, CX.lot_id)
  const mx107 = await mesajDe(db, CX.lot_id, 107)
  v(await cod(emite(db, mx107)) === '42501', 'D refuz: creatorul lotului n-are dreptul HR (lot creat direct în modulul SMS)')
  v((await lista(db)).dupa[107].stare === 'sms_in_lucru', 'F lista: mesaj rezervat acum, fără token încă → sms_in_lucru')
  await db.exec(`UPDATE public.sms_mesaje SET rezervat_la = now() - interval '20 minutes' WHERE id = '${mx107}'`)
  v((await lista(db)).dupa[107].stare === 'sms_esuat', 'F lista: după fereastră, fără token emis (niciun link plecat) → sms_esuat')
  // lot cu alt text (care conține marcajul): refuz
  const CT = (await ca(db, 'authenticated', U.H, `SELECT public.fn_sms_lot_intern_creeaza(p_text => 'Test <link>', p_angajati => '{108}'::integer[], p_doar_preview => false) AS j`))[0].j
  await rezerva(db, CT.lot_id)
  v(await cod(emite(db, await mesajDe(db, CT.lot_id, 108))) === '42501', 'D refuz: lot cu alt text decât șablonul')
  // inactiv la emitere
  const C7 = await lot(db, U.H, [107], false)
  await rezerva(db, C7.lot_id)
  const m107 = await mesajDe(db, C7.lot_id, 107)
  await db.exec(`UPDATE public.employees SET active = false WHERE id = 107`)
  v(await cod(emite(db, m107)) === '22023', 'D refuz: angajat devenit inactiv')
  await db.exec(`UPDATE public.employees SET active = true WHERE id = 107`)
  const E7 = await emite(db, m107)
  // plafonul de 5 invitații active
  for (let i = 0; i < 5; i++) await db.query(`INSERT INTO public.instruiri_semnatura_invitatii (employee_id, token_hash, canal, expira_la) VALUES (108, $1, 'telefon', now() + interval '1 day')`, [sha('t108-' + i)])
  const C8 = await lot(db, U.H, [108], false)
  await rezerva(db, C8.lot_id)
  const m108 = await mesajDe(db, C8.lot_id, 108)
  v(await cod(emite(db, m108)) === '23514', 'D refuz: deja 5 invitații active')
  await db.exec(`UPDATE public.sms_mesaje SET stare = 'esuat', cod_eroare = 'invitatie_refuzata' WHERE id = '${m108}'`)   // ce scrie edge-ul la refuz
  v((await lista(db)).dupa[108].stare === 'invitat', 'F lista: are invitații active (telefon) → invitat')
  // idempotența creării (r2, Jakarinos P2-2): aceeași cheie + aceeași listă = același lot; altă listă / alt cont pe cheie = refuz
  const K = randomUUID()
  const nLot = async () => (await db.query('SELECT count(*)::int AS n FROM public.sms_loturi')).rows[0].n
  const I1 = await lot(db, U.H, [106], false, K)
  const n1 = await nLot()
  const I2 = await lot(db, U.H, [106], false, K)
  v(I1.reluat === false && I2.reluat === true && I2.lot_id === I1.lot_id && await nLot() === n1, 'C idempotență: reîncercarea cu aceeași cheie întoarce lotul existent, nu altul')
  v(await cod(lot(db, U.H, [106, 108], false, K)) === '23505', 'C refuz: aceeași cheie, altă listă')
  v(await cod(lot(db, U.O, [106], false, K)) === '23505', 'C refuz: aceeași cheie, alt cont')
  v(await cod(lot(db, U.H, [106], false)) === '22023', 'C refuz: intenție NOUĂ pentru un om cu SMS deja în coadă')
  // r3 (Jakarinos r2 P2): un mesaj MAI NOU, anulat (lot creat direct în modulul SMS), NU ascunde mesajul A încă blocant — în toate cele 3 stări
  await db.exec(`INSERT INTO public.employees (id, name, department, active, telefon) VALUES (109, 'IOTA ION', 'Executie', true, '0700000109')`)
  const A = await lot(db, U.H, [109], false)
  const mA = await mesajDe(db, A.lot_id, 109)
  const B = (await ca(db, 'authenticated', U.X, `SELECT public.fn_sms_lot_intern_creeaza(p_text => $1, p_angajati => '{109}'::integer[], p_doar_preview => false) AS j`, [P.text_final]))[0].j
  await db.exec(`UPDATE public.sms_loturi SET stare = 'anulat' WHERE id = '${B.lot_id}'; UPDATE public.sms_mesaje SET stare = 'anulat' WHERE lot_id = '${B.lot_id}'`)
  const blocat = async (stare, eticheta) => {
    v((await lista(db)).dupa[109].stare === stare, `F lista: A ${eticheta} + B mai nou anulat → ${stare}`)
    v(await cod(lot(db, U.H, [109], false)) === '22023', `C refuz: A ${eticheta} (B mai nou anulat) → lot nou refuzat`)
  }
  await blocat('sms_in_coada', 'în coadă')
  await rezerva(db, A.lot_id)
  await blocat('sms_in_lucru', 'rezervat acum')
  await emite(db, mA)
  await db.exec(`UPDATE public.sms_mesaje SET rezervat_la = now() - interval '20 minutes' WHERE id = '${mA}'`)
  await blocat('sms_necunoscut', 'cu link emis, rezultat necunoscut')
  await db.exec(`UPDATE public.sms_mesaje SET stare = 'trimis', furnizor_id = 'F109', trimis_la = now() WHERE id = '${mA}'`)
  v((await lista(db)).dupa[109].stare === 'invitat', 'F lista: A confirmat de furnizor (B anulat) → invitat')
  // E. scrierea directă a unei invitații 'sms'
  v(await cod(ca(db, 'authenticated', U.O, `INSERT INTO public.instruiri_semnatura_invitatii (employee_id, token_hash, canal, creat_de, expira_la) VALUES (101, $1, 'sms', $2, now() + interval '1 day')`, [sha('direct'), U.O])) === '23514',
    'E refuz: INSERT direct cu canal sms (fără mesaj) pică pe CHECK')
  v(await cod(ca(db, 'authenticated', U.O, `INSERT INTO public.instruiri_semnatura_invitatii (employee_id, token_hash, canal, creat_de, expira_la, sms_mesaj_id) VALUES (101, $1, 'sms', $2, now() + interval '1 day', $3)`, [sha('direct2'), U.O, m101])) === '42501',
    'E refuz: clientul n-are drept pe sms_mesaj_id')
  v(await cod(ca(db, 'authenticated', U.O, `UPDATE public.instruiri_semnatura_invitatii SET expira_la = now() WHERE sms_mesaj_id = $1`, [m101])) === '42501', 'E refuz: UPDATE direct')
  // F. stările până la capăt
  const dep = async (tok, cale) => (await ca(db, 'service_role', null, 'SELECT public.fn_instruiri_semnatura_depune($1, $2, 5000, 600, 200) AS id', [sha(tok), cale]))[0].id
  const a101 = await dep(E1.token, '101/2026-12-21_abcdef12.png')
  L = await lista(db)
  v(L.dupa[101].stare === 'asteptare' && L.dupa[101].asteptare?.cale === '101/2026-12-21_abcdef12.png' && Number(L.dupa[101].asteptare?.id) === Number(a101), 'F lista: asteptare, cu calea pentru previzualizare')
  await ca(db, 'authenticated', U.H, 'SELECT public.fn_instruiri_semnatura_confirma($1)', [a101])
  L = await lista(db)
  v(L.dupa[101].stare === 'aprobat' && L.dupa[101].activa_din_link === true, 'F lista: aprobat de HR (semnătura activă vine din link)')
  const a107 = await dep(E7.token, '107/2026-12-21_abcdef13.png')
  await ca(db, 'authenticated', U.H, 'SELECT public.fn_instruiri_semnatura_respinge($1)', [a107])
  v((await lista(db)).dupa[107].stare === 'respins', 'F lista: respins')
  await db.query(`INSERT INTO public.instruiri_semnatura_invitatii (employee_id, token_hash, canal, creat_la, expira_la) VALUES (105, $1, 'telefon', now() - interval '8 days', now() - interval '1 day')`, [sha('exp105')])
  v((await lista(db)).dupa[105].stare === 'expirat', 'F lista: expirat')
  v(await cod(dep(E2.token, '102/2026-12-21_abcdef14.png')) === 'ok', 'F tokenul din SMS-ul eșuat rămâne valid (doar nu a plecat): depunerea merge cu el')
  return esec - inainte
}

// ── A. aplicarea + refuzurile ──
console.log('A. aplicarea migrării (ca runnerul) și refuzurile')
let db = await bazaNoua()
ok(/garda start/.test(await aplica(db, MIG, NUME, { marcaj: false }).then(() => 'aplicat', e => e.message)), 'A refuz: fără marcajul runnerului')
ok(/AMPRENTA_GLOBALA_LIPSA/.test(await aplica(db, MIG, NUME, { amprenta: false }).then(() => 'aplicat', e => e.message)), 'A refuz: fără amprenta globală')
ok(/PLAFON_TRANZACTIE/.test(await aplica(db, MIG, NUME, { plafon: 2000 }).then(() => 'aplicat', e => e.message)), 'A refuz: plafon greșit')
ok(await aplica(db, MIG, NUME).then(() => true, e => { console.log('    ' + e.message); return false }), 'A aplicare: trece (postcondițiile incluse)')
ok(/exista deja/.test(await aplica(db, MIG, NUME).then(() => 'aplicat', e => e.message)), 'A refuz: reaplicare')

console.log('B–F. comportament')
ok(await comportament(db) === 0, 'B–F fără abateri')

// ── H. amprentele corpurilor (aceleași constante în revenire) ──
console.log('H. amprentele corpurilor pentru revenire')
const FN = { SABLON: 'fn_hr_semnatura_sms_sablon', DREPT: 'fn_hr_semnatura_drept_cont', STARI: 'fn_hr_semnatura_stari', LISTA: 'fn_hr_semnaturi_invitatii_lista',
  LOT: 'fn_hr_semnatura_sms_lot_creeaza', EMITE: 'fn_hr_semnatura_sms_emite' }
const amp = {}
for (const [k, n] of Object.entries(FN)) amp[k] = (await db.query(`SELECT md5(replace(prosrc, chr(13), '')) AS m FROM pg_proc WHERE proname = $1`, [n])).rows[0].m
if (SCRIE) {
  let t = readFileSync(join(ROOT, REV_CALE), 'utf8')
  for (const [k, n] of Object.entries(FN)) t = t.replace(new RegExp(`\\('public\\.${n}\\(([^)]*)\\)', '[^']*'`), (_, a) => `('public.${n}(${a})', '${amp[k]}'`)
  writeFileSync(join(ROOT, REV_CALE), t)
  REV = citeste(REV_CALE)
  console.log('  scris în ' + REV_CALE)
}
for (const [k, n] of Object.entries(FN)) ok(REV.includes(`'${amp[k]}'`), `H ${n}: amprenta din revenire = ${amp[k]}`)

// ── G. revenirea ──
console.log('G. revenirea')
const revino = d => aplica(d, REV, NUME + '_ROLLBACK', { plafon: 2000, amprenta: false })
ok(/invitatii trimise prin SMS/.test(await revino(db).then(() => 'aplicat', e => e.message)), 'G refuz: există invitații sms')
await db.exec(`DELETE FROM public.instruiri_semnatura_asteptare WHERE invitatie_id IN (SELECT id FROM public.instruiri_semnatura_invitatii WHERE canal = 'sms');
  DELETE FROM public.instruiri_semnatura_invitatii WHERE canal = 'sms';`)
ok(/intentii de trimitere/.test(await revino(db).then(() => 'aplicat', e => e.message)), 'G refuz: există intenții (loturi create din ecran)')
await db.exec(`DELETE FROM public.hr_semnatura_sms_intentii`)
// r2 (Jakarinos P2-5): un lot cu șablonul încă procesabil (creat direct în modulul SMS, fără intenție) blochează revenirea
ok(/inca procesabile/.test(await revino(db).then(() => 'aplicat', e => e.message)), 'G refuz: loturi cu șablonul încă procesabile (ciornă / aprobat / în trimitere)')
await db.exec(`UPDATE public.sms_loturi SET stare = 'anulat' WHERE stare IN ('draft', 'aprobat', 'in_trimitere')`)
const corpSablon = functie(MIG, 'CREATE FUNCTION public.fn_hr_semnatura_sms_sablon(').replace('CREATE FUNCTION', 'CREATE OR REPLACE FUNCTION')
await db.exec(corpSablon.replace('Link personal, 7 zile', 'Link personal, 8 zile'))
ok(/difera de cea instalata/.test(await revino(db).then(() => 'aplicat', e => e.message)), 'G refuz: corp schimbat după aplicare')
await db.exec(corpSablon)
await db.exec(`GRANT EXECUTE ON FUNCTION public.fn_hr_semnatura_sms_emite(uuid) TO authenticated`)
ok(/difera de cea instalata/.test(await revino(db).then(() => 'aplicat', e => e.message)), 'G refuz: ACL schimbat după aplicare')
await db.exec(`REVOKE EXECUTE ON FUNCTION public.fn_hr_semnatura_sms_emite(uuid) FROM authenticated`)
ok(await revino(db).then(() => true, e => { console.log('    ' + e.message); return false }), 'G revenire: trece')
const dupaRev = (await db.query(`SELECT (SELECT count(*)::int FROM pg_proc WHERE proname ~ '^fn_hr_semnatur') AS f,
  (SELECT count(*)::int FROM pg_attribute WHERE attrelid = 'public.instruiri_semnatura_invitatii'::regclass AND attname = 'sms_mesaj_id' AND NOT attisdropped) AS c,
  (SELECT pg_get_constraintdef(oid) FROM pg_constraint WHERE conname = 'instruiri_sem_inv_canal_ck') AS ck,
  to_regclass('public.hr_semnatura_sms_intentii')::text AS t`)).rows[0]
ok(dupaRev.f === 0 && dupaRev.c === 0 && dupaRev.t === null && dupaRev.ck === `CHECK ((canal = ANY (ARRAY['telefon'::text, 'tableta'::text])))`, 'G revenire: starea 20270224a (fără funcții, fără coloană, CHECK vechi)')
ok(await cod(db.query(`INSERT INTO public.instruiri_semnatura_invitatii (employee_id, token_hash, canal, expira_la) VALUES (101, $1, 'sms', now() + interval '1 day')`, [sha('dupa-rev')])) === '23514', 'G revenire: canalul sms refuzat din nou')
ok(await aplica(db, MIG, NUME).then(() => true, e => { console.log('    ' + e.message); return false }), 'G re-aplicare după revenire: trece')
const dbR = await bazaNoua()
ok(/garda start|lipseste|does not exist/.test(await revino(dbR).then(() => 'aplicat', e => e.message)), 'G refuz: revenire pe o bază fără migrare')

// ── I. mutanți ──
console.log('I. mutanți (fiecare trebuie să pice)')
const MUTANTI = [
  ['M1 emiterea fără dreptul HR al creatorului', [`  IF NOT public.fn_hr_semnatura_drept_cont(l.creat_de) THEN\n    RAISE EXCEPTION 'creatorul lotului nu are dreptul HR pentru invitatii' USING ERRCODE = 'insufficient_privilege';\n  END IF;\n`, '']],
  ['M2 emiterea fără fereastra de rezervare', [`\n     OR m.rezervat_la < now() - interval '15 minutes'`, '']],
  ['M3 emiterea chemabilă de authenticated', ['GRANT EXECUTE ON FUNCTION public.fn_hr_semnatura_sms_emite(uuid) TO service_role;', 'GRANT EXECUTE ON FUNCTION public.fn_hr_semnatura_sms_emite(uuid) TO service_role, authenticated;']],
  ['M4 lista fără drept', [`DECLARE v_randuri jsonb;\nBEGIN\n  IF NOT public.fn_hr_semnatura_drept_cont(auth.uid()) THEN`, `DECLARE v_randuri jsonb;\nBEGIN\n  IF false THEN`]],
  ['M5 lotul fără verificarea stărilor ocupate', [`  IF v_ocupati > 0 THEN\n`, `  IF v_ocupati > 999 THEN\n`]],
  ['M6 dreptul HR fără modulul hr', [`AND a.module = 'hr' AND a.access_level IN ('editor', 'admin')`, `AND a.module = 'hr'`]],
  ['M7 emiterea fără verificarea telefonului', [`  IF v_tel IS DISTINCT FROM m.telefon THEN`, `  IF false THEN`]],
  ['M8 emiterea pe lot cu alt text', [`  IF l.text IS DISTINCT FROM public.fn_hr_semnatura_sms_sablon() OR l.categorie`, `  IF l.categorie`]],
  ['M9 CHECK-ul sms fără legătura cu mesajul', [`ALTER TABLE public.instruiri_semnatura_invitatii ADD CONSTRAINT instruiri_sem_inv_sms_ck CHECK ((canal = 'sms') = (sms_mesaj_id IS NOT NULL));`, `ALTER TABLE public.instruiri_semnatura_invitatii ADD CONSTRAINT instruiri_sem_inv_sms_ck CHECK (true);`]],
  ['M10 o invitație pe mesaj nu mai e unică', [`  IF EXISTS (SELECT 1 FROM public.instruiri_semnatura_invitatii i WHERE i.sms_mesaj_id = p_mesaj_id) THEN`, `  IF false THEN`],
    ['ALTER TABLE public.instruiri_semnatura_invitatii ADD CONSTRAINT instruiri_sem_inv_sms_uk UNIQUE (sms_mesaj_id);', 'CREATE INDEX instruiri_sem_inv_sms_ix ON public.instruiri_semnatura_invitatii (sms_mesaj_id);']],
  ['M11 starea: fără „SMS în coadă”', [`           WHEN r.bl_coada THEN 'sms_in_coada'\n`, '']],
  ['M17 blocarea doar pe ULTIMUL mesaj (forma r2)', [`           WHEN r.bl_coada THEN 'sms_in_coada'\n`, `           WHEN r.sm_stare = 'in_coada' AND r.sm_lot_stare IN ('draft', 'aprobat', 'in_trimitere') THEN 'sms_in_coada'\n`]],
  ['M12 „invitat” fără dovada furnizorului', [`\n                      AND (i4.canal <> 'sms' OR m4.stare IN ('trimis', 'livrat'))`, '']],
  ['M13 crearea fără căutarea cheii (reîncercare = lot nou)', [`    SELECT * INTO v_int FROM public.hr_semnatura_sms_intentii x WHERE x.cheie = p_cheie;\n    IF FOUND THEN`, `    SELECT * INTO v_int FROM public.hr_semnatura_sms_intentii x WHERE x.cheie = p_cheie;\n    IF false THEN`]],
  ['M14 „în lucru” fără fereastra de 15 minute', [` AND m6.rezervat_la >= now() - interval '15 minutes'\n`, `\n`]],
  ['M15 „necunoscut” tratat ca eșuat', [`           WHEN r.bl_necunoscut THEN 'sms_necunoscut'\n`, '']],
  ['M16 cheia refolosită pe altă listă', [`      IF v_int.creat_de IS DISTINCT FROM auth.uid() OR v_int.ids_hash IS DISTINCT FROM v_hash THEN`, `      IF v_int.creat_de IS DISTINCT FROM auth.uid() THEN`]],
]
for (const [nume, ...inloc] of MUTANTI) {
  let m = MIG
  let aplicat = true
  for (const [din, in_] of inloc) { if (!m.includes(din)) { ok(false, `${nume}: textul de înlocuit nu există`); aplicat = false; break } m = m.replace(din, in_) }
  if (!aplicat) continue
  const d = await bazaNoua()
  const r = await aplica(d, m, NUME).then(() => null, e => e.message)
  if (r) { ok(true, `${nume}: prins la aplicare (${r.slice(0, 70)})`); continue }
  // abaterile mutantului NU sunt eșecuri ale probei: numărătorul se reface după rulare, oricum s-ar termina
  const e0 = esec
  let abateri
  try { abateri = await comportament(d, false) } catch (e) { abateri = 'eroare: ' + e.message.slice(0, 60) }
  const prins = esec > e0 || typeof abateri === 'string'
  const detaliu = typeof abateri === 'string' ? abateri : `${esec - e0} abateri`
  esec = e0
  ok(prins, `${nume}: prins la comportament (${detaliu})`)
}

// ── J. dry-run-ul pentru clonă, rulat întreg aici ──
console.log('J. dry-run-ul pentru clonă (pe o bază nouă cu migrarea aplicată)')
const dbD = await bazaNoua()
await aplica(dbD, MIG, NUME)
const note = []
try { await dbD.exec(DRY, { onNotice: n => note.push(n.message) }) } catch (e) { note.push('EROARE ' + e.message) }
ok(note.includes('dryrun 20270308a: TOATE OK') && !note.some(n => /^EROARE/.test(n)), `J dry-run: ${note.slice(-1)[0] || 'fără mesaje'}`)
const ramas = (await dbD.query(`SELECT (SELECT count(*)::int FROM public.sms_loturi) + (SELECT count(*)::int FROM public.instruiri_semnatura_invitatii) AS n`)).rows[0].n
ok(ramas === 0, 'J dry-run: nimic rămas (ROLLBACK la final)')

console.log(esec === 0 ? '\nTOATE OK' : `\n${esec} ESECURI`)
process.exit(esec === 0 ? 0 : 1)
