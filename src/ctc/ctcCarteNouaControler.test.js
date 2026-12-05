// Testele controlerului creării unei cărți (CTC, migrarea 20270204b): tranzițiile L05 / L24 cu promisiuni controlabile (fără rețea, fără React).
// Așteptările sunt scrise de mână din contract (docs/ctc/S0_SCHELET_CARTE.md §6 + tabelul de decizie L05 al registrului S0b).
import { describe, it, expect } from 'vitest'
import { creeazaControlerCarteNoua, ABANDON_EXPIRA_MS, MESAJ_FARA_LACAT, MESAJ_ALT_CONT, MESAJ_NECUNOSCUT, MESAJ_CONFLICT, MESAJ_FORMA, MESAJ_JURNAL_LIPSA, DOMENIU } from './ctcCarteNouaControler.js'
import { creeazaRegistruIntentii } from './ctcRegistru.js'
import { PREFIX_CARTE_NOUA, MESAJ_NEACTIV } from './ctcCarteNoua.js'
import { PREFIX_PVLA } from './ctcPvla.js'

function storageFals() {
  const m = new Map()
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => { m.set(k, String(v)) }, removeItem: (k) => { m.delete(k) },
    get length() { return m.size }, key: (i) => [...m.keys()][i] ?? null, _m: m }
}
function amanat() { let rez; const p = new Promise((a) => { rez = a }); return { p, rez } }
function lacate() {
  const coada = new Map()
  return (nume, fn) => { const p = (coada.get(nume) || Promise.resolve()).then(() => fn()); coada.set(nume, p.catch(() => {})); return p }
}
const ARGS = { p_profil_versiune_id: 1, p_proiect_id: 5, p_contract_id: null, p_template_id: 10, p_denumire_obiectiv: 'Cartea unu', p_beneficiar_nume: null, p_numar_contract: null,
  p_data_contract: null, p_localitate: null, p_judet: null, p_tronsoane: ['T1'] }
const REZ = { carte_id: 9, carte: { id: 9, proiect_id: 5 }, profil: { cod: 'transgaz', versiune: 1 }, configuratie_id: 3, configuratie_versiune: 1, reguli_id: 4, reguli_versiune: 1, motiv: 'implicitele profilului transgaz v1' }
function cadru({ cont = 'cont-A', storage = storageFals(), jurnal, rpc, chei = ['k1', 'k2', 'k3'], lacat = lacate(), contCurent, acum } = {}) {
  const ap = { rpc: [], chei: 0, toast: [], creata: [] }
  const coada = [...chei]
  const ctrl = creeazaControlerCarteNoua({
    cont, registru: creeazaRegistruIntentii(storage, PREFIX_CARTE_NOUA), blocheaza: lacat, ...(contCurent ? { contCurent } : {}), ...(acum ? { acum } : {}),
    rpc: rpc || (async (n, a) => { ap.rpc.push([n, a]); return { data: REZ, error: null, status: 200 } }),
    citesteJurnal: jurnal || (async () => []),
    cheieNoua: () => { ap.chei++; return coada.shift() },
    peToast: (m, t) => ap.toast.push([t || 'ok', m]), peCreata: (d) => ap.creata.push(d),
  })
  return { ctrl, ap, storage }
}

describe('L05: o intenție = o cheie, pentru totdeauna', () => {
  it('succes: RPC-ul primește cheia + payload-ul; urma iese; apelantul primește descrierea (cartea, configurația, regulile); formularul se închide', async () => {
    const { ctrl, ap, storage } = cadru()
    await ctrl.reconciliaza(); ctrl.deschide()
    expect((await ctrl.trimite(ARGS)).efect).toBe('succes')
    expect(ap.rpc).toEqual([['fn_ctc_carte_creeaza', { p_cheie: 'k1', ...ARGS }]])
    expect(storage._m.has(PREFIX_CARTE_NOUA + 'k1')).toBe(false)
    expect(ap.creata[0]).toMatchObject({ ok: true, carteId: 9, cuConfiguratie: true })
    expect(ap.toast.some(([, m]) => /configurația v1 din implicitele profilului transgaz v1; regulile PVLA v1/.test(m))).toBe(true)
    expect(ctrl.stare().formular).toBe(null)
  })
  it('necunoscut → înghețat; retrimiterea = ACEEAȘI cheie și aceleași argumente (chiar dacă i se dă altceva); succesul scoate urma', async () => {
    const r = []
    const rasp = [{ error: { message: 'Failed to fetch' } }, { data: REZ, error: null, status: 200 }]
    const { ctrl, ap, storage } = cadru({ rpc: async (n, a) => { r.push([n, a]); return rasp.shift() } })
    await ctrl.reconciliaza(); ctrl.deschide()
    expect((await ctrl.trimite(ARGS)).efect).toBe('necunoscut')
    expect(ctrl.stare().formular.faza).toBe('lamurire')
    expect(storage._m.has(PREFIX_CARTE_NOUA + 'k1')).toBe(true)
    expect(ap.toast.some(([t, m]) => t === 'warn' && m === MESAJ_NECUNOSCUT)).toBe(true)
    expect((await ctrl.trimite({ ...ARGS, p_denumire_obiectiv: 'altceva' })).efect).toBe('succes')
    expect(ap.chei).toBe(1)
    expect(r[0]).toEqual(r[1])
    expect(r[1][1].p_cheie).toBe('k1'); expect(r[1][1].p_denumire_obiectiv).toBe('Cartea unu')
    expect(storage._m.has(PREFIX_CARTE_NOUA + 'k1')).toBe(false)
  })
  it('refuz dovedit (22023 / 23505 / 42501 la prima trimitere): urma iese, formularul rămâne DESCHIS și deblocat; corectura = cheie NOUĂ', async () => {
    const rasp = [{ error: { code: '23505', message: 'ctc: proiectul are deja o carte tehnică (o singură carte pe proiect)' }, status: 409 }, { data: REZ, error: null, status: 200 }]
    const r = []
    const { ctrl, ap, storage } = cadru({ rpc: async (n, a) => { r.push(a); return rasp.shift() } })
    await ctrl.reconciliaza(); ctrl.deschide()
    expect((await ctrl.trimite(ARGS)).efect).toBe('refuz')
    expect(storage._m.has(PREFIX_CARTE_NOUA + 'k1')).toBe(false)
    expect(ctrl.stare().formular.faza).toBe('editare'); expect(ctrl.stare().formular.intentie).toBe(null)
    expect(ap.toast.some(([t, m]) => t === 'error' && /o singură carte pe proiect/.test(m))).toBe(true)
    expect((await ctrl.trimite({ ...ARGS, p_proiect_id: 6 })).efect).toBe('succes')
    expect(r.map(a => [a.p_cheie, a.p_proiect_id])).toEqual([['k1', 5], ['k2', 6]])
  })
  it('CT409 = conflict: urma rămâne, formularul înghețat', async () => {
    const { ctrl, ap, storage } = cadru({ rpc: async () => ({ error: { code: 'CT409', message: 'ctc: cheia de intenție a fost folosită pentru altă cerere' }, status: 400 }) })
    await ctrl.reconciliaza(); ctrl.deschide()
    expect((await ctrl.trimite(ARGS)).efect).toBe('conflict')
    expect(storage._m.has(PREFIX_CARTE_NOUA + 'k1')).toBe(true)
    expect(ctrl.stare().formular.faza).toBe('lamurire')
    expect(ap.toast.some(([, m]) => m === MESAJ_CONFLICT)).toBe(true)
  })
  it('42501 la o RETRIMITERE nu dovedește nimic: urma rămâne (dreptul s-a putut schimba între timp)', async () => {
    const rasp = [{ error: { message: 'Failed to fetch' } }, { error: { code: '42501', message: 'x' }, status: 403 }]
    const { ctrl, storage } = cadru({ rpc: async () => rasp.shift() })
    await ctrl.reconciliaza(); ctrl.deschide()
    await ctrl.trimite(ARGS)
    expect((await ctrl.trimite(ARGS)).efect).toBe('necunoscut')
    expect(storage._m.has(PREFIX_CARTE_NOUA + 'k1')).toBe(true)
  })
  it('migrarea neaplicată (PGRST202 la RPC): refuz dovedit, starea „neactivat”, formularul se închide, nicio altă trimitere', async () => {
    let apeluri = 0
    const { ctrl, storage } = cadru({ rpc: async () => { apeluri++; return { error: { code: 'PGRST202', message: 'Could not find the function' }, status: 404 } } })
    await ctrl.reconciliaza(); ctrl.deschide()
    expect((await ctrl.trimite(ARGS)).efect).toBe('refuz')
    expect(ctrl.stare().stare).toBe('neactivat'); expect(ctrl.stare().mesaj).toBe(MESAJ_NEACTIV); expect(ctrl.stare().formular).toBe(null)
    expect(storage._m.has(PREFIX_CARTE_NOUA + 'k1')).toBe(false)
    ctrl.deschide()
    expect((await ctrl.trimite(ARGS)).efect).toBe('neactivat')
    expect(apeluri).toBe(1)
  })
  it('răspuns 200 FĂRĂ forma așteptată (fără carte_id / null / listă) = rezultat NECUNOSCUT: urma rămâne, formularul înghețat, lista se recitește, nimic „creat”; retrimiterea reușită închide', async () => {
    const rasp = [{ data: { altceva: true }, error: null, status: 200 }, { data: null, error: null, status: 200 }, { data: [REZ], error: null, status: 200 }, { data: REZ, error: null, status: 200 }]
    let recitiri = 0
    const storage = storageFals(), ap = { toast: [], creata: [] }
    const c2 = creeazaControlerCarteNoua({ cont: 'cont-A', registru: creeazaRegistruIntentii(storage, PREFIX_CARTE_NOUA), blocheaza: lacate(), rpc: async () => rasp.shift(),
      citesteJurnal: async () => [], cheieNoua: () => 'k1', peToast: (m, t) => ap.toast.push([t || 'ok', m]), peCreata: (d) => ap.creata.push(d), peRecitire: () => { recitiri++ } })
    await c2.reconciliaza(); c2.deschide()
    for (let i = 0; i < 3; i++) {
      expect((await c2.trimite(ARGS)).efect).toBe('necunoscut')
      expect(storage._m.has(PREFIX_CARTE_NOUA + 'k1')).toBe(true)
      expect(c2.stare().formular.faza).toBe('lamurire')
      expect(c2.stare().deLamurit.map(x => x.cheie)).toEqual(['k1'])
    }
    expect(ap.creata).toEqual([]); expect(recitiri).toBe(3)
    expect(ap.toast.filter(([t, m]) => t === 'warn' && m === MESAJ_FORMA).length).toBe(3)
    expect((await c2.trimite(ARGS)).efect).toBe('succes')
    expect(storage._m.has(PREFIX_CARTE_NOUA + 'k1')).toBe(false); expect(ap.creata[0]).toMatchObject({ carteId: 9 })
  })
  it('„RPC lipsă” (PGRST202 / 404) la o RETRIMITERE nu dovedește nimic: prima încercare a putut fi comisă → urma rămâne, „de lămurit”', async () => {
    const rasp = [{ error: { message: 'Failed to fetch' } }, { error: { code: 'PGRST202', message: 'Could not find the function' }, status: 404 }]
    const { ctrl, storage } = cadru({ rpc: async () => rasp.shift() })
    await ctrl.reconciliaza(); ctrl.deschide()
    expect((await ctrl.trimite(ARGS)).efect).toBe('necunoscut')
    expect((await ctrl.trimite(ARGS)).efect).toBe('necunoscut')
    expect(storage._m.has(PREFIX_CARTE_NOUA + 'k1')).toBe(true)
    expect(ctrl.stare().stare).toBe('gata'); expect(ctrl.stare().deLamurit.map(x => x.cheie)).toEqual(['k1'])
  })
  it('după un rezultat necunoscut / CT409 controlerul cere recitirea listei (peRecitire), cu cheia păstrată', async () => {
    const rasp = [{ error: { message: 'Failed to fetch' } }, { error: { code: 'CT409', message: 'x' }, status: 400 }]
    let recitiri = 0
    const storage = storageFals()
    const c = creeazaControlerCarteNoua({ cont: 'cont-A', registru: creeazaRegistruIntentii(storage, PREFIX_CARTE_NOUA), blocheaza: lacate(), rpc: async () => rasp.shift(),
      citesteJurnal: async () => [], cheieNoua: () => 'k1', peRecitire: async () => { recitiri++; throw new Error('recitirea a picat: nu schimbă cererea') } })
    await c.reconciliaza(); c.deschide()
    expect((await c.trimite(ARGS)).efect).toBe('necunoscut'); expect(recitiri).toBe(1)
    expect((await c.trimite(ARGS)).efect).toBe('conflict'); expect(recitiri).toBe(2)
    expect(storage._m.has(PREFIX_CARTE_NOUA + 'k1')).toBe(true)
  })
  it('spațiul intențiilor e propriu (nu se amestecă cu „Catalog PVLA”)', async () => {
    const storage = storageFals()
    storage.setItem(PREFIX_PVLA + 'x', JSON.stringify({ cheie: 'x', operatie: 'reguli_noua', carte: 7, cont: 'cont-A', la: '2026-12-01T00:00:00Z' }))
    const { ctrl } = cadru({ storage })
    await ctrl.reconciliaza()
    expect(ctrl.stare().deLamurit).toEqual([])
  })
})

describe('L24: demontare, două taburi, o singură acțiune în zbor', () => {
  it('demontarea în timpul apelului: rezultatul nu mai atinge ecranul („ignorat”), apelantul nu e anunțat', async () => {
    const a = amanat()
    const { ctrl, ap } = cadru({ rpc: () => a.p })
    await ctrl.reconciliaza(); ctrl.deschide()
    const p = ctrl.trimite(ARGS)
    await new Promise(r => setTimeout(r, 0)); await new Promise(r => setTimeout(r, 0))
    ctrl.demonteaza()
    a.rez({ data: REZ, error: null, status: 200 })
    expect((await p).efect).toBe('ignorat'); expect(ap.creata).toEqual([])
  })
  it('două taburi (același storage + același lacăt): B vede cererea lui A „de lămurit” și o retrimite IDENTIC; A nu o mai poate trimite', async () => {
    const storage = storageFals(), lacat = lacate()
    const r = []
    const rasp = [{ error: { message: 'Failed to fetch' } }, { data: REZ, error: null, status: 200 }]
    const rpc = async (n, a) => { r.push(a); return rasp.shift() }
    const A = cadru({ storage, lacat, rpc }), B = cadru({ storage, lacat, rpc, chei: ['b1'] })
    await A.ctrl.reconciliaza(); A.ctrl.deschide()
    expect((await A.ctrl.trimite(ARGS)).efect).toBe('necunoscut')
    await B.ctrl.reconciliaza()
    expect(B.ctrl.stare().deLamurit.map(i => i.cheie)).toEqual(['k1'])
    expect((await B.ctrl.retrimite('k1')).efect).toBe('succes')
    expect(r.map(a => a.p_cheie)).toEqual(['k1', 'k1'])
    expect((await A.ctrl.trimite(ARGS)).efect).toBe('fara_intentie')
    expect(r.length).toBe(2)
  })
  it('o singură acțiune în zbor', async () => {
    const a = amanat()
    const { ctrl, ap } = cadru({ rpc: async (n, x) => { ap.rpc.push([n, x]); await a.p; return { data: REZ, error: null, status: 200 } } })
    await ctrl.reconciliaza(); ctrl.deschide()
    const p1 = ctrl.trimite(ARGS)
    await new Promise(r => setTimeout(r, 0)); await new Promise(r => setTimeout(r, 0))
    expect((await ctrl.retrimite('k1')).efect).toBe('ocupat')
    a.rez(); expect((await p1).efect).toBe('succes')
    expect(ap.rpc.length).toBe(1)
  })
})

describe('fail-closed: fără lacăt / storage / cont, nimic nu pleacă', () => {
  it('fără Web Locks: nimic trimis', async () => {
    const { ctrl, ap } = cadru({ lacat: null })
    await ctrl.reconciliaza(); ctrl.deschide()
    expect((await ctrl.trimite(ARGS)).efect).toBe('fara_lacat')
    expect(ap.rpc.length).toBe(0); expect(ap.toast.some(([, m]) => m === MESAJ_FARA_LACAT)).toBe(true)
  })
  it('storage care nu păstrează intrarea: nimic trimis', async () => {
    const s = storageFals(); s.setItem = () => {}
    const { ctrl, ap } = cadru({ storage: s })
    await ctrl.reconciliaza(); ctrl.deschide()
    expect((await ctrl.trimite(ARGS)).efect).toBe('storage'); expect(ap.rpc.length).toBe(0)
  })
  it('sesiunea s-a schimbat (alt cont): nimic trimis; fără cont logat: nimic trimis', async () => {
    const { ctrl, ap } = cadru({ contCurent: async () => 'cont-B' })
    await ctrl.reconciliaza(); ctrl.deschide()
    expect((await ctrl.trimite(ARGS)).efect).toBe('alt_cont'); expect(ap.rpc.length).toBe(0); expect(ap.toast.some(([, m]) => m === MESAJ_ALT_CONT)).toBe(true)
    const b = cadru({ cont: null })
    b.ctrl.deschide()
    expect((await b.ctrl.trimite(ARGS)).efect).toBe('fara_cont'); expect(b.ap.rpc.length).toBe(0)
  })
})

describe('reconcilierea cu jurnalul serverului (ctc_carte_intentii)', () => {
  it('cheia găsită cu rezultat (cartea) = înregistrată: urma iese, anunț cu numărul cărții', async () => {
    const storage = storageFals()
    let jurnal = []
    const { ctrl, ap } = cadru({ storage, rpc: async () => ({ error: { message: 'Failed to fetch' } }), jurnal: async () => jurnal })
    await ctrl.reconciliaza(); ctrl.deschide()
    expect((await ctrl.trimite(ARGS)).efect).toBe('necunoscut')
    expect(ctrl.stare().deLamurit.map(i => i.cheie)).toEqual(['k1'])
    jurnal = [{ cheie: 'k1', rezultat: { carte_id: 9 } }]
    await ctrl.reconciliaza()
    expect(storage._m.has(PREFIX_CARTE_NOUA + 'k1')).toBe(false)
    expect(ctrl.stare().deLamurit).toEqual([]); expect(ctrl.stare().formular).toBe(null)
    expect(ap.toast.some(([t, m]) => t === 'warn' && /creată pe server \(cartea #9\)/.test(m))).toBe(true)
  })
  it('jurnalul lipsă (PGRST205) cu urme locale: starea „neactivat” (nicio trimitere NOUĂ), dar urmele RĂMÂN „de lămurit” (lipsa jurnalului nu dovedește că prima creare nu s-a executat); jurnalul revenit = starea „gata”', async () => {
    const storage = storageFals()
    storage.setItem(PREFIX_CARTE_NOUA + 'k9', JSON.stringify({ cheie: 'k9', operatie: 'carte_creeaza', carte: DOMENIU, cont: 'cont-A', la: '2026-12-01T00:00:00Z', payload: ARGS }))
    let lipsa = true
    const { ctrl, ap } = cadru({ storage, jurnal: async () => { if (lipsa) { const e = new Error('x'); e.code = 'PGRST205'; throw e } return [] } })
    expect(await ctrl.reconciliaza()).toBe('neactivat')
    expect(ctrl.stare().mesaj).toContain(MESAJ_NEACTIV); expect(ctrl.stare().mesaj).toContain(MESAJ_JURNAL_LIPSA.trim())
    expect(ctrl.stare().deLamurit.map(i => [i.cheie, i.rezultat])).toEqual([['k9', 'neconfirmata']])
    ctrl.deschide(); expect((await ctrl.trimite(ARGS)).efect).toBe('neactivat'); expect(ap.rpc.length).toBe(0)
    lipsa = false
    expect(await ctrl.reconciliaza()).toBe('gata')
    expect(ctrl.stare().mesaj).toBe(''); expect(ctrl.stare().deLamurit.map(i => i.cheie)).toEqual(['k9'])
  })
  it('rezultatul din jurnal e luat în seamă doar cu un identificator de carte VALID (aceeași regulă ca la RPC): true / [9] / "abc" nu închid urma', async () => {
    const storage = storageFals()
    storage.setItem(PREFIX_CARTE_NOUA + 'k9', JSON.stringify({ cheie: 'k9', operatie: 'carte_creeaza', carte: DOMENIU, cont: 'cont-A', la: '2026-12-01T00:00:00Z', payload: ARGS }))
    for (const rau of [true, [9], 'abc', 0, -1, 1.5]) {
      const { ctrl } = cadru({ storage, jurnal: async () => [{ cheie: 'k9', rezultat: { carte_id: rau } }] })
      await ctrl.reconciliaza()
      expect(storage._m.has(PREFIX_CARTE_NOUA + 'k9')).toBe(true); expect(ctrl.stare().deLamurit.map(i => i.rezultat)).toEqual(['neconfirmata'])
    }
    const { ctrl, ap } = cadru({ storage, jurnal: async () => [{ cheie: 'k9', rezultat: { carte_id: '12' } }] })
    await ctrl.reconciliaza()
    expect(storage._m.has(PREFIX_CARTE_NOUA + 'k9')).toBe(false); expect(ap.toast.some(([, m]) => /cartea #12/.test(m))).toBe(true)
  })
  it('jurnalul care nu se poate citi (altă eroare): urmele locale rămân „de lămurit”, cu avertisment', async () => {
    const storage = storageFals()
    storage.setItem(PREFIX_CARTE_NOUA + 'k9', JSON.stringify({ cheie: 'k9', operatie: 'carte_creeaza', carte: DOMENIU, cont: 'cont-A', la: '2026-12-01T00:00:00Z', payload: ARGS }))
    const { ctrl } = cadru({ storage, jurnal: async () => { throw new Error('rețea') } })
    expect(await ctrl.reconciliaza()).toBe('gata')
    expect(ctrl.stare().deLamurit.map(i => i.cheie)).toEqual(['k9']); expect(ctrl.stare().mesaj).toMatch(/nu s-a putut citi/)
  })
  it('„Renunță”: fără retrimitere; urma rămâne până la 24 h de la ultima încercare', async () => {
    let t = Date.parse('2026-12-05T10:00:00Z')
    const storage = storageFals()
    const { ctrl } = cadru({ storage, rpc: async () => ({ error: { message: 'Failed to fetch' } }), acum: () => t })
    await ctrl.reconciliaza(); ctrl.deschide()
    await ctrl.trimite(ARGS)
    expect(await ctrl.renunta('k1')).toBe(true)
    expect((await ctrl.retrimite('k1')).efect).toBe('fara_intentie')
    t += ABANDON_EXPIRA_MS - 1000; await ctrl.reconciliaza()
    expect(storage._m.has(PREFIX_CARTE_NOUA + 'k1')).toBe(true)
    t += 2000; await ctrl.reconciliaza()
    expect(storage._m.has(PREFIX_CARTE_NOUA + 'k1')).toBe(false)
  })
  it('intențiile sunt pe cont: alt cont din același browser nu le vede', async () => {
    const storage = storageFals()
    const a = cadru({ storage, rpc: async () => ({ error: { message: 'Failed to fetch' } }) })
    await a.ctrl.reconciliaza(); a.ctrl.deschide(); await a.ctrl.trimite(ARGS)
    const b = cadru({ storage, cont: 'cont-B' })
    await b.ctrl.reconciliaza()
    expect(b.ctrl.stare().deLamurit).toEqual([]); expect(a.ctrl.stare().deLamurit.length).toBe(1)
  })
})
