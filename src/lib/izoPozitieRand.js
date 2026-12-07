// TKT-2026-0402: poziția unui rând nou adăugat la finalul unui pachet de lansare.
// Pozițiile din pachet pot avea goluri (ex. pachetul 54: 315 rânduri cu poziții până la 346), deci „numărul de rânduri + 1”
// cade peste o poziție existentă. Triggerul de inserare (fn_executie_tevi_renumber) împinge atunci rândurile de la acea
// poziție în jos, iar rândul nou ajunge la mijlocul listei: la prima reîncărcare „urcă” câteva rânduri.
// Corect: cea mai mare poziție din pachet + 1. Se citește din BD (alt utilizator poate fi adăugat între timp)
// și se compară cu lista din ecran; o eroare de citire oprește adăugarea (nu ghicim o poziție).
//
// Limită cunoscută (Jakarinos #1300 r1 P1): citirea maximului și inserarea NU sunt atomice. Dacă alt utilizator
// inserează în același pachet exact între ele, triggerul poate împinge rândul lui după al nostru. Garanția completă
// = alocare + inserare într-o singură funcție din BD (schemă, în afara unui tichet de ecran). Până atunci cursa se
// DETECTEAZĂ după inserare (laFinal=false) și omul e anunțat; ecranul arată ordinea reală din BD, nu una presupusă.

/** Cea mai mare poziție numerică dintr-o listă de rânduri (0 dacă nu există). */
export function pozitieMaxima(randuri) {
  let max = 0
  for (const r of randuri || []) {
    const p = Number(r?.poz_in_pachet)
    if (r?.poz_in_pachet != null && Number.isFinite(p) && p > max) max = p
  }
  return max
}

async function maximDinBd(supabase, pachetId) {
  const { data, error } = await supabase
    .from('executie_tevi')
    .select('poz_in_pachet')
    .eq('pachet_id', pachetId)
    .order('poz_in_pachet', { ascending: false })
    .limit(1)
  if (error) return { ok: false, eroare: error.message || String(error) }
  return { ok: true, max: pozitieMaxima(data) }
}

/**
 * Poziția pentru un rând nou pus la finalul pachetului.
 * @returns {Promise<{ ok: true, poz: number } | { ok: false, eroare: string }>}
 */
export async function pozitieRandNou(supabase, pachetId, randuriLocale) {
  const m = await maximDinBd(supabase, pachetId)
  if (!m.ok) return m
  return { ok: true, poz: Math.max(m.max, pozitieMaxima(randuriLocale)) + 1 }
}

/**
 * Adaugă un rând la finalul pachetului.
 * eValid(): ecranul e încă deschis pe ACELAȘI pachet (verificat înainte de inserare; după = doar pentru ecran).
 * @returns {Promise<
 *   { stare: 'eroare', eroare: string } |          // nimic scris
 *   { stare: 'abandonat' } |                        // ecranul s-a închis / alt pachet înainte de inserare: nimic scris
 *   { stare: 'adaugat', rand, laFinal: boolean|null, ecranValid: boolean }   // scris; laFinal null = verificarea n-a mers
 * >}
 */
export async function adaugaRandLaFinal(supabase, { pachetId, randuriLocale, payload, eValid }) {
  const poz = await pozitieRandNou(supabase, pachetId, randuriLocale)
  if (!eValid()) return { stare: 'abandonat' }
  if (!poz.ok) return { stare: 'eroare', eroare: poz.eroare }
  const { data, error } = await supabase
    .from('executie_tevi').insert({ ...payload, pachet_id: pachetId, poz_in_pachet: poz.poz }).select().single()
  if (error) return { stare: 'eroare', eroare: error.message || String(error) }
  // cursa de la „Limită cunoscută”: a inserat altcineva după noi → avem rânduri cu poziție mai mare
  const dupa = await maximDinBd(supabase, pachetId)
  const laFinal = dupa.ok ? dupa.max <= Number(data.poz_in_pachet) : null
  return { stare: 'adaugat', rand: data, laFinal, ecranValid: eValid() }
}
