// Generarea graficului pe bucăți (docs/ofertare/GRAFIC_AUTOMAT_PE_BUCATI.md, decizia owner-ului 12.12.2026): partea FĂRĂ AI.
// Împărțirea articolelor în bucăți (P01…P99), asamblarea cadrului + bucăților într-un singur grafic, agregarea întrebărilor și împărțirea
// problemelor motorului pe identități. Totul determinist: aceeași intrare dă aceleași bucăți, același grafic, aceleași întrebări.
// Niciun rezultat parțial nu se scrie în BD (§6): bucățile validate stau doar în memoria workerului, pe durata unei preluări.
import { valideazaIesire, jaloaneBucata, faraDrumSpre, gasesteCiclu, LIMITE } from './schema.mjs'

export const LIMITE_IMPARTIRE = Object.freeze({ articolePeBucata: 50, maxBucati: 99 })
export const FARA_OBIECT = '(fără obiect)'

const textObiect = o => (typeof o === 'string' && o.trim() ? o.trim() : null)

// articole (ordinea din intrări: ordine NULLS LAST, id) → { ok, bucati: [{ id, obiect, parte, parti, articole }] } | { ok: false, motiv, mesaj }
// Ordinea obiectelor = prima apariție; articolele fără obiect = un obiect separat, ultimul. Completitudinea: fiecare cod în exact o bucată.
export function imparteInBucati(articole, limite = LIMITE_IMPARTIRE) {
  const lista = Array.isArray(articole) ? articole : []
  if (!lista.length) return { ok: false, motiv: 'impartire', mesaj: 'nu există articole de împărțit' }
  const coduri = lista.map(a => a?.cod)
  if (coduri.some(c => typeof c !== 'string' || !c.trim())) return { ok: false, motiv: 'impartire', mesaj: 'un articol nu are cod' }
  if (new Set(coduri).size !== coduri.length) return { ok: false, motiv: 'impartire', mesaj: 'cod de articol duplicat în intrări' }
  const grupuri = new Map()
  for (const a of lista) {
    const o = textObiect(a.obiect)
    if (o !== null) { if (!grupuri.has(o)) grupuri.set(o, []); grupuri.get(o).push(a) }
  }
  const faraObiect = lista.filter(a => textObiect(a.obiect) === null)
  const ordine = [...grupuri.entries()].map(([obiect, art]) => ({ obiect, art }))
  if (faraObiect.length) ordine.push({ obiect: FARA_OBIECT, art: faraObiect })
  const bucati = []
  for (const { obiect, art } of ordine) {
    const parti = Math.ceil(art.length / limite.articolePeBucata)
    for (let k = 0; k < parti; k++) bucati.push({ obiect, parte: k + 1, parti, articole: art.slice(k * limite.articolePeBucata, (k + 1) * limite.articolePeBucata) })
  }
  if (bucati.length > limite.maxBucati) return { ok: false, motiv: 'impartire', mesaj: `${bucati.length} bucăți (cel mult ${limite.maxBucati}); niciun apel plătit` }
  bucati.forEach((b, i) => { b.id = `P${String(i + 1).padStart(2, '0')}` })
  // completitudinea, verificată și după construcție (L12): reuniunea = toate codurile, fiecare o dată
  const vazute = bucati.flatMap(b => b.articole.map(a => a.cod))
  if (vazute.length !== coduri.length || new Set(vazute).size !== coduri.length || coduri.some(c => !vazute.includes(c)))
    return { ok: false, motiv: 'impartire', mesaj: 'împărțirea nu acoperă exact o dată fiecare articol' }
  return { ok: true, bucati: bucati.map(b => ({ id: b.id, obiect: b.obiect, parte: b.parte, parti: b.parti, articole: b.articole })) }
}

export const etichetaBucata = b => `${b.obiect}${b.parti > 1 ? ` (partea ${b.parte} din ${b.parti})` : ''}`

// Respingerile, pe identitatea pusă de program (cadru / Pkk): fiecare rămâne deschisă până la o predare validă a ACELEIAȘI identități.
export function colectorRespingeri() {
  const deschise = new Map()
  return {
    respinge(id, erori) { const r = deschise.get(id) || { numar: 0, erori: [] }; r.numar++; r.erori = erori; deschise.set(id, r); return r.numar },
    inchide(id) { deschise.delete(id) },
    deschise() { return [...deschise.entries()].map(([id, r]) => ({ id, numar: r.numar, erori: r.erori })) },
  }
}

const prefixeaza = (id, cod) => `${id}.${cod}`

// cadru (validat) + bucăți (validate, pe id) → { ok, iesire } | { ok: false, erori }. Prefixele, jaloanele și legăturile spre ele le pune programul.
export function asambleaza({ cadru, bucati, predari, respingeri }) {
  const deschise = respingeri ? respingeri.deschise() : []
  if (deschise.length) return { ok: false, erori: deschise.map(r => `${r.id}: respingere necorectată (${r.erori.slice(0, 3).join('; ')})`) }
  const lipsa = bucati.filter(b => !predari.has(b.id)).map(b => b.id)
  if (lipsa.length) return { ok: false, erori: [`bucăți fără predare validă: ${lipsa.join(', ')}`] }
  const activitati = [...cadru.activitati], legaturi = [...cadru.legaturi]
  for (const b of bucati) {
    const p = predari.get(b.id)
    const [start, final] = jaloaneBucata(b.id, etichetaBucata(b))
    activitati.push(start)
    for (const a of p.activitati) activitati.push({ ...a, cod: prefixeaza(b.id, a.cod), ...(a.parinte ? { parinte: prefixeaza(b.id, a.parinte) } : {}) })
    activitati.push(final)
    const interne = (p.legaturi || []).map(l => ({ ...l, de: prefixeaza(b.id, l.de), la: prefixeaza(b.id, l.la) }))
    legaturi.push(...interne)
    // START → activitățile fără predecesor intern; activitățile fără succesor intern → FINAL (rezumatele nu intră în rețea)
    const reale = p.activitati.filter(a => a.rezumat !== true).map(a => prefixeaza(b.id, a.cod))
    const auPred = new Set(interne.map(l => l.la)), auSucc = new Set(interne.map(l => l.de))
    for (const c of reale) if (!auPred.has(c)) legaturi.push({ de: start.cod, la: c, tip: 'FS', lag_zile: 0, motiv: 'jalon bucată' })
    for (const c of reale) if (!auSucc.has(c)) legaturi.push({ de: c, la: final.cod, tip: 'FS', lag_zile: 0, motiv: 'jalon bucată' })
  }
  const iesire = { tip: 'grafic', activitati, legaturi, termen: cadru.termen, ...(cadru.note ? { note: cadru.note } : {}) }
  const v = valideazaIesire(iesire)
  if (!v.ok) return v
  if (activitati.length > LIMITE.activitati || legaturi.length > LIMITE.legaturi) return { ok: false, erori: ['graficul asamblat depășește limitele de activități / legături'] }
  const noduri = new Set(activitati.filter(a => a.rezumat !== true).map(a => a.cod))
  const muchii = legaturi.map(l => [l.de, l.la])
  const ciclu = gasesteCiclu(noduri, muchii)
  if (ciclu) return { ok: false, erori: [`graficul asamblat are un ciclu: ${ciclu.slice(0, 12).join(' → ')}`] }
  const izolate = faraDrumSpre(noduri, muchii, 'C.FINAL')
  if (izolate.length) return { ok: false, erori: [`activități fără drum spre C.FINAL: ${izolate.slice(0, 20).join(', ')}`] }
  return { ok: true, iesire }
}

// Problemele motorului din iterația anterioară (§8): cod Pkk.* → bucata Pkk (cu prefixul scos), restul → cadrul.
export function problemePeIdentitate(probleme, idBucati) {
  const ids = new Set(idBucati), rezultat = { cadru: [] }
  for (const id of idBucati) rezultat[id] = []
  for (const p of Array.isArray(probleme) ? probleme : []) {
    const m = typeof p?.activitate === 'string' ? /^(P\d{2})\.(.+)$/.exec(p.activitate) : null
    if (m && ids.has(m[1])) rezultat[m[1]].push({ ...p, activitate: m[2] })
    else rezultat.cadru.push(p)
  }
  return rezultat
}

// ── Întrebările (§7, varianta C1 + A până la decizia owner-ului) ──
const FORMA = q => JSON.stringify([q.tip_raspuns, q.unitate ?? null, q.optiuni ?? null, q.unde_se_salveaza])
const TEXT = q => JSON.stringify([q.ce_lipseste, q.de_ce])
// câmpurile pe care intrările le dau azi pentru întrebările existente (C1): comparația „identic” doar pe ele
const DISPONIBIL = q => JSON.stringify([q.ce_lipseste ?? null, q.tip_raspuns ?? null, q.unitate ?? null, q.optiuni ?? null, q.unde_se_salveaza ?? null])

// o cheie deja răspunsă nu se mai pune: predarea se respinge cu răspunsul existent (corectură în conversație)
export function cheiDejaRaspunse(intrebari, existente) {
  const raspunse = new Map((existente || []).filter(q => q?.stare === 'raspunsa').map(q => [q.cheie, q]))
  return (intrebari || []).filter(q => raspunse.has(q?.cheie))
    .map(q => `cheia ${q.cheie} are deja răspunsul ${JSON.stringify(raspunse.get(q.cheie).raspuns).slice(0, 300)}; folosește-l (sursa raspuns:${raspunse.get(q.cheie).id}), nu o pune din nou`)
}

// surse = [{ id: 'cadru' | 'Pkk', intrebari }] în ordinea cadru, P01, P02…; → { ok, intrebari } | { ok: false, motiv, mesaj }
export function agregaIntrebari(surse, { existente = [], iteratie = 1 } = {}) {
  const eroare = (motiv, mesaj) => ({ ok: false, motiv, mesaj })
  const grupuri = new Map()
  for (const s of surse) for (const q of s.intrebari) {
    const cu = s.id === 'cadru' || !Array.isArray(q.activitati) ? { ...q } : { ...q, activitati: q.activitati.map(a => prefixeaza(s.id, a)) }
    if (!grupuri.has(q.cheie)) grupuri.set(q.cheie, [])
    grupuri.get(q.cheie).push({ sursa: s.id, q: cu })
  }
  const lista = []
  for (const [cheie, g] of grupuri) {
    if (new Set(g.map(x => FORMA(x.q))).size > 1)
      return eroare('intrebari_conflict', `cheia ${cheie} e cerută cu forme diferite (${g.map(x => `${x.sursa}: ${FORMA(x.q)}`).join(' / ')}); decide omul (alege cheia sau reformulează)`)
    const baza = { ...g[0].q }
    if (g.length > 1) {
      const surseQ = [...new Set(g.map(x => x.sursa))]
      const variante = g.slice(1).filter(x => TEXT(x.q) !== TEXT(baza)).map(x => `Variantă de la ${x.sursa}: ${x.q.ce_lipseste} — ${x.q.de_ce}`)
      baza.de_ce = [baza.de_ce, ...variante].join(' ') + ` (cerută de ${surseQ.join(', ')})`
      baza.blocanta = g.some(x => x.q.blocanta === true)
      if (g.some(x => x.q.pe_drum_critic !== undefined)) baza.pe_drum_critic = g.some(x => x.q.pe_drum_critic === true)
      const act = [...new Set(g.flatMap(x => x.q.activitati || []))]
      if (act.length) baza.activitati = act; else delete baza.activitati
    }
    if (baza.de_ce.length > 2000 || baza.ce_lipseste.length > 2000) return eroare('intrebari_conflict', `cheia ${cheie}: textul comasat trece de 2000 de caractere (variantele: ${g.map(x => x.sursa).join(', ')})`)
    if ((baza.activitati || []).length > LIMITE.activitatiIntrebare) return eroare('intrebari_conflict', `cheia ${cheie}: peste ${LIMITE.activitatiIntrebare} de activități după comasare`)
    lista.push({ q: baza, surse: [...new Set(g.map(x => x.sursa))] })
  }
  // cheile deja existente în cerere (unicitatea BD e pe cerere; w_rezultat ignoră o cheie existentă)
  const exist = new Map((existente || []).map(q => [q.cheie, q]))
  const verificaExistent = q => {
    const x = exist.get(q.cheie)
    if (!x) return { deschisa: false }
    if (x.stare === 'raspunsa') return { eroare: eroare('intrebare_raspunsa', `cheia ${q.cheie} are deja răspuns; nu se mai poate pune`) }
    if (x.stare === 'anulata') return { eroare: eroare('intrebare_anulata', `cheia ${q.cheie} a fost anulată la oprirea cererii; o cerere reluată nu o mai poate pune — e nevoie de o cerere nouă`) }
    if (DISPONIBIL(x) !== DISPONIBIL(q)) return { eroare: eroare('intrebare_deschisa_modificata', `cheia ${q.cheie} e deja deschisă cu alt conținut (existentă: ${DISPONIBIL(x)}; nouă: ${DISPONIBIL(q)}); rândul existent nu se poate actualiza — decide omul`) }
    return { deschisa: true }
  }
  for (const it of lista) {
    const r = verificaExistent(it.q)
    if (r.eroare) return r.eroare
    it.deschisa = r.deschisa
  }
  // ordinea: blocantele noi, blocantele deja deschise, apoi celelalte; fiecare grup în ordinea surselor (cadru, P01, P02…)
  const ordonate = [...lista.filter(x => x.q.blocanta && !x.deschisa), ...lista.filter(x => x.q.blocanta && x.deschisa), ...lista.filter(x => !x.q.blocanta)]
  if (!ordonate.some(x => x.q.blocanta && !x.deschisa))
    return eroare('intrebari_deschise', 'nicio întrebare blocantă nouă: singurele blocante sunt deja deschise — așteaptă răspunsul la întrebările deschise')
  let finale = ordonate.map(x => x.q)
  if (finale.length > LIMITE.intrebari) {
    const ramase = ordonate.slice(LIMITE.intrebari - 1)
    const info = { cheie: `grafic.intrebari_ramase.i${String(iteratie).padStart(2, '0')}`,
      ce_lipseste: `Au mai rămas ${ramase.length} întrebări (de la ${[...new Set(ramase.flatMap(x => x.surse))].join(', ')}); se pun după răspunsurile la acestea.`,
      de_ce: `O predare are cel mult ${LIMITE.intrebari} de întrebări. Întrebările rămase nu se salvează acum: la regenerare pot fi puse din nou (risc acceptat, varianta A).`,
      tip_raspuns: 'text', unde_se_salveaza: 'grafic', blocanta: false }
    const r = verificaExistent(info)
    if (r.eroare) return r.eroare
    finale = [...finale.slice(0, LIMITE.intrebari - 1), info]
  }
  const v = valideazaIesire({ tip: 'intrebari', intrebari: finale })
  if (!v.ok) return eroare('intrebari_invalide', `întrebările agregate nu trec validarea: ${v.erori.slice(0, 5).join('; ')}`)
  return { ok: true, intrebari: finale }
}

