// Costul apelurilor AI ale generatorului (L22): rezervarea MAXIMĂ înaintea apelului și costul real din `usage` după el.
// Doar modele cu tarif CUNOSCUT în repo: alt model = refuz la pornirea workerului (rezervarea trebuie făcută la tariful corect).
//   - Opus 5.5: 4 / 20 $ pe 1M tokeni — tariful public Anthropic pentru claude-opus-5-5 (verificat 09.12.2026); izo-ndt-citeste are încă 5 / 25
//     (supraestimare, direcția sigură) — se corectează acolo separat;
//   - Sonnet 5.5: 2 / 10 $ pe 1M (= PRETURI_HAIKU din supabase/functions/_shared/haiku55.ts).
// Prompt caching: scrierea în cache costă 1,25 × intrarea, citirea 0,1 × (aceeași regulă ca costApel din _shared/haiku55.ts; paritatea e testată).
// Citirea din cache costă de fapt 0,05 × la Opus / Sonnet 5.5 — 0,1 × o supraestimează, deci rezervarea și plafonul rămân de partea sigură.
// Modelul cel mai capabil al spec-ului (Fable) NU e în listă: tariful lui nu e în repo — se adaugă după confirmare, cu test.

export const PRETURI = Object.freeze({
  'claude-opus-5-5': Object.freeze({ in: 4 / 1e6, out: 20 / 1e6 }),
  'claude-sonnet-5-5': Object.freeze({ in: 2 / 1e6, out: 10 / 1e6 }),
})
export const MODEL_IMPLICIT = 'claude-opus-5-5'
export const FACTOR_SCRIERE_CACHE = 1.25
export const FACTOR_CITIRE_CACHE = 0.1
// tokenii unei cereri ≤ octeții ei UTF-8 + partea ascunsă a uneltelor (preambulul de tool use al API-ului) — plafon prudent
export const TOKENI_ASCUNSI = 4000
// plafonul unui singur apel: 2 $ (decizia owner-ului 09.12.2026 — o cerere nu poate consuma plafonul lunar al cheii de 16 $ dintr-un apel).
// CHECK-ul rezervat_usd din BD rămâne > 0 și ≤ 5 $ (limita de siguranță a schemei); codul e mai strict. La Opus 5.5 (4 / 20 $) cu max_tokens
// 32000, 2 $ lasă ~268 KB de cerere socotită pe OCTEȚI — sau ~272k tokeni NUMĂRAȚI (count_tokens, decizia owner-ului 10.12.2026: costul exact înaintea
// apelului, plafonul rămâne 2 $). Peste, generarea se oprește cu „context_prea_mare”, înaintea oricărei rezervări.
export const MAX_APEL_USD = 2
// marja peste numărătoarea API-ului (count_tokens e o estimare care poate diferi puțin de facturare): +5 % + 1000 de tokeni
export const MARJA_NUMARARE = 1.05
export const TOKENI_MARJA = 1000
// plafonul unei CERERI, ținut de worker (decizia owner-ului 09.12.2026, varianta A): consumat + rezervat + apelul următor ≤ min(plafonul din BD, 10 $) (ridicat de la 5 $ la 10.12.2026, migrarea 20270218a).
// BD are implicit 25 $ (20270214a) până la migrarea etapei 4; plafonul din BD rămâne poarta lui w_rezerva, acesta e o limită în plus, mai strictă.
export const PLAFON_CERERE_USD = 10

const intregNenegativ = x => Number.isInteger(x) && x >= 0

export function pretModel(model) {
  const p = PRETURI[model]
  if (!p) throw new Error(`model fără tarif cunoscut: ${JSON.stringify(model)} (permise: ${Object.keys(PRETURI).join(', ')})`)
  return p
}

// Costul REAL din `usage` (dolari, 6 zecimale). Usage lipsă sau cu câmpuri invalide = null = cost NECUNOSCUT (L22: nu se ghicește).
export function costDinUsage(model, u) {
  const p = pretModel(model)
  if (!u || typeof u !== 'object') return null
  const tin = u.input_tokens, tout = u.output_tokens
  const cr = u.cache_read_input_tokens ?? 0, cw = u.cache_creation_input_tokens ?? 0
  if (![tin, tout, cr, cw].every(intregNenegativ)) return null
  return rotunjesteSus(tin * p.in + cr * p.in * FACTOR_CITIRE_CACHE + cw * p.in * FACTOR_SCRIERE_CACHE + tout * p.out)
}

// Rezervarea maximă: toată intrarea socotită la prețul de SCRIERE în cache (cel mai scump) + toată ieșirea permisă (max_tokens).
export function rezervaMaxima(model, octetiCerere, maxTokens) {
  const p = pretModel(model)
  if (!intregNenegativ(octetiCerere) || !(Number.isInteger(maxTokens) && maxTokens > 0)) throw new Error('rezervaMaxima: argumente invalide')
  return rotunjesteSus((octetiCerere + TOKENI_ASCUNSI) * p.in * FACTOR_SCRIERE_CACHE + maxTokens * p.out)
}

// Rezervarea din tokenii NUMĂRAȚI de API (count_tokens): aceeași regulă (intrarea la prețul scrierii în cache + toată ieșirea permisă), cu marja de mai sus.
// Nici numărătoarea, nici octeții nu sunt limite GARANTATE (ambele sunt ipoteze declarate, spec §6): generatorul ia MINIMUL și verifică după apel numărătoarea.
export function rezervaDinTokeni(model, tokeniNumarati, maxTokens) {
  const p = pretModel(model)
  if (!(Number.isInteger(tokeniNumarati) && tokeniNumarati > 0) || !(Number.isInteger(maxTokens) && maxTokens > 0)) throw new Error('rezervaDinTokeni: argumente invalide')
  return rotunjesteSus((Math.ceil(tokeniNumarati * MARJA_NUMARARE) + TOKENI_MARJA) * p.in * FACTOR_SCRIERE_CACHE + maxTokens * p.out)
}

// 6 zecimale (numeric(12,6) în BD), rotunjit în SUS: rezervarea nu poate ieși mai mică decât calculul
export function rotunjesteSus(x) {
  if (!Number.isFinite(x) || x < 0) throw new Error('cost invalid: ' + x)
  return Math.ceil(Math.round(x * 1e9) / 1e3) / 1e6
}
