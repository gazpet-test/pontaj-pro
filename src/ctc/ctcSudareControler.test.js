// Testele controlerului filei „🔥 WPS și sudori” (CTC S9a): tranzițiile L05 / L24, cu promisiuni controlabile (fără rețea, fără React).
// Așteptările sunt scrise de mână din contract (docs/ctc/S9A_WPS_SUDORI.md §2.8 + tabelul de decizie L05 al registrului S0b, extins cu 40001).
import { describe, it, expect } from 'vitest'
import { creeazaControlerSudare, ABANDON_EXPIRA_MS, MESAJ_NEACTIV, MESAJ_FARA_DREPT } from './ctcSudareControler.js'
import { creeazaRegistruIntentii, PREFIX_INTENTIE } from './ctcRegistru.js'
import { PREFIX_SUDARE } from './ctcSudare.js'

function storageFals() {
  const m = new Map()
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => { m.set(k, String(v)) }, removeItem: (k) => { m.delete(k) },
    get length() { return m.size }, key: (i) => [...m.keys()][i] ?? null, _m: m }
}
function amanat() { let rez; const p = new Promise((a) => { rez = a }); return { p, rez } }
const tick = () => new Promise(r => setTimeout(r, 0))
const DATE = (jurnal = []) => ({ jurnal })
function lacate() {
  const coada = new Map()
  return (nume, fn) => { const p = (coada.get(nume) || Promise.resolve()).then(() => fn()); coada.set(nume, p.catch(() => {})); return p }
}
const P_POANSON = { cod: 'AB1', employee: 3, extern: null, de_la: '2025-01-01', pana_la: null }
const P_EXEC = { sudura: 11, remediere: 0, data: '2026-03-10', procedura: 5, procedee: null, grosime: null, diametru: null, observatii: null, versiune: 1, motiv: 'corectura' }
function cadru({ domeniu = 0, cont = 'cont-A', storage = storageFals(), citeste, rpc, chei = ['k1', 'k2', 'k3'], lacat = lacate(), contCurent, acum } = {}) {
  const ap = { rpc: [], chei: 0, toast: [] }
  const coada = [...chei]
  const ctrl = creeazaControlerSudare({
    domeniu, cont, registru: creeazaRegistruIntentii(storage, PREFIX_SUDARE), blocheaza: lacat, ...(contCurent ? { contCurent } : {}), ...(acum ? { acum } : {}),
    rpc: rpc || (async (n, a) => { ap.rpc.push([n, a]); return { data: { id: 1, cod: 'AB1', versiune: 2 }, error: null, status: 200 } }),
    citeste: citeste || (async () => DATE()),
    cheieNoua: () => { ap.chei++; return coada.shift() },
    peToast: (m, t) => ap.toast.push([t || 'ok', m]),
  })
  return { ctrl, ap, storage }
}

describe('L05: o intenție = o cheie, pentru totdeauna', () => {
  it('poanson: necunoscut → înghețat; retrimiterea = ACEEAȘI cheie și aceleași argumente; succesul scoate urma', async () => {
    const r = []
    const rasp = [{ error: { message: 'Failed to fetch' } }, { data: { id: 4, cod: 'AB1' }, error: null, status: 200 }]
    const { ctrl, ap, storage } = cadru({ rpc: async (n, a) => { r.push([n, a]); return rasp.shift() } })
    await ctrl.incarca()
    ctrl.deschide('poanson_adauga')
    expect((await ctrl.trimite(P_POANSON)).efect).toBe('necunoscut')
    expect(ctrl.stare().modal.faza).toBe('lamurire')
    expect(storage._m.has(PREFIX_SUDARE + 'k1')).toBe(true)
    expect((await ctrl.trimite({ ...P_POANSON, cod: 'ZZ9' })).efect).toBe('succes')
    expect(ap.chei).toBe(1)
    expect(r[0]).toEqual(r[1])
    expect(r[1]).toEqual(['fn_ctc_poanson_adauga', { p_cheie: 'k1', p_cod: 'AB1', p_employee: 3, p_extern: null, p_de_la: '2025-01-01', p_pana_la: null }])
    expect(storage._m.has(PREFIX_SUDARE + 'k1')).toBe(false)
    expect(ctrl.stare().modal).toBe(null)
  })
  it('40001 dovedit (HTTP 409) la o corectură = refuz: urma iese, formularul se deblochează, o nouă încercare primește cheie NOUĂ', async () => {
    const rasp = [{ error: { code: '40001', message: 'ctc: execuția s-a schimbat între timp' }, status: 409 }, { data: { id: 7, versiune: 3 }, error: null, status: 200 }]
    const r = []
    const { ctrl, storage } = cadru({ domeniu: 7, rpc: async (n, a) => { r.push(a); return rasp.shift() } })
    await ctrl.incarca()
    ctrl.deschide('executie_salveaza', { sudura: 11 })
    expect((await ctrl.trimite(P_EXEC)).efect).toBe('refuz')
    expect(storage._m.has(PREFIX_SUDARE + 'k1')).toBe(false)
    expect(ctrl.stare().modal.faza).toBe('editare')
    expect(ctrl.stare().modal.intentie).toBe(null)
    expect((await ctrl.trimite({ ...P_EXEC, versiune: 2 })).efect).toBe('succes')
    expect(r.map(a => a.p_cheie)).toEqual(['k1', 'k2'])
    expect(r[1].p_versiune).toBe(2)
  })
  it('40001 fără status 4xx (5xx / rețea) = NECUNOSCUT: urma rămâne, formularul înghețat', async () => {
    const { ctrl, storage } = cadru({ domeniu: 7, rpc: async () => ({ error: { code: '40001', message: 'x' }, status: 503 }) })
    await ctrl.incarca()
    ctrl.deschide('executie_salveaza')
    expect((await ctrl.trimite(P_EXEC)).efect).toBe('necunoscut')
    expect(storage._m.has(PREFIX_SUDARE + 'k1')).toBe(true)
    expect(ctrl.stare().modal.faza).toBe('lamurire')
  })
  it('CT409 = conflict: nimic executat, urma rămâne, formularul înghețat', async () => {
    const { ctrl, storage } = cadru({ rpc: async () => ({ error: { code: 'CT409', message: 'ctc: cheia de intenție a fost folosită pentru altă cerere' }, status: 400 }) })
    await ctrl.incarca()
    ctrl.deschide('poanson_adauga')
    expect((await ctrl.trimite(P_POANSON)).efect).toBe('conflict')
    expect(storage._m.has(PREFIX_SUDARE + 'k1')).toBe(true)
    expect(ctrl.stare().modal.faza).toBe('lamurire')
  })
  it('42501 la o RETRIMITERE nu dovedește nimic (dreptul se verifică înaintea cheii): urma rămâne', async () => {
    const rasp = [{ error: { message: 'timeout' } }, { error: { code: '42501', message: 'drept' }, status: 403 }]
    const { ctrl, storage } = cadru({ rpc: async () => rasp.shift() })
    await ctrl.incarca()
    ctrl.deschide('poanson_adauga')
    await ctrl.trimite(P_POANSON)
    expect((await ctrl.trimite(P_POANSON)).efect).toBe('necunoscut')
    expect(storage._m.has(PREFIX_SUDARE + 'k1')).toBe(true)
  })
})

describe('L24: o acțiune în zbor, epoca, contul, lacătul', () => {
  it('a doua apăsare în zbor = „ocupat”; un singur apel', async () => {
    const a = amanat()
    let n = 0
    const { ctrl } = cadru({ rpc: () => { n++; return a.p } })
    await ctrl.incarca()
    ctrl.deschide('poanson_adauga')
    const p1 = ctrl.trimite(P_POANSON)
    expect((await ctrl.trimite(P_POANSON)).efect).toBe('ocupat')
    a.rez({ data: { id: 1 }, error: null, status: 200 }); await p1
    expect(n).toBe(1)
  })
  it('demontarea în timpul apelului: rezultatul nu mai atinge ecranul (efect „ignorat”)', async () => {
    const a = amanat()
    const { ctrl } = cadru({ rpc: () => a.p })
    await ctrl.incarca()
    ctrl.deschide('poanson_adauga')
    const p = ctrl.trimite(P_POANSON)
    await tick()
    ctrl.demonteaza()
    a.rez({ data: { id: 1 }, error: null, status: 200 })
    expect((await p).efect).toBe('ignorat')
  })
  it('alt cont în sesiune = nu trimite nimic; fără lacăt (Web Locks) = nu trimite și nu scrie nimic local', async () => {
    const x = cadru({ contCurent: async () => 'cont-B' })
    await x.ctrl.incarca(); x.ctrl.deschide('poanson_adauga')
    expect((await x.ctrl.trimite(P_POANSON)).efect).toBe('alt_cont')
    expect(x.ap.rpc.length).toBe(0)
    expect(x.storage._m.size).toBe(0)
    const y = cadru({ lacat: null })
    await y.ctrl.incarca(); y.ctrl.deschide('poanson_adauga')
    expect((await y.ctrl.trimite(P_POANSON)).efect).toBe('fara_lacat')
    expect(y.ap.rpc.length).toBe(0)
    expect(y.storage._m.size).toBe(0)
  })
  it('operație necunoscută la deschidere = eroare (nu se inventează RPC-uri)', () => {
    const { ctrl } = cadru()
    expect(() => ctrl.deschide('sterge_tot')).toThrow(/operație necunoscută/)
  })
})

describe('domeniul și reconcilierea cu jurnalul (ctc_sudare_intentii)', () => {
  it('intențiile sunt pe DOMENIU: cele ale cărții 7 nu apar pe firmă (0) și invers; nici în spațiul registrului S0b', async () => {
    const storage = storageFals()
    const c7 = cadru({ domeniu: 7, storage, rpc: async () => ({ error: { message: 'retea' } }) })
    await c7.ctrl.incarca(); c7.ctrl.deschide('executie_salveaza')
    await c7.ctrl.trimite(P_EXEC)
    const c0 = cadru({ domeniu: 0, storage })
    await c0.ctrl.incarca()
    expect(c0.ctrl.stare().deLamurit).toEqual([])
    expect(c7.ctrl.stare().deLamurit.map(i => i.cheie)).toEqual(['k1'])
    expect([...storage._m.keys()].some(k => k.startsWith(PREFIX_INTENTIE))).toBe(false)
    expect(creeazaRegistruIntentii(storage).pentruCarte(7, 'cont-A')).toEqual([])
  })
  it('o intenție găsită în jurnal cu rezultat iese la recitire (înregistrată), cu anunț', async () => {
    const storage = storageFals()
    let jurnal = []
    const x = cadru({ storage, rpc: async () => ({ error: { message: 'retea' } }), citeste: async () => DATE(jurnal) })
    await x.ctrl.incarca(); x.ctrl.deschide('poanson_adauga')
    await x.ctrl.trimite(P_POANSON)
    expect(storage._m.has(PREFIX_SUDARE + 'k1')).toBe(true)
    jurnal = [{ cheie: 'k1', operatie: 'poanson_adauga', rezultat_id: 44 }]
    await x.ctrl.incarca()
    expect(storage._m.has(PREFIX_SUDARE + 'k1')).toBe(false)
    expect(x.ap.toast.some(([t, m]) => t === 'warn' && /#44/.test(m))).toBe(true)
  })
  it('„Renunță” păstrează urma (abandonată) până la 24 h de la ultima încercare', async () => {
    let t = Date.parse('2026-12-02T10:00:00Z')
    const storage = storageFals()
    const x = cadru({ storage, acum: () => t, rpc: async () => ({ error: { message: 'retea' } }) })
    await x.ctrl.incarca(); x.ctrl.deschide('poanson_adauga')
    await x.ctrl.trimite(P_POANSON)
    expect(await x.ctrl.renunta('k1')).toBe(true)
    expect(storage._m.has(PREFIX_SUDARE + 'k1')).toBe(true)
    expect((await x.ctrl.retrimite('k1')).efect).toBe('fara_intentie')
    t += ABANDON_EXPIRA_MS + 1000
    await x.ctrl.incarca()
    expect(storage._m.has(PREFIX_SUDARE + 'k1')).toBe(false)
  })
})

describe('L18: neactivat ≠ fără drept ≠ eroare', () => {
  it('PGRST202 = neactivat; 42501 = fără drept; recitirea eșuată păstrează datele cu avertisment', async () => {
    const a = cadru({ citeste: async () => { const e = new Error('x'); e.code = 'PGRST202'; throw e } })
    expect(await a.ctrl.incarca()).toBe('neactivat')
    expect(a.ctrl.stare().mesaj).toBe(MESAJ_NEACTIV)
    const b = cadru({ citeste: async () => { const e = new Error('x'); e.code = '42501'; throw e } })
    expect(await b.ctrl.incarca()).toBe('fara_drept')
    expect(b.ctrl.stare().mesaj).toBe(MESAJ_FARA_DREPT)
    let n = 0
    const c = cadru({ citeste: async () => { n++; if (n > 1) throw new Error('rețea'); return DATE() } })
    await c.ctrl.incarca()
    expect(await c.ctrl.incarca()).toBe('recitire_esuata')
    expect(c.ctrl.stare().date).not.toBe(null)
    expect(c.ctrl.stare().avertisment).toMatch(/pot fi vechi/)
  })
})

describe('review ecran r1: intenția scrisă dar nemarcată (a doua scriere în storage eșuează)', () => {
  // storage care acceptă PRIMA scriere (adăugarea intenției) și le refuză pe următoarele; ștergerea merge sau nu, după caz
  const storageFragil = (stergeMerge) => {
    const s = storageFals(); let scrieri = 0
    const set = s.setItem
    s.setItem = (k, v) => { if (++scrieri > 1) throw new Error('QuotaExceededError'); set(k, v) }
    if (!stergeMerge) s.removeItem = () => { throw new Error('storage blocat') }
    return s
  }
  it('ștergerea reușește: nimic trimis, formularul se deblochează FĂRĂ intenție; trimiterea următoare = cheie nouă cu datele NOI', async () => {
    const storage = storageFragil(true)
    const { ctrl, ap } = cadru({ storage })
    await ctrl.incarca()
    ctrl.deschide('poanson_adauga')
    expect((await ctrl.trimite({ ...P_POANSON, cod: 'OLD' })).efect).toBe('storage')
    expect(ap.rpc).toEqual([])
    expect(ctrl.stare().modal.faza).toBe('editare')
    expect(ctrl.stare().modal.intentie).toBe(null)
    expect(storage._m.has(PREFIX_SUDARE + 'k1')).toBe(false)
    storage.setItem = (k, v) => storage._m.set(k, String(v))
    expect((await ctrl.trimite({ ...P_POANSON, cod: 'NEW' })).efect).toBe('succes')
    expect(ap.rpc.map(([, a]) => [a.p_cheie, a.p_cod])).toEqual([['k2', 'NEW']])
  })
  it('ștergerea eșuează: formularul rămâne ÎNGHEȚAT (doar retrimitere identică), datele noi nu pot pleca sub cheia veche', async () => {
    const storage = storageFragil(false)
    const { ctrl, ap } = cadru({ storage })
    await ctrl.incarca()
    ctrl.deschide('poanson_adauga')
    expect((await ctrl.trimite({ ...P_POANSON, cod: 'OLD' })).efect).toBe('storage')
    expect(ap.rpc).toEqual([])
    expect(ctrl.stare().modal.faza).toBe('lamurire')
    expect(ctrl.stare().modal.intentie.payload.cod).toBe('OLD')
    storage.setItem = (k, v) => storage._m.set(k, String(v))
    expect((await ctrl.trimite({ ...P_POANSON, cod: 'NEW' })).efect).toBe('succes')
    expect(ap.rpc.map(([, a]) => [a.p_cheie, a.p_cod])).toEqual([['k1', 'OLD']])
  })
})
