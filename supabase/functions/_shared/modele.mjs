// Modelele Claude ale ERP-ului — SINGURUL loc din supabase/functions și src unde se scrie un ID de model (22.12.2026).
// Garda: src/modeleClaude.test.js pică dacă un ID de model apare scris de mână în alt fișier (cod, teste sau comentarii).
// Fișier .mjs (fără sintaxă TS), ca celelalte module comune edge + ecran: îl importă la fel funcțiile edge (Deno), ecranele
// (Vite), vitest și scripturile Node (scripts/modele_banc).
//
// Trei feluri de constante:
//  1. ID — ID-ul exact al fiecărei versiuni folosite azi sau încă primite de la clienți vechi (aliasuri, cozi, istoric).
//     Se folosește unde comportamentul ține de VERSIUNE: prețuri, configurația de gândire, plafoane de ieșire, liste admise
//     în BD sau în protocolul OCR (acolo trecerea pe altă versiune cere și migrare / protocol nou, nu doar codul de aici).
//  2. MODEL_* — modelul CURENT al familiei. Se folosește unde codul vrea „Sonnet-ul de azi”. Trecerea pe o versiune nouă =
//     ID nou + preț nou în PRET + valoarea de aici, după proba din scripts/modele_banc (compara_56.mjs).
//  3. PRET — $ / token pe versiune, cu treapta de preț acolo unde există (prag = tokeni de intrare pe cerere, peste = rata de
//     deasupra pragului). Doar tarifele care existau deja în repo; versiunile fără calcul de cost (Fable 5.1, Sonnet 4.5 datat)
//     nu au intrare — nu se inventează tarife.
//
// Rămășițe pe versiuni vechi (NU se schimbă aici, decizia e separată): Opus 5 fără versiune (ID.OPUS_5), Haiku 4.5 datat
// (ID.HAIKU_45_20251001), Sonnet 4.5 datat (ID.SONNET_45_20250929). Haiku 4.5 nedatat și Sonnet 5 fără versiune apar doar ca
// aliasuri / istoric (cereri vechi din browser, cozi, decizii deja plătite).

/** @type {Readonly<{SONNET_55: string, HAIKU_55: string, OPUS_55: string, FABLE_51: string, OPUS_5: string, SONNET_5: string, HAIKU_45: string, HAIKU_45_20251001: string, SONNET_45_20250929: string}>} */
export const ID = Object.freeze({
  SONNET_55: 'claude-sonnet-5-5',
  HAIKU_55: 'claude-haiku-5-5',
  OPUS_55: 'claude-opus-5-5',
  FABLE_51: 'claude-fable-5-1',
  // rămășițe / istoric
  OPUS_5: 'claude-opus-5',
  SONNET_5: 'claude-sonnet-5',
  HAIKU_45: 'claude-haiku-4-5',
  HAIKU_45_20251001: 'claude-haiku-4-5-20251001',
  SONNET_45_20250929: 'claude-sonnet-4-5-20250929',
})

// Modelul curent pe familie (22.12.2026: toate pe 5.5 / 5.1; Haiku nu are 5.6).
export const MODEL_SONNET = ID.SONNET_55
export const MODEL_HAIKU = ID.HAIKU_55
export const MODEL_OPUS = ID.OPUS_55
export const MODEL_FABLE = ID.FABLE_51

/** @typedef {{ in: number, out: number, prag?: number, peste?: { in: number, out: number } }} Pret */

// Valorile sunt exact cele care erau scrise în funcții până azi (2 / 1e6 = 2 $ pe 1M tokeni).
/** @type {Readonly<Record<string, Pret>>} */
export const PRET = Object.freeze({
  [ID.SONNET_55]: Object.freeze({ in: 2 / 1e6, out: 10 / 1e6 }),
  [ID.SONNET_5]: Object.freeze({ in: 2 / 1e6, out: 10 / 1e6 }),
  [ID.HAIKU_55]: Object.freeze({ in: 0.10 / 1e6, out: 0.50 / 1e6, prag: 100_000, peste: Object.freeze({ in: 0.50 / 1e6, out: 2.50 / 1e6 }) }),
  [ID.HAIKU_45]: Object.freeze({ in: 1 / 1e6, out: 5 / 1e6 }),
  [ID.HAIKU_45_20251001]: Object.freeze({ in: 1 / 1e6, out: 5 / 1e6 }),
  [ID.OPUS_5]: Object.freeze({ in: 5 / 1e6, out: 25 / 1e6 }),
  // Opus 5.5: tariful Opus 5 din repo (izo-ndt-citeste, „de confirmat de chat înainte de deploy”) — neschimbat aici.
  [ID.OPUS_55]: Object.freeze({ in: 5 / 1e6, out: 25 / 1e6 }),
})

/** Doar rata de bază (in / out), fără treaptă — pentru tabelele care nu foloseau treapta. Model fără preț = excepție. */
/** @param {string} model @returns {{ in: number, out: number }} */
export function tarifBaza(model) {
  const p = Object.hasOwn(PRET, model) ? PRET[model] : undefined
  if (!p) throw new Error('Model fara pret in modele.mjs: ' + model)
  return { in: p.in, out: p.out }
}
