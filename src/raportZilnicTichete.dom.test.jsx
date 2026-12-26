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
const AZI = new Date().toISOString().slice(0, 10)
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
function bd({ raport = null, alimentari = [ALIM], tichete = [], probleme = [], jurnal = [], erori = {}, pierde = {} } = {}) {
  const t = {
    profiles: [{ id: UID, name: 'TEST MP', role: 'manager', is_owner: false }, { id: MIT, name: 'MITRACHE TEST' }, { id: KOS, name: 'KOSTAS TEST' }],
    profile_sites: [{ profile_id: UID, site_id: 1, sites: { id: 1, name: 'Lucrare test' } }],
    sites: [{ id: 1, proiect_id: null, name: 'Lucrare test', adresa: null, active: true }],
    v_active_santier_recent: alimentari, logistica_active: [{ id: 7, stare: 'Functional' }],
    tichete: tichete.map(x => ({ ...x })), tichete_asignati: [], logistica_probleme: probleme.map(x => ({ ...x })),
    logistica_probleme_jurnal: jurnal.map(x => ({ ...x })),
  }
  let urm = 5000
  const st = { t, cereri: [], salvari: [], faraSesiune: false, erori, pierde }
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
    r = r.map(x => ({ ...x }))
    return { data: f.unul ? r[0] || null : r, error: null, status: 200 }
  }
  const client = {
    auth: {
      getSession: async () => ({ data: { session: st.faraSesiune ? null : { access_token: TOKEN, user: { id: UID, email: 'mp@gazpet.ro' } } }, error: null }),
      getUser: async () => ({ data: { user: { id: UID, email: 'mp@gazpet.ro' } }, error: null }),
      onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }),
    },
    from: tabel => {
      const f = { op: 'select', filt: [], ord: null, lim: null, unul: false, val: null, sel: false }
      const q = {
        select: () => { if (f.op !== 'select') f.sel = true; return q },
        insert: v => { f.op = 'insert'; f.val = v; return q },
        update: v => { f.op = 'update'; f.val = v; return q },
        eq: (c, v) => { f.filt.push(x => String(x[c]) === String(v)); return q },
        in: (c, a) => { f.filt.push(x => a.map(String).includes(String(x[c]))); return q },
        lt: (c, v) => { f.filt.push(x => x[c] < v); return q },
        ilike: (c, p) => { f.filt.push(x => likeRe(p, 'i').test(x[c] || '')); return q },
        like: (c, p) => { f.filt.push(x => likeRe(p, '').test(x[c] || '')); return q },
        order: (c, o) => { f.ord = [c, o?.ascending !== false]; return q },
        limit: n => { f.lim = n; return q },
        maybeSingle: () => { f.unul = true; return q }, single: () => { f.unul = true; return q },
        then: (a, b) => Promise.resolve().then(() => executa(tabel, f)).then(a, b),
      }
      return q
    },
    rpc: async (fn, args) => {
      if (fn === 'fn_raport_zilnic_citeste') return { data: { versiune: raport ? 3 : 0, linii: [], raport, distributie: [] }, error: null }
      if (fn === 'fn_raport_zilnic_salveaza') {
        st.salvari.push(args)
        const v = (args.p_versiune || 0) + 1
        return { data: { ok: true, raport_id: raport?.id ?? RAPORT_ID, versiune: v, versiune_curenta: v, duplicat: false }, error: null }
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

  it('eroare la atribuire (tichete_asignati) → tichetul există, dar mesajul spune că nu apare la mecanic', async () => {
    ref.bd = bd({ erori: { 'tichete_asignati:insert': [ERR_403] } })
    const m = await deschideRaport()
    await bifeazaDefect(m, 'motor')
    await trimite(m)
    expect(tichete('avarie_utilaj')).toHaveLength(1)
    expect(m.text()).toMatch(/NU au plecat: atribuirea către mecanic \(Mitrache\)/)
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
    expect(m.text()).toContain('Gata: tichetele raportului sunt trimise')
  })

  it('re-editarea raportului (de două ori în aceeași zi) → fără tichete duble: cererea de aprovizionare se actualizează, utilajul are deja tichet, nota din jurnal o singură dată', async () => {
    const raport = { id: RAPORT_ID, lucrari_efectuate: 'sapatura', aprovizionare: 'electrozi 50 kg', personal_snapshot: {},
      utilaje_snapshot: [{ active_id: 7, cod: 'EX01', nume: 'Excavator', tip: 'Utilaj', stare: 'nefunctional', motiv: 'furtun spart' }], poze: [] }
    ref.bd = bd({ raport, alimentari: [],
      tichete: [
        { id: 900, numar_tichet: 'TKT-2026-0900', departament: 'logistica', subcategorie: 'avarie_utilaj', entitate_tip: 'activ', entitate_id: 7, status: 'atribuit' },
        { id: 901, numar_tichet: 'TKT-2026-0901', departament: 'comercial', subcategorie: 'aprovizionare_santier', entitate_tip: 'raport_aprovizionare', entitate_id: RAPORT_ID, status: 'atribuit', descriere: 'vechi' },
      ],
      probleme: [{ id: 300, activ_id: 7, status: 'deschisa' }] })
    for (const runda of [1, 2]) {
      const m = await deschideRaport()
      expect(m.text()).toContain('Actualizează raportul')
      if (runda === 2) await scrieAprov(m, 'electrozi 80 kg')
      await trimite(m)
      expect(m.text(), `runda ${runda}`).not.toMatch(/NU au plecat|Neconfirmate/)
      expect(m.text()).toContain('actualizată la Kostas')
      curataTot()
    }
    expect(ref.bd.st.salvari).toHaveLength(2)
    expect(ref.bd.st.t.tichete).toHaveLength(2)                      // niciun tichet nou
    expect(ref.bd.st.t.tichete.find(x => x.id === 901).descriere).toContain('electrozi 80 kg')
    expect(ref.bd.st.t.logistica_probleme).toHaveLength(1)
    expect(ref.bd.st.t.logistica_probleme_jurnal).toEqual([expect.objectContaining({ problema_id: 300, data: AZI, created_by: UID })])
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
})
