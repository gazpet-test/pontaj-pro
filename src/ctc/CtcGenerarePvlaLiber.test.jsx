// Teste de componentă: fereastra PVLA cu texte pe rând (CtcGenerarePvlaLiber.jsx: montaj fir conductă / tragere în gaura forată), react-dom în jsdom,
// client Supabase FALS (fără rețea). Lipirea atomică pe 7 câmpuri, blocajele pe rând, ciorna atașată, documentul unui om neînlocuit. Tiparul: CtcGenerarePat.test.jsx.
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
import CtcGenerarePvlaLiber from './CtcGenerarePvlaLiber.jsx'

let JSDOM = null
const surse = [import.meta.url, process.env.REDARI_JSDOM_DIR && path.join(process.env.REDARI_JSDOM_DIR, 'package.json')].filter(Boolean)
for (const s of surse) { try { JSDOM = createRequire(s)('jsdom').JSDOM; break } catch { /* următoarea sursă */ } }
const MOTIV_SARIT = 'SĂRIT: lipsește jsdom (nu e dependență a proiectului; rulează cu REDARI_JSDOM_DIR=<dir cu jsdom instalat>)'
if (!JSDOM) console.warn(`[CtcGenerarePvlaLiber.test] ${MOTIV_SARIT}`)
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
const DOC = { id: 58, carte_id: 2, tronson: 'T3', denumire_document: 'PVLA tragere în gaura forată (FOD)', sursa: 'upload', fisier_bucket: 'ctc-documente', referinta_id: null, status: 'lipsa', fisier_path: null }
const TIP = 'pvla_tragere_foraj'
const pregateste = () => {
  fals.rpc = []; fals.update = []; fals.upload = []; fals.remove = []; fals.drept = true; fals.proiect = true; fals.laUpload = null; fals.intarziere = {}
  fals.tabele = { executie_tronsoane: [{ id: 7, cod: 'T3', proiect_id: 5, km_start_m: 5000, km_end_m: 10000 }, { id: 8, cod: 'T4', proiect_id: 5, km_start_m: 10000, km_end_m: 14000 }] }
}
const scrie = async (m, sel, v) => {
  const el = m.d.querySelector(sel)
  const proto = el.tagName === 'SELECT' ? window.HTMLSelectElement.prototype : el.tagName === 'TEXTAREA' ? window.HTMLTextAreaElement.prototype : window.HTMLInputElement.prototype
  await m.act(async () => { Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, v); el.dispatchEvent(new window.Event(el.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true })) })
  await m.asteapta()
}
const lipeste = async (m, text) => { await scrie(m, '[data-lipire-text]', text); await m.apasa(m.d.querySelector('[data-lipeste]')) }
const L = (...c) => c.join('\t')

dom('CtcGenerarePvlaLiber — rânduri cu texte proprii, rezumat și ciornă', () => {
  it(numeDom('titlul spune tipul; 0 rânduri = generare oprită'), async () => {
    pregateste()
    const m = await monteaza(<CtcGenerarePvlaLiber tip={TIP} carte={CARTE} doc={DOC} onClose={() => {}} genereazaPdf={vi.fn()} />)
    expect(m.text()).toContain('PVLA tragere în gaura forată — din ERP')
    expect(m.text()).toContain('Adaugă rândurile')
    expect(m.buton('Generează ciorna').disabled).toBe(true)
  })
  it(numeDom('lipire cu o linie fără concluzii: nimic adăugat, motivul arătat; după corectare intră toate'), async () => {
    pregateste()
    const m = await monteaza(<CtcGenerarePvlaLiber tip={TIP} carte={CARTE} doc={DOC} onClose={() => {}} genereazaPdf={vi.fn()} />)
    await lipeste(m, [L('D1', 'faza 1; cu virgulă, punct', 'km A', '', 'concluzie 1', 'montarea tubului.', ''), L('D2', 'faza 2', 'km B', 'PL-R', '')].join('\n'))
    expect(m.d.querySelectorAll('[data-rand]')).toHaveLength(1)
    expect(m.d.querySelector('[data-eroare-lipire="2"]').textContent).toContain('concluziile')
    expect(m.buton('Generează ciorna').disabled).toBe(true)
    await lipeste(m, [L('D1', 'faza 1; cu virgulă, punct', 'km A', '', 'concluzie 1', 'montarea tubului.', ''), L('D2', 'faza 2', 'km B', 'PL-R', 'concluzie 2')].join('\n'))
    expect(m.d.querySelectorAll('[data-rand]')).toHaveLength(2)
    expect(m.d.querySelector('[data-rand="0"] [data-camp="faza"]').value).toBe('faza 1; cu virgulă, punct')
    expect(m.d.querySelector('[data-rezumat]').textContent).toContain('2 procese-verbale · 1 cu planșa lor · 1 cu „se poate trece la”')
    expect(m.buton('Generează ciorna').disabled).toBe(false)
  })
  it(numeDom('generarea trimite rândurile în ordine și câmpurile comune; ciorna e „încărcat” cu numele tipului'), async () => {
    pregateste()
    const pdf = vi.fn(async () => ({ blob: { size: 5 }, pagini: 2 }))
    const atasat = vi.fn()
    const m = await monteaza(<CtcGenerarePvlaLiber tip={TIP} carte={CARTE} doc={DOC} profile={{ id: 'u1' }} onClose={() => {}} onAtasat={atasat} genereazaPdf={pdf} />)
    await lipeste(m, [L('D1', 'f1', 'km A', '', 'c1', 's1', '7'), L('D2', 'f2', 'km B', 'PL-R', 'c2')].join('\n'))
    await scrie(m, '[data-comun="proiect"]', 'P-1')
    await scrie(m, '[data-comun="plansa"]', 'PL-C')
    await m.apasa(m.buton('Generează ciorna'))
    const a = pdf.mock.calls[0][0]
    expect(a.randuri.map(r => r.data)).toEqual(['D1', 'D2'])
    expect(a.randuri[0]).toMatchObject({ faza: 'f1', concluzii: 'c1', seTrece: 's1', numar: '7', plansa: '' })
    expect(a).toMatchObject({ tronsonNr: '3', proiect: 'P-1', plansa: 'PL-C', obiectiv: 'Conductă test' })
    expect(fals.upload[0]).toMatch(/^carte-2\/generat\/58_pvla_tragere_foraj_/)
    expect(fals.update[0].patch).toMatchObject({ status: 'incarcat', fisier_nume: 'CIORNA_PVLA_tragere_foraj_T3.pdf' })
    expect(atasat).toHaveBeenCalledTimes(1)
  })
  it(numeDom('măsurarea reală a paginilor: o pagină care nu încape = avertisment cu numărul rândului din tabel; măsurarea primește exact paginile PDF-ului'), async () => {
    pregateste()
    const vazute = []
    const masoara = vi.fn(async (pagini) => { vazute.push(pagini); return pagini.length >= 2 ? [2] : [] })
    const m = await monteaza(<CtcGenerarePvlaLiber tip={TIP} carte={CARTE} doc={DOC} onClose={() => {}} genereazaPdf={vi.fn()} masoara={masoara} />)
    await lipeste(m, [L('D1', 'f1', 'km A', '', 'c1'), L('D2', 'W'.repeat(400), 'km B', '', 'c2')].join('\n'))
    expect(m.d.querySelector('[data-prea-lung]').textContent).toContain('rândurile 2')
    const ultima = vazute.at(-1)
    expect(ultima).toHaveLength(2)
    expect(ultima[1]).toContain('W'.repeat(400))
    expect(ultima[0]).toContain('data-tronson="1">3<')
  })
  it(numeDom('„Planșa comună” nu se mai taie la 80 de caractere: 120 rămân întregi și ajung la PDF; peste 300 = generare oprită cu motiv'), async () => {
    pregateste()
    const pdf = vi.fn(async () => ({ blob: { size: 5 }, pagini: 1 }))
    const m = await monteaza(<CtcGenerarePvlaLiber tip={TIP} carte={CARTE} doc={DOC} profile={{ id: 'u1' }} onClose={() => {}} onAtasat={vi.fn()} genereazaPdf={pdf} />)
    await lipeste(m, L('D1', 'f1', 'km A', '', 'c1'))
    const lunga = 'des. nr. 1413-CF-01-01 si PT + CS CFR ; '.repeat(4).slice(0, 120)
    await scrie(m, '[data-comun="plansa"]', lunga)
    expect(m.d.querySelector('[data-comun="plansa"]').value).toBe(lunga)
    expect(m.d.querySelector('[data-comun="plansa"]').hasAttribute('maxlength')).toBe(false)
    await m.apasa(m.buton('Generează ciorna'))
    expect(pdf.mock.calls[0][0].plansa).toBe(lunga)
    await scrie(m, '[data-comun="plansa"]', 'x'.repeat(301))
    expect(m.d.querySelector('[data-oprit]').textContent).toContain('Planșa comună: planșa are 301 caractere')
  })
  it(numeDom('rând scris de mână fără faza = blocaj pe rând'), async () => {
    pregateste()
    const m = await monteaza(<CtcGenerarePvlaLiber tip={TIP} carte={CARTE} doc={DOC} onClose={() => {}} genereazaPdf={vi.fn()} />)
    await scrie(m, '[data-rand="0"] [data-camp="data"]', 'D1')
    await scrie(m, '[data-rand="0"] [data-camp="identificare"]', 'km A')
    await scrie(m, '[data-rand="0"] [data-camp="concluzii"]', 'c')
    expect(m.d.querySelector('[data-oprit]').textContent).toContain('Rândul 1: lipsește faza')
    expect(m.buton('Generează ciorna').disabled).toBe(true)
  })
  it(numeDom('documentul pus de om nu se înlocuiește; schimbarea tronsonului golește rândurile'), async () => {
    pregateste()
    const m = await monteaza(<CtcGenerarePvlaLiber tip={TIP} carte={CARTE} doc={{ ...DOC, status: 'incarcat', fisier_path: 'carte-2/scan.pdf' }} onClose={() => {}} genereazaPdf={vi.fn()} />)
    await lipeste(m, L('D1', 'f1', 'km A', '', 'c1'))
    expect(m.d.querySelector('[data-oprit]').textContent).toContain('document încărcat')
    await scrie(m, 'select', '8')
    expect(m.d.querySelector('[data-rand="0"] [data-camp="data"]').value).toBe('')
  })
})
