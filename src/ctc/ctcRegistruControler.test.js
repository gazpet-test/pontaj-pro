// Testele controlerului filei „🔢 Registru” (CTC S0b): scenariile Jakarinos ecran r1, cu promisiuni controlabile (fără rețea, fără React).
// Așteptările sunt scrise de mână din contract (docs/ctc/S0_SCHELET_CARTE.md §3.5 + tabelul de decizie L05), nu calculate din codul testat.
import { describe, it, expect } from 'vitest'
import { creeazaControlerRegistru, ABANDON_EXPIRA_MS } from './ctcRegistruControler.js'
import { creeazaRegistruIntentii, PREFIX_INTENTIE } from './ctcRegistru.js'

function storageFals({ stricaStergerea = false } = {}) {
  const m = new Map()
  return {
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => { m.set(k, String(v)) },
    removeItem: (k) => { if (!stricaStergerea) m.delete(k) },
    get length() { return m.size },
    key: (i) => [...m.keys()][i] ?? null,
    _m: m,
  }
}
// promisiune controlabilă
function amanat() { let rez, resp; const p = new Promise((a, b) => { rez = a; resp = b }); return { p, rez, resp } }
const tick = () => new Promise(r => setTimeout(r, 0))
const DATE = (jurnal = []) => ({ optiuni: {}, poateScrie: true, documente: [], semnaturi: [], jurnal })
const PAYLOAD = { pozitie_cod: 'p2_pvla', unitate: null, roluri_extra: [], tipareste: true }

function cadru({ cont = 'cont-A', storage = storageFals(), citeste, rpc, chei = ['k1', 'k2', 'k3', 'k4'], acum } = {}) {
  const apeluri = { rpc: [], citeste: 0, chei: 0, toast: [] }
  const coada = [...chei]
  const ctrl = creeazaControlerRegistru({
    carteId: 7, cont, registru: creeazaRegistruIntentii(storage),
    rpc: rpc || (async (n, a) => { apeluri.rpc.push([n, a]); return { data: { id: 1, numar: 1 }, error: null, status: 200 } }),
    citeste: citeste || (async () => { apeluri.citeste++; return DATE() }),
    cheieNoua: () => { apeluri.chei++; return coada.shift() },
    peToast: (m, t) => apeluri.toast.push([t || 'ok', m]),
    ...(acum ? { acum } : {}),
  })
  return { ctrl, apeluri, storage }
}

describe('L05: o intenție = o cheie, pentru totdeauna', () => {
  it('rezultat necunoscut → formular înghețat; retrimiterea folosește ACEEAȘI cheie și aceleași argumente, fără cheie nouă', async () => {
    const r = []
    const raspunsuri = [{ error: { message: 'Failed to fetch' } }, { data: { id: 9, numar: 4 }, error: null, status: 200 }]
    const { ctrl, apeluri, storage } = cadru({ rpc: async (n, a) => { r.push(a); return raspunsuri.shift() } })
    await ctrl.incarca()
    ctrl.deschideEmitere()
    expect((await ctrl.trimite(PAYLOAD)).efect).toBe('necunoscut')
    expect(ctrl.stare().modal.faza).toBe('lamurire')
    expect(storage._m.has(PREFIX_INTENTIE + 'k1')).toBe(true)
    expect(ctrl.stare().deLamurit.map(i => i.cheie)).toEqual(['k1'])
    // chiar dacă formularul ar trimite alt payload, în „lămurire” se retrimite intenția înghețată
    expect((await ctrl.trimite({ ...PAYLOAD, pozitie_cod: 'altceva' })).efect).toBe('succes')
    expect(apeluri.chei).toBe(1)
    expect(r[0]).toEqual(r[1])
    expect(r[1].p_cheie).toBe('k1')
    expect(r[1].p_pozitie_cod).toBe('p2_pvla')
    expect(ctrl.stare().modal).toBe(null)
    expect(storage._m.has(PREFIX_INTENTIE + 'k1')).toBe(false)
  })
  it('succes: formularul se închide ÎNAINTEA recitirii; a doua apăsare în zbor = „ocupat”, fără al doilea apel', async () => {
    const rpcA = amanat(), cit = amanat()
    let nrRpc = 0, nrCit = 0
    const { ctrl } = cadru({ rpc: () => { nrRpc++; return rpcA.p }, citeste: () => { nrCit++; return nrCit === 1 ? Promise.resolve(DATE()) : cit.p } })
    await ctrl.incarca()
    ctrl.deschideEmitere()
    const p1 = ctrl.trimite(PAYLOAD)
    expect(ctrl.stare().ocupat).toBe(true)
    expect(ctrl.stare().modal.faza).toBe('trimitere')
    expect((await ctrl.trimite(PAYLOAD)).efect).toBe('ocupat')
    expect((await ctrl.retrimite('k1')).efect).toBe('ocupat')
    rpcA.rez({ data: { id: 3, numar: 5 }, error: null, status: 200 })
    await tick(); await tick()
    // recitirea încă rulează, formularul e deja consumat
    expect(ctrl.stare().modal).toBe(null)
    expect(ctrl.stare().ocupat).toBe(false)
    cit.rez(DATE()); await p1
    expect(nrRpc).toBe(1)
  })
  it('refuz dovedit la prima trimitere (23514) → intrarea iese, formularul se deblochează, corectura primește cheie NOUĂ', async () => {
    const rasp = [{ error: { code: '23514', message: 'ctc: politica necunoscută' }, status: 400 }, { data: { id: 2, numar: 1 }, error: null, status: 200 }]
    const r = []
    const { ctrl, apeluri, storage } = cadru({ rpc: async (n, a) => { r.push(a); return rasp.shift() } })
    await ctrl.incarca(); ctrl.deschideEmitere()
    expect((await ctrl.trimite(PAYLOAD)).efect).toBe('refuz')
    expect(ctrl.stare().modal.faza).toBe('editare')
    expect(storage._m.size).toBe(0)
    expect((await ctrl.trimite({ ...PAYLOAD, tipareste: false })).efect).toBe('succes')
    expect(r.map(a => a.p_cheie)).toEqual(['k1', 'k2'])
    expect(apeluri.chei).toBe(2)
  })
  it('retrimiterea: 42501 / CT409 / 401 / 429 NU șterg intenția; 23514 o șterge (aceleași argumente ar fi fost refuzate și prima dată)', async () => {
    for (const [err, ramane] of [[{ code: '42501', message: 'x' }, true], [{ code: 'CT409', message: 'x' }, true], [{ code: 'PGRST301', message: 'jwt' }, true],
      [{ code: '', message: 'rate' }, true], [{ code: '23514', message: 'x' }, false]]) {
      const status = err.code === 'PGRST301' ? 401 : err.message === 'rate' ? 429 : err.code === '42501' ? 403 : 400
      const rasp = [{ error: { message: 'timeout' }, status: 504 }, { error: err, status }]
      const { ctrl, storage } = cadru({ rpc: async () => rasp.shift() })
      await ctrl.incarca(); ctrl.deschideEmitere()
      await ctrl.trimite(PAYLOAD)
      await ctrl.retrimite('k1')
      expect([err.code || err.message, storage._m.has(PREFIX_INTENTIE + 'k1')]).toEqual([err.code || err.message, ramane])
    }
  })
  it('CT409 la PRIMA trimitere: intenția rămâne „conflict”, formularul înghețat', async () => {
    const { ctrl, storage, apeluri } = cadru({ rpc: async () => ({ error: { code: 'CT409', message: 'cheia...' }, status: 400 }) })
    await ctrl.incarca(); ctrl.deschideEmitere()
    expect((await ctrl.trimite(PAYLOAD)).efect).toBe('conflict')
    expect(ctrl.stare().modal.faza).toBe('lamurire')
    expect(storage._m.has(PREFIX_INTENTIE + 'k1')).toBe(true)
    expect(apeluri.toast.at(-1)[0]).toBe('warn')
  })
})

describe('L05: urma locală', () => {
  it('intențiile sunt pe cont: contul B nu vede (și nu retrimite / nu șterge) intenția lui A din același browser', async () => {
    const storage = storageFals()
    const a = cadru({ storage, rpc: async () => ({ error: { message: 'retea' } }) })
    await a.ctrl.incarca(); a.ctrl.deschideEmitere(); await a.ctrl.trimite(PAYLOAD)
    const b = cadru({ storage, cont: 'cont-B' })
    await b.ctrl.incarca()
    expect(b.ctrl.stare().deLamurit).toEqual([])
    expect((await b.ctrl.retrimite('k1')).efect).toBe('fara_intentie')
    expect(storage._m.has(PREFIX_INTENTIE + 'k1')).toBe(true)
  })
  it('„Renunță” NU șterge urma: abandonată, fără retrimitere; iese când apare în jurnal sau după 24 h fără să apară', async () => {
    let t = Date.parse('2026-12-02T10:00:00Z')
    const jurnale = []
    const storage = storageFals()
    const { ctrl } = cadru({ storage, acum: () => t, rpc: async () => ({ error: { message: 'retea' } }), citeste: async () => DATE(jurnale.shift() || []) })
    await ctrl.incarca(); ctrl.deschideEmitere(); await ctrl.trimite(PAYLOAD)
    expect(ctrl.renunta('k1')).toBe(true)
    expect(ctrl.stare().modal).toBe(null)
    expect(JSON.parse(storage._m.get(PREFIX_INTENTIE + 'k1')).abandonata).toBe(true)
    expect((await ctrl.retrimite('k1')).efect).toBe('fara_intentie')
    t += ABANDON_EXPIRA_MS - 1000; await ctrl.incarca()
    expect(storage._m.has(PREFIX_INTENTIE + 'k1')).toBe(true)
    t += 2000; await ctrl.incarca()
    expect(storage._m.has(PREFIX_INTENTIE + 'k1')).toBe(false)
  })
  it('reconcilierea: cheia găsită în jurnal cu rezultat iese, iar formularul ei înghețat se închide', async () => {
    const jurnale = [[], [], [{ cheie: 'k1', operatie: 'emite', rezultat_id: 77 }]]
    const { ctrl, storage } = cadru({ rpc: async () => ({ error: { message: 'retea' } }), citeste: async () => DATE(jurnale.shift() || []) })
    await ctrl.incarca(); ctrl.deschideEmitere(); await ctrl.trimite(PAYLOAD)
    expect(ctrl.stare().modal.faza).toBe('lamurire')
    await ctrl.incarca()
    expect(ctrl.stare().modal).toBe(null)
    expect(storage._m.has(PREFIX_INTENTIE + 'k1')).toBe(false)
    expect(ctrl.stare().deLamurit).toEqual([])
  })
  it('storage care nu șterge după un succes: procesarea continuă (nu rămâne ocupat), intrarea rămâne pentru reconciliere', async () => {
    const storage = storageFals({ stricaStergerea: true })
    const { ctrl, apeluri } = cadru({ storage })
    await ctrl.incarca(); ctrl.deschideEmitere()
    expect((await ctrl.trimite(PAYLOAD)).efect).toBe('succes')
    expect(ctrl.stare().ocupat).toBe(false)
    expect(ctrl.stare().modal).toBe(null)
    expect(storage._m.has(PREFIX_INTENTIE + 'k1')).toBe(true)
    expect(apeluri.toast.some(([t, m]) => t === 'warn' && /nu s-a putut șterge/.test(m))).toBe(true)
  })
  it('fără cont / fără storage scriibil: nu se trimite nimic', async () => {
    const { ctrl, apeluri } = cadru({ cont: null })
    await ctrl.incarca(); ctrl.deschideEmitere()
    expect((await ctrl.trimite(PAYLOAD)).efect).toBe('fara_cont')
    const st = storageFals(); st.setItem = () => { throw new Error('QuotaExceeded') }
    const b = cadru({ storage: st })
    await b.ctrl.incarca(); b.ctrl.deschideEmitere()
    expect((await b.ctrl.trimite(PAYLOAD)).efect).toBe('storage')
    expect(apeluri.rpc.length + b.apeluri.rpc.length).toBe(0)
  })
})

describe('Jakarinos ecran r2: urma durabilă e sursa de adevăr', () => {
  it('P1: intrarea ștearsă între timp (alt tab a lămurit-o) → retrimiterea din listă și din formularul înghețat NU mai pleacă', async () => {
    const storage = storageFals()
    const r = []
    const { ctrl } = cadru({ storage, rpc: async (n, a) => { r.push(a); return { error: { message: 'retea' } } } })
    await ctrl.incarca(); ctrl.deschideEmitere(); await ctrl.trimite(PAYLOAD)
    expect(ctrl.stare().deLamurit.map(i => i.cheie)).toEqual(['k1'])
    storage._m.delete(PREFIX_INTENTIE + 'k1')                 // alt tab: rezultat dovedit, urma scoasă
    expect((await ctrl.retrimite('k1')).efect).toBe('fara_intentie')
    expect((await ctrl.trimite(PAYLOAD)).efect).toBe('fara_intentie')
    expect(ctrl.stare().modal).toBe(null)
    expect(r.length).toBe(1)
  })
  it('P1: intrarea abandonată / terminală în alt tab → nu se retrimite', async () => {
    for (const camp of ['abandonata', 'terminala']) {
      const storage = storageFals()
      const r = []
      const { ctrl } = cadru({ storage, rpc: async (n, a) => { r.push(a); return { error: { message: 'retea' } } } })
      await ctrl.incarca(); ctrl.deschideEmitere(); await ctrl.trimite(PAYLOAD)
      const k = PREFIX_INTENTIE + 'k1'
      storage._m.set(k, JSON.stringify({ ...JSON.parse(storage._m.get(k)), [camp]: true }))
      expect([camp, (await ctrl.retrimite('k1')).efect]).toEqual([camp, 'fara_intentie'])
      expect([camp, r.length]).toEqual([camp, 1])
    }
  })
  it('P1: rezultatul dovedit al unei retrimiteri scoate cheia din listă ÎNAINTEA recitirii (fără fereastră de a doua retrimitere)', async () => {
    const cit = amanat()
    let nrCit = 0
    const rasp = [{ error: { message: 'retea' } }, { data: { id: 4, numar: 2 }, error: null, status: 200 }]
    const r = []
    const { ctrl, storage } = cadru({ rpc: async (n, a) => { r.push(a); return rasp.shift() }, citeste: () => (++nrCit <= 2 ? Promise.resolve(DATE()) : cit.p) })
    await ctrl.incarca(); ctrl.deschideEmitere(); await ctrl.trimite(PAYLOAD)
    const p = ctrl.retrimite('k1')
    await tick(); await tick()
    // recitirea e încă în zbor: cheia nu mai e în listă și nici în storage; o nouă retrimitere nu pleacă
    expect(ctrl.stare().deLamurit).toEqual([])
    expect(storage._m.has(PREFIX_INTENTIE + 'k1')).toBe(false)
    expect((await ctrl.retrimite('k1')).efect).toBe('fara_intentie')
    cit.rez(DATE()); await p
    expect(r.length).toBe(2)
  })
  it('P1: o citire pornită înainte de „Renunță” nu readuce intenția ca retrimisibilă', async () => {
    const cit = amanat()
    let nrCit = 0
    const { ctrl, storage } = cadru({ rpc: async () => ({ error: { message: 'retea' } }), citeste: () => (++nrCit <= 2 ? Promise.resolve(DATE()) : cit.p) })
    await ctrl.incarca(); ctrl.deschideEmitere(); await ctrl.trimite(PAYLOAD)
    const p = ctrl.incarca()                                  // citire lentă, pornită cu intenția încă activă
    expect(ctrl.renunta('k1')).toBe(true)
    cit.rez(DATE()); expect(await p).toBe('depasit')
    expect(ctrl.stare().deLamurit.map(i => [i.cheie, !!i.abandonata])).toEqual([['k1', true]])
    expect(JSON.parse(storage._m.get(PREFIX_INTENTIE + 'k1')).abandonata).toBe(true)
  })
  it('P1: expirarea curge de la ULTIMA încercare, nu de la prima trimitere', async () => {
    const H = 3600 * 1000
    let t = Date.parse('2026-12-02T00:00:00Z')
    const { ctrl, storage } = cadru({ acum: () => t, rpc: async () => ({ error: { message: 'retea' } }) })
    await ctrl.incarca(); ctrl.deschideEmitere(); await ctrl.trimite(PAYLOAD)     // prima trimitere la 0 h
    t += 23 * H; await ctrl.retrimite('k1')                                        // retrimitere la 23 h (poate ajunge pe server mai târziu)
    expect(JSON.parse(storage._m.get(PREFIX_INTENTIE + 'k1')).ultima_incercare).toBe('2026-12-02T23:00:00.000Z')
    expect(ctrl.renunta('k1')).toBe(true)
    t += 2 * H; await ctrl.incarca()                                               // 25 h de la prima trimitere: urma rămâne
    expect(storage._m.has(PREFIX_INTENTIE + 'k1')).toBe(true)
    t += 22 * H + 1000; await ctrl.incarca()                                       // > 24 h de la ultima încercare / abandon
    expect(storage._m.has(PREFIX_INTENTIE + 'k1')).toBe(false)
  })
  it('P1: sesiunea s-a schimbat pe alt cont → nimic trimis, intenția lui A rămâne a lui A', async () => {
    let contSesiune = 'cont-A'
    const storage = storageFals()
    const r = []
    const ctrl = creeazaControlerRegistru({ carteId: 7, cont: 'cont-A', registru: creeazaRegistruIntentii(storage), contCurent: async () => contSesiune,
      rpc: async (n, a) => { r.push(a); return { error: { message: 'retea' } } }, citeste: async () => DATE(), cheieNoua: () => 'k1' })
    await ctrl.incarca(); ctrl.deschideEmitere(); await ctrl.trimite(PAYLOAD)
    contSesiune = 'cont-B'
    expect((await ctrl.retrimite('k1')).efect).toBe('alt_cont')
    expect((await ctrl.trimite(PAYLOAD)).efect).toBe('alt_cont')
    expect(r.length).toBe(1)
    expect(ctrl.stare().ocupat).toBe(false)
    expect(ctrl.stare().modal.faza).toBe('lamurire')
    expect(JSON.parse(storage._m.get(PREFIX_INTENTIE + 'k1')).cont).toBe('cont-A')
    // prima trimitere a unui formular nou sub alt cont: nici ea nu pleacă
    const c2 = creeazaControlerRegistru({ carteId: 7, cont: 'cont-A', registru: creeazaRegistruIntentii(storageFals()), contCurent: async () => 'cont-B',
      rpc: async (n, a) => { r.push(a); return { data: {}, error: null } }, citeste: async () => DATE(), cheieNoua: () => 'k9' })
    await c2.incarca(); c2.deschideEmitere()
    expect((await c2.trimite(PAYLOAD)).efect).toBe('alt_cont')
    expect(r.length).toBe(1)
  })
  it('P1: abandon în alt tab ÎNTRE verificarea intrării și apel → nimic trimis', async () => {
    const storage = storageFals()
    const r = []
    let abandoneaza = false
    const k = PREFIX_INTENTIE + 'k1'
    const ctrl = creeazaControlerRegistru({ carteId: 7, cont: 'cont-A', registru: creeazaRegistruIntentii(storage),
      contCurent: async () => { if (abandoneaza) storage._m.set(k, JSON.stringify({ ...JSON.parse(storage._m.get(k)), abandonata: true })); return 'cont-A' },
      rpc: async (n, a) => { r.push(a); return { error: { message: 'retea' } } }, citeste: async () => DATE(), cheieNoua: () => 'k1' })
    await ctrl.incarca(); ctrl.deschideEmitere(); await ctrl.trimite(PAYLOAD)
    const inainte = JSON.parse(storage._m.get(k)).ultima_incercare
    abandoneaza = true
    expect((await ctrl.retrimite('k1')).efect).toBe('fara_intentie')
    expect(r.length).toBe(1)
    expect(JSON.parse(storage._m.get(k)).ultima_incercare).toBe(inainte)
    expect(ctrl.stare().ocupat).toBe(false)
  })
  it('P2: „Renunță” verifică proprietarul (alt cont din același browser nu poate abandona intenția lui A)', async () => {
    const storage = storageFals()
    const a = cadru({ storage, rpc: async () => ({ error: { message: 'retea' } }) })
    await a.ctrl.incarca(); a.ctrl.deschideEmitere(); await a.ctrl.trimite(PAYLOAD)
    const b = cadru({ storage, cont: 'cont-B' })
    await b.ctrl.incarca()
    expect(b.ctrl.renunta('k1')).toBe(false)
    expect(JSON.parse(storage._m.get(PREFIX_INTENTIE + 'k1')).abandonata).toBe(undefined)
  })
  it('P2: avertismentul despre ștergerea eșuată e în ACELAȘI mesaj cu succesul (nu e suprascris); intrarea devine terminală', async () => {
    const storage = storageFals({ stricaStergerea: true })
    const { ctrl, apeluri } = cadru({ storage })
    await ctrl.incarca(); ctrl.deschideEmitere()
    expect((await ctrl.trimite(PAYLOAD)).efect).toBe('succes')
    expect(apeluri.toast.length).toBe(1)
    expect(apeluri.toast[0][0]).toBe('warn')
    expect(apeluri.toast[0][1]).toMatch(/Document emis/)
    expect(apeluri.toast[0][1]).toMatch(/nu s-a putut șterge/)
    expect(JSON.parse(storage._m.get(PREFIX_INTENTIE + 'k1')).terminala).toBe(true)
    expect((await ctrl.retrimite('k1')).efect).toBe('fara_intentie')
    expect(apeluri.rpc.length).toBe(1)
  })
  it('storage care nu poate scrie momentul încercării → retrimiterea nu pleacă', async () => {
    const storage = storageFals()
    const r = []
    const { ctrl } = cadru({ storage, rpc: async (n, a) => { r.push(a); return { error: { message: 'retea' } } } })
    await ctrl.incarca(); ctrl.deschideEmitere(); await ctrl.trimite(PAYLOAD)
    const set = storage.setItem; storage.setItem = () => { throw new Error('QuotaExceeded') }
    expect((await ctrl.retrimite('k1')).efect).toBe('storage')
    storage.setItem = set
    expect(r.length).toBe(1)
    expect(ctrl.stare().ocupat).toBe(false)
  })
})

describe('L24: sesiunea formularului și demontarea', () => {
  it('un succes vechi nu închide un formular deschis după el', async () => {
    const rpcA = amanat()
    const { ctrl } = cadru({ rpc: () => rpcA.p })
    await ctrl.incarca(); ctrl.deschideEmitere()
    const p = ctrl.trimite(PAYLOAD)
    ctrl.inchideModal()
    ctrl.deschideAnulare({ id: 5, tip_document: 'pvla' })
    const ses = ctrl.stare().modal.sesiune
    rpcA.rez({ data: { id: 1, numar: 1 }, error: null, status: 200 }); await p
    expect(ctrl.stare().modal?.tip).toBe('anuleaza')
    expect(ctrl.stare().modal.sesiune).toBe(ses)
    expect(ctrl.stare().modal.faza).toBe('editare')
  })
  it('demontarea în timpul apelului: nimic nu mai atinge starea (dar registrul local e actualizat)', async () => {
    const rpcA = amanat()
    const schimbari = []
    const storage = storageFals()
    const ctrl = creeazaControlerRegistru({ carteId: 7, cont: 'A', registru: creeazaRegistruIntentii(storage), rpc: () => rpcA.p, citeste: async () => DATE(),
      cheieNoua: () => 'k1', peSchimbare: (s) => schimbari.push(s) })
    await ctrl.incarca(); ctrl.deschideEmitere()
    const p = ctrl.trimite(PAYLOAD)
    const n = schimbari.length
    ctrl.demonteaza()
    rpcA.rez({ data: { id: 1 }, error: null, status: 200 })
    expect((await p).efect).toBe('ignorat')
    expect(schimbari.length).toBe(n)
    expect(storage._m.has(PREFIX_INTENTIE + 'k1')).toBe(false)
  })
})

describe('L18: stările încărcării', () => {
  it('neactivat / fără drept / eroare / recitire eșuată cu datele vechi păstrate', async () => {
    for (const [cod, tip] of [['42P01', 'neactivat'], ['PGRST202', 'neactivat'], ['42501', 'fara_drept'], ['XX000', 'eroare']]) {
      const { ctrl } = cadru({ citeste: async () => { const e = new Error('x'); e.code = cod; throw e } })
      expect(await ctrl.incarca()).toBe(tip)
      expect(ctrl.stare().stare).toBe(tip)
    }
    let pas = 0
    const { ctrl } = cadru({ citeste: async () => { if (pas++ === 0) return DATE(); throw new Error('rețea') } })
    await ctrl.incarca()
    expect(await ctrl.incarca()).toBe('recitire_esuata')
    expect(ctrl.stare().stare).toBe('gata')
    expect(ctrl.stare().date).not.toBe(null)
    expect(ctrl.stare().avertisment).toMatch(/Recitirea registrului a eșuat/)
  })
})
