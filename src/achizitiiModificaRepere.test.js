import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { planModificareRepere, scrieModificariRepere, instantaneuReper, motivNestergere, stergeReper } from './achizitiiModificaRepere.js'

// B1: o comandă emisă (aprobată) nu mai poate fi umflată din „✏️ Modifică repere”; scăderea / 0 rămân permise.
const baza = [
  { id: 11, denumire: 'Țeavă PE Dn110', cantitate: 10, observatii: null, cantitate_primita: null, cantitate_intrata_stoc: 0 },
  { id: 12, denumire: 'Robinet Dn50', cantitate: 2.5, observatii: 'alb', cantitate_primita: null, cantitate_intrata_stoc: 0 },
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

  it('scăderea și 0 (sau gol) trec, cu CAS pe cantitatea și observațiile văzute la deschidere', () => {
    const r = planModificareRepere(baza, { 11: { cantitate: '4', observatii: ' livrează doar 4 ' }, 12: { cantitate: '' } })
    expect(r.eroare).toBe('')
    expect(r.actualizari).toEqual([
      { id: 11, cantitateVeche: 10, observatiiVechi: null, patch: { cantitate: 4, observatii: 'livrează doar 4' } },
      { id: 12, cantitateVeche: 2.5, observatiiVechi: 'alb', patch: { cantitate: 0, observatii: null } },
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

  // review 26.12 (P1): după recepția parțială 4 din 10, „0” ar lăsa cantitate_primita = 4 → marfa intră în stoc deși comanda spune 0
  it('sub cantitatea deja PRIMITĂ = refuz (returul e calea pentru marfa primită); egal cu primita trece', () => {
    const primit = [{ ...baza[0], cantitate_primita: 4 }]
    const r = planModificareRepere(primit, { 11: { cantitate: '0' } })
    expect(r.eroare).toMatch(/s-au primit deja 4/)
    expect(r.eroare).toMatch(/Retur/)
    expect(planModificareRepere(primit, { 11: { cantitate: '3' } }).eroare).toMatch(/primit/)
    expect(planModificareRepere(primit, { 11: { cantitate: '4' } })).toEqual({ eroare: '', actualizari: [{ id: 11, cantitateVeche: 10, observatiiVechi: null, patch: { cantitate: 4, observatii: null } }] })
    // primita 0 (reper anulat de furnizor): 0 rămâne permis
    expect(planModificareRepere([{ ...baza[0], cantitate_primita: 0 }], { 11: { cantitate: '0' } }).eroare).toBe('')
  })

  // review 26.12 (P2): 1.2345 era acceptat aici, dar predarea / transportul direct refuză peste 3 zecimale
  it('mai mult de 3 zecimale = refuz aici, nu mai târziu la predare', () => {
    expect(planModificareRepere(baza, { 11: { cantitate: '1.2345' } }).eroare).toMatch(/3 zecimale/)
    expect(planModificareRepere(baza, { 11: { cantitate: '1,2345' } }).eroare).toMatch(/3 zecimale/)
    expect(planModificareRepere(baza, { 11: { cantitate: '1.234' } }).eroare).toBe('')
  })

  it('instantaneul ia doar câmpurile de care depind planul și CAS-ul', () => {
    expect(instantaneuReper({ id: 1, denumire: 'X', cantitate: 5, observatii: undefined, pret_unitar: 9, cantitate_primita: 2, cantitate_intrata_stoc: 1, um: 'buc' }))
      .toEqual({ id: 1, denumire: 'X', cantitate: 5, observatii: null, cantitate_primita: 2, cantitate_intrata_stoc: 1 })
  })

  // client fals: rândul din bază are cantitate + observații; UPDATE-ul cu .eq('cantitate', veche) + .eq/.is('observatii', vechi) atinge
  // 0 rânduri dacă oricare s-a schimbat; DELETE-ul la fel, pe cantitate
  function clientLinii(baza) {
    const scrieri = [], stergeri = []
    return {
      scrieri, stergeri,
      from: () => {
        const st = { patch: null, eq: {}, isNull: {}, del: false }
        const potriveste = x => Object.entries(st.eq).every(([c, v]) => x[c] === v) && Object.keys(st.isNull).every(c => x[c] == null)
        const q = {
          update: p => { st.patch = p; return q },
          delete: () => { st.del = true; return q },
          eq: (c, v) => { st.eq[c] = v; return q },
          is: (c, v) => { if (v !== null) throw new Error('doar IS NULL'); st.isNull[c] = true; return q },
          select: () => {
            const r = baza.find(potriveste)
            if (r && st.del) { baza.splice(baza.indexOf(r), 1); stergeri.push(r.id); return Promise.resolve({ data: [{ id: r.id }], error: null }) }
            if (r) { Object.assign(r, st.patch); scrieri.push(st.eq.id) }
            return Promise.resolve({ data: r ? [{ id: r.id }] : [], error: null })
          },
        }
        return q
      },
    }
  }

  it('CAS cu 0 rânduri: cantitatea schimbată între timp în bază NU se suprascrie, scrierea se oprește', async () => {
    const bazaServer = [{ id: 11, cantitate: 10, observatii: null }, { id: 12, cantitate: 2, observatii: 'alb' }]   // altcineva a pus 2 pe reperul 12 după deschidere (văzut: 2,5)
    const plan = planModificareRepere(baza, { 12: { cantitate: '1', observatii: 'alb' }, 11: { cantitate: '9' } })
    const c = clientLinii(bazaServer)
    const r = await scrieModificariRepere(c, plan.actualizari)
    expect(r).toEqual({ scrise: 1, conflict: true, error: null })
    expect(bazaServer.find(x => x.id === 12).cantitate).toBe(2)
    expect(c.scrieri).toEqual([11])
  })

  // review 26.12 (P2): A schimbă specificația „alb” → „negru”, B reduce cantitatea și ar rescrie „alb” peste „negru”
  it('CAS și pe observații: specificația schimbată între timp de un coleg nu e rescrisă', async () => {
    const bazaServer = [{ id: 12, cantitate: 2.5, observatii: 'negru' }]   // A a salvat „negru”; B a deschis când era „alb”
    const plan = planModificareRepere(baza, { 12: { cantitate: '2', observatii: 'alb' } })
    const r = await scrieModificariRepere(clientLinii(bazaServer), plan.actualizari)
    expect(r).toEqual({ scrise: 0, conflict: true, error: null })
    expect(bazaServer[0]).toEqual({ id: 12, cantitate: 2.5, observatii: 'negru' })
  })

  it('observații NULL la deschidere → CAS cu IS NULL (nu .eq(null), care n-ar potrivi nimic)', async () => {
    const bazaServer = [{ id: 11, cantitate: 10, observatii: null }]
    const plan = planModificareRepere(baza, { 11: { cantitate: '4', observatii: 'doar 4' } })
    expect(await scrieModificariRepere(clientLinii(bazaServer), plan.actualizari)).toEqual({ scrise: 1, conflict: false, error: null })
    expect(bazaServer[0]).toEqual({ id: 11, cantitate: 4, observatii: 'doar 4' })
  })

  it('fără schimbări între timp: toate liniile se scriu', async () => {
    const bazaServer = [{ id: 11, cantitate: 10, observatii: null }, { id: 12, cantitate: 2.5, observatii: 'alb' }]
    const plan = planModificareRepere(baza, { 11: { cantitate: '4' }, 12: { cantitate: '0' } })
    expect(await scrieModificariRepere(clientLinii(bazaServer), plan.actualizari)).toEqual({ scrise: 2, conflict: false, error: null })
    expect(bazaServer.map(x => x.cantitate)).toEqual([4, 0])
  })

  // review 26.12 (P2): ștergerea verifica doar id-ul și raporta succes și la 0 rânduri
  it('ștergerea: refuzată dacă s-a primit / a intrat ceva; altfel DELETE cu CAS pe cantitate, 0 rânduri = conflict', async () => {
    expect(motivNestergere({ denumire: 'X', cantitate_primita: 4, cantitate_intrata_stoc: 0 })).toMatch(/4 primite/)
    expect(motivNestergere({ denumire: 'X', cantitate_primita: 4, cantitate_intrata_stoc: 1 })).toMatch(/1 intrate în stoc/)
    expect(motivNestergere({ denumire: 'X', cantitate_primita: 0, cantitate_intrata_stoc: 0 })).toBe('')
    expect(motivNestergere({ denumire: 'X' })).toBe('')
    const bazaServer = [{ id: 11, cantitate: 10, observatii: null }, { id: 12, cantitate: 2, observatii: null }]
    const c = clientLinii(bazaServer)
    expect(await stergeReper(c, { id: 12, denumire: 'R', cantitate: 2.5 })).toEqual({ conflict: true })   // văzut 2,5, în bază 2
    expect(bazaServer).toHaveLength(2)
    expect(await stergeReper(c, { id: 11, denumire: 'T', cantitate: 10 })).toEqual({ sters: true })
    expect(c.stergeri).toEqual([11])
    expect((await stergeReper(c, { id: 11, denumire: 'T', cantitate: 10, cantitate_primita: 3 })).eroare).toMatch(/primite/)
  })

  it('ecranul folosește planul, scrierea cu CAS, instantaneul complet și ștergerea cu CAS', () => {
    const src = readFileSync(new URL('./Achizitii.jsx', import.meta.url), 'utf8')
    const i = src.indexOf('salveazaModificariRepere: async')
    const corp = src.slice(i, src.indexOf('deschideReceptie:', i))
    expect(corp).toMatch(/planModificareRepere\(baza, patchMap\)/)
    expect(corp).toMatch(/scrieModificariRepere\(supabase, plan\.actualizari\)/)
    expect(corp).toMatch(/const r = await stergeReper\(supabase, l\)/)
    expect(corp).not.toMatch(/\.from\('comenzi_furnizor_linii'\)/)
    expect(src).toMatch(/setBazaRepere\(\(c\.linii \|\| \[\]\)\.map\(instantaneuReper\)\)/)
  })
})
