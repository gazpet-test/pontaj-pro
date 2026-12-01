// Proba LOCALĂ a migrării 20270123a (CTC S0b: registrul comun al documentelor emise + sursele extinse din ctc_documente_carte) pe PGlite — NU atinge
// nicio bază reală.
// Baza: scheletul S0a (supabase/tests/20270122a_ctc_carte_schelet_schelet.sql) + scheletul S0b (supabase/tests/20270123a_ctc_registru_documente_schelet.sql),
//   apoi migrarea S0a 20270122a REALĂ, livrată prin pașii runnerului (ca pe producția de azi, unde e aplicată). Migrarea S0b rulează ca runnerul:
//   plafonul 5000 + marcajele prologului + PAȘII REALI L15 v2 (scripts/livrare_amprenta_gen.sh) + garda finală reală (lm_fin); revenirea cu 2000.
// 0. Validatorul runnerului: migrarea cu 5000, revenirea cu 2000; declarația IZO_PORTI.
// 1. Scheletul reproduce VERBATIM blocurile citite (20270114a sud_buletine + fn_sud_drept, 20260914, 20261209a); amprentele cerute în $pre$ = corpurile
//    din bază și, pentru S0a, = blocul DETALII al revenirii 20270122a (sursă independentă); listele v_straine / v_proprii; detaliul funcțiilor din revenire
//    = calculat (--scrie-detalii îl rescrie).
// 2. Comportamentul = dry-run-ul de pe clonă (6 blocuri + TOTUL OK, ROLLBACK, nimic rămas) + verificări proprii (cheia seriei = CHECK-ul, rolurile =
//    CHECK-ul S0a, rândurile vechi ctc_documente_carte neschimbate de aplicare, contul restrâns în Execuție nu leagă proba altui proiect).
// 3. Livrarea L15 v2: manifestul generat (ROLLBACK) = lista revizuită supabase/tests/<NUME>.l15.obiecte.tsv; livrarea aprobată trece; GLOBAL greșit /
//    manifest incomplet = refuzul RUNNERULUI.
// 4. Refuzurile migrării (nimic schimbat) și ale revenirii; apply → revenire → re-apply; revenirea refuză cu date / derivă.
// 5. MUTANȚI: comportamentali (postcondițiile scoase: dry-run-ul trebuie să-i prindă), structurali (postcondițiile îi prind), pe gărzile de stare
//    ale migrării și ale revenirii (același scenariu, alt rezultat).
// Rulare (din rădăcina repo-ului; cere bash + python3 în PATH): npm install --no-save @electric-sql/pglite && node scripts/pglite/test_ctc_registru_local.mjs
//   (--scrie-obiecte rescrie lista revizuită L15 din manifestul generat; --scrie-detalii rescrie detaliul funcțiilor din revenire)
import { PGlite } from '@electric-sql/pglite'
import { readFileSync, writeFileSync, mkdtempSync, existsSync, mkdirSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { tmpdir } from 'node:os'
import { dirname, resolve, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')
const TMP = mkdtempSync(join(tmpdir(), 's0b_'))
const citeste = rel => readFileSync(join(ROOT, rel), 'utf8').replace(/\r/g, '')
const NUME = '20270123a_ctc_registru_documente', NUME_REV = NUME + '_ROLLBACK', NUME_S0A = '20270122a_ctc_carte_schelet'
const F_MIG = `supabase/migrations/${NUME}.sql`, F_REV = `supabase/revenire/${NUME_REV}.sql`
const F_DRY = `supabase/tests/${NUME}_dryrun.sql`, F_OBIECTE = `supabase/tests/${NUME}.l15.obiecte.tsv`
const SCHELET_S0A = citeste('supabase/tests/20270122a_ctc_carte_schelet_schelet.sql'), SCHELET = citeste(`supabase/tests/${NUME}_schelet.sql`)
const MIG_S0A = citeste(`supabase/migrations/${NUME_S0A}.sql`), REV_S0A = citeste(`supabase/revenire/${NUME_S0A}_ROLLBACK.sql`)
const DRY = citeste(F_DRY)
let MIG = citeste(F_MIG), REV = citeste(F_REV)
const F_CONC = `supabase/tests/${NUME}_concurenta.sh`, CONC = existsSync(join(ROOT, F_CONC)) ? citeste(F_CONC) : ''
const M0114 = citeste('supabase/migrations/20270114a_izometrie_buletine_ndt.sql'), M0914 = citeste('supabase/migrations/20260914_executie_probe_presiune.sql')
const M1209 = citeste('supabase/migrations/20261209a_executie_acces_proiect.sql'), M1029 = citeste('supabase/migrations/20261029a_executie_pachete_rls_strans.sql')
// funcțiile fn_ctc_ străine, EXACT după nume: autorizațiile (5), rubrica S2b (2), scheletul S0a (21)
const STRAINE = ['fn_ctc_autorizatii_drept', 'fn_ctc_autorizatii_sudori', 'fn_ctc_autorizatie_fisier', 'fn_ctc_autorizatii_ndt',
  'fn_ctc_autorizatie_ndt_fisier', 'fn_ctc_responsabil_adauga', 'fn_ctc_responsabil_retrage',
  'fn_ctc_drept', 'fn_ctc_carte_drept', 'fn_ctc_config_optiuni', 'fn_ctc_config_valori', 'fn_ctc_pccvi_tipuri',
  'fn_ctc_numerotare_valida', 'fn_ctc_volume_valide', 'fn_ctc_segmente_valide', 'fn_ctc_config_setari_valide',
  'fn_ctc_unitate_garda', 'fn_ctc_pccvi_garda', 'fn_ctc_config_garda', 'fn_ctc_confirmare_garda', 'fn_ctc_carti_proiect_inghetat',
  'fn_ctc_refuz_stergere', 'fn_ctc_config_noua', 'fn_ctc_unitate_adauga', 'fn_ctc_unitate_retrage', 'fn_ctc_pccvi_rand_salveaza',
  'fn_ctc_pccvi_amprenta', 'fn_ctc_pccvi_confirma']
const STRAINE_SQL = `ARRAY[${STRAINE.map(n => `'${n}'`).join(', ')}]`

let esec = 0
const ok = (cond, msg) => { if (cond) console.log('  OK  ' + msg); else { esec++; console.log('  NU  ' + msg) } }
const aplica = (text, lista) => {
  let t = text
  for (const [din, in_] of lista) { if (!t.includes(din)) throw new Error('mutantul nu găsește textul: ' + din.slice(0, 100)); t = t.split(din).join(in_) }
  return t
}
const FARA_POST = t => { const a = t.indexOf('DO $post$'), b = t.indexOf('END $post$;') + 'END $post$;'.length; return t.slice(0, a) + "DO $post$ BEGIN RAISE NOTICE 'postconditii scoase (mutant)'; END $post$;" + t.slice(b) }

// ── uneltele runnerului (aceleași funcții ca livrare_migrare.sh) ──
const gen = (...a) => execFileSync('bash', [join(ROOT, 'scripts/livrare_amprenta_gen.sh'), ...a], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
const validator = (fisier, ...opt) => {
  try {
    const o = execFileSync('bash', ['-c', 'exec python3 "$@"', '_', join(ROOT, 'scripts/livrare_validator.py'), fisier, 'reg_0123456789abcdef', ...opt],
      { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
    return { ok: true, out: o.trim() }
  } catch (e) { return { ok: false, out: String(e.stderr || e.message).trim() } }
}
const PLAFON_LIVRARE = Number(execFileSync('bash', ['-c', '. "$1"; printf %s "$AG_PLAFON_MS"', '_', join(ROOT, 'scripts/livrare_amprenta.sh')], { encoding: 'utf8' }))
const PLAFON_REVENIRE = 2000
const garda = (nume, plafon, final) => execFileSync('bash', ['-c', '. "$1"; lm_fin "$2" "$3" "$4" lock', '_', join(ROOT, 'scripts/livrare_mesaj.sh'), nume, String(plafon), final], { encoding: 'utf8' })

const U = {
  OWNER: '00000000-0000-0000-0000-0000000000b1', VIEWER: '00000000-0000-0000-0000-0000000000b2', EDITOR: '00000000-0000-0000-0000-0000000000b3',
  RESTRANS: '00000000-0000-0000-0000-0000000000b4', NIMIC: '00000000-0000-0000-0000-0000000000b5', VECHI: '00000000-0000-0000-0000-0000000000b6',
  SUBMP: '00000000-0000-0000-0000-0000000000b7',
}
// SUBMP = editor pe sub-modulul 'ctc.carti' și MP-ul proiectului A (aceeași fișă ca EDITOR): scrierea pe buletine DA (MP), citirea fișierelor NU
// (fn_executie_pachete_acces cere modulul 'ctc' exact) → legarea unui buletin = 42501 (Jakarinos r1 P2)
// conturile probei (constrângerile producției din scheletul S0a: profiles.id → auth.users, rolul explicit, modulele în app_modules); RESTRANS = editor CTC
// restrâns în Execuție la proiectul B (executie_acces_proiect). Angajații 3–4 NU au cont (fixtura dry-run-ului își alege MP-ul dintre ei).
// Rândurile vechi ale cărții A (upload + arhiva comenzilor) arată că aplicarea nu schimbă date existente.
const DATE = `
INSERT INTO auth.users (id) VALUES ('${U.OWNER}'), ('${U.VIEWER}'), ('${U.EDITOR}'), ('${U.RESTRANS}'), ('${U.NIMIC}'), ('${U.VECHI}'), ('${U.SUBMP}');
INSERT INTO public.app_modules (key, parent_key, name, is_active) VALUES ('ctc.carti', 'ctc', 'CTC cărți (sintetic)', true);
INSERT INTO public.employees (name) VALUES ('ANGAJAT UNU'), ('ANGAJAT DOI'), ('ANGAJAT TREI'), ('ANGAJAT PATRU');
INSERT INTO public.profiles (id, name, role, is_owner, can_access_ctc, employee_id) VALUES ('${U.OWNER}', 'OWNER', 'teren', true, false, NULL),
  ('${U.VIEWER}', 'VIEWER', 'teren', false, true, NULL), ('${U.EDITOR}', 'EDITOR', 'teren', false, true, 1), ('${U.RESTRANS}', 'RESTRANS', 'teren', false, true, 2),
  ('${U.NIMIC}', 'NIMIC', 'teren', false, false, NULL), ('${U.VECHI}', 'VECHI', 'teren', false, true, NULL), ('${U.SUBMP}', 'SUBMP', 'teren', false, true, 1);
INSERT INTO public.user_module_access (profile_id, module, access_level) VALUES ('${U.VIEWER}', 'ctc', 'viewer'), ('${U.EDITOR}', 'ctc', 'editor'),
  ('${U.RESTRANS}', 'ctc', 'editor'), ('${U.NIMIC}', 'executie', 'admin'), ('${U.SUBMP}', 'ctc.carti', 'editor');
INSERT INTO public.executie_proiecte (cod_intern, nume, beneficiar, mp_employee_id) VALUES ('PA', 'Proiect A', 'Transgaz', 1), ('PB', 'Proiect B', 'Transgaz', 2);
INSERT INTO public.executie_tronsoane (proiect_id, cod, km_start_m, km_end_m) VALUES (1, 'T1', 0, 12500), (2, 'T9', 0, 1000);
INSERT INTO public.executie_acces_proiect (profile_id, proiect_id, nivel) VALUES ('${U.RESTRANS}', 2, 'editor');
INSERT INTO public.ctc_carti (proiect_id, denumire_obiectiv) VALUES (1, 'Cartea A'), (2, 'Cartea B');
INSERT INTO public.comenzi_furnizor_documente (fisier_path) VALUES ('cf/1.pdf');
INSERT INTO public.ctc_documente_carte (carte_id, categorie, denumire_document, ordine, fisier_path) VALUES (1, 'A', 'upload vechi', 10, 'c/1.pdf');
INSERT INTO public.ctc_documente_carte (carte_id, categorie, denumire_document, ordine, sursa, fisier_bucket, fisier_path, cfd_id) VALUES (1, 'B', 'din comenzi', 20, 'arhiva_comenzi', 'comenzi-furnizor', 'cf/1.pdf', 1);
INSERT INTO public.executie_probe_presiune (proiect_id, denumire, fisier_path, fisier_nume) VALUES (1, 'proba A', 'probe-presiune/1/a.pdf', 'a.pdf'), (2, 'proba B', 'probe-presiune/2/b.pdf', 'b.pdf');
INSERT INTO public.executie_probe_tronsoane (proiect_id, cod, km_de_la_m, km_pana_la_m) VALUES (1, 'P1', 0, 1000);
INSERT INTO public.sud_buletine (proiect_id, tronson_id, metoda, numar, numar_cheie, data_buletin, fisier_path, fisier_nume, fisier_sha256, stare, incarcat_de, confirmat_de, confirmat_la)
  VALUES (1, 1, 'PM', 'B-1', 'B1', DATE '2026-11-02', '1/1/b1.pdf', 'b1.pdf', repeat('d', 64), 'confirmat', '${U.EDITOR}', '${U.EDITOR}', now());`
const randuriVechi = async db => (await db.query(`SELECT md5(jsonb_agg(to_jsonb(d) - 'referinta_id' ORDER BY d.id)::text) AS m, count(*)::int AS n FROM public.ctc_documente_carte d`)).rows[0]

async function livreaza(db, text, { nume = NUME, plafon = PLAFON_LIVRARE, marcajPlafon = plafon, ag = true, marcaj = true, aprobat = '-', manifest = null, final = 'COMMIT' } = {}) {
  await db.exec(plafon === null ? 'RESET transaction_timeout' : `SET transaction_timeout = ${plafon}`)
  const T = randomBytes(8).toString('hex')
  const prolog = [marcaj ? `SELECT set_config('gazpet.livrare_migrare', '${nume}:' || txid_current(), true);` : '',
    marcajPlafon === null ? '' : `SELECT set_config('gazpet.plafon_tranzactie', '${marcajPlafon}:' || txid_current(), true);`].join('\n')
  const ina = ag ? gen('inainte', T, aprobat) : ''
  const dupa = ag && manifest !== null ? gen('dupa', T, aprobat, manifest) : ''
  const note = []
  try {
    await db.exec(`BEGIN ISOLATION LEVEL READ COMMITTED;\n${prolog}`)
    await db.exec(`${ina}\n${text}\n;\n${dupa}`, { onNotice: n => note.push(n.message) })
    await db.exec(final, { onNotice: n => note.push(n.message) })
    return { ok: true, note }
  } catch (e) {
    try { await db.exec('ROLLBACK') } catch { /* închisă */ }
    return { ok: false, eroare: String(e.message), note }
  } finally { await db.exec('RESET transaction_timeout') }
}
const revino = (db, text = REV, o = {}) => livreaza(db, text, { nume: NUME_REV, plafon: PLAFON_REVENIRE, ag: false, ...o })
// baza = producția de azi: S0a aplicată prin runner (cu date opționale)
async function bazaNoua({ date = true, s0a = true } = {}) {
  const db = await PGlite.create()
  await db.exec(SCHELET_S0A)
  await db.exec(SCHELET)
  if (date) await db.exec(DATE)
  if (s0a) {
    const a = await livreaza(db, MIG_S0A, { nume: NUME_S0A })
    if (!a.ok) throw new Error('S0a nu se aplică pe schelet: ' + a.eroare)
  }
  return db
}

const stare = async db => (await db.query(`SELECT
    (SELECT string_agg(relname::text, ',' ORDER BY relname::text) FROM pg_class WHERE relnamespace = 'public'::regnamespace AND relkind IN ('r', 'v')
       AND (relname LIKE 'ctc\\_registru%' OR relname = 'v_ctc_registru')) AS relatii,
    (SELECT string_agg(proname::text, ',' ORDER BY proname::text) FROM pg_proc WHERE pronamespace = 'public'::regnamespace AND proname LIKE 'fn\\_ctc\\_%' AND proname <> ALL (${STRAINE_SQL})) AS functii,
    (SELECT count(*)::int FROM pg_proc WHERE pronamespace = 'public'::regnamespace AND proname = ANY (${STRAINE_SQL})) AS straine,
    (SELECT string_agg(tgname::text, ',' ORDER BY tgname::text) FROM pg_trigger WHERE NOT tgisinternal AND (tgname LIKE 'trg\\_ctc\\_registru%' OR tgname = 'trg_ctc_doc_sursa_garda')) AS triggere,
    (SELECT count(*)::int FROM pg_policy WHERE polname LIKE 'ctc\\_registru%') AS politici,
    (SELECT string_agg(conname || '=' || md5(pg_get_constraintdef(oid)), ',' ORDER BY conname) FROM pg_constraint WHERE conrelid = 'public.ctc_documente_carte'::regclass AND contype = 'c') AS checkuri,
    (SELECT string_agg(attname::text, ',' ORDER BY attnum) FROM pg_attribute WHERE attrelid = 'public.ctc_documente_carte'::regclass AND attnum > 0 AND NOT attisdropped) AS coloane,
    (SELECT string_agg(tgname::text, ',' ORDER BY tgname::text) FROM pg_trigger WHERE tgrelid = 'public.ctc_documente_carte'::regclass AND NOT tgisinternal) AS tg_doc,
    (SELECT string_agg(polname::text, ',' ORDER BY polname::text) FROM pg_policy WHERE polrelid = 'public.ctc_documente_carte'::regclass) AS pol_doc,
    (SELECT count(*)::int FROM public.ctc_documente_carte) AS documente`)).rows[0]
const POL_VECHI = 'ctc_documente_carte_delete,ctc_documente_carte_insert,ctc_documente_carte_select,ctc_documente_carte_update'
const eVeche = s => s.relatii === null && s.functii === null && s.triggere === null && s.politici === 0 && s.tg_doc === 'ctc_documente_carte_updated_at' && !s.coloane.includes('referinta_id')
  && s.pol_doc === POL_VECHI
// 4 tabele + view; 21 funcții; 13 trigger-e (12 pe tabelele noi + garda surselor); 4 politici
const eNoua = s => s.relatii && s.relatii.split(',').length === 5 && s.functii && s.functii.split(',').length === 21 && s.triggere && s.triggere.split(',').length === 13
  && s.politici === 4 && s.tg_doc === 'ctc_documente_carte_updated_at,trg_ctc_doc_sursa_garda' && s.coloane.endsWith(',referinta_id')
  && s.pol_doc === 'ctc_documente_carte_delete,ctc_documente_carte_insert,ctc_documente_carte_select,ctc_documente_carte_surse_noi_r,ctc_documente_carte_update'

async function ca(db, cont, sql, params = [], { rol = 'authenticated' } = {}) {
  const uid = cont ? U[cont] : null
  await db.exec(`BEGIN; SET LOCAL ROLE ${rol}; ${uid ? `SELECT set_config('request.jwt.claim.sub', '${uid}', true);` : ''}`)
  try { const r = await db.query(sql, params); await db.exec('COMMIT'); return { rows: r.rows } }
  catch (e) { await db.exec('ROLLBACK'); return { code: e.code, message: e.message } }
}
const BLOCURI_DRY = ['t_drept OK', 't_alocare OK', 't_versiuni OK', 't_semnare OK', 't_istoric OK', 't_surse OK', 'TOTUL OK']
const NUMARA = `SELECT (SELECT count(*) FROM public.profiles)::int AS p, (SELECT count(*) FROM public.ctc_carti)::int AS c, (SELECT count(*) FROM public.ctc_documente_carte)::int AS d,
  (SELECT count(*) FROM public.ctc_registru_documente)::int AS r, (SELECT count(*) FROM public.ctc_registru_serii)::int AS s, (SELECT count(*) FROM public.sud_buletine)::int AS b,
  (SELECT count(*) FROM storage.objects)::int AS o, (SELECT count(*) FROM public.ctc_carte_configuratii)::int AS k`
async function dry(db, text = DRY) {
  const note = []
  const inainte = await db.query(NUMARA)
  let eroare = null
  try { await db.exec(text, { onNotice: n => note.push(n.message) }) } catch (e) { eroare = e.message; try { await db.exec('ROLLBACK') } catch { /* închisă */ } }
  const dupa = await db.query(NUMARA)
  const lipsa = BLOCURI_DRY.filter(t => !note.some(n => n.startsWith('DRY 20270123a ' + t)))
  return { ok: !eroare && lipsa.length === 0 && JSON.stringify(inainte.rows[0]) === JSON.stringify(dupa.rows[0]), eroare, lipsa, note, ramase: JSON.stringify(inainte.rows[0]) !== JSON.stringify(dupa.rows[0]) }
}
const SETARI = JSON.stringify({ plansa_pvla: 'plansa_unitatii', forma_tabel_sudura: 'grupat_pe_echipe', locul_probelor: 'intercalate', cuplari_dupa_proba_finala: 'da',
  inchidere_dupa_proba_finala: 'da', locul_etalonarilor: 'langa_proba', isc_pe_fd: 'dupa_program_avizat', informare_autoritati: 'ceruta', pachet_proba: 'cerut', pachet_lansare: 'cerut',
  numerotare: { pvrc: 'serie_comuna_proiect_volum', pvla: 'serie_comuna_proiect_volum', pv_proba: 'serie_comuna_proiect_volum', fd_proba: 'registrul_constructorului', pvv: 'fara_numar',
    tabel_sudura: 'numerotare_proprie', buletin_vt: 'numerotare_proprie', decizie: 'dezactivat' }, volume: ['conducta'] })
// doar configurația cărții 1 (fără nimic în registru): legarea surselor noi o cere
const CONFIG_SOLO = `SELECT set_config('request.jwt.claim.sub', '${U.EDITOR}', false); SELECT public.fn_ctc_config_noua(1, 1, '${SETARI}'::jsonb, 'x'); SELECT set_config('request.jwt.claim.sub', '', false);`
// configurația cărții 1 (ca editorul) + un document emis = date de proiect în registru
const CONFIG_SI_DOC = `SELECT set_config('request.jwt.claim.sub', '${U.EDITOR}', false);
  SELECT public.fn_ctc_config_noua(1, 1, '${SETARI}'::jsonb, 'x');
  SELECT public.fn_ctc_registru_emite(gen_random_uuid(), 1, 'p2_pvla', NULL, NULL, NULL, true);
  SELECT set_config('request.jwt.claim.sub', '', false);`

// ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
console.log('0. validatorul runnerului')
{
  const vm = validator(join(ROOT, F_MIG), '--plafon-tranzactie-ms', String(PLAFON_LIVRARE))
  ok(PLAFON_LIVRARE === 5000 && vm.ok && /^OK \d+ /.test(vm.out), `migrarea trece validatorul cu ${PLAFON_LIVRARE}: ${vm.out}`)
  const vm2 = validator(join(ROOT, F_MIG), '--plafon-tranzactie-ms', '2000')
  ok(!vm2.ok && /PLAFON_DIFERIT/.test(vm2.out), 'migrarea cu runnerul la 2000 = refuz: ' + vm2.out.split('\n')[0].slice(0, 120))
  const vmf = validator(join(ROOT, F_MIG), '--fara-plafon')
  ok(!vmf.ok && /PLAFON_LIPSA/.test(vmf.out), 'migrarea fără plafon = refuz local: ' + vmf.out.split('\n')[0].slice(0, 120))
  const vr = validator(join(ROOT, F_REV), '--plafon-tranzactie-ms', String(PLAFON_REVENIRE))
  ok(vr.ok && /^OK \d+ /.test(vr.out), 'revenirea trece validatorul cu 2000: ' + vr.out)
  const vr2 = validator(join(ROOT, F_REV), '--plafon-tranzactie-ms', String(PLAFON_LIVRARE))
  ok(!vr2.ok && /PLAFON_DIFERIT/.test(vr2.out), 'revenirea cu runnerul la 5000 = refuz: ' + vr2.out.split('\n')[0].slice(0, 120))
  ok(!MIG.includes('--plafon-extins') && !REV.includes('--plafon-extins'), 'fără plafon extins')
  ok(/^-- IZO_PORTI: neatins — .{10,}/m.test(MIG), 'declarația IZO_PORTI: neatins (docs/izometrie/PORTI_REGULA.md)')
  ok(!/storage\.objects\s+(FOR|AS)\b/i.test(MIG) && !/CREATE POLICY [^\n]* ON storage\./i.test(MIG) && !/ALTER POLICY/i.test(MIG),
    'nicio politică pe storage.objects (izo-ndt se citește prin politicile existente ale Izometriei)')
}

console.log('1. scheletul = blocurile verbatim; amprentele din $pre$; listele exacte; detaliul funcțiilor din revenire = calculat')
const intre = (t, a, b) => { const i = t.indexOf(a), j = t.indexOf(b, i + a.length); return i < 0 || j < 0 ? null : t.slice(i + a.length, j) }
{
  const s0114 = intre(SCHELET, '-- PARITATE_20270114A_INCEPUT\n', '\n-- PARITATE_20270114A_SFARSIT')
  const m0114 = M0114.slice(M0114.indexOf('CREATE TABLE public.sud_buletine ('), M0114.indexOf('CREATE TABLE public.sud_buletin_randuri ('))
  ok(s0114 && s0114.trimEnd() === m0114.trimEnd(), 'scheletul reproduce verbatim 20270114a: sud_buletine (tabel + indexuri)')
  const sd = intre(SCHELET, '-- PARITATE_20270114A_DREPT_INCEPUT\n', '\n-- PARITATE_20270114A_DREPT_SFARSIT')
  const md = M0114.slice(M0114.indexOf('CREATE FUNCTION public.fn_sud_drept(p_proiect bigint, p_nivel text)'), M0114.indexOf('-- normalizatorul'))
  ok(sd && sd.replace('CREATE OR REPLACE FUNCTION', 'CREATE FUNCTION').trimEnd() === md.trimEnd(), 'scheletul reproduce verbatim corpul fn_sud_drept (20270114a)')
  const s0914 = intre(SCHELET, '-- PARITATE_20260914_INCEPUT\n', '\n-- PARITATE_20260914_SFARSIT')
  const m0914 = M0914.slice(M0914.indexOf('CREATE TABLE IF NOT EXISTS public.executie_probe_presiune ('), M0914.indexOf('ALTER TABLE public.executie_probe_presiune'))
  ok(s0914 && s0914.trimEnd() === m0914.trimEnd(), 'scheletul reproduce verbatim 20260914: executie_probe_presiune')
  const s1209 = intre(SCHELET, '-- PARITATE_20261209A_INCEPUT\n', '\n-- PARITATE_20261209A_SFARSIT')
  const a1209 = M1209.indexOf('CREATE FUNCTION public.fn_executie_acces_e_owner()'), b1209 = M1209.indexOf('-- un rând-copil: proiectul vine din părinte.')
  ok(s1209 && s1209.trimEnd() === M1209.slice(a1209, b1209).trimEnd(), 'scheletul reproduce verbatim 20261209a: fn_executie_acces_e_owner … fn_executie_proiect_permis')
  const s1029 = intre(SCHELET, '-- PARITATE_20261029A_INCEPUT\n', '\n-- PARITATE_20261029A_SFARSIT')
  const m1029 = M1029.slice(M1029.indexOf('CREATE OR REPLACE FUNCTION public.fn_executie_pachete_acces(p_scriere boolean)'), M1029.indexOf('REVOKE EXECUTE ON FUNCTION public.fn_executie_pachete_acces'))
  ok(s1029 && s1029.trimEnd() === m1029.trimEnd(), 'scheletul reproduce verbatim 20261029a: fn_executie_pachete_acces (modulul ctc = citirea pe buletine)')
  // amprentele S0a din $pre$ = corp_md5 din blocul DETALII al revenirii 20270122a (sursă independentă de baza de probă)
  const ampPre = Object.fromEntries([...MIG.matchAll(/\('public\.(fn_\w+)\(([^)]*)\)', '([0-9a-f]{32})'/g)].map(m => [m[1], m[3]]))
  const detS0a = Object.fromEntries([...REV_S0A.matchAll(/\('(fn_ctc_\w+)\([^)]*\)', '(fn_ctc_\w+)', jsonb_build_object\([^\n]*'corp_md5', '([0-9a-f]{32})'\)\)/g)].map(m => [m[2], m[3]]))
  ok(['fn_ctc_drept', 'fn_ctc_carte_drept', 'fn_ctc_config_optiuni'].every(f => ampPre[f] && ampPre[f] === detS0a[f]),
    '$pre$ cere pentru funcțiile S0a EXACT corp_md5 din revenirea 20270122a (fn_ctc_drept / fn_ctc_carte_drept / fn_ctc_config_optiuni)')
  const db = await bazaNoua()
  const md5Baza = Object.fromEntries((await db.query(`SELECT p.proname AS n, md5(replace(p.prosrc, chr(13), '')) AS m FROM pg_proc p
      WHERE p.proname IN ('fn_ctc_drept', 'fn_ctc_carte_drept', 'fn_ctc_config_optiuni', 'fn_sud_drept_buletine', 'fn_sud_drept', 'fn_executie_proiect_permis')`)).rows.map(r => [r.n, r.m]))
  ok(Object.keys(md5Baza).length === 6 && Object.entries(md5Baza).every(([f, m]) => ampPre[f] === m), 'cele 6 amprente din $pre$ = corpurile din bază (S0a prin runner, S2b / 20270114a / 20261209a verbatim)')
  // listele exacte: v_straine identică în $pre$ / $post$ și = proprii S0a ∪ străinele S0a; v_proprii din revenire = funcțiile create
  const listaIn = (t, nume) => [...t.matchAll(new RegExp(`${nume} constant text\\[\\] := ARRAY\\[([^\\]]*)\\]`, 'g'))].map(m => m[1].replace(/\s+/g, ' ').trim())
  const asteptStr = STRAINE.map(n => `'${n}'`).join(', ')
  const s0aProprii = (listaIn(REV_S0A, 'v_proprii')[0] || '').split(',').map(x => x.trim().replace(/'/g, ''))
  const s0aStraine = (listaIn(REV_S0A, 'v_straine')[0] || '').split(',').map(x => x.trim().replace(/'/g, ''))
  ok(listaIn(MIG, 'v_straine').length === 2 && listaIn(MIG, 'v_straine').every(x => x === asteptStr)
    && JSON.stringify([...s0aStraine, ...s0aProprii].sort()) === JSON.stringify([...STRAINE].sort()),
  `lista v_straine (28 de nume) e identică în $pre$ / $post$ și = străinele + proprii din revenirea 20270122a`)
  // Jakarinos r2 P2: amprenta COMPLETĂ a politicilor ctc_documente_carte (nume / comandă / permisiv / roluri / USING / WITH CHECK), înainte (cele 4 din
  // 20260930h, verbatim în schelet) și după (+ cea RESTRICTIVE); constantele intră în migrare ($stare$ / $post$) și în revenire ($stare$ / $post$)
  const POL_EXPR = `SELECT md5(string_agg(p.polname::text || '|' || p.polcmd::text || '|' || p.polpermissive::text || '|'
      || coalesce((SELECT string_agg(x::regrole::text, ',' ORDER BY x::regrole::text) FROM unnest(p.polroles) x), '') || '|'
      || coalesce(pg_get_expr(p.polqual, p.polrelid), '') || '|' || coalesce(pg_get_expr(p.polwithcheck, p.polrelid), ''), chr(10) ORDER BY p.polname::text)) AS m
    FROM pg_policy p WHERE p.polrelid = 'public.ctc_documente_carte'::regclass`
  const RE_PV = /IS DISTINCT FROM '([^'\n]*)' THEN {2}-- POLITICI_DOC_VECHI_MD5_20270123a/g, RE_PD = /IS DISTINCT FROM '([^'\n]*)' THEN {2}-- POLITICI_DOC_MD5_20270123a/g
  const polVechi = (await db.query(POL_EXPR)).rows[0].m
  const cuVechi = t => t.replace(RE_PV, `IS DISTINCT FROM '${polVechi}' THEN  -- POLITICI_DOC_VECHI_MD5_20270123a`)
  const ap = await livreaza(db, FARA_POST(cuVechi(MIG)))
  ok(ap.ok, 'aplicarea fără postcondiții (pentru detalii)' + (ap.ok ? '' : ': ' + ap.eroare))
  const polDupa = (await db.query(POL_EXPR)).rows[0].m
  if (process.argv.includes('--scrie-detalii')) {
    MIG = cuVechi(MIG).replace(RE_PD, `IS DISTINCT FROM '${polDupa}' THEN  -- POLITICI_DOC_MD5_20270123a`)
    REV = cuVechi(REV).replace(RE_PD, `IS DISTINCT FROM '${polDupa}' THEN  -- POLITICI_DOC_MD5_20270123a`)
    writeFileSync(join(ROOT, F_MIG), MIG); writeFileSync(join(ROOT, F_REV), REV); console.log('     (amprentele politicilor ctc_documente_carte rescrise în migrare / revenire)')
  }
  const pIn = (t, re) => [...t.matchAll(re)].map(m => m[1])
  ok(polVechi !== polDupa && JSON.stringify(pIn(MIG, RE_PV)) === JSON.stringify([polVechi]) && JSON.stringify(pIn(REV, RE_PV)) === JSON.stringify([polVechi])
    && JSON.stringify(pIn(MIG, RE_PD)) === JSON.stringify([polDupa]) && JSON.stringify(pIn(REV, RE_PD)) === JSON.stringify([polDupa]),
  `amprentele complete ale politicilor ctc_documente_carte: înainte ${polVechi} (migrare $stare$ + revenire $post$), după ${polDupa} (migrare $post$ + revenire $stare$)`)
  const det = (await db.query(`SELECT p.oid::regprocedure::text AS fn, p.proname AS nume, jsonb_build_object(
      'tip', p.prokind::text, 'limbaj', l.lanname::text, 'definer', p.prosecdef::text, 'volatil', p.provolatile::text, 'strict', p.proisstrict::text, 'leakproof', p.proleakproof::text,
      'proprietar', pg_get_userbyid(p.proowner)::text, 'config', coalesce(array_to_string(p.proconfig, '; '), '(mostenit)'), 'intoarce', coalesce(pg_get_function_result(p.oid), '-'),
      'acl', coalesce((SELECT string_agg(a.d, ', ' ORDER BY a.d COLLATE "C") FROM (SELECT CASE e.grantee WHEN 0 THEN 'PUBLIC' ELSE pg_get_userbyid(e.grantee) END || ':' || e.privilege_type
                 || CASE WHEN e.is_grantable THEN '*' ELSE '' END AS d FROM aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) e) a), '(niciun drept)'),
      'corp_md5', md5(replace(p.prosrc, chr(13), ''))) AS d
    FROM pg_proc p JOIN pg_language l ON l.oid = p.prolang WHERE p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'fn\\_ctc\\_%' AND p.proname <> ALL (${STRAINE_SQL})
    ORDER BY p.oid`)).rows
  ok(det.length === 21, `21 de funcții noi în bază (${det.length})`)
  const proprii = (listaIn(REV, 'v_proprii')[0] || '').split(',').map(x => x.trim().replace(/'/g, '')).sort()
  ok(listaIn(REV, 'v_proprii').length === 1 && JSON.stringify(proprii) === JSON.stringify(det.map(r => r.nume).sort()), `revenirea: v_proprii = EXACT cele 21 de funcții create (${proprii.length})`)
  const linie = r => `      ('${r.fn}', '${r.nume}', jsonb_build_object(${['tip', 'limbaj', 'definer', 'volatil', 'strict', 'leakproof', 'proprietar', 'config', 'intoarce', 'acl', 'corp_md5'].map(k => `'${k}', '${r.d[k]}'`).join(', ')}))`
  const A = '-- >>> DETALII 20270123a (generate de scripts/pglite/test_ctc_registru_local.mjs --scrie-detalii; corp_md5 = textul migrării)\n', B = '\n      -- <<< DETALII 20270123a'
  const ia = REV.indexOf(A) + A.length, ib = REV.indexOf(B)
  const asteptat = det.map(linie).join(',\n')
  if (process.argv.includes('--scrie-detalii')) { REV = REV.slice(0, ia) + asteptat + REV.slice(ib); writeFileSync(join(ROOT, F_REV), REV); console.log('     (detaliile rescrise în ' + F_REV + ')') }
  const blocActual = () => { const a = REV.indexOf(A) + A.length; return REV.slice(a, REV.indexOf(B)) }
  ok(ia > A.length && ib > ia && blocActual() === asteptat, 'blocul DETALII din revenire = detaliul calculat al celor 21 de funcții')
  // definițiile exacte (Jakarinos r1 P2): amprenta view-ului (postcondiția migrării + revenirea) și indexurile (revenirea), calculate din baza aplicată
  const viewMd5 = (await db.query(`SELECT md5(pg_get_viewdef('public.v_ctc_registru'::regclass)) AS m`)).rows[0].m
  const indexuri = (await db.query(`SELECT string_agg(pg_get_indexdef(i.indexrelid), ' | ' ORDER BY pg_get_indexdef(i.indexrelid) COLLATE "C") AS s FROM pg_index i
      WHERE i.indrelid = ANY (ARRAY['public.ctc_registru_serii'::regclass, 'public.ctc_registru_documente'::regclass, 'public.ctc_registru_semnaturi'::regclass, 'public.ctc_registru_intentii'::regclass])
         OR i.indexrelid = to_regclass('public.ctc_documente_carte_referinta_idx')`)).rows[0].s
  const RE_VIEW = /IS DISTINCT FROM '([^'\n]*)' THEN {2}-- VIEW_MD5_20270123a/g, RE_IDX = /IS DISTINCT FROM '((?:[^'\n]|'')*)' THEN {2}-- INDEXURI_20270123a/g
  if (process.argv.includes('--scrie-detalii')) {
    MIG = MIG.replace(RE_VIEW, `IS DISTINCT FROM '${viewMd5}' THEN  -- VIEW_MD5_20270123a`)
    REV = REV.replace(RE_VIEW, `IS DISTINCT FROM '${viewMd5}' THEN  -- VIEW_MD5_20270123a`).replace(RE_IDX, () => `IS DISTINCT FROM '${indexuri.replace(/'/g, "''")}' THEN  -- INDEXURI_20270123a`)
    writeFileSync(join(ROOT, F_MIG), MIG); writeFileSync(join(ROOT, F_REV), REV); console.log('     (amprenta view-ului și indexurile rescrise în migrare / revenire)')
  }
  const vIn = t => [...t.matchAll(RE_VIEW)].map(m => m[1]), iIn = t => [...t.matchAll(RE_IDX)].map(m => m[1].replace(/''/g, "'"))
  ok(vIn(MIG).length === 1 && vIn(MIG)[0] === viewMd5 && vIn(REV).length === 1 && vIn(REV)[0] === viewMd5 && iIn(REV).length === 1 && iIn(REV)[0] === indexuri
    && indexuri.split(' | ').length === 13,
  `amprenta view-ului ${viewMd5} (migrare + revenire) și cele 13 indexuri (revenire) = calculate din baza aplicată`)
  ok(!CONC || (CONC.includes("'\\nEND $stare$;\\n'") && MIG.split('\nEND $stare$;\n').length === 2 && MIG.split('\n-- ─── 10. Postcondi').length === 2),
    'proba de concurență extrage secțiunea DDL a migrării după marcaje unice')
  await db.close()
}

console.log('2. comportamentul după aplicare: dry-run-ul de pe clonă + verificări proprii')
{
  const db = await bazaNoua()
  const v0 = await randuriVechi(db)
  const a = await livreaza(db, MIG)
  ok(a.ok && a.note.some(n => /^AMPRENTA_GLOBALA_CITITA inainte: [0-9a-f]{32}/.test(n)) && a.note.some(n => /^20270123a: lock la \d+ ms de la BEGIN \(1 incercari/.test(n))
    && a.note.some(n => /ctc_documente_carte existente .*: 2$/.test(n)), 'migrarea se aplică (pasul „înainte” real; lock din prima; 2 rânduri vechi ctc_documente_carte)' + (a.ok ? '' : ': ' + a.eroare))
  ok(eNoua(await stare(db)), 'starea nouă: 4 tabele + view, 21 funcții, 13 trigger-e, 4 politici, referinta_id pe ctc_documente_carte')
  const v1 = await randuriVechi(db)
  ok(v0.n === 2 && v1.n === 2 && v0.m === v1.m, 'rândurile existente ctc_documente_carte sunt identice după aplicare (în afara coloanei noi, NULL)')
  const d = await dry(db)
  d.lipsa.forEach(x => console.log('     lipsă: ' + x)); if (d.eroare) console.log('     ' + d.eroare)
  ok(d.ok, `dry-run: ${BLOCURI_DRY.length} blocuri OK, ROLLBACK, nimic rămas`)
  // cheia seriei: funcția = CHECK-ul seriilor (o singură definiție) pe tabelul de cazuri scris de mână
  const cazuri = [['serie_pe_tip_proiect', 'pvla', 'conducta', { volum: null, tip: 'pvla', cheie: 'tip:pvla' }], ['serie_comuna_proiect_volum', 'pvla', 'constructii', { volum: 'constructii', tip: null, cheie: 'comuna' }],
    ['numerotare_proprie', 'tabel_sudura', 'conducta', { volum: 'conducta', tip: 'tabel_sudura', cheie: 'proprie:tabel_sudura' }], ['registrul_constructorului', 'fd_proba', 'conducta', { volum: null, tip: null, cheie: 'constructor' }],
    ['fara_numar', 'pvv', 'conducta', null], ['necunoscut', 'pvla', 'conducta', null], ['dezactivat', 'pvla', 'conducta', null], ['serie_comuna_proiect_volum', 'pvla', null, null],
    ['numerotare_proprie', null, 'conducta', null], ['serie_pe_tip_proiect', null, 'conducta', null]]
  const ab = []
  for (const [pol, tip, vol, ast] of cazuri) {
    const r = (await db.query(`SELECT public.fn_ctc_registru_cheie_serie($1, $2, $3) AS k`, [pol, tip, vol])).rows[0].k
    const canon = o => o === null ? 'null' : JSON.stringify(Object.fromEntries(Object.entries(o).sort()))
    if (canon(r) !== canon(ast)) ab.push(`${pol}/${tip}/${vol}: ${JSON.stringify(r)} (aștepta ${JSON.stringify(ast)})`)
  }
  ab.forEach(x => console.log('     ' + x))
  ok(ab.length === 0, `cheia seriei pe ${cazuri.length} cazuri scrise de mână (politica fără serie / intrare lipsă = NULL)`)
  // CHECK-ul seriilor refuză o cheie care nu e a politicii (o serie scrisă direct, ca proprietar, cu JWT)
  const chk = await db.query(`SELECT set_config('request.jwt.claim.sub', '${U.EDITOR}', false)`).then(async () => {
    try { await db.exec(`INSERT INTO public.ctc_registru_serii (carte_id, volum, cheie, istorica, politica) VALUES (1, 'conducta', 'tip:pvla', false, 'serie_pe_tip_proiect')`); return 'TRECE' }
    catch (e) { return e.code } finally { await db.exec(`SELECT set_config('request.jwt.claim.sub', '', false)`) }
  })
  ok(chk === '23514', 'CHECK-ul seriilor: serie_pe_tip_proiect cu volum (cheia altei politici) = 23514: ' + chk)
  // rolurile registrului = lista CHECK-ului ctc_profil_pozitii.roluri_semnatari (S0a), scrise de mână aici
  const rol = (await db.query(`SELECT public.fn_ctc_registru_optiuni() -> 'roluri' AS r`)).rows[0].r
  ok(JSON.stringify(rol) === JSON.stringify(['ctc', 'sef_santier', 'rte', 'rts', 'diriginte', 'proiectant', 'isc', 'examinator_vt', 'controlor', 'subcontractor']),
    'rolurile registrului = lista S0a (scrisă de mână)')
  // contul restrâns în Execuție la proiectul B nu leagă proba proiectului A (cartea A), deși e editor CTC
  await db.exec(CONFIG_SI_DOC)
  const r1 = await ca(db, 'RESTRANS', `INSERT INTO public.ctc_documente_carte (carte_id, categorie, denumire_document, ordine, sursa, fisier_bucket, referinta_id) VALUES (1, 'P', 'x', 50, 'probe', 'executie-contracte', 1) RETURNING id`)
  const r2 = await ca(db, 'EDITOR', `INSERT INTO public.ctc_documente_carte (carte_id, categorie, denumire_document, ordine, sursa, fisier_bucket, referinta_id) VALUES (1, 'P', 'x', 51, 'probe', 'executie-contracte', 1) RETURNING fisier_path`)
  ok(r1.code === '42501' && r2.rows?.[0]?.fisier_path === 'probe-presiune/1/a.pdf', `contul restrâns în Execuție = 42501 pe proba proiectului nepermis; editorul nerestrâns o leagă (${r1.code} / ${JSON.stringify(r2.rows || r2.code)})`)
  // Jakarinos r1 P1: proba legată la EMITERE (p_proba) cere și ea accesul la proiect în Execuție
  const e1 = await ca(db, 'RESTRANS', `SELECT (public.fn_ctc_registru_emite(gen_random_uuid(), 1, 'p3_pv_rezistenta', NULL, 1, NULL, false)).id`)
  const e2 = await ca(db, 'EDITOR', `SELECT (public.fn_ctc_registru_emite(gen_random_uuid(), 1, 'p3_pv_rezistenta', NULL, 1, NULL, false)).proba_id AS p`)
  ok(e1.code === '42501' && e2.rows?.[0]?.p === 1, `emiterea cu proba proiectului nepermis = 42501 pentru contul restrâns; editorul nerestrâns o emite (${e1.code} / ${JSON.stringify(e2.rows || e2.code)})`)
  // Jakarinos r2 P1: fără oracol — pentru contul restrâns, proba EXISTENTĂ și una INEXISTENTĂ dau același cod și același mesaj (emitere și import)
  const e3 = await ca(db, 'RESTRANS', `SELECT (public.fn_ctc_registru_emite(gen_random_uuid(), 1, 'p3_pv_rezistenta', NULL, 999999, NULL, false)).id`)
  ok(e3.code === e1.code && e3.message === e1.message, `emiterea: proba existentă / inexistentă = același refuz (${e1.code} «${(e1.message || '').slice(0, 60)}» / ${e3.code})`)
  await db.exec(`SELECT set_config('request.jwt.claim.sub', '${U.EDITOR}', false);
    SELECT public.fn_ctc_registru_serie_istorica(gen_random_uuid(), 1, 'conducta', 'H', 'serie istorica de proba'); SELECT set_config('request.jwt.claim.sub', '', false);`)
  const i1 = await ca(db, 'RESTRANS', `SELECT (public.fn_ctc_registru_import_istoric(gen_random_uuid(), (SELECT id FROM public.ctc_registru_serii WHERE istorica), 'p3_pv_rezistenta', NULL, 1, '5H', '5')).id`)
  const i2 = await ca(db, 'RESTRANS', `SELECT (public.fn_ctc_registru_import_istoric(gen_random_uuid(), (SELECT id FROM public.ctc_registru_serii WHERE istorica), 'p3_pv_rezistenta', NULL, 999999, '5H', '5')).id`)
  ok(i1.code === '42501' && i2.code === i1.code && i2.message === i1.message, `importul: proba existentă / inexistentă = același refuz pentru contul restrâns (${i1.code} / ${i2.code})`)
  // Jakarinos r1 P2: MP-ul cu sub-modulul ctc.carti (scrie pe buletine, dar nu citește fișierele izo-ndt) nu leagă buletinul; editorul ctc da
  const b1 = await ca(db, 'SUBMP', `INSERT INTO public.ctc_documente_carte (carte_id, categorie, denumire_document, ordine, sursa, fisier_bucket, referinta_id) VALUES (1, 'N', 'x', 52, 'buletin_ndt', 'izo-ndt', 1) RETURNING id`)
  const b2 = await ca(db, 'EDITOR', `INSERT INTO public.ctc_documente_carte (carte_id, categorie, denumire_document, ordine, sursa, fisier_bucket, referinta_id) VALUES (1, 'N', 'x', 53, 'buletin_ndt', 'izo-ndt', 1) RETURNING fisier_path`)
  ok(b1.code === '42501' && b2.rows?.[0]?.fisier_path === '1/1/b1.pdf', `MP fără citirea fișierelor izo-ndt = 42501 la legarea buletinului; editorul ctc îl leagă (${b1.code} / ${JSON.stringify(b2.rows || b2.code)})`)
  // fără JWT nu se citește nimic; owner-ul (fără modul) citește prin dreptul S0a
  const fara = await ca(db, null, `SELECT count(*)::int AS n FROM public.v_ctc_registru`)
  const own = await ca(db, 'OWNER', `SELECT count(*)::int AS n FROM public.v_ctc_registru`)
  ok(!fara.code && fara.rows[0].n === 0 && own.rows?.[0]?.n === 2, 'view-ul: 0 rânduri fără JWT; owner-ul vede cele 2 documente')
  const re = await livreaza(db, MIG)
  ok(!re.ok && /reaplicare/.test(re.eroare), 'reaplicarea = refuz: ' + (re.eroare || 'APLICAT').slice(0, 100))
  const s0 = await stare(db)
  const v = await revino(db)
  ok(!v.ok && /exista 7 randuri in registru/.test(v.eroare) && JSON.stringify(await stare(db)) === JSON.stringify(s0), 'revenirea cu date în registru = refuz, nimic schimbat: ' + (v.eroare || 'APLICAT').slice(0, 110))
  // revenirea S0a nu trece cât S0b e aplicată (aici o oprește deja configurația scrisă; fără date, FK-urile registrului — vezi „revenirea S0a peste S0b fără date”)
  const vs0a = await livreaza(db, REV_S0A, { nume: NUME_S0A + '_ROLLBACK', plafon: PLAFON_REVENIRE, ag: false })
  ok(!vs0a.ok, 'revenirea S0a cât S0b e aplicată (cu date S0a) = refuz: ' + (vs0a.eroare || 'APLICAT').slice(0, 110))
  await db.close()
}

console.log('3. livrarea L15 v2 completă: manifestul (ROLLBACK) = lista revizuită; livrarea aprobată + garda finală; refuzurile runnerului')
const listaObiecte = text => text.split('\n').filter(l => l && !l.startsWith('#')).map(l => l.split('\t').slice(0, 3).join('\t')).sort()
{
  const b = await bazaNoua()
  const s0 = await stare(b)
  const g = await livreaza(b, MIG, { manifest: '-', final: 'ROLLBACK' })
  const G = (g.note.map(m => m.match(/^AMPRENTA_GLOBALA_CITITA inainte: ([0-9a-f]{32})/)).find(Boolean) || [])[1]
  const manifest = g.note.filter(m => m.startsWith('L15_DIF ')).map(m => m.slice('L15_DIF '.length)).join('\n') + '\n'
  const total = Number((g.note.map(m => m.match(/^L15_DIF_TOTAL (\d+) /)).find(Boolean) || [])[1])
  const fara18 = listaObiecte(manifest).filter(x => !/_not_null\t/.test(x))
  ok(g.ok && G && total === listaObiecte(manifest).length && JSON.stringify(await stare(b)) === JSON.stringify(s0),
    `generatorul de manifest: GLOBAL ${G}, ${total} diferențe anunțate = rândurile tipărite; ROLLBACK, starea neschimbată` + (g.ok ? '' : ': ' + g.eroare))
  if (process.argv.includes('--scrie-obiecte')) writeFileSync(join(ROOT, F_OBIECTE),
    `# 20270123a: obiectele din manifestul L15 v2 (familie TAB eticheta TAB operatie), fara amprente; PG17 (constrangerile NOT NULL ale PG18 scoase)\n` + fara18.join('\n') + '\n')
  const revizuit = existsSync(join(ROOT, F_OBIECTE)) ? listaObiecte(citeste(F_OBIECTE)) : []
  const lipsa = revizuit.filter(x => !fara18.includes(x)), plus = fara18.filter(x => !revizuit.includes(x))
  ok(!lipsa.length && !plus.length, `manifestul generat (${fara18.length} obiecte) = lista revizuită ${F_OBIECTE}; lipsă [${lipsa.slice(0, 5).join(' | ')}] în plus [${plus.slice(0, 5).join(' | ')}]`)
  // L25: forma așteptată, independent de fișier: obiectele noi „creat”; „schimbat” DOAR ctc_documente_carte (coloana + CHECK-urile); nimic „sters” în afara CHECK-urilor înlocuite
  const tabele = ['ctc_registru_serii', 'ctc_registru_documente', 'ctc_registru_semnaturi', 'ctc_registru_intentii']
  const numeRel = revizuit.filter(x => x.startsWith('relatie\t')).map(x => x.split('\t')[1])
  const numeFn = revizuit.filter(x => x.startsWith('functie\t')).map(x => x.split('\t')[1])
  const schimbate = revizuit.filter(x => /\tschimbat$/.test(x)), sterse = revizuit.filter(x => /\tsters$/.test(x))
  ok(tabele.every(t => numeRel.includes(`relatie public.${t}`)) && numeRel.includes('relatie public.v_ctc_registru') && numeFn.length === 21
    && numeFn.every(f => /fn_ctc_registru_|fn_ctc_doc_sursa_garda/.test(f)),
  `lista revizuită: cele 4 tabele + view-ul + cele 21 de funcții noi (${revizuit.length} rânduri)`)
  ok(schimbate.every(x => /ctc_documente_carte/.test(x)) && sterse.every(x => /ctc_documente_carte/.test(x)) && !revizuit.some(x => /ctc_carte_|ctc_profil|ctc_pccvi|sud_|executie_/.test(x) && /\t(schimbat|sters)$/.test(x)),
    `doar ctc_documente_carte apare „schimbat” / „sters” (${schimbate.length} / ${sterse.length}); S0a, Izometria și Execuția nu`)
  const fManifest = join(TMP, `${NUME}.l15.tsv`)
  writeFileSync(fManifest, manifest)
  const gr = await livreaza(b, MIG, { aprobat: 'f'.repeat(32), manifest: fManifest, final: garda(NUME, PLAFON_LIVRARE, 'COMMIT') })
  ok(!gr.ok && /AMPRENTA_GLOBALA_INAINTE/.test(gr.eroare) && JSON.stringify(await stare(b)) === JSON.stringify(s0), 'GLOBAL aprobat greșit = refuz AMPRENTA_GLOBALA_INAINTE, nimic schimbat')
  const fIncomplet = join(TMP, 'incomplet', `${NUME}.l15.tsv`)
  mkdirSync(dirname(fIncomplet), { recursive: true })
  writeFileSync(fIncomplet, manifest.split('\n').filter(l => !l.startsWith('trigger\t')).join('\n'))
  const gi = await livreaza(b, MIG, { aprobat: G, manifest: fIncomplet, final: garda(NUME, PLAFON_LIVRARE, 'COMMIT') })
  ok(!gi.ok && /AMPRENTA_GLOBALA_DUPA/.test(gi.eroare) && JSON.stringify(await stare(b)) === JSON.stringify(s0), 'manifest fără rândurile trigger-elor = refuz AMPRENTA_GLOBALA_DUPA, nimic schimbat')
  const j = await livreaza(b, MIG, { aprobat: G, manifest: fManifest, final: garda(NUME, PLAFON_LIVRARE, 'COMMIT') })
  ok(j.ok && j.note.some(m => /^AMPRENTA_GLOBALA dupa: \d+ diferente = manifestul/.test(m))
    && j.note.some(m => new RegExp(`^PLAFON_TIMP ${NUME}: garda trecuta la \\d+ ms de la BEGIN \\(plafon 5000 ms\\)`).test(m))
    && j.note.some(m => new RegExp(`^LOCK_TINUT ${NUME}: `).test(m) && !/nedeclarat/.test(m)),
  'livrarea aprobată: diferența = manifestul; PLAFON_TIMP (5000); LOCK_TINUT declarat' + (j.ok ? '' : ': ' + j.eroare))
  ok(eNoua(await stare(b)), 'după livrarea aprobată: obiectele noi există')
  const d = await dry(b)
  ok(d.ok, 'dry-run după livrarea prin runner: OK, nimic rămas' + (d.eroare ? ': ' + d.eroare : ''))
  const fara = await bazaNoua()
  let ef = null
  try { await fara.exec(DRY) } catch (e) { ef = e.message; try { await fara.exec('ROLLBACK') } catch { /* închisă */ } }
  ok(/t_drept FAIL/.test(ef || ''), 'dry-run pe baza fără 20270123a = eșec (t_drept): ' + (ef || 'TRECE').slice(0, 90))
  await fara.close(); await b.close()
}

console.log('4. refuzurile migrării (pe bază nouă, nimic schimbat) și revenirea')
const S0A_CORP_SCHIMBAT = `CREATE OR REPLACE FUNCTION public.fn_ctc_carte_drept(p_carte bigint, p_scriere boolean) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $f$ SELECT p_carte IS NOT NULL AND public.fn_ctc_drept(p_scriere) $f$`
for (const [eticheta, opt, motiv, pregatire, s0a] of [
  ['fără marcajul runnerului', { marcaj: false }, /garda start invalida/],
  ['fără plafonul tranzacției', { plafon: null, marcajPlafon: null }, /PLAFON_TRANZACTIE lipsa/],
  ['cu plafonul 2000', { plafon: 2000, marcajPlafon: 2000 }, /PLAFON_TRANZACTIE lipsa/],
  ['fără pasul „înainte” L15 v2', { ag: false }, /AMPRENTA_GLOBALA_LIPSA/],
  ['S0a neaplicată', {}, /20270122a \(CTC S0a\) .* lipsesc sau nu au amprentele livrate/, null, false],
  ['S0a cu corpul fn_ctc_carte_drept schimbat', {}, /20270122a \(CTC S0a\) .* lipsesc sau nu au amprentele livrate/, S0A_CORP_SCHIMBAT],
  ['fn_executie_proiect_permis cu EXECUTE pentru anon', {}, /lipsesc sau nu au amprentele livrate/, 'GRANT EXECUTE ON FUNCTION public.fn_executie_proiect_permis(bigint, boolean) TO anon'],
  ['o fn_ctc_ străină necunoscută', {}, /functii fn_ctc_ straine necunoscute .*: fn_ctc_zz/, `CREATE FUNCTION public.fn_ctc_zz() RETURNS boolean LANGUAGE sql AS $f$ SELECT true $f$`],
  ['un obiect al migrării există deja (tabel cu prefixul)', {}, /obiectele exista deja/, 'CREATE TABLE public.ctc_registru_vechi (id int)'],
  ['coloana referinta_id există deja', {}, /obiectele exista deja/, 'ALTER TABLE public.ctc_documente_carte ADD COLUMN referinta_id bigint'],
  ['alt trigger pe ctc_documente_carte', {}, /triggerele ctc_documente_carte difera de 20260930h/, 'CREATE TRIGGER trg_zz BEFORE INSERT ON public.ctc_documente_carte FOR EACH ROW EXECUTE FUNCTION public.set_updated_at()'],
  ['CHECK-ul coerenței surselor schimbat', {}, /CHECK-ul ctc_documente_carte\.ctc_doc_sursa_coerenta nu are definitia din 20260930h/,
    "ALTER TABLE public.ctc_documente_carte DROP CONSTRAINT ctc_doc_sursa_coerenta; ALTER TABLE public.ctc_documente_carte ADD CONSTRAINT ctc_doc_sursa_coerenta CHECK (sursa <> 'x')"],
  ['un CHECK în plus pe sursă', {}, /alte CHECK-uri pe sursa \/ fisier_bucket/, "ALTER TABLE public.ctc_documente_carte ADD CONSTRAINT zz_ck CHECK (sursa <> 'zz')"],
  ['o politică veche ctc_documente_carte cu altă expresie', {}, /politicile ctc_documente_carte difera de 20260930h/, 'ALTER POLICY ctc_documente_carte_update ON public.ctc_documente_carte USING (true)'],
  ['coloană citită lipsă', {}, /coloana sud_buletine\.fisier_nume lipseste/, 'ALTER TABLE public.sud_buletine DROP COLUMN fisier_nume'],
]) {
  const b = await bazaNoua({ s0a: s0a !== false })
  if (pregatire) await b.exec(pregatire)
  const inainte = await stare(b)
  const r = await livreaza(b, MIG, opt)
  ok(!r.ok && motiv.test(r.eroare) && JSON.stringify(inainte) === JSON.stringify(await stare(b)), `${eticheta}: refuz, nimic schimbat (${(r.eroare || 'APLICAT').slice(0, 120)})`)
  await b.close()
}
{
  const db = await bazaNoua()
  const v0 = await randuriVechi(db)
  const a = await livreaza(db, MIG)
  ok(a.ok, 'aplicare pentru revenire')
  const s1 = await stare(db)
  ok(!(await revino(db, REV, { plafon: 5000 })).ok && JSON.stringify(await stare(db)) === JSON.stringify(s1), 'revenirea cu plafonul 5000 = refuz (cere 2000)')
  ok(!(await revino(db, REV, { nume: NUME })).ok, 'revenirea cu marcajul migrării = refuz')
  ok(!(await revino(db, REV, { marcaj: false })).ok, 'revenirea fără marcaj = refuz')
  const v = await revino(db)
  const s2 = await stare(db)
  ok(v.ok && eVeche(s2), 'revenirea: fără tabele / funcții / trigger-e / politici noi; ctc_documente_carte ca în 20260930h' + (v.ok ? '' : ': ' + v.eroare))
  const v1 = await randuriVechi(db)
  ok(v1.m === v0.m && v1.n === v0.n, 'după revenire: rândurile vechi ctc_documente_carte identice')
  const p1 = await ca(db, 'VECHI', `INSERT INTO public.ctc_documente_carte (carte_id, categorie, denumire_document, ordine) VALUES (1, 'x', 'după revenire', 99) RETURNING id`)
  ok(p1.rows?.length === 1, 'după revenire: ctc_documente_carte se scrie ca în 20260930h')
  const v2 = await revino(db)
  ok(!v2.ok && /lipseste un tabel al migrarii/.test(v2.eroare), 'revenirea pe starea veche = refuz: ' + (v2.eroare || '').slice(0, 100))
  const a2 = await livreaza(db, MIG)
  ok(a2.ok, 're-aplicarea după revenire' + (a2.ok ? '' : ': ' + a2.eroare))
  const d = await dry(db)
  ok(d.ok, 're-aplicarea după revenire + dry-run' + (d.eroare ? ': ' + d.eroare : ''))
  // revenirea S0a peste S0b, fără date: refuzată de dependențele registrului (FK-uri spre tabelele S0a / apeluri ale funcțiilor S0a), nimic schimbat
  const s3 = await stare(db)
  const vs0aSus = await livreaza(db, REV_S0A, { nume: NUME_S0A + '_ROLLBACK', plafon: PLAFON_REVENIRE, ag: false })
  ok(!vs0aSus.ok && /alte obiecte .*depind/.test(vs0aSus.eroare) && JSON.stringify(await stare(db)) === JSON.stringify(s3),
    'revenirea S0a peste S0b (fără date) = refuz pe dependențele registrului, nimic schimbat: ' + (vs0aSus.eroare || 'APLICAT').slice(0, 110))
  // revenirea S0b, apoi revenirea S0a = baza de dinainte (lanțul se desface în ordine)
  const v3 = await revino(db)
  const vs0a = await livreaza(db, REV_S0A, { nume: NUME_S0A + '_ROLLBACK', plafon: PLAFON_REVENIRE, ag: false })
  ok(v3.ok && vs0a.ok, 'revenirea S0b, apoi a S0a: lanțul se desface în ordine' + (vs0a.ok ? '' : ': ' + vs0a.eroare))
  await db.close()
}
// deriva după livrare / datele: revenirea refuză cu câmpul numit, nimic șters
for (const [nume, pregatire, re] of [
  ['funcție schimbată', `CREATE OR REPLACE FUNCTION public.fn_ctc_registru_cheie_serie(p_politica text, p_tip text, p_volum text) RETURNS jsonb LANGUAGE sql IMMUTABLE PARALLEL SAFE SET search_path = public, pg_temp AS $f$ SELECT NULL::jsonb $f$;`,
    /\(fn_ctc_registru_cheie_serie\): corp_md5: are [0-9a-f]{32}, livrat [0-9a-f]{32}$/],
  ['GRANT în plus către service_role', 'GRANT EXECUTE ON FUNCTION public.fn_ctc_registru_emite(uuid, bigint, text, bigint, bigint, text[], boolean) TO service_role;', /\(fn_ctc_registru_emite\): acl: are authenticated:EXECUTE, postgres:EXECUTE, service_role:EXECUTE/],
  ['unealta internă cu EXECUTE pentru authenticated', 'GRANT EXECUTE ON FUNCTION public.fn_ctc_registru_aloca(bigint, bigint) TO authenticated;', /\(fn_ctc_registru_aloca\): acl: are authenticated:EXECUTE, postgres:EXECUTE, livrat postgres:EXECUTE$/],
  ['garda surselor dezactivată', 'ALTER TABLE public.ctc_documente_carte DISABLE TRIGGER trg_ctc_doc_sursa_garda;', /trigger-ul ctc_documente_carte\.trg_ctc_doc_sursa_garda nu e cel din 20270123a/],
  ['alt obiect depinde de o funcție', `CREATE FUNCTION public.zz_foloseste() RETURNS jsonb LANGUAGE sql STABLE AS $f$ SELECT public.fn_ctc_registru_optiuni() $f$;`, /alte obiecte depind de functia fn_ctc_registru_optiuni/],
  ['alt view peste un tabel nou', `CREATE VIEW public.zz_v AS SELECT id FROM public.ctc_registru_documente;`, /alte obiecte \(FK \/ view\) depind de tabelele migrarii/],
  ['politica schimbată', `DROP POLICY ctc_registru_serii_select ON public.ctc_registru_serii; CREATE POLICY ctc_registru_serii_select ON public.ctc_registru_serii FOR SELECT TO authenticated USING (true);`, /tabelul ctc_registru_serii: RLS \/ proprietar \/ drepturi \/ politica/],
  ['CHECK-ul extins schimbat', `ALTER TABLE public.ctc_documente_carte DROP CONSTRAINT ctc_documente_carte_fisier_bucket_check; ALTER TABLE public.ctc_documente_carte ADD CONSTRAINT ctc_documente_carte_fisier_bucket_check CHECK (fisier_bucket <> '')`, /CHECK-ul ctc_documente_carte\.ctc_documente_carte_fisier_bucket_check nu e cel din 20270123a/],
  ['alt index pe referinta_id', 'CREATE INDEX zz_ix ON public.ctc_documente_carte (referinta_id)', /alte obiecte depind de ctc_documente_carte\.referinta_id/],
  ['date în registru', CONFIG_SI_DOC, /exista 3 randuri in registru/],
  ['un document al cărții pe o sursă nouă', `${CONFIG_SI_DOC} SELECT set_config('request.jwt.claim.sub', '${U.EDITOR}', false);
     INSERT INTO public.ctc_documente_carte (carte_id, categorie, denumire_document, ordine, sursa, fisier_bucket, referinta_id) VALUES (1, 'P', 'x', 60, 'probe', 'executie-contracte', 1);
     SELECT set_config('request.jwt.claim.sub', '', false);`, /exista 3 randuri in registru/],
]) {
  const db = await bazaNoua()
  await livreaza(db, MIG)
  await db.exec(pregatire)
  const s = await stare(db)
  const v = await revino(db)
  ok(!v.ok && re.test(v.eroare) && JSON.stringify(await stare(db)) === JSON.stringify(s), `revenirea refuză (${nume}), nimic șters: ${(v.eroare || 'APLICAT').slice(0, 140)}`)
  await db.close()
}
// un document pe sursă nouă FĂRĂ date în registru (proba de presiune): refuzul are numărătoarea lui
{
  const db = await bazaNoua()
  await livreaza(db, MIG)
  await db.exec(CONFIG_SOLO)
  await db.exec(`SELECT set_config('request.jwt.claim.sub', '${U.EDITOR}', false);
    INSERT INTO public.ctc_documente_carte (carte_id, categorie, denumire_document, ordine, sursa, fisier_bucket, referinta_id) VALUES (1, 'P', 'x', 60, 'probe', 'executie-contracte', 1);
    SELECT set_config('request.jwt.claim.sub', '', false);`)
  const s = await stare(db)
  const v = await revino(db)
  ok(!v.ok && /exista 1 documente ale cartilor pe sursele noi/.test(v.eroare) && JSON.stringify(await stare(db)) === JSON.stringify(s),
    'revenirea cu un document pe o sursă nouă (fără registru) = refuz cu numărătoarea: ' + (v.eroare || 'APLICAT').slice(0, 120))
  await db.close()
}

console.log('5. mutanți')
ok(MIG.indexOf('DO $post$') > 0 && MIG.indexOf('END $post$;') > MIG.indexOf('DO $post$'), 'blocul $post$ se găsește')
const comport = async text => {
  const db = await bazaNoua()
  try {
    const a = await livreaza(db, text)
    if (!a.ok) return ['aplicare: ' + a.eroare.slice(0, 120)]
    const d = await dry(db)
    return d.ok ? [] : ['dry: ' + (d.eroare || 'lipsă ' + d.lipsa.join(',')).slice(0, 160)]
  } finally { await db.close() }
}
{
  const ab = await comport(FARA_POST(MIG))
  ok(ab.length === 0, `martor: originalul fără postcondiții trece dry-run-ul (${ab.length} abateri${ab.length ? ': ' + ab[0] : ''})`)
}
const MUTANTI = [
  ['M1 emiterea fără dreptul de scriere', [["  IF NOT public.fn_ctc_carte_drept(p_carte, true) THEN\n    RAISE EXCEPTION 'ctc: registrul cere dreptul de scriere în modulul CTC' USING ERRCODE = '42501';\n  END IF;\n  IF p_tipareste IS NULL",
    "  IF NOT public.fn_ctc_carte_drept(p_carte, false) THEN\n    RAISE EXCEPTION 'ctc: registrul cere dreptul de scriere în modulul CTC' USING ERRCODE = '42501';\n  END IF;\n  IF p_tipareste IS NULL"]]],
  ['M2 decizia intră în registru (garda din emitere și din alocare scoase)', [["  IF public.fn_ctc_registru_optiuni() -> 'tipuri_dezactivate' ? v_tip THEN\n    RAISE EXCEPTION 'ctc: tipul % nu intră în registru până la decizia owner-ului (S0 §4, întrebarea 1)', v_tip USING ERRCODE = '23514';\n  END IF;\n", ''],
    ["  IF public.fn_ctc_registru_optiuni() -> 'tipuri_dezactivate' ? v_d.tip_document THEN\n    RAISE EXCEPTION 'ctc: tipul % nu se numerotează din registru până la decizia owner-ului (S0 §4, întrebarea 1)', v_d.tip_document USING ERRCODE = '23514';\n  END IF;\n", '']]],
  ['M3 anularea eliberează numărul (numărul = cel mai mare număr viu + 1)', [["  UPDATE public.ctc_registru_serii s SET ultimul_numar = s.ultimul_numar + 1 WHERE s.id = v_s.id RETURNING * INTO v_s;",
    "  UPDATE public.ctc_registru_serii s SET ultimul_numar = s.ultimul_numar + 1 WHERE s.id = v_s.id RETURNING * INTO v_s;\n  v_s.ultimul_numar := (SELECT coalesce(max(x.numar), 0) + 1 FROM public.ctc_registru_documente x WHERE x.serie_id = v_s.id AND x.stare <> 'anulat');"]]],
  ['M4 reîncercarea cu aceeași cheie nu găsește rezultatul (cerere nouă)', [['  IF v_n = 1 THEN RETURN NULL; END IF;', '  RETURN NULL;']]],
  ['M5 aceeași cheie cu altă cerere acceptată (amprenta necomparată)', [['v_i.operatie IS DISTINCT FROM p_operatie OR v_i.amprenta IS DISTINCT FROM p_amprenta OR', 'v_i.operatie IS DISTINCT FROM p_operatie OR']]],
  ['M6 cheia altui cont acceptată', [['  IF v_i.creat_de IS DISTINCT FROM auth.uid() OR v_i.operatie', '  IF v_i.operatie']]],
  ['M7 versiunea nouă nu anulează versiunea veche', [["  UPDATE public.ctc_registru_documente d SET stare = 'anulat', motiv_anulare = 'Înlocuit de versiunea ' || (v_v.versiune + 1) || ': ' || btrim(p_motiv)\n   WHERE d.id = v_v.id;\n", '']]],
  ['M8 „semnat” fără toate rolurile', [["    IF v_lipsa IS NOT NULL THEN RAISE EXCEPTION 'ctc: „semnat” cere bifa pe fiecare rol (lipsă: %)', v_lipsa USING ERRCODE = '23514'; END IF;\n", '']]],
  ['M9 „semnat” fără scan (RPC + CHECK)', [["    IF v_d.sursa_fisier IS NULL THEN RAISE EXCEPTION 'ctc: „semnat” cere scanul documentului' USING ERRCODE = '23514'; END IF;\n", ''],
    ["  CONSTRAINT ctc_registru_documente_scan_ck CHECK (stare NOT IN ('semnat', 'in_carte') OR sursa_fisier IS NOT NULL),\n", '']]],
  ['M10 bifa pe un rol necerut', [["  IF NOT (p_rol = ANY (v_d.roluri_cerute)) THEN RAISE EXCEPTION 'ctc: rolul % nu e cerut pe acest document', p_rol USING ERRCODE = '23514'; END IF;\n", '']]],
  ['M11 data semnării în viitor acceptată', [["  IF p_data > (now() AT TIME ZONE 'Europe/Bucharest')::date THEN", '  IF false THEN']]],
  ['M12 angajatul inexistent acceptat', [["  IF p_employee IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.employees e WHERE e.id = p_employee) THEN", '  IF false THEN']]],
  ['M13 bifa retrasă după semnare', [["  IF v_d.stare <> 'tiparit' THEN RAISE EXCEPTION 'ctc: bifele se retrag doar cât documentul e tipărit (după semnare = versiune nouă, D13)' USING ERRCODE = '23514'; END IF;\n", '']]],
  ['M14 scanul fără prefixul documentului', [["  IF p_cale IS NULL OR left(p_cale, length('registru/' || v_carte || '/' || p_document || '/')) <> 'registru/' || v_carte || '/' || p_document || '/' THEN", '  IF p_cale IS NULL THEN']]],
  ['M15 scanul fără fișier în arhivă', [["  IF NOT EXISTS (SELECT 1 FROM storage.objects o WHERE o.bucket_id = 'ctc-documente' AND o.name = p_cale) THEN", '  IF false THEN']]],
  ['M16 importul pe o serie a emiterilor noi', [["  IF NOT v_s.istorica THEN RAISE EXCEPTION", "  IF false THEN RAISE EXCEPTION"]]],
  // (fără mutant „coliziunea numără versiunile aceluiași document”: cu o.stare <> 'anulat', indexul ctc_registru_documente_curent_uq lasă o singură
  //  versiune vie pe document, deci condiția document_uid e redundantă — mutantul ar fi echivalent; plasa reală e indexul, verificat exact de postcondiții)
  ['M18 coliziunea numără documentele anulate', [["AND o.document_uid <> d.document_uid AND o.stare <> 'anulat'", 'AND o.document_uid <> d.document_uid']]],
  ['M19 buletinul altui proiect acceptat', [['    IF v_b.proiect_id IS NULL OR v_proiect IS NULL OR v_b.proiect_id <> v_proiect OR NOT public.fn_sud_drept_buletine(v_b.proiect_id)\n', '    IF v_b.proiect_id IS NULL OR NOT public.fn_sud_drept_buletine(v_b.proiect_id)\n']]],
  ['M20 legarea buletinului fără dreptul pe buletine', [['    IF v_b.proiect_id IS NULL OR v_proiect IS NULL OR v_b.proiect_id <> v_proiect OR NOT public.fn_sud_drept_buletine(v_b.proiect_id)\n', '    IF v_b.proiect_id IS NULL OR v_proiect IS NULL OR v_b.proiect_id <> v_proiect\n']]],
  ['M21 buletinul ciornă acceptat', [["    IF v_b.stare <> 'confirmat' THEN RAISE EXCEPTION", '    IF false THEN RAISE EXCEPTION']]],
  ['M22 calea buletinului lăsată clientului', [["    NEW.fisier_bucket := 'izo-ndt'; NEW.fisier_path := v_b.fisier_path; NEW.fisier_nume := v_b.fisier_nume;", "    NEW.fisier_bucket := 'izo-ndt';"]]],
  ['M23 proba altui proiect acceptată', [['    IF v_p.proiect_id IS NULL OR v_proiect IS NULL OR v_p.proiect_id <> v_proiect OR NOT public.fn_executie_proiect_permis(v_p.proiect_id, false) THEN', '    IF v_p.proiect_id IS NULL THEN']]],
  ['M24 proba fără fișier acceptată', [["    IF v_p.fisier_path IS NULL THEN RAISE EXCEPTION 'ctc: proba de presiune nu are fișier' USING ERRCODE = '23514'; END IF;\n", '']]],
  ['M25 documentul registrului tipărit (nesemnat) acceptat', [["    IF v_r.stare NOT IN ('semnat', 'in_carte') OR v_r.sursa_fisier IS NULL THEN", '    IF v_r.sursa_fisier IS NULL AND false THEN']]],
  ['M26 sursele noi fără dreptul de modul (contul doar cu steagul vechi trece)', [["  IF auth.uid() IS NULL OR (v_vechi_nou AND NOT public.fn_ctc_carte_drept(OLD.carte_id, true))\n     OR (TG_OP <> 'DELETE' AND NOT public.fn_ctc_carte_drept(NEW.carte_id, true)) THEN", '  IF auth.uid() IS NULL THEN']]],
  // Jakarinos r1
  ['M40 ciorna nu se poate anula (CHECK-ul formei vechi)', [["(origine = 'emis' AND stare IN ('ciorna', 'anulat') AND versiune = 1", "(origine = 'emis' AND stare = 'ciorna' AND versiune = 1"]]],
  ['M41 garda ignoră rândul vechi (ștergerea unei legături fără drept)', [["  v_vechi_nou := TG_OP IN ('UPDATE', 'DELETE') AND OLD.sursa NOT IN ('upload', 'arhiva_comenzi');", '  v_vechi_nou := false;']]],
  ['M42 fără politica RESTRICTIVE (contul doar cu steagul vede legăturile)', [["CREATE POLICY ctc_documente_carte_surse_noi_r ON public.ctc_documente_carte AS RESTRICTIVE FOR SELECT TO authenticated\n  USING (sursa IN ('upload', 'arhiva_comenzi') OR public.fn_ctc_carte_drept(carte_id, false));\n", '']]],
  ['M43 întoarcerea pe o sursă veche nu golește referința', [['  IF NOT v_nou THEN\n    NEW.referinta_id := NULL;\n    RETURN NEW;', '  IF NOT v_nou THEN\n    RETURN NEW;']]],
  ['M44 legarea fără configurația cărții', [["  IF NOT EXISTS (SELECT 1 FROM public.ctc_carte_configuratii k WHERE k.carte_id = NEW.carte_id) THEN\n    RAISE EXCEPTION", "  IF false THEN\n    RAISE EXCEPTION"]]],
  ['M27 numărul se poate schimba după tipărire (garda)', [["     AND NOT (OLD.stare = 'ciorna' AND NEW.stare = 'tiparit') THEN\n    RAISE EXCEPTION 'ctc: numărul unui document se alocă o singură dată, la tipărire'", "     AND false THEN\n    RAISE EXCEPTION 'ctc: numărul unui document se alocă o singură dată, la tipărire'"]]],
  ['M28 seria se poate rescrie (garda)', [['  IF to_jsonb(NEW) - \'ultimul_numar\' IS DISTINCT FROM to_jsonb(OLD) - \'ultimul_numar\' OR NEW.ultimul_numar IS DISTINCT FROM OLD.ultimul_numar + 1 THEN', '  IF false THEN']]],
  ['M29 documentele se pot șterge', [['CREATE TRIGGER trg_ctc_registru_documente_fara_stergere BEFORE DELETE ON public.ctc_registru_documente FOR EACH ROW EXECUTE FUNCTION public.fn_ctc_registru_refuz_stergere();\n', '']]],
  ['M30 unitatea altei cărți acceptată', [["    PERFORM 1 FROM public.ctc_carte_unitati u WHERE u.id = p_unitate AND u.carte_id = p_carte AND u.stare = 'activa' AND u.volum = v_poz.volum FOR KEY SHARE;", '    PERFORM 1 FROM public.ctc_carte_unitati u WHERE u.id = p_unitate FOR KEY SHARE;']]],
  ['M31 proba altui proiect acceptată la emitere / import', [["  IF p_proba IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.executie_probe_tronsoane t WHERE t.id = p_proba AND t.proiect_id = v_proiect) THEN\n    RAISE EXCEPTION 'ctc: proba nu există sau nu e a proiectului cărții' USING ERRCODE = '23514';\n  END IF;\n", '']]],
  ['M32 rolurile în plus nevalidate (CHECK-ul le prinde cu alt cod)', [['  IF p_roluri_extra IS NOT NULL AND (array_position(p_roluri_extra, NULL) IS NOT NULL\n     OR NOT (p_roluri_extra <@ ARRAY(SELECT jsonb_array_elements_text(public.fn_ctc_registru_optiuni() -> \'roluri\')))) THEN', '  IF false THEN']]],
  ['M33 politica documentelor deschisă', [['CREATE POLICY ctc_registru_documente_select ON public.ctc_registru_documente FOR SELECT TO authenticated USING (public.fn_ctc_carte_drept(carte_id, false));', 'CREATE POLICY ctc_registru_documente_select ON public.ctc_registru_documente FOR SELECT TO authenticated USING (true);']]],
  ['M34 serie_pe_tip_proiect pe volum (cheia altei politici)', [["      THEN jsonb_build_object('volum', NULL, 'tip', p_tip, 'cheie', 'tip:' || p_tip)", "      THEN jsonb_build_object('volum', p_volum, 'tip', p_tip, 'cheie', 'tip:' || p_tip)"]]],
  ['M35 numerotarea proprie comună tuturor tipurilor', [["      THEN jsonb_build_object('volum', p_volum, 'tip', p_tip, 'cheie', 'proprie:' || p_tip)", "      THEN jsonb_build_object('volum', p_volum, 'tip', NULL, 'cheie', 'proprie')"]]],
  ['M36 anularea fără motiv', [["  IF p_motiv IS NULL OR btrim(p_motiv) = '' OR length(p_motiv) > 500 THEN\n    RAISE EXCEPTION 'ctc: motivul anulării lipsește", "  IF length(p_motiv) > 500 THEN\n    RAISE EXCEPTION 'ctc: motivul anulării lipsește"]]],
  ['M37 a doua tipărire a unui document tipărit', [["  IF v_d.stare <> 'ciorna' THEN RAISE EXCEPTION 'ctc: doar o ciornă se tipărește (documentul e %)', v_d.stare USING ERRCODE = '23514'; END IF;\n  v_d := public.fn_ctc_registru_aloca(v_d.id, v_cfg.id);",
    '  v_d := public.fn_ctc_registru_aloca(v_d.id, v_cfg.id);'], ["  IF v_d.id IS NULL OR v_d.stare <> 'ciorna' OR v_cfg.id IS NULL THEN", '  IF v_d.id IS NULL OR v_cfg.id IS NULL THEN'],
    ["     AND NOT (OLD.stare = 'ciorna' AND NEW.stare = 'tiparit') THEN\n    RAISE EXCEPTION 'ctc: numărul unui document se alocă o singură dată, la tipărire'", "     AND false THEN\n    RAISE EXCEPTION 'ctc: numărul unui document se alocă o singură dată, la tipărire'"],
    ["  IF NEW.stare <> OLD.stare AND NOT public.fn_ctc_registru_tranzitie_permisa(OLD.stare, NEW.stare) THEN", '  IF false THEN']]],
  ['M38 politica necunoscută numerotată ca serie comună', [["  IF v_pol IS NULL OR v_pol = 'necunoscut' THEN\n    RAISE EXCEPTION", "  IF v_pol = 'necunoscut' THEN v_pol := 'serie_comuna_proiect_volum'; END IF;\n  IF v_pol IS NULL THEN\n    RAISE EXCEPTION"]]],
  ['M39 scrierea fără cont logat acceptată (garda documentelor)', [["  IF auth.uid() IS NULL THEN\n    RAISE EXCEPTION 'ctc: registrul se scrie doar de un cont logat' USING ERRCODE = '42501';\n  END IF;\n", '']]],
]
for (const [nume, inl] of MUTANTI) {
  let text
  try { text = FARA_POST(aplica(MIG, inl)) } catch (e) { ok(false, `${nume}: mutantul nu se construiește (${e.message.slice(0, 120)})`); continue }
  let ab
  try { ab = await comport(text) } catch (e) { ok(false, `${nume}: excepție în harness (${e.message.slice(0, 120)})`); continue }
  if (ab.length && ab[0].startsWith('aplicare: ')) { ok(false, `${nume}: mutantul nu se aplică — nu e un mutant comportamental (${ab[0].slice(0, 120)})`); continue }
  ok(ab.length > 0, `${nume} pică comportamental (${(ab[0] || 'NU a picat').slice(0, 150)})`)
}
console.log('   structurali (cu postcondiții: aplicarea e refuzată, nimic schimbat)')
for (const [nume, inl, re] of [
  ['S1 SELECT pentru anon pe un tabel nou', [['GRANT SELECT ON public.ctc_registru_serii, public.ctc_registru_documente, public.ctc_registru_semnaturi, public.ctc_registru_intentii TO authenticated;', 'GRANT SELECT ON public.ctc_registru_serii, public.ctc_registru_documente, public.ctc_registru_semnaturi, public.ctc_registru_intentii TO authenticated;\nGRANT SELECT ON public.ctc_registru_semnaturi TO anon;']], /postconditie: tabelul ctc_registru_semnaturi/],
  ['S2 RPC-ul de emitere SECURITY INVOKER', [['RETURNS public.ctc_registru_documente\nLANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$\nDECLARE v_rez bigint; v_proiect bigint;', 'RETURNS public.ctc_registru_documente\nLANGUAGE plpgsql SECURITY INVOKER SET search_path = public, pg_temp AS $f$\nDECLARE v_rez bigint; v_proiect bigint;']], /postconditie: functia public\.fn_ctc_registru_emite/],
  ['S3 fără trigger-ul de refuz al ștergerii', MUTANTI.find(m => m[0].startsWith('M29'))[1], /postconditie: trigger-ul ctc_registru_documente\.trg_ctc_registru_documente_fara_stergere/],
  ['S4 politica documentelor deschisă', MUTANTI.find(m => m[0].startsWith('M33'))[1], /postconditie: politica de citire a tabelului ctc_registru_documente/],
  ['S5 USAGE pe o secvență pentru authenticated', [['CREATE POLICY ctc_registru_serii_select', 'GRANT USAGE ON SEQUENCE public.ctc_registru_documente_id_seq TO authenticated;\nCREATE POLICY ctc_registru_serii_select']], /postconditie: secventele tabelelor noi/],
  ['S6 view-ul fără security_invoker', [['CREATE VIEW public.v_ctc_registru WITH (security_invoker = on) AS', 'CREATE VIEW public.v_ctc_registru AS']], /postconditie: v_ctc_registru/],
  ['S7 unealta de alocare cu EXECUTE pentru authenticated', [['COMMENT ON FUNCTION public.fn_ctc_registru_aloca(bigint, bigint)', 'GRANT EXECUTE ON FUNCTION public.fn_ctc_registru_aloca(bigint, bigint) TO authenticated;\nCOMMENT ON FUNCTION public.fn_ctc_registru_aloca(bigint, bigint)']], /postconditie: functia public\.fn_ctc_registru_aloca/],
  ['S8 o funcție nouă cheamă altceva (fn_ctc_autorizatii_drept)', [["  IF NOT public.fn_ctc_carte_drept(p_carte, true) THEN\n    RAISE EXCEPTION 'ctc: registrul cere dreptul de scriere în modulul CTC' USING ERRCODE = '42501';\n  END IF;\n  IF p_tipareste IS NULL",
    "  IF NOT public.fn_ctc_carte_drept(p_carte, true) OR public.fn_ctc_autorizatii_drept() IS NULL THEN\n    RAISE EXCEPTION 'ctc: registrul cere dreptul de scriere în modulul CTC' USING ERRCODE = '42501';\n  END IF;\n  IF p_tipareste IS NULL"]], /cheama in afara .*: (public\.)?fn_ctc_autorizatii_drept\(\)/],
  ['S9 indexul versiunii curente fără filtrul „neanulat”', [["CREATE UNIQUE INDEX ctc_registru_documente_numar_uq ON public.ctc_registru_documente (serie_id, numar) WHERE numar IS NOT NULL AND versiune = 1;", 'CREATE UNIQUE INDEX ctc_registru_documente_numar_uq ON public.ctc_registru_documente (serie_id, numar) WHERE numar IS NOT NULL;']], /postconditie: indexul unic ctc_registru_documente_numar_uq/],
  ['S10 garda surselor fără DELETE', [['CREATE TRIGGER trg_ctc_doc_sursa_garda BEFORE INSERT OR UPDATE OR DELETE\n  ON public.ctc_documente_carte', 'CREATE TRIGGER trg_ctc_doc_sursa_garda BEFORE INSERT OR UPDATE\n  ON public.ctc_documente_carte']], /postconditie: trigger-ul ctc_documente_carte\.trg_ctc_doc_sursa_garda/],
  ['S14 fără politica RESTRICTIVE pe sursele noi', MUTANTI.find(m => m[0].startsWith('M42'))[1], /postconditie: politicile ctc_documente_carte/],
  ['S11 CHECK-ul coerenței fără referinta_id pe upload', [["  (sursa = 'upload' AND fisier_bucket = 'ctc-documente' AND referinta_id IS NULL)", "  (sursa = 'upload' AND fisier_bucket = 'ctc-documente')"]], /postconditie: CHECK-ul ctc_documente_carte\.ctc_doc_sursa_coerenta/],
  ['S12 o poziție emisă care nu e în profil', [["'p2_pvv', 'pvv', 'p2_tabel_sudura'", "'p2_pvv', 'pvv', 'p2_zz', 'pvv', 'p2_tabel_sudura'"]], /postconditie: listele registrului/],
  ['S13 rolurile registrului diferite de S0a', [["'controlor', 'subcontractor'),\n    'pozitii_tip'", "'controlor', 'subcontractor', 'rtz'),\n    'pozitii_tip'"]], /postconditie: listele registrului/],
]) {
  const db = await bazaNoua()
  const s = await stare(db)
  const r = await livreaza(db, aplica(MIG, inl))
  ok(!r.ok && re.test(r.eroare) && JSON.stringify(await stare(db)) === JSON.stringify(s), `${nume}: refuzat de postcondiții (${(r.eroare || 'APLICAT').slice(0, 110)})`)
  await db.close()
}
console.log('   pe gărzile de stare ale migrării și pe revenire (același scenariu, alt rezultat)')
const rezultat = async (scenariu, text) => {
  const db = await bazaNoua()
  try { const r = await scenariu(db, text); return `${r.ok ? 'APLICAT' : 'REFUZ ' + r.eroare} | ${JSON.stringify(await stare(db))}` } finally { await db.close() }
}
const SCEN = {
  faraL15: (db, t) => livreaza(db, t, { ag: false }),
  s0aCorp: async (db, t) => { await db.exec(S0A_CORP_SCHIMBAT); return livreaza(db, t) },
  strainNecunoscut: async (db, t) => { await db.exec(`CREATE FUNCTION public.fn_ctc_zz() RETURNS boolean LANGUAGE sql AS $f$ SELECT true $f$`); return livreaza(db, t) },
  triggerStrain: async (db, t) => { await db.exec('CREATE TRIGGER trg_zz BEFORE INSERT ON public.ctc_documente_carte FOR EACH ROW EXECUTE FUNCTION public.set_updated_at()'); return livreaza(db, t) },
  checkSchimbat: async (db, t) => { await db.exec("ALTER TABLE public.ctc_documente_carte DROP CONSTRAINT ctc_documente_carte_sursa_check; ALTER TABLE public.ctc_documente_carte ADD CONSTRAINT ctc_documente_carte_sursa_check CHECK (sursa IN ('upload', 'arhiva_comenzi', 'zz'))"); return livreaza(db, t) },
  revDate: async (db, t) => { await livreaza(db, MIG); await db.exec(CONFIG_SI_DOC); return revino(db, t) },
  revSursa: async (db, t) => {
    await livreaza(db, MIG)
    await db.exec(CONFIG_SOLO)
    await db.exec(`SELECT set_config('request.jwt.claim.sub', '${U.EDITOR}', false); INSERT INTO public.ctc_documente_carte (carte_id, categorie, denumire_document, ordine, sursa, fisier_bucket, referinta_id) VALUES (1, 'P', 'x', 60, 'probe', 'executie-contracte', 1); SELECT set_config('request.jwt.claim.sub', '', false);`)
    return revino(db, t)
  },
  revCorp: async (db, t) => { await livreaza(db, MIG); await db.exec(`CREATE OR REPLACE FUNCTION public.fn_ctc_registru_cheie_serie(p_politica text, p_tip text, p_volum text) RETURNS jsonb LANGUAGE sql IMMUTABLE PARALLEL SAFE SET search_path = public, pg_temp AS $f$ SELECT NULL::jsonb $f$;`); return revino(db, t) },
  revTrigger: async (db, t) => { await livreaza(db, MIG); await db.exec('ALTER TABLE public.ctc_documente_carte DISABLE TRIGGER trg_ctc_doc_sursa_garda'); return revino(db, t) },
  revDep: async (db, t) => { await livreaza(db, MIG); await db.exec(`CREATE FUNCTION public.zz_foloseste() RETURNS jsonb LANGUAGE sql STABLE AS $f$ SELECT public.fn_ctc_registru_optiuni() $f$;`); return revino(db, t) },
  // Jakarinos r1: scenariile pe care dry-run-ul de clonă nu le poate construi (sub-modulul ctc.carti / restricția din Execuție)
  subMp: async (db, t) => {
    const a = await livreaza(db, t); if (!a.ok) return a
    await db.exec(CONFIG_SI_DOC)
    const r = await ca(db, 'SUBMP', `INSERT INTO public.ctc_documente_carte (carte_id, categorie, denumire_document, ordine, sursa, fisier_bucket, referinta_id) VALUES (1, 'N', 'x', 52, 'buletin_ndt', 'izo-ndt', 1) RETURNING id`)
    return r.code ? { ok: false, eroare: 'cod ' + r.code } : { ok: true }
  },
  restransProba: async (db, t) => {
    const a = await livreaza(db, t); if (!a.ok) return a
    await db.exec(CONFIG_SI_DOC)
    const r = await ca(db, 'RESTRANS', `SELECT (public.fn_ctc_registru_emite(gen_random_uuid(), 1, 'p3_pv_rezistenta', NULL, 1, NULL, false)).id`)
    return r.code ? { ok: false, eroare: 'cod ' + r.code } : { ok: true }
  },
  revView: async (db, t) => {
    await livreaza(db, MIG)
    const def = (await db.query(`SELECT pg_get_viewdef('public.v_ctc_registru'::regclass) AS d`)).rows[0].d
    await db.exec(`CREATE OR REPLACE VIEW public.v_ctc_registru WITH (security_invoker = on) AS SELECT * FROM (${def.replace(/;\s*$/, '')}) x WHERE x.stare <> 'zz'`)
    return revino(db, t)
  },
  restransOracol: async (db, t) => {
    const a = await livreaza(db, t); if (!a.ok) return a
    await db.exec(CONFIG_SOLO)
    const r = await ca(db, 'RESTRANS', `SELECT (public.fn_ctc_registru_emite(gen_random_uuid(), 1, 'p3_pv_rezistenta', NULL, 999999, NULL, false)).id`)
    return r.code ? { ok: false, eroare: 'cod ' + r.code } : { ok: true }
  },
  revPolRol: async (db, t) => { await livreaza(db, MIG); await db.exec('ALTER POLICY ctc_registru_documente_select ON public.ctc_registru_documente TO authenticated, anon'); return revino(db, t) },
  revPolVeche: async (db, t) => { await livreaza(db, MIG); await db.exec('ALTER POLICY ctc_documente_carte_update ON public.ctc_documente_carte USING (true)'); return revino(db, t) },
  revIndex: async (db, t) => { await livreaza(db, MIG); await db.exec('DROP INDEX public.ctc_registru_documente_carte_ix'); return revino(db, t) },
  revCheck: async (db, t) => { await livreaza(db, MIG); await db.exec("ALTER TABLE public.ctc_documente_carte DROP CONSTRAINT ctc_documente_carte_fisier_bucket_check; ALTER TABLE public.ctc_documente_carte ADD CONSTRAINT ctc_documente_carte_fisier_bucket_check CHECK (fisier_bucket <> '')"); return revino(db, t) },
}
for (const [nume, fisier, inl, scenariu] of [
  ['P1 migrare: fără garda AMPRENTA_GLOBALA', 'mig', [["    RAISE EXCEPTION '20270123a: AMPRENTA_GLOBALA_LIPSA: livrarea cere amprenta globala L15 v2 a runnerului (--amprenta-globala + --diferente-globale); nimic schimbat';\n", '']], 'faraL15'],
  ['P2 migrare: fără cererea amprentelor S0a', 'mig', [["    RAISE EXCEPTION '20270123a: 20270122a (CTC S0a) / fn_sud_drept_buletine / fn_sud_drept / fn_executie_proiect_permis lipsesc sau nu au amprentele livrate; S0b se aplica DUPA S0a; nimic schimbat';\n", '']], 's0aCorp'],
  ['P3 migrare: fără refuzul fn_ctc_ străine necunoscute', 'mig', [['  IF v_necunoscute IS NOT NULL THEN\n', '  IF false THEN\n']], 'strainNecunoscut'],
  ['P4 migrare: fără verificarea trigger-elor ctc_documente_carte', 'mig', [["  IF v_rau IS DISTINCT FROM 'ctc_documente_carte_updated_at' THEN\n    RAISE EXCEPTION '20270123a: triggerele ctc_documente_carte difera de 20260930h: %', coalesce(v_rau, '(niciunul)');\n  END IF;\n", '']], 'triggerStrain'],
  ['P5 migrare: fără verificarea CHECK-urilor 20260930h', 'mig', [["      RAISE EXCEPTION '20270123a: CHECK-ul %.% nu are definitia din 20260930h', 'ctc_documente_carte', r.nume;", '      NULL;']], 'checkSchimbat'],
  ['R1 revenire: fără refuzul pe date în registru', 'rev', [["  IF v_date > 0 THEN\n    RAISE EXCEPTION '20270123a revenire: exista % randuri in registru", "  IF false THEN\n    RAISE EXCEPTION '20270123a revenire: exista % randuri in registru"]], 'revDate'],
  ['R2 revenire: fără refuzul pe sursele noi', 'rev', [["  IF v_date > 0 THEN\n    RAISE EXCEPTION '20270123a revenire: exista % documente ale cartilor", "  IF false THEN\n    RAISE EXCEPTION '20270123a revenire: exista % documente ale cartilor"]], 'revSursa'],
  ['R3 revenire: fără corp_md5', 'rev', [['     WHERE (v_are ->> k) IS DISTINCT FROM (r.livrat ->> k);', "     WHERE k <> 'corp_md5' AND (v_are ->> k) IS DISTINCT FROM (r.livrat ->> k);"]], 'revCorp'],
  ['R4 revenire: fără starea trigger-ului', 'rev', [["                     AND tg.tgfoid = to_regprocedure(r.fn) AND tg.tgtype = r.tip AND tg.tgenabled = 'O' AND tg.tgqual IS NULL AND tg.tgnargs = 0\n                     AND coalesce(array_length(tg.tgattr::int2[], 1), 0) = 0) THEN\n      RAISE EXCEPTION '20270123a revenire: trigger-ul", "                     AND tg.tgfoid = to_regprocedure(r.fn) AND tg.tgtype = r.tip AND tg.tgqual IS NULL AND tg.tgnargs = 0\n                     AND coalesce(array_length(tg.tgattr::int2[], 1), 0) = 0) THEN\n      RAISE EXCEPTION '20270123a revenire: trigger-ul"]], 'revTrigger'],
  ['R5 revenire: fără verificarea dependențelor textuale', 'rev', [["                     AND p.prosrc ~ ('[[:<:]]' || r.nume || '[[:>:]]')) THEN", '                     AND false) THEN']], 'revDep'],
  ['R6 revenire: fără verificarea CHECK-urilor extinse', 'rev', [["      RAISE EXCEPTION '20270123a revenire: CHECK-ul ctc_documente_carte.% nu e cel din 20270123a', r.nume;", '      NULL;']], 'revCheck'],
  // Jakarinos r1
  ['P6 migrare: legarea buletinului fără citirea fișierelor (MP cu sub-modulul ctc.carti)', 'mig', [["\n       OR NOT public.fn_sud_drept(v_b.proiect_id, 'citire') THEN", ' THEN']], 'subMp'],
  ['P7 migrare: proba la emitere fără accesul la proiect în Execuție', 'mig', [["  IF p_proba IS NOT NULL AND NOT public.fn_executie_proiect_permis(v_proiect, false) THEN\n    RAISE EXCEPTION 'ctc: legarea unei probe cere accesul la proiectul cărții în Execuție' USING ERRCODE = '42501';\n  END IF;\n", '']], 'restransProba'],
  ['R7 revenire: fără definiția view-ului', 'rev', [["    RAISE EXCEPTION '20270123a revenire: v_ctc_registru nu are definitia livrata';", '    NULL;']], 'revView'],
  // Jakarinos r2
  ['P8 migrare: existența probei verificată înaintea accesului (oracol)', 'mig', [["  IF p_proba IS NOT NULL AND NOT public.fn_executie_proiect_permis(v_proiect, false) THEN\n    RAISE EXCEPTION 'ctc: legarea unei probe cere accesul la proiectul cărții în Execuție' USING ERRCODE = '42501';\n  END IF;\n  IF p_proba IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.executie_probe_tronsoane t WHERE t.id = p_proba AND t.proiect_id = v_proiect) THEN\n    RAISE EXCEPTION 'ctc: proba nu există sau nu e a proiectului cărții' USING ERRCODE = '23514';\n  END IF;",
    "  IF p_proba IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.executie_probe_tronsoane t WHERE t.id = p_proba AND t.proiect_id = v_proiect) THEN\n    RAISE EXCEPTION 'ctc: proba nu există sau nu e a proiectului cărții' USING ERRCODE = '23514';\n  END IF;\n  IF p_proba IS NOT NULL AND NOT public.fn_executie_proiect_permis(v_proiect, false) THEN\n    RAISE EXCEPTION 'ctc: legarea unei probe cere accesul la proiectul cărții în Execuție' USING ERRCODE = '42501';\n  END IF;"]], 'restransOracol'],
  ['R9 revenire: fără rolurile / permisivitatea politicilor registrului', 'rev', [['                        AND p.polpermissive AND p.polroles = ARRAY[\'authenticated\'::regrole::oid] AND p.polwithcheck IS NULL\n                        AND pg_get_expr(p.polqual, p.polrelid) = r.pol) THEN', '                        AND pg_get_expr(p.polqual, p.polrelid) = r.pol) THEN']], 'revPolRol'],
  ['R10 revenire: fără amprenta completă a politicilor ctc_documente_carte', 'rev', [["    RAISE EXCEPTION '20270123a revenire: politicile ctc_documente_carte (roluri / expresii) nu sunt cele livrate';", '    NULL;']], 'revPolVeche'],
  ['R8 revenire: fără definițiile indexurilor', 'rev', [["    RAISE EXCEPTION '20270123a revenire: indexurile registrului / ctc_documente_carte_referinta_idx nu sunt cele livrate';", '    NULL;']], 'revIndex'],
]) {
  const orig = fisier === 'mig' ? MIG : REV
  let ro, rm
  try { ro = await rezultat(SCEN[scenariu], orig); rm = await rezultat(SCEN[scenariu], aplica(orig, inl)) } catch (e) { ro = 'x'; rm = 'x'; console.log('     ' + e.message) }
  ok(ro !== rm && /^REFUZ/.test(ro), `${nume} prins: original «${ro.slice(0, 80)}» ≠ mutant «${rm.slice(0, 80)}»`)
}

console.log(esec ? `\nEȘEC: ${esec} verificări picate` : '\nTOATE VERIFICĂRILE AU TRECUT')
process.exit(esec ? 1 : 0)
