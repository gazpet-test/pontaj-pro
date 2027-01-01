// Tichetele de șantier pe lucrare (Execuție → fila „📈 Dashboard” + televizorul). Logica fără React: etichete, validare, clasificarea
// răspunsurilor, apelurile RPC (migrarea 20270401a, contractul în docs/executie/TICHETE_PROIECT.md).
// Drepturile le verifică SERVERUL (RPC SECURITY DEFINER + RLS); ecranul doar ascunde butoanele pe care serverul oricum le-ar refuza.
// Până la instalarea migrării: funcțiile / tabelul lipsesc → cardul și slide-ul stau ascunse (nu eroare).
// L04 / L05: deschiderea și comentariul trimit o cheie UUID generată o dată pe intenție și REFOLOSITĂ la reluare; rețea / 5xx = „necunoscut”
// (nu se știe dacă a ajuns), doar un refuz 4xx cu cod e „refuz” cert. Modificare / închidere / redeschidere = CAS pe versiune (o reluare după
// „necunoscut” nu poate scrie de două ori: versiunea s-a mișcat → TICHET_VERSIUNE).

export const BUCKET = 'executie-tichete'
export const MARIME_MAXIMA = 10485760
export const TIPURI = [
  ['drum_blocat', 'Drum blocat / inundat'], ['defrisare', 'Defrișare urgentă'], ['lipsa_material', 'Lipsă material / transport'],
  ['utilaj_defect', 'Utilaj defect'], ['altul', 'Altul'],
]
export const ETICHETA_TIP = Object.fromEntries(TIPURI)
export const ETICHETA_STARE = { deschis: 'deschis', in_lucru: 'în lucru', inchis: 'închis' }
export const ETICHETA_URGENTA = { urgenta: 'urgentă', normala: 'normală' }
export const ETICHETA_ROL = { poza: 'poză', dovada: 'dovadă' }
const ETICHETA_CAMP = {
  tip: 'tipul', titlu: 'titlul', descriere: 'descrierea', urgenta: 'urgența', termen: 'termenul', responsabil_employee_id: 'responsabilul',
  tronson_id: 'tronsonul', stare: 'starea', inchidere_explicatie: 'explicația închiderii', inchidere_dovezi: 'dovezile', redeschidere_motiv: 'motivul redeschiderii',
  nr_redeschideri: 'redeschiderile',
}
export const ETICHETA_ACTIUNE = { deschis: 'a deschis tichetul', modificat: 'a modificat', stare: 'a schimbat starea', inchis: 'a închis tichetul',
  redeschis: 'a redeschis tichetul', atasament: 'a atașat' }

// ---- Lipsa migrării: funcția / tabelul nu există încă în BD → ascuns, nu eroare ----
// PGRST202 = funcție negăsită (PostgREST), PGRST205 = tabel negăsit, 42883 / 42P01 = aceleași în Postgres
const COD_LIPSA = new Set(['PGRST202', 'PGRST205', '42883', '42P01'])
export const esteLipsa = e => !!e && COD_LIPSA.has(String(e.code || ''))

// ---- Clasificarea unui răspuns de RPC ----
// { stare: 'ok', date } | { stare: 'lipsa' } | { stare: 'refuz', cod, mesaj, http } | { stare: 'necunoscut', mesaj }
// refuz = codul stabil din HINT (TICHET_*) sau un cod 4xx cert; restul (rețea, 5xx, timeout, răspuns fără cod) = necunoscut.
export const MESAJ_NECUNOSCUT = 'Nu știm dacă s-a salvat (legătură slabă sau serverul nu a răspuns).'
export function clasifica({ data, error } = {}) {
  if (!error) return { stare: 'ok', date: data }
  if (esteLipsa(error)) return { stare: 'lipsa' }
  const hint = typeof error.hint === 'string' ? error.hint : ''
  const cod = String(error.code || '')
  if (/^TICHET_[A-Z_]+$/.test(hint)) return { stare: 'refuz', cod: hint, mesaj: error.message || hint, http: cod }
  // 42501 fără codul nostru: dreptul s-a verificat înaintea oricărei scrieri → refuz cert; PT4xx / 22xxx / 23xxx = refuz cert al cererii
  if (cod === '42501' || /^PT4\d\d$/.test(cod) || /^2[23][0-9A-Z]{3}$/.test(cod)) return { stare: 'refuz', cod, mesaj: error.message || 'Cererea a fost refuzată.', http: cod }
  return { stare: 'necunoscut', mesaj: MESAJ_NECUNOSCUT }
}
async function rpc(client, nume, args) {
  try { return clasifica(await client.rpc(nume, args)) } catch { return { stare: 'necunoscut', mesaj: MESAJ_NECUNOSCUT } }
}

// ---- Textul scris de om, în forma pe care o cere serverul ----
// titlul: un rând, un singur spațiu între cuvinte, fără caractere de control, 1..120
export function curataTitlu(s) {
  return String(s ?? '').replace(/[\u0000-\u001f\u007f-\u009f]/g, ' ').replace(/\s+/g, ' ').trim()
}
// textele lungi: spațiul alb de la capete tăiat; caracterele de control (în afară de tab / rând nou) scoase; gol = null
export function curataText(s) {
  const t = String(s ?? '').replace(/\r\n?/g, '\n').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f]/g, '').trim()
  return t || null
}
const lungime = s => [...String(s ?? '')].length
const RE_ZI = /^\d{4}-\d{2}-\d{2}$/
export function ziValida(z) {
  if (!RE_ZI.test(String(z || ''))) return false
  const d = new Date(`${z}T12:00:00Z`)
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === z
}

// Formularul (deschidere / modificare) → { ok, erori: { camp: mesaj }, date } cu valorile curățate
export function valideazaFormular(f) {
  const erori = {}
  const titlu = curataTitlu(f?.titlu)
  const descriere = curataText(f?.descriere)
  if (!ETICHETA_TIP[f?.tip]) erori.tip = 'Alege tipul.'
  if (!titlu) erori.titlu = 'Scrie un titlu scurt.'
  else if (lungime(titlu) > 120) erori.titlu = 'Titlul are cel mult 120 de caractere.'
  if (descriere && lungime(descriere) > 4000) erori.descriere = 'Descrierea are cel mult 4.000 de caractere.'
  if (!ETICHETA_URGENTA[f?.urgenta]) erori.urgenta = 'Alege urgența.'
  if (f?.termen && !ziValida(f.termen)) erori.termen = 'Termenul nu e o dată validă.'
  const id = v => (v === '' || v == null ? null : Number(v))
  const resp = id(f?.responsabil_employee_id), tronson = id(f?.tronson_id)
  if (resp != null && !(Number.isSafeInteger(resp) && resp > 0)) erori.responsabil_employee_id = 'Responsabilul nu e valid.'
  if (tronson != null && !(Number.isSafeInteger(tronson) && tronson > 0)) erori.tronson_id = 'Tronsonul nu e valid.'
  const date = { tip: f?.tip, titlu, descriere, urgenta: f?.urgenta, termen: f?.termen || null, responsabil_employee_id: resp, tronson_id: tronson }
  return { ok: !Object.keys(erori).length, erori, date }
}
// cererea de deschidere (cheile exacte acceptate de server)
export function cerereDeschidere(proiectId, date) {
  return { proiect_id: Number(proiectId), tip: date.tip, titlu: date.titlu, descriere: date.descriere, urgenta: date.urgenta, termen: date.termen,
    responsabil_employee_id: date.responsabil_employee_id, tronson_id: date.tronson_id }
}
// cererea de modificare: DOAR câmpurile schimbate față de tichetul citit (gol = nimic de trimis)
export function cerereModificare(tichet, date) {
  const out = {}
  for (const k of ['tip', 'titlu', 'descriere', 'urgenta', 'termen', 'responsabil_employee_id', 'tronson_id']) {
    const vechi = tichet?.[k] ?? null, nou = date[k] ?? null
    if (String(vechi ?? '') !== String(nou ?? '')) out[k] = nou
  }
  return out
}
// Conflict la modificare (#1569 r1, P2): câmpurile schimbate pe server între BAZA formularului (tichetul citit la deschiderea lui) și tichetul
// recitit. Include starea (nu e în formular, dar o schimbare de stare e tot o schimbare de care omul trebuie să afle).
export const CAMPURI_CONFLICT = ['tip', 'titlu', 'descriere', 'urgenta', 'termen', 'responsabil_employee_id', 'tronson_id', 'stare']
export const acelasi = (a, b) => String(a ?? '') === String(b ?? '')
export function diferenteTichet(baza, nou) {
  return CAMPURI_CONFLICT.filter(k => !acelasi(baza?.[k], nou?.[k]))
}
// „Modificarea mea a ajuns deja” (ex. după un „nu știm”): tot ce s-a schimbat pe server e în cererea mea și are valoarea mea
export function cerereDejaAplicata(cerere, baza, nou) {
  const sch = diferenteTichet(baza, nou)
  return Object.keys(cerere).length > 0 && sch.every(k => Object.hasOwn(cerere, k)) && Object.keys(cerere).every(k => acelasi(nou?.[k], cerere[k]))
}
export const numeCamp = k => ETICHETA_CAMP[k] || k
// valoarea unui câmp al tichetului, în cuvinte (responsabilul / tronsonul: numele / codul citit de server)
export function valoareCamp(k, t) {
  const v = t?.[k]
  if (k === 'responsabil_employee_id') return v == null || v === '' ? '—' : (t?.responsabil_nume || `#${v}`)
  if (k === 'tronson_id') return v == null || v === '' ? 'toată lucrarea' : (t?.tronson_cod || `#${v}`)
  if (k === 'titlu' || k === 'descriere') return v == null || v === '' ? '—' : `„${String(v).length > 80 ? `${String(v).slice(0, 80)}…` : v}”`
  return valoare(k, v) ?? String(v)
}
export const formularDinTichet = t => ({
  tip: t?.tip || '', titlu: t?.titlu || '', descriere: t?.descriere || '', urgenta: t?.urgenta || 'normala', termen: t?.termen || '',
  responsabil_employee_id: t?.responsabil_employee_id ?? '', tronson_id: t?.tronson_id ?? '',
})
export const FORMULAR_GOL = { tip: '', titlu: '', descriere: '', urgenta: 'normala', termen: '', responsabil_employee_id: '', tronson_id: '' }

export const uuidNou = () => globalThis.crypto.randomUUID()
// calea fișierului în bucket: <proiect>/<tichet>/<uuid>.jpg|pdf (aceeași formă ca fn_executie_tichet_cale_ok)
export function caleFisier(proiectId, tichetId, uuid, ext) {
  if (!/^[1-9]\d{0,17}$/.test(String(proiectId)) || !/^[1-9]\d{0,17}$/.test(String(tichetId))) throw new Error('Tichetul nu e valid.')
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(uuid)) throw new Error('Cheia fișierului nu e validă.')
  if (ext !== 'jpg' && ext !== 'pdf') throw new Error('Se pot atașa doar poze sau PDF.')
  return `${proiectId}/${tichetId}/${uuid}.${ext}`
}

// ---- Apelurile (toate prin RPC; identitatea o ia serverul din sesiune) ----
export const citesteLista = (client, proiectId) => rpc(client, 'fn_executie_tichete_lista', { p_proiect: Number(proiectId) })
export const citesteDetalii = (client, tichetId) => rpc(client, 'fn_executie_tichet_detalii', { p_tichet: Number(tichetId) })
export const deschide = (client, cheie, cerere) => rpc(client, 'fn_executie_tichet_deschide', { p_cheie: cheie, p_date: cerere })
export const modifica = (client, tichetId, versiune, cerere) => rpc(client, 'fn_executie_tichet_modifica', { p_tichet: Number(tichetId), p_versiune: versiune, p_date: cerere })
export const inchide = (client, tichetId, versiune, explicatie) => rpc(client, 'fn_executie_tichet_inchide', { p_tichet: Number(tichetId), p_versiune: versiune, p_explicatie: explicatie })
export const redeschide = (client, tichetId, versiune, motiv) => rpc(client, 'fn_executie_tichet_redeschide', { p_tichet: Number(tichetId), p_versiune: versiune, p_motiv: motiv })
export const comenteaza = (client, tichetId, cheie, text) => rpc(client, 'fn_executie_tichet_comenteaza', { p_tichet: Number(tichetId), p_cheie: cheie, p_text: text })
export const ataseaza = (client, tichetId, cale, numeFisier, rol) => rpc(client, 'fn_executie_tichet_ataseaza', { p_tichet: Number(tichetId), p_cale: cale, p_nume_fisier: numeFisier, p_rol: rol })

// Urcarea unui fișier pe calea lui (fără suprascriere) + înregistrarea lui la tichet. Același uuid la reluare: „există deja” = o încercare
// anterioară a ajuns (se trece la înregistrare; serverul verifică proprietarul, tipul și mărimea din Storage, nu ce spune ecranul).
// blob = poza deja comprimată (JPEG) sau PDF-ul. Rezultat: ca clasifica(); { stare: 'ok' } la înregistrare reușită.
export async function urcaSiAtaseaza(client, { proiectId, tichetId, uuid, blob, ext, numeFisier, rol }) {
  const cale = caleFisier(proiectId, tichetId, uuid, ext)
  const tip = ext === 'jpg' ? 'image/jpeg' : 'application/pdf'
  if (!blob || !(blob.size > 0)) return { stare: 'refuz', cod: 'TICHET_FISIER_MARIME', mesaj: 'Fișierul e gol.' }
  if (blob.size > MARIME_MAXIMA) return { stare: 'refuz', cod: 'TICHET_FISIER_MARIME', mesaj: 'Fișierul depășește 10 MB.' }
  let up
  try { up = await client.storage.from(BUCKET).upload(cale, blob, { contentType: tip, upsert: false }) } catch { return { stare: 'necunoscut', mesaj: 'Nu știm dacă fișierul a ajuns. Apasă din nou: nu se dublează.' } }
  if (up?.error) {
    const st = Number(up.error.statusCode ?? up.error.status)
    const exista = st === 409 || /already exists|duplicate/i.test(String(up.error.message || ''))
    if (!exista) {
      if (st >= 400 && st < 500) return { stare: 'refuz', cod: `STORAGE_${st}`, mesaj: 'Fișierul nu a fost primit (nu ai drept sau fișierul nu e acceptat).' }
      return { stare: 'necunoscut', mesaj: 'Nu știm dacă fișierul a ajuns. Apasă din nou: nu se dublează.' }
    }
  }
  return ataseaza(client, tichetId, cale, numeFisier, rol)
}

// link de deschidere pentru un atașament (2 minute), cu dreptul de citire al tichetului (politica Storage)
export async function linkAtasament(client, cale) {
  const { data, error } = await client.storage.from(BUCKET).createSignedUrl(cale, 120)
  if (error || !data?.signedUrl) throw new Error('Fișierul nu se poate deschide acum.')
  return data.signedUrl
}

// ---- Lista afișată ----
export function imparteLista(tichete) {
  const l = Array.isArray(tichete) ? tichete : []
  return { deschise: l.filter(t => t.stare !== 'inchis'), inchise: l.filter(t => t.stare === 'inchis') }
}
// termenul față de azi: 'depasit' / 'azi' / null
export function stareTermen(termen, azi) {
  if (!termen || !azi) return null
  return termen < azi ? 'depasit' : termen === azi ? 'azi' : null
}
// un rând de istoric în cuvinte (fără id-uri: valorile de tip / stare / urgență / date se traduc, restul se spune doar „schimbat”)
const fmtZi = z => (z ? `${String(z).slice(8, 10)}.${String(z).slice(5, 7)}.${String(z).slice(0, 4)}` : '—')
function valoare(k, v) {
  if (v == null || v === '') return '—'
  if (k === 'tip') return ETICHETA_TIP[v] || String(v)
  if (k === 'stare') return ETICHETA_STARE[v] || String(v)
  if (k === 'urgenta') return ETICHETA_URGENTA[v] || String(v)
  if (k === 'termen') return fmtZi(v)
  return null
}
export function textIstoric(h) {
  const act = ETICHETA_ACTIUNE[h?.actiune] || 'a schimbat'
  const d = h?.detalii && typeof h.detalii === 'object' ? h.detalii : {}
  if (h?.actiune === 'atasament') return `${act} ${d.rol === 'dovada' ? 'o dovadă' : 'o poză'}: ${d.nume_fisier || 'fișier'}`
  if (h?.actiune === 'deschis') return act
  const parti = Object.entries(d).filter(([k]) => ETICHETA_CAMP[k]).map(([k, v]) => {
    const [a, b] = Array.isArray(v) ? v : [null, v]
    const va = valoare(k, a), vb = valoare(k, b)
    return va != null && vb != null ? `${ETICHETA_CAMP[k]} (${va} → ${vb})` : ETICHETA_CAMP[k]
  })
  return parti.length ? `${act}: ${parti.join(', ')}` : act
}

// ---- Televizorul: DOAR numărul de urgențe deschise + tipul, tronsonul și termenul fiecăreia ----
// Textul scris de om (titlu, descriere) și numele NU ajung pe televizor (review #1569 r1: un titlu poate conține un nume): nici nu se citesc.
// Citire directă din tabel (RLS = dreptul de citire pe proiect); tabelul lipsă = { instalat: false } (slide-ul nu apare).
// Tronsonul: codul din executie_tronsoane (aceeași lucrare), citit doar pentru tronsoanele urgențelor.
export const URGENTE_PE_TV = 6
const FELIE_IN = 100
export async function citesteUrgenteTv(client, proiectId, toateKeyset) {
  try {
    const r = await toateKeyset(dupa => {
      let x = client.from('executie_tichete').select('id,tip,tronson_id,termen').eq('proiect_id', proiectId).eq('urgenta', 'urgenta').in('stare', ['deschis', 'in_lucru'])
      if (dupa != null) x = x.gt('id', dupa)
      return x
    }, 'tichete')
    const ids = [...new Set(r.map(t => t.tronson_id).filter(v => v != null))]
    const cod = new Map()
    for (let i = 0; i < ids.length; i += FELIE_IN) {
      const { data, error } = await client.from('executie_tronsoane').select('id,cod').eq('proiect_id', proiectId).in('id', ids.slice(i, i + FELIE_IN))
      if (error) throw error
      for (const t of data || []) cod.set(String(t.id), t.cod)
    }
    // ordinea pe ecran: termenul cel mai apropiat întâi, fără termen la final; apoi cel mai vechi tichet
    const urgente = r.map(t => ({ id: t.id, tip: t.tip, tronson: t.tronson_id == null ? null : (cod.get(String(t.tronson_id)) ?? 'tronson necunoscut'), termen: t.termen || null }))
      .sort((a, b) => (a.termen === b.termen ? a.id - b.id : a.termen == null ? 1 : b.termen == null ? -1 : a.termen < b.termen ? -1 : 1))
      .map(({ tip, tronson, termen }) => ({ tip, tronson, termen }))
    return { instalat: true, nr: r.length, urgente }
  } catch (e) {
    if (esteLipsa(e)) return { instalat: false, nr: 0, urgente: [] }
    throw e
  }
}
// un rând pe televizor: „Drum blocat / inundat - T5 - până mâine” (azi = ziua României a ecranului, 'YYYY-MM-DD')
export function textUrgentaTv(u, azi) {
  const tip = ETICHETA_TIP[u?.tip] || 'Urgență'
  const tronson = u?.tronson != null ? String(u.tronson) : 'toată lucrarea'
  return `${tip} - ${tronson} - ${textTermenTv(u?.termen, azi)}`
}
const adunaZi = (zi, n) => { const t = Date.parse(`${zi}T00:00:00Z`); return Number.isFinite(t) ? new Date(t + n * 86400000).toISOString().slice(0, 10) : null }
export function textTermenTv(termen, azi) {
  if (!termen || !ziValida(termen)) return 'fără termen'
  const zz = `${termen.slice(8, 10)}.${termen.slice(5, 7)}`
  if (!azi || !ziValida(azi)) return `până la ${zz}`
  if (termen < azi) return `termen depășit (${zz})`
  if (termen === azi) return 'până azi'
  if (termen === adunaZi(azi, 1)) return 'până mâine'
  return `până la ${zz}`
}
