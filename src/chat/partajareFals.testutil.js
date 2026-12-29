// Cache Storage FALS pentru testele „Partajare” (service worker-ul în vm și pagina în jsdom): ca în browser, put() citește tot corpul
// răspunsului (un corp se consumă o singură dată), match() dă o copie nouă, cheile sunt URL-uri absolute (o cale relativă se rezolvă
// față de origine). cadePut(numeCache, url) → true = put() aruncă (spațiu plin). Date inventate.
import { PARTAJARE_DEPOZIT, PARTAJARE_CHEIE_DATE, PARTAJARE_CHEIE_FISIER } from './chatPartajare.js'

export function cachesFals({ origine = 'https://chat.exemplu.test', cadePut = null } = {}) {
  const harta = new Map()                                   // nume cache -> Map(url -> { buf, tip })
  const url = k => new URL(typeof k === 'string' ? k : k.url, origine).href
  const deschide = n => {
    if (!harta.has(n)) harta.set(n, new Map())
    const m = harta.get(n)
    return {
      put: async (k, r) => {
        if (cadePut?.(n, url(k))) throw new Error('QuotaExceededError')
        const buf = await r.arrayBuffer()
        m.set(url(k), { buf, tip: r.headers.get('content-type') })
      },
      match: async k => { const x = harta.get(n)?.get(url(k)); return x ? new Response(x.buf.slice(0), { headers: x.tip ? { 'content-type': x.tip } : {} }) : undefined },
      keys: async () => [...m.keys()],
    }
  }
  return {
    harta,
    has: async n => harta.has(n),
    open: async n => deschide(n),
    delete: async n => harta.delete(n),
    keys: async () => [...harta.keys()],
    // caches.match(): caută în toate cache-urile (folosit de regulile vechi ale service worker-ului când rețeaua lipsește)
    match: async k => { for (const n of harta.keys()) { const r = await deschide(n).match(k); if (r) return r } return undefined },
    nume: () => [...harta.keys()].sort(),
    depozite: () => [...harta.keys()].filter(n => n.startsWith(PARTAJARE_DEPOZIT)),
  }
}

/** un depozit scris ca de service worker (pentru testele paginii); fisiere = [File | { nume, tip, marime }] (cele fără conținut = nesalvate) */
export async function depune(caches, { id, creat = Date.now(), cont = null, titlu = '', text = '', url = '', fisiere = [], peste = 0, complet = true }) {
  const c = await caches.open(PARTAJARE_DEPOZIT + id)
  const lista = []
  for (const [n, f] of fisiere.entries()) {
    const salvat = f instanceof Blob
    lista.push({ n, nume: salvat ? f.name : f.nume, tip: salvat ? f.type : f.tip, marime: salvat ? f.size : f.marime, salvat })
    if (salvat) await c.put(PARTAJARE_CHEIE_FISIER + n, new Response(f, { headers: { 'content-type': f.type || 'application/octet-stream' } }))
  }
  await c.put(PARTAJARE_CHEIE_DATE, new Response(JSON.stringify({ v: 1, creat, cont, titlu, text, url, fisiere: lista, peste, complet }), { headers: { 'content-type': 'application/json' } }))
}

export const ID_A = '0f0e0d0c-0b0a-4908-8706-050403020100'
export const ID_B = '1a2b3c4d-5e6f-4a1b-9c2d-3e4f5a6b7c8d'
