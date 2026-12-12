// Test de componentă pentru „Instruiri zilnice” (jsdom + react-dom, client Supabase FALS). jsdom nu e dependență a proiectului: se caută în node_modules sau în
// REDARI_JSDOM_DIR; fără el, suita e SĂRITĂ VIZIBIL (ca la ExecutieGrafic.test.jsx).
import React from 'react'
import { afterEach, describe, it, expect, vi } from 'vitest'
import { createRequire } from 'node:module'
import path from 'node:path'
vi.mock('../lib/supabase.js', () => ({ supabase: null }))
vi.mock('../lib/instruiriZilnice/instruiriPdf.js', () => ({ genereazaPdfInstruiri: async () => new Blob(['pdf']) }))
import InstruiriZilniceTab from './InstruiriZilniceTab.jsx'
import { tabeleFalse } from './tabeleFalse.js'

let JSDOM = null
for (const s of [import.meta.url, process.env.REDARI_JSDOM_DIR && path.join(process.env.REDARI_JSDOM_DIR, 'package.json')].filter(Boolean)) { try { JSDOM = createRequire(s)('jsdom').JSDOM; break } catch { /* următoarea sursă */ } }
const MOTIV = 'SĂRIT: lipsește jsdom (rulează cu REDARI_JSDOM_DIR=<dir cu jsdom instalat>)'
if (!JSDOM) console.warn(`[InstruiriZilniceTab.test] ${MOTIV}`)
const dom = JSDOM ? describe : describe.skip

const AZI = '2026-12-14'   // luni
const PROIECT = { id: 7, nume: 'Lot 1 - Proba', site_id: 4 }
function clientFals({ setari = { proiect_id: 7, instruiri_active: true, cod_transgaz: '29-30-TGN-HSE-DOC-00001', isu_text: 'ISU X', supraveghetor_employee_id: null }, zi = null, erori = {} } = {}) {
  const T = {
    executie_proiecte: { maybe: { id: 7, nume: 'Lot 1 - Proba', site_id: 4, mp_employee_id: 10, sef_santier_employee_id: 11 } },
    instruiri_proiect_setari: { maybe: setari }, instruiri_zi: { maybe: zi }, instruiri_prezenta: [], instruiri_zi_doc: [],
    pontaj_records: [{ employee_id: 1 }, { employee_id: 2 }], executie_tronsoane: [{ cod: 'T1', ordine: 1 }],
    employees: [{ id: 5, name: 'AJUTOR CINCI', functie: '' }, { id: 1, name: 'SUDOR UNU', functie: 'SUDOR' }, { id: 2, name: 'MUNCITOR DOI', functie: 'MUNCITOR' }, { id: 10, name: 'MP N', functie: '' }, { id: 11, name: 'SEF N', functie: '' }],
    executie_alocari_personal: [], logistica_alocari: [], logistica_active: [], logistica_categorii: [],
  }
  const apeluri = []
  return {
    apeluri,
    from: tabeleFalse(T, { erori }).from,
    rpc: async (n, args) => { apeluri.push([n, args]); if (erori[n]) return { data: null, error: erori[n] }; if (n === 'fn_instruiri_zi_deschide') return { data: 99, error: null }; if (n === 'fn_instruiri_rezerva_numere') return { data: [{ tip: 'permis_foc', tronson_cod: 'T1', echipa: null, numar_text: '1' }, { tip: 'pv_instruire', tronson_cod: 'T1', echipa: null, numar_text: '1' }], error: null }; return { data: 1, error: null } },
    storage: { from: () => ({ upload: async () => ({ error: null }), createSignedUrl: async () => ({ data: { signedUrl: 'http://x' }, error: null }) }) },
    auth: { getUser: async () => ({ data: { user: { id: 'u1' } } }) },
  }
}
let curata = []
afterEach(() => { curata.forEach(f => f()); curata = [] })
async function monteaza(client, props = {}) {
  const j = new JSDOM('<!doctype html><div id="r"></div>', { pretendToBeVisual: true })
  const vechi = { window: globalThis.window, document: globalThis.document }
  Object.assign(globalThis, { window: j.window, document: j.window.document })
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  const { createRoot } = await import('react-dom/client')
  const act = React.act || (await import('react-dom/test-utils')).act
  const root = createRoot(j.window.document.getElementById('r'))
  const d = j.window.document
  const asteapta = async () => { await act(async () => { for (let i = 0; i < 40; i++) await Promise.resolve() }) }
  await act(async () => { root.render(<InstruiriZilniceTab proiect={PROIECT} client={client} canEdit azi={AZI} {...props} />) }); await asteapta()
  curata.push(() => { act(() => root.unmount()); Object.assign(globalThis, vechi) })
  const q = s => d.querySelector(`[data-test="${s}"]`)
  const apasa = async el => { await act(async () => { el.dispatchEvent(new j.window.MouseEvent('click', { bubbles: true })) }); await asteapta() }
  // două click-uri în ACELAȘI act (înainte de rerandare): doar gărzile sincrone mai pot opri a doua rulare
  const apasaDublu = async el => { await act(async () => { el.dispatchEvent(new j.window.MouseEvent('click', { bubbles: true })); el.dispatchEvent(new j.window.MouseEvent('click', { bubbles: true })) }); await asteapta() }
  const alege = async (sel, val) => { const set = Object.getOwnPropertyDescriptor(j.window.HTMLSelectElement.prototype, 'value').set; await act(async () => { set.call(sel, val); sel.dispatchEvent(new j.window.Event('change', { bubbles: true })) }); await asteapta() }
  const termina = async () => { for (let i = 0; i < 6; i++) await asteapta() }   // lasă fluxul în curs să se încheie ÎNAINTE de curățare
  return { d, q, apasa, apasaDublu, alege, termina, text: () => d.body.textContent }
}

dom('InstruiriZilniceTab (jsdom + react-dom)', () => {
  it('proiect fără funcția pornită: mesaj, fără tabel', async () => {
    const u = await monteaza(clientFals({ setari: null }))
    expect(u.q('oprit')).not.toBeNull(); expect(u.d.querySelectorAll('[data-test="rand"]').length).toBe(0)
  })
  it('duminică nu se face instruire', async () => {
    const u = await monteaza(clientFals(), { azi: '2026-12-20' })
    expect(u.q('duminica')).not.toBeNull()
  })
  it('lista din pontaj, documentele planificate, blocaj fără tronson, apoi „Confirmă” rulează fluxul în ordine', async () => {
    const c = clientFals(); const u = await monteaza(c)
    expect(u.d.querySelectorAll('[data-test="rand"]').length).toBe(2)
    expect(u.q('sursa').textContent).toMatch(/pontajul zilei/)
    expect(u.q('probleme').textContent).toMatch(/nu au tronson/)
    expect(u.q('confirma').disabled).toBe(true)
    for (const sel of u.d.querySelectorAll('[data-test="tronson"]')) await u.alege(sel, 'T1')
    expect(u.q('probleme')).toBeNull()
    expect(u.q('documente').textContent).toMatch(/Permis foc T1/)    // SUDOR UNU lucrează cu foc
    expect(u.q('documente').textContent).toMatch(/PV instruire T1/)
    expect(u.q('confirma').disabled).toBe(false)
    await u.apasa(u.q('confirma')); await u.termina()
    expect(c.apeluri.map(a => a[0])).toEqual(['fn_instruiri_zi_deschide', 'fn_instruiri_prezenta_seteaza', 'fn_instruiri_doc_seteaza', 'fn_instruiri_rezerva_numere', 'fn_instruiri_confirma_zi'])
    expect(c.apeluri[1][1]).toMatchObject({ p_zi: 99, p_confirma: true })
    expect(u.q('mesaj').textContent).toMatch(/confirmată/)
  })
  it('debifat = nu apare în documente și nu cere tronson', async () => {
    const u = await monteaza(clientFals())
    const boxes = u.d.querySelectorAll('[data-test="rand"] input[type="checkbox"]')
    await u.apasa(boxes[0]); await u.apasa(boxes[1])
    expect(u.q('probleme').textContent).toMatch(/nicio persoană prezentă/)
  })
  it('migrarea lipsă: mesaj propriu (nu listă goală)', async () => {
    const u = await monteaza(clientFals({ erori: { instruiri_proiect_setari: { message: 'relation "instruiri_proiect_setari" does not exist' } } }))
    expect(u.q('eroare').textContent).toMatch(/migrarea 20270223a/)
    expect(u.d.querySelectorAll('[data-test="rand"]').length).toBe(0)
  })
  it('altă eroare de încărcare: se arată textul ei', async () => {
    const u = await monteaza(clientFals({ erori: { employees: { message: 'permission denied' } } }))
    expect(u.q('eroare').textContent).toMatch(/permission denied/)
  })
  it('refuzul unei acțiuni rămâne vizibil după reîncărcare (nu dispare imediat)', async () => {
    const c = clientFals({ erori: { fn_instruiri_prezenta_seteaza: { message: 'dosar inexistent sau fara drept' } } }); const u = await monteaza(c)
    for (const sel of u.d.querySelectorAll('[data-test="tronson"]')) await u.alege(sel, 'T1')
    await u.apasa(u.q('confirma'))
    expect(u.q('eroare').textContent).toMatch(/fara drept/)
    expect(u.d.querySelectorAll('[data-test="rand"]').length).toBe(2)   // lista s-a reîncărcat, eroarea a rămas
  })
  it('dublu-click pe „Confirmă”: o singură rulare', async () => {
    const c = clientFals(); const u = await monteaza(c)
    for (const sel of u.d.querySelectorAll('[data-test="tronson"]')) await u.alege(sel, 'T1')
    await u.apasaDublu(u.q('confirma')); await u.termina()
    expect(c.apeluri.filter(a => a[0] === 'fn_instruiri_rezerva_numere')).toHaveLength(1)
  })
  it('setări: „ajutat de” apare DOAR când rândul are coloana (după migrare) și se salvează cu id; înainte de migrare nu apare', async () => {
    const dupa = clientFals({ setari: { proiect_id: 7, instruiri_active: true, cod_transgaz: 'C', isu_text: 'I', supraveghetor_employee_id: null, ajutor_permis_employee_id: null } })
    const upd = []
    const fromVechi = dupa.from
    dupa.from = t => { const q = fromVechi(t); if (t === 'instruiri_proiect_setari') q.update = v => ({ eq: () => ({ select: () => { upd.push(v); return Promise.resolve({ data: [{ proiect_id: 7 }], error: null }) } }) }); return q }
    const u = await monteaza(dupa)
    await u.apasa(u.q('setari-buton'))
    const sel = u.q('ajutor'); expect(sel).not.toBeNull()
    await u.alege(sel, '5'); await u.apasa(u.q('salveaza-setari'))
    expect(upd[0]).toMatchObject({ ajutor_permis_employee_id: 5, instruiri_active: true })
  })
  it('setări înainte de migrare (rândul fără coloană): nu se arată select-ul „ajutat de”', async () => {
    const u = await monteaza(clientFals())
    await u.apasa(u.q('setari-buton'))
    expect(u.q('ajutor')).toBeNull(); expect(u.q('cod')).not.toBeNull()
  })
  it('dosar confirmat: câmpurile înghețate, PDF și scan disponibile, fără butonul de confirmare', async () => {
    const u = await monteaza(clientFals({ zi: { id: 99, status: 'confirmat', pdf_path: '7/2026-12-14/x.pdf' } }))
    expect(u.q('stare').textContent).toBe('Confirmat')
    expect(u.q('confirma')).toBeNull(); expect(u.q('pdf')).not.toBeNull(); expect(u.q('scan')).not.toBeNull()
    expect([...u.d.querySelectorAll('[data-test="tronson"]')].every(s => s.disabled)).toBe(true)
  })
})
