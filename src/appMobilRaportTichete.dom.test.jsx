// Test de ecran (jsdom + react-dom): raportul zilnic din /m (ecranul REAL AppMobilManageri → „Raport lucrare”) și tichetele automate de după
// salvare: utilaj „✕ nefuncțional” → tichet la mecanic + problemă în Probleme Parc; „Aprovizionare materiale” → tichet la Achiziții.
// Regresia reparată: după #1046 contul autorului nu mai era citit (nume nedeclarat → ReferenceError înghițit de try/catch): tichetele nu
// plecau, iar ecranul spunea „succes”. Clientul Supabase e FALS (tabele în memorie, filtrele folosite de ecran, RPC-urile raportului, erori
// injectate pe tipul cererii). Așteptările vin din regula de business (tichetul pleacă cu autorul = contul logat; un pas eșuat se SPUNE;
// zilele trecute nu trimit tichete; alt șantier nu moștenește aprovizionarea), nu din cod (L25). Fără jsdom suita PICĂ explicit.
// PRIMUL import: fereastra jsdom provizorie (react-router-dom încarcă react-dom înaintea montării; fără DOM câmpurile nu primesc textul)
import './chat/domTimpuriu.testutil.js'
import React from 'react'
import { afterEach, expect, it, vi } from 'vitest'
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
vi.mock('./portal/portalClient.js', async orig => ({ ...(await orig()), creeazaClientPortalErp: () => { throw new Error('fără portal în acest test') } }))
// vremea nu face obiectul testului (și ar cere rețea)
vi.mock('./Meteo.jsx', () => ({ MeteoBadge: () => null }))
vi.mock('./MeteoZiXweather.jsx', () => ({ default: () => null }))
import AppMobilManageri from './AppMobilManageri.jsx'

const UID = '00000000-0000-4000-8000-000000000700', MIT = '00000000-0000-4000-8000-000000000701', KOS = '00000000-0000-4000-8000-000000000702'
// ziua calendaristică din România (independent de helperul ecranului): între 00:00 și 02:00 ora României ziua UTC e încă „ieri”
const ziRo = d => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Bucharest', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d)
const AZI = ziRo(new Date())
const IERI = ziRo(new Date(Date.now() - 86400000))
const b64u = o => Buffer.from(JSON.stringify(o)).toString('base64url')
const TOKEN = `${b64u({ alg: 'HS256' })}.${b64u({ sub: UID, role: 'authenticated' })}.semnatura-test`
// utilajul de pe șantierul 1 (alimentat azi → apare în raportul nou), funcțional în Logistica
const ALIM = { site_id: 1, active_id: 7, cod_intern: 'EX01', nr_inmatriculare: '', marca: 'Excavator', model: 'Test', tip_categorie: 'Utilaj', ultima_alimentare: AZI }
const RAPORT_ID = 55
const likeRe = (p, fl) => new RegExp('^' + p.split('%').map(s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('.*') + '$', fl)
const ERR_403 = { error: { message: 'new row violates row-level security policy', code: '42501' }, status: 403 }

/**
 * baza falsă: raport = rândul raportului deja salvat (re-editare) sau null; alimentari = utilajele văzute pe șantier; tichete / probleme /
 * jurnal = rândurile existente; erori = { 'tabel:op': [ {error,status} | null, ... ] } (coadă: fiecare cerere de acel fel ia următoarea);
 * santiere = câte lucrări are contul (1 = aleasă automat; 2 = se alege din listă)
 */
function bd({ raport = null, alimentari = [ALIM], tichete = [], probleme = [], jurnal = [], erori = {}, active = [{ id: 7, stare: 'Functional' }], santiere = 1,
  faraKostas = false } = {}) {
  const lucrari = [{ id: 1, name: 'Lucrare test' }, { id: 2, name: 'Lucrare doi' }].slice(0, santiere)
  const t = {
    profiles: [{ id: UID, name: 'TEST MP', role: 'manager', is_owner: false }, { id: MIT, name: 'MITRACHE TEST' }, ...(faraKostas ? [] : [{ id: KOS, name: 'KOSTAS TEST' }])],
    profile_sites: lucrari.map(s => ({ profile_id: UID, site_id: s.id, sites: { ...s } })),
    sites: lucrari.map(s => ({ ...s, proiect_id: null, adresa: null, active: true })),
    v_active_santier_recent: alimentari, logistica_active: active.map(x => ({ ...x })),
    tichete: tichete.map(x => ({ ...x })), tichete_asignati: [], logistica_probleme: probleme.map(x => ({ ...x })),
    logistica_probleme_jurnal: jurnal.map(x => ({ ...x })),
    rapoarte_zilnice: raport ? [{ site_id: 1, data: AZI, versiune_salvare: 3, ...raport }] : [],
    meteo_cache: [], v_pontaj_personal_santier: [], logistica_alimentari: [],
  }
  let urm = 5000
  const st = { t, cereri: [], salvari: [], erori }
  const executa = (tabel, f) => {
    const cheie = `${tabel}:${f.op}`
    st.cereri.push(cheie)
    // erorile se pot ținti și pe forma cererii: „profiles:select:ilike” (căutarea responsabilului), „tichete:select:order” (ultimul număr)
    const e = (st.erori[`${cheie}:${f.il ? 'ilike' : f.ord ? 'order' : ''}`] || st.erori[cheie] || []).shift()
    if (e) return { data: null, error: e.error, status: e.status }
    const randuri = (t[tabel] ||= [])
    if (f.op === 'insert') {
      const noi = (Array.isArray(f.val) ? f.val : [f.val]).map(r => ({ id: ++urm, ...r }))
      randuri.push(...noi)
      return { data: f.sel ? (f.unul ? { id: noi[0].id } : noi.map(x => ({ id: x.id }))) : null, error: null, status: 201 }
    }
    let r = randuri.filter(x => f.filt.every(p => p(x)))
    if (f.op === 'update') { r.forEach(x => Object.assign(x, f.val)); return { data: f.sel ? r.map(x => ({ id: x.id })) : null, error: null, status: 200 } }
    if (f.ord) r = [...r].sort((a, b) => (a[f.ord[0]] > b[f.ord[0]] ? 1 : a[f.ord[0]] < b[f.ord[0]] ? -1 : 0) * (f.ord[1] ? 1 : -1))
    if (f.lim != null) r = r.slice(0, f.lim)
    r = r.map(x => (f.col ? Object.fromEntries(f.col.map(c => [c, x[c]])) : { ...x }))
    return { data: f.unul ? r[0] || null : r, error: null, status: 200 }
  }
  const client = {
    auth: {
      getSession: async () => ({ data: { session: { access_token: TOKEN, user: { id: UID, email: 'mp@gazpet.ro' } } }, error: null }),
      // st.getUserEroare se pune din test ABIA înainte de trimitere (la pornire ecranul citește și el contul; acolo trebuie să meargă)
      getUser: async () => {
        if (st.getUserArunca) throw new Error(st.getUserArunca)
        return st.getUserEroare ? { data: { user: null }, error: st.getUserEroare } : { data: { user: { id: UID, email: 'mp@gazpet.ro' } }, error: null }
      },
      onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }),
    },
    from: tabel => {
      const f = { op: 'select', filt: [], ord: null, lim: null, unul: false, val: null, sel: false, col: null }
      const q = {
        // coloanele cerute se și RESPECTĂ (ca PostgREST): o coloană necerută lipsește din rând (listă simplă; '*' / relații = tot rândul)
        select: (c) => { if (f.op !== 'select') f.sel = true; f.col = typeof c === 'string' && c !== '*' && !/[()]/.test(c) ? c.split(',').map(s => s.trim()).filter(Boolean) : null; return q },
        insert: v => { f.op = 'insert'; f.val = v; return q },
        update: v => { f.op = 'update'; f.val = v; return q },
        eq: (c, v) => { f.filt.push(x => String(x[c]) === String(v)); return q },
        in: (c, a) => { f.filt.push(x => a.map(String).includes(String(x[c]))); return q },
        lt: (c, v) => { f.filt.push(x => x[c] < v); return q },
        is: (c, v) => { f.filt.push(x => (v === null ? x[c] == null : x[c] === v)); return q },
        ilike: (c, p) => { f.il = true; f.filt.push(x => likeRe(p, 'i').test(x[c] || '')); return q },
        like: (c, p) => { f.filt.push(x => likeRe(p, '').test(x[c] || '')); return q },
        order: (c, o) => { f.ord = [c, o?.ascending !== false]; return q },
        limit: n => { f.lim = n; return q },
        maybeSingle: () => { f.unul = true; return q }, single: () => { f.unul = true; return q },
        then: (a, b) => Promise.resolve().then(() => executa(tabel, f)).then(a, b),
      }
      return q
    },
    rpc: async (fn, args) => {
      const rand = () => t.rapoarte_zilnice.find(r => String(r.site_id) === String(args.p_site) && r.data === args.p_data) || null
      if (fn === 'fn_raport_zilnic_citeste') { const r = rand(); return { data: { versiune: r ? r.versiune_salvare : 0, linii: [], raport: r ? { ...r } : null, distributie: [] }, error: null } }
      if (fn === 'fn_raport_zilnic_salveaza') {
        st.salvari.push(args)
        const v = (args.p_versiune || 0) + 1
        // ca serverul (20261208a): câmpurile din antet se scriu, versiunea crește
        let r = rand()
        if (!r) { r = { id: RAPORT_ID, site_id: args.p_site, data: args.p_data, versiune_salvare: 0 }; t.rapoarte_zilnice.push(r) }
        Object.assign(r, args.p_antet, { versiune_salvare: v })
        return { data: { ok: true, raport_id: r.id, versiune: v, versiune_curenta: v, duplicat: false }, error: null }
      }
      return { data: false, error: null }
    },
    storage: { from: () => ({ createSignedUrl: async () => ({ data: null, error: null }), upload: async () => { throw new Error('fără poze în acest test') } }) },
  }
  return { client, st }
}

const PROFIL = { id: UID, is_owner: false, module_access: [], module_access_levels: {} }
const FORMULAR = /Trimite raportul|Actualizează raportul/
const deschideRaport = async () => {
  const m = await monteaza(<MemoryRouter initialEntries={['/m']}><AppMobilManageri authProfile={PROFIL} authGata /></MemoryRouter>)
  await m.apasa(m.buton('lucrare'))
  await m.pana(() => FORMULAR.test(m.text()) || m.text().includes('alege lucrarea'))
  return m
}
const trimite = async m => { await m.apasa(m.buton(m.text().includes('Actualizează raportul') ? 'Actualizează raportul' : 'Trimite raportul')); await m.pana(() => !m.text().includes('Se trimite')) }
const tichete = sub => ref.bd.st.t.tichete.filter(x => x.subcategorie === sub)
const aprovInput = m => m.d.querySelector('textarea[placeholder^="ex: electrozi"]')
const scrieAprov = async (m, text) => m.scrie(aprovInput(m), text)
const bifeazaDefect = async (m, motiv) => {
  await m.apasa(m.buton('✕'))
  await m.scrie(m.d.querySelector('input[placeholder="Ce problemă are?"]'), motiv)
}
// ziua raportului (TKT-0135: o zi anterioară, max 7 zile): se reîncarcă raportul acelei zile
const alegeZiua = async (m, zi) => {
  await m.scrie(m.d.querySelector('input[type="date"]'), zi)
  await m.pana(() => FORMULAR.test(m.text()) && m.text().includes('zi anterioară'))
}
const alegeLucrarea = async (m, id) => {
  await m.scrie(m.d.querySelector('select'), String(id))
  await m.pana(() => FORMULAR.test(m.text()))
}
// după o salvare reușită ecranul se întoarce singur în meniu (1,2 s); după una cu probleme rămâne
const asteaptaIntoarcerea = async m => { await new Promise(r => setTimeout(r, 1500)); await m.asteapta() }
const tichetAvarieDeschis = () => ({ id: 900, numar_tichet: 'TKT-2026-0900', departament: 'logistica', subcategorie: 'avarie_utilaj', entitate_tip: 'activ', entitate_id: 7,
  status: 'atribuit', persoana_responsabila: MIT, descriere: 'Raportat NEFUNCȚIONAL în raportul zilnic', data_deschidere: new Date().toISOString() })

afterEach(() => { curataTot(); ref.bd = null })

domObligatoriu('/m raport zilnic: tichetele automate după salvare (comportamentul de dinaintea #1046, cu mesaj cinstit)', () => {
  it('utilaj „✕ nefuncțional” → stare „Nefunctional” în Logistica, tichet la mecanic cu autorul = contul logat, atribuit, problemă în Probleme Parc; apoi întoarcere în meniu', async () => {
    ref.bd = bd()
    const m = await deschideRaport()
    await bifeazaDefect(m, 'furtun hidraulic spart')
    await trimite(m)
    expect(ref.bd.st.salvari).toHaveLength(1)
    const [tk] = tichete('avarie_utilaj')
    expect(tichete('avarie_utilaj')).toHaveLength(1)
    expect(tk).toMatchObject({ departament: 'logistica', entitate_tip: 'activ', entitate_id: 7, deschis_de: UID, persoana_responsabila: MIT, atribuit_de: UID, status: 'atribuit' })
    expect(tk.numar_tichet).toMatch(/^TKT-\d{4}-\d{4}$/)
    expect(tk.descriere).toContain('furtun hidraulic spart')
    expect(ref.bd.st.t.tichete_asignati).toEqual([expect.objectContaining({ tichet_id: tk.id, profile_id: MIT })])
    expect(ref.bd.st.t.logistica_probleme).toEqual([expect.objectContaining({ activ_id: 7, tichet_id: tk.id, created_by: UID, status: 'deschisa', sursa: 'raport' })])
    expect(ref.bd.st.t.logistica_active[0].stare).toBe('Nefunctional')
    expect(m.text()).toContain('Raport trimis cu succes')
    expect(m.text()).toContain('1 tichet deschis la Logistică')
    expect(m.text()).toContain('1 problemă nouă în Probleme Parc')
    expect(m.text()).not.toContain('NU au plecat')
    await asteaptaIntoarcerea(m)
    expect(m.text()).not.toMatch(FORMULAR)                            // s-a întors în meniu
  })

  it('aprovizionare → tichet la Achiziții (Kostas), legat de raportul salvat, autor = contul logat', async () => {
    ref.bd = bd({ alimentari: [] })
    const m = await deschideRaport()
    await scrieAprov(m, 'electrozi E7018 - 50 kg')
    await trimite(m)
    expect(tichete('aprovizionare_santier')).toEqual([expect.objectContaining({
      departament: 'comercial', entitate_tip: 'raport_aprovizionare', entitate_id: RAPORT_ID, deschis_de: UID, persoana_responsabila: KOS, atribuit_de: UID, status: 'atribuit',
    })])
    expect(tichete('aprovizionare_santier')[0].descriere).toContain('electrozi E7018 - 50 kg')
    expect(ref.bd.st.t.tichete_asignati).toEqual([expect.objectContaining({ profile_id: KOS })])
    expect(m.text()).toContain('a plecat la Kostas')
  })

  it('serverul refuză insert-ul tichetului → raportul rămâne salvat, mesajul spune că NU a plecat și ce să facă omul, ecranul nu se închide singur', async () => {
    ref.bd = bd({ alimentari: [], erori: { 'tichete:insert': [ERR_403] } })
    const m = await deschideRaport()
    await scrieAprov(m, 'geotextil 200 mp')
    await trimite(m)
    expect(ref.bd.st.salvari).toHaveLength(1)                       // raportul s-a salvat (nu e blocat de tichet)
    expect(tichete('aprovizionare_santier')).toHaveLength(0)
    expect(m.text()).toContain('Raportul e SALVAT, dar NU au plecat: cererea de aprovizionare către Kostas')
    expect(m.text()).toContain('Sună la mecanic (utilaje) / la Achiziții (materiale)')
    expect(m.text()).not.toContain('Raport trimis cu succes')
    await asteaptaIntoarcerea(m)
    expect(m.text()).toContain('NU au plecat')                        // rămâne pe ecran, ca omul să citească
  })

  it('contul autorului nu se poate citi (getUser cu eroare) → nimic nu se scrie și nici cererea existentă nu se actualizează; mesajul o spune, ecranul rămâne', async () => {
    ref.bd = bd({ raport: { id: RAPORT_ID, aprovizionare: 'electrozi 20 kg', personal_snapshot: {}, poze: [],
      utilaje_snapshot: [{ active_id: 7, cod: 'EX01', nume: 'Excavator', tip: 'Utilaj', stare: 'nefunctional', motiv: 'motor' }] },
      tichete: [{ id: 910, entitate_tip: null, metadata: { entitate_tip_original: 'raport_aprovizionare' }, entitate_id: RAPORT_ID, subcategorie: 'aprovizionare_santier', status: 'atribuit', descriere: 'veche' }] })
    const m = await deschideRaport()
    await scrieAprov(m, 'electrozi 50 kg')
    ref.bd.st.getUserEroare = { message: 'Auth session missing!' }
    await trimite(m)
    expect(ref.bd.st.salvari).toHaveLength(1)
    expect(ref.bd.st.cereri.filter(c => /^(tichete|logistica_active|logistica_probleme|logistica_probleme_jurnal|tichete_asignati):(insert|update)$/.test(c))).toEqual([])
    expect(tichete('aprovizionare_santier')[0].descriere).toBe('veche')
    expect(ref.bd.st.t.logistica_active[0].stare).toBe('Functional')
    expect(m.text()).toContain('NU au plecat: contul autorului nu s-a putut citi (Auth session missing!)')
    await asteaptaIntoarcerea(m)
    expect(m.text()).toMatch(FORMULAR)
  })

  it('contul autorului nu se poate citi (getUser ARUNCĂ excepție) → la fel: nimic scris, mesajul o spune, ecranul rămâne', async () => {
    ref.bd = bd({ alimentari: [] })
    const m = await deschideRaport()
    await scrieAprov(m, 'electrozi 50 kg')
    ref.bd.st.getUserArunca = 'Failed to fetch'
    await trimite(m)
    expect(ref.bd.st.salvari).toHaveLength(1)
    expect(ref.bd.st.cereri).not.toContain('tichete:insert')
    expect(m.text()).toContain('NU au plecat: contul autorului nu s-a putut citi (Failed to fetch)')
    await asteaptaIntoarcerea(m)
    expect(m.text()).toMatch(FORMULAR)
  })

  it('citirea contului responsabilului de achiziții eșuează → cererea NU pleacă (nu „fără responsabil”), mesajul spune de ce', async () => {
    ref.bd = bd({ alimentari: [], erori: { 'profiles:select:ilike': [ERR_403] } })
    const m = await deschideRaport()
    await scrieAprov(m, 'geotextil 200 mp')
    await trimite(m)
    expect(ref.bd.st.cereri).not.toContain('tichete:insert')
    expect(m.text()).toContain('NU au plecat: cererea de aprovizionare (contul responsabilului de achiziții: new row violates')
    expect(m.text()).not.toContain('a plecat la Kostas')
  })

  it('citirea ultimului număr de tichet eșuează → niciun tichet de utilaj (nu „contor zero”), mesajul spune de ce', async () => {
    ref.bd = bd({ erori: { 'tichete:select:order': [ERR_403] } })
    const m = await deschideRaport()
    await bifeazaDefect(m, 'motor')
    await trimite(m)
    expect(ref.bd.st.cereri).not.toContain('tichete:insert')
    expect(m.text()).toContain('NU au plecat: tichetele către mecanic pentru EX01 (numărul de tichet: new row violates')
  })

  it('contul Kostas nu există → cererea se deschide fără responsabil, iar mesajul NU promite „a plecat la Kostas”; ecranul rămâne', async () => {
    ref.bd = bd({ alimentari: [], faraKostas: true })
    const m = await deschideRaport()
    await scrieAprov(m, 'geotextil 200 mp')
    await trimite(m)
    expect(tichete('aprovizionare_santier')).toEqual([expect.objectContaining({ status: 'deschis', persoana_responsabila: null, atribuit_de: null, deschis_de: UID })])
    expect(ref.bd.st.t.tichete_asignati).toEqual([])
    expect(m.text()).toContain('FĂRĂ responsabil')
    expect(m.text()).toContain('deschisă la Achiziții, fără responsabil')
    expect(m.text()).not.toContain('a plecat la Kostas')
    await asteaptaIntoarcerea(m)
    expect(m.text()).toMatch(FORMULAR)
  })

  it('eroare la citirea tichetelor deschise (dedup) → niciun tichet și nicio problemă de parc (fără dubluri); starea utilajului merge; mesajul spune ce lipsește', async () => {
    ref.bd = bd({ erori: { 'tichete:select': [ERR_403] } })
    const m = await deschideRaport()
    await bifeazaDefect(m, 'motor')
    await trimite(m)
    expect(ref.bd.st.cereri).not.toContain('tichete:insert')
    expect(ref.bd.st.cereri).not.toContain('logistica_probleme:insert')
    expect(ref.bd.st.t.logistica_active[0].stare).toBe('Nefunctional')
    expect(m.text()).toContain('NU au plecat: tichetele și problemele de parc pentru utilajele defecte (new row violates')
  })

  it('tichetul a plecat, dar citirea din Probleme Parc eșuează → mesajul spune că lipsește PROBLEMA (nu tichetul) și confirmă tichetul deschis', async () => {
    ref.bd = bd({ erori: { 'logistica_probleme:select': [ERR_403] } })
    const m = await deschideRaport()
    await bifeazaDefect(m, 'motor')
    await trimite(m)
    expect(tichete('avarie_utilaj')).toHaveLength(1)
    expect(ref.bd.st.cereri).not.toContain('logistica_probleme:insert')
    expect(m.text()).toContain('NU au plecat: problemele în Probleme Parc pentru EX01 (new row violates')
    expect(m.text()).not.toContain('NU au plecat: tichetele')
    expect(m.text()).toContain('1 tichet deschis la Logistică')
    await asteaptaIntoarcerea(m)
    expect(m.text()).toMatch(FORMULAR)
  })

  it('deduplicarea de dinainte: tichet de avarie deja deschis pe utilaj + problemă deschisă cu nota de azi → niciun tichet, nicio problemă, nicio notă nouă', async () => {
    ref.bd = bd({ tichete: [tichetAvarieDeschis()], probleme: [{ id: 300, activ_id: 7, status: 'deschisa', tichet_id: 900 }],
      jurnal: [{ id: 1, problema_id: 300, data: AZI, text: 'Semnalat din raportul zilnic — Lucrare test: motor' }] })
    const m = await deschideRaport()
    await bifeazaDefect(m, 'motor')
    await trimite(m)
    expect(tichete('avarie_utilaj')).toHaveLength(1)
    expect(ref.bd.st.t.logistica_probleme).toHaveLength(1)
    expect(ref.bd.st.t.logistica_probleme_jurnal).toHaveLength(1)
    expect(m.text()).toContain('Raport trimis cu succes')
    expect(m.text()).not.toContain('tichet deschis')
  })

  it('problemă deschisă FĂRĂ nota de azi → doar nota în jurnal (o dată pe zi), fără tichet nou pe un tichet deja deschis', async () => {
    ref.bd = bd({ tichete: [tichetAvarieDeschis()], probleme: [{ id: 300, activ_id: 7, status: 'deschisa', tichet_id: 900 }] })
    const m = await deschideRaport()
    await bifeazaDefect(m, 'pierde ulei')
    await trimite(m)
    expect(tichete('avarie_utilaj')).toHaveLength(1)
    expect(ref.bd.st.t.logistica_probleme_jurnal).toEqual([expect.objectContaining({ problema_id: 300, data: AZI, created_by: UID, text: 'Semnalat din raportul zilnic — Lucrare test: pierde ulei' })])
  })

  it('re-editarea raportului de azi cu cererea de aprovizionare deja deschisă → se actualizează descrierea, fără a doua cerere', async () => {
    ref.bd = bd({ alimentari: [], raport: { id: RAPORT_ID, aprovizionare: 'electrozi 20 kg', personal_snapshot: {}, poze: [], utilaje_snapshot: [] },
      tichete: [{ id: 910, entitate_tip: null, metadata: { entitate_tip_original: 'raport_aprovizionare' }, entitate_id: RAPORT_ID, subcategorie: 'aprovizionare_santier', status: 'atribuit', descriere: 'veche' }] })
    const m = await deschideRaport()
    expect(aprovInput(m).value).toBe('electrozi 20 kg')
    await scrieAprov(m, 'electrozi 50 kg')
    await trimite(m)
    expect(tichete('aprovizionare_santier')).toHaveLength(1)
    expect(tichete('aprovizionare_santier')[0].descriere).toContain('electrozi 50 kg')
    expect(m.text()).toContain('actualizată la Kostas')
  })

  it('raportul unei zile TRECUTE (re-editat cu utilaj ✕ și aprovizionare) → se salvează, dar fără tichete, fără problemă și fără schimbarea stării utilajului', async () => {
    ref.bd = bd({ raport: { id: RAPORT_ID, data: IERI, aprovizionare: 'ciment 10 saci', personal_snapshot: {}, poze: [],
      utilaje_snapshot: [{ active_id: 7, cod: 'EX01', nume: 'Excavator', tip: 'Utilaj', stare: 'nefunctional', motiv: 'furtun spart' }] } })
    const m = await deschideRaport()
    await alegeZiua(m, IERI)
    await trimite(m)
    expect(ref.bd.st.salvari).toHaveLength(1)
    expect(ref.bd.st.salvari[0].p_data).toBe(IERI)
    expect(ref.bd.st.cereri.filter(c => /^(tichete|logistica_active|logistica_probleme|logistica_probleme_jurnal|tichete_asignati):(insert|update)$/.test(c))).toEqual([])
    expect(ref.bd.st.t.logistica_active[0].stare).toBe('Functional')
    expect(m.text()).toContain('Raport actualizat')
    expect(m.text()).toContain('Zi anterioară: tichetele automate')
  })

  it('schimbarea lucrării golește aprovizionarea și utilajele bifate: pe lucrarea nouă nu pleacă nimic moștenit', async () => {
    ref.bd = bd({ santiere: 2 })
    const m = await deschideRaport()
    await alegeLucrarea(m, 1)
    await bifeazaDefect(m, 'motor')
    await scrieAprov(m, 'electrozi 50 kg')
    await alegeLucrarea(m, 2)
    expect(aprovInput(m).value).toBe('')
    expect(m.text()).toContain('Niciun utilaj/mașină pe lucrare')
    await trimite(m)
    expect(ref.bd.st.salvari[0].p_site).toBe(2)
    expect(ref.bd.st.salvari[0].p_antet.aprovizionare).toBeNull()
    expect(ref.bd.st.salvari[0].p_antet.utilaje_snapshot).toEqual([])
    expect(ref.bd.st.t.tichete).toHaveLength(0)
    expect(ref.bd.st.t.logistica_active[0].stare).toBe('Functional')
  })
})
