// Anunțuri din corespondență — nucleul (PR-1). Specificația: docs/executie/ANUNTURI_CORESPONDENTA_SPEC.md §9.
export { normalizeaza, normalizeazaNume } from './normalizare.js'
export { triazaMail } from './triere.js'
export { clasificaReguli, semneSensibile, tipDinNume, TIPURI, TIPURI_ANUNTABILE, TIPURI_CU_SUMA, VERSIUNE_REGULI } from './reguli.js'
export { valideazaCampuri, candidatiTermen, candidatiSuma, sumaRo, EMITENTI, CERERI } from './campuri.js'
export { compuneAnunt, TEXT_TIP, TEXT_EMITENT, TEXT_CERERE, TEXT_FINAL } from './compune.js'
