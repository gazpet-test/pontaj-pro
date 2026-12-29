// Salvarea comenzii pe server (20270326a): încărcătura din ecran, planul cu cheie de intenție, citirea răspunsului, reconcilierea după conflict
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import {
  RPC_SALVARE, cititLinie, linieFormularDinComanda, liniiFormularPentruServer, liniiExistentePentruServer, planSalvare, rezultatSalvare,
  reconciliazaFormularDupaConflict, MESAJ_CONFLICT, diferenteAntet, rezolvaConflictFormular, pdfEmitere,
  pdfInListare, eDuplicatStorage, decizieReluareEmitere, utilizatorEmitere,
  executaIntentie, reiaIntentie, renuntaIntentie, alegeIntentieVeche, descriereIntentie, comandaDinCerere, amprentaIntentie,
  cuStareCitita, COD_EMISA_INTRE_TIMP, MESAJ_EMISA_INTRE_TIMP,
} from './achizitiiSalvare.js'
import { registruPlanuri, executaPlan, ID_PLAN, mesajEroareCF } from './achizitiiRetur.js'

const citeste = f => readFileSync(new URL('./' + f, import.meta.url), 'utf8').replace(/\r/g, '')
const L = (id, extra = {}) => ({ id, denumire: 'Teava ' + id, um: 'm', cantitate: '8.000', pret_unitar: '100.00', termen_livrare: null, observatii: null, comanda_linie_id: null, display_order: id, ...extra })
const memorie = () => { const m = new Map(); return { getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k) } }

describe('valorile citite și rândurile formularului', () => {
  it('cititLinie păstrează EXACT ce a venit din bază (text numeric, null-uri), pe cele 7 coloane comparate de server', () => {
    expect(cititLinie(L(1, { comanda_linie_id: 44, termen_livrare: '2027-01-10' }))).toEqual({
      denumire: 'Teava 1', um: 'm', cantitate: '8.000', pret_unitar: '100.00', termen_livrare: '2027-01-10', observatii: null, comanda_linie_id: 44,
    })
    expect(cititLinie({ id: 2 })).toEqual({ denumire: null, um: null, cantitate: null, pret_unitar: null, termen_livrare: null, observatii: null, comanda_linie_id: null })
  })
  it('rândul formularului pentru un reper existent poartă id, legătura, valorile citite și desprinde = false', () => {
    const r = linieFormularDinComanda(L(3, { comanda_linie_id: 9, observatii: 'STAS' }), 'k3')
    expect(r).toMatchObject({ _k: 'k3', id: 3, comanda_linie_id: 9, desprinde: false, denumire: 'Teava 3', um: 'm', cantitate: '8.000', pret_unitar: '100.00', termen_livrare: '', observatii: 'STAS' })
    expect(r.citit).toEqual(cititLinie(L(3, { comanda_linie_id: 9, observatii: 'STAS' })))
  })
})

describe('încărcătura pentru server', () => {
  const comanda = { id: 7, linii: [L(1), L(2, { comanda_linie_id: 40 }), L(3)] }
  it('formular: reperele păstrate cu id + citit (fără comanda_linie_id, păstrat implicit), cele noi fără id, cele dispărute cu sterge; desprinde doar bifat', () => {
    const form = [
      { ...linieFormularDinComanda(comanda.linii[0], 'a'), cantitate: '7' },
      { ...linieFormularDinComanda(comanda.linii[1], 'b'), cantitate: '11', desprinde: true },
      { _k: 'c', denumire: ' Reper nou ', um: ' buc ', cantitate: '6', pret_unitar: '', termen_livrare: '', observatii: ' ' },
    ]
    const linii = liniiFormularPentruServer(form, comanda.linii)
    expect(linii).toEqual([
      { id: 1, citit: cititLinie(L(1)), denumire: 'Teava 1', um: 'm', cantitate: 7, pret_unitar: 100, termen_livrare: null, observatii: null, display_order: 0 },
      { id: 2, citit: cititLinie(L(2, { comanda_linie_id: 40 })), denumire: 'Teava 2', um: 'm', cantitate: 11, pret_unitar: 100, termen_livrare: null, observatii: null, display_order: 1, desprinde: true },
      { denumire: 'Reper nou', um: 'buc', cantitate: 6, pret_unitar: null, termen_livrare: null, observatii: null, display_order: 2 },
      { id: 3, citit: cititLinie(L(3)), sterge: true },
    ])
    expect(linii[0]).not.toHaveProperty('comanda_linie_id')
    expect(linii[0]).not.toHaveProperty('desprinde')
  })
  it('reper nou cu legătură explicită (din cererea internă) trimite comanda_linie_id', () => {
    expect(liniiFormularPentruServer([{ denumire: 'X', um: 'm', cantitate: 10, comanda_linie_id: 55 }], [])).toEqual([
      { denumire: 'X', um: 'm', cantitate: 10, pret_unitar: null, termen_livrare: null, observatii: null, display_order: 0, comanda_linie_id: 55 },
    ])
  })
  it('modul linii: TOATE reperele comenzii, cu valorile citite; schimbarea doar unde spune panoul (cantitate / observații / termen / ștergere)', () => {
    const linii = liniiExistentePentruServer(comanda, l => l.id === 1 ? { cantitate: 7, observatii: 'motiv' } : l.id === 3 ? { sterge: true } : null)
    expect(linii).toEqual([
      { id: 1, citit: cititLinie(L(1)), denumire: 'Teava 1', um: 'm', cantitate: 7, pret_unitar: 100, termen_livrare: null, observatii: 'motiv', display_order: 1 },
      { id: 2, citit: cititLinie(L(2, { comanda_linie_id: 40 })), denumire: 'Teava 2', um: 'm', cantitate: 8, pret_unitar: 100, termen_livrare: null, observatii: null, display_order: 2 },
      { id: 3, citit: cititLinie(L(3)), sterge: true },
    ])
    // termenele: schimbat pe un reper, gol = null, neschimbat = cel citit
    const t = liniiExistentePentruServer({ linii: [L(1, { termen_livrare: '2027-01-10' }), L(2)] }, l => l.id === 1 ? { termen_livrare: '' } : null)
    expect(t[0].termen_livrare).toBe(null); expect(t[1].termen_livrare).toBe(null)
    expect(liniiExistentePentruServer({ linii: [L(5, { termen_livrare: '2027-02-01' })] })[0].termen_livrare).toBe('2027-02-01')
  })
})

describe('planul și cheia de intenție (L04 / L05)', () => {
  it('un singur pas fn_cf_salveaza cu cheia generată ÎNAINTE de apel; comanda existentă cere versiunea; modul necunoscut = eroare', () => {
    const p = planSalvare({ comandaId: 7, versiune: '2026-12-28T10:00:00.123456+00:00', antet: { observatii: 'x' }, linii: [], mod: 'linii', gen: () => 'cheie-1' })
    expect(p).toEqual({
      pasi: [{ rpc: RPC_SALVARE, args: { p_cheie: 'cheie-1', p_comanda_id: 7, p_versiune: '2026-12-28T10:00:00.123456+00:00', p_antet: { observatii: 'x' }, p_linii: [], p_mod: 'linii' } }],
      info: { mod: 'linii', comanda_id: 7, descriere: '' },
    })
    expect(planSalvare({ comandaId: 7, versiune: null, antet: {} })).toEqual({ eroare: expect.stringMatching(/versiunea citită/) })
    expect(planSalvare({ antet: {}, linii: [{ denumire: 'a', cantitate: 1 }], gen: () => 'k' }).pasi[0].args).toMatchObject({ p_comanda_id: null, p_versiune: null, p_mod: 'salveaza' })
    expect(planSalvare({ mod: 'altceva' })).toEqual({ eroare: expect.stringMatching(/Mod de salvare/) })
  })
  it('executaPlan: planul intră în registru înaintea apelului; la rezultat necunoscut rămâne și se retrimite IDENTIC; la răspuns iese', async () => {
    const registru = registruPlanuri(memorie())
    const apeluri = []
    let cade = true
    const rpcFn = async (rpc, args) => { apeluri.push({ rpc, args, inRegistru: !!registru.citeste(ID_PLAN.salvare(7)) }); return cade ? { error: new Error('rețea'), status: 0 } : { data: { ok: true, comanda_id: 7, versiune: 'v2', linii: [] } } }
    const construieste = () => planSalvare({ comandaId: 7, versiune: 'v1', antet: {}, linii: [], mod: 'linii' })
    const r1 = await executaPlan({ registru, rpcFn, id: ID_PLAN.salvare(7), construieste })
    expect(r1.stare).toBe('necunoscut'); expect(registru.citeste(ID_PLAN.salvare(7))).not.toBeNull()
    cade = false
    const r2 = await executaPlan({ registru, rpcFn, id: ID_PLAN.salvare(7), construieste: () => { throw new Error('nu se recompune') } })
    expect(r2.stare).toBe('ok'); expect(r2.reluat).toBe(true)
    expect(apeluri).toHaveLength(2)
    expect(apeluri[1].args).toEqual(apeluri[0].args)   // aceeași cheie, aceeași încărcătură
    expect(apeluri[0].inRegistru).toBe(true)
    expect(registru.citeste(ID_PLAN.salvare(7))).toBeNull()
    expect(ID_PLAN.salvare(null)).toBe('salvare:noua'); expect(ID_PLAN.salvare(7)).toBe('salvare:7'); expect(ID_PLAN.emitere(7, 'u-1')).toBe('emitere:7:u-1')
  })
})

describe('r5 (review r63 pe #1541 r4)', () => {
  // P1: PDF-ul semnat de alt utilizator — planul emiterii e legat de cel logat
  it('planul emiterii stă pe cheia (comanda, utilizator): alt cont nu vede planul (și PDF-ul) altcuiva; fără utilizator = nicio cheie', () => {
    expect(ID_PLAN.emitere(7, 'A')).not.toBe(ID_PLAN.emitere(7, 'B'))
    expect(ID_PLAN.emitere(7, null)).toBeNull(); expect(ID_PLAN.emitere(7, ' ')).toBeNull(); expect(ID_PLAN.emitere(7)).toBeNull()
    const registru = registruPlanuri(memorie())
    const planA = planSalvare({ comandaId: 7, versiune: 'v1', antet: { data_emitere: '2026-12-28', pdf_comanda_path: '7/2026-12-28_A_comanda.pdf' }, linii: null, mod: 'emite', gen: () => 'kA' })
    expect(registru.scrie(ID_PLAN.emitere(7, 'A'), { v: 1, ...planA })).toBe(true)
    // B intră în același browser: nu găsește planul lui A → documentul se reface (cale nouă), cheie nouă
    const pB = pdfEmitere(registru.citeste(ID_PLAN.emitere(7, 'B')), () => '7/2026-12-28_B_comanda.pdf')
    expect(pB).toEqual({ cale: '7/2026-12-28_B_comanda.pdf', reluare: false })
    // A, revenit, își regăsește planul și PDF-ul lui (reluare identică)
    expect(pdfEmitere(registru.citeste(ID_PLAN.emitere(7, 'A')), () => 'nou')).toEqual({ cale: '7/2026-12-28_A_comanda.pdf', reluare: true })
  })
  it('utilizatorul emiterii = sesiunea din browser, egală cu contul paginii; lipsă / altul = nu se emite', () => {
    expect(utilizatorEmitere('u-1', 'u-1')).toEqual({ uid: 'u-1' })
    expect(utilizatorEmitere(null, 'u-1').eroare).toMatch(/nu se știe cine e logat/)
    expect(utilizatorEmitere('u-2', 'u-1').eroare).toMatch(/nu mai e cel din pagină/)
    expect(utilizatorEmitere('u-2', undefined).eroare).toMatch(/nu mai e cel din pagină/)
  })
  it('ecranul: emiterea citește sesiunea, verifică contul paginii și ține planul pe (comanda, utilizator)', () => {
    const src = citeste('Achizitii.jsx')
    const emite = src.slice(src.indexOf('  const emiteComanda = async (c) => {'), src.indexOf('  // ── TKT-2026-0347: cererile către RPC-urile 20270110a'))
    expect(emite).toMatch(/const \{ data: dSesiune \} = await supabase\.auth\.getSession\(\)\n\s*const cine = utilizatorEmitere\(dSesiune\?\.session\?\.user\?\.id, profile\?\.id\)\n\s*if \(cine\.eroare\) throw new Error\(cine\.eroare\)\n\s*const idEmitere = ID_PLAN\.emitere\(c\.id, cine\.uid\)\n\s*const planVechi = planNeconfirmat\(idEmitere\)/)
    expect(src.match(/ID_PLAN\.emitere\(/g)).toHaveLength(1)
    // sesiunea se citește înaintea PDF-ului și a oricărui apel
    expect(emite.indexOf('getSession()')).toBeLessThan(emite.indexOf('facePdf'))
  })
  // r6 (review r63 pe #1541 r5, P1 supracomandare): bifa „desprinde” din „Modifică repere” (r5) a ieșit — pe comanda emisă reducerea
  // păstrează legătura (serverul nu mai cere desprinderea), deci modul 'linii' nu rupe niciodată legătura
  it('r6: modul linii NU trimite desprinde, nici dacă schimbarea l-ar cere', () => {
    const comanda = { id: 7, linii: [L(1), L(2, { comanda_linie_id: 40 })] }
    const linii = liniiExistentePentruServer(comanda, () => ({ cantitate: 5, observatii: null, desprinde: true }))
    expect(linii[0]).not.toHaveProperty('desprinde')
    expect(linii[1]).not.toHaveProperty('desprinde')
    expect(linii[1]).toMatchObject({ id: 2, cantitate: 5 })
  })
  it('r6: panoul „Modifică repere” nu mai are bifa de desprindere; legătura e doar arătată', () => {
    const src = citeste('Achizitii.jsx')
    const panou = src.slice(src.indexOf('{editRepere && ('), src.indexOf('{/* Panel modificare termene livrare'))
    expect(panou).not.toMatch(/\.desprinde\b|desprinde:|type="checkbox"/)
    expect(panou).toMatch(/legătura rămâne și dacă micșorați cantitatea/)
    const act = src.slice(src.indexOf('    salveazaModificariRepere: async'), src.indexOf('    stergeLinie: async'))
    expect(act).not.toMatch(/desprinde/)
    expect(src).not.toMatch(/init\[l\.id\] = \{[^}]*desprinde/)
  })
  it('mesajele noilor refuzuri: sub cea primită; linia cererii deja comandată (cu numărul comenzii)', () => {
    const m = msg => mesajEroareCF({ code: 'P0001', message: msg })
    expect(m('CF_CANTITATE_SUB_PRIMIT: reperul Teava are 4 primite (cu inlocuirile asteptate); cantitatea comandata nu scade sub ele')).toMatch(/^Cantitatea comandată nu scade sub cea primită: reperul Teava are 4 primite/)
    expect(m('CF_LEGATURA_REPARTIZATA: reperul Teava al cererii interne e deja pe comanda CF-1-0023; reincarcati cererea (nimic salvat)')).toMatch(/^Reperul cererii interne e deja comandat.*CF-1-0023/)
    expect(m('CF_LEGATURA_CANTITATE: reperul X e legat')).toMatch(/bifa „desprinde de cerere”/)
  })
})

describe('r6 (review r63 pe #1541 r5): planul ține de contul logat', () => {
  const server = () => {
    const s = { cade: false, apeluri: [] }
    s.rpcFn = async (rpc, args) => { s.apeluri.push(JSON.parse(JSON.stringify({ rpc, args }))); return s.cade ? { error: new Error('rețea'), status: 0 } : { data: { ok: true, comanda_id: 7, versiune: 'v2', linii: [] } } }
    return s
  }
  const ID = ID_PLAN.salvare(7)
  const formular = (jur = true) => () => planSalvare({ comandaId: 7, versiune: 'v1', antet: { furnizor_id: 3, confirmare_juridica: jur, ...(jur ? { confirmare_juridica_reconfirmata: true } : {}) },
    linii: [{ id: 1, citit: cititLinie(L(1)), denumire: 'Teava 1', um: 'm', cantitate: 8 }], mod: 'salveaza', descriere: 'salvarea formularului comenzii CF-7' })

  // P1 (confirmarea juridică atribuită altui cont): A bifează, salvarea rămâne fără răspuns; B intră în același browser
  it('(3) planul cu confirmarea juridică a lui A: B nu-l reia (nimic trimis), nici ca „aceeași intenție”; A îl reia', async () => {
    const registru = registruPlanuri(memorie()); const s = server()
    s.cade = true
    const a = await executaIntentie({ registru, rpcFn: s.rpcFn, id: ID, construieste: formular(), utilizator: 'A' })
    expect(a.stare).toBe('necunoscut'); expect(registru.citeste(ID).utilizator).toBe('A')
    s.cade = false
    const plan = registru.citeste(ID)
    const rb = await reiaIntentie({ registru, rpcFn: s.rpcFn, id: ID, plan, utilizator: 'B' })
    expect(rb.stare).toBe('alt_cont'); expect(s.apeluri).toHaveLength(1)
    expect(rezultatSalvare(rb)).toMatchObject({ stare: 'alt_cont', mesaj: expect.stringMatching(/confirmarea juridică bifată de alt cont/) })
    // același conținut trimis de B = NU e intenția lui A (altfel ar pleca planul lui A, cu cheia lui)
    const eb = await executaIntentie({ registru, rpcFn: s.rpcFn, id: ID, construieste: formular(), utilizator: 'B' })
    expect(eb.stare).toBe('alta_intentie'); expect(s.apeluri).toHaveLength(1)
    // alegerea din card („reia”) trece prin aceeași regulă
    const al = await alegeIntentieVeche({ registru, rpcFn: s.rpcFn, id: ID, planVechi: plan, confirma: () => true, utilizator: 'B' })
    expect(al.rez.stare).toBe('alt_cont'); expect(s.apeluri).toHaveLength(1)
    expect(registru.citeste(ID)).not.toBeNull()   // planul rămâne: contul lui îl poate relua, B poate renunța la el
    // fără cont cunoscut (sesiune expirată) = nici el nu reia
    expect((await reiaIntentie({ registru, rpcFn: s.rpcFn, id: ID, plan, utilizator: null })).stare).toBe('alt_cont')
    // A reia: retrimiterea identică
    const ra = await reiaIntentie({ registru, rpcFn: s.rpcFn, id: ID, plan, utilizator: 'A' })
    expect(ra.stare).toBe('ok'); expect(s.apeluri).toHaveLength(2); expect(s.apeluri[1]).toEqual(s.apeluri[0])
  })
  it('(3) jak r1: în card sesiunea se citește DUPĂ dialog — A deschide „Reia”, sesiunea devine B cât e deschis, OK = nimic trimis', async () => {
    const registru = registruPlanuri(memorie()); const s = server()
    s.cade = true
    await executaIntentie({ registru, rpcFn: s.rpcFn, id: ID, construieste: formular(), utilizator: 'A' })
    s.cade = false
    let sesiune = 'A'
    const al = await alegeIntentieVeche({ registru, rpcFn: s.rpcFn, id: ID, planVechi: registru.citeste(ID), utilizator: async () => sesiune,
      confirma: () => { sesiune = 'B'; return true } })
    expect(al.rez.stare).toBe('alt_cont'); expect(s.apeluri).toHaveLength(1)
    sesiune = 'A'
    const al2 = await alegeIntentieVeche({ registru, rpcFn: s.rpcFn, id: ID, planVechi: registru.citeste(ID), utilizator: async () => sesiune, confirma: () => true })
    expect(al2.rez.stare).toBe('ok'); expect(s.apeluri).toHaveLength(2)
  })
  it('(3) planul scris înainte de r6 (fără cont) cu confirmarea juridică nu se reia; B renunță și salvează cu bifa lui', async () => {
    const registru = registruPlanuri(memorie()); const s = server()
    const vechi = { v: 1, creat_la: '2026-12-28T08:00:00Z', ...formular()() }
    expect(registru.scrie(ID, vechi)).toBe(true)
    const plan = registru.citeste(ID)
    expect((await reiaIntentie({ registru, rpcFn: s.rpcFn, id: ID, plan, utilizator: 'B' })).stare).toBe('alt_cont')
    expect(s.apeluri).toHaveLength(0)
    expect(renuntaIntentie({ registru, id: ID, plan })).toBe(true)
    const b = await executaIntentie({ registru, rpcFn: s.rpcFn, id: ID, construieste: formular(), utilizator: 'B' })
    expect(b.stare).toBe('ok'); expect(s.apeluri).toHaveLength(1)
  })
  it('(3) planul FĂRĂ confirmare juridică rămâne ca până acum (alt cont îl poate relua)', async () => {
    const registru = registruPlanuri(memorie()); const s = server()
    s.cade = true
    await executaIntentie({ registru, rpcFn: s.rpcFn, id: ID, construieste: formular(false), utilizator: 'A' })
    s.cade = false
    const r = await reiaIntentie({ registru, rpcFn: s.rpcFn, id: ID, plan: registru.citeste(ID), utilizator: 'B' })
    expect(r.stare).toBe('ok'); expect(s.apeluri).toHaveLength(2)
  })
  // P1 (identitatea PDF schimbată în timpul emiterii): sesiunea trece de la A la B cât se face PDF-ul
  it('(4) emiterea: sesiunea de dinaintea apelului ≠ contul PDF-ului = nimic trimis, nimic scris în registru', async () => {
    const registru = registruPlanuri(memorie()); const s = server()
    const idE = ID_PLAN.emitere(7, 'A')
    const emitere = () => planSalvare({ comandaId: 7, versiune: 'v1', antet: { data_emitere: '2026-12-28', pdf_comanda_path: '7/2026-12-28_A_comanda.pdf' }, linii: null, mod: 'emite' })
    const r = await executaIntentie({ registru, rpcFn: s.rpcFn, id: idE, construieste: emitere, utilizator: 'B', utilizatorCerut: 'A' })
    expect(r.stare).toBe('alt_cont'); expect(s.apeluri).toHaveLength(0); expect(registru.citeste(idE)).toBeNull()
    expect(rezultatSalvare(r).mesaj).toMatch(/s-a schimbat cât se pregătea documentul.*NU s-a emis.*documentul se reface/s)
    expect((await executaIntentie({ registru, rpcFn: s.rpcFn, id: idE, construieste: emitere, utilizator: null, utilizatorCerut: 'A' })).stare).toBe('alt_cont')
    // reluarea emiterii, la fel
    s.cade = true
    await executaIntentie({ registru, rpcFn: s.rpcFn, id: idE, construieste: emitere, utilizator: 'A', utilizatorCerut: 'A' })
    s.cade = false
    const rr = await reiaIntentie({ registru, rpcFn: s.rpcFn, id: idE, plan: registru.citeste(idE), utilizator: 'B', utilizatorCerut: 'A' })
    expect(rr.stare).toBe('alt_cont'); expect(s.apeluri).toHaveLength(1)
    const ra = await reiaIntentie({ registru, rpcFn: s.rpcFn, id: idE, plan: registru.citeste(idE), utilizator: 'A', utilizatorCerut: 'A' })
    expect(ra.stare).toBe('ok'); expect(s.apeluri).toHaveLength(2)
  })
  it('ecranul: fiecare trimitere citește sesiunea; emiterea cere contul PDF-ului (cine.uid) la apel', () => {
    const src = citeste('Achizitii.jsx')
    const cf = src.slice(src.indexOf('  const salvareCF = useMemo(() => {'), src.indexOf('  }, [registruCF])', src.indexOf('  const salvareCF = useMemo(() => {')))
    expect(cf).toMatch(/const uidSesiune = async \(\) => \{ const \{ data \} = await supabase\.auth\.getSession\(\); return data\?\.session\?\.user\?\.id \?\? null \}/)
    expect(cf).toMatch(/executa: async \(id, construieste, uidCerut\) => executaIntentie\(\{[^\n]*utilizator: await uidSesiune\(\), \.\.\.cerut\(uidCerut\) \}\)/)
    expect(cf).toMatch(/reia: async \(id, plan, uidCerut\) => reiaIntentie\(\{[^\n]*utilizator: await uidSesiune\(\), \.\.\.cerut\(uidCerut\) \}\)/)
    expect(cf).toMatch(/alege: \(id, planVechi\) => alegeIntentieVeche\(\{[^\n]*utilizator: uidSesiune \}\)/)
    const emite = src.slice(src.indexOf('  const emiteComanda = async (c) => {'), src.indexOf('  // ── TKT-2026-0347: cererile către RPC-urile 20270110a'))
    expect(emite).toMatch(/\? await salvareCF\.reia\(idEmitere, planVechi, cine\.uid\)/)
    expect(emite).toMatch(/\}\), cine\.uid\)\n/)
    expect(emite).toMatch(/u\.stare === 'alt_cont'\) throw new Error\(u\.mesaj\)/)
  })
})

describe('citirea răspunsului', () => {
  it('ok / conflict / refuz / necunoscut / răspuns fără corp', () => {
    expect(rezultatSalvare({ stare: 'ok', rezultate: [{ ok: true, comanda_id: 7, numar_comanda: 'CMD_1', versiune: 'v2', total_lei: 2400, linii: [], reluat: false }] }))
      .toMatchObject({ stare: 'ok', reluat: false, rezultat: { comanda_id: 7, total_lei: 2400 } })
    expect(rezultatSalvare({ stare: 'ok', reluat: true, rezultate: [{ ok: true, comanda_id: 7 }] })).toMatchObject({ stare: 'ok', reluat: true })
    expect(rezultatSalvare({ stare: 'ok', rezultate: [{ ok: false, conflict: true, comanda_id: 7, versiune: 'v3', linii: [L(1)] }] }))
      .toMatchObject({ stare: 'conflict', mesaj: MESAJ_CONFLICT, rezultat: { versiune: 'v3' } })
    expect(rezultatSalvare({ stare: 'refuz', mesaj: mesajEroareCF({ code: 'P0001', message: 'CF_LEGATURA_CANTITATE: reperul Teava e legat de cererea interna care cere 100; cantitatea nu scade sub ea' }) }))
      .toMatchObject({ stare: 'refuz', mesaj: expect.stringMatching(/^Cantitatea unui reper legat de cererea internă nu scade sub cea cerută .*: reperul Teava e legat de cererea interna care cere 100/) })
    expect(rezultatSalvare({ stare: 'necunoscut', mesaj: 'Rezultat necunoscut' })).toMatchObject({ stare: 'necunoscut', mesaj: 'Rezultat necunoscut' })
    expect(rezultatSalvare({ stare: 'ok', rezultate: [null] })).toMatchObject({ stare: 'necunoscut' })
    expect(rezultatSalvare({ stare: 'ok', rezultate: [{ ok: false }] })).toMatchObject({ stare: 'refuz' })
    expect(rezultatSalvare({ stare: 'gol' })).toMatchObject({ stare: 'gol' })
  })
  it('mesajele noilor coduri CF_* ale salvării sunt traduse (fixe sau cu detaliul serverului); pragul spune totalul', () => {
    const m = (msg, code = 'P0001') => mesajEroareCF({ code, message: msg })
    expect(m('CF_LEGATURA_DESPRINDERE: reperul X e legat de o cerere interna; ruperea legaturii se confirma explicit (desprinde)')).toMatch(/desprinde de cerere/)
    expect(m('CF_LEGATURA_MATERIAL: reperul X e legat de cererea interna (Y, m); materialul / UM-ul nu se schimba')).toMatch(/^Materialul \/ UM-ul unui reper legat .*: reperul X/)
    expect(m('CF_LEGATURA_PROIECT: comanda are repere legate de cererile proiectului ei (X)')).toMatch(/^Comanda are repere legate de cererile proiectului ei/)
    expect(m('CF_LEGATURA_INVALIDA: reperul X nu se poate lega de cererea interna 5 (lipseste sau e pe alt proiect)')).toMatch(/^Legătura cu cererea internă nu se poate face: reperul X/)
    expect(m('CF_LEGATURA_SERVICII: comanda are repere legate')).toMatch(/materiale \/ servicii/)
    expect(m('CF_PRAG_APROBARE: comanda CMD_2 ajunge la 2600 lei, la / peste pragul de 2500 lei, fara aprobare completa')).toMatch(/^Comanda ajunge la 2600 lei\. Comanda trece de pragul/)
    expect(m('CF_COMANDA_INVALIDA: comanda CMD_1 nu se poate emite din statusul emisa')).toMatch(/deja emisă/)
    for (const cod of ['CF_MOD_INVALID', 'CF_FARA_LINII', 'CF_VERSIUNE_LIPSA', 'CF_COMANDA_INEXISTENTA', 'CF_LINIE_CITIT_LIPSA', 'CF_APROBARE_INCOMPLETA', 'CF_PDF_INVALID']) {
      expect(m(cod + ': detaliu')).not.toMatch(/detaliu|^CF_/)
    }
    for (const cod of ['CF_ANTET_INVALID', 'CF_LINII_INVALIDE', 'CF_LINIE_INVALIDA']) expect(m(cod + ': reperul 2 ...')).toMatch(/: reperul 2 \.\.\.$/)
  })
})

describe('reconcilierea formularului după conflict (pe identitatea reperelor, nu pe poziție)', () => {
  it('reperul șters de altcineva iese cu notă; cel schimbat păstrează valorile omului și ia valorile citite noi; cel adăugat intră; cele noi rămân', () => {
    const form = [
      { ...linieFormularDinComanda(L(1), 'a'), cantitate: '8' },
      { ...linieFormularDinComanda(L(2), 'b'), cantitate: '7' },
      { ...linieFormularDinComanda(L(3), 'c'), cantitate: '6' },
      { _k: 'd', denumire: 'Nou', um: 'buc', cantitate: '1', pret_unitar: '', termen_livrare: '', observatii: '' },
    ]
    const server = [L(1), L(3, { pret_unitar: '120.00', comanda_linie_id: 77 }), L(4, { denumire: 'Adaugat' })]
    const { linii, note } = reconciliazaFormularDupaConflict(form, server, () => 'kn')
    expect(linii.map(l => l._k)).toEqual(['a', 'c', 'd', 'kn'])
    expect(linii[0]).toMatchObject({ id: 1, cantitate: '8', citit: cititLinie(L(1)) })
    expect(linii[1]).toMatchObject({ id: 3, cantitate: '6', pret_unitar: '100.00', comanda_linie_id: 77, citit: cititLinie(L(3, { pret_unitar: '120.00', comanda_linie_id: 77 })) })
    expect(linii[2]).toMatchObject({ _k: 'd', denumire: 'Nou' })
    expect(linii[3]).toMatchObject({ id: 4, denumire: 'Adaugat', cantitate: '8.000', citit: cititLinie(L(4, { denumire: 'Adaugat' })) })
    expect(note).toEqual([
      expect.stringMatching(/„Teava 2” a fost șters între timp/),
      expect.stringMatching(/„Teava 3” a fost schimbat între timp \(acum: 8\.000 m × 120\.00\)/),
      expect.stringMatching(/„Adaugat” a fost adăugat între timp/),
    ])
  })
  it('fără diferențe pe repere (conflict doar pe antet): nicio notă, reperele neatinse', () => {
    const form = [{ ...linieFormularDinComanda(L(1), 'a'), cantitate: '9' }]
    const r = reconciliazaFormularDupaConflict(form, [L(1)])
    expect(r.note).toEqual([]); expect(r.linii).toEqual(form)
  })
})

// r2 (review jak r1): antetul la conflict (P1), reperele citite după conflict (P2), PDF-ul la reluarea emiterii (P1)
describe('conflict: antetul schimbat de altcineva nu se suprascrie; reperul șters de altcineva nu mai e „sterge”', () => {
  const citit = { id: 7, proiect_id: 1, furnizor_id: 5, persoana_contact: 'Ion', telefon_contact: null, livrare_tip: 'sediu', livrare_site_id: null,
    moneda: 'EUR', curs_ron: 4.97, confirmare_juridica: false, este_servicii: false, observatii: null, updated_at: 'v1', linii: [L(1), L(2)] }
  const form = [{ ...linieFormularDinComanda(L(1), 'a'), cantitate: '9' }, { ...linieFormularDinComanda(L(2), 'b') }]
  it('conflict DOAR pe antet (colegul a schimbat furnizorul și cursul): notă pe antet, versiunea NU se adoptă, formularul blocat', () => {
    const rezultat = { conflict: true, versiune: 'v2', antet: { ...citit, furnizor_id: 6, curs_ron: '5.0100', updated_at: 'v2' }, linii: [L(1), L(2)] }
    const r = rezolvaConflictFormular({ liniiForm: form, antetCitit: citit, rezultat, cheieNoua: () => 'k' })
    expect(r.antetSchimbat).toBe(true)
    expect(r.versiune).toBe(null)
    expect(r.note).toHaveLength(1)
    expect(r.note[0]).toMatch(/^Antetul comenzii a fost schimbat între timp de altcineva: Furnizorul; Cursul \(acum: 5\.01\)\. Nimic nu s-a salvat\. Închideți formularul/)
    expect(diferenteAntet(citit, rezultat.antet)).toEqual(['Furnizorul', 'Cursul (acum: 5.01)'])
  })
  it('antetul neschimbat (aceleași valori, altă formă: text numeric, "" vs null): versiunea nouă se adoptă, fără notă pe antet', () => {
    const rezultat = { conflict: true, versiune: 'v2', antet: { ...citit, proiect_id: '1', curs_ron: '4.9700', observatii: '', updated_at: 'v2' }, linii: [L(1), L(2, { cantitate: '5.000' })] }
    const r = rezolvaConflictFormular({ liniiForm: form, antetCitit: citit, rezultat, cheieNoua: () => 'k' })
    expect(r.antetSchimbat).toBe(false)
    expect(r.versiune).toBe('v2')
    expect(r.note).toEqual([expect.stringMatching(/„Teava 2” a fost schimbat între timp/)])
  })
  it('răspuns fără antet (necunoscut ≠ neschimbat): formularul blocat, versiunea nu se adoptă', () => {
    const r = rezolvaConflictFormular({ liniiForm: form, antetCitit: citit, rezultat: { conflict: true, versiune: 'v2', linii: [L(1), L(2)] } })
    expect(r.antetSchimbat).toBe(true); expect(r.versiune).toBe(null); expect(r.note[0]).toMatch(/Nu s-a putut verifica antetul/)
    expect(diferenteAntet(citit, null)).toBe(null)
  })
  it('reper șters de altcineva: după conflict NU se mai trimite ca „sterge” (altfel conflict la nesfârșit); reperul adăugat intră cu citit', () => {
    const rezultat = { conflict: true, versiune: 'v2', antet: { ...citit, updated_at: 'v2' }, linii: [L(1), L(3, { denumire: 'Nou coleg' })] }
    const r = rezolvaConflictFormular({ liniiForm: form, antetCitit: citit, rezultat, cheieNoua: () => 'k3' })
    expect(r.liniiCitite).toEqual(rezultat.linii)
    const trimise = liniiFormularPentruServer(r.linii, r.liniiCitite)
    expect(trimise.map(x => x.id)).toEqual([1, 3])
    expect(trimise.some(x => x.sterge)).toBe(false)
    // cu fotografia veche (comportamentul de dinainte) reperul 2 pleca „sterge” și serverul răspundea iar conflict
    expect(liniiFormularPentruServer(r.linii, citit.linii).filter(x => x.sterge).map(x => x.id)).toEqual([2])
  })
})

describe('emiterea reluată nu regenerează și nu rescrie PDF-ul', () => {
  it('fără plan vechi: cale nouă (o singură dată); cu plan vechi: calea lui, reluare = true, fără cale nouă', () => {
    let n = 0
    const nou = () => { n++; return `7/2026-12-28_abc_comanda.pdf` }
    expect(pdfEmitere(null, nou)).toEqual({ cale: '7/2026-12-28_abc_comanda.pdf', reluare: false }); expect(n).toBe(1)
    const planVechi = planSalvare({ comandaId: 7, versiune: 'v1', antet: { data_emitere: '2026-12-27', pdf_comanda_path: '7/2026-12-27_vechi_comanda.pdf' }, linii: null, mod: 'emite', gen: () => 'k' })
    expect(pdfEmitere(planVechi, nou)).toEqual({ cale: '7/2026-12-27_vechi_comanda.pdf', reluare: true }); expect(n).toBe(1)
    expect(pdfEmitere({ pasi: [{ args: { p_antet: {} } }] }, nou)).toEqual({ eroare: expect.stringMatching(/nu are PDF-ul înregistrat/) }); expect(n).toBe(1)
  })
})

// r3 (review jak r2): PDF-ul lipsă la reluarea emiterii (P1); comparația antetului fără Number() (P2)
describe('reluarea emiterii verifică documentul înainte de retrimitere', () => {
  const CALE = '7/2026-12-27_vechi_comanda.pdf'
  const plan = planSalvare({ comandaId: 7, versiune: '2026-12-27T10:00:00+00:00', antet: { data_emitere: '2026-12-27', pdf_comanda_path: CALE }, linii: null, mod: 'emite', gen: () => 'k' })
  const neemisa = { id: 7, status: 'in_aprobare', updated_at: '2026-12-27T10:00:00Z', pdf_comanda_path: null }
  it('pdfInListare: exact pe nume (nu prefix), eroare / răspuns ciudat = nu se știe', () => {
    expect(pdfInListare({ data: [{ name: '2026-12-27_vechi_comanda.pdf' }], error: null }, CALE)).toBe(true)
    expect(pdfInListare({ data: [{ name: '2026-12-27_vechi_comanda.pdf.bak' }, { name: 'x' }], error: null }, CALE)).toBe(false)
    expect(pdfInListare({ data: [], error: null }, CALE)).toBe(false)
    expect(pdfInListare({ data: null, error: { message: 'retea' } }, CALE)).toBe(null)
    expect(pdfInListare({ data: {}, error: null }, CALE)).toBe(null)
    expect(pdfInListare(null, CALE)).toBe(null)
  })
  it('documentul există → retrimitere identică; nu se știe → nimic trimis', () => {
    expect(decizieReluareEmitere({ planVechi: plan, exista: true })).toEqual({ actiune: 'retrimite' })
    expect(decizieReluareEmitere({ planVechi: plan, exista: null }).eroare).toMatch(/nimic nu s-a trimis/)
    expect(decizieReluareEmitere({ planVechi: plan, exista: false, acum: null }).eroare).toMatch(/Nu s-a putut reciti comanda/)
  })
  it('documentul lipsește, comanda neemisă la versiunea planului → se reface pe ACEEAȘI cale, cu data emiterii din plan', () => {
    expect(decizieReluareEmitere({ planVechi: plan, exista: false, acum: neemisa, versiuneEcran: '2026-12-27T10:00:00.000Z' })).toEqual({ actiune: 'refa', dataEmitere: '2026-12-27' })
    // ecranul pe altă versiune: PDF-ul ar ieși din alte date → nimic
    expect(decizieReluareEmitere({ planVechi: plan, exista: false, acum: neemisa, versiuneEcran: '2026-12-27T10:00:01Z' }).eroare).toMatch(/reîncărcați pagina/)
  })
  it('documentul lipsește, emiterea comisă cu calea planului → retrimitere (rezultatul jurnalizat); comanda schimbată → retrimitere (conflict pe server)', () => {
    expect(decizieReluareEmitere({ planVechi: plan, exista: false, acum: { ...neemisa, status: 'emisa', updated_at: '2026-12-27T10:00:05Z', pdf_comanda_path: CALE } })).toEqual({ actiune: 'retrimite' })
    expect(decizieReluareEmitere({ planVechi: plan, exista: false, acum: { ...neemisa, updated_at: '2026-12-27T11:00:00Z' }, versiuneEcran: '2026-12-27T11:00:00Z' })).toEqual({ actiune: 'retrimite' })
    expect(decizieReluareEmitere({ planVechi: { pasi: [{ args: { p_antet: {} } }] }, exista: true }).eroare).toMatch(/nu are PDF-ul înregistrat/)
  })
  it('eDuplicatStorage: „există deja” (409 / mesaj) ≠ altă eroare', () => {
    expect(eDuplicatStorage({ statusCode: '409', message: 'Duplicate' })).toBe(true)
    expect(eDuplicatStorage({ status: 400, message: 'The resource already exists' })).toBe(true)
    expect(eDuplicatStorage({ status: 403, message: 'new row violates row-level security policy' })).toBe(false)
    expect(eDuplicatStorage(null)).toBe(false)
  })
})

describe('antetul la conflict: comparație fără pierdere de precizie', () => {
  const baza = { proiect_id: 1, furnizor_id: 5, persoana_contact: null, telefon_contact: null, livrare_tip: 'sediu', livrare_site_id: null,
    moneda: 'EUR', curs_ron: 4.97, confirmare_juridica: false, este_servicii: false, observatii: null }
  it('id-uri bigint diferite peste 2^53 (text) se văd diferite; număr JS nesigur = nu se știe', () => {
    expect(diferenteAntet({ ...baza, furnizor_id: '9007199254740993' }, { ...baza, furnizor_id: '9007199254740992' })).toEqual(['Furnizorul'])
    expect(diferenteAntet({ ...baza, furnizor_id: 9007199254740993 }, { ...baza, furnizor_id: 9007199254740992 })).toBe(null)
    expect(diferenteAntet({ ...baza, proiect_id: '0012' }, { ...baza, proiect_id: 12 })).toEqual([])
    expect(diferenteAntet({ ...baza, proiect_id: 'x1' }, { ...baza })).toBe(null)
  })
  it('cursul: text canonic în domeniul coloanei (0 < curs < 1000, max 4 zecimale); în afara lui = nu se știe', () => {
    expect(diferenteAntet({ ...baza, curs_ron: '4.9700' }, { ...baza, curs_ron: 4.97 })).toEqual([])
    expect(diferenteAntet({ ...baza, curs_ron: 4.9701 }, { ...baza, curs_ron: 4.97 })).toEqual(['Cursul (acum: 4.97)'])
    expect(diferenteAntet({ ...baza, curs_ron: 999.9999 }, { ...baza, curs_ron: '999.99990' })).toEqual([])
    // r4 (jak r3, P2): 4.97000000000000001 din bază ajunge în JS ca 4.97 → nu se poate spune „egal”: orice valoare cu > 4 zecimale = nu se știe
    expect(JSON.parse('{"c": 4.97000000000000001}').c).toBe(4.97)
    expect(diferenteAntet({ ...baza, curs_ron: '4.97000000000000001' }, { ...baza, curs_ron: '4.97' })).toBe(null)
    expect(diferenteAntet({ ...baza, curs_ron: 4.970000000000001 }, { ...baza, curs_ron: 4.97 })).toBe(null)
    expect(diferenteAntet({ ...baza, curs_ron: 4.97 }, { ...baza, curs_ron: 4.97001 })).toBe(null)
    expect(diferenteAntet({ ...baza, curs_ron: '1e3' }, { ...baza, curs_ron: 4.97 })).toBe(null)
    expect(diferenteAntet({ ...baza, curs_ron: 1000 }, { ...baza, curs_ron: 4.97 })).toBe(null)
    expect(diferenteAntet({ ...baza, curs_ron: 0 }, { ...baza, curs_ron: 4.97 })).toBe(null)
    expect(diferenteAntet({ ...baza, curs_ron: -4.97 }, { ...baza, curs_ron: 4.97 })).toBe(null)
    expect(diferenteAntet({ ...baza, curs_ron: '' }, { ...baza, curs_ron: null })).toEqual([])
  })
  it('valorile nesigure blochează formularul (versiunea nu se adoptă)', () => {
    const r = rezolvaConflictFormular({ liniiForm: [], antetCitit: { ...baza, furnizor_id: 9007199254740993 }, rezultat: { conflict: true, versiune: 'v2', antet: { ...baza, furnizor_id: 9007199254740992 }, linii: [] } })
    expect(r.antetSchimbat).toBe(true); expect(r.versiune).toBe(null)
  })
})

describe('legarea în ecrane (sursă, fără DOM)', () => {
  const ach = citeste('Achizitii.jsx')
  const form = ach.slice(ach.indexOf('function ComandaFormModal'), ach.indexOf('\nfunction ', ach.indexOf('function ComandaFormModal') + 30))
  const actiuni = ach.slice(ach.indexOf('  const actions = {'), ach.indexOf('    deschideReceptie: (c) =>'))
  it('formularul: un singur apel pe server; nicio scriere directă pe comenzi_furnizor / comenzi_furnizor_linii; retrimiterea identică și bifa „desprinde”', () => {
    expect(form).toMatch(/const idPlan = ID_PLAN\.salvare\(comanda\?\.id\)/)
    expect(form).toMatch(/const salvareNeconfirmata = planNeconfirmat \? planNeconfirmat\(idPlan\) : null/)
    // r4: cu o salvare neconfirmată formularul NU trimite nimic (nici valorile lui în numele ei, nici o listă goală); omul alege „reia” / „renunță”
    expect(form).toMatch(/const save = async \(apoiTrimite\) => \{\n\s*if \(salvareNeconfirmata\) \{ showToast\([^\n]*\); return \}\n\s*if \(antetSchimbat\) \{ showToast\([^\n]*\); return \}\n\s*const deSalvat = valid\(apoiTrimite\)/)
    expect(form).not.toMatch(/deSalvat = reluare \? \[\]/)
    expect(form).toMatch(/const rez = await salvareCF\.executa\(idPlan, \(\) => planSalvare\(\{/)
    expect(form).toMatch(/try \{ await dupaTrimitere\(await salvareCF\.reia\(idPlan, plan\), false, true\) \}/)
    expect(form).toMatch(/const scoasa = salvareCF\.renunta\(idPlan, plan\)/)
    expect(form).not.toMatch(/executaCF/)
    expect(form).not.toMatch(/supabase\.from\('comenzi_furnizor/)
    expect(form).not.toMatch(/supabase\.rpc\(/)
    expect(form).toMatch(/onChange=\{e => setLinie\(l\._k, 'desprinde', e\.target\.checked\)\}/)
    expect(form).toMatch(/<BandaNeconfirmata G=\{G\} plan=\{salvareNeconfirmata\} descriere=\{`Neconfirmată: \$\{descriereIntentie\(salvareNeconfirmata\)\}/)
    expect(form).toMatch(/\{noteConflict\.map\(\(n, i\) => <li key=\{i\}>\{n\}<\/li>\)\}/)
    // „reia” reușit: s-a înregistrat salvarea VECHE, nu valorile din formular (omul e anunțat, nu se trimite „apoi la aprobare”)
    expect(form).toMatch(/if \(reluare\) \{\n\s*showToast\([^\n]*Valorile din formular NU s-au trimis[^\n]*\n\s*onSaved\(u\.rezultat\.comanda_id, false\)/)
    // r4 (P1, confirmarea juridică): bifa dată din nou = reconfirmare; schimbarea furnizorului cu bifa pusă o scoate (se confirmă din nou)
    expect(form).toMatch(/\.\.\.\(form\.confirmare_juridica && jurReconfirmat \? \{ confirmare_juridica_reconfirmata: true \} : \{\}\),/)
  })
  it('r2: la conflict formularul folosește rezolvaConflictFormular (antetul citit = comanda), reperele citite noi și blocajul pe antet', () => {
    expect(form).toMatch(/linii: liniiFormularPentruServer\(deSalvat, liniiCitite\)/)
    expect(form).not.toMatch(/liniiFormularPentruServer\(deSalvat, comanda\?\.linii\)/)
    expect(form).toMatch(/const rc = rezolvaConflictFormular\(\{ liniiForm: linii, antetCitit: comanda, rezultat: u\.rezultat, cheieNoua: uniq8 \}\)/)
    expect(form).toMatch(/setLiniiCitite\(rc\.liniiCitite\)/)
    expect(form).toMatch(/if \(rc\.antetSchimbat\) setAntetSchimbat\(true\)\n\s*else setVersiune\(rc\.versiune\)/)
    expect(form).toMatch(/if \(antetSchimbat\) \{ showToast\(/)
    expect(form).not.toMatch(/setVersiune\(u\.rezultat\.versiune/)
  })
  it('r2: emiterea încarcă PDF-ul doar când NU e reluare, fără suprascriere; reluarea folosește calea planului vechi', () => {
    const e = ach.slice(ach.indexOf('  const emiteComanda = async (c) => {'), ach.indexOf('  // ── TKT-2026-0347'))
    expect(e).toMatch(/const pdf = pdfEmitere\(planVechi, \(\) => `\$\{c\.id\}\/\$\{todayISO\(\)\}_\$\{uniq8\(\)\}_comanda\.pdf`\)/)
    const blocNou = e.slice(e.indexOf('    if (!pdf.reluare) {'), e.indexOf('\n    }\n', e.indexOf('    if (!pdf.reluare) {')))
    expect(blocNou).toMatch(/await uploadPdf\(await facePdf\(\), path, \{ upsert: false \}\)/)
    expect(e).toMatch(/return await renderHtmlToPdfBlob\(html\)/)
    // r3: două încărcări (emiterea nouă și refacerea documentului lipsă), amândouă fără suprascriere; o singură generare (facePdf)
    expect(e.split('uploadPdf(').length - 1).toBe(2)
    expect(e.split('uploadPdf(').slice(1).every(x => /^await facePdf\([^)]*\), path, \{ upsert: false \}\)/.test(x))).toBe(true)
    expect(e.split('renderHtmlToPdfBlob(').length - 1).toBe(1)
    // r3 (jak r2, P1): la reluare documentul se verifică ÎNAINTE de retrimitere (executaCF vine după), refacerea doar la decizia „refa”
    const blocReluare = e.slice(e.indexOf('    } else {\n'), e.indexOf('const rez = pdf.reluare'))
    expect(blocReluare.length).toBeGreaterThan(200)
    expect(blocReluare).toMatch(/const exista = await existaPdf\(path\)/)
    expect(blocReluare).toMatch(/select\('id, status, updated_at, pdf_comanda_path'\)\.eq\('id', c\.id\)\.maybeSingle\(\)/)
    expect(blocReluare).toMatch(/const dec = decizieReluareEmitere\(\{ planVechi, exista, acum, versiuneEcran: c\.updated_at \}\)\n\s*if \(dec\.eroare\) throw new Error\(dec\.eroare\)/)
    expect(blocReluare).toMatch(/if \(dec\.actiune === 'refa'\) \{\n\s*try \{ await uploadPdf\(await facePdf\(dec\.dataEmitere\), path, \{ upsert: false \}\) \}\n\s*catch \(e\) \{ if \(!eDuplicatStorage\(e\)\) throw e \}/)
    expect(ach).toMatch(/async function existaPdf\(path\) \{[\s\S]{0,200}return pdfInListare\(await supabase\.storage\.from\(BUCKET\)\.list\(/)
  })
  it('r3: închiderea formularului după un conflict reîncarcă lista (redeschiderea pornește de la comanda de acum)', () => {
    expect(form).toMatch(/const inchide = \(\) => onClose\(antetSchimbat \|\| noteConflict\.length > 0\)/)
    expect(form).not.toMatch(/onClick=\{onClose\}/)
    expect(form.split('onClick={inchide}').length - 1).toBe(3)
    expect(ach).toMatch(/onClose=\{async \(reincarca\) => \{ setShowForm\(false\); setEditComanda\(null\); if \(reincarca === true\) await loadAll\(\) \}\}/)
    expect(ach).toMatch(/async function uploadPdf\(blob, path, \{ upsert = true \} = \{\}\) \{\n\s*const \{ error \} = await supabase\.storage\.from\(BUCKET\)\.upload\(path, blob, \{ contentType: 'application\/pdf', upsert \}\)/)
  })
  it('„Modifică repere”, ștergerea reperului și termenele trec prin fn_cf_salveaza în modul linii, cu TOATE reperele și versiunea comenzii', () => {
    for (const nume of ['salveazaTermene', 'salveazaModificariRepere', 'stergeLinie']) {
      const i = actiuni.indexOf(`    ${nume}: async`)
      const f = actiuni.slice(i, actiuni.indexOf('\n    },', i))
      expect(f.length).toBeGreaterThan(100)
      // r4: o intenție pe loc, legată de conținut (salvareCard → executaIntentie); alta neconfirmată = omul alege, cea de acum NU pleacă
      expect(f).toMatch(/const u = await salvareCard\(ID_PLAN\.salvare\(c\.id\), \(\) => planSalvare\(\{/)
      expect(f).toMatch(/comandaId: c\.id, versiune: c\.updated_at/)
      expect(f).toMatch(/mod: 'linii'/)
      expect(f).toMatch(/liniiExistentePentruServer\(c, /)
      expect(f).toMatch(/descriere: `/)
      expect(f).toMatch(/if \(u\.stare === 'gol'\) return\n/)
      expect(f).not.toMatch(/supabase\.from\(|executaCF/)
      expect(f).toMatch(/if \(u\.stare === 'conflict'\) await loadAll\(\)/)
    }
    expect(ach).toMatch(/const salvareCard = async \(id, construieste\) => \{\n\s*const u = rezultatSalvare\(await salvareCF\.executa\(id, construieste\)\)\n\s*if \(u\.stare !== 'alta_intentie'\) return u\n\s*const al = await salvareCF\.alege\(id, u\.planVechi\)/)
    expect(ach).toMatch(/executa: async \(id, construieste, uidCerut\) => executaIntentie\(\{ registru: registruCF, rpcFn, id, construieste, utilizator: await uidSesiune\(\), \.\.\.cerut\(uidCerut\) \}\),/)
    // r4 (P1, două file): ultimul reper se șterge doar cu a doua confirmare, trimisă serverului (goleste_confirmat); altfel serverul refuză golirea
    const sterge = actiuni.slice(actiuni.indexOf('    stergeLinie: async'), actiuni.indexOf('\n    },', actiuni.indexOf('    stergeLinie: async')))
    expect(sterge).toMatch(/const ultimul = \(c\.linii \|\| \[\]\)\.length === 1\n\s*if \(ultimul && !window\.confirm\(/)
    expect(sterge).toMatch(/antet: ultimul \? \{ goleste_confirmat: true \} : \{\}, mod: 'linii',/)
    expect(ach).not.toMatch(/\.from\('comenzi_furnizor_linii'\)\.(insert|update|delete|upsert)\(/)
    expect(ach).not.toMatch(/fn_next_numar_comanda_furnizor/)
  })
  it('generarea comenzii din cererea internă: un apel cu antet + repere legate (comanda_linie_id), fără INSERT-uri directe și fără numerotare în ecran', () => {
    const src = citeste('CereriInterneProiect.jsx')
    const g = src.slice(src.indexOf('const generateComandaFurnizor'), src.indexOf('}, [', src.indexOf('const generateComandaFurnizor')))
    expect(g).toMatch(/const id = ID_PLAN\.salvare\(`cerere-\$\{cerere\.id\}`\)/)
    // r4 (P1): intenția = furnizorul + reperele + antetul (comandaDinCerere); alta neconfirmată pe aceeași cerere = omul alege, nimic trimis
    expect(g).toMatch(/const intentie = comandaDinCerere\(\{ cerere, lineIds, furnizorId, numeFurnizor: furnizoriMap\[furnizorId\], faraFormular, termen, livrareTip, moneda,/)
    expect(g).toMatch(/await executaIntentie\(\{ registru: registruCF, rpcFn, id, construieste: \(\) => planSalvare\(intentie\) \}\)/)
    expect(g).toMatch(/if \(u\.stare === 'alta_intentie'\) \{\n\s*const al = await alegeIntentieVeche\(/)
    expect(g).toMatch(/\n\s*return false\n\s*\}\n\s*if \(u\.stare === 'gol'\) return false/)
    expect(g).not.toMatch(/executaPlan/)
    expect(citeste('achizitiiSalvare.js')).toMatch(/comanda_linie_id: l\.id,/)
    expect(g).not.toMatch(/\.from\('comenzi_furnizor|fn_next_numar_comanda_furnizor|numar_comanda:|status: faraFormular/)
    expect(src).not.toMatch(/\.from\('comenzi_furnizor_linii'\)\.insert/)
    // r4: generarea pe mai mulți furnizori se oprește la primul grup nereușit; grupul reușit iese din alegere (nu se mai generează a doua oară)
    const d = src.slice(src.indexOf('const doGenereaza'), src.indexOf('\n  }\n', src.indexOf('const doGenereaza')))
    expect(d).toMatch(/if \(ok !== true\) return\n\s*\/\/[^\n]*\n\s*setFurnizorPerLinie\(m => \{ const n = \{ \.\.\.m \}; for \(const l of gr\.linii\) delete n\[l\.id\]; return n \}\)/)
  })
})

// r4 (review r63 pe #1541): o cheie de reluare aparține unei SINGURE intenții (acțiune + comandă + reper + conținut)
describe('r4: o cheie = o intenție (registrul local al salvărilor)', () => {
  const comanda = { id: 7, numar_comanda: 'CF-7', updated_at: 'v1', linii: [L(1), L(2), L(3)] }
  // „rețeaua”: cade = rezultat necunoscut (răspuns pierdut), altfel ok; fiecare apel e ținut minte
  const server = () => {
    const s = { cade: false, apeluri: [] }
    s.rpcFn = async (rpc, args) => { s.apeluri.push(JSON.parse(JSON.stringify({ rpc, args }))); return s.cade ? { error: new Error('rețea'), status: 0 } : { data: { ok: true, comanda_id: 7, versiune: 'v2', linii: [] } } }
    return s
  }
  const stergere = (id) => () => planSalvare({ comandaId: 7, versiune: 'v1', antet: {}, mod: 'linii', descriere: `ștergerea reperului ${id}`,
    linii: comanda.linii.map(l => l.id === id ? { id: l.id, citit: cititLinie(l), sterge: true } : { id: l.id, citit: cititLinie(l), denumire: l.denumire, um: l.um, cantitate: 8 }) })
  const ID = ID_PLAN.salvare(7)

  it('(1) ștergerea lui A rămâne neconfirmată; omul cere ștergerea lui B → NIMIC trimis, A arătată omului; nu se șterge B în numele lui A și nici A în numele lui B', async () => {
    const registru = registruPlanuri(memorie()); const s = server()
    s.cade = true
    const a = await executaIntentie({ registru, rpcFn: s.rpcFn, id: ID, construieste: stergere(1) })
    expect(a.stare).toBe('necunoscut'); expect(s.apeluri).toHaveLength(1)
    s.cade = false
    const b = await executaIntentie({ registru, rpcFn: s.rpcFn, id: ID, construieste: stergere(2) })
    expect(b.stare).toBe('alta_intentie')
    expect(s.apeluri).toHaveLength(1)                                   // nimic trimis
    expect(descriereIntentie(b.planVechi)).toMatch(/^ștergerea reperului 1/)
    expect(rezultatSalvare(b)).toMatchObject({ stare: 'alta_intentie', mesaj: expect.stringMatching(/NECONFIRMATĂ.*ștergerea reperului 1.*NU s-a trimis/s) })
    // aceeași intenție (A din nou) = retrimiterea identică, cu cheia ei (L05)
    const a2 = await executaIntentie({ registru, rpcFn: s.rpcFn, id: ID, construieste: stergere(1) })
    expect(a2.stare).toBe('ok'); expect(a2.reluat).toBe(true)
    expect(s.apeluri[1]).toEqual(s.apeluri[0])
    expect(s.apeluri[1].args.p_linii.find(l => l.sterge).id).toBe(1)
    expect(registru.citeste(ID)).toBeNull()
    // abia acum B pleacă, cu cheie nouă
    const b2 = await executaIntentie({ registru, rpcFn: s.rpcFn, id: ID, construieste: stergere(2) })
    expect(b2.stare).toBe('ok'); expect(b2.reluat).toBe(false)
    expect(s.apeluri[2].args.p_cheie).not.toBe(s.apeluri[0].args.p_cheie)
    expect(s.apeluri[2].args.p_linii.find(l => l.sterge).id).toBe(2)
  })
  it('(1) de ce nu executaPlan: el ar fi retrimis ștergerea lui A când omul a cerut-o pe a lui B (comportamentul vechi)', async () => {
    const registru = registruPlanuri(memorie()); const s = server()
    s.cade = true; await executaPlan({ registru, rpcFn: s.rpcFn, id: ID, construieste: stergere(1) })
    s.cade = false; const r = await executaPlan({ registru, rpcFn: s.rpcFn, id: ID, construieste: stergere(2) })
    expect(r.stare).toBe('ok'); expect(s.apeluri[1].args.p_linii.find(l => l.sterge).id).toBe(1)
  })
  it('(1) amprenta intenției: tot conținutul în afară de cheie; ordinea cheilor nu contează; undefined = absent', () => {
    const p1 = stergere(1)().pasi, p1b = stergere(1)().pasi, p2 = stergere(2)().pasi
    expect(p1[0].args.p_cheie).not.toBe(p1b[0].args.p_cheie)
    expect(amprentaIntentie(p1)).toBe(amprentaIntentie(p1b))
    expect(amprentaIntentie(p1)).not.toBe(amprentaIntentie(p2))
    const inversat = [{ rpc: p1[0].rpc, args: Object.fromEntries(Object.entries({ ...p1[0].args, x: undefined }).reverse()) }]
    expect(amprentaIntentie(inversat)).toBe(amprentaIntentie(p1))
    expect(amprentaIntentie([{ rpc: p1[0].rpc, args: { ...p1[0].args, p_mod: 'salveaza' } }])).not.toBe(amprentaIntentie(p1))
  })

  it('(2) cererea internă: comanda către furnizorul A neconfirmată; aceleași repere către B → nimic trimis (nu pleacă la A), omul alege', async () => {
    const registru = registruPlanuri(memorie()); const s = server()
    const cerere = { id: 33, numar_comanda: 'CR-33', proiect_id: 5, linii: [{ id: 91, denumire: 'Teava DN100', um: 'm', cantitate: 12 }, { id: 92, denumire: 'Cot', um: 'buc', cantitate: 4 }] }
    const pentru = (furnizorId, nume) => comandaDinCerere({ cerere, lineIds: [91, 92], furnizorId, numeFurnizor: nume, faraFormular: false, termen: null, livrareTip: 'santier', moneda: 'RON', azi: '2026-12-28' })
    const id = ID_PLAN.salvare(`cerere-${cerere.id}`)
    expect(pentru(1, 'Furnizor A').descriere).toMatch(/către Furnizor A din cererea CR-33 \(2 repere: Teava DN100, Cot\)/)
    s.cade = true
    expect((await executaIntentie({ registru, rpcFn: s.rpcFn, id, construieste: () => planSalvare(pentru(1, 'Furnizor A')) })).stare).toBe('necunoscut')
    s.cade = false
    const b = await executaIntentie({ registru, rpcFn: s.rpcFn, id, construieste: () => planSalvare(pentru(2, 'Furnizor B')) })
    expect(b.stare).toBe('alta_intentie'); expect(s.apeluri).toHaveLength(1)
    expect(descriereIntentie(b.planVechi)).toMatch(/Furnizor A/)
    // omul: nu reia (prima întrebare), renunță (a doua) → A scoasă, nimic trimis; apoi B pleacă cu cheie nouă și furnizorul B
    const intrebari = []
    const al = await alegeIntentieVeche({ registru, rpcFn: s.rpcFn, id, planVechi: b.planVechi, confirma: m => { intrebari.push(m); return intrebari.length === 2 } })
    expect(al).toEqual({ actiune: 'renunta', scoasa: true }); expect(s.apeluri).toHaveLength(1); expect(intrebari[0]).toMatch(/Furnizor A/)
    const b2 = await executaIntentie({ registru, rpcFn: s.rpcFn, id, construieste: () => planSalvare(pentru(2, 'Furnizor B')) })
    expect(b2.stare).toBe('ok'); expect(s.apeluri[1].args.p_antet.furnizor_id).toBe(2); expect(s.apeluri[1].args.p_cheie).not.toBe(s.apeluri[0].args.p_cheie)
    // „reia” trimite EXACT intenția veche (A), nu pe cea cerută acum
    s.cade = true; await executaIntentie({ registru, rpcFn: s.rpcFn, id, construieste: () => planSalvare(pentru(1, 'Furnizor A')) })
    s.cade = false
    const v = registru.citeste(id)
    const al2 = await alegeIntentieVeche({ registru, rpcFn: s.rpcFn, id, planVechi: v, confirma: () => true })
    expect(al2.actiune).toBe('reia'); expect(al2.rez.stare).toBe('ok')
    expect(s.apeluri.at(-1)).toEqual(s.apeluri.at(-2)); expect(s.apeluri.at(-1).args.p_antet.furnizor_id).toBe(1)
    // nicio alegere = nimic trimis, intenția rămâne
    s.cade = true; await executaIntentie({ registru, rpcFn: s.rpcFn, id, construieste: () => planSalvare(pentru(1, 'Furnizor A')) }); s.cade = false
    const n = s.apeluri.length
    expect(await alegeIntentieVeche({ registru, rpcFn: s.rpcFn, id, planVechi: registru.citeste(id), confirma: () => false })).toEqual({ actiune: 'nimic' })
    expect(s.apeluri).toHaveLength(n); expect(registru.citeste(id)).not.toBeNull()
  })

  it('(3) două file: „reia” în fila 1 după ce fila 2 a confirmat / scos salvarea → NIMIC trimis (nici o listă goală, nici altceva)', async () => {
    const registru = registruPlanuri(memorie()); const s = server()
    s.cade = true
    await executaIntentie({ registru, rpcFn: s.rpcFn, id: ID, construieste: stergere(1) })
    const vazutInFila1 = registru.citeste(ID)
    // fila 2 o retrimite (aceeași intenție) și primește confirmarea: planul iese din registru
    s.cade = false
    expect((await executaIntentie({ registru, rpcFn: s.rpcFn, id: ID, construieste: stergere(1) })).stare).toBe('ok')
    const n = s.apeluri.length
    const r = await reiaIntentie({ registru, rpcFn: s.rpcFn, id: ID, plan: vazutInFila1 })
    expect(r.stare).toBe('disparuta'); expect(s.apeluri).toHaveLength(n)
    expect(rezultatSalvare(r)).toMatchObject({ stare: 'disparuta', mesaj: expect.stringMatching(/nimic nu s-a trimis/) })
  })
  it('(3) două file: fila 2 a scris ALTĂ intenție; „reia” / „renunță” din fila 1 (cu planul ei) nu o trimit și nu o scot', async () => {
    const registru = registruPlanuri(memorie()); const s = server()
    s.cade = true
    await executaIntentie({ registru, rpcFn: s.rpcFn, id: ID, construieste: stergere(1) })
    const fila1 = registru.citeste(ID)
    expect(renuntaIntentie({ registru, id: ID, plan: fila1 })).toBe(true)   // fila 2 renunță…
    await executaIntentie({ registru, rpcFn: s.rpcFn, id: ID, construieste: stergere(2) })   // …și cere altceva (neconfirmat)
    const n = s.apeluri.length
    s.cade = false
    const r = await reiaIntentie({ registru, rpcFn: s.rpcFn, id: ID, plan: fila1 })
    expect(r.stare).toBe('alta_intentie'); expect(s.apeluri).toHaveLength(n)
    expect(renuntaIntentie({ registru, id: ID, plan: fila1 })).toBe(false)
    expect(registru.citeste(ID).pasi[0].args.p_linii.find(l => l.sterge).id).toBe(2)
  })
  it('(3) confirmarea șterge din registru doar planul trimis (dacă altă filă a scris între timp altul, acela rămâne)', async () => {
    const registru = registruPlanuri(memorie())
    let altaFila = null
    const rpcFn = async () => { registru.scrie(ID, altaFila); return { data: { ok: true, comanda_id: 7, versiune: 'v2', linii: [] } } }
    altaFila = { v: 1, creat_la: new Date().toISOString(), ...stergere(2)() }
    const r = await executaIntentie({ registru, rpcFn, id: ID, construieste: stergere(1) })
    expect(r.stare).toBe('ok')
    expect(registru.citeste(ID).pasi[0].args.p_linii.find(l => l.sterge).id).toBe(2)
  })
})

// r7 (review r63 pe #1541 r6, P1 × 2): formularul deschis pe ciornă nu mai scrie peste comanda emisă între timp
describe('r7: starea citită la deschiderea formularului', () => {
  const ciorna = { id: 5, status: 'draft', updated_at: 'v1', linii: [L(1)] }
  it('antetul formularului poartă starea citită pe comanda existentă; la creare nu', () => {
    expect(cuStareCitita({ moneda: 'RON' }, ciorna)).toEqual({ moneda: 'RON', status_citit: 'draft' })
    expect(cuStareCitita({ moneda: 'RON' }, null)).toEqual({ moneda: 'RON' })
    expect(cuStareCitita({ moneda: 'RON' }, undefined)).toEqual({ moneda: 'RON' })
    // starea necunoscută pleacă null: serverul refuză (CF_STATUS_CITIT_LIPSA), nu ghicește
    expect(cuStareCitita({}, { id: 5 })).toEqual({ status_citit: null })
  })
  it('refuzul CF_EMISA_INTRE_TIMP = stare proprie (formularul se închide), și la reluarea unei salvări neconfirmate', () => {
    const err = { code: 'P0001', message: 'CF_EMISA_INTRE_TIMP: comanda CMD_5 a fost emisa intre timp (formularul a fost deschis pe starea draft, acum e emisa); reincarcati - nimic salvat' }
    expect(COD_EMISA_INTRE_TIMP).toBe('CF_EMISA_INTRE_TIMP')
    expect(rezultatSalvare({ stare: 'refuz', error: err, mesaj: mesajEroareCF(err) })).toEqual({ stare: 'emisa_intre_timp', mesaj: MESAJ_EMISA_INTRE_TIMP })
    expect(rezultatSalvare({ stare: 'refuz', reluat: true, error: err })).toMatchObject({ stare: 'emisa_intre_timp' })
    // alt refuz rămâne refuz; „necunoscut” rămâne necunoscut (fără clasificare din text)
    expect(rezultatSalvare({ stare: 'refuz', error: { message: 'CF_PRAG_APROBARE: x' }, mesaj: 'm' })).toMatchObject({ stare: 'refuz' })
    expect(rezultatSalvare({ stare: 'necunoscut', error: err, mesaj: 'n' })).toMatchObject({ stare: 'necunoscut' })
    expect(mesajEroareCF(err)).toMatch(/emisă între timp/)
    expect(mesajEroareCF({ code: 'P0001', message: 'CF_STATUS_CITIT_LIPSA: x' })).toMatch(/starea comenzii citită/)
  })
  it('conflict cu altă stare decât cea citită = formular închis, fără reconciliere și fără versiunea nouă (nu se mai salvează)', () => {
    const form = [{ ...linieFormularDinComanda(L(1), 'a'), cantitate: '8', desprinde: true }]
    const rezultat = { ok: false, conflict: true, status: 'emisa', versiune: 'v2', antet: { ...ciorna, status: 'emisa' }, linii: [L(1, { cantitate: '10.000' })] }
    const r = rezolvaConflictFormular({ liniiForm: form, antetCitit: ciorna, rezultat, cheieNoua: () => 'k' })
    expect(r).toMatchObject({ stareSchimbata: true, antetSchimbat: true, versiune: null, note: [MESAJ_EMISA_INTRE_TIMP] })
    // răspuns fără stare = necunoscut ≠ neschimbat
    expect(rezolvaConflictFormular({ liniiForm: form, antetCitit: ciorna, rezultat: { ...rezultat, status: undefined } })).toMatchObject({ stareSchimbata: true, versiune: null })
    // aceeași stare (ciorna rămasă ciornă): conflictul obișnuit, versiunea nouă se adoptă
    const r2 = rezolvaConflictFormular({ liniiForm: form, antetCitit: ciorna, rezultat: { ...rezultat, status: 'draft', antet: ciorna } })
    expect(r2).toMatchObject({ stareSchimbata: false, antetSchimbat: false, versiune: 'v2' })
  })
  it('ecranul: antetul formularului cu starea citită; refuzul și conflictul cu altă stare închid formularul (reîncărcare)', () => {
    const ach = citeste('Achizitii.jsx')
    const form = ach.slice(ach.indexOf('function ComandaFormModal'), ach.indexOf('\nfunction ', ach.indexOf('function ComandaFormModal') + 30))
    expect(form).toMatch(/comandaId: comanda\?\.id \?\? null, versiune, antet: cuStareCitita\(header, comanda\), linii: liniiFormularPentruServer\(deSalvat, liniiCitite\), mod: 'salveaza',/)
    expect(form).toMatch(/if \(u\.stare === 'emisa_intre_timp'\) \{ showToast\(u\.mesaj, 'error'\); onClose\(true\); return \}\n\s*if \(u\.stare === 'conflict'\) \{/)
    expect(form).toMatch(/const rc = rezolvaConflictFormular\([^\n]*\n\s*\/\/[^\n]*\n\s*if \(rc\.stareSchimbata\) \{ showToast\(rc\.note\[0\], 'error'\); onClose\(true\); return \}\n\s*setLinii\(/)
    // „reia” trece prin același dupaTrimitere (refuzul închide formularul și acolo)
    expect(form).toMatch(/try \{ await dupaTrimitere\(await salvareCF\.reia\(idPlan, plan\), false, true\) \}/)
    // starea citită pleacă DOAR din formular (cardul / emiterea / cererea internă nu o trimit)
    expect(ach.split('cuStareCitita(').length - 1).toBe(1)
    expect(citeste('CereriInterneProiect.jsx')).not.toMatch(/status_citit|cuStareCitita/)
  })
})
