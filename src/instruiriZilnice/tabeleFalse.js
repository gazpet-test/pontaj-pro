// tabeleFalse.js — doar pentru teste: `from(tabel)` peste rânduri în memorie, cu ce folosește citirea keyset: `.gt('id', x)`, `.limit(n)` (și un plafon al serverului,
// `plafon`, mai mic decât pagina cerută: simulează un server care taie tacit), `.maybeSingle()`. Celelalte filtre se acceptă și se IGNORĂ (testele verifică asamblarea,
// nu SQL-ul). Rândurile se numerotează cu id dacă nu au.
export function tabeleFalse(T, { plafon = Infinity, erori = {}, cereri = null } = {}) {
  const rows = t => (Array.isArray(T[t]) ? T[t] : T[t]?.rows || []).map((r, i) => ({ id: i + 1, ...r }))
  return {
    from: t => {
      const f = { gt: null, lim: Infinity }
      const q = {
        select: () => q, eq: () => q, lt: () => q, lte: () => q, gte: () => q, or: () => q, in: () => q, order: () => q,
        gt: (c, v) => { if (c === 'id') f.gt = v; return q },
        limit: n => { f.lim = n; return q },
        maybeSingle: () => Promise.resolve(erori[t] ? { data: null, error: erori[t] } : { data: T[t]?.maybe ?? null, error: null }),
        then: (a, b) => {
          cereri?.push({ t, ...f })
          const r = erori[t] ? { data: null, error: erori[t] }
            : { data: rows(t).filter(x => f.gt == null || x.id > f.gt).sort((x, y) => x.id - y.id).slice(0, Math.min(f.lim, plafon)), error: null }
          return Promise.resolve(r).then(a, b)
        },
      }
      return q
    },
  }
}
