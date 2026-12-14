// F08 (audit edge 09.12.2026): rulează în pasul CI „reparații P1” testele nucleului propuneAcoperiri (core_test.ts), inclusiv cele F08.
// Importul e dinamic, cu specificator neliteral, ca verificarea de tipuri a pasului CI să nu intre în core.ts — are erori TS vechi
// (Map-urile de catalog, vezi antetul core_test.ts: se rulează cu --no-check); testele se înregistrează la încărcarea modulului.
const testele = './core_test.ts'
await import(testele)
