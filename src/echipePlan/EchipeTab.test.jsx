// Teste de ecran pentru fila „👥 Echipe” (jsdom + react-dom, client Supabase FALS cu date SINTETICE). Fără jsdom (REDARI_JSDOM_DIR) suita e SĂRITĂ VIZIBIL.
// Clientul fals ARUNCĂ la orice scriere (insert / update / upsert / delete / rpc / storage / functions) și le numără: fiecare test se încheie cu 0 scrieri.
import React from 'react'
import { afterEach, describe, it, expect } from 'vitest'
import { createRequire } from 'node:module'
import path from 'node:path'
import EchipeTab from './EchipeTab.jsx'
import { poatePleca } from './gardaParasire.js'

let JSDOM = null
for (const s of [import.meta.url, process.env.REDARI_JSDOM_DIR && path.join(process.env.REDARI_JSDOM_DIR, 'package.json')].filter(Boolean)) { try { JSDOM = createRequire(s)('jsdom').JSDOM; break } catch { /* următoarea sursă */ } }
if (!JSDOM) console.warn('[EchipeTab.test] SĂRIT: lipsește jsdom (rulează cu REDARI_JSDOM_DIR=<dir cu jsdom instalat>)')
const dom = JSDOM ? describe : describe.skip

const ACUM = () => new Date('2027-03-24T09:00:00Z')   // miercuri; săptămâna 22–28.03.2027 (cu trecerea la ora de vară)
const PROIECT = { id: 7, cod_intern: 'P-TEST', nume: 'Proiect sintetic' }
const per = (o = {}) => ({ data_start: '2027-03-01', data_end: '2027-04-30', proiect_id: 7, ...o })
function tabeleDeBaza() {
  return {
    executie_proiecte: [{ id: 7, cod_intern: 'P-TEST', nume: 'Proiect sintetic', site_id: 4 }, { id: 8, cod_intern: 'P-ALT', nume: 'Alt proiect', site_id: 5 }],
    executie_alocari_personal: [
      per({ id: 1, employee_id: 101, echipa: 'Echipa 1', meserie: 'sudor' }), per({ id: 2, employee_id: 102, echipa: 'Echipa 1', meserie: 'muncitor_izolator' }),
      per({ id: 3, employee_id: 103, echipa: 'Echipa 2', meserie: 'muncitor_izolator' }), per({ id: 4, employee_id: 104, echipa: null, meserie: 'sofer' }),
      per({ id: 5, employee_id: 105, echipa: 'Echipa 2', meserie: 'sudor' }), per({ id: 6, employee_id: 103, proiect_id: 8, echipa: 'Echipa 9' }),
      per({ id: 7, employee_id: 104, echipa: 'Echipa 2', data_start: '2027-03-15', data_end: '2027-03-21' }),
    ],
    employees: [101, 102, 103, 104, 105].map(id => ({ id, name: 'Om ' + id, functie: id === 101 || id === 105 ? 'Sudor' : 'Muncitor' })),
    logistica_alocari: [{ id: 50, active_id: 201, site_id: 4, status: 'aprobata', data_start: '2027-01-01', data_end: null, data_finalizare: null },
      { id: 51, active_id: 202, site_id: 4, status: 'aprobata', data_start: '2027-01-01', data_end: null, data_finalizare: null },
      { id: 52, active_id: 203, site_id: 4, status: 'aprobata', data_start: '2027-01-01', data_end: null, data_finalizare: null }],
    logistica_active: [{ id: 201, nr_inmatriculare: null, nr_inventar: 'U1', marca: 'Marca', model: 'A', categorie_id: 1, stare: 'Functional', vandut: false },
      { id: 202, nr_inmatriculare: null, nr_inventar: 'U2', marca: 'Marca', model: 'B', categorie_id: 1, stare: 'Nefunctional', vandut: false },
      { id: 203, nr_inmatriculare: 'TEST-01', marca: 'Marca', model: 'C', categorie_id: 2, stare: 'Functional', vandut: false }],
    logistica_categorii: [{ id: 1, tip: 'Excavator' }, { id: 2, tip: 'Autoturism' }],
    v_declaratie_tehnica_status: [{ activ_id: 201, clasa: 'utilaj', service_ok: true, itp_ok: false, itp_exp: null }, { activ_id: 202, clasa: 'utilaj', service_ok: true },
      { activ_id: 203, clasa: 'auto', service_ok: true, itp_ok: true, itp_exp: '2027-03-25' }],
    hr_cereri_concediu: [{ id: 1, employee_id: 102, data_start: '2027-03-24', data_sfarsit: '2027-03-26', status: 'aprobata' }],
    hr_autorizatii_tipuri: [{ id: 9, categorie: 'sudura' }],
    hr_autorizatii: [{ id: 1, employee_id: 101, tip_id: 9, data_expirare: '2028-01-01', fara_expirare: false, inlocuita_de_id: null, deleted_at: null }],
  }
}
// client fals: citiri cu filtrele folosite de echipePlanDate.js; ORICE scriere = excepție + înregistrată
function clientFals({ T = tabeleDeBaza(), erori = {}, poarta = null } = {}) {
  const scrieri = [], citiri = []
  const scrie = nume => (...a) => { scrieri.push([nume, ...a]); throw new Error('SCRIERE INTERZISĂ: ' + nume) }
  const from = t => {
    const f = []
    let lim = Infinity, unul = false
    const q = {
      select: () => q, order: () => q, limit: n => { lim = n; return q },
      eq: (c, v) => { f.push(r => r[c] === v); return q }, neq: (c, v) => { f.push(r => r[c] !== v); return q },
      in: (c, v) => { f.push(r => v.includes(r[c])); return q }, gt: (c, v) => { f.push(r => r[c] > v); return q },
      lte: (c, v) => { f.push(r => r[c] != null && r[c] <= v); return q }, gte: (c, v) => { f.push(r => r[c] != null && r[c] >= v); return q },
      is: (c, v) => { f.push(r => (r[c] ?? null) === v); return q },
      or: s => { const m = /^(\w+)\.is\.null,(\w+)\.gte\.(.+)$/.exec(s); f.push(r => r[m[1]] == null || r[m[2]] >= m[3]); return q },
      maybeSingle: () => { unul = true; return q },
      insert: scrie(t + '.insert'), update: scrie(t + '.update'), upsert: scrie(t + '.upsert'), delete: scrie(t + '.delete'),
      then: (a, b) => {
        citiri.push(t)
        const rezolva = () => {
          if (erori[t]) return { data: null, error: { message: erori[t] } }
          const r = (T[t] || []).filter(x => f.every(p => p(x))).sort((x, y) => (x.id ?? 0) - (y.id ?? 0)).slice(0, lim).map(x => ({ ...x }))
          return { data: unul ? r[0] || null : r, error: null }
        }
        const g = poarta && poarta(t, f)
        return (g ? g.then(rezolva) : Promise.resolve(rezolva())).then(a, b)
      },
    }
    return q
  }
  return { scrieri, citiri, from, rpc: scrie('rpc'), storage: { from: () => ({ upload: scrie('storage.upload'), remove: scrie('storage.remove') }) }, functions: { invoke: scrie('functions.invoke') } }
}

let curata = []
afterEach(() => { [...curata].reverse().forEach(f => f()); curata = [] })
async function monteaza(client, props = {}) {
  const j = new JSDOM('<!doctype html><div id="r"></div>', { pretendToBeVisual: true })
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
  const coloana = id => { const el = d.querySelector(`[data-coloana="${id}"]`); if (el && el.getAttribute('data-coloana') !== id) throw new Error('selector greșit pentru coloana ' + id); return el }
  // evenimente pointer (jsdom nu are PointerEvent: MouseEvent cu pointerId / pointerType puse pe instanță)
  const pointer = async (tip, tinta, { x = 300, y = 300, pointerType = 'mouse', id = 1 } = {}) => {
    const ev = new j.window.MouseEvent(tip, { bubbles: true, cancelable: true, clientX: x, clientY: y, button: 0 })
    Object.defineProperty(ev, 'pointerId', { value: id }); Object.defineProperty(ev, 'pointerType', { value: pointerType })
    await act(async () => { tinta.dispatchEvent(ev) }); await asteapta()
  }
  const subDeget = el => { d.elementFromPoint = () => el }
  const tasta = async k => { await act(async () => { d.body.dispatchEvent(new j.window.KeyboardEvent('keydown', { key: k, bubbles: true })) }); await asteapta() }
  const doarma = ms => act(async () => { await new Promise(r => setTimeout(r, ms)) })
  const fereastra = async tip => { await act(async () => { j.window.dispatchEvent(new j.window.Event(tip)) }); await asteapta() }
  return { j, d, q, apasa, alege, scrieText, card, coloanaLui, coloana, pointer, subDeget, tasta, doarma, fereastra, asteapta, confirmari, text: () => d.body.textContent }
}
// tras cu mouse-ul: apăsare pe cartonaș, mișcare peste 5 px, eliberare peste țintă
async function trageMouse(u, cheie, tinta) {
  await u.pointer('pointerdown', u.card(cheie), { x: 100, y: 300 })
  u.subDeget(tinta)
  await u.pointer('pointermove', u.d.body, { x: 130, y: 310 })
  await u.pointer('pointerup', u.d.body, { x: 130, y: 310 })
}

dom('EchipeTab — fila „👥 Echipe” (PR 1: doar citiri + simulare)', () => {
  it('non-owner: fila nu se încarcă (doar mesajul), nicio citire și nicio scriere', async () => {
    const c = clientFals(); const u = await monteaza(c, { isOwner: false })
    expect(u.q('echipe-ascunsa').textContent).toMatch(/doar administratorul/)
    expect(u.q('echipe-tab')).toBeNull(); expect(c.citiri).toEqual([]); expect(c.scrieri).toEqual([])
  })
  it('încărcare din datele proiectului: Nealocați + echipele din alocările existente; „Salvează” dezactivat; avertismentele se văd pe cartonaș și în rezumat', async () => {
    const c = clientFals(); const u = await monteaza(c)
    expect(u.q('saptamana').textContent).toBe('22.03 – 28.03.2027')
    expect([...u.d.querySelectorAll('[data-coloana]')].map(e => e.getAttribute('data-coloana'))).toEqual(['nealocati', 'd:Echipa 1', 'd:Echipa 2'])
    expect(u.coloanaLui('o:101')).toBe('d:Echipa 1'); expect(u.coloanaLui('o:104')).toBe('nealocati'); expect(u.coloanaLui('u:202')).toBe('nealocati'); expect(u.coloanaLui('m:203')).toBe('nealocati')
    const s = u.q('buton-salveaza'); expect(s.disabled).toBe(true); expect(u.text()).toContain('Salvarea vine în pasul următor')
    expect(u.q('zi-2').getAttribute('aria-pressed')).toBe('true')   // azi = miercuri
    // avertismente: concediu aprobat (o:102, miercuri), sudor fără autorizație (o:105), alt proiect (o:103), utilaj nefuncțional (u:202)
    expect(u.card('o:102').textContent).toMatch(/concediu aprobat/); expect(u.card('o:105').textContent).toMatch(/fără autorizație/)
    expect(u.card('o:103').textContent).toMatch(/P-ALT/); expect(u.card('u:202').textContent).toMatch(/Nefuncțional/)
    expect(u.card('o:101').textContent).not.toMatch(/⛔|\?/)
    expect(u.q('rezumat-grav').textContent).toBe('⛔ 3 grave')   // doar cei din echipe: 102, 103, 105
    expect(u.q('rezumat').textContent).toMatch(/✓ concedii/); expect(u.q('rezumat').textContent).toMatch(/✓ autorizații sudori/)
    expect(c.scrieri).toEqual([])
  })
  it('date necitite = „neverificat” vizibil (niciodată „în regulă”); eroarea citirilor de bază = mesaj, nu listă goală', async () => {
    const c = clientFals({ erori: { hr_cereri_concediu: 'permission denied', v_declaratie_tehnica_status: 'timeout' } }); const u = await monteaza(c)
    expect(u.q('rezumat').textContent).toMatch(/\? concedii: neverificat \(permission denied\)/)
    expect(u.q('rezumat').textContent).toMatch(/\? stare \/ ITP utilaje: neverificat \(timeout\)/)
    expect(u.card('o:102').textContent).toMatch(/Concediile nu s-au putut verifica/)
    expect(u.card('m:203').textContent).toMatch(/ITP \/ revizia nu s-au putut verifica/)
    const c2 = clientFals({ erori: { executie_alocari_personal: 'conexiune căzută' } }); const v = await monteaza(c2)
    expect(v.q('echipe-eroare').textContent).toMatch(/conexiune căzută/); expect(v.d.querySelector('[data-coloana]')).toBeNull()
  })
  it('tras cu MOUSE-ul: cartonașul ajunge în echipa țintă; Escape / eliberare în afara țintei = nimic mutat', async () => {
    const c = clientFals(); const u = await monteaza(c)
    await trageMouse(u, 'o:104', u.coloana('d:Echipa 1'))
    expect(u.coloanaLui('o:104')).toBe('d:Echipa 1'); expect(u.q('echipe-mesaj').textContent).toMatch(/Om 104 → Echipa 1/)
    expect(u.d.querySelector('[data-fantoma]')).toBeNull()
    // Escape în timpul trasului
    await u.pointer('pointerdown', u.card('o:104'), { x: 100, y: 300 }); u.subDeget(u.coloana('d:Echipa 2'))
    await u.pointer('pointermove', u.d.body, { x: 140, y: 300 })
    expect(u.d.querySelector('[data-fantoma]')).not.toBeNull(); expect(u.coloana('d:Echipa 2').getAttribute('data-peste')).toBe('1')
    await u.tasta('Escape'); await u.pointer('pointerup', u.d.body, { x: 140, y: 300 })
    expect(u.coloanaLui('o:104')).toBe('d:Echipa 1'); expect(u.d.querySelector('[data-fantoma]')).toBeNull(); expect(u.coloana('d:Echipa 2').hasAttribute('data-peste')).toBe(false)
    // eliberat în afara oricărei ținte
    await trageMouse(u, 'o:104', null)
    expect(u.coloanaLui('o:104')).toBe('d:Echipa 1')
    // pointercancel (ex. sistemul preia gestul) și ieșirea din fereastră
    await u.pointer('pointerdown', u.card('o:104'), { x: 100, y: 300 }); u.subDeget(u.coloana('nealocati'))
    await u.pointer('pointermove', u.d.body, { x: 140, y: 300 }); await u.pointer('pointercancel', u.d.body); await u.pointer('pointerup', u.d.body)
    expect(u.coloanaLui('o:104')).toBe('d:Echipa 1')
    await u.pointer('pointerdown', u.card('o:104'), { x: 100, y: 300 }); await u.pointer('pointermove', u.d.body, { x: 140, y: 300 })
    await u.fereastra('blur'); await u.pointer('pointerup', u.d.body)
    expect(u.coloanaLui('o:104')).toBe('d:Echipa 1')
    // clic simplu (fără mișcare) nu mută nimic
    await u.pointer('pointerdown', u.card('o:104')); await u.pointer('pointerup', u.d.body)
    expect(u.coloanaLui('o:104')).toBe('d:Echipa 1')
    expect(c.scrieri).toEqual([])
  })
  it('tras cu DEGETUL: pornește doar la apăsare lungă; mișcarea înainte de ea = derulare (nimic mutat)', async () => {
    const c = clientFals(); const u = await monteaza(c)
    // degetul se mișcă imediat: e derulare, nu tragere
    await u.pointer('pointerdown', u.card('o:104'), { pointerType: 'touch', x: 100, y: 300 }); u.subDeget(u.coloana('d:Echipa 2'))
    await u.pointer('pointermove', u.d.body, { pointerType: 'touch', x: 100, y: 340 }); await u.doarma(70)
    await u.pointer('pointerup', u.d.body, { pointerType: 'touch', x: 100, y: 340 })
    expect(u.coloanaLui('o:104')).toBe('nealocati'); expect(u.d.querySelector('[data-fantoma]')).toBeNull()
    // apăsare lungă, apoi tras pe bara de echipe (ținta de pe telefon)
    await u.pointer('pointerdown', u.card('o:104'), { pointerType: 'touch', x: 100, y: 300 }); await u.doarma(70)
    expect(u.d.querySelector('[data-fantoma]')).not.toBeNull()
    u.subDeget(u.d.querySelector('[data-bara="d:Echipa 2"]'))
    await u.pointer('pointermove', u.d.body, { pointerType: 'touch', x: 160, y: 200 }); await u.pointer('pointerup', u.d.body, { pointerType: 'touch', x: 160, y: 200 })
    expect(u.coloanaLui('o:104')).toBe('d:Echipa 2')
    expect(c.scrieri).toEqual([])
  })
  it('selecție multiplă: bifele + tras = tot grupul; „Mută în…” fără tras; modul „doar ziua”; anulare / refacere', async () => {
    const c = clientFals(); const u = await monteaza(c)
    await u.apasa(u.d.querySelector('[data-bifa="o:104"]')); await u.apasa(u.d.querySelector('[data-bifa="u:201"]'))
    expect(u.q('bara-selectie').textContent).toMatch(/2 selectate/)
    await trageMouse(u, 'u:201', u.coloana('d:Echipa 2'))
    expect(u.coloanaLui('o:104')).toBe('d:Echipa 2'); expect(u.coloanaLui('u:201')).toBe('d:Echipa 2'); expect(u.q('bara-selectie')).toBeNull()
    // fără tras: bifă → „Mută în…” → Mută, doar ziua de miercuri
    await u.apasa(u.q('mod-zi'))
    await u.apasa(u.d.querySelector('[data-bifa="o:101"]'))
    await u.alege(u.q('muta-in'), 'nealocati'); await u.apasa(u.q('muta-in-ok'))
    expect(u.coloanaLui('o:101')).toBe('nealocati')
    await u.apasa(u.q('zi-3')); expect(u.coloanaLui('o:101')).toBe('d:Echipa 1')   // joi: neschimbat
    await u.apasa(u.q('zi-2'))
    await u.apasa(u.q('anuleaza')); expect(u.coloanaLui('o:101')).toBe('d:Echipa 1')
    await u.apasa(u.q('anuleaza')); expect(u.coloanaLui('o:104')).toBe('nealocati'); expect(u.coloanaLui('u:201')).toBe('nealocati')
    expect(u.q('nesalvat')).toBeNull()                                              // înapoi exact la planul citit
    await u.apasa(u.q('reface')); expect(u.coloanaLui('u:201')).toBe('d:Echipa 2')
    expect(c.scrieri).toEqual([])
  })
  it('avertismentele GRAVE se confirmă: „Renunță” = nimic schimbat, „Mută oricum” = mutat', async () => {
    const c = clientFals(); const u = await monteaza(c)
    await trageMouse(u, 'o:102', u.coloana('d:Echipa 2'))
    expect(u.q('confirmare').textContent).toMatch(/concediu aprobat/); expect(u.coloanaLui('o:102')).toBe('d:Echipa 1')
    await u.apasa(u.q('confirmare-nu')); expect(u.q('confirmare')).toBeNull(); expect(u.coloanaLui('o:102')).toBe('d:Echipa 1')
    await trageMouse(u, 'o:102', u.coloana('d:Echipa 2')); await u.apasa(u.q('confirmare-da'))
    expect(u.coloanaLui('o:102')).toBe('d:Echipa 2')
    // în Nealocați nu se confirmă nimic
    await trageMouse(u, 'u:202', u.coloana('nealocati')); expect(u.q('confirmare')).toBeNull()
    expect(c.scrieri).toEqual([])
  })
  it('echipă nouă, redenumire + sarcină, dizolvare (membrii la Nealocați), copierea săptămânii trecute', async () => {
    const c = clientFals(); const u = await monteaza(c)
    await u.apasa(u.q('echipa-noua')); await u.scrieText(u.q('echipa-noua-nume'), 'Echipa Lansare'); await u.apasa(u.q('echipa-noua-ok'))
    const nou = [...u.d.querySelectorAll('[data-coloana]')].map(e => e.getAttribute('data-coloana')).find(x => /^n\d+$/.test(x))
    expect(u.coloana(nou).textContent).toMatch(/Echipa Lansare/)
    await u.apasa(u.q('echipa-noua')); await u.scrieText(u.q('echipa-noua-nume'), 'echipa 1'); await u.apasa(u.q('echipa-noua-ok'))
    expect(u.q('echipe-mesaj').textContent).toMatch(/există deja/)
    await u.apasa(u.q('edit-d:Echipa 1')); await u.scrieText(u.q('antet-nume'), 'Echipa Sudură'); await u.scrieText(u.q('antet-sarcina'), 'T3'); await u.apasa(u.q('antet-salveaza'))
    expect(u.coloana('d:Echipa 1').textContent).toMatch(/Echipa Sudură/); expect(u.coloana('d:Echipa 1').textContent).toMatch(/Tronson: T3/)
    await u.apasa(u.q('dizolva-d:Echipa 2'))
    expect(u.coloana('d:Echipa 2')).toBeNull(); expect(u.coloanaLui('o:103')).toBe('nealocati'); expect(u.coloanaLui('o:105')).toBe('nealocati')
    await u.apasa(u.q('copiaza'))
    expect(u.q('echipe-mesaj').textContent).toMatch(/copiat/)
    const e2 = [...u.d.querySelectorAll('[data-coloana]')].find(e => /Echipa 2/.test(e.textContent)).getAttribute('data-coloana')
    expect(u.coloanaLui('o:104')).toBe(e2)   // săptămâna trecută: 104 era în Echipa 2
    expect(c.scrieri).toEqual([])
  })
  it('modificări nesalvate: întrebare la schimbarea săptămânii și la plecare (garda din Execuție); „nu” = rămâi', async () => {
    const c = clientFals(); const u = await monteaza(c)
    expect(poatePleca()).toBe(true); expect(u.confirmari).toEqual([])
    await trageMouse(u, 'o:104', u.coloana('d:Echipa 1'))
    expect(u.q('nesalvat').textContent).toMatch(/7 modificări nesalvate/)
    u.j.window.__raspuns = false
    await u.apasa(u.q('sapt-inainte'))
    expect(u.q('saptamana').textContent).toBe('22.03 – 28.03.2027'); expect(u.confirmari.length).toBe(1)
    expect(poatePleca()).toBe(false); expect(u.confirmari.length).toBe(2)
    u.j.window.__raspuns = true
    expect(poatePleca()).toBe(true)
    await u.apasa(u.q('sapt-inainte'))
    expect(u.q('saptamana').textContent).toBe('29.03 – 04.04.2027')
    expect(c.scrieri).toEqual([])
  })
  it('schimbarea săptămânii în timpul citirii: răspunsul întârziat al săptămânii vechi NU se aplică', async () => {
    let elibereaza
    const blocata = new Promise(r => { elibereaza = r })
    const T = tabeleDeBaza()
    T.executie_alocari_personal.push(per({ id: 20, employee_id: 106, echipa: 'Echipa Viitor', data_start: '2027-03-29', data_end: '2027-04-04' }))
    T.employees.push({ id: 106, name: 'Om 106', functie: 'Muncitor' })
    let prima = true
    const c = clientFals({ T, poarta: t => (t === 'executie_alocari_personal' && prima ? (prima = false, blocata) : null) })
    const u = await monteaza(c)
    expect(u.q('echipe-incarcare')).not.toBeNull()
    await u.apasa(u.q('sapt-inainte'))
    expect(u.coloanaLui('o:106')).toBe('d:Echipa Viitor')
    elibereaza(); await u.asteapta(); await u.asteapta()
    expect(u.q('saptamana').textContent).toBe('29.03 – 04.04.2027'); expect(u.coloanaLui('o:106')).toBe('d:Echipa Viitor')   // o:106 există doar în săptămâna nouă
    expect(c.scrieri).toEqual([])
  })
  it('MOD SIMULARE: banda vizibilă; date sintetice 250 de resurse / 12 echipe; generatorul raportează 0 pierduți, 0 dublați; ZERO scrieri', async () => {
    const c = clientFals(); const u = await monteaza(c)
    await u.apasa(u.q('buton-simulare'))
    expect(u.q('banda-simulare').textContent).toBe('🧪 Simulare — nu se salvează nimic')
    expect(u.card('o:101')).not.toBeNull()   // pornește din datele citite ale proiectului
    await trageMouse(u, 'o:104', u.coloana('d:Echipa 2'))
    expect(u.coloanaLui('o:104')).toBe('d:Echipa 2')
    await u.apasa(u.q('sursa-sintetic'))
    expect(u.confirmari.length).toBe(1)        // modificări în simulare: se întreabă înainte de a le pierde
    expect(u.d.querySelectorAll('[data-cartonas]').length).toBe(250)
    expect(u.d.querySelectorAll('[data-coloana]').length).toBe(13)
    await u.scrieText(u.q('gen-n'), '800'); await u.apasa(u.q('gen-ruleaza'))
    const r = u.q('raport-generator').textContent
    expect(r).toMatch(/800 încercări/); expect(r).toMatch(/pierduți 0 · dublați 0/); expect(r).toMatch(/anulare până la început: da/)
    // filtre și căutare
    await u.apasa(u.q('filtru-om')); expect(u.d.querySelectorAll('[data-cartonas^="o:"]').length).toBe(0)
    await u.scrieText(u.q('cautare'), 'utilaj 007'); expect([...u.d.querySelectorAll('[data-cartonas]')].map(e => e.getAttribute('data-cartonas'))).toEqual(['u:7'])
    await u.apasa(u.q('buton-simulare')); expect(u.q('banda-simulare')).toBeNull()
    expect(c.scrieri).toEqual([])
  })
})
