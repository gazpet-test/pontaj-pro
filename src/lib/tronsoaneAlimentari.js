// Logistica / alimentări — TRONSONUL (decizia owner-ului 08.12.2026): consumul de motorină văzut și pe tronson, nu doar pe șantier.
// Sursa tronsoanelor = fn_tronsoane_santier(NULL) din BD (o singură definiție, L19: tronsoanele proiectului șantierului, DOAR la șantierele al
// căror proiect are cel puțin 2 tronsoane). Pe alimentare: tronson_id (ales) sau tronson_nu_stiu (= „nu știu”); nimic pe un șantier cu
// tronsoane = „necompletat”. Ambele „nu știu” și „necompletat” rămân vizibile separat în liste și rapoarte (L18: necunoscut ≠ 0).
// Cât migrarea nu e aplicată (funcția / vederea / coloanele lipsesc), ecranul ascunde tot ce ține de tronson; o eroare de rețea NU e „lipsă”.

/** Codurile de eroare care înseamnă „obiectul nu există încă în BD” (migrarea neaplicată), nu „citirea a picat”. */
const CODURI_LIPSA = new Set(['PGRST202', '42883', '42P01', 'PGRST205', '42703', 'PGRST200', 'PGRST204'])
export const eLipsaInBd = err => !!err && CODURI_LIPSA.has(String(err.code || ''))

/** Plafonul de rânduri al serverului (max-rows = 1000): un răspuns care îl atinge nu se poate dovedi complet (L23). */
export const PLAFON_RANDURI = 1000
const idValid = x => Number.isSafeInteger(Number(x)) && Number(x) > 0

/**
 * Tronsoanele tuturor șantierelor cu cel puțin 2 tronsoane. Mai multe șantiere pot fi ale ACELUIAȘI proiect (sites.proiect_id), deci același
 * tronson apare o dată pentru fiecare șantier: identitatea unui rând = (tronson_id, site_id). Citire keyset pe cheia COMPUSĂ, ordine totală
 * (tronson_id, site_id), până la pagina goală (L23; r2, Jakarinos r1: un cursor doar pe tronson_id sărea perechile rămase pe pagina următoare).
 * Întoarce { stare: 'ok', harta: Map(tronson_id → { id, cod, denumire, ordine }), peSantier: Map(site_id → [tronson…] în ordine),
 * santiere: Set(site_id) } | { stare: 'lipsa' }. Orice altă eroare se aruncă (apelantul o arată; nu devine „fără tronsoane” — L18).
 */
export async function citesteTronsoane(supabase, pas = PLAFON_RANDURI) {
  const tot = []
  for (let ultim = null; ;) {
    let q = supabase.rpc('fn_tronsoane_santier', { p_site_id: null })
    if (ultim) q = q.or(`tronson_id.gt.${ultim.t},and(tronson_id.eq.${ultim.t},site_id.gt.${ultim.s})`)
    const { data, error } = await q.order('tronson_id', { ascending: true }).order('site_id', { ascending: true }).limit(pas)
    if (error) { if (eLipsaInBd(error)) return { stare: 'lipsa' }; throw error }
    if (!Array.isArray(data)) throw new Error('tronsoane: răspuns neașteptat')
    if (!data.length) break
    for (const r of data) tot.push(r)
    const u = { t: Number(data[data.length - 1].tronson_id), s: Number(data[data.length - 1].site_id) }
    if (!idValid(u.t) || !idValid(u.s) || (ultim && !(u.t > ultim.t || (u.t === ultim.t && u.s > ultim.s)))) throw new Error('tronsoane: cheie lipsă sau neordonată')
    ultim = u
  }
  const harta = new Map(), peSantier = new Map(), vazute = new Set()
  for (const r of tot) {
    const id = Number(r.tronson_id), site = Number(r.site_id)
    if (!idValid(id) || !idValid(site)) throw new Error('tronsoane: rând fără id / șantier')
    if (vazute.has(`${id}|${site}`)) throw new Error('tronsoane: pereche (tronson, șantier) dublă')
    vazute.add(`${id}|${site}`)
    if (!harta.has(id)) harta.set(id, { id, cod: typeof r.cod === 'string' ? r.cod : '', denumire: typeof r.denumire === 'string' ? r.denumire : '', ordine: Number(r.ordine) || 0 })
    if (!peSantier.has(site)) peSantier.set(site, [])
    peSantier.get(site).push(harta.get(id))
  }
  for (const l of peSantier.values()) l.sort(ordineTronsoane)
  return { stare: 'ok', harta, peSantier, santiere: new Set(peSantier.keys()) }
}

/** „cod — denumire” (sau ce există; un id fără rând = „tronson #id”, ex. tronson șters sau din alt proiect decât cele vizibile). */
export function numeTronson(harta, id) {
  const t = harta?.get(Number(id))
  if (!t) return `tronson #${id}`
  const cod = (t.cod || '').trim(), den = (t.denumire || '').trim()
  return cod && den && cod !== den ? `${cod} — ${den}` : (cod || den || `tronson #${id}`)
}

/** Ordinea tronsoanelor într-un șantier: ordine, cod, id. */
export const ordineTronsoane = (a, b) => (a.ordine - b.ordine) || String(a.cod).localeCompare(String(b.cod), 'ro', { numeric: true }) || (a.id - b.id)

/**
 * Starea tronsonului unei alimentări (rândul din logistica_alimentari, cu tronson_id / tronson_nu_stiu / site_id):
 * 'tronson' (ales) | 'nu_stiu' | 'necompletat' (șantier cu tronsoane, nimic ales) | 'nu_se_aplica' (șantier fără tronsoane / fără șantier).
 */
export function stareTronson(a, santiereCuTronsoane) {
  if (a?.tronson_id != null) return 'tronson'
  if (a?.tronson_nu_stiu === true) return 'nu_stiu'
  if (a?.site_id != null && santiereCuTronsoane?.has(Number(a.site_id))) return 'necompletat'
  return 'nu_se_aplica'
}

/** Textul coloanei „Tronson” din lista de alimentări. */
export function textTronson(a, info) {
  const s = stareTronson(a, info?.santiere)
  if (s === 'tronson') return numeTronson(info?.harta, a.tronson_id)
  if (s === 'nu_stiu') return 'nu știu'
  if (s === 'necompletat') return 'necompletat'
  return ''
}

export const FILTRU_TOATE = 'Toate'
export const FILTRU_NU_STIU = 'nu_stiu'
export const FILTRU_NECOMPLETAT = 'necompletat'
/** Filtrul de tronson pe lista de alimentări: 'Toate' | 'nu_stiu' | 'necompletat' | '<tronson_id>'. */
export function potrivesteFiltruTronson(a, filtru, info) {
  if (!filtru || filtru === FILTRU_TOATE) return true
  const s = stareTronson(a, info?.santiere)
  if (filtru === FILTRU_NU_STIU) return s === 'nu_stiu'
  if (filtru === FILTRU_NECOMPLETAT) return s === 'necompletat'
  return s === 'tronson' && String(a.tronson_id) === String(filtru)
}

/**
 * Opțiunile filtrului de tronson: o opțiune pe tronson (id unic), cu toate șantierele lui (un proiect poate avea mai multe șantiere),
 * ordonate după primul șantier, apoi ordinea tronsonului. sites = [{ id, name }].
 */
export function optiuniFiltruTronson(info, sites) {
  if (!info?.peSantier) return []
  const numeSite = id => (sites || []).find(s => Number(s.id) === id)?.name || `Șantier #${id}`
  const santierePeTronson = new Map()
  for (const [site, lista] of info.peSantier) for (const t of lista) {
    if (!santierePeTronson.has(t.id)) santierePeTronson.set(t.id, [])
    santierePeTronson.get(t.id).push(numeSite(site))
  }
  return [...santierePeTronson.entries()].map(([id, nume]) => {
    nume.sort((a, b) => a.localeCompare(b, 'ro'))
    return { value: String(id), primul: nume[0], t: info.harta.get(id), label: `${nume.join(', ')} · ${numeTronson(info.harta, id)}` }
  }).sort((a, b) => a.primul.localeCompare(b.primul, 'ro') || ordineTronsoane(a.t, b.t)).map(({ value, label }) => ({ value, label }))
}

// ── Importul fișei gestionarului: coloana opțională „Tronson”──────────────────────────────────────────────────────────────────────────────
/** Cheia de potrivire: fără spațiile de la capete, litere mici (potrivire EXACTĂ pe cheie, nu subșir — L11 / L13). */
export const cheieTronson = s => String(s ?? '').trim().toLowerCase()
/** „nu știu” scris în fișă (cu sau fără diacritice, ş / ș, spații multiple între cuvinte): ancorat, nu subșir (L13). */
export function eNuStiu(s) {
  const k = cheieTronson(s).normalize('NFD').replace(/\p{M}/gu, '').replace(/[ \t]+/g, ' ')
  return /^nu stiu$/.test(k)
}

/**
 * Valoarea din coloana „Tronson” a unui rând, pentru șantierul rândului (siteId; null = fără șantier):
 *   { stare: 'gol' }                            — celula goală: nimic (pe un șantier cu tronsoane rândul rămâne „necompletat”)
 *   { stare: 'nu_stiu' }                        — „nu știu” pe un șantier cu tronsoane (pe unul fără: 'gol', câmpul nu se aplică)
 *   { stare: 'ok', id }                         — exact un tronson al șantierului are codul SAU denumirea egală cu valoarea
 *   { stare: 'nepotrivit' | 'ambiguu' | 'fara_tronsoane' }  — rândul NU se importă (L12: se raportează, nu dispare și nu se ghicește)
 * info = rezultatul lui citesteTronsoane ({ harta, santiere }).
 */
export function potrivesteTronsonFisa(valoare, siteId, info) {
  const k = cheieTronson(valoare)
  if (!k) return { stare: 'gol' }
  const areTronsoane = siteId != null && info?.santiere?.has(Number(siteId))
  if (eNuStiu(valoare)) return areTronsoane ? { stare: 'nu_stiu' } : { stare: 'gol' }
  if (!areTronsoane) return { stare: 'fara_tronsoane' }
  const ids = []
  for (const t of info.peSantier?.get(Number(siteId)) || []) {
    if (cheieTronson(t.cod) === k || cheieTronson(t.denumire) === k) ids.push(t.id)
  }
  if (ids.length === 1) return { stare: 'ok', id: ids[0] }
  return { stare: ids.length > 1 ? 'ambiguu' : 'nepotrivit' }
}

const MOTIV = {
  nepotrivit: 'tronsonul nu există pe șantierul rândului',
  ambiguu: 'denumirea se potrivește cu mai multe tronsoane',
  fara_tronsoane: 'șantierul rândului nu are tronsoane (sau rândul n-are șantier)',
  indisponibil: 'tronsoanele nu sunt încă disponibile în ERP',
}

/**
 * Aplică tronsonul pe rândurile fișei (r.tronson_text = celula, r.site_id = șantierul potrivit). Întoarce
 * { randuri, respinse } — randuri = de importat; respinse = [{ rand, motiv }] (NU se importă, apar în mesajul final).
 * Câmpurile tronson_id / tronson_nu_stiu se pun pe TOATE rândurile doar dacă măcar un rând are tronson / „nu știu” (inserarea în lot pune
 * NULL pe câmpurile lipsă — tronson_nu_stiu e NOT NULL); altfel nu se pun deloc (importul merge și cu migrarea neaplicată).
 * info = null → coloana are valori, dar tronsoanele nu pot fi citite (migrarea neaplicată): rândurile cu valoare sunt respinse.
 */
export function aplicaTronsonFisa(randuri, info) {
  const respinse = [], bune = []
  for (const r of randuri || []) {
    if (!cheieTronson(r.tronson_text)) { bune.push({ r, p: { stare: 'gol' } }); continue }
    const p = info ? potrivesteTronsonFisa(r.tronson_text, r.site_id, info) : { stare: 'indisponibil' }
    if (p.stare === 'gol' || p.stare === 'nu_stiu' || p.stare === 'ok') bune.push({ r, p })
    else respinse.push({ rand: r, motiv: MOTIV[p.stare] || p.stare })
  }
  const cuTronson = bune.some(x => x.p.stare !== 'gol')
  const randuriOut = bune.map(({ r, p }) => {
    const { tronson_text, ...rest } = r
    if (!cuTronson) return rest
    return { ...rest, tronson_id: p.stare === 'ok' ? p.id : null, tronson_nu_stiu: p.stare === 'nu_stiu' }
  })
  return { randuri: randuriOut, respinse }
}

/** Textul pentru rândurile respinse din cauza tronsonului (primele 5), pentru mesajul final al importului. */
export function textRespinseTronson(respinse) {
  if (!respinse?.length) return null
  const lista = respinse.slice(0, 5).map(x => `${x.rand.data_alimentare} · ${x.rand.activ_label} · „${String(x.rand.tronson_text).trim()}”: ${x.motiv}`).join('; ')
  return `${respinse.length} rânduri NEimportate din cauza tronsonului (${lista}${respinse.length > 5 ? ` … +${respinse.length - 5}` : ''})`
}

// ── Raportul „Litri pe tronson / lună” (vederea v_logistica_litri_tronson_luna) ─────────────────────────────────────────────────────────────
/** Prima zi a lunii 'AAAA-LL' → 'AAAA-LL-01'; altă formă = null. */
export function lunaLaData(luna) {
  const m = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(String(luna || ''))
  return m ? `${m[1]}-${m[2]}-01` : null
}

/**
 * Rândurile vederii pentru o lună (și opțional un șantier). { stare: 'ok', randuri } | { stare: 'lipsa' }; eroarea se aruncă (L18).
 * Rândurile sunt agregate (șantier × tronson × stare): un răspuns care atinge plafonul serverului = eroare vizibilă, nu raport trunchiat (L23).
 */
export async function citesteLitriTronsonLuna(supabase, luna, siteId) {
  const data0 = lunaLaData(luna)
  if (!data0) throw new Error('luna invalidă')
  let q = supabase.from('v_logistica_litri_tronson_luna').select('luna, site_id, tronson_id, stare, litri, nr_alimentari').eq('luna', data0)
  if (siteId != null) q = q.eq('site_id', siteId)
  const { data, error } = await q.order('site_id', { ascending: true }).limit(PLAFON_RANDURI)
  if (error) { if (eLipsaInBd(error)) return { stare: 'lipsa' }; throw error }
  if (!Array.isArray(data)) throw new Error('raport: răspuns neașteptat')
  if (data.length >= PLAFON_RANDURI) throw new Error(`raport: ${data.length} rânduri (plafonul serverului) — alege un singur șantier`)
  return { stare: 'ok', randuri: data }
}

const STARI_RAPORT = ['tronson', 'nu_stiu', 'necompletat']
/**
 * Grupează raportul pe șantier: [{ site_id, nume, randuri: [{ cheie, eticheta, stare, litri, nr }], totalLitri, totalNr }].
 * Rândurile „nu știu” și „necompletat” rămân separate (nu se adună la un tronson și nu devin 0). O stare necunoscută / litri nenumerici
 * = eroare (nu se ignoră tacit — L12 / L18). sites = [{ id, name }] pentru nume.
 */
export function grupeazaRaportTronson(randuri, harta, sites) {
  const peSantier = new Map()
  for (const r of randuri || []) {
    if (!STARI_RAPORT.includes(r.stare)) throw new Error(`raport: stare necunoscută „${r.stare}”`)
    // r3 (Jakarinos r2 P2): lipsa valorii (null / '' / spații) e eroare, nu 0 — Number(null) și Number('') dau 0 (L18)
    const gol = v => v == null || (typeof v === 'string' && !/[^\s]/.test(v)) || typeof v === 'boolean'
    if (gol(r.litri) || gol(r.nr_alimentari)) throw new Error('raport: litri / număr lipsă')
    const litri = Number(r.litri), nr = Number(r.nr_alimentari)
    if (!Number.isFinite(litri) || !Number.isInteger(nr)) throw new Error('raport: litri / număr nevalid')
    if (r.stare === 'tronson' && r.tronson_id == null) throw new Error('raport: rând de tronson fără tronson')
    const site = Number(r.site_id)
    if (!peSantier.has(site)) peSantier.set(site, [])
    peSantier.get(site).push({
      cheie: r.stare === 'tronson' ? `t${r.tronson_id}` : r.stare,
      eticheta: r.stare === 'tronson' ? numeTronson(harta, r.tronson_id) : r.stare === 'nu_stiu' ? 'Nu știu' : 'Necompletat',   // „nu știu” vine din QR sau din fișă (r3)
      stare: r.stare, tronsonId: r.tronson_id == null ? null : Number(r.tronson_id), litri, nr,
    })
  }
  const ordineStare = { tronson: 0, nu_stiu: 1, necompletat: 2 }
  const numeSite = id => (sites || []).find(s => Number(s.id) === id)?.name || (Number.isFinite(id) ? `Șantier #${id}` : 'Fără șantier')
  return [...peSantier.entries()].map(([site_id, rs]) => {
    rs.sort((a, b) => (ordineStare[a.stare] - ordineStare[b.stare])
      || (a.stare === 'tronson' ? ordineTronsoane(harta?.get(a.tronsonId) || { ordine: 0, cod: a.eticheta, id: a.tronsonId }, harta?.get(b.tronsonId) || { ordine: 0, cod: b.eticheta, id: b.tronsonId }) : 0))
    return { site_id, nume: numeSite(site_id), randuri: rs,
      totalLitri: Math.round(rs.reduce((s, x) => s + x.litri, 0) * 100) / 100, totalNr: rs.reduce((s, x) => s + x.nr, 0) }
  }).sort((a, b) => a.nume.localeCompare(b.nume, 'ro'))
}
