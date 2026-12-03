// Testele controlerului filei „🛣️ Subtraversări” (CTC S6): tranzițiile L05 / L24 pe operațiile S6, cu promisiuni controlabile (fără rețea, fără React).
// Așteptările sunt scrise de mână din contract (docs/ctc/S6_SUBTRAVERSARI.md §2.4 + tabelul de decizie L05 al registrului S0b, extins cu 40001).
import { describe, it, expect } from 'vitest'
import { creeazaControlerSubtraversari, ABANDON_EXPIRA_MS, MESAJ_NEACTIV, MESAJ_FARA_DREPT, MESAJ_FARA_LACAT, MESAJ_ALT_CONT, MESAJ_VECHE } from './ctcSubtraversariControler.js'
import { creeazaRegistruIntentii } from './ctcRegistru.js'
import { PREFIX_SUBTRAVERSARI } from './ctcSubtraversari.js'
import { PREFIX_SUDARE } from './ctcSudare.js'

function storageFals() {
  const m = new Map()
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => { m.set(k, String(v)) }, removeItem: (k) => { m.delete(k) },
    get length() { return m.size }, key: (i) => [...m.keys()][i] ?? null, _m: m }
}
function amanat() { let rez; const p = new Promise((a) => { rez = a }); return { p, rez } }
const DATE = (jurnal = []) => ({ jurnal })
function lacate() {
  const coada = new Map()
  return (nume, fn) => { const p = (coada.get(nume) || Promise.resolve()).then(() => fn()); coada.set(nume, p.catch(() => {})); return p }
}
const P_NOU = { carte: 7, cod: 'TA4', denumire: 'Pârâu sintetic', unitate: null, tronson: null, km_start_m: 14355, km_end_m: 14387, lungime_teava_m: 32.5, tip: 'lest',
  lungime_tub_m: null, metoda: 'sapatura_deschisa', planse: [], executie: 'planificat', data_executie: null, observatii: null, subtraversare: null, versiune: null, motiv: null }
const P_MOD = { ...P_NOU, subtraversare: 41, versiune: 1, motiv: 'corectură' }
function cadru({ domeniu = 7, cont = 'cont-A', storage = storageFals(), citeste, rpc, chei = ['k1', 'k2', 'k3'], lacat = lacate(), contCurent, acum } = {}) {
  const ap = { rpc: [], chei: 0, toast: [] }
  const coada = [...chei]
  const ctrl = creeazaControlerSubtraversari({
    domeniu, cont, registru: creeazaRegistruIntentii(storage, PREFIX_SUBTRAVERSARI), blocheaza: lacat, ...(contCurent ? { contCurent } : {}), ...(acum ? { acum } : {}),
    rpc: rpc || (async (n, a) => { ap.rpc.push([n, a]); return { data: { id: 41, cod: 'TA4', versiune: 1 }, error: null, status: 200 } }),
    citeste: citeste || (async () => DATE()),
    cheieNoua: () => { ap.chei++; return coada.shift() },
    peToast: (m, t) => ap.toast.push([t || 'ok', m]),
  })
  return { ctrl, ap, storage }
}

describe('L05: o intenție = o cheie, pentru totdeauna', () => {
  it('necunoscut → înghețat; retrimiterea = ACEEAȘI cheie și aceleași argumente; succesul scoate urma', async () => {
    const r = []
    const rasp = [{ error: { message: 'Failed to fetch' } }, { data: { id: 41, cod: 'TA4', versiune: 1 }, error: null, status: 200 }]
    const { ctrl, ap, storage } = cadru({ rpc: async (n, a) => { r.push([n, a]); return rasp.shift() } })
    await ctrl.incarca()
    ctrl.deschide('salveaza')
    expect((await ctrl.trimite(P_NOU)).efect).toBe('necunoscut')
    expect(ctrl.stare().modal.faza).toBe('lamurire')
    expect(storage._m.has(PREFIX_SUBTRAVERSARI + 'k1')).toBe(true)
    // un formular înghețat NU trimite alt payload: retrimiterea pleacă identic, chiar dacă i se dă altceva
    expect((await ctrl.trimite({ ...P_NOU, cod: 'TD99' })).efect).toBe('succes')
    expect(ap.chei).toBe(1)
    expect(r[0]).toEqual(r[1])
    expect(r[1][0]).toBe('fn_ctc_subtraversare_salveaza')
    expect([r[1][1].p_cheie, r[1][1].p_cod, r[1][1].p_carte]).toEqual(['k1', 'TA4', 7])
    expect(storage._m.has(PREFIX_SUBTRAVERSARI + 'k1')).toBe(false)
    expect(ctrl.stare().modal).toBe(null)
  })
  it('spațiul intențiilor e propriu (nu se amestecă cu „WPS și sudori”)', async () => {
    const storage = storageFals()
    storage.setItem(PREFIX_SUDARE + 'x', JSON.stringify({ cheie: 'x', operatie: 'poanson_adauga', carte: 7, cont: 'cont-A', la: '2026-12-01T00:00:00Z' }))
    const { ctrl } = cadru({ storage })
    await ctrl.incarca()
    expect(ctrl.stare().deLamurit).toEqual([])
  })
  it('40001 dovedit (HTTP 409) = refuz: urma iese, formularul se ÎNCHIDE, lista se recitește; redeschis pe rândul nou = cheie NOUĂ, versiunea nouă', async () => {
    const rasp = [{ error: { code: '40001', message: 'ctc: subtraversarea s-a schimbat între timp (acum v2)' }, status: 409 }, { data: { id: 41, cod: 'TA4', versiune: 3 }, error: null, status: 200 }]
    const r = []
    let citiri = 0
    const { ctrl, storage, ap } = cadru({ rpc: async (n, a) => { r.push(a); return rasp.shift() }, citeste: async () => { citiri++; return DATE() } })
    await ctrl.incarca()
    ctrl.deschide('salveaza', { id: 41, versiune: 1 })
    expect((await ctrl.trimite(P_MOD)).efect).toBe('refuz')
    expect(storage._m.has(PREFIX_SUBTRAVERSARI + 'k1')).toBe(false)
    expect(ctrl.stare().modal).toBe(null)
    expect(citiri).toBe(2)
    expect(ap.toast.some(([t, m]) => t === 'error' && /formularul s-a închis/.test(m))).toBe(true)
    // un formular închis nu mai trimite nimic (nici versiunea veche)
    expect((await ctrl.trimite(P_MOD)).efect).toBe('fara_formular')
    ctrl.deschide('salveaza', { id: 41, versiune: 2 })
    expect((await ctrl.trimite({ ...P_MOD, versiune: 2 })).efect).toBe('succes')
    expect(r.map(a => [a.p_cheie, a.p_versiune])).toEqual([['k1', 1], ['k2', 2]])
  })
  it('alt refuz dovedit (23514) lasă formularul DESCHIS și deblocat, pentru corectură', async () => {
    const { ctrl } = cadru({ rpc: async () => ({ error: { code: '23514', message: 'ctc: tronsonul legat nu e al proiectului cărții' }, status: 400 }) })
    await ctrl.incarca()
    ctrl.deschide('salveaza')
    expect((await ctrl.trimite(P_NOU)).efect).toBe('refuz')
    expect(ctrl.stare().modal.faza).toBe('editare')
    expect(ctrl.stare().modal.intentie).toBe(null)
  })
  it('40001 fără status 4xx = NECUNOSCUT: urma rămâne, formularul înghețat', async () => {
    const { ctrl, storage } = cadru({ rpc: async () => ({ error: { code: '40001', message: 'x' }, status: 503 }) })
    await ctrl.incarca()
    ctrl.deschide('salveaza')
    expect((await ctrl.trimite(P_MOD)).efect).toBe('necunoscut')
    expect(storage._m.has(PREFIX_SUBTRAVERSARI + 'k1')).toBe(true)
    expect(ctrl.stare().modal.faza).toBe('lamurire')
  })
  it('CT409 = conflict: urma rămâne, formularul înghețat', async () => {
    const { ctrl, storage } = cadru({ rpc: async () => ({ error: { code: 'CT409', message: 'ctc: cheia de intenție a fost folosită pentru altă cerere' }, status: 400 }) })
    await ctrl.incarca()
    ctrl.deschide('salveaza')
    expect((await ctrl.trimite(P_NOU)).efect).toBe('conflict')
    expect(storage._m.has(PREFIX_SUBTRAVERSARI + 'k1')).toBe(true)
    expect(ctrl.stare().modal.faza).toBe('lamurire')
  })
  it('23505 (cod deja folosit) la prima trimitere = refuz: urma iese, mesajul serverului', async () => {
    const { ctrl, ap, storage } = cadru({ rpc: async () => ({ error: { code: '23505', message: 'ctc: codul TA4 e deja folosit de o subtraversare activă a cărții' }, status: 409 }) })
    await ctrl.incarca()
    ctrl.deschide('salveaza')
    expect((await ctrl.trimite(P_NOU)).efect).toBe('refuz')
    expect(storage._m.has(PREFIX_SUBTRAVERSARI + 'k1')).toBe(false)
    expect(ap.toast.some(([t, m]) => t === 'error' && /deja folosit/.test(m))).toBe(true)
  })
  it('42501 la o RETRIMITERE nu dovedește nimic: urma rămâne', async () => {
    const rasp = [{ error: { message: 'Failed to fetch' } }, { error: { code: '42501', message: 'x' }, status: 403 }]
    const { ctrl, storage } = cadru({ rpc: async () => rasp.shift() })
    await ctrl.incarca()
    ctrl.deschide('anuleaza', { id: 41 })
    await ctrl.trimite({ subtraversare: 41, versiune: 2, motiv: 'dublură' })
    expect((await ctrl.trimite({ subtraversare: 41, versiune: 2, motiv: 'dublură' })).efect).toBe('necunoscut')
    expect(storage._m.has(PREFIX_SUBTRAVERSARI + 'k1')).toBe(true)
  })
})

describe('L24: demontare, încărcări în ordine inversă, două taburi', () => {
  it('demontarea în timpul apelului: rezultatul nu mai atinge ecranul (efect „ignorat”)', async () => {
    const a = amanat()
    const { ctrl } = cadru({ rpc: () => a.p })
    await ctrl.incarca()
    ctrl.deschide('salveaza')
    const p = ctrl.trimite(P_NOU)
    await new Promise(r => setTimeout(r, 0)); await new Promise(r => setTimeout(r, 0))
    ctrl.demonteaza()
    a.rez({ data: { id: 41 }, error: null, status: 200 })
    expect((await p).efect).toBe('ignorat')
  })
  it('două încărcări rezolvate în ordine inversă: câștigă ultima cerută, cea veche e „depășită”', async () => {
    const x = amanat(), y = amanat()
    const coada = [x, y]
    const { ctrl } = cadru({ citeste: () => coada.shift().p })
    const p1 = ctrl.incarca(), p2 = ctrl.incarca()
    y.rez({ jurnal: [], semn: 'nou' }); expect(await p2).toBe('gata')
    x.rez({ jurnal: [], semn: 'vechi' }); expect(await p1).toBe('depasit')
    expect(ctrl.stare().date.semn).toBe('nou')
  })
  it('două taburi (același storage + același lacăt): B vede intenția lui A „de lămurit” și o retrimite IDENTIC; A nu o mai poate trimite după aceea', async () => {
    const storage = storageFals(), lacat = lacate()
    const r = []
    const rasp = [{ error: { message: 'Failed to fetch' } }, { data: { id: 41, cod: 'TA4', versiune: 1 }, error: null, status: 200 }]
    const rpc = async (n, a) => { r.push(a); return rasp.shift() }
    const A = cadru({ storage, lacat, rpc }), B = cadru({ storage, lacat, rpc, chei: ['b1'] })
    await A.ctrl.incarca(); A.ctrl.deschide('salveaza')
    expect((await A.ctrl.trimite(P_NOU)).efect).toBe('necunoscut')
    await B.ctrl.incarca()
    expect(B.ctrl.stare().deLamurit.map(i => i.cheie)).toEqual(['k1'])
    expect((await B.ctrl.retrimite('k1')).efect).toBe('succes')
    expect(r.map(a => a.p_cheie)).toEqual(['k1', 'k1'])
    expect((await A.ctrl.trimite(P_NOU)).efect).toBe('fara_intentie')
    expect(r.length).toBe(2)
  })
})

describe('intenția scrisă dar nemarcată (a doua scriere în storage eșuează)', () => {
  const storageFragil = (stergeMerge) => {
    const s = storageFals(); let scrieri = 0
    const set = s.setItem
    s.setItem = (k, v) => { if (++scrieri > 1) throw new Error('QuotaExceededError'); set(k, v) }
    if (!stergeMerge) s.removeItem = () => { throw new Error('storage blocat') }
    return s
  }
  it('ștergerea reușește: nimic trimis, formularul se deblochează fără intenție; trimiterea următoare = cheie nouă cu datele NOI', async () => {
    const storage = storageFragil(true)
    const { ctrl, ap } = cadru({ storage })
    await ctrl.incarca(); ctrl.deschide('salveaza')
    expect((await ctrl.trimite({ ...P_NOU, cod: 'TA1' })).efect).toBe('storage')
    expect(ap.rpc).toEqual([])
    expect(ctrl.stare().modal.faza).toBe('editare')
    storage.setItem = (k, v) => storage._m.set(k, String(v))
    expect((await ctrl.trimite({ ...P_NOU, cod: 'TA2' })).efect).toBe('succes')
    expect(ap.rpc.map(([, a]) => [a.p_cheie, a.p_cod])).toEqual([['k2', 'TA2']])
  })
  it('ștergerea eșuează: formularul rămâne ÎNGHEȚAT (doar retrimitere identică); datele noi nu pleacă sub cheia veche', async () => {
    const storage = storageFragil(false)
    const { ctrl, ap } = cadru({ storage })
    await ctrl.incarca(); ctrl.deschide('salveaza')
    expect((await ctrl.trimite({ ...P_NOU, cod: 'TA1' })).efect).toBe('storage')
    expect(ap.rpc).toEqual([])
    expect(ctrl.stare().modal.faza).toBe('lamurire')
    storage.setItem = (k, v) => storage._m.set(k, String(v))
    expect((await ctrl.trimite({ ...P_NOU, cod: 'TA2' })).efect).toBe('succes')
    expect(ap.rpc.map(([, a]) => [a.p_cheie, a.p_cod])).toEqual([['k1', 'TA1']])
  })
})

describe('fail-closed: fără lacăt / storage / cont, nimic nu pleacă', () => {
  it('fără Web Locks: nimic trimis', async () => {
    const { ctrl, ap } = cadru({ lacat: null })
    await ctrl.incarca()
    ctrl.deschide('salveaza')
    expect((await ctrl.trimite(P_NOU)).efect).toBe('fara_lacat')
    expect(ap.rpc.length).toBe(0)
    expect(ap.toast.some(([, m]) => m === MESAJ_FARA_LACAT)).toBe(true)
  })
  it('storage care nu păstrează intrarea: nimic trimis', async () => {
    const s = storageFals(); s.setItem = () => {}
    const { ctrl, ap } = cadru({ storage: s })
    await ctrl.incarca()
    ctrl.deschide('salveaza')
    expect((await ctrl.trimite(P_NOU)).efect).toBe('storage')
    expect(ap.rpc.length).toBe(0)
  })
  it('sesiunea s-a schimbat (alt cont): nimic trimis', async () => {
    const { ctrl, ap } = cadru({ contCurent: async () => 'cont-B' })
    await ctrl.incarca()
    ctrl.deschide('salveaza')
    expect((await ctrl.trimite(P_NOU)).efect).toBe('alt_cont')
    expect(ap.rpc.length).toBe(0)
    expect(ap.toast.some(([, m]) => m === MESAJ_ALT_CONT)).toBe(true)
  })
  it('o singură acțiune în zbor', async () => {
    const a = amanat()
    const { ctrl, ap } = cadru({ rpc: async (n, x) => { ap.rpc.push([n, x]); await a.p; return { data: { id: 41, cod: 'TA4', versiune: 1 }, error: null, status: 200 } } })
    await ctrl.incarca()
    ctrl.deschide('salveaza')
    const p1 = ctrl.trimite(P_NOU)
    await new Promise(r => setTimeout(r, 0)); await new Promise(r => setTimeout(r, 0))
    expect((await ctrl.retrimite('k1')).efect).toBe('ocupat')
    a.rez(); expect((await p1).efect).toBe('succes')
    expect(ap.rpc.length).toBe(1)
  })
})

describe('încărcarea: neactivat ≠ fără drept ≠ eroare (L18); reconcilierea cu jurnalul serverului', () => {
  it('42P01 / PGRST202 = neactivat; 42501 = fără drept', async () => {
    const a = cadru({ citeste: async () => { const e = new Error('x'); e.code = 'PGRST202'; throw e } })
    expect(await a.ctrl.incarca()).toBe('neactivat'); expect(a.ctrl.stare().mesaj).toBe(MESAJ_NEACTIV)
    const b = cadru({ citeste: async () => { const e = new Error('fără drept'); e.code = '42501'; throw e } })
    expect(await b.ctrl.incarca()).toBe('fara_drept'); expect(b.ctrl.stare().mesaj).toBe(MESAJ_FARA_DREPT)
  })
  it('intenția găsită în jurnal cu rezultat = înregistrată: urma iese, anunț', async () => {
    const storage = storageFals()
    let jurnal = []
    const rasp = [{ error: { message: 'Failed to fetch' } }]
    const { ctrl, ap } = cadru({ storage, rpc: async () => rasp.shift(), citeste: async () => DATE(jurnal) })
    await ctrl.incarca()
    ctrl.deschide('salveaza')
    expect((await ctrl.trimite(P_NOU)).efect).toBe('necunoscut')
    expect(ctrl.stare().deLamurit.map(i => i.cheie)).toEqual(['k1'])
    jurnal = [{ cheie: 'k1', operatie: 'salveaza', rezultat_id: 41 }]
    await ctrl.incarca()
    expect(storage._m.has(PREFIX_SUBTRAVERSARI + 'k1')).toBe(false)
    expect(ctrl.stare().deLamurit).toEqual([])
    expect(ctrl.stare().modal).toBe(null)
    expect(ap.toast.some(([t, m]) => t === 'warn' && /înregistrată pe server \(#41\)/.test(m))).toBe(true)
  })
  it('„Renunță”: fără retrimitere; urma rămâne până la 24 h de la ultima încercare', async () => {
    let t = Date.parse('2026-12-02T10:00:00Z')
    const storage = storageFals()
    const { ctrl } = cadru({ storage, rpc: async () => ({ error: { message: 'Failed to fetch' } }), acum: () => t })
    await ctrl.incarca()
    ctrl.deschide('salveaza')
    await ctrl.trimite(P_NOU)
    expect(await ctrl.renunta('k1')).toBe(true)
    expect((await ctrl.retrimite('k1')).efect).toBe('fara_intentie')
    t += ABANDON_EXPIRA_MS - 1000; await ctrl.incarca()
    expect(storage._m.has(PREFIX_SUBTRAVERSARI + 'k1')).toBe(true)
    t += 2000; await ctrl.incarca()
    expect(storage._m.has(PREFIX_SUBTRAVERSARI + 'k1')).toBe(false)
  })
  it('S6+ §8.4: intenția ecranului vechi (planșa unică) NU se retrimite; se lămurește DOAR din jurnal (găsită cu rezultat = înregistrată, urma iese)', async () => {
    const storage = storageFals()
    // urma lăsată de ecranul de dinainte de 20270130a: aceeași formă a registrului, payload cu „plansa” (semnătura veche)
    storage.setItem(PREFIX_SUBTRAVERSARI + 'kv', JSON.stringify({ cheie: 'kv', operatie: 'salveaza', carte: 7, cont: 'cont-A', la: '2026-12-02T20:00:00Z',
      ultima_incercare: '2026-12-02T20:00:00Z', payload: { ...P_NOU, planse: undefined, plansa: 'PL-1' } }))
    let jurnal = []
    const { ctrl, ap } = cadru({ storage, citeste: async () => DATE(jurnal) })
    await ctrl.incarca()
    expect(ctrl.stare().deLamurit.map(i => [i.cheie, i.veche])).toEqual([['kv', true]])
    expect((await ctrl.retrimite('kv')).efect).toBe('veche')
    expect(ap.rpc).toEqual([])
    expect(ap.toast.some(([t, m]) => t === 'warn' && m === MESAJ_VECHE)).toBe(true)
    jurnal = [{ cheie: 'kv', operatie: 'salveaza', rezultat_id: 41 }]
    await ctrl.incarca()
    expect(storage._m.has(PREFIX_SUBTRAVERSARI + 'kv')).toBe(false)
    expect(ctrl.stare().deLamurit).toEqual([])
    expect(ap.toast.some(([t, m]) => t === 'warn' && /înregistrată pe server \(#41\)/.test(m))).toBe(true)
  })
  it('S6+ §8.4: intenția veche negăsită în jurnal: „Renunță” o scoate după 24 h, fără nicio trimitere', async () => {
    let t = Date.parse('2026-12-03T10:00:00Z')
    const storage = storageFals()
    storage.setItem(PREFIX_SUBTRAVERSARI + 'kv', JSON.stringify({ cheie: 'kv', operatie: 'salveaza', carte: 7, cont: 'cont-A', la: '2026-12-03T09:00:00Z',
      ultima_incercare: '2026-12-03T09:00:00Z', payload: { ...P_NOU, planse: undefined, plansa: null } }))
    const { ctrl, ap } = cadru({ storage, acum: () => t })
    await ctrl.incarca()
    expect(await ctrl.renunta('kv')).toBe(true)
    t += ABANDON_EXPIRA_MS + 1000; await ctrl.incarca()
    expect(storage._m.has(PREFIX_SUBTRAVERSARI + 'kv')).toBe(false)
    expect(ap.rpc).toEqual([])
  })
  it('intențiile sunt pe carte: alta carte nu le vede', async () => {
    const storage = storageFals()
    const a = cadru({ storage, domeniu: 7, rpc: async () => ({ error: { message: 'Failed to fetch' } }) })
    await a.ctrl.incarca(); a.ctrl.deschide('salveaza'); await a.ctrl.trimite(P_NOU)
    const b = cadru({ storage, domeniu: 8 })
    await b.ctrl.incarca()
    expect(b.ctrl.stare().deLamurit).toEqual([])
    expect(a.ctrl.stare().deLamurit.length).toBe(1)
  })
})
