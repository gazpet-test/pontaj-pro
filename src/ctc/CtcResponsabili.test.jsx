// Test de componentă: „🧪 Responsabili CTC” (rubrica firmei, CTC S2b / 20270121a), montat cu react-dom în jsdom, cu un client Supabase FALS
// (tabele în memorie + RPC-uri simulate). Fără rețea, date inventate. Așteptatul din docs/ctc/S2B_DREPT_CTC.md §3 (L25).
// jsdom nu e dependență a proiectului: se caută în node_modules sau în REDARI_JSDOM_DIR. Fără el, suita e SĂRITĂ VIZIBIL.
import React from 'react'
import { afterEach, describe, it, expect, vi } from 'vitest'
import { createRequire } from 'node:module'
import path from 'node:path'

// clientul real nu se construiește în test (fără .env): componenta primește clientul fals prin prop
vi.mock('../lib/supabase.js', () => ({ supabase: null }))
import CtcResponsabili from './CtcResponsabili.jsx'

let JSDOM = null
const surse = [import.meta.url, process.env.REDARI_JSDOM_DIR && path.join(process.env.REDARI_JSDOM_DIR, 'package.json')].filter(Boolean)
for (const s of surse) { try { JSDOM = createRequire(s)('jsdom').JSDOM; break } catch { /* următoarea sursă */ } }
const MOTIV_SARIT = 'SĂRIT: lipsește jsdom (nu e dependență a proiectului; rulează cu REDARI_JSDOM_DIR=<dir cu jsdom instalat>)'
if (!JSDOM) console.warn(`[CtcResponsabili.test] ${MOTIV_SARIT}`)
const dom = JSDOM ? describe : describe.skip
const numeDom = t => (JSDOM ? t : `${t} — ${MOTIV_SARIT}`)

// client fals: tabele în memorie (select / order / limit / gt / in) + RPC-uri care SCRIU în tabela falsă (ca serverul), cu refuzurile lui
function clientFals({ tabele, rpc = {}, erori = {} }) {
  const apeluri = []
  const sb = {
    apeluri, tabele,
    from: tabel => {
      const f = { gt: null, lim: Infinity, in: null }
      const rezultat = () => {
        apeluri.push([tabel, { ...f }])
        if (erori[tabel]) return { data: null, error: erori[tabel] }
        const rows = (tabele[tabel] || []).filter(r => (f.gt == null || r.id > f.gt) && (!f.in || f.in[1].includes(r[f.in[0]]))).sort((a, b) => a.id - b.id).slice(0, Math.min(f.lim, 1000))
        return { data: rows.map(r => ({ ...r })), error: null }
      }
      const q = { select: () => q, order: () => q, gt: (_c, v) => { f.gt = v; return q }, limit: n => { f.lim = n; return q }, in: (c, v) => { f.in = [c, v]; return q },
        then: (res, rej) => Promise.resolve(rezultat()).then(res, rej) }
      return q
    },
    rpc: (nume, args) => { apeluri.push([nume, args]); const r = rpc[nume]; return Promise.resolve(typeof r === 'function' ? r(args) : r ?? { data: null, error: { code: 'PGRST202', message: 'lipsa' }, status: 404 }) },
  }
  return sb
}
const AZI = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Bucharest', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date())
const R = (id, employee_id, o = {}) => ({ id, employee_id, activ: true, de_la: '2026-11-20', pana_la: null, motiv: 'responsabil CTC', creat_de: 'o', creat_la: '2026-11-20T08:00:00Z', retras_de: null, retras_la: null, retras_motiv: null, ...o })
const TABELE = () => ({
  ctc_responsabili: [R(1, 101), R(2, 102, { motiv: '' }), R(3, 103, { activ: false, pana_la: '2026-11-25', retras_de: 'o', retras_la: '2026-11-25T09:00:00Z', retras_motiv: 'a plecat' })],
  employees: [{ id: 101, name: 'POPESCU ION' }, { id: 102, name: 'ANDREI ANA' }, { id: 103, name: 'ZAMFIR DAN' }, { id: 104, name: 'BARBU IOANA' }],
})
// RPC-urile „ca serverul”: owner-ul scrie în tabela falsă; duplicatul activ = 23505; retragerea repetată = 55000
const rpcServer = (sb, { owner = true } = {}) => ({
  fn_ctc_responsabil_adauga: ({ p_employee, p_de_la, p_motiv }) => {
    if (!owner) return { data: null, error: { code: '42501', message: 'ctc: doar owner-ul schimba rubrica responsabililor CTC' }, status: 403 }
    if (sb.tabele.ctc_responsabili.some(r => r.employee_id === p_employee && r.activ)) return { data: null, error: { code: '23505', message: 'ctc: responsabil_deja_activ' }, status: 409 }
    const id = Math.max(0, ...sb.tabele.ctc_responsabili.map(r => r.id)) + 1
    sb.tabele.ctc_responsabili.push(R(id, p_employee, { de_la: p_de_la, motiv: p_motiv || '' }))
    return { data: id, error: null, status: 200 }
  },
  fn_ctc_responsabil_retrage: ({ p_id, p_motiv }) => {
    if (!owner) return { data: null, error: { code: '42501', message: 'ctc: doar owner-ul schimba rubrica responsabililor CTC' }, status: 403 }
    const r = sb.tabele.ctc_responsabili.find(x => x.id === p_id)
    if (!r) return { data: null, error: { code: '22023', message: 'ctc: rand inexistent in rubrica' }, status: 400 }
    if (!r.activ) return { data: null, error: { code: '55000', message: 'ctc: responsabilul e deja retras' }, status: 400 }
    Object.assign(r, { activ: false, pana_la: AZI, retras_de: 'o', retras_la: new Date().toISOString(), retras_motiv: p_motiv })
    return { data: p_id, error: null, status: 200 }
  },
})

let curata = []
afterEach(() => { [...curata].reverse().forEach(f => f()); curata = [] })

async function monteaza({ owner = true, tabele = TABELE(), rpc, erori, ceas } = {}) {
  const sb = clientFals({ tabele, erori })
  Object.assign(sb, { rpcDef: rpc ?? rpcServer(sb, { owner }) })
  sb.rpc = (nume, args) => { sb.apeluri.push([nume, args]); const r = sb.rpcDef[nume]; return Promise.resolve(typeof r === 'function' ? r(args) : r ?? { data: null, error: { code: 'PGRST202', message: 'lipsa' }, status: 404 }) }
  const j = new JSDOM('<!doctype html><div id="r"></div>', { url: 'https://erp.invalid/' })
  const vechi = { window: globalThis.window, document: globalThis.document }
  Object.assign(globalThis, { window: j.window, document: j.window.document })
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  const { createRoot } = await import('react-dom/client')
  const act = React.act || (await import('react-dom/test-utils')).act
  const d = j.window.document
  const root = createRoot(d.getElementById('r'))
  const asteapta = async () => { await act(async () => { for (let i = 0; i < 60; i++) await Promise.resolve() }) }
  await act(async () => { root.render(<CtcResponsabili profile={{ id: 'o', is_owner: owner }} client={sb} {...(ceas ? { ceas } : {})} />) })
  await asteapta()
  const inchide = () => { act(() => root.unmount()); Object.assign(globalThis, vechi) }
  curata.push(inchide)
  const text = () => d.body.textContent
  // butonul cu textul EXACT (altfel „Adaugă” ar găsi „+ Adaugă responsabil”); când sunt mai multe cu același text (modalul peste listă), ultimul
  const buton = t => [...d.querySelectorAll('button')].filter(b => b.textContent.trim() === t).at(-1)
  const click = async el => { await act(async () => { el.click() }); await asteapta() }
  const scrie = async (el, v) => {
    const proto = el.tagName === 'TEXTAREA' ? j.window.HTMLTextAreaElement.prototype : el.tagName === 'SELECT' ? j.window.HTMLSelectElement.prototype : j.window.HTMLInputElement.prototype
    await act(async () => { Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, v); el.dispatchEvent(new j.window.Event(el.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true })) })
    await asteapta()
  }
  const randuri = () => [...d.querySelectorAll('tbody tr')].map(tr => tr.textContent)
  return { d, j, act, sb, text, buton, click, scrie, randuri, asteapta }
}

dom(numeDom('CtcResponsabili — lista'), () => {
  it('arată activii cu nume și stare; retrașii doar cu istoricul bifat; owner-ul are butoanele', async () => {
    const e = await monteaza()
    expect(e.text()).toContain('2 activi')
    expect(e.text()).toContain('1 retrași')
    expect(e.randuri().length).toBe(2)
    expect(e.randuri()[0]).toContain('ANDREI ANA')      // ordonat după nume
    expect(e.randuri()[1]).toContain('POPESCU ION')
    expect(e.text()).not.toContain('ZAMFIR DAN')
    expect(e.buton('+ Adaugă responsabil')).toBeTruthy()
    expect([...e.d.querySelectorAll('button')].filter(b => b.textContent === 'Retrage').length).toBe(2)
    await e.click(e.d.querySelector('input[type="checkbox"]'))
    expect(e.randuri().length).toBe(3)
    expect(e.randuri()[2]).toContain('ZAMFIR DAN')
    expect(e.randuri()[2]).toContain('Retras')
    expect(e.randuri()[2]).toContain('a plecat')
    expect(e.randuri()[2]).toContain('25.11.2026')
  })
  it('ne-owner: vede lista, fără „Adaugă” și fără „Retrage”', async () => {
    const e = await monteaza({ owner: false })
    expect(e.randuri().length).toBe(2)
    expect(e.buton('+ Adaugă responsabil')).toBeFalsy()
    expect(e.buton('Retrage')).toBeFalsy()
    expect(e.text()).toContain('Lista o schimbă doar owner-ul')
  })
  it('rubrica goală ≠ eroare: mesaj clar; tabel lipsă (42P01) = „nu e încă activă”; altă eroare = Reîncearcă (L18)', async () => {
    const e = await monteaza({ tabele: { ctc_responsabili: [], employees: [] } })
    expect(e.text()).toContain('Rubrica e goală')
    expect(e.buton('+ Adaugă responsabil')).toBeTruthy()
    const n = await monteaza({ erori: { ctc_responsabili: { code: '42P01', message: 'relation "public.ctc_responsabili" does not exist' } } })
    expect(n.text()).toContain('nu e încă activă pe server')
    expect(n.buton('+ Adaugă responsabil')).toBeFalsy()
    const x = await monteaza({ erori: { ctc_responsabili: { code: 'XX000', message: 'ceva s-a rupt' } } })
    expect(x.text()).toContain('ceva s-a rupt')
    expect(x.buton('Reîncearcă')).toBeTruthy()
    const y = await monteaza({ erori: { ctc_responsabili: { message: 'Failed to fetch' } } })
    expect(y.text()).toContain('Răspunsul serverului nu a ajuns')
    expect(y.buton('Reîncearcă')).toBeTruthy()
  })
})

dom(numeDom('CtcResponsabili — adăugare și retragere (owner, prin RPC-uri)'), () => {
  it('adaugă un angajat disponibil (nu și pe cei deja activi); lista se recitește; RPC-ul primește p_employee / p_de_la / p_motiv', async () => {
    const e = await monteaza()
    await e.click(e.buton('+ Adaugă responsabil'))
    const sel = e.d.querySelector('select[aria-label="Angajat"]')
    const optiuni = [...sel.querySelectorAll('option')].map(o => o.textContent)
    expect(optiuni).toContain('BARBU IOANA')
    expect(optiuni).toContain('ZAMFIR DAN')       // retras → se poate re-adăuga
    expect(optiuni).not.toContain('POPESCU ION')  // activ → nu
    await e.click(e.buton('Adaugă'))
    expect(e.text()).toContain('Alege angajatul.')
    expect(e.sb.apeluri.some(a => a[0] === 'fn_ctc_responsabil_adauga')).toBe(false)
    await e.scrie(sel, '104')
    await e.scrie(e.d.querySelector('textarea[aria-label="Motiv"]'), '  nou   responsabil ')
    await e.click(e.buton('Adaugă'))
    const apel = e.sb.apeluri.find(a => a[0] === 'fn_ctc_responsabil_adauga')
    expect(apel[1]).toEqual({ p_employee: 104, p_de_la: AZI, p_motiv: 'nou responsabil' })
    expect(e.text()).toContain('BARBU IOANA e în rubrica responsabililor CTC')
    expect(e.randuri().length).toBe(3)
    expect(e.text()).toContain('3 activi')
  })
  it('duplicatul (23505, alt tab l-a adăugat între timp) = mesaj + recitire, fără al doilea rând', async () => {
    const e = await monteaza()
    await e.click(e.buton('+ Adaugă responsabil'))
    // între timp (alt tab) 104 a intrat în rubrică
    e.sb.tabele.ctc_responsabili.push(R(9, 104))
    await e.scrie(e.d.querySelector('select[aria-label="Angajat"]'), '104')
    await e.click(e.buton('Adaugă'))
    expect(e.text()).toContain('e deja în rubrică')
    expect(e.randuri().length).toBe(3)
    expect(e.sb.tabele.ctc_responsabili.filter(r => r.employee_id === 104).length).toBe(1)
  })
  it('ne-owner cu butoane forțate: RPC-ul refuză (42501) și ecranul spune „doar owner-ul” (regula e în BD)', async () => {
    const e = await monteaza({ owner: true, rpc: null })
    e.sb.rpcDef = rpcServer(e.sb, { owner: false })
    await e.click(e.buton('+ Adaugă responsabil'))
    await e.scrie(e.d.querySelector('select[aria-label="Angajat"]'), '104')
    await e.click(e.buton('Adaugă'))
    expect(e.text()).toContain('Doar owner-ul poate schimba rubrica')
    expect(e.randuri().length).toBe(2)
  })
  it('retragerea cere motiv; după retragere rândul trece în istoric și numărătoarea scade; a doua retragere (55000) = recitire', async () => {
    const e = await monteaza()
    await e.click([...e.d.querySelectorAll('button')].find(b => b.textContent === 'Retrage'))
    expect(e.text()).toContain('Retrage: ANDREI ANA')
    await e.click(e.buton('Retrage'))   // butonul din modal (ultimul)
    expect(e.text()).toContain('Scrie motivul retragerii.')
    expect(e.sb.apeluri.some(a => a[0] === 'fn_ctc_responsabil_retrage')).toBe(false)
    await e.scrie(e.d.querySelector('textarea[aria-label="Motivul retragerii"]'), 'a plecat din firmă')
    await e.click(e.buton('Retrage'))
    expect(e.sb.apeluri.find(a => a[0] === 'fn_ctc_responsabil_retrage')[1]).toEqual({ p_id: 2, p_motiv: 'a plecat din firmă' })
    expect(e.text()).toContain('ANDREI ANA a fost retras')
    expect(e.text()).toContain('1 activi')
    expect(e.randuri().length).toBe(1)
    // a doua retragere pe același rând (alt tab): 55000 → recitire, fără eroare roșie
    await e.click(e.d.querySelector('input[type="checkbox"]'))
    e.sb.tabele.ctc_responsabili.find(r => r.id === 1).activ = false
    await e.click([...e.d.querySelectorAll('button')].find(b => b.textContent === 'Retrage'))
    await e.scrie(e.d.querySelector('textarea[aria-label="Motivul retragerii"]'), 'x')
    await e.click(e.buton('Retrage'))
    expect(e.text()).toContain('nu mai e activ')
    expect(e.d.querySelector('[role="alert"]')).toBeFalsy()
  })
  it('răspuns necunoscut (rețea) la adăugare = recitire, nu „nu ai drept” (L05 / L18)', async () => {
    const e = await monteaza({ rpc: { fn_ctc_responsabil_adauga: { data: null, error: { message: 'Failed to fetch' }, status: 0 } } })
    await e.click(e.buton('+ Adaugă responsabil'))
    await e.scrie(e.d.querySelector('select[aria-label="Angajat"]'), '104')
    await e.click(e.buton('Adaugă'))
    expect(e.text()).toContain('Nu se știe dacă operația a trecut')
    expect(e.text()).not.toContain('Doar owner-ul poate')
    expect(e.sb.apeluri.filter(a => a[0] === 'ctc_responsabili').length).toBeGreaterThanOrEqual(2)   // recitire după
  })
})

// Jakarinos r3 P2 (1): modalul închis (✕ / fundal) cât RPC-ul e în zbor nu pierde reconcilierea — părintele recitește lista la terminare
dom(numeDom('CtcResponsabili — închiderea modalului cât RPC-ul e în zbor (L05 / L24)'), () => {
  it('adăugare: ✕ cât RPC-ul așteaptă → la commit lista se recitește și arată noul responsabil', async () => {
    const e = await monteaza()
    const srv = rpcServer(e.sb)
    let elibereaza = null
    e.sb.rpcDef = { ...srv, fn_ctc_responsabil_adauga: args => new Promise(res => { elibereaza = () => res(srv.fn_ctc_responsabil_adauga(args)) }) }
    await e.click(e.buton('+ Adaugă responsabil'))
    await e.scrie(e.d.querySelector('select[aria-label="Angajat"]'), '104')
    await e.click(e.buton('Adaugă'))
    expect(e.text()).toContain('Se salvează…')
    expect(typeof elibereaza).toBe('function')
    const citiri = e.sb.apeluri.filter(a => a[0] === 'ctc_responsabili').length
    await e.click(e.buton('✕'))
    expect(e.text()).not.toContain('Adaugă responsabil CTC')   // modalul s-a închis
    expect(e.randuri().length).toBe(2)
    elibereaza(); await e.asteapta()                            // serverul face commit după închidere
    expect(e.sb.apeluri.filter(a => a[0] === 'ctc_responsabili').length).toBeGreaterThan(citiri)
    expect(e.randuri().length).toBe(3)
    expect(e.text()).toContain('BARBU IOANA')
    expect(e.text()).toContain('3 activi')
  })
  it('retragere: închis din fundal, răspunsul se pierde după commit (rețea) → lista se recitește și arată retragerea', async () => {
    const e = await monteaza()
    const srv = rpcServer(e.sb)
    let elibereaza = null
    e.sb.rpcDef = { ...srv, fn_ctc_responsabil_retrage: args => new Promise(res => { elibereaza = () => { srv.fn_ctc_responsabil_retrage(args); res({ data: null, error: { message: 'Failed to fetch' }, status: 0 }) } }) }
    await e.click([...e.d.querySelectorAll('button')].find(b => b.textContent === 'Retrage'))
    await e.scrie(e.d.querySelector('textarea[aria-label="Motivul retragerii"]'), 'a plecat din firmă')
    await e.click(e.buton('Retrage'))
    expect(e.text()).toContain('Se salvează…')
    const fundal = [...e.d.querySelectorAll('div')].find(x => x.style.position === 'fixed')
    await e.act(async () => { fundal.dispatchEvent(new e.j.window.MouseEvent('mousedown', { bubbles: true })) }); await e.asteapta()
    expect(e.text()).not.toContain('Retrage: ANDREI ANA')
    expect(e.text()).toContain('2 activi')
    elibereaza(); await e.asteapta()
    expect(e.text()).toContain('1 activi')
    expect(e.randuri().length).toBe(1)
    expect(e.d.querySelector('[role="alert"]')).toBeFalsy()
  })
})

// Jakarinos r3 P2 (2): ziua de business Europe/Bucharest urmărită cu tabul deschis (decembrie = UTC+2); ceasul e injectat, intervalul e fals
dom(numeDom('CtcResponsabili — ziua de business peste miezul nopții, cu tabul deschis (L17)'), () => {
  it('„Din viitor” devine activ la miezul nopții; formularul deschis urmează ziua nouă; data neatinsă se ia din ceas la trimitere', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] })
    try {
      let acum = new Date('2026-12-01T21:59:00Z')   // 01.12 23:59 în București
      const tab = TABELE(); tab.ctc_responsabili.push(R(4, 104, { de_la: '2026-12-02' }))
      const e = await monteaza({ tabele: tab, ceas: () => acum })
      expect(e.text()).toContain('2 activi · 1 din viitor')
      expect(e.randuri().some(r => r.includes('BARBU IOANA') && r.includes('Din viitor'))).toBe(true)
      // 1. intervalul: 02.12 00:00:30, fără nicio acțiune a omului
      acum = new Date('2026-12-01T22:00:30Z')
      await e.act(async () => { vi.advanceTimersByTime(30000) }); await e.asteapta()
      expect(e.text()).toContain('3 activi')
      expect(e.text()).not.toContain('din viitor')
      // 2. formularul pornește de la ziua nouă; cu el deschis, revenirea în tab (focus) după încă o zi mută data neatinsă
      await e.click(e.buton('+ Adaugă responsabil'))
      expect(e.d.querySelector('input[aria-label="De la"]').value).toBe('2026-12-02')
      acum = new Date('2026-12-02T22:00:30Z')     // 03.12 00:00:30
      await e.act(async () => { e.j.window.dispatchEvent(new e.j.window.Event('focus')) }); await e.asteapta()
      expect(e.d.querySelector('input[aria-label="De la"]').value).toBe('2026-12-03')
      // 3. fără niciun eveniment trece încă o zi: data neatinsă se ia din ceas la trimitere, nu ziua rămasă pe ecran
      acum = new Date('2026-12-03T22:00:30Z')     // 04.12 00:00:30
      await e.scrie(e.d.querySelector('select[aria-label="Angajat"]'), '103')
      await e.click(e.buton('Adaugă'))
      expect(e.sb.apeluri.find(a => a[0] === 'fn_ctc_responsabil_adauga')[1]).toEqual({ p_employee: 103, p_de_la: '2026-12-04', p_motiv: null })
    } finally { vi.useRealTimers() }
  })
  it('data aleasă de om rămâne cea aleasă, și peste miezul nopții', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] })
    try {
      let acum = new Date('2026-12-01T21:59:00Z')
      const e = await monteaza({ ceas: () => acum })
      await e.click(e.buton('+ Adaugă responsabil'))
      await e.scrie(e.d.querySelector('input[aria-label="De la"]'), '2026-12-10')
      acum = new Date('2026-12-01T22:00:30Z')
      await e.act(async () => { vi.advanceTimersByTime(30000) }); await e.asteapta()
      expect(e.d.querySelector('input[aria-label="De la"]').value).toBe('2026-12-10')
      await e.scrie(e.d.querySelector('select[aria-label="Angajat"]'), '104')
      await e.click(e.buton('Adaugă'))
      expect(e.sb.apeluri.find(a => a[0] === 'fn_ctc_responsabil_adauga')[1]).toEqual({ p_employee: 104, p_de_la: '2026-12-10', p_motiv: null })
    } finally { vi.useRealTimers() }
  })
})
