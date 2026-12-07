// TKT-2026-0402: poziția unui rând nou adăugat la finalul unui pachet de lansare.
// Pozițiile din pachet pot avea goluri (ex. pachetul 54: 315 rânduri cu poziții până la 346), deci „numărul de rânduri + 1”
// cade peste o poziție existentă. Triggerul de inserare (fn_executie_tevi_renumber) împinge atunci rândurile de la acea
// poziție în jos, iar rândul nou ajunge la mijlocul listei: la prima reîncărcare „urcă” câteva rânduri.
// Corect: cea mai mare poziție din pachet + 1. Se citește din BD (alt utilizator poate fi adăugat între timp)
// și se compară cu lista din ecran; o eroare de citire oprește adăugarea (nu ghicim o poziție).

/** Cea mai mare poziție numerică dintr-o listă de rânduri (0 dacă nu există). */
export function pozitieMaxima(randuri) {
  let max = 0
  for (const r of randuri || []) {
    const p = Number(r?.poz_in_pachet)
    if (r?.poz_in_pachet != null && Number.isFinite(p) && p > max) max = p
  }
  return max
}

/**
 * Poziția pentru un rând nou pus la finalul pachetului.
 * @returns {Promise<{ ok: true, poz: number } | { ok: false, eroare: string }>}
 */
export async function pozitieRandNou(supabase, pachetId, randuriLocale) {
  const { data, error } = await supabase
    .from('executie_tevi')
    .select('poz_in_pachet')
    .eq('pachet_id', pachetId)
    .order('poz_in_pachet', { ascending: false })
    .limit(1)
  if (error) return { ok: false, eroare: error.message || String(error) }
  return { ok: true, poz: Math.max(pozitieMaxima(data), pozitieMaxima(randuriLocale)) + 1 }
}
