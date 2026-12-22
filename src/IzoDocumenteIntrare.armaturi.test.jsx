// E3c (migrarea 20270311a, docs/izometrie/E3C_ARMATURI_DESIGN.md): avizul de armături / fitinguri în ecranul REAL „Documente de intrare”.
// Componenta montată cu react-dom în jsdom, cu un client Supabase FALS (fără rețea, date inventate: proiectul 7, depozitul 3). Prinde erorile
// de rulare din calea de randare a șablonului nou și regresia pe țeavă. jsdom nu e dependență a proiectului (ca la
// src/izoAvizArhivaIstorice.test.jsx): se caută în node_modules sau în REDARI_JSDOM_DIR. Fără el, suita e SĂRITĂ VIZIBIL.
import React from 'react'
import { afterAll, beforeEach, describe, it, expect, vi } from 'vitest'
import { createRequire } from 'node:module'
import path from 'node:path'

const st = vi.hoisted(() => ({ tabele: {}, erori: {}, rpc: [], rpcRasp: {} }))
vi.mock('./lib/supabase.js', () => ({ supabase: {
  auth: { getUser: async () => ({ data: { user: { id: 'u' } } }) },
  functions: { invoke: async () => ({ data: null, error: { message: 'nu se cheamă' } }) },
  storage: { from: () => ({ createSignedUrl: async () => ({ data: null, error: { message: 'nu' } }) }) },
  rpc: (nume, args) => { st.rpc.push([nume, args]); const f = st.rpcRasp[nume]; return Promise.resolve(f ? f(args) : { data: null, error: { message: 'neașteptat ' + nume } }) },
  from: tabel => {
    const c = { eq: [], gt: null, in: null, order: null, limit: null, single: false }
    const raspuns = () => {
      if (st.erori[tabel]) return { data: null, error: st.erori[tabel] }
      let rows = (st.tabele[tabel] || []).filter(r => c.eq.every(([k, v]) => String(r[k]) === String(v)))
      if (c.in) rows = rows.filter(r => c.in[1].map(String).includes(String(r[c.in[0]])))
      if (c.gt) rows = rows.filter(r => r[c.gt[0]] > c.gt[1])
      if (c.order) rows = [...rows].sort((a, b) => (a[c.order] > b[c.order] ? 1 : a[c.order] < b[c.order] ? -1 : 0))
      if (c.limit != null) rows = rows.slice(0, c.limit)
      return c.single ? { data: rows[0] ? { ...rows[0] } : null, error: null } : { data: rows.map(r => ({ ...r })), error: null }
    }
    const q = {
      select: () => q, eq: (k, v) => { c.eq.push([k, v]); return q }, gt: (k, v) => { c.gt = [k, v]; return q }, in: (k, v) => { c.in = [k, v]; return q },
      order: k => { c.order = k; return q }, limit: n => { c.limit = n; return q }, maybeSingle: () => { c.single = true; return q },
      then: (res, rej) => Promise.resolve(raspuns()).then(res, rej),
    }
    return q
  },
} }))
vi.mock('./CitesteOricePanel.jsx', () => ({ imageToPdf: vi.fn() }))
import IzoDocumenteIntrare from './IzoDocumenteIntrare.jsx'
import { COLOANE } from './izoDocumenteLogica.js'

let JSDOM = null
const surse = [import.meta.url, process.env.REDARI_JSDOM_DIR && path.join(process.env.REDARI_JSDOM_DIR, 'package.json')].filter(Boolean)
for (const s of surse) { try { JSDOM = createRequire(s)('jsdom').JSDOM; break } catch { /* următoarea sursă */ } }
const MOTIV_SARIT = 'SĂRIT: lipsește jsdom (nu e dependență a proiectului; rulează cu REDARI_JSDOM_DIR=<dir cu jsdom instalat>)'
if (!JSDOM) console.warn(`[IzoDocumenteIntrare.armaturi.test] ${MOTIV_SARIT}`)
const dom = JSDOM ? describe : describe.skip

const COL = c => COLOANE.aviz_armaturi.findIndex(([k]) => k === c)
// magazie_tipuri_material inventat: țeava (nepermisă pe armături), fitingurile INACTIVE, restul permise
const TIPURI_BD = [
  { id: 1, nume: 'Țeavă', cheie: 'teava', um_implicit: 'm', activ: true }, { id: 4, nume: 'Teu', cheie: 'teu', um_implicit: 'buc', activ: true },
  { id: 9, nume: 'Prezoane', cheie: 'prezoane', um_implicit: 'buc', activ: true }, { id: 11, nume: 'Robinet', cheie: 'robinet', um_implicit: 'buc', activ: true },
  { id: 12, nume: 'Fitinguri', cheie: 'fitinguri', um_implicit: 'buc', activ: false },
  { id: 13, nume: 'Îmbinare electroizolantă', cheie: 'imbinare_electroizolanta', um_implicit: 'buc', activ: true },
  { id: 15, nume: 'Consumabil', cheie: 'consumabil', um_implicit: 'kg', activ: true },
]
const DOC = (id, stare, extra = {}) => ({ id, proiect_id: 7, depozit_id: 3, sablon: 'aviz_armaturi', stare, versiune: 1, furnizor: 'FURNIZOR ARM', furnizor_cif: null,
  nr_document: `ARM-${id}`, data_document: '2026-12-20', observatii: null, inlocuieste_document_id: null, motiv_inlocuire: null, avertismente: [], ...extra })
const RAND = (id, doc, nr, extra) => ({ id, document_id: doc, nr_crt: nr, serie: null, sarja: null, lot: null, specificatie: null, dimensiune: null, grad_otel: null,
  standard: null, izolatie: null, diametru_mm: null, perete_mm: null, greutate_kg: null, lungime_doc_mm: null, lungime_masurata_mm: null, cod: null, item: null,
  unghi_doc: null, unghi_masurat: null, cantitate: 1, pachet_nr: null, dimensiuni_cm: null, net_kg: null, brut_kg: null, decizie: 'primit', motiv: null,
  observatie: null, tip_material_id: null, dn: null, clasa: null, actionare: null, bucata_id: null, ...extra })

beforeEach(() => {
  st.erori = {}; st.rpc = []
  st.tabele = {
    izo_documente_intrare: [], executie_proiecte: [{ id: 7, nume: 'Proiect test', cod_intern: 'T7', site_id: 9 }],
    logistica_depozite: [{ id: 3, name: 'Depozit test', cod_3litere: 'DTS', site_id: 9, activ: true }],
    profiles: [{ id: 'u', is_owner: true }], user_module_access: [{ profile_id: 'u', module: 'magazie', access_level: 'admin' }], izo_atribuiri: [],
    magazie_tipuri_material: TIPURI_BD, izo_documente_intrare_randuri: [], izo_documente_scanuri: [], izo_corectii: [],
  }
  st.rpcRasp = { fn_izo_proiecte_protejate: () => ({ data: [{ proiect_id: 7 }], error: null }) }
})
afterAll(() => { delete globalThis.window; delete globalThis.document; delete globalThis.IS_REACT_ACT_ENVIRONMENT })

async function monteaza({ latime = 1280 } = {}) {
  const j = new JSDOM('<!doctype html><div id="r"></div>', { url: 'https://erp.invalid/' })
  Object.defineProperty(j.window, 'innerWidth', { value: latime, configurable: true })
  const confirmari = []
  j.window.confirm = t => { confirmari.push(t); return true }
  Object.assign(globalThis, { window: j.window, document: j.window.document })
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  const { createRoot } = await import('react-dom/client')
  const { act } = await import('react')
  const d = j.window.document
  const root = createRoot(d.getElementById('r'))
  const flush = async () => { await act(async () => { for (let i = 0; i < 60; i++) await Promise.resolve() }) }
  await act(async () => { root.render(<IzoDocumenteIntrare />) })
  await flush()
  return {
    j, d, confirmari, flush, text: () => d.body.textContent,
    butoane: re => [...d.querySelectorAll('button')].filter(b => re.test(b.textContent)),
    click: async el => { await act(async () => { el.dispatchEvent(new j.window.MouseEvent('click', { bubbles: true })) }); await flush() },
    seteaza: async (el, v) => {
      const proto = el.tagName === 'SELECT' ? j.window.HTMLSelectElement.prototype : el.tagName === 'TEXTAREA' ? j.window.HTMLTextAreaElement.prototype : j.window.HTMLInputElement.prototype
      await act(async () => {
        Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, v)
        el.dispatchEvent(new j.window.Event(el.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true }))
      })
      await flush()
    },
    celula: (rand, camp) => d.querySelectorAll(`#izo-rand-${rand} > td`)[COL(camp)].firstElementChild,
    demonteaza: async () => { await act(async () => root.unmount()) },
  }
}

dom('E3c — avizul de armături în ecranul real (componenta montată)', () => {
  it('lista: al treilea buton; editorul nou: fără AI / fișiere / lipire / mod telefon; tipurile permise; validarea și „+ Rând”', async () => {
    const m = await monteaza()
    expect(m.butoane(/Aviz țeavă|Listă de ambalare curbe|Aviz armături \/ fitinguri/).map(b => b.textContent)).toHaveLength(3)
    await m.click(m.butoane(/Aviz armături \/ fitinguri/)[0])
    expect(m.text()).not.toMatch(/Citește documentul cu AI/)
    expect(m.d.querySelectorAll('input[type=file]')).toHaveLength(0)
    expect(m.butoane(/Lipește din Excel/)).toHaveLength(0)
    expect(m.butoane(/Mod telefon/)).toHaveLength(0)
    expect(m.text()).toMatch(/Totaluri din rânduri/)
    const sel = m.celula(0, 'tip_material_id')
    expect(sel.tagName).toBe('SELECT')
    // doar tipurile ACTIVE permise, în ordinea listei din fn_izo_tip_armatura (fără țeavă, fără fitingurile inactive)
    expect([...sel.options].map(o => o.textContent)).toEqual(['— alege tipul —', 'Robinet (buc)', 'Îmbinare electroizolantă (buc)', 'Teu (buc)', 'Prezoane (buc)', 'Consumabil (kg)'])
    expect(m.text()).toMatch(/alege tipul materialului/)
    await m.seteaza(sel, '11')
    await m.seteaza(m.celula(0, 'cantitate'), '1')
    expect(m.text()).toMatch(/seria e obligatorie la Robinet/)
    await m.seteaza(m.celula(0, 'serie'), 'RB-9')
    await m.seteaza(m.celula(0, 'cantitate'), '5')
    expect(m.text()).toMatch(/un rând cu serie = o bucată/)
    expect(m.text()).not.toMatch(/seria e obligatorie la Robinet/)
    await m.click(m.butoane(/^\+ Rând$/)[0])
    expect(m.celula(1, 'tip_material_id').value).toBe('11')
    expect(m.celula(1, 'cantitate').value).toBe('')
    expect(m.text()).toMatch(/\+ 1 rânduri fără cantitate validă/)
    await m.demonteaza()
  })

  it('eroarea la încărcarea tipurilor se vede (nu listă goală) și „Reîncearcă” o repară', async () => {
    st.erori.magazie_tipuri_material = { code: '42501', message: 'permission denied for table magazie_tipuri_material' }
    const m = await monteaza()
    await m.click(m.butoane(/Aviz armături \/ fitinguri/)[0])
    expect(m.text()).toMatch(/Tipurile de material nu s-au putut încărca.*\[42501\] permission denied/)
    expect(m.celula(0, 'tip_material_id').options[0].textContent).toMatch(/tipurile nu s-au încărcat/)
    delete st.erori.magazie_tipuri_material
    await m.click(m.butoane(/Reîncearcă/)[0])
    expect(m.text()).not.toMatch(/Tipurile de material nu s-au putut încărca/)
    expect(m.celula(0, 'tip_material_id').options).toHaveLength(6)
    await m.demonteaza()
  })

  it('pe ecran îngust: armăturile în ecranul complet (nu modul telefon); țeava rămâne în modul telefon, fără armături în lista lui', async () => {
    const m = await monteaza({ latime: 500 })
    await m.click(m.butoane(/Aviz armături \/ fitinguri/)[0])
    expect(m.text()).not.toMatch(/1\. Proiect \/ depozit \/ șablon/)
    expect(m.d.querySelector('#izo-rand-0')).not.toBe(null)
    await m.click(m.butoane(/← Lista/)[0])
    await m.click(m.butoane(/Aviz țeavă/)[0])
    expect(m.text()).toMatch(/1\. Proiect \/ depozit \/ șablon/)
    const sabloane = [...m.d.querySelectorAll('select')].find(s => [...s.options].some(o => o.value === 'lista_ambalare_curbe'))
    expect([...sabloane.options].map(o => o.value)).toEqual(['aviz_teava', 'lista_ambalare_curbe'])
    await m.demonteaza()
  })

  it('draft existent: salvarea trimite cele 21 de chei; verificare → confirmare cu rândurile și cantitatea în mesaj', async () => {
    st.tabele.izo_documente_intrare = [DOC(42, 'draft')]
    st.tabele.izo_documente_intrare_randuri = [RAND(1, 42, 1, { tip_material_id: 11, serie: 'RB-1', dn: 300, clasa: 'PN 100' }),
      RAND(2, 42, 2, { tip_material_id: 9, cantitate: 200 }), RAND(3, 42, 3, { tip_material_id: 4, cantitate: 7, decizie: 'primit_neconform', motiv: 'flanșă lovită' })]
    st.rpcRasp.fn_izo_doc_salveaza = () => ({ data: { document_id: 42, versiune: 1, hash: 'h1' }, error: null })
    st.rpcRasp.fn_izo_doc_verifica = () => ({ data: { document_id: 42, versiune: 1, hash: 'h1', ok: true, blocante: [], avertismente: [] }, error: null })
    st.rpcRasp.fn_izo_doc_confirma = () => ({ data: { document_id: 42, eveniment_id: 5, bucati: [101, 102, 103], avertismente: [], versiune: 2, idempotent: false }, error: null })
    const m = await monteaza()
    expect(m.text()).toMatch(/3 rânduri · cantitate 208/)
    await m.click(m.butoane(/Deschide/)[0])
    expect(m.text()).toMatch(/✓ fără blocante în ecran/)
    await m.click(m.butoane(/Salvează draft/)[0])
    const [, arg] = st.rpc.find(([n]) => n === 'fn_izo_doc_salveaza')
    expect(arg.p_randuri).toHaveLength(3)
    // cheile rândului, scrise independent din lista închisă c_rand a lui fn_izo_doc_salveaza (fără perete / lungimi / unghiuri / pachet)
    expect(Object.keys(arg.p_randuri[0]).sort()).toEqual(['actionare', 'clasa', 'cantitate', 'cod', 'decizie', 'diametru_mm', 'dimensiune', 'dn', 'grad_otel',
      'greutate_kg', 'item', 'izolatie', 'lot', 'motiv', 'nr_crt', 'observatie', 'sarja', 'serie', 'specificatie', 'standard', 'tip_material_id'].sort())
    expect(arg.p_randuri[1]).toMatchObject({ tip_material_id: 9, cantitate: 200, serie: null })
    expect(Object.keys(arg.p_antet).sort()).toEqual(['data_document', 'furnizor', 'furnizor_cif', 'nr_document', 'observatii'])
    await m.click(m.butoane(/Verifică/)[0])
    await m.click(m.butoane(/Confirmă recepția/)[0])
    expect(m.confirmari.at(-1)).toMatch(/disponibile în depozit: 2 rânduri · cantitate 201/)
    expect(m.confirmari.at(-1)).toMatch(/În carantină \(nedisponibile\): 1 rânduri · cantitate 7/)
    expect(m.confirmari.at(-1)).toMatch(/carantina nu se eliberează prin PV/)
    expect(m.text()).toMatch(/Recepție confirmată: 3 rânduri de armături \/ fitinguri în registru\./)
    await m.demonteaza()
  })

  it('regresie țeavă: panoul AI, lipirea din Excel, modul telefon și totalurile de document rămân; PV cu răspunsul vechi (doar bucăți) → textul de azi', async () => {
    const m = await monteaza()
    await m.click(m.butoane(/Aviz țeavă/)[0])
    expect(m.text()).toMatch(/Citește documentul cu AI/)
    expect(m.d.querySelectorAll('input[type=file]')).toHaveLength(2)
    expect(m.butoane(/Mod telefon/)).toHaveLength(1)
    expect(m.text()).toMatch(/Totaluri — documentul față de rânduri/)
    await m.click(m.butoane(/Lipește din Excel/)[0])
    await m.seteaza(m.d.querySelector('textarea[placeholder="Ctrl+V aici"]'), '999TS00101\tTS00011\t901\t6,04\t678\n999TS00102\tTS00011\t901\t6,11\t686')
    expect(m.text()).toMatch(/2 rânduri recunoscute/)
    await m.click(m.butoane(/^Adaugă 2 rânduri$/)[0])
    expect(m.d.querySelector('#izo-rand-1')).not.toBe(null)
    await m.click(m.butoane(/← Lista/)[0])
    await m.demonteaza()
    st.tabele.izo_documente_intrare = [{ ...DOC(43, 'confirmat', { versiune: 2 }), sablon: 'aviz_teava', total_m: 6.04, total_kg: 678 }]
    st.tabele.izo_documente_intrare_randuri = [RAND(1, 43, 1, { serie: '999TS00101', lungime_doc_mm: 6040, perete_mm: 7.1, cantitate: null, bucata_id: 601 })]
    st.rpcRasp.fn_izo_doc_pv = () => ({ data: { document_id: 43, eveniment_pv_id: 901, bucati_receptionate: 1, avertismente: [], versiune: 3, idempotent: false }, error: null })
    const m2 = await monteaza()
    expect(m2.text()).toMatch(/6,04 m · 678 kg/)
    await m2.click(m2.butoane(/Deschide/)[0])
    await m2.click(m2.butoane(/Pune PV/)[0])
    await m2.seteaza(m2.d.querySelector('input[maxlength="80"]'), 'PV-9')
    const pune = m2.butoane(/^Pune PV$/)
    await m2.click(pune[pune.length - 1])
    expect(m2.text()).toMatch(/PV PV-9 pus: 1 bucăți trecute în „recepționat”\./)
    await m2.demonteaza()
  })

  it('document confirmat: tipul afișat, PV cu rândurile și cantitatea în rezultat', async () => {
    st.tabele.izo_documente_intrare = [DOC(41, 'confirmat', { versiune: 2 })]
    st.tabele.izo_documente_intrare_randuri = [RAND(1, 41, 1, { tip_material_id: 11, serie: 'RB-1', bucata_id: 501 }), RAND(2, 41, 2, { tip_material_id: 9, cantitate: 200, bucata_id: 502 })]
    st.rpcRasp.fn_izo_doc_pv = () => ({ data: { document_id: 41, eveniment_pv_id: 900, bucati_receptionate: 2, randuri_receptionate: 2, cantitate_receptionata: 201,
      avertismente: [], versiune: 3, idempotent: false }, error: null })
    const m = await monteaza()
    expect(m.text()).toMatch(/2 rânduri · cantitate 201/)
    await m.click(m.butoane(/Deschide/)[0])
    const sel = m.celula(0, 'tip_material_id')
    expect([sel.disabled, sel.options[sel.selectedIndex].textContent]).toEqual([true, 'Robinet (buc)'])
    await m.click(m.butoane(/Pune PV/)[0])
    expect(m.text()).toMatch(/Rândurile primite conform ale documentului \(cu cantitatea lor\)/)
    await m.seteaza(m.d.querySelector('input[maxlength="80"]'), 'PV-1')
    const pune = m.butoane(/^Pune PV$/)
    await m.click(pune[pune.length - 1])
    expect(st.rpc.some(([n]) => n === 'fn_izo_doc_pv')).toBe(true)
    expect(m.text()).toMatch(/PV PV-1 pus: 2 rânduri \(cantitate 201\) trecute în „recepționat”\./)
    await m.demonteaza()
  })
})
