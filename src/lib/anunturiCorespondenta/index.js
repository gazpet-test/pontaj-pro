// Anunțuri din corespondență — nucleul (PR-1). Specificația: docs/executie/ANUNTURI_CORESPONDENTA_SPEC.md §9.
// termenSuma.js NU e exportat de aici: e neconectat în v1 (anunțul pleacă fără sumă și fără termen).
export { normalizeaza, normalizeazaNume } from './normalizare.js'
export { triazaMail } from './triere.js'
export { clasificaReguli, semneSensibile, tipDinNume, TIPURI, TIPURI_ANUNTABILE, TIPURI_CU_SUMA, VERSIUNE_REGULI } from './reguli.js'
export { valideazaCampuri, EMITENTI, CERERI } from './campuri.js'
export { compuneAnunt, TEXT_TIP, TEXT_EMITENT, TEXT_CERERE, TEXT_FINAL } from './compune.js'
