// Proba LOCALA a migrarii 20270323a (tichetele automate ale raportului zilnic, pe server) pe PGlite 0.4.x - NU atinge nicio baza reala.
// Schelet minimal tip Supabase (roluri anon / authenticated / service_role BYPASSRLS, auth.uid() din request.jwt.claim.sub, privilegii
// implicite ALL in public) + tabelele citite / scrise de functie (profiles cu stegurile receive_tichete_*, sites, profile_sites, rapoarte_zilnice,
// tichete cu CHECK-ul real pe status + politicile reale + un inlocuitor al triggerului trg_tichete_numar si un trigger de notificare,
// tichete_asignati, tichete_default_responsabili, logistica_active / _probleme / _probleme_jurnal) + fn_raport_santier_drept VERBATIM din 20261208a.
// Asteptarile vin din regulile R1-R10 ale brief-ului (docs/RAPORT_ZILNIC_TICHETE.md) si din comportamentul ecranului de dinainte de #1046,
// nu din functia testata. Un singur SCENARIU (ruleaza) produce faptele F; t2-t6 le verifica una cate una, t7 il reia pe entitate_id text,
// t9 il reia pe fiecare mutant si cere ca faptele sa difere (sau aplicarea sa fie refuzata).
// Sectiuni: t0 runner + refuzuri (si triggerul de numar oprit / replica / pe instructiune / cu WHEN), t1 drepturi, t2 fluxul, t3 idempotenta,
// t4 regulile (si reluarea cu responsabilul la zi), t5 zi trecuta, t6 aprovizionare, t7 entitate_id text, t8 revenire (forma exacta, derive cu
// acelasi nume, lacatul ACCESS EXCLUSIVE din garda), t9 mutanti. Cursele intre doua sesiuni (cererea stearsa intre citire si lock, revenirea
// cat functia scrie) nu se pot juca pe o conexiune: scripts/probe/proba_20270323a_concurenta.sh (I3, I4) pe clona.
// Rulare (din radacina): npm install --prefix .tmp/pglite @electric-sql/pglite@0.4 && node scripts/pglite/test_raport_zilnic_tichete_local.mjs
import { readFileSync, existsSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { createHash } from 'node:crypto'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..')
const DIR = existsSync(join(ROOT, '.tmp/pglite/node_modules/@electric-sql/pglite')) ? join(ROOT, '.tmp/pglite') : ROOT
const { PGlite } = await import(pathToFileURL(join(DIR, 'node_modules/@electric-sql/pglite/dist/index.js')).href)
const citeste = f => readFileSync(join(ROOT, f), 'utf8').replace(/\r/g, '')
const NUME = '20270323a_raport_zilnic_tichete_rpc'
const MIG = citeste(`supabase/migrations/${NUME}.sql`)
const REV = citeste(`supabase/revenire/${NUME}_ROLLBACK.sql`)
const M08 = citeste('supabase/migrations/20261208a_executie_devize_tinte.sql')
const DREPT_SFARSIT = 'REVOKE ALL ON FUNCTION public.fn_raport_santier_drept(bigint) FROM PUBLIC, anon, authenticated, service_role;'
const DREPT = M08.slice(M08.indexOf('CREATE FUNCTION public.fn_raport_santier_drept'), M08.indexOf(DREPT_SFARSIT) + DREPT_SFARSIT.length)
if (!DREPT.startsWith('CREATE FUNCTION') || !DREPT.endsWith(DREPT_SFARSIT)) throw new Error('extragerea fn_raport_santier_drept a esuat')

let esec = 0, nrOk = 0
const ok = (cond, msg, detaliu) => { if (cond) { nrOk++; console.log('  OK  ' + msg) } else { esec++; console.log('  NU  ' + msg + (detaliu === undefined ? '' : '\n      -> ' + String(detaliu).slice(0, 600))) } }
const egal = (a, b) => JSON.stringify(a) === JSON.stringify(b)
const u = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const ID = { O: u(1), M: u(2), N: u(3), MEC: u(4), KOS: u(5) }

// schelet parametrizabil: tipul lui tichete.entitate_id (bigint in schelet, text ca varianta), triggerul de numar, tabelul responsabililor
const schelet = ({ entitate = 'bigint', trigger = true, responsabili = true } = {}) => `
CREATE ROLE anon NOLOGIN NOINHERIT; CREATE ROLE authenticated NOLOGIN NOINHERIT; CREATE ROLE service_role NOLOGIN NOINHERIT BYPASSRLS;
CREATE SCHEMA auth; GRANT USAGE ON SCHEMA auth TO anon, authenticated, service_role;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $f$
  SELECT coalesce(nullif(current_setting('request.jwt.claim.sub', true), ''), (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub'))::uuid $f$;
GRANT EXECUTE ON FUNCTION auth.uid() TO anon, authenticated, service_role;
CREATE TABLE auth.users (id uuid PRIMARY KEY);
GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO anon, authenticated, service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON FUNCTIONS TO anon, authenticated, service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON SEQUENCES TO anon, authenticated, service_role;
CREATE TABLE public.profiles (id uuid PRIMARY KEY REFERENCES auth.users(id), name text, is_owner boolean DEFAULT false,
  receive_tichete_logistica boolean DEFAULT false, receive_tichete_comercial boolean DEFAULT false);
CREATE TABLE public.sites (id serial PRIMARY KEY, name text NOT NULL);
CREATE TABLE public.profile_sites (profile_id uuid NOT NULL REFERENCES public.profiles(id), site_id integer NOT NULL REFERENCES public.sites(id),
  valid_until date, PRIMARY KEY (profile_id, site_id));
CREATE TABLE public.rapoarte_zilnice (id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, site_id integer NOT NULL REFERENCES public.sites(id),
  data date NOT NULL, sef_santier text, lucrari_efectuate text, utilaje_snapshot jsonb, aprovizionare text, created_by uuid,
  updated_at timestamptz DEFAULT now(), versiune_salvare integer NOT NULL DEFAULT 0, UNIQUE (site_id, data));
CREATE TABLE public.logistica_active (id integer PRIMARY KEY, cod_intern text, nr_inmatriculare text, stare text DEFAULT 'Functional');
CREATE TABLE public.tichete (
  id bigint GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY, numar_tichet text, departament text NOT NULL, subcategorie text, titlu text NOT NULL,
  descriere text, urgenta text DEFAULT 'normal', entitate_tip text, entitate_id ${entitate}, entitate_descriere text,
  status text NOT NULL DEFAULT 'deschis' CHECK (status IN ('deschis', 'in_analiza', 'programat_service', 'in_service', 'reparat', 'atribuit',
                                                           'in_lucru', 'rezolvat', 'confirmat', 'inchis', 'respins')),
  deschis_de uuid REFERENCES public.profiles(id), data_deschidere timestamptz, persoana_responsabila uuid REFERENCES public.profiles(id),
  atribuit_de uuid, data_atribuire timestamptz, data_rezolvare timestamptz, data_inchidere timestamptz, metadata jsonb DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now());
-- declansatorul REAL din productie: tipul de entitate necunoscut se goleste la salvare (ramane in metadata)
CREATE FUNCTION public.fn_tichete_normalize_entitate_tip() RETURNS trigger LANGUAGE plpgsql AS \$n\$ BEGIN
  IF NEW.entitate_tip IS NOT NULL AND NEW.entitate_tip <> ALL (ARRAY['activ','auto','echipament','cladire','persoana','altele','pagina','aplicatie','pagina_app']) THEN
    NEW.metadata := COALESCE(NEW.metadata, '{}'::jsonb) || jsonb_build_object('entitate_tip_original', NEW.entitate_tip); NEW.entitate_tip := NULL;
  END IF; RETURN NEW; END \$n\$;
CREATE TRIGGER trg_tichete_normalize_entitate_tip BEFORE INSERT OR UPDATE ON public.tichete FOR EACH ROW EXECUTE FUNCTION public.fn_tichete_normalize_entitate_tip();
CREATE TABLE public.tichete_asignati (tichet_id bigint REFERENCES public.tichete(id) ON DELETE CASCADE, profile_id uuid REFERENCES public.profiles(id),
  PRIMARY KEY (tichet_id, profile_id));
${responsabili ? `CREATE TABLE public.tichete_default_responsabili (departament text NOT NULL PRIMARY KEY, profile_id uuid NOT NULL REFERENCES public.profiles(id),
  set_by uuid, updated_at timestamptz NOT NULL DEFAULT now());` : ''}
CREATE TABLE public.logistica_probleme (id bigserial PRIMARY KEY, activ_id integer REFERENCES public.logistica_active(id), titlu text NOT NULL,
  descriere text, status text NOT NULL DEFAULT 'deschisa', severitate text, locatie text, sursa text, tichet_id bigint REFERENCES public.tichete(id),
  data_deschidere date, created_by uuid, created_at timestamptz DEFAULT now());
CREATE TABLE public.logistica_probleme_jurnal (id bigserial PRIMARY KEY, problema_id bigint NOT NULL REFERENCES public.logistica_probleme(id),
  data date, text text, status_nou text, created_by uuid, created_at timestamptz DEFAULT now());
CREATE TABLE public.notifications (id bigserial PRIMARY KEY, profile_id uuid, title text, created_at timestamptz DEFAULT now());
-- RLS ca in productie (functia DEFINER a proprietarului nu e supusa lui; clientul direct da)
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY; CREATE POLICY p_sel ON public.profiles FOR SELECT TO authenticated USING (auth.uid() IS NOT NULL);
ALTER TABLE public.tichete ENABLE ROW LEVEL SECURITY;
CREATE POLICY tichete_select_all ON public.tichete FOR SELECT TO authenticated USING (auth.uid() IS NOT NULL);
CREATE POLICY tichete_insert_any ON public.tichete FOR INSERT TO authenticated WITH CHECK (auth.uid() IS NOT NULL AND deschis_de = auth.uid());
CREATE POLICY tichete_update_auth ON public.tichete FOR UPDATE TO authenticated USING (auth.uid() IS NOT NULL);
ALTER TABLE public.tichete_asignati ENABLE ROW LEVEL SECURITY; CREATE POLICY ta_all ON public.tichete_asignati FOR ALL TO authenticated USING (auth.uid() IS NOT NULL);
ALTER TABLE public.logistica_active ENABLE ROW LEVEL SECURITY; CREATE POLICY la_all ON public.logistica_active FOR ALL TO authenticated USING (auth.uid() IS NOT NULL);
ALTER TABLE public.logistica_probleme ENABLE ROW LEVEL SECURITY; CREATE POLICY lp_all ON public.logistica_probleme FOR ALL TO authenticated USING (auth.uid() IS NOT NULL);
ALTER TABLE public.logistica_probleme_jurnal ENABLE ROW LEVEL SECURITY; CREATE POLICY lj_all ON public.logistica_probleme_jurnal FOR ALL TO authenticated USING (auth.uid() IS NOT NULL);
ALTER TABLE public.rapoarte_zilnice ENABLE ROW LEVEL SECURITY; CREATE POLICY rz_all ON public.rapoarte_zilnice FOR ALL TO authenticated USING (auth.uid() IS NOT NULL);
-- inlocuitorul numerotarii (corpul real nu e in repo): BEFORE INSERT, numarul din id; + o notificare la tichet nou (trigger AFTER, ca in productie)
CREATE FUNCTION public.fn_generate_numar_tichet() RETURNS trigger LANGUAGE plpgsql SET search_path = public, pg_temp AS $f$
BEGIN NEW.numar_tichet := coalesce(NEW.numar_tichet, 'TKT-' || lpad(NEW.id::text, 4, '0')); RETURN NEW; END $f$;
${trigger === false ? '' : `CREATE TRIGGER trg_tichete_numar BEFORE INSERT ON public.tichete FOR EACH ${trigger === 'statement' ? 'STATEMENT' : 'ROW'} ${trigger === 'when' ? 'WHEN (NEW.numar_tichet IS NULL) ' : ''}EXECUTE FUNCTION public.fn_generate_numar_tichet();`}
${trigger === 'disabled' ? 'ALTER TABLE public.tichete DISABLE TRIGGER trg_tichete_numar;' : trigger === 'replica' ? 'ALTER TABLE public.tichete ENABLE REPLICA TRIGGER trg_tichete_numar;' : ''}
CREATE FUNCTION public.fn_tichete_notif_on_insert() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$
BEGIN
  IF NEW.persoana_responsabila IS NOT NULL THEN INSERT INTO public.notifications (profile_id, title) VALUES (NEW.persoana_responsabila, 'Tichet nou ' || NEW.numar_tichet); END IF;
  RETURN NEW;
END $f$;
CREATE TRIGGER trg_tichete_notif_insert AFTER INSERT ON public.tichete FOR EACH ROW EXECUTE FUNCTION public.fn_tichete_notif_on_insert();
${DREPT}
`
// O owner; M sef de santier pe 1, 3..15 (6 expirat); N doar pe 2; MEC mecanicul (primeste tichete logistica); KOS achizitii (comercial)
const DATE = `
INSERT INTO auth.users VALUES ('${ID.O}'), ('${ID.M}'), ('${ID.N}'), ('${ID.MEC}'), ('${ID.KOS}');
INSERT INTO public.profiles (id, name, is_owner, receive_tichete_logistica, receive_tichete_comercial) VALUES
  ('${ID.O}', 'OWNER TEST', true, false, false), ('${ID.M}', 'POPESCU ION', false, false, false), ('${ID.N}', 'IONESCU VASILE', false, false, false),
  ('${ID.MEC}', 'MECANIC TEST', false, true, false), ('${ID.KOS}', 'ACHIZITII TEST', false, false, true);
INSERT INTO public.sites (name) SELECT 'Șantier ' || g FROM generate_series(1, 17) g;
INSERT INTO public.profile_sites (profile_id, site_id, valid_until) SELECT '${ID.M}', g, NULL FROM generate_series(1, 17) g WHERE g <> 2 AND g <> 6;
INSERT INTO public.profile_sites (profile_id, site_id, valid_until) VALUES ('${ID.M}', 6, (now() AT TIME ZONE 'Europe/Bucharest')::date - 1), ('${ID.N}', 2, NULL);
INSERT INTO public.tichete_default_responsabili (departament, profile_id) VALUES ('logistica', '${ID.MEC}'), ('comercial', '${ID.KOS}');
INSERT INTO public.logistica_active (id, cod_intern, nr_inmatriculare, stare) VALUES
  (7, 'EX01', NULL, 'Functional'), (8, NULL, 'PH 01 ABC', 'Functional'), (9, 'EX09', 'NU ARE', 'In service'), (10, 'EX10', NULL, 'Functional'),
  (11, 'EX11', NULL, 'Functional'), (12, 'EX12', NULL, 'Functional'), (13, 'EX13', NULL, 'Functional'), (15, 'EX15', NULL, 'Functional'),
  (16, 'EX16', NULL, 'Functional'), (17, 'EX17', NULL, 'Functional'), (18, 'EX18', NULL, 'Functional'), (19, 'EX19', NULL, 'Functional');
-- 10: tichet de alt fel deschis (documente lipsa) - NU opreste avaria (R5); 13: avarie deschisa de mana, fara problema de parc (R6)
INSERT INTO public.tichete (departament, subcategorie, titlu, entitate_tip, entitate_id, status, deschis_de) VALUES
  ('logistica', 'documente_lipsa', 'ITP expirat EX10', 'activ', 10, 'deschis', '${ID.O}'),
  ('logistica', 'avarie_utilaj', 'Avarie EX13 (de mana)', 'activ', 13, 'in_lucru', '${ID.O}');
`
const runner = async (db, nume, text) => {
  try {
    await db.exec(`BEGIN ISOLATION LEVEL READ COMMITTED; SELECT set_config('gazpet.livrare_migrare', '${nume}:' || txid_current(), true);\n${text}\nCOMMIT;`)
    return { ok: true }
  } catch (e) { try { await db.exec('ROLLBACK') } catch { /* deja inchisa */ } return { ok: false, err: e.message } }
}
const aplica = (db, t = MIG) => runner(db, NUME, t)
const revino = (db, t = REV) => runner(db, NUME + '_ROLLBACK', t)
async function baza(opt) {
  const db = await PGlite.create(); await db.exec(schelet(opt))
  await db.exec(opt?.responsabili === false ? DATE.replace(/INSERT INTO public\.tichete_default_responsabili[^\n]*\n/, '') : DATE)
  return db
}
// apel ca utilizatorul (rol SQL + sub in JWT): `ca` intr-o tranzactie anulata (citiri), `fa` cu COMMIT (efectele raman)
async function ca(db, rol, sub, sql, params) {
  await db.exec(`BEGIN; SET LOCAL ROLE ${rol}; SELECT set_config('request.jwt.claim.sub', '${sub || ''}', true);`)
  try { return { rows: (await db.query(sql, params)).rows } } catch (e) { return { err: e.message, code: e.code } } finally { await db.exec('ROLLBACK') }
}
async function fa(db, rol, sub, sql, params) {
  await db.exec(`BEGIN; SET LOCAL ROLE ${rol}; SELECT set_config('request.jwt.claim.sub', '${sub || ''}', true);`)
  try { const r = { rows: (await db.query(sql, params)).rows }; await db.exec('COMMIT'); return r } catch (e) { await db.exec('ROLLBACK'); return { err: e.message, code: e.code } }
}
const apel = async (db, sub, raport, rol = 'authenticated') => {
  const r = await fa(db, rol, sub, 'SELECT public.fn_raport_zilnic_tichete($1::bigint) AS r', [raport])
  return r.err ? { err: r.err, code: r.code } : r.rows[0].r
}
const q1 = async (db, sql, params) => (await db.query(sql, params)).rows[0]
const nr = async (db, sql, params) => Number((await q1(db, `SELECT count(*) AS n FROM (${sql}) s`, params)).n)
const raport = async (db, site, zi, snapshot, aprov) => (await q1(db,
  `INSERT INTO public.rapoarte_zilnice (site_id, data, sef_santier, utilaje_snapshot, aprovizionare, created_by)
   VALUES ($1::int, (now() AT TIME ZONE 'Europe/Bucharest')::date + $2::int, 'POPESCU ION', $3::jsonb, $4, '${ID.M}') RETURNING id`,
  [site, zi, JSON.stringify(snapshot), aprov])).id
const U = (active_id, extra = {}) => ({ active_id, cod: active_id === 8 ? null : `EX${String(active_id).padStart(2, '0')}`, inmatriculare: active_id === 8 ? 'PH 01 ABC' : null,
  nume: 'Utilaj ' + active_id, stare: 'nefunctional', ...extra })
const tichet = (db, id) => q1(db, `SELECT t.*, t.entitate_id::text AS eid, (SELECT count(*) FROM public.tichete_asignati a WHERE a.tichet_id = t.id) AS nr_asignati
  FROM public.tichete t WHERE t.id = $1`, [id])
const stare = async (db, id) => (await q1(db, 'SELECT stare FROM public.logistica_active WHERE id = $1', [id])).stare
// faptele unui apel, fara id-uri (comparabile intre rulari / mutanti): ce s-a intamplat cu fiecare utilaj si cu aprovizionarea
const fapte = r => r.err ? { code: r.code } : {
  ok: r.ok, zi: r.zi, manuale: r.manuale,
  avarii: (r.avarii || []).map(a => ({ a: a.activ_id, t: a.tichet, nr: !!a.numar_tichet, resp: a.responsabil, p: a.problema, s: a.stare, sc: a.stare_schimbata, deja: !!a.deja, ti: a.tichet_inchis === true })),
  aprov: r.aprovizionare && { stare: r.aprovizionare.stare, resp: r.aprovizionare.responsabil, nr: !!r.aprovizionare.numar_tichet }
}
const numar = async db => ({
  tichete: await nr(db, 'SELECT 1 FROM public.tichete'), asignati: await nr(db, 'SELECT 1 FROM public.tichete_asignati'),
  probleme: await nr(db, 'SELECT 1 FROM public.logistica_probleme'), note: await nr(db, 'SELECT 1 FROM public.logistica_probleme_jurnal'),
  evidenta: await nr(db, 'SELECT 1 FROM public.raport_zilnic_tichete'), notificari: await nr(db, 'SELECT 1 FROM public.notifications')
})

// SCENARIUL: aceeasi secventa pentru proba reala, varianta text si mutanti; intoarce faptele F (fara timpi / id-uri)
async function ruleaza(db) {
  const F = {}
  // t2: raportul de azi al lui M pe santierul 1: EX01 (motiv), auto PH 01 ABC, EX09 in service, un utilaj fara fisa, unul functional; + aprovizionare
  // (99 = fisa stearsa din Logistica dupa ce a fost pusa in raport: tratat ca utilaj fara fisa)
  F.R1 = await raport(db, 1, 0, [U(7, { motiv: 'nu pornește' }), U(8), U(9), { active_id: null, nume: 'Generator vechi', stare: 'nefunctional' }, U(11, { stare: 'functional' }), U(99)], 'ciment 10 saci')
  F.c1 = await apel(db, ID.M, F.R1); F.f1 = fapte(F.c1)
  F.n1 = await numar(db)
  if (!F.c1.err) {
    const t7 = await tichet(db, F.c1.avarii[0].tichet_id), t8 = await tichet(db, F.c1.avarii[1].tichet_id), t9 = await tichet(db, F.c1.avarii[2].tichet_id)
    F.t7 = { dep: t7.departament, sub: t7.subcategorie, etip: t7.entitate_tip, eid: t7.eid, st: t7.status, autor: t7.deschis_de, resp: t7.persoana_responsabila, atrib: t7.atribuit_de,
      nr: /^TKT-\d{4}$/.test(t7.numar_tichet), asig: Number(t7.nr_asignati), motiv: t7.descriere.includes('Motiv: nu pornește'), santier: t7.descriere.includes('șantier Șantier 1'),
      titlu: t7.titlu, edescr: t7.entitate_descriere, urg: t7.urgenta, dd: !!t7.data_deschidere, da: !!t7.data_atribuire }
    F.t8 = { sub: t8.subcategorie, etip: t8.entitate_tip, eid: t8.eid, titlu: t8.titlu }
    F.t9 = { sub: t9.subcategorie, etip: t9.entitate_tip, eid: t9.eid }
    const p7 = await q1(db, 'SELECT * FROM public.logistica_probleme WHERE activ_id = 7 ORDER BY id LIMIT 1')
    F.p7 = { titlu: p7.titlu, st: p7.status, sev: p7.severitate, loc: p7.locatie, sursa: p7.sursa, legat: p7.tichet_id === F.c1.avarii[0].tichet_id, autor: p7.created_by, dd: !!p7.data_deschidere }
    F.s = { 7: await stare(db, 7), 8: await stare(db, 8), 9: await stare(db, 9), 11: await stare(db, 11) }
    const ta = await tichet(db, F.c1.aprovizionare.tichet_id)
    F.ta = { dep: ta.departament, sub: ta.subcategorie, etip: ta.entitate_tip, eid: ta.eid, st: ta.status, autor: ta.deschis_de, resp: ta.persoana_responsabila, asig: Number(ta.nr_asignati),
      text: ta.descriere.includes('ciment 10 saci') && ta.descriere.includes('(POPESCU ION)'), titlu: ta.titlu, nr: /^TKT-\d{4}$/.test(ta.numar_tichet) }
    const ev = (await db.query('SELECT fel, activ_id, tichet_id IS NOT NULL AS t, problema_id IS NOT NULL AS p, nota_id IS NOT NULL AS n, creat_de FROM public.raport_zilnic_tichete WHERE raport_id = $1 ORDER BY fel, activ_id', [F.R1])).rows
    F.ev1 = ev.map(e => [e.fel, e.activ_id, e.t, e.p, e.n, e.creat_de === ID.M])
  }
  // t3: idempotenta - acelasi apel inca o data; apoi acelasi utilaj din alt santier (N pe 2) si din al treilea (M pe 3)
  F.c2 = fapte(await apel(db, ID.M, F.R1)); F.n2 = await numar(db)
  F.R2 = await raport(db, 2, 0, [U(7), U(9)], '')
  F.c3 = fapte(await apel(db, ID.N, F.R2)); F.n3 = await numar(db)
  F.note3 = (await db.query('SELECT j.text, j.created_by, p.activ_id FROM public.logistica_probleme_jurnal j JOIN public.logistica_probleme p ON p.id = j.problema_id ORDER BY j.id')).rows
    .map(j => [j.activ_id, j.text, j.created_by === ID.N])
  F.R3 = await raport(db, 3, 0, [U(7)], null)
  F.c4 = fapte(await apel(db, ID.M, F.R3)); F.n4 = await numar(db)
  // t1: refuzuri (fara efecte)
  F.e_alt = fapte(await apel(db, ID.N, F.R1))
  F.e_lipsa = fapte(await apel(db, ID.M, 999999))
  F.e_anon = fapte(await apel(db, ID.M, F.R1, 'anon'))
  F.e_srv = fapte(await apel(db, ID.M, F.R1, 'service_role'))
  F.e_fara = fapte(await apel(db, '', F.R1))
  F.R6 = await raport(db, 6, 0, [U(12)], 'x'); F.e_expirat = fapte(await apel(db, ID.M, F.R6))
  F.e_null = fapte(await fa(db, 'authenticated', ID.M, 'SELECT public.fn_raport_zilnic_tichete(NULL::bigint) AS r').then(r => r.err ? r : r.rows[0].r))
  F.n5 = await numar(db)
  // t5: zi trecuta (R1): utilaj defect + aprovizionare, nimic nu pleaca; nici la a doua trecere
  F.R4 = await raport(db, 4, -1, [U(12)], 'nisip')
  F.c5 = fapte(await apel(db, ID.M, F.R4)); F.c5b = fapte(await apel(db, ID.M, F.R4)); F.n6 = await numar(db); F.s12 = await stare(db, 12)
  // t4: regulile R5 / R6 / R9: tichetul lui 7 reparat + problema rezolvata => avarie noua; 10 cu tichet de alt fel => nou; 13 cu avarie de mana => exista + problema NElegata
  await db.query("UPDATE public.tichete SET status = 'reparat' WHERE id = $1", [F.c1.avarii?.[0]?.tichet_id ?? -1])
  await db.query("UPDATE public.logistica_probleme SET status = 'rezolvata' WHERE activ_id = 7")
  F.R5 = await raport(db, 5, 0, [U(7), U(10), U(13)], 'cuie')
  F.c6 = await apel(db, ID.M, F.R5); F.f6 = fapte(F.c6)
  if (!F.c6.err) {
    const p13 = await q1(db, 'SELECT tichet_id, status FROM public.logistica_probleme WHERE activ_id = 13')
    F.p13 = p13 ? { legat: p13.tichet_id, st: p13.status } : { legat: 'lipsa' }
    F.t13 = Number((await q1(db, "SELECT count(*) AS n FROM public.tichete WHERE entitate_id::text = '13' AND subcategorie = 'avarie_utilaj'")).n)
    F.t10 = Number((await q1(db, "SELECT count(*) AS n FROM public.tichete WHERE entitate_id::text = '10'")).n)
    // respins = inchis => urmatorul raport deschide iar; problema anulata => problema noua
    await db.query("UPDATE public.tichete SET status = 'respins' WHERE id = $1", [F.c6.avarii[0].tichet_id])
    await db.query("UPDATE public.logistica_probleme SET status = 'anulata' WHERE activ_id = 7 AND status <> 'rezolvata'")
  }
  F.R7 = await raport(db, 7, 0, [U(7)], null); F.c7 = fapte(await apel(db, ID.M, F.R7))
  // R9: mecanicul fara dreptul de a primi tichete => tichet deschis fara responsabil; fara implicit comercial => cerere fara responsabil
  await db.query("UPDATE public.profiles SET receive_tichete_logistica = false WHERE id = $1", [ID.MEC])
  F.R8 = await raport(db, 8, 0, [U(15)], null); F.c8 = await apel(db, ID.M, F.R8); F.f8 = fapte(F.c8)
  if (!F.c8.err) { const t15 = await tichet(db, F.c8.avarii[0].tichet_id); F.t15 = { st: t15.status, resp: t15.persoana_responsabila, atrib: t15.atribuit_de, asig: Number(t15.nr_asignati) } }
  // raspuns pierdut + reluare (R2): tichetul e tot fara responsabil => spus iar; dupa ce mecanicul il preia de mana => nu mai e alarma
  F.n8a = await numar(db); F.c8b = fapte(await apel(db, ID.M, F.R8))
  await db.query('UPDATE public.tichete SET persoana_responsabila = $1 WHERE id = $2', [ID.MEC, F.c8.avarii?.[0]?.tichet_id ?? -1])
  F.c8c = fapte(await apel(db, ID.M, F.R8)); F.n8c = await numar(db)
  await db.query("UPDATE public.profiles SET receive_tichete_logistica = true WHERE id = $1", [ID.MEC])
  await db.query("DELETE FROM public.tichete_default_responsabili WHERE departament = 'comercial'")
  F.R9 = await raport(db, 9, 0, [], 'var'); F.c9 = fapte(await apel(db, ID.M, F.R9))
  await db.query("INSERT INTO public.tichete_default_responsabili (departament, profile_id) VALUES ('comercial', $1)", [ID.KOS])
  // t6: aprovizionarea lui R1: text schimbat => actualizata; neschimbat => neschimbata; inchisa => nu se atinge; stearsa => nu se reface
  await db.query("UPDATE public.rapoarte_zilnice SET aprovizionare = 'ciment 20 saci' WHERE id = $1", [F.R1])
  F.c10 = fapte(await apel(db, ID.M, F.R1)); F.c11 = fapte(await apel(db, ID.M, F.R1))
  const idA = F.c1.aprovizionare?.tichet_id ?? -1
  F.a20 = (await q1(db, 'SELECT descriere FROM public.tichete WHERE id = $1', [idA]))?.descriere?.includes('ciment 20 saci') ?? null
  await db.query("UPDATE public.tichete SET status = 'rezolvat' WHERE id = $1", [idA])
  await db.query("UPDATE public.rapoarte_zilnice SET aprovizionare = 'ciment 30 saci' WHERE id = $1", [F.R1])
  F.c12 = fapte(await apel(db, ID.M, F.R1)); F.n7 = await numar(db)
  F.a30 = (await q1(db, 'SELECT descriere FROM public.tichete WHERE id = $1', [idA]))?.descriere?.includes('ciment 30 saci') ?? null
  await db.query('DELETE FROM public.tichete_asignati WHERE tichet_id = $1; ', [idA]); await db.query('DELETE FROM public.tichete WHERE id = $1', [idA])
  F.c13 = fapte(await apel(db, ID.M, F.R1)); F.n8 = await numar(db)
  // adoptarea cererii facute de clientul vechi (fara evidenta): nu se dubleaza, intra in evidenta
  F.R10 = await raport(db, 10, 0, [], 'bolțari')
  await db.query("INSERT INTO public.tichete (departament, subcategorie, titlu, descriere, entitate_tip, entitate_id, status, deschis_de) VALUES ('comercial', 'aprovizionare_santier', 'veche', 'text vechi', 'raport_aprovizionare', $1, 'atribuit', $2)", [F.R10, ID.M])
  F.c14 = fapte(await apel(db, ID.M, F.R10)); F.n9 = await numar(db)
  F.ad = await q1(db, "SELECT rezultat->>'adoptata' AS a, tichet_id IS NOT NULL AS t FROM public.raport_zilnic_tichete WHERE raport_id = $1 AND fel = 'aprovizionare'", [F.R10])
  // R2 pe un raport cu avarii „exista” (N, R2): reluarea spune deja + responsabilul de acum al tichetului EXISTENT (nu „inchis”)
  F.c3b = fapte(await apel(db, ID.N, F.R2))
  // t10 R11: a doua avarie a zilei pe EX16 (santierul 11). Momentele: D1 = acum - 2 h (prima apasare ✕), reparat la acum - 1 h,
  // D1b = acum - 90 min (apasare INAINTE de reparatie: acoperita de ea), D2 = acum - 30 min (apasare DUPA reparatie: avarie noua)
  const mom = async min => (await q1(db, `SELECT to_char(now() - make_interval(mins => $1::int), 'YYYY-MM-DD"T"HH24:MI:SS.MSOF') AS m`, [min])).m
  const D1 = await mom(120), D1b = await mom(90), D2 = await mom(30), D3 = await mom(5)
  const snap = async (rid, s) => db.query('UPDATE public.rapoarte_zilnice SET utilaje_snapshot = $2::jsonb WHERE id = $1', [rid, JSON.stringify(s)])
  F.R11 = await raport(db, 11, 0, [U(16, { motiv: 'nu pornește', declarat_la: D1 })], null)
  const c15 = await apel(db, ID.M, F.R11); F.f15 = fapte(c15); F.n15 = await numar(db)   // (raspunsul brut nu intra in F: are momente)
  const t16a = c15.avarii?.[0]?.tichet_id ?? -1
  // reparat la acum - 1 h; inchis ADMINISTRATIV (din birou) la acum - 10 min, DUPA apasarea D2 (review r7: reperul e reparatia, nu inchiderea)
  await db.query("UPDATE public.tichete SET status = 'reparat', data_rezolvare = now() - interval '1 hour', data_inchidere = now() - interval '10 minutes' WHERE id = $1", [t16a])
  await db.query("UPDATE public.logistica_probleme SET status = 'rezolvata' WHERE activ_id = 16")
  await db.query("UPDATE public.logistica_active SET stare = 'Functional' WHERE id = 16")
  F.c16 = fapte(await apel(db, ID.M, F.R11))                                           // acelasi snapshot (D1): deja + tichet_inchis, nimic nou
  await snap(F.R11, [U(16, { motiv: 'nu pornește', declarat_la: D1b })])
  F.c16b = fapte(await apel(db, ID.M, F.R11))                                          // apasat inainte de reparatie: tot acoperit, nimic nou
  F.n16 = await numar(db); F.s16a = await stare(db, 16)
  await snap(F.R11, [U(16, { motiv: 'iar nu pornește', declarat_la: D2 })])
  const c17 = await apel(db, ID.M, F.R11); F.f17 = fapte(c17); F.n17 = await numar(db); F.s16b = await stare(db, 16)
  F.ev16 = await q1(db, `SELECT tichet_id IS NOT NULL AS t, rezultat->>'tichet' AS st, jsonb_array_length(coalesce(rezultat->'anterioare', '[]'::jsonb)) AS ant,
    rezultat->'anterioare'->0->>'tichet' AS ant_t, (rezultat->'anterioare'->0->>'tichet_id')::bigint = $2 AS ant_id, tichet_id = $2 AS acelasi
    FROM public.raport_zilnic_tichete WHERE raport_id = $1 AND fel = 'avarie' AND activ_id = 16`, [F.R11, t16a])
  F.ev16 = F.ev16 && { ...F.ev16, ant: Number(F.ev16.ant) }
  F.t16b = c17.err ? null : (await tichet(db, c17.avarii[0].tichet_id)).descriere.includes('Motiv: iar nu pornește')
  F.c18 = fapte(await apel(db, ID.M, F.R11))                                           // reluare: deja (tichetul nou e deschis)
  await snap(F.R11, [U(16, { motiv: 'iar nu pornește', declarat_la: D3 })])
  F.c18b = fapte(await apel(db, ID.M, F.R11)); F.n18 = await numar(db)                 // ✕ apasat din nou cat tichetul e DESCHIS: nimic nou
  // t10 R11b (varianta sigura): EX17 declarat la D1, dar tichetul lui de avarie a fost inchis la acum - 1 h (DUPA declarare) = reparat intre timp
  await db.query("INSERT INTO public.tichete (departament, subcategorie, titlu, entitate_tip, entitate_id, status, deschis_de, data_inchidere) VALUES ('logistica', 'avarie_utilaj', 'Avarie EX17 (de mana)', 'activ', 17, 'inchis', $1, now() - interval '1 hour')", [ID.O])
  F.n18b = await numar(db)                                                             // (dupa tichetul inserat de proba)
  F.R12 = await raport(db, 12, 0, [U(17, { declarat_la: D1 })], null)
  F.c19 = fapte(await apel(db, ID.M, F.R12)); F.n19 = await numar(db); F.s17a = await stare(db, 17)
  F.c20 = fapte(await apel(db, ID.M, F.R12))                                           // reluare: deja + acelasi avertisment (review r7 P2)
  await snap(F.R12, [U(17, { declarat_la: D2 })])
  F.c21 = fapte(await apel(db, ID.M, F.R12)); F.n21 = await numar(db); F.s17b = await stare(db, 17)   // ✕ din nou, dupa inchidere: tichet nou
  // review r7 (P1 vechi): EX18 reparat la acum - 90 min (data_rezolvare), inchis ADMINISTRATIV la acum - 30 min; avaria declarata la acum - 60 min,
  // DUPA reparatie si INAINTEA inchiderii din birou = avarie NOUA (reperul e reparatia, nu inchiderea administrativa)
  const D1h = await mom(60)
  await db.query("INSERT INTO public.tichete (departament, subcategorie, titlu, entitate_tip, entitate_id, status, deschis_de, data_rezolvare, data_inchidere) VALUES ('logistica', 'avarie_utilaj', 'Avarie EX18 (reparata, inchisa din birou)', 'activ', 18, 'reparat', $1, now() - interval '90 minutes', now() - interval '30 minutes')", [ID.O])
  F.n21c = await numar(db)
  F.R16 = await raport(db, 16, 0, [U(18, { declarat_la: D1h })], null)
  F.c21c = fapte(await apel(db, ID.M, F.R16)); F.n21d = await numar(db); F.s18 = await stare(db, 18)
  // review r7 (P2): EX19 are o problema de ALT fel scrisa de mana („Scaun rupt”, deschisa): avaria din raport primeste problema EI, nu o nota pe scaun
  await db.query("INSERT INTO public.logistica_probleme (activ_id, titlu, status, severitate, sursa, data_deschidere, created_by) VALUES (19, 'Scaun rupt', 'deschisa', 'minor', 'manual', (now() AT TIME ZONE 'Europe/Bucharest')::date, $1)", [ID.O])
  F.n21e = await numar(db)
  F.R17 = await raport(db, 17, 0, [U(19, { motiv: 'nu pornește' })], null)
  F.c21e = fapte(await apel(db, ID.M, F.R17)); F.n21f = await numar(db)
  F.p19 = await q1(db, `SELECT (SELECT count(*) FROM public.logistica_probleme WHERE activ_id = 19)::int AS probleme,
    (SELECT count(*) FROM public.logistica_probleme_jurnal j JOIN public.logistica_probleme p ON p.id = j.problema_id WHERE p.activ_id = 19 AND p.titlu = 'Scaun rupt')::int AS note_scaun,
    (SELECT sursa FROM public.logistica_probleme WHERE activ_id = 19 AND titlu <> 'Scaun rupt' LIMIT 1) AS sursa_noua`)
  F.p19 = F.p19 && { probleme: Number(F.p19.probleme), note_scaun: Number(F.p19.note_scaun), sursa_noua: F.p19.sursa_noua }
  // fara declarat_la (client vechi / pre-completat): regula veche (R5) — tichetul inchis dupa orice moment NU opreste avaria
  await db.query("INSERT INTO public.tichete (departament, subcategorie, titlu, entitate_tip, entitate_id, status, deschis_de, data_inchidere) VALUES ('logistica', 'avarie_utilaj', 'Avarie EX12 (de mana)', 'activ', 12, 'inchis', $1, now())", [ID.O])
  F.n21b = await numar(db)                                                             // (dupa tichetul inserat de proba)
  F.R13 = await raport(db, 13, 0, [U(12)], null)
  F.c22 = fapte(await apel(db, ID.M, F.R13)); F.n22 = await numar(db)
  // t10 R12: necesarul sters din raport dupa ce cererea plecase (santierul 14)
  F.R14 = await raport(db, 14, 0, [], 'pietriș 1 mc')
  const c23 = await apel(db, ID.M, F.R14); F.f23 = fapte(c23); F.n23 = await numar(db)
  const idP = c23.aprovizionare?.tichet_id ?? -1
  const cerere = async () => { const t = await q1(db, "SELECT status, descriere, (length(descriere) - length(replace(descriere, 'Necesarul a fost ȘTERS din raportul zilnic', ''))) / length('Necesarul a fost ȘTERS din raportul zilnic') AS note FROM public.tichete WHERE id = $1", [idP]); return t ? { st: t.status, note: Number(t.note), cine: t.descriere.includes('(POPESCU ION)'), text: t.descriere.includes('pietriș') } : null }
  await db.query("UPDATE public.rapoarte_zilnice SET aprovizionare = '' WHERE id = $1", [F.R14])
  F.c24 = fapte(await apel(db, ID.M, F.R14)); F.p24 = await cerere()
  F.c25 = fapte(await apel(db, ID.M, F.R14)); F.p25 = await cerere(); F.n25 = await numar(db)
  await db.query("UPDATE public.rapoarte_zilnice SET aprovizionare = 'pietriș 2 mc' WHERE id = $1", [F.R14])
  F.c26 = fapte(await apel(db, ID.M, F.R14)); F.p26 = await cerere()
  await db.query("UPDATE public.rapoarte_zilnice SET aprovizionare = NULL WHERE id = $1", [F.R14])
  F.c27 = fapte(await apel(db, ID.M, F.R14)); F.p27 = await cerere()
  await db.query("UPDATE public.tichete SET status = 'rezolvat', data_rezolvare = now() WHERE id = $1", [idP])
  F.c28 = fapte(await apel(db, ID.M, F.R14)); F.n28 = await numar(db)
  // cererea veche (fara evidenta) a unui raport cu necesarul sters: adoptata + nota (santierul 15)
  F.R15 = await raport(db, 15, 0, [], null)
  await db.query("INSERT INTO public.tichete (departament, subcategorie, titlu, descriere, entitate_tip, entitate_id, status, deschis_de) VALUES ('comercial', 'aprovizionare_santier', 'veche', 'text vechi', 'raport_aprovizionare', $1, 'atribuit', $2)", [F.R15, ID.M])
  F.n28b = await numar(db)                                                             // (dupa cererea inserata de proba)
  F.c29 = fapte(await apel(db, ID.M, F.R15)); F.n29 = await numar(db)
  F.ad15 = await q1(db, "SELECT rezultat->>'adoptata' AS a, rezultat->>'stare' AS s FROM public.raport_zilnic_tichete WHERE raport_id = $1 AND fel = 'aprovizionare'", [F.R15])
  return F
}

console.log('t0 runner + refuzuri')
{
  const db = await baza()
  ok(!(await runner(db, 'alt_nume', MIG)).ok, 'fara marcajul corect = refuz (garda)')
  ok((await aplica(db)).ok, 'aplicare prin runner')
  const a2 = await aplica(db)
  ok(!a2.ok && /exista deja/.test(a2.err), 'a doua aplicare = refuz')
  const d1 = await baza({ trigger: false }); const a3 = await aplica(d1)
  ok(!a3.ok && /trg_tichete_numar/.test(a3.err) && (await d1.query("SELECT to_regclass('public.raport_zilnic_tichete') IS NULL AS n")).rows[0].n, 'fara triggerul de numar = refuz, nimic schimbat')
  // triggerul exista, dar nu ar rula la INSERT-ul functiei in sesiunea normala (review r1 P2-7): oprit, doar replica, pe instructiune, cu WHEN
  for (const fel of ['disabled', 'replica', 'statement', 'when']) {
    const dv = await baza({ trigger: fel }); const av = await aplica(dv)
    ok(!av.ok && /trg_tichete_numar/.test(av.err), `triggerul de numar „${fel}” = refuz (nu ruleaza normal pe fiecare rand)`, av.err || 'a trecut')
  }
  const d2 = await baza({ responsabili: false }); const a4 = await aplica(d2)
  ok(!a4.ok && /lipsesc tabelele/.test(a4.err), 'fara tichete_default_responsabili = refuz')
  const d3 = await baza({ entitate: 'numeric' }); const a5 = await aplica(d3)
  ok(!a5.ok && /tichete\.entitate_id/.test(a5.err), 'entitate_id de alt tip (numeric) = refuz cu numele coloanei')
  const d4 = await PGlite.create(); await d4.exec(schelet().replace(DREPT, '')); await d4.exec(DATE); const a6 = await aplica(d4)
  ok(!a6.ok && /lipsesc tabelele/.test(a6.err), 'fara fn_raport_santier_drept = refuz')
  // (verificarea „FORCE RLS pe un tabel scris” nu se poate proba aici: postgres e superuser in PGlite, ca BYPASSRLS pe Supabase => nu se aplica)
}

const db = await baza()
await aplica(db)
console.log('t1 drepturi (fara efecte)')
{
  const acl = (await db.query("SELECT proacl::text AS a, prosecdef, provolatile, proconfig, pg_get_userbyid(proowner) AS o FROM pg_proc WHERE oid = 'public.fn_raport_zilnic_tichete(bigint)'::regprocedure")).rows[0]
  ok(/authenticated=X\//.test(acl.a) && !/(^|[{,])=X\//.test(acl.a) && !/anon|service_role/.test(acl.a), 'ACL functie: doar authenticated (+ owner), fara PUBLIC / anon / service_role')
  ok(acl.prosecdef && acl.provolatile === 'v' && egal(acl.proconfig, ['search_path=public, pg_temp']) && acl.o === 'postgres', 'DEFINER, VOLATILE, search_path fix, owner postgres')
  const ev = await ca(db, 'authenticated', ID.O, 'SELECT count(*) FROM public.raport_zilnic_tichete')
  ok(ev.code === '42501', 'evidenta nu e citibila direct nici de owner-ul aplicatiei (fara drepturi client)')
  const ev2 = await ca(db, 'service_role', ID.O, 'SELECT count(*) FROM public.raport_zilnic_tichete')
  ok(ev2.code === '42501', 'nici de service_role')
}
const F = await ruleaza(db)
{
  ok(F.e_alt.code === '42501', 'alt sef de santier (fara drept pe santier) = 42501')
  ok(F.e_expirat.code === '42501', 'drept pe santier expirat = 42501')
  ok(F.e_lipsa.code === 'P0002', 'raport inexistent = P0002')
  ok(F.e_anon.code === '42501' && F.e_srv.code === '42501', 'anon / service_role nu pot executa (permission denied)')
  ok(F.e_fara.code === '42501', 'fara identitate (auth.uid() NULL) = 42501')
  ok(F.e_null.code === '22023', 'parametru NULL = 22023')
  ok(egal(F.n4, F.n5), 'refuzurile nu scriu nimic')
}

console.log('t2 fluxul (raportul de azi, santierul 1, M)')
{
  const c = F.c1
  ok(!c.err && c.ok === true && c.zi === 'azi' && c.raport_id === Number(F.R1), 'raspuns ok / azi / raport_id')
  ok(egal(c.avarii.map(a => a.activ_id), [7, 8, 9]), 'avariile: utilajele cu fisa marcate nefunctional, in ordinea id-ului (cel functional nu)')
  ok(egal(c.manuale, ['Generator vechi', 'EX99']), 'R10: utilajul fara fisa (si cel cu fisa stearsa) e doar listat (manuale), fara tichet')
  ok(F.t7.dep === 'logistica' && F.t7.sub === 'avarie_utilaj' && F.t7.etip === 'activ' && F.t7.eid === '7', 'EX01: tichet logistica / avarie_utilaj / activ 7')
  ok(F.t7.autor === ID.M && F.t7.resp === ID.MEC && F.t7.atrib === ID.M && F.t7.st === 'atribuit' && F.t7.asig === 1 && F.t7.da, 'autor = cel logat (auth.uid), responsabil = mecanicul implicit, atribuit, asignat')
  ok(F.t7.nr && c.avarii[0].numar_tichet === 'TKT-' + String(c.avarii[0].tichet_id).padStart(4, '0'), 'numarul vine din triggerul tabelului (functia nu-l scrie)')
  ok(F.t7.titlu === 'Utilaj defect: EX07' && F.t7.motiv && F.t7.santier && F.t7.edescr === 'EX07 Utilaj 7' && F.t7.urg === 'normal' && F.t7.dd, 'titlu / descriere (motiv, santier) / entitate_descriere / urgenta ca in ecranul vechi')
  ok(F.t8.sub === 'defectiune_auto' && F.t8.etip === 'auto' && F.t8.eid === '8' && F.t8.titlu === 'Utilaj defect: PH 01 ABC', 'R3: utilajul cu numar de inmatriculare = defectiune_auto pe entitatea auto')
  ok(F.t9.sub === 'avarie_utilaj' && F.t9.etip === 'activ', 'R3: „NU ARE” la inmatriculare = utilaj (activ), nu auto')
  ok(egal(c.avarii.map(a => a.tichet), ['nou', 'nou', 'nou']) && c.avarii.every(a => a.responsabil === true), 'toate trei: tichet nou, cu responsabil')
  ok(F.s[7] === 'Nefunctional' && F.s[8] === 'Nefunctional' && F.s[9] === 'In service' && F.s[11] === 'Functional', 'R4: Functional -> Nefunctional; In service ramane; cel functional neatins')
  ok(c.avarii[2].stare === 'In service' && c.avarii[2].stare_schimbata === false && c.avarii[0].stare_schimbata === true, 'raspunsul spune starea ramasa (In service) si ce s-a schimbat')
  ok(egal(c.avarii.map(a => a.problema), ['noua', 'noua', 'noua']), 'R6: probleme noi in Probleme Parc pentru toate trei')
  ok(F.p7.legat && F.p7.sursa === 'raport' && F.p7.st === 'deschisa' && F.p7.sev === 'major' && F.p7.loc === 'Șantier 1' && F.p7.titlu === 'nu pornește' && F.p7.autor === ID.M && F.p7.dd, 'problema EX01: legata de tichetul creat acum, sursa raport, titlu = motivul, autor = cel logat')
  ok(c.aprovizionare.stare === 'noua' && c.aprovizionare.responsabil === true && F.ta.dep === 'comercial' && F.ta.sub === 'aprovizionare_santier' && F.ta.etip === null && F.ta.eid === String(F.R1), 'R7: cererea de aprovizionare = tichet comercial pe raport_aprovizionare / id-ul raportului')
  ok(F.ta.autor === ID.M && F.ta.resp === ID.KOS && F.ta.st === 'atribuit' && F.ta.asig === 1 && F.ta.text && F.ta.nr && F.ta.titlu === 'Aprovizionare materiale — Șantier 1 (' + (await q1(db, "SELECT to_char((now() AT TIME ZONE 'Europe/Bucharest')::date, 'YYYY-MM-DD') AS z")).z + ')', 'cererea: autor M, responsabil achizitii, text cu materialele si seful de santier, titlu cu santierul si ziua')
  ok(egal(F.ev1, [['aprovizionare', null, true, false, false, true], ['avarie', 7, true, true, false, true], ['avarie', 8, true, true, false, true], ['avarie', 9, true, true, false, true]]), 'evidenta: un rand pe (raport, fel, utilaj), cu tichet / problema, creat_de = M')
  ok(egal(F.n1, { tichete: 6, asignati: 4, probleme: 3, note: 0, evidenta: 4, notificari: 4 }), 'numaratori: 4 tichete noi (+2 preexistente), 4 asignari, 3 probleme, 0 note, 4 randuri de evidenta, notificarile triggerului')
}

console.log('t3 idempotenta + acelasi utilaj din alte rapoarte')
{
  ok(F.c2.avarii.every(a => a.deja) && egal(F.c2.avarii.map(a => a.t), ['nou', 'nou', 'nou']) && F.c2.aprov.stare === 'neschimbata', 'R2: al doilea apel pe acelasi raport = raspunsul de atunci cu deja = true, cererea neschimbata')
  ok(egal(F.n1, F.n2), '... si nicio scriere noua')
  ok(egal(F.c3.avarii.map(a => [a.a, a.t, a.p]), [[7, 'exista', 'nota'], [9, 'exista', 'nota']]), 'R5 / R6: acelasi utilaj din alt santier (N): tichetul exista, o nota la problema deschisa')
  ok(egal(F.note3, [[7, 'Semnalat din raportul zilnic — Șantier 2', true], [9, 'Semnalat din raportul zilnic — Șantier 2', true]]), 'notele: textul cu santierul, autor = cel logat (N)')
  ok(F.n3.tichete === F.n2.tichete && F.n3.probleme === F.n2.probleme && F.n3.note === 2, 'fara tichete / probleme noi; 2 note')
  ok(F.n3.evidenta === F.n2.evidenta + 2, 'evidenta +2 (avariile lui R2); aprovizionarea goala nu lasa rand')
  ok(egal(F.c4.avarii.map(a => [a.a, a.t, a.p]), [[7, 'exista', 'nota_exista']]) && F.n4.note === F.n3.note, 'R6: al treilea raport pe acelasi utilaj in aceeasi zi = nota exista deja, nu se dubleaza')
  ok(F.c3.avarii.every(a => a.resp === true), 'verificarea 6.3 P2: la „exista” raspunsul spune responsabilul tichetului EXISTENT (aici atribuit mecanicului = true)', JSON.stringify(F.c3))
  // (la momentul reluarii, tichetul lui 7 judecat atunci a fost intre timp reparat / respins in t4 => tichet_inchis; al lui 9 e tot deschis)
  ok(F.c3b.avarii.every(a => a.deja && a.t === 'exista' && a.resp === true) && F.c3b.avarii[1].a === 9 && !F.c3b.avarii[1].ti && F.c3b.avarii[0].ti, 'R2 pe avarii „exista”: reluarea = deja, cu starea de acum a tichetului EXISTENT (9 deschis, 7 inchis intre timp) si responsabilul lui', JSON.stringify(F.c3b))
}

console.log('t4 regulile R5 / R6 / R9')
{
  ok(egal(F.f6.avarii.map(a => [a.a, a.t, a.p]), [[7, 'nou', 'noua'], [10, 'nou', 'noua'], [13, 'exista', 'noua']]), 'tichet reparat + problema rezolvata => avarie noua; tichet de alt fel (documente) nu opreste; avarie deschisa de mana => exista')
  ok(F.p13.legat === null && F.p13.st === 'deschisa', 'R6: problema noua pe utilajul cu tichet de mana NU se leaga de tichetul scris de mana')
  ok(F.f6.avarii[2].t === 'exista' && F.f6.avarii[2].resp === false, 'verificarea 6.3 P2: tichetul de mana FARA responsabil = „exista” cu responsabil false (ecranul avertizeaza, nu spune „la mecanic”)', JSON.stringify(F.f6.avarii[2]))
  ok(F.t13 === 1 && F.t10 === 2, 'nu s-a dublat avaria lui 13; 10 are tichetul de documente + avaria noua')
  ok(egal(F.c7.avarii.map(a => [a.a, a.t, a.p]), [[7, 'nou', 'noua']]), 'respins = inchis: urmatorul raport deschide avarie noua (nu „exista”)')
  ok(F.f8.avarii[0].t === 'nou' && F.f8.avarii[0].resp === false && F.t15.st === 'deschis' && F.t15.resp === null && F.t15.atrib === null && F.t15.asig === 0, 'R9: implicitul fara dreptul de a primi tichete => tichet „deschis”, fara responsabil / asignare, spus in raspuns')
  ok(F.c9.aprov.stare === 'noua' && F.c9.aprov.resp === false, 'R9: fara implicit comercial => cererea pleaca fara responsabil, spus in raspuns')
  ok(F.c8b.avarii[0].deja && F.c8b.avarii[0].t === 'nou' && F.c8b.avarii[0].resp === false, 'R2: reluarea (raspuns pierdut) spune iar „fara responsabil” pentru tichetul deschis atunci', JSON.stringify(F.c8b))
  ok(F.c8c.avarii[0].deja && F.c8c.avarii[0].resp === true && egal(F.n8c, F.n8a), 'R2: dupa ce tichetul a fost atribuit de mana, reluarea spune responsabil = true; nicio scriere', JSON.stringify([F.c8c, F.n8c, F.n8a]))
}

console.log('t5 zi trecuta')
{
  ok(F.c5.zi === 'trecuta' && F.c5.avarii.length === 0 && F.c5.aprov.stare === 'zi_trecuta' && egal(F.c5, F.c5b), 'R1: raportul de ieri = zi trecuta, nimic (si la a doua trecere la fel)')
  ok(egal(F.n5, F.n6) && F.s12 === 'Functional', 'nicio scriere: tichete / probleme / evidenta neschimbate, utilajul ramane Functional')
}

console.log('t6 aprovizionarea')
{
  ok(F.c10.aprov.stare === 'actualizata' && F.a20 === true, 'text schimbat la reeditare => descrierea cererii deschise se actualizeaza')
  ok(F.c11.aprov.stare === 'neschimbata', 'acelasi text => neschimbata')
  ok(F.c12.aprov.stare === 'inchisa' && F.a30 === false, 'R8: cererea rezolvata nu se redeschide si nu se rescrie')
  ok(F.c13.aprov.stare === 'stearsa' && F.n8.tichete === F.n7.tichete - 1, 'R8: cererea stearsa nu se reface (fara tichet nou)', JSON.stringify([F.c13, F.n7, F.n8]))
  ok(F.c14.aprov.stare === 'actualizata' && F.n9.tichete === F.n8.tichete + 1 && F.ad.a === 'true' && F.ad.t === true, 'R7: cererea facuta de clientul vechi (fara evidenta, inserata de proba) e adoptata, nu dublata; intra in evidenta', JSON.stringify([F.c14, F.n8, F.n9, F.ad]))
  ok(F.c10.avarii.every(a => a.deja), 'reeditarea nu reface avariile (deja)')
}

console.log('t10 verificarea 6.3 r6: R11 a doua avarie a zilei, R11b reparat intre timp, R12 necesarul sters')
{
  ok(F.f15.avarii[0].t === 'nou' && F.f15.avarii[0].p === 'noua' && !F.f15.avarii[0].deja, 'R11: prima declarare (declarat_la = D1) = tichet nou')
  ok(F.c16.avarii[0].deja && F.c16.avarii[0].ti && F.c16.avarii[0].t === 'nou', 'R11: reparat intre timp, acelasi snapshot (D1) = deja + tichet_inchis (nu se redeschide, starea tichetului e citita din evidenta)', JSON.stringify(F.c16))
  ok(F.c16b.avarii[0].deja && F.c16b.avarii[0].ti, 'R11: ✕ apasat INAINTE de reparatie (D1b < reparat) = tot acoperit de tichetul inchis (deja + tichet_inchis)', JSON.stringify(F.c16b))
  ok(egal(F.n16, F.n15) && F.s16a === 'Functional', '... fara nicio scriere; utilajul ramane cum l-a lasat mecanicul (Functional)')
  ok(F.f17.avarii[0].t === 'nou' && F.f17.avarii[0].p === 'noua' && !F.f17.avarii[0].deja && F.f17.avarii[0].sc === true, 'R11: ✕ apasat din nou DUPA reparatie (D2) = a doua avarie a zilei: tichet nou + problema noua, Functional -> Nefunctional', JSON.stringify(F.f17))
  ok(F.n17.tichete === F.n16.tichete + 1 && F.n17.probleme === F.n16.probleme + 1 && F.n17.evidenta === F.n16.evidenta && F.s16b === 'Nefunctional' && F.t16b === true, '... un tichet si o problema in plus, evidenta nu creste (randul se rescrie), motivul nou in tichet', JSON.stringify([F.n16, F.n17, F.s16b, F.t16b]))
  ok(F.ev16 && F.ev16.t && F.ev16.st === 'nou' && F.ev16.ant === 1 && F.ev16.ant_t === 'nou' && F.ev16.ant_id === true && F.ev16.acelasi === false, 'evidenta rescrisa: tichetul nou, iar cel de dimineata ramane in rezultat.anterioare', JSON.stringify(F.ev16))
  ok(F.c18.avarii[0].deja && !F.c18.avarii[0].ti && F.c18b.avarii[0].deja && !F.c18b.avarii[0].ti && egal(F.n18, F.n17), 'R11: reluarea si ✕ apasat iar (D3) cat tichetul nou e DESCHIS = deja, nimic nou (nu se dubleaza)', JSON.stringify([F.c18, F.c18b]))
  ok(F.c19.avarii[0].t === 'reparat_intre_timp' && F.c19.avarii[0].p === null && F.c19.avarii[0].nr && F.c19.avarii[0].sc === false && !F.c19.avarii[0].deja, 'R11b: tichet de avarie INCHIS dupa declarare (D1 < inchis) = reparat_intre_timp: fara tichet nou, fara problema, spus cu numarul tichetului inchis', JSON.stringify(F.c19))
  ok(F.n19.tichete === F.n18b.tichete && F.n19.probleme === F.n18b.probleme && F.n19.evidenta === F.n18b.evidenta + 1 && F.s17a === 'Functional', '... nicio scriere in tichete / probleme / Logistica (doar evidenta), utilajul ramane Functional', JSON.stringify([F.n18b, F.n19, F.s17a]))
  ok(F.c20.avarii[0].deja && !F.c20.avarii[0].ti && F.c20.avarii[0].t === 'reparat_intre_timp', 'R11b: reluarea = deja + acelasi avertisment reparat_intre_timp, FARA tichet_inchis (review r7 P2: nu „era deja trimis”)', JSON.stringify(F.c20))
  ok(F.c21.avarii[0].t === 'nou' && !F.c21.avarii[0].deja && F.n21.tichete === F.n19.tichete + 1 && F.s17b === 'Nefunctional', 'R11b: ✕ apasat din nou DUPA inchidere (D2) = tichet nou, Nefunctional', JSON.stringify([F.c21, F.s17b]))
  ok(F.c21c.avarii[0].t === 'nou' && !F.c21c.avarii[0].deja && F.n21d.tichete === F.n21c.tichete + 1 && F.s18 === 'Nefunctional', 'review r7: reparat la -90 min, inchis din birou la -30 min, declarat la -60 min = avarie NOUA (reperul e data_rezolvare, nu inchiderea administrativa)', JSON.stringify([F.c21c, F.n21c, F.n21d, F.s18]))
  ok(F.c21e.avarii[0].t === 'nou' && F.c21e.avarii[0].p === 'noua' && F.p19 && F.p19.probleme === 2 && F.p19.note_scaun === 0 && F.p19.sursa_noua === 'raport' && F.n21f.probleme === F.n21e.probleme + 1 && F.n21f.note === F.n21e.note, 'R6 (review r7 P2): problema de alt fel scrisa de mana („Scaun rupt”) NU primeste nota; avaria primeste problema ei (sursa raport)', JSON.stringify([F.c21e, F.p19]))
  ok(F.c22.avarii[0].t === 'nou' && F.n22.tichete === F.n21b.tichete + 1, 'fara declarat_la (client vechi / pre-completat): regula veche R5 — tichetul inchis nu opreste avaria, tichet nou', JSON.stringify(F.c22))
  ok(F.f23.aprov.stare === 'noua', 'R12: necesarul „pietriș 1 mc” = cerere noua')
  ok(F.c24.aprov.stare === 'golita' && F.c24.aprov.nr && F.c24.aprov.resp === true && F.p24 && F.p24.st === 'atribuit' && F.p24.note === 1 && F.p24.cine && F.p24.text, 'R12: necesarul sters din raport = cererea RAMANE deschisa (atribuit), cu O nota vizibila (cine), textul vechi pastrat; raspuns golita', JSON.stringify([F.c24, F.p24]))
  ok(F.c25.aprov.stare === 'golita' && F.p25.note === 1 && egal(F.n25.tichete, F.n23.tichete), 'R12: a doua trecere cu necesarul gol = tot golita, nota NU se dubleaza, niciun tichet nou', JSON.stringify([F.c25, F.p25]))
  ok(F.c26.aprov.stare === 'actualizata' && F.p26.note === 0 && F.p26.text, 'R12: textul pus la loc = actualizata, descrierea rescrisa (nota dispare)', JSON.stringify([F.c26, F.p26]))
  ok(F.c27.aprov.stare === 'golita' && F.p27.note === 1 && F.p27.st === 'atribuit', 'R12: sters iar (NULL) = golita, o nota, cererea tot deschisa', JSON.stringify([F.c27, F.p27]))
  ok(F.c28.aprov.stare === 'fara' && egal(F.n28.tichete, F.n25.tichete), 'R12: cererea inchisa de Achizitii + necesar gol = fara (nimic de semnalat, nimic refacut)', JSON.stringify(F.c28))
  ok(F.c29.aprov.stare === 'golita' && F.n29.tichete === F.n28b.tichete && F.ad15 && F.ad15.a === 'true' && F.ad15.s === 'golita', 'R12: cererea veche (fara evidenta) a unui raport cu necesarul sters = adoptata + nota, golita (nu dublata, nu inchisa)', JSON.stringify([F.c29, F.ad15]))
}

console.log('t11 „azi” = ziua Romaniei si cand fusul sesiunii / serverului e altul (verificarea 6.3 r6 pct. 6)')
// fusul sesiunii se muta pe un fus in care data calendaristica DIFERA de cea a Romaniei acum (UTC+14 sau UTC-12 — unul din ele e mereu alta zi)
async function fusDiferit(d) {
  for (const z of ['Etc/GMT-14', 'Etc/GMT+12']) {
    await d.exec(`SET TIME ZONE '${z}'`)
    const r = await q1(d, "SELECT current_date <> (now() AT TIME ZONE 'Europe/Bucharest')::date AS dif")
    if (r.dif) return z
  }
  return null
}
async function probaFus(text) {
  const d = await baza(); const a = await aplica(d, text)
  if (!a.ok) return { err: a.err }
  const z = await fusDiferit(d)
  if (!z) return { err: 'niciun fus cu alta zi' }
  const rid = await raport(d, 1, 0, [U(7)], 'ciment')          // raportul de AZI (ziua Romaniei)
  const c = await apel(d, ID.M, rid)
  return { z, zi: c.err ? c.code : c.zi, n: (await numar(d)).tichete }
}
{
  const p = await probaFus(MIG)
  ok(!p.err && p.zi === 'azi' && p.n === 4, `raportul de azi (ziua Romaniei) e „azi” si cu fusul sesiunii ${p.z} (current_date = alta zi): tichetele pleaca`, p.err || JSON.stringify(p))
  const pm = await probaFus(MIG.replace("v_azi date := (now() AT TIME ZONE 'Europe/Bucharest')::date;", 'v_azi date := current_date;'))
  ok(!pm.err && pm.zi === 'trecuta', 'mutant: „azi” din current_date (fusul serverului) = raportul de azi ar fi „zi trecuta” — prins', JSON.stringify(pm))
}

console.log('t7 entitate_id text (alt tip in productie)')
{
  const dt = await baza({ entitate: 'text' })
  const a = await aplica(dt)
  ok(a.ok, 'aplicarea trece cu entitate_id text')
  const Ft = a.ok ? await ruleaza(dt) : null
  const cheie = o => { const c = { ...o }; for (const k of Object.keys(c)) if (/^R\d+$/.test(k)) delete c[k]; return c }
  const difera = Ft ? Object.keys(cheie(F)).filter(k => !egal(Ft[k], F[k])).map(k => `${k}: ${JSON.stringify(Ft[k])} vs ${JSON.stringify(F[k])}`) : ['aplicarea a picat']
  ok(Ft && egal(cheie(Ft), cheie(F)), 'aceleasi fapte ca pe bigint (dedup prin text, scriere prin cast de atribuire)', difera.join(' | '))
}

console.log('t8 revenire')
{
  const d = await baza(); await aplica(d)
  const r0 = await revino(d)
  ok(r0.ok, 'revenire pe evidenta goala', r0.err)
  ok((await d.query("SELECT to_regprocedure('public.fn_raport_zilnic_tichete(bigint)') IS NULL AND to_regclass('public.raport_zilnic_tichete') IS NULL AS n")).rows[0].n, 'functia si tabelul sterse')
  ok(!(await revino(d)).ok, 'a doua revenire = refuz')
  const ra = await aplica(d)
  ok(ra.ok, 'reaplicare dupa revenire', ra.err)
  const F2 = await ruleaza(d)
  ok(egal(F2.f1, F.f1), 'reaplicata functioneaza la fel')
  const r = await revino(d)
  ok(!r.ok && /are randuri/.test(r.err) && (await d.query("SELECT to_regclass('public.raport_zilnic_tichete') IS NOT NULL AS e")).rows[0].e, 'L14: cu randuri in evidenta revenirea refuza, nimic sters')
  const DERIVE = [
    ['corp schimbat', "CREATE OR REPLACE FUNCTION public.fn_raport_zilnic_tichete(p_raport_id bigint) RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public, pg_temp AS $x$ BEGIN RETURN '{}'::jsonb; END $x$", /functia nu e cea livrata/],
    ['anon in plus', 'GRANT EXECUTE ON FUNCTION public.fn_raport_zilnic_tichete(bigint) TO anon', /functia nu e cea livrata/],
    ['PUBLIC in plus', 'GRANT EXECUTE ON FUNCTION public.fn_raport_zilnic_tichete(bigint) TO PUBLIC', /functia nu e cea livrata/],
    ['authenticated scos', 'REVOKE EXECUTE ON FUNCTION public.fn_raport_zilnic_tichete(bigint) FROM authenticated', /functia nu e cea livrata/],
    ['politica pe evidenta', 'CREATE POLICY x ON public.raport_zilnic_tichete FOR SELECT TO authenticated USING (true)', /tabelul nu e cel livrat/],
    ['drept pe evidenta', 'GRANT SELECT ON public.raport_zilnic_tichete TO authenticated', /tabelul nu e cel livrat/],
    ['coloana in plus', 'ALTER TABLE public.raport_zilnic_tichete ADD COLUMN x int', /tabelul nu e cel livrat/],
    ['UNIQUE scos', 'ALTER TABLE public.raport_zilnic_tichete DROP CONSTRAINT raport_zilnic_tichete_unic', /tabelul nu e cel livrat/],
    // derive care pastreaza numele / tipurile (review r1 P1-2): forma EXACTA trebuie sa le prinda
    ['NOT NULL scos de pe rezultat', 'ALTER TABLE public.raport_zilnic_tichete ALTER COLUMN rezultat DROP NOT NULL', /tabelul nu e cel livrat/],
    ['default scos de pe creat_la', 'ALTER TABLE public.raport_zilnic_tichete ALTER COLUMN creat_la DROP DEFAULT', /tabelul nu e cel livrat/],
    ['CHECK schimbat cu acelasi nume', "ALTER TABLE public.raport_zilnic_tichete DROP CONSTRAINT raport_zilnic_tichete_fel_check; ALTER TABLE public.raport_zilnic_tichete ADD CONSTRAINT raport_zilnic_tichete_fel_check CHECK (fel IN ('avarie', 'aprovizionare', 'altceva'))", /tabelul nu e cel livrat/],
    ['UNIQUE refacut fara NULLS NOT DISTINCT', 'ALTER TABLE public.raport_zilnic_tichete DROP CONSTRAINT raport_zilnic_tichete_unic; ALTER TABLE public.raport_zilnic_tichete ADD CONSTRAINT raport_zilnic_tichete_unic UNIQUE (raport_id, fel, activ_id)', /tabelul nu e cel livrat/],
    ['FK fara ON DELETE CASCADE, acelasi nume', 'ALTER TABLE public.raport_zilnic_tichete DROP CONSTRAINT raport_zilnic_tichete_raport_id_fkey; ALTER TABLE public.raport_zilnic_tichete ADD CONSTRAINT raport_zilnic_tichete_raport_id_fkey FOREIGN KEY (raport_id) REFERENCES public.rapoarte_zilnice(id)', /tabelul nu e cel livrat/],
    ['index in plus', 'CREATE INDEX x_idx ON public.raport_zilnic_tichete (tichet_id)', /tabelul nu e cel livrat/],
    ['FORCE RLS', 'ALTER TABLE public.raport_zilnic_tichete FORCE ROW LEVEL SECURITY', /tabelul nu e cel livrat/],
    ['vedere dependenta', 'CREATE VIEW public.v_x AS SELECT * FROM public.raport_zilnic_tichete', /depind/]
  ]
  for (const [nume, sql, re] of DERIVE) {
    const d2 = await baza(); await aplica(d2); await d2.exec(sql)
    const rv = await revino(d2)
    const ramane = (await d2.query("SELECT to_regprocedure('public.fn_raport_zilnic_tichete(bigint)') IS NOT NULL AND to_regclass('public.raport_zilnic_tichete') IS NOT NULL AS e")).rows[0].e
    ok(!rv.ok && re.test(rv.err) && ramane, `deriva (${nume}) = revenirea refuza, nimic sters`, rv.err || 'a trecut')
  }
  // lacatul revenirii (review r1 P1-1): garda ia ACCESS EXCLUSIVE pe evidenta inainte de verificarile pe date si il tine pana la COMMIT
  const GARDA = REV.slice(0, REV.indexOf('SET LOCAL search_path'))
  const lacat = async (text, eticheta) => {
    const d3 = await baza(); await aplica(d3)
    await d3.exec(`BEGIN ISOLATION LEVEL READ COMMITTED; SELECT set_config('gazpet.livrare_migrare', '${NUME}_ROLLBACK:' || txid_current(), true);`)
    let garda = null
    try { await d3.exec(text) } catch (e) { garda = e.message }
    const l = garda ? null : (await d3.query("SELECT count(*) AS n FROM pg_locks WHERE relation = 'public.raport_zilnic_tichete'::regclass AND mode = 'AccessExclusiveLock' AND granted")).rows[0]
    await d3.exec('ROLLBACK')
    return { garda, tinut: l ? Number(l.n) === 1 : false }
  }
  const lk = await lacat(GARDA)
  ok(!lk.garda && lk.tinut, 'garda revenirii tine ACCESS EXCLUSIVE pe evidenta (pg_locks) dupa verificari, pana la sfarsitul tranzactiei', lk.garda)
  const lkMut = await lacat(GARDA.replace(/\n\s*LOCK TABLE public\.raport_zilnic_tichete IN ACCESS EXCLUSIVE MODE NOWAIT;/, ''))
  ok(!lkMut.garda && !lkMut.tinut, 'mutant: revenirea fara LOCK = lacatul lipseste (prins de proba)')
  ok(REV.indexOf('LOCK TABLE public.raport_zilnic_tichete IN ACCESS EXCLUSIVE MODE NOWAIT;') < REV.indexOf('IF EXISTS (SELECT 1 FROM public.raport_zilnic_tichete) THEN'), 'LOCK-ul vine INAINTEA verificarii „evidenta are randuri”')
  const a = MIG.indexOf('AS $fn$') + 7, corp = MIG.slice(a, MIG.indexOf('$fn$;', a))
  const amp = createHash('md5').update(corp + '|true|postgres|{"search_path=public, pg_temp"}|v').digest('hex')
  ok(REV.includes(`'${amp}'`), 'amprenta din revenire = md5(corp | DEFINER | postgres | search_path | volatil) din migrare')
  const cat = (await d.query("SELECT md5(replace(p.prosrc, chr(13), '') || '|' || p.prosecdef::text || '|' || pg_get_userbyid(p.proowner) || '|' || coalesce(p.proconfig::text, '') || '|' || p.provolatile::text) AS m FROM pg_proc p WHERE p.oid = 'public.fn_raport_zilnic_tichete(bigint)'::regprocedure")).rows[0].m
  ok(cat === amp, '... si egala cu ce calculeaza revenirea din catalog')
}

console.log('t9 mutanti (fiecare trebuie prins: aplicare refuzata sau fapte diferite)')
const MUTANTI = [
  ['R1 scoasa (zi trecuta trimite)', s => s.replace('IF r.data IS DISTINCT FROM v_azi THEN', 'IF false THEN')],
  ['drept pe santier scos', s => s.replace('IF NOT public.fn_raport_santier_drept(r.site_id) THEN', 'IF false THEN')],
  ['autorul = mecanicul, nu cel logat', s => s.replace("CASE WHEN v_mec IS NULL THEN 'deschis' ELSE 'atribuit' END, v_uid, now(),", "CASE WHEN v_mec IS NULL THEN 'deschis' ELSE 'atribuit' END, coalesce(v_mec, v_uid), now(),")],
  ['R4: orice stare devine Nefunctional', s => s.replace("IF v_stare = 'Functional' THEN", "IF v_stare IS DISTINCT FROM 'Nefunctional' THEN")],
  ['R5: tichetele inchise opresc avaria', s => s.replace('AND t.entitate_id::text = v_activ::text AND t.status = ANY (c_deschise)', 'AND t.entitate_id::text = v_activ::text')],
  ['R5: fara dedup pe tichet deschis', s => s.replace('AND t.entitate_id::text = v_activ::text AND t.status = ANY (c_deschise)', 'AND false')],
  // (contextul `c_deschise` tinteste interogarea R5, nu pe cea a R11b, care are acelasi filtru pe fel)
  ['R5: tichetul de alt fel opreste avaria', s => s.replace("AND t.subcategorie IN ('avarie_utilaj', 'defectiune_auto') AND t.entitate_tip IN ('activ', 'auto')\n       AND t.entitate_id::text = v_activ::text AND t.status = ANY (c_deschise)", '\n       AND t.entitate_id::text = v_activ::text AND t.status = ANY (c_deschise)')],
  ['R6: problema legata de tichetul existent (de mana)', s => s.replace("'deschisa', 'major', v_site, 'raport', CASE WHEN v_tichet_stare = 'nou' THEN v_tichet END, r.data, v_uid)", "'deschisa', 'major', v_site, 'raport', v_tichet, r.data, v_uid)")],
  ['R6: nota dublata in aceeasi zi', s => s.replace("WHERE j.problema_id = v_prob AND j.data = r.data AND j.text LIKE 'Semnalat din raportul zilnic%'", 'WHERE false')],
  ['R2: fara CONTINUE la deja (a doua trecere rescrie)', s => s.replace("v_avarii := v_avarii || (v_rez || jsonb_build_object('deja', true, 'responsabil', coalesce(v_resp, false))); CONTINUE;", "v_avarii := v_avarii || (v_rez || jsonb_build_object('deja', true, 'responsabil', coalesce(v_resp, false)));")],
  ['UNIQUE scos din evidenta', s => s.replace('  CONSTRAINT raport_zilnic_tichete_unic UNIQUE NULLS NOT DISTINCT (raport_id, fel, activ_id)\n', '  CONSTRAINT raport_zilnic_tichete_unic CHECK (true)\n')],
  ['R9: responsabilul fara stegul de primire', s => s.replace("WHERE d.departament = 'logistica' AND (p.is_owner IS TRUE OR p.receive_tichete_logistica IS TRUE);", "WHERE d.departament = 'logistica';")],
  ['R8: cererea inchisa se rescrie', s => s.replace('IF v_ex.status = ANY (c_inchise) THEN', 'IF false THEN')],
  ['R7: cererea veche nu e adoptata (dublura)', s => s.replace("SELECT t.id INTO v_tichet FROM public.tichete t WHERE t.subcategorie = 'aprovizionare_santier' AND t.entitate_id::text = r.id::text ORDER BY t.id LIMIT 1;", 'v_tichet := NULL;')],
  ['R8: cererea stearsa se reface', s => s.replace("IF v_in_evidenta AND v_tichet IS NULL THEN\n      v_aprov := jsonb_build_object('stare', 'stearsa');", "IF false THEN\n      v_aprov := jsonb_build_object('stare', 'stearsa');")],
  ['R10: utilajul fara fisa primeste tichet (id inventat)', s => s.replace("IF NOT FOUND THEN v_manuale := v_manuale || to_jsonb(v_eticheta); CONTINUE; END IF;", '')],
  ['EXECUTE pentru PUBLIC', s => s.replace('GRANT EXECUTE ON FUNCTION public.fn_raport_zilnic_tichete(bigint) TO authenticated;', 'GRANT EXECUTE ON FUNCTION public.fn_raport_zilnic_tichete(bigint) TO authenticated, PUBLIC;')],
  ['INVOKER in loc de DEFINER', s => s.replace('LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public, pg_temp AS $fn$', 'LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path = public, pg_temp AS $fn$')],
  ['evidenta citibila de client', s => s.replace('REVOKE ALL ON TABLE public.raport_zilnic_tichete FROM PUBLIC, anon, authenticated, service_role;', 'REVOKE ALL ON TABLE public.raport_zilnic_tichete FROM PUBLIC, anon, service_role;')],
  ['fara verificarea triggerului de numar', s => s.replace("AND NOT t.tgisinternal AND t.tgenabled IN ('O', 'A') AND (t.tgtype & 1) <> 0 AND (t.tgtype & 2) <> 0 AND (t.tgtype & 4) <> 0\n                   AND t.tgqual IS NULL) THEN", 'AND false) THEN')],
  ['R2: la reluare responsabilul ramane cel de atunci (nu cel de acum)', s => s.replace("v_avarii := v_avarii || (v_rez || jsonb_build_object('deja', true, 'responsabil', coalesce(v_resp, false))); CONTINUE;", "v_avarii := v_avarii || (v_rez || jsonb_build_object('deja', true)); CONTINUE;")],
  // verificarea 6.3 r6
  ['R11: tichetul inchis + ✕ din nou nu deschide nimic (ramane deja)', s => s.replace('IF v_declarat IS NOT NULL AND (v_declarat_ev IS NULL OR v_declarat > v_declarat_ev) AND (v_inchis_la IS NULL OR v_inchis_la < v_declarat) THEN', 'IF false THEN')],
  ['R11: starea tichetului din evidenta ignorata (mereu deja)', s => s.replace("IF v_t_status IS NOT NULL AND v_t_status <> ALL (c_inchise) AND (v_rez->>'tichet') IS DISTINCT FROM 'reparat_intre_timp' THEN", 'IF true THEN')],
  ['R11: tichetul DESCHIS de atunci ignorat (✕ din nou dubleaza)', s => s.replace("IF v_t_status IS NOT NULL AND v_t_status <> ALL (c_inchise) AND (v_rez->>'tichet') IS DISTINCT FROM 'reparat_intre_timp' THEN", 'IF false THEN')],
  ['R11: ✕ apasat INAINTE de reparatie trece drept avarie noua', s => s.replace('AND (v_inchis_la IS NULL OR v_inchis_la < v_declarat) THEN', 'THEN')],
  ['R11: evidenta „exista” fara tichet (id-ul doar din evidenta.tichet_id)', s => s.replace("coalesce(g.tichet_id, nullif(g.rezultat->>'tichet_id', '')::bigint) INTO v_rez, v_tichet", 'g.tichet_id INTO v_rez, v_tichet')],
  ['R11b: reparat intre timp nevazut (tichet nou peste reparatie)', s => s.replace('AND t.entitate_id::text = v_activ::text AND t.status = ANY (c_inchise) AND coalesce(t.data_rezolvare, t.data_inchidere) > v_declarat', 'AND false')],
  ['R11b: aplicata si fara declarat_la (orice tichet inchis opreste avaria)', s => s.replace("    IF v_declarat IS NOT NULL THEN\n      SELECT t.id, t.numar_tichet INTO v_tichet, v_numar FROM public.tichete t", '    IF true THEN\n      SELECT t.id, t.numar_tichet INTO v_tichet, v_numar FROM public.tichete t').replace("AND coalesce(t.data_rezolvare, t.data_inchidere) > v_declarat", "AND coalesce(t.data_rezolvare, t.data_inchidere) > coalesce(v_declarat, '-infinity'::timestamptz)")],
  // review r7
  ['R11b: inchiderea administrativa drept reparatie (greatest in loc de coalesce)', s => s.replace('AND t.status = ANY (c_inchise) AND coalesce(t.data_rezolvare, t.data_inchidere) > v_declarat', 'AND t.status = ANY (c_inchise) AND greatest(t.data_rezolvare, t.data_inchidere) > v_declarat')],
  ['R11: in evidenta, inchiderea administrativa drept reparatie (greatest)', s => s.replace('SELECT t.status, coalesce(t.data_rezolvare, t.data_inchidere), t.persoana_responsabila IS NOT NULL INTO v_t_status, v_inchis_la, v_resp', 'SELECT t.status, greatest(t.data_rezolvare, t.data_inchidere), t.persoana_responsabila IS NOT NULL INTO v_t_status, v_inchis_la, v_resp')],
  ['R11b: la reluare reparat_intre_timp devine deja + tichet_inchis', s => s.replace("ELSIF (v_rez->>'tichet') = 'reparat_intre_timp' THEN", 'ELSIF false THEN')],
  ['R6: nota pe problema de alt fel scrisa de mana', s => s.replace(" AND (p.sursa = 'raport' OR (v_tichet IS NOT NULL AND p.tichet_id = v_tichet))", '')],
  ['R12: necesarul sters nu lasa nota (fara)', s => s.replace('IF FOUND AND NOT (v_ex.status = ANY (c_inchise)) THEN', 'IF false THEN')],
  ['R12: nota dublata la fiecare trecere', s => s.replace("IF coalesce(v_ex.descriere, '') NOT LIKE '%Necesarul a fost ȘTERS din raportul zilnic%' THEN", 'IF true THEN')],
  ['R12: cererea se inchide singura', s => s.replace("UPDATE public.tichete SET descriere = coalesce(descriere, '') || v_nota_text WHERE id = v_tichet;", "UPDATE public.tichete SET descriere = coalesce(descriere, '') || v_nota_text, status = 'inchis' WHERE id = v_tichet;")],
  ['R12: cererea inchisa primeste si ea nota', s => s.replace('IF FOUND AND NOT (v_ex.status = ANY (c_inchise)) THEN', 'IF FOUND THEN')],
  ['6.3 P2: la „exista” responsabilul nu se spune (false mereu)', s => s.replace("'responsabil', CASE WHEN v_tichet_stare = 'nou' THEN v_mec IS NOT NULL ELSE coalesce(v_resp, false) END,", "'responsabil', (v_tichet_stare = 'nou' AND v_mec IS NOT NULL),")]
  // (cursa „cererea stearsa intre citirea id-ului si lock” nu se poate juca pe o conexiune: mutantul ei il prinde proba de clona I3, cu doua sesiuni;
  //  „azi” din fusul serverului: t11)
]
const REF = (() => { const c = { ...F }; for (const k of Object.keys(c)) if (/^R\d+$/.test(k)) delete c[k]; return c })()
for (const [nume, f] of MUTANTI) {
  const t = f(MIG)
  if (t === MIG) { ok(false, `mutant ${nume}: inlocuirea nu s-a aplicat`); continue }
  const d = await baza()
  const a = await aplica(d, t)
  let prins = !a.ok, cum = 'aplicare refuzata'
  if (!prins) {
    let Fm
    try { Fm = await ruleaza(d); for (const k of Object.keys(Fm)) if (/^R\d+$/.test(k)) delete Fm[k] } catch (e) { Fm = { eroare: e.message } }
    prins = !egal(Fm, REF); cum = 'fapte diferite'
    if (!prins && nume === 'fara verificarea triggerului de numar') {
      // preflight-ul slabit nu schimba comportamentul cu triggerul prezent: il prinde scheletul fara trigger (aplicarea trebuia refuzata)
      const d2 = await baza({ trigger: false }); const a2 = await aplica(d2, t)
      prins = a2.ok; cum = 'aplicarea trece fara trigger (preflight-ul slabit)'
    }
  }
  ok(prins, `mutant ${nume}: prins (${cum})`)
}

console.log(`\n${nrOk} OK, ${esec} NU`)
process.exit(esec ? 1 : 0)
