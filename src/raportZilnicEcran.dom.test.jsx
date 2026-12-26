// Test de ecran (jsdom + react-dom) pentru reparațiile din auditul de teren (26.12.2026) pe ecranul REAL /m → „Raport lucrare”
// (AppMobilManageri → RaportZilnic): N2 pozele salvate nu dispar din raport când previzualizarea pică; T2 pozele care nu urcă opresc
// salvarea și se reiau; T10 textele / pozele nu rămân de la altă lucrare; T3 ciorna pe telefon până la salvarea confirmată; T7 personalul
// „de ieri” e spus; T8 ziua în ora României; T6 „Cerere transport” duce la fila transporturilor. Clientul Supabase e FALS (tabele în memorie,
// Storage cu erori injectate), localStorage-ul e fals și se păstrează între montări (ca pe telefon). Așteptările vin din regula de business,
// nu din cod; pe codul dinainte de reparație fiecare test pică. Fără jsdom suita PICĂ explicit (domObligatoriu).
import './chat/domTimpuriu.testutil.js'
import React from 'react'
import { afterEach, expect, it, vi } from 'vitest'
import { MemoryRouter, Routes, Route, useLocation } from 'react-router-dom'
import { domObligatoriu, monteaza, curataTot } from './restDecontat/restDecontat.testutil.jsx'

const ref = { bd: null }
vi.mock('./lib/supabase.js', () => ({
  supabase: {
    auth: {
      getSession: (...a) => ref.bd.client.auth.getSession(...a), getUser: (...a) => ref.bd.client.auth.getUser(...a),
      onAuthStateChange: (...a) => ref.bd.client.auth.onAuthStateChange(...a),
    },
    from: (...a) => ref.bd.client.from(...a),
    rpc: (...a) => ref.bd.client.rpc(...a),
    storage: { from: (...a) => ref.bd.client.storage.from(...a) },
  },
}))
vi.mock('./portal/portalClient.js', async orig => ({ ...(await orig()), creeazaClientPortalErp: () => { throw new Error('fără portal în acest test') } }))
vi.mock('./Meteo.jsx', () => ({ MeteoBadge: () => null }))
vi.mock('./MeteoZiXweather.jsx', () => ({ default: () => null }))
import AppMobilManageri from './AppMobilManageri.jsx'

const UID = '00000000-0000-4000-8000-000000000800'
// ziua României (ecranul lucrează în Europe/Bucharest, nu în UTC): după 00:00 ora României data UTC e încă ziua de ieri
const ziBuc = (ms = Date.now()) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Bucharest', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(ms))
const AZI = ziBuc()
const b64u = o => Buffer.from(JSON.stringify(o)).toString('base64url')
const TOKEN = `${b64u({ alg: 'HS256' })}.${b64u({ sub: UID, role: 'authenticated' })}.semnatura-test`
const RETEA = { message: 'TypeError: Failed to fetch', statusCode: '0' }

// localStorage fals, PĂSTRAT între montări (ca pe telefon între închiderea și redeschiderea browserului)
function storageFals() {
  const m = new Map()
  return { get length() { return m.size }, key: i => [...m.keys()][i] ?? null, getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => { m.set(k, String(v)) }, removeItem: k => { m.delete(k) }, _m: m }
}

/**
 * baza falsă: rapoarte = { [site_id]: rândul raportului salvat pe AZI }; pontaj = rânduri v_pontaj_personal_santier; eroriPontaj = câte citiri
 * ale pontajului pică (în ordine); semnatePicate = căile pentru care URL-ul semnat nu vine; urcari = lista răspunsurilor la upload, în ordine
 * (null = reușește; { error } = pică)
 */
function bd({ rapoarte = {}, pontaj = [], eroriPontaj = [], semnatePicate = [], urcari = [], sites = [{ id: 1, name: 'Lucrare A' }, { id: 2, name: 'Lucrare B' }] } = {}) {
  const t = {
    profiles: [{ id: UID, name: 'TEST MP', role: 'manager', is_owner: false }],
    profile_sites: sites.map(s => ({ profile_id: UID, site_id: s.id, sites: { id: s.id, name: s.name } })),
    sites: sites.map(s => ({ ...s, proiect_id: null, adresa: null, active: true })),
    v_pontaj_personal_santier: pontaj, v_active_santier_recent: [], logistica_active: [], tichete: [], tichete_asignati: [], logistica_probleme: [], logistica_probleme_jurnal: [],
  }
  const st = { t, cereri: [], salvari: [], urcari: [], urcate: new Set(), eroriPontaj: [...eroriPontaj], raspUrcari: [...urcari], poarta: null }
  const executa = (tabel, f) => {
    st.cereri.push(`${tabel}:${f.op}`)
    if (tabel === 'v_pontaj_personal_santier' && st.eroriPontaj.length) { const e = st.eroriPontaj.shift(); if (e) return { data: null, error: e, status: 500 } }
    const randuri = (t[tabel] ||= [])
    if (f.op === 'insert') { const noi = (Array.isArray(f.val) ? f.val : [f.val]).map((r, i) => ({ id: 9000 + randuri.length + i, ...r })); randuri.push(...noi); return { data: f.sel ? noi.map(x => ({ id: x.id })) : null, error: null, status: 201 } }
    let r = randuri.filter(x => f.filt.every(p => p(x)))
    if (f.op === 'update') { r.forEach(x => Object.assign(x, f.val)); return { data: f.sel ? r.map(x => ({ id: x.id })) : null, error: null, status: 200 } }
    if (f.ord) r = [...r].sort((a, b) => (a[f.ord[0]] > b[f.ord[0]] ? 1 : a[f.ord[0]] < b[f.ord[0]] ? -1 : 0) * (f.ord[1] ? 1 : -1))
    if (f.lim != null) r = r.slice(0, f.lim)
    return { data: f.unul ? (r[0] ? { ...r[0] } : null) : r.map(x => ({ ...x })), error: null, status: 200 }
  }
  const client = {
    auth: {
      getSession: async () => ({ data: { session: { access_token: TOKEN, user: { id: UID, email: 'mp@gazpet.ro' } } }, error: null }),
      getUser: async () => ({ data: { user: { id: UID, email: 'mp@gazpet.ro' } }, error: null }),
      onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }),
    },
    from: tabel => {
      const f = { op: 'select', filt: [], ord: null, lim: null, unul: false, val: null, sel: false }
      const q = {
        select: () => { if (f.op !== 'select') f.sel = true; return q },
        insert: v => { f.op = 'insert'; f.val = v; return q }, update: v => { f.op = 'update'; f.val = v; return q },
        eq: (c, v) => { f.filt.push(x => String(x[c]) === String(v)); return q },
        in: (c, a) => { f.filt.push(x => a.map(String).includes(String(x[c]))); return q },
        lt: (c, v) => { f.filt.push(x => x[c] < v); return q }, is: (c, v) => { f.filt.push(x => (v === null ? x[c] == null : x[c] === v)); return q },
        ilike: () => q, like: () => q,
        order: (c, o) => { f.ord = [c, o?.ascending !== false]; return q }, limit: n => { f.lim = n; return q },
        maybeSingle: () => { f.unul = true; return q }, single: () => { f.unul = true; return q },
        then: (a, b) => Promise.resolve().then(() => executa(tabel, f)).then(a, b),
      }
      return q
    },
    rpc: async (fn, args) => {
      if (fn === 'fn_raport_zilnic_citeste') { const r = args.p_data === AZI ? rapoarte[args.p_site] || null : null; return { data: { versiune: r ? 3 : 0, linii: [], raport: r, distributie: [] }, error: null } }
      if (fn === 'fn_raport_zilnic_salveaza') {
        st.salvari.push(args)
        if (st.poarta) {                                                  // serverul „ține” răspunsul (o singură cerere) până îl eliberează testul
          const p = st.poarta; st.poarta = null
          if ((await p) === 'eroare') return { data: null, error: { message: 'TypeError: Failed to fetch' } }
        }
        const v = (args.p_versiune || 0) + 1
        return { data: { ok: true, raport_id: rapoarte[args.p_site]?.id ?? 500 + Number(args.p_site), versiune: v, versiune_curenta: v, duplicat: false }, error: null }
      }
      return { data: false, error: null }
    },
    storage: {
      from: () => ({
        createSignedUrl: async p => (semnatePicate.includes(p) ? { data: null, error: { message: 'signed url indisponibil' } } : { data: { signedUrl: 'https://storage.test/' + p }, error: null }),
        upload: async (path, f) => {
          st.urcari.push({ path, nume: f.name })
          const r = st.raspUrcari.shift()
          if (r?.error) return { data: null, error: r.error }
          if (st.urcate.has(path)) return { data: null, error: { statusCode: '409', error: 'Duplicate', message: 'The resource already exists' } }
          st.urcate.add(path); return { data: { path }, error: null }
        },
      }),
    },
  }
  return { client, st }
}

const PROFIL = { id: UID, is_owner: false, module_access: ['logistica'], module_access_levels: {} }
const RAPORT_A = { id: 77, lucrari_efectuate: 'TEXT SALVAT A', masini: null, probleme: 'PROBLEMA A', subcontractori: null, aprovizionare: null, plan_maine: null,
  personal_snapshot: { sudori: 2, lacatusi: 1, total: 3 }, utilaje_snapshot: [], poze: ['a.jpg', 'b.jpg', 'c.jpg', 'd.jpg'].map(x => `1/${AZI}/${x}`) }
let Unde = { cale: null }
function Urmaritor() { const l = useLocation(); Unde.cale = l.pathname + l.search; return null }
const monteazaM = async (storage) => {
  const m = await monteaza(<MemoryRouter initialEntries={['/m']}><Urmaritor /><Routes><Route path="*" element={<AppMobilManageri authProfile={PROFIL} authGata />} /></Routes></MemoryRouter>)
  if (storage) Object.defineProperty(m.j.window, 'localStorage', { value: storage, configurable: true })
  return m
}
const deschide = async (m, site) => {
  await m.apasa(m.buton('lucrare'))
  await m.pana(() => !!m.d.querySelector('select'))
  if (site) await alegeSite(m, site)
}
// butonul de jos: „Trimite raportul” / „Actualizează raportul” / „📷 Lipsesc N poze” (când personalul > 0 și pozele sunt sub 4)
const RE_BUTON = /Trimite raportul|Actualizează raportul|Lipsesc \d+ poz/
const alegeSite = async (m, site) => { await m.scrie(m.d.querySelector('select'), String(site)); await m.pana(() => RE_BUTON.test(m.text())) }
const lucrari = m => m.d.querySelector('textarea[placeholder="Ce s-a lucrat azi…"]')
const butonTrimite = m => { const b = m.butoane().find(x => RE_BUTON.test(x.textContent)); if (!b) throw new Error('nu găsesc butonul de trimitere'); return b }
const trimite = async m => { await m.apasa(butonTrimite(m)); await m.pana(() => !m.text().includes('Se trimite')) }
const poza = (n, i) => ({ name: n, type: 'image/jpeg', size: 1000 + i, lastModified: 1700000000000 + i })
const alegePoze = async (m, fisiere) => {
  const el = m.d.querySelector('input[type="file"][multiple]')
  Object.defineProperty(el, 'files', { value: fisiere, configurable: true })
  await m.act(async () => { el.dispatchEvent(new m.j.window.Event('change', { bubbles: true })) })
  await m.asteapta(12)
}
const urlVechi = { c: globalThis.URL.createObjectURL, r: globalThis.URL.revokeObjectURL }
globalThis.URL.createObjectURL = () => 'blob:test'; globalThis.URL.revokeObjectURL = () => {}
afterEach(() => { curataTot(); ref.bd = null; vi.useRealTimers() })
const dupaTot = () => { globalThis.URL.createObjectURL = urlVechi.c; globalThis.URL.revokeObjectURL = urlVechi.r }

domObligatoriu('/m raport zilnic: reparațiile din auditul de teren (26.12.2026)', () => {
  it('N2: previzualizarea unei poze salvate pică → poza RĂMÂNE în raport la salvare (nu dispare din el)', async () => {
    ref.bd = bd({ rapoarte: { 1: RAPORT_A }, semnatePicate: ['1/' + AZI + '/b.jpg'] })
    const m = await monteazaM()
    await deschide(m, 1)
    expect(m.text()).toContain('previzualizarea nu s-a încărcat')
    expect(m.d.querySelectorAll('img').length).toBe(3)
    expect(m.text()).toContain('4/12')                                          // toate cele 4 poze salvate se numără
    await trimite(m)
    expect(ref.bd.st.salvari).toHaveLength(1)
    expect(ref.bd.st.salvari[0].p_antet.poze).toEqual(RAPORT_A.poze)
  })

  it('T2: o poză nu urcă → raportul NU se salvează, mesaj cu numărul; a doua apăsare urcă DOAR poza rămasă (aceeași cale), apoi salvează cu toate', async () => {
    ref.bd = bd({ pontaj: [{ site_id: 1, data: AZI, sudori: 2, lacatusi: 0, operatori: 0, soferi: 0, necalificati: 0, tesa: 0, altii: 0 }], urcari: [null, { error: RETEA }, null, null] })
    const m = await monteazaM()
    await deschide(m, 1)
    await alegePoze(m, [poza('p1.jpg', 1), poza('p2.jpg', 2), poza('p3.jpg', 3), poza('p4.jpg', 4)])
    expect(m.text()).toContain('4/12')
    await trimite(m)
    expect(ref.bd.st.salvari).toHaveLength(0)
    expect(m.text()).toMatch(/1 din 4 poze nu au urcat/)
    expect(m.text()).toContain('Raportul NU s-a salvat')
    expect(m.text()).not.toMatch(/succes|Raportul e salvat/)
    expect(ref.bd.st.urcari.map(u => u.nume)).toEqual(['p1.jpg', 'p2.jpg', 'p3.jpg', 'p4.jpg'])
    const caleP2 = ref.bd.st.urcari[1].path
    await trimite(m)
    expect(ref.bd.st.urcari.map(u => u.nume)).toEqual(['p1.jpg', 'p2.jpg', 'p3.jpg', 'p4.jpg', 'p2.jpg'])   // doar cea picată, din nou
    expect(ref.bd.st.urcari[4].path).toBe(caleP2)                                                        // pe aceeași cale (L05)
    expect(ref.bd.st.salvari).toHaveLength(1)
    expect(ref.bd.st.salvari[0].p_antet.poze).toHaveLength(4)
    expect(new Set(ref.bd.st.salvari[0].p_antet.poze)).toEqual(ref.bd.st.urcate)
  })

  it('T2: urcarea raportată picată, dar fișierul ajunsese (409 la reluare) = poza e urcată, raportul se salvează cu ea', async () => {
    ref.bd = bd({ urcari: [{ error: RETEA }] })
    ref.bd.client.storage.from = () => ({
      createSignedUrl: async () => ({ data: null, error: null }),
      upload: async (path, f) => { ref.bd.st.urcari.push({ path, nume: f.name }); const r = ref.bd.st.raspUrcari.shift(); ref.bd.st.urcate.add(path); return r?.error ? { data: null, error: r.error } : { data: null, error: { statusCode: '409', message: 'The resource already exists' } } },
    })
    const m = await monteazaM()
    await deschide(m, 1)                          // fără pontaj: 0 oameni → o singură poză ajunge
    await alegePoze(m, [poza('p1.jpg', 1)])
    await trimite(m)
    expect(ref.bd.st.salvari).toHaveLength(0)
    await trimite(m)
    expect(ref.bd.st.salvari).toHaveLength(1)
    expect(ref.bd.st.salvari[0].p_antet.poze).toEqual([ref.bd.st.urcari[0].path])
  })

  it('T10: de pe lucrarea A (cu raport salvat) pe lucrarea B (fără) → textele și pozele noi NU vin după om', async () => {
    ref.bd = bd({ rapoarte: { 1: RAPORT_A } })
    const m = await monteazaM()
    await deschide(m, 1)
    expect(lucrari(m).value).toBe('TEXT SALVAT A')
    await alegePoze(m, [poza('nou.jpg', 1)])
    expect(m.text()).toContain('5/12')
    await alegeSite(m, 2)
    expect(m.text()).toContain('Trimite raportul')
    expect(lucrari(m).value).toBe('')
    expect(m.d.querySelector('textarea[placeholder="Probleme întâmpinate (opțional)…"]').value).toBe('')
    expect(m.text()).toContain('0/12')
    await trimite(m)
    expect(ref.bd.st.salvari).toHaveLength(1)
    expect(ref.bd.st.salvari[0]).toMatchObject({ p_site: 2 })
    expect(ref.bd.st.salvari[0].p_antet).toMatchObject({ lucrari_efectuate: null, probleme: null, poze: [] })
  })

  it('T3: textul scris se păstrează pe telefon la închiderea paginii și e reluat (cu notă) doar pe aceeași lucrare; dispare după salvarea confirmată', async () => {
    const storage = storageFals()
    ref.bd = bd({ pontaj: [{ site_id: 1, data: AZI, sudori: 1, lacatusi: 0, operatori: 0, soferi: 0, necalificati: 0, tesa: 0, altii: 0 }] })
    let m = await monteazaM(storage)
    await deschide(m, 1)
    await m.scrie(lucrari(m), 'săpătură 120 m, scris 10 minute')
    await new Promise(r => setTimeout(r, 400)); await m.asteapta()            // întârzierea scurtă a scrierii
    expect(storage.length).toBe(1)
    curataTot()                                                               // camera închide browserul
    m = await monteazaM(storage)
    await deschide(m, 2)                                                      // altă lucrare: nimic din A
    expect(lucrari(m).value).toBe('')
    expect(m.text()).not.toContain('Am reluat')
    await alegeSite(m, 1)
    expect(lucrari(m).value).toBe('săpătură 120 m, scris 10 minute')
    expect(m.text()).toMatch(/Am reluat ce scriseseși la \d\d:\d\d/)
    // omul completează și trimite: ciorna dispare după confirmarea serverului
    await alegePoze(m, [poza('p1.jpg', 1), poza('p2.jpg', 2), poza('p3.jpg', 3), poza('p4.jpg', 4)])
    await trimite(m)
    expect(ref.bd.st.salvari[0].p_antet.lucrari_efectuate).toBe('săpătură 120 m, scris 10 minute')
    expect(storage.length).toBe(0)
    curataTot()
    m = await monteazaM(storage)
    await deschide(m, 1)
    expect(m.text()).not.toContain('Am reluat')
  })

  it('T3: ce se scrie cât serverul mai confirmă salvarea NU se pierde: rămâne ciornă față de ce s-a salvat și e reluat la redeschidere (review r1 P1)', async () => {
    const storage = storageFals()
    ref.bd = bd({ pontaj: [{ site_id: 1, data: AZI, sudori: 1, lacatusi: 0, operatori: 0, soferi: 0, necalificati: 0, tesa: 0, altii: 0 }] })
    let elibereaza
    ref.bd.st.poarta = new Promise(r => { elibereaza = r })
    let m = await monteazaM(storage)
    await deschide(m, 1)
    await alegePoze(m, [poza('p1.jpg', 1), poza('p2.jpg', 2), poza('p3.jpg', 3), poza('p4.jpg', 4)])
    await m.scrie(lucrari(m), 'textul A')
    await m.apasa(butonTrimite(m))
    await m.pana(() => ref.bd.st.salvari.length === 1)                      // RPC-ul a plecat cu A, răspunsul încă nu a venit
    await m.scrie(lucrari(m), 'textul A și completarea B')                   // omul scrie mai departe
    elibereaza()                                                              // confirmarea pentru A sosește imediat (ciorna cu B încă așteaptă să fie scrisă)
    await m.pana(() => !m.text().includes('Se trimite'))
    await new Promise(r => setTimeout(r, 400)); await m.asteapta()
    expect(ref.bd.st.salvari[0].p_antet.lucrari_efectuate).toBe('textul A')
    expect(storage.length).toBe(1)                                            // B nu s-a pierdut
    expect(JSON.parse(storage.getItem(storage.key(0))).continut.lucrari).toBe('textul A și completarea B')
    curataTot()
    ref.bd.st.poarta = null
    ref.bd.st.t.v_pontaj_personal_santier.length = 0
    m = await monteazaM(storage)
    await deschide(m, 1)
    expect(lucrari(m).value).toBe('textul A și completarea B')
    expect(m.text()).toMatch(/Am reluat ce scriseseși/)
  })

  it('T3: revenirea la textul vechi cât serverul confirmă NU se pierde (ecran deschis): rămâne ciornă față de ce s-a salvat, ecranul nu se închide singur (review r2 P1)', async () => {
    const storage = storageFals()
    ref.bd = bd({ rapoarte: { 1: RAPORT_A } })                                 // baza = „TEXT SALVAT A”
    let elibereaza
    ref.bd.st.poarta = new Promise(r => { elibereaza = r })
    let m = await monteazaM(storage)
    await deschide(m, 1)
    await m.scrie(lucrari(m), 'TEXT NOU')
    await m.apasa(butonTrimite(m))
    await m.pana(() => ref.bd.st.salvari.length === 1)                      // „TEXT NOU” a plecat, răspunsul încă nu a venit
    await m.scrie(lucrari(m), 'TEXT SALVAT A')                                // omul se răzgândește: înapoi la textul vechi
    await new Promise(r => setTimeout(r, 400)); await m.asteapta()            // trec cele 300 ms: egal cu baza veche → ciorna e ștearsă
    expect([...storage._m.keys()].filter(k => k.startsWith('rz_ciorna|'))).toHaveLength(1)   // r3: baza e ce s-a trimis → revenirea e ciornă
    expect([...storage._m.keys()].filter(k => k.startsWith('rz_trimis|'))).toHaveLength(1)   // și trimiterea în curs e marcată
    elibereaza()
    await m.pana(() => !m.text().includes('Se trimite'))
    expect(ref.bd.st.salvari[0].p_antet.lucrari_efectuate).toBe('TEXT NOU')  // serverul are TEXT NOU
    expect(m.text()).toMatch(/NU a plecat/)
    expect(m.text()).toContain('Actualizează raportul')                      // butonul rămâne: omul poate trimite revenirea
    await new Promise(r => setTimeout(r, 1500)); await m.asteapta()
    expect(m.d.querySelector('select')).toBeTruthy()                          // fără întoarcere automată în meniu
    const chei = [...storage._m.keys()]
    expect(chei.filter(k => k.startsWith('rz_ciorna|'))).toHaveLength(1)      // revenirea e păstrată ca ciornă față de TEXT NOU
    expect(chei.filter(k => k.startsWith('rz_trimis|'))).toHaveLength(0)      // marcajul trimiterii a dispărut la confirmare
    curataTot()
    ref.bd.st.poarta = null
    ref.bd.client.rpc = ((orig) => async (fn, args) => (fn === 'fn_raport_zilnic_citeste' ? { data: { versiune: 4, linii: [], raport: { ...RAPORT_A, lucrari_efectuate: 'TEXT NOU' }, distributie: [] }, error: null } : orig(fn, args)))(ref.bd.client.rpc)   // serverul are acum TEXT NOU
    m = await monteazaM(storage)
    await deschide(m, 1)
    expect(lucrari(m).value).toBe('TEXT SALVAT A')
    expect(m.text()).toMatch(/Am reluat ce scriseseși/)
  })

  it('T3: ieșit din ecran cât serverul confirmă → la redeschidere formularul pornește din ce a trimis (spus); revenirea la textul vechi se păstrează (review r2 P1)', async () => {
    const storage = storageFals()
    ref.bd = bd({ rapoarte: { 1: RAPORT_A } })
    let elibereaza
    ref.bd.st.poarta = new Promise(r => { elibereaza = r })
    let m = await monteazaM(storage)
    await deschide(m, 1)
    await m.scrie(lucrari(m), 'TEXT NOU')
    await m.apasa(butonTrimite(m))
    await m.pana(() => ref.bd.st.salvari.length === 1)
    curataTot()                                                               // omul iese (camera / alt ecran) cât serverul confirmă
    m = await monteazaM(storage)
    await deschide(m, 1)                                                      // serverul încă are TEXT SALVAT A
    expect(lucrari(m).value).toBe('TEXT NOU')                                 // dar formularul pornește din ce a trimis
    expect(m.text()).toMatch(/încă se confirma când ai ieșit/)
    await m.scrie(lucrari(m), 'TEXT SALVAT A')                                // revine la textul vechi
    await new Promise(r => setTimeout(r, 400)); await m.asteapta()
    elibereaza()                                                              // confirmarea sosește în ecranul închis
    await new Promise(r => setTimeout(r, 50)); await m.asteapta()
    const chei = [...storage._m.keys()]
    expect(chei.filter(k => k.startsWith('rz_ciorna|'))).toHaveLength(1)      // revenirea e păstrată
    expect(chei.filter(k => k.startsWith('rz_trimis|'))).toHaveLength(0)
    curataTot()
    ref.bd.st.poarta = null
    ref.bd.client.rpc = ((orig) => async (fn, args) => (fn === 'fn_raport_zilnic_citeste' ? { data: { versiune: 4, linii: [], raport: { ...RAPORT_A, lucrari_efectuate: 'TEXT NOU' }, distributie: [] }, error: null } : orig(fn, args)))(ref.bd.client.rpc)   // serverul are acum TEXT NOU
    m = await monteazaM(storage)
    await deschide(m, 1)
    expect(lucrari(m).value).toBe('TEXT SALVAT A')
    expect(m.text()).toMatch(/Am reluat ce scriseseși/)
    expect(m.text()).not.toMatch(/încă se confirma/)
  })

  const serverCu = (text) => { ref.bd.client.rpc = ((orig) => async (fn, args) => (fn === 'fn_raport_zilnic_citeste' ? { data: { versiune: 4, linii: [], raport: { ...RAPORT_A, lucrari_efectuate: text }, distributie: [] }, error: null } : orig(fn, args)))(ref.bd.client.rpc) }
  const chei = (storage, prefix) => [...storage._m.keys()].filter(k => k.startsWith(prefix))
  const peTelefon = (storage) => Object.defineProperty(globalThis.window, 'localStorage', { value: storage, configurable: true })

  it('T3: trimis, revenit la textul vechi, IEȘIT din ecran înainte de confirmare → revenirea e păstrată (review r3 P1)', async () => {
    const storage = storageFals()
    ref.bd = bd({ rapoarte: { 1: RAPORT_A } })
    let elibereaza
    ref.bd.st.poarta = new Promise(r => { elibereaza = r })
    let m = await monteazaM(storage)
    await deschide(m, 1)
    await m.scrie(lucrari(m), 'TEXT NOU')
    await m.apasa(butonTrimite(m))
    await m.pana(() => ref.bd.st.salvari.length === 1)
    await m.scrie(lucrari(m), 'TEXT SALVAT A')                                // revine la textul vechi (= ce era pe server)
    await new Promise(r => setTimeout(r, 400)); await m.asteapta()            // trec cele 300 ms
    expect(chei(storage, 'rz_ciorna|')).toHaveLength(1)                        // baza e acum ce s-a trimis: revenirea e ciornă, nu „nimic”
    curataTot()                                                               // iese din ecran
    peTelefon(storage)                                                        // (telefonul are un singur localStorage; harness-ul schimbă fereastra la demontare)
    elibereaza()                                                              // confirmarea lui TEXT NOU sosește în ecranul închis
    await new Promise(r => setTimeout(r, 80))
    expect(chei(storage, 'rz_ciorna|')).toHaveLength(1)
    expect(chei(storage, 'rz_trimis|')).toHaveLength(0)
    serverCu('TEXT NOU')
    m = await monteazaM(storage)
    await deschide(m, 1)
    expect(lucrari(m).value).toBe('TEXT SALVAT A')                            // ultima alegere a omului, nu ce a plecat la server
    expect(m.text()).toMatch(/Am reluat ce scriseseși/)
  })

  it('T3: răspunsul întârziat al unei trimiteri vechi NU șterge ciorna făcută după o trimitere mai nouă din alt ecran (review r3 P1)', async () => {
    const storage = storageFals()
    ref.bd = bd({ rapoarte: { 1: RAPORT_A } })
    let elibereaza
    ref.bd.st.poarta = new Promise(r => { elibereaza = r })
    let m = await monteazaM(storage)
    await deschide(m, 1)
    await m.scrie(lucrari(m), 'TEXT A')
    await m.apasa(butonTrimite(m))
    await m.pana(() => ref.bd.st.salvari.length === 1)                      // A a plecat, răspunsul întârzie
    curataTot()
    m = await monteazaM(storage)                                              // alt ecran: pornește din A (trimis, neconfirmat)
    await deschide(m, 1)
    expect(lucrari(m).value).toBe('TEXT A')
    await m.scrie(lucrari(m), 'TEXT B')
    await trimite(m)                                                          // B e trimis și confirmat (serverul are B)
    expect(ref.bd.st.salvari).toHaveLength(2)
    await m.scrie(lucrari(m), 'TEXT A')                                       // omul alege din nou A → ciornă față de B
    await new Promise(r => setTimeout(r, 400)); await m.asteapta()
    expect(chei(storage, 'rz_ciorna|')).toHaveLength(1)
    curataTot(); peTelefon(storage)
    elibereaza()                                                              // abia acum vine răspunsul primei trimiteri (A), în ecranul mort
    await new Promise(r => setTimeout(r, 80))
    expect(chei(storage, 'rz_ciorna|')).toHaveLength(1)                        // ciorna A (față de B) e tot acolo
    serverCu('TEXT B')
    m = await monteazaM(storage)
    await deschide(m, 1)
    expect(lucrari(m).value).toBe('TEXT A')
    expect(m.text()).toMatch(/Am reluat ce scriseseși/)
  })

  it('T3: trimiterea pică într-un ecran închis → ecranul redeschis (pornit din ce s-a trimis) revine la baza de pe server; textul trimis nu se pierde (review r3 1a)', async () => {
    const storage = storageFals()
    ref.bd = bd({ rapoarte: { 1: RAPORT_A } })
    let elibereaza
    ref.bd.st.poarta = new Promise(r => { elibereaza = r })
    let m = await monteazaM(storage)
    await deschide(m, 1)
    await m.scrie(lucrari(m), 'TEXT A')
    await m.apasa(butonTrimite(m))
    await m.pana(() => ref.bd.st.salvari.length === 1)
    curataTot()
    m = await monteazaM(storage)
    await deschide(m, 1)
    expect(lucrari(m).value).toBe('TEXT A'); expect(m.text()).toMatch(/încă se confirma/)
    await new Promise(r => setTimeout(r, 400)); await m.asteapta()            // nimic schimbat: ciorna A (egală cu baza din marcaj) e ștearsă
    expect(chei(storage, 'rz_ciorna|')).toHaveLength(0)
    elibereaza('eroare')                                                      // trimiterea pică în ecranul închis
    await new Promise(r => setTimeout(r, 50)); await m.asteapta()
    expect(chei(storage, 'rz_ciorna|')).toHaveLength(1)                        // A redevine ciornă față de server
    await m.scrie(lucrari(m), 'TEXT A2')                                      // omul continuă în ecranul redeschis
    await new Promise(r => setTimeout(r, 400)); await m.asteapta()
    expect(chei(storage, 'rz_trimis|')).toHaveLength(0)                        // marcajul picat a fost consumat
    expect(JSON.parse(storage.getItem(chei(storage, 'rz_ciorna|')[0])).continut.lucrari).toBe('TEXT A2')
    await m.scrie(lucrari(m), 'TEXT SALVAT A')                                // înapoi la ce e pe server → nu mai e nimic de păstrat
    await new Promise(r => setTimeout(r, 400)); await m.asteapta()
    expect(chei(storage, 'rz_ciorna|')).toHaveLength(0)
  })

  it('T3: „Renunț la ciornă” aruncă textul păstrat și reia ce e pe server', async () => {
    const storage = storageFals()
    ref.bd = bd({ rapoarte: { 1: RAPORT_A } })
    let m = await monteazaM(storage)
    await deschide(m, 1)
    await m.scrie(lucrari(m), 'TEXT SALVAT A + completare')
    curataTot()                                                               // ieșire bruscă: ce aștepta se scrie imediat
    expect(storage.length).toBe(1)
    m = await monteazaM(storage)
    await deschide(m, 1)
    expect(lucrari(m).value).toBe('TEXT SALVAT A + completare')
    await m.apasa(m.buton('Renunț la ciornă'))
    await m.pana(() => lucrari(m)?.value === 'TEXT SALVAT A')
    expect(m.text()).not.toContain('Am reluat')
    expect(storage.length).toBe(0)
  })

  it('T7: fără pontaj pe ziua raportului → cifrele de ieri, SPUS pe ecran; cu pontaj azi → fără notă; citire picată → 0 și spus, nu „ieri”', async () => {
    const ieri = ziBuc(Date.now() - 86400000)
    const rand = (data, sudori) => ({ site_id: 1, data, sudori, lacatusi: 0, operatori: 0, soferi: 0, necalificati: 0, tesa: 0, altii: 0 })
    ref.bd = bd({ pontaj: [rand(ieri, 5)] })
    let m = await monteazaM()
    await deschide(m, 1)
    expect(m.text()).toMatch(/cifrele de mai jos sunt din pontajul de IERI/)
    expect(m.d.querySelector('input[type="number"]').value).toBe('5')
    curataTot()
    ref.bd = bd({ pontaj: [rand(ieri, 5), rand(AZI, 3)] })
    m = await monteazaM()
    await deschide(m, 1)
    expect(m.text()).not.toMatch(/IERI|nu s-a putut citi/)
    expect(m.d.querySelector('input[type="number"]').value).toBe('3')
    curataTot()
    ref.bd = bd({ pontaj: [rand(ieri, 5)], eroriPontaj: [{ message: 'timeout' }] })
    m = await monteazaM()
    await deschide(m, 1)
    expect(m.text()).toContain('Pontajul nu s-a putut citi')
    expect(m.text()).not.toContain('IERI')
    expect(m.d.querySelector('input[type="number"]').value).toBe('0')
  })

  it('T8: la 00:30 ora României (22:30 UTC) ziua raportului propusă e ziua NOUĂ, nu cea de ieri; limita de 7 zile e calendaristică și la schimbarea orei', async () => {
    const cazuri = [
      ['2026-12-26T22:30:00Z', '2026-12-27', '2026-12-20', '27.12.2026'],   // 27.12, 00:30 ora României (iarnă)
      ['2026-03-29T21:30:00Z', '2026-03-30', '2026-03-23', '30.03.2026'],   // 30.03, 00:30, chiar după trecerea la ora de vară (review r1 P2)
      ['2026-10-25T21:30:00Z', '2026-10-25', '2026-10-18', '25.10.2026'],   // 25.10, 23:30, chiar după revenirea la ora de iarnă
    ]
    for (const [acum, zi, minim, afisat] of cazuri) {
      vi.useFakeTimers({ toFake: ['Date'] })
      vi.setSystemTime(new Date(acum))
      ref.bd = bd()
      const m = await monteazaM()
      await deschide(m, 1)
      const data = m.d.querySelector('input[type="date"]')
      expect([data.value, data.max, data.min]).toEqual([zi, zi, minim])
      expect(m.text()).toContain(afisat)
      curataTot(); vi.useRealTimers()
    }
  })

  it('T6: „Cerere transport” duce la fila transporturilor din Logistică, nu la lista flotei', async () => {
    ref.bd = bd()
    const m = await monteazaM()
    await m.apasa(m.buton('transport'))
    expect(Unde.cale).toBe('/logistica?tab=transporturi')
    dupaTot()
  })
})
