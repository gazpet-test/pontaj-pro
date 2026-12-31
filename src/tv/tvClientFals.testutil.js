// Client Supabase FALS pentru testele dashboard-ului (TV + fila din Execuție): răspunde pe tabel, înregistrează filtrele, ce s-a cerut
// și dacă s-a cerut doar numărarea ({ count: 'exact', head: true }) — ca să verificăm că nu se scrie nimic și că sudurile NU se citesc rând cu rând.
// `raspunsuri[tabel]` = valoare sau funcție(st) → rânduri / { error } ; numărările (head) → `raspunsuri['<tabel>#count']` = număr sau funcție(st).
// Paginarea keyset (gt pe id + limit), ordinea pe id și feliile de id-uri (gte / lt pe id) sunt aplicate ca pe server.
// RPC-urile (doar cele de drept, citire): `raspunsuri['rpc:<nume>']` = valoare / { error } / funcție(args); lipsă = { error } (nu „true” din oficiu).
export function clientFals(raspunsuri, { uid = 'u-test', intarziere = null } = {}) {
  const apeluri = []
  return {
    apeluri,
    auth: { getUser: async () => ({ data: { user: uid ? { id: uid } : null }, error: null }) },
    rpc(nume, args) {
      apeluri.push({ tabel: `rpc:${nume}`, metoda: 'rpc', args, filtre: [] })
      const r = raspunsuri[`rpc:${nume}`]
      const v = typeof r === 'function' ? r(args) : r
      if (v === undefined) return Promise.resolve({ data: null, error: { code: 'PGRST202', message: 'rpc lipsă în test' } })
      return Promise.resolve(v?.error ? { data: null, error: v.error } : { data: v, error: null })
    },
    from(tabel) {
      const st = { tabel, metoda: null, filtre: [], optiuni: null }
      apeluri.push(st)
      const b = {
        select(c, opt) { st.metoda = 'select'; st.coloane = c; st.optiuni = opt || null; return b },
        eq(k, v) { st.filtre.push(['eq', k, v]); return b }, lte(k, v) { st.filtre.push(['lte', k, v]); return b },
        gte(k, v) { st.filtre.push(['gte', k, v]); return b }, in(k, v) { st.filtre.push(['in', k, v]); return b },
        not(k, op, v) { st.filtre.push(['not', k, op, v]); return b }, is(k, v) { st.filtre.push(['is', k, v]); return b },
        gt(k, v) { st.gt = [k, v]; return b },   // cursorul keyset (nu un filtru de date): ținut separat
        lt(k, v) { st.filtre.push(['lt', k, v]); return b },
        // ordinea pe id (crescător / descrescător) e aplicată ca pe server; pe alte coloane rândurile rămân cum le dă testul
        // (doar când id e PRIMA coloană de ordonare: altfel testul dă rândurile în ordinea dorită)
        order(k, o) { st.ordini = [...(st.ordini || []), k]; if (k === 'id' && st.ordini.length === 1) st.ordineId = o?.ascending === false ? 'desc' : 'asc'; return b },
        limit(n) { st.limit = n; return b },
        maybeSingle() { st.single = true; return b },
        then(res, rej) {
          const gata = () => {
            if (st.optiuni?.head) {
              const c = raspunsuri[`${tabel}#count`]
              const v = typeof c === 'function' ? c(st) : c
              if (v?.error) return { data: null, count: null, error: v.error }
              return { data: null, count: v === undefined ? 0 : v, error: null }
            }
            const r = raspunsuri[tabel]
            let out = typeof r === 'function' ? r(st) : r
            if (out?.error) return { data: null, error: out.error }
            if (Array.isArray(out) && !st.single) {   // paginare: felia de id-uri (gte / lt pe id), ordinea pe id, gt pe id + limit, ca serverul
              for (const [op, k, v] of st.filtre) if (k === 'id' && (op === 'gte' || op === 'lt')) out = out.filter(x => (op === 'gte' ? x.id >= v : x.id < v))
              if (st.ordineId) out = out.slice().sort((a, c) => (a.id == null || c.id == null ? 0 : st.ordineId === 'asc' ? a.id - c.id : c.id - a.id))
              if (st.gt) out = out.filter(x => x[st.gt[0]] > st.gt[1])
              if (st.limit != null) out = out.slice(0, st.limit)
            }
            return { data: st.single ? (Array.isArray(out) ? out[0] ?? null : out ?? null) : (out ?? []), error: null }
          }
          const p = intarziere ? intarziere(st).then(gata) : Promise.resolve().then(gata)
          return p.then(res, rej)
        },
      }
      return b
    },
  }
}
