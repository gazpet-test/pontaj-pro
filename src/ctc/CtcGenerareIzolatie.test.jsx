// Teste de componentă: fereastra „PV verificare izolație” (CtcGenerareIzolatie.jsx), montată cu react-dom în jsdom, cu un client Supabase FALS (fără rețea).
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
        let d = (fals.tabele[tabel] || []).filter(r => f.every(p => p(r)))
        if (lim != null) d = d.slice(0, lim)
        return Promise.resolve({ data: d, error: null }).then(a, b)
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
import CtcGenerareIzolatie from './CtcGenerareIzolatie.jsx'
import { CONFIG_IZOLATIE } from './ctcGenerareIzolatie.js'

let JSDOM = null
const surse = [import.meta.url, process.env.REDARI_JSDOM_DIR && path.join(process.env.REDARI_JSDOM_DIR, 'package.json')].filter(Boolean)
for (const s of surse) { try { JSDOM = createRequire(s)('jsdom').JSDOM; break } catch { /* următoarea sursă */ } }
const MOTIV_SARIT = 'SĂRIT: lipsește jsdom (nu e dependență a proiectului; rulează cu REDARI_JSDOM_DIR=<dir cu jsdom instalat>)'
if (!JSDOM) console.warn(`[CtcGenerareIzolatie.test] ${MOTIV_SARIT}`)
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
// aparate SINTETICE (fără seriile reale)
const CFG = { ...CONFIG_IZOLATIE, aparate: [{ denumire: 'Aparat vechi', serie: 'SER-A', deLa: '2024-01-01', panaLa: '2025-06-30' }, { denumire: 'Aparat nou', serie: 'SER-B', deLa: '2025-06-30', panaLa: '2027-12-31' }] }
const DOC = { id: 55, carte_id: 2, tronson: 'T3', denumire_document: 'PV verificare izolatie (defectoscop cu scanteie)', sursa: 'upload', fisier_bucket: 'ctc-documente', referinta_id: null, status: 'lipsa', fisier_path: null }
const teava = (id, dim, l, pachet = 1) => ({ id, pachet_id: pachet, poz_in_pachet: id, tip_rand: 'teava', dimensiune: dim, lungime_m: l })
const pregateste = (drept = true, proiect = true) => {
  fals.rpc = []; fals.update = []; fals.upload = []; fals.remove = []; fals.drept = drept; fals.proiect = proiect; fals.laUpload = null
  fals.tabele = {
    executie_tronsoane: [{ id: 6, cod: 'T2', proiect_id: 5 }, { id: 7, cod: 'T3', proiect_id: 5 }],
    executie_pachete_lansare: [{ id: 1, proiect_id: 5, tronson_id: 7, km_start_m: 0, status: 'draft' }],
    executie_tevi: [
      ...Array.from({ length: 50 }, (_, i) => teava(10 + i, '610X7.1', '12.000')),
      teava(100, '610X8.8', '11.500'),
      { id: 101, pachet_id: 1, poz_in_pachet: 101, tip_rand: 'curba', tip: 'CIC', dimensiune: '610X8 15 grade', lungime_m: '3.1' },
      { id: 102, pachet_id: 1, poz_in_pachet: 102, tip_rand: 'curba', tip: 'CIC', dimensiune: '610X10 30 grade', lungime_m: '3.1' },
    ],
  }
}
const setData = async (m, k, v) => {
  const el = m.d.querySelector(`[data-data="${k}"]`)
  const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set
  await m.act(async () => { setter.call(el, v); el.dispatchEvent(new window.Event('input', { bubbles: true })) })
  await m.asteapta()
}

dom('CtcGenerareIzolatie — rezumat, aparat și ciornă', () => {
  it(numeDom('fără drept: butonul oprit, nimic încărcat'), async () => {
    pregateste(false)
    const pdf = vi.fn()
    const m = await monteaza(<CtcGenerareIzolatie cfg={CFG} carte={CARTE} doc={DOC} onClose={() => {}} genereazaPdf={pdf} />)
    expect(m.text()).toContain('Nu ai drept de editare în cartea CTC')
    expect(m.buton('Generează ciorna').disabled).toBe(true)
    expect(fals.upload).toEqual([])
  })
  it(numeDom('rezumatul: 600 m de linie = 2 PV, 8,8 separat, curbele 4 buc; aparatul implicit cu avertisment; pachet draft semnalat'), async () => {
    pregateste(true)
    const m = await monteaza(<CtcGenerareIzolatie cfg={CFG} carte={CARTE} doc={DOC} onClose={() => {}} genereazaPdf={vi.fn()} />)
    expect(m.d.querySelector('select').value).toBe('7')
    expect(m.text()).toContain('Rezumat: 4 procese-verbale')
    const r = [...m.d.querySelectorAll('[data-pv]')].map(x => x.textContent.replace(/\s+/g, ' '))
    expect(r[0]).toContain('500m'); expect(r[1]).toContain('100m'); expect(r[2]).toContain('11,50m'); expect(r[3]).toContain('4 buc')
    expect(m.text()).toContain('seria SER-A')
    expect(m.text()).toContain('implicit')
    expect(m.text()).toContain('stare „draft”')
    expect(m.buton('Generează ciorna').disabled).toBe(false)
  })
  it(numeDom('data lansării după ziua de graniță alege aparatul nou; generarea trimite PV-urile și aparatul ales, ciorna e „încărcat”'), async () => {
    pregateste(true)
    const pdf = vi.fn(async () => ({ blob: { size: 10 }, pagini: 4 }))
    const atasat = vi.fn()
    const m = await monteaza(<CtcGenerareIzolatie cfg={CFG} carte={CARTE} doc={DOC} profile={{ id: 'u1' }} onClose={() => {}} onAtasat={atasat} genereazaPdf={pdf} />)
    await setData(m, 'prima', '2025-07-01')
    for (const [k, v] of [['sefSantier', 'Nume Sef'], ['controlor', 'Nume Controlor']]) {
      const el = m.d.querySelector(`[data-semnatar="${k}"]`)
      const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set
      await m.act(async () => { setter.call(el, v); el.dispatchEvent(new window.Event('input', { bubbles: true })) })
    }
    await m.asteapta()
    expect(m.d.querySelector('[data-aparat]').textContent).toContain('SER-B')
    expect(fals.upload).toEqual([])
    await m.apasa(m.buton('Generează ciorna'))
    const a = pdf.mock.calls[0][0]
    expect(a.pv).toHaveLength(4)
    expect(a.aparat.serie).toBe('SER-B')
    expect(a.tronsonNr).toBe('3')
    expect(a.obiectiv).toBe('Conductă test')
    expect(a.semnatari).toEqual({ sefSantier: 'Nume Sef', controlor: 'Nume Controlor' })
    expect(fals.upload[0]).toMatch(/^carte-2\/generat\/55_pv_izolatie_/)
    expect(fals.update[0].patch).toMatchObject({ status: 'incarcat', nr_pagini: 4, fisier_nume: 'CIORNA_PV_verificare_izolatie_T3.pdf' })
    expect(atasat).toHaveBeenCalledTimes(1)
  })
  it(numeDom('documentul încărcat de un om: oprit, cu motiv'), async () => {
    pregateste(true)
    const m = await monteaza(<CtcGenerareIzolatie cfg={CFG} carte={CARTE} doc={{ ...DOC, status: 'incarcat', fisier_path: 'carte-2/55_1_scan.pdf' }} onClose={() => {}} genereazaPdf={vi.fn()} />)
    expect(m.text()).toContain('Poziția are deja un document încărcat')
    expect(m.buton('Generează ciorna').disabled).toBe(true)
  })
  it(numeDom('tronson fără țevi în pachete: nimic de generat'), async () => {
    pregateste(true)
    fals.tabele.executie_tevi = []
    const m = await monteaza(<CtcGenerareIzolatie cfg={CFG} carte={CARTE} doc={DOC} onClose={() => {}} genereazaPdf={vi.fn()} />)
    expect(m.text()).toContain('nu e nimic de generat')
    expect(m.buton('Generează ciorna').disabled).toBe(true)
  })
})
