// ════════════════════════════════════════════════════════════════════════
// IZOMETRIE — ecranul „Coordonate & clase” (PR4): logica de ecran (fără React, fără Supabase)
// ════════════════════════════════════════════════════════════════════════
// Contract: docs/izometrie/BULETINE_NDT_SPEC.md §15 (clasa de locație), §16 (coordonate), §21 R1 / R6 / R8, §22 și migrarea
// 20270116a (fn_sud_coord_* / fn_sud_clase_*). Logica de business (citirea fișierului de coordonate, lanțul de suduri, distanțele,
// propunerile de cod, normalizatorul v3, clasa la POZ KM) e în src/lib/izoCoordonate.js, src/lib/izoNdt.js și src/exportInventarXlsx.js
// și se FOLOSEȘTE de aici, nu se copiază (L19). Aici: deciziile omului pe rândurile fișierului, verificările afișate înainte de confirmare,
// lista exactă a înlocuirilor (p_inlocuiri), intervalele de clasă (introduse de mână / lipite, FĂRĂ AI), maparea erorilor RPC.
// Fișierul de coordonate și tabelul lipit sunt DATE: nimic de aici nu declanșează altă acțiune decât precompletarea.

import { parseazaCoordonate, lantSuduri, verificaDistante, propuneCoduri, punctePentruVerificare, clasaLaPoz } from './lib/izoCoordonate.js'
import { normalizeazaRandBuletin, afisareCodSudura } from './lib/izoNdt.js'
import { tronsonNrDinCod, cheieDinServer } from './izoBuletineNdtLogica.js'
import { kmInMm } from './conductaTronsonLogica.js'

export const BUCKET_SUD_DOC = 'izo-sud-doc'
export const MAX_FISIER_OCTETI = 52428800           // = file_size_limit al bucket-ului izo-sud-doc (50 MB)
export const MAX_RANDURI_COORD = 20000              // plafonul din fn_sud_coord_incarca
export const MAX_INTERVALE = 500                    // plafonul din fn_sud_clase_confirma
export const MAX_REZUMAT_LISTA = 2000               // listele din rezumat (p_rezumat ≤ 500 KB); peste = marcat „trunchiat” (L12)
export const ETICHETA_STARE = { ciorna: 'ciornă', confirmat: 'confirmat', anulat: 'anulat' }

const txt = v => (v === null || v === undefined ? '' : String(v)).replace(/\s+/g, ' ').trim()
const esteNr = x => typeof x === 'number' && Number.isFinite(x)
const RE_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
const RE_DOAR_CIFRE = /^[ \t]*[0-9]+[ \t]*$/

// ── cheia sudurii: forma ecranului („10|1|#SA”) ↔ forma serverului („T10S1#SA”, coloana `cheie`) ──
/** „10|1|#SA” → „T10S1#SA” (codul canonic pe care fn_sud_cod_normalizeaza îl citește înapoi la aceeași cheie); cu traversare (v3.1)
 *  „10|1|#SW@TD14” → „T10S1#SW@TD14”, cu sudură suplimentară (v3.2) „10|65|#SW/2” → „T10S65#SW/2”; altceva → null. */
export function codServerDinCheie(k) {
  const m = typeof k === 'string' ? k.match(/^([1-9][0-9]{0,2})\|([1-9][0-9]{0,4})\|((?:#S(?:[AWRX]|CP))?(?:@TD[1-9][0-9]{0,2})?[A-Z0-9/]*)$/) : null
  return m ? `T${m[1]}S${m[2]}${m[3]}` : null
}
/** Codul pentru om („T10 SA1”) din cheia serverului sau a ecranului — doar afișare (afisareCodSudura). */
export const codAfisat = k => afisareCodSudura(k)

// ── fișierul din bucket ──────────────────────────────────────────────────
/**
 * Calea din bucket: <proiect>/<tronson>/<tip>-<uuid>.<ext> (forma cerută de politicile sud_doc_* și de fn_sud_doc_fisier_ok).
 * tip ∈ coord | clase — prefixul ține fișierele de clase deosebite (propunerea de drept CTC le poate restrânge politica de încărcare la ele).
 */
export function caleDocSud(proiectId, tronsonId, tip, uuid, ext = 'txt') {
  const ok = v => (typeof v === 'number' && Number.isSafeInteger(v) && v > 0) || (typeof v === 'string' && /^[1-9][0-9]{0,17}$/.test(v))
  if (!ok(proiectId) || !ok(tronsonId)) throw new Error('Proiectul sau tronsonul nu e cunoscut.')
  if (tip !== 'coord' && tip !== 'clase') throw new Error('Tipul fișierului e invalid.')
  if (typeof uuid !== 'string' || !RE_UUID.test(uuid)) throw new Error('Identificatorul fișierului e invalid.')
  if (ext !== 'txt' && ext !== 'csv') throw new Error('Extensia fișierului e invalidă.')
  return `${proiectId}/${tronsonId}/${tip}-${uuid}.${ext}`
}

/** Fișierul de coordonate ales: text / csv, nevid, ≤ 50 MB, nume ≤ 300. @returns {string|null} eroarea */
export function valideazaFisierText(f) {
  if (!f) return 'Alege fișierul de coordonate.'
  const nume = String(f.name || '')
  if (!/\.(txt|csv|xyz)$/i.test(nume) && !/^text\//.test(f.type || '')) return 'Fișierul trebuie să fie text (.txt / .csv): câte o sudură pe rând, „cod X Y Z”.'
  if (!Number.isFinite(f.size) || f.size <= 0) return 'Fișierul e gol.'
  if (f.size > MAX_FISIER_OCTETI) return `Fișierul are ${(f.size / 1048576).toFixed(1)} MB; limita e 50 MB.`
  if (nume.length > 300) return 'Numele fișierului are peste 300 de caractere: redenumește-l.'
  return null
}

/** Octeții → text UTF-8 strict (un fișier care nu e UTF-8 e refuzat, nu citit cu caractere înlocuite — L12). */
export function decodeazaText(octeti) {
  try { return { ok: true, text: new TextDecoder('utf-8', { fatal: true }).decode(octeti) } }
  catch { return { ok: false, mesaj: 'Fișierul nu e text UTF-8 (salvează-l ca text UTF-8 sau lipește conținutul).' } }
}

// ── erorile RPC → mesaje ─────────────────────────────────────────────────
const curat = m => txt(m).replace(/^sud:\s*/i, '')
/**
 * Eroarea unui apel `rpc('fn_sud_coord_*' / 'fn_sud_clase_*')` → { tip, mesaj, id? }; fără eroare → null.
 * tip ∈ incarcare_in_lucru | clase_deja | fisier_dublura | dublura | versiune | drept | stare | fisier_expirat | validare | lipsa_rpc | necunoscut | eroare
 * L05: rețea / timeout / 5xx / status 0 = „necunoscut” (scrierea poate să fi trecut): ecranul recitește din BD, nu repetă orbește.
 */
export function mapeazaEroareSud(error, status = null) {
  if (!error) return null
  const cod = error.code ?? ''
  const msg = String(error.message ?? '')
  let m
  if (cod === '23505' && (m = msg.match(/incarcare_in_lucru:(\d+)/))) {
    return { tip: 'incarcare_in_lucru', id: Number(m[1]), mesaj: `Pe tronson există deja o încărcare de coordonate în lucru (#${m[1]}): confirm-o sau anuleaz-o înainte de una nouă.` }
  }
  if (cod === '23505' && (m = msg.match(/clase_deja_incarcate:(\d+)/))) {
    return { tip: 'clase_deja', id: Number(m[1]), mesaj: `Tronsonul are deja clasele de locație (sursa #${m[1]}): corectura = anulare + introducere nouă.` }
  }
  if (cod === '23505' && (m = msg.match(/fisier_deja_incarcat:(\d+)/))) {
    return { tip: 'fisier_dublura', id: Number(m[1]), mesaj: `Același fișier e deja înregistrat pe proiect (#${m[1]}).` }
  }
  if (cod === '23505') return { tip: 'dublura', mesaj: curat(msg) || 'Înregistrarea există deja.' }
  if (cod === '40001') return { tip: 'versiune', mesaj: `Datele s-au schimbat între timp (${curat(msg) || 'versiune veche'}). Se reîncarcă: verifică din nou și confirmă.` }
  if (cod === '42501') return { tip: 'drept', mesaj: `Nu ai drept pentru această acțiune. ${curat(msg)}`.trim() }
  if (cod === '55000') return { tip: 'stare', mesaj: `Înregistrarea nu mai e în starea așteptată: ${curat(msg)}. Se reîncarcă.` }
  if (cod === '22023' && /mai vechi de o ora/.test(msg)) {
    return { tip: 'fisier_expirat', mesaj: 'Fișierul urcat a depășit ora în care se poate înregistra. Apasă din nou: se urcă o copie nouă.' }
  }
  if (cod === '22023') return { tip: 'validare', mesaj: curat(msg) || 'Date invalide.' }
  if (cod === 'PGRST202' || cod === '42883') return { tip: 'lipsa_rpc', mesaj: 'Funcția nu există pe server (migrarea coordonatelor / claselor nu e aplicată).' }
  const st = Number(status ?? error.status ?? 0)
  if (!cod || st === 0 || st >= 500 || /failed to fetch|network|timeout|aborted/i.test(msg)) {
    return { tip: 'necunoscut', mesaj: 'Răspunsul serverului nu a ajuns (rețea / timeout). Nu se știe dacă operația a trecut: datele se recitesc din bază.' }
  }
  return { tip: 'eroare', mesaj: curat(msg) || `Eroare ${cod}` }
}

// ── drepturile ecranului (R9: aceleași funcții ca serverul, L19) ──────────
/**
 * `scriere` = coordonatele (încărcare / confirmare / anulare): fn_sud_drept 'scriere' (owner / MP), exact condiția din fn_sud_coord_*.
 * `clase` = intervalele de clasă: azi tot 'scriere' (fn_sud_clase_* din 20270116a). Propunerea (raportul PR4): funcția nouă fn_sud_drept_clase
 * (owner / MP / responsabilul CTC din rubrica ctc_responsabili). Cât timp ea lipsește pe server (PGRST202 / 42883), dreptul claselor = 'scriere';
 * după aplicare ecranul o folosește fără altă schimbare. Orice ALTĂ eroare = NECUNOSCUT (L18): `eroare` cu mesajul, nu „n-ai drept”.
 * @returns {Promise<{scriere:boolean, clase:boolean, eroare:string|null}>}
 */
export async function citesteDrepturiSud(sb, proiectId) {
  const [s, c] = await Promise.all([
    sb.rpc('fn_sud_drept', { p_proiect: proiectId, p_nivel: 'scriere' }),
    sb.rpc('fn_sud_drept_clase', { p_proiect: proiectId }),
  ])
  const mesaj = r => mapeazaEroareSud(r.error, r.status)?.mesaj || String(r.error?.message ?? 'eroare')
  if (s.error) return { scriere: false, clase: false, eroare: mesaj(s) }
  const scriere = s.data === true
  const lipsa = c.error ? mapeazaEroareSud(c.error, c.status)?.tip === 'lipsa_rpc' : false
  return { scriere, clase: scriere || (!c.error && c.data === true), eroare: c.error && !lipsa ? mesaj(c) : null }
}

// ── coordonatele: valorile (aceleași limite ca fn_sud_coord_rand_valid) ──
/** null = valoarea poate fi trimisă; altfel motivul (peste 3 zecimale, în afara domeniului). Nu se rotunjește nimic (R11). */
export function motivValoareCoordonata(v, axa) {
  if (!esteNr(v)) return `${axa}: nu e număr`
  if (Math.round(v * 1000) / 1000 !== v) return `${axa}: peste 3 zecimale`
  const max = axa === 'z' ? 10000 : 10000000
  if (Math.abs(v) >= max) return `${axa}: în afara domeniului`
  return null
}
const motivValori = r => ['x', 'y', 'z'].map(a => (r[a] === null || r[a] === undefined ? null : motivValoareCoordonata(r[a], a))).find(Boolean) || null

/** Rândurile active / propuse citite din BD (numeric → number). */
const numarDinBd = v => (typeof v === 'number' ? v : typeof v === 'string' && /^-?\d+(\.\d+)?$/.test(v) ? Number(v) : NaN)
const xyz = r => ({ x: numarDinBd(r.x), y: numarDinBd(r.y), z: numarDinBd(r.z) })
const aceleasi = (a, b) => a.x === b.x && a.y === b.y && a.z === b.z

/**
 * Pasul 1 (fără deciziile omului): fișierul citit + lanțul de suduri din pachete + pozițiile active.
 * @param {{text:string, tronsonCod:string, pachete:object[], tevi:object[], eliminate:string[], active:object[]}} p
 *   pachete = executie_pachete_lansare ale tronsonului (id, cod_document_full, revizie, km_start_m); tevi = executie_tevi ale lor (pachet_id …);
 *   eliminate = cheile serverului ale sudurilor eliminate active (R4); active = sud_coordonate în starea „activ” (cheie, x, y, z, incarcare_id).
 *   pachete / tevi / active = null → necitite: verificarea respectivă rămâne „neverificat” (L18), nu „curat”.
 * @returns {{eroare:string}|{tNr:number, randuri:object[], suduri:object[]|null, lant:object|null, activeMap:Map, propuneri:Map}}
 */
export function analizeazaCoordonate({ text, tronsonCod, pachete = null, tevi = null, eliminate = [], active = null } = {}) {
  const tNr = tronsonNrDinCod(tronsonCod)
  if (tNr === null) return { eroare: `Numărul tronsonului nu se poate citi din codul „${txt(tronsonCod)}” (serverul refuză la fel).` }
  const randuri = parseazaCoordonate(text, tNr)
  for (const r of randuri) {
    r.valoare = r.stare === 'ilizibil' ? null : motivValori(r)
    if (txt(r.codRaw).length === 0 || String(r.codRaw).length > 80) r.valoare = r.valoare || 'codul din fișier are peste 80 de caractere'
  }
  // pozițiile active (cheia ecranului → valorile), doar cele cu o cheie citibilă
  const activeMap = new Map()
  for (const a of Array.isArray(active) ? active : []) {
    const k = cheieDinServer(a.cheie)
    if (k) activeMap.set(k, { ...xyz(a), id: a.id, incarcare_id: a.incarcare_id, cheieServer: a.cheie })
  }
  // lanțul (R7): toate pachetele tronsonului, cu rândurile lor; tronsonul = numărul din cod (ca serverul)
  let lant = null, suduri = null
  if (Array.isArray(pachete) && Array.isArray(tevi)) {
    const pePachet = new Map()
    for (const t of tevi) { if (!pePachet.has(t.pachet_id)) pePachet.set(t.pachet_id, []); pePachet.get(t.pachet_id).push(t) }
    const elim = (eliminate || []).map(cheieDinServer).filter(Boolean)
    lant = lantSuduri(pachete.map(p => ({ ...p, tronson: tNr, tevi: pePachet.get(p.id) || [] })), { eliminate: elim })
    suduri = lant.suduri.filter(s => s.tronson === tNr)
  }
  // propunerile pentru codurile nesigure: din pozițiile sigure ale fișierului + cele active (doar propuneri, niciodată aplicate)
  const propuneri = new Map()
  if (suduri) {
    const sigure = coordonateCunoscute(randuri.filter(r => r.stare === 'ok' && !r.valoare), activeMap)
    const puncte = punctePentruVerificare(suduri, sigure)
    const fara = suduri.filter(s => !sigure.has(s.cheie)).map(s => s.cheie)
    const nesigure = randuri.filter(r => r.stare === 'nesigur' && !r.valoare)
    for (const p of propuneCoduri(nesigure, fara, puncte).propuneri) propuneri.set(p.linie, p)
  }
  return { tNr, randuri, suduri, lant, activeMap, propuneri, cititePachete: !!suduri, cititeActive: Array.isArray(active) }
}

// cheie → {x,y,z}: pozițiile active, peste care vin cele din fișier (fișierul e măsurătoarea nouă)
function coordonateCunoscute(randuriFisier, activeMap) {
  const m = new Map()
  for (const [k, a] of activeMap) m.set(k, { x: a.x, y: a.y, z: a.z })
  for (const r of randuriFisier) if (r.cheie) m.set(r.cheie, { x: r.x, y: r.y, z: r.z })
  return m
}

/** Decizia implicită a unui rând: ok fără problemă de valoare = trimis; repetată = scoasă automat (listată); restul = nedecis (omul alege). */
export function decizieImplicita(r) {
  if (r.valoare) return null
  if (r.stare === 'ok') return { act: 'include' }
  if (r.stare === 'repetata') return { act: 'exclude', auto: true }
  return null
}

// ce poate alege omul pe fiecare stare (nepotrivit / ilizibil / valoare greșită: doar scos; serverul le-ar refuza)
export function optiuniRand(r) {
  if (r.valoare || r.stare === 'ilizibil' || r.stare === 'nepotrivit') return ['exclude']
  if (r.stare === 'nesigur') return ['cod', 'exclude']
  if (r.stare === 'dublura') return ['include', 'exclude']
  if (r.stare === 'repetata') return ['exclude']
  return ['include', 'exclude']
}

const motivRand = r => r.valoare || r.motiv || r.stare

/**
 * Pasul 2: deciziile omului → rândurile pentru fn_sud_coord_incarca + verificările de pe ecran (§16).
 * @param {object} analiza  rezultatul analizeazaCoordonate
 * @param {Object<number,{act:'include'|'exclude'|'cod', cod?:string}>} decizii  pe linia din fișier (lipsă = decizia implicită)
 * @returns {{randuri:object[], nerezolvate:object[], erori:object[], excluse:object[], corectate:object[], verificari:object, avertismente:number, poateIncarca:boolean}}
 *   randuri = EXACT forma serverului {linie, cod_raw, cod, x, y, z}; nerezolvate / erori blochează; avertismentele cer bifa omului (nu blochează).
 */
export function rezolvaCoordonate(analiza, decizii = {}) {
  const { tNr, randuri: toate, suduri, activeMap } = analiza
  const out = [], nerezolvate = [], erori = [], excluse = [], corectate = []
  const peCheie = new Map()
  for (const r of toate) {
    const d = decizii[r.linie] || decizieImplicita(r)
    const permise = optiuniRand(r)
    if (!d || !permise.includes(d.act)) { nerezolvate.push({ linie: r.linie, codRaw: r.codRaw, stare: r.stare, motiv: motivRand(r) }); continue }
    if (d.act === 'exclude') { excluse.push({ linie: r.linie, codRaw: r.codRaw, stare: r.stare, motiv: motivRand(r), auto: !!d.auto }); continue }
    let cod = r.codRaw, cheie = r.cheie, canon = r.canon
    if (d.act === 'cod') {
      cod = txt(d.cod)
      const n = normalizeazaRandBuletin(cod, tNr)
      if (!cod) { nerezolvate.push({ linie: r.linie, codRaw: r.codRaw, stare: r.stare, motiv: 'alege codul sudurii sau scoate rândul' }); continue }
      if (cod.length > 80 || RE_DOAR_CIFRE.test(cod) || n.stare !== 'ok') {
        erori.push({ linie: r.linie, codRaw: r.codRaw, mesaj: `Codul ales „${cod}” nu e o sudură a tronsonului T${tNr}${n.motiv ? ` (${n.motiv})` : ''}.` })
        continue
      }
      cheie = n.cheie; canon = `T${n.tronson}S${n.nr}${n.sufix}`
      corectate.push({ linie: r.linie, cod_raw: r.codRaw, cod, cheie: canon })
    }
    const rand = { linie: r.linie, cod_raw: String(r.codRaw), cod, x: r.x, y: r.y, z: r.z }
    if (!peCheie.has(cheie)) peCheie.set(cheie, [])
    peCheie.get(cheie).push(r.linie)
    out.push({ rand, cheie, canon })
  }
  for (const [k, linii] of peCheie) {
    if (linii.length > 1) erori.push({ linie: linii[0], codRaw: codAfisat(k), mesaj: `Sudura ${codAfisat(k)} ar intra de ${linii.length} ori (liniile ${linii.join(', ')}): păstrează un singur rând.` })
  }
  if (out.length > MAX_RANDURI_COORD) erori.push({ linie: null, codRaw: '', mesaj: `Fișierul are ${out.length} rânduri de trimis; limita e ${MAX_RANDURI_COORD}. Împarte-l pe bucăți.` })

  // verificările (§16): față de pachete, distanțele dintre vecini, înlocuirile pozițiilor active
  const verificari = { cititePachete: !!suduri, cititeActive: analiza.cititeActive, inFisierNuInPachete: [], faraCoordonate: [], abateri: [], neverificate: [],
    problemeLant: analiza.lant ? analiza.lant.probleme : [], conflicteLant: analiza.lant ? analiza.lant.conflicte : [], inlocuiri: [], identice: 0 }
  const trimise = new Map(out.map(o => [o.cheie, o]))
  if (suduri) {
    const dinPachete = new Set(suduri.map(s => s.cheie))
    for (const o of out) if (!dinPachete.has(o.cheie)) verificari.inFisierNuInPachete.push({ linie: o.rand.linie, cod: codAfisat(o.cheie) })
    for (const s of suduri) if (!trimise.has(s.cheie) && !activeMap.has(s.cheie)) verificari.faraCoordonate.push(codAfisat(s.cheie))
    const cunoscute = coordonateCunoscute(out.map(o => ({ cheie: o.cheie, x: o.rand.x, y: o.rand.y, z: o.rand.z })), activeMap)
    const { punctePeOrdine, elemente } = punctePentruVerificare(suduri, cunoscute)
    const dist = verificaDistante(punctePeOrdine, elemente)
    verificari.abateri = dist.avertismente.map(a => ({ ...a, deAfisat: codAfisat(a.de), panaAfisat: codAfisat(a.pana) }))
    verificari.neverificate = dist.neverificate
  }
  for (const o of out) {
    const a = activeMap.get(o.cheie)
    if (!a) continue
    if (aceleasi(a, o.rand)) verificari.identice++
    else verificari.inlocuiri.push({ cheie: o.canon, cod: codAfisat(o.cheie), vechi: { x: a.x, y: a.y, z: a.z, incarcare_id: a.incarcare_id }, nou: { x: o.rand.x, y: o.rand.y, z: o.rand.z } })
  }
  const avertismente = verificari.inFisierNuInPachete.length + verificari.faraCoordonate.length + verificari.abateri.length +
    verificari.problemeLant.length + verificari.conflicteLant.length + (suduri ? 0 : 1) + (analiza.cititeActive ? 0 : 1)
  return {
    randuri: out.map(o => o.rand), nerezolvate, erori, excluse, corectate, verificari, avertismente,
    poateIncarca: out.length > 0 && nerezolvate.length === 0 && erori.length === 0,
  }
}

/** Rezumatul păstrat cu încărcarea (p_rezumat): ce s-a scos, ce s-a corectat, verificările văzute. Listele lungi = trunchiate MARCAT (L12). */
export function rezumatIncarcare(analiza, rez, { sursa = 'fisier' } = {}) {
  const lista = l => (l.length > MAX_REZUMAT_LISTA ? { primele: l.slice(0, MAX_REZUMAT_LISTA), total: l.length, trunchiat: true } : l)
  const v = rez.verificari
  return {
    format: 'pr4-coord-v1', sursa, randuri_fisier: analiza.randuri.length, trimise: rez.randuri.length,
    excluse: lista(rez.excluse.map(e => ({ linie: e.linie, cod_raw: e.codRaw, motiv: e.motiv, auto: e.auto }))),
    corectate: lista(rez.corectate),
    verificari: {
      pachete_citite: v.cititePachete, active_citite: v.cititeActive,
      in_fisier_nu_in_pachete: lista(v.inFisierNuInPachete), fara_coordonate: lista(v.faraCoordonate),
      abateri: lista(v.abateri.map(a => ({ de: a.de, pana: a.pana, distanta: a.distanta, lungime: a.lungime }))),
      distante_neverificate: v.neverificate.length, probleme_lant: v.problemeLant.length, conflicte_lant: v.conflicteLant.length,
      inlocuiri_prevazute: v.inlocuiri.length, identice: v.identice,
    },
  }
}

/**
 * Confirmarea unei ciorne: pozițiile ei (propus) față de cele active ale tronsonului → lista EXACTĂ cerută de fn_sud_coord_confirma.
 * Serverul compară mulțimea cheilor cu altă poziție activă; aici o recalculăm din aceleași rânduri citite (o diferență = 40001 și recitire).
 * @returns {{diferite:object[], identice:number, inlocuiri:string[], noi:number}}
 */
export function pregatesteConfirmareCoord(propuse = [], active = []) {
  const act = new Map()
  for (const a of active) act.set(a.cheie, a)
  const diferite = []
  let identice = 0, noi = 0
  for (const p of propuse) {
    const a = act.get(p.cheie)
    if (!a || a.incarcare_id === p.incarcare_id) { noi++; continue }
    if (aceleasi(xyz(a), xyz(p))) identice++
    else diferite.push({ cheie: p.cheie, cod: codAfisat(p.cheie), linie: p.linie, vechi: { ...xyz(a), incarcare_id: a.incarcare_id }, nou: xyz(p) })
  }
  diferite.sort((a, b) => (a.cheie < b.cheie ? -1 : a.cheie > b.cheie ? 1 : 0))
  return { diferite, identice, noi, inlocuiri: [...new Set(diferite.map(d => d.cheie))] }
}

// ── clasele de locație ───────────────────────────────────────────────────
// km: „12+350”, „12+350.125” (helperul existent kmInMm, conductaTronsonLogica.js) sau metri simpli („12350”, „12350,5”).
// Un număr cu UN separator urmat de exact 3 cifre („1.250”, „1,250”) e AMBIGUU (mii sau zecimale?) → refuz cu sugestie (L17), nu se ghicește.
const RE_METRI = /^(\d+)(?:[.,](\d{1,3}))?$/
/** Cel mai mare km acceptat la validare = cel mai mare pe care kmInMm îl recitește din forma km+metri (3 cifre de km): 999+999.999. */
export const KM_MAX_MM = 999999999
/** Text → { mm } (milimetri întregi, ca să nu apară erori de virgulă mobilă) sau { eroare }. */
export function kmTextInMm(v) {
  const s = txt(v).replace(/\s+/g, '')
  if (!s) return { eroare: 'lipsă' }
  if (s.includes('+')) {
    const mm = kmInMm(s)
    return Number.isFinite(mm) ? { mm } : { eroare: `„${s}” nu e de forma km+metri (ex. 12+350 sau 12+350.125)` }
  }
  const m = RE_METRI.exec(s)
  if (!m) return { eroare: `„${s}” nu e un număr de metri (fără separator de mii; cel mult 3 zecimale)` }
  if (m[2] && m[2].length === 3) return { eroare: `„${s}” e ambiguu (mii sau zecimale?): scrie-l ca km+metri (ex. ${Number(m[1])}+${m[2]} sau 0+${m[1].padStart(3, '0')}.${m[2]})` }
  return { mm: Number(m[1]) * 1000 + Number((m[2] || '').padEnd(3, '0') || 0) }
}
/** mm → „12+350.125” (km+metri, 3 zecimale — exact ce se trimite). */
export function fmtKm(mm) {
  if (!Number.isInteger(mm) || mm < 0) return '—'
  const km = Math.floor(mm / 1000000), rest = mm % 1000000
  const m = Math.floor(rest / 1000), z = rest % 1000
  return `${km}+${String(m).padStart(3, '0')}${z ? `.${String(z).padStart(3, '0').replace(/0+$/, '')}` : ''}`
}

// clasa: aceeași regulă ca fn_sud_clasa_interval_valid (după btrim: 1–10 caractere din [0-9 A-Z a-z . / + -]); se trimite cu majuscule
const RE_CLASA = /^[0-9A-Za-z./+-]{1,10}$/
export function normalizeazaClasa(v) {
  const s = (v === null || v === undefined ? '' : String(v)).trim()
  return RE_CLASA.test(s) ? s.toUpperCase() : null
}

/** Un rând gol al tabelului de intervale (introducere manuală). */
export const intervalGol = () => ({ de: '', pana: '', clasa: '' })

/**
 * Tabelul lipit (Excel / Word / text): 3 coloane „de  până  clasă” separate prin tab, „;” sau spații. Rândurile goale și cele care încep cu „#”
 * se sar; un rând de antet (fără nicio cifră în primele două coloane) se sare DAR se raportează (L12); orice alt rând apare (cu eroarea lui).
 * @returns {{randuri:{de:string, pana:string, clasa:string, linie:number}[], sarite:{linie:number, text:string, motiv:string}[]}}
 */
export function parseazaTabelClase(text) {
  const randuri = [], sarite = []
  let s = text == null ? '' : String(text)
  if (s.charCodeAt(0) === 0xFEFF) s = s.slice(1)
  s.split(/\r\n|\r|\n/).forEach((brut, i) => {
    const t = brut.trim()
    if (!t || t.startsWith('#')) return
    const c = t.includes('\t') ? t.split('\t').map(x => x.trim()) : t.includes(';') ? t.split(';').map(x => x.trim()) : t.split(/[ ]+/)
    while (c.length > 3 && c[c.length - 1] === '') c.pop()
    if (c.length >= 2 && !/[0-9]/.test(c[0] + c[1])) { sarite.push({ linie: i + 1, text: t, motiv: 'antet' }); return }
    if (c.length !== 3) { randuri.push({ linie: i + 1, de: t, pana: '', clasa: '', eroareForma: `${c.length} coloane (trebuie 3: de, până, clasă)` }); return }
    randuri.push({ linie: i + 1, de: c[0], pana: c[1], clasa: c[2] })
  })
  return { randuri, sarite }
}

/**
 * Validarea intervalelor ÎNAINTE de trimitere (aceleași reguli ca fn_sud_clasa_interval_valid + refuzul suprapunerilor din fn_sud_clase_confirma,
 * [km_de, km_pana): capetele comune sunt permise). Ce trimite serverul NU se schimbă după afișare: intervalele în ordinea din tabel.
 * @param {{de, pana, clasa, eroareForma?}[]} randuri
 * @returns {{intervale:{km_de:number, km_pana:number, clasa:string}[], erori:object[], suprapuneri:object[], goluri:object[], ok:boolean}}
 */
export function valideazaIntervale(randuri = []) {
  const erori = [], valide = []
  const nevide = randuri.map((r, i) => ({ ...r, poz: i + 1 })).filter(r => txt(r.de) || txt(r.pana) || txt(r.clasa) || r.eroareForma)
  nevide.forEach(r => {
    const e = []
    if (r.eroareForma) e.push(r.eroareForma)
    else {
      const de = kmTextInMm(r.de), pana = kmTextInMm(r.pana), cl = normalizeazaClasa(r.clasa)
      if (de.eroare) e.push(`de: ${de.eroare}`)
      if (pana.eroare) e.push(`până: ${pana.eroare}`)
      if (!cl) e.push(txt(r.clasa) ? `clasa „${txt(r.clasa)}”: 1–10 caractere din cifre, litere, . / + - (fără spații)` : 'clasa lipsește')
      if (!de.eroare && !pana.eroare) {
        if (pana.mm <= de.mm) e.push('„până” trebuie să fie după „de”')
        // domeniul = ce recitește kmInMm din fișierul sursei (km+metri, cel mult 3 cifre de km): altfel o ciornă neconfirmată n-ar mai putea fi
        // recitită (Jak PR4 r1 P2). Serverul acceptă până la 10.000 km; ecranul e mai strict, deci tot ce trimite se poate reciti.
        if (pana.mm > KM_MAX_MM) e.push(`în afara domeniului (cel mult ${fmtKm(KM_MAX_MM)}, sub 1.000 km)`)
      }
      if (!e.length) valide.push({ poz: r.poz, linie: r.linie ?? r.poz, de_mm: de.mm, pana_mm: pana.mm, clasa: cl })
    }
    if (e.length) erori.push({ poz: r.poz, linie: r.linie ?? r.poz, mesaj: e.join('; ') })
  })
  const suprapuneri = [], goluri = []
  const ord = [...valide].sort((a, b) => a.de_mm - b.de_mm || a.pana_mm - b.pana_mm || a.poz - b.poz)
  for (let i = 0; i < ord.length; i++) {
    for (let j = i + 1; j < ord.length && ord[j].de_mm < ord[i].pana_mm; j++) suprapuneri.push({ a: ord[i].poz, b: ord[j].poz, de_mm: ord[j].de_mm, pana_mm: Math.min(ord[i].pana_mm, ord[j].pana_mm) })
  }
  let capat = null
  for (const v of ord) { if (capat !== null && v.de_mm > capat) goluri.push({ de_mm: capat, pana_mm: v.de_mm }); capat = capat === null ? v.pana_mm : Math.max(capat, v.pana_mm) }
  if (valide.length > MAX_INTERVALE) erori.push({ poz: null, linie: null, mesaj: `${valide.length} intervale; limita e ${MAX_INTERVALE}.` })
  const intervale = valide.map(v => ({ km_de: v.de_mm / 1000, km_pana: v.pana_mm / 1000, clasa: v.clasa }))
  return { intervale, valide, erori, suprapuneri, goluri, ok: valide.length > 0 && !erori.length && !suprapuneri.length }
}

/**
 * Cum cad sudurile tronsonului pe intervale (clasaLaPoz din exportul INVENTAR — aceeași regulă, L19): fără clasă, la graniță, fără POZ KM.
 * Doar informare pentru om (inventarul are propriile blocaje, R8). suduri = lantSuduri(...).suduri ale tronsonului.
 */
export function acoperireSuduri(suduri, intervale) {
  const out = { cuClasa: 0, faraClasa: [], laGranita: [], faraPozKm: [] }
  if (!Array.isArray(suduri)) return null
  for (const s of suduri) {
    const r = clasaLaPoz(s.pozKm, intervale || [])
    if (r.clasa) out.cuClasa++
    else if (r.motiv === 'clasa_la_granita') out.laGranita.push({ cod: codAfisat(s.cheie), pozKm: s.pozKm, detaliu: r.detaliu })
    else if (r.motiv === 'fara_poz_km') out.faraPozKm.push(codAfisat(s.cheie))
    else out.faraClasa.push({ cod: codAfisat(s.cheie), pozKm: s.pozKm })
  }
  return out
}

/**
 * Fișierul sursei de clase (serverul cere un fișier în arhiva tronsonului): tabelul exact confirmat de om, cu tronsonul în antet
 * (amprenta e unică pe proiect, deci două tronsoane cu aceleași intervale nu se ciocnesc). Se poate reciti (citesteFisierClase).
 */
export function textFisierClase(tronson, intervale) {
  // km+metri (fmtKm), forma pe care kmTextInMm o recitește fără ambiguitate
  const linii = [`# clase de locatie - tronson ${txt(tronson?.cod)} (id ${tronson?.id})`, '# km_de\tkm_pana\tclasa']
  for (const i of intervale) linii.push(`${fmtKm(Math.round(i.km_de * 1000))}\t${fmtKm(Math.round(i.km_pana * 1000))}\t${i.clasa}`)
  return linii.join('\n') + '\n'
}
/** Fișierul de clase recitit (ciornă rămasă neconfirmată) → rândurile tabelului; alt format = eroare, nu tabel gol (L18). */
export function citesteFisierClase(text) {
  const { randuri } = parseazaTabelClase(text)
  if (!randuri.length) return { ok: false, mesaj: 'Fișierul sursei nu conține intervale.' }
  return { ok: true, randuri: randuri.map(r => ({ de: r.de, pana: r.pana, clasa: r.clasa })) }
}
