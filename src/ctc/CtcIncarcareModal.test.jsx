// Teste de componentă: fereastra „⬆ Încarcă” (CtcIncarcareModal.jsx) montată cu react-dom în jsdom. Încărcarea propriu-zisă e a ecranului (onIncarca),
// aici se verifică ce trimite fereastra: ordinea fișierelor (↑ ↓ ✕), alegerea explicită „înlocuiesc” / „adaug pe alt tronson / probă” pe o poziție cu fișier,
// ținta adăugării (poziția goală existentă vs. poziție nouă), eroarea afișată și fereastra care nu se închide cât lucrează.
// jsdom nu e dependență a proiectului: se caută în node_modules sau în REDARI_JSDOM_DIR. Fără el, suita e SĂRITĂ VIZIBIL.
import React from 'react'
import { afterEach, describe, it, expect, vi } from 'vitest'
import { createRequire } from 'node:module'
import path from 'node:path'

// dependențele de browser ale lipirii nu se ating în aceste teste (onIncarca e fals)
vi.mock('./CtcPaginiCarte.jsx', () => ({ incarcaPdfjs: async () => { throw new Error('nu în test') }, randeazaPagina: async () => { throw new Error('nu în test') }, OPTIUNI_PDFJS: {} }))
vi.mock('../CitesteOricePanel.jsx', () => ({ imageToPdf: async (f) => f }))
vi.mock('jspdf', () => ({ default: function JsPdfFals() {} }))
import CtcIncarcareModal from './CtcIncarcareModal.jsx'
import { numeProba } from './ctcUtil.js'

let JSDOM = null
const surse = [import.meta.url, process.env.REDARI_JSDOM_DIR && path.join(process.env.REDARI_JSDOM_DIR, 'package.json')].filter(Boolean)
for (const s of surse) { try { JSDOM = createRequire(s)('jsdom').JSDOM; break } catch { /* următoarea sursă */ } }
const MOTIV_SARIT = 'SĂRIT: lipsește jsdom (nu e dependență a proiectului; rulează cu REDARI_JSDOM_DIR=<dir cu jsdom instalat>)'
if (!JSDOM) console.warn(`[CtcIncarcareModal.test] ${MOTIV_SARIT}`)
const dom = JSDOM ? describe : describe.skip

let curata = []
afterEach(() => { [...curata].reverse().forEach(f => f()); curata = [] })

async function monteaza(props, { strict = false } = {}) {
  const j = new JSDOM('<!doctype html><div id="r"></div>', { pretendToBeVisual: true, url: 'https://erp.local/' })
  const vechi = { window: globalThis.window, document: globalThis.document }
  Object.assign(globalThis, { window: j.window, document: j.window.document })
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  const { createRoot } = await import('react-dom/client')
  const act = React.act || (await import('react-dom/test-utils')).act
  const root = createRoot(j.window.document.getElementById('r'))
  const d = j.window.document
  const asteapta = async () => { await act(async () => { for (let i = 0; i < 50; i++) await Promise.resolve() }) }
  const element = (p) => (strict ? React.createElement(React.StrictMode, null, React.createElement(CtcIncarcareModal, p)) : React.createElement(CtcIncarcareModal, p))
  const randeaza = async (p) => { await act(async () => { root.render(element(p)) }); await asteapta() }
  await randeaza(props)
  curata.push(() => { act(() => root.unmount()); Object.assign(globalThis, vechi) })
  const butoane = () => [...d.querySelectorAll('button')]
  const buton = (text) => butoane().find(b => b.textContent.includes(text))
  const click = async (el) => { await act(async () => { el.dispatchEvent(new j.window.MouseEvent('click', { bubbles: true })) }); await asteapta() }
  const radio = (text) => [...d.querySelectorAll('label')].find(l => l.textContent.includes(text)).querySelector('input')
  const alege = async (el, valoare) => {
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(j.window.HTMLSelectElement.prototype, 'value').set
      setter.call(el, valoare)
      el.dispatchEvent(new j.window.Event('change', { bubbles: true }))
    })
    await asteapta()
  }
  return { d, buton, click, radio, alege, randeaza, asteapta, text: () => d.body.textContent }
}

const pdf = (nume, size = 1000) => ({ name: nume, type: 'application/pdf', size })
const P1 = numeProba('rezistență întreg fir'), P2 = numeProba('etanșeitate')
const CARTE = { id: 2, tronsoane: ['FOD', P1, P2] }
const DOC = { id: 7, carte_id: 2, status: 'incarcat', sursa: 'upload', fisier_bucket: 'ctc-documente', fisier_path: 'carte-2/7_x.pdf', fisier_nume: 'vechi.pdf', denumire_document: 'Diagramă înregistrator', tronson: null, ordine: 400, categorie: 'Probe presiune' }

dom('CtcIncarcareModal', () => {
  it('poziție GOALĂ, mai multe fișiere: ↑ ↓ ✕ schimbă ordinea trimisă; „înlocuiește” implicit (nu e nimic de înlocuit)', async () => {
    const cereri = []
    const m = await monteaza({ carte: CARTE, doc: { ...DOC, status: 'lipsa', fisier_path: null }, docs: [], fisiere: [pdf('a.pdf'), pdf('b.pdf'), pdf('c.pdf')], onIncarca: async (o) => { cereri.push(o) }, onClose: () => {} })
    expect(m.text()).toContain('Se lipesc într-un singur PDF')
    expect(m.text()).not.toContain('Ce faci cu')
    const sus = [...m.d.querySelectorAll('button[title="Mai sus în document"]')]
    await m.click(sus[2])                                    // c urcă: a, c, b
    const scoate = [...m.d.querySelectorAll('button[title="Scoate din listă"]')]
    await m.click(scoate[0])                                 // fără a: c, b
    await m.click(m.buton('⬆ Încarcă'))
    expect(cereri).toHaveLength(1)
    expect(cereri[0].fisiere.map(f => f.name)).toEqual(['c.pdf', 'b.pdf'])
    expect(cereri[0]).toMatchObject({ mod: 'inlocuieste', unitate: null })
  })
  it('poziție CU fișier: nimic nu pleacă până nu alegi; „adaug” cere unitatea și o trimite', async () => {
    const cereri = []
    const m = await monteaza({ carte: CARTE, doc: DOC, docs: [DOC], fisiere: [pdf('nou.pdf')], onIncarca: async (o) => { cereri.push(o) }, onClose: () => {} })
    expect(m.text()).toContain('Poziția are deja fișierul vechi.pdf')
    const principal = () => [...m.d.querySelectorAll('button')].pop()
    expect(principal().disabled).toBe(true)
    await m.click(m.radio('ca document separat'))
    expect(principal().disabled).toBe(true)                  // fără unitate aleasă
    await m.alege(m.d.querySelector('select'), P2)
    expect(m.text()).toContain('Se creează poziția „Diagramă înregistrator” pe etanșeitate')
    await m.click(principal())
    expect(cereri).toEqual([expect.objectContaining({ mod: 'adauga', unitate: P2 })])
  })
  it('„adaug” pe o unitate unde poziția cu aceeași denumire e goală → fereastra spune că se încarcă pe ea', async () => {
    const goala = { ...DOC, id: 31, tronson: P1, status: 'lipsa', fisier_path: null, ordine: 2400 }
    const m = await monteaza({ carte: CARTE, doc: DOC, docs: [DOC, goala], fisiere: [pdf('nou.pdf')], onIncarca: async () => {}, onClose: () => {} })
    await m.click(m.radio('ca document separat'))
    await m.alege(m.d.querySelector('select'), P1)
    expect(m.text()).toContain('Se încarcă pe poziția goală')
  })
  it('„înlocuiesc” trimite mod inlocuieste; eroarea rămâne în fereastră; cât lucrează nu se închide', async () => {
    let termina, inchideri = 0
    const m = await monteaza({ carte: CARTE, doc: DOC, docs: [DOC], fisiere: [pdf('nou.pdf')], onIncarca: () => new Promise((_, rej) => { termina = rej }), onClose: () => { inchideri++ } })
    await m.click(m.radio('Înlocuiesc'))
    await m.click(m.buton('⬆ Înlocuiește'))
    expect(m.text()).toContain('Se pregătește')
    await m.click(m.buton('Anulează'))
    expect(inchideri).toBe(0)
    termina(new Error(MESAJ))
    await m.asteapta()
    expect(m.text()).toContain(MESAJ)
    await m.click(m.buton('Anulează'))
    expect(inchideri).toBe(1)
  })
  it('poziția s-a schimbat între timp (alt fișier pe ea) → alegerea se cere din nou', async () => {
    const p = { carte: CARTE, doc: DOC, docs: [DOC], fisiere: [pdf('nou.pdf')], onIncarca: async () => {}, onClose: () => {} }
    const m = await monteaza(p)
    await m.click(m.radio('Înlocuiesc'))
    expect([...m.d.querySelectorAll('button')].pop().disabled).toBe(false)
    await m.randeaza({ ...p, doc: { ...DOC, fisier_path: 'carte-2/7_altul.pdf', fisier_nume: 'altul.pdf' } })
    expect(m.text()).toContain('s-a schimbat între timp')
    expect([...m.d.querySelectorAll('button')].pop().disabled).toBe(true)
  })
  it('în React.StrictMode (ca în aplicație) fereastra rămâne validă: cererea pleacă cu esteValid() adevărat, iar eroarea se afișează', async () => {
    const valid = []
    const m = await monteaza({ carte: CARTE, doc: { ...DOC, status: 'lipsa', fisier_path: null }, docs: [], fisiere: [pdf('a.pdf'), pdf('b.pdf')],
      onIncarca: async (o) => { valid.push(o.esteValid()); throw new Error(MESAJ) }, onClose: () => {} }, { strict: true })
    await m.click(m.buton('⬆ Încarcă'))
    expect(valid).toEqual([true])
    expect(m.text()).toContain(MESAJ)
    expect(m.text()).not.toContain('Se pregătește')
  })
  it('cartea fără alte tronsoane / probe: „adaug” e oprit, cu explicația', async () => {
    const m = await monteaza({ carte: { id: 2, tronsoane: [] }, doc: DOC, docs: [DOC], fisiere: [pdf('nou.pdf')], onIncarca: async () => {}, onClose: () => {} })
    expect(m.radio('ca document separat').disabled).toBe(true)
    expect(m.text()).toContain('adaugă-le întâi')
  })
})
const MESAJ = 'Conexiunea la server s-a întrerupt'
