// Teste de ecran pentru fila „👥 Echipe” (jsdom + react-dom, client Supabase FALS cu date SINTETICE). Fără jsdom (REDARI_JSDOM_DIR) suita e SĂRITĂ VIZIBIL.
// Clientul fals ARUNCĂ la orice scriere (insert / update / upsert / delete / rpc / storage / functions) și le numără: fiecare test se încheie cu 0 scrieri.
import React from 'react'
import { afterEach, describe, it, expect } from 'vitest'
import { createRequire } from 'node:module'
import path from 'node:path'
import EchipeTab from './EchipeTab.jsx'
import { poatePleca, armeazaInapoi } from './gardaParasire.js'
import * as XLSXmod from 'xlsx-js-style'
import { creeazaMotorChat, stocareMemorie } from '../chat/chatMotor.js'
import { serverFals, mediuFals as mediuChat, U1 } from '../chat/chatFals.testutil.js'
import { cuDocumente, clientDoc, xhrFals } from '../chat/chatDocumenteFals.testutil.js'
import { serverFals as serverPlanFals } from './echipeServerFals.testutil.js'

const XLSX = XLSXmod.default || XLSXmod

let JSDOM = null
for (const s of [import.meta.url, process.env.REDARI_JSDOM_DIR && path.join(process.env.REDARI_JSDOM_DIR, 'package.json')].filter(Boolean)) { try { JSDOM = createRequire(s)('jsdom').JSDOM; break } catch { /* următoarea sursă */ } }
if (!JSDOM) console.warn('[EchipeTab.test] SĂRIT: lipsește jsdom (rulează cu REDARI_JSDOM_DIR=<dir cu jsdom instalat>)')
const dom = JSDOM ? describe : describe.skip

const ACUM = () => new Date('2027-03-24T09:00:00Z')   // miercuri; săptămâna 22–28.03.2027 (cu trecerea la ora de vară); luni și marți = trecute
const PROIECT = { id: 7, cod_intern: 'P-TEST', nume: 'Proiect sintetic' }
const per = (o = {}) => ({ data_start: '2027-03-01', data_end: '2027-04-30', proiect_id: 7, ...o })
let idP = 0
const pon = (employee_id, date, norma = null, ora = '07:00', site_id = 4) => ({ id: ++idP, employee_id, date, norma, site_id, created_at: `${date}T${ora}:00Z` })
function tabeleDeBaza() {
  idP = 0
  return {
    executie_proiecte: [{ id: 7, cod_intern: 'P-TEST', nume: 'Proiect sintetic', site_id: 4 }, { id: 8, cod_intern: 'P-ALT', nume: 'Alt proiect', site_id: 5 }],
    executie_alocari_personal: [
      per({ id: 1, employee_id: 101, meserie: 'sudor' }), per({ id: 2, employee_id: 102, meserie: 'muncitor_izolator' }),
      per({ id: 3, employee_id: 103, meserie: 'muncitor_izolator' }), per({ id: 4, employee_id: 104, meserie: 'sofer' }),
      per({ id: 5, employee_id: 105, meserie: 'sudor' }), per({ id: 6, employee_id: 103, proiect_id: 8 }),
    ],
    employees: [101, 102, 103, 104, 105, 106, 107].map(id => ({ id, name: 'Om ' + id, functie: id === 101 || id === 105 ? 'Sudor' : 'Muncitor', active: true })),
    // pontajul șantierului 4: vineri 19 (ziua de referință a săptămânii), luni 22, marți 23 complete; miercuri 24 parțial (106 nou, 101 în CO, 103 încă nepontat);
    // vineri 26: doar 104 (echipa C în instruiri) — de acolo pornește săptămâna 29.03
    pontaj_records: [
      ...['2027-03-19', '2027-03-22', '2027-03-23'].flatMap(z => [pon(104, z, null, '06:50'), pon(101, z), pon(102, z, null, '07:01'), pon(103, z, null, '07:02'), pon(105, z, null, '07:03')]),
      pon(104, '2027-03-24', null, '06:40'), pon(102, '2027-03-24'), pon(105, '2027-03-24'), pon(106, '2027-03-24', null, '07:30'), pon(101, '2027-03-24', 'CO'),
      pon(104, '2027-03-26'), pon(101, '2027-03-19', null, '07:00', 5),
    ],
    instruiri_prezenta: [{ id: 1, proiect_id: 7, data: '2027-03-19', employee_id: 101, echipa: 'A', prezent: true }, { id: 2, proiect_id: 7, data: '2027-03-19', employee_id: 102, echipa: 'A', prezent: true },
      { id: 3, proiect_id: 7, data: '2027-03-19', employee_id: 103, echipa: 'B', prezent: true }, { id: 4, proiect_id: 7, data: '2027-03-19', employee_id: 105, echipa: 'B', prezent: true },
      { id: 5, proiect_id: 7, data: '2027-03-19', employee_id: 104, echipa: null, prezent: true }, { id: 6, proiect_id: 7, data: '2027-03-26', employee_id: 104, echipa: 'C', prezent: true }],
    logistica_alocari: [{ id: 50, active_id: 201, site_id: 4, status: 'aprobata', data_start: '2027-01-01', data_end: null, data_finalizare: null },
      { id: 51, active_id: 202, site_id: 4, status: 'aprobata', data_start: '2027-01-01', data_end: null, data_finalizare: null },
      { id: 52, active_id: 203, site_id: 4, status: 'aprobata', data_start: '2027-01-01', data_end: null, data_finalizare: null }],
    logistica_active: [{ id: 201, nr_inmatriculare: null, nr_inventar: 'U1', marca: 'Marca', model: 'A', categorie_id: 1, stare: 'Functional', vandut: false, non_motor: false },
      { id: 202, nr_inmatriculare: null, nr_inventar: 'U2', marca: 'Marca', model: 'B', categorie_id: 1, stare: 'Nefunctional', vandut: false, non_motor: false },
      { id: 203, nr_inmatriculare: 'TEST-01', marca: 'Marca', model: 'C', categorie_id: 2, stare: 'Functional', vandut: false, non_motor: false },
      { id: 204, nr_inmatriculare: null, nr_inventar: 'U4', marca: 'Marca', model: 'D', categorie_id: 1, stare: 'Functional', vandut: false, non_motor: false },
      { id: 205, nr_inmatriculare: null, nr_inventar: 'R5', marca: 'Marca', model: 'E', categorie_id: 3, stare: 'Functional', vandut: false, non_motor: true },
      { id: 206, nr_inmatriculare: null, nr_inventar: 'U6', marca: 'Marca', model: 'F', categorie_id: 1, stare: 'Functional', vandut: true, data_vanzare: '2027-01-10', non_motor: false }],
    logistica_categorii: [{ id: 1, tip: 'Excavator' }, { id: 2, tip: 'Autoturism' }, { id: 3, tip: 'Remorcă' }],
    // alimentări: pe șantierul 4 în 23, 22, 20 (zilele „recente”) și 01.03 (veche); 203 alimentată apoi pe șantierul 5; o alimentare fără șantier
    logistica_alimentari: [{ id: 1, active_id: 201, site_id: 4, data_alimentare: '2027-03-23' }, { id: 2, active_id: 203, site_id: 4, data_alimentare: '2027-03-22' },
      { id: 3, active_id: 203, site_id: 5, data_alimentare: '2027-03-24' }, { id: 4, active_id: 204, site_id: 4, data_alimentare: '2027-03-20' },
      { id: 5, active_id: 202, site_id: 4, data_alimentare: '2027-03-01' }, { id: 6, active_id: 204, site_id: null, data_alimentare: '2027-03-10' }],
    v_declaratie_tehnica_status: [{ activ_id: 201, clasa: 'utilaj', service_ok: true, itp_ok: false, itp_exp: null }, { activ_id: 202, clasa: 'utilaj', service_ok: true },
      { activ_id: 203, clasa: 'auto', service_ok: true, itp_ok: true, itp_exp: '2027-03-25' }, { activ_id: 204, clasa: 'utilaj', service_ok: true }, { activ_id: 205, clasa: 'tractat', service_ok: true, itp_ok: true, itp_exp: '2028-01-01' }],
    hr_cereri_concediu: [{ id: 1, employee_id: 102, data_start: '2027-03-24', data_sfarsit: '2027-03-26', status: 'aprobata' }],
    hr_autorizatii_tipuri: [{ id: 9, categorie: 'sudura' }],
    hr_autorizatii: [{ id: 1, employee_id: 101, tip_id: 9, data_expirare: '2028-01-01', fara_expirare: false, inlocuita_de_id: null, deleted_at: null }],
  }
}
// client fals: citiri cu filtrele folosite de echipePlanDate.js (inclusiv `or(...)` pe șantier / dată de final); ORICE scriere = excepție + înregistrată.
// `erori` se poate schimba în timpul testului (citire eșuată la încărcarea următoare); `limita` = plafonul serverului (ca max-rows).
// `server` (echipeServerFals.testutil.js) = migrarea 20270328a „aplicată”: citirea și salvarea planului merg la serverul fals (salvările se numără
// separat, în server.apeluriSalvare). FĂRĂ `server` = migrarea neaplicată: citirea răspunde „funcția nu există” (PGRST202), ca PostgREST,
// iar orice alt rpc (inclusiv salvarea) e scriere interzisă.
function clientFals({ T = tabeleDeBaza(), erori = {}, poarta = null, limita = 1000, sesiune = { user: { id: 'uid-sintetic' } }, server = null } = {}) {
  const scrieri = [], citiri = [], rpcuri = []
  const scrie = nume => (...a) => { scrieri.push([nume, ...a]); throw new Error('SCRIERE INTERZISĂ: ' + nume) }
  const rpc = (nume, args) => {
    rpcuri.push(nume)
    if (nume === 'fn_executie_plan_citeste') {
      return server ? server.citeste(args)
        : Promise.resolve({ data: null, status: 404, error: { code: 'PGRST202', message: 'Could not find the function public.fn_executie_plan_citeste(p_luni, p_proiect, p_resurse) in the schema cache', hint: null, details: null } })
    }
    if (nume === 'fn_executie_plan_salveaza_lot' && server) return server.salveaza(args)
    return scrie('rpc')(nume, args)
  }
  const conditie = s => {
    const [c, op, ...rest] = s.split('.'), v = rest.join('.')
    if (op === 'is' && v === 'null') return r => r[c] == null
    if (op === 'neq') return r => r[c] != null && String(r[c]) !== v
    if (op === 'gte') return r => r[c] != null && r[c] >= v
    throw new Error('filtru or() necunoscut în clientul fals: ' + s)
  }
  const from = t => {
    const f = [], cols = [], ops = []   // ops = filtrele folosite (poarta poate ținti o anumită citire)
    let lim = Infinity, unul = false
    const q = {
      select: () => q, order: () => q, limit: n => { lim = n; return q },
      eq: (c, v) => { f.push(r => r[c] === v); return q }, neq: (c, v) => { f.push(r => r[c] != null && r[c] !== v); return q },
      in: (c, v) => { cols.push(c); f.push(r => v.includes(r[c])); return q }, gt: (c, v) => { f.push(r => r[c] > v); return q },
      lte: (c, v) => { f.push(r => r[c] != null && r[c] <= v); return q }, gte: (c, v) => { f.push(r => r[c] != null && r[c] >= v); return q },
      lt: (c, v) => { ops.push('lt'); f.push(r => r[c] != null && r[c] < v); return q },
      is: (c, v) => { f.push(r => (r[c] ?? null) === v); return q },
      not: (c, op, v) => { if (op !== 'is' || v !== null) throw new Error('filtru not() necunoscut în clientul fals'); f.push(r => r[c] != null); return q },
      or: s => { const ps = s.split(',').map(conditie); f.push(r => ps.some(p => p(r))); return q },
      maybeSingle: () => { unul = true; return q },
      insert: scrie(t + '.insert'), update: scrie(t + '.update'), upsert: scrie(t + '.upsert'), delete: scrie(t + '.delete'),
      then: (a, b) => {
        citiri.push(t)
        const rezolva = () => {
          // `erori['tabel']` = orice citire din tabel; `erori['tabel#coloana']` = doar citirile cu `.in(coloana, …)` (ex. verificarea pe utilaje)
          const e = erori[t] || cols.map(c => erori[t + '#' + c]).find(Boolean)
          if (e) return { data: null, error: { message: e } }
          // antetul săptămânii (cine / când a salvat) stă în serverul fals, ca să rămână legat de salvări
          const sursaRanduri = t === 'executie_plan_saptamani' && server
            ? Object.values(server.saptamani).map(w => ({ id: w.saptamana_id, modificat_de: w.modificat_de, modificat_la: w.modificat_la })) : (T[t] || [])
          const r = sursaRanduri.filter(x => f.every(p => p(x))).sort((x, y) => (x.id ?? 0) - (y.id ?? 0)).slice(0, Math.min(lim, limita)).map(x => ({ ...x }))
          return { data: unul ? r[0] || null : r, error: null }
        }
        const g = poarta && poarta(t, f, ops)
        return (g ? g.then(rezolva) : Promise.resolve(rezolva())).then(a, b)
      },
    }
    return q
  }
  return { scrieri, citiri, rpcuri, erori, from, auth: { getSession: async () => ({ data: { session: sesiune }, error: null }) }, rpc, storage: { from: () => ({ upload: scrie('storage.upload'), remove: scrie('storage.remove') }) }, functions: { invoke: scrie('functions.invoke') } }
}

let curata = []
afterEach(() => { [...curata].reverse().forEach(f => f()); curata = [] })
async function monteaza(client, props = {}) {
  const j = new JSDOM('<!doctype html><div id="r"></div>', { pretendToBeVisual: true, url: 'https://erp.test/executie?proiect=7&tab=echipe' })
  const vechi = { window: globalThis.window, document: globalThis.document }
  Object.assign(globalThis, { window: j.window, document: j.window.document }); globalThis.IS_REACT_ACT_ENVIRONMENT = true
  const { createRoot } = await import('react-dom/client'); const act = React.act || (await import('react-dom/test-utils')).act
  const root = createRoot(j.window.document.getElementById('r')); const d = j.window.document
  j.window.scrollBy = () => {}
  const confirmari = []
  j.window.confirm = m => { confirmari.push(m); return j.window.__raspuns !== false }
  const asteapta = async () => { await act(async () => { for (let i = 0; i < 60; i++) await Promise.resolve() }) }
  await act(async () => { root.render(<EchipeTab proiect={PROIECT} client={client} isOwner acum={ACUM} intarziereTactil={40} {...props} />) }); await asteapta()
  curata.push(() => { act(() => root.unmount()); Object.assign(globalThis, vechi) })
  const q = s => d.querySelector(`[data-test="${s}"]`)
  const apasa = async el => { await act(async () => { el.dispatchEvent(new j.window.MouseEvent('click', { bubbles: true })) }); await asteapta() }
  const alege = async (sel, val) => { const set = Object.getOwnPropertyDescriptor(j.window.HTMLSelectElement.prototype, 'value').set; await act(async () => { set.call(sel, val); sel.dispatchEvent(new j.window.Event('change', { bubbles: true })) }); await asteapta() }
  const scrieText = async (inp, val) => { const set = Object.getOwnPropertyDescriptor(j.window.HTMLInputElement.prototype, 'value').set; await act(async () => { set.call(inp, val); inp.dispatchEvent(new j.window.Event('input', { bubbles: true })) }); await asteapta() }
  const card = c => d.querySelector(`[data-cartonas="${c}"]`)
  const coloanaLui = c => card(c)?.closest('[data-coloana]')?.getAttribute('data-coloana') ?? null
  const sectiuneaLui = c => card(c)?.closest('[data-sectiune]')?.getAttribute('data-sectiune') ?? null
  const coloana = id => { const el = d.querySelector(`[data-coloana="${id}"]`); if (el && el.getAttribute('data-coloana') !== id) throw new Error('selector greșit pentru coloana ' + id); return el }
  const coloaneIds = () => [...d.querySelectorAll('[data-coloana]')].map(e => e.getAttribute('data-coloana'))
  // evenimente pointer (jsdom nu are PointerEvent: MouseEvent cu pointerId / pointerType puse pe instanță)
  const pointer = async (tip, tinta, { x = 300, y = 300, pointerType = 'mouse', id = 1, primar = true } = {}) => {
    const ev = new j.window.MouseEvent(tip, { bubbles: true, cancelable: true, clientX: x, clientY: y, button: 0 })
    Object.defineProperty(ev, 'pointerId', { value: id }); Object.defineProperty(ev, 'pointerType', { value: pointerType }); Object.defineProperty(ev, 'isPrimary', { value: primar })
    await act(async () => { tinta.dispatchEvent(ev) }); await asteapta()
  }
  const subDeget = el => { d.elementFromPoint = () => el }
  const tasta = async k => { await act(async () => { d.body.dispatchEvent(new j.window.KeyboardEvent('keydown', { key: k, bubbles: true })) }); await asteapta() }
  const doarma = ms => act(async () => { await new Promise(r => setTimeout(r, ms)) })
  const fereastra = async tip => { await act(async () => { j.window.dispatchEvent(new j.window.Event(tip)) }); await asteapta() }
  const telefon = async () => { Object.defineProperty(j.window, 'innerWidth', { value: 390, configurable: true }); await fereastra('resize') }
  return { j, d, q, act, apasa, alege, scrieText, card, coloanaLui, sectiuneaLui, coloana, coloaneIds, pointer, subDeget, tasta, doarma, fereastra, telefon, asteapta, confirmari, text: () => d.body.textContent }
}
// tras cu mouse-ul: apăsare pe cartonaș, mișcare peste 5 px, eliberare peste țintă
async function trageMouse(u, cheie, tinta) {
  await u.pointer('pointerdown', u.card(cheie), { x: 100, y: 300 })
  u.subDeget(tinta)
  await u.pointer('pointermove', u.d.body, { x: 130, y: 310 })
  await u.pointer('pointerup', u.d.body, { x: 130, y: 310 })
}

dom('EchipeTab — fila „👥 Echipe” (doar citiri + simulare; echipele rămân de pe o zi pe alta)', () => {
  it('fără acces la proiect: fila nu se încarcă (doar mesajul), nicio citire și nicio scriere', async () => {
    const c = clientFals(); const u = await monteaza(c, { isOwner: false })
    expect(u.q('echipe-ascunsa').textContent).toMatch(/nu are acces la fila/)
    expect(u.q('echipe-tab')).toBeNull(); expect(c.citiri).toEqual([]); expect(c.scrieri).toEqual([])
  })
  it('fără zi planificată: echipele pornesc din ultima zi cu pontaj (instruiri A / B); banda „Preluat din”; modul implicit „de la ziua asta încolo”', async () => {
    const c = clientFals(); const u = await monteaza(c)
    expect(u.q('saptamana').textContent).toBe('22.03 – 28.03.2027')
    expect(u.q('banda-preluare').textContent).toMatch(/Preluat din vineri 19\.03\.2027 \(ultima zi normală de lucru; echipele din instruiri\)/)
    expect(u.coloaneIds()).toEqual(['nealocati', 'p:A', 'p:B'])
    expect(u.coloanaLui('o:101')).toBe('p:A'); expect(u.coloanaLui('o:102')).toBe('p:A'); expect(u.coloanaLui('o:103')).toBe('p:B'); expect(u.coloanaLui('o:105')).toBe('p:B')
    expect(u.q('mod-de_la').getAttribute('aria-pressed')).toBe('true'); expect(u.q('mod-saptamana').getAttribute('aria-pressed')).toBe('false')
    expect([...u.d.querySelectorAll('[data-test^="mod-"]')].map(e => e.getAttribute('data-test'))).toEqual(['mod-de_la', 'mod-zi', 'mod-saptamana'])
    expect(u.q('zi-2').getAttribute('aria-pressed')).toBe('true')   // azi = miercuri
    expect(u.q('zi-0').textContent).toMatch(/🔒/); expect(u.q('zi-2').textContent).not.toMatch(/🔒/)
    const s = u.q('buton-salveaza'); expect(s.disabled).toBe(true); expect(u.text()).toContain('Salvarea vine în pasul următor')
    expect(u.q('copiaza')).toBeNull()   // „Copiază săptămâna trecută” a fost înlocuit de preluarea automată
    expect(c.scrieri).toEqual([])
  })
  it('oamenii: nou pontat azi sus cu „nou”; absent rămâne în echipă marcat; nepontatul din echipă = „nepontat <zi>”; restul pliat la „Alți angajați”', async () => {
    const c = clientFals(); const u = await monteaza(c)
    const nea = u.coloana('nealocati')
    expect([...nea.querySelectorAll('[data-sectiune]')].map(e => e.getAttribute('data-sectiune'))).toEqual(['noi', 'pontati', 'alti', 'recente', 'fara_recenta', 'fara_alimentare'])
    expect(u.sectiuneaLui('o:106')).toBe('noi'); expect(u.card('o:106').querySelector('[data-marcaj="nou"]').textContent).toBe('nou')
    expect(u.sectiuneaLui('o:104')).toBe('pontati'); expect(nea.querySelector('[data-test="sectiune-pontati"]').textContent).toMatch(/Pontați 23\.03/)
    expect(u.coloanaLui('o:101')).toBe('p:A'); expect(u.card('o:101').querySelector('[data-marcaj="absent"]').textContent).toBe('absent')
    expect(u.card('o:103').querySelector('[data-marcaj="nepontat"]').textContent).toBe('nepontat 24.03')
    expect(u.card('o:107')).toBeNull(); expect(u.q('sectiune-alti').getAttribute('aria-expanded')).toBe('false')   // pliat
    await u.apasa(u.q('sectiune-alti')); expect(u.sectiuneaLui('o:107')).toBe('alti')
    // marți (trecut): referința = luni, nimeni „nou”
    await u.apasa(u.q('zi-1'))
    expect(u.sectiuneaLui('o:106')).toBe('alti'); expect(u.card('o:106').querySelector('[data-marcaj="nou"]') === null).toBe(true)
    expect(u.q('zi-blocata').textContent).toMatch(/marți 23\.03\.2027 a trecut/)
    expect(c.scrieri).toEqual([])
  })
  it('utilajele: „Alimentate recent” deschisă (după ultima alimentare), celelalte pliate; remorca separat; vândutul lipsește; alt șantier = avertisment', async () => {
    const c = clientFals(); const u = await monteaza(c)
    const rec = u.d.querySelector('[data-sectiune="recente"]')
    expect([...rec.querySelectorAll('[data-cartonas]')].map(e => e.getAttribute('data-cartonas'))).toEqual(['u:201', 'm:203', 'u:204'])
    expect(u.card('u:201').querySelector('[data-marcaj="alimentare"]').textContent).toBe('alimentat ieri')
    expect(u.card('m:203').querySelector('[data-marcaj="alt_santier"]').textContent).toBe('ultima alimentare pe alt șantier')
    expect(u.card('m:203').textContent).not.toMatch(/șantierul 5|P-ALT/)
    expect(u.card('u:202')).toBeNull(); expect(u.q('sectiune-fara_recenta').textContent).toMatch(/Fără alimentare recentă \(1\)/)
    expect(u.q('sectiune-fara_alimentare').textContent).toMatch(/Fără alimentare \(remorci etc\.\) \(1\)/)
    await u.apasa(u.q('sectiune-fara_alimentare')); expect(u.sectiuneaLui('u:205')).toBe('fara_alimentare')
    expect(u.card('u:206')).toBeNull(); expect(u.text()).not.toMatch(/U6/)   // vândut înaintea săptămânii
    // căutarea caută în toate secțiunile, inclusiv cele pliate
    await u.scrieText(u.q('cautare'), 'u2')
    expect(u.sectiuneaLui('u:202')).toBe('fara_recenta')
    await u.scrieText(u.q('cautare'), 'om 107'); expect(u.sectiuneaLui('o:107')).toBe('alti')
    expect(c.scrieri).toEqual([])
  })
  it('avertismentele: pe cartonaș și în rezumat; fără alocare oficială = doar notă (nu avertisment); date necitite = „neverificat”', async () => {
    const c = clientFals(); const u = await monteaza(c)
    expect(u.card('o:102').textContent).toMatch(/concediu aprobat/); expect(u.card('o:105').textContent).toMatch(/fără autorizație/)
    expect(u.card('o:103').textContent).toMatch(/P-ALT/)
    expect(u.q('rezumat-grav').textContent).toBe('⛔ 3 grave')   // doar cei din echipe: 102, 103, 105
    expect(u.card('o:101').querySelector('[data-avertismente]')).toBeNull()
    // 106 nu are alocare oficială: nota stă doar în detalii (title), nu pe cartonaș
    expect(u.card('o:106').querySelector('[data-avertismente]')).toBeNull(); expect(u.card('o:106').getAttribute('title')).toMatch(/Fără alocare oficială pe proiect/)
    expect(u.q('rezumat').textContent).toMatch(/✓ concedii/); expect(u.q('rezumat').textContent).toMatch(/✓ pontajul/); expect(u.q('rezumat').textContent).toMatch(/✓ alimentările/)
    const c2 = clientFals({ erori: { hr_cereri_concediu: 'permission denied', v_declaratie_tehnica_status: 'timeout' } }); const v = await monteaza(c2)
    expect(v.q('rezumat').textContent).toMatch(/\? concedii: neverificat \(permission denied\)/)
    expect(v.q('rezumat').textContent).toMatch(/\? stare \/ ITP utilaje: neverificat \(timeout\)/)
    expect(v.card('o:102').textContent).toMatch(/Concediile nu s-au putut verifica/)
    expect(v.card('m:203').textContent).toMatch(/ITP \/ revizia nu s-au putut verifica/)
    const c3 = clientFals({ erori: { employees: 'conexiune căzută' } }); const w = await monteaza(c3)
    expect(w.q('echipe-eroare').textContent).toMatch(/conexiune căzută/); expect(w.d.querySelector('[data-coloana]')).toBeNull()
  })
  it('dublurile pe alte proiecte / șantiere se văd și în zilele FĂRĂ alocare oficială aici; citirea lor eșuată = „neverificat” pe cartonașe', async () => {
    const T = tabeleDeBaza()
    T.executie_alocari_personal.push({ id: 7, employee_id: 106, proiect_id: 8, data_start: '2027-03-24', data_end: '2027-03-24' })   // 106: fără alocare aici, miercuri pe alt proiect
    T.logistica_alocari.push({ id: 53, active_id: 204, site_id: 5, status: 'aprobata', data_start: '2027-03-24', data_end: '2027-03-24', data_finalizare: null })   // 204: nealocat aici, miercuri pe alt șantier
    const u = await monteaza(clientFals({ T }))
    expect(u.card('o:106').querySelector('[data-avertismente]').textContent).toMatch(/P-ALT/)
    expect(u.card('u:204').querySelector('[data-avertismente]').textContent).toMatch(/alt șantier/)
    await trageMouse(u, 'o:106', u.coloana('p:A')); expect(u.q('confirmare').textContent).toMatch(/P-ALT/)   // gravul se confirmă
    await u.apasa(u.q('confirmare-nu')); expect(u.coloanaLui('o:106')).toBe('nealocati')
    await u.apasa(u.q('zi-3')); expect(u.card('o:106').querySelector('[data-avertismente]')).toBeNull()   // joi: nimic
    // citirea alocărilor utilajelor pe alte șantiere eșuează: cartonașele utilajelor = „neverificat”, oamenii nu
    const v = await monteaza(clientFals({ T: tabeleDeBaza(), erori: { 'logistica_alocari#active_id': 'timeout' } }))
    expect(v.q('echipe-eroare')).toBeNull()
    expect(v.q('rezumat').textContent).toMatch(/\? dubluri pe alte proiecte: neverificat \(timeout\)/)
    expect(v.card('u:201').textContent).toMatch(/Dublurile pe alte proiecte nu s-au putut verifica/)
    expect(v.card('o:104').textContent).not.toMatch(/Dublurile pe alte proiecte/)
  })
  it('vederea ITP răspunde fără eroare dar OMITE o mașină: rezumatul spune „neverificat” (nu „✓ toate verificările”), și pe telefon', async () => {
    const T = tabeleDeBaza(); T.v_declaratie_tehnica_status = T.v_declaratie_tehnica_status.filter(s => s.activ_id !== 203)
    const u = await monteaza(clientFals({ T }))
    expect(u.q('rezumat').textContent).toMatch(/\? stare \/ ITP utilaje: neverificat \(1 utilaj \/ mașină lipsește din verificare\)/)
    expect(u.card('m:203').textContent).toMatch(/ITP \/ revizia nu s-au putut verifica/)
    const v = await monteaza(clientFals({ T: tabeleDeBaza() }))
    expect(v.q('rezumat').textContent).toMatch(/✓ stare \/ ITP utilaje/)
    // pe telefon: cu ITP-ul incomplet NU apare „✓ toate verificările”; cu datele complete apare
    await u.telefon(); expect(u.q('toate-verificarile')).toBeNull(); expect(u.q('rezumat').textContent).toMatch(/stare \/ ITP utilaje: neverificat/)
    await v.telefon(); expect(v.q('toate-verificarile')).not.toBeNull(); expect(v.q('resurse-neverificate')).toBeNull()
  })
  it('„✓ toate verificările” doar dacă FIECARE resursă a zilei e verificată: un sudor din Nealocați cu autorizație fără dată îl oprește', async () => {
    const T = tabeleDeBaza()
    T.employees = T.employees.map(e => (e.id === 106 ? { ...e, functie: 'Sudor' } : e))
    T.hr_autorizatii.push({ id: 2, employee_id: 106, tip_id: 9, data_expirare: null, fara_expirare: false, inlocuita_de_id: null, deleted_at: null })
    const u = await monteaza(clientFals({ T })); await u.telefon()
    expect(u.coloanaLui('o:106')).toBe('nealocati')   // nu e în echipe: contorul „în echipe” rămâne 0
    expect(u.q('rezumat').textContent).toMatch(/\? 0 neverificate/)
    expect(u.q('toate-verificarile')).toBeNull()
    expect(u.q('resurse-neverificate').textContent).toBe('? 1 resursă cu verificări lipsă (inclusiv în Nealocați)')
  })
  it('citire eșuată a pontajului / alimentărilor: „nu am putut citi …”, ecranul rămâne folosibil (nu listă goală)', async () => {
    const c = clientFals({ erori: { pontaj_records: 'timeout', logistica_alimentari: 'rețea' } }); const u = await monteaza(c)
    expect(u.q('echipe-eroare')).toBeNull()
    expect(u.q('rezumat').textContent).toMatch(/nu am putut citi pontajul \(timeout\)/); expect(u.q('rezumat').textContent).toMatch(/nu am putut citi alimentările \(rețea\)/)
    expect(u.q('banda-preluare').textContent).toMatch(/echipele pornesc goale/)
    expect(u.q('sectiune-alti').textContent).toMatch(/Angajați \(pontajul nu s-a putut citi\) \(7\)/)
    expect(u.q('sectiune-alte_active').textContent).toMatch(/alimentările nu s-au putut citi/)
    await u.scrieText(u.q('cautare'), 'om 104'); expect(u.card('o:104')).not.toBeNull()
    expect(c.scrieri).toEqual([])
    // instruirile ziua de referință: citire eșuată / fără echipe = banda o spune (nu „echipele din instruiri”); oamenii pontați rămân vizibili
    const v = await monteaza(clientFals({ erori: { instruiri_prezenta: 'timeout' } }))
    expect(v.q('banda-preluare').textContent).toMatch(/vineri 19\.03\.2027 \(ultima zi normală de lucru; echipele din instruiri nu s-au putut citi\)/)
    expect(v.q('rezumat').textContent).toMatch(/nu am putut citi echipele din instruiri \(timeout\)/); expect(v.sectiuneaLui('o:101')).toBe('pontati')
    // ziua de referință fără echipe și nicio zi dinainte cu echipe (în fereastră) = toți la Nealocați, banda o spune
    const T = tabeleDeBaza(); T.instruiri_prezenta = T.instruiri_prezenta.map(r => ({ ...r, echipa: null }))
    const w = await monteaza(clientFals({ T }))
    expect(w.q('banda-preluare').textContent).toMatch(/ziua aceea nu are echipe în instruiri și nici o zi dinainte, în ultimele 45 de zile: toți sunt la Nealocați/)
    expect(w.coloaneIds()).toEqual(['nealocati'])
  })
  it('runda 2, B: ziua de referință are pontați dar nicio echipă → echipele din ULTIMA zi anterioară cu echipe (în fereastră); oamenii = cei pontați atunci', async () => {
    const T = tabeleDeBaza()
    const ins = (id, data, employee_id, echipa, prezent = true) => ({ id, proiect_id: 7, data, employee_id, echipa, prezent })
    T.instruiri_prezenta = [
      ...T.instruiri_prezenta.map(r => (r.data === '2027-03-19' ? { ...r, echipa: null } : r)),
      // 12.03: echipele A / B; 107 era în A, dar NU e pontat pe 19.03 → nu intră în echipă; 104 marcat absent în instruiri → fără echipă
      ins(20, '2027-03-12', 101, 'B'), ins(21, '2027-03-12', 102, 'B'), ins(22, '2027-03-12', 103, 'A'), ins(23, '2027-03-12', 107, 'A'), ins(24, '2027-03-12', 104, 'A', false),
      // 10.03: mai veche decât 12.03 (nu se folosește); 01.02: în afara ferestrei de 45 de zile
      ins(25, '2027-03-10', 105, 'C'), ins(26, '2027-02-01', 105, 'D'),
      // alt proiect, aceeași zi: nu contează
      { id: 27, proiect_id: 8, data: '2027-03-15', employee_id: 105, echipa: 'Z', prezent: true },
    ]
    const c = clientFals({ T }); const u = await monteaza(c)
    const b = u.q('banda-preluare')
    expect(b.getAttribute('data-alta-zi')).toBe('1')
    expect(b.textContent).toMatch(/Preluat din vineri 19\.03\.2027 \(ultima zi normală de lucru; ziua aceea nu are echipe în instruiri: oamenii sunt cei pontați atunci, ECHIPELE vin din instruirile de vineri 12\.03\.2027\)/)
    expect(u.coloaneIds()).toEqual(['nealocati', 'p:A', 'p:B'])
    expect(u.coloanaLui('o:103')).toBe('p:A'); expect(u.coloanaLui('o:101')).toBe('p:B'); expect(u.coloanaLui('o:102')).toBe('p:B')
    expect(u.coloanaLui('o:104')).toBe('nealocati'); expect(u.coloanaLui('o:105')).toBe('nealocati')   // pontați 19.03, fără echipă pe 12.03
    await u.apasa(u.q('sectiune-alti')); expect(u.coloanaLui('o:107')).toBe('nealocati')               // în A pe 12.03, dar nepontat pe 19.03
    expect(u.text()).not.toMatch(/Echipa C|Echipa D|Echipa Z/)
    // fără nicio zi cu echipe în fereastră (doar 01.02) = toți la Nealocați
    const T2 = tabeleDeBaza(); T2.instruiri_prezenta = [...T2.instruiri_prezenta.map(r => ({ ...r, echipa: null })), ins(30, '2027-02-01', 101, 'A')]
    const v = await monteaza(clientFals({ T: T2 }))
    expect(v.q('banda-preluare').textContent).toMatch(/nici o zi dinainte, în ultimele 45 de zile: toți sunt la Nealocați/); expect(v.coloaneIds()).toEqual(['nealocati'])
    // citirea zilelor dinainte eșuată = „nu s-au putut citi” (nu „toți la Nealocați” ca și cum n-ar exista echipe), oamenii pontați rămân vizibili
    const w = await monteaza(clientFals({ T, poarta: (t, f, ops) => (t === 'instruiri_prezenta' && ops.includes('lt') ? Promise.reject(new Error('timeout')) : null) }))
    expect(w.q('banda-preluare').textContent).toMatch(/echipele din instruiri nu s-au putut citi/); expect(w.q('rezumat').textContent).toMatch(/nu am putut citi echipele din instruiri \(timeout\)/)
    expect(c.scrieri).toEqual([])
  })
  it('tras cu MOUSE-ul (de azi încolo; luni și marți neschimbate); Escape / eliberare în afara țintei / pointercancel / ieșire = nimic mutat', async () => {
    const c = clientFals(); const u = await monteaza(c)
    await trageMouse(u, 'o:104', u.coloana('p:A'))
    expect(u.coloanaLui('o:104')).toBe('p:A'); expect(u.q('echipe-mesaj').textContent).toMatch(/Om 104 → Echipa A \(de la ziua asta încolo, 24\.03\)/)
    expect(u.d.querySelector('[data-fantoma]')).toBeNull()
    await u.apasa(u.q('zi-1')); expect(u.coloanaLui('o:104')).toBe('nealocati')   // marți: trecutul nu se schimbă
    await u.apasa(u.q('zi-6')); expect(u.coloanaLui('o:104')).toBe('p:A')
    await u.apasa(u.q('zi-2'))
    // Escape în timpul trasului
    await u.pointer('pointerdown', u.card('o:104'), { x: 100, y: 300 }); u.subDeget(u.coloana('p:B'))
    await u.pointer('pointermove', u.d.body, { x: 140, y: 300 })
    expect(u.d.querySelector('[data-fantoma]')).not.toBeNull(); expect(u.coloana('p:B').getAttribute('data-peste')).toBe('1')
    await u.tasta('Escape'); await u.pointer('pointerup', u.d.body, { x: 140, y: 300 })
    expect(u.coloanaLui('o:104')).toBe('p:A'); expect(u.d.querySelector('[data-fantoma]')).toBeNull(); expect(u.coloana('p:B').hasAttribute('data-peste')).toBe(false)
    await trageMouse(u, 'o:104', null)
    expect(u.coloanaLui('o:104')).toBe('p:A')
    await u.pointer('pointerdown', u.card('o:104'), { x: 100, y: 300 }); u.subDeget(u.coloana('nealocati'))
    await u.pointer('pointermove', u.d.body, { x: 140, y: 300 }); await u.pointer('pointercancel', u.d.body); await u.pointer('pointerup', u.d.body)
    expect(u.coloanaLui('o:104')).toBe('p:A')
    await u.pointer('pointerdown', u.card('o:104'), { x: 100, y: 300 }); await u.pointer('pointermove', u.d.body, { x: 140, y: 300 })
    await u.fereastra('blur'); await u.pointer('pointerup', u.d.body)
    expect(u.coloanaLui('o:104')).toBe('p:A')
    await u.pointer('pointerdown', u.card('o:104')); await u.pointer('pointerup', u.d.body)
    expect(u.coloanaLui('o:104')).toBe('p:A')
    expect(c.scrieri).toEqual([])
  })
  it('tras cu DEGETUL: pornește doar la apăsare lungă; mișcarea înainte de ea = derulare (nimic mutat)', async () => {
    const c = clientFals(); const u = await monteaza(c)
    await u.pointer('pointerdown', u.card('o:104'), { pointerType: 'touch', x: 100, y: 300 }); u.subDeget(u.coloana('p:B'))
    await u.pointer('pointermove', u.d.body, { pointerType: 'touch', x: 100, y: 340 }); await u.doarma(70)
    await u.pointer('pointerup', u.d.body, { pointerType: 'touch', x: 100, y: 340 })
    expect(u.coloanaLui('o:104')).toBe('nealocati'); expect(u.d.querySelector('[data-fantoma]')).toBeNull()
    await u.pointer('pointerdown', u.card('o:104'), { pointerType: 'touch', x: 100, y: 300 }); await u.doarma(70)
    expect(u.d.querySelector('[data-fantoma]')).not.toBeNull()
    u.subDeget(u.d.querySelector('[data-bara="p:B"]'))
    await u.pointer('pointermove', u.d.body, { pointerType: 'touch', x: 160, y: 200 }); await u.pointer('pointerup', u.d.body, { pointerType: 'touch', x: 160, y: 200 })
    expect(u.coloanaLui('o:104')).toBe('p:B')
    expect(c.scrieri).toEqual([])
  })
  it('al doilea deget: anulează gestul în curs și NU pornește altul (nici după apăsare lungă), până se ridică toate degetele', async () => {
    const c = clientFals(); const u = await monteaza(c)
    const t1 = { pointerType: 'touch', id: 1, x: 100, y: 300 }, t2 = { pointerType: 'touch', id: 2, primar: false, x: 120, y: 320 }
    // primul deget a pornit tragerea; al doilea apasă lung pe alt cartonaș și se ridică peste o echipă
    await u.pointer('pointerdown', u.card('o:104'), t1); await u.doarma(70)
    expect(u.d.querySelector('[data-fantoma]')).not.toBeNull()
    await u.pointer('pointerdown', u.card('o:106'), t2); expect(u.d.querySelector('[data-fantoma]')).toBeNull()
    await u.doarma(70); expect(u.d.querySelector('[data-fantoma]')).toBeNull()
    u.subDeget(u.coloana('p:B'))
    await u.pointer('pointermove', u.d.body, { ...t2, x: 200 }); await u.pointer('pointerup', u.d.body, { ...t2, x: 200 })
    await u.pointer('pointermove', u.d.body, { ...t1, x: 200 }); await u.pointer('pointerup', u.d.body, { ...t1, x: 200 })
    expect(u.coloanaLui('o:104')).toBe('nealocati'); expect(u.coloanaLui('o:106')).toBe('nealocati')
    // primul deget încă în așteptarea apăsării lungi + al doilea: nimic nu pornește
    await u.pointer('pointerdown', u.card('o:104'), t1); await u.pointer('pointerdown', u.card('o:106'), t2); await u.doarma(70)
    expect(u.d.querySelector('[data-fantoma]')).toBeNull()
    await u.pointer('pointerup', u.d.body, t2); await u.pointer('pointerup', u.d.body, t1)
    // primul deget derulează (gestul lui se oprește), al doilea apasă lung pe un cartonaș: nu pornește nimic
    await u.pointer('pointerdown', u.card('o:104'), t1); await u.pointer('pointermove', u.d.body, { ...t1, y: 360 })
    await u.pointer('pointerdown', u.card('o:106'), t2); await u.doarma(70)
    expect(u.d.querySelector('[data-fantoma]')).toBeNull()
    await u.pointer('pointerup', u.d.body, t2); await u.pointer('pointerup', u.d.body, t1)
    // alt pointer PRIMAR (ex. creion + mouse) cât un gest e activ: anulează, nu pornește
    await trageMouse(u, 'o:104', u.coloana('p:A')); expect(u.coloanaLui('o:104')).toBe('p:A')
    await u.pointer('pointerdown', u.card('o:104'), { x: 100, y: 300 }); await u.pointer('pointermove', u.d.body, { x: 140, y: 300 })
    await u.pointer('pointerdown', u.card('o:106'), { pointerType: 'pen', id: 5, x: 150, y: 300 }); await u.doarma(70)
    expect(u.d.querySelector('[data-fantoma]')).toBeNull()
    await u.pointer('pointerup', u.d.body, { pointerType: 'pen', id: 5 }); await u.pointer('pointerup', u.d.body)
    expect(u.coloanaLui('o:104')).toBe('p:A'); expect(u.coloanaLui('o:106')).toBe('nealocati')
    // după ridicarea tuturor, un deget nou (primar) trage normal
    await u.pointer('pointerdown', u.card('o:106'), t1); await u.doarma(70); u.subDeget(u.coloana('p:B'))
    await u.pointer('pointermove', u.d.body, { ...t1, x: 200 }); await u.pointer('pointerup', u.d.body, { ...t1, x: 200 })
    expect(u.coloanaLui('o:106')).toBe('p:B')
    expect(c.scrieri).toEqual([])
  })
  it('al doilea deget ORIUNDE în fereastră (fundalul coloanei, bifa, un element care oprește propagarea) anulează gestul, și în așteptarea apăsării lungi', async () => {
    const c = clientFals(); const u = await monteaza(c)
    const t1 = { pointerType: 'touch', id: 1, x: 100, y: 300 }, t2 = { pointerType: 'touch', id: 2, primar: false, x: 400, y: 320 }
    // element străin care oprește propagarea (ca unele controale din pagină)
    const opritor = u.d.createElement('div'); opritor.addEventListener('pointerdown', e => e.stopPropagation()); u.d.body.appendChild(opritor)
    const locuri = [() => u.coloana('p:A'), () => u.d.querySelector('[data-bifa="o:106"]'), () => opritor, () => u.q('rezumat')]
    const fantoma = () => !!u.d.querySelector('[data-fantoma]')   // boolean: un element jsdom din altă fereastră nu se poate afișa în mesajul de eroare
    for (const [k, loc] of locuri.entries()) {
      expect([k, !!loc()]).toEqual([k, true])
      // gest pornit (apăsare lungă), al doilea deget pe alt element, primul se ridică peste o echipă: nimic mutat
      await u.pointer('pointerdown', u.card('o:104'), t1); await u.doarma(70)
      expect([k, fantoma()]).toEqual([k, true])
      await u.pointer('pointerdown', loc(), t2)
      expect([k, fantoma()]).toEqual([k, false])
      u.subDeget(u.coloana('p:B'))
      await u.pointer('pointermove', u.d.body, { ...t1, x: 200 }); await u.pointer('pointerup', u.d.body, { ...t1, x: 200 })
      await u.pointer('pointerup', u.d.body, t2)
      expect([k, u.coloanaLui('o:104'), !!u.q('confirmare')]).toEqual([k, 'nealocati', false])
      // în AȘTEPTAREA apăsării lungi: al doilea deget pe alt element = nu mai pornește nimic
      await u.pointer('pointerdown', u.card('o:104'), t1); await u.pointer('pointerdown', loc(), t2); await u.doarma(70)
      expect([k, fantoma()]).toEqual([k, false])
      await u.pointer('pointermove', u.d.body, { ...t1, x: 200 }); await u.pointer('pointerup', u.d.body, { ...t1, x: 200 }); await u.pointer('pointerup', u.d.body, t2)
      expect([k, u.coloanaLui('o:104')]).toEqual([k, 'nealocati'])
    }
    expect(u.q('nesalvat')).toBeNull()
    // același pointer (mouse) nu se anulează singur: tragerea normală merge în continuare
    await trageMouse(u, 'o:104', u.coloana('p:A')); expect(u.coloanaLui('o:104')).toBe('p:A')
    expect(c.scrieri).toEqual([])
  })
  it('miezul nopții cu fila deschisă: ziua devenită trecută NU se schimbă (tras, confirmare, anulare, refacere, dizolvare, redenumire, sarcină, echipă nouă); mesaj + ecran actualizat', async () => {
    // marți 23.03.2027, 23:50 ora României (UTC+2); după miezul nopții = miercuri
    const ceas = { t: new Date('2027-03-23T21:50:00Z') }
    const MIEZ = () => { ceas.t = new Date('2027-03-23T22:05:00Z') }
    const c = clientFals()
    let u = await monteaza(c, { acum: () => ceas.t })
    expect(u.q('zi-1').getAttribute('aria-pressed')).toBe('true'); expect(u.q('zi-1').textContent).not.toMatch(/🔒/)
    await u.apasa(u.q('mod-zi'))
    // (1) tras „doar ziua” marți, eliberat după miezul nopții (fără nicio re-randare între timp)
    MIEZ(); await trageMouse(u, 'o:104', u.coloana('p:A'))
    expect(u.coloanaLui('o:104')).toBe('nealocati'); expect(u.q('echipe-mesaj').textContent).toMatch(/miezul nopții/)
    expect(u.q('zi-1').textContent).toMatch(/🔒/); expect(u.q('nesalvat')).toBeNull()
    // a doua încercare (ecranul arată acum marțea blocată) = refuzul obișnuit al zilelor trecute
    await trageMouse(u, 'o:104', u.coloana('p:A')); expect(u.coloanaLui('o:104')).toBe('nealocati'); expect(u.q('echipe-mesaj').textContent).toMatch(/zilele trecute nu se mai schimbă/)

    // (2) confirmarea unei mutări cu avertismente grave, apăsată după miezul nopții: nimic mutat
    ceas.t = new Date('2027-03-23T21:50:00Z'); u = await monteaza(c, { acum: () => ceas.t })
    await trageMouse(u, 'o:102', u.coloana('p:B'))   // de la marți încolo; concediu aprobat 24–26 = grav
    expect(u.q('confirmare')).not.toBeNull()
    MIEZ(); await u.apasa(u.q('confirmare-da'))
    expect(u.q('confirmare')).toBeNull(); expect(u.coloanaLui('o:102')).toBe('p:A'); expect(u.q('echipe-mesaj').textContent).toMatch(/miezul nopții/)
    await u.apasa(u.q('zi-3')); expect(u.coloanaLui('o:102')).toBe('p:A'); expect(u.q('nesalvat')).toBeNull()

    // (3) anulare și refacere care ar schimba marțea devenită trecută
    ceas.t = new Date('2027-03-23T21:50:00Z'); u = await monteaza(c, { acum: () => ceas.t })
    await trageMouse(u, 'o:104', u.coloana('p:A')); expect(u.coloanaLui('o:104')).toBe('p:A')   // de la marți încolo
    MIEZ()
    await u.apasa(u.q('anuleaza')); expect(u.coloanaLui('o:104')).toBe('p:A'); expect(u.q('echipe-mesaj').textContent).toMatch(/miezul nopții/)
    await u.apasa(u.q('anuleaza')); expect(u.coloanaLui('o:104')).toBe('p:A'); expect(u.q('echipe-mesaj').textContent).toMatch(/zi care a trecut/)
    ceas.t = new Date('2027-03-23T21:50:00Z'); u = await monteaza(c, { acum: () => ceas.t })
    await trageMouse(u, 'o:104', u.coloana('p:A')); await u.apasa(u.q('anuleaza')); expect(u.coloanaLui('o:104')).toBe('nealocati')
    MIEZ()
    await u.apasa(u.q('reface')); expect(u.coloanaLui('o:104')).toBe('nealocati'); expect(u.q('echipe-mesaj').textContent).toMatch(/miezul nopții/)
    await u.apasa(u.q('reface')); expect(u.coloanaLui('o:104')).toBe('nealocati'); expect(u.q('echipe-mesaj').textContent).toMatch(/zi care a trecut/)

    // (4) dizolvarea: miezul nopții trece cât întrebarea de confirmare e deschisă
    ceas.t = new Date('2027-03-23T21:50:00Z'); u = await monteaza(c, { acum: () => ceas.t })
    u.j.window.confirm = () => { MIEZ(); return true }
    await u.apasa(u.q('dizolva-p:B'))
    expect(u.coloanaLui('o:103')).toBe('p:B'); expect(u.q('echipe-mesaj').textContent).toMatch(/miezul nopții/); expect(u.q('nesalvat')).toBeNull()

    // (5) duminică → luni: săptămâna întreagă devine trecută; redenumirea, sarcina și echipa nouă nu se mai aplică
    ceas.t = new Date('2027-03-28T20:50:00Z')   // duminică 23:50 (ora de vară, UTC+3)
    u = await monteaza(c, { acum: () => ceas.t })
    await u.apasa(u.q('edit-p:A')); await u.scrieText(u.q('antet-nume'), 'Echipa Nouă'); await u.scrieText(u.q('antet-sarcina'), 'T9')
    ceas.t = new Date('2027-03-28T21:05:00Z'); await u.apasa(u.q('antet-salveaza'))
    expect(u.coloana('p:A').textContent).not.toMatch(/Echipa Nouă|T9/); expect(u.q('echipe-mesaj').textContent).toMatch(/miezul nopții/)
    expect(u.q('zi-6').textContent).toMatch(/🔒/); expect(u.q('edit-p:A')).toBeNull(); expect(u.q('nesalvat')).toBeNull()
    ceas.t = new Date('2027-03-28T20:50:00Z'); u = await monteaza(c, { acum: () => ceas.t })
    await u.apasa(u.q('echipa-noua')); await u.scrieText(u.q('echipa-noua-nume'), 'Echipa Noapte')
    ceas.t = new Date('2027-03-28T21:05:00Z'); await u.apasa(u.q('echipa-noua-ok'))
    expect(u.coloaneIds().some(x => /^n\d+$/.test(x))).toBe(false); expect(u.q('nesalvat')).toBeNull()
    expect(c.scrieri).toEqual([])
  })
  it('editorul echipei: nume deja folosit + sarcină nouă = nimic aplicat, eroarea se vede, editorul rămâne deschis; apoi un singur pas de anulat', async () => {
    const c = clientFals(); const u = await monteaza(c)
    const numeB = u.coloana('p:B').textContent.match(/Echipa B|B/)[0]
    await u.apasa(u.q('edit-p:A')); await u.scrieText(u.q('antet-nume'), numeB); await u.scrieText(u.q('antet-sarcina'), 'T3'); await u.apasa(u.q('antet-salveaza'))
    expect(u.q('echipe-mesaj').textContent).toMatch(/există deja/); expect(u.q('antet-nume').value).toBe(numeB); expect(u.q('antet-sarcina').value).toBe('T3'); expect(u.q('nesalvat')).toBeNull()
    await u.scrieText(u.q('antet-nume'), 'Echipa Sudură'); await u.apasa(u.q('antet-salveaza'))
    expect(u.q('antet-nume')).toBeNull(); expect(u.coloana('p:A').textContent).toMatch(/Echipa Sudură.*T3/)
    await u.apasa(u.q('anuleaza')); expect(u.coloana('p:A').textContent).not.toMatch(/Echipa Sudură|T3/); expect(u.q('nesalvat')).toBeNull()
    expect(c.scrieri).toEqual([])
  })
  it('miezul nopții fără nicio acțiune: ecranul se actualizează singur (ziua trecută primește 🔒), iar un gest început înainte nu se mai aplică', async () => {
    const ceas = { t: new Date('2027-03-23T21:50:00Z') }
    const c = clientFals(); const u = await monteaza(c, { acum: () => ceas.t, verificaZiMs: 20 })
    // „de la ziua asta încolo” (marți): un gest care ar trece de miezul nopții s-ar aplica de miercuri încolo — nu trebuie
    await u.pointer('pointerdown', u.card('o:104'), { x: 100, y: 300 }); await u.pointer('pointermove', u.d.body, { x: 140, y: 300 })
    expect(!!u.d.querySelector('[data-fantoma]')).toBe(true)
    ceas.t = new Date('2027-03-23T22:05:00Z'); await u.doarma(60); await u.asteapta()
    expect(u.q('zi-1').textContent).toMatch(/🔒/); expect(u.q('echipe-mesaj').textContent).toMatch(/miezul nopții/)
    expect(!!u.d.querySelector('[data-fantoma]')).toBe(false)
    u.subDeget(u.coloana('p:A')); await u.pointer('pointermove', u.d.body, { x: 200, y: 300 }); await u.pointer('pointerup', u.d.body, { x: 200, y: 300 })
    expect(u.coloanaLui('o:104')).toBe('nealocati'); expect(u.q('nesalvat')).toBeNull()
    await u.apasa(u.q('zi-2')); expect(u.coloanaLui('o:104')).toBe('nealocati')
    // confirmarea deschisă marți seara; ecranul trece singur pe miercuri; „Mută oricum” NU aplică mutarea cerută pe ziua de ieri (nici de azi încolo)
    ceas.t = new Date('2027-03-23T21:50:00Z')
    const v = await monteaza(c, { acum: () => ceas.t, verificaZiMs: 20 })
    await trageMouse(v, 'o:102', v.coloana('p:B')); expect(!!v.q('confirmare')).toBe(true)
    ceas.t = new Date('2027-03-23T22:05:00Z'); await v.doarma(60); await v.asteapta()
    expect(v.q('zi-1').textContent).toMatch(/🔒/)
    await v.apasa(v.q('confirmare-da'))
    expect(v.coloanaLui('o:102')).toBe('p:A'); expect(v.q('echipe-mesaj').textContent).toMatch(/miezul nopții/)
    await v.apasa(v.q('zi-2')); expect(v.coloanaLui('o:102')).toBe('p:A'); expect(v.q('nesalvat')).toBeNull()
    expect(c.scrieri).toEqual([])
  })
  it('tragerea NU trece dintr-o săptămână / zi în alta: schimbarea în timpul gestului îl anulează, nimic mutat', async () => {
    const c = clientFals(); const u = await monteaza(c)
    // săptămâna: gest pornit, săptămâna următoare activată din tastatură, eliberare peste o echipă din săptămâna nouă
    await u.pointer('pointerdown', u.card('o:104'), { x: 100, y: 300 }); await u.pointer('pointermove', u.d.body, { x: 140, y: 300 })
    expect(u.d.querySelector('[data-fantoma]')).not.toBeNull()
    await u.apasa(u.q('sapt-inainte')); expect(u.q('saptamana').textContent).toBe('29.03 – 04.04.2027')
    expect(u.d.querySelector('[data-fantoma]')).toBeNull()
    const inainte = u.coloanaLui('o:104')
    u.subDeget(u.coloana('nealocati')); await u.pointer('pointermove', u.d.body, { x: 200, y: 300 }); await u.pointer('pointerup', u.d.body, { x: 200, y: 300 })
    expect(u.coloanaLui('o:104')).toBe(inainte); expect(u.q('modificat')).toBeNull()
    await u.apasa(u.q('sapt-inapoi'))
    // ziua: gest pornit miercuri, ziua schimbată pe joi, eliberare peste Echipa A
    await u.pointer('pointerdown', u.card('o:104'), { x: 100, y: 300 }); await u.pointer('pointermove', u.d.body, { x: 140, y: 300 })
    await u.apasa(u.q('zi-3')); u.subDeget(u.coloana('p:A'))
    await u.pointer('pointermove', u.d.body, { x: 200, y: 300 }); await u.pointer('pointerup', u.d.body, { x: 200, y: 300 })
    expect(u.coloanaLui('o:104')).toBe('nealocati'); await u.apasa(u.q('zi-2')); expect(u.coloanaLui('o:104')).toBe('nealocati')
    // reîncărcarea datelor (intrarea în simulare = aceleași date citite din nou): gestul vechi nu se aplică
    await u.pointer('pointerdown', u.card('o:104'), { x: 100, y: 300 }); await u.pointer('pointermove', u.d.body, { x: 140, y: 300 })
    await u.apasa(u.q('buton-simulare')); expect(u.d.querySelector('[data-fantoma]')).toBeNull()
    u.subDeget(u.coloana('p:A')); await u.pointer('pointermove', u.d.body, { x: 200, y: 300 }); await u.pointer('pointerup', u.d.body, { x: 200, y: 300 })
    expect(u.coloanaLui('o:104')).toBe('nealocati'); expect(u.q('modificat')).toBeNull()
    expect(c.scrieri).toEqual([])
  })
  it('selecție multiplă + tras grupul; „Mută în…” fără tras; „doar ziua” (excepție marcată „1 zi”, ziua următoare neschimbată); zi trecută = refuz; anulare / refacere', async () => {
    const c = clientFals(); const u = await monteaza(c)
    await u.apasa(u.d.querySelector('[data-bifa="o:104"]')); await u.apasa(u.d.querySelector('[data-bifa="u:201"]'))
    expect(u.q('bara-selectie').textContent).toMatch(/2 selectate/)
    await trageMouse(u, 'u:201', u.coloana('p:B'))
    expect(u.coloanaLui('o:104')).toBe('p:B'); expect(u.coloanaLui('u:201')).toBe('p:B'); expect(u.q('bara-selectie')).toBeNull()
    await u.apasa(u.q('mod-zi'))
    await u.apasa(u.d.querySelector('[data-bifa="o:105"]'))
    await u.alege(u.q('muta-in'), 'p:A'); await u.apasa(u.q('muta-in-ok'))
    expect(u.q('confirmare')).not.toBeNull(); await u.apasa(u.q('confirmare-da'))   // sudor fără autorizație = grav, confirmat
    expect(u.coloanaLui('o:105')).toBe('p:A'); expect(u.card('o:105').querySelector('[data-exceptie]').textContent).toBe('1 zi')
    await u.apasa(u.q('zi-3')); expect(u.coloanaLui('o:105')).toBe('p:B')   // joi: neschimbat
    // „doar ziua” pe o zi trecută (luni) = refuz, nimic schimbat
    await u.apasa(u.q('zi-0')); await u.apasa(u.d.querySelector('[data-bifa="o:101"]'))
    await u.alege(u.q('muta-in'), 'nealocati'); await u.apasa(u.q('muta-in-ok'))
    expect(u.q('echipe-mesaj').textContent).toMatch(/zilele trecute nu se mai schimbă/); expect(u.coloanaLui('o:101')).toBe('p:A')
    await u.apasa(u.q('deselecteaza')); await u.apasa(u.q('zi-2'))
    await u.apasa(u.q('anuleaza')); expect(u.coloanaLui('o:105')).toBe('p:B')
    await u.apasa(u.q('anuleaza')); expect(u.coloanaLui('o:104')).toBe('nealocati'); expect(u.sectiuneaLui('u:201')).toBe('recente')
    expect(u.q('nesalvat')).toBeNull()                                              // înapoi exact la planul citit
    await u.apasa(u.q('reface')); expect(u.coloanaLui('u:201')).toBe('p:B')
    expect(c.scrieri).toEqual([])
  })
  it('avertismentele GRAVE se confirmă: „Renunță” = nimic schimbat, „Mută oricum” = mutat; în Nealocați nu se confirmă', async () => {
    const c = clientFals(); const u = await monteaza(c)
    await trageMouse(u, 'o:102', u.coloana('p:B'))
    expect(u.q('confirmare').textContent).toMatch(/concediu aprobat/); expect(u.coloanaLui('o:102')).toBe('p:A')
    await u.apasa(u.q('confirmare-nu')); expect(u.q('confirmare')).toBeNull(); expect(u.coloanaLui('o:102')).toBe('p:A')
    await trageMouse(u, 'o:102', u.coloana('p:B')); await u.apasa(u.q('confirmare-da'))
    expect(u.coloanaLui('o:102')).toBe('p:B')
    await trageMouse(u, 'o:103', u.coloana('nealocati')); expect(u.q('confirmare')).toBeNull(); expect(u.coloanaLui('o:103')).toBe('nealocati')
    expect(c.scrieri).toEqual([])
  })
  it('echipă nouă, redenumire + sarcină; dizolvarea de azi încolo păstrează zilele trecute', async () => {
    const c = clientFals(); const u = await monteaza(c)
    await u.apasa(u.q('echipa-noua')); await u.scrieText(u.q('echipa-noua-nume'), 'Echipa Lansare'); await u.apasa(u.q('echipa-noua-ok'))
    const nou = u.coloaneIds().find(x => /^n\d+$/.test(x))
    expect(u.coloana(nou).textContent).toMatch(/Echipa Lansare/)
    await u.apasa(u.q('echipa-noua')); await u.scrieText(u.q('echipa-noua-nume'), 'echipa a'); await u.apasa(u.q('echipa-noua-ok'))
    expect(u.q('echipe-mesaj').textContent).toMatch(/există deja/)
    await u.apasa(u.q('edit-p:A')); await u.scrieText(u.q('antet-nume'), 'Echipa Sudură'); await u.scrieText(u.q('antet-sarcina'), 'T3'); await u.apasa(u.q('antet-salveaza'))
    expect(u.coloana('p:A').textContent).toMatch(/Echipa Sudură/); expect(u.coloana('p:A').textContent).toMatch(/Tronson: T3/)
    await u.apasa(u.q('dizolva-p:B'))
    expect(u.q('echipe-mesaj').textContent).toMatch(/goală de azi încolo/)
    expect(u.coloanaLui('o:103')).toBe('nealocati'); expect(u.coloanaLui('o:105')).toBe('nealocati')
    await u.apasa(u.q('zi-0')); expect(u.coloanaLui('o:103')).toBe('p:B')   // luni (trecut): neschimbat
    expect(c.scrieri).toEqual([])
  })
  it('modificări nesalvate: întrebare la schimbarea săptămânii, la plecare (garda din Execuție) și la butonul „Înapoi” al browserului', async () => {
    const c = clientFals(); const u = await monteaza(c)
    expect(poatePleca()).toBe(true); expect(u.confirmari).toEqual([]); expect(u.j.window.history.state?.__echipeSantinela).toBeFalsy()
    await trageMouse(u, 'o:104', u.coloana('p:A'))
    expect(u.q('nesalvat').textContent).toMatch(/5 modificări nesalvate/)   // miercuri–duminică
    expect(u.j.window.history.state.__echipeSantinela).toBe(true)
    // „Înapoi” în browser: se întreabă; „nu” = rămâi (santinela se pune la loc)
    u.j.window.__raspuns = false
    u.j.window.history.back(); await u.doarma(30)
    expect(u.confirmari.length).toBe(1); expect(u.j.window.history.state.__echipeSantinela).toBe(true); expect(u.q('echipe-tab')).not.toBeNull()
    await u.apasa(u.q('sapt-inainte'))
    expect(u.q('saptamana').textContent).toBe('22.03 – 28.03.2027'); expect(u.confirmari.length).toBe(2)
    expect(poatePleca()).toBe(false); expect(u.confirmari.length).toBe(3)
    // anularea până la început scoate santinela (nimic de pierdut)
    await u.apasa(u.q('anuleaza')); await u.doarma(30)
    expect(u.q('nesalvat')).toBeNull(); expect(u.j.window.history.state?.__echipeSantinela).toBeFalsy()
    await u.apasa(u.q('reface')); u.j.window.__raspuns = true
    expect(poatePleca()).toBe(true)
    await u.apasa(u.q('sapt-inainte'))
    expect(u.q('saptamana').textContent).toBe('29.03 – 04.04.2027')
    expect(c.scrieri).toEqual([])
  })
  it('schimbarea săptămânii în timpul citirii: răspunsul întârziat al săptămânii vechi NU se aplică', async () => {
    let elibereaza
    const blocata = new Promise(r => { elibereaza = r })
    let prima = true
    const T = tabeleDeBaza()   // vinerea 26 are destui oameni ca să fie zi normală de lucru (ziua de referință, decizia A)
    for (const e of [105, 106]) T.pontaj_records.push({ ...pon(e, '2027-03-26', null, '08:00'), id: 9000 + e })
    const c = clientFals({ T, poarta: t => (t === 'executie_proiecte' && prima ? (prima = false, blocata) : null) })
    const u = await monteaza(c)
    expect(u.q('echipe-incarcare')).not.toBeNull()
    await u.apasa(u.q('sapt-inainte'))
    expect(u.coloaneIds()).toEqual(['nealocati', 'p:C']); expect(u.coloanaLui('o:104')).toBe('p:C')   // săptămâna 29.03 pornește din vineri 26 (doar 104, echipa C)
    elibereaza(); await u.asteapta(); await u.asteapta()
    expect(u.q('saptamana').textContent).toBe('29.03 – 04.04.2027'); expect(u.coloaneIds()).toEqual(['nealocati', 'p:C'])
    expect(u.q('banda-preluare').textContent).toMatch(/vineri 26\.03\.2027/)
    expect(c.scrieri).toEqual([])
  })
  it('peste 1000 de rânduri (pontaj + alimentări) cu plafonul serverului la 1000: citire completă, fiecare om / utilaj o singură dată', async () => {
    const T = tabeleDeBaza()
    for (let e = 300; e < 700; e++) T.employees.push({ id: e, name: 'Om ' + e, functie: 'Muncitor', active: true })
    // rândurile mari au id-uri MICI (vin primele): o citire trunchiată la 1000 ar pierde exact vinerea de referință și alimentările recente
    const mari = []
    for (const z of ['2027-03-15', '2027-03-16', '2027-03-17', '2027-03-18']) for (let e = 300; e < 700; e++) mari.push(pon(e, z, null, '07:' + String(e % 60).padStart(2, '0')))
    const vineri = Array.from({ length: 200 }, (_, k) => pon(300 + k, '2027-03-19', null, '09:00'))   // vinerea = zi normală (jumătate din prezența obișnuită)
    T.pontaj_records = [...mari, ...T.pontaj_records, ...vineri].map((r, k) => ({ ...r, id: k + 1 }))
    const alimMari = Array.from({ length: 2500 }, (_, k) => ({ id: 0, active_id: 202, site_id: 4, data_alimentare: '2027-02-' + String(1 + (k % 28)).padStart(2, '0') }))
    T.logistica_alimentari = [...alimMari, ...T.logistica_alimentari].map((r, k) => ({ ...r, id: k + 1 }))
    const c = clientFals({ T, limita: 1000 }); const u = await monteaza(c)
    expect(u.q('echipe-eroare')).toBeNull()
    expect(u.q('banda-preluare').textContent).toMatch(/vineri 19\.03\.2027/); expect(u.coloaneIds()).toEqual(['nealocati', 'p:A', 'p:B'])
    expect(u.sectiuneaLui('u:201')).toBe('recente')
    await u.apasa(u.q('sectiune-alti'))
    const toate = [...u.d.querySelectorAll('[data-cartonas]')].map(e => e.getAttribute('data-cartonas'))
    expect(toate.filter(x => x.startsWith('o:')).length).toBe(407); expect(new Set(toate).size).toBe(toate.length)
    expect(c.scrieri).toEqual([])
  })
  it('MOD SIMULARE: preluarea zi la zi peste săptămâni (din BAZA duminicii; excepția „doar ziua” nu trece); trecutul neschimbat; ZERO scrieri', async () => {
    const c = clientFals(); const u = await monteaza(c)
    await u.apasa(u.q('buton-simulare'))
    expect(u.q('banda-simulare').textContent).toBe('🧪 Simulare — nu se salvează nimic')
    await u.apasa(u.q('sectiune-alti'))                                     // „Alți angajați” deschisă (rămâne deschisă între zile și săptămâni)
    await trageMouse(u, 'o:104', u.coloana('p:A'))                          // de miercuri încolo
    await u.apasa(u.q('zi-6')); await u.apasa(u.q('mod-zi'))
    await trageMouse(u, 'o:101', u.coloana('nealocati'))                     // doar duminică
    expect(u.coloanaLui('o:101')).toBe('nealocati')
    await u.apasa(u.q('sapt-inainte'))
    expect(u.confirmari).toEqual([])                                         // în simulare săptămâna rămâne în memoria simulării
    expect(u.q('saptamana').textContent).toBe('29.03 – 04.04.2027')
    expect(u.q('banda-preluare').textContent).toMatch(/Preluat din duminică 28\.03\.2027 \(ultima zi planificată\)/)
    expect(u.coloaneIds()).toEqual(['nealocati', 'p:A', 'p:B'])
    for (const i of [0, 3, 6]) {
      await u.apasa(u.q('zi-' + i))
      expect(u.coloanaLui('o:104')).toBe('p:A'); expect(u.coloanaLui('o:101')).toBe('p:A'); expect(u.coloanaLui('o:103')).toBe('p:B')
    }
    await u.apasa(u.q('mod-saptamana')); await trageMouse(u, 'o:103', u.coloana('nealocati'))
    expect(u.coloanaLui('o:103')).toBe('nealocati')
    // înapoi la săptămâna dinainte: modificările ei sunt acolo, iar schimbarea din săptămâna nouă nu a atins-o
    await u.apasa(u.q('sapt-inapoi'))
    expect(u.q('banda-preluare').textContent).toMatch(/planificată în simularea curentă/)
    await u.apasa(u.q('zi-2')); expect(u.coloanaLui('o:104')).toBe('p:A'); expect(u.coloanaLui('o:103')).toBe('p:B')
    await u.apasa(u.q('zi-6')); expect(u.coloanaLui('o:101')).toBe('nealocati')
    await u.apasa(u.q('zi-0')); expect(u.coloanaLui('o:104')).toBe('nealocati')   // luni (trecut) neschimbat
    // peste o săptămână fără plan: pornește tot din ultima zi planificată (duminica 04.04, cu schimbarea lui o:103)
    await u.apasa(u.q('sapt-inainte')); await u.apasa(u.q('sapt-inainte'))
    expect(u.q('saptamana').textContent).toBe('05.04 – 11.04.2027')
    expect(u.q('banda-preluare').textContent).toMatch(/duminică 04\.04\.2027/); expect(u.coloanaLui('o:103')).toBe('nealocati'); expect(u.coloanaLui('o:104')).toBe('p:A')
    // ieșirea din simulare cu săptămâni în memorie: se întreabă
    u.j.window.__raspuns = true
    await u.apasa(u.q('buton-simulare')); expect(u.confirmari.length).toBe(1); expect(u.q('banda-simulare')).toBeNull()
    expect(c.scrieri).toEqual([])
  })
  it('MOD SIMULARE, date sintetice: 12 echipe; generatorul raportează 0 pierduți, 0 dublați, 0 zile trecute schimbate, preluare corectă; filtre și căutare', async () => {
    const c = clientFals(); const u = await monteaza(c)
    await u.apasa(u.q('buton-simulare')); await u.apasa(u.q('sursa-sintetic'))
    expect(u.coloaneIds().length).toBe(13)
    expect(u.q('banda-preluare').textContent).toMatch(/date sintetice/)
    await u.scrieText(u.q('gen-n'), '800'); await u.apasa(u.q('gen-ruleaza'))
    const r = u.q('raport-generator').textContent
    expect(r).toMatch(/800 încercări/); expect(r).toMatch(/pierduți 0 · dublați 0/); expect(r).toMatch(/zile trecute schimbate 0/)
    expect(r).toMatch(/anulare până la început: da/); expect(r).toMatch(/preluarea în săptămâna următoare: corectă/); expect(r).toMatch(/diferența de salvat reface planul: da/)
    await u.apasa(u.q('filtru-om')); expect(u.d.querySelectorAll('[data-cartonas^="o:"]').length).toBe(0)
    await u.scrieText(u.q('cautare'), 'utilaj 007'); expect([...u.d.querySelectorAll('[data-cartonas]')].map(e => e.getAttribute('data-cartonas'))).toEqual(['u:7'])
    await u.apasa(u.q('buton-simulare')); expect(u.q('banda-simulare')).toBeNull()
    expect(c.scrieri).toEqual([])
  })
})

// ── „Echipă completă”, exportul și trimiterea ──
// motorul de chat FALS (aceeași formă ca src/chat/chatMotor.js: stare / aboneaza / trimiteDocument / trimiteText / reincearca): nu atinge rețeaua,
// jurnalizează fiecare cerere; testul decide rezultatul serverului (confirmat / refuzat / necunoscut)
const CONV = [{ id: 11, name: 'Șantier test', last_message_at: '2027-03-20T08:00:00Z' }, { id: 12, name: 'Direct fără drept', direct: true, poate_scrie: false, last_message_at: '2027-03-24T08:00:00Z' },
  { id: 13, name: 'Birou', last_message_at: '2027-03-23T08:00:00Z' }]
// poartaDoc: promisiune de care trimiteDocument așteaptă (trimiterea „pornește” și încă nu e în coadă)
function motorFals({ chats = CONV, refuzDoc = null, poartaDoc = null } = {}) {
  const j = { creari: [], porniri: 0, opriri: 0, doc: [], text: [], reia: [] }
  let st = { chats, chatsIncarcat: true, chatsEroare: null, documente: [], coada: [] }
  const asc = new Set()
  const set = p => { st = { ...st, ...p }; asc.forEach(f => f()) }
  const schimba = (cid, f) => set({ documente: st.documente.map(x => (x.client_id === cid ? f(x) : x)).filter(Boolean), coada: st.coada.map(x => (x.client_id === cid ? f(x) : x)).filter(Boolean) })
  const m = {
    porneste: () => { j.porniri++ }, opreste: () => { j.opriri++ },
    aboneaza: f => { asc.add(f); return () => asc.delete(f) }, stare: () => st,
    trimiteDocument: async (chatId, fisier, { clientId }) => {
      j.doc.push({ chatId, nume: fisier.name, marime: fisier.size, clientId })
      if (poartaDoc) await poartaDoc
      if (refuzDoc) return { ok: false, motiv: refuzDoc }
      set({ documente: [...st.documente, { client_id: clientId, stare: 'asteptare', progres: 0.4, incercari: 1 }] }); return { ok: true, client_id: clientId }
    },
    trimiteText: (chatId, text, { clientId }) => { j.text.push({ chatId, text, clientId }); set({ coada: [...st.coada, { client_id: clientId, stare: 'asteptare', incercari: 0 }] }); return { ok: true } },
    reincearca: cid => { j.reia.push(cid); schimba(cid, x => ({ ...x, stare: 'asteptare', motiv: null, incercari: 0, rpcNecunoscut: false })) },
  }
  return {
    fabrica: arg => { j.creari.push(arg.userId); return m }, j,
    confirma: cid => schimba(cid, () => null), esueaza: (cid, motiv) => schimba(cid, x => ({ ...x, stare: 'esuat', motiv })), nesigur: cid => schimba(cid, x => ({ ...x, rpcNecunoscut: true })),
  }
}
// meniul de partajare FALS: `window.event` = evenimentul în curs → dovada că share() e chemat DIRECT din apăsare (fără așteptare între ele)
function navFals() {
  const apeluri = []; let w = null
  return { apeluri, fereastra: x => { w = x }, nav: { canShare: d => Array.isArray(d?.files) && d.files.length === 1, share: d => { apeluri.push({ ...d, din: w?.event?.type || null }); return Promise.resolve() } } }
}
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
const estimeazaPdf = date => date.echipe.map(e => ({ hAntet: 150, hAntetCont: 54, hCap: 22, randuri: (e.randuri.length ? e.randuri : [null]).map(() => 18) }))
async function pana(u, cond, pasi = 200) { for (let i = 0; i < pasi && !cond(); i++) await u.doarma(5); expect(cond()).toBe(true) }
async function pregatesteExportul(u, { format = 'xlsx', ce = null, perioada = null } = {}) {
  if (!u.q('export')) await u.apasa(u.q('buton-export'))
  await u.apasa(u.q(format === 'xlsx' ? 'export-xlsx' : 'export-pdf'))
  if (ce) await u.apasa(u.q('export-ce-' + ce))
  if (perioada) await u.apasa(u.q(perioada === 'zi' ? 'export-zi' : 'export-sapt'))
  await u.apasa(u.q('export-pregateste'))
  await pana(u, () => !!u.q('export-fisier') || !!u.q('export-eroare'))
  expect(u.q('export-eroare')).toBeNull()
}
const textExcel = async f => {
  const wb = XLSX.read(new Uint8Array(await f.arrayBuffer()), { type: 'array' })
  return { wb, celule: wb.SheetNames.flatMap(n => Object.entries(wb.Sheets[n]).filter(([k]) => !k.startsWith('!')).map(([, v]) => v)) }
}
const bifa = (u, id) => u.q('completa-' + id).querySelector('input')

dom('EchipeTab — „Echipă completă”, export, trimitere (omul alege canalul; nimic automat)', () => {
  it('bifa: avertismentele GRAVE se confirmă („Renunță” = nebifat), numărătorul „N din M”; echipa fără avertismente se bifează direct; debifarea e directă', async () => {
    const c = clientFals(); const u = await monteaza(c)
    expect(u.q('numarator-complete').textContent).toMatch(/☐ 0 din 2 echipe complete/)
    await u.apasa(bifa(u, 'p:A'))
    expect(u.q('confirmare-completa').textContent).toMatch(/„Echipa A” are avertismente grave/)
    expect(u.q('completa-av-grav').textContent).toMatch(/concediu aprobat/)
    await u.apasa(u.q('completa-nu'))
    expect(u.q('confirmare-completa')).toBeNull(); expect(bifa(u, 'p:A').checked).toBe(false); expect(u.q('numarator-complete').textContent).toMatch(/0 din 2/); expect(u.q('nesalvat')).toBeNull()
    await u.apasa(bifa(u, 'p:A')); await u.apasa(u.q('completa-da'))
    expect(bifa(u, 'p:A').checked).toBe(true); expect(u.q('completa-p:A').textContent).toMatch(/✓ Echipă completă/)
    expect(u.q('echipe-mesaj').textContent).toMatch(/„Echipa A” e marcată completă \(avertismentele grave confirmate\)/)
    expect(u.q('numarator-complete').textContent).toMatch(/☐ 1 din 2/); expect(u.q('nesalvat').textContent).toMatch(/1 modificări nesalvate/)
    // echipă nouă, goală: nimic de avertizat → bifată direct
    await u.apasa(u.q('echipa-noua')); await u.scrieText(u.q('echipa-noua-nume'), 'Echipa Noua'); await u.apasa(u.q('echipa-noua-ok'))
    const nou = u.coloaneIds().find(x => /^n\d+$/.test(x))
    await u.apasa(bifa(u, nou)); expect(u.q('confirmare-completa')).toBeNull()
    expect(u.q('echipe-mesaj').textContent).toMatch(/„Echipa Noua” e marcată completă \(fără avertismente\)/); expect(u.q('numarator-complete').textContent).toMatch(/2 din 3/)
    await u.apasa(bifa(u, nou)); expect(bifa(u, nou).checked).toBe(false); expect(u.q('echipe-mesaj').getAttribute('data-tip')).toBe('ok')
    // bifa pe p:B confirmată pe un plan schimbat între timp (anulare în spatele ferestrei) = refuz: avertismentele confirmate nu mai sunt cele de acum
    await u.apasa(bifa(u, 'p:B')); expect(u.q('confirmare-completa')).not.toBeNull()
    await u.apasa(u.q('anuleaza')); await u.apasa(u.q('completa-da'))
    expect(u.q('echipe-mesaj').textContent).toMatch(/Planul s-a schimbat între timp: bifa nu s-a pus/); expect(bifa(u, 'p:B').checked).toBe(false)
    expect(u.q('numarator-complete').textContent).toMatch(/2 din 3/)   // anularea a readus bifa echipei noi
    expect(c.scrieri).toEqual([])
  })
  it('orice schimbare a echipei bifate îi scoate bifa, cu mesaj VIZIBIL (galben); echipa neatinsă o păstrează; anularea o readuce; săptămâna următoare pornește nebifată', async () => {
    const c = clientFals(); const u = await monteaza(c)
    await u.apasa(u.q('buton-simulare'))
    for (const id of ['p:A', 'p:B']) { await u.apasa(bifa(u, id)); await u.apasa(u.q('completa-da')) }
    expect(u.q('numarator-complete').textContent).toMatch(/✅ 2 din 2/)
    await u.apasa(u.d.querySelector('[data-bifa="o:104"]')); await u.alege(u.q('muta-in'), 'p:B'); await u.apasa(u.q('muta-in-ok'))
    if (u.q('confirmare')) await u.apasa(u.q('confirmare-da'))
    expect(u.coloanaLui('o:104')).toBe('p:B'); expect(bifa(u, 'p:B').checked).toBe(false); expect(bifa(u, 'p:A').checked).toBe(true)
    const m = u.q('echipe-mesaj'); expect(m.getAttribute('data-tip')).toBe('warn')
    expect(m.textContent).toMatch(/„Echipa B” nu mai e marcată completă: echipa s-a schimbat \(bifează din nou când e gata\)/)
    expect(u.q('numarator-complete').textContent).toMatch(/☐ 1 din 2/)
    await u.apasa(u.q('anuleaza')); expect(bifa(u, 'p:B').checked).toBe(true); expect(u.coloanaLui('o:104')).toBe('nealocati')
    await u.apasa(u.q('reface')); expect(bifa(u, 'p:B').checked).toBe(false)
    // redenumirea echipei bifate scoate și ea bifa
    await u.apasa(u.q('edit-p:A')); await u.scrieText(u.q('antet-nume'), 'Echipa Sudură'); await u.apasa(u.q('antet-salveaza'))
    expect(bifa(u, 'p:A').checked).toBe(false); expect(u.q('echipe-mesaj').textContent).toMatch(/„Echipa Sudură” nu mai e marcată completă/)
    await u.apasa(u.q('anuleaza')); expect(bifa(u, 'p:A').checked).toBe(true)
    // săptămâna următoare (simulare): echipele trec, bifa NU
    await u.apasa(u.q('sapt-inainte')); expect(u.q('saptamana').textContent).toBe('29.03 – 04.04.2027')
    expect(u.coloaneIds()).toEqual(['nealocati', 'p:A', 'p:B']); expect(bifa(u, 'p:A').checked).toBe(false); expect(u.q('numarator-complete').textContent).toMatch(/0 din 2/)
    await u.apasa(u.q('sapt-inapoi')); expect(bifa(u, 'p:A').checked).toBe(true)
    u.j.window.__raspuns = true; await u.apasa(u.q('buton-simulare'))
    expect(c.scrieri).toEqual([])
  })
  it('editorul (nume + sarcină) pe echipa bifată: bifa se scoate O dată, un mesaj galben; UN pas de anulare readuce numele, sarcina și bifa; sarcina prea lungă = refuz, editorul rămâne', async () => {
    const c = clientFals(); const u = await monteaza(c)
    await u.apasa(bifa(u, 'p:A')); await u.apasa(u.q('completa-da'))
    expect(bifa(u, 'p:A').checked).toBe(true)
    await u.apasa(u.q('edit-p:A')); await u.scrieText(u.q('antet-nume'), 'Echipa Sudură'); await u.scrieText(u.q('antet-sarcina'), 'T7'); await u.apasa(u.q('antet-salveaza'))
    expect(u.q('antet-nume')).toBeNull(); expect(u.coloana('p:A').textContent).toMatch(/Echipa Sudură.*T7/); expect(bifa(u, 'p:A').checked).toBe(false)
    const m = u.q('echipe-mesaj'); expect(m.getAttribute('data-tip')).toBe('warn')
    expect(m.textContent.match(/nu mai e marcată completă/g)).toHaveLength(1)
    await u.apasa(u.q('anuleaza'))
    expect(u.coloana('p:A').textContent).not.toMatch(/Echipa Sudură|T7/); expect(bifa(u, 'p:A').checked).toBe(true)
    await u.apasa(u.q('anuleaza')); expect(bifa(u, 'p:A').checked).toBe(false); expect(u.q('nesalvat')).toBeNull()
    // P3: sarcina de 201 de caractere (câmpul are maxLength, dar valoarea poate veni și altfel) + redenumire = nimic aplicat
    await u.apasa(u.q('edit-p:A')); await u.scrieText(u.q('antet-nume'), 'Alt nume'); await u.scrieText(u.q('antet-sarcina'), 'x'.repeat(201)); await u.apasa(u.q('antet-salveaza'))
    expect(u.q('echipe-mesaj').textContent).toMatch(/peste 200/); expect(u.q('antet-nume').value).toBe('Alt nume'); expect(u.q('nesalvat')).toBeNull()
    expect(c.scrieri).toEqual([])
  })
  it('săptămâna trecută: bifa e doar de citit; miezul nopții duminică → luni cât fereastra de confirmare e deschisă = bifa nu se pune', async () => {
    // luni 29.03, 10:00: săptămâna 22–28.03 (cu echipele A / B) e trecută
    const c = clientFals()
    let u = await monteaza(c, { acum: () => new Date('2027-03-29T07:00:00Z') })
    await u.apasa(u.q('sapt-inapoi')); expect(u.q('saptamana').textContent).toBe('22.03 – 28.03.2027')
    const echipeTrecute = [...u.d.querySelectorAll('[data-test^="completa-"] input')]
    expect(echipeTrecute.length).toBeGreaterThan(0); expect(echipeTrecute.every(x => x.disabled)).toBe(true)
    // duminică 23:50 (ora de vară, UTC+3): bifa apăsată după miezul nopții, fără nicio re-randare între timp = nimic
    const ceas = { t: new Date('2027-03-28T20:50:00Z') }
    u = await monteaza(c, { acum: () => ceas.t })
    expect(bifa(u, 'p:B').disabled).toBe(false)
    ceas.t = new Date('2027-03-28T21:05:00Z'); await u.apasa(bifa(u, 'p:B'))
    expect(u.q('confirmare-completa')).toBeNull(); expect(u.q('echipe-mesaj').textContent).toMatch(/miezul nopții/); expect(u.q('nesalvat')).toBeNull()
    expect(u.q('numarator-complete').textContent).toMatch(/0 din 2/); expect(bifa(u, 'p:B').disabled).toBe(true)
    expect(c.scrieri).toEqual([])
    // fereastra pentru avertismentele grave (concediu aprobat duminică, în echipa A) deschisă duminică, confirmată după miezul nopții = bifa nu se pune
    const T = tabeleDeBaza(); T.hr_cereri_concediu.push({ id: 2, employee_id: 102, data_start: '2027-03-28', data_sfarsit: '2027-03-28', status: 'aprobata' })
    const c2 = clientFals({ T })
    ceas.t = new Date('2027-03-28T20:50:00Z'); u = await monteaza(c2, { acum: () => ceas.t })
    await u.apasa(bifa(u, 'p:A')); expect(u.q('confirmare-completa')).not.toBeNull()
    ceas.t = new Date('2027-03-28T21:05:00Z'); await u.apasa(u.q('completa-da'))
    expect(u.q('confirmare-completa')).toBeNull(); expect(u.q('echipe-mesaj').textContent).toMatch(/miezul nopții/)
    expect(u.q('numarator-complete').textContent).toMatch(/0 din 2/); expect(u.q('nesalvat')).toBeNull(); expect(bifa(u, 'p:A').disabled).toBe(true)
    expect(c2.scrieri).toEqual([])
  })
  it('export Excel: echipele nebifate = CIORNA; fiecare om o singură dată; fără concedii, absențe, avertismente; mail = doar textul, cu mesajul că fișierul se atașează de mână', async () => {
    const c = clientFals(); const mf = motorFals(); const t2 = navFals()
    const u2 = await monteaza(c, { nav: t2.nav, creeazaMotor: mf.fabrica }); t2.fereastra(u2.j.window)
    await u2.apasa(bifa(u2, 'p:A')); await u2.apasa(u2.q('completa-da'))
    await pregatesteExportul(u2, { format: 'xlsx', ce: 'toate' })
    expect(u2.q('export-fisier').textContent).toMatch(/Echipe_P-TEST-Proiect-sintetic_2027-03-22_2027-03-28_CIORNA\.xlsx/)
    expect(u2.q('export-ciorne').textContent).toMatch(/O echipă nu e marcată completă/)
    await u2.apasa(u2.q('trimite-telefon'))
    expect(t2.apeluri.length).toBe(1); expect(t2.apeluri[0].din).toBe('click')
    const f = t2.apeluri[0].files[0]
    const { wb, celule } = await textExcel(f)
    expect(wb.SheetNames.length).toBe(2)
    const tot = celule.map(x => String(x.v)).join('\n')
    for (const om of ['Om 101', 'Om 102', 'Om 103', 'Om 105']) expect(celule.filter(x => x.v === om).length).toBe(1)
    expect(tot).not.toMatch(/Om 104|Om 106|Om 107/)                                          // nealocații nu intră
    expect(tot).not.toMatch(/concediu|absent|nepontat|autoriza|avertisment|CO\b|SIMULARE/i)
    expect(celule.filter(x => x.v === 'CIORNA - echipa incompleta').length).toBe(1)          // doar pe foaia echipei B (nebifată)
    expect(celule.every(x => x.t === 's')).toBe(true)
    // mail: subiect + text, fișierul NU se atașează singur (scris pe ecran și în mail)
    const href = decodeURIComponent(u2.q('trimite-mail').getAttribute('href'))
    expect(href.startsWith('mailto:?subject=Planul echipelor - P-TEST — Proiect sintetic - 22.03.2027 – 28.03.2027&body=')).toBe(true)
    expect(href).toMatch(/atașează fișierul descărcat/); expect(u2.q('atasare-manuala').textContent).toMatch(/fișierul nu se atașează singur/)
    expect(decodeURIComponent(u2.q('trimite-whatsapp').getAttribute('href'))).toMatch(/^https:\/\/web\.whatsapp\.com\/send\?text=Planul echipelor/)
    expect(u2.text()).not.toMatch(/\bAI\b|Claude/)
    expect(mf.j.creari).toEqual([]); expect(c.scrieri).toEqual([])
  })
  it('export PDF (măsurare + randare false): paginile poartă SIMULARE în simulare; o zi = doar echipa din ziua aceea; numele fișierului curat', async () => {
    const c = clientFals(); const pagini = []
    const optiuniPdf = { masoara: estimeazaPdf, randeaza: async p => { pagini.push(p); return { blob: new Uint8Array([37, 80, 68, 70, 45, 49, 46, 55]) } } }
    const u = await monteaza(c, { optiuniPdf })
    await u.apasa(u.q('buton-simulare'))
    await pregatesteExportul(u, { format: 'pdf', ce: 'toate' })
    expect(u.q('export-simulare')).not.toBeNull()
    expect(u.q('export-fisier').textContent).toMatch(/SIMULARE_Echipe_P-TEST-Proiect-sintetic_2027-03-22_2027-03-28_CIORNA\.pdf/)
    expect(u.q('export-fisier').textContent).toMatch(/2 pagini · 2 echipe/)
    const p = pagini.at(-1); expect(p.length).toBe(2)
    p.forEach(h => { expect(h).toContain('SIMULARE'); expect(h).toContain('CIORNA - echipa incompleta') })
    expect(p.join('')).not.toMatch(/concediu|absent|nepontat|avertisment/i)
    // ziua aleasă (miercuri), doar echipa B: o:103 e nepontat azi, dar rămâne în echipă pe plan → în fișier apare fără marcaj
    await u.apasa(u.q('export-zi')); expect(u.q('export-fisier')).toBeNull()   // alegere nouă = fișier nou
    await pregatesteExportul(u, { format: 'pdf', ce: 'echipa' })
    await u.alege(u.q('export-echipa'), 'p:B'); await u.apasa(u.q('export-pregateste')); await pana(u, () => !!u.q('export-fisier'))
    expect(u.q('export-fisier').textContent).toMatch(/SIMULARE_Echipe_P-TEST-Proiect-sintetic_2027-03-24_CIORNA\.pdf/)
    const z = pagini.at(-1).join(''); expect(z).toContain('Om 103'); expect(z).toContain('Om 105'); expect(z).not.toContain('Om 101')
    // „Exportă” fără echipe bifate: „Echipele complete” e dezactivat
    expect(u.q('export-ce-complete').disabled).toBe(true)
    u.j.window.__raspuns = true; await u.apasa(u.q('export-inchide')); expect(u.q('export')).toBeNull()
    expect(c.scrieri).toEqual([])
  })
  it('telefon: partajarea disponibilă = buton, apelată din apăsare; anulată = informare, nu eroare; altă eroare = mesaj; absentă = fără buton', async () => {
    const c = clientFals()
    let rezultat = () => Promise.resolve()
    const apeluri = []
    const nav = { canShare: d => d.files?.length === 1, share: d => { apeluri.push(d); return rezultat() } }
    const u = await monteaza(c, { nav })
    await pregatesteExportul(u, { format: 'xlsx' })
    await u.apasa(u.q('trimite-telefon')); expect(apeluri.length).toBe(1)
    expect(u.q('export-info').textContent).toMatch(/dat aplicației alese/); expect(u.q('export-eroare')).toBeNull()
    expect(apeluri[0].title).toMatch(/^Planul echipelor - P-TEST/); expect(apeluri[0].text).toMatch(/2 echipe nu sunt încă complete \(marcate CIORNA\)/)
    rezultat = () => Promise.reject(Object.assign(new Error('închis'), { name: 'AbortError' }))
    await u.apasa(u.q('trimite-telefon'))
    expect(u.q('export-info').textContent).toMatch(/Partajarea a fost anulată; nu s-a trimis nimic/); expect(u.q('export-eroare')).toBeNull()
    rezultat = () => Promise.reject(Object.assign(new Error('blocat de browser'), { name: 'NotAllowedError' }))
    await u.apasa(u.q('trimite-telefon'))
    expect(u.q('export-eroare').textContent).toMatch(/Partajarea nu a mers: blocat de browser\. Descarcă fișierul/)
    expect(apeluri.length).toBe(3)
    // fără partajare de fișiere (calculator): butonul lipsește, rămân descărcarea, mailul și WhatsApp Web
    curata.pop()()
    const u2 = await monteaza(c, { nav: { share: () => { throw new Error('nu trebuia') } } })
    await pregatesteExportul(u2, { format: 'xlsx' })
    expect(u2.q('trimite-telefon')).toBeNull(); expect(u2.q('trimite-descarca')).not.toBeNull()
    expect(u2.q('atasare-manuala').textContent).not.toMatch(/Trimite din telefon/)
    expect(c.scrieri).toEqual([])
  })
  it('chat ERP în SIMULARE: butonul e oprit, motorul chat-ului nu se creează deloc', async () => {
    const c = clientFals(); const mf = motorFals()
    const u = await monteaza(c, { creeazaMotor: mf.fabrica })
    await u.apasa(u.q('buton-simulare'))
    await pregatesteExportul(u, { format: 'xlsx' })
    expect(u.q('trimite-chat').disabled).toBe(true); expect(u.q('chat-oprit').textContent).toMatch(/În simulare nu se trimite nimic/)
    await u.apasa(u.q('trimite-chat')); expect(u.q('chat-trimitere')).toBeNull()
    expect(mf.j.creari).toEqual([]); expect(mf.j.doc).toEqual([]); expect(c.scrieri).toEqual([])
  })
  it('chat ERP: alegi conversația (cele cu drept de scriere), vezi fișierul + textul, confirmi; dublu-clic = o singură trimitere, cu chei stabile; eșec = motiv + „Reîncearcă” cu aceeași cheie; necunoscut = „nu se știe încă”', async () => {
    const c = clientFals(); const mf = motorFals()
    const u = await monteaza(c, { creeazaMotor: mf.fabrica })
    await pregatesteExportul(u, { format: 'xlsx' })
    expect(mf.j.creari).toEqual([])                                               // motorul pornește DOAR la cererea omului
    await u.apasa(u.q('trimite-chat')); await pana(u, () => !!u.q('chat-trimitere'))
    expect(mf.j.creari).toEqual(['uid-sintetic']); expect(mf.j.porniri).toBe(1)
    const lista = () => [...u.d.querySelectorAll('[data-test^="chat-conv-"]')].map(e => e.getAttribute('data-test'))
    expect(lista()).toEqual(['chat-conv-12', 'chat-conv-13', 'chat-conv-11'])   // cele mai recente sus
    expect(u.q('chat-conv-12').disabled).toBe(true); expect(u.q('chat-conv-12').textContent).toMatch(/doar citire/)
    await u.scrieText(u.q('chat-cauta'), 'santier'); expect(lista()).toEqual(['chat-conv-11'])
    expect(u.q('chat-previzualizare')).toBeNull()
    await u.apasa(u.q('chat-conv-11'))
    const pv = u.q('chat-previzualizare').textContent
    expect(pv).toMatch(/Se trimite în „Șantier test”/); expect(pv).toMatch(/Echipe_P-TEST-Proiect-sintetic_2027-03-22_2027-03-28_CIORNA\.xlsx/)
    expect(u.q('chat-text').value).toMatch(/^Planul echipelor pentru P-TEST — Proiect sintetic, 22\.03\.2027 – 28\.03\.2027\./)
    expect(mf.j.doc).toEqual([]); expect(mf.j.text).toEqual([])                   // alegerea nu trimite nimic
    // dublu-clic pe „Trimite”: o singură trimitere
    const b = u.q('chat-confirma')
    await u.act(async () => { b.dispatchEvent(new u.j.window.MouseEvent('click', { bubbles: true })); b.dispatchEvent(new u.j.window.MouseEvent('click', { bubbles: true })) })
    await pana(u, () => !!u.q('chat-stare-doc'))
    expect(mf.j.doc.length).toBe(1); expect(mf.j.text.length).toBe(1)
    const [d0] = mf.j.doc, [t0] = mf.j.text
    expect(d0.chatId).toBe(11); expect(d0.nume).toMatch(/\.xlsx$/); expect(d0.clientId).toMatch(UUID); expect(t0.clientId).toMatch(UUID); expect(t0.clientId).not.toBe(d0.clientId)
    expect(u.q('chat-stare-doc').getAttribute('data-stare')).toBe('in_curs'); expect(u.q('chat-stare-doc').textContent).toMatch(/se trimite… 40%/)
    // închiderea cât trimiterea e în curs: se întreabă („nu” = rămâne deschis)
    u.j.window.__raspuns = false; const n0 = u.confirmari.length
    await u.apasa(u.q('export-inchide')); expect(u.confirmari.length).toBe(n0 + 1); expect(u.q('export')).not.toBeNull()
    // textul refuzat de server: motivul + „Reîncearcă” cu ACEEAȘI cheie (nu un mesaj nou)
    await u.act(async () => { mf.esueaza(t0.clientId, 'Conversația e închisă.') })
    expect(u.q('chat-stare-text').getAttribute('data-stare')).toBe('esuat'); expect(u.q('chat-stare-text').textContent).toMatch(/nu s-a trimis \(Conversația e închisă\.\)/)
    await u.apasa(u.q('chat-reia-text')); expect(mf.j.reia).toEqual([t0.clientId]); expect(mf.j.text.length).toBe(1)
    expect(u.q('chat-stare-text').getAttribute('data-stare')).toBe('in_curs')
    // rezultat necunoscut (rețea): „nu se știe încă”, fără buton de retrimitere
    await u.act(async () => { mf.nesigur(d0.clientId) })
    expect(u.q('chat-stare-doc').getAttribute('data-stare')).toBe('nesigur'); expect(u.q('chat-stare-doc').textContent).toMatch(/nu se știe încă dacă a ajuns/); expect(u.q('chat-reia-doc')).toBeNull()
    // închis cu trimiterea încă nelămurită („da”), redeschis, același fișier, aceeași conversație: elementele din coadă se REIAU, nu se pun a doua oară
    await u.act(async () => { mf.esueaza(t0.clientId, 'Conversația e închisă.') })
    u.j.window.__raspuns = true; await u.apasa(u.q('export-inchide')); expect(u.q('export')).toBeNull(); expect(mf.j.opriri).toBe(1)
    await pregatesteExportul(u, { format: 'xlsx' })
    await u.apasa(u.q('trimite-chat')); await pana(u, () => !!u.q('chat-conv-11')); await u.apasa(u.q('chat-conv-11')); await u.apasa(u.q('chat-confirma'))
    await pana(u, () => !!u.q('chat-stare-doc'))
    expect(mf.j.doc.length).toBe(1); expect(mf.j.text.length).toBe(1); expect(mf.j.reia).toEqual([t0.clientId, d0.clientId, t0.clientId])
    // confirmate de server: „trimis ✓”; închiderea nu mai întreabă
    await u.act(async () => { mf.confirma(d0.clientId); mf.confirma(t0.clientId) })
    expect(u.q('chat-stare-doc').getAttribute('data-stare')).toBe('trimis'); expect(u.q('chat-stare-text').getAttribute('data-stare')).toBe('trimis')
    expect(mf.j.doc.length).toBe(1); expect(mf.j.text.length).toBe(1)
    const n1 = u.confirmari.length
    await u.apasa(u.q('export-inchide')); expect(u.confirmari.length).toBe(n1); expect(u.q('export')).toBeNull(); expect(mf.j.opriri).toBe(2)
    // a doua trimitere a ACELUIAȘI fișier în aceeași conversație = aceleași chei (serverul o recunoaște, nu dublează)
    await pregatesteExportul(u, { format: 'xlsx' })
    await u.apasa(u.q('trimite-chat')); await pana(u, () => !!u.q('chat-conv-11')); await u.apasa(u.q('chat-conv-11')); await u.apasa(u.q('chat-confirma'))
    await pana(u, () => mf.j.doc.length === 2)
    expect(mf.j.doc[1].clientId).toBe(d0.clientId); expect(mf.j.text[1].clientId).toBe(t0.clientId)
    expect(c.scrieri).toEqual([])
  })
  it('P2-2: generarea abandonată (format / perioadă / echipa schimbate în timpul ei) ELIBEREAZĂ butonul; rezultatul vechi nu se mai arată', async () => {
    const c = clientFals(); const eliberari = []
    const optiuniPdf = { masoara: estimeazaPdf, randeaza: () => new Promise(r => { eliberari.push(r) }) }
    const u = await monteaza(c, { optiuniPdf })
    await u.apasa(u.q('buton-export')); await u.apasa(u.q('export-pdf'))
    const buton = () => u.q('export-pregateste')
    for (const [schimba, asteptat] of [[() => u.apasa(u.q('export-xlsx')), 'xlsx'], [() => u.apasa(u.q('export-zi')), 'zi'], [() => u.apasa(u.q('export-ce-echipa')), 'echipa']]) {
      await u.apasa(u.q('export-pdf'))
      await u.apasa(buton()); expect(buton().disabled).toBe(true); expect(buton().textContent).toMatch(/Se pregătește/)
      await schimba()
      expect(buton().disabled).toBe(false); expect(buton().textContent).toMatch(/Pregătește fișierul/)   // liber imediat, fără redeschiderea ferestrei
      eliberari.at(-1)({ blob: new Uint8Array([37, 80, 68, 70]) }); await u.asteapta()
      expect([asteptat, !!u.q('export-fisier'), !!u.q('export-eroare'), buton().disabled]).toEqual([asteptat, false, false, false])   // rezultatul abandonat nu apare
    }
    // pe select (echipa) la fel
    await u.apasa(u.q('export-pdf')); await u.apasa(buton()); expect(buton().disabled).toBe(true)
    await u.alege(u.q('export-echipa'), 'p:B'); expect(buton().disabled).toBe(false)
    // apoi o generare normală merge
    await u.apasa(u.q('export-xlsx')); await u.apasa(buton()); await pana(u, () => !!u.q('export-fisier'))
    expect(u.q('export-fisier').textContent).toMatch(/\.xlsx/)
    expect(u.confirmari).toEqual([]); expect(c.scrieri).toEqual([])
  })
  it('P2-3: O SINGURĂ gardă — cât trimiterea în chat e în curs (și cât PORNEȘTE), orice cale care o oprește întreabă; „nu” = nimic schimbat, „da” = chat oprit', async () => {
    const c = clientFals(); let elibereaza = null
    const mf = motorFals({ poartaDoc: new Promise(r => { elibereaza = r }) })
    const u = await monteaza(c, { creeazaMotor: mf.fabrica })
    await pregatesteExportul(u, { format: 'xlsx', ce: 'echipa' })
    await u.apasa(u.q('trimite-chat')); await pana(u, () => !!u.q('chat-conv-11')); await u.apasa(u.q('chat-conv-11'))
    await u.apasa(u.q('chat-confirma'))                                              // trimiterea PORNEȘTE: fișierul încă nu e în coadă
    await pana(u, () => mf.j.doc.length === 1); expect(u.q('chat-stare-doc')).toBeNull()
    u.j.window.__raspuns = false
    let n = u.confirmari.length
    await u.apasa(u.q('export-pdf')); expect(u.confirmari.length).toBe(n + 1); expect(u.q('chat-previzualizare')).not.toBeNull(); expect(u.q('export-xlsx').getAttribute('aria-pressed')).toBe('true')
    await u.act(async () => { elibereaza() }); await pana(u, () => !!u.q('chat-stare-doc'))
    expect(u.q('chat-stare-doc').getAttribute('data-stare')).toBe('in_curs')
    // fiecare cale, cu „nu”: o întrebare, nimic schimbat (fișierul, chat-ul, motorul, săptămâna, simularea, fila)
    const neschimbat = () => {
      expect(u.q('export')).not.toBeNull(); expect(u.q('export-fisier')).not.toBeNull(); expect(u.q('chat-stare-doc')).not.toBeNull()
      expect(mf.j.opriri).toBe(0); expect(u.q('saptamana').textContent).toBe('22.03 – 28.03.2027'); expect(u.q('banda-simulare')).toBeNull()
    }
    const cai = [
      ['format', () => u.apasa(u.q('export-pdf'))], ['perioada', () => u.apasa(u.q('export-zi'))], ['ce', () => u.apasa(u.q('export-ce-toate'))],
      ['echipa', () => u.alege(u.q('export-echipa'), 'p:B')], ['pregătește din nou', () => u.apasa(u.q('export-pregateste'))], ['închide', () => u.apasa(u.q('export-inchide'))],
      ['săptămâna', () => u.apasa(u.q('sapt-inainte'))], ['simularea', () => u.apasa(u.q('buton-simulare'))],
      ['fila (Execuție)', async () => { expect(poatePleca()).toBe(false) }],
    ]
    for (const [nume, cale] of cai) {
      n = u.confirmari.length
      await cale()
      expect([nume, u.confirmari.length]).toEqual([nume, n + 1]); expect(u.confirmari.at(-1)).toMatch(/Trimiterea în chat nu s-a terminat/)
      neschimbat()
    }
    expect(u.q('export-echipa').value).toBe('p:A')
    // un buton din bara aplicației (în afara filei, ajuns din tastatură): „nu” = apăsarea nu ajunge la el; „da” = ajunge, cu O singură întrebare,
    // chiar dacă butonul consultă și el garda (fila din Execuție); descărcarea fișierului nu întreabă
    const afara = u.d.createElement('button'); u.d.body.appendChild(afara)
    let navigari = 0; afara.addEventListener('click', () => { if (poatePleca()) navigari++ })
    const acasa = u.d.createElement('button'); u.d.body.appendChild(acasa); let plecari = 0; acasa.addEventListener('click', () => { plecari++ })   // ca „Acasă” din App.jsx: nu consultă garda
    n = u.confirmari.length; await u.apasa(acasa); expect([plecari, u.confirmari.length]).toEqual([0, n + 1]); neschimbat()
    n = u.confirmari.length; await u.apasa(afara); expect([navigari, u.confirmari.length]).toEqual([0, n + 1]); neschimbat()
    u.j.window.__raspuns = true
    await u.apasa(afara); expect([navigari, u.confirmari.length]).toEqual([1, n + 2])
    u.j.window.__raspuns = false; await u.doarma(5)
    await u.apasa(afara); expect([navigari, u.confirmari.length]).toEqual([1, n + 3]); neschimbat()
    const desc = u.d.createElement('a'); desc.download = 'x.pdf'; u.d.body.appendChild(desc); await u.apasa(desc); expect(u.confirmari.length).toBe(n + 3)
    // închiderea paginii și „Înapoi”: păzite cât trimiterea e în curs (fără modificări nesalvate în plan)
    expect(u.q('nesalvat')).toBeNull()
    const ev = new u.j.window.Event('beforeunload', { cancelable: true }); u.j.window.dispatchEvent(ev); expect(ev.defaultPrevented).toBe(true)
    expect(u.j.window.history.state?.__echipeSantinela).toBe(true)
    n = u.confirmari.length; u.j.window.history.back(); await u.doarma(30)
    expect(u.confirmari.length).toBe(n + 1); neschimbat()
    // „da” pe o cale: chat-ul se oprește (motorul oprit), fișierul se pregătește din nou; după, nicio întrebare
    u.j.window.__raspuns = true
    await u.apasa(u.q('export-pdf'))
    expect(u.q('chat-trimitere')).toBeNull(); expect(u.q('export-fisier')).toBeNull(); expect(mf.j.opriri).toBe(1)
    n = u.confirmari.length
    await u.apasa(u.q('export-xlsx')); await u.apasa(u.q('export-sapt')); expect(u.confirmari.length).toBe(n)
    const ev2 = new u.j.window.Event('beforeunload', { cancelable: true }); u.j.window.dispatchEvent(ev2); expect(ev2.defaultPrevented).toBe(false)
    expect(poatePleca()).toBe(true)
    expect(mf.j.doc.length).toBe(1); expect(c.scrieri).toEqual([])
  })
  it('chat ERP cu motorul REAL (src/chat/chatMotor.js) pe un server de chat FALS: același fișier trimis de două ori în aceeași conversație = UN mesaj cu fișierul și UN text', async () => {
    const s = cuDocumente(serverFals()); const chat = s.adaugaChat({ name: 'Șantier test' })
    const stocare = stocareMemorie(), motoare = []
    // motorul e cel REAL; doar clientul lui e serverul de chat fals (cu unicitatea sender_id + client_id, bucketul fără suprascriere, fn_chatdoc_trimite)
    const fabrica = ({ userId }) => {
      const m = creeazaMotorChat({ client: clientDoc(s, userId), userId, mediu: { ...mediuChat(), stocare, timeoutMs: 99999, xhr: xhrFals(s, userId) } })
      motoare.push(m); return m
    }
    const c = clientFals({ sesiune: { user: { id: U1 } } })
    const u = await monteaza(c, { creeazaMotor: fabrica })
    const mesaje = () => s.chat_messages.filter(m => m.chat_id === chat && m.sender_id === U1)
    const trimiteO = async () => {
      await pregatesteExportul(u, { format: 'xlsx' })
      await u.apasa(u.q('trimite-chat')); await pana(u, () => !!u.q('chat-conv-' + chat))
      await u.apasa(u.q('chat-conv-' + chat)); await u.apasa(u.q('chat-confirma'))
      await pana(u, () => u.q('chat-stare-doc')?.getAttribute('data-stare') === 'trimis' && u.q('chat-stare-text')?.getAttribute('data-stare') === 'trimis', 600)
    }
    await trimiteO()
    expect(motoare.length).toBe(1)
    const prima = mesaje().map(m => ({ id: m.id, client_id: m.client_id }))
    expect(prima.length).toBe(2)                                                     // fișierul + textul
    expect(prima.every(m => UUID.test(m.client_id))).toBe(true)
    expect(s.chat_documente.length).toBe(1)
    // fereastra închisă (motorul oprit), fișierul pregătit din nou (același conținut), aceeași conversație, „Trimite”: ACELEAȘI chei → serverul
    // recunoaște mesajele; în conversație rămân tot două mesaje, cu aceleași id-uri
    await u.apasa(u.q('export-inchide')); expect(u.q('export')).toBeNull()
    await trimiteO()
    expect(motoare.length).toBe(2)
    expect(mesaje().map(m => ({ id: m.id, client_id: m.client_id }))).toEqual(prima)
    expect(s.chat_documente.length).toBe(1)
    await u.apasa(u.q('export-inchide'))
    expect(u.confirmari).toEqual([]); expect(c.scrieri).toEqual([])
  })
  it('chat ERP: fișierul refuzat la verificare = nimic trimis (nici textul); fără sesiune = mesaj, motorul nu pornește', async () => {
    const c = clientFals(); const mf = motorFals({ refuzDoc: 'Fișierul e prea mare.' })
    const u = await monteaza(c, { creeazaMotor: mf.fabrica })
    await pregatesteExportul(u, { format: 'xlsx' })
    await u.apasa(u.q('trimite-chat')); await pana(u, () => !!u.q('chat-conv-13')); await u.apasa(u.q('chat-conv-13')); await u.apasa(u.q('chat-confirma'))
    await pana(u, () => !!u.q('chat-eroare'))
    expect(u.q('chat-eroare').textContent).toMatch(/Fișierul nu s-a putut trimite: Fișierul e prea mare\. Nu s-a trimis nimic\./)
    expect(mf.j.doc.length).toBe(1); expect(mf.j.text).toEqual([]); expect(u.q('chat-stare-doc')).toBeNull()
    curata.pop()()
    const c2 = clientFals({ sesiune: null }); const mf2 = motorFals()
    const u2 = await monteaza(c2, { creeazaMotor: mf2.fabrica })
    await pregatesteExportul(u2, { format: 'xlsx' })
    await u2.apasa(u2.q('trimite-chat')); await pana(u2, () => !!u2.q('chat-fara-sesiune'))
    expect(mf2.j.creari).toEqual([]); expect(c.scrieri).toEqual([]); expect(c2.scrieri).toEqual([])
  })
})

dom('gardaParasire — butonul „Înapoi” al browserului', () => {
  it('santinela prinde primul „Înapoi”: „rămân” o pune la loc, „plec” merge efectiv înapoi; dezarmarea cu scoatere o elimină', async () => {
    const j = new JSDOM('<!doctype html>', { url: 'https://erp.test/executie?proiect=7&tab=santiere' })
    const w = j.window, h = w.history, pauza = () => new Promise(r => setTimeout(r, 25))
    h.pushState({ idx: 1, key: 'k1' }, '', '/executie?proiect=7&tab=echipe')
    const raspunsuri = [false, true]; let intrebari = 0
    const g = armeazaInapoi(w, () => { intrebari++; return raspunsuri.shift() })
    expect(h.length).toBe(3); expect(h.state).toEqual({ idx: 1, key: 'k1', __echipeSantinela: true }); expect(w.location.search).toBe('?proiect=7&tab=echipe')
    h.back(); await pauza()
    expect(intrebari).toBe(1); expect(h.state.__echipeSantinela).toBe(true); expect(w.location.search).toBe('?proiect=7&tab=echipe')
    h.back(); await pauza(); await pauza()
    expect(intrebari).toBe(2); expect(w.location.search).toBe('?proiect=7&tab=santiere')   // a plecat efectiv
    g.dezarmeaza(true)
    // a doua armare + dezarmare cu scoatere (modificările au dispărut): santinela iese din istoric, fără întrebare
    h.pushState({ idx: 1 }, '', '/executie?proiect=7&tab=echipe')
    let q2 = 0
    const g2 = armeazaInapoi(w, () => { q2++; return false })
    expect(h.state.__echipeSantinela).toBe(true)
    g2.dezarmeaza(true); await pauza()
    expect(h.state.__echipeSantinela).toBeUndefined(); expect(q2).toBe(0); expect(w.location.search).toBe('?proiect=7&tab=echipe')
    // fără history (mediu ciudat) = nimic, fără eroare
    expect(() => armeazaInapoi({}, () => true).dezarmeaza(true)).not.toThrow()
    w.close()
  })
})

// ── PR 3: legătura cu baza de date (serverul FALS din echipeServerFals.testutil.js = migrarea 20270328a „aplicată”) ──────────────────────
const LUNI = '2027-03-22'
const RE_CHEIE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
const zileDe = l => Array.from({ length: 7 }, (_, k) => { const d = new Date(l + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + k); return d.toISOString().slice(0, 10) })
// săptămâna 15–21.03 salvată (versiunea 4): „Sudură” (11) = 101, 102 + mașina 203; „Izolații” (12) = 103
function saptamana15() {
  const alocari = []
  for (const z of zileDe('2027-03-15')) {
    alocari.push({ data: z, employee_id: 101, ordine: 0, echipa_id: 11, echipa_baza_id: 11 }, { data: z, employee_id: 102, ordine: 1, echipa_id: 11, echipa_baza_id: 11 },
      { data: z, employee_id: 103, ordine: 2, echipa_id: 12, echipa_baza_id: 12 }, { data: z, active_id: 203, ordine: 3, echipa_id: 11, echipa_baza_id: 11 })
  }
  return { '2027-03-15': { versiune: 4, echipe: [{ id: 11, nume: 'Sudură', sarcina: { tip: 'tronson', valoare: 'T3' }, completa: true }, { id: 12, nume: 'Izolații', sarcina: null }], alocari } }
}
// săptămâna curentă deja salvată (versiunea 2), pornită din 21.03
function saptamanaCurenta() {
  const s = saptamana15()
  s[LUNI] = { versiune: 2, preluat_din: '2027-03-21', echipe: [{ id: 21, nume: 'Sudură', sarcina: { tip: 'tronson', valoare: 'T3' } }, { id: 22, nume: 'Izolații', sarcina: null }],
    alocari: zileDe(LUNI).flatMap(z => [{ data: z, employee_id: 101, ordine: 0, echipa_id: 21, echipa_baza_id: 21 }, { data: z, employee_id: 103, ordine: 2, echipa_id: 22, echipa_baza_id: 22 }]) }
  return s
}
const cuServer = (o = {}, T = tabeleDeBaza()) => {
  const server = serverPlanFals({ azi: '2027-03-24', ...o })
  T.profiles = [{ id: 'uid-alt', name: 'Șef Sintetic' }, { id: 'uid-sintetic', name: 'Cont Test' }]
  return { server, c: clientFals({ T, server }) }
}
const salvari = c => c.rpcuri.filter(n => n === 'fn_executie_plan_salveaza_lot').length

dom('EchipeTab — PR 3: citirea și salvarea prin baza de date', () => {
  it('migrarea neaplicată (funcția lipsește): ecranul ca înainte, fără mesaj de eroare; „Salvează” oprit; un singur apel, de citire', async () => {
    const c = clientFals(); const u = await monteaza(c)
    expect(c.rpcuri).toEqual(['fn_executie_plan_citeste'])
    expect(u.q('echipe-eroare')).toBeNull(); expect(u.coloaneIds()).toEqual(['nealocati', 'p:A', 'p:B'])
    expect(u.q('buton-salveaza').disabled).toBe(true); expect(u.text()).toContain('Salvarea vine în pasul următor')
    expect(u.q('banda-salvare')).toBeNull(); expect(u.q('doar-citire')).toBeNull()
    await trageMouse(u, 'o:104', u.coloana('p:A')); expect(u.coloanaLui('o:104')).toBe('p:A')   // planificarea merge ca înainte
    expect(c.scrieri).toEqual([])
  })
  it('altă eroare a citirii = eroare VIZIBILĂ (nu modul de azi pe tăcute); fără drept = mesaj clar', async () => {
    const { server, c } = cuServer()
    server.citireEroare = { data: null, error: { code: 'XX000', message: 'eroare sintetică la citire' }, status: 500 }
    const u = await monteaza(c)
    expect(u.q('echipe-eroare').textContent).toMatch(/Datele nu s-au putut citi: eroare sintetică la citire/)
    expect(u.coloaneIds()).toEqual([]); expect(u.q('buton-salveaza').disabled).toBe(true)
    server.citireEroare = { data: null, error: { code: '42501', hint: 'PLAN_FARA_DREPT', message: 'x' }, status: 403 }
    await u.apasa(u.q('echipe-eroare').querySelector('button'))
    expect(u.q('echipe-eroare').textContent).toMatch(/Nu ai drept să vezi planul echipelor pe acest proiect/)
    server.citireEroare = null
    await u.apasa(u.q('echipe-eroare').querySelector('button'))
    expect(u.q('echipe-eroare')).toBeNull(); expect(u.coloaneIds()).toEqual(['nealocati', 'n1', 'n2'])
    expect(salvari(c)).toBe(0); expect(c.scrieri).toEqual([])
  })
  it('fără nimic în baza de date: propunerea din pontaj (echipe noi, zilele trecute goale) se salvează o dată; apoi se recitește (id-uri reale, „Plan salvat”)', async () => {
    const { server, c } = cuServer(); const u = await monteaza(c)
    expect(u.coloaneIds()).toEqual(['nealocati', 'n1', 'n2'])
    expect(u.q('banda-preluare').textContent).toMatch(/ultima zi normală de lucru.*nesalvat încă: „Salvează” îl păstrează/)
    expect(u.coloanaLui('o:101')).toBe('n1')
    await u.apasa(u.q('zi-0')); expect(u.coloanaLui('o:101')).toBe('nealocati')   // luni a trecut: în baza de date nu e nimic pe ea
    await u.apasa(u.q('zi-2'))
    const b = u.q('buton-salveaza'); expect(b.disabled).toBe(false); expect(b.textContent).toMatch(/Salvează/)
    await u.apasa(b)
    expect(server.apeluriSalvare.length).toBe(1)
    const cer = server.apeluriSalvare[0]
    expect(Object.keys(cer).sort()).toEqual(['cheie', 'diferente', 'luni', 'proiect_id', 'sursa', 'versiune'])
    expect(cer).toMatchObject({ proiect_id: 7, luni: LUNI, versiune: 0, sursa: null }); expect(cer.cheie).toMatch(RE_CHEIE)
    expect(cer.diferente.echipeNoi).toEqual([{ id: 'n1', nume: 'Echipa A', sarcina: null }, { id: 'n2', nume: 'Echipa B', sarcina: null }])
    expect(cer.diferente.mutari.length).toBeGreaterThan(0); expect(cer.diferente.mutari.every(m => m.zi >= '2027-03-24')).toBe(true)
    // recitit din baza de date: id-urile reale ale echipelor, aceeași planificare
    expect(u.coloaneIds()).toEqual(['nealocati', '1001', '1002']); expect(u.coloanaLui('o:101')).toBe('1001'); expect(u.coloanaLui('o:103')).toBe('1002')
    expect(u.q('banda-preluare').textContent).toMatch(/Plan salvat \(ultima salvare 24\.03\.2027, 11:11\)/)
    expect(u.q('echipe-mesaj').textContent).toMatch(/✓ Planul a fost salvat/)
    expect(u.q('buton-salveaza').disabled).toBe(true); expect(u.q('salvare-motiv').textContent).toBe('Nimic de salvat')
    expect(server.saptamani[LUNI].versiune).toBe(1); expect(salvari(c)).toBe(1); expect(c.scrieri).toEqual([])
  })
  it('săptămâna preluată (din duminica ultimei săptămâni salvate): banda o spune; mutarea + salvarea trimit sursa văzută; după salvare = plan propriu', async () => {
    const { server, c } = cuServer({ saptamani: saptamana15() }); const u = await monteaza(c)
    expect(u.coloaneIds()).toEqual(['nealocati', '11', '12'])
    expect(u.q('banda-preluare').textContent).toMatch(/Preluat din duminică 21\.03\.2027 \(ultima zi planificată\) · nesalvat încă/)
    expect(u.coloanaLui('o:102')).toBe('11'); expect(u.coloana('11').textContent).not.toMatch(/✓ Echipă completă/)   // bifa nu se preia
    await trageMouse(u, 'o:104', u.coloana('12')); expect(u.coloanaLui('o:104')).toBe('12')
    await u.apasa(u.q('buton-salveaza'))
    const cer = server.apeluriSalvare[0]
    expect(cer).toMatchObject({ versiune: 0, sursa: { zi: '2027-03-21', versiune: 4 } })
    expect(cer.diferente.mutari.map(m => [m.cheie, m.zi, m.de, m.la, m.deBaza, m.laBaza])).toEqual(['2027-03-24', '2027-03-25', '2027-03-26', '2027-03-27', '2027-03-28'].map(z => ['o:104', z, null, '12', null, '12']))
    expect(u.coloaneIds()).toEqual(['nealocati', '1001', '1002']); expect(u.coloanaLui('o:104')).toBe('1002')
    expect(u.q('banda-preluare').textContent).toMatch(/Plan salvat .* · pornit din duminică 21\.03\.2027/)
    expect(c.scrieri).toEqual([])
  })
  it('RĂSPUNS PIERDUT DUPĂ COMMIT: „nu știm”; planul se blochează; reîncercarea trimite ACEEAȘI cerere (aceeași cheie) → „deja”, aplicată o singură dată', async () => {
    const { server, c } = cuServer({ saptamani: saptamanaCurenta() }); const u = await monteaza(c)
    await trageMouse(u, 'o:104', u.coloana('22'))
    server.comportament.push({ pierdut: true })
    await u.apasa(u.q('buton-salveaza'))
    expect(u.q('banda-salvare').getAttribute('data-stare')).toBe('necunoscut')
    expect(u.q('banda-salvare').textContent).toMatch(/Nu știm dacă salvarea a ajuns.*nu se face de două ori/)
    expect(u.q('buton-salveaza').textContent).toMatch(/Reîncearcă salvarea/); expect(u.q('buton-salveaza').disabled).toBe(false)
    // planul nu se mai schimbă până la lămurire: tras, anulare, schimbarea săptămânii
    await trageMouse(u, 'o:105', u.coloana('21')); expect(u.coloanaLui('o:105')).not.toBe('21')
    await u.apasa(u.q('anuleaza')); expect(u.coloanaLui('o:104')).toBe('22'); expect(u.q('echipe-mesaj').textContent).toMatch(/nu e încă lămurită/)
    await u.apasa(u.q('sapt-inainte')); expect(u.q('saptamana').textContent).toBe('22.03 – 28.03.2027'); expect(u.q('echipe-mesaj').textContent).toMatch(/Lămurește întâi salvarea/)
    expect(server.saptamani[LUNI].versiune).toBe(3)   // în baza de date chiar s-a salvat
    await u.apasa(u.q('salvare-reincearca'))
    expect(server.apeluriSalvare.length).toBe(2); expect(server.apeluriSalvare[1]).toEqual(server.apeluriSalvare[0])   // identic, aceeași cheie
    expect(server.saptamani[LUNI].versiune).toBe(3); expect(server.ops.size).toBe(1)
    expect(u.q('banda-salvare')).toBeNull(); expect(u.q('echipe-mesaj').textContent).toMatch(/Salvarea era deja făcută/)
    expect(u.coloanaLui('o:104')).toBe('22'); expect(c.scrieri).toEqual([])
  })
  it('timp depășit FĂRĂ COMMIT: „nu știm”; reîncercarea cu aceeași cheie salvează o singură dată (nu „deja”)', async () => {
    const { server, c } = cuServer({ saptamani: saptamanaCurenta() }); const u = await monteaza(c, { timpSalvareMs: 25 })
    await trageMouse(u, 'o:104', u.coloana('22'))
    server.comportament.push({ timp: true })
    await u.apasa(u.q('buton-salveaza')); await u.doarma(60); await u.asteapta()
    expect(u.q('banda-salvare').getAttribute('data-stare')).toBe('necunoscut'); expect(server.saptamani[LUNI].versiune).toBe(2)
    await u.apasa(u.q('buton-salveaza'))
    expect(server.apeluriSalvare.map(x => x.cheie)).toEqual([server.apeluriSalvare[0].cheie, server.apeluriSalvare[0].cheie])
    expect(server.saptamani[LUNI].versiune).toBe(3); expect(u.q('echipe-mesaj').textContent).toMatch(/✓ Planul a fost salvat/)
  })
  it('dublu-clic pe „Salvează” = o singură salvare', async () => {
    const { server, c } = cuServer({ saptamani: saptamanaCurenta() }); const u = await monteaza(c)
    await trageMouse(u, 'o:104', u.coloana('22'))
    const b = u.q('buton-salveaza')
    await u.act(async () => { b.dispatchEvent(new u.j.window.MouseEvent('click', { bubbles: true })); b.dispatchEvent(new u.j.window.MouseEvent('click', { bubbles: true })) })
    await u.asteapta()
    expect(server.apeluriSalvare.length).toBe(1); expect(salvari(c)).toBe(1); expect(server.saptamani[LUNI].versiune).toBe(3)
  })
  it('OCUPAT (altcineva salvează chiar atunci): „încearcă din nou”, munca rămâne pe ecran; reîncercarea folosește aceeași cheie', async () => {
    const { server, c } = cuServer({ saptamani: saptamanaCurenta() }); const u = await monteaza(c)
    await trageMouse(u, 'o:104', u.coloana('22'))
    server.comportament.push({ refuz: 'PLAN_OCUPAT' })
    await u.apasa(u.q('buton-salveaza'))
    const banda = u.q('banda-salvare')
    expect(banda.getAttribute('data-cod')).toBe('PLAN_OCUPAT'); expect(banda.textContent).toMatch(/se salvează chiar acum de altcineva. Încearcă din nou peste câteva secunde. Nimic nu s-a salvat/)
    expect(banda.textContent).not.toMatch(/PLAN_|409/)
    expect(u.coloanaLui('o:104')).toBe('22'); expect(server.saptamani[LUNI].versiune).toBe(2)
    await u.apasa(u.q('salvare-reincearca'))
    expect(server.apeluriSalvare[1].cheie).toBe(server.apeluriSalvare[0].cheie); expect(server.saptamani[LUNI].versiune).toBe(3)
  })
  it('CONFLICT (altcineva a salvat între timp): nimic suprascris; cine / când; munca rămâne pe ecran; „Salvează” oprit; reîncărcarea la cerere', async () => {
    const { server, c } = cuServer({ saptamani: saptamanaCurenta() }); const u = await monteaza(c)
    await trageMouse(u, 'o:104', u.coloana('22'))
    server.comportament.push({ inainte: s => s.salveazaAltcineva(LUNI, w => { w.echipe[0].nume = 'Sudură Nord' }) })
    await u.apasa(u.q('buton-salveaza'))
    const banda = u.q('banda-salvare')
    expect(banda.getAttribute('data-stare')).toBe('conflict')
    expect(banda.textContent).toMatch(/Altcineva a salvat planul acestei săptămâni între timp/)
    expect(u.q('salvare-detaliu').textContent).toMatch(/Ultima salvare: Șef Sintetic, 24\.03\.2027, 10:55\./)
    expect(u.q('salvare-detaliu').textContent).toMatch(/modificările de pe ecran se pierd/)
    expect(u.coloanaLui('o:104')).toBe('22'); expect(u.coloana('21').textContent).toMatch(/Sudură/)
    expect(u.q('buton-salveaza').disabled).toBe(true); expect(u.q('salvare-motiv').textContent).toMatch(/Reîncarcă întâi/)
    expect(server.apeluriSalvare.length).toBe(1); expect(server.saptamani[LUNI].echipe[0].nume).toBe('Sudură Nord')
    // „rămân”: nimic; „da”: planul salvat de celălalt
    u.j.window.__raspuns = false
    await u.apasa(u.q('salvare-reincarca')); expect(u.coloanaLui('o:104')).toBe('22'); expect(u.confirmari.at(-1)).toMatch(/Modificările tale de pe ecran se pierd/)
    u.j.window.__raspuns = true
    await u.apasa(u.q('salvare-reincarca'))
    expect(u.q('banda-salvare')).toBeNull(); expect(u.coloana('21').textContent).toMatch(/Sudură Nord/); expect(u.coloanaLui('o:104')).not.toBe('22')
    expect(server.apeluriSalvare.length).toBe(1); expect(c.scrieri).toEqual([])
  })
  it('fără drept de scriere (poate_scrie = false): doar citire — fără tras, fără editare / echipă nouă / „Mută în”, „Salvează” oprit, nicio salvare', async () => {
    const { server, c } = cuServer({ saptamani: saptamanaCurenta(), poateScrie: false }); const u = await monteaza(c)
    expect(u.q('doar-citire').textContent).toMatch(/Doar citire/)
    expect(u.q('buton-salveaza').disabled).toBe(true); expect(u.q('salvare-motiv').textContent).toMatch(/Doar citire/)
    expect(u.q('edit-21')).toBeNull(); expect(u.q('dizolva-21')).toBeNull(); expect(u.q('echipa-noua')).toBeNull()
    expect(u.coloana('21').querySelector('input[type="checkbox"][aria-label^="Echipă completă"]').disabled).toBe(true)
    await trageMouse(u, 'o:104', u.coloana('22')); expect(u.coloanaLui('o:104')).not.toBe('22')
    await u.apasa(u.d.querySelector('[data-bifa="o:104"]')); expect(u.q('bara-selectie')).toBeNull()
    expect(server.apeluriSalvare).toEqual([]); expect(c.scrieri).toEqual([])
  })
  it('dreptul pierdut între citire și salvare: refuz clar, ecranul trece pe doar citire; nimic salvat', async () => {
    const { server, c } = cuServer({ saptamani: saptamanaCurenta() }); const u = await monteaza(c)
    await trageMouse(u, 'o:104', u.coloana('22'))
    server.comportament.push({ refuz: 'PLAN_FARA_DREPT' })
    await u.apasa(u.q('buton-salveaza'))
    expect(u.q('banda-salvare').textContent).toMatch(/Nu ai drept să modifici planul acestui proiect. Nimic nu s-a salvat/)
    expect(u.q('doar-citire')).not.toBeNull(); expect(u.q('buton-salveaza').disabled).toBe(true)
    expect(server.saptamani[LUNI].versiune).toBe(2)
  })
  it('ziua a trecut între timp pe ceasul bazei de date: refuz, „Reîncarcă planul”; nimic salvat', async () => {
    const { server, c } = cuServer({ saptamani: saptamanaCurenta() }); const u = await monteaza(c)
    await trageMouse(u, 'o:104', u.coloana('22'))
    server.azi = '2027-03-25'
    await u.apasa(u.q('buton-salveaza'))
    expect(u.q('banda-salvare').getAttribute('data-cod')).toBe('PLAN_ZI_TRECUTA'); expect(u.q('banda-salvare').textContent).toMatch(/O zi din schimbări a trecut/)
    expect(u.q('salvare-reincarca')).not.toBeNull(); expect(u.q('buton-salveaza').disabled).toBe(true)
    expect(server.saptamani[LUNI].versiune).toBe(2)
  })
  it('SIMULARE cu baza de date disponibilă: mutări, bife, echipă nouă — ZERO apeluri de salvare, „Salvează” oprit', async () => {
    const { server, c } = cuServer({ saptamani: saptamanaCurenta() }); const u = await monteaza(c)
    await u.apasa(u.q('buton-simulare'))
    expect(u.q('banda-simulare')).not.toBeNull(); expect(u.coloaneIds()).toEqual(['nealocati', '21', '22'])
    await trageMouse(u, 'o:104', u.coloana('22')); expect(u.coloanaLui('o:104')).toBe('22')
    await u.apasa(u.q('echipa-noua')); await u.scrieText(u.q('echipa-noua-nume'), 'Echipa simulată'); await u.apasa(u.q('echipa-noua-ok'))
    const b = u.q('buton-salveaza'); expect(b.disabled).toBe(true); expect(u.text()).toContain('Simulare: nu se salvează nimic')
    await u.apasa(b)
    await u.apasa(u.q('sapt-inainte')); await u.apasa(u.q('sapt-inapoi'))
    expect(server.apeluriSalvare).toEqual([]); expect(salvari(c)).toBe(0); expect(c.scrieri).toEqual([])
    expect(c.rpcuri.every(n => n === 'fn_executie_plan_citeste')).toBe(true)
  })
  it('fila: o vede doar cine are `vede` (regula din echipeVizibilitate.js); fără ea, nicio citire', async () => {
    const { server, c } = cuServer(); const u = await monteaza(c, { isOwner: true, vede: false })
    expect(u.q('echipe-ascunsa')).not.toBeNull(); expect(c.rpcuri).toEqual([]); expect(server.apeluriCitire).toEqual([])
  })
})

// ── jak r1 (PR #1562): P1 necunoscut + refuz la retrimitere, P2 sarcina zilelor trecute, P3 ziua serverului ───────────────────────────────
// Prima cerere „rămasă pe drum” = serverul fals nu răspunde și nu scrie nimic ({ timp: true }); „comite mai târziu” = aceeași cerere aplicată
// direct în serverul fals (server.salveaza) DUPĂ răspunsul retrimiterii.
const aplicaMaiTarziu = server => server.salveaza({ p_cerere: server.apeluriSalvare[0] })
dom('EchipeTab — jak r1: necunoscut păstrat, sarcina zilei, ziua serverului', () => {
  it('P1: timp depășit, apoi OCUPAT la retrimitere = tot NECUNOSCUT (plan blocat, aceeași cheie, ambele ieșiri, fără „nimic nu s-a salvat”); prima comite → „deja”', async () => {
    const { server, c } = cuServer({ saptamani: saptamanaCurenta() }); const u = await monteaza(c, { timpSalvareMs: 25 })
    await trageMouse(u, 'o:104', u.coloana('22'))
    server.comportament.push({ timp: true }, { refuz: 'PLAN_OCUPAT' })
    await u.apasa(u.q('buton-salveaza')); await u.doarma(60); await u.asteapta()
    expect(u.q('banda-salvare').getAttribute('data-stare')).toBe('necunoscut')
    await u.apasa(u.q('salvare-reincearca'))
    const banda = u.q('banda-salvare')
    expect(banda.getAttribute('data-stare')).toBe('necunoscut'); expect(banda.getAttribute('data-cod')).toBe('PLAN_OCUPAT')
    expect(banda.textContent).toMatch(/Nu se știe încă dacă salvarea de mai devreme a ajuns/); expect(banda.textContent).not.toMatch(/nimic nu s-a salvat/i)
    expect(u.q('salvare-reincearca')).not.toBeNull(); expect(u.q('salvare-reincarca')).not.toBeNull()
    expect(server.apeluriSalvare.length).toBe(2); expect(server.apeluriSalvare[1]).toEqual(server.apeluriSalvare[0])
    // planul rămâne blocat: tras, anulare, săptămâna
    await trageMouse(u, 'o:105', u.coloana('21')); expect(u.coloanaLui('o:105')).not.toBe('21')
    await u.apasa(u.q('anuleaza')); expect(u.coloanaLui('o:104')).toBe('22')
    await u.apasa(u.q('sapt-inainte')); expect(u.q('saptamana').textContent).toBe('22.03 – 28.03.2027')
    // prima cerere comite abia acum; reîncercarea (aceeași cheie) o găsește: „deja”, aplicată o singură dată
    expect((await aplicaMaiTarziu(server)).data.versiune).toBe(3)
    await u.apasa(u.q('salvare-reincearca'))
    expect(server.apeluriSalvare.at(-1).cheie).toBe(server.apeluriSalvare[0].cheie); expect(server.saptamani[LUNI].versiune).toBe(3); expect(server.ops.size).toBe(1)
    expect(u.q('banda-salvare')).toBeNull(); expect(u.q('echipe-mesaj').textContent).toMatch(/Salvarea era deja făcută/)
    expect(c.scrieri).toEqual([])
  })
  it('P1: după necunoscut, refuzul de program la retrimitere (4xx fără cod) nu deblochează nimic; „Reîncarcă” = singura cale, cu mesaj corect (versiune neschimbată)', async () => {
    const { server, c } = cuServer({ saptamani: saptamanaCurenta() }); const u = await monteaza(c, { timpSalvareMs: 25 })
    await trageMouse(u, 'o:104', u.coloana('22'))
    server.comportament.push({ timp: true }, { refuz: 'PLAN_CERERE_INVALIDA' })
    await u.apasa(u.q('buton-salveaza')); await u.doarma(60); await u.asteapta()
    await u.apasa(u.q('salvare-reincearca'))
    expect(u.q('banda-salvare').getAttribute('data-stare')).toBe('necunoscut'); expect(u.q('banda-salvare').textContent).not.toMatch(/nimic nu s-a salvat/i)
    await trageMouse(u, 'o:105', u.coloana('21')); expect(u.coloanaLui('o:105')).not.toBe('21')
    // recitirea: versiunea e tot 2 → spune exact asta, fără „nu s-a salvat”
    await u.apasa(u.q('salvare-reincarca'))
    expect(u.confirmari.at(-1)).toMatch(/Dacă salvarea de mai devreme n-a ajuns/)
    const m = u.q('echipe-mesaj').textContent
    expect(m).toMatch(/încă cel de dinainte de salvarea nelămurită/); expect(m).toMatch(/următoarea salvare de aici va fi oprită/); expect(m).not.toMatch(/nu s-a salvat/i)
    expect(u.q('banda-salvare')).toBeNull(); expect(u.coloanaLui('o:104')).not.toBe('22')
    // prima cerere comite DUPĂ recitire: o salvare nouă de aici e oprită de CAS (conflict), nu suprascrie
    expect((await aplicaMaiTarziu(server)).data.versiune).toBe(3)
    await trageMouse(u, 'o:104', u.coloana('21')); expect(u.coloanaLui('o:104')).toBe('21')
    await u.apasa(u.q('buton-salveaza'))
    expect(u.q('banda-salvare').getAttribute('data-stare')).toBe('conflict'); expect(server.saptamani[LUNI].versiune).toBe(3)
  })
  it('P1: după necunoscut, recitirea care găsește salvarea făcută o spune („a ajuns”)', async () => {
    const { server, c } = cuServer({ saptamani: saptamanaCurenta() }); const u = await monteaza(c, { timpSalvareMs: 25 })
    await trageMouse(u, 'o:104', u.coloana('22'))
    server.comportament.push({ timpDupaCommit: true })
    await u.apasa(u.q('buton-salveaza')); await u.doarma(60); await u.asteapta()
    await u.apasa(u.q('salvare-reincarca'))
    expect(u.q('echipe-mesaj').textContent).toMatch(/conține modificările tale: salvarea de mai devreme a ajuns/)
    expect(u.coloanaLui('o:104')).not.toBeNull(); expect(server.saptamani[LUNI].versiune).toBe(3)
  })
  it('P2: sarcina fixată pe zilele trecute (`zile` din server) se arată pe ziua ei; editarea la mijlocul săptămânii arată la fel înainte și după salvare', async () => {
    const s = saptamanaCurenta()
    s[LUNI].echipe[0].zile = ['2027-03-22', '2027-03-23'].map(data => ({ data, sarcina: { tip: 'tronson', valoare: 'T2' } }))
    const { server, c } = cuServer({ saptamani: s }); const u = await monteaza(c)
    await u.apasa(u.q('zi-0'))
    expect(u.q('sarcina-21').textContent).toBe('Tronson: T2'); expect(u.q('sarcina-acum-21').textContent).toMatch(/de acum: Tronson: T3/)
    await u.apasa(u.q('zi-2'))
    expect(u.q('sarcina-21').textContent).toBe('Tronson: T3'); expect(u.q('sarcina-acum-21')).toBeNull()
    expect(u.q('buton-salveaza').disabled).toBe(true)   // sarcinile zilelor NU sunt o modificare de salvat
    // sarcina „Izolații” (fără sarcină) schimbată miercuri: luni / marți rămân fără sarcină, înainte și după salvare
    await u.apasa(u.q('edit-22')); await u.scrieText(u.q('antet-sarcina'), 'T9'); await u.apasa(u.q('antet-salveaza'))
    await u.apasa(u.q('zi-1'))
    expect(u.q('sarcina-22')).toBeNull(); expect(u.q('sarcina-acum-22').textContent).toMatch(/fără sarcină; de acum: Tronson: T9/)
    await u.apasa(u.q('buton-salveaza'))
    expect(server.apeluriSalvare[0].diferente.sarcini).toEqual([{ id: '22', de: null, la: { tip: 'tronson', valoare: 'T9' } }])
    expect(server.saptamani[LUNI].echipe[1].zile.map(z => [z.data, z.sarcina])).toEqual([['2027-03-22', null], ['2027-03-23', null]])
    expect(u.q('echipe-mesaj').textContent).toMatch(/✓ Planul a fost salvat. Ce vezi e planul din baza de date/)
    await u.apasa(u.q('zi-1'))
    expect(u.q('sarcina-22')).toBeNull(); expect(u.q('sarcina-acum-22').textContent).toMatch(/de acum: Tronson: T9/)
    await u.apasa(u.q('zi-0')); expect(u.q('sarcina-21').textContent).toBe('Tronson: T2')
  })
  it('P3: serverul e deja joi, calculatorul miercuri: miercuri e încuiată, propunerea și salvarea pornesc de joi (fără PLAN_ZI_TRECUTA)', async () => {
    const { server, c } = cuServer({ azi: '2027-03-25' }); const u = await monteaza(c)
    expect(u.q('zi-2').textContent).toMatch(/^🔒/); expect(u.q('zi-3').textContent).not.toMatch(/🔒/)
    await u.apasa(u.q('zi-2')); expect(u.coloanaLui('o:101')).toBe('nealocati')   // propunerea nu pune nimic pe miercuri
    await u.apasa(u.q('buton-salveaza'))
    const m = server.apeluriSalvare[0].diferente.mutari
    expect(m.length).toBeGreaterThan(0); expect(m.every(x => x.zi >= '2027-03-25')).toBe(true)
    expect(server.saptamani[LUNI].versiune).toBe(1); expect(u.q('banda-salvare')).toBeNull()
  })
  it('P3: PLAN_ZI_TRECUTA (serverul a trecut de miezul nopții): ziua se încuie imediat; după „Reîncarcă” mutarea refăcută se salvează (fără refuz repetat)', async () => {
    const { server, c } = cuServer({ saptamani: saptamanaCurenta() }); const u = await monteaza(c)
    await trageMouse(u, 'o:104', u.coloana('22'))
    server.azi = '2027-03-25'
    await u.apasa(u.q('buton-salveaza'))
    expect(u.q('banda-salvare').getAttribute('data-cod')).toBe('PLAN_ZI_TRECUTA')
    expect(u.q('zi-2').textContent).toMatch(/^🔒/)
    await u.apasa(u.q('salvare-reincarca'))
    expect(u.q('zi-2').textContent).toMatch(/^🔒/)
    await u.apasa(u.q('zi-2')); await trageMouse(u, 'o:104', u.coloana('22'))
    await u.apasa(u.q('buton-salveaza'))
    expect(server.apeluriSalvare.length).toBe(2); expect(server.apeluriSalvare[1].diferente.mutari.every(x => x.zi >= '2027-03-25')).toBe(true)
    expect(u.q('banda-salvare')).toBeNull(); expect(server.saptamani[LUNI].versiune).toBe(3)
  })
  it('P3: săptămâna deschisă = a serverului (calculatorul încă duminică 23:50, serverul luni); miezul nopții local nu mută ziua; doar serverul o mută', async () => {
    const ceas = { t: new Date('2027-03-28T20:50:00Z') }   // 23:50 ora României, duminică
    const { server, c } = cuServer({ azi: '2027-03-29' }); const u = await monteaza(c, { acum: () => ceas.t, verificaZiMs: 20, reverificaZiMs: 60 })
    expect(u.q('saptamana').textContent).toBe('29.03 – 04.04.2027'); expect(server.apeluriCitire.at(-1).p_luni).toBe('2027-03-29')
    expect(u.q('zi-0').textContent).not.toMatch(/🔒/)
    ceas.t = new Date('2027-03-28T21:05:00Z')   // 00:05 luni pe calculator
    await u.doarma(80); await u.asteapta()
    expect(u.q('zi-0').textContent).not.toMatch(/🔒/); expect(u.q('zi-1').textContent).not.toMatch(/🔒/)
    expect(u.text()).not.toMatch(/A trecut miezul nopții/)
    ceas.t = new Date('2027-03-29T21:05:00Z')   // 00:05 marți pe calculator, dar serverul încă luni: nimic nu se încuie (jak r2 P1)
    await u.doarma(80); await u.asteapta()
    expect(u.q('zi-0').textContent).not.toMatch(/🔒/); expect(u.text()).not.toMatch(/A trecut miezul nopții/)
    server.azi = '2027-03-30'                   // serverul trece și el: reverificarea o aduce
    await u.doarma(120); await u.asteapta()
    expect(u.q('zi-0').textContent).toMatch(/^🔒/); expect(u.q('zi-1').textContent).not.toMatch(/🔒/); expect(u.text()).toMatch(/A trecut miezul nopții: azi e/)
  })
  it('P3: fără funcția de citire (modul de azi) ziua rămâne ora României locală', async () => {
    const c = clientFals(); const u = await monteaza(c, { acum: () => new Date('2027-03-24T22:30:00Z') })   // joi 01:30 ora României
    expect(u.q('zi-2').textContent).toMatch(/^🔒/); expect(u.q('zi-3').textContent).not.toMatch(/🔒/)
  })
})

// ── jak r2 (PR #1562): P1 ziua = ultima zi spusă de server (ceasul doar declanșează reverificarea); P2 trecutul calculat din baza citită ────────
dom('EchipeTab — jak r2: ziua serverului, trecutul din baza citită, schimbările rămase pe zile trecute', () => {
  // serverul: miercuri 23:56 → joi 00:00 (ora României, UTC+2 până la 28.03). Ceasul calculatorului: exact / cu 5 minute înainte (cazul jak) /
  // cu 5 minute în urmă / cu o zi înainte / cu o zi în urmă. Același șir de evenimente = același rezultat pe ecran.
  const scenariu = async decalajMs => {
    const server0 = new Date('2027-03-24T21:56:00Z').getTime()
    const ceas = { t: new Date(server0 + decalajMs) }
    const { server, c } = cuServer({ saptamani: saptamanaCurenta() })
    const u = await monteaza(c, { acum: () => ceas.t, verificaZiMs: 20, reverificaZiMs: 60 })
    await trageMouse(u, 'o:104', u.coloana('22'))   // o modificare nesalvată, miercuri
    const stare = () => [u.q('saptamana').textContent, u.q('zi-2').textContent.startsWith('🔒'), u.q('zi-3').textContent.startsWith('🔒'), !!u.q('nesalvat'), u.coloanaLui('o:104')]
    const pasi = [stare()]
    ceas.t = new Date(ceas.t.getTime() + 8 * 60000)   // serverul încă miercuri 23:59 (doar ceasul local trece, eventual, de miezul nopții)
    await u.doarma(100); await u.asteapta(); pasi.push(stare())
    server.azi = '2027-03-25'; ceas.t = new Date(ceas.t.getTime() + 2 * 60000)   // serverul: joi
    await u.doarma(150); await u.asteapta(); pasi.push(stare())
    return { pasi, u, server }
  }
  it('P1: ceasul calculatorului (exact, ±5 minute, ±1 zi) nu schimbă ziua; doar serverul o schimbă; modificările nesalvate rămân', async () => {
    const rez = []
    for (const d of [0, 5 * 60000, -5 * 60000, 24 * 3600e3, -24 * 3600e3]) rez.push((await scenariu(d)).pasi)
    expect(rez[0]).toEqual([
      ['22.03 – 28.03.2027', false, false, true, '22'],
      ['22.03 – 28.03.2027', false, false, true, '22'],   // miercuri rămâne editabilă cât serverul e miercuri (jak r2: nu se încuie după 1 ms)
      ['22.03 – 28.03.2027', true, false, true, '22'],    // serverul a trecut: miercuri 🔒, modificarea e tot pe ecran
    ])
    for (const r of rez.slice(1)) expect(r).toEqual(rez[0])
  })
  it('P1: reverificarea eșuată lasă ultima zi; refuzul PLAN_ZI_TRECUTA o aduce; banda arată schimbarea rămasă pe ziua trecută, „Renunță” o scoate, restul se salvează', async () => {
    const { server, c } = cuServer({ saptamani: saptamanaCurenta() }); const u = await monteaza(c)
    await u.apasa(u.q('mod-zi')); await trageMouse(u, 'o:105', u.coloana('21'))   // doar miercuri (sudor fără autorizație: confirmare)
    await u.apasa(u.q('confirmare-da')); expect(u.coloanaLui('o:105')).toBe('21')
    await u.apasa(u.q('mod-de_la')); await trageMouse(u, 'o:104', u.coloana('22'))   // de miercuri încolo
    expect(u.coloanaLui('o:104')).toBe('22')
    server.citireEroare = { data: null, error: { code: 'XX000', message: 'citire picată' }, status: 500 }
    server.azi = '2027-03-25'
    const n0 = server.apeluriCitire.length
    await u.fereastra('focus')   // reverificarea pică: rămâne miercuri, fără eroare pe ecran, fără pierderi
    expect(server.apeluriCitire.length).toBe(n0 + 1)
    expect(u.q('zi-2').textContent).not.toMatch(/^🔒/); expect(u.q('echipe-eroare')).toBeNull(); expect(u.q('nesalvat')).not.toBeNull()
    expect(u.q('trecut-nesalvat')).toBeNull(); expect(u.q('buton-salveaza').disabled).toBe(false)
    server.citireEroare = null
    await u.apasa(u.q('buton-salveaza'))
    expect(u.q('banda-salvare').getAttribute('data-cod')).toBe('PLAN_ZI_TRECUTA'); expect(server.saptamani[LUNI].versiune).toBe(2)
    expect(u.q('zi-2').textContent).toMatch(/^🔒/)
    const banda = u.q('trecut-nesalvat')
    expect(banda.textContent).toMatch(/Mi 24\.03: 2 oameni \/ utilaje/); expect(banda.textContent).toMatch(/exportă planul/)
    expect(u.q('buton-salveaza').disabled).toBe(true); expect(u.q('salvare-motiv').textContent).toMatch(/zile care au trecut/)
    await u.apasa(u.q('scoate-trecutul'))
    expect(u.q('trecut-nesalvat')).toBeNull(); expect(u.q('banda-salvare')).toBeNull(); expect(u.q('echipe-mesaj').textContent).toMatch(/Am scos schimbările de pe zilele trecute \(2 oameni \/ utilaje\)/)
    await u.apasa(u.q('zi-2')); expect(u.coloanaLui('o:104')).not.toBe('22'); expect(u.coloanaLui('o:105')).not.toBe('21')
    await u.apasa(u.q('zi-3')); expect(u.coloanaLui('o:104')).toBe('22')
    // anularea pasului „Renunță” ar schimba o zi trecută: nu se face
    await u.apasa(u.q('anuleaza')); expect(u.q('trecut-nesalvat')).toBeNull(); expect(u.q('echipe-mesaj').textContent).toMatch(/zi care a trecut între timp/)
    await u.apasa(u.q('buton-salveaza'))
    expect(u.q('banda-salvare')).toBeNull(); expect(server.saptamani[LUNI].versiune).toBe(3)
    expect(server.apeluriSalvare.at(-1).diferente.mutari.every(m => m.zi >= '2027-03-25')).toBe(true)
    expect(u.q('echipe-mesaj').textContent).toMatch(/✓ Planul a fost salvat. Ce vezi e planul din baza de date/)
  })
  it('P1: miezul nopții LOCAL declanșează reverificarea (fără bătaia periodică); fără el, ziua rămâne până la următorul semnal', async () => {
    const ceas = { t: new Date('2027-03-24T21:50:00Z') }   // miercuri 23:50 ora României
    const { server, c } = cuServer({ saptamani: saptamanaCurenta() })
    const u = await monteaza(c, { acum: () => ceas.t, verificaZiMs: 20, reverificaZiMs: 1e9 })
    server.azi = '2027-03-25'; await u.doarma(100); await u.asteapta()
    expect(u.q('zi-2').textContent).not.toMatch(/^🔒/)   // ceasul local încă miercuri: niciun semnal, nicio citire
    ceas.t = new Date('2027-03-24T22:01:00Z'); await u.doarma(100); await u.asteapta()   // 00:01 joi local
    expect(u.q('zi-2').textContent).toMatch(/^🔒/); expect(u.q('zi-3').textContent).not.toMatch(/🔒/)
  })
  it('P1: revenirea în fereastră reverifică ziua (fără să atingă planul); o reverificare cu ziua de ieri (răspuns întârziat) nu întoarce ecranul', async () => {
    const { server, c } = cuServer({ saptamani: saptamanaCurenta() }); const u = await monteaza(c)
    await trageMouse(u, 'o:104', u.coloana('22'))
    const n0 = server.apeluriCitire.length
    server.azi = '2027-03-25'; await u.fereastra('focus')
    expect(server.apeluriCitire.length).toBe(n0 + 1); expect(u.q('zi-2').textContent).toMatch(/^🔒/); expect(u.coloanaLui('o:104')).toBe('22')
    expect(u.q('echipe-mesaj').textContent).toMatch(/A trecut miezul nopții: azi e .*Modificările nesalvate au rămas pe ecran/)
    expect(u.q('trecut-nesalvat')).not.toBeNull()
    server.azi = '2027-03-24'; await u.fereastra('focus')
    expect(u.q('zi-2').textContent).toMatch(/^🔒/)
    expect(server.apeluriSalvare).toEqual([]); expect(c.scrieri).toEqual([])
  })
  it('P2 (jak r3): ziua serverului avansează (reverificare în zbor) cât se încarcă planul: ecranul rămâne pe ziua nouă, propunerea nu pune nimic pe ziua trecută', async () => {
    const { server } = cuServer()
    let deschide = null, blocheaza = false
    const lacat = () => { let f; const p = new Promise(x => { f = x }); return [p, f] }
    const [listele, dauListele] = lacat()
    const T = tabeleDeBaza(); T.profiles = [{ id: 'uid-sintetic', name: 'Cont Test' }]
    const c = clientFals({ T, server, poarta: () => (blocheaza ? listele : null) })
    const u = await monteaza(c); await u.apasa(u.q('sapt-inainte'))
    // reverificarea pleacă și rămâne în zbor
    const citeste = server.citeste
    server.citeste = a => { const [p, f] = lacat(); deschide = f; return p.then(() => citeste(a)) }
    await u.fereastra('focus'); expect(deschide).not.toBeNull(); server.citeste = citeste
    // reîncărcarea primește miercuri, apoi așteaptă listele
    blocheaza = true; await u.apasa(u.q('sapt-inapoi'))
    server.azi = '2027-03-25'; await u.act(async () => { deschide() }); await u.asteapta()   // reverificarea răspunde: joi
    blocheaza = false; await u.act(async () => { dauListele() }); await u.asteapta(); await u.asteapta()
    expect(u.q('zi-2').textContent).toMatch(/^🔒/); expect(u.q('zi-3').textContent).not.toMatch(/🔒/)
    expect(u.q('trecut-nesalvat')).toBeNull()
    await u.apasa(u.q('buton-salveaza'))
    expect(u.q('banda-salvare')).toBeNull(); expect(server.saptamani[LUNI].versiune).toBe(1)
    expect(server.apeluriSalvare.at(-1).diferente.mutari.every(m => m.zi >= '2027-03-25')).toBe(true)
  })
  it('P2 (cazul jak): T3 în bază → T4 miercuri, nesalvat → T5 joi: miercuri arată T3 (ca serverul), nu T4; după salvare + recitire = același ecran', async () => {
    const { server, c } = cuServer({ saptamani: saptamanaCurenta() }); const u = await monteaza(c)
    const sarcina = async (t) => { await u.apasa(u.q('edit-21')); await u.scrieText(u.q('antet-sarcina'), t); await u.apasa(u.q('antet-salveaza')) }
    await sarcina('T4')
    await u.apasa(u.q('zi-1')); expect(u.q('sarcina-21').textContent).toBe('Tronson: T3'); expect(u.q('sarcina-acum-21').textContent).toMatch(/de acum: Tronson: T4/)
    await u.apasa(u.q('zi-2')); expect(u.q('sarcina-21').textContent).toBe('Tronson: T4')   // miercuri = azi: sarcina nouă
    server.azi = '2027-03-25'; await u.fereastra('focus')   // joi pe server
    await sarcina('T5')
    await u.apasa(u.q('zi-2')); expect(u.q('sarcina-21').textContent).toBe('Tronson: T3')   // NU T4 (sarcina intermediară, nesalvată)
    await u.apasa(u.q('zi-3')); expect(u.q('sarcina-21').textContent).toBe('Tronson: T5')
    // anularea până la T3 (sarcina din bază): nimic de fixat; refacerea: din nou T3 pe miercuri
    await u.apasa(u.q('anuleaza')); await u.apasa(u.q('anuleaza'))
    await u.apasa(u.q('zi-2')); expect(u.q('sarcina-21').textContent).toBe('Tronson: T3'); expect(u.q('sarcina-acum-21')).toBeNull()
    await u.apasa(u.q('reface')); await u.apasa(u.q('reface'))
    expect(u.q('sarcina-21').textContent).toBe('Tronson: T3'); expect(u.q('sarcina-acum-21').textContent).toMatch(/de acum: Tronson: T5/)
    await u.apasa(u.q('buton-salveaza'))
    expect(server.apeluriSalvare[0].diferente.sarcini).toEqual([{ id: '21', de: { tip: 'tronson', valoare: 'T3' }, la: { tip: 'tronson', valoare: 'T5' } }])
    expect(server.saptamani[LUNI].echipe[0].zile.map(z => [z.data, z.sarcina.valoare])).toEqual([['2027-03-22', 'T3'], ['2027-03-23', 'T3'], ['2027-03-24', 'T3']])
    expect(u.q('echipe-mesaj').textContent).toMatch(/✓ Planul a fost salvat. Ce vezi e planul din baza de date/)
    await u.apasa(u.q('zi-2')); expect(u.q('sarcina-21').textContent).toBe('Tronson: T3')
  })
})
