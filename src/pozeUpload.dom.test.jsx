// Ecranele REALE cu pozele prin funcția edge poze-upload (20270307c, NEAPLICATĂ / NEPUBLICATĂ), în jsdom, cu clienți falși (fără rețea):
//   * ecranul Probe în modul portal (pozePrinEdge, contul teren): poza urcă DOAR prin funcția edge (cere -> URL semnat -> confirma), calea
//     legată = calea finală dată de server; nicio atingere directă a bucket-ului probe-citiri; contul ERP (fără pozePrinEdge) rămâne pe calea de azi;
//   * observația din portal: poza opțională urcată ÎNAINTEA trimiterii, id-ul ei trimis ca p_poza; rezultatul necunoscut se reia cu ACEEAȘI
//     cheie, un refuz care închide încercarea cere o cheie NOUĂ; observația fără poză = p_poza NULL (neschimbat);
//   * butonul Probe din portal: doar cu cuProbe și doar dacă serverul răspunde probe_teren_acces(true) = true.
// Comprimarea (canvas, pe care jsdom nu-l are) e înlocuită cu un JPEG fix; restul ajutorului (src/lib/pozeIncarcare.js) e cel real.
import React from 'react'
import { afterEach, it, expect, vi } from 'vitest'
import { domObligatoriu, monteaza, curataTot } from './restDecontat/restDecontat.testutil.jsx'

vi.mock('./lib/supabase.js', () => ({ supabase: {
  rpc: () => { throw new Error('clientul global nu trebuie folosit') }, from: () => { throw new Error('from interzis') },
  storage: { from: () => { throw new Error('storage global interzis') } },
} }))
vi.mock('./lib/pozeIncarcare.js', async orig => ({ ...(await orig()), comprima: async () => new Blob([new Uint8Array(64)], { type: 'image/jpeg' }) }))
import ProbeTerenMobil from './ProbeTerenMobil.jsx'
import PortalObservatii from './portal/PortalObservatii.jsx'
import PortalAngajat from './portal/PortalAngajat.jsx'

const P = '0f4c2a8e-1b2c-4d3e-8f90-123456789abc'
const ok = data => ({ data, error: null, status: 200 })
const http = (status, corp) => ({ data: null, error: { name: 'FunctionsHttpError', context: new Response(JSON.stringify(corp), { status }) } })
const RETEA = { data: null, error: { name: 'FunctionsFetchError', context: new TypeError('Failed to fetch') } }
const mem = () => { const m = new Map(); return { getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k) } }
const lacate = () => { let coada = Promise.resolve(); return { request: (_n, _o, fn) => { const p = coada.then(() => fn()); coada = p.catch(() => {}); return p } } }

// clientul fals: RPC-uri pe nume, funcția edge (coadă de răspunsuri sau funcție pe corp), Storage înregistrat
function clientFals({ rpc = {}, edge = () => RETEA, upload = () => ok({ path: 'x' }) } = {}) {
  const st = { rpc: [], edge: [], storage: [] }
  const client = {
    rpc: async (f, a) => { st.rpc.push([f, a]); const r = rpc[f]; return typeof r === 'function' ? r(a) : (r ?? { data: null, error: { code: 'PGRST202', message: 'rpc neasteptat ' + f } }) },
    from: t => { throw new Error('citire directa din ' + t) },
    functions: { invoke: async (n, o) => { st.edge.push([n, o.body]); return edge(o.body, st) } },
    storage: { from: b => ({
      uploadToSignedUrl: async (cale, tok, blob, opt) => { st.storage.push(['uploadToSignedUrl', b, cale, tok, blob.size, opt]); return upload() },
      upload: async (cale, blob, opt) => { st.storage.push(['upload', b, cale, blob.size, opt]); return { error: null } },
      download: async cale => { st.storage.push(['download', b, cale]); return { error: null } },
    }) },
  }
  return { client, st }
}
// funcția edge falsă pentru o țintă: cere -> emis (calea de așteptare), confirma -> calea finală
const edgeOk = (asteptare, finala) => b => (b.actiune === 'cere'
  ? ok({ ok: true, stare: 'emis', poza_id: P, bucket: 'poze-incarcare', cale: asteptare, token: 'tok', expira_la: 'x' })
  : ok({ ok: true, stare: 'confirmat', poza_id: P, cale: finala }))

afterEach(() => { curataTot(); delete globalThis.sessionStorage })

// ── ecranul Probe: până la formularul citirii (proba hidraulică in executie, faza presurizare) ──
const STARE = { calcul: { id: 94, tip_fluid: 'apa', status: 'in_executie', faza_curenta: 'presurizare', ora_start: new Date(Date.now() - 3 * 3600000).toISOString(),
  beneficiar_tip: 'gazpet', tert_client: null }, utilaje: [], citiri: [], raport: { calc_id: 94, status: 'in_executie', durata_reala_h: null, faze: [], citiri_hidraulice: [] } }
const RPC_PROBE = Object.fromEntries(Object.entries({ probe_teren_acces: true, fn_probe_teren_proiecte: [{ id: 50, nume: 'LUCRARE A', cod_intern: 'LA' }], fn_probe_teren_active: [],
  fn_probe_teren_tronsoane: [], fn_probe_teren_calcule: [{ id: 94, proiect_id: 50, tronson_id: null, tip_fluid: 'apa', status: 'in_executie', beneficiar_tip: 'gazpet',
    tert_client: null, faza_curenta: 'presurizare', ora_start: STARE.calcul.ora_start }], fn_probe_teren_stare: STARE,
  fn_probe_citire: { ok: true, ora_server: new Date().toISOString() } }).map(([k, v]) => [k, ok(v)]))
async function panaLaPoza(props) {
  const m = new Map()
  globalThis.sessionStorage = { getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k) }
  const u = await monteaza(<ProbeTerenMobil profile={{ id: 'u1' }} onBack={() => {}} {...props} />)
  await u.scrie(u.d.querySelector('select'), '50')
  await u.apasa(u.buton('Continua'))
  await u.apasa(u.buton('Continua #94'))
  await u.pana(() => u.text().includes('Citirea 2/3'))
  await u.apasa(u.buton('Citirea 2/3'))
  await u.pana(() => !!u.camp('Poza dovada'))
  return u
}

domObligatoriu('pozele prin funcția edge (20270307c)', () => {
  it('Probe, contul teren din portal: poza urcă prin funcția edge; calea legată = calea FINALĂ a serverului; probe-citiri neatins', async () => {
    const f = clientFals({ rpc: RPC_PROBE, edge: edgeOk(`probe/94/${P}.jpg`, `teren/94/${P}.jpg`) })
    const u = await panaLaPoza({ clientSupabase: f.client, pozePrinEdge: true })
    await u.alegeFisier(u.camp('Poza dovada'), new File([new Uint8Array(10)], 'p.jpg', { type: 'image/jpeg' }))
    await u.pana(() => u.text().includes('Poza incarcata'))
    expect(f.st.edge.map(x => x[1].actiune)).toEqual(['cere', 'confirma'])
    expect(f.st.edge[0][1]).toMatchObject({ actiune: 'cere', tip: 'probe', calc_id: 94, marime: 64 })
    expect(f.st.edge[1][1].cheie).toBe(f.st.edge[0][1].cheie)
    expect(f.st.storage).toEqual([['uploadToSignedUrl', 'poze-incarcare', `probe/94/${P}.jpg`, 'tok', 64, { contentType: 'image/jpeg', upsert: false }]])
    // trimiterea citirii leagă calea FINALĂ (RPC-ul existent)
    await u.scrie(u.d.querySelector('input[type="number"]'), '2.5')
    await u.apasa(u.buton('Continua'))
    await u.apasa(u.buton('Confirm si trimit'))
    await u.pana(() => f.st.rpc.some(r => r[0] === 'fn_probe_citire'))
    expect(f.st.rpc.find(r => r[0] === 'fn_probe_citire')[1].p_poza_manometru).toBe(`teren/94/${P}.jpg`)
  })
  it('Probe, teren: rezultat necunoscut -> Reincearca cu ACEEASI cheie; refuz „expirata” -> cheie NOUA', async () => {
    let n = 0
    const f = clientFals({ rpc: RPC_PROBE, edge: b => {
      n++
      if (n === 1) return RETEA                                                              // cere: rețea
      if (b.actiune === 'cere') return ok({ ok: true, stare: 'emis', poza_id: P, bucket: 'poze-incarcare', cale: `probe/94/${P}.jpg`, token: 'tok', expira_la: 'x' })
      if (n === 3) return http(409, { ok: false, eroare: 'POZE_EXPIRATA' })                  // confirma: termen trecut
      return ok({ ok: true, stare: 'confirmat', poza_id: P, cale: `teren/94/${P}.jpg` })
    } })
    const u = await panaLaPoza({ clientSupabase: f.client, pozePrinEdge: true })
    await u.alegeFisier(u.camp('Poza dovada'), new File([new Uint8Array(10)], 'p.jpg', { type: 'image/jpeg' }))
    await u.pana(() => u.text().includes('Nu știm dacă poza a ajuns'))
    await u.apasa(u.buton('Reincearca upload'))
    await u.pana(() => u.text().includes('Timpul pentru această poză a trecut'))
    await u.apasa(u.buton('Reincearca upload'))
    await u.pana(() => u.text().includes('Poza incarcata'))
    const chei = f.st.edge.map(x => x[1].cheie)
    expect(chei[1]).toBe(chei[0])          // reluarea după necunoscut: aceeași cheie
    expect(chei[2]).toBe(chei[0])          // confirma pe aceeași încercare
    expect(chei[3]).not.toBe(chei[0])      // după „expirată”: cheie nouă
  })
  it('Probe, contul ERP (fără pozePrinEdge): calea de azi (urcare directă în probe-citiri), funcția edge NEATINSĂ', async () => {
    const f = clientFals({ rpc: RPC_PROBE })
    const u = await panaLaPoza({ clientSupabase: f.client })
    await u.alegeFisier(u.camp('Poza dovada'), new File([new Uint8Array(10)], 'p.jpg', { type: 'image/jpeg' }))
    await u.pana(() => u.text().includes('Poza incarcata'))
    expect(f.st.edge).toEqual([])
    expect(f.st.storage.length).toBe(1)
    expect(f.st.storage[0][0]).toBe('upload')
    expect(f.st.storage[0][1]).toBe('probe-citiri')
    expect(f.st.storage[0][2]).toMatch(/^teren\/94\/[0-9a-f-]{36}\.jpg$/)
  })

  it('Observația: poza urcată înainte, id-ul ei trimis ca p_poza; fără poză = NULL', async () => {
    const storage = mem(), locks = lacate()
    let id = 0
    const f = clientFals({ rpc: { fn_portal_observatie_lista: ok([]), fn_portal_observatie_depune: () => ok({ id: ++id, stare: 'trimisa', deja: false }) },
      edge: edgeOk(`observatii/520/${P}.jpg`, `observatii/520/${P}.jpg`) })
    const u = await monteaza(<PortalObservatii client={f.client} uid="u-t" storage={storage} locks={locks} onBack={() => {}} />)
    await u.scrie(u.d.querySelector('select'), 'alta'); await u.scrie(u.d.querySelector('textarea'), 'cu poza')
    await u.alegeFisier(u.camp('Poza observației'), new File([new Uint8Array(10)], 'o.jpg', { type: 'image/jpeg' }))
    await u.pana(() => u.text().includes('Poză atașată'))
    expect(f.st.edge[0][1]).toEqual({ actiune: 'cere', tip: 'observatie', cheie: f.st.edge[0][1].cheie, marime: 64 })
    await u.apasa(u.buton('Trimite la HR'))
    await u.pana(() => u.text().includes('Observația a fost trimisă la HR.'))
    const dep = f.st.rpc.filter(r => r[0] === 'fn_portal_observatie_depune')
    expect(dep.length).toBe(1)
    expect(dep[0][1]).toMatchObject({ p_tip: 'alta', p_text: 'cu poza', p_poza: P })
    // a doua observație, fără poză (formularul golit): p_poza = NULL
    expect(u.text()).not.toContain('Poză atașată')
    await u.scrie(u.d.querySelector('select'), 'alta'); await u.scrie(u.d.querySelector('textarea'), 'fara poza')
    await u.apasa(u.buton('Trimite la HR'))
    await u.pana(() => f.st.rpc.filter(r => r[0] === 'fn_portal_observatie_depune').length === 2)
    expect(f.st.rpc.filter(r => r[0] === 'fn_portal_observatie_depune')[1][1].p_poza).toBe(null)
  })
  it('Observația: rezultatul necunoscut la retrimitere păstrează ACEEAȘI poză (conținutul intenției), nu mai urcă nimic', async () => {
    const storage = mem(), locks = lacate()
    let pas = 0
    const f = clientFals({ rpc: { fn_portal_observatie_lista: ok([]),
      fn_portal_observatie_depune: () => (++pas === 1 ? { data: null, error: { message: 'TypeError: Failed to fetch', code: '' }, status: 0 } : ok({ id: 9, stare: 'trimisa', deja: true })) },
      edge: edgeOk(`observatii/520/${P}.jpg`, `observatii/520/${P}.jpg`) })
    const u = await monteaza(<PortalObservatii client={f.client} uid="u-t" storage={storage} locks={locks} onBack={() => {}} />)
    await u.scrie(u.d.querySelector('select'), 'alta'); await u.scrie(u.d.querySelector('textarea'), 'x')
    await u.alegeFisier(u.camp('Poza observației'), new File([new Uint8Array(10)], 'o.jpg', { type: 'image/jpeg' }))
    await u.pana(() => u.text().includes('Poză atașată'))
    await u.apasa(u.buton('Trimite la HR'))
    await u.pana(() => u.text().includes('Nu știm dacă observația a ajuns'))
    expect(u.camp('Poza observației')).toBe(null)            // poza nu se mai poate schimba cât observația e pornită
    await u.apasa(u.buton('Retrimite aceeași observație'))
    await u.pana(() => u.text().includes('ajunsese deja'))
    const dep = f.st.rpc.filter(r => r[0] === 'fn_portal_observatie_depune')
    expect(dep.map(d => d[1].p_poza)).toEqual([P, P])
    expect(dep[1][1].p_cheie).toBe(dep[0][1].p_cheie)
    expect(f.st.edge.length).toBe(2)                           // doar cere + confirma ale primei urcări
  })
  it('Observația: refuzul funcției edge (fără drept) = mesaj, nicio trimitere cu poză; funcția oprită = mesaj distinct', async () => {
    const storage = mem(), locks = lacate()
    const f = clientFals({ rpc: { fn_portal_observatie_lista: ok([]) }, edge: () => http(503, { ok: false, eroare: 'POZE_INACTIV' }) })
    const u = await monteaza(<PortalObservatii client={f.client} uid="u-t" storage={storage} locks={locks} onBack={() => {}} />)
    await u.alegeFisier(u.camp('Poza observației'), new File([new Uint8Array(10)], 'o.jpg', { type: 'image/jpeg' }))
    await u.pana(() => u.text().includes('Încărcarea pozelor nu e încă pornită'))
    expect(u.text()).not.toContain('Poză atașată')
    expect(f.st.storage).toEqual([])
  })

  it('Portalul: butonul Probe doar cu cuProbe ȘI dreptul confirmat de server', async () => {
    const cu = clientFals({ rpc: { probe_teren_acces: ok(true) } })
    let u = await monteaza(<PortalAngajat client={cu.client} uid="u-t" cuProbe />)
    await u.pana(() => u.text().includes('Probe presiune'))
    expect(cu.st.rpc).toEqual([['probe_teren_acces', { p_scriere: true }]])
    curataTot()
    // refuzul legitim (false): fără buton, fără mesaj
    const nu = clientFals({ rpc: { probe_teren_acces: ok(false) } })
    u = await monteaza(<PortalAngajat client={nu.client} uid="u-t" cuProbe />)
    await u.asteapta(4)
    expect(u.text()).not.toContain('Probe presiune')
    expect(u.text()).not.toContain('Nu am putut verifica')
    curataTot()
    // (Jakarinos r1 P2, L18) eroare / răspuns cu altă formă: fără buton, DAR mesaj distinct + Reîncearcă (o a doua întrebare)
    for (const r of [{ data: null, error: { code: '42501', message: 'x' } }, ok('true'), () => { throw new TypeError('Failed to fetch') }]) {
      let n = 0
      const er = clientFals({ rpc: { probe_teren_acces: a => (++n === 1 ? (typeof r === 'function' ? r(a) : r) : ok(true)) } })
      u = await monteaza(<PortalAngajat client={er.client} uid="u-t" cuProbe />)
      await u.pana(() => u.text().includes('Nu am putut verifica accesul la Probe presiune'))
      expect(u.text()).not.toContain('🧪')
      await u.apasa(u.buton('Reîncearcă'))
      await u.pana(() => u.text().includes('Probe presiune') && !u.text().includes('Nu am putut verifica'))
      expect(er.st.rpc.length).toBe(2)
      curataTot()
    }
    const erp = clientFals({ rpc: { probe_teren_acces: ok(true) } })
    u = await monteaza(<PortalAngajat client={erp.client} uid="u-t" />)
    await u.asteapta(4)
    expect(u.text()).not.toContain('Probe presiune')
    expect(erp.st.rpc).toEqual([])                              // calea ERP a portalului: nici măcar întrebarea
  })
})
