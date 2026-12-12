// Teste de componentă: fereastra „PV verificare protecție mecanică” (CtcGenerareProtectie.jsx), montată cu react-dom în jsdom, cu un client Supabase FALS (fără rețea).
// Poarta de drept (aceeași ca generatoarele existente), rezumatul înainte de generare (PV-uri, totaluri, aparat), aparatul ales după data lansării,
// ciorna atașată ca „încărcat”, documentul unui om neînlocuit, tronsonul fără țevi = nimic de generat.
// jsdom nu e dependență a proiectului: se caută în node_modules sau în REDARI_JSDOM_DIR. Fără el, suita e SĂRITĂ VIZIBIL.
import React from 'react'
import { afterEach, describe, it, expect, vi } from 'vitest'
import { createRequire } from 'node:module'
import path from 'node:path'

const fals = vi.hoisted(() => ({ rpc: [], tabele: {}, drept: true, proiect: true, update: [], upload: [], remove: [], laUpload: null }))
vi.mock('../lib/supabase.js', () => {
  const from = (tabel) => {
    const f = []
    let lim = null, patch = null
    const q = {
      select: () => q, order: () => q,
      eq: (c, v) => { f.push(r => r[c] === v); return q },
      gt: (c, v) => { f.push(r => r[c] > v); return q },
      in: (c, v) => { f.push(r => v.includes(r[c])); return q },
      is: (c, v) => { f.push(r => r[c] === v); return q },
      limit: (n) => { lim = n; return q },
      update: (p) => { patch = p; return q },
      then: (a, b) => {
        if (patch) { fals.update.push({ tabel, patch }); return Promise.resolve({ data: [{ id: 55, ...patch }], error: null, status: 200 }).then(a, b) }
        // fals.intarziere[tabel] = o promisiune: răspunsul acelui tabel vine abia după ea (citire lentă), cu datele de la momentul răspunsului
        return Promise.resolve(fals.intarziere?.[tabel]).then(() => {
          let d = (fals.tabele[tabel] || []).filter(r => f.every(p => p(r)))
          if (lim != null) d = d.slice(0, lim)
          return { data: d, error: null }
        }).then(a, b)
      },
    }
    return q
  }
  const pagina = (rows, k) => (a) => ({ data: rows.filter(r => a.p_dupa == null || r[k] > a.p_dupa).slice(0, a.p_limita), error: null })
  return { supabase: {
    from,
    rpc: async (nume, args) => {
      fals.rpc.push([nume, args])
      if (nume === 'fn_ctc_carte_drept') return fals.drept === 'eroare' ? { data: null, error: { message: 'Failed to fetch' } } : { data: fals.drept, error: null }
      if (nume === 'fn_executie_proiect_permis') return { data: fals.proiect, error: null }
      if (nume === 'fn_ctc_sudori_propune') return pagina(fals.tabele.suduri || [], 'sudura_id')(args)
      if (nume === 'fn_ctc_sudori_verificare') return { data: [], error: null }
      if (nume === 'fn_izo_citire' || nume === 'fn_sud_drept') return { data: false, error: null }
      return { data: null, error: { message: 'neașteptat: ' + nume } }
    },
    storage: { from: () => ({
      upload: async (c) => { fals.upload.push(c); if (fals.laUpload) await fals.laUpload(); return { data: {}, error: null } },
      remove: async (l) => { fals.remove.push(...l); return { data: [], error: null } },
    }) },
  } }
})
import CtcGenerareProtectie from './CtcGenerareProtectie.jsx'
import { CONFIG_PROTECTIE } from './ctcGenerareProtectie.js'

let JSDOM = null
const surse = [import.meta.url, process.env.REDARI_JSDOM_DIR && path.join(process.env.REDARI_JSDOM_DIR, 'package.json')].filter(Boolean)
for (const s of surse) { try { JSDOM = createRequire(s)('jsdom').JSDOM; break } catch { /* următoarea sursă */ } }
const MOTIV_SARIT = 'SĂRIT: lipsește jsdom (nu e dependență a proiectului; rulează cu REDARI_JSDOM_DIR=<dir cu jsdom instalat>)'
if (!JSDOM) console.warn(`[CtcGenerareProtectie.test] ${MOTIV_SARIT}`)
const dom = JSDOM ? describe : describe.skip
const numeDom = t => (JSDOM ? t : `${t} — ${MOTIV_SARIT}`)

let curata = []
afterEach(() => { [...curata].reverse().forEach(f => f()); curata = [] })
async function monteaza(element) {
  const j = new JSDOM('<!doctype html><div id="r"></div>', { pretendToBeVisual: true, url: 'https://erp.local/' })
  const vechi = { window: globalThis.window, document: globalThis.document }
  Object.assign(globalThis, { window: j.window, document: j.window.document })
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  const { createRoot } = await import('react-dom/client')
  const act = React.act || (await import('react-dom/test-utils')).act
  const root = createRoot(j.window.document.getElementById('r'))
  const d = j.window.document
  const asteapta = async () => { await act(async () => { for (let i = 0; i < 120; i++) await Promise.resolve() }) }
  await act(async () => { root.render(element) })
  await asteapta()
  let montat = true
  const demonteaza = () => { if (montat) { montat = false; act(() => root.unmount()) } }
  curata.push(() => { demonteaza(); Object.assign(globalThis, vechi) })
  const buton = text => [...d.querySelectorAll('button')].find(x => x.textContent.includes(text))
  const apasa = async el => { await act(async () => { el.dispatchEvent(new j.window.MouseEvent('click', { bubbles: true })) }); await asteapta() }
  return { d, buton, apasa, asteapta, demonteaza, act, text: () => d.body.textContent }
}

const CARTE = { id: 2, proiect_id: 5, denumire_obiectiv: 'Conductă test' }
const CFG = { ...CONFIG_PROTECTIE, aparate: [{ denumire: 'Aparat vechi', serie: 'SER-A', deLa: '2024-01-01', panaLa: '2025-06-30' }] }
const DOC = { id: 56, carte_id: 2, tronson: 'T3', denumire_document: 'PV verificare protecție mecanică', sursa: 'upload', fisier_bucket: 'ctc-documente', referinta_id: null, status: 'lipsa', fisier_path: null }
const pregateste = () => {
  fals.rpc = []; fals.update = []; fals.upload = []; fals.remove = []; fals.drept = true; fals.proiect = true; fals.laUpload = null; fals.intarziere = {}
  fals.tabele = {
    executie_tronsoane: [{ id: 7, cod: 'T3', proiect_id: 5, km_start_m: 5000, km_end_m: 10000 }],
    executie_pachete_lansare: [{ id: 1, proiect_id: 5, tronson_id: 7, km_start_m: 5000, status: 'aprobat' }],
    executie_tevi: Array.from({ length: 10 }, (_, i) => ({ id: 10 + i, pachet_id: 1, poz_in_pachet: i, tip_rand: 'teava', dimensiune: '610X8.8', lungime_m: '12',
      poz_km_m: 6000 + i * 12, poz_km_manual_m: null, sudura_cod: `T3S${100 + i}` })),
  }
}
const scrie = async (m, sel, v) => {
  const el = m.d.querySelector(sel)
  const proto = el.tagName === 'SELECT' ? window.HTMLSelectElement.prototype : window.HTMLInputElement.prototype
  await m.act(async () => { Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, v); el.dispatchEvent(new window.Event(el.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true })) })
  await m.asteapta()
}
const completeaza = async (m, den, a, b, mod) => {
  await scrie(m, '[data-traversare="0"] [data-camp="denumire"]', den)
  await scrie(m, '[data-traversare="0"] [data-camp="kmInceput"]', a)
  await scrie(m, '[data-traversare="0"] [data-camp="kmSfarsit"]', b)
  await scrie(m, '[data-traversare="0"] [data-camp="mod"]', mod)
}

dom('CtcGenerareProtectie — traversări, rezumat și ciornă', () => {
  it(numeDom('răspuns întârziat al registrului: ce scrie omul între timp NU e suprascris de propuneri'), async () => {
    pregateste()
    fals.tabele.ctc_subtraversari = [{ id: 1, carte_id: 2, tronson_id: 7, stare: 'activa', tip: 'tub_protectie', cod: 'Prop 1', km_start_m: 6024, km_end_m: 6060, metoda: 'foraj_orizontal' }]
    let elibereaza
    fals.intarziere.ctc_subtraversari = new Promise(r => { elibereaza = r })
    const m = await monteaza(<CtcGenerareProtectie cfg={CFG} carte={CARTE} doc={DOC} onClose={() => {}} genereazaPdf={vi.fn()} />)
    expect(m.text()).toContain('Se citesc')   // citirea e încă în curs
    await completeaza(m, 'Scris de om', '6+000', '6+012', 'sant')
    await m.act(async () => { elibereaza() })
    await m.asteapta()
    expect(m.d.querySelector('[data-traversare="0"] [data-camp="denumire"]').value).toBe('Scris de om')
    expect(m.text()).not.toContain('Prop 1')
  })
  it(numeDom('răspuns întârziat cu tabelul neatins: propunerile intră'), async () => {
    pregateste()
    fals.tabele.ctc_subtraversari = [{ id: 1, carte_id: 2, tronson_id: 7, stare: 'activa', tip: 'tub_protectie', cod: 'Prop 1', km_start_m: 6024, km_end_m: 6060, metoda: 'foraj_orizontal' }]
    let elibereaza
    fals.intarziere.ctc_subtraversari = new Promise(r => { elibereaza = r })
    const m = await monteaza(<CtcGenerareProtectie cfg={CFG} carte={CARTE} doc={DOC} onClose={() => {}} genereazaPdf={vi.fn()} />)
    await m.act(async () => { elibereaza() })
    await m.asteapta()
    expect(m.d.querySelector('[data-traversare="0"] [data-camp="denumire"]').value).toBe('Prop 1')
  })
  it(numeDom('la schimbarea tronsonului traversările scrise pe cel vechi nu rămân (se pornește de la zero / propunerile noului tronson)'), async () => {
    pregateste()
    fals.tabele.executie_tronsoane.push({ id: 8, cod: 'T4', proiect_id: 5, km_start_m: 10000, km_end_m: 14000 })
    const m = await monteaza(<CtcGenerareProtectie cfg={CFG} carte={CARTE} doc={DOC} onClose={() => {}} genereazaPdf={vi.fn()} />)
    await completeaza(m, 'Vechi', '6+024', '6+060', 'foraj')
    expect(m.text()).toContain('4 buc suduri')
    await scrie(m, 'select', '8')
    expect(m.d.querySelector('[data-traversare="0"] [data-camp="denumire"]').value).toBe('')
    expect(m.text()).not.toContain('4 buc suduri')
  })
  it(numeDom('traversările cu tub din registrul cărții sunt propuse; rezumatul arată concluzia'), async () => {
    pregateste()
    fals.tabele.ctc_subtraversari = [{ id: 1, carte_id: 2, tronson_id: 7, stare: 'activa', tip: 'tub_protectie', cod: 'Prop 1', km_start_m: 6024, km_end_m: 6060, metoda: 'foraj_orizontal' }]
    const m = await monteaza(<CtcGenerareProtectie cfg={CFG} carte={CARTE} doc={DOC} onClose={() => {}} genereazaPdf={vi.fn()} />)
    expect(m.d.querySelector('[data-traversare="0"] [data-camp="denumire"]').value).toBe('Prop 1')
    expect(m.text()).toContain('4 buc suduri S102 - S105')
    expect(m.d.querySelector('[data-concluzie="0"]').textContent).toContain(CFG.concluzii.foraj)
  })
  it(numeDom('fără traversări: butonul oprit cu motiv; nimic încărcat'), async () => {
    pregateste()
    const m = await monteaza(<CtcGenerareProtectie cfg={CFG} carte={CARTE} doc={DOC} onClose={() => {}} genereazaPdf={vi.fn()} />)
    expect(m.text()).toContain('lipsește denumirea')
    expect(m.buton('Generează ciorna').disabled).toBe(true)
    expect(fals.upload).toEqual([])
  })
  it(numeDom('km sfârșit înaintea începutului = eroare de validare'), async () => {
    pregateste()
    const m = await monteaza(<CtcGenerareProtectie cfg={CFG} carte={CARTE} doc={DOC} onClose={() => {}} genereazaPdf={vi.fn()} />)
    await completeaza(m, 'Trav B', '6+100', '6+000', 'foraj')
    expect(m.text()).toContain('km de sfârșit e înaintea')
    expect(m.buton('Generează ciorna').disabled).toBe(true)
  })
  it(numeDom('traversare validă: rezumat „N buc suduri”, generarea trimite PV-ul și numele, ciorna e „încărcat”'), async () => {
    pregateste()
    const pdf = vi.fn(async () => ({ blob: { size: 5 }, pagini: 1 }))
    const atasat = vi.fn()
    const m = await monteaza(<CtcGenerareProtectie cfg={CFG} carte={CARTE} doc={DOC} profile={{ id: 'u1' }} onClose={() => {}} onAtasat={atasat} genereazaPdf={pdf} />)
    await completeaza(m, 'Trav A', '6+024', '6+060', 'foraj')
    expect(m.text()).toContain('Rezumat: 1 procese-verbale')
    expect(m.text()).toContain('4 buc suduri S102 - S105')
    await scrie(m, '[data-semnatar="sefSantier"]', 'Nume Sef')
    await m.apasa(m.buton('Generează ciorna'))
    const a = pdf.mock.calls[0][0]
    expect(a.pv).toHaveLength(1)
    expect(a.pv[0]).toMatchObject({ traversare: 'Trav A', mod: 'foraj', suduri: 4, prima: 'S102', ultima: 'S105' })
    expect(a.semnatari).toEqual({ sefSantier: 'Nume Sef', controlor: '' })
    expect(fals.upload[0]).toMatch(/^carte-2\/generat\/56_pv_protectie_mecanica_/)
    expect(fals.update[0].patch).toMatchObject({ status: 'incarcat', fisier_nume: 'CIORNA_PV_verificare_protectie_mecanica_T3.pdf' })
    expect(atasat).toHaveBeenCalledTimes(1)
  })
  it(numeDom('traversare fără suduri în interval: nimic de generat'), async () => {
    pregateste()
    const m = await monteaza(<CtcGenerareProtectie cfg={CFG} carte={CARTE} doc={DOC} onClose={() => {}} genereazaPdf={vi.fn()} />)
    await completeaza(m, 'Gol', '8+000', '8+100', 'sant')
    expect(m.text()).toContain('nu are nicio sudură')
    expect(m.buton('Generează ciorna').disabled).toBe(true)
  })
})
