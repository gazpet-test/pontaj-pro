// ════════════════════════════════════════════════════════════════
// ctcGenerareSuduraDb.js — citirea datelor din ERP pentru „Tabel de execuție a sudurilor” / „Buletin VT” pe (carte, tronson) și atașarea ciornei pe poziție.
// Clientul Supabase se primește ca argument (testabil cu un client fals). DOAR CITIRI pe Izometrie / arhiva NDT / CTC S9a; singura scriere = ciorna PDF
// pe poziția cărții (bucket ctc-documente + rândul ctc_documente_carte, aceleași politici ca încărcarea manuală). Fără schemă nouă.
//   * dreptul: fn_ctc_carte_drept(carte, true) — scrierea CTC pe carte (aceeași definiție ca restul cărții, L19) + fn_executie_proiect_permis(proiect, false)
//     (cerut de citirea sudurilor); eroare = necunoscut, nu „nu” (L18);
//   * sursele OBLIGATORII (sudurile + execuțiile cărții, RPC-urile S9a) → o eroare oprește generarea; cele OPȚIONALE (Izometria: serii / dimensiuni;
//     arhiva NDT) → { stare: 'ok' | 'fara_drept' | 'eroare' }: necitit ≠ gol, rezumatul o spune;
//   * L23: tabelele pe keyset (id) până la pagina goală, RPC-urile de listă pe pagini (keyset pe cheia completă), id-urile în .in() pe bucăți.
// ════════════════════════════════════════════════════════════════
import { paginareKeyset } from '../hrDeciziiUtil.js'
import { bucatiChei } from './ctcRegistru.js'
import { decizieCiorna, caleCiorna, numeCiorna, esteCiornaGenerata, tipGenerare, esteVtMetoda } from './ctcGenerareSudura.js'
import { citesteTeviTronson } from './ctcGenerareIzolatieDb.js'

export const BUCKET_CTC = 'ctc-documente'
const BUCATA = 100
const mesaj = (e) => (e && (e.message || e.error_description)) || String(e)

const toate = (sb, tabel, select, filtre) => paginareKeyset((ultim, n) => {
  const q = filtre(sb.from(tabel).select(select)).order('id', { ascending: true }).limit(n)
  return ultim == null ? q : q.gt('id', ultim)
})
async function toatePeIds(sb, tabel, select, coloana, ids, filtre = (q) => q) {
  const rez = []
  for (const buc of bucatiChei([...new Set(ids)], BUCATA)) rez.push(...await toate(sb, tabel, select, q => filtre(q.in(coloana, buc))))
  return rez
}
// un RPC de listă paginat pe rânduri: keyset pe cheia completă (`chei`), parametrii cursorului în aceeași ordine, până la pagina GOALĂ
const maiMare = (a, b) => { for (let i = 0; i < a.length; i++) { if (a[i] !== b[i]) return a[i] > b[i] } return false }
async function toatePaginile(sb, nume, args, chei, parametri, limita = 500) {
  const rez = []
  let dupa = null
  for (;;) {
    const cursor = Object.fromEntries(parametri.map((p, i) => [p, dupa ? dupa[i] : null]))
    const r = await sb.rpc(nume, { ...args, ...cursor, p_limita: limita })
    if (r.error) throw r.error
    const pag = r.data || []
    if (!pag.length) return rez
    if (pag.length > limita) throw new Error(`${nume}: pagina are mai multe rânduri decât limita`)
    rez.push(...pag)
    const ultim = chei.map(k => pag[pag.length - 1][k])
    if (ultim.some(v => v == null) || (dupa && !maiMare(ultim, dupa))) throw new Error(`${nume}: paginarea nu avansează`)
    dupa = ultim
  }
}

// Dreptul de a genera = scrierea CTC pe carte (fn_ctc_carte_drept(carte, true)) ȘI accesul la proiectul cărții în Execuție (fn_executie_proiect_permis(proiect,
// false) — RPC-urile S9a care citesc sudurile îl cer; fără el citirea ar pica). true doar dacă ambele sunt true; oricare false → false; altfel (eroare / alt
// răspuns / proiect lipsă) → null (necunoscut: butonul rămâne oprit, cu mesaj). Serverul rămâne poarta reală (RLS + RPC-uri).
const boolSauNull = async (p) => {
  try { const { data, error } = await p; return error ? null : data === true ? true : data === false ? false : null } catch (_) { return null }
}
export async function dreptGenerare(sb, carteId, proiectId) {
  if (proiectId == null) return null
  const [carte, proiect] = await Promise.all([
    boolSauNull(sb.rpc('fn_ctc_carte_drept', { p_carte: carteId, p_scriere: true })),
    boolSauNull(sb.rpc('fn_executie_proiect_permis', { p_proiect: proiectId, p_scriere: false })),
  ])
  if (carte === false || proiect === false) return false
  return carte === true && proiect === true ? true : null
}

// Rezultatul unei scrieri eșuate (L05): CERT doar la un răspuns HTTP 4xx al serverului (status-ul răspunsului Supabase, nu un câmp din eroare; 408 =
// timeout → necunoscut). Rețea (status 0 / lipsă), 5xx (inclusiv PGRST003 cu 504) = NECUNOSCUT: serverul poate să fi scris.
export function esecCert(status) {
  const s = Number(status)
  return Number.isInteger(s) && s >= 400 && s < 500 && s !== 408
}

export async function tronsoaneProiect(sb, proiectId) {
  return toate(sb, 'executie_tronsoane', 'id, cod, proiect_id, km_start_m, km_end_m', q => q.eq('proiect_id', proiectId))
}

// sursa opțională: rpc de drept → true (citește) / false (fara_drept) / eroare
async function sursaOptionala(sb, rpc, args, citeste) {
  let d
  try { d = await sb.rpc(rpc, args) } catch (e) { return { stare: 'eroare', mesaj: mesaj(e) } }
  if (d.error) return { stare: 'eroare', mesaj: mesaj(d.error) }
  if (d.data === false) return { stare: 'fara_drept' }
  if (d.data !== true) return { stare: 'eroare', mesaj: 'răspuns neașteptat la verificarea dreptului' }
  try { return { stare: 'ok', ...(await citeste()) } } catch (e) { return { stare: 'eroare', mesaj: mesaj(e) } }
}

/**
 * Fotografia datelor ERP ale unui tronson, citită O DATĂ (documentul generat = exact ce s-a arătat în rezumat).
 * @returns {Promise<object>} { citit_la, tronson, suduri, executii, verificare, sudori, poansoane, proceduri, izo, ndt } — aruncă pe sursele obligatorii
 */
export async function citesteFotografie(sb, { carte, tronson, acum = Date.now() }) {
  if (!carte?.id || carte.proiect_id == null) throw new Error('Cartea nu are proiect în Execuție: sudurile nu se pot citi.')
  if (!tronson?.id) throw new Error('Alege tronsonul din Execuție.')
  if (tronson.proiect_id != null && tronson.proiect_id !== carte.proiect_id) throw new Error('Tronsonul ales nu e al proiectului cărții.')
  const proiect = carte.proiect_id
  // sudurile (inclusiv anulate, numărate în rezumat) + execuțiile + verificarea (titularii) — prin RPC-urile S9a (dreptul CTC + accesul pe proiect)
  const [suduri, executii, verificare] = await Promise.all([
    toatePaginile(sb, 'fn_ctc_sudori_propune', { p_carte: carte.id, p_tronson: tronson.id }, ['sudura_id'], ['p_dupa']),
    toate(sb, 'ctc_sudura_executii', 'id, sudura_id, proiect_id, tronson_id, remediere, data_executie, procedura_id, grosime_ctc_mm, diametru_ctc_mm, stare',
      q => q.eq('proiect_id', proiect).eq('tronson_id', tronson.id).eq('stare', 'activa')),
    toatePaginile(sb, 'fn_ctc_sudori_verificare', { p_carte: carte.id, p_tronson: tronson.id }, ['executie_id', 'cheie_sudor'], ['p_dupa', 'p_dupa_sudor']),
  ])
  for (const s of suduri) if (s.tronson_id !== tronson.id) throw new Error(`sudura ${s.sudura_id} nu e pe tronsonul ales`)
  for (const e of executii) if (e.tronson_id !== tronson.id || e.proiect_id !== proiect) throw new Error(`execuția ${e.id} nu e pe tronsonul ales`)
  const sudori = await toatePeIds(sb, 'ctc_sudura_sudori', 'id, executie_id, poanson_id, stare', 'executie_id', executii.map(e => e.id), q => q.eq('stare', 'activa'))
  const idPoans = sudori.map(s => s.poanson_id).filter(x => x != null)
  const idProc = executii.map(e => e.procedura_id).filter(x => x != null)
  const [poansoane, proceduri] = await Promise.all([
    toatePeIds(sb, 'ctc_poansoane', 'id, cod', 'id', idPoans),
    toatePeIds(sb, 'ctc_proceduri_sudare', 'id, tip, numar, revizie, stare', 'id', idProc),
  ])
  const idSuduri = suduri.map(s => s.sudura_id)
  // Izometria (doar citire, cu dreptul ei: fn_izo_citire): seria țevii din schemă, țeava legată (dimensiunea), capetele sudurilor de teren
  const izo = await sursaOptionala(sb, 'fn_izo_citire', { p_proiect: proiect }, async () => {
    const dosar = await toatePeIds(sb, 'izo_dosar_suduri', 'id, sudura_id, remediere, serie_teava, legatura, teava_id', 'sudura_id', idSuduri)
    const capete = await toatePeIds(sb, 'izo_suduri_capete', 'id, sudura_id, parte, bucata_id, activ', 'sudura_id', idSuduri, q => q.eq('activ', true))
    const idTevi = dosar.map(d => d.teava_id).filter(x => x != null), idBuc = capete.map(c => c.bucata_id).filter(x => x != null)
    const [tevi, bucati] = await Promise.all([
      toatePeIds(sb, 'executie_tevi', 'id, serie_unica, dimensiune', 'id', idTevi),
      toatePeIds(sb, 'magazie_bucati', 'id, serie', 'id', idBuc),
    ])
    // o țeavă / bucată referită care nu vine înapoi (ștearsă sau ascunsă de drepturi) se numără — nu se ia drept „fără date” în tăcere (L12)
    const negasite = new Set(idTevi.filter(id => !tevi.some(t => t.id === id))).size + new Set(idBuc.filter(id => !bucati.some(b => b.id === id))).size
    return { dosar, capete, tevi, bucati, negasite }
  })
  // arhiva NDT (doar citire, dreptul ei: fn_sud_drept citire): buletinele CONFIRMATE ale tronsonului + rândurile lor
  const ndt = await sursaOptionala(sb, 'fn_sud_drept', { p_proiect: proiect, p_nivel: 'citire' }, async () => {
    const buletine = await toate(sb, 'sud_buletine', 'id, proiect_id, tronson_id, metoda, numar, data_buletin, stare',
      q => q.eq('proiect_id', proiect).eq('tronson_id', tronson.id).eq('stare', 'confirmat'))
    for (const b of buletine) if (b.tronson_id !== tronson.id || b.stare !== 'confirmat') throw new Error(`buletinul ${b.id} nu e confirmat pe tronsonul ales`)
    const randuri = await toatePeIds(sb, 'sud_buletin_randuri', 'id, buletin_id, stare_cod, tronson_nr, nr, sufix, refacuta, remediere, rezultat, data_inspectie',
      'buletin_id', buletine.map(b => b.id))
    return { buletine, randuri }
  })
  return { citit_la: acum, tronson, suduri, executii, verificare, sudori, poansoane, proceduri, izo, ndt }
}

/**
 * Fotografia pentru „Buletin de examinare vizuală” (macheta CTC, 29.12.2026), citită O DATĂ: pachetele de lansare ale tronsonului + rândurile lor ordonate
 * (OBLIGATORII, aceeași citire ca PV-ul de izolație), sudurile Izometriei (OBLIGATORII, fn_ctc_sudori_propune: stările „anulata”) și, OPȚIONAL, arhiva NDT
 * (buletinele VT CONFIRMATE ale proiectului + rândurile lor + sudurile eliminate prin tăiere active), cu dreptul ei (fn_sud_drept citire): necitit ≠ gol (L18).
 * @returns {Promise<object>} { citit_la, tronson, pachete, tevi, suduri, izo: { stare, dosar }, ndt: { stare, mesaj?, buletine, randuri, eliminate } } — aruncă pe sursele obligatorii
 */
export async function citesteFotografieVt(sb, { carte, tronson, acum = Date.now() }) {
  if (!carte?.id || carte.proiect_id == null) throw new Error('Cartea nu are proiect în Execuție: sudurile nu se pot citi.')
  if (!tronson?.id) throw new Error('Alege tronsonul din Execuție.')
  if (tronson.proiect_id != null && tronson.proiect_id !== carte.proiect_id) throw new Error('Tronsonul ales nu e al proiectului cărții.')
  const proiect = carte.proiect_id
  const [pach, suduri] = await Promise.all([
    citesteTeviTronson(sb, { carte, tronson, acum }),
    toatePaginile(sb, 'fn_ctc_sudori_propune', { p_carte: carte.id, p_tronson: tronson.id }, ['sudura_id'], ['p_dupa']),
  ])
  for (const s of suduri) if (s.tronson_id !== tronson.id) throw new Error(`sudura ${s.sudura_id} nu e pe tronsonul ales`)
  const ndt = await sursaOptionala(sb, 'fn_sud_drept', { p_proiect: proiect, p_nivel: 'citire' }, async () => {
    // buletinele de pe TOT proiectul, nu doar cele cu antetul pe tronson: o sudură a tronsonului poate fi „respins” pe buletinul altuia (tronsonul
    // rândului decide, în ndtPeTronson); rândurile se citesc doar pentru metoda VT (sau metodă lipsă)
    const [toateBul, eliminate] = await Promise.all([
      toate(sb, 'sud_buletine', 'id, proiect_id, tronson_id, metoda, numar, data_buletin, stare',
        q => q.eq('proiect_id', proiect).eq('stare', 'confirmat')),
      toate(sb, 'sud_suduri_eliminate', 'id, tronson_id, cheie, activ', q => q.eq('tronson_id', tronson.id).eq('activ', true)),
    ])
    for (const b of toateBul) if (b.proiect_id !== proiect || b.stare !== 'confirmat') throw new Error(`buletinul ${b.id} nu e confirmat pe proiectul cărții`)
    for (const e of eliminate) if (e.tronson_id !== tronson.id || e.activ !== true) throw new Error(`sudura eliminată ${e.id} nu e activă pe tronsonul ales`)
    const buletine = toateBul.filter(b => esteVtMetoda(b.metoda))
    const randuri = await toatePeIds(sb, 'sud_buletin_randuri', 'id, buletin_id, stare_cod, tronson_nr, nr, sufix, refacuta, remediere, rezultat, data_inspectie',
      'buletin_id', buletine.map(b => b.id))
    return { buletine, randuri, eliminate }
  })
  // remedierile din schemele izometrice (dreptul Izometriei): pachetul are codul inițial, schema are „R” — necitit ≠ „fără remedieri” (L18)
  const izo = await sursaOptionala(sb, 'fn_izo_citire', { p_proiect: proiect }, async () => ({
    dosar: await toatePeIds(sb, 'izo_dosar_suduri', 'id, sudura_id, remediere', 'sudura_id', suduri.map(s => s.sudura_id)),
  }))
  return { citit_la: acum, tronson, pachete: pach.pachete, tevi: pach.randuri, suduri, ndt, izo }
}

/**
 * Atașează PDF-ul generat pe poziție ca CIORNĂ (status „incarcat”, fișier CIORNA_…, în carte-<id>/generat/): nu „verificat”.
 * Ordinea (L02 / L05): 1) încărcarea fișierului NOU (cale unică, fără upsert); 2) rândul poziției se schimbă cu CAS pe starea CITITĂ (status + calea fișierului:
 * 0 rânduri = altă sesiune a schimbat poziția → fișierul nou se scoate, nimic nu s-a schimbat); 3) DOAR după rândul confirmat se scoate ciorna veche
 * (doar ea: o ciornă generată, niciodată un document încărcat de om). Rezultat necunoscut la pasul 2 (rețea / 5xx) = nu se șterge nimic (`necunoscut`).
 * @returns {Promise<{row, inlocuit:boolean, avertisment?:string}>}
 */
// `esteValid()` (opțional) = fereastra care a cerut atașarea e încă deschisă și pe aceeași cerere (L24): verificat după încărcare, ÎNAINTEA scrierii rândului;
// invalid = fișierul nou se scoate și nimic nu se scrie pe poziție (`abandonat`).
export async function ataseazaCiorna(sb, { carteId, doc, tip, tronsonCod, blob, nrPagini, profileId, unic, acum = new Date(), esteValid = () => true }) {
  const dec = decizieCiorna(doc, carteId)
  if (!dec.permis) throw new Error(dec.motiv)
  if (tipGenerare(doc) !== tip) throw new Error('Documentul cerut nu corespunde poziției (denumirea / tronsonul s-au schimbat): reîncarcă cartea.')
  if (!esteValid()) { const e = new Error('Generarea a fost abandonată (fereastra s-a închis): nu s-a scris nimic.'); e.abandonat = true; throw e }
  const cale = caleCiorna(carteId, doc.id, tip, unic)
  const up = await sb.storage.from(BUCKET_CTC).upload(cale, blob, { contentType: 'application/pdf', upsert: false })
  if (up.error) throw new Error('Încărcarea ciornei: ' + mesaj(up.error))
  if (!esteValid()) {
    await sb.storage.from(BUCKET_CTC).remove([cale]).catch(() => {})
    const e = new Error('Generarea a fost abandonată (fereastra s-a închis): nu s-a scris nimic pe poziție.'); e.abandonat = true; throw e
  }
  let q = sb.from('ctc_documente_carte').update({
    sursa: 'upload', fisier_bucket: BUCKET_CTC, fisier_path: cale, fisier_nume: numeCiorna(tip, tronsonCod), fisier_size_bytes: blob.size ?? null,
    cfd_id: null, nr_pagini: Number.isInteger(nrPagini) && nrPagini > 0 ? nrPagini : null,
    status: 'incarcat', verificat_de: null, verificat_la: null, uploadat_de: profileId || null, uploadat_la: acum.toISOString(),
  // CAS pe TOT ce a decis generarea (L01 / L03): starea + fișierul citit ȘI denumirea + tronsonul poziției (ele aleg tipul documentului și conținutul lui):
  // o poziție redenumită / mutată pe alt tronson între timp = 0 rânduri = conflict
  }).eq('id', doc.id).eq('carte_id', carteId).eq('sursa', 'upload').eq('status', doc.status)
    .eq('denumire_document', doc.denumire_document)
    // și câmpurile pe care decizieCiorna le-a folosit ca să permită scrierea: legătura cu alt registru și bucket-ul fișierului citit
    .is('referinta_id', null)
  q = doc.fisier_path ? q.eq('fisier_path', doc.fisier_path) : q.is('fisier_path', null)
  q = doc.tronson == null ? q.is('tronson', null) : q.eq('tronson', doc.tronson)   // poziție generală (PVRC pe lot): tronson NULL, comparat cu IS
  q = doc.fisier_bucket ? q.eq('fisier_bucket', doc.fisier_bucket) : q.is('fisier_bucket', null)
  let res
  try { res = await q.select() } catch (e) { res = { error: { message: mesaj(e) }, status: 0 } }
  if (res.error) {
    if (esecCert(res.status)) {
      await sb.storage.from(BUCKET_CTC).remove([cale]).catch(() => {})
      throw new Error('Salvarea poziției a fost refuzată: ' + mesaj(res.error))
    }
    const e = new Error(`Rezultatul salvării nu se cunoaște (${mesaj(res.error)}): reîncarcă cartea și verifică poziția înainte de a regenera.`)
    e.necunoscut = true
    throw e
  }
  const rows = Array.isArray(res.data) ? res.data : []
  if (rows.length !== 1) {
    await sb.storage.from(BUCKET_CTC).remove([cale]).catch(() => {})
    const e = new Error('Poziția s-a schimbat între timp (alt utilizator / altă fereastră): nu s-a scris nimic. Reîncarcă cartea.')
    e.conflict = true
    throw e
  }
  let avertisment
  if (dec.inlocuieste && esteCiornaGenerata(doc, carteId) && doc.fisier_path !== cale) {
    const r = await sb.storage.from(BUCKET_CTC).remove([doc.fisier_path]).catch(err => ({ error: err }))
    if (r?.error) avertisment = 'Ciorna nouă e pe poziție, dar fișierul ciornei vechi n-a putut fi șters din arhivă.'
  }
  return { row: rows[0], inlocuit: !!dec.inlocuieste, avertisment }
}
