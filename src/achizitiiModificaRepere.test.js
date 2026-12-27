import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { planModificareRepere, scrieModificariRepere, instantaneuReper, motivNestergere, stergeReper, faraReper, reconciliazaRepere, mesajReconciliere } from './achizitiiModificaRepere.js'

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

  it('scăderea și 0 (sau gol) trec, cu CAS pe cantitatea, observațiile și recepția văzute la deschidere', () => {
    const r = planModificareRepere(baza, { 11: { cantitate: '4', observatii: ' livrează doar 4 ' }, 12: { cantitate: '' } })
    expect(r.eroare).toBe('')
    expect(r.actualizari).toEqual([
      { id: 11, cantitateVeche: 10, observatiiVechi: null, primitaVeche: null, intrataVeche: 0, patch: { cantitate: 4, observatii: 'livrează doar 4' } },
      { id: 12, cantitateVeche: 2.5, observatiiVechi: 'alb', primitaVeche: null, intrataVeche: 0, patch: { cantitate: 0, observatii: null } },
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
    expect(planModificareRepere(primit, { 11: { cantitate: '4' } })).toEqual({ eroare: '', actualizari: [{ id: 11, cantitateVeche: 10, observatiiVechi: null, primitaVeche: 4, intrataVeche: 0, patch: { cantitate: 4, observatii: null } }] })
    // primita 0 (reper anulat de furnizor): 0 rămâne permis
    expect(planModificareRepere([{ ...baza[0], cantitate_primita: 0 }], { 11: { cantitate: '0' } }).eroare).toBe('')
  })

  // review 26.12 r5 (P2): A primit în surplus (comandat 10, primit 12 — recepția permite) ar fi blocat tot formularul, deși A nu se schimbă
  it('un reper primit în surplus, lăsat neschimbat sau doar cu observații noi, nu blochează restul formularului', () => {
    const surplus = [{ ...baza[0], cantitate_primita: 12 }, baza[1]]
    // A neatins (formularul trimite toate reperele), B redus 2,5 → 1
    const r = planModificareRepere(surplus, { 11: { cantitate: '10', observatii: '' }, 12: { cantitate: '1', observatii: 'alb' } })
    expect(r.eroare).toBe('')
    expect(r.actualizari.map(a => a.id)).toEqual([12])
    // doar observațiile pe A
    const r2 = planModificareRepere(surplus, { 11: { cantitate: '10', observatii: 'a venit 12, retur 2' } })
    expect(r2).toEqual({ eroare: '', actualizari: [{ id: 11, cantitateVeche: 10, observatiiVechi: null, primitaVeche: 12, intrataVeche: 0, patch: { cantitate: 10, observatii: 'a venit 12, retur 2' } }] })
    // dar reducerea lui A sub ce s-a primit rămâne refuzată
    expect(planModificareRepere(surplus, { 11: { cantitate: '9' } }).eroare).toMatch(/s-au primit deja 12/)
    // o linie neatinsă cu o cantitate care n-ar trece garda zecimalelor azi (scrisă demult) nu blochează nici ea
    expect(planModificareRepere([{ ...baza[0], cantitate: 1.0005 }], { 11: { cantitate: 1.0005, observatii: 'ok' } }).eroare).toBe('')
  })

  // review 26.12 (P2): 1.2345 era acceptat aici, dar predarea / transportul direct refuză peste 3 zecimale
  it('mai mult de 3 zecimale = refuz aici, nu mai târziu la predare', () => {
    expect(planModificareRepere(baza, { 11: { cantitate: '1.2345' } }).eroare).toMatch(/3 zecimale/)
    expect(planModificareRepere(baza, { 11: { cantitate: '1,2345' } }).eroare).toMatch(/3 zecimale/)
    expect(planModificareRepere(baza, { 11: { cantitate: '1.234' } }).eroare).toBe('')
  })

  // review 26.12 r4 (P2): 1.001 * 1000 = 1000.9999999999999 în virgulă mobilă → cantități legitime cu 3 zecimale erau refuzate
  it('3 zecimale legitime (1,001 / 1,003 / 2,007 / 8,008) trec; 1,0005 e refuzată; observațiile pe o linie cu 3 zecimale se pot salva', () => {
    for (const t of ['1.001', '1,003', '2.007', '8.008', '0.001', '9.999']) expect(planModificareRepere(baza, { 11: { cantitate: t } }).eroare, t).toBe('')
    expect(planModificareRepere(baza, { 11: { cantitate: '1.0005' } }).eroare).toMatch(/3 zecimale/)
    const r = planModificareRepere([{ ...baza[0], cantitate: 1.001 }], { 11: { cantitate: '1.001', observatii: 'notă' } })
    expect(r.eroare).toBe('')
    expect(r.actualizari[0].patch).toEqual({ cantitate: 1.001, observatii: 'notă' })
  })

  it('instantaneul ia doar câmpurile de care depind planul și CAS-ul', () => {
    expect(instantaneuReper({ id: 1, denumire: 'X', cantitate: 5, observatii: undefined, pret_unitar: 9, cantitate_primita: 2, cantitate_intrata_stoc: 1, um: 'buc' }))
      .toEqual({ id: 1, denumire: 'X', cantitate: 5, observatii: null, cantitate_primita: 2, cantitate_intrata_stoc: 1 })
  })

  // client fals: rândul din bază are cantitate + observații + recepția; UPDATE-ul cu .eq('cantitate', veche) + .eq/.is pe observații,
  // cantitate_primita, cantitate_intrata_stoc atinge 0 rânduri dacă oricare s-a schimbat; DELETE-ul la fel. Rândurile din „bază” au
  // coloanele reale (primita NULL = nicio recepție, intrată 0), ca în producție; .eq(c, undefined) nu potrivește nimic (ca PostgREST).
  const rs = o => ({ cantitate_primita: null, cantitate_intrata_stoc: 0, ...o })
  function clientLinii(baza) {
    const scrieri = [], stergeri = []
    return {
      scrieri, stergeri,
      from: () => {
        const st = { patch: null, eq: {}, isNull: {}, del: false }
        const potriveste = x => Object.entries(st.eq).every(([c, v]) => v !== undefined && x[c] === v) && Object.keys(st.isNull).every(c => x[c] == null)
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
    const bazaServer = [rs({ id: 11, cantitate: 10, observatii: null }), rs({ id: 12, cantitate: 2, observatii: 'alb' })]   // altcineva a pus 2 pe reperul 12 după deschidere (văzut: 2,5)
    const plan = planModificareRepere(baza, { 12: { cantitate: '1', observatii: 'alb' }, 11: { cantitate: '9' } })
    const c = clientLinii(bazaServer)
    const r = await scrieModificariRepere(c, plan.actualizari)
    expect(r).toEqual({ scrise: 1, conflict: true, error: null })
    expect(bazaServer.find(x => x.id === 12).cantitate).toBe(2)
    expect(c.scrieri).toEqual([11])
  })

  // review 26.12 (P2): A schimbă specificația „alb” → „negru”, B reduce cantitatea și ar rescrie „alb” peste „negru”
  it('CAS și pe observații: specificația schimbată între timp de un coleg nu e rescrisă', async () => {
    const bazaServer = [rs({ id: 12, cantitate: 2.5, observatii: 'negru' })]   // A a salvat „negru”; B a deschis când era „alb”
    const plan = planModificareRepere(baza, { 12: { cantitate: '2', observatii: 'alb' } })
    const r = await scrieModificariRepere(clientLinii(bazaServer), plan.actualizari)
    expect(r).toEqual({ scrise: 0, conflict: true, error: null })
    expect(bazaServer[0]).toEqual(rs({ id: 12, cantitate: 2.5, observatii: 'negru' }))
  })

  it('observații NULL la deschidere → CAS cu IS NULL (nu .eq(null), care n-ar potrivi nimic)', async () => {
    const bazaServer = [rs({ id: 11, cantitate: 10, observatii: null })]
    const plan = planModificareRepere(baza, { 11: { cantitate: '4', observatii: 'doar 4' } })
    expect(await scrieModificariRepere(clientLinii(bazaServer), plan.actualizari)).toEqual({ scrise: 1, conflict: false, error: null })
    expect(bazaServer[0]).toEqual(rs({ id: 11, cantitate: 4, observatii: 'doar 4' }))
  })

  it('fără schimbări între timp: toate liniile se scriu', async () => {
    const bazaServer = [rs({ id: 11, cantitate: 10, observatii: null }), rs({ id: 12, cantitate: 2.5, observatii: 'alb' })]
    const plan = planModificareRepere(baza, { 11: { cantitate: '4' }, 12: { cantitate: '0' } })
    expect(await scrieModificariRepere(clientLinii(bazaServer), plan.actualizari)).toEqual({ scrise: 2, conflict: false, error: null })
    expect(bazaServer.map(x => x.cantitate)).toEqual([4, 0])
  })

  // review 26.12 r4 (P1): deschis cu primita NULL, un coleg recepționează 4, omul salvează 0 → comandat 0 cu 4 primite (UPDATE-ul trecea)
  it('recepția făcută între deschidere și salvare = conflict (CAS și pe cantitate_primita / cantitate_intrata_stoc), rândul rămâne', async () => {
    const bazaServer = [rs({ id: 11, cantitate: 10, observatii: null, cantitate_primita: 4 })]
    const plan = planModificareRepere(baza, { 11: { cantitate: '0' } })   // planul nu știe de recepție (instantaneul: primita NULL)
    expect(plan.eroare).toBe('')
    expect(await scrieModificariRepere(clientLinii(bazaServer), plan.actualizari)).toEqual({ scrise: 0, conflict: true, error: null })
    expect(bazaServer[0]).toEqual(rs({ id: 11, cantitate: 10, observatii: null, cantitate_primita: 4 }))
    // la fel dacă marfa a intrat în stoc între timp
    const b2 = [rs({ id: 11, cantitate: 10, observatii: null, cantitate_intrata_stoc: 2 })]
    expect(await scrieModificariRepere(clientLinii(b2), plan.actualizari)).toEqual({ scrise: 0, conflict: true, error: null })
    expect(b2[0].cantitate).toBe(10)
    // recepția văzută la deschidere (primita 4) e potrivită cu .eq, nu cu IS NULL
    const b3 = [rs({ id: 11, cantitate: 10, observatii: null, cantitate_primita: 4 })]
    const plan3 = planModificareRepere([{ ...baza[0], cantitate_primita: 4 }], { 11: { cantitate: '4' } })
    expect(await scrieModificariRepere(clientLinii(b3), plan3.actualizari)).toEqual({ scrise: 1, conflict: false, error: null })
    expect(b3[0].cantitate).toBe(4)
  })

  // review 26.12 (P2): ștergerea verifica doar id-ul și raporta succes și la 0 rânduri
  it('ștergerea: refuzată dacă s-a primit / a intrat ceva; altfel DELETE cu CAS pe cantitate, 0 rânduri = conflict', async () => {
    expect(motivNestergere({ denumire: 'X', cantitate_primita: 4, cantitate_intrata_stoc: 0 })).toMatch(/4 primite/)
    expect(motivNestergere({ denumire: 'X', cantitate_primita: 4, cantitate_intrata_stoc: 1 })).toMatch(/1 intrate în stoc/)
    expect(motivNestergere({ denumire: 'X', cantitate_primita: 0, cantitate_intrata_stoc: 0 })).toBe('')
    expect(motivNestergere({ denumire: 'X' })).toBe('')
    const bazaServer = [rs({ id: 11, cantitate: 10, observatii: null }), rs({ id: 12, cantitate: 2, observatii: null }), rs({ id: 13, cantitate: 5, cantitate_primita: 1 })]
    const c = clientLinii(bazaServer)
    expect(await stergeReper(c, { id: 12, denumire: 'R', cantitate: 2.5, cantitate_primita: null, cantitate_intrata_stoc: 0 })).toEqual({ conflict: true })   // văzut 2,5, în bază 2
    expect(bazaServer).toHaveLength(3)
    // r4 (P1): recepție făcută între afișare și click (văzut: nimic primit; în bază: 1 primit) → conflict, rândul rămâne
    expect(await stergeReper(c, { id: 13, denumire: 'P', cantitate: 5, cantitate_primita: null, cantitate_intrata_stoc: 0 })).toEqual({ conflict: true })
    expect(bazaServer).toHaveLength(3)
    expect(await stergeReper(c, { id: 11, denumire: 'T', cantitate: 10, cantitate_primita: null, cantitate_intrata_stoc: 0 })).toEqual({ sters: true })
    expect(c.stergeri).toEqual([11])
    expect((await stergeReper(c, { id: 13, denumire: 'P', cantitate: 5, cantitate_primita: 1 })).eroare).toMatch(/primite/)
  })

  // review 26.12 r2 (P1, regresie): modific 3 repere 10 → 8 / 7 / 6, apoi îl șterg pe al doilea. Reperul șters rămânea în repereLocal și
  // bazaRepere → planul îl mai vedea, scrierea lui dădea conflict (rândul nu mai există), formularul se închidea: în bază 8 și 10 (6 pierdut).
  it('reperul șters iese din valorile locale și din instantaneu: restul modificărilor (8 și 6) se salvează, fără conflict', async () => {
    const baza3 = [rs({ id: 11, denumire: 'A', cantitate: 10, observatii: null }), rs({ id: 12, denumire: 'B', cantitate: 10, observatii: null }), rs({ id: 13, denumire: 'C', cantitate: 10, observatii: null })]
    const local = { 11: { cantitate: '8', observatii: '' }, 12: { cantitate: '7', observatii: '' }, 13: { cantitate: '6', observatii: '' } }
    const server = () => [rs({ id: 11, cantitate: 10, observatii: null }), rs({ id: 13, cantitate: 10, observatii: null })]   // 12 a fost șters
    // comportamentul de azi (starea neatinsă): planul conține și 12 → scrierea se oprește după 11 cu conflict, 13 rămâne 10
    const p0 = planModificareRepere(baza3, local)
    expect(p0.actualizari.map(a => a.id)).toEqual([11, 12, 13])
    const s0 = server()
    expect(await scrieModificariRepere(clientLinii(s0), p0.actualizari)).toEqual({ scrise: 1, conflict: true, error: null })
    expect(s0.map(x => x.cantitate)).toEqual([8, 10])
    // după scoatere: planul are doar 11 și 13, amândouă se scriu
    const s = faraReper(local, baza3, 12)
    expect(Object.keys(s.repereLocal)).toEqual(['11', '13'])
    expect(s.bazaRepere.map(b => b.id)).toEqual([11, 13])
    expect(local[12]).toEqual({ cantitate: '7', observatii: '' })   // intrarea veche nu e mutată (obiecte noi)
    expect(s.repereLocal[11]).toBe(local[11])
    const p = planModificareRepere(s.bazaRepere, s.repereLocal)
    expect(p.eroare).toBe('')
    expect(p.actualizari.map(a => a.id)).toEqual([11, 13])
    const s1 = server()
    expect(await scrieModificariRepere(clientLinii(s1), p.actualizari)).toEqual({ scrise: 2, conflict: false, error: null })
    expect(s1.map(x => x.cantitate)).toEqual([8, 6])
    // cheia poate veni ca text (din id-ul rândului) sau număr
    expect(Object.keys(faraReper(local, baza3, '12').repereLocal)).toEqual(['11', '13'])
    expect(faraReper(local, baza3, '12').bazaRepere.map(b => b.id)).toEqual([11, 13])
    expect(faraReper(undefined, undefined, 1)).toEqual({ repereLocal: {}, bazaRepere: [] })
  })

  // review 26.12 r2 (P2): ștergerea compara cantitatea și recepția, dar nu observațiile schimbate între timp de un coleg
  it('ștergerea compară și observațiile văzute: specificația schimbată între timp = conflict, rândul rămâne', async () => {
    const bazaServer = [rs({ id: 11, cantitate: 10, observatii: 'negru' }), rs({ id: 12, cantitate: 3, observatii: null })]
    const c = clientLinii(bazaServer)
    expect(await stergeReper(c, { id: 11, denumire: 'T', cantitate: 10, observatii: 'alb', cantitate_primita: null, cantitate_intrata_stoc: 0 })).toEqual({ conflict: true })
    expect(bazaServer).toHaveLength(2)
    expect(await stergeReper(c, { id: 11, denumire: 'T', cantitate: 10, observatii: 'negru', cantitate_primita: null, cantitate_intrata_stoc: 0 })).toEqual({ sters: true })
    // observații NULL la afișare → IS NULL (nu .eq(null))
    expect(await stergeReper(c, { id: 12, denumire: 'U', cantitate: 3, observatii: null, cantitate_primita: null, cantitate_intrata_stoc: 0 })).toEqual({ sters: true })
    expect(c.stergeri).toEqual([11, 12])
  })

  // review r3 (P1, regresie): modific A/B/C 10 → 8/7/6; colegul șterge B, eu șterg D. Reîncărcarea ascundea B de pe ecran, dar B rămânea în
  // stările panoului → conflict la salvare, panoul se închidea: în bază 8 și 10 (6 pierdut). Main dădea 8 și 6.
  describe('reconcilierea panoului la reîncărcarea comenzii', () => {
    const rs4 = () => [rs({ id: 11, denumire: 'A', cantitate: 10, observatii: null }), rs({ id: 12, denumire: 'B', cantitate: 10, observatii: null }), rs({ id: 13, denumire: 'C', cantitate: 10, observatii: null }), rs({ id: 14, denumire: 'D', cantitate: 10, observatii: null })]
    const local4 = () => ({ 11: { cantitate: '8', observatii: '' }, 12: { cantitate: '7', observatii: '' }, 13: { cantitate: '6', observatii: '' }, 14: { cantitate: '10', observatii: '' } })

    it('B șters de coleg + D șters de mine: după reîncărcare B și D ies din ambele stări, 8 și 6 rămân în panou și se scriu amândouă', async () => {
      const baza4 = rs4().map(instantaneuReper)
      // eu șterg D (ștergerea reușită scoate D din stări, apoi loadAll aduce comanda fără B și fără D)
      const dupaD = faraReper(local4(), baza4, 14)
      const liniiNoi = rs4().filter(l => l.id !== 12 && l.id !== 14)
      const r = reconciliazaRepere(dupaD.repereLocal, dupaD.bazaRepere, liniiNoi)
      expect(r.disparute).toEqual(['B'])
      expect(r.schimbate).toEqual([])
      expect(Object.keys(r.repereLocal)).toEqual(['11', '13'])
      expect(r.repereLocal[11]).toEqual({ cantitate: '8', observatii: '' })   // modificările nesalvate au rămas
      expect(r.repereLocal[13]).toEqual({ cantitate: '6', observatii: '' })
      expect(r.bazaRepere.map(b => b.id)).toEqual([11, 13])
      const plan = planModificareRepere(r.bazaRepere, r.repereLocal)
      expect(plan.eroare).toBe('')
      const server = liniiNoi.map(l => ({ ...l }))
      expect(await scrieModificariRepere(clientLinii(server), plan.actualizari)).toEqual({ scrise: 2, conflict: false, error: null })
      expect(server.map(x => x.cantitate)).toEqual([8, 6])
      expect(mesajReconciliere(r)).toMatch(/„B” nu mai e în comandă \(șters între timp\): a ieșit din panou\. Restul modificărilor nesalvate au rămas în panou\./)
    })

    it('conflictul la salvare (B șters între timp, A scris deja cu 8): după reîncărcare panoul are A = 8 (propria scriere, fără notă), C = 6 nesalvat; a doua salvare scrie doar C', async () => {
      const baza3 = rs4().slice(0, 3).map(instantaneuReper)
      const local = { 11: { cantitate: '8', observatii: '' }, 12: { cantitate: '7', observatii: '' }, 13: { cantitate: '6', observatii: '' } }
      const server = [rs({ id: 11, denumire: 'A', cantitate: 10, observatii: null }), rs({ id: 13, denumire: 'C', cantitate: 10, observatii: null })]   // B șters de coleg
      const p0 = planModificareRepere(baza3, local)
      expect(await scrieModificariRepere(clientLinii(server), p0.actualizari)).toEqual({ scrise: 1, conflict: true, error: null })   // A scris, B conflict, C neatins
      expect(server.map(x => x.cantitate)).toEqual([8, 10])
      // ecranul NU închide panoul: reîncarcă, iar panoul se reconciliază cu comanda recitită
      const r = reconciliazaRepere(local, baza3, server)
      expect(r.disparute).toEqual(['B'])
      expect(r.schimbate).toEqual([])                                   // A = 8 în bază și 8 în panou: propria scriere, nu o schimbare a colegului
      expect(r.bazaRepere).toEqual([instantaneuReper(server[0]), baza3[2]])   // instantaneul lui A e cel nou (CAS pe 8), al lui C e cel vechi
      expect(r.repereLocal).toEqual({ 11: local[11], 13: local[13] })
      const p1 = planModificareRepere(r.bazaRepere, r.repereLocal)
      expect(p1.actualizari.map(a => a.id)).toEqual([13])
      expect(await scrieModificariRepere(clientLinii(server), p1.actualizari)).toEqual({ scrise: 1, conflict: false, error: null })
      expect(server.map(x => x.cantitate)).toEqual([8, 6])
    })

    it('reper schimbat de coleg (B 10 → 9 cât eu tastam 7): panoul ia valorile din bază pe B, cu notă; A și C păstrează ce am scris', () => {
      const baza3 = rs4().slice(0, 3).map(instantaneuReper)
      const local = { 11: { cantitate: '8', observatii: '' }, 12: { cantitate: '7', observatii: '' }, 13: { cantitate: '6', observatii: '' } }
      const liniiNoi = [rs({ id: 11, denumire: 'A', cantitate: 10, observatii: null }), rs({ id: 12, denumire: 'B', cantitate: 9, observatii: 'doar 9' }), rs({ id: 13, denumire: 'C', cantitate: 10, observatii: null })]
      const r = reconciliazaRepere(local, baza3, liniiNoi)
      expect(r.disparute).toEqual([])
      expect(r.schimbate).toEqual(['B'])
      expect(r.repereLocal).toEqual({ 11: local[11], 12: { cantitate: 9, observatii: 'doar 9' }, 13: local[13] })
      expect(r.bazaRepere[1]).toEqual(instantaneuReper(liniiNoi[1]))
      expect(mesajReconciliere(r)).toMatch(/„B” s-a schimbat între timp în bază: panoul arată acum valorile din bază; reia modificarea pe el\./)
      // planul de după: 7-ul meu pe B nu mai e scris orbește; B nu intră în plan, A și C da, cu CAS pe instantaneele lor
      const p = planModificareRepere(r.bazaRepere, r.repereLocal)
      expect(p.actualizari.map(a => a.id)).toEqual([11, 13])
      // și recepția făcută între timp pe B (primita 4) contează ca schimbare: CAS-ul următor o vede
      const r2 = reconciliazaRepere(local, baza3, [liniiNoi[0], rs({ id: 12, denumire: 'B', cantitate: 10, observatii: null, cantitate_primita: 4 }), liniiNoi[2]])
      expect(r2.schimbate).toEqual(['B'])
      expect(r2.bazaRepere[1].cantitate_primita).toBe(4)
    })

    it('reper nou apărut în bază intră cu valorile lui; nimic schimbat = aceleași obiecte (fără re-randare); stări goale', () => {
      const baza3 = rs4().slice(0, 3).map(instantaneuReper)
      const local = local4()
      delete local[14]
      const r = reconciliazaRepere(local, baza3, [...rs4().slice(0, 3), rs({ id: 15, denumire: 'E', cantitate: 3, observatii: 'nou' })])
      expect(r.bazaRepere.map(b => b.id)).toEqual([11, 12, 13, 15])
      expect(r.repereLocal[15]).toEqual({ cantitate: 3, observatii: 'nou' })
      expect(r.repereLocal[12]).toBe(local[12])
      expect(r.disparute).toEqual([]); expect(r.schimbate).toEqual([])
      expect(mesajReconciliere(r)).toBe('')
      const acelasi = reconciliazaRepere(local, baza3, rs4().slice(0, 3))
      expect(acelasi.repereLocal).toBe(local)
      expect(acelasi.bazaRepere).toBe(baza3)
      expect(reconciliazaRepere(undefined, undefined, [])).toEqual({ repereLocal: {}, bazaRepere: [], disparute: [], schimbate: [] })
      expect(mesajReconciliere({ disparute: ['A', 'B'], schimbate: ['C', 'D'] })).toMatch(/„A”, „B” nu mai sunt în comandă .* au ieșit din panou\. „C”, „D” s-au schimbat între timp în bază: .* reia modificarea pe ele\./)
    })
  })

  it('ecranul folosește planul, scrierea cu CAS, instantaneul complet și ștergerea cu CAS; reperul șters iese din starea panoului', () => {
    const src = readFileSync(new URL('./Achizitii.jsx', import.meta.url), 'utf8').replace(/\r/g, '')
    const i = src.indexOf('salveazaModificariRepere: async')
    const corp = src.slice(i, src.indexOf('deschideReceptie:', i))
    expect(corp).toMatch(/planModificareRepere\(baza, patchMap\)/)
    expect(corp).toMatch(/scrieModificariRepere\(supabase, plan\.actualizari\)/)
    expect(corp).toMatch(/const r = await stergeReper\(supabase, l\)/)
    expect(corp).not.toMatch(/\.from\('comenzi_furnizor_linii'\)/)
    expect(src).toMatch(/setBazaRepere\(\(c\.linii \|\| \[\]\)\.map\(instantaneuReper\)\)/)
    // r3 (P1): conflictul / eroarea după scrieri parțiale reîncarcă, dar NU închid panoul (return false); panoul se reconciliază la [c.linii]
    const sv = corp.slice(0, corp.indexOf('stergeLinie: async'))
    expect(sv).toMatch(/if \(r\.conflict\) \{\n[^\n]*showToast\([^\n]*panoul rămâne deschis[^\n]*\n\s*await loadAll\(\)\n\s*return false\n\s*\}/)
    expect(sv).toMatch(/if \(r\.error\) \{\n[^\n]*showToast\([^\n]*\n\s*if \(r\.scrise\) await loadAll\(\)\n\s*return false\n\s*\}/)
    expect(sv).not.toMatch(/return true\n\s*\}\n\s*if \(r\.error\)/)
    expect(src).toMatch(/useEffect\(\(\) => \{\n\s*if \(!editRepere\) return\n\s*const r = reconciliazaRepere\(repereLocal, bazaRepere, c\.linii\)\n\s*if \(r\.repereLocal === repereLocal && r\.bazaRepere === bazaRepere\) return\n\s*setRepereLocal\(r\.repereLocal\)\n\s*setBazaRepere\(r\.bazaRepere\)\n\s*const nota = mesajReconciliere\(r\)\n\s*if \(nota\) setNotaRepere\(nota\)\n\s*\}, \[c\.linii\]\)/)
    expect(src).toMatch(/\{notaRepere && <div[^\n]*>\{notaRepere\}<\/div>\}/)
    // r2: ștergerea întoarce true DOAR după rândul șters efectiv (refuz / conflict / eroare = false), iar panoul scoate reperul din ambele stări
    const st = corp.slice(corp.indexOf('stergeLinie: async'))
    expect(st).toMatch(/IREVERSIBIL\.`\)\) return false/)
    expect(st).toMatch(/if \(r\.eroare\) \{ showToast\(r\.eroare, 'error'\); return false \}/)
    expect(st).toMatch(/if \(r\.conflict\) \{[^\n]*await loadAll\(\); return false \}/)
    expect(st).toMatch(/await loadAll\(\)\n\s*return true\n\s*\} catch \(e\) \{ showToast\('Eroare: ' \+ mesajEroareCF\(e\), 'error'\); return false \}/)
    expect(src).toMatch(/const stergeReperLocal = async \(l\) => \{\n\s*if \(!\(await actions\.stergeLinie\(c, l\)\)\) return\n\s*setRepereLocal\(p => faraReper\(p, \[\], l\.id\)\.repereLocal\)\n\s*setBazaRepere\(b => faraReper\(\{\}, b, l\.id\)\.bazaRepere\)\n\s*\}/)
    expect(src).toMatch(/onClick=\{\(\) => stergeReperLocal\(l\)\}/)
    expect(src).not.toMatch(/onClick=\{\(\) => actions\.stergeLinie\(c, l\)\}/)
  })
})
