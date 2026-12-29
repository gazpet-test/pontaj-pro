// ════════════════════════════════════════════════════════════════════════════
// Chat Web Gazpet: documentele de la agrafă (PDF, Word, Excel etc.), logica fără React și fără cereri.
// Regulile sunt ACELEAȘI cu ale bazei de date (migrarea 20270314a: fn_chatdoc_nume_curat, fn_chatdoc_mime, limita de 25 MB);
// tabelul comun de cazuri (chatDocumente.cazuri.js) le verifică pe amândouă (L19). Serverul verifică din nou tot: aici doar
// spunem omului ÎNAINTE de încărcare că fișierul e prea mare sau de un tip nepermis.
// ════════════════════════════════════════════════════════════════════════════

export const BUCKET_DOCUMENTE = 'chat-documente'
export const MARIME_MAXIMA_DOCUMENT = 25 * 1024 * 1024     // 26214400, ca bucketul și CHECK-ul tabelului
export const LUNGIME_MAXIMA_NUME = 200
// mesajul unui document = „📎 nume” (așa apare în lista de conversații, în notificări și la clienții vechi)
export const PREFIX_DOCUMENT = String.fromCodePoint(0x1F4CE) + ' '

// lista POZITIVĂ: extensie -> tipul cu care se încarcă (același ca fn_chatdoc_mime). Orice altceva = nepermis.
export const TIPURI_DOCUMENT = Object.freeze({
  pdf: 'application/pdf',
  doc: 'application/msword',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xls: 'application/vnd.ms-excel',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  ppt: 'application/vnd.ms-powerpoint',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  odt: 'application/vnd.oasis.opendocument.text',
  ods: 'application/vnd.oasis.opendocument.spreadsheet',
  csv: 'text/csv',
  txt: 'text/plain',
  dwg: 'application/acad',
  dxf: 'application/dxf',
  zip: 'application/zip',
})
/** tipul canonic al extensiei (exact, cu litere mici), sau null dacă nu e permisă */
export const mimeDocument = ext => (typeof ext === 'string' && Object.prototype.hasOwnProperty.call(TIPURI_DOCUMENT, ext) ? TIPURI_DOCUMENT[ext] : null)

// accept-ul selectorului: extensiile + tipurile de DOCUMENT (fără image/*), ca Android să deschidă Fișiere / Drive, nu Google Foto,
// iar iPhone-ul aplicația Fișiere. Tipurile alternative pe care le dau unele telefoane pentru aceleași fișiere sunt incluse.
export const ACCEPT_DOCUMENTE = [
  ...Object.keys(TIPURI_DOCUMENT).map(e => '.' + e),
  ...new Set(Object.values(TIPURI_DOCUMENT)),
  'application/x-zip-compressed',
].join(',')

// caracterele scoase din nume (aceleași coduri ca în fn_chatdoc_nume_curat): control 0-31 și 127-159, cratima moale, semnul arab de
// direcție, caracterele fără lățime / de direcție (bidi) și BOM-ul
const SCOASE = (() => {
  const s = new Set([0, 173, 1564, 65279])
  const interval = (a, b) => { for (let c = a; c <= b; c++) s.add(c) }
  interval(1, 31); interval(127, 159); interval(8203, 8207); interval(8234, 8238); interval(8288, 8297)
  return s
})()
const INLOCUITE = new Set(['<', '>', ':', '"', '|', '?', '*'])

/** numele curățat: fără cale, fără caractere de control / bidi, fără < > : " | ? *, spații comasate (paritate cu SQL) */
export function numeCurat(nume) {
  let s = ''
  for (const ch of String(nume ?? '')) {
    const c = ch.codePointAt(0)
    if (SCOASE.has(c)) continue
    s += c === 92 ? '/' : ch
  }
  s = s.slice(s.lastIndexOf('/') + 1)
  s = [...s].map(ch => (INLOCUITE.has(ch) ? '_' : ch)).join('')
  return s.replace(/ +/g, ' ').replace(/^[ .]+|[ ]+$/g, '')
}
const lungime = s => [...s].length          // în caractere (ca length() din Postgres), nu în unități UTF-16

/** extensia (litere mici) din numele curățat: ce e după ultimul punct; '' dacă nu are */
export function extensieDin(nume) {
  const i = nume.lastIndexOf('.')
  return i < 0 ? '' : nume.slice(i + 1).toLowerCase()
}

/** numele scurtat la 200 de caractere păstrând extensia (tăierea nu rupe diacriticele / emoji) */
export function scurteazaNume(nume, max = LUNGIME_MAXIMA_NUME) {
  if (lungime(nume) <= max) return nume
  const ext = extensieDin(nume)
  const coada = ext ? [...nume].slice(-(ext.length + 1)).join('') : ''
  const baza = [...nume].slice(0, max - lungime(coada)).join('')
  return numeCurat(baza.replace(/[ ]+$/, '') + coada)
}

export function formatMarime(octeti) {
  const n = Number(octeti)
  if (!Number.isFinite(n) || n < 0) return ''
  if (n < 1024) return `${n} B`
  if (n < 1024 * 1024) return `${Math.max(1, Math.round(n / 1024))} KB`
  return `${(n / (1024 * 1024)).toFixed(1).replace('.', ',')} MB`
}

/**
 * Verificarea ÎNAINTE de încărcare (nimic nu pleacă dacă pică): tipul din lista pozitivă, mărimea 1 B..25 MB, numele curățat.
 * Tipul se ia din EXTENSIE (ce raportează browserul pentru .dwg / .csv diferă între telefoane); se încarcă cu tipul canonic.
 */
export function verificaDocument(fisier) {
  if (!fisier) return { ok: false, motiv: 'Niciun fișier ales.' }
  const curat = numeCurat(fisier.name)
  const ext = extensieDin(curat)
  const mime = mimeDocument(ext)
  if (!curat || !ext || !mime) {
    return { ok: false, motiv: `Tip de fișier nepermis${ext ? ` (.${ext})` : ''}. Se pot trimite: ${Object.keys(TIPURI_DOCUMENT).join(', ')}.` }
  }
  const marime = Number(fisier.size)
  if (!(marime > 0)) return { ok: false, motiv: 'Fișierul e gol.' }
  if (marime > MARIME_MAXIMA_DOCUMENT) return { ok: false, motiv: `Fișierul e prea mare (${formatMarime(marime)}); se pot trimite cel mult 25 MB.` }
  const nume = scurteazaNume(curat)
  if (!nume || extensieDin(nume) !== ext) return { ok: false, motiv: 'Numele fișierului nu se poate folosi; redenumește-l și încearcă din nou.' }
  return { ok: true, nume, extensie: ext, mime, marime }
}

// ─── conținutul (doar o plasă pentru greșeli de bună-credință; serverul nu vede conținutul, iar un client modificat o poate ocoli) ───
const OCTETI = s => [...s].map(c => c.charCodeAt(0))
const UTF16 = s => [...s].flatMap(c => [c.charCodeAt(0), 0])
const SEMNATURI = {
  pdf: [OCTETI('%PDF-')],
  zip: [[0x50, 0x4B, 0x03, 0x04], [0x50, 0x4B, 0x05, 0x06]],          // arhivă ZIP (și cea goală)
  ole: [[0xD0, 0xCF, 0x11, 0xE0, 0xA1, 0xB1, 0x1A, 0xE1]],          // Office vechi (doc / xls / ppt)
  dwg: [OCTETI('AC10')],
}
const FAMILIE = { pdf: 'pdf', docx: 'zip', xlsx: 'zip', pptx: 'zip', odt: 'zip', ods: 'zip', zip: 'zip', doc: 'ole', xls: 'ole', ppt: 'ole', dwg: 'dwg' }
const MACRO_OOXML = OCTETI('vbaProject.bin')          // numele părții cu macro-uri dintr-un docx / xlsx / pptx (lista de fișiere a arhivei)
const MACRO_OLE = UTF16('_VBA_PROJECT')               // fluxul proiectului VBA dintr-un doc / xls / ppt vechi
function incepeCu(b, sig) { if (b.length < sig.length) return false; for (let i = 0; i < sig.length; i++) if (b[i] !== sig[i]) return false; return true }
export function contine(b, sig) {
  const n = sig.length, p = sig[0]
  for (let i = b.indexOf(p); i >= 0 && i <= b.length - n; i = b.indexOf(p, i + 1)) {
    let k = 1
    while (k < n && b[i + k] === sig[k]) k++
    if (k === n) return true
  }
  return false
}
/**
 * Verificarea conținutului ÎNAINTE de încărcare: începutul fișierului se potrivește cu extensia (un .pdf e PDF, un .docx e arhivă Office),
 * iar documentele Office nu au macro-uri. Fișierele text (txt, csv, dxf) nu au semnătură. Fără citire posibilă = nu oprește (serverul decide).
 */
export async function verificaContinut(fisier, ext) {
  const fam = FAMILIE[ext]
  if (!fam || typeof fisier?.arrayBuffer !== 'function') return { ok: true }
  let b
  try { b = new Uint8Array(await fisier.arrayBuffer()) } catch { return { ok: true } }
  if (!SEMNATURI[fam].some(s => incepeCu(b, s))) return { ok: false, motiv: `Fișierul nu pare a fi un .${ext} adevărat (conținutul nu se potrivește cu extensia).` }
  if ((ext === 'odt' || ext === 'ods') && contine(b, OCTETI('Basic/'))) return { ok: false, motiv: 'Documentul conține macro-uri; salvează-l fără macro-uri și trimite-l din nou.' }
  if (fam === 'zip' && ext !== 'zip' && contine(b, MACRO_OOXML)) return { ok: false, motiv: 'Documentul conține macro-uri; salvează-l fără macro-uri și trimite-l din nou.' }
  if (fam === 'ole' && contine(b, MACRO_OLE)) return { ok: false, motiv: 'Documentul conține macro-uri; salvează-l fără macro-uri (ex. ca .docx / .xlsx) și trimite-l din nou.' }
  return { ok: true }
}

/** fișierul tras / ales e un document (nu o poză): pozele merg pe calea pozelor */
export const ePoza = f => String(f?.type || '').startsWith('image/')

// tipurile primite de bucket-ul pozelor (migrarea 20270312a); extensia contează doar când telefonul nu dă tipul fișierului
const MIME_POZE = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', gif: 'image/gif', heic: 'image/heic', heif: 'image/heif', avif: 'image/avif' }
/**
 * Imaginea aleasă prin „Document” (cerere Răzvan 25.12.2026): se trimite ca poză, nu se refuză. Întoarce fișierul gata de trimis ca poză
 * (cu tipul completat din extensie, dacă lipsea) sau null = nu e o imagine primită la poze (ex. svg: rămâne pe regulile documentelor).
 */
export function imagineCaPoza(f) {
  if (!f) return null
  const tip = String(f.type || '').toLowerCase()
  if (Object.values(MIME_POZE).includes(tip)) return f
  if (tip && tip !== 'application/octet-stream') return null
  const mime = MIME_POZE[(/\.([a-z0-9]+)$/i.exec(String(f.name || ''))?.[1] || '').toLowerCase()]
  return mime ? new File([f], f.name, { type: mime, lastModified: f.lastModified }) : null
}

/** conținutul mesajului unui document */
export const continutDocument = nume => PREFIX_DOCUMENT + nume
/** mesajul poate fi al unui document (conținutul începe cu „📎 ”, fără poză); confirmarea vine din chat_documente */
export const poateFiDocument = m => !!m && !m.imagine_path && typeof m.content === 'string' && m.content.startsWith(PREFIX_DOCUMENT)

// iconița după tip
const ICONITE = { pdf: '📕', doc: '📘', docx: '📘', odt: '📘', txt: '📄', xls: '📗', xlsx: '📗', ods: '📗', csv: '📗', ppt: '📙', pptx: '📙', dwg: '📐', dxf: '📐', zip: '🗜️' }
export const iconitaDocument = ext => ICONITE[ext] || '📄'

/** tabelul / funcția documentelor lipsește (migrarea 20270314a neaplicată): PostgREST PGRST205 / PGRST202, Postgres 42P01 / 42883 */
export function eLipsaDocumente(error) {
  if (!error) return false
  const t = `${error.message || ''} ${error.details || ''} ${error.hint || ''}`
  if (error.code === 'PGRST205' || error.code === '42P01') return t.includes('chat_documente')
  // (fn_chatdoc_trimite_vocal lipsă = doar mesajele vocale indisponibile, nu documentele: eLipsaVocal)
  if (error.code === 'PGRST202' || error.code === '42883') return /fn_chatdoc_trimite(?!_vocal)/.test(t)
  return false
}
/** funcția mesajelor vocale lipsește (migrarea 20270327a neaplicată) */
export function eLipsaVocal(error) {
  if (!error) return false
  const t = `${error.message || ''} ${error.details || ''} ${error.hint || ''}`
  return (error.code === 'PGRST202' || error.code === '42883') && t.includes('fn_chatdoc_trimite_vocal')
}

// mesajele serverului (fn_chatdoc_trimite) pe înțelesul omului
const MESAJE_SERVER = {
  CHAT_ACCES_REFUZAT: 'Nu (mai) ești membru al acestei conversații.',
  CHAT_DOC_INVALID: 'Documentul nu s-a putut trimite (date incomplete).',
  CHAT_DOC_CALE_INVALIDA: 'Documentul nu s-a putut trimite (cale greșită).',
  CHAT_DOC_TIP_NEPERMIS: 'Tip de fișier nepermis.',
  CHAT_DOC_NUME_INVALID: 'Numele fișierului nu se poate folosi; redenumește-l.',
  CHAT_DOC_NEINCARCAT: 'Fișierul nu a ajuns pe server; reîncearcă.',
  CHAT_DOC_MARIME_NECUNOSCUTA: 'Serverul nu a putut citi mărimea fișierului; reîncearcă.',
  CHAT_DOC_PREA_MARE: 'Fișierul e prea mare (max. 25 MB).',
  CHAT_DOC_DEJA_TRIMIS: 'Fișierul a fost deja trimis.',
  CHAT_CHEIE_REFOLOSITA: 'Documentul nu s-a putut trimite (cheie folosită deja).',
  // etapa 3 (20270327a)
  CHAT_DIRECT_CONT_INACTIV: 'Colegul nu mai are cont activ; conversația rămâne de citit.',
  CHAT_DOC_DURATA_INVALIDA: 'Mesajul vocal nu s-a putut trimite (durată greșită).',
}
// refuzurile ridicate de fn_chatdoc_trimite DUPĂ lacătul pe cale (mesajul exact + codul SQL exact). Doar ele sunt concludente după un
// rezultat necunoscut: funcția a rulat, a așteptat orice încercare anterioară ajunsă la server și a căutat cheia (o încercare care a
// comis ar fi dat același mesaj, nu refuz). Refuzurile de dinaintea funcției (PGRST202 schema veche, drept lipsă, 401) și cele de
// dinaintea lacătului (CHAT_DOC_INVALID, CHAT_DOC_CALE_INVALIDA) NU dovedesc nimic despre încercările anterioare.
// CHAT_ACCES_REFUZAT apare și înaintea lacătului, dar doar pentru auth.uid() NULL sub rolul authenticated (dreptul de execuție e doar al
// lui), adică un token fără utilizator, pe care clientul nu îl are.
const REFUZ_DUPA_LACAT = {
  CHAT_CHEIE_REFOLOSITA: '23505', CHAT_ACCES_REFUZAT: '42501', CHAT_DOC_TIP_NEPERMIS: 'PT400', CHAT_DOC_NUME_INVALID: 'PT400',
  CHAT_DOC_NEINCARCAT: 'PT409', CHAT_DOC_MARIME_NECUNOSCUTA: 'PT400', CHAT_DOC_PREA_MARE: 'PT400', CHAT_DOC_DEJA_TRIMIS: '23505',
  // 20270327a: trigger-ul BEFORE INSERT pe chat_messages, chemat de INSERT-ul funcției (după lacăt și după căutarea cheii)
  CHAT_DIRECT_CONT_INACTIV: 'PT409',
}
export function refuzDupaLacat(error) {
  const m = String(error?.message ?? '').trim()
  return Object.prototype.hasOwnProperty.call(REFUZ_DUPA_LACAT, m) && error?.code === REFUZ_DUPA_LACAT[m]
}
export function textEroareDocument(error) {
  const m = String(error?.message || '')
  for (const k of Object.keys(MESAJE_SERVER)) if (m.includes(k)) return MESAJE_SERVER[k]
  if (eLipsaDocumente(error)) return 'Documentele nu sunt încă disponibile.'
  return String(error?.message || error?.error || 'eroare necunoscută').slice(0, 200)
}

/**
 * Răspunsul încărcării directe în Storage (XHR): status HTTP + corpul (JSON al Storage-ului).
 * 'ok' | 'exista' (încărcat de o încercare anterioară) | 'refuz' (4xx sigur) | 'sesiune' (401 / token) | 'necunoscut' (rețea, 5xx, 408, 429)
 */
export function clasificaIncarcare(status, corp) {
  const s = Number(status)
  if (s >= 200 && s < 300) return 'ok'
  let j = null
  try { j = typeof corp === 'string' && corp ? JSON.parse(corp) : (corp && typeof corp === 'object' ? corp : null) } catch { j = null }
  const sj = Number(j?.statusCode)
  const t = `${j?.message || ''} ${j?.error || ''}`
  if (s === 409 || sj === 409 || /already exists|duplicate/i.test(t)) return 'exista'
  if (!Number.isFinite(s) || s === 0 || s >= 500 || s === 408 || s === 429) return 'necunoscut'
  // token expirat / invalid: Storage răspunde 400 cu statusCode „403” și mesaj despre JWT (sau 401) → se reia după reîmprospătare
  if (s === 401 || sj === 401 || (/jwt/i.test(t) && /expired|invalid|malformed/i.test(t))) return 'sesiune'
  if (s >= 400) return 'refuz'
  return 'necunoscut'
}
/** textul refuzului de încărcare */
export function textRefuzIncarcare(status, corp) {
  let j = null
  try { j = typeof corp === 'string' && corp ? JSON.parse(corp) : null } catch { j = null }
  const t = `${j?.message || ''} ${j?.error || ''}`
  if (Number(status) === 413 || /too large|maximum allowed size|payload/i.test(t)) return 'Fișierul e prea mare (max. 25 MB).'
  if (/mime|content type|invalid_mime/i.test(t)) return 'Tip de fișier nepermis.'
  if (/bucket not found/i.test(t)) return 'Documentele nu sunt încă disponibile.'
  if (Number(status) === 403 || /row-level security|unauthorized|policy/i.test(t)) return 'Nu ai drept să trimiți documente în această conversație.'
  return (j?.message || `eroare ${status}`).slice(0, 200)
}
