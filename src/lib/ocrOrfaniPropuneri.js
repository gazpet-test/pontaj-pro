// 06.12.2026 (decizie owner, audit import motorină): OCR-ul pozelor orfane = DOAR PROPUNERE (edge detect_plate_orphan_msgs v6).
// Aici stă logica pură a ecranului (ImportWhatsAppModal, pasul 4): cum se adună loturile și când se oprește bucla.
// Testată în src/lib/ocrOrfaniPropuneri.test.js.

// Stările unui mesaj după OCR (edge v6) → etichetele arătate omului
export const ETICHETE_STARE_OCR = {
  propus: 'propunere (de confirmat)',
  fara_candidata: 'vehicul găsit, candidată neclară (alege omul)',
  fara_alimentare: 'vehicul găsit, nicio alimentare fără șantier în fereastră',
  fara_vehicul: 'plăcuță necunoscută în ERP',
  fara_placuta: 'fără plăcuță lizibilă',
  esuat: 'răspuns AI invalid',
  conflict: 'procesat între timp de alt apel',
  eroare: 'eroare (rămâne în coadă)',
}

// Stările în care mesajul RĂMÂNE în coadă (nimic scris pe el): un lot format doar din ele nu avansează.
export const STARI_FARA_PROGRES = ['conflict', 'eroare']

const nr = v => { const x = Number(v); return Number.isFinite(x) ? x : 0 }

export function rezumatGol() {
  return { total: 0, plates_detected: 0, propuse: 0, fara_candidata: 0, conflicte: 0, errors: 0, cost_usd: 0, batches: 0, details: [] }
}

// Adună răspunsul unui lot. Un edge mai vechi (încă neredeployat) nu are `propuse` / `fara_candidata` / `conflicte` → 0, nu NaN;
// `fara_candidata` din ecran = vehicul găsit dar nimic propus (candidată neclară SAU nicio alimentare în fereastră).
export function acumuleazaLotOcr(acc, data) {
  const s = (data && data.summary) || {}
  const rez = { ...acc, details: acc.details.slice() }
  rez.batches += 1
  rez.total += nr(s.total)
  rez.plates_detected += nr(s.plates_detected)
  rez.propuse += nr(s.propuse)
  rez.fara_candidata += nr(s.fara_candidata) + nr(s.fara_alimentare)
  rez.conflicte += nr(s.conflicte)
  rez.errors += nr(s.errors)
  rez.cost_usd += nr(data && data.meta && data.meta.cost_usd)
  if (Array.isArray(data && data.results)) for (const r of data.results) rez.details.push(r)
  return rez
}

// Lotul n-a scos niciun mesaj din coadă (toate conflict / eroare) → bucla se oprește, altfel reia la nesfârșit cu cost.
// Un lot gol sau un răspuns vechi (fără `stare` pe rezultate) nu e „fără progres” (bucla veche se oprește oricum la total 0).
export function lotFaraProgres(data) {
  const total = nr(data && data.summary && data.summary.total)
  const results = Array.isArray(data && data.results) ? data.results : []
  if (total <= 0 || results.length === 0) return false
  return results.every(r => STARI_FARA_PROGRES.includes(r && r.stare))
}
