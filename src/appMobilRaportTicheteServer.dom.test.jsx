// Test de ecran (jsdom + react-dom): raportul zilnic din /m (ecranul REAL AppMobilManageri → „Raport lucrare”) cu tichetele automate pe SERVER
// (fn_raport_zilnic_tichete, migrarea 20270323a). Telefonul NU mai scrie tichete / stări / probleme: după salvare cheamă O funcție cu id-ul
// raportului și povestește răspunsul; la eroare spune că tichetele nu sunt confirmate și oferă „Reîncearcă tichetele”. Clientul Supabase e FALS
// (tabele în memorie, RPC-urile raportului, răspunsuri / erori injectate pe funcția de tichete). Așteptările vin din regula de business (ce a
// plecat se spune; ce nu e confirmat se spune și se poate relua; telefonul nu mai scrie nimic direct), nu din cod (L25). Fără jsdom suita PICĂ.
// PRIMUL import: fereastra jsdom provizorie (react-router-dom încarcă react-dom înaintea montării; fără DOM câmpurile nu primesc textul)
import './chat/domTimpuriu.testutil.js'
import React from 'react'
import { afterAll, afterEach, expect, it, vi } from 'vitest'
import { MemoryRouter } from 'react-router-dom'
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
// clientul LEGAT de cont (creeazaClientPortalErp) e fals, dar cu aceeași regulă ca cel real: la fiecare cerere citește tokenul sesiunii și o
// trimite DOAR dacă e al contului legat; altfel răspunde ca garda comună (401 FARA_SESIUNE) și nimic nu ajunge în bază (vezi bd().legat)
vi.mock('./portal/portalClient.js', async orig => ({ ...(await orig()), creeazaClientPortalErp: (uid, citesteToken) => ref.bd.legat(uid, citesteToken) }))
// vremea nu face obiectul testului (și ar cere rețea)
vi.mock('./Meteo.jsx', () => ({ MeteoBadge: () => null }))
vi.mock('./MeteoZiXweather.jsx', () => ({ default: () => null }))
import AppMobilManageri from './AppMobilManageri.jsx'
import { subJwt } from './portal/portalLogica.js'

const UID = '00000000-0000-4000-8000-000000000700'
const ALT_UID = '00000000-0000-4000-8000-000000000701'
// ziua României (ecranul lucrează în Europe/Bucharest, nu în UTC — după 00:00 ora României data UTC e încă ziua de ieri; T8 din raportZilnicEcran.dom.test.jsx)
const ziBuc = (ms = Date.now()) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Bucharest', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(ms))
const AZI = ziBuc()
const IERI = ziBuc(Date.now() - 86400000)
const b64u = o => Buffer.from(JSON.stringify(o)).toString('base64url')
// tokenul sesiunii = al contului conectat ACUM (sub = uid), ca pe telefon după o conectare cu alt cont în alt tab
const tokenPentru = sub => `${b64u({ alg: 'HS256' })}.${b64u({ sub, role: 'authenticated' })}.semnatura-test`
const TOKEN = tokenPentru(UID)
const amana = () => { let res; const p = new Promise(r => { res = r }); return { p, res } }
// utilajul de pe șantierul 1 (alimentat azi → apare în raportul nou)
const ALIM = { site_id: 1, active_id: 7, cod_intern: 'EX01', nr_inmatriculare: '', marca: 'Excavator', model: 'Test', tip_categorie: 'Utilaj', ultima_alimentare: AZI }
const RAPORT_ID = 55
const SCRIERI = /^(tichete|tichete_asignati|logistica_active|logistica_probleme|logistica_probleme_jurnal|profiles):(insert|update)$/

/**
 * baza falsă: raport = rândul raportului deja salvat (re-editare) sau null; alimentari = utilajele văzute pe șantier;
 * tichete = coada de răspunsuri ale funcției de tichete ({ data } sau { error }); gol = răspuns „ca serverul” din raportul salvat;
 * salvareEroare = fn_raport_zilnic_salveaza refuză
 */
// proiect = { id, activitati, unitati } = lucrarea (cu proiect_id) are deviz: activitățile / obiectele pe care se scriu cantitățile;
// linii = cantitățile deja salvate pe raport ({ activitate_id, unitate_id, cantitate }); stareLogistica = starea utilajului 7 în Logistica
function bd({ raport = null, alimentari = [ALIM], tichete = [], salvareEroare = null, salvareAmanata = false, sites = [{ id: 1, name: 'Lucrare test' }], meteo = [], urcari = [],
  proiect = null, linii = [], stareLogistica = 'Functional' } = {}) {
  const t = {
    profiles: [{ id: UID, name: 'TEST MP', role: 'manager', is_owner: false }],
    profile_sites: sites.map(s => ({ profile_id: UID, site_id: s.id, sites: { id: s.id, name: s.name } })),
    sites: sites.map(s => ({ ...s, proiect_id: s.proiect_id ?? null, adresa: null, active: true })),
    v_active_santier_recent: alimentari, logistica_active: [{ id: 7, stare: stareLogistica }],
    rapoarte_zilnice: raport ? [{ site_id: 1, data: AZI, versiune_salvare: 3, ...raport }] : [],
    meteo_cache: meteo, v_pontaj_personal_santier: [], logistica_alimentari: [],
    executie_proiecte: proiect ? [{ id: proiect.id, raport_distributie: false }] : [],
    proiect_activitati: (proiect?.activitati || []).map(a => ({ proiect_id: proiect.id, ...a })),
    proiect_unitati: (proiect?.unitati || []).map(u => ({ proiect_id: proiect.id, ...u })),
    v_executie_tinte: [],
    raport_linii: linii.map(x => ({ ...x })),
  }
  // uidSesiune = contul sesiunii ACUM (testul îl poate schimba, ca o conectare cu alt cont în alt tab); ascultator = ascultătorul de cont al ecranului;
  // urcari = răspunsurile la urcarea pozelor, în ordine (null = reușește, { error } = pică), urcate = căile ajunse în Storage;
  // identitati = sub ce cont a plecat fiecare cerere a clientului legat (uid null = oprită: sesiunea nu mai era a contului legat);
  // poartaMeteo = citirea vremii e ținută de test (ca un server lent) până o eliberează; pica = tabelele a căror citire pică acum (rețea)
  const st = { t, cereri: [], salvari: [], apeluri: [], tichete, uidSesiune: UID, ascultator: null, raspUrcari: [...urcari], urcari: [], urcate: new Set(), identitati: [], poartaMeteo: null, pica: new Set() }
  const executa = (tabel, f) => {
    st.cereri.push(`${tabel}:${f.op}`)
    const randuri = (t[tabel] ||= [])
    if (f.op !== 'select') return { data: null, error: { message: 'scriere directă neașteptată în test: ' + tabel, code: '42501' }, status: 403 }
    if (st.pica.has(tabel)) return { data: null, error: { message: 'TypeError: Failed to fetch', code: '' }, status: 0 }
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
      getSession: async () => ({ data: { session: { access_token: tokenPentru(st.uidSesiune), user: { id: st.uidSesiune, email: 'mp@gazpet.ro' } } }, error: null }),
      getUser: async () => ({ data: { user: { id: st.uidSesiune, email: 'mp@gazpet.ro' } }, error: null }),
      onAuthStateChange: cb => { st.ascultator = cb; return { data: { subscription: { unsubscribe() { if (st.ascultator === cb) st.ascultator = null } } } } },
    },
    from: tabel => {
      const f = { op: 'select', filt: [], lim: null, unul: false }
      const q = {
        select: () => q, insert: () => { f.op = 'insert'; return q }, update: v => { f.op = 'update'; return q },
        eq: (c, v) => { f.filt.push(x => String(x[c]) === String(v)); return q },
        in: (c, a) => { f.filt.push(x => a.map(String).includes(String(x[c]))); return q },
        lt: (c, v) => { f.filt.push(x => x[c] < v); return q },
        gt: (c, v) => { f.filt.push(x => x[c] > v); return q },
        is: (c, v) => { f.filt.push(x => (v === null ? x[c] == null : x[c] === v)); return q },
        ilike: () => q, like: () => q, order: () => q, limit: n => { f.lim = n; return q },
        maybeSingle: () => { f.unul = true; return q }, single: () => { f.unul = true; return q },
        then: (a, b) => Promise.resolve().then(async () => { if (tabel === 'meteo_cache' && st.poartaMeteo) { st.meteoCeruta = true; await st.poartaMeteo } return executa(tabel, f) }).then(a, b),
      }
      return q
    },
    rpc: async (fn, args) => {
      const rand = () => t.rapoarte_zilnice.find(r => String(r.site_id) === String(args.p_site) && r.data === args.p_data) || null
      if (fn === 'fn_raport_zilnic_citeste') { const r = rand(); return { data: { versiune: r ? r.versiune_salvare : 0, linii: r ? t.raport_linii.map(x => ({ ...x })) : [], raport: r ? { ...r } : null, distributie: [] }, error: null } }
      if (fn === 'fn_raport_zilnic_salveaza') {
        st.salvari.push(args)
        const salveaza = () => {
          if (salvareEroare) return { data: null, error: salvareEroare }
          const v = (args.p_versiune || 0) + 1
          let r = rand()
          if (!r) { r = { id: RAPORT_ID, site_id: args.p_site, data: args.p_data, versiune_salvare: 0 }; t.rapoarte_zilnice.push(r) }
          Object.assign(r, args.p_antet, { versiune_salvare: v })
          // ca RPC-ul real (20261208a): p_linii null = liniile nu se ating; listă = liniile devin exact lista (goală = șterse)
          if (Array.isArray(args.p_linii)) t.raport_linii = args.p_linii.map(x => ({ ...x }))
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
          st.urcari.push({ path, nume: f.name })
          const r = st.raspUrcari.shift()
          if (r?.error) return { data: null, error: r.error }
          st.urcate.add(path); return { data: { path }, error: null }
        },
      }),
    },
  }
  // clientul LEGAT de cont (ca creeazaClientPortalErp): la FIECARE cerere citește tokenul sesiunii de acum și o lasă să treacă DOAR dacă e al
  // contului legat; altfel răspunsul e cel al gărzii comune (401 FARA_SESIUNE, cererea nu a plecat). Nu cheamă baza în locul cererii oprite.
  const legat = (uid, citesteToken) => {
    let activ = true
    const refuz = () => ({ data: null, error: { code: 'FARA_SESIUNE', message: 'Fără sesiune: cererea nu a fost trimisă', details: null, hint: null }, status: 401 })
    const poarta = async ce => {
      let tk = null
      try { tk = await citesteToken() } catch { tk = null }
      const sub = typeof tk === 'string' ? subJwt(tk) : null
      const ok = activ && sub === uid
      st.identitati.push({ ce, uid: ok ? sub : null, sesiune: sub })
      return ok
    }
    const c = {
      from: tabel => { const q = client.from(tabel); const then = q.then; q.then = (a, b) => poarta('select:' + tabel).then(ok => (ok ? then(a, b) : Promise.resolve(refuz()).then(a, b))); return q },
      rpc: async (fn, args) => ((await poarta('rpc:' + fn)) ? client.rpc(fn, args) : refuz()),
      // Storage nu trece prin garda REST: clientul real trimite cererea cu cheia publică (fără token de utilizator), iar bucket-ul o refuză
      // prin politicile lui — aici răspunsul lui Storage la o scriere fără cont (403), tot fără să atingă „baza” (nimic urcat)
      storage: { from: b => ({ ...client.storage.from(b), upload: async (...a) => ((await poarta('upload')) ? client.storage.from(b).upload(...a)
        : { data: null, error: { statusCode: '403', error: 'Unauthorized', message: 'new row violates row-level security policy' } }) }) },
    }
    return { client: c, uid, inchide() { activ = false }, activ: () => activ }
  }
  return { client, st, legat }
}

const PROFIL = { id: UID, is_owner: false, module_access: [], module_access_levels: {} }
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
// localStorage-ul telefonului (ciorna), păstrat cât ține testul; montarea îl pune pe fereastră înainte de a deschide raportul
const storageNou = () => { const mem = new Map(); return { mem, storage: { get length() { return mem.size }, key: i => [...mem.keys()][i] ?? null, getItem: k => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => { mem.set(k, String(v)) }, removeItem: k => { mem.delete(k) } } } }
const ciornaDin = mem => { const k = [...mem.keys()].find(x => x.startsWith('rz_ciorna|')); return k ? JSON.parse(mem.get(k)) : null }
const monteazaCuStorage = async storage => {
  const m = await monteaza(<MemoryRouter initialEntries={['/m']}><AppMobilManageri authProfile={PROFIL} authGata /></MemoryRouter>)
  Object.defineProperty(m.j.window, 'localStorage', { value: storage, configurable: true })
  return m
}
const redeschide = async m => { await m.apasa(m.buton('lucrare')); await m.pana(() => FORMULAR.test(m.text())) }
// lucrarea 1 are proiect cu o activitate „Săpătură” (m), fără obiecte: un singur bloc, cantitatea se scrie direct
const PROIECT = { id: 9, activitati: [{ id: 12, nume: 'Săpătură', um: 'm', ordine: 1, tip_raportare: 'cantitate', principala: false, sursa_executat: null, activ: true }], unitati: [] }
const SITE_CU_PROIECT = [{ id: 1, name: 'Lucrare test', proiect_id: 9 }]
const LINII_120 = [{ activitate_id: 12, unitate_id: null, cantitate: 120 }]
const cantInput = m => m.d.querySelector('input[inputmode="decimal"][placeholder="0"]')
const MSG_NECITITE = 'Cantitățile pe obiecte ale lucrării nu s-au putut citi'
const scrieriDirecte = () => ref.bd.st.cereri.filter(c => SCRIERI.test(c))
const RETEA = { message: 'TypeError: Failed to fetch', code: '' }

afterEach(() => { curataTot(); ref.bd = null })

domObligatoriu('/m raport zilnic: tichetele automate pe server (fn_raport_zilnic_tichete) — telefonul cheamă și povestește', () => {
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
    // salvarea și tichetele au plecat prin clientul LEGAT de contul ecranului (nu prin clientul comun, a cărui sesiune poate fi a altcuiva)
    expect(ref.bd.st.identitati.filter(x => /^rpc:fn_raport_zilnic_(salveaza|tichete)$/.test(x.ce)).map(x => x.uid)).toEqual([UID, UID])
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

  it('răspunsul întârzie, omul iese cu ← și deschide iar raportul → răspunsul vechi nu atinge ecranul nou și nu-l închide (L24; review r1 P2-8)', async () => {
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

  it('SALVAREA întârzie, omul iese cu ← și redeschide raportul, apoi sosesc salvarea veche și tichetele ei → ecranul nou nu e atins și nu se închide (review r2 P2-2)', async () => {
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

  // ── verificarea 6.3 r6 (Astra, 26.12.2026): punctele A de pe ecran ──
  it('(1) de pe lucrarea A (utilaj ✕ + „50 kg” în aprovizionare) pe lucrarea B → formularul lui B e gol: nimic din A nu pleacă drept tichet pe B', async () => {
    ref.bd = bd({ sites: [{ id: 1, name: 'Lucrare A' }, { id: 2, name: 'Lucrare B' }] })
    const m = await deschideRaport(1)
    await bifeazaDefect(m, 'furtun hidraulic spart')
    await m.scrie(aprovInput(m), 'electrozi E7018 - 50 kg')
    expect(m.text()).toContain('EX01')
    await alegeSite(m, 2)
    expect(aprovInput(m).value).toBe('')
    expect(m.text()).not.toContain('EX01')                            // utilajul (și avaria lui) e al lucrării A
    expect(m.text()).not.toContain('furtun hidraulic')
    await trimite(m)
    expect(ref.bd.st.salvari).toHaveLength(1)
    expect(ref.bd.st.salvari[0]).toMatchObject({ p_site: 2 })
    expect(ref.bd.st.salvari[0].p_antet).toMatchObject({ aprovizionare: null, utilaje_snapshot: [] })
    expect(m.text()).toContain('Raport trimis cu succes')
    expect(m.text()).not.toMatch(/tichet deschis la Logistică|Cererea de aprovizionare/)
  })

  it('(2) raport salvat cu 2 poze, o poză nouă nu urcă → raportul NU se resalvează (pozele vechi nu dispar din el); la reluare se salvează cu TOATE 3', async () => {
    const vechi = [`1/${AZI}/a.jpg`, `1/${AZI}/b.jpg`]
    ref.bd = bd({ raport: { id: RAPORT_ID, lucrari_efectuate: 'TEXT', personal_snapshot: {}, poze: vechi, utilaje_snapshot: [] }, urcari: [{ error: RETEA }, null] })
    const m = await deschideRaport()
    expect(m.d.querySelectorAll('img').length).toBe(2)
    await alegePoze(m, [poza('noua.jpg', 1)])
    expect(m.text()).toContain('3/12')
    await trimite(m)
    expect(ref.bd.st.salvari).toHaveLength(0)
    expect(m.text()).toContain('Raportul NU s-a salvat')
    expect(m.d.querySelectorAll('img').length).toBe(3)                 // nimic pierdut pe ecran: cele 2 vechi + cea nouă (neurcată încă)
    expect(ref.bd.st.t.rapoarte_zilnice[0].poze).toEqual(vechi)         // și nimic schimbat pe server
    await trimite(m)
    expect(ref.bd.st.salvari).toHaveLength(1)
    expect(ref.bd.st.salvari[0].p_antet.poze).toEqual([...vechi, ref.bd.st.urcari[0].path])
    expect(ref.bd.st.urcari.map(u => u.nume)).toEqual(['noua.jpg', 'noua.jpg'])   // aceeași poză, aceeași cale, din nou
    expect(ref.bd.st.urcari[1].path).toBe(ref.bd.st.urcari[0].path)
  })

  it('(3) reeditarea zilei de IERI nu trimite cheia meteo (vremea salvată atunci rămâne); raportul de AZI pleacă cu vremea din meteo_cache', async () => {
    const meteo = [{ site_id: 1, curent: { temp: 9 }, alerte: [{ titlu: 'ceață' }], actualizat_la: 'acum' }]
    ref.bd = bd({ raport: { id: RAPORT_ID, data: IERI, personal_snapshot: {}, poze: [], utilaje_snapshot: [], meteo: { temp: 3, sursa_la: 'ieri' } }, meteo })
    const m = await deschideRaport()
    await alegeZiua(m, IERI)
    await trimite(m)
    expect(ref.bd.st.salvari).toHaveLength(1)
    expect(ref.bd.st.salvari[0].p_data).toBe(IERI)
    expect('meteo' in ref.bd.st.salvari[0].p_antet).toBe(false)          // nici `meteo: null` (serverul ar șterge vremea de ieri)
    expect(ref.bd.st.t.rapoarte_zilnice[0].meteo).toEqual({ temp: 3, sursa_la: 'ieri' })
    curataTot(); ref.bd = bd({ meteo })
    const m2 = await deschideRaport()
    await trimite(m2)
    expect(ref.bd.st.salvari[0].p_antet.meteo).toMatchObject({ temp: 9, alerte: ['ceață'], sursa_la: 'acum' })
  })

  it('(4) contul sesiunii se schimbă cât raportul e deschis → formularul se închide (nimic nu pleacă în numele celuilalt cont)', async () => {
    ref.bd = bd()
    const m = await deschideRaport()
    await m.scrie(lucrariInput(m), 'text scris de contul vechi')
    expect(typeof ref.bd.st.ascultator).toBe('function')
    await m.act(async () => { ref.bd.st.uidSesiune = ALT_UID; ref.bd.st.ascultator('SIGNED_IN', { access_token: TOKEN, user: { id: ALT_UID } }) })
    await m.pana(() => !FORMULAR.test(m.text()))
    expect(m.text()).toContain('Contul cu care ești conectat s-a schimbat')
    expect(ref.bd.st.salvari).toHaveLength(0)
    expect(ref.bd.st.apeluri).toHaveLength(0)
  })

  it('(4b) ascultătorul nu a apucat să închidă ecranul: la „Trimite” contul sesiunii ≠ contul ecranului → raportul NU se salvează, mesaj clar', async () => {
    ref.bd = bd()
    const m = await deschideRaport()
    await bifeazaDefect(m, 'motor')
    ref.bd.st.uidSesiune = ALT_UID                                     // alt cont conectat în alt tab, fără eveniment ajuns încă aici
    await trimite(m)
    expect(ref.bd.st.salvari).toHaveLength(0)
    expect(ref.bd.st.apeluri).toHaveLength(0)
    expect(m.text()).toContain('Contul cu care ești conectat s-a schimbat între timp: raportul NU s-a salvat')
    expect(m.text()).not.toContain('succes')
  })

  it('(5) tichetele au picat, omul modifică raportul → „Reîncearcă tichetele” dispare, rămâne „Actualizează raportul”: salvează modificarea ȘI reia tichetele (niciodată succes + închidere peste modificări nesalvate)', async () => {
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

  it('(5b) tichetele au picat, omul modifică raportul și apasă ← → ecranul se închide (raportul E salvat), iar la redeschidere ciorna cu modificarea așteaptă, nu e pierdută și nu e „trimisă”', async () => {
    ref.bd = bd({ tichete: [{ error: RETEA }] })
    const { mem, storage } = storageNou()
    const m = await monteazaCuStorage(storage)
    await redeschide(m)
    await bifeazaDefect(m, 'motor')
    await trimite(m)
    expect(m.buton('Reîncearcă tichetele')).toBeTruthy()
    await m.scrie(lucrariInput(m), 'completare nesalvată')
    await m.apasa(m.buton('←'))
    expect(m.text()).not.toMatch(FORMULAR)
    expect(ref.bd.st.salvari).toHaveLength(1)                        // ieșirea nu salvează pe tăcute
    expect(ref.bd.st.apeluri).toHaveLength(1)                        // ... și nu reia tichetele pe tăcute
    expect([...mem.keys()].some(k => k.startsWith('rz_ciorna|'))).toBe(true)
    await redeschide(m)
    expect(m.text()).toContain('Am reluat ce scriseseși')             // ce a scris după salvare e pe telefon, omul alege
    expect(lucrariInput(m).value).toBe('completare nesalvată')
    expect(ref.bd.st.t.rapoarte_zilnice[0].lucrari_efectuate ?? null).toBe(null)   // pe server e ce s-a salvat la apăsare, nu completarea
  })

  // ── review Jakarinos r7 (P1 cantitățile): ciorna păstrează DOAR ce a atins omul; cantitățile salvate nu se șterg și nu se pierd ──
  it('(1a) r7: raport cu 120 m salvați; redeschis cât lucrarea nu se poate citi (cantități necitite) → omul schimbă textul și iese; redeschis cu citire bună → 120 m sunt tot acolo și pleacă la salvare (ciorna n-a acoperit cantitățile cu un bloc gol)', async () => {
    ref.bd = bd({ sites: SITE_CU_PROIECT, proiect: PROIECT, raport: { id: RAPORT_ID, personal_snapshot: {}, poze: [], utilaje_snapshot: [] }, linii: LINII_120 })
    const { mem, storage } = storageNou()
    const m = await monteazaCuStorage(storage)
    ref.bd.st.pica.add('sites')                                       // lucrarea (și proiectul ei) nu se poate citi: semnal slab
    await redeschide(m)
    expect(m.text()).toContain(MSG_NECITITE)                          // se spune; cantitățile nu se arată (nu se știu)
    expect(cantInput(m)).toBe(null)
    await m.scrie(lucrariInput(m), 'text modificat')
    await m.apasa(m.buton('←'))
    const c = ciornaDin(mem)
    expect(c?.continut).toEqual({ lucrari: 'text modificat', cantitatiNecitite: true })   // doar ce a atins omul + marcajul; niciun bloc gol
    expect(ref.bd.st.salvari).toHaveLength(0)
    ref.bd.st.pica.delete('sites')                                    // semnalul a revenit
    await redeschide(m)
    expect(m.text()).toContain('Am reluat ce scriseseși')
    expect(lucrariInput(m).value).toBe('text modificat')
    expect(cantInput(m)?.value).toBe('120')                           // cantitatea salvată e la locul ei, nu goală
    expect(m.text()).not.toContain(MSG_NECITITE)
    await trimite(m)
    expect(ref.bd.st.salvari).toHaveLength(1)
    expect(ref.bd.st.salvari[0].p_linii).toEqual(LINII_120)           // cantitățile pleacă neschimbate (nu [] = șterse)
    expect(ref.bd.st.salvari[0].p_antet.lucrari_efectuate).toBe('text modificat')
    expect(ref.bd.st.t.raport_linii).toEqual(LINII_120)
    expect(m.text()).toContain('Raport actualizat')
  })

  it('(1b) r7: omul schimbă 120 → 160 m și iese (ciorna are 160); redeschis cât lucrarea nu se poate citi → salvarea e OPRITĂ cu mesaj, ciorna cu 160 rămâne; redeschis cu citire bună → 160 se aplică și pleacă', async () => {
    ref.bd = bd({ sites: SITE_CU_PROIECT, proiect: PROIECT, raport: { id: RAPORT_ID, personal_snapshot: {}, poze: [], utilaje_snapshot: [] }, linii: LINII_120 })
    const { mem, storage } = storageNou()
    const m = await monteazaCuStorage(storage)
    await redeschide(m)
    expect(cantInput(m)?.value).toBe('120')
    await m.scrie(cantInput(m), '160')
    await m.apasa(m.buton('←'))
    expect(ciornaDin(mem)?.continut).toEqual({ cantitati: { '-:12': '160' } })   // pe celulă (obiect × activitate), nu lista de blocuri
    ref.bd.st.pica.add('sites')
    await redeschide(m)
    expect(m.text()).toContain(MSG_NECITITE)
    expect(m.text()).toContain('Cantitățile din ciornă NU s-au putut pune încă')   // omul află că cei 160 m așteaptă pe telefon
    await trimite(m)
    expect(ref.bd.st.salvari).toHaveLength(0)                        // nimic trimis: nici [] peste 120, nici null cu ciorna ștearsă
    expect(m.text()).toContain('Raportul NU se trimite')
    expect(ciornaDin(mem)?.continut.cantitati).toEqual({ '-:12': '160' })   // cei 160 m sunt tot pe telefon
    expect(ref.bd.st.t.raport_linii).toEqual(LINII_120)              // pe server tot 120
    await m.scrie(lucrariInput(m), 'scris cât nu se citeau cantitățile')
    await m.apasa(m.buton('←'))
    // ciorna rescrisă cât cantitățile erau necitite: textul nou + cei 160 m păstrați neatinși + marcajul
    expect(ciornaDin(mem)?.continut).toEqual({ lucrari: 'scris cât nu se citeau cantitățile', cantitati: { '-:12': '160' }, cantitatiNecitite: true })
    ref.bd.st.pica.delete('sites')
    await redeschide(m)
    expect(m.text()).toContain('Am reluat ce scriseseși')
    expect(cantInput(m)?.value).toBe('160')
    await trimite(m)
    expect(ref.bd.st.salvari).toHaveLength(1)
    expect(ref.bd.st.salvari[0].p_linii).toEqual([{ activitate_id: 12, unitate_id: null, cantitate: 160 }])
    expect(ref.bd.st.t.raport_linii).toEqual([{ activitate_id: 12, unitate_id: null, cantitate: 160 }])
    expect(m.text()).toContain('Raport actualizat')
    expect(ciornaDin(mem)).toBe(null)                                 // ciorna e cuprinsă în ce s-a salvat → nu mai are rost
  })

  it('(1c) r7: ciorna nu se creează doar din deschiderea unui raport cu cantități necitite (nimic atins = nimic de păstrat)', async () => {
    ref.bd = bd({ sites: SITE_CU_PROIECT, proiect: PROIECT, raport: { id: RAPORT_ID, personal_snapshot: {}, poze: [], utilaje_snapshot: [] }, linii: LINII_120 })
    const { mem, storage } = storageNou()
    const m = await monteazaCuStorage(storage)
    ref.bd.st.pica.add('sites')
    await redeschide(m)
    await m.apasa(m.buton('←'))
    expect(ciornaDin(mem)).toBe(null)
  })

  // ── review Jakarinos r7 r1 (P1): ciorna pe celule — o activitate nouă pe server NU dispare când se aplică ciorna; lucrarea fără rând = necitită ──
  it('(1d) r7 r1: ciorna are A = 160; între timp pe server sunt A = 120 și activitatea nouă B = 50 → ciorna aplicată dă A = 160 ȘI B = 50; salvarea trimite ambele (B nu e șters)', async () => {
    ref.bd = bd({ sites: SITE_CU_PROIECT, proiect: PROIECT, raport: { id: RAPORT_ID, personal_snapshot: {}, poze: [], utilaje_snapshot: [] }, linii: LINII_120 })
    const { mem, storage } = storageNou()
    const m = await monteazaCuStorage(storage)
    await redeschide(m)
    await m.scrie(cantInput(m), '160')
    await m.apasa(m.buton('←'))
    expect(ciornaDin(mem)?.continut).toEqual({ cantitati: { '-:12': '160' } })
    // alt telefon / biroul: activitatea B (13) apare în proiect și raportul primește B = 50 (aceeași versiune: ciorna se aplică singură)
    ref.bd.st.t.proiect_activitati.push({ proiect_id: 9, id: 13, nume: 'Umplutură', um: 'mc', ordine: 2, tip_raportare: 'cantitate', principala: false, sursa_executat: null, activ: true })
    ref.bd.st.t.raport_linii.push({ activitate_id: 13, unitate_id: null, cantitate: 50 })
    await redeschide(m)
    expect(m.text()).toContain('Am reluat ce scriseseși')
    const inputuri = [...m.d.querySelectorAll('input[inputmode="decimal"][placeholder="0"]')].map(i => i.value)
    expect(inputuri).toEqual(['160', '50'])                           // A din ciornă, B de pe server
    await trimite(m)
    expect(ref.bd.st.salvari).toHaveLength(1)
    expect(ref.bd.st.salvari[0].p_linii).toEqual([{ activitate_id: 12, unitate_id: null, cantitate: 160 }, { activitate_id: 13, unitate_id: null, cantitate: 50 }])
    expect(ciornaDin(mem)).toBe(null)
  })

  it('(1d-b) r7 r1: aceeași situație pe ALTĂ versiune („Folosește ciorna”): celulele ciornei peste ce a salvat colegul, B rămâne', async () => {
    ref.bd = bd({ sites: SITE_CU_PROIECT, proiect: PROIECT, raport: { id: RAPORT_ID, personal_snapshot: {}, poze: [], utilaje_snapshot: [] }, linii: LINII_120 })
    const { mem, storage } = storageNou()
    const m = await monteazaCuStorage(storage)
    await redeschide(m)
    await m.scrie(cantInput(m), '160')
    await m.apasa(m.buton('←'))
    ref.bd.st.t.proiect_activitati.push({ proiect_id: 9, id: 13, nume: 'Umplutură', um: 'mc', ordine: 2, tip_raportare: 'cantitate', principala: false, sursa_executat: null, activ: true })
    ref.bd.st.t.raport_linii.push({ activitate_id: 13, unitate_id: null, cantitate: 50 })
    ref.bd.st.t.rapoarte_zilnice[0].versiune_salvare = 4                // colegul a salvat: altă versiune → omul alege
    await redeschide(m)
    await m.apasa(m.buton('Folosește ciorna'))
    const inputuri = [...m.d.querySelectorAll('input[inputmode="decimal"][placeholder="0"]')].map(i => i.value)
    expect(inputuri).toEqual(['160', '50'])
    await trimite(m)
    expect(ref.bd.st.salvari[0].p_linii).toEqual([{ activitate_id: 12, unitate_id: null, cantitate: 160 }, { activitate_id: 13, unitate_id: null, cantitate: 50 }])
    expect(ciornaDin(mem)).toBe(null)
  })

  it('(1e) r7 r1: lucrarea răspunde „niciun rând” fără eroare → tot „cantități necitite” (nu „lucrare fără proiect”): salvarea e oprită, ciorna cu 160 rămâne', async () => {
    ref.bd = bd({ sites: SITE_CU_PROIECT, proiect: PROIECT, raport: { id: RAPORT_ID, personal_snapshot: {}, poze: [], utilaje_snapshot: [] }, linii: LINII_120 })
    const { mem, storage } = storageNou()
    const m = await monteazaCuStorage(storage)
    await redeschide(m)
    await m.scrie(cantInput(m), '160')
    await m.apasa(m.buton('←'))
    const randSite = ref.bd.st.t.sites.splice(0, 1)                    // rândul lucrării nu vine (fără eroare)
    await redeschide(m)
    expect(m.text()).toContain(MSG_NECITITE)
    expect(cantInput(m)).toBe(null)
    await trimite(m)
    expect(ref.bd.st.salvari).toHaveLength(0)                        // nimic trimis (nici p_linii null cu ciorna ștearsă)
    expect(m.text()).toContain('Raportul NU se trimite')
    expect(ciornaDin(mem)?.continut.cantitati).toEqual({ '-:12': '160' })
    await m.apasa(m.buton('←'))
    expect(ciornaDin(mem)?.continut.cantitati).toEqual({ '-:12': '160' })   // ieșirea nu a acoperit cei 160 m
    ref.bd.st.t.sites.push(...randSite)
    await redeschide(m)
    expect(cantInput(m)?.value).toBe('160')
  })

  // ── review Jakarinos r7 r2 (P1): golirea din ciornă nu se pierde când lucrarea nu mai are activități care s-o poarte ──
  it('(1f) r7 r2: omul golește cei 120 m (ciorna are golirea „”); proiectul nu mai întoarce activități, dar raportul are linia salvată → „necitite”: salvarea e oprită, ciorna cu golirea rămâne, linia e tot pe server; cu activitățile înapoi golirea se aplică și pleacă ([] = șters)', async () => {
    ref.bd = bd({ sites: SITE_CU_PROIECT, proiect: PROIECT, raport: { id: RAPORT_ID, personal_snapshot: {}, poze: [], utilaje_snapshot: [] }, linii: LINII_120 })
    const { mem, storage } = storageNou()
    const m = await monteazaCuStorage(storage)
    await redeschide(m)
    expect(cantInput(m).value).toBe('120')
    await m.scrie(cantInput(m), '')
    await m.apasa(m.buton('←'))
    expect(ciornaDin(mem)?.continut).toEqual({ cantitati: { '-:12': '' } })   // golirea explicită, pe celulă
    const acts = ref.bd.st.t.proiect_activitati.splice(0)                 // proiectul nu mai are activități (dezlegat / schimbat), fără eroare
    await redeschide(m)
    expect(m.text()).toContain(MSG_NECITITE)
    expect(cantInput(m)).toBe(null)
    await trimite(m)
    expect(ref.bd.st.salvari).toHaveLength(0)                            // nimic trimis: p_linii null ar fi lăsat linia și ar fi „cuprins” golirea
    expect(m.text()).toContain('Raportul NU se trimite')
    expect(ref.bd.st.t.raport_linii).toEqual(LINII_120)                  // linia e tot pe server
    expect(ciornaDin(mem)?.continut.cantitati).toEqual({ '-:12': '' })    // golirea e tot pe telefon
    await m.apasa(m.buton('←'))
    expect(ciornaDin(mem)?.continut.cantitati).toEqual({ '-:12': '' })
    ref.bd.st.t.proiect_activitati.push(...acts)
    await redeschide(m)
    expect(m.text()).toContain('Am reluat ce scriseseși')
    expect(cantInput(m)?.value).toBe('')                                  // golirea aplicată peste cei 120 de pe server
    await trimite(m)
    expect(ref.bd.st.salvari).toHaveLength(1)
    expect(ref.bd.st.salvari[0].p_linii).toEqual([])                     // [] = liniile șterse (ce a vrut omul)
    expect(ref.bd.st.t.raport_linii).toEqual([])
    expect(ciornaDin(mem)).toBe(null)
  })

  // ── review Jakarinos r7 (P1 avaria): declarat_la mereu completat; la pre-completare = momentul raportului anterior ──
  it('(4) r7: utilaj „nefuncțional” pre-completat din raportul anterior (Logistica îl ține Nefuncțional) → snapshot-ul pleacă cu declarat_la = momentul raportului anterior (nu null, nu „acum”); momentul din snapshot-ul anterior se păstrează', async () => {
    const MOMENT_PREV = `${IERI}T15:00:00.000Z`
    const prev = (snap, extra = {}) => ({ id: 54, data: IERI, updated_at: MOMENT_PREV, personal_snapshot: {}, poze: [], utilaje_snapshot: [snap], ...extra })
    const EX01 = { active_id: 7, cod: 'EX01', nume: 'Excavator', tip: 'Utilaj', stare: 'nefunctional', motiv: 'furtun spart' }
    ref.bd = bd({ raport: prev(EX01), stareLogistica: 'Nefunctional' })
    const m = await deschideRaport()
    expect(m.text()).toContain('EX01')
    expect(m.d.querySelector('input[placeholder="Ce problemă are?"]')?.value).toBe('furtun spart')
    await trimite(m)
    expect(ref.bd.st.salvari).toHaveLength(1)
    expect(ref.bd.st.salvari[0].p_data).toBe(AZI)
    expect(ref.bd.st.salvari[0].p_antet.utilaje_snapshot).toEqual([expect.objectContaining({ active_id: 7, stare: 'nefunctional', declarat_la: MOMENT_PREV })])
    // snapshot-ul anterior avea deja momentul declarării (apăsarea ✕ de ieri): e aceeași avarie, momentul se poartă mai departe
    curataTot()
    const DECLARAT_IERI = `${IERI}T09:30:00.000Z`
    ref.bd = bd({ raport: prev({ ...EX01, declarat_la: DECLARAT_IERI }), stareLogistica: 'Nefunctional' })
    const m2 = await deschideRaport()
    await trimite(m2)
    expect(ref.bd.st.salvari[0].p_antet.utilaje_snapshot).toEqual([expect.objectContaining({ active_id: 7, stare: 'nefunctional', declarat_la: DECLARAT_IERI })])
    // raport anterior fără moment de salvare (rând vechi) → începutul zilei lui, tot nu null
    curataTot()
    ref.bd = bd({ raport: prev(EX01, { updated_at: undefined }), stareLogistica: 'Nefunctional' })
    const m3 = await deschideRaport()
    await trimite(m3)
    expect(ref.bd.st.salvari[0].p_antet.utilaje_snapshot[0].declarat_la).toBe(new Date(IERI).toISOString())
    // Logistica l-a pus înapoi pe Funcțional → funcțional, fără moment (nu e avarie)
    curataTot()
    ref.bd = bd({ raport: prev(EX01), stareLogistica: 'Functional' })
    const m4 = await deschideRaport()
    await trimite(m4)
    expect(ref.bd.st.salvari[0].p_antet.utilaje_snapshot).toEqual([expect.objectContaining({ active_id: 7, stare: 'functional', declarat_la: null })])
  })

  it('(4b) r7: raportul de AZI resalvat: utilajul rămas „nefuncțional” fără moment în snapshot (client vechi) pleacă cu momentul ultimei salvări a raportului, nu null', async () => {
    const SALVAT_LA = `${AZI}T06:10:00.000Z`
    ref.bd = bd({ raport: { id: RAPORT_ID, updated_at: SALVAT_LA, personal_snapshot: {}, poze: [], utilaje_snapshot: [{ active_id: 7, cod: 'EX01', nume: 'Excavator', tip: 'Utilaj', stare: 'nefunctional', motiv: 'motor' }] } })
    const m = await deschideRaport()
    await trimite(m)
    expect(ref.bd.st.salvari[0].p_antet.utilaje_snapshot).toEqual([expect.objectContaining({ active_id: 7, stare: 'nefunctional', declarat_la: SALVAT_LA })])
  })

  it('(6) „azi” = ziua României: raportul nou pleacă pe data Europe/Bucharest, nu pe data UTC (T8 din raportZilnicEcran.dom.test.jsx acoperă trecerea de la 22:00 UTC)', async () => {
    ref.bd = bd()
    const m = await deschideRaport()
    expect(m.d.querySelector('input[type="date"]').value).toBe(AZI)
    await trimite(m)
    expect(ref.bd.st.salvari[0].p_data).toBe(AZI)
  })

  it('(7) utilaj din raportul salvat doar cu număr de înmatriculare (fără cod) → la reeditare numărul se vede și se salvează la loc, nu se pierde', async () => {
    ref.bd = bd({ alimentari: [], raport: { id: RAPORT_ID, personal_snapshot: {}, poze: [],
      utilaje_snapshot: [{ active_id: 8, cod: '', inmatriculare: 'PH 01 ABC', nume: 'Camion', tip: 'Auto', stare: 'functional', motiv: null, alimentat: true }] } })
    const m = await deschideRaport()
    expect(m.text()).toContain('PH 01 ABC')
    await trimite(m)
    expect(ref.bd.st.salvari).toHaveLength(1)
    expect(ref.bd.st.salvari[0].p_antet.utilaje_snapshot).toEqual([expect.objectContaining({ active_id: 8, inmatriculare: 'PH 01 ABC', nume: 'Camion', stare: 'functional' })])
  })

  it('(8) identitatea e legată de cereri: contul sesiunii se schimbă cât se așteaptă vremea (ecranul se închide între timp) → salvarea și tichetele NU pleacă (nici sub contul nou, nici cu numele celui vechi)', async () => {
    ref.bd = bd({ meteo: [{ site_id: 1, curent: { temp: 5 }, alerte: [], actualizat_la: 'acum' }] })
    const m = await deschideRaport()
    await bifeazaDefect(m, 'motor')
    const poarta = amana(); ref.bd.st.poartaMeteo = poarta.p             // serverul „ține” citirea vremii
    await m.apasa(butonTrimite(m))
    await m.pana(() => ref.bd.st.meteoCeruta === true)                 // vremea e cerută și așteaptă răspunsul serverului
    expect(ref.bd.st.salvari).toHaveLength(0)
    // alt cont se conectează în alt tab; ascultătorul închide ecranul; apoi vremea sosește și salvarea pornită ar continua…
    await m.act(async () => { ref.bd.st.uidSesiune = ALT_UID; ref.bd.st.ascultator('SIGNED_IN', { access_token: tokenPentru(ALT_UID), user: { id: ALT_UID } }) })
    await m.pana(() => !FORMULAR.test(m.text()))
    poarta.res(); await m.asteapta(30)
    expect(ref.bd.st.salvari).toHaveLength(0)                        // …dar nu pleacă: sesiunea nu mai e a contului cu care s-a completat raportul
    expect(ref.bd.st.apeluri).toHaveLength(0)
    // vremea a fost cerută sub contul ecranului; salvarea a fost oprită de clientul legat (sesiunea era deja a celuilalt cont); nimic sub contul nou
    expect(ref.bd.st.identitati.filter(x => x.ce === 'select:meteo_cache').map(x => x.uid)).toEqual([UID])
    expect(ref.bd.st.identitati.filter(x => x.ce === 'rpc:fn_raport_zilnic_salveaza')).toEqual([{ ce: 'rpc:fn_raport_zilnic_salveaza', uid: null, sesiune: ALT_UID }])
    expect(ref.bd.st.identitati.filter(x => x.uid === ALT_UID)).toEqual([])
  })

  it('(9) după confirmare, omul modifică ceva în cele 1,2 s dinaintea întoarcerii automate → ecranul NU se închide (rămâne „Actualizează raportul”, modificarea nu e pierdută)', async () => {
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

  it('(10) după confirmare, omul alege poze a căror comprimare durează peste fereastra de 1,2 s → ecranul NU se închide cât se comprimă; pozele intră în formular, rămâne „Actualizează raportul”', async () => {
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
