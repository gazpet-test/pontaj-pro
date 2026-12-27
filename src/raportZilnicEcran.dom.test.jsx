// Test de ecran (jsdom + react-dom) pentru reparațiile din auditul de teren (26.12.2026) pe ecranul REAL /m → „Raport lucrare”
// (AppMobilManageri → RaportZilnic): N2 pozele salvate nu dispar din raport când previzualizarea pică; T2 pozele care nu urcă opresc
// salvarea și se reiau; T10 textele / pozele nu rămân de la altă lucrare; T3 ciorna pe telefon (regula simplă din src/raportCiorna.js);
// T7 personalul „de ieri” e spus; T8 ziua în ora României; T6 „Cerere transport” duce la fila transporturilor. Clientul Supabase e FALS
// (tabele în memorie, raportul salvat ține versiunea și REFUZĂ a doua salvare pornită din aceeași versiune — ca SQL-ul real; Storage cu erori
// și întârzieri injectate), localStorage-ul e fals și se păstrează între montări (ca pe telefon). Așteptările vin din regula de business, nu
// din cod; pe codul dinainte de reparație fiecare test pică. Fără jsdom suita PICĂ explicit (domObligatoriu).
import './chat/domTimpuriu.testutil.js'
import React from 'react'
import { afterEach, expect, it, vi } from 'vitest'
import { MemoryRouter, Routes, Route, useLocation } from 'react-router-dom'
import { domObligatoriu, monteaza, curataTot } from './restDecontat/restDecontat.testutil.jsx'
import { cheiaCiorna, scrieCiorna } from './raportCiorna.js'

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
// clientul LEGAT de cont (prin care pleacă pozele, vremea, salvarea și tichetele) = aceeași bază falsă; aici sesiunea e mereu a contului ecranului
// (schimbarea contului cât se salvează: appMobilRaportTicheteServer.dom.test.jsx, testele (4), (4b), (8))
vi.mock('./portal/portalClient.js', async orig => ({ ...(await orig()), creeazaClientPortalErp: uid => ({ client: ref.bd.client, uid, inchide() {}, activ: () => true }) }))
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
const amana = () => { let res; const p = new Promise(r => { res = r }); return { p, res } }

/**
 * baza falsă: rapoarte = { [site_id]: rândul raportului salvat pe AZI } (versiunea 3, ca un raport deja salvat de câteva ori); pontaj = rânduri
 * v_pontaj_personal_santier; eroriPontaj = câte citiri ale pontajului pică (în ordine); semnatePicate = căile pentru care URL-ul semnat nu
 * vine; urcari = lista răspunsurilor la upload, în ordine (null = reușește; { error } = pică).
 * Salvarea e ca pe server (20261208a): CAS pe versiune (a doua salvare din aceeași versiune = conflict, nimic scris), cheia intenției
 * deja înregistrată = nimic scris, răspuns `duplicat: true` cu versiunea produsă atunci și cea de acum; raportul salvat se ține în memorie
 * și e citit la următoarea deschidere (`citiri` le numără); `poarta` ține răspunsul unei salvări (eliberat de test: '' = confirmare,
 * 'eroare' = rețea — nimic scris, 'pierdut' = SCRIS, dar confirmarea nu ajunge la telefon, 'refuz' = refuz cu cod SQL); `poartaUrcare`
 * ține urcările pozelor până o eliberează testul.
 */
function bd({ rapoarte = {}, pontaj = [], eroriPontaj = [], semnatePicate = [], urcari = [], sites = [{ id: 1, name: 'Lucrare A' }, { id: 2, name: 'Lucrare B' }] } = {}) {
  const t = {
    profiles: [{ id: UID, name: 'TEST MP', role: 'manager', is_owner: false }],
    profile_sites: sites.map(s => ({ profile_id: UID, site_id: s.id, sites: { id: s.id, name: s.name } })),
    sites: sites.map(s => ({ ...s, proiect_id: null, adresa: null, active: true })),
    v_pontaj_personal_santier: pontaj, v_active_santier_recent: [], logistica_active: [], tichete: [], tichete_asignati: [], logistica_probleme: [], logistica_probleme_jurnal: [],
  }
  const st = { t, cereri: [], salvari: [], tichete: [], urcari: [], urcate: new Set(), eroriPontaj: [...eroriPontaj], raspUrcari: [...urcari], poarta: null, poartaUrcare: null, citiri: 0, chei: {}, eroriCitire: [],
    rapoarte: Object.fromEntries(Object.entries(rapoarte).map(([k, v]) => [k, { ...v }])), versiuni: Object.fromEntries(Object.keys(rapoarte).map(k => [k, 3])) }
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
      if (fn === 'fn_raport_zilnic_citeste') {
        st.citiri++
        if (st.eroriCitire.length) {                                      // citirea pică (în ordine): 'eroare' = răspuns cu eroare, 'exceptie' = aruncă
          const e = st.eroriCitire.shift()
          if (e === 'exceptie') throw new Error('rețea căzută (test)')
          return { data: null, error: { message: 'timeout (test)' } }
        }
        const r = args.p_data === AZI ? st.rapoarte[args.p_site] || null : null
        return { data: { versiune: r ? st.versiuni[args.p_site] || 0 : 0, linii: [], raport: r, distributie: [] }, error: null }
      }
      if (fn === 'fn_raport_zilnic_salveaza') {
        st.salvari.push(args)
        let fel = ''
        if (st.poarta) {                                                  // serverul „ține” răspunsul (o singură cerere) până îl eliberează testul
          const p = st.poarta; st.poarta = null
          fel = await p
          if (fel === 'eroare') return { data: null, error: { message: 'TypeError: Failed to fetch' } }
          if (fel === 'refuz') return { data: null, error: { code: '23514', message: 'refuzat de server (test)' } }
        }
        const s = String(args.p_site), vCur = st.versiuni[s] || 0
        // aceeași cheie de intenție, deja înregistrată: nimic scris; se spune versiunea produsă atunci și cea de acum (20261208a)
        if (st.chei[args.p_cheie] != null) return { data: { ok: true, raport_id: st.rapoarte[s].id, versiune: st.chei[args.p_cheie], versiune_curenta: vCur, duplicat: true }, error: null }
        if ((args.p_versiune || 0) !== vCur) return { data: { ok: false, motiv: 'conflict', versiune_curenta: vCur }, error: null }   // CAS, ca în 20261208a
        const a = args.p_antet, id = st.rapoarte[s]?.id ?? 500 + Number(s)
        st.rapoarte[s] = { id, lucrari_efectuate: a.lucrari_efectuate, masini: a.masini, probleme: a.probleme, subcontractori: a.subcontractori, aprovizionare: a.aprovizionare,
          plan_maine: a.plan_maine, personal_snapshot: a.personal_snapshot, utilaje_snapshot: a.utilaje_snapshot, poze: a.poze }
        st.versiuni[s] = vCur + 1
        st.chei[args.p_cheie] = vCur + 1
        if (fel === 'pierdut') return { data: null, error: { message: 'TypeError: Failed to fetch' } }   // scris pe server, dar telefonul nu află
        return { data: { ok: true, raport_id: id, versiune: vCur + 1, versiune_curenta: vCur + 1, duplicat: false }, error: null }
      }
      // tichetele automate se fac pe server (20270323a): aici nu fac obiectul testului — răspuns „nimic de trimis” (testele lor: appMobilRaportTicheteServer.dom.test.jsx)
      if (fn === 'fn_raport_zilnic_tichete') { st.tichete.push(args); return { data: { ok: true, raport_id: args.p_raport_id, zi: 'azi', avarii: [], manuale: [], aprovizionare: { stare: 'fara' } }, error: null } }
      return { data: false, error: null }
    },
    storage: {
      from: () => ({
        createSignedUrl: async p => (semnatePicate.includes(p) ? { data: null, error: { message: 'signed url indisponibil' } } : { data: { signedUrl: 'https://storage.test/' + p }, error: null }),
        upload: async (path, f) => {
          st.urcari.push({ path, nume: f.name })
          if (st.poartaUrcare) await st.poartaUrcare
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
const sudori = m => m.d.querySelector('input[type="number"]')
const butonTrimite = m => { const b = m.butoane().find(x => RE_BUTON.test(x.textContent)); if (!b) throw new Error('nu găsesc butonul de trimitere'); return b }
const trimite = async m => { await m.apasa(butonTrimite(m)); await m.pana(() => !m.text().includes('Se trimite')) }
const poza = (n, i) => ({ name: n, type: 'image/jpeg', size: 1000 + i, lastModified: 1700000000000 + i })
const alegePoze = async (m, fisiere) => {
  const el = m.d.querySelector('input[type="file"][multiple]')
  Object.defineProperty(el, 'files', { value: fisiere, configurable: true })
  await m.act(async () => { el.dispatchEvent(new m.j.window.Event('change', { bubbles: true })) })
  await m.asteapta(12)
}
const pauza = async (m, ms) => { await new Promise(r => setTimeout(r, ms)); await m.asteapta() }
const chei = (storage, prefix = 'rz_ciorna|') => [...storage._m.keys()].filter(k => k.startsWith(prefix))
const ciorna = storage => JSON.parse(storage.getItem(chei(storage)[0]))
const peTelefon = (storage) => Object.defineProperty(globalThis.window, 'localStorage', { value: storage, configurable: true })
const urlVechi = { c: globalThis.URL.createObjectURL, r: globalThis.URL.revokeObjectURL }
globalThis.URL.createObjectURL = () => 'blob:test'; globalThis.URL.revokeObjectURL = () => {}
afterEach(() => { curataTot(); ref.bd = null; vi.useRealTimers(); delete globalThis.createImageBitmap })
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

  it('T10: pozele alese pe lucrarea A, cu compresia încă în lucru, NU ajung pe lucrarea B aleasă între timp (verificarea 6.3)', async () => {
    ref.bd = bd()
    const compresie = amana()
    globalThis.createImageBitmap = () => compresie.p                           // poze mari: compresia durează
    const m = await monteazaM()
    await deschide(m, 1)
    await alegePoze(m, [poza('mare.jpg', 1)])
    expect(m.text()).toContain('0/12')                                          // încă se comprimă
    await alegeSite(m, 2)
    compresie.res({ width: 100, height: 100, close() {} })                      // rezultatul întârziat vine pe lucrarea B
    await pauza(m, 30)
    expect(m.text()).toContain('0/12')                                          // B nu primește poza lui A
    await alegeSite(m, 1)
    expect(m.text()).toContain('0/12')                                          // nici A nu o mai are (a fost ales altceva între timp)
  })

  it('T3: textul scris se păstrează pe telefon la închiderea paginii și e reluat (cu notă) doar pe aceeași lucrare; dispare după salvarea confirmată', async () => {
    const storage = storageFals()
    ref.bd = bd({ pontaj: [{ site_id: 1, data: AZI, sudori: 1, lacatusi: 0, operatori: 0, soferi: 0, necalificati: 0, tesa: 0, altii: 0 }] })
    let m = await monteazaM(storage)
    await deschide(m, 1)
    await m.scrie(lucrari(m), 'săpătură 120 m, scris 10 minute')
    await pauza(m, 400)                                                        // întârzierea scurtă a scrierii
    expect(chei(storage)).toHaveLength(1)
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
    expect(lucrari(m).value).toBe('săpătură 120 m, scris 10 minute')          // de pe server, salvat
    expect(m.text()).not.toContain('Am reluat')
  })

  it('T3: ce se scrie cât serverul mai confirmă salvarea NU se pierde: rămâne ciornă, e spus, iar la redeschidere (raportul a fost salvat între timp) omul alege să o folosească (review r1 P1)', async () => {
    const storage = storageFals()
    ref.bd = bd({ pontaj: [{ site_id: 1, data: AZI, sudori: 1, lacatusi: 0, operatori: 0, soferi: 0, necalificati: 0, tesa: 0, altii: 0 }] })
    const poarta = amana(); ref.bd.st.poarta = poarta.p
    let m = await monteazaM(storage)
    await deschide(m, 1)
    await alegePoze(m, [poza('p1.jpg', 1), poza('p2.jpg', 2), poza('p3.jpg', 3), poza('p4.jpg', 4)])
    await m.scrie(lucrari(m), 'textul A')
    await m.apasa(butonTrimite(m))
    await m.pana(() => ref.bd.st.salvari.length === 1)                      // RPC-ul a plecat cu A, răspunsul încă nu a venit
    await m.scrie(lucrari(m), 'textul A și completarea B')                   // omul scrie mai departe
    poarta.res('')                                                            // confirmarea pentru A sosește imediat (ciorna cu B încă așteaptă să fie scrisă)
    await m.pana(() => !m.text().includes('Se trimite'))
    await pauza(m, 400)
    expect(ref.bd.st.salvari[0].p_antet.lucrari_efectuate).toBe('textul A')
    expect(chei(storage)).toHaveLength(1)                                      // B nu s-a pierdut
    expect(ciorna(storage).continut.lucrari).toBe('textul A și completarea B')
    expect(m.text()).toMatch(/NU a plecat/)
    expect(m.text()).toContain('Actualizează raportul')                      // poate trimite B pe loc
    curataTot()
    m = await monteazaM(storage)
    await deschide(m, 1)
    expect(lucrari(m).value).toBe('textul A')                                 // ce e salvat; ciorna e pe versiunea dinainte de salvare → omul alege
    expect(m.text()).toMatch(/raportul a fost salvat între timp/)
    await m.apasa(m.buton('Folosește ciorna'))
    expect(lucrari(m).value).toBe('textul A și completarea B')
    expect(m.text()).toMatch(/Am reluat ce scriseseși/)
    await trimite(m)
    expect(ref.bd.st.salvari).toHaveLength(2)
    expect(ref.bd.st.salvari[1]).toMatchObject({ p_versiune: 1 })              // pe versiunea de acum a raportului
    expect(ref.bd.st.salvari[1].p_antet.lucrari_efectuate).toBe('textul A și completarea B')
    expect(storage.length).toBe(0)
  })

  it('T3: ciorna făcută pe versiunea 3 NU se pune singură peste raportul salvat de un coleg (versiunea 4): omul vede ce e salvat și alege (verificarea 6.3 P1)', async () => {
    const storage = storageFals()
    ref.bd = bd({ rapoarte: { 1: RAPORT_A } })
    let m = await monteazaM(storage)
    await deschide(m, 1)
    await m.scrie(lucrari(m), 'TEXT SALVAT A + completarea mea')
    await pauza(m, 400)
    expect(ciorna(storage).versiune).toBe(3)
    curataTot()
    // colegul salvează versiunea 4 de pe alt telefon: alt text, alte cifre de personal
    ref.bd.st.rapoarte[1] = { ...RAPORT_A, lucrari_efectuate: 'TEXT COLEG', personal_snapshot: { sudori: 7, lacatusi: 1, total: 8 } }
    ref.bd.st.versiuni[1] = 4
    m = await monteazaM(storage)
    await deschide(m, 1)
    expect(lucrari(m).value).toBe('TEXT COLEG')                               // ce a salvat colegul, nu ciorna
    expect(sudori(m).value).toBe('7')
    expect(m.text()).toMatch(/raportul a fost salvat între timp/)
    expect(m.text()).not.toMatch(/Am reluat/)
    expect(chei(storage)).toHaveLength(1)                                      // ciorna nu e aruncată: omul decide
    await trimite(m)                                                          // trimite ce vede: nimic din ciornă nu pleacă pe nevăzute
    expect(ref.bd.st.salvari).toHaveLength(1)
    expect(ref.bd.st.salvari[0]).toMatchObject({ p_versiune: 4 })
    expect(ref.bd.st.salvari[0].p_antet).toMatchObject({ lucrari_efectuate: 'TEXT COLEG', personal_snapshot: expect.objectContaining({ sudori: 7 }) })
    expect(chei(storage)).toHaveLength(1)                                      // ciorna rămâne și după această salvare (nu e a ei)
    curataTot()
    m = await monteazaM(storage)
    await deschide(m, 1)
    await m.apasa(m.buton('Folosește ciorna'))                                // alegerea omului: textul lui peste al colegului, cifrele colegului rămân
    expect(lucrari(m).value).toBe('TEXT SALVAT A + completarea mea')
    expect(sudori(m).value).toBe('7')
    await trimite(m)
    expect(ref.bd.st.salvari[1]).toMatchObject({ p_versiune: 5 })
    expect(ref.bd.st.salvari[1].p_antet.lucrari_efectuate).toBe('TEXT SALVAT A + completarea mea')
    expect(storage.length).toBe(0)
  })

  it('„←” apăsat cât urcă pozele NU anulează raportul: salvarea merge până la capăt (o singură dată, cu toate pozele), iar la redeschidere raportul e salvat (verificarea 6.3 P1)', async () => {
    const storage = storageFals()
    ref.bd = bd({ pontaj: [{ site_id: 1, data: AZI, sudori: 1, lacatusi: 0, operatori: 0, soferi: 0, necalificati: 0, tesa: 0, altii: 0 }] })
    const urcare = amana(); ref.bd.st.poartaUrcare = urcare.p
    const m = await monteazaM(storage)
    await deschide(m, 1)
    await alegePoze(m, [poza('p1.jpg', 1), poza('p2.jpg', 2), poza('p3.jpg', 3), poza('p4.jpg', 4)])
    await m.scrie(lucrari(m), 'TEXT TRIMIS')
    await m.apasa(butonTrimite(m))
    await m.pana(() => ref.bd.st.urcari.length === 1)                       // prima poză urcă
    expect(m.text()).toMatch(/Se salvează raportul/)
    await m.apasa(m.butoane().find(b => b.textContent === '←'))            // omul revine în meniu
    expect(m.d.querySelector('select')).toBeFalsy()
    urcare.res()
    await m.pana(() => ref.bd.st.salvari.length === 1)                      // raportul pleacă totuși
    await m.pana(() => ref.bd.st.rapoarte[1]?.lucrari_efectuate === 'TEXT TRIMIS')
    expect(ref.bd.st.salvari[0].p_antet.poze).toHaveLength(4)
    expect(ref.bd.st.urcari).toHaveLength(4)
    await pauza(m, 100)
    expect(chei(storage)).toHaveLength(0)                                      // salvat identic → ciorna a dispărut
    await m.apasa(m.buton('lucrare'))                                       // redeschide: e salvat
    await m.pana(() => !!m.d.querySelector('select'))
    await alegeSite(m, 1)
    expect(lucrari(m).value).toBe('TEXT TRIMIS')
    expect(m.text()).toContain('Actualizează raportul')
    expect(ref.bd.st.salvari).toHaveLength(1)
  })

  it('T3: trimis TEXT NOU, revenit la textul vechi cât urcă pozele, ieșit după pornirea RPC-ului → revenirea e păstrată; la redeschidere omul o poate folosi (verificarea 6.3 P1)', async () => {
    const storage = storageFals()
    ref.bd = bd({ rapoarte: { 1: RAPORT_A } })                                 // serverul are „TEXT SALVAT A”
    const urcare = amana(), poarta = amana(); ref.bd.st.poartaUrcare = urcare.p; ref.bd.st.poarta = poarta.p
    let m = await monteazaM(storage)
    await deschide(m, 1)
    await alegePoze(m, [poza('p5.jpg', 5)])
    await m.scrie(lucrari(m), 'TEXT NOU')
    await m.apasa(butonTrimite(m))
    await m.pana(() => ref.bd.st.urcari.length === 1)                       // poza urcă (ținută)
    await m.scrie(lucrari(m), 'TEXT SALVAT A')                                // omul se răzgândește: înapoi la textul vechi
    await pauza(m, 400)
    expect(ciorna(storage).continut.lucrari).toBe('TEXT SALVAT A')            // revenirea e pe telefon (nu „nimic de păstrat”)
    urcare.res()
    await m.pana(() => ref.bd.st.salvari.length === 1)                      // RPC-ul a plecat cu TEXT NOU
    curataTot(); peTelefon(storage)                                           // omul iese din ecran (telefonul are un singur localStorage)
    poarta.res('')                                                            // confirmarea sosește în ecranul închis
    await new Promise(r => setTimeout(r, 80))
    expect(ref.bd.st.rapoarte[1].lucrari_efectuate).toBe('TEXT NOU')
    expect(chei(storage)).toHaveLength(1)                                      // ciorna X ≠ ce s-a salvat → rămâne
    expect(ciorna(storage).continut.lucrari).toBe('TEXT SALVAT A')
    m = await monteazaM(storage)
    await deschide(m, 1)
    expect(lucrari(m).value).toBe('TEXT NOU')                                 // ce e salvat
    expect(m.text()).toMatch(/raportul a fost salvat între timp/)
    await m.apasa(m.buton('Folosește ciorna'))
    expect(lucrari(m).value).toBe('TEXT SALVAT A')                            // ultima alegere a omului
  })

  it('T3: trimis A, modificat B, revenit la A, serverul REFUZĂ înainte de 300 ms → textul A rămâne pe telefon (nu e șters ca „egal cu ce s-a trimis”) (verificarea 6.3 P1)', async () => {
    const storage = storageFals()
    ref.bd = bd({ rapoarte: { 1: RAPORT_A } })
    const poarta = amana(); ref.bd.st.poarta = poarta.p
    const m = await monteazaM(storage)
    await deschide(m, 1)
    await m.scrie(lucrari(m), 'TEXT A')
    await pauza(m, 400)
    await m.apasa(butonTrimite(m))
    await m.pana(() => ref.bd.st.salvari.length === 1)
    await m.scrie(lucrari(m), 'TEXT B')
    await m.scrie(lucrari(m), 'TEXT A')                                       // înapoi la A, în mai puțin de 300 ms
    poarta.res('refuz')                                                       // refuzul vine înaintea scrierii programate
    await m.pana(() => !m.text().includes('Se trimite'))
    expect(m.text()).toMatch(/Eroare: refuzat de server/)
    await pauza(m, 400)
    expect(chei(storage)).toHaveLength(1)
    expect(ciorna(storage).continut.lucrari).toBe('TEXT A')                   // nimic pierdut; serverul are tot TEXT SALVAT A
    expect(ref.bd.st.rapoarte[1].lucrari_efectuate).toBe('TEXT SALVAT A')
    expect(lucrari(m).value).toBe('TEXT A')
  })

  it('T3: confirmarea dintr-o filă NU șterge ciorna scrisă de altă filă pentru aceeași lucrare și zi (verificarea 6.3 P1)', async () => {
    const storage = storageFals()
    ref.bd = bd({ rapoarte: { 1: RAPORT_A } })
    const poarta = amana(); ref.bd.st.poarta = poarta.p
    const m = await monteazaM(storage)
    await deschide(m, 1)
    await m.scrie(lucrari(m), 'TEXT A')
    await pauza(m, 400)
    await m.apasa(butonTrimite(m))
    await m.pana(() => ref.bd.st.salvari.length === 1)                      // fila 1 așteaptă confirmarea pentru A
    scrieCiorna(storage, cheiaCiorna(UID, 1, AZI), { lucrari: 'TEXT B', masini: '', probleme: 'PROBLEMA A', subcontractori: '', aprovizionare: '', planMaine: '', blocuri: [] }, 3)   // fila 2 scrie B
    poarta.res('')
    await m.pana(() => !m.text().includes('Se trimite'))
    expect(ref.bd.st.rapoarte[1].lucrari_efectuate).toBe('TEXT A')
    expect(chei(storage)).toHaveLength(1)
    expect(ciorna(storage).continut.lucrari).toBe('TEXT B')                   // B e tot acolo
    expect(m.text()).toMatch(/NU a plecat/)                                   // fila 1 e anunțată că pe telefon e altceva decât ce a salvat
  })

  it('T3: trimis TEXT NOU, revenit la textul vechi, ieșit și REDESCHIS înainte de confirmare → revenirea (egală cu ce e pe server) NU e aruncată; după confirmare omul o poate folosi (review r4 P1)', async () => {
    const storage = storageFals()
    ref.bd = bd({ rapoarte: { 1: RAPORT_A } })                                 // serverul are „TEXT SALVAT A”
    const poarta = amana(); ref.bd.st.poarta = poarta.p
    let m = await monteazaM(storage)
    await deschide(m, 1)
    await m.scrie(lucrari(m), 'TEXT NOU')
    await m.apasa(butonTrimite(m))
    await m.pana(() => ref.bd.st.salvari.length === 1)                      // RPC-ul a plecat cu TEXT NOU, răspunsul e ținut
    await m.scrie(lucrari(m), 'TEXT SALVAT A')                                // omul se răzgândește: înapoi la textul vechi
    await pauza(m, 400)
    expect(ciorna(storage).continut.lucrari).toBe('TEXT SALVAT A')
    await m.apasa(m.butoane().find(b => b.textContent === '←'))            // iese…
    await m.apasa(m.buton('lucrare'))                                       // …și redeschide înainte ca serverul să fi răspuns
    await m.pana(() => !!m.d.querySelector('select'))
    await alegeSite(m, 1)
    expect(lucrari(m).value).toBe('TEXT SALVAT A')                            // ce e (încă) pe server
    expect(m.text()).not.toMatch(/Am reluat|salvat între timp/)
    expect(chei(storage)).toHaveLength(1)                                      // identică cu serverul, dar NU e ștearsă: o salvare mai veche e încă în drum
    expect(ciorna(storage).continut.lucrari).toBe('TEXT SALVAT A')
    poarta.res('')                                                            // confirmarea pentru TEXT NOU sosește
    await m.pana(() => ref.bd.st.rapoarte[1].lucrari_efectuate === 'TEXT NOU')
    await pauza(m, 100)
    expect(chei(storage)).toHaveLength(1)                                      // revenirea e tot pe telefon
    expect(ciorna(storage).continut.lucrari).toBe('TEXT SALVAT A')
    expect(lucrari(m).value).toBe('TEXT SALVAT A')                            // ecranul redeschis nu e atins de confirmarea celui închis
    curataTot()
    m = await monteazaM(storage)
    await deschide(m, 1)
    expect(lucrari(m).value).toBe('TEXT NOU')                                 // ce e salvat acum
    expect(m.text()).toMatch(/raportul a fost salvat între timp/)             // ciorna e pe versiunea 3, raportul e la 4 → omul alege
    await m.apasa(m.buton('Folosește ciorna'))
    expect(lucrari(m).value).toBe('TEXT SALVAT A')                            // ultima alegere a omului
    await trimite(m)
    expect(ref.bd.st.salvari[1]).toMatchObject({ p_versiune: 4 })
    expect(ref.bd.st.rapoarte[1].lucrari_efectuate).toBe('TEXT SALVAT A')
    expect(storage.length).toBe(0)
  })

  it('T3: textul A încă neajuns pe telefon (întârzierea de 300 ms) la apăsare → confirmarea NU îl scrie peste ciorna B a altei file și nu o șterge (review r4 P1)', async () => {
    const storage = storageFals()
    ref.bd = bd({ rapoarte: { 1: RAPORT_A } })
    const poarta = amana(); ref.bd.st.poarta = poarta.p
    const m = await monteazaM(storage)
    await deschide(m, 1)
    await m.scrie(lucrari(m), 'TEXT A')
    await m.apasa(butonTrimite(m))                                           // sub 300 ms de la tastare: A nu era încă scris pe telefon
    await m.pana(() => ref.bd.st.salvari.length === 1)
    expect(ciorna(storage).continut.lucrari).toBe('TEXT A')                   // la apăsare, A e pus pe telefon pe loc
    scrieCiorna(storage, cheiaCiorna(UID, 1, AZI), { lucrari: 'TEXT B', masini: '', probleme: 'PROBLEMA A', subcontractori: '', aprovizionare: '', planMaine: '', blocuri: [] }, 3)   // fila 2 scrie B
    poarta.res('')
    await m.pana(() => !m.text().includes('Se trimite'))
    await pauza(m, 400)
    expect(ref.bd.st.rapoarte[1].lucrari_efectuate).toBe('TEXT A')
    expect(chei(storage)).toHaveLength(1)
    expect(ciorna(storage).continut.lucrari).toBe('TEXT B')                   // B nu e acoperit de A și nu e șters
    expect(m.text()).toMatch(/NU a plecat/)
  })

  it('T3: ciorna pe altă versiune, lăsată nerezolvată: ce se tastează între timp NU o înlocuiește; la redeschidere tot ea așteaptă alegerea (review r4 P1)', async () => {
    const storage = storageFals()
    ref.bd = bd({ rapoarte: { 1: RAPORT_A } })
    ref.bd.st.versiuni[1] = 4                                                 // raportul e la versiunea 4; ciorna V e de pe versiunea 3
    scrieCiorna(storage, cheiaCiorna(UID, 1, AZI), { lucrari: 'TEXT V', masini: '', probleme: 'PROBLEMA A', subcontractori: '', aprovizionare: '', planMaine: '', blocuri: [] }, 3)
    let m = await monteazaM(storage)
    await deschide(m, 1)
    expect(m.text()).toMatch(/raportul a fost salvat între timp/)
    await m.scrie(lucrari(m), 'TEXT B')                                       // tastează fără să aleagă
    await pauza(m, 400)
    expect(ciorna(storage)).toMatchObject({ versiune: 3, continut: expect.objectContaining({ lucrari: 'TEXT V' }) })   // V e neatinsă
    await m.scrie(lucrari(m), 'TEXT SALVAT A')                                // înapoi la ce e salvat
    await pauza(m, 400)
    expect(ciorna(storage).continut.lucrari).toBe('TEXT V')
    expect(m.text()).toMatch(/în locul celor salvate/)                        // i se spune că ciorna ÎNLOCUIEȘTE textele, nu le îmbină
    curataTot()
    m = await monteazaM(storage)
    await deschide(m, 1)
    expect(lucrari(m).value).toBe('TEXT SALVAT A')                            // ce e salvat, nu B
    expect(m.text()).toMatch(/raportul a fost salvat între timp/)             // tot V își așteaptă omul
    await m.apasa(m.buton('Folosește ciorna'))
    expect(lucrari(m).value).toBe('TEXT V')
    await trimite(m)
    expect(ref.bd.st.salvari[0]).toMatchObject({ p_versiune: 4 })
    expect(ref.bd.st.rapoarte[1].lucrari_efectuate).toBe('TEXT V')
    expect(storage.length).toBe(0)
  })

  it('confirmarea pierdută după ce serverul a scris: reluarea aceleiași intenții NU scrie a doua oară; nimeni între timp → continuă ca o salvare reușită (ciorna dispare)', async () => {
    const storage = storageFals()
    ref.bd = bd({ rapoarte: { 1: RAPORT_A } })
    const poarta = amana(); ref.bd.st.poarta = poarta.p
    const m = await monteazaM(storage)
    await deschide(m, 1)
    await m.scrie(lucrari(m), 'TEXT NOU')
    await m.apasa(butonTrimite(m))
    await m.pana(() => ref.bd.st.salvari.length === 1)
    poarta.res('pierdut')                                                     // scris pe server (versiunea 4), răspunsul nu ajunge
    await m.pana(() => !m.text().includes('Se trimite'))
    expect(m.text()).toMatch(/Eroare: .*Failed to fetch/)
    expect(ref.bd.st.rapoarte[1].lucrari_efectuate).toBe('TEXT NOU')
    expect(ciorna(storage).continut.lucrari).toBe('TEXT NOU')                 // textul e pe telefon până la o confirmare
    await trimite(m)                                                          // omul apasă din nou
    expect(ref.bd.st.salvari).toHaveLength(2)
    expect(ref.bd.st.salvari[1].p_cheie).toBe(ref.bd.st.salvari[0].p_cheie)   // aceeași intenție (L05)
    expect(ref.bd.st.versiuni[1]).toBe(4)                                     // o singură scriere pe server
    expect(m.text()).toMatch(/Raportul .*actualizat|salvat/)
    expect(m.text()).not.toMatch(/Eroare/)
    expect(storage.length).toBe(0)                                            // confirmat identic → ciorna a dispărut
  })

  // confirmarea pierdută (scris pe server, răspunsul nu a ajuns), apoi un coleg salvează versiunea 5; omul apasă din nou
  const pierdutaApoiColeg = async (m) => {
    await m.scrie(lucrari(m), 'TEXT NOU')
    const poarta = amana(); ref.bd.st.poarta = poarta.p
    await m.apasa(butonTrimite(m))
    await m.pana(() => ref.bd.st.salvari.length === 1)
    poarta.res('pierdut')
    await m.pana(() => !m.text().includes('Se trimite'))
    ref.bd.st.rapoarte[1] = { ...ref.bd.st.rapoarte[1], lucrari_efectuate: 'TEXT COLEG' }; ref.bd.st.versiuni[1] = 5
  }

  it('confirmarea pierdută, apoi un coleg salvează: reluarea nu scrie peste ce a salvat el, reîncarcă ce e salvat și SPUNE (mesajul nu e înghițit de reîncărcare)', async () => {
    const storage = storageFals()
    ref.bd = bd({ rapoarte: { 1: RAPORT_A } })
    const m = await monteazaM(storage)
    await deschide(m, 1)
    await pierdutaApoiColeg(m)
    await trimite(m)
    expect(ref.bd.st.salvari).toHaveLength(2)
    expect(ref.bd.st.salvari[1].p_cheie).toBe(ref.bd.st.salvari[0].p_cheie)
    expect(ref.bd.st.rapoarte[1].lucrari_efectuate).toBe('TEXT COLEG')        // nimic scris peste coleg
    await m.pana(() => lucrari(m)?.value === 'TEXT COLEG')                    // reîncărcat ce e salvat
    expect(m.text()).toMatch(/Salvarea fusese deja înregistrată, dar între timp altcineva a modificat raportul\. L-am reîncărcat/)
    expect(m.text()).not.toMatch(/recitirea lui NU a mers/)                   // recitirea reușită a unui raport existent NU e raportată ca eșec (review r6)
    expect(m.text()).toMatch(/raportul a fost salvat între timp/)             // ciorna TEXT NOU (versiunea 3) așteaptă alegerea omului
  })

  it('confirmarea pierdută, coleg între timp, omul IESE din ecran cât serverul răspunde la reluare → ecranul închis NU mai e reîncărcat (review r4 P2)', async () => {
    const storage = storageFals()
    ref.bd = bd({ rapoarte: { 1: RAPORT_A } })
    const m = await monteazaM(storage)
    await deschide(m, 1)
    await pierdutaApoiColeg(m)
    const poarta = amana(); ref.bd.st.poarta = poarta.p
    await m.apasa(butonTrimite(m))
    await m.pana(() => ref.bd.st.salvari.length === 2)
    await m.apasa(m.butoane().find(b => b.textContent === '←'))            // iese cât serverul răspunde
    const citiri = ref.bd.st.citiri
    poarta.res('')
    await pauza(m, 100)
    expect(ref.bd.st.citiri).toBe(citiri)                                     // nicio reîncărcare în ecranul închis
    expect(ref.bd.st.rapoarte[1].lucrari_efectuate).toBe('TEXT COLEG')
  })

  it('confirmarea pierdută, coleg între timp, iar RECITIREA raportului pică (răspuns cu eroare) → mesajul NU pretinde „L-am reîncărcat”, cere alegerea din nou a datei; salvarea rămâne blocată (review r5 P2)', async () => {
    const storage = storageFals()
    ref.bd = bd({ rapoarte: { 1: RAPORT_A } })
    const m = await monteazaM(storage)
    await deschide(m, 1)
    await pierdutaApoiColeg(m)
    ref.bd.st.eroriCitire.push('eroare')
    await trimite(m)
    expect(ref.bd.st.rapoarte[1].lucrari_efectuate).toBe('TEXT COLEG')
    expect(m.text()).not.toContain('Se încarcă datele')
    expect(m.text()).toMatch(/recitirea lui NU a mers\. Alege din nou data/)
    expect(m.text()).not.toMatch(/L-am reîncărcat/)
    await trimite(m)                                                          // fără versiune citită, nu se poate salva (L18)
    expect(ref.bd.st.salvari).toHaveLength(2)
    expect(m.text()).toMatch(/nu s-a putut citi — alege din nou data|încă se încarcă — așteaptă o clipă/)   // blocat: nimic nu pleacă orbește
  })

  it('confirmarea pierdută, coleg între timp, iar RECITIREA aruncă o excepție → ecranul NU rămâne pe „Se încarcă”, mesajul apare (review r5 P2)', async () => {
    const storage = storageFals()
    ref.bd = bd({ rapoarte: { 1: RAPORT_A } })
    const m = await monteazaM(storage)
    await deschide(m, 1)
    await pierdutaApoiColeg(m)
    ref.bd.st.eroriCitire.push('exceptie')
    await trimite(m)
    await pauza(m, 50)
    expect(m.text()).not.toContain('Se încarcă datele')
    expect(m.text()).toMatch(/recitirea lui NU a mers/)
    await trimite(m)                                                          // nici după excepție nu se salvează orbește
    expect(ref.bd.st.salvari).toHaveLength(2)
    expect(m.text()).toMatch(/nu s-a putut citi — alege din nou data|încă se încarcă — așteaptă o clipă/)   // blocat: nimic nu pleacă orbește
  })

  it('N2: previzualizarea unei poze salvate pică la ÎNCĂRCAREA imaginii (URL semnat bun, imagine indisponibilă) → poza rămâne în raport, cu locul ei marcat', async () => {
    ref.bd = bd({ rapoarte: { 1: RAPORT_A } })
    const m = await monteazaM()
    await deschide(m, 1)
    expect(m.d.querySelectorAll('img').length).toBe(4)
    await m.act(async () => { m.d.querySelectorAll('img')[1].dispatchEvent(new m.j.window.Event('error')) })
    expect(m.d.querySelectorAll('img').length).toBe(3)
    expect(m.text()).toContain('previzualizarea nu s-a încărcat')
    expect(m.text()).toContain('4/12')
    await trimite(m)
    expect(ref.bd.st.salvari[0].p_antet.poze).toEqual(RAPORT_A.poze)
  })

  it('T3: ciorna NU readuce personalul: făcută când pontajul era gol (0 oameni), la reluare cifrele vin din pontajul de ACUM (5), textul din ciornă (verificarea 6.3 P1)', async () => {
    const storage = storageFals()
    ref.bd = bd()
    let m = await monteazaM(storage)
    await deschide(m, 1)
    expect(m.text()).toContain('Niciun pontaj pe această zi')
    expect(sudori(m).value).toBe('0')
    await m.scrie(lucrari(m), 'început devreme')
    await pauza(m, 400)
    curataTot()
    ref.bd.st.t.v_pontaj_personal_santier.push({ site_id: 1, data: AZI, sudori: 5, lacatusi: 0, operatori: 0, soferi: 0, necalificati: 0, tesa: 0, altii: 0 })   // între timp s-a făcut pontajul
    m = await monteazaM(storage)
    await deschide(m, 1)
    expect(lucrari(m).value).toBe('început devreme')
    expect(m.text()).toMatch(/Am reluat ce scriseseși/)
    expect(sudori(m).value).toBe('5')                                         // pontajul de acum, nu „0” din ciornă
    expect(m.text()).not.toContain('Niciun pontaj')
    expect(m.text()).toMatch(/Lipsesc 4 poze/)                                // cu 5 oameni, minimul de poze se cere
  })

  it('după salvare: utilajele / pozele schimbate cât serverul confirma NU trec drept salvate — mesaj, butonul de actualizare rămâne, fără întoarcere automată (verificarea 6.3 P2)', async () => {
    ref.bd = bd({ rapoarte: { 1: RAPORT_A } })
    const poarta = amana(); ref.bd.st.poarta = poarta.p
    const m = await monteazaM()
    await deschide(m, 1)
    await m.apasa(butonTrimite(m))
    await m.pana(() => ref.bd.st.salvari.length === 1)
    await m.apasa(m.buton('Adaugă utilaj / mașină manual'))                 // schimbare care nu intră în ciornă
    poarta.res('')
    await m.pana(() => !m.text().includes('Se trimite'))
    expect(m.text()).toMatch(/NU a plecat/)
    expect(m.text()).toContain('Actualizează raportul')
    await pauza(m, 1500)
    expect(m.d.querySelector('select')).toBeTruthy()                          // fără întoarcere automată în meniu
    expect(ref.bd.st.salvari[0].p_antet.utilaje_snapshot).toEqual([])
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
    expect(sudori(m).value).toBe('5')
    curataTot()
    ref.bd = bd({ pontaj: [rand(ieri, 5), rand(AZI, 3)] })
    m = await monteazaM()
    await deschide(m, 1)
    expect(m.text()).not.toMatch(/IERI|nu s-a putut citi/)
    expect(sudori(m).value).toBe('3')
    curataTot()
    ref.bd = bd({ pontaj: [rand(ieri, 5)], eroriPontaj: [{ message: 'timeout' }] })
    m = await monteazaM()
    await deschide(m, 1)
    expect(m.text()).toContain('Pontajul nu s-a putut citi')
    expect(m.text()).not.toContain('IERI')
    expect(sudori(m).value).toBe('0')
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
