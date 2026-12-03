// Teste de componentă (CTC S4a): fila „📑 Catalog PVLA” montată cu react-dom în jsdom, cu un client Supabase FALS (fără rețea).
// Scenariile (așteptările din docs/ctc/S4_PVLA.md §2.2 / §2.3 / §4): fără migrare = „încă neactiv”, fără scrieri; rolurile vin de la server (CTC propune,
// RTE confirmă, MP aprobă — butoanele după fn_ctc_pvla_rolurile_mele); regulile: implicitele profilului propuse, salvarea trimite forma contractului cu CAS;
// textul propus pleacă din modelul catalogului; decizia trimite starea CITITĂ; coloanele PCCVI: necunoscut ≠ niciunul; cititorul nu vede acțiuni.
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
import CtcCatalogPvla from './CtcCatalogPvla.jsx'

let JSDOM = null
const surse = [import.meta.url, process.env.REDARI_JSDOM_DIR && path.join(process.env.REDARI_JSDOM_DIR, 'package.json')].filter(Boolean)
for (const s of surse) { try { JSDOM = createRequire(s)('jsdom').JSDOM; break } catch { /* următoarea sursă */ } }
const MOTIV_SARIT = 'SĂRIT: lipsește jsdom (nu e dependență a proiectului; rulează cu REDARI_JSDOM_DIR=<dir cu jsdom instalat>)'
if (!JSDOM) console.warn(`[CtcCatalogPvla.test] ${MOTIV_SARIT}`)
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
    await act(async () => {
      Object.getOwnPropertyDescriptor(j.window.HTMLInputElement.prototype, 'value').set.call(el, v)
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
  lanturi: ['fir_curent', 'subtr_lest', 'subtr_tub', 'traversare_utilitate', 'alte'], formulare: ['pv', 'pvla', 'pv_bm', 'pvla_bm'], obiecte: ['conducta', 'tub_protectie'],
  bm: ['rugozitate', 'aderenta', 'izolatie_tub', 'anozi', 'contact_tub'], cantitati: { L_m: { tip: 'numar', unitate: 'm' }, grosime_pat_cm: { tip: 'numar', unitate: 'cm' } },
  campuri_comune: ['tronson', 'subtraversare', 'dn', 'de_mm', 'grosimi_mm', 'marca', 'dn_tub'], text_stari: ['propus', 'aprobat_ctc_rte', 'aprobat', 'respins', 'inlocuit'],
  text_tranzitii: ['propus>aprobat_ctc_rte', 'propus>respins', 'aprobat_ctc_rte>aprobat', 'aprobat_ctc_rte>respins', 'aprobat>inlocuit'], text_pasi: ['confirma_rte', 'aproba', 'respinge'],
  text_max: { titlu: 500, concluzie: 2000, se_poate_trece_la: 300, motiv: 500 },
  reguli: { montaj_echivalat_lansare: ['permis_pana_la', 'interzis', 'necunoscut'], pat_cerut: ['F_si_L', 'doar_L', 'nu', 'necunoscut'], restante_ciorne: ['erp', 'ctc', 'necunoscut'],
    anunt_10_zile: ['verificat', 'neverificat', 'necunoscut'], serie_pvla: ['continua_serie_istorica', 'serie_noua', 'necunoscut'] },
  reguli_chei: ['montaj_echivalat_lansare', 'montaj_echivalat_pana_la', 'pat_cerut', 'restante_ciorne', 'toleranta_lungime_pct', 'anunt_10_zile', 'serie_pvla'],
  pccvi_formulare: ['pv', 'pvla', 'bm', 'bv', 'cc', 'fp', 'ft', 'pm'], pccvi_semnatari: ['B', 'E', 'P', 'PS', 'I'], pccvi_da_nu: ['da', 'nu', 'nu_se_aplica', 'necunoscut'],
  pccvi_isc: ['da', 'partial', 'nu', 'necunoscut'], pccvi_granularitati: ['lot', 'sector', 'traversare', 'necunoscut'],
  operatii: ['text_propune', 'text_decide', 'reguli_noua', 'pccvi_leaga', 'pccvi_retrage', 'pccvi_preia_model', 'pccvi_coloane'],
}
const IMPL = { profil_versiune_id: 1, montaj_echivalat_lansare: 'permis_pana_la', montaj_echivalat_pana_la: '2026-01-31', pat_cerut: 'F_si_L', restante_ciorne: 'erp', toleranta_lungime_pct: null,
  anunt_10_zile: 'verificat', serie_pvla: 'continua_serie_istorica', sursa: 'Deciziile owner-ului' }
const PASI = [
  { id: 1, profil_versiune_id: 1, lant: 'fir_curent', ordine: 60, faza_cod: 'PAT', obiect: 'conducta', obligativitate: 'conditionat', conditie: 'pat_pe_fir', roluri_sondaj: [], pccvi_ref: [],
    titlu_model: 'execuție pat – TRONSON {tronson}', concluzie_model: 'Patul de {grosime_pat_cm} cm.', se_poate_model: 'lansarea conductei' },
  { id: 2, profil_versiune_id: 1, lant: 'fir_curent', ordine: 70, faza_cod: 'LANSARE', obiect: 'conducta', obligativitate: 'cerut', conditie: null, roluri_sondaj: [], pccvi_ref: ['4.15'],
    titlu_model: 'lansare L = {L_m} m', concluzie_model: 'Lansarea s-a realizat.', se_poate_model: 'astuparea șanțului' },
]
const FAZE = [{ id: 1, profil_versiune_id: 1, cod: 'PAT', denumire: 'Pat din pământ mărunțit', formular_cerut: 'pvla', cantitati: ['grosime_pat_cm'], bm_cerute: [] },
  { id: 2, profil_versiune_id: 1, cod: 'LANSARE', denumire: 'Lansarea conductei în șanț', formular_cerut: 'pvla', cantitati: ['L_m'], bm_cerute: [] }]
const TEXT_PROPUS = { id: 30, carte_id: 7, lant: 'fir_curent', faza_cod: 'LANSARE', obiect: 'conducta', versiune: 1, titlu: 'lansare L = {L_m} m', concluzie: 'Lansarea s-a realizat.',
  se_poate_trece_la: 'astuparea șanțului', stare: 'propus', motiv: 'propunere', propus_la: '2026-12-03T08:00:00Z' }
const baza = ({ scriere = true, roluri = { proiect: true, scriere: true, ctc: true, rte: false, mp: false } } = {}) => (nume, args) => {
  if (nume === 'fn_ctc_pvla_optiuni') return { data: OPT, error: null, status: 200 }
  if (nume === 'fn_ctc_drept') return { data: args.p_scriere ? scriere : true, error: null, status: 200 }
  if (nume === 'fn_ctc_pvla_rolurile_mele') return { data: roluri, error: null, status: 200 }
  if (nume === 'fn_ctc_pvla_reguli_noua') return { data: { id: 50, versiune: 1 }, error: null, status: 200 }
  if (nume === 'fn_ctc_pvla_text_propune') return { data: { id: 31, versiune: 1, stare: 'propus' }, error: null, status: 200 }
  if (nume === 'fn_ctc_pvla_text_decide') return { data: { id: args.p_text, stare: 'aprobat_ctc_rte' }, error: null, status: 200 }
  if (nume === 'fn_ctc_pccvi_coloane_salveaza') return { data: { rand_id: args.p_rand, versiune: 1 }, error: null, status: 200 }
  return { data: null, error: { message: 'Failed to fetch' }, status: 0 }
}
const pregateste = (o = {}) => {
  fals.cont = 'cont-A'; fals.rpc = []; fals.nepermise = [4]; fals.ascultatori = []; fals.eroareTabel = {}
  fals.tabele = {
    ctc_carti: [{ id: 7, proiect_id: 3, denumire_obiectiv: 'Cartea test' }, { id: 8, proiect_id: 4, denumire_obiectiv: 'Cartea interzisa' }],
    executie_proiecte: [{ id: 3, cod_intern: 'TEST', nume: 'Proiect test' }, { id: 4, cod_intern: 'ALT', nume: 'Proiect interzis' }],
    ctc_carte_configuratii: o.faraConfig ? [] : [{ id: 1, carte_id: 7, versiune: 1, stare: 'activa', profil_versiune_id: 1 }],
    ctc_pvla_faze: FAZE, ctc_pvla_lanturi: PASI, ctc_pvla_reguli_implicite: [IMPL], ctc_pvla_texte: o.texte || [], ctc_pvla_reguli: o.reguli || [], ctc_pvla_pccvi: [],
    ctc_pccvi_randuri: [{ id: 5, carte_id: 7, identificator: '4.15', tip_cerinta: 'lucrare_ascunsa', descriere: 'Lansarea conductei', faza_determinanta: false, stare: 'extras', sursa: 'pt' }],
    ctc_pccvi_coloane: o.coloane || [], ctc_pvla_intentii: [],
  }
  fals.rpcRaspuns = baza(o)
}
const alegeCartea = async (m) => { await m.alege(m.d.querySelector('select'), '7') }
const randul = (m, text) => [...m.d.querySelectorAll('tbody tr')].find(tr => tr.textContent.includes(text))

dom('CtcCatalogPvla (S4a)', () => {
  it(numeDom('fără migrare: „încă neactiv”, nicio scriere, niciun buton de acțiune'), async () => {
    pregateste()
    fals.rpcRaspuns = () => ({ data: null, error: { code: 'PGRST202', message: 'Could not find the function' }, status: 404 })
    const m = await monteaza(<CtcCatalogPvla />)
    await alegeCartea(m)
    expect(m.text()).toContain('migrarea 20270131a')
    expect(m.butoane('Salvează regulile').length).toBe(0)
    expect(fals.rpc.some(([n]) => /reguli_noua|text_propune|text_decide|preia_model|coloane_salveaza|pccvi_leaga/.test(n))).toBe(false)
  })
  it(numeDom('CTC titular: catalogul pe lanțuri, regulile necunoscute cu implicitele profilului, „Propune” pe fiecare pas fără text în lucru'), async () => {
    pregateste()
    const m = await monteaza(<CtcCatalogPvla />)
    const opt = [...m.d.querySelector('select').options].map(o => o.textContent)
    expect(opt.some(t => t.includes('interzis'))).toBe(false)
    await alegeCartea(m)
    expect(m.text()).toContain('Fir curent')
    expect(m.text()).toContain('nesalvate: toate necunoscute')
    expect(m.text()).toContain('pe fir și la subtraversările cu lest')
    expect(randul(m, 'Pat din pământ mărunțit').textContent).toContain('condiționat')
    expect(m.butoane('Propune').length).toBe(2)
    expect(m.butoane('Decide').length).toBe(0)
    expect(fals.rpc.some(([n, a]) => n === 'fn_ctc_pvla_rolurile_mele' && a.p_carte === 7)).toBe(true)
  })
  it(numeDom('regulile: implicitele propuse → salvarea trimite forma contractului, cu CAS (nicio versiune activă = NULL) și o cheie'), async () => {
    pregateste()
    const m = await monteaza(<CtcCatalogPvla />)
    await alegeCartea(m)
    await m.apasa(m.butoane('Salvează regulile')[0])
    await m.apasa(m.butoane('Salvează').filter(b => b.textContent.trim() === 'Salvează')[0])
    const c = fals.rpc.find(([n]) => n === 'fn_ctc_pvla_reguli_noua')
    expect(c[1].p_carte).toBe(7)
    expect(c[1].p_versiune_citita).toBe(null)
    expect(c[1].p_setari).toEqual({ montaj_echivalat_lansare: 'permis_pana_la', montaj_echivalat_pana_la: '2026-01-31', pat_cerut: 'F_si_L', restante_ciorne: 'erp',
      toleranta_lungime_pct: 'necunoscut', anunt_10_zile: 'verificat', serie_pvla: 'continua_serie_istorica' })
    expect(typeof c[1].p_cheie).toBe('string')
  })
  it(numeDom('textul propus pleacă din modelul catalogului, pe pasul ales'), async () => {
    pregateste()
    const m = await monteaza(<CtcCatalogPvla />)
    await alegeCartea(m)
    const btnRand = [...randul(m, 'Lansarea conductei în șanț').querySelectorAll('button')].find(b => b.textContent.includes('Propune'))
    await m.apasa(btnRand)
    await m.apasa(m.butoane('Propune').filter(b => b.textContent.trim() === 'Propune').pop())
    const c = fals.rpc.find(([n]) => n === 'fn_ctc_pvla_text_propune')
    expect([c[1].p_carte, c[1].p_lant, c[1].p_faza, c[1].p_obiect, c[1].p_titlu, c[1].p_se_poate]).toEqual([7, 'fir_curent', 'LANSARE', 'conducta', 'lansare L = {L_m} m', 'astuparea șanțului'])
  })
  it(numeDom('RTE: „Decide” pe textul propus; trimite starea CITITĂ; CTC-ul fără rol RTE nu vede „Decide” pe același text'), async () => {
    pregateste({ texte: [TEXT_PROPUS], roluri: { proiect: true, scriere: false, ctc: false, rte: true, mp: false }, scriere: false })
    let m = await monteaza(<CtcCatalogPvla />)
    await alegeCartea(m)
    expect(m.butoane('Propune').length).toBe(0)
    await m.apasa(m.butoane('Decide')[0])
    await m.apasa(m.butoane('Confirm ca RTE').pop())
    const c = fals.rpc.find(([n]) => n === 'fn_ctc_pvla_text_decide')
    expect([c[1].p_text, c[1].p_stare_citita, c[1].p_pas, c[1].p_motiv]).toEqual([30, 'propus', 'confirma_rte', null])
    curata.forEach(f => f()); curata = []
    pregateste({ texte: [{ ...TEXT_PROPUS, stare: 'aprobat_ctc_rte' }] })
    m = await monteaza(<CtcCatalogPvla />)
    await alegeCartea(m)
    expect(m.butoane('Decide').length).toBe(0)
  })
  it(numeDom('coloanele PCCVI: „necunoscut” rămâne null, nu listă goală; CAS fără coloane = NULL'), async () => {
    pregateste()
    const m = await monteaza(<CtcCatalogPvla />)
    await alegeCartea(m)
    expect(randul(m, 'coloane necompletate').textContent).toContain('4.15')
    await m.apasa(m.butoane('Coloane')[0])
    await m.alege(m.camp('Granularitatea'), 'sector')
    await m.apasa(m.butoane('Salvează').filter(b => b.textContent.trim() === 'Salvează').pop())
    const c = fals.rpc.find(([n]) => n === 'fn_ctc_pccvi_coloane_salveaza')
    expect(c[1]).toMatchObject({ p_rand: 5, p_versiune_citita: null, p_coloane: { formular: null, semnatari: null, bm_cerute: null, granularitate: 'sector', sondaj_proiectant: 'necunoscut', isc_participa: 'necunoscut' } })
  })
  it(numeDom('coloanele: o recitire cât formularul e deschis NU schimbă versiunea trimisă (CAS pe coloanele de la deschidere; review r1 P1)'), async () => {
    const v1 = { rand_id: 5, carte_id: 7, formular: ['pvla'], semnatari: ['B', 'E'], sondaj_proiectant: 'nu', isc_participa: 'nu', granularitate: 'lot', bm_cerute: [], versiune: 1 }
    pregateste({ coloane: [v1] })
    const m = await monteaza(<CtcCatalogPvla />)
    await alegeCartea(m)
    await m.apasa(m.butoane('Coloane')[0])
    // un coleg salvează v2 între timp; recitirea (cu formularul deschis) o aduce
    fals.tabele.ctc_pccvi_coloane = [{ ...v1, granularitate: 'sector', versiune: 2 }]
    const citiri = fals.rpc.filter(([n]) => n === 'fn_ctc_pvla_optiuni').length
    await m.apasa(m.butoane('Recitește')[0])
    expect(fals.rpc.filter(([n]) => n === 'fn_ctc_pvla_optiuni').length).toBe(citiri + 1)
    expect(m.butoane('Salvează').filter(b => b.textContent.trim() === 'Salvează').length).toBe(1)
    await m.alege(m.camp('Proiectantul prin sondaj'), 'da')
    await m.apasa(m.butoane('Salvează').filter(b => b.textContent.trim() === 'Salvează').pop())
    const c = fals.rpc.find(([n]) => n === 'fn_ctc_pccvi_coloane_salveaza')
    expect(c[1].p_versiune_citita).toBe(1)
    expect(c[1].p_coloane).toMatchObject({ granularitate: 'lot', sondaj_proiectant: 'da', semnatari: ['B', 'E'] })
  })
  it(numeDom('RTE fără scriere CTC: decizia cu rezultat necunoscut, formularul închis → „Retrimite identic” din listă, aceeași cheie și aceeași cerere (review r1 P2)'), async () => {
    pregateste({ texte: [TEXT_PROPUS], roluri: { proiect: true, scriere: false, ctc: false, rte: true, mp: false }, scriere: false })
    const real = fals.rpcRaspuns
    fals.rpcRaspuns = (n, a) => (n === 'fn_ctc_pvla_text_decide' ? { data: null, error: { message: 'Failed to fetch' }, status: 0 } : real(n, a))
    const m = await monteaza(<CtcCatalogPvla />)
    await alegeCartea(m)
    await m.apasa(m.butoane('Decide')[0])
    await m.apasa(m.butoane('Confirm ca RTE').pop())
    await m.apasa(m.butoane('Închide (rămâne de lămurit)')[0])
    expect(m.text()).toContain('Acțiuni de lămurit')
    const prima = fals.rpc.filter(([n]) => n === 'fn_ctc_pvla_text_decide')
    expect(prima.length).toBe(1)
    fals.rpcRaspuns = real
    const re = m.butoane('Retrimite identic')
    expect(re.length).toBe(1)
    await m.apasa(re[0])
    const toate = fals.rpc.filter(([n]) => n === 'fn_ctc_pvla_text_decide')
    expect(toate.length).toBe(2)
    expect(toate[1][1]).toEqual(prima[0][1])
  })
  it(numeDom('cititorul (fără scriere CTC): nicio acțiune de scriere; cartea fără configurație: explicația, fără acțiuni'), async () => {
    pregateste({ scriere: false, roluri: { proiect: true, scriere: false, ctc: false, rte: false, mp: false } })
    let m = await monteaza(<CtcCatalogPvla />)
    await alegeCartea(m)
    expect(m.text()).toContain('doar citire')
    expect(m.butoane('Salvează regulile').length + m.butoane('Propune').length + m.butoane('Coloane').length + m.butoane('Preia modelul').length).toBe(0)
    curata.forEach(f => f()); curata = []
    pregateste({ faraConfig: true })
    m = await monteaza(<CtcCatalogPvla />)
    await alegeCartea(m)
    expect(m.text()).toContain('nu are încă o configurație activă')
    expect(m.butoane('Salvează regulile').length).toBe(0)
  })
})
