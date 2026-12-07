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
// ════════════════════════════════════════════════════════════════
import { MAX_BYTES, slugFisier } from './ctcUtil.js'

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
 * La reîncercare, „există deja” = prima încercare a ajuns: se confirmă pe mărime (info) — altfel rezultatul rămâne necunoscut (nu se scrie poziția).
 * @returns {Promise<{ reincercat: boolean }>}  — aruncă Error cu `fel` ('refuz' | 'necunoscut') și mesaj în română
 */
export async function urcaFisier(sb, cale, blob, { asteapta = asteaptaImplicit, pauzaMs = 1500 } = {}) {
  for (let incercare = 1; ; incercare++) {
    let r
    try { r = await sb.storage.from(BUCKET_CTC).upload(cale, blob, { contentType: 'application/pdf', upsert: false }) } catch (e) { r = { error: e } }
    if (!r?.error) return { reincercat: incercare > 1 }
    const fel = felEroareStorage(r.error)
    if (fel === 'duplicat' && incercare > 1) {
      // calea e a noastră (id poziție + timp + cheie aleatoare): obiectul existent e cel urcat de prima încercare — DOAR dacă are exact mărimea fișierului
      let info = null
      try { info = await sb.storage.from(BUCKET_CTC).info(cale) } catch (e) { info = { error: e } }
      const marime = Number(info?.data?.size ?? info?.data?.metadata?.size)
      if (!info?.error && Number.isFinite(marime) && marime === blob.size) return { reincercat: true }
      const e = new Error('Încărcarea a avut o întrerupere și nu pot confirma că fișierul a ajuns întreg. Încarcă din nou; pe poziție nu s-a schimbat nimic.')
      e.fel = 'necunoscut'; e.cale = cale
      throw e
    }
    if (fel === 'necunoscut' && incercare === 1) { await asteapta(pauzaMs); continue }
    const e = new Error(fel === 'duplicat' ? 'Serverul a refuzat încărcarea: există deja un fișier cu același nume. Încarcă din nou.' : mesajUpload(r.error, fel))
    e.fel = fel === 'duplicat' ? 'refuz' : fel; e.cale = cale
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

/**
 * Pune fișierul (deja PDF, deja lipit dacă erau mai multe) pe poziție.
 * Ordinea (L02 / L05): 1) Storage pe cale nouă unică (cu o reîncercare); 2) rândul poziției cu CAS pe starea citită de ecran (status + bucket + fișier);
 * 3) DOAR după rândul confirmat se scoate fișierul vechi propriu (cel încărcat aici înainte; un document din arhiva comenzilor nu se atinge).
 * @returns {Promise<{ row, avertisment?: string, reincercat: boolean }>} — aruncă Error cu `refuz` / `conflict` / `necunoscut`
 */
export async function incarcaPePozitie(sb, { carteId, doc, fisier, nrPagini, profileId, unic = cheieUnica(), acum = new Date(), asteapta }) {
  if (!doc?.id) throw new Error('Poziția nu mai există: reîncarcă cartea.')
  if (doc.status === 'na') throw new Error('Poziția e marcată „N/A”: reactiveaz-o întâi.')
  if (!estePdf(fisier)) throw new Error('Doar PDF sau imagine (se convertește automat).')
  if (!(fisier.size > 0)) throw new Error('Fișierul e gol.')
  if (fisier.size > MAX_BYTES) throw new Error(`Fișierul are ${fmtMb(fisier.size)} MB; limita e 50 MB. Împarte-l în două poziții.`)
  const cale = caleIncarcare(carteId, doc.id, fisier.name, acum.getTime(), unic)
  const { reincercat } = await urcaFisier(sb, cale, fisier, { asteapta })
  const scoateNou = () => sb.storage.from(BUCKET_CTC).remove([cale]).catch(() => {})
  let q = sb.from('ctc_documente_carte').update({
    sursa: 'upload', fisier_bucket: BUCKET_CTC, fisier_path: cale, fisier_nume: fisier.name, fisier_size_bytes: fisier.size,
    cfd_id: null, nr_pagini: Number.isInteger(nrPagini) && nrPagini > 0 ? nrPagini : null,   // nedetectat = gol (se completează manual), nu numărul fișierului vechi
    status: 'incarcat', verificat_de: null, verificat_la: null, uploadat_de: profileId || null, uploadat_la: acum.toISOString(),
  // CAS pe ce a văzut omul (L01): starea poziției + fișierul de pe ea; altă sesiune care a încărcat / scos / verificat între timp = 0 rânduri = conflict
  }).eq('id', doc.id).eq('carte_id', carteId).eq('status', doc.status).eq('fisier_bucket', doc.fisier_bucket || BUCKET_CTC)
  q = doc.fisier_path ? q.eq('fisier_path', doc.fisier_path) : q.is('fisier_path', null)
  let res
  try { res = await q.select() } catch (e) { res = { data: null, error: { message: mesaj(e) }, status: 0 } }
  if (res.error) {
    if (esecCert(res.status)) {
      await scoateNou()
      const e = new Error(faraDrept(res.error, res.status) ? MESAJ_FARA_DREPT : 'Salvarea poziției a fost refuzată: ' + mesaj(res.error))
      e.refuz = true
      throw e
    }
    // rețea / 5xx după încărcare: serverul poate să fi scris poziția → fișierul NOU rămâne (poate fi deja pe poziție), cel VECHI nu se atinge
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
  let avertisment
  if (esteProprie(doc) && doc.fisier_path !== cale) {
    let r
    try { r = await sb.storage.from(BUCKET_CTC).remove([doc.fisier_path]) } catch (err) { r = { error: err } }
    if (r?.error) avertisment = 'Fișierul nou e pe poziție, dar cel vechi n-a putut fi șters din arhivă.'
  }
  return { row: rows[0], avertisment, reincercat }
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

// ─── Mai multe fișiere pentru același document (lista din fereastra de încărcare) ───

/** Verifică fișierele alese (tip, număr, mărime) → mesaj de eroare sau null. */
export function verificaSelectie(fisiere) {
  const l = fisiere || []
  if (!l.length) return 'Alege cel puțin un fișier.'
  const rele = l.filter(f => !estePdf(f) && !esteImagine(f))
  if (rele.length) return `Doar PDF sau imagini: ${rele.map(f => `„${f.name}”`).join(', ')} nu se pot încărca.`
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

// Fereastra de încărcare apare când omul are de ales ceva: mai multe fișiere (ordinea) SAU poziția are deja fișier (înlocuiești / adaugi pe alt tronson).
// Un singur fișier pe o poziție goală = încărcare directă, ca până acum.
export const ceriAlegere = (doc, fisiere) => (fisiere || []).length > 1 || !!doc?.fisier_path
