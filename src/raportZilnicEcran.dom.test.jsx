// Test de ecran (jsdom + react-dom) pentru reparațiile din auditul de teren (26.12.2026) pe ecranul REAL /m → „Raport lucrare”
// (AppMobilManageri → RaportZilnic), livrarea B (reluarea PR #1531 peste tichetele de pe server, 20270323a): N2 pozele salvate nu dispar din
// raport când previzualizarea pică; T2 pozele care nu urcă opresc salvarea, omul află câte au rămas, se reiau pe aceeași cale; T10 textele /
// pozele nu rămân de la altă lucrare; T3 ciorna pe telefon (regula simplă din src/raportCiorna.js, cheie cont + lucrare + zi, ciornele altui
// cont nu se văd); „←” cât se salvează; T7 personalul „de ieri” e spus; T8 ziua în ora României; T6 „Cerere transport” duce la fila
// transporturilor. Clientul Supabase e FALS: tabele în memorie; raportul salvat ține versiunea și REFUZĂ a doua salvare pornită din aceeași
// versiune (ca SQL-ul real), recunoaște cheia unei intenții deja înregistrate și poate „pierde” confirmarea după scriere; funcția de tichete
// (fn_raport_zilnic_tichete) răspunde ca serverul, iar recitirea raportului dă versiunea salvată; Storage cu erori și întârzieri injectate.
// localStorage-ul e fals și se păstrează între montări (ca pe telefon). Așteptările vin din regula de business, nu din cod (L25); pe codul
// de pe main dinaintea livrării fiecare test pică, în afară de T8 și T10 (deja pe main prin #1539, păstrate ca plasă). Fără jsdom suita PICĂ.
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
vi.mock('./portal/portalClient.js', async orig => ({ ...(await orig()), creeazaClientPortalErp: () => { throw new Error('fără portal în acest test') } }))
vi.mock('./Meteo.jsx', () => ({ MeteoBadge: () => null }))
vi.mock('./MeteoZiXweather.jsx', () => ({ default: () => null }))
import AppMobilManageri from './AppMobilManageri.jsx'

const UID = '00000000-0000-4000-8000-000000000800'
const ALT_UID = '00000000-0000-4000-8000-000000000801'
// ziua României (ecranul lucrează în Europe/Bucharest, nu în UTC): după 00:00 ora României data UTC e încă ziua de ieri
const ziBuc = (ms = Date.now()) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Bucharest', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(ms))
const AZI = ziBuc()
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
 * deja înregistrată = nimic scris, răspuns `duplicat: true` cu versiunea produsă atunci și cea de acum; `poarta` ține răspunsul unei salvări
 * (eliberat de test: '' = confirmare, 'eroare' = rețea — nimic scris, 'pierdut' = SCRIS, dar confirmarea nu ajunge la telefon, 'refuz' =
 * refuz cu cod SQL); `poartaUrcare` ține urcările pozelor până o eliberează testul. Tichetele (20270323a): răspuns „nimic de deschis” pe
 * raportul salvat; recitirea rândului (rapoarte_zilnice) dă versiunea salvată de acum.
 */
function bd({ rapoarte = {}, pontaj = [], eroriPontaj = [], semnatePicate = [], urcari = [], sites = [{ id: 1, name: 'Lucrare A' }, { id: 2, name: 'Lucrare B' }] } = {}) {
  const t = {
    profiles: [{ id: UID, name: 'TEST MP', role: 'manager', is_owner: false }, { id: ALT_UID, name: 'TEST MP2', role: 'manager', is_owner: false }],
    profile_sites: sites.map(s => ({ profile_id: UID, site_id: s.id, sites: { id: s.id, name: s.name } })),
    sites: sites.map(s => ({ ...s, proiect_id: null, adresa: null, active: true })),
    v_pontaj_personal_santier: pontaj, v_active_santier_recent: [], logistica_active: [],
  }
  const st = { t, cereri: [], salvari: [], tichete: [], urcari: [], urcate: new Set(), eroriPontaj: [...eroriPontaj], raspUrcari: [...urcari], poarta: null, poartaUrcare: null, citiri: 0, chei: {},
    authCb: null, sesiune: UID, rapoarte: Object.fromEntries(Object.entries(rapoarte).map(([k, v]) => [k, { ...v }])), versiuni: Object.fromEntries(Object.keys(rapoarte).map(k => [k, 3])) }
  // rândurile rapoarte_zilnice (recitirea de după tichete, raportul anterior) din rapoartele ținute de server, cu versiunea de acum
  const randuriRapoarte = () => Object.entries(st.rapoarte).map(([s, r]) => ({ ...r, site_id: Number(s), data: AZI, versiune_salvare: st.versiuni[s] || 0 }))
  const executa = (tabel, f) => {
    st.cereri.push(`${tabel}:${f.op}`)
    if (tabel === 'v_pontaj_personal_santier' && st.eroriPontaj.length) { const e = st.eroriPontaj.shift(); if (e) return { data: null, error: e, status: 500 } }
    if (f.op !== 'select') return { data: null, error: { message: 'scriere directă neașteptată în test: ' + tabel, code: '42501' }, status: 403 }
    const randuri = tabel === 'rapoarte_zilnice' ? randuriRapoarte() : (t[tabel] ||= [])
    let r = randuri.filter(x => f.filt.every(p => p(x)))
    if (f.ord) r = [...r].sort((a, b) => (a[f.ord[0]] > b[f.ord[0]] ? 1 : a[f.ord[0]] < b[f.ord[0]] ? -1 : 0) * (f.ord[1] ? 1 : -1))
    if (f.lim != null) r = r.slice(0, f.lim)
    return { data: f.unul ? (r[0] ? { ...r[0] } : null) : r.map(x => ({ ...x })), error: null, status: 200 }
  }
  const client = {
    auth: {
      // sesiunea citită ACUM (st.sesiune): testul o poate schimba înaintea evenimentului onAuthStateChange (care poate întârzia)
      getSession: async () => ({ data: { session: st.sesiune ? { access_token: 'token-test', user: { id: st.sesiune, email: 'mp@gazpet.ro' } } : null }, error: null }),
      getUser: async () => ({ data: { user: { id: UID, email: 'mp@gazpet.ro' } }, error: null }),
      onAuthStateChange: cb => { st.authCb = cb; return { data: { subscription: { unsubscribe() {} } } } },
    },
    from: tabel => {
      const f = { op: 'select', filt: [], ord: null, lim: null, unul: false }
      const q = {
        select: () => q, insert: () => { f.op = 'insert'; return q }, update: () => { f.op = 'update'; return q },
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
      st.cereri.push('rpc:' + fn)
      if (fn === 'fn_raport_zilnic_citeste') {
        st.citiri++
        const r = args.p_data === AZI ? st.rapoarte[args.p_site] || null : null
        return { data: { versiune: r ? st.versiuni[args.p_site] || 0 : 0, linii: [], raport: r ? { ...r } : null, distributie: [] }, error: null }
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
      if (fn === 'fn_raport_zilnic_tichete') {
        st.tichete.push(args)
        return { data: { ok: true, raport_id: args.p_raport_id, zi: 'azi', avarii: [], manuale: [], aprovizionare: { stare: 'fara' } }, error: null }
      }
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
const Unde = { cale: null }
function Urmaritor() { const l = useLocation(); Unde.cale = l.pathname + l.search; return null }
const monteazaM = async (storage) => {
  if (storage) peTelefon(storage)
  const m = await monteaza(<MemoryRouter initialEntries={['/m']}><Urmaritor /><Routes><Route path="*" element={<AppMobilManageri authProfile={PROFIL} authGata />} /></Routes></MemoryRouter>)
  if (storage) Object.defineProperty(m.j.window, 'localStorage', { value: storage, configurable: true })
  return m
}
const deschide = async (m, site) => {
  await m.apasa(m.buton('lucrare'))
  await m.pana(() => !!m.d.querySelector('select'))
  if (site) await alegeSite(m, site)
}
// butonul de jos: „Trimite raportul” / „Actualizează raportul” / „📷 Lipsesc N poze” / după salvare „Înapoi la meniu (raportul e salvat)”
const RE_BUTON = /Trimite raportul|Actualizează raportul|Lipsesc \d+ poz|Înapoi la meniu \(raportul e salvat\)/
// fereastra de confirmare a browserului (schimbarea lucrării cu modificări nesalvate): în acest fișier omul răspunde „OK” (ciorna păstrează textul)
const alegeSite = async (m, site) => { m.j.window.confirm = () => true; await m.scrie(m.d.querySelector('select'), String(site)); await m.pana(() => RE_BUTON.test(m.text())) }
const lucrari = m => m.d.querySelector('textarea[placeholder="Ce s-a lucrat azi…"]')
const sudori = m => m.d.querySelector('input[type="number"]')
const butonTrimite = m => { const b = m.butoane().find(x => /Trimite raportul|Actualizează raportul|Lipsesc \d+ poz/.test(x.textContent)); if (!b) throw new Error('nu găsesc butonul de trimitere'); return b }
const trimite = async m => { await m.apasa(butonTrimite(m)); await m.pana(() => !m.text().includes('Se trimite')) }
const poza = (n, i) => ({ name: n, type: 'image/jpeg', size: 1000 + i, lastModified: 1700000000000 + i })
const alegePoze = async (m, fisiere) => {
  const el = m.d.querySelector('input[type="file"][multiple]')
  Object.defineProperty(el, 'files', { value: fisiere, configurable: true })
  await m.act(async () => { el.dispatchEvent(new m.j.window.Event('change', { bubbles: true })) })
  await m.asteapta(12)
}
const pauza = async (m, ms) => { await new Promise(r => setTimeout(r, ms)); await m.asteapta() }
// alt cont în sesiune (altă filă): sesiunea citită se schimbă; evenimentul onAuthStateChange vine imediat sau deloc (întârziat)
const schimbaCont = async (m, uid, { eveniment = true } = {}) => {
  ref.bd.st.sesiune = uid
  if (eveniment) await m.act(async () => { ref.bd.st.authCb('SIGNED_IN', uid ? { user: { id: uid } } : null) })
  await m.asteapta()
}
const RE_CONT_SCHIMBAT = /Contul cu care ești conectat s-a schimbat/
const chei = (storage, prefix = 'rz_ciorna|') => [...storage._m.keys()].filter(k => k.startsWith(prefix))
const ciorna = storage => JSON.parse(storage.getItem(chei(storage)[0]))
// ecranul citește localStorage din fereastra globală (window); același obiect și după închiderea paginii (telefonul are unul singur)
function peTelefon(storage) { Object.defineProperty(globalThis.window, 'localStorage', { value: storage, configurable: true }) }
const urlVechi = { c: globalThis.URL.createObjectURL, r: globalThis.URL.revokeObjectURL }
globalThis.URL.createObjectURL = () => 'blob:test'; globalThis.URL.revokeObjectURL = () => {}
afterEach(() => { curataTot(); ref.bd = null; vi.useRealTimers(); delete globalThis.createImageBitmap })
const dupaTot = () => { globalThis.URL.createObjectURL = urlVechi.c; globalThis.URL.revokeObjectURL = urlVechi.r }
const PONTAJ_1 = [{ site_id: 1, data: AZI, sudori: 1, lacatusi: 0, operatori: 0, soferi: 0, necalificati: 0, tesa: 0, altii: 0 }]
const PATRU_POZE = [poza('p1.jpg', 1), poza('p2.jpg', 2), poza('p3.jpg', 3), poza('p4.jpg', 4)]

domObligatoriu('/m raport zilnic: reparațiile din auditul de teren (26.12.2026), livrarea B', () => {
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

  it('N2: previzualizarea pică la ÎNCĂRCAREA imaginii (URL semnat bun, imagine indisponibilă) → poza rămâne în raport, cu locul ei marcat', async () => {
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

  it('T2: o poză nu urcă → raportul NU se salvează, omul află câte au rămas; a doua apăsare urcă DOAR poza rămasă (aceeași cale), apoi salvează cu toate', async () => {
    ref.bd = bd({ pontaj: [{ ...PONTAJ_1[0], sudori: 2 }], urcari: [null, { error: RETEA }, null, null] })
    const m = await monteazaM()
    await deschide(m, 1)
    await alegePoze(m, PATRU_POZE)
    expect(m.text()).toContain('4/12')
    await trimite(m)
    expect(ref.bd.st.salvari).toHaveLength(0)
    expect(m.text()).toMatch(/1 din 4 poze noi nu au urcat \(„p2\.jpg”/)
    expect(m.text()).toContain('Raportul NU s-a salvat')
    expect(m.text()).not.toMatch(/succes|Raportul e salvat/)
    expect(ref.bd.st.urcari.map(u => u.nume)).toEqual(['p1.jpg', 'p2.jpg', 'p3.jpg', 'p4.jpg'])   // toate s-au încercat (nu doar până la prima picată)
    const caleP2 = ref.bd.st.urcari[1].path
    await trimite(m)
    expect(ref.bd.st.urcari.map(u => u.nume)).toEqual(['p1.jpg', 'p2.jpg', 'p3.jpg', 'p4.jpg', 'p2.jpg'])   // doar cea picată, din nou
    expect(ref.bd.st.urcari[4].path).toBe(caleP2)                                                        // pe aceeași cale (L05)
    expect(ref.bd.st.salvari).toHaveLength(1)
    expect(ref.bd.st.salvari[0].p_antet.poze).toHaveLength(4)
    expect(new Set(ref.bd.st.salvari[0].p_antet.poze)).toEqual(ref.bd.st.urcate)
  })

  it('T2: două poze pică (una cu excepție de rețea) → „2 din 4”, cu numele lor; nimic salvat', async () => {
    ref.bd = bd({ pontaj: [{ ...PONTAJ_1[0], sudori: 2 }], urcari: [null, { error: RETEA }, null, null] })
    const upload = ref.bd.client.storage.from().upload
    ref.bd.client.storage.from = () => ({ createSignedUrl: async () => ({ data: null, error: null }),
      upload: async (path, f) => { if (f.name === 'p4.jpg') { ref.bd.st.urcari.push({ path, nume: f.name }); throw new TypeError('Failed to fetch') } return upload(path, f) } })
    const m = await monteazaM()
    await deschide(m, 1)
    await alegePoze(m, PATRU_POZE)
    await trimite(m)
    expect(ref.bd.st.salvari).toHaveLength(0)
    expect(m.text()).toMatch(/2 din 4 poze noi nu au urcat \(„p2\.jpg”, „p4\.jpg”/)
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
    expect(ref.bd.st.urcari.map(u => u.path)).toEqual([ref.bd.st.urcari[0].path, ref.bd.st.urcari[0].path])   // reluarea pe aceeași cale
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
    ref.bd = bd({ pontaj: PONTAJ_1 })
    let m = await monteazaM(storage)
    await deschide(m, 1)
    await m.scrie(lucrari(m), 'săpătură 120 m, scris 10 minute')
    await pauza(m, 400)                                                        // întârzierea scurtă a scrierii
    expect(chei(storage)).toEqual([cheiaCiorna(UID, 1, AZI)])                 // cheia = cont + lucrare + zi
    curataTot()                                                               // camera închide browserul
    m = await monteazaM(storage)
    await deschide(m, 2)                                                      // altă lucrare: nimic din A
    expect(lucrari(m).value).toBe('')
    expect(m.text()).not.toContain('Am reluat')
    await alegeSite(m, 1)
    expect(lucrari(m).value).toBe('săpătură 120 m, scris 10 minute')
    expect(m.text()).toMatch(/Am reluat ce scriseseși la \d\d:\d\d/)
    // omul completează și trimite: ciorna dispare după confirmarea serverului
    await alegePoze(m, PATRU_POZE)
    await trimite(m)
    expect(ref.bd.st.salvari[0].p_antet.lucrari_efectuate).toBe('săpătură 120 m, scris 10 minute')
    expect(m.text()).toContain('Raport trimis cu succes')
    expect(storage.length).toBe(0)
    curataTot()
    m = await monteazaM(storage)
    await deschide(m, 1)
    expect(lucrari(m).value).toBe('săpătură 120 m, scris 10 minute')          // de pe server, salvat
    expect(m.text()).not.toContain('Am reluat')
  })

  it('T3 / r1 P1: ciornele ALTUI cont nu se văd; alt cont în sesiune cât formularul e deschis → formularul se ÎNCHIDE (text, poze, trimitere), ultimul text rămâne pe cheia primului cont', async () => {
    const storage = storageFals()
    // pe telefon: ciorna altui cont pe aceeași lucrare și zi + ciorna contului curent pe lucrarea 2
    scrieCiorna(storage, cheiaCiorna(ALT_UID, 1, AZI), { lucrari: 'TEXTUL ALTUI CONT' }, 0)
    scrieCiorna(storage, cheiaCiorna(UID, 2, AZI), { lucrari: 'TEXTUL MEU PE B' }, 0)
    ref.bd = bd()
    const m = await monteazaM(storage)
    await deschide(m, 1)
    expect(lucrari(m).value).toBe('')                                         // ciorna altui cont nu apare
    expect(m.text()).not.toContain('Am reluat')
    await alegeSite(m, 2)
    expect(lucrari(m).value).toBe('TEXTUL MEU PE B')                          // a mea, da
    await alegePoze(m, [poza('a-mea.jpg', 1)])
    await m.scrie(lucrari(m), 'TEXTUL MEU PE B + completare')                // încă în așteptare (sub 300 ms)
    // alt cont se conectează în altă filă (evenimentul sesiunii): formularul primului cont nu mai rămâne pe ecran
    await schimbaCont(m, ALT_UID)
    expect(m.text()).toMatch(RE_CONT_SCHIMBAT)
    expect(lucrari(m)).toBeFalsy()
    expect(m.d.querySelector('select')).toBeFalsy()
    expect(m.d.querySelector('input[type="file"]')).toBeFalsy()
    expect(m.text()).not.toMatch(/TEXTUL MEU|a-mea|Trimite raportul|Actualizează raportul|Lipsesc/)
    expect(m.butoane().some(b => /Trimite|Actualizează|Lipsesc/.test(b.textContent))).toBe(false)
    expect(m.buton('Redeschide pagina')).toBeTruthy()
    // ce scrisese primul cont rămâne pe cheia LUI (ultima variantă); pe cheia contului nou nu apare nimic
    expect(JSON.parse(storage.getItem(cheiaCiorna(UID, 2, AZI))).continut.lucrari).toBe('TEXTUL MEU PE B + completare')
    await pauza(m, 400)
    expect(chei(storage).sort()).toEqual([cheiaCiorna(ALT_UID, 1, AZI), cheiaCiorna(UID, 2, AZI)].sort())
    // înapoi pe primul cont (A → B → A): formularul rămâne închis (nimic din ce era deschis nu reapare singur); se lucrează după redeschidere
    await schimbaCont(m, UID)
    expect(m.text()).toMatch(RE_CONT_SCHIMBAT)
    expect(lucrari(m)).toBeFalsy()
    expect(ref.bd.st.salvari).toHaveLength(0)
    expect(ref.bd.st.urcari).toHaveLength(0)
  })

  it('r1 P1: alt cont cât URCĂ pozele (salvare pornită sub primul cont) → nicio altă poză, nicio salvare, niciun tichet; formularul se închide', async () => {
    const storage = storageFals()
    ref.bd = bd({ pontaj: PONTAJ_1 })
    const urcare = amana(); ref.bd.st.poartaUrcare = urcare.p
    const m = await monteazaM(storage)
    await deschide(m, 1)
    await alegePoze(m, PATRU_POZE)
    await m.scrie(lucrari(m), 'TEXTUL CONTULUI A')
    await m.apasa(butonTrimite(m))
    await m.pana(() => ref.bd.st.urcari.length === 1)                       // prima poză e pe drum
    await schimbaCont(m, ALT_UID)
    urcare.res()
    await pauza(m, 150)
    expect(ref.bd.st.urcari).toHaveLength(1)                                   // restul pozelor NU mai pleacă sub contul nou
    expect(ref.bd.st.salvari).toHaveLength(0)
    expect(ref.bd.st.tichete).toHaveLength(0)
    expect(m.text()).toMatch(RE_CONT_SCHIMBAT)
    expect(JSON.parse(storage.getItem(cheiaCiorna(UID, 1, AZI))).continut.lucrari).toBe('TEXTUL CONTULUI A')   // textul lui rămâne pe telefon
  })

  it('r1 P1: sesiunea trece pe alt cont în timpul ULTIMEI poze, evenimentul întârzie → verificarea de după poze oprește salvarea', async () => {
    ref.bd = bd({ pontaj: PONTAJ_1 })
    const upload = ref.bd.client.storage.from().upload
    ref.bd.client.storage.from = () => ({ createSignedUrl: async () => ({ data: null, error: null }),
      upload: async (path, f) => { const r = await upload(path, f); if (f.name === 'p4.jpg') ref.bd.st.sesiune = ALT_UID; return r } })
    const m = await monteazaM()
    await deschide(m, 1)
    await alegePoze(m, PATRU_POZE)
    await m.scrie(lucrari(m), 'TEXT A')
    await trimite(m)
    expect(ref.bd.st.urcari).toHaveLength(4)
    expect(ref.bd.st.salvari).toHaveLength(0)                                  // nimic salvat sub contul nou
    expect(ref.bd.st.tichete).toHaveLength(0)
    expect(m.text()).toMatch(RE_CONT_SCHIMBAT)
    expect(lucrari(m)).toBeFalsy()
  })

  it('r1 P1: sesiunea e deja pe alt cont la apăsare (evenimentul nu a venit) → nicio poză urcată, nimic salvat', async () => {
    ref.bd = bd({ pontaj: PONTAJ_1 })
    const m = await monteazaM()
    await deschide(m, 1)
    await alegePoze(m, PATRU_POZE)
    await schimbaCont(m, ALT_UID, { eveniment: false })
    expect(lucrari(m)).toBeTruthy()                                            // ecranul încă nu știe
    await trimite(m)
    expect(ref.bd.st.urcari).toHaveLength(0)
    expect(ref.bd.st.salvari).toHaveLength(0)
    expect(m.text()).toMatch(RE_CONT_SCHIMBAT)
  })

  for (const [fel, fara] of [['sesiune null cu eroare', async () => ({ data: { session: null }, error: { name: 'AuthRetryableFetchError', message: 'Failed to fetch' } })], ['excepție', async () => { throw new Error('Failed to fetch') }]])
    it(`r2 P1: fără internet la verificarea contului (${fel}) → nimic nu pleacă, dar textul și pozele RĂMÂN; cu semnal, a doua apăsare salvează`, async () => {
      ref.bd = bd({ pontaj: PONTAJ_1 })
      const m = await monteazaM()
      await deschide(m, 1)
      await alegePoze(m, PATRU_POZE)
      await m.scrie(lucrari(m), 'TEXT A')
      const bun = ref.bd.client.auth.getSession
      ref.bd.client.auth.getSession = fara
      await trimite(m)
      expect(ref.bd.st.urcari).toHaveLength(0)
      expect(ref.bd.st.salvari).toHaveLength(0)
      expect(m.text()).not.toMatch(RE_CONT_SCHIMBAT)
      expect(m.text()).toMatch(/Nu pot verifica acum contul/)
      expect(lucrari(m).value).toBe('TEXT A')
      ref.bd.client.auth.getSession = bun
      await trimite(m)
      expect(ref.bd.st.urcari).toHaveLength(4)
      expect(ref.bd.st.salvari).toHaveLength(1)
      expect(ref.bd.st.salvari[0].p_antet.lucrari_efectuate).toBe('TEXT A')
    })

  it('r1 P1: alt cont cât serverul confirmă salvarea → tichetele NU se cer sub contul nou și nimic nu se aplică pe ecran', async () => {
    const storage = storageFals()
    ref.bd = bd()                                                              // fără pontaj: 0 oameni, fără minimul de poze
    const poarta = amana(); ref.bd.st.poarta = poarta.p
    const m = await monteazaM(storage)
    await deschide(m, 1)
    await m.scrie(lucrari(m), 'TEXT A')
    await m.apasa(butonTrimite(m))
    await m.pana(() => ref.bd.st.salvari.length === 1)
    await schimbaCont(m, ALT_UID)
    poarta.res('')
    await pauza(m, 150)
    expect(ref.bd.st.rapoarte[1].lucrari_efectuate).toBe('TEXT A')            // salvarea pornită sub primul cont s-a făcut (înainte de schimbare)
    expect(ref.bd.st.tichete).toHaveLength(0)                                  // tichetele: nu sub contul nou (le reia primul cont)
    expect(m.text()).toMatch(RE_CONT_SCHIMBAT)
    expect(m.text()).not.toMatch(/succes|TEXT A/)
    expect(chei(storage).filter(k => k.includes(ALT_UID))).toEqual([])
  })

  it('r1 P2: „Renunț la ciornă” după poze noi și personal corectat → scoate DOAR textele din ciornă; pozele și personalul rămân și pleacă la salvare', async () => {
    const storage = storageFals()
    ref.bd = bd({ rapoarte: { 1: RAPORT_A } })
    let m = await monteazaM(storage)
    await deschide(m, 1)
    await m.scrie(lucrari(m), 'TEXT SALVAT A + completare')
    curataTot()
    m = await monteazaM(storage)
    await deschide(m, 1)
    expect(m.text()).toMatch(/Am reluat/)
    await alegePoze(m, [poza('nou.jpg', 1)])
    await m.scrie(sudori(m), '6')
    await m.scrie(lucrari(m), 'TEXT SALVAT A + completare + încă')
    expect(m.text()).toContain('5/12')
    await m.apasa(m.buton('Renunț la ciornă'))
    expect(lucrari(m).value).toBe('TEXT SALVAT A')                            // textul revine la ce e salvat
    expect(m.d.querySelector('textarea[placeholder="Probleme întâmpinate (opțional)…"]').value).toBe('PROBLEMA A')
    expect(sudori(m).value).toBe('6')                                         // personalul corectat rămâne
    expect(m.text()).toContain('5/12')                                         // poza nouă rămâne
    expect(m.text()).not.toContain('Am reluat')
    await pauza(m, 400)
    expect(storage.length).toBe(0)
    await trimite(m)
    expect(ref.bd.st.salvari[0].p_antet).toMatchObject({ lucrari_efectuate: 'TEXT SALVAT A', personal_snapshot: expect.objectContaining({ sudori: 6 }) })
    expect(ref.bd.st.salvari[0].p_antet.poze).toHaveLength(5)
  })

  it('r1 P2: telefonul nu poate scrie ciorna (plin / blocat) → SPUS pe ecran; textul rămâne în așteptare și se scrie la următoarea schimbare / la ieșire, când telefonul poate', async () => {
    const storage = storageFals()
    const scrie = storage.setItem
    storage.setItem = () => { throw new Error('QuotaExceededError') }
    ref.bd = bd()
    let m = await monteazaM(storage)
    await deschide(m, 1)
    await m.scrie(lucrari(m), 'text 1')
    await pauza(m, 400)
    expect(m.text()).toMatch(/Textul nu se poate păstra pe telefon; salvează raportul înainte să faci poze/)
    storage.setItem = scrie                                                    // telefonul își revine (spațiu eliberat), fără nicio altă tastare
    curataTot()                                                               // ieșire: ce aștepta (nescris) se scrie acum
    expect(ciorna(storage).continut.lucrari).toBe('text 1')
    // a doua oară: eșec, apoi reușită la următoarea schimbare → avertismentul dispare
    storage.setItem = () => { throw new Error('QuotaExceededError') }
    m = await monteazaM(storage)
    await deschide(m, 1)
    await m.scrie(lucrari(m), 'text 2')
    await pauza(m, 400)
    expect(m.text()).toMatch(/Textul nu se poate păstra pe telefon/)
    expect(ciorna(storage).continut.lucrari).toBe('text 1')
    storage.setItem = scrie
    await m.scrie(lucrari(m), 'text 2 și 3')
    await pauza(m, 400)
    expect(ciorna(storage).continut.lucrari).toBe('text 2 și 3')
    expect(m.text()).not.toMatch(/Textul nu se poate păstra pe telefon/)
  })

  it('T3: ce se scrie cât serverul mai confirmă salvarea NU se pierde: rămâne ciornă, e spus, iar la redeschidere omul alege să o folosească', async () => {
    const storage = storageFals()
    ref.bd = bd({ pontaj: PONTAJ_1 })
    const poarta = amana(); ref.bd.st.poarta = poarta.p
    let m = await monteazaM(storage)
    await deschide(m, 1)
    await alegePoze(m, PATRU_POZE)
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
    expect(butonTrimite(m).textContent).toContain('Actualizează raportul')   // poate trimite B pe loc
    await pauza(m, 1300)
    expect(m.d.querySelector('select')).toBeTruthy()                          // fără întoarcere automată în meniu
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

  it('T3: ciorna făcută pe versiunea 3 NU se pune singură peste raportul salvat de un coleg (versiunea 4): omul vede ce e salvat și alege', async () => {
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

  it('„←” apăsat cât urcă pozele NU anulează raportul: salvarea merge până la capăt (o singură dată, cu toate pozele, cu tichetele), iar la redeschidere raportul e salvat', async () => {
    const storage = storageFals()
    ref.bd = bd({ pontaj: PONTAJ_1 })
    const urcare = amana(); ref.bd.st.poartaUrcare = urcare.p
    const m = await monteazaM(storage)
    await deschide(m, 1)
    await alegePoze(m, PATRU_POZE)
    await m.scrie(lucrari(m), 'TEXT TRIMIS')
    await m.apasa(butonTrimite(m))
    await m.pana(() => ref.bd.st.urcari.length === 1)                       // prima poză urcă
    expect(m.text()).toMatch(/Se salvează raportul/)
    await m.apasa(m.butoane().find(b => b.textContent === '←'))            // omul revine în meniu
    expect(m.d.querySelector('select')).toBeFalsy()
    urcare.res()
    await m.pana(() => ref.bd.st.salvari.length === 1)                      // raportul pleacă totuși
    await m.pana(() => ref.bd.st.tichete.length === 1)                      // și tichetele lui (pe server)
    expect(ref.bd.st.rapoarte[1]?.lucrari_efectuate).toBe('TEXT TRIMIS')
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

  it('T3: trimis TEXT NOU, revenit la textul vechi cât urcă pozele, ieșit după pornirea RPC-ului → revenirea e păstrată; la redeschidere omul o poate folosi', async () => {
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
    curataTot(); peTelefon(storage)                                           // omul iese din ecran
    poarta.res('')                                                            // confirmarea sosește în ecranul închis
    await new Promise(r => setTimeout(r, 80))
    expect(ref.bd.st.rapoarte[1].lucrari_efectuate).toBe('TEXT NOU')
    expect(chei(storage)).toHaveLength(1)                                      // ciorna ≠ ce s-a salvat → rămâne
    expect(ciorna(storage).continut.lucrari).toBe('TEXT SALVAT A')
    m = await monteazaM(storage)
    await deschide(m, 1)
    expect(lucrari(m).value).toBe('TEXT NOU')                                 // ce e salvat
    expect(m.text()).toMatch(/raportul a fost salvat între timp/)
    await m.apasa(m.buton('Folosește ciorna'))
    expect(lucrari(m).value).toBe('TEXT SALVAT A')                            // ultima alegere a omului
  })

  it('T3: trimis A, modificat B, revenit la A, serverul REFUZĂ înainte de 300 ms → textul A rămâne pe telefon', async () => {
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

  it('T3: confirmarea dintr-o filă NU șterge ciorna scrisă de altă filă pentru aceeași lucrare și zi; fila e anunțată și rămâne deschisă', async () => {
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
    expect(m.text()).toMatch(/a rămas o ciornă a acestui raport, scrisă după apăsare, care NU a plecat/)
    await pauza(m, 1300)
    expect(m.d.querySelector('select')).toBeTruthy()                          // fila 1 nu se închide singură peste ciorna rămasă
  })

  it('T3: trimis TEXT NOU, revenit la textul vechi, ieșit și REDESCHIS înainte de confirmare → revenirea (egală cu ce e pe server) NU e aruncată; după confirmare omul o poate folosi', async () => {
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

  it('T3: textul A încă neajuns pe telefon (întârzierea de 300 ms) la apăsare → confirmarea NU îl scrie peste ciorna B a altei file și nu o șterge', async () => {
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

  it('T3: ciorna pe altă versiune, lăsată nerezolvată: ce se tastează între timp NU o înlocuiește; la redeschidere tot ea așteaptă alegerea', async () => {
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

  it('confirmarea pierdută după ce serverul a scris: reluarea aceleiași intenții NU scrie a doua oară; nimeni între timp → continuă ca o salvare reușită (tichete o dată, ciorna dispare)', async () => {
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
    expect(ref.bd.st.tichete).toHaveLength(0)
    await trimite(m)                                                          // omul apasă din nou
    expect(ref.bd.st.salvari).toHaveLength(2)
    expect(ref.bd.st.salvari[1].p_cheie).toBe(ref.bd.st.salvari[0].p_cheie)   // aceeași intenție (L05)
    expect(ref.bd.st.versiuni[1]).toBe(4)                                     // o singură scriere pe server
    expect(ref.bd.st.tichete).toHaveLength(1)
    expect(m.text()).toContain('Raport actualizat')
    expect(m.text()).not.toMatch(/Eroare/)
    expect(storage.length).toBe(0)                                            // confirmat identic → ciorna a dispărut
  })

  it('confirmarea pierdută, apoi un coleg salvează: reluarea nu scrie peste ce a salvat el și o SPUNE; ciorna rămâne și își așteaptă omul la redeschidere', async () => {
    const storage = storageFals()
    ref.bd = bd({ rapoarte: { 1: RAPORT_A } })
    const m = await monteazaM(storage)
    await deschide(m, 1)
    await m.scrie(lucrari(m), 'TEXT NOU')
    const poarta = amana(); ref.bd.st.poarta = poarta.p
    await m.apasa(butonTrimite(m))
    await m.pana(() => ref.bd.st.salvari.length === 1)
    poarta.res('pierdut')
    await m.pana(() => !m.text().includes('Se trimite'))
    ref.bd.st.rapoarte[1] = { ...ref.bd.st.rapoarte[1], lucrari_efectuate: 'TEXT COLEG' }; ref.bd.st.versiuni[1] = 5
    await trimite(m)
    expect(ref.bd.st.salvari).toHaveLength(2)
    expect(ref.bd.st.salvari[1].p_cheie).toBe(ref.bd.st.salvari[0].p_cheie)
    expect(ref.bd.st.rapoarte[1].lucrari_efectuate).toBe('TEXT COLEG')        // nimic scris peste coleg
    expect(ref.bd.st.tichete).toHaveLength(0)
    expect(m.text()).toMatch(/Salvarea fusese deja înregistrată, dar între timp altcineva a modificat raportul/)
    expect(chei(storage)).toHaveLength(1)                                      // textul omului e tot pe telefon
    expect(ciorna(storage).continut.lucrari).toBe('TEXT NOU')
    curataTot()
    const m2 = await monteazaM(storage)
    await deschide(m2, 1)
    expect(lucrari(m2).value).toBe('TEXT COLEG')
    expect(m2.text()).toMatch(/raportul a fost salvat între timp/)            // ciorna TEXT NOU (versiunea 3) așteaptă alegerea omului
  })

  it('T3: ciorna NU readuce personalul: făcută când pontajul era gol (0 oameni), la reluare cifrele vin din pontajul de ACUM (5), textul din ciornă', async () => {
    const storage = storageFals()
    ref.bd = bd()
    let m = await monteazaM(storage)
    await deschide(m, 1)
    expect(m.text()).toContain('Niciun pontaj pe această zi')
    expect(sudori(m).value).toBe('0')
    await m.scrie(lucrari(m), 'început devreme')
    await pauza(m, 400)
    curataTot()
    ref.bd.st.t.v_pontaj_personal_santier.push({ ...PONTAJ_1[0], sudori: 5 })   // între timp s-a făcut pontajul
    m = await monteazaM(storage)
    await deschide(m, 1)
    expect(lucrari(m).value).toBe('început devreme')
    expect(m.text()).toMatch(/Am reluat ce scriseseși/)
    expect(sudori(m).value).toBe('5')                                         // pontajul de acum, nu „0” din ciornă
    expect(m.text()).not.toContain('Niciun pontaj')
    expect(m.text()).toMatch(/Lipsesc 4 poze/)                                // cu 5 oameni, minimul de poze se cere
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
    const rand = (data, s) => ({ ...PONTAJ_1[0], data, sudori: s })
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
      ['2026-03-29T21:30:00Z', '2026-03-30', '2026-03-23', '30.03.2026'],   // 30.03, 00:30, chiar după trecerea la ora de vară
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
