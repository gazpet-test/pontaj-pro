// Ecranul Probe presiune din /m (ProbeTerenMobil REAL), montat cu react-dom in jsdom pe un client Supabase FALS. Date SINTETICE, fara retea.
// Regresia reparata: ecranul cerea logistica_active.nume / .cod, coloane care NU exista (PostgREST raspunde 42703) => la incarcare aparea
// "Etapa 2a necesita verificare..." si lista de utilaje ramanea goala. Clientul fals se poarta ca serverul: refuza orice coloana care nu e
// in tabelul real (lista din schema de productie) si taie raspunsul la 1000 de randuri pe cerere (max-rows).
// jsdom nu e dependenta a proiectului (ca la src/UscareMobil.test.jsx): se cauta in node_modules sau in REDARI_JSDOM_DIR; fara el,
// suita e SARITA VIZIBIL.
import React from 'react'
import { afterEach, describe, it, expect, vi } from 'vitest'
import { createRequire } from 'node:module'
import path from 'node:path'

const fals = vi.hoisted(() => {
  const h = { cur: null }
  h.client = { from: t => h.cur.from(t), rpc: (...a) => h.cur.rpc(...a), storage: { from: b => h.cur.storage.from(b) } }
  return h
})
vi.mock('./lib/supabase.js', () => ({ supabase: fals.client }))
import ProbeTerenMobil from './ProbeTerenMobil.jsx'
import { ERORI } from './probeTerenLogica.js'

let JSDOM = null
const surse = [import.meta.url, process.env.REDARI_JSDOM_DIR && path.join(process.env.REDARI_JSDOM_DIR, 'package.json')].filter(Boolean)
for (const s of surse) { try { JSDOM = createRequire(s)('jsdom').JSDOM; break } catch { /* urmatoarea sursa */ } }
const MOTIV_SARIT = 'SARIT: lipseste jsdom (nu e dependenta a proiectului; ruleaza cu REDARI_JSDOM_DIR=<dir cu jsdom instalat>)'
if (!JSDOM) console.warn(`[ProbeTerenMobil.utilaje.dom.test] ${MOTIV_SARIT}`)
const dom = JSDOM ? describe : describe.skip
const numeDom = t => (JSDOM ? t : `${t} - ${MOTIV_SARIT}`)

// Coloanele reale ale public.logistica_active (schema de productie). "nume" si "cod" NU sunt aici.
const COLOANE_REALE = new Set(('id cod_intern nr_inventar nr_inmatriculare cod_card_combustibil serie_sasiu categorie_id marca model an_fabricatie '
  + 'tip_carburant capacitate_motor putere_kw norma_consum unitate_norma stare firma_proprietara furnizor_id data_achizitie site_id observatii '
  + 'ore_functionare_actuale km_actuali vandut data_vanzare deep_sleep non_motor tip_proprietate pentru_proba_presiune').split(' '))
const MAX_ROWS = 1000

// amana(tabel, filtre) = true -> citirea asteapta eliberarea manuala (st.cereri[i].res()), cu datele din MOMENTUL cererii
function clientFals({ utilaje, amana = () => false }) {
  const T = {
    executie_proiecte: [{ id: 1, nume: 'Proiect test', cod_intern: 'T1', activ: true }],
    logistica_active: utilaje,
    executie_tronsoane: [{ id: 5, proiect_id: 1, cod: 'TR1', denumire: 'Tronson test', ordine: 1 }],
    probe_calcule: [{ id: 9, proiect_id: 1, tronson_id: 5, tip_fluid: 'aer', status: 'in_executie', beneficiar_tip: 'gazpet', tert_client: null,
      tert_ref_tip: null, tert_ref_id: null, tert_ref_text: null, faza_curenta: 'proba', ora_start: '2026-12-20T06:00:00Z' }],
    probe_exec_utilaje: [{ calc_id: 9, active_id: 1150, rol: 'compresor', ora_stop: null }],
    probe_log_executie: [],
    v_probe_raport: [{ calc_id: 9, status: 'in_executie', durata_reala_h: 1, faze: [], citiri_hidraulice: [] }],
  }
  const st = { citiri: [], cereri: [] }
  const from = tabel => {
    const f = { cols: '*', eq: [], gt: null, gtCol: null, lim: null, unul: false, in: [], is: [], ord: null }
    const calc = () => {
      if (tabel === 'logistica_active') {
        // coloanele din select, din filtrul gt si din order trebuie sa existe in tabel (altfel serverul raspunde 42703)
        const lipsa = [...f.cols.split(',').map(c => c.trim()), f.gtCol, f.ord?.[0]].find(c => c && !COLOANE_REALE.has(c))
        if (lipsa) return { data: null, error: { code: '42703', message: `column logistica_active.${lipsa} does not exist` } }
        // plasa testului: o paginare gresita (ex. ordine descrescatoare) nu se mai termina; peste 10 pagini = eroare vizibila, rapid
        if (st.citiri.filter(c => c.tabel === 'logistica_active').length > 10) return { data: null, error: { code: 'TEST', message: 'prea multe pagini' } }
      }
      let r = (T[tabel] || []).filter(x => f.eq.every(([c, v]) => String(x[c]) === String(v)) && f.in.every(([c, v]) => v.includes(x[c]))
        && f.is.every(([c, v]) => x[c] === v) && (f.gt == null || x[f.gtCol] > f.gt))
      // ordinea CERUTA (ca serverul): coloana + directia din .order(); fara .order() = ordinea de stocare
      if (f.ord) {
        const [c, asc] = f.ord, cmp = (a, b) => (a[c] == null) - (b[c] == null) || (a[c] < b[c] ? -1 : a[c] > b[c] ? 1 : 0)
        r = [...r].sort((a, b) => (asc ? cmp(a, b) : cmp(b, a)))
      }
      r = r.slice(0, Math.min(f.lim ?? MAX_ROWS, MAX_ROWS)).map(x => ({ ...x }))
      return { data: f.unul ? r[0] || null : r, error: null }
    }
    const q = {
      select: c => { f.cols = c; return q }, order: (c, o) => { f.ord = [c, o?.ascending !== false]; return q }, limit: n => { f.lim = n; return q }, gt: (c, v) => { f.gtCol = c; f.gt = v; return q },
      eq: (c, v) => { f.eq.push([c, v]); return q }, in: (c, v) => { f.in.push([c, v]); return q }, is: (c, v) => { f.is.push([c, v]); return q },
      single: () => { f.unul = true; return q },
      then: (res, rej) => {
        st.citiri.push({ tabel, cols: f.cols, gt: f.gt, gtCol: f.gtCol, lim: f.lim, ord: f.ord })
        if (amana(tabel, f)) { const snap = calc(); let r; const p = new Promise(x => { r = x }); st.cereri.push({ tabel, gt: f.gt, res: r }); return p.then(() => snap).then(res, rej) }
        return Promise.resolve(calc()).then(res, rej)
      },
    }
    return q
  }
  const client = {
    from,
    rpc: async fn => { if (fn === 'probe_teren_drept') return { data: true, error: null }; throw new Error('rpc neasteptat ' + fn) },
    storage: { from: () => ({}) },
  }
  return { client, st }
}

const stocareFalsa = () => {
  const m = new Map(), s = { key: i => [...m.keys()][i] ?? null, getItem: k => (m.has(k) ? m.get(k) : null), removeItem: k => { m.delete(k) }, setItem: (k, v) => { m.set(k, String(v)) } }
  Object.defineProperty(s, 'length', { get: () => m.size })
  return s
}

let curata = []
afterEach(() => { [...curata].reverse().forEach(f => f()); curata = [] })

async function monteaza(fc) {
  fals.cur = fc.client
  const j = new JSDOM('<!doctype html><div id="r"></div>', { pretendToBeVisual: true })
  const vechi = { window: globalThis.window, document: globalThis.document, sessionStorage: Object.getOwnPropertyDescriptor(globalThis, 'sessionStorage') }
  Object.assign(globalThis, { window: j.window, document: j.window.document })
  Object.defineProperty(globalThis, 'sessionStorage', { value: stocareFalsa(), configurable: true, writable: true })
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  const { createRoot } = await import('react-dom/client')
  const act = React.act || (await import('react-dom/test-utils')).act
  const root = createRoot(j.window.document.getElementById('r'))
  const d = j.window.document
  const asteapta = async () => { await act(async () => { for (let i = 0; i < 80; i++) await Promise.resolve() }) }
  await act(async () => { root.render(<ProbeTerenMobil profile={{ id: 'u1' }} onBack={() => {}} />) })
  await asteapta()
  let montat = true
  const demonteaza = () => { if (montat) { montat = false; act(() => root.unmount()) } }
  curata.push(() => {
    demonteaza()
    Object.assign(globalThis, { window: vechi.window, document: vechi.document })
    if (vechi.sessionStorage) Object.defineProperty(globalThis, 'sessionStorage', vechi.sessionStorage); else delete globalThis.sessionStorage
  })
  const buton = text => { const b = [...d.querySelectorAll('button')].find(x => x.textContent.includes(text)); if (!b) throw new Error('nu gasesc butonul ' + text); return b }
  const apasa = async el => { await act(async () => { el.dispatchEvent(new j.window.MouseEvent('click', { bubbles: true })) }); await asteapta() }
  const alege = async (sel, v) => { await act(async () => { sel.value = v; sel.dispatchEvent(new j.window.Event('change', { bubbles: true })) }); await asteapta() }
  const elibereaza = async c => { await act(async () => { c.res() }); await asteapta() }
  return { d, buton, apasa, alege, demonteaza, elibereaza, text: () => d.body.textContent, alerta: () => d.querySelector('[role="alert"]')?.textContent || '' }
}

// 1200 de utilaje sintetice (peste plafonul de 1000 / cerere); cel cautat are id-ul 1150.
const UTILAJE = Array.from({ length: 1200 }, (_, i) => ({ id: i + 1, cod_intern: `U-${i + 1}`, marca: 'Marca', model: `M${i + 1}`, nr_inmatriculare: null }))
UTILAJE[1149] = { id: 1150, cod_intern: 'C-1150', marca: 'Kaeser', model: 'M50', nr_inmatriculare: null }

dom(numeDom('Probe presiune /m: utilajele din coloanele reale ale logistica_active'), () => {
  it('incarcarea NU mai cade: fara mesaj de eroare, coloanele cerute exista in tabel, fara nume / cod', async () => {
    const fc = clientFals({ utilaje: UTILAJE })
    const u = await monteaza(fc)
    expect(u.alerta()).toBe('')
    expect(u.text()).not.toContain(ERORI.pt_schema)
    const cereri = fc.st.citiri.filter(c => c.tabel === 'logistica_active')
    expect(cereri.length).toBeGreaterThan(0)
    for (const c of cereri) {
      const cols = c.cols.split(',').map(x => x.trim())
      expect(cols.every(x => COLOANE_REALE.has(x))).toBe(true)
      expect(cols).not.toContain('nume')
      expect(cols).not.toContain('cod')
    }
  })

  it('toate utilajele, pe pagini (peste 1000), iar eticheta foloseste cod intern + marca / model', async () => {
    const fc = clientFals({ utilaje: UTILAJE })
    const u = await monteaza(fc)
    const pagini = fc.st.citiri.filter(c => c.tabel === 'logistica_active')
    expect(pagini.map(c => c.gt)).toEqual([null, 1000, 1200])     // a treia pagina e goala => stop
    expect(pagini.map(c => c.ord)).toEqual([['id', true], ['id', true], ['id', true]])   // keyset = id CRESCATOR pe fiecare pagina
    expect(pagini.map(c => c.gtCol)).toEqual([null, 'id', 'id'])                         // ... si filtrul de continuare tot pe id
    await u.alege(u.d.querySelector('select'), '1')                // lucrarea
    await u.apasa(u.buton('Continua'))                            // un singur tronson => direct la alegerea probei
    await u.apasa(u.buton('Continua #9'))                         // proba in executie
    expect(u.alerta()).toBe('')
    expect(u.text()).toContain('C-1150 Kaeser M50')                // utilajul activ din proba, din a doua pagina
    expect(u.text()).not.toContain('Utilaj #1150')
  })

  it('L24: iesirea din ecran cat prima pagina de utilaje e in zbor -> pagina urmatoare NU se mai cere', async () => {
    const fc = clientFals({ utilaje: UTILAJE, amana: (t, f) => t === 'logistica_active' && f.gt == null })
    const u = await monteaza(fc)
    expect(fc.st.cereri.length).toBe(1)
    u.demonteaza()
    await u.elibereaza(fc.st.cereri[0])
    expect(fc.st.citiri.filter(c => c.tabel === 'logistica_active').map(c => c.gt)).toEqual([null])
  })

  it('utilaj fara cod intern si fara marca / model: eticheta = numarul de inmatriculare', async () => {
    const fc = clientFals({ utilaje: [{ id: 1150, cod_intern: null, marca: null, model: null, nr_inmatriculare: 'PH-01-TST' }] })
    const u = await monteaza(fc)
    await u.alege(u.d.querySelector('select'), '1')
    await u.apasa(u.buton('Continua'))
    await u.apasa(u.buton('Continua #9'))
    expect(u.text()).toContain('PH-01-TST')
  })
})
