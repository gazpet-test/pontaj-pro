// Proba LOCALĂ a migrării 20270131a (CTC S4a: catalogul fazelor PVLA, textele fixe, regulile cărții, PCCVI pe coloane) pe PGlite — NU atinge nicio bază reală.
// Baza = producția de diseară: scheletele S0a / S0b / S9a + migrările 20270122a, 20270123a, 20270126a, 20270127a, 20270129a, 20270130a (S6+) și 20270130b
//   (accesul la proiectul cărții în RPC-urile S0a / S0b) REALE, livrate
//   prin pașii runnerului (ca scripts/pglite/test_ctc_subtraversari_tcf_planse_local.mjs); _hr_azi cu corpul 20261018a VERBATIM (Europe/Bucharest).
//   20270131a rulează ca runnerul: plafonul EXTINS 15000 + marcajele prologului + PAȘII REALI L15 v2 (scripts/livrare_amprenta_gen.sh) + garda finală reală
//   (lm_fin); revenirea cu 2000.
// 0. Validatorul runnerului (15000 + --plafon-extins / 2000), fișierele LF fără BOM, detectorul porților Izometrie, LOCK-ul STATIC: setul de relații al
//    verificării de ZI (ag_zi_relatii din scripts/livrare_amprenta.sh) se stabilește din text pe migrare și pe revenire (lecția din 03.12.2026).
// 1. Sursele independente: „STARE 20270130a” = DETALII din revenirea 20270130a; lista celor 89 de străine = 80 (20270129a) + v_proprii (revenirea 20270130a);
//    amprentele dependențelor = textul migrărilor S0a / S9a / S9a+ / 20261018a + scheletul S0b (20270114a / 20261209a VERBATIM) + $pre$-ul 20270123a;
//    corpul amprentei repus de revenire = S0a VERBATIM; detaliul funcțiilor din revenire = calculat pe bază (--scrie-amprente / --scrie-detalii le rescriu).
// 2. Aplicarea pe o bază cu PCCVI confirmat (amprenta neschimbată pe fiecare carte) + dry-run-ul de pe clonă (blocurile + TOTUL OK, ROLLBACK, nimic rămas)
//    + verificări proprii (contul restrâns, anon, flux D12 complet, chei de intenție).
// 3. Livrarea L15 v2: manifestul generat (ROLLBACK) = lista revizuită supabase/tests/<NUME>.l15.obiecte.tsv (--scrie-obiecte); GLOBAL greșit / manifest
//    incomplet = refuzul RUNNERULUI; livrarea aprobată + garda finală.
// 4. Refuzurile migrării (nimic schimbat) și ale revenirii; aplicare → revenire (= starea de dinainte EXACT) → reaplicare; lanțul desfăcut în ordine.
// 5. MUTANȚI: comportamentali (postcondițiile scoase: dry-run-ul îi prinde), structurali (postcondițiile îi prind), pe gărzile de stare / revenire.
//    ÎNCADRAREA (review r10 P1): clasificarea din text a celor 26 de funcții + forma exactă în cele 6 RPC-uri (secțiunea 1); 12 mutanți (fără handler / fără FINAL).
// Rulare (din rădăcina repo-ului; cere bash + python3 în PATH): node scripts/pglite/test_ctc_pvla_catalog_local.mjs
//   (PGLITE_DIR=<folder cu node_modules/@electric-sql/pglite>, implicit .tmp/pglite; --scrie-obiecte / --scrie-detalii / --scrie-amprente rescriu fișierele)
import { readFileSync, writeFileSync, mkdtempSync, existsSync, mkdirSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { randomBytes, createHash } from 'node:crypto'
import { tmpdir } from 'node:os'
import { dirname, resolve, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')
const PGLITE_DIR = process.env.PGLITE_DIR ? resolve(process.env.PGLITE_DIR) : (existsSync(join(ROOT, '.tmp/pglite/node_modules/@electric-sql/pglite')) ? join(ROOT, '.tmp/pglite') : ROOT)
const { PGlite } = await import(pathToFileURL(join(PGLITE_DIR, 'node_modules/@electric-sql/pglite/dist/index.js')).href)
const TMP = mkdtempSync(join(tmpdir(), 's4a_'))
const citeste = rel => readFileSync(join(ROOT, rel), 'utf8').replace(/\r/g, '')
const md5 = s => createHash('md5').update(s, 'utf8').digest('hex')
const NUME = '20270131a_ctc_pvla_catalog', NUME_REV = NUME + '_ROLLBACK'
const NUME_S6 = '20270129a_ctc_subtraversari', NUME_S6C = '20270130a_ctc_subtraversari_tcf_planse', NUME_ACC = '20270130b_ctc_acces_proiect_carte'
const NUME_S0A = '20270122a_ctc_carte_schelet', NUME_S0B = '20270123a_ctc_registru_documente', NUME_S9A = '20270126a_ctc_wps_sudori', NUME_S9AP = '20270127a_ctc_poanson_separator'
const F_MIG = `supabase/migrations/${NUME}.sql`, F_REV = `supabase/revenire/${NUME_REV}.sql`
const F_DRY = `supabase/tests/${NUME}_dryrun.sql`, F_OBIECTE = `supabase/tests/${NUME}.l15.obiecte.tsv`, F_PREVIEW = `supabase/tests/${NUME}_preview.sql`
const F_CONC = `supabase/tests/${NUME}_concurenta.sh`
const SCHELET_S0A = citeste('supabase/tests/20270122a_ctc_carte_schelet_schelet.sql'), SCHELET_S0B = citeste(`supabase/tests/${NUME_S0B}_schelet.sql`)
const SCHELET_S9A = citeste(`supabase/tests/${NUME_S9A}_schelet.sql`)
const MIG_S0A = citeste(`supabase/migrations/${NUME_S0A}.sql`), MIG_S0B = citeste(`supabase/migrations/${NUME_S0B}.sql`), MIG_S9A = citeste(`supabase/migrations/${NUME_S9A}.sql`)
const MIG_S9AP = citeste(`supabase/migrations/${NUME_S9AP}.sql`), MIG_S6 = citeste(`supabase/migrations/${NUME_S6}.sql`), MIG_S6C = citeste(`supabase/migrations/${NUME_S6C}.sql`)
const REV_S6C = citeste(`supabase/revenire/${NUME_S6C}_ROLLBACK.sql`), REV_S6 = citeste(`supabase/revenire/${NUME_S6}_ROLLBACK.sql`)
const MIG_ACC = citeste(`supabase/migrations/${NUME_ACC}.sql`), REV_ACC = citeste(`supabase/revenire/${NUME_ACC}_ROLLBACK.sql`)
const MIG_HR = citeste('supabase/migrations/20261018a_hr_decizii_registru.sql')
const DRY = citeste(F_DRY)
let MIG = citeste(F_MIG), REV = citeste(F_REV)
const listaIn = (t, nume) => [...t.matchAll(new RegExp(`${nume} constant text\\[\\] := ARRAY\\[([^\\]]*)\\]`, 'g'))].map(m => m[1].replace(/\s+/g, ' ').trim())
const numeDin = s => s.split(',').map(x => x.trim().replace(/'/g, ''))
// cele 89 de străine = cele 80 din 20270129a + v_proprii din revenirea 20270130a (surse independente de 20270131a)
const STRAINE = [...numeDin(listaIn(MIG_S6, 'v_straine')[0]), ...numeDin(listaIn(REV_S6C, 'v_proprii')[0])]
const STRAINE_SQL = `ARRAY[${STRAINE.map(n => `'${n}'`).join(', ')}]`
const intre = (t, a, b) => { const i = t.indexOf(a), j = t.indexOf(b, i + a.length); return i < 0 || j < 0 ? null : t.slice(i + a.length, j) }
const DET_S6C = intre(REV_S6C, '-- >>> DETALII 20270130a (generate de scripts/pglite/test_ctc_subtraversari_tcf_planse_local.mjs --scrie-detalii; corp_md5 = textul migrării)\n', '\n      -- <<< DETALII 20270130a')
// corpul unei funcții (textul dintre delimitatorii $...$ de după antet) — md5-ul lui = md5(prosrc)
const corp = (t, antet) => { const i = t.indexOf(antet); if (i < 0) throw new Error('antet lipsă: ' + antet); const m = /AS (\$[A-Za-z_]*\$)/.exec(t.slice(i)); const a = i + m.index + m[0].length; return t.slice(a, t.indexOf(m[1], a)) }
const ultimul = (t, antet) => { const i = t.lastIndexOf(antet); return corp(t.slice(i), antet) }

let esec = 0, nrOk = 0
const ok = (cond, msg) => { if (cond) { nrOk++; console.log('  OK  ' + msg) } else { esec++; console.log('  NU  ' + msg) } }
const aplica = (text, lista) => {
  let t = text
  for (const [din, in_] of lista) {
    const n = t.split(din).length - 1
    if (n !== 1) throw new Error(`mutantul găsește textul de ${n} ori (cerut 1): ` + din.slice(0, 100))
    t = t.split(din).join(in_)
  }
  return t
}
const FARA_POST = t => { const a = t.indexOf('DO $post$'), b = t.indexOf('END $post$;') + 'END $post$;'.length; return t.slice(0, a) + "DO $post$ BEGIN RAISE NOTICE 'postconditii scoase (mutant)'; END $post$;" + t.slice(b) }
// ÎNCADRAREA (review r10 P1, pe clasă): cele 6 RPC-uri de scriere fn_ctc_pvla_* [funcția, variabila cărții, nivelul dreptului, mesajul generic]
const INCADRATE = [
  ['fn_ctc_pvla_text_propune', 'p_carte', 'true', 'ctc: textele PVLA cer dreptul de scriere în modulul CTC'],
  ['fn_ctc_pvla_text_decide', 'v_carte', 'false', 'ctc: decizia pe text cere acces la modulul CTC și la proiect'],
  ['fn_ctc_pvla_reguli_noua', 'p_carte', 'true', 'ctc: regulile PVLA cer dreptul de scriere în modulul CTC'],
  ['fn_ctc_pvla_pccvi_leaga', 'p_carte', 'true', 'ctc: legăturile PVLA – PCCVI cer dreptul de scriere în modulul CTC'],
  ['fn_ctc_pvla_pccvi_retrage', 'v_carte', 'true', 'ctc: legăturile PVLA – PCCVI cer dreptul de scriere în modulul CTC'],
  ['fn_ctc_pvla_pccvi_preia_model', 'p_carte', 'true', 'ctc: PCCVI-ul cărții cere dreptul de scriere în modulul CTC'],
]
// al 7-lea RPC cu cheie: corpul lui de aici e premisa VERBATIM a 20270201a, care îi pune aceeași încadrare (scripts/pglite/genereaza_20270201a.cjs)
const INCADRATA_IN_20270201A = 'fn_ctc_pccvi_coloane_salveaza'
const ACCES_EXPR = c => `coalesce(public.fn_executie_proiect_permis((SELECT c.proiect_id FROM public.ctc_carti c WHERE c.id = ${c}), false), false)`
const DREPT_EXPR = (c, n) => `coalesce(public.fn_ctc_carte_drept(${c}, ${n}), false)`
const REFUZ_LINII = (ind, c, n, msg) => [`${ind}IF NOT ${DREPT_EXPR(c, n)}`, `${ind}   OR NOT ${ACCES_EXPR(c)} THEN`, `${ind}  RAISE EXCEPTION '${msg}' USING ERRCODE = '42501';`, `${ind}END IF;`]
const HANDLER_LINII = (fn, c, n, msg) => ['  EXCEPTION WHEN OTHERS THEN', ...REFUZ_LINII('    ', c, n, msg), '    RAISE;', '  END;', `  -- <<< ÎNCADRARE ${fn}`]
// aceeași regulă ca generatoarele 20270130b / 20270201a: o instrucțiune care poate aștepta, scrie sau revendica o cheie
const POATE_ASTEPTA = /\bFOR (UPDATE|SHARE|KEY SHARE|NO KEY UPDATE)\b|^\s*(LOCK|INSERT|UPDATE|DELETE)\b|_intentie\(|pg_advisory/

// ── uneltele runnerului (aceleași funcții ca livrare_migrare.sh) ──
const gen = (...a) => execFileSync('bash', [join(ROOT, 'scripts/livrare_amprenta_gen.sh'), ...a], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
const validator = (fisier, ...opt) => {
  try {
    const o = execFileSync('bash', ['-c', 'exec python3 "$@"', '_', join(ROOT, 'scripts/livrare_validator.py'), fisier, 'reg_0123456789abcdef', ...opt],
      { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
    return { ok: true, out: o.trim() }
  } catch (e) { return { ok: false, out: String(e.stderr || e.message).trim() } }
}
const ziRelatii = fisier => {
  try {
    const o = execFileSync('bash', ['-c', '. "$1"; ag_zi_relatii "$2" -', '_', join(ROOT, 'scripts/livrare_amprenta.sh'), fisier], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
    return { ok: true, out: o.trim() }
  } catch (e) { return { ok: false, out: String(e.stderr || e.message).trim() } }
}
const PLAFON_STANDARD = Number(execFileSync('bash', ['-c', '. "$1"; printf %s "$AG_PLAFON_MS"', '_', join(ROOT, 'scripts/livrare_amprenta.sh')], { encoding: 'utf8' }))
const PLAFON_LIVRARE = Number(execFileSync('bash', ['-c', '. "$1"; printf %s "$AG_PLAFON_EXTINS_MS"', '_', join(ROOT, 'scripts/livrare_amprenta.sh')], { encoding: 'utf8' }))
const PLAFON_REVENIRE = 2000
const garda = (nume, plafon, final) => execFileSync('bash', ['-c', '. "$1"; lm_fin "$2" "$3" "$4" lock', '_', join(ROOT, 'scripts/livrare_mesaj.sh'), nume, String(plafon), final], { encoding: 'utf8' })

const U = {
  OWNER: '00000000-0000-4000-8000-0000000009b1', VIEWER: '00000000-0000-4000-8000-0000000009b2', EDITOR: '00000000-0000-4000-8000-0000000009b3',
  RESTRANS: '00000000-0000-4000-8000-0000000009b4', NIMIC: '00000000-0000-4000-8000-0000000009b5', CTCU: '00000000-0000-4000-8000-0000000009b6',
  RTEU: '00000000-0000-4000-8000-0000000009b7',
}
// aceleași date ca proba 20270130a + CTCU (angajatul 2, responsabil CTC în rubrică) și RTEU (angajatul 6, RTE pe proiectul A); EDITOR = angajatul 1 = MP-ul lui A
const DATE = `
INSERT INTO auth.users (id) VALUES ('${U.OWNER}'), ('${U.VIEWER}'), ('${U.EDITOR}'), ('${U.RESTRANS}'), ('${U.NIMIC}'), ('${U.CTCU}'), ('${U.RTEU}');
INSERT INTO public.employees (name) VALUES ('MP UNU'), ('MP DOI'), ('SUDOR UNU'), ('SUDOR DOI'), ('SUDOR TREI'), ('RTE UNU');
INSERT INTO public.profiles (id, name, role, is_owner, can_access_ctc, employee_id) VALUES ('${U.OWNER}', 'OWNER', 'teren', true, false, NULL),
  ('${U.VIEWER}', 'VIEWER', 'teren', false, true, NULL), ('${U.EDITOR}', 'EDITOR', 'teren', false, true, 1), ('${U.RESTRANS}', 'RESTRANS', 'teren', false, true, NULL),
  ('${U.NIMIC}', 'NIMIC', 'teren', false, false, NULL), ('${U.CTCU}', 'CTCU', 'teren', false, true, 2), ('${U.RTEU}', 'RTEU', 'teren', false, true, 6);
INSERT INTO public.user_module_access (profile_id, module, access_level) VALUES ('${U.VIEWER}', 'ctc', 'viewer'), ('${U.EDITOR}', 'ctc', 'editor'),
  ('${U.RESTRANS}', 'ctc', 'editor'), ('${U.NIMIC}', 'executie', 'admin'), ('${U.CTCU}', 'ctc', 'editor'), ('${U.RTEU}', 'ctc', 'viewer');
INSERT INTO public.executie_proiecte (cod_intern, nume, beneficiar, mp_employee_id) VALUES ('PA', 'Proiect A', 'Transgaz', 1), ('PB', 'Proiect B', 'Transgaz', 2);
INSERT INTO public.executie_tronsoane (proiect_id, cod, km_start_m, km_end_m) VALUES (1, 'T1', 0, 12500), (2, 'T9', 0, 1000);
INSERT INTO public.executie_acces_proiect (profile_id, proiect_id, nivel) VALUES ('${U.RESTRANS}', 2, 'editor');
INSERT INTO public.ctc_carti (proiect_id, denumire_obiectiv) VALUES (1, 'Cartea A'), (2, 'Cartea B');
INSERT INTO public.hr_autorizatii_tipuri (cod, denumire, categorie) VALUES ('SUDOR', 'Sudor', 'sudura'), ('RTE', 'RTE', 'profesional');
INSERT INTO public.hr_personal_extern (nume, firma) VALUES ('EXTERN UNU', 'FIRMA X');
INSERT INTO public.izo_suduri (proiect_id, tronson_id, nr, tip_sudura, stare, poanson, sursa) VALUES (1, 1, 1, 'linie', 'aprobata', 'AB1/CD2', 'dosar'),
  (2, 2, 1, 'linie', 'aprobata', 'AB1', 'dosar');
INSERT INTO public.hr_decizii (origine, tip_cod, eticheta_functie, nivel, employee_id, proiect_id, an, numar, data_efect, stare, creat_de)
  VALUES ('import', 'RTE', 'RTE', 'proiect', 6, 1, 2026, 1, DATE '2026-01-01', 'emisa', '${U.OWNER}');
INSERT INTO public.ctc_responsabili (employee_id, de_la, motiv, creat_de) VALUES (2, DATE '2025-01-01', 'proba', '${U.OWNER}');`
// _hr_azi cu corpul 20261018a VERBATIM (scheletul S0a ține current_date): amprenta cerută de $pre$ e cea din producție
const HR_AZI = `CREATE OR REPLACE FUNCTION public._hr_azi() RETURNS date LANGUAGE sql STABLE SET search_path = public, pg_temp AS $f$${corp(MIG_HR, 'CREATE FUNCTION public._hr_azi()')}$f$;`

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
const cuJwt = (cont, sql) => `SELECT set_config('request.jwt.claim.sub', '${U[cont]}', false); ${sql}; SELECT set_config('request.jwt.claim.sub', '', false);`
const SETARI = `'{"plansa_pvla": "plansa_unitatii", "forma_tabel_sudura": "grupat_pe_echipe", "locul_probelor": "intercalate", "cuplari_dupa_proba_finala": "da", "inchidere_dupa_proba_finala": "da",
  "locul_etalonarilor": "langa_proba", "isc_pe_fd": "dupa_program_avizat", "informare_autoritati": "ceruta", "pachet_proba": "cerut", "pachet_lansare": "cerut",
  "numerotare": {"pvrc": "serie_comuna_proiect_volum", "pvla": "serie_comuna_proiect_volum", "pv_proba": "serie_comuna_proiect_volum", "fd_proba": "registrul_constructorului",
                 "pvv": "fara_numar", "tabel_sudura": "numerotare_proprie", "buletin_vt": "numerotare_proprie", "decizie": "dezactivat"}, "volume": ["conducta"]}'::jsonb`
const CONFIG = carte => cuJwt('EDITOR', `SELECT public.fn_ctc_config_noua(${carte}, (SELECT v.id FROM public.ctc_profil_versiuni v JOIN public.ctc_profiluri p ON p.id = v.profil_id WHERE p.cod = 'transgaz' AND v.versiune = 1), ${SETARI}, 'x')`)
// datele PCCVI de dinainte (prin RPC-urile S0a): cartea A cu 2 rânduri confirmate; cartea B cu un rând extras (neconfirmat)
const DATE_PCCVI = CONFIG(1) + CONFIG(2)
  + cuJwt('EDITOR', `SELECT public.fn_ctc_pccvi_rand_salveaza(1, '4.4', 'lucrare_ascunsa', 'Modul de realizare a santului', false, NULL, 'confirmat')`)
  + cuJwt('EDITOR', `SELECT public.fn_ctc_pccvi_rand_salveaza(1, '4.15', 'lucrare_ascunsa', 'Lansarea | conductei', false, 'PVLA', 'confirmat')`)
  + cuJwt('EDITOR', `SELECT public.fn_ctc_pccvi_confirma(1, 'proba')`)
  + cuJwt('EDITOR', `SELECT public.fn_ctc_pccvi_rand_salveaza(2, '5', 'proba_presiune', 'Proba', true, NULL, 'extras')`)
// baza = producția de diseară: S0a + S0b (5000) + S9a (15000) + S9a+ (5000) + S6 (15000) + S6+ (15000) + 20270130b (15000) aplicate prin runner; opțional datele PCCVI
async function bazaNoua({ s6c = true, acc = true, date = false } = {}) {
  const db = await PGlite.create()
  await db.exec(SCHELET_S0A); await db.exec(SCHELET_S0B); await db.exec(SCHELET_S9A); await db.exec(HR_AZI); await db.exec(DATE)
  const lant = [[NUME_S0A, MIG_S0A, PLAFON_STANDARD], [NUME_S0B, MIG_S0B, PLAFON_STANDARD], [NUME_S9A, MIG_S9A, PLAFON_LIVRARE], [NUME_S9AP, MIG_S9AP, PLAFON_STANDARD],
    [NUME_S6, MIG_S6, PLAFON_LIVRARE], ...(s6c ? [[NUME_S6C, MIG_S6C, PLAFON_LIVRARE]] : []), ...(s6c && acc ? [[NUME_ACC, MIG_ACC, PLAFON_LIVRARE]] : [])]
  for (const [n, t, p] of lant) {
    const a = await livreaza(db, t, { nume: n, plafon: p })
    if (!a.ok) throw new Error(`${n} nu se aplică pe schelet: ` + a.eroare)
  }
  if (date) await db.exec(DATE_PCCVI)
  return db
}

const TABELE = ['ctc_pvla_faze', 'ctc_pvla_lanturi', 'ctc_pvla_reguli_implicite', 'ctc_pccvi_model', 'ctc_pvla_intentii', 'ctc_pvla_texte', 'ctc_pvla_reguli', 'ctc_pvla_pccvi', 'ctc_pccvi_coloane']
const stare = async db => (await db.query(`SELECT
    (SELECT string_agg(relname::text, ',' ORDER BY relname::text) FROM pg_class WHERE relnamespace = 'public'::regnamespace AND relname ~ '^(ctc_pvla|ctc_pccvi_coloane|ctc_pccvi_model)') AS relatii,
    (SELECT string_agg(p.oid::regprocedure::text || '=' || md5(p.prosrc) || ':' || coalesce(p.proacl::text, '-') || ':' || coalesce(obj_description(p.oid, 'pg_proc'), '-'), ',' ORDER BY p.oid::regprocedure::text) FROM pg_proc p
       WHERE p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'fn\\_ctc\\_%') AS functii,
    (SELECT count(*)::int FROM pg_proc WHERE pronamespace = 'public'::regnamespace AND proname LIKE 'fn\\_ctc\\_%' AND proname <> ALL (${STRAINE_SQL})) AS noi,
    (SELECT string_agg(tgname::text || ':' || tgenabled::text || ':' || tgrelid::regclass::text, ',' ORDER BY tgname::text) FROM pg_trigger WHERE NOT tgisinternal AND tgrelid::regclass::text ~ '^(ctc_|public\\.ctc_)') AS triggere,
    (SELECT string_agg(polname::text || ':' || pg_get_expr(polqual, polrelid), ',' ORDER BY polname::text) FROM pg_policy WHERE polrelid IN (SELECT oid FROM pg_class WHERE relname LIKE 'ctc\\_%')) AS politici,
    (SELECT string_agg(attrelid::regclass::text || '.' || attname::text || ':' || format_type(atttypid, atttypmod), ',' ORDER BY attrelid::regclass::text, attnum) FROM pg_attribute
       WHERE attrelid IN ('public.ctc_pccvi_randuri'::regclass, 'public.ctc_pccvi_confirmari'::regclass, 'public.ctc_carti'::regclass) AND attnum > 0 AND NOT attisdropped) AS coloane_s0a,
    (SELECT count(*) || ':' || md5(coalesce(string_agg(to_jsonb(x)::text, '|' ORDER BY x.id), '')) FROM public.ctc_pccvi_randuri x) AS pccvi,
    (SELECT count(*) || ':' || md5(coalesce(string_agg(to_jsonb(k)::text, '|' ORDER BY k.carte_id), '')) FROM public.ctc_pccvi_confirmari k) AS confirmari,
    (SELECT string_agg(c.id || '=' || coalesce(public.fn_ctc_pccvi_amprenta(c.id), '-'), ',' ORDER BY c.id) FROM public.ctc_carti c) AS amprente,
    (SELECT count(*)::int FROM public.ctc_carte_configuratii) AS configuratii`)).rows[0]
const eNoua = s => s.noi === 25 && /ctc_pvla_texte/.test(s.relatii || '')
const eVeche = s => s.noi === 0 && !s.relatii

async function ca(db, cont, sql, params = [], { rol = 'authenticated' } = {}) {
  const uid = cont ? U[cont] : null
  await db.exec(`BEGIN; SET LOCAL ROLE ${rol}; ${uid ? `SELECT set_config('request.jwt.claim.sub', '${uid}', true);` : ''}`)
  try { const r = await db.query(sql, params); await db.exec('COMMIT'); return { rows: r.rows } }
  catch (e) { await db.exec('ROLLBACK'); return { code: e.code, message: e.message } }
}
const BLOCURI_DRY = ['t_drept OK', 't_catalog OK', 't_reguli OK', 't_texte OK', 't_pccvi OK', 't_citire OK', 't_reincercare OK', 't_in_timpul OK', 'TOTUL OK']
const NUMARA = `SELECT (SELECT count(*) FROM public.profiles)::int AS p, (SELECT count(*) FROM public.ctc_carti)::int AS c, (SELECT count(*) FROM public.executie_proiecte)::int AS ep,
  (SELECT count(*) FROM public.employees)::int AS e, (SELECT count(*) FROM public.hr_decizii)::int AS hr, (SELECT count(*) FROM public.ctc_responsabili)::int AS r,
  (SELECT count(*) FROM public.ctc_carte_configuratii)::int AS k, (SELECT count(*) FROM public.ctc_pccvi_randuri)::int AS pr,
  (SELECT coalesce(sum(n), 0)::int FROM (${TABELE.map(t => `SELECT count(*) AS n FROM public.${t}`).join(' UNION ALL ')}) x) AS s4`
async function dry(db, text = DRY) {
  const note = []
  const inainte = await db.query(NUMARA)
  let eroare = null
  try { await db.exec(text, { onNotice: n => note.push(n.message) }) } catch (e) { eroare = e.message; try { await db.exec('ROLLBACK') } catch { /* închisă */ } }
  const dupa = await db.query(NUMARA)
  const lipsa = BLOCURI_DRY.filter(t => !note.some(n => n.startsWith('DRY 20270131a ' + t)))
  return { ok: !eroare && lipsa.length === 0 && JSON.stringify(inainte.rows[0]) === JSON.stringify(dupa.rows[0]), eroare, lipsa, note }
}

// ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
console.log('0. validatorul runnerului, fișierele, detectorul porților, LOCK-ul static (setul relațiilor de zi)')
{
  const vm = validator(join(ROOT, F_MIG), '--plafon-tranzactie-ms', String(PLAFON_LIVRARE), '--plafon-extins')
  ok(PLAFON_LIVRARE === 15000 && PLAFON_STANDARD === 5000 && vm.ok && /^OK \d+ /.test(vm.out), `migrarea trece validatorul cu ${PLAFON_LIVRARE} + --plafon-extins: ${vm.out}`)
  const vx = validator(join(ROOT, F_MIG), '--plafon-tranzactie-ms', String(PLAFON_LIVRARE))
  ok(!vx.ok && /PLAFON_EXTINS_DIFERIT/.test(vx.out), 'migrarea fără --plafon-extins = refuz PLAFON_EXTINS_DIFERIT: ' + vx.out.split('\n')[0].slice(0, 120))
  const vs = validator(join(ROOT, F_MIG), '--plafon-tranzactie-ms', String(PLAFON_STANDARD), '--plafon-extins')
  ok(!vs.ok && /PLAFON_DIFERIT/.test(vs.out), 'migrarea cu runnerul la 5000 = refuz PLAFON_DIFERIT: ' + vs.out.split('\n')[0].slice(0, 120))
  const vr = validator(join(ROOT, F_REV), '--plafon-tranzactie-ms', String(PLAFON_REVENIRE))
  ok(vr.ok && /^OK \d+ /.test(vr.out), 'revenirea trece validatorul cu 2000: ' + vr.out)
  const vr2 = validator(join(ROOT, F_REV), '--plafon-tranzactie-ms', String(PLAFON_LIVRARE))
  ok(!vr2.ok && /PLAFON_DIFERIT/.test(vr2.out), 'revenirea cu runnerul la 15000 = refuz: ' + vr2.out.split('\n')[0].slice(0, 120))
  for (const f of [F_MIG, F_REV, F_DRY, F_OBIECTE, F_PREVIEW, F_CONC, 'scripts/pglite/test_ctc_pvla_catalog_local.mjs'].filter(f => existsSync(join(ROOT, f)))) {
    const b = readFileSync(join(ROOT, f))
    ok(!b.includes(13) && !(b[0] === 0xef && b[1] === 0xbb) && ![...b].some(x => x < 32 && x !== 10 && !(x === 9 && f.endsWith('.tsv'))), `${f}: LF, fără BOM, fără caractere de control (tab doar în .tsv)`)
  }
  let det
  try { det = { ok: true, out: execFileSync('node', [join(ROOT, 'scripts/izometrie/porti_regula.mjs')], { encoding: 'utf8', cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'] }) } }
  catch (e) { det = { ok: false, out: String(e.stdout || '') + String(e.stderr || e.message) } }
  ok(det.ok, 'detectorul porților Izometrie (CI izometrie-porti-regula) trece pe tot depozitul: ' + det.out.trim().split('\n').slice(-2).join(' | ').slice(0, 200))
  const faraComentarii = t => t.replace(/^\s*--.*$/gm, '')
  ok(/^-- IZO_PORTI: neatins — .{10,}$/m.test(MIG) && /^-- IZO_PORTI: neatins — .{10,}$/m.test(REV) && !/izo_/i.test(faraComentarii(MIG).split("'(fn_)?izo_|[[:<:]]sud_|ctc_subtravers'").join(''))
    && !/izo_/i.test(faraComentarii(REV)), 'migrarea și revenirea: declarația „IZO_PORTI: neatins”, fără niciun nume izo_ în afara comentariilor (și a regex-ului postcondiției)')
  ok(!/gen_random_uuid|uuid_generate/i.test(faraComentarii(MIG)), 'migrarea nu generează UUID-uri (SQL-ul dinamic din funcții îl refuză postcondiția)')
  // lecția din 03.12.2026: LOCK-urile STATICE, pe o linie, în forma acceptată → setul de relații al verificării de ZI se stabilește din text
  const locMig = (MIG.match(/^\s*LOCK TABLE .*$/gm) || [])
  ok(locMig.length === 1 && /^\s*LOCK TABLE public\.ctc_carti, public\.ctc_profil_versiuni, public\.ctc_pccvi_randuri IN SHARE ROW EXCLUSIVE MODE NOWAIT;$/.test(locMig[0])
    && MIG.indexOf('LOCK TABLE public.ctc_carti') < MIG.indexOf("PERFORM set_config('gazpet.s4a_pccvi'") && MIG.indexOf('LOCK TABLE public.ctc_carti') < MIG.indexOf('CREATE TABLE'),
    'migrarea: un singur LOCK TABLE NOWAIT (țintele FK-urilor), ÎNAINTEA citirii datelor și a DDL-ului')
  const zm = ziRelatii(join(ROOT, F_MIG)), zr = ziRelatii(join(ROOT, F_REV))
  ok(zm.ok && zm.out === 'public.ctc_carti\npublic.ctc_pccvi_randuri\npublic.ctc_profil_versiuni', 'runnerul stabilește setul de ZI al migrării din text (ag_zi_relatii): ' + zm.out.replace(/\n/g, ', ').slice(0, 200))
  ok(zr.ok && zr.out.split('\n').length === 12 && zr.out.includes('public.ctc_pvla_texte') && zr.out.includes('public.ctc_pccvi_randuri'),
    'runnerul stabilește setul de ZI al revenirii din text (12 relații): ' + zr.out.replace(/\n/g, ', ').slice(0, 200))
  // martorul lecției: același LOCK scris dinamic = refuzul de zi (M_ZI_LIT)
  const fDin = join(TMP, 'lock_dinamic.sql')
  writeFileSync(fDin, MIG.replace('  LOCK TABLE public.ctc_carti, public.ctc_profil_versiuni, public.ctc_pccvi_randuri IN SHARE ROW EXCLUSIVE MODE NOWAIT;',
    "  EXECUTE 'LOCK TABLE public.ctc_carti IN SHARE ROW EXCLUSIVE MODE NOWAIT';"))
  const zd = ziRelatii(fDin)
  ok(!zd.ok && /SQL dinamic/.test(zd.out), 'martor: LOCK-ul în SQL dinamic = refuz de zi („relația nu se poate stabili din text”): ' + zd.out.split('\n')[0].slice(0, 140))
}

console.log('1. sursele independente: starea 20270130a, străinele, amprentele dependențelor, corpul S0a; detaliile calculate')
{
  const SA = '-- >>> STARE 20270130a (= DETALII din supabase/revenire/20270130a_ctc_subtraversari_tcf_planse_ROLLBACK.sql; verificat de proba PGlite)\n', SB = '\n      -- <<< STARE 20270130a'
  ok(DET_S6C && intre(MIG, SA, SB) === DET_S6C && MIG.split(SA).length === 2, 'blocul „STARE 20270130a” din $pre$ = DETALII din revenirea 20270130a (9 funcții S6), octet cu octet')
  ok(STRAINE.length === 89 && new Set(STRAINE).size === 89 && listaIn(MIG, 'v_straine').length === 2 && listaIn(MIG, 'v_straine').every(x => JSON.stringify(numeDin(x).sort()) === JSON.stringify([...STRAINE].sort())),
    'lista v_straine (89) din $pre$ / $post$ = cele 80 din 20270129a + v_proprii din revenirea 20270130a')
  // amprentele dependențelor: din textele migrărilor / scheletelor VERBATIM + constantele livrate de alte migrări
  const asteptat = {
    fn_ctc_drept: md5(corp(MIG_S0A, 'CREATE FUNCTION public.fn_ctc_drept(')), fn_ctc_carte_drept: md5(corp(MIG_S0A, 'CREATE FUNCTION public.fn_ctc_carte_drept(')),
    fn_ctc_config_optiuni: md5(corp(MIG_S0A, 'CREATE FUNCTION public.fn_ctc_config_optiuni(')), fn_ctc_pccvi_tipuri: md5(corp(MIG_S0A, 'CREATE FUNCTION public.fn_ctc_pccvi_tipuri(')),
    fn_ctc_pccvi_amprenta: md5(corp(MIG_S0A, 'CREATE FUNCTION public.fn_ctc_pccvi_amprenta(')), fn_ctc_pccvi_garda: md5(corp(MIG_S0A, 'CREATE FUNCTION public.fn_ctc_pccvi_garda(')),
    // rândul PCCVI și confirmarea: corpurile 20270130b (accesul la proiectul cărții), nu cele S0a
    fn_ctc_pccvi_rand_salveaza: md5(corp(MIG_ACC, 'CREATE OR REPLACE FUNCTION public.fn_ctc_pccvi_rand_salveaza(')), fn_ctc_pccvi_confirma: md5(corp(MIG_ACC, 'CREATE OR REPLACE FUNCTION public.fn_ctc_pccvi_confirma(')),
    fn_executie_proiect_permis: md5(corp(SCHELET_S0B, 'CREATE FUNCTION public.fn_executie_proiect_permis(')), fn_sud_drept: md5(corp(SCHELET_S0B, 'CREATE OR REPLACE FUNCTION public.fn_sud_drept(')),
    _hr_azi: md5(corp(MIG_HR, 'CREATE FUNCTION public._hr_azi()')), fn_ctc_sudare_optiuni: md5(ultimul(MIG_S9AP, 'CREATE OR REPLACE FUNCTION public.fn_ctc_sudare_optiuni()')),
    fn_ctc_titulari_perioade_interne: md5(corp(MIG_S9A, 'CREATE FUNCTION public.fn_ctc_titulari_perioade_interne(')),
    fn_ctc_titulari_interne: md5(corp(MIG_S9A, 'CREATE FUNCTION public.fn_ctc_titulari_interne(')),
  }
  // constantele livrate de alte migrări (aceeași producție): fn_sud_drept / fn_ctc_config_optiuni din $pre$ 20270123a, _hr_azi din $pre$ 20270121a, S0a din $pre$ 20270130a
  const din = (t, f) => (t.match(new RegExp(`\\('public\\.${f}\\([^']*\\)', '([0-9a-f]{32})'`)) || [])[1]
  const MIG_S2B = citeste('supabase/migrations/20270121a_izometrie_ndt_drept_ctc.sql')
  const detAcc = fn => (intre(MIG_ACC, '      -- >>> DETALII 20270130b', '      -- <<< DETALII 20270130b') || '').split('\n').map(l => (l.match(new RegExp(`^\\s*\\('${fn}\\(.*'corp_md5', '([0-9a-f]{32})'`)) || [])[1]).find(Boolean)
  ok(asteptat.fn_ctc_pccvi_rand_salveaza === detAcc('fn_ctc_pccvi_rand_salveaza') && asteptat.fn_ctc_pccvi_confirma === detAcc('fn_ctc_pccvi_confirma')
    && asteptat.fn_ctc_pccvi_confirma !== md5(corp(MIG_S0A, 'CREATE FUNCTION public.fn_ctc_pccvi_confirma(')),
    'amprentele rândului PCCVI / confirmării = corpurile 20270130b (= DETALII livrate de 20270130b), nu cele S0a')
  ok(asteptat.fn_sud_drept === din(MIG_S0B, 'fn_sud_drept') && asteptat.fn_ctc_config_optiuni === din(MIG_S0B, 'fn_ctc_config_optiuni') && asteptat._hr_azi === din(MIG_S2B, '_hr_azi')
    && asteptat.fn_ctc_drept === din(MIG_S6C, 'fn_ctc_drept') && asteptat.fn_executie_proiect_permis === din(MIG_S6C, 'fn_executie_proiect_permis'),
    'amprentele din texte = constantele livrate de 20270121a / 20270123a / 20270130a (aceeași producție)')
  const A = '  -- >>> AMPRENTE DEPENDINTE (md5 = corpul livrat; generate / verificate de scripts/pglite/test_ctc_pvla_catalog_local.mjs)\n', B = '        -- <<< AMPRENTE DEPENDINTE'
  if (process.argv.includes('--scrie-amprente')) {
    const ia = MIG.indexOf(A), ib = MIG.indexOf(B)
    MIG = MIG.slice(0, ia) + MIG.slice(ia, ib).replace(/\('public\.(\w+)\(([^)]*)\)', '(?:[0-9a-f]{32}|__MD5_\w+__)'/g, (m, f, sig) => asteptat[f] ? `('public.${f}(${sig})', '${asteptat[f]}'` : m) + MIG.slice(ib)
    REV = REV.replace("'__MD5_fn_ctc_pccvi_amprenta__'", `'${asteptat.fn_ctc_pccvi_amprenta}'`)
    writeFileSync(join(ROOT, F_MIG), MIG); writeFileSync(join(ROOT, F_REV), REV); console.log('     (amprentele rescrise)')
  }
  // preview-ul cere aceleași amprente (blocul AMPRENTE PREVIEW) + md5-urile celor 9 funcții S6 = DETALII 20270130a
  let PREV = citeste(F_PREVIEW)
  const PA = '-- >>> AMPRENTE PREVIEW (= AMPRENTE DEPENDINTE din migrare; verificat de proba PGlite)\n', PB = '        -- <<< AMPRENTE PREVIEW'
  if (process.argv.includes('--scrie-amprente')) {
    const ia = PREV.indexOf(PA), ib = PREV.indexOf(PB)
    PREV = PREV.slice(0, ia) + PREV.slice(ia, ib).replace(/\('public\.(\w+)\(([^)]*)\)', '(?:[0-9a-f]{32}|__MD5_\w+__)'/g, (m, f, sig) => asteptat[f] ? `('public.${f}(${sig})', '${asteptat[f]}'` : m) + PREV.slice(ib)
    writeFileSync(join(ROOT, F_PREVIEW), PREV); console.log('     (amprentele preview-ului rescrise)')
  }
  const ampPrev = Object.fromEntries([...(intre(PREV, PA, PB) || '').matchAll(/\('public\.(\w+)\([^)]*\)', '([0-9a-f]{32})'/g)].map(m => [m[1], m[2]]))
  const md5S6c = Object.fromEntries([...DET_S6C.matchAll(/\('(fn_\w+)\([^']*\)', '\w+', jsonb_build_object\([^\n]*'corp_md5', '([0-9a-f]{32})'\)\)/g)].map(m => [m[1], m[2]]))
  const s6Prev = Object.fromEntries([...PREV.matchAll(/\('public\.(fn_ctc_subtravers\w+)\([^)]*\)', '([0-9a-f]{32})'\)/g)].map(m => [m[1], m[2]]))
  ok(Object.keys(ampPrev).length === Object.keys(asteptat).length && Object.entries(asteptat).every(([f, m]) => ampPrev[f] === m) && !/__MD5_/.test(PREV)
    && Object.keys(md5S6c).length === 9 && Object.keys(s6Prev).length === 9 && Object.entries(md5S6c).every(([f, m]) => s6Prev[f] === m),
    `preview-ul cere aceleași ${Object.keys(ampPrev).length} amprente ca $pre$ + md5-urile celor 9 funcții S6 din DETALII 20270130a`)
  const bloc = intre(MIG, A, B) || ''
  const ampPre = Object.fromEntries([...bloc.matchAll(/\('public\.(\w+)\([^)]*\)', '([0-9a-f]{32})'/g)].map(m => [m[1], m[2]]))
  ok(Object.keys(ampPre).length === Object.keys(asteptat).length && Object.entries(asteptat).every(([f, m]) => ampPre[f] === m) && !/__MD5_/.test(MIG),
    `$pre$ cere EXACT corpurile din textele independente (${Object.keys(ampPre).length} / ${Object.keys(asteptat).length} amprente)`)
  // revenirea repune corpul S0a VERBATIM + comentariul S0a
  ok(corp(REV, 'CREATE OR REPLACE FUNCTION public.fn_ctc_pccvi_amprenta(') === corp(MIG_S0A, 'CREATE FUNCTION public.fn_ctc_pccvi_amprenta(') && REV.includes(`'${asteptat.fn_ctc_pccvi_amprenta}'`)
    && (REV.match(/COMMENT ON FUNCTION public\.fn_ctc_pccvi_amprenta\(bigint\) IS '[^\n]*';/) || [''])[0] === (MIG_S0A.match(/COMMENT ON FUNCTION public\.fn_ctc_pccvi_amprenta\(bigint\) IS '[^\n]*';/) || ['x'])[0],
    'revenirea repune corpul și comentariul S0a ale amprentei VERBATIM (postcondiția cere md5-ul S0a)')
  // detaliile funcțiilor după aplicare (revenirea le cere câmp cu câmp)
  const db = await bazaNoua()
  const s0 = await stare(db)
  // scheletele nu au autorizațiile (20261222b / 20270111a); cele 9 S6 + S0a / S0b / S9a sunt toate acolo
  const S6NUME = numeDin(listaIn(REV_S6C, 'v_proprii')[0])
  const lipsaStr = S6NUME.filter(n => !(s0.functii || '').split(',').some(x => x.startsWith(`${n}(`) || x.startsWith(`public.${n}(`)))
  ok(s0.noi === 0 && lipsaStr.length === 0, `în bază (lanțul până la 20270130a): nicio fn_ctc_ în afara celor 89 de străine, cele 9 S6 prezente (noi ${s0.noi}; lipsă ${lipsaStr.join(', ')})`)
  const ap = await livreaza(db, MIG)
  ok(ap.ok, 'aplicarea pe baza goală' + (ap.ok ? '' : ': ' + ap.eroare))
  const det = (await db.query(`SELECT p.oid::regprocedure::text AS fn, p.proname AS nume, jsonb_build_object(
      'tip', p.prokind::text, 'limbaj', l.lanname::text, 'definer', p.prosecdef::text, 'volatil', p.provolatile::text, 'strict', p.proisstrict::text, 'leakproof', p.proleakproof::text,
      'proprietar', pg_get_userbyid(p.proowner)::text, 'config', coalesce(array_to_string(p.proconfig, '; '), '(mostenit)'), 'intoarce', coalesce(pg_get_function_result(p.oid), '-'),
      'acl', coalesce((SELECT string_agg(a.d, ', ' ORDER BY a.d COLLATE "C") FROM (SELECT CASE e.grantee WHEN 0 THEN 'PUBLIC' ELSE pg_get_userbyid(e.grantee) END || ':' || e.privilege_type
                 || CASE WHEN e.is_grantable THEN '*' ELSE '' END AS d FROM aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) e) a), '(niciun drept)'),
      'corp_md5', md5(replace(p.prosrc, chr(13), ''))) AS d
    FROM pg_proc p JOIN pg_language l ON l.oid = p.prolang WHERE p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'fn\\_ctc\\_%' AND p.proname <> ALL (${STRAINE_SQL})
    ORDER BY p.proname`)).rows
  ok(det.length === 25, `25 de funcții noi după aplicare (${det.length})`)
  const noiRev = numeDin(listaIn(REV, 'v_noi')[0] || '').sort(), noiMig = numeDin(listaIn(MIG, 'v_noi')[0] || '').sort()
  ok(JSON.stringify(noiRev) === JSON.stringify(det.map(r => r.nume).sort()) && JSON.stringify(noiMig) === JSON.stringify(noiRev), `v_noi (migrare $post$ + revenire) = EXACT cele 25 de funcții noi`)
  const linie = r => `      ('${r.fn}', '${r.nume}', jsonb_build_object(${['tip', 'limbaj', 'definer', 'volatil', 'strict', 'leakproof', 'proprietar', 'config', 'intoarce', 'acl', 'corp_md5'].map(k => `'${k}', '${r.d[k].replace(/'/g, "''")}'`).join(', ')}))`
  const amp = (await db.query(`SELECT p.oid::regprocedure::text AS fn, p.proname AS nume, jsonb_build_object(
      'tip', p.prokind::text, 'limbaj', l.lanname::text, 'definer', p.prosecdef::text, 'volatil', p.provolatile::text, 'strict', p.proisstrict::text, 'leakproof', p.proleakproof::text,
      'proprietar', pg_get_userbyid(p.proowner)::text, 'config', coalesce(array_to_string(p.proconfig, '; '), '(mostenit)'), 'intoarce', coalesce(pg_get_function_result(p.oid), '-'),
      'acl', coalesce((SELECT string_agg(a.d, ', ' ORDER BY a.d COLLATE "C") FROM (SELECT CASE e.grantee WHEN 0 THEN 'PUBLIC' ELSE pg_get_userbyid(e.grantee) END || ':' || e.privilege_type
                 || CASE WHEN e.is_grantable THEN '*' ELSE '' END AS d FROM aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) e) a), '(niciun drept)'),
      'corp_md5', md5(replace(p.prosrc, chr(13), ''))) AS d
    FROM pg_proc p JOIN pg_language l ON l.oid = p.prolang WHERE p.oid = 'public.fn_ctc_pccvi_amprenta(bigint)'::regprocedure`)).rows
  const asteptatDet = [...det, ...amp].sort((a, b) => a.nume < b.nume ? -1 : 1).map(linie).join(',\n')
  const DA = '      -- >>> DETALII 20270131a (generate de scripts/pglite/test_ctc_pvla_catalog_local.mjs --scrie-detalii; corp_md5 = textul migrării)\n', DB = '\n      -- <<< DETALII 20270131a'
  if (process.argv.includes('--scrie-detalii')) {
    const ia = REV.indexOf(DA) + DA.length, ib = REV.indexOf(DB)
    REV = REV.slice(0, ia) + asteptatDet + REV.slice(ib)
    writeFileSync(join(ROOT, F_REV), REV); console.log('     (detaliile rescrise în ' + F_REV + ')')
  }
  ok(intre(REV, DA, DB) === asteptatDet, 'blocul DETALII 20270131a din revenire = detaliul calculat al celor 25 de funcții + amprenta (26)')
  // corpurile din bază = textul migrării (md5 pe textul dintre delimitatori)
  const corpuriMig = Object.fromEntries([...MIG.matchAll(/^CREATE (?:OR REPLACE )?FUNCTION public\.(fn_ctc_\w+)\(/gm)].map(m => [m[1], md5(corp(MIG.slice(m.index), m[0]))]))
  ok(Object.keys(corpuriMig).length === 26 && [...det, ...amp].every(r => corpuriMig[r.nume] === r.d.corp_md5), 'corpurile din bază = textul migrării (26 de funcții, inclusiv amprenta înlocuită)')
  // ── ÎNCADRAREA, pe CLASĂ (review r10 P1): fiecare funcție a migrării e clasificată din TEXT ──
  //    „RPC care poate aștepta / scrie” = nu e trigger, are EXECUTE pentru authenticated și corpul (fără comentarii) are o instrucțiune POATE_ASTEPTA
  const faraCom = l => l.replace(/--.*$/, '')
  const functii = [...MIG.matchAll(/^CREATE (?:OR REPLACE )?FUNCTION public\.(fn_ctc_\w+)\(/gm)].map(m => {
    const antet = MIG.slice(m.index, MIG.indexOf(' AS $f$', m.index)), L = corp(MIG.slice(m.index), m[0]).split('\n')
    return { fn: m[1], L, trigger: /RETURNS trigger/.test(antet), client: new RegExp(`^GRANT EXECUTE ON FUNCTION public\\.${m[1]}\\([^)]*\\) TO authenticated;$`, 'm').test(MIG),
      asteapta: L.some(l => POATE_ASTEPTA.test(faraCom(l))), handler: L.some(l => l.startsWith('  -- <<< ÎNCADRARE ')) }
  })
  const deIncadrat = functii.filter(f => !f.trigger && f.client && f.asteapta).map(f => f.fn).sort()
  ok(functii.length === 26 && JSON.stringify(deIncadrat) === JSON.stringify([...INCADRATE.map(x => x[0]), INCADRATA_IN_20270201A].sort())
    && JSON.stringify(functii.filter(f => f.handler).map(f => f.fn).sort()) === JSON.stringify(INCADRATE.map(x => x[0]).sort()),
    `clasa: RPC-urile clientului care pot aștepta / scrie = cele 6 încadrate aici + ${INCADRATA_IN_20270201A} (încadrată în 20270201a); nicio altă funcție nu are încadrare (${deIncadrat.length} din ${functii.length})`)
  console.log('     ' + functii.map(f => `${f.fn}: ${INCADRATE.some(x => x[0] === f.fn) ? 'ÎNCADRATĂ' : f.fn === INCADRATA_IN_20270201A ? 'în 20270201a' : f.trigger ? 'trigger' : !f.client ? 'internă' : 'fără așteptare / scriere'}`).join('; '))
  for (const [fn, carte, nivel, msg] of INCADRATE) {
    const L = functii.find(f => f.fn === fn).L
    const i0 = L.indexOf(`  IF NOT ${ACCES_EXPR(carte)} THEN`), b = L.indexOf('  BEGIN'), e = L.indexOf('  EXCEPTION WHEN OTHERS THEN')
    const coada = [...REFUZ_LINII('  ', carte, nivel, msg), L[e - 3], L[e - 2], L[e - 1], ...HANDLER_LINII(fn, carte, nivel, msg), 'END ']
    ok(i0 > 0 && L.lastIndexOf(`  IF NOT ${ACCES_EXPR(carte)} THEN`) === i0 && L[i0 + 1] === `    RAISE EXCEPTION '${msg}' USING ERRCODE = '42501';` && L[i0 + 2] === '  END IF;'
      && L[i0 + 3].startsWith(`  -- >>> ÎNCADRARE ${fn} `) && b === i0 + 5 && L.filter(l => l.trim() === 'BEGIN').length === 2 && L.filter(l => /^\s*EXCEPTION\b/.test(l)).length === 1
      && !L.slice(0, b).some(l => POATE_ASTEPTA.test(faraCom(l))) && L.slice(b, e).some(l => /_intentie\(/.test(faraCom(l)))
      && !L.slice(b).some(l => new RegExp(`^\\s*${carte}\\s*:=|\\bINTO\\s+${carte}\\b`).test(faraCom(l)))
      && /^  RETURN v_\w+;$/.test(L[e - 3]) && L[e - 2].startsWith(`  -- ÎNCADRARE ${fn}, handlerul`) && L[e - 1].startsWith('  --')
      && JSON.stringify(L.slice(e - 7)) === JSON.stringify(coada) && L[e - 9].startsWith(`  -- FINAL ${fn}:`),
      `${fn}: încadrarea începe imediat după verificarea de la început (nimic care așteaptă / scrie / revendică înainte), FINAL înaintea rezultatului, handlerul = aceeași expresie + mesajul generic`)
  }
  await db.close()
}

console.log('2. aplicarea pe o bază cu PCCVI confirmat; dry-run-ul de pe clonă + verificări proprii')
{
  const db = await bazaNoua({ date: true })
  const s0 = await stare(db)
  const vedereInainte = (await ca(db, 'EDITOR', 'SELECT carte_id, pccvi_stare FROM public.v_ctc_carte_schelet ORDER BY carte_id')).rows
  ok(JSON.stringify(vedereInainte) === '[{"carte_id":1,"pccvi_stare":"confirmat"},{"carte_id":2,"pccvi_stare":"neconfirmat"}]', 'înainte: cartea A confirmată, cartea B neconfirmată')
  const a = await livreaza(db, MIG)
  ok(a.ok && a.note.some(n => /^AMPRENTA_GLOBALA_CITITA inainte: [0-9a-f]{32}/.test(n)) && a.note.some(n => /^20270131a: 2 carti, 3 randuri PCCVI, 1 confirmari \(neatinse\)/.test(n)),
    'migrarea se aplică pe date (pasul „înainte” real; datele numărate sub lock)' + (a.ok ? '' : ': ' + a.eroare))
  const s1 = await stare(db)
  ok(eNoua(s1) && s1.pccvi === s0.pccvi && s1.confirmari === s0.confirmari && s1.amprente === s0.amprente && s1.coloane_s0a === s0.coloane_s0a && s1.configuratii === s0.configuratii,
    'rândurile PCCVI, confirmările, AMPRENTELE pe fiecare carte, coloanele S0a și configurațiile: neschimbate')
  const vedereDupa = (await ca(db, 'EDITOR', 'SELECT carte_id, pccvi_stare FROM public.v_ctc_carte_schelet ORDER BY carte_id')).rows
  ok(JSON.stringify(vedereDupa) === JSON.stringify(vedereInainte), 'după: cartea A rămâne „confirmat” (amprenta compatibilă), B „neconfirmat”')
  const d = await dry(db)
  d.lipsa.forEach(x => console.log('     lipsă: ' + x)); if (d.eroare) console.log('     ' + d.eroare)
  ok(d.ok, `dry-run: ${BLOCURI_DRY.length} blocuri OK, ROLLBACK, nimic rămas (pe o bază cu PCCVI confirmat)`)
  // anon: fără SELECT / EXECUTE
  const an = await ca(db, null, 'SELECT count(*) FROM public.ctc_pvla_faze', [], { rol: 'anon' })
  const an2 = await ca(db, null, `SELECT public.fn_ctc_pvla_optiuni()`, [], { rol: 'anon' })
  const an3 = await ca(db, null, `SELECT public.fn_ctc_pvla_reguli_noua(gen_random_uuid(), 1, NULL, '{}'::jsonb, 'x')`, [], { rol: 'anon' })
  ok(an.code === '42501' && an2.code === '42501' && an3.code === '42501', `anon: fără SELECT / EXECUTE (${an.code} / ${an2.code} / ${an3.code})`)
  // fluxul D12 cap-coadă pe cartea A: CTCU propune, RTEU confirmă, EDITOR (= MP-ul lui A) aprobă
  const P = (cont, sql) => ca(db, cont, sql)
  const t1 = await P('CTCU', `SELECT id, stare, campuri FROM public.fn_ctc_pvla_text_propune(gen_random_uuid(), 1, 'fir_curent', 'LANSARE', 'conducta', 'lansare Dn{dn}, L = {L_m} m – TRONSON {tronson}', 'Lansarea s-a realizat.', 'astuparea șanțului', 'propunere')`)
  const t2 = await P('RTEU', `SELECT stare FROM public.fn_ctc_pvla_text_decide(gen_random_uuid(), ${t1.rows?.[0]?.id}, 'propus', 'confirma_rte', NULL)`)
  const t3 = await P('EDITOR', `SELECT stare FROM public.fn_ctc_pvla_text_decide(gen_random_uuid(), ${t1.rows?.[0]?.id}, 'aprobat_ctc_rte', 'aproba', NULL)`)
  ok(t1.rows?.[0]?.stare === 'propus' && JSON.stringify(t1.rows[0].campuri) === '["dn","L_m","tronson"]' && t2.rows?.[0]?.stare === 'aprobat_ctc_rte' && t3.rows?.[0]?.stare === 'aprobat',
    `fluxul D12: CTC propune → RTE confirmă → MP aprobă (${JSON.stringify([t1.rows?.[0] || t1.code, t2.rows?.[0] || t2.code, t3.rows?.[0] || t3.code]).slice(0, 160)})`)
  // contul restrâns la B: cartea A = 42501 (același mesaj ca o carte inexistentă); B = scrie
  const r1 = await P('RESTRANS', `SELECT public.fn_ctc_pvla_pccvi_preia_model(gen_random_uuid(), 1)`), r0 = await P('RESTRANS', `SELECT public.fn_ctc_pvla_pccvi_preia_model(gen_random_uuid(), 999)`)
  const r2 = await P('RESTRANS', `SELECT public.fn_ctc_pvla_pccvi_preia_model(gen_random_uuid(), 2) AS r`)
  ok(r1.code === '42501' && r1.message === r0.message && JSON.stringify(r2.rows?.[0]?.r) === '{"inserate":47,"existente":0}',
    `contul restrâns: A = 42501 (= carte inexistentă, fără oracol), B preia modelul (${r1.code} «${r1.message}» / «${r0.message}» / ${JSON.stringify(r2.rows?.[0] || r2.code)})`)
  // B avea rândul „5” extras (neconfirmat): modelul îl adaugă alături (alt identificator), nu-l atinge
  const b5 = (await db.query(`SELECT descriere, stare FROM public.ctc_pccvi_randuri WHERE carte_id = 2 AND identificator = '5'`)).rows
  ok(JSON.stringify(b5) === '[{"descriere":"Proba","stare":"extras"}]', 'rândul PCCVI existent al cărții B rămâne neatins')
  const re = await livreaza(db, MIG)
  ok(!re.ok && /reaplicare/.test(re.eroare), 'reaplicarea = refuz: ' + (re.eroare || 'APLICAT').slice(0, 100))
  await db.close()
}

// rulare scurtă (iterații locale): doar 0–2; verdictul complet cere rularea întreagă
if (process.argv.includes('--pana-la-2')) { console.log(`\nRULARE SCURTĂ (0–2): ${esec} picate, ${nrOk} trecute`); process.exit(esec ? 1 : 0) }
console.log('3. livrarea L15 v2 completă: manifestul (ROLLBACK) = lista revizuită; livrarea aprobată + garda finală; refuzurile runnerului')
const listaObiecte = text => text.split('\n').filter(l => l && !l.startsWith('#')).map(l => l.split('\t').slice(0, 3).join('\t')).sort()
{
  const b = await bazaNoua({ date: true })
  const s0 = await stare(b)
  const g = await livreaza(b, MIG, { manifest: '-', final: 'ROLLBACK' })
  const G = (g.note.map(m => m.match(/^AMPRENTA_GLOBALA_CITITA inainte: ([0-9a-f]{32})/)).find(Boolean) || [])[1]
  const manifest = g.note.filter(m => m.startsWith('L15_DIF ')).map(m => m.slice('L15_DIF '.length)).join('\n') + '\n'
  const total = Number((g.note.map(m => m.match(/^L15_DIF_TOTAL (\d+) /)).find(Boolean) || [])[1])
  const fara18 = listaObiecte(manifest).filter(x => !/_not_null\t/.test(x))
  ok(g.ok && G && total === listaObiecte(manifest).length && JSON.stringify(await stare(b)) === JSON.stringify(s0),
    `generatorul de manifest: GLOBAL ${G}, ${total} diferențe anunțate = rândurile tipărite; ROLLBACK, starea neschimbată` + (g.ok ? '' : ': ' + g.eroare))
  if (process.argv.includes('--scrie-obiecte')) writeFileSync(join(ROOT, F_OBIECTE),
    `# 20270131a: obiectele din manifestul L15 v2 (familie TAB eticheta TAB operatie), fara amprente; PG17 (constrangerile NOT NULL ale PG18 scoase)\n` + fara18.join('\n') + '\n')
  const revizuit = existsSync(join(ROOT, F_OBIECTE)) ? listaObiecte(citeste(F_OBIECTE)) : []
  const lipsa = revizuit.filter(x => !fara18.includes(x)), plus = fara18.filter(x => !revizuit.includes(x))
  ok(!lipsa.length && !plus.length, `manifestul generat (${fara18.length} obiecte) = lista revizuită ${F_OBIECTE}; lipsă [${lipsa.slice(0, 5).join(' | ')}] în plus [${plus.slice(0, 5).join(' | ')}]`)
  // L25: forma așteptată, independent de fișier: 25 de funcții create + amprenta schimbată; nicio relație S0a / S6 schimbată; nimic șters
  const fn = revizuit.filter(x => x.startsWith('functie\t'))
  ok(fn.filter(x => /\tcreat$/.test(x)).length === 25 && fn.filter(x => /\tschimbat$/.test(x)).length === 1 && fn.some(x => /fn_ctc_pccvi_amprenta\(bigint\)\tschimbat$/.test(x))
    && !revizuit.some(x => /\tsters$/.test(x)), `lista revizuită: 25 de funcții create, amprenta PCCVI schimbată, nimic șters (${fn.length} funcții)`)
  // trigger-ele INTERNE ale FK-urilor noi apar pe țintele lor (ctc_carti / ctc_profil_versiuni / ctc_pccvi_randuri), create, cu numele FK-ului unui tabel nou
  const fkIntern = /^trigger\ttrigger public\.(ctc_carti|ctc_profil_versiuni|ctc_pccvi_randuri|ctc_pvla_\w+) intern (ctc_pvla_\w+|ctc_pccvi_coloane\w*|ctc_pccvi_model\w*)_fkey "RI_FKey_noaction_(del|upd)"\(\) \d+\tcreat$/
  const relStraine = revizuit.filter(x => !x.startsWith('functie\t') && !fkIntern.test(x) && !/public\.(ctc_pvla_\w+|ctc_pccvi_coloane\w*|ctc_pccvi_model\w*)\b/.test(x))
  ok(relStraine.length === 0 && !revizuit.some(x => /public\.(ctc_carti|ctc_profil_versiuni|ctc_pccvi_randuri)\b/.test(x) && !fkIntern.test(x)),
    `în afara funcțiilor, doar obiectele noi + trigger-ele interne ale FK-urilor noi pe ținte: ${relStraine.slice(0, 4).join(' | ')}`)
  const fManifest = join(TMP, `${NUME}.l15.tsv`)
  writeFileSync(fManifest, manifest)
  const gr = await livreaza(b, MIG, { aprobat: 'f'.repeat(32), manifest: fManifest, final: garda(NUME, PLAFON_LIVRARE, 'COMMIT') })
  ok(!gr.ok && /AMPRENTA_GLOBALA_INAINTE/.test(gr.eroare) && JSON.stringify(await stare(b)) === JSON.stringify(s0), 'GLOBAL aprobat greșit = refuz AMPRENTA_GLOBALA_INAINTE, nimic schimbat')
  const fIncomplet = join(TMP, 'incomplet', `${NUME}.l15.tsv`)
  mkdirSync(dirname(fIncomplet), { recursive: true })
  writeFileSync(fIncomplet, manifest.split('\n').filter(l => !/fn_ctc_pccvi_amprenta/.test(l)).join('\n'))
  const gi = await livreaza(b, MIG, { aprobat: G, manifest: fIncomplet, final: garda(NUME, PLAFON_LIVRARE, 'COMMIT') })
  ok(!gi.ok && /AMPRENTA_GLOBALA_DUPA/.test(gi.eroare) && JSON.stringify(await stare(b)) === JSON.stringify(s0), 'manifest fără amprenta PCCVI schimbată = refuz AMPRENTA_GLOBALA_DUPA, nimic schimbat')
  const j = await livreaza(b, MIG, { aprobat: G, manifest: fManifest, final: garda(NUME, PLAFON_LIVRARE, 'COMMIT') })
  ok(j.ok && j.note.some(m => /^AMPRENTA_GLOBALA dupa: \d+ diferente = manifestul/.test(m))
    && j.note.some(m => new RegExp(`^PLAFON_TIMP ${NUME}: garda trecuta la \\d+ ms de la BEGIN \\(plafon ${PLAFON_LIVRARE} ms\\)`).test(m))
    && j.note.some(m => new RegExp(`^LOCK_TINUT ${NUME}: `).test(m) && !/nedeclarat/.test(m)),
  `livrarea aprobată: diferența = manifestul; PLAFON_TIMP (${PLAFON_LIVRARE}); LOCK_TINUT declarat` + (j.ok ? '' : ': ' + j.eroare))
  ok(eNoua(await stare(b)), 'după livrarea aprobată: cele 25 de funcții, tabelele S4a')
  const d = await dry(b)
  ok(d.ok, 'dry-run după livrarea prin runner: OK, nimic rămas' + (d.eroare ? ': ' + d.eroare : ''))
  const fara = await bazaNoua()
  let ef = null
  try { await fara.exec(DRY) } catch (e) { ef = e.message; try { await fara.exec('ROLLBACK') } catch { /* închisă */ } }
  ok(/t_drept FAIL/.test(ef || ''), 'dry-run pe baza fără 20270131a = eșec (t_drept): ' + (ef || 'TRECE').slice(0, 90))
  await fara.close(); await b.close()
}

console.log('4. refuzurile migrării (nimic schimbat) și revenirea')
const SUD_SCHIMBAT = `CREATE OR REPLACE FUNCTION public.fn_sud_drept(p_proiect bigint, p_nivel text) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $f$ SELECT true $f$`
const TITULARI_SCHIMBAT = `CREATE OR REPLACE FUNCTION public.fn_ctc_titulari_interne(p_proiect bigint, p_rol text, p_data date)
  RETURNS TABLE (rol text, sursa text, employee_id integer, hr_decizie_id bigint, tip_cod text, de_la date, pana_la date, perioada_sigura boolean)
  LANGUAGE sql STABLE SET search_path = public, pg_temp AS $f$ SELECT * FROM public.fn_ctc_titulari_perioade_interne(p_proiect) $f$`
const ANULEAZA_SCHIMBAT = `CREATE OR REPLACE FUNCTION public.fn_ctc_subtraversare_anuleaza(p_cheie uuid, p_subtraversare bigint, p_versiune integer, p_motiv text) RETURNS public.ctc_subtraversari
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$ BEGIN RAISE EXCEPTION 'x'; END $f$`
for (const [eticheta, opt, motiv, pregatire, s6c = true] of [
  ['fără marcajul runnerului', { marcaj: false }, /garda start invalida/],
  ['fără plafonul tranzacției', { plafon: null, marcajPlafon: null }, /PLAFON_TRANZACTIE lipsa/],
  ['cu plafonul standard 5000', { plafon: 5000, marcajPlafon: 5000 }, /PLAFON_TRANZACTIE lipsa: 5000\/session marcaj 5000:\d+ \(cerut 15000\/session/],
  ['plafonul 15000 cu marcajul 5000', { plafon: 15000, marcajPlafon: 5000 }, /PLAFON_TRANZACTIE lipsa: 15000\/session marcaj 5000:\d+ /],
  ['fără pasul „înainte” L15 v2', { ag: false }, /AMPRENTA_GLOBALA_LIPSA/],
  ['20270130a neaplicată', {}, /20270130a \(S6\+\) nu e aplicata exact \(fn_ctc_subtraversare_salveaza: lipseste/, null, false],
  ['20270130b neaplicată (corpurile PCCVI S0a)', {}, /functiile chemate .* lipsesc sau nu au amprentele livrate/, null, 'fara_20270130b'],
  ['anularea S6 schimbată', {}, /20270130a \(S6\+\) nu e aplicata exact \(fn_ctc_subtraversare_anuleaza\): corp_md5: are [0-9a-f]{32}, livrat 583edc45/, ANULEAZA_SCHIMBAT],
  ['listele S6 de tip schimbate', {}, /listele S6 de tip \/ metoda difera/, null, true, true],
  ['fn_sud_drept schimbată', {}, /functiile chemate .* lipsesc sau nu au amprentele livrate/, SUD_SCHIMBAT],
  ['titularii S9a schimbați', {}, /functiile chemate .* lipsesc sau nu au amprentele livrate/, TITULARI_SCHIMBAT],
  ['_hr_azi cu corpul scheletului (current_date)', {}, /functiile chemate .* lipsesc sau nu au amprentele livrate/, `CREATE OR REPLACE FUNCTION public._hr_azi() RETURNS date LANGUAGE sql STABLE SET search_path = public, pg_temp AS $f$ SELECT current_date $f$`],
  ['amprenta PCCVI deja schimbată', {}, /functiile chemate .* lipsesc sau nu au amprentele livrate/, `CREATE OR REPLACE FUNCTION public.fn_ctc_pccvi_amprenta(p_carte bigint) RETURNS text LANGUAGE sql STABLE SECURITY INVOKER SET search_path = public, pg_temp AS $f$ SELECT 'x' $f$`],
  ['o fn_ctc_ necunoscută', {}, /functii fn_ctc_ necunoscute .*: fn_ctc_zz/, `CREATE FUNCTION public.fn_ctc_zz() RETURNS boolean LANGUAGE sql AS $f$ SELECT true $f$`],
  ['un tabel ctc_pvla deja existent (reaplicare)', {}, /obiectele exista deja \(reaplicare\)/, 'CREATE TABLE public.ctc_pvla_zz (id int)'],
  ['o funcție fn_ctc_pvla deja existentă (reaplicare)', {}, /obiectele exista deja \(reaplicare\)/, `CREATE FUNCTION public.fn_ctc_pvla_optiuni() RETURNS jsonb LANGUAGE sql AS $f$ SELECT '{}'::jsonb $f$`],
  ['ctc_pccvi_randuri cu o coloană în plus', {}, /ctc_pccvi_randuri nu e in starea S0a/, 'ALTER TABLE public.ctc_pccvi_randuri ADD COLUMN zz text'],
  ['garda PCCVI dezactivată', {}, /ctc_pccvi_randuri nu e in starea S0a/, 'ALTER TABLE public.ctc_pccvi_randuri DISABLE TRIGGER trg_ctc_pccvi_garda'],
  ['politica PCCVI relaxată', {}, /ctc_pccvi_randuri nu e in starea S0a/, 'DROP POLICY ctc_pccvi_randuri_select ON public.ctc_pccvi_randuri; CREATE POLICY ctc_pccvi_randuri_select ON public.ctc_pccvi_randuri FOR SELECT TO authenticated USING (true)'],
  ['INSERT pentru authenticated pe PCCVI', {}, /ctc_pccvi_randuri nu e in starea S0a/, 'GRANT INSERT ON public.ctc_pccvi_randuri TO authenticated'],
  ['profilul transgaz v1 retras', {}, /profilul transgaz v1 activ lipseste/, "UPDATE public.ctc_profil_versiuni SET stare = 'retrasa'"],
]) {
  const b = await bazaNoua(s6c === 'fara_20270130b' ? { acc: false } : { s6c })
  if (pregatire) await b.exec(pregatire)
  // listele S6: tipurile cu o valoare în plus (o funcție IMMUTABLE nouă cu același nume nu se poate: se rescrie corpul; detaliul S6 îl prinde întâi → scenariul își
  // ajustează și constanta STARE, ca refuzul să vină din verificarea listelor)
  let text = MIG
  if (/listele S6/.test(eticheta)) {
    const corpVechi = corp(MIG_S6C, 'CREATE OR REPLACE FUNCTION public.fn_ctc_subtraversari_optiuni()')
    const corpNou = corpVechi.replace("'tipuri', jsonb_build_array('lest', 'tub_protectie', 'fir_curent', 'necunoscut'),", "'tipuri', jsonb_build_array('lest', 'tub_protectie', 'fir_curent', 'necunoscut', 'altul'),")
    await b.exec(`CREATE OR REPLACE FUNCTION public.fn_ctc_subtraversari_optiuni() RETURNS jsonb LANGUAGE sql IMMUTABLE PARALLEL SAFE SET search_path = public, pg_temp AS $f$${corpNou}$f$`)
    text = MIG.replace(`'corp_md5', '${md5(corpVechi)}'`, `'corp_md5', '${md5(corpNou)}'`)
  }
  const inainte = await stare(b).catch(() => null)
  const r = await livreaza(b, text, opt)
  const dupa = await stare(b).catch(() => null)
  ok(!r.ok && motiv.test(r.eroare) && JSON.stringify(inainte) === JSON.stringify(dupa), `${eticheta}: refuz, nimic schimbat (${(r.eroare || 'APLICAT').slice(0, 130)})`)
  await b.close()
}
{
  const db = await bazaNoua({ date: true })
  const s0 = await stare(db)
  const a = await livreaza(db, MIG)
  ok(a.ok, 'aplicare pentru revenire (cu datele PCCVI de dinainte)')
  const s1 = await stare(db)
  ok(!(await revino(db, REV, { plafon: 5000 })).ok && JSON.stringify(await stare(db)) === JSON.stringify(s1), 'revenirea cu plafonul 5000 = refuz (cere 2000)')
  ok(!(await revino(db, REV, { nume: NUME })).ok, 'revenirea cu marcajul migrării = refuz')
  ok(!(await revino(db, REV, { marcaj: false })).ok, 'revenirea fără marcaj = refuz')
  const v = await revino(db)
  const s2 = await stare(db)
  const dif = Object.keys(s0).filter(k => JSON.stringify(s0[k]) !== JSON.stringify(s2[k]))
  ok(v.ok && eVeche(s2) && dif.length === 0, 'revenirea: starea de dinainte EXACT (funcții + drepturi + comentarii, trigger-e, politici, coloane S0a, DATELE PCCVI, amprentele)' + (v.ok ? '' : ': ' + v.eroare) + (dif.length ? ' diferă: ' + dif.join(',') : ''))
  const v2 = await revino(db)
  ok(!v2.ok && /migrarea 20270131a nu e aplicata/.test(v2.eroare), 'revenirea pe starea veche = refuz: ' + (v2.eroare || '').slice(0, 100))
  const a2 = await livreaza(db, MIG)
  ok(a2.ok && eNoua(await stare(db)), 're-aplicarea după revenire' + (a2.ok ? '' : ': ' + a2.eroare))
  const d = await dry(db)
  ok(d.ok, 're-aplicarea după revenire + dry-run' + (d.eroare ? ': ' + d.eroare : ''))
  await db.close()
}
{
  // lanțul: S4a → 20270130b → S6+ → S6, desfăcut în ordine
  const db = await bazaNoua()
  const a = await livreaza(db, MIG)
  const v = await revino(db)
  const vAcc = await livreaza(db, REV_ACC, { nume: NUME_ACC + '_ROLLBACK', plafon: PLAFON_REVENIRE, ag: false })
  const v6c = await livreaza(db, REV_S6C, { nume: NUME_S6C + '_ROLLBACK', plafon: PLAFON_REVENIRE, ag: false })
  const v6 = await livreaza(db, REV_S6, { nume: NUME_S6 + '_ROLLBACK', plafon: PLAFON_REVENIRE, ag: false })
  ok(a.ok && v.ok && vAcc.ok && v6c.ok && v6.ok, 'lanțul: S4a aplicat, apoi revenirile S4a, 20270130b, S6+, S6 în ordine' + [a, v, vAcc, v6c, v6].map(x => x.ok ? '' : ': ' + x.eroare).join(''))
  await db.close()
}
// revenirea refuză cu câmpul numit, nimic schimbat: munca CTC din tabelele cărții, deriva după livrare
const DUPA = (cont, sql) => cuJwt(cont, sql)
for (const [nume, pregatire, re] of [
  ['regulile cărții scrise', DUPA('EDITOR', `SELECT public.fn_ctc_pvla_reguli_noua(gen_random_uuid(), 1, NULL, '{"montaj_echivalat_lansare": "interzis", "montaj_echivalat_pana_la": null, "pat_cerut": "nu", "restante_ciorne": "ctc", "toleranta_lungime_pct": "necunoscut", "anunt_10_zile": "neverificat", "serie_pvla": "serie_noua"}'::jsonb, 'x')`), /tabelele cartii au \d+ randuri/],
  ['coloanele PCCVI scrise (preluarea modelului)', DUPA('EDITOR', 'SELECT public.fn_ctc_pvla_pccvi_preia_model(gen_random_uuid(), 1)'), /tabelele cartii au \d+ randuri/],
  ['o funcție schimbată', `CREATE OR REPLACE FUNCTION public.fn_ctc_pvla_lant_subtraversare(p_tip text, p_metoda text) RETURNS text LANGUAGE sql IMMUTABLE PARALLEL SAFE SET search_path = public, pg_temp AS $f$ SELECT 'fir_curent' $f$;`,
    /\(fn_ctc_pvla_lant_subtraversare\): corp_md5: are [0-9a-f]{32}, livrat [0-9a-f]{32}$/],
  ['un GRANT în plus', 'GRANT EXECUTE ON FUNCTION public.fn_ctc_pvla_optiuni() TO service_role;', /\(fn_ctc_pvla_optiuni\): acl: are authenticated:EXECUTE, postgres:EXECUTE, service_role:EXECUTE/],
  ['amprenta PCCVI schimbată după livrare', `CREATE OR REPLACE FUNCTION public.fn_ctc_pccvi_amprenta(p_carte bigint) RETURNS text LANGUAGE sql STABLE SECURITY INVOKER SET search_path = public, pg_temp AS $f$ SELECT 'x' $f$;`, /\(fn_ctc_pccvi_amprenta\): corp_md5/],
  ['RLS oprit pe texte', 'ALTER TABLE public.ctc_pvla_texte DISABLE ROW LEVEL SECURITY;', /tabelele S4a nu sunt in starea livrata/],
  ['garda textelor dezactivată', 'ALTER TABLE public.ctc_pvla_texte DISABLE TRIGGER trg_ctc_pvla_text_garda;', /tabelele S4a nu sunt in starea livrata/],
  ['INSERT pentru authenticated pe reguli', 'GRANT INSERT ON public.ctc_pvla_reguli TO authenticated;', /tabelele S4a nu sunt in starea livrata/],
  ['politica textelor fără filtrul proiectului (tot o politică)', 'DROP POLICY ctc_pvla_texte_select ON public.ctc_pvla_texte; CREATE POLICY ctc_pvla_texte_select ON public.ctc_pvla_texte FOR SELECT TO authenticated USING (public.fn_ctc_carte_drept(carte_id, false));', /tabelul ctc_pvla_texte nu e in starea livrata \(drepturi \/ politica exacta\)/],
  ['politica coloanelor pentru PUBLIC (tot o politică)', 'DROP POLICY ctc_pccvi_coloane_select ON public.ctc_pccvi_coloane; CREATE POLICY ctc_pccvi_coloane_select ON public.ctc_pccvi_coloane FOR SELECT USING (public.fn_ctc_carte_drept(carte_id, false));', /tabelul ctc_pccvi_coloane nu e in starea livrata/],
  ['TRIGGER pentru authenticated pe faze', 'GRANT TRIGGER ON public.ctc_pvla_faze TO authenticated;', /tabelul ctc_pvla_faze nu e in starea livrata/],
  ['o funcție străină citește textele (majuscule)', `CREATE FUNCTION public.zz_t() RETURNS bigint LANGUAGE sql STABLE AS $f$ SELECT count(*) FROM PUBLIC.CTC_PVLA_TEXTE $f$;`, /alte obiecte depind de tabelele \/ functiile S4a/],
  ['o vedere peste catalog', 'CREATE VIEW public.zz_vw AS SELECT id, cod FROM public.ctc_pvla_faze;', /alte obiecte depind de tabelele \/ functiile S4a/],
  ['un FK străin spre reguli', 'CREATE TABLE public.zz_fk (r bigint REFERENCES public.ctc_pvla_reguli(id));', /alte obiecte depind de tabelele \/ functiile S4a/],
  ['o funcție străină cheamă lanțul', `CREATE FUNCTION public.zz_l() RETURNS text LANGUAGE sql STABLE AS $f$ SELECT public.fn_ctc_pvla_lant_subtraversare('lest', 'sapatura_deschisa') $f$;`, /alte obiecte depind de tabelele \/ functiile S4a/],
]) {
  const db = await bazaNoua()
  await db.exec(CONFIG(1))
  await livreaza(db, MIG)
  await db.exec(pregatire)
  const s = await stare(db)
  const v = await revino(db)
  ok(!v.ok && re.test(v.eroare) && JSON.stringify(await stare(db)) === JSON.stringify(s), `revenirea refuză (${nume}), nimic schimbat: ${(v.eroare || 'APLICAT').slice(0, 140)}`)
  await db.close()
}

console.log('5. mutanți')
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
  ['M1 propunerea fără rolul CTC titular', [["  IF NOT public.fn_ctc_pvla_titular(v_proiect, 'ctc') THEN\n    RAISE EXCEPTION 'ctc: textele PVLA le propune", "  IF false THEN\n    RAISE EXCEPTION 'ctc: textele PVLA le propune"]]],
  ['M2 confirmarea fără rolul RTE', [["    IF NOT public.fn_ctc_pvla_titular(v_proiect, 'rte') THEN\n      RAISE EXCEPTION 'ctc: textul îl confirmă", "    IF false THEN\n      RAISE EXCEPTION 'ctc: textul îl confirmă"]]],
  ['M3 aprobarea fără MP / owner', [["    IF NOT public.fn_sud_drept(v_proiect, 'scriere') THEN\n      RAISE EXCEPTION 'ctc: aprobarea finală", "    IF false THEN\n      RAISE EXCEPTION 'ctc: aprobarea finală"]]],
  ['M4 aprobarea nouă nu înlocuiește versiunea veche', [["    UPDATE public.ctc_pvla_texte t SET stare = 'inlocuit'\n     WHERE t.carte_id = v_t.carte_id", "    UPDATE public.ctc_pvla_texte t SET stare = 'inlocuit'\n     WHERE false AND t.carte_id = v_t.carte_id"]]],
  ['M5 CAS pe starea textului scos', [["  IF v_t.stare IS DISTINCT FROM p_stare_citita THEN\n    RAISE EXCEPTION 'ctc: textul s-a schimbat", "  IF false THEN\n    RAISE EXCEPTION 'ctc: textul s-a schimbat"]]],
  ['M6 câmpurile textului nevalidate', [["  IF v_problema IS NOT NULL THEN RAISE EXCEPTION 'ctc: textul nu se potrivește catalogului: %', v_problema USING ERRCODE = '22023'; END IF;", '']]],
  ['M7 conținutul textului modificabil (garda)', [["  IF to_jsonb(NEW) - 'stare' - 'rte_de' - 'rte_la' - 'aprobat_de' - 'aprobat_la' - 'respins_de' - 'respins_la' - 'motiv_respingere' - 'inlocuit_la'\n     IS DISTINCT FROM", "  IF false AND to_jsonb(NEW) - 'stare' - 'rte_de' - 'rte_la' - 'aprobat_de' - 'aprobat_la' - 'respins_de' - 'respins_la' - 'motiv_respingere' - 'inlocuit_la'\n     IS DISTINCT FROM"]]],
  ['M8 tranziția sărită acceptată', [["  IF NOT public.fn_ctc_pvla_text_tranzitie(OLD.stare, NEW.stare) THEN", '  IF false THEN']]],
  ['M9 regulile identice acceptate', [["    RAISE EXCEPTION 'ctc: regulile sunt identice cu versiunea activă %; nu se creează o versiune nouă', v_a.versiune USING ERRCODE = '23505';", '    NULL;']]],
  ['M10 CAS pe regulile active scos', [["  IF v_a.versiune IS DISTINCT FROM p_versiune_citita THEN", '  IF false THEN']]],
  ['M11 toleranța cu 3 zecimale acceptată', [['  RETURN v_t >= 0 AND v_t <= 100 AND v_t = round(v_t, 2);', '  RETURN v_t >= 0 AND v_t <= 100;']]],
  ['M12 data limitei acceptată la „interzis”', [["  ELSIF jsonb_typeof(p -> 'montaj_echivalat_pana_la') IS DISTINCT FROM 'null' THEN\n    RETURN false;", "  ELSIF false THEN\n    RETURN false;"]]],
  // r3: verificarea timpurie (înaintea cheii) acoperă singură o sesiune; reverificarea de DUPĂ lock o probează scenariul c_acces_retras (două sesiuni, clona).
  // Aici: dreptul pe proiect scos din AMBELE locuri (reguli) → cererea nouă a contului restrâns trece
  ['M13 dreptul pe proiect neverificat nicăieri (reguli)', [["  IF NOT public.fn_executie_proiect_permis(v_proiect, false) OR NOT public.fn_ctc_carte_drept(p_carte, true) THEN\n    RAISE EXCEPTION 'ctc: regulile PVLA cer", "  IF false THEN\n    RAISE EXCEPTION 'ctc: regulile PVLA cer"],
    ["  IF NOT coalesce(public.fn_executie_proiect_permis((SELECT c.proiect_id FROM public.ctc_carti c WHERE c.id = p_carte), false), false) THEN\n    RAISE EXCEPTION 'ctc: regulile PVLA cer", "  IF false THEN\n    RAISE EXCEPTION 'ctc: regulile PVLA cer"]]],
  ['M14 legătura spre rândul altei cărți', [["  PERFORM 1 FROM public.ctc_pccvi_randuri r WHERE r.id = p_rand AND r.carte_id = p_carte FOR UPDATE;\n  IF NOT FOUND THEN", "  PERFORM 1 FROM public.ctc_pccvi_randuri r WHERE r.id = p_rand FOR UPDATE;\n  IF NOT FOUND THEN"],
    ["    IF NOT EXISTS (SELECT 1 FROM public.ctc_pccvi_randuri r WHERE r.id = NEW.pccvi_rand_id AND r.carte_id = NEW.carte_id) THEN", "    IF NOT EXISTS (SELECT 1 FROM public.ctc_pccvi_randuri r WHERE r.id = NEW.pccvi_rand_id) THEN"]]],
  ['M15 coloanele PCCVI în afara amprentei', [["                       || CASE WHEN k.rand_id IS NULL THEN '[]'::jsonb\n", "                       || CASE WHEN true THEN '[]'::jsonb\n"]]],
  ['M16 preluarea suprascrie rândurile existente', [["    IF EXISTS (SELECT 1 FROM public.ctc_pccvi_randuri r WHERE r.carte_id = p_carte AND r.identificator = m.identificator) THEN\n      v_exist := v_exist + 1;\n      CONTINUE;\n    END IF;\n", '']]],
  ['M17 ordinea listelor în cheia coloanelor (aceeași cerere = altă cerere)', [["THEN ARRAY(SELECT x FROM unnest(public.fn_ctc_pvla_lista('pccvi_semnatari')) WITH ORDINALITY o(x, i) WHERE p_coloane -> 'semnatari' ? x ORDER BY i) END;", "THEN ARRAY(SELECT jsonb_array_elements_text(p_coloane -> 'semnatari')) END;"]]],
  ['M18 cheile de intenție ale altora vizibile', [["CREATE POLICY ctc_pvla_intentii_select ON public.ctc_pvla_intentii FOR SELECT TO authenticated\n  USING (creat_de = auth.uid() AND public.fn_ctc_drept(false) AND public.fn_executie_proiect_permis(proiect_id, false));", 'CREATE POLICY ctc_pvla_intentii_select ON public.ctc_pvla_intentii FOR SELECT TO authenticated\n  USING (public.fn_ctc_drept(false) AND public.fn_executie_proiect_permis(proiect_id, false));']]],
  // review r6 P2: jurnalul intențiilor fără filtrul proiectului (rezultatele proprii citibile după retragerea accesului)
  ['M30 jurnalul intențiilor fără filtrul proiectului', [["CREATE POLICY ctc_pvla_intentii_select ON public.ctc_pvla_intentii FOR SELECT TO authenticated\n  USING (creat_de = auth.uid() AND public.fn_ctc_drept(false) AND public.fn_executie_proiect_permis(proiect_id, false));", "CREATE POLICY ctc_pvla_intentii_select ON public.ctc_pvla_intentii FOR SELECT TO authenticated USING (creat_de = auth.uid() AND public.fn_ctc_drept(false));"]]],
  ['M19 textele fără filtrul proiectului', [['CREATE POLICY ctc_pvla_texte_select ON public.ctc_pvla_texte FOR SELECT TO authenticated\n  USING (public.fn_ctc_carte_drept(carte_id, false) AND public.fn_executie_proiect_permis(proiect_id, false));', 'CREATE POLICY ctc_pvla_texte_select ON public.ctc_pvla_texte FOR SELECT TO authenticated\n  USING (public.fn_ctc_carte_drept(carte_id, false));']]],
  ['M20 derivarea lanțului acceptă forajul', [["    WHEN p_metoda IS DISTINCT FROM 'sapatura_deschisa' THEN 'necunoscut'", "    WHEN p_metoda IS NULL THEN 'necunoscut'"]]],
  // review r1 P1 / r2 P2: accesul la proiect verificat imediat după dreptul pe carte (înaintea validărilor, a cheii și a reîncercării); câte un mutant pe RPC
  // scoate DOAR această verificare (reverificarea de după lock rămâne) → îl prind t_reincercare (rezultatul vechi întors) și testul de oracol
  ...[['propune', 'p_carte', 'ctc: textele PVLA cer dreptul de scriere în modulul CTC'], ['decide', 'v_carte', 'ctc: decizia pe text cere acces la modulul CTC și la proiect'],
      ['reguli', 'p_carte', 'ctc: regulile PVLA cer dreptul de scriere în modulul CTC'], ['leagă', 'p_carte', 'ctc: legăturile PVLA – PCCVI cer dreptul de scriere în modulul CTC'],
      ['retrage', 'v_carte', 'ctc: legăturile PVLA – PCCVI cer dreptul de scriere în modulul CTC'], ['preia modelul', 'p_carte', 'ctc: PCCVI-ul cărții cere dreptul de scriere în modulul CTC'],
      ['coloane', 'v_carte', 'ctc: PCCVI-ul cărții cere dreptul de scriere în modulul CTC']].map(([n, carte, msg], i) => {
    const din = `  IF NOT coalesce(public.fn_executie_proiect_permis((SELECT c.proiect_id FROM public.ctc_carti c WHERE c.id = ${carte}), false), false) THEN\n    RAISE EXCEPTION '${msg}'`
    return [`M${21 + i} accesul la proiect verificat abia după lock (${n}): reîncercarea / oracolul`, [[din, din.replace(/IF NOT coalesce\(.*\) THEN/, 'IF false THEN')]]]
  }),
  // review r1 P2: preluarea modelului fără forma canonică a listelor
  // review r5 P1: coloanele PCCVI fără filtrul proiectului (contul restrâns la alt proiect le citește direct)
  ['M29 coloanele PCCVI fără filtrul proiectului', [['  USING (public.fn_ctc_carte_drept(carte_id, false) AND public.fn_executie_proiect_permis(proiect_id, false));\n\n-- ─── 6.', '  USING (public.fn_ctc_carte_drept(carte_id, false));\n\n-- ─── 6.']]],
  ['M28 preluarea scrie listele modelului necanonic', [["            CASE WHEN m.semnatari IS NOT NULL THEN ARRAY(SELECT x FROM unnest(public.fn_ctc_pvla_lista('pccvi_semnatari')) WITH ORDINALITY o(x, i) WHERE x = ANY (m.semnatari) ORDER BY i) END,", '            m.semnatari,']]],
  // review r10 P1 (pe clasă): câte doi mutanți pe fiecare RPC încadrat — fără reverificarea din handler (eroarea diferențiată iese: îl prinde t_in_timpul,
  // cazurile „cheie” / „stare”) și fără FINAL (cererea reușește după retragerea accesului: îl prinde cazul „final”)
  ...INCADRATE.flatMap(([fn, carte, nivel, msg], i) => [
    [`M${31 + 2 * i} ${fn} fără reverificarea din handler`, [[HANDLER_LINII(fn, carte, nivel, msg).join('\n') + '\n', ['  EXCEPTION WHEN OTHERS THEN', '    RAISE;', '  END;', `  -- <<< ÎNCADRARE ${fn}`].join('\n') + '\n']]],
    [`M${32 + 2 * i} ${fn} fără FINAL`, [[`  --     timpul cererii = 42501, totul anulat, inclusiv cheia)\n  IF NOT ${DREPT_EXPR(carte, nivel)}\n     OR NOT ${ACCES_EXPR(carte)} THEN\n    RAISE EXCEPTION '${msg}' USING ERRCODE = '42501';\n  END IF;\n  RETURN `,
      `  --     timpul cererii = 42501, totul anulat, inclusiv cheia)\n  IF false THEN\n    RAISE EXCEPTION '${msg}' USING ERRCODE = '42501';\n  END IF;\n  RETURN `]]],
  ]),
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
for (const [nume, inl, re, date = false] of [
  ['S1 o funcție nouă cu EXECUTE pentru anon', [['GRANT EXECUTE ON FUNCTION public.fn_ctc_pvla_optiuni() TO authenticated;', 'GRANT EXECUTE ON FUNCTION public.fn_ctc_pvla_optiuni() TO authenticated, anon;']], /postconditie: functia public\.fn_ctc_pvla_optiuni\(\)/],
  ['S2 un RPC SECURITY INVOKER', [['RETURNS public.ctc_pvla_reguli\nLANGUAGE plpgsql SECURITY DEFINER', 'RETURNS public.ctc_pvla_reguli\nLANGUAGE plpgsql SECURITY INVOKER']], /postconditie: functia public\.fn_ctc_pvla_reguli_noua/],
  ['S3 amprenta incompatibilă (date)', [["                       || CASE WHEN k.rand_id IS NULL THEN '[]'::jsonb\n", "                       || CASE WHEN k.rand_id IS NULL THEN '[null]'::jsonb\n"]], /postconditie: datele PCCVI \/ amprentele/, true],
  ['S4 textul unui model cu un câmp străin', [["     'Patul din pământ mărunțit, în grosime de {grosime_pat_cm} cm, s-a executat pe toată lungimea șanțului realizat.',\n     'lansarea conductei', 'Decizia 3",
    "     'Patul din pământ mărunțit, în grosime de {grosime_pat_cm} cm, pe {L_m} m.',\n     'lansarea conductei', 'Decizia 3"]], /postconditie: catalogul/],
  ['S5 succesorul greșit', [["    ('fir_curent', 50, 'SANT', 'conducta', 60,", "    ('fir_curent', 50, 'SANT', 'conducta', 70,"]], /postconditie: catalogul/],
  ['S6 implicita patului altfel decât decizia', [["SELECT v.id, 'permis_pana_la', DATE '2026-01-31', 'F_si_L', 'erp', NULL, 'verificat', 'continua_serie_istorica',", "SELECT v.id, 'permis_pana_la', DATE '2026-01-31', 'doar_L', 'erp', NULL, 'verificat', 'continua_serie_istorica',"]], /postconditie: catalogul/],
  ['S7 un rând PCCVI propus inexistent în model', [["'{4.4,4.26}'", "'{4.4,4.26b}'"]], /postconditie: catalogul/],
  ['S8 SQL dinamic într-un RPC', [["  IF NOT public.fn_ctc_carte_drept(p_carte, true) THEN\n    RAISE EXCEPTION 'ctc: regulile PVLA cer", "  EXECUTE 'SELECT 1';\n  IF NOT public.fn_ctc_carte_drept(p_carte, true) THEN\n    RAISE EXCEPTION 'ctc: regulile PVLA cer"]], /cod dinamic/],
  ['S9 o funcție nouă numește S6', [["    WHEN p_tip = 'lest' THEN 'subtr_lest'", "    WHEN p_tip = 'lest' AND 'ctc_subtraversari' IS NOT NULL THEN 'subtr_lest'"]], /cod dinamic sau nume din Izometrie \/ NDT \/ S6/],
  ['S10 RLS oprit pe coloane', [['-- ─── 10. Postcondiții', 'ALTER TABLE public.ctc_pccvi_coloane DISABLE ROW LEVEL SECURITY;\n-- ─── 10. Postcondiții']], /postconditie: tabelul ctc_pccvi_coloane/],
  ['S11 politica coloanelor fără filtrul proiectului', [["CREATE POLICY ctc_pccvi_coloane_select ON public.ctc_pccvi_coloane FOR SELECT TO authenticated\n  USING (public.fn_ctc_carte_drept(carte_id, false) AND public.fn_executie_proiect_permis(proiect_id, false));",
    'CREATE POLICY ctc_pccvi_coloane_select ON public.ctc_pccvi_coloane FOR SELECT TO authenticated USING (public.fn_ctc_carte_drept(carte_id, false));']], /postconditie: tabelul ctc_pccvi_coloane/],
  ['S12 un trigger de refuz lipsă', [['CREATE TRIGGER trg_ctc_pvla_reguli_fara_stergere BEFORE DELETE ON public.ctc_pvla_reguli FOR EACH ROW EXECUTE FUNCTION public.fn_ctc_pvla_refuz_stergere();\n', '']], /postconditie: trigger-ele S4a/],
  ['S13 datele PCCVI atinse de migrare', [['-- ─── 10. Postcondiții', "ALTER TABLE public.ctc_pccvi_confirmari DISABLE TRIGGER trg_ctc_confirmare_garda; UPDATE public.ctc_pccvi_confirmari SET observatii = 'x'; ALTER TABLE public.ctc_pccvi_confirmari ENABLE TRIGGER trg_ctc_confirmare_garda;\n-- ─── 10. Postcondiții"]], /postconditie: datele PCCVI/, true],
  ['S14 un rând de reguli scris de migrare', [['-- ─── 10. Postcondiții', "ALTER TABLE public.ctc_pvla_reguli DISABLE TRIGGER trg_ctc_pvla_reguli_garda; INSERT INTO public.ctc_pvla_reguli (carte_id, proiect_id, versiune, stare, montaj_echivalat_lansare, pat_cerut, restante_ciorne, anunt_10_zile, serie_pvla, motiv, creat_de) VALUES (1, 1, 1, 'activa', 'interzis', 'nu', 'erp', 'verificat', 'serie_noua', 'x', gen_random_uuid()); ALTER TABLE public.ctc_pvla_reguli ENABLE TRIGGER trg_ctc_pvla_reguli_garda;\n-- ─── 10. Postcondiții"]], /tabelele cartii nu sunt goale/],
]) {
  const db = await bazaNoua({ date })
  const s = await stare(db)
  let r
  try { r = await livreaza(db, aplica(MIG, inl)) } catch (e) { r = { ok: true, eroare: 'mutant: ' + e.message } }
  ok(!r.ok && re.test(r.eroare) && JSON.stringify(await stare(db)) === JSON.stringify(s), `${nume}: refuzat de postcondiții (${(r.eroare || 'APLICAT').slice(0, 110)})`)
  await db.close()
}
console.log('   pe gărzile de stare ale migrării și pe revenire (același scenariu, alt rezultat)')
const rezultat = async (scenariu, text) => {
  const db = await bazaNoua()
  try { const r = await scenariu(db, text); return `${r.ok ? 'APLICAT' : 'REFUZ ' + r.eroare} | ${JSON.stringify(await stare(db))}` } finally { await db.close() }
}
const dupaMig = async (db, sql) => { await db.exec(CONFIG(1)); await livreaza(db, MIG); if (sql) await db.exec(sql) }
const SCEN = {
  faraL15: (db, t) => livreaza(db, t, { ag: false }),
  sudSchimbat: async (db, t) => { await db.exec(SUD_SCHIMBAT); return livreaza(db, t) },
  anuleazaSchimbat: async (db, t) => { await db.exec(ANULEAZA_SCHIMBAT); return livreaza(db, t) },
  pccviColoana: async (db, t) => { await db.exec('ALTER TABLE public.ctc_pccvi_randuri ADD COLUMN zz text'); return livreaza(db, t) },
  fnNecunoscuta: async (db, t) => { await db.exec(`CREATE FUNCTION public.fn_ctc_zz() RETURNS boolean LANGUAGE sql AS $f$ SELECT true $f$`); return livreaza(db, t) },
  revReguli: async (db, t) => { await dupaMig(db, DUPA('EDITOR', `SELECT public.fn_ctc_pvla_reguli_noua(gen_random_uuid(), 1, NULL, '{"montaj_echivalat_lansare": "interzis", "montaj_echivalat_pana_la": null, "pat_cerut": "nu", "restante_ciorne": "ctc", "toleranta_lungime_pct": "necunoscut", "anunt_10_zile": "neverificat", "serie_pvla": "serie_noua"}'::jsonb, 'x')`)); return revino(db, t) },
  revCorp: async (db, t) => { await dupaMig(db, `CREATE OR REPLACE FUNCTION public.fn_ctc_pvla_lant_subtraversare(p_tip text, p_metoda text) RETURNS text LANGUAGE sql IMMUTABLE PARALLEL SAFE SET search_path = public, pg_temp AS $f$ SELECT 'fir_curent' $f$;`); return revino(db, t) },
  revDep: async (db, t) => { await dupaMig(db, `CREATE FUNCTION public.zz_t() RETURNS bigint LANGUAGE sql STABLE AS $f$ SELECT count(*) FROM PUBLIC.CTC_PVLA_TEXTE $f$;`); return revino(db, t) },
  revPolitica: async (db, t) => { await dupaMig(db, 'DROP POLICY ctc_pvla_texte_select ON public.ctc_pvla_texte; CREATE POLICY ctc_pvla_texte_select ON public.ctc_pvla_texte FOR SELECT TO authenticated USING (public.fn_ctc_carte_drept(carte_id, false));'); return revino(db, t) },
  revTrigger: async (db, t) => { await dupaMig(db, 'ALTER TABLE public.ctc_pvla_texte DISABLE TRIGGER trg_ctc_pvla_text_garda;'); return revino(db, t) },
}
for (const [nume, fisier, inl, scenariu] of [
  ['P1 migrare: fără garda AMPRENTA_GLOBALA', 'mig', [["    RAISE EXCEPTION '20270131a: AMPRENTA_GLOBALA_LIPSA: livrarea cere amprenta globala L15 v2 a runnerului (--amprenta-globala + --diferente-globale); nimic schimbat';\n", '']], 'faraL15'],
  ['P2 migrare: fără cererea amprentelor dependențelor', 'mig', [["    RAISE EXCEPTION '20270131a: functiile chemate (S0a / 20270130b / S9a / fn_sud_drept / fn_executie_proiect_permis / _hr_azi) lipsesc sau nu au amprentele livrate; nimic schimbat';\n", '']], 'sudSchimbat'],
  ['P3 migrare: fără corp_md5 în starea 20270130a', 'mig', [["     WHERE (v_are ->> k) IS DISTINCT FROM (r.livrat ->> k);\n    IF v_rau IS NOT NULL THEN\n      RAISE EXCEPTION '20270131a: 20270130a (S6+) nu e aplicata exact (%): %; nimic schimbat', r.nume, v_rau;",
    "     WHERE k <> 'corp_md5' AND (v_are ->> k) IS DISTINCT FROM (r.livrat ->> k);\n    IF v_rau IS NOT NULL THEN\n      RAISE EXCEPTION '20270131a: 20270130a (S6+) nu e aplicata exact (%): %; nimic schimbat', r.nume, v_rau;"]], 'anuleazaSchimbat'],
  ['P4 migrare: fără starea exactă a ctc_pccvi_randuri', 'mig', [["    RAISE EXCEPTION '20270131a: ctc_pccvi_randuri nu e in starea S0a (coloane / trigger-e / RLS / politica / drepturi); nimic schimbat';", '    NULL;']], 'pccviColoana'],
  ['P5 migrare: fără inventarul fn_ctc_', 'mig', [["    RAISE EXCEPTION '20270131a: functii fn_ctc_ necunoscute (in afara celor 80 din 20270129a si a celor 9 S6 de dupa 20270130a): %; nimic schimbat', v_necunoscute;", '    NULL;']], 'fnNecunoscuta'],
  ['R1 revenire: fără refuzul datelor cărții', 'rev', [["  IF v_n > 0 THEN\n    RAISE EXCEPTION '20270131a revenire: tabelele cartii", "  IF false THEN\n    RAISE EXCEPTION '20270131a revenire: tabelele cartii"]], 'revReguli'],
  ['R2 revenire: fără corp_md5', 'rev', [["     WHERE (v_are ->> k) IS DISTINCT FROM (r.livrat ->> k);\n    IF v_rau IS NOT NULL THEN\n      RAISE EXCEPTION '20270131a revenire: starea nu e cea din 20270131a (%): %', r.nume, v_rau;",
    "     WHERE k <> 'corp_md5' AND (v_are ->> k) IS DISTINCT FROM (r.livrat ->> k);\n    IF v_rau IS NOT NULL THEN\n      RAISE EXCEPTION '20270131a revenire: starea nu e cea din 20270131a (%): %', r.nume, v_rau;"]], 'revCorp'],
  ['R3 revenire: dependențele textuale sensibile la majuscule', 'rev', [["                   AND p.prosrc ~* '[[:<:]](ctc_pvla_[a-z_]+|", "                   AND p.prosrc ~ '[[:<:]](ctc_pvla_[a-z_]+|"]], 'revDep'],
  ['R4 revenire: fără trigger-ele exacte', 'rev', [["    RAISE EXCEPTION '20270131a revenire: tabelele S4a nu sunt in starea livrata (RLS / drepturi / politici / trigger-e); nimic schimbat';", '    NULL;']], 'revTrigger'],
  ['R5 revenire: fără politica exactă (doar numărătoarea)', 'rev', [["      RAISE EXCEPTION '20270131a revenire: tabelul % nu e in starea livrata (drepturi / politica exacta); nimic schimbat', r.t;", '      NULL;']], 'revPolitica'],
]) {
  const orig = fisier === 'mig' ? MIG : REV
  let ro, rm
  try { ro = await rezultat(SCEN[scenariu], orig); rm = await rezultat(SCEN[scenariu], aplica(orig, inl)) } catch (e) { ro = 'x'; rm = 'x'; console.log('     ' + e.message) }
  ok(ro !== rm && /^REFUZ/.test(ro), `${nume} prins: original «${ro.slice(0, 90)}» ≠ mutant «${rm.slice(0, 90)}»`)
}

console.log(esec ? `\nEȘEC: ${esec} verificări picate (${nrOk} trecute)` : `\nTOATE VERIFICĂRILE AU TRECUT (${nrOk})`)
process.exit(esec ? 1 : 0)
