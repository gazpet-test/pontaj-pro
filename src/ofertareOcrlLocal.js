// Ofertare — citirea LOCALĂ a documentelor scanate (OCR local implicit, migrarea 20270310a, Faza 2; deciziile owner-ului din 21.12.2026).
// Logica pură a ecranului (testată în ofertareOcrlLocal.test.js); componenta e în OfertareCitireLocala.jsx, pornirea în OfertareLicitatii.jsx.
// Regulile din BD (fn_ofertare_ocrl_porneste): plafonul verificării automate a diferențelor, pe licitație, între 0 și 50 USD, cel mult
// 2 zecimale (0 = citire locală fără verificare automată); îl aprobă cel care pornește (poarta pe cheltuială, verificată în BD).

export const PLAFON_IMPLICIT_USD = 25
export const PLAFON_MAX_USD = 50
export const COST_DIFERENTA_USD = 0.013   // ~0,012–0,014 USD pe o verificare, costul măsurat în coada de pe serverul AI (raportul F1)
export const ESTIMARE_DROBETA_USD = 25     // ~1.950 de diferențe cu cifre pe o licitație ca Drobeta (raportul F1)

// Funcția / tabelul nu există încă (migrarea neaplicată): PostgREST PGRST202 (funcție) / PGRST205 (tabel), Postgres 42883 / 42P01.
// Doar ACESTE coduri dovedesc lipsa; orice altă eroare e o eroare (L18), nu „lipsă”.
export const COD_LIPSA = ['PGRST202', '42883', 'PGRST205', '42P01']
export const esteLipsa = (error) => !!error && COD_LIPSA.includes(String(error.code ?? ''))

// Plafonul tastat de om → null (valid) sau mesajul. Strict, fără reparsare liberă (L17): 0–2 cifre întregi, virgulă SAU punct, ≤ 2 zecimale.
export function eroarePlafonOcrl(txt) {
  const s = String(txt ?? '').trim()
  if (!/^\d{1,2}([.,]\d{1,2})?$/.test(s)) return 'Plafon: un număr între 0 și 50, cu cel mult 2 zecimale (ex. 25 sau 12,50)'
  const v = Number(s.replace(',', '.'))
  if (!Number.isFinite(v) || v < 0 || v > PLAFON_MAX_USD) return `Plafon: între 0 și ${PLAFON_MAX_USD} USD`
  return null
}
// valoarea validată (apelantul cheamă întâi eroarePlafonOcrl); null pe text invalid
export const valoarePlafonOcrl = (txt) => (eroarePlafonOcrl(txt) ? null : Number(String(txt).trim().replace(',', '.')))

const usd = (x) => (Number.isFinite(Number(x)) ? Number(x).toLocaleString('ro-RO', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : '?')

// Rândul ofertare_ocrl_plafon → text scurt. null = încă nu există plafon pe licitație.
export function rezumatPlafon(p) {
  if (!p) return null
  return `plafon ${usd(p.plafon_usd)} USD · rezervat ${usd(p.rezervat_usd)} · consumat ${usd(p.consumat_usd)}` +
    (p.activ ? ' · verificarea automată e activă' : ' · verificarea automată e OPRITĂ')
}

// Textul dialogului de aprobare (window.prompt): ce se întâmplă, cât poate costa, ce s-a cheltuit deja pe licitație.
export function textDialogPlafon(plafonExistent) {
  const r = rezumatPlafon(plafonExistent)
  return [
    'Citirea documentelor pe server: PDF-urile cu text se citesc gratuit; SCANATELE se citesc local, pe serverul firmei, de doi cititori (gratuit).',
    `Diferențele dintre cele două citiri se verifică automat pe imagine: ~${String(COST_DIFERENTA_USD).replace('.', ',')} USD pe diferență; ` +
      `pe o licitație ca Drobeta ~${ESTIMARE_DROBETA_USD} USD pentru diferențele cu cifre, care se verifică primele; diferențele doar de text ` +
      'se verifică după ele și pot costa mai mult. Verificarea se oprește singură la plafon; ce rămâne nerezolvat merge la om.',
    r ? `Pe licitația asta deja: ${r}.` : 'Pe licitația asta nu s-a aprobat încă niciun plafon.',
    '',
    `Plafonul verificării automate pe licitație (USD, 0–${PLAFON_MAX_USD}; 0 = fără verificare automată, cifrele le confirmă omul):`,
  ].join('\n')
}

// Valoarea propusă în dialog: plafonul existent (dacă e) sau implicitul; niciodată sub ce s-a cheltuit / rezervat deja (BD ar refuza).
export function plafonPropus(plafonExistent) {
  if (!plafonExistent) return String(PLAFON_IMPLICIT_USD)
  const minim = (Number(plafonExistent.rezervat_usd) || 0) + (Number(plafonExistent.consumat_usd) || 0)
  const v = Math.max(Number(plafonExistent.plafon_usd) || 0, Math.ceil(minim * 100) / 100)
  return String(Math.min(v, PLAFON_MAX_USD)).replace('.', ',')
}

// Pornirea citirii pe server („Procesează” / „☁️ Pe server”): plafonul existent → dialogul (întreabă(text, propus) = window.prompt) →
// validarea → fn_ofertare_ocrl_porneste (BD: auth.uid() + poarta pe cheltuială + coada NAS pornită în aceeași tranzacție).
// Întoarce { rezultat: 'ok', plafon } | { rezultat: 'anulat', mesaj? } | { rezultat: 'eroare', mesaj } | { rezultat: 'lipsa' }.
// 'lipsa' DOAR pe codurile care dovedesc lipsa migrării (apelantul merge atunci pe drumul de până acum, cu avertisment); orice altă
// eroare = 'eroare' (nimic pornit, L18). Fără apel RPC dacă omul renunță sau tastează un plafon invalid.
export async function pornesteCitireLocala(supabase, licitatieId, intreaba) {
  let rp
  try {
    rp = await supabase.from('ofertare_ocrl_plafon').select('plafon_usd, rezervat_usd, consumat_usd, activ').eq('licitatie_id', licitatieId).maybeSingle()
  } catch (e) { rp = { data: null, error: { message: e?.message || 'eroare de rețea' } } }
  if (rp?.error) {
    if (esteLipsa(rp.error)) return { rezultat: 'lipsa' }
    return { rezultat: 'eroare', mesaj: `Nu pot citi plafonul verificării pe licitație: ${rp.error.message} — nu pornesc nimic.` }
  }
  const existent = rp?.data || null
  const txt = intreaba(textDialogPlafon(existent), plafonPropus(existent))
  if (txt == null) return { rezultat: 'anulat' }
  const err = eroarePlafonOcrl(txt)
  if (err) return { rezultat: 'anulat', mesaj: `${err} — citirea nu a pornit.` }
  const plafon = valoarePlafonOcrl(txt)
  let r
  try { r = await supabase.rpc('fn_ofertare_ocrl_porneste', { p_licitatie_id: licitatieId, p_plafon_usd: plafon }) }
  catch (e) { r = { data: null, error: { message: e?.message || 'eroare de rețea' } } }
  if (r?.error) {
    if (esteLipsa(r.error)) return { rezultat: 'lipsa' }
    return { rezultat: 'eroare', mesaj: `Nu am putut porni citirea pe server: ${r.error.message}` }
  }
  return { rezultat: 'ok', plafon }
}

// Cererile de citire locală
export const CERERE_VIE = ['ceruta', 'preluata']
export const STARE_CERERE = {
  ceruta:   { text: 'în coadă pe serverul AI', icon: '⏳' },
  preluata: { text: 'se citește', icon: '🖨️' },
  scrisa:   { text: 'text scris în document', icon: '✅' },
  esuata:   { text: 'eșuată', icon: '⚠️' },
  anulata:  { text: 'anulată', icon: '✖' },
  depasita: { text: 'depășită (documentul s-a schimbat)', icon: '↻' },
}
export const FAZA = { descarcare: 'descărcare', plan: 'pregătirea paginilor', citire: 'citire (doi cititori)', arbitraj: 'verificarea diferențelor',
  transcriere: 'pagini grele', scriere: 'scrierea textului' }
export const MAX_PRELUARI = 5        // ca în BD (preluari < 5): peste atât cererea nu se mai ia singură
export const TERMEN_FARA_SEMN_MS = 2 * 60 * 60 * 1000   // termenul unei preluări (2 h, prelungit de semnul de viață)

// O cerere vie „blocată” (de anulat de om). Preluată: DOAR când termenul preluării a expirat fără semn de viață (#1486 r9: a cincea preluare
// lucrează legitim până la termen — limita împiedică preluarea URMĂTOARE, nu o invalidează pe cea curentă). Cerută (nepreluată): când nu
// se mai poate prelua singură (5 preluări consumate).
export function cerereBlocata(c, acum = Date.now()) {
  if (!c || !CERERE_VIE.includes(c.stare)) return false
  if (c.stare === 'preluata') {
    const t = Date.parse(c.lease_pana || '')
    return Number.isFinite(t) && t < acum
  }
  return (Number(c.preluari) || 0) >= MAX_PRELUARI
}

// Ultima cerere pe document (id maxim) — Map(document_id → cerere)
export function ultimaPeDocument(cereri) {
  const m = new Map()
  for (const c of cereri || []) {
    if (c?.document_id == null) continue
    const v = m.get(c.document_id)
    if (!v || Number(c.id) > Number(v.id)) m.set(c.document_id, c)
  }
  return m
}

export function eticheteCerere(c, acum = Date.now()) {
  const s = STARE_CERERE[c?.stare] || { text: `stare necunoscută: ${c?.stare}`, icon: '?' }
  const parti = [`${s.icon} ${s.text}`]
  if (c?.stare === 'preluata' && c.faza) parti.push(FAZA[c.faza] || c.faza)
  if (c?.heartbeat_la && CERERE_VIE.includes(c.stare)) {
    const min = Math.max(0, Math.round((acum - Date.parse(c.heartbeat_la)) / 60000))
    if (Number.isFinite(min)) parti.push(`ultimul semn acum ${min} min`)
  }
  if (cerereBlocata(c, acum)) parti.push('BLOCATĂ — se poate anula')
  if (c?.stare === 'scrisa' && Array.isArray(c.pagini_necitite) && c.pagini_necitite.length) parti.push(`${c.pagini_necitite.length} pagini necitite`)
  if (['esuata', 'depasita', 'anulata'].includes(c?.stare) && c.motiv) parti.push(c.motiv)
  return parti.join(' · ')
}

// Toate cererile licitației, keyset pe id până la pagina GOALĂ (L23: PostgREST taie la 1000 de rânduri; nu ne bazăm pe length < pagina).
// Întoarce { ok:true, cereri } / { ok:false, lipsa:true } (tabelul nu există încă) / { ok:false, eroare }.
export const COL_CERERE = 'id, document_id, stare, faza, preluari, lease_pana, heartbeat_la, creat_la, terminat_la, pagini, pagini_necitite, critic, motiv'
export async function incarcaCereri(supabase, licitatieId, { pagina = 500, maxPagini = 200 } = {}) {
  const cereri = []
  let dupa = 0
  for (let i = 0; i < maxPagini; i++) {
    const { data, error } = await supabase.from('ofertare_ocrl_cereri').select(COL_CERERE)
      .eq('licitatie_id', licitatieId).gt('id', dupa).order('id', { ascending: true }).limit(pagina)
    if (error) return esteLipsa(error) ? { ok: false, lipsa: true } : { ok: false, eroare: error.message || String(error.code || 'eroare') }
    if (!data?.length) return { ok: true, cereri }
    cereri.push(...data.slice())   // pagina ≤ 500 rânduri: push e sigur (fără RangeError)
    dupa = Number(data[data.length - 1].id)
    if (!Number.isFinite(dupa)) return { ok: false, eroare: 'id invalid în cereri' }
  }
  return { ok: false, eroare: `prea multe pagini de cereri (> ${maxPagini * pagina})` }
}
