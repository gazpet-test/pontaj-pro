// echipePlanListe.js — ORDINEA în care fila „👥 Echipe” arată oamenii și utilajele, ca nimeni să nu caute prin sute de nume (logică PURĂ, fără React / client).
// Pornit din modulul livrat de un coleg (livrare_echipe/echipePlanListe.js), revizuit și rescris pe regulile owner-ului din 30.12.2026:
//   • OAMENII pornesc din ULTIMA zi ANTERIOARĂ cu oameni PREZENȚI pontați pe șantierul proiectului (norma goală = prezent; codul de absență = absent,
//     ca în instruiriZilnice/instruiriApi.js). Zilele cu doar absențe (sărbători, concedii) se sar. Nu se așteaptă pontajul zilei și nu se blochează nimic.
//     Grupați după echipa din ziua aceea (planul, apoi instruiri_prezenta.echipa), în ordinea echipelor; în grup, în ordinea pontării (created_at, apoi id).
//     Pontajul zilei planificate, dacă există, doar COMPLETEAZĂ: nou pontat = sus la „Nealocați” cu „nou”; absent = rămâne în echipă, marcat „absent”.
//   • UTILAJELE / MAȘINILE în ordinea ultimei alimentări PE ȘANTIERUL PROIECTULUI (cea mai recentă sus; la aceeași dată, id descrescător).
//     „Alimentate recent” = ultimele 3 zile CU ALIMENTĂRI pe acel șantier (nu zile calendaristice), până la ziua planificată inclusiv.
// Rândurile invalide nu dispar tăcut: se întorc în `ignorate` (L12).
import { norm } from '../lib/diacritice.js'

const RE_ZI = /^\d{4}-\d{2}-\d{2}$/
export const ziBuna = s => {
  if (typeof s !== 'string' || !RE_ZI.test(s)) return false
  const [y, m, d] = s.split('-').map(Number), t = new Date(Date.UTC(y, m - 1, d))
  return y >= 1900 && t.getUTCFullYear() === y && t.getUTCMonth() === m - 1 && t.getUTCDate() === d
}
const idBun = x => (typeof x === 'number' && Number.isSafeInteger(x) && x > 0) || (typeof x === 'string' && /^[1-9]\d{0,15}$/.test(x))
const zileIntre = (a, b) => { const p = s => Date.UTC(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10)); return Math.round((p(b) - p(a)) / 86400000) }
const fmt = z => z.slice(8, 10) + '.' + z.slice(5, 7)
const fmtAn = z => fmt(z) + '.' + z.slice(0, 4)
// momentul înregistrării: Date.parse (formatele „…Z” și „…+00:00” se compară corect); lipsă / ilizibil = la final, apoi după id
const moment = r => { const t = Date.parse(r?.created_at ?? ''); return Number.isFinite(t) ? t : Infinity }
const absentRand = r => typeof r.norma === 'string' && r.norma.trim() !== ''

// ── Pontajul șantierului, pe zile ──────────────────────────────────────────────────────────────────────────────────────────────
// randuri: [{ id, employee_id, site_id, date, norma, created_at }] → { zile: Map(zi → { prezenti: [eid în ordinea pontării], absenti: Set }), cuPrezenti: [zile crescător], ignorate }
// Același om și prezent și absent în aceeași zi (n-ar trebui: UNIQUE pe om + zi) = prezent (lucrul e dovedit), raportat în `neclari`.
export function pontajPeZile(randuri, siteId) {
  const ignorate = [], zile = new Map()
  if (!Array.isArray(randuri)) return { zile, cuPrezenti: [], ignorate: [{ sursa: 'pontaj', rand: randuri }], neclari: [] }
  const bune = []
  for (const r of randuri) {
    if (!r || !idBun(r.employee_id) || !ziBuna(r.date) || !(r.norma == null || typeof r.norma === 'string')) { ignorate.push({ sursa: 'pontaj', rand: r }); continue }
    if (String(r.site_id) !== String(siteId)) continue   // alt șantier: nu e pontajul proiectului (filtrul e și pe server)
    bune.push(r)
  }
  bune.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0) || moment(a) - moment(b) || (Number(a.id) || 0) - (Number(b.id) || 0))
  const neclari = []
  for (const r of bune) {
    const z = zile.get(r.date) || { prezenti: [], absenti: new Set(), vazuti: new Set() }
    const e = Number(r.employee_id)
    if (absentRand(r)) { if (z.vazuti.has(e)) neclari.push({ zi: r.date, employee_id: e }); else z.absenti.add(e) }
    else if (!z.vazuti.has(e)) { if (z.absenti.delete(e)) neclari.push({ zi: r.date, employee_id: e }); z.prezenti.push(e); z.vazuti.add(e) }
    zile.set(r.date, z)
  }
  for (const z of zile.values()) delete z.vazuti
  const cuPrezenti = [...zile.entries()].filter(([, z]) => z.prezenti.length).map(([d]) => d).sort()
  return { zile, cuPrezenti, ignorate, neclari }
}
// ziua de referință = ultima ZI NORMALĂ de lucru strict anterioară lui `zi` (decizia owner-ului 30.12.2026, varianta A): o zi cu cel puțin jumătate din
// prezența obișnuită a șantierului = mediana zilelor anterioare cu prezenți din fereastra citită. Zilele cu doar absențe și cele cu foarte puțini
// oameni (sărbători, weekend de gardă) se sar. null = nicio zi cu prezenți în fereastră.
export function ziReferinta(pz, zi) {
  const inainte = pz.cuPrezenti.filter(d => d < zi)
  if (!inainte.length) return null
  const nr = d => pz.zile.get(d).prezenti.length
  const n = inainte.map(nr).sort((a, b) => a - b), m = n.length
  const mediana = m % 2 ? n[(m - 1) / 2] : (n[m / 2 - 1] + n[m / 2]) / 2
  // jumătate dintre zile sunt cel puțin cât mediana, deci există mereu o zi peste prag
  return inainte.filter(d => nr(d) * 2 >= mediana).pop()
}
// verdictul unui om într-o zi: 'prezent' | 'absent' | 'nepontat' (ziua are pontaj, omul nu) | null (ziua nu are pontaj deloc)
export function verdictPontaj(pz, eid, zi) {
  const z = pz.zile.get(zi)
  if (!z) return null
  const e = Number(eid)
  return z.prezenti.includes(e) ? 'prezent' : z.absenti.has(e) ? 'absent' : 'nepontat'
}

// ── Sămânța planului când proiectul nu are încă nicio zi planificată ───────────────────────────────────────────────────────────
// Oamenii prezenți în ziua de referință (ultima anterioară lunii cu prezenți), grupați după echipa din instruiri_prezenta (o literă A–Z) în ordinea literelor;
// fără echipă = grup separat. Întoarce sursa în forma unei zile planificate ({ zi, echipe, baza }) + ordinea oamenilor (fără echipă întâi, apoi pe echipe).
// litera echipei din instruiri_prezenta (o literă A–Z); altceva = fără echipă (O SINGURĂ definiție, L19)
export const literaEchipa = l => (typeof l === 'string' && /^[A-Z]$/.test(l) ? l : null)
// rândurile instruirilor unei zile → Map(employee_id → literă); cei marcați absenți și cei fără literă validă nu intră
export const literePeOm = randuri => new Map((randuri || []).filter(r => r && r.prezent !== false && literaEchipa(r.echipa) && idBun(r.employee_id)).map(r => [Number(r.employee_id), r.echipa]))
// ultima zi (cea mai recentă) care are cel puțin un om prezent cu echipă validă în instruiri; null = niciuna
export function ultimaZiCuEchipe(randuri) {
  let d = null
  for (const r of randuri || []) if (r && r.prezent !== false && literaEchipa(r.echipa) && idBun(r.employee_id) && ziBuna(r.data) && (!d || r.data > d)) d = r.data
  return d
}
export function samantaDinPontaj({ pz, luni, echipaInstruiri = new Map() }) {
  const R = ziReferinta(pz, luni)
  if (!R) return { zi: null, echipe: [], baza: {}, ordineOameni: [], faraEchipa: [] }
  const prezenti = pz.zile.get(R).prezenti
  const litera = e => literaEchipa(echipaInstruiri.get(Number(e)))
  const litere = [...new Set(prezenti.map(litera).filter(Boolean))].sort()
  const echipe = litere.map(l => ({ id: 'p:' + l, nume: 'Echipa ' + l }))
  const baza = {}, faraEchipa = []
  for (const e of prezenti) { const l = litera(e); if (l) baza['o:' + e] = 'p:' + l; else faraEchipa.push(e) }
  const ordineOameni = [...faraEchipa, ...litere.flatMap(l => prezenti.filter(e => litera(e) === l))]
  return { zi: R, echipe, baza, ordineOameni, faraEchipa }
}

// ── Utilaje și mașini: ordinea după alimentări ─────────────────────────────────────────────────────────────────────────────────
// Intrări: active [{ id, vandut, data_vanzare, faraAlimentare }], alimentari [{ id, active_id, site_id (poate fi null), data_alimentare }],
// alocateLogistica [active_id] (alocare aprobată pe șantier în zi). Ieșire: trei secțiuni + info pe utilaj; un utilaj apare O SINGURĂ dată.
export function etichetaAlimentare(ultima, zi) {
  if (!ziBuna(ultima) || !ziBuna(zi) || ultima > zi) return null
  const n = zileIntre(ultima, zi)
  return n === 0 ? 'alimentat azi' : n === 1 ? 'alimentat ieri' : n <= 6 ? `alimentat acum ${n} zile` : 'alimentat ' + fmtAn(ultima)
}
export function ordineUtilaje({ zi, siteId, alimentari, active, alocateLogistica = [], zileRecente = 3, ziEticheta = zi } = {}) {
  const ignorate = [], acts = new Map(), aloc = new Set(), local = new Map(), global = new Map(), dateLocale = new Set()
  if (!ziBuna(zi)) ignorate.push({ sursa: 'zi', rand: zi })
  if (!idBun(siteId)) ignorate.push({ sursa: 'siteId', rand: siteId })
  if (!Number.isInteger(zileRecente) || zileRecente < 0) { ignorate.push({ sursa: 'zileRecente', rand: zileRecente }); zileRecente = 0 }
  for (const a of Array.isArray(active) ? active : (ignorate.push({ sursa: 'active', rand: active }), [])) {
    if (!a || !idBun(a.id) || (a.data_vanzare != null && !ziBuna(a.data_vanzare))) ignorate.push({ sursa: 'active', rand: a })
    else if (!acts.has(String(a.id))) acts.set(String(a.id), a)
  }
  for (const x of Array.isArray(alocateLogistica) ? alocateLogistica : []) { if (idBun(x)) aloc.add(String(x)); else ignorate.push({ sursa: 'alocateLogistica', rand: x }) }
  // cea mai recentă: dată descrescătoare, apoi id descrescător
  const maiNou = (a, b) => a.data_alimentare > b.data_alimentare || (a.data_alimentare === b.data_alimentare && Number(a.id) > Number(b.id))
  for (const r of Array.isArray(alimentari) ? alimentari : (ignorate.push({ sursa: 'alimentari', rand: alimentari }), [])) {
    // site_id NULL = alimentare fără șantier: e o alimentare „în altă parte”, nu dispare (cerința din brief)
    if (!r || !idBun(r.id) || !idBun(r.active_id) || !(r.site_id == null || idBun(r.site_id)) || !ziBuna(r.data_alimentare)) { ignorate.push({ sursa: 'alimentari', rand: r }); continue }
    if (!ziBuna(zi) || r.data_alimentare > zi) continue   // după ziua planificată = nu contează pentru ea
    const k = String(r.active_id)
    if (!global.has(k) || maiNou(r, global.get(k))) global.set(k, r)
    if (r.site_id != null && String(r.site_id) === String(siteId)) {
      dateLocale.add(r.data_alimentare)
      if (!local.has(k) || maiNou(r, local.get(k))) local.set(k, r)
    }
  }
  const recenteDate = new Set([...dateLocale].sort().reverse().slice(0, zileRecente))
  const info = new Map(), recente = [], faraRecenta = [], faraAlimentare = []
  for (const [k, a] of acts) {
    if (a.vandut === true && (!a.data_vanzare || !ziBuna(zi) || a.data_vanzare <= zi)) continue
    const l = local.get(k), g = global.get(k)
    const altSantier = !!(g && (g.site_id == null || String(g.site_id) !== String(siteId)) && (!l || maiNou(g, l)))
    info.set(k, { ultimaLocal: l?.data_alimentare || null, eticheta: l ? etichetaAlimentare(l.data_alimentare, ziEticheta < zi ? ziEticheta : zi) : null, altSantier, alocat: aloc.has(k) })
    // un utilaj marcat „fără alimentare” care TOTUȘI are alimentare recentă pe șantier merge la „recente” (datele bat marcajul)
    if (l && recenteDate.has(l.data_alimentare)) recente.push(a)
    else if (a.faraAlimentare === true) faraAlimentare.push(a)
    else faraRecenta.push(a)
  }
  const ord = (a, b) => {
    const x = local.get(String(a.id)), y = local.get(String(b.id))
    if (x && y) return maiNou(x, y) ? -1 : maiNou(y, x) ? 1 : 0
    if (x || y) return x ? -1 : 1
    const ax = aloc.has(String(a.id)), bx = aloc.has(String(b.id))
    if (ax !== bx) return ax ? -1 : 1
    return Number(a.id) - Number(b.id)
  }
  return { recente: recente.sort(ord), faraRecenta: faraRecenta.sort(ord), faraAlimentare: faraAlimentare.sort(ord), info, ignorate }
}

// ── Secțiunile coloanei „Nealocați” și marcajele cartonașelor pentru ziua aleasă ──────────────────────────────────────────────
// plan (echipePlanLogica), i = indicele zilei; pz = pontajPeZile(...) sau null (pontaj necitit); echipaLaZi(cheie, zi) = echipa omului în ziua de referință
// (planul, apoi instruirile) sau null; utilaje = ordineUtilaje(...) pentru ziua aleasă sau null (alimentări necitite).
// Ieșire: [{ id, titlu, chei, pliat, tip }] — fiecare cheie din Nealocați apare EXACT o dată (verificat de teste).
export function sectiuniNealocati({ plan, i, pz, echipaLaZi = () => null, utilaje, cheiNealocati }) {
  const zi = plan.zile[i]
  const nea = cheiNealocati || plan.ordine.filter(c => plan.alocare[c][i] === null)
  const oameni = nea.filter(c => c.startsWith('o:')), active = nea.filter(c => !c.startsWith('o:'))
  const pus = new Set(), sect = []
  const adauga = (id, titlu, chei, pliat, tip) => { const l = chei.filter(c => !pus.has(c)); l.forEach(c => pus.add(c)); sect.push({ id, titlu, chei: l, pliat, tip }) }
  const eti = c => plan.resurse[c]?.eticheta || ''
  const alfabetic = l => [...l].sort((a, b) => eti(a).localeCompare(eti(b), 'ro') || (a < b ? -1 : 1))
  if (pz) {
    const nSet = new Set(oameni)
    const R = ziReferinta(pz, zi), D = pz.zile.get(zi)
    const prezR = new Set(R ? pz.zile.get(R).prezenti : [])
    if (D) adauga('noi', 'Pontați nou ' + fmt(zi), D.prezenti.map(e => 'o:' + e).filter(c => nSet.has(c) && !prezR.has(Number(c.slice(2)))), false, 'om')
    if (R) {
      const ordEchipe = new Map(plan.echipe.map((e, k) => [e.id, k]))
      const lista = pz.zile.get(R).prezenti.map((e, k) => ({ c: 'o:' + e, k })).filter(x => nSet.has(x.c))
      // fără echipă în ziua aceea = primii; apoi pe echipe, în ordinea echipelor; o echipă care nu mai e în plan = la final
      const rang = x => { const e = echipaLaZi(x.c, R); return e == null ? -1 : ordEchipe.has(e) ? ordEchipe.get(e) : 1e6 }
      lista.sort((a, b) => rang(a) - rang(b) || a.k - b.k)
      adauga('pontati', 'Pontați ' + fmt(R), lista.map(x => x.c), false, 'om')
    }
    adauga('alti', 'Alți angajați', alfabetic(oameni), true, 'om')
  } else {
    adauga('alti', 'Angajați (pontajul nu s-a putut citi)', alfabetic(oameni), true, 'om')
  }
  if (utilaje) {
    const nSet = new Set(active)
    const cheiDin = lista => lista.map(a => ['u:' + a.id, 'm:' + a.id].find(c => nSet.has(c))).filter(Boolean)
    adauga('recente', 'Alimentate recent', cheiDin(utilaje.recente), false, 'activ')
    adauga('fara_recenta', 'Fără alimentare recentă', cheiDin(utilaje.faraRecenta), true, 'activ')
    adauga('fara_alimentare', 'Fără alimentare (remorci etc.)', cheiDin(utilaje.faraAlimentare), true, 'activ')
    adauga('alte_active', 'Alte utilaje / mașini', alfabetic(active), true, 'activ')   // ex. vândute după ziua planificată, dar încă în plan
  } else {
    adauga('alte_active', 'Utilaje și mașini (alimentările nu s-au putut citi)', alfabetic(active), true, 'activ')
  }
  return sect.filter(s => s.chei.length)
}

// marcajele discrete ale zilei: { cheie: [{ text, ton: 'nou'|'absent'|'nepontat'|'alimentare'|'alt_santier' }] }
// Oamenii DIN ECHIPE: absent (pontajul zilei) / nepontat <zi> (nu apare în ultima zi cu prezenți) — nimeni nu e scos din echipă.
// Oamenii din Nealocați: „nou” dacă sunt pontați azi și nu erau în ziua de referință. Utilajele: alimentarea + „ultima alimentare pe alt șantier”.
export function marcajeZi({ plan, i, pz, utilaje }) {
  const zi = plan.zile[i], out = {}
  const pune = (c, m) => (out[c] ||= []).push(m)
  if (pz) {
    const R = ziReferinta(pz, zi), D = pz.zile.get(zi)
    const prezR = new Set(R ? pz.zile.get(R).prezenti : [])
    for (const c of plan.ordine) {
      if (!c.startsWith('o:')) continue
      const e = Number(c.slice(2)), inEchipa = plan.alocare[c][i] !== null
      if (D) {
        const v = verdictPontaj(pz, e, zi)
        if (v === 'absent') pune(c, { text: 'absent', ton: 'absent' })
        else if (v === 'prezent' && !inEchipa && !prezR.has(e)) pune(c, { text: 'nou', ton: 'nou' })
        else if (v === 'nepontat' && inEchipa) pune(c, { text: 'nepontat ' + fmt(zi), ton: 'nepontat' })
      } else if (R && inEchipa && !prezR.has(e)) {
        pune(c, pz.zile.get(R).absenti.has(e) ? { text: 'absent ' + fmt(R), ton: 'absent' } : { text: 'nepontat ' + fmt(R), ton: 'nepontat' })
      }
    }
  }
  if (utilaje) {
    for (const c of plan.ordine) {
      if (c.startsWith('o:')) continue
      const inf = utilaje.info.get(c.slice(2))
      if (!inf) continue
      if (inf.eticheta) pune(c, { text: inf.eticheta, ton: 'alimentare' })
      if (inf.altSantier) pune(c, { text: 'ultima alimentare pe alt șantier', ton: 'alt_santier' })
    }
  }
  return out
}

// căutarea caută MEREU în toate secțiunile (inclusiv cele pliate): fără diacritice, pe etichetă / funcție / detaliu
export const potrivesteText = (r, text) => { const q = norm(text).trim(); return !q || [r?.eticheta, r?.functie, r?.meserie, r?.detaliu].some(v => norm(v).includes(q)) }
