// ════════════════════════════════════════════════════════════════
// ctcArhivaMemorie.js — TKT-2026-0424: CTC → Arhivă comenzi, „unde am rămas” și filtrul pe proiect.
// Memoria stă DOAR în browserul de pe calculatorul respectiv (localStorage), pe UTILIZATOR + proiect (`_proiectCheie`):
// lista id-urilor de documente puse deja într-un „ZIP calitate” (nu o dată: un document încărcat ulterior, cu dată veche,
// tot apare ca nou). Fără utilizator cunoscut nu se citește și nu se scrie nimic. JSON stricat / storage indisponibil
// = „nimic descărcat”, fără eroare. Nimic în BD. Testat în ctcArhivaMemorie.test.js.
// ════════════════════════════════════════════════════════════════

const PREFIX_DESCARCATE = 'ctc_arhiva_calitate_descarcate_v1'
const PREFIX_PROIECT = 'ctc_arhiva_filtru_proiect_v1'
export const TOATE_PROIECTELE = 'toate'

const textNevid = v => typeof v === 'string' && v.trim() !== ''
// identitatea utilizatorului: text nevid sau număr finit (profiles.id e uuid); altceva = necunoscut
const idUtilizator = u => (textNevid(u) ? u.trim() : typeof u === 'number' && Number.isFinite(u) ? String(u) : null)

// storage-ul: cel primit (teste) sau localStorage; chiar accesarea lui `localStorage` poate arunca (browser cu stocarea blocată)
function depozit(storage) {
  if (storage !== undefined) return storage
  try { return globalThis.localStorage ?? null } catch { return null }
}

export function cheieDescarcate(utilizator, proiectCheie) {
  const u = idUtilizator(utilizator)
  if (!u || !textNevid(proiectCheie)) return null
  return `${PREFIX_DESCARCATE}:${u}:${proiectCheie}`
}

// cheia de comparare a unui id de document (numărul 12 și textul „12” sunt același document)
export const cheieDoc = id => (typeof id === 'number' && Number.isFinite(id) ? String(id) : textNevid(id) ? id.trim() : null)

// Set cu id-urile descărcate (ca text); orice problemă (fără utilizator, storage care aruncă, JSON stricat, formă greșită) = Set gol
export function citesteDescarcate(utilizator, proiectCheie, storage) {
  const k = cheieDescarcate(utilizator, proiectCheie)
  const st = depozit(storage)
  if (!k || !st) return new Set()
  return citesteSet(st, k) ?? new Set()
}
// null = storage-ul a aruncat la citire (nu știm ce e acolo); Set gol = nimic sau JSON stricat / formă greșită
function citesteSet(st, k) {
  let brut
  try { brut = st.getItem(k) } catch { return null }
  if (brut == null) return new Set()
  try {
    const o = JSON.parse(brut)
    if (!o || !Array.isArray(o.ids)) return new Set()
    return new Set(o.ids.map(cheieDoc).filter(Boolean))
  } catch { return new Set() }
}

// Adaugă `ids` (doar cele puse EFECTIV în arhivă) la memoria utilizatorului pe proiect: recitește întâi (alt tab poate fi scris între timp),
// apoi scrie reuniunea. Întoarce true dacă s-a scris, false altfel (fără utilizator / fără id-uri / storage indisponibil) — fără excepții.
// Dacă citirea aruncă, NU scrie (n-ar ști ce e deja acolo și ar șterge memoria veche); JSON-ul stricat se înlocuiește.
export function marcheazaDescarcate(utilizator, proiectCheie, ids, storage) {
  const k = cheieDescarcate(utilizator, proiectCheie)
  const st = depozit(storage)
  const noi = (Array.isArray(ids) ? ids : []).map(cheieDoc).filter(Boolean)
  if (!k || !st || !noi.length) return false
  try {
    const toate = citesteSet(st, k)
    if (!toate) return false
    for (const id of noi) toate.add(id)
    st.setItem(k, JSON.stringify({ ids: [...toate] }))
    return true
  } catch { return false }
}

// Ca marcheazaDescarcate, dar citirea + scrierea stau sub lacătul browserului (Web Locks), comun tuturor filelor (Jak r1): două ZIP-uri
// terminate deodată în file diferite nu-și mai pierd id-urile. Fără Web Locks sau cu lacătul refuzat → scrierea obișnuită.
export async function marcheazaDescarcateSigur(utilizator, proiectCheie, ids, storage, lacate = globalThis.navigator?.locks) {
  const scrie = () => marcheazaDescarcate(utilizator, proiectCheie, ids, storage)
  const k = cheieDescarcate(utilizator, proiectCheie)
  if (!k || typeof lacate?.request !== 'function') return scrie()
  try { return await lacate.request(k, async () => scrie()) } catch { return scrie() }
}

// schimbarea din alt tab (evenimentul `storage`) privește memoria descărcărilor? key null = localStorage golit cu totul
export const eMemorieDescarcate = key => key == null || String(key).startsWith(`${PREFIX_DESCARCATE}:`)

// documentele din `docs` care NU sunt în memoria `descarcate` (Set de la citesteDescarcate), în ordinea primită
export function documenteNoi(docs, descarcate) {
  const s = descarcate instanceof Set ? descarcate : new Set()
  return (Array.isArray(docs) ? docs : []).filter(d => d && !s.has(cheieDoc(d.id)))
}

// ─── filtrul pe proiect ─────────────────────────────────────────
// opțiunile: proiectele care au documente (cheie = `_proiectCheie`), cu numărul lor, ordonate după etichetă;
// etichete identice la proiecte diferite se deosebesc prin id-ul proiectului. „Fără proiect” nu e o lucrare → nu apare.
export function optiuniProiecte(rows) {
  const m = new Map()
  for (const r of Array.isArray(rows) ? rows : []) {
    if (!r || !textNevid(r._proiectCheie)) continue
    const o = m.get(r._proiectCheie)
    if (o) o.n++
    else m.set(r._proiectCheie, { cheie: r._proiectCheie, eticheta: String(r._proiect ?? '').trim() || r._proiectCheie, id: r._proiectId ?? null, n: 1 })
  }
  const lista = [...m.values()]
  const peEticheta = new Map()
  for (const o of lista) peEticheta.set(o.eticheta, (peEticheta.get(o.eticheta) || 0) + 1)
  for (const o of lista) {
    if (peEticheta.get(o.eticheta) > 1) o.eticheta = `${o.eticheta} (id ${o.id ?? o.cheie})`
  }
  return lista.sort((a, b) => a.eticheta.localeCompare(b.eticheta, 'ro') || a.cheie.localeCompare(b.cheie))
}

// proiectul ales care se aplică: cel salvat dacă mai e în listă, altfel „Toate proiectele”
export function proiectValid(ales, optiuni) {
  return textNevid(ales) && (Array.isArray(optiuni) ? optiuni : []).some(o => o.cheie === ales) ? ales : TOATE_PROIECTELE
}

export function cheieFiltruProiect(utilizator) {
  const u = idUtilizator(utilizator)
  return u ? `${PREFIX_PROIECT}:${u}` : null
}
export function citesteFiltruProiect(utilizator, storage) {
  const k = cheieFiltruProiect(utilizator)
  const st = depozit(storage)
  if (!k || !st) return TOATE_PROIECTELE
  try { const v = st.getItem(k); return textNevid(v) ? v : TOATE_PROIECTELE } catch { return TOATE_PROIECTELE }
}
export function salveazaFiltruProiect(utilizator, ales, storage) {
  const k = cheieFiltruProiect(utilizator)
  const st = depozit(storage)
  if (!k || !st || !textNevid(ales)) return false
  try { st.setItem(k, ales); return true } catch { return false }
}
