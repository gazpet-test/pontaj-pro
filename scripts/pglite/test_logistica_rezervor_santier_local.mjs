// Proba LOCALĂ a migrării 20270210a (Logistică / QR: rezervorul șantierului + alimentarea QR din rezervor prin RPC) pe PGlite — NU atinge nicio bază reală.
// Baza: schema falsă supabase/tests/20270210a_logistica_rezervor_santier_schelet.sql (forma din dump-ul clonei 176 a tabelelor atinse, trigger-ele
// lui logistica_alimentari cu corpul exact, rolurile Supabase, privilegiile implicite). Aplicarea: ca runnerul (marcaj + plafon 5000 + pașii L15 v2
// generați: manifestul cu ROLLBACK, apoi livrarea aprobată + garda finală reală). Datele: sintetice (șantierele 4 / 6 / 7 / 8 / 9, rezervoarele R1–R7).
// Secțiuni (--sectiune t0,t1,…; implicit toate):
//   t0  validatorul runnerului, refuzurile migrării (marcaj, L15, plafon, trigger-e schimbate), livrarea L15 v2 (manifestul = lista revizuită),
//       blocul AMPRENTA identic în migrare și revenire, reaplicarea
//   t1  drepturile: funcțiile noi doar pentru service_role (anon / authenticated = 42501), definiția unică a rezervorului QR (L19)
//   t2  RPC-ul pe toate ramurile: alimentarea (stoc, preț, ziua din România, activ), idempotența (aceeași cheie / alte date), refuzurile fără scriere
//   t3  GATE 0e (scripts/control_0e.sql, verbatim): nicio funcție nouă expusă
//   t4  revenirea: refuzuri (marcaj, configurare / istoric nou, amprentă), aplicare → revenire → reaplicare, starea de dinainte
//   t5  MUTANȚI ai migrării (fiecare TREBUIE prins de comportament; cu postcondițiile întregi, refuzat la aplicare)
//   t6  propunerea de date (previzualizarea din scripts/logistica/20270210a_propunere_rezervor_santier.sql) pe date sintetice
// Concurența reală (două sesiuni) nu se poate în PGlite (o conexiune): supabase/tests/20270210a_logistica_rezervor_santier_concurenta.sh (pe clonă).
// Rulare (din rădăcina repo-ului; cere bash + python3 în PATH): npm install --no-save @electric-sql/pglite && node scripts/pglite/test_logistica_rezervor_santier_local.mjs
//   (--scrie-obiecte rescrie lista revizuită L15 din manifestul generat)
import { PGlite } from '@electric-sql/pglite'
import { readFileSync, writeFileSync, mkdtempSync, existsSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { tmpdir } from 'node:os'
import { randomBytes, randomUUID } from 'node:crypto'
import { dirname, resolve, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')
const TMP = mkdtempSync(join(tmpdir(), 'qrrez_'))
const citeste = rel => readFileSync(join(ROOT, rel), 'utf8').replace(/\r/g, '')
const NUME = '20270210a_logistica_rezervor_santier'
const F_MIG = `supabase/migrations/${NUME}.sql`
const F_REV = `supabase/revenire/${NUME}_ROLLBACK.sql`
const F_OBIECTE = `supabase/tests/${NUME}.l15.obiecte.tsv`
const SCHELET = citeste(`supabase/tests/${NUME}_schelet.sql`)
const MIG = citeste(F_MIG)
const REV = citeste(F_REV)
const arg = n => { const i = process.argv.indexOf(n); return i >= 0 ? process.argv[i + 1] : null }
const SECTIUNI = (arg('--sectiune') || 't0,t1,t2,t3,t4,t5,t6').split(',')
const ruleaza = s => SECTIUNI.includes(s)
const gen = (...a) => execFileSync('bash', [join(ROOT, 'scripts/livrare_amprenta_gen.sh'), ...a], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })

let esec = 0
const ok = (cond, msg) => { if (cond) console.log('  OK  ' + msg); else { esec++; console.log('  NU  ' + msg) } }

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

// ── date sintetice: șantierele, rezervoarele, utilajele, angajații ──
// S4 = un rezervor propriu activ (R1) + unul extern (R3) + unul propriu inactiv (R4) → exact UNUL eligibil
// S6 = R2 (stoc mic, fără preț anterior); S7 = fără rezervor; S8 = șantier inactiv (cu R7); S9 = două rezervoare proprii active (R5, R6)
const DATE = `
INSERT INTO public.sites (id, name, active) VALUES (4, 'SANT_T_LOT1', true), (6, 'SANT_T_LOT2', true), (7, 'SANT_T_FARA', true), (8, 'SANT_T_INCHIS', false), (9, 'SANT_T_DOUA', true);
INSERT INTO public.logistica_rezervoare (id, nume, tip, activ, stoc_curent_litri) VALUES
  (1, 'REZ_T_1', 'rezervor_propriu', true, 1000), (2, 'REZ_T_2', 'rezervor_propriu', true, 50), (3, 'STATIE_T_EXT', 'statie_externa', true, 0),
  (4, 'REZ_T_4_INACTIV', 'rezervor_propriu', false, 500), (5, 'REZ_T_5', 'rezervor_propriu', true, 300), (6, 'REZ_T_6', 'rezervor_propriu', true, 300),
  (7, 'REZ_T_7', 'rezervor_propriu', true, 300), (8, 'REZ_T_8_NELEGAT', 'rezervor_propriu', true, 300);
SELECT setval('public.logistica_rezervoare_id_seq', 100);
INSERT INTO public.logistica_active (id, cod_intern, marca, model, nr_inmatriculare, km_actuali, ore_functionare_actuale) VALUES
  (101, 'UT_T_101', 'MARCA_T', 'EXCAVATOR_T', NULL, NULL, 1000), (102, 'UT_T_102', 'MARCA_T', 'AUTO_T', 'PH01TST', 50000, NULL);
INSERT INTO public.employees (id, name) VALUES (500, 'SOFER_T UNU'), (501, 'SOFER_T DOI');
-- un preț anterior pe R1 (7,5 lei/L), introdus de mână
INSERT INTO public.logistica_alimentari (active_id, data_alimentare, cantitate_litri, rezervor_id, statie_combustibil, pret_per_litru, pret_total)
  VALUES (101, DATE '2026-11-01', 10, 1, 'REZ_T_1', 7.5, 75);`
// legăturile rezervor → șantier (după migrare: coloana nouă)
const LEGATURI = `UPDATE public.logistica_rezervoare SET site_id = v.s FROM (VALUES (1, 4), (3, 4), (4, 4), (2, 6), (7, 8), (5, 9), (6, 9)) v(r, s) WHERE id = v.r;`
async function bazaNoua() {
  const db = new PGlite()
  await db.exec(SCHELET)
  await db.exec(DATE)
  return db
}
const blocAmprenta = t => { const i = t.indexOf('AMPRENTA_20270210a_INCEPUT'), j = t.indexOf('-- AMPRENTA_20270210a_SFARSIT'); return i < 0 || j < 0 ? null : t.slice(t.indexOf('\n', i) + 1, j) }
const constanteAmprenta = t => [...t.matchAll(/IS DISTINCT FROM '([0-9a-f]{32})' THEN\n    RAISE NOTICE 'AMPRENTA_20270210a_TEXT/g)].map(x => x[1])
async function caRunner(db, nume, text, { plafon = PLAFON_LIVRARE, marcajPlafon = true, marcaj = true, l15 = 'inainte', aprobat = '-', manifest = '-', final = 'COMMIT' } = {}) {
  const pre = plafon ? `SET transaction_timeout = ${plafon};` : 'SET transaction_timeout = 0;'
  const mp = marcajPlafon ? `SELECT set_config('gazpet.plafon_tranzactie', '${plafon}:' || txid_current(), true);` : ''
  const mk = marcaj ? `SELECT set_config('gazpet.livrare_migrare', '${nume}:' || txid_current(), true);` : ''
  const T = randomBytes(8).toString('hex')
  const ina = l15 === 'nimic' ? '' : gen('inainte', T, aprobat)
  const dupa = l15 === 'livrare' ? gen('dupa', T, aprobat, manifest) : ''
  const jurnal = []
  try {
    await db.exec('RESET ROLE; ' + pre)
    await db.exec(`BEGIN ISOLATION LEVEL READ COMMITTED; ${mk} ${mp}`)
    await db.exec(ina + '\n' + text + '\n;\n' + dupa, { onNotice: n => jurnal.push(n.message) })
    await db.exec(final, { onNotice: n => jurnal.push(n.message) })
  } catch (e) { try { await db.exec('ROLLBACK') } catch { /* deja anulată */ } e.jurnal = jurnal; throw e } finally { await db.exec('SET transaction_timeout = 0;') }
  return jurnal
}
const aplicaMig = (db, text = MIG, o) => caRunner(db, NUME, text, o)
const revino = (db, text = REV, o) => caRunner(db, NUME + '_ROLLBACK', text, { l15: 'nimic', plafon: PLAFON_REVENIRE, ...o })
const listaObiecte = text => text.split('\n').filter(l => l && !l.startsWith('#')).map(l => l.split('\t').slice(0, 3).join('\t')).sort()
async function aplicaLivrare(db, text = MIG) {
  let jg = []
  try { jg = await caRunner(db, NUME, text, { l15: 'livrare', final: 'ROLLBACK' }) } catch (e) { jg = e.jurnal || []; console.log('     ' + e.message) }
  const G = (jg.map(m => m.match(/^AMPRENTA_GLOBALA_CITITA inainte: ([0-9a-f]{32})/)).find(Boolean) || [])[1]
  const manifest = jg.filter(m => m.startsWith('L15_DIF ')).map(m => m.slice('L15_DIF '.length)).join('\n') + '\n'
  const fara18 = listaObiecte(manifest).filter(x => !/_not_null\t/.test(x))
  if (process.argv.includes('--scrie-obiecte')) writeFileSync(join(ROOT, F_OBIECTE),
    `# 20270210a: obiectele din manifestul L15 v2 (familie TAB eticheta TAB operatie), fara amprente; PG17 (constrangerile NOT NULL ale PG18 scoase)\n`
    + fara18.join('\n') + '\n')
  const revizuit = existsSync(join(ROOT, F_OBIECTE)) ? listaObiecte(citeste(F_OBIECTE)) : []
  const lipsa = revizuit.filter(x => !fara18.includes(x)), plus = fara18.filter(x => !revizuit.includes(x))
  ok(G && fara18.length > 0 && !lipsa.length && !plus.length, `manifestul generat (${fara18.length} obiecte, fără NOT NULL PG18) = lista revizuită; lipsă [${lipsa.join(' | ')}] în plus [${plus.join(' | ')}]`)
  const fManifest = join(TMP, `${NUME}.l15.tsv`)
  writeFileSync(fManifest, manifest)
  const j = await caRunner(db, NUME, text, { l15: 'livrare', aprobat: G, manifest: fManifest, final: garda(NUME, PLAFON_LIVRARE, 'COMMIT') })
  ok(j.some(m => /^AMPRENTA_GLOBALA dupa: \d+ diferente = manifestul/.test(m)) && j.some(m => new RegExp(`^PLAFON_TIMP ${NUME}: garda trecuta la \\d+ ms de la BEGIN \\(plafon 5000 ms\\)`).test(m))
    && j.some(m => new RegExp(`^LOCK_TINUT ${NUME}: `).test(m) && !/nedeclarat/.test(m)), 'livrarea aprobată: diferența = manifestul; PLAFON_TIMP (5000); LOCK_TINUT declarat')
  return j
}
function aplica(text, lista) {
  let t = text
  for (const [din, in_] of lista || []) {
    if (!t.includes(din)) throw new Error('mutantul nu găsește textul: ' + din.slice(0, 90))
    if (t.split(din).length !== 2) throw new Error('mutantul găsește textul de mai multe ori: ' + din.slice(0, 90))
    t = t.split(din).join(in_)
  }
  return t
}
const eroare = async p => { try { await p; return null } catch (e) { return e.message } }
const q1 = async (db, sql, p) => (await db.query(sql, p)).rows[0]
const val = async (db, sql, p) => { const r = await q1(db, sql, p); return r ? Object.values(r)[0] : undefined }
// o instrucțiune ca un rol al aplicației (L25: SET LOCAL ROLE + claim-ul sub, ca PostgREST); întoarce rândurile sau codul erorii
async function caRol(db, rol, sql, params, { tz } = {}) {
  await db.exec(`RESET ROLE; BEGIN; SET LOCAL ROLE ${rol};${tz ? ` SET LOCAL timezone = '${tz}';` : ''}`)
  try { const r = await db.query(sql, params); await db.exec('COMMIT'); return { rows: r.rows } }
  catch (e) { await db.exec('ROLLBACK'); return { err: e.code || 'X', msg: e.message } }
}
const SEMN = 'public.fn_qr_alimentare_oscar($1::uuid, $2::integer, $3::integer, $4::numeric, $5::integer, $6::integer, $7::integer, $8::numeric, $9::numeric, $10::text, $11::text, $12::text)'
// apelul RPC-ului ca funcția edge (service_role); p = { cerere, activ, santier, litri, sofer, ore, km, foto }
async function RPC(db, p, o = {}) {
  const a = [p.cerere ?? null, p.activ ?? 101, p.santier ?? 4, p.litri ?? 100, p.sofer ?? 500, p.ore ?? null, p.km ?? null, 44.9, 26.0,
    p.foto ?? null, 'UA_T', '[QR] Șofer: SOFER_T UNU']
  const r = await caRol(db, o.rol || 'service_role', `SELECT ${SEMN} AS r`, a, o)
  return r.err ? r : r.rows[0].r
}
// calea pozei pompei ca funcția edge: <activ>/oscar_<cheie>_<sha256 conținut>.jpg (sha-ul aici e fictiv, dar de forma corectă)
const FOTO = (k, v = 'a', activ = 101) => `${activ}/oscar_${k}_${v.repeat(64)}.jpg`
// ziua calendaristică din România, calculată INDEPENDENT de SQL (L25)
const ziuaRO = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Bucharest', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date())
const stoc = async (db, id) => Number(await val(db, 'SELECT stoc_curent_litri::text AS s FROM public.logistica_rezervoare WHERE id = $1', [id]))
const nrAlim = async db => Number(await val(db, 'SELECT count(*)::int AS n FROM public.logistica_alimentari'))

// comportamentul (grupuri, ca mutanții să poată ținti); întoarce lista abaterilor
async function verifica(db, { doar } = {}) {
  const ab = []
  const vrea = g => !doar || doar.includes(g)
  const cere = (c, m) => { if (!c) ab.push(m) }
  if (vrea('definitie')) {
    const r = (await caRol(db, 'service_role', 'SELECT rezervor_id, site_id, nume FROM public.fn_qr_rezervoare_santier(NULL) ORDER BY rezervor_id')).rows || []
    cere(JSON.stringify(r.map(x => [x.rezervor_id, x.site_id])) === JSON.stringify([[1, 4], [2, 6], [5, 9], [6, 9], [7, 8]]),
      `definitie: rezervoarele QR = R1/S4, R2/S6, R5/S9, R6/S9, R7/S8 (fără extern, inactiv, nelegat): ${JSON.stringify(r)}`)
    const r4 = (await caRol(db, 'service_role', 'SELECT rezervor_id FROM public.fn_qr_rezervoare_santier(4)')).rows || []
    cere(r4.length === 1 && r4[0].rezervor_id === 1, `definitie: șantierul 4 → doar R1: ${JSON.stringify(r4)}`)
  }
  if (vrea('drepturi')) {
    for (const rol of ['anon', 'authenticated']) {
      const a = await RPC(db, { cerere: randomUUID(), ore: 1100 }, { rol })
      cere(a.err === '42501', `drepturi: ${rol} cheamă fn_qr_alimentare_oscar → ${a.err || JSON.stringify(a)}`)
      const b = await caRol(db, rol, 'SELECT * FROM public.fn_qr_rezervoare_santier(4)')
      cere(b.err === '42501', `drepturi: ${rol} cheamă fn_qr_rezervoare_santier → ${b.err || 'TRECE'}`)
    }
  }
  if (vrea('alimentare')) {
    const n0 = await nrAlim(db), s0 = await stoc(db, 1)
    const k = randomUUID()
    const r = await RPC(db, { cerere: k, litri: 100, ore: 1234, foto: FOTO(k) })
    cere(r.ok === true && r.deja === false && r.rezervor_id === 1 && r.statie === 'REZ_T_1 (vrac propriu)' && r.data_alimentare === ziuaRO(),
      `alimentare: răspunsul ${JSON.stringify(r)} (ziua RO ${ziuaRO()})`)
    const a = await q1(db, `SELECT active_id, data_alimentare::text AS d, cantitate_litri::text AS c, rezervor_id, site_id, statie_combustibil AS st, pret_per_litru::text AS p,
      pret_total::text AS t, qr_status AS qs, qr_sursa AS qu, qr_sofer_id AS so, ore_la_alimentare AS o, km_la_alimentare AS km, qr_foto_pompa_path AS f,
      qr_foto_path AS fb, bon_comun_id AS b, sursa_alocare_santier AS sa, qr_cerere_id::text AS k FROM public.logistica_alimentari WHERE id = $1`, [r.alimentare_id ?? -1])
    cere(a && a.active_id === 101 && a.d === ziuaRO() && a.c === '100.00' && a.rezervor_id === 1 && a.site_id === 4 && a.st === 'REZ_T_1 (vrac propriu)'
      && a.p === '7.5000' && a.t === '750.00' && a.qs === 'matched_oscar' && a.qu === 'oscar' && a.so === 500 && a.o === 1234 && a.km === null
      && a.f === FOTO(k) && a.fb === null && a.b === null && a.sa === 'qr' && a.k === k, `alimentare: rândul scris ${JSON.stringify(a)}`)
    cere(await stoc(db, 1) === s0 - 100, `alimentare: stocul R1 ${s0} → ${await stoc(db, 1)} (așteptat ${s0 - 100})`)
    cere(Number(await val(db, 'SELECT ore_functionare_actuale::text AS o FROM public.logistica_active WHERE id = 101')) === 1234, 'alimentare: orele utilajului urcate de trigger')
    // idempotența: aceeași cheie + aceleași date = același rând, stocul nu mai scade
    const r2 = await RPC(db, { cerere: k, litri: 100, ore: 1234, foto: FOTO(k) })
    cere(r2.ok === true && r2.deja === true && r2.alimentare_id === r.alimentare_id && await nrAlim(db) === n0 + 1 && await stoc(db, 1) === s0 - 100,
      `idempotenta: retrimiterea → ${JSON.stringify(r2)}, rânduri ${await nrAlim(db) - n0}, stoc ${await stoc(db, 1)}`)
    // aceeași cheie, alte date = CERERE_ALTA, nimic scris
    for (const [et, alt] of [['litri', { litri: 101, ore: 1234 }], ['ore', { litri: 100, ore: 1235 }], ['santier', { litri: 100, ore: 1234, santier: 6 }],
      ['sofer', { litri: 100, ore: 1234, sofer: 501 }], ['activ', { litri: 100, ore: 1234, activ: 102, foto: FOTO(k, 'a', 102) }], ['foto', { litri: 100, ore: 1234, foto: null }], ['alta poza', { litri: 100, ore: 1234, foto: FOTO(k, 'b') }]]) {
      const r3 = await RPC(db, { cerere: k, foto: FOTO(k), ...alt })
      cere(r3.ok === false && r3.cod === 'CERERE_ALTA' && await nrAlim(db) === n0 + 1 && await stoc(db, 1) === s0 - 100, `idempotenta: aceeași cheie, alt ${et} → ${JSON.stringify(r3)}`)
    }
    // mașina (km), cu altă cheie: rând nou
    const r4 = await RPC(db, { cerere: randomUUID(), activ: 102, litri: 40.5, km: 50100 })
    cere(r4.ok === true && r4.deja === false && await stoc(db, 1) === s0 - 140.5, `alimentare: mașină cu km → ${JSON.stringify(r4)}, stoc ${await stoc(db, 1)}`)
  }
  if (vrea('pret')) {
    const r = await RPC(db, { cerere: randomUUID(), santier: 6, litri: 10, ore: 1300 })
    const a = r.ok ? await q1(db, 'SELECT pret_per_litru::text AS p, pret_total::text AS t, rezervor_id FROM public.logistica_alimentari WHERE id = $1', [r.alimentare_id]) : null
    cere(a && a.p === '10.0000' && a.t === '100.00' && a.rezervor_id === 2, `pret: fără preț anterior pe R2 → 10 lei/L: ${JSON.stringify(r)} ${JSON.stringify(a)}`)
  }
  if (vrea('zi')) {
    // ziua = România, oricare ar fi fusul sesiunii: la orice oră, unul din cele două fusuri extreme are altă zi decât București
    for (const tz of ['Pacific/Kiritimati', 'Pacific/Pago_Pago']) {
      const r = await RPC(db, { cerere: randomUUID(), santier: 6, litri: 1, ore: 1301 }, { tz })
      cere(r.ok === true && r.data_alimentare === ziuaRO(), `zi: sesiunea în ${tz} → ${r.data_alimentare} (așteptat ${ziuaRO()})`)
    }
  }
  if (vrea('refuzuri')) {
    const n0 = await nrAlim(db), st0 = JSON.stringify((await db.query('SELECT id, stoc_curent_litri::text AS s FROM public.logistica_rezervoare ORDER BY id')).rows)
    const cazuri = [
      ['fără rezervor pe șantier', { santier: 7, ore: 1 }, 'FARA_REZERVOR'],
      ['două rezervoare pe șantier', { santier: 9, ore: 1 }, 'MAI_MULTE_REZERVOARE'],
      ['șantier inactiv', { santier: 8, ore: 1 }, 'SANTIER_INACTIV'],
      ['șantier inexistent', { santier: 999, ore: 1 }, 'SANTIER_INVALID'],
      ['utilaj inexistent', { activ: 999, ore: 1, foto: null }, 'UTILAJ_INVALID'],
      ['stoc insuficient', { santier: 6, litri: 60, ore: 1 }, 'STOC_INSUFICIENT'],
      ['cantitate 0', { litri: 0, ore: 1 }, 'CANTITATE_INVALIDA'],
      ['cantitate peste 2000', { litri: 2000.01, ore: 1 }, 'CANTITATE_INVALIDA'],
      ['cantitate cu 3 zecimale', { litri: 12.345, ore: 1 }, 'CANTITATE_INVALIDA'],
      ['fără citire de bord', {}, 'CITIRE_BORD_LIPSA'],
      ['ore peste plafon', { ore: 100000 }, 'CITIRE_BORD_INVALIDA'],
      ['km zero', { km: 0 }, 'CITIRE_BORD_INVALIDA'],
      ['fără cheie', { cerere: null, ore: 1 }, 'CERERE_LIPSA'],
      ['poza pe calea altei chei', { ore: 1, foto: FOTO(randomUUID()) }, 'FOTO_INVALIDA'],
      ['poza fără sha256', { ore: 1, foto: '101/oscar_x_pompa.jpg' }, 'FOTO_INVALIDA'],
      ['poza altui utilaj', { ore: 1, activ: 101, foto: '102/oscar_x_' + 'a'.repeat(64) + '.jpg' }, 'FOTO_INVALIDA'],
    ]
    for (const [et, p, cod] of cazuri) {
      const r = await RPC(db, { cerere: randomUUID(), ...p })
      cere(r.ok === false && r.cod === cod, `refuz: ${et} → ${JSON.stringify(r)} (așteptat ${cod})`)
    }
    const r9 = await RPC(db, { cerere: randomUUID(), santier: 9, ore: 1 })
    cere(r9.numar === 2, `refuz: numărul de rezervoare raportat ${r9.numar}`)
    const r6 = await RPC(db, { cerere: randomUUID(), santier: 6, litri: 60, ore: 1 })
    cere(r6.rezervor === 'REZ_T_2' && Number(r6.stoc) > 0 && Number(r6.stoc) < 60, `refuz: stocul raportat ${JSON.stringify(r6)}`)
    cere(await nrAlim(db) === n0 && JSON.stringify((await db.query('SELECT id, stoc_curent_litri::text AS s FROM public.logistica_rezervoare ORDER BY id')).rows) === st0,
      'refuzuri: nimic scris (rânduri, stocuri)')
  }
  return ab
}

// ══════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
if (ruleaza('t0')) {
  console.log('t0. validatorul runnerului, refuzurile migrării, livrarea L15 v2')
  {
    const vm = validator(join(ROOT, F_MIG), '--plafon-tranzactie-ms', String(PLAFON_LIVRARE))
    ok(vm.ok && /^OK \d+ /.test(vm.out), 'migrarea trece validatorul cu 5000: ' + vm.out)
    const vm2 = validator(join(ROOT, F_MIG), '--plafon-tranzactie-ms', '2000')
    ok(!vm2.ok && /PLAFON_DIFERIT/.test(vm2.out), 'migrarea cu runnerul la 2000 = refuz')
    const vr = validator(join(ROOT, F_REV), '--plafon-tranzactie-ms', String(PLAFON_REVENIRE))
    ok(vr.ok && /^OK \d+ /.test(vr.out), 'revenirea trece validatorul cu 2000: ' + vr.out)
  }
  const db = await bazaNoua()
  ok(/garda start invalida/.test(await eroare(aplicaMig(db, MIG, { marcaj: false })) || ''), 'fără marcajul runnerului = refuz')
  ok(/AMPRENTA_GLOBALA_LIPSA/.test(await eroare(aplicaMig(db, MIG, { l15: 'nimic' })) || ''), 'fără pasul L15 „înainte” al runnerului = refuz')
  ok(/PLAFON_TRANZACTIE lipsa/.test(await eroare(aplicaMig(db, MIG, { plafon: 2000 })) || ''), 'plafonul 2000 în loc de 5000 = refuz')
  // un trigger în plus / o funcție de trigger schimbată pe alimentări = refuz (RPC-ul se bazează pe ele)
  await db.exec(`CREATE TRIGGER t_strain BEFORE UPDATE ON public.logistica_alimentari FOR EACH ROW EXECUTE FUNCTION public.fn_alimentari_auto_rezervor()`)
  ok(/trigger-ele lui logistica_alimentari nu sunt cele revizuite/.test(await eroare(aplicaMig(db)) || ''), 'un trigger în plus pe logistica_alimentari = refuz')
  await db.exec(`DROP TRIGGER t_strain ON public.logistica_alimentari`)
  const corp = await val(db, `SELECT prosrc FROM pg_proc WHERE proname = 'update_stoc_rezervor'`)
  await db.exec(`CREATE OR REPLACE FUNCTION public.update_stoc_rezervor() RETURNS trigger LANGUAGE plpgsql SET search_path TO 'public', 'pg_temp' AS $x$ begin RETURN COALESCE(NEW, OLD); end; $x$`)
  ok(/trigger-ele lui logistica_alimentari nu sunt cele revizuite/.test(await eroare(aplicaMig(db)) || ''), 'corpul update_stoc_rezervor schimbat = refuz')
  await db.query(`SELECT 1`); await db.exec(`CREATE OR REPLACE FUNCTION public.update_stoc_rezervor() RETURNS trigger LANGUAGE plpgsql SET search_path TO 'public', 'pg_temp' AS $x$${corp}$x$`)
  await db.exec(`CREATE TRIGGER t_strain2 BEFORE UPDATE ON public.logistica_rezervoare FOR EACH ROW EXECUTE FUNCTION public.fn_alimentari_auto_rezervor()`)
  ok(/logistica_rezervoare are trigger-e nerevizuite/.test(await eroare(aplicaMig(db)) || ''), 'un trigger pe logistica_rezervoare = refuz')
  await db.exec(`DROP TRIGGER t_strain2 ON public.logistica_rezervoare`)
  ok(Number(await val(db, `SELECT count(*)::int FROM pg_proc WHERE proname LIKE 'fn\\_qr\\_%'`)) === 0
    && Number(await val(db, `SELECT count(*)::int FROM pg_attribute WHERE ((attname = 'qr_cerere_id' AND attrelid = 'public.logistica_alimentari'::regclass) OR (attname = 'site_id' AND attrelid = 'public.logistica_rezervoare'::regclass)) AND NOT attisdropped`)) === 0,
    'după refuzuri: nimic creat')
  await db.close()
}

// baza principală (aplicată ca la livrare)
const DB = await bazaNoua()
const STARE = async db => (await q1(db, `SELECT jsonb_build_object(
  'col', (SELECT string_agg(c.relname || '.' || a.attname || ':' || format_type(a.atttypid, a.atttypmod) || ':' || a.attnotnull || ':' || coalesce(a.attacl::text, '-'), ',' ORDER BY c.relname, a.attnum)
          FROM pg_attribute a JOIN pg_class c ON c.oid = a.attrelid WHERE c.relnamespace = 'public'::regnamespace AND c.relkind = 'r' AND a.attnum > 0 AND NOT a.attisdropped),
  'con', (SELECT string_agg(k.conname || ' ' || pg_get_constraintdef(k.oid), ',' ORDER BY k.conname) FROM pg_constraint k JOIN pg_class c ON c.oid = k.conrelid WHERE c.relnamespace = 'public'::regnamespace AND k.contype <> 'n'),
  'idx', (SELECT string_agg(pg_get_indexdef(i.indexrelid), ',' ORDER BY 1) FROM pg_index i JOIN pg_class c ON c.oid = i.indrelid WHERE c.relnamespace = 'public'::regnamespace),
  'trg', (SELECT string_agg(t.tgname, ',' ORDER BY t.tgname) FROM pg_trigger t WHERE NOT t.tgisinternal),
  'pol', (SELECT string_agg(p.polname, ',' ORDER BY p.polname) FROM pg_policy p),
  'acl', (SELECT string_agg(c.relname || '=' || coalesce(c.relacl::text, '-'), ',' ORDER BY c.relname) FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace),
  'fn', (SELECT string_agg(p.proname || ':' || md5(p.prosrc) || ':' || coalesce(p.proacl::text, '-'), ',' ORDER BY p.proname) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace),
  'rel', (SELECT string_agg(c.relname, ',' ORDER BY c.relname) FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace)) AS s`)).s
const S_INAINTE = await STARE(DB)
{
  const t1 = blocAmprenta(MIG), t2 = blocAmprenta(REV)
  if (ruleaza('t0')) {
    ok(t1 && t1 === t2, `blocul AMPRENTA identic în migrare și revenire (${t1?.length} / ${t2?.length} caractere)`)
    const k1 = constanteAmprenta(MIG), k2 = constanteAmprenta(REV)
    ok(k1.length === 1 && k2.length === 1 && k1[0] === k2[0], `aceeași constantă în ambele fișiere (${k1} / ${k2})`)
  }
  let j = []
  try { j = ruleaza('t0') ? await aplicaLivrare(DB) : await aplicaMig(DB) } catch (e) { console.log('     ' + e.message); (e.jurnal || []).filter(m => /AMPRENTA_20270210a_TEXT|TRIGGERE_ALIMENTARI/.test(m)).forEach(m => console.log('     ' + m)) }
  if (ruleaza('t0')) {
    ok(j.some(m => /^20270210a: lock la \d+ ms de la BEGIN/.test(m)), 'NOTICE: lock-urile de aplicare')
    ok(/QR_REZERVOR_DEJA_APLICATA/.test(await eroare(aplicaMig(DB)) || ''), 'a doua aplicare = QR_REZERVOR_DEJA_APLICATA')
  }
  await DB.exec(LEGATURI)
}

if (ruleaza('t1') || ruleaza('t2')) {
  console.log('t1–t2. drepturile, definiția unică, RPC-ul pe toate ramurile')
  const doar = [...(ruleaza('t1') ? ['definitie', 'drepturi'] : []), ...(ruleaza('t2') ? ['alimentare', 'pret', 'zi', 'refuzuri'] : [])]
  const ab = await verifica(DB, { doar })
  ok(ab.length === 0, `toate verificările de comportament (${doar.join(', ')})` + (ab.length ? ':\n       - ' + ab.join('\n       - ') : ''))
}

if (ruleaza('t3')) {
  console.log('t3. GATE 0e (scripts/control_0e.sql, verbatim) — nicio funcție nouă expusă')
  const C0E = citeste('scripts/control_0e.sql')
  const g0e = async db => (await db.query(C0E)).rows.map(x => `${x.functie} | ${x.motive}`)
  const dbB = await bazaNoua(); const inainte = await g0e(dbB); await dbB.close()
  const dupa = await g0e(DB)
  ok(JSON.stringify(dupa) === JSON.stringify(inainte) && !dupa.some(x => /fn_qr_/.test(x)), `GATE 0e: ${inainte.length} → ${dupa.length} rânduri, niciunul fn_qr_*`)
}

if (ruleaza('t4')) {
  console.log('t4. revenirea')
  ok(/garda invalida/.test(await eroare(revino(DB, REV, { marcaj: false })) || ''), 'revenirea fără marcaj = refuz')
  ok(/starea nu e cea din 20270210a \(obiectele migrarii lipsesc\)/.test(await eroare(revino(await bazaNoua())) || ''), 'revenirea pe o bază fără migrare = refuz al gărzii')
  const db = await bazaNoua()
  const s0 = await STARE(db)
  await aplicaMig(db)
  // configurare nouă (rezervor legat) = refuz; istoric nou (cheie de cerere) = refuz
  await db.exec(`UPDATE public.logistica_rezervoare SET site_id = 4 WHERE id = 1`)
  const e1 = await eroare(revino(db))
  ok(/ISTORIC_NOU: 1 rezervoare legate de santier, 0 alimentari/.test(e1 || ''), `rezervor legat = refuz: ${(e1 || 'TRECE').slice(0, 140)}`)
  const r = await RPC(db, { cerere: randomUUID(), ore: 1500 })
  await db.exec(`UPDATE public.logistica_rezervoare SET site_id = NULL`)
  const e2 = await eroare(revino(db))
  ok(r.ok && /ISTORIC_NOU: 0 rezervoare legate de santier, 1 alimentari cu cheie de cerere QR/.test(e2 || ''), `alimentare cu cheie = refuz: ${(e2 || 'TRECE').slice(0, 140)}`)
  await db.exec(`UPDATE public.logistica_alimentari SET qr_cerere_id = NULL`)
  // amprenta schimbată → refuz
  await db.exec('GRANT EXECUTE ON FUNCTION public.fn_qr_rezervoare_santier(integer) TO authenticated')
  ok(/AMPRENTA obiectelor migrarii/.test(await eroare(revino(db)) || ''), 'drepturile unei funcții schimbate = refuz al revenirii')
  await db.exec('REVOKE EXECUTE ON FUNCTION public.fn_qr_rezervoare_santier(integer) FROM authenticated')
  // corpul RPC-ului schimbat după migrare (altă versiune decât cea revizuită) → refuz
  const corp = await val(db, `SELECT prosrc FROM pg_proc WHERE proname = 'fn_qr_alimentare_oscar'`)
  await db.exec(`CREATE OR REPLACE FUNCTION public.fn_qr_alimentare_oscar(p_cerere uuid, p_active_id integer, p_site_id integer, p_cantitate numeric, p_sofer_id integer,
    p_ore integer, p_km integer, p_geo_lat numeric, p_geo_lng numeric, p_foto_pompa text, p_user_agent text, p_observatii text) RETURNS jsonb
    LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public, pg_temp AS $x$${corp.replace('CERERE_LIPSA', 'CERERE_LIPSA_ALTA')}$x$`)
  ok(/AMPRENTA obiectelor migrarii/.test(await eroare(revino(db)) || ''), 'corpul RPC-ului schimbat = refuz al revenirii')
  await db.exec(`CREATE OR REPLACE FUNCTION public.fn_qr_alimentare_oscar(p_cerere uuid, p_active_id integer, p_site_id integer, p_cantitate numeric, p_sofer_id integer,
    p_ore integer, p_km integer, p_geo_lat numeric, p_geo_lng numeric, p_foto_pompa text, p_user_agent text, p_observatii text) RETURNS jsonb
    LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public, pg_temp AS $x$${corp}$x$`)
  // aplicare → revenire → stare identică → reaplicare → comportament
  const jr = await revino(db)
  const s1 = await STARE(db)
  ok(Array.isArray(jr) && JSON.stringify(s1) === JSON.stringify(s0),
    'revenirea: schema identică cu starea de dinainte (coloane, drepturi, constrângeri, indexuri, trigger-e, politici, ACL, funcții, relații)')
  await aplicaMig(db)
  await db.exec(LEGATURI)
  await db.exec(`UPDATE public.logistica_active SET ore_functionare_actuale = 1000 WHERE id = 101`)   // alimentarea de mai sus (1500 h) a urcat orele
  const ab = await verifica(db, { doar: ['definitie', 'drepturi', 'alimentare', 'refuzuri'] })
  ok(ab.length === 0, 'reaplicarea după revenire: comportamentul' + (ab.length ? ': ' + ab.join(' | ') : ''))
  ok(JSON.stringify(S_INAINTE) === JSON.stringify(s0), 'starea de dinainte e aceeași pe două baze noi (determinism)')
  await db.close()
}

if (ruleaza('t5')) {
  console.log('t5. MUTANȚI ai migrării (comportament: postcondițiile scoase, ca mutantul să ajungă la verificări; apoi refuzul postcondițiilor)')
  const POST = '-- ─── 5. Postcondiții'
  const MUTANTI = [
    ['fără verificarea cheii existente (retrimiterea scrie din nou)', [['  IF FOUND THEN\n    IF v_ex.active_id', '  IF false THEN\n    IF v_ex.active_id']], ['alimentare']],
    ['cheia comparată fără cantitate', [['       AND v_ex.cantitate_litri IS NOT DISTINCT FROM p_cantitate AND v_ex.qr_sofer_id', '       AND v_ex.qr_sofer_id']], ['alimentare']],
    ['definiția fără filtrul „activ”', [["   WHERE r.activ IS TRUE AND r.tip = 'rezervor_propriu'", "   WHERE r.tip = 'rezervor_propriu'"]], ['definitie', 'alimentare']],
    ['definiția fără filtrul de tip (stațiile externe numărate)', [["   WHERE r.activ IS TRUE AND r.tip = 'rezervor_propriu'", '   WHERE r.activ IS TRUE']], ['definitie', 'alimentare']],
    ['„cel cu stocul cel mai mare” în loc de refuz la mai multe rezervoare', [["  IF cardinality(v_acum) > 1 THEN RETURN jsonb_build_object('ok', false, 'cod', 'MAI_MULTE_REZERVOARE', 'numar', cardinality(v_acum)); END IF;\n", '']], ['refuzuri']],
    ['fără verificarea stocului', [["  IF coalesce(v_rez.stoc_curent_litri, 0) <= 0 OR v_rez.stoc_curent_litri < p_cantitate THEN", '  IF false THEN']], ['refuzuri']],
    ['fără refuzul șantierului inactiv', [["  IF v_activ IS FALSE THEN RETURN jsonb_build_object('ok', false, 'cod', 'SANTIER_INACTIV'); END IF;\n", '']], ['refuzuri']],
    ['ziua UTC / a sesiunii în loc de România', [["  v_azi := (now() AT TIME ZONE 'Europe/Bucharest')::date;", '  v_azi := current_date;']], ['zi']],
    ['zecimalele în plus rotunjite în tăcere', [[' OR p_cantitate <> round(p_cantitate, 2) THEN', ' THEN']], ['refuzuri']],
    ['citirea de bord neobligatorie', [["  IF p_ore IS NULL AND p_km IS NULL THEN RETURN jsonb_build_object('ok', false, 'cod', 'CITIRE_BORD_LIPSA'); END IF;\n", '']], ['refuzuri']],
    ['RPC-ul lăsat la PUBLIC (fără REVOKE)', [['REVOKE ALL ON FUNCTION public.fn_qr_alimentare_oscar(uuid, integer, integer, numeric, integer, integer, integer, numeric, numeric, text, text, text)\n  FROM PUBLIC, anon, authenticated;\n', '']], ['drepturi']],
    ['definiția lăsată la authenticated', [['REVOKE ALL ON FUNCTION public.fn_qr_rezervoare_santier(integer) FROM PUBLIC, anon, authenticated;', 'REVOKE ALL ON FUNCTION public.fn_qr_rezervoare_santier(integer) FROM PUBLIC, anon;']], ['drepturi']],
    ['fără lock / verificare pe utilaj', [["  PERFORM 1 FROM public.logistica_active la WHERE la.id = p_active_id FOR KEY SHARE;\n  IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'cod', 'UTILAJ_INVALID'); END IF;\n", '']], ['refuzuri']],
    ['poza fără verificarea căii (cheie + sha256)', [["  IF p_foto_pompa IS NOT NULL\n     AND p_foto_pompa !~", "  IF false\n     AND p_foto_pompa !~"]], ['refuzuri']],
    ['prețul fără rezerva de 10 lei/L', [['  v_pret := coalesce(nullif(v_pret, 0), 10.0);', '  v_pret := coalesce(v_pret, 0);']], ['pret']],
  ]
  for (const [nume, lista, grupuri] of MUTANTI) {
    let text
    try { text = aplica(MIG, lista) } catch (e) { ok(false, `mutantul „${nume}”: ${e.message}`); continue }
    const db = await bazaNoua()
    let ab
    try {
      await aplicaMig(db, text.slice(0, text.indexOf(POST)))
      await db.exec(LEGATURI)
      ab = await verifica(db, { doar: grupuri })
    } catch (e) { ab = ['aplicarea a picat: ' + e.message] }
    ok(ab.length > 0, `mutantul „${nume}” e prins de comportament (${ab.length}): ${ab.join(' | ').slice(0, 200) || 'NIMIC'}`)
    await db.close()
    const db2 = await bazaNoua()
    const err = await eroare(aplicaMig(db2, text))
    ok(/20270210a post:/.test(err || ''), `mutantul „${nume}” e refuzat la aplicare de postcondiții (${(err || 'TRECE').slice(0, 100)})`)
    await db2.close()
  }
}

if (ruleaza('t6')) {
  console.log('t6. propunerea de date (scripts/logistica/20270210a_propunere_rezervor_santier.sql, pasul 1 = previzualizarea) pe date sintetice')
  const S = citeste('scripts/logistica/20270210a_propunere_rezervor_santier.sql')
  const i = S.indexOf('WITH istoric AS'), j = S.indexOf(' ORDER BY pr.id;', i)
  const PREV = i >= 0 && j > i ? S.slice(i, j + ' ORDER BY pr.id'.length) : ''
  ok(PREV.length > 500 && !/UPDATE|INSERT|DELETE/i.test(PREV), `previzualizarea extrasă (${PREV.length} caractere, doar citire)`)
  const db = await bazaNoua()
  await aplicaMig(db)
  // istoric: R1 9 rânduri pe S4 + 1 pe S6 + rândul din DATE fără șantier (9 / 11 = 82% → propus S4); R2 3 rânduri pe S6 (sub 5 → fără propunere); R5 și R6 câte 5 pe S9 (două → efect refuz);
  // R3 extern 9 rânduri pe S4 (extern → fără propunere); R4 inactiv 9 pe S4 (inactiv → fără propunere)
  const ist = [[1, 4, 9], [1, 6, 1], [2, 6, 3], [5, 9, 5], [6, 9, 5], [3, 4, 9], [4, 4, 9]]
  for (const [r, s, n] of ist) for (let k = 0; k < n; k++) {
    await db.query(`INSERT INTO public.logistica_alimentari (active_id, data_alimentare, cantitate_litri, rezervor_id, site_id) VALUES (101, (now() AT TIME ZONE 'Europe/Bucharest')::date - 3, 1, $1, $2)`, [r, s])
  }
  const rez = Object.fromEntries((await db.query(PREV)).rows.map(x => [x.id, [x.site_propus, x.efect_qr]]))
  const astept = { 1: [4, 'buton Rezervor santier'], 2: [null, '-'], 3: [null, '-'], 4: [null, '-'], 5: [9, 'MAI_MULTE_REZERVOARE pe santier (QR refuza)'],
    6: [9, 'MAI_MULTE_REZERVOARE pe santier (QR refuza)'], 7: [null, '-'], 8: [null, '-'] }
  const dif = Object.entries(astept).filter(([id, a]) => JSON.stringify(rez[id]) !== JSON.stringify(a)).map(([id, a]) => `R${id}: ${JSON.stringify(rez[id])} ≠ ${JSON.stringify(a)}`)
  ok(!dif.length, `previzualizarea: propunerile și efectul în QR ${dif.join(' | ') || 'ca așteptat (8 rezervoare)'}`)
  ok(Number(await val(db, 'SELECT count(*)::int FROM public.logistica_rezervoare WHERE site_id IS NOT NULL')) === 0, 'previzualizarea nu scrie nimic')
  await db.close()
}

console.log(esec ? `\nESEC: ${esec} verificari picate` : '\nTOTUL OK')
process.exit(esec ? 1 : 0)
