// Pagina QR reală (react-dom în jsdom), „Rezervor șantier” (07.12.2026): butonul vine din rezervor_qr al șantierului (nu din id-uri scrise în cod),
// cheia cererii se trimite doar la rezervor și se REFOLOSEȘTE la retrimitere după un răspuns necunoscut (5xx / rețea), o schimbare de litri = cheie
// nouă, refuzul (4xx) rămâne în formular cu mesajul serverului, Rompetrol nu primește cheie. fetch FALS (funcțiile edge), valorile așteptate scrise de
// mână (L25). jsdom nu e dependență a proiectului (ca la ActivitatiProiectPanel.test.jsx): fără el suita e SĂRITĂ VIZIBIL.
import React from 'react'
import { afterEach, describe, it, expect, vi } from 'vitest'
import { createRequire } from 'node:module'
import path from 'node:path'
// react-router-dom și pagina se încarcă DUPĂ ce jsdom e global (react-dom își detectează la încărcare evenimentele DOM)

let JSDOM = null
const surse = [import.meta.url, process.env.REDARI_JSDOM_DIR && path.join(process.env.REDARI_JSDOM_DIR, 'package.json')].filter(Boolean)
for (const s of surse) { try { JSDOM = createRequire(s)('jsdom').JSDOM; break } catch { /* următoarea sursă */ } }
const MOTIV_SARIT = 'SĂRIT: lipsește jsdom (nu e dependență a proiectului; rulează cu REDARI_JSDOM_DIR=<dir cu jsdom instalat>)'
if (!JSDOM) console.warn(`[QrUtilajPage.test] ${MOTIV_SARIT}`)
const dom = JSDOM ? describe : describe.skip

const RE_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const INFO = {
  success: true,
  utilaj: { id: 101, cod_intern: 'UT_T_101', marca: 'MARCA_T', model: 'EXCAVATOR_T', site_id: 4, ore_functionare: 1000, km_actuali: null, metric_tip: 'ore' },
  santiere: [
    { id: 4, name: 'SANT_T_LOT1', denumire_qr: 'LOT T1', rezervor_qr: { stare: 'unul', id: 1, nume: 'REZ_T_1' } },
    { id: 9, name: 'SANT_T_DOUA', denumire_qr: 'DOUA T', rezervor_qr: { stare: 'mai_multe', numar: 2 } },
    { id: 7, name: 'SANT_T_NECUN', denumire_qr: 'NECUN T', rezervor_qr: { stare: 'necunoscut' } },
    { id: 6, name: 'SANT_T_LOT2', denumire_qr: 'LOT T2' },   // server vechi (fără rezervor_qr): fără buton
  ],
  documente: [], service: null, ultime_alimentari: [],
}

let curata = []
let trimiteri = []
let cautariBon = []        // cererile spre qr-bon-comun-lookup (F05)
let lookupBon = null       // corp → { status, corp } (lipsă = răspunsul implicit)
afterEach(() => { [...curata].reverse().forEach(f => f()); curata = []; trimiteri = []; cautariBon = []; lookupBon = null; vi.restoreAllMocks() })

// raspunsuri = lista răspunsurilor la qr-alimentare-submit, în ordine: { status, corp } | 'retea'
// info = răspunsul lui qr-utilaj-info (sau funcție de numărul apelului: 1 = încărcarea, 2 = reîncărcarea după un refuz de tronson)
// storage = localStorage-ul telefonului, PĂSTRAT între montări (reîncărcarea paginii); lipsă = cel al ferestrei jsdom (nou la fiecare montare)
async function monteaza(raspunsuri = [], { info = INFO, storage = null } = {}) {
  let nrInfo = 0
  const j = new JSDOM('<!doctype html><div id="r"></div>', { pretendToBeVisual: true, url: 'https://erp.test/q/101' })
  if (storage) Object.defineProperty(j.window, 'localStorage', { value: storage, configurable: true })
  const vechi = { window: globalThis.window, document: globalThis.document, fetch: globalThis.fetch }
  Object.assign(globalThis, { window: j.window, document: j.window.document })
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  j.window.confirm = () => true
  let i = 0
  // utilajul 102: răspunsul lui qr-utilaj-info se eliberează din test (încărcarea „în zbor” la schimbarea QR-ului)
  let elibereaza102 = null
  const amanat = { elibereaza: null, lista: [] }   // lista: răspunsurile ținute în zbor, în ordinea trimiterii
  const info102 = { ...INFO, utilaj: { ...INFO.utilaj, id: 102, cod_intern: 'UT_T_102' } }
  globalThis.fetch = vi.fn(async (url, opt) => {
    if (String(url).includes('/qr-utilaj-info?id=102')) return new Promise(res => { elibereaza102 = () => res({ status: 200, json: async () => info102 }) })
    if (String(url).includes('/qr-utilaj-info')) { const x = typeof info === 'function' ? info(++nrInfo) : (++nrInfo, info); return { status: 200, json: async () => x } }
    if (String(url).includes('/qr-alimentare-submit')) {
      trimiteri.push(JSON.parse(opt.body))
      const r = raspunsuri[i++] ?? { status: 200, corp: { success: true, alimentare_id: 555, message: 'OK_T', sofer_nume: 'S', utilaj: 'U', cantitate_litri: 1 } }
      if (r === 'retea') throw new TypeError('Failed to fetch')
      // răspuns ținut „în zbor” până îl eliberează testul (500 = necunoscut)
      if (r === 'amana') return new Promise(res => { amanat.elibereaza = () => res({ status: 500, json: async () => ({ error: 'x', necunoscut: true }) }) })
      if (r === 'tine') return new Promise(res => { amanat.lista.push(rr => res({ status: rr.status, json: async () => rr.corp })) })
      return { status: r.status, json: async () => r.corp }
    }
    // F05 (09.12.2026): căutarea bonurilor = POST cu utilajul + PIN-ul în corp (nu în URL); cautariBon le notează, lookupBon poate înlocui răspunsul
    if (String(url).includes('/qr-bon-comun-lookup')) {
      const corp = JSON.parse(opt.body)
      cautariBon.push({ url: String(url), metoda: opt.method, corp })
      if (lookupBon) { const rr = await lookupBon(corp); return { status: rr.status, json: async () => rr.corp } }   // poate fi ținut „în zbor”
      if (corp.cod) return { status: 200, json: async () => ({ bon: { id: 77, cod_bon: '4321', qr_sursa: 'benzinarie', total_litri: 500, litri_ramasi: 400, nr_utilaje: 1 } }) }
      return { status: 200, json: async () => ({ bonuri: [] }) }
    }
    throw new Error('fetch neașteptat ' + url)
  })
  const { MemoryRouter, Routes, Route, useNavigate } = await import('react-router-dom')
  const { default: QrUtilajPage } = await import('./QrUtilajPage.jsx')
  const { createRoot } = await import('react-dom/client')
  const act = React.act || (await import('react-dom/test-utils')).act
  const root = createRoot(j.window.document.getElementById('r'))
  // alt QR scanat fără demontarea paginii (aceeași rută /q/:id, alt id)
  const nav = { du: null }
  function Navigator() { nav.du = useNavigate(); return null }
  await act(async () => {
    root.render(<MemoryRouter initialEntries={['/q/101']}><Routes><Route path="/q/:id" element={<><Navigator /><QrUtilajPage /></>} /></Routes></MemoryRouter>)
  })
  const asteapta = async () => { await act(async () => { for (let k = 0; k < 40; k++) await Promise.resolve() }) }
  await asteapta()
  curata.push(() => { act(() => root.unmount()); Object.assign(globalThis, vechi) })
  const d = j.window.document
  const buton = re => [...d.querySelectorAll('button')].find(b => re.test(b.textContent))
  const apasa = async re => { const b = buton(re); if (!b) throw new Error('lipsește butonul ' + re); await act(async () => { b.click() }); await asteapta() }
  const scrie = async (sel, v) => {
    const el = d.querySelector(sel); if (!el) throw new Error('lipsește câmpul ' + sel)
    const setter = Object.getOwnPropertyDescriptor(j.window.HTMLInputElement.prototype, 'value').set
    await act(async () => { setter.call(el, v); el.dispatchEvent(new j.window.Event('input', { bubbles: true })) })
    await asteapta()
  }
  const text = () => d.body.textContent
  const mergiLa = async cale => { await act(async () => { nav.du(cale) }); await asteapta() }
  const incarca102 = async () => { await act(async () => { elibereaza102?.() }); await asteapta() }
  const elibereazaTrimiterea = async () => { await act(async () => { amanat.elibereaza?.() }); await asteapta() }
  const elibereaza = async (i, rr) => { await act(async () => { amanat.lista[i](rr) }); await asteapta() }
  const alege = async (sel, v) => {
    const el = d.querySelector(sel); if (!el) throw new Error('lipsește câmpul ' + sel)
    const setter = Object.getOwnPropertyDescriptor(j.window.HTMLSelectElement.prototype, 'value').set
    await act(async () => { setter.call(el, v); el.dispatchEvent(new j.window.Event('change', { bubbles: true })) })
    await asteapta()
  }
  const setConfirm = f => { j.window.confirm = f }
  const elibereazaCu = async f => { await act(async () => { f() }); await asteapta() }
  return { d, buton, apasa, scrie, alege, text, mergiLa, incarca102, elibereazaTrimiterea, elibereaza, elibereazaCu, nrInfo: () => nrInfo, setConfirm }
}
// PIN → șantier (preselectat sau ales) → ecranul „De unde alimentezi?”
async function pana_la_sursa(p, santier, pin = '1234') {
  await p.apasa(/Alimentare nouă/)
  await p.scrie('input[type="tel"]', pin)
  await p.apasa(/^Continuă →$/)
  if (santier) await p.apasa(new RegExp(santier))
  await p.apasa(/— Continuă →$/)
}
async function formular_rezervor(p, { ore = '1100', litri = '100', pin = '1234' } = {}) {
  await pana_la_sursa(p, undefined, pin)
  await p.apasa(/Rezervor șantier — REZ_T_1/)
  await p.scrie('input[placeholder="ex: 3450"]', ore)
  await p.scrie('input[placeholder="0"]', litri)
}

// Rompetrol → „Doar acest utilaj” → orele + litrii (formularul gata de trimis)
async function formular_rompetrol(p, litri) {
  await pana_la_sursa(p)
  await p.apasa(/Rompetrol \(CARD GAZPET\)/)
  await p.apasa(/Doar acest utilaj/)
  await p.scrie('input[placeholder="ex: 3450"]', '1100')
  await p.scrie('input[placeholder="0"]', litri)
}
// Rompetrol → „Bon comun — sunt primul” (bon comun NOU: singura cale Rompetrol / Alte stații FĂRĂ cheie de cerere, 29.12.2026) → gata de trimis
async function formular_bon_nou(p, litri) {
  await pana_la_sursa(p)
  await p.apasa(/Rompetrol \(CARD GAZPET\)/)
  await p.apasa(/Bon comun — sunt primul/)
  await p.scrie('input[placeholder="500"]', '500')
  await p.scrie('input[placeholder="ex: 3450"]', '1100')
  await p.scrie('input[placeholder="0"]', litri)
}
// bifa „Am verificat, nu s-a înregistrat” (decizia explicită a omului)
async function bifeaza(p) {
  const el = [...p.d.querySelectorAll('label')].find(l => /Am verificat, nu s-a înregistrat/.test(l.textContent))?.querySelector('input[type="checkbox"]')
  if (!el) throw new Error('lipsește bifa')
  await p.elibereazaCu(() => el.click())
}
// localStorage fals, păstrat între montări (ca pe telefon la reîncărcarea paginii)
function storageFals() {
  const m = new Map()
  return { get length() { return m.size }, key: i => [...m.keys()][i] ?? null, getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => { m.set(k, String(v)) }, removeItem: k => { m.delete(k) }, _m: m }
}

dom('pagina QR — Rezervor șantier', () => {
  it('butonul apare din rezervor_qr (un rezervor); cererea are cheie UUID, sursa oscar, șantierul și orele', async () => {
    const p = await monteaza()
    await formular_rezervor(p)
    expect(p.text()).toMatch(/Poză contor pompă rezervor/)
    await p.apasa(/Trimite alimentarea/)
    expect(trimiteri).toHaveLength(1)
    expect(trimiteri[0]).toMatchObject({ active_id: 101, qr_sursa: 'oscar', site_id: 4, cantitate_litri: 100, ore_la_alimentare: 1100, bon_mode: 'individual' })
    expect(trimiteri[0].qr_cerere_id).toMatch(RE_UUID)
    expect(p.text()).toMatch(/Alimentare înregistrată!/)
  })

  it('răspuns necunoscut (500) → mesaj „nu se dublează”, retrimiterea folosește ACEEAȘI cheie; apoi succes', async () => {
    const p = await monteaza([{ status: 500, corp: { error: 'Nu știm dacă alimentarea s-a salvat. Apasă din nou «Trimite» — nu se dublează.', necunoscut: true } }])
    await formular_rezervor(p)
    await p.apasa(/Trimite alimentarea/)
    expect(p.text()).toMatch(/Nu știm dacă alimentarea s-a salvat/)
    expect(p.buton(/Trimite din nou \(nu se dublează\)/)).toBeTruthy()
    await p.apasa(/Trimite din nou/)
    expect(trimiteri).toHaveLength(2)
    expect(trimiteri[1].qr_cerere_id).toBe(trimiteri[0].qr_cerere_id)
    expect(p.text()).toMatch(/Alimentare înregistrată!/)
  })

  it('eroare de rețea → același mesaj, aceeași cheie la retrimitere', async () => {
    const p = await monteaza(['retea'])
    await formular_rezervor(p)
    await p.apasa(/Trimite alimentarea/)
    expect(p.text()).toMatch(/problemă de conexiune/)
    await p.apasa(/Trimite din nou/)
    expect(trimiteri[1].qr_cerere_id).toBe(trimiteri[0].qr_cerere_id)
  })

  it('refuz (409) → mesajul serverului în formular; litri schimbați = cheie NOUĂ', async () => {
    const p = await monteaza([{ status: 409, corp: { error: 'Stoc insuficient în REZ_T_1 (50 L) — contactează biroul.', cod: 'STOC_INSUFICIENT' } }])
    await formular_rezervor(p, { litri: '60' })
    await p.apasa(/Trimite alimentarea/)
    expect(p.text()).toMatch(/Stoc insuficient în REZ_T_1 \(50 L\)/)
    expect(p.text()).not.toMatch(/Alimentare înregistrată!/)
    expect(p.buton(/Trimite din nou/)).toBeFalsy()
    await p.scrie('input[placeholder="0"]', '40')
    await p.apasa(/Trimite alimentarea/)
    expect(trimiteri).toHaveLength(2)
    expect(trimiteri[1].cantitate_litri).toBe(40)
    expect(trimiteri[1].qr_cerere_id).not.toBe(trimiteri[0].qr_cerere_id)
  })

  it('șantier cu două rezervoare → fără buton, mesaj clar; listă necunoscută → „nu s-a putut verifica”; server vechi → fără buton', async () => {
    const p = await monteaza()
    await pana_la_sursa(p, 'DOUA T')
    expect(p.buton(/Rezervor șantier/)).toBeFalsy()
    expect(p.text()).toMatch(/are 2 rezervoare active/)
    await p.apasa(/← Înapoi/)
    await p.apasa(/NECUN T/)
    await p.apasa(/— Continuă →$/)
    expect(p.buton(/Rezervor șantier/)).toBeFalsy()
    expect(p.text()).toMatch(/Nu s-a putut verifica rezervorul șantierului/)
    await p.apasa(/← Înapoi/)
    await p.apasa(/LOT T2/)
    await p.apasa(/— Continuă →$/)
    expect(p.buton(/Rezervor șantier/)).toBeFalsy()
    expect(p.buton(/Rompetrol/)).toBeTruthy()
  })

  it('alt QR cât se încarcă: formularul vechi dispare (nicio trimitere pentru utilajul vechi); revenirea cu aceleași date refolosește cheia', async () => {
    const p = await monteaza([{ status: 500, corp: { error: 'x', necunoscut: true } }])
    await formular_rezervor(p)
    await p.apasa(/Trimite alimentarea/)
    expect(trimiteri).toHaveLength(1)
    const k101 = trimiteri[0].qr_cerere_id
    await p.mergiLa('/q/102')                              // utilajul 102 încă se încarcă
    expect(p.buton(/Trimite/)).toBeFalsy()                 // formularul lui 101 nu mai e pe ecran
    expect(p.text()).toMatch(/Se încarcă informațiile utilajului/)
    expect(trimiteri).toHaveLength(1)
    await p.incarca102()
    expect(p.text()).toMatch(/UT_T_102/)
    await p.mergiLa('/q/101')                              // înapoi la 101, aceleași date → aceeași cheie (nu o alimentare nouă)
    await formular_rezervor(p)
    await p.apasa(/Trimite alimentarea/)
    expect(trimiteri).toHaveLength(2)
    expect(trimiteri[1].active_id).toBe(101)
    expect(trimiteri[1].qr_cerere_id).toBe(k101)
  })

  it('r3: după un rezultat necunoscut, revenirea pe utilaj cu ALTE date (formularul pierdut) folosește tot cheia veche', async () => {
    const p = await monteaza([{ status: 500, corp: { error: 'x', necunoscut: true } }])
    await formular_rezervor(p, { litri: '100' })
    await p.apasa(/Trimite alimentarea/)
    const k = trimiteri[0].qr_cerere_id
    await p.mergiLa('/q/102'); await p.incarca102()
    await p.mergiLa('/q/101')
    await formular_rezervor(p, { litri: '90' })            // altă cantitate (ex. formularul refăcut din memorie)
    await p.apasa(/Trimite/)
    expect(trimiteri[1].cantitate_litri).toBe(90)
    expect(trimiteri[1].qr_cerere_id).toBe(k)              // serverul decide: „deja” / „alte date”, nu o a doua alimentare
  })

  it('r3: trimiterea în zbor pentru A nu blochează B; răspunsul întârziat al lui A nu atinge pagina lui B', async () => {
    const p = await monteaza(['amana', { status: 200, corp: { success: true, alimentare_id: 777, message: 'OK_B' } }])
    await formular_rezervor(p)
    await p.apasa(/Trimite alimentarea/)                   // A rămâne în zbor
    expect(p.text()).toMatch(/Se trimite/)
    await p.mergiLa('/q/102'); await p.incarca102()
    await formular_rezervor(p, { litri: '30' })
    expect(p.buton(/Trimite alimentarea/)).toBeTruthy()    // nu „Se trimite…”
    await p.apasa(/Trimite alimentarea/)
    expect(trimiteri).toHaveLength(2)
    expect(trimiteri[1].active_id).toBe(102)
    expect(trimiteri[1].qr_cerere_id).not.toBe(trimiteri[0].qr_cerere_id)
    expect(p.text()).toMatch(/OK_B/)
    await p.elibereazaTrimiterea()                          // 500 pentru A, după ce B a reușit
    expect(p.text()).toMatch(/OK_B/)
    expect(p.text()).not.toMatch(/Nu știm dacă/)
  })

  it('r4: revenirea pe A cât prima cerere e ÎN ZBOR, cu alte date → aceeași cheie', async () => {
    const p = await monteaza(['tine', 'tine'])
    await formular_rezervor(p, { litri: '100' })
    await p.apasa(/Trimite alimentarea/)                   // K1 în zbor, niciun răspuns încă
    await p.mergiLa('/q/102'); await p.incarca102()
    await p.mergiLa('/q/101')
    await formular_rezervor(p, { litri: '90' })
    await p.apasa(/Trimite alimentarea/)
    expect(trimiteri).toHaveLength(2)
    expect(trimiteri[1].qr_cerere_id).toBe(trimiteri[0].qr_cerere_id)
  })

  it('r4: succesul întârziat al primei cereri + 500 la retrimitere → pagina arată succesul; intenția nouă primește altă cheie', async () => {
    const p = await monteaza(['tine', 'tine'])
    await formular_rezervor(p, { litri: '100' })
    await p.apasa(/Trimite alimentarea/)                   // K1 #0 în zbor
    await p.mergiLa('/q/102'); await p.incarca102()
    await p.mergiLa('/q/101')
    await formular_rezervor(p, { litri: '100' })
    await p.apasa(/Trimite alimentarea/)                   // K1 #1 în zbor (retrimiterea)
    const k = trimiteri[0].qr_cerere_id
    expect(trimiteri[1].qr_cerere_id).toBe(k)
    await p.elibereaza(0, { status: 200, corp: { success: true, alimentare_id: 501, message: 'OK_PRIMA' } })   // pagina e pe altă generație
    await p.elibereaza(1, { status: 500, corp: { error: 'x', necunoscut: true } })
    expect(p.text()).toMatch(/Alimentare înregistrată!/)
    expect(p.text()).toMatch(/OK_PRIMA/)
    expect(p.text()).not.toMatch(/Nu știm dacă/)
    await p.apasa(/Altă alimentare/)
    await formular_rezervor(p, { litri: '100' })
    await p.apasa(/Trimite alimentarea/)
    expect(trimiteri[2].qr_cerere_id).not.toBe(k)          // intenție nouă, după succesul văzut
  })

  it('r5: 500 la retrimitere ÎNTÂI, apoi succesul întârziat al primei cereri → „Trimite din nou” arată succesul, nu trimite cu cheie nouă', async () => {
    const p = await monteaza(['tine', 'tine'])
    await formular_rezervor(p, { litri: '100' })
    await p.apasa(/Trimite alimentarea/)                   // K1 #0 în zbor
    await p.mergiLa('/q/102'); await p.incarca102()
    await p.mergiLa('/q/101')
    await formular_rezervor(p, { litri: '100' })
    await p.apasa(/Trimite alimentarea/)                   // K1 #1 (retrimiterea)
    const k = trimiteri[0].qr_cerere_id
    await p.elibereaza(1, { status: 500, corp: { error: 'Nu știm dacă alimentarea s-a salvat. Apasă din nou «Trimite» — nu se dublează.', necunoscut: true } })
    expect(p.text()).toMatch(/Nu știm dacă/)
    await p.elibereaza(0, { status: 200, corp: { success: true, alimentare_id: 502, message: 'OK_INTARZIAT' } })   // generația veche: fără ecran
    await p.apasa(/Trimite din nou/)
    expect(trimiteri).toHaveLength(2)                      // nimic trimis: rezultatul salvat se arată
    expect(p.text()).toMatch(/Alimentare înregistrată!/)
    expect(p.text()).toMatch(/OK_INTARZIAT/)
    await p.apasa(/Altă alimentare/)
    await formular_rezervor(p, { litri: '100' })
    await p.apasa(/Trimite alimentarea/)
    expect(trimiteri).toHaveLength(3)
    expect(trimiteri[2].qr_cerere_id).not.toBe(k)          // abia acum o intenție nouă
  })

  it('r6 (scenariul Jakarinos r5): 100 L K1 întârziat → A/B/A → 90 L K1 cu 500 → CERERE_ALTA în fundal → clic: NU K2, nici al treilea request', async () => {
    const MSG_ALTA = 'Trimiterea aceasta a fost deja înregistrată cu alte date. Întreabă biroul înainte să mai trimiți.'
    const p = await monteaza(['tine', 'tine'])
    await formular_rezervor(p, { litri: '100' })
    await p.apasa(/Trimite alimentarea/)                   // #0: 100 L, K1, întârziat
    await p.mergiLa('/q/102'); await p.incarca102()
    await p.mergiLa('/q/101')
    await formular_rezervor(p, { litri: '90' })
    await p.apasa(/Trimite alimentarea/)                   // #1: 90 L, tot K1 (#0 e încă în zbor)
    const k1 = trimiteri[0].qr_cerere_id
    expect(trimiteri[1].qr_cerere_id).toBe(k1)
    expect(trimiteri[1].cantitate_litri).toBe(90)
    await p.elibereaza(1, { status: 500, corp: { error: 'Nu știm dacă alimentarea s-a salvat. Apasă din nou «Trimite» — nu se dublează.', necunoscut: true } })
    expect(p.text()).toMatch(/Nu știm dacă/)
    // #0 ajunge la server după #1: K1 e deja salvată cu 90 L → CERERE_ALTA, pe generația veche (în fundal, fără ecran)
    await p.elibereaza(0, { status: 409, corp: { error: MSG_ALTA, cod: 'CERERE_ALTA' } })
    expect(p.text()).toMatch(/Nu știm dacă/)               // ecranul nu s-a schimbat în fundal
    await p.apasa(/Trimite din nou/)                       // primul clic: arată ce s-a salvat
    expect(trimiteri).toHaveLength(2)                      // nimic trimis
    expect(p.text()).toMatch(/Nimic nou trimis/)
    // r8: cantitățile trimise sub cheie, fără certitudine falsă; 90 L = singura fără CERERE_ALTA → doar „cel mai probabil”
    expect(p.text()).toMatch(/100 L sau 90 L/)
    expect(p.text()).toMatch(/nu știm sigur care \(cel mai probabil 90 L\)/)
    expect(p.text()).not.toMatch(/alimentarea de 90 L/)
    expect(p.text()).toMatch(/Ce ai completat acum \(90 L\) NU s-a trimis/)
    // al doilea clic, fără date schimbate și fără „Altă alimentare”: butonul e oprit, nimic trimis
    const trimite = p.buton(/Alege mai sus ce faci/)
    expect(trimite?.disabled).toBe(true)
    await p.apasa(/Alege mai sus ce faci/)
    expect(trimiteri).toHaveLength(2)
    // nici cu date schimbate (fără decizie): tot nimic
    await p.scrie('input[placeholder="0"]', '80')
    await p.apasa(/Alege mai sus ce faci/)
    expect(trimiteri).toHaveLength(2)
    // decizia explicită „încă o alimentare” → abia acum K2
    await p.apasa(/înregistrez ÎNCĂ o alimentare/)
    await p.apasa(/Trimite alimentarea/)
    expect(trimiteri).toHaveLength(3)
    expect(trimiteri[2].cantitate_litri).toBe(80)
    expect(trimiteri[2].qr_cerere_id).toMatch(RE_UUID)
    expect(trimiteri[2].qr_cerere_id).not.toBe(k1)
  })

  it('r6: CERERE_ALTA pe ecran → „E aceeași alimentare” nu eliberează cheia: formularul refăcut nu trimite, panoul revine', async () => {
    const p = await monteaza(['tine', 'tine'])
    await formular_rezervor(p, { litri: '100' })
    await p.apasa(/Trimite alimentarea/)                   // #0: 100 L K1
    await p.mergiLa('/q/102'); await p.incarca102()
    await p.mergiLa('/q/101')
    await formular_rezervor(p, { litri: '90' })
    await p.apasa(/Trimite alimentarea/)                   // #1: 90 L K1
    const k1 = trimiteri[0].qr_cerere_id
    await p.elibereaza(1, { status: 409, corp: { error: 'MSG_ALTA', cod: 'CERERE_ALTA' } })   // pe ecran: s-a salvat (probabil) 100 L
    expect(p.text()).toMatch(/100 L sau 90 L — nu știm sigur care \(cel mai probabil 100 L\)/)
    expect(p.buton(/Alege mai sus ce faci/)?.disabled).toBe(true)
    await p.apasa(/E aceeași alimentare/)
    expect(p.text()).not.toMatch(/Nimic nou trimis/)
    await formular_rezervor(p, { litri: '90' })
    await p.apasa(/Trimite alimentarea/)
    expect(trimiteri).toHaveLength(2)                      // cheia încheiată: nimic trimis, panoul revine
    expect(p.text()).toMatch(/cel mai probabil 100 L/)
    // succesul întârziat al lui #0 (100 L) ajunge în fundal: nu schimbă cheia, nu trimite nimic
    await p.elibereaza(0, { status: 200, corp: { success: true, alimentare_id: 601, message: 'OK_100' } })
    expect(trimiteri).toHaveLength(2)
    await p.apasa(/înregistrez ÎNCĂ o alimentare/)
    await p.apasa(/Trimite alimentarea/)
    expect(trimiteri).toHaveLength(3)
    expect(trimiteri[2].qr_cerere_id).not.toBe(k1)
  })

  it('r7 (scenariul Jakarinos r6): 100 L (pierdut) → 90 L în zbor → 100 L cu alt PIN → CERERE_ALTA: panoul NU spune sigur „90 L”', async () => {
    const p = await monteaza(['tine', 'tine', 'tine'])
    await formular_rezervor(p, { litri: '100', pin: '1234' })
    await p.apasa(/Trimite alimentarea/)                   // #0: 100 L, șoferul 1234 (pe server: salvat; răspunsul nu vine)
    await p.mergiLa('/q/102'); await p.incarca102()
    await p.mergiLa('/q/101')
    await formular_rezervor(p, { litri: '90', pin: '1234' })
    await p.apasa(/Trimite alimentarea/)                   // #1: 90 L, în zbor
    await p.mergiLa('/q/102')
    await p.mergiLa('/q/101')
    await formular_rezervor(p, { litri: '100', pin: '5678' })
    await p.apasa(/Trimite alimentarea/)                   // #2: 100 L, alt șofer
    expect(trimiteri).toHaveLength(3)
    expect(new Set(trimiteri.map(t => t.qr_cerere_id)).size).toBe(1)
    expect(trimiteri[2].pin).toBe('5678')
    await p.elibereaza(2, { status: 409, corp: { error: 'MSG_ALTA', cod: 'CERERE_ALTA' } })
    expect(p.text()).toMatch(/100 L sau 90 L — nu știm sigur care\. Întreabă biroul/)   // fără „cel mai probabil”: rămân două
    expect(p.text()).not.toMatch(/alimentarea de 90 L/)
    expect(trimiteri).toHaveLength(3)
  })

  it('r8 (scenariul Jakarinos r7): același PIN, mutat de birou la alt șofer → CERERE_ALTA pe aceeași semnătură: NU „sigur 90 L”', async () => {
    const p = await monteaza(['tine', 'tine', 'tine'])
    await formular_rezervor(p, { litri: '100', pin: '1234' })
    await p.apasa(/Trimite alimentarea/)                   // #0: 100 L, PIN 1234 = șoferul A (salvat; răspunsul nu vine)
    await p.mergiLa('/q/102'); await p.incarca102()
    await p.mergiLa('/q/101')
    await formular_rezervor(p, { litri: '90', pin: '1234' })
    await p.apasa(/Trimite alimentarea/)                   // #1: 90 L, în zbor
    await p.mergiLa('/q/102')
    await p.mergiLa('/q/101')
    await formular_rezervor(p, { litri: '100', pin: '1234' })
    await p.apasa(/Trimite alimentarea/)                   // #2: 100 L, PIN 1234 = acum șoferul B
    expect(new Set(trimiteri.map(t => t.qr_cerere_id)).size).toBe(1)
    await p.elibereaza(2, { status: 409, corp: { error: 'MSG_ALTA', cod: 'CERERE_ALTA' } })
    expect(p.text()).toMatch(/100 L sau 90 L — nu știm sigur care/)   // cei 100 L salvați rămân în listă
    expect(p.text()).not.toMatch(/alimentarea de 90 L/)
    expect(trimiteri).toHaveLength(3)
  })

  it('r6: succes văzut → alt QR → înapoi, formular refăcut (alte date) → nimic trimis, succesul anterior + „Altă alimentare”; abia apoi cheie nouă', async () => {
    const p = await monteaza([{ status: 200, corp: { success: true, alimentare_id: 701, message: 'OK_701', cantitate_litri: 100 } }])
    await formular_rezervor(p, { litri: '100' })
    await p.apasa(/Trimite alimentarea/)
    expect(p.text()).toMatch(/OK_701/)
    const k1 = trimiteri[0].qr_cerere_id
    await p.mergiLa('/q/102'); await p.incarca102()
    await p.mergiLa('/q/101')
    await formular_rezervor(p, { litri: '60' })
    await p.apasa(/Trimite alimentarea/)
    expect(trimiteri).toHaveLength(1)
    expect(p.text()).toMatch(/Nu s-a trimis nimic nou/)
    expect(p.text()).toMatch(/OK_701/)
    await p.apasa(/Altă alimentare/)
    await formular_rezervor(p, { litri: '60' })
    await p.apasa(/Trimite alimentarea/)
    expect(trimiteri).toHaveLength(2)
    expect(trimiteri[1].qr_cerere_id).not.toBe(k1)
  })

  it('Rompetrol bon comun nou: fără cheie de cerere; Alte stații cu bonul altuia: aceleași câmpuri + cheia cererii (29.12.2026)', async () => {
    const p = await monteaza([{ status: 200, corp: { success: true, alimentare_id: 8, message: 'OK_BC', bon_mode: 'creeaza_bon', bon_comun_cod: '1111' } },
      { status: 200, corp: { success: true, alimentare_id: 9, message: 'OK_LB' } }])
    await pana_la_sursa(p)
    await p.apasa(/Rompetrol \(CARD GAZPET\)/)
    await p.apasa(/Bon comun — sunt primul/)
    await p.scrie('input[placeholder="500"]', '500')
    await p.scrie('input[placeholder="ex: 3450"]', '1100')
    await p.scrie('input[placeholder="0"]', '50')
    await p.apasa(/Creează bon \+ trimite/)
    expect(trimiteri[0]).toMatchObject({ qr_sursa: 'rompetrol', bon_mode: 'creeaza_bon', total_litri_bon: 500, cantitate_litri: 50, site_id: 4 })
    expect('qr_cerere_id' in trimiteri[0]).toBe(false)
    expect(p.text()).toMatch(/OK_BC/)
    await p.apasa(/Altă alimentare/)
    await pana_la_sursa(p)
    await p.apasa(/Alte Stații/)
    await p.apasa(/Bon comun — continui un bon/)
    await p.apasa(/Introdu cod manual/)
    await p.scrie('input[type="tel"]', '4321')
    await p.apasa(/Verifică bonul/)
    await p.apasa(/^Continuă →$/)
    await p.scrie('input[placeholder="ex: 3450"]', '1101')
    await p.scrie('input[placeholder="0"]', '20')
    await p.apasa(/Trimite alimentarea/)
    expect(trimiteri[1]).toMatchObject({ qr_sursa: 'benzinarie', bon_mode: 'leaga_bon', bon_comun_id: 77, bon_cod: '4321', cantitate_litri: 20 })
    expect(trimiteri[1].qr_cerere_id).toMatch(RE_UUID)
    expect(p.text()).toMatch(/OK_LB/)
  })

  it('F05: lista și codul bonului se cer cu POST, utilajul + PIN-ul în corp (nu în URL); eroarea serverului se arată, nu „niciun bon”', async () => {
    const p = await monteaza([{ status: 200, corp: { success: true, alimentare_id: 9, message: 'OK_LB2' } }])
    let raspuns = { status: 401, corp: { error: 'PIN_GRESIT_T' } }
    lookupBon = () => raspuns
    await pana_la_sursa(p, undefined, '2468')
    await p.apasa(/Alte Stații/)
    await p.apasa(/Bon comun — continui un bon/)
    expect(cautariBon).toHaveLength(1)
    expect(cautariBon[0]).toMatchObject({ metoda: 'POST', corp: { active_id: 101, pin: '2468', site_id: 4 } })
    expect(cautariBon[0].url).not.toMatch(/2468|site_id|\?/)
    expect(p.text()).toMatch(/PIN_GRESIT_T/)
    expect(p.text()).not.toMatch(/Niciun bon deschis azi/)
    // reîncercarea (serverul răspunde acum cu lista): bonul apare, fără cod
    raspuns = { status: 200, corp: { success: true, bonuri: [{ id: 77, qr_sursa: 'benzinarie', total_litri: 500, litri_distribuiti: 100, litri_ramasi: 400, nr_utilaje: 1 }] } }
    await p.apasa(/Încearcă din nou/)
    expect(cautariBon).toHaveLength(2)
    expect(p.text()).not.toMatch(/PIN_GRESIT_T/)
    await p.apasa(/Bon Alte Stații/)
    await p.scrie('input[placeholder="ex: 3450"]', '1101')
    await p.scrie('input[placeholder="0"]', '20')
    await p.apasa(/Trimite alimentarea/)
    expect(trimiteri[0]).toMatchObject({ qr_sursa: 'benzinarie', bon_mode: 'leaga_bon', bon_comun_id: 77, pin: '2468', cantitate_litri: 20 })
    // codul manual: tot POST cu PIN-ul; refuzul serverului = mesajul lui, bonul nu se leagă
    await p.apasa(/Altă alimentare/)
    await pana_la_sursa(p, undefined, '1357')
    await p.apasa(/Alte Stații/)
    raspuns = { status: 200, corp: { success: true, bonuri: [] } }
    await p.apasa(/Bon comun — continui un bon/)
    expect(p.text()).toMatch(/Niciun bon deschis azi/)   // lista goală reală = „niciun bon”
    await p.apasa(/Introdu cod manual/)
    raspuns = { status: 401, corp: { error: 'PIN_GRESIT_COD' } }
    const alerte = [], alertVechi = globalThis.alert
    globalThis.alert = m => alerte.push(m)
    try {
      await p.scrie('input[type="tel"]', '4321')
      await p.apasa(/Verifică bonul/)
    } finally { globalThis.alert = alertVechi }
    expect(cautariBon.at(-1)).toMatchObject({ metoda: 'POST', corp: { active_id: 101, pin: '1357', cod: '4321' } })
    expect(cautariBon.at(-1).url).not.toMatch(/4321|1357|\?/)
    expect(alerte).toEqual(['PIN_GRESIT_COD'])
    expect(p.text()).not.toMatch(/rămas/)
    expect(trimiteri).toHaveLength(1)
  })

  it('F05 r2b: verificarea codului ținută în zbor, apoi alt QR → răspunsul întârziat nu atinge pagina nouă (bon, alertă, încărcare)', async () => {
    const p = await monteaza()
    const tinute = []
    lookupBon = corp => corp.cod ? new Promise(res => tinute.push(res)) : { status: 200, corp: { success: true, bonuri: [] } }
    await pana_la_sursa(p)
    await p.apasa(/Alte Stații/)
    await p.apasa(/Bon comun — continui un bon/)
    await p.apasa(/Introdu cod manual/)
    await p.scrie('input[type="tel"]', '4321')
    await p.apasa(/Verifică bonul/)
    expect(tinute).toHaveLength(1)
    await p.mergiLa('/q/102'); await p.incarca102()
    const alerte = [], alertVechi = globalThis.alert
    globalThis.alert = m => alerte.push(m)
    try {
      // refuzul întârziat (al QR-ului vechi) NU apare ca alertă pe pagina nouă
      await p.elibereazaCu(() => tinute[0]({ status: 401, corp: { error: 'PIN_VECHI_T' } }))
      expect(alerte).toEqual([])
      await pana_la_sursa(p)
      await p.apasa(/Alte Stații/)
      await p.apasa(/Bon comun — continui un bon/)
      await p.apasa(/Introdu cod manual/)
      expect(p.text()).not.toMatch(/Bon găsit|333L/)
      await p.scrie('input[type="tel"]', '4321')
      expect(p.buton(/Verifică bonul/).disabled).toBe(false)   // încărcarea veche nu blochează butonul
    } finally { globalThis.alert = alertVechi }
    expect(alerte).toEqual([])
  })

  it('Rompetrol „Doar acest utilaj”: cheia cererii (UUID) în trimitere; succes = marcajul de pe telefon ridicat; intenția următoare = cheie nouă', async () => {
    const storage = storageFals()
    const p = await monteaza([{ status: 200, corp: { success: true, alimentare_id: 7, message: 'OK_R', cu_cheie: true } },
      { status: 200, corp: { success: true, alimentare_id: 8, message: 'OK_R2', cu_cheie: true } }], { storage })
    await formular_rompetrol(p, '50')
    await p.apasa(/Trimite alimentarea/)
    expect(trimiteri).toHaveLength(1)
    expect(trimiteri[0].qr_sursa).toBe('rompetrol')
    expect(trimiteri[0].qr_cerere_id).toMatch(RE_UUID)
    expect(p.text()).toMatch(/OK_R/)
    // r2: marcajul ridicat; rămâne doar urma scurtă a cheii confirmate (alimentarea 7)
    expect([...storage._m.keys()]).toEqual(['qr_alim_confirmat|101'])
    expect(JSON.parse(storage.getItem('qr_alim_confirmat|101'))).toMatchObject([{ cheie: trimiteri[0].qr_cerere_id, alimentare_id: 7 }])
    await p.apasa(/Altă alimentare/)
    await formular_rompetrol(p, '50')                                            // aceleași date, intenție NOUĂ (după succesul văzut)
    await p.apasa(/Trimite alimentarea/)
    expect(trimiteri[1].qr_cerere_id).toMatch(RE_UUID)
    expect(trimiteri[1].qr_cerere_id).not.toBe(trimiteri[0].qr_cerere_id)
  })

  // T4 (audit teren 26.12.2026): la Rompetrol / Alte stații orice problemă rămâne ÎN FORMULAR (înainte: ecranul „Eroare” cu un singur buton,
  // „Închide” → /login, și tot ce completase șoferul, inclusiv poza bonului, era pierdut)
  it('T4 Rompetrol: refuzul serverului (4xx) stă în formular cu textul lui; litrii rămân; corectarea trimite din nou, fără ecranul de eroare', async () => {
    const p = await monteaza([{ status: 400, corp: { error: 'Cantitatea depășește capacitatea rezervorului utilajului (300 L).' } },
      { status: 200, corp: { success: true, alimentare_id: 71, message: 'OK_R2' } }])
    await pana_la_sursa(p)
    await p.apasa(/Rompetrol \(CARD GAZPET\)/)
    await p.apasa(/Doar acest utilaj/)
    await p.scrie('input[placeholder="ex: 3450"]', '1100')
    await p.scrie('input[placeholder="0"]', '350')
    await p.apasa(/Trimite alimentarea/)
    expect(p.text()).toMatch(/Cantitatea depășește capacitatea rezervorului utilajului \(300 L\)\./)
    expect(p.buton(/^Închide$/)).toBeFalsy()                                  // nu ecranul „Eroare” → /login
    expect(p.d.querySelector('input[placeholder="0"]').value).toBe('350')      // formularul e păstrat
    await p.scrie('input[placeholder="0"]', '250')
    await p.apasa(/Trimite alimentarea/)
    expect(trimiteri).toHaveLength(2)
    expect(trimiteri[1].cantitate_litri).toBe(250)
    expect(p.text()).toMatch(/OK_R2/)
    expect(p.text()).not.toMatch(/depășește capacitatea/)
  })

  // 29.12.2026: testele T4 de blocare rulează pe „bon comun nou” — singura cale Rompetrol / Alte stații rămasă FĂRĂ cheie de cerere
  it('T4 Rompetrol (bon comun nou): semnal căzut → formularul rămâne, mesajul spune că NU se știe dacă s-a înregistrat; trimiterea e BLOCATĂ (și după Înapoi / altă sursă) până la bifa explicită', async () => {
    const p = await monteaza(['retea'])
    await formular_bon_nou(p, '40')
    await p.apasa(/Creează bon \+ trimite/)
    expect(trimiteri).toHaveLength(1)
    expect(p.text()).toMatch(/Nu știu dacă s-a înregistrat\. Verifică în listă \/ întreabă la birou înainte să trimiți din nou/)
    expect(p.text()).toMatch(/poate înregistra alimentarea de două ori/)
    expect(p.text()).toMatch(/\(40 L, Rompetrol\): nu știu dacă s-a înregistrat/)
    expect(p.text()).not.toMatch(/nu se dublează/)                             // fără cheie de cerere nu promitem asta
    expect(p.buton(/^Închide$/)).toBeFalsy()
    expect(p.d.querySelector('input[placeholder="0"]').value).toBe('40')       // formularul e păstrat
    expect(p.buton(/Trimite alimentarea/)).toBeFalsy()                          // nicio „Trimite” liberă
    const b = p.buton(/Verifică întâi dacă s-a înregistrat/)
    expect(b.disabled).toBe(true)
    await p.apasa(/Verifică întâi dacă s-a înregistrat/)                       // chiar apăsat (butonul dezactivat): nimic
    expect(trimiteri).toHaveLength(1)
    // „← Înapoi” → altă sursă (Alte stații) → tot blocat: avertismentul e al utilajului, nu al ecranului
    await p.apasa(/← Înapoi/)
    await p.apasa(/← Înapoi/)
    await p.apasa(/Alte Stații/)
    await p.apasa(/Doar acest utilaj/)
    expect(p.buton(/Trimite alimentarea/)).toBeFalsy()
    expect(p.buton(/Verifică întâi dacă s-a înregistrat/).disabled).toBe(true)
    expect(trimiteri).toHaveLength(1)
  })

  it('T4 r2: necunoscut → „Arată ultimele alimentări” (citirea publică a paginii) → bifa „Am verificat, nu s-a înregistrat” → abia atunci se poate trimite din nou', async () => {
    const ultime = [{ data: '2026-12-29', litri: 40, statie: 'Rompetrol' }, { data: '2026-12-20', litri: 55, statie: 'Rompetrol' }]
    const p = await monteaza(['retea', { status: 200, corp: { success: true, alimentare_id: 72, message: 'OK_DUPA_VERIF' } }], { info: n => (n === 1 ? INFO : { ...INFO, ultime_alimentari: ultime }) })
    await formular_bon_nou(p, '40')
    await p.apasa(/Creează bon \+ trimite/)
    await p.apasa(/Arată ultimele alimentări ale utilajului/)
    expect(p.nrInfo()).toBe(2)
    const lista = p.d.querySelector('[data-lista-verificare]')
    expect(lista.textContent).toMatch(/2026-12-29\s*40L\s*Rompetrol/)
    expect(lista.textContent).toMatch(/Dacă o vezi aici pe a ta, NU trimite din nou/)
    expect(p.buton(/Creează bon \+ trimite/)).toBeFalsy()                       // lista nu deblochează nimic singură
    await bifeaza(p)
    expect(p.text()).not.toMatch(/nu știu dacă s-a înregistrat/i)
    expect(p.d.querySelector('input[placeholder="0"]').value).toBe('40')
    await p.apasa(/Creează bon \+ trimite/)
    expect(trimiteri).toHaveLength(2)
    expect(p.text()).toMatch(/OK_DUPA_VERIF/)
  })

  it('T4 r3: „S-A înregistrat” ridică blocarea FĂRĂ retrimitere: formularul golit, de la început; următoarea alimentare reală pleacă o singură dată', async () => {
    const storage = storageFals()
    const p = await monteaza(['retea', { status: 200, corp: { success: true, alimentare_id: 74, message: 'OK_ALTA' } }], { storage })
    await formular_bon_nou(p, '40')
    await p.apasa(/Creează bon \+ trimite/)
    await p.apasa(/S-A înregistrat \(golește formularul\)/)
    expect(storage._m.size).toBe(0)
    expect(trimiteri).toHaveLength(1)
    expect(p.buton(/Alimentare nouă/)).toBeTruthy()
    expect(p.text()).not.toMatch(/nu știu dacă s-a înregistrat/i)
    await pana_la_sursa(p)
    await p.apasa(/Rompetrol \(CARD GAZPET\)/)
    await p.apasa(/Doar acest utilaj/)
    expect(p.d.querySelector('input[placeholder="0"]').value).toBe('')
    await p.scrie('input[placeholder="ex: 3450"]', '1110')
    await p.scrie('input[placeholder="0"]', '55')
    await p.apasa(/Trimite alimentarea/)
    expect(trimiteri).toHaveLength(2)
    expect(p.text()).toMatch(/OK_ALTA/)
  })

  it('T4 r3: după reîncărcarea paginii, „S-A înregistrat” e și în avertismentul de la început', async () => {
    const storage = storageFals()
    storage.setItem('qr_alim_necunoscut|101', JSON.stringify({ la: Date.now(), sursa: 'rompetrol', litri: 40 }))
    const p = await monteaza([], { storage })
    await p.apasa(/Am verificat, S-A înregistrat/)
    expect(storage._m.size).toBe(0)
    expect(p.text()).not.toMatch(/nu știu dacă s-a înregistrat/i)
    expect(trimiteri).toHaveLength(0)
  })

  it('T4 r2: lista nu se poate citi → spus („întreabă la birou”), nu inventat; trimiterea rămâne blocată', async () => {
    const p = await monteaza(['retea'], { info: n => (n === 1 ? INFO : { error: 'indisponibil' }) })
    await formular_bon_nou(p, '40')
    await p.apasa(/Creează bon \+ trimite/)
    await p.apasa(/Arată ultimele alimentări ale utilajului/)
    expect(p.text()).toMatch(/Lista nu s-a putut citi acum\. Întreabă la birou\./)
    expect(p.d.querySelector('[data-lista-verificare]')).toBeFalsy()
    expect(p.buton(/Verifică întâi dacă s-a înregistrat/).disabled).toBe(true)
  })

  it('T4 r2: avertismentul SUPRAVIEȚUIEȘTE reîncărcării paginii (telefonul îl ține pe utilaj): se vede la deschidere și formularul refăcut nu trimite până la bifă', async () => {
    const storage = storageFals()
    let p = await monteaza(['retea'], { storage })
    await formular_bon_nou(p, '40')
    await p.apasa(/Creează bon \+ trimite/)
    expect([...storage._m.keys()]).toEqual(['qr_alim_necunoscut|101'])
    curata.forEach(f => f()); curata = []                                       // pagina se reîncarcă (formularul se pierde)
    p = await monteaza([{ status: 200, corp: { success: true, alimentare_id: 73, message: 'OK_DUPA_RELOAD' } }], { storage })
    expect(p.text()).toMatch(/Alimentarea trimisă de pe acest telefon la \d\d:\d\d \(40 L\): nu știu dacă s-a înregistrat\. Verifică înainte/)   // de la început
    await formular_bon_nou(p, '40')
    expect(p.buton(/Creează bon \+ trimite/)).toBeFalsy()
    expect(p.buton(/Verifică întâi dacă s-a înregistrat/).disabled).toBe(true)
    expect(trimiteri).toHaveLength(1)
    await bifeaza(p)
    expect(storage._m.size).toBe(0)                                             // bifa ridică marcajul de pe telefon
    await p.apasa(/Creează bon \+ trimite/)
    expect(trimiteri).toHaveLength(2)
    expect(p.text()).toMatch(/OK_DUPA_RELOAD/)
  })

  it('T4 r2: marcajul scris de ALTĂ filă (același telefon, același utilaj) oprește trimiterea la apăsare, chiar dacă pagina nu l-a văzut la încărcare', async () => {
    const storage = storageFals()
    const p = await monteaza([], { storage })
    await formular_rompetrol(p, '40')
    storage.setItem('qr_alim_necunoscut|101', JSON.stringify({ la: Date.now(), sursa: 'benzinarie', litri: 35 }))
    await p.apasa(/Trimite alimentarea/)
    expect(trimiteri).toHaveLength(0)
    expect(p.text()).toMatch(/\(35 L, Alte stații\): nu știu dacă s-a înregistrat/)
    expect(p.buton(/Verifică întâi dacă s-a înregistrat/).disabled).toBe(true)
  })

  it('T4 r2: telefonul nu poate păstra avertismentul (localStorage plin / blocat) → blocat în pagină și SPUS că după reîncărcare nu se mai vede', async () => {
    const storage = { ...storageFals(), getItem: () => null, setItem: () => { throw new Error('QuotaExceededError') } }
    const p = await monteaza(['retea'], { storage })
    await formular_bon_nou(p, '40')
    await p.apasa(/Creează bon \+ trimite/)
    expect(p.text()).toMatch(/Telefonul nu poate păstra acest avertisment: dacă reîncarci pagina, nu-l mai vezi/)
    expect(p.buton(/Verifică întâi dacă s-a înregistrat/).disabled).toBe(true)
  })

  // refuz SIGUR = 4xx cu mesajul funcției (toate refuzurile ei vin înaintea scrierii); orice alt răspuns = necunoscut: fără cheie (bon comun nou)
  // blocat; cu cheie („Doar acest utilaj”) „Trimite din nou” cu aceeași cheie
  for (const [nume, r] of [['500 cu JSON', { status: 500, corp: { error: 'Eroare salvare. Încearcă din nou.' } }], ['200 fără id', { status: 200, corp: { success: true } }],
    ['400 cu JSON fără mesaj', { status: 400, corp: { ok: false } }]]) it(`T4 r2: ${nume} = necunoscut (nu succes, nu refuz) → fără cheie blocat, cu cheie „Trimite din nou”`, async () => {
    const p = await monteaza([r])
    await formular_bon_nou(p, '40')
    await p.apasa(/Creează bon \+ trimite/)
    expect(p.text()).toMatch(/nu știu dacă s-a înregistrat/)
    expect(p.text()).not.toMatch(/Alimentare înregistrată!/)
    expect(p.buton(/Verifică întâi dacă s-a înregistrat/).disabled).toBe(true)
    curata.forEach(f => f()); curata = []                                       // pagină nouă (alt telefon): „Doar acest utilaj”
    const q = await monteaza([r, r])
    await formular_rompetrol(q, '40')
    await q.apasa(/Trimite alimentarea/)
    expect(q.text()).toMatch(/nu știu dacă s-a înregistrat/)
    expect(q.text()).not.toMatch(/Alimentare înregistrată!/)
    expect(q.buton(/Trimite din nou \(nu se dublează\)/).disabled).toBe(false)
    await q.apasa(/Trimite din nou \(nu se dublează\)/)
    expect(trimiteri).toHaveLength(3)
    expect(trimiteri[2].qr_cerere_id).toBe(trimiteri[1].qr_cerere_id)
  })

  // verificarea 6.3 (P1): mesajul rezervorului („nu se dublează” — adevărat doar cu cheia lui de cerere) nu trebuie să rămână pe formularul
  // Rompetrol, unde nu există cheie și o a doua trimitere POATE dubla alimentarea
  it('T4: Rezervor → semnal căzut → Înapoi → Rompetrol: mesajul rezervorului („nu se dublează”) NU rămâne pe formularul Rompetrol', async () => {
    const p = await monteaza(['retea'])
    await formular_rezervor(p)
    await p.apasa(/Trimite alimentarea/)
    expect(p.text()).toMatch(/nu se dublează/)                                  // la rezervor promisiunea e adevărată (cheie de cerere)
    await p.apasa(/← Înapoi/)
    await p.apasa(/Rompetrol \(CARD GAZPET\)/)
    await p.apasa(/Doar acest utilaj/)
    expect(p.text()).not.toMatch(/nu se dublează/)
    expect(p.text()).not.toMatch(/problemă de conexiune/)
    expect(p.buton(/Trimite din nou/)).toBeFalsy()
    expect(p.buton(/Trimite alimentarea/)).toBeTruthy()
  })

  // un 4xx fără corp JSON (pagină de eroare a unui proxy) nu e un refuz al funcției noastre: tot necunoscut (review r1 P2)
  for (const status of [502, 403]) it(`T4 Rompetrol: răspuns ${status} fără JSON = necunoscut (nu „refuzat”), tot în formular`, async () => {
    const p = await monteaza([{ status, corp: null }])
    await pana_la_sursa(p)
    await p.apasa(/Rompetrol \(CARD GAZPET\)/)
    await p.apasa(/Doar acest utilaj/)
    await p.scrie('input[placeholder="ex: 3450"]', '1100')
    await p.scrie('input[placeholder="0"]', '50')
    await p.apasa(/Trimite alimentarea/)
    expect(p.text()).toMatch(/nu știu dacă s-a înregistrat/)
    expect(p.text()).not.toMatch(/refuzată/)
    expect(p.buton(/^Închide$/)).toBeFalsy()
    expect(p.d.querySelector('input[placeholder="0"]').value).toBe('50')
  })
})

// ── 29.12.2026: cheia cererii la Rompetrol / Alte stații („Doar acest utilaj” / „continui un bon”), după publicarea funcției ──────────────
const MARCAJ = 'qr_alim_necunoscut|101'
const marcaj = storage => { const b = storage.getItem(MARCAJ); return b == null ? null : JSON.parse(b) }
const DEJA = { status: 200, corp: { success: true, alimentare_id: 555, deja: true, cu_cheie: true, message: 'DEJA_T (nu s-a dublat)' } }
const ALTA = { status: 409, corp: { error: 'Trimiterea aceasta a fost deja înregistrată cu alte date. Întreabă biroul înainte să mai trimiți.', cod: 'CERERE_ALTA' } }

dom('pagina QR — cheia cererii la Rompetrol / Alte stații', () => {
  it('rețea → „Trimite din nou (nu se dublează)” cu ACEEAȘI cheie (nu blocare) → „deja” → succes; marcajul ridicat', async () => {
    const storage = storageFals()
    const p = await monteaza(['retea', DEJA], { storage })
    await formular_rompetrol(p, '40')
    await p.apasa(/Trimite alimentarea/)
    const k = trimiteri[0].qr_cerere_id
    expect(k).toMatch(RE_UUID)
    expect(p.text()).toMatch(/\(40 L, Rompetrol\): nu știu dacă s-a înregistrat/)
    expect(p.text()).toMatch(/Apasă «Trimite din nou» cu aceleași date — nu se dublează/)
    expect(p.buton(/Verifică întâi dacă s-a înregistrat/)).toBeFalsy()                    // nu blocarea de până acum
    expect(marcaj(storage)).toMatchObject({ cheie: k, nesigur: true, litri: 40, sursa: 'rompetrol' })
    expect(JSON.stringify(marcaj(storage))).not.toMatch(/1234/)                           // PIN-ul nu stă pe telefon
    await p.apasa(/Trimite din nou \(nu se dublează\)/)
    expect(trimiteri).toHaveLength(2)
    expect(trimiteri[1].qr_cerere_id).toBe(k)
    expect(p.text()).toMatch(/DEJA_T/)
    expect(marcaj(storage)).toBeNull()                                                     // r2: rămâne doar urma cheii confirmate
  })

  it('cheia se scrie pe telefon ÎNAINTEA trimiterii; reîncărcare cât cererea e pe drum → formularul refăcut cu aceleași date → aceeași cheie', async () => {
    const storage = storageFals()
    let p = await monteaza(['tine'], { storage })
    await formular_rompetrol(p, '40')
    await p.apasa(/Trimite alimentarea/)
    const k = trimiteri[0].qr_cerere_id
    expect(marcaj(storage)).toMatchObject({ cheie: k, nesigur: false })                    // scris înainte, cererea încă pe drum
    curata.forEach(f => f()); curata = []                                                  // reîncărcare: formularul și memoria paginii se pierd
    p = await monteaza([DEJA], { storage })
    expect(p.text()).toMatch(/\(40 L\): nu știu dacă s-a înregistrat\. Completează aceleași date și apasă «Trimite din nou» — nu se dublează/)
    await formular_rompetrol(p, '40')
    expect(p.buton(/Trimite din nou \(nu se dublează\)/).disabled).toBe(false)
    await p.apasa(/Trimite din nou \(nu se dublează\)/)
    expect(trimiteri).toHaveLength(2)
    expect(trimiteri[1].qr_cerere_id).toBe(k)
    expect(p.text()).toMatch(/DEJA_T/)
    expect(marcaj(storage)).toBeNull()
  })

  it('date schimbate după un rezultat necunoscut = blocarea de până acum (cele două butoane); aceleași date din nou = „Trimite din nou”', async () => {
    const storage = storageFals()
    const p = await monteaza(['retea', DEJA], { storage })
    await formular_rompetrol(p, '40')
    await p.apasa(/Trimite alimentarea/)
    const k = trimiteri[0].qr_cerere_id
    await p.scrie('input[placeholder="0"]', '45')
    expect(p.buton(/Verifică întâi dacă s-a înregistrat/).disabled).toBe(true)
    expect(p.text()).toMatch(/Datele de acum diferă de cele trimise atunci/)
    expect(p.buton(/S-A înregistrat \(golește formularul\)/)).toBeTruthy()
    expect([...p.d.querySelectorAll('label')].some(l => /Am verificat, nu s-a înregistrat/.test(l.textContent))).toBe(true)
    await p.apasa(/Verifică întâi dacă s-a înregistrat/)                                    // dezactivat: nimic
    expect(trimiteri).toHaveLength(1)
    // altă sursă / alt mod pe același utilaj: tot blocat (amprenta diferă)
    await p.apasa(/← Înapoi/); await p.apasa(/← Înapoi/)
    await p.apasa(/Alte Stații/); await p.apasa(/Doar acest utilaj/)
    await p.scrie('input[placeholder="ex: 3450"]', '1100'); await p.scrie('input[placeholder="0"]', '40')
    expect(p.buton(/Verifică întâi dacă s-a înregistrat/).disabled).toBe(true)
    // înapoi la exact aceleași date → „Trimite din nou”, aceeași cheie
    await p.apasa(/← Înapoi/); await p.apasa(/← Înapoi/)
    await p.apasa(/Rompetrol \(CARD GAZPET\)/); await p.apasa(/Doar acest utilaj/)
    await p.scrie('input[placeholder="ex: 3450"]', '1100'); await p.scrie('input[placeholder="0"]', '40')
    await p.apasa(/Trimite din nou \(nu se dublează\)/)
    expect(trimiteri).toHaveLength(2)
    expect(trimiteri[1].qr_cerere_id).toBe(k)
  })

  it('bifa „nu s-a înregistrat” pe date schimbate = decizia omului: marcajul ridicat, trimiterea următoare are cheie NOUĂ', async () => {
    const storage = storageFals()
    const p = await monteaza(['retea'], { storage })
    await formular_rompetrol(p, '40')
    await p.apasa(/Trimite alimentarea/)
    const k = trimiteri[0].qr_cerere_id
    await p.scrie('input[placeholder="0"]', '45')
    await bifeaza(p)
    expect(storage._m.size).toBe(0)
    await p.apasa(/Trimite alimentarea/)
    expect(trimiteri).toHaveLength(2)
    expect(trimiteri[1].qr_cerere_id).toMatch(RE_UUID)
    expect(trimiteri[1].qr_cerere_id).not.toBe(k)
  })

  it('CERERE_ALTA = mesaj clar, nimic retrimis automat; trimiterea blocată (și după reîncărcare) până la decizia omului', async () => {
    const storage = storageFals()
    const p = await monteaza(['retea', ALTA], { storage })
    await formular_rompetrol(p, '40')
    await p.apasa(/Trimite alimentarea/)
    await p.apasa(/Trimite din nou \(nu se dublează\)/)
    expect(trimiteri).toHaveLength(2)
    expect(p.text()).toMatch(/\(40 L, Rompetrol\): e deja înregistrată cu alte date\./)
    expect(p.text()).toMatch(/Trimiterea aceasta e deja înregistrată pe server, cu alte date\. Nimic nou nu s-a trimis\./)
    expect(p.buton(/Trimite din nou/)).toBeFalsy()
    expect(p.buton(/Verifică întâi dacă s-a înregistrat/).disabled).toBe(true)
    expect(marcaj(storage)).toMatchObject({ cerereAlta: true, litri: 40 })
    expect('cheie' in marcaj(storage)).toBe(false)
    curata.forEach(f => f()); curata = []
    const q = await monteaza([], { storage })
    expect(q.text()).toMatch(/e deja înregistrată cu alte date\. Verifică înainte să trimiți alta/)
    await formular_rompetrol(q, '40')
    expect(q.buton(/Verifică întâi dacă s-a înregistrat/).disabled).toBe(true)
    expect(trimiteri).toHaveLength(2)
  })

  it('refuz sigur la PRIMA trimitere = marcajul ridicat (nimic nescris sub cheie); corectarea pleacă cu cheie nouă', async () => {
    const storage = storageFals()
    const p = await monteaza([{ status: 400, corp: { error: 'REFUZ_T' } }, { status: 200, corp: { success: true, alimentare_id: 9, message: 'OK_CORECT' } }], { storage })
    await formular_rompetrol(p, '40')
    await p.apasa(/Trimite alimentarea/)
    expect(p.text()).toMatch(/REFUZ_T/)
    expect(storage._m.size).toBe(0)
    expect(p.text()).not.toMatch(/nu știu dacă s-a înregistrat/)
    await p.scrie('input[placeholder="0"]', '35')
    await p.apasa(/Trimite alimentarea/)
    expect(trimiteri[1].qr_cerere_id).not.toBe(trimiteri[0].qr_cerere_id)
    expect(p.text()).toMatch(/OK_CORECT/)
  })

  it('refuz la RETRIMITERE (după un necunoscut) = cheia rămâne: prima trimitere poate fi încă pe drum; mesajul se vede, următoarea apăsare = aceeași cheie', async () => {
    const storage = storageFals()
    const p = await monteaza(['retea', { status: 429, corp: { error: 'LIMITA_T' } }, DEJA], { storage })
    await formular_rompetrol(p, '40')
    await p.apasa(/Trimite alimentarea/)
    const k = trimiteri[0].qr_cerere_id
    await p.apasa(/Trimite din nou \(nu se dublează\)/)
    expect(p.text()).toMatch(/LIMITA_T/)
    expect(marcaj(storage)).toMatchObject({ cheie: k, nesigur: true })
    await p.apasa(/Trimite din nou \(nu se dublează\)/)
    expect(trimiteri.map(t => t.qr_cerere_id)).toEqual([k, k, k])
    expect(p.text()).toMatch(/DEJA_T/)
  })

  it('„continui un bon” (Alte stații, cod): cheia + bonul; necunoscut → aceeași cheie cu același bon', async () => {
    const storage = storageFals()
    const p = await monteaza([{ status: 503, corp: { error: 'x', necunoscut: true } }, DEJA], { storage })
    await pana_la_sursa(p)
    await p.apasa(/Alte Stații/)
    await p.apasa(/Bon comun — continui un bon/)
    await p.apasa(/Introdu cod manual/)
    await p.scrie('input[type="tel"]', '4321')
    await p.apasa(/Verifică bonul/)
    await p.apasa(/^Continuă →$/)
    await p.scrie('input[placeholder="ex: 3450"]', '1101')
    await p.scrie('input[placeholder="0"]', '20')
    await p.apasa(/Trimite alimentarea/)
    const k = trimiteri[0].qr_cerere_id
    expect(trimiteri[0]).toMatchObject({ qr_sursa: 'benzinarie', bon_mode: 'leaga_bon', bon_comun_id: 77, bon_cod: '4321' })
    expect(k).toMatch(RE_UUID)
    await p.apasa(/Trimite din nou \(nu se dublează\)/)
    expect(trimiteri[1]).toMatchObject({ qr_cerere_id: k, bon_comun_id: 77, bon_cod: '4321', cantitate_litri: 20 })
    expect(p.text()).toMatch(/DEJA_T/)
  })

  it('marcaj vechi (fără cheie, pagina de dinainte) = blocarea de până acum, și pe „Doar acest utilaj” cu aceleași date', async () => {
    const storage = storageFals()
    storage.setItem(MARCAJ, JSON.stringify({ la: Date.now(), sursa: 'rompetrol', litri: 40 }))
    const p = await monteaza([], { storage })
    await formular_rompetrol(p, '40')
    expect(p.buton(/Trimite din nou/)).toBeFalsy()
    expect(p.buton(/Verifică întâi dacă s-a înregistrat/).disabled).toBe(true)
    expect(p.text()).toMatch(/poate înregistra alimentarea de două ori/)
    expect(trimiteri).toHaveLength(0)
  })

  it('telefon fără localStorage: cu cheia, „Trimite din nou” merge în pagină (aceeași cheie) și e spus că după reîncărcare nu se mai vede', async () => {
    const storage = { ...storageFals(), getItem: () => null, setItem: () => { throw new Error('QuotaExceededError') } }
    const p = await monteaza(['retea', DEJA], { storage })
    await formular_rompetrol(p, '40')
    await p.apasa(/Trimite alimentarea/)
    expect(p.text()).toMatch(/Telefonul nu poate păstra acest avertisment: dacă reîncarci pagina, nu-l mai vezi\. Trimite din nou de aici/)
    await p.apasa(/Trimite din nou \(nu se dublează\)/)
    expect(trimiteri[1].qr_cerere_id).toBe(trimiteri[0].qr_cerere_id)
    expect(p.text()).toMatch(/DEJA_T/)
  })
})

// ── r2 (review #1555 r1): două file pe același telefon, răspunsul întârziat, bonul închis după reîncărcare, amprenta ca serverul ─────────────
// Rompetrol „Doar acest utilaj” cu orele date (900 h < ultima valoare 1000 h = avertisment → confirmarea citirii de bord)
async function formular_rompetrol_ore(p, litri, ore) {
  await pana_la_sursa(p)
  await p.apasa(/Rompetrol \(CARD GAZPET\)/)
  await p.apasa(/Doar acest utilaj/)
  await p.scrie('input[placeholder="ex: 3450"]', ore)
  await p.scrie('input[placeholder="0"]', litri)
}
// „continui un bon” prin cod (bonul 77 / „4321” din răspunsul implicit) → formularul gata de trimis
async function formular_bon_cod(p, litri, sursa = /Alte Stații/) {
  await pana_la_sursa(p)
  await p.apasa(sursa)
  await p.apasa(/Bon comun — continui un bon/)
  await p.apasa(/Introdu cod manual/)
  await p.scrie('input[type="tel"]', '4321')
  await p.apasa(/Verifică bonul/)
  await p.apasa(/^Continuă →$/)
  await p.scrie('input[placeholder="ex: 3450"]', '1101')
  await p.scrie('input[placeholder="0"]', litri)
}
const URMA = 'qr_alim_confirmat|101'

dom('pagina QR — cheia cererii, r2 (două file, răspuns întârziat, bon închis)', () => {
  it('P1: altă filă trimite aceeași alimentare cât omul confirmă citirea de bord → după confirmare se folosește CHEIA EI (nu o cheie nouă)', async () => {
    const storage = storageFals()
    // fila B: aceleași date, cererea ei e pe drum → marcajul ei (scris de pagina reală) e luat de pe telefon
    const b = await monteaza(['tine'], { storage })
    await formular_rompetrol_ore(b, '40', '900')
    await b.apasa(/Trimite alimentarea/)
    const kB = trimiteri[0].qr_cerere_id
    const mkB = storage.getItem(MARCAJ)
    expect(JSON.parse(mkB)).toMatchObject({ cheie: kB })
    curata.forEach(f => f()); curata = []
    storage.removeItem(MARCAJ)                                   // fila A deschide formularul ÎNAINTE ca B să trimită
    const a = await monteaza([DEJA], { storage })
    await formular_rompetrol_ore(a, '40', '900')
    expect(a.buton(/Trimite alimentarea/)).toBeTruthy()          // A nu vede încă nimic
    let intrebari = 0
    a.setConfirm(() => { intrebari++; storage.setItem(MARCAJ, mkB); return true })   // B trimite cât A e în confirmare
    await a.apasa(/Trimite alimentarea/)
    expect(intrebari).toBe(1)
    expect(trimiteri).toHaveLength(2)
    expect(trimiteri[1].qr_cerere_id).toBe(kB)                   // aceeași alimentare = aceeași cheie (serverul răspunde „deja”)
    expect(a.text()).toMatch(/DEJA_T/)
  })

  // r3 (jak r2 P1): B a trimis ȘI a primit succesul cât A aștepta → marcajul e ridicat, rămâne doar urma confirmării
  async function dupaSuccesulLuiB(raspunsuriA) {
    const storage = storageFals()
    const b = await monteaza([DEJA], { storage })
    await formular_rompetrol_ore(b, '40', '900')
    await b.apasa(/Trimite alimentarea/)
    expect(b.text()).toMatch(/DEJA_T/)
    const urmaB = storage.getItem(URMA)
    expect(storage.getItem(MARCAJ)).toBeNull()
    curata.forEach(f => f()); curata = []
    storage.removeItem(URMA)                                     // A deschide formularul înainte ca B să trimită
    const a = await monteaza(raspunsuriA, { storage })
    await formular_rompetrol_ore(a, '40', '900')
    return { a, storage, urmaB }
  }
  it('r3 P1: altă filă trimite aceeași alimentare și primește SUCCESUL cât omul confirmă bordul → întrebare; „nu” = nimic trimis', async () => {
    const { a, storage, urmaB } = await dupaSuccesulLuiB([])
    const intrebari = []
    a.setConfirm(t => { intrebari.push(t); if (intrebari.length === 1) { storage.setItem(URMA, urmaB); return true } return false })
    await a.apasa(/Trimite alimentarea/)
    expect(intrebari).toHaveLength(2)
    expect(intrebari[1]).toMatch(/exact aceleași date \(40 L\) s-a înregistrat de pe acest telefon la \d\d:\d\d/)
    expect(trimiteri).toHaveLength(1)                            // doar cererea lui B
    expect(storage.getItem(MARCAJ)).toBeNull()                   // niciun marcaj fals
    expect(a.text()).toMatch(/Nu s-a trimis nimic acum: alimentarea de 40 L e deja înregistrată/)
    expect(a.buton(/Trimite/).disabled).toBe(false)              // omul nu rămâne blocat
  })

  it('r3 P1: „da, e altă alimentare” → pleacă o singură dată, cu cheie nouă', async () => {
    const { a, storage, urmaB } = await dupaSuccesulLuiB([DEJA])
    let n = 0
    a.setConfirm(() => { n++; if (n === 1) storage.setItem(URMA, urmaB); return true })
    await a.apasa(/Trimite alimentarea/)
    expect(n).toBe(2)
    expect(trimiteri).toHaveLength(2)
    expect(trimiteri[1].qr_cerere_id).not.toBe(trimiteri[0].qr_cerere_id)
  })

  it('P1: altă filă trimite ALTE date cât omul confirmă → după confirmare blocarea (nimic trimis), cu marcajul ei pe ecran', async () => {
    const storage = storageFals()
    const b = await monteaza(['tine'], { storage })
    await formular_rompetrol_ore(b, '35', '900')
    await b.apasa(/Trimite alimentarea/)
    const mkB = storage.getItem(MARCAJ)
    curata.forEach(f => f()); curata = []
    storage.removeItem(MARCAJ)
    const a = await monteaza([], { storage })
    await formular_rompetrol_ore(a, '40', '900')
    a.setConfirm(() => { storage.setItem(MARCAJ, mkB); return true })
    await a.apasa(/Trimite alimentarea/)
    expect(trimiteri).toHaveLength(1)                            // doar cererea lui B
    expect(a.text()).toMatch(/\(35 L, Rompetrol\): nu știu dacă s-a înregistrat/)
    expect(a.buton(/Verifică întâi dacă s-a înregistrat/).disabled).toBe(true)
    expect(marcaj(storage)).toEqual(JSON.parse(mkB))              // marcajul lui B neatins
  })

  it('P1: cu navigator.locks, decizia + scrierea marcajului rulează sub lacătul cheii utilajului, înaintea cererii', async () => {
    const storage = storageFals()
    const a = await monteaza([DEJA], { storage })
    const ordine = []
    // pagina folosește navigator-ul global (în Node 24: Web Locks real); aici unul care notează ordinea
    const navVechi = Object.getOwnPropertyDescriptor(globalThis, 'navigator')
    Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { locks: { request: async (nume, cb) => {
      ordine.push(`lacat:${nume}`); const r = cb(); ordine.push(`marcaj:${storage.getItem(MARCAJ) ? 'scris' : 'lipsa'}`); return r } } } })
    curata.push(() => Object.defineProperty(globalThis, 'navigator', navVechi))
    const fetchVechi = globalThis.fetch
    globalThis.fetch = vi.fn(async (url, opt) => { if (String(url).includes('/qr-alimentare-submit')) ordine.push('cerere'); return fetchVechi(url, opt) })
    await formular_rompetrol(a, '40')
    await a.apasa(/Trimite alimentarea/)
    expect(ordine).toEqual(['lacat:qr_alim_cheie|101', 'marcaj:scris', 'cerere'])
    expect(a.text()).toMatch(/DEJA_T/)
  })

  it('P2: răspunsul întârziat (necunoscut) după ce ALTĂ filă a confirmat cheia → marcajul NU reînvie; ecranul spune „înregistrată”, nu „nu știu”', async () => {
    const storage = storageFals()
    const a = await monteaza(['tine'], { storage })
    await formular_rompetrol(a, '40')
    await a.apasa(/Trimite alimentarea/)
    const k = trimiteri[0].qr_cerere_id
    // fila B a retrimis cheia și a primit succesul: urma cheii confirmate + marcajul ridicat (ce face pagina la succes)
    storage.setItem(URMA, JSON.stringify([{ cheie: k, la: Date.now(), alimentare_id: 555 }]))
    storage.removeItem(MARCAJ)
    await a.elibereaza(0, { status: 500, corp: { error: 'x', necunoscut: true } })
    expect(marcaj(storage)).toBeNull()
    expect(a.text()).toMatch(/e înregistrată — confirmarea a venit pe alt ecran deschis pe acest telefon\. Nu s-a dublat\./)
    expect(a.text()).toMatch(/Ref: #555/)
    expect(a.text()).not.toMatch(/nu știu dacă s-a înregistrat/)
  })

  it('P2: răspunsul întârziat nu suprascrie marcajul ALTEI alimentări (altă cheie), nici nu reînvie unul ridicat fără confirmare', async () => {
    const storage = storageFals()
    const a = await monteaza(['tine', 'tine'], { storage })
    await formular_rompetrol(a, '40')
    await a.apasa(/Trimite alimentarea/)
    const k = trimiteri[0].qr_cerere_id
    const altul = { la: Date.now(), sursa: 'rompetrol', litri: 70, cheie: '00000000-0000-4000-8000-000000000003', amprenta: 'ALTA_AMPRENTA', nesigur: false, token: 'tB' }
    storage.setItem(MARCAJ, JSON.stringify(altul))               // altă filă a pornit între timp altă alimentare
    await a.elibereaza(0, { status: 503, corp: { error: 'x', necunoscut: true } })
    expect(marcaj(storage)).toEqual(altul)
    expect(a.text()).toMatch(/\(40 L, Rompetrol\): nu știu dacă s-a înregistrat/)   // pagina A spune ce știe despre trimiterea EI
    expect(a.text()).toMatch(/Telefonul nu poate păstra acest avertisment/)
    // ridicat de om pe altă filă (fără confirmarea cheii): rezultatul întârziat nu-l reînvie
    storage.removeItem(MARCAJ)
    await a.apasa(/Trimite din nou \(nu se dublează\)/)          // aceeași cheie (starea paginii), marcaj nou scris înaintea cererii
    expect(trimiteri[1].qr_cerere_id).toBe(k)
    storage.removeItem(MARCAJ)
    await a.elibereaza(1, { status: 502, corp: null })
    expect(marcaj(storage)).toBeNull()
  })

  it('P2: CERERE_ALTA întârziat nu suprascrie marcajul altei alimentări', async () => {
    const storage = storageFals()
    const a = await monteaza(['tine'], { storage })
    await formular_rompetrol(a, '40')
    await a.apasa(/Trimite alimentarea/)
    const altul = { la: Date.now(), sursa: 'rompetrol', litri: 70, cheie: '00000000-0000-4000-8000-000000000003', amprenta: 'ALTA_AMPRENTA', nesigur: false, token: 'tB' }
    storage.setItem(MARCAJ, JSON.stringify(altul))
    await a.elibereaza(0, ALTA)
    expect(marcaj(storage)).toEqual(altul)
    expect(a.text()).toMatch(/e deja înregistrată cu alte date\./)
  })

  it('P3: amprenta ca serverul — bonul rămas în pagină la „Doar acest utilaj” nu contează: după reîncărcare, aceleași date = „Trimite din nou”', async () => {
    const storage = storageFals()
    const p = await monteaza(['retea'], { storage })
    await formular_bon_cod(p, '40', /Rompetrol \(CARD GAZPET\)/)
    await p.apasa(/← Înapoi/)                                   // înapoi la felul bonului: „Doar acest utilaj” (bonul verificat rămâne în pagină)
    await p.apasa(/Doar acest utilaj/)
    await p.scrie('input[placeholder="ex: 3450"]', '1100')
    await p.scrie('input[placeholder="0"]', '40')
    await p.apasa(/Trimite alimentarea/)
    const k = trimiteri[0].qr_cerere_id
    expect(trimiteri[0]).toMatchObject({ bon_mode: 'individual', bon_comun_id: 77 })   // serverul îl ignoră la „individual”
    curata.forEach(f => f()); curata = []
    const q = await monteaza([DEJA], { storage })
    await formular_rompetrol(q, '40')                               // refăcut fără bon
    expect(!!q.buton(/Verifică întâi dacă s-a înregistrat/), 'blocat deși datele sunt aceleași pentru server').toBe(false)
    await q.apasa(/Trimite din nou \(nu se dublează\)/)
    expect(trimiteri[1].qr_cerere_id).toBe(k)
  })

  it('pct. 3: trimitere nesigură pe un bon comun → reîncărcare → bonul închis nu mai apare: omul vede DE LA ÎNCEPUT ambele decizii, cu text clar', async () => {
    const storage = storageFals()
    const p = await monteaza(['retea'], { storage })
    await formular_bon_cod(p, '20')
    await p.apasa(/Trimite alimentarea/)
    const mk = marcaj(storage)
    curata.forEach(f => f()); curata = []
    // reîncărcare: bonul s-a închis (chiar cu această alimentare) → nu mai apare la „continui un bon”
    lookupBon = async corp => (corp.cod ? { status: 404, corp: { error: 'Bon inexistent sau închis. Verifică codul.' } } : { status: 200, corp: { bonuri: [] } })
    const q = await monteaza([], { storage })
    const t = q.text()
    expect(t).toMatch(/\(20 L\) pe bonul comun 4321: nu știu dacă s-a înregistrat\./)
    expect(t).toMatch(/Dacă bonul NU mai apare \(s-a închis — de obicei chiar cu această alimentare\), verifică lista de mai jos sau întreabă la birou și alege:/)
    expect(q.d.querySelector('[data-bon-necunoscut="1"]')).toBeTruthy()
    expect(q.buton(/Arată ultimele alimentări ale utilajului/)).toBeTruthy()
    expect([...q.d.querySelectorAll('label')].some(l => /Am verificat, nu s-a înregistrat/.test(l.textContent))).toBe(true)
    expect(q.buton(/Am verificat, S-A înregistrat \(golește formularul\)/)).toBeTruthy()
    expect(mk).toMatchObject({ peBon: true, bonCod: '4321', cheie: trimiteri[0].qr_cerere_id })   // marcajul scris înaintea trimiterii ține bonul
    // „S-A înregistrat” = marcajul ridicat, pagina de la început, nimic trimis
    await q.apasa(/Am verificat, S-A înregistrat \(golește formularul\)/)
    expect(marcaj(storage)).toBeNull()
    expect(trimiteri).toHaveLength(1)
    expect(q.buton(/Alimentare nouă/)).toBeTruthy()
    // a doua variantă: „nu s-a înregistrat” (bifa) = marcajul ridicat, se poate trimite din nou (cheie nouă)
    curata.forEach(f => f()); curata = []
    storage.setItem(MARCAJ, JSON.stringify({ la: Date.now(), sursa: 'benzinarie', litri: 20, cheie: trimiteri[0].qr_cerere_id, amprenta: 'x', nesigur: true, token: 't', peBon: true, bonCod: '4321' }))
    const r = await monteaza([], { storage })
    await bifeaza(r)
    expect(marcaj(storage)).toBeNull()
    expect(r.text()).not.toMatch(/nu știu dacă s-a înregistrat/)
  })
})

// ── Tronsonul (08.12.2026): câmpul apare doar la șantierele cu >= 2 tronsoane; propus = ultim; „Nu știu”; refuzul serverului ──
const LISTA = [{ id: 11, cod: 'T1', denumire: 'Prunișor' }, { id: 12, cod: 'T2', denumire: 'Jupa' }]
const cuTronsoane = (t4, t6) => ({
  ...INFO,
  santiere: INFO.santiere.map(s => s.id === 4 ? { ...s, tronsoane: t4 } : s.id === 6 ? { ...s, tronsoane: t6 } : s),
})
const SEL = 'select[aria-label="Tronson"]'
async function pana_la_santier(p) {
  await p.apasa(/Alimentare nouă/)
  await p.scrie('input[type="tel"]', '1234')
  await p.apasa(/^Continuă →$/)
}
async function rezervor_si_trimite(p, { ore = '1100', litri = '100' } = {}) {
  await p.apasa(/Rezervor șantier — REZ_T_1/)
  await p.scrie('input[placeholder="ex: 3450"]', ore)
  await p.scrie('input[placeholder="0"]', litri)
  await p.apasa(/Trimite alimentarea/)
}

dom('pagina QR — tronsonul', () => {
  it('șantier cu tronsoane: propus ultimul tronson al utilajului; trimis tronson_id; antetul arată tronsonul', async () => {
    const p = await monteaza([], { info: cuTronsoane({ stare: 'lista', lista: LISTA, ultim: 12 }, { stare: 'fara' }) })
    await pana_la_santier(p)
    expect(p.d.querySelector(SEL).value).toBe('12')
    expect([...p.d.querySelectorAll(`${SEL} option`)].map(o => o.textContent)).toEqual(['— alege tronsonul —', 'T1 — Prunișor', 'T2 — Jupa', 'Nu știu'])
    await p.apasa(/— Continuă →$/)
    expect(p.text()).toMatch(/LOT T1 · 🧭 T2 — Jupa/)
    await rezervor_si_trimite(p)
    expect(trimiteri[0]).toMatchObject({ qr_sursa: 'oscar', site_id: 4, tronson_id: 12, tronson_nu_stiu: false })
  })

  it('fără „ultim”: nimic propus, Continuă blocat până la o alegere; „Nu știu” nu blochează și se trimite ca atare', async () => {
    const p = await monteaza([], { info: cuTronsoane({ stare: 'lista', lista: LISTA, ultim: null }, { stare: 'fara' }) })
    await pana_la_santier(p)
    expect(p.d.querySelector(SEL).value).toBe('')
    const b = p.buton(/Alege tronsonul/)
    expect(b && b.disabled).toBe(true)
    await p.alege(SEL, 'nu_stiu')
    await p.apasa(/— Continuă →$/)
    await rezervor_si_trimite(p)
    expect(trimiteri[0]).toMatchObject({ tronson_id: null, tronson_nu_stiu: true })
  })

  it('șantier fără tronsoane: câmpul nu apare, nimic trimis; schimbarea șantierului repropune tronsonul noului șantier', async () => {
    const p = await monteaza([{ status: 200, corp: { success: true, alimentare_id: 7, message: 'OK_R' } }],
      { info: cuTronsoane({ stare: 'lista', lista: LISTA, ultim: 11 }, { stare: 'fara' }) })
    await pana_la_santier(p)
    await p.alege(SEL, '12')
    await p.apasa(/LOT T2/)
    expect(p.d.querySelector(SEL)).toBe(null)
    await p.apasa(/LOT T1/)
    expect(p.d.querySelector(SEL).value).toBe('11')   // propunerea șantierului, nu alegerea de dinainte
    await p.apasa(/LOT T2/)
    await p.apasa(/— Continuă →$/)
    await p.apasa(/Rompetrol \(CARD GAZPET\)/)
    await p.apasa(/Doar acest utilaj/)
    await p.scrie('input[placeholder="ex: 3450"]', '1100')
    await p.scrie('input[placeholder="0"]', '50')
    await p.apasa(/Trimite alimentarea/)
    expect(trimiteri[0]).toMatchObject({ qr_sursa: 'rompetrol', site_id: 6, tronson_id: null, tronson_nu_stiu: false })
  })

  it('r2 (Jakarinos r1): avertismentul citirii de bord cere în continuare confirmarea — anulat = nimic trimis, cu sau fără tronson', async () => {
    for (const info of [INFO, cuTronsoane({ stare: 'lista', lista: LISTA, ultim: 12 }, { stare: 'fara' })]) {
      const p = await monteaza([], { info })
      const intrebari = []
      p.setConfirm(t => { intrebari.push(t); return false })
      await pana_la_santier(p)
      await p.apasa(/— Continuă →$/)
      await rezervor_si_trimite(p, { ore: '900' })   // sub ultima valoare (1000 h) = avertisment
      expect(intrebari.length).toBe(1)
      expect(intrebari[0]).toMatch(/mai puțin decât ultima valoare/)
      expect(trimiteri).toHaveLength(0)
      p.setConfirm(() => true)
      await p.apasa(/Trimite alimentarea/)
      expect(trimiteri).toHaveLength(1)
      trimiteri = []
    }
  })

  it('lista necunoscută (citirea a picat): notă vizibilă, trimiterea merge fără tronson', async () => {
    const p = await monteaza([], { info: cuTronsoane({ stare: 'necunoscut' }, { stare: 'fara' }) })
    await pana_la_santier(p)
    expect(p.d.querySelector(SEL)).toBe(null)
    expect(p.text()).toMatch(/Lista tronsoanelor nu s-a putut încărca — trimiți fără tronson/)
    await p.apasa(/— Continuă →$/)
    await rezervor_si_trimite(p)
    expect(trimiteri[0]).toMatchObject({ tronson_id: null, tronson_nu_stiu: false })
  })

  it('TRONSON_INVALID la rezervor: mesaj, lista recitită, alegerea golită; după o nouă alegere cheie NOUĂ (refuzul era sigur)', async () => {
    const lista2 = [LISTA[0], { id: 13, cod: 'T3', denumire: 'Nou' }]
    const p = await monteaza([{ status: 409, corp: { error: 'Tronson invalid', cod: 'TRONSON_INVALID' } }],
      { info: n => cuTronsoane({ stare: 'lista', lista: n === 1 ? LISTA : lista2, ultim: n === 1 ? 12 : 11 }, { stare: 'fara' }) })
    await pana_la_santier(p)
    await p.apasa(/— Continuă →$/)
    await rezervor_si_trimite(p)
    expect(p.nrInfo()).toBe(2)
    expect(p.text()).toMatch(/Tronsonul ales nu mai aparține șantierului/)
    expect(p.d.querySelector(SEL).value).toBe('')
    expect([...p.d.querySelectorAll(`${SEL} option`)].map(o => o.value)).toEqual(['', '11', '13', 'nu_stiu'])
    await p.alege(SEL, '13')
    await p.apasa(/— Continuă →$/)
    await p.apasa(/Rezervor șantier — REZ_T_1/)
    await p.apasa(/Trimite alimentarea/)
    expect(trimiteri).toHaveLength(2)
    expect(trimiteri[1]).toMatchObject({ tronson_id: 13, ore_la_alimentare: 1100, cantitate_litri: 100 })
    expect(trimiteri[1].qr_cerere_id).not.toBe(trimiteri[0].qr_cerere_id)
  })

  it('TRONSON_INVALID la Rompetrol: înapoi la șantier cu mesaj (nu ecranul de eroare)', async () => {
    const p = await monteaza([{ status: 409, corp: { error: 'Tronson invalid', cod: 'TRONSON_INVALID' } }],
      { info: cuTronsoane({ stare: 'lista', lista: LISTA, ultim: 12 }, { stare: 'fara' }) })
    await pana_la_santier(p)
    await p.apasa(/— Continuă →$/)
    await p.apasa(/Rompetrol \(CARD GAZPET\)/)
    await p.apasa(/Doar acest utilaj/)
    await p.scrie('input[placeholder="ex: 3450"]', '1100')
    await p.scrie('input[placeholder="0"]', '50')
    await p.apasa(/Trimite alimentarea/)
    expect(trimiteri[0]).toMatchObject({ qr_sursa: 'rompetrol', tronson_id: 12 })
    expect(p.text()).toMatch(/Tronsonul ales nu mai aparține șantierului/)
    expect(p.d.querySelector(SEL)).toBeTruthy()
  })

  it('după un rezultat necunoscut la rezervor, schimbarea tronsonului păstrează CHEIA (serverul decide: aceeași cheie + alt tronson = CERERE_ALTA)', async () => {
    const p = await monteaza([{ status: 500, corp: { error: 'x', necunoscut: true } }],
      { info: cuTronsoane({ stare: 'lista', lista: LISTA, ultim: 12 }, { stare: 'fara' }) })
    await pana_la_santier(p)
    await p.apasa(/— Continuă →$/)
    await rezervor_si_trimite(p)
    expect(p.text()).toMatch(/nu se dublează/)
    await p.apasa(/← Înapoi/)   // cantitate → sursa
    await p.apasa(/← Înapoi/)   // sursa → șantier
    await p.alege(SEL, '11')
    await p.apasa(/— Continuă →$/)
    await p.apasa(/Rezervor șantier — REZ_T_1/)
    await p.apasa(/Trimite alimentarea/)
    expect(trimiteri).toHaveLength(2)
    expect(trimiteri[1].tronson_id).toBe(11)
    expect(trimiteri[1].qr_cerere_id).toBe(trimiteri[0].qr_cerere_id)
  })

  // Varianta B (decizia owner-ului 08.12.2026): la „bon comun nou” tronsonul nu se trimite; nota scurtă o spune; celelalte moduri neschimbate
  const NOTA_B = 'La bon comun nou, tronsonul nu se trimite din QR — se completează din Logistică.'
  async function bon_comun_nou(p, sursa) {
    await p.apasa(/— Continuă →$/)
    await p.apasa(sursa)
    expect(p.text()).toMatch(/Tronsonul nu se trimite la bon comun nou \(se completează din Logistică\)/)
    await p.apasa(/Bon comun — sunt primul/)
    expect(p.text()).toContain(NOTA_B)
    expect(p.d.querySelector(SEL)).toBe(null)   // câmpul tronson nu apare în formularul bonului
    await p.scrie('input[placeholder="500"]', '500')
    await p.scrie('input[placeholder="ex: 3450"]', '1100')
    await p.scrie('input[placeholder="0"]', '50')
    await p.apasa(/Creează bon \+ trimite/)
  }

  // (Alte stații cere în plus poza bonului; ramura tronsonului e aceeași — tronsonPentruCerere nu depinde de sursă). Câte un test pe alegere:
  // o singură pagină montată pe test.
  for (const [ales, sursa] of [['12', /Rompetrol \(CARD GAZPET\)/], ['nu_stiu', /Rompetrol \(CARD GAZPET\)/]]) {
    it(`varianta B: bon comun NOU pe șantier cu tronsoane (alegerea „${ales}”) — nota vizibilă, cererea NU conține tronson_id / tronson_nu_stiu`, async () => {
      const p = await monteaza([{ status: 200, corp: { success: true, alimentare_id: 8, message: 'OK_BC', bon_mode: 'creeaza_bon', bon_comun_cod: '1111' } }],
        { info: cuTronsoane({ stare: 'lista', lista: LISTA, ultim: 12 }, { stare: 'fara' }) })
      await pana_la_santier(p)
      await p.alege(SEL, ales)
      await bon_comun_nou(p, sursa)
      expect(trimiteri).toHaveLength(1)
      expect(trimiteri[0]).toMatchObject({ bon_mode: 'creeaza_bon', total_litri_bon: 500, cantitate_litri: 50, site_id: 4 })
      expect('tronson_id' in trimiteri[0]).toBe(false)
      expect('tronson_nu_stiu' in trimiteri[0]).toBe(false)
      expect(p.text()).toMatch(/OK_BC/)
    })
  }

  it('varianta B: „Doar acest utilaj” și „continui un bon” trimit tronsonul ca înainte', async () => {
    const p = await monteaza([], { info: cuTronsoane({ stare: 'lista', lista: LISTA, ultim: 12 }, { stare: 'fara' }) })
    await pana_la_santier(p)
    await p.apasa(/— Continuă →$/)
    await p.apasa(/Rompetrol \(CARD GAZPET\)/)
    await p.apasa(/Doar acest utilaj/)
    expect(p.text()).not.toContain(NOTA_B)
    await p.scrie('input[placeholder="ex: 3450"]', '1100')
    await p.scrie('input[placeholder="0"]', '50')
    await p.apasa(/Trimite alimentarea/)
    expect(trimiteri[0]).toMatchObject({ bon_mode: 'individual', tronson_id: 12, tronson_nu_stiu: false })
    await p.apasa(/Altă alimentare/)
    await pana_la_santier(p)
    await p.apasa(/— Continuă →$/)
    await p.apasa(/Alte Stații/)
    await p.apasa(/Bon comun — continui un bon/)
    await p.apasa(/Introdu cod manual/)
    await p.scrie('input[type="tel"]', '4321')
    await p.apasa(/Verifică bonul/)
    await p.apasa(/^Continuă →$/)
    await p.scrie('input[placeholder="ex: 3450"]', '1101')
    await p.scrie('input[placeholder="0"]', '20')
    await p.apasa(/Trimite alimentarea/)
    expect(trimiteri[1]).toMatchObject({ bon_mode: 'leaga_bon', bon_comun_id: 77, tronson_id: 12, tronson_nu_stiu: false })
  })

  // (test separat: o singură pagină montată pe test — două montări în același test lăsau un eveniment jsdom întârziat pe documentul vechi)
  it('varianta B: șantier fără tronsoane = bon comun nou fără notă (ca înainte)', async () => {
    const q = await monteaza([], { info: cuTronsoane({ stare: 'lista', lista: LISTA, ultim: 12 }, { stare: 'fara' }) })
    await pana_la_santier(q)
    await q.apasa(/LOT T2/)
    await q.apasa(/— Continuă →$/)
    await q.apasa(/Rompetrol \(CARD GAZPET\)/)
    expect(q.text()).not.toMatch(/Tronsonul nu se trimite la bon comun nou/)
    await q.apasa(/Bon comun — sunt primul/)
    expect(q.text()).not.toContain(NOTA_B)
    // formularul bonului pune focus pe un câmp: evenimentul jsdom „selectionchange” vine pe un timer; îl lăsăm să ruleze cât pagina e încă
    // montată (altfel sosește după demontare, pe documentul vechi, ca excepție „unknown test”)
    await new Promise(r => setTimeout(r, 20))
  })
})
