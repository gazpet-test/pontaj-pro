// ============================================================
// Import Rompetrol — fără dublarea alimentărilor la reimport / reîncercare (constatarea #11, 09.12.2026).
//
// Identitatea unei tranzacții din fișier = (vehicul SAU card, ziua, litrii cu 2 zecimale) + al câtelea rând cu aceeași
// cheie este în fișier. Fișierul nu are un număr de tranzacție, iar BD nu păstrează ora importului, deci aceasta e cea mai
// fină cheie pe care o putem compara cu ce e deja scris. Compararea e pe MULȚIMI CU REPETIȚIE: dacă fișierul are 2 rânduri
// cu aceeași cheie și BD are deja 1, unul e duplicat și unul e nou (nu „toate duplicate” / „toate noi”).
//
// r2 (Jakarinos): fiecare rând din BD are O SINGURĂ cheie, deci asocierea rând ↔ linie e unu-la-unu și nu depinde de ordine:
//   * rândul cu card GAZPETx în card_combustibil = tranzacție de pe card (cheie de card), indiferent de vehiculul pe care a
//     fost atribuit ulterior sau de starea lui (real_fara_qr, matched) — înainte, cardurile nu se verificau deloc;
//   * orice alt rând = tranzacție pe vehicul (cheie de plăcuță).
//   În raportul Rompetrol o tranzacție apare într-o singură secțiune (cardul ei sau plăcuța), deci un rând nu poate acoperi
//   și o linie de card, și una de plăcuță.
//
// Rândurile pe care importul curent le actualizează (QR-urile legate și bonurile comune potrivite) nu se numără: ele SUNT
// tranzacția liniei legate.
//
// r2: potrivirea APROXIMATIVĂ nu mai decide singură. La un import anterior, linia legată de un QR a completat prețul pe rândul
// QR-ului (qr_status 'matched', qr_sursa 'rompetrol'), iar data / litrii au rămas ai QR-ului (±0,5 L, ±2 zile față de fișier).
// O linie fără potrivire exactă care are un astfel de rând „vecin” (aceeași țintă, ±0,5 L, ±2 zile, ORICE valoare) este
// „de verificat”: nu se importă decât dacă omul o bifează explicit în ecran. Fără vecin = nouă.
//
// La „Importă” verificarea se reface pe BD recitit, înaintea oricărei scrieri: după un import parțial (lot eșuat,
// rezultat necunoscut, pagină reîncărcată), aceeași cerere nu mai scrie ce a ajuns deja în BD (L05: reconciliere cu
// serverul, nu cu starea din ecran). Limită declarată: două importuri SIMULTANE ale aceluiași fișier nu se văd unul pe
// altul — pentru asta e nevoie de o cheie unică în BD (propunere separată, cu migrare).
// ============================================================
import { paginareKeyset } from '../hrDeciziiUtil.js'

const ZI = /^\d{4}-\d{2}-\d{2}$/
const litri2 = v => {
  const n = typeof v === 'number' ? v : (typeof v === 'string' && v.trim() !== '' ? Number(v) : NaN)
  return Number.isFinite(n) ? n.toFixed(2) : null
}
// Ziua 'YYYY-MM-DD' ± n zile, pe calendar (fără ora locală trecută prin UTC; L17).
export function ziPlus(zi, n) {
  if (typeof zi !== 'string' || !ZI.test(zi)) throw new Error('ziPlus: zi invalidă')
  return new Date(Date.UTC(Number(zi.slice(0, 4)), Number(zi.slice(5, 7)) - 1, Number(zi.slice(8, 10)) + n)).toISOString().slice(0, 10)
}
const zileIntre = (a, b) => Math.abs(Date.parse(a + 'T00:00:00Z') - Date.parse(b + 'T00:00:00Z')) / 86400000

// Rândurile completate de un import anterior pe un QR Rompetrol.
export const esteLegatDeImport = r => r?.qr_status === 'matched' && r?.qr_sursa === 'rompetrol'
export const normalizeazaCard = s => String(s ?? '').trim().toUpperCase()
export const esteCard = s => /^GAZPET\d+$/.test(normalizeazaCard(s))

export function cheiePlacuta(activeId, data, litri) {
  const l = litri2(litri)
  return activeId == null || typeof data !== 'string' || !ZI.test(data) || l == null ? null : `p|${activeId}|${data}|${l}`
}
export function cheieCard(card, data, litri) {
  const l = litri2(litri)
  return !esteCard(card) || typeof data !== 'string' || !ZI.test(data) || l == null ? null : `c|${normalizeazaCard(card)}|${data}|${l}`
}
// Cheia UNICĂ a unui rând din BD (r2): cardul GAZPETx are prioritate, altfel vehiculul.
export const cheieRand = r => esteCard(r?.card_combustibil)
  ? cheieCard(r.card_combustibil, r.data_alimentare, r.cantitate_litri)
  : cheiePlacuta(r?.active_id, r?.data_alimentare, r?.cantitate_litri)

// Linie candidată (din fișier): { rand, cheie, activeId | card, data_alimentare, cantitate_litri }.
export function candidat(rand, linie, { activeId = null, card = null }) {
  if ((activeId == null) === (card == null)) throw new Error('candidat: exact una dintre țintele vehicul / card')
  return {
    rand, activeId, card: card == null ? null : normalizeazaCard(card),
    data_alimentare: linie.data_alimentare, cantitate_litri: linie.cantitate_litri,
    cheie: card != null ? cheieCard(card, linie.data_alimentare, linie.cantitate_litri) : cheiePlacuta(activeId, linie.data_alimentare, linie.cantitate_litri),
  }
}

const exclus = ({ ids = [], bonuri = [] } = {}) => {
  const exclusId = new Set(ids.map(String)), exclusBon = new Set(bonuri.map(String))
  return r => r?.id == null || exclusId.has(String(r.id)) || (r.bon_comun_id != null && exclusBon.has(String(r.bon_comun_id)))
}

// Rândurile „legate de import” vecine cu linia: aceeași țintă, ±0,5 L, ±2 zile (orice valoare). Fără efecte.
export function veciniLegati(legate, c) {
  const litri = Number(c?.cantitate_litri)
  if (!Number.isFinite(litri) || typeof c?.data_alimentare !== 'string' || !ZI.test(c.data_alimentare)) return []
  return (legate || []).filter(r =>
    (c.card != null ? normalizeazaCard(r.card_combustibil) === c.card : r.active_id === c.activeId)
    && typeof r.data_alimentare === 'string' && ZI.test(r.data_alimentare)
    && Math.abs(Number(r.cantitate_litri) - litri) <= 0.5 && zileIntre(r.data_alimentare, c.data_alimentare) <= 2)
}

// candidati: în ordinea din fișier; existente: rândurile BD din fereastră; excluse: { ids, bonuri } legate în planul curent.
// Întoarce { noi: Set(rand), incerte: Map(rand → [rânduri vecine]), duplicate: Set(rand) }.
export function clasificaLinii(candidati, existente, excluse) {
  const eExclus = exclus(excluse)
  const pe = new Map()
  for (const r of existente || []) {
    if (eExclus(r)) continue
    const k = cheieRand(r)
    if (!k) continue
    if (!pe.has(k)) pe.set(k, [])
    pe.get(k).push(r.id)
  }
  const folosite = new Set(), nepotrivite = [], duplicate = new Set()
  for (const c of candidati || []) {
    if (!c?.cheie) throw new Error('Linie Rompetrol fără cheie de comparare (vehicul/card, dată sau litri lipsă).')
    const id = (pe.get(c.cheie) || []).find(x => !folosite.has(x))
    if (id == null) nepotrivite.push(c)
    else { folosite.add(id); duplicate.add(c.rand) }
  }
  const legate = (existente || []).filter(r => esteLegatDeImport(r) && !eExclus(r) && !folosite.has(r.id))
  const noi = new Set(), incerte = new Map()
  for (const c of nepotrivite) {
    const v = veciniLegati(legate, c)
    if (v.length) incerte.set(c.rand, v)
    else noi.add(c.rand)
  }
  return { noi, incerte, duplicate }
}

// Decizia de scriere la „Importă” (pe BD recitit): linia se scrie doar dacă e nouă ACUM, sau e „de verificat” ACUM și omul a
// bifat-o explicit. aprobate = Set(rand) bifate în ecran.
export const deScris = (clasificare, aprobate) => rand =>
  clasificare.noi.has(rand) || (clasificare.incerte.has(rand) && aprobate.has(rand))

// Toate rândurile întoarse de o interogare ordonată după id (keyset până la pagina goală, fără plafonul de 1000 al
// serverului). construieste() → interogare nouă fără ordine / limită. Eroare = excepție (L18 / L23).
export function citesteToate(construieste, pas = 1000) {
  return paginareKeyset((ultim, n) => {
    let q = construieste().order('id', { ascending: true }).limit(n)
    if (ultim != null) q = q.gt('id', ultim)
    return q
  }, pas)
}

// Toate alimentările din intervalul de zile (pentru comparare).
export async function citesteAlimentariInterval(db, deLa, panaLa, pas = 1000) {
  if (!ZI.test(String(deLa)) || !ZI.test(String(panaLa))) throw new Error('Interval de zile invalid pentru verificarea duplicatelor.')
  return citesteToate(() => db.from('logistica_alimentari')
    .select('id, active_id, card_combustibil, data_alimentare, cantitate_litri, bon_comun_id, pret_total, qr_status, qr_sursa')
    .gte('data_alimentare', deLa).lte('data_alimentare', panaLa), pas)
}
