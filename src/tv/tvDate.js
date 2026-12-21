// Dashboard TV de șantier — citirea datelor (DOAR citire, cu drepturile utilizatorului logat / RLS).
// Fiecare slide are cititorul lui: o eroare pe un slide nu golește celelalte și nu se afișează ca „0” (L18).
// Pe ecran NU apar: prețuri, sume, salarii, nume de oameni, telefoane (spec: ecranul îl vede oricine intră în container).
import { ziBucuresti, zileRamase, alerteFlota } from '../adminAlerte.js'

// 'YYYY-MM-DD' ± zile, calculat pe zi calendaristică (fără new Date('YYYY-MM-DD') local, L17)
export function adunaZile(zi, n) {
  const t = Date.parse(`${zi}T00:00:00Z`)
  if (!Number.isFinite(t)) return null
  return new Date(t + n * 86400000).toISOString().slice(0, 10)
}

const ROLURI = [['sudori', 'Sudori'], ['lacatusi', 'Lăcătuși'], ['operatori', 'Operatori'], ['soferi', 'Șoferi'], ['necalificati', 'Necalificați'], ['tesa', 'TESA'], ['altii', 'Alții']]
const nr = v => { const n = Number(v); return Number.isFinite(n) ? n : 0 }

// Oameni azi: rândul din v_pontaj_personal_santier (doar numere pe meserii, fără nume)
export function oameniDinPersonal(rand) {
  if (!rand) return { total: 0, pe: [] }
  const pe = ROLURI.map(([k, l]) => ({ eticheta: l, nr: nr(rand[k]) })).filter(x => x.nr > 0)
  return { total: pe.reduce((s, x) => s + x.nr, 0), pe }
}

export function numeUtilaj(a) {
  if (!a) return 'Utilaj necunoscut'
  return [a.cod_intern, a.nr_inmatriculare, [a.marca, a.model].filter(Boolean).join(' ')].filter(Boolean).join(' · ') || `Utilaj #${a.id}`
}

// Alimentări azi pe șantier, grupate pe utilaj (litri), descrescător
export function alimentariPeUtilaj(randuri, activePeId) {
  const m = new Map()
  for (const r of randuri || []) {
    const k = String(r.active_id ?? 'fara')
    const e = m.get(k) || { active_id: r.active_id ?? null, nume: r.active_id != null ? numeUtilaj(activePeId?.get(String(r.active_id))) : 'Fără utilaj', litri: 0, nr: 0 }
    e.litri += nr(r.cantitate_litri); e.nr += 1
    m.set(k, e)
  }
  const lista = [...m.values()].sort((a, b) => b.litri - a.litri || a.nume.localeCompare(b.nume))
  return { totalLitri: Math.round(lista.reduce((s, x) => s + x.litri, 0) * 10) / 10, lista }
}

// Progres pe tronsoane: lungimea finalizată / totală (aceeași regulă ca în TabTronsoane) + suduri executate / plan
export function progresTronsoane(randuri) {
  const t = randuri || []
  const total = t.reduce((s, r) => s + nr(r.lungime_planificata_km), 0)
  const fin = t.filter(r => r.status === 'finalizat').reduce((s, r) => s + nr(r.lungime_planificata_km), 0)
  const sudPlan = t.reduce((s, r) => s + nr(r.nr_suduri_plan), 0)
  const sudExec = t.reduce((s, r) => s + nr(r.nr_suduri_exec), 0)
  return {
    nr: t.length,
    km: { total: Math.round(total * 100) / 100, finalizat: Math.round(fin * 100) / 100, pct: total > 0 ? Math.round(fin / total * 100) : null },
    suduri: { plan: sudPlan, exec: sudExec, pct: sudPlan > 0 ? Math.round(sudExec / sudPlan * 100) : null },
    inLucruRest: Math.max(0, t.filter(r => r.status !== 'finalizat').length - 5),   // afișate 5; restul se spune pe ecran, nu se ascunde
    inLucru: t.filter(r => r.status !== 'finalizat').slice(0, 5).map(r => ({
      cod: r.cod || r.denumire || '—', status: r.status ? String(r.status).replace(/_/g, ' ') : '—',
      pct: nr(r.nr_suduri_plan) > 0 ? Math.round(nr(r.nr_suduri_exec) / nr(r.nr_suduri_plan) * 100) : null,
    })),
  }
}

// Utilaje: lista ținută de șeful de șantier în raportul zilnic (utilaje_snapshot), cu starea din Logistică
// (în service / deep sleep). Un utilaj trecut „nefuncțional” în raport rămâne defect până îl schimbă managerul.
// L18 (review #1379): „funcțional” DOAR dovedit — raportul spune „functional” ȘI (dacă e legat de un activ) activul e găsit cu starea „Functional”.
// Activ lipsă din răspuns / stare nerecunoscută (în raport sau în Logistică) = „necunoscut”, afișat distinct, niciodată numărat ca funcțional.
const STARI_RAPORT = new Set(['functional', 'nefunctional'])
const STARI_ACTIV = new Set(['Functional', 'Nefunctional'])
export function stareUtilaje(snapshot, activePeId) {
  const lista = (Array.isArray(snapshot) ? snapshot : []).map(u => {
    const legat = u?.active_id != null
    const a = legat ? activePeId?.get(String(u.active_id)) : null
    let stare
    if (legat && !a) stare = 'necunoscut'                                              // activ lipsă din răspuns
    else if (a?.deep_sleep) stare = 'deep_sleep'
    else if (/service/i.test(a?.stare || '')) stare = 'service'
    else if (u?.stare === 'nefunctional' || a?.stare === 'Nefunctional') stare = 'defect'
    else if (!STARI_RAPORT.has(u?.stare) || (a && !STARI_ACTIV.has(a.stare))) stare = 'necunoscut'   // stare nerecunoscută
    else stare = 'functional'
    return { nume: a ? numeUtilaj(a) : (u?.cod || u?.nume || 'Utilaj'), stare, motiv: stare === 'defect' ? (u.motiv || '') : '' }
  })
  const numar = k => lista.filter(u => u.stare === k).length
  return { total: lista.length, functional: numar('functional'), defect: numar('defect'), service: numar('service'), deep_sleep: numar('deep_sleep'),
    necunoscut: numar('necunoscut'), probleme: lista.filter(u => u.stare !== 'functional') }
}

// Alertele de pe ecran, în formatul comun { id, titlu, detaliu, prioritate } (critical = întrerupe rotația)
const NIVEL = { critic: 'critical', urgent: 'week', aproape: 'attention' }
export function alerteDinLogistica(randuri, activeIds) {
  const ids = new Set([...(activeIds || [])].map(String))
  return (randuri || []).filter(r => ids.has(String(r.asset_id))).map(r => ({
    id: `log:${r.tip}:${r.asset_id}`,
    titlu: `${r.nr_inmatriculare || [r.marca, r.model].filter(Boolean).join(' ') || 'Utilaj'}: ${r.mesaj || r.tip}`,
    detaliu: 'Logistică · revizii / telemetrie',
    prioritate: NIVEL[r.nivel] || 'attention',
  }))
}
export function alerteDinDocumente(docs, active, tipuri, azi) {
  return alerteFlota(docs || [], active || [], tipuri || [], azi).map(a => ({
    id: a.id, titlu: a.title, detaliu: a.impact, prioritate: a.priority === 'missing' ? 'attention' : a.priority,
  }))
}
export function alerteDinMeteo(meteo) {
  return (meteo?.alerte || []).map((a, i) => ({ id: `meteo:${i}:${a.titlu}`, titlu: `Vreme: ${a.titlu}`, detaliu: 'Avertizare meteo pentru zona șantierului', prioritate: 'week' }))
}
const ORD = { critical: 0, week: 1, attention: 2 }
export function sorteazaAlerteTv(lista) {
  return [...(lista || [])].sort((a, b) => (ORD[a.prioritate] ?? 3) - (ORD[b.prioritate] ?? 3) || a.titlu.localeCompare(b.titlu))
}

// La o reîmprospătare cu eroare pe un slide, ecranul păstrează ultimele date bune ale slide-ului, marcate „vechi”.
export const CHEI_SLIDE = ['oameni', 'meteo', 'raport', 'alimentari', 'utilaje', 'tronsoane', 'magazie', 'alerte']
export function combinaCuVechi(nou, vechi) {
  if (!vechi) return nou
  const out = { ...nou }
  for (const k of CHEI_SLIDE) {
    // alertele NU se păstrează vechi (review #1379 r2): o listă veche goală ar arăta „0” / „Nicio alertă” ca rezultat curent
    if (k === 'alerte') continue
    if (nou[k] && !nou[k].ok && vechi[k]?.ok) out[k] = { ...vechi[k], vechi: true, eroare: nou[k].eroare }
  }
  return out
}

// Slide-urile citite cu eroare în această încărcare (cu numele lor): „actualizat” se afișează doar când lista e goală (review #1379)
const NUME_SLIDE = { oameni: 'oameni', meteo: 'vremea', raport: 'raportul', alimentari: 'alimentări', utilaje: 'utilaje', tronsoane: 'tronsoane', magazie: 'magazia', alerte: 'alerte' }
export function slideuriPicate(d) {
  // „fără șantier legat” e o stare a proiectului, nu o citire eșuată
  return CHEI_SLIDE.filter(k => d?.[k] && !d[k].ok && d[k].eroare !== 'cod fără șantier legat').map(k => NUME_SLIDE[k])
}

// ---- Citirea din BD -------------------------------------------------------------------------
async function q(promise) {
  const { data, error } = await promise
  if (error) throw error
  return data
}
// rezultatul unui slide: { ok: true, date } sau { ok: false, eroare } — niciodată „gol” la eroare
async function slide(fn) {
  try { return { ok: true, date: await fn() } } catch (e) { return { ok: false, eroare: e?.code ? `cod ${e.code}` : 'citire nereușită' } }
}
// L23 (review #1379): nicio listă tăiată în tăcere.
export const PLAFON_SERVER = 1000
const PAGINA = 500
const BUCATA_IN = 100
const eroare = (code) => Object.assign(new Error(code), { code })
// o listă care atinge plafonul serverului = eroare (nu o listă tăiată)
export function faraPlafon(rows, ce) {
  if ((rows || []).length >= PLAFON_SERVER) throw eroare(`listă tăiată (${ce})`)
  return rows || []
}
// toate rândurile, keyset pe `id` crescător, până la pagina GOALĂ (o pagină mai mică decât cererea nu oprește citirea);
// `fa(dupa)` construiește interogarea (cu .gt('id', dupa) când dupa != null)
export async function toateKeyset(fa, ce) {
  const tot = []
  let dupa = null
  for (let i = 0; ; i++) {
    const d = await q(fa(dupa).order('id', { ascending: true }).limit(PAGINA))
    if (!d || !d.length) return tot
    const ultim = d[d.length - 1].id
    if (dupa != null && !(ultim > dupa)) throw eroare(`paginare blocată (${ce})`)
    tot.push(...d); dupa = ultim
    if (i > 2000) throw eroare(`prea multe pagini (${ce})`)
  }
}
// .in() pe bucăți (lista de id-uri nu se taie), fiecare bucată verificată de plafon
export async function inBucati(ids, fa, ce) {
  const tot = []
  for (let i = 0; i < ids.length; i += BUCATA_IN) tot.push(...faraPlafon(await q(fa(ids.slice(i, i + BUCATA_IN))), ce))
  return tot
}

export async function citesteProiect(client, proiectId) {
  const p = await q(client.from('v_executie_dashboard').select('id,cod_intern,nume,data_termen,site_id').eq('id', proiectId).maybeSingle())
  return p || null
}

// Citește toate slide-urile pentru un proiect. `acum` permite testarea.
export async function citesteTot(client, proiect, acum = new Date()) {
  const azi = ziBucuresti(acum), ieri = adunaZile(azi, -1)
  const siteId = proiect.site_id ?? null
  const faraSite = async () => { throw Object.assign(new Error('fara_site'), { code: 'fără șantier legat' }) }

  const oameni = await slide(async () => siteId == null ? faraSite() : oameniDinPersonal(
    await q(client.from('v_pontaj_personal_santier').select('site_id,data,sudori,lacatusi,operatori,soferi,necalificati,tesa,altii').eq('site_id', siteId).eq('data', azi).maybeSingle())))

  const meteo = await slide(async () => siteId == null ? faraSite() :
    await q(client.from('meteo_cache').select('site_id,curent,prognoza,alerte,actualizat_la').eq('site_id', siteId).maybeSingle()))

  // raportul de ieri + ultimul raport (pentru lista de utilaje)
  const raport = await slide(async () => siteId == null ? faraSite() :
    await q(client.from('rapoarte_zilnice').select('id,data,lucrari_efectuate,probleme,plan_maine').eq('site_id', siteId).eq('data', ieri).maybeSingle()))
  const ultimRaport = await slide(async () => siteId == null ? faraSite() :
    await q(client.from('rapoarte_zilnice').select('data,utilaje_snapshot').eq('site_id', siteId).lte('data', azi).order('data', { ascending: false }).limit(1).maybeSingle()))

  const alimRand = await slide(async () => siteId == null ? faraSite() :
    await toateKeyset(dupa => { let x = client.from('logistica_alimentari').select('id,active_id,cantitate_litri,data_alimentare').eq('site_id', siteId).eq('data_alimentare', azi); if (dupa != null) x = x.gt('id', dupa); return x }, 'alimentări'))

  // utilajele de pe șantier = din ultimul raport + cele alimentate azi
  const ids = new Set()
  if (ultimRaport.ok) for (const u of ultimRaport.date?.utilaje_snapshot || []) if (u?.active_id != null) ids.add(String(u.active_id))
  if (alimRand.ok) for (const r of alimRand.date || []) if (r.active_id != null) ids.add(String(r.active_id))
  const idList = [...ids]   // toate (citite pe bucăți), nu tăiate
  const active = await slide(async () => idList.length ? await inBucati(idList, buc => client.from('logistica_active')
    .select('id,cod_intern,nr_inmatriculare,marca,model,stare,vandut,deep_sleep,logistica_categorii(tip)').in('id', buc), 'utilaje') : [])
  const activePeId = new Map((active.ok ? active.date : []).map(a => [String(a.id), a]))

  // dependențe (review #1379): un slide calculat din alte citiri e „eroare” dacă vreuna a picat — niciodată „zero” / subset prezentat ca proaspăt
  const alimentari = !alimRand.ok ? alimRand : !active.ok ? { ok: false, eroare: `utilajele necitite (${active.eroare})` }
    : { ok: true, date: alimentariPeUtilaj(alimRand.date, activePeId) }
  const utilaje = !ultimRaport.ok ? ultimRaport : !active.ok ? active
    : { ok: true, date: { ...stareUtilaje(ultimRaport.date?.utilaje_snapshot, activePeId), dinData: ultimRaport.date?.data || null } }

  const tronsoane = await slide(async () => progresTronsoane((await toateKeyset(dupa => { let x = client.from('executie_tronsoane')
    .select('id,cod,denumire,status,lungime_planificata_km,nr_suduri_plan,nr_suduri_exec,ordine').eq('proiect_id', proiect.id); if (dupa != null) x = x.gt('id', dupa); return x }, 'tronsoane'))
    .sort((a, b) => (Number(a.ordine ?? 1e9) - Number(b.ordine ?? 1e9)) || (a.id - b.id))))

  // Magazia șantierului: recepțiile confirmate din ultimele 14 zile (fără valori)
  // se afișează ultimele 6; a 7-a citită doar ca să se spună „și altele” (nu se ascunde că există mai multe)
  const magazie = await slide(async () => { const d = await q(client.from('izo_documente_intrare')
    .select('id,furnizor,nr_document,data_document,total_m,total_bucati,stare').eq('proiect_id', proiect.id).eq('stare', 'confirmat')
    .gte('data_document', adunaZile(azi, -14)).order('data_document', { ascending: false }).order('id', { ascending: false }).limit(7))
    const r = (d || []).slice(0, 6); r.maiMulte = (d || []).length > 6; return r })

  // Alerte: logistică (revizii / telemetrie) + documente expirate (ITP / RCA ...) pe utilajele șantierului + meteo
  // dependențele alertelor: lista utilajelor (ultimul raport + alimentările + activele) și meteo; oricare picată = slide-ul alertelor e eroare
  // (bara arată „—” / datele vechi marcate), NU „0 alerte”
  const lipsaAlerte = [[ultimRaport, 'raportul'], [alimRand, 'alimentările'], [active, 'utilajele'], [meteo, 'vremea']].filter(([r]) => !r.ok)
    .filter(([r]) => !(r.eroare === 'cod fără șantier legat'))
  const alerte = lipsaAlerte.length ? { ok: false, eroare: `incomplete: ${lipsaAlerte.map(([, n]) => n).join(', ')} necitite` } : await slide(async () => {
    if (!idList.length) return sorteazaAlerteTv(meteo.ok ? alerteDinMeteo(meteo.date) : [])
    const [glob, docs, tipuri] = await Promise.all([
      inBucati(idList, buc => client.from('v_logistica_alerte_globale').select('tip,nivel,asset_id,marca,model,nr_inmatriculare,mesaj').in('asset_id', buc), 'alerte logistică'),
      inBucati(idList, buc => client.from('logistica_documente').select('id,active_id,entitate_id,entitate_tip,tip_id,data_expirare,fara_expirare').in('active_id', buc), 'documente'),
      q(client.from('logistica_tipuri_documente').select('id,nume')).then(d => faraPlafon(d, 'tipuri de documente')),
    ])
    return sorteazaAlerteTv([
      ...alerteDinLogistica(glob, idList),
      ...alerteDinDocumente(docs, active.ok ? active.date : [], tipuri, azi),
      ...(meteo.ok ? alerteDinMeteo(meteo.date) : []),
    ])
  })

  return {
    azi, ieri,
    termen: { data: proiect.data_termen || null, zile: zileRamase(proiect.data_termen ? String(proiect.data_termen).slice(0, 10) : null, azi) },
    oameni, meteo, raport, alimentari, utilaje, tronsoane, magazie, alerte,
  }
}
