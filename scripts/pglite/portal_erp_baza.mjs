// Baza comuna a probelor locale pentru 20270307a (portal angajat, CALEA ERP): PGlite 0.4.x (PostgreSQL 17.5) cu pgcrypto, NU atinge nicio baza
// reala. Porneste de la baza F1c (scripts/pglite/portal_f1c_baza.mjs: postgres NOSUPERUSER, rolurile Supabase, drepturile implicite, scheletul
// clonei 177, poarta E1 verbatim, securizarea REALA 20270304a), aplica F1a (20270305a) prin runner, apoi scheletul suplimentar al caii ERP
// (supabase/tests/20270307a_portal_calea_erp_schelet.sql: indicele unic real pe profiles + CHECK-ul tip_cont + doua functii de proba), datele
// probei, F1c (20270306b) prin runner si, la cerere, migrarea 20270307a.
import { ROOT, citeste, caRunner, bazaF1a, aplicaF1a, aplicaMig as aplicaF1c, fixturaPG as fixturaF1c, MIG as MIG_F1C } from './portal_f1c_baza.mjs'

export { ROOT, citeste, caRunner }
export const NUME = '20270307a_portal_calea_erp', NUME_REV = NUME + '_ROLLBACK'
export const F_MIG = `supabase/migrations/${NUME}.sql`, F_REV = `supabase/revenire/${NUME_REV}.sql`
export const MIG = citeste(F_MIG), REV = citeste(F_REV)
export const SCHELET_ERP = citeste('supabase/tests/20270307a_portal_calea_erp_schelet.sql')

// baza cu F1a + scheletul ERP + date + F1c aplicate (fara 20270307a)
export async function bazaF1c(dateBaza) {
  const db = await bazaF1a()
  await aplicaF1a(db)
  await db.exec(SCHELET_ERP)
  await db.exec(dateBaza)
  await aplicaF1c(db)
  return db
}
export const aplicaMig = (db, text = MIG, o) => caRunner(db, NUME, text, o)
export const revino = (db, text = REV, o) => caRunner(db, NUME_REV, text, o)

// Fixture pentru un cluster PostgreSQL 17 REAL si EFEMER (scripts/portal/test_erp_concurenta_pg17.sh), rulat ca superuser: aceleasi obiecte si
// date ca proba PGlite, livrate ca runnerul (tranzactie READ COMMITTED, marcaj legat de txid).
export function fixturaPG(dateBaza, mig = MIG) {
  const runner = (nume, text) => ['BEGIN ISOLATION LEVEL READ COMMITTED;', `SELECT set_config('gazpet.livrare_migrare', '${nume}:' || txid_current(), true);`,
    text, 'COMMIT;'].join('\n')
  return [fixturaF1c(SCHELET_ERP + '\n' + dateBaza, MIG_F1C), runner(NUME, mig)].join('\n')
}
