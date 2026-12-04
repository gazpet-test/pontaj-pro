// ════════════════════════════════════════════════════════════════════════
// IZOMETRIE — „Export INVENTAR după lansare” pe PACHET: logica pură (docs/izometrie/BULETINE_NDT_SPEC.md §16, §21 R6–R8, §24)
// ════════════════════════════════════════════════════════════════════════
// Fără Supabase, fără DOM. Regulile inventarului (lanțul amonte / aval, clasa din POZ KM, lipsurile) sunt în
// src/exportInventarXlsx.js (construiesteRanduriInventar) și src/lib/izoCoordonate.js (lantSuduri) — o singură definiție (L19).
// Aici doar: datele citite din BD → intrarea lor (cheile serverului „T12S126” → cheile ecranului „12|126|”), restrângerea la
// pachetul exportat, gruparea lipsurilor pentru fereastră (aceeași formă ca exportul IZO), alegerea omului la granița a două
// clase, fotografia cerută de fn_sud_export_inregistreaza(…, 'inventar', …) (20270116a) și diferențele „export depășit” (R6).

import { construiesteRanduriInventar, BLOCAJ_FARA_DEBLOCARE, BLOCAJ_DEBLOCARE_MP, BLOCAJ_AVERTISMENT } from '../exportInventarXlsx.js'
import { normalizeazaRandBuletin } from './izoNdt.js'
import { tronsonNr } from './izoSudura.js'
import { construiesteFotografie, codDocumentFisier, diferenteFotografie, amprentaServerValida } from './izoExportIzo.js'

export const TIP_EXPORT_INVENTAR = 'inventar'
export const TIP_EXPORT_INVENTAR_TRONSON = 'inventar_tronson'
// „după lansare”: pachetele aprobate de Transgaz, lansate sau finalizate (finalizat = lansat și închis)
export const STARI_PACHET_INVENTAR = ['aprobat', 'lansat', 'finalizat']
export const pachetPermiteInventar = p => STARI_PACHET_INVENTAR.includes(p?.status)
// executie_pachete_documente.tip_document are CHECK (centralizator, izometric_dwg, pdf_aprobare_transgaz, minute, altul): fără „inventar”
// → rândul din istoric e „altul”, recunoscut după începutul observației (fără valoare nouă inventată; o valoare proprie cere migrare)
export const TIP_DOCUMENT_INVENTAR = 'altul'
export const OBSERVATII_INVENTAR = 'Export INVENTAR după lansare'
export const esteDocumentInventar = d => d?.tip_document === TIP_DOCUMENT_INVENTAR && typeof d?.observatii === 'string' && d.observatii.startsWith(OBSERVATII_INVENTAR)

const txt = v => (v === null || v === undefined ? '' : String(v)).replace(/\s+/g, ' ').trim()

/** Numele fișierului: „COD_revN_Inventar.xlsx”; cu lipsuri deblocate nerezolvate „COD_revN_INCOMPLET_Inventar.xlsx”. */
export function numeExportInventar(pachet, { incomplet = false, tronson = null } = {}) {
  const cod = tronson ? `Tronson_${String(tronson.cod || tronson.id).replace(/[^a-zA-Z0-9_-]/g, '_')}` : codDocumentFisier(pachet)
  return `${cod}${incomplet ? '_INCOMPLET' : ''}_Inventar.xlsx`
}

/** Prefixul codului afișat: tronsoanele „TR…” (LOT 2) → „TR”, restul → „T” (ca în modelul LOT 1). */
export const prefixSuduraTronson = cod => (/^[ \t]*TR/i.test(txt(cod)) ? 'TR' : 'T')

/**
 * Cheia serverului („T12S126”, „T10S1#SA”, scrisă de fn_sud_cod_normalizeaza) → cheia ecranului („12|126|”, „10|1|#SA”), pe tronsonul dat.
 * Altă formă, alt tronson sau cu refacere = null (nu se ghicește; apelantul o raportează, L12).
 */
export function cheieEcranDinServer(cheie, tronsonCod) {
  if (typeof cheie !== 'string' || !/^T[0-9]+S[0-9]+/.test(cheie)) return null
  const n = normalizeazaRandBuletin(cheie, tronsonCod)
  return n.stare === 'ok' && !n.refacuta ? n.cheie : null
}

const el = (cod, rand, mesaj, extra) => ({ cod, rand: rand ?? null, mesaj, ...(extra || {}) })
const nrAfisat = l => l.nrSudura || l.cheie || '?'
const nrPoz = x => (typeof x === 'number' && Number.isFinite(x) ? x : null)

// mesajele pentru om (fără reguli noi: motivul și gravitatea vin din construiesteRanduriInventar)
function mesajLipsa(l) {
  const nr = nrAfisat(l), d = l.detaliu ? ` (${l.detaliu})` : ''
  switch (l.motiv) {
    case 'fara_coordonate': return `${nr}: fără coordonate confirmate — nu intră în inventar.`
    case 'fara_clasa': return `${nr}: POZ KM nu cade în niciun interval de clasă confirmat.`
    case 'fara_poz_km': return `${nr}: fără POZ KM — clasa de locație nu se poate stabili.`
    case 'clasa_la_granita': return `${nr}: la granița claselor ${l.detaliu || '?'} — clasa se confirmă de om.`
    case 'element_fara_serie': return `${nr}: elementul ${l.detaliu || ''} fără serie.`
    case 'element_fara_lungime': return `${nr}: elementul ${l.detaliu || ''} fără lungime.`
    case 'element_fara_sarja': return `${nr}: elementul ${l.detaliu || ''} fără șarjă.`
    case 'dimensiune_nerecunoscuta': return `${nr}: dimensiunea elementului nu se poate citi${d}.`
    case 'curba_fara_unghi': return `${nr}: curbă fără unghi${d}.`
    case 'fara_element_amonte': return `${nr}: fără element amonte.`
    case 'fara_element_aval': return `${nr}: fără element aval (și nu e ultima sudură a tronsonului).`
    case 'capat_de_tronson': return `${nr}: ultima sudură a tronsonului — fără element aval.`
    case 'coordonate_nevalide': return `${nr}: coordonatele confirmate nu sunt numere valide.`
    case 'coordonate_dublate': return `${nr}: două poziții confirmate diferite.`
    case 'coordonate_fara_sudura': return `${nr}: coordonate confirmate fără sudură în pachetele tronsonului.`
    case 'coordonate_sudura_eliminata': return `${nr}: coordonate confirmate pe o sudură eliminată prin tăiere.`
    case 'sudura_eliminata': return `${nr}: eliminată prin tăiere — nu intră în inventar.`
    case 'sudura_dublata_in_pachete': return `${nr}: apare în mai multe pachete; rămâne apariția din ${l.pastrata?.pachet || '?'}.`
    case 'pachet_revizie_dublata': return `Pachetul ${l.pachet || '?'}: două pachete cu aceeași revizie.`
    case 'pachet_fara_km_start': return `Pachetul ${l.pachet || '?'}: fără km start — ordinea pe tronson nu se poate stabili.`
    case 'pachet_revizie_nevalida': return `Pachetul ${l.pachet || '?'}: revizie nevalidă${d}.`
    case 'pachet_fara_tronson': return `Pachetul ${l.pachet || '?'}: fără tronson.`
    case 'pozitie_dublata': return `Pachetul ${l.pachet || '?'}: poziția ${l.poz ?? '?'} apare de două ori.`
    case 'legare_fara_cod': return `Pachetul ${l.pachet || '?'}: legare fără cod de sudură (poziția ${l.poz ?? '?'}).`
    case 'cod_sudura_nevalid': return `Pachetul ${l.pachet || '?'}: codul „${l.cod || ''}” nu se poate citi${d}.`
    case 'cod_alt_tronson': return `Pachetul ${l.pachet || '?'}: codul „${l.cod || ''}” e de pe alt tronson.`
    default: return `${l.pachet && !l.cheie ? `Pachetul ${l.pachet}` : nr}: ${l.motiv}${d}.`
  }
}

// problemele de pachet care fac ordinea tronsonului (deci elementul aval peste graniță) nesigură: blochează și când sunt în alt pachet
const PROBLEME_ORDINE = new Set(['pachet_fara_km_start', 'pachet_revizie_nevalida', 'pachet_fara_tronson', 'pozitie_dublata'])
const esteTipNecunoscut = m => typeof m === 'string' && m.startsWith('tip_rand_necunoscut_')

/**
 * Evaluarea exportului INVENTAR al unui pachet, din datele citite O DATĂ (citesteFotografieInventar).
 * @param {object} p
 * @param {object} p.pachet   pachetul exportat (copia din fereastră)
 * @param {object} p.tronson  executie_tronsoane (cod)
 * @param {object} p.date     { ok, eroare?, pachete:[pachet + tevi], amprente:{[id]:md5}, eroriAmprente?, buletine, eliminate:[{cheie}],
 *                              metode:string[]|null, coordonate:[{id,cheie,x,y,z}], clase:{sursa:{id,versiune}|null, intervale:[...]} }
 * @param {Object<string,string>} [p.alegeri]  cheie sudură → clasa aleasă de om la granița a două clase
 * @returns {{randuri:object[], verificare:{blocaje, blocajeDeblocabile, avertismente}, fotografie:object|null, granite:object[], info:object|null}}
 *   fotografie = null dacă datele nu s-au putut citi sau lipsește o amprentă de pe server (exportul e blocat, L18)
 */
export function evalueazaExportInventar({ pachet, tronson, date, alegeri = {}, totTronsonul = false }) {
  const verificare = { blocaje: [], blocajeDeblocabile: [], avertismente: [] }
  const gol = { randuri: [], verificare, fotografie: null, granite: [], info: null }
  if (date?.ok !== true) {
    verificare.blocaje.push(el('date_necitite', null, `Datele inventarului nu s-au putut citi: ${date?.eroare || 'necunoscut'}.`))
    return gol
  }
  const tCod = tronson?.cod
  if (tronsonNr(tCod) === null) {
    verificare.blocaje.push(el('tronson_lipsa', null, 'Numărul tronsonului nu se poate citi din codul lui.'))
    return gol
  }
  const pachete = Array.isArray(date.pachete) ? date.pachete : []
  const idxCurent = pachete.findIndex(p => String(p?.id) === String(pachet?.id))
  if ((!totTronsonul && idxCurent < 0) || !pachete.length) {
    verificare.blocaje.push(el('pachet_necitit', null, 'Pachetul nu e printre pachetele citite ale tronsonului: redeschide fereastra.'))
    return gol
  }

  // cheile serverului → cheile ecranului; o cheie pe care ecranul n-o recunoaște nu dispare (L12): blochează
  const coordonate = [], eliminateChei = []
  for (const c of date.coordonate || []) {
    const k = cheieEcranDinServer(c?.cheie, tCod)
    if (k) coordonate.push({ cheie: k, x: c.x, y: c.y, z: c.z })
    else verificare.blocaje.push(el('cheie_coordonata_necitita', null, `Poziția confirmată „${txt(c?.cheie)}” are o cheie de sudură pe care ecranul n-o recunoaște.`))
  }
  for (const e of date.eliminate || []) {
    const k = cheieEcranDinServer(e?.cheie, tCod)
    if (k) eliminateChei.push(k)
    else verificare.blocaje.push(el('cheie_eliminata_necitita', null, `Sudura eliminată „${txt(e?.cheie)}” are o cheie pe care ecranul n-o recunoaște.`))
  }
  const intervale = (date.clase?.intervale || []).map(i => ({ km_de: i.km_de, km_pana: i.km_pana, clasa: i.clasa }))
  if (!date.clase?.sursa) verificare.avertismente.push(el('clase_neconfirmate', null, 'Tronsonul nu are clasele de locație confirmate: nicio sudură nu are clasă.'))

  const inv = construiesteRanduriInventar({
    pachete: pachete.map(p => ({ ...p, tronson: tCod, tevi: p.tevi || [] })),
    coordonate, clase: intervale, prefixSudura: prefixSuduraTronson(tCod), eliminate: eliminateChei,
  })
  // pachetul nu mai e ultima revizie (sau e dublat la aceeași revizie): inventarul lui ar ieși gol / greșit
  if (!totTronsonul && (inv.pacheteInactive || []).some(x => x.pachetIdx === idxCurent)) {
    verificare.blocaje.push(el('pachet_inactiv', null, 'Pachetul nu e ultima revizie pe tronson: inventarul se face pe revizia activă.'))
  }
  const incluse = pachete.filter((_, i) => !(inv.pacheteInactive || []).some(x => x.pachetIdx === i))
  if (totTronsonul) for (const p of incluse) {
    if (!pachetPermiteInventar(p)) verificare.blocaje.push(el('pachet_nelansat', null, `Pachetul ${p.cod_document_full || p.id}: starea nu permite inventarul după lansare.`))
  }
  const cheiPachet = new Set((inv.suduri || []).filter(s => totTronsonul || s.pachetIdx === idxCurent).map(s => s.cheie))

  // alegerile omului la granița a două clase (doar dintre clasele intervalelor care conțin sudura)
  const granite = []
  const alese = new Map()
  for (const l of inv.lipsuri) {
    if (l.motiv !== 'clasa_la_granita' || (!totTronsonul && l.pachetIdx !== idxCurent)) continue
    const optiuni = String(l.detaliu || '').split(' / ').map(txt).filter(Boolean)
    const ales = typeof alegeri?.[l.cheie] === 'string' && optiuni.includes(alegeri[l.cheie]) ? alegeri[l.cheie] : null
    if (ales) alese.set(l.cheie, ales)
    granite.push({ cheie: l.cheie, nrSudura: l.nrSudura, rand: nrPoz(l.poz), optiuni, ales })
  }

  const grupa = { [BLOCAJ_FARA_DEBLOCARE]: 'blocaje', [BLOCAJ_DEBLOCARE_MP]: 'blocajeDeblocabile', [BLOCAJ_AVERTISMENT]: 'avertismente' }
  const altePachete = new Map()   // pachet → câte probleme proprii are (se văd la exportul lui)
  for (const l of inv.lipsuri) {
    const alPachetului = totTronsonul || l.pachetIdx === idxCurent || (l.pachetIdx === undefined && l.cheie && cheiPachet.has(l.cheie))
    const rand = !totTronsonul && l.pachetIdx === idxCurent ? nrPoz(l.poz) : null
    let unde = grupa[l.blocheaza] || 'blocaje'   // gravitate necunoscută = blocaj (L18)
    const dinAltPachet = !alPachetului && Number.isInteger(l.pachetIdx)
    if (dinAltPachet) {
      // alte pachete ale tronsonului: blochează doar ce strică ordinea (deci elementul aval peste graniță); problemele lor proprii
      // se numără într-un singur avertisment (nu dispar tăcut, L12); avertismentele lor (capăt de tronson, eliminări) țin de exportul lor
      if (PROBLEME_ORDINE.has(l.motiv) || esteTipNecunoscut(l.motiv)) unde = 'blocaje'
      else {
        if (l.blocheaza !== BLOCAJ_AVERTISMENT) altePachete.set(l.pachet || '?', (altePachete.get(l.pachet || '?') || 0) + 1)
        continue
      }
    }
    const extra = l.motiv === 'clasa_la_granita' && alese.has(l.cheie) ? { alegere: alese.get(l.cheie) } : undefined
    verificare[unde].push(el(l.motiv, rand, mesajLipsa(l), extra))
  }
  if (altePachete.size) {
    const lista = [...altePachete].map(([p, n]) => `${p} (${n})`).join(', ')
    verificare.avertismente.push(el('alte_pachete', null, `Probleme pe alte pachete ale tronsonului, fără efect asupra acestui inventar: ${lista}. Se văd la exportul acelor pachete.`))
  }

  const randuri = inv.randuri.filter(r => totTronsonul || r.pachetIdx === idxCurent)
    .map(r => (alese.has(r.cheie) && r.clasaLocatie == null ? { ...r, clasaLocatie: alese.get(r.cheie) } : r))
  if (!randuri.length && !verificare.blocajeDeblocabile.length && !verificare.blocaje.length) {
    verificare.avertismente.push(el('inventar_gol', null, 'Inventarul pachetului n-are nicio sudură.'))
  }

  // fotografia: aceleași surse ca exportul IZO (buletine, eliminate, metode, pachet + rânduri) + cele ale inventarului
  const amprente = date.amprente || {}
  const pachetePoze = pachete.map(p => ({ id: Number(p.id), amprenta: amprente[String(p.id)] }))
  const faraAmprenta = pachetePoze.filter(p => !amprentaServerValida(p.amprenta))
  if (faraAmprenta.length) {
    verificare.blocaje.push(el('amprenta_lipsa', null, `Amprenta de pe server lipsește pentru ${faraAmprenta.length} din ${pachetePoze.length} pachete ale tronsonului${date.eroareAmprente ? ` (${date.eroareAmprente})` : ''}: exportul nu pornește.`))
  }
  const pachetCurent = pachete[idxCurent] || pachete[0]
  const baza = construiesteFotografie({
    arhiva: { buletine: date.buletine || [], eliminate: date.eliminate || [], metode: Array.isArray(date.metode) ? date.metode : [], amprentaServer: amprente[String(pachetCurent.id)] },
    verificare: { blocajeDeblocabile: [], avertismente: [] }, pachet: pachetCurent, tevi: pachetCurent.tevi || [],
  })
  const fotografie = faraAmprenta.length ? null : {
    ...baza,
    ...(totTronsonul ? { tip: TIP_EXPORT_INVENTAR_TRONSON, tronson: { id: Number(tronson.id), proiect_id: Number(tronson.proiect_id), cod: tronson.cod }, pachet: null, randuri: null, amprenta_pachet: null } : {}),
    lipsuri_blocante: verificare.blocajeDeblocabile.map(x => ({ cod: x.cod, rand: x.rand, mesaj: x.mesaj, ...(x.alegere ? { alegere: x.alegere } : {}) })),
    avertismente: verificare.avertismente.map(x => ({ cod: x.cod, rand: x.rand, mesaj: x.mesaj })),
    coordonate: (date.coordonate || []).map(c => Number(c.id)).sort((a, b) => a - b),
    clase: date.clase?.sursa ? { id: Number(date.clase.sursa.id), versiune: Number(date.clase.sursa.versiune) } : null,
    pachete: pachetePoze.sort((a, b) => a.id - b.id),
  }
  return {
    randuri, verificare, fotografie, granite, pacheteIncluse: incluse,
    info: { suduriPachet: cheiPachet.size, inInventar: randuri.length, pacheteTronson: pachete.length, coordonate: coordonate.length, intervale: intervale.length },
  }
}

/** Lipsurile deblocabile rămase fără rezolvare (alegerea la graniță rezolvă o lipsă, dar tot MP-ul o confirmă prin deblocare). */
export const lipsuriNerezolvate = verificare => (verificare?.blocajeDeblocabile || []).filter(x => !x.alegere)

// ── „export depășit” (R6) ────────────────────────────────────────────────
const multimeNr = l => new Set((Array.isArray(l) ? l : []).map(x => String(x)))
// lipsurile „clasa_la_granita” ale unei fotografii: „rând|mesaj” → alegerile (null = fără alegere), sortate
function alegeriLaGranita(f) {
  const m = new Map()
  for (const x of Array.isArray(f?.lipsuri_blocante) ? f.lipsuri_blocante : []) {
    if (x?.cod !== 'clasa_la_granita') continue
    const k = `${x.rand ?? ''}|${x.mesaj}`
    if (!m.has(k)) m.set(k, [])
    m.get(k).push(typeof x.alegere === 'string' && x.alegere ? x.alegere : null)
  }
  for (const l of m.values()) l.sort((a, b) => String(a ?? '').localeCompare(String(b ?? '')))
  return m
}
const afisAlegeri = l => l.map(x => x ?? 'fără alegere').join(', ')
/**
 * Diferențele dintre fotografia ultimului export INVENTAR și cea curentă: sursele exportului IZO (buletine, eliminate, metode,
 * lipsuri, pachet) + pozițiile confirmate, sursa claselor, alegerea clasei la graniță și amprentele pachetelor tronsonului. [] = la zi.
 * Fotografie veche fără o sursă a inventarului / curentă necunoscută = diferență explicită (L18).
 * @param {Object<string,string>} [coduri]  id pachet → cod afișat (doar pentru mesaje)
 */
export function diferenteFotografieInventar(veche, curenta, coduri = {}) {
  if (!curenta) return ['Starea curentă nu s-a putut citi: nu se poate spune dacă exportul e la zi.']
  const cumulativ = curenta.tip === TIP_EXPORT_INVENTAR_TRONSON
  const dif = diferenteFotografie(veche, curenta, { comparaPachet: !cumulativ })
  if (cumulativ && (veche?.tip !== curenta.tip || veche?.tronson?.id !== curenta.tronson?.id || veche?.tronson?.cod !== curenta.tronson?.cod)) dif.push('Tronsonul exportului s-a schimbat.')
  if (!veche || !Array.isArray(veche.coordonate) || !Array.isArray(veche.pachete) || !('clase' in veche)) {
    dif.push('Fotografia exportului anterior nu are sursele inventarului (coordonate, clase, pachete).')
    return dif
  }
  const cv = multimeNr(veche.coordonate), cc = multimeNr(curenta.coordonate)
  const noi = [...cc].filter(x => !cv.has(x)).length, scoase = [...cv].filter(x => !cc.has(x)).length
  if (noi || scoase) dif.push(`Coordonatele confirmate s-au schimbat după export (${noi} poziții noi, ${scoase} ieșite).`)
  if (JSON.stringify(veche.clase ?? null) !== JSON.stringify(curenta.clase ?? null)) dif.push('Clasele de locație ale tronsonului s-au schimbat după export.')
  // alegerea clasei la graniță (și lipsa ei): aceeași lipsă cu altă alegere dă altă celulă în Excel, dar cheia lipsurilor
  // din diferenteFotografie (cod | rând | mesaj) n-o conține → se compară separat, pe lipsurile prezente în ambele fotografii
  const av = alegeriLaGranita(veche), ac = alegeriLaGranita(curenta)
  for (const [k, lc] of ac) {
    const lv = av.get(k)
    if (!lv || lv.length !== lc.length) continue   // lipsă nouă / rezolvată: o raportează deja diferenteFotografie
    if (lv.some((x, i) => x !== lc[i])) dif.push(`Clasa aleasă la graniță s-a schimbat: ${k.slice(k.indexOf('|') + 1)} (${afisAlegeri(lv)} → ${afisAlegeri(lc)}).`)
  }
  const pv = new Map(veche.pachete.map(p => [String(p.id), p.amprenta])), pc = new Map((curenta.pachete || []).map(p => [String(p.id), p.amprenta]))
  const cod = id => coduri[id] || `#${id}`
  for (const [id, a] of pc) {
    if (!pv.has(id)) dif.push(`Pachet nou pe tronson după export: ${cod(id)}.`)
    else if (pv.get(id) !== a) dif.push(`Pachetul ${cod(id)} sau rândurile lui s-au schimbat după export.`)
  }
  for (const id of pv.keys()) if (!pc.has(id)) dif.push(`Pachet scos de pe tronson după export: ${cod(id)}.`)
  return dif
}
