import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { planModificareRepere, scrieModificariRepere } from './achizitiiModificaRepere.js'

// B1: o comandă emisă (aprobată) nu mai poate fi umflată din „✏️ Modifică repere”; scăderea / 0 rămân permise.
const baza = [
  { id: 11, denumire: 'Țeavă PE Dn110', cantitate: 10, observatii: null },
  { id: 12, denumire: 'Robinet Dn50', cantitate: 2.5, observatii: 'alb' },
]

describe('planModificareRepere — după emitere cantitatea doar scade', () => {
  it('creșterea 10 → 100 e refuzată, nimic de scris', () => {
    const r = planModificareRepere(baza, { 11: { cantitate: '100', observatii: '' } })
    expect(r.eroare).toMatch(/nu poate crește/)
    expect(r.eroare).toMatch(/10 → 100/)
    expect(r.actualizari).toEqual([])
  })

  it('creșterea pe O linie oprește tot formularul (nici liniile corecte nu pleacă)', () => {
    const r = planModificareRepere(baza, { 11: { cantitate: '5' }, 12: { cantitate: '2.6' } })
    expect(r.eroare).toMatch(/Robinet/)
    expect(r.actualizari).toEqual([])
  })

  it('scăderea și 0 (sau gol) trec, cu CAS pe cantitatea văzută la deschidere', () => {
    const r = planModificareRepere(baza, { 11: { cantitate: '4', observatii: ' livrează doar 4 ' }, 12: { cantitate: '' } })
    expect(r.eroare).toBe('')
    expect(r.actualizari).toEqual([
      { id: 11, cantitateVeche: 10, patch: { cantitate: 4, observatii: 'livrează doar 4' } },
      { id: 12, cantitateVeche: 2.5, patch: { cantitate: 0, observatii: null } },
    ])
  })

  it('aceeași cantitate și aceleași observații = nicio scriere', () => {
    expect(planModificareRepere(baza, { 11: { cantitate: '10', observatii: '' }, 12: { cantitate: 2.5, observatii: 'alb' } }))
      .toEqual({ eroare: '', actualizari: [] })
  })

  it('prețul nu pleacă niciodată din formular, chiar dacă apare în ce s-a trimis', () => {
    const r = planModificareRepere(baza, { 11: { cantitate: '9', pret_unitar: 999, observatii: '' } })
    expect(Object.keys(r.actualizari[0].patch).sort()).toEqual(['cantitate', 'observatii'])
  })

  it('valori invalide / negative / reper dispărut = eroare', () => {
    expect(planModificareRepere(baza, { 11: { cantitate: '-1' } }).eroare).not.toBe('')
    expect(planModificareRepere(baza, { 11: { cantitate: 'abc' } }).eroare).not.toBe('')
    expect(planModificareRepere(baza, { 99: { cantitate: '1' } }).eroare).toMatch(/nu mai e/)
  })

  // client fals: rândul din bază are o cantitate; UPDATE-ul cu .eq('cantitate', veche) atinge 0 rânduri dacă ea s-a schimbat
  function clientLinii(baza) {
    const scrieri = []
    return {
      scrieri,
      from: () => {
        const st = { patch: null, eq: {} }
        const q = {
          update: p => { st.patch = p; return q },
          eq: (c, v) => { st.eq[c] = v; return q },
          select: () => {
            const r = baza.find(x => x.id === st.eq.id && x.cantitate === st.eq.cantitate)
            if (r) { Object.assign(r, st.patch); scrieri.push(st.eq.id) }
            return Promise.resolve({ data: r ? [{ id: r.id }] : [], error: null })
          },
        }
        return q
      },
    }
  }

  it('CAS cu 0 rânduri: cantitatea schimbată între timp în bază NU se suprascrie, scrierea se oprește', async () => {
    const bazaServer = [{ id: 11, cantitate: 10 }, { id: 12, cantitate: 2 }]   // altcineva a pus 2 pe reperul 12 după deschidere (văzut: 2,5)
    const plan = planModificareRepere(baza, { 12: { cantitate: '1', observatii: 'alb' }, 11: { cantitate: '9' } })
    const c = clientLinii(bazaServer)
    const r = await scrieModificariRepere(c, plan.actualizari)
    expect(r).toEqual({ scrise: 1, conflict: true, error: null })
    expect(bazaServer.find(x => x.id === 12).cantitate).toBe(2)
    expect(c.scrieri).toEqual([11])
  })

  it('fără schimbări între timp: toate liniile se scriu', async () => {
    const bazaServer = [{ id: 11, cantitate: 10 }, { id: 12, cantitate: 2.5 }]
    const plan = planModificareRepere(baza, { 11: { cantitate: '4' }, 12: { cantitate: '0' } })
    expect(await scrieModificariRepere(clientLinii(bazaServer), plan.actualizari)).toEqual({ scrise: 2, conflict: false, error: null })
    expect(bazaServer.map(x => x.cantitate)).toEqual([4, 0])
  })

  it('ecranul folosește planul și scrierea cu CAS', () => {
    const src = readFileSync(new URL('./Achizitii.jsx', import.meta.url), 'utf8')
    const i = src.indexOf('salveazaModificariRepere: async')
    const corp = src.slice(i, src.indexOf('stergeLinie: async', i))
    expect(corp).toMatch(/planModificareRepere\(baza, patchMap\)/)
    expect(corp).toMatch(/scrieModificariRepere\(supabase, plan\.actualizari\)/)
    expect(corp).not.toMatch(/\.from\('comenzi_furnizor_linii'\)/)
  })
})
