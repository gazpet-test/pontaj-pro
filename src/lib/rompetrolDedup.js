// ============================================================
// Import Rompetrol — fără dublarea alimentărilor la reimport / reîncercare (constatarea #11, 09.12.2026).
//
// Identitatea unei tranzacții din fișier = (vehicul SAU card, ziua, litrii cu 2 zecimale) + al câtelea rând cu aceeași
// cheie este în fișier. Fișierul nu are un număr de tranzacție, iar BD nu păstrează ora importului, deci aceasta e cea mai
// fină cheie pe care o putem compara cu ce e deja scris. Compararea e pe MULȚIMI CU REPETIȚIE: dacă fișierul are 2 rânduri
// cu aceeași cheie și BD are deja 1, unul e duplicat și unul e nou (nu „toate duplicate” / „toate noi”).
//
// Cardurile (GAZPETx) se verifică la fel ca plăcuțele, pe card_combustibil, indiferent de vehiculul pe care a fost
// atribuită ulterior alimentarea sau de starea ei (real_fara_qr, matched) — înainte nu se verificau deloc.
//
// Un rând din BD acoperă cel mult o linie din fișier (contor global pe id). Rândurile pe care importul curent le
// actualizează (QR-urile legate și bonurile comune potrivite) nu se numără: ele SUNT tranzacția liniei legate.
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
// Rândurile completate de un import anterior pe un QR Rompetrol (vezi potrivireDejaLegata).
export const esteLegatDeImport = r => r?.qr_status === 'matched' && r?.qr_sursa === 'rompetrol'
export const normalizeazaCard =s => String(s ?? '').trim().toUpperCase()
export const esteCard = s => /^GAZPET\d+$/.test(normalizeazaCard(s))

export function cheiePlacuta(activeId, data, litri) {
  const l = litri2(litri)
  return activeId == null || typeof data !== 'string' || !ZI.test(data) || l == null ? null : `p|${activeId}|${data}|${l}`
}
export function cheieCard(card, data, litri) {
  const l = litri2(litri)
  return !esteCard(card) || typeof data !== 'string' || !ZI.test(data) || l == null ? null : `c|${normalizeazaCard(card)}|${data}|${l}`
}

// existente: rânduri logistica_alimentari { id, active_id, card_combustibil, data_alimentare, cantitate_litri, bon_comun_id }
// excluse: { ids: id-uri de QR legate în planul curent, bonuri: bon_comun_id potrivite în planul curent }
// Întoarce consuma(cheie) → id-ul rândului din BD care acoperă linia, sau null (linie nouă).
export function creeazaConsumator(existente, { ids = [], bonuri = [] } = {}) {
  const exclusId = new Set(ids.map(String)), exclusBon = new Set(bonuri.map(String))
  const pe = new Map()
  const adauga = (k, id) => { if (!k) return; if (!pe.has(k)) pe.set(k, []); pe.get(k).push(id) }
  for (const r of existente || []) {
    if (r?.id == null || exclusId.has(String(r.id)) || (r.bon_comun_id != null && exclusBon.has(String(r.bon_comun_id)))) continue
    adauga(cheiePlacuta(r.active_id, r.data_alimentare, r.cantitate_litri), r.id)
    adauga(cheieCard(r.card_combustibil, r.data_alimentare, r.cantitate_litri), r.id)
  }
  const folosite = new Set()
  return function consuma(cheie) {
    if (!cheie) throw new Error('Linie Rompetrol fără cheie de comparare (vehicul/card, dată sau litri lipsă).')
    for (const id of pe.get(cheie) || []) {
      if (folosite.has(id)) continue
      folosite.add(id)
      return id
    }
    return null
  }
}

// candidati: [{ rand, cheie }] în ordinea din fișier (rand = numărul rândului din Excel, unic pe linie).
// Întoarce mulțimea rândurilor NOI (neacoperite de BD).
export function randuriNoi(candidati, existente, excluse) {
  const consuma = creeazaConsumator(existente, excluse)
  const noi = new Set()
  for (const c of candidati || []) if (consuma(c.cheie) == null) noi.add(c.rand)
  return noi
}

// La un import anterior, linia legată de un QR NU a scris rând nou: a completat prețul pe rândul QR-ului (qr_status
// 'matched', pret_total = valoarea din fișier, card_combustibil = cardul), iar data / litrii rămân cei din QR
// (potrivire ±0,5 L, ±2 zile). La reimport QR-ul nu mai e „în așteptare”, deci linia trebuie recunoscută aici,
// altfel ar intra ca alimentare nouă. Criteriu: aceeași țintă (vehiculul plăcuței sau cardul), litri ±0,5,
// zi ±2 ȘI aceeași valoare cu 2 zecimale (fără valoare în fișier = nu se poate dovedi → null).
// legate: rânduri { id, active_id, card_combustibil, data_alimentare, cantitate_litri, pret_total }; folosite: Set de id-uri.
const zileIntre = (a, b) => Math.abs(Date.parse(a + 'T00:00:00Z') - Date.parse(b + 'T00:00:00Z')) / 86400000
export function potrivireDejaLegata(legate, folosite, linie, { activeId = null, card = null } = {}) {
  const pret = litri2(linie?.pret_total), litri = Number(linie?.cantitate_litri), data = linie?.data_alimentare
  if (pret == null || !Number.isFinite(litri) || typeof data !== 'string' || !ZI.test(data)) return null
  if ((activeId == null) === (card == null)) throw new Error('potrivireDejaLegata: exact una dintre țintele vehicul / card')
  let best = null, bestScor = null
  for (const r of legate || []) {
    if (r?.id == null || folosite.has(r.id)) continue
    if (activeId != null ? r.active_id !== activeId : normalizeazaCard(r.card_combustibil) !== normalizeazaCard(card)) continue
    if (litri2(r.pret_total) !== pret || typeof r.data_alimentare !== 'string' || !ZI.test(r.data_alimentare)) continue
    const dL = Math.abs(Number(r.cantitate_litri) - litri), dZ = zileIntre(r.data_alimentare, data)
    if (!(dL <= 0.5) || !(dZ <= 2)) continue
    const scor = [dL, dZ, Number(r.id)]
    if (!bestScor || scor[0] < bestScor[0] || (scor[0] === bestScor[0] && (scor[1] < bestScor[1] || (scor[1] === bestScor[1] && scor[2] < bestScor[2])))) { best = r; bestScor = scor }
  }
  if (best) folosite.add(best.id)
  return best
}

// Toate alimentările din intervalul de zile, fără plafonul de 1000 al serverului (keyset pe id până la pagina goală).
// Eroare de citire = excepție: fără lista completă nu se poate decide ce e duplicat (L18 / L23).
export async function citesteAlimentariInterval(db, deLa, panaLa, pas = 1000) {
  if (!ZI.test(String(deLa)) || !ZI.test(String(panaLa))) throw new Error('Interval de zile invalid pentru verificarea duplicatelor.')
  return paginareKeyset((ultim, n) => {
    let q = db.from('logistica_alimentari')
      .select('id, active_id, card_combustibil, data_alimentare, cantitate_litri, bon_comun_id, pret_total, qr_status, qr_sursa')
      .gte('data_alimentare', deLa).lte('data_alimentare', panaLa)
      .order('id', { ascending: true }).limit(n)
    if (ultim != null) q = q.gt('id', ultim)
    return q
  }, pas)
}
