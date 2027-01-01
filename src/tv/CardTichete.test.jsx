// Cardul „🚧 Tichete de șantier” montat în jsdom cu un client Supabase FALS (fără rețea). Date sintetice.
// (1) migrarea neinstalată = cardul nu apare; (2) lista + butonul „Tichet nou” doar cu dreptul dat de server; (3) deschiderea: după „nu știm”
// se retrimite IDENTIC (aceeași cheie, aceeași cerere), câmpurile blocate; refuz sigur = cheie nouă la următoarea cerere; (4) închiderea
// refuzată de server își arată mesajul, tichetul se recitește; (5) L24: răspunsul listei proiectului vechi e ignorat.
// jsdom nu e dependență a proiectului: se caută în node_modules sau în REDARI_JSDOM_DIR. Fără el, suita e SĂRITĂ VIZIBIL.
import React from 'react'
import { afterEach, describe, it, expect, vi } from 'vitest'
import { createRequire } from 'node:module'
import path from 'node:path'
vi.mock('../lib/supabase.js', () => ({ supabase: { from: () => { throw new Error('fără rețea în test') } } }))
import CardTichete from './CardTichete.jsx'

let JSDOM = null
const surse = [import.meta.url, process.env.REDARI_JSDOM_DIR && path.join(process.env.REDARI_JSDOM_DIR, 'package.json')].filter(Boolean)
for (const s of surse) { try { JSDOM = createRequire(s)('jsdom').JSDOM; break } catch { /* următoarea sursă */ } }
if (!JSDOM) console.warn('[CardTichete.test] SĂRIT: lipsește jsdom (rulează cu REDARI_JSDOM_DIR=<dir cu jsdom instalat>)')
const dom = JSDOM ? describe : describe.skip

let curata = []
afterEach(() => { [...curata].reverse().forEach(f => f()); curata = [] })
const pauza = ms => new Promise(r => setTimeout(r, ms))

// client fals: rpc(nume, args) → handler(args) (valoare / { error } / Promise); from(tabel) → rânduri fixe (doar select)
function fals(rpc, tabele = {}) {
  const apeluri = []
  return {
    apeluri,
    rpc(nume, args) {
      apeluri.push({ nume, args: JSON.parse(JSON.stringify(args)) })
      const h = rpc[nume]
      if (!h) return Promise.resolve({ data: null, error: { code: 'PGRST202', message: 'lipsă' } })
      return Promise.resolve(h(args)).then(v => (v?.error ? { data: null, error: v.error } : { data: v, error: null }))
    },
    from(t) {
      apeluri.push({ nume: `from:${t}` })
      const b = { select: () => b, eq: () => b, order: () => b, then: (res, rej) => Promise.resolve({ data: tabele[t] || [], error: null }).then(res, rej) }
      return b
    },
  }
}

async function monteaza(props) {
  const j = new JSDOM('<!doctype html><div id="r" style="width:390px"></div>', { pretendToBeVisual: true, url: 'https://erp.local/executie' })
  const vechi = { window: globalThis.window, document: globalThis.document }
  Object.assign(globalThis, { window: j.window, document: j.window.document })
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  const { createRoot } = await import('react-dom/client')
  const act = React.act || (await import('react-dom/test-utils')).act
  const root = createRoot(j.window.document.getElementById('r'))
  const randeaza = async p => { await act(async () => { root.render(<CardTichete {...p} />) }) }
  await randeaza(props)
  const asteapta = async (ms = 0) => { await act(async () => { await pauza(ms); for (let i = 0; i < 50; i++) await Promise.resolve() }) }
  curata.push(() => { act(() => root.unmount()); Object.assign(globalThis, vechi) })
  const doc = j.window.document
  // valoarea unui câmp, ca la tastare (setter-ul nativ + evenimentul pe care îl ascultă React)
  const scrie = async (sel, v) => {
    const el = doc.querySelector(sel)
    const proto = el.tagName === 'SELECT' ? j.window.HTMLSelectElement.prototype : el.tagName === 'TEXTAREA' ? j.window.HTMLTextAreaElement.prototype : j.window.HTMLInputElement.prototype
    Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, v)
    await act(async () => { el.dispatchEvent(new j.window.Event(el.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true })) })
  }
  return {
    q: s => doc.querySelector(s), qa: s => [...doc.querySelectorAll(s)], text: () => doc.body.textContent, asteapta, randeaza, scrie,
    apasa: async s => { await act(async () => { doc.querySelector(s).click() }) },
  }
}

const P25 = { id: 25, cod_intern: 'TST-25' }
const T = (id, x = {}) => ({ id, tip: 'drum_blocat', titlu: `Tichet ${id}`, urgenta: 'normala', stare: 'deschis', termen: null, versiune: 1, nr_comentarii: 0, nr_atasamente: 0,
  poate_gestiona: true, responsabil_nume: null, tronson_cod: null, ...x })
const lista = (tichete, x = {}) => ({ ok: true, proiect_id: 25, azi: '2027-01-05', poate_deschide: true, deschise: tichete.filter(t => t.stare !== 'inchis').length,
  inchise_total: tichete.filter(t => t.stare === 'inchis').length, inchise_afisate: tichete.filter(t => t.stare === 'inchis').length, tichete, ...x })
const nr = (c, n) => c.apeluri.filter(a => a.nume === n).length

dom('CardTichete', () => {
  it('migrarea neinstalată: cardul nu apare (nicio eroare pe ecran)', async () => {
    const c = fals({})
    const m = await monteaza({ proiect: P25, client: c })
    await m.asteapta(10)
    expect(m.q('[data-card="tichete"]')).toBe(null)
    expect(m.text()).toBe('')
  })

  it('lista: deschisele întâi, urgențele numărate, termenul depășit marcat; „Tichet nou” doar cu dreptul dat de server', async () => {
    const date = lista([T(1, { urgenta: 'urgenta', termen: '2027-01-02' }), T(2), T(3, { stare: 'inchis', inchis_la: '2027-01-04T10:00:00Z' })])
    const c = fals({ fn_executie_tichete_lista: () => date })
    const m = await monteaza({ proiect: P25, client: c })
    await m.asteapta(10)
    expect(m.qa('[data-tichet]').map(x => x.getAttribute('data-tichet'))).toEqual(['1', '2'])
    expect(m.q('[data-tichete-urgente]').textContent).toBe('1 urgentă')
    expect(m.q('[data-tichet="1"]').textContent).toContain('(depășit)')
    expect(m.q('[data-tichet-nou-buton]')).not.toBe(null)
    await m.apasa('[data-filtru="inchise"]')
    expect(m.qa('[data-tichet]').map(x => x.getAttribute('data-tichet'))).toEqual(['3'])
    const c2 = fals({ fn_executie_tichete_lista: () => ({ ...date, poate_deschide: false }) })
    const m2 = await monteaza({ proiect: P25, client: c2 })
    await m2.asteapta(10)
    expect(m2.q('[data-tichet-nou-buton]')).toBe(null)
  })

  it('deschiderea: „nu știm” → retrimitere IDENTICĂ (aceeași cheie și cerere), câmpurile blocate; apoi lista se recitește', async () => {
    let raspuns = { error: { message: 'Failed to fetch' } }
    const c = fals({ fn_executie_tichete_lista: () => lista([]), fn_executie_tichet_deschide: () => raspuns,
      fn_executie_tichet_detalii: () => ({ ok: true, tichet: { ...T(9), deschis_de_nume: 'Cont Test' }, comentarii: [], comentarii_total: 0, atasamente: [], atasamente_total: 0, istoric: [], istoric_total: 0 }) },
    { employees: [{ id: 12, name: 'TEST PERSOANA' }], executie_tronsoane: [{ id: 1, cod: 'T1' }] })
    const m = await monteaza({ proiect: P25, client: c })
    await m.asteapta(10)
    await m.apasa('[data-tichet-nou-buton]')
    await m.asteapta(10)
    // validarea în ecran: fără tip / titlu nu pleacă nimic
    await m.apasa('[data-trimite-tichet]')
    expect(nr(c, 'fn_executie_tichet_deschide')).toBe(0)
    await m.scrie('[data-camp="tip"]', 'drum_blocat')
    await m.scrie('[data-camp="titlu"]', '  Drum   inundat ')
    await m.scrie('[data-camp="urgenta"]', 'urgenta')
    await m.scrie('[data-camp="responsabil"]', '12')
    await m.apasa('[data-trimite-tichet]')
    await m.asteapta(10)
    const d1 = c.apeluri.filter(a => a.nume === 'fn_executie_tichet_deschide')
    expect(d1).toHaveLength(1)
    expect(d1[0].args.p_date).toEqual({ proiect_id: 25, tip: 'drum_blocat', titlu: 'Drum inundat', descriere: null, urgenta: 'urgenta', termen: null,
      responsabil_employee_id: 12, tronson_id: null })
    expect(d1[0].args.p_cheie).toMatch(/^[0-9a-f-]{36}$/)
    expect(m.q('[data-mesaj-tichet="necunoscut"]')).not.toBe(null)
    expect(m.q('[data-camp="titlu"]').disabled).toBe(true)
    expect(m.q('[data-trimite-tichet]').textContent).toBe('Trimite din nou')
    raspuns = { ok: true, id: 9, versiune: 1, duplicat: true }
    const citiri = nr(c, 'fn_executie_tichete_lista')
    await m.apasa('[data-trimite-tichet]')
    await m.asteapta(10)
    const d2 = c.apeluri.filter(a => a.nume === 'fn_executie_tichet_deschide')
    expect(d2).toHaveLength(2)
    expect(d2[1].args).toEqual(d1[0].args)
    expect(m.q('[data-tichet-nou]')).toBe(null)
    expect(nr(c, 'fn_executie_tichete_lista')).toBe(citiri + 1)
  })

  it('refuz sigur al deschiderii: formularul se corectează, următoarea cerere are cheie NOUĂ', async () => {
    let raspuns = { error: { code: 'PT400', hint: 'TICHET_RESPONSABIL', message: 'Responsabilul ales nu e un angajat activ.' } }
    const c = fals({ fn_executie_tichete_lista: () => lista([]), fn_executie_tichet_deschide: () => raspuns }, { employees: [{ id: 12, name: 'TEST PERSOANA' }] })
    const m = await monteaza({ proiect: P25, client: c })
    await m.asteapta(10)
    await m.apasa('[data-tichet-nou-buton]')
    await m.asteapta(10)
    await m.scrie('[data-camp="tip"]', 'altul')
    await m.scrie('[data-camp="titlu"]', 'Test')
    await m.apasa('[data-trimite-tichet]')
    await m.asteapta(10)
    expect(m.q('[data-mesaj-tichet="refuz"]').textContent).toContain('Responsabilul ales nu e un angajat activ.')
    expect(m.q('[data-camp="titlu"]').disabled).toBe(false)
    raspuns = { ok: true, id: 10, versiune: 1, duplicat: false }
    await m.apasa('[data-trimite-tichet]')
    await m.asteapta(10)
    const d = c.apeluri.filter(a => a.nume === 'fn_executie_tichet_deschide')
    expect(d).toHaveLength(2)
    expect(d[1].args.p_cheie).not.toBe(d[0].args.p_cheie)
  })

  it('închiderea refuzată de server (fără explicație / dovadă): mesajul serverului, tichetul recitit, versiunea citită trimisă', async () => {
    const det = v => ({ ok: true, tichet: { ...T(5, { versiune: v }), deschis_de_nume: 'Cont Test' }, comentarii: [], comentarii_total: 0, atasamente: [], atasamente_total: 0,
      istoric: [{ id: 1, actiune: 'deschis', detalii: {}, autor_nume: 'Cont Test', la: '2027-01-05T08:00:00Z' }], istoric_total: 1 })
    const c = fals({ fn_executie_tichete_lista: () => lista([T(5, { versiune: 3 })]), fn_executie_tichet_detalii: () => det(3),
      fn_executie_tichet_inchide: () => ({ error: { code: 'PT400', hint: 'TICHET_INCHIDERE_FARA_DOVADA', message: 'Pentru închidere scrie o explicație sau atașează o poză de dovadă.' } }) })
    const m = await monteaza({ proiect: P25, client: c })
    await m.asteapta(10)
    await m.apasa('[data-tichet="5"] button')
    await m.asteapta(10)
    expect(m.q('[data-detalii-tichet="5"]')).not.toBe(null)
    await m.apasa('[data-actiune="inchide"]')
    const detaliiInainte = nr(c, 'fn_executie_tichet_detalii')
    await m.apasa('[data-confirma-inchidere]')
    await m.asteapta(10)
    const i = c.apeluri.find(a => a.nume === 'fn_executie_tichet_inchide')
    expect(i.args).toEqual({ p_tichet: 5, p_versiune: 3, p_explicatie: '' })
    expect(m.q('[data-mesaj-tichet="refuz"]').textContent).toContain('Pentru închidere scrie o explicație')
    expect(nr(c, 'fn_executie_tichet_detalii')).toBe(detaliiInainte + 1)
    await m.apasa('[data-istoric]')
    expect(m.q('[data-istoric-rand="1"]').textContent).toContain('a deschis tichetul')
  })

  it('fără drept de gestiune (spus de server): nu apar butoanele de schimbare, comentariul rămâne', async () => {
    const c = fals({ fn_executie_tichete_lista: () => lista([T(6, { poate_gestiona: false })], { poate_deschide: false }),
      fn_executie_tichet_detalii: () => ({ ok: true, tichet: { ...T(6, { poate_gestiona: false }) }, comentarii: [], comentarii_total: 0, atasamente: [], atasamente_total: 0, istoric: [], istoric_total: 0 }) })
    const m = await monteaza({ proiect: P25, client: c })
    await m.asteapta(10)
    await m.apasa('[data-tichet="6"] button')
    await m.asteapta(10)
    expect(m.q('[data-actiune]')).toBe(null)
    expect(m.q('[data-trimite-comentariu]')).not.toBe(null)
    expect(m.q('[data-incarca="poza"]')).not.toBe(null)
  })

  // ---- #1569 r2 (P2): conflictul la modificare ----
  // serverul fals face CAS pe versiune exact ca RPC-ul (altă versiune = PT409 / TICHET_VERSIUNE, nimic scris)
  const serverCas = (srv, extra = {}) => ({
    fn_executie_tichete_lista: () => lista([{ ...srv }]),
    fn_executie_tichet_detalii: () => ({ ok: true, tichet: { ...srv }, comentarii: [], comentarii_total: 0, atasamente: [], atasamente_total: 0, istoric: [], istoric_total: 0 }),
    fn_executie_tichet_modifica: a => {
      if (a.p_versiune !== srv.versiune) return { error: { code: 'PT409', hint: 'TICHET_VERSIUNE', message: 'Tichetul a fost schimbat între timp. Se reîncarcă.' } }
      Object.assign(srv, a.p_date); srv.versiune++
      return { ok: true, versiune: srv.versiune }
    },
    fn_executie_tichet_comenteaza: () => ({ ok: true, id: 1, duplicat: false }),
    ...extra,
  })
  const deschideModificare = async (m, id) => {
    await m.asteapta(10)
    await m.apasa(`[data-tichet="${id}"] button`)
    await m.asteapta(10)
    await m.apasa('[data-actiune="modifica"]')
    await m.asteapta(10)
  }
  const modificari = c => c.apeluri.filter(a => a.nume === 'fn_executie_tichet_modifica').map(a => a.args)

  it('P2: A schimbă termenul, B titlul între timp: conflict cu schimbarea lui B; confirmarea trimite DOAR termenul, pe versiunea nouă; titlul lui B rămâne', async () => {
    const srv = T(7, { versiune: 1, titlu: 'Titlu vechi', descriere: null, responsabil_employee_id: null, tronson_id: null })
    const c = fals(serverCas(srv), { employees: [], executie_tronsoane: [] })
    const m = await monteaza({ proiect: P25, client: c })
    await deschideModificare(m, 7)
    await m.scrie('[data-camp="termen"]', '2027-01-10')
    Object.assign(srv, { titlu: 'Titlul lui B' }); srv.versiune++        // B salvează între timp (altă sesiune)
    await m.apasa('[data-salveaza]')
    await m.asteapta(10)
    expect(modificari(c)).toEqual([{ p_tichet: 7, p_versiune: 1, p_date: { termen: '2027-01-10' } }])
    // nu s-a scris nimic; omul vede ce s-a schimbat și ce a schimbat el
    expect(srv).toMatchObject({ titlu: 'Titlul lui B', termen: null, versiune: 2 })
    expect(m.q('[data-conflict-camp="titlu"]').textContent).toContain('„Titlu vechi” → „Titlul lui B”')
    expect(m.q('[data-conflict-al-meu="termen"]').textContent).toContain('10.01.2027')
    expect(m.q('[data-salveaza]')).toBe(null)
    expect(m.q('[data-camp="titlu"]').disabled).toBe(true)
    await m.apasa('[data-confirma-conflict]')
    await m.asteapta(10)
    expect(modificari(c)[1]).toEqual({ p_tichet: 7, p_versiune: 2, p_date: { termen: '2027-01-10' } })
    expect(srv).toMatchObject({ titlu: 'Titlul lui B', termen: '2027-01-10', versiune: 3 })
    expect(m.q('[data-conflict]')).toBe(null)
    expect(m.q('[data-mesaj-tichet="ok"]').textContent).toContain('Tichetul a fost modificat.')
  })

  it('P2: o recitire a tichetului în timpul editării (comentariu) NU mută baza formularului: salvarea dă conflict, nu suprascrie titlul lui B', async () => {
    const srv = T(8, { versiune: 1, titlu: 'Titlu vechi', descriere: null, responsabil_employee_id: null, tronson_id: null })
    const c = fals(serverCas(srv), { employees: [], executie_tronsoane: [] })
    const m = await monteaza({ proiect: P25, client: c })
    await deschideModificare(m, 8)
    await m.scrie('[data-camp="termen"]', '2027-01-10')
    Object.assign(srv, { titlu: 'Titlul lui B' }); srv.versiune++
    await m.scrie('[data-camp="comentariu"]', 'văzut')
    await m.apasa('[data-trimite-comentariu]')           // recitește tichetul (versiunea 2 ajunge pe ecran)
    await m.asteapta(10)
    await m.apasa('[data-salveaza]')
    await m.asteapta(10)
    expect(modificari(c)).toEqual([{ p_tichet: 8, p_versiune: 1, p_date: { termen: '2027-01-10' } }])
    expect(srv.titlu).toBe('Titlul lui B')
    expect(m.q('[data-conflict]')).not.toBe(null)
    // renunțarea nu trimite nimic
    await m.apasa('[data-renunta-conflict]')
    await m.asteapta(10)
    expect(modificari(c)).toHaveLength(1)
    expect(srv).toMatchObject({ titlu: 'Titlul lui B', termen: null })
  })

  it('P2: „nu știm” la modificare, iar modificarea ajunsese: la reluare se recunoaște, fără a doua scriere', async () => {
    const srv = T(11, { versiune: 1, descriere: null, responsabil_employee_id: null, tronson_id: null })
    let prima = true
    const baza = serverCas(srv)
    const c = fals({ ...baza, fn_executie_tichet_modifica: a => { const r = baza.fn_executie_tichet_modifica(a); if (prima) { prima = false; return { error: { message: 'Failed to fetch' } } } return r } },
      { employees: [], executie_tronsoane: [] })
    const m = await monteaza({ proiect: P25, client: c })
    await deschideModificare(m, 11)
    await m.scrie('[data-camp="termen"]', '2027-01-10')
    await m.apasa('[data-salveaza]')
    await m.asteapta(10)
    expect(m.q('[data-mesaj-tichet="necunoscut"]')).not.toBe(null)
    expect(srv).toMatchObject({ termen: '2027-01-10', versiune: 2 })
    await m.apasa('[data-salveaza]')
    await m.asteapta(10)
    expect(modificari(c)).toHaveLength(2)
    expect(modificari(c)[1].p_versiune).toBe(1)              // aceeași bază → CAS refuză, nimic scris de două ori
    expect(srv.versiune).toBe(2)
    expect(m.q('[data-conflict]')).toBe(null)
    expect(m.q('[data-mesaj-tichet="ok"]').textContent).toContain('era deja salvată')
  })

  // ---- #1569 r2 (P3): răspunsuri întârziate după schimbarea lucrării / închiderea tichetului ----
  it('P3: deschiderea din proiectul 25 răspunde după trecerea pe 26: nu citește lista lui 25, nu deschide tichetul, lista lui 26 apare', async () => {
    let elibDeschide, elib26
    const c = fals({
      fn_executie_tichete_lista: a => (a.p_proiect === 25 ? lista([])
        : new Promise(r => { elib26 = () => r(lista([T(2, { titlu: 'Din proiectul nou' })], { proiect_id: 26 })) })),
      fn_executie_tichet_deschide: () => new Promise(r => { elibDeschide = () => r({ ok: true, id: 9, versiune: 1, duplicat: false }) }),
    }, { employees: [], executie_tronsoane: [] })
    const m = await monteaza({ proiect: P25, client: c })
    await m.asteapta(10)
    await m.apasa('[data-tichet-nou-buton]')
    await m.asteapta(10)
    await m.scrie('[data-camp="tip"]', 'drum_blocat')
    await m.scrie('[data-camp="titlu"]', 'Drum inundat')
    await m.apasa('[data-trimite-tichet]')
    await m.asteapta(10)
    await m.randeaza({ proiect: { id: 26 }, client: c })
    await m.asteapta(10)
    const lista25 = () => c.apeluri.filter(a => a.nume === 'fn_executie_tichete_lista' && a.args.p_proiect === 25).length
    const inainte = lista25()
    elibDeschide()
    await m.asteapta(10)
    elib26()
    await m.asteapta(10)
    expect(m.text()).toContain('Din proiectul nou')
    expect(lista25()).toBe(inainte)
    expect(nr(c, 'fn_executie_tichet_detalii')).toBe(0)
  })

  it('P3: tichetul închis cât se salvează o modificare: răspunsul nu mai recitește tichetul și nici lista', async () => {
    const srv = T(12, { versiune: 1, descriere: null, responsabil_employee_id: null, tronson_id: null })
    let elib
    const baza = serverCas(srv)
    const c = fals({ ...baza, fn_executie_tichet_modifica: a => new Promise(r => { elib = () => r(baza.fn_executie_tichet_modifica(a)) }) },
      { employees: [], executie_tronsoane: [] })
    const m = await monteaza({ proiect: P25, client: c })
    await deschideModificare(m, 12)
    await m.scrie('[data-camp="termen"]', '2027-01-10')
    await m.apasa('[data-salveaza]')
    await m.asteapta(10)
    await m.apasa('[data-tichet="12"] button')              // închide tichetul (detaliile se demontează)
    await m.asteapta(10)
    expect(m.q('[data-detalii-tichet]')).toBe(null)
    const [l0, d0] = [nr(c, 'fn_executie_tichete_lista'), nr(c, 'fn_executie_tichet_detalii')]
    elib()
    await m.asteapta(10)
    expect([nr(c, 'fn_executie_tichete_lista'), nr(c, 'fn_executie_tichet_detalii')]).toEqual([l0, d0])
    expect(m.q('[data-card="tichete"]')).not.toBe(null)
  })

  it('L24: schimbarea proiectului cât se citește lista: răspunsul vechi e ignorat', async () => {
    let elibereaza25
    const c = fals({ fn_executie_tichete_lista: a => (a.p_proiect === 25
      ? new Promise(r => { elibereaza25 = () => r(lista([T(1, { titlu: 'Din proiectul vechi' })])) })
      : lista([T(2, { titlu: 'Din proiectul nou' })], { proiect_id: 26 })) })
    const m = await monteaza({ proiect: P25, client: c })
    await m.randeaza({ proiect: { id: 26 }, client: c })
    await m.asteapta(10)
    elibereaza25()
    await m.asteapta(10)
    expect(m.text()).toContain('Din proiectul nou')
    expect(m.text()).not.toContain('Din proiectul vechi')
  })
})
