// Generatorul constantelor 20270307c (amprentele din poarta fn_portal_porti_lipsa_poze, preflight-ul si revenirea) - PGlite, NU atinge nicio
// baza reala. Pasii: (1) baza (Probe + 20270307b + scheletul); (2) corpul portii Probe -> c_poarta_probe; dependentele verificate fata de
// constantele declarate (aceleasi ca in portile F1c / ERP / Probe); (3) migrarea FARA postconditii, intr-o tranzactie anulata: amprentele celor 3
// functii, ale jurnalului si ale politicilor; (4) migrarea COMPLETA pe o baza noua (postconditia = poarta poze dupa = poarta Probe dinainte, deci
// constantele sunt verificate de migrarea insasi) -> corpul portii poze -> revenirea; (5) revenirea aplicata (PRE + POST trec).
// Fiecare inlocuire: EXACT numarul asteptat de aparitii, altfel oprire. Fisierele raman LF.
// Rulare (din radacina): node scripts/pglite/genereaza_20270307c_amprente.mjs [--scrie]
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { ROOT, MIG, REV, F_MIG, F_REV, bazaPoze, aplicaMig, revino, faraPost, caRunner, NUME } from './poze_upload_baza.mjs'
import { DATE_IDENTITATI, DATE_PROBE } from './probe_teren_opt_in_date.mjs'

const scrie = process.argv.includes('--scrie')
const inlocuieste = (text, vechi, nou, n = 1) => {
  const k = text.split(vechi).length - 1
  if (k !== n) throw new Error(`inlocuire: ${JSON.stringify(vechi)} apare de ${k} ori (asteptat ${n})`)
  return text.split(vechi).join(nou)
}
// (r2) constantele deja generate se readuc la marcaje (regenerarea dupa o schimbare de corp), fiecare exact de cate ori e asteptat
const reseteaza = (text, re, marcaj, n) => {
  const k = (text.match(re) || []).length
  if (k !== n) throw new Error(`resetare: ${re} apare de ${k} ori (asteptat ${n})`)
  return text.replace(re, marcaj)
}
const H = '(?:[0-9a-f]{32}|DE_GENERAT[A-Z_]*)'
let MIG0 = MIG
for (const f of ['fn_poze_upload_cere\\(text, bigint, uuid, integer\\)', 'fn_poze_upload_incheie\\(uuid, text, text, text\\)', 'fn_poze_upload_verifica\\(uuid\\)'])
  MIG0 = reseteaza(MIG0, new RegExp(`("public\\.${f}":)"${H}"`, 'g'), '$1"DE_GENERAT"', 1)
MIG0 = reseteaza(MIG0, new RegExp(`(c_poarta_probe CONSTANT text := )'${H}'`, 'g'), "$1'DE_GENERAT_POARTA_PROBE'", 2)
MIG0 = reseteaza(MIG0, new RegExp(`(c_politici CONSTANT text := )'${H}'`, 'g'), "$1'DE_GENERAT_POLITICI'", 1)
MIG0 = reseteaza(MIG0, new RegExp(`(c_tabel CONSTANT text := )'${H}'`, 'g'), "$1'DE_GENERAT_TABEL'", 1)
const REV0 = reseteaza(REV, new RegExp(`(c_poarta_poze CONSTANT text := )'${H}'`, 'g'), "$1'DE_GENERAT_POARTA_POZE'", 1)
const val = async (db, sql) => Object.values((await db.query(sql)).rows[0] || {})[0]
const amprenta = s => `SELECT md5(replace(p.prosrc, chr(13), '') || '|' || p.prosecdef::text || '|' || pg_get_userbyid(p.proowner) || '|'
  || coalesce(p.proconfig::text, '') || '|' || p.provolatile::text) AS v FROM pg_proc p WHERE p.oid = to_regprocedure('${s}')`

// (2)
let db = await bazaPoze(DATE_IDENTITATI, DATE_PROBE)
const poartaProbe = await val(db, `SELECT md5(replace(p.prosrc, chr(13), '')) AS v FROM pg_proc p WHERE p.oid = to_regprocedure('public.fn_portal_porti_lipsa_probe()')`)
const DEP = { 'public.fn_portal_angajat_curent()': '8dd1280ae3654b523c1c542b358a2a51',
  'public.fn_portal_observatie_depune(uuid, date, text, text, uuid)': 'de195774408e54e2ecbdf38ab7d7cea8',
  'public.fn_portal_rol_server()': '21077bf872743854fca450e7502a8aed', 'public.probe_teren_acces(boolean)': '90c051bb6f1f5e0f93db0c0d4adcb6d3',
  'public.probe_teren_poza(bigint, text, text)': '4af006a937faa6b5fd810ea8d867173a' }
for (const [s, m] of Object.entries(DEP)) {
  const a = await val(db, amprenta(s))
  if (a !== m) throw new Error(`dependenta ${s}: ${a} != ${m}`)
}
let mig = inlocuieste(MIG0, "'DE_GENERAT_POARTA_PROBE'", `'${poartaProbe}'`, 2)

// (3)
await db.exec('RESET ROLE')
await db.exec(`BEGIN ISOLATION LEVEL READ COMMITTED; SELECT set_config('gazpet.livrare_migrare', '${NUME}:' || txid_current(), true);`)
await db.exec(faraPost(mig))
const FUNCTII = ['public.fn_poze_upload_cere(text, bigint, uuid, integer)', 'public.fn_poze_upload_incheie(uuid, text, text, text)', 'public.fn_poze_upload_verifica(uuid)']
const amp = {}
for (const s of FUNCTII) amp[s] = await val(db, amprenta(s))
const tabel = await val(db, `SELECT md5(concat_ws('#',
           (SELECT string_agg(a.attname || ':' || format_type(a.atttypid, a.atttypmod) || ':' || a.attnotnull::text, ',' ORDER BY a.attnum)
              FROM pg_attribute a WHERE a.attrelid = c.oid AND a.attnum > 0 AND NOT a.attisdropped),
           (SELECT string_agg(k.conname || ':' || pg_get_constraintdef(k.oid), ',' ORDER BY k.conname COLLATE "C")
              FROM pg_constraint k WHERE k.conrelid = c.oid),
           (SELECT string_agg(pg_get_indexdef(i.indexrelid), ',' ORDER BY i.indexrelid::regclass::text COLLATE "C")
              FROM pg_index i WHERE i.indrelid = c.oid),
           pg_get_userbyid(c.relowner), c.relrowsecurity::text, c.relforcerowsecurity::text)) AS v
           FROM pg_class c WHERE c.oid = to_regclass('public.poze_upload_jurnal')`)
const politici = await val(db, `SELECT md5(coalesce(string_agg(po.polrelid::regclass::text || ':' || po.polname || ':' || po.polcmd::text || ':' || po.polpermissive::text
                   || ':' || po.polroles::text || ':' || coalesce(pg_get_expr(po.polqual, po.polrelid), '') || ':'
                   || coalesce(pg_get_expr(po.polwithcheck, po.polrelid), ''), chr(30) ORDER BY po.polname COLLATE "C"), '')) AS v
           FROM pg_policy po WHERE po.polrelid IN ('storage.objects'::regclass, 'storage.buckets'::regclass)
             AND po.polname IN ('poze_upload_r_obiecte', 'poze_upload_r_bucketuri')`)
const det = (await db.query(`SELECT po.polname, pg_get_expr(po.polqual, po.polrelid) AS q FROM pg_policy po WHERE po.polname LIKE 'poze_upload_r_%' ORDER BY 1`)).rows
await db.exec('ROLLBACK')
await db.close()
for (const s of FUNCTII) mig = inlocuieste(mig, `"${s}":"DE_GENERAT"`, `"${s}":"${amp[s]}"`)
mig = inlocuieste(mig, "'DE_GENERAT_POLITICI'", `'${politici}'`)
mig = inlocuieste(mig, "'DE_GENERAT_TABEL'", `'${tabel}'`)
if (/DE_GENERAT/.test(mig)) throw new Error('migrarea mai are DE_GENERAT')

// (4)
db = await bazaPoze(DATE_IDENTITATI, DATE_PROBE)
await aplicaMig(db, mig)
const poartaPoze = await val(db, `SELECT md5(replace(p.prosrc, chr(13), '')) AS v FROM pg_proc p WHERE p.oid = to_regprocedure('public.fn_portal_porti_lipsa_poze()')`)
const poarta = await val(db, 'SELECT public.fn_portal_porti_lipsa_poze()::text AS v')
const rev = inlocuieste(REV0, "'DE_GENERAT_POARTA_POZE'", `'${poartaPoze}'`)
// (5)
await revino(db, rev)
await db.close()

console.log(JSON.stringify({ poartaProbe, amp, tabel, politici, poartaPoze, poartaDupa: poarta, politiciDeparsate: det }, null, 1))
if (scrie) {
  writeFileSync(join(ROOT, F_MIG), mig)
  writeFileSync(join(ROOT, F_REV), rev)
  console.log('SCRIS', F_MIG, F_REV)
}
console.log('GATA generator 20270307c')
void caRunner
