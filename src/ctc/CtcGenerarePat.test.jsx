// Teste de componentă: fereastra „PVLA pat de pământ mărunțit” (CtcGenerarePat.jsx), montată cu react-dom în jsdom, cu un client Supabase FALS (fără rețea).
// Rândurile scrise / lipite, rezumatul (pe fir / pe subtraversări, avertismente), blocajele pe rând, ciorna atașată ca „încărcat”, documentul unui om
// neînlocuit, tronsonul schimbat = tabel golit. Tiparul și clientul fals: CtcGenerareProtectie.test.jsx.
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
import CtcGenerarePat from './CtcGenerarePat.jsx'

let JSDOM = null
const surse = [import.meta.url, process.env.REDARI_JSDOM_DIR && path.join(process.env.REDARI_JSDOM_DIR, 'package.json')].filter(Boolean)
for (const s of surse) { try { JSDOM = createRequire(s)('jsdom').JSDOM; break } catch { /* următoarea sursă */ } }
const MOTIV_SARIT = 'SĂRIT: lipsește jsdom (nu e dependență a proiectului; rulează cu REDARI_JSDOM_DIR=<dir cu jsdom instalat>)'
if (!JSDOM) console.warn(`[CtcGenerarePat.test] ${MOTIV_SARIT}`)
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
const DOC = { id: 57, carte_id: 2, tronson: 'T3', denumire_document: 'PVLA pat de pământ mărunțit', sursa: 'upload', fisier_bucket: 'ctc-documente', referinta_id: null, status: 'lipsa', fisier_path: null }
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

dom('CtcGenerarePat — rânduri, rezumat și ciornă', () => {
  it(numeDom('0 rânduri: butonul de generare oprit; nimic încărcat'), async () => {
    pregateste()
    const m = await monteaza(<CtcGenerarePat carte={CARTE} doc={DOC} onClose={() => {}} genereazaPdf={vi.fn()} />)
    expect(m.text()).toContain('Adaugă rândurile')
    expect(m.buton('Generează ciorna').disabled).toBe(true)
    expect(fals.upload).toEqual([])
  })
  it(numeDom('lipire cu o linie greșită: nimic adăugat, motivul arătat, generarea oprită; după corectare se adaugă tot o dată, fără dubluri'), async () => {
    pregateste()
    const m = await monteaza(<CtcGenerarePat carte={CARTE} doc={DOC} onClose={() => {}} genereazaPdf={vi.fn()} />)
    await lipeste(m, 'D1;km A;fir\nD2;km B;subtraversare;tubul X;5\nD3;km C;altceva')
    expect(m.d.querySelectorAll('[data-rand]')).toHaveLength(1)
    expect(m.d.querySelector('[data-rand="0"] [data-camp="data"]').value).toBe('')
    expect(m.d.querySelector('[data-eroare-lipire="3"]').textContent).toContain('altceva')
    expect(m.d.querySelector('[data-lipire-text]').value).toContain('D3')
    expect(m.buton('Generează ciorna').disabled).toBe(true)
    await lipeste(m, 'D1;km A;fir\nD2;km B;subtraversare;tubul X;5\nD3;km C;fir')
    expect(m.d.querySelectorAll('[data-rand]')).toHaveLength(3)
    expect(m.d.querySelector('[data-lipire-text]').value).toBe('')
    expect(m.d.querySelector('[data-rezumat]').textContent).toContain('3 procese-verbale (2 pe fir, 1 pe subtraversări)')
    expect(m.text()).toContain('Numărul proiectului nu e completat')
    expect(m.buton('Generează ciorna').disabled).toBe(false)
  })
  it(numeDom('un rând cu „subtraversare” aleasă dar necompletat nu e sărit: blocaj cu mesaj; o lipire ulterioară NU îl înlocuiește'), async () => {
    pregateste()
    const m = await monteaza(<CtcGenerarePat carte={CARTE} doc={DOC} onClose={() => {}} genereazaPdf={vi.fn()} />)
    await scrie(m, '[data-rand="0"] [data-camp="fel"]', 'subtraversare')
    expect(m.d.querySelector('[data-oprit]').textContent).toContain('lipsește data')
    expect(m.buton('Generează ciorna').disabled).toBe(true)
    await lipeste(m, 'D1;km A;fir')
    expect(m.d.querySelectorAll('[data-rand]')).toHaveLength(2)
    expect(m.d.querySelector('[data-rand="0"] [data-camp="fel"]').value).toBe('subtraversare')
    expect(m.d.querySelector('[data-oprit]').textContent).toContain('Rândul 1: lipsește data')
  })
  it(numeDom('rând incomplet (fără identificare) = blocaj cu mesaj pe rând; grosime greșită = blocaj'), async () => {
    pregateste()
    const m = await monteaza(<CtcGenerarePat carte={CARTE} doc={DOC} onClose={() => {}} genereazaPdf={vi.fn()} />)
    await scrie(m, '[data-rand="0"] [data-camp="data"]', 'D1')
    expect(m.d.querySelector('[data-eroare-rand="0"]').textContent).toContain('identificarea')
    expect(m.buton('Generează ciorna').disabled).toBe(true)
    await scrie(m, '[data-rand="0"] [data-camp="identificare"]', 'km A')
    expect(m.buton('Generează ciorna').disabled).toBe(false)
    await scrie(m, '[data-comun="grosime"]', 'zece')
    expect(m.d.querySelector('[data-oprit]').textContent).toContain('număr')
    expect(m.buton('Generează ciorna').disabled).toBe(true)
  })
  it(numeDom('generarea trimite rândurile în ordine, câmpurile comune și numele; ciorna e „încărcat” pe poziție'), async () => {
    pregateste()
    const pdf = vi.fn(async () => ({ blob: { size: 5 }, pagini: 2 }))
    const atasat = vi.fn()
    const m = await monteaza(<CtcGenerarePat carte={CARTE} doc={DOC} profile={{ id: 'u1' }} onClose={() => {}} onAtasat={atasat} genereazaPdf={pdf} />)
    await lipeste(m, 'D1\tkm A\tfir\nD2\tkm B\tsubtraversare\ttubul X\t5')
    await scrie(m, '[data-comun="proiect"]', 'P-1')
    await scrie(m, '[data-comun="plansa"]', 'PL-2')
    await scrie(m, '[data-semnatar="controlor"]', 'Nume Controlor')
    await m.apasa(m.buton('Generează ciorna'))
    const a = pdf.mock.calls[0][0]
    expect(a.randuri.map(r => r.data)).toEqual(['D1', 'D2'])
    expect(a.randuri[1]).toMatchObject({ fel: 'subtraversare', obiect: 'tubul X', numar: '5' })
    expect(a).toMatchObject({ tronsonNr: '3', proiect: 'P-1', plansa: 'PL-2', grosime: 10, obiectiv: 'Conductă test' })
    expect(a.semnatari).toEqual({ sefSantier: '', controlor: 'Nume Controlor' })
    expect(fals.upload[0]).toMatch(/^carte-2\/generat\/57_pvla_pat_pamant_/)
    expect(fals.update[0].patch).toMatchObject({ status: 'incarcat', fisier_nume: 'CIORNA_PVLA_pat_pamant_T3.pdf' })
    expect(atasat).toHaveBeenCalledTimes(1)
  })
  it(numeDom('planșa pe rând (al 6-lea câmp la lipire) ajunge la PV-ul ei; gol = planșa comună'), async () => {
    pregateste()
    const pdf = vi.fn(async () => ({ blob: { size: 5 }, pagini: 2 }))
    const m = await monteaza(<CtcGenerarePat carte={CARTE} doc={DOC} profile={{ id: 'u1' }} onClose={() => {}} onAtasat={vi.fn()} genereazaPdf={pdf} />)
    await lipeste(m, 'D1;km A;fir\nD2;km B;subtraversare;tubul X;5;PL-SUB')
    expect(m.d.querySelector('[data-rand="1"] [data-camp="plansa"]').value).toBe('PL-SUB')
    await scrie(m, '[data-comun="plansa"]', 'PL-COMUNA')
    expect(m.d.querySelector('[data-rezumat]').textContent).toContain('1 cu planșa lor')
    await m.apasa(m.buton('Generează ciorna'))
    const a = pdf.mock.calls[0][0]
    expect(a.plansa).toBe('PL-COMUNA')
    expect(a.randuri.map(r => r.plansa)).toEqual(['', 'PL-SUB'])
  })
  it(numeDom('„Planșa comună” și planșa pe rând nu mai au limita de 80 (fără tăiere tăcută); peste 300 = oprit cu motiv'), async () => {
    pregateste()
    const m = await monteaza(<CtcGenerarePat carte={CARTE} doc={DOC} onClose={() => {}} genereazaPdf={vi.fn()} />)
    for (const sel of ['[data-comun="plansa"]', '[data-rand="0"] [data-camp="plansa"]']) expect(m.d.querySelector(sel).hasAttribute('maxlength')).toBe(false)
    await lipeste(m, 'D1;km A;fir')
    await scrie(m, '[data-comun="plansa"]', 'y'.repeat(301))
    expect(m.d.querySelector('[data-oprit]').textContent).toContain('Planșa comună: planșa are 301 caractere')
  })
  it(numeDom('documentul pus de om pe poziție nu se înlocuiește'), async () => {
    pregateste()
    const docOm = { ...DOC, status: 'incarcat', fisier_path: 'carte-2/scan_semnat.pdf' }
    const m = await monteaza(<CtcGenerarePat carte={CARTE} doc={docOm} onClose={() => {}} genereazaPdf={vi.fn()} />)
    await lipeste(m, 'D1;km A;fir')
    expect(m.d.querySelector('[data-oprit]').textContent).toContain('document încărcat')
    expect(m.buton('Generează ciorna').disabled).toBe(true)
  })
  it(numeDom('schimbarea tronsonului golește rândurile scrise pe cel vechi'), async () => {
    pregateste()
    const m = await monteaza(<CtcGenerarePat carte={CARTE} doc={DOC} onClose={() => {}} genereazaPdf={vi.fn()} />)
    await lipeste(m, 'D1;km A;fir\nD2;km B;fir')
    expect(m.d.querySelectorAll('[data-rand]')).toHaveLength(2)
    await scrie(m, 'select', '8')
    expect(m.d.querySelectorAll('[data-rand]')).toHaveLength(1)
    expect(m.d.querySelector('[data-rand="0"] [data-camp="data"]').value).toBe('')
  })
  it(numeDom('fără drept de editare: oprit cu motiv'), async () => {
    pregateste(); fals.drept = false
    const m = await monteaza(<CtcGenerarePat carte={CARTE} doc={DOC} onClose={() => {}} genereazaPdf={vi.fn()} />)
    expect(m.text()).toContain('Nu ai drept de editare')
  })
})
