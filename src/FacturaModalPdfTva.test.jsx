// Teste de componentă pentru FacturaModal (Financiar.jsx): fluxul „Salvează + PDF” pe o factură existentă.
// (1) PDF refăcut → update cu nas_synced:false, apoi emailul automat; (2) update eșuat / 0 rânduri → fără „PDF generat”, fără email;
// (3) cote TVA diferite → confirmare înaintea oricărei scrieri; „Mă întorc” nu scrie nimic, „Continui așa” salvează fără să schimbe valorile.
// Modalul real montat cu react-dom în jsdom, client Supabase FALS, jspdf / html2canvas înlocuite. Date fictive.
// jsdom nu e dependență a proiectului: se caută în node_modules sau în REDARI_JSDOM_DIR. Fără el, suita e SĂRITĂ VIZIBIL.
import React from 'react'
import { afterEach, describe, it, expect, vi } from 'vitest'
import { createRequire } from 'node:module'
import path from 'node:path'

const h = vi.hoisted(() => ({ client: null }))
vi.mock('./lib/supabase.js', () => ({
  supabase: {
    from: (...a) => h.client.from(...a), rpc: (...a) => h.client.rpc(...a),
    storage: { from: (...a) => h.client.storage(...a) },
    auth: { getSession: () => Promise.resolve({ data: { session: { access_token: 'tok-test' } } }) },
    functions: { invoke: () => Promise.resolve({ data: null, error: null }) },
  },
}))
vi.mock('jspdf', () => ({ jsPDF: class { addImage() {} output() { return new Blob(['%PDF-test'], { type: 'application/pdf' }) } } }))
vi.mock('html2canvas', () => ({ default: async () => ({ width: 794, height: 1123, toDataURL: () => 'data:image/jpeg;base64,AA==' }) }))
vi.mock('./ConsumuriBonuriTab.jsx', () => ({ default: () => null }))
vi.mock('./CitesteOricePanel.jsx', () => ({ default: () => null }))
vi.mock('./GbeEvidenta.jsx', () => ({ GbeTabel: () => null }))
vi.mock('./GarantiiRegistru.jsx', () => ({ default: () => null }))
vi.mock('./AtaseazaPdfFacturi.jsx', () => ({ default: () => null }))
import { FacturaModal } from './Financiar.jsx'

let JSDOM = null
const surse = [import.meta.url, process.env.REDARI_JSDOM_DIR && path.join(process.env.REDARI_JSDOM_DIR, 'package.json')].filter(Boolean)
for (const s of surse) { try { JSDOM = createRequire(s)('jsdom').JSDOM; break } catch { /* următoarea sursă */ } }
const MOTIV_SARIT = 'SĂRIT: lipsește jsdom (nu e dependență a proiectului; rulează cu REDARI_JSDOM_DIR=<dir cu jsdom instalat>)'
if (!JSDOM) console.warn(`[FacturaModalPdfTva.test] ${MOTIV_SARIT}`)
const dom = JSDOM ? describe : describe.skip
const numeDom = t => (JSDOM ? t : `${t} — ${MOTIV_SARIT}`)

const art = (valoare, tva_pct, denumire) => ({ nr: 1, denumire, um: 'buc', cantitate: 1, pret_unitar: valoare, valoare, tva_pct })
const FACTURA = {
  id: 42, serie: 'GAZ', nr: 9001, nr_complet: 'GAZ-9001', data: '2026-12-01', an: 2026, beneficiar_id: 5,
  beneficiar_nume: 'BENEFICIAR TEST SA', tva_pct: 21, status: 'emisa', mod_plata: 'OP',
  pdf_path: '2026/Factura_vechi_test.pdf', nas_synced: true, nas_path: '/data/facturi/Facturi 2026/Factura_vechi_test.pdf',
  articole: [art('1000.00', 21, 'Lucrări test A'), art('500.00', 21, 'Lucrări test B')],
}

// Serverul fals: înregistrează cererile; răspunsul la „legarea PDF-ului” (update cu pdf_path) e controlat de test
function serverFals({ legare = () => ({ data: [{ id: 42 }], error: null, status: 200 }) } = {}) {
  const st = { cereri: [], upload: [] }
  const client = {
    from: tabel => {
      const c = { tabel, filtre: {}, op: 'select' }
      const q = {
        select: s => { if (c.op !== 'select') c.select = s; return q }, order: () => q, limit: () => q, neq: () => q, in: () => q,
        eq: (k, v) => { c.filtre[k] = v; return q }, single: () => q, maybeSingle: () => q,
        insert: p => { c.op = 'insert'; c.payload = p; return q },
        update: p => { c.op = 'update'; c.payload = p; return q },
        then: (res, rej) => {
          st.cereri.push(c)
          let r = { data: [], error: null, status: 200 }
          if (c.tabel === 'facturi_emise' && c.op === 'update' && 'pdf_path' in c.payload) r = legare(c)
          else if (c.op === 'update') r = { data: null, error: null, status: 204 }
          return Promise.resolve(r).then(res, rej)
        },
      }
      return q
    },
    rpc: fn => { st.cereri.push({ rpc: fn }); return Promise.resolve({ data: null, error: null }) },
    storage: bucket => ({ upload: (p, blob, opt) => { st.upload.push({ bucket, path: p, opt }); return Promise.resolve({ data: { path: p }, error: null }) } }),
  }
  return { client, st }
}

let curata = []
afterEach(() => { curata.splice(0).reverse().forEach(f => f()) })

async function monteaza(client, item) {
  h.client = client
  const j = new JSDOM('<!doctype html><div id="r"></div>', { pretendToBeVisual: true })
  const vechi = { window: globalThis.window, document: globalThis.document, raf: globalThis.requestAnimationFrame, fetch: globalThis.fetch }
  const fetch = vi.fn(async () => ({ ok: true, json: async () => ({ destinatari: ['test@exemplu.ro'] }) }))
  const alert = vi.fn()
  j.window.alert = alert
  j.window.HTMLAnchorElement.prototype.click = function () {}   // descărcarea locală: fără navigare în jsdom
  Object.assign(globalThis, { window: j.window, document: j.window.document, requestAnimationFrame: cb => Promise.resolve().then(cb), fetch })
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  const { createRoot } = await import('react-dom/client')
  const act = React.act || (await import('react-dom/test-utils')).act
  const root = createRoot(j.window.document.getElementById('r'))
  const d = j.window.document
  const toast = vi.fn()
  const onSaved = vi.fn()
  const asteapta = async () => { await act(async () => { for (let i = 0; i < 60; i++) await Promise.resolve() }) }
  await act(async () => {
    root.render(<FacturaModal item={item} beneficiariLista={[]} profileId={null} onClose={() => {}} onSaved={onSaved} showToast={toast} />)
  })
  await asteapta()
  curata.push(() => { if (!liber()) throw new Error('acțiune încă în curs la final de test'); act(() => root.unmount()); Object.assign(globalThis, { window: vechi.window, document: vechi.document, requestAnimationFrame: vechi.raf, fetch: vechi.fetch }) })
  const buton = text => [...d.querySelectorAll('button')].find(x => x.textContent.includes(text)) || null
  // Importurile dinamice (jspdf / html2canvas) trec prin încărcătorul de module: microtask-urile nu ajung, se așteaptă cu timp real.
  // pana = condiția de oprire (ex. salvarea s-a terminat); fără ea, doar o scurtă așezare.
  const asteaptaPana = async (pana, ms = 5000) => {
    const t0 = Date.now()
    for (;;) {
      await act(async () => { await new Promise(r => setTimeout(r, 5)) })
      if (pana()) return
      if (Date.now() - t0 > ms) throw new Error('timp depășit la așteptare')
    }
  }
  // Implicit: până nu mai e niciun buton „⏳” (salvare / PDF / email terminate), ca nimic să nu curgă în testul următor
  const liber = () => ![...d.querySelectorAll('button')].some(b => b.textContent.includes('⏳'))
  const apasa = async (el, pana = liber) => {
    if (!el) throw new Error('buton lipsă')
    await act(async () => { el.dispatchEvent(new j.window.MouseEvent('click', { bubbles: true })) })
    await asteapta()
    await asteaptaPana(pana)
    await asteapta()
  }
  const salvat = () => onSaved.mock.calls.length > 0
  const dialog = () => d.querySelector('[data-confirmare-tva]')
  const scrieri = st => st.cereri.filter(c => c.op !== 'select' || c.rpc)
  const mesaje = () => toast.mock.calls.map(c => c[0])
  return { d, buton, apasa, dialog, scrieri, mesaje, toast, fetch, alert, onSaved, salvat }
}

dom(numeDom('FacturaModal: PDF refăcut → NAS + confirmarea cotelor TVA (jsdom + react-dom)'), () => {
  it('PDF refăcut: update cu nas_synced:false (fără nas_path), apoi emailul automat', async () => {
    const { client, st } = serverFals()
    const u = await monteaza(client, FACTURA)
    await u.apasa(u.buton('Salvează + PDF'))
    expect(u.dialog()).toBeNull()                                     // cote egale → fără confirmare
    const fe = st.cereri.filter(c => c.tabel === 'facturi_emise' && c.op === 'update')
    expect(fe).toHaveLength(2)                                        // 1 = salvarea formularului, 2 = legarea PDF-ului
    expect(fe[1].payload).toEqual({ pdf_path: st.upload[0].path, status: 'emisa', nas_synced: false })
    expect(fe[1].filtre).toEqual({ id: 42 })
    expect(fe[1].select).toBe('id')
    expect(st.upload).toHaveLength(1)
    expect(st.upload[0].bucket).toBe('facturi-emise')
    expect(st.upload[0].path).toMatch(/^2026\/Factura_GAZPET_GAZ-9001_.*\.pdf$/)
    expect(u.fetch).toHaveBeenCalledTimes(1)
    expect(String(u.fetch.mock.calls[0][0])).toContain('send-factura-email')
    expect(JSON.parse(u.fetch.mock.calls[0][1].body)).toMatchObject({ factura_id: 42 })
    expect(u.mesaje().some(m => m.startsWith('PDF generat'))).toBe(true)
    expect(u.alert).not.toHaveBeenCalled()
  })

  it('update-ul PDF-ului eșuează → fără „PDF generat”, fără email, mesaj clar (toast + alertă)', async () => {
    const { client, st } = serverFals({ legare: () => ({ data: null, error: { message: 'permission denied for table' }, status: 403 }) })
    const u = await monteaza(client, FACTURA)
    await u.apasa(u.buton('Salvează + PDF'))
    expect(st.upload).toHaveLength(1)
    expect(u.fetch).not.toHaveBeenCalled()
    expect(u.mesaje().some(m => m.startsWith('PDF generat'))).toBe(false)
    expect(u.mesaje().some(m => m.includes('NU a fost actualizată') && m.includes('Emailul NU a fost trimis'))).toBe(true)
    expect(u.alert).toHaveBeenCalledTimes(1)
  })

  it('update-ul PDF-ului nu atinge niciun rând → fără email', async () => {
    const { client } = serverFals({ legare: () => ({ data: [], error: null, status: 200 }) })
    const u = await monteaza(client, FACTURA)
    await u.apasa(u.buton('Salvează + PDF'))
    expect(u.fetch).not.toHaveBeenCalled()
    expect(u.mesaje().some(m => m.startsWith('PDF generat'))).toBe(false)
  })

  it('răspuns pierdut (excepție de rețea) la update → „nu știm”, fără email', async () => {
    const { client } = serverFals({ legare: () => Promise.reject(new Error('Failed to fetch')) })
    const u = await monteaza(client, FACTURA)
    await u.apasa(u.buton('Salvează + PDF'))
    expect(u.fetch).not.toHaveBeenCalled()
    expect(u.mesaje().some(m => m.includes('nu știm dacă'))).toBe(true)
  })

  it('un rând cu TVA 0 cât cota facturii e 21 → confirmare ÎNAINTE de orice scriere; „Mă întorc” nu scrie nimic', async () => {
    const { client, st } = serverFals()
    const item = { ...FACTURA, articole: [art('1000.00', 21, 'Lucrări test A'), art('400.00', 0, 'Poziție test fără TVA')] }
    const u = await monteaza(client, item)
    await u.apasa(u.buton('Salvează + PDF'))
    const dlg = u.dialog()
    expect(dlg).not.toBeNull()
    expect(dlg.textContent).toContain('Rândul 2 · Poziție test fără TVA · valoare 400,00 lei · TVA 0% = 0,00 lei (cu 21%: 84,00 lei)')
    expect(dlg.textContent).toContain('TVA calculat acum: 210,00 lei')
    expect(dlg.textContent).toContain('TVA dacă toate rândurile ar avea 21%: 294,00 lei')
    expect(u.scrieri(st)).toHaveLength(0)
    expect(st.upload).toHaveLength(0)
    await u.apasa(u.buton('Mă întorc să corectez'))
    expect(u.dialog()).toBeNull()
    expect(u.scrieri(st)).toHaveLength(0)
    expect(st.upload).toHaveLength(0)
    expect(u.fetch).not.toHaveBeenCalled()
  })

  it('„Continui așa” → salvează cu valorile neschimbate (cota 0 rămâne, totalurile ca în ecran), apoi PDF + nas_synced:false', async () => {
    const { client, st } = serverFals()
    const item = { ...FACTURA, articole: [art('1000.00', 21, 'Lucrări test A'), art('400.00', 0, 'Poziție test fără TVA')] }
    const u = await monteaza(client, item)
    await u.apasa(u.buton('Salvează + PDF'))
    await u.apasa(u.buton('Continui așa'))
    expect(u.dialog()).toBeNull()
    const fe = st.cereri.filter(c => c.tabel === 'facturi_emise' && c.op === 'update')
    expect(fe).toHaveLength(2)
    expect(fe[0].payload.articole.map(a => a.tva_pct)).toEqual([21, 0])
    expect(fe[0].payload.valoare_neta).toBeCloseTo(1400, 6)
    expect(fe[0].payload.tva).toBeCloseTo(210, 6)
    expect(fe[0].payload.total).toBeCloseTo(1610, 6)
    expect(fe[1].payload).toMatchObject({ nas_synced: false })
    expect(u.fetch).toHaveBeenCalledTimes(1)
  })

  it('„Salvează” simplu trece și el prin confirmare', async () => {
    const { client, st } = serverFals()
    const item = { ...FACTURA, articole: [art('1000.00', 21, 'Lucrări test A'), art('100.00', 9, 'Poziție test 9%')] }
    const u = await monteaza(client, item)
    await u.apasa(u.buton('💾 Salvează'))
    expect(u.dialog()).not.toBeNull()
    expect(u.scrieri(st)).toHaveLength(0)
    await u.apasa(u.buton('Continui așa'))
    const fe = st.cereri.filter(c => c.tabel === 'facturi_emise' && c.op === 'update')
    expect(fe).toHaveLength(1)                                        // fără PDF → fără a doua actualizare, fără email
    expect(st.upload).toHaveLength(0)
    expect(u.fetch).not.toHaveBeenCalled()
  })
})
