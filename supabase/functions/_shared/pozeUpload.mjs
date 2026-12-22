// pozeUpload.mjs — logica edge-ului „poze-upload” (migrarea 20270307c). NEPUBLICAT (publicarea, secretele, pornirea = decizie separată, cu „da”).
// JS simplu (fără Deno / TypeScript în logică), testat cu vitest: src/pozeUpload.test.js.
// Contractul (decizia owner-ului 20.12.2026, varianta A = URL semnat, fără drepturi Storage pentru rolul teren):
//   * POST JSON, Authorization: Bearer <JWT-ul utilizatorului> (contul teren al portalului sau contul ERP). Două acțiuni:
//       { actiune: 'cere', tip: 'probe', calc_id, cheie, marime } / { actiune: 'cere', tip: 'observatie', cheie, marime }
//         -> fn_poze_upload_cere CA UTILIZATORUL (poarta, cheia, cotele, căile: totul în BD) -> URL semnat de încărcare (service_role) DOAR pe
//            calea de așteptare întoarsă de BD și reverificată aici (bucket fix poze-incarcare, forma exactă a căii, id-ul pozei din BD);
//       { actiune: 'confirma', cheie }
//         -> fn_poze_upload_verifica CA UTILIZATORUL (poarta din nou, obiectul ajuns la termen, mărimea, tipul) -> octeții citiți (service_role)
//            și verificați (mărimea reală, semnătura JPEG) -> copia pe calea FINALĂ, fără suprascriere -> fn_poze_upload_incheie (service_role,
//            singurul care o poate chema) -> obiectul de așteptare șters DOAR după încheierea scrisă (L02).
//       { actiune: 'vezi_observatie', id }   (22.12.2026: HR -> Observații, butonul „Vezi poza”; citire, nimic scris)
//         -> fn_concediu_este_hr CA UTILIZATORUL (predicatul HR unic: owner sau 'hr' editor / admin; aceeași funcție e politica SELECT
//            a tabelului) = true, APOI rândul observației citit CA UTILIZATORUL (RLS: un rând nevăzut = inexistent) -> URL semnat de
//            DESCĂRCARE (service_role, DURATA_CITIRE secunde) DOAR pe poza_path a acelui rând, reverificată (forma CHECK-ului tabelului,
//            fișa rândului); clientul trimite doar id-ul observației (nicio cale, niciun bucket);
//   * clientul nu trimite NICIO cale / bucket; răspunsul: { ok, stare, poza_id, cale } (calea finală, pentru Probe; id-ul pozei, pentru observație);
//   * comutatorul POZE_UPLOAD_ACTIV = 'da' (altfel 503, edge inert); CORS doar pentru originile din POZE_UPLOAD_ORIGINE;
//   * L05: rețea / 5xx / răspuns neașteptat = `necunoscut: true` (clientul reia cu ACEEAȘI cheie); 4xx = refuz sigur;
//   * nimic din fișier nu devine instrucțiune: se citesc doar mărimea, semnătura JPEG și SHA-256; nimic nu se scrie în loguri.

export const BUCKET_INCARCARE = 'poze-incarcare'
export const MARIME_MAXIMA = 5242880
export const CORP_MAXIM = 2048
const RE_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
const RE_SHA = /^[0-9a-f]{64}$/
const ANTETE_PERMISE = 'authorization, x-client-info, apikey, content-type'

function json(status, corp, cors) {
  return new Response(JSON.stringify(corp), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...cors } })
}
export function antetCors(req, env) {
  const permis = (env('POZE_UPLOAD_ORIGINE') || '').split(',').map(s => s.trim()).filter(Boolean)
  const o = req.headers.get('origin') || ''
  return permis.includes(o) ? { 'access-control-allow-origin': o, vary: 'origin', 'access-control-allow-headers': ANTETE_PERMISE,
    'access-control-allow-methods': 'POST, OPTIONS', 'access-control-max-age': '600' } : {}
}

const idValid = x => Number.isSafeInteger(x) && x > 0
const marimeValida = x => Number.isSafeInteger(x) && x >= 1 && x <= MARIME_MAXIMA
// Cererea: EXACT cheile unei forme (nicio cale, niciun bucket, niciun tip MIME de la client: tipul e fix image/jpeg)
export function valideazaCerere(c) {
  if (!c || typeof c !== 'object' || Array.isArray(c)) return null
  const chei = Object.keys(c).sort().join(',')
  if (c.actiune === 'vezi_observatie') return chei === 'actiune,id' && idValid(c.id) ? { actiune: 'vezi_observatie', id: c.id } : null
  if (typeof c.cheie !== 'string' || !RE_UUID.test(c.cheie)) return null
  if (c.actiune === 'confirma' && chei === 'actiune,cheie') return { actiune: 'confirma', cheie: c.cheie }
  if (c.actiune !== 'cere' || !marimeValida(c.marime)) return null
  if (c.tip === 'probe' && chei === 'actiune,calc_id,cheie,marime,tip' && idValid(c.calc_id)) return { actiune: 'cere', tip: 'probe', calc_id: c.calc_id, cheie: c.cheie, marime: c.marime }
  if (c.tip === 'observatie' && chei === 'actiune,cheie,marime,tip') return { actiune: 'cere', tip: 'observatie', calc_id: null, cheie: c.cheie, marime: c.marime }
  return null
}

// Căile întoarse de BD, reverificate aici înaintea oricărei operații service_role (același id de poză peste tot, forma exactă pe tip / entitate)
export function caiAsteptate(d, cerere) {
  if (!d || typeof d !== 'object' || !RE_UUID.test(String(d.poza_id || ''))) return null
  const p = d.poza_id
  const inc = typeof d.cale_incarcare === 'string' ? d.cale_incarcare : null
  let m = inc && /^(probe|observatii)\/([1-9][0-9]{0,18})\/([0-9a-f-]{36})\.jpg$/.exec(inc)
  if (!m || m[3] !== p) return null
  const tip = m[1] === 'probe' ? 'probe' : 'observatie'
  if (cerere?.tip && cerere.tip !== tip) return null
  if (tip === 'probe' && cerere?.calc_id != null && m[2] !== String(cerere.calc_id)) return null
  const rez = { tip, entitate: m[2], poza_id: p, cale_incarcare: inc }
  if (d.cale === undefined && d.bucket === undefined) return rez
  const final = tip === 'probe' ? { bucket: 'probe-citiri', cale: `teren/${m[2]}/${p}.jpg` } : { bucket: 'portal-observatii', cale: `observatii/${m[2]}/${p}.jpg` }
  if (d.bucket !== final.bucket || d.cale !== final.cale) return null
  return { ...rez, ...final }
}

// Calea FINALĂ a unei poze deja confirmate (forma exactă pe tip, bucket-ul tipului, același id de poză)
export function caleFinala(d, cerere) {
  if (!d || typeof d !== 'object' || !RE_UUID.test(String(d.poza_id || '')) || typeof d.cale !== 'string') return null
  const m = /^(teren|observatii)\/([1-9][0-9]{0,18})\/([0-9a-f-]{36})\.jpg$/.exec(d.cale)
  if (!m || m[3] !== d.poza_id) return null
  const tip = m[1] === 'teren' ? 'probe' : 'observatie'
  if (d.bucket !== (tip === 'probe' ? 'probe-citiri' : 'portal-observatii')) return null
  if (cerere?.tip && cerere.tip !== tip) return null
  if (tip === 'probe' && cerere?.calc_id != null && m[2] !== String(cerere.calc_id)) return null
  return { tip, poza_id: d.poza_id, bucket: d.bucket, cale: d.cale }
}

// (Jakarinos r1 P2) STRUCTURA JPEG, nu doar markerii de capăt: SOI; segmentele de antet cu lungimi coerente (în limitele fișierului); un cadru
// SOF (baseline / extins / progresiv, FFC0-FFC2) cu precizia 8 / 12, înălțimea și lățimea 1..LATURA_MAXIMA, 1..4 componente și lungimea exactă
// a segmentului (8 + 3 * componente); apoi SOS (FFDA, antet coerent cu 1..4 componente), date de scanare (cel puțin 1 octet) și EOI (FFD9) la
// final. Limite de resurse: parcurgere liniară, fără decodare. NU e o decodare completă (o bibliotecă de decodare = dependență nouă, DECIZIE):
// respinge orice fișier fără cadru / scanare / dimensiuni, nu garantează că pixelii se decodează.
export const LATURA_MAXIMA = 12000
export function esteJpeg(b) {
  if (!(b instanceof Uint8Array) || b.length < 64 || b[0] !== 0xff || b[1] !== 0xd8 || b[b.length - 2] !== 0xff || b[b.length - 1] !== 0xd9) return false
  let i = 2, cadru = false
  while (i + 4 <= b.length) {
    if (b[i] !== 0xff) return false
    let m = b[i + 1]
    while (m === 0xff && i + 2 < b.length) { i++; m = b[i + 1] }            // octeți de umplere FF
    if (m === 0xd8 || m === 0xd9 || m === 0x01 || (m >= 0xd0 && m <= 0xd7) || m === 0x00) return false   // fără SOI / EOI / RST / TEM în antet
    const lung = (b[i + 2] << 8) | b[i + 3]
    if (lung < 2 || i + 2 + lung > b.length) return false
    const s = i + 4
    if (m >= 0xc0 && m <= 0xc2) {
      const nf = b[s + 5], h = (b[s + 1] << 8) | b[s + 2], w = (b[s + 3] << 8) | b[s + 4]
      if (cadru || (b[s] !== 8 && b[s] !== 12) || h < 1 || w < 1 || h > LATURA_MAXIMA || w > LATURA_MAXIMA || nf < 1 || nf > 4 || lung !== 8 + 3 * nf) return false
      cadru = true
    } else if ((m >= 0xc3 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc)) {
      return false                                                         // alte tipuri de cadru (aritmetic / fără pierderi) nu sunt fotografii de telefon
    } else if (m === 0xda) {
      const ns = b[s]
      if (!cadru || ns < 1 || ns > 4 || lung !== 6 + 2 * ns) return false
      return i + 2 + lung < b.length - 2                                   // cel puțin 1 octet de date de scanare înaintea EOI
    }
    i += 2 + lung
  }
  return false
}

export async function sha256Hex(b, subtle = globalThis.crypto.subtle) {
  const h = new Uint8Array(await subtle.digest('SHA-256', b))
  return Array.from(h, x => x.toString(16).padStart(2, '0')).join('')
}

// storage-js: „obiectul există deja” (409 / Duplicate / already exists); orice altă eroare = necunoscut
export function esteDuplicat(e) {
  if (!e || typeof e !== 'object') return false
  return String(e.statusCode ?? '') === '409' || e.status === 409 || /^Duplicate$/i.test(String(e.error ?? '')) || /already exists/i.test(String(e.message ?? ''))
}

// eroarea RPC -> HTTP (L18: fără drept ≠ date greșite ≠ inexistent ≠ conflict ≠ neactivat ≠ eroare). `necunoscut` = nu știm dacă s-a scris.
const CODURI_POZE = /^(POZE|PORTAL)_[A-Z_]+$/
export function dinEroareRpc(e) {
  const cod = String(e?.code || '')
  const mesaj = CODURI_POZE.test(String(e?.message || '')) ? String(e.message) : null
  const extra = mesaj === 'POZE_RESPINSA' && typeof e?.details === 'string' && /^[a-z]{1,20}$/.test(e.details) ? { motiv: e.details } : {}
  if (cod === '42501') return { status: 403, corp: { ok: false, eroare: 'POZE_ACCES_REFUZAT' } }
  if (cod === 'PT400') return { status: 400, corp: { ok: false, eroare: mesaj || 'POZE_CERERE_INVALIDA' } }
  if (cod === 'PT404') return { status: 404, corp: { ok: false, eroare: mesaj || 'POZE_NEGASITA' } }
  // (Jakarinos r1 P1) POZE_STARE nu dovedește că încercarea poate fi abandonată (starea s-a schimbat concurent): necunoscut, aceeași cheie
  if (cod === 'PT409' && mesaj === 'POZE_STARE') return { status: 409, corp: { ok: false, eroare: mesaj, necunoscut: true } }
  if (cod === 'PT409') return { status: 409, corp: { ok: false, eroare: mesaj || 'POZE_CONFLICT', ...extra } }
  if (cod === 'PT412') return { status: 412, corp: { ok: false, eroare: mesaj || 'POZE_NEINCARCATA', necunoscut: true } }
  if (cod === 'PT413') return { status: 413, corp: { ok: false, eroare: 'POZE_MARIME' } }
  if (cod === 'PT429') return { status: 429, corp: { ok: false, eroare: 'POZE_LIMITA' } }
  if (cod === 'PGRST202' || cod === '42883') return { status: 503, corp: { ok: false, eroare: 'POZE_NEACTIVAT' } }
  return { status: 500, corp: { ok: false, eroare: 'POZE_EROARE', necunoscut: true } }
}
const NECUNOSCUT = (status = 502) => ({ status, corp: { ok: false, eroare: 'POZE_EROARE', necunoscut: true } })
const apelSigur = async f => { try { return await f() } catch (e) { return { data: null, error: { code: 'RETEA', message: String(e?.message || e) } } } }
const raspunsGata = c => ({ status: 200, corp: { ok: true, stare: 'confirmat', poza_id: c.poza_id, cale: c.cale } })

// Închiderea unei cereri respinse: încheierea scrisă ÎNTÂI (service_role), abia apoi ștergerea obiectului de așteptare (best-effort)
async function respinge(server, cerere, c, motiv) {
  const r = await apelSigur(() => server.rpc('fn_poze_upload_incheie', { p_cheie: cerere.cheie, p_rezultat: 'respins', p_motiv: motiv, p_sha256: null }))
  if (r.error) return r.error.code === 'RETEA' ? NECUNOSCUT() : dinEroareRpc(r.error)
  // (Jakarinos r1 P2) ștergerea DOAR după o încheiere dovedită: aceeași poză, starea respins, motivul cerut; altfel necunoscut, nimic șters
  if (r.data?.stare !== 'respins' || r.data.motiv !== motiv || r.data.poza_id !== c.poza_id) return NECUNOSCUT(500)
  try { await server.sterge(BUCKET_INCARCARE, c.cale_incarcare) } catch { /* rămâne în așteptare; politica restrictivă îl ține închis */ }
  return { status: 422, corp: { ok: false, eroare: 'POZE_RESPINSA', motiv } }
}

async function cere(cerere, utilizator, server) {
  const r = await apelSigur(() => utilizator.rpc('fn_poze_upload_cere', { p_tip: cerere.tip, p_calc_id: cerere.calc_id, p_cheie: cerere.cheie, p_marime: cerere.marime }))
  if (r.error) return r.error.code === 'RETEA' ? NECUNOSCUT() : dinEroareRpc(r.error)
  const d = r.data
  if (d?.stare === 'confirmat') {
    const c = caleFinala(d, cerere)
    return c ? raspunsGata(c) : NECUNOSCUT(500)
  }
  // (Jakarinos r1 P1) obiectul de așteptare a ajuns deja (răspunsul urcării pierdut): fără URL nou; clientul trece la confirmare
  if (d?.stare === 'incarcat') {
    const c = d.bucket_incarcare === BUCKET_INCARCARE ? caiAsteptate({ poza_id: d.poza_id, cale_incarcare: d.cale_incarcare }, cerere) : null
    return c ? { status: 200, corp: { ok: true, stare: 'incarcat', poza_id: c.poza_id } } : NECUNOSCUT(500)
  }
  if (d?.stare !== 'emis' || d.bucket_incarcare !== BUCKET_INCARCARE || d.marime !== cerere.marime || typeof d.expira_la !== 'string') return NECUNOSCUT(500)
  const c = caiAsteptate({ poza_id: d.poza_id, cale_incarcare: d.cale_incarcare }, cerere)
  if (!c) return NECUNOSCUT(500)
  let s
  try { s = await server.semneaza(BUCKET_INCARCARE, c.cale_incarcare) } catch (e) { s = { data: null, error: e } }
  if (s?.error || typeof s?.data?.token !== 'string' || !s.data.token) return NECUNOSCUT()
  return { status: 200, corp: { ok: true, stare: 'emis', poza_id: c.poza_id, bucket: BUCKET_INCARCARE, cale: c.cale_incarcare, token: s.data.token, expira_la: d.expira_la } }
}

async function confirma(cerere, utilizator, server) {
  const r = await apelSigur(() => utilizator.rpc('fn_poze_upload_verifica', { p_cheie: cerere.cheie }))
  if (r.error) return r.error.code === 'RETEA' ? NECUNOSCUT() : dinEroareRpc(r.error)
  const d = r.data
  if (d?.stare === 'confirmat') {
    const c = caleFinala(d, null)
    return c ? raspunsGata(c) : NECUNOSCUT(500)
  }
  if (d?.stare === 'de_respins') {
    const c = caiAsteptate({ poza_id: d.poza_id, cale_incarcare: d.cale_incarcare }, null)
    if (!c || d.bucket_incarcare !== BUCKET_INCARCARE || !['expirat', 'marime', 'tip'].includes(d.motiv)) return NECUNOSCUT(500)
    return respinge(server, cerere, c, d.motiv)
  }
  if (d?.stare !== 'de_verificat' || d.bucket_incarcare !== BUCKET_INCARCARE || !marimeValida(d.marime)) return NECUNOSCUT(500)
  const c = caiAsteptate(d, null)
  if (!c?.cale) return NECUNOSCUT(500)
  // octeții de așteptare: mărimea reală = cea cerută, semnătura JPEG
  let o
  try { o = await server.descarca(BUCKET_INCARCARE, c.cale_incarcare) } catch (e) { o = { data: null, error: e } }
  if (o?.error || !(o?.data instanceof Uint8Array)) return NECUNOSCUT()
  const octeti = o.data
  // BD-ul a confirmat deja mărimea obiectului (metadata = cea declarată): o lungime citită diferită e o citire incompletă / ambiguă (L05),
  // NU o respingere definitivă -> necunoscut (se reia, aceeași cheie)
  if (octeti.length !== d.marime || octeti.length > MARIME_MAXIMA) return NECUNOSCUT()
  if (!esteJpeg(octeti)) return respinge(server, cerere, c, 'continut')
  const sha = await sha256Hex(octeti)
  // copia pe calea FINALĂ, fără suprascriere; un obiect deja existent (reluare) e acceptat DOAR cu aceiași octeți
  let u
  try { u = await server.urca(c.bucket, c.cale, octeti) } catch (e) { u = { error: e } }
  if (u?.exista) {
    let f
    try { f = await server.descarca(c.bucket, c.cale) } catch (e) { f = { data: null, error: e } }
    if (f?.error || !(f?.data instanceof Uint8Array)) return NECUNOSCUT()
    if (await sha256Hex(f.data) !== sha) return { status: 409, corp: { ok: false, eroare: 'POZE_FINAL_DIFERIT' } }
  } else if (u?.error) {
    return NECUNOSCUT()
  }
  const inc = await apelSigur(() => server.rpc('fn_poze_upload_incheie', { p_cheie: cerere.cheie, p_rezultat: 'confirmat', p_motiv: null, p_sha256: sha }))
  if (inc.error) return inc.error.code === 'RETEA' ? NECUNOSCUT() : dinEroareRpc(inc.error)
  if (inc.data?.stare !== 'confirmat' || inc.data.cale !== c.cale || inc.data.poza_id !== c.poza_id) return NECUNOSCUT(500)
  try { await server.sterge(BUCKET_INCARCARE, c.cale_incarcare) } catch { /* best-effort: încheierea e deja scrisă */ }
  return raspunsGata(c)
}

// ── Citirea pozei unei observații (HR -> Observații, „Vezi poza”; 22.12.2026) ──────────────────────────────────────────────────────
export const BUCKET_OBSERVATII = 'portal-observatii'
export const DURATA_CITIRE = 300                                           // secunde: URL-ul semnat de descărcare expiră după 5 minute
const RE_POZA_OBS = /^observatii\/([1-9][0-9]{0,18})\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\.jpg$/

// Rândul citit CA UTILIZATORUL -> calea pozei, doar în forma CHECK-ului tabelului (portal_observatii_poza_ck: fișa rândului) și doar pentru
// id-ul cerut. { cale } | { fara: true } (rândul nu are poză) | null (răspuns incoerent: nimic semnat)
export function pozaDinRand(r, id) {
  if (!r || typeof r !== 'object' || Array.isArray(r) || r.id !== id || !idValid(r.employee_id)) return null
  if (r.poza_path === null) return { fara: true }
  const m = typeof r.poza_path === 'string' ? RE_POZA_OBS.exec(r.poza_path) : null
  return m && m[1] === String(r.employee_id) ? { cale: r.poza_path } : null
}

// URL-ul semnat întors de Storage: originea proiectului, calea de semnare EXACT pe bucket-ul și calea cerute, cu token; altfel nimic trimis
export function urlCitireValid(url, cale, baza) {
  let u, b
  try { u = new URL(String(url)); b = new URL(String(baza)) } catch { return false }
  return u.origin === b.origin && u.pathname === `/storage/v1/object/sign/${BUCKET_OBSERVATII}/${cale}` && !!u.searchParams.get('token') && !u.hash
}

// storage-js: „obiectul nu există” (404 / not_found / Object not found)
export function esteLipsa(e) {
  if (!e || typeof e !== 'object') return false
  return String(e.statusCode ?? '') === '404' || e.status === 404 || /^not_found$/i.test(String(e.error ?? '')) || /not found/i.test(String(e.message ?? ''))
}

// eroarea unei citiri (RPC / PostgREST) -> HTTP: fără drept = 403; funcția lipsă = 503; restul = 502 (citire: se poate relua fără risc)
function eroareCitire(e) {
  const cod = String(e?.code || '')
  if (cod === '42501') return { status: 403, corp: { ok: false, eroare: 'POZE_ACCES_REFUZAT' } }
  if (cod === 'PGRST202' || cod === '42883') return { status: 503, corp: { ok: false, eroare: 'POZE_NEACTIVAT' } }
  return { status: 502, corp: { ok: false, eroare: 'POZE_EROARE' } }
}

async function veziObservatie(cerere, utilizator, server, env) {
  // 1. rolul, verificat în cod cu predicatul HR din BD (o singură definiție, L19): doar `true` trece (false / null / altceva = refuz)
  const h = await apelSigur(() => utilizator.rpc('fn_concediu_este_hr', {}))
  if (h.error) return eroareCitire(h.error)
  if (h.data !== true) return { status: 403, corp: { ok: false, eroare: 'POZE_ACCES_REFUZAT' } }
  // 2. rândul, citit CA UTILIZATORUL: RLS (aceeași regulă) decide dacă îl vede; inexistent = nevăzut = același răspuns
  const r = await apelSigur(() => utilizator.citesteObservatie(cerere.id))
  if (r.error) return eroareCitire(r.error)
  if (r.data == null) return { status: 404, corp: { ok: false, eroare: 'POZE_NEGASITA' } }
  const p = pozaDinRand(r.data, cerere.id)
  if (!p) return { status: 500, corp: { ok: false, eroare: 'POZE_EROARE' } }
  if (p.fara) return { status: 404, corp: { ok: false, eroare: 'POZE_FARA_POZA' } }
  // 3. URL semnat de DESCĂRCARE (service_role), scurt, DOAR pe calea rândului
  let s
  try { s = await server.semneazaCitire(BUCKET_OBSERVATII, p.cale, DURATA_CITIRE) } catch (e) { s = { data: null, error: e } }
  if (s?.error) return esteLipsa(s.error) ? { status: 404, corp: { ok: false, eroare: 'POZE_FISIER_LIPSA' } } : { status: 502, corp: { ok: false, eroare: 'POZE_EROARE' } }
  const url = s?.data?.signedUrl
  if (!urlCitireValid(url, p.cale, env('SUPABASE_URL'))) return { status: 500, corp: { ok: false, eroare: 'POZE_EROARE' } }
  return { status: 200, corp: { ok: true, url, expira_in: DURATA_CITIRE } }
}

/**
 * Handler-ul edge-ului. deps = {
 *   env: k => valoare,
 *   caUtilizator: authorization => { rpc(nume, argumente), citesteObservatie(id) -> { data: { id, employee_id, poza_path } | null, error } }
 *                 (cheia anon + JWT-ul cererii: auth.uid() = utilizatorul; citirea trece prin RLS),
 *   server: { rpc(nume, argumente), semneaza(bucket, cale), descarca(bucket, cale) -> { data: Uint8Array, error }, urca(bucket, cale, octeti)
 *             -> { error, exista }, sterge(bucket, cale), semneazaCitire(bucket, cale, secunde) -> { data: { signedUrl }, error } }   (service_role)
 * }
 */
export async function trateaza(req, deps) {
  const { env } = deps
  const cors = antetCors(req, env)
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors })
  if (req.method !== 'POST') return json(405, { ok: false, eroare: 'POZE_METODA' }, cors)
  if (env('POZE_UPLOAD_ACTIV') !== 'da') return json(503, { ok: false, eroare: 'POZE_INACTIV' }, cors)
  const auth = req.headers.get('authorization') || ''
  if (!/^Bearer [A-Za-z0-9._~+/=-]+$/.test(auth)) return json(401, { ok: false, eroare: 'POZE_FARA_SESIUNE' }, cors)
  let corp
  try {
    const text = await req.text()
    if (text.length > CORP_MAXIM) return json(400, { ok: false, eroare: 'POZE_CERERE_INVALIDA' }, cors)
    corp = JSON.parse(text)
  } catch { return json(400, { ok: false, eroare: 'POZE_CERERE_INVALIDA' }, cors) }
  const cerere = valideazaCerere(corp)
  if (!cerere) return json(400, { ok: false, eroare: 'POZE_CERERE_INVALIDA' }, cors)
  try {
    const utilizator = deps.caUtilizator(auth)
    const r = cerere.actiune === 'vezi_observatie' ? await veziObservatie(cerere, utilizator, deps.server, env)
      : cerere.actiune === 'cere' ? await cere(cerere, utilizator, deps.server) : await confirma(cerere, utilizator, deps.server)
    return json(r.status, r.corp, cors)
  } catch {
    return json(500, { ok: false, eroare: 'POZE_EROARE', necunoscut: true }, cors)
  }
}
