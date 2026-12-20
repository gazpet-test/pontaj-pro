// Proba LOCALA a migrarii 20270307c (pozele prin functia edge poze-upload) pe PGlite 0.4.x (PostgreSQL 17.5) - NU atinge nicio baza reala.
// Baza: scripts/pglite/poze_upload_baza.mjs (baza Probe + 20270307b prin runner + scheletul Storage / porti Izometrie de proba).
// Asteptarile vin din brief (rocky_poze_edge_upload: poarta Probe = probe_teren_acces, poarta observatiei = identitatea portalului, calea
// construita de server, imagine, marime, termen 10 minute, un fisier pe cerere, jurnal) si din RPC-urile EXISTENTE de legare (probe_teren_poza,
// fn_portal_observatie_depune), rulate REAL aici (L25: oracolul = comportamentul de azi al legarii, nu codul testat).
// Serviciul Storage (URL semnat, metadata la incarcare) nu exista in PGlite: proba scrie obiectele ca el (postgres, metadata {size, mimetype}).
// Sectiuni (--sectiune t0,t1,...; implicit toate):
//   t0  validatorul runnerului; refuzurile (fara marcaj / fara 20270307b / bucket existent / dependenta schimbata / RLS oprit / porti Izometrie
//       rosii / a doua aplicare)
//   t1  drepturile, poarta poze = poarta Probe dinainte, poarta vede deriva (ACL, jurnal, bucket, politica, corp)
//   t3  comportamentul (VERIF): cererea (poarta, tinta, cheie, cote), observatia, verificarea (termen, marime, tip, autor), incheierea (doar
//       service_role, obiectul final), legarea prin RPC-urile existente, izolarea Storage (politicile restrictive peste o politica larga)
//   t4  revenirea: fara date -> stare identica -> reaplicare; cu date / obiecte / observatii cu poza / deriva -> refuz
//   t5  MUTANTI ai migrarii: fiecare prins de comportament (aplicat fara postconditii) SI de poarta (abaterea exacta) SI de postconditie
// Rulare (din radacina; python3 in PATH pentru validator): npm install --prefix .tmp/pglite @electric-sql/pglite@0.4 && node scripts/pglite/test_poze_upload_local.mjs
import { execFileSync } from 'node:child_process'
import { randomUUID, randomBytes, createHash } from 'node:crypto'
import { join } from 'node:path'
import { ROOT, MIG, REV, F_MIG, F_REV, bazaPoze, aplicaMig, revino, faraPost } from './poze_upload_baza.mjs'
import { P, CONTURI, DATE_IDENTITATI, DATE_PROBE } from './probe_teren_opt_in_date.mjs'

const arg = n => { const i = process.argv.indexOf(n); return i >= 0 ? process.argv[i + 1] : null }
const SECTIUNI = (arg('--sectiune') || 't0,t1,t3,t4,t5').split(',')
const ruleaza = s => SECTIUNI.includes(s)
let esec = 0, nrOk = 0
const ok = (cond, msg) => { if (cond) { nrOk++; console.log('  OK  ' + msg) } else { esec++; console.log('  NU  ' + msg) } }
const egal = (a, b) => JSON.stringify(a) === JSON.stringify(b)
const hex = n => randomBytes(n).toString('hex')
const validator = fisier => {
  try {
    const o = execFileSync('bash', ['-c', 'exec python3 "$@"', '_', join(ROOT, 'scripts/livrare_validator.py'), fisier, 'reg_0123456789abcdef'],
      { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
    return { ok: true, out: o.trim() }
  } catch (e) { return { ok: false, out: String(e.stderr || e.message).trim() } }
}

const q = async (db, sql, p) => { await db.exec('RESET ROLE'); return (await db.query(sql, p)).rows }
const val = async (db, sql, p) => { const r = (await q(db, sql, p))[0]; return r ? Object.values(r)[0] : undefined }
async function caRol(db, rol, uid, sid, sql, params) {
  await db.exec(`RESET ROLE; BEGIN; ${rol ? `SET LOCAL ROLE ${rol};` : ''}`)
  if (uid) {
    await db.query(`SELECT set_config('request.jwt.claim.sub', $1, true)`, [uid])
    await db.query(`SELECT set_config('request.jwt.claims', $1, true)`, [JSON.stringify(sid ? { sub: uid, session_id: sid } : { sub: uid })])
  }
  // sql = text sau lista de instructiuni (aceeasi tranzactie, aceeasi identitate); rezultatul = ultima
  try { let r; for (const s of [].concat(sql)) r = await db.query(s, s === [].concat(sql).at(-1) ? params : []); await db.exec('COMMIT'); return { rows: r.rows } }
  catch (e) { await db.exec('ROLLBACK'); return { err: e.code || 'X', msg: e.message, det: e.detail } }
}
const rez = r => r.err ? r : r.rows[0]?.r
const faraDrept = r => r?.err === '42501' && /permission denied/.test(r.msg || '')
const refuz = (r, cod) => !!r?.err && new RegExp('^' + cod + '$').test(r.msg || '')

// contul teren: activare C + login + sesiune pornita (fluxul F1c real, ca proba 20270307b)
const DISPOZITIVE = new WeakMap()
async function intraTeren(db, k, pin = '583920') {
  const [, emp, nume] = CONTURI.find(c => c[0] === k)
  const uid = P[k]
  if (!DISPOZITIVE.has(db)) DISPOZITIVE.set(db, {})
  const disp = DISPOZITIVE.get(db)
  let e = null, a = null
  if (!disp[k]) {
    e = rez(await caRol(db, 'authenticated', P.H1, null, `SELECT public.fn_portal_activare_emite($1, 'hartie') AS r`, [emp]))
    const cheie = hex(32)
    a = rez(await caRol(db, 'service_role', null, null, 'SELECT public.fn_portal_activare_confirma($1, $2, $3, $4, $5, $6) AS r', [nume, null, e?.cod, cheie, pin, hex(32)]))
    if (a?.ok) disp[k] = { id: a.dispozitiv_id, cheie }
  }
  const d = disp[k]
  const l = d ? rez(await caRol(db, 'service_role', null, null, 'SELECT public.fn_portal_login($1, $2, $3, $4, $5) AS r', [d.id, d.cheie, nume, pin, hex(32)])) : null
  const sid = randomUUID()
  const p = l?.ok ? rez(await caRol(db, 'teren', uid, sid, 'SELECT public.fn_portal_sesiune_porneste($1) AS r', [l.tichet])) : null
  if (p?.ok !== true) throw new Error('intraTeren ' + k + ': ' + JSON.stringify({ e, a, l, p }))
  return { uid, sid, emp }
}

// apelurile celor 3 functii
const cere = (db, rol, uid, sid, tip, calc, cheie, marime = 1000) =>
  caRol(db, rol, uid, sid, 'SELECT public.fn_poze_upload_cere($1, $2, $3, $4) AS r', [tip, calc, cheie, marime]).then(rez)
const verifica = (db, rol, uid, sid, cheie) => caRol(db, rol, uid, sid, 'SELECT public.fn_poze_upload_verifica($1) AS r', [cheie]).then(rez)
const incheie = (db, rol, cheie, rezultat, motiv, sha) =>
  caRol(db, rol, null, null, 'SELECT public.fn_poze_upload_incheie($1, $2, $3, $4) AS r', [cheie, rezultat, motiv, sha]).then(rez)
// Storage (ca serviciul): obiectul incarcat prin URL semnat / copia edge-ului, cu metadata in forma Storage
const obiect = (db, bucket, cale, { marime = 1000, mime = 'image/jpeg', creat = null } = {}) =>
  q(db, `INSERT INTO storage.objects (bucket_id, name, metadata, created_at) VALUES ($1, $2, jsonb_build_object('size', $3::bigint, 'mimetype', $4::text), coalesce($5::timestamptz, now()))`,
    [bucket, cale, marime, mime, creat])
const sha = () => createHash('sha256').update(randomBytes(8)).digest('hex')
const jurnal = (db, cheie) => q(db, 'SELECT * FROM public.poze_upload_jurnal WHERE cheie = $1', [cheie]).then(r => r[0])
// cererea mutata in trecut cu termenul trecut de 1 minut, PASTRAND durata termenului (independent de cea din migrare: mutantii o schimba)
const EXPIRA = `UPDATE public.poze_upload_jurnal SET emis_la = emis_la - (expira_la - now() + interval '1 minute'), expira_la = now() - interval '1 minute',
  ultima_cerere_la = ultima_cerere_la - (expira_la - now() + interval '1 minute') WHERE cheie = $1`
const aziRo = async db =>val(db, `SELECT ((now() AT TIME ZONE 'Europe/Bucharest')::date)::text AS z`)

// =================================================================================================================================
// verificarile de comportament (folosite si pe mutanti): fiecare intoarce lista abaterilor
// =================================================================================================================================
const VERIF = {
  // cererea Probe: ERP editor + teren cu sesiune -> emis, cai derivate; refuzuri; tinta; cheie (idempotenta, alt autor, alta cerere)
  async cerere(db) {
    const ab = [], t = (c, m) => { if (!c) ab.push(m) }
    const s1 = await intraTeren(db, 'T1'), sv = await intraTeren(db, 'TV'), sa = await intraTeren(db, 'TA')
    const k1 = randomUUID()
    const e = await cere(db, 'authenticated', P.E1, null, 'probe', 91, k1, 1234)
    t(e?.stare === 'emis' && e.bucket_incarcare === 'poze-incarcare' && e.cale_incarcare === `probe/91/${e.poza_id}.jpg` && e.marime === 1234, 'ERP editor: emis pe calea de asteptare a probei: ' + JSON.stringify(e))
    const j1 = await jurnal(db, k1)
    t(j1?.autor === P.E1 && j1.rol === 'authenticated' && j1.cale_final === `teren/91/${e?.poza_id}.jpg` && j1.stare === 'emis' && j1.cereri === 1
      && new Date(j1.expira_la) - new Date(j1.emis_la) === 600000, 'jurnalul: autorul, rolul real, calea finala, termenul de 10 minute: ' + JSON.stringify(j1 && { a: j1.autor, r: j1.rol, c: j1.cale_final }))
    // idempotenta: aceeasi cheie + aceeasi cerere = aceeasi intrare (numara URL-ul)
    const e2 = await cere(db, 'authenticated', P.E1, null, 'probe', 91, k1, 1234)
    t(e2?.poza_id === e?.poza_id && (await jurnal(db, k1))?.cereri === 2, 'aceeasi cheie = aceeasi poza, cereri = 2')
    t(refuz(await cere(db, 'authenticated', P.E1, null, 'probe', 91, k1, 999), 'POZE_CHEIE_FOLOSITA'), 'aceeasi cheie, alta marime -> POZE_CHEIE_FOLOSITA')
    t(refuz(await cere(db, 'authenticated', P.E1, null, 'probe', 90, k1, 1234), 'POZE_CHEIE_FOLOSITA'), 'aceeasi cheie, alta proba -> POZE_CHEIE_FOLOSITA')
    t(refuz(await cere(db, 'authenticated', P.O1, null, 'probe', 91, k1, 1234), 'POZE_CHEIE_FOLOSITA'), 'aceeasi cheie, alt autor -> POZE_CHEIE_FOLOSITA')
    // teren cu sesiune
    const k2 = randomUUID()
    const et = await cere(db, 'teren', P.T1, s1.sid, 'probe', 94, k2)
    t(et?.stare === 'emis' && et.cale_incarcare === `probe/94/${et.poza_id}.jpg`, 'teren cu sesiune: emis (proba in executie): ' + JSON.stringify(et))
    t((await jurnal(db, k2))?.rol === 'teren', 'jurnalul: rolul teren')
    // refuzuri de acces (poarta Probe = probe_teren_acces(true))
    t(refuz(await cere(db, 'authenticated', P.V1, null, 'probe', 91, randomUUID()), 'POZE_ACCES_REFUZAT'), 'viewer ERP -> refuz')
    t(refuz(await cere(db, 'authenticated', P.N1, null, 'probe', 91, randomUUID()), 'POZE_ACCES_REFUZAT'), 'ERP fara modul -> refuz')
    t(refuz(await cere(db, 'teren', P.TV, sv.sid, 'probe', 91, randomUUID()), 'POZE_ACCES_REFUZAT'), 'viewer teren -> refuz')
    t(refuz(await cere(db, 'teren', P.T1, null, 'probe', 91, randomUUID()), 'POZE_ACCES_REFUZAT'), 'teren fara session_id -> refuz')
    t(refuz(await cere(db, 'authenticated', P.TA, sa.sid, 'probe', 91, randomUUID()), 'POZE_ACCES_REFUZAT'), 'cont teren pe rolul authenticated -> refuz')
    t(faraDrept(await cere(db, 'anon', null, null, 'probe', 91, randomUUID())), 'anon -> fara EXECUTE')
    t(faraDrept(await cere(db, 'service_role', null, null, 'probe', 91, randomUUID())), 'service_role -> fara EXECUTE pe cere')
    t(refuz(await cere(db, 'authenticated', null, null, 'probe', 91, randomUUID()), 'POZE_ACCES_REFUZAT'), 'fara sub (cheia anon pe authenticated) -> refuz')
    // tinta si validarea
    t(refuz(await cere(db, 'authenticated', P.E1, null, 'probe', 92, randomUUID()), 'POZE_TINTA'), 'proba finalizata -> POZE_TINTA')
    t(refuz(await cere(db, 'authenticated', P.E1, null, 'probe', 999999, randomUUID()), 'POZE_TINTA'), 'proba inexistenta -> POZE_TINTA')
    t(refuz(await cere(db, 'authenticated', P.E1, null, 'probe', null, randomUUID()), 'POZE_CERERE_INVALIDA'), 'probe fara proba -> invalid')
    t(refuz(await cere(db, 'authenticated', P.E1, null, 'altceva', 91, randomUUID()), 'POZE_CERERE_INVALIDA'), 'tip necunoscut -> invalid')
    t(refuz(await cere(db, 'authenticated', P.E1, null, 'probe', 91, randomUUID(), 0), 'POZE_MARIME')
      && refuz(await cere(db, 'authenticated', P.E1, null, 'probe', 91, randomUUID(), 5242881), 'POZE_MARIME'), 'marime 0 / peste 5 MiB -> POZE_MARIME')
    t(refuz(await cere(db, 'authenticated', P.E1, null, 'probe', 91, null), 'POZE_CERERE_INVALIDA'), 'fara cheie -> invalid')
    // cererea expirata (termen trecut, nimic incarcat): reluarea cu aceeasi cheie = POZE_EXPIRATA (cheie noua)
    await q(db, EXPIRA, [k1])
    t(refuz(await cere(db, 'authenticated', P.E1, null, 'probe', 91, k1, 1234), 'POZE_EXPIRATA'), 'cererea expirata -> POZE_EXPIRATA')
    // (Jakarinos r1 P1) obiectul de asteptare deja urcat (raspunsul urcarii pierdut): reluarea = 'incarcat' (fara URL nou), si DUPA termen;
    // verificarea decide termenul (incarcat la timp -> de_verificat)
    const k3 = randomUUID(), e3 = await cere(db, 'teren', P.T1, s1.sid, 'probe', 94, k3, 800)
    await obiect(db, 'poze-incarcare', e3.cale_incarcare, { marime: 800 })
    const i3 = await cere(db, 'teren', P.T1, s1.sid, 'probe', 94, k3, 800)
    t(i3?.stare === 'incarcat' && i3.poza_id === e3.poza_id && i3.cale_incarcare === e3.cale_incarcare && (await jurnal(db, k3))?.cereri === 1,
      'reluare cu obiectul urcat -> incarcat, fara URL nou (cereri = 1): ' + JSON.stringify(i3))
    await q(db, `UPDATE storage.objects SET created_at = now() - interval '30 minutes' WHERE bucket_id = 'poze-incarcare' AND name = $1`, [e3.cale_incarcare])
    await q(db, `UPDATE public.poze_upload_jurnal SET emis_la = emis_la - interval '31 minutes', expira_la = expira_la - interval '31 minutes', ultima_cerere_la = ultima_cerere_la - interval '31 minutes' WHERE cheie = $1`, [k3])
    t((await cere(db, 'teren', P.T1, s1.sid, 'probe', 94, k3, 800))?.stare === 'incarcat', 'urcat LA TIMP, reluat dupa termen -> tot incarcat (nu POZE_EXPIRATA)')
    t((await verifica(db, 'teren', P.T1, s1.sid, k3))?.stare === 'de_verificat', '... iar verificarea il accepta (a ajuns la timp)')
    return ab
  },
  // cotele (L01: sub lacatul autorului): 10 deschise, 100 / 24 h
  async cote(db) {
    const ab = [], t = (c, m) => { if (!c) ab.push(m) }
    const chei = []
    for (let i = 0; i < 10; i++) { const k = randomUUID(); chei.push(k); const r = await cere(db, 'authenticated', P.R1, null, 'probe', 91, k); if (r?.stare !== 'emis') ab.push('cererea ' + i + ': ' + JSON.stringify(r)) }
    t(refuz(await cere(db, 'authenticated', P.R1, null, 'probe', 91, randomUUID()), 'POZE_LIMITA'), 'a 11-a cerere deschisa -> POZE_LIMITA')
    t((await cere(db, 'authenticated', P.R1, null, 'probe', 91, chei[0]))?.stare === 'emis', 'reluarea unei chei existente nu e oprita de cota')
    await q(db, `INSERT INTO public.poze_upload_jurnal (cheie, tip, calc_id, employee_id, autor, rol, poza_id, bucket_final, cale_final, cale_incarcare, marime,
        emis_la, expira_la, cereri, ultima_cerere_la, stare, motiv, incheiat_la)
      SELECT x.k, 'probe', 91, NULL, $1, 'authenticated', x.p, 'probe-citiri', 'teren/91/' || x.p || '.jpg', 'probe/91/' || x.p || '.jpg', 10,
        now() - interval '2 hours', now() - interval '110 minutes', 1, now() - interval '2 hours', 'respins', 'expirat', now()
      FROM (SELECT gen_random_uuid() AS k, gen_random_uuid() AS p FROM generate_series(1, 100)) x`, [P.OF])
    t(refuz(await cere(db, 'authenticated', P.OF, null, 'probe', 91, randomUUID()), 'POZE_LIMITA'), '100 de cereri in 24 h -> POZE_LIMITA')
    await q(db, `UPDATE public.poze_upload_jurnal SET emis_la = emis_la - interval '1 day', expira_la = expira_la - interval '1 day', ultima_cerere_la = ultima_cerere_la - interval '1 day' WHERE autor = $1`, [P.OF])
    t((await cere(db, 'authenticated', P.OF, null, 'probe', 91, randomUUID()))?.stare === 'emis', 'cererile mai vechi de 24 h nu mai conteaza')
    return ab
  },
  // observatia: identitatea portalului (teren + ERP), fisa apelantului in cale; proba nu se trimite
  async observatie(db) {
    const ab = [], t = (c, m) => { if (!c) ab.push(m) }
    const s1 = await intraTeren(db, 'T1')
    const k = randomUUID()
    const e = await cere(db, 'teren', P.T1, s1.sid, 'observatie', null, k)
    t(e?.stare === 'emis' && e.cale_incarcare === `observatii/520/${e.poza_id}.jpg`, 'teren: dosarul fisei proprii (520): ' + JSON.stringify(e))
    const j = await jurnal(db, k)
    t(j?.employee_id === 520 && j.bucket_final === 'portal-observatii' && j.cale_final === `observatii/520/${e?.poza_id}.jpg` && j.calc_id === null, 'jurnalul observatiei')
    const ke = randomUUID()
    const ee = await cere(db, 'authenticated', P.E1, null, 'observatie', null, ke)
    t(ee?.stare === 'emis' && ee.cale_incarcare === `observatii/501/${ee.poza_id}.jpg`, 'calea ERP a portalului: dosarul fisei contului ERP (501): ' + JSON.stringify(ee))
    t(refuz(await cere(db, 'teren', P.T1, null, 'observatie', null, randomUUID()), 'PORTAL_ACCESS_DENIED'), 'teren fara sesiune -> PORTAL_ACCESS_DENIED')
    t(refuz(await cere(db, 'authenticated', P.TA, null, 'observatie', null, randomUUID()), 'PORTAL_ACCESS_DENIED'), 'cont teren pe authenticated -> refuz')
    t(refuz(await cere(db, 'teren', P.T1, s1.sid, 'observatie', 91, randomUUID()), 'POZE_CERERE_INVALIDA'), 'observatie cu proba -> invalid')
    // fisa incetata DUPA ce a mers -> refuz
    await q(db, 'UPDATE public.employees SET active = false WHERE id = 520')
    t(refuz(await cere(db, 'teren', P.T1, s1.sid, 'observatie', null, randomUUID()), 'PORTAL_ACCESS_DENIED'), 'fisa inactiva -> refuz')
    t(refuz(await verifica(db, 'teren', P.T1, s1.sid, k), 'POZE_ACCES_REFUZAT|PORTAL_ACCESS_DENIED'), 'fisa inactiva -> verificarea refuzata')
    await q(db, 'UPDATE public.employees SET active = true WHERE id = 520')
    return ab
  },
  // verificarea: autorul, poarta, obiectul (exista / termen / marime / tip)
  async verificare(db) {
    const ab = [], t = (c, m) => { if (!c) ab.push(m) }
    const k = randomUUID()
    const e = await cere(db, 'authenticated', P.E1, null, 'probe', 91, k, 2000)
    t(refuz(await verifica(db, 'authenticated', P.E1, null, k), 'POZE_NEINCARCATA'), 'nimic incarcat in termen -> POZE_NEINCARCATA (se reia)')
    t(refuz(await verifica(db, 'authenticated', P.O1, null, k), 'POZE_NEGASITA'), 'alt autor -> POZE_NEGASITA')
    t(refuz(await verifica(db, 'authenticated', P.V1, null, randomUUID()), 'POZE_NEGASITA'), 'cheie necunoscuta -> POZE_NEGASITA')
    await obiect(db, 'poze-incarcare', e.cale_incarcare, { marime: 2000 })
    const v = await verifica(db, 'authenticated', P.E1, null, k)
    t(v?.stare === 'de_verificat' && v.cale === `teren/91/${e.poza_id}.jpg` && v.bucket === 'probe-citiri' && v.cale_incarcare === e.cale_incarcare && v.marime === 2000,
      'obiectul la termen, marimea si tipul corecte -> de_verificat: ' + JSON.stringify(v))
    // dreptul retras intre cerere si verificare -> refuz
    await q(db, `UPDATE public.user_module_access SET access_level = 'viewer' WHERE profile_id = $1 AND module = 'probe_teren'`, [P.E1])
    t(refuz(await verifica(db, 'authenticated', P.E1, null, k), 'POZE_ACCES_REFUZAT'), 'dreptul retras -> verificarea refuzata')
    await q(db, `UPDATE public.user_module_access SET access_level = 'editor' WHERE profile_id = $1 AND module = 'probe_teren'`, [P.E1])
    // termen: obiectul ajuns DUPA termen -> de_respins expirat
    const k2 = randomUUID(), e2 = await cere(db, 'authenticated', P.E1, null, 'probe', 91, k2, 2000)
    await obiect(db, 'poze-incarcare', e2.cale_incarcare, { marime: 2000, creat: new Date(Date.now() + 11 * 60000).toISOString() })
    t((await verifica(db, 'authenticated', P.E1, null, k2))?.motiv === 'expirat', 'obiectul ajuns dupa 10 minute -> de_respins expirat')
    const k3 = randomUUID(), e3 = await cere(db, 'authenticated', P.E1, null, 'probe', 91, k3, 2000)
    await obiect(db, 'poze-incarcare', e3.cale_incarcare, { marime: 2001 })
    t((await verifica(db, 'authenticated', P.E1, null, k3))?.motiv === 'marime', 'marimea obiectului != cea declarata -> marime')
    const k4 = randomUUID(), e4 = await cere(db, 'authenticated', P.E1, null, 'probe', 91, k4, 2000)
    await obiect(db, 'poze-incarcare', e4.cale_incarcare, { marime: 2000, mime: 'image/png' })
    t((await verifica(db, 'authenticated', P.E1, null, k4))?.motiv === 'tip', 'tipul != image/jpeg -> tip')
    const k5 = randomUUID()
    await cere(db, 'authenticated', P.E1, null, 'probe', 91, k5, 2000)
    await q(db, EXPIRA, [k5])
    t((await verifica(db, 'authenticated', P.E1, null, k5))?.motiv === 'expirat', 'nimic incarcat si termenul trecut -> expirat')
    return ab
  },
  // incheierea: DOAR service_role; confirmat cere obiectul final; idempotenta; respins; apoi legarea prin RPC-urile EXISTENTE
  async incheiere(db) {
    const ab = [], t = (c, m) => { if (!c) ab.push(m) }
    const s1 = await intraTeren(db, 'T1')
    const k = randomUUID()
    const e = await cere(db, 'teren', P.T1, s1.sid, 'probe', 91, k, 3000)
    await obiect(db, 'poze-incarcare', e.cale_incarcare, { marime: 3000 })
    const h = sha()
    t(faraDrept(await incheie(db, 'authenticated', k, 'confirmat', null, h)) && faraDrept(await incheie(db, 'teren', k, 'confirmat', null, h))
      && faraDrept(await incheie(db, 'anon', k, 'confirmat', null, h)), 'incheierea: authenticated / teren / anon fara EXECUTE')
    t(refuz(await incheie(db, 'service_role', k, 'confirmat', null, h), 'POZE_FINAL_LIPSA'), 'fara obiectul final -> POZE_FINAL_LIPSA')
    // legarea ÎNAINTE de copia finala: RPC-ul existent refuza (obiect inexistent in probe-citiri)
    const p0 = rez(await caRol(db, 'teren', P.T1, s1.sid, `SELECT public.fn_probe_porneste(91, '[]'::jsonb, NULL, NULL, $1) AS r`, [randomUUID()]))
    t(p0?.ok === true, 'teren porneste proba 91: ' + JSON.stringify(p0))
    const l0 = await caRol(db, 'teren', P.T1, s1.sid, `SELECT public.fn_probe_schimba_faza(91, 'presurizare', 2.5, $1, '[]'::jsonb, NULL, false, NULL, $2) AS r`, [`teren/91/${e.poza_id}.jpg`, randomUUID()])
    t(l0.err && /pt_poza: obiect inexistent/.test(l0.msg), 'legarea inainte de copia verificata -> refuzata de probe_teren_poza: ' + l0.msg)
    await obiect(db, 'probe-citiri', `teren/91/${e.poza_id}.jpg`, { marime: 2999 })
    t(refuz(await incheie(db, 'service_role', k, 'confirmat', null, h), 'POZE_FINAL_DIFERIT'), 'obiectul final cu alta marime -> POZE_FINAL_DIFERIT')
    await q(db, `UPDATE storage.objects SET metadata = jsonb_build_object('size', 3000, 'mimetype', 'image/jpeg') WHERE bucket_id = 'probe-citiri' AND name = $1`, [`teren/91/${e.poza_id}.jpg`])
    const c = await incheie(db, 'service_role', k, 'confirmat', null, h)
    t(c?.stare === 'confirmat' && c.cale === `teren/91/${e.poza_id}.jpg` && c.repetat === false, 'confirmat: ' + JSON.stringify(c))
    t((await incheie(db, 'service_role', k, 'confirmat', null, h))?.repetat === true, 'aceeasi incheiere repetata = idempotent')
    t(refuz(await incheie(db, 'service_role', k, 'confirmat', null, sha()), 'POZE_STARE') && refuz(await incheie(db, 'service_role', k, 'respins', 'continut', null), 'POZE_STARE'),
      'alta incheiere pe o cerere incheiata -> POZE_STARE')
    t((await verifica(db, 'teren', P.T1, s1.sid, k))?.stare === 'confirmat' && (await cere(db, 'teren', P.T1, s1.sid, 'probe', 91, k, 3000))?.stare === 'confirmat',
      'dupa confirmare: verifica / cere (reluare) intorc calea finala')
    // legarea prin RPC-ul EXISTENT (neschimbat): calea finala e acceptata; a doua dovada pe aceeasi cale e refuzata
    const l1 = rez(await caRol(db, 'teren', P.T1, s1.sid, `SELECT public.fn_probe_schimba_faza(91, 'presurizare', 2.5, $1, '[]'::jsonb, NULL, false, NULL, $2) AS r`, [c?.cale, randomUUID()]))
    t(l1?.ok === true, 'legarea pozei confirmate prin fn_probe_schimba_faza (teren): ' + JSON.stringify(l1))
    const l2 = await caRol(db, 'teren', P.T1, s1.sid, `SELECT public.fn_probe_inchide(91, 'respins', 2.4, $1, '[]'::jsonb, 'proba', $2) AS r`, [c?.cale, randomUUID()])
    t(l2.err && /pt_poza_reutilizata/.test(l2.msg), 'aceeasi poza pe alt eveniment -> pt_poza_reutilizata')
    // respins
    const kr = randomUUID(), er = await cere(db, 'authenticated', P.E1, null, 'probe', 91, kr, 10)
    t(refuz(await incheie(db, 'service_role', kr, 'respins', 'altceva', null), 'POZE_CERERE_INVALIDA') && refuz(await incheie(db, 'service_role', kr, 'respins', 'continut', h), 'POZE_CERERE_INVALIDA')
      && refuz(await incheie(db, 'service_role', kr, 'confirmat', 'continut', h), 'POZE_CERERE_INVALIDA'), 'incheieri malformate -> invalid')
    t((await incheie(db, 'service_role', kr, 'respins', 'continut', null))?.stare === 'respins', 'respins cu motivul')
    const rr = await verifica(db, 'authenticated', P.E1, null, kr)
    t(refuz(rr, 'POZE_RESPINSA') && rr.det === 'continut' && refuz(await cere(db, 'authenticated', P.E1, null, 'probe', 91, kr, 10), 'POZE_RESPINSA'), 'dupa respingere: verifica / cere -> POZE_RESPINSA (motivul in detaliu)')
    void er
    // termenul la confirmare: obiectul de asteptare ajuns dupa termen nu se poate confirma nici cu obiectul final pus
    const kt = randomUUID(), et = await cere(db, 'authenticated', P.E1, null, 'probe', 91, kt, 10)
    await obiect(db, 'poze-incarcare', et.cale_incarcare, { marime: 10, creat: new Date(Date.now() + 11 * 60000).toISOString() })
    await obiect(db, 'probe-citiri', `teren/91/${et.poza_id}.jpg`, { marime: 10 })
    t(refuz(await incheie(db, 'service_role', kt, 'confirmat', null, h), 'POZE_EXPIRATA'), 'confirmarea unei incarcari tarzii -> POZE_EXPIRATA')
    return ab
  },
  // observatia cu poza: legarea prin fn_portal_observatie_depune (neschimbata): doar poza confirmata, doar in dosarul fisei proprii
  async legareObservatie(db) {
    const ab = [], t = (c, m) => { if (!c) ab.push(m) }
    const s1 = await intraTeren(db, 'T1'), sr = await intraTeren(db, 'TR')
    const k = randomUUID(), e = await cere(db, 'teren', P.T1, s1.sid, 'observatie', null, k, 500)
    const azi = await aziRo(db)
    const dep = (uid, sid, poza) => caRol(db, 'teren', uid, sid, `SELECT public.fn_portal_observatie_depune($1, $2::date, 'alta', 'poza de proba', $3) AS r`, [randomUUID(), azi, poza])
    t(refuz(await dep(P.T1, s1.sid, e.poza_id), 'PORTAL_OBS_POZA_LIPSA'), 'poza neconfirmata -> PORTAL_OBS_POZA_LIPSA')
    await obiect(db, 'poze-incarcare', e.cale_incarcare, { marime: 500 })
    t((await verifica(db, 'teren', P.T1, s1.sid, k))?.cale === `observatii/520/${e.poza_id}.jpg`, 'verificarea da calea finala a fisei')
    await obiect(db, 'portal-observatii', `observatii/520/${e.poza_id}.jpg`, { marime: 500 })
    t((await incheie(db, 'service_role', k, 'confirmat', null, sha()))?.stare === 'confirmat', 'confirmata')
    t(refuz(await dep(P.TR, sr.sid, e.poza_id), 'PORTAL_OBS_POZA_LIPSA'), 'id-ul pozei altei fise -> PORTAL_OBS_POZA_LIPSA (calea se construieste din fisa apelantului)')
    const r = rez(await dep(P.T1, s1.sid, e.poza_id))
    t(Number.isInteger(r?.id), 'observatia cu poza: ' + JSON.stringify(r))
    t((await val(db, 'SELECT poza_path FROM public.portal_observatii WHERE id = $1', [r?.id])) === `observatii/520/${e.poza_id}.jpg`, 'poza_path = calea finala')
    return ab
  },
  // izolarea Storage: politicile restrictive inchid bucket-urile noi peste o politica permisiva LARGA; restul neschimbat
  async storage(db) {
    const ab = [], t = (c, m) => { if (!c) ab.push(m) }
    await obiect(db, 'poze-incarcare', `probe/91/${randomUUID()}.jpg`)
    await obiect(db, 'portal-observatii', `observatii/520/${randomUUID()}.jpg`)
    await obiect(db, 'probe-citiri', `teren/91/${randomUUID()}.jpg`)
    const ca = (sql, p) => caRol(db, 'authenticated', P.E1, null, sql, p)
    for (const b of ['poze-incarcare', 'portal-observatii']) {
      t((await ca('SELECT count(*)::int AS r FROM storage.objects WHERE bucket_id = $1', [b])).rows?.[0]?.r === 0, `authenticated nu vede obiectele din ${b}`)
      const ins = await ca('INSERT INTO storage.objects (bucket_id, name) VALUES ($1, $2)', [b, 'probe/91/x' + randomUUID() + '.jpg'])
      t(ins.err === '42501', `authenticated nu scrie in ${b}: ` + (ins.err || 'a scris'))
      t((await ca(`UPDATE storage.objects SET name = name || 'x' WHERE bucket_id = $1 RETURNING 1`, [b])).rows?.length === 0, `authenticated nu modifica in ${b}`)
      const n0 = await val(db, 'SELECT count(*)::int FROM storage.objects WHERE bucket_id = $1', [b])
      const del = await caRol(db, 'authenticated', P.E1, null, [`SELECT set_config('storage.allow_delete_query', 'true', true)`, `DELETE FROM storage.objects WHERE bucket_id = $1 RETURNING 1`], [b])
      t(!del.err && del.rows.length === 0 && n0 > 0 && (await val(db, 'SELECT count(*)::int FROM storage.objects WHERE bucket_id = $1', [b])) === n0, `authenticated nu sterge din ${b}: ` + (del.err || del.rows.length))
      const mut = await ca(`UPDATE storage.objects SET bucket_id = $1 WHERE bucket_id = 'probe-citiri' RETURNING 1`, [b])
      t(mut.err === '42501', `authenticated nu muta un obiect in ${b}: ` + (mut.err || 'a mutat'))
      t((await ca('SELECT count(*)::int AS r FROM storage.buckets WHERE id = $1', [b])).rows?.[0]?.r === 0, `authenticated nu vede randul bucket-ului ${b}`)
      t((await ca('UPDATE storage.buckets SET public = true WHERE id = $1 RETURNING 1', [b])).rows?.length === 0
        && (await val(db, 'SELECT public FROM storage.buckets WHERE id = $1', [b])) === false, `authenticated nu face public ${b}`)
    }
    t((await ca(`SELECT count(*)::int AS r FROM storage.objects WHERE bucket_id = 'probe-citiri'`, [])).rows?.[0]?.r > 0, 'authenticated vede in continuare probe-citiri (politica larga)')
    t(!(await ca(`INSERT INTO storage.objects (bucket_id, name) VALUES ('probe-citiri', $1)`, ['teren/91/' + randomUUID() + '.jpg'])).err, 'authenticated scrie in continuare in probe-citiri')
    t((await ca(`SELECT count(*)::int AS r FROM storage.buckets WHERE id IN ('probe-citiri', 'alt-bucket')`, [])).rows?.[0]?.r === 2, 'authenticated vede celelalte bucket-uri')
    const s1 = await intraTeren(db, 'T1')
    t((await caRol(db, 'teren', P.T1, s1.sid, 'SELECT count(*) AS r FROM storage.objects', [])).err === '42501', 'teren: fara acces la schema storage')
    t((await caRol(db, 'anon', null, null, `SELECT count(*)::int AS r FROM storage.objects WHERE bucket_id IN ('poze-incarcare', 'portal-observatii')`, [])).rows?.[0]?.r === 0, 'anon nu vede nimic')
    t((await caRol(db, 'service_role', null, null, `SELECT count(*)::int AS r FROM storage.objects WHERE bucket_id IN ('poze-incarcare', 'portal-observatii')`, [])).rows?.[0]?.r >= 2, 'service_role (BYPASSRLS) vede obiectele')
    // jurnalul: nimeni dintre clienti nu-l citeste / scrie direct
    for (const rol of ['authenticated', 'teren', 'anon', 'service_role'])
      t(faraDrept(await caRol(db, rol, rol === 'teren' ? P.T1 : P.E1, rol === 'teren' ? s1.sid : null, 'SELECT count(*) AS r FROM public.poze_upload_jurnal', [])), `${rol}: fara SELECT pe jurnal`)
    return ab
  },
}
async function toateVerif(db) {
  const ab = []
  for (const [k, f] of Object.entries(VERIF)) {
    try { ab.push(...(await f(db)).map(x => k + ': ' + x)) } catch (e) { ab.push(k + ': EXCEPTIE ' + e.message) }
  }
  return ab
}

const bazaDate = o => bazaPoze(DATE_IDENTITATI, DATE_PROBE, o)
async function bazaAplicata(text = MIG) { const db = await bazaDate(); await aplicaMig(db, text); return db }
const POZE_TEREN = ['public.fn_poze_upload_cere(text, bigint, uuid, integer)', 'public.fn_poze_upload_verifica(uuid)']

if (ruleaza('t0')) {
  console.log('t0 - validatorul runnerului si refuzurile migrarii')
  for (const f of [F_MIG, F_REV]) { const v = validator(join(ROOT, f)); ok(v.ok, `validatorul runnerului accepta ${f}: ${v.out}`) }
  ok(/^[\x09\x0a\x20-\x7e]*$/.test(MIG) && /^[\x09\x0a\x20-\x7e]*$/.test(REV), 'migrarea si revenirea sunt ASCII, fara CR')
  const incearca = async (db, text = MIG, o) => { try { await aplicaMig(db, text, o); return null } catch (x) { return x } }
  let db = await bazaDate()
  ok(/garda start invalida/.test((await incearca(db, MIG, { marcaj: false }))?.message || ''), 'fara marcajul runnerului -> refuz')
  const pas = async (nume, sql, re, inapoi) => {
    await db.exec('RESET ROLE'); await db.exec(sql)
    const e = await incearca(db)
    ok(re.test(e?.message || ''), `${nume} -> refuz: ${e?.message}`)
    if (inapoi) { await db.exec('RESET ROLE'); await db.exec(inapoi) }
  }
  await pas('bucket-ul portal-observatii exista deja', `INSERT INTO storage.buckets (id, name) VALUES ('portal-observatii', 'portal-observatii')`, /exista deja - nimic schimbat/,
    `SELECT set_config('storage.allow_delete_query', 'true', false); DELETE FROM storage.buckets WHERE id = 'portal-observatii'; SELECT set_config('storage.allow_delete_query', 'false', false)`)
  await pas('probe-citiri lipseste', `UPDATE storage.buckets SET id = 'probe-citiri-x', name = 'probe-citiri-x' WHERE id = 'probe-citiri'`, /probe-citiri lipseste/,
    `UPDATE storage.buckets SET id = 'probe-citiri', name = 'probe-citiri' WHERE id = 'probe-citiri-x'`)
  await pas('RLS oprit pe storage.objects', 'ALTER TABLE storage.objects DISABLE ROW LEVEL SECURITY', /RLS-ul storage/, 'ALTER TABLE storage.objects ENABLE ROW LEVEL SECURITY')
  await pas('o dependenta schimbata (accesul Probe)', `CREATE OR REPLACE FUNCTION public.probe_teren_acces(p_scriere boolean DEFAULT false) RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $x$ BEGIN RETURN true; END $x$`,
    /probe_teren_acces\(boolean\) lipseste sau nu e in forma revizuita/)
  db = await bazaDate()
  await pas('portile Izometrie rosii', `COMMENT ON FUNCTION public.fn_izo_porti_definitii() IS 'porti=x'`, /portile Izometrie nu sunt verzi inainte/)
  db = await bazaDate()
  await pas('o politica a pozelor deja creata', `CREATE POLICY poze_upload_r_obiecte ON storage.objects AS RESTRICTIVE FOR SELECT TO public USING (true)`, /exista deja \(aplicata\?\)/)
  const db1 = await bazaDate()
  await aplicaMig(db1)
  ok(true, 'aplicarea pe baza (Probe + 20270307b + Storage)')
  ok(/exista deja/.test((await incearca(db1))?.message || ''), 'a doua aplicare -> refuz')
  const db2 = await bazaDate({ faraProbe: true })
  ok(/lipsesc obiectele de baza/.test((await incearca(db2))?.message || ''), 'fara 20270307b -> refuz')
}

if (ruleaza('t1')) {
  console.log('t1 - drepturile, poarta, deriva vazuta de poarta')
  const db = await bazaDate()
  const inainte = await val(db, 'SELECT public.fn_portal_porti_lipsa_probe() AS g')
  await aplicaMig(db)
  ok(egal(await val(db, 'SELECT public.fn_portal_porti_lipsa_poze() AS g'), inainte), 'poarta poze dupa = poarta Probe dinainte')
  const probe = await val(db, 'SELECT public.fn_portal_porti_lipsa_probe() AS g')
  const noi = (probe || []).filter(x => !(inainte || []).includes(x)).sort()
  ok(egal(noi, POZE_TEREN.map(s => 'functie:' + s).sort()), 'poarta Probe (neatinsa) vede EXACT cele 2 functii noi ale lui teren: ' + JSON.stringify(noi))
  const acl = async s => val(db, `SELECT array_agg(pg_get_userbyid(a.grantee)::text || ':' || a.is_grantable::text ORDER BY pg_get_userbyid(a.grantee)::text) AS r FROM pg_proc p
    CROSS JOIN LATERAL aclexplode(p.proacl) a WHERE p.oid = to_regprocedure($1) AND a.privilege_type = 'EXECUTE'`, [s])
  for (const s of POZE_TEREN) ok(egal(await acl(s), ['authenticated:false', 'postgres:false', 'teren:false']), 'ACL ' + s)
  ok(egal(await acl('public.fn_poze_upload_incheie(uuid, text, text, text)'), ['postgres:false', 'service_role:false']), 'ACL incheie = postgres + service_role')
  ok(egal(await acl('public.fn_portal_porti_lipsa_poze()'), ['postgres:false']), 'ACL poarta = postgres')
  const f = await q(db, `SELECT p.proname::text AS n, p.prosecdef AS d, p.provolatile::text AS v, p.proconfig::text AS c, pg_get_userbyid(p.proowner)::text AS o
    FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname ~ '^fn_poze_upload_' ORDER BY 1`)
  ok(f.length === 3 && f.every(x => x.d === true && x.c === '{"search_path=public, pg_temp"}' && x.o === 'postgres') && egal(f.map(x => x.v), ['v', 'v', 's']),
    'cele 3 functii: DEFINER, search_path fix, proprietar postgres; cere / incheie VOLATILE, verifica STABLE')
  ok((await val(db, `SELECT count(*)::int FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND c.relkind IN ('r', 'v', 'p', 'm', 'f', 'S')
    AND public.fn_portal_teren_rel_drept(c.oid) IS NOT FALSE`)) === 0, 'teren: niciun drept pe tabele / secvente')
  ok((await val(db, `SELECT has_schema_privilege('teren', 'storage', 'USAGE') AS r`)) === false, 'teren: fara USAGE pe schema storage')
  ok(egal(await val(db, 'SELECT public.fn_izo_porti_lipsa() AS g'), []), 'portile Izometrie (proba) verzi dupa aplicare')
  // deriva: poarta poze o vede (fiecare pe o baza noua, abaterea EXACTA)
  const DERIVE = [
    ['incheie executabila de authenticated', 'GRANT EXECUTE ON FUNCTION public.fn_poze_upload_incheie(uuid, text, text, text) TO authenticated', /^poze functie:public\.fn_poze_upload_incheie\(/],
    ['cere executabila de anon', 'GRANT EXECUTE ON FUNCTION public.fn_poze_upload_cere(text, bigint, uuid, integer) TO anon', /^poze functie:anon /],
    ['jurnalul citibil de authenticated', 'GRANT SELECT ON public.poze_upload_jurnal TO authenticated', /^poze relatie:/],
    ['o coloana a jurnalului citibila de teren', 'GRANT SELECT (cale_final) ON public.poze_upload_jurnal TO teren', /^relatie:poze_upload_jurnal$/],
    ['o politica pe jurnal', 'CREATE POLICY x ON public.poze_upload_jurnal FOR SELECT TO authenticated USING (true)', /^poze relatie:/],
    ['RLS oprit pe jurnal', 'ALTER TABLE public.poze_upload_jurnal DISABLE ROW LEVEL SECURITY', /^poze relatie:/],
    ['CHECK-ul cailor scos', 'ALTER TABLE public.poze_upload_jurnal DROP CONSTRAINT poze_upload_jurnal_tinta_ck', /^poze relatie:/],
    ['bucket-ul observatiilor public', `UPDATE storage.buckets SET public = true WHERE id = 'portal-observatii'`, /^poze storage:/],
    ['limita de marime marita', `UPDATE storage.buckets SET file_size_limit = 52428800 WHERE id = 'poze-incarcare'`, /^poze storage:/],
    ['politica restrictiva relaxata', 'ALTER POLICY poze_upload_r_obiecte ON storage.objects USING (true)', /^poze storage:/],
    ['politica restrictiva stearsa', 'DROP POLICY poze_upload_r_bucketuri ON storage.buckets', /^poze storage:/],
    ['corpul verificarii schimbat', `CREATE OR REPLACE FUNCTION public.fn_poze_upload_verifica(p_cheie uuid) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $x$ BEGIN RETURN NULL; END $x$`,
      /^poze amprenta:public\.fn_poze_upload_verifica\(uuid\)$/],
    ['identitatea portalului schimbata', `CREATE OR REPLACE FUNCTION public.fn_portal_angajat_curent() RETURNS integer LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $x$ BEGIN RETURN 520; END $x$`,
      /^poze amprenta:public\.fn_portal_angajat_curent\(\)$/],
  ]
  for (const [nume, sql, re] of DERIVE) {
    const d = await bazaAplicata()
    const g0 = await val(d, 'SELECT public.fn_portal_porti_lipsa_poze() AS g') || []
    await q(d, sql)
    const g1 = (await val(d, 'SELECT public.fn_portal_porti_lipsa_poze() AS g') || []).filter(x => !g0.includes(x))
    ok(g1.some(x => re.test(x)), `deriva (${nume}) vazuta de poarta: ${JSON.stringify(g1)}`)
  }
}

if (ruleaza('t3')) {
  console.log('t3 - comportamentul (VERIF)')
  for (const [k, f] of Object.entries(VERIF)) {
    const db = await bazaAplicata()
    let ab
    try { ab = await f(db) } catch (e) { ab = ['EXCEPTIE ' + e.message] }
    ok(ab.length === 0, `${k}: ${ab.length ? ab.join(' | ') : 'toate asteptarile'}`)
  }
}

if (ruleaza('t4')) {
  console.log('t4 - revenirea')
  const db = await bazaDate()
  const stare = async () => ({
    f: await q(db, `SELECT p.oid::regprocedure::text AS s, md5(p.prosrc) AS m, p.proacl::text AS a FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace ORDER BY 1`),
    b: await q(db, 'SELECT id, public, file_size_limit, allowed_mime_types::text AS m FROM storage.buckets ORDER BY id'),
    p: await q(db, `SELECT polrelid::regclass::text AS t, polname::text AS n FROM pg_policy WHERE polrelid IN ('storage.objects'::regclass, 'storage.buckets'::regclass) ORDER BY 1, 2`),
    r: await q(db, `SELECT c.relname::text AS n FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND c.relname LIKE 'poze%' ORDER BY 1`),
    g: await val(db, 'SELECT public.fn_portal_porti_lipsa_probe() AS g'),
    i: await q(db, `SELECT p.proname::text AS n, obj_description(p.oid, 'pg_proc') AS c FROM pg_proc p WHERE p.proname LIKE 'fn_izo_porti_%' ORDER BY 1`),
  })
  const s0 = await stare()
  await aplicaMig(db)
  await revino(db)
  ok(egal(await stare(), s0), 'aplicare -> revenire (fara date) = stare IDENTICA (functii + ACL, bucket-uri, politici, tabele, poarta Probe, stampilele Izometrie)')
  await aplicaMig(db)
  ok(egal(await val(db, 'SELECT public.fn_portal_porti_lipsa_poze() AS g'), s0.g), 'reaplicarea: poarta poze = poarta Probe de la inceput')
  let e = null; try { await revino(db, REV, { marcaj: false }) } catch (x) { e = x }
  ok(/garda start invalida/.test(e?.message || ''), 'revenirea fara marcaj -> refuz')
  // date: jurnal / obiecte / observatii cu poza -> refuz, nimic schimbat
  const DATE = [
    ['o intrare in jurnal', async d => { await cere(d, 'authenticated', P.E1, null, 'probe', 91, randomUUID()) }, /jurnalul pozelor are intrari/],
    ['un obiect in poze-incarcare', async d => { await obiect(d, 'poze-incarcare', `probe/91/${randomUUID()}.jpg`) }, /au obiecte/],
    ['un obiect in portal-observatii', async d => { await obiect(d, 'portal-observatii', `observatii/520/${randomUUID()}.jpg`) }, /au obiecte/],
    ['o observatie cu poza', async d => {
      await q(d, `INSERT INTO public.portal_observatii (employee_id, data, tip, mesaj, poza_path, motiv_copie, ruta_detaliu, cheie_client, continut_sha256, zi_depunere)
        VALUES (520, current_date, 'alta', 'x', $1, 'copie_fara_sef', 'fara_pontaj', gen_random_uuid(), repeat('a', 64), current_date)`, [`observatii/520/${randomUUID()}.jpg`]) }, /observatii cu poza/],
    ['deriva: corpul cererii schimbat', async d => { await q(d, `CREATE OR REPLACE FUNCTION public.fn_poze_upload_cere(p_tip text, p_calc_id bigint, p_cheie uuid, p_marime integer) RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public, pg_temp AS $x$ BEGIN RETURN NULL; END $x$`) }, /deriva/],
    ['deriva: GRANT nou pentru anon', async d => { await q(d, 'GRANT EXECUTE ON FUNCTION public.fn_poze_upload_verifica(uuid) TO anon') }, /deriva/],
    ['deriva: bucket-ul facut public', async d => { await q(d, `UPDATE storage.buckets SET public = true WHERE id = 'poze-incarcare'`) }, /deriva/],
  ]
  for (const [nume, f, re] of DATE) {
    const d = await bazaAplicata()
    await f(d)
    let er = null; try { await revino(d) } catch (x) { er = x }
    ok(re.test(er?.message || ''), `${nume} -> revenirea refuza: ` + (er?.message || 'a trecut'))
    ok((await val(d, `SELECT count(*)::int FROM pg_proc WHERE proname = 'fn_portal_porti_lipsa_poze'`)) === 1
      && (await val(d, `SELECT count(*)::int FROM storage.buckets WHERE id IN ('poze-incarcare', 'portal-observatii')`)) === 2, `${nume}: nimic sters`)
  }
}

// =================================================================================================================================
// t5 - mutantii migrarii: [nume, [[cauta, inlocuieste, toate?], ...], abaterea PROPRIE asteptata in comportament (regex; null = nevazuta),
//      abaterea ASTEPTATA in poarta poze]
// =================================================================================================================================
const AMP = f => new RegExp('^poze amprenta:public\\.' + f + '\\(')
const POARTA_PROBE_CERE = `  IF p_tip = 'probe' THEN
    IF public.probe_teren_acces(true) IS NOT TRUE THEN
      RAISE EXCEPTION 'POZE_ACCES_REFUZAT' USING ERRCODE = '42501';
    END IF;
  ELSE
    v_emp := public.fn_portal_angajat_curent();
  END IF;`
const REVERIF_CERE = `  IF p_tip = 'probe' THEN
    IF public.probe_teren_acces(true) IS NOT TRUE THEN
      RAISE EXCEPTION 'POZE_ACCES_REFUZAT' USING ERRCODE = '42501';
    END IF;
  ELSIF public.fn_portal_angajat_curent() IS DISTINCT FROM v_emp THEN`
const MUTANTI = [
  ['cererea fara poarta Probe', [[POARTA_PROBE_CERE, `  IF p_tip <> 'probe' THEN\n    v_emp := public.fn_portal_angajat_curent();\n  END IF;`],
    [REVERIF_CERE, `  IF p_tip = 'probe' THEN\n    NULL;\n  ELSIF public.fn_portal_angajat_curent() IS DISTINCT FROM v_emp THEN`]], /viewer ERP -> refuz|ERP fara modul -> refuz/, AMP('fn_poze_upload_cere')],
  ['cererea: viewer-ul poate cere', [['public.probe_teren_acces(true) IS NOT TRUE THEN\n      RAISE EXCEPTION \'POZE_ACCES_REFUZAT\'', 'public.probe_teren_acces(false) IS NOT TRUE THEN\n      RAISE EXCEPTION \'POZE_ACCES_REFUZAT\'', true]], /viewer (ERP|teren) -> refuz/, AMP('fn_poze_upload_cere')],
  ['cererea fara proba deschisa', [[` AND c.status IN ('planificata', 'in_executie')`, '']], /proba finalizata -> POZE_TINTA/, AMP('fn_poze_upload_cere')],
  ['cererea fara cote', [[`>= 100\n`, `>= 100000\n`], [`j.expira_la > v_acum) >= 10 THEN`, `j.expira_la > v_acum) >= 100000 THEN`]], /cererea deschisa -> POZE_LIMITA|in 24 h -> POZE_LIMITA/, AMP('fn_poze_upload_cere')],
  ['cererea: cheia altui autor refolosita', [[`IF v_j.autor IS DISTINCT FROM v_uid OR v_j.tip`, `IF v_j.tip`]], /alt autor -> POZE_CHEIE_FOLOSITA/, AMP('fn_poze_upload_cere')],
  ['cererea: alta marime pe aceeasi cheie', [[` OR v_j.marime IS DISTINCT FROM p_marime THEN`, ` THEN`]], /alta marime -> POZE_CHEIE_FOLOSITA/, AMP('fn_poze_upload_cere')],
  ['cererea: cererea expirata reemisa', [[`    IF v_acum > v_j.expira_la THEN\n      RAISE EXCEPTION 'POZE_EXPIRATA' USING ERRCODE = 'PT409';\n    END IF;\n`, '']], /cererea expirata -> POZE_EXPIRATA/, AMP('fn_poze_upload_cere')],
  ['termenul de 60 de minute', [[`interval '10 minutes'`, `interval '60 minutes'`, true]], /termenul de 10 minute|dupa 10 minute -> de_respins expirat/, AMP('fn_poze_upload_cere')],
  ['verificarea fara termen', [[`  ELSIF v_creat IS NULL OR v_creat > v_j.expira_la THEN`, `  ELSIF v_creat IS NULL THEN`]], /dupa 10 minute -> de_respins expirat/, AMP('fn_poze_upload_verifica')],
  ['verificarea fara marime', [[`        OR (v_meta ->> 'size') !~ '^[0-9]{1,10}$' OR (v_meta ->> 'size')::bigint IS DISTINCT FROM v_j.marime::bigint THEN\n    v_motiv := 'marime';`,
    `        OR (v_meta ->> 'size') !~ '^[0-9]{1,10}$' THEN\n    v_motiv := 'marime';`]], /declarata -> marime/, AMP('fn_poze_upload_verifica')],
  ['verificarea fara tip', [[`  ELSIF (v_meta ->> 'mimetype') IS DISTINCT FROM 'image/jpeg' THEN\n    v_motiv := 'tip';\n`, '']], /image\/jpeg -> tip/, AMP('fn_poze_upload_verifica')],
  ['verificarea fara filtrul autorului', [[`WHERE j.cheie = p_cheie AND j.autor = v_uid;`, `WHERE j.cheie = p_cheie;`]], /alt autor -> POZE_NEGASITA/, AMP('fn_poze_upload_verifica')],
  ['verificarea fara poarta', [[`  IF v_j.tip = 'probe' THEN\n    IF public.probe_teren_acces(true) IS NOT TRUE THEN\n      RAISE EXCEPTION 'POZE_ACCES_REFUZAT' USING ERRCODE = '42501';\n    END IF;\n  ELSIF public.fn_portal_angajat_curent() IS DISTINCT FROM v_j.employee_id THEN\n    RAISE EXCEPTION 'POZE_ACCES_REFUZAT' USING ERRCODE = '42501';\n  END IF;\n  IF v_j.stare = 'confirmat' THEN`,
    `  IF v_j.stare = 'confirmat' THEN`]], /verificarea refuzata/, AMP('fn_poze_upload_verifica')],
  ['incheierea fara obiectul final', [[`    IF NOT FOUND THEN\n      RAISE EXCEPTION 'POZE_FINAL_LIPSA' USING ERRCODE = 'PT412';\n    END IF;\n`, ''],
    [`    IF v_meta IS NULL OR jsonb_typeof(v_meta -> 'size') IS DISTINCT FROM 'number' OR (v_meta ->> 'size') !~ '^[0-9]{1,10}$'\n       OR (v_meta ->> 'size')::bigint IS DISTINCT FROM v_j.marime::bigint OR (v_meta ->> 'mimetype') IS DISTINCT FROM 'image/jpeg' THEN\n      RAISE EXCEPTION 'POZE_FINAL_DIFERIT' USING ERRCODE = 'PT409';\n    END IF;\n`, '']], /POZE_FINAL_LIPSA|POZE_FINAL_DIFERIT/, AMP('fn_poze_upload_incheie')],
  ['incheierea fara termen', [[`    IF NOT FOUND OR v_creat IS NULL OR v_creat > v_j.expira_la THEN\n      RAISE EXCEPTION 'POZE_EXPIRATA' USING ERRCODE = 'PT409';\n    END IF;\n`, '']], /incarcari tarzii -> POZE_EXPIRATA/, AMP('fn_poze_upload_incheie')],
  ['incheierea fara rolul de server (si deschisa lui authenticated)', [[`  IF public.fn_portal_rol_server() IS NOT TRUE THEN\n    RAISE EXCEPTION 'POZE_ACCES_REFUZAT' USING ERRCODE = '42501';\n  END IF;\n  IF p_cheie IS NULL OR p_rezultat IS NULL`, `  IF p_cheie IS NULL OR p_rezultat IS NULL`],
    [`  TO service_role;`, `  TO service_role, authenticated;`]], /fara EXECUTE/, /^poze functie:public\.fn_poze_upload_incheie\(/],
  ['fara politica restrictiva pe obiecte', [[`CREATE POLICY poze_upload_r_obiecte ON storage.objects AS RESTRICTIVE FOR ALL TO public\n  USING (bucket_id IS DISTINCT FROM 'poze-incarcare' AND bucket_id IS DISTINCT FROM 'portal-observatii')\n  WITH CHECK (bucket_id IS DISTINCT FROM 'poze-incarcare' AND bucket_id IS DISTINCT FROM 'portal-observatii');\n`, '']], /authenticated nu (vede obiectele|scrie in)/, /^poze storage:/],
  ['politica restrictiva doar la citire', [[`CREATE POLICY poze_upload_r_obiecte ON storage.objects AS RESTRICTIVE FOR ALL TO public\n  USING`, `CREATE POLICY poze_upload_r_obiecte ON storage.objects AS RESTRICTIVE FOR SELECT TO public\n  USING`],
    [`  USING (bucket_id IS DISTINCT FROM 'poze-incarcare' AND bucket_id IS DISTINCT FROM 'portal-observatii')\n  WITH CHECK (bucket_id IS DISTINCT FROM 'poze-incarcare' AND bucket_id IS DISTINCT FROM 'portal-observatii');`,
      `  USING (bucket_id IS DISTINCT FROM 'poze-incarcare' AND bucket_id IS DISTINCT FROM 'portal-observatii');`]], /authenticated nu (scrie in|muta un obiect in)/, /^poze storage:/],
  ['fara politica pe randurile bucket-urilor', [[`CREATE POLICY poze_upload_r_bucketuri ON storage.buckets AS RESTRICTIVE FOR ALL TO public\n  USING (id IS DISTINCT FROM 'poze-incarcare' AND id IS DISTINCT FROM 'portal-observatii')\n  WITH CHECK (id IS DISTINCT FROM 'poze-incarcare' AND id IS DISTINCT FROM 'portal-observatii');\n`, '']], /randul bucket-ului|face public/, /^poze storage:/],
  ['bucket-ul observatiilor public', [[`('portal-observatii', 'portal-observatii', false,`, `('portal-observatii', 'portal-observatii', true,`]], /nu face public portal-observatii/, /^poze storage:/],
  ['jurnalul citibil de authenticated', [[`-- --- 8. Postconditii`, `GRANT SELECT ON public.poze_upload_jurnal TO authenticated;\n-- --- 8. Postconditii`]], /fara SELECT pe jurnal/, /^poze relatie:/],
  ['cererea deschisa lui anon', [[`  TO authenticated, teren;\nGRANT EXECUTE ON FUNCTION public.fn_poze_upload_incheie`, `  TO authenticated, teren, anon;\nGRANT EXECUTE ON FUNCTION public.fn_poze_upload_incheie`]], /anon -> fara EXECUTE/, /^poze functie:anon /],
  // (r2, Jakarinos r1 P1) reluarea cu obiectul deja urcat reemite URL / da POZE_EXPIRATA in loc de 'incarcat'
  ['cererea fara „incarcat”', [[`    IF EXISTS (SELECT 1 FROM storage.objects o WHERE o.bucket_id = 'poze-incarcare' AND o.name = v_j.cale_incarcare) THEN`, `    IF false THEN`]],
    /incarcat, fara URL nou|tot incarcat/, AMP('fn_poze_upload_cere')],
  // (r2, Jakarinos r1 P1) decizia pe o citire neblocata: PGlite (o sesiune) nu o vede; o prind poarta si proba PG17 cu doua sesiuni (POZE_MUTANT=1)
  ['cererea fara blocarea randului', [[`  SELECT * INTO v_j FROM public.poze_upload_jurnal j WHERE j.cheie = p_cheie FOR UPDATE;\n  IF FOUND THEN`, `  SELECT * INTO v_j FROM public.poze_upload_jurnal j WHERE j.cheie = p_cheie;\n  IF FOUND THEN`]],
    null, AMP('fn_poze_upload_cere')],
  ['calea finala a probei in alt dosar', [[`CASE p_tip WHEN 'probe' THEN 'teren/' || p_calc_id::text`, `CASE p_tip WHEN 'probe' THEN 'teren2/' || p_calc_id::text`]], /poze_upload_jurnal_tinta_ck/, AMP('fn_poze_upload_cere')],
]
function mutant(inlocuiri) {
  let t = MIG
  for (const [din, inl, toate] of inlocuiri) {
    const n = t.split(din).length - 1
    if (toate ? n < 1 : n !== 1) return null
    t = t.split(din).join(inl)
  }
  return t
}
if (ruleaza('t5')) {
  console.log('t5 - mutantii')
  for (const [nume, inlocuiri, comportament, inPoarta] of MUTANTI) {
    const text = mutant(inlocuiri)
    if (!text) { ok(false, `mutantul "${nume}": un text cautat nu apare (exact o data)`); continue }
    const db = await bazaDate()
    const inainte = await val(db, 'SELECT public.fn_portal_porti_lipsa_probe() AS g') || []
    let ab, noi = []
    try {
      await aplicaMig(db, faraPost(text))
      noi = (await val(db, 'SELECT public.fn_portal_porti_lipsa_poze() AS g') || []).filter(x => !inainte.includes(x))
      ab = await toateVerif(db)
    } catch (e) { ab = ['aplicare: ' + e.message] }
    // prins doar pe PROPRIA abatere (nu pe un efect lateral al mutatiei)
    if (comportament) ok(ab.some(x => comportament.test(x)), `mutantul "${nume}" prins de comportament pe abaterea proprie: ${ab.filter(x => comportament.test(x)).slice(0, 2).join(' | ') || 'NU; abateri: ' + ab.slice(0, 2).join(' | ')}`)
    else console.log(`  --  mutantul "${nume}": comportamentul in PGlite nu il vede (${ab.length} abateri) - asteptat: poarta`)
    ok(noi.some(x => inPoarta.test(x)), `mutantul "${nume}" vazut de poarta poze: ${JSON.stringify(noi)}`)
    const db2 = await bazaDate()
    let e = null; try { await aplicaMig(db2, text) } catch (x) { e = x }
    ok(!!e && /20270307c: (poarta poze difera|drepturile EXECUTE|rolul teren are drepturi)/.test(e.message), `mutantul "${nume}" refuzat de postconditie: ${(e?.message || 'a trecut').slice(0, 160)}`)
  }
}
// fixture-ul probei PG17 (scripts/portal/test_poze_concurenta_pg17.sh): --scrie-fixture <fisier> [--mutant] (mutantul de concurenta: cererea
// fara blocarea randului, FARA postconditii; proba PG17 TREBUIE sa pice pe el)
if (arg('--scrie-fixture')) {
  const m = MUTANTI.find(x => x[0] === 'cererea fara blocarea randului')
  const text = process.argv.includes('--mutant') ? (mutant(m[1]) && faraPost(mutant(m[1]))) : MIG
  if (!text) { console.log('mutantul de concurenta nu se aplica'); process.exit(2) }
  const { writeFileSync } = await import('node:fs')
  const { fixturaPG } = await import('./poze_upload_baza.mjs')
  writeFileSync(arg('--scrie-fixture'), fixturaPG(DATE_IDENTITATI, DATE_PROBE, text))
  console.log('fixture PG17 scris:', arg('--scrie-fixture'))
}
console.log(`\n${nrOk} OK, ${esec} NU`)
process.exit(esec ? 1 : 0)
