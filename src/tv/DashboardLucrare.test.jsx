// Fila „📈 Dashboard” din Execuție montată în jsdom cu un client Supabase FALS (fără rețea). Date sintetice.
// (1) toate cardurile pe o pagină + „Actualizat la”; (2) eroarea unui card rămâne în cardul lui; (3) schimbarea proiectului în timpul citirii:
// răspunsul vechi e ignorat; (4) reîmprospătare doar cât fila e vizibilă; oprire la demontare; (5) butonul TV doar cu garda rutei /tv/.
// jsdom nu e dependență a proiectului: se caută în node_modules sau în REDARI_JSDOM_DIR. Fără el, suita e SĂRITĂ VIZIBIL.
import React from 'react'
import { afterEach, describe, it, expect, vi } from 'vitest'
import { createRequire } from 'node:module'
import path from 'node:path'
vi.mock('../lib/supabase.js', () => ({ supabase: { from: () => { throw new Error('fără rețea în test') } } }))
import DashboardLucrare from './DashboardLucrare.jsx'
import { clientFals } from './tvClientFals.testutil.js'

let JSDOM = null
const surse = [import.meta.url, process.env.REDARI_JSDOM_DIR && path.join(process.env.REDARI_JSDOM_DIR, 'package.json')].filter(Boolean)
for (const s of surse) { try { JSDOM = createRequire(s)('jsdom').JSDOM; break } catch { /* următoarea sursă */ } }
if (!JSDOM) console.warn('[DashboardLucrare.test] SĂRIT: lipsește jsdom (rulează cu REDARI_JSDOM_DIR=<dir cu jsdom instalat>)')
const dom = JSDOM ? describe : describe.skip

let curata = []
afterEach(() => { [...curata].reverse().forEach(f => f()); curata = [] })
const pauza = (ms) => new Promise(r => setTimeout(r, ms))

const eqv = (st, k) => st.filtre.find(f => f[0] === 'eq' && f[1] === k)?.[2]
// date pe proiect: proiectul 25 / 26 se deosebesc prin numărul comenzii
function raspunsuri(extra = {}) {
  return {
    v_pontaj_personal_santier: { sudori: 3 }, meteo_cache: null,
    rapoarte_zilnice: st => st.filtre.some(f => f[0] === 'lte') ? { data: '2026-12-30', utilaje_snapshot: [] } : null,
    logistica_alimentari: [], executie_tronsoane: [{ id: 1, cod: 'T1', status: 'in_lucru', lungime_planificata_km: 1, nr_suduri_plan: 0, nr_suduri_exec: 0 }],
    'izo_suduri#count': 12, izo_documente_intrare: [], logistica_tipuri_documente: [],
    comenzi_furnizor: st => [{ id: 3, numar_comanda: `CF-P${eqv(st, 'proiect_id')}`, furnizor_id: null, status: 'emisa', data_emitere: '2026-12-20' }],
    comenzi: [], user_module_access: [],
    ...extra,
  }
}

async function monteaza(props, { vizibil = { v: 'visible' } } = {}) {
  const j = new JSDOM('<!doctype html><div id="r" style="width:360px"></div>', { pretendToBeVisual: true, url: 'https://erp.local/executie?proiect=25&tab=dashboard' })
  const vechi = { window: globalThis.window, document: globalThis.document }
  Object.defineProperty(j.window.document, 'visibilityState', { configurable: true, get: () => vizibil.v })
  Object.assign(globalThis, { window: j.window, document: j.window.document })
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  const { createRoot } = await import('react-dom/client')
  const act = React.act || (await import('react-dom/test-utils')).act
  const root = createRoot(j.window.document.getElementById('r'))
  const randeaza = async p => { await act(async () => { root.render(<DashboardLucrare {...p} />) }) }
  await randeaza(props)
  const asteapta = async (ms = 0) => { await act(async () => { await pauza(ms); for (let i = 0; i < 50; i++) await Promise.resolve() }) }
  let montat = true
  const demonteaza = () => { if (montat) { montat = false; act(() => root.unmount()) } }
  curata.push(() => { demonteaza(); Object.assign(globalThis, vechi) })
  const doc = j.window.document
  return {
    text: () => doc.body.textContent, q: s => doc.querySelector(s), qa: s => [...doc.querySelectorAll(s)], asteapta, randeaza, demonteaza,
    apasa: async s => { await act(async () => { doc.querySelector(s).click() }) },
    vizibilitate: async v => { vizibil.v = v; await act(async () => { doc.dispatchEvent(new j.window.Event('visibilitychange')) }) },
  }
}
const P25 = { id: 25, cod_intern: 'TST-25', nume: 'Lucrare test', data_termen: '2027-03-31', site_id: 40 }
const P26 = { id: 26, cod_intern: 'TST-26', nume: 'Altă lucrare test', data_termen: null, site_id: 41 }
const nrIncarcari = c => c.apeluri.filter(a => a.tabel === 'v_pontaj_personal_santier').length

dom('DashboardLucrare — fila din Execuție', () => {
  it('toate cardurile pe o pagină, „Actualizat la”, progres din sudurile numărate', async () => {
    const c = clientFals(raspunsuri())
    const m = await monteaza({ proiect: P25, client: c, isOwner: true, reimprospatareMs: 100000 })
    await m.asteapta(30)
    // ordinea din pasul 2: Contract (+ Situații pentru owner), Oameni (+ Autorizații), Utilaje, Alerte, Progres, Suduri, Aprovizionare, Vreme, Raport, Alimentări
    expect(m.qa('[data-card]').map(x => x.getAttribute('data-card'))).toEqual(['contract', 'situatii', 'oameni', 'autorizatii', 'utilaje', 'alerte', 'progres', 'suduri', 'aprovizionare', 'vremea', 'raport', 'alimentari'])
    expect(m.qa('[data-card="aprovizionare"] [data-sectiune]').map(x => x.getAttribute('data-sectiune'))).toEqual(['comenzi', 'cereri', 'magazie'])
    expect(m.q('[data-actualizat]').textContent).toMatch(/^Actualizat la \d\d:\d\d$/)
    expect(m.q('[data-card-eroare]')).toBe(null)
    expect(m.q('[data-tronson="1"]').textContent).toContain('12 suduri înregistrate')
    expect(m.q('[data-sectiune="cereri"]').textContent).toContain('Nicio cerere deschisă.')
    expect(m.q('[data-comanda="3"]').textContent).toContain('fără termen de livrare')
    // doar citiri: select-uri + RPC-ul de citire al tichetelor (aici lipsă = migrarea neinstalată → cardul tichetelor nu apare, fără eroare)
    expect(c.apeluri.every(a => a.metoda === 'select' || a.tabel === 'rpc:fn_executie_tichete_lista')).toBe(true)
    expect(c.apeluri.filter(a => a.metoda === 'rpc').map(a => a.tabel)).toEqual(['rpc:fn_executie_tichete_lista'])
    expect(m.q('[data-card="tichete"]')).toBe(null)
  })
  it('eroare pe UN card (comenzile): doar cardul acela arată eroarea, restul au datele; antetul spune ce lipsește', async () => {
    const c = clientFals(raspunsuri({ comenzi_furnizor: { error: { code: '42501' } } }))
    const m = await monteaza({ proiect: P25, client: c, isOwner: true, reimprospatareMs: 100000 })
    await m.asteapta(30)
    expect(m.qa('[data-card-eroare]').map(x => x.getAttribute('data-card-eroare'))).toEqual(['comenzi'])
    // în cardul comun „Aprovizionare” doar secțiunea comenzilor are eroarea; cererile și materialele își arată datele
    expect(m.q('[data-sectiune="cereri"]').textContent).toContain('Nicio cerere deschisă.')
    expect(m.q('[data-sectiune="magazie"]').textContent).toContain('Nicio recepție')
    expect(m.q('[data-card="oameni"]').textContent).toContain('3')
    expect(m.q('[data-actualizat]').textContent).toContain('nu s-au putut citi: comenzile')
  })
  it('schimbarea proiectului în timpul citirii: răspunsul proiectului vechi e ignorat', async () => {
    let lent = true
    const c = clientFals(raspunsuri(), { intarziere: st => pauza(st.tabel === 'v_pontaj_personal_santier' && eqv(st, 'site_id') === 40 && lent ? 120 : 0) })
    const m = await monteaza({ proiect: P25, client: c, isOwner: true, reimprospatareMs: 100000 })
    await m.asteapta(10)
    await m.randeaza({ proiect: P26, client: c, isOwner: true, reimprospatareMs: 100000 })
    await m.asteapta(400)                                          // ambele citiri se termină (a lui 25 abia acum)
    expect(m.q('[data-dashboard-lucrare]').getAttribute('data-dashboard-lucrare')).toBe('26')
    // dovada că citirea proiectului 25 chiar s-a terminat (a ajuns la comenzi) — și totuși ecranul arată 26
    expect(c.apeluri.some(a => a.tabel === 'comenzi_furnizor' && eqv(a, 'proiect_id') === 25)).toBe(true)
    expect(m.text()).toContain('CF-P26'); expect(m.text()).not.toContain('CF-P25')
    lent = false
  })
  it('reîmprospătare doar cât fila e vizibilă; la revenire, citește imediat dacă a trecut intervalul; demontarea oprește tot', async () => {
    const c = clientFals(raspunsuri())
    const m = await monteaza({ proiect: P25, client: c, isOwner: true, reimprospatareMs: 60 })
    await m.asteapta(20)
    expect(nrIncarcari(c)).toBe(1)
    await m.asteapta(80)
    expect(nrIncarcari(c)).toBeGreaterThanOrEqual(2)               // vizibilă: reîmprospătată
    await m.vizibilitate('hidden')
    const ascuns = nrIncarcari(c)
    await m.asteapta(200)
    expect(nrIncarcari(c)).toBe(ascuns)                            // ascunsă: nimic
    await m.vizibilitate('visible')
    await m.asteapta(10)
    expect(nrIncarcari(c)).toBe(ascuns + 1)                         // revenire după interval: imediat
    m.demonteaza()
    const dupa = nrIncarcari(c)
    await pauza(200)
    expect(nrIncarcari(c)).toBe(dupa)
  })
  it('butonul „Deschide pe televizor”: owner da; cont cu cheia exactă „executie” da; fără ea (sau eroare la citire) nu', async () => {
    const m1 = await monteaza({ proiect: P25, client: clientFals(raspunsuri()), isOwner: true, reimprospatareMs: 100000 })
    await m1.asteapta(20)
    expect(m1.q('[data-buton-tv]').getAttribute('href')).toBe('/tv/25')
    expect(m1.q('[data-buton-tv]').getAttribute('target')).toBe('_blank')
    const cu = clientFals(raspunsuri({ user_module_access: [{ module: 'executie' }] }))
    const m2 = await monteaza({ proiect: P25, client: cu, isOwner: false, reimprospatareMs: 100000 })
    await m2.asteapta(20)
    expect(m2.q('[data-buton-tv]')).not.toBe(null)
    const uma = cu.apeluri.find(a => a.tabel === 'user_module_access')
    expect(uma.filtre).toEqual([['eq', 'profile_id', 'u-test'], ['eq', 'module', 'executie']])
    for (const r of [[], [{ module: 'executie.echipe' }], { error: { code: '500' } }]) {
      const m3 = await monteaza({ proiect: P25, client: clientFals(raspunsuri({ user_module_access: r })), isOwner: false, reimprospatareMs: 100000 })
      await m3.asteapta(20)
      expect(m3.q('[data-buton-tv]')).toBe(null)
    }
  })
})

// ---- Pasul 3: ploaia pe 3 zile, materialele comenzilor (la deschidere), rândul „Date vechi” ----
// prognoza e construită pe ziua de azi a României (testul rulează în orice zi); cifrele sunt sintetice
const aziRo = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Bucharest', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date())
const ziPlus = n => new Date(Date.parse(`${aziRo()}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10)
const meteoRand = (zile, actualizat_la = new Date().toISOString()) => ({ site_id: 40, curent: { temp: 3, icon: 'cloudy.png', vreme: 'Cloudy', vant_kph: 10 }, alerte: [], actualizat_la,
  prognoza: [0, 1, 2, 3].map(n => ({ data: ziPlus(n), min: 0, max: 5, icon: 'cloudy.png', vreme: 'Cloudy', rafale_kph: 35, prob: 10, precip_mm: 0, ...(zile[n] || {}) })) })
const linieCf = (id, extra = {}) => ({ id, comanda_furnizor_id: 3, denumire: `Material test ${id}`, um: 'm', cantitate: 100, cantitate_primita: null, termen_livrare: null, display_order: id, ...extra })

dom('DashboardLucrare — pasul 3 (ploaie, materiale, date vechi)', () => {
  it('ploaie în 2 din următoarele 3 zile: avertizarea sus + în cardul Vremea, cu % / mm / rafale pe fiecare zi', async () => {
    const c = clientFals(raspunsuri({ meteo_cache: meteoRand({ 1: { prob: 80, precip_mm: 3 }, 2: { prob: 20, precip_mm: 6 } }) }))
    const m = await monteaza({ proiect: P25, client: c, isOwner: true, reimprospatareMs: 100000 })
    await m.asteapta(30)
    expect(m.q('[data-avertizare-ploaie]').textContent).toMatch(/^🌧 Ploaie \S+ și \S+: pregătiți lucrări în atelier \/ interior\.$/)
    expect(m.q('[data-ploaie-stare]').getAttribute('data-ploaie-stare')).toBe('ploaie')
    expect(m.qa('[data-zi-prognoza]').map(x => x.getAttribute('data-zi-prognoza'))).toEqual([ziPlus(1), ziPlus(2), ziPlus(3)])
    const z1 = m.q(`[data-zi-prognoza="${ziPlus(1)}"]`).textContent
    expect(z1).toContain('ploaie 80% · 3 mm'); expect(z1).toContain('rafale 35 km/h')
  })
  it('fără ploaie (complet, proaspăt): nimic sus, „fără ploaie” doar în card; prognoza veche / incompletă / lipsă: niciodată „fără ploaie”', async () => {
    const m = await monteaza({ proiect: P25, client: clientFals(raspunsuri({ meteo_cache: meteoRand({}) })), isOwner: true, reimprospatareMs: 100000 })
    await m.asteapta(30)
    expect(m.q('[data-avertizare-ploaie]')).toBe(null)
    expect(m.q('[data-ploaie-stare]').textContent).toBe('✓ Fără ploaie semnificativă în următoarele 3 zile.')
    const cazuri = [
      // r2: prognoza luată acum 2 zile (rândul rescris ACUM cu vremea curentă) — vechimea se judecă după data prognozei, nu după actualizat_la
      [{ ...meteoRand({}), prognoza: [-2, -1, 0, 1, 2, 3].map(n => ({ data: ziPlus(n), min: 0, max: 5, icon: 'cloudy.png', vreme: 'Cloudy', rafale_kph: 35, prob: 10, precip_mm: 0 })) },
        new RegExp(`^⚠ Prognoza e veche \\(din ${ziPlus(-2).slice(8, 10)}\\.${ziPlus(-2).slice(5, 7)}\\.${ziPlus(-2).slice(0, 4)}\\): nu se poate spune dacă plouă\\.$`)],
      [meteoRand({ 3: { precip_mm: null } }), /^⚠ Prognoza e incompletă pentru \S+: nu se poate spune dacă plouă\.$/],
      [{ ...meteoRand({}), prognoza: null }, /^⚠ Prognoza pe următoarele zile lipsește: nu se poate spune dacă plouă\.$/],
    ]
    for (const [rand, re] of cazuri) {
      const mx = await monteaza({ proiect: P25, client: clientFals(raspunsuri({ meteo_cache: rand })), isOwner: true, reimprospatareMs: 100000 })
      await mx.asteapta(30)
      expect(mx.q('[data-ploaie-stare]').getAttribute('data-ploaie-stare')).toBe('necunoscut')
      expect(mx.q('[data-ploaie-stare]').textContent).toMatch(re)
      expect(mx.q('[data-card="vremea"]').textContent).not.toMatch(/fără ploaie/i)
      expect(mx.q('[data-avertizare-ploaie]')).toBe(null)
    }
  })
  it('materialele: pliate și NEcitite la deschiderea filei; la deschidere: primit din comandat, „fără termen de livrare” evidențiat, fără prețuri', async () => {
    const c = clientFals(raspunsuri({ comenzi_furnizor_linii: [
      linieCf(1, { cantitate_primita: 40, termen_livrare: ziPlus(5) }),
      linieCf(2, { cantitate: 12.5, um: 'buc' }),
      linieCf(3, { cantitate_primita: 100, termen_livrare: ziPlus(-3) }),
      linieCf(4, { comanda_furnizor_id: 99 }),
    ] }))
    const m = await monteaza({ proiect: P25, client: c, isOwner: true, reimprospatareMs: 100000 })
    await m.asteapta(30)
    const linii = () => c.apeluri.filter(a => a.tabel === 'comenzi_furnizor_linii')
    expect(linii().length).toBe(0)
    expect(m.q('[data-deschide-materiale="3"]').getAttribute('aria-expanded')).toBe('false')
    expect(m.q('[data-material]')).toBe(null)
    await m.apasa('[data-deschide-materiale="3"]')
    await m.asteapta(20)
    expect(linii().length).toBeGreaterThan(0)
    expect(linii().every(a => a.metoda === 'select' && !/pret/.test(a.coloane) && a.filtre.some(f => f[0] === 'eq' && f[1] === 'comanda_furnizor_id' && f[2] === 3))).toBe(true)
    expect(m.qa('[data-material]').map(x => x.getAttribute('data-material'))).toEqual(['1', '2', '3'])
    expect(m.q('[data-primit="1"]').textContent).toBe('primit 40 din 100 m')
    expect(m.q('[data-primit="2"]').textContent).toBe('comandat 12,5 buc · nicio recepție înregistrată')
    expect(m.q('[data-primit="3"]').textContent).toBe('primit 100 din 100 m')
    expect(m.q('[data-fara-termen="2"]').textContent).toBe('fără termen de livrare')
    expect(m.q('[data-material="3"]').textContent).not.toContain('depășit')      // termen trecut, dar primit tot
    expect(m.q('[data-materiale="3"]').textContent).toContain('3 repere · 1 primit complet · 1 fără termen de livrare')
    await m.apasa('[data-deschide-materiale="3"]')                                 // închis la loc
    expect(m.q('[data-material]')).toBe(null)
    // doar citiri (+ RPC-ul de citire al tichetelor de șantier, 20270401a)
    expect(c.apeluri.every(a => a.metoda === 'select' || a.tabel === 'rpc:fn_executie_tichete_lista')).toBe(true)
  })
  it('materialele: eroarea rămâne la comanda ei (cu Reîncearcă), restul filei e neatins; un răspuns venit după închidere nu se aplică', async () => {
    let lent = true, eroare = true
    const c = clientFals(raspunsuri({ comenzi_furnizor_linii: () => (eroare ? { error: { code: '42501' } } : [linieCf(1)]) }),
      { intarziere: st => pauza(st.tabel === 'comenzi_furnizor_linii' && lent ? 120 : 0) })
    const m = await monteaza({ proiect: P25, client: c, isOwner: true, reimprospatareMs: 100000 })
    const pana = async (f, max = 3000) => { for (let t = 0; t < max && !f(); t += 20) await m.asteapta(20); return f() }
    expect(await pana(() => m.q('[data-deschide-materiale="3"]'))).not.toBe(null)
    await m.apasa('[data-deschide-materiale="3"]')
    expect(await pana(() => m.q('[data-materiale-eroare="3"]'))).not.toBe(null)
    expect(m.q('[data-materiale-eroare="3"]').textContent).toContain('cod 42501')
    expect(m.q('[data-card-eroare]')).toBe(null)
    eroare = false
    await m.apasa('[data-deschide-materiale="3"]')                                 // închide
    await m.apasa('[data-deschide-materiale="3"]')                                 // redeschide (lent)
    await m.apasa('[data-deschide-materiale="3"]')                                 // închide înainte de răspuns
    await m.asteapta(300)
    expect(m.q('[data-material]')).toBe(null)
    expect(m.q('[data-deschide-materiale="3"]').getAttribute('aria-expanded')).toBe('false')
    lent = false
  })
  it('date vechi: un singur rând sus cu data ultimului raport (raport + utilaje) și ora vremii; la zi = niciun rând', async () => {
    const c = clientFals(raspunsuri({
      rapoarte_zilnice: st => st.filtre.some(f => f[0] === 'lte') ? { data: ziPlus(-10), utilaje_snapshot: [{ cod: 'U1', stare: 'functional' }] } : null,
      meteo_cache: meteoRand({}, new Date(Date.now() - 9 * 3600000).toISOString()),
    }))
    const m = await monteaza({ proiect: P25, client: c, isOwner: true, reimprospatareMs: 100000 })
    await m.asteapta(30)
    const zi = ziPlus(-10)
    expect(m.qa('[data-date-vechi]').length).toBe(1)
    expect(m.q('[data-date-vechi]').textContent).toMatch(new RegExp(`^⚠ Date vechi: raportul de lucru și utilajele \\(ultimul raport din ${zi.slice(8, 10)}\\.${zi.slice(5, 7)}\\.${zi.slice(0, 4)}\\) · vremea \\(ultima actualizare .+\\)\\.$`))
    const m2 = await monteaza({ proiect: P25, client: clientFals(raspunsuri({ meteo_cache: meteoRand({}),
      rapoarte_zilnice: st => st.filtre.some(f => f[0] === 'lte') ? { data: ziPlus(-1), utilaje_snapshot: [{ cod: 'U1', stare: 'functional' }] } : null })), isOwner: true, reimprospatareMs: 100000 })
    await m2.asteapta(30)
    expect(m2.q('[data-date-vechi]')).toBe(null)
  })
  it('r2 (P2): citirile blocate + trecerea de miezul nopții — zilele, ploaia și „Date vechi” merg pe ceasul ecranului, nu pe ora ultimei citiri', async () => {
    // doar Date e falsificat (timerele rămân reale): joi 31.12.2026, 23:50 ora României; calendar scris de mână
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-31T23:50:00+02:00') })
    curata.push(() => vi.useRealTimers())
    let blocat = false
    const uscata = ['2026-12-31', '2027-01-01', '2027-01-02', '2027-01-03', '2027-01-04'].map(data => ({ data, min: 0, max: 5, icon: 'cloudy.png', vreme: 'Cloudy', rafale_kph: 20, prob: 10, precip_mm: 0 }))
    const c = clientFals(raspunsuri({
      meteo_cache: { site_id: 40, curent: { temp: 3, icon: 'cloudy.png', vreme: 'Cloudy', vant_kph: 10 }, alerte: [], actualizat_la: '2026-12-31T23:30:00+02:00', prognoza: uscata },
      rapoarte_zilnice: st => st.filtre.some(f => f[0] === 'lte') ? { data: '2026-12-28', utilaje_snapshot: [{ cod: 'U1', stare: 'functional' }] } : null,
    }), { intarziere: () => (blocat ? new Promise(() => {}) : pauza(0)) })
    const m = await monteaza({ proiect: P25, client: c, isOwner: true, reimprospatareMs: 100000, ceasMs: 40 })
    await m.asteapta(60)
    expect(m.q('[data-ploaie-stare]').getAttribute('data-ploaie-stare')).toBe('fara')
    expect(m.qa('[data-zi-prognoza]').map(x => x.getAttribute('data-zi-prognoza'))).toEqual(['2027-01-01', '2027-01-02', '2027-01-03'])
    expect(m.q('[data-date-vechi]')).toBe(null)
    // de acum citirile nu mai răspund (reîmprospătarea pornită rămâne agățată), iar ceasul trece de miezul nopții: vineri 01.01, 06:00
    blocat = true
    await m.apasa('[data-reimprospateaza]')
    vi.setSystemTime(new Date('2027-01-01T06:00:00+02:00'))
    await m.asteapta(120)
    expect(m.q('[data-ploaie-stare]').getAttribute('data-ploaie-stare')).toBe('necunoscut')
    expect(m.q('[data-ploaie-stare]').textContent).toBe('⚠ Prognoza e veche (din 31.12.2026): nu se poate spune dacă plouă.')
    expect(m.qa('[data-zi-prognoza]').map(x => x.getAttribute('data-zi-prognoza'))).toEqual(['2027-01-02', '2027-01-03', '2027-01-04'])
    expect(m.q('[data-card="vremea"]').textContent).not.toMatch(/fără ploaie/i)
    expect(m.q('[data-date-vechi]').textContent).toBe('⚠ Date vechi: raportul de lucru și utilajele (ultimul raport din 28.12.2026) · vremea (ultima actualizare 31.12.2026 23:30).')
    expect(m.q('[data-utilaje-vechi]').textContent).toContain('(4 zile în urmă)')
    // P1: prognoza are doar ziua ei; ora e a vremii curente
    expect(m.q('[data-vreme-surse]').textContent).toBe('Prognoza din 31.12.2026. Vremea actuală: actualizată 31.12.2026 23:30.')
  })
  it('la 390 px: nicio lățime fixă mai mare decât ecranul în stilurile noi (rândurile se rup, textul lung se împarte)', async () => {
    const c = clientFals(raspunsuri({ meteo_cache: meteoRand({ 1: { prob: 90, precip_mm: 9 } }), comenzi_furnizor_linii: [linieCf(1, { denumire: 'Material test cu o denumire foarte lungă '.repeat(6) })] }))
    const m = await monteaza({ proiect: P25, client: c, isOwner: true, reimprospatareMs: 100000 })
    await m.asteapta(30)
    await m.apasa('[data-deschide-materiale="3"]')
    await m.asteapta(20)
    // butoanele scurte („▸ Materiale comandate”, „Reîncearcă”) rămân pe un rând; textele (denumiri, zile, avertizări) se rup
    for (const el of m.qa('[data-avertizare-ploaie], [data-card="vremea"] *, [data-materiale="3"] *').filter(e => e.tagName !== 'BUTTON')) {
      const s = el.getAttribute('style') || ''
      for (const [, px] of s.matchAll(/(?:^|;)\s*(?:width|min-width):\s*(\d+)px/g)) expect(Number(px)).toBeLessThanOrEqual(390)
      expect(s).not.toMatch(/white-space:\s*nowrap/)
    }
  })
})

// ---- Pasul 2: Contract, Situații (doar owner), Autorizații, Suduri la cerere ----
const sudIzo = (id, nr, poanson) => ({ id, tronson_id: 1, nr, sufix: '', tip_sudura: 'linie', stare: 'aprobata', poanson })
function raspunsuriSuduri(extra = {}) {
  const suduri = [sudIzo(1, 1, 'AA/BB'), sudIzo(2, 2, 'bb;aa'), sudIzo(3, 3, null)]
  return raspunsuri({
    'rpc:fn_izo_citire': true, 'rpc:fn_sud_drept': true,
    izo_suduri: suduri, 'izo_suduri#count': st => (st.filtre.some(f => f[1] === 'tip_sudura') ? suduri.length : 12),
    sud_buletine: [{ id: 1, proiect_id: 25, tronson_id: 1, metoda: 'PA-UT', numar: 'B1', data_buletin: '2026-11-02', stare: 'confirmat' }],
    sud_buletin_randuri: [
      { id: 1, buletin_id: 1, stare_cod: 'ok', tronson_nr: 1, nr: 1, sufix: '', refacuta: false, remediere: 0, rezultat: 'respins', data_inspectie: '2026-11-01' },
      { id: 2, buletin_id: 1, stare_cod: 'ok', tronson_nr: 1, nr: 2, sufix: '', refacuta: false, remediere: 0, rezultat: 'acceptat', data_inspectie: '2026-11-01' },
    ],
    'sud_buletin_randuri#count': 2, sud_suduri_eliminate: [], ctc_sudura_executii: [], ctc_sudura_sudori: [], ctc_poansoane: [],
    ...extra,
  })
}

dom('DashboardLucrare — pasul 2 (doar în filă)', () => {
  it('ne-owner: cardul situațiilor nu există și cererea către situații nu pornește; owner: le vede, cu zilele de la factură', async () => {
    const sit = [{ id: 1, proiect_id: 25, nr_situatie: 'SL7', luna: 11, an: 2026, status: 'facturata', data_factura: null }]
    const n = clientFals(raspunsuri({ executie_situatii_plata: sit }))
    const mn = await monteaza({ proiect: P25, client: n, isOwner: false, reimprospatareMs: 100000 })
    await mn.asteapta(30)
    expect(mn.q('[data-card="situatii"]')).toBe(null)
    expect(n.apeluri.some(a => a.tabel === 'executie_situatii_plata')).toBe(false)
    const o = clientFals(raspunsuri({ executie_situatii_plata: sit }))
    const mo = await monteaza({ proiect: P25, client: o, isOwner: true, reimprospatareMs: 100000 })
    await mo.asteapta(30)
    expect(mo.q('[data-situatie="1"]').textContent).toContain('data facturii lipsește')
  })
  it('contract necompletat: mesajul + butonul spre fila Contract (nu „0 termene”)', async () => {
    const deschise = []
    const m = await monteaza({ proiect: P25, client: clientFals(raspunsuri()), isOwner: true, onDeschideFila: f => deschise.push(f), reimprospatareMs: 100000 })
    await m.asteapta(30)
    expect(m.q('[data-contract-gol]').textContent).toContain('Termenele din contract nu sunt completate în fila Contract.')
    expect(m.q('[data-card="contract"]').textContent).not.toMatch(/\b0 termene\b/)
    await m.apasa('[data-deschide-contract]')
    expect(deschise).toEqual(['contract'])
  })
  it('autorizații: oameni prezenți fără nicio autorizație vizibilă = „neverificat”, nu zero', async () => {
    const m = await monteaza({ proiect: P25, client: clientFals(raspunsuri({ pontaj_records: [{ id: 1, employee_id: 5, date: '2026-12-30', site_id: 40, check_in: '07:00', norma: null }], v_hr_autorizatii_status: [] })), isOwner: true, reimprospatareMs: 100000 })
    await m.asteapta(30)
    expect(m.q('[data-aut-neverificat]').textContent).toContain('neverificat')
  })
  it('sudurile se citesc DOAR la cerere (buton), apoi: nerezolvatele cu codul, echipa unică, acoperirea, nota despre echipă', async () => {
    const c = clientFals(raspunsuriSuduri())
    const m = await monteaza({ proiect: P25, client: c, isOwner: true, reimprospatareMs: 100000 })
    await m.asteapta(30)
    const randuriIzo = () => c.apeluri.filter(a => a.tabel === 'izo_suduri' && !a.optiuni?.head).length
    expect(randuriIzo()).toBe(0)                                     // la deschiderea filei: doar numărarea progresului, nu rândurile
    expect(c.apeluri.some(a => a.tabel === 'sud_buletin_randuri')).toBe(false)
    await m.apasa('[data-calculeaza-suduri]')
    await m.asteapta(30)
    expect(randuriIzo()).toBeGreaterThan(0)
    expect(m.q('[data-nerezolvate]').textContent).toBe('Nerezolvate: T1S1')
    expect(m.q('[data-acoperire]').textContent).toBe('Sudorul e trecut la 2 din 3 de suduri.')
    expect(m.q('[data-echipa="AA / BB"]').textContent).toContain('2 făcute · 2 controlate · 1 respinsă')
    expect(m.q('[data-echipa="AA / BB"]').textContent).toContain('prea puține pentru procent')
    expect(m.q('[data-echipa="fără sudor trecut"]')).not.toBe(null)
    expect(m.q('[data-card="suduri"]').textContent).toContain('respingerile sunt ale echipei, nu ale unui om anume')
    expect(c.apeluri.every(a => a.metoda === 'select' || a.metoda === 'rpc')).toBe(true)
  })
  it('r2: „25 făcute · 25 controlate” (fără „de”), neînregistratele pe tronson, rândul „neatribuibile”, procentul interval, progresul la citire', async () => {
    const suduri = Array.from({ length: 25 }, (_, i) => sudIzo(i + 1, i + 1, 'AA'))
    const r = (id, nr, rezultat, buletin_id = 1) => ({ id, buletin_id, stare_cod: 'ok', tronson_nr: 1, nr, sufix: '', refacuta: false, remediere: 0, rezultat, data_inspectie: '2026-11-01' })
    // 25 controlate ale echipei (sudura 1 cu acceptat + respins la aceeași inspecție) + 2 controlate neînregistrate (nr. 90, 91)
    const randuri = [...suduri.map((s, i) => r(i + 1, s.nr, i < 3 ? 'respins' : 'acceptat')), r(100, 1, 'acceptat', 2), r(101, 90, 'respins'), r(102, 91, 'acceptat')]
    const buletine = [1, 2].map(id => ({ id, proiect_id: 25, tronson_id: 1, metoda: 'PA-UT', numar: `B${id}`, data_buletin: '2026-11-02', stare: 'confirmat' }))
    let lent = true
    const c = clientFals(raspunsuriSuduri({ izo_suduri: suduri, 'izo_suduri#count': st => (st.filtre.some(f => f[1] === 'tip_sudura') ? 25 : 12),
      sud_buletine: buletine, sud_buletin_randuri: randuri, 'sud_buletin_randuri#count': randuri.length,
      executie_acte_aditionale: [{ id: 1, proiect_id: 25, numar_act: 'Act aditional nr.1', data_semnare: '2026-10-01', prelungire_luni: 2, activ: true }] }),
    { intarziere: st => pauza(st.tabel === 'sud_buletin_randuri' && !st.optiuni?.head && lent ? 120 : 0) })
    const m = await monteaza({ proiect: P25, client: c, isOwner: true, reimprospatareMs: 100000 })
    // așteptare pe condiție (nu pe un timp fix): suita poate rula lângă altele, pe o mașină încărcată
    const pana = async (f, max = 3000) => { for (let t = 0; t < max && !f(); t += 20) await m.asteapta(20); return f() }
    expect(await pana(() => m.q('[data-act="1"]'))).not.toBe(null)
    expect(m.q('[data-act="1"]').textContent).toContain('Act aditional nr.1')
    expect(m.q('[data-act="1"]').textContent).not.toContain('Act Act')
    await m.apasa('[data-calculeaza-suduri]')
    expect(await pana(() => /suduri 25 din 25 · rânduri de buletin/.test(m.q('[data-progres-suduri]')?.textContent || ''))).toBe(true)
    lent = false
    expect(await pana(() => m.q('[data-echipa="AA"]'))).not.toBe(null)
    const ab = m.q('[data-echipa="AA"]').textContent
    expect(ab).toContain('25 făcute · 25 controlate · 2 respinse')
    expect(ab).not.toMatch(/\bde (făcute|controlate|respinse)/)
    expect(ab).toContain('între 8% și 12%')
    expect(m.q('[data-echipa="AA"] [data-de-verificat]').textContent).toContain('1 de verificat')
    expect(m.q('[data-suduri-tronson="1"]').textContent).toContain('27 controlate (din care 2 neînregistrate în Izometrie)')
    expect(m.q('[data-echipa="neatribuibile"]').textContent).toContain('2 neînregistrate în Izometrie')
    expect(m.q('[data-prim-neclar]').textContent).toContain('T1S1')
  })
  it('sudurile: fără drept pe Izometrie = eroare „neverificat” în card, restul cardurilor rămân', async () => {
    const m = await monteaza({ proiect: P25, client: clientFals(raspunsuriSuduri({ 'rpc:fn_izo_citire': false })), isOwner: true, reimprospatareMs: 100000 })
    await m.asteapta(30)
    await m.apasa('[data-calculeaza-suduri]')
    await m.asteapta(30)
    expect(m.q('[data-card-eroare="suduri"]').textContent).toContain('neverificat')
    expect(m.q('[data-card="oameni"]').textContent).toContain('3')
  })
  it('schimbarea proiectului cât se citesc sudurile: rezultatul vechi nu se aplică', async () => {
    let lent = true
    const c = clientFals(raspunsuriSuduri(), { intarziere: st => pauza(st.tabel === 'izo_suduri' && lent && !st.optiuni?.head ? 150 : 0) })
    const m = await monteaza({ proiect: P25, client: c, isOwner: true, reimprospatareMs: 100000 })
    await m.asteapta(20)
    await m.apasa('[data-calculeaza-suduri]')
    await m.asteapta(10)
    await m.randeaza({ proiect: P26, client: c, isOwner: true, reimprospatareMs: 100000 })
    await m.asteapta(400)
    expect(m.q('[data-calculeaza-suduri]')).not.toBe(null)             // proiectul nou: tot „la cerere”, nimic din cel vechi
    expect(m.q('[data-nerezolvate]')).toBe(null)
    lent = false
  })
})
