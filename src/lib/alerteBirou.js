// ═══════════════════════════════════════════════════════════════════════════
// alerteBirou.js — regulile PURE ale alertelor de birou (Panou, HR, Contracte terți, flotă), reparate după auditul de noapte 26.12.2026:
//   D2  Panoul „fără pontaj 3 zile”: ultimele 3 zile LUCRĂTOARE (fără weekend și fără sărbătorile din calendar_days), nu 3 zile calendaristice
//   D13 contractele pe durată determinată: alerta rămâne și DUPĂ expirare (om activ, contract neprelungit), cei plecați nu apar
//   D4  polița prelungită prin act adițional: expirarea EFECTIVĂ = cea mai târzie dată din acte, altfel cea de pe poliță (ca în BD, 20261205a)
//   D8  documentul personal: ziua expirării se socotește în ziua României, cu aceeași regulă ca Alertele din Administrare (zileRamase)
//   (D12 — documentele flotei, doar ultimul document pe (activ, tip) — e în adminAlerte.js, lângă alerteFlota)
// Toate iau „azi” ca 'YYYY-MM-DD' în Europe/Bucharest (aziBucuresti din hrDeciziiUtil.js), nu ziua UTC a dispozitivului (L17).
// ═══════════════════════════════════════════════════════════════════════════
import { zileRamase } from '../adminAlerte.js'

const ZI_MS = 86400000
const laZi = iso => new Date(`${iso}T00:00:00Z`)
const dinZi = d => d.toISOString().slice(0, 10)
/** ISO + n zile (n poate fi negativ), pe zi calendaristică, fără ore / fus. */
export const adunaZile = (iso, n) => dinZi(new Date(laZi(iso).getTime() + n * ZI_MS))
export const ziAnterioara = (iso, n = 1) => adunaZile(iso, -n)

/** Lunea săptămânii care conține `azi` (ISO), calculată pe zi, nu pe ora locală → nu alunecă pe duminica dinainte. */
export function inceputSaptamanii(azi) {
  const dow = laZi(azi).getUTCDay()            // 0 = duminică
  return ziAnterioara(azi, dow === 0 ? 6 : dow - 1)
}

/**
 * Ultimele `n` zile lucrătoare DINAINTEA lui `azi` (azi exclus), cele mai recente primele: fără sâmbătă / duminică și fără zilele din
 * `nelucratoare` (Set de ISO, ex. sărbătorile legale din calendar_days). Se merge înapoi cel mult `maxInapoi` zile (gardă).
 */
export function zileLucratoareInapoi(azi, n = 3, nelucratoare = new Set(), maxInapoi = 60) {
  const out = []
  for (let i = 1; i <= maxInapoi && out.length < n; i++) {
    const zi = ziAnterioara(azi, i), dow = laZi(zi).getUTCDay()
    if (dow !== 0 && dow !== 6 && !nelucratoare.has(zi)) out.push(zi)
  }
  return out
}

/** Angajații fără niciun rând util (prezență sau normă) în TOATE zilele date; `recs` = pontaj_records (employee_id, date, check_in, norma). */
export function absentiInZilele(angajati, recs, zile) {
  if (!zile.length) return []
  const cheie = new Set((recs || []).filter(r => r.check_in != null || r.norma != null).map(r => `${r.employee_id}|${r.date}`))
  return angajati.filter(e => zile.every(zi => !cheie.has(`${e.id}|${zi}`)))
}

/**
 * Contractele de arătat pe Panou: rânduri employee_salaries cu employees(name, active); se păstrează doar angajații ACTIVI (relația
 * `employees` prezentă și `active === true` — un rând fără angajat identificat nu e „contract EXPIRAT (angajat activ)”, review Astra 6.3 P2)
 * și contractele care expiră în cel mult `zileInainte` zile SAU au expirat deja (zile < 0), ordonate de la cel mai urgent (expirate primele).
 * Fiecare rând primește `zile` (zileRamase, ziua României) și `expirat`.
 */
export function contracteDeAlertat(rows, azi, zileInainte = 30) {
  return (rows || [])
    .filter(r => r.contract_expiry && r.employees?.active === true)
    .map(r => ({ ...r, zile: zileRamase(r.contract_expiry, azi) }))
    .filter(r => r.zile != null && r.zile <= zileInainte)
    .map(r => ({ ...r, expirat: r.zile < 0 }))
    .sort((a, b) => a.zile - b.zile || String(a.employees?.name || '').localeCompare(String(b.employees?.name || '')))
}

/** Textul alertei de contracte: expirate și care expiră, separat, ca omul să vadă cifra care contează. */
export function textContracte(lista) {
  const exp = lista.filter(c => c.expirat).length, curand = lista.length - exp
  const parti = []
  if (exp) parti.push(`${exp} contract${exp === 1 ? '' : 'e'} EXPIRAT${exp === 1 ? '' : 'E'} (angajat activ)`)
  if (curand) parti.push(`${curand} contract${curand === 1 ? '' : 'e'} expiră în următoarele 30 zile`)
  return parti.join(' · ')
}
export const textZileContract = c => c.expirat ? `expirat de ${-c.zile} zile` : c.zile === 0 ? 'expiră azi' : `în ${c.zile} zile`

/**
 * Expirarea EFECTIVĂ a unei polițe: cea mai târzie `data_expirare_noua` din actele adiționale, altfel `data_expirare` de pe poliță —
 * aceeași regulă ca în BD (coalesce(max(a.data_expirare_noua), cp.data_expirare), 20261205a_polite_alerte.sql) și ca panoul poliței.
 */
export function expirareEfectivaPolita(p) {
  const acte = p?.contracte_polite_acte || []
  let mx = null
  for (const a of acte) if (a?.data_expirare_noua && (mx == null || a.data_expirare_noua > mx)) mx = a.data_expirare_noua
  return mx || p?.data_expirare || null
}
/** Zile rămase până la expirarea efectivă, pe zi calendaristică (ziua expirării = 0, nu -1 după-amiaza). */
export const zilePolita = (p, azi) => zileRamase(expirareEfectivaPolita(p), azi)

/**
 * Starea unui document personal (HR → Documente personale), cu aceeași socoteală a zilelor ca Alertele din Administrare:
 * fara_exp (document / tip fără expirare), fara_data (tipul cere dată, dar lipsește), expirat (< 0), expira_30z (< 30), expira_60z (< 60), valid.
 */
export function statusDocumentPersonal(doc, tipAreExpirare, azi) {
  if (doc?.fara_expirare || !tipAreExpirare) return { status: 'fara_exp', zile: null }
  const zile = zileRamase(doc?.data_expirare, azi)
  if (zile == null) return { status: 'fara_data', zile: null }
  return { status: zile < 0 ? 'expirat' : zile < 30 ? 'expira_30z' : zile < 60 ? 'expira_60z' : 'valid', zile }
}

/**
 * Tipurile OBLIGATORII (după cetățenie) pe care angajatul nu le are deloc. `prezente` = Set(tip_id) din TOATE documentele lui active, nu din
 * cele rămase după filtrele ecranului: un filtru pe stare / categorie nu înseamnă acte lipsă (review #1530 Astra 6.3 P2).
 */
export function lipsaObligatorii(tipuri, cetatenie, prezente) {
  const nonUe = cetatenie === 'non_ue'
  return (tipuri || []).filter(t => t.activ && !t.permite_multiple && (nonUe ? t.obligatoriu_non_ue : t.obligatoriu_ro) && !(prezente || new Set()).has(t.id))
}
/** Map(employee_id → Set(tip_id)) din documentele ACTIVE (activ ≠ false), indiferent de filtrele ecranului. */
export function tipuriPrezentePeAngajat(documente) {
  const m = new Map()
  for (const d of documente || []) {
    if (d.activ === false) continue
    if (!m.has(d.employee_id)) m.set(d.employee_id, new Set())
    m.get(d.employee_id).add(d.tip_id)
  }
  return m
}

// D12 (documentele flotei: doar ULTIMUL document pe (activ, tip)) stă în adminAlerte.js — ultimulDocumentPeTip — lângă alerteFlota, ca să nu
// fie un import circular (acest modul folosește zileRamase de acolo).
