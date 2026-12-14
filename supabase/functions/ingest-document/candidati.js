// Logică pură pentru ingest-document (fără Deno/Supabase) — testată cu vitest.

export const SLUG_DE_REPARTIZAT = '_de_repartizat'

// Candidații vin din scriptul Gmail ca listă de etichete (array sau text separat prin virgulă / „;”).
// Curățăm, deduplicăm (fără diferențe de majuscule), limităm la 20 × 80 de caractere.
export function parseCandidati(v) {
  const brut = Array.isArray(v) ? v : typeof v === 'string' ? v.split(/[,;]/) : []
  const vazut = new Set(), out = []
  for (const x of brut) {
    const s = String(x ?? '').replace(/^Automatizari\//i, '').trim().slice(0, 80)
    if (!s || vazut.has(s.toLowerCase())) continue
    vazut.add(s.toLowerCase()); out.push(s)
    if (out.length >= 20) break
  }
  return out
}

export const esteDeRepartizat = (slug) => String(slug || '').trim().toLowerCase() === SLUG_DE_REPARTIZAT

// Comparare în timp constant (secret gol/lipsă → false).
export function egalConstant(primit, secret) {
  if (typeof primit !== 'string' || typeof secret !== 'string' || !secret) return false
  const enc = new TextEncoder()
  const a = enc.encode(primit), b = enc.encode(secret)
  let diff = a.length ^ b.length
  for (let i = 0; i < b.length; i++) diff |= (a[i] ?? 0) ^ b[i]
  return diff === 0
}

// Cheie Storage sigură: fără diacritice, doar ASCII permis.
export const storageKeySafe = (name) =>
  String(name || '')
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/[^a-zA-Z0-9._-]+/g, '_')
    .replace(/_+/g, '_')
    .replace(/^[_.]+|[_.]+$/g, '')
    .slice(0, 160) || 'fisier'

// data_mail invalidă (sau lipsă) → acum, fără RangeError la toISOString (Copilot P1-3).
export function dataSigura(v) {
  const d = v ? new Date(v) : new Date()
  return isNaN(d.getTime()) ? new Date() : d
}

export function caleStorage({ prefix, dataMail, messageId, numeFisier }) {
  const d = dataMail instanceof Date && !isNaN(dataMail) ? dataMail : new Date()
  const yyyy = d.getFullYear(), mm = String(d.getMonth() + 1).padStart(2, '0')
  return `${prefix}/${yyyy}/${mm}/${String(messageId).slice(-8)}_${storageKeySafe(numeFisier)}`
}

/**
 * Eroarea Storage „obiectul există deja” la o încărcare fără suprascriere (upsert: false), în forma documentată de
 * Supabase pentru încărcarea standard: `statusCode: "409"` cu `error: "Duplicate"` (răspuns HTTP 400 sau 409) și mesajul
 * „The resource already exists”. Se cer AMBELE semne (codul și felul erorii): un alt 409 sau un alt mesaj cu „duplicate”
 * rămâne eroare de încărcare. O formă nerecunoscută dă `storage_upload` (500) — apelantul reîncearcă, nimic nu se pierde.
 */
export function eObiectExistent(err) {
  if (!err || typeof err !== 'object') return false
  const cod = String(err.statusCode ?? err.status ?? '')
  const fel = String(err.error ?? '')
  const mesaj = String(err.message ?? '')
  return cod === '409' && (fel === 'Duplicate' || /^The resource already exists$/i.test(mesaj.trim()))
}

export async function sha256Hex(bytes) {
  const d = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))
  return Array.from(d, (x) => x.toString(16).padStart(2, '0')).join('')
}

/**
 * Încarcă un obiect fără suprascriere. `bucket` = sb.storage.from(...). Întoarce { ok: true, hash } sau
 * { ok: false, eroare, status, detaliu }. Dacă obiectul există deja, se descarcă și se compară: doar conținutul identic
 * e acceptat (același document, reîncercat); conținut diferit = `continut_diferit` (409), fără nicio scriere.
 */
export async function incarcaFaraSuprascriere(bucket, cale, bytes, mime) {
  const hash = await sha256Hex(bytes)
  const { error: upErr } = await bucket.upload(cale, bytes, { contentType: mime, upsert: false })
  if (!upErr) return { ok: true, hash }
  if (!eObiectExistent(upErr)) return { ok: false, eroare: 'storage_upload', status: 500, detaliu: upErr.message }
  const { data: blob, error: dlErr } = await bucket.download(cale)
  if (dlErr || !blob) return { ok: false, eroare: 'storage_verificare', status: 500, detaliu: (dlErr && dlErr.message) || 'obiectul existent nu a putut fi citit' }
  const existent = new Uint8Array(await blob.arrayBuffer())
  if (existent.length !== bytes.length || (await sha256Hex(existent)) !== hash) {
    return { ok: false, eroare: 'continut_diferit', status: 409, detaliu: 'la aceasta cale exista deja alt continut; nimic scris' }
  }
  return { ok: true, hash }
}
