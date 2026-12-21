// ════════════════════════════════════════════════════════════════
// ctcGenerarePat.js — logica PURĂ a generatorului „PVLA pat de pământ mărunțit” din ERP, pe tronson (decizia owner-ului 14.12.2026: PV-urile de pat
// lipsă se generează din ERP, fără semnături). Un PV (proces-verbal de lucrări ce devin ascunse) pe fiecare rând din fereastră.
// ERP nu are evidența șanțului pe intervale: rândurile (data, identificarea, fir / subtraversare, obiectul, numărul, planșa) le scrie sau le lipește OMUL, din
// PV-urile de săpătură semnate. Nimic inventat (L18): nu se propun intervale din pachete; o linie lipită greșit se arată cu motivul, nu se ignoră (L12).
// Textele fixe ale formularului stau în CONFIG_PAT (parametri, nu cod).
// ════════════════════════════════════════════════════════════════

export const TIP_PAT = 'pvla_pat_pamant'
export const FELURI = Object.freeze({ fir: 'fir', subtraversare: 'subtraversare' })
// planșa (comună sau pe rând): fără tăiere tăcută în câmp (review / cerere 14.12: „Planșa comună” se tăia la 80 de caractere); peste limită = eroare vizibilă
export const LIMITA_PLANSA = 300
export const eroarePlansa = (v) => { const n = txt(v).length; return n > LIMITA_PLANSA ? `planșa are ${n} caractere (cel mult ${LIMITA_PLANSA})` : null }

export const CONFIG_PAT = Object.freeze({
  codFormular: '',
  titlu: 'PROCES - VERBAL PENTRU VERIFICAREA CALITĂȚII LUCRĂRILOR CE DEVIN ASCUNSE',
  faza: 'execuție pat din pământ mărunțit la șanț conductă',
  fazaSubtraversare: 'pentru montarea',
  concluzie: 'execuția patului din pământ mărunțit, în grosime de {g} cm, s-a executat pe toată lungimea șanțului realizat.',
  grosimeImplicita: 10,
  puncte: '..........',
  semnatari: Object.freeze([{ cheie: 'sefSantier', eticheta: 'ȘEF ȘANTIER,' }, { cheie: 'controlor', eticheta: 'CONTROLOR,' }]),
})

const txt = (v) => (v === null || v === undefined ? '' : String(v)).replace(/\s+/g, ' ').trim()
const fara = (s) => txt(s).normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()

// ── 1. poziția: „PVLA pat de pământ mărunțit” (cu / fără diacritice) ──
export function estePozitiePat(denumire) {
  return /\bpat(?:ul)?\s+(?:din\s+|de\s+)?pamant\b/.test(fara(denumire))
}

// ── 2. felul rândului: gol = fir; „fir” / „subtraversare” (fără majuscule / diacritice); altceva = null ──
export function felDin(s) {
  const n = fara(s)
  if (!n || n === 'fir') return 'fir'
  if (n === 'subtraversare' || n === 'subtraversari') return 'subtraversare'
  return null
}

export const randGol = () => ({ data: '', identificare: '', fel: 'fir', obiect: '', numar: '', plansa: '' })
// rând NEATINS = toate textele goale și felul implicit; o singură definiție (L19) pentru validare și pentru înlocuirea tabelului gol la lipire
export const randNeatins = (r) => !['data', 'identificare', 'obiect', 'numar', 'plansa'].some(k => txt(r?.[k])) && (r?.fel ?? 'fir') === 'fir'

// ── 3. lipirea în masă: linii separate prin TAB sau „;” — data ; identificare ; fel ; obiect ; număr ; planșă (planșa rândului; gol = cea comună) ──
// → { randuri:[…], erori:[{ linie (1-based), mesaj }] }; liniile goale se sar, cele invalide se raportează (nimic tăcut).
export function parseazaLipire(text) {
  const randuri = [], erori = []
  String(text ?? '').split(/\r?\n/).forEach((brut, i) => {
    if (!txt(brut)) return
    const c = (brut.includes('\t') ? brut.split('\t') : brut.split(';')).map(txt)
    while (c.length && !c[c.length - 1]) c.pop()
    if (c.length > 6) return erori.push({ linie: i + 1, mesaj: `are ${c.length} câmpuri (cel mult 6: data ; identificare ; fel ; obiect ; număr ; planșă)` })
    const [data = '', identificare = '', felBrut = '', obiect = '', numar = '', plansa = ''] = c
    const fel = felDin(felBrut)
    if (!fel) return erori.push({ linie: i + 1, mesaj: `felul „${felBrut}” nu e „fir” sau „subtraversare”` })
    randuri.push({ data, identificare, fel, obiect, numar, plansa })
  })
  return { randuri, erori }
}

// ── 4. validarea rândurilor din fereastră ──
// → { ok:[{ data, identificare, fel, obiect, numar, plansa, index }], erori:[{ index, mesaj }] }; ordinea = ordinea din tabel; un rând neatins (gol, „fir”) se sare
export function valideazaRanduri(randuri) {
  const ok = [], erori = []
  ;(randuri || []).forEach((r, i) => {
    const data = txt(r?.data), identificare = txt(r?.identificare), obiect = txt(r?.obiect), numar = txt(r?.numar), plansa = txt(r?.plansa)
    const fel = FELURI[r?.fel] ? r.fel : null
    if (randNeatins(r)) return   // rând neatins (gol, felul implicit): nu e PV și nu e eroare
    if (!data) return erori.push({ index: i, mesaj: 'lipsește data' })
    if (!identificare) return erori.push({ index: i, mesaj: 'lipsește identificarea (km / porțiune)' })
    if (!fel) return erori.push({ index: i, mesaj: 'alege felul (fir / subtraversare)' })
    if (fel === 'subtraversare' && !obiect) return erori.push({ index: i, mesaj: 'la subtraversare scrie obiectul (ce se montează)' })
    if (eroarePlansa(plansa)) return erori.push({ index: i, mesaj: eroarePlansa(plansa) })
    ok.push({ data, identificare, fel, obiect: fel === 'subtraversare' ? obiect : '', numar, plansa, index: i })
  })
  return { ok, erori }
}

// ── 5. grosimea patului (cm): număr > 0, cu virgulă sau punct; gol = implicit ──
export function grosimeCm(s, cfg = CONFIG_PAT) {
  const t = txt(s).replace(',', '.')
  if (!t) return { ok: true, valoare: cfg.grosimeImplicita }
  if (!/^\d+(?:\.\d+)?$/.test(t)) return { ok: false, mesaj: 'grosimea patului trebuie să fie un număr (cm)' }
  const v = Number(t)
  return v > 0 ? { ok: true, valoare: v } : { ok: false, mesaj: 'grosimea patului trebuie să fie mai mare decât 0' }
}
const grosimeText = (v) => String(v).replace('.', ',')

// ── 6. textele unui PV ──
// ctx = { tronsonNr, proiect, plansa, grosime }; planșa rândului (r.plansa) are întâietate, gol = cea comună din ctx
export function textePvPat(r, ctx, cfg = CONFIG_PAT) {
  const pentru = r.fel === 'subtraversare' && txt(r.obiect) ? ` ${cfg.fazaSubtraversare} ${txt(r.obiect)}` : ''
  return {
    titlu: cfg.titlu,
    numar: txt(r.numar) || cfg.puncte,
    data: txt(r.data),
    faza: `${cfg.faza}${pentru}${ctx?.tronsonNr ? ` - TRONSON ${ctx.tronsonNr}` : ''}`,
    identificare: txt(r.identificare),
    proiect: txt(ctx?.proiect) || cfg.puncte,
    plansa: txt(r.plansa) || txt(ctx?.plansa) || cfg.puncte,
    concluzie: cfg.concluzie.replace('{g}', grosimeText(ctx?.grosime ?? cfg.grosimeImplicita)),
  }
}

// ── 7. rezumatul înaintea generării ──
export function rezumatPat({ validare, proiect, plansa, grosime }) {
  const ok = validare?.ok || []
  const av = []
  if (!txt(proiect)) av.push('Numărul proiectului nu e completat: pe PV rămân puncte.')
  const faraPlansa = txt(plansa) ? 0 : ok.filter(r => !txt(r.plansa)).length
  if (faraPlansa) av.push(`Planșa nu e completată (nici comună, nici pe rând) la ${faraPlansa} PV-uri: pe ele rămân puncte.`)
  const cuPlansaProprie = ok.filter(r => txt(r.plansa)).length
  const faraNumar = ok.filter(r => !txt(r.numar)).length
  if (faraNumar) av.push(`${faraNumar} PV-uri fără număr: pe PV rămân puncte.`)
  return {
    nrPv: ok.length,
    peFir: ok.filter(r => r.fel === 'fir').length,
    peSubtraversari: ok.filter(r => r.fel === 'subtraversare').length,
    cuPlansaProprie,
    grosime: grosime?.ok ? grosime.valoare : null,
    avertismente: av,
    gol: ok.length === 0,
  }
}
