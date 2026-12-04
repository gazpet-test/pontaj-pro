// Teste de componentă pentru re-legarea sudurilor din dosar (IzoDosarRelega, montată și în IzoImportSuduriDosar): componenta reală montată cu react-dom
// în jsdom, cu un client Supabase FALS (RPC-urile înregistrate). Fără rețea, date inventate (doar coduri).
// jsdom nu e dependență a proiectului: se caută în node_modules sau în REDARI_JSDOM_DIR; fără el suita e SĂRITĂ VIZIBIL.
import React from 'react'
import { afterEach, describe, it, expect, vi } from 'vitest'
import { createRequire } from 'node:module'
import path from 'node:path'

const st = vi.hoisted(() => ({ rpc: [], rpcRaspuns: {} }))
vi.mock('./lib/supabase.js', () => ({
  supabase: {
    rpc: (nume, args) => {
      st.rpc.push([nume, args])
      const r = st.rpcRaspuns[nume]
      return Promise.resolve(typeof r === 'function' ? r(args) : r).then(v => ({ status: 200, ...(v ?? { data: null, error: null }) }))
    },
  },
}))
import IzoDosarRelega from './IzoDosarRelega.jsx'
import IzoImportSuduriDosar from './IzoImportSuduriDosar.jsx'

let JSDOM = null
const surse = [import.meta.url, process.env.REDARI_JSDOM_DIR && path.join(process.env.REDARI_JSDOM_DIR, 'package.json')].filter(Boolean)
for (const s of surse) { try { JSDOM = createRequire(s)('jsdom').JSDOM; break } catch { /* următoarea sursă */ } }
const MOTIV_SARIT = 'SĂRIT: lipsește jsdom (nu e dependență a proiectului; rulează cu REDARI_JSDOM_DIR=<dir cu jsdom instalat>)'
if (!JSDOM) console.warn(`[IzoDosarRelega.test] ${MOTIV_SARIT}`)
const dom = JSDOM ? describe : describe.skip

const Z = { teava: 0, bucata: 0, nerezolvata: 0, ambigua: 0, fara_serie: 0 }
const AMP = 'a'.repeat(64)
const PLAN = (o = {}) => ({
  tronson_nr: 5, amprenta: AMP,
  numar: { total: 4, schimbate: 2, neschimbate: 2 },
  inainte: { ...Z, nerezolvata: 3, fara_serie: 1 }, dupa: { ...Z, teava: 1, ambigua: 1, nerezolvata: 1, fara_serie: 1 },
  tranzitii: { 'nerezolvata>teava': 1, 'nerezolvata>ambigua': 1 },
  randuri: [
    { dosar_id: 11, sudura_id: 101, cheie: 'T5S1', rand: 14, serie: '254CA00001', din: { legatura: 'nerezolvata', teava_id: null, bucata_id: null, cod_pachet: null }, in: { legatura: 'teava', teava_id: 9, bucata_id: null, cod_pachet: 'T5S1' } },
    { dosar_id: 12, sudura_id: 102, cheie: 'T5S2', rand: 15, serie: '254CA00004', din: { legatura: 'nerezolvata', teava_id: null, bucata_id: null, cod_pachet: null }, in: { legatura: 'ambigua', teava_id: null, bucata_id: null, cod_pachet: null } }],
  avertismente: [{ cod: 'serie_ambigua_pachete', detaliu: '254CA00004', rand: 15, cheie: 'T5S2', sudura_id: 102 }],
  ...o,
})
const ZERO = () => PLAN({ amprenta: 'b'.repeat(64), numar: { total: 4, schimbate: 0, neschimbate: 4 }, inainte: PLAN().dupa, dupa: PLAN().dupa, tranzitii: {}, randuri: [], avertismente: [] })
const T5 = { id: 55, cod: 'T5' }, T6 = { id: 56, cod: 'T6' }

const curata = []
afterEach(() => { while (curata.length) curata.pop()() })
const tick = (ms = 0) => new Promise(r => setTimeout(r, ms))

async function pregatesteDom() {
  const j = new JSDOM('<!doctype html><div id="r"></div>', { url: 'http://localhost/' })
  j.window.confirm = vi.fn(() => true)
  const vechi = { window: globalThis.window, document: globalThis.document, HTMLElement: globalThis.HTMLElement, Node: globalThis.Node }
  globalThis.window = j.window; globalThis.document = j.window.document
  globalThis.HTMLElement = j.window.HTMLElement; globalThis.Node = j.window.Node
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  const { createRoot } = await import('react-dom/client')
  const { act } = await import('react')
  const root = createRoot(j.window.document.getElementById('r'))
  curata.push(() => { act(() => root.unmount()); Object.assign(globalThis, vechi) })
  const doc = j.window.document, q = sel => doc.querySelector(sel)
  const randeaza = async el => { await act(async () => { root.render(el) }); await act(async () => { await tick(5) }) }
  const click = async sel => { await act(async () => { q(sel).dispatchEvent(new j.window.MouseEvent('click', { bubbles: true })) }); await act(async () => { await tick(5) }) }
  const scrie = async (sel, v) => {
    const el = q(sel)
    const setter = Object.getOwnPropertyDescriptor(j.window.HTMLInputElement.prototype, 'value').set
    await act(async () => { setter.call(el, v); el.dispatchEvent(new j.window.Event('input', { bubbles: true })) })
  }
  return { j, q, doc, act, randeaza, click, scrie }
}
async function monteaza({ rpc = {}, tronson = T5, blocat = false } = {}) {
  st.rpc = []; st.rpcRaspuns = { ...rpc }
  const h = await pregatesteDom()
  h.reda = async (t = tronson, b = blocat) => h.randeaza(<IzoDosarRelega proiectId={1} tronson={t} blocat={b} />)
  await h.reda()
  return h
}
const apeluri = nume => st.rpc.filter(x => x[0] === nume)

dom('IzoDosarRelega — re-legarea la pachetele încărcate după import', () => {
  it('previzualizarea: cere planul tronsonului, arată tipurile acum / după, tranzițiile, rândurile; aplicarea cere motiv și trimite amprenta', async () => {
    const h = await monteaza({ rpc: { fn_izo_dosar_relega_plan: { data: PLAN(), error: null }, fn_izo_dosar_relega: { data: { relegare_id: 31, schimbate: 2, numar: { total: 4, schimbate: 2, neschimbate: 2, tranzitii: PLAN().tranzitii } }, error: null } } })
    expect(h.q('[data-testid="relega-plan"]')).toBe(null)
    await h.click('[data-testid="relega-previzualizeaza"]')
    expect(apeluri('fn_izo_dosar_relega_plan')).toEqual([['fn_izo_dosar_relega_plan', { p_proiect: 1, p_tronson: 55 }]])
    const plan = h.q('[data-testid="relega-plan"]')
    expect(plan.textContent).toContain('2 se schimbă'); expect(plan.textContent).toContain('2 rămân')
    expect([...h.doc.querySelectorAll('[data-testid="relega-tipuri"] tbody tr')].map(r => r.textContent)).toEqual(['țeavă (pachet)01', 'bucată (stoc)00', 'nerezolvată31', 'serie ambiguă01', 'fără serie11'])
    expect([...h.doc.querySelectorAll('[data-testid="relega-tranzitie"]')].map(e => e.textContent)).toEqual(['nerezolvată → serie ambiguă: 1', 'nerezolvată → țeavă (pachet): 1'])
    expect(h.doc.querySelectorAll('[data-testid="relega-rand"]').length).toBe(2)
    expect(plan.textContent).toMatch(/nu se compară km-ul/)
    expect(h.q('[data-testid="relega-departajari"]')).toBe(null)   // (r5) fără departajări în plan: niciun mesaj
    // fără motiv: butonul e oprit și nu trimite nimic
    expect(h.q('[data-testid="relega-aplica"]').disabled).toBe(true)
    await h.scrie('[data-testid="relega-motiv"]', '  pachetele incarcate dupa import  ')
    expect(h.q('[data-testid="relega-aplica"]').disabled).toBe(false)
    await h.click('[data-testid="relega-aplica"]')
    expect(h.j.window.confirm).toHaveBeenCalledTimes(1)
    expect(apeluri('fn_izo_dosar_relega')).toEqual([['fn_izo_dosar_relega', { p_proiect: 1, p_tronson: 55, p_motiv: 'pachetele incarcate dupa import', p_amprenta: AMP }]])
    expect(h.q('[data-testid="relega-rezultat"]').textContent).toMatch(/Re-legate 2 suduri \(înregistrarea #31\)/)
    expect(h.q('[data-testid="relega-plan"]')).toBe(null)
  })

  it('confirmarea refuzată de utilizator nu trimite nimic', async () => {
    const h = await monteaza({ rpc: { fn_izo_dosar_relega_plan: { data: PLAN(), error: null } } })
    await h.click('[data-testid="relega-previzualizeaza"]')
    await h.scrie('[data-testid="relega-motiv"]', 'motiv bun')
    h.j.window.confirm = vi.fn(() => false)
    await h.click('[data-testid="relega-aplica"]')
    expect(apeluri('fn_izo_dosar_relega')).toEqual([])
    expect(h.q('[data-testid="relega-plan"]')).not.toBe(null)
  })

  it('0 schimbări: fără buton de aplicare, mesaj „la zi”', async () => {
    const h = await monteaza({ rpc: { fn_izo_dosar_relega_plan: { data: ZERO(), error: null } } })
    await h.click('[data-testid="relega-previzualizeaza"]')
    expect(h.q('[data-testid="relega-nimic"]').textContent).toMatch(/deja la zi/)
    expect(h.q('[data-testid="relega-aplica"]')).toBe(null)
  })

  it('PT412 cu HTTP 412 (starea s-a schimbat): mesaj de refuz cert, previzualizarea scoasă, nimic de aplicat până la una nouă', async () => {
    const h = await monteaza({ rpc: { fn_izo_dosar_relega_plan: { data: PLAN(), error: null }, fn_izo_dosar_relega: { data: null, error: { code: 'PT412', message: 'izo_dosar: starea tronsonului sau a pachetelor s-a schimbat de la previzualizare; previzualizeaza si confirma din nou' }, status: 412 } } })
    await h.click('[data-testid="relega-previzualizeaza"]')
    await h.scrie('[data-testid="relega-motiv"]', 'motiv bun')
    await h.click('[data-testid="relega-aplica"]')
    expect(h.q('[data-testid="relega-eroare"]').textContent).toMatch(/Nimic nu s-a scris: previzualizează din nou/)
    expect(h.q('[data-testid="relega-plan"]')).toBe(null)
    expect(h.q('[data-testid="relega-rezultat"]')).toBe(null)
  })

  it('răspuns pierdut (fără status / 5xx): NECUNOSCUT, nu „eșec” — îndemn la o previzualizare nouă (L05)', async () => {
    const h = await monteaza({ rpc: { fn_izo_dosar_relega_plan: { data: PLAN(), error: null }, fn_izo_dosar_relega: { data: null, error: { message: 'Failed to fetch' }, status: 0 } } })
    await h.click('[data-testid="relega-previzualizeaza"]')
    await h.scrie('[data-testid="relega-motiv"]', 'motiv bun')
    await h.click('[data-testid="relega-aplica"]')
    expect(h.q('[data-testid="relega-eroare"]').textContent).toMatch(/Nu se știe dacă re-legarea a trecut: previzualizează din nou/)
    // previzualizarea nouă arată starea serverului: 0 schimbări dacă trecuse
    st.rpcRaspuns.fn_izo_dosar_relega_plan = { data: ZERO(), error: null }
    await h.click('[data-testid="relega-previzualizeaza"]')
    expect(h.q('[data-testid="relega-nimic"]')).not.toBe(null)
  })

  it('erorile previzualizării nu par „nimic de schimbat” (L18): drept, formă greșită', async () => {
    const h = await monteaza({ rpc: { fn_izo_dosar_relega_plan: { data: null, error: { code: '42501', message: 'izo_dosar: doar managerul' }, status: 403 } } })
    await h.click('[data-testid="relega-previzualizeaza"]')
    expect(h.doc.body.textContent).toMatch(/Nu ai drept să refaci legăturile/)
    expect(h.q('[data-testid="relega-plan"]')).toBe(null)
    st.rpcRaspuns.fn_izo_dosar_relega_plan = { data: { ...PLAN(), numar: { total: 4, schimbate: 0, neschimbate: 4 } }, error: null }   // numărători incoerente
    await h.click('[data-testid="relega-previzualizeaza"]')
    expect(h.doc.body.textContent).toMatch(/nu are forma așteptată/)
    expect(h.q('[data-testid="relega-plan"]')).toBe(null)
  })

  it('PT409 cu HTTP 409 (pachetele au o modificare în curs): refuz cert „reîncearcă”, nu „necunoscut”', async () => {
    const h = await monteaza({ rpc: { fn_izo_dosar_relega_plan: { data: PLAN(), error: null }, fn_izo_dosar_relega: { data: null, error: { code: 'PT409', message: 'izo_dosar: ocupat: pachetele proiectului au o modificare in curs; nimic scris, reincearca' }, status: 409 } } })
    await h.click('[data-testid="relega-previzualizeaza"]')
    await h.scrie('[data-testid="relega-motiv"]', 'motiv bun')
    await h.click('[data-testid="relega-aplica"]')
    const t = h.q('[data-testid="relega-eroare"]').textContent
    expect(t).toMatch(/modificare în curs\. Nimic nu s-a scris: reîncearcă/)
    expect(t).not.toMatch(/Nu se știe/)
  })

  it('rezultat fără forma contractului = nedovedit (nu „aplicat”)', async () => {
    const h = await monteaza({ rpc: { fn_izo_dosar_relega_plan: { data: PLAN(), error: null }, fn_izo_dosar_relega: { data: { relegare_id: null, schimbate: 2, numar: { total: 4 } }, error: null } } })
    await h.click('[data-testid="relega-previzualizeaza"]')
    await h.scrie('[data-testid="relega-motiv"]', 'motiv bun')
    await h.click('[data-testid="relega-aplica"]')
    expect(h.q('[data-testid="relega-rezultat"]')).toBe(null)
    expect(h.q('[data-testid="relega-eroare"]').textContent).toMatch(/fără forma așteptată/)
  })

  it('L24: un răspuns sosit după schimbarea tronsonului nu se afișează; previzualizarea veche dispare la schimbare', async () => {
    let elibereaza
    const h = await monteaza({ rpc: { fn_izo_dosar_relega_plan: () => new Promise(r => { elibereaza = () => r({ data: PLAN(), error: null }) }) } })
    await h.click('[data-testid="relega-previzualizeaza"]')
    await h.reda(T6)
    await h.act(async () => { elibereaza(); await tick(5) })
    expect(h.q('[data-testid="relega-plan"]')).toBe(null)
    // T6: previzualizare proprie, apoi întoarcerea pe T5 o șterge
    st.rpcRaspuns.fn_izo_dosar_relega_plan = { data: PLAN(), error: null }
    await h.click('[data-testid="relega-previzualizeaza"]')
    expect(apeluri('fn_izo_dosar_relega_plan').at(-1)[1]).toEqual({ p_proiect: 1, p_tronson: 56 })
    expect(h.q('[data-testid="relega-plan"]')).not.toBe(null)
    await h.reda(T5)
    expect(h.q('[data-testid="relega-plan"]')).toBe(null)
  })

  it('(r5) departajările serverului: mesaj VIZIBIL (nu doar în lista pliată) cu câte după cod / după lungime și conflictele; fără ele, niciun mesaj', async () => {
    const dep = PLAN({
      tranzitii: { 'nerezolvata>teava': 2 }, dupa: { ...Z, teava: 2, nerezolvata: 1, fara_serie: 1 },
      randuri: [PLAN().randuri[0], { ...PLAN().randuri[1], in: { legatura: 'teava', teava_id: 10, bucata_id: null, cod_pachet: null } }],
      avertismente: [{ cod: 'departajat_sudura', detaliu: 'T5S1: seria 254CA00001 pe 2 pozitii; aleasa PL-1 pozitia 1 (teava 9) dupa codul sudurii din pachet T5S1', rand: 14, cheie: 'T5S1', sudura_id: 101 },
        { cod: 'departajat_lungime', detaliu: 'T5S2: seria 254CA00004 pe 2 pozitii; aleasa PL-1 pozitia 3 (teava 10) dupa lungime: schema 4.20 m / pozitia 4.200 m (toleranta 0.01 m)', rand: 15, cheie: 'T5S2', sudura_id: 102 },
        { cod: 'serie_ambigua_pachete', detaliu: '254CA00009', rand: 16, cheie: 'T5S3', sudura_id: 103 }, { cod: 'departajare_conflict', detaliu: 'T5S3: …', rand: 16, cheie: 'T5S3', sudura_id: 103 }] })
    const h = await monteaza({ rpc: { fn_izo_dosar_relega_plan: { data: dep, error: null } } })
    await h.click('[data-testid="relega-previzualizeaza"]')
    const m = h.q('[data-testid="relega-departajari"]')
    expect(m).not.toBe(null)
    expect(m.closest('details')).toBe(null)
    expect(m.textContent).toMatch(/2 suduri legate prin departajare .*: 1 după codul sudurii din pachet, 1 după lungime/)
    expect(m.textContent).toMatch(/1 sudură rămâne ambiguă: codul din pachet și lungimea arată poziții diferite/)
  })

  it('blocată cât importul are o aplicare în curs / necunoscută', async () => {
    const h = await monteaza({ blocat: true, rpc: { fn_izo_dosar_relega_plan: { data: PLAN(), error: null } } })
    expect(h.q('[data-testid="relega-previzualizeaza"]').disabled).toBe(true)
    await h.click('[data-testid="relega-previzualizeaza"]')
    expect(apeluri('fn_izo_dosar_relega_plan')).toEqual([])
  })
})

dom('IzoImportSuduriDosar — butonul re-legării doar pentru cine are dreptul de import', () => {
  const TRONSOANE = [{ id: 50, proiect_id: 1, cod: 'T1' }, { id: 51, proiect_id: 1, cod: 'T2' }]
  const monteazaEcran = async (scriere, raspuns = { data: scriere, error: null }) => {
    st.rpc = []; st.rpcRaspuns = { fn_sud_drept: raspuns }
    const h = await pregatesteDom()
    await h.randeaza(<IzoImportSuduriDosar proiectId={1} tronsoane={TRONSOANE} initialTronsonId={51} />)
    return h
  }
  it('MP / owner (fn_sud_drept scriere = true): cardul re-legării pe tronsonul ales', async () => {
    const h = await monteazaEcran(true)
    expect(h.q('[data-testid="relega"]').textContent).toContain('T2')
    expect(apeluri('fn_sud_drept')).toEqual([['fn_sud_drept', { p_proiect: 1, p_nivel: 'scriere' }]])
    expect(apeluri('fn_izo_dosar_relega_plan')).toEqual([])   // nimic cerut până la apăsare
  })
  it('fără drept (sau dreptul neverificat): cardul nu apare', async () => {
    const h = await monteazaEcran(false)
    expect(h.q('[data-testid="relega"]')).toBe(null)
    const h2 = await monteazaEcran(null, { data: null, error: { code: '500', message: 'x' }, status: 500 })
    expect(h2.q('[data-testid="relega"]')).toBe(null)
    expect(h2.doc.body.textContent).toMatch(/Dreptul de import nu s-a putut verifica/)
  })
})
