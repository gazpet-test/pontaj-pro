// Proba LOCALĂ a migrării 20270119a (Alertele polițelor: departamentul „asigurari”) pe PGlite — NU atinge nicio bază reală.
// Baza: schema falsă supabase/tests/20261205a_polite_alerte_schelet.sql + migrarea REALĂ 20261205a_polite_alerte.sql (cu garda ei) + polițe
//   fictive. Migrarea 20270119a rulează ca runnerul: plafonul 5000 (sesiune) + marcajele prologului + PAȘII REALI L15 v2
//   (scripts/livrare_amprenta_gen.sh) + garda finală reală (lm_fin din scripts/livrare_mesaj.sh); revenirea cu plafonul 2000, fără amprenta globală.
// 0. Validatorul runnerului (scripts/livrare_validator.py): migrarea cu 5000, revenirea cu 2000; altfel refuz.
// 1. Blocurile scrise în migrare / revenire = calculate de bază: CHECK-urile deparsate după 20261205a și după 20270119a, corpurile (md5) funcțiilor
//    alertei = textul din 20261205a; lista funcțiilor care numesc tabelele = exact cele 6.
// 2. Comportamentul (valorile așteptate scrise de mână, L25), ca rolul authenticated cu JWT-ul fiecărui cont: owner-ul adaugă un destinatar
//    Asigurări (normalizat); refuzuri 23514 (fără adresă, adresă goală, alt fel, alt domeniu, adresa scoasă, departament necunoscut); cont fără
//    drepturi = 42501; celelalte departamente ca înainte; proba (owner) și REZERVAREA REALĂ (cronul) cu polițe fictive: rândurile Asigurări,
//    notificările (modulul + linkul existente), același om pe Financiar + Asigurări = un rând {asigurari, financiar}; mailul real (polite.mjs)
//    pentru Asigurări: linkul contractelor + polițele fără destinatar; ecranul vechi pe baza nouă și ecranul nou pe baza veche (mesajul).
// 3. Livrarea L15 v2: manifestul generat (ROLLBACK) = lista revizuită supabase/tests/<NUME>.l15.obiecte.tsv; livrarea aprobată trece; GLOBAL
//    greșit / manifest incomplet = refuzul RUNNERULUI; dry-run-ul de pe clonă rulează aici și nu lasă nimic; fără migrare pică.
// 4. Refuzurile migrării (nimic schimbat) și ale revenirii (date Asigurări, derivă); apply → revenire → re-apply; după revenire amprenta
//    20261205a e cea livrată (revenirea 20261205a trece în probă), iar cu 20270119a aplicată revenirea 20261205a refuză (ordinea).
// 5. MUTANȚI: comportamentali (postcondițiile scoase: verificările de la 2 trebuie să-i prindă), structurali (postcondițiile îi prind),
//    pe gărzile de stare ale migrării și pe revenire (același scenariu dă alt rezultat).
// Rulare (din rădăcina repo-ului; cere bash + python3 în PATH): npm install --no-save @electric-sql/pglite && node scripts/pglite/test_polite_alerte_asigurari_local.mjs
//   (--scrie-obiecte rescrie lista revizuită L15 din manifestul generat)
import { PGlite } from '@electric-sql/pglite'
import { readFileSync, writeFileSync, mkdtempSync, existsSync, mkdirSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { createHash, randomBytes } from 'node:crypto'
import { tmpdir } from 'node:os'
import { dirname, resolve, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')
const TMP = mkdtempSync(join(tmpdir(), 'pas_'))
const citeste = rel => readFileSync(join(ROOT, rel), 'utf8').replace(/\r/g, '')
const md5 = s => createHash('md5').update(s, 'utf8').digest('hex')
const NUME = '20270119a_polite_alerte_asigurari', NUME_REV = NUME + '_ROLLBACK'
const F_MIG = `supabase/migrations/${NUME}.sql`, F_REV = `supabase/revenire/${NUME_REV}.sql`
const F_DRY = `supabase/tests/${NUME}_dryrun.sql`, F_OBIECTE = `supabase/tests/${NUME}.l15.obiecte.tsv`
const MIG = citeste(F_MIG), REV = citeste(F_REV), DRY = citeste(F_DRY)
const SCHELET = citeste('supabase/tests/20261205a_polite_alerte_schelet.sql')
const M05 = citeste('supabase/migrations/20261205a_polite_alerte.sql')
const REV05 = citeste('supabase/revenire/20261205a_polite_alerte_ROLLBACK.sql')
// codul REAL al mailului (edge polite-alerte-mail) și al mesajelor ecranului
const POLITE = await import(new URL('../../supabase/functions/_shared/polite.mjs', import.meta.url).href)
const UI = await import(new URL('../../src/polite.js', import.meta.url).href)

let esec = 0
const ok = (cond, msg) => { if (cond) console.log('  OK  ' + msg); else { esec++; console.log('  NU  ' + msg) } }
const aplica = (text, lista) => {
  let t = text
  for (const [din, in_] of lista) { if (!t.includes(din)) throw new Error('mutantul nu găsește textul: ' + din.slice(0, 100)); t = t.split(din).join(in_) }
  return t
}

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

// ── baza: schema falsă + 20261205a reală (garda ei) + polițe FICTIVE ──
const U = { OWNER: '00000000-0000-0000-0000-00000000000a', VIEWER: '00000000-0000-0000-0000-00000000000d', ASIG: '00000000-0000-0000-0000-000000000119' }
const EM = 'asigurari.test@gazpet.ro'
const AZI = '2026-12-01' // ziua probei (p_azi explicit: scadențele sunt deterministe)
const POLITE_FIX = `
INSERT INTO public.profiles (id, email, name, is_owner) VALUES ('${U.ASIG}', '${EM}', 'ASIGURARI TEST', false);
INSERT INTO public.contracte_polite (id, contract_id, tip, asigurator, nr_polita, data_expirare, status) VALUES
  (101, 17, 'CAR', 'ASIG A', 'P-101', DATE '2026-12-11', 'activa'),   -- 10 zile: pragul 15
  (102, 18, 'GBE', 'ASIG B', 'P-102', DATE '2027-01-10', 'activa'),   -- 40 de zile: pragul 60
  (103, 17, 'GPL', 'ASIG C', 'P-103', DATE '2027-03-11', 'activa');   -- 100 de zile: niciun prag`
async function livreazaSimplu05(db) {
  await db.exec(`BEGIN ISOLATION LEVEL READ COMMITTED; SELECT set_config('gazpet.livrare_migrare', '20261205a_polite_alerte:' || txid_current(), true);\n${M05}\nCOMMIT;`)
}
async function bazaNoua({ date = true } = {}) {
  const db = await PGlite.create()
  await db.exec(SCHELET)
  await db.exec(`SET cron.timezone = 'GMT'`)
  await livreazaSimplu05(db)
  if (date) await db.exec(POLITE_FIX)
  return db
}

// Livrarea migrării ca runnerul (tiparul 20270111a): plafonul de sesiune ÎNAINTE de BEGIN, marcajele prologului, pasul „înainte” REAL
// (aprobat sau „-”), opțional pasul „după” (manifest „-” = generatorul de manifest) și instrucțiunea finală.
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
// revenirea 20261205a (marcajul ei), terminată cu ROLLBACK: doar dacă gărzile ei trec
async function revenire05Proba(db) {
  try {
    await db.exec(`BEGIN; SELECT set_config('gazpet.revenire_20261205a', 'POLITE_SCOASE:' || txid_current(), true);\n${REV05}\n;`)
    await db.exec('ROLLBACK')
    return { ok: true }
  } catch (e) { try { await db.exec('ROLLBACK') } catch { /* închisă */ } return { ok: false, eroare: String(e.message) } }
}

// starea obiectelor (pentru „nimic schimbat”)
const stare = async db => (await db.query(`SELECT
    (SELECT string_agg(conname || '=' || pg_get_constraintdef(oid), ' | ' ORDER BY conname COLLATE "C") FROM pg_constraint
      WHERE conrelid IN ('public.polite_alerte_destinatari'::regclass, 'public.polite_alerte_jurnal'::regclass) AND contype = 'c') AS checkuri,
    (SELECT string_agg(tgname::text || ':' || tgenabled::text, ',' ORDER BY tgname::text) FROM pg_trigger
      WHERE tgrelid IN ('public.polite_alerte_destinatari'::regclass, 'public.polite_alerte_jurnal'::regclass) AND NOT tgisinternal) AS triggere,
    (SELECT string_agg(p.oid::regprocedure::text || '=' || md5(replace(p.prosrc, chr(13), '')), ',' ORDER BY p.oid::regprocedure::text) FROM pg_proc p
      WHERE p.prosrc ~* '(polite_alerte_destinatari|polite_alerte_jurnal)') AS functii,
    (SELECT string_agg(id || ':' || departament || ':' || fel || ':' || coalesce(email, '-'), ',' ORDER BY id) FROM public.polite_alerte_destinatari) AS lista,
    (SELECT count(*)::int FROM public.polite_alerte_jurnal) AS jurnal`)).rows[0]
const sj = x => JSON.stringify(x)
const CHECK_DEP_VECHI = "CHECK ((departament = ANY (ARRAY['financiar'::text, 'executie'::text, 'ofertare'::text, 'owner'::text])))"
const CHECK_DEP_NOU = "CHECK ((departament = ANY (ARRAY['financiar'::text, 'executie'::text, 'ofertare'::text, 'owner'::text, 'asigurari'::text])))"
const eVeche = s => s.checkuri.includes('polite_alerte_destinatari_departament_check=' + CHECK_DEP_VECHI) && !s.checkuri.includes('polite_dest_asigurari_check')
const eNoua = s => s.checkuri.includes('polite_alerte_destinatari_departament_check=' + CHECK_DEP_NOU) && s.checkuri.includes('polite_dest_asigurari_check')
// amprenta 20261205a recalculată (blocul din migrarea ei) vs. valoarea păstrată în COMMENT
const BLOC05 = (() => { const a = M05.indexOf("  SELECT md5(concat_ws(E'\\n',"), b = M05.indexOf(' INTO v_amprenta;', a); return M05.slice(a, b) })()
const amprenta05 = async db => {
  const r = (await db.query(`${BLOC05.replace(/^\s*SELECT/, 'SELECT')} AS a`)).rows[0].a
  const c = (await db.query(`SELECT substring(obj_description('public.polite_alerte_config'::regclass, 'pg_class') FROM 'amprenta=([0-9a-f]{32})') AS c`)).rows[0].c
  return { r, c, egal: r === c }
}

// ── conturile și pașii ca un cont (rolul authenticated, ambele surse JWT) ──
async function inTx(db, fn) { await db.exec('BEGIN'); try { return await fn() } finally { try { await db.exec('ROLLBACK') } catch { /* închisă */ } } }
const devino = (db, cont) => db.exec(`SET LOCAL ROLE authenticated; SELECT set_config('request.jwt.claim.sub', '${U[cont]}', true),
  set_config('request.jwt.claims', '{"sub":"${U[cont]}","role":"authenticated"}', true);`)
const inapoi = db => db.exec(`RESET ROLE; SELECT set_config('request.jwt.claim.sub', '', true), set_config('request.jwt.claims', '', true);`)
async function incearca(db, sql, params = []) {
  await db.exec('SAVEPOINT s')
  try { const r = await db.query(sql, params); await db.exec('RELEASE SAVEPOINT s'); return { ok: true, rows: r.rows } }
  catch (e) { await db.exec('ROLLBACK TO SAVEPOINT s'); return { ok: false, code: e.code, message: e.message } }
}
const INS = `INSERT INTO public.polite_alerte_destinatari (departament, fel, nume, email) VALUES ($1, $2, $3, $4) RETURNING id, email, tipuri, creat_de`

// ── verificările de comportament (după aplicare); întoarce abaterile ──
async function verifica(db) {
  const ab = []
  const asteapta = (cond, ce) => { if (!cond) ab.push(ce) }
  // 2a. lista, ca owner / cont fără drepturi (în tranzacții anulate)
  await inTx(db, async () => {
    await devino(db, 'OWNER')
    const r = await incearca(db, INS, ['asigurari', 'adresa', 'Responsabil asigurari', '  Asigurari.Test@Gazpet.RO '])
    asteapta(r.ok && r.rows[0].email === EM && sj(r.rows[0].tipuri) === sj(['GBE', 'CAR', 'GPL', 'avans', 'altul']) && r.rows[0].creat_de === U.OWNER,
      `owner-ul adaugă Asigurări (normalizat, toate tipurile, autorul): ${r.ok ? sj(r.rows[0]) : r.code + ' ' + r.message}`)
    for (const [dep, fel, em, ce] of [['asigurari', 'adresa', null, 'fără adresă'], ['asigurari', 'adresa', '   ', 'adresă goală'],
      ['asigurari', 'sef_santier', null, 'fel sef_santier'], ['asigurari', 'manager_proiect', null, 'fel manager_proiect'], ['asigurari', 'owneri', null, 'fel owneri'],
      ['asigurari', 'adresa', 'cineva@exemplu.test', 'alt domeniu'], ['necunoscut', 'adresa', 'x.test@gazpet.ro', 'departament necunoscut']]) {
      const x = await incearca(db, INS, [dep, fel, 'x', em])
      asteapta(!x.ok && x.code === '23514', `Asigurări ${ce} = 23514 (are ${x.ok ? 'ACCEPTAT' : x.code})`)
    }
    if (r.ok) {
      const x = await incearca(db, `UPDATE public.polite_alerte_destinatari SET email = NULL WHERE id = $1 RETURNING id`, [r.rows[0].id])
      asteapta(!x.ok && x.code === '23514' && /polite_dest_asigurari_check/.test(x.message), `adresa scoasă de pe Asigurări = 23514 (are ${x.ok ? 'ACCEPTAT' : x.code})`)
      const ec = UI.mesajScriereDestinatar(x)
      asteapta(/obligatorie/.test(ec), `mesajul ecranului pentru adresa scoasă: ${ec}`)
      const y = await incearca(db, `UPDATE public.polite_alerte_destinatari SET activ = false WHERE id = $1 RETURNING id`, [r.rows[0].id])
      asteapta(y.ok && y.rows.length === 1, 'Asigurări se poate dezactiva (oprirea fără ștergere)')
    }
    // celelalte departamente: ca înainte (Financiar / Ofertare fără adresă = permis, ca rândurile de la instalare)
    for (const dep of ['financiar', 'ofertare']) {
      const x = await incearca(db, INS, [dep, 'adresa', 'Fara adresa ' + dep, null])
      asteapta(x.ok, `${dep} fără adresă rămâne permis (are ${x.ok ? 'ok' : x.code})`)
    }
    const o = await incearca(db, INS, ['owner', 'adresa', 'x', 'o.test@gazpet.ro'])
    asteapta(!o.ok && o.code === '23514', 'Owner cu adresă fixă rămâne refuzat')
  })
  await inTx(db, async () => {
    await devino(db, 'VIEWER')
    const x = await incearca(db, INS, ['asigurari', 'adresa', 'x', 'v.test@gazpet.ro'])
    asteapta(!x.ok && x.code === '42501', `cont fără drepturi adaugă Asigurări = 42501 (are ${x.ok ? 'ACCEPTAT' : x.code})`)
    const v = await incearca(db, `SELECT count(*)::int AS n FROM public.polite_alerte_destinatari`)
    asteapta(v.ok && v.rows[0].n === 0, 'contul fără drepturi nu vede lista')
  })
  // 2b. jurnalul acceptă departamentul; necunoscutul nu
  await inTx(db, async () => {
    const j = await incearca(db, `INSERT INTO public.polite_alerte_jurnal (cheie, lot, zi, sursa, ref_id, prag, departamente, destinatar_email, rand, stare)
      VALUES ('k1', gen_random_uuid(), DATE '${AZI}', 'contract', 1, '15', $1, NULL, '{}'::jsonb, 'proba') RETURNING id`, [['asigurari']])
    const n = await incearca(db, `INSERT INTO public.polite_alerte_jurnal (cheie, lot, zi, sursa, ref_id, prag, departamente, destinatar_email, rand, stare)
      VALUES ('k2', gen_random_uuid(), DATE '${AZI}', 'contract', 1, '15', $1, NULL, '{}'::jsonb, 'proba') RETURNING id`, [['asigurari', 'necunoscut']])
    asteapta(j.ok && !n.ok && n.code === '23514', `jurnal: {asigurari} acceptat, {asigurari, necunoscut} = 23514 (are ${j.ok}/${n.ok ? 'ACCEPTAT' : n.code})`)
  })
  // 2c. proba owner-ului + rezervarea reală a cronului, cu destinatarul Asigurări (scenariul A) — tranzacție anulată
  await inTx(db, async () => {
    await devino(db, 'OWNER')
    const r = await incearca(db, INS, ['asigurari', 'adresa', 'Responsabil asigurari', EM])
    asteapta(r.ok, 'A: destinatarul Asigurări adăugat')
    const p = await incearca(db, `SELECT public.fn_polite_alerte_proba($1::date) AS r`, [AZI])
    await inapoi(db)
    asteapta(p.ok, 'A: proba owner-ului rulează' + (p.ok ? '' : ': ' + p.message))
    const pr = (await db.query(`SELECT rand->>'nr_polita' AS nr, prag, departamente FROM public.polite_alerte_jurnal WHERE stare = 'proba' AND destinatar_email = $1 ORDER BY 1`, [EM])).rows
    asteapta(sj(pr) === sj([{ nr: 'P-101', prag: '15', departamente: ['asigurari'] }, { nr: 'P-102', prag: '60', departamente: ['asigurari'] }]),
      `A: proba pentru Asigurări = P-101 (15) + P-102 (60), {asigurari}: ${sj(pr)}`)
    await db.exec(`UPDATE public.polite_alerte_config SET activ = true WHERE id`)
    const z = await incearca(db, `SELECT public.fn_polite_alerte_rezerva($1::date) AS r`, [AZI])
    asteapta(z.ok && z.rows[0].r.activ === true, 'A: rezervarea cronului trece' + (z.ok ? '' : ': ' + z.message))
    if (!z.ok) return
    const rnd = z.rows[0].r.randuri
    const asig = rnd.filter(x => x.destinatar_email === EM).map(x => [x.rand.nr_polita, x.prag, sj(x.departamente), x.stare]).sort()
    asteapta(sj(asig) === sj([['P-101', '15', '["asigurari"]', 'rezervat'], ['P-102', '60', '["asigurari"]', 'rezervat']]), `A: rezervarea pentru Asigurări: ${sj(asig)}`)
    asteapta(z.rows[0].r.n === rnd.length, 'A: n = lungimea listei')
    const nt = (await db.query(`SELECT modul, title, link_to FROM public.notifications WHERE profile_id = $1 ORDER BY title`, [U.ASIG])).rows
    asteapta(sj(nt) === sj([{ modul: 'Administrativ', title: 'Poliță CAR P-101: expiră în 10 zile', link_to: '/administrativ' },
      { modul: 'Administrativ', title: 'Poliță GBE P-102: expiră în 40 zile', link_to: '/administrativ' }]), `A: notificările Asigurări (modulul și linkul existente): ${sj(nt)}`)
    // mailul real (edge): Asigurări vede polițele fără destinatar; Execuția nu
    const g = POLITE.grupeazaPeDestinatar(rnd)
    const ga = g.find(x => x.email === EM), gs = g.find(x => x.email === 'sef.santier@gazpet.ro')
    const fara = rnd.filter(x => x.stare === 'fara_adresa').length
    asteapta(ga && fara > 0 && ga.faraAdresa.length === fara && gs && gs.faraAdresa.length === 0, `A: Asigurări vede cele ${fara} polițe fără destinatar, Execuția 0 (${ga?.faraAdresa.length}/${gs?.faraAdresa.length})`)
    const m = ga ? POLITE.mailPolite({ randuri: ga.randuri, faraAdresa: ga.faraAdresa }) : { html: '', subiect: '' }
    asteapta(m.html.includes('/administrativ?tab=contracte') && m.html.includes('Ofertare fără destinatar') && m.subiect === 'Polițe de asigurare: 2 expiră curând — PROIECT TEST',
      `A: mailul Asigurări: linkul contractelor, „Ofertare fără destinatar”, subiectul (${m.subiect})`)
  })
  // 2d. același om pe Financiar ȘI pe Asigurări (scenariul B): un singur rând pe poliță, {asigurari, financiar}, notificarea Financiar
  await inTx(db, async () => {
    await devino(db, 'OWNER')
    const a = await incearca(db, INS, ['asigurari', 'adresa', 'R', EM]), f = await incearca(db, INS, ['financiar', 'adresa', 'R', EM])
    await inapoi(db)
    asteapta(a.ok && f.ok, 'B: același om pe Asigurări și Financiar (cheia unică pe departament)')
    await db.exec(`UPDATE public.polite_alerte_config SET activ = true WHERE id`)
    const z = await incearca(db, `SELECT public.fn_polite_alerte_rezerva($1::date) AS r`, [AZI])
    asteapta(z.ok, 'B: rezervarea trece' + (z.ok ? '' : ': ' + z.message))
    if (!z.ok) return
    const rnd = z.rows[0].r.randuri.filter(x => x.destinatar_email === EM).map(x => [x.rand.nr_polita, sj(x.departamente)]).sort()
    asteapta(sj(rnd) === sj([['P-101', '["asigurari","financiar"]'], ['P-102', '["asigurari","financiar"]']]), `B: un rând pe poliță: ${sj(rnd)}`)
    const nt = (await db.query(`SELECT DISTINCT modul, link_to FROM public.notifications WHERE profile_id = $1`, [U.ASIG])).rows
    asteapta(sj(nt) === sj([{ modul: 'Financiar', link_to: '/financiar?tab=garantii' }]), `B: notificarea merge la Financiar: ${sj(nt)}`)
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

// blocurile VALUES din fișiere: [conname, def] (literal '' sau E'')
const blocChk = (t, et) => {
  const a = t.indexOf(`-- >>> CHECK-URI ${et}\n`), b = t.indexOf(`-- <<< CHECK-URI ${et}\n`, a)
  if (a < 0 || b < 0) throw new Error('blocul lipsește: ' + et)
  return [...t.slice(a, b).matchAll(/\('([a-z_]+)', (E?)'((?:[^'\\]|''|\\.)*)'\)/g)].map(m => [m[1], m[2] ? m[3].replace(/\\n/g, '\n').replace(/\\'/g, "'") : m[3].replace(/''/g, "'")])
}
const blocFn = t => { const a = t.indexOf('-- >>> FUNCTII 20261205a\n'); return [...t.slice(a, t.indexOf('-- <<< FUNCTII 20261205a\n', a)).matchAll(/\('([^']+)', '([0-9a-f]{32})'\)/g)].map(m => [m[1], m[2]]) }
const checkuriDb = async (db, t) => (await db.query(`SELECT conname, pg_get_constraintdef(oid) AS d FROM pg_constraint WHERE conrelid = 'public.${t}'::regclass AND contype = 'c' ORDER BY conname COLLATE "C"`)).rows.map(r => [r.conname, r.d])
const corp05 = fn => { const i = M05.indexOf(`CREATE FUNCTION public.${fn}(`); const a = M05.indexOf('AS $fn$', i) + 7; return M05.slice(a, M05.indexOf('$fn$;', a)) }

console.log('1. blocurile scrise în migrare / revenire = calculate de bază')
{
  const db = await bazaNoua()
  const d05 = await checkuriDb(db, 'polite_alerte_destinatari'), j05 = await checkuriDb(db, 'polite_alerte_jurnal')
  ok(sj(blocChk(MIG, '20261205a destinatari')) === sj(d05) && sj(blocChk(REV, '20261205a destinatari')) === sj(d05), `CHECK-urile listei după 20261205a (${d05.length}) = blocurile din migrare ($stare$) și revenire ($post$)`)
  ok(sj(blocChk(MIG, '20261205a jurnal')) === sj(j05) && sj(blocChk(REV, '20261205a jurnal')) === sj(j05), `CHECK-urile jurnalului după 20261205a (${j05.length}) = blocurile din migrare și revenire`)
  const fdb = (await db.query(`SELECT p.oid::regprocedure::text AS f, md5(replace(p.prosrc, chr(13), '')) AS m FROM pg_proc p WHERE p.prosrc ~* '(polite_alerte_destinatari|polite_alerte_jurnal)' ORDER BY 1`)).rows.map(r => [r.f, r.m])
  const ftext = fdb.map(([f]) => [f, md5(corp05(f.slice(0, f.indexOf('('))))])
  const blocuri = MIG.split('-- >>> FUNCTII 20261205a\n').length - 1
  ok(sj(blocFn(MIG)) === sj(fdb) && sj(ftext) === sj(fdb) && sj(blocFn(REV)) === sj(fdb) && blocuri === 2 && fdb.length === 6,
    `funcțiile care numesc tabelele (${fdb.length}): bază = textul 20261205a = blocurile (migrare ×${blocuri}, revenire)`)
  const a = await livreaza(db, MIG)
  ok(a.ok, 'aplicarea (pentru blocurile de după)' + (a.ok ? '' : ': ' + a.eroare))
  const d19 = await checkuriDb(db, 'polite_alerte_destinatari'), j19 = await checkuriDb(db, 'polite_alerte_jurnal')
  ok(sj(blocChk(MIG, '20270119a destinatari')) === sj(d19) && sj(blocChk(REV, '20270119a destinatari')) === sj(d19), 'CHECK-urile listei după 20270119a = blocurile din postcondiție și revenire ($stare$)')
  ok(sj(blocChk(MIG, '20270119a jurnal')) === sj(j19) && sj(blocChk(REV, '20270119a jurnal')) === sj(j19), 'CHECK-urile jurnalului după 20270119a = blocurile din postcondiție și revenire')
  const dif = (x, y) => x.filter(e => !y.some(f => sj(f) === sj(e))).map(e => e[0])
  ok(sj(dif(d19, d05)) === sj(['polite_alerte_destinatari_departament_check', 'polite_dest_asigurari_check']) && sj(dif(d05, d19)) === sj(['polite_alerte_destinatari_departament_check'])
    && sj(dif(j19, j05)) === sj(['polite_alerte_jurnal_departamente_check']) && sj(dif(j05, j19)) === sj(['polite_alerte_jurnal_departamente_check']),
    'diferența 20261205a → 20270119a: doar CHECK-ul de departament (lista + jurnal) schimbat și polite_dest_asigurari_check nou')
  const L = 'LOCK TABLE public.polite_alerte_destinatari, public.polite_alerte_jurnal IN ACCESS EXCLUSIVE MODE NOWAIT;'
  ok(MIG.split(L).length === 2 && MIG.indexOf('DO $lock$') > MIG.indexOf('END $pre$;') && MIG.indexOf('END $lock$;') < MIG.indexOf('DO $stare$')
    && MIG.indexOf('END $stare$;') < MIG.indexOf('ALTER TABLE public.polite_alerte_destinatari DROP CONSTRAINT')
    && REV.split(L).length === 2 && REV.indexOf(L) < REV.indexOf('DO $stare$') && REV.indexOf('END $stare$;') < REV.indexOf('ALTER TABLE'),
  'lock-ul (o instrucțiune, NOWAIT, buget) vine ÎNAINTEA verificărilor de stare și a DDL-ului, în migrare și în revenire (L14)')
  await db.close()
}

console.log('2. comportamentul (pe baza veche: ecranul nou; după aplicare: lista, jurnalul, proba, rezervarea, mailul)')
{
  const db = await bazaNoua()
  // ecranul nou înaintea migrării: Asigurări refuzat de CHECK-ul vechi, cu mesajul „încă neactiv”; restul listei merge
  const v = await inTx(db, async () => { await devino(db, 'OWNER'); return incearca(db, INS, ['asigurari', 'adresa', 'x', EM]) })
  const f = await inTx(db, async () => { await devino(db, 'OWNER'); return incearca(db, INS, ['financiar', 'adresa', 'x', 'f.test@gazpet.ro']) })
  ok(!v.ok && v.code === '23514' && /nu e încă activ/.test(UI.mesajScriereDestinatar(v)) && f.ok, `pe baza fără 20270119a: Asigurări = 23514 → „${UI.mesajScriereDestinatar(v)}”; Financiar merge`)
  const a = await livreaza(db, MIG)
  ok(a.ok && a.note.some(n => /^AMPRENTA_GLOBALA_CITITA inainte: [0-9a-f]{32}/.test(n)) && a.note.some(n => /^20270119a: lock la \d+ ms de la BEGIN \(1 incercari/.test(n))
    && a.note.some(n => /destinatari existenti \(neatinsi\): 6$/.test(n)), 'migrarea se aplică (pasul „înainte” real; lock din prima; 6 destinatari neatinși)' + (a.ok ? '' : ': ' + a.eroare))
  const ab = await verifica(db)
  ab.forEach(x => console.log('     ' + x))
  ok(ab.length === 0, `verificările de comportament (${ab.length} abateri)`)
  // ecranul vechi (lista de azi) pe baza nouă: aceleași rânduri, același cron
  const z = await inTx(db, async () => { await db.exec(`UPDATE public.polite_alerte_config SET activ = true WHERE id`); return incearca(db, `SELECT public.fn_polite_alerte_rezerva($1::date) AS r`, [AZI]) })
  ok(z.ok && z.rows[0].r.n > 0 && z.rows[0].r.randuri.every(x => !x.departamente.includes('asigurari')), `fără destinatari Asigurări rezervarea e ca înainte (${z.ok ? z.rows[0].r.n : z.message} rânduri, niciunul Asigurări)`)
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
  ok(g.ok && G && total === listaObiecte(manifest).length && sj(await stare(b)) === sj(s0),
    `generatorul de manifest: GLOBAL ${G}, ${total} diferențe anunțate = rândurile tipărite; ROLLBACK, starea neschimbată` + (g.ok ? '' : ': ' + g.eroare))
  if (process.argv.includes('--scrie-obiecte')) writeFileSync(join(ROOT, F_OBIECTE),
    `# 20270119a: obiectele din manifestul L15 v2 (familie TAB eticheta TAB operatie), fara amprente; PG17 (constrangerile NOT NULL ale PG18+ scoase)\n` + fara18.join('\n') + '\n')
  const revizuit = existsSync(join(ROOT, F_OBIECTE)) ? listaObiecte(citeste(F_OBIECTE)) : []
  const lipsa = revizuit.filter(x => !fara18.includes(x)), plus = fara18.filter(x => !revizuit.includes(x))
  ok(!lipsa.length && !plus.length, `manifestul generat (${fara18.length} obiecte) = lista revizuită ${F_OBIECTE}; lipsă [${lipsa.join(' | ')}] în plus [${plus.join(' | ')}]`)
  // L25: lista așteptată scrisă aici, independent de fișier și de generator
  const ASTEPTATE = [
    'constrangere\tconstrangere tabel public.polite_alerte_destinatari.polite_alerte_destinatari_departament_check\tschimbat',
    'constrangere\tconstrangere tabel public.polite_alerte_destinatari.polite_dest_asigurari_check\tcreat',
    'constrangere\tconstrangere tabel public.polite_alerte_jurnal.polite_alerte_jurnal_departamente_check\tschimbat',
  ].sort()
  ok(sj(revizuit) === sj(ASTEPTATE), 'lista revizuită = 2 CHECK-uri schimbate + 1 creat, nimic altceva: ' + revizuit.join(' | '))
  const fManifest = join(TMP, `${NUME}.l15.tsv`)
  writeFileSync(fManifest, manifest)
  const gr = await livreaza(b, MIG, { aprobat: 'f'.repeat(32), manifest: fManifest, final: garda(NUME, PLAFON_LIVRARE, 'COMMIT') })
  ok(!gr.ok && /AMPRENTA_GLOBALA_INAINTE/.test(gr.eroare) && sj(await stare(b)) === sj(s0), 'GLOBAL aprobat greșit = refuz AMPRENTA_GLOBALA_INAINTE, nimic schimbat')
  const fIncomplet = join(TMP, 'incomplet', `${NUME}.l15.tsv`)
  mkdirSync(dirname(fIncomplet), { recursive: true })
  writeFileSync(fIncomplet, manifest.split('\n').filter(l => !l.includes('polite_dest_asigurari_check')).join('\n'))
  const gi = await livreaza(b, MIG, { aprobat: G, manifest: fIncomplet, final: garda(NUME, PLAFON_LIVRARE, 'COMMIT') })
  ok(!gi.ok && /AMPRENTA_GLOBALA_DUPA/.test(gi.eroare) && /NEDECLARAT/.test(gi.eroare + gi.note.join('\n')) && sj(await stare(b)) === sj(s0),
    'manifest fără rândul CHECK-ului nou = refuz AMPRENTA_GLOBALA_DUPA (NEDECLARAT), nimic schimbat')
  const j = await livreaza(b, MIG, { aprobat: G, manifest: fManifest, final: garda(NUME, PLAFON_LIVRARE, 'COMMIT') })
  ok(j.ok && j.note.some(m => /^AMPRENTA_GLOBALA dupa: \d+ diferente = manifestul/.test(m))
    && j.note.some(m => new RegExp(`^PLAFON_TIMP ${NUME}: garda trecuta la \\d+ ms de la BEGIN \\(plafon 5000 ms\\)`).test(m))
    && j.note.some(m => new RegExp(`^LOCK_TINUT ${NUME}: `).test(m) && !/nedeclarat/.test(m)),
  'livrarea aprobată: diferența = manifestul; PLAFON_TIMP (5000); LOCK_TINUT declarat' + (j.ok ? '' : ': ' + j.eroare))
  const s1 = await stare(b)
  ok(eNoua(s1) && s1.lista === s0.lista && s1.functii === s0.functii, 'după livrarea aprobată: CHECK-urile noi, lista și funcțiile neatinse')
  const nr = async () => (await b.query(`SELECT (SELECT count(*) FROM public.profiles)::int AS u, (SELECT count(*) FROM public.contracte_polite)::int AS p,
      (SELECT count(*) FROM public.notifications)::int AS n, (SELECT proba_la::text FROM public.polite_alerte_config) AS proba`)).rows[0]
  const nr0 = await nr()
  const note = []
  let eroareDry = null
  try { await b.exec(DRY, { onNotice: n => note.push(n.message) }) } catch (e) { eroareDry = e.message; try { await b.exec('ROLLBACK') } catch { /* închisă */ } }
  const asteptate = ['t_lista OK', 't_jurnal OK', 't_proba OK', 'TOTUL OK']
  ok(!eroareDry && asteptate.every(t => note.some(n => n.startsWith('DRY 20270119a ' + t)))
    && note.some(n => /^DRY 20270119a t_proba OK \([1-9]\d* polite in prag azi pentru Asigurari\)$/.test(n)), `dry-run: ${asteptate.length} blocuri OK` + (eroareDry ? ': ' + eroareDry : ' — ' + note.filter(n => n.startsWith('DRY')).join(' / ')))
  ok(sj(await nr()) === sj(nr0) && sj(await stare(b)) === sj(s1), 'dry-run: ROLLBACK, nimic rămas (conturi, polițe, notificări, proba, lista, jurnalul)')
  const fara = await bazaNoua()
  let ef = null
  try { await fara.exec(DRY) } catch (e) { ef = e.message; try { await fara.exec('ROLLBACK') } catch { /* închisă */ } }
  ok(/t_lista FAIL/.test(ef || ''), 'dry-run pe baza fără 20270119a = eșec (t_lista): ' + (ef || 'TRECE').slice(0, 90))
  await fara.close(); await b.close()
}

console.log('4. refuzurile migrării (pe bază nouă, nimic schimbat) și revenirea')
const CALC_SCHIMBAT = (() => { const c = corp05('fn_polite_alerte_calculeaza'); return `CREATE OR REPLACE FUNCTION public.fn_polite_alerte_calculeaza(p_azi date)
RETURNS TABLE(cheie text, sursa text, ref_id bigint, prag text, data_expirare date, departamente text[], destinatar_email text, profile_id uuid, rand jsonb)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $fn$${c.replace("WHERE activ)", "WHERE activ AND departament <> 'ofertare')")}$fn$;` })()
for (const [eticheta, opt, motiv, pregatire] of [
  ['fără marcajul runnerului', { marcaj: false }, /garda start invalida/],
  ['fără plafonul tranzacției', { plafon: null, marcajPlafon: null }, /PLAFON_TRANZACTIE lipsa/],
  ['cu plafonul 2000', { plafon: 2000, marcajPlafon: 2000 }, /PLAFON_TRANZACTIE lipsa/],
  ['plafon fără marcajul prologului', { marcajPlafon: null }, /PLAFON_TRANZACTIE lipsa/],
  ['fără pasul „înainte” L15 v2', { ag: false }, /AMPRENTA_GLOBALA_LIPSA/],
  ['un CHECK în plus pe listă', {}, /CHECK-urile polite_alerte_destinatari difera de 20261205a: \+polite_dest_alt/,
    `ALTER TABLE public.polite_alerte_destinatari ADD CONSTRAINT polite_dest_alt CHECK (nume IS DISTINCT FROM 'x')`],
  ['CHECK-ul de departament schimbat', {}, /difera de 20261205a: polite_alerte_destinatari_departament_check$/,
    `ALTER TABLE public.polite_alerte_destinatari DROP CONSTRAINT polite_alerte_destinatari_departament_check, ADD CONSTRAINT polite_alerte_destinatari_departament_check CHECK (departament <> '')`],
  ['CHECK-ul jurnalului schimbat', {}, /CHECK-urile polite_alerte_jurnal difera de 20261205a: polite_alerte_jurnal_departamente_check$/,
    `ALTER TABLE public.polite_alerte_jurnal DROP CONSTRAINT polite_alerte_jurnal_departamente_check, ADD CONSTRAINT polite_alerte_jurnal_departamente_check CHECK (cardinality(departamente) >= 1)`],
  ['CHECK-ul de adresă al jurnalului scos', {}, /CHECK-urile polite_alerte_jurnal difera de 20261205a: polite_jurnal_adresa_check$/,
    `ALTER TABLE public.polite_alerte_jurnal DROP CONSTRAINT polite_jurnal_adresa_check`],
  ['alt trigger pe listă', {}, /triggerele polite_alerte_destinatari \/ polite_alerte_jurnal difera/,
    `CREATE TRIGGER trg_a_alt BEFORE INSERT ON public.polite_alerte_destinatari FOR EACH ROW EXECUTE FUNCTION public.fn_polite_dest_normalizeaza()`],
  ['un trigger pe jurnal', {}, /triggerele polite_alerte_destinatari \/ polite_alerte_jurnal difera/,
    `CREATE TRIGGER trg_j_alt BEFORE INSERT ON public.polite_alerte_jurnal FOR EACH ROW EXECUTE FUNCTION public.fn_polite_dest_normalizeaza()`],
  ['triggerul de normalizare dezactivat', {}, /triggerele polite_alerte_destinatari \/ polite_alerte_jurnal difera/,
    `ALTER TABLE public.polite_alerte_destinatari DISABLE TRIGGER trg_polite_dest_normalizeaza`],
  ['calculul alertelor schimbat (filtru pe departament)', {}, /functiile care folosesc lista \/ jurnalul difera de 20261205a: fn_polite_alerte_calculeaza\(date\)$/, CALC_SCHIMBAT],
  ['o funcție nouă care citește lista', {}, /functiile care folosesc lista \/ jurnalul difera de 20261205a: \+zz_lista\(\)$/,
    `CREATE FUNCTION public.zz_lista() RETURNS bigint LANGUAGE sql AS $f$ SELECT count(*) FROM public.polite_alerte_destinatari WHERE departament = 'financiar' $f$`],
  ['o funcție în altă schemă care scrie jurnalul', {}, /\+x\.zz_jurnal\(\)$/,
    `CREATE SCHEMA x; CREATE FUNCTION x.zz_jurnal() RETURNS void LANGUAGE sql AS $f$ DELETE FROM public.POLITE_ALERTE_JURNAL $f$`],
]) {
  const b = await bazaNoua()
  if (pregatire) await b.exec(pregatire)
  const inainte = await stare(b)
  const r = await livreaza(b, MIG, opt)
  ok(!r.ok && motiv.test(r.eroare) && sj(inainte) === sj(await stare(b)), `${eticheta}: refuz, nimic schimbat (${(r.eroare || 'APLICAT').slice(0, 130)})`)
  await b.close()
}
{
  // ordinea revenirilor: cu 20270119a aplicată revenirea 20261205a refuză (amprenta ei acoperă CHECK-urile); după revenirea 20270119a trece
  const db = await bazaNoua()
  const s0 = await stare(db), am0 = await amprenta05(db)
  const r0 = await revenire05Proba(db)
  ok(am0.egal && r0.ok, `baza: amprenta 20261205a recalculată = cea păstrată (${am0.r}); revenirea 20261205a trece în probă (ROLLBACK)` + (r0.ok ? '' : ': ' + r0.eroare))
  const a = await livreaza(db, MIG)
  const am1 = await amprenta05(db), r1 = await revenire05Proba(db)
  ok(a.ok && !am1.egal && !r1.ok && /20261205a revenire/.test(r1.eroare), 'cu 20270119a aplicată: amprenta 20261205a diferă, revenirea 20261205a refuză: ' + (r1.eroare || 'TRECE').slice(0, 100))
  const s1 = await stare(db)
  ok(!(await revino(db, REV, { plafon: 5000 })).ok && sj(await stare(db)) === sj(s1), 'revenirea cu plafonul 5000 = refuz (cere 2000)')
  ok(!(await revino(db, REV, { nume: NUME })).ok, 'revenirea cu marcajul migrării = refuz')
  ok(!(await revino(db, REV, { marcaj: false })).ok, 'revenirea fără marcaj = refuz')
  // revenirea imediată (fără date noi): starea de dinainte, amprenta 20261205a livrată, revenirea 20261205a trece din nou
  const vi = await revino(db)
  const si = await stare(db), ami = await amprenta05(db), ri = await revenire05Proba(db)
  ok(vi.ok && sj(si) === sj(s0) && ami.egal && ami.r === am0.r && ri.ok,
    'revenirea imediată: starea = cea de dinainte (CHECK-uri, triggere, funcții, listă, jurnal); amprenta 20261205a = cea livrată; revenirea 20261205a trece în probă'
    + (vi.ok ? (ri.ok ? '' : ': ' + ri.eroare) : ': ' + vi.eroare))
  const ar = await livreaza(db, MIG)
  ok(ar.ok, 're-aplicarea după revenirea imediată' + (ar.ok ? '' : ': ' + ar.eroare))
  // date Asigurări: destinatar, apoi proba, apoi jurnal real — fiecare refuz numărat, nimic schimbat
  await db.exec(`INSERT INTO public.polite_alerte_destinatari (departament, fel, nume, email) VALUES ('asigurari', 'adresa', 'R', '${EM}')`)
  let s = await stare(db), v = await revino(db)
  ok(!v.ok && /exista date Asigurari \(1 destinatari, 0 randuri reale de jurnal, 0 randuri de proba\)/.test(v.eroare) && sj(await stare(db)) === sj(s), 'revenirea cu un destinatar Asigurări = refuz numărat, nimic schimbat: ' + (v.eroare || 'APLICAT').slice(0, 110))
  await db.exec(`BEGIN; SET LOCAL ROLE authenticated; SELECT set_config('request.jwt.claim.sub', '${U.OWNER}', true); SELECT public.fn_polite_alerte_proba('${AZI}'::date); COMMIT;`)
  await db.exec(`DELETE FROM public.polite_alerte_destinatari WHERE departament = 'asigurari'`)
  s = await stare(db); v = await revino(db)
  ok(!v.ok && /exista date Asigurari \(0 destinatari, 0 randuri reale de jurnal, 2 randuri de proba\)/.test(v.eroare) && sj(await stare(db)) === sj(s), 'revenirea cu probă Asigurări rămasă = refuz numărat: ' + (v.eroare || 'APLICAT').slice(0, 110))
  await db.exec(`INSERT INTO public.polite_alerte_jurnal (cheie, lot, zi, sursa, ref_id, prag, departamente, destinatar_email, rand, stare)
    VALUES ('istoric', gen_random_uuid(), DATE '${AZI}', 'contract', 101, '15', ARRAY['asigurari'], '${EM}', '{}'::jsonb, 'trimis')`)
  s = await stare(db); v = await revino(db)
  ok(!v.ok && /\(0 destinatari, 1 randuri reale de jurnal, 2 randuri de proba\)/.test(v.eroare) && sj(await stare(db)) === sj(s), 'revenirea cu istoric Asigurări în jurnal = refuz numărat: ' + (v.eroare || 'APLICAT').slice(0, 110))
  await db.exec(`DELETE FROM public.polite_alerte_jurnal WHERE 'asigurari' = ANY (departamente)`)
  const ok2 = await revino(db)
  const s2 = await stare(db), am2 = await amprenta05(db)
  ok(ok2.ok && eVeche(s2) && s2.checkuri === s0.checkuri && s2.triggere === s0.triggere && s2.functii === s0.functii && am2.egal,
    'revenirea după curățenie: CHECK-urile identice cu cele de dinainte (nume + definiții), triggerele și funcțiile neatinse, amprenta 20261205a livrată' + (ok2.ok ? '' : ': ' + ok2.eroare))
  const x = await inTx(db, async () => { await devino(db, 'OWNER'); return incearca(db, INS, ['asigurari', 'adresa', 'x', EM]) })
  ok(!x.ok && x.code === '23514', 'după revenire: Asigurări refuzat din nou de CHECK-ul vechi')
  const v2 = await revino(db)
  ok(!v2.ok && /CHECK-urile polite_alerte_destinatari difera de 20270119a/.test(v2.eroare), 'revenirea pe starea veche = refuz: ' + (v2.eroare || '').slice(0, 100))
  const a2 = await livreaza(db, MIG)
  ok(a2.ok, 're-aplicarea după revenire' + (a2.ok ? '' : ': ' + a2.eroare))
  const ab = await verifica(db)
  ok(ab.length === 0, `re-aplicarea după revenire + verificările (${ab.length} abateri${ab.length ? ': ' + ab[0] : ''})`)
  await db.close()
}
// deriva după livrare: revenirea refuză cu ce diferă, nimic schimbat
for (const [nume, pregatire, re] of [
  ['un CHECK în plus pe listă', `ALTER TABLE public.polite_alerte_destinatari ADD CONSTRAINT polite_dest_alt CHECK (nume IS DISTINCT FROM 'x')`, /difera de 20270119a: \+polite_dest_alt$/],
  ['CHECK-ul Asigurări scos', `ALTER TABLE public.polite_alerte_destinatari DROP CONSTRAINT polite_dest_asigurari_check`, /difera de 20270119a: polite_dest_asigurari_check$/],
  ['CHECK-ul jurnalului schimbat', `ALTER TABLE public.polite_alerte_jurnal DROP CONSTRAINT polite_alerte_jurnal_departamente_check, ADD CONSTRAINT polite_alerte_jurnal_departamente_check CHECK (true)`,
    /CHECK-urile polite_alerte_jurnal difera de 20270119a: polite_alerte_jurnal_departamente_check$/],
  ['un trigger pe jurnal', `CREATE TRIGGER trg_j_alt BEFORE INSERT ON public.polite_alerte_jurnal FOR EACH ROW EXECUTE FUNCTION public.fn_polite_dest_normalizeaza()`, /triggerele .* difera de 20270119a/],
  ['calculul alertelor schimbat', CALC_SCHIMBAT, /functiile care folosesc lista \/ jurnalul difera de 20261205a: fn_polite_alerte_calculeaza\(date\)$/],
  ['o funcție nouă care folosește Asigurări', `CREATE FUNCTION public.zz_asig() RETURNS bigint LANGUAGE sql AS $f$ SELECT count(*) FROM public.polite_alerte_destinatari WHERE departament = 'asigurari' $f$`,
    /difera de 20261205a: \+zz_asig\(\)$/],
]) {
  const db = await bazaNoua()
  await livreaza(db, MIG)
  await db.exec(pregatire)
  const s = await stare(db)
  const v = await revino(db)
  ok(!v.ok && re.test(v.eroare) && sj(await stare(db)) === sj(s), `revenirea refuză (${nume}), nimic schimbat: ${(v.eroare || 'APLICAT').slice(0, 130)}`)
  await db.close()
}

console.log('5. mutanți')
const FARA_POST = t => { const a = t.indexOf('DO $post$'), b = t.indexOf('END $post$;') + 'END $post$;'.length; if (a < 0) throw new Error('$post$'); return t.slice(0, a) + "DO $post$ BEGIN RAISE NOTICE 'postconditii scoase (mutant)'; END $post$;" + t.slice(b) }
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
const ADD_ASIG = ",\n  ADD CONSTRAINT polite_dest_asigurari_check CHECK (departament <> 'asigurari' OR email IS NOT NULL);"
const JURNAL_NOU = "departamente <@ ARRAY['financiar'::text, 'executie'::text, 'ofertare'::text, 'owner'::text, 'asigurari'::text]);"
const DEP_NOU = "CHECK (departament = ANY (ARRAY['financiar'::text, 'executie'::text, 'ofertare'::text, 'owner'::text, 'asigurari'::text]))"
const MUTANTI = [
  ['M1 fără adresa obligatorie pe Asigurări', [[DEP_NOU + ADD_ASIG, DEP_NOU + ';']]],
  ['M2 jurnalul fără departamentul nou', [[JURNAL_NOU, "departamente <@ ARRAY['financiar'::text, 'executie'::text, 'ofertare'::text, 'owner'::text]);"]]],
  ['M3 lista fără departamentul nou', [[DEP_NOU + ',', "CHECK (departament = ANY (ARRAY['financiar'::text, 'executie'::text, 'ofertare'::text, 'owner'::text])),"]]],
  ['M4 adresa obligatorie pe toate departamentele', [[ADD_ASIG, ",\n  ADD CONSTRAINT polite_dest_asigurari_check CHECK (email IS NOT NULL OR departament IN ('executie', 'owner'));"]]],
  ['M5 adresa obligatorie inversată (Asigurări fără adresă)', [[ADD_ASIG, ",\n  ADD CONSTRAINT polite_dest_asigurari_check CHECK (departament <> 'asigurari' OR email IS NULL);"]]],
  ['M6 jurnalul fără cardinalitate și cu orice departament', [[`CHECK (cardinality(departamente) >= 1 AND ${JURNAL_NOU}`, 'CHECK (true);']]],
  ['M7 Asigurări fără verificarea domeniului (CHECK-ul de adresă scos)', [[ADD_ASIG, ",\n  DROP CONSTRAINT polite_dest_email_check" + ADD_ASIG]]],
]
for (const [nume, inl] of MUTANTI) {
  let ab
  try { ab = await comport(FARA_POST(aplica(MIG, inl))) } catch (e) { ab = ['excepție: ' + e.message] }
  ok(ab.length > 0, `${nume} pică comportamental (${ab[0] || 'NU a picat'})`)
}
console.log('   structurali (cu postcondiții: aplicarea e refuzată, nimic schimbat)')
for (const [nume, inl, re] of [
  ['S1 fără adresa obligatorie', MUTANTI[0][1], /postconditie: CHECK-urile polite_alerte_destinatari: polite_dest_asigurari_check$/],
  ['S2 jurnalul fără departamentul nou', MUTANTI[1][1], /postconditie: CHECK-urile polite_alerte_jurnal: polite_alerte_jurnal_departamente_check$/],
  ['S3 un CHECK în plus', [[ADD_ASIG, ADD_ASIG.slice(0, -1) + ",\n  ADD CONSTRAINT polite_dest_zz CHECK (true);"]], /postconditie: CHECK-urile polite_alerte_destinatari: \+polite_dest_zz$/],
  ['S4 un trigger în plus pe jurnal', [[JURNAL_NOU, JURNAL_NOU + "\nCREATE TRIGGER trg_j_zz BEFORE INSERT ON public.polite_alerte_jurnal FOR EACH ROW EXECUTE FUNCTION public.fn_polite_dest_normalizeaza();"]], /postconditie: triggerele/],
  ['S5 o funcție a alertei rescrisă', [[JURNAL_NOU, JURNAL_NOU + '\n' + CALC_SCHIMBAT]], /postconditie: functiile alertei: fn_polite_alerte_calculeaza\(date\)$/],
]) {
  const db = await bazaNoua()
  const s = await stare(db)
  const r = await livreaza(db, aplica(MIG, inl))
  ok(!r.ok && re.test(r.eroare) && sj(await stare(db)) === sj(s), `${nume}: refuzat de postcondiții (${(r.eroare || 'APLICAT').slice(0, 110)})`)
  await db.close()
}
console.log('   pe gărzile de stare ale migrării și pe revenire (același scenariu, alt rezultat)')
const rezultat = async (scenariu, text) => {
  const db = await bazaNoua()
  try { const r = await scenariu(db, text); return `${r.ok ? 'APLICAT' : 'REFUZ ' + r.eroare} | ${sj(await stare(db))}` } finally { await db.close() }
}
const SCEN = {
  faraL15: (db, t) => livreaza(db, t, { ag: false }),
  checkLista: async (db, t) => { await db.exec(`ALTER TABLE public.polite_alerte_destinatari DROP CONSTRAINT polite_dest_email_check`); return livreaza(db, t) },
  checkJurnal: async (db, t) => { await db.exec(`ALTER TABLE public.polite_alerte_jurnal DROP CONSTRAINT polite_jurnal_adresa_check`); return livreaza(db, t) },
  trigger: async (db, t) => { await db.exec(`ALTER TABLE public.polite_alerte_destinatari DISABLE TRIGGER trg_polite_dest_normalizeaza`); return livreaza(db, t) },
  trigJurnal: async (db, t) => { await db.exec(`CREATE TRIGGER trg_j_alt BEFORE INSERT ON public.polite_alerte_jurnal FOR EACH ROW EXECUTE FUNCTION public.fn_polite_dest_normalizeaza()`); return livreaza(db, t) },
  functie: async (db, t) => { await db.exec(`CREATE FUNCTION public.zz_lista() RETURNS bigint LANGUAGE sql AS $f$ SELECT count(*) FROM public.polite_alerte_destinatari $f$`); return livreaza(db, t) },
  revDest: async (db, t) => { await livreaza(db, MIG); await db.exec(`INSERT INTO public.polite_alerte_destinatari (departament, fel, nume, email) VALUES ('asigurari', 'adresa', 'R', '${EM}')`); return revino(db, t) },
  revProba: async (db, t) => { await livreaza(db, MIG); await db.exec(`INSERT INTO public.polite_alerte_jurnal (cheie, lot, zi, sursa, ref_id, prag, departamente, destinatar_email, rand, stare) VALUES ('p', gen_random_uuid(), DATE '${AZI}', 'contract', 101, '15', ARRAY['asigurari'], NULL, '{}'::jsonb, 'proba')`); return revino(db, t) },
  revReal: async (db, t) => { await livreaza(db, MIG); await db.exec(`INSERT INTO public.polite_alerte_jurnal (cheie, lot, zi, sursa, ref_id, prag, departamente, destinatar_email, rand, stare) VALUES ('r', gen_random_uuid(), DATE '${AZI}', 'contract', 101, '15', ARRAY['asigurari', 'financiar'], '${EM}', '{}'::jsonb, 'trimis')`); return revino(db, t) },
  revFn: async (db, t) => { await livreaza(db, MIG); await db.exec(CALC_SCHIMBAT); return revino(db, t) },
  revCheck: async (db, t) => { await livreaza(db, MIG); await db.exec(`ALTER TABLE public.polite_alerte_destinatari DROP CONSTRAINT polite_dest_asigurari_check`); return revino(db, t) },
  revTrig: async (db, t) => { await livreaza(db, MIG); await db.exec(`ALTER TABLE public.polite_alerte_destinatari DISABLE TRIGGER trg_polite_dest_normalizeaza`); return revino(db, t) },
}
const RAU_LISTA = "  IF v_rau IS NOT NULL THEN RAISE EXCEPTION '20270119a: CHECK-urile polite_alerte_destinatari difera de 20261205a: %', v_rau; END IF;\n"
const RAU_JURNAL = "  IF v_rau IS NOT NULL THEN RAISE EXCEPTION '20270119a: CHECK-urile polite_alerte_jurnal difera de 20261205a: %', v_rau; END IF;\n"
const TRIG_MIG = "    RAISE EXCEPTION '20270119a: triggerele polite_alerte_destinatari / polite_alerte_jurnal difera de 20261205a';\n"
const FN_MIG = "  IF v_rau IS NOT NULL THEN RAISE EXCEPTION '20270119a: functiile care folosesc lista / jurnalul difera de 20261205a: %', v_rau; END IF;\n"
for (const [nume, fisier, inl, scenariu] of [
  ['P1 migrare: fără garda AMPRENTA_GLOBALA', 'mig', [["    RAISE EXCEPTION '20270119a: AMPRENTA_GLOBALA_LIPSA: livrarea cere amprenta globala L15 v2 a runnerului (--amprenta-globala + --diferente-globale); nimic schimbat';\n", '']], 'faraL15'],
  ['P2 migrare: fără verificarea CHECK-urilor listei', 'mig', [[RAU_LISTA, '']], 'checkLista'],
  ['P3 migrare: fără verificarea CHECK-urilor jurnalului', 'mig', [[RAU_JURNAL, '']], 'checkJurnal'],
  ['P4a migrare: fără verificarea triggerelor (jurnal)', 'mig', [[TRIG_MIG, '    NULL;\n']], 'trigJurnal'],
  ['P4b migrare: fără verificarea triggerelor (normalizarea dezactivată)', 'mig', [[TRIG_MIG, '    NULL;\n']], 'trigger'],
  ['P4c migrare: triggerul doar după nume (fără stare)', 'mig', [["tgname::text || ':' || tgenabled::text || ':' || tgtype::text", "tgname::text || ':O:' || tgtype::text"]], 'trigger'],
  ['P5 migrare: fără verificarea funcțiilor', 'mig', [[FN_MIG, '']], 'functie'],
  ['R1 revenire: fără refuzul pe destinatari', 'rev', [['  IF v_dest > 0 OR v_real > 0 OR v_proba > 0 THEN', '  IF v_real > 0 OR v_proba > 0 THEN']], 'revDest'],
  ['R2 revenire: fără refuzul pe probă', 'rev', [['  IF v_dest > 0 OR v_real > 0 OR v_proba > 0 THEN', '  IF v_dest > 0 OR v_real > 0 THEN']], 'revProba'],
  ['R3 revenire: fără refuzul pe istoric', 'rev', [['  IF v_dest > 0 OR v_real > 0 OR v_proba > 0 THEN', '  IF v_dest > 0 OR v_proba > 0 THEN']], 'revReal'],
  ['R4 revenire: fără verificarea funcțiilor', 'rev', [["  IF v_rau IS NOT NULL THEN RAISE EXCEPTION '20270119a revenire: functiile care folosesc lista / jurnalul difera de 20261205a: %', v_rau; END IF;\n", '']], 'revFn'],
  ['R5 revenire: fără verificarea CHECK-urilor listei', 'rev', [["  IF v_rau IS NOT NULL THEN RAISE EXCEPTION '20270119a revenire: CHECK-urile polite_alerte_destinatari difera de 20270119a: %', v_rau; END IF;\n", '']], 'revCheck'],
  ['R6 revenire: fără verificarea triggerelor', 'rev', [["    RAISE EXCEPTION '20270119a revenire: triggerele polite_alerte_destinatari / polite_alerte_jurnal difera de 20270119a';\n", "    NULL;\n"]], 'revTrig'],
]) {
  const orig = fisier === 'mig' ? MIG : REV
  let ro, rm
  try { ro = await rezultat(SCEN[scenariu], orig); rm = await rezultat(SCEN[scenariu], aplica(orig, inl)) } catch (e) { ro = 'x'; rm = 'x'; console.log('     ' + e.message) }
  ok(ro !== rm && /^REFUZ/.test(ro), `${nume} prins: original «${ro.slice(0, 90)}» ≠ mutant «${rm.slice(0, 90)}»`)
}

console.log(esec ? `\nEȘEC: ${esec} verificări picate` : '\nTOATE VERIFICĂRILE AU TRECUT')
process.exit(esec ? 1 : 0)
