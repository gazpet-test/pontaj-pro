import { describe, it, expect, vi } from 'vitest'
import { previzualizeazaOrfani, stergeOrfani, sumarOrfani } from './izoNdtOrfaniLogica.js'

const ACUM = Date.parse('2026-12-04T12:00:00Z')
const opt = { acum: () => ACUM }
const inUrma = ore => new Date(ACUM - ore * 3600000).toISOString()
// Proiecții SELECT: sursele au căi UUID valide pentru sud_impartiri_cale_ck.
const SURSE = { rezervat: '00000000-0000-4000-8000-000000002001', gata: '00000000-0000-4000-8000-000000002002', esuat: '00000000-0000-4000-8000-000000002003', expirat: '00000000-0000-4000-8000-000000002004', split: '00000000-0000-4000-8000-000000002005', data: '00000000-0000-4000-8000-000000002006', stare: '00000000-0000-4000-8000-000000002007' }
const obiect = (n, ore = 3) => ({ id: `obj-${n}`, name: `${SURSE[n] || n}.pdf`, created_at: inUrma(ore), metadata: { size: 12 } })
const split = (id, name, stare, ore) => ({ id, proiect_id: 1, tronson_id: 50, fisier_path: `1/50/${SURSE[name] || `00000000-0000-4000-8000-${Number(name).toString(16).padStart(12, '0')}`}.pdf`, stare, creat_la: inUrma(ore) })

// Client mock cu aceleași filtre și contracte ca Storage / PostgREST; plafonul serverului poate fi sub 1000.
function clientFals(obiecte = [], { limita = 1000 } = {}) {
  const st = { obiecte, sud_buletine: [], sud_impartiri: [], erori: {}, citiri: [], listari: [], stergeri: [], laRemove: null, laLista: null, laCitire: null, acces: { data: true, error: null } }
  const client = {
    rpc: vi.fn(async (nume, args) => { expect(nume).toBe('fn_sud_drept_buletine'); expect(args).toEqual({ p_proiect: 1 }); return st.acces }),
    from: tabel => {
      const filtre = []; let ultim = null; let limit = 1000
      const q = {
        select: coloane => { st.citiri.push([tabel, coloane]); return q },
        eq: (c, v) => { filtre.push([c, v]); return q },
        order: c => { expect(c).toBe('id'); return q },
        limit: n => { limit = n; return q },
        gt: (c, v) => { expect(c).toBe('id'); ultim = v; return q },
        then: (res, rej) => Promise.resolve().then(() => {
          if (st.laCitire) st.laCitire(tabel)
          if (st.erori[tabel]) return { data: null, error: st.erori[tabel] }
          return { data: st[tabel].filter(r => filtre.every(([c, v]) => r[c] === v) && (ultim === null || r.id > ultim)).sort((a, b) => a.id - b.id).slice(0, Math.min(limit, limita)), error: null }
        }).then(res, rej),
      }
      return q
    },
    storage: { from: bucket => {
      expect(bucket).toBe('izo-ndt')
      return {
        list: vi.fn(async (prefix, options) => {
          st.listari.push([prefix, options])
          if (st.laLista) return st.laLista(prefix, options)
          if (st.erori.list) return { data: null, error: st.erori.list }
          return { data: st.obiecte.slice(options.offset, options.offset + Math.min(options.limit, limita)), error: null }
        }),
        remove: vi.fn(async paths => {
          st.stergeri.push(paths)
          if (st.laRemove) return st.laRemove(paths)
          if (st.erori.remove) return { data: null, error: st.erori.remove }
          return { data: paths.map(name => ({ name })), error: null }
        }),
      }
    } },
  }
  return { client, st }
}

describe('NDT — curățare manuală a fișierelor neînregistrate', () => {
  it('Storage: peste 1000 de obiecte, inclusiv pagina goală finală; sumar exact', async () => {
    const { client, st } = clientFals(Array.from({ length: 1002 }, (_, n) => obiect(n)))
    const lista = await previzualizeazaOrfani(client, 1, 50, opt)
    expect(lista).toHaveLength(1002)
    expect(st.listari.map(([p, o]) => [p, o.limit, o.offset])).toEqual([['1/50', 1000, 0], ['1/50', 1000, 1000], ['1/50', 1000, 1002]])
    expect(sumarOrfani(lista)).toEqual({ numar: 1002, octeti: 12024, ceaMaiVeche: '2026-12-04T09:00:00.000Z' })
    expect(sumarOrfani([])).toEqual({ numar: 0, octeti: 0, ceaMaiVeche: null })
  })

  it('paginile scurte nu încheie Storage sau selecturile; filtrele sunt pe proiect ȘI tronson', async () => {
    const { client, st } = clientFals([obiect(1), obiect(2), obiect(3), obiect(4)], { limita: 2 })
    st.sud_buletine = [1, 2, 3].map(id => ({ id, proiect_id: 1, tronson_id: 50, fisier_path: `1/50/${id}.pdf` }))
    st.sud_buletine.push({ id: 4, proiect_id: 2, tronson_id: 50, fisier_path: '1/50/4.pdf' }, { id: 5, proiect_id: 1, tronson_id: 51, fisier_path: '1/50/4.pdf' })
    expect((await previzualizeazaOrfani(client, 1, 50, opt)).map(f => f.name)).toEqual(['4.pdf'])
    expect(st.listari.map(([, o]) => o.offset)).toEqual([0, 2, 4])
    expect(st.citiri.filter(([t]) => t === 'sud_buletine')).toHaveLength(3)
    expect(st.citiri).toContainEqual(['sud_buletine', 'id, fisier_path'])
    expect(st.citiri).toContainEqual(['sud_impartiri', 'id, fisier_path, stare, creat_la'])
  })

  it('vârsta strict peste două ore, buletinele și sursele rezervate / recente sunt excluse', async () => {
    const { client, st } = clientFals([obiect('nou', 1), obiect('limita', 2), obiect('vechi', 2.001), ...['bul', 'rezervat', 'gata', 'esuat', 'expirat'].map(n => obiect(n, 30))])
    st.sud_buletine = [{ id: 1, proiect_id: 1, tronson_id: 50, fisier_path: '1/50/bul.pdf' }]
    st.sud_impartiri = [split(1, 'rezervat', 'rezervat', 100), split(2, 'gata', 'gata', 23), split(3, 'esuat', 'esuat', 23), split(4, 'expirat', 'gata', 24)]
    const lista = await previzualizeazaOrfani(client, 1, 50, opt)
    expect(lista.map(f => f.path)).toEqual(['1/50/vechi.pdf', '1/50/00000000-0000-4000-8000-000000002004.pdf'])
    expect(sumarOrfani(lista).ceaMaiVeche).toBe(inUrma(30))
  })

  it('referințe peste 1000 inclusiv sursă split pe ultima pagină', async () => {
    const { client, st } = clientFals([obiect('bul'), obiect('split')])
    st.sud_buletine = Array.from({ length: 1001 }, (_, n) => ({ id: n + 1, proiect_id: 1, tronson_id: 50, fisier_path: `1/50/${n === 1000 ? 'bul' : n}.pdf` }))
    st.sud_impartiri = Array.from({ length: 1001 }, (_, n) => split(n + 1, n === 1000 ? 'split' : n, 'rezervat', 50))
    expect(await previzualizeazaOrfani(client, 1, 50, opt)).toEqual([])
    expect(st.citiri).toHaveLength(6)
  })

  it('251 candidați: loturi de 100/100/51, numără doar fișierele returnate și recitește înaintea fiecărui lot', async () => {
    const { client, st } = clientFals(Array.from({ length: 251 }, (_, n) => obiect(n)))
    const preview = await previzualizeazaOrfani(client, 1, 50, opt)
    st.citiri = []
    st.laRemove = paths => ({ data: paths.slice(0, 1).map(name => ({ name })), error: null })
    expect(await stergeOrfani(client, 1, 50, preview, opt)).toEqual({ sterse: 3, ramase: 248 })
    expect(st.stergeri.map(p => p.length)).toEqual([100, 100, 51])
    expect(st.citiri).toHaveLength(6) // cele două tabele, înaintea fiecărui lot
  })

  it('un buletin înregistrat și un split rezervat între preview și confirmare NU sunt trimise la remove', async () => {
    const { client, st } = clientFals([obiect('bul'), obiect('split'), obiect('liber')])
    const preview = await previzualizeazaOrfani(client, 1, 50, opt)
    st.sud_buletine.push({ id: 1, proiect_id: 1, tronson_id: 50, fisier_path: '1/50/bul.pdf' })
    st.sud_impartiri.push(split(1, 'split', 'rezervat', 100))
    expect(await stergeOrfani(client, 1, 50, preview, opt)).toEqual({ sterse: 1, ramase: 2 })
    expect(st.stergeri).toEqual([['1/50/liber.pdf']])
  })

  it('reverifică și între loturi; niciun fișier apărut DUPĂ preview nu este adăugat', async () => {
    const { client, st } = clientFals(Array.from({ length: 101 }, (_, n) => obiect(n)))
    const preview = await previzualizeazaOrfani(client, 1, 50, opt)
    st.laRemove = paths => {
      st.sud_buletine.push({ id: 1, proiect_id: 1, tronson_id: 50, fisier_path: '1/50/100.pdf' })
      st.obiecte.push(obiect('nou-orfan', 30))
      return { data: paths.map(name => ({ name })), error: null }
    }
    expect(await stergeOrfani(client, 1, 50, preview, opt)).toEqual({ sterse: 100, ramase: 1 })
    expect(st.stergeri).toHaveLength(1)
  })

  it.each(['list', 'sud_buletine', 'sud_impartiri'])('eroare de citire %s: respinge preview-ul, fără ștergere', async loc => {
    const { client, st } = clientFals([obiect(1)])
    st.erori[loc] = { message: 'eroare simulată' }
    await expect(previzualizeazaOrfani(client, 1, 50, opt)).rejects.toThrow()
    expect(st.stergeri).toEqual([])
  })

  it('referințe indisponibile la confirmare: nimic șters', async () => {
    const { client, st } = clientFals([obiect(1)])
    const preview = await previzualizeazaOrfani(client, 1, 50, opt)
    st.erori.sud_impartiri = { message: 'rețea' }
    await expect(stergeOrfani(client, 1, 50, preview, opt)).rejects.toThrow('Referințele')
    expect(st.stergeri).toEqual([])
  })

  it('eroare la al doilea lot: rezultat necunoscut, oprește loturile următoare', async () => {
    const { client, st } = clientFals(Array.from({ length: 201 }, (_, n) => obiect(n)))
    const preview = await previzualizeazaOrfani(client, 1, 50, opt)
    st.laRemove = paths => st.stergeri.length === 2 ? { data: null, error: { message: 'timeout' } } : { data: paths.map(name => ({ name })), error: null }
    await expect(stergeOrfani(client, 1, 50, preview, opt)).rejects.toThrow('necunoscut')
    expect(st.stergeri).toHaveLength(2)
  })

  it('NULL nu înseamnă pagină goală; metadate invalide și pagini repetate sunt erori', async () => {
    const { client, st } = clientFals([obiect(1)])
    st.laLista = () => ({ data: null, error: null })
    await expect(previzualizeazaOrfani(client, 1, 50, opt)).rejects.toThrow('Lista')
    st.laLista = () => ({ data: [obiect(1)], error: null })
    await expect(previzualizeazaOrfani(client, 1, 50, opt)).rejects.toThrow('incompletă')
    st.laLista = null
    st.obiecte[0].metadata.size = null
    await expect(previzualizeazaOrfani(client, 1, 50, opt)).rejects.toThrow('dimensiunea')
  })

  it('RLS poate întoarce zero ștergeri; răspunsul NULL nu poate pretinde succes', async () => {
    const { client, st } = clientFals([obiect(1)])
    const preview = await previzualizeazaOrfani(client, 1, 50, opt)
    st.laRemove = () => ({ data: [], error: null })
    expect(await stergeOrfani(client, 1, 50, preview, opt)).toEqual({ sterse: 0, ramase: 1 })
    st.laRemove = () => ({ data: null, error: null })
    await expect(stergeOrfani(client, 1, 50, preview, opt)).rejects.toThrow('necunoscut')
  })

  it('nu traversează directoare și nu acceptă preview de la alt tronson', async () => {
    const { client, st } = clientFals([{ ...obiect(1), name: '../alt.pdf' }])
    await expect(previzualizeazaOrfani(client, 1, 50, opt)).rejects.toThrow('invalidă')
    await expect(stergeOrfani(client, 1, 50, [{ path: '1/51/alt.pdf' }], opt)).rejects.toThrow('afara')
    expect(st.stergeri).toEqual([])
  })

  it('anularea generației oprește paginarea și orice remove ulterior', async () => {
    const { client, st } = clientFals(Array.from({ length: 1001 }, (_, n) => obiect(n)))
    let viu = true
    st.laLista = () => { viu = false; return { data: st.obiecte.slice(0, 1000), error: null } }
    await expect(previzualizeazaOrfani(client, 1, 50, { ...opt, viu: () => { if (!viu) throw new Error('anulat') } })).rejects.toThrow('anulat')
    expect(st.listari).toHaveLength(1)
    expect(st.citiri).toEqual([])
    expect(st.stergeri).toEqual([])
  })

  it.each([{ data: false, error: null }, { data: 'true', error: null }, { data: null, error: { message: 'rețea' } }])('vizibilitatea surselor neconfirmată: nu interpretează [] filtrat de RLS drept zero referințe (%j)', async acces => {
    const { client, st } = clientFals([obiect(1)])
    const preview = await previzualizeazaOrfani(client, 1, 50, opt)
    st.acces = acces
    await expect(previzualizeazaOrfani(client, 1, 50, opt)).rejects.toThrow('accesul')
    await expect(stergeOrfani(client, 1, 50, preview, opt)).rejects.toThrow('accesul')
    expect(st.stergeri).toEqual([])
  })

  it('sursele cu dată sau stare necunoscută sunt păstrate, directoarele virtuale sunt ignorate', async () => {
    const { client, st } = clientFals([obiect('data'), obiect('stare'), { id: null, name: 'director', metadata: null }])
    st.sud_impartiri = [{ ...split(1, 'data', 'gata', 30), creat_la: null }, split(2, 'stare', 'necunoscut', 30)]
    expect(await previzualizeazaOrfani(client, 1, 50, opt)).toEqual([])
  })

  it('demontarea în timpul remove oprește loturile următoare', async () => {
    const { client, st } = clientFals(Array.from({ length: 101 }, (_, n) => obiect(n)))
    const preview = await previzualizeazaOrfani(client, 1, 50, opt)
    let activ = true
    st.laRemove = paths => { activ = false; return { data: paths.map(name => ({ name })), error: null } }
    await expect(stergeOrfani(client, 1, 50, preview, { ...opt, viu: () => { if (!activ) throw new Error('anulat') } })).rejects.toThrow('anulat')
    expect(st.stergeri).toHaveLength(1)
  })

  it('un nume străin în răspunsul remove nu este numărat ca succes', async () => {
    const { client, st } = clientFals([obiect(1)])
    const preview = await previzualizeazaOrfani(client, 1, 50, opt)
    st.laRemove = () => ({ data: [{ name: '1/51/alt.pdf' }], error: null })
    await expect(stergeOrfani(client, 1, 50, preview, opt)).rejects.toThrow('nu s-a putut verifica')
  })
})
