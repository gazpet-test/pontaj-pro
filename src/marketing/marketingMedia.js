// Marketing — fișierele unei postări libere (poze proprii sau un clip) și urcarea lor care se poate opri și relua.
// Fără React: logica e testată separat (marketingMedia.test.js), ecranul (Marketing.jsx) doar o folosește.
// Regulile sunt aceleași ca în bază (migrarea 20270315a: fn_marketing_media_forma / fn_marketing_media_lipsa și bucket-ul
// privat marketing-media): poze jpg / png (cel mult 10, fiecare <= 15 MiB) SAU un singur clip mp4 (H.264, sunet AAC sau fără sunet,
// <= 200 MiB); calea în bucket = "<id postare>/<uuid>.<jpg|png|mp4>". Fișierul se citește DOAR local (tipul real și durata);
// conținutul lui nu pleacă nicăieri în afară de bucket.

export const LIMITE = {
  poze: 10,
  pozaOcteti: 15 * 1024 * 1024,
  clipOcteti: 200 * 1024 * 1024,
  titlu: 120,
  clipSecMax: 14400,          // CHECK marketing_postari_clip_durata
  bucata: 6 * 1024 * 1024,    // urcarea cu reluare (Storage cere bucăți de exact 6 MB)
  moovMax: 64 * 1024 * 1024,  // cât citim cel mult din antetul clipului
}
export const BUCKET_MEDIA = 'marketing-media'
const MIB = 1024 * 1024

export const formatMarime = (o) => (o >= MIB ? `${(o / MIB).toFixed(1).replace('.', ',')} MB` : `${Math.max(1, Math.round(o / 1024))} KB`)
export function formatDurata(sec) {
  const s = Math.max(0, Math.round(Number(sec) || 0))
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = s % 60
  return h ? `${h}:${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}` : `${m}:${String(r).padStart(2, '0')}`
}
export const extensie = (nume) => { const m = /\.([A-Za-z0-9]{1,5})$/.exec(String(nume || '')); return m ? m[1].toLowerCase() : '' }

// primii octeți spun tipul real (o poză .jpg care e de fapt HEIC nu trece de Facebook)
async function octeti(blob, de, pana) { return new Uint8Array(await blob.slice(de, pana).arrayBuffer()) }
const ascii = (b, i, n) => String.fromCharCode(...b.subarray(i, i + n))
export async function tipReal(fisier) {
  const b = await octeti(fisier, 0, 16)
  if (b.length >= 3 && b[0] === 0xFF && b[1] === 0xD8 && b[2] === 0xFF) return 'jpg'
  if (b.length >= 8 && b[0] === 0x89 && ascii(b, 1, 3) === 'PNG' && b[4] === 0x0D && b[5] === 0x0A && b[6] === 0x1A && b[7] === 0x0A) return 'png'
  if (b.length >= 12 && ascii(b, 4, 4) === 'ftyp') {
    const marca = ascii(b, 8, 4)
    if (marca === 'qt  ') return 'mov'
    if (/^(heic|heix|hevc|heim|heis|mif1|msf1|avif)$/.test(marca)) return 'heic'
    return 'mp4'
  }
  if (b.length >= 12 && ascii(b, 0, 4) === 'RIFF' && ascii(b, 8, 4) === 'WEBP') return 'webp'
  if (b.length >= 6 && /^GIF8[79]a$/.test(ascii(b, 0, 6))) return 'gif'
  return ''
}

// ── Clipul: cutiile MP4 (ISO BMFF) citite pe bucăți, fără să încărcăm tot fișierul ──
const u32 = (b, i) => ((b[i] << 24) >>> 0) + (b[i + 1] << 16) + (b[i + 2] << 8) + b[i + 3]
const u64 = (b, i) => u32(b, i) * 4294967296 + u32(b, i + 4)
// antetele cutiilor de pe un nivel: [{tip, start (date), sfarsit}]
function cutii(b, de, pana) {
  const rez = []
  let i = de
  while (i + 8 <= pana) {
    let marime = u32(b, i)
    const tip = ascii(b, i + 4, 4)
    let antet = 8
    if (marime === 1) { if (i + 16 > pana) break; marime = u64(b, i + 8); antet = 16 } else if (marime === 0) marime = pana - i
    if (marime < antet || i + marime > pana) break
    rez.push({ tip, start: i + antet, sfarsit: i + marime })
    i += marime
  }
  return rez
}
const copil = (b, c, tip) => cutii(b, c.start, c.sfarsit).find((x) => x.tip === tip)

// Rezultat: { ok, durataSec, video, audio, motiv } — motiv = text pentru om când nu e ok
export async function inspecteazaMp4(fisier) {
  const marime = fisier.size
  // nivelul de sus: mergem din antet în antet (cutia moov poate fi la final)
  let i = 0, moov = null, ftyp = null
  for (let pas = 0; i + 8 <= marime && pas < 10000; pas++) {
    const a = await octeti(fisier, i, Math.min(marime, i + 16))
    if (a.length < 8) break
    let m = u32(a, 0)
    const tip = ascii(a, 4, 4)
    if (m === 1) m = a.length >= 16 ? u64(a, 8) : 0
    else if (m === 0) m = marime - i
    if (m < 8 || i + m > marime) break
    if (tip === 'ftyp') ftyp = await octeti(fisier, i, Math.min(i + m, i + 256))
    if (tip === 'moov') { moov = { de: i, m }; break }
    i += m
  }
  if (ftyp && ascii(ftyp, 8, 4) === 'qt  ') return { ok: false, motiv: MESAJ_MOV }
  if (!moov) return { ok: false, motiv: 'Nu am putut citi clipul (fișier incomplet sau alt format). Salvează-l din nou ca .mp4 și încearcă iar.' }
  if (moov.m > LIMITE.moovMax) return { ok: false, motiv: 'Nu am putut citi clipul (antet prea mare). Salvează-l din nou ca .mp4 și încearcă iar.' }
  const b = await octeti(fisier, moov.de, moov.de + moov.m)
  const radacina = { start: 8, sfarsit: b.length }
  if (u32(b, 0) === 1) radacina.start = 16
  const mvhd = copil(b, radacina, 'mvhd')
  let durataSec = null
  if (mvhd) {
    const v = b[mvhd.start]
    const scala = v === 1 ? u32(b, mvhd.start + 20) : u32(b, mvhd.start + 12)
    const durata = v === 1 ? u64(b, mvhd.start + 24) : u32(b, mvhd.start + 16)
    if (scala > 0) durataSec = durata / scala
  }
  let video = null, audio = null
  for (const trak of cutii(b, radacina.start, radacina.sfarsit).filter((x) => x.tip === 'trak')) {
    const mdia = copil(b, trak, 'mdia'); if (!mdia) continue
    const hdlr = copil(b, mdia, 'hdlr'); if (!hdlr) continue
    const fel = ascii(b, hdlr.start + 8, 4)   // version/flags (4) + pre_defined (4) + handler_type
    const minf = copil(b, mdia, 'minf'); const stbl = minf && copil(b, minf, 'stbl'); const stsd = stbl && copil(b, stbl, 'stsd')
    if (!stsd) continue
    const intrari = cutii(b, stsd.start + 8, stsd.sfarsit)   // version/flags (4) + entry_count (4)
    const cod = intrari[0]?.tip || ''
    if (fel === 'vide' && !video) video = cod
    if (fel === 'soun' && !audio) audio = cod
  }
  if (!video) return { ok: false, motiv: 'Fișierul nu are imagine video.' }
  if (!/^avc[13]$/.test(video)) {
    return { ok: false, motiv: /^(hvc1|hev1)$/.test(video)
      ? 'Clipul e filmat în format „HEVC / eficiență ridicată”. Facebook îl primește doar ca .mp4 obișnuit: în telefon alege „Cel mai compatibil” la Cameră → Formate, sau salvează clipul din nou ca .mp4.'
      : 'Clipul are un format de imagine pe care nu-l putem trimite. Salvează-l din nou ca .mp4 obișnuit și încearcă iar.' }
  }
  if (audio && audio !== 'mp4a') return { ok: false, motiv: 'Sunetul clipului are un format pe care nu-l putem trimite. Salvează-l din nou ca .mp4 obișnuit și încearcă iar.' }
  if (!(durataSec > 0)) return { ok: false, motiv: 'Nu am putut afla durata clipului. Salvează-l din nou ca .mp4 și încearcă iar.' }
  if (durataSec > LIMITE.clipSecMax) return { ok: false, motiv: `Clipul durează ${formatDurata(durataSec)}; se primesc cel mult 4 ore.` }
  return { ok: true, durataSec, video: 'h264', audio: audio ? 'aac' : null }
}
export const MESAJ_MOV = 'Clipul este .mov (de obicei de pe iPhone). Se primesc doar clipuri .mp4: salvează-l ca .mp4 (de exemplu din aplicația de editare a telefonului) și încearcă din nou.'

// Alegerea fișierelor: fie poze (jpg / png), fie un singur clip mp4. Întoarce { ok, tip, elemente:[{fisier, ext, contentType, durataSec}], erori }
const TIP_CONTINUT = { jpg: 'image/jpeg', png: 'image/png', mp4: 'video/mp4' }
const VIDEO_EXT = /^(mp4|m4v|mov|qt|avi|mkv|webm|3gp|wmv)$/
export async function verificaFisiere(lista) {
  const fisiere = Array.from(lista || [])
  const erori = []
  if (!fisiere.length) return { ok: false, tip: null, elemente: [], erori: ['Alege cel puțin o poză sau un clip.'] }
  const tipuri = await Promise.all(fisiere.map(async (f) => ({ f, ext: extensie(f.name), real: await tipReal(f).catch(() => '') })))
  const clipuri = tipuri.filter((t) => VIDEO_EXT.test(t.ext) || /^video\//.test(t.f.type || '') || t.real === 'mov' || t.real === 'mp4')
  if (clipuri.length) {
    if (fisiere.length > 1) return { ok: false, tip: null, elemente: [], erori: ['Alege fie poze, fie un singur clip (nu amândouă și nu mai multe clipuri).'] }
    const { f, ext, real } = clipuri[0]
    if (real === 'mov' || ext === 'mov' || ext === 'qt') return { ok: false, tip: 'clip', elemente: [], erori: [MESAJ_MOV] }
    if (real !== 'mp4' || !/^(mp4|m4v)$/.test(ext)) return { ok: false, tip: 'clip', elemente: [], erori: [`„${f.name}”: se primesc doar clipuri .mp4.`] }
    if (f.size > LIMITE.clipOcteti) return { ok: false, tip: 'clip', elemente: [], erori: [`Clipul are ${formatMarime(f.size)}; se primesc cel mult 200 MB. Scurtează-l sau salvează-l la o calitate mai mică.`] }
    if (f.size < 1) return { ok: false, tip: 'clip', elemente: [], erori: ['Clipul e gol.'] }
    const i = await inspecteazaMp4(f).catch(() => ({ ok: false, motiv: 'Nu am putut citi clipul.' }))
    if (!i.ok) return { ok: false, tip: 'clip', elemente: [], erori: [i.motiv] }
    return { ok: true, tip: 'clip', elemente: [{ fisier: f, ext: 'mp4', contentType: TIP_CONTINUT.mp4, durataSec: Math.max(1, Math.round(i.durataSec)) }], erori: [] }
  }
  if (fisiere.length > LIMITE.poze) erori.push(`Ai ales ${fisiere.length} poze; se primesc cel mult ${LIMITE.poze}.`)
  const elemente = []
  for (const { f, real } of tipuri) {
    if (real === 'heic') erori.push(`„${f.name}” e o poză HEIC (iPhone). Se primesc doar JPG sau PNG: în telefon alege „Cel mai compatibil” la Cameră → Formate, sau trimite-o ca JPG.`)
    else if (real === 'webp' || real === 'gif') erori.push(`„${f.name}”: se primesc doar poze JPG sau PNG.`)
    else if (real !== 'jpg' && real !== 'png') erori.push(`„${f.name}” nu e o poză JPG sau PNG.`)
    else if (f.size > LIMITE.pozaOcteti) erori.push(`„${f.name}” are ${formatMarime(f.size)}; o poză poate avea cel mult 15 MB.`)
    else elemente.push({ fisier: f, ext: real, contentType: TIP_CONTINUT[real], durataSec: null })
  }
  return erori.length ? { ok: false, tip: 'poze', elemente: [], erori } : { ok: true, tip: 'poze', elemente, erori: [] }
}

export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
export function caleMedia(postareId, ext, uuid) {
  if (!(Number.isInteger(postareId) && postareId > 0) || !TIP_CONTINUT[ext] || !UUID.test(uuid)) throw new Error('cale invalidă')
  return `${postareId}/${uuid}.${ext}`
}

// Textul confirmării de publicare: ce pleacă (textul, numărul de poze sau clipul cu durata)
export function textConfirmare(p, numeSantier) {
  const ce = p.tip === 'libera' ? `postarea „${p.titlu || 'fără titlu'}”` : `postarea pentru „${numeSantier || 'șantier'}”`
  const media = p.clip
    ? `un clip de ${formatDurata(p.clip_durata_sec)}`
    : `${(p.poze || []).length === 1 ? 'o poză' : `${(p.poze || []).length} poze`}`
  const text = String(p.text_postare || '').trim()
  const scurt = text.length > 280 ? text.slice(0, 280) + '…' : text
  return `Publici ACUM pe pagina de Facebook ${ce}, cu ${media}?\n\nTextul:\n${scurt}`
}

// ── Urcarea cu reluare (protocolul „tus” al Storage) ──
// Registrul local: o intrare pe fișier (cheie = postare + nume + mărime + data fișierului), cu adresa urcării și calea aleasă.
// Dacă pagina se închide la jumătate, la alegerea ACELUIAȘI fișier pe aceeași postare urcarea continuă de unde a rămas.
const PREFIX = 'mk_urcare:'
const VALABIL_MS = 23 * 3600 * 1000   // adresele de urcare expiră după 24 h
export const cheieUrcare = (postareId, f) => `${PREFIX}${postareId}:${f.size}:${f.lastModified || 0}:${String(f.name || '').slice(0, 120)}`
export function citesteUrcare(stocare, cheie, acum = Date.now()) {
  try {
    const v = JSON.parse(stocare.getItem(cheie) || 'null')
    if (!v || typeof v.url !== 'string' || typeof v.cale !== 'string' || !(acum - Number(v.la) < VALABIL_MS)) return null
    return v
  } catch { return null }
}
export function uitaUrcare(stocare, cheie) { try { stocare.removeItem(cheie) } catch { /* indisponibil */ } }
export function curataUrcariVechi(stocare, acum = Date.now()) {
  try {
    const chei = []
    for (let i = 0; i < stocare.length; i++) { const k = stocare.key(i); if (k && k.startsWith(PREFIX)) chei.push(k) }
    for (const k of chei) if (!citesteUrcare(stocare, k, acum)) stocare.removeItem(k)
  } catch { /* indisponibil */ }
}

const b64 = (s) => btoa(unescape(encodeURIComponent(s)))
export class UrcareOprita extends Error { constructor() { super('Urcarea a fost oprită.'); this.oprita = true } }

// Urcă un fișier: { baza, apikey, token, bucket, cale, fisier, contentType, cheie, stocare, fetch, semnal, laProgres(octeti, total) }
// Întoarce calea din bucket. La oprire (semnal) aruncă UrcareOprita, iar registrul rămâne (se poate relua).
export async function urcaReluabil(o) {
  const { baza, apikey, token, bucket, fisier, contentType, cheie, stocare, semnal, laProgres } = o
  const fetchF = o.fetch || globalThis.fetch
  const origine = new URL(baza).origin
  const capat = `${origine}/storage/v1/upload/resumable`
  const antete = (extra) => ({ authorization: `Bearer ${token}`, apikey, 'tus-resumable': '1.0.0', ...extra })
  // adresa urcării (din răspuns sau din registrul local): doar pe aceeași origine și sub capătul de urcare; se verifică ÎNAINTEA
  // oricărei cereri cu tokenul, iar redirecționările sunt refuzate (tokenul nu pleacă în altă parte)
  const adresaSigura = (loc) => {
    let u
    try { u = new URL(loc, capat) } catch { return null }
    if (u.origin !== origine || !/^\/storage\/v1\/upload\/resumable\/[^/?#]+$/.test(u.pathname) || u.search || u.hash) return null
    return u.toString()
  }
  const cere = async (url, init) => {
    if (url !== capat && adresaSigura(url) !== url) throw new Error('Răspuns neașteptat la urcare.')
    if (semnal?.aborted) throw new UrcareOprita()
    try { return await fetchF(url, { ...init, signal: semnal, redirect: 'error' }) } catch (e) { if (semnal?.aborted) throw new UrcareOprita(); throw e }
  }
  let reg = citesteUrcare(stocare, cheie)
  if (reg && (adresaSigura(reg.url) !== reg.url || !reg.cale)) { uitaUrcare(stocare, cheie); reg = null }   // intrare străină: ignorată
  let url = null, offset = 0, cale = o.cale
  if (reg) {
    const h = await cere(reg.url, { method: 'HEAD', headers: antete({}) })
    if (h.ok) {
      url = reg.url; cale = reg.cale
      offset = Number(h.headers.get('upload-offset'))
      if (!Number.isInteger(offset) || offset < 0 || offset > fisier.size) throw new Error('Răspuns neașteptat la reluare.')
    } else if (h.status === 404 || h.status === 410) {
      uitaUrcare(stocare, cheie); reg = null   // urcarea veche a expirat: începem din nou, cu o cale nouă
    } else {
      throw new Error(`Reluarea nu a mers acum (${h.status}). Încearcă din nou.`)
    }
  }
  if (!url) {
    const meta = [['bucketName', bucket], ['objectName', cale], ['contentType', contentType], ['cacheControl', '3600']].map(([k, v]) => `${k} ${b64(v)}`).join(',')
    const r = await cere(capat, { method: 'POST', headers: antete({ 'upload-length': String(fisier.size), 'upload-metadata': meta, 'x-upsert': 'false' }) })
    if (r.status !== 201 || !r.headers.get('location')) throw new Error(await motivUrcare(r))
    url = adresaSigura(r.headers.get('location'))
    if (!url) throw new Error('Răspuns neașteptat la urcare.')
    stocare.setItem(cheie, JSON.stringify({ url, cale, la: Date.now() }))
  }
  laProgres?.(offset, fisier.size)
  while (offset < fisier.size) {
    const bucata = fisier.slice(offset, Math.min(fisier.size, offset + LIMITE.bucata))
    const r = await cere(url, { method: 'PATCH', headers: antete({ 'upload-offset': String(offset), 'content-type': 'application/offset+octet-stream' }), body: bucata })
    if (r.status === 409) {
      // alt tab / o cerere anterioară a mutat poziția: o citim și continuăm de acolo
      const h = await cere(url, { method: 'HEAD', headers: antete({}) })
      const nou = Number(h.headers.get('upload-offset'))
      if (!h.ok || !Number.isInteger(nou) || nou < 0 || nou > fisier.size) throw new Error('Urcarea s-a încurcat. Încearcă din nou.')
      offset = nou
    } else if (r.status === 204 || r.status === 200) {
      const nou = Number(r.headers.get('upload-offset'))
      if (!Number.isInteger(nou) || nou <= offset || nou > fisier.size) throw new Error('Răspuns neașteptat la urcare.')
      offset = nou
    } else {
      throw new Error(await motivUrcare(r))
    }
    laProgres?.(offset, fisier.size)
  }
  // urcat, dar încă neatașat de postare: intrarea rămâne (marcată), ca o reluare a lotului să nu-l urce din nou;
  // o șterge apelantul DUPĂ atașarea confirmată (uitaUrcare)
  try { stocare.setItem(cheie, JSON.stringify({ url, cale, la: Date.now(), urcat: true })) } catch { /* indisponibil */ }
  return cale
}
async function motivUrcare(r) {
  let t = ''
  try { t = await r.text() } catch { /* fără corp */ }
  if (r.status === 413 || /too large|exceeded the maximum/i.test(t)) return 'Fișierul e mai mare decât permite spațiul de stocare.'
  if (r.status === 401 || r.status === 403) return 'Nu ai voie să adaugi fișiere la această postare (sau sesiunea a expirat; reîncarcă pagina).'
  return `Urcarea nu a mers (${r.status}). Încearcă din nou.`
}
