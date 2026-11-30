// Proba LOCALĂ a migrării 20270118a (Ofertare › Oferte probe de presiune pe mai multe tronsoane, TKT-2026-0349) pe PGlite — NU atinge nicio bază reală.
// Baza: scripts/pglite/probe_oferta_tronsoane_baza.mjs = schema falsă supabase/tests/20270118a_probe_oferta_tronsoane_schelet.sql + obiectele REALE extrase
//   textual din 20260912 / 20261004b / 20261114a + datele probei. Migrarea rulează ca runnerul: plafonul 5000 (sesiune) + marcajele prologului + PAȘII
//   REALI L15 v2 (scripts/livrare_amprenta_gen.sh) + garda finală reală (lm_fin din scripts/livrare_mesaj.sh); revenirea cu plafonul 2000, fără amprenta globală.
// 0. Validatorul runnerului (scripts/livrare_validator.py): migrarea cu 5000, revenirea cu 2000; altfel refuz.
// 1. Amprentele / textele: md5-urile dependențelor = textul migrărilor sursă; corp_md5 din revenire = corpul RPC-ului; blocurile POLITICI identice în
//    migrare și revenire și egale cu deparsarea reală; ALTER POLICY din revenire = USING din 20261114a; lock-urile înaintea verificărilor (L14).
// 2. Comportamentul ca rolul authenticated cu JWT-ul fiecărui cont, valori așteptate scrise DE MÂNĂ (L25): backfill, oferta nouă, amestec, editare cu CAS,
//    oferta scrisă de ecranul vechi, refuzurile 22023 fără nicio scriere, drepturile (42501), citirea extinsă, garda pe tabel, contactul, CASCADE;
//    (r2) versiunea ofertei pe toate căile, garda de scriere a tronsoanelor (scrierea directă = 42501), calculele PROPRII scoase (șterse doar dacă nu
//    mai sunt folosite / preluate în Execuție / referite), două „ferestre” pe aceeași ofertă (a doua = 40001, nimic pierdut).
// 3. Livrarea L15 v2: manifestul generat (ROLLBACK) = lista revizuită supabase/tests/<NUME>.l15.obiecte.tsv (+ lista scrisă de mână); GLOBAL greșit /
//    manifest incomplet = refuzul RUNNERULUI; livrarea aprobată trece (PLAFON_TIMP / LOCK_TINUT); dry-run-ul de pe clonă rulează aici și nu lasă nimic.
// 4. Refuzurile migrării (nimic schimbat) și ale revenirii; apply → revenire → re-apply; după revenire politicile vechi și ecranul vechi merg.
// 5. MUTANȚI: comportamentali (postcondițiile scoase: verificările de la 2 trebuie să-i prindă), structurali (postcondițiile îi prind), pe gărzile de
//    stare ale migrării și pe revenire (același scenariu dă alt rezultat).
// CE NU SE POATE PROBA AICI: PGlite are O SINGURĂ conexiune, deci concurența (două salvări SIMULTANE pe aceeași ofertă, FOR UPDATE-ul rândului ofertei
//   înaintea CAS-ului, NOWAIT-ul pe calculul scos, lock-urile migrării / revenirii față de o salvare în curs) NU se poate dovedi aici; mutanții „fără
//   FOR UPDATE” / „fără NOWAIT” sunt echivalenți în PGlite. Cele două „ferestre” de aici sunt SUCCESIVE (citire, citire, salvare, salvare) — exact
//   cazul din review; proba cu două sesiuni o face coordonatorul pe clonă. Tot aici nu se vede plafonul real de timp al rețelei (doar garda runnerului).
// Rulare (din rădăcina repo-ului; cere bash + python3 în PATH): npm install --no-save @electric-sql/pglite && node scripts/pglite/test_probe_oferta_tronsoane_local.mjs
//   (--scrie-obiecte rescrie lista revizuită L15 din manifestul generat)
import { PGlite } from '@electric-sql/pglite'
import { writeFileSync, mkdtempSync, existsSync, mkdirSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { createHash, randomBytes } from 'node:crypto'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { construiesteBaza, citeste, U, ROOT } from './probe_oferta_tronsoane_baza.mjs'

const TMP = mkdtempSync(join(tmpdir(), 'pot_'))
const md5 = s => createHash('md5').update(s, 'utf8').digest('hex')
const NUME = '20270118a_probe_oferta_tronsoane', NUME_REV = NUME + '_ROLLBACK'
const F_MIG = `supabase/migrations/${NUME}.sql`, F_REV = `supabase/revenire/${NUME_REV}.sql`
const F_DRY = `supabase/tests/${NUME}_dryrun.sql`, F_OBIECTE = `supabase/tests/${NUME}.l15.obiecte.tsv`
const MIG = citeste(F_MIG), REV = citeste(F_REV), DRY = citeste(F_DRY)
const M0912 = citeste('supabase/migrations/20260912_ofertare_acces_fara_parametru.sql')
const M1114 = citeste('supabase/migrations/20261114a_probe_teren.sql')

let esec = 0
const ok = (cond, msg) => { if (cond) console.log('  OK  ' + msg); else { esec++; console.log('  NU  ' + msg) } }
const aplica = (text, lista) => {
  let t = text
  for (const [din, in_] of lista) {
    if (!t.includes(din)) throw new Error('mutantul nu găsește textul: ' + din.slice(0, 100))
    if (t.split(din).length !== 2) throw new Error('mutantul: textul nu e unic: ' + din.slice(0, 100))
    t = t.split(din).join(in_)
  }
  return t
}
const linie = (text, inceput) => { const l = text.split('\n').filter(x => x.startsWith(inceput)); if (l.length !== 1) throw new Error('linia nu e unică: ' + inceput); return l[0] }
// corpul dintre delimitatori (prosrc): după „AS $tag$” până la „$tag$” următor
const corpIntre = (text, cap, tag) => { const i = text.indexOf(cap); if (i < 0) throw new Error('nu găsesc ' + cap); const a = text.indexOf(`AS ${tag}`, i) + `AS ${tag}`.length; return text.slice(a, text.indexOf(tag, a)) }
const blocPolitici = (t, et) => {
  const a = t.indexOf(`      -- >>> POLITICI ${et}\n`), b = t.indexOf(`      -- <<< POLITICI ${et}\n`, a)
  if (a < 0 || b < 0) throw new Error('bloc ' + et)
  return t.slice(a, b + `      -- <<< POLITICI ${et}\n`.length)
}
const intrari = bloc => [...bloc.matchAll(/\('([a-z_.]+)', '((?:[^']|'')*)'\)/g)].map(m => [m[1], m[2].replace(/''/g, "'")])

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

const bazaNoua = (o = {}) => construiesteBaza(PGlite, o)
// Livrarea ca runnerul: plafonul de sesiune ÎNAINTE de BEGIN, marcajele prologului, pasul „înainte” REAL (aprobat sau „-”), opțional pasul „după”
// (manifest „-” = generatorul de manifest) și instrucțiunea finală.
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

// starea obiectelor + datele (pentru „nimic schimbat”); deparsarea cu calea fixă
async function stare(db) {
  await db.exec('BEGIN; SET LOCAL search_path = public, pg_temp;')
  try {
    const s = (await db.query(`SELECT to_regclass('public.probe_oferta_tronsoane') IS NOT NULL AS tabel,
      (SELECT count(*)::int FROM pg_proc WHERE proname = 'fn_probe_oferta_salveaza') AS rpc,
      (SELECT count(*)::int FROM pg_proc WHERE proname IN ('probe_oferta_calc_scos', 'probe_oferte_versiune', 'probe_oferta_tronsoane_scriere_guard')) AS fn_noi,
      (SELECT string_agg(attname::text, ',' ORDER BY attnum) FROM pg_attribute WHERE attrelid = 'public.probe_oferte'::regclass AND attnum > 0 AND NOT attisdropped) AS col_oferte,
      (SELECT string_agg(conname::text, ',' ORDER BY conname) FROM pg_constraint WHERE conrelid = 'public.probe_oferte'::regclass) AS con_oferte,
      (SELECT string_agg(polname::text || '=' || coalesce(pg_get_expr(polqual, polrelid), '-') || '/' || coalesce(pg_get_expr(polwithcheck, polrelid), '-'), ' ; ' ORDER BY polname::text)
         FROM pg_policy WHERE polrelid = 'public.probe_calcule'::regclass) AS pol_calc,
      (SELECT string_agg(polname::text || '=' || coalesce(pg_get_expr(polqual, polrelid), '-') || '/' || coalesce(pg_get_expr(polwithcheck, polrelid), '-'), ' ; ' ORDER BY polname::text)
         FROM pg_policy WHERE polrelid = 'public.probe_oferte'::regclass) AS pol_of,
      (SELECT string_agg(c.relname::text || '.' || t.tgname::text || ':' || t.tgenabled::text, ',' ORDER BY c.relname::text, t.tgname::text) FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid
         WHERE c.relnamespace = 'public'::regnamespace AND NOT t.tgisinternal) AS trig,
      (SELECT count(*)::int FROM public.probe_calcule) AS calcule,
      (SELECT string_agg(id::text || ':' || coalesce(calc_id::text, '-') || ':' || coalesce(client, '-'), ',' ORDER BY id) FROM public.probe_oferte) AS oferte`)).rows[0]
    if (s.tabel) s.tronsoane = (await db.query(`SELECT string_agg(oferta_id::text || ':' || calc_id::text || ':' || ordine::text || ':' || coalesce(eticheta, '-'), ',' ORDER BY oferta_id, ordine) AS l FROM public.probe_oferta_tronsoane`)).rows[0].l
    return s
  } finally { await db.exec('ROLLBACK') }
}
const S = s => JSON.stringify(s)

// ── comportament: helperi ──
async function tx(db, fn) { await db.exec('BEGIN'); try { return await fn() } finally { try { await db.exec('ROLLBACK') } catch { /* închisă */ } } }
const devino = (db, cont, rol = 'authenticated') => db.exec(`SET LOCAL ROLE ${rol}; SELECT set_config('request.jwt.claim.sub', '${cont ? U[cont] : ''}', true);`)
const pg = db => db.exec(`RESET ROLE; SELECT set_config('request.jwt.claim.sub', '', true);`)
async function incearca(db, sql, params = []) {
  await db.exec('SAVEPOINT s')
  try { const r = await db.query(sql, params); await db.exec('RELEASE SAVEPOINT s'); return { ok: true, rows: r.rows } }
  catch (e) { await db.exec('ROLLBACK TO SAVEPOINT s'); return { ok: false, code: e.code, message: e.message } }
}
const SAL = 'SELECT public.fn_probe_oferta_salveaza($1::bigint, $2::bigint, $3::jsonb, $4::jsonb)::text AS id'
const js = v => (v === null || v === undefined) ? null : (typeof v === 'string' ? v : JSON.stringify(v))
// o salvare ca un cont (sau fără JWT: cont null; sau alt rol), în tranzacția curentă, apoi înapoi la postgres; ver = versiunea citită (null = ofertă nouă)
async function salveaza(db, cont, id, antet, tr, ver, rol = 'authenticated') {
  await devino(db, cont, rol)
  const r = await incearca(db, SAL, [id, ver, js(antet), js(tr)])
  await pg(db)
  return r.ok ? { ok: true, id: Number(r.rows[0].id) } : r
}
// versiunea curentă a unei oferte (citită ca postgres = ce ar citi ecranul la deschidere)
const ver = async (db, id) => { const r = (await db.query('SELECT versiune::int AS v FROM public.probe_oferte WHERE id = $1', [id])).rows[0]; return r ? r.v : null }
// calculele care există dintr-o listă de id-uri
const exista = async (db, ids) => (await db.query(`SELECT coalesce(array_agg(id ORDER BY id), '{}')::text AS a FROM public.probe_calcule WHERE id = ANY ($1::bigint[])`, [`{${ids.join(',')}}`])).rows[0].a
// ca un cont: o interogare (savepoint), apoi înapoi la postgres
async function caCont(db, cont, sql, params = [], rol = 'authenticated') { await devino(db, cont, rol); const r = await incearca(db, sql, params); await pg(db); return r }
const numara = async db => (await db.query(`SELECT (SELECT count(*) FROM public.probe_calcule)::int AS c, (SELECT count(*) FROM public.probe_oferte)::int AS o,
    (SELECT count(*) FROM public.probe_oferta_tronsoane)::int AS t,
    (SELECT string_agg(oferta_id::text || ':' || calc_id::text || ':' || ordine::text || ':' || coalesce(eticheta, '-'), ',' ORDER BY oferta_id, ordine) FROM public.probe_oferta_tronsoane) AS lista,
    (SELECT coalesce(string_agg(calc_id::text, ',' ORDER BY calc_id), '-') FROM public.probe_oferta_tronsoane WHERE calc_propriu) AS proprii,
    (SELECT string_agg(id::text || ':' || coalesce(calc_id::text, '-') || ':' || coalesce(client, '-') || ':' || coalesce(created_by::text, '-') || ':v' || versiune::text
       || ':' || proba_lei::text || ':' || status, ',' ORDER BY id) FROM public.probe_oferte) AS oferte`)).rows[0]
// tronsoanele unei oferte: calc_id-urile în ordine + descrierea (fără id-uri: ordine/eticheta/dn/lungime/presiune/config/status/proiect/autor/beneficiar/tronson_id)
//   + p = calc_propriu pe fiecare tronson
async function tronsoane(db, id) {
  const r = (await db.query(`SELECT coalesce(array_agg(t.calc_id ORDER BY t.ordine)::text, '{}') AS ids, coalesce(string_agg(t.calc_propriu::text, ',' ORDER BY t.ordine), '') AS p,
      string_agg(t.ordine::text || '/' || coalesce(t.eticheta, '-') || '/' || c.dn_id::text || '/' || c.lungime_m::text || '/' || c.presiune_bar::text || '/' || c.config_id::text
        || '/' || c.status || '/' || coalesce(c.proiect_id::text, '-') || '/' || coalesce(c.created_by::text, '-') || '/' || coalesce(c.beneficiar_tip, '-') || '/'
        || coalesce(c.tronson_id::text, '-'), ' ; ' ORDER BY t.ordine) AS d
      FROM public.probe_oferta_tronsoane t JOIN public.probe_calcule c ON c.id = t.calc_id WHERE t.oferta_id = $1`, [id])).rows[0]
  return { ids: r.ids === '{}' ? [] : r.ids.slice(1, -1).split(',').map(Number), d: r.d, p: r.p }
}
const oferta = async (db, id) => (await db.query(`SELECT coalesce(calc_id::text, '-') AS calc, nr_oferta, data_oferta::text AS data, client, localitate, distanta_km::text AS km,
    proba_lei::text AS proba, transport_lei::text AS transport, inc_uscare::text AS uscare, status, coalesce(observatii, '-') AS obs, coalesce(created_by::text, '-') AS autor
    FROM public.probe_oferte WHERE id = $1`, [id])).rows[0]

// ── datele probei (scrise de mână; exemplul tichetului: 10″ = DN250 (dn 1) la 36 bar pe LMF100 (config 1, max 50), 12″ = DN300 (dn 2) la 48 bar pe
//    C2B15 (config 2, max 100)) ──
const ANTET = Object.freeze({ nr_oferta: 'PP-2026-010', data_oferta: '2026-11-28', client: 'Client Test', localitate: 'Ploiesti', distanta_km: 12, transport_lei: 300,
  pistonare_lei: 150, uscare_lei: 0, calibrare_lei: 0, proba_lei: 9000, stat_dispozitie_lei: 0, extra_lei: 0, discount_pct: 5, inc_pistonare: true, inc_uscare: false,
  inc_calibrare: false, status: 'draft', observatii: null })
const CALC = (dn, L, P, cfg, extra = {}) => ({ tip_fluid: 'aer', dn_id: dn, lungime_m: L, presiune_bar: P, config_id: cfg, v_conducta_mc: 58.58, v_la_presiune_mc: 2108.9,
  durata_proba_h: 5, durata_pistonare_h: 0.4, durata_total_h: 6, consum_motorina_l: 120, ...extra })
const fara = (o, k) => { const c = { ...o }; delete c[k]; return c }
const T10 = { calc_nou: CALC(1, 1000, 36, 1), eticheta: 'T1 10 inch DN250' }, T12 = { calc_nou: CALC(2, 800, 48, 2), eticheta: 'T2 12 inch DN300' }
const VALID = { calc_nou: CALC(1, 100, 10, 1) }
const BACKFILL = '1:101:1:-,2:102:1:-'
// refuzurile 22023 pe o ofertă nouă (fără nicio scriere): [eticheta, antet, tronsoane]; elementul invalid vine DUPĂ un calcul nou valid acolo unde
// se poate, ca refuzul să dovedească și anularea calculelor deja inserate în același apel
const REFUZURI = [
  ['0 tronsoane', ANTET, []],
  ['21 de tronsoane', ANTET, Array.from({ length: 21 }, (_, i) => ({ calc_nou: CALC(1, 100 + i, 10, 1) }))],
  ['element cu calc_id ȘI calc_nou', ANTET, [VALID, { calc_id: 101, calc_nou: CALC(1, 100, 10, 1) }]],
  ['element fără calc_id și fără calc_nou', ANTET, [VALID, { eticheta: 'gol' }]],
  ['element cu cheie necunoscută', ANTET, [VALID, { calc_id: 101, ordine: 2 }]],
  ['element care nu e obiect', ANTET, [VALID, 101]],
  ['antet: cheie necunoscută (created_by)', { ...ANTET, created_by: U.OWNER }, [VALID]],
  ['antet: cheie necunoscută (calc_id)', { ...ANTET, calc_id: 101 }, [VALID]],
  ['antet: cheie lipsă (observatii)', fara(ANTET, 'observatii'), [VALID]],
  ['antet: cheie lipsă (nr_oferta)', fara(ANTET, 'nr_oferta'), [VALID]],
  ['antet care nu e obiect', '[1]', [VALID]],
  ['tronsoanele nu sunt listă', ANTET, '{"calc_id": 101}'],
  ['calc_nou: cheie necunoscută (proiect_id)', ANTET, [VALID, { calc_nou: CALC(1, 100, 10, 1, { proiect_id: 1 }) }]],
  ['calc_nou: cheie necunoscută (status)', ANTET, [VALID, { calc_nou: CALC(1, 100, 10, 1, { status: 'in_executie' }) }]],
  ['calc_nou: obligatoriu lipsă (durata_total_h)', ANTET, [VALID, { calc_nou: fara(CALC(1, 100, 10, 1), 'durata_total_h') }]],
  ['calc_nou: obligatoriu lipsă (v_conducta_mc)', ANTET, [VALID, { calc_nou: fara(CALC(1, 100, 10, 1), 'v_conducta_mc') }]],
  ['calc_nou: obligatoriu null (v_conducta_mc)', ANTET, [VALID, { calc_nou: CALC(1, 100, 10, 1, { v_conducta_mc: null }) }]],
  ['calc_nou care nu e obiect', ANTET, [VALID, { calc_nou: [1] }]],
  ['același calc_id de două ori', ANTET, [VALID, { calc_id: 101 }, { calc_id: 101 }]],
  ['calc_id text', ANTET, [VALID, { calc_id: '101' }]],
  ['calc_id 0', ANTET, [VALID, { calc_id: 0 }]],
  ['etichetă de 121 de caractere', ANTET, [VALID, { calc_id: 101, eticheta: 'x'.repeat(121) }]],
  ['etichetă număr', ANTET, [VALID, { calc_id: 101, eticheta: 5 }]],
  ['lungime 0', ANTET, [VALID, { calc_nou: CALC(1, 0, 10, 1) }]],
  ['lungime negativă', ANTET, [VALID, { calc_nou: CALC(1, -5, 10, 1) }]],
  ['lungime 100001', ANTET, [VALID, { calc_nou: CALC(1, 100001, 10, 1) }]],
  ['presiune 0', ANTET, [VALID, { calc_nou: CALC(1, 100, 0, 1) }]],
  ['fluid necunoscut', ANTET, [VALID, { calc_nou: CALC(1, 100, 10, 1, { tip_fluid: 'azot' }) }]],
  ['configurație de alt fluid (aer pe pompa de apă)', ANTET, [VALID, { calc_nou: CALC(1, 100, 10, 3) }]],
  ['configurație de alt fluid (apă pe compresor)', ANTET, [VALID, { calc_nou: CALC(3, 100, 10, 1, { tip_fluid: 'apa' }) }]],
  ['presiune peste maximul configurației (51 > 50)', ANTET, [VALID, { calc_nou: CALC(1, 100, 51, 1) }]],
  ['configurație inexistentă', ANTET, [VALID, { calc_nou: CALC(1, 100, 10, 999) }]],
]

async function verifica(db) {
  const ab = []
  const asteapta = (r, cod, ce, re = null) => {
    if (r.ok) ab.push(`${ce}: a trecut (aștepta ${cod})`)
    else if (r.code !== cod || (re && !re.test(r.message))) ab.push(`${ce}: ${r.code} ${r.message} (aștepta ${cod}${re ? ' ' + re : ''})`)
  }
  const reusit = (r, ce) => { if (!r.ok) { ab.push(`${ce}: ${r.code} ${r.message}`); return false } return true }
  const egal = (are, astept, ce) => { if (S(are) !== S(astept)) ab.push(`${ce}: ${S(are)} (aștepta ${S(astept)})`) }
  const nimic = async (n0, ce) => egal(await numara(db), n0, ce + ' (nimic scris)')

  // V1 backfill: ofertele 1 și 2 au câte un tronson (ordine 1, calculul ofertei, fără etichetă); oferta 3 (fără calcul) niciunul
  await tx(db, async () => {
    egal((await numara(db)).lista, BACKFILL, 'V1 backfill')
    const r = await caCont(db, 'OF', `SELECT string_agg(oferta_id::text || ':' || calc_id::text || ':' || ordine::text, ',' ORDER BY oferta_id) AS l FROM public.probe_oferta_tronsoane`)
    egal(r.ok ? r.rows[0].l : r.code, '1:101:1,2:102:1', 'V1 backfill văzut de Ofertare')
  })
  // V2 ofertă nouă cu 2 calcule noi (exemplul tichetului) ca OF; apoi ca OF2 (autorul = apelantul, nu un parametru)
  await tx(db, async () => {
    const r = await salveaza(db, 'OF', null, ANTET, [T10, T12], null)
    if (!reusit(r, 'V2 ofertă nouă')) return
    const t = await tronsoane(db, r.id)
    egal(t.d, `1/T1 10 inch DN250/1/1000/36/1/planificata/-/${U.OF}/-/- ; 2/T2 12 inch DN300/2/800/48/2/planificata/-/${U.OF}/-/-`, 'V2 tronsoanele (calcule noi: fără proiect, planificate, autor OF)')
    if (!(t.ids.length === 2 && t.ids.every(i => i > 1000) && t.ids[0] !== t.ids[1])) ab.push('V2 calculele noi: ' + S(t.ids))
    egal(await oferta(db, r.id), { calc: String(t.ids[0]), nr_oferta: 'PP-2026-010', data: '2026-11-28', client: 'Client Test', localitate: 'Ploiesti', km: '12',
      proba: '9000', transport: '300', uscare: 'false', status: 'draft', obs: '-', autor: U.OF }, 'V2 antetul (calc_id = primul tronson, autor OF)')
    egal([t.p, await ver(db, r.id)], ['true,true', 1], 'V2 calculele noi sunt PROPRII ofertei; versiunea 1')
    const r2 = await salveaza(db, 'OF2', null, { ...ANTET, nr_oferta: 'PP-2026-011' }, [{ calc_id: 101 }], null)
    if (reusit(r2, 'V2 ofertă nouă ca OF2')) {
      egal((await oferta(db, r2.id)).autor, U.OF2, 'V2 autorul = apelantul (OF2)')
      egal((await tronsoane(db, r2.id)).p, 'false', 'V2 calculul ales (101) NU e propriu ofertei')
    }
    // versiune trimisă la o ofertă nouă = 22023, nimic scris
    const n0 = await numara(db)
    asteapta(await salveaza(db, 'OF', null, ANTET, [VALID], 1), '22023', 'V2 ofertă nouă cu versiune', /versiunea citita/)
    await nimic(n0, 'V2 ofertă nouă cu versiune')
  })
  // V3 amestec: calcul existent + calcul nou + calcul existent folosit și de altă ofertă; ordinea din listă = ordine 1..N
  await tx(db, async () => {
    const r = await salveaza(db, 'OF', null, ANTET, [{ calc_id: 103 }, { calc_nou: CALC(3, 500, 20, 1) }, { calc_id: 101, eticheta: '  existent  ' }], null)
    if (!reusit(r, 'V3 amestec')) return
    const t = await tronsoane(db, r.id)
    egal(t.d, `1/-/2/800/36/1/planificata/-/-/-/- ; 2/-/3/500/20/1/planificata/-/${U.OF}/-/- ; 3/existent/1/1000/6/1/planificata/-/-/-/-`, 'V3 tronsoanele (eticheta strânsă)')
    if (!(t.ids[0] === 103 && t.ids[1] > 1000 && t.ids[2] === 101)) ab.push('V3 calc_id-urile: ' + S(t.ids))
    egal([(await oferta(db, r.id)).calc, t.p], ['103', 'false,true,false'], 'V3 calc_id = primul tronson; propriu doar calculul nou')
  })
  // V4 editare cu CAS pe versiune: versiunea citită trece (autorul rămâne, versiunea +1, calc_propriu moștenit, calculul propriu scos = șters);
  //    versiune veche / viitoare = 40001, fără versiune = 22023, ofertă inexistentă = 42501 — nimic scris la refuz
  await tx(db, async () => {
    const r = await salveaza(db, 'OF', null, ANTET, [T10, T12], null)
    if (!reusit(r, 'V4 creare')) return
    const [a, b] = (await tronsoane(db, r.id)).ids
    const e = await salveaza(db, 'OF2', r.id, { ...ANTET, client: 'Client Modificat', observatii: 'editat' }, [{ calc_id: b, eticheta: 'primul acum' }, { calc_id: 101 }, { calc_nou: CALC(1, 300, 10, 1) }], 1)
    if (!reusit(e, 'V4 editare cu versiunea citită')) return
    if (e.id !== r.id) ab.push(`V4 editarea a întors alt id ${e.id}`)
    const t = await tronsoane(db, r.id)
    egal(t.d, `1/primul acum/2/800/48/2/planificata/-/${U.OF}/-/- ; 2/-/1/1000/6/1/planificata/-/-/-/- ; 3/-/1/300/10/1/planificata/-/${U.OF2}/-/-`, 'V4 tronsoanele după editare')
    if (!(t.ids[0] === b && t.ids[1] === 101 && t.ids[2] > b)) ab.push('V4 calc_id-urile după editare: ' + S(t.ids))
    const o = await oferta(db, r.id)
    egal([o.calc, o.client, o.obs, o.autor, await ver(db, r.id)], [String(b), 'Client Modificat', 'editat', U.OF, 2], 'V4 antetul după editare (calc_id = primul, autorul neatins, versiunea 2)')
    egal([t.p, await exista(db, [a, b, 101])], ['true,false,true', `{${[101, b].sort((x, y) => x - y).join(',')}}`],
      'V4 propriu moștenit (b), 101 nepropriu, calculul nou propriu; calculul propriu scos (a) ȘTERS, 101 și b rămân')
    const n0 = await numara(db)
    for (const [ce, v] of [['versiunea veche (1)', 1], ['versiune viitoare (3)', 3], ['versiune 0', 0]]) {
      asteapta(await salveaza(db, 'OF', r.id, ANTET, [{ calc_id: 101 }], v), '40001', `V4 CAS ${ce}`, /modificata intre timp/)
      await nimic(n0, `V4 CAS ${ce}`)
    }
    asteapta(await salveaza(db, 'OF', r.id, ANTET, [{ calc_id: 101 }], null), '22023', 'V4 editare fără versiune', /versiunea citita/)
    await nimic(n0, 'V4 editare fără versiune')
    asteapta(await salveaza(db, 'OF', 999999, ANTET, [{ calc_id: 101 }], 1), '42501', 'V4 ofertă inexistentă', /nu exista sau nu va este accesibila/)
    await nimic(n0, 'V4 ofertă inexistentă')
  })
  // V5 ecranul vechi DUPĂ migrare: INSERT direct cu calc_id (fără rând de tronson; versiunea trimisă ignorată → 1) → editarea cu versiunea 1;
  //    UPDATE direct al ecranului vechi (versiunea trimisă ignorată) → +1 → o fereastră nouă deschisă înainte = 40001; oferta fără calcul
  await tx(db, async () => {
    const v = await caCont(db, 'OF', `INSERT INTO public.probe_oferte (calc_id, nr_oferta, data_oferta, client, status, created_by, versiune) VALUES (103, 'PP-VECHI', DATE '2026-11-28', 'Vechi', 'draft', $1, 7) RETURNING id::text AS id, versiune::int AS v`, [U.OF])
    if (!reusit(v, 'V5 INSERT direct (ecranul vechi)')) return
    const id = Number(v.rows[0].id)
    egal([(await tronsoane(db, id)).ids, v.rows[0].v], [[], 1], 'V5 oferta veche nu are rânduri de tronson; versiunea trimisă (7) ignorată = 1')
    const e = await salveaza(db, 'OF', id, ANTET, [{ calc_id: 103 }, { calc_nou: CALC(2, 50, 5, 2) }], 1)
    if (reusit(e, 'V5 oferta veche editată cu versiunea 1')) {
      const t = await tronsoane(db, id)
      egal(t.d, `1/-/2/800/36/1/planificata/-/-/-/- ; 2/-/2/50/5/2/planificata/-/${U.OF}/-/-`, 'V5 tronsoanele ofertei vechi')
      egal([(await oferta(db, id)).autor, t.p, await ver(db, id)], [U.OF, 'false,true', 2], 'V5 autorul neatins, proprii, versiunea 2')
    }
    const u = await caCont(db, 'OF', `UPDATE public.probe_oferte SET status = 'trimisa', versiune = 2 WHERE id = $1 RETURNING versiune::int AS v`, [id])
    egal(u.ok ? u.rows[0].v : u.code, 3, 'V5 UPDATE direct (ecranul vechi / lista) cu versiune = 2 trimisă: versiunea devine 3 (cea trimisă e ignorată)')
    const n0 = await numara(db)
    asteapta(await salveaza(db, 'OF', id, ANTET, [{ calc_id: 103 }], 2), '40001', 'V5 fereastră deschisă înaintea UPDATE-ului direct', /versiunea 3 in loc de 2/)
    await nimic(n0, 'V5 fereastră deschisă înaintea UPDATE-ului direct')
    const e3 = await salveaza(db, 'OF', 3, ANTET, [{ calc_id: 101 }], 1)
    if (reusit(e3, 'V5 oferta 3 (fără calcul) editată')) egal([(await oferta(db, 3)).calc, (await tronsoane(db, 3)).ids], ['101', [101]], 'V5 oferta 3 după editare')
  })
  // V6 refuzurile 22023, fiecare fără nicio scriere; 20 de tronsoane trec
  for (const [ce, antet, tr] of REFUZURI) {
    await tx(db, async () => {
      const n0 = await numara(db)
      asteapta(await salveaza(db, 'OF', null, antet, tr, null), '22023', `V6 ${ce}`)
      await nimic(n0, `V6 ${ce}`)
    })
  }
  await tx(db, async () => {
    const r = await salveaza(db, 'OF', null, ANTET, Array.from({ length: 20 }, (_, i) => ({ calc_nou: CALC(1, 100 + i, 10, 1), eticheta: `T${i + 1}` })), null)
    if (!reusit(r, 'V6 20 de tronsoane')) return
    const t = await tronsoane(db, r.id)
    egal(t.d.split(' ; ').map(x => x.split('/').slice(0, 4).join('/')), Array.from({ length: 20 }, (_, i) => `${i + 1}/T${i + 1}/1/${100 + i}`), 'V6 20 de tronsoane în ordine')
    egal((await oferta(db, r.id)).calc, String(t.ids[0]), 'V6 20 de tronsoane: calc_id = primul')
  })
  // V7 drepturile
  await tx(db, async () => {
    const n0 = await numara(db)
    for (const [ce, cont, rol] of [['STRAIN (fără Ofertare)', 'STRAIN'], ['TEREN (probe_teren fără Ofertare)', 'TEREN'], ['fără JWT', null]]) {
      asteapta(await salveaza(db, cont, null, ANTET, [VALID], null, rol), '42501', `V7 ${ce} ofertă nouă`, /cere acces la modulul Ofertare/)
      asteapta(await salveaza(db, cont, null, ANTET, [{ calc_id: 101 }], null, rol), '42501', `V7 ${ce} ofertă nouă cu calcul existent`, /cere acces la modulul Ofertare/)
      asteapta(await salveaza(db, cont, 1, ANTET, [{ calc_id: 101 }], 1, rol), '42501', `V7 ${ce} editare`, /cere acces la modulul Ofertare/)
    }
    asteapta(await salveaza(db, 'OF', null, ANTET, [VALID], null, 'anon'), '42501', 'V7 anon (fără EXECUTE)', /permission denied for function fn_probe_oferta_salveaza/)
    await nimic(n0, 'V7 refuzurile de drept')
    // calculul de proiect 201: invizibil pentru OF → garda (pe tronson ȘI pe ofertă); calculul nou din același apel nu rămâne
    asteapta(await salveaza(db, 'OF', null, ANTET, [VALID, { calc_id: 201 }], null), '42501', 'V7 OF cu calculul de proiect 201 pe tronsonul 2', /pt_oferta_calc/)
    asteapta(await salveaza(db, 'OF', null, ANTET, [{ calc_id: 201 }], null), '42501', 'V7 OF cu calculul de proiect 201 pe tronsonul 1', /pt_oferta_calc/)
    asteapta(await salveaza(db, 'OF', 1, ANTET, [{ calc_id: 101 }, { calc_id: 201 }], 1), '42501', 'V7 OF editare cu 201 pe tronsonul 2', /pt_oferta_calc/)
    await nimic(n0, 'V7 calculul invizibil')
    const vede = async (cont, id) => { const r = await caCont(db, cont, `SELECT count(*)::int AS n FROM public.probe_calcule WHERE id = $1`, [id]); return r.ok ? r.rows[0].n : r.code }
    egal([await vede('OF', 201), await vede('TEREN', 201), await vede('STRAIN', 201), await vede('OWNER', 201)], [0, 1, 0, 1], 'V7 cine vede calculul 201 (OF / TEREN / STRAIN / OWNER)')
    // owner-ul poate tot: calculul de proiect + calcul nou, apoi editarea
    const r = await salveaza(db, 'OWNER', null, ANTET, [{ calc_id: 201 }, VALID], null)
    if (reusit(r, 'V7 OWNER ofertă cu calculul 201')) {
      const t = await tronsoane(db, r.id)
      egal([t.ids[0], (await oferta(db, r.id)).autor], [201, U.OWNER], 'V7 OWNER: calc_id 201, autor OWNER')
      reusit(await salveaza(db, 'OWNER', r.id, ANTET, [{ calc_id: t.ids[1] }, { calc_id: 201 }], 1), 'V7 OWNER editare')
      egal((await tronsoane(db, r.id)).ids, [t.ids[1], 201], 'V7 OWNER după editare')
    }
  })
  // V8 citirea extinsă: tronsonul 2 pornit în teren rămâne vizibil prin legătura de tronson; martor: un calcul fără legătură pornit = invizibil;
  //     cu politica permisivă veche scoasă (doar citirea de 20261114a rămâne), aceeași regulă
  await tx(db, async () => {
    const r = await salveaza(db, 'OF', null, ANTET, [T10, T12], null)
    if (!reusit(r, 'V8 creare')) return
    const [a, b] = (await tronsoane(db, r.id)).ids
    await db.query(`UPDATE public.probe_calcule SET status = 'in_executie', beneficiar_tip = 'tert', tert_ref_tip = 'comanda', tert_ref_text = 'CMD-TEST', tert_client = 'Client Test'
      WHERE id = ANY ($1::bigint[])`, [`{${a},${b},103}`])
    const lista = `SELECT coalesce(string_agg(id::text, ',' ORDER BY id), '') AS l FROM public.probe_calcule WHERE id = ANY ($1::bigint[])`
    const v1 = await caCont(db, 'OF', lista, [`{${a},${b},103}`])
    egal(v1.ok ? v1.rows[0].l : v1.code, `${a},${b}`, 'V8 OF vede tronsoanele pornite (prin ofertă și prin tronson), nu și martorul 103')
    await db.exec('DROP POLICY probe_calcule_vechi_toate ON public.probe_calcule')
    const v2 = await caCont(db, 'OF', lista, [`{${a},${b},103}`])
    egal(v2.ok ? v2.rows[0].l : v2.code, `${a},${b}`, 'V8 fără politica permisivă veche: OF vede tot tronsoanele pornite, nu martorul')
    const vt = await caCont(db, 'TEREN', lista, [`{${a},${b},103}`])
    egal(vt.ok ? vt.rows[0].l : vt.code, `103,${a},${b}`, 'V8 TEREN vede toate calculele (probe_teren)')
    const tot = (await db.query(`SELECT count(*)::int AS n FROM public.probe_oferta_tronsoane`)).rows[0].n
    const nt = async (cont, rol) => { const x = await caCont(db, cont, `SELECT count(*)::int AS n FROM public.probe_oferta_tronsoane`, [], rol); return x.ok ? x.rows[0].n : x.code }
    egal([tot, await nt('OF'), await nt('OF2'), await nt('OWNER'), await nt('STRAIN'), await nt('TEREN'), await nt(null), await nt('OF', 'anon')], [4, 4, 4, 4, 0, 0, 0, '42501'],
      'V8 tabelul tronsoanelor: total / OF / OF2 / OWNER / STRAIN / TEREN / fără JWT / anon')
  })
  // V9 gărzile pe tabel (scriere directă PostgREST): spre calculul invizibil = 42501 (garda calculului, întâi); orice altă scriere directă (INSERT,
  //    UPDATE etichetă / calc_propriu / oferta_id, DELETE) = 42501 (garda de scriere, r2) — ca OF, ca OWNER și ca postgres într-o tranzacție care n-a
  //    scris oferta; nimic scris, versiunile neschimbate
  await tx(db, async () => {
    const n0 = await numara(db)
    asteapta(await caCont(db, 'OF', `INSERT INTO public.probe_oferta_tronsoane (oferta_id, calc_id, ordine) VALUES (1, 201, 2) RETURNING id`), '42501', 'V9 INSERT direct spre 201', /pt_oferta_calc/)
    asteapta(await caCont(db, 'OF', `UPDATE public.probe_oferta_tronsoane SET calc_id = 201 WHERE oferta_id = 1 RETURNING id`), '42501', 'V9 UPDATE calc_id direct spre 201', /pt_oferta_calc/)
    const SCR = /tronsoanele se scriu doar prin salvarea ofertei/
    for (const [ce, sql] of [
      ['INSERT spre un calcul vizibil', `INSERT INTO public.probe_oferta_tronsoane (oferta_id, calc_id, ordine) VALUES (1, 103, 2) RETURNING id`],
      ['INSERT cu calc_propriu', `INSERT INTO public.probe_oferta_tronsoane (oferta_id, calc_id, ordine, calc_propriu) VALUES (1, 103, 2, true) RETURNING id`],
      ['UPDATE etichetă', `UPDATE public.probe_oferta_tronsoane SET eticheta = 'x' WHERE oferta_id = 2 RETURNING id`],
      ['UPDATE calc_propriu', `UPDATE public.probe_oferta_tronsoane SET calc_propriu = true WHERE oferta_id = 2 RETURNING id`],
      ['UPDATE oferta_id', `UPDATE public.probe_oferta_tronsoane SET oferta_id = 3 WHERE oferta_id = 2 RETURNING id`],
      ['DELETE', `DELETE FROM public.probe_oferta_tronsoane WHERE oferta_id = 2 RETURNING id`],
    ]) {
      asteapta(await caCont(db, 'OF', sql), '42501', `V9 ${ce} (OF)`, SCR)
      asteapta(await caCont(db, 'OWNER', sql), '42501', `V9 ${ce} (OWNER)`, SCR)
      asteapta(await incearca(db, sql), '42501', `V9 ${ce} (postgres, oferta nescrisă în tranzacție)`, SCR)
    }
    await nimic(n0, 'V9 gărzile')
    // martor: postgres care a scris oferta în ACEEAȘI tranzacție poate scrie tronsonul (calea RPC-ului, fără RPC) — garda nu ține de rol
    const m = await incearca(db, `WITH u AS (UPDATE public.probe_oferte SET observatii = 'martor' WHERE id = 2 RETURNING id) SELECT count(*)::int AS n FROM u`)
    const mi = await incearca(db, `UPDATE public.probe_oferta_tronsoane SET eticheta = 'martor' WHERE oferta_id = 2 RETURNING id`)
    egal([m.ok && m.rows[0].n, mi.ok && mi.rows.length], [1, 1], 'V9 martor: după scrierea ofertei în aceeași tranzacție, tronsonul se poate scrie')
    // mutarea unui tronson DE LA o ofertă nescrisă (1) LA oferta scrisă (2): ambele oferte trebuie scrise → 42501
    asteapta(await incearca(db, `UPDATE public.probe_oferta_tronsoane SET oferta_id = 2, ordine = 5 WHERE oferta_id = 1 RETURNING id`), '42501',
      'V9 mutarea tronsonului de la oferta nescrisă la cea scrisă', SCR)
  })
  // V10 contactul pe baza FĂRĂ coloanele 20261215b: 42703 cu numele coloanei, nimic scris
  await tx(db, async () => {
    const n0 = await numara(db)
    asteapta(await salveaza(db, 'OF', null, { ...ANTET, client_contact_nume: 'Ion Pop' }, [VALID], null), '42703', 'V10 contact fără coloane (ofertă nouă)', /client_contact_nume/)
    asteapta(await salveaza(db, 'OF', 1, { ...ANTET, client_contact_email: 'a@b.ro' }, [{ calc_id: 101 }], 1), '42703', 'V10 contact fără coloane (editare)', /client_contact_nume/)
    await nimic(n0, 'V10 contact fără coloane')
  })
  // V11 contactul pe baza CU coloanele: se scrie doar dacă e trimis
  await tx(db, async () => {
    await db.exec('ALTER TABLE public.probe_oferte ADD COLUMN client_contact_nume text, ADD COLUMN client_contact_telefon text, ADD COLUMN client_contact_email text')
    const contact = async id => Object.values((await db.query(`SELECT coalesce(client_contact_nume, '-') AS n, coalesce(client_contact_telefon, '-') AS t, coalesce(client_contact_email, '-') AS e FROM public.probe_oferte WHERE id = $1`, [id])).rows[0])
    const C = { client_contact_nume: 'Ion Pop', client_contact_telefon: '0700000000', client_contact_email: 'ion@exemplu.ro' }
    const r = await salveaza(db, 'OF', null, { ...ANTET, ...C }, [VALID], null)
    if (!reusit(r, 'V11 ofertă nouă cu contact')) return
    egal(await contact(r.id), ['Ion Pop', '0700000000', 'ion@exemplu.ro'], 'V11 contactul scris')
    const t = (await tronsoane(db, r.id)).ids
    // contactul se scrie cu un UPDATE separat în RPC → oferta nouă cu contact are deja versiunea 2 (versiunea doar crește, valoarea nu contează)
    egal(await ver(db, r.id), 2, 'V11 oferta nouă cu contact: versiunea 2 (INSERT + UPDATE-ul contactului)')
    reusit(await salveaza(db, 'OF', r.id, { ...ANTET, client: 'Alt client' }, [{ calc_id: t[0] }], 2), 'V11 editare fără cheile de contact')
    egal(await contact(r.id), ['Ion Pop', '0700000000', 'ion@exemplu.ro'], 'V11 contactul neatins de o editare fără chei')
    reusit(await salveaza(db, 'OF', r.id, { ...ANTET, client_contact_nume: 'Maria', client_contact_telefon: null, client_contact_email: 'm@exemplu.ro' }, [{ calc_id: t[0] }], 3), 'V11 editare cu contact')
    egal(await contact(r.id), ['Maria', '-', 'm@exemplu.ro'], 'V11 contactul schimbat')
    const r2 = await salveaza(db, 'OF', null, ANTET, [VALID], null)
    if (reusit(r2, 'V11 ofertă nouă fără contact')) egal(await contact(r2.id), ['-', '-', '-'], 'V11 fără chei: contactul gol')
  })
  // V12 ștergerea ofertei = CASCADE pe tronsoane (ca postgres și ca OF, ecranul de azi)
  await tx(db, async () => {
    await db.exec('DELETE FROM public.probe_oferte WHERE id = 1')
    const d = await caCont(db, 'OF', 'DELETE FROM public.probe_oferte WHERE id = 2 RETURNING id')
    egal([d.ok && d.rows.length, (await numara(db)).t], [1, 0], 'V12 DELETE ofertă (postgres / OF) = CASCADE pe tronsoane')
  })
  // V13 (r2, P2) calculele PROPRII scoase din ofertă: șters doar calculul creat de ofertă, nefolosit în altă parte, nepreluat în Execuție, nereferit;
  //     calculul ALES (nepropriu) rămâne; propriu moștenit peste mai multe salvări; apelul direct al funcției de scoatere = 42501, nimic scris
  await tx(db, async () => {
    const r = await salveaza(db, 'OF', null, ANTET, [...Array.from({ length: 10 }, (_, i) => ({ calc_nou: CALC(1, 100 * (i + 1), 10, 1) })), { calc_id: 103 }], null)
    if (!reusit(r, 'V13 creare (10 calcule proprii + 103 ales)')) return
    const [k1, k2, k3, k4, k5, k6, k7, k8, k9, k10] = (await tronsoane(db, r.id)).ids
    // a doua salvare păstrează tot (proprii moșteniți), cu altă ordine
    reusit(await salveaza(db, 'OF', r.id, ANTET, [{ calc_id: 103 }, ...[k10, k9, k8, k7, k6, k5, k4, k3, k2, k1].map(c => ({ calc_id: c }))], 1), 'V13 re-salvare cu altă ordine')
    egal((await tronsoane(db, r.id)).p, 'false' + ',true'.repeat(10), 'V13 calc_propriu moștenit după re-salvare (103 rămâne nepropriu)')
    // k2 ales și de altă ofertă; k3 preluat în Execuție (pornit); (r4) referințe REALE din teren / Execuție, scrise ca postgres (= probe_teren_scrie):
    //   k4 doar în jurnal (ON DELETE CASCADE: ștergerea ar pierde jurnalul), k6 în poze, k7 în utilaje, k8 în registrul operațiilor (NO ACTION),
    //   k9 = calc_id-ul unei oferte scrise de ecranul VECHI, fără rând de tronson (ON DELETE SET NULL: ștergerea ar goli legătura); k5, k10 liberi
    //   (executie_probe_etape nu poate referi un calcul propriu: cheia e pe (id, proiect_id), iar calculul propriu are proiect_id NULL)
    const alta = await salveaza(db, 'OF2', null, { ...ANTET, nr_oferta: 'PP-ALTA' }, [{ calc_id: k2 }], null)
    reusit(alta, 'V13 altă ofertă cu k2')
    await db.query(`UPDATE public.probe_calcule SET status = 'in_executie' WHERE id = $1`, [k3])
    await db.query(`INSERT INTO public.probe_log_executie (calc_id, ora_citire, presiune_citita_bar, intarziata, cheie, creat_de, operator_id, observatii)
      VALUES ($1, now(), 6, false, 'V13-LOG', $2, $2, 'V13')`, [k4, U.OF])
    await db.query(`INSERT INTO public.probe_teren_poze (calc_id, poza_path, cheie) VALUES ($1, 'v13/poza.jpg', 'V13-POZA')`, [k6])
    await db.query(`INSERT INTO public.probe_exec_utilaje (calc_id, rol, creat_de) VALUES ($1, 'compresor', $2)`, [k7, U.OF])
    await db.query(`INSERT INTO public.probe_teren_operatii (cheie, calc_id, actiune, continut, rezultat, creat_de) VALUES ('V13-OP', $1, 'citire', '{}', '{}', $2)`, [k8, U.OF])
    const veche = Number((await db.query(`INSERT INTO public.probe_oferte (calc_id, nr_oferta, client) VALUES ($1, 'PP-VECHE', 'Ecran vechi') RETURNING id`, [k9])).rows[0].id)
    const refs = async () => (await db.query(`SELECT (SELECT count(*) FROM public.probe_log_executie WHERE calc_id = $1)::int AS log,
        (SELECT count(*) FROM public.probe_teren_poze WHERE calc_id = $2)::int AS poze, (SELECT count(*) FROM public.probe_exec_utilaje WHERE calc_id = $3)::int AS utilaje,
        (SELECT count(*) FROM public.probe_teren_operatii WHERE calc_id = $4)::int AS op, (SELECT calc_id::int FROM public.probe_oferte WHERE id = $5) AS veche`, [k4, k6, k7, k8, veche])).rows[0]
    // scoase toate în afară de k1: rămân 103 (nepropriu), k2 (altă ofertă), k3 (Execuție), k4 / k6 / k7 / k8 (referite), k9 (oferta veche); ȘTERSE k5, k10
    const e = await salveaza(db, 'OF', r.id, ANTET, [{ calc_id: k1 }], 2)
    if (reusit(e, 'V13 scoaterea a 10 tronsoane')) {
      egal(await exista(db, [103, k1, k2, k3, k4, k5, k6, k7, k8, k9, k10]), `{103,${k1},${k2},${k3},${k4},${k6},${k7},${k8},${k9}}`,
        'V13 șterse doar k5, k10 (proprii, liberi); rămân 103 (ales), k2 (altă ofertă), k3 (Execuție), k4 (jurnal), k6 (poze), k7 (utilaje), k8 (operații), k9 (ofertă veche), k1')
      egal(await refs(), { log: 1, poze: 1, utilaje: 1, op: 1, veche: k9 }, 'V13 referințele neatinse: jurnalul NU s-a șters în cascadă, oferta veche își păstrează calc_id-ul')
      const t = await tronsoane(db, r.id)
      egal([t.ids, t.p, await ver(db, r.id)], [[k1], 'true', 3], 'V13 lista rămasă (k1 propriu), versiunea 3')
    }
    // k2 scos din cealaltă ofertă: acolo NU e propriu → rămâne
    reusit(await salveaza(db, 'OF2', alta.id, { ...ANTET, nr_oferta: 'PP-ALTA' }, [{ calc_id: 101 }], 1), 'V13 cealaltă ofertă renunță la k2')
    egal(await exista(db, [k2]), `{${k2}}`, 'V13 k2 rămâne (nu era propriu celeilalte oferte)')
  })
  // V13b apelul DIRECT al funcției de scoatere (PostgREST: o cerere = o tranzacție care NU a scris oferta) = 42501 (garda de scriere), nimic scris;
  //      pe un calcul nepropriu = 22023; fără Ofertare / anon = 42501. Oferta se creează într-o tranzacție CONFIRMATĂ (ca în producție), apoi se șterge.
  {
    await db.exec('BEGIN')
    const r = await salveaza(db, 'OF', null, { ...ANTET, nr_oferta: 'PP-V13B' }, [{ calc_nou: CALC(1, 600, 10, 1) }], null)
    await db.exec('COMMIT')
    if (reusit(r, 'V13b creare confirmată')) {
      const [k] = (await tronsoane(db, r.id)).ids
      await tx(db, async () => {
        const n0 = await numara(db)
        asteapta(await caCont(db, 'OF', `SELECT public.probe_oferta_calc_scos($1, $2)`, [r.id, k]), '42501', 'V13b apel direct pe calculul propriu', /tronsoanele se scriu doar prin salvarea ofertei/)
        asteapta(await caCont(db, 'OWNER', `SELECT public.probe_oferta_calc_scos($1, $2)`, [r.id, k]), '42501', 'V13b apel direct ca OWNER', /tronsoanele se scriu doar prin salvarea ofertei/)
        asteapta(await caCont(db, 'OF', `SELECT public.probe_oferta_calc_scos($1, $2)`, [1, 101]), '22023', 'V13b apel direct pe un calcul nepropriu', /nu e un calcul propriu/)
        asteapta(await caCont(db, 'STRAIN', `SELECT public.probe_oferta_calc_scos($1, $2)`, [r.id, k]), '42501', 'V13b apel direct fără Ofertare', /cere acces la modulul Ofertare/)
        asteapta(await caCont(db, 'OF', `SELECT public.probe_oferta_calc_scos($1, $2)`, [r.id, k], 'anon'), '42501', 'V13b anon (fără EXECUTE)', /permission denied for function probe_oferta_calc_scos/)
        // scrierea directă pe tronsoanele unei oferte confirmate (nescrisă în tranzacție) = 42501 și ca OF
        asteapta(await caCont(db, 'OF', `UPDATE public.probe_oferta_tronsoane SET calc_propriu = false WHERE oferta_id = $1 RETURNING id`, [r.id]), '42501', 'V13b UPDATE direct calc_propriu', /tronsoanele se scriu doar prin salvarea ofertei/)
        await nimic(n0, 'V13b apelurile directe')
        egal(await exista(db, [k]), `{${k}}`, 'V13b calculul neatins de apelurile directe')
      })
      // curățenia (confirmată): oferta (CASCADE pe tronson) și calculul ei
      await db.exec(`BEGIN; DELETE FROM public.probe_oferte WHERE id = ${r.id}; DELETE FROM public.probe_calcule WHERE id = ${k}; COMMIT;`)
    }
  }
  // V13c (r4) o cheie străină NOUĂ spre probe_calcule, apărută după livrare (alt modul, ON DELETE CASCADE): niciun calcul propriu nu se mai șterge
  //      (nici cel liber, nici cel referit de tabelul nou), rândul tabelului nou rămâne; salvarea reușește
  await tx(db, async () => {
    const r = await salveaza(db, 'OF', null, { ...ANTET, nr_oferta: 'PP-V13C' }, [{ calc_nou: CALC(1, 110, 10, 1) }, { calc_nou: CALC(1, 120, 10, 1) }, { calc_nou: CALC(1, 130, 10, 1) }], null)
    if (!reusit(r, 'V13c creare')) return
    const [q1, q2, q3] = (await tronsoane(db, r.id)).ids
    await db.exec(`CREATE TABLE public.zz_nou (calc_id bigint REFERENCES public.probe_calcule (id) ON DELETE CASCADE); INSERT INTO public.zz_nou VALUES (${q2})`)
    if (reusit(await salveaza(db, 'OF', r.id, { ...ANTET, nr_oferta: 'PP-V13C' }, [{ calc_id: q1 }], 1), 'V13c scoaterea cu o cheie străină nouă')) {
      egal([await exista(db, [q1, q2, q3]), Number((await db.query('SELECT count(*) FROM public.zz_nou')).rows[0].count), (await tronsoane(db, r.id)).ids],
        [`{${q1},${q2},${q3}}`, 1, [q1]], 'V13c schema cheilor schimbată: q2 (referit de tabelul nou) și q3 (liber) păstrate, rândul nou neatins, tronsoanele scoase')
    }
  })
  // V13d (r4) salvarea într-o tranzacție REPEATABLE READ (instantaneu vechi): calculul propriu scos e păstrat, nu șters
  {
    await db.exec('BEGIN ISOLATION LEVEL REPEATABLE READ')
    try {
      const r = await salveaza(db, 'OF', null, { ...ANTET, nr_oferta: 'PP-V13D' }, [{ calc_nou: CALC(1, 140, 10, 1) }, { calc_nou: CALC(1, 150, 10, 1) }], null)
      if (reusit(r, 'V13d creare (REPEATABLE READ)')) {
        const [q1, q2] = (await tronsoane(db, r.id)).ids
        if (reusit(await salveaza(db, 'OF', r.id, { ...ANTET, nr_oferta: 'PP-V13D' }, [{ calc_id: q1 }], 1), 'V13d scoaterea (REPEATABLE READ)'))
          egal([await exista(db, [q1, q2]), (await tronsoane(db, r.id)).ids], [`{${q1},${q2}}`, [q1]], 'V13d REPEATABLE READ: q2 scos din ofertă, dar păstrat')
      }
    } finally { await db.exec('ROLLBACK') }
  }
  // V14 (r2, P1) două „ferestre” pe aceeași ofertă: A și B citesc versiunea 1; B salvează (preț); A salvează (status, etichetă) cu versiunea 1 = 40001,
  //     nimic scris (prețul lui B rămâne); A reîncarcă (versiunea 2) și salvează → modificările ei, versiunea 3; același tronson, altă etichetă = tot 40001
  await tx(db, async () => {
    const r = await salveaza(db, 'OF', null, ANTET, [T10, T12], null)
    if (!reusit(r, 'V14 creare')) return
    const ids = (await tronsoane(db, r.id)).ids
    const vA = await ver(db, r.id), vB = await ver(db, r.id)
    reusit(await salveaza(db, 'OF2', r.id, { ...ANTET, proba_lei: 12345 }, ids.map(c => ({ calc_id: c })), vB), 'V14 fereastra B salvează prețul')
    const n0 = await numara(db)
    asteapta(await salveaza(db, 'OF', r.id, { ...ANTET, status: 'trimisa' }, ids.map((c, i) => ({ calc_id: c, eticheta: 'A' + i })), vA), '40001', 'V14 fereastra A cu versiunea veche')
    await nimic(n0, 'V14 fereastra A cu versiunea veche')
    egal([(await oferta(db, r.id)).proba, (await oferta(db, r.id)).status], ['12345', 'draft'], 'V14 prețul lui B rămâne, statusul lui A nu s-a scris')
    const vA2 = await ver(db, r.id)
    reusit(await salveaza(db, 'OF', r.id, { ...ANTET, proba_lei: 12345, status: 'trimisa' }, ids.map((c, i) => ({ calc_id: c, eticheta: 'A' + i })), vA2), 'V14 A după reîncărcare')
    egal([vA2, await ver(db, r.id), (await oferta(db, r.id)).status, (await tronsoane(db, r.id)).d.split(' ; ').map(x => x.split('/')[1])], [2, 3, 'trimisa', ['A0', 'A1']],
      'V14 după reîncărcare: versiunea 2 → 3, statusul și etichetele lui A scrise')
    const n1 = await numara(db)
    asteapta(await salveaza(db, 'OF2', r.id, ANTET, ids.map((c, i) => ({ calc_id: c, eticheta: 'B' + i })), 2), '40001', 'V14 aceleași tronsoane, doar altă etichetă, versiune veche')
    await nimic(n1, 'V14 doar etichetă, versiune veche')
  })
  return ab
}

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
}

// deparsarea politicilor exact ca în migrare (aceeași expresie), cu calea fixă
const DEPARSARE = `SELECT c.relname::text || '.' || p.polname::text AS nume,
    p.polcmd::text || '|' || CASE WHEN p.polpermissive THEN 'permisiva' ELSE 'restrictiva' END || '|'
    || (SELECT array_agg(pg_get_userbyid(x) ORDER BY pg_get_userbyid(x))::text FROM unnest(p.polroles) x) || '|'
    || regexp_replace(coalesce(pg_get_expr(p.polqual, p.polrelid), '-') || '|' || coalesce(pg_get_expr(p.polwithcheck, p.polrelid), '-'), '[[:space:]]+', ' ', 'g') AS def
  FROM pg_policy p JOIN pg_class c ON c.oid = p.polrelid
  WHERE c.relname IN ('probe_oferte', 'probe_calcule', 'probe_oferta_tronsoane') AND c.relnamespace = 'public'::regnamespace
    AND (c.relname <> 'probe_calcule' OR p.polname LIKE 'probe\\_calc\\_teren\\_%') ORDER BY 1`
const deparsate = async db => { await db.exec('BEGIN; SET LOCAL search_path = public, pg_temp;'); try { return (await db.query(DEPARSARE)).rows.map(r => [r.nume, r.def]) } finally { await db.exec('ROLLBACK') } }

console.log('1. amprentele și textele scrise în migrare / revenire = calculate')
{
  const db = await bazaNoua()
  const mGarda = md5(corpIntre(M1114, 'CREATE FUNCTION public.probe_teren_oferta_guard()', '$pt_oferta_guard_20261114a$'))
  const mAcces = md5(corpIntre(M0912, 'CREATE OR REPLACE FUNCTION public.fn_are_acces_ofertare()', '$fn$'))
  const bz = (await db.query(`SELECT (SELECT md5(replace(prosrc, chr(13), '')) FROM pg_proc WHERE oid = 'public.probe_teren_oferta_guard()'::regprocedure) AS g,
      (SELECT md5(replace(prosrc, chr(13), '')) FROM pg_proc WHERE oid = 'public.fn_are_acces_ofertare()'::regprocedure) AS a`)).rows[0]
  ok(mGarda === '808d9051039b29a66f493afd6f166dac' && bz.g === mGarda && MIG.split(`'${mGarda}'`).length === 3,
    `garda din 20261114a: md5 corpului (text, fără CR) = ${mGarda} = baza; migrarea îl verifică în $pre$ (+ mesaj) și în $post$`)
  ok(mAcces === '429d28e2a61fb24c8009d67050c16c85' && bz.a === mAcces && MIG.split(`'${mAcces}'`).length === 3,
    `fn_are_acces_ofertare din 20260912: md5 corpului = ${mAcces} = baza; verificat în $pre$ și în $post$`)
  ok(MIG.includes(`(corp md5 ${mGarda},`) && MIG.includes(`(corp md5 ${mAcces},`), 'mesajele de refuz numesc aceleași amprente')
  // politicile: blocurile identice în migrare și revenire; egale cu deparsarea reală înainte (20261114a) și după (20270118a)
  const b14m = blocPolitici(MIG, '20261114a'), b14r = blocPolitici(REV, '20261114a'), b18m = blocPolitici(MIG, '20270118a'), b18r = blocPolitici(REV, '20270118a')
  ok(b14m === b14r && b18m === b18r && intrari(b14m).length === 9 && intrari(b18m).length === 13,
    'blocurile „-- >>> POLITICI 20261114a” (9) și „20270118a” (13) sunt identice în migrare și revenire')
  const inainte = await deparsate(db)
  ok(S(inainte) === S(intrari(b14m)), 'blocul POLITICI 20261114a = deparsarea politicilor REALE (20261004b + 20261114a) pe baza dinainte')
  const a = await livreaza(db, MIG)
  ok(a.ok, 'aplicarea (pentru amprentele de după)' + (a.ok ? '' : ': ' + a.eroare))
  ok(S(await deparsate(db)) === S(intrari(b18m)), 'blocul POLITICI 20270118a = deparsarea după aplicare')
  // corp_md5 din revenire = corpul fiecărei funcții noi din migrare = baza (r2: 4 funcții, câte un bloc DETALIU)
  const FUNCTII = [['salveaza', 'fn_probe_oferta_salveaza', '$f$'], ['calc_scos', 'probe_oferta_calc_scos', '$s$'], ['versiune', 'probe_oferte_versiune', '$v$'],
    ['scriere_guard', 'probe_oferta_tronsoane_scriere_guard', '$g$']]
  for (const [bloc, nume, tag] of FUNCTII) {
    const c = md5(corpIntre(MIG, `CREATE FUNCTION public.${nume}(`, tag))
    const b = (await db.query(`SELECT md5(replace(prosrc, chr(13), '')) AS m FROM pg_proc WHERE proname = $1`, [nume])).rows[0]?.m
    const det = REV.slice(REV.indexOf(`-- DETALIU-START ${bloc}\n`), REV.indexOf(`-- DETALIU-END ${bloc}\n`))
    ok(c === b && det.includes(`'corp_md5', '${c}'`) && (det.match(/'corp_md5', '[0-9a-f]{32}'/g) || []).length === 1, `revenirea: corp_md5 ${nume} = textul migrării = baza (${c})`)
  }
  ok((REV.match(/'corp_md5', '[0-9a-f]{32}'/g) || []).length === 4 && !REV.includes("'corp_md5', '00000000000000000000000000000000'"), 'revenirea: exact 4 amprente de corp, niciuna provizorie')
  await db.close()
  // ALTER POLICY din revenire = expresiile USING ale CREATE POLICY din 20261114a (textual)
  for (const p of ['citire', 'filtru']) {
    const cr = linie(M1114, `CREATE POLICY probe_calc_teren_${p} ON public.probe_calcule `), al = linie(REV, `ALTER POLICY probe_calc_teren_${p} ON public.probe_calcule `)
    const u1 = cr.slice(cr.indexOf(' USING (') + 7, -1), u2 = al.slice(al.indexOf(' USING (') + 7, -1)
    ok(u1 === u2 && cr.endsWith(';') && al.endsWith(';') && !cr.includes('WITH CHECK'), `revenirea: USING-ul lui probe_calc_teren_${p} = textul din 20261114a`)
  }
  // (r4) cheile străine: lista din probe_oferta_calc_scos = cea din postcondiție = cele 6 din preflight + cheia tronsoanelor; cele 6 = schema reală dată
  //   de coordonator (28.11.2026), scrisă aici de mână (L25)
  {
    const liste = [...MIG.matchAll(/     IS DISTINCT FROM '(public\.executie_probe_etape\.[^']+)' THEN\n/g)].map(m => m[1])
    const a = MIG.indexOf('      -- >>> CHEI 20270118a\n'), z = MIG.indexOf('      -- <<< CHEI 20270118a\n')
    const pre = intrari(MIG.slice(a, z)).map(([n, d]) => `${n}=${d}`)
    const REALE = ['public.executie_probe_etape.executie_probe_etape_calc_fk=probe_calc_id,proiect_id>id,proiect_id:n:probe_calc_id:nedeferabila',
      'public.probe_exec_utilaje.probe_exec_utilaje_calc_id_fkey=calc_id>id:a:-:nedeferabila', 'public.probe_log_executie.probe_log_executie_calc_id_fkey=calc_id>id:c:-:nedeferabila',
      'public.probe_oferte.probe_oferte_calc_id_fkey=calc_id>id:n:-:nedeferabila', 'public.probe_teren_operatii.probe_teren_operatii_calc_id_fkey=calc_id>id:a:-:nedeferabila',
      'public.probe_teren_poze.probe_teren_poze_calc_id_fkey=calc_id>id:a:-:nedeferabila']
    const toate = [...REALE, 'public.probe_oferta_tronsoane.probe_oferta_tronsoane_calc_id_fkey=calc_id>id:a:-:nedeferabila'].sort().join(', ')
    ok(liste.length === 2 && liste[0] === liste[1] && liste[0] === toate && S(pre) === S(REALE),
      `cheile străine: lista funcției = postcondiția = preflight (6 reale) + tronsoanele (${liste.length} liste, ${pre.length} în preflight)`)
    const db2 = await bazaNoua()
    await livreaza(db2, MIG)
    const real = (await db2.query(`SELECT string_agg(k.n, ', ' ORDER BY k.n COLLATE "C") AS l FROM (SELECT ns.nspname || '.' || rr.relname || '.' || ck.conname AS n
        FROM pg_constraint ck JOIN pg_class rr ON rr.oid = ck.conrelid JOIN pg_namespace ns ON ns.oid = rr.relnamespace WHERE ck.contype = 'f' AND ck.confrelid = 'public.probe_calcule'::regclass) k`)).rows[0]
    ok(real.l ===toate.split(', ').map(x => x.split('=')[0]).join(', '), 'schema falsă (după aplicare): exact cele 7 chei străine spre probe_calcule')
    await db2.close()
  }
  const L1 = 'LOCK TABLE public.probe_calcule IN ACCESS EXCLUSIVE MODE NOWAIT;', L2 = 'LOCK TABLE public.probe_oferte IN ACCESS EXCLUSIVE MODE NOWAIT;'
  ok(MIG.split(L1).length === 2 && MIG.split(L2).length === 2 && MIG.indexOf('DO $lock$') > MIG.indexOf('END $pre$;') && MIG.indexOf('END $lock$;') < MIG.indexOf('DO $stare$')
    && MIG.indexOf('END $stare$;') < MIG.indexOf('CREATE TABLE public.probe_oferta_tronsoane')
    && REV.split(L1).length === 2 && REV.indexOf(L1) < REV.indexOf(L2) && REV.indexOf('LOCK TABLE public.probe_oferta_tronsoane IN ACCESS EXCLUSIVE MODE NOWAIT;') < REV.indexOf('DO $stare$'),
  'lock-urile (NOWAIT; probe_calcule → probe_oferte [→ tronsoane]) vin ÎNAINTEA verificărilor de stare, în migrare și în revenire (L14, L06)')
}

console.log('2. comportamentul după aplicare (conturi, refuzuri, drepturi, citirea extinsă, garda, contactul)')
{
  const db = await bazaNoua()
  const a = await livreaza(db, MIG)
  ok(a.ok && a.note.some(n => /^AMPRENTA_GLOBALA_CITITA inainte: [0-9a-f]{32}/.test(n)) && a.note.some(n => /^20270118a: lock la \d+ ms de la BEGIN \(1 incercari/.test(n))
    && a.note.some(n => n === '20270118a: oferte existente 3, cu calcul 2 (primesc cate un tronson), fara calcul 1') && a.note.some(n => /^20270118a: backfill 2 tronsoane;/.test(n)),
  'migrarea se aplică (pasul „înainte” real; lock din prima; 3 oferte, 2 cu calcul → 2 tronsoane)' + (a.ok ? '' : ': ' + a.eroare))
  const ab = await verifica(db)
  ab.forEach(x => console.log('     ' + x))
  ok(ab.length === 0, `verificările de comportament (${REFUZURI.length} refuzuri 22023, ${ab.length} abateri)`)
  const re = await livreaza(db, MIG)
  ok(!re.ok && /reaplicare/.test(re.eroare), 'reaplicarea = refuz: ' + (re.eroare || 'APLICAT').slice(0, 100))
  await db.close()
}

console.log('3. livrarea L15 v2 completă: manifestul (ROLLBACK) = lista revizuită; livrarea aprobată + garda finală; refuzurile runnerului; dry-run')
const listaObiecte = text => text.split('\n').filter(l => l && !l.startsWith('#')).map(l => l.split('\t').slice(0, 3).join('\t')).sort()
{
  const b = await bazaNoua()
  const s0 = await stare(b)
  const g = await livreaza(b, MIG, { manifest: '-', final: 'ROLLBACK' })
  const G = (g.note.map(m => m.match(/^AMPRENTA_GLOBALA_CITITA inainte: ([0-9a-f]{32})/)).find(Boolean) || [])[1]
  const manifest = g.note.filter(m => m.startsWith('L15_DIF ')).map(m => m.slice('L15_DIF '.length)).join('\n') + '\n'
  const total = Number((g.note.map(m => m.match(/^L15_DIF_TOTAL (\d+) /)).find(Boolean) || [])[1])
  const fara18 = listaObiecte(manifest).filter(x => !/_not_null\t/.test(x))
  ok(g.ok && G && total === listaObiecte(manifest).length && S(await stare(b)) === S(s0),
    `generatorul de manifest: GLOBAL ${G}, ${total} diferențe anunțate = rândurile tipărite; ROLLBACK, starea neschimbată` + (g.ok ? '' : ': ' + g.eroare))
  if (process.argv.includes('--scrie-obiecte')) writeFileSync(join(ROOT, F_OBIECTE),
    `# 20270118a: obiectele din manifestul L15 v2 (familie TAB eticheta TAB operatie), fara amprente; PG17 (constrangerile NOT NULL ale PG18 scoase)\n` + fara18.join('\n') + '\n')
  const revizuit = existsSync(join(ROOT, F_OBIECTE)) ? listaObiecte(citeste(F_OBIECTE)) : []
  const lipsa = revizuit.filter(x => !fara18.includes(x)), plus = fara18.filter(x => !revizuit.includes(x))
  ok(!lipsa.length && !plus.length, `manifestul generat (${fara18.length} obiecte) = lista revizuită ${F_OBIECTE}; lipsă [${lipsa.join(' | ')}] în plus [${plus.join(' | ')}]`)
  // L25: lista așteptată scrisă aici, independent de fișier și de generator
  const T = 'public.probe_oferta_tronsoane'
  const FK_C = 'probe_oferta_tronsoane_calc_id_fkey', FK_O = 'probe_oferta_tronsoane_oferta_id_fkey'
  const ASTEPTATE = [
    ...['calc_id', 'calc_propriu', 'created_at', 'eticheta', 'id', 'oferta_id', 'ordine'].map(c => `coloana\tcoloana ${T}.${c}\tcreat`),
    // r2: versiunea ofertei (coloana + CHECK + trigger + funcție), garda de scriere a tronsoanelor, scoaterea calculelor proprii
    'coloana\tcoloana public.probe_oferte.versiune\tcreat',
    'constrangere\tconstrangere tabel public.probe_oferte.probe_oferte_versiune_ck\tcreat',
    'functie\tfunctie public.probe_oferte_versiune()\tcreat',
    'functie\tfunctie public.probe_oferta_tronsoane_scriere_guard()\tcreat',
    'functie\tfunctie public.probe_oferta_calc_scos(bigint,bigint)\tcreat',
    'trigger\ttrigger public.probe_oferte.probe_oferte_versiune\tcreat',
    `trigger\ttrigger ${T}.probe_oferta_tronsoane_scriere_guard\tcreat`,
    `tip\ttip ${T}\tcreat`, `tip\ttip ${T}[]\tcreat`,
    // triggerele INTERNE ale celor două FK-uri (pe tabelul nou și pe tabelele referite: probe_calcule = NO ACTION, probe_oferte = CASCADE la DELETE)
    `trigger\ttrigger public.probe_calcule intern ${FK_C} "RI_FKey_noaction_del"() 9\tcreat`,
    `trigger\ttrigger public.probe_calcule intern ${FK_C} "RI_FKey_noaction_upd"() 17\tcreat`,
    `trigger\ttrigger ${T} intern ${FK_C} "RI_FKey_check_ins"() 5\tcreat`,
    `trigger\ttrigger ${T} intern ${FK_C} "RI_FKey_check_upd"() 17\tcreat`,
    `trigger\ttrigger ${T} intern ${FK_O} "RI_FKey_check_ins"() 5\tcreat`,
    `trigger\ttrigger ${T} intern ${FK_O} "RI_FKey_check_upd"() 17\tcreat`,
    `trigger\ttrigger public.probe_oferte intern ${FK_O} "RI_FKey_cascade_del"() 9\tcreat`,
    `trigger\ttrigger public.probe_oferte intern ${FK_O} "RI_FKey_noaction_upd"() 17\tcreat`,
    `constrangere\tconstrangere tabel ${T}.probe_oferta_tronsoane_calc_id_fkey\tcreat`,
    `constrangere\tconstrangere tabel ${T}.probe_oferta_tronsoane_eticheta_ck\tcreat`,
    `constrangere\tconstrangere tabel ${T}.probe_oferta_tronsoane_oferta_id_fkey\tcreat`,
    `constrangere\tconstrangere tabel ${T}.probe_oferta_tronsoane_ordine_ck\tcreat`,
    `constrangere\tconstrangere tabel ${T}.probe_oferta_tronsoane_ordine_uq\tcreat`,
    `constrangere\tconstrangere tabel ${T}.probe_oferta_tronsoane_pkey\tcreat`,
    'functie\tfunctie public.fn_probe_oferta_salveaza(bigint,bigint,jsonb,jsonb)\tcreat',
    'politica\tpolitica public.probe_calcule.probe_calc_teren_citire\tschimbat',
    'politica\tpolitica public.probe_calcule.probe_calc_teren_filtru\tschimbat',
    `politica\tpolitica ${T}.probe_oferta_tronsoane_rls_del\tcreat`,
    `politica\tpolitica ${T}.probe_oferta_tronsoane_rls_ins\tcreat`,
    `politica\tpolitica ${T}.probe_oferta_tronsoane_rls_sel\tcreat`,
    `politica\tpolitica ${T}.probe_oferta_tronsoane_rls_upd\tcreat`,
    `relatie\trelatie ${T}\tcreat`,
    `relatie\trelatie ${T}_calc_idx\tcreat`,
    `relatie\trelatie ${T}_id_seq\tcreat`,
    `relatie\trelatie ${T}_ordine_uq\tcreat`,
    `relatie\trelatie ${T}_pkey\tcreat`,
    `trigger\ttrigger ${T}.probe_oferta_tronsoane_calc_guard\tcreat`,
  ].sort()
  ok(S(revizuit) === S(ASTEPTATE), `lista revizuită = tabelul (7 coloane, 2 tipuri, secvența, 3 indecși, 6 constrângeri, 4 politici, 2 gărzi + 8 triggere interne FK) + 2 politici schimbate pe probe_calcule + RPC + versiunea ofertei (coloană, CHECK, trigger, funcție) + garda de scriere + scoaterea calculelor, nimic altceva (${revizuit.length} obiecte)`)
  const fManifest = join(TMP, `${NUME}.l15.tsv`)
  writeFileSync(fManifest, manifest)
  const gr = await livreaza(b, MIG, { aprobat: 'f'.repeat(32), manifest: fManifest, final: garda(NUME, PLAFON_LIVRARE, 'COMMIT') })
  ok(!gr.ok && /AMPRENTA_GLOBALA_INAINTE/.test(gr.eroare) && S(await stare(b)) === S(s0), 'GLOBAL aprobat greșit = refuz AMPRENTA_GLOBALA_INAINTE, nimic schimbat')
  const fIncomplet = join(TMP, 'incomplet', `${NUME}.l15.tsv`)
  mkdirSync(dirname(fIncomplet), { recursive: true })
  writeFileSync(fIncomplet, manifest.split('\n').filter(l => !l.startsWith('trigger\t')).join('\n'))
  const gi = await livreaza(b, MIG, { aprobat: G, manifest: fIncomplet, final: garda(NUME, PLAFON_LIVRARE, 'COMMIT') })
  ok(!gi.ok && /AMPRENTA_GLOBALA_DUPA/.test(gi.eroare) && /NEDECLARAT/.test(gi.eroare + gi.note.join('\n')) && S(await stare(b)) === S(s0),
    'manifest fără rândul trigger-ului = refuz AMPRENTA_GLOBALA_DUPA (NEDECLARAT), nimic schimbat')
  const fPolitica = join(TMP, 'politica', `${NUME}.l15.tsv`)
  mkdirSync(dirname(fPolitica), { recursive: true })
  writeFileSync(fPolitica, manifest.split('\n').filter(l => !l.includes('probe_calc_teren_filtru')).join('\n'))
  const gp = await livreaza(b, MIG, { aprobat: G, manifest: fPolitica, final: garda(NUME, PLAFON_LIVRARE, 'COMMIT') })
  ok(!gp.ok && /AMPRENTA_GLOBALA_DUPA/.test(gp.eroare) && S(await stare(b)) === S(s0), 'manifest fără politica schimbată (filtrul) = refuz AMPRENTA_GLOBALA_DUPA, nimic schimbat')
  const j = await livreaza(b, MIG, { aprobat: G, manifest: fManifest, final: garda(NUME, PLAFON_LIVRARE, 'COMMIT') })
  ok(j.ok && j.note.some(m => /^AMPRENTA_GLOBALA dupa: \d+ diferente = manifestul/.test(m))
    && j.note.some(m => new RegExp(`^PLAFON_TIMP ${NUME}: garda trecuta la \\d+ ms de la BEGIN \\(plafon 5000 ms\\)`).test(m))
    && j.note.some(m => new RegExp(`^LOCK_TINUT ${NUME}: `).test(m) && !/nedeclarat/.test(m)),
  'livrarea aprobată: diferența = manifestul; PLAFON_TIMP (5000); LOCK_TINUT declarat' + (j.ok ? '' : ': ' + j.eroare))
  const s1 = await stare(b)
  ok(s1.tabel && s1.rpc === 1 && s1.tronsoane === BACKFILL, 'după livrarea aprobată: tabelul, RPC-ul și backfill-ul există')
  const nr = async () => (await b.query(`SELECT (SELECT count(*) FROM public.profiles)::int AS u, (SELECT count(*) FROM public.user_module_access)::int AS m,
      (SELECT count(*) FROM public.probe_oferta_tronsoane)::int AS t`)).rows[0]
  const nr0 = await nr()
  for (const [et, pregatire] of [['fără coloanele de contact', null],
    ['cu coloanele de contact', 'ALTER TABLE public.probe_oferte ADD COLUMN client_contact_nume text, ADD COLUMN client_contact_telefon text, ADD COLUMN client_contact_email text']]) {
    if (pregatire) await b.exec(pregatire)
    const sA = await stare(b)
    const note = []
    let eroareDry = null
    try { await b.exec(DRY, { onNotice: n => note.push(n.message) }) } catch (e) { eroareDry = e.message; try { await b.exec('ROLLBACK') } catch { /* închisă */ } }
    const asteptate = ['t_nou OK', 't_cas OK', 't_garda OK', 't_scos OK', 't_refuz OK', 't_drepturi OK', 't_citire OK', `t_contact OK (coloane ${pregatire ? 'prezente' : 'lipsa'})`, 't_vechi OK', 't_owner OK', 't_cascada OK', 'TOTUL OK']
    ok(!eroareDry && asteptate.every(t => note.some(n => n === 'DRY 20270118a ' + t)), `dry-run ${et}: ${asteptate.length} blocuri OK` + (eroareDry ? ': ' + eroareDry : ''))
    ok(S(await nr()) === S(nr0) && S(await stare(b)) === S(sA), `dry-run ${et}: ROLLBACK, nimic rămas (conturi, drepturi, oferte, calcule, tronsoane, politici, triggere)`)
  }
  const fara = await bazaNoua()
  let ef = null
  try { await fara.exec(DRY) } catch (e) { ef = e.message; try { await fara.exec('ROLLBACK') } catch { /* închisă */ } }
  ok(/t_nou FAIL: migrarea 20270118a nu e aplicata/.test(ef || ''), 'dry-run pe baza fără 20270118a = eșec (t_nou): ' + (ef || 'TRECE').slice(0, 90))
  await fara.close(); await b.close()
}

console.log('4. refuzurile migrării (pe bază nouă, nimic schimbat) și revenirea')
const GARDA_ALT = `CREATE OR REPLACE FUNCTION public.probe_teren_oferta_guard() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path TO 'public','pg_temp' AS $g$ BEGIN RETURN NEW; END $g$`
for (const [eticheta, opt, motiv, pregatire] of [
  ['fără marcajul runnerului', { marcaj: false }, /garda start invalida/],
  ['fără plafonul tranzacției', { plafon: null, marcajPlafon: null }, /PLAFON_TRANZACTIE lipsa/],
  ['cu plafonul 2000', { plafon: 2000, marcajPlafon: 2000 }, /PLAFON_TRANZACTIE lipsa/],
  ['plafon fără marcajul prologului', { marcajPlafon: null }, /PLAFON_TRANZACTIE lipsa/],
  ['fără pasul „înainte” L15 v2', { ag: false }, /AMPRENTA_GLOBALA_LIPSA/],
  ['coloană lipsă (probe_configuratii.presiune_max_bar)', {}, /coloana probe_configuratii\.presiune_max_bar lipseste/, 'ALTER TABLE public.probe_configuratii DROP COLUMN presiune_max_bar'],
  ['coloană cu alt tip (probe_oferte.created_by text)', {}, /coloana probe_oferte\.created_by lipseste sau are alt tip \(text/, 'ALTER TABLE public.probe_oferte DROP COLUMN created_by; ALTER TABLE public.probe_oferte ADD COLUMN created_by text'],
  ['politică schimbată pe probe_oferte', {}, /politicile probe_oferte \/ probe_calcule difera de 20261004b \/ 20261114a: probe_oferte\.probe_oferte_rls_sel$/, 'ALTER POLICY probe_oferte_rls_sel ON public.probe_oferte USING (true)'],
  ['politică în plus pe probe_oferte', {}, /difera de 20261004b \/ 20261114a: \+probe_oferte\.probe_oferte_toti$/, 'CREATE POLICY probe_oferte_toti ON public.probe_oferte FOR SELECT TO authenticated USING (true)'],
  ['politică schimbată pe probe_calcule (insert)', {}, /difera de 20261004b \/ 20261114a: probe_calcule\.probe_calc_teren_insert$/,
    `ALTER POLICY probe_calc_teren_insert ON public.probe_calcule WITH CHECK (auth.uid() IS NOT NULL)`],
  ['politică schimbată pe probe_calcule (citire)', {}, /difera de 20261004b \/ 20261114a: probe_calcule\.probe_calc_teren_citire$/,
    `ALTER POLICY probe_calc_teren_citire ON public.probe_calcule USING (auth.uid() IS NOT NULL)`],
  ['RLS oprit pe probe_oferte', {}, /RLS oprit pe probe_oferte/, 'ALTER TABLE public.probe_oferte DISABLE ROW LEVEL SECURITY'],
  ['trigger-ul ofertei dezactivat', {}, /triggerul probe_oferte_teren_guard nu e cel din 20261114a/, 'ALTER TABLE public.probe_oferte DISABLE TRIGGER probe_oferte_teren_guard'],
  ['trigger-ul ofertei fără OF calc_id', {}, /triggerul probe_oferte_teren_guard nu e cel din 20261114a/,
    'DROP TRIGGER probe_oferte_teren_guard ON public.probe_oferte; CREATE TRIGGER probe_oferte_teren_guard BEFORE INSERT OR UPDATE ON public.probe_oferte FOR EACH ROW EXECUTE FUNCTION public.probe_teren_oferta_guard()'],
  ['garda cu alt corp', {}, /probe_teren_oferta_guard\(\) nu e cea din 20261114a/, GARDA_ALT],
  ['garda SECURITY DEFINER', {}, /probe_teren_oferta_guard\(\) nu e cea din 20261114a/, 'ALTER FUNCTION public.probe_teren_oferta_guard() SECURITY DEFINER'],
  ['garda cu alt proprietar', {}, /probe_teren_oferta_guard\(\) nu e cea din 20261114a/, 'ALTER FUNCTION public.probe_teren_oferta_guard() OWNER TO service_role'],
  ['fn_are_acces_ofertare cu drept în plus (anon)', {}, /fn_are_acces_ofertare\(\) nu e cea din 20260912/, 'GRANT EXECUTE ON FUNCTION public.fn_are_acces_ofertare() TO anon'],
  ['fn_are_acces_ofertare cu drept PUBLIC', {}, /fn_are_acces_ofertare\(\) nu e cea din 20260912/, 'GRANT EXECUTE ON FUNCTION public.fn_are_acces_ofertare() TO PUBLIC'],
  ['fn_are_acces_ofertare cu alt corp', {}, /fn_are_acces_ofertare\(\) nu e cea din 20260912/,
    `CREATE OR REPLACE FUNCTION public.fn_are_acces_ofertare() RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $f$ SELECT true $f$`],
  ['o ofertă cu calc_id inexistent (scrisă ocolind FK-ul)', {}, /1 oferte au un calc_id inexistent in probe_calcule/,
    `SET session_replication_role = replica; INSERT INTO public.probe_oferte (id, calc_id, nr_oferta) VALUES (50, 99999, 'ORFANA'); SET session_replication_role = origin;`],
  ['un RPC cu același nume există deja', {}, /obiectele exista deja \(reaplicare\)/, 'CREATE FUNCTION public.fn_probe_oferta_salveaza() RETURNS bigint LANGUAGE sql AS $f$ SELECT 1::bigint $f$'],
  ['coloana versiune există deja (r2)', {}, /obiectele exista deja \(reaplicare\)/, 'ALTER TABLE public.probe_oferte ADD COLUMN versiune integer'],
  ['funcția de scoatere există deja (r2)', {}, /obiectele exista deja \(reaplicare\)/, 'CREATE FUNCTION public.probe_oferta_calc_scos() RETURNS text LANGUAGE sql AS $f$ SELECT 1::text $f$'],
  // (r4) cheile străine spre probe_calcule = EXACT schema reală (6 chei); orice cheie în plus / lipsă / cu altă regulă / alte coloane / alt nume = refuz
  ['cheie străină în plus cu CASCADE (r4)', {}, /cheile straine spre probe_calcule difera de schema verificata \(lipsa \/ \+in plus \/ alta regula\): \+public\.zz_cascada\.zz_cascada_c_fkey; nimic schimbat$/,
    'CREATE TABLE public.zz_cascada (c bigint REFERENCES public.probe_calcule (id) ON DELETE CASCADE)'],
  ['cheie străină în plus NO ACTION (r4)', {}, /difera de schema verificata \(lipsa \/ \+in plus \/ alta regula\): \+public\.zz_ref\.zz_ref_c_fkey; /, 'CREATE TABLE public.zz_ref (c bigint REFERENCES public.probe_calcule (id))'],
  ['jurnalul cu NO ACTION în loc de CASCADE (r4)', {}, /difera de schema verificata \(lipsa \/ \+in plus \/ alta regula\): public\.probe_log_executie\.probe_log_executie_calc_id_fkey; /,
    'ALTER TABLE public.probe_log_executie DROP CONSTRAINT probe_log_executie_calc_id_fkey; ALTER TABLE public.probe_log_executie ADD CONSTRAINT probe_log_executie_calc_id_fkey FOREIGN KEY (calc_id) REFERENCES public.probe_calcule (id)'],
  ['etapele cu SET NULL pe ambele coloane (r4)', {}, /alta regula\): public\.executie_probe_etape\.executie_probe_etape_calc_fk; /,
    'ALTER TABLE public.executie_probe_etape DROP CONSTRAINT executie_probe_etape_calc_fk; ALTER TABLE public.executie_probe_etape ALTER COLUMN proiect_id DROP NOT NULL; ALTER TABLE public.executie_probe_etape ADD CONSTRAINT executie_probe_etape_calc_fk FOREIGN KEY (probe_calc_id, proiect_id) REFERENCES public.probe_calcule (id, proiect_id) ON DELETE SET NULL'],
  ['cheia ofertei deferabilă (r4)', {}, /alta regula\): public\.probe_oferte\.probe_oferte_calc_id_fkey; /,
    'ALTER TABLE public.probe_oferte DROP CONSTRAINT probe_oferte_calc_id_fkey; ALTER TABLE public.probe_oferte ADD CONSTRAINT probe_oferte_calc_id_fkey FOREIGN KEY (calc_id) REFERENCES public.probe_calcule (id) ON DELETE SET NULL DEFERRABLE'],
  ['cheia pozelor lipsă (r4)', {}, /alta regula\): public\.probe_teren_poze\.probe_teren_poze_calc_id_fkey; /, 'ALTER TABLE public.probe_teren_poze DROP CONSTRAINT probe_teren_poze_calc_id_fkey'],
  ['cheia operațiilor cu alt nume (r4)', {}, /alta regula\): public\.probe_teren_operatii\.probe_teren_operatii_calc_id_fkey, \+public\.probe_teren_operatii\.zz_op_fk; /,
    'ALTER TABLE public.probe_teren_operatii DROP CONSTRAINT probe_teren_operatii_calc_id_fkey; ALTER TABLE public.probe_teren_operatii ADD CONSTRAINT zz_op_fk FOREIGN KEY (calc_id) REFERENCES public.probe_calcule (id)'],
  ['utilajele cu CASCADE (r4)', {}, /alta regula\): public\.probe_exec_utilaje\.probe_exec_utilaje_calc_id_fkey; /,
    'ALTER TABLE public.probe_exec_utilaje DROP CONSTRAINT probe_exec_utilaje_calc_id_fkey; ALTER TABLE public.probe_exec_utilaje ADD CONSTRAINT probe_exec_utilaje_calc_id_fkey FOREIGN KEY (calc_id) REFERENCES public.probe_calcule (id) ON DELETE CASCADE'],
  // (r4) verificarea explicită (DEFINER = postgres) trebuie să vadă toate rândurile: postgres fără BYPASSRLS (ca în Supabase) + RLS forțat / alt proprietar = refuz
  ['jurnalul cu FORCE RLS, postgres fără BYPASSRLS (r4)', {}, /nu sunt citibile integral de postgres \(drept \/ RLS fortat\): probe_log_executie; nimic schimbat$/,
    'ALTER ROLE postgres NOBYPASSRLS; ALTER TABLE public.probe_log_executie FORCE ROW LEVEL SECURITY'],
  ['pozele altui proprietar, postgres fără BYPASSRLS (r4)', {}, /nu sunt citibile integral de postgres \(drept \/ RLS fortat\): probe_teren_poze; nimic schimbat$/,
    'ALTER ROLE postgres NOBYPASSRLS; ALTER TABLE public.probe_teren_poze OWNER TO service_role'],
]) {
  const b = await bazaNoua()
  if (pregatire) await b.exec(pregatire)
  const inainte = await stare(b)
  const r = await livreaza(b, MIG, opt)
  ok(!r.ok && motiv.test(r.eroare) && S(inainte) === S(await stare(b)), `${eticheta}: refuz, nimic schimbat (${(r.eroare || 'APLICAT').slice(0, 130)})`)
  await b.close()
}
{
  // (r4) postgres fără BYPASSRLS (ca în Supabase), tabelele lui fără FORCE: preflight-ul trece, iar verificările de comportament trec. LIMITĂ: în
  //   PGlite postgres e superuser, deci RLS-ul nu-l oprește oricum; aici se probează doar ramura preflight-ului, citirea reală o vede clona.
  const b = await bazaNoua()
  await b.exec('ALTER ROLE postgres NOBYPASSRLS')
  const r = await livreaza(b, MIG)
  ok(r.ok, 'postgres NOBYPASSRLS (tabelele lui, fără FORCE): aplicarea trece' + (r.ok ? '' : ': ' + r.eroare))
  if (r.ok) { const ab = await verifica(b); ok(ab.length === 0, `postgres NOBYPASSRLS: verificările de comportament (${ab.length} abateri${ab.length ? ': ' + ab[0] : ''})`) }
  await b.close()
}
{
  // reaplicarea după o aplicare reușită + baza fără nicio ofertă (backfill 0) trece
  const b = await bazaNoua({ date: false })
  const r = await livreaza(b, MIG)
  ok(r.ok && r.note.some(n => n === '20270118a: oferte existente 0, cu calcul 0 (primesc cate un tronson), fara calcul 0'), 'baza fără oferte: aplicarea trece (backfill 0)' + (r.ok ? '' : ': ' + r.eroare))
  const s = await stare(b)
  const re = await livreaza(b, MIG)
  ok(!re.ok && /obiectele exista deja \(reaplicare\)/.test(re.eroare) && S(s) === S(await stare(b)), 'reaplicarea = refuz, nimic schimbat')
  await b.close()
}
{
  const db = await bazaNoua()
  const s0 = await stare(db)
  const a = await livreaza(db, MIG)
  ok(a.ok, 'aplicare pentru revenire')
  const s1 = await stare(db)
  ok(!(await revino(db, REV, { plafon: 5000 })).ok && S(await stare(db)) === S(s1), 'revenirea cu plafonul 5000 = refuz (cere 2000), nimic schimbat')
  ok(!(await revino(db, REV, { marcajPlafon: null })).ok && S(await stare(db)) === S(s1), 'revenirea fără marcajul plafonului = refuz')
  ok(!(await revino(db, REV, { nume: NUME })).ok && S(await stare(db)) === S(s1), 'revenirea cu marcajul migrării = refuz')
  ok(!(await revino(db, REV, { marcaj: false })).ok && S(await stare(db)) === S(s1), 'revenirea fără marcaj = refuz')
  const v = await revino(db)
  const s2 = await stare(db)
  ok(v.ok && !s2.tabel && s2.rpc === 0 && s2.fn_noi === 0 && s2.col_oferte === s0.col_oferte && s2.con_oferte === s0.con_oferte && !/versiune/.test(s2.col_oferte)
    && s2.pol_calc === s0.pol_calc && s2.pol_of === s0.pol_of && s2.trig === s0.trig && s2.oferte === s0.oferte && s2.calcule === s0.calcule,
    'revenirea: fără tabel / RPC / funcțiile noi / coloana versiune / CHECK; politicile pe probe_calcule și probe_oferte, triggerele și ofertele (calc_id) = cele dinainte' + (v.ok ? '' : ': ' + v.eroare))
  // după revenire: ecranul vechi (INSERT direct cu calc_id) merge; garda ofertei încă refuză calculul invizibil
  const ev = await tx(db, async () => {
    const r1 = await caCont(db, 'OF', `INSERT INTO public.probe_oferte (calc_id, nr_oferta, client) VALUES (103, 'PP-DUPA-REV', 'X') RETURNING id`)
    const r2 = await caCont(db, 'OF', `INSERT INTO public.probe_oferte (calc_id, nr_oferta, client) VALUES (201, 'PP-DUPA-REV2', 'X') RETURNING id`)
    const r3 = await caCont(db, 'OF', `SELECT count(*)::int AS n FROM public.probe_calcule WHERE id IN (101, 102, 103)`)
    return [r1.ok, r2.code, r3.ok && r3.rows[0].n]
  })
  ok(S(ev) === S([true, '42501', 3]), 'după revenire: ecranul vechi scrie oferta cu calc_id, garda refuză calculul invizibil, OF citește calculele ofertelor: ' + S(ev))
  const v2 = await revino(db)
  ok(!v2.ok && /migrarea nu e aplicata/.test(v2.eroare), 'revenirea pe starea veche = refuz: ' + (v2.eroare || '').slice(0, 100))
  const a2 = await livreaza(db, MIG)
  ok(a2.ok, 're-aplicarea după revenire' + (a2.ok ? '' : ': ' + a2.eroare))
  const ab = await verifica(db)
  ok(ab.length === 0, `re-aplicarea după revenire + verificările de comportament (${ab.length} abateri${ab.length ? ': ' + ab[0] : ''})`)
  await db.close()
}
// refuzurile revenirii pe date și pe deriva după livrare: nimic șters
const CA_OF = sql => `BEGIN; SET LOCAL ROLE authenticated; SELECT set_config('request.jwt.claim.sub', '${U.OF}', true); ${sql}; COMMIT;`
const SAL_SQL = (id, tr, v) => `SELECT public.fn_probe_oferta_salveaza(${id}, ${v}, '${JSON.stringify(ANTET)}'::jsonb, '${JSON.stringify(tr)}'::jsonb)`
const SIG = 'public.fn_probe_oferta_salveaza(bigint, bigint, jsonb, jsonb)'
const RPC_ALT = `CREATE OR REPLACE FUNCTION public.fn_probe_oferta_salveaza(p_oferta_id bigint, p_versiune bigint, p_oferta jsonb, p_tronsoane jsonb) RETURNS bigint LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path = public, pg_temp AS $f$ BEGIN RETURN 1; END $f$`
const DET = s => s.replace(/[().]/g, c => '\\' + c)
const DERIVA = [
  ['o ofertă cu 2 tronsoane', CA_OF(SAL_SQL('NULL', [{ calc_id: 101 }, { calc_id: 103 }], 'NULL')), /\(1 oferte cu mai multe tronsoane, 0 etichete, 1 tronsoane diferite de calculul ofertei\)/],
  ['un tronson cu etichetă', CA_OF(SAL_SQL(1, [{ calc_id: 101, eticheta: 'T1' }], 1)), /\(0 oferte cu mai multe tronsoane, 1 etichete, 0 tronsoane diferite/],
  ['un tronson diferit de calculul ofertei', 'UPDATE public.probe_oferte SET calc_id = 103 WHERE id = 1', /\(0 oferte cu mai multe tronsoane, 0 etichete, 1 tronsoane diferite/],
  ['RPC-ul cu alt corp', RPC_ALT, new RegExp(`\\(${DET(SIG)}\\): corp_md5: are [0-9a-f]{32}, livrat [0-9a-f]{32}$`)],
  ['RPC-ul SECURITY DEFINER', `ALTER FUNCTION ${SIG} SECURITY DEFINER`, new RegExp(`\\(${DET(SIG)}\\): definer: are true, livrat false$`)],
  ['GRANT în plus pe RPC (service_role)', `GRANT EXECUTE ON FUNCTION ${SIG} TO service_role`,
    new RegExp(`\\(${DET(SIG)}\\): acl: are authenticated:EXECUTE, postgres:EXECUTE, service_role:EXECUTE, livrat authenticated:EXECUTE, postgres:EXECUTE$`)],
  ['o supraîncărcare a RPC-ului', 'CREATE FUNCTION public.fn_probe_oferta_salveaza(p bigint) RETURNS bigint LANGUAGE sql AS $f$ SELECT p $f$', /fn_probe_oferta_salveaza\(bigint, bigint, jsonb, jsonb\): lipseste sau are supraincarcari/],
  ['funcția de scoatere INVOKER (r2)', 'ALTER FUNCTION public.probe_oferta_calc_scos(bigint, bigint) SECURITY INVOKER', /\(public\.probe_oferta_calc_scos\(bigint, bigint\)\): definer: are false, livrat true$/],
  ['funcția de scoatere cu drept anon (r2)', 'GRANT EXECUTE ON FUNCTION public.probe_oferta_calc_scos(bigint, bigint) TO anon', /\(public\.probe_oferta_calc_scos\(bigint, bigint\)\): acl: are anon:EXECUTE, /],
  ['garda de scriere cu alt corp (r2)', `CREATE OR REPLACE FUNCTION public.probe_oferta_tronsoane_scriere_guard() RETURNS trigger LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path = public, pg_temp AS $g$ BEGIN RETURN NEW; END $g$`,
    /\(public\.probe_oferta_tronsoane_scriere_guard\(\)\): corp_md5: are /],
  ['versiunea cu alt corp (r2)', `CREATE OR REPLACE FUNCTION public.probe_oferte_versiune() RETURNS trigger LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path = public, pg_temp AS $v$ BEGIN RETURN NEW; END $v$`,
    /\(public\.probe_oferte_versiune\(\)\): corp_md5: are /],
  ['trigger-ul versiunii dezactivat (r2)', 'ALTER TABLE public.probe_oferte DISABLE TRIGGER probe_oferte_versiune', /triggerele nu sunt cele din 20270118a/],
  ['garda de scriere dezactivată (r2)', 'ALTER TABLE public.probe_oferta_tronsoane DISABLE TRIGGER probe_oferta_tronsoane_scriere_guard', /triggerele nu sunt cele din 20270118a/],
  ['o vedere pe coloana versiune (r2)', 'CREATE VIEW public.zz_ver AS SELECT id, versiune FROM public.probe_oferte', /coloana probe_oferte\.versiune nu e cea din 20270118a sau alte obiecte depind de ea/],
  ['o funcție cheamă funcția de scoatere (r2)', 'CREATE FUNCTION public.zz_s() RETURNS text LANGUAGE sql AS $f$ SELECT public.probe_oferta_calc_scos(1, 1) $f$', /alte obiecte depind de probe_oferta_tronsoane \/ functiile 20270118a/],
  ['trigger-ul gărzii dezactivat', 'ALTER TABLE public.probe_oferta_tronsoane DISABLE TRIGGER probe_oferta_tronsoane_calc_guard', /triggerele nu sunt cele din 20270118a/],
  ['un trigger în plus pe tronsoane', 'CREATE TRIGGER zz_alt BEFORE INSERT ON public.probe_oferta_tronsoane FOR EACH ROW EXECUTE FUNCTION public.probe_teren_oferta_guard()', /triggerele nu sunt cele din 20270118a/],
  ['o politică în plus pe tronsoane', 'CREATE POLICY zz_toti ON public.probe_oferta_tronsoane FOR SELECT TO authenticated USING (true)', /politicile nu sunt cele din 20270118a: \+probe_oferta_tronsoane\.zz_toti$/],
  ['o politică pe probe_calcule schimbată', 'ALTER POLICY probe_calc_teren_filtru ON public.probe_calcule USING (true)', /politicile nu sunt cele din 20270118a: probe_calcule\.probe_calc_teren_filtru$/],
  ['o vedere numește tabelul', 'CREATE VIEW public.zz_v AS SELECT oferta_id FROM public.probe_oferta_tronsoane', /alte obiecte depind de probe_oferta_tronsoane/],
  ['o funcție numește tabelul', 'CREATE FUNCTION public.zz_f() RETURNS bigint LANGUAGE sql STABLE AS $f$ SELECT count(*) FROM public.probe_oferta_tronsoane $f$', /alte obiecte depind de probe_oferta_tronsoane/],
  ['o funcție cheamă RPC-ul', 'CREATE FUNCTION public.zz_g() RETURNS bigint LANGUAGE sql AS $f$ SELECT public.fn_probe_oferta_salveaza(NULL, NULL, NULL, NULL) $f$', /alte obiecte depind de probe_oferta_tronsoane/],
  ['o cheie străină spre tabel', 'CREATE TABLE public.zz_t (t bigint REFERENCES public.probe_oferta_tronsoane (id))', /alte obiecte depind de probe_oferta_tronsoane/],
]
for (const [nume, pregatire, re] of DERIVA) {
  const db = await bazaNoua()
  await livreaza(db, MIG)
  await db.exec(pregatire)
  const s = await stare(db)
  const v = await revino(db)
  ok(!v.ok && re.test(v.eroare) && S(await stare(db)) === S(s), `revenirea refuză (${nume}), nimic șters: ${(v.eroare || 'APLICAT').slice(0, 150)}`)
  await db.close()
}
{
  // reducerea la un tronson (de un om, prin RPC) deblochează revenirea; oferta rămâne cu calc_id-ul primului tronson
  const db = await bazaNoua()
  await livreaza(db, MIG)
  await db.exec(CA_OF(SAL_SQL(1, [{ calc_id: 103 }, { calc_id: 101 }], 1)))
  const v1 = await revino(db)
  await db.exec(CA_OF(SAL_SQL(1, [{ calc_id: 103 }], 2)))
  const v2 = await revino(db)
  const s = await stare(db)
  ok(!v1.ok && v2.ok && /^1:103:Client Test,2:102:Client B,3:-:Client C$/.test(s.oferte) && !s.tabel, 'ofertă cu 2 tronsoane → refuz; redusă la un tronson → revenirea trece, oferta păstrează calc_id = tronsonul rămas')
  await db.close()
}

console.log('5. mutanți')
const FARA_POST = t => { const a = t.indexOf('DO $post$'), b = t.indexOf('END $post$;') + 'END $post$;'.length; return t.slice(0, a) + "DO $post$ BEGIN RAISE NOTICE 'postconditii scoase (mutant)'; END $post$;" + t.slice(b) }
ok(MIG.indexOf('DO $post$') > 0 && MIG.split('DO $post$').length === 2 && MIG.split('END $post$;').length === 2, 'blocul $post$ se găsește, o dată')
const comport = async text => {
  const db = await bazaNoua()
  try {
    const a = await livreaza(db, text)
    if (!a.ok) return ['aplicare: ' + a.eroare.slice(0, 120)]
    return await verifica(db)
  } finally { await db.close() }
}
{
  const ab = await comport(FARA_POST(MIG))
  ok(ab.length === 0, `martor: originalul fără postcondiții trece toate verificările (${ab.length} abateri${ab.length ? ': ' + ab[0] : ''})`)
}
const ALTER_CITIRE = linie(MIG, 'ALTER POLICY probe_calc_teren_citire ON public.probe_calcule ') + '\n'
const ALTER_FILTRU = linie(MIG, 'ALTER POLICY probe_calc_teren_filtru ON public.probe_calcule ') + '\n'
const TRIGGER = 'CREATE TRIGGER probe_oferta_tronsoane_calc_guard BEFORE INSERT OR UPDATE OF calc_id ON public.probe_oferta_tronsoane\n  FOR EACH ROW EXECUTE FUNCTION public.probe_teren_oferta_guard();\n'
const BACKFILL_SQL = 'INSERT INTO public.probe_oferta_tronsoane (oferta_id, calc_id, ordine)\nSELECT o.id, o.calc_id, 1 FROM public.probe_oferte o WHERE o.calc_id IS NOT NULL ORDER BY o.id;\n'
const CONFIG = 'IF NOT FOUND OR v_fluid IS DISTINCT FROM c.tip_fluid OR (v_pmax IS NOT NULL AND c.presiune_bar > v_pmax) THEN'
const PLASA = "  BEGIN\n    DELETE FROM public.probe_calcule x WHERE x.id = p_calc_id;\n  EXCEPTION WHEN foreign_key_violation THEN\n    RETURN 'pastrat_referit';\n  END;\n"
const PLASA_SCOASA = '  DELETE FROM public.probe_calcule x WHERE x.id = p_calc_id;\n'
const MUTANTI = [
  // „fără FOR UPDATE” NU e în listă: într-o singură conexiune PGlite e echivalent (vezi antetul); îl probează coordonatorul pe clonă cu 2 sesiuni
  ['M1 fără CAS pe versiune', [['IF v_ver IS DISTINCT FROM p_versiune THEN', 'IF false THEN']]],
  ['M2 fără verificarea auth.uid / fn_are_acces_ofertare', [['IF v_uid IS NULL OR NOT public.fn_are_acces_ofertare() THEN', 'IF false THEN']]],
  ['M3 fără lista albă a antetului', [["IF v_k IS NOT NULL THEN RAISE EXCEPTION 'probe: camp necunoscut in antet: %', v_k USING ERRCODE = '22023'; END IF;", '']]],
  ['M4 fără cheile obligatorii ale antetului', [["IF v_k IS NOT NULL THEN RAISE EXCEPTION 'probe: lipsesc campuri din antet: %', v_k USING ERRCODE = '22023'; END IF;", '']]],
  ['M5 created_by din client', [['o.status, o.observatii, v_uid)', 'o.status, o.observatii, o.created_by)']]],
  ['M6 created_by suprascris la editare', [['observatii = o.observatii\n', 'observatii = o.observatii, created_by = v_uid\n']]],
  ['M7 calc_id = ultimul tronson', [['VALUES (v_calc[1], o.nr_oferta', 'VALUES (v_calc[array_length(v_calc, 1)], o.nr_oferta'], ['SET calc_id = v_calc[1], nr_oferta', 'SET calc_id = v_calc[array_length(v_calc, 1)], nr_oferta']]],
  ['M8 fără DELETE înainte de INSERT', [['  DELETE FROM public.probe_oferta_tronsoane t WHERE t.oferta_id = v_id;\n', '']]],
  ['M9 fără verificarea dublurilor', [['IF v_cid IS NULL OR v_cid <= 0 OR v_cid = ANY (v_calc) THEN', 'IF v_cid IS NULL OR v_cid <= 0 THEN']]],
  ['M10 fără limita de 20', [['IF v_n < 1 OR v_n > 20 THEN', 'IF v_n < 1 THEN']]],
  ['M11 fără minimul de 1', [['IF v_n < 1 OR v_n > 20 THEN', 'IF v_n > 20 THEN']]],
  ['M12 fără trigger-ul de gardă', [[TRIGGER, '']]],
  ['M13 trigger-ul doar la INSERT', [['BEFORE INSERT OR UPDATE OF calc_id ON public.probe_oferta_tronsoane', 'BEFORE INSERT ON public.probe_oferta_tronsoane']]],
  ['M14 politica de citire neextinsă', [[ALTER_CITIRE, '']]],
  ['M15 filtrul neextins', [[ALTER_FILTRU, '']]],
  ['M16 backfill lipsă', [[BACKFILL_SQL, '']]],
  ['M17 fără validarea fluidului configurației', [[CONFIG, 'IF NOT FOUND OR (v_pmax IS NOT NULL AND c.presiune_bar > v_pmax) THEN']]],
  ['M18 fără verificarea presiunii maxime', [[CONFIG, 'IF NOT FOUND OR v_fluid IS DISTINCT FROM c.tip_fluid THEN']]],
  ['M19 contactul fără coloane ignorat tăcut', [["IF p_oferta ?| v_contact AND (SELECT count(*) FROM pg_attribute WHERE attrelid = 'public.probe_oferte'::regclass AND NOT attisdropped\n", "IF false AND (SELECT count(*) FROM pg_attribute WHERE attrelid = 'public.probe_oferte'::regclass AND NOT attisdropped\n"],
    ['  IF p_oferta ?| v_contact THEN\n', "  IF p_oferta ?| v_contact AND (SELECT count(*) FROM pg_attribute WHERE attrelid = 'public.probe_oferte'::regclass AND NOT attisdropped AND attname = ANY (v_contact)) = 3 THEN\n"]]],
  ['M20 contactul scris și fără chei (șters la editare)', [['  IF p_oferta ?| v_contact THEN\n', '  IF true THEN\n']]],
  ['M21 fără verificarea lungimii maxime', [['(c.lungime_m > 0 AND c.lungime_m <= 100000) IS NOT TRUE', '(c.lungime_m > 0) IS NOT TRUE']]],
  ['M22 fără verificarea presiunii pozitive', [['OR (c.presiune_bar > 0) IS NOT TRUE THEN', 'THEN']]],
  ['M23 fără „exact unul dintre calc_id / calc_nou”', [["\n       OR ((v_el ? 'calc_id') = (v_el ? 'calc_nou')) THEN", ' THEN']]],
  ['M24 fără lista cheilor tronsonului', [["OR EXISTS (SELECT 1 FROM jsonb_object_keys(v_el) k WHERE k <> ALL (ARRAY['calc_id', 'calc_nou', 'eticheta']))", '']]],
  ['M25 fără lista albă a calculului nou', [["\n         OR EXISTS (SELECT 1 FROM jsonb_object_keys(v_el -> 'calc_nou') k WHERE k <> ALL (v_calc_chei))", '']]],
  ['M26 fără câmpurile obligatorii ale calculului nou', [["\n         OR EXISTS (SELECT 1 FROM unnest(v_calc_obligatorii) k WHERE NOT (v_el -> 'calc_nou') ? k OR jsonb_typeof(v_el -> 'calc_nou' -> k) = 'null')", '']]],
  ['M27 eticheta fără limita de 120 în RPC (rămâne CHECK-ul: alt cod)', [["IF length(v_et) > 120 THEN RAISE", 'IF false THEN RAISE']]],
  ['M28 eticheta non-text acceptată', [["IF jsonb_typeof(v_el -> 'eticheta') <> 'string' THEN RAISE", 'IF false THEN RAISE']]],
  ['M29 calc_id text acceptat', [["IF jsonb_typeof(v_el -> 'calc_id') <> 'number' THEN RAISE", 'IF false THEN RAISE']]],
  ['M30 versiunea obligatorie doar la editare: fără verificare', [['IF (p_oferta_id IS NULL) <> (p_versiune IS NULL) THEN', 'IF false THEN']]],
  ['M31 calculul nou fără autor', [["c.valoare_lei, 'planificata', v_uid)", "c.valoare_lei, 'planificata', NULL)"]]],
  ['M32 eticheta nestrânsă', [["v_et := nullif(btrim(v_el ->> 'eticheta'), '');", "v_et := v_el ->> 'eticheta';"]]],
  // r2: versiunea ofertei
  ['M33 fără trigger-ul versiunii', [['CREATE TRIGGER probe_oferte_versiune BEFORE INSERT OR UPDATE ON public.probe_oferte FOR EACH ROW EXECUTE FUNCTION public.probe_oferte_versiune();\n', '']]],
  ['M34 versiunea trimisă de client păstrată la UPDATE', [['    NEW.versiune := OLD.versiune + 1;\n', '    NEW.versiune := coalesce(NEW.versiune, OLD.versiune) + 0;\n']]],
  ['M35 versiunea trimisă de client păstrată la INSERT', [['    NEW.versiune := 1;\n', '    NEW.versiune := coalesce(NEW.versiune, 1);\n']]],
  ['M36 trigger-ul versiunii doar la INSERT', [['CREATE TRIGGER probe_oferte_versiune BEFORE INSERT OR UPDATE ON', 'CREATE TRIGGER probe_oferte_versiune BEFORE INSERT ON']]],
  // r2: garda de scriere a tronsoanelor
  ['M37 fără garda de scriere', [['CREATE TRIGGER probe_oferta_tronsoane_scriere_guard BEFORE INSERT OR UPDATE OR DELETE ON public.probe_oferta_tronsoane\n  FOR EACH ROW EXECUTE FUNCTION public.probe_oferta_tronsoane_scriere_guard();\n', '']]],
  ['M38 garda fără verificarea „în curs”', [["IF v_full >= v_ref + 2147483648 OR pg_xact_status(v_full::text::xid8) IS DISTINCT FROM 'in progress' THEN", 'IF false THEN']]],
  ['M39 garda refuză și cascada ștergerii ofertei', [["      IF TG_OP = 'DELETE' THEN CONTINUE; END IF;\n", '']]],
  ['M40 garda doar la INSERT / UPDATE (DELETE direct trece)', [['BEFORE INSERT OR UPDATE OR DELETE ON public.probe_oferta_tronsoane', 'BEFORE INSERT OR UPDATE ON public.probe_oferta_tronsoane']]],
  ['M41 garda pe UPDATE verifică doar oferta nouă', [['ELSE ARRAY[OLD.oferta_id, NEW.oferta_id] END LOOP', 'ELSE ARRAY[NEW.oferta_id] END LOOP']]],
  // r2: calculele proprii scoase
  ['M42 calculul nou nemarcat propriu', [['      v_proprii := v_proprii || true;\n', '      v_proprii := v_proprii || false;\n']]],
  ['M43 orice calcul ales = propriu', [['      v_proprii := v_proprii || (v_cid = ANY (v_proprii_vechi));\n', '      v_proprii := v_proprii || true;\n']]],
  ['M44 propriu nemoștenit la re-salvare', [['      v_proprii := v_proprii || (v_cid = ANY (v_proprii_vechi));\n', '      v_proprii := v_proprii || false;\n']]],
  ['M45 fără scoaterea calculelor proprii', [['    PERFORM public.probe_oferta_calc_scos(v_id, v_cid);\n', '    NULL;\n']]],
  ['M46 scoaterea fără verificarea Execuției', [["  IF c.proiect_id IS NOT NULL OR c.tronson_id IS NOT NULL OR c.beneficiar_tip IS NOT NULL OR c.status IS DISTINCT FROM 'planificata' THEN\n    RETURN 'pastrat_executie';",
    "  IF false THEN\n    RETURN 'pastrat_executie';"]]],
  // (r4) M47 / M55 / M56: verificarea explicită pe un tabel NO ACTION scoasă ÎMPREUNĂ cu plasa 23503 → salvarea pică (fiecare verificare e cea care
  //   oprește ștergerea); doar plasa scoasă = echivalent (de neatins: cheile sunt fixate de verificarea schemei, toate referințele verificate explicit)
  ['M47 scoaterea fără verificarea pozelor și fără plasa 23503 (salvarea pică)', [[PLASA, PLASA_SCOASA],
    ["IF EXISTS (SELECT 1 FROM public.probe_teren_poze r WHERE r.calc_id = p_calc_id) THEN\n    RETURN 'pastrat_referit';", "IF false THEN\n    RETURN 'pastrat_referit';"]]],
  ['M55 scoaterea fără verificarea utilajelor și fără plasa 23503', [[PLASA, PLASA_SCOASA],
    ["IF EXISTS (SELECT 1 FROM public.probe_exec_utilaje r WHERE r.calc_id = p_calc_id) THEN\n    RETURN 'pastrat_referit';", "IF false THEN\n    RETURN 'pastrat_referit';"]]],
  ['M56 scoaterea fără verificarea operațiilor și fără plasa 23503', [[PLASA, PLASA_SCOASA],
    ["IF EXISTS (SELECT 1 FROM public.probe_teren_operatii r WHERE r.calc_id = p_calc_id) THEN\n    RETURN 'pastrat_referit';", "IF false THEN\n    RETURN 'pastrat_referit';"]]],
  // (r4) jurnalul (CASCADE): fără verificarea explicită, calculul se șterge și jurnalul dispare în cascadă (plasa 23503 nu-l prinde)
  ['M50 scoaterea fără verificarea jurnalului (cascada pierde jurnalul)', [["IF EXISTS (SELECT 1 FROM public.probe_log_executie r WHERE r.calc_id = p_calc_id) THEN\n    RETURN 'pastrat_referit';", "IF false THEN\n    RETURN 'pastrat_referit';"]]],
  // (r4) oferta veche cu calc_id (SET NULL): fără verificarea „folosit” pe probe_oferte, calculul se șterge și oferta rămâne fără calcul
  ['M51 scoaterea fără verificarea probe_oferte.calc_id (SET NULL golește oferta veche)', [["  IF EXISTS (SELECT 1 FROM public.probe_oferte o WHERE o.calc_id = p_calc_id)\n     OR EXISTS", "  IF false\n     OR EXISTS"]]],
  ['M52 scoaterea fără verificarea schemei cheilor străine', [["THEN\n    RETURN 'pastrat_schema';", "AND false THEN\n    RETURN 'pastrat_schema';"]]],
  ['M53 scoaterea fără verificarea izolării', [["IF current_setting('transaction_isolation') IS DISTINCT FROM 'read committed' THEN\n    RETURN 'pastrat_izolare';", "IF false THEN\n    RETURN 'pastrat_izolare';"]]],
  ['M54 lista cheilor din funcție ≠ schema reală (nimic nu se mai șterge)', [["probe_teren_poze_calc_id_fkey=calc_id>id:a:-:nedeferabila' THEN\n    RETURN 'pastrat_schema';", "probe_teren_poze_calc_id_fkey=calc_id>id:c:-:nedeferabila' THEN\n    RETURN 'pastrat_schema';"]]],
  ['M48 scoaterea și a calculelor rămase în listă', [['FOR v_cid IN SELECT k FROM unnest(v_proprii_vechi) k WHERE k <> ALL (v_calc) ORDER BY k LOOP', 'FOR v_cid IN SELECT k FROM unnest(v_proprii_vechi) k ORDER BY k LOOP']]],
  ['M49 funcția de scoatere fără verificarea accesului (apel direct STRAIN)', [["  IF auth.uid() IS NULL OR NOT public.fn_are_acces_ofertare() THEN\n    RAISE EXCEPTION 'probe: scoaterea calculului", "  IF false THEN\n    RAISE EXCEPTION 'probe: scoaterea calculului"]]],
  // echivalenți, documentați: „scoaterea fără verificarea «folosit» pe probe_oferta_tronsoane” (cheia tronsoanelor e NO ACTION → 23503 prins →
  //   păstrat), „scoaterea fără calc_propriu în WHERE” (RPC-ul trimite doar proprii; apelul direct e oprit de garda de scriere), „fără NOWAIT” (o singură
  //   conexiune), (r4) „fără plasa 23503” singură (vezi M47), „fără verificarea etapelor” (cheia etapelor e pe (id, proiect_id): un calcul propriu, cu
  //   proiect_id NULL, nu poate fi referit — și un calcul cu proiect e deja păstrat ca „Execuție”)
]
for (const [nume, inl] of MUTANTI) {
  let ab
  try { ab = await comport(FARA_POST(aplica(MIG, inl))) } catch (e) { ab = ['excepție: ' + e.message] }
  ok(ab.length > 0 && !/^excepție: mutantul/.test(ab[0]), `${nume} pică comportamental (${(ab[0] || 'NU a picat').slice(0, 150)})`)
}
console.log('   structurali (cu postcondiții: aplicarea e refuzată, nimic schimbat)')
const RPC_ANTET = 'LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path = public, pg_temp AS $f$\n-- Ordinea lock-urilor'
const SIG_M = 'public.fn_probe_oferta_salveaza(bigint, bigint, jsonb, jsonb)'
const VERS_TRIG = 'CREATE TRIGGER probe_oferte_versiune BEFORE INSERT OR UPDATE ON public.probe_oferte FOR EACH ROW EXECUTE FUNCTION public.probe_oferte_versiune();\n'
const SCR_TRIG = 'CREATE TRIGGER probe_oferta_tronsoane_scriere_guard BEFORE INSERT OR UPDATE OR DELETE ON public.probe_oferta_tronsoane\n'
for (const [nume, inl, re] of [
  ['S1 RPC cu EXECUTE pentru anon', [[`GRANT EXECUTE ON FUNCTION ${SIG_M} TO authenticated;`, `GRANT EXECUTE ON FUNCTION ${SIG_M} TO authenticated, anon;`]], /postconditie: functiile noi: public\.fn_probe_oferta_salveaza\(bigint, bigint, jsonb, jsonb\) \(drepturi\)$/],
  ['S2 RPC SECURITY DEFINER', [[RPC_ANTET, RPC_ANTET.replace('SECURITY INVOKER', 'SECURITY DEFINER')]], /postconditie: functiile noi: public\.fn_probe_oferta_salveaza\(bigint, bigint, jsonb, jsonb\) \(atribute\)$/],
  ['S3 RPC fără search_path fix', [[RPC_ANTET, RPC_ANTET.replace(' SET search_path = public, pg_temp', '')]], /postconditie: functiile noi: public\.fn_probe_oferta_salveaza\(bigint, bigint, jsonb, jsonb\) \(atribute\)$/],
  ['S4 drept în plus pe tabel pentru anon', [['GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.probe_oferta_tronsoane TO authenticated, service_role;', 'GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.probe_oferta_tronsoane TO authenticated, service_role;\nGRANT SELECT ON TABLE public.probe_oferta_tronsoane TO anon;']], /postconditie: drepturile pe probe_oferta_tronsoane/],
  ['S5 TRUNCATE pentru authenticated', [['GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.probe_oferta_tronsoane TO authenticated, service_role;', 'GRANT SELECT, INSERT, UPDATE, DELETE, TRUNCATE ON TABLE public.probe_oferta_tronsoane TO authenticated, service_role;']], /postconditie: drepturile pe probe_oferta_tronsoane/],
  ['S6 secvența cu USAGE pentru authenticated', [['REVOKE ALL ON SEQUENCE public.probe_oferta_tronsoane_id_seq FROM PUBLIC, anon, authenticated, service_role;', 'GRANT USAGE ON SEQUENCE public.probe_oferta_tronsoane_id_seq TO authenticated;']], /postconditie: drepturile pe probe_oferta_tronsoane \/ secventa/],
  ['S7 FORCE RLS', [['ALTER TABLE public.probe_oferta_tronsoane ENABLE ROW LEVEL SECURITY;', 'ALTER TABLE public.probe_oferta_tronsoane ENABLE ROW LEVEL SECURITY;\nALTER TABLE public.probe_oferta_tronsoane FORCE ROW LEVEL SECURITY;']], /postconditie: RLS \/ proprietarul/],
  ['S8 fără RLS', [['ALTER TABLE public.probe_oferta_tronsoane ENABLE ROW LEVEL SECURITY;\n', '']], /postconditie: RLS \/ proprietarul/],
  ['S9 politică USING (true) în plus', [['-- garda calculului legat (L09), funcția existentă din 20261114a\n', 'CREATE POLICY probe_oferta_tronsoane_toti ON public.probe_oferta_tronsoane FOR SELECT TO authenticated USING (true);\n-- garda calculului legat (L09), funcția existentă din 20261114a\n']], /postconditie: politicile: \+probe_oferta_tronsoane\.probe_oferta_tronsoane_toti$/],
  ['S10 politica de citire a tabelului fără Ofertare', [['CREATE POLICY probe_oferta_tronsoane_rls_sel ON public.probe_oferta_tronsoane AS PERMISSIVE FOR SELECT TO authenticated USING ((SELECT public.fn_are_acces_ofertare()));', 'CREATE POLICY probe_oferta_tronsoane_rls_sel ON public.probe_oferta_tronsoane AS PERMISSIVE FOR SELECT TO authenticated USING (auth.uid() IS NOT NULL);']], /postconditie: politicile: probe_oferta_tronsoane\.probe_oferta_tronsoane_rls_sel$/],
  ['S11 trigger fără UPDATE OF (orice coloană)', [['BEFORE INSERT OR UPDATE OF calc_id ON public.probe_oferta_tronsoane', 'BEFORE INSERT OR UPDATE ON public.probe_oferta_tronsoane']], /postconditie: triggerele/],
  ['S12 fără trigger', [[TRIGGER, '']], /postconditie: triggerele/],
  ['S13 trigger-ul doar la INSERT', [['BEFORE INSERT OR UPDATE OF calc_id ON public.probe_oferta_tronsoane', 'BEFORE INSERT ON public.probe_oferta_tronsoane']], /postconditie: triggerele/],
  ['S14 backfill lipsă', [[BACKFILL_SQL, '']], /postconditie: backfill \(2 oferte cu calcul, 0 tronsoane corecte/],
  ['S15 filtrul neextins', [[ALTER_FILTRU, '']], /postconditie: politicile: probe_calcule\.probe_calc_teren_filtru$/],
  ['S16 RPC cheamă altă funcție', [['  v_n := jsonb_array_length(p_tronsoane);\n', '  v_n := jsonb_array_length(p_tronsoane);\n  PERFORM public.probe_teren_drept(false);\n']], /functiile noi: public\.fn_probe_oferta_salveaza\(bigint, bigint, jsonb, jsonb\) \(cheama (public\.)?probe_teren_drept\(boolean\)\)$/],
  ['S17 RPC cu cod dinamic', [['  v_n := jsonb_array_length(p_tronsoane);\n', "  v_n := jsonb_array_length(p_tronsoane);\n  EXECUTE 'SELECT 1';\n"]], /functiile noi: public\.fn_probe_oferta_salveaza\(bigint, bigint, jsonb, jsonb\) \(cod dinamic\)$/],
  // r2: versiunea, garda de scriere, funcția de scoatere
  ['S20 fără trigger-ul versiunii', [[VERS_TRIG, '']], /postconditie: triggerele/],
  ['S21 trigger-ul versiunii doar la INSERT', [[VERS_TRIG, VERS_TRIG.replace('BEFORE INSERT OR UPDATE ON', 'BEFORE INSERT ON')]], /postconditie: triggerele/],
  ['S22 trigger-ul versiunii pe o coloană', [[VERS_TRIG, VERS_TRIG.replace('BEFORE INSERT OR UPDATE ON', 'BEFORE INSERT OR UPDATE OF proba_lei ON')]], /postconditie: triggerele/],
  ['S23 fără garda de scriere', [[SCR_TRIG + '  FOR EACH ROW EXECUTE FUNCTION public.probe_oferta_tronsoane_scriere_guard();\n', '']], /postconditie: triggerele/],
  ['S24 garda de scriere fără DELETE', [[SCR_TRIG, SCR_TRIG.replace(' OR DELETE ON', ' ON')]], /postconditie: triggerele/],
  ['S25 versiunea cu implicit 0 și fără CHECK', [['ALTER TABLE public.probe_oferte ADD COLUMN versiune bigint NOT NULL DEFAULT 1;\nALTER TABLE public.probe_oferte ADD CONSTRAINT probe_oferte_versiune_ck CHECK (versiune >= 1);\n',
    'ALTER TABLE public.probe_oferte ADD COLUMN versiune bigint NOT NULL DEFAULT 0;\n']], /postconditie: coloana probe_oferte\.versiune/],
  ['S26 versiunea fără CHECK', [['ALTER TABLE public.probe_oferte ADD CONSTRAINT probe_oferte_versiune_ck CHECK (versiune >= 1);\n', '']], /postconditie: coloana probe_oferte\.versiune/],
  ['S27 funcția de scoatere INVOKER', [['LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public, pg_temp AS $s$', 'LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path = public, pg_temp AS $s$']],
    /functiile noi: public\.probe_oferta_calc_scos\(bigint, bigint\) \(atribute\)$/],
  ['S28 funcția de scoatere pentru anon', [['GRANT EXECUTE ON FUNCTION public.probe_oferta_calc_scos(bigint, bigint) TO authenticated;', 'GRANT EXECUTE ON FUNCTION public.probe_oferta_calc_scos(bigint, bigint) TO authenticated, anon;']],
    /functiile noi: public\.probe_oferta_calc_scos\(bigint, bigint\) \(drepturi\)$/],
  ['S29 funcția de scoatere cheamă altceva', [["  DELETE FROM public.probe_oferta_tronsoane t WHERE t.id = v_t;\n", "  DELETE FROM public.probe_oferta_tronsoane t WHERE t.id = v_t;\n  PERFORM public.probe_teren_drept(true);\n"]],
    /functiile noi: public\.probe_oferta_calc_scos\(bigint, bigint\) \(cheama (public\.)?probe_teren_drept\(boolean\)\)$/],
  ['S30 garda de scriere executabilă de authenticated', [['REVOKE ALL ON FUNCTION public.probe_oferta_tronsoane_scriere_guard() FROM PUBLIC, anon, authenticated, service_role;', 'GRANT EXECUTE ON FUNCTION public.probe_oferta_tronsoane_scriere_guard() TO authenticated;']],
    /functiile noi: public\.probe_oferta_tronsoane_scriere_guard\(\) \(drepturi\)$/],
  ['S31 calc_propriu fără NOT NULL', [['  calc_propriu boolean NOT NULL DEFAULT false,\n', '  calc_propriu boolean DEFAULT false,\n']], /postconditie: coloanele probe_oferta_tronsoane/],
  ['S32 o cheie străină nouă spre probe_calcule creată de migrare (r4)', [['-- ─── 6. Postcondiții', 'CREATE TABLE public.zz_extra (c bigint REFERENCES public.probe_calcule (id));\n-- ─── 6. Postcondiții']],
    /postconditie: cheile straine spre probe_calcule \(altele decat cele 6 verificate \+ cheia tronsoanelor\)$/],
  ['S18 fără UNIQUE pe ordine', [['  CONSTRAINT probe_oferta_tronsoane_ordine_uq UNIQUE (oferta_id, ordine)\n', '  CONSTRAINT probe_oferta_tronsoane_ordine_uq CHECK (ordine > 0)\n']], /postconditie: constrangerile probe_oferta_tronsoane: probe_oferta_tronsoane_ordine_uq$/],
  ['S19 FK pe ofertă fără CASCADE', [['REFERENCES public.probe_oferte (id) ON DELETE CASCADE,', 'REFERENCES public.probe_oferte (id),']], /postconditie: constrangerile probe_oferta_tronsoane: probe_oferta_tronsoane_oferta_id_fkey$/],
]) {
  const db = await bazaNoua()
  const s = await stare(db)
  let r
  try { r = await livreaza(db, aplica(MIG, inl)) } catch (e) { r = { ok: false, eroare: 'excepție: ' + e.message } }
  ok(!r.ok && re.test(r.eroare) && S(await stare(db)) === S(s), `${nume}: refuzat de postcondiții (${(r.eroare || 'APLICAT').slice(0, 120)})`)
  await db.close()
}
console.log('   pe gărzile de stare ale migrării și pe revenire (același scenariu, alt rezultat)')
const rezultat = async (scenariu, text) => {
  const db = await bazaNoua()
  try { const r = await scenariu(db, text); return `${r.ok ? 'APLICAT' : 'REFUZ ' + r.eroare} | ${S(await stare(db))}` } finally { await db.close() }
}
const cu = (pregatire, rev = false) => async (db, t) => {
  if (rev) await livreaza(db, MIG)
  if (pregatire) await db.exec(pregatire)
  return rev ? revino(db, t) : livreaza(db, t)
}
const SCEN = {
  faraL15: (db, t) => livreaza(db, t, { ag: false }),
  plafon2000: (db, t) => livreaza(db, t, { plafon: 2000, marcajPlafon: 2000 }),
  orfana: cu(`SET session_replication_role = replica; INSERT INTO public.probe_oferte (id, calc_id, nr_oferta) VALUES (50, 99999, 'ORFANA'); SET session_replication_role = origin;`),
  citireSchimbata: cu('ALTER POLICY probe_calc_teren_citire ON public.probe_calcule USING (auth.uid() IS NOT NULL)'),
  triggerFaraOf: cu('DROP TRIGGER probe_oferte_teren_guard ON public.probe_oferte; CREATE TRIGGER probe_oferte_teren_guard BEFORE INSERT OR UPDATE ON public.probe_oferte FOR EACH ROW EXECUTE FUNCTION public.probe_teren_oferta_guard()'),
  gardaProprietar: cu('ALTER FUNCTION public.probe_teren_oferta_guard() OWNER TO service_role'),
  accesAnon: cu('GRANT EXECUTE ON FUNCTION public.fn_are_acces_ofertare() TO anon'),
  coloanaLipsa: cu('ALTER TABLE public.probe_oferte DROP COLUMN observatii'),
  rlsOprit: cu('ALTER TABLE public.probe_calcule DISABLE ROW LEVEL SECURITY'),
  revStrain: cu('UPDATE public.probe_oferte SET calc_id = 103 WHERE id = 1', true),
  revEticheta: cu(CA_OF(SAL_SQL(1, [{ calc_id: 101, eticheta: 'T1' }], 1)), true),
  revMulti: cu(CA_OF(SAL_SQL(1, [{ calc_id: 101 }, { calc_id: 103 }], 1)), true),
  revCorp: cu(RPC_ALT, true),
  revAcl: cu(`GRANT EXECUTE ON FUNCTION ${SIG} TO service_role`, true),
  revVedereVersiune: cu('CREATE VIEW public.zz_ver AS SELECT id, versiune FROM public.probe_oferte', true),
  revTriggerVersiune: cu('ALTER TABLE public.probe_oferte DISABLE TRIGGER probe_oferte_versiune', true),
  revScos: cu('CREATE FUNCTION public.zz_s() RETURNS text LANGUAGE sql AS $f$ SELECT public.probe_oferta_calc_scos(1, 1) $f$', true),
  cascada: cu('CREATE TABLE public.zz_cascada (c bigint REFERENCES public.probe_calcule (id) ON DELETE CASCADE)'),
  jurnalNoAction: cu('ALTER TABLE public.probe_log_executie DROP CONSTRAINT probe_log_executie_calc_id_fkey; ALTER TABLE public.probe_log_executie ADD CONSTRAINT probe_log_executie_calc_id_fkey FOREIGN KEY (calc_id) REFERENCES public.probe_calcule (id)'),
  forceRls: cu('ALTER ROLE postgres NOBYPASSRLS; ALTER TABLE public.probe_log_executie FORCE ROW LEVEL SECURITY'),
  revTrigger: cu('ALTER TABLE public.probe_oferta_tronsoane DISABLE TRIGGER probe_oferta_tronsoane_calc_guard', true),
  revFunctie: cu('CREATE FUNCTION public.zz_f() RETURNS bigint LANGUAGE sql STABLE AS $f$ SELECT count(*) FROM public.probe_oferta_tronsoane $f$', true),
  revPolitica: cu('CREATE POLICY zz_toti ON public.probe_oferta_tronsoane FOR SELECT TO authenticated USING (true)', true),
}
for (const [nume, fisier, inl, scenariu] of [
  ['P1 migrare: fără garda AMPRENTA_GLOBALA', 'mig', [["    RAISE EXCEPTION '20270118a: AMPRENTA_GLOBALA_LIPSA: livrarea cere amprenta globala L15 v2 a runnerului (--amprenta-globala + --diferente-globale); nimic schimbat';\n", '']], 'faraL15'],
  ['P2 migrare: fără plafonul 5000', 'mig', [["IF v_plafon IS DISTINCT FROM '5000/session'\n     OR current_setting('gazpet.plafon_tranzactie', true) IS DISTINCT FROM '5000:' || txid_current() THEN", 'IF false THEN']], 'plafon2000'],
  ['P3 migrare: fără verificarea ofertelor orfane (rămâne FK-ul: alt refuz)', 'mig', [['  IF v_orfane > 0 THEN', '  IF false THEN']], 'orfana'],
  ['P4 migrare: fără verificarea politicilor', 'mig', [["  IF v_rau IS NOT NULL THEN RAISE EXCEPTION '20270118a: politicile probe_oferte / probe_calcule difera de 20261004b / 20261114a: %', v_rau; END IF;\n", '']], 'citireSchimbata'],
  ['P5 migrare: fără coloanele trigger-ului ofertei', 'mig', [["JOIN pg_attribute a ON a.attrelid = tg.tgrelid AND a.attnum = k.n) = 'calc_id') THEN\n    RAISE EXCEPTION '20270118a: triggerul probe_oferte_teren_guard",
    "JOIN pg_attribute a ON a.attrelid = tg.tgrelid AND a.attnum = k.n) IS NULL OR true) THEN\n    RAISE EXCEPTION '20270118a: triggerul probe_oferte_teren_guard"]], 'triggerFaraOf'],
  ['P6 migrare: fără proprietarul gărzii', 'mig', [["AND p.proconfig = ARRAY['search_path=public, pg_temp'] AND pg_get_userbyid(p.proowner) = 'postgres')\n     OR (SELECT count(*) FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname = 'public' AND p.proname = 'probe_teren_oferta_guard')",
    "AND p.proconfig = ARRAY['search_path=public, pg_temp'])\n     OR (SELECT count(*) FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname = 'public' AND p.proname = 'probe_teren_oferta_guard')"]], 'gardaProprietar'],
  ['P7 migrare: fără drepturile exacte ale lui fn_are_acces_ofertare', 'mig', [["= 'authenticated:EXECUTE, postgres:EXECUTE, service_role:EXECUTE')\n", "IS NOT NULL)\n"]], 'accesAnon'],
  ['P8 migrare: fără verificarea coloanelor', 'mig', [['    IF v_tip IS NULL OR NOT (v_tip = ANY (string_to_array(r.tipuri, \'|\'))) THEN', '    IF false THEN']], 'coloanaLipsa'],
  ['P9 migrare: fără verificarea RLS-ului existent', 'mig', [["  IF NOT (SELECT relrowsecurity FROM pg_class WHERE oid = 'public.probe_oferte'::regclass)\n     OR NOT (SELECT relrowsecurity FROM pg_class WHERE oid = 'public.probe_calcule'::regclass) THEN", '  IF false THEN']], 'rlsOprit'],
  ['R1 revenire: fără refuzul pe tronsonul diferit de ofertă', 'rev', [['  IF v_multi > 0 OR v_et > 0 OR v_strain > 0 THEN', '  IF v_multi > 0 OR v_et > 0 THEN']], 'revStrain'],
  ['R2 revenire: fără refuzul pe etichetă', 'rev', [['  IF v_multi > 0 OR v_et > 0 OR v_strain > 0 THEN', '  IF v_multi > 0 OR v_strain > 0 THEN']], 'revEticheta'],
  ['R3 revenire: fără refuzul pe ofertele multi-tronson', 'rev', [['  IF v_multi > 0 OR v_et > 0 OR v_strain > 0 THEN', '  IF v_et > 0 THEN']], 'revMulti'],
  ['R4 revenire: fără corp_md5', 'rev', [['   WHERE (v_are ->> k) IS DISTINCT FROM (v_livrat ->> k);', "   WHERE k <> 'corp_md5' AND (v_are ->> k) IS DISTINCT FROM (v_livrat ->> k);"]], 'revCorp'],
  ['R5 revenire: fără ACL-ul RPC-ului', 'rev', [['   WHERE (v_are ->> k) IS DISTINCT FROM (v_livrat ->> k);', "   WHERE k <> 'acl' AND (v_are ->> k) IS DISTINCT FROM (v_livrat ->> k);"]], 'revAcl'],
  ['R6 revenire: fără starea trigger-ului', 'rev', [["                   AND tg.tgenabled = 'O' AND tg.tgqual IS NULL AND tg.tgnargs = 0\n", "                   AND tg.tgqual IS NULL AND tg.tgnargs = 0\n"]], 'revTrigger'],
  ['R7 revenire: fără dependențele textuale', 'rev', [["(p.prosrc ~ '[[:<:]]probe_oferta_tronsoane[[:>:]]' OR p.prosrc ~ '[[:<:]]fn_probe_oferta_salveaza[[:>:]]'\n                        OR p.prosrc ~ '[[:<:]]probe_oferta_calc_scos[[:>:]]')", 'false']], 'revFunctie'],
  ['R9 revenire: fără dependența textuală pe funcția de scoatere (r2)', 'rev', [["\n                        OR p.prosrc ~ '[[:<:]]probe_oferta_calc_scos[[:>:]]')", ')']], 'revScos'],
  ['R10 revenire: fără dependențele coloanei versiune (r2)', 'rev', [["                   AND NOT (d.classid = 'pg_attrdef'::regclass)) THEN", "                   AND NOT (d.classid = 'pg_attrdef'::regclass) AND false) THEN"]], 'revVedereVersiune'],
  ['R11 revenire: fără starea trigger-ului versiunii (r2)', 'rev', [["tg.tgfoid = to_regprocedure('public.probe_oferte_versiune()') AND tg.tgtype = 23\n                      AND tg.tgenabled = 'O'", "tg.tgfoid = to_regprocedure('public.probe_oferte_versiune()') AND tg.tgtype = 23\n                      AND true"]], 'revTriggerVersiune'],
  ['P10 migrare: fără verificarea cheilor străine spre probe_calcule (r2/r4)', 'mig', [["  IF v_rau IS NOT NULL THEN\n    RAISE EXCEPTION '20270118a: cheile straine spre probe_calcule", "  IF false THEN\n    RAISE EXCEPTION '20270118a: cheile straine spre probe_calcule"]], 'cascada'],
  ['P11 migrare: cheile comparate doar pe nume, nu și pe regulă (r4)', 'mig', [["   WHERE a.nume IS NULL OR c.nume IS NULL OR a.def IS DISTINCT FROM c.def;\n  IF v_rau IS NOT NULL THEN\n    RAISE EXCEPTION '20270118a: cheile",
    "   WHERE a.nume IS NULL OR c.nume IS NULL;\n  IF v_rau IS NOT NULL THEN\n    RAISE EXCEPTION '20270118a: cheile"]], 'jurnalNoAction'],
  ['P12 migrare: fără verificarea citirii integrale de către postgres (r4)', 'mig', [["  IF v_rau IS NOT NULL THEN\n    RAISE EXCEPTION '20270118a: tabelele care refera probe_calcule", "  IF false THEN\n    RAISE EXCEPTION '20270118a: tabelele care refera probe_calcule"]], 'forceRls'],
  ['R8 revenire: fără verificarea politicilor', 'rev', [["  IF v_rau IS NOT NULL THEN RAISE EXCEPTION '20270118a revenire: politicile nu sunt cele din 20270118a: %', v_rau; END IF;\n", '']], 'revPolitica'],
]) {
  const orig = fisier === 'mig' ? MIG : REV
  let ro, rm
  try { ro = await rezultat(SCEN[scenariu], orig); rm = await rezultat(SCEN[scenariu], aplica(orig, inl)) } catch (e) { ro = 'x'; rm = 'x'; console.log('     ' + e.message) }
  ok(ro !== rm && /^REFUZ/.test(ro), `${nume} prins: original «${ro.slice(0, 90)}» ≠ mutant «${rm.slice(0, 90)}»`)
}

console.log(esec ? `\nEȘEC: ${esec} verificări picate` : '\nTOATE VERIFICĂRILE AU TRECUT')
process.exit(esec ? 1 : 0)
