// Teste de componentă pentru IzoImportSuduriDosar (Izometrie → Import suduri din dosar): componenta reală montată cu react-dom în jsdom, cu un client
// Supabase FALS (RPC-urile înregistrate) și un cititor de fișier injectat (fără Excel real). Fără rețea, date inventate (doar coduri).
// jsdom nu e dependență a proiectului: se caută în node_modules sau în REDARI_JSDOM_DIR; fără el suita e SĂRITĂ VIZIBIL.
import React from 'react'
import { afterEach, describe, it, expect, vi } from 'vitest'
import { createRequire } from 'node:module'
import path from 'node:path'
import { createHash } from 'node:crypto'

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
import IzoImportSuduriDosar from './IzoImportSuduriDosar.jsx'

let JSDOM = null
const surse = [import.meta.url, process.env.REDARI_JSDOM_DIR && path.join(process.env.REDARI_JSDOM_DIR, 'package.json')].filter(Boolean)
for (const s of surse) { try { JSDOM = createRequire(s)('jsdom').JSDOM; break } catch { /* următoarea sursă */ } }
const MOTIV_SARIT = 'SĂRIT: lipsește jsdom (nu e dependență a proiectului; rulează cu REDARI_JSDOM_DIR=<dir cu jsdom instalat>)'
if (!JSDOM) console.warn(`[IzoImportSuduriDosar.test] ${MOTIV_SARIT}`)
const dom = JSDOM ? describe : describe.skip

const TRONSOANE = [{ id: 50, proiect_id: 1, cod: 'T1' }, { id: 51, proiect_id: 1, cod: 'T2' }]
const SHA = 'c'.repeat(64)
// citirea injectată: o foaie internă cu 3 suduri (una R) + un racord T2
const CITIRE = () => ({ format: 'centralizator_intern', fisier: 'schema.xlsx', foaie: 'Centralizator', tronson_text: 'T1', probleme: [], sarite: [], randuri: [
  { rand: 5, indicativ: 'T1S108', serie: '254CA00001', sarja: 'SA00001', lungime_m: 12.37, poanson: 'P1', km_m: null, data_sudura: null },
  { rand: 6, indicativ: 'T1S107', serie: '254CA00002', sarja: 'SA00001', lungime_m: 12.33, poanson: 'P2', km_m: null, data_sudura: null },
  { rand: 7, indicativ: 'T1S78R', serie: null, sarja: 'SA00002', lungime_m: 12.3, poanson: 'P3', km_m: null, data_sudura: null },
  { rand: 8, indicativ: 'T2S223', serie: '254CA00004', sarja: 'SA00002', lungime_m: 12.34, poanson: null, km_m: null, data_sudura: null }] })
const AMP = 'a'.repeat(64), AMP2 = 'b'.repeat(64)
const PLAN = (aplicabil = true, amprenta = AMP) => ({ aplicabil, amprenta, tronson_nr: 1, blocante: aplicabil ? [] : [{ cod: 'exista_din_teren', rand: 5, detaliu: 'T1S108' }],
  avertismente: [{ cod: 'racord_alt_tronson', rand: 8, detaliu: 'T2S223' }, { cod: 'km_diferit_pachet', rand: 6, detaliu: 'T1S107: km schema 62.01 m / pachet 61 m (toleranta 1.00 m)' }],
  numar: { total: 3, adaugate: 3, modificate: 0, neschimbate: 0, disparute: 0, nerezolvate: 1, racorduri: 1, blocante: aplicabil ? 0 : 1 },
  // km_m = km-ul din schemă (doar comparat), poz_km_m = km-ul țevii din pachet (singurul stocat); T1S107: 62.01 / 61 = peste toleranță (avertisment)
  // remediere = numărul remedierii (spec v1.3 D1; contractul r7): 0 / 1 = R / 2.. = R2…
  randuri: [{ rand: 5, indicativ: 'T1S108', cheie: 'T1S108', nr: 108, sufix: '', refacuta: false, remediere: 0, serie: '254CA00001', legatura: 'teava', teava_id: 9, bucata_id: null, cod_pachet: 'T1S108', km_m: 48.97, poz_km_m: 48, operatie: 'adaugata', schimbari: [] },
    { rand: 6, indicativ: 'T1S107', cheie: 'T1S107', nr: 107, sufix: '', refacuta: false, remediere: 0, serie: '254CA00002', legatura: 'teava', teava_id: 10, bucata_id: null, cod_pachet: 'T1S999', km_m: 62.01, poz_km_m: 61, operatie: 'adaugata', schimbari: [] },
    { rand: 7, indicativ: 'T1S78R', cheie: 'T1S78', nr: 78, sufix: '', refacuta: true, remediere: 1, serie: null, legatura: 'fara_serie', teava_id: null, bucata_id: null, cod_pachet: null, km_m: null, poz_km_m: null, operatie: 'adaugata', schimbari: [] }],
  disparute: [] })

const curata = []
afterEach(() => { while (curata.length) curata.pop()() })
const tick = (ms = 0) => new Promise(r => setTimeout(r, ms))

async function monteaza({ scriere = true, rpc = {}, citire = CITIRE(), sha = SHA, depozit, cititorReal = false, cititor = null } = {}) {
  st.rpc = []; st.rpcRaspuns = { fn_sud_drept: { data: scriere, error: null }, ...rpc }
  const j = new JSDOM('<!doctype html><div id="r"></div>', { url: 'http://localhost/' })   // cu origine: sessionStorage există (depozitul cererii)
  j.window.confirm = vi.fn(() => true)
  // (navigator e doar-citire în Node: nu se atinge)
  const vechi = { window: globalThis.window, document: globalThis.document, HTMLElement: globalThis.HTMLElement, Node: globalThis.Node }
  globalThis.window = j.window; globalThis.document = j.window.document
  globalThis.HTMLElement = j.window.HTMLElement; globalThis.Node = j.window.Node
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  const { createRoot } = await import('react-dom/client')
  const { act } = await import('react')
  const h = { root: createRoot(j.window.document.getElementById('r')) }
  const { citesteFisierXlsx } = await import('./IzoImportSuduriDosar.jsx')
  // cititorul: injectat (citire dată) sau cel REAL al ecranului (xlsx-js-style pe octeții fișierului)
  // (`cititor` = cititor injectat pe nume de fișier, pentru testele cu mai multe fișiere)
  const citesteFisier = vi.fn(cititor || (cititorReal ? citesteFisierXlsx : async f => ({ fisier_sha256: sha, citire: { ...citire, fisier: f.name } })))
  const garda = { f: null }
  const randeaza = async () => { await act(async () => { h.root.render(<IzoImportSuduriDosar proiectId={1} tronsoane={TRONSOANE} initialTronsonId={50} citesteFisier={citesteFisier} onGarda={f => { garda.f = f }} {...(depozit ? { depozit } : {})} />) }); await act(async () => { await tick(5) }) }
  await randeaza()
  // demontare + montare din nou în ACEEAȘI fereastră (același sessionStorage): ca schimbarea filei în Izometrie și revenirea
  const remonteaza = async () => { await act(async () => { h.root.unmount() }); h.root = createRoot(j.window.document.getElementById('r')); await randeaza() }
  curata.push(() => { act(() => h.root.unmount()); Object.assign(globalThis, vechi) })
  const doc = j.window.document
  const q = sel => doc.querySelector(sel)
  const alegeFisier = async (nume = 'schema.xlsx', continut = 'x') => {
    const input = q('[data-testid="dosar-fisier"]')
    const fals = new j.window.File([continut], nume)
    // File-ul din jsdom nu are arrayBuffer(): i-l dăm din conținut (browserul îl are nativ)
    if (typeof fals.arrayBuffer !== 'function') fals.arrayBuffer = async () => (continut instanceof ArrayBuffer ? continut : new TextEncoder().encode(String(continut)).buffer)
    Object.defineProperty(input, 'files', { value: [fals], configurable: true })
    await act(async () => { input.dispatchEvent(new j.window.Event('change', { bubbles: true })) })
    await act(async () => { await tick(5) })
  }
  // mai multe fișiere deodată, în câmpul dat (principal = înlocuiește lista; „încă un fișier” = adaugă la final)
  const alegeFisiere = async (nume, testid = 'dosar-fisier') => {
    const input = q(`[data-testid="${testid}"]`)
    const fs = nume.map(n => new j.window.File(['x'], n))
    Object.defineProperty(input, 'files', { value: fs, configurable: true })
    await act(async () => { input.dispatchEvent(new j.window.Event('change', { bubbles: true })) })
    await act(async () => { await tick(20) })
  }
  const click = async sel => { await act(async () => { q(sel).dispatchEvent(new j.window.MouseEvent('click', { bubbles: true })) }); await act(async () => { await tick(5) }) }
  const scrie = async (sel, text) => {
    const el = q(sel)
    const setter = Object.getOwnPropertyDescriptor(j.window.HTMLInputElement.prototype, 'value').set
    await act(async () => { setter.call(el, text); el.dispatchEvent(new j.window.Event('input', { bubbles: true })) })
  }
  return { doc, q, alegeFisier, alegeFisiere, click, scrie, text: () => doc.body.textContent, confirm: j.window.confirm, citesteFisier, remonteaza, garda, storage: j.window.sessionStorage }
}

dom('IzoImportSuduriDosar', () => {
  it('citește fișierul, arată previzualizarea locală (3 suduri, 1 refacere, 1 racord, 1 fără serie) și cere serverul doar la buton', async () => {
    const m = await monteaza()
    expect(st.rpc).toEqual([['fn_sud_drept', { p_proiect: 1, p_nivel: 'scriere' }]])
    await m.alegeFisier()
    expect(m.citesteFisier).toHaveBeenCalledTimes(1)
    const local = m.q('[data-testid="dosar-local"]').textContent
    expect(local).toMatch(/3 suduri/); expect(local).toMatch(/1 refaceri/); expect(local).toMatch(/0 cu R2… \(le decide serverul\)/); expect(local).toMatch(/1 racorduri/); expect(local).toMatch(/1 fără serie/); expect(local).toMatch(/poate merge la server/)
    expect(st.rpc.filter(([n]) => n === 'fn_izo_dosar_plan')).toHaveLength(0)
    expect(m.q('[data-testid="dosar-plan"]')).toBe(null)
  })

  it('tronsonul ales ≠ tronsonul din fișier = blocant local; butonul de server e dezactivat', async () => {
    const m = await monteaza()
    await m.alegeFisier()
    const sel = m.q('[data-testid="dosar-tronson"]')
    const { act } = await import('react')
    await act(async () => { sel.value = '51'; sel.dispatchEvent(new m.doc.defaultView.Event('change', { bubbles: true })) })
    expect(m.q('[data-testid="dosar-local"]').textContent).toMatch(/tronson_fisier_diferit/)
    expect(m.q('[data-testid="dosar-previzualizeaza"]').disabled).toBe(true)
  })

  it('previzualizarea pe server trimite payload-ul contractului, apoi aplicarea trimite ACEEAȘI cheie la reîncercare după o eroare de rețea', async () => {
    let apeluri = 0
    const m = await monteaza({ rpc: {
      fn_izo_dosar_plan: { data: PLAN(), error: null },
      fn_izo_dosar_aplica: () => { apeluri++; return apeluri === 1 ? { data: null, error: { message: 'Failed to fetch' }, status: 0 } : { data: { import_id: 7, duplicat: false, numar: { total: 3, adaugate: 3, modificate: 0, neschimbate: 0, disparute: 0 } }, error: null } },
    } })
    await m.alegeFisier()
    await m.click('[data-testid="dosar-previzualizeaza"]')
    const plan = st.rpc.find(([n]) => n === 'fn_izo_dosar_plan')
    expect(plan[1].p_proiect).toBe(1); expect(plan[1].p_tronson).toBe(50)
    expect(plan[1].p_payload).toMatchObject({ format: 'centralizator_intern', fisier: 'schema.xlsx', foaie: 'Centralizator', fisier_sha256: SHA, tronson_text: 'T1' })
    expect(plan[1].p_payload.randuri).toHaveLength(4)
    expect(plan[1].p_payload.randuri[2]).toEqual({ rand: 7, indicativ: 'T1S78R', serie: null, sarja: 'SA00002', lungime_m: 12.3, poanson: 'P3', km_m: null, data_sudura: null })
    const t = m.q('[data-testid="dosar-plan"]').textContent
    expect(t).toMatch(/3 noi/); expect(t).toMatch(/1 nereconciliate/); expect(t).toMatch(/pachet: T1S999/); expect(t).toMatch(/aplicabil/)
    // un singur km pe sudură: coloanele „Km schemă” / „Km pachet” (poz_km_m), avertismentul km_diferit_pachet vizibil (toate avertismentele), nota că km-ul nu se salvează
    expect(t).toMatch(/Km schemă/); expect(t).toMatch(/Km pachet/); expect(t).toMatch(/2 avertismente ale serverului/)
    expect(t).toMatch(/km_diferit_pachet \(rândul 6\): T1S107: km schema 62\.01 m \/ pachet 61 m \(toleranta 1\.00 m\)/)
    // lista avertismentelor e completă (toate, nu plafonul tabelului) și conține și racordul
    expect([...m.doc.querySelectorAll('[data-testid="dosar-plan"] details')].some(d => /2 avertismente ale serverului/.test(d.textContent) && /racord_alt_tronson/.test(d.textContent) && /km_diferit_pachet/.test(d.textContent))).toBe(true)
    const celule = [...m.doc.querySelectorAll('[data-testid="dosar-plan"] tbody tr')].map(tr => [...tr.querySelectorAll('td')].slice(7, 9).map(td => td.textContent))
    expect(celule).toEqual([['48.97', '48'], ['62.01', '61'], ['—', '—']])
    // coloana „R” = eticheta remedierii din `remediere` (nu din refacuta): '', '', 'R'
    expect([...m.doc.querySelectorAll('[data-testid="dosar-plan"] tbody tr')].map(tr => tr.querySelectorAll('td')[3].textContent)).toEqual(['', '', 'R'])
    expect(m.q('[data-testid="dosar-km-nota"]').textContent).toMatch(/nu se salvează/)
    // fără motiv butonul e dezactivat
    expect(m.q('[data-testid="dosar-aplica"]').disabled).toBe(true)
    await m.scrie('[data-testid="dosar-motiv"]', 'schema la zi rev.2')
    expect(m.q('[data-testid="dosar-aplica"]').disabled).toBe(false)
    await m.click('[data-testid="dosar-aplica"]')
    expect(m.confirm).toHaveBeenCalledTimes(1)
    const a1 = st.rpc.filter(([n]) => n === 'fn_izo_dosar_aplica')
    expect(a1).toHaveLength(1)
    expect(a1[0][1].p_motiv).toBe('schema la zi rev.2'); expect(a1[0][1].p_import_id).toMatch(/^[0-9a-f-]{36}$|^imp-/)
    expect(a1[0][1].p_amprenta).toBe(AMP)   // L03: amprenta planului confirmat, trimisă neschimbată
    expect(m.q('[data-testid="dosar-plan"]').textContent).toMatch(/Nu se știe dacă importul a trecut/)
    expect(m.q('[data-testid="dosar-aplica"]').textContent).toMatch(/Reîncearcă \(aceeași cerere\)/)
    await m.click('[data-testid="dosar-aplica"]')
    const a2 = st.rpc.filter(([n]) => n === 'fn_izo_dosar_aplica')
    expect(a2).toHaveLength(2)
    expect(a2[1][1].p_import_id).toBe(a1[0][1].p_import_id)   // L05: aceeași cheie
    expect(a2[1][1].p_amprenta).toBe(AMP)                     // și aceeași amprentă (identitatea cererii)
    expect(m.q('[data-testid="dosar-plan"]').textContent).toMatch(/Import aplicat: 3 noi/)
    expect(m.q('[data-testid="dosar-aplica"]').disabled).toBe(true)
  })

  it('confirmarea veche (40001): planul afișat dispare cu mesajul la previzualizare, cheia e consumată; previzualizarea nouă aduce altă amprentă și altă cheie', async () => {
    let planuri = 0
    const m = await monteaza({ rpc: {
      fn_izo_dosar_plan: () => { planuri++; return { data: PLAN(true, planuri === 1 ? AMP : AMP2), error: null } },
      fn_izo_dosar_aplica: args => args.p_amprenta === AMP
        ? { data: null, error: { code: '40001', message: 'izo_dosar: starea tronsonului s-a schimbat de la previzualizare' }, status: 400 }
        : { data: { import_id: 8, duplicat: false, numar: { total: 3, adaugate: 3, modificate: 0, neschimbate: 0, disparute: 0 } }, error: null },
    } })
    await m.alegeFisier()
    await m.click('[data-testid="dosar-previzualizeaza"]')
    expect(m.q('[data-testid="dosar-plan"]').textContent).toMatch(/starea aaaaaaaa/)
    await m.scrie('[data-testid="dosar-motiv"]', 'schema la zi rev.3')
    await m.click('[data-testid="dosar-aplica"]')
    const a1 = st.rpc.filter(([n]) => n === 'fn_izo_dosar_aplica')
    expect(a1).toHaveLength(1); expect(a1[0][1].p_amprenta).toBe(AMP)
    expect(m.q('[data-testid="dosar-plan"]')).toBeNull()                       // planul vechi nu mai e afișat
    expect(m.text()).toMatch(/Starea tronsonului s-a schimbat de la previzualizare/)
    expect(m.text()).not.toMatch(/Reîncearcă/)                                   // 40001 e cert: nu e retry cu aceeași cheie
    await m.click('[data-testid="dosar-previzualizeaza"]')
    expect(m.q('[data-testid="dosar-plan"]').textContent).toMatch(/starea bbbbbbbb/)
    await m.click('[data-testid="dosar-aplica"]')
    const a2 = st.rpc.filter(([n]) => n === 'fn_izo_dosar_aplica')
    expect(a2).toHaveLength(2); expect(a2[1][1].p_amprenta).toBe(AMP2)
    expect(a2[1][1].p_import_id).not.toBe(a1[0][1].p_import_id)                 // intenție nouă = cheie nouă
    expect(m.q('[data-testid="dosar-plan"]').textContent).toMatch(/Import aplicat: 3 noi/)
  })

  it('planul fără amprentă sau fără numărători (server vechi / răspuns parțial) nu se acceptă: eroare de formă, fără buton de aplicare', async () => {
    const p = PLAN(); delete p.amprenta
    const m = await monteaza({ rpc: { fn_izo_dosar_plan: { data: p, error: null } } })
    await m.alegeFisier()
    await m.click('[data-testid="dosar-previzualizeaza"]')
    expect(m.text()).toMatch(/nu are forma așteptată/)
    expect(m.q('[data-testid="dosar-aplica"]')).toBeNull()
    const p2 = PLAN(); delete p2.numar
    st.rpcRaspuns.fn_izo_dosar_plan = { data: p2, error: null }
    await m.click('[data-testid="dosar-previzualizeaza"]')
    expect(m.text()).toMatch(/nu are forma așteptată/); expect(m.q('[data-testid="dosar-plan"]')).toBeNull()
    // o valoare enumerată străină („__proto__” ca operație / legătură) = tot formă refuzată: afișarea nu ajunge să cadă
    const p3 = PLAN(); p3.randuri[0] = { ...p3.randuri[0], operatie: '__proto__', legatura: '__proto__' }
    st.rpcRaspuns.fn_izo_dosar_plan = { data: p3, error: null }
    await m.click('[data-testid="dosar-previzualizeaza"]')
    expect(m.text()).toMatch(/nu are forma așteptată/); expect(m.q('[data-testid="dosar-plan"]')).toBeNull()
    // serverul VECHI (fără câmpul poz_km_m al contractului r4) nu trece ca „poziție necunoscută”: formă refuzată, fără plan, fără buton și fără apel de aplicare
    // (Jakarinos r16); la fel poz_km_m zecimal sau text; `null` explicit și 0 sunt legitime
    const p4 = PLAN(); p4.randuri[1] = { ...p4.randuri[1] }; delete p4.randuri[1].poz_km_m
    st.rpcRaspuns.fn_izo_dosar_plan = { data: p4, error: null }
    await m.click('[data-testid="dosar-previzualizeaza"]')
    expect(m.text()).toMatch(/nu are forma așteptată/); expect(m.q('[data-testid="dosar-plan"]')).toBeNull(); expect(m.q('[data-testid="dosar-aplica"]')).toBeNull()
    for (const rau of [48.5, '48']) {
      const p5 = PLAN(); p5.randuri[0] = { ...p5.randuri[0], poz_km_m: rau }
      st.rpcRaspuns.fn_izo_dosar_plan = { data: p5, error: null }
      await m.click('[data-testid="dosar-previzualizeaza"]')
      expect(m.text()).toMatch(/nu are forma așteptată/); expect(m.q('[data-testid="dosar-plan"]')).toBeNull()
    }
    // remediere (contractul r7) la fel: proprietatea absentă / text = formă refuzată; 2 = afișat „R2” în coloana „R”
    const p4r = PLAN(); p4r.randuri[2] = { ...p4r.randuri[2] }; delete p4r.randuri[2].remediere
    st.rpcRaspuns.fn_izo_dosar_plan = { data: p4r, error: null }
    await m.click('[data-testid="dosar-previzualizeaza"]')
    expect(m.text()).toMatch(/nu are forma așteptată/); expect(m.q('[data-testid="dosar-plan"]')).toBeNull()
    const p5r = PLAN(); p5r.randuri[2] = { ...p5r.randuri[2], remediere: '1' }
    st.rpcRaspuns.fn_izo_dosar_plan = { data: p5r, error: null }
    await m.click('[data-testid="dosar-previzualizeaza"]')
    expect(m.text()).toMatch(/nu are forma așteptată/); expect(m.q('[data-testid="dosar-plan"]')).toBeNull()
    const p6r = PLAN(); p6r.randuri[2] = { ...p6r.randuri[2], indicativ: 'T1S78R2', remediere: 2 }
    st.rpcRaspuns.fn_izo_dosar_plan = { data: p6r, error: null }
    await m.click('[data-testid="dosar-previzualizeaza"]')
    expect(m.q('[data-testid="dosar-plan"]')).not.toBeNull()
    expect([...m.doc.querySelectorAll('[data-testid="dosar-plan"] tbody tr')].map(tr => tr.querySelectorAll('td')[3].textContent)).toEqual(['', '', 'R2'])
    const p6 = PLAN(); p6.randuri[0] = { ...p6.randuri[0], poz_km_m: null }; p6.randuri[1] = { ...p6.randuri[1], poz_km_m: 0 }
    st.rpcRaspuns.fn_izo_dosar_plan = { data: p6, error: null }
    await m.click('[data-testid="dosar-previzualizeaza"]')
    expect(m.q('[data-testid="dosar-plan"]')).not.toBeNull()
    const celule = [...m.doc.querySelectorAll('[data-testid="dosar-plan"] tbody tr')].map(tr => [...tr.querySelectorAll('td')].slice(7, 9).map(td => td.textContent))
    expect(celule).toEqual([['48.97', '—'], ['62.01', '0'], ['—', '—']])
    expect(st.rpc.filter(([n]) => n === 'fn_izo_dosar_aplica')).toHaveLength(0)
  })

  it('după un rezultat necunoscut cererea e înghețată: motivul schimbat nu se trimite, fișierul / tronsonul / previzualizarea sunt blocate; retry-ul trimite argumentele primei aplicări', async () => {
    let apeluri = 0
    const m = await monteaza({ rpc: {
      fn_izo_dosar_plan: { data: PLAN(), error: null },
      fn_izo_dosar_aplica: () => { apeluri++; return apeluri === 1 ? { data: null, error: { message: 'Failed to fetch' }, status: 0 } : { data: { import_id: 9, duplicat: true, numar: { total: 3, adaugate: 3, modificate: 0, neschimbate: 0, disparute: 0 } }, error: null } },
    } })
    await m.alegeFisier()
    await m.click('[data-testid="dosar-previzualizeaza"]')
    await m.scrie('[data-testid="dosar-motiv"]', 'motivul initial')
    await m.click('[data-testid="dosar-aplica"]')
    expect(m.text()).toMatch(/Nu se știe dacă importul a trecut/)
    for (const sel of ['dosar-motiv', 'dosar-fisier', 'dosar-tronson', 'dosar-previzualizeaza']) expect(m.q(`[data-testid="${sel}"]`).disabled).toBe(true)
    // chiar dacă valoarea câmpului ar fi schimbată (programatic), retry-ul trimite motivul primei cereri
    await m.scrie('[data-testid="dosar-motiv"]', 'alt motiv')
    await m.click('[data-testid="dosar-aplica"]')
    const a = st.rpc.filter(([n]) => n === 'fn_izo_dosar_aplica')
    expect(a).toHaveLength(2); expect(a[1][1]).toEqual(a[0][1]); expect(a[1][1].p_motiv).toBe('motivul initial')
    expect(m.q('[data-testid="dosar-plan"]').textContent).toMatch(/era deja aplicat/)
    expect(m.q('[data-testid="dosar-fisier"]').disabled).toBe(false)
  })

  it('cererea cu rezultat necunoscut supraviețuiește demontării (altă filă, revenire): e reluată din depozit, garda părintelui cere confirmare, retry-ul trimite aceeași cerere și curăță depozitul', async () => {
    let apeluri = 0
    const m = await monteaza({ rpc: {
      fn_izo_dosar_plan: { data: PLAN(), error: null },
      fn_izo_dosar_aplica: () => { apeluri++; return apeluri === 1 ? { data: null, error: { message: 'Failed to fetch' }, status: 0 } : { data: { import_id: 11, duplicat: true, numar: { total: 3, adaugate: 3, modificate: 0, neschimbate: 0, disparute: 0 } }, error: null } },
    } })
    expect(typeof m.garda.f).toBe('function'); expect(m.garda.f()).toBe(true)   // nimic în curs: se poate pleca fără întrebare
    await m.alegeFisier()
    await m.click('[data-testid="dosar-previzualizeaza"]')
    await m.scrie('[data-testid="dosar-motiv"]', 'motiv pastrat')
    await m.click('[data-testid="dosar-aplica"]')
    const a1 = st.rpc.filter(([n]) => n === 'fn_izo_dosar_aplica')[0][1]
    expect(m.storage.getItem('izo_dosar_cerere:1')).toContain(a1.p_import_id)   // cererea e în depozit
    m.confirm.mockReturnValueOnce(false); expect(m.garda.f()).toBe(false)         // garda: plecarea cere confirmare
    await m.remonteaza()
    expect(m.q('[data-testid="dosar-plan"]')).toBeNull()
    expect(m.q('[data-testid="dosar-pendinta"]').textContent).toMatch(/rezultat necunoscut, reluată/); expect(m.text()).toMatch(/motiv pastrat/)
    await m.click('[data-testid="dosar-aplica"]')
    const a = st.rpc.filter(([n]) => n === 'fn_izo_dosar_aplica')
    expect(a).toHaveLength(2); expect(a[1][1]).toEqual(a1)                          // exact aceeași cerere, din depozit
    expect(m.q('[data-testid="dosar-rezultat"]').textContent).toMatch(/fusese deja aplicat/)
    expect(m.storage.getItem('izo_dosar_cerere:1')).toBeNull()                      // răspuns cert = depozitul curățat
  })

  it('cererea e în depozit ÎNAINTE de răspuns: demontarea cât RPC-ul e în curs nu o pierde; la remontare e reluată și răspunsul primei trimiteri e ignorat', async () => {
    let elibereaza, apeluri = 0
    const m = await monteaza({ rpc: {
      fn_izo_dosar_plan: { data: PLAN(), error: null },
      fn_izo_dosar_aplica: () => { apeluri++; return apeluri === 1 ? new Promise(r => { elibereaza = () => r({ data: { import_id: 13, duplicat: false, numar: { total: 3, adaugate: 3, modificate: 0, neschimbate: 0, disparute: 0 } }, error: null }) })
        : { data: { import_id: 13, duplicat: true, numar: { total: 3, adaugate: 3, modificate: 0, neschimbate: 0, disparute: 0 } }, error: null } },
    } })
    await m.alegeFisier()
    await m.click('[data-testid="dosar-previzualizeaza"]')
    await m.scrie('[data-testid="dosar-motiv"]', 'motiv in curs')
    await m.click('[data-testid="dosar-aplica"]')
    const a1 = st.rpc.filter(([n]) => n === 'fn_izo_dosar_aplica')[0][1]
    expect(m.storage.getItem('izo_dosar_cerere:1')).toContain(a1.p_import_id)   // salvată înaintea răspunsului
    expect(m.text()).toMatch(/Se aplică/)
    await m.remonteaza()                                                         // fila schimbată cât RPC-ul e în curs
    const { act } = await import('react')
    await act(async () => { elibereaza(); await tick(5) })                       // răspunsul primei trimiteri vine după demontare: ignorat
    expect(m.q('[data-testid="dosar-pendinta"]').textContent).toMatch(/motiv in curs/)
    expect(m.storage.getItem('izo_dosar_cerere:1')).toContain(a1.p_import_id)   // tot în depozit
    await m.click('[data-testid="dosar-aplica"]')
    const a = st.rpc.filter(([n]) => n === 'fn_izo_dosar_aplica')
    expect(a).toHaveLength(2); expect(a[1][1]).toEqual(a1)
    expect(m.q('[data-testid="dosar-rezultat"]').textContent).toMatch(/fusese deja aplicat/)
    expect(m.storage.getItem('izo_dosar_cerere:1')).toBeNull()
  })

  it('fără depozit (sessionStorage indisponibil) cererea nu e promisă ca recuperabilă: avertisment vizibil, garda o spune', async () => {
    const m = await monteaza({ rpc: {
      fn_izo_dosar_plan: { data: PLAN(), error: null },
      fn_izo_dosar_aplica: { data: null, error: { message: 'Failed to fetch' }, status: 0 },
    }, depozit: { getItem: () => null, setItem: () => { throw new Error('plin') }, removeItem: () => {} } })
    await m.alegeFisier()
    await m.click('[data-testid="dosar-previzualizeaza"]')
    await m.scrie('[data-testid="dosar-motiv"]', 'motiv')
    await m.click('[data-testid="dosar-aplica"]')
    expect(m.q('[data-testid="dosar-fara-depozit"]')).not.toBeNull()
    m.confirm.mockReturnValueOnce(false); expect(m.garda.f()).toBe(false)
    expect(m.confirm.mock.calls.at(-1)[0]).toMatch(/NU a putut fi salvată/)
  })

  it('aplicarea „reușită” fără forma contractului (data: {} / null) nu consumă cheia: rămâne de reîncercat aceeași cerere', async () => {
    let apeluri = 0
    const m = await monteaza({ rpc: {
      fn_izo_dosar_plan: { data: PLAN(), error: null },
      fn_izo_dosar_aplica: () => { apeluri++; return apeluri === 1 ? { data: {}, error: null } : apeluri === 2 ? { data: null, error: null } : { data: { import_id: 12, duplicat: false, numar: { total: 3, adaugate: 3, modificate: 0, neschimbate: 0, disparute: 0 } }, error: null } },
    } })
    await m.alegeFisier()
    await m.click('[data-testid="dosar-previzualizeaza"]')
    await m.scrie('[data-testid="dosar-motiv"]', 'motiv valid')
    await m.click('[data-testid="dosar-aplica"]')
    expect(m.text()).toMatch(/fără forma așteptată a rezultatului/); expect(m.q('[data-testid="dosar-aplica"]').textContent).toMatch(/Reîncearcă/)
    await m.click('[data-testid="dosar-aplica"]')
    expect(m.text()).toMatch(/fără forma așteptată a rezultatului/)
    await m.click('[data-testid="dosar-aplica"]')
    const a = st.rpc.filter(([n]) => n === 'fn_izo_dosar_aplica')
    expect(a).toHaveLength(3); expect(new Set(a.map(x => x[1].p_import_id)).size).toBe(1)
    expect(m.q('[data-testid="dosar-plan"]').textContent).toMatch(/Import aplicat: 3 noi/)
  })

  it('un refuz cert (22023) consumă cheia și scoate planul cu mesajul; previzualizarea nouă aduce cheie nouă și aplicarea merge', async () => {
    let apeluri = 0
    const m = await monteaza({ rpc: {
      fn_izo_dosar_plan: { data: PLAN(), error: null },
      fn_izo_dosar_aplica: () => { apeluri++; return apeluri === 1 ? { data: null, error: { code: '22023', message: 'izo_dosar: previzualizarea are 1 blocante; nimic scris' }, status: 400 } : { data: { import_id: 10, duplicat: false, numar: { total: 3, adaugate: 3, modificate: 0, neschimbate: 0, disparute: 0 } }, error: null } },
    } })
    await m.alegeFisier()
    await m.click('[data-testid="dosar-previzualizeaza"]')
    await m.scrie('[data-testid="dosar-motiv"]', 'motiv valid')
    await m.click('[data-testid="dosar-aplica"]')
    expect(m.q('[data-testid="dosar-plan"]')).toBeNull(); expect(m.text()).toMatch(/previzualizarea are 1 blocante/); expect(m.text()).not.toMatch(/Reîncearcă/)
    await m.click('[data-testid="dosar-previzualizeaza"]')
    await m.click('[data-testid="dosar-aplica"]')
    const a = st.rpc.filter(([n]) => n === 'fn_izo_dosar_aplica')
    expect(a).toHaveLength(2); expect(a[1][1].p_import_id).not.toBe(a[0][1].p_import_id)
    expect(m.q('[data-testid="dosar-plan"]').textContent).toMatch(/Import aplicat: 3 noi/)
  })

  it('fără drept de scriere: previzualizarea pe server merge, aplicarea e dezactivată', async () => {
    const m = await monteaza({ scriere: false, rpc: { fn_izo_dosar_plan: { data: PLAN(), error: null } } })
    await m.alegeFisier()
    expect(m.text()).toMatch(/Nu ai drept de import/)
    await m.click('[data-testid="dosar-previzualizeaza"]')
    await m.scrie('[data-testid="dosar-motiv"]', 'motiv')
    expect(m.q('[data-testid="dosar-aplica"]').disabled).toBe(true)
  })

  it('planul cu blocante de la server nu permite aplicarea; eroarea de drept a serverului e afișată', async () => {
    const m = await monteaza({ rpc: { fn_izo_dosar_plan: { data: PLAN(false), error: null } } })
    await m.alegeFisier()
    await m.click('[data-testid="dosar-previzualizeaza"]')
    expect(m.q('[data-testid="dosar-plan"]').textContent).toMatch(/exista_din_teren/)
    await m.scrie('[data-testid="dosar-motiv"]', 'motiv lung')
    expect(m.q('[data-testid="dosar-aplica"]').disabled).toBe(true)
    st.rpcRaspuns.fn_izo_dosar_plan = { data: null, error: { code: '42501', message: 'izo_dosar: doar managerul' } }
    await m.click('[data-testid="dosar-previzualizeaza"]')
    expect(m.text()).toMatch(/Nu ai drept pentru import/)
  })

  it('foaia nerecunoscută = blocant local, fără apel la server', async () => {
    const m = await monteaza({ citire: { necunoscuta: true, foi: ['L1'], probleme: ['nicio foaie recunoscută'], randuri: [], sarite: [] } })
    await m.alegeFisier('legende.xlsx')
    expect(m.q('[data-testid="dosar-local"]').textContent).toMatch(/foaie_necunoscuta/)
    expect(m.q('[data-testid="dosar-previzualizeaza"]').disabled).toBe(true)
  })

  it('componenta MONTATĂ cu cititorul real: registru xlsx cu seria formatată „000000_);” → payload-ul trimis serverului are seria „000123” (nu 123); eroarea Excel blochează înaintea serverului', async () => {
    const XLSX = await import('xlsx-js-style')
    const registru = randuri => {
      const wb = XLSX.utils.book_new()
      const ws = XLSX.utils.aoa_to_sheet([['Situatie suduri - Tronson 1 Lot 1'], [], ['Indicativ sudura', 'Serie unica de identificare', 'Sarja', 'Lungime teava', 'Poanson sudor'], [], ...randuri])
      XLSX.utils.book_append_sheet(wb, ws, 'Centralizator'); return { wb, ws }
    }
    const { wb, ws } = registru([['T1S108', 123, 'SA00001', 12.37, 'P1'], ['T1S107', '254CA00002', 7, 12.33, 'P2'], ['T1S106', '254CA00003', 'SA00001', 0.12, 'P3'], [0, 0, 0, 0, 0]])
    ws.B5.z = '000000_);'; ws.C6.z = '0000;'; ws.D5.z = '000000;'; ws.D7.z = '000000;'   // seria / șarja cu zerouri afișate; LUNGIMI cu același format („000012”, „000000”) → rămân 12.37 / 0.12
    for (const a of ['A8', 'B8', 'C8', 'D8', 'E8']) ws[a].z = '000000;'                   // rândul necompletat al formularului, cu zerouri REALE formatate „000000” → rămâne gol (fără blocante false)
    const m = await monteaza({ cititorReal: true, rpc: { fn_izo_dosar_plan: { data: PLAN(), error: null } } })
    await m.alegeFisier('schema T1.xlsx', XLSX.write(wb, { type: 'array', bookType: 'xlsx' }))
    expect(m.q('[data-testid="dosar-local"]').textContent).toMatch(/3 suduri/); expect(m.q('[data-testid="dosar-local"]').textContent).toMatch(/0 rânduri sărite/); expect(m.q('[data-testid="dosar-local"]').textContent).toMatch(/poate merge la server/)
    await m.click('[data-testid="dosar-previzualizeaza"]')
    const plan = st.rpc.find(([n]) => n === 'fn_izo_dosar_plan')
    expect(plan[1].p_payload.fisier_sha256).toMatch(/^[0-9a-f]{64}$/)
    expect(plan[1].p_payload.randuri.map(r => [r.rand, r.indicativ, r.serie, r.sarja, r.lungime_m])).toEqual([[5, 'T1S108', '000123', 'SA00001', 12.37], [6, 'T1S107', '254CA00002', '0007', 12.33], [7, 'T1S106', '254CA00003', 'SA00001', 0.12]])
    // același registru cu o eroare Excel în lungime: blocant local, serverul nu e chemat
    const r2 = registru([['T1S108', '254CA00001', 'SA00001', 12.37, 'P1']]); r2.ws.D5 = { t: 'e', v: 7, w: '#DIV/0!' }
    const m2 = await monteaza({ cititorReal: true })
    await m2.alegeFisier('schema T1.xlsx', XLSX.write(r2.wb, { type: 'array', bookType: 'xlsx' }))
    expect(m2.q('[data-testid="dosar-local"]').textContent).toMatch(/D5: #DIV\/0!/)
    expect(m2.q('[data-testid="dosar-previzualizeaza"]').disabled).toBe(true)
    expect(st.rpc.filter(([n]) => n === 'fn_izo_dosar_plan')).toHaveLength(0)
  })

  it('schimbarea tronsonului în timpul citirii nu lasă indicatorul „Se citește…” blocat și nu pierde fișierul', async () => {
    let elibereaza
    const m = await monteaza()
    m.citesteFisier.mockImplementationOnce(() => new Promise(r => { elibereaza = () => r({ fisier_sha256: SHA, citire: CITIRE() }) }))
    const { act } = await import('react')
    const input = m.q('[data-testid="dosar-fisier"]')
    Object.defineProperty(input, 'files', { value: [new m.doc.defaultView.File(['x'], 'schema.xlsx')], configurable: true })
    await act(async () => { input.dispatchEvent(new m.doc.defaultView.Event('change', { bubbles: true })) })
    expect(m.text()).toMatch(/Se citește/)
    const sel = m.q('[data-testid="dosar-tronson"]')
    await act(async () => { sel.value = '51'; sel.dispatchEvent(new m.doc.defaultView.Event('change', { bubbles: true })) })
    await act(async () => { elibereaza(); await tick(5) })
    expect(m.text()).not.toMatch(/Se citește/)
    expect(m.q('[data-testid="dosar-local"]').textContent).toMatch(/tronson_fisier_diferit/)   // fișierul citit e păstrat, pe tronsonul nou
  })
})

// ════ mai multe fișiere pe același tronson (02.12.2026): cititor injectat pe NUME, forme sintetice; amprenta sursei compuse calculată aici independent
const RD = (rand, indicativ, serie = 'S' + indicativ) => ({ rand, indicativ, serie, sarja: 'SA1', lungime_m: 12.3, poanson: 'P1', km_m: null, data_sudura: null })
const CITIRE_F = (nume, tr, randuri) => ({ format: 'centralizator_intern', fisier: nume, foaie: 'CENTRALIZATOR', tronson_text: tr, tronson_sursa: 'foaie', note: [], probleme: [], sarite: [], randuri })
const MULTI = {
  'F1.xlsx': { sha: '1'.repeat(64), citire: CITIRE_F('F1.xlsx', 'T1', [RD(5, 'T1S1'), RD(6, 'T1S2')]) },
  'F2.xlsx': { sha: '2'.repeat(64), citire: CITIRE_F('F2.xlsx', 'T1', [RD(5, 'T1S3'), RD(7, 'T1S4')]) },
  'F2dublu.xlsx': { sha: '3'.repeat(64), citire: CITIRE_F('F2dublu.xlsx', 'T1', [RD(9, 'T1S2')]) },
  'T2.xlsx': { sha: '4'.repeat(64), citire: CITIRE_F('T2.xlsx', 'T2', [RD(5, 'T2S1')]) },
}
const cititorMulti = async f => ({ fisier_sha256: MULTI[f.name].sha, citire: structuredClone(MULTI[f.name].citire) })
const sursaCompusa = (...nume) => createHash('sha256').update(['izo_dosar_compus_v1', ...nume.map(n => `${MULTI[n].sha}\tCENTRALIZATOR`).sort()].join('\n'), 'utf8').digest('hex')
const PLAN_MULTI = () => ({ ...PLAN(), avertismente: [{ cod: 'km_diferit_pachet', rand: 200007, detaliu: 'T1S4: km' }],
  randuri: PLAN().randuri.map((r, i) => ({ ...r, rand: [100005, 100006, 200007][i] })) })
const planTrimis = () => st.rpc.filter(([n]) => n === 'fn_izo_dosar_plan').at(-1)?.[1]

dom('IzoImportSuduriDosar — mai multe fișiere pe același tronson', () => {
  it('două fișiere alese deodată: o singură previzualizare / un singur plan / o singură aplicare, rândurile „Fk:rând”, sursa compusă', async () => {
    const m = await monteaza({ cititor: cititorMulti, rpc: { fn_izo_dosar_plan: { data: PLAN_MULTI(), error: null },
      fn_izo_dosar_aplica: { data: { import_id: 9, duplicat: false, numar: { total: 3, adaugate: 3, modificate: 0, neschimbate: 0, disparute: 0 } }, error: null } } })
    await m.alegeFisiere(['F1.xlsx', 'F2.xlsx'])
    expect(m.citesteFisier).toHaveBeenCalledTimes(2)
    expect([...m.doc.querySelectorAll('[data-testid="dosar-fisier-rand"]')].map(tr => tr.querySelectorAll('td')[1].textContent)).toEqual(['F1.xlsx', 'F2.xlsx'])
    const local = m.q('[data-testid="dosar-local"]').textContent
    expect(local).toMatch(/2 fișiere comasate/); expect(local).toMatch(/4 suduri/); expect(local).toMatch(/poate merge la server/)
    await m.click('[data-testid="dosar-previzualizeaza"]')
    expect(st.rpc.filter(([n]) => n === 'fn_izo_dosar_plan')).toHaveLength(1)
    const p = planTrimis().p_payload
    expect(p).toMatchObject({ format: 'centralizator_intern', fisier: 'F1.xlsx | F2.xlsx', foaie: 'CENTRALIZATOR | CENTRALIZATOR', fisier_sha256: sursaCompusa('F1.xlsx', 'F2.xlsx'), tronson_text: 'T1' })
    expect(p.randuri.map(r => [r.rand, r.indicativ])).toEqual([[100005, 'T1S1'], [100006, 'T1S2'], [200005, 'T1S3'], [200007, 'T1S4']])
    // planul serverului: coloana „Rând” și avertismentele cu poziția decodată
    expect([...m.doc.querySelectorAll('[data-testid="dosar-plan"] tbody tr')].map(tr => tr.querySelectorAll('td')[0].textContent)).toEqual(['F1:5', 'F1:6', 'F2:7'])
    expect(m.q('[data-testid="dosar-plan"]').textContent).toMatch(/km_diferit_pachet \(F2:7\): T1S4: km/)
    await m.scrie('[data-testid="dosar-motiv"]', 'pachet final in doua fisiere')
    await m.click('[data-testid="dosar-aplica"]')
    expect(m.confirm.mock.calls.at(-1)[0]).toMatch(/2 fișiere comasate/)
    const ap = st.rpc.filter(([n]) => n === 'fn_izo_dosar_aplica')
    expect(ap).toHaveLength(1); expect(ap[0][1].p_payload).toEqual(p)
    expect(m.q('[data-testid="dosar-rezultat"]').textContent).toMatch(/import #9/)
  })

  it('rezultat NECUNOSCUT la aplicarea compusă: lista e blocată (↑ ↓ ✕, „încă un fișier”, alegerea nouă), reîncercarea trimite ACEEAȘI cerere; răspunsul întârziat al unui plan vechi e ignorat', async () => {
    let apeluri = 0, elibereazaPlan
    const m = await monteaza({ cititor: cititorMulti, rpc: {
      fn_izo_dosar_plan: () => (apeluri === 0 ? new Promise(r => { elibereazaPlan = () => r({ data: PLAN_MULTI(), error: null }) }) : { data: PLAN_MULTI(), error: null }),
      fn_izo_dosar_aplica: () => { apeluri++; return apeluri === 1 ? { data: null, error: { message: 'Failed to fetch' }, status: 0 } : { data: { import_id: 11, duplicat: true, numar: { total: 3, adaugate: 3, modificate: 0, neschimbate: 0, disparute: 0 } }, error: null } },
    } })
    await m.alegeFisiere(['F1.xlsx', 'F2.xlsx'])
    // planul cerut pe ordinea F1, F2 rămâne în aer; între timp ordinea se schimbă → răspunsul lui întârziat nu mai are voie să apară
    await m.click('[data-testid="dosar-previzualizeaza"]')
    await m.click('[data-testid="dosar-fisier-jos"]')
    const { act } = await import('react')
    await act(async () => { elibereazaPlan(); await tick(5) })
    expect(m.q('[data-testid="dosar-plan"]')).toBe(null)
    apeluri = 0
    st.rpcRaspuns.fn_izo_dosar_plan = { data: PLAN_MULTI(), error: null }
    await m.click('[data-testid="dosar-previzualizeaza"]')
    const payload = planTrimis().p_payload
    expect(payload.fisier).toBe('F2.xlsx | F1.xlsx')
    await m.scrie('[data-testid="dosar-motiv"]', 'pachet final in doua fisiere')
    await m.click('[data-testid="dosar-aplica"]')
    expect(m.q('[data-testid="dosar-aplica"]').textContent).toMatch(/Reîncearcă/)
    for (const id of ['dosar-fisier-sus', 'dosar-fisier-jos', 'dosar-fisier-scoate', 'dosar-fisier-adauga', 'dosar-fisier']) {
      expect([...m.doc.querySelectorAll(`[data-testid="${id}"]`)].every(b => b.disabled), id).toBe(true)
    }
    // chiar și un eveniment forțat pe câmpul principal nu schimbă lista cât rezultatul e necunoscut
    await m.alegeFisiere(['F1.xlsx'])
    expect(m.doc.querySelectorAll('[data-testid="dosar-fisier-rand"]')).toHaveLength(2)
    await m.click('[data-testid="dosar-aplica"]')
    const ap = st.rpc.filter(([n]) => n === 'fn_izo_dosar_aplica')
    expect(ap).toHaveLength(2); expect(ap[1][1]).toEqual(ap[0][1]); expect(ap[0][1].p_payload).toEqual(payload)
    expect(m.q('[data-testid="dosar-rezultat"]').textContent).toMatch(/import #11/)
  })

  it('aceeași sudură în două fișiere = blocant local cu ambele poziții; fără apel la server', async () => {
    const m = await monteaza({ cititor: cititorMulti })
    await m.alegeFisiere(['F1.xlsx', 'F2dublu.xlsx'])
    expect(m.q('[data-testid="dosar-local"]').textContent).toMatch(/sudura_in_doua_fisiere \(F2:9\): T1S2 \(F1:6 și F2:9\)/)
    expect(m.q('[data-testid="dosar-previzualizeaza"]').disabled).toBe(true)
    expect(st.rpc.filter(([n]) => n === 'fn_izo_dosar_plan')).toHaveLength(0)
  })

  it('tronsoane diferite între fișiere = blocant (nu se alege unul)', async () => {
    const m = await monteaza({ cititor: cititorMulti })
    await m.alegeFisiere(['F1.xlsx', 'T2.xlsx'])
    expect(m.q('[data-testid="dosar-local"]').textContent).toMatch(/fișierele sunt ale unor tronsoane diferite: F1 T1, F2 T2/)
    expect(m.q('[data-testid="dosar-previzualizeaza"]').disabled).toBe(true)
  })

  it('„încă un fișier” adaugă la final; ↓ inversează ordinea (aceeași sursă, alte poziții) și scoate planul; ✕ revine la un singur fișier, exact ca înainte', async () => {
    const m = await monteaza({ cititor: cititorMulti, rpc: { fn_izo_dosar_plan: { data: PLAN_MULTI(), error: null } } })
    await m.alegeFisier('F1.xlsx')
    expect(m.q('[data-testid="dosar-fisiere"]')).toBe(null)
    await m.alegeFisiere(['F2.xlsx'], 'dosar-fisier-adauga')
    expect([...m.doc.querySelectorAll('[data-testid="dosar-fisier-rand"]')].map(tr => tr.querySelectorAll('td')[1].textContent)).toEqual(['F1.xlsx', 'F2.xlsx'])
    await m.click('[data-testid="dosar-previzualizeaza"]')
    const inainte = planTrimis().p_payload
    expect(m.q('[data-testid="dosar-plan"]')).not.toBe(null)
    await m.click('[data-testid="dosar-fisier-jos"]')   // primul rând coboară
    expect(m.q('[data-testid="dosar-plan"]')).toBe(null)   // planul vechi nu mai e valabil
    expect([...m.doc.querySelectorAll('[data-testid="dosar-fisier-rand"]')].map(tr => tr.querySelectorAll('td')[1].textContent)).toEqual(['F2.xlsx', 'F1.xlsx'])
    await m.click('[data-testid="dosar-previzualizeaza"]')
    const dupa = planTrimis().p_payload
    expect(dupa.fisier).toBe('F2.xlsx | F1.xlsx'); expect(dupa.fisier_sha256).toBe(inainte.fisier_sha256); expect(dupa.foaie).toBe(inainte.foaie)
    expect(dupa.randuri.map(r => [r.rand, r.indicativ])).toEqual([[100005, 'T1S3'], [100007, 'T1S4'], [200005, 'T1S1'], [200006, 'T1S2']])
    await m.click('[data-testid="dosar-fisier-scoate"]')   // scoate F2 (primul)
    expect(m.q('[data-testid="dosar-fisiere"]')).toBe(null)
    expect(m.q('[data-testid="dosar-local"]').textContent).toMatch(/1\. Citirea fișierului · F1\.xlsx/)
    await m.click('[data-testid="dosar-previzualizeaza"]')
    expect(planTrimis().p_payload).toEqual({ format: 'centralizator_intern', fisier: 'F1.xlsx', foaie: 'CENTRALIZATOR', fisier_sha256: '1'.repeat(64), tronson_text: 'T1',
      randuri: [RD(5, 'T1S1'), RD(6, 'T1S2')] })
    expect(m.citesteFisier).toHaveBeenCalledTimes(2)   // reordonarea / scoaterea nu recitesc fișierele
  })
})

// citirea unui registru REAL (xlsx-js-style, în memorie) prin citesteFisierXlsx: amprenta SHA-256 a octeților + foile → cititorul (fără jsdom)
describe('citesteFisierXlsx', () => {
  it('construiește amprenta și citește foaia Centralizator dintr-un workbook adevărat', async () => {
    const XLSX = await import('xlsx-js-style')
    const { citesteFisierXlsx } = await import('./IzoImportSuduriDosar.jsx')
    const wb = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([['legenda']]), 'L1')
    const ws = XLSX.utils.aoa_to_sheet([['Situatie suduri - Tronson 2 Lot 1'], [], ['Indicativ sudura', 'Serie unica de identificare', 'Sarja', 'Lungime teava', 'Poanson sudor'], [],
      ['T2S1', '254CA00011', 'SA00001', 12.37, 'P1'], ['T2S2R', '254CA00012', 'SA00001', 12.345, 'P2'], ['T2S3', 123, 7, 12.3, 'P3']])
    ws.B7.z = '000000;'; ws.C7.z = '0000;'                // seria și șarja scrise ca numere cu zerouri inițiale afișate („000123”, „0007”; forma „;” pentru că scriitorul de test pierde „000000” pur)
    XLSX.utils.book_append_sheet(wb, ws, 'Centralizator')
    const octeti = XLSX.write(wb, { type: 'array', bookType: 'xlsx' })
    const f = { name: 'schema T2.xlsx', arrayBuffer: async () => octeti }
    const { fisier_sha256, citire } = await citesteFisierXlsx(f)
    expect(fisier_sha256).toMatch(/^[0-9a-f]{64}$/)
    expect(citire.format).toBe('centralizator_intern'); expect(citire.foaie).toBe('Centralizator'); expect(citire.tronson_text).toBe('T2')
    expect(citire.randuri.map(r => [r.rand, r.indicativ, r.serie, r.lungime_m])).toEqual([[5, 'T2S1', '254CA00011', 12.37], [6, 'T2S2R', '254CA00012', { invalid: '12.345' }], [7, 'T2S3', '000123', 12.3]])
    expect(citire.randuri[2].sarja).toBe('0007')
  })
  it('registru real cu antetul „Lungime (%)”: foaia nu e recunoscută (unitatea din antet nu se șterge înainte de potrivire)', async () => {
    const XLSX = await import('xlsx-js-style')
    const { citesteFisierXlsx } = await import('./IzoImportSuduriDosar.jsx')
    const wb = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([['Tronson 1'], [], ['Indicativ sudura', 'Serie unica de identificare', 'Sarja', 'Lungime (%)', 'Poanson sudor'], ['T1S1', '254CA00001', 'SA00001', 12, 'P1']]), 'Centralizator')
    const { citire } = await citesteFisierXlsx({ name: 'schema T1.xlsx', arrayBuffer: async () => XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) })
    expect(citire.necunoscuta).toBe(true)
  })

  it('registru cu zona folosită de la rândul 4 și cu o eroare Excel într-o lungime: rândurile sunt cele reale ale foii, eroarea blochează (nu devine gol)', async () => {
    const XLSX = await import('xlsx-js-style')
    const { citesteFisierXlsx } = await import('./IzoImportSuduriDosar.jsx')
    const ws = XLSX.utils.aoa_to_sheet([[]])
    XLSX.utils.sheet_add_aoa(ws, [['Situatie suduri - Tronson 1'], [], ['Indicativ sudura', 'Serie unica de identificare', 'Sarja', 'Lungime teava', 'Poanson sudor'],
      ['T1S1', '254CA00001', 'SA00001', 12.37, 'P1'], ['T1S2', '254CA00002', 'SA00001', 12.3, 'P2']], { origin: 'A4' })
    ws['!ref'] = 'A4:E8'                                   // zona folosită începe la rândul 4 (primele 3 rânduri goale)
    ws.D8 = { t: 'e', v: 7, w: '#DIV/0!' }                 // lungimea lui T1S2 = formulă defectă
    ws.D7 = { t: 'n', f: '1/0' }                           // lungimea lui T1S1 = formulă FĂRĂ rezultat memorat (registru nerecalculat)
    XLSX.utils.sheet_add_aoa(ws, [['T1S3', '254CA00003', 'SA00001', 0.12, 'P3'], ['T1S4', '254CA00004', 'SA00001', 1234, 'P4'], ['T1S5', '254CA00005', 'SA00001', 12, 'P5']], { origin: 'A9' }); ws['!ref'] = 'A4:E11'
    ws.D9.z = '0%'; ws.D10.z = '0" mm"'; ws.D11.z = '$0.00'   // lungime ca procent; „1234 mm” (altă unitate decât antetul); monetar „$12.00”
    const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, ws, 'Centralizator')
    const octeti = XLSX.write(wb, { type: 'array', bookType: 'xlsx' })
    const { citire } = await citesteFisierXlsx({ name: 'schema T1.xlsx', arrayBuffer: async () => octeti })
    expect(citire.tronson_text).toBe('T1')
    expect(citire.randuri).toEqual([])
    expect(citire.probleme).toEqual(['rândul 7: eroare Excel în lungime (D7: formulă fără rezultat (=1/0))', 'rândul 8: eroare Excel în lungime (D8: #DIV/0!)', 'rândul 9: eroare Excel în lungime (D9: procent (12%))',
      'rândul 10: eroare Excel în lungime (D10: format „0" mm"” (afișat 1234 mm))', 'rândul 11: eroare Excel în lungime (D11: format „$0.00” (afișat $12.00))'])   // rândurile REALE ale foii
    const { previzualizeazaLocal } = await import('./lib/izoImportSuduriDosar.js')
    expect(previzualizeazaLocal(citire, { tronsonCod: 'T1' }).aplicabil).toBe(false)
  })
})
