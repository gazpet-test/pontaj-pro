// Teste de componentă (review Jakarinos #1379): ecranul TV montat cu react-dom în jsdom, cu un client Supabase FALS (fără rețea).
// (1) accesul revocat la o reîmprospătare = datele dispar imediat de pe ecran; (2) reîmprospătările nu se suprapun (o cerere veche nu se poate
// termina după una nouă); (3) o citire eșuată = „DATE VECHI / INCOMPLETE”, nu „Actualizat”.
// jsdom nu e dependență a proiectului: se caută în node_modules sau în REDARI_JSDOM_DIR. Fără el, suita e SĂRITĂ VIZIBIL.
import React from 'react'
import { afterEach, describe, it, expect, vi } from 'vitest'
import { createRequire } from 'node:module'
import path from 'node:path'

const fals = vi.hoisted(() => ({ proiect: { id: 25, cod_intern: 'P-25', nume: 'Proiect test', data_termen: '2026-12-31', site_id: 40 }, intarziere: 0, apeluriProiect: 0, inZbor: 0, maxInZbor: 0, erori: {}, agataPrimul: false, date: {} }))
vi.mock('../lib/supabase.js', () => {
  const from = (tabel) => {
    ;(fals.citite ||= []).push(tabel)
    const st = { single: false, head: false, gt: null, filtre: [] }
    const b = {
      select: (c, o) => { st.head = o?.head === true; return b }, eq: (k, v) => { st.filtre.push(['eq', k, v]); return b }, lte: (k, v) => { st.filtre.push(['lte', k, v]); return b },
      gte: () => b, in: () => b, gt: (k, v) => { st.gt = [k, v]; return b }, order: () => b, limit: () => b,
      maybeSingle: () => { st.single = true; return b },
      then: async (res, rej) => {
        if (tabel === 'v_executie_dashboard') {
          fals.apeluriProiect++
          if (fals.agataPrimul && fals.apeluriProiect === 1) return new Promise(() => {})   // cerere agățată: nu se termină niciodată
          fals.inZbor++; fals.maxInZbor = Math.max(fals.maxInZbor, fals.inZbor)
          if (fals.intarziere) await new Promise(r => setTimeout(r, fals.intarziere))
          fals.inZbor--
          return Promise.resolve({ data: fals.proiect, error: null }).then(res, rej)
        }
        if (fals.erori[tabel]) return Promise.resolve({ data: null, error: { code: fals.erori[tabel] } }).then(res, rej)
        // numărările (count exact, head) → fals.date['<tabel>#count'] (implicit 0); restul → fals.date[tabel] (valoare sau funcție(st)), paginat pe id
        if (st.head) return Promise.resolve({ data: null, count: fals.date[`${tabel}#count`] ?? 0, error: null }).then(res, rej)
        const x = typeof fals.date[tabel] === 'function' ? fals.date[tabel](st) : fals.date[tabel]
        if (st.single) return Promise.resolve({ data: Array.isArray(x) ? x[0] ?? null : x ?? null, error: null }).then(res, rej)
        const arr = (Array.isArray(x) ? x : []).filter(r => !st.gt || r[st.gt[0]] > st.gt[1])
        return Promise.resolve({ data: arr, error: null }).then(res, rej)
      },
    }
    return b
  }
  return { supabase: { from } }
})
import TvSantier from './TvSantier.jsx'

let JSDOM = null
const surse = [import.meta.url, process.env.REDARI_JSDOM_DIR && path.join(process.env.REDARI_JSDOM_DIR, 'package.json')].filter(Boolean)
for (const s of surse) { try { JSDOM = createRequire(s)('jsdom').JSDOM; break } catch { /* următoarea sursă */ } }
const MOTIV_SARIT = 'SĂRIT: lipsește jsdom (rulează cu REDARI_JSDOM_DIR=<dir cu jsdom instalat>)'
if (!JSDOM) console.warn(`[TvSantier.test] ${MOTIV_SARIT}`)
const dom = JSDOM ? describe : describe.skip

let curata = []
afterEach(() => { [...curata].reverse().forEach(f => f()); curata = [] })
const pauza = (ms) => new Promise(r => setTimeout(r, ms))
async function monteaza(reimprospatareMs, timeoutIncarcareMs) {
  const j = new JSDOM('<!doctype html><div id="r"></div>', { pretendToBeVisual: true, url: 'https://erp.local/tv/25' })
  const vechi = { window: globalThis.window, document: globalThis.document }
  Object.assign(globalThis, { window: j.window, document: j.window.document })
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  const { createRoot } = await import('react-dom/client')
  const { MemoryRouter, Routes, Route } = await import('react-router-dom')
  const act = React.act || (await import('react-dom/test-utils')).act
  const root = createRoot(j.window.document.getElementById('r'))
  await act(async () => { root.render(<MemoryRouter initialEntries={['/tv/25']}><Routes><Route path="/tv/:proiect" element={<TvSantier reimprospatareMs={reimprospatareMs} {...(timeoutIncarcareMs ? { timeoutIncarcareMs } : {})} />} /></Routes></MemoryRouter>) })
  const asteapta = async (ms = 0) => { await act(async () => { await pauza(ms); for (let i = 0; i < 50; i++) await Promise.resolve() }) }
  curata.push(() => { act(() => root.unmount()); Object.assign(globalThis, vechi) })
  return { text: () => j.window.document.body.textContent, q: sel => j.window.document.querySelector(sel), asteapta }
}
const pregateste = () => { fals.proiect = { id: 25, cod_intern: 'P-25', nume: 'Proiect test', data_termen: '2026-12-31', site_id: 40 }; fals.intarziere = 0; fals.apeluriProiect = 0; fals.inZbor = 0; fals.maxInZbor = 0; fals.erori = {}; fals.agataPrimul = false; fals.date = {}; fals.citite = [] }
// un utilaj pe șantier (din ultimul raport) cu ITP expirat → o urgență
const cuItpExpirat = () => {
  fals.date = {
    rapoarte_zilnice: st => st.filtre.some(f => f[0] === 'lte') ? { data: '2020-01-01', utilaje_snapshot: [{ active_id: 5, stare: 'functional' }] } : null,
    logistica_active: [{ id: 5, nr_inmatriculare: 'TST-05', stare: 'Functional' }],
    logistica_documente: [{ id: 1, active_id: 5, entitate_tip: 'activ', tip_id: 1, data_expirare: '2020-01-01' }],
    logistica_tipuri_documente: [{ id: 1, nume: 'ITP' }],
  }
}

dom('TvSantier — reîmprospătarea (review #1379)', () => {
  it('accesul revocat la reîmprospătare: datele dispar imediat, ecranul spune că proiectul nu e accesibil', async () => {
    pregateste()
    const m = await monteaza(80)
    await m.asteapta(20)
    expect(m.text()).toContain('Proiect test')
    fals.proiect = null                                   // RLS nu mai arată proiectul
    await m.asteapta(150)
    expect(m.text()).toContain('nu există sau contul nu are acces')
    expect(m.text()).not.toContain('Proiect test')
  })
  it('reîmprospătările nu se suprapun: cât una e în zbor, alta nu pornește', async () => {
    pregateste(); fals.intarziere = 200
    const m = await monteaza(40)                          // intervalul (40 ms) mult mai scurt decât o încărcare (200 ms)
    await m.asteapta(700)
    expect(fals.maxInZbor).toBe(1)
    expect(fals.apeluriProiect).toBeGreaterThan(1)
  })
  it('o citire eșuată: subsolul spune DATE VECHI / INCOMPLETE (ce lipsește), nu „Actualizat”', async () => {
    pregateste(); fals.erori = { meteo_cache: '500' }
    const m = await monteaza(10000)
    await m.asteapta(30)
    expect(m.text()).toContain('DATE VECHI / INCOMPLETE')
    expect(m.text()).toContain('incomplete: vremea')
    expect(m.text()).not.toContain('Actualizat la')
  })
  it('o cerere agățată nu blochează TV-ul: după timeout e abandonată, reîmprospătarea următoare pornește (și vede revocarea)', async () => {
    pregateste(); fals.agataPrimul = true
    const m = await monteaza(80, 50)
    await m.asteapta(40)
    expect(m.text()).not.toContain('Proiect test')
    await m.asteapta(200)
    expect(fals.apeluriProiect).toBeGreaterThan(1)
    expect(m.text()).toContain('Proiect test')
    fals.proiect = null
    await m.asteapta(200)
    expect(m.text()).toContain('nu există sau contul nu are acces')
  })
  it('alertele: o listă goală bună, apoi o citire eșuată → bara arată „—”, nu „0”, și nu „Nicio alertă”', async () => {
    pregateste()
    const m = await monteaza(80)
    await m.asteapta(30)
    expect(m.q('[data-bara-alerte]').textContent).toBe('0')
    fals.erori = { meteo_cache: '500' }                  // alertele depind de vreme → eroare
    await m.asteapta(150)
    expect(m.q('[data-bara-alerte]').textContent).toBe('—')
    expect(m.q('[data-bara-alerte-total]').textContent).toBe('alerte necitite')
    expect(m.text()).not.toContain('Nicio alertă deschisă')
  })
})

dom('TvSantier — dashboard pe lucrare (31.12.2026)', () => {
  it('bara: „N urgente” + „din M”, roșu doar când N > 0 (proba inversă: fără urgențe nu e roșu)', async () => {
    pregateste(); cuItpExpirat()
    const m = await monteaza(10000)
    await m.asteapta(40)
    expect(m.q('[data-bara-alerte]').textContent).toBe('1')
    expect(m.q('[data-bara-alerte-total]').textContent).toBe('din 1 alerte')
    expect(m.q('[data-bara-rosu]').getAttribute('data-bara-rosu')).toBe('1')
    // o alertă NE-urgentă (revizie depășită): „0 urgente din 1”, fără roșu
    pregateste(); cuItpExpirat()
    fals.date.logistica_documente = []
    fals.date.v_logistica_alerte_globale = [{ tip: 'revizie_km', nivel: 'critic', asset_id: 5, mesaj: 'm' }]
    const m2 = await monteaza(10000)
    await m2.asteapta(40)
    expect(m2.q('[data-bara-alerte]').textContent).toBe('0')
    expect(m2.q('[data-bara-alerte-total]').textContent).toBe('din 1 alerte')
    expect(m2.q('[data-bara-rosu]').getAttribute('data-bara-rosu')).toBe('0')
  })
  it('oameni: rând cu zerouri = „toți pontați absenți”; fără rând = „nimeni pontat (încă)”', async () => {
    pregateste(); fals.date = { v_pontaj_personal_santier: { sudori: 0, lacatusi: 0, operatori: 0, soferi: 0, necalificati: 0, tesa: 0, altii: 0 } }
    const m = await monteaza(10000)
    await m.asteapta(40)
    expect(m.text()).toContain('Nimeni prezent azi pe șantier (toți pontați absenți).')
    pregateste()
    const m2 = await monteaza(10000)
    await m2.asteapta(40)
    expect(m2.text()).toContain('Nimeni pontat azi (încă).')
    expect(m2.text()).not.toContain('toți pontați absenți')
  })
  it('ploaia: banda albastră doar când plouă în următoarele 3 zile; fără ea când nu plouă sau prognoza lipsește; materialele nu se citesc pe TV', async () => {
    // prognoza construită pe ziua de azi a României (testul rulează în orice zi); cifrele sunt sintetice
    const azi = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Bucharest', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date())
    const z = n => new Date(Date.parse(`${azi}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10)
    const rand = (ploaie) => ({ site_id: 40, curent: { temp: 3, icon: 'cloudy.png', vreme: 'Cloudy', vant_kph: 10 }, alerte: [], actualizat_la: new Date().toISOString(),
      prognoza: [0, 1, 2, 3].map(n => ({ data: z(n), min: 0, max: 5, icon: 'cloudy.png', vreme: 'Cloudy', prob: ploaie && n === 2 ? 90 : 10, precip_mm: ploaie && n === 2 ? 7 : 0, rafale_kph: 20 })) })
    pregateste(); fals.date = { meteo_cache: rand(true) }
    const m = await monteaza(10000)
    await m.asteapta(40)
    expect(m.q('[data-tv-ploaie]').textContent).toMatch(/^🌧 Ploaie \S+: pregătiți lucrări în atelier \/ interior\.$/)
    expect(fals.citite).not.toContain('comenzi_furnizor_linii')
    expect(m.q('[data-date-vechi]')).toBe(null)
    pregateste(); fals.date = { meteo_cache: rand(false) }
    const m2 = await monteaza(10000)
    await m2.asteapta(40)
    expect(m2.q('[data-tv-ploaie]')).toBe(null)
    pregateste(); fals.date = { meteo_cache: { ...rand(false), prognoza: null } }
    const m3 = await monteaza(10000)
    await m3.asteapta(40)
    expect(m3.q('[data-tv-ploaie]')).toBe(null)
    expect(m3.text()).not.toMatch(/fără ploaie/i)
  })
  it('totul citit (inclusiv numărările de suduri / comenzi): „Actualizat la”, nu „incomplete”', async () => {
    pregateste()
    const m = await monteaza(10000)
    await m.asteapta(40)
    expect(m.q('[data-subsol]').textContent).toMatch(/^Actualizat la/)
  })
})
