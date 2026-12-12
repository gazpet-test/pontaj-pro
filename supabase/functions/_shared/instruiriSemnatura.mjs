// instruiriSemnatura.mjs — logica PURĂ (fără Deno / fără rețea) a funcțiilor edge pentru semnăturile electronice ale instruirilor zilnice (E3b / S2).
// Importată de supabase/functions/instruiri-semnatura-primeste (publică) și instruiri-semnaturi-zi (autentificată) și testată cu vitest (src/instruiriSemnaturaEdge.test.js).
// Dependențele (RPC-uri, Storage, ceas, aleatoriu) se INJECTEAZĂ: aici nu există niciun apel de rețea. Planul și fișa a–e: docs/executie/INSTRUIRI_SEMNATURI.md.

export const MAX_PNG = 307200                  // 300 KB
export const MAX_DATAURL = 420000              // data-URL-ul (base64) nu depășește ~ 1,37 × 300 KB + antet
export const DIM = { wMin: 200, wMax: 2000, hMin: 60, hMax: 800 }
export const BUCKET_SEMNATURI = 'hr-semnaturi'
export const MAX_ANGAJATI_ZI = 300
export const MAX_IMAGINE_ACTIVA = 1048576      // semnăturile active existente (încărcate de HR) pot fi PNG / JPEG / WebP de până la 1 MB

// eroarea Storage care înseamnă PRECIS „obiect inexistent” (statusCode 404 în corpul erorii, ori 404 HTTP, ori mesajul exact); un 400 generic NU e „lipsă”
export function esteFisierInexistent(e) {
  if (!e) return false
  return String(e.statusCode ?? '') === '404' || Number(e.status) === 404 || /^object not found$/i.test(String(e.message || '').trim())
}
// adaptoare PURE pentru răspunsurile clientului Supabase (testate): orice formă neașteptată = aruncare (→ 502), niciodată „rezultat gol”
export function listaSigura(res) {
  if (!res || res.error || !Array.isArray(res.data)) throw (res && res.error) || new Error('raspuns neasteptat')
  return res.data
}
export async function fisierSigur(res) {   // → Uint8Array | null (null DOAR la „obiect inexistent” precis)
  if (!res) throw new Error('raspuns neasteptat')
  if (res.error) { if (esteFisierInexistent(res.error)) return null; throw res.error }
  if (!res.data || typeof res.data.arrayBuffer !== 'function') throw new Error('raspuns neasteptat')
  return new Uint8Array(await res.data.arrayBuffer())
}
export const esteTokenHex = t => typeof t === 'string' && /^[0-9a-f]{64}$/.test(t)
const hexDe = bytes => [...bytes].map(b => b.toString(16).padStart(2, '0')).join('')
const enc = s => new TextEncoder().encode(s)

export async function sha256Hex(text) { return hexDe(new Uint8Array(await crypto.subtle.digest('SHA-256', enc(text)))) }
export async function hmacHex(cheie, text) {
  const k = await crypto.subtle.importKey('raw', enc(cheie), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  return hexDe(new Uint8Array(await crypto.subtle.sign('HMAC', k, enc(text))))
}

// IP-ul clientului, în ordinea încrederii: cf-connecting-ip / x-real-ip (puse de proxy-ul platformei, nu de client), apoi ULTIMUL element din x-forwarded-for (cel adăugat de proxy-ul
// cel mai apropiat; elementele din față pot fi scrise de client). Orice altceva = „necunoscut” (cheie fixă: tot sub limită, nu ocolește).
// NOTĂ DE SECURITATE: limita pe IP e un strat SUPLIMENTAR (best-effort); garanțiile tari sunt 8 / token (token de 256 de biți, nu se poate ghici) și 300 global la 10 minute,
// care NU depind de antete. La deploy se verifică pe platforma reală că un x-forwarded-for fals nu schimbă hash-ul IP-ului din jurnal (probă în docs, secțiunea „Verificare la deploy”).
export function ipDinAntete(get) {
  const bun = v => (/^[0-9a-fA-F:.]{3,45}$/.test(v) ? v.toLowerCase() : null)
  for (const nume of ['cf-connecting-ip', 'x-real-ip']) { const v = bun(String(get(nume) || '').trim()); if (v) return v }
  const parti = String(get('x-forwarded-for') || '').split(',').map(x => x.trim()).filter(Boolean)
  return (parti.length && bun(parti[parti.length - 1])) || 'necunoscut'
}

// data-URL PNG → octeți, sau null (prefix strict, lungime plafonată, alfabet base64 strict)
export function parseDataUrlPng(s) {
  const P = 'data:image/png;base64,'
  if (typeof s !== 'string' || s.length > MAX_DATAURL || !s.startsWith(P)) return null
  const b64 = s.slice(P.length)
  if (!b64.length || b64.length % 4 !== 0 || !/^[A-Za-z0-9+/]*={0,2}$/.test(b64)) return null
  try { const bin = atob(b64); const u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); return u } catch { return null }
}
export function bytesLaDataUrl(bytes, mime) {
  let bin = ''
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return `data:${mime};base64,${btoa(bin)}`
}

const CRC_T = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0 } return t })()
const crc32 = (b, de, pana) => { let c = 0xffffffff; for (let i = de; i < pana; i++) c = CRC_T[(c ^ b[i]) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0 }
const u32 = (b, i) => ((b[i] << 24) | (b[i + 1] << 16) | (b[i + 2] << 8) | b[i + 3]) >>> 0

// PNG STRICT: semnătură, IHDR (13 octeți) cu dimensiuni în limite, TOATE bucățile cu CRC corect, cel puțin un IDAT, IEND exact la sfârșit, nicio bucată peste plafon
export async function valideazaPng(b) {
  const nu = motiv => ({ ok: false, motiv })
  if (!(b instanceof Uint8Array) || b.length < 100 || b.length > MAX_PNG) return nu('marime')
  const SIG = [137, 80, 78, 71, 13, 10, 26, 10]
  if (!SIG.every((v, i) => b[i] === v)) return nu('semnatura')
  let p = 8, w = 0, h = 0, idat = 0, iend = false, prima = true, adancime = 0, culoare = 0, plte = 0, idatInchis = false
  const idatBucati = []
  while (p < b.length) {
    if (iend || p + 12 > b.length) return nu('structura')
    const len = u32(b, p), tip = String.fromCharCode(b[p + 4], b[p + 5], b[p + 6], b[p + 7])
    if (len > b.length || p + 12 + len > b.length) return nu('structura')
    if (u32(b, p + 8 + len) !== crc32(b, p + 4, p + 8 + len)) return nu('crc')
    if (prima) {
      if (tip !== 'IHDR' || len !== 13) return nu('ihdr')
      w = u32(b, p + 8); h = u32(b, p + 12)
      adancime = b[p + 16]; culoare = b[p + 17]; const interlace = b[p + 20]
      if (!ADANCIMI[culoare] || !ADANCIMI[culoare].includes(adancime) || b[p + 18] !== 0 || b[p + 19] !== 0 || interlace !== 0) return nu('ihdr')   // doar fără interlace (canvas-ul nu produce altfel)
      prima = false
    } else if (tip === 'IHDR') return nu('structura')                                   // un singur IHDR, primul
    else if (tip === 'IDAT') { if (idatInchis) return nu('structura'); idat++; idatBucati.push(b.subarray(p + 8, p + 8 + len)) }   // IDAT-urile sunt consecutive
    else if (tip === 'PLTE') { if (idat || plte || len % 3 !== 0 || len === 0 || len > 768 || [0, 4].includes(culoare) || (culoare === 3 && len / 3 > (1 << adancime))) return nu('structura'); plte = len / 3 }   // la tipul 3: cel mult 2^adâncime intrări
    else if (!(b[p + 4] & 0x20) && tip !== 'IEND') return nu('structura')               // bucată critică necunoscută (litera mare la început)
    else if (tip === 'IEND') { if (len !== 0) return nu('structura'); iend = true }
    if (tip !== 'IDAT' && idat) idatInchis = true
    p += 12 + len
  }
  if (!iend || !idat || p !== b.length || (culoare === 3 && !plte)) return nu('structura')
  if (w < DIM.wMin || w > DIM.wMax || h < DIM.hMin || h > DIM.hMax) return nu('dimensiuni')
  // DECODARE: datele IDAT concatenate trebuie să se desfacă (zlib) EXACT în h × (1 + octeți/rând) octeți, cu octeți de filtru 0–4; plafon de resurse = dimensiunea așteptată (+1)
  const canale = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }[culoare]
  const octetiRand = Math.ceil(w * canale * adancime / 8)
  const asteptat = h * (octetiRand + 1)
  if (asteptat > MAX_DECODAT) return nu('dimensiuni')
  const brut = await desface(cat(idatBucati), asteptat)
  if (!brut || brut.length !== asteptat) return nu('decodare')
  for (let y = 0; y < h; y++) if (brut[y * (octetiRand + 1)] > 4) return nu('decodare')
  if (culoare === 3 && !indiciInPaleta(brut, w, h, adancime, octetiRand, plte)) return nu('decodare')   // indecși în afara paletei = imagine nedecodabilă corect
  return { ok: true, w, h, marime: b.length }
}
const ADANCIMI = { 0: [1, 2, 4, 8, 16], 2: [8, 16], 3: [1, 2, 4, 8], 4: [8, 16], 6: [8, 16] }   // combinații culoare × adâncime permise de PNG
// culoare indexată: desface filtrele PNG (bpp = 1 octet pentru adâncimi ≤ 8) și verifică că fiecare indice < numărul de intrări din paletă
function indiciInPaleta(brut, w, h, adancime, octetiRand, intrari) {
  let ant = new Uint8Array(octetiRand), cur = new Uint8Array(octetiRand)
  for (let y = 0; y < h; y++) {
    const f = brut[y * (octetiRand + 1)], o = y * (octetiRand + 1) + 1
    for (let i = 0; i < octetiRand; i++) {
      const x = brut[o + i], a = i > 0 ? cur[i - 1] : 0, b = ant[i], c = i > 0 ? ant[i - 1] : 0
      let v
      if (f === 0) v = x
      else if (f === 1) v = x + a
      else if (f === 2) v = x + b
      else if (f === 3) v = x + ((a + b) >> 1)
      else { const pp = a + b - c, pa = Math.abs(pp - a), pb = Math.abs(pp - b), pc = Math.abs(pp - c); v = x + (pa <= pb && pa <= pc ? a : pb <= pc ? b : c) }
      cur[i] = v & 255
    }
    const mask = (1 << adancime) - 1
    for (let px = 0; px < w; px++) {
      const bit = px * adancime, idx = (cur[bit >> 3] >> (8 - adancime - (bit & 7))) & mask
      if (idx >= intrari) return false
    }
    const t = ant; ant = cur; cur = t
  }
  return true
}
const MAX_DECODAT = 2000 * 800 * 8 + 800   // plafon absolut (RGBA 16-bit ar depăși, dar atunci ar pica și la mărime)
const cat = (parti) => { const o = new Uint8Array(parti.reduce((a, x) => a + x.length, 0)); let q = 0; for (const x of parti) { o.set(x, q); q += x.length } return o }
// zlib → octeți, oprit la limită + 1 (bombă de decompresie); orice eroare / flux trunchiat → null
async function desface(date, limita) {
  try {
    const rd = new Blob([date]).stream().pipeThrough(new DecompressionStream('deflate')).getReader()
    const bucati = []; let total = 0
    for (;;) {
      const { done, value } = await rd.read()
      if (done) break
      total += value.length
      if (total > limita) { try { await rd.cancel() } catch { /* ignorat */ } return null }
      bucati.push(value)
    }
    return cat(bucati)
  } catch { return null }
}
// imaginile ACTIVE existente (încărcate de HR): doar tipul real contează (magic bytes), ca să fie afișate / puse în PDF
export function tipImagine(b) {
  if (!(b instanceof Uint8Array) || b.length < 12 || b.length > MAX_IMAGINE_ACTIVA) return null
  if (b[0] === 137 && b[1] === 80 && b[2] === 78 && b[3] === 71) return 'image/png'
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg'
  if (b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 && b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50) return 'image/webp'
  return null
}

const FMT_RO = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Bucharest', year: 'numeric', month: '2-digit', day: '2-digit' })
export const caleSemnatura = (employeeId, acum, hex16) => `${Number(employeeId)}/${FMT_RO.format(acum)}_${hex16}.png`

const MESAJE = {
  indisponibil: 'Serviciul nu este disponibil momentan. Încearcă mai târziu.',
  cerere: 'Cererea nu este validă.',
  limita: 'Prea multe încercări. Încearcă din nou peste câteva minute.',
  link: 'Linkul nu este valid sau a expirat. Cere un link nou de la responsabil.',
  imagine: 'Semnătura nu a putut fi citită. Desenează din nou și trimite.',
  eroare: 'Nu am putut salva semnătura. Spune-i responsabilului și încearcă din nou cu un link nou.',
  ok: 'Semnătura a fost trimisă. Mulțumim! Un responsabil o va confirma.',
}
const r = (status, cheie) => ({ status, corp: { ok: status === 200, mesaj: MESAJE[cheie] } })
export { MESAJE }

// ── F1: depunerea semnăturii (publică). Dependențe injectate: rpc(nume, args) → {data, error}; urca(cale, octeti) → {error}; sterge(cale); acum(): Date; hexAleator(): 16 hex.
// Ordinea (fiecare pas poate opri; răspunsul e același pentru token necunoscut / expirat / folosit):
//   0 cheia HMAC lipsește → 503 (fail-closed, înainte de orice apel); 1 corp + format token; 2 admite (limită de rată atomică în BD — SINGURA scriere dinaintea validării: rândul de jurnal / contor
//   al încercării, necesar tocmai ca validarea de imagine, costisitoare, să nu se poată cere nelimitat; nu atinge date de afaceri); 3 valideaza (doar citire);
//   4 imaginea validată (inclusiv decodarea zlib) ÎNAINTE de orice urcare / depunere; 5 urcare la cale decisă de server; 6 depune (consum + înregistrare, atomic); 7 rezultat.
export async function proceseazaDepunere({ corp, get, cheieHmac, rpc, urca, sterge, acum, hexAleator }) {
  if (!cheieHmac) return r(503, 'indisponibil')
  const token = corp && typeof corp.token === 'string' ? corp.token : ''
  const imagine = corp && typeof corp.imagine === 'string' ? corp.imagine : ''
  if (!token || !imagine) return r(400, 'cerere')
  const ipHash = await hmacHex(cheieHmac, 'ip:' + ipDinAntete(get))
  const formatOk = esteTokenHex(token)
  const tokenHash = formatOk ? await sha256Hex(token) : null
  const adm = await rpc('fn_instruiri_semnatura_admite', { p_ip_hash: ipHash, p_token_hash: tokenHash })
  if (adm.error) return r(500, 'eroare')
  if (adm.data == null) return r(429, 'limita')
  const incercare = adm.data
  const rezultat = async motiv => { try { await rpc('fn_instruiri_semnatura_rezultat', { p_id: incercare, p_motiv: motiv }) } catch { /* jurnalul nu blochează răspunsul */ } }
  if (!formatOk) { await rezultat('token'); return r(400, 'link') }
  const val = await rpc('fn_instruiri_invitatie_valideaza', { p_token_hash: tokenHash })
  if (val.error) { await rezultat('alta'); return r(500, 'eroare') }
  if (val.data == null) { await rezultat('token'); return r(400, 'link') }
  const angajat = Number(val.data)
  const octeti = parseDataUrlPng(imagine)
  const v = octeti ? await valideazaPng(octeti) : { ok: false }
  if (!v.ok) { await rezultat('imagine'); return r(400, 'imagine') }
  const cale = caleSemnatura(angajat, acum(), hexAleator())
  const up = await urca(cale, octeti)
  if (up && up.error) { await rezultat('alta'); return r(500, 'eroare') }
  const dep = await rpc('fn_instruiri_semnatura_depune', { p_token_hash: tokenHash, p_cale: cale, p_marime: v.marime, p_w: v.w, p_h: v.h })
  if (dep.error) { await rezultat('alta'); return r(500, 'eroare') }   // rezultat ambiguu (poate fi comis): fișierul NU se șterge; calea e unică, orfanul e inofensiv
  if (dep.data == null) {                                              // curat: tokenul nu mai e valid (cursă pierdută / consumat între timp) → fișierul urcat se șterge
    try { await sterge(cale) } catch { /* orfan inofensiv */ }
    await rezultat('token'); return r(400, 'link')
  }
  await rezultat('ok')
  return r(200, 'ok')
}

// ── F2: semnăturile persoanelor prezente dintr-un dosar (autentificată). rpcUser = RPC cu JWT-ul utilizatorului (dreptul e verificat de BD); service_role DOAR pentru citire:
// citesteActive(ids) → [{employee_id, fisier_path}], citesteAsteptare(ids) → [{id, employee_id, fisier_path}], descarca(cale) → Uint8Array | null.
export async function proceseazaSemnaturiZi(dep) {
  // erorile de serviciu (Storage / citiri) NU se confundă cu „nu există semnătură”: ies ca 502, nu ca 200 cu imagini lipsă
  try { return await semnaturiZi(dep) } catch { return { status: 502, corp: { ok: false, mesaj: 'Serviciul de semnături nu este disponibil momentan.' } } }
}
// descarca(cale) → Uint8Array | null (null DOAR dacă fișierul nu există) sau aruncă la orice altă eroare de Storage
async function semnaturiZi({ ziId, rpcUser, citesteActive, citesteAsteptare, descarca }) {
  if (!Number.isInteger(ziId) || ziId <= 0) return { status: 400, corp: { ok: false, mesaj: MESAJE.cerere } }
  const st = await rpcUser('fn_instruiri_semnatura_status', { p_zi: ziId })
  if (st.error) {   // refuzul de autorizare al BD (42501) ≠ eroare de serviciu
    if (String(st.error.code || '') === '42501') return { status: 403, corp: { ok: false, mesaj: 'Fără drept pe acest dosar.' } }
    return { status: 502, corp: { ok: false, mesaj: 'Serviciul de semnături nu este disponibil momentan.' } }
  }
  if (!Array.isArray(st.data)) return { status: 502, corp: { ok: false, mesaj: 'Răspuns neașteptat de la server.' } }
  const rows = st.data
  if (rows.length > MAX_ANGAJATI_ZI) return { status: 400, corp: { ok: false, mesaj: MESAJE.cerere } }
  const ids = rows.map(x => x.employee_id)
  const out = {}
  for (const x of rows) out[x.employee_id] = { activa: null, asteptare: null }
  if (ids.length) {
    const act = await citesteActive(ids)
    const mapAct = new Map()
    for (const a of act) if (!mapAct.has(a.employee_id)) mapAct.set(a.employee_id, a)   // citirea vine ordonată descrescător după id: primul rând = cel mai nou
    for (const x of rows) {
      if (!x.are_activa) continue
      // BD spune că există o semnătură activă: dacă rândul / fișierul lipsește sau imaginea nu e recunoscută, e o stare INCONSISTENTĂ (502), nu „fără semnătură”
      const a = mapAct.get(x.employee_id)
      if (!a) throw new Error('semnatura activa declarata, dar rand lipsa')
      const b = await descarca(a.fisier_path)
      const mime = b ? tipImagine(b) : null
      if (!mime) throw new Error('semnatura activa declarata, dar fisier lipsa / nerecunoscut')
      out[x.employee_id].activa = bytesLaDataUrl(b, mime)
    }
    const dorite = rows.filter(x => x.asteptare_id != null)
    if (dorite.length) {
      const ast = await citesteAsteptare(dorite.map(x => Number(x.asteptare_id)))
      const mapAst = new Map(ast.map(a => [Number(a.id), a]))
      for (const x of dorite) {
        const a = mapAst.get(Number(x.asteptare_id))
        if (!a) throw new Error('rand in asteptare disparut intre citiri (decis concurent): reincearca')   // starea s-a schimbat între citiri (poate a devenit ACTIVĂ): nu se ghicește, clientul reîncearcă
        if (a.employee_id !== x.employee_id) throw new Error('rand in asteptare al altui angajat')   // rândul trebuie să fie EXACT cel arătat de BD pentru acest om
        const b = await descarca(a.fisier_path)
        const v = b ? await valideazaPng(b) : { ok: false }
        if (!v.ok) throw new Error('semnatura in asteptare ilizibila')
        out[x.employee_id].asteptare = { id: Number(x.asteptare_id), imagine: bytesLaDataUrl(b, 'image/png') }
      }
    }
  }
  return { status: 200, corp: { ok: true, semnaturi: out } }
}
