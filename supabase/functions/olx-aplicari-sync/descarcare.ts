// Descărcarea atașamentelor (CV-uri) din mesajele OLX — F06 (audit edge 09.12.2026).
// URL-ul atașamentului vine din răspunsul OLX (conținut extern), deci:
//   - doar https, fără credențiale în URL, fără port neimplicit (`:443` scris explicit e normalizat de parserul URL = portul implicit),
//     doar pe gazdele din lista albă;
//   - tokenul OLX (Authorization) pleacă DOAR spre olx.ro / *.olx.ro; spre CDN-ul OLX (*.olxcdn.com) cererea pleacă FĂRĂ token;
//   - redirecturile se urmează manual (cel mult MAX_REDIRECTURI), fiecare destinație re-verificată; tokenul nu iese din gazdele OLX
//     (poate trece între două subdomenii *.olx.ro, ambele în listă);
//   - plafon de octeți (citire în flux, oprită la depășire) și de timp (AbortSignal) pe fiecare descărcare.
// Orice abatere = eroare (fișierul nu se salvează), nu continuare tăcută (L13).
export const MAX_OCTETI_ATASAMENT = 10 * 1024 * 1024
export const TIMP_DESCARCARE_MS = 20_000
export const MAX_REDIRECTURI = 3

export class EroareDescarcare extends Error {}

type Gazda = 'olx' | 'cdn' | null
// Lista albă: domeniul exact sau un subdomeniu al lui (cu punct), comparat pe numele gazdei normalizat de URL (litere mici, fără punct final).
export function clasaGazda(u: URL): Gazda {
  const h = u.hostname.toLowerCase().replace(/\.$/, '')
  const sub = (d: string) => h === d || h.endsWith('.' + d)
  if (sub('olx.ro')) return 'olx'
  if (sub('olxcdn.com')) return 'cdn'
  return null
}

// URL permis: https, fără user:parolă, fără port neimplicit, gazdă din lista albă. Întoarce URL-ul și clasa sau aruncă.
export function urlPermis(brut: string, baza?: URL): { url: URL; clasa: 'olx' | 'cdn' } {
  let u: URL
  try { u = baza ? new URL(brut, baza) : new URL(brut) } catch { throw new EroareDescarcare('URL invalid') }
  if (u.protocol !== 'https:') throw new EroareDescarcare('doar https')
  if (u.username || u.password) throw new EroareDescarcare('URL cu credențiale')
  if (u.port) throw new EroareDescarcare('port nepermis')
  const clasa = clasaGazda(u)
  if (!clasa) throw new EroareDescarcare(`gazdă în afara listei OLX: ${u.hostname}`)
  return { url: u, clasa }
}

type Fetch = (input: string, init?: RequestInit) => Promise<Response>

// Citește corpul în flux și se oprește la plafon (nu materializează un fișier oricât de mare).
async function citesteLimitat(r: Response, max: number): Promise<Uint8Array> {
  const declarat = Number(r.headers.get('content-length'))
  if (Number.isFinite(declarat) && declarat > max) { await r.body?.cancel(); throw new EroareDescarcare('fișier prea mare') }
  if (!r.body) return new Uint8Array(0)
  const reader = r.body.getReader()
  const bucati: Uint8Array[] = []
  let total = 0
  while (true) {
    const { done, value } = await reader.read()
    if (done) break
    total += value.byteLength
    if (total > max) { await reader.cancel(); throw new EroareDescarcare('fișier prea mare') }
    bucati.push(value)
  }
  const out = new Uint8Array(total)
  let o = 0
  for (const b of bucati) { out.set(b, o); o += b.byteLength }
  return out
}

// O descărcare: redirecturi manuale validate, token doar pe gazdele OLX, plafoane. cuToken=false = fără Authorization nicăieri.
export async function descarca(brut: string, tok: string, opt: { cuToken: boolean; fetch?: Fetch; maxOcteti?: number; timpMs?: number; versiune?: string } = { cuToken: true }):
  Promise<{ buf: Uint8Array; ctype: string }> {
  const f: Fetch = opt.fetch ?? ((i, init) => fetch(i, init))
  const max = opt.maxOcteti ?? MAX_OCTETI_ATASAMENT
  const semnal = AbortSignal.timeout(opt.timpMs ?? TIMP_DESCARCARE_MS)
  let { url, clasa } = urlPermis(brut)
  for (let hop = 0; hop <= MAX_REDIRECTURI; hop++) {
    const headers: Record<string, string> = {}
    if (opt.cuToken && clasa === 'olx') { headers.Authorization = `Bearer ${tok}`; headers.Version = opt.versiune ?? '2.0' }
    let r: Response
    try { r = await f(url.toString(), { headers, redirect: 'manual', signal: semnal }) }
    catch (e) { throw new EroareDescarcare(semnal.aborted ? 'timp depășit' : `rețea: ${String((e as Error)?.message || e).slice(0, 80)}`) }
    if (r.status >= 300 && r.status < 400) {
      const loc = r.headers.get('location')
      await r.body?.cancel()
      if (!loc) throw new EroareDescarcare(`redirect ${r.status} fără destinație`)
      ;({ url, clasa } = urlPermis(loc, url))
      continue
    }
    if (!r.ok) { await r.body?.cancel(); throw new EroareDescarcare(`download ${r.status}`) }
    try {
      return { buf: await citesteLimitat(r, max), ctype: r.headers.get('content-type') || '' }
    } catch (e) {
      if (e instanceof EroareDescarcare) throw e
      throw new EroareDescarcare(semnal.aborted ? 'timp depășit' : 'citire întreruptă')
    }
  }
  throw new EroareDescarcare('prea multe redirecturi')
}
