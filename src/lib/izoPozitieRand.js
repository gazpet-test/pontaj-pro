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
 * Refuz SIGUR (nimic scris) doar pentru clasele SQLSTATE în care instrucțiunea a fost respinsă înainte / în locul
 * scrierii: 22 (date nevalide), 23 (integritate), 28 (autentificare), 42 (acces / sintaxă, inclusiv RLS 42501),
 * P0 (RAISE din trigger, ex. garda fluxului). Orice altceva = rezultat NECUNOSCUT (L05): rețea, timeout, 08xxx,
 * 40003 / 08007 („completare necunoscută”), PGRST (ex. PGRST116 după un INSERT reușit, dar rândul ascuns la
 * citire) — rândul poate fi deja scris: nu se repetă orbește, se reconciliază (Jak #1300 r4).
 */
export function refuzSigur(error) {
  return /^(22|23|28|42|P0)[0-9A-Z]{3}$/.test(String(error?.code || ''))
}

/**
 * Adaugă un rând la finalul pachetului.
 * eValid(): ecranul e încă deschis pe ACELAȘI pachet (verificat înainte de inserare; după = doar pentru ecran).
 * @returns {Promise<
 *   { stare: 'eroare', eroare: string } |          // refuz sigur: nimic scris
 *   { stare: 'necunoscut', eroare: string } |      // răspuns pierdut după trimitere: poate fi scris → reconciliere, nu repetare
 *   { stare: 'abandonat' } |                        // ecranul s-a închis / alt pachet înainte de inserare: nimic scris
 *   { stare: 'adaugat', rand, laFinal: boolean|null, ecranValid: boolean }   // scris; laFinal null = verificarea n-a mers
 * >}
 */
export async function adaugaRandLaFinal(supabase, { pachetId, randuriLocale, payload, eValid }) {
  const poz = await pozitieRandNou(supabase, pachetId, randuriLocale)
  if (!eValid()) return { stare: 'abandonat' }
  if (!poz.ok) return { stare: 'eroare', eroare: poz.eroare }
  let rez
  try {
    rez = await supabase
      .from('executie_tevi').insert({ ...payload, pachet_id: pachetId, poz_in_pachet: poz.poz }).select().single()
  } catch (e) { return { stare: 'necunoscut', eroare: e?.message || String(e) } }
  const { data, error } = rez
  if (error) return refuzSigur(error)
    ? { stare: 'eroare', eroare: error.message || String(error) }
    : { stare: 'necunoscut', eroare: error.message || String(error) }
  // cursa de la „Limită cunoscută”: a inserat altcineva după noi → avem rânduri cu poziție mai mare
  const dupa = await maximDinBd(supabase, pachetId)
  const laFinal = dupa.ok ? dupa.max <= Number(data.poz_in_pachet) : null
  return { stare: 'adaugat', rand: data, laFinal, ecranValid: eValid() }
}

/**
 * Rândurile pachetului, în ordinea din BD, dintr-o SINGURĂ cerere (rândurile + numărul lor = aceeași tranzacție,
 * deci un instantaneu consistent). { ok, data } sau { ok:false, eroare }.
 * Paginarea (offset sau keyset) nu e instantaneu: un pachet modificat între pagini poate da o listă care pare completă,
 * dar nu e (Jak #1300 r3–r5). De aceea, peste plafonul unei cereri (1000 rânduri; azi max ~350 pe pachet) lista NU
 * se mai declară completă: ok:false → omul reîncarcă pagina (încărcarea normală a editorului).
 */
export async function citesteRandurilePachetului(supabase, pachetId, plafon = 1000) {
  const { data, error, count } = await supabase
    .from('executie_tevi').select('*', { count: 'exact' })
    .eq('pachet_id', pachetId).order('poz_in_pachet').order('id')
    .range(0, plafon - 1)
  if (error) return { ok: false, eroare: error.message || String(error) }
  if (count == null) return { ok: false, eroare: 'serverul nu a raportat numărul de rânduri' }
  const n = data?.length || 0
  if (count !== n) return { ok: false, eroare: count > n ? `pachetul are ${count} rânduri, peste o singură citire` : 'listă inconsecventă' }
  return { ok: true, data: data || [] }
}

/**
 * Mesajul după o adăugare reușită (Jak #1300 r2): succes DOAR dacă ordinea e verificată și lista recitită.
 * Rândul e deja scris în toate cazurile: textul nu cere repetarea adăugării, ci reîncărcarea listei.
 */
export function mesajAdaugare({ tip_rand, poz, laFinal, listaOk, necunoscut = false }) {
  if (necunoscut) return { tip: 'avertisment', text: `Conexiunea s-a întrerupt la adăugarea rândului ${tip_rand}: nu știm dacă s-a salvat. ${listaOk ? 'Am reîncărcat lista: verifică dacă apare la final' : 'Reîncarcă pagina și verifică dacă apare la final'} ÎNAINTE să-l adaugi din nou.` }
  if (!listaOk) return { tip: 'avertisment', text: `Rând ${tip_rand} adăugat (poziția ${poz}), dar lista nu s-a putut reîncărca: reîncarcă pagina ca să-l vezi la locul lui. NU îl adăuga din nou.` }
  if (laFinal === false) return { tip: 'avertisment', text: `Rând ${tip_rand} adăugat pe poziția ${poz}, dar altcineva a adăugat rânduri în același timp în acest pachet: verifică ordinea.` }
  if (laFinal == null) return { tip: 'avertisment', text: `Rând ${tip_rand} adăugat pe poziția ${poz}; nu am putut verifica dacă a ajuns ultimul: verifică ordinea în listă.` }
  return { tip: 'succes', text: `Rând ${tip_rand} adăugat` }
}
