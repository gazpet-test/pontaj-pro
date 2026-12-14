// 06.12.2026 (decizie owner, audit import motorină): OCR-ul pozelor orfane = DOAR PROPUNERE (edge `wa-ocr-propuneri`, fost
// detect_plate_orphan_msgs v5). Aici stă logica pură a ecranului (ImportWhatsAppModal, pasul 4): cum se adună loturile și când se oprește bucla.
// Testată în src/lib/ocrOrfaniPropuneri.test.js.

// Slug-ul funcției edge chemate de ecran. E un slug NOU (review Jakarinos r2): vechiul `detect_plate_orphan_msgs` poate fi încă v5 în producție
// (atașa automat poza / șantierul) — ecranul nu îl mai cheamă niciodată, deci nu există nicio fereastră în care sonda să spună „ok” și POST-ul să
// nimerească v5. Dacă slug-ul nou nu e publicat încă, sonda răspunde 404 → butonul rămâne dezactivat.
export const SLUG_OCR = 'wa-ocr-propuneri'

// Stările unui mesaj după OCR (edge v6) → etichetele arătate omului
export const ETICHETE_STARE_OCR = {
  propus: 'propunere (de confirmat)',
  fara_candidata: 'vehicul găsit, candidată neclară (alege omul)',
  fara_alimentare: 'vehicul găsit, nicio alimentare fără șantier în fereastră',
  fara_vehicul: 'plăcuță necunoscută în ERP',
  fara_placuta: 'fără plăcuță lizibilă',
  esuat: 'răspuns AI invalid',
  conflict: 'procesat între timp de alt apel',
  eroare: 'eroare — stare necunoscută (coada se recitește)',
}

// Stările în care mesajul (cel mai probabil) RĂMÂNE în coadă: un lot format doar din ele nu avansează. La `eroare` scrierea poate să fi
// reușit totuși (eroare de transport după scriere, L05): de aceea ecranul recitește coada din BD la final, nu se bazează pe acest rezumat.
export const STARI_FARA_PROGRES = ['conflict', 'eroare']

// Versiunea minimă a contractului edge-ului care garantează „doar propunere” (handler.ts v6 exportă VERSIUNE = 6).
export const VERSIUNE_OCR_MINIMA = 6

// Sonda de versiune (GET fără Authorization, înaintea pornirii OCR-ului): v6 răspunde 200 + { versiune, doar_propunere: true } fără să citească sau
// să cheltuie nimic; v5 răspunde 401 (poarta) — deci sonda e sigură pe ambele versiuni. Ecranul pornește OCR-ul DOAR dacă sonda spune „ok”
// (review r1: un ecran nou peste un edge vechi ar lansa atașări automate sub promisiunea „nimic atașat”).
export function interpreteazaSondaOcr(status, corp) {
  const s = Number(status)
  if (s === 200) {
    const v = Number(corp && corp.versiune)
    if (Number.isFinite(v) && v >= VERSIUNE_OCR_MINIMA && corp.doar_propunere === true) return { stare: 'ok', versiune: v }
    return { stare: 'vechi', detaliu: 'funcția de pe server nu declară contractul „doar propunere”' }
  }
  if (s === 401 || s === 403) return { stare: 'vechi', detaliu: 'funcția de pe server e versiunea veche (atașa automat); se așteaptă actualizarea' }
  if (s === 404) return { stare: 'lipsa', detaliu: `funcția „${SLUG_OCR}” nu e publicată încă pe server` }
  return { stare: 'eroare', detaliu: `sonda a răspuns ${Number.isFinite(s) ? s : 'fără stare'}` }
}

// A doua plasă (după fiecare lot): răspunsul trebuie să poarte el însuși contractul „doar propunere”.
export function raspunsDoarPropunere(data) {
  const m = data && data.meta
  return !!m && m.doar_propunere === true && Number(m.versiune) >= VERSIUNE_OCR_MINIMA
}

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
