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
// r3: rândurile legate de import NU sunt niciodată dovadă de potrivire exactă (au data / litrii QR-ului), doar vecini.
//
// La „Importă” BD se recitește înaintea oricărei scrieri și se compară cu fotografia analizei (planScriere): pe fiecare
// cheie se sare exact cât a ajuns deja în BD din această intenție (import parțial, răspuns pierdut, reîncercare); orice altă
// schimbare = refuz și reanaliză (L05: reconciliere cu serverul, nu cu starea din ecran). Limită declarată: două importuri SIMULTANE ale aceluiași fișier nu se văd unul pe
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

// Dovezile pentru potrivirea EXACTĂ: rândurile neexcluse care NU sunt „legate de import”. r3 (Jakarinos): rândul legat de un
// QR are data / litrii QR-ului, nu ai liniei din fișier, deci o egalitate exactă cu altă linie nu dovedește că e aceeași
// tranzacție — rândurile legate servesc DOAR ca vecini (linia devine „de verificat”), niciodată ca duplicat sigur.
function dovezi(existente, excluse) {
  const eExclus = exclus(excluse)
  const pe = new Map(), legate = []
  for (const r of existente || []) {
    if (eExclus(r)) continue
    if (esteLegatDeImport(r)) { legate.push(r); continue }
    const k = cheieRand(r)
    if (!k) continue
    if (!pe.has(k)) pe.set(k, [])
    pe.get(k).push(r.id)
  }
  return { pe, legate }
}

// candidati: în ordinea din fișier; existente: rândurile BD din fereastră; excluse: { ids, bonuri } legate în planul curent.
// Întoarce { noi: Set(rand), incerte: Map(rand → [rânduri vecine]), duplicate: Set(rand),
//            baza: Map(cheie → nr. de dovezi exacte în BD), legateIds: [id-urile rândurilor legate, sortate] }.
// baza + legateIds = fotografia analizei, pe care „Importă” o compară cu BD recitit (planScriere).
export function clasificaLinii(candidati, existente, excluse) {
  const { pe, legate } = dovezi(existente, excluse)
  const folosite = new Set(), nepotrivite = [], duplicate = new Set()
  for (const c of candidati || []) {
    if (!c?.cheie) throw new Error('Linie Rompetrol fără cheie de comparare (vehicul/card, dată sau litri lipsă).')
    const id = (pe.get(c.cheie) || []).find(x => !folosite.has(x))
    if (id == null) nepotrivite.push(c)
    else { folosite.add(id); duplicate.add(c.rand) }
  }
  const noi = new Set(), incerte = new Map()
  for (const c of nepotrivite) {
    const v = veciniLegati(legate, c)
    if (v.length) incerte.set(c.rand, v)
    else noi.add(c.rand)
  }
  const baza = new Map([...pe].map(([k, ids]) => [k, ids.length]))
  return { noi, incerte, duplicate, baza, legateIds: legate.map(r => String(r.id)).sort() }
}

// Decizia de scriere la „Importă”, pe BD recitit (r3, Jakarinos: bifele selective + reîncercare).
// intentie = liniile pe care omul a decis să le scrie (noi la analiză + „de verificat” bifate), [{ rand, cheie }] în ORDINEA
// în care modalul le inserează (loturile se scriu în ordine, deci ce a ajuns deja în BD dintr-o încercare anterioară este un
// prefix al fiecărei chei). Pe fiecare cheie: deja_scrise = dovezi acum − dovezi la analiză; se sar primele deja_scrise linii
// ale intenției, restul se scriu. Liniile nebifate nu „consumă” nimic, pentru că nu fac parte din intenție.
// Orice altă schimbare față de fotografia analizei (rânduri legate de QR apărute / dispărute, dovezi șterse, mai multe rânduri
// noi decât intenția) = refuz, fără scriere: se cere reanaliza fișierului.
// Întoarce { ok:true, deScris: Set(rand), dejaScrise } sau { ok:false, motiv }.
export function planScriere(intentie, analiza, existenteAcum, excluse) {
  const { pe, legate } = dovezi(existenteAcum, excluse)
  const legateAcum = legate.map(r => String(r.id)).sort()
  if (legateAcum.join(',') !== (analiza?.legateIds || []).join(',')) {
    return { ok: false, motiv: 'Între timp s-au legat sau dezlegat alimentări de QR în perioada fișierului.' }
  }
  const perCheie = new Map()
  for (const l of intentie || []) {
    if (!l?.cheie) throw new Error('Linie Rompetrol fără cheie de comparare (vehicul/card, dată sau litri lipsă).')
    if (!perCheie.has(l.cheie)) perCheie.set(l.cheie, [])
    perCheie.get(l.cheie).push(l)
  }
  const deScris = new Set()
  let dejaScrise = 0
  for (const [k, linii] of perCheie) {
    const scrise = (pe.get(k)?.length || 0) - (analiza?.baza?.get(k) || 0)
    if (scrise < 0) return { ok: false, motiv: 'Între timp au dispărut din BD alimentări identice cu cele din fișier.' }
    if (scrise > linii.length) return { ok: false, motiv: 'Între timp au apărut în BD mai multe alimentări identice decât are fișierul (alt import în paralel?).' }
    dejaScrise += scrise
    for (const l of linii.slice(scrise)) deScris.add(l.rand)
  }
  return { ok: true, deScris, dejaScrise }
}

// Intenția unui „Procesează” (r4, Jakarinos r3): ce linii fără QR se scriu și în ce ORDINE (plăcuțele, apoi cardurile — ordinea
// inserării). aprobateCurente = bifele din ecran; fixata = bifele înghețate la prima încercare care a început să scrie (sau null).
// La reîncercare se folosește MEREU intenția înghețată, oricum s-ar fi schimbat bifele între timp.
// r5 (Jakarinos r4): intenția înghețată e legată de GENERAȚIA analizei: fixata = { generatie, aprobate } și se folosește doar
// pentru aceeași generație (bifele unui fișier vechi nu ajung niciodată în analiza unui fișier nou).
// rezultate = matchResults din modal; candidati = plan.candidati. Întoarce { aprobate, placute, carduri, intentie }.
export function intentieImport(rezultate, candidati, aprobateCurente, fixata = null, generatie = null) {
  const valabila = fixata && fixata.generatie === generatie ? fixata.aprobate : null
  const aprobate = new Set(valabila ?? aprobateCurente ?? [])
  const bifate = (rezultate?.incerte || []).filter(i => aprobate.has(i.rand))
  const placute = [
    ...(rezultate?.matched || []).flatMap(m => m.alimentari_noi.map(a => ({ a, activ: m.activ }))),
    ...bifate.filter(i => i.tip === 'placuta').map(i => ({ a: i.linie, activ: i.activ })),
  ]
  const carduri = [
    ...(rezultate?.carduriFaraQR || []).flatMap(c => c.alimentari.map(a => ({ a, card: c.vehicul }))),
    ...bifate.filter(i => i.tip === 'card').map(i => ({ a: i.linie, card: i.vehicul })),
  ]
  const peRand = new Map((candidati || []).map(c => [c.rand, c]))
  const intentie = [...placute, ...carduri].map(({ a }) => {
    const c = peRand.get(a.raw_row)
    if (!c) throw new Error('Linie fără analiză (rândul ' + a.raw_row + '); încarcă din nou fișierul.')
    return c
  })
  return { aprobate, placute, carduri, intentie }
}

// Toate rândurile întoarse de o interogare ordonată după id (keyset până la pagina goală, fără plafonul de 1000 al
// serverului). construieste() → interogare nouă fără ordine / limită. Eroare = excepție (L18 / L23).
// r6 (aceeași clasă ca Jakarinos r2 la Magazie): o pagină fără listă (data lipsă / nu e tablou) și fără eroare NU încheie
// citirea — e eroare; doar pagina goală [] o încheie.
export function citesteToate(construieste, pas = 1000) {
  return paginareKeyset(async (ultim, n) => {
    let q = construieste().order('id', { ascending: true }).limit(n)
    if (ultim != null) q = q.gt('id', ultim)
    const r = await q
    if (!r?.error && !Array.isArray(r?.data)) return { data: null, error: new Error('Citire incompletă: o pagină a venit fără listă. Nimic nu a fost scris.') }
    return r
  }, pas)
}

// Toate alimentările din intervalul de zile (pentru comparare).
export async function citesteAlimentariInterval(db, deLa, panaLa, pas = 1000) {
  if (!ZI.test(String(deLa)) || !ZI.test(String(panaLa))) throw new Error('Interval de zile invalid pentru verificarea duplicatelor.')
  return citesteToate(() => db.from('logistica_alimentari')
    .select('id, active_id, card_combustibil, data_alimentare, cantitate_litri, bon_comun_id, pret_total, qr_status, qr_sursa')
    .gte('data_alimentare', deLa).lte('data_alimentare', panaLa), pas)
}
