// Test de ecran (jsdom + react-dom): raportul zilnic din /m (ecranul REAL AppMobilManageri → „Raport lucrare”) cu tichetele automate pe SERVER
// (fn_raport_zilnic_tichete, migrarea 20270323a). Telefonul NU mai scrie tichete / stări / probleme: după salvare cheamă O funcție cu id-ul
// raportului și povestește răspunsul; la eroare spune că tichetele nu sunt confirmate și oferă „Reîncearcă tichetele”. Clientul Supabase e FALS
// (tabele în memorie, RPC-urile raportului, răspunsuri / erori injectate pe funcția de tichete). Așteptările vin din regula de business (ce a
// plecat se spune; ce nu e confirmat se spune și se poate relua; telefonul nu mai scrie nimic direct), nu din cod (L25). Fără jsdom suita PICĂ.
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

const UID = '00000000-0000-4000-8000-000000000700'
// aceeași definiție a zilei ca ecranul de pe acest branch (azi() = ziua UTC); după PR #1532 (ziua României) constantele trec pe Intl / Europe/Bucharest
const AZI = new Date().toISOString().slice(0, 10)
const IERI = new Date(Date.now() - 86400000).toISOString().slice(0, 10)
const b64u = o => Buffer.from(JSON.stringify(o)).toString('base64url')
const TOKEN = `${b64u({ alg: 'HS256' })}.${b64u({ sub: UID, role: 'authenticated' })}.semnatura-test`
// utilajul de pe șantierul 1 (alimentat azi → apare în raportul nou)
const ALIM = { site_id: 1, active_id: 7, cod_intern: 'EX01', nr_inmatriculare: '', marca: 'Excavator', model: 'Test', tip_categorie: 'Utilaj', ultima_alimentare: AZI }
const RAPORT_ID = 55
const SCRIERI = /^(tichete|tichete_asignati|logistica_active|logistica_probleme|logistica_probleme_jurnal|profiles):(insert|update)$/

/**
 * baza falsă: raport = rândul raportului deja salvat (re-editare) sau null; alimentari = utilajele văzute pe șantier;
 * tichete = coada de răspunsuri ale funcției de tichete ({ data } sau { error }); gol = răspuns „ca serverul” din raportul salvat;
 * salvareEroare = fn_raport_zilnic_salveaza refuză
 */
function bd({ raport = null, alimentari = [ALIM], tichete = [], salvareEroare = null, salvareAmanata = false } = {}) {
  const t = {
    profiles: [{ id: UID, name: 'TEST MP', role: 'manager', is_owner: false }],
    profile_sites: [{ profile_id: UID, site_id: 1, sites: { id: 1, name: 'Lucrare test' } }],
    sites: [{ id: 1, name: 'Lucrare test', proiect_id: null, adresa: null, active: true }],
    v_active_santier_recent: alimentari, logistica_active: [{ id: 7, stare: 'Functional' }],
    rapoarte_zilnice: raport ? [{ site_id: 1, data: AZI, versiune_salvare: 3, ...raport }] : [],
    meteo_cache: [], v_pontaj_personal_santier: [], logistica_alimentari: [],
  }
  const st = { t, cereri: [], salvari: [], apeluri: [], tichete }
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
      getSession: async () => ({ data: { session: { access_token: TOKEN, user: { id: UID, email: 'mp@gazpet.ro' } } }, error: null }),
      getUser: async () => ({ data: { user: { id: UID, email: 'mp@gazpet.ro' } }, error: null }),
      onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }),
    },
    from: tabel => {
      const f = { op: 'select', filt: [], lim: null, unul: false }
      const q = {
        select: () => q, insert: () => { f.op = 'insert'; return q }, update: v => { f.op = 'update'; return q },
        eq: (c, v) => { f.filt.push(x => String(x[c]) === String(v)); return q },
        in: (c, a) => { f.filt.push(x => a.map(String).includes(String(x[c]))); return q },
        lt: (c, v) => { f.filt.push(x => x[c] < v); return q },
        is: (c, v) => { f.filt.push(x => (v === null ? x[c] == null : x[c] === v)); return q },
        ilike: () => q, like: () => q, order: () => q, limit: n => { f.lim = n; return q },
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
        const salveaza = () => {
          if (salvareEroare) return { data: null, error: salvareEroare }
          const v = (args.p_versiune || 0) + 1
          let r = rand()
          if (!r) { r = { id: RAPORT_ID, site_id: args.p_site, data: args.p_data, versiune_salvare: 0 }; t.rapoarte_zilnice.push(r) }
          Object.assign(r, args.p_antet, { versiune_salvare: v })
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
    storage: { from: () => ({ createSignedUrl: async () => ({ data: null, error: null }), upload: async () => { throw new Error('fără poze în acest test') } }) },
  }
  return { client, st }
}

const PROFIL = { id: UID, is_owner: false, module_access: [], module_access_levels: {} }
const FORMULAR = /Trimite raportul|Actualizează raportul/
const deschideRaport = async () => {
  const m = await monteaza(<MemoryRouter initialEntries={['/m']}><AppMobilManageri authProfile={PROFIL} authGata /></MemoryRouter>)
  await m.apasa(m.buton('lucrare'))
  await m.pana(() => FORMULAR.test(m.text()))
  return m
}
const trimite = async m => { await m.apasa(m.buton(m.text().includes('Actualizează raportul') ? 'Actualizează raportul' : 'Trimite raportul')); await m.pana(() => !m.text().includes('Se trimite')) }
const aprovInput = m => m.d.querySelector('textarea[placeholder^="ex: electrozi"]')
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
})
