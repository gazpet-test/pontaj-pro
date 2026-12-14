// Teste de componentă: fereastra „Fișe tăiere țeavă” (CtcFisaTaiere.jsx), react-dom în jsdom. Citirea, PDF-ul, măsurarea și descărcarea sunt INJECTATE
// (fără rețea). Cursele (L24): schimbarea alegerii în timpul citirii, schimbarea intrărilor sau închiderea în timpul generării → nicio descărcare.
// jsdom nu e dependență a proiectului: se caută în node_modules sau în REDARI_JSDOM_DIR. Fără el, suita e SĂRITĂ VIZIBIL.
import React from 'react'
import { afterEach, describe, it, expect, vi } from 'vitest'
import { createRequire } from 'node:module'
import path from 'node:path'

vi.mock('../lib/supabase.js', () => ({ supabase: {} }))
import CtcFisaTaiere from './CtcFisaTaiere.jsx'

let JSDOM = null
const surse = [import.meta.url, process.env.REDARI_JSDOM_DIR && path.join(process.env.REDARI_JSDOM_DIR, 'package.json')].filter(Boolean)
for (const s of surse) { try { JSDOM = createRequire(s)('jsdom').JSDOM; break } catch { /* următoarea sursă */ } }
const MOTIV_SARIT = 'SĂRIT: lipsește jsdom (rulează cu REDARI_JSDOM_DIR=<dir cu jsdom instalat>)'
if (!JSDOM) console.warn(`[CtcFisaTaiere.test] ${MOTIV_SARIT}`)
const dom = JSDOM ? describe : describe.skip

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
  const asteapta = async () => { await act(async () => { for (let i = 0; i < 80; i++) await Promise.resolve() }) }
  await act(async () => { root.render(element) })
  await asteapta()
  let montat = true
  const demonteaza = () => { if (montat) { montat = false; act(() => root.unmount()) } }
  curata.push(() => { demonteaza(); Object.assign(globalThis, vechi) })
  const scrie = async (sel, v) => {
    const el = d.querySelector(sel)
    const proto = el.tagName === 'SELECT' ? j.window.HTMLSelectElement.prototype : el.tagName === 'TEXTAREA' ? j.window.HTMLTextAreaElement.prototype : j.window.HTMLInputElement.prototype
    await act(async () => { Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, v); el.dispatchEvent(new j.window.Event(el.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true })) })
    await asteapta()
  }
  const apasa = async el => { await act(async () => { el.dispatchEvent(new j.window.MouseEvent('click', { bubbles: true })) }); await asteapta() }
  return { d, act, asteapta, demonteaza, scrie, apasa, text: () => d.body.textContent }
}

const CARTE = { id: 2, proiect_id: 5, denumire_obiectiv: 'Obiectiv test' }
const DATE = () => ({
  tronsoane: [{ id: 1, cod: 'T1', ordine: 1 }, { id: 2, cod: 'T2', ordine: 2 }],
  pachete: [{ id: 10, cod_document_full: 'D1', status: 'aprobat', tronson_id: 1 }, { id: 20, cod_document_full: 'D2', status: 'aprobat', tronson_id: 2 }, { id: 30, cod_document_full: 'D3', status: 'draft', tronson_id: 1 }],
  randuri: [
    { id: 1, pachet_id: 10, poz_in_pachet: 1, tip_rand: 'teava', serie_unica: 'SA', lungime_m: '1,6', sudura_cod: 'X1' },
    { id: 2, pachet_id: 10, poz_in_pachet: 2, tip_rand: 'teava', serie_unica: 'SB', lungime_m: '12', sudura_cod: 'X2' },
    { id: 3, pachet_id: 20, poz_in_pachet: 1, tip_rand: 'teava', serie_unica: 'SA', lungime_m: '5', sudura_cod: 'Y1' },
    { id: 4, pachet_id: 30, poz_in_pachet: 1, tip_rand: 'teava', serie_unica: 'SC', lungime_m: '4', sudura_cod: 'Z1' },
  ],
  magazie: new Map([['SA', [{ id: 9, lungime_mm: 12400 }]]]),
  // SB: 12 m pe pachetul aprobat; SC: 4 m pe pachetul draft (stări diferite)
  cititLa: Date.UTC(2026, 11, 14, 10, 0, 0),
})
const props = (extra = {}) => ({ carte: CARTE, onClose: () => {}, citeste: vi.fn(async () => DATE()), genereazaPdf: vi.fn(async () => ({ blob: { size: 1 }, pagini: 1 })),
  masoara: vi.fn(async () => []), descarca: vi.fn(), ...extra })

dom('CtcFisaTaiere — citire, fișe, descărcare', () => {
  it('pe tronson: fișele seriilor cu bucăți pe tronson, cu toate bucățile lor; L din magazie; descărcarea primește fișele bifate și numele fișierului', async () => {
    const p = props()
    const m = await monteaza(<CtcFisaTaiere {...p} />)
    await m.scrie('[data-tronson]', '2')
    expect(m.d.querySelectorAll('[data-fisa]')).toHaveLength(1)
    expect(m.d.querySelector('[data-fisa="SA"]').textContent).toContain('2 · T1, T2')
    expect(m.d.querySelector('[data-fisa="SA"]').textContent).toContain('magazie (1 potrivire vizibilă)')
    expect(m.d.querySelector('[data-fisa="SA"]').textContent).toContain('5,80')   // DEPOZIT = 12,40 − 1,60 − 5,00
    await m.scrie('[data-numar]', '1413/2020')
    await m.apasa(m.d.querySelector('[data-genereaza]'))
    expect(p.genereazaPdf).toHaveBeenCalledTimes(1)
    expect(p.genereazaPdf.mock.calls[0][0]).toMatchObject({ numarLucrare: '1413/2020', obiectiv: 'Obiectiv test' })
    expect(p.genereazaPdf.mock.calls[0][0].fise.map(f => f.serie)).toEqual(['SA'])
    expect(p.descarca).toHaveBeenCalledWith({ size: 1 }, 'CTC_Fise_taiere_T2.pdf')
  })
  it('citire eșuată = eroare vizibilă, nicio fișă', async () => {
    const m = await monteaza(<CtcFisaTaiere {...props({ citeste: vi.fn(async () => { throw new Error('refuzat de server') }) })} />)
    expect(m.d.querySelector('[data-eroare-citire]').textContent).toContain('refuzat de server')
    expect(m.d.querySelector('[data-genereaza]').disabled).toBe(true)
  })
  it('L scris (lipit) are întâietate; lipirea cu o linie greșită nu adaugă nimic și oprește generarea', async () => {
    const m = await monteaza(<CtcFisaTaiere {...props()} />)
    await m.scrie('[data-serie]', 'sb')
    await m.scrie('[data-lipire-text]', 'SB\t12,5\nX\t0')
    await m.apasa(m.d.querySelector('[data-lipeste]'))
    expect(m.d.querySelector('[data-eroare-lipire="2"]')).not.toBe(null)
    expect(m.d.querySelector('[data-oprit]').textContent).toContain('Lipirea lungimilor')
    await m.scrie('[data-lipire-text]', 'SB\t12,5')
    await m.apasa(m.d.querySelector('[data-lipeste]'))
    expect(m.d.querySelector('[data-fisa="SB"]').textContent).toContain('scrisă')
    expect(m.d.querySelector('[data-fisa="SB"]').textContent).toContain('0,50')
  })
  it('două fișe, una devenită blocată: tot PDF-ul așteaptă (nu se scoate tăcut); debifată → generarea pornește doar cu cealaltă', async () => {
    const p = props()
    const m = await monteaza(<CtcFisaTaiere {...p} />)
    await m.scrie('[data-tronson]', '1')
    expect(m.d.querySelectorAll('[data-fisa]')).toHaveLength(3)
    await m.scrie('[data-l="SA"]', '6')
    expect(m.d.querySelector('[data-fisa="SA"]').textContent).toContain('blocată')
    expect(m.d.querySelector('[data-oprit]').textContent).toContain('SA e blocată')
    expect(m.d.querySelector('[data-genereaza]').disabled).toBe(true)
    await m.apasa(m.d.querySelector('[data-bifa="SA"]'))
    expect(m.d.querySelector('[data-genereaza]').disabled).toBe(false)
    await m.apasa(m.d.querySelector('[data-genereaza]'))
    expect(p.genereazaPdf.mock.calls[0][0].fise.map(f => f.serie)).toEqual(['SB', 'SC'])
  })
  it('lipirea păstrează milimetrii: 12,401 rămâne 12.401 mm (nu 12,40); stările pachetelor se arată pe fișă', async () => {
    const m = await monteaza(<CtcFisaTaiere {...props()} />)
    await m.scrie('[data-tronson]', '1')
    await m.scrie('[data-lipire-text]', 'SB	12,401')
    await m.apasa(m.d.querySelector('[data-lipeste]'))
    expect(m.d.querySelector('[data-l="SB"]').value).toBe('12,401')
    expect(m.d.querySelector('[data-fisa="SB"]').textContent).toContain('0,40')   // DEPOZIT 401 mm
    expect(m.d.querySelector('[data-stari-pachete="SA"]').textContent).toContain('aprobat')
    expect(m.d.querySelector('[data-stari-pachete="SC"]').textContent).toContain('draft')
  })
  it('L24: schimbarea L în timpul generării → nicio descărcare, mesaj; închiderea în timpul generării → nicio descărcare', async () => {
    let gata
    const p = props({ genereazaPdf: vi.fn(() => new Promise(r => { gata = r })) })
    const m = await monteaza(<CtcFisaTaiere {...p} />)
    await m.scrie('[data-serie]', 'SA')
    await m.apasa(m.d.querySelector('[data-genereaza]'))
    await m.scrie('[data-l="SA"]', '13')
    await m.act(async () => { gata({ blob: { size: 1 }, pagini: 1 }) }); await m.asteapta()
    expect(p.descarca).not.toHaveBeenCalled()
    expect(m.d.querySelector('[data-eroare]').textContent).toContain('s-au schimbat')
    let gata2
    const p2 = props({ genereazaPdf: vi.fn(() => new Promise(r => { gata2 = r })) })
    const m2 = await monteaza(<CtcFisaTaiere {...p2} />)
    await m2.scrie('[data-serie]', 'SA')
    await m2.apasa(m2.d.querySelector('[data-genereaza]'))
    m2.demonteaza()
    await gata2({ blob: { size: 1 }, pagini: 1 })
    await new Promise(r => setTimeout(r, 0))
    expect(p2.descarca).not.toHaveBeenCalled()
  })
  it('L24: schimbarea bifei sau a numărului lucrării în timpul generării → nicio descărcare', async () => {
    for (const schimba of [async (m) => m.apasa(m.d.querySelector('[data-bifa="SC"]')), async (m) => m.scrie('[data-numar]', 'X')]) {
      let gata
      const p = props({ genereazaPdf: vi.fn(() => new Promise(r => { gata = r })) })
      const m = await monteaza(<CtcFisaTaiere {...p} />)
      await m.scrie('[data-tronson]', '1')
      await m.apasa(m.d.querySelector('[data-genereaza]'))
      await schimba(m)
      await m.act(async () => { gata({ blob: { size: 1 }, pagini: 1 }) }); await m.asteapta()
      expect(p.descarca).not.toHaveBeenCalled()
    }
  })
  it('L24: închiderea ferestrei în timpul citirii → rezultatul întârziat nu se aplică (fără eroare)', async () => {
    let gata
    const citeste = vi.fn(() => new Promise(r => { gata = r }))
    const m = await monteaza(<CtcFisaTaiere {...props({ citeste })} />)
    m.demonteaza()
    await gata(DATE())
    await new Promise(r => setTimeout(r, 0))
    expect(citeste).toHaveBeenCalledTimes(1)
  })
  it('„Recitește” citește din nou și aplică datele noi', async () => {
    const citeste = vi.fn(async () => DATE())
    const m = await monteaza(<CtcFisaTaiere {...props({ citeste })} />)
    await m.scrie('[data-serie]', 'SA')
    const link = [...m.d.querySelectorAll('a')].find(a => a.textContent === 'Recitește')
    await m.apasa(link)
    expect(citeste).toHaveBeenCalledTimes(2)
    expect(m.d.querySelectorAll('[data-fisa]')).toHaveLength(1)
  })
})
