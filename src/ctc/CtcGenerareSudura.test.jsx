// Teste de componentă: fereastra „⚙ Generează din ERP” (CtcGenerareSudura.jsx), montată cu react-dom în jsdom, cu un client Supabase FALS (fără rețea).
// Poarta de drept: fără drept de scriere CTC pe carte = buton oprit, nicio încărcare; dreptul necunoscut (eroare) = oprit, cu mesaj (nu „nu ai drept”);
// cu drept: tronsonul propus, rezumatul lipsurilor înainte de generare, ciorna atașată ca „încărcat”; documentul unui om nu se înlocuiește.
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
import CtcGenerareSudura from './CtcGenerareSudura.jsx'

let JSDOM = null
const surse = [import.meta.url, process.env.REDARI_JSDOM_DIR && path.join(process.env.REDARI_JSDOM_DIR, 'package.json')].filter(Boolean)
for (const s of surse) { try { JSDOM = createRequire(s)('jsdom').JSDOM; break } catch { /* următoarea sursă */ } }
const MOTIV_SARIT = 'SĂRIT: lipsește jsdom (nu e dependență a proiectului; rulează cu REDARI_JSDOM_DIR=<dir cu jsdom instalat>)'
if (!JSDOM) console.warn(`[CtcGenerareSudura.test] ${MOTIV_SARIT}`)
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

const CARTE = { id: 2, proiect_id: 5, denumire_obiectiv: 'Conductă test', beneficiar_nume: null, numar_contract: null }
const DOC = { id: 55, carte_id: 2, tronson: 'T3', denumire_document: 'Tabel de execuție a sudurilor', sursa: 'upload', fisier_bucket: 'ctc-documente', referinta_id: null, status: 'lipsa', fisier_path: null }
const pregateste = (drept = true, proiect = true) => {
  fals.rpc = []; fals.update = []; fals.upload = []; fals.remove = []; fals.drept = drept; fals.proiect = proiect; fals.laUpload = null
  fals.tabele = {
    executie_tronsoane: [{ id: 6, cod: 'T2', proiect_id: 5 }, { id: 7, cod: 'T3', proiect_id: 5 }],
    suduri: [{ sudura_id: 101, tronson_id: 7, nr: 1, sufix: '', stare_sudura: 'aprobata', data_sudura: null, poanson_brut: 'AB1' },
      { sudura_id: 102, tronson_id: 7, nr: 2, sufix: '', stare_sudura: 'aprobata', data_sudura: '2026-05-03', poanson_brut: null }],
    ctc_sudura_executii: [], ctc_sudura_sudori: [], ctc_poansoane: [], ctc_proceduri_sudare: [],
  }
}

dom('CtcGenerareSudura — poarta de drept și generarea', () => {
  it(numeDom('fără drept de scriere CTC pe carte: butonul e oprit și nu se încarcă nimic'), async () => {
    pregateste(false)
    const pdf = vi.fn()
    const m = await monteaza(<CtcGenerareSudura carte={CARTE} doc={DOC} tip="tabel_sudura" profile={{ id: 'u1' }} onClose={() => {}} genereazaPdf={pdf} />)
    expect(m.text()).toContain('Nu ai drept de editare în cartea CTC')
    const b = m.buton('Generează ciorna')
    expect(b.disabled).toBe(true)
    await m.apasa(b)
    expect(pdf).not.toHaveBeenCalled()
    expect(fals.upload).toEqual([])
    expect(fals.rpc[0]).toEqual(['fn_ctc_carte_drept', { p_carte: 2, p_scriere: true }])
  })
  it(numeDom('editor CTC fără acces la proiect în Execuție: butonul e oprit (citirea sudurilor ar fi refuzată)'), async () => {
    pregateste(true, false)
    const m = await monteaza(<CtcGenerareSudura carte={CARTE} doc={DOC} tip="tabel_sudura" onClose={() => {}} genereazaPdf={vi.fn()} />)
    expect(m.text()).toContain('acces la proiectul ei în Execuție')
    expect(m.buton('Generează ciorna').disabled).toBe(true)
    expect(fals.rpc).toContainEqual(['fn_executie_proiect_permis', { p_proiect: 5, p_scriere: false }])
  })
  it(numeDom('sub React.StrictMode (montare → demontare → montare) fereastra se încarcă normal'), async () => {
    pregateste(true)
    const m = await monteaza(<React.StrictMode><CtcGenerareSudura carte={CARTE} doc={DOC} tip="tabel_sudura" onClose={() => {}} genereazaPdf={vi.fn()} /></React.StrictMode>)
    expect(m.text()).toContain('2 suduri în document')
    expect(m.buton('Generează ciorna').disabled).toBe(false)
  })
  it(numeDom('fereastra închisă în timpul încărcării: fișierul nou se scoate, rândul NU se scrie, niciun callback'), async () => {
    pregateste(true)
    let elibereaza
    fals.laUpload = () => new Promise(r => { elibereaza = r })
    const atasat = vi.fn()
    const m = await monteaza(<CtcGenerareSudura carte={CARTE} doc={DOC} tip="tabel_sudura" onClose={() => {}} onAtasat={atasat} genereazaPdf={async () => ({ blob: { size: 1 }, pagini: 1 })} />)
    const b = m.buton('Generează ciorna')
    await m.act(async () => { b.dispatchEvent(new window.MouseEvent('click', { bubbles: true })) })
    await m.asteapta()
    expect(fals.upload.length).toBe(1)
    m.demonteaza()
    elibereaza()
    for (let i = 0; i < 50; i++) await Promise.resolve()
    await new Promise(r => setTimeout(r, 0))
    expect(fals.update).toEqual([])
    expect(fals.remove).toEqual(fals.upload)
    expect(atasat).not.toHaveBeenCalled()
  })
  it(numeDom('dreptul care nu se poate verifica = oprit, cu mesajul „nu s-a putut verifica” (nu „nu ai drept”)'), async () => {
    pregateste('eroare')
    const m = await monteaza(<CtcGenerareSudura carte={CARTE} doc={DOC} tip="tabel_sudura" onClose={() => {}} genereazaPdf={vi.fn()} />)
    expect(m.text()).toContain('nu s-a putut verifica')
    expect(m.text()).not.toContain('Nu ai drept')
    expect(m.buton('Generează ciorna').disabled).toBe(true)
  })
  it(numeDom('cu drept: tronsonul propus, rezumatul lipsurilor înainte de generare, ciorna pusă ca „încărcat”'), async () => {
    pregateste(true)
    const pdf = vi.fn(async () => ({ blob: { size: 10 }, pagini: 2 }))
    const atasat = vi.fn()
    const m = await monteaza(<CtcGenerareSudura carte={CARTE} doc={DOC} tip="tabel_sudura" profile={{ id: 'u1' }} onClose={() => {}} onAtasat={atasat} genereazaPdf={pdf} />)
    expect(m.d.querySelector('select').value).toBe('7')
    expect(m.text()).toContain('propus după eticheta poziției')
    expect(m.text()).toContain('2 suduri în document')
    const rand = (k) => m.d.querySelector(`[data-coloana="${k}"]`).textContent
    expect(rand('serii')).toContain('2 / 2 goale')
    expect(rand('serii')).toContain('necitit')
    expect(rand('poanson')).toContain('1 / 2 goale')
    expect(rand('poanson')).toContain('lipsă în ERP')
    expect(fals.upload).toEqual([])   // nimic scris înainte de click
    await m.apasa(m.buton('Generează ciorna'))
    expect(pdf).toHaveBeenCalledTimes(1)
    const a = pdf.mock.calls[0][0]
    expect(a.tip).toBe('tabel_sudura')
    expect(a.antet).toMatchObject({ obiectiv: 'Conductă test', tronson: 'T3', beneficiar: null })
    expect(a.randuri.map(r => [r.indicativ, r.poanson, r.data, r.serii])).toEqual([['T3S1', 'AB1', null, null], ['T3S2', null, '03.05.2026', null]])
    expect(fals.upload.length).toBe(1)
    expect(fals.upload[0]).toMatch(/^carte-2\/generat\/55_tabel_sudura_/)
    expect(fals.update[0].patch).toMatchObject({ status: 'incarcat', verificat_la: null, nr_pagini: 2, fisier_nume: 'CIORNA_Tabel_executie_suduri_T3.pdf' })
    expect(atasat).toHaveBeenCalledTimes(1)
  })
  it(numeDom('poziția cu documentul încărcat de un om: butonul e oprit, cu motivul'), async () => {
    pregateste(true)
    const m = await monteaza(<CtcGenerareSudura carte={CARTE} doc={{ ...DOC, status: 'incarcat', fisier_path: 'carte-2/55_1_scan.pdf' }} tip="buletin_vt" onClose={() => {}} genereazaPdf={vi.fn()} />)
    expect(m.text()).toContain('Poziția are deja un document încărcat')
    expect(m.buton('Generează ciorna').disabled).toBe(true)
  })
  it(numeDom('tronsonul fără suduri în ERP: nu se generează un document gol'), async () => {
    pregateste(true)
    fals.tabele.suduri = []
    const m = await monteaza(<CtcGenerareSudura carte={CARTE} doc={DOC} tip="buletin_vt" onClose={() => {}} genereazaPdf={vi.fn()} />)
    expect(m.text()).toContain('nicio sudură în ERP')
    expect(m.buton('Generează ciorna').disabled).toBe(true)
  })
})
