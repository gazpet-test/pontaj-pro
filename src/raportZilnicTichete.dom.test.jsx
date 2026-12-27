// Test de ecran (jsdom + react-dom): raportul zilnic din /m (ecranul REAL AppMobilManageri → „Raport lucrare”) și tichetele automate de după
// salvare: utilaj „✕ nefuncțional” → tichet la mecanic + problemă în Probleme Parc; „Aprovizionare materiale” → tichet la Achiziții.
// Clientul Supabase e FALS: tabele în memorie (select / insert / update cu filtrele folosite de ecran), RPC-urile raportului, erori
// injectate pe tipul cererii (coadă: fiecare cerere de acel fel ia următoarea eroare) și „răspuns pierdut” (scrierea s-a făcut, răspunsul
// e o eroare de rețea). Așteptările vin din regula de business (tichetul TREBUIE să plece / să NU se dubleze; mesajul spune adevărul), nu
// din cod. Testul importă doar ecranul, deci rulează și pe codul dinainte de reparație (acolo pică: tichetele nu plecau, mesajul zicea succes).
// Fără jsdom suita PICĂ explicit (domObligatoriu), ca restul testelor de ecran.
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
// ziua României (ecranul lucrează în Europe/Bucharest, T8 audit teren 26.12.2026): după 00:00 ora României data UTC e încă ziua de ieri
const ziRo = d => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Bucharest', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d)
const AZI = ziRo(new Date())
const IERI = ziRo(new Date(Date.now() - 86400000))
// descrierea tichetelor de avarie deschise din raportul zilnic începe așa (regulă de business: doar acestea sunt „ale raportului”)
const MARCAJ = 'Raportat NEFUNCȚIONAL în raportul zilnic'
const b64u = o => Buffer.from(JSON.stringify(o)).toString('base64url')
const TOKEN = `${b64u({ alg: 'HS256' })}.${b64u({ sub: UID, role: 'authenticated' })}.semnatura-test`
// utilajul de pe șantier (alimentat azi → apare în raportul nou), funcțional în Logistica
const ALIM = { site_id: 1, active_id: 7, cod_intern: 'EX01', nr_inmatriculare: '', marca: 'Excavator', model: 'Test', tip_categorie: 'Utilaj', ultima_alimentare: AZI }
const RAPORT_ID = 55
const likeRe = (p, fl) => new RegExp('^' + p.split('%').map(s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('.*') + '$', fl)
const ERR_403 = { error: { message: 'new row violates row-level security policy', code: '42501' }, status: 403 }

/**
 * baza falsă: raport = rândul raportului deja salvat pe azi (re-editare) sau null (raport nou); alimentari = utilajele văzute pe șantier;
 * tichete / probleme / jurnal = rândurile existente; erori = { 'tabel:op': [ {error,status} | null, ... ] }; pierde = { 'tabel:op': n }
 */
function bd({ raport = null, alimentari = [ALIM], tichete = [], probleme = [], jurnal = [], erori = {}, pierde = {}, amanari = {}, active = [{ id: 7, stare: 'Functional' }], asignati = [], faraResponsabili = false, meteo = [] } = {}) {
  const t = {
    profiles: [{ id: UID, name: 'TEST MP', role: 'manager', is_owner: false }, ...(faraResponsabili ? [] : [{ id: MIT, name: 'MITRACHE TEST' }, { id: KOS, name: 'KOSTAS TEST' }])],
    profile_sites: [{ profile_id: UID, site_id: 1, sites: { id: 1, name: 'Lucrare test' } }],
    sites: [{ id: 1, proiect_id: null, name: 'Lucrare test', adresa: null, active: true }],
    v_active_santier_recent: alimentari, logistica_active: active.map(x => ({ ...x })),
    tichete: tichete.map(x => ({ ...x })), tichete_asignati: asignati.map(x => ({ ...x })), logistica_probleme: probleme.map(x => ({ ...x })),
    logistica_probleme_jurnal: jurnal.map(x => ({ ...x })),
    // rândul raportului salvat (pe ziua lui; implicit azi): RPC-ul de citire îl dă pe ziua cerută, RPC-ul de salvare scrie în el ca serverul
    rapoarte_zilnice: raport ? [{ site_id: 1, data: AZI, versiune_salvare: 3, ...raport }] : [],
    meteo_cache: meteo.map(x => ({ ...x })),
  }
  let urm = 5000
  const st = { t, cereri: [], salvari: [], faraSesiune: false, erori, pierde, amanari }
  const executa = (tabel, f) => {
    const cheie = `${tabel}:${f.op}`
    st.cereri.push(cheie)
    const e = (st.erori[cheie] || []).shift()
    if (e) return { data: null, error: e.error, status: e.status }
    const randuri = (t[tabel] ||= [])
    if (f.op === 'insert') {
      const noi = (Array.isArray(f.val) ? f.val : [f.val]).map(r => ({ id: ++urm, ...r }))
      randuri.push(...noi)
      if (st.pierde[cheie] > 0) { st.pierde[cheie] -= 1; return { data: null, error: { message: 'TypeError: Failed to fetch', code: '' }, status: 0 } }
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
      getSession: async () => ({ data: { session: st.faraSesiune ? null : { access_token: TOKEN, user: { id: UID, email: 'mp@gazpet.ro' } } }, error: null }),
      getUser: async () => ({ data: { user: { id: UID, email: 'mp@gazpet.ro' } }, error: null }),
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
        ilike: (c, p) => { f.filt.push(x => likeRe(p, 'i').test(x[c] || '')); return q },
        like: (c, p) => { f.filt.push(x => likeRe(p, '').test(x[c] || '')); return q },
        order: (c, o) => { f.ord = [c, o?.ascending !== false]; return q },
        limit: n => { f.lim = n; return q },
        maybeSingle: () => { f.unul = true; return q }, single: () => { f.unul = true; return q },
        // amanari['tabel:op'] = promisiune: PRIMA cerere de acel fel așteaptă eliberarea (o cerere în zbor cât omul pleacă din ecran)
        then: (a, b) => Promise.resolve().then(async () => { const am = st.amanari[tabel + ':' + f.op]; if (am) { delete st.amanari[tabel + ':' + f.op]; await am } return executa(tabel, f) }).then(a, b),
      }
      return q
    },
    rpc: async (fn, args) => {
      const rand = () => t.rapoarte_zilnice.find(r => String(r.site_id) === String(args.p_site) && r.data === args.p_data) || null
      if (fn === 'fn_raport_zilnic_citeste') { const r = rand(); return { data: { versiune: r ? r.versiune_salvare : 0, linii: [], raport: r ? { ...r } : null, distributie: [] }, error: null } }
      if (fn === 'fn_raport_zilnic_salveaza') {
        st.salvari.push(args)
        const v = (args.p_versiune || 0) + 1
        // ca serverul (20261208a): câmpurile din antet se scriu, cele ABSENTE din antet rămân cum erau (ex. meteo), versiunea crește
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
const deschideRaport = async () => {
  const m = await monteaza(<MemoryRouter initialEntries={['/m']}><AppMobilManageri authProfile={PROFIL} authGata /></MemoryRouter>)
  await m.apasa(m.buton('lucrare'))
  await m.pana(() => /Trimite raportul|Actualizează raportul/.test(m.text()))
  return m
}
const trimite = async m => { await m.apasa(m.buton(m.text().includes('Actualizează raportul') ? 'Actualizează raportul' : 'Trimite raportul')); await m.pana(() => !m.text().includes('Se trimite')) }
const tichete = sub => ref.bd.st.t.tichete.filter(x => x.subcategorie === sub)
const scrieAprov = async (m, text) => m.scrie(m.d.querySelector('textarea[placeholder^="ex: electrozi"]'), text)
const bifeazaDefect = async (m, motiv) => {
  await m.apasa(m.buton('✕'))
  await m.scrie(m.d.querySelector('input[placeholder="Ce problemă are?"]'), motiv)
}
// ziua raportului (TKT-0135: o zi anterioară, max 7 zile): se reîncarcă raportul acelei zile
const alegeZiua = async (m, zi) => {
  await m.scrie(m.d.querySelector('input[type="date"]'), zi)
  await m.pana(() => /Trimite raportul|Actualizează raportul/.test(m.text()) && m.text().includes('zi anterioară'))
}
// raportul de ieri, salvat cu utilajul EX01 bifat nefuncțional (fără aprovizionare)
const raportIeri = (extra = {}) => ({ id: RAPORT_ID, data: IERI, lucrari_efectuate: 'sapatura', aprovizionare: null, personal_snapshot: {}, poze: [],
  utilaje_snapshot: [{ active_id: 7, cod: 'EX01', nume: 'Excavator', tip: 'Utilaj', stare: 'nefunctional', motiv: 'furtun spart' }], ...extra })
const tichetAvarie = (extra = {}) => ({ id: 900, numar_tichet: 'TKT-2026-0900', departament: 'logistica', subcategorie: 'avarie_utilaj', entitate_tip: 'activ', entitate_id: 7,
  status: 'atribuit', persoana_responsabila: MIT, descriere: `${MARCAJ} din ${IERI} — șantier Lucrare test.\n\nMotiv: furtun spart`, data_deschidere: new Date(Date.now() - 86400000).toISOString(), ...extra })

afterEach(() => { curataTot(); ref.bd = null })

domObligatoriu('/m raport zilnic: tichetele automate după salvare', () => {
  it('utilaj „✕ nefuncțional” → tichet la mecanic (autor = contul sesiunii), atribuit, problemă în Probleme Parc legată de tichet', async () => {
    ref.bd = bd()
    const m = await deschideRaport()
    await bifeazaDefect(m, 'furtun hidraulic spart')
    await trimite(m)
    const [tk] = tichete('avarie_utilaj')
    expect(tichete('avarie_utilaj')).toHaveLength(1)
    expect(tk).toMatchObject({ departament: 'logistica', entitate_tip: 'activ', entitate_id: 7, deschis_de: UID, persoana_responsabila: MIT, atribuit_de: UID, status: 'atribuit' })
    expect(tk.descriere).toContain('furtun hidraulic spart')
    expect(ref.bd.st.t.tichete_asignati).toEqual([expect.objectContaining({ tichet_id: tk.id, profile_id: MIT })])
    expect(ref.bd.st.t.logistica_probleme).toEqual([expect.objectContaining({ activ_id: 7, tichet_id: tk.id, created_by: UID, status: 'deschisa' })])
    expect(ref.bd.st.t.logistica_active[0].stare).toBe('Nefunctional')
    expect(m.text()).toContain('1 tichet deschis la Logistică')
    expect(m.text()).not.toMatch(/NU au plecat|Neconfirmate/)
  })

  it('aprovizionare → tichet la Achiziții (Kostas), legat de raportul salvat, autor = contul sesiunii', async () => {
    ref.bd = bd({ alimentari: [] })
    const m = await deschideRaport()
    await scrieAprov(m, 'electrozi E7018 - 50 kg')
    await trimite(m)
    expect(tichete('aprovizionare_santier')).toEqual([expect.objectContaining({
      departament: 'comercial', entitate_tip: 'raport_aprovizionare', entitate_id: RAPORT_ID, deschis_de: UID, persoana_responsabila: KOS, atribuit_de: UID,
    })])
    expect(tichete('aprovizionare_santier')[0].descriere).toContain('electrozi E7018 - 50 kg')
    expect(ref.bd.st.t.tichete_asignati).toEqual([expect.objectContaining({ profile_id: KOS })])
    expect(m.text()).toContain('a plecat la Kostas')
  })

  it('eroare întoarsă de server la insert → raport salvat, dar mesajul spune că cererea NU a plecat, rămâne pe ecran; „Reîncearcă” o trimite o dată', async () => {
    ref.bd = bd({ alimentari: [], erori: { 'tichete:insert': [ERR_403] } })
    const m = await deschideRaport()
    await scrieAprov(m, 'geotextil 200 mp')
    await trimite(m)
    expect(ref.bd.st.salvari).toHaveLength(1)                       // raportul s-a salvat (nu e blocat)
    expect(tichete('aprovizionare_santier')).toHaveLength(0)
    expect(m.text()).toContain('Raportul e salvat')
    expect(m.text()).toMatch(/NU au plecat: cererea de aprovizionare către Kostas/)
    expect(m.text()).not.toContain('Raport trimis cu succes')
    // nu dispare singur (până acum ecranul se închidea după 1,2 s): așteptăm mai mult decât atât
    await new Promise(r => setTimeout(r, 1500)); await m.asteapta()
    expect(m.text()).toContain('NU au plecat')
    expect(m.text()).not.toContain('Trimite raportul')                // a doua salvare (cu pozele reurcate) nu mai e oferită
    await m.apasa(m.buton('Reîncearcă tichetele'))
    await m.pana(() => !m.text().includes('Se trimite'))
    expect(tichete('aprovizionare_santier')).toHaveLength(1)
    expect(ref.bd.st.salvari).toHaveLength(1)                       // reîncercarea NU salvează din nou raportul
    expect(m.text()).toContain('Gata: tichetele raportului sunt trimise')
    expect(m.text()).not.toContain('NU au plecat')
  })

  it('eroare la citirea de dinainte (tichete deschise) → niciun tichet încercat, mesaj „NU au plecat … mecanic”', async () => {
    ref.bd = bd({ erori: { 'tichete:select': [ERR_403] } })
    const m = await deschideRaport()
    await bifeazaDefect(m, 'motor')
    await trimite(m)
    expect(ref.bd.st.cereri).not.toContain('tichete:insert')
    expect(m.text()).toMatch(/NU au plecat: tichetele către mecanic \(Mitrache\) pentru EX01/)
  })

  // Jakarinos r1 P1-1: reluarea completează atribuirea eșuată (nu declară „Gata” cu atribuirea lipsă), pe ambele fluxuri
  it('eroare la atribuire (tichete_asignati) → mesajul spune că nu apare la mecanic; reluarea face atribuirea, fără tichet nou', async () => {
    ref.bd = bd({ erori: { 'tichete_asignati:insert': [ERR_403] } })
    const m = await deschideRaport()
    await bifeazaDefect(m, 'motor')
    await trimite(m)
    expect(tichete('avarie_utilaj')).toHaveLength(1)
    expect(ref.bd.st.t.tichete_asignati).toEqual([])
    // responsabilul vede tichetul și fără rândul din tichete_asignati: mesajul spune ce lipsește, nu „nu apare la el” (Astra 26.12 P2)
    expect(m.text()).toMatch(/NU au plecat: înregistrarea atribuirii către mecanic \(Mitrache\) a tichetului pentru tichetul pentru EX01 \(tichetul e la el/)
    await m.apasa(m.buton('Reîncearcă tichetele'))
    await m.pana(() => !m.text().includes('Se trimite'))
    expect(tichete('avarie_utilaj')).toHaveLength(1)
    expect(ref.bd.st.t.tichete_asignati).toEqual([expect.objectContaining({ tichet_id: tichete('avarie_utilaj')[0].id, profile_id: MIT })])
    expect(m.text()).toContain('Gata: tichetele raportului sunt trimise')
  })

  it('aprovizionare: atribuirea la Achiziții eșuată → reluarea o face, fără a doua cerere', async () => {
    ref.bd = bd({ alimentari: [], erori: { 'tichete_asignati:insert': [ERR_403] } })
    const m = await deschideRaport()
    await scrieAprov(m, 'teava PE 110 - 100 m')
    await trimite(m)
    expect(m.text()).toMatch(/NU au plecat: înregistrarea atribuirii către Kostas \(Achiziții\) a tichetului pentru cererea de aprovizionare/)
    expect(m.text()).toContain('a plecat la Kostas')               // tichetul E la el (persoana_responsabila), doar lista de atribuiți lipsește
    await m.apasa(m.buton('Reîncearcă tichetele'))
    await m.pana(() => !m.text().includes('Se trimite'))
    expect(tichete('aprovizionare_santier')).toHaveLength(1)
    expect(ref.bd.st.t.tichete_asignati).toEqual([expect.objectContaining({ tichet_id: tichete('aprovizionare_santier')[0].id, profile_id: KOS })])
    expect(m.text()).toContain('Gata: tichetele raportului sunt trimise')
  })

  // Jakarinos r1 P2-4: o CITIRE eșuată (chiar prin rețea) = sigur nu s-a încercat scrierea, deci „NU au plecat”, nu „neconfirmat”
  it('citirea jurnalului problemei eșuează prin rețea → „NU au plecat: nota …” (nimic încercat)', async () => {
    ref.bd = bd({ probleme: [{ id: 300, activ_id: 7, status: 'deschisa', tichet_id: null }],
      erori: { 'logistica_probleme_jurnal:select': [{ error: { message: 'TypeError: Failed to fetch', code: '' }, status: 0 }] } })
    const m = await deschideRaport()
    await bifeazaDefect(m, 'motor')
    await trimite(m)
    expect(ref.bd.st.cereri).not.toContain('logistica_probleme_jurnal:insert')
    expect(m.text()).toMatch(/NU au plecat: nota din „Probleme Parc” pentru EX01/)
    expect(m.text()).not.toContain('Neconfirmate')
  })

  it('starea în Logistică confirmată doar pentru unul din două utilaje → se raportează DOAR celălalt', async () => {
    const ALIM2 = { ...ALIM, active_id: 8, cod_intern: 'EX02', marca: 'Buldo' }
    ref.bd = bd({ alimentari: [ALIM, ALIM2] })   // utilajul 8 nu există în logistica_active (actualizarea nu-l întoarce)
    const m = await deschideRaport()
    for (const b of m.butoane().filter(x => x.textContent === '✕')) await m.apasa(b)
    await trimite(m)
    expect(m.text()).toMatch(/NU au plecat: trecerea pe „Nefuncțional” în Logistică pentru EX02\./)
    expect(tichete('avarie_utilaj')).toHaveLength(2)
  })

  it('răspuns pierdut după scriere (rețea) → „Neconfirmate”; reîncercarea găsește tichetul pe server și NU îl dublează', async () => {
    ref.bd = bd({ pierde: { 'tichete:insert': 1 } })
    const m = await deschideRaport()
    await bifeazaDefect(m, 'pompa')
    await trimite(m)
    expect(tichete('avarie_utilaj')).toHaveLength(1)                 // s-a scris, dar ecranul nu a primit confirmarea
    expect(m.text()).toMatch(/Neconfirmate \(poate au plecat, poate nu\): tichetul către mecanic \(Mitrache\) pentru EX01/)
    await m.apasa(m.buton('Reîncearcă tichetele'))
    await m.pana(() => !m.text().includes('Se trimite'))
    expect(tichete('avarie_utilaj')).toHaveLength(1)
    expect(ref.bd.st.t.logistica_probleme).toHaveLength(1)
    // Jakarinos r1 P1-2: problema creată la prima încercare (fără tichet confirmat) e legată acum de tichetul găsit pe server
    expect(ref.bd.st.t.logistica_probleme[0].tichet_id).toBe(tichete('avarie_utilaj')[0].id)
    expect(m.text()).toContain('Gata: tichetele raportului sunt trimise')
  })

  it('re-editarea raportului (de două ori în aceeași zi) → fără tichete duble: cererea de aprovizionare se actualizează, utilajul are deja tichet, nota din jurnal o singură dată', async () => {
    const raport = { id: RAPORT_ID, lucrari_efectuate: 'sapatura', aprovizionare: 'electrozi 50 kg', personal_snapshot: {},
      utilaje_snapshot: [{ active_id: 7, cod: 'EX01', nume: 'Excavator', tip: 'Utilaj', stare: 'nefunctional', motiv: 'furtun spart' }], poze: [] }
    // utilajul e tot defect (Logistica „Nefunctional”, tichetul deschis): avaria rămâne, fără dubluri
    ref.bd = bd({ raport, alimentari: [], active: [{ id: 7, stare: 'Nefunctional' }],
      tichete: [
        tichetAvarie(),
        { id: 901, numar_tichet: 'TKT-2026-0901', departament: 'comercial', subcategorie: 'aprovizionare_santier', entitate_tip: 'raport_aprovizionare', entitate_id: RAPORT_ID, status: 'atribuit', descriere: 'vechi', persoana_responsabila: KOS },
      ],
      probleme: [{ id: 300, activ_id: 7, status: 'deschisa', tichet_id: 900 }],
      asignati: [{ id: 1, tichet_id: 900, profile_id: MIT }, { id: 2, tichet_id: 901, profile_id: KOS }] })
    for (const runda of [1, 2]) {
      const m = await deschideRaport()
      expect(m.text()).toContain('Actualizează raportul')
      if (runda === 2) await scrieAprov(m, 'electrozi 80 kg')
      await trimite(m)
      expect(m.text(), `runda ${runda}`).not.toMatch(/NU au plecat|Neconfirmate/)
      expect(m.text()).toContain('actualizată la Achiziții')
      curataTot()
    }
    expect(ref.bd.st.salvari).toHaveLength(2)
    expect(ref.bd.st.t.tichete).toHaveLength(2)                      // niciun tichet nou
    expect(ref.bd.st.t.tichete.find(x => x.id === 901).descriere).toContain('electrozi 80 kg')
    expect(ref.bd.st.t.logistica_probleme).toHaveLength(1)
    expect(ref.bd.st.t.logistica_probleme_jurnal).toEqual([expect.objectContaining({ problema_id: 300, data: AZI, created_by: UID })])
  })

  // Jakarinos r2 P1: contul mecanicului / al lui Kostas negăsit → mesajul NU spune că a plecat la el; reluarea, după ce contul apare,
  // completează responsabilul + atribuirea pe tichetele deja deschise, fără tichete noi
  it('responsabilii negăsiți → „NU au plecat … contul lui nu a fost găsit”; contul apare → reluarea îi atribuie tichetele existente', async () => {
    ref.bd = bd({ faraResponsabili: true })
    const m = await deschideRaport()
    await bifeazaDefect(m, 'motor')
    await scrieAprov(m, 'nisip 10 mc')
    await trimite(m)
    expect(tichete('avarie_utilaj')).toEqual([expect.objectContaining({ status: 'deschis', persoana_responsabila: null })])
    expect(tichete('aprovizionare_santier')).toEqual([expect.objectContaining({ status: 'deschis', persoana_responsabila: null })])
    expect(m.text()).not.toContain('a plecat la Kostas')
    expect(m.text()).toContain('deschisă la Comercial')
    expect(m.text()).toMatch(/NU au plecat: .*atribuirea către mecanic \(Mitrache\) pentru tichetul pentru EX01 \(contul lui nu a fost găsit/)
    expect(m.text()).toMatch(/atribuirea către Kostas \(Achiziții\) pentru cererea de aprovizionare \(contul lui nu a fost găsit/)
    ref.bd.st.t.profiles.push({ id: MIT, name: 'MITRACHE TEST' }, { id: KOS, name: 'KOSTAS TEST' })
    await m.apasa(m.buton('Reîncearcă tichetele'))
    await m.pana(() => !m.text().includes('Se trimite'))
    expect(ref.bd.st.t.tichete).toHaveLength(2)
    expect(tichete('avarie_utilaj')[0]).toMatchObject({ status: 'atribuit', persoana_responsabila: MIT, atribuit_de: UID })
    expect(tichete('aprovizionare_santier')[0]).toMatchObject({ status: 'atribuit', persoana_responsabila: KOS, atribuit_de: UID })
    expect(ref.bd.st.t.tichete_asignati).toEqual(expect.arrayContaining([
      expect.objectContaining({ tichet_id: tichete('avarie_utilaj')[0].id, profile_id: MIT }),
      expect.objectContaining({ tichet_id: tichete('aprovizionare_santier')[0].id, profile_id: KOS })]))
    expect(ref.bd.st.t.tichete_asignati).toHaveLength(2)
    expect(m.text()).toContain('Gata: tichetele raportului sunt trimise')
    expect(m.text()).not.toContain('NU au plecat')
  })

  it('fără sesiune la trimitere → nimic scris în tichete, mesajul spune că n-au plecat', async () => {
    ref.bd = bd()
    const m = await deschideRaport()
    await bifeazaDefect(m, 'motor')
    await scrieAprov(m, 'discuri 30 buc')
    ref.bd.st.faraSesiune = true
    await trimite(m)
    expect(ref.bd.st.cereri.filter(c => c.startsWith('tichete'))).toEqual([])
    expect(m.text()).toMatch(/NU au plecat: tichetele către mecanic.*nu ești conectat.*cererea de aprovizionare.*nu ești conectat/s)
  })

  // Jakarinos r1 P1-3 (L24): omul pleacă din ecran cât tichetele sunt în zbor și deschide altul; cererea veche se termină abia apoi → tichetul
  // pleacă, dar ecranul deschis între timp NU e închis de întoarcerea automată a celui vechi
  it('ieșire din ecran în timpul trimiterii + alt ecran deschis → cererea veche nu mai închide ecranul nou', async () => {
    let elibereaza
    ref.bd = bd({ amanari: { 'tichete:insert': new Promise(r => { elibereaza = r }) } })
    const m = await deschideRaport()
    await bifeazaDefect(m, 'motor')
    await m.apasa(m.buton('Trimite raportul'))
    expect(m.text()).toContain('Se trimite')
    await m.apasa(m.butoane().find(b => b.textContent === '←'))            // înapoi în meniu (ecranul raportului se închide)
    await m.apasa(m.buton('lucrare'))                                       // ...și deschide din nou raportul (alt ecran)
    await m.pana(() => /Trimite raportul|Actualizează raportul/.test(m.text()))
    elibereaza()
    await m.pana(() => tichete('avarie_utilaj').length === 1)                // tichetul vechi a plecat
    await new Promise(r => setTimeout(r, 4500)); await m.asteapta()          // peste întoarcerea automată (4 s cu tichete plecate)
    expect(m.text()).toContain('📋 Raport zilnic')                            // tot în raport, nu în meniu
    expect(m.text()).not.toContain('Gata')
  }, 15000)

  // ── Runda 2 (audit teren 26.12.2026, „riscuri ratate”): re-editarea unui raport vechi și reluarea nu anulează o reparație făcută între timp ──
  it('re-editarea raportului de ieri: utilajul reparat între timp (Logistica „Functional”, tichetul rezolvat) NU e trecut iar pe Nefuncțional și nu primește tichet / problemă nouă', async () => {
    ref.bd = bd({ raport: raportIeri(), alimentari: [], active: [{ id: 7, stare: 'Functional' }],
      tichete: [tichetAvarie({ status: 'rezolvat', data_rezolvare: new Date().toISOString() })],
      probleme: [{ id: 300, activ_id: 7, status: 'rezolvata', tichet_id: 900 }] })
    const m = await deschideRaport()
    await alegeZiua(m, IERI)
    expect(m.text()).toContain('Actualizează raportul')
    await trimite(m)
    expect(ref.bd.st.salvari).toHaveLength(1)                       // raportul s-a actualizat
    expect(ref.bd.st.t.logistica_active[0].stare).toBe('Functional')   // nu e redeclarat defect
    expect(ref.bd.st.t.tichete).toHaveLength(1)                      // niciun tichet nou
    expect(ref.bd.st.t.logistica_probleme).toHaveLength(1)
    expect(ref.bd.st.t.logistica_probleme_jurnal).toEqual([])
    expect(m.text()).toContain('EX01: reparat sau în service între timp')
    expect(m.text()).not.toMatch(/NU au plecat|Neconfirmate|tichet deschis/)
  })

  it('re-editarea raportului de ieri: avaria încă nerezolvată (Logistica „Nefunctional”, tichetul de atunci n-a plecat) → tichetul se deschide acum', async () => {
    ref.bd = bd({ raport: raportIeri(), alimentari: [], active: [{ id: 7, stare: 'Nefunctional' }] })
    const m = await deschideRaport()
    await alegeZiua(m, IERI)
    await trimite(m)
    expect(tichete('avarie_utilaj')).toEqual([expect.objectContaining({ entitate_id: 7, persoana_responsabila: MIT, status: 'atribuit' })])
    expect(ref.bd.st.t.logistica_probleme).toHaveLength(1)
    expect(ref.bd.st.cereri).not.toContain('logistica_active:update')   // deja „Nefunctional”: nimic de scris în Logistică
    expect(m.text()).toContain('1 tichet deschis la Logistică')
    expect(m.text()).not.toMatch(/NU au plecat|Neconfirmate/)
  })

  it('re-editarea raportului de ieri: utilajul era ✓ în raportul salvat și e bifat ✕ ACUM → avarie nouă (tichet + Nefuncțional), chiar dacă are un tichet vechi închis', async () => {
    ref.bd = bd({ raport: raportIeri({ utilaje_snapshot: [{ active_id: 7, cod: 'EX01', nume: 'Excavator', tip: 'Utilaj', stare: 'functional', motiv: null }] }),
      alimentari: [], active: [{ id: 7, stare: 'Functional' }],
      tichete: [tichetAvarie({ status: 'rezolvat', data_rezolvare: new Date().toISOString() })] })
    const m = await deschideRaport()
    await alegeZiua(m, IERI)
    await bifeazaDefect(m, 's-a rupt lanțul')
    await trimite(m)
    expect(ref.bd.st.t.tichete).toHaveLength(2)
    expect(tichete('avarie_utilaj').at(-1)).toMatchObject({ status: 'atribuit', persoana_responsabila: MIT })
    expect(tichete('avarie_utilaj').at(-1).descriere).toContain('s-a rupt lanțul')
    expect(ref.bd.st.t.logistica_active[0].stare).toBe('Nefunctional')
    expect(m.text()).not.toMatch(/NU au plecat|Neconfirmate|între timp/)
  })

  it('editarea raportului unei zile trecute NU șterge vremea salvată atunci (antetul nu trimite cheia meteo); raportul de azi o trimite din cache', async () => {
    ref.bd = bd({ raport: raportIeri({ meteo: { temp: 3, sursa_la: 'ieri' }, utilaje_snapshot: [] }), alimentari: [],
      meteo: [{ site_id: 1, curent: { temp: 9 }, alerte: [{ titlu: 'ceață' }], actualizat_la: 'acum' }] })
    let m = await deschideRaport()
    await alegeZiua(m, IERI)
    await trimite(m)
    expect(ref.bd.st.salvari).toHaveLength(1)
    expect('meteo' in ref.bd.st.salvari[0].p_antet).toBe(false)
    expect(ref.bd.st.t.rapoarte_zilnice.find(r => r.data === IERI).meteo).toEqual({ temp: 3, sursa_la: 'ieri' })   // păstrat de server
    curataTot()
    m = await deschideRaport()                                        // raport nou, pe azi: vremea de acum intră în raport
    await trimite(m)
    expect(ref.bd.st.salvari).toHaveLength(2)
    expect(ref.bd.st.salvari[1].p_antet.meteo).toMatchObject({ temp: 9, alerte: ['ceață'], sursa_la: 'acum' })
  })

  it('„Reîncearcă tichetele” după ce mecanicul a reparat utilajul între timp: nu îl trece iar pe Nefuncțional, nu redeschide tichet / problemă; completează doar cererea de aprovizionare', async () => {
    ref.bd = bd({ erori: { 'tichete:insert': [null, ERR_403] } })     // tichetul utilajului pleacă, cererea de aprovizionare pică
    const m = await deschideRaport()
    await bifeazaDefect(m, 'pompa')
    await scrieAprov(m, 'ulei hidraulic 20 l')
    await trimite(m)
    expect(tichete('avarie_utilaj')).toHaveLength(1)
    expect(tichete('aprovizionare_santier')).toHaveLength(0)
    expect(m.text()).toMatch(/NU au plecat: cererea de aprovizionare/)
    // mecanicul repară: tichetul „reparat”, utilajul pus pe Functional în Logistica, problema rezolvată
    const tk = tichete('avarie_utilaj')[0]
    Object.assign(tk, { status: 'reparat', data_rezolvare: new Date(Date.now() + 2000).toISOString() })
    ref.bd.st.t.logistica_active[0].stare = 'Functional'
    ref.bd.st.t.logistica_probleme[0].status = 'rezolvata'
    await m.apasa(m.buton('Reîncearcă tichetele'))
    await m.pana(() => !m.text().includes('Se trimite'))
    expect(tichete('avarie_utilaj')).toHaveLength(1)
    expect(ref.bd.st.t.logistica_active[0].stare).toBe('Functional')
    expect(ref.bd.st.t.logistica_probleme).toHaveLength(1)
    expect(tichete('aprovizionare_santier')).toEqual([expect.objectContaining({ persoana_responsabila: KOS })])
    expect(m.text()).toContain('EX01: reparat sau în service între timp')
    expect(m.text()).toContain('Gata: tichetele raportului sunt trimise')
  })

  it('„Reîncearcă tichetele” după ce ALT telefon a salvat raportul cu altă aprovizionare → tichetele urmează ULTIMA salvare: cererea primește textul nou (nu pe cel vechi al acestui telefon)', async () => {
    ref.bd = bd({ alimentari: [], erori: { 'tichete_asignati:insert': [ERR_403] } })
    const m = await deschideRaport()
    await scrieAprov(m, 'electrozi 50 kg')
    await trimite(m)
    expect(m.text()).toMatch(/NU au plecat: .*atribuirii către Kostas/)
    // celălalt telefon: raportul salvat din nou cu 80 kg (de alt manager), dar tichetele LUI n-au apucat să plece (review r2 P2: „Gata” fără ele)
    const raport = ref.bd.st.t.rapoarte_zilnice[0]
    Object.assign(raport, { aprovizionare: 'electrozi 80 kg', sef_santier: 'ALT MANAGER', versiune_salvare: raport.versiune_salvare + 1 })
    await m.apasa(m.buton('Reîncearcă tichetele'))
    await m.pana(() => !m.text().includes('Se trimite'))
    expect(tichete('aprovizionare_santier')).toHaveLength(1)
    expect(tichete('aprovizionare_santier')[0].descriere).toContain('(ALT MANAGER):\n\nelectrozi 80 kg')   // ce e salvat acum, cu autorul salvării
    expect(tichete('aprovizionare_santier')[0].descriere).not.toContain('50 kg')
    expect(ref.bd.st.t.tichete_asignati).toEqual([expect.objectContaining({ profile_id: KOS })])          // și atribuirea completată
    expect(m.text()).toContain('urmează ultima salvare')
    expect(m.text()).toContain('Gata: tichetele raportului sunt trimise')
  })

  // ── Jakarinos r2 (runda 1 pe 5fddd10c): un tichet vechi nu ascunde avaria curentă; eșecul primei trimiteri nu devine „reparat”;
  //    ✕ apăsat din nou = avarie nouă; același necesar cu alt autor ≠ cerere nouă; reluarea fără sesiune = neconfirmat ──
  it('raport nou pre-completat „Nefunctional” din Logistica + un tichet de avarie vechi închis (altă avarie) → avaria STĂ: tichet nou, fără a rescrie starea', async () => {
    ref.bd = bd({ active: [{ id: 7, stare: 'Nefunctional' }],
      tichete: [tichetAvarie({ status: 'rezolvat', data_rezolvare: new Date(Date.now() - 48 * 3600e3).toISOString(), data_deschidere: new Date(Date.now() - 72 * 3600e3).toISOString() })] })
    const m = await deschideRaport()
    expect(m.text()).toContain('Avaria e deja raportată')              // pre-bifat ✕ (din Logistica), fără apăsare
    await trimite(m)
    expect(tichete('avarie_utilaj')).toHaveLength(2)
    expect(tichete('avarie_utilaj')[1]).toMatchObject({ entitate_id: 7, status: 'atribuit', persoana_responsabila: MIT })
    expect(ref.bd.st.t.logistica_probleme).toHaveLength(1)
    expect(ref.bd.st.cereri).not.toContain('logistica_active:update')   // starea e a mecanicului; e deja „Nefunctional”
    expect(m.text()).toContain('1 tichet deschis la Logistică')
    expect(m.text()).not.toMatch(/NU au plecat|Neconfirmate|între timp/)
  })

  it('prima trimitere pică de tot (nici starea, nici tichetul); omul iese și redeschide raportul → la actualizare avaria pleacă (nu e „reparat între timp”)', async () => {
    ref.bd = bd({ erori: { 'logistica_active:update': [ERR_403], 'tichete:insert': [ERR_403] } })
    let m = await deschideRaport()
    await bifeazaDefect(m, 'motor')
    await trimite(m)
    expect(tichete('avarie_utilaj')).toHaveLength(0)
    expect(ref.bd.st.t.logistica_active[0].stare).toBe('Functional')
    expect(m.text()).toMatch(/NU au plecat: .*Nefuncțional.*EX01.*tichetul către mecanic/s)
    curataTot()
    m = await deschideRaport()                                        // raportul de azi există: se editează (✕ vine din snapshot)
    expect(m.text()).toContain('Actualizează raportul')
    await trimite(m)
    expect(tichete('avarie_utilaj')).toEqual([expect.objectContaining({ entitate_id: 7, status: 'atribuit', persoana_responsabila: MIT })])
    expect(ref.bd.st.t.logistica_active[0].stare).toBe('Nefunctional')
    expect(ref.bd.st.t.logistica_probleme).toHaveLength(1)
    expect(m.text()).toContain('1 tichet deschis la Logistică')
    expect(m.text()).not.toMatch(/NU au plecat|Neconfirmate|între timp/)
  })

  it('re-editarea raportului de ieri: utilajul reparat între timp, dar omul apasă ✕ din nou cu alt motiv → avarie NOUĂ (tichet + Nefuncțional)', async () => {
    ref.bd = bd({ raport: raportIeri(), alimentari: [], active: [{ id: 7, stare: 'Functional' }],
      tichete: [tichetAvarie({ status: 'rezolvat', data_rezolvare: new Date().toISOString() })] })
    const m = await deschideRaport()
    await alegeZiua(m, IERI)
    expect(m.text()).toContain('Avaria e deja raportată')
    await m.apasa(m.buton('✕'))                                        // apăsat explicit pe utilajul deja ✕
    await m.scrie(m.d.querySelector('input[placeholder="Ce problemă are?"]'), 'alt defect: s-a rupt lanțul')
    expect(m.text()).not.toContain('Avaria e deja raportată')
    await trimite(m)
    expect(ref.bd.st.t.tichete).toHaveLength(2)
    expect(tichete('avarie_utilaj').at(-1).descriere).toContain('s-a rupt lanțul')
    expect(ref.bd.st.t.logistica_active[0].stare).toBe('Nefunctional')
    expect(m.text()).not.toMatch(/NU au plecat|Neconfirmate|între timp/)
  })

  it('cererea închisă la Achiziții, re-editată de ALT manager cu același necesar → nicio cerere nouă (antetul nu e necesarul)', async () => {
    const raport = { id: RAPORT_ID, aprovizionare: 'electrozi 50 kg', personal_snapshot: {}, utilaje_snapshot: [], poze: [] }
    ref.bd = bd({ raport, alimentari: [],
      tichete: [{ id: 901, numar_tichet: 'TKT-2026-0901', departament: 'comercial', subcategorie: 'aprovizionare_santier', entitate_tip: 'raport_aprovizionare', entitate_id: RAPORT_ID,
        status: 'rezolvat', persoana_responsabila: KOS, descriere: `Cerere de aprovizionare din raportul zilnic ${AZI} — șantier Lucrare test (PRIMUL MANAGER):\n\nelectrozi 50 kg` }] })
    const m = await deschideRaport()                                   // autorul de acum e „TEST MP”, nu „PRIMUL MANAGER”
    await trimite(m)
    expect(ref.bd.st.t.tichete).toHaveLength(1)
    expect(m.text()).toContain('deja închisă la Achiziții (același necesar)')
    expect(m.text()).not.toMatch(/NU au plecat|Neconfirmate|una nouă/)
  })

  // ── Jakarinos r2 (runda 2 pe 70da6ae2): reperul = momentul declarării (nu ziua); „In service” nu e rescris; CAS pe descrierea cererii;
  //    utilajul manual se ia din raportul salvat ──
  it('avaria veche închisă AZI dimineața, alta declarată la prânz cu prima trimitere picată; redeschiderea trimite avaria nouă (tichetul închis e dinaintea declarării)', async () => {
    ref.bd = bd({ erori: { 'logistica_active:update': [ERR_403], 'tichete:insert': [ERR_403] },
      tichete: [tichetAvarie({ status: 'rezolvat', data_rezolvare: new Date(Date.now() - 60e3).toISOString() })] })   // închis acum un minut, azi
    let m = await deschideRaport()
    await bifeazaDefect(m, 'alt defect: pompa')
    await trimite(m)
    expect(tichete('avarie_utilaj')).toHaveLength(1)                 // nimic nou (a picat)
    expect(m.text()).toMatch(/NU au plecat/)
    curataTot()
    m = await deschideRaport()
    expect(m.text()).toContain('Actualizează raportul')
    await trimite(m)
    expect(tichete('avarie_utilaj')).toHaveLength(2)
    expect(tichete('avarie_utilaj')[1].descriere).toContain('alt defect: pompa')
    expect(ref.bd.st.t.logistica_active[0].stare).toBe('Nefunctional')
    expect(ref.bd.st.salvari[0].p_antet.utilaje_snapshot[0].declarat_la).toMatch(/^\d{4}-\d{2}-\d{2}T/)   // momentul declarării, salvat
    expect(m.text()).not.toMatch(/NU au plecat|Neconfirmate|între timp/)
  })

  it('re-editarea raportului de ieri: utilajul e „In service” în Logistica (fără tichet) → tichetul pleacă, dar starea mecanicului NU e rescrisă', async () => {
    ref.bd = bd({ raport: raportIeri(), alimentari: [], active: [{ id: 7, stare: 'In service' }] })
    const m = await deschideRaport()
    await alegeZiua(m, IERI)
    await trimite(m)
    expect(tichete('avarie_utilaj')).toHaveLength(1)
    expect(ref.bd.st.t.logistica_active[0].stare).toBe('In service')
    expect(ref.bd.st.cereri).not.toContain('logistica_active:update')
    expect(m.text()).toContain('starea din Logistica rămâne a mecanicului')
    expect(m.text()).not.toMatch(/NU au plecat|Neconfirmate/)
  })

  it('două telefoane actualizează cererea deodată: A citește necesarul vechi, B salvează 80 kg și scrie cererea, A nu suprascrie (CAS pe descriere)', async () => {
    let elibereaza
    const raport = { id: RAPORT_ID, aprovizionare: 'electrozi 40 kg', personal_snapshot: {}, utilaje_snapshot: [], poze: [] }
    ref.bd = bd({ raport, alimentari: [], amanari: { 'tichete:update': new Promise(r => { elibereaza = r }) },
      tichete: [{ id: 901, numar_tichet: 'TKT-2026-0901', departament: 'comercial', subcategorie: 'aprovizionare_santier', entitate_tip: 'raport_aprovizionare', entitate_id: RAPORT_ID,
        status: 'atribuit', persoana_responsabila: KOS, descriere: 'Cerere de aprovizionare din raportul zilnic (X):\n\nelectrozi 40 kg' }],
      asignati: [{ id: 2, tichet_id: 901, profile_id: KOS }] })
    const m = await deschideRaport()
    await scrieAprov(m, 'electrozi 50 kg')
    await m.apasa(m.buton('Actualizează raportul'))                    // A: raportul salvat (50), cererea citită (40), scrierea ei în zbor
    await m.pana(() => ref.bd.st.cereri.filter(c => c === 'tichete:select').length >= 1)
    // B, între timp: raportul salvat cu 80 kg și cererea actualizată de el
    Object.assign(ref.bd.st.t.rapoarte_zilnice[0], { aprovizionare: 'electrozi 80 kg', versiune_salvare: 9 })
    ref.bd.st.t.tichete[0].descriere = 'Cerere de aprovizionare din raportul zilnic (B):\n\nelectrozi 80 kg'
    elibereaza()
    await m.pana(() => !m.text().includes('Se trimite'))
    expect(ref.bd.st.t.tichete).toHaveLength(1)
    expect(ref.bd.st.t.tichete[0].descriere).toContain('electrozi 80 kg')                        // necesarul mai nou rămâne
    expect(ref.bd.st.t.tichete[0].descriere).not.toContain('50 kg')
    expect(m.text()).toContain('schimbată între timp de altă salvare')
    expect(m.text()).not.toMatch(/NU au plecat|Neconfirmate/)
  })

  it('reluarea după ce ALT telefon a adăugat un utilaj manual defect → avertizarea pentru el vine din raportul salvat', async () => {
    ref.bd = bd({ alimentari: [], erori: { 'tichete:insert': [ERR_403] } })
    const m = await deschideRaport()
    await scrieAprov(m, 'geotextil 200 mp')
    await trimite(m)
    expect(m.text()).toMatch(/NU au plecat: cererea de aprovizionare/)
    ref.bd.st.t.rapoarte_zilnice[0].utilaje_snapshot = [{ active_id: null, cod: '', nume: 'Compresor închiriat', stare: 'nefunctional', motiv: 'nu pornește' }]
    await m.apasa(m.buton('Reîncearcă tichetele'))
    await m.pana(() => !m.text().includes('Se trimite'))
    expect(tichete('aprovizionare_santier')).toHaveLength(1)
    expect(m.text()).toMatch(/Compresor închiriat: introdus manual, fără fișă în Logistică/)
    expect(m.text()).toContain('Gata: tichetele raportului sunt trimise')
  })

  // ── Jakarinos r3 (pe a8987134): momentul declarării = apăsarea ✕ (nu salvarea); CAS pe stare la scriere; raportul recitit înaintea
  //    actualizării cererii; „respins” nu e reparație ──
  it('✕ apăsat la 10:00, mecanicul închide tichetul la 10:05, salvarea la 10:10 → reparația stă (momentul declarării e apăsarea), fără tichet nou / Nefunctional', async () => {
    ref.bd = bd({ tichete: [tichetAvarie()] })                         // tichetul avariei dinainte, deschis
    const m = await deschideRaport()
    await bifeazaDefect(m, 'iar furtunul')
    await new Promise(r => setTimeout(r, 5))
    Object.assign(ref.bd.st.t.tichete[0], { status: 'rezolvat', data_rezolvare: new Date().toISOString() })   // mecanicul: reparat, după apăsare
    await trimite(m)
    expect(tichete('avarie_utilaj')).toHaveLength(1)
    expect(ref.bd.st.t.logistica_active[0].stare).toBe('Functional')
    expect(ref.bd.st.cereri).not.toContain('logistica_active:update')
    expect(m.text()).toContain('EX01: reparat sau în service între timp')
    expect(Date.parse(ref.bd.st.salvari[0].p_antet.utilaje_snapshot[0].declarat_la)).toBeLessThanOrEqual(Date.parse(ref.bd.st.t.tichete[0].data_rezolvare))
  })

  it('mecanicul pune „In service” între citirea triajului și scrierea stării → starea lui rămâne (CAS pe „Functional”), tichetul pleacă', async () => {
    let elibereaza
    ref.bd = bd({ amanari: { 'logistica_active:update': new Promise(r => { elibereaza = r }) } })
    const m = await deschideRaport()
    await bifeazaDefect(m, 'motor')
    await m.apasa(m.buton('Trimite raportul'))
    await m.pana(() => ref.bd.st.cereri.includes('tichete:select'))      // triajul a citit (Logistica „Functional”, fără tichete)
    ref.bd.st.t.logistica_active[0].stare = 'In service'                 // mecanicul, cât scrierea stării e în zbor
    elibereaza()
    await m.pana(() => !m.text().includes('Se trimite'))
    expect(ref.bd.st.t.logistica_active[0].stare).toBe('In service')
    expect(tichete('avarie_utilaj')).toHaveLength(1)
    expect(m.text()).toContain('schimbată de mecanic între timp și rămâne a lui')
    expect(m.text()).not.toMatch(/NU au plecat|Neconfirmate/)
  })

  it('A citește raportul cu 50 kg; B salvează 80 kg și scrie cererea; A citește cererea (80) → nu o „actualizează” la 50 (raportul e recitit înainte)', async () => {
    let elibereaza
    const raport = { id: RAPORT_ID, aprovizionare: 'electrozi 40 kg', personal_snapshot: {}, utilaje_snapshot: [], poze: [] }
    ref.bd = bd({ raport, alimentari: [], amanari: { 'tichete:select': new Promise(r => { elibereaza = r }) },
      tichete: [{ id: 901, numar_tichet: 'TKT-2026-0901', departament: 'comercial', subcategorie: 'aprovizionare_santier', entitate_tip: 'raport_aprovizionare', entitate_id: RAPORT_ID,
        status: 'atribuit', persoana_responsabila: KOS, descriere: 'Cerere de aprovizionare din raportul zilnic (X):\n\nelectrozi 40 kg' }],
      asignati: [{ id: 2, tichet_id: 901, profile_id: KOS }] })
    const m = await deschideRaport()
    await scrieAprov(m, 'electrozi 50 kg')
    await m.apasa(m.buton('Actualizează raportul'))                    // A: raportul salvat și recitit (50); citirea cererii în zbor
    await m.pana(() => ref.bd.st.cereri.includes('rapoarte_zilnice:select'))
    Object.assign(ref.bd.st.t.rapoarte_zilnice[0], { aprovizionare: 'electrozi 80 kg', versiune_salvare: 9 })   // B: raport + cerere cu 80
    ref.bd.st.t.tichete[0].descriere = 'Cerere de aprovizionare din raportul zilnic (B):\n\nelectrozi 80 kg'
    elibereaza()
    await m.pana(() => !m.text().includes('Se trimite'))
    expect(ref.bd.st.t.tichete).toHaveLength(1)
    expect(ref.bd.st.t.tichete[0].descriere).toContain('electrozi 80 kg')
    expect(ref.bd.st.cereri).not.toContain('tichete:update')
    expect(m.text()).toContain('schimbată între timp de altă salvare')
    expect(m.text()).not.toMatch(/NU au plecat|Neconfirmate/)
  })

  it('re-editarea raportului de ieri: tichetul avariei a fost RESPINS de mecanic (Logistica „Functional”) → nu se redeschide automat, dar nu e „reparat”: mesaj aparte', async () => {
    ref.bd = bd({ raport: raportIeri({ utilaje_snapshot: [{ ...raportIeri().utilaje_snapshot[0], declarat_la: new Date(Date.now() - 2 * 86400000).toISOString() }] }),
      alimentari: [], tichete: [tichetAvarie({ status: 'respins', data_inchidere: new Date(Date.now() - 3600e3).toISOString() })] })
    const m = await deschideRaport()
    await alegeZiua(m, IERI)
    await trimite(m)
    expect(tichete('avarie_utilaj')).toHaveLength(1)
    expect(ref.bd.st.cereri).not.toContain('logistica_active:update')
    expect(m.text()).toContain('EX01: tichetul de avarie a fost RESPINS de mecanic după declarare')
    expect(m.text()).not.toMatch(/reparat sau în service|NU au plecat|Neconfirmate/)
  })

  it('reluarea fără sesiune → „Neconfirmate” (nu se știe ce a plecat data trecută), nu „NU au plecat”', async () => {
    ref.bd = bd({ alimentari: [], erori: { 'tichete:insert': [ERR_403] } })
    const m = await deschideRaport()
    await scrieAprov(m, 'geotextil 200 mp')
    await trimite(m)
    expect(m.text()).toMatch(/NU au plecat: cererea de aprovizionare/)
    ref.bd.st.faraSesiune = true
    await m.apasa(m.buton('Reîncearcă tichetele'))
    await m.pana(() => !m.text().includes('Se trimite'))
    expect(m.text()).toMatch(/Neconfirmate \(poate au plecat, poate nu\): cererea de aprovizionare către Kostas \(Achiziții\) \(nu ești conectat\)/)
    expect(m.text()).not.toContain('NU au plecat')
  })

  // Astra 26.12 (confirmate pe cod): tichetul „în service” e deschis (nu se dublează); un tichet de alt fel nu oprește avaria;
  // un tichet de avarie scris de mână nu e modificat; cererea închisă la Achiziții + text nou = cerere nouă
  it('tichetul utilajului e „în service” → e tot deschis: fără tichet nou, doar nota în jurnalul problemei', async () => {
    ref.bd = bd({ tichete: [tichetAvarie({ status: 'in_service' })], asignati: [{ id: 1, tichet_id: 900, profile_id: MIT }],
      probleme: [{ id: 300, activ_id: 7, status: 'asteapta_service', tichet_id: 900 }] })
    const m = await deschideRaport()
    await bifeazaDefect(m, 'tot pompa')
    await trimite(m)
    expect(ref.bd.st.t.tichete).toHaveLength(1)
    expect(ref.bd.st.t.logistica_probleme).toHaveLength(1)
    expect(ref.bd.st.t.logistica_probleme_jurnal).toEqual([expect.objectContaining({ problema_id: 300, data: AZI })])
    expect(m.text()).not.toMatch(/NU au plecat|Neconfirmate|tichet deschis/)
  })

  it('un tichet de alt fel (documente lipsă) deschis pe utilaj nu oprește tichetul de avarie', async () => {
    ref.bd = bd({ tichete: [{ id: 900, numar_tichet: 'TKT-2026-0900', departament: 'logistica', subcategorie: 'documente_lipsa', entitate_tip: 'activ', entitate_id: 7, status: 'deschis', descriere: 'Lipsește ITP' }] })
    const m = await deschideRaport()
    await bifeazaDefect(m, 'motor')
    await trimite(m)
    expect(tichete('avarie_utilaj')).toEqual([expect.objectContaining({ entitate_id: 7, persoana_responsabila: MIT })])
    expect(ref.bd.st.t.tichete.find(x => x.id === 900)).toMatchObject({ status: 'deschis', descriere: 'Lipsește ITP' })
    expect(m.text()).not.toMatch(/NU au plecat|Neconfirmate/)
  })

  it('un tichet de avarie scris de mână, deschis, fără responsabil → oprește dublura, dar NU e atribuit / legat automat', async () => {
    ref.bd = bd({ tichete: [tichetAvarie({ status: 'deschis', persoana_responsabila: null, descriere: 'Pompa pierde ulei — scris de mecanic' })] })
    const m = await deschideRaport()
    await bifeazaDefect(m, 'pompa')
    await trimite(m)
    expect(ref.bd.st.t.tichete).toHaveLength(1)
    expect(ref.bd.st.t.tichete[0]).toMatchObject({ status: 'deschis', persoana_responsabila: null })
    expect(ref.bd.st.t.tichete_asignati).toEqual([])
    expect(ref.bd.st.t.logistica_probleme).toEqual([expect.objectContaining({ activ_id: 7, tichet_id: null })])
    expect(m.text()).not.toMatch(/NU au plecat|Neconfirmate/)
  })

  it('cererea raportului închisă la Achiziții: același text → nimic; text schimbat la re-editare → cerere nouă (cea închisă nu se modifică)', async () => {
    const raport = { id: RAPORT_ID, aprovizionare: 'electrozi 50 kg', personal_snapshot: {}, utilaje_snapshot: [], poze: [] }
    ref.bd = bd({ raport, alimentari: [],
      tichete: [{ id: 901, numar_tichet: 'TKT-2026-0901', departament: 'comercial', subcategorie: 'aprovizionare_santier', entitate_tip: 'raport_aprovizionare', entitate_id: RAPORT_ID, status: 'atribuit', descriere: 'vechi', persoana_responsabila: KOS }],
      asignati: [{ id: 2, tichet_id: 901, profile_id: KOS }] })
    let m = await deschideRaport(); await trimite(m)                   // runda 1: cererea deschisă primește textul raportului
    expect(m.text()).toContain('actualizată la Achiziții')
    curataTot()
    ref.bd.st.t.tichete[0].status = 'rezolvat'                         // Kostas închide cererea
    m = await deschideRaport(); await trimite(m)                       // runda 2: nimic schimbat → nimic de făcut
    expect(ref.bd.st.t.tichete).toHaveLength(1)
    expect(m.text()).not.toMatch(/NU au plecat|Neconfirmate|cerere nouă|una nouă/)
    curataTot()
    m = await deschideRaport(); await scrieAprov(m, 'electrozi 80 kg'); await trimite(m)   // runda 3: nevoie nouă după închidere
    expect(tichete('aprovizionare_santier')).toHaveLength(2)
    expect(ref.bd.st.t.tichete[0]).toMatchObject({ status: 'rezolvat' })                   // cea închisă, neatinsă
    expect(ref.bd.st.t.tichete[0].descriere).not.toContain('80 kg')
    expect(tichete('aprovizionare_santier')[1]).toMatchObject({ status: 'atribuit', persoana_responsabila: KOS })
    expect(tichete('aprovizionare_santier')[1].descriere).toContain('electrozi 80 kg')
    expect(m.text()).toContain('era închisă la Achiziții: se deschide una nouă')
    expect(m.text()).not.toMatch(/NU au plecat|Neconfirmate/)
  })

  it('utilaj introdus manual (fără fișă în Logistică) bifat ✕ → mesajul spune că tichetul nu se deschide automat', async () => {
    ref.bd = bd({ alimentari: [] })
    const m = await deschideRaport()
    await m.apasa(m.buton('Adaugă utilaj / mașină manual'))
    await m.scrie(m.d.querySelector('input[placeholder="Nume utilaj / mașină"]'), 'Compresor închiriat')
    await m.apasa(m.butoane().filter(b => b.textContent === '✕').at(-1))
    await m.scrie(m.d.querySelector('input[placeholder="Ce problemă are?"]'), 'nu pornește')
    await trimite(m)
    expect(ref.bd.st.cereri.filter(c => c.startsWith('tichete'))).toEqual([])
    expect(m.text()).toMatch(/Compresor închiriat: introdus manual, fără fișă în Logistică/)
    expect(m.text()).not.toMatch(/NU au plecat|Neconfirmate/)
  })
})
