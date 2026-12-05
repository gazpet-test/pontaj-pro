// Teste de componentă (CTC, migrarea 20270204b): fila „📑 Cărți tehnice” montată cu react-dom în jsdom, cu un client Supabase FALS (fără rețea).
// Scenariile (așteptările din docs/ctc/S0_SCHELET_CARTE.md §6): crearea trece prin RPC-ul fn_ctc_carte_creeaza (nu prin inserare directă), cu profilul
// PROPUS după beneficiarul template-ului și previzualizarea implicitelor de pe server; fără migrare (PGRST202) = „încă neactiv”, nimic creat; contul fără
// scriere CTC creează fără profil; rezultatul necunoscut îngheață formularul („Retrimite identic”, aceeași cheie și aceeași cerere).
// jsdom nu e dependență a proiectului: se caută în node_modules sau în REDARI_JSDOM_DIR. Fără el, suita e SĂRITĂ VIZIBIL.
import React from 'react'
import { afterEach, describe, it, expect, vi } from 'vitest'
import { createRequire } from 'node:module'
import path from 'node:path'

const fals = vi.hoisted(() => ({ cont: 'cont-A', rpc: [], inserturi: [], populate: [], tabele: {}, rpcRaspuns: null, eroareTabel: {} }))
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
      maybeSingle: () => q,
      insert: (rows) => { fals.inserturi.push([tabel, rows]); return { select: () => ({ then: (a, b) => Promise.resolve({ data: rows, error: null }).then(a, b), single: () => Promise.resolve({ data: rows, error: null }) }) } },
      then: (a, b) => {
        if (fals.eroareTabel[tabel]) return Promise.resolve({ data: null, error: fals.eroareTabel[tabel] }).then(a, b)
        let d = (fals.tabele[tabel] || []).filter(r => f.every(p => p(r)))
        if (ord) d = [...d].sort((x, y) => (x[ord] > y[ord] ? 1 : x[ord] < y[ord] ? -1 : 0))
        if (lim != null) d = d.slice(0, lim)
        return Promise.resolve({ data: d, error: null }).then(a, b)
      },
    }
    return q
  }
  return { supabase: {
    auth: { getSession: async () => ({ data: { session: fals.cont ? { user: { id: fals.cont } } : null }, error: null }), onAuthStateChange: () => ({ data: { subscription: { unsubscribe: () => {} } } }) },
    rpc: async (nume, args) => { fals.rpc.push([nume, args]); return fals.rpcRaspuns(nume, args) },
    from: (t) => constructor(t),
    storage: { from: () => ({}) },
  } }
})
vi.mock('./CtcCarteDetaliu.jsx', () => ({ default: ({ carteId }) => React.createElement('div', null, `DETALIU CARTE ${carteId}`) }))
// checklist-ul din template (pasul client de după creare, F1 neschimbat) — ctcDb.js trage CitesteOricePanel (client Supabase real la import): îl înlocuim
vi.mock('./ctcDb.js', () => ({ populeazaCarte: async (carte) => { fals.populate.push(carte); if (fals.populeazaEsec) throw new Error(fals.populeazaEsec); return { inserate: 1, existente: 0, lipsaInainte: 1 } } }))
import CtcCarti from './CtcCarti.jsx'

let JSDOM = null
const surse = [import.meta.url, process.env.REDARI_JSDOM_DIR && path.join(process.env.REDARI_JSDOM_DIR, 'package.json')].filter(Boolean)
for (const s of surse) { try { JSDOM = createRequire(s)('jsdom').JSDOM; break } catch { /* următoarea sursă */ } }
const MOTIV_SARIT = 'SĂRIT: lipsește jsdom (nu e dependență a proiectului; rulează cu REDARI_JSDOM_DIR=<dir cu jsdom instalat>)'
if (!JSDOM) console.warn(`[CtcCarti.test] ${MOTIV_SARIT}`)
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
    await act(async () => { Object.getOwnPropertyDescriptor(j.window.HTMLSelectElement.prototype, 'value').set.call(el, v); el.dispatchEvent(new j.window.Event('change', { bubbles: true })) })
    await asteapta()
  }
  const scrie = async (el, v) => {
    await act(async () => { Object.getOwnPropertyDescriptor(j.window.HTMLInputElement.prototype, 'value').set.call(el, v); el.dispatchEvent(new j.window.Event('input', { bubbles: true })) })
    await asteapta()
  }
  const camp = (eticheta) => {
    const l = [...d.querySelectorAll('div')].find(x => x.childNodes.length === 1 && x.childNodes[0].nodeType === 3 && x.textContent.trim().toUpperCase().startsWith(eticheta.toUpperCase()))
    return l?.parentElement?.querySelector('input, select, textarea') || null
  }
  return { j, d, butoane, apasa, alege, scrie, camp, asteapta, text: () => d.body.textContent }
}

const OPT = {
  setari: { plansa_pvla: ['plansa_unitatii', 'plansele_traseului_dupa_km', 'necunoscut'], forma_tabel_sudura: ['grupat_pe_echipe', 'un_rand_pe_sudura', 'necunoscut'],
    locul_probelor: ['grupate', 'intercalate', 'necunoscut'], cuplari_dupa_proba_finala: ['da', 'nu', 'necunoscut'], inchidere_dupa_proba_finala: ['da', 'nu', 'necunoscut'],
    locul_etalonarilor: ['langa_proba', 'o_data_partea_I', 'necunoscut'], isc_pe_fd: ['dupa_program_avizat', 'fara_participare', 'necunoscut'],
    informare_autoritati: ['ceruta', 'neceruta', 'necunoscut'], pachet_proba: ['cerut', 'necerut', 'necunoscut'], pachet_lansare: ['cerut', 'necerut', 'necunoscut'] },
  numerotare: { tipuri: ['pvrc', 'pvla', 'pv_proba', 'fd_proba', 'pvv', 'tabel_sudura', 'buletin_vt', 'decizie'],
    politici: ['serie_pe_tip_proiect', 'serie_comuna_proiect_volum', 'numerotare_proprie', 'registrul_constructorului', 'fara_numar', 'dezactivat', 'necunoscut'] },
  volume: ['conducta', 'constructii', 'fibra_optica', 'electrice'], unitati: { tipuri: ['tronson'], localizari: ['interval_km'], pozitii: ['normala'] }, pccvi_stari: ['extras', 'confirmat', 'respins'],
}
const IMPL = { profil_versiune_id: 1, numerotare: { pvrc: 'serie_comuna_proiect_volum', pvla: 'serie_comuna_proiect_volum', pv_proba: 'serie_comuna_proiect_volum', fd_proba: 'registrul_constructorului',
  pvv: 'fara_numar', tabel_sudura: 'numerotare_proprie', buletin_vt: 'numerotare_proprie', decizie: 'dezactivat' }, plansa_pvla: 'necunoscut', forma_tabel_sudura: 'necunoscut', locul_probelor: 'necunoscut',
  cuplari_dupa_proba_finala: 'necunoscut', inchidere_dupa_proba_finala: 'necunoscut', locul_etalonarilor: 'necunoscut', isc_pe_fd: 'necunoscut', informare_autoritati: 'necunoscut', pachet_proba: 'necunoscut',
  pachet_lansare: 'necunoscut', volume: ['conducta'], sursa: 'Decizia owner-ului din 04.12.2026' }
const REZ = { carte_id: 9, carte: { id: 9, proiect_id: 3, template_id: 10, tronsoane: ['T1'] }, profil: { cod: 'transgaz', versiune: 1 }, configuratie_id: 3, configuratie_versiune: 1, reguli_id: 4, reguli_versiune: 1, motiv: 'implicitele profilului transgaz v1' }
const baza = ({ scriere = true } = {}) => (nume) => {
  if (nume === 'fn_ctc_config_optiuni') return { data: OPT, error: null, status: 200 }
  if (nume === 'fn_ctc_drept') return { data: scriere, error: null, status: 200 }
  if (nume === 'fn_ctc_carte_creeaza') return { data: REZ, error: null, status: 200 }
  return { data: null, error: { message: 'Failed to fetch' }, status: 0 }
}
const pregateste = (o = {}) => {
  fals.cont = 'cont-A'; fals.rpc = []; fals.inserturi = []; fals.populate = []; fals.eroareTabel = {}; fals.populeazaEsec = null
  fals.tabele = {
    ctc_carti: [], v_ctc_carti_progres: [],
    executie_proiecte: [{ id: 3, cod_intern: 'TEST', nume: 'Proiect test', beneficiar: 'Transgaz SA', nr_contract: 'C-7', data_contract: '2026-01-15', contract_id: 77, activ: true }],
    ctc_templates: [{ id: 10, beneficiar_nume: 'Transgaz', denumire: 'Transgaz v2', activ: true }, { id: 11, beneficiar_nume: 'Primăria', denumire: 'Apă', activ: true }],
    ctc_profiluri: [{ id: 1, cod: 'transgaz', denumire: 'Transgaz — conductă', activ: true }],
    ctc_profil_versiuni: [{ id: 1, profil_id: 1, versiune: 1, stare: 'activa' }],
    v_ctc_config_implicite_active: o.faraImplicite ? [] : [IMPL], ctc_pvla_reguli_implicite: [{ profil_versiune_id: 1, sursa: 'deciziile owner-ului' }],
    ctc_template_pozitii: [{ id: 100, template_id: 10, categorie: 'A', denumire_document: 'Doc', ordine: 1, obligatoriu: true, repetabil: false }],
    ctc_carte_intentii: [],
  }
  fals.rpcRaspuns = baza(o)
}
// încărcarea listelor are mai mulți pași asincroni (profiluri, implicite, reconcilierea): se așteaptă până dispare „Se încarcă…”
const deschideFormular = async (m) => {
  for (let i = 0; i < 40 && m.text().includes('Se încarcă'); i++) await m.asteapta()
  await m.apasa(m.butoane('Carte nouă')[0])
}

dom('CtcCarti (crearea prin RPC, 20270204b)', () => {
  it(numeDom('template-ul Transgaz → profilul transgaz v1 PROPUS și implicitele de pe server afișate; crearea trece prin RPC cu cheie, profil, proiect, contract și tronsoane; nicio inserare directă în ctc_carti'), async () => {
    pregateste()
    const m = await monteaza(<CtcCarti profile={{ id: 'cont-A' }} />)
    await deschideFormular(m)
    // template-ul implicit e primul alfabetic („Apă”, Primăria): fără profil propus; alegerea proiectului Transgaz schimbă template-ul și propune profilul
    expect(m.camp('Profilul cărții').value).toBe('')
    expect(m.text()).toContain('Fără profil: cartea se creează')
    await m.alege(m.camp('Proiect din Execuție'), '3')
    expect(m.camp('Template (beneficiar)').value).toBe('10')
    expect(m.camp('Profilul cărții').value).toBe('1')
    expect(m.text()).toContain('configurația v1 din implicitele profilului')
    expect(m.text()).toContain('Setări necunoscute (nedecise de owner')
    expect(m.camp('Denumire obiectiv').value).toBe('Proiect test')
    await m.apasa(m.butoane('Creează cartea')[0])
    const c = fals.rpc.find(([n]) => n === 'fn_ctc_carte_creeaza')
    expect(c).toBeTruthy()
    expect(typeof c[1].p_cheie).toBe('string')
    expect(c[1]).toMatchObject({ p_profil_versiune_id: 1, p_proiect_id: 3, p_contract_id: 77, p_template_id: 10, p_denumire_obiectiv: 'Proiect test', p_beneficiar_nume: 'Transgaz SA', p_numar_contract: 'C-7', p_data_contract: '2026-01-15', p_tronsoane: [] })
    expect(fals.inserturi.filter(([t]) => t === 'ctc_carti')).toEqual([])
    // după succes: checklist-ul din template (pasul client, pe cartea întoarsă de RPC) și detaliul cărții create
    expect(fals.populate.map(c => c.id)).toEqual([9])
    expect(m.text()).toContain('DETALIU CARTE 9')
  })
  it(numeDom('fără migrare (PGRST202 la RPC): „încă neactiv”, nimic creat, butonul se dezactivează'), async () => {
    pregateste({ faraImplicite: true })
    fals.rpcRaspuns = (n) => (n === 'fn_ctc_carte_creeaza' ? { data: null, error: { code: 'PGRST202', message: 'Could not find the function' }, status: 404 } : baza()(n))
    const m = await monteaza(<CtcCarti profile={{ id: 'cont-A' }} />)
    await deschideFormular(m)
    await m.scrie(m.camp('Denumire obiectiv'), 'Cartea x')
    await m.apasa(m.butoane('Creează cartea')[0])
    expect(m.text()).toContain('migrarea 20270204b')
    expect(fals.inserturi.filter(([t]) => t === 'ctc_carti')).toEqual([])
    expect(m.butoane('Creează cartea').length).toBe(0)
    expect(m.butoane('Carte nouă')[0].disabled).toBe(true)
  })
  it(numeDom('contul fără scriere CTC (doar steagul): profilul nu se poate alege, cartea se creează FĂRĂ profil (ca azi)'), async () => {
    pregateste({ scriere: false })
    fals.tabele.ctc_profiluri = []; fals.tabele.ctc_profil_versiuni = []; fals.tabele.v_ctc_config_implicite_active = []
    const m = await monteaza(<CtcCarti profile={{ id: 'cont-A' }} />)
    await deschideFormular(m)
    expect(m.camp('Profilul cărții').disabled).toBe(true)
    expect(m.text()).toContain('fără configurație')
    await m.scrie(m.camp('Denumire obiectiv'), 'Cartea fără profil')
    await m.apasa(m.butoane('Creează cartea')[0])
    const c = fals.rpc.find(([n]) => n === 'fn_ctc_carte_creeaza')
    expect(c[1].p_profil_versiune_id).toBe(null)
    expect(c[1].p_proiect_id).toBe(null)
  })
  it(numeDom('rezultat necunoscut (rețea): formularul se îngheață, „Retrimite identic” trimite ACEEAȘI cheie și aceeași cerere; succesul deschide cartea'), async () => {
    pregateste()
    const rasp = [{ data: null, error: { message: 'Failed to fetch' }, status: 0 }, { data: REZ, error: null, status: 200 }]
    fals.rpcRaspuns = (n) => (n === 'fn_ctc_carte_creeaza' ? rasp.shift() : baza()(n))
    const m = await monteaza(<CtcCarti profile={{ id: 'cont-A' }} />)
    await deschideFormular(m)
    await m.scrie(m.camp('Denumire obiectiv'), 'Cartea y')
    await m.apasa(m.butoane('Creează cartea')[0])
    expect(m.text()).toContain('Rezultatul creării e necunoscut')
    expect(m.camp('Denumire obiectiv').disabled).toBe(true)
    await m.apasa(m.butoane('Retrimite identic')[0])
    const toate = fals.rpc.filter(([n]) => n === 'fn_ctc_carte_creeaza')
    expect(toate.length).toBe(2)
    expect(toate[1][1]).toEqual(toate[0][1])
    expect(m.text()).toContain('DETALIU CARTE 9')
  })
  it(numeDom('checklist-ul din template pică după creare: cartea EXISTĂ, avertismentul rămâne în listă (cu „Deschide cartea”), detaliul nu se deschide singur'), async () => {
    pregateste()
    fals.populeazaEsec = 'Inserare poziții: rețea'
    const m = await monteaza(<CtcCarti profile={{ id: 'cont-A' }} />)
    await deschideFormular(m)
    await m.scrie(m.camp('Denumire obiectiv'), 'Cartea w')
    await m.apasa(m.butoane('Creează cartea')[0])
    expect(fals.populate.map(c => c.id)).toEqual([9])
    expect(m.text()).toContain('Cartea #9 s-a creat, dar checklist-ul din template nu s-a populat (Inserare poziții: rețea)')
    expect(m.text()).not.toContain('DETALIU CARTE')
    await m.apasa(m.butoane('Deschide cartea')[0])
    expect(m.text()).toContain('DETALIU CARTE 9')
  })
  it(numeDom('implicitele nu se pot citi (eroare, nu listă goală): ecranul spune că nu poate previzualiza, NU „profilul nu are implicite”'), async () => {
    pregateste()
    fals.eroareTabel.v_ctc_config_implicite_active = { code: 'XX000', message: 'boom' }
    const m = await monteaza(<CtcCarti profile={{ id: 'cont-A' }} />)
    await deschideFormular(m)
    await m.alege(m.camp('Proiect din Execuție'), '3')
    expect(m.camp('Profilul cărții').value).toBe('1')
    expect(m.text()).toContain('Implicitele profilului nu s-au putut citi de pe server')
    expect(m.text()).not.toContain('nu are implicite pe server')
  })
  it(numeDom('catalogul profilurilor nu se poate citi (eroare, nu „fără profil”): profilul e blocat cu explicație și cartea NU se creează „fără profil” din greșeală'), async () => {
    pregateste()
    fals.eroareTabel.ctc_profil_versiuni = { code: 'XX000', message: 'boom' }
    const m = await monteaza(<CtcCarti profile={{ id: 'cont-A' }} />)
    await deschideFormular(m)
    expect(m.text()).toContain('Catalogul profilurilor NU s-a putut citi')
    expect(m.camp('Profilul cărții').disabled).toBe(true)
    await m.scrie(m.camp('Denumire obiectiv'), 'Cartea q')
    expect(m.butoane('Creează cartea')[0].disabled).toBe(true)
    expect(fals.rpc.find(([n]) => n === 'fn_ctc_carte_creeaza')).toBeUndefined()
  })
  it(numeDom('dreptul CTC nu se poate verifica (apelul pică): profilul e „necunoscut”, nu „fără profil” — crearea e oprită; dreptul confirmat false creează fără profil'), async () => {
    pregateste()
    fals.rpcRaspuns = (n) => (n === 'fn_ctc_drept' ? { data: null, error: { message: 'Failed to fetch' }, status: 0 } : baza()(n))
    const m = await monteaza(<CtcCarti profile={{ id: 'cont-A' }} />)
    await deschideFormular(m)
    expect(m.text()).toContain('Dreptul CTC NU s-a putut verifica')
    await m.scrie(m.camp('Denumire obiectiv'), 'Cartea r')
    expect(m.butoane('Creează cartea')[0].disabled).toBe(true)
    expect(fals.rpc.find(([n]) => n === 'fn_ctc_carte_creeaza')).toBeUndefined()
  })
  it(numeDom('cu profil dar FĂRĂ proiect: ecranul spune că cartea se creează fără configurație / reguli (proiectul se leagă apoi)'), async () => {
    pregateste()
    const m = await monteaza(<CtcCarti profile={{ id: 'cont-A' }} />)
    await deschideFormular(m)
    await m.alege(m.camp('Template (beneficiar)'), '10')
    expect(m.camp('Profilul cărții').value).toBe('1')
    expect(m.text()).toContain('fără configurație și fără reguli PVLA')
  })
  it(numeDom('refuz dovedit (o singură carte pe proiect): formularul rămâne deschis, deblocat; mesajul serverului; nimic creat'), async () => {
    pregateste()
    fals.rpcRaspuns = (n) => (n === 'fn_ctc_carte_creeaza' ? { data: null, error: { code: '23505', message: 'ctc: proiectul are deja o carte tehnică (o singură carte pe proiect)' }, status: 409 } : baza()(n))
    const m = await monteaza(<CtcCarti profile={{ id: 'cont-A' }} />)
    await deschideFormular(m)
    await m.scrie(m.camp('Denumire obiectiv'), 'Cartea z')
    await m.apasa(m.butoane('Creează cartea')[0])
    expect(m.text()).toContain('o singură carte pe proiect')
    expect(m.camp('Denumire obiectiv').disabled).toBe(false)
    expect(m.butoane('Creează cartea').length).toBe(1)
    expect(m.text()).not.toContain('DETALIU CARTE')
  })
})
