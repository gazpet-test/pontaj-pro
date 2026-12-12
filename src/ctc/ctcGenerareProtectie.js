// ════════════════════════════════════════════════════════════════
// ctcGenerareProtectie.js — logica PURĂ a generatorului „PV verificare protecție mecanică” (defectoscop cu scânteie) din ERP, pe tronson.
// Al patrulea tip din „⚙ Din ERP” al cărții CTC (după tabel sudură, buletin VT, PV izolație): aceeași ciornă nesemnată, același CAS pe poziție.
// Regulile CTC (12.12.2026): protecția mecanică s-a aplicat DOAR pe porțiunile din tuburile de protecție (traversări de drum / cale ferată) → UN PV pe
// fiecare traversare cu tub. Traversările (denumire, km început / sfârșit tub, mod: foraj / șanț deschis) le introduce omul în fereastră (ERP nu le are);
// sudurile din tub = rândurile din pachetele de lansare ale tronsonului cu km-ul în [început, sfârșit] (km scris de mână, altfel cel calculat), în ordinea km.
// Nimic inventat (L18): o traversare fără suduri în interval nu primește PV (avertisment); textele fixe stau în CONFIG_PROTECTIE (parametri, nu cod).
// ════════════════════════════════════════════════════════════════
import { CONFIG_IZOLATIE, citesteDimensiune, dimensiuneText } from './ctcGenerareIzolatie.js'

export const TIP_PROTECTIE = 'pv_protectie_mecanica'
export const MODURI = Object.freeze({ foraj: 'foraj', sant: 'șanț deschis' })

export const CONFIG_PROTECTIE = Object.freeze({
  tipProtectie: 'protecție mecanică executată cu țesătură din fibră de sticlă și rășini',
  uniformitate: 'F.BUNĂ',
  aspect: 'CORESPUNDE',
  tensiuneKv: 35,
  norme: 'PT 1413/2020, SR-EN ISO 21809/1',
  concluzii: Object.freeze({
    foraj: 'la verificarea cu defectoscopul cu scântei protecția mecanică a corespuns , se poate trece la pozarea (tragerea) conductei în gaura forată.',
    sant: 'la verificarea cu defectoscopul cu scântei protecția mecanică a corespuns , se poate trece la pozarea (tragerea) conductei prin tuburile montate.',
  }),
  codFormular: CONFIG_IZOLATIE.codFormular,
  aparate: CONFIG_IZOLATIE.aparate,               // aceeași listă și aceeași alegere după data lansării ca la izolație
  dnDupaDiametru: CONFIG_IZOLATIE.dnDupaDiametru,
})

const txt = (v) => (v === null || v === undefined ? '' : String(v)).replace(/\s+/g, ' ').trim()
const fara = (s) => txt(s).normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()

// ── 1. poziția: un PV (nu PVLA) de verificare a protecției mecanice ──
export function estePozitieProtectie(denumire) {
  const n = fara(denumire)
  return /\b(?:pv|pvv|proces(?:ul)?[ -]?verbal)\b/.test(n) && /\bverificar\w*/.test(n) && /\bprotecti\w*\s+mecanic/.test(n)
}

// ── 2. km: „12+345”, „12+345,5”, „12+345.5”, „12345”, „12345,5” → metri (număr); invalid → null ──
export function kmInMetri(s) {
  const t = txt(s).replace(/\s+/g, '').replace(',', '.').replace(/^km/i, '')
  let m = t.match(/^(\d{1,4})\+(\d{3}(?:\.\d+)?)$/)
  if (m) return Number(m[1]) * 1000 + Number(m[2])
  m = t.match(/^\d{1,7}(?:\.\d+)?$/)
  return m ? Number(t) : null
}
export const kmText = (m) => {
  if (!Number.isFinite(m)) return ''
  const k = Math.floor(m / 1000), r = m - k * 1000
  const [i, z] = r.toFixed(3).replace(/\.?0+$/, '').split('.')
  return `${k}+${i.padStart(3, '0')}${z ? ',' + z : ''}`
}

// ── 3. validarea traversărilor din fereastră ──
// rânduri: { denumire, kmInceput, kmSfarsit, mod } (texte) → { ok:[{denumire, de, pana, mod}], erori:[{index, mesaj}] }; tronson = { km_start_m, km_end_m }
export function valideazaTraversari(randuri, tronson) {
  const ok = [], erori = []
  ;(randuri || []).forEach((r, i) => {
    const den = txt(r?.denumire), de = kmInMetri(r?.kmInceput), pana = kmInMetri(r?.kmSfarsit)
    if (!den) return erori.push({ index: i, mesaj: 'lipsește denumirea traversării' })
    if (de == null || pana == null) return erori.push({ index: i, mesaj: `km scris greșit (ex. 12+345 sau 12+345,5)` })
    if (pana < de) return erori.push({ index: i, mesaj: 'km de sfârșit e înaintea celui de început' })
    if (!MODURI[r?.mod]) return erori.push({ index: i, mesaj: 'alege modul de execuție (foraj / șanț deschis)' })
    ok.push({ denumire: den, de, pana, mod: r.mod, index: i })
  })
  const av = []
  // limitele tronsonului: lipsă (null / gol) = necunoscute, nu 0 (L18)
  const lim = (v) => (v === null || v === undefined || v === '' ? null : Number.isFinite(Number(v)) ? Number(v) : null)
  const a = lim(tronson?.km_start_m), b = lim(tronson?.km_end_m)
  if (a != null && b != null) {
    for (const t of ok) if (t.de < a || t.pana > b) av.push(`Traversarea „${t.denumire}” (${kmText(t.de)} – ${kmText(t.pana)}) iese din limitele tronsonului (${kmText(a)} – ${kmText(b)}).`)
  } else if (ok.length) av.push('Limitele de km ale tronsonului nu sunt în ERP: nu s-a verificat dacă traversările sunt pe tronson.')
  const s = ok.slice().sort((x, y) => x.de - y.de)
  // suprapuneri: toate perechile (și intervalele imbricate, nu doar vecinii)
  for (let i = 0; i < s.length; i++) for (let j = i + 1; j < s.length; j++) if (s[j].de <= s[i].pana && s[i].de <= s[j].pana) av.push(`Traversările „${s[i].denumire}” și „${s[j].denumire}” se suprapun.`)
  return { ok: s, erori, avertismente: av }
}

// codul sudurii scurt: „T5S12” → „S12”; altfel codul ca atare
export const sudScurta = (c) => { const t = txt(c); const m = t.match(/^T\d{1,3}(S.*)$/i); return m ? m[1] : t }
const kmRand = (r) => (r?.poz_km_manual_m != null && r.poz_km_manual_m !== '' ? Number(r.poz_km_manual_m) : r?.poz_km_m != null && r.poz_km_m !== '' ? Number(r.poz_km_m) : null)

// ── 4. PV-urile: una pe traversare, cu sudurile din interval ──
// randuri = țevile tronsonului (ordonate); traversari = valideazaTraversari(...).ok → { pv:[…], avertismente:[…], faraKm }
export function pvPeTraversari(randuri, traversari, cfg = CONFIG_PROTECTIE) {
  const av = []
  const cuKm = (randuri || []).map((r, ord) => ({ r, km: kmRand(r), ord })).filter(x => Number.isFinite(x.km))
  const faraKm = (randuri || []).length - cuKm.length
  if (faraKm) av.push(`${faraKm} rânduri din pachete nu au km: nu pot fi puse în nicio traversare.`)
  const pv = []
  for (const t of traversari || []) {
    const din = cuKm.filter(x => x.km >= t.de && x.km <= t.pana).sort((x, y) => (x.km - y.km) || (x.ord - y.ord))
    const suduri = []
    for (const x of din) { const c = txt(x.r.sudura_cod); if (c && !suduri.includes(c)) suduri.push(c) }
    if (!suduri.length) { av.push(`Traversarea „${t.denumire}” (${kmText(t.de)} – ${kmText(t.pana)}) nu are nicio sudură în pachete în acest interval: nu se face PV.`); continue }
    const dims = din.map(x => citesteDimensiune(x.r.dimensiune)).filter(Boolean)
    const gr = [...new Map(dims.map(d => [d.grosime, d])).values()].sort((p, q) => p.grosimeMm - q.grosimeMm).map(d => d.grosime)
    const diam = [...new Set(dims.map(d => d.diametru))]
    const diametru = diam.length === 1 ? diam[0] : null
    if (diam.length > 1) av.push(`Traversarea „${t.denumire}” are mai multe diametre în interval (${diam.join(', ')}): diametrul rămâne gol.`)
    if (!dims.length) av.push(`Traversarea „${t.denumire}”: dimensiunea țevii nu se poate citi din pachete (rubrică goală).`)
    const dn = diametru != null ? (cfg.dnDupaDiametru?.[diametru] ?? null) : null
    pv.push({ traversare: t.denumire, de: t.de, pana: t.pana, mod: t.mod, diametru, grosimi: gr, dn,
      suduri: suduri.length, prima: sudScurta(suduri[0]), ultima: sudScurta(suduri[suduri.length - 1]) })
  }
  return { pv, avertismente: av, faraKm }
}

export const sudurileText = (p) => `${p.suduri} buc suduri ${p.prima}${p.suduri > 1 ? ' - ' + p.ultima : ''}`

// textele unui PV pentru macheta comună (paginaDinTexte din ctcGenerareIzolatiePdf.js)
export function textePvProtectie(p, { tronsonNr, aparat }, cfg = CONFIG_PROTECTIE) {
  const dim = dimensiuneText(p)
  const dn = p.dn != null ? `Dn${p.dn}` : ''
  return {
    titlu: 'PROCES VERBAL DE VERIFICARE A PROTECȚIEI MECANICE',
    subtitlu: `LA ȚEAVA  ${[dn, p.traversare].filter(Boolean).join(' - ')}${tronsonNr ? ` - TRONSON ${tronsonNr}` : ''}`,
    dimensiuni: dim,
    lungime: sudurileText(p),
    tipIzolatie: cfg.tipProtectie,
    uniformitate: cfg.uniformitate,
    aspect: cfg.aspect,
    aparat: aparat ? aparat.denumire : '',
    serie: aparat ? aparat.serie : '',
    tensiuneKv: String(cfg.tensiuneKv),
    norme: cfg.norme,
    concluzie: cfg.concluzii?.[p.mod] ?? '',
  }
}

export function rezumatProtectie(rez, { aparatAles, pachete, validare } = {}, cfg = CONFIG_PROTECTIE) {
  const av = [...(validare?.avertismente || []), ...rez.avertismente]
  const drafturi = (pachete || []).filter(p => txt(p.status) === 'draft').length
  if (drafturi) av.push(`${drafturi} pachete de lansare sunt încă în stare „draft”: sudurile lor intră în calcul.`)
  if (aparatAles?.avertisment) av.push(`Aparat: ${aparatAles.motiv}.`)
  return {
    nrPv: rez.pv.length,
    lista: rez.pv.map(p => ({ traversare: p.traversare, km: `${kmText(p.de)} – ${kmText(p.pana)}`, dimensiune: dimensiuneText(p), suduri: sudurileText(p), mod: MODURI[p.mod],
      concluzie: cfg?.concluzii?.[p.mod] ?? '' })),
    aparat: aparatAles?.aparat ? `${aparatAles.aparat.denumire}, seria ${aparatAles.aparat.serie}` : '—',
    motivAparat: aparatAles?.motiv || '',
    avertismente: av,
    gol: rez.pv.length === 0,
  }
}

// Traversările cu tub ale cărții pentru tronson (ctc_subtraversari, registrul S6) → rânduri propuse în fereastră; metoda → modul (necunoscut = de ales).
const MOD_DIN_METODA = { foraj_orizontal: 'foraj', sapatura_deschisa: 'sant' }
export function traversariPropuse(subtraversari, tronsonId) {
  return (subtraversari || []).filter(x => x && x.stare === 'activa' && x.tip === 'tub_protectie' && x.tronson_id === tronsonId
    && Number.isFinite(Number(x.km_start_m)) && Number.isFinite(Number(x.km_end_m)) && x.km_start_m !== null && x.km_end_m !== null)
    .sort((x, y) => Number(x.km_start_m) - Number(y.km_start_m) || x.id - y.id)
    .map(x => ({ denumire: txt(x.cod) || txt(x.denumire), kmInceput: kmText(Number(x.km_start_m)), kmSfarsit: kmText(Number(x.km_end_m)), mod: MOD_DIN_METODA[x.metoda] || '' }))
}

// Propunerile registrului intră în tabel DOAR dacă tabelul e încă gol (un singur rând fără nimic scris); altfel tabelul omului rămâne neatins (L24:
// un răspuns venit după ce omul a început să scrie nu îi suprascrie munca).
export const tabelGol = (randuri) => Array.isArray(randuri) && randuri.length === 1 && !Object.values(randuri[0] || {}).some(v => String(v ?? '').trim())
export const aplicaPropuneri = (curent, propuse) => (propuse?.length && tabelGol(curent) ? propuse : curent)
