// ════════════════════════════════════════════════════════════════
// ctcGenerarePvlaLiber.js — logica PURĂ a generatoarelor PVLA cu texte PE RÂND (decizia CTC 14.12.2026): „PVLA montaj fir conductă” și
// „PVLA tragere în gaura forată (FOD)”. Același formular de lucrări ce devin ascunse ca la „pat de pământ” (ctcGenerarePat.js, rămas neschimbat), dar
// faza, concluziile și „se poate trece la” diferă de la PV la PV (lungimi, nr. de suduri, subtraversarea) → le scrie / lipește OMUL, din evidențele șantierului.
// Tipurile stau într-un singur obiect de configurare (TIPURI_PVLA_LIBER); nimic inventat (L18), o linie lipită greșit respinge toată lipirea (L12).
// ════════════════════════════════════════════════════════════════

import { eroarePlansa, LIMITA_PLANSA } from './ctcGenerarePat.js'
export { LIMITA_PLANSA }

const txt = (v) => (v === null || v === undefined ? '' : String(v)).replace(/\s+/g, ' ').trim()
const fara = (s) => txt(s).normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()

// ── 1. tipurile (o poziție PE TRONSON, recunoscută după denumire, fără diacritice) ──
export const TIPURI_PVLA_LIBER = Object.freeze({
  pvla_montaj_fir: Object.freeze({ titlu: 'PVLA montaj fir conductă', fisier: 'PVLA_montaj_fir', potrivire: /\bmontaj\s+fir\s+conducta\b/ }),
  pvla_tragere_foraj: Object.freeze({ titlu: 'PVLA tragere în gaura forată', fisier: 'PVLA_tragere_foraj', potrivire: /\btragere\s+in\s+gaura\s+forata\b/ }),
})
export function tipPvlaLiber(denumire) {
  const n = fara(denumire)
  for (const [tip, c] of Object.entries(TIPURI_PVLA_LIBER)) if (c.potrivire.test(n)) return tip
  return null
}

export const CONFIG_PVLA_LIBER = Object.freeze({
  codFormular: '',
  titlu: 'PROCES - VERBAL PENTRU VERIFICAREA CALITĂȚII LUCRĂRILOR CE DEVIN ASCUNSE',
  puncte: '..........',
  semnatari: Object.freeze([{ cheie: 'sefSantier', eticheta: 'ȘEF ȘANTIER,' }, { cheie: 'controlor', eticheta: 'CONTROLOR,' }]),
})

// ordinea câmpurilor la lipire (TAB): data ; faza ; identificare ; planșa ; concluzii ; se poate trece la ; număr
export const CAMPURI = Object.freeze(['data', 'faza', 'identificare', 'plansa', 'concluzii', 'seTrece', 'numar'])
export const OBLIGATORII = Object.freeze({ data: 'data', faza: 'faza', identificare: 'identificarea', concluzii: 'concluziile' })
export const randGolLiber = () => Object.fromEntries(CAMPURI.map(k => [k, '']))
export const randNeatinsLiber = (r) => !CAMPURI.some(k => txt(r?.[k]))

// ── 2. lipirea: o linie pe PV, câmpurile separate DOAR prin TAB (textele pot conține „;” și „,”) ──
// → { randuri, erori:[{ linie, mesaj }] }; liniile goale se sar; orice linie greșită e raportată (fereastra respinge atunci toată lipirea)
export function parseazaLipireLiber(text) {
  const randuri = [], erori = []
  String(text ?? '').split(/\r?\n/).forEach((brut, i) => {
    if (!txt(brut)) return
    if (!brut.includes('\t')) return erori.push({ linie: i + 1, mesaj: 'nu are TAB între câmpuri (lipește din tabel: data, faza, identificare, planșa, concluzii, se poate trece la, număr)' })
    const c = brut.split('\t').map(txt)
    // numărul de coloane se verifică ÎNAINTE de a ignora golurile de la capăt (review #1420): o coloană în plus, chiar goală, = linie greșită
    if (c.length > CAMPURI.length) return erori.push({ linie: i + 1, mesaj: `are ${c.length} coloane (cel mult ${CAMPURI.length}: data, faza, identificare, planșa, concluzii, se poate trece la, număr)` })
    const r = Object.fromEntries(CAMPURI.map((k, j) => [k, c[j] ?? '']))
    const lipsa = Object.entries(OBLIGATORII).filter(([k]) => !r[k]).map(([, n]) => n)
    if (lipsa.length) return erori.push({ linie: i + 1, mesaj: `lipsește ${lipsa.join(', ')}` })
    randuri.push(r)
  })
  return { randuri, erori }
}

// ── 3. validarea rândurilor din fereastră; un rând complet gol (neatins) se sare ──
export function valideazaRanduriLiber(randuri) {
  const ok = [], erori = []
  ;(randuri || []).forEach((r, i) => {
    if (randNeatinsLiber(r)) return
    const v = Object.fromEntries(CAMPURI.map(k => [k, txt(r?.[k])]))
    const lipsa = Object.entries(OBLIGATORII).filter(([k]) => !v[k]).map(([, n]) => n)
    if (lipsa.length) return erori.push({ index: i, mesaj: `lipsește ${lipsa.join(', ')}` })
    if (eroarePlansa(v.plansa)) return erori.push({ index: i, mesaj: eroarePlansa(v.plansa) })
    ok.push({ ...v, index: i })
  })
  return { ok, erori }
}

// ── 4. textele unui PV; ctx = { proiect, plansa, tronsonNr } (planșa rândului are întâietate; tronsonul poziției apare în antetul PV-ului) ──
export function textePvLiber(r, ctx, cfg = CONFIG_PVLA_LIBER) {
  return {
    titlu: cfg.titlu,
    numar: txt(r.numar) || cfg.puncte,
    data: txt(r.data),
    faza: txt(r.faza),
    identificare: txt(r.identificare),
    proiect: txt(ctx?.proiect) || cfg.puncte,
    plansa: txt(r.plansa) || txt(ctx?.plansa) || cfg.puncte,
    concluzie: txt(r.concluzii),
    seTrece: txt(r.seTrece),   // gol = rândul „Se poate trece la” nu apare pe PV
    tronson: txt(ctx?.tronsonNr),
  }
}

// ── 5. rezumatul înaintea generării ──
// „încape pe o pagină” NU se estimează aici: se MĂSOARĂ pe pagina reală în fereastră (paginiCareNuIncap, ctcGenerarePvlaLiberPdf.js)
export function rezumatLiber({ validare, proiect, plansa }, cfg = CONFIG_PVLA_LIBER) {
  const ok = validare?.ok || []
  const av = []
  if (!txt(proiect)) av.push('Numărul proiectului nu e completat: pe PV rămân puncte.')
  const faraPlansa = txt(plansa) ? 0 : ok.filter(r => !txt(r.plansa)).length
  if (faraPlansa) av.push(`Planșa nu e completată (nici comună, nici pe rând) la ${faraPlansa} PV-uri: pe ele rămân puncte.`)
  const faraNumar = ok.filter(r => !txt(r.numar)).length
  if (faraNumar) av.push(`${faraNumar} PV-uri fără număr: pe PV rămân puncte.`)
  return {
    nrPv: ok.length,
    cuPlansaProprie: ok.filter(r => txt(r.plansa)).length,
    cuSeTrece: ok.filter(r => txt(r.seTrece)).length,
    avertismente: av,
    gol: ok.length === 0,
  }
}
