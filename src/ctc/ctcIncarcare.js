// ════════════════════════════════════════════════════════════════
// ctcIncarcare.js — încărcarea unui document pe o poziție a cărții CTC (cerere din teren, 07.12.2026). Clientul Supabase se primește ca argument
// (testabil cu un client fals). FĂRĂ schemă nouă: o poziție ține în continuare UN fișier (ctc_documente_carte.fisier_path), deci borderoul, ZIP-ul,
// generatorul „⚙ Din ERP” (#1313) și paginarea rămân neschimbate.
//   * MAI MULTE FIȘIERE pentru ACELAȘI document (ex. o diagramă de probă exportată în 2 PDF-uri): omul le alege deodată, le pune în ordine / scoate
//     unul, iar browserul le lipește într-un singur PDF (pdf.js + jsPDF, ca la „✂ Pagini”, TKT-2026-0399 — fără pdf-lib, interzis în frontend);
//     numărul de pagini al poziției = suma exactă a paginilor (ctcLipirePdf.js).
//   * Același document pe ALT tronson / ALTĂ probă: la încărcarea pe o poziție care are deja fișier, omul alege „înlocuiești” sau „adaugi pe alt
//     tronson / probă” → poziția soră (aceeași denumire) pe unitatea aleasă: cea goală existentă, dacă e, altfel una nouă (ca „⧉ Duplică”).
//   * Rețea (L05): încărcarea în Storage se reîncearcă AUTOMAT o dată pe aceeași cale (unică: poziție + timp + cheie aleatoare, upsert false →
//     nu se poate dubla); „există deja” la reîncercare = prima încercare a ajuns (verificat pe mărime). Rândul poziției se scrie cu CAS pe starea citită
//     (L01): 0 rânduri = altă sesiune a schimbat poziția → fișierul nou se scoate; rezultat necunoscut (rețea / 5xx) = nu se șterge nimic, se recitește.
//   * Registrul local al încărcărilor (L04 / L05): fiecare încărcare începută e notată în browser înainte de primul apel; un rezultat necunoscut se
//     reconciliază la reluare (același conținut, SHA-256 = aceeași cale) și la deschiderea cărții; un fișier se scoate din Storage DOAR cu dovada că
//     nicio scriere întârziată nu-l mai poate atașa (fără dovadă rămâne: orfan inofensiv, nu legătură ruptă).
// ════════════════════════════════════════════════════════════════
import { MAX_BYTES, slugFisier, etichetaTronson } from './ctcUtil.js'
import { esteExcel } from './ctcManometru.js'

export const BUCKET_CTC = 'ctc-documente'
export const MAX_FISIERE_LIPITE = 20          // câte fișiere se pot lipi într-un document (o diagramă / un act vine în 2–5 bucăți)
export const MAX_PAGINI_LIPITE = 300          // plafon de memorie în browser (o pagină randată ≈ 0,2–0,5 MB în PDF-ul lipit)
export const MAX_BYTES_INTRARE = 200 * 1024 * 1024   // suma fișierelor alese (se țin în memorie la lipire)

const mesaj = (e) => (e && (e.message || e.error_description || e.error)) || String(e)
export const estePdf = (f) => !!f && (f.type === 'application/pdf' || /\.pdf$/i.test(f.name || ''))
export const esteImagine = (f) => !!f && /^image\//.test(f.type || '')
const fmtMb = (b) => (b / 1048576).toFixed(1)

// Rezultatul unei scrieri eșuate în BD (L05): CERT doar la un răspuns HTTP 4xx (status-ul răspunsului supabase-js; 408 = timeout → necunoscut).
// Aceeași regulă ca la ciorna generată (ctcGenerareSuduraDb.esecCert), aici ca să nu tragem după noi citirile Izometrie.
export function esecCert(status) {
  const s = Number(status)
  return Number.isInteger(s) && s >= 400 && s < 500 && s !== 408
}

// Eroarea din Storage (storage-js: StorageApiError are `status` HTTP numeric + `statusCode` din corp; StorageUnknownError = fără status, ex. „Failed to fetch”):
//   'duplicat'  — obiectul există deja (corp statusCode 409 / „already exists” / „Duplicate”);
//   'refuz'     — orice alt 4xx (fără 408): drept, mărime, nume — determinist, nu se reîncearcă;
//   'necunoscut'— rețea, 5xx, 408, fără status: serverul poate să fi primit fișierul.
export function felEroareStorage(err) {
  if (!err) return null
  const status = Number(err.status)
  const cod = String(err.statusCode ?? '')
  const text = `${err.message || ''} ${typeof err.error === 'string' ? err.error : ''}`
  if (cod === '409' || status === 409 || /already exists|duplicate/i.test(text)) return 'duplicat'
  if (Number.isInteger(status) && status >= 400 && status < 500 && status !== 408) return 'refuz'
  return 'necunoscut'
}
export const esteRetea = (err) => /failed to fetch|networkerror|network request failed|load failed|fetch failed|err_network|err_internet/i.test(mesaj(err))
const faraDrept = (err, status) => [401, 403].includes(Number(status ?? err?.status)) || ['401', '403', '42501'].includes(String(err?.statusCode ?? err?.code ?? ''))
  || /row-level security|not authorized|unauthorized|permission denied/i.test(mesaj(err))

export const MESAJ_RETEA = 'Conexiunea la server s-a întrerupt în timpul încărcării (problemă de internet). Am reîncercat automat o dată și tot n-a mers. '
  + 'Verifică internetul și încarcă din nou; pe poziție nu s-a schimbat nimic.'
export const MESAJ_FARA_DREPT = 'Nu ai drept să încarci documente în această carte tehnică (serverul a refuzat). Cere acces pe modulul CTC / pe proiectul cărții.'

// Mesajul clar (în română) al unei încărcări eșuate în Storage; `fel` din felEroareStorage.
export function mesajUpload(err, fel) {
  if (fel === 'necunoscut') return esteRetea(err) ? MESAJ_RETEA
    : `Serverul nu a răspuns la încărcare (${mesaj(err)}). Am reîncercat automat o dată. Încearcă din nou peste un minut; pe poziție nu s-a schimbat nimic.`
  if (faraDrept(err)) return MESAJ_FARA_DREPT
  if (Number(err?.status) === 413 || String(err?.statusCode) === '413' || /too large|maximum allowed size|payload/i.test(mesaj(err))) {
    return 'Fișierul e mai mare decât permite arhiva (50 MB). Împarte-l în două poziții.'
  }
  return 'Serverul a refuzat încărcarea fișierului: ' + mesaj(err)
}

const asteaptaImplicit = (ms) => new Promise(r => setTimeout(r, ms))

/**
 * Urcă fișierul în Storage pe `cale` (unică, upsert false), cu O reîncercare automată pe aceeași cale dacă prima încercare are rezultat necunoscut (rețea / 5xx).
 * „Există deja” = fișierul a ajuns într-o încercare anterioară pe ACEEAȘI cale (reîncercarea de acum sau o reluare din registru, `caleCunoscuta`) — acceptat
 * DOAR dacă obiectul are exact mărimea fișierului; altfel rezultatul rămâne necunoscut (nu se scrie poziția).
 * @returns {Promise<{ reincercat: boolean }>}  — aruncă Error cu `fel` ('refuz' | 'necunoscut'), `necunoscut`, `dupaNecunoscut` și mesaj în română
 */
export async function urcaFisier(sb, cale, blob, { asteapta = asteaptaImplicit, pauzaMs = 1500, caleCunoscuta = false } = {}) {
  let necunoscutInainte = false
  for (let incercare = 1; ; incercare++) {
    let r
    try { r = await sb.storage.from(BUCKET_CTC).upload(cale, blob, { contentType: 'application/pdf', upsert: false }) } catch (e) { r = { error: e } }
    if (!r?.error) return { reincercat: incercare > 1 }
    const fel = felEroareStorage(r.error)
    if (fel === 'duplicat' && (incercare > 1 || caleCunoscuta)) {
      let info = null
      try { info = await sb.storage.from(BUCKET_CTC).info(cale) } catch (e) { info = { error: e } }
      const marime = Number(info?.data?.size ?? info?.data?.metadata?.size)
      if (!info?.error && Number.isFinite(marime) && marime === blob.size) return { reincercat: true }
      const e = new Error('Încărcarea a avut o întrerupere și nu pot confirma că fișierul a ajuns întreg. Încarcă din nou; pe poziție nu s-a schimbat nimic.')
      e.fel = 'necunoscut'; e.necunoscut = true; e.dupaNecunoscut = true; e.cale = cale
      throw e
    }
    if (fel === 'necunoscut' && incercare === 1) { necunoscutInainte = true; await asteapta(pauzaMs); continue }
    const e = new Error(fel === 'duplicat' ? 'Serverul a refuzat încărcarea: există deja un fișier cu același nume. Încarcă din nou.' : mesajUpload(r.error, fel))
    e.fel = fel === 'duplicat' ? 'refuz' : fel; e.cale = cale
    e.necunoscut = e.fel === 'necunoscut'
    e.dupaNecunoscut = necunoscutInainte || e.necunoscut   // o încercare a avut rezultat necunoscut: fișierul poate exista pe server
    throw e
  }
}

// Cheie aleatoare pentru calea fișierului (nu un contor / timestamp singur): două încărcări în aceeași milisecundă nu se pot ciocni.
export function cheieUnica() {
  try { if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID().replace(/-/g, '').slice(0, 12) } catch (_) { /* rezervă mai jos */ }
  return Math.random().toString(36).slice(2, 14).padEnd(12, '0')
}
export const caleIncarcare = (carteId, docId, numeFisier, ts, unic) => `carte-${carteId}/${docId}_${ts}_${unic}_${slugFisier(numeFisier)}`

const esteProprie = (d) => d.sursa === 'upload' && d.fisier_bucket === BUCKET_CTC && !!d.fisier_path
// scoaterea unui obiect din Storage: true doar la confirmare (supabase-js întoarce { error }, nu aruncă)
async function scoate(sb, cale) {
  try { const r = await sb.storage.from(BUCKET_CTC).remove([cale]); return !r?.error } catch (_) { return false }
}

// ─── Registrul local al încărcărilor (L04 / L05) ───
// O încărcare ÎNCEPUTĂ se notează în browser (localStorage) ÎNAINTE de primul apel, câte o intrare pe cheia ei aleatoare (nu o listă comună): calea
// fișierului, amprenta SHA-256 a conținutului, fișierul vechi propriu al poziției (= valoarea `fisier_path` pe care o cere CAS-ul rândului), faza
// ('upload' = rândul NU s-a trimis încă de tabul ei; 'rand' = s-a trimis, rezultat posibil necunoscut; 'curatenie' = rândul confirmat, a rămas de scos
// fișierul vechi; 'orfan' = propria cerere s-a încheiat cert fără rând, a rămas de scos fișierul nou). Intrarea iese doar la rezultat dovedit.
// Regula de ștergere (fără praguri de timp): un fișier încărcat se scoate din Storage DOAR cu dovada că nicio scriere întârziată nu-l mai poate atașa:
//   * propria cerere s-a încheiat cert (refuz 4xx, conflict 0 rânduri, abandon înainte de trimiterea rândului) — în tabul care a făcut-o; SAU
//   * rândul poziției, citit acum, are pe el ALT fișier decât cel vechi propriu cerut de CAS: căile proprii sunt unice și nu se mai scriu niciodată
//     înapoi, deci UPDATE-ul întârziat (CAS pe `fisier_path` = cel vechi) nu mai poate potrivi rândul.
// Fără dovadă (ex. poziția era goală: „fără fișier” poate reveni), obiectul RĂMÂNE în Storage (orfan inofensiv, nu legătură ruptă); intrarea se uită
// după EXPIRARE_INTRARE_MS. Intrările cu cerere în zbor în acest tab nu se ating. Reluarea (aceeași cale) = doar în același tab, fără cerere în zbor,
// pentru ACELAȘI conținut (SHA-256 egal), nu după nume + mărime.
export const EXPIRARE_INTRARE_MS = 7 * 24 * 3600 * 1000
export const TAB_ID = cheieUnica()
const inZbor = new Set()
const cozi = new Map()   // (carte:poziție) → ultima încărcare din acest tab; încărcările pe aceeași poziție merg pe rând (incarcaPePozitie)
const PREFIX_REGISTRU = 'ctc_incarcare:'

export function registruLocal(storage = globalThis.localStorage) {
  const prefix = (carteId, docId) => `${PREFIX_REGISTRU}${carteId}:${docId != null ? docId + ':' : ''}`
  return {
    lista(carteId, docId = null) {
      const p = prefix(carteId, docId), rez = []
      for (let i = 0; i < storage.length; i++) {
        const k = storage.key(i)
        if (k && k.startsWith(p)) rez.push({ cheie: k, valoare: JSON.parse(storage.getItem(k)) })
      }
      return rez
    },
    cheie: (carteId, docId, unic) => `${prefix(carteId, docId)}${unic}`,
    scrie(cheie, valoare) {
      const s = JSON.stringify(valoare)
      storage.setItem(cheie, s)
      if (storage.getItem(cheie) !== s) throw new Error('registrul local nu a păstrat intrarea')
    },
    sterge(cheie) { storage.removeItem(cheie) },
  }
}
// intrarea are forma scrisă de noi, pe cartea / poziția din cheie (căile încep cu carte-<id>/<poz>_); altfel nu se atinge nimic pe baza ei
function intrareValida(v, carteId, docId) {
  const aPozitiei = (c) => typeof c === 'string' && c.startsWith(`carte-${carteId}/`)
  return !!v && typeof v === 'object' && typeof v.cale === 'string' && v.cale.startsWith(`carte-${carteId}/${docId}_`) && ['upload', 'rand', 'curatenie', 'orfan'].includes(v.faza)
    && Number.isFinite(v.la) && Number.isInteger(v.docId) && v.docId === Number(docId) && (v.vechi == null || aPozitiei(v.vechi))
    && (v.sha == null || /^[0-9a-f]{64}$/.test(v.sha)) && (v.asteptat == null || typeof v.asteptat === 'string')
}

// SHA-256 (hex) al conținutului; null dacă browserul nu îl poate calcula (atunci nu există reluare pe aceeași cale, doar cale nouă)
export async function amprentaSha256(fisier) {
  try {
    const d = await globalThis.crypto.subtle.digest('SHA-256', await fisier.arrayBuffer())
    return [...new Uint8Array(d)].map(b => b.toString(16).padStart(2, '0')).join('')
  } catch (_) { return null }
}

/**
 * Reconciliază intrările din registru ale unei cărți (docId = null) sau ale unei poziții, după regula de mai sus. Întoarce { reluare: {cheie, cale} | null, ramase }.
 * `reluare` = intrare a ACESTUI tab, fără cerere în zbor, în faza 'upload', pe aceeași poziție, cu ACELAȘI SHA-256 ȘI același context CAS (`asteptat` = fișierul
 * pe care UPDATE-ul îl cere pe rând) → încărcarea continuă pe aceeași cale, cu intrarea NESCHIMBATĂ. Contextul unei căi e imuabil: dovada de ștergere a altui tab
 * (rândul ≠ `vechi`) rămâne adevărată pentru orice UPDATE viitor pe acea cale. Context schimbat = cale nouă.
 */
export async function reconciliazaRegistru(sb, { carteId, docId = null, registru, sha = null, asteptat, acum = Date.now() }) {
  let ramase = 0, reluare = null
  for (const { cheie, valoare: v } of registru.lista(carteId, docId)) {
    const poz = Number(cheie.slice(PREFIX_REGISTRU.length).split(':')[1])   // cheia = ctc_incarcare:<carte>:<poziție>:<cheie aleatoare>
    if (!intrareValida(v, carteId, poz)) { ramase++; continue }   // formă străină: nu ștergem nimic pe baza ei (rămâne vizibilă)
    if (inZbor.has(cheie)) { ramase++; continue }                 // cererea ei e încă pe drum în acest tab
    if (v.faza === 'orfan') {                                      // propria cerere s-a încheiat cert fără rând: calea nu poate fi atașată
      if (await scoate(sb, v.cale)) registru.sterge(cheie); else ramase++
      continue
    }
    if (v.faza === 'curatenie') {                                  // rândul confirmat; fișierul vechi (nereferit) a rămas de scos
      if (await scoate(sb, v.vechi)) registru.sterge(cheie); else ramase++
      continue
    }
    if (!reluare && v.faza === 'upload' && v.tab === TAB_ID && sha && v.sha === sha && v.docId === Number(docId)
      && asteptat !== undefined && Object.prototype.hasOwnProperty.call(v, 'asteptat') && v.asteptat === asteptat) { reluare = { cheie, cale: v.cale, valoare: v }; continue }
    let res
    try { res = await sb.from('ctc_documente_carte').select('id, fisier_path').eq('id', v.docId).eq('carte_id', carteId) } catch (e) { res = { error: e } }
    if (res?.error || !Array.isArray(res?.data) || res.data.length !== 1) { ramase++; continue }   // necitit / nevăzut (drepturi) ≠ șters: fără dovadă
    const pe = res.data[0].fisier_path ?? null
    if (pe === v.cale) {
      // atașat: rândul are calea nouă → fișierul vechi propriu nu mai e referit
      if (!v.vechi || v.vechi === v.cale || await scoate(sb, v.vechi)) registru.sterge(cheie)
      else { try { registru.scrie(cheie, { ...v, faza: 'curatenie' }) } catch (_) { /* rămâne în faza ei; data viitoare se reface */ } ramase++ }
      continue
    }
    if (v.vechi && pe !== v.vechi) {
      // dovada: rândul are alt fișier decât cel cerut de CAS (cale proprie unică, nu se mai scrie înapoi) → nicio scriere întârziată nu mai atașează calea
      if (await scoate(sb, v.cale)) registru.sterge(cheie); else ramase++
      continue
    }
    if (acum - v.la > EXPIRARE_INTRARE_MS) { registru.sterge(cheie); continue }   // fără dovadă: obiectul rămâne, intrarea se uită
    ramase++
  }
  return { reluare, ramase }
}

/**
 * Pune fișierul (deja PDF, deja lipit dacă erau mai multe) pe poziție.
 * Ordinea (L02 / L05): 0) reconcilierea registrului pe poziție + intrarea nouă ÎNAINTE de primul apel; 1) Storage pe cale unică (cu o reîncercare);
 * 2) fereastra încă validă (L24), apoi rândul poziției cu CAS pe starea citită de ecran (status + bucket + fișier + denumire + tronson);
 * 3) DOAR după rândul confirmat se scoate fișierul vechi propriu (cel încărcat aici înainte; un document din arhiva comenzilor nu se atinge).
 * @returns {Promise<{ row, avertisment?: string, reincercat: boolean }>} — aruncă Error cu `refuz` / `conflict` / `necunoscut` / `abandonat`
 */
export async function incarcaPePozitie(sb, opt) {
  // Încărcările din ACELAȘI tab pe aceeași poziție merg pe rând (L01 / L04): reconcilierea, alegerea căii (reluare) și scrierile unei încărcări se termină
  // înainte ca următoarea să înceapă, deci două încărcări nu pot alege aceeași cale de reluare (a doua, la conflict, ar scoate fișierul atașat de prima).
  // Între taburi nu e nevoie: reluarea e doar a tabului care a scris intrarea.
  const k = `${opt?.carteId}:${opt?.doc?.id}`
  const anterior = cozi.get(k) || Promise.resolve()
  let elibereaza
  const randulMeu = new Promise(r => { elibereaza = r })
  const coada = anterior.then(() => randulMeu)
  cozi.set(k, coada)
  try {
    await anterior
    return await incarcaPePozitieInSerie(sb, opt)
  } finally {
    elibereaza()
    if (cozi.get(k) === coada) cozi.delete(k)
  }
}
async function incarcaPePozitieInSerie(sb, { carteId, doc, fisier, nrPagini, profileId, registru, unic = cheieUnica(), acum = new Date(), asteapta, esteValid = () => true }) {
  if (!doc?.id) throw new Error('Poziția nu mai există: reîncarcă cartea.')
  if (doc.status === 'na') throw new Error('Poziția e marcată „N/A”: reactiveaz-o întâi.')
  if (!estePdf(fisier)) throw new Error('Doar PDF sau imagine (se convertește automat).')
  if (!(fisier.size > 0)) throw new Error('Fișierul e gol.')
  if (fisier.size > MAX_BYTES) throw new Error(`Fișierul are ${fmtMb(fisier.size)} MB; limita e 50 MB. Împarte-l în două poziții.`)
  if (!registru) throw new Error('Încărcarea cere registrul local al încărcărilor.')
  const abandon = (text) => { const e = new Error(text); e.abandonat = true; return e }
  // 0) încărcările anterioare cu rezultat necunoscut pe această poziție: reconciliate întâi; același fișier = continuat pe aceeași cale
  let rec
  const sha = await amprentaSha256(fisier)
  const asteptat = doc.fisier_path ?? null   // contextul CAS al căii: fișierul pe care UPDATE-ul îl cere pe rând
  try { rec = await reconciliazaRegistru(sb, { carteId, docId: doc.id, registru, sha, asteptat, acum: acum.getTime() }) } catch (e) {
    throw new Error('Nu pot citi evidența încărcărilor din acest browser (' + mesaj(e) + '): nu am încărcat nimic.')
  }
  const cheie = rec.reluare ? rec.reluare.cheie : registru.cheie(carteId, doc.id, unic)
  const cale = rec.reluare ? rec.reluare.cale : caleIncarcare(carteId, doc.id, fisier.name, acum.getTime(), unic)
  // reluare = intrarea veche NESCHIMBATĂ (cale, context CAS, fișier vechi, momentul); altfel o intrare nouă, cu contextul fixat acum
  const intrare = rec.reluare ? { ...rec.reluare.valoare, faza: 'upload', tab: TAB_ID }
    : { cale, docId: doc.id, nume: fisier.name, marime: fisier.size, sha, asteptat, vechi: esteProprie(doc) ? doc.fisier_path : null, faza: 'upload', la: acum.getTime(), tab: TAB_ID }
  if (!esteValid()) throw abandon('Încărcarea a fost oprită (fereastra s-a închis): nu s-a scris nimic.')
  try { registru.scrie(cheie, intrare) } catch (e) { throw new Error('Nu pot ține evidența încărcării în acest browser (' + mesaj(e) + '): nu am încărcat nimic.') }
  inZbor.add(cheie)
  try {
    // 1) Storage
    let reincercat
    try { ({ reincercat } = await urcaFisier(sb, cale, fisier, { asteapta, caleCunoscuta: !!rec.reluare })) } catch (e) {
      if (!e.dupaNecunoscut && !rec.reluare) registru.sterge(cheie)   // refuz cert din prima: nimic pe server, intrarea iese
      throw e
    }
    // propria cerere s-a încheiat CERT fără rând (abandon înainte de trimitere / refuz 4xx / conflict 0 rânduri): calea nu mai poate fi atașată → se scoate;
    // nescoasă = intrarea trece în faza 'orfan' (scoasă la următoarea reconciliere)
    const scoateNou = async () => {
      if (await scoate(sb, cale)) { registru.sterge(cheie); return }
      try { registru.scrie(cheie, { ...intrare, faza: 'orfan' }) } catch (_) { /* rămâne faza anterioară */ }
    }
    // 2) fereastra s-a închis / ecranul s-a părăsit cât se urca fișierul → nu se mai atinge poziția
    if (!esteValid()) { await scoateNou(); throw abandon('Încărcarea a fost oprită (fereastra s-a închis): poziția nu s-a schimbat.') }
    try { registru.scrie(cheie, { ...intrare, faza: 'rand' }) } catch (e) {
      await scoateNou()
      throw new Error('Nu pot ține evidența încărcării în acest browser (' + mesaj(e) + '): poziția nu s-a schimbat.')
    }
    let q = sb.from('ctc_documente_carte').update({
      sursa: 'upload', fisier_bucket: BUCKET_CTC, fisier_path: cale, fisier_nume: fisier.name, fisier_size_bytes: fisier.size,
      cfd_id: null, nr_pagini: Number.isInteger(nrPagini) && nrPagini > 0 ? nrPagini : null,   // nedetectat = gol (se completează manual), nu numărul fișierului vechi
      status: 'incarcat', verificat_de: null, verificat_la: null, uploadat_de: profileId || null, uploadat_la: acum.toISOString(),
    // CAS pe TOT ce a decis încărcarea (L01 / L03): starea poziției + fișierul de pe ea ȘI denumirea + tronsonul (ținta „adaug pe alt tronson” se alege după
    // ele): altă sesiune care a încărcat / scos / verificat / redenumit / mutat poziția între timp = 0 rânduri = conflict
    }).eq('id', doc.id).eq('carte_id', carteId).eq('status', doc.status).eq('fisier_bucket', doc.fisier_bucket || BUCKET_CTC)
      .eq('denumire_document', doc.denumire_document)
    q = doc.tronson == null ? q.is('tronson', null) : q.eq('tronson', doc.tronson)
    q = intrare.asteptat ? q.eq('fisier_path', intrare.asteptat) : q.is('fisier_path', null)   // = contextul fixat în intrare (= doc.fisier_path)
    let res
    try { res = await q.select() } catch (e) { res = { data: null, error: { message: mesaj(e) }, status: 0 } }
    if (res.error) {
      if (esecCert(res.status)) {
        await scoateNou()
        const e = new Error(faraDrept(res.error, res.status) ? MESAJ_FARA_DREPT : 'Salvarea poziției a fost refuzată: ' + mesaj(res.error))
        e.refuz = true
        throw e
      }
      // rețea / 5xx după încărcare: serverul poate să fi scris poziția → nu se șterge nimic; intrarea rămâne (faza 'rand') pentru reconciliere
      const e = new Error(`Fișierul s-a încărcat, dar nu știu dacă poziția s-a salvat (${esteRetea(res.error) ? 'conexiunea s-a întrerupt' : mesaj(res.error)}). Recitesc cartea: verifică poziția înainte să încarci din nou.`)
      e.necunoscut = true
      throw e
    }
    const rows = Array.isArray(res.data) ? res.data : []
    if (rows.length !== 1) {
      await scoateNou()
      const e = new Error('Poziția s-a schimbat între timp (alt utilizator / altă fereastră): nu s-a scris nimic. Recitesc cartea; încearcă din nou.')
      e.conflict = true
      throw e
    }
    // 3) rândul e confirmat: fișierul vechi propriu se scoate; nescos = avertisment (fișierul nou e oricum pe poziție)
    let avertisment
    if (intrare.vechi && intrare.vechi !== cale && !(await scoate(sb, intrare.vechi))) {
      // evidența rămâne (faza 'curatenie'): fișierul vechi, nereferit, se scoate la următoarea reconciliere (deschiderea cărții / altă încărcare)
      avertisment = 'Fișierul nou e pe poziție; cel vechi n-a putut fi șters acum din arhivă (se reîncearcă la următoarea deschidere a cărții).'
      try { registru.scrie(cheie, { ...intrare, faza: 'curatenie' }) } catch (_) { /* rămâne faza 'rand': reconcilierea vede rândul atașat și reface curățenia */ }
    } else { try { registru.sterge(cheie) } catch (_) { /* intrarea rămasă se reconciliază: rândul are deja calea */ } }
    return { row: rows[0], avertisment, reincercat }
  } finally { inZbor.delete(cheie) }
}

// ─── Același document pe alt tronson / altă probă (varianta B) ───

// Unitățile cărții pe care se poate pune poziția soră: toate tronsoanele / probele cărții, în afara celei a poziției (aceeași unitate = „⧉ Duplică”).
export function unitatiSora(carte, doc) {
  return (carte?.tronsoane || []).filter(t => typeof t === 'string' && t && t !== (doc?.tronson ?? null))
}

// Unde merge documentul pe unitatea aleasă: poziția cu ACEEAȘI denumire de pe acea unitate, dacă e goală (fără fișier, nu N/A) → se încarcă pe ea, fără
// poziție nouă; altfel o poziție soră nouă, imediat după cea cu aceeași denumire de pe unitate (sau după poziția de pornire), ca în borderou să stea alăturate.
// → { tip: 'existenta', doc } | { tip: 'noua', ordine }
export function tintaAdaugare(docs, doc, unitate) {
  const pe = (docs || []).filter(x => x.id !== doc.id && (x.tronson ?? null) === unitate && x.denumire_document === doc.denumire_document)
    .sort((a, b) => (a.ordine - b.ordine) || (a.id - b.id))
  const goala = pe.find(x => !x.fisier_path && x.status === 'lipsa')
  if (goala) return { tip: 'existenta', doc: goala }
  const repere = pe.length ? pe[pe.length - 1] : doc
  return { tip: 'noua', ordine: (Number(repere.ordine) || 0) + 1 }
}

/**
 * Creează poziția soră (aceeași categorie / denumire / „obligatoriu”, fără legătura cu template-ul → nu se ciocnește cu indexul unic al pozițiilor din
 * template) pe unitatea aleasă. Rezultat necunoscut (rețea / 5xx) → `necunoscut` (ecranul recitește), refuz 4xx → `refuz`.
 */
export async function creeazaPozitieSora(sb, { carteId, carte, doc, unitate, ordine }) {
  if (!unitatiSora(carte, doc).includes(unitate)) throw new Error('Alege un tronson / o probă a cărții (altul decât al poziției).')
  let res
  try {
    res = await sb.from('ctc_documente_carte').insert({
      carte_id: carteId, categorie: doc.categorie, denumire_document: doc.denumire_document, tronson: unitate,
      obligatoriu: !!doc.obligatoriu, ordine, status: 'lipsa',
    }).select()
  } catch (e) { res = { data: null, error: { message: mesaj(e) }, status: 0 } }
  if (res.error) {
    const e = new Error(esecCert(res.status)
      ? (faraDrept(res.error, res.status) ? MESAJ_FARA_DREPT : 'Poziția nouă a fost refuzată: ' + mesaj(res.error))
      : `Nu știu dacă poziția nouă s-a creat (${esteRetea(res.error) ? 'conexiunea s-a întrerupt' : mesaj(res.error)}). Recitesc cartea; fișierul nu s-a încărcat.`)
    if (esecCert(res.status)) e.refuz = true; else e.necunoscut = true
    throw e
  }
  const rows = Array.isArray(res.data) ? res.data : []
  if (rows.length !== 1) { const e = new Error('Poziția nouă nu s-a putut confirma: recitesc cartea.'); e.necunoscut = true; throw e }
  return rows[0]
}

/**
 * Încărcarea unui document din ecranul cărții: pe poziția însăși („inlocuieste”) sau pe poziția soră de pe alt tronson / altă probă („adauga”: cea goală
 * cu aceeași denumire, altfel una nouă). Fișierul vine deja pregătit (PDF, lipit dacă erau mai multe) → o lipire eșuată nu lasă poziții goale.
 * `esteValid()` (fereastra / ecranul încă deschise, L24) se verifică înaintea FIECĂREI scrieri: înaintea poziției noi, după ea (înaintea încărcării) și după
 * încărcare (înaintea rândului, în incarcaPePozitie). `onPozitieNoua(row)` = ecranul o pune în listă (rămâne vizibilă și dacă încărcarea pică).
 * @returns {Promise<{ row, avertisment?, reincercat, tinta }>}
 */
export async function incarcaDocument(sb, { carte, docs, doc, fisier, nrPagini, mod, unitate, profileId, registru, esteValid = () => true, onEtapa, onPozitieNoua }) {
  const abandon = (text) => { const e = new Error(text); e.abandonat = true; return e }
  let tinta = doc, noua = null
  if (mod === 'adauga') {
    const t = tintaAdaugare(docs, doc, unitate)
    if (t.tip === 'existenta') tinta = t.doc
    else {
      if (!esteValid()) throw abandon('Încărcarea a fost oprită (fereastra s-a închis): nu s-a scris nimic.')
      onEtapa && onEtapa('Se creează poziția pe ' + etichetaTronson(unitate) + '…')
      noua = await creeazaPozitieSora(sb, { carteId: carte.id, carte, doc, unitate, ordine: t.ordine })
      onPozitieNoua && onPozitieNoua(noua)
      tinta = noua
    }
  } else if (mod !== 'inlocuieste') throw new Error('Alege ce faci cu fișierul: înlocuiești sau adaugi pe alt tronson / altă probă.')
  try {
    if (!esteValid()) throw abandon('Încărcarea a fost oprită (fereastra s-a închis): fișierul nu s-a încărcat.')
    onEtapa && onEtapa('Se încarcă fișierul…')
    const r = await incarcaPePozitie(sb, { carteId: carte.id, doc: tinta, fisier, nrPagini, profileId, registru, esteValid })
    return { ...r, tinta }
  } catch (e) {
    if (noua) e.message = `Poziția „${noua.denumire_document}” s-a creat pe ${etichetaTronson(unitate)} (goală), dar documentul nu s-a încărcat pe ea: ${e.message}`
    throw e
  }
}

// ─── Mai multe fișiere pentru același document (lista din fereastra de încărcare) ───

/** Verifică fișierele alese (tip, număr, mărime) → mesaj de eroare sau null. */
export function verificaSelectie(fisiere) {
  const l = fisiere || []
  if (!l.length) return 'Alege cel puțin un fișier.'
  const rele = l.filter(f => !estePdf(f) && !esteImagine(f))
  if (rele.length) {
    return `Doar PDF sau imagini: ${rele.map(f => `„${f.name}”`).join(', ')} nu se pot încărca.`
      + (rele.some(esteExcel) ? ' Excel-ul manometrului se încarcă singur, cu „⬆ Încarcă” pe poziția de diagramă (din el se generează diagrama PDF).' : '')
  }
  const goale = l.filter(f => !(f.size > 0))
  if (goale.length) return `Fișiere goale: ${goale.map(f => `„${f.name}”`).join(', ')}.`
  if (l.length > MAX_FISIERE_LIPITE) return `Ai ales ${l.length} fișiere; se pot lipi cel mult ${MAX_FISIERE_LIPITE} într-un document.`
  if (l.length === 1) return l[0].size > MAX_BYTES && !esteImagine(l[0]) ? `Fișierul are ${fmtMb(l[0].size)} MB; limita e 50 MB. Împarte-l în două poziții.` : null
  const total = l.reduce((s, f) => s + f.size, 0)
  if (total > MAX_BYTES_INTRARE) return `Fișierele alese au împreună ${fmtMb(total)} MB; se pot lipi cel mult ${MAX_BYTES_INTRARE / 1048576} MB odată.`
  return null
}

/** Mută fișierul `i` cu o poziție (dir = -1 sus / +1 jos) în listă; în afara listei = lista neschimbată (copie). */
export function mutaInLista(lista, i, dir) {
  const l = [...(lista || [])], j = i + dir
  if (!Number.isInteger(i) || i < 0 || i >= l.length || j < 0 || j >= l.length) return l
  ;[l[i], l[j]] = [l[j], l[i]]
  return l
}
export const scoateDinLista = (lista, i) => (lista || []).filter((_, k) => k !== i)

// Numele documentului lipit (afișat pe poziție și folosit la descărcare): primul fișier + câte s-au lipit după el.
export function numeDocumentLipit(fisiere) {
  const l = fisiere || []
  const baza = String(l[0]?.name || 'document').replace(/\.[A-Za-z0-9]{1,5}$/, '')
  return l.length > 1 ? `${baza} (+${l.length - 1} ${l.length === 2 ? 'fișier' : 'fișiere'}).pdf` : `${baza}.pdf`
}

// Fereastra de încărcare apare când omul are de ales ceva: mai multe fișiere (ordinea) SAU poziția are deja fișier (înlocuiești / adaugi pe alt tronson)
// SAU e Excel-ul manometrului (previzualizarea și avertismentele se văd ÎNAINTE de generarea diagramei). Un singur PDF / o imagine pe o poziție goală =
// încărcare directă, ca până acum.
export const ceriAlegere = (doc, fisiere) => (fisiere || []).length > 1 || !!doc?.fisier_path || (fisiere || []).some(esteExcel)
