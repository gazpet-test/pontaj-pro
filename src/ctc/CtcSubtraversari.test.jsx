// Teste de componentă (CTC S6): fila „🛣️ Subtraversări” montată cu react-dom în jsdom, cu un client Supabase FALS (fără rețea).
// Scenariile (așteptările din docs/ctc/S6_SUBTRAVERSARI.md §2.4 / §2.5 / §3): fără migrare = „încă neactiv”, fără scrieri; editorul vede acțiunile, cititorul nu;
// cartea fără configurație = fără „+ Subtraversare”; sudurile Izometriei: TD numărate exact, TA „—”, eroarea de citire = „?” (nu „0”); crearea trimite forma
// canonică; modificarea trimite subtraversarea CITITĂ + versiunea (CAS) + motivul; cartea unui proiect nepermis nu apare.
// jsdom nu e dependență a proiectului: se caută în node_modules sau în REDARI_JSDOM_DIR. Fără el, suita e SĂRITĂ VIZIBIL.
import React from 'react'
import { afterEach, describe, it, expect, vi } from 'vitest'
import { createRequire } from 'node:module'
import path from 'node:path'

const fals = vi.hoisted(() => ({ cont: 'cont-A', rpc: [], tabele: {}, rpcRaspuns: null, nepermise: [], ascultatori: [], eroareTabel: {} }))
vi.mock('../lib/supabase.js', () => {
  const constructor = (tabel) => {
    const f = []
    let lim = null
    const q = {
      select: () => q, order: () => q,
      eq: (c, v) => { f.push(r => r[c] === v); return q },
      gt: (c, v) => { f.push(r => r[c] > v); return q },
      in: (c, v) => { f.push(r => v.includes(r[c])); return q },
      like: (c, v) => { const s = v.replace(/%/g, ''); f.push(r => typeof r[c] === 'string' && r[c].includes(s)); return q },
      limit: (n) => { lim = n; return q },
      then: (a, b) => {
        if (fals.eroareTabel[tabel]) return Promise.resolve({ data: null, error: fals.eroareTabel[tabel] }).then(a, b)
        let d = (fals.tabele[tabel] || []).filter(r => f.every(p => p(r)))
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
import CtcSubtraversari from './CtcSubtraversari.jsx'

let JSDOM = null
const surse = [import.meta.url, process.env.REDARI_JSDOM_DIR && path.join(process.env.REDARI_JSDOM_DIR, 'package.json')].filter(Boolean)
for (const s of surse) { try { JSDOM = createRequire(s)('jsdom').JSDOM; break } catch { /* următoarea sursă */ } }
const MOTIV_SARIT = 'SĂRIT: lipsește jsdom (nu e dependență a proiectului; rulează cu REDARI_JSDOM_DIR=<dir cu jsdom instalat>)'
if (!JSDOM) console.warn(`[CtcSubtraversari.test] ${MOTIV_SARIT}`)
const dom = JSDOM ? describe : describe.skip
const numeDom = t => (JSDOM ? t : `${t} — ${MOTIV_SARIT}`)

let curata = []
afterEach(() => { [...curata].reverse().forEach(f => f()); curata = [] })

async function monteaza(element) {
  const j = new JSDOM('<!doctype html><div id="r"></div>', { pretendToBeVisual: true, url: 'https://erp.local/' })
  const vechi = { window: globalThis.window, document: globalThis.document, localStorage: globalThis.localStorage, navigator: globalThis.navigator }
  Object.assign(globalThis, { window: j.window, document: j.window.document, localStorage: j.window.localStorage })
  // Web Locks fals (o coadă pe nume), ca în browser
  const coada = new Map()
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { userAgent: j.window.navigator.userAgent, locks: { request: (nume, _o, fn) => { const p = (coada.get(nume) || Promise.resolve()).then(() => fn()); coada.set(nume, p.catch(() => {})); return p } } } })
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  const { createRoot } = await import('react-dom/client')
  const act = React.act || (await import('react-dom/test-utils')).act
  const root = createRoot(j.window.document.getElementById('r'))
  const d = j.window.document
  const asteapta = async () => { await act(async () => { for (let i = 0; i < 120; i++) await Promise.resolve() }) }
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
  // câmpul din formular după eticheta lui (Camp: div-ul etichetei, doar text, urmat de control în același părinte)
  const camp = (eticheta) => {
    const l = [...d.querySelectorAll('div')].find(x => x.childNodes.length === 1 && x.childNodes[0].nodeType === 3 && x.textContent.trim().startsWith(eticheta))
    return l?.parentElement?.querySelector('input, select, textarea') || null
  }
  return { j, d, butoane, apasa, alege, scrie, camp, asteapta, text: () => d.body.textContent }
}

// = fn_ctc_subtraversari_optiuni() din 20270130a (S6+, scris de mână din contract §8)
const OPT = { categorii: ['TA', 'TD', 'THC', 'TCF'], cod_re: '^(TA|TD|THC|TCF)([1-9][0-9]{0,2})?$', tipuri: ['lest', 'tub_protectie', 'fir_curent', 'necunoscut'],
  categorii_denumiri: { TA: 'Traversare apă', TD: 'Traversare drum', THC: 'Traversare canal hidrografic', TCF: 'Traversare cale ferată' },
  tipuri_cu_tub: ['tub_protectie'], metode: ['sapatura_deschisa', 'foraj_orizontal', 'necunoscut'], executie: ['planificat', 'executat'], lungime_max_m: 100000,
  planse_feluri: ['detaliu_executie', 'plan_situatie', 'altul', 'necunoscut'], planse_max: 20, plansa_max_caractere: 60,
  izometrie_cheie: { TD: '@TD' }, operatii: ['salveaza', 'anuleaza'] }
// = listele 20270129a (BD-ul fără S6+)
const OPT_VECHI = { categorii: ['TA', 'TD', 'THC', 'CF'], cod_re: '^(TA|TD|THC|CF)([1-9][0-9]{0,2})?$', tipuri: OPT.tipuri, tipuri_cu_tub: OPT.tipuri_cu_tub, metode: OPT.metode,
  executie: OPT.executie, lungime_max_m: 100000, izometrie_cheie: { TD: '@TD' }, operatii: ['salveaza', 'anuleaza'] }
const S_TA4 = { id: 41, carte_id: 7, proiect_id: 3, categorie: 'TA', cod: 'TA4', denumire: 'Pârâu sintetic', unitate_id: null, tronson_id: 30, km_start_m: 14355, km_end_m: 14387,
  lungime_teava_m: '32.50', tip: 'lest', lungime_tub_m: null, metoda: 'sapatura_deschisa', planse: [{ fel: 'detaliu_executie', numar: 'PL-1' }], executie: 'executat', data_executie: '2026-05-20', observatii: null,
  versiune: 2, stare: 'activa', creat_la: '2026-12-01T10:00:00Z' }
const S_TD14 = { ...S_TA4, id: 42, categorie: 'TD', cod: 'TD14', denumire: 'Drum sintetic', km_start_m: 42055, km_end_m: 42130, lungime_teava_m: '75.00', tip: 'tub_protectie',
  lungime_tub_m: null, versiune: 1, executie: 'planificat', data_executie: null, planse: [] }
const S_THC = { ...S_TA4, id: 43, categorie: 'THC', cod: 'THC', denumire: 'Canal sintetic', km_start_m: 28400, km_end_m: 28400, tip: 'necunoscut', versiune: 1, planse: [] }
const nrPlansa = (m, i) => m.d.querySelector(`input[aria-label="Numărul planșei ${i}"]`)
const felPlansa = (m, i) => m.d.querySelector(`select[aria-label="Felul planșei ${i}"]`)
const baza = ({ scriere = true, izo = true } = {}) => (nume, args) => {
  if (nume === 'fn_ctc_subtraversari_optiuni') return { data: OPT, error: null, status: 200 }
  // dreptul de citire al Izometriei pe proiect (RPC-ul existent; RLS-ul ei FILTREAZĂ rândurile, nu dă eroare)
  if (nume === 'fn_izo_citire') return { data: izo, error: null, status: 200 }
  if (nume === 'fn_ctc_drept') return { data: args.p_scriere ? scriere : true, error: null, status: 200 }
  if (nume === 'fn_ctc_subtraversare_salveaza') return { data: { id: 99, cod: args.p_cod, versiune: args.p_versiune ? args.p_versiune + 1 : 1 }, error: null, status: 200 }
  return { data: null, error: { message: 'Failed to fetch' }, status: 0 }
}
const pregateste = (o = {}) => {
  fals.cont = 'cont-A'; fals.rpc = []; fals.nepermise = []; fals.ascultatori = []; fals.eroareTabel = {}
  fals.tabele = {
    ctc_carti: [{ id: 7, proiect_id: 3, denumire_obiectiv: 'Cartea test' }, { id: 8, proiect_id: 4, denumire_obiectiv: 'Cartea interzisa' }],
    executie_proiecte: [{ id: 3, cod_intern: 'TEST', nume: 'Proiect test' }, { id: 4, cod_intern: 'ALT', nume: 'Proiect interzis' }],
    executie_tronsoane: [{ id: 30, cod: 'T10', proiect_id: 3 }],
    ctc_subtraversari: [S_TA4, S_TD14, S_THC], ctc_carte_unitati: [], ctc_subtraversari_intentii: [], ctc_subtraversari_istoric: [],
    ctc_carte_configuratii: o.faraConfig ? [] : [{ id: 1, carte_id: 7, versiune: 1, stare: 'activa' }],
    izo_suduri: [{ id: 1, proiect_id: 3, tronson_id: 30, nr: 1, sufix: '#SW@TD14', stare: 'aprobata' }, { id: 2, proiect_id: 3, tronson_id: 30, nr: 2, sufix: '#SW@TD14A', stare: 'aprobata' },
      { id: 3, proiect_id: 3, tronson_id: 30, nr: 3, sufix: '#SW@TD140', stare: 'aprobata' }, { id: 4, proiect_id: 3, tronson_id: 30, nr: 4, sufix: '@TD14', stare: 'anulata' }],
  }
  fals.nepermise = [4]
  fals.rpcRaspuns = baza(o)
}
const alegeCartea = async (m) => { await m.alege(m.d.querySelector('select'), '7') }
const randul = (m, cod) => [...m.d.querySelectorAll('tbody tr')].find(tr => tr.querySelector('td')?.textContent.startsWith(cod))

dom('CtcSubtraversari (S6)', () => {
  it(numeDom('fără migrare: „încă neactiv”, nicio scriere, niciun buton de acțiune'), async () => {
    pregateste()
    fals.rpcRaspuns = () => ({ data: null, error: { code: 'PGRST202', message: 'Could not find the function' }, status: 404 })
    const m = await monteaza(<CtcSubtraversari />)
    await alegeCartea(m)
    expect(m.text()).toContain('migrarea 20270130a')
    expect(m.butoane('+ Subtraversare').length).toBe(0)
    expect(fals.rpc.every(([n]) => ['fn_ctc_subtraversari_optiuni', 'fn_ctc_drept', 'fn_executie_proiect_permis'].includes(n))).toBe(true)
    expect(fals.rpc.some(([n]) => /salveaza|anuleaza/.test(n))).toBe(false)
  })
  it(numeDom('BD cu 20270129a dar fără 20270130a (listele vechi, CF, planșa unică): tot „încă neactiv”, nicio scriere, nicio formă ghicită'), async () => {
    pregateste()
    const b = baza()
    fals.rpcRaspuns = (n, a) => (n === 'fn_ctc_subtraversari_optiuni' ? { data: OPT_VECHI, error: null, status: 200 } : b(n, a))
    const m = await monteaza(<CtcSubtraversari />)
    await alegeCartea(m)
    expect(m.text()).toContain('migrarea 20270130a')
    expect(m.butoane('+ Subtraversare').length).toBe(0)
    expect(fals.rpc.some(([n]) => /salveaza|anuleaza/.test(n))).toBe(false)
  })
  it(numeDom('denumirile categoriilor din BD (THC = Traversare canal hidrografic) și planșele cu felul lor în listă'), async () => {
    pregateste()
    const m = await monteaza(<CtcSubtraversari />)
    await alegeCartea(m)
    expect(randul(m, 'THC').textContent).toContain('Traversare canal hidrografic')
    expect(randul(m, 'TA4').textContent).toContain('Traversare apă')
    expect(randul(m, 'TA4').textContent).toContain('PL-1 · detaliu de execuție')
    expect(randul(m, 'TD14').textContent).toContain('necunoscute')
  })
  it(numeDom('cartea unui proiect nepermis nu apare; editorul vede lista și acțiunile; cititorul doar citește'), async () => {
    pregateste()
    let m = await monteaza(<CtcSubtraversari />)
    const opt = [...m.d.querySelector('select').options].map(o => o.textContent)
    expect(opt.some(t => t.includes('Cartea test'))).toBe(true)
    expect(opt.some(t => t.includes('interzis'))).toBe(false)
    await alegeCartea(m)
    expect(m.text()).toContain('Pârâu sintetic')
    expect(m.text()).toContain('14+355 – 14+387')
    expect(randul(m, 'TA4').textContent).toContain('nu se aplică')
    expect(randul(m, 'TD14').textContent).toContain('necunoscută')
    expect(m.butoane('+ Subtraversare').length).toBe(1)
    expect(m.butoane('Modifică').length).toBe(3)
    curata.forEach(f => f()); curata = []
    pregateste({ scriere: false })
    m = await monteaza(<CtcSubtraversari />)
    await alegeCartea(m)
    expect(m.text()).toContain('doar citire')
    expect(m.butoane('+ Subtraversare').length).toBe(0)
    expect(m.butoane('Modifică').length).toBe(0)
  })
  it(numeDom('cartea fără configurație activă: fără „+ Subtraversare”, cu explicația'), async () => {
    pregateste({ faraConfig: true })
    const m = await monteaza(<CtcSubtraversari />)
    await alegeCartea(m)
    expect(m.text()).toContain('nu are încă o configurație activă')
    expect(m.butoane('+ Subtraversare').length).toBe(0)
  })
  it(numeDom('sudurile Izometriei: TD14 numără exact (TD140 nu), anulatele separat; TA „—”; eroarea de citire = „?”, nu „0”'), async () => {
    pregateste()
    let m = await monteaza(<CtcSubtraversari />)
    await alegeCartea(m)
    const celule = (cod) => [...randul(m, cod).querySelectorAll('td')].map(x => x.textContent)
    expect(celule('TD14')[11]).toBe('2 (+1 anul.)')
    expect(celule('TA4')[11]).toBe('—')
    curata.forEach(f => f()); curata = []
    pregateste()
    fals.eroareTabel.izo_suduri = { code: '42501', message: 'permission denied' }
    m = await monteaza(<CtcSubtraversari />)
    await alegeCartea(m)
    expect(celule('TD14')[11]).toBe('?')
    expect(m.text()).toContain('fără drept de citire în Izometrie')
    // review ecran r1 P1: fără drept, RLS-ul dă un SELECT GOL fără eroare → ecranul NU scrie „0”: dreptul se întreabă explicit (fn_izo_citire = false)
    curata.forEach(f => f()); curata = []
    pregateste({ izo: false })
    fals.tabele.izo_suduri = []
    m = await monteaza(<CtcSubtraversari />)
    await alegeCartea(m)
    expect(celule('TD14')[11]).toBe('?')
    expect(m.text()).toContain('fără drept de citire în Izometrie pe acest proiect')
    expect(fals.rpc.some(([n, a]) => n === 'fn_izo_citire' && a.p_proiect === 3)).toBe(true)
    // cu drept și fără suduri = „0” (zero real)
    curata.forEach(f => f()); curata = []
    pregateste()
    fals.tabele.izo_suduri = []
    m = await monteaza(<CtcSubtraversari />)
    await alegeCartea(m)
    expect(celule('TD14')[11]).toBe('0')
  })
  it(numeDom('sudurile Izometriei se citesc pe pagini (keyset) până la pagina goală: 1001 suduri TD14 numărate toate'), async () => {
    pregateste()
    fals.tabele.izo_suduri = Array.from({ length: 1001 }, (_, i) => ({ id: i + 1, proiect_id: 3, tronson_id: 30, nr: i + 1, sufix: '#SW@TD14', stare: 'aprobata' }))
    const m = await monteaza(<CtcSubtraversari />)
    await alegeCartea(m)
    expect([...randul(m, 'TD14').querySelectorAll('td')][11].textContent).toBe('1001')
  })
  it(numeDom('crearea trimite forma canonică, o cheie, cu argumentele contractului'), async () => {
    pregateste()
    const m = await monteaza(<CtcSubtraversari />)
    await alegeCartea(m)
    await m.apasa(m.butoane('+ Subtraversare')[0])
    await m.scrie(m.camp('Codul'), ' td 15 ')
    await m.scrie(m.camp('Denumirea'), 'Drum comunal sintetic')
    await m.scrie(m.camp('Km de la'), '43+000')
    await m.scrie(m.camp('Km până la'), '43+012')
    // două planșe: detaliul de execuție + planul de situație (răspunsul inginerului CTC)
    await m.apasa(m.butoane('+ Planșă')[0])
    await m.scrie(nrPlansa(m, 1), ' DE-15 ')
    await m.alege(felPlansa(m, 1), 'detaliu_executie')
    await m.apasa(m.butoane('+ Planșă')[0])
    await m.scrie(nrPlansa(m, 2), 'PS-15')
    await m.alege(felPlansa(m, 2), 'plan_situatie')
    await m.apasa(m.butoane('Salvează')[0])
    const apel = fals.rpc.find(([n]) => n === 'fn_ctc_subtraversare_salveaza')
    expect(apel).toBeTruthy()
    const a = apel[1]
    expect(typeof a.p_cheie).toBe('string')
    expect('p_plansa' in a).toBe(false)
    expect([a.p_carte, a.p_cod, a.p_denumire, a.p_km_start_m, a.p_km_end_m, a.p_subtraversare, a.p_versiune, a.p_motiv, a.p_tip, a.p_metoda, a.p_executie, a.p_planse])
      .toEqual([7, 'TD15', 'Drum comunal sintetic', 43000, 43012, null, null, null, 'necunoscut', 'necunoscut', 'planificat',
        [{ numar: 'DE-15', fel: 'detaliu_executie' }, { numar: 'PS-15', fel: 'plan_situatie' }]])
  })
  it(numeDom('codul CF (vechiul prefix) și o planșă repetată blochează trimiterea, cu mesajul; nimic trimis'), async () => {
    pregateste()
    const m = await monteaza(<CtcSubtraversari />)
    await alegeCartea(m)
    await m.apasa(m.butoane('+ Subtraversare')[0])
    await m.scrie(m.camp('Codul'), 'CF1')
    await m.scrie(m.camp('Denumirea'), 'Cale ferată sintetică')
    expect(m.butoane('Salvează')[0].disabled).toBe(true)
    expect(m.text()).toContain('TA / TD / THC / TCF')
    await m.scrie(m.camp('Codul'), 'TCF1')
    expect(m.butoane('Salvează')[0].disabled).toBe(false)
    await m.apasa(m.butoane('+ Planșă')[0]); await m.scrie(nrPlansa(m, 1), 'PL-1')
    await m.apasa(m.butoane('+ Planșă')[0]); await m.scrie(nrPlansa(m, 2), 'pl-1')
    expect(m.butoane('Salvează')[0].disabled).toBe(true)
    expect(m.text()).toContain('apare de două ori')
    expect(fals.rpc.some(([n]) => n === 'fn_ctc_subtraversare_salveaza')).toBe(false)
  })
  it(numeDom('modificarea trimite subtraversarea CITITĂ + versiunea ei (CAS) + motivul; fără motiv butonul e blocat'), async () => {
    pregateste()
    const m = await monteaza(<CtcSubtraversari />)
    await alegeCartea(m)
    await m.apasa(randul(m, 'TA4').querySelector('button:nth-of-type(2)'))
    expect(m.text()).toContain('Modifică TA4 (versiunea 2 → 3)')
    expect(m.butoane('Salvează')[0].disabled).toBe(true)
    await m.scrie(m.camp('Motivul modificării'), 'planșa corectată')
    expect(nrPlansa(m, 1).value).toBe('PL-1')
    await m.scrie(nrPlansa(m, 1), 'PL-2')
    await m.apasa(m.butoane('+ Planșă')[0])
    await m.scrie(nrPlansa(m, 2), 'PS-4')
    await m.alege(felPlansa(m, 2), 'plan_situatie')
    await m.apasa(m.butoane('Salvează')[0])
    const a = fals.rpc.find(([n]) => n === 'fn_ctc_subtraversare_salveaza')[1]
    expect([a.p_subtraversare, a.p_versiune, a.p_motiv, a.p_planse, a.p_cod, a.p_lungime_teava_m, a.p_km_start_m])
      .toEqual([41, 2, 'planșa corectată', [{ numar: 'PL-2', fel: 'detaliu_executie' }, { numar: 'PS-4', fel: 'plan_situatie' }], 'TA4', 32.5, 14355])
  })
  it(numeDom('40001 (altcineva a modificat între timp): formularul se ÎNCHIDE, lista se recitește; redeschis = versiunea nouă (nu trimite din nou versiunea veche)'), async () => {
    pregateste()
    const b = baza()
    let prima = true
    fals.rpcRaspuns = (n, a) => {
      if (n === 'fn_ctc_subtraversare_salveaza' && prima) {
        prima = false
        fals.tabele.ctc_subtraversari = fals.tabele.ctc_subtraversari.map(s => (s.id === 41 ? { ...s, versiune: 3, planse: [{ fel: 'altul', numar: 'PL-ALTCINEVA' }] } : s))
        return { data: null, error: { code: '40001', message: 'ctc: subtraversarea s-a schimbat între timp (acum v3); reîncarcă' }, status: 409 }
      }
      return b(n, a)
    }
    const m = await monteaza(<CtcSubtraversari />)
    await alegeCartea(m)
    await m.apasa(randul(m, 'TA4').querySelector('button:nth-of-type(2)'))
    await m.scrie(m.camp('Motivul modificării'), 'planșa corectată')
    await m.apasa(m.butoane('Salvează')[0])
    expect(m.text()).not.toContain('Modifică TA4 (versiunea')
    expect(randul(m, 'TA4').textContent).toContain('PL-ALTCINEVA')
    expect(randul(m, 'TA4').textContent).toContain('v3')
    const trimise = fals.rpc.filter(([n]) => n === 'fn_ctc_subtraversare_salveaza')
    expect(trimise.length).toBe(1)
    expect(trimise[0][1].p_versiune).toBe(2)
    await m.apasa(randul(m, 'TA4').querySelector('button:nth-of-type(2)'))
    expect(m.text()).toContain('Modifică TA4 (versiunea 3 → 4)')
    expect(nrPlansa(m, 1).value).toBe('PL-ALTCINEVA')
    expect(felPlansa(m, 1).value).toBe('altul')
  })
  it(numeDom('rezultat necunoscut (rețea): formularul ÎNGHEAȚĂ, câmpurile blocate; „Retrimite identic” = aceeași cheie, aceleași argumente'), async () => {
    pregateste()
    const b = baza()
    let n0 = 0
    fals.rpcRaspuns = (n, a) => {
      if (n === 'fn_ctc_subtraversare_salveaza' && n0++ === 0) return { data: null, error: { message: 'Failed to fetch' }, status: 0 }
      return b(n, a)
    }
    const m = await monteaza(<CtcSubtraversari />)
    await alegeCartea(m)
    await m.apasa(m.butoane('+ Subtraversare')[0])
    await m.scrie(m.camp('Codul'), 'TD16')
    await m.scrie(m.camp('Denumirea'), 'Drum sintetic')
    await m.apasa(m.butoane('Salvează')[0])
    expect(m.text()).toContain('Rezultat necunoscut')
    expect(m.camp('Codul').disabled).toBe(true)
    expect(m.text()).toContain('Acțiuni de lămurit')
    await m.apasa(m.butoane('↻ Retrimite identic')[0])
    const trimise = fals.rpc.filter(([n]) => n === 'fn_ctc_subtraversare_salveaza').map(([, a]) => a)
    expect(trimise.length).toBe(2)
    expect(trimise[1]).toEqual(trimise[0])
    expect(m.text()).not.toContain('Subtraversare nouă')
  })
})
