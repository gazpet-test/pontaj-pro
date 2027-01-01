// Dashboard TV de șantier — citirea datelor (DOAR citire, cu drepturile utilizatorului logat / RLS).
// Fiecare slide are cititorul lui: o eroare pe un slide nu golește celelalte și nu se afișează ca „0” (L18).
// Pe ecran NU apar: prețuri, sume, salarii, nume de oameni, telefoane (spec: ecranul îl vede oricine intră în container).
// Folosit de ecranul TV (/tv/:proiect) ȘI de fila „📊 Dashboard” din Execuție (DashboardLucrare.jsx): aceeași sursă, aceeași logică.
import { ziBucuresti, zileRamase } from '../adminAlerte.js'
import { calculeazaAlerte } from './tvAlerte.js'
import { progresLucrare, cuConcurenta, TIPURI_SUDURA_NUMARATE, STARI_SUDURA_NUMARATE } from './tvProgres.js'
import {
  sumarComenziFurnizor, sumarCereri, inceputZiBucuresti, CF_CITITE, CF_DESCHISE, CF_RECEPTIONATE, CERERI_DESCHISE, ZILE_RECENTE,
} from './tvComenzi.js'
import { sumarContract, citesteContract, situatiiNeincasate, citesteSituatii, autorizatiiLaOameni, citesteAutorizatii } from './dashFila.js'
import { citesteUrgenteTv } from './tichete.js'

// 'YYYY-MM-DD' ± zile, calculat pe zi calendaristică (fără new Date('YYYY-MM-DD') local, L17)
export function adunaZile(zi, n) {
  const t = Date.parse(`${zi}T00:00:00Z`)
  if (!Number.isFinite(t)) return null
  return new Date(t + n * 86400000).toISOString().slice(0, 10)
}

const ROLURI = [['sudori', 'Sudori'], ['lacatusi', 'Lăcătuși'], ['operatori', 'Operatori'], ['soferi', 'Șoferi'], ['necalificati', 'Necalificați'], ['tesa', 'TESA'], ['altii', 'Alții']]
const nr = v => { const n = Number(v); return Number.isFinite(n) ? n : 0 }

// Oameni azi: rândul din v_pontaj_personal_santier (doar numere pe meserii, fără nume).
// Vederea numără doar PREZENȚII (reparată separat în BD); o zi cu toți absenți rămâne rând cu zerouri.
// Două stări diferite pe ecran: rând cu total 0 = „nimeni prezent (toți pontați absenți)”; lipsa rândului = „nimeni pontat azi (încă)”.
export function oameniDinPersonal(rand) {
  if (!rand) return { total: 0, pe: [], faraRand: true }
  const pe = ROLURI.map(([k, l]) => ({ eticheta: l, nr: nr(rand[k]) })).filter(x => x.nr > 0)
  return { total: pe.reduce((s, x) => s + x.nr, 0), pe, faraRand: false }
}
export function mesajOameniZero(d) {
  return d?.faraRand ? 'Nimeni pontat azi (încă).' : 'Nimeni prezent azi pe șantier (toți pontați absenți).'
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

// Progresul pe tronsoane se calculează din sudurile reale (izo_suduri, numărare pe server): tvProgres.js → progresLucrare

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

// Alertele: regula din tvAlerte.js (calculeazaAlerte) → { urgente (ecrane grupate, max. 3), grupuri (slide-ul „Alerte”), nrUrgente, nrTotal }

// La o reîmprospătare cu eroare pe un slide, ecranul păstrează ultimele date bune ale slide-ului, marcate „vechi”.
// contract / situatii / autorizatii: doar în fila din Execuție (citesteTot cu { fila: true }), niciodată pe televizor
// tichete: DOAR pe televizor (urgențele deschise: număr + tip / tronson / termen, fără titluri); în filă tichetele au cardul lor (CardTichete.jsx, prin RPC)
export const CHEI_SLIDE = ['oameni', 'meteo', 'raport', 'alimentari', 'utilaje', 'tronsoane', 'comenzi', 'cereri', 'magazie', 'alerte', 'contract', 'situatii', 'autorizatii', 'tichete']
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
const NUME_SLIDE = { oameni: 'oameni', meteo: 'vremea', raport: 'raportul', alimentari: 'alimentări', utilaje: 'utilaje', tronsoane: 'progresul', comenzi: 'comenzile', cereri: 'cererile', magazie: 'magazia', alerte: 'alerte',
  contract: 'contractul', situatii: 'situațiile de plată', autorizatii: 'autorizațiile', tichete: 'tichetele' }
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
// numărare pe server (select cu { count: 'exact', head: true }): fără rânduri citite; un număr lipsă = eroare, nu 0 (L18)
export async function numara(promise) {
  const { count, error } = await promise
  if (error) throw error
  if (!Number.isFinite(count)) throw eroare('număr lipsă')
  return count
}
export const CONCURENTA_NUMARARI = 4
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
// `fila: true` (DOAR fila „📈 Dashboard” din Execuție, nu televizorul): + contractul, autorizațiile oamenilor prezenți și — DOAR cu isOwner === true —
// situațiile de plată neîncasate (pentru ceilalți citirea nici nu pornește). Televizorul cheamă fără opțiuni: nimic din acestea nu se citește acolo.
export async function citesteTot(client, proiect, acum = new Date(), { fila = false, isOwner = false } = {}) {
  const azi = ziBucuresti(acum), ieri = adunaZile(azi, -1)
  const siteId = proiect.site_id ?? null
  const faraSite = async () => { throw Object.assign(new Error('fara_site'), { code: 'fără șantier legat' }) }

  // citirile independente pornesc împreună (una după alta însemnau ~27 de drumuri până la server: zeci de secunde pe net slab);
  // slide() prinde orice eroare, deci o promisiune pornită nu rămâne respinsă neprinsă
  const oameniP = slide(async () => siteId == null ? faraSite() : oameniDinPersonal(
    await q(client.from('v_pontaj_personal_santier').select('site_id,data,sudori,lacatusi,operatori,soferi,necalificati,tesa,altii').eq('site_id', siteId).eq('data', azi).maybeSingle())))

  const meteoP = slide(async () => siteId == null ? faraSite() :
    await q(client.from('meteo_cache').select('site_id,curent,prognoza,alerte,actualizat_la').eq('site_id', siteId).maybeSingle()))

  // raportul de ieri + ultimul raport (pentru lista de utilaje)
  const raportP = slide(async () => siteId == null ? faraSite() :
    await q(client.from('rapoarte_zilnice').select('id,data,lucrari_efectuate,probleme,plan_maine').eq('site_id', siteId).eq('data', ieri).maybeSingle()))
  const ultimRaportP = slide(async () => siteId == null ? faraSite() :
    await q(client.from('rapoarte_zilnice').select('data,utilaje_snapshot').eq('site_id', siteId).lte('data', azi).order('data', { ascending: false }).limit(1).maybeSingle()))

  const alimRandP = slide(async () => siteId == null ? faraSite() :
    await toateKeyset(dupa => { let x = client.from('logistica_alimentari').select('id,active_id,cantitate_litri,data_alimentare').eq('site_id', siteId).eq('data_alimentare', azi); if (dupa != null) x = x.gt('id', dupa); return x }, 'alimentări'))

  // Progresul: tronsoanele din fișă + sudurile reale din izo_suduri, NUMĂRATE pe server (count exact, head) — un proiect are mii de suduri;
  // întâi totalul pe proiect, apoi (doar dacă e > 0) câte o numărare pe tronson, cu concurență limitată
  const tronsoaneP = slide(async () => {
    const t = (await toateKeyset(dupa => { let x = client.from('executie_tronsoane')
      .select('id,cod,denumire,status,lungime_planificata_km,nr_suduri_plan,nr_suduri_exec,ordine').eq('proiect_id', proiect.id); if (dupa != null) x = x.gt('id', dupa); return x }, 'tronsoane'))
      .sort((a, b) => (Number(a.ordine ?? 1e9) - Number(b.ordine ?? 1e9)) || (a.id - b.id))
    const suduri = () => client.from('izo_suduri').select('id', { count: 'exact', head: true })
      .eq('proiect_id', proiect.id).in('tip_sudura', TIPURI_SUDURA_NUMARATE).in('stare', STARI_SUDURA_NUMARATE)
    const total = await numara(suduri())
    const peTronson = new Map()
    if (total > 0 && t.length) {
      const n = await cuConcurenta(t, CONCURENTA_NUMARARI, r => numara(suduri().eq('tronson_id', r.id)))
      t.forEach((r, i) => peTronson.set(String(r.id), n[i]))
    }
    return progresLucrare(t, { total, peTronson })
  })

  // Comenzile către furnizori ale proiectului: FĂRĂ prețuri / sume / valute / note (ecranul îl vede oricine intră în container).
  // Anulate / respinse nu se citesc; recepționatele doar se numără (emise în ultimele 30 de zile).
  const inceput30 = inceputZiBucuresti(adunaZile(azi, -ZILE_RECENTE))
  const comenziP = slide(async () => {
    const r = await toateKeyset(dupa => { let x = client.from('comenzi_furnizor')
      .select('id,numar_comanda,furnizor_id,status,data_emitere,data_livrare_estimata,este_servicii').eq('proiect_id', proiect.id).in('status', CF_CITITE)
      if (dupa != null) x = x.gt('id', dupa); return x }, 'comenzi')
    const receptionate30 = await numara(client.from('comenzi_furnizor').select('id', { count: 'exact', head: true })
      .eq('proiect_id', proiect.id).in('status', CF_RECEPTIONATE).gte('data_emitere', inceput30))
    // numele furnizorului: din logistica_furnizori (ca în Cereri interne), doar id + nume
    const fIds = [...new Set(r.filter(x => CF_DESCHISE.includes(x.status) && x.furnizor_id != null).map(x => String(x.furnizor_id)))]
    const furn = fIds.length ? await inBucati(fIds, buc => client.from('logistica_furnizori').select('id,nume').in('id', buc), 'furnizori') : []
    return sumarComenziFurnizor(r, receptionate30, new Map(furn.map(f => [String(f.id), f.nume])), azi)
  })

  // Cererile de pe șantier (comenzi, tip „executie”): cele deschise cu stadiul + câte s-au finalizat (cereri din ultimele 30 de zile).
  // Necesarul săptămânal (necesar_linii) NU intră: stadiul lui nu e ținut la zi.
  const cereriP = slide(async () => {
    const r = await toateKeyset(dupa => { let x = client.from('comenzi')
      .select('id,numar_comanda,status,data_termen_estimat,created_at').eq('tip', 'executie').eq('proiect_id', proiect.id).in('status', CERERI_DESCHISE)
      if (dupa != null) x = x.gt('id', dupa); return x }, 'cereri')
    const finalizate30 = await numara(client.from('comenzi').select('id', { count: 'exact', head: true })
      .eq('tip', 'executie').eq('proiect_id', proiect.id).eq('status', 'finalizata').gte('created_at', inceput30))
    return sumarCereri(r, finalizate30, azi)
  })

  // Magazia șantierului: recepțiile confirmate din ultimele 14 zile (fără valori)
  // se afișează ultimele 6; a 7-a citită doar ca să se spună „și altele” (nu se ascunde că există mai multe)
  const magazieP = slide(async () => { const d = await q(client.from('izo_documente_intrare')
    .select('id,furnizor,nr_document,data_document,total_m,total_bucati,stare').eq('proiect_id', proiect.id).eq('stare', 'confirmat')
    .gte('data_document', adunaZile(azi, -14)).order('data_document', { ascending: false }).order('id', { ascending: false }).limit(7))
    const r = (d || []).slice(0, 6); r.maiMulte = (d || []).length > 6; return r })

  // doar în filă (NU pe televizor): contractul, autorizațiile, situațiile (doar owner); pornesc împreună cu restul
  const contractP = fila ? slide(async () => sumarContract(await citesteContract(client, proiect.id), azi)) : null
  const autorizatiiP = fila ? slide(async () => siteId == null ? faraSite() : autorizatiiLaOameni(await citesteAutorizatii(client, siteId, azi), azi)) : null
  const situatiiP = fila && isOwner === true ? slide(async () => situatiiNeincasate(await citesteSituatii(client, proiect.id), azi)) : null
  // doar pe televizor: urgențele deschise (număr + tip / tronson / termen; fără titluri, descrieri, nume); tabelul lipsă (migrarea neinstalată) = { instalat: false }, slide ascuns
  const ticheteP = fila ? null : slide(async () => citesteUrgenteTv(client, proiect.id, toateKeyset))

  // de aici: ce depinde de alte citiri
  const [ultimRaport, alimRand, meteo] = await Promise.all([ultimRaportP, alimRandP, meteoP])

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
  // utilajele: lista vine din ULTIMUL raport de lucru; vechimea lui (zile) se spune pe ecran (peste 3 zile = avertizare)
  const dinData = ultimRaport.ok ? (ultimRaport.date?.data ? String(ultimRaport.date.data).slice(0, 10) : null) : null
  const vechime = dinData ? zileRamase(azi, dinData) : null
  const utilaje = !ultimRaport.ok ? ultimRaport : !active.ok ? active
    : { ok: true, date: { ...stareUtilaje(ultimRaport.date?.utilaje_snapshot, activePeId), dinData, vechimeZile: vechime } }

  // Alerte: logistică (revizii / telemetrie) + documente expirate (ITP / RCA ...) pe utilajele șantierului + meteo
  // dependențele alertelor: lista utilajelor (ultimul raport + alimentările + activele) și meteo; oricare picată = slide-ul alertelor e eroare
  // (bara arată „—” / datele vechi marcate), NU „0 alerte”
  const lipsaAlerte = [[ultimRaport, 'raportul'], [alimRand, 'alimentările'], [active, 'utilajele'], [meteo, 'vremea']].filter(([r]) => !r.ok)
    .filter(([r]) => !(r.eroare === 'cod fără șantier legat'))
  // utilajele trecute „nefuncțional” în ultimul raport și NEALIMENTATE azi = stau → ITP / RCA expirat la ele nu ocupă tot ecranul
  const alimentateAzi = new Set(alimRand.ok ? (alimRand.date || []).filter(r => r.active_id != null).map(r => String(r.active_id)) : [])
  const stauInRaport = ultimRaport.ok ? (ultimRaport.date?.utilaje_snapshot || [])
    .filter(u => u?.active_id != null && u.stare === 'nefunctional' && !alimentateAzi.has(String(u.active_id))).map(u => String(u.active_id)) : []
  const meteoDate = meteo.ok ? meteo.date : null
  const alerte = lipsaAlerte.length ? { ok: false, eroare: `incomplete: ${lipsaAlerte.map(([, n]) => n).join(', ')} necitite` } : await slide(async () => {
    if (!idList.length) return calculeazaAlerte({ meteo: meteoDate, azi })
    const [glob, docs, tipuri] = await Promise.all([
      inBucati(idList, buc => client.from('v_logistica_alerte_globale').select('tip,nivel,asset_id,marca,model,nr_inmatriculare,mesaj').in('asset_id', buc), 'alerte logistică'),
      inBucati(idList, buc => client.from('logistica_documente').select('id,active_id,entitate_id,entitate_tip,tip_id,data_expirare,fara_expirare').in('active_id', buc), 'documente'),
      q(client.from('logistica_tipuri_documente').select('id,nume')).then(d => faraPlafon(d, 'tipuri de documente')),
    ])
    return calculeazaAlerte({ docs, active: active.ok ? active.date : [], tipuri, logistica: glob, idsSantier: idList, stauInRaport, meteo: meteoDate, azi })
  })

  const [oameni, raport, tronsoane, comenzi, cereri, magazie, contract, autorizatii, situatii, tichete] =
    await Promise.all([oameniP, raportP, tronsoaneP, comenziP, cereriP, magazieP, contractP, autorizatiiP, situatiiP, ticheteP])
  return {
    azi, ieri, acumMs: acum.getTime(),
    // data ultimului raport de lucru (pentru rândul „Date vechi” din filă); nu e slide: o citire picată se vede deja la utilaje
    ultimulRaport: ultimRaport.ok ? { ok: true, date: dinData } : ultimRaport,
    termen: { data: proiect.data_termen || null, zile: zileRamase(proiect.data_termen ? String(proiect.data_termen).slice(0, 10) : null, azi) },
    oameni, meteo, raport, alimentari, utilaje, tronsoane, comenzi, cereri, magazie, alerte,
    ...(fila ? { contract, autorizatii } : {}),
    ...(situatii ? { situatii } : {}),
    ...(tichete ? { tichete } : {}),
  }
}
