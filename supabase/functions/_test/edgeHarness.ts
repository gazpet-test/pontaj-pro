// Banc de test pentru entrypoint-urile REALE (index.ts cu Deno.serve), fără rețea (09.12.2026, reparațiile P1 din auditul edge).
// Doar teste: nimic din producție nu-l importă. Cum lucrează:
//   - Deno.serve e înlocuit cât se importă index.ts → handler-ul e prins și apelat direct de test;
//   - fetch-ul global trece printr-un dispecer: Supabase (auth / PostgREST / RPC / Storage) e emulat în memorie,
//     orice altă adresă merge la `extern` (al testului) și se notează; o adresă nerezolvată = eroare vizibilă, nu răspuns gol;
//   - fiecare cerere spre Supabase păstrează tokenul cu care a plecat (cheia service vs JWT-ul utilizatorului),
//     ca testele să poată verifica CINE a citit / scris (poarta pe clientul utilizatorului, nu pe service_role).
// Filtrele PostgREST suportate: eq, neq, gt, gte, lt, lte, in, is, like, ilike, not.<op>, or=(...); un operator necunoscut
// aruncă (testul pică zgomotos, nu primește o listă greșită). `select` nu proiectează: rândurile vin întregi (relațiile
// încorporate le pune testul direct în rând).
export type Rand = Record<string, any>
export type CtxRpc = { token: string | null; uid: string | null; service: boolean }
export type Stare = {
  tabele: Record<string, Rand[]>
  utilizatori?: Record<string, string>                     // token JWT → id utilizator (orice alt token = 401 la /auth/v1/user)
  rpc?: Record<string, (args: any, ctx: CtxRpc) => unknown>  // valoarea întoarsă; { __eroare: 'mesaj' } = eroare PostgREST
  extern?: (url: URL, init: RequestInit & { corp: string }) => Response | Promise<Response> | null | undefined
  storage?: (op: { metoda: string; bucket: string; cale: string; url: URL }) => Response | Promise<Response> | null | undefined
  eroriTabel?: Record<string, string>                      // tabel → mesaj: orice citire / scriere pe el întoarce eroare
  eroriScriere?: Record<string, string>                    // tabel → mesaj: DOAR scrierile (POST / PATCH / DELETE) pică; citirile merg
  // RLS simulat: pentru cererile care NU vin cu cheia service, rândul e vizibil / scriibil doar dacă întoarce true.
  // Lipsă = tot vizibil. Cheia service sare peste (ca BYPASSRLS); cheia anon / fără token = uid null.
  rls?: (tabel: string, rand: Rand, ctx: CtxRpc, metoda: string) => boolean
}
export type Jurnal = {
  citiri: { tabel: string; token: string | null; url: string }[]
  scrieri: { metoda: string; tabel: string; token: string | null; corp: any; url: string }[]
  rpc: { nume: string; args: any; token: string | null }[]
  extern: { url: string; metoda: string; antete: Record<string, string>; corp: string }[]
  storage: { metoda: string; bucket: string; cale: string; token: string | null }[]
  auth: { token: string | null }[]
}

export const SUPA = 'http://supa.test'
export const CHEIE_SERVICE = 'cheie-service-test'
export const CHEIE_ANON = 'cheie-anon-test'

const envImplicit: Record<string, string> = {
  SUPABASE_URL: SUPA, SUPABASE_SERVICE_ROLE_KEY: CHEIE_SERVICE, SUPABASE_ANON_KEY: CHEIE_ANON,
}
for (const [k, v] of Object.entries(envImplicit)) Deno.env.set(k, v)

let stare: Stare = { tabele: {} }
let jurnal: Jurnal = jurnalNou()
function jurnalNou(): Jurnal { return { citiri: [], scrieri: [], rpc: [], extern: [], storage: [], auth: [] } }

const fetchOriginal = globalThis.fetch
globalThis.fetch = ((input: RequestInfo | URL, init?: RequestInit) => dispecer(input, init)) as typeof fetch

const raspuns = (corp: unknown, status = 200, antete: Record<string, string> = {}) =>
  new Response(corp === undefined ? '' : JSON.stringify(corp), { status, headers: { 'Content-Type': 'application/json', ...antete } })

function tokenDin(h: Headers): string | null {
  return /^Bearer\s+(\S+)$/i.exec(h.get('Authorization') || '')?.[1] ?? null
}

// ── filtre PostgREST ──
function valoriLista(s: string): string[] {
  const m = /^\((.*)\)$/.exec(s)
  if (!m) throw new Error(`lista invalidă: ${s}`)
  if (m[1] === '') return []
  return m[1].split(',').map((x) => x.trim().replace(/^"(.*)"$/, '$1'))
}
// Timestamp-urile se compară ca instant (ca timestamptz în PostgreSQL), nu ca text: '2026-12-01T10:00:00Z' = '...+00:00'.
const ISO = /^\d{4}-\d\d-\d\d[T ]\d\d:\d\d(:\d\d(\.\d+)?)?(Z|[+-]\d\d(:?\d\d)?)$/
function compara(v: unknown, val: string): number {
  if (typeof v === 'number') return v - Number(val)
  const s = String(v)
  if (ISO.test(s) && ISO.test(val)) return Date.parse(s.replace(' ', 'T')) - Date.parse(val.replace(' ', 'T'))
  return s < val ? -1 : s > val ? 1 : 0
}
function potriveste(r: Rand, col: string, expr: string): boolean {
  let neg = false
  if (expr.startsWith('not.')) { neg = true; expr = expr.slice(4) }
  const i = expr.indexOf('.')
  if (i < 0) throw new Error(`filtru invalid: ${col}=${expr}`)
  const op = expr.slice(0, i), val = expr.slice(i + 1)
  const v = r[col]
  const sv = v == null ? null : String(v)
  // logica SQL cu trei valori: o comparație cu NULL e NULL, iar NOT NULL tot NULL → rândul nu trece nici negat
  if (v == null && op !== 'is') return false
  let ok: boolean
  switch (op) {
    case 'eq': ok = compara(v, val) === 0; break
    case 'neq': ok = compara(v, val) !== 0; break
    case 'gt': ok = compara(v, val) > 0; break
    case 'gte': ok = compara(v, val) >= 0; break
    case 'lt': ok = compara(v, val) < 0; break
    case 'lte': ok = compara(v, val) <= 0; break
    case 'in': ok = sv !== null && valoriLista(val).includes(sv); break
    case 'is': ok = val === 'null' ? v == null : val === 'true' ? v === true : val === 'false' ? v === false : (() => { throw new Error(`is.${val}`) })(); break
    case 'like': case 'ilike': {
      const re = new RegExp('^' + val.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/[*%]/g, '.*') + '$', op === 'ilike' ? 'i' : '')
      ok = sv !== null && re.test(sv); break
    }
    default: throw new Error(`operator PostgREST nesuportat în banc: ${op}`)
  }
  return neg ? !ok : ok
}
function imparteVirgule(s: string): string[] {
  const out: string[] = []; let ad = 0, cur = ''
  for (const c of s) {
    if (c === '(') ad++
    if (c === ')') ad--
    if (c === ',' && ad === 0) { out.push(cur); cur = '' } else cur += c
  }
  if (cur) out.push(cur)
  return out
}
function potrivesteOr(r: Rand, expr: string): boolean {
  const m = /^\((.*)\)$/.exec(expr)
  if (!m) throw new Error(`or invalid: ${expr}`)
  return imparteVirgule(m[1]).some((t) => {
    const i = t.indexOf('.')
    return potriveste(r, t.slice(0, i), t.slice(i + 1))
  })
}
const PARAM_IGNORAT = new Set(['select', 'order', 'limit', 'offset', 'on_conflict', 'columns'])
function filtreaza(rows: Rand[], url: URL): Rand[] {
  let out = rows
  for (const [k, v] of url.searchParams) {
    if (PARAM_IGNORAT.has(k)) continue
    if (k === 'or') { out = out.filter((r) => potrivesteOr(r, v)); continue }
    out = out.filter((r) => potriveste(r, k, v))
  }
  const ord = url.searchParams.get('order')
  if (ord) {
    const chei = ord.split(',').map((x) => x.split('.'))
    out = [...out].sort((a, b) => {
      for (const [c, dir] of chei) {
        if (a[c] === b[c]) continue
        const r = (a[c] ?? '') < (b[c] ?? '') ? -1 : 1
        return dir === 'desc' ? -r : r
      }
      return 0
    })
  }
  const lim = url.searchParams.get('limit')
  if (lim != null) out = out.slice(Number(url.searchParams.get('offset') || 0), Number(url.searchParams.get('offset') || 0) + Number(lim))
  return out
}
// Proiecția `select`: o listă simplă de coloane (fără *, relații, alias sau cast) întoarce DOAR acele coloane — o coloană uitată
// în select lipsește și în test, ca în producție. Formele complexe întorc rândul întreg (relațiile le pune testul în rând).
function proiecteaza(rows: Rand[], url: URL): Rand[] {
  const sel = url.searchParams.get('select')
  if (!sel || !/^[a-z_][a-z0-9_]*(,[a-z_][a-z0-9_]*)*$/i.test(sel.replace(/\s+/g, ''))) return rows
  const cols = sel.replace(/\s+/g, '').split(',')
  return rows.map((r) => Object.fromEntries(cols.filter((c) => c in r).map((c) => [c, r[c]])))
}

let idUrmator = 1000
async function dispecer(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const req = input instanceof Request ? input : null
  const url = new URL(req ? req.url : String(input))
  const metoda = (init?.method || req?.method || 'GET').toUpperCase()
  const antete = new Headers(init?.headers || req?.headers || {})
  let corp = ''
  if (init?.body != null) corp = typeof init.body === 'string' ? init.body : init.body instanceof URLSearchParams ? init.body.toString() : await new Response(init.body as BodyInit).text()
  else if (req) corp = await req.clone().text()

  if (url.origin !== SUPA) {
    const ant: Record<string, string> = {}
    antete.forEach((v, k) => { ant[k] = v })
    jurnal.extern.push({ url: url.toString(), metoda, antete: ant, corp })
    const r = stare.extern ? await stare.extern(url, { ...init, method: metoda, corp }) : null
    if (!r) throw new TypeError(`banc: adresă externă nerezolvată de test: ${metoda} ${url}`)
    return r
  }
  const token = tokenDin(antete)

  if (url.pathname === '/auth/v1/user') {
    jurnal.auth.push({ token })
    const uid = token ? stare.utilizatori?.[token] : undefined
    if (!uid) return raspuns({ code: 401, msg: 'invalid JWT' }, 401)
    return raspuns({ id: uid, aud: 'authenticated', role: 'authenticated', email: `${uid}@test.local` })
  }

  const st = /^\/storage\/v1\/object\/(sign\/|authenticated\/|public\/)?([^/]+)\/(.+)$/.exec(url.pathname)
  if (st) {
    const [, tip, bucket, cale] = st
    const op = tip === 'sign/' ? 'SIGN' : metoda
    jurnal.storage.push({ metoda: op, bucket, cale: decodeURIComponent(cale), token })
    const r = stare.storage ? await stare.storage({ metoda: op, bucket, cale: decodeURIComponent(cale), url }) : null
    if (r) return r
    if (op === 'SIGN') return raspuns({ signedURL: `/object/sign/${bucket}/${cale}?token=semnat-test` })
    return raspuns({ message: 'not found' }, 404)
  }

  const rp = /^\/rest\/v1\/rpc\/([^/]+)$/.exec(url.pathname)
  if (rp) {
    const nume = rp[1]
    const args = corp ? JSON.parse(corp) : Object.fromEntries(url.searchParams)
    jurnal.rpc.push({ nume, args, token })
    const f = stare.rpc?.[nume]
    if (!f) return raspuns({ code: 'PGRST202', message: `banc: RPC necunoscut ${nume}` }, 404)
    const service = token === CHEIE_SERVICE
    const uid = token && !service ? stare.utilizatori?.[token] ?? null : null
    const v = await f(args, { token, uid, service })
    if (v && typeof v === 'object' && '__eroare' in (v as Rand)) return raspuns({ code: 'P0001', message: (v as Rand).__eroare }, 400)
    return raspuns(v ?? null)
  }

  const tb = /^\/rest\/v1\/([^/]+)$/.exec(url.pathname)
  if (!tb) throw new TypeError(`banc: cale Supabase necunoscută: ${metoda} ${url.pathname}`)
  const tabel = tb[1]
  if (stare.eroriTabel?.[tabel]) return raspuns({ code: 'XX000', message: stare.eroriTabel[tabel] }, 500)
  const toateRandurile = (stare.tabele[tabel] ||= [])
  const ctxRls: CtxRpc = { token, service: token === CHEIE_SERVICE, uid: token && token !== CHEIE_SERVICE ? stare.utilizatori?.[token] ?? null : null }
  const rows = ctxRls.service || !stare.rls ? toateRandurile : toateRandurile.filter((r) => stare.rls!(tabel, r, ctxRls, metoda))
  const prefer = antete.get('Prefer') || ''
  const reprez = /return=representation/.test(prefer)
  const obiect = /vnd\.pgrst\.object\+json/.test(antete.get('Accept') || '')
  const intoarce = (listaBruta: Rand[], status: number) => {
    const lista = proiecteaza(listaBruta, url)
    if (obiect) {
      if (lista.length !== 1) return raspuns({ code: 'PGRST116', message: 'JSON object requested, multiple (or no) rows returned' }, 406)
      return raspuns(lista[0], status)
    }
    return raspuns(lista, status)
  }

  if (metoda === 'GET' || metoda === 'HEAD') {
    jurnal.citiri.push({ tabel, token, url: url.toString() })
    const gasite = filtreaza(rows, url)
    if (metoda === 'HEAD') return new Response('', { status: 200, headers: { 'content-range': `0-0/${gasite.length}` } })
    return intoarce(gasite.map((r) => ({ ...r })), 200)
  }
  const date = corp ? JSON.parse(corp) : null
  jurnal.scrieri.push({ metoda, tabel, token, corp: date, url: url.toString() })
  if (stare.eroriScriere?.[tabel]) return raspuns({ code: 'XX000', message: stare.eroriScriere[tabel] }, 500)
  if (metoda === 'POST') {
    const lista: Rand[] = Array.isArray(date) ? date : [date]
    const onConflict = url.searchParams.get('on_conflict')
    const merge = /resolution=merge-duplicates/.test(prefer), ignora = /resolution=ignore-duplicates/.test(prefer)
    const out: Rand[] = []
    for (const r of lista) {
      const chei = onConflict ? onConflict.split(',') : ['id']
      const ex = (merge || ignora) ? rows.find((x) => chei.every((c) => r[c] !== undefined && String(x[c]) === String(r[c]))) : undefined
      if (ex) { if (merge) Object.assign(ex, r); out.push({ ...ex }); continue }
      const nou = { id: r.id ?? idUrmator++, ...r }
      if (!ctxRls.service && stare.rls && !stare.rls(tabel, nou, ctxRls, metoda)) return raspuns({ code: '42501', message: 'new row violates row-level security policy' }, 403)
      toateRandurile.push(nou); out.push({ ...nou })
    }
    return reprez ? intoarce(out, 201) : new Response('', { status: 201 })
  }
  if (metoda === 'PATCH') {
    const gasite = filtreaza(rows, url)
    for (const r of gasite) Object.assign(r, date)
    return reprez ? intoarce(gasite.map((r) => ({ ...r })), 200) : new Response(null, { status: 204 })
  }
  if (metoda === 'DELETE') {
    const gasite = filtreaza(rows, url)
    stare.tabele[tabel] = toateRandurile.filter((r) => !gasite.includes(r))
    return reprez ? intoarce(gasite, 200) : new Response(null, { status: 204 })
  }
  throw new TypeError(`banc: metodă nesuportată ${metoda} ${url}`)
}

// Prinde handler-ul din Deno.serve la importul entrypoint-ului real. Modulul se importă o singură dată
// (cache-ul de module): handler-ul se refolosește, iar starea se schimbă între teste cu `pregateste`.
type Handler = (req: Request) => Response | Promise<Response>
const prinse = new Map<string, Handler>()
export async function incarcaEntrypoint(url: URL, env: Record<string, string> = {}): Promise<Handler> {
  for (const [k, v] of Object.entries(env)) Deno.env.set(k, v)
  const cheie = url.href
  if (prinse.has(cheie)) return prinse.get(cheie)!
  const orig = Deno.serve
  let h: Handler | null = null
  // deno-lint-ignore no-explicit-any
  ;(Deno as any).serve = (a: any, b?: any) => {
    h = typeof a === 'function' ? a : typeof b === 'function' ? b : a?.handler
    return { finished: Promise.resolve(), shutdown: async () => {}, ref() {}, unref() {}, addr: { hostname: 'x', port: 0, transport: 'tcp' } }
  }
  try { await import(cheie) } finally { (Deno as unknown as { serve: typeof orig }).serve = orig }
  if (!h) throw new Error(`entrypoint-ul ${cheie} nu a apelat Deno.serve`)
  prinse.set(cheie, h)
  return h
}

// Starea bazei + a lumii externe pentru un test; întoarce jurnalul (gol) în care se notează tot ce face handler-ul.
export function pregateste(s: Stare): Jurnal {
  stare = { ...s, tabele: structuredClone(s.tabele) }
  jurnal = jurnalNou()
  return jurnal
}
export const tabele = () => stare.tabele

export function cerere(corp: unknown, antete: Record<string, string> = {}, cale = '/'): Request {
  return new Request(`http://edge.test${cale}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', ...antete },
    body: corp === undefined ? undefined : typeof corp === 'string' ? corp : JSON.stringify(corp),
  })
}
export const bearer = (t: string) => ({ Authorization: `Bearer ${t}` })

// Pentru mutanți: rescrie sursa unei funcții într-un fișier temporar (lângă original, ca importurile relative să meargă).
export async function cuSursaModificata<T>(original: URL, inlocuiri: [string, string][], f: (url: URL) => Promise<T>): Promise<T> {
  // CRLF (checkout Windows cu autocrlf) → LF, ca textele mutanților să fie aceleași pe Windows și pe CI
  let src = (await Deno.readTextFile(original)).replace(/\r\n/g, '\n')
  for (const [vechi, nou] of inlocuiri) {
    if (src.split(vechi).length !== 2) throw new Error(`mutant: textul nu apare exact o dată: ${vechi.slice(0, 80)}`)
    src = src.replace(vechi, () => nou)
  }
  const tmp = new URL(`./_mutant_${crypto.randomUUID().slice(0, 8)}.ts`, original)
  await Deno.writeTextFile(tmp, src)
  try { return await f(tmp) } finally { await Deno.remove(tmp).catch(() => {}) }
}

export { fetchOriginal }
