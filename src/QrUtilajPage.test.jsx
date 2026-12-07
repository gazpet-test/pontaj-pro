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
afterEach(() => { [...curata].reverse().forEach(f => f()); curata = []; trimiteri = []; vi.restoreAllMocks() })

// raspunsuri = lista răspunsurilor la qr-alimentare-submit, în ordine: { status, corp } | 'retea'
// r9: optiuni.stocare = intrările localStorage cu care pornește fereastra (o „reîncărcare” = fereastră nouă cu aceeași stocare);
// optiuni.faraStocare = localStorage aruncă la acces (navigare privată / blocat)
async function monteaza(raspunsuri = [], optiuni = {}) {
  const j = new JSDOM('<!doctype html><div id="r"></div>', { pretendToBeVisual: true, url: 'https://erp.test/q/101' })
  if (optiuni.faraStocare) {
    Object.defineProperty(j.window, 'localStorage', { configurable: true, get() { throw new j.window.DOMException('blocat', 'SecurityError') } })
  } else {
    j.window.localStorage.clear()
    for (const [k, v] of Object.entries(optiuni.stocare || {})) j.window.localStorage.setItem(k, v)
  }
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
    if (String(url).includes('/qr-utilaj-info')) return { status: 200, json: async () => INFO }
    if (String(url).includes('/qr-alimentare-submit')) {
      trimiteri.push(JSON.parse(opt.body))
      const r = raspunsuri[i++] ?? { status: 200, corp: { success: true, alimentare_id: 555, message: 'OK_T', sofer_nume: 'S', utilaj: 'U', cantitate_litri: 1 } }
      if (r === 'retea') throw new TypeError('Failed to fetch')
      // răspuns ținut „în zbor” până îl eliberează testul (500 = necunoscut)
      if (r === 'amana') return new Promise(res => { amanat.elibereaza = () => res({ status: 500, json: async () => ({ error: 'x', necunoscut: true }) }) })
      if (r === 'tine') return new Promise(res => { amanat.lista.push(rr => res({ status: rr.status, json: async () => rr.corp })) })
      return { status: r.status, json: async () => r.corp }
    }
    if (String(url).includes('/qr-bon-comun-lookup?cod=')) return { status: 200, json: async () => ({ bon: { id: 77, cod_bon: '4321', qr_sursa: 'benzinarie', total_litri: 500, litri_ramasi: 400, nr_utilaje: 1 } }) }
    if (String(url).includes('/qr-bon-comun-lookup')) return { status: 200, json: async () => ({ bonuri: [] }) }
    throw new Error('fetch neașteptat ' + url)
  })
  const { MemoryRouter, Routes, Route, useNavigate } = await import('react-router-dom')
  const { default: QrUtilajPage } = await import('./QrUtilajPage.jsx')
  const { createRoot } = await import('react-dom/client')
  const act = React.act || (await import('react-dom/test-utils')).act
  let root = createRoot(j.window.document.getElementById('r'))
  // alt QR scanat fără demontarea paginii (aceeași rută /q/:id, alt id)
  const nav = { du: null }
  function Navigator() { nav.du = useNavigate(); return null }
  const randeaza = async () => {
    await act(async () => {
      root.render(<MemoryRouter initialEntries={['/q/101']}><Routes><Route path="/q/:id" element={<><Navigator /><QrUtilajPage /></>} /></Routes></MemoryRouter>)
    })
  }
  await randeaza()
  const asteapta = async () => { await act(async () => { for (let k = 0; k < 40; k++) await Promise.resolve() }) }
  await asteapta()
  let montat = true
  const demonteaza = () => { if (montat) { act(() => root.unmount()); montat = false } }
  curata.push(() => { demonteaza(); Object.assign(globalThis, vechi) })
  // r9: remontarea paginii în ACEEAȘI fereastră (navigare în aplicație): instanță nouă a paginii, cererile vechi rămân în zbor
  const remonteaza = async () => { demonteaza(); root = createRoot(j.window.document.getElementById('r')); montat = true; await randeaza(); await asteapta() }
  const stocare = () => Object.fromEntries(Object.keys(j.window.localStorage).map(k => [k, j.window.localStorage.getItem(k)]))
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
  return { d, buton, apasa, scrie, text, mergiLa, incarca102, elibereazaTrimiterea, elibereaza, demonteaza, remonteaza, stocare }
}
// r9: reîncărcarea paginii = pagina veche se închide (JS-ul ei moare), una nouă pornește cu același localStorage
async function reincarca(p, raspunsuri = []) {
  const st = p.stocare()
  p.demonteaza()
  return monteaza(raspunsuri, { stocare: st })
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

  it('Rompetrol bon comun nou și Alte stații cu bonul altuia: fără cheie de cerere, aceleași câmpuri ca înainte', async () => {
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
    expect('qr_cerere_id' in trimiteri[1]).toBe(false)
    expect(p.text()).toMatch(/OK_LB/)
  })

  it('Rompetrol: fără cheie de cerere în trimitere (flux neschimbat)', async () => {
    const p = await monteaza([{ status: 200, corp: { success: true, alimentare_id: 7, message: 'OK_R' } }])
    await pana_la_sursa(p)
    await p.apasa(/Rompetrol \(CARD GAZPET\)/)
    await p.apasa(/Doar acest utilaj/)
    await p.scrie('input[placeholder="ex: 3450"]', '1100')
    await p.scrie('input[placeholder="0"]', '50')
    await p.apasa(/Trimite alimentarea/)
    expect(trimiteri).toHaveLength(1)
    expect(trimiteri[0].qr_sursa).toBe('rompetrol')
    expect('qr_cerere_id' in trimiteri[0]).toBe(false)
    expect(p.text()).toMatch(/OK_R/)
  })
})

// r9 (Jakarinos r8, varianta B): cheile stau pe telefon — după reîncărcare / remontare aceeași alimentare pleacă tot cu cheia ei;
// a doua alimentare doar după „+ Altă alimentare” / „Am mai alimentat o dată”. În localStorage: fără PIN, fără nume, fără poză.
dom('pagina QR — cheile pe telefon după reîncărcare / remontare (r9)', () => {
  const CHEIE_101 = 'gazpet.qr.rezervor.cheie.v1:101'
  const SUCCES_NUME = { status: 200, corp: { success: true, alimentare_id: 801, sofer_nume: 'POPESCU_T', utilaj: 'UT_T_101 MARCA_T', cantitate_litri: 100,
    statie: 'REZ_T_1', bon_mode: 'individual', bon_comun_cod: null, message: '✅ Alimentare 100L din REZ_T_1. Mulțumim, POPESCU_T!' } }

  it('rețea pierdută → reîncărcare → aceleași date → ACELAȘI UUID; pe telefon nu stă PIN-ul', async () => {
    const p = await monteaza(['retea'])
    await formular_rezervor(p, { litri: '100', pin: '7391' })
    await p.apasa(/Trimite alimentarea/)
    expect(p.text()).toMatch(/problemă de conexiune/)
    const k1 = trimiteri[0].qr_cerere_id
    const st = p.stocare()
    expect(Object.keys(st)).toEqual([CHEIE_101])
    expect(JSON.parse(st[CHEIE_101]).cheie).toBe(k1)
    expect(st[CHEIE_101]).not.toMatch(/7391|"pin"/)
    const p2 = await reincarca(p, [SUCCES_NUME])
    await formular_rezervor(p2, { litri: '100', pin: '7391' })
    await p2.apasa(/Trimite alimentarea/)
    expect(trimiteri).toHaveLength(2)
    expect(trimiteri[1].qr_cerere_id).toBe(k1)
    expect(p2.text()).toMatch(/Alimentare înregistrată!/)
  })

  it('cerere în zbor când pagina se reîncarcă → aceleași date: același UUID; și cu alte date tot el (serverul decide, nu o a doua alimentare)', async () => {
    const p = await monteaza(['tine'])
    await formular_rezervor(p, { litri: '100' })
    await p.apasa(/Trimite alimentarea/)                   // răspunsul nu mai vine (pagina se închide)
    const k1 = trimiteri[0].qr_cerere_id
    const p2 = await reincarca(p, [{ status: 500, corp: { error: 'x', necunoscut: true } }, 'tine'])
    await formular_rezervor(p2, { litri: '100' })
    await p2.apasa(/Trimite alimentarea/)
    expect(trimiteri[1].qr_cerere_id).toBe(k1)
    const p3 = await reincarca(p2, ['tine'])
    await formular_rezervor(p3, { litri: '90' })
    await p3.apasa(/Trimite alimentarea/)
    expect(trimiteri).toHaveLength(3)
    expect(trimiteri[2].qr_cerere_id).toBe(k1)
  })

  it('succes → reîncărcare → aceleași (sau alte) date: NIMIC trimis, succesul de dinainte fără nume; doar „+ Altă alimentare” dă cheie nouă', async () => {
    const p = await monteaza([SUCCES_NUME])
    await formular_rezervor(p, { litri: '100' })
    await p.apasa(/Trimite alimentarea/)
    expect(p.text()).toMatch(/Mulțumim, POPESCU_T/)
    const k1 = trimiteri[0].qr_cerere_id
    expect(p.stocare()[CHEIE_101]).not.toMatch(/POPESCU_T|Mulțumim/)
    const p2 = await reincarca(p)
    await formular_rezervor(p2, { litri: '100' })
    await p2.apasa(/Trimite alimentarea/)
    expect(trimiteri).toHaveLength(1)
    expect(p2.text()).toMatch(/Nu s-a trimis nimic nou/)
    expect(p2.text()).toMatch(/Alimentare 100L din REZ_T_1\./)
    expect(p2.text()).toMatch(/Ref: #801/)
    expect(p2.text()).not.toMatch(/POPESCU_T|Șofer:/)
    const p3 = await reincarca(p2)
    await formular_rezervor(p3, { litri: '60' })
    await p3.apasa(/Trimite alimentarea/)
    expect(trimiteri).toHaveLength(1)
    expect(p3.text()).toMatch(/Ref: #801/)
    await p3.apasa(/Altă alimentare/)
    await formular_rezervor(p3, { litri: '60' })
    await p3.apasa(/Trimite alimentarea/)
    expect(trimiteri).toHaveLength(2)
    expect(trimiteri[1].qr_cerere_id).toMatch(RE_UUID)
    expect(trimiteri[1].qr_cerere_id).not.toBe(k1)
  })

  it('remontare (fără reîncărcare) cât cererea e în zbor; succesul ajunge la pagina veche → pagina nouă nu trimite a doua oară', async () => {
    const p = await monteaza(['tine'])
    await formular_rezervor(p, { litri: '100' })
    await p.apasa(/Trimite alimentarea/)
    await p.remonteaza()
    await p.elibereaza(0, { status: 200, corp: { success: true, alimentare_id: 802, message: 'OK_802', cantitate_litri: 100 } })
    await formular_rezervor(p, { litri: '100' })
    await p.apasa(/Trimite alimentarea/)
    expect(trimiteri).toHaveLength(1)
    expect(p.text()).toMatch(/Nu s-a trimis nimic nou/)
    expect(p.text()).toMatch(/Ref: #802/)
  })

  it('CERERE_ALTA → reîncărcare: panoul revine, butonul oprit, nimic trimis; „Am mai alimentat o dată” → abia atunci K2', async () => {
    const p = await monteaza([{ status: 409, corp: { error: 'MSG_ALTA', cod: 'CERERE_ALTA' } }])
    await formular_rezervor(p, { litri: '100' })
    await p.apasa(/Trimite alimentarea/)
    expect(p.text()).toMatch(/Nimic nou trimis|alimentarea de 100 L/)
    const k1 = trimiteri[0].qr_cerere_id
    const p2 = await reincarca(p)
    await formular_rezervor(p2, { litri: '100' })
    await p2.apasa(/Trimite alimentarea/)
    expect(trimiteri).toHaveLength(1)
    expect(p2.text()).toMatch(/Nimic nou trimis/)
    expect(p2.text()).toMatch(/alimentarea de 100 L/)
    expect(p2.buton(/Alege mai sus ce faci/)?.disabled).toBe(true)
    await p2.apasa(/înregistrez ÎNCĂ o alimentare/)
    await p2.apasa(/Trimite alimentarea/)
    expect(trimiteri).toHaveLength(2)
    expect(trimiteri[1].qr_cerere_id).not.toBe(k1)
  })

  it('intrare expirată (peste 12 ore) → cheie nouă; sub 12 ore → tot cheia veche (nimic trimis)', async () => {
    const K = '22222222-2222-4222-8222-222222222222'
    const intrare = ora => JSON.stringify({ v: 1, utilaj: '101', sursa: 'oscar', cheie: K, semnatura: null, inZbor: 0, nesigur: false, incheiata: true,
      rezultat: { success: true, alimentare_id: 803, cantitate_litri: 100 }, mesaj: null, trimise: {}, alte: [], creat: ora, ora })
    const p = await monteaza([], { stocare: { [CHEIE_101]: intrare(Date.now() - 11 * 3600_000) } })
    await formular_rezervor(p, { litri: '100' })
    await p.apasa(/Trimite alimentarea/)
    expect(trimiteri).toHaveLength(0)
    expect(p.text()).toMatch(/Ref: #803/)
    p.demonteaza()
    const p2 = await monteaza([], { stocare: { [CHEIE_101]: intrare(Date.now() - 12 * 3600_000 - 60_000) } })
    await formular_rezervor(p2, { litri: '100' })
    await p2.apasa(/Trimite alimentarea/)
    expect(trimiteri).toHaveLength(1)
    expect(trimiteri[0].qr_cerere_id).toMatch(RE_UUID)
    expect(trimiteri[0].qr_cerere_id).not.toBe(K)
  })

  it('intrare coruptă pe telefon → ignorată (ca înainte), fără erori; trimiterea merge cu cheie nouă', async () => {
    const p = await monteaza([], { stocare: { [CHEIE_101]: '{stricat' } })
    await formular_rezervor(p, { litri: '100' })
    await p.apasa(/Trimite alimentarea/)
    expect(trimiteri).toHaveLength(1)
    expect(trimiteri[0].qr_cerere_id).toMatch(RE_UUID)
    expect(p.text()).toMatch(/Alimentare înregistrată!/)
    expect(JSON.parse(p.stocare()[CHEIE_101]).cheie).toBe(trimiteri[0].qr_cerere_id)
  })

  it('localStorage blocat → pagina merge ca înainte (memoria paginii): retrimiterea după rețea pierdută = aceeași cheie, fără erori', async () => {
    const p = await monteaza(['retea'], { faraStocare: true })
    await formular_rezervor(p, { litri: '100' })
    await p.apasa(/Trimite alimentarea/)
    expect(p.text()).toMatch(/problemă de conexiune/)
    await p.apasa(/Trimite din nou/)
    expect(trimiteri).toHaveLength(2)
    expect(trimiteri[1].qr_cerere_id).toBe(trimiteri[0].qr_cerere_id)
    expect(p.text()).toMatch(/Alimentare înregistrată!/)
  })
})
