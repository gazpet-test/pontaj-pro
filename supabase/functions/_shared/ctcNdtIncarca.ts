// Logica pură a edge fn ctc-ndt-incarca (decizia owner-ului 07.12.2026, migrarea 20270212a) — testată în
// supabase/functions/_shared/ctcNdtIncarca_test.ts (Deno) și src/ctcNdtIncarcare.test.js (vitest). Cererea, fișierul, maparea erorilor RPC pe
// coduri HTTP și decizia completă (trateazaIncarcare, cu RPC-ul și urcarea primite din index.ts); nimic aici nu citește sau scrie singur.
//
// Pașii (L02 / L09): (1) cererea și fișierul validate aici, fără niciun apel; (2) fn_ndt_aut_rezerva CU JWT-UL UTILIZATORULUI — dreptul de
// scriere CTC, datele, ținta și calea parteneri/<firmă>/ndt/<cheie>.pdf se decid în BD; (3) DOAR după rezervare, urcarea cu service_role pe
// EXACT calea întoarsă (reverificată aici, bucket fix 'ofertare', tip application/pdf); (4) fn_ndt_aut_finalizeaza, tot cu JWT-ul
// utilizatorului: scrie rândul atomic doar dacă obiectul există, e PDF și are mărimea rezervată. Nimic nu se șterge (nici la eșec: fișierul
// urcat pentru o rezervare neterminată rămâne, calea lui e în jurnal; L05) și nimic nu se SUPRASCRIE (r2: calea liberă la rezervare, urcare
// fără upsert, la reluare obiectul existent e acceptat doar cu același SHA-256).

export const LIMITA_OCTETI = 20 * 1024 * 1024
export const BUCKET = 'ofertare'
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/
const VERSIUNE = /^[0-9a-f]{32}$/

export type Cerere =
  | { tip: 'nou'; cheie: string; partener_id: number; date: Record<string, unknown> }
  | { tip: 'inlocuieste'; cheie: string; document_id: number; versiune: string }
export type Raspuns = { status: number; corp: Record<string, unknown> }

const idValid = (x: unknown) => typeof x === 'number' && Number.isSafeInteger(x) && x > 0

// cererea (câmpul `cerere` al formularului, JSON): EXACT cheile unei forme — document nou { cheie, partener_id, date } sau fișier înlocuit
// { cheie, document_id, versiune }. Nicio altă cheie (deci nici categorie, nici cale, nici bucket). Forma câmpurilor din `date` o decide BD-ul
// (fn_ndt_aut_date_valide, definiția unică L19); aici doar „e un obiect”.
export function valideazaCerere(c: unknown): { ok: true; cerere: Cerere } | { ok: false; error: string } {
  if (!c || typeof c !== 'object' || Array.isArray(c)) return { ok: false, error: 'Cerere invalidă' }
  const o = c as Record<string, unknown>
  const chei = Object.keys(o).sort().join(',')
  if (typeof o.cheie !== 'string' || !UUID.test(o.cheie)) return { ok: false, error: 'Cheia cererii lipsește sau e invalidă' }
  if (chei === 'cheie,date,partener_id') {
    if (!idValid(o.partener_id)) return { ok: false, error: 'Firma invalidă' }
    if (!o.date || typeof o.date !== 'object' || Array.isArray(o.date)) return { ok: false, error: 'Datele autorizației lipsesc' }
    return { ok: true, cerere: { tip: 'nou', cheie: o.cheie, partener_id: o.partener_id as number, date: o.date as Record<string, unknown> } }
  }
  if (chei === 'cheie,document_id,versiune') {
    if (!idValid(o.document_id)) return { ok: false, error: 'Documentul invalid' }
    if (typeof o.versiune !== 'string' || !VERSIUNE.test(o.versiune)) return { ok: false, error: 'Versiunea documentului lipsește' }
    return { ok: true, cerere: { tip: 'inlocuieste', cheie: o.cheie, document_id: o.document_id as number, versiune: o.versiune } }
  }
  return { ok: false, error: 'Se așteaptă { cheie, partener_id, date } sau { cheie, document_id, versiune }' }
}

// (r3 P2) corpul HTTP citit cu PLAFON de octeți, independent de antetul Content-Length (care poate lipsi sau minți): peste plafon = null
//   (413), fără să mai citească restul. Plafonul = fișierul (20 MiB) + cererea + delimitatorii multipart.
export const PLAFON_CORP = LIMITA_OCTETI + 65536
export const LIMITA_CERERE = 16384
export async function citesteCorpLimitat(corp: ReadableStream<Uint8Array> | null, max = PLAFON_CORP): Promise<Uint8Array | null> {
  if (!corp) return new Uint8Array(0)
  const cititor = corp.getReader()
  const bucati: Uint8Array[] = []
  let total = 0
  for (;;) {
    const { done, value } = await cititor.read()
    if (done) break
    total += value.length
    if (total > max) { try { await cititor.cancel() } catch (_) { /* conexiunea deja închisă */ } return null }
    bucati.push(value)
  }
  const tot = new Uint8Array(total)
  let o = 0
  for (const b of bucati) { tot.set(b, o); o += b.length }
  return tot
}

// semnătura PDF în primii octeți
export const estePdf = (b: Uint8Array) => b.length >= 5 && b[0] === 0x25 && b[1] === 0x50 && b[2] === 0x44 && b[3] === 0x46 && b[4] === 0x2d

export async function sha256Hex(b: Uint8Array): Promise<string> {
  const h = new Uint8Array(await crypto.subtle.digest('SHA-256', new Uint8Array(b)))
  return Array.from(h, x => x.toString(16).padStart(2, '0')).join('')
}

// calea întoarsă de BD trebuie să fie EXACT parteneri/<firmă>/ndt/<cheia cererii>.pdf (la documentul nou: firma cererii); altfel nimic nu se urcă
export function caleAsteptata(cale: unknown, cerere: Cerere): string | null {
  if (typeof cale !== 'string') return null
  const m = /^parteneri\/([1-9][0-9]{0,18})\/ndt\/([0-9a-f-]{36})\.pdf$/.exec(cale)
  if (!m || m[2] !== cerere.cheie) return null
  if (cerere.tip === 'nou' && m[1] !== String(cerere.partener_id)) return null
  return cale
}

// eroarea RPC → HTTP (L18: fără drept ≠ date greșite ≠ inexistent ≠ conflict ≠ neactivat ≠ eroare). `necunoscut` = nu știm dacă s-a scris.
export function statusDinEroareRpc(e: { code?: string; message?: string } | null | undefined): Raspuns {
  const cod = e?.code || ''
  const mesaj = String(e?.message || '').replace(/^ndt: /, '')
  if (cod === '42501') return { status: 403, corp: { error: 'Fără drept de scriere în CTC' } }
  if (cod === '22023') return { status: 400, corp: { error: mesaj || 'Date invalide' } }
  if (cod === 'PT404') return { status: 404, corp: { error: mesaj || 'Inexistent' } }
  if (cod === 'PT409') return { status: 409, corp: { error: mesaj || 'Conflict' } }
  if (cod === 'PT412') return { status: 503, corp: { error: mesaj || 'Fișierul nu a ajuns în stocare', necunoscut: true } }
  if (cod === 'PGRST202' || cod === '42883') return { status: 503, corp: { error: 'Funcția nu e încă activă în baza de date', neactivat: true } }
  return { status: 500, corp: { error: 'Eroare internă', necunoscut: true } }
}

// eroarea de urcare „obiectul există deja” (storage-js: statusCode '409' / „Duplicate” / „already exists”); orice altă eroare = necunoscut
export function esteDuplicat(e: unknown): boolean {
  if (!e || typeof e !== 'object') return false
  const o = e as { statusCode?: unknown; status?: unknown; error?: unknown; message?: unknown }
  return String(o.statusCode ?? '') === '409' || o.status === 409 || /^Duplicate$/i.test(String(o.error ?? '')) || /already exists/i.test(String(o.message ?? ''))
}

export type Fisier ={ type: string; size: number; bytes: () => Promise<Uint8Array> }
export type Dependente = {
  // RPC-urile, chemate CU JWT-UL UTILIZATORULUI (auth.uid() = utilizatorul), nu cu service_role
  rpc: (nume: string, argumente: Record<string, unknown>) => Promise<{ data: unknown; error: { code?: string; message?: string } | null }>
  // urcarea cu service_role, DOAR pe calea rezervată de BD și reverificată aici, FĂRĂ suprascriere (r2): `exista` = obiectul era deja acolo
  urca: (bucket: string, cale: string, octeti: Uint8Array, tip: string) => Promise<{ error: unknown; exista?: boolean }>
  // citirea obiectului deja existent pe calea rezervată (doar la reluare), ca să i se compare SHA-256 cu fișierul cererii
  descarca: (bucket: string, cale: string) => Promise<{ data: Uint8Array | null; error: unknown }>
  // (r3) confirmarea conținutului verificat: RPC fn_ndt_aut_confirma cu service_role (singurul care îl poate chema), după verificare
  confirma: (cheie: string, sha256: string) => Promise<{ data: unknown; error: { code?: string; message?: string } | null }>
}

const rezultat = (d: unknown): Raspuns | null => {
  const r = (d && typeof d === 'object' ? d : {}) as Record<string, unknown>
  if (r.stare === 'aplicat') return { status: 200, corp: { stare: 'aplicat', document_id: r.document_id, repetat: r.repetat === true } }
  if (r.stare === 'abandonat') return { status: 409, corp: { stare: 'abandonat', motiv: r.motiv, error: 'Încărcarea nu s-a putut încheia (' + String(r.motiv) + ')' } }
  return null
}

// decizia completă pentru o cerere deja citită (câmpul `cerere` ca text JSON, fișierul)
export async function trateazaIncarcare(cerereText: unknown, fisier: Fisier | null, dep: Dependente): Promise<Raspuns> {
  if (typeof cerereText !== 'string' || cerereText.length > LIMITA_CERERE) return { status: 400, corp: { error: 'Cererea lipsește sau e prea mare' } }
  let brut: unknown
  try { brut = JSON.parse(cerereText) } catch (_) { return { status: 400, corp: { error: 'Cerere JSON invalidă' } } }
  const v = valideazaCerere(brut)
  if (!v.ok) return { status: 400, corp: { error: v.error } }
  const c = v.cerere
  if (!fisier) return { status: 400, corp: { error: 'Fișierul lipsește' } }
  if (fisier.type !== 'application/pdf') return { status: 415, corp: { error: 'Doar fișiere PDF' } }
  if (!(fisier.size >= 1 && fisier.size <= LIMITA_OCTETI)) return { status: 413, corp: { error: 'Fișierul e gol sau depășește 20 MB' } }
  let octeti: Uint8Array
  try { octeti = await fisier.bytes() } catch (_) { return { status: 400, corp: { error: 'Fișierul nu a putut fi citit' } } }
  if (octeti.length !== fisier.size || octeti.length > LIMITA_OCTETI) return { status: 400, corp: { error: 'Fișierul primit e incomplet' } }
  if (!estePdf(octeti)) return { status: 422, corp: { error: 'Fișierul nu e un PDF valid' } }
  const sha = await sha256Hex(octeti)

  // (2) rezervarea, în BD, ca utilizatorul
  let rez: { data: unknown; error: { code?: string; message?: string } | null }
  try {
    rez = await dep.rpc('fn_ndt_aut_rezerva', {
      p_cheie: c.cheie, p_partener_id: c.tip === 'nou' ? c.partener_id : null, p_document_id: c.tip === 'inlocuieste' ? c.document_id : null,
      p_versiune: c.tip === 'inlocuieste' ? c.versiune : null, p_date: c.tip === 'nou' ? c.date : null, p_sha256: sha, p_marime: octeti.length,
    })
  } catch (_) { return { status: 500, corp: { error: 'Eroare internă', necunoscut: true } } }
  if (rez.error) return statusDinEroareRpc(rez.error)
  const gata = rezultat(rez.data)
  if (gata) return gata
  const r = (rez.data && typeof rez.data === 'object' ? rez.data : {}) as Record<string, unknown>
  if (r.stare !== 'rezervat') return { status: 500, corp: { error: 'Răspuns neașteptat la rezervare', necunoscut: true } }
  const cale = caleAsteptata(r.cale, c)
  if (!cale) return { status: 500, corp: { error: 'Calea rezervată nu are forma așteptată', necunoscut: true } }

  // (3) urcarea cu service_role, exact pe calea rezervată, FĂRĂ suprascriere (r2). Calea era liberă la rezervare (verificat în BD); dacă acum
  //     există un obiect, e al unei încercări anterioare a ACESTEI cereri doar dacă are exact octeții cererii (SHA-256) — altfel nimic nu se
  //     atinge și cererea e refuzată (o cerere nouă primește altă cale).
  let up: { error: unknown; exista?: boolean }
  try { up = await dep.urca(BUCKET, cale, octeti, 'application/pdf') } catch (e) { up = { error: e } }
  if (up.exista) {
    let ex: { data: Uint8Array | null; error: unknown }
    try { ex = await dep.descarca(BUCKET, cale) } catch (e) { ex = { data: null, error: e } }
    if (ex.error || !ex.data) return { status: 502, corp: { error: 'Fișierul existent nu a putut fi verificat; reîncearcă identic', necunoscut: true } }
    if (await sha256Hex(ex.data) !== sha) return { status: 409, corp: { error: 'Pe calea acestei cereri există alt fișier; nimic schimbat. Reia încărcarea.' } }
  } else if (up.error) {
    return { status: 502, corp: { error: 'Fișierul nu a putut fi urcat; reîncearcă identic', necunoscut: true } }
  }

  // (3b) r3: conținutul e verificat (urcat chiar acum fără suprascriere, sau existent cu același SHA-256) → confirmarea, cu service_role. Fără ea
  //      finalizarea din BD refuză, deci un apel direct al autorului nu poate lega alt obiect apărut pe cale.
  let conf: { data: unknown; error: { code?: string; message?: string } | null }
  try { conf = await dep.confirma(c.cheie, sha) } catch (_) { return { status: 500, corp: { error: 'Eroare internă', necunoscut: true } } }
  if (conf.error) return statusDinEroareRpc(conf.error)

  // (4) finalizarea, în BD, ca utilizatorul
  let fin: { data: unknown; error: { code?: string; message?: string } | null }
  try { fin = await dep.rpc('fn_ndt_aut_finalizeaza', { p_cheie: c.cheie }) } catch (_) { return { status: 500, corp: { error: 'Eroare internă', necunoscut: true } } }
  if (fin.error) return statusDinEroareRpc(fin.error)
  return rezultat(fin.data) ?? { status: 500, corp: { error: 'Răspuns neașteptat la finalizare', necunoscut: true } }
}
