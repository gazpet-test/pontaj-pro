// Test de ecran (jsdom + react-dom): raportul zilnic din /m (ecranul REAL AppMobilManageri → „Raport lucrare”) cu tichetele automate pe SERVER
// (fn_raport_zilnic_tichete, migrarea 20270323a). Telefonul NU mai scrie tichete / stări / probleme: după salvare cheamă O funcție cu id-ul
// raportului și povestește răspunsul; la eroare spune că tichetele nu sunt confirmate și oferă „Reîncearcă tichetele”. Clientul Supabase e FALS
// (tabele în memorie, RPC-urile raportului, răspunsuri / erori injectate pe funcția de tichete). Așteptările vin din regula de business (ce a
// plecat se spune; ce nu e confirmat se spune și se poate relua; telefonul nu mai scrie nimic direct) și din ce trimitea ecranul de pe main
// (testul PAYLOAD: câmp cu câmp, scris de mână), nu din cod (L25). Fără jsdom suita PICĂ.
// PRIMUL import: fereastra jsdom provizorie (react-router-dom încarcă react-dom înaintea montării; fără DOM câmpurile nu primesc textul)
import './chat/domTimpuriu.testutil.js'
import React from 'react'
import { afterAll, afterEach, expect, it, vi } from 'vitest'
import { MemoryRouter } from 'react-router-dom'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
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
// clientul portalului din lansator (calea ERP a portalului, nu face obiectul testului): același client fals, fără rețea
vi.mock('./portal/portalClient.js', async orig => ({ ...(await orig()), creeazaClientPortalErp: uid => ({ client: ref.bd.client, uid, inchide() {}, activ: () => true }) }))
// vremea nu face obiectul testului (și ar cere rețea)
vi.mock('./Meteo.jsx', () => ({ MeteoBadge: () => null }))
vi.mock('./MeteoZiXweather.jsx', () => ({ default: () => null }))
import AppMobilManageri from './AppMobilManageri.jsx'

const UID = '00000000-0000-4000-8000-000000000700'
// ziua României (ecranul lucrează în Europe/Bucharest, nu în UTC — după 00:00 ora României data UTC e încă ziua de ieri)
const ziBuc = (ms = Date.now()) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Bucharest', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(ms))
const AZI = ziBuc()
const IERI = ziBuc(Date.now() - 86400000)
const amana = () => { let res; const p = new Promise(r => { res = r }); return { p, res } }
// începutul zilei României (00:00 Europe/Bucharest) ca instant ISO, calculat INDEPENDENT de ecran: decalajul fusului din Intl, citit la
// 00:00+03:00 al zilei (= 21:00 UTC în ajun): instantul e mereu ÎNAINTEA miezului nopții României și DUPĂ orice schimbare de oră din ajun,
// iar schimbarea orei din ziua însăși e la 03:00 / 04:00 — deci decalajul citit e exact cel de la miezul nopții (Jakarinos r2, L17)
const inceputBuc = zi => {
  const off = new Intl.DateTimeFormat('en-US', { timeZone: 'Europe/Bucharest', timeZoneName: 'shortOffset' }).formatToParts(new Date(zi + 'T00:00:00+03:00')).find(p => p.type === 'timeZoneName').value
  const h = Number(off.replace('GMT', ''))
  expect([2, 3]).toContain(h)
  return new Date(`${zi}T00:00:00+0${h}:00`).toISOString()
}
// utilajul de pe șantierul 1 (alimentat azi → apare în raportul nou)
const ALIM = { site_id: 1, active_id: 7, cod_intern: 'EX01', nr_inmatriculare: '', marca: 'Excavator', model: 'Test', tip_categorie: 'Utilaj', ultima_alimentare: AZI }
const RAPORT_ID = 55
const SCRIERI = /^(tichete|tichete_asignati|logistica_active|logistica_probleme|logistica_probleme_jurnal|profiles):(insert|update)$/
const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/

/**
 * baza falsă: raport = rândul raportului deja salvat (re-editare) sau null; alimentari = utilajele văzute pe șantier;
 * tichete = coada de răspunsuri ale funcției de tichete ({ data } sau { error }); gol = răspuns „ca serverul” din raportul salvat;
 * salvareEroare = fn_raport_zilnic_salveaza refuză; stareLogistica = starea utilajului 7 în Logistica;
 * raspunsSalvare = coada pe salvări: { pierdut: true } = serverul SCRIE raportul, dar răspunsul nu mai ajunge la telefon (eroare de rețea);
 * urcariPicate = numele pozelor a căror urcare în Storage pică (st.urcariPicate, modificabil din test)
 */
function bd({ raport = null, alimentari = [ALIM], tichete = [], salvareEroare = null, salvareAmanata = false, sites = [{ id: 1, name: 'Lucrare test' }], meteo = [], stareLogistica = 'Functional', raspunsSalvare = [], urcariPicate = [] } = {}) {
  const t = {
    profiles: [{ id: UID, name: 'TEST MP', role: 'manager', is_owner: false }],
    profile_sites: sites.map(s => ({ profile_id: UID, site_id: s.id, sites: { id: s.id, name: s.name } })),
    sites: sites.map(s => ({ ...s, proiect_id: null, adresa: null, active: true })),
    v_active_santier_recent: alimentari, logistica_active: [{ id: 7, stare: stareLogistica }],
    rapoarte_zilnice: raport ? [{ site_id: 1, data: AZI, versiune_salvare: 3, ...raport }] : [],
    meteo_cache: meteo, v_pontaj_personal_santier: [], logistica_alimentari: [], executie_proiecte: [],
  }
  const st = { t, cereri: [], salvari: [], apeluri: [], tichete, urcari: [], urcariPicate }
  const executa = (tabel, f) => {
    st.cereri.push(`${tabel}:${f.op}`)
    const randuri = (t[tabel] ||= [])
    if (f.op !== 'select') return { data: null, error: { message: 'scriere directă neașteptată în test: ' + tabel, code: '42501' }, status: 403 }
    let r = randuri.filter(x => f.filt.every(p => p(x)))
    if (f.lim != null) r = r.slice(0, f.lim)
    return { data: f.unul ? r[0] || null : r, error: null, status: 200 }
  }
  // răspunsul „ca serverul” (20270323a) din raportul SALVAT: azi → avarii pe utilajele cu fișă, aprovizionare dacă e text; altă zi → zi trecută
  const caServerul = r => {
    if (r.data !== AZI) return { ok: true, raport_id: r.id, zi: 'trecuta', avarii: [], manuale: [], aprovizionare: { stare: 'zi_trecuta' } }
    const def = (r.utilaje_snapshot || []).filter(u => u.stare === 'nefunctional')
    return { ok: true, raport_id: r.id, zi: 'azi',
      avarii: def.filter(u => u.active_id).map((u, i) => ({ activ_id: u.active_id, eticheta: u.cod || u.inmatriculare || u.nume, tichet: 'nou', tichet_id: 900 + i, numar_tichet: `TKT-2026-09${String(i).padStart(2, '0')}`,
        responsabil: true, problema: 'noua', problema_id: 300 + i, stare: 'Nefunctional', stare_schimbata: true })),
      manuale: def.filter(u => !u.active_id).map(u => u.nume),
      aprovizionare: r.aprovizionare ? { stare: 'noua', tichet_id: 950, numar_tichet: 'TKT-2026-0950', responsabil: true } : { stare: 'fara' } }
  }
  const client = {
    auth: {
      getSession: async () => ({ data: { session: { access_token: 'token-test', user: { id: UID, email: 'mp@gazpet.ro' } } }, error: null }),
      getUser: async () => ({ data: { user: { id: UID, email: 'mp@gazpet.ro' } }, error: null }),
      onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }),
    },
    from: tabel => {
      const f = { op: 'select', filt: [], lim: null, unul: false }
      const q = {
        select: () => q, insert: () => { f.op = 'insert'; return q }, update: () => { f.op = 'update'; return q },
        eq: (c, v) => { f.filt.push(x => String(x[c]) === String(v)); return q },
        in: (c, a) => { f.filt.push(x => a.map(String).includes(String(x[c]))); return q },
        lt: (c, v) => { f.filt.push(x => x[c] < v); return q },
        gt: (c, v) => { f.filt.push(x => x[c] > v); return q },
        is: (c, v) => { f.filt.push(x => (v === null ? x[c] == null : x[c] === v)); return q },
        ilike: () => q, like: () => q, order: () => q, limit: n => { f.lim = n; return q },
        maybeSingle: () => { f.unul = true; return q }, single: () => { f.unul = true; return q },
        then: (a, b) => Promise.resolve().then(() => executa(tabel, f)).then(a, b),
      }
      return q
    },
    rpc: async (fn, args) => {
      st.cereri.push('rpc:' + fn)
      const rand = () => t.rapoarte_zilnice.find(r => String(r.site_id) === String(args.p_site) && r.data === args.p_data) || null
      if (fn === 'fn_raport_zilnic_citeste') { const r = rand(); return { data: { versiune: r ? r.versiune_salvare : 0, linii: [], raport: r ? { ...r } : null, distributie: [] }, error: null } }
      if (fn === 'fn_raport_zilnic_salveaza') {
        st.salvari.push(args)
        const salveaza = () => {
          if (salvareEroare) return { data: null, error: salvareEroare }
          let r = rand()
          // CAS pe versiune, ca serverul (20261208a): versiunea trimisă ≠ cea salvată = conflict, nimic scris
          if ((r ? r.versiune_salvare : 0) !== (args.p_versiune || 0)) return { data: { ok: false, motiv: 'conflict' }, error: null }
          const v = (args.p_versiune || 0) + 1
          if (!r) { r = { id: RAPORT_ID, site_id: args.p_site, data: args.p_data, versiune_salvare: 0 }; t.rapoarte_zilnice.push(r) }
          Object.assign(r, args.p_antet, { versiune_salvare: v })
          // rezumatul automat îl reface serverul la fiecare salvare (trigger 20261216a)
          if (r.rezumat_sursa === 'automat') r.rezumat_text = `Rezumat automat v${v}`
          const urm = raspunsSalvare.shift()
          if (urm?.pierdut) return { data: null, error: RETEA }   // scris pe server, răspunsul pierdut pe drum
          return { data: { ok: true, raport_id: r.id, versiune: v, versiune_curenta: v, duplicat: false }, error: null }
        }
        if (salvareAmanata) return new Promise(res => { st.elibereazaSalvarea = () => res(salveaza()) })   // răspunsul salvării vine când îl eliberează testul
        return salveaza()
      }
      if (fn === 'fn_raport_zilnic_tichete') {
        st.apeluri.push(args)
        const urm = st.tichete.shift()
        if (urm?.amanat) return new Promise(res => { st.elibereaza = v => res(v) })   // răspunsul vine când testul îl eliberează
        if (urm) return { data: urm.data ?? null, error: urm.error ?? null }
        const r = t.rapoarte_zilnice.find(x => x.id === args.p_raport_id)
        return r ? { data: caServerul(r), error: null } : { data: null, error: { message: 'raport tichete: raportul nu există', code: 'P0002' } }
      }
      return { data: false, error: null }
    },
    storage: {
      from: () => ({
        createSignedUrl: async p => ({ data: { signedUrl: 'https://storage.test/' + p }, error: null }),
        upload: async (path, f) => {
          st.cereri.push('storage:upload')
          if (st.urcariPicate.includes(f.name)) return { data: null, error: { message: 'Failed to fetch' } }
          st.urcari.push({ path, nume: f.name }); return { data: { path }, error: null }
        },
      }),
    },
  }
  return { client, st, t }
}

const PROFIL ={ id: UID, is_owner: false, module_access: [], module_access_levels: {} }
// butonul de jos al formularului (după o salvare reușită: „← Înapoi la meniu (raportul e salvat)”, cu „Reîncearcă tichetele” dacă nu-s confirmate)
const FORMULAR = /Trimite raportul|Actualizează raportul|Înapoi la meniu \(raportul e salvat\)/
const deschideRaport = async (site = null) => {
  const m = await monteaza(<MemoryRouter initialEntries={['/m']}><AppMobilManageri authProfile={PROFIL} authGata /></MemoryRouter>)
  await m.apasa(m.buton('lucrare'))
  if (site != null) { await m.pana(() => !!m.d.querySelector('select')); await alegeSite(m, site) }
  await m.pana(() => FORMULAR.test(m.text()))
  return m
}
const alegeSite = async (m, site) => { await m.scrie(m.d.querySelector('select'), String(site)); await m.pana(() => FORMULAR.test(m.text())) }
const butonTrimite = m => m.butoane().find(x => /Trimite raportul|Actualizează raportul/.test(x.textContent)) || null
const trimite = async m => { const b = butonTrimite(m); if (!b) throw new Error('nu găsesc butonul de trimitere'); await m.apasa(b); await m.pana(() => !m.text().includes('Se trimite')) }
const aprovInput = m => m.d.querySelector('textarea[placeholder^="ex: electrozi"]')
const lucrariInput = m => m.d.querySelector('textarea[placeholder="Ce s-a lucrat azi…"]')
const poza = (n, i) => ({ name: n, type: 'image/jpeg', size: 1000 + i, lastModified: 1700000000000 + i })
const alegePoze = async (m, fisiere) => {
  const el = m.d.querySelector('input[type="file"][multiple]')
  Object.defineProperty(el, 'files', { value: fisiere, configurable: true })
  await m.act(async () => { el.dispatchEvent(new m.j.window.Event('change', { bubbles: true })) })
  await m.asteapta(12)
}
const urlVechi = { c: globalThis.URL.createObjectURL, r: globalThis.URL.revokeObjectURL }
globalThis.URL.createObjectURL = () => 'blob:test'; globalThis.URL.revokeObjectURL = () => {}
afterAll(() => { globalThis.URL.createObjectURL = urlVechi.c; globalThis.URL.revokeObjectURL = urlVechi.r })
const bifeazaDefect = async (m, motiv) => {
  await m.apasa(m.buton('✕'))
  await m.scrie(m.d.querySelector('input[placeholder="Ce problemă are?"]'), motiv)
}
const alegeZiua = async (m, zi) => {
  await m.scrie(m.d.querySelector('input[type="date"]'), zi)
  await m.pana(() => FORMULAR.test(m.text()) && m.text().includes('zi anterioară'))
}
// după o salvare reușită ecranul se întoarce singur în meniu (1,2 s); după una cu probleme rămâne
const asteaptaIntoarcerea = async m => { await new Promise(r => setTimeout(r, 1500)); await m.asteapta() }
const scrieriDirecte = () => ref.bd.st.cereri.filter(c => SCRIERI.test(c))
const RETEA = { message: 'TypeError: Failed to fetch', code: '' }
const areButon = (m, text) => m.butoane().some(b => b.textContent.includes(text))
// fereastra de confirmare a browserului (schimbarea lucrării / zilei cu modificări nesalvate): în test răspunde cum îi spunem
const confirmFals = (m, raspuns) => { const c = vi.fn(() => raspuns); m.j.window.confirm = c; return c }

afterEach(() => { curataTot(); ref.bd = null })

domObligatoriu('/m raport zilnic: tichetele automate pe server (fn_raport_zilnic_tichete) — telefonul cheamă și povestește', () => {
  it('PAYLOAD: ce pleacă la fn_raport_zilnic_salveaza e EXACT ce trimitea ecranul de pe main, câmp cu câmp (aceleași chei, aceeași ordine, aceleași valori); singura cheie nouă e utilaje_snapshot[].declarat_la', async () => {
    ref.bd = bd({ meteo: [{ site_id: 1, curent: { temp: 9 }, alerte: [{ titlu: 'ceață' }], actualizat_la: 'acum' }] })
    const m = await deschideRaport()
    await bifeazaDefect(m, '  furtun hidraulic spart  ')
    await m.scrie(lucrariInput(m), '  Săpătură tronson 3  ')
    await m.scrie(aprovInput(m), 'electrozi E7018 - 50 kg')
    await alegePoze(m, [poza('a.jpg', 1), poza('b.jpg', 2)])
    const dinainte = ref.bd.st.cereri.length
    await trimite(m)
    expect(ref.bd.st.salvari).toHaveLength(1)
    const s = ref.bd.st.salvari[0]
    // ordinea apelurilor, ca pe main: pozele urcate → vremea citită → salvarea → (nou) tichetele; nimic altceva între ele
    expect(ref.bd.st.cereri.slice(dinainte).filter(c => /^(storage:|meteo_cache:|rpc:)/.test(c)))
      .toEqual(['storage:upload', 'storage:upload', 'meteo_cache:select', 'rpc:fn_raport_zilnic_salveaza', 'rpc:fn_raport_zilnic_tichete'])
    // pozele: căile sub care au fost urcate, în ordinea alegerii — lucrare/zi/<UUID aleatoriu per poză>.<ext> (review #1550 r1: pe main
    // <timp>_<6 semne>; numele unic face ca un 409 pe calea unei poze să poată veni doar din propria ei urcare anterioară)
    expect(ref.bd.st.urcari.map(u => u.nume)).toEqual(['a.jpg', 'b.jpg'])
    for (const u of ref.bd.st.urcari) expect(u.path).toMatch(new RegExp(`^1/${AZI}/[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\\.jpg$`))
    expect(new Set(ref.bd.st.urcari.map(u => u.path)).size).toBe(2)
    // argumentele RPC-ului, ca pe main
    expect(Object.keys(s).sort()).toEqual(['p_antet', 'p_cheie', 'p_data', 'p_distributie', 'p_linii', 'p_site', 'p_versiune'])
    expect(s.p_site).toBe(1); expect(s.p_data).toBe(AZI); expect(s.p_versiune).toBe(0)
    expect(s.p_linii).toBe(null); expect(s.p_distributie).toBe(null)   // lucrare fără proiect / fără distribuție: nu se ating
    expect(s.p_cheie).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/)
    // antetul: cheile de pe main, în ordinea de pe main (meteo prezent, cu valoarea din meteo_cache)
    expect(Object.keys(s.p_antet)).toEqual(['sef_santier', 'lucrari_efectuate', 'utilaje_snapshot', 'personal_snapshot', 'masini', 'probleme', 'subcontractori', 'aprovizionare', 'plan_maine', 'poze', 'meteo'])
    expect(s.p_antet).toEqual({
      sef_santier: 'TEST MP',
      lucrari_efectuate: 'Săpătură tronson 3',                       // trim, ca pe main
      utilaje_snapshot: [{ active_id: 7, cod: 'EX01', inmatriculare: null, nume: 'Excavator Test', tip: 'Utilaj', ore: null, km: null,
        stare: 'nefunctional', motiv: '  furtun hidraulic spart  ', alimentat: true, declarat_la: expect.stringMatching(ISO) }],
      personal_snapshot: { sudori: 0, lacatusi: 0, operatori: 0, soferi: 0, necalificati: 0, tesa: 0, altii: 0, total: 0 },
      masini: null, probleme: null, subcontractori: null,
      aprovizionare: 'electrozi E7018 - 50 kg',
      plan_maine: null,
      poze: ref.bd.st.urcari.map(u => u.path),
      meteo: { temp: 9, alerte: ['ceață'], sursa_la: 'acum' },
    })
    // cheile unui utilaj din snapshot: cele de pe main + declarat_la la sfârșit
    expect(Object.keys(s.p_antet.utilaje_snapshot[0])).toEqual(['active_id', 'cod', 'inmatriculare', 'nume', 'tip', 'ore', 'km', 'stare', 'motiv', 'alimentat', 'declarat_la'])
    // utilaj funcțional → declarat_la null (nicio avarie); zi trecută → meteo: null, cu cheia PREZENTĂ (exact ca pe main)
    curataTot(); ref.bd = bd({ raport: { id: RAPORT_ID, data: IERI, personal_snapshot: {}, poze: [], utilaje_snapshot: [{ active_id: 7, cod: 'EX01', nume: 'Excavator Test', tip: 'Utilaj', stare: 'functional', motiv: null, alimentat: true }] } })
    const m2 = await deschideRaport()
    await alegeZiua(m2, IERI)
    await trimite(m2)
    const s2 = ref.bd.st.salvari[0]
    expect(s2.p_data).toBe(IERI); expect(s2.p_versiune).toBe(3)
    expect('meteo' in s2.p_antet).toBe(true); expect(s2.p_antet.meteo).toBe(null)
    expect(s2.p_antet.utilaje_snapshot).toEqual([{ active_id: 7, cod: 'EX01', inmatriculare: null, nume: 'Excavator Test', tip: 'Utilaj', ore: null, km: null, stare: 'functional', motiv: null, alimentat: true, declarat_la: null }])
  })

  it('utilaj „✕ nefuncțional” + aprovizionare → după salvare UN apel cu id-ul raportului; telefonul nu scrie nimic direct; mesajul spune ce a plecat; întoarcere în meniu', async () => {
    ref.bd = bd()
    const m = await deschideRaport()
    await bifeazaDefect(m, 'furtun hidraulic spart')
    await m.scrie(aprovInput(m), 'electrozi E7018 - 50 kg')
    await trimite(m)
    expect(ref.bd.st.salvari).toHaveLength(1)
    expect(ref.bd.st.apeluri).toEqual([{ p_raport_id: RAPORT_ID }])
    expect(scrieriDirecte()).toEqual([])
    expect(m.text()).toContain('Raport trimis cu succes')
    expect(m.text()).toContain('1 tichet deschis la Logistică pt. utilaje defecte (TKT-2026-0900)')
    expect(m.text()).toContain('1 problemă nouă în Probleme Parc')
    expect(m.text()).toContain('Cererea de aprovizionare a plecat la Achiziții (TKT-2026-0950)')
    expect(m.text()).not.toContain('NU sunt confirmate')
    expect(m.text()).not.toContain('sună la')
    await asteaptaIntoarcerea(m)
    expect(m.text()).not.toMatch(FORMULAR)                            // s-a întors în meniu
  })

  it('apelul tichetelor pică (rețea) → raportul rămâne salvat, mesajul spune că NU sunt confirmate + ce să facă, butonul „Reîncearcă tichetele”; reluarea cheamă din nou aceeași funcție și reușește', async () => {
    ref.bd = bd({ tichete: [{ error: RETEA }] })
    const m = await deschideRaport()
    await bifeazaDefect(m, 'motor')
    await trimite(m)
    expect(ref.bd.st.salvari).toHaveLength(1)
    expect(ref.bd.st.apeluri).toHaveLength(1)
    expect(m.text()).toContain('Raport trimis cu succes')
    expect(m.text()).toContain('tichetele automate (utilaje defecte, aprovizionare) NU sunt confirmate')
    expect(m.text()).toContain('sună la mecanic (utilaje) / la Achiziții (materiale)')
    await asteaptaIntoarcerea(m)
    expect(m.text()).toMatch(FORMULAR)                                // rămâne pe ecran
    expect(ref.bd.st.salvari).toHaveLength(1)                        // reluarea nu re-salvează raportul
    await m.apasa(m.buton('Reîncearcă tichetele'))
    await m.pana(() => m.text().includes('tichet deschis la Logistică'))
    expect(ref.bd.st.apeluri).toEqual([{ p_raport_id: RAPORT_ID }, { p_raport_id: RAPORT_ID }])
    expect(ref.bd.st.salvari).toHaveLength(1)
    expect(m.text()).not.toContain('Reîncearcă tichetele')
    expect(m.text()).not.toContain('NU sunt confirmate')
    expect(scrieriDirecte()).toEqual([])
  })

  it('serverul refuză (fără drept pe șantier, 42501) → același tratament cinstit: salvat, neconfirmat, reluare la îndemână', async () => {
    ref.bd = bd({ tichete: [{ error: { message: 'raport tichete: nu ai drept pe șantier', code: '42501' } }] })
    const m = await deschideRaport()
    await bifeazaDefect(m, 'motor')
    await trimite(m)
    expect(m.text()).toContain('NU sunt confirmate: raport tichete: nu ai drept pe șantier')
    expect(m.buton('Reîncearcă tichetele')).toBeTruthy()
  })

  it('răspuns cu avertisment (tichet fără responsabil, utilaj fără fișă) → mesaj de atenție, ecranul rămâne, fără buton de reluare', async () => {
    ref.bd = bd({ tichete: [{ data: { ok: true, raport_id: RAPORT_ID, zi: 'azi', manuale: ['Generator vechi'], aprovizionare: { stare: 'fara' },
      avarii: [{ activ_id: 7, eticheta: 'EX01', tichet: 'nou', tichet_id: 901, numar_tichet: 'TKT-2026-0901', responsabil: false, problema: 'noua', stare: 'In service', stare_schimbata: false }] } }] })
    const m = await deschideRaport()
    await bifeazaDefect(m, 'motor')
    await trimite(m)
    expect(m.text()).toContain('1 tichet deschis la Logistică pt. utilaje defecte (TKT-2026-0901)')
    expect(m.text()).toContain('FĂRĂ responsabil')
    expect(m.text()).toContain('EX01 rămâne „In service” în Logistica')
    expect(m.text()).toContain('„Generator vechi”: utilaj fără fișă')
    expect(m.text()).not.toContain('Reîncearcă tichetele')
    await asteaptaIntoarcerea(m)
    expect(m.text()).toMatch(FORMULAR)                                // rămâne, ca omul să citească ce are de făcut
  })

  it('raportul unei zile TRECUTE (re-editat cu utilaj ✕ și aprovizionare) → se salvează; serverul răspunde „zi trecută”, telefonul o spune; nimic scris direct', async () => {
    ref.bd = bd({ raport: { id: RAPORT_ID, data: IERI, aprovizionare: 'ciment 10 saci', personal_snapshot: {}, poze: [],
      utilaje_snapshot: [{ active_id: 7, cod: 'EX01', nume: 'Excavator', tip: 'Utilaj', stare: 'nefunctional', motiv: 'furtun spart' }] } })
    const m = await deschideRaport()
    await alegeZiua(m, IERI)
    await trimite(m)
    expect(ref.bd.st.salvari).toHaveLength(1)
    expect(ref.bd.st.salvari[0].p_data).toBe(IERI)
    expect(ref.bd.st.apeluri).toEqual([{ p_raport_id: RAPORT_ID }])
    expect(scrieriDirecte()).toEqual([])
    expect(m.text()).toContain('Raport actualizat')
    expect(m.text()).toContain('Zi anterioară: tichetele automate')
  })

  it('răspunsul întârzie, omul iese cu ← și deschide iar raportul → răspunsul vechi nu atinge ecranul nou și nu-l închide (L24)', async () => {
    ref.bd = bd({ tichete: [{ amanat: true }] })
    const m = await deschideRaport()
    await bifeazaDefect(m, 'motor')
    await m.apasa(m.buton('Trimite raportul'))                       // salvarea trece, apelul tichetelor rămâne în aer
    await m.pana(() => ref.bd.st.apeluri.length === 1)
    await m.apasa(m.buton('←'))                                      // omul pleacă în meniu
    expect(m.text()).not.toMatch(FORMULAR)
    await m.apasa(m.buton('lucrare'))                                // ... și deschide iar raportul (ecran nou)
    await m.pana(() => FORMULAR.test(m.text()))
    await m.act(async () => { ref.bd.st.elibereaza({ data: { ok: true, raport_id: RAPORT_ID, zi: 'azi', manuale: [], aprovizionare: { stare: 'fara' },
      avarii: [{ activ_id: 7, eticheta: 'EX01', tichet: 'nou', tichet_id: 901, numar_tichet: 'TKT-2026-0901', responsabil: true, problema: 'noua', stare: 'Nefunctional', stare_schimbata: true }] }, error: null }) })
    await asteaptaIntoarcerea(m)                                      // fără gardă, aici ecranul nou ar fi fost închis de răspunsul vechi
    expect(m.text()).toMatch(FORMULAR)
    expect(m.text()).not.toContain('tichet deschis la Logistică')      // mesajul vechi nu apare pe ecranul nou
    expect(m.text()).not.toContain('Reîncearcă tichetele')
    expect(ref.bd.st.apeluri).toEqual([{ p_raport_id: RAPORT_ID }])
  })

  it('SALVAREA întârzie, omul iese cu ← și redeschide raportul, apoi sosesc salvarea veche și tichetele ei → ecranul nou nu e atins și nu se închide', async () => {
    ref.bd = bd({ salvareAmanata: true })
    const m = await deschideRaport()
    await bifeazaDefect(m, 'motor')
    await m.apasa(m.buton('Trimite raportul'))                       // salvarea rămâne în aer
    await m.pana(() => ref.bd.st.salvari.length === 1)
    await m.apasa(m.buton('←'))
    expect(m.text()).not.toMatch(FORMULAR)
    await m.apasa(m.buton('lucrare'))                                // ecran nou
    await m.pana(() => FORMULAR.test(m.text()))
    await m.act(async () => { ref.bd.st.elibereazaSalvarea() })      // salvarea veche răspunde abia acum → pornește și apelul tichetelor
    await m.pana(() => ref.bd.st.apeluri.length === 1)
    await asteaptaIntoarcerea(m)                                      // fără gardă pe generația salvării, răspunsul vechi ar fi închis ecranul nou
    expect(m.text()).toMatch(FORMULAR)
    expect(m.text()).not.toContain('tichet deschis la Logistică')
    expect(m.text()).not.toContain('Raport trimis cu succes')
    expect(m.text()).not.toContain('Reîncearcă tichetele')
    expect(ref.bd.st.salvari).toHaveLength(1)                        // ecranul nou n-a salvat nimic de la sine
  })

  it('salvarea raportului refuzată → funcția de tichete NU e chemată (tichetele vin doar dintr-un raport salvat)', async () => {
    ref.bd = bd({ salvareEroare: { message: 'raport: nu ai drept pe șantier', code: '42501' } })
    const m = await deschideRaport()
    await bifeazaDefect(m, 'motor')
    await trimite(m)
    expect(ref.bd.st.salvari).toHaveLength(1)
    expect(ref.bd.st.apeluri).toEqual([])
    expect(m.text()).toContain('Eroare: raport: nu ai drept pe șantier')
    expect(m.text()).not.toContain('Reîncearcă tichetele')
  })

  it('de pe lucrarea A (utilaj ✕ + „50 kg” în aprovizionare) pe lucrarea B → formularul lui B e gol: nimic din A nu pleacă drept tichet pe B', async () => {
    ref.bd = bd({ sites: [{ id: 1, name: 'Lucrare A' }, { id: 2, name: 'Lucrare B' }] })
    const m = await deschideRaport(1)
    const confirm = confirmFals(m, true)                               // modificări nesalvate pe A: ecranul întreabă (r63 P1-2), omul confirmă
    await bifeazaDefect(m, 'furtun hidraulic spart')
    await m.scrie(aprovInput(m), 'electrozi E7018 - 50 kg')
    await m.scrie(lucrariInput(m), 'text de pe A')
    expect(m.text()).toContain('EX01')
    await alegeSite(m, 2)
    expect(confirm).toHaveBeenCalledTimes(1)
    expect(aprovInput(m).value).toBe('')
    expect(lucrariInput(m).value).toBe('')
    expect(m.text()).not.toContain('EX01')                            // utilajul (și avaria lui) e al lucrării A
    expect(m.text()).not.toContain('furtun hidraulic')
    await trimite(m)
    expect(ref.bd.st.salvari).toHaveLength(1)
    expect(ref.bd.st.salvari[0]).toMatchObject({ p_site: 2 })
    expect(ref.bd.st.salvari[0].p_antet).toMatchObject({ aprovizionare: null, lucrari_efectuate: null, utilaje_snapshot: [] })
    expect(m.text()).toContain('Raport trimis cu succes')
    expect(m.text()).not.toMatch(/tichet deschis la Logistică|Cererea de aprovizionare/)
  })

  it('tichetele au picat, omul modifică raportul → „Reîncearcă tichetele” dispare, rămâne „Actualizează raportul”: salvează modificarea ȘI reia tichetele (niciodată succes + închidere peste modificări nesalvate)', async () => {
    ref.bd = bd({ tichete: [{ error: RETEA }] })
    const m = await deschideRaport()
    await bifeazaDefect(m, 'motor')
    await m.scrie(lucrariInput(m), 'text trimis')
    await trimite(m)
    expect(ref.bd.st.salvari).toHaveLength(1)
    expect(m.text()).toContain('NU sunt confirmate')
    expect(m.buton('Reîncearcă tichetele')).toBeTruthy()
    await m.scrie(lucrariInput(m), 'text trimis + completare după salvare')
    expect(m.butoane().some(b => b.textContent.includes('Reîncearcă tichetele'))).toBe(false)   // nu mai există o reluare „pe lângă” modificare
    expect(m.text()).not.toContain('Înapoi la meniu (raportul e salvat)')
    expect(butonTrimite(m)?.textContent).toContain('Actualizează raportul')
    await trimite(m)
    expect(ref.bd.st.salvari).toHaveLength(2)
    expect(ref.bd.st.salvari[1].p_antet.lucrari_efectuate).toBe('text trimis + completare după salvare')
    expect(ref.bd.st.apeluri).toEqual([{ p_raport_id: RAPORT_ID }, { p_raport_id: RAPORT_ID }])
    expect(m.text()).toContain('Raport actualizat')
    expect(m.text()).toContain('1 tichet deschis la Logistică')
    expect(m.text()).not.toContain('NU sunt confirmate')
    await asteaptaIntoarcerea(m)
    expect(m.text()).not.toMatch(FORMULAR)                            // acum da: totul e salvat și confirmat
  })

  // ── Jakarinos r63 P1-1: „Reîncearcă tichetele” e legat de ULTIMA salvare confirmată, nu de o semnătură veche a formularului ──
  it('5 kg salvat (tichetele pică) → 50 kg, salvarea TRECE pe server dar răspunsul se pierde → înapoi la 5 kg: FĂRĂ „Reîncearcă tichetele”, fără apel de tichete; „Actualizează raportul” întâlnește conflictul de versiune (ca pe main), nimic confirmat pe ecran pentru alt conținut', async () => {
    ref.bd = bd({ tichete: [{ error: RETEA }], raspunsSalvare: [null, { pierdut: true }] })
    const m = await deschideRaport()
    await m.scrie(aprovInput(m), 'electrozi E7018 - 5 kg')
    await trimite(m)
    expect(ref.bd.st.salvari).toHaveLength(1); expect(ref.bd.st.apeluri).toHaveLength(1)
    expect(m.text()).toContain('NU sunt confirmate')
    expect(areButon(m, 'Reîncearcă tichetele')).toBe(true)
    await m.scrie(aprovInput(m), 'electrozi E7018 - 50 kg')
    expect(areButon(m, 'Reîncearcă tichetele')).toBe(false)
    await trimite(m)                                                  // versiunea 2 (50 kg) e SCRISĂ pe server; răspunsul nu ajunge
    expect(ref.bd.st.salvari).toHaveLength(2)
    expect(ref.bd.t.rapoarte_zilnice[0]).toMatchObject({ aprovizionare: 'electrozi E7018 - 50 kg', versiune_salvare: 2 })
    expect(m.text()).toContain('Eroare: TypeError: Failed to fetch')
    expect(ref.bd.st.apeluri).toHaveLength(1)                        // tichetele nu se cheamă fără salvare confirmată
    await m.scrie(aprovInput(m), 'electrozi E7018 - 5 kg')           // înapoi EXACT la formularul confirmat la versiunea 1
    expect(areButon(m, 'Reîncearcă tichetele')).toBe(false)          // aici, înainte: butonul reapărea și confirma „5 kg” pentru cererea de 50 kg
    expect(m.text()).not.toContain('Înapoi la meniu (raportul e salvat)')
    expect(butonTrimite(m)?.textContent).toContain('Actualizează raportul')
    await trimite(m)
    expect(ref.bd.st.apeluri).toHaveLength(1)                        // niciun apel de tichete: salvarea celor 5 kg e refuzată (CAS)
    expect(m.text()).toContain('Între timp altcineva a salvat acest raport')
    expect(ref.bd.t.rapoarte_zilnice[0].aprovizionare).toBe('electrozi E7018 - 50 kg')
    expect(areButon(m, 'Reîncearcă tichetele')).toBe(false)
  })

  it('a doua salvare reușește și tichetele ei pică → „Reîncearcă tichetele” e al versiunii noi: reluarea cheamă funcția pe raportul salvat și dispare la confirmare', async () => {
    ref.bd = bd({ tichete: [{ error: RETEA }, { error: RETEA }] })
    const m = await deschideRaport()
    await m.scrie(aprovInput(m), 'electrozi - 5 kg')
    await trimite(m)
    await m.scrie(aprovInput(m), 'electrozi - 50 kg')
    await trimite(m)
    expect(ref.bd.st.salvari).toHaveLength(2); expect(ref.bd.st.apeluri).toHaveLength(2)
    expect(ref.bd.t.rapoarte_zilnice[0]).toMatchObject({ aprovizionare: 'electrozi - 50 kg', versiune_salvare: 2 })
    expect(areButon(m, 'Reîncearcă tichetele')).toBe(true)
    await m.apasa(m.buton('Reîncearcă tichetele'))
    await m.pana(() => m.text().includes('Cererea de aprovizionare a plecat'))
    expect(ref.bd.st.apeluri).toHaveLength(3); expect(ref.bd.st.salvari).toHaveLength(2)
    expect(areButon(m, 'Reîncearcă tichetele')).toBe(false)
  })

  // ── Jakarinos r63 P1-2: schimbarea lucrării / zilei cu modificări nesalvate cere confirmare; „Renunță” lasă totul cum era ──
  it('texte nesalvate pe A → „— alege lucrarea —” / lucrarea B / altă zi cer confirmare; „Renunță” lasă selecția și textele neatinse; fără modificări nu întreabă; cu „OK” izolarea A → B rămâne (B gol, nimic din A nu pleacă)', async () => {
    ref.bd = bd({ sites: [{ id: 1, name: 'Lucrare A' }, { id: 2, name: 'Lucrare B' }] })
    const m = await deschideRaport(1)
    const confirm = confirmFals(m, false)
    const select = () => m.d.querySelector('select'), ziua = () => m.d.querySelector('input[type="date"]')
    // fără modificări: schimbarea trece fără întrebare (și înapoi)
    await alegeSite(m, 2); await alegeSite(m, 1)
    expect(confirm).not.toHaveBeenCalled()
    await m.scrie(lucrariInput(m), 'Montat 120 m')
    await m.scrie(aprovInput(m), 'Electrozi 50 kg')
    await m.scrie(select(), '')                                        // „— alege lucrarea —” din greșeală → întrebare → Renunță
    expect(confirm).toHaveBeenCalledTimes(1)
    expect(select().value).toBe('1')
    expect(lucrariInput(m).value).toBe('Montat 120 m'); expect(aprovInput(m).value).toBe('Electrozi 50 kg')
    await m.scrie(select(), '2')                                       // altă lucrare → întrebare → Renunță
    expect(confirm).toHaveBeenCalledTimes(2)
    expect(select().value).toBe('1'); expect(lucrariInput(m).value).toBe('Montat 120 m')
    await m.scrie(ziua(), IERI)                                        // altă zi → întrebare → Renunță
    expect(confirm).toHaveBeenCalledTimes(3)
    expect(ziua().value).toBe(AZI); expect(m.text()).not.toContain('zi anterioară'); expect(aprovInput(m).value).toBe('Electrozi 50 kg')
    expect(ref.bd.st.salvari).toHaveLength(0)
    // omul confirmă pierderea: B se încarcă gol (T10), nimic din A nu pleacă drept tichet pe B
    confirm.mockImplementation(() => true)
    await alegeSite(m, 2)
    expect(confirm).toHaveBeenCalledTimes(4)
    expect(lucrariInput(m).value).toBe(''); expect(aprovInput(m).value).toBe('')
    await trimite(m)
    expect(ref.bd.st.salvari[0]).toMatchObject({ p_site: 2 })
    expect(ref.bd.st.salvari[0].p_antet).toMatchObject({ aprovizionare: null, lucrari_efectuate: null })
  })

  it('după o salvare confirmată (tichetele au picat, ecranul rămâne) schimbarea lucrării NU întreabă (nimic nesalvat); o modificare făcută după salvare întreabă din nou', async () => {
    ref.bd = bd({ sites: [{ id: 1, name: 'Lucrare A' }, { id: 2, name: 'Lucrare B' }], tichete: [{ error: RETEA }] })
    const m = await deschideRaport(1)
    const confirm = confirmFals(m, false)
    await m.scrie(lucrariInput(m), 'text salvat')
    await trimite(m)
    expect(m.text()).toContain('NU sunt confirmate')
    await alegeSite(m, 2)                                              // trece fără întrebare: formularul e salvat
    expect(confirm).not.toHaveBeenCalled()
    expect(lucrariInput(m).value).toBe('')
    await m.scrie(lucrariInput(m), 'text pe B, nesalvat')
    await m.scrie(m.d.querySelector('select'), '1')
    expect(confirm).toHaveBeenCalledTimes(1)
    expect(m.d.querySelector('select').value).toBe('2'); expect(lucrariInput(m).value).toBe('text pe B, nesalvat')
  })

  // ── Jakarinos r63 P2 ──
  it('răspuns INCOMPLET al funcției ({ ok: true, zi: "azi" } fără liste) = NU e succes: „NU sunt confirmate: răspuns neașteptat”, „Reîncearcă tichetele”, ecranul nu se închide; reluarea reușește', async () => {
    ref.bd = bd({ tichete: [{ data: { ok: true, zi: 'azi' } }] })
    const m = await deschideRaport()
    await bifeazaDefect(m, 'motor')
    await trimite(m)
    expect(m.text()).toContain('NU sunt confirmate: răspuns neașteptat de la server')
    expect(areButon(m, 'Reîncearcă tichetele')).toBe(true)
    await asteaptaIntoarcerea(m)
    expect(m.text()).toMatch(FORMULAR)                                // nu se închide pe un răspuns incomplet
    await m.apasa(m.buton('Reîncearcă tichetele'))
    await m.pana(() => m.text().includes('tichet deschis la Logistică'))
    expect(ref.bd.st.apeluri).toHaveLength(2); expect(ref.bd.st.salvari).toHaveLength(1)
    expect(areButon(m, 'Reîncearcă tichetele')).toBe(false)
  })

  it('după „Actualizează raportul” rubrica Rezumat arată rezumatul REFĂCUT de server pentru versiunea salvată, nu pe cel dinainte (O singură recitire, după apelul de tichete); versiunea din ecran rămâne cea confirmată (CAS)', async () => {
    ref.bd = bd({ raport: { id: RAPORT_ID, personal_snapshot: {}, poze: [], utilaje_snapshot: [],
      rezumat_sursa: 'automat', rezumat_text: 'Rezumat automat v3', rezumat_la: null, rezumat_de: null, rezumat_eroare: null, updated_at: null } })
    const m = await deschideRaport()
    expect(m.text()).toContain('Rezumat automat v3')
    await m.scrie(lucrariInput(m), 'completare')
    const n = ref.bd.st.cereri.length
    await trimite(m)
    expect(ref.bd.st.salvari).toHaveLength(1)
    await m.pana(() => m.text().includes('Rezumat automat v4'))
    expect(m.text()).not.toContain('Rezumat automat v3')
    // o singură citire a raportului, DUPĂ apelul de tichete (nu două citiri care să se întreacă — Jakarinos r3 P2)
    const dupa = ref.bd.st.cereri.slice(n).filter(c => /^(rpc:|rapoarte_zilnice:)/.test(c))
    expect(dupa).toEqual(['rpc:fn_raport_zilnic_salveaza', 'rpc:fn_raport_zilnic_tichete', 'rapoarte_zilnice:select'])
    await m.scrie(lucrariInput(m), 'completare 2')
    await trimite(m)
    expect(ref.bd.st.salvari[1].p_versiune).toBe(4)
    await m.pana(() => m.text().includes('Rezumat automat v5'))
  })

  // ── Jakarinos r3 P1: alt telefon salvează între salvarea confirmată de aici și apelul de tichete → tichetele s-au făcut pe conținutul lui ──
  it('alt telefon salvează raportul (50 kg) cât apelul de tichete pentru salvarea mea (5 kg) e în aer → NU „succes” cu 5 kg pe ecran: mesaj „altcineva a salvat”, fără închidere, fără reluare, ecranul neatins; la fel la „Reîncearcă tichetele”', async () => {
    ref.bd = bd({ tichete: [{ amanat: true }] })
    const m = await deschideRaport()
    await m.scrie(aprovInput(m), 'electrozi - 5 kg')
    await m.apasa(m.buton('Trimite raportul'))
    await m.pana(() => ref.bd.st.apeluri.length === 1)               // salvarea (v1) confirmată, tichetele în aer
    // alt telefon salvează v2 cu 50 kg; funcția de tichete citește raportul SALVAT (al lui) și răspunde cu cererea lui
    Object.assign(ref.bd.t.rapoarte_zilnice[0], { aprovizionare: 'electrozi - 50 kg', versiune_salvare: 2 })
    await m.act(async () => { ref.bd.st.elibereaza({ data: { ok: true, raport_id: RAPORT_ID, zi: 'azi', avarii: [], manuale: [], aprovizionare: { stare: 'noua', numar_tichet: 'TKT-2026-0950', responsabil: true } }, error: null }) })
    await m.pana(() => m.text().includes('altcineva a salvat acest raport'))
    expect(m.text()).not.toContain('Cererea de aprovizionare a plecat')
    expect(areButon(m, 'Reîncearcă tichetele')).toBe(false)
    expect(m.text()).not.toContain('Înapoi la meniu (raportul e salvat)')
    expect(m.text()).toContain('Alege din nou data ca să vezi ce e salvat acum')
    expect(aprovInput(m).value).toBe('electrozi - 5 kg')              // r5: fără reîncărcare automată — ecranul rămâne cum l-a lăsat omul
    await asteaptaIntoarcerea(m)
    expect(m.text()).toMatch(FORMULAR)                                // nu se închide
    expect(ref.bd.st.salvari).toHaveLength(1); expect(ref.bd.st.apeluri).toHaveLength(1)
    // aceeași gardă la reluare: tichetele picate, alt telefon salvează, omul apasă „Reîncearcă tichetele”
    curataTot(); ref.bd = bd({ tichete: [{ error: RETEA }] })
    const m2 = await deschideRaport()
    await m2.scrie(aprovInput(m2), 'electrozi - 5 kg')
    await trimite(m2)
    expect(areButon(m2, 'Reîncearcă tichetele')).toBe(true)
    Object.assign(ref.bd.t.rapoarte_zilnice[0], { aprovizionare: 'electrozi - 50 kg', versiune_salvare: 2 })
    await m2.apasa(m2.buton('Reîncearcă tichetele'))
    await m2.pana(() => m2.text().includes('altcineva a salvat acest raport'))
    expect(m2.text()).not.toContain('Cererea de aprovizionare a plecat')
    expect(areButon(m2, 'Reîncearcă tichetele')).toBe(false)
    expect(ref.bd.st.apeluri).toHaveLength(2)
    // omul a modificat ceva CÂT apelul era în aer (Jakarinos r4 P1): editările lui NU se șterg prin reîncărcare — rămân pe ecran, nesalvate
    curataTot(); ref.bd = bd({ tichete: [{ amanat: true }] })
    const m3 = await deschideRaport()
    await m3.scrie(aprovInput(m3), 'electrozi - 5 kg')
    await m3.apasa(m3.buton('Trimite raportul'))
    await m3.pana(() => ref.bd.st.apeluri.length === 1)
    await m3.scrie(lucrariInput(m3), 'scris cât se trimitea')
    Object.assign(ref.bd.t.rapoarte_zilnice[0], { aprovizionare: 'electrozi - 50 kg', versiune_salvare: 2 })
    await m3.act(async () => { ref.bd.st.elibereaza({ data: { ok: true, raport_id: RAPORT_ID, zi: 'azi', avarii: [], manuale: [], aprovizionare: { stare: 'noua', numar_tichet: 'TKT-2026-0950', responsabil: true } }, error: null }) })
    await m3.pana(() => m3.text().includes('altcineva a salvat acest raport'))
    expect(m3.text()).toContain('Ce ai modificat după apăsare NU a plecat')
    expect(lucrariInput(m3).value).toBe('scris cât se trimitea')       // păstrat, nu șters de o reîncărcare
    expect(aprovInput(m3).value).toBe('electrozi - 5 kg')               // formularul local, nu cel al celuilalt telefon
    expect(areButon(m3, 'Reîncearcă tichetele')).toBe(false)
    expect(butonTrimite(m3)?.textContent).toContain('Actualizează raportul')
    await asteaptaIntoarcerea(m3)
    expect(m3.text()).toMatch(FORMULAR); expect(lucrariInput(m3).value).toBe('scris cât se trimitea')
    expect(ref.bd.st.salvari).toHaveLength(1)
  })

  it('r5 (Astra 6.3 P1): omul scrie CÂT se recitește raportul (după răspunsul tichetelor), iar alt telefon a salvat → textul rămâne; la versiune identică nu se închide peste el', async () => {
    for (const strain of [true, false]) {
      curataTot(); ref.bd = bd()
      const m = await deschideRaport()
      await m.scrie(aprovInput(m), 'electrozi - 5 kg')
      const fromVechi = ref.bd.client.from; let elibereaza = null
      ref.bd.client.from = tabel => {
        if (tabel !== 'rapoarte_zilnice' || ref.bd.st.apeluri.length !== 1) return fromVechi(tabel)
        const q = { select: () => q, eq: () => q, maybeSingle: () => new Promise(ok => { elibereaza = () => ok({ data: { ...ref.bd.t.rapoarte_zilnice[0], versiune_salvare: strain ? 2 : 1 }, error: null }) }) }
        return q
      }
      await m.apasa(m.buton('Trimite raportul'))
      await m.pana(() => !!elibereaza)
      await m.scrie(lucrariInput(m), 'Montat 120 m')
      ref.bd.client.from = fromVechi
      await m.act(async () => { elibereaza() })
      await m.pana(() => m.text().includes('NU a plecat'))
      await asteaptaIntoarcerea(m)
      expect(m.text()).toMatch(FORMULAR)
      expect(lucrariInput(m).value).toBe('Montat 120 m')
      expect(m.text().includes('altcineva a salvat acest raport')).toBe(strain)
      expect(ref.bd.st.salvari).toHaveLength(1)
    }
  })

  it('recitirea raportului după tichete pică (rețea) → neconfirmat: „NU sunt confirmate”, „Reîncearcă tichetele”, fără închidere', async () => {
    ref.bd = bd()
    const m = await deschideRaport()
    await bifeazaDefect(m, 'motor')
    const fromVechi = ref.bd.client.from
    ref.bd.client.from = tabel => (tabel === 'rapoarte_zilnice' && ref.bd.st.apeluri.length === 1
      ? { select: () => ({ eq: () => ({ maybeSingle: () => Promise.resolve({ data: null, error: RETEA }) }) }) } : fromVechi(tabel))
    await trimite(m)
    expect(ref.bd.st.apeluri).toHaveLength(1)
    expect(m.text()).toContain('NU sunt confirmate: raportul salvat nu s-a putut reciti')
    expect(areButon(m, 'Reîncearcă tichetele')).toBe(true)
    await asteaptaIntoarcerea(m)
    expect(m.text()).toMatch(FORMULAR)
    ref.bd.client.from = fromVechi
    await m.apasa(m.buton('Reîncearcă tichetele'))
    await m.pana(() => m.text().includes('tichet deschis la Logistică'))
    expect(areButon(m, 'Reîncearcă tichetele')).toBe(false)
  })

  // ── Jakarinos r3 P1: o poză care nu s-a urcat nu se mai sare în tăcere ──
  it('o poză nu se poate urca → raportul NU se salvează (nimic trimis, mesaj clar), formularul rămâne „nesalvat”; la a doua apăsare pozele deja urcate nu se urcă iar și raportul pleacă cu toate', async () => {
    ref.bd = bd({ sites: [{ id: 1, name: 'Lucrare A' }, { id: 2, name: 'Lucrare B' }], urcariPicate: ['b.jpg'] })
    const m = await deschideRaport(1)
    const confirm = confirmFals(m, false)
    await alegePoze(m, [poza('a.jpg', 1), poza('b.jpg', 2)])
    await trimite(m)
    expect(ref.bd.st.salvari).toHaveLength(0); expect(ref.bd.st.apeluri).toHaveLength(0)
    expect(ref.bd.st.urcari.map(u => u.nume)).toEqual(['a.jpg'])
    expect(m.text()).toContain('1 din 2 poze noi nu au urcat („b.jpg”')   // livrarea B (T2): omul află câte au rămas și care
    expect(m.text()).toContain('Raportul NU s-a salvat')
    expect(areButon(m, 'Reîncearcă tichetele')).toBe(false)
    expect(butonTrimite(m)?.textContent).toContain('Trimite raportul')
    await m.scrie(m.d.querySelector('select'), '2')                   // formularul e nesalvat: schimbarea lucrării întreabă
    expect(confirm).toHaveBeenCalledTimes(1); expect(m.d.querySelector('select').value).toBe('1')
    expect(m.d.querySelectorAll('img').length).toBe(2)                // pozele sunt tot în formular
    ref.bd.st.urcariPicate.length = 0                                 // semnalul revine
    await trimite(m)
    expect(ref.bd.st.salvari).toHaveLength(1)
    expect(ref.bd.st.urcari.map(u => u.nume)).toEqual(['a.jpg', 'b.jpg'])   // a.jpg nu s-a urcat a doua oară
    expect(ref.bd.st.salvari[0].p_antet.poze).toEqual(ref.bd.st.urcari.map(u => u.path))
    expect(m.text()).toContain('Raport trimis cu succes')
  })

  // ── P1-5 (verificarea r63): declarat_la = PRIMA declarare a avariei, păstrat la resalvare; niciodată „acum” pentru o avarie veche ──
  it('declarat_la: apăsarea ✕ îl pune (momentul apăsării), ✓ îl scoate; la RESALVAREA raportului de azi momentul din snapshot se PĂSTREAZĂ (nu devine momentul resalvării)', async () => {
    ref.bd = bd()
    const m = await deschideRaport()
    const t0 = Date.now()
    await bifeazaDefect(m, 'motor')
    await trimite(m)
    const d1 = ref.bd.st.salvari[0].p_antet.utilaje_snapshot[0].declarat_la
    expect(d1).toMatch(ISO)
    expect(Date.parse(d1)).toBeGreaterThanOrEqual(t0); expect(Date.parse(d1)).toBeLessThanOrEqual(Date.now())
    // redeschis mai târziu (alt ecran), doar textul modificat → resalvat: declarat_la e tot d1
    await asteaptaIntoarcerea(m)
    await new Promise(r => setTimeout(r, 20))
    await m.apasa(m.buton('lucrare')); await m.pana(() => FORMULAR.test(m.text()))
    expect(m.text()).toContain('Există deja raport')
    await m.scrie(lucrariInput(m), 'text adăugat la 09:12')
    await trimite(m)
    expect(ref.bd.st.salvari).toHaveLength(2)
    expect(ref.bd.st.salvari[1].p_antet.utilaje_snapshot[0]).toMatchObject({ stare: 'nefunctional', declarat_la: d1 })
    // ✕ apăsat DIN NOU (altă defecțiune) = moment nou, mai nou decât d1
    await m.apasa(m.buton('✕'))
    await trimite(m)
    const d3 = ref.bd.st.salvari[2].p_antet.utilaje_snapshot[0].declarat_la
    expect(Date.parse(d3)).toBeGreaterThan(Date.parse(d1))
    // ✓ = funcțional, fără moment
    await m.apasa(m.buton('✓'))
    await trimite(m)
    expect(ref.bd.st.salvari[3].p_antet.utilaje_snapshot[0]).toMatchObject({ stare: 'functional', declarat_la: null })
  })

  it('declarat_la la pre-completare: utilaj „nefuncțional” din raportul anterior (Logistica îl ține Nefuncțional) → începutul zilei României a raportului anterior (nu null, nu „acum”, nu updated_at — poate fi o editare de după reparație); momentul din snapshot-ul anterior se păstrează', async () => {
    const SALVAT_PREV = `${IERI}T15:00:00.000Z`
    const prev = (snap, extra = {}) => ({ id: 54, data: IERI, updated_at: SALVAT_PREV, personal_snapshot: {}, poze: [], utilaje_snapshot: [snap], ...extra })
    const EX01 = { active_id: 7, cod: 'EX01', nume: 'Excavator', tip: 'Utilaj', stare: 'nefunctional', motiv: 'furtun spart' }
    ref.bd = bd({ raport: prev(EX01), stareLogistica: 'Nefunctional' })
    const m = await deschideRaport()
    expect(m.text()).toContain('EX01')
    expect(m.d.querySelector('input[placeholder="Ce problemă are?"]')?.value).toBe('furtun spart')
    await trimite(m)
    expect(ref.bd.st.salvari).toHaveLength(1)
    expect(ref.bd.st.salvari[0].p_data).toBe(AZI)
    const d1 = ref.bd.st.salvari[0].p_antet.utilaje_snapshot[0].declarat_la
    expect(ref.bd.st.salvari[0].p_antet.utilaje_snapshot).toEqual([expect.objectContaining({ active_id: 7, stare: 'nefunctional', declarat_la: inceputBuc(IERI) })])
    expect(d1).not.toBe(SALVAT_PREV)
    expect(Date.parse(d1)).toBeLessThan(Date.parse(SALVAT_PREV))       // reperul e ÎNAINTEA oricărei salvări a raportului anterior
    expect(Date.parse(d1)).toBeLessThan(Date.parse(IERI + 'T00:00:00Z'))   // și înaintea miezului nopții UTC (ora României e înainte)
    // snapshot-ul anterior avea deja momentul declarării (apăsarea ✕ de ieri): e aceeași avarie, momentul se poartă mai departe
    curataTot()
    const DECLARAT_IERI = `${IERI}T09:30:00.000Z`
    ref.bd = bd({ raport: prev({ ...EX01, declarat_la: DECLARAT_IERI }), stareLogistica: 'Nefunctional' })
    const m2 = await deschideRaport()
    await trimite(m2)
    expect(ref.bd.st.salvari[0].p_antet.utilaje_snapshot).toEqual([expect.objectContaining({ active_id: 7, stare: 'nefunctional', declarat_la: DECLARAT_IERI })])
    // raport anterior fără moment de salvare (rând vechi) → același reper: începutul zilei lui
    curataTot()
    ref.bd = bd({ raport: prev(EX01, { updated_at: undefined }), stareLogistica: 'Nefunctional' })
    const m3 = await deschideRaport()
    await trimite(m3)
    expect(ref.bd.st.salvari[0].p_antet.utilaje_snapshot[0].declarat_la).toBe(inceputBuc(IERI))
    // Logistica l-a pus înapoi pe Funcțional → funcțional, fără moment (nu e avarie)
    curataTot()
    ref.bd = bd({ raport: prev(EX01), stareLogistica: 'Functional' })
    const m4 = await deschideRaport()
    await trimite(m4)
    expect(ref.bd.st.salvari[0].p_antet.utilaje_snapshot).toEqual([expect.objectContaining({ active_id: 7, stare: 'functional', declarat_la: null })])
  })

  it('raportul de AZI resalvat: utilajul rămas „nefuncțional” fără moment în snapshot (client vechi) pleacă cu începutul zilei raportului (ora României), nu null, nu „acum”, nu updated_at (ultima salvare poate fi o editare de text de DUPĂ reparație)', async () => {
    const SALVAT_LA = `${AZI}T06:10:00.000Z`
    ref.bd = bd({ raport: { id: RAPORT_ID, updated_at: SALVAT_LA, personal_snapshot: {}, poze: [], utilaje_snapshot: [{ active_id: 7, cod: 'EX01', nume: 'Excavator', tip: 'Utilaj', stare: 'nefunctional', motiv: 'motor' }] } })
    const m = await deschideRaport()
    await trimite(m)
    expect(ref.bd.st.salvari[0].p_antet.utilaje_snapshot).toEqual([expect.objectContaining({ active_id: 7, stare: 'nefunctional', declarat_la: inceputBuc(AZI) })])
    // resalvat din același ecran: același reper (nu se regenerează)
    await m.scrie(lucrariInput(m), 'completare')
    await trimite(m)
    expect(ref.bd.st.salvari[1].p_antet.utilaje_snapshot[0].declarat_la).toBe(inceputBuc(AZI))
  })

  // ── Jakarinos r1 P1: utilaj Nefuncțional DOAR din Logistica (niciun raport anterior) — reperul e fixat la încărcare, nu luat la salvare ──
  it('utilaj Nefuncțional în Logistica, fără raport anterior → declarat_la = începutul zilei raportului (fixat la încărcare), NU momentul salvării; identic la resalvare; reparat (✓) după încărcare → null; ✕ din nou → momentul apăsării', async () => {
    ref.bd = bd({ stareLogistica: 'Nefunctional' })
    const m = await deschideRaport()
    expect(m.d.querySelector('input[placeholder="Ce problemă are?"]')?.value).toBe('Nefuncțional în Logistica')
    const t0 = Date.now()
    await trimite(m)
    const d1 = ref.bd.st.salvari[0].p_antet.utilaje_snapshot[0].declarat_la
    expect(d1).toBe(inceputBuc(AZI))
    expect(Date.parse(d1)).toBeLessThan(t0)                          // nu e „acum”: o reparație făcută după încărcare rămâne DUPĂ reper (R11b)
    await m.scrie(lucrariInput(m), 'completare')
    await trimite(m)
    expect(ref.bd.st.salvari[1].p_antet.utilaje_snapshot[0].declarat_la).toBe(d1)   // resalvarea nu regenerează reperul
    // omul îl trece pe ✓ (reparat între timp) → nicio avarie, fără moment
    await m.apasa(m.buton('✓'))
    await trimite(m)
    expect(ref.bd.st.salvari[2].p_antet.utilaje_snapshot[0]).toMatchObject({ stare: 'functional', declarat_la: null })
    // ✕ din nou = avarie nouă, declarată acum
    const t1 = Date.now()
    await m.apasa(m.buton('✕'))
    await trimite(m)
    const d4 = ref.bd.st.salvari[3].p_antet.utilaje_snapshot[0].declarat_la
    expect(Date.parse(d4)).toBeGreaterThanOrEqual(t1)
  })

  // ── Jakarinos r1 P1 (L24): pozele alese pe lucrarea A, comprimate cât omul trece pe B, nu intră în formularul lui B ──
  it('poze alese pe lucrarea A, lucrarea schimbată pe B cât se comprimă → la terminarea comprimării pozele NU intră în formularul lui B și nu pleacă pe B', async () => {
    ref.bd = bd({ sites: [{ id: 1, name: 'Lucrare A' }, { id: 2, name: 'Lucrare B' }] })
    const m = await deschideRaport(1)
    const confirm = confirmFals(m, true)                               // pozele în comprimare sunt „nesalvate”: ecranul întreabă, omul confirmă
    const poarta = amana()
    const bitmapVechi = globalThis.createImageBitmap
    globalThis.createImageBitmap = () => poarta.p.then(() => ({ width: 100, height: 100 }))
    try {
      await alegePoze(m, [poza('a.jpg', 1), poza('b.jpg', 2)])
      await alegeSite(m, 2)                                          // B, cât pozele lui A încă se comprimă
      expect(confirm).toHaveBeenCalledTimes(1)
      poarta.res(); await m.asteapta(12)
    } finally { globalThis.createImageBitmap = bitmapVechi }
    expect(m.d.querySelectorAll('img').length).toBe(0)
    await trimite(m)
    expect(ref.bd.st.salvari[0]).toMatchObject({ p_site: 2 })
    expect(ref.bd.st.salvari[0].p_antet.poze).toEqual([])
    expect(ref.bd.st.urcari).toEqual([])
  })

  it('tichetele au picat, omul alege poze; apasă „Reîncearcă tichetele” cât se comprimă → refuz explicit (întâi pozele, apoi „Actualizează raportul”), fără apel', async () => {
    ref.bd = bd({ tichete: [{ error: RETEA }] })
    const m = await deschideRaport()
    await bifeazaDefect(m, 'motor')
    await trimite(m)
    expect(ref.bd.st.apeluri).toHaveLength(1)
    const poarta = amana()
    const bitmapVechi = globalThis.createImageBitmap
    globalThis.createImageBitmap = () => poarta.p.then(() => ({ width: 100, height: 100 }))
    try {
      await alegePoze(m, [poza('a.jpg', 1)])
      await m.apasa(m.buton('Reîncearcă tichetele'))
      expect(m.text()).toContain('Pozele alese se pregătesc încă')
      expect(ref.bd.st.apeluri).toHaveLength(1)
      poarta.res(); await m.asteapta(12)
    } finally { globalThis.createImageBitmap = bitmapVechi }
    expect(butonTrimite(m)?.textContent).toContain('Actualizează raportul')
    expect(m.butoane().some(b => b.textContent.includes('Reîncearcă tichetele'))).toBe(false)
  })

  it('„azi” = ziua României: raportul nou pornește și pleacă pe data Europe/Bucharest, nu pe data UTC', async () => {
    ref.bd = bd()
    const m = await deschideRaport()
    expect(m.d.querySelector('input[type="date"]').value).toBe(AZI)
    expect(m.d.querySelector('input[type="date"]').max).toBe(AZI)
    await trimite(m)
    expect(ref.bd.st.salvari[0].p_data).toBe(AZI)
    // între 00:00 și 02:00 ora României data UTC e încă ieri; testul rulează la orice oră, deci regula se verifică și pe SURSĂ: ziua vine
    // din aziBucuresti (același helper ca HR / pontajul), nu din toISOString (UTC); limita de 7 zile se scade calendaristic din ea
    const src = readFileSync(fileURLToPath(new URL('./AppMobilManageri.jsx', import.meta.url)), 'utf8').replace(/\r\n/g, '\n')
    expect(src).toMatch(/^const azi = \(\) => aziBucuresti\(\)$/m)
    expect(src).toMatch(/^import \{ aziBucuresti \} from '\.\/hrDeciziiUtil\.js'/m)
    expect(src).not.toMatch(/const azi = \(\) => new Date\(\)\.toISOString\(\)/)
    expect(src).not.toMatch(/const minData = \(\) => new Date\(Date\.now\(\)/)
    expect(src).toMatch(/const minData = \(\) => \{ const \[a, l, z\] = azi\(\)\.split\('-'\)\.map\(Number\); return new Date\(Date\.UTC\(a, l - 1, z - ZILE_INAPOI\)\)/)
  })

  it('ecranul rămâne deschis după salvare (tichetele au picat), omul modifică textul și apasă „Actualizează raportul” → pozele urcate la prima salvare NU se urcă iar și nu apar de două ori în raport', async () => {
    ref.bd = bd({ tichete: [{ error: RETEA }] })
    const m = await deschideRaport()
    await bifeazaDefect(m, 'motor')
    await alegePoze(m, [poza('a.jpg', 1), poza('b.jpg', 2)])
    await trimite(m)
    expect(ref.bd.st.salvari).toHaveLength(1)
    expect(ref.bd.st.urcari.map(u => u.nume)).toEqual(['a.jpg', 'b.jpg'])
    const cai = ref.bd.st.salvari[0].p_antet.poze
    expect(cai).toHaveLength(2)
    expect(m.text()).toContain('NU sunt confirmate')                 // ecranul rămâne deschis
    await m.scrie(lucrariInput(m), 'completare după salvare')
    await trimite(m)
    expect(ref.bd.st.salvari).toHaveLength(2)
    expect(ref.bd.st.urcari.map(u => u.nume)).toEqual(['a.jpg', 'b.jpg'])   // nicio urcare în plus
    expect(ref.bd.st.salvari[1].p_antet.poze).toEqual(cai)                 // aceleași două căi, o singură dată
    expect(m.text()).toContain('Raport actualizat')
  })

  it('după confirmare, omul modifică ceva în cele 1,2 s dinaintea întoarcerii automate → ecranul NU se închide (rămâne „Actualizează raportul”, modificarea nu e pierdută)', async () => {
    ref.bd = bd()
    const m = await deschideRaport()
    await bifeazaDefect(m, 'motor')
    await trimite(m)
    expect(m.text()).toContain('Raport trimis cu succes')
    await m.scrie(lucrariInput(m), 'completare imediat după confirmare')
    await asteaptaIntoarcerea(m)
    expect(m.text()).toMatch(FORMULAR)                                // ecranul e tot deschis
    expect(butonTrimite(m)?.textContent).toContain('Actualizează raportul')
    expect(lucrariInput(m).value).toBe('completare imediat după confirmare')
    expect(ref.bd.st.salvari).toHaveLength(1)                        // nimic salvat pe tăcute, nimic pierdut
  })

  it('după confirmare, omul alege poze a căror comprimare durează peste fereastra de 1,2 s → ecranul NU se închide cât se comprimă; pozele intră în formular, rămâne „Actualizează raportul”', async () => {
    ref.bd = bd()
    const m = await deschideRaport()
    await bifeazaDefect(m, 'motor')
    await trimite(m)
    expect(m.text()).toContain('Raport trimis cu succes')
    // comprimarea (createImageBitmap) e ținută de test până o eliberează, ca pe un telefon lent cu poze mari
    const poarta = amana()
    const bitmapVechi = globalThis.createImageBitmap
    globalThis.createImageBitmap = () => poarta.p.then(() => ({ width: 100, height: 100 }))
    try {
      await alegePoze(m, [poza('a.jpg', 1), poza('b.jpg', 2)])
      await asteaptaIntoarcerea(m)                                   // trec cele 1,2 s cu pozele încă în lucru
      expect(m.text()).toMatch(FORMULAR)                             // ecranul e tot deschis
      poarta.res(); await m.asteapta(12)
    } finally { globalThis.createImageBitmap = bitmapVechi }
    expect(m.text()).toMatch(FORMULAR)
    expect(butonTrimite(m)?.textContent).toContain('Actualizează raportul')   // pozele au intrat în formular: e de salvat
    expect(m.d.querySelectorAll('img').length).toBe(2)
    expect(ref.bd.st.salvari).toHaveLength(1)
    await asteaptaIntoarcerea(m)
    expect(m.text()).toMatch(FORMULAR)                               // nici mai târziu nu se închide peste pozele nesalvate
  })
})
