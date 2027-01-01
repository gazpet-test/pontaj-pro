// Proba LOCALĂ a migrării 20270402a (Rest de decontat: jurnalul de șantier + oferta Doclib pe devize) pe PGlite — NU atinge nicio bază reală.
// Baza: scheletul 20270105a (rolurile Supabase, privilegiile implicite ALL, auth.uid() din claim, lanțul 20261209a VERBATIM, stub-urile porților)
// + migrarea 20270105a aplicată ca de runner (plafonul de 15 s, marcajele, tabelul ag_ina_* al pasului L15 „înainte”) + date SINTETICE.
// Conturile: owner; editor (modulul executie_rest_decontat, editor); viewer (același modul, viewer = doar citire); mp (MP-ul lucrării 1, fără
// modul); restrans (editor pe modul, dar restrâns la lucrarea 2); strain (fără modul).
// Secțiuni (--sectiune t0,t1,t2,t3,t4,t5,t6; implicit toate):
//   t0  aplicarea: refuzurile (fără marcaj, fără 20270105a, lanțul schimbat — FIECARE dependență din închiderea LANT: corp, EXECUTE, trigger-ele
//       porții), aplicarea, reaplicarea refuzată, blocurile comune cu revenirea, poarta 0e (scripts/control_0e.sql) fără rânduri ale modulului
//   t1  jurnalul: drepturile, confirmarea, idempotența, cheia cu alt conținut, același fișier, CAS, mai vechi, diferențele din trecut (și paritatea
//       cu diferenteTrecut din ecran), potrivirea slabă, citirea incompletă, zilele declarate, celulele invalide, scrierile directe (marcajul
//       static), sursele
//   t2  oferta Doclib: lotul pe un obiect (liniile prin RPC-ul bazei + devizele), idempotența, amprenta lotului, liniile fără deviz, acceptul cu
//       motiv, factorul, înlocuirea, sursele (devizele doar cât liniile lotului sunt în bază); egalitățile financiare pe server (paritate cu
//       reconciliereDeviz din ecran); NR / NCS / AA citite separat din note și acte (ofertă 10, NR −15, AA +5; articol nou; AA „listă completă”
//       = necunoscut); loturile în surse
//   t3  volumul: 5.000 de articole / 10.000 de celule într-un apel
//   t4  revenirea: refuz cu date / fără marcaj / cu o funcție schimbată; pe baza goală: catalogul identic cu cel dinainte; re-aplicarea
//   t5  MUTANȚI (fiecare TREBUIE prins de postcondiții sau de comportament)
//   t6  proba clonei (supabase/tests/20270402a_…_clona.sql) cu constrângerile producției + mutanți de drept pe care proba clonei trebuie să-i pice
// Rulare (din rădăcina repo-ului): node supabase/tests/pglite/20270402a_executie_jurnal_santier_local.mjs [--amprente]
//   PGLITE_DIR=<folder cu node_modules/@electric-sql/pglite> (implicit .tmp/pglite). --amprente tipărește constantele calculate.
import { readFileSync, existsSync } from 'node:fs'
import { dirname, resolve, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { randomUUID, randomBytes, createHash } from 'node:crypto'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', '..')
const arg = n => { const i = process.argv.indexOf(n); return i >= 0 ? process.argv[i + 1] : null }
const PGLITE_DIR = arg('--pglite') ? resolve(arg('--pglite')) : process.env.PGLITE_DIR ? resolve(process.env.PGLITE_DIR) : join(ROOT, '.tmp/pglite')
const { PGlite } = await import(pathToFileURL(join(PGLITE_DIR, 'node_modules/@electric-sql/pglite/dist/index.js')).href)
const { diferenteTrecut, zileJurnal, potrivireCod, reconciliereDeviz, modificariDinBaza, sursePentruComparatie, SCHEMA_JURNAL } =
  await import(pathToFileURL(join(ROOT, 'src/restDecontat/jurnalEcranLogica.js')).href)
const { comparaLaData, legaJurnalOferta } = await import(pathToFileURL(join(ROOT, 'src/restDecontat/jurnalOferta.js')).href)
const { randArticol } = await import(pathToFileURL(join(ROOT, 'src/restDecontat/comparatieExport.js')).href)
const citeste = rel => readFileSync(join(ROOT, rel), 'utf8').replace(/\r/g, '')
const A = '20270105a_executie_rest_decontat'
const NUME = '20270402a_executie_jurnal_santier', NUME_REV = NUME + '_ROLLBACK'
const MIG_A = citeste(`supabase/migrations/${A}.sql`), SCHELET = citeste(`supabase/tests/${A}_schelet.sql`)
const MIG = citeste(`supabase/migrations/${NUME}.sql`)
const REV = existsSync(join(ROOT, `supabase/revenire/${NUME_REV}.sql`)) ? citeste(`supabase/revenire/${NUME_REV}.sql`) : ''
const SECTIUNI = (arg('--sectiune') || 't0,t1,t2,t3,t4,t5,t6').split(',')
const ruleaza = s => SECTIUNI.includes(s)
const AMPRENTE = process.argv.includes('--amprente')

let esec = 0, nrOk = 0
let ultimaEroare = null // --depanare: la o verificare picată se afișează ultima eroare a unui apel
const ok = (cond, msg) => {
  if (cond) { nrOk++; console.log('  OK  ' + msg) } else {
    esec++; console.log('  NU  ' + msg)
    if (process.argv.includes('--depanare') && ultimaEroare) console.log('      ultima eroare: ' + JSON.stringify(ultimaEroare).slice(0, 400))
  }
}
const sha = s => createHash('sha256').update(s).digest('hex')

// runner-ul: 20270105a cere plafonul de 15 s pus înainte de BEGIN + marcajele + tabelul temporar ag_ina_* creat în aceeași tranzacție
async function caRunner(db, nume, text, { marcaj = true, plafon = false } = {}) {
  const jurnal = []
  const ina = plafon ? `CREATE TEMP TABLE ag_ina_${randomBytes(8).toString('hex')} (x int) ON COMMIT DROP;` : ''
  try {
    await db.exec('RESET ROLE')
    if (plafon) await db.exec('SET transaction_timeout = 15000')
    await db.exec(`BEGIN ISOLATION LEVEL READ COMMITTED; ${marcaj ? `SELECT set_config('gazpet.livrare_migrare', '${nume}:' || txid_current(), true);` : ''}
      ${plafon ? `SELECT set_config('gazpet.plafon_tranzactie', '15000:' || txid_current(), true);` : ''} ${ina}`)
    await db.exec(text, { onNotice: n => jurnal.push(n.message) })
    await db.exec('COMMIT')
  } catch (e) { try { await db.exec('ROLLBACK') } catch { /* deja anulată */ } e.jurnal = jurnal; throw e } finally { if (plafon) await db.exec('SET transaction_timeout = 0') }
  return jurnal
}
const aplicaMig = (db, text = MIG, o) => caRunner(db, NUME, text, o)
const revino = (db, text = REV, o) => caRunner(db, NUME_REV, text, o)
const eroare = async p => { try { await p; return null } catch (e) { return e.message } }
const q1 = async (db, sql, p) => { await db.exec('RESET ROLE'); return (await db.query(sql, p)).rows[0] }
const val = async (db, sql, p) => { const r = await q1(db, sql, p); return r ? Object.values(r)[0] : undefined }
async function caRol(db, rol, u, sql, params) {
  await db.exec(`RESET ROLE; BEGIN; ${rol ? `SET LOCAL ROLE ${rol};` : ''}`)
  if (u) await db.query(`SELECT set_config('request.jwt.claim.sub', $1, true)`, [u])
  try { const r = await db.query(sql, params); await db.exec('COMMIT'); ultimaEroare = null; return { rows: r.rows, n: r.affectedRows } }
  catch (e) {
    await db.exec('ROLLBACK')
    ultimaEroare = { err: e.code || 'X', msg: e.message, hint: e.hint, detail: e.detail }
    return { ...ultimaEroare }
  }
}
const rpc = async (db, u, expr, params, rol = 'authenticated') => {
  const x = await caRol(db, rol, u, `SELECT ${expr} AS r`, params)
  return x.err ? x : { r: x.rows[0].r }
}
const stare = (db, u, p) => rpc(db, u, 'public.fn_executie_jurnal_stare($1::bigint)', [p])
const surse = (db, u, p) => rpc(db, u, 'public.fn_executie_jurnal_surse($1::bigint)', [p])
const confirma = (db, u, p, cheie, activa, date, rol) => rpc(db, u, 'public.fn_executie_jurnal_confirma($1::bigint, $2::uuid, $3::bigint, $4::jsonb)',
  [p, cheie, activa, JSON.stringify(date)], rol)
const oferta = (db, u, p, lot, rol) => rpc(db, u, 'public.fn_executie_jurnal_oferta_confirma($1::bigint, $2::text, $3::jsonb, $4::jsonb, $5::boolean, $6::text)',
  [p, lot.amprenta, JSON.stringify(lot.linii), JSON.stringify(lot.devize), lot.inlocuieste ?? false, lot.motiv ?? null], rol)

const uid = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const U = { owner: uid(1), editor: uid(2), viewer: uid(3), mp: uid(4), restrans: uid(5), strain: uid(6) }
const DATE = `
INSERT INTO public.employees (id, name) VALUES (11, 'MP TEST'), (12, 'ALT TEST');
INSERT INTO public.profiles (id, name, is_owner, employee_id) VALUES
  ('${U.owner}', 'OWNER T', true, NULL), ('${U.editor}', 'EDITOR T', false, NULL), ('${U.viewer}', 'VIEWER T', false, NULL),
  ('${U.mp}', 'MP T', false, 11), ('${U.restrans}', 'RESTRANS T', false, 12), ('${U.strain}', 'STRAIN T', false, NULL);
INSERT INTO public.user_module_access (profile_id, module, access_level) VALUES
  ('${U.editor}', 'executie_rest_decontat', 'editor'), ('${U.viewer}', 'executie_rest_decontat', 'viewer'),
  ('${U.restrans}', 'executie_rest_decontat', 'editor'), ('${U.strain}', 'executie', 'editor');
INSERT INTO public.executie_proiecte (id, cod_intern, nume, mp_employee_id) VALUES (1, 'TEST-A', 'LUCRARE TEST A', 11), (2, 'TEST-B', 'LUCRARE TEST B', NULL);
INSERT INTO public.executie_acces_proiect (profile_id, proiect_id, nivel) VALUES ('${U.restrans}', 2, 'editor');`

// lanțul și corpurile: amprentele calculate din catalog (pentru --amprente și pentru textul migrării fără constante)
const LANT = ['fn_rest_decontat_drept(bigint, text)', 'fn_rest_decontat_confirma_baza(bigint, text, bigint, bigint, text, text, text, jsonb, boolean)',
  'fn_rest_decontat_baza_proiect(bigint)', 'fn_rest_decontat_obiect_confirmat(bigint, text)', 'fn_rest_decontat_cheie(text, text, text, text)']
const ETICHETE_LANT = ['AMPRENTA_DREPT', 'AMPRENTA_CONFIRMA_BAZA', 'AMPRENTA_BAZA_PROIECT', 'AMPRENTA_OBIECT_CONFIRMAT', 'AMPRENTA_CHEIE']
const md5fn = (db, s) => val(db, `SELECT md5(replace(p.prosrc, chr(13), '')) FROM pg_proc p WHERE p.oid = to_regprocedure($1)`, ['public.' + s])

// PGlite (PG17, un singur proces) are pg_backend_pid() = 0 și pg_locks fără pid: verificarea „tabelul ag_ina_* e ținut de ACEST proces” din
// garda lui 20270105a nu se poate îndeplini aici → DOAR în probă condiția pe pid e scoasă (20270105a e precondiție, nu obiectul testului;
// restul gărzii ei rămâne: plafonul, marcajele, tabelul creat în aceeași tranzacție)
const MIG_A_LOCAL = (() => {
  const din = '                    AND (SELECT count(*) FROM pg_locks l WHERE l.relation = c.oid AND l.pid = pg_backend_pid() AND l.granted) > 0) THEN'
  if (MIG_A.split(din).length !== 2) throw new Error('garda L15 din 20270105a s-a schimbat: proba trebuie actualizată')
  return MIG_A.split(din).join('                    ) THEN')
})()
// r3 (#1570): garda de acces pe proiect a lui 20261209a pe proiect_articole, ca în producție (lista citită de coordonatoare 02.01.2027):
// funcția VERBATIM din migrare (amprenta corpului = cea de pe producție) + trigger-ul pus de blocul $pol$ pentru clasa 'proiect'
// r4 (#1570): + legăturile graficului, ca în producție (brief r4, 02.01.2027): proiect_activitate_coduri.articol_id → proiect_articole ON DELETE
// CASCADE (ON UPDATE NO ACTION), cu garda de acces 'copil' (activitate, activitate_id) și predicatul părintelui, VERBATIM din 20261209a; tabelele
// părinților citite de predicat (SQL, validat la creare) = cioturi minime, ca în scheletul 20261209a
const GARDA_ACCES = (() => {
  const t = citeste('supabase/migrations/20261209a_executie_acces_proiect.sql')
  const felie = (inceput, sfarsit) => {
    const a = t.indexOf(inceput), b = t.indexOf(sfarsit, a)
    if (a < 0 || b < 0) throw new Error(inceput.slice(0, 60) + ' lipsește din 20261209a: proba trebuie actualizată')
    return t.slice(a, b + sfarsit.length)
  }
  return felie('CREATE FUNCTION public.fn_executie_acces_garda() RETURNS trigger', 'END $f$;') + `
REVOKE ALL ON FUNCTION public.fn_executie_acces_garda() FROM PUBLIC, anon, authenticated, service_role;
CREATE TRIGGER trg_executie_acces_garda BEFORE INSERT OR UPDATE OR DELETE ON public.proiect_articole FOR EACH ROW EXECUTE FUNCTION public.fn_executie_acces_garda('proiect_id');
CREATE TABLE public.executie_bonuri_consum (id bigserial PRIMARY KEY, proiect_id bigint NOT NULL REFERENCES public.executie_proiecte(id));
CREATE TABLE public.executie_pachete_lansare (id bigserial PRIMARY KEY, proiect_id bigint NOT NULL REFERENCES public.executie_proiecte(id));
CREATE TABLE public.executie_pachete_cumulat_final (id bigserial PRIMARY KEY, proiect_id bigint NOT NULL REFERENCES public.executie_proiecte(id));
CREATE TABLE public.rapoarte_zilnice (id bigserial PRIMARY KEY, site_id integer NOT NULL REFERENCES public.sites(id));
CREATE TABLE public.proiect_activitati (id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY, proiect_id bigint NOT NULL REFERENCES public.executie_proiecte(id),
  nume text NOT NULL, um text, activ boolean DEFAULT true, ordine integer DEFAULT 0);
CREATE TABLE public.proiect_activitate_coduri (id bigserial PRIMARY KEY, activitate_id integer NOT NULL REFERENCES public.proiect_activitati(id) ON DELETE CASCADE,
  articol_id bigint REFERENCES public.proiect_articole(id) ON DELETE CASCADE, cod text NOT NULL);
` + felie('CREATE FUNCTION public.fn_executie_acces_parinte_permis(p_tip text, p_id bigint, p_scriere boolean) RETURNS boolean', '\n$f$;') + `
REVOKE ALL ON FUNCTION public.fn_executie_acces_parinte_permis(text, bigint, boolean) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.fn_executie_acces_parinte_permis(text, bigint, boolean) TO authenticated;
` + felie('CREATE FUNCTION public.fn_executie_acces_garda_copil() RETURNS trigger', 'END $f$;') + `
REVOKE ALL ON FUNCTION public.fn_executie_acces_garda_copil() FROM PUBLIC, anon, authenticated, service_role;
CREATE TRIGGER trg_executie_acces_garda BEFORE INSERT OR UPDATE OR DELETE ON public.proiect_activitate_coduri FOR EACH ROW EXECUTE FUNCTION public.fn_executie_acces_garda_copil('activitate', 'activitate_id');`
})()
// o legătură din grafic pe articolul dat (ca proprietar, fără identitate = calea server); întoarce id-ul activității
async function leaga(db, proiect, articolId, nume = 'Activitate test') {
  await db.exec(`RESET ROLE; SELECT set_config('request.jwt.claim.sub', '', false), set_config('request.jwt.claims', '', false)`)
  const act = await val(db, 'INSERT INTO public.proiect_activitati (proiect_id, nume) VALUES ($1, $2) RETURNING id', [proiect, nume])
  await db.query('INSERT INTO public.proiect_activitate_coduri (activitate_id, articol_id, cod) VALUES ($1, $2, $3)', [act, articolId, 'X'])
  return act
}
async function bazaA() {
  const db = await PGlite.create()
  await db.exec(SCHELET)
  await caRunner(db, A, MIG_A_LOCAL, { plafon: true })
  await db.exec(GARDA_ACCES)
  await db.exec(DATE)
  return db
}
// catalogul (pentru „revenirea lasă starea identică”)
const CATALOG = db => val(db, `SELECT md5(jsonb_build_object(
  'col', (SELECT string_agg(c.relname || '.' || a.attname || ':' || format_type(a.atttypid, a.atttypmod), ',' ORDER BY c.relname, a.attnum)
          FROM pg_attribute a JOIN pg_class c ON c.oid = a.attrelid WHERE c.relnamespace = 'public'::regnamespace AND a.attnum > 0 AND NOT a.attisdropped),
  'acl', (SELECT string_agg(c.relname || '=' || coalesce(c.relacl::text, '-') || '/' || c.relrowsecurity, ',' ORDER BY c.relname) FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace),
  'fn', (SELECT string_agg(p.oid::regprocedure::text || ':' || md5(p.prosrc) || ':' || coalesce(p.proacl::text, '-') || ':' || p.prosecdef, ',' ORDER BY p.oid::regprocedure::text) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace),
  'pol', (SELECT string_agg(p.polrelid::regclass::text || '.' || p.polname || ':' || coalesce(pg_get_expr(p.polqual, p.polrelid), '-'), ',' ORDER BY p.polname) FROM pg_policy p),
  'trg', (SELECT string_agg(t.tgname, ',' ORDER BY t.tgname) FROM pg_trigger t),
  'con', (SELECT string_agg(k.conname, ',' ORDER BY k.conname) FROM pg_constraint k WHERE k.connamespace = 'public'::regnamespace))::text) AS c`)

const bloc = (t, m) => { const a = t.indexOf(`-- >>> ${m}`), b = t.indexOf(`-- <<< ${m}`); return a < 0 || b < 0 ? null : t.slice(a, b) }
function mutant(text, lista) {
  let t = text
  for (const [din, in_] of lista) {
    if (!t.includes(din)) throw new Error('mutantul nu găsește textul: ' + din.slice(0, 90))
    if (t.split(din).length !== 2) throw new Error('mutantul găsește textul de mai multe ori: ' + din.slice(0, 90))
    t = t.split(din).join(in_)
  }
  return t
}

// ── datele sintetice ale jurnalului ──
const articol = (rand, cod, zile, extra = {}) => ({
  cheie_jurnal: `1|D01|${cod}|${extra.aparitie || 1}`, rand, grup: 1, obiect_text: 'TRONSON 1', obiect_nr: 1, stadiu_text: 'D01 Terasamente', deviz_cod: 'D01',
  capitol: null, pozitie: rand, cod, faza: null, denumire: 'Articol ' + cod, um: 'MC', cantitate_oferta: 100, nr_renuntare: null, ncs: null, revizuit: null,
  realizat_excel: null, context_incert: false, incert: [], necitite: {}, zile, ...extra,
})
function jurnal(arts, extra = {}) {
  const { sare = '', ...rest } = extra // „sare” schimbă doar amprenta fișierului, nu intră în cerere
  const z = zileJurnal(arts)
  const baza = { fisier_nume: 'jurnal_test.xlsx', versiune_cititor: 'jurnal-santier-1', data_raport: '2026-10-31', complet: true, probleme: 0, acceptari: {}, articole: arts }
  const d = { ...baza, prima_zi: z.prima_zi, ultima_zi: z.ultima_zi, ...rest }
  return { ...d, amprenta: rest.amprenta || sha(JSON.stringify(arts) + sare) }
}
const ART1 = [articol(1, 'TSA01A1', [['2026-10-01', 10], ['2026-10-02', 5]]), articol(2, 'GC01', [['2026-10-03', 100]]), articol(3, 'XYZ99', [['2026-10-04', 1]])]

// ── oferta Doclib sintetică: un obiect, două devize ──
function lotOferta({ obiect = '0001', devize = [['D01', 3], ['D02', 2]], complet = true, motiv = null, inlocuieste = false, sare = '' } = {}) {
  const linii = [], dv = []
  for (const [deviz, n] of devize) {
    let s = 0
    for (let i = 1; i <= n; i++) {
      const v = 100 * i
      s += v
      linii.push({ obiect_cod: obiect, obiect_nume: 'TRONSON ' + obiect, deviz_cod: deviz, deviz_nume: `4.1.1/${deviz.slice(-1)} Lucrari ${deviz}`, nr: String(i).padStart(3, '0'),
        cod: i === 1 ? 'TSA01A1' : i === 2 ? 'GC01' : `ART${i}`, denumire: 'Articol ' + i, um: 'MC', cantitate: 10 * i, pret_unitar: 10, valoare: v, tip_rand: 'articol' })
    }
    const f = sha(`${obiect}/${deviz}/${sare}`)
    dv.push({ obiect_cod: obiect, deviz_cod: deviz, deviz_nume: `4.1.1/${deviz.slice(-1)} Lucrari ${deviz}`, fisier_nume: `${deviz}.xls`, fisier_amprenta: f, articole: n,
      valoare_articole: s, total_directe: s + 10, alte_directe: 10, alte_randuri: 1, indirecte: 20, profit: 30, total_general: s + 60, complet, probleme: complet ? 0 : 1 })
  }
  const amprenta = sha(dv.map(d => d.fisier_amprenta).sort().join('\n'))
  return { amprenta, linii, devize: dv, motiv, inlocuieste }
}

async function main() {
  // ── t0: aplicarea ──
  let db = await bazaA()
  const am = {}
  for (let i = 0; i < LANT.length; i++) am[ETICHETE_LANT[i]] = await md5fn(db, LANT[i])
  let MIGX = MIG
  for (const [k, v] of Object.entries(am)) MIGX = MIGX.split(`'${k}'`).join(`'${v}'`)
  let REVX = REV
  for (const [k, v] of Object.entries(am)) REVX = REVX.split(`'${k}'`).join(`'${v}'`)
  if (AMPRENTE) {
    console.log('AMPRENTE LANT', JSON.stringify(am))
    // constanta structurii (eticheta sau un md5 vechi) înlocuită cu una sigur greșită → mesajul postcondiției dă md5-ul real
    const reStr = /(s := pg_temp\.structura_20270402a\(\);\n  IF md5\(s\) IS DISTINCT FROM ')([^']*)(')/
    const MIGS = MIGX.replace(reStr, `$1${'0'.repeat(32)}$3`)
    const e = await eroare(aplicaMig(db, MIGS))
    const m = String(e || '').match(/structura jurnalului difera de cea revizuita \(md5 ([0-9a-f]{32})\)/)
    console.log('STRUCTURA', m ? m[1] : 'necunoscuta: ' + e)
    if (m) {
      await aplicaMig(db, MIGS.replace(reStr, `$1${m[1]}$3`))
      const fn = (await db.query(`SELECT p.oid::regprocedure::text AS s, md5(replace(p.prosrc, chr(13), '')) AS m FROM pg_proc p
        WHERE p.pronamespace = 'public'::regnamespace AND (p.proname LIKE 'fn\\_executie\\_jurnal%' OR p.proname LIKE 'trg\\_executie\\_jurnal%') ORDER BY 1`)).rows
      console.log('CORPURI\n' + fn.map(r => `      ('public.${r.s}', '${r.m}')`).join(',\n'))
    }
    return
  }
  if (ruleaza('t0')) {
    console.log('t0 aplicarea')
    ok(/AMPRENTA_|[0-9a-f]{32}/.test(MIG) && !/'AMPRENTA_(DREPT|CONFIRMA_BAZA|BAZA_PROIECT|OBIECT_CONFIRMAT|CHEIE|STRUCTURA)'/.test(MIG)
      && !/'CORP_[A-Z_]+'/.test(REV), 'migrarea și revenirea au constantele calculate (nicio etichetă AMPRENTA_* / CORP_* rămasă)')
    ok(REV && bloc(MIG, 'LANT_20270402a') === bloc(REV, 'LANT_20270402a') && bloc(MIG, 'STRUCTURA_20270402a') === bloc(REV, 'STRUCTURA_20270402a'),
      'revenirea are blocurile LANT / STRUCTURA identice cu migrarea')
    const sA = await PGlite.create(); await sA.exec(SCHELET)
    const eA = String(await eroare(aplicaMig(sA)))
    // refuzul vine din precondiția pe coloanele puse de 20270105a (primul lucru verificat) sau din lanț
    ok(/lantul|difera|lipses/.test(eA), 'fără 20270105a: refuz (coloanele / lanțul lipsesc), nimic schimbat' + (/lantul|difera|lipses/.test(eA) ? '' : ': ' + eA))
    ok(await val(sA, "SELECT to_regclass('public.executie_jurnal_versiune') IS NULL"), 'fără 20270105a: niciun tabel creat')
    ok(/garda start invalida/.test(String(await eroare(aplicaMig(db, MIG, { marcaj: false })))), 'fără marcajul runner-ului: refuz')
    // dreptul schimbat după 20270105a = lanțul refuză
    await db.exec(`RESET ROLE; CREATE OR REPLACE FUNCTION public.fn_rest_decontat_drept(p_proiect bigint, p_nivel text) RETURNS boolean
      LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $f$ SELECT true $f$`)
    ok(/fn_rest_decontat_drept/.test(String(await eroare(aplicaMig(db)))), 'dreptul Rest de decontat schimbat: lanțul refuză aplicarea')
    await db.close()
    db = await bazaA()
    // r2 (#1570, pct. 5): FIECARE dependență din închiderea LANT schimbată (corpul cu un spațiu în plus) = refuz, cu numele ei; apoi corpul
    // se pune la loc (aplicarea refuzată nu schimbă nimic); la fel EXECUTE dat clienților pe o funcție internă și trigger-ele porții oprite
    const lant = [...bloc(MIG, 'LANT_20270402a').matchAll(/\('public\.([a-z_]+\([^)]*\))', '[0-9a-f]{32}'/g)].map(m => m[1])
    ok(lant.length === 22 && lant.includes('fn_rest_decontat_um(text)') && lant.includes('fn_rest_decontat_chei_referite(bigint)') && lant.includes('fn_executie_acces_garda()')
      && lant.includes('fn_executie_acces_garda_copil()') && lant.includes('fn_executie_acces_parinte_permis(text, bigint, boolean)'),
      `închiderea LANT are 22 de funcții, inclusiv fn_rest_decontat_um, fn_rest_decontat_chei_referite, fn_executie_acces_garda, garda copil și predicatul părintelui (r4) (${lant.length})`)
    const refuzate = []
    for (const s of lant) {
      await db.query(`UPDATE pg_catalog.pg_proc SET prosrc = prosrc || ' ' WHERE oid = to_regprocedure($1)`, ['public.' + s])
      const e = String(await eroare(aplicaMig(db)))
      if (/functiile de care depinde/.test(e) && e.includes(`public.${s.split('(')[0]}(`)) refuzate.push(s)
      await db.query(`UPDATE pg_catalog.pg_proc SET prosrc = left(prosrc, length(prosrc) - 1) WHERE oid = to_regprocedure($1)`, ['public.' + s])
    }
    ok(refuzate.length === lant.length, `corpul oricărei dependențe schimbat = refuz (${refuzate.length}/${lant.length}` +
      `${refuzate.length < lant.length ? '; nerefuzate: ' + lant.filter(s => !refuzate.includes(s)).join(', ') : ''})`)
    await db.exec('GRANT EXECUTE ON FUNCTION public.fn_rest_decontat_chei_referite(bigint) TO authenticated')
    ok(/fn_rest_decontat_chei_referite/.test(String(await eroare(aplicaMig(db)))), 'EXECUTE dat clienților pe o dependență internă = refuz')
    await db.exec('REVOKE EXECUTE ON FUNCTION public.fn_rest_decontat_chei_referite(bigint) FROM authenticated')
    const reTrg = n => new RegExp(`declansatoarele tabelelor scrise de RPC-ul bazei \\(inainte\\).*${n}`)
    for (const [t, tg] of [['proiect_articole', 'trg_rest_decontat_articole_garda'], ['proiect_articole_istoric', 'trg_rest_decontat_istoric_garda'],
      ['proiect_articole', 'trg_executie_acces_garda'], ['proiect_activitate_coduri', 'trg_executie_acces_garda']]) {
      await db.exec(`ALTER TABLE public.${t} DISABLE TRIGGER ${tg}`)
      const e = String(await eroare(aplicaMig(db)))
      ok(reTrg(tg).test(e) && e.includes(`public.${t}.${tg}`), `trigger-ul ${t}.${tg} oprit = refuz`)
      await db.exec(`ALTER TABLE public.${t} ENABLE TRIGGER ${tg}`)
    }
    // r3 (#1570, pct. 2): MULȚIMEA EXACTĂ — un declanșator în plus (pe o funcție listată sau nelistată, BEFORE / AFTER, pe rând / instrucțiune),
    // unul lipsă, argumentele schimbate, o cheie străină în cascadă spre tabelele scrise = refuz; după fiecare caz starea se pune la loc
    const cazuriTrg = [
      ['declanșator suplimentar pe proiect_articole (funcție listată)', 'zz_suplimentar',
        `CREATE TRIGGER zz_suplimentar BEFORE UPDATE ON public.proiect_articole FOR EACH ROW EXECUTE FUNCTION public.fn_rest_decontat_articole_garda()`,
        `DROP TRIGGER zz_suplimentar ON public.proiect_articole`],
      ['declanșator suplimentar AFTER pe istoric, cu funcție nelistată', 'a_strain',
        `CREATE FUNCTION public.fn_test_strain() RETURNS trigger LANGUAGE plpgsql AS $f$ BEGIN RETURN NULL; END $f$;
         CREATE TRIGGER a_strain AFTER INSERT ON public.proiect_articole_istoric FOR EACH STATEMENT EXECUTE FUNCTION public.fn_test_strain()`,
        `DROP TRIGGER a_strain ON public.proiect_articole_istoric; DROP FUNCTION public.fn_test_strain()`],
      ['garda de acces scoasă (lipsă)', 'trg_executie_acces_garda',
        `DROP TRIGGER trg_executie_acces_garda ON public.proiect_articole`,
        `CREATE TRIGGER trg_executie_acces_garda BEFORE INSERT OR UPDATE OR DELETE ON public.proiect_articole FOR EACH ROW EXECUTE FUNCTION public.fn_executie_acces_garda('proiect_id')`],
      ['garda de acces cu alte argumente (proiect_optional)', 'trg_executie_acces_garda',
        `DROP TRIGGER trg_executie_acces_garda ON public.proiect_articole;
         CREATE TRIGGER trg_executie_acces_garda BEFORE INSERT OR UPDATE OR DELETE ON public.proiect_articole FOR EACH ROW EXECUTE FUNCTION public.fn_executie_acces_garda('proiect_id', 'nul')`,
        `DROP TRIGGER trg_executie_acces_garda ON public.proiect_articole;
         CREATE TRIGGER trg_executie_acces_garda BEFORE INSERT OR UPDATE OR DELETE ON public.proiect_articole FOR EACH ROW EXECUTE FUNCTION public.fn_executie_acces_garda('proiect_id')`],
      ['garda de acces cu condiție WHEN', 'trg_executie_acces_garda',
        `DROP TRIGGER trg_executie_acces_garda ON public.proiect_articole;
         CREATE TRIGGER trg_executie_acces_garda BEFORE UPDATE ON public.proiect_articole FOR EACH ROW WHEN (OLD.proiect_id IS DISTINCT FROM NEW.proiect_id) EXECUTE FUNCTION public.fn_executie_acces_garda('proiect_id')`,
        `DROP TRIGGER trg_executie_acces_garda ON public.proiect_articole;
         CREATE TRIGGER trg_executie_acces_garda BEFORE INSERT OR UPDATE OR DELETE ON public.proiect_articole FOR EACH ROW EXECUTE FUNCTION public.fn_executie_acces_garda('proiect_id')`],
    ]
    for (const [nume, tg, strica, repara] of cazuriTrg) {
      await db.exec('RESET ROLE; ' + strica)
      const e = String(await eroare(aplicaMig(db)))
      ok(reTrg(tg).test(e), `${nume} = refuz (${e.slice(0, 140)})`)
      await db.exec('RESET ROLE; ' + repara)
    }
    // r4 (#1570): garda 'copil' de pe legăturile graficului — lipsă / alte argumente = refuz
    const cazuriCopil = [
      ['garda copil a legăturilor scoasă (lipsă)', `DROP TRIGGER trg_executie_acces_garda ON public.proiect_activitate_coduri`],
      ['garda copil cu alt părinte (argumente)', `DROP TRIGGER trg_executie_acces_garda ON public.proiect_activitate_coduri;
         CREATE TRIGGER trg_executie_acces_garda BEFORE INSERT OR UPDATE OR DELETE ON public.proiect_activitate_coduri FOR EACH ROW EXECUTE FUNCTION public.fn_executie_acces_garda_copil('sl', 'activitate_id')`],
      ['declanșator suplimentar pe legăturile graficului', `CREATE TRIGGER zz_legaturi AFTER DELETE ON public.proiect_activitate_coduri FOR EACH ROW EXECUTE FUNCTION public.fn_executie_acces_garda_copil('activitate', 'activitate_id')`],
    ]
    const reparaCopil = `DROP TRIGGER IF EXISTS zz_legaturi ON public.proiect_activitate_coduri; DROP TRIGGER IF EXISTS trg_executie_acces_garda ON public.proiect_activitate_coduri;
      CREATE TRIGGER trg_executie_acces_garda BEFORE INSERT OR UPDATE OR DELETE ON public.proiect_activitate_coduri FOR EACH ROW EXECUTE FUNCTION public.fn_executie_acces_garda_copil('activitate', 'activitate_id')`
    for (const [nume, strica] of cazuriCopil) {
      await db.exec('RESET ROLE; ' + strica)
      const e = String(await eroare(aplicaMig(db)))
      ok(/declansatoarele tabelelor scrise de RPC-ul bazei \(inainte\).*public\.proiect_activitate_coduri\./.test(e), `${nume} = refuz (${e.slice(0, 140)})`)
      await db.exec('RESET ROLE; ' + reparaCopil)
    }
    // r4: MULȚIMEA EXACTĂ a cheilor în cascadă — cheia legitimă a producției (în baza de probă) e ACCEPTATĂ (aplicarea de mai jos trece);
    // o cheie în plus, cheia legitimă lipsă / cu altă acțiune / pe altă coloană, o cascadă spre legături = refuz; o cheie NO ACTION în plus = acceptată
    const reCas = n => new RegExp(`cheile straine cu actiune in cascada spre tabelele scrise de RPC-ul bazei \\(inainte\\).*${n}`)
    const FK_LEGIT = `ALTER TABLE public.proiect_activitate_coduri DROP CONSTRAINT IF EXISTS proiect_activitate_coduri_articol_id_fkey;
      ALTER TABLE public.proiect_activitate_coduri ADD CONSTRAINT proiect_activitate_coduri_articol_id_fkey FOREIGN KEY (articol_id) REFERENCES public.proiect_articole(id) ON DELETE CASCADE`
    const cazuriCas = [
      ['cheie străină ON DELETE CASCADE în plus spre proiect_articole', 'test_cascada',
        `CREATE TABLE public.test_cascada (id bigint PRIMARY KEY, articol_id bigint REFERENCES public.proiect_articole(id) ON DELETE CASCADE)`, 'DROP TABLE public.test_cascada'],
      ['cheie ON DELETE SET NULL în plus spre istoric', 'test_setnull',
        `CREATE TABLE public.test_setnull (id bigint PRIMARY KEY, istoric_id bigint REFERENCES public.proiect_articole_istoric(id) ON DELETE SET NULL)`, 'DROP TABLE public.test_setnull'],
      ['cascadă mai departe, spre legăturile graficului', 'test_dupa_legaturi',
        `CREATE TABLE public.test_dupa_legaturi (id bigint PRIMARY KEY, cod_id bigint REFERENCES public.proiect_activitate_coduri(id) ON DELETE CASCADE)`, 'DROP TABLE public.test_dupa_legaturi'],
      ['cheia legitimă lipsă', 'proiect_activitate_coduri_articol_id_fkey',
        'ALTER TABLE public.proiect_activitate_coduri DROP CONSTRAINT proiect_activitate_coduri_articol_id_fkey', FK_LEGIT],
      ['cheia legitimă cu ON DELETE SET NULL', 'proiect_activitate_coduri_articol_id_fkey',
        FK_LEGIT.replace('ON DELETE CASCADE', 'ON DELETE SET NULL'), FK_LEGIT],
      ['cheia legitimă cu ON UPDATE CASCADE', 'proiect_activitate_coduri_articol_id_fkey',
        FK_LEGIT.replace('ON DELETE CASCADE', 'ON DELETE CASCADE ON UPDATE CASCADE'), FK_LEGIT],
      ['cheia legitimă fără acțiune (NO ACTION)', 'proiect_activitate_coduri_articol_id_fkey',
        FK_LEGIT.replace(' ON DELETE CASCADE', ''), FK_LEGIT],
      ['numele legitim pe altă coloană', 'proiect_activitate_coduri_articol_id_fkey',
        `ALTER TABLE public.proiect_activitate_coduri ADD COLUMN alt_articol bigint; ALTER TABLE public.proiect_activitate_coduri DROP CONSTRAINT proiect_activitate_coduri_articol_id_fkey;
         ALTER TABLE public.proiect_activitate_coduri ADD CONSTRAINT proiect_activitate_coduri_articol_id_fkey FOREIGN KEY (alt_articol) REFERENCES public.proiect_articole(id) ON DELETE CASCADE`,
        FK_LEGIT + '; ALTER TABLE public.proiect_activitate_coduri DROP COLUMN alt_articol'],
    ]
    for (const [nume, cheie, strica, repara] of cazuriCas) {
      await db.exec('RESET ROLE; ' + strica)
      const e = String(await eroare(aplicaMig(db)))
      ok(reCas(cheie).test(e), `${nume} = refuz (${e.slice(0, 160)})`)
      await db.exec('RESET ROLE; ' + repara)
    }
    await db.exec(`RESET ROLE; CREATE TABLE public.test_fara_actiune (id bigint PRIMARY KEY, articol_id bigint REFERENCES public.proiect_articole(id))`)
    const eNo = await eroare(aplicaMig(db))
    ok(eNo === null, 'cheie NO ACTION în plus spre proiect_articole (nu scrie alt tabel) = acceptată' + (eNo ? ': ' + eNo : ''))
    await db.close()
    db = await bazaA()
    const inainte = await CATALOG(db)
    const j = await eroare(aplicaMig(db))
    ok(j === null, 'aplicarea trece (dependențele puse la loc)' + (j ? ': ' + j : ''))
    ok(/reaplicare/.test(String(await eroare(aplicaMig(db)))), 'a doua aplicare: refuz (reaplicare)')
    ok(await val(db, `SELECT count(*) FROM pg_proc WHERE proname LIKE 'fn\\_executie\\_jurnal%' OR proname LIKE 'trg\\_executie\\_jurnal%'`) == 11, '11 funcții')
    // pct. 8: poarta 0e (interogarea din scripts/control_0e.sql, neschimbată) nu are niciun rând al modulului
    const Q0E = citeste('scripts/control_0e.sql')
    const r0e = (await db.query(Q0E)).rows
    ok(!r0e.some(r => /executie_jurnal/.test(r.functie)), 'poarta 0e: nicio funcție a jurnalului (' + r0e.filter(r => /executie_jurnal/.test(r.functie)).map(r => r.functie + ':' + r.motive).join('; ') + ')')
    globalThis.Q0E = Q0E
    globalThis.CATALOG_INAINTE = inainte
  } else await aplicaMig(db)

  // ── t1: jurnalul ──
  if (ruleaza('t1')) {
    console.log('t1 jurnalul')
    // oferta proiectului 1 (pentru potrivire): codurile TSA01A1 / GC01 / ART3
    const lot = lotOferta()
    let x = await oferta(db, U.owner, 1, lot)
    ok(x.r && x.r.deja === false, 'oferta proiectului 1 confirmată (pentru potrivire)' + (x.err ? ': ' + x.msg : ''))
    // drepturile
    x = await stare(db, U.strain, 1); ok(x.err === '42501', 'stare: fără modul = 42501')
    x = await stare(db, U.restrans, 1); ok(x.err === '42501', 'stare: restrâns la alt proiect = 42501')
    x = await stare(db, null, 1); ok(x.err === '42501', 'stare: fără identitate = 42501')
    x = await surse(db, U.strain, 1); ok(x.err === '42501', 'surse: fără modul = 42501')
    x = await surse(db, U.restrans, 1); ok(x.err === '42501', 'surse: restrâns la alt proiect = 42501')
    x = await rpc(db, null, 'public.fn_executie_jurnal_stare(1)', [], 'anon'); ok(x.err === '42501', 'anon: fără EXECUTE (42501)')
    x = await stare(db, U.viewer, 1); ok(x.r?.schema === SCHEMA_JURNAL && SCHEMA_JURNAL === 'jurnal2' && x.r.poate_confirma === false && x.r.jurnal_activ === null, 'stare: viewer vede, nu poate confirma')
    x = await stare(db, U.mp, 1); ok(x.r?.poate_confirma === true, 'stare: MP-ul lucrării poate confirma')
    const J1 = jurnal(ART1, { acceptari: { potrivire_motiv: null } })
    x = await confirma(db, U.viewer, 1, randomUUID(), null, J1); ok(x.err === '42501', 'confirmare: viewer = 42501')
    x = await confirma(db, U.restrans, 1, randomUUID(), null, J1); ok(x.err === '42501', 'confirmare: restrâns la alt proiect = 42501')
    x = await confirma(db, U.editor, 1, randomUUID(), null, J1, 'anon'); ok(x.err === '42501', 'confirmare: anon = 42501')
    // potrivire: 2 din 3 coduri în ofertă = 0,6667 ≥ 0,6 → fără motiv
    const k1 = randomUUID()
    x = await confirma(db, U.editor, 1, k1, null, J1)
    ok(x.r && x.r.deja === false && x.r.celule === 4 && x.r.ultima_zi === '2026-10-04' && Number(x.r.potrivire) === 0.6667, 'prima versiune confirmată (4 celule, ultima zi, potrivire 0,6667)' + (x.err ? ': ' + x.msg : ''))
    ok(Number(potrivireCod(ART1, lot.linii)) === 0.6667, 'paritate: potrivireCod din ecran = serverul')
    const v1 = x.r?.id
    x = await confirma(db, U.editor, 1, k1, null, J1); ok(x.r?.deja === true && x.r.id === v1, 'retrimitere identică (aceeași cheie) = deja, același id')
    x = await confirma(db, U.editor, 1, k1, null, { ...J1, data_raport: '2026-10-30' }); ok(x.err === '23505' && x.hint === 'cheie_alt_continut', 'aceeași cheie, alt conținut = 23505')
    x = await confirma(db, U.editor, 1, randomUUID(), v1, J1); ok(x.err === '23505' && x.hint === 'fisier_deja', 'același fișier, cheie nouă = 23505 fisier_deja')
    x = await surse(db, U.viewer, 1)
    ok(x.r?.jurnal?.id === v1 && x.r.jurnal.articole.length === 3 && JSON.stringify(x.r.jurnal.articole[0].zile) === '[["2026-10-01", 10], ["2026-10-02", 5]]'.replace(/ /g, '')
      || JSON.stringify(x.r?.jurnal?.articole?.[0]?.zile) === JSON.stringify([['2026-10-01', 10], ['2026-10-02', 5]]), 'surse: jurnalul activ cu zilele')
    ok(x.r?.oferta?.length === 5 && x.r.devize?.length === 2 && x.r.devize.every(d => d.reconciliat === true && d.alte_randuri === 1)
      && JSON.stringify(x.r.modificari) === '[]' && x.r.baza === undefined
      && x.r.loturi?.length === 1 && x.r.loturi[0].amprenta === lot.amprenta && x.r.loturi[0].activ === true && Array.isArray(x.r.situatii)
      && x.r.versiuni?.length === 1 && x.r.versiuni[0].confirmat_de === 'EDITOR T',
      'surse: oferta, devizele (reconciliate), modificările (niciuna), loturile, situațiile, versiunile (cu numele celui care a confirmat)')
    // CAS
    const ART2 = ART1.map(a => ({ ...a, zile: a.cod === 'GC01' ? [['2026-10-03', 100], ['2026-10-10', 50]] : a.zile }))
    const J2 = jurnal(ART2, { data_raport: '2026-11-15' })
    x = await confirma(db, U.editor, 1, randomUUID(), null, J2); ok(x.err === 'PT409' && x.hint === 'conflict', 'CAS: versiunea activă văzută greșit = PT409 (HTTP 409)')
    const k2 = randomUUID()
    x = await confirma(db, U.editor, 1, k2, v1, J2)
    ok(x.r?.deja === false && x.r.inlocuieste_id === v1 && x.r.diferente === 0, 'versiunea 2 (doar zile noi) fără acceptări' + (x.err ? ': ' + x.msg : ''))
    const v2 = x.r?.id
    ok(await val(db, `SELECT string_agg(id || ':' || activ, ',' ORDER BY id) FROM public.executie_jurnal_versiune`) === `${v1}:false,${v2}:true`, 'o singură versiune activă, istoricul rămâne')
    // mai veche
    const ART3 = ART1.map(a => ({ ...a, zile: a.zile.map(z => [z[0], z[1]]) }))
    const J3 = jurnal(ART3, { data_raport: '2026-10-20', sare: 'v3' })
    x = await confirma(db, U.editor, 1, randomUUID(), v2, J3); ok(x.err === '22023' && x.hint === 'mai_veche', 'versiune mai veche fără accept = refuz mai_veche')
    // diferențe în trecut (GC01 pe 03.10: 100 → 90; TSA01A1 pe 02.10 șters) + paritate cu ecranul
    const ART4 = ART2.map(a => ({ ...a, zile: a.cod === 'GC01' ? [['2026-10-03', 90], ['2026-10-10', 50], ['2026-10-12', 7]] : a.cod === 'TSA01A1' ? [['2026-10-01', 10]] : a.zile }))
    const J4 = jurnal(ART4, { data_raport: '2026-11-20' })
    const difEcran = diferenteTrecut(ART2, ART4, '2026-10-10')
    x = await confirma(db, U.editor, 1, randomUUID(), v2, J4)
    ok(x.err === '22023' && x.hint === 'diferente' && JSON.parse(x.detail).diferente === 2, 'diferențe în trecut fără accept = refuz cu numărul (2)')
    ok(difEcran.length === 2, `paritate: diferenteTrecut din ecran = serverul (${difEcran.length})`)
    x = await confirma(db, U.editor, 1, randomUUID(), v2, { ...J4, acceptari: { diferente: 1 } }); ok(x.hint === 'diferente', 'accept cu alt număr de diferențe = refuz')
    x = await confirma(db, U.editor, 1, randomUUID(), v2, { ...J4, acceptari: { diferente: 2 } })
    ok(x.r?.diferente === 2, 'accept cu numărul exact de diferențe = confirmat' + (x.err ? ': ' + x.msg : ''))
    const v4 = x.r?.id
    x = await confirma(db, U.editor, 1, randomUUID(), v4, { ...J3, acceptari: { mai_veche: true, diferente: 0 } })
    const dif3 = diferenteTrecut(ART4, ART3, '2026-10-12')
    ok(x.err === '22023' && x.hint === 'diferente' && JSON.parse(x.detail).diferente === dif3.length, `mai veche + diferențe: refuz pe diferențe, paritate (${dif3.length})`)
    x = await confirma(db, U.editor, 1, randomUUID(), v4, { ...J3, acceptari: { mai_veche: true, diferente: dif3.length } })
    ok(x.r?.mai_veche === true, 'mai veche cu accept explicit = confirmată' + (x.err ? ': ' + x.msg : ''))
    const v5 = x.r?.id
    // potrivire slabă (jurnal de la altă lucrare)
    const STRAIN = [articol(1, 'AAA1', [['2026-12-01', 1]]), articol(2, 'BBB2', [['2026-12-02', 1]])]
    x = await confirma(db, U.editor, 1, randomUUID(), v5, jurnal(STRAIN, { data_raport: '2026-12-31', acceptari: { diferente: 0 } }))
    ok(x.hint === 'diferente' || x.hint === 'potrivire', 'jurnal străin: refuzat (diferențe / potrivire)')
    const difS = diferenteTrecut(ART3, STRAIN, '2026-10-04')
    x = await confirma(db, U.editor, 1, randomUUID(), v5, jurnal(STRAIN, { data_raport: '2026-12-31', acceptari: { diferente: difS.length } }))
    ok(x.hint === 'potrivire' && JSON.parse(x.detail).potrivire === 0, 'potrivire 0 fără motiv = refuz potrivire')
    x = await confirma(db, U.editor, 1, randomUUID(), v5, jurnal(STRAIN, { data_raport: '2026-12-31', acceptari: { diferente: difS.length, potrivire_motiv: '   ' } }))
    ok(x.hint === 'potrivire', 'motiv gol = refuz potrivire')
    // citire incompletă
    x = await confirma(db, U.editor, 2, randomUUID(), null, jurnal(ART1, { complet: false, probleme: 2, acceptari: { potrivire_motiv: 'fara oferta' } }))
    ok(x.hint === 'probleme', 'jurnal citit incomplet fără accept = refuz probleme')
    x = await confirma(db, U.editor, 2, randomUUID(), null, jurnal(ART1, { complet: false, probleme: 2, acceptari: { potrivire_motiv: 'fara oferta' }, sare: 'p2' }))
    ok(x.hint === 'probleme', '(idem, alt fișier)')
    x = await confirma(db, U.editor, 2, randomUUID(), null, jurnal(ART1, { complet: false, probleme: 2, acceptari: { potrivire_motiv: 'proiect fara oferta incarcata', probleme: true } }))
    ok(x.r?.deja === false && x.r.potrivire === null, 'proiect fără ofertă: potrivire necunoscută, confirmat doar cu motiv + accept probleme' + (x.err ? ': ' + x.msg : ''))
    // zilele declarate / celulele invalide
    x = await confirma(db, U.editor, 1, randomUUID(), v5, { ...jurnal(ART1, { sare: 'z' }), ultima_zi: '2026-10-05' }); ok(x.hint === 'zile_declarate', 'ultima zi declarată ≠ calculată = refuz')
    x = await confirma(db, U.editor, 1, randomUUID(), v5, { ...jurnal([articol(1, 'TSA01A1', [['2026-02-30', 1]])]), prima_zi: '2026-03-01', ultima_zi: '2026-03-01' })
    ok(x.hint === 'celula_forma', 'zi inexistentă (30 februarie) = refuz')
    x = await confirma(db, U.editor, 1, randomUUID(), v5, jurnal([articol(1, 'TSA01A1', [['2026-10-01', 0]])])); ok(x.hint === 'celula_forma', 'cantitate 0 = refuz (zilele sunt nenule)')
    x = await confirma(db, U.editor, 1, randomUUID(), v5, jurnal([articol(1, 'TSA01A1', [['2026-10-01', 1], ['2026-10-01', 2]])])); ok(x.hint === 'celula_dubla', 'aceeași zi de două ori = refuz')
    x = await confirma(db, U.editor, 1, randomUUID(), v5, jurnal([articol(1, 'TSA01A1', [['2026-10-01', '1']])])); ok(x.hint === 'celula_forma', 'cantitate text = refuz (L17)')
    x = await confirma(db, U.editor, 1, randomUUID(), v5, jurnal([articol(1, 'TSA01A1', [], { parola: 'x' })])); ok(x.hint === 'articol_forma', 'câmp necunoscut pe articol = refuz')
    x = await confirma(db, U.editor, 1, randomUUID(), v5, jurnal([articol(1, 'TSA01A1', []), articol(1, 'GC01', [])])); ok(x.hint === 'articol_dublu', 'același rând de două ori = refuz')
    x = await confirma(db, U.editor, 1, randomUUID(), v5, { ...jurnal(ART1, { sare: 'q' }), confirmat_de: U.owner }); ok(x.hint === 'parametri', 'identitatea nu vine din parametri (cheie necunoscută = refuz)')
    // scrierile directe
    for (const [t, sql] of [['versiune', `UPDATE public.executie_jurnal_versiune SET activ = false`], ['cantitate', `DELETE FROM public.executie_jurnal_cantitate`],
      ['lot', `INSERT INTO public.executie_oferta_lot (proiect_id, obiect_k, amprenta, continut_md5, devize, linii, incomplet, inlocuieste, confirmat_de) VALUES (1, 'X', '${'0'.repeat(64)}', '${'0'.repeat(32)}', 1, 1, false, false, '${U.owner}')`]]) {
      x = await caRol(db, 'authenticated', U.owner, sql); ok(x.err === '42501', `scriere directă ca authenticated (owner) pe ${t}: refuz (${x.err})`)
    }
    x = await caRol(db, null, null, `UPDATE public.executie_jurnal_versiune SET fisier_nume = 'x'`); ok(x.hint === 'doar_rpc', 'operator fără marcaj: UPDATE refuzat de gardă')
    x = await caRol(db, null, null, `DELETE FROM public.executie_jurnal_versiune`); ok(x.hint === 'fara_stergere', 'operator: DELETE refuzat de gardă')
    x = await caRol(db, null, null, `TRUNCATE public.executie_jurnal_cantitate`); ok(x.err && /nu se sterg/.test(x.msg), 'operator: TRUNCATE refuzat de gardă')
    x = await caRol(db, null, null, `UPDATE public.executie_jurnal_versiune v SET fisier_nume = 'x'
      FROM (SELECT set_config('gazpet.executie_jurnal_scriere', 'fn_executie_jurnal_confirma', true) AS m) s WHERE v.activ AND s.m IS NOT NULL`)
    ok(x.hint === 'doar_retragere', 'cu marcaj: UPDATE doar pe activ → inactiv (altă coloană = refuz)')
    // marcajul vechi (legat de txid) nu mai e acceptat: doar numele RPC-urilor, puse static de ele
    x = await caRol(db, null, null, `UPDATE public.executie_jurnal_versiune v SET activ = false, retrasa_la = now()
      FROM (SELECT set_config('gazpet.executie_jurnal_scriere', 'jurnal:' || txid_current(), true) AS m) s WHERE v.activ AND s.m IS NOT NULL`)
    ok(x.hint === 'doar_rpc', 'marcajul vechi „jurnal:<txid>” = refuz (doar_rpc)')
    // marcajul e golit la ieșirea din RPC: în ACEEAȘI tranzacție, după o confirmare, o scriere directă e refuzată
    {
      await db.exec('RESET ROLE; BEGIN')
      await db.query(`SELECT set_config('request.jwt.claim.sub', $1, true)`, [U.owner])
      const L9 = lotOferta({ obiect: '0009', devize: [['D01', 1]] })
      await db.query(`SELECT public.fn_executie_jurnal_oferta_confirma(1, $1, $2::jsonb, $3::jsonb, false, NULL)`, [L9.amprenta, JSON.stringify(L9.linii), JSON.stringify(L9.devize)])
      const m = (await db.query(`SELECT coalesce(current_setting('gazpet.executie_jurnal_scriere', true), '') AS m`)).rows[0].m
      let e2 = null
      try { await db.query(`UPDATE public.executie_oferta_lot SET activ = false, retras_la = now() WHERE obiect_k = public.fn_rest_decontat_cheie('0009', NULL, NULL, NULL)`) } catch (e) { e2 = e.hint }
      await db.exec('ROLLBACK')
      ok(m === '' && e2 === 'doar_rpc', `după RPC, în aceeași tranzacție: marcajul e gol („${m}”) și o scriere directă e refuzată (${e2})`)
    }
    // RLS: viewer vede proiectul 1, strain nu
    x = await caRol(db, 'authenticated', U.viewer, 'SELECT count(*)::int AS n FROM public.executie_jurnal_cantitate'); ok(x.rows?.[0]?.n > 0, 'RLS: viewer citește cantitățile proiectului')
    x = await caRol(db, 'authenticated', U.strain, 'SELECT (SELECT count(*) FROM public.executie_jurnal_versiune)::int + (SELECT count(*) FROM public.executie_jurnal_cantitate)::int AS n')
    ok(x.rows?.[0]?.n === 0, 'RLS: fără drept = niciun rând')
    x = await caRol(db, 'authenticated', U.restrans, 'SELECT count(*)::int AS n FROM public.executie_jurnal_versiune WHERE proiect_id = 1'); ok(x.rows?.[0]?.n === 0, 'RLS: restrâns la alt proiect = niciun rând')
  }

  // ── t2: oferta Doclib ──
  if (ruleaza('t2')) {
    console.log('t2 oferta Doclib')
    const L = lotOferta({ obiect: '0002' })
    let x = await oferta(db, U.viewer, 1, L); ok(x.err === '42501', 'viewer: refuz')
    x = await oferta(db, U.editor, 1, { ...L, amprenta: sha('altceva') }); ok(x.hint === 'amprenta_lot', 'amprenta lotului ≠ fișierele declarate = refuz')
    x = await oferta(db, U.editor, 1, { ...L, linii: [...L.linii, { ...L.linii[0], deviz_cod: 'D09', nr: '009' }] }); ok(x.hint === 'linii_fara_deviz', 'linie fără deviz declarat = refuz')
    x = await oferta(db, U.editor, 1, { ...L, devize: L.devize.map((d, i) => i ? d : { ...d, valoare_articole: d.valoare_articole + 5 }) }); ok(x.hint === 'deviz_linii', 'suma liniilor ≠ devizul = refuz')
    x = await oferta(db, U.editor, 1, { ...L, devize: L.devize.map(d => ({ ...d, total_general: '999' })) }); ok(x.hint === 'devize_forma', 'total ca text = refuz (L17)')
    const L2 = lotOferta({ obiect: '0002' }); L2.linii = [...L2.linii, ...lotOferta({ obiect: '0003', devize: [['D01', 1]] }).linii]
    x = await oferta(db, U.editor, 1, L2); ok(x.hint === 'deviz_linii' || x.hint === 'un_obiect', 'două obiecte într-un apel = refuz')
    const LI = lotOferta({ obiect: '0002', complet: false, sare: 'inc' })
    x = await oferta(db, U.editor, 1, LI); ok(x.hint === 'incomplet_fara_motiv', 'deviz incomplet fără motiv = refuz')
    x = await oferta(db, U.editor, 1, L)
    ok(x.r?.deja === false && x.r.devize === 2 && x.r.baza?.inserate === 5, 'lotul obiectului 0002 confirmat (5 linii prin RPC-ul bazei, 2 devize)' + (x.err ? ': ' + x.msg : ''))
    const fac = await val(db, `SELECT string_agg(deviz_cod || '=' || factor, ',' ORDER BY deviz_cod) FROM public.executie_oferta_deviz WHERE obiect_cod = '0002'`)
    ok(fac === 'D01=1.100000,D02=1.200000', 'factorul = total general / suma articolelor (D01 660/600, D02 360/300): ' + fac)
    ok(await val(db, `SELECT count(*) FROM public.proiect_articole WHERE proiect_id = 1 AND fisier_amprenta = $1 AND activ`, [L.amprenta]) == 5, 'liniile în bază cu amprenta lotului')
    x = await oferta(db, U.editor, 1, L); ok(x.r?.deja === true, 'retrimitere identică = deja')
    x = await oferta(db, U.editor, 1, { ...L, motiv: 'alt motiv' }); ok(x.hint === 'lot_alt_continut', 'aceeași amprentă, alt conținut = 23505')
    const LR = lotOferta({ obiect: '0002', sare: 'r2', devize: [['D01', 2]] })
    x = await oferta(db, U.editor, 1, LR); ok(x.err === '23505', 'reconfirmarea obiectului fără „înlocuiește” = refuzată de RPC-ul bazei')
    // r4 (#1570): legăturile graficului. Două articole ale obiectului 0002 legate de două activități (una cu două legături) + o legătură pe
    // obiectul 0001 (alt tronson): reconfirmarea lui 0002 = refuz 'activitati_legate' (2 activități, 3 legături, 3 articole), NIMIC șters sau scris
    const art2 = (await db.query(`SELECT id FROM public.proiect_articole WHERE proiect_id = 1 AND fisier_amprenta = $1 AND activ ORDER BY id`, [L.amprenta])).rows.map(r => r.id)
    const art1 = await val(db, `SELECT min(id) FROM public.proiect_articole WHERE proiect_id = 1 AND activ AND obiect_cod = '0001'`)
    const actA = await leaga(db, 1, art2[0], 'Săpătură'), actB = await leaga(db, 1, art2[1], 'Montaj')
    await db.query('INSERT INTO public.proiect_activitate_coduri (activitate_id, articol_id, cod) VALUES ($1, $2, $3)', [actB, art2[2], 'Y'])
    const actAlt = await leaga(db, 1, art1, 'Alt tronson')
    const urme = () => val(db, `SELECT jsonb_build_object('leg', (SELECT count(*) FROM public.proiect_activitate_coduri),
      'art', (SELECT count(*) FROM public.proiect_articole WHERE proiect_id = 1 AND fisier_amprenta = $1 AND activ),
      'ist', (SELECT count(*) FROM public.proiect_articole_istoric), 'lot', (SELECT count(*) FROM public.executie_oferta_lot),
      'dev', (SELECT count(*) FROM public.executie_oferta_deviz WHERE activ))::text`, [L.amprenta])
    const u0 = await urme()
    x = await oferta(db, U.editor, 1, { ...LR, inlocuieste: true })
    let det = null; try { det = JSON.parse(x.detail) } catch { /* fără detaliu */ }
    ok(x.err === '22023' && x.hint === 'activitati_legate' && det?.activitati === 2 && det.legaturi === 3 && det.articole === 3
      && /^2 activitati din grafic sunt legate de articolele acestui tronson/.test(x.msg),
      'articole legate de activități din grafic: reconfirmarea = refuz activitati_legate (2 activități, 3 legături, 3 articole)' + (x.err ? ` [${x.err} ${x.hint}] ${x.msg}` : ''))
    ok(await urme() === u0 && JSON.parse(u0).leg === 4, 'refuzul nu șterge / nu scrie nimic (legături, articole, istoric, loturi, devize neschimbate): ' + u0)
    x = await oferta(db, U.editor, 1, LR)
    ok(x.hint === 'activitati_legate', 'fără „înlocuiește”: tot refuzul legăturilor (vine înaintea RPC-ului bazei)')
    x = await oferta(db, U.viewer, 1, { ...LR, inlocuieste: true }); ok(x.err === '42501' && x.hint === 'drept', 'viewer: refuzul de drept vine înaintea legăturilor (nu află nimic despre ele)')
    // legăturile scoase (pe calea server): reconfirmarea trece prin cheia în cascadă (legătura de pe alt tronson rămâne)
    await db.exec(`RESET ROLE; DELETE FROM public.proiect_activitati WHERE id IN (${actA}, ${actB})`)
    ok(await val(db, 'SELECT count(*) FROM public.proiect_activitate_coduri') == 1, '(legăturile lui 0002 scoase odată cu activitățile; rămâne cea de pe 0001)')
    x = await oferta(db, U.editor, 1, { ...LR, inlocuieste: true })
    ok(x.r?.deja === false && x.r.baza?.inlocuite === 5, 'reconfirmarea cu „înlocuiește”: 5 rânduri mutate în istoric' + (x.err ? ': ' + x.msg : ''))
    ok(await val(db, `SELECT count(*) FROM public.proiect_activitate_coduri WHERE activitate_id = $1 AND articol_id = $2`, [actAlt, art1]) == 1,
      'cheia legitimă în cascadă acceptată: după reconfirmare legătura de pe alt tronson (0001) e neatinsă')
    ok(await val(db, `SELECT string_agg(l.activ::text || '/' || l.devize, ',' ORDER BY l.id) FROM public.executie_oferta_lot l WHERE obiect_k = public.fn_rest_decontat_cheie('0002', NULL, NULL, NULL)`) === 'false/2,true/1', 'lotul vechi retras, cel nou activ')
    const LI2 = lotOferta({ obiect: '0003', complet: false, motiv: 'Devizul D02 are o diferenta de rotunjire acceptata', sare: 'i2' })
    x = await oferta(db, U.editor, 1, LI2)
    ok(x.r?.incomplet === true && await val(db, `SELECT factor IS NULL FROM public.executie_oferta_deviz WHERE obiect_cod = '0003' LIMIT 1`), 'incomplet cu motiv = confirmat, fără factor')
    x = await surse(db, U.viewer, 1)
    ok(x.r?.devize?.filter(d => d.obiect_cod === '0002').length === 1 && x.r.devize.some(d => d.obiect_cod === '0003' && d.incomplet_acceptat === true), 'surse: devizele loturilor active')
    // obiectul reconfirmat direct prin RPC-ul bazei (fără lot): totalurile vechi nu mai apar
    const LD = lotOferta({ obiect: '0003', sare: 'direct', devize: [['D01', 1]] })
    x = await rpc(db, U.editor, `public.fn_rest_decontat_confirma_baza(1, 'contract_initial', NULL, NULL, 'lista_completa', NULL, $1, $2::jsonb, true)`, [LD.amprenta, JSON.stringify(LD.linii)])
    ok(!x.err, 'obiectul 0003 reconfirmat direct (calea bazei)' + (x.err ? ': ' + x.msg : ''))
    x = await surse(db, U.viewer, 1)
    ok(!x.r?.devize?.some(d => d.obiect_cod === '0003'), 'surse: devizele lotului 0003 nu mai apar (liniile lui nu mai sunt în bază)')
    const k2 = await val(db, `SELECT public.fn_rest_decontat_cheie('0002', NULL, NULL, NULL)`)
    ok(x.r?.loturi?.filter(l => l.obiect_k === k2).map(l => l.activ).join(',') === 'false,true' && x.r.loturi.every(l => /^[0-9a-f]{64}$/.test(l.amprenta)),
      'surse: loturile obiectului, inclusiv cel retras, cu amprenta (reconcilierea ecranului)')

    // ── pct. 4: egalitățile financiare pe server; paritatea cu reconciliereDeviz din ecran pe același tabel de cazuri ──
    const B = { complet: true, probleme: 0, articole: 3, valoare_articole: 600, total_directe: 610, alte_directe: 10, alte_randuri: 1, indirecte: 20, profit: 30, total_general: 660 }
    const CAZURI = [
      ['bun', B, true], ['total general 1.000.000', { ...B, total_general: 1000000 }, false],
      ['directe +0,02 (toleranța 5 bani)', { ...B, total_directe: 610.02, total_general: 660.02 }, true],
      ['directe +0,06', { ...B, total_directe: 610.06, total_general: 660.06 }, false],
      ['general +0,03 (la limită)', { ...B, total_general: 660.03 }, true], ['general +0,04', { ...B, total_general: 660.04 }, false],
      ['alte fără rânduri', { ...B, alte_randuri: 0 }, false], ['rânduri alte fără valoare', { ...B, alte_directe: null, total_directe: 600, total_general: 650 }, false],
      ['citire incompletă', { ...B, complet: false, probleme: 1 }, false], ['indirecte lipsă', { ...B, indirecte: null }, false],
      ['articole 0', { ...B, valoare_articole: 0, total_directe: 10, total_general: 60 }, false],
      ['500 articole, directe +1,00', { ...B, articole: 500, total_directe: 611, total_general: 661 }, true],
      ['500 articole, directe +1,01', { ...B, articole: 500, total_directe: 611.01, total_general: 661.01 }, false],
      ['fără alte, directe = articole', { ...B, alte_directe: null, alte_randuri: 0, total_directe: 600, total_general: 650 }, true],
    ]
    const par = []
    for (const [n, d, astept] of CAZURI) {
      const sv = await val(db, 'SELECT public.fn_executie_jurnal_deviz_reconciliat($1::jsonb, $2::numeric) AS r', [JSON.stringify(d), d.valoare_articole])
      const js = reconciliereDeviz(d).reconciliat
      if (sv !== astept || js !== astept) par.push(`${n}: server ${sv}, ecran ${js}, așteptat ${astept}`)
    }
    ok(par.length === 0, `paritate server / ecran pe ${CAZURI.length} cazuri de reconciliere` + (par.length ? ': ' + par.join('; ') : ''))
    // totalul general 1.000.000 pe un deviz citit complet: motiv obligatoriu, factor necunoscut, reconciliat = false
    const LG = lotOferta({ obiect: '0006', devize: [['D01', 2]], sare: 'g' }); LG.devize[0].total_general = 1000000
    x = await oferta(db, U.editor, 1, LG)
    ok(x.hint === 'incomplet_fara_motiv' && JSON.parse(x.detail || '{}').devize?.[0] === 'D01', 'total general care nu se leagă (citire completă) fără motiv = refuz, cu devizul numit')
    x = await oferta(db, U.editor, 1, { ...LG, motiv: 'totalul general din fisier e gresit, verificat cu oferta semnata' })
    ok(x.r?.incomplet === true && await val(db, `SELECT (factor IS NULL AND NOT reconciliat)::text FROM public.executie_oferta_deviz WHERE obiect_cod = '0006'`) === 'true',
      'cu motiv: confirmat, nereconciliat, fără factor')
    x = await oferta(db, U.editor, 1, (() => { const l = lotOferta({ obiect: '0007', devize: [['D01', 1]], sare: 'ar' }); delete l.devize[0].alte_randuri; return l })())
    ok(x.hint === 'devize_forma', 'deviz fără numărul rândurilor „alte” = refuz de formă')

    // ── pct. 3: NR / NCS / AA citite SEPARAT din sursele lor; ofertă 10, NR −15, AA +5 = renunțat (nu „AA −10”) ──
    const L4 = lotOferta({ obiect: '0004', devize: [['D01', 2]], sare: 'm' }) // TSA01A1 10 MC, GC01 20 MC
    x = await oferta(db, U.owner, 1, L4); ok(x.r?.deja === false, 'oferta obiectului 0004' + (x.err ? ': ' + x.msg : ''))
    const linie = (cod, nr, cant) => ({ obiect_cod: '0004', obiect_nume: 'TRONSON 0004', deviz_cod: 'D01', deviz_nume: '4.1.1/1 Lucrari D01', nr, cod, denumire: 'Articol ' + cod,
      um: 'MC', cantitate: cant, pret_unitar: 10, valoare: cant * 10, tip_rand: 'articol' })
    await db.exec(`RESET ROLE; INSERT INTO public.executie_note_modificare (proiect_id, tip, numar, data_aprobare) VALUES (1, 'NR', 'NR-1', DATE '2026-10-01'), (1, 'NR', 'NR-NEAPROBAT', NULL);
      INSERT INTO public.executie_acte_aditionale (proiect_id, numar_act, data_semnare, activ) VALUES (1, 'AA-1', DATE '2026-11-01', true), (1, 'AA-LC', DATE '2026-12-01', true)`)
    const nrId = await val(db, `SELECT id FROM public.executie_note_modificare WHERE numar = 'NR-1'`)
    const aaId = await val(db, `SELECT id FROM public.executie_acte_aditionale WHERE numar_act = 'AA-1'`)
    x = await rpc(db, U.owner, `public.fn_rest_decontat_confirma_baza(1, 'nota_renuntare', NULL, $1::bigint, 'diferente', NULL, $2, $3::jsonb, false)`,
      [nrId, sha('nr1'), JSON.stringify([linie('TSA01A1', '001', -15)])])
    ok(!x.err, 'nota de renunțare NR-1 (−15 MC pe TSA01A1) confirmată în bază' + (x.err ? ': ' + x.msg : ''))
    x = await rpc(db, U.owner, `public.fn_rest_decontat_confirma_baza(1, 'act_aditional', $1::bigint, NULL, 'diferente', NULL, $2, $3::jsonb, false)`,
      [aaId, sha('aa1'), JSON.stringify([linie('TSA01A1', '001', 5), linie('NOU01', '003', 7)])])
    ok(!x.err, 'actul adițional AA-1 (+5 MC pe TSA01A1, articol nou NOU01 7 MC) confirmat în bază' + (x.err ? ': ' + x.msg : ''))
    x = await surse(db, U.viewer, 1)
    const mods = (x.r?.modificari || []).filter(m => m.cheie.startsWith('0004|'))
    const t1 = mods.find(m => /TSA01A1/.test(m.cheie)), n1 = mods.find(m => /NOU01/.test(m.cheie))
    ok(mods.length === 2 && t1?.separat === true && Number(t1.nr) === -15 && Number(t1.aa) === 5 && Number(t1.ncs) === 0 && t1.nou === false,
      'surse.modificari: TSA01A1 separat pe surse — NR −15, AA +5, NCS 0 (GC01 fără modificări nu apare): ' + JSON.stringify(t1))
    ok(n1?.separat === true && n1.nou === true && Number(n1.aa) === 7 && n1.articol?.cod === 'NOU01' && n1.articol.um === 'MC',
      'surse.modificari: articolul nou din AA, cu datele lui: ' + JSON.stringify(n1))
    // ecranul: revizuit TSA01A1 = 10 − 15 + 5 = 0, cu NR − 15 → „renunțat”; NOU01 intră în comparație cu revizuit 7
    // (obiectele sintetice au toate devizul D01: comparația se face pe un singur obiect, altfel codul de deviz e dublu și nu se folosește)
    const peObiect = (sx, ob) => ({ oferte: sx.oferte.filter(o => o.obiect_cod === ob), situatii: sx.situatii, modificari: (sx.modificari || []).filter(m => m.cheie.startsWith(ob + '|')) })
    const sc = sursePentruComparatie(x.r)
    const rez = comparaLaData({ ...peObiect(sc, '0004'), legare: null, data: '2026-12-31' })
    const aT = rez.articole.find(a => /^0004\|D01\|TSA01A1/.test(a.cheie)), aN = rez.articole.find(a => /^0004\|D01\|NOU01/.test(a.cheie))
    ok(rez.articole.length === 3 && aT?.revizuit === 0 && aT.nr_cant === -15 && aT.aa_cant === 5 && aN?.revizuit === 7 && aN.aa_cant === 7 && aN.cantitate_oferta === 0,
      `comparația: TSA01A1 revizuit 0 (NR −15, AA +5), NOU01 revizuit 7 (${rez.articole.length} articole; ${aT?.revizuit}/${aT?.nr_cant}/${aT?.aa_cant}, ${aN?.revizuit})`)
    const mdb = modificariDinBaza(x.r.modificari).filter(m => m.cheie.startsWith('0004|')).map(m => `${m.cheie}:${m.tip}:${m.cantitate}`).sort()
    ok(JSON.stringify(mdb) === JSON.stringify(['0004|D01|NOU01:AA:7', '0004|D01|TSA01A1:AA:5', '0004|D01|TSA01A1:NR:-15']),
      'modificariDinBaza: NR −15 și AA +5 separat, nu diferența netă: ' + JSON.stringify(mdb))
    // AA „listă completă” pe obiectul 0005: NR / NCS / AA nu se pot separa = necunoscut, cu motivul
    const L5 = lotOferta({ obiect: '0005', devize: [['D01', 2]], sare: 'lc' })
    x = await oferta(db, U.owner, 1, L5); ok(x.r?.deja === false, 'oferta obiectului 0005' + (x.err ? ': ' + x.msg : ''))
    const aaLc = await val(db, `SELECT id FROM public.executie_acte_aditionale WHERE numar_act = 'AA-LC'`)
    x = await rpc(db, U.owner, `public.fn_rest_decontat_confirma_baza(1, 'act_aditional', $1::bigint, NULL, 'lista_completa', NULL, $2, $3::jsonb, false)`,
      [aaLc, sha('aalc'), JSON.stringify([{ ...linie('TSA01A1', '001', 12), obiect_cod: '0005', obiect_nume: 'TRONSON 0005' }])])
    ok(!x.err, 'AA „listă completă” pe 0005 confirmat' + (x.err ? ': ' + x.msg : ''))
    x = await surse(db, U.viewer, 1)
    const m5 = (x.r?.modificari || []).filter(m => m.cheie.startsWith('0005|'))
    ok(m5.length === 2 && m5.every(m => m.separat === false && m.motiv === 'lista_completa'),
      'AA „listă completă”: toate cheile obiectului = neseparate (lista_completa): ' + JSON.stringify(m5.map(m => [m.cheie, m.motiv])))
    const rez5 = comparaLaData({ ...peObiect(sursePentruComparatie(x.r), '0005'), legare: null, data: '2026-12-31' })
    const a5 = rez5.articole.filter(a => a.cheie.startsWith('0005|'))
    ok(a5.length === 2 && a5.every(a => a.revizuit === null && a.incert && a.revizuit_incert.some(t => /listă completă/.test(t))),
      'comparația: revizuitul obiectului 0005 necunoscut (incert, cu motivul), nu dedus: ' + JSON.stringify(a5.map(a => [a.cheie, a.revizuit, a.revizuit_incert])))
    // nota neaprobată nu intră (nici în bază, nici în modificări)
    ok(!JSON.stringify(x.r.modificari).includes('NR-NEAPROBAT'), '(nota neaprobată nu apare)')

    // ── r3 (#1570, pct. 1): PREȚUL articolului nou în același UM cu cantitățile, cap-coadă (BD → ecran → export). NCS aprobată cu articolul
    // nou N2 scris ca 2 × „100 MC” la 5.000 lei = 10.000 lei. Așteptat (de mână): în bază 200 MC; serverul dă NCS 200 și prețul 50 lei / MC
    // (5.000 / 100), deci revizuit 200 × 50 = 10.000 lei (nu 200 × 5.000 = 1.000.000). Lucrat în jurnal în MC (100 + 50 = 150), decontat în
    // situație în „100 MC” (1 × 100 MC = 100 MC): decontat 5.000 lei, de facturat 50 MC = 2.500 lei.
    const L8 = lotOferta({ obiect: '0008', devize: [['D01', 1]], sare: 'pret' })
    x = await oferta(db, U.owner, 1, L8); ok(x.r?.deja === false, 'oferta obiectului 0008' + (x.err ? ': ' + x.msg : ''))
    await db.exec(`RESET ROLE; INSERT INTO public.executie_note_modificare (proiect_id, tip, numar, data_aprobare) VALUES (1, 'NCS', 'NCS-PRET', DATE '2026-10-02')`)
    const ncsId = await val(db, `SELECT id FROM public.executie_note_modificare WHERE numar = 'NCS-PRET'`)
    const N2 = { obiect_cod: '0008', obiect_nume: 'TRONSON 0008', deviz_cod: 'D01', deviz_nume: '4.1.1/1 Lucrari D01', nr: '002', cod: 'N2', denumire: 'Sapatura noua',
      um: '100 MC', cantitate: 2, pret_unitar: 5000, valoare: 10000, tip_rand: 'articol' }
    x = await rpc(db, U.owner, `public.fn_rest_decontat_confirma_baza(1, 'nota_comanda_suplimentara', NULL, $1::bigint, 'diferente', NULL, $2, $3::jsonb, false)`,
      [ncsId, sha('ncs-pret'), JSON.stringify([N2])])
    ok(!x.err, 'NCS-PRET (articol nou N2: 2 × 100 MC la 5.000) confirmată în bază' + (x.err ? ': ' + x.msg : ''))
    const bz = await q1(db, `SELECT um, cantitate, pret_unitar FROM public.fn_rest_decontat_baza_proiect(1) WHERE cheie LIKE '0008|%N2%'`)
    ok(bz?.um === 'MC' && Number(bz.cantitate) === 200 && Number(bz.pret_unitar) === 5000,
      `(baza 20270105a: 200 MC, dar prețul brut 5.000 / „100 MC” — de aceea nu se folosește direct: ${JSON.stringify(bz)})`)
    x = await surse(db, U.viewer, 1)
    const mN2 = (x.r?.modificari || []).find(m => m.cheie.startsWith('0008|') && /N2/.test(m.cheie))
    ok(mN2?.nou === true && mN2.separat === true && Number(mN2.ncs) === 200 && mN2.articol?.um === 'MC' && Number(mN2.articol?.pret_unitar) === 50
      && Number(mN2.ncs) * Number(mN2.articol.pret_unitar) === 10000,
      'surse.modificari: articolul nou N2 în MC — NCS 200, prețul 50 lei / MC, 200 × 50 = 10.000 lei (valoarea actului): ' + JSON.stringify(mN2))
    const s8 = sursePentruComparatie(x.r)
    const jr8 = { id: 1, fisier: 'j.xlsx', complet: true, probleme: [], grupuri: [{ id: 1, rand: 1, obiect_text: 'TRONSON 0008', obiect_nr: 8, stadiu_text: 'D01 Lucrari', deviz_cod: 'D01', capitol: null }],
      articole: [{ rand: 2, grup: 1, obiect_text: 'TRONSON 0008', obiect_nr: 8, stadiu_text: 'D01 Lucrari', deviz_cod: 'D01', capitol: null, pozitie: 2, cod: 'N2', faza: null,
        denumire: 'Sapatura noua', um: 'MC', cantitate_oferta: 0, nr_renuntare: null, ncs: null, revizuit: null, realizat_excel: null, context_incert: false, incert: [], necitite: {},
        zile: [['2026-10-05', 100], ['2026-10-20', 50]] }] }
    const of8 = s8.oferte.filter(o => o.obiect_cod === '0008')
    const sit8 = [{ eticheta: 'situația 1', complet: true, devize: [{ deviz_cod: 'D01', luna: 10, an: 2026,
      linii: [{ obiect_cod: '0008', deviz_cod: 'D01', nr: '002', cod: 'N2', um: '100 MC', cantitate: 1, cheie: mN2?.cheie, tip_rand: 'articol' }] }] }]
    const rez8 = comparaLaData({ oferte: of8, legare: legaJurnalOferta(jr8, of8), situatii: sit8,
      modificari: (s8.modificari || []).filter(m => m.cheie.startsWith('0008|')), data: '2026-10-31' })
    const aN2 = rez8.articole.find(a => a.cheie === mN2?.cheie)
    const totN2 = aN2 ? [aN2.um, aN2.pret_unitar, aN2.revizuit, aN2.lucrat, aN2.decontat, aN2.nefacturat, aN2.valoare_nefacturata] : null
    ok(JSON.stringify(totN2) === JSON.stringify(['MC', 50, 200, 150, 100, 50, 2500]),
      'comparația: N2 revizuit 200 MC × 50, lucrat 150 MC (jurnal în MC), decontat 100 MC (situație în 100 MC), de facturat 50 MC = 2.500 lei: ' + JSON.stringify(totN2))
    const vN2 = [rez8.totaluri.proiect.valoare_revizuita + rez8.totaluri.proiect.valoare_revizuita_incert, rez8.totaluri.proiect.valoare_decontata + rez8.totaluri.proiect.valoare_decontata_incert]
    // articolele ofertei 0008: TSA01A1 10 MC × 10 = 100 lei revizuit, nedecontat; N2: 10.000 / 5.000
    ok(JSON.stringify(vN2) === JSON.stringify([10100, 5000]), 'totalurile obiectului: revizuit 10.000 + 100 = 10.100 lei, decontat 5.000 lei (nu 1.000.000): ' + JSON.stringify(vN2))
    const rx = randArticol(aN2 || {})
    ok(rx[6] === 'MC' && rx[7] === 50, 'exportul .xlsx: UM „MC” și prețul 50 pe rândul articolului nou: ' + JSON.stringify(rx.slice(6, 8)))
  }

  // ── t3: volumul ──
  if (ruleaza('t3')) {
    console.log('t3 volumul')
    const arts = []
    for (let i = 1; i <= 5000; i++) arts.push(articol(i, i % 3 ? 'TSA01A1' : 'GC01', i <= 2500 ? [['2026-11-01', 1], ['2026-11-02', 2], ['2026-11-03', 3], ['2026-11-04', 4]] : [], { cheie_jurnal: `v|${i}` }))
    const t0 = Date.now()
    const x = await confirma(db, U.owner, 2, randomUUID(), await val(db, 'SELECT id FROM public.executie_jurnal_versiune WHERE proiect_id = 2 AND activ'),
      jurnal(arts, { acceptari: { potrivire_motiv: 'test volum', diferente: null } }))
    const dt = Date.now() - t0
    const dif = x.hint === 'diferente' ? JSON.parse(x.detail).diferente : null
    const y = dif == null ? x : await confirma(db, U.owner, 2, randomUUID(), await val(db, 'SELECT id FROM public.executie_jurnal_versiune WHERE proiect_id = 2 AND activ'),
      jurnal(arts, { acceptari: { potrivire_motiv: 'test volum', diferente: dif } }))
    ok(y.r?.articole === 5000 && y.r.celule === 10000, `5.000 de articole / 10.000 de celule într-un apel (${dt} ms PGlite)` + (y.err ? ': ' + y.msg : ''))
    const s = await surse(db, U.owner, 2)
    ok(s.r?.jurnal?.articole?.length === 5000 && JSON.stringify(s.r).length < 4e6, `surse: 5.000 de articole într-un răspuns (${Math.round(JSON.stringify(s.r || {}).length / 1024)} KiB)`)
    const arts2 = [...arts, articol(5001, 'X', [], { cheie_jurnal: 'v|5001' })]
    const z = await confirma(db, U.owner, 2, randomUUID(), null, jurnal(arts2)); ok(z.hint === 'parametri', 'peste 5.000 de articole = refuz')
  }

  // ── t4: revenirea ──
  if (ruleaza('t4')) {
    console.log('t4 revenirea')
    ok(/exista date confirmate/.test(String(await eroare(revino(db, REVX)))), 'revenirea cu date = refuz, nimic schimbat')
    ok(await val(db, `SELECT to_regclass('public.executie_jurnal_versiune') IS NOT NULL`), '(tabelele rămân)')
    await db.close()
    const d2 = await bazaA()
    const inainte = await CATALOG(d2)
    await aplicaMig(d2)
    ok(/garda start invalida/.test(String(await eroare(revino(d2, REVX, { marcaj: false })))), 'revenirea fără marcaj = refuz')
    const d3 = await bazaA()
    await aplicaMig(d3)
    await d3.exec(`RESET ROLE; CREATE OR REPLACE FUNCTION public.fn_executie_jurnal_cod(p text) RETURNS text LANGUAGE sql IMMUTABLE SET search_path = public, pg_temp AS $fn$ SELECT upper(p) $fn$`)
    ok(/fn_executie_jurnal_cod|nu e cea pusa/.test(String(await eroare(revino(d3, REVX)))), 'o funcție schimbată după migrare = revenirea refuză')
    await d3.close(); await d2.close()
    const d4 = await bazaA()
    const c0 = await CATALOG(d4)
    await aplicaMig(d4)
    const e = await eroare(revino(d4, REVX))
    ok(e === null, 'revenirea pe baza fără date trece' + (e ? ': ' + e : ''))
    ok(await CATALOG(d4) === c0 && c0 === inainte, 'după revenire: catalogul identic cu cel dinainte de migrare')
    ok(await eroare(aplicaMig(d4)) === null, 're-aplicarea după revenire trece')
    await d4.close()
    db = await bazaA(); await aplicaMig(db)
  }

  // ── t5: mutanți ──
  if (ruleaza('t5')) {
    console.log('t5 mutanți')
    const M = [
      // DUPĂ revocările migrării (înaintea lor ar fi șters de REVOKE ALL și mutantul n-ar schimba nimic)
      ['GRANT pe tabel pentru anon', [['-- ── 10. Postconditii', 'GRANT SELECT ON public.executie_oferta_lot TO anon;\n-- ── 10. Postconditii']], 'post'],
      ['EXECUTE pe funcția de refuz pentru authenticated', [['GRANT EXECUTE ON FUNCTION public.fn_executie_jurnal_stare(bigint),', 'GRANT EXECUTE ON FUNCTION public.fn_executie_jurnal_refuz(text, text, text, jsonb), public.fn_executie_jurnal_stare(bigint),']], 'post'],
      ['politica de citire deschisă', [["CREATE POLICY executie_jurnal_versiune_citire ON public.executie_jurnal_versiune FOR SELECT TO authenticated\n  USING (fn_rest_decontat_drept(proiect_id, 'citire'::text));", 'CREATE POLICY executie_jurnal_versiune_citire ON public.executie_jurnal_versiune FOR SELECT TO authenticated\n  USING (true);']], 'post'],
      ['trigger-ul de gardă scos', [['CREATE TRIGGER executie_jurnal_cantitate_garda BEFORE INSERT OR UPDATE OR DELETE ON public.executie_jurnal_cantitate FOR EACH ROW EXECUTE FUNCTION public.trg_executie_jurnal_garda();\n', '']], 'post'],
      ['lock_timeout scos de pe confirmare', [["LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public, pg_temp SET lock_timeout = '5s' AS $fn$\nDECLARE\n  v_uid uuid := auth.uid(); v_md5 text; v_ex record;", "LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public, pg_temp AS $fn$\nDECLARE\n  v_uid uuid := auth.uid(); v_md5 text; v_ex record;"]], 'post'],
      // pct. 8: forma veche a marcajului (set_config într-o funcție expusă) = prinsă de postcondiția porții 0e a migrării
      ['marcajul prin set_config (forma veche, pica poarta 0e)', [["  SET LOCAL gazpet.executie_jurnal_scriere = 'fn_executie_jurnal_confirma';",
        "  PERFORM set_config('gazpet.executie_jurnal_scriere', 'fn_executie_jurnal_confirma', true);"]], 'post'],
      ['EXECUTE dat clienților pe calculul modificărilor', [['GRANT EXECUTE ON FUNCTION public.fn_executie_jurnal_stare(bigint),', 'GRANT EXECUTE ON FUNCTION public.fn_executie_jurnal_modificari(bigint), public.fn_executie_jurnal_stare(bigint),']], 'post'],
    ]
    for (const [nume, lista, tip] of M) {
      const d = await bazaA()
      let e
      try { e = await eroare(aplicaMig(d, mutant(MIG, lista))) } catch (x) { e = 'mutant invalid: ' + x.message }
      ok(tip === 'post' ? /20270402a post|mutant invalid/.test(String(e)) && !/mutant invalid/.test(String(e)) : e !== null, `mutant „${nume}”: prins (${String(e).slice(0, 80)})`)
      await d.close()
    }
    // mutanți de comportament (trec de postcondiții doar dacă amprenta structurii nu-i vede: corpul funcției nu intră în structură)
    const B = [
      ['CAS scos', [["  IF (CASE WHEN FOUND THEN v_act.id END) IS DISTINCT FROM p_activa_anterioara THEN", "  IF false THEN"]],
        async d => { await confirma(d, U.owner, 1, randomUUID(), null, jurnal(ART1, { acceptari: { potrivire_motiv: 'm' } })); const x = await confirma(d, U.owner, 1, randomUUID(), null, jurnal(ART1, { sare: 'b', acceptari: { potrivire_motiv: 'm' } })); return x.hint === 'conflict' }],
      ['dreptul reverificat scos', [["  IF NOT FOUND OR NOT public.fn_rest_decontat_drept(p_proiect, 'confirmare') THEN\n    PERFORM public.fn_executie_jurnal_refuz('42501', 'drept', 'proiectul nu exista sau nu ai drept sa confirmi jurnalul');", "  IF false THEN\n    PERFORM 1;"],
        ["  IF NOT public.fn_rest_decontat_drept(p_proiect, 'confirmare') THEN\n    PERFORM public.fn_executie_jurnal_refuz('42501', 'drept', 'proiectul nu exista sau nu ai drept sa confirmi jurnalul');", "  IF false THEN\n    PERFORM 1;"]],
        async d => (await confirma(d, U.viewer, 1, randomUUID(), null, jurnal(ART1, { acceptari: { potrivire_motiv: 'm' } }))).err === '42501'],
      ['dreptul de citire scos din surse', [["DECLARE v jsonb;\nBEGIN\n  IF auth.uid() IS NULL OR NOT public.fn_rest_decontat_drept(p_proiect, 'citire') THEN", "DECLARE v jsonb;\nBEGIN\n  IF false THEN"]],
        async d => (await surse(d, U.strain, 1)).err === '42501' && (await surse(d, U.restrans, 1)).err === '42501'],
      ['pragul diferențelor de 0,0005 scos', [["abs(coalesce(n.cantitate, 0) - coalesce(o.cantitate, 0)) > 0.0005", "abs(coalesce(n.cantitate, 0) - coalesce(o.cantitate, 0)) > 1000"]],
        async d => { const a = await confirma(d, U.owner, 1, randomUUID(), null, jurnal(ART1, { acceptari: { potrivire_motiv: 'm' } })); const x = await confirma(d, U.owner, 1, randomUUID(), a.r?.id, jurnal(ART1.map(q => ({ ...q, zile: q.zile.map(z => [z[0], z[1] + 1]) })), { acceptari: { potrivire_motiv: 'm' } })); return x.hint === 'diferente' }],
      // pct. 4: serverul ar crede ecranul (doar complet / probleme) → totalul general greșit trece fără motiv
      ['egalitățile financiare scoase de pe server', [['    SELECT (p->>\'complet\')::boolean IS TRUE AND (p->>\'probleme\')::integer = 0\n           AND p_suma > 0', '    SELECT (p->>\'complet\')::boolean IS TRUE AND (p->>\'probleme\')::integer = 0\n           OR p_suma > 0']],
        async d => { const l = lotOferta({ obiect: '0006', devize: [['D01', 2]], sare: 'mg' }); l.devize[0].total_general = 1000000; return (await oferta(d, U.owner, 1, l)).hint === 'incomplet_fara_motiv' }],
      ['toleranța totalului general scoasă', [['           AND abs(x.tg - (x.td + x.ind + x.prof)) <= 0.03', '           AND abs(x.tg - (x.td + x.ind + x.prof)) <= 1000000000']],
        async d => { const l = lotOferta({ obiect: '0006', devize: [['D01', 2]], sare: 'mt' }); l.devize[0].total_general = 1000000; return (await oferta(d, U.owner, 1, l)).hint === 'incomplet_fara_motiv' }],
      // pct. 3: AA „listă completă” neobservat → delte false (revizuit dedus) în loc de necunoscut
      ['lista completă ignorată în modificări', [["               WHEN EXISTS (SELECT 1 FROM lc WHERE lc.obiect_k = k.obiect_k) THEN 'lista_completa'\n", '']],
        async d => {
          await oferta(d, U.owner, 1, lotOferta({ obiect: '0005', devize: [['D01', 2]], sare: 'mlc' }))
          await d.exec(`RESET ROLE; INSERT INTO public.executie_acte_aditionale (proiect_id, numar_act, data_semnare, activ) VALUES (1, 'AA-M', DATE '2026-12-01', true)`)
          const aa = await val(d, `SELECT id FROM public.executie_acte_aditionale WHERE numar_act = 'AA-M'`)
          await rpc(d, U.owner, `public.fn_rest_decontat_confirma_baza(1, 'act_aditional', $1::bigint, NULL, 'lista_completa', NULL, $2, $3::jsonb, false)`,
            [aa, sha('mlc'), JSON.stringify([{ obiect_cod: '0005', deviz_cod: 'D01', nr: '001', cod: 'TSA01A1', denumire: 'x', um: 'MC', cantitate: 12, pret_unitar: 10, valoare: 120, tip_rand: 'articol' }])])
          const m = (await surse(d, U.owner, 1)).r?.modificari || []
          // fără ramura lista_completa, verificarea sumelor le prinde tot ca neseparate (apărare dublă), dar cu motivul greșit pentru om
          return m.length === 2 && m.every(x => x.separat === false && x.motiv === 'lista_completa')
        }],
      // r3 pct. 1: prețul brut al bazei (UM-ul actului) lângă cantitatea normalizată = 200 MC × 5.000 → prins
      ['prețul articolului nou luat brut din bază', [['THEN (m.s).pret_n END,', 'THEN (m.b).pret_unitar END,']],
        async d => {
          await oferta(d, U.owner, 1, lotOferta({ obiect: '0008', devize: [['D01', 1]], sare: 'mp' }))
          await d.exec(`RESET ROLE; INSERT INTO public.executie_note_modificare (proiect_id, tip, numar, data_aprobare) VALUES (1, 'NCS', 'NCS-M', DATE '2026-10-02')`)
          const n = await val(d, `SELECT id FROM public.executie_note_modificare WHERE numar = 'NCS-M'`)
          await rpc(d, U.owner, `public.fn_rest_decontat_confirma_baza(1, 'nota_comanda_suplimentara', NULL, $1::bigint, 'diferente', NULL, $2, $3::jsonb, false)`,
            [n, sha('ncs-m'), JSON.stringify([{ obiect_cod: '0008', deviz_cod: 'D01', nr: '002', cod: 'N2', denumire: 'x', um: '100 MC', cantitate: 2, pret_unitar: 5000, valoare: 10000, tip_rand: 'articol' }])])
          const m = ((await surse(d, U.owner, 1)).r?.modificari || []).find(x => /N2/.test(x.cheie))
          return Number(m?.articol?.pret_unitar) === 50 && Number(m.ncs) === 200
        }],
      // r3 pct. 1: prețul ales din alt rând decât cel al bazei (ordinea inversată) → paritatea cu baza îl face necunoscut, nu greșit
      // r4 (#1570): refuzul legăturilor scos → cascada șterge în tăcere legătura din grafic; prins (refuzul lipsește / legătura dispare)
      ['refuzul legăturilor graficului scos', [['  IF v_leg > 0 THEN\n    PERFORM public.fn_executie_jurnal_refuz', '  IF false THEN\n    PERFORM public.fn_executie_jurnal_refuz']],
        async d => {
          const l = lotOferta({ obiect: '0009', devize: [['D01', 2]], sare: 'ml' })
          await oferta(d, U.owner, 1, l)
          const a = await val(d, `SELECT min(id) FROM public.proiect_articole WHERE proiect_id = 1 AND fisier_amprenta = $1`, [l.amprenta])
          const act = await leaga(d, 1, a)
          const x = await oferta(d, U.owner, 1, { ...lotOferta({ obiect: '0009', devize: [['D01', 1]], sare: 'ml2' }), inlocuieste: true })
          return x.hint === 'activitati_legate' && await val(d, 'SELECT count(*) FROM public.proiect_activitate_coduri WHERE activitate_id = $1', [act]) == 1
        }],
      // r4: refuzul legăturilor pe ALT obiect decât cel înlocuit (predicatul greșit) → legătura obiectului înlocuit se pierde; prins
      ['legăturile numărate pe alt obiect', [["     AND public.fn_rest_decontat_cheie(a.obiect_cod::text, NULL, NULL, NULL) = v_ob[1];\n  IF v_leg > 0 THEN",
        "     AND public.fn_rest_decontat_cheie(a.obiect_cod::text, NULL, NULL, NULL) <> v_ob[1];\n  IF v_leg > 0 THEN"]],
        async d => {
          const l = lotOferta({ obiect: '0009', devize: [['D01', 2]], sare: 'mo2' })
          await oferta(d, U.owner, 1, l)
          const a = await val(d, `SELECT min(id) FROM public.proiect_articole WHERE proiect_id = 1 AND fisier_amprenta = $1`, [l.amprenta])
          const act = await leaga(d, 1, a)
          const x = await oferta(d, U.owner, 1, { ...lotOferta({ obiect: '0009', devize: [['D01', 1]], sare: 'mo3' }), inlocuieste: true })
          return x.hint === 'activitati_legate' && await val(d, 'SELECT count(*) FROM public.proiect_activitate_coduri WHERE activitate_id = $1', [act]) == 1
        }],
      ['rândul prețului ales invers față de bază', [['(array_agg(r2.pret_unitar / f.factor ORDER BY r2.data_doc DESC, r2.moment DESC, r2.id DESC)', '(array_agg(r2.pret_unitar / f.factor ORDER BY r2.data_doc, r2.moment, r2.id)'],
        ['(array_agg(r2.pret_unitar ORDER BY r2.data_doc DESC, r2.moment DESC, r2.id DESC)', '(array_agg(r2.pret_unitar ORDER BY r2.data_doc, r2.moment, r2.id)']],
        async d => {
          await oferta(d, U.owner, 1, lotOferta({ obiect: '0008', devize: [['D01', 1]], sare: 'mo' }))
          await d.exec(`RESET ROLE; INSERT INTO public.executie_note_modificare (proiect_id, tip, numar, data_aprobare) VALUES (1, 'NCS', 'NCS-A', DATE '2026-10-02'), (1, 'NCS', 'NCS-B', DATE '2026-10-09')`)
          const lin = (pret) => [{ obiect_cod: '0008', deviz_cod: 'D01', nr: '002', cod: 'N2', denumire: 'x', um: '100 MC', cantitate: 1, pret_unitar: pret, valoare: pret, tip_rand: 'articol' }]
          for (const [nr, pret] of [['NCS-A', 5000], ['NCS-B', 6000]]) {
            const n = await val(d, `SELECT id FROM public.executie_note_modificare WHERE numar = $1`, [nr])
            await rpc(d, U.owner, `public.fn_rest_decontat_confirma_baza(1, 'nota_comanda_suplimentara', NULL, $1::bigint, 'diferente', NULL, $2, $3::jsonb, false)`, [n, sha(nr), JSON.stringify(lin(pret))])
          }
          const m = ((await surse(d, U.owner, 1)).r?.modificari || []).find(x => /N2/.test(x.cheie))
          return Number(m?.articol?.pret_unitar) === 60 // ultimul act (NCS-B, 6.000 / 100 MC), ca baza
        }],
    ]
    for (const [nume, lista, prinde] of B) {
      const d = await bazaA()
      let prins
      try {
        const t = mutant(MIG, lista)
        const e = await eroare(aplicaMig(d, t))
        prins = e !== null ? 'post' : (await prinde(d)) ? null : 'comportament'
        // testul comportamentului pe migrarea ORIGINALĂ trebuie să treacă (altfel mutantul e prins din motive greșite)
        const d0 = await bazaA(); await aplicaMig(d0); const bun = await prinde(d0); await d0.close()
        ok(prins !== null && bun, `mutant „${nume}”: prins (${prins}); pe migrarea originală testul trece (${bun})`)
      } catch (x) { ok(false, `mutant „${nume}”: ${x.message}`) }
      await d.close()
    }
  }

  // ── t6: proba clonei (supabase/tests/…_clona.sql) pe PGlite, cu constrângerile producției doar în tranzacția ei; + mutanți de drept pe care
  //    proba TREBUIE să-i pice (dacă trec, proba clonei nu dovedește nimic pe acel drept) ──
  if (ruleaza('t6')) {
    console.log('t6 proba clonei')
    const CLONA = citeste(`supabase/tests/${NUME}_clona.sql`)
    const CONSTR = citeste('scripts/pglite/fixturi/executie_constrangeri_productie.sql')
    const m = /^BEGIN;/m.exec(CLONA)
    const TEXT = CLONA.slice(0, m.index + 6) + '\n' + CONSTR + '\n' + CLONA.slice(m.index + 6)
    const BLOCURI = ['fixturi ok', 't_catalog ok', 't_poarta_0e ok', 't_declansatoare ok', 't_sesiune ok', 't_stare (1/6) ok', 't_stare (2/6) ok', 't_stare (3/6) ok', 't_stare (4/6) ok', 't_stare (5/6) ok',
      't_stare (6/6) ok', 't_oferta (1/4) ok', 't_oferta (2/4) ok', 't_oferta (3/4) ok', 't_oferta (4/4) ok', 't_oferta (restrans viewer) ok',
      't_oferta_legaturi fixtura', 't_oferta_legaturi ok', 't_jurnal (1/4) ok',
      't_jurnal (2/4) ok', 't_jurnal (3/4) ok', 't_jurnal (4/4) ok', 't_citire (1/4) ok', 't_citire (2/4) ok', 't_citire (3/4) ok', 't_citire (4/4) ok',
      't_fara_identitate ok', 't_anon_service (1/2) ok', 't_anon_service (2/2) ok', 't_scriere_directa (1/2) ok', 't_scriere_directa (2/2) ok']
    // baza: scheletul + 20270105a + 20270402a, FĂRĂ datele sintetice ale celorlalte secțiuni (proba clonei își face fixturile)
    const bazaClona = async (mig = MIG) => {
      const d = await PGlite.create(); await d.exec(SCHELET); await caRunner(d, A, MIG_A_LOCAL, { plafon: true }); await d.exec(GARDA_ACCES); await aplicaMig(d, mig); return d
    }
    const ruleazaClona = async d => {
      const j = []
      try { await d.exec(TEXT, { onNotice: n => j.push(n.message) }); return { j, e: null } }
      catch (e) { try { await d.exec('ROLLBACK') } catch { /* anulată */ } return { j, e: e.message } }
    }
    const d = await bazaClona()
    const r = await ruleazaClona(d)
    const lipsa = BLOCURI.filter(b => !r.j.some(x => x.startsWith(b)))
    ok(r.e === null && lipsa.length === 0, `proba clonei: ${BLOCURI.length} blocuri ok` + (r.e ? ` — picată: ${r.e}` : '') + (lipsa.length ? ` — lipsă: ${lipsa.join(', ')}` : ''))
    ok(await val(d, `SELECT (SELECT count(*) FROM public.executie_jurnal_versiune) + (SELECT count(*) FROM public.executie_oferta_lot) + (SELECT count(*) FROM public.employees WHERE id > 9200)`) == 0,
      'proba clonei nu lasă nimic (ROLLBACK)')
    await d.close()
    // mutanții: postcondițiile migrării scoase (altfel refuză aplicarea), apoi dreptul slăbit → proba clonei trebuie să pice
    const iPost = MIG.indexOf('-- ── 10. Postconditii')
    const MUT = [
      ['citirea pe surse cu dreptul de confirmare scos (viewer-ul nu mai citește)', ["  IF auth.uid() IS NULL OR NOT public.fn_rest_decontat_drept(p_proiect, 'citire') THEN\n    PERFORM public.fn_executie_jurnal_refuz('42501', 'drept', 'nu ai drept de citire pe Rest de decontat pentru acest proiect');\n  END IF;\n  WITH jv",
        "  IF auth.uid() IS NULL OR NOT public.fn_rest_decontat_drept(p_proiect, 'confirmare') THEN\n    PERFORM public.fn_executie_jurnal_refuz('42501', 'drept', 'nu ai drept de citire pe Rest de decontat pentru acest proiect');\n  END IF;\n  WITH jv"]],
      ['oferta confirmată cu dreptul de citire', ["  IF NOT FOUND OR NOT public.fn_rest_decontat_drept(p_proiect, 'confirmare') THEN\n    PERFORM public.fn_executie_jurnal_refuz('42501', 'drept', 'proiectul nu exista sau nu ai drept sa confirmi oferta');",
        "  IF NOT FOUND OR NOT public.fn_rest_decontat_drept(p_proiect, 'citire') THEN\n    PERFORM public.fn_executie_jurnal_refuz('42501', 'drept', 'proiectul nu exista sau nu ai drept sa confirmi oferta');"],
        ["  IF NOT public.fn_rest_decontat_drept(p_proiect, 'confirmare') THEN\n    PERFORM public.fn_executie_jurnal_refuz('42501', 'drept', 'proiectul nu exista sau nu ai drept sa confirmi oferta');",
        "  IF NOT public.fn_rest_decontat_drept(p_proiect, 'citire') THEN\n    PERFORM public.fn_executie_jurnal_refuz('42501', 'drept', 'proiectul nu exista sau nu ai drept sa confirmi oferta');"]],
      ['SELECT pe tabele pentru anon', ['  public.executie_jurnal_cantitate TO authenticated;\n', '  public.executie_jurnal_cantitate TO authenticated, anon;\n']],
      ['politica cantităților fără drept', ["  USING (EXISTS (SELECT 1 FROM public.executie_jurnal_versiune v WHERE v.id = versiune_id AND fn_rest_decontat_drept(v.proiect_id, 'citire'::text)));",
        '  USING (true);']],
      // #8: marcajul scris cu set_config într-o funcție expusă = poarta 0e a runner-ului (t_poarta_0e) pică
      ['marcajul cu set_config în RPC-ul expus (runda 1)', ["  SET LOCAL gazpet.executie_jurnal_scriere = 'fn_executie_jurnal_confirma';",
        "  PERFORM set_config('gazpet.executie_jurnal_scriere', 'fn_executie_jurnal_confirma', true);"]],
      // garda care acceptă orice marcaj nenul (ca 'jurnal:' || txid din runda 1) = t_scriere_directa pică
      ['garda acceptă marcajul vechi', ["                              IN ('fn_executie_jurnal_confirma', 'fn_executie_jurnal_oferta_confirma');",
        "                              <> '';"]],
      // #4: sursele fără numărul rândurilor „alte directe” (ecranul nu mai poate reface reconcilierea) = t_citire pică
      ['sursele fără alte_randuri', ["'alte_directe', d.alte_directe, 'alte_randuri', d.alte_randuri,", "'alte_directe', d.alte_directe,"]],
      // r4: refuzul legăturilor graficului scos = t_oferta_legaturi pică (reconfirmarea trece și cascada șterge legătura)
      ['refuzul legăturilor graficului scos', ['  IF v_leg > 0 THEN\n    PERFORM public.fn_executie_jurnal_refuz', '  IF false THEN\n    PERFORM public.fn_executie_jurnal_refuz']],
    ]
    for (const [nume, ...lista] of MUT) {
      let dm
      try {
        const t = mutant(MIG.slice(0, iPost), lista) + '\n'
        dm = await bazaClona(t)
        const x = await ruleazaClona(dm)
        ok(x.e !== null, `t6 mutant „${nume}”: proba clonei pică` + (x.e ? ` (${x.e.slice(0, 120)})` : ' — NU a picat'))
      } catch (e) { ok(false, `t6 mutant „${nume}”: ${e.message}`) }
      if (dm) await dm.close()
    }
    // r3 (#1570, pct. 2): baza schimbată DUPĂ migrare (un declanșator în plus / corpul gărzii de acces schimbat / oprit) → t_declansatoare pică
    const DUPA = [
      ['declanșator suplimentar pe proiect_articole', `CREATE TRIGGER zz_suplimentar BEFORE UPDATE ON public.proiect_articole FOR EACH ROW EXECUTE FUNCTION public.fn_rest_decontat_articole_garda()`],
      ['corpul gărzii de acces schimbat', `UPDATE pg_catalog.pg_proc SET prosrc = prosrc || ' ' WHERE oid = 'public.fn_executie_acces_garda()'::regprocedure`],
      ['garda de acces oprită', `ALTER TABLE public.proiect_articole DISABLE TRIGGER trg_executie_acces_garda`],
      // r4: garda copil a legăturilor oprită / corpul ei schimbat / cheia legitimă cu altă acțiune / o cascadă în plus
      ['garda copil a legăturilor oprită', `ALTER TABLE public.proiect_activitate_coduri DISABLE TRIGGER trg_executie_acces_garda`],
      ['corpul gărzii copil schimbat', `UPDATE pg_catalog.pg_proc SET prosrc = prosrc || ' ' WHERE oid = 'public.fn_executie_acces_garda_copil()'::regprocedure`],
      ['cheia legăturilor cu ON DELETE SET NULL', `ALTER TABLE public.proiect_activitate_coduri DROP CONSTRAINT proiect_activitate_coduri_articol_id_fkey;
        ALTER TABLE public.proiect_activitate_coduri ADD CONSTRAINT proiect_activitate_coduri_articol_id_fkey FOREIGN KEY (articol_id) REFERENCES public.proiect_articole(id) ON DELETE SET NULL`],
      ['cascadă în plus spre proiect_articole', `CREATE TABLE public.test_cascada (id bigint PRIMARY KEY, articol_id bigint REFERENCES public.proiect_articole(id) ON DELETE CASCADE)`],
    ]
    for (const [nume, sql] of DUPA) {
      const dm = await bazaClona()
      await dm.exec('RESET ROLE; ' + sql)
      const x = await ruleazaClona(dm)
      ok(/t_declansatoare FAIL/.test(String(x.e)), `t6 „${nume}” după migrare: proba clonei pică în t_declansatoare (${String(x.e).slice(0, 120)})`)
      await dm.close()
    }
  }

  await db.close()
  console.log(`\n${nrOk} OK, ${esec} NU`)
  process.exit(esec ? 1 : 0)
}
main().catch(e => { console.error(e); process.exit(2) })
