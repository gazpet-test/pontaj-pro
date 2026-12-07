// Teste de componentă (CTC S4b): fila „📝 PVLA” montată cu react-dom în jsdom, cu un client Supabase FALS (fără rețea).
// Scenariile (așteptările din docs/ctc/S4_PVLA.md §2.4–§2.9, §9): fără migrare = „încă neactiv”, fără scrieri; rolurile vin de la server (CTC verifică, RTE / MP
// decid pe șablon); ciorna nouă trimite p_date cu exact cheile contractului; verificarea trimite versiunea CITITĂ; pornirea seriei doar pentru CTC, cu regula
// „continuă seria istorică” și fără pornire anterioară; manifestul PV-ului tipărit se citește din BD; cititorul nu vede acțiuni.
// jsdom nu e dependență a proiectului: se caută în node_modules sau în REDARI_JSDOM_DIR. Fără el, suita e SĂRITĂ VIZIBIL.
import React from 'react'
import { afterEach, describe, it, expect, vi } from 'vitest'
import { createRequire } from 'node:module'
import path from 'node:path'

const fals = vi.hoisted(() => ({ cont: 'cont-A', rpc: [], tabele: {}, rpcRaspuns: null, nepermise: [], ascultatori: [], eroareTabel: {} }))
vi.mock('../lib/supabase.js', () => {
  const constructor = (tabel) => {
    const f = []
    let lim = null, ord = null
    const q = {
      select: () => q, order: (c) => { ord = c; return q },
      eq: (c, v) => { f.push(r => r[c] === v); return q },
      gt: (c, v) => { f.push(r => r[c] > v); return q },
      in: (c, v) => { f.push(r => v.includes(r[c])); return q },
      limit: (n) => { lim = n; return q },
      then: (a, b) => {
        if (fals.eroareTabel[tabel]) return Promise.resolve({ data: null, error: fals.eroareTabel[tabel] }).then(a, b)
        let d = (fals.tabele[tabel] || []).filter(r => f.every(p => p(r)))
        if (ord) d = [...d].sort((x, y) => x[ord] - y[ord])
        if (lim != null) d = d.slice(0, lim)
        return Promise.resolve({ data: d, error: null }).then(a, b)
      },
    }
    return q
  }
  return { supabase: {
    auth: {
      getSession: async () => ({ data: { session: fals.cont ? { user: { id: fals.cont } } : null }, error: null }),
      onAuthStateChange: (f) => { fals.ascultatori.push(f); return { data: { subscription: { unsubscribe: () => { fals.ascultatori = fals.ascultatori.filter(x => x !== f) } } } } },
    },
    rpc: async (nume, args) => {
      fals.rpc.push([nume, args])
      if (nume === 'fn_executie_proiect_permis') return { data: !fals.nepermise.includes(args.p_proiect), error: null, status: 200 }
      return fals.rpcRaspuns(nume, args)
    },
    from: (t) => constructor(t),
  } }
})
import CtcPvlaRegistru from './CtcPvlaRegistru.jsx'

let JSDOM = null
const surse = [import.meta.url, process.env.REDARI_JSDOM_DIR && path.join(process.env.REDARI_JSDOM_DIR, 'package.json')].filter(Boolean)
for (const s of surse) { try { JSDOM = createRequire(s)('jsdom').JSDOM; break } catch { /* următoarea sursă */ } }
const MOTIV_SARIT = 'SĂRIT: lipsește jsdom (nu e dependență a proiectului; rulează cu REDARI_JSDOM_DIR=<dir cu jsdom instalat>)'
if (!JSDOM) console.warn(`[CtcPvlaRegistru.test] ${MOTIV_SARIT}`)
const dom = JSDOM ? describe : describe.skip
const numeDom = t => (JSDOM ? t : `${t} — ${MOTIV_SARIT}`)

let curata = []
afterEach(() => { [...curata].reverse().forEach(f => f()); curata = [] })

async function monteaza(element) {
  const j = new JSDOM('<!doctype html><div id="r"></div>', { pretendToBeVisual: true, url: 'https://erp.local/' })
  const vechi = { window: globalThis.window, document: globalThis.document, localStorage: globalThis.localStorage, navigator: globalThis.navigator }
  Object.assign(globalThis, { window: j.window, document: j.window.document, localStorage: j.window.localStorage })
  const coada = new Map()
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { userAgent: j.window.navigator.userAgent, locks: { request: (nume, _o, fn) => { const p = (coada.get(nume) || Promise.resolve()).then(() => fn()); coada.set(nume, p.catch(() => {})); return p } } } })
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  const { createRoot } = await import('react-dom/client')
  const act = React.act || (await import('react-dom/test-utils')).act
  const root = createRoot(j.window.document.getElementById('r'))
  const d = j.window.document
  const asteapta = async () => { await act(async () => { for (let i = 0; i < 150; i++) await Promise.resolve() }) }
  await act(async () => { root.render(element) })
  await asteapta()
  curata.push(() => { act(() => root.unmount()); Object.defineProperty(globalThis, 'navigator', { configurable: true, value: vechi.navigator }); Object.assign(globalThis, { window: vechi.window, document: vechi.document, localStorage: vechi.localStorage }) })
  const butoane = text => [...d.querySelectorAll('button')].filter(x => x.textContent.includes(text))
  const apasa = async el => { await act(async () => { el.dispatchEvent(new j.window.MouseEvent('click', { bubbles: true })) }); await asteapta() }
  const alege = async (el, v) => {
    await act(async () => {
      Object.getOwnPropertyDescriptor(j.window.HTMLSelectElement.prototype, 'value').set.call(el, v)
      el.dispatchEvent(new j.window.Event('change', { bubbles: true }))
    })
    await asteapta()
  }
  const scrie = async (el, v) => {
    const proto = el.tagName === 'TEXTAREA' ? j.window.HTMLTextAreaElement.prototype : j.window.HTMLInputElement.prototype
    await act(async () => {
      Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, v)
      el.dispatchEvent(new j.window.Event('input', { bubbles: true }))
    })
    await asteapta()
  }
  const camp = (eticheta) => {
    const l = [...d.querySelectorAll('div')].find(x => x.childNodes.length === 1 && x.childNodes[0].nodeType === 3 && x.textContent.trim().startsWith(eticheta))
    return l?.parentElement?.querySelector('input, select, textarea') || null
  }
  return { j, d, butoane, apasa, alege, scrie, camp, asteapta, text: () => d.body.textContent }
}

const OPT = {
  stari: ['ciorna', 'verificata', 'tiparita', 'abandonata'], origini: ['emis', 'restanta', 'import_istoric'], localizari: ['interval', 'punct', 'obiect', 'ca_in_document'],
  participari: ['a_participat', 'absent_sondaj', 'nu_se_aplica', 'necunoscut'], roluri_externe: ['diriginte', 'proiectant', 'isc'], pachet_stari: ['deschis', 'tiparit', 'abandonat'],
  sablon_stari: ['propus', 'aprobat_ctc_rte', 'aprobat', 'respins', 'inlocuit'], sablon_pasi: ['confirma_rte', 'aproba', 'respinge'], forme_canonice: { cifre_A: 'A' },
  sablon_tranzitii: ['propus>aprobat_ctc_rte', 'propus>respins', 'aprobat_ctc_rte>aprobat', 'aprobat_ctc_rte>respins', 'aprobat>inlocuit'],
  rubrici: ['nr', 'data', 'faza', 'identificare', 'proiect_nr', 'planse', 'dispozitie_nr', 'dispozitie_data', 'concluzii', 'se_poate_trece_la'],
  campuri_ciorna: ['unitate_id', 'lant', 'faza_cod', 'obiect', 'subtraversare_id', 'origine', 'data_planificata', 'data_inceput', 'data_sfarsit', 'localizare', 'cantitati', 'teava', 'planse',
    'dispozitie_santier', 'proiectant_participare', 'anunt', 'proiect_nr', 'observatii', 'semnatari_alesi', 'suduri', 'tip_corectie', 'dovada', 'motiv', 'interpretari_reconfirmate', 'texte_act'],
  teava_chei: ['dn', 'de_mm', 'grosimi_mm', 'marca', 'dn_tub'], maxime: { motiv: 500, dovada: 500, observatii: 2000, nume: 200, planse: 5, ancora: 150, fisier: 500, suduri: 2000 },
  operatii: ['ciorna_salveaza', 'verifica', 'tipareste'],
}
const FAZE = [{ id: 2, profil_versiune_id: 1, cod: 'LANSARE', volum: 'conducta', denumire: 'Lansarea conductei în șanț', istoric_doar: false, bm_cerute: [] }]
const LANTURI = [{ id: 2, profil_versiune_id: 1, lant: 'fir_curent', ordine: 70, faza_cod: 'LANSARE', obiect: 'conducta' }]
const UNITATI = [{ id: 5, carte_id: 7, cod: 'T1', denumire: 'Tronsonul 1', volum: 'conducta', localizare: 'interval_km', km_start_m: 0, km_end_m: 12500, stare: 'activa', ordine: 1 }]
const PV_CIORNA = { id: 40, carte_id: 7, unitate_id: 5, volum: 'conducta', origine: 'emis', profil_validare: 'emitere', faza_cod: 'LANSARE', lant: 'fir_curent', obiect: 'conducta',
  data_inceput: '2026-05-14', data_sfarsit: '2026-05-14', localizare: { tip: 'interval', segmente: [{ de_la_m: 1180, pana_la_m: 1992 }] }, cantitati: { L_m: 812 }, teava: { dn: 600 },
  planse: ['Schema T1'], proiectant_participare: 'nu_se_aplica', semnatari_alesi: {}, stare: 'ciorna', versiune: 2, pachet_id: null, corecteaza_document_id: null }
const PV_TIPARIT = { ...PV_CIORNA, id: 41, stare: 'tiparita', versiune: 4, document_id: 90, manifest: { numar_afisat: '721A', document_id: 90, versiune: 1, sablon_id: 3, amprenta: 'ab'.repeat(16),
  campuri: { nr: { forma: 'valoare', text: '721A' }, faza: { forma: 'valoare', text: 'lansare Dn600, L = 812 m – TRONSON T1' } }, semnatari: { ctc: { nume: 'SINTETIC', prenume: 'CTC' }, proiectant: { participare: 'nu_se_aplica' } } } }
const SERII = [{ id: 3, carte_id: 7, volum: 'conducta', cheie: 'istorica:A', istorica: true, eticheta: 'A', descriere: 'PV-urile de pe hârtie', ultimul_numar: 0 }]
const REGULI = [{ id: 1, carte_id: 7, stare: 'activa', versiune: 1, serie_pvla: 'continua_serie_istorica' }]
const baza = ({ scriere = true, roluri = { proiect: true, scriere: true, ctc: true, rte: false, mp: false } } = {}) => (nume, args) => {
  if (nume === 'fn_ctc_pvla_registru_optiuni') return { data: OPT, error: null, status: 200 }
  if (nume === 'fn_ctc_drept') return { data: args.p_scriere ? scriere : true, error: null, status: 200 }
  if (nume === 'fn_ctc_pvla_rolurile_mele') return { data: roluri, error: null, status: 200 }
  // răspunsurile conforme contractului (rândul întors de RPC): id-ul și versiunea cererii, starea rezultată
  if (nume === 'fn_ctc_pvla_ciorna_salveaza') return { data: { id: args.p_pvla ?? 42, versiune: (args.p_versiune_citita ?? 0) + 1, stare: 'ciorna' }, error: null, status: 200 }
  if (nume === 'fn_ctc_pvla_verifica') return { data: { id: args.p_pvla, versiune: args.p_versiune_citita + 1, stare: 'verificata', amprenta: 'ab'.repeat(16) }, error: null, status: 200 }
  if (nume === 'fn_ctc_pvla_serie_pornire') return { data: { id: 1, ultimul_pe_hartie: args.p_ultimul_numar, sufix_tiparit: 'A' }, error: null, status: 200 }
  if (nume === 'fn_ctc_pvla_sablon_decide') return { data: { id: args.p_sablon, versiune: 1, stare: { confirma_rte: 'aprobat_ctc_rte', aproba: 'aprobat', respinge: 'respins' }[args.p_pas] }, error: null, status: 200 }
  return { data: null, error: { message: 'Failed to fetch' }, status: 0 }
}
const pregateste = (o = {}) => {
  fals.cont = 'cont-A'; fals.rpc = []; fals.nepermise = [4]; fals.ascultatori = []; fals.eroareTabel = {}
  fals.tabele = {
    ctc_carti: [{ id: 7, proiect_id: 3, denumire_obiectiv: 'Cartea test' }, { id: 8, proiect_id: 4, denumire_obiectiv: 'Cartea interzisa' }],
    executie_proiecte: [{ id: 3, cod_intern: 'TEST', nume: 'Proiect test' }, { id: 4, cod_intern: 'ALT', nume: 'Proiect interzis' }],
    ctc_carte_configuratii: o.faraConfig ? [] : [{ id: 1, carte_id: 7, versiune: 1, stare: 'activa', profil_versiune_id: 1, volume: ['conducta'] }],
    ctc_pvla_faze: FAZE, ctc_pvla_lanturi: LANTURI, ctc_carte_unitati: UNITATI, ctc_pvla: o.pvuri || [], ctc_pvla_suduri: o.suduri || [], ctc_pvla_pachete: o.pachete || [],
    ctc_carte_semnatari_externi: o.externi || [], ctc_pvla_sabloane: o.sabloane || [], ctc_pvla_reguli: o.reguli || REGULI, ctc_registru_serii: o.serii || SERII,
    ctc_registru_serii_continuare: o.continuari || [], ctc_pvla_registru_intentii: [],
  }
  fals.rpcRaspuns = baza(o)
}
const alegeCartea = async (m) => { await m.alege(m.d.querySelector('select'), '7') }
const randul = (m, text) => [...m.d.querySelectorAll('tbody tr')].find(tr => tr.textContent.includes(text))

dom('CtcPvlaRegistru (S4b)', () => {
  it(numeDom('fără migrare: „încă neactiv” (20270205a), nicio scriere, niciun buton de acțiune'), async () => {
    pregateste()
    fals.rpcRaspuns = () => ({ data: null, error: { code: 'PGRST202', message: 'Could not find the function' }, status: 404 })
    const m = await monteaza(<CtcPvlaRegistru />)
    await alegeCartea(m)
    expect(m.text()).toContain('migrarea 20270205a')
    expect(m.butoane('PV nou').length).toBe(0)
    expect(fals.rpc.some(([n]) => /ciorna_salveaza|verifica|tipareste|serie_pornire|semnatar_extern|sablon/.test(n))).toBe(false)
  })
  it(numeDom('CTC titular: seria de pornit (regula + seria istorică, fără pornire), „PV nou”, „Verifică” pe ciornă; pornirea trimite forma contractului'), async () => {
    pregateste({ pvuri: [PV_CIORNA] })
    const m = await monteaza(<CtcPvlaRegistru />)
    expect([...m.d.querySelector('select').options].some(o => o.textContent.includes('interzis'))).toBe(false)
    await alegeCartea(m)
    expect(m.text()).toContain('pornește seria de la ultimul număr de pe hârtie')
    expect(m.butoane('Pornește seria de la ultimul număr').length).toBe(1)
    expect(m.butoane('PV nou').length).toBe(1)
    expect(randul(m, 'Lansarea conductei în șanț').textContent).toContain('(fără număr încă)')
    expect(m.butoane('Verifică').length).toBe(1)
    expect(fals.rpc.some(([n, a]) => n === 'fn_ctc_pvla_rolurile_mele' && a.p_carte === 7)).toBe(true)
    await m.apasa(m.butoane('Pornește seria de la ultimul număr')[0])
    await m.scrie(m.camp('Ultimul număr de pe hârtie'), '720')
    await m.scrie(m.camp('Sursa (ex. ultimul PV'), 'ultimul PV din dosarul la SL')
    await m.apasa(m.butoane('Pornește seria').filter(b => b.textContent.trim() === 'Pornește seria')[0])
    const c = fals.rpc.find(([n]) => n === 'fn_ctc_pvla_serie_pornire')
    expect(c[1]).toMatchObject({ p_carte: 7, p_volum: 'conducta', p_serie_istorica: 3, p_ultimul_numar: 720, p_forma_canonica: 'cifre_A', p_motiv: 'ultimul PV din dosarul la SL' })
    expect(typeof c[1].p_cheie).toBe('string')
  })
  it(numeDom('seria deja pornită: fără buton, explicația cu următorul număr; cititorul nu vede acțiuni'), async () => {
    pregateste({ continuari: [{ id: 1, carte_id: 7, volum: 'conducta', serie_id: 9, continua_serie_id: 3, forma_canonica: 'cifre_A', sufix_tiparit: 'A', ultimul_pe_hartie: 720, motiv: 'x', creat_la: '2026-12-01T00:00:00Z' }],
      pvuri: [PV_CIORNA], scriere: false, roluri: { proiect: true, scriere: false, ctc: false, rte: false, mp: false } })
    const m = await monteaza(<CtcPvlaRegistru />)
    await alegeCartea(m)
    expect(m.text()).toContain('următorul: 721A')
    expect(m.butoane('Pornește seria').length).toBe(0)
    expect(m.text()).toContain('doar citire')
    expect(m.butoane('PV nou').length + m.butoane('Verifică').length + m.butoane('Semnatar extern').length + m.butoane('Propune șablon').length + m.butoane('Pachet').length).toBe(0)
  })
  it(numeDom('ciorna nouă: p_date cu EXACT cheile gestionate de formular (subset al contractului), toate segmentele, km în metri, sudurile parsate, CAS NULL la creare'), async () => {
    pregateste()
    const m = await monteaza(<CtcPvlaRegistru />)
    await alegeCartea(m)
    await m.apasa(m.butoane('PV nou')[0])
    await m.alege(m.camp('Faza (pasul din catalog)'), 'fir_curent|LANSARE|conducta')
    await m.scrie(m.camp('Data de început'), '2026-05-14')
    await m.scrie(m.camp('Data de sfârșit'), '2026-05-14')
    await m.scrie(m.camp('Sectoarele (km'), '1+180 – 1+500\n1+600 – 1+992')
    await m.scrie(m.camp('Lungimea L (m)'), '812')
    await m.scrie(m.camp('Dn tub de protecție'), '800')
    await m.scrie(m.camp('Sudurile PV-ului'), '12 T1S9001\n13 T1S9002 1')
    await m.apasa(m.butoane('Creează ciorna')[0])
    const c = fals.rpc.find(([n]) => n === 'fn_ctc_pvla_ciorna_salveaza')
    expect(c[1].p_carte).toBe(7); expect(c[1].p_pvla).toBe(null); expect(c[1].p_versiune_citita).toBe(null)
    expect(Object.keys(c[1].p_date).sort()).toEqual(['cantitati', 'data_inceput', 'data_sfarsit', 'faza_cod', 'lant', 'localizare', 'obiect', 'observatii', 'planse', 'proiect_nr', 'proiectant_participare', 'semnatari_alesi', 'suduri', 'teava', 'unitate_id'])
    expect(c[1].p_date).toMatchObject({ unitate_id: 5, lant: 'fir_curent', faza_cod: 'LANSARE', obiect: 'conducta', data_sfarsit: '2026-05-14',
      localizare: { tip: 'interval', segmente: [{ de_la_m: 1180, pana_la_m: 1500 }, { de_la_m: 1600, pana_la_m: 1992 }] }, cantitati: { L_m: 812 }, teava: { dn_tub: 800 }, proiectant_participare: 'necunoscut',
      suduri: [{ sudura_id: 12, remediere: 0, identificator: 'T1S9001' }, { sudura_id: 13, remediere: 1, identificator: 'T1S9002' }] })
  })
  it(numeDom('editarea unei ciorne cu două segmente și dn_tub le trimite înapoi ÎNTREGI (nimic pierdut)'), async () => {
    const pv2 = { ...PV_CIORNA, localizare: { tip: 'interval', segmente: [{ de_la_m: 100, pana_la_m: 200 }, { de_la_m: 300, pana_la_m: 400 }] }, teava: { dn: 600, dn_tub: 800 } }
    pregateste({ pvuri: [pv2] })
    const m = await monteaza(<CtcPvlaRegistru />)
    await alegeCartea(m)
    await m.apasa([...randul(m, 'Lansarea conductei în șanț').querySelectorAll('button')].find(b => b.textContent.includes('✎')))
    expect(m.camp('Sectoarele (km').value).toBe('0+100 – 0+200\n0+300 – 0+400')
    await m.scrie(m.camp('Observații'), 'nimic altceva schimbat')
    await m.apasa(m.butoane('Salvează ciorna')[0])
    const c = fals.rpc.find(([n]) => n === 'fn_ctc_pvla_ciorna_salveaza')
    expect([c[1].p_pvla, c[1].p_versiune_citita]).toEqual([40, 2])
    expect(c[1].p_date.localizare).toEqual(pv2.localizare); expect(c[1].p_date.teava).toEqual({ dn: 600, dn_tub: 800 }); expect(c[1].p_date.observatii).toBe('nimic altceva schimbat')
  })
  it(numeDom('răspuns 200 fără rândul contractului (data null) la verificare = necunoscut: rămâne „de lămurit”, cheia nu dispare, un singur apel'), async () => {
    pregateste({ pvuri: [PV_CIORNA] })
    const real = fals.rpcRaspuns
    fals.rpcRaspuns = (n, a) => (n === 'fn_ctc_pvla_verifica' ? { data: null, error: null, status: 200 } : real(n, a))
    const m = await monteaza(<CtcPvlaRegistru />)
    await alegeCartea(m)
    await m.apasa(m.butoane('Verifică')[0])
    await m.apasa(m.butoane('Verific (CTC)').pop())
    expect(m.text()).toContain('succesul NU e dovedit')
    await m.apasa(m.butoane('Închide (rămâne de lămurit)')[0])
    expect(m.text()).toContain('Acțiuni de lămurit')
    expect(fals.rpc.filter(([n]) => n === 'fn_ctc_pvla_verifica').length).toBe(1)
    expect(Object.keys(m.j.window.localStorage).some(k => k.startsWith('ctc_pvla_registru_intentie:'))).toBe(true)
  })
  it(numeDom('recitirea cu rolurile neconforme (null) ASCUNDE acțiunile active dinainte (datele vechi rămân vizibile, cu avertisment)'), async () => {
    pregateste({ pvuri: [PV_CIORNA] })
    const real = fals.rpcRaspuns
    const m = await monteaza(<CtcPvlaRegistru />)
    await alegeCartea(m)
    expect(m.butoane('PV nou').length).toBe(1); expect(m.butoane('Verifică').length).toBe(1)
    fals.rpcRaspuns = (n, a) => (n === 'fn_ctc_pvla_rolurile_mele' ? { data: null, error: null, status: 200 } : real(n, a))
    await m.apasa(m.butoane('Recitește')[0])
    expect(m.text()).toContain('Recitirea a eșuat')
    expect(m.text()).toContain('Lansarea conductei în șanț')
    expect(m.butoane('PV nou').length + m.butoane('Verifică').length + m.butoane('Decide').length).toBe(0)
    fals.rpcRaspuns = real
    await m.apasa(m.butoane('Recitește')[0])
    expect(m.butoane('PV nou').length).toBe(1)
  })
  it(numeDom('rolurile într-o formă neconformă (null) = eroare vizibilă, nu „doar citire” și nu acțiuni'), async () => {
    pregateste({ pvuri: [PV_CIORNA] })
    const real = fals.rpcRaspuns
    fals.rpcRaspuns = (n, a) => (n === 'fn_ctc_pvla_rolurile_mele' ? { data: null, error: null, status: 200 } : real(n, a))
    const m = await monteaza(<CtcPvlaRegistru />)
    await alegeCartea(m)
    expect(m.text()).toContain('formă neconformă')
    expect(m.text()).not.toContain('doar citire')
    expect(m.butoane('PV nou').length + m.butoane('Verifică').length).toBe(0)
  })
  it(numeDom('verificarea trimite versiunea CITITĂ a ciornei (CAS); fără CTC titular butonul lipsește'), async () => {
    pregateste({ pvuri: [PV_CIORNA] })
    let m = await monteaza(<CtcPvlaRegistru />)
    await alegeCartea(m)
    await m.apasa(m.butoane('Verifică')[0])
    await m.apasa(m.butoane('Verific (CTC)').pop())
    const c = fals.rpc.find(([n]) => n === 'fn_ctc_pvla_verifica')
    expect([c[1].p_pvla, c[1].p_versiune_citita]).toEqual([40, 2])
    curata.forEach(f => f()); curata = []
    pregateste({ pvuri: [PV_CIORNA], roluri: { proiect: true, scriere: true, ctc: false, rte: false, mp: false } })
    m = await monteaza(<CtcPvlaRegistru />)
    await alegeCartea(m)
    expect(m.butoane('Verifică').length).toBe(0)
    expect(m.butoane('PV nou').length).toBe(1)
  })
  it(numeDom('PV tipărit: numărul din manifest, fără editare; manifestul se deschide; RTE decide pe șablonul propus cu starea CITITĂ'), async () => {
    pregateste({ pvuri: [PV_TIPARIT], sabloane: [{ id: 3, carte_id: 7, cale: 'sabloane/pvla/7/v1.docx', sha256: 'a'.repeat(64), cu_proiectant: false, versiune: 1, stare: 'propus', motiv: 'formularul' }],
      scriere: false, roluri: { proiect: true, scriere: false, ctc: false, rte: true, mp: false } })
    const m = await monteaza(<CtcPvlaRegistru />)
    await alegeCartea(m)
    const r = randul(m, '721A')
    expect(r.textContent).toContain('tipărită')
    expect([...r.querySelectorAll('button')].some(b => b.textContent.includes('✎'))).toBe(false)
    await m.apasa([...r.querySelectorAll('button')].find(b => b.textContent.includes('📄')))
    expect(m.text()).toContain('lansare Dn600, L = 812 m')
    await m.apasa(m.butoane('Închide')[0])
    await m.apasa(m.butoane('Decide')[0])
    await m.apasa(m.butoane('Confirm ca RTE').pop())
    const c = fals.rpc.find(([n]) => n === 'fn_ctc_pvla_sablon_decide')
    expect([c[1].p_sablon, c[1].p_stare_citita, c[1].p_pas, c[1].p_motiv]).toEqual([3, 'propus', 'confirma_rte', null])
  })
  it(numeDom('rezultat necunoscut la verificare → formularul înghețat, „Retrimite identic” cu aceeași cheie și aceeași cerere (L05)'), async () => {
    pregateste({ pvuri: [PV_CIORNA] })
    const real = fals.rpcRaspuns
    fals.rpcRaspuns = (n, a) => (n === 'fn_ctc_pvla_verifica' ? { data: null, error: { message: 'Failed to fetch' }, status: 0 } : real(n, a))
    const m = await monteaza(<CtcPvlaRegistru />)
    await alegeCartea(m)
    await m.apasa(m.butoane('Verifică')[0])
    await m.apasa(m.butoane('Verific (CTC)').pop())
    await m.apasa(m.butoane('Închide (rămâne de lămurit)')[0])
    expect(m.text()).toContain('Acțiuni de lămurit')
    const prima = fals.rpc.filter(([n]) => n === 'fn_ctc_pvla_verifica')
    expect(prima.length).toBe(1)
    fals.rpcRaspuns = real
    await m.apasa(m.butoane('Retrimite identic')[0])
    const toate = fals.rpc.filter(([n]) => n === 'fn_ctc_pvla_verifica')
    expect(toate.length).toBe(2)
    expect(toate[1][1]).toEqual(prima[0][1])
  })
  it(numeDom('cartea fără configurație: explicația, fără acțiuni'), async () => {
    pregateste({ faraConfig: true })
    const m = await monteaza(<CtcPvlaRegistru />)
    await alegeCartea(m)
    expect(m.text()).toContain('nu are încă o configurație activă')
    expect(m.butoane('PV nou').length).toBe(0)
  })
})
