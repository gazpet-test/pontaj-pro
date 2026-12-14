// Teste de componentă: fereastra „PVRC materiale” (CtcGenerarePvrc.jsx), montată cu react-dom în jsdom, cu un client Supabase FALS (fără rețea).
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
import CtcGenerarePvrc from './CtcGenerarePvrc.jsx'

let JSDOM = null
const surse = [import.meta.url, process.env.REDARI_JSDOM_DIR && path.join(process.env.REDARI_JSDOM_DIR, 'package.json')].filter(Boolean)
for (const s of surse) { try { JSDOM = createRequire(s)('jsdom').JSDOM; break } catch { /* următoarea sursă */ } }
const MOTIV_SARIT = 'SĂRIT: lipsește jsdom (nu e dependență a proiectului; rulează cu REDARI_JSDOM_DIR=<dir cu jsdom instalat>)'
if (!JSDOM) console.warn(`[CtcGenerarePvrc.test] ${MOTIV_SARIT}`)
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
  const rerender = async (el) => { await act(async () => { root.render(el) }); await asteapta() }
  return { d, buton, apasa, asteapta, demonteaza, act, rerender, text: () => d.body.textContent }
}

const CARTE = { id: 2, proiect_id: 5, denumire_obiectiv: 'Conductă test' }
const DOC = { id: 77, carte_id: 2, tronson: null, denumire_document: 'PVRC materiale — Curbe', sursa: 'upload', fisier_bucket: 'ctc-documente', referinta_id: null, status: 'lipsa', fisier_path: null }
const pregateste = () => {
  fals.rpc = []; fals.update = []; fals.upload = []; fals.remove = []; fals.drept = true; fals.proiect = true; fals.laUpload = null
  fals.tabele = {
    executie_pachete_lansare: [{ id: 1, proiect_id: 5, tronson_id: 7, status: 'draft' }, { id: 2, proiect_id: 5, tronson_id: 8, status: 'aprobat' }, { id: 3, proiect_id: 6, tronson_id: 9, status: 'aprobat' }],
    executie_tevi: [
      { id: 10, pachet_id: 1, tip_rand: 'curba', dimensiune: '610X8 15 grade', lungime_m: '3' },
      { id: 11, pachet_id: 2, tip_rand: 'curba', dimensiune: '610.00X8.00 15 grade', lungime_m: '3' },
      { id: 12, pachet_id: 2, tip_rand: 'curba', dimensiune: '610X10 30 grade', lungime_m: '3' },
      { id: 13, pachet_id: 3, tip_rand: 'curba', dimensiune: '610X8 45 grade', lungime_m: '3' },
      { id: 14, pachet_id: 1, tip_rand: 'teava', dimensiune: '610X7.1', lungime_m: '12' },
    ],
    ctc_subtraversari: [], ctc_proceduri_sudare: [],
    executie_tronsoane: [{ id: 7, cod: 'T1', proiect_id: 5 }, { id: 8, cod: 'T2', proiect_id: 5 }, { id: 10, cod: 'T3', proiect_id: 5 }],
  }
}

dom('CtcGenerarePvrc — rezumat pe lot și ciornă', () => {
  it(numeDom('curbele întregului proiect (nu ale altui proiect), pe grosime și unghi; ciorna pe poziția generală, CAS cu tronson NULL'), async () => {
    pregateste()
    const pdf = vi.fn(async () => ({ blob: { size: 5 }, pagini: 1 }))
    const atasat = vi.fn()
    const m = await monteaza(<CtcGenerarePvrc carte={CARTE} doc={DOC} profile={{ id: 'u1' }} onClose={() => {}} onAtasat={atasat} genereazaPdf={pdf} />)
    expect(m.text()).toContain('Rezumat: 2 linii de material')
    expect(m.text()).toContain('15 grade = 2 buc')
    expect(m.text()).not.toContain('45 grade')
    expect(m.text()).toContain('stare „draft”')
    expect(m.text()).toContain('Data recepției nu e completată')
    expect(m.text()).toContain('Tronsoane fără niciun pachet de lansare: T3')
    expect(m.text()).toContain('2 din 3 tronsoane')
    expect(fals.upload).toEqual([])
    await m.apasa(m.buton('Generează ciorna'))
    const a = pdf.mock.calls[0][0]
    expect(a.pv.linii).toHaveLength(2)
    expect(a.ctx.obiectiv).toBe('Conductă test')
    expect(fals.upload[0]).toMatch(/^carte-2\/generat\/77_pvrc_materiale_/)
    expect(fals.update[0].patch).toMatchObject({ status: 'incarcat', fisier_nume: 'CIORNA_PVRC_materiale_Curbe.pdf' })
    expect(atasat).toHaveBeenCalledTimes(1)
  })
  it(numeDom('cartea schimbată în timpul atașării: eroarea / reîncărcarea cererii vechi nu ajung la cartea nouă; câmpurile se golesc'), async () => {
    pregateste()
    let elibereaza
    fals.laUpload = () => new Promise(r => { elibereaza = r })
    const atasat = vi.fn()
    const pdf = async () => ({ blob: { size: 5 }, pagini: 1 })
    const m = await monteaza(<CtcGenerarePvrc carte={CARTE} doc={DOC} onClose={() => {}} onAtasat={atasat} genereazaPdf={pdf} />)
    const el = m.d.querySelector('[data-camp="proiectNr"]')
    await m.act(async () => { Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set.call(el, 'P-VECHI'); el.dispatchEvent(new window.Event('input', { bubbles: true })) })
    await m.asteapta()
    const b = m.buton('Generează ciorna')
    await m.act(async () => { b.dispatchEvent(new window.MouseEvent('click', { bubbles: true })) })
    await m.asteapta()
    expect(fals.upload.length).toBe(1)
    await m.rerender(<CtcGenerarePvrc carte={{ ...CARTE, id: 3 }} doc={DOC} onClose={() => {}} onAtasat={atasat} genereazaPdf={pdf} />)
    await m.act(async () => { elibereaza() })
    await m.asteapta()
    expect(fals.update).toEqual([])   // cererea veche se abandonează înaintea scrierii rândului (esteValid)
    expect(fals.remove).toEqual(fals.upload)
    expect(atasat).not.toHaveBeenCalled()
    expect(m.text()).not.toContain('abandonată')
    expect(m.d.querySelector('[data-camp="proiectNr"]').value).toBe('')
  })
  it(numeDom('sursele schimbate între citire și generare: nu se atașează nimic, rezumatul se reface (varianta B)'), async () => {
    pregateste()
    const pdf = vi.fn(async () => {
      fals.tabele.executie_tevi.push({ id: 99, pachet_id: 2, tip_rand: 'curba', dimensiune: '610X8 15 grade', lungime_m: '3' })   // altcineva adaugă o curbă între timp
      return { blob: { size: 5 }, pagini: 1 }
    })
    const atasat = vi.fn()
    const m = await monteaza(<CtcGenerarePvrc carte={CARTE} doc={DOC} onClose={() => {}} onAtasat={atasat} genereazaPdf={pdf} />)
    expect(m.text()).toContain('15 grade = 2 buc')
    await m.apasa(m.buton('Generează ciorna'))
    expect(fals.upload).toEqual([])
    expect(fals.update).toEqual([])
    expect(atasat).not.toHaveBeenCalled()
    expect(m.text()).toContain('Datele lotului s-au schimbat de la citire')
    expect(m.text()).toContain('15 grade = 3 buc')
  })
  it(numeDom('patru rubrici: câmpurile din configurare, limita 30, valorile luate la click, blocate în timpul generării'), async () => {
    pregateste()
    let elibereaza
    const pdf = vi.fn(() => new Promise(r => { elibereaza = () => r({ blob: { size: 5 }, pagini: 1 }) }))
    const m = await monteaza(<CtcGenerarePvrc carte={CARTE} doc={DOC} onClose={() => {}} genereazaPdf={pdf} />)
    const campuri = [...m.d.querySelectorAll('[data-semnatar]')]
    expect(campuri.map(c => c.getAttribute('data-semnatar'))).toEqual(['ctc', 'sefSantier', 'diriginte', 'rte'])
    expect(campuri.map(c => c.placeholder)).toEqual(['CTC', 'ȘEF DE ȘANTIER', 'DIRIGINTE DE ȘANTIER', 'RTE'])
    expect(campuri.every(c => c.maxLength === 30 && c.value === '')).toBe(true)   // fără valori implicite
    const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set
    for (const [k, v] of [['ctc', 'A Ctc'], ['sefSantier', 'B Sef'], ['diriginte', 'C Dir'], ['rte', 'D Rte']]) {
      const el = m.d.querySelector(`[data-semnatar="${k}"]`)
      await m.act(async () => { setter.call(el, v); el.dispatchEvent(new window.Event('input', { bubbles: true })) })
    }
    await m.asteapta()
    const b = m.buton('Generează ciorna')
    await m.act(async () => { b.dispatchEvent(new window.MouseEvent('click', { bubbles: true })) })
    await m.asteapta()
    expect(pdf.mock.calls[0][0].ctx.semnatari).toEqual({ ctc: 'A Ctc', sefSantier: 'B Sef', diriginte: 'C Dir', rte: 'D Rte' })
    expect([...m.d.querySelectorAll('[data-semnatar]')].every(c => c.disabled)).toBe(true)   // blocate cât se generează
    await m.act(async () => { elibereaza() })
    await m.asteapta()
    expect([...m.d.querySelectorAll('[data-semnatar]')].every(c => !c.disabled)).toBe(true)
  })
  it(numeDom('poziția cu document pus de om: oprit, cu motiv'), async () => {
    pregateste()
    const m = await monteaza(<CtcGenerarePvrc carte={CARTE} doc={{ ...DOC, status: 'incarcat', fisier_path: 'carte-2/77_1_scan.pdf' }} onClose={() => {}} genereazaPdf={vi.fn()} />)
    expect(m.text()).toContain('Poziția are deja un document încărcat')
    expect(m.buton('Generează ciorna').disabled).toBe(true)
  })
  it(numeDom('robinete fără linie scrisă: oprit; cu linia scrisă: se poate genera'), async () => {
    pregateste()
    const m = await monteaza(<CtcGenerarePvrc carte={CARTE} doc={{ ...DOC, denumire_document: 'PVRC materiale — Robinete' }} onClose={() => {}} genereazaPdf={vi.fn()} />)
    expect(m.buton('Generează ciorna').disabled).toBe(true)
    const el = m.d.querySelector('[data-camp="linieManuala"]')
    await m.act(async () => { Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set.call(el, 'Robinet test'); el.dispatchEvent(new window.Event('input', { bubbles: true })) })
    await m.asteapta()
    expect(m.buton('Generează ciorna').disabled).toBe(false)
  })
})
