// ═══════════════════════════════════════════════════════════════════════════
// pozeIncarcare.js — urcarea unei poze prin funcția edge „poze-upload” (migrarea 20270307c; decizia owner-ului 20.12.2026: URL semnat,
// fără drepturi Storage pentru contul teren). Folosită de ecranul Probe deschis din portal (contul teren) și de observația din portal.
// Contul ERP Probe rămâne pe calea de azi (urcare directă în probe-citiri).
// Pașii (aceeași cheie la reluare, L04 / L05): (1) „cere” -> URL semnat DOAR pe calea de așteptare aleasă de server; (2) urcarea fișierului
// (un singur fișier, fără suprascriere; „există deja” = o încercare anterioară a aceleiași chei a ajuns); (3) „confirma” -> serverul verifică
// poza și o mută pe calea finală. Rezultat: { stare: 'ok', poza_id, cale } | { stare: 'refuz', cod, mesaj, cheieNoua } | { stare: 'necunoscut', mesaj }.
//   'necunoscut' = rețea / 5xx / poza încă neajunsă: se reia cu ACEEAȘI cheie (nicio dublură: serverul întoarce aceeași intrare);
//   'refuz' cu cheieNoua = cererea acestei chei e închisă (respinsă / expirată / cheie folosită / invalidă): următoarea încercare folosește
//   o cheie NOUĂ (aceeași poză, alt id); refuz fără cheieNoua = fără drept / limită / funcția oprită: reluarea nu schimbă nimic acum.
// Clientul nu trimite nicio cale: bucket-ul de așteptare e fix (poze-incarcare), calea și tokenul vin de la server și se verifică aici.
// ═══════════════════════════════════════════════════════════════════════════

export const FUNCTIE = 'poze-upload'
export const BUCKET_INCARCARE = 'poze-incarcare'
export const MARIME_MAXIMA = 5242880
const RE_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/

export const MESAJE = {
  POZE_ACCES_REFUZAT: 'Nu ai drept să urci poza aici (sau sesiunea a expirat). Intră din nou.',
  POZE_FARA_SESIUNE: 'Sesiunea a expirat. Intră din nou.',
  POZE_CERERE_INVALIDA: 'Poza nu a putut fi pregătită. Alege-o din nou.',
  POZE_MARIME: 'Poza e prea mare (cel mult 5 MB).',
  POZE_TINTA: 'Proba nu mai e deschisă.',
  POZE_LIMITA: 'Prea multe poze într-un timp scurt. Încearcă mai târziu.',
  POZE_INACTIV: 'Încărcarea pozelor nu e încă pornită.',
  POZE_NEACTIVAT: 'Încărcarea pozelor nu e încă pornită.',
  POZE_RESPINSA: 'Poza nu a fost acceptată (fișierul nu are forma unei fotografii JPEG sau a ajuns prea târziu). Alege-o din nou.',
  POZE_EXPIRATA: 'Timpul pentru această poză a trecut. Alege-o din nou.',
  POZE_CHEIE_FOLOSITA: 'Încercarea veche nu mai e valabilă. Alege poza din nou.',
  POZE_FINAL_DIFERIT: 'Încercarea veche nu mai e valabilă. Alege poza din nou.',
  POZE_STARE: 'Încercarea veche nu mai e valabilă. Alege poza din nou.',
  POZE_NEGASITA: 'Încercarea veche nu mai e valabilă. Alege poza din nou.',
}
const NECUNOSCUT = 'Nu știm dacă poza a ajuns (legătură slabă). Apasă din nou: nu se dublează.'
// codurile după care cheia se schimbă (cererea ei e închisă sau invalidă pe server)
// (Jakarinos r1 P1) POZE_STARE NU e aici: o schimbare concurentă de stare nu dovedește că încercarea poate fi abandonată (= necunoscut)
const CHEIE_NOUA = new Set(['POZE_RESPINSA', 'POZE_EXPIRATA', 'POZE_CHEIE_FOLOSITA', 'POZE_FINAL_DIFERIT', 'POZE_NEGASITA', 'POZE_CERERE_INVALIDA', 'POZE_MARIME'])

// Comprimare înainte de upload (aceeași ca ecranul Probe de azi): JPEG 0,8, latura mare <= 1600 px.
export async function comprima(file) {
  if (!file?.type?.startsWith('image/')) throw new Error('Alege o imagine.')
  const url = URL.createObjectURL(file)
  try {
    const img = await new Promise((resolve, reject) => { const i = new Image(); i.onload = () => resolve(i); i.onerror = () => reject(new Error('Imaginea nu poate fi citita. Alege JPEG.')); i.src = url })
    const scala = Math.min(1, 1600 / Math.max(img.width, img.height))
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(img.width * scala)); canvas.height = Math.max(1, Math.round(img.height * scala))
    canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height)
    return await new Promise((resolve, reject) => canvas.toBlob(b => b ? resolve(b) : reject(new Error('Comprimarea a esuat.')), 'image/jpeg', .8))
  } finally { URL.revokeObjectURL(url) }
}

// Răspunsul functions.invoke -> { status, corp } (status 0 = rețea / răspuns fără corp citibil)
export async function citesteRaspuns(r) {
  if (!r) return { status: 0, corp: null }
  if (!r.error) return { status: 200, corp: r.data && typeof r.data === 'object' ? r.data : null }
  const ctx = r.error?.context
  const status = Number(ctx?.status)
  if (!Number.isInteger(status) || status < 100) return { status: 0, corp: null }
  let corp = null
  try { corp = typeof ctx.clone === 'function' ? await ctx.clone().json() : (typeof ctx.json === 'function' ? await ctx.json() : null) } catch { corp = null }
  return { status, corp: corp && typeof corp === 'object' ? corp : null }
}

// clasificarea unui răspuns non-OK (L05: doar 4xx cu codul nostru = refuz sigur)
export function clasifica({ status, corp }) {
  const cod = typeof corp?.eroare === 'string' ? corp.eroare : null
  if (corp?.necunoscut === true || status === 0 || (status >= 500 && status !== 503) || status === 412 || status === 408) return { stare: 'necunoscut', mesaj: NECUNOSCUT }
  if (status === 503 && (cod === 'POZE_INACTIV' || cod === 'POZE_NEACTIVAT')) return { stare: 'refuz', cod, mesaj: MESAJE[cod], cheieNoua: false }
  if (status === 503) return { stare: 'necunoscut', mesaj: NECUNOSCUT }
  if (status >= 400 && status < 500 && cod && /^POZE_[A-Z_]+$/.test(cod)) {
    return { stare: 'refuz', cod, mesaj: MESAJE[cod] || 'Poza nu a putut fi urcată.', cheieNoua: CHEIE_NOUA.has(cod) }
  }
  return { stare: 'necunoscut', mesaj: NECUNOSCUT }
}

const eDuplicat = e => !!e && (String(e.statusCode ?? '') === '409' || e.status === 409 || /^Duplicate$/i.test(String(e.error ?? '')) || /already exists/i.test(String(e.message ?? '')))
const apel = async p => { try { return await p } catch (e) { return { data: null, error: e || new Error('RETEA') } } }

// Rezultatul „ok” e acceptat doar cu forma așteptată pentru ținta cerută (calea finală a probei / id-ul pozei)
export function rezultatValid(corp, tinta) {
  if (!corp || corp.ok !== true || corp.stare !== 'confirmat' || !RE_UUID.test(String(corp.poza_id || ''))) return null
  const cale = String(corp.cale || '')
  const asteptat = tinta.tip === 'probe' ? `teren/${tinta.calcId}/${corp.poza_id}.jpg` : null
  if (asteptat ? cale !== asteptat : !/^observatii\/[1-9][0-9]*\/[0-9a-f-]{36}\.jpg$/.test(cale) || !cale.endsWith(`/${corp.poza_id}.jpg`)) return null
  return { stare: 'ok', poza_id: corp.poza_id, cale }
}

/**
 * client = clientul supabase-js al sesiunii (al portalului / al contului teren); tinta = { tip: 'probe', calcId } | { tip: 'observatie' };
 * cheie = uuid-ul încercării (păstrat de ecran la reluare); blob = poza comprimată (aceeași la reluare).
 */
export async function incarcaPoza(client, tinta, cheie, blob) {
  if (!RE_UUID.test(String(cheie || '')) || !blob || !(blob.size >= 1 && blob.size <= MARIME_MAXIMA)
      || !(tinta?.tip === 'observatie' || (tinta?.tip === 'probe' && Number.isSafeInteger(Number(tinta.calcId)) && Number(tinta.calcId) > 0))) {
    return { stare: 'refuz', cod: 'POZE_CERERE_INVALIDA', mesaj: blob && blob.size > MARIME_MAXIMA ? MESAJE.POZE_MARIME : MESAJE.POZE_CERERE_INVALIDA, cheieNoua: true }
  }
  const corpCere = tinta.tip === 'probe'
    ? { actiune: 'cere', tip: 'probe', calc_id: Number(tinta.calcId), cheie, marime: blob.size }
    : { actiune: 'cere', tip: 'observatie', cheie, marime: blob.size }
  const r1 = await citesteRaspuns(await apel(client.functions.invoke(FUNCTIE, { body: corpCere })))
  if (r1.status !== 200) return clasifica(r1)
  if (r1.corp?.stare === 'confirmat') return rezultatValid(r1.corp, tinta) || { stare: 'necunoscut', mesaj: NECUNOSCUT }
  // (Jakarinos r1 P1) poza acestei chei a ajuns deja (răspunsul urcării pierdut): fără urcare nouă, direct la confirmare
  if (r1.corp?.stare === 'incarcat') {
    if (r1.corp.ok !== true || !RE_UUID.test(String(r1.corp.poza_id || ''))) return { stare: 'necunoscut', mesaj: NECUNOSCUT }
    return confirma(client, tinta, cheie)
  }
  const e = r1.corp
  if (e?.ok !== true || e.stare !== 'emis' || e.bucket !== BUCKET_INCARCARE || typeof e.token !== 'string' || !e.token || !RE_UUID.test(String(e.poza_id || ''))
      || !(tinta.tip === 'probe' ? e.cale === `probe/${tinta.calcId}/${e.poza_id}.jpg` : /^observatii\/[1-9][0-9]*\/[0-9a-f-]{36}\.jpg$/.test(String(e.cale)) && e.cale.endsWith(`/${e.poza_id}.jpg`))) {
    return { stare: 'necunoscut', mesaj: NECUNOSCUT }
  }
  const up = await apel(client.storage.from(BUCKET_INCARCARE).uploadToSignedUrl(e.cale, e.token, blob, { contentType: 'image/jpeg', upsert: false }))
  // „există deja” = o încercare anterioară a aceleiași chei a ajuns; altă eroare = nu știm (se reia cu aceeași cheie)
  if (up?.error && !eDuplicat(up.error)) return { stare: 'necunoscut', mesaj: NECUNOSCUT }
  return confirma(client, tinta, cheie)
}
async function confirma(client, tinta, cheie) {
  const r2 = await citesteRaspuns(await apel(client.functions.invoke(FUNCTIE, { body: { actiune: 'confirma', cheie } })))
  if (r2.status !== 200) return clasifica(r2)
  return rezultatValid(r2.corp, tinta) || { stare: 'necunoscut', mesaj: NECUNOSCUT }
}
