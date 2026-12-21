// Baza comuna a probelor locale pentru 20270307c (pozele prin functia edge poze-upload): PGlite 0.4.x (PostgreSQL 17.5), NU atinge nicio baza
// reala. Porneste de la baza Probe (scripts/pglite/probe_teren_opt_in_baza.mjs: postgres NOSUPERUSER, rolurile Supabase, F1a + F1c + calea ERP +
// Probe E1 / E2a prin runner, datele sintetice), aplica 20270307b prin runner (dependenta), apoi scheletul
// supabase/tests/20270307c_poze_upload_schelet.sql (Storage in forma Supabase + portile Izometrie de proba) si, la cerere, migrarea.
import { ROOT, citeste, caRunner, bazaProbe, aplicaMig as aplicaProbe, faraPost as faraPostProbe, fixturaPG as fixturaProbe } from './probe_teren_opt_in_baza.mjs'

export { ROOT, citeste, caRunner, faraPostProbe }
export const NUME = '20270307c_poze_upload', NUME_REV = NUME + '_ROLLBACK'
export const F_MIG = `supabase/migrations/${NUME}.sql`, F_REV = `supabase/revenire/${NUME_REV}.sql`
export const F_SCHELET = 'supabase/tests/20270307c_poze_upload_schelet.sql'
export const MIG = citeste(F_MIG), REV = citeste(F_REV), SCHELET = citeste(F_SCHELET)

// baza: Probe + 20270307b aplicata + scheletul pozelor (fara 20270307c). `faraProbe` = 20270307b NEaplicata (refuzul dependentei).
export async function bazaPoze(dateIdentitati, dateProbe, { faraProbe = false } = {}) {
  const db = await bazaProbe(dateIdentitati, dateProbe)
  if (!faraProbe) await aplicaProbe(db)
  await db.exec('RESET ROLE')
  await db.exec(SCHELET)
  return db
}
export const aplicaMig = (db, text = MIG, o) => caRunner(db, NUME, text, o)
export const revino = (db, text = REV, o) => caRunner(db, NUME_REV, text, o)
// migrarea fara postconditii (pentru mutanti: comportamentul, nu poarta)
export const faraPost = text => text.slice(0, text.indexOf('-- --- 8. Postconditii'))

// Fixture pentru un cluster PostgreSQL 17 REAL si EFEMER (scripts/portal/test_poze_concurenta_pg17.sh), rulat ca superuser: aceleasi obiecte si
// date ca proba PGlite (baza Probe + 20270307b ca runnerul), scheletul pozelor si migrarea data (ca runnerul: READ COMMITTED, marcaj legat de txid).
export function fixturaPG(dateIdentitati, dateProbe, mig = MIG) {
  const runner = (nume, text) => ['BEGIN ISOLATION LEVEL READ COMMITTED;', `SELECT set_config('gazpet.livrare_migrare', '${nume}:' || txid_current(), true);`,
    text, 'COMMIT;'].join('\n')
  return [fixturaProbe(dateIdentitati, dateProbe), SCHELET, runner(NUME, mig)].join('\n')
}
