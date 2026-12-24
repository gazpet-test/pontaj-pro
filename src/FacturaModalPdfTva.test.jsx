// Teste de componentă pentru FacturaModal (Financiar.jsx): fluxul „Salvează + PDF” și confirmarea cotelor TVA.
// (1) PDF refăcut → update cu nas_synced:false pe versiunea întoarsă de salvare (CAS), apoi descărcarea și emailul automat;
// (2) update eșuat / 0 rânduri (conflict) / răspuns pierdut → fără „PDF generat”, fără descărcare, fără email;
// (3) o singură acțiune odată: apăsări repetate și emailul manual cât rulează PDF-ul nu mai trimit nimic;
// (4) cote TVA diferite → confirmare înaintea oricărei scrieri; „Mă întorc” nu scrie nimic; o modificare după dialog cere
//     confirmare nouă; „Continui așa” salvează fără să schimbe valorile.
// Modalul real montat cu react-dom în jsdom, client Supabase FALS, jspdf / html2canvas înlocuite. Date fictive.
// jsdom nu e dependență a proiectului: se caută în node_modules sau în REDARI_JSDOM_DIR. Fără el, suita e SĂRITĂ VIZIBIL
// (aceeași convenție ca FacturaModalGrup.test.jsx); dovada rulării cu jsdom = log-ul din PR.
import React from 'react'
import { afterEach, describe, it, expect, vi } from 'vitest'
import { createRequire } from 'node:module'
import path from 'node:path'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const h = vi.hoisted(() => ({ client: null, html: [], invoke: null }))   // html = conținutul fiecărui PDF randat (ce primește html2canvas)
vi.mock('./lib/supabase.js', () => ({
  supabase: {
    from: (...a) => h.client.from(...a), rpc: (...a) => h.client.rpc(...a),
    storage: { from: (...a) => h.client.storage(...a) },
    auth: { getSession: () => Promise.resolve({ data: { session: { access_token: 'tok-test' } } }) },
    functions: { invoke: (...a) => (h.invoke ? h.invoke(...a) : Promise.resolve({ data: null, error: null })) },
  },
}))
vi.mock('jspdf', () => ({ jsPDF: class { addImage() {} output() { return new Blob(['%PDF-test'], { type: 'application/pdf' }) } } }))
vi.mock('html2canvas', () => ({ default: async div => { h.html.push(div.innerHTML); return { width: 794, height: 1123, toDataURL: () => 'data:image/jpeg;base64,AA==' } } }))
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

// Versiunea pe care o întoarce SERVERUL după salvare (diferită de ora trimisă de client: legarea trebuie s-o folosească pe a serverului)
const V_SRV = '2026-12-24T07:00:00.123456+00:00'
const amana = () => { let res; const p = new Promise(r => { res = r }); return { p, res } }
const art = (valoare, tva_pct, denumire) => ({ nr: 1, denumire, um: 'buc', cantitate: 1, pret_unitar: valoare, valoare, tva_pct })
const FACTURA = {
  id: 42, serie: 'GAZ', nr: 9001, nr_complet: 'GAZ-9001', data: '2026-12-01', an: 2026, beneficiar_id: 5,
  beneficiar_nume: 'BENEFICIAR TEST SA', tva_pct: 21, status: 'emisa', mod_plata: 'OP', updated_at: '2026-12-01T08:00:00+00:00',
  pdf_path: '2026/Factura_vechi_test.pdf', nas_synced: true, nas_path: '/data/facturi/Facturi 2026/Factura_vechi_test.pdf',
  articole: [art('1000.00', 21, 'Lucrări test A'), art('500.00', 21, 'Lucrări test B')],
}
const MIXTA = { ...FACTURA, articole: [art('1000.00', 21, 'Lucrări test A'), art('400.00', 0, 'Poziție test fără TVA')] }

// Serverul fals. salvare(c) = răspunsul la salvarea formularului; legare(c) = răspunsul la legarea PDF-ului (poate fi o promisiune amânată).
// Implicit legarea reușește DOAR pe versiunea serverului (CAS real: filtrul updated_at trebuie să fie V_SRV).
function serverFals({
  salvare = c => (c.op === 'insert' ? { data: { id: 77, updated_at: V_SRV }, error: null, status: 201 } : { data: [{ id: c.filtre.id, updated_at: V_SRV }], error: null, status: 200 }),
  legare = c => ({ data: c.filtre.updated_at === V_SRV ? [{ id: c.filtre.id }] : [], error: null, status: 200 }),
} = {}) {
  const st = { cereri: [], upload: [], sterse: [] }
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
          else if (c.tabel === 'facturi_emise' && c.op !== 'select') r = salvare(c)
          else if (c.op !== 'select') r = { data: null, error: null, status: 204 }
          return Promise.resolve(r).then(res, rej)
        },
      }
      return q
    },
    rpc: fn => { st.cereri.push({ rpc: fn }); return Promise.resolve({ data: 9002, error: null }) },
    storage: bucket => ({
      upload: (p, blob, opt) => { st.upload.push({ bucket, path: p, opt }); return Promise.resolve({ data: { path: p }, error: null }) },
      remove: cai => { st.sterse.push(...cai.map(p => ({ bucket, path: p }))); return Promise.resolve({ data: cai.map(name => ({ name })), error: null }) },
    }),
  }
  return { client, st }
}

let curata = []
afterEach(() => { curata.splice(0).reverse().forEach(f => f()) })

async function monteaza(client, item) {
  h.client = client
  h.html = []
  h.invoke = null
  const j = new JSDOM('<!doctype html><div id="r"></div>', { pretendToBeVisual: true })
  const vechi = { window: globalThis.window, document: globalThis.document, raf: globalThis.requestAnimationFrame, fetch: globalThis.fetch }
  const fetch = vi.fn(async () => ({ ok: true, json: async () => ({ destinatari: ['test@exemplu.ro'] }) }))
  const alert = vi.fn()
  const descarcari = []
  j.window.alert = alert
  j.window.HTMLAnchorElement.prototype.click = function () { descarcari.push(this.download) }   // descărcarea locală, fără navigare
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
  const buton = text => [...d.querySelectorAll('button')].find(x => x.textContent.includes(text)) || null
  // Implicit: până nu mai e niciun buton „⏳” (salvare / PDF / email terminate), ca nimic să nu curgă în testul următor
  const liber = () => ![...d.querySelectorAll('button')].some(b => b.textContent.includes('⏳'))
  curata.push(() => { if (!liber()) throw new Error('acțiune încă în curs la final de test'); act(() => root.unmount()); Object.assign(globalThis, { window: vechi.window, document: vechi.document, requestAnimationFrame: vechi.raf, fetch: vechi.fetch }) })
  // Importurile dinamice (jspdf / html2canvas) trec prin încărcătorul de module: microtask-urile nu ajung, se așteaptă cu timp real.
  const asteaptaPana = async (pana, ms = 5000) => {
    const t0 = Date.now()
    for (;;) {
      await act(async () => { await new Promise(r => setTimeout(r, 5)) })
      if (pana()) return
      if (Date.now() - t0 > ms) throw new Error('timp depășit la așteptare')
    }
  }
  const click = el => el.dispatchEvent(new j.window.MouseEvent('click', { bubbles: true }))
  // apasa(el, n): n apăsări în ACELAȘI tick (fără randare între ele), apoi așteptare până la `pana`
  const apasa = async (el, { n = 1, pana = liber } = {}) => {
    if (!el) throw new Error('buton lipsă')
    await act(async () => { for (let i = 0; i < n; i++) click(el) })
    await asteapta()
    await asteaptaPana(pana)
    await asteapta()
  }
  const scrie = async (el, val) => {
    const set = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), 'value').set
    await act(async () => { set.call(el, val); el.dispatchEvent(new j.window.Event('input', { bubbles: true })) })
    await asteapta()
  }
  const campuri = eticheta => [...d.querySelectorAll('label')].filter(x => x.textContent.trim().startsWith(eticheta)).map(l => l.nextElementSibling)
  const dialog = () => d.querySelector('[data-confirmare-tva]')
  const scrieri = st => st.cereri.filter(c => c.op !== 'select' || c.rpc).length + st.upload.length
  const legari = st => st.cereri.filter(c => c.tabel === 'facturi_emise' && c.op === 'update' && 'pdf_path' in c.payload)
  const salvari = st => st.cereri.filter(c => c.tabel === 'facturi_emise' && c.op !== 'select' && !('pdf_path' in c.payload))
  const mesaje = () => toast.mock.calls.map(c => c[0])
  return { d, act, buton, apasa, asteaptaPana, click, scrie, campuri, dialog, scrieri, legari, salvari, mesaje, toast, fetch, alert, onSaved, descarcari }
}

dom(numeDom('FacturaModal: PDF refăcut → NAS + confirmarea cotelor TVA (jsdom + react-dom)'), () => {
  it('PDF refăcut: legare cu nas_synced:false pe id + versiunea ÎNTOARSĂ de salvare, apoi descărcarea și emailul automat', async () => {
    const { client, st } = serverFals()
    const u = await monteaza(client, FACTURA)
    await u.apasa(u.buton('Salvează + PDF'))
    expect(u.dialog()).toBeNull()                                     // cote egale → fără confirmare
    expect(u.salvari(st)).toHaveLength(1)
    expect(u.salvari(st)[0].select).toBe('id, updated_at')
    expect(u.salvari(st)[0].payload.updated_at).not.toBe(V_SRV)       // ora clientului ≠ versiunea serverului
    const lg = u.legari(st)
    expect(lg).toHaveLength(1)
    expect(lg[0].payload).toEqual({ pdf_path: st.upload[0].path, status: 'emisa', nas_synced: false })
    expect(lg[0].filtre).toEqual({ id: 42, updated_at: V_SRV })
    expect(lg[0].select).toBe('id')
    expect(st.upload).toHaveLength(1)
    expect(st.upload[0].bucket).toBe('facturi-emise')
    // cale unică per generare: <an>/<UUID>/<numele de până acum>; fără suprascriere
    expect(st.upload[0].path).toMatch(/^2026\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\/Factura_GAZPET_GAZ-9001_BENEFICIAR_TEST_01\.12\.2026\.pdf$/)
    expect(st.upload[0].opt).toEqual({ contentType: 'application/pdf', upsert: false })
    expect(u.descarcari).toEqual(['Factura_GAZPET_GAZ-9001_BENEFICIAR_TEST_01.12.2026.pdf'])   // numele descărcat = numele de pe NAS, neschimbat
    expect(st.sterse).toEqual([])
    expect(u.fetch).toHaveBeenCalledTimes(1)
    expect(String(u.fetch.mock.calls[0][0])).toContain('send-factura-email')
    expect(JSON.parse(u.fetch.mock.calls[0][1].body)).toMatchObject({ factura_id: 42 })
    expect(u.mesaje().some(m => m.startsWith('PDF generat'))).toBe(true)
    expect(u.alert).not.toHaveBeenCalled()
  })

  it('factură NOUĂ: insert → legare pe id-ul și versiunea întoarse de insert', async () => {
    const { client, st } = serverFals()
    const u = await monteaza(client, { ...FACTURA, id: undefined, nr: '', pdf_path: null, nas_synced: false, nas_path: null })
    await u.apasa(u.buton('Salvează + PDF'))
    expect(u.salvari(st).map(c => c.op)).toEqual(['insert'])
    expect(u.salvari(st)[0].select).toBe('id, updated_at')
    expect(u.legari(st)).toHaveLength(1)
    expect(u.legari(st)[0].filtre).toEqual({ id: 77, updated_at: V_SRV })
    expect(u.fetch).toHaveBeenCalledTimes(1)
    expect(JSON.parse(u.fetch.mock.calls[0][1].body)).toMatchObject({ factura_id: 77 })
  })

  it('legarea eșuează (403) → fără „PDF generat”, fără descărcare, fără email, mesaj clar (toast + alertă)', async () => {
    const { client, st } = serverFals({ legare: () => ({ data: null, error: { message: 'permission denied for table' }, status: 403 }) })
    const u = await monteaza(client, FACTURA)
    await u.apasa(u.buton('Salvează + PDF'))
    expect(st.upload).toHaveLength(1)
    expect(u.fetch).not.toHaveBeenCalled()
    expect(u.descarcari).toEqual([])
    expect(u.mesaje().some(m => m.startsWith('PDF generat'))).toBe(false)
    expect(u.mesaje().some(m => m.includes('NU a fost actualizată') && m.includes('Emailul NU a fost trimis'))).toBe(true)
    expect(u.alert).toHaveBeenCalledTimes(1)
    // se șterge (best-effort) DOAR fișierul urcat acum; PDF-ul legat înainte (FACTURA.pdf_path) nu se atinge
    expect(st.sterse).toEqual([{ bucket: 'facturi-emise', path: st.upload[0].path }])
    expect(st.sterse.some(s => s.path === FACTURA.pdf_path)).toBe(false)
  })

  it('versiunea s-a schimbat între salvare și legare (altă fereastră a salvat) → 0 rânduri = conflict, fără email', async () => {
    // serverul real întoarce versiunea V_SRV la salvare, dar între timp altcineva a salvat: legarea pe V_SRV nu mai prinde niciun rând
    const { client, st } = serverFals({ legare: () => ({ data: [], error: null, status: 200 }) })
    const u = await monteaza(client, FACTURA)
    await u.apasa(u.buton('Salvează + PDF'))
    expect(u.legari(st)[0].filtre.updated_at).toBe(V_SRV)
    expect(u.fetch).not.toHaveBeenCalled()
    expect(u.descarcari).toEqual([])
    expect(u.mesaje().some(m => m.includes('modificată între timp'))).toBe(true)
    expect(u.mesaje().some(m => m.startsWith('PDF generat'))).toBe(false)
    expect(st.sterse.map(s => s.path)).toEqual([st.upload[0].path])
  })

  it('răspuns pierdut (excepție de rețea) la legare → „nu știm”, fără email, fișierul NU se șterge', async () => {
    const { client, st } = serverFals({ legare: () => Promise.reject(new Error('Failed to fetch')) })
    const u = await monteaza(client, FACTURA)
    await u.apasa(u.buton('Salvează + PDF'))
    expect(u.fetch).not.toHaveBeenCalled()
    expect(u.mesaje().some(m => m.includes('nu știm dacă'))).toBe(true)
    expect(st.sterse).toEqual([])
  })

  it('salvarea nu atinge niciun rând → eroare, fără PDF, fără email (nu mai apare „Factură salvată!” fals)', async () => {
    const { client, st } = serverFals({ salvare: () => ({ data: [], error: null, status: 200 }) })
    const u = await monteaza(client, FACTURA)
    await u.apasa(u.buton('Salvează + PDF'))
    expect(st.upload).toHaveLength(0)
    expect(u.legari(st)).toHaveLength(0)
    expect(u.fetch).not.toHaveBeenCalled()
    expect(u.mesaje().some(m => m.includes('Factura nu a fost salvată'))).toBe(true)
    expect(u.mesaje()).not.toContain('Factură salvată!')
  })

  it('două apăsări pe „Salvează + PDF” în același tick → o singură salvare, un PDF, un email', async () => {
    const { client, st } = serverFals()
    const u = await monteaza(client, FACTURA)
    await u.apasa(u.buton('Salvează + PDF'), { n: 2 })
    expect(u.salvari(st)).toHaveLength(1)
    expect(st.upload).toHaveLength(1)
    expect(u.fetch).toHaveBeenCalledTimes(1)
  })

  it('emailul manual cât PDF-ul așteaptă legarea: butonul e dezactivat și nu trimite; legarea eșuează → niciun email', async () => {
    const poarta = amana()
    const { client, st } = serverFals({ legare: () => poarta.p.then(() => ({ data: null, error: { message: 'permission denied' }, status: 403 })) })
    const u = await monteaza(client, FACTURA)
    // pornește fluxul și așteaptă până când legarea e în zbor
    await u.apasa(u.buton('Salvează + PDF'), { pana: () => u.legari(st).length === 1 })
    const email = u.buton('Trimite email')
    expect(email.disabled).toBe(true)
    await u.act(async () => { u.click(email); u.click(email) })
    expect(u.fetch).not.toHaveBeenCalled()
    await u.act(async () => { poarta.res() })
    await u.asteaptaPana(() => u.onSaved.mock.calls.length > 0 && u.buton('Trimite email').disabled === false)
    expect(u.fetch).not.toHaveBeenCalled()
    expect(u.alert).toHaveBeenCalledTimes(1)
  })

  it('un rând cu TVA 0 cât cota facturii e 21 → confirmare ÎNAINTE de orice scriere; „Mă întorc” nu scrie nimic', async () => {
    const { client, st } = serverFals()
    const u = await monteaza(client, MIXTA)
    await u.apasa(u.buton('Salvează + PDF'))
    const dlg = u.dialog()
    expect(dlg).not.toBeNull()
    expect(dlg.textContent).toContain('Rândul 2 · Poziție test fără TVA · valoare 400,00 lei · TVA 0% = 0,00 lei (cu 21%: 84,00 lei)')
    expect(dlg.textContent).toContain('TVA calculat acum: 210,00 lei')
    expect(dlg.textContent).toContain('TVA dacă toate rândurile ar avea 21%: 294,00 lei')
    expect(u.buton('Salvează + PDF').disabled).toBe(true)
    expect(u.buton('Trimite email').disabled).toBe(true)
    expect(u.scrieri(st)).toBe(0)
    await u.apasa(u.buton('Mă întorc să corectez'))
    expect(u.dialog()).toBeNull()
    expect(u.scrieri(st)).toBe(0)
    expect(u.fetch).not.toHaveBeenCalled()
  })

  it('„Continui așa” → salvează valorile neschimbate (cota 0 rămâne, totalurile ca în ecran), apoi PDF + nas_synced:false', async () => {
    const { client, st } = serverFals()
    const u = await monteaza(client, MIXTA)
    await u.apasa(u.buton('Salvează + PDF'))
    await u.apasa(u.buton('Continui așa'))
    expect(u.dialog()).toBeNull()
    const sv = u.salvari(st)
    expect(sv).toHaveLength(1)
    expect(sv[0].payload.articole.map(a => a.tva_pct)).toEqual([21, 0])
    expect(sv[0].payload.articole.map(a => a.valoare)).toEqual(['1000.00', '400.00'])
    expect(sv[0].payload.valoare_neta).toBeCloseTo(1400, 6)
    expect(sv[0].payload.tva).toBeCloseTo(210, 6)
    expect(sv[0].payload.total).toBeCloseTo(1610, 6)
    expect(u.legari(st)[0].payload).toMatchObject({ nas_synced: false })
    expect(u.fetch).toHaveBeenCalledTimes(1)
  })

  it('o modificare făcută după afișarea dialogului cere confirmare nouă (fără nicio scriere cu confirmarea veche)', async () => {
    const { client, st } = serverFals()
    const u = await monteaza(client, MIXTA)
    await u.apasa(u.buton('Salvează + PDF'))
    expect(u.dialog()).not.toBeNull()
    // câmpul din spatele dialogului se schimbă (alt eveniment / altă cale) înainte de „Continui așa”
    await u.scrie(u.campuri('Valoare netă')[1], '500')
    await u.apasa(u.buton('Continui așa'))
    expect(u.scrieri(st)).toBe(0)
    expect(u.dialog()).not.toBeNull()
    expect(u.dialog().textContent).toContain('valoare 500,00 lei · TVA 0% = 0,00 lei (cu 21%: 105,00 lei)')
    await u.apasa(u.buton('Continui așa'))
    expect(u.salvari(st)).toHaveLength(1)
    expect(u.salvari(st)[0].payload.articole.map(a => a.valoare)).toEqual(['1000.00', '500'])
  })

  it('două apăsări pe „Continui așa” în același tick → o singură salvare', async () => {
    const { client, st } = serverFals()
    const u = await monteaza(client, MIXTA)
    await u.apasa(u.buton('Salvează + PDF'))
    await u.apasa(u.buton('Continui așa'), { n: 2 })
    expect(u.salvari(st)).toHaveLength(1)
    expect(st.upload).toHaveLength(1)
    expect(u.fetch).toHaveBeenCalledTimes(1)
  })

  it('„Salvează” simplu trece și el prin confirmare; fără PDF → fără legare și fără email', async () => {
    const { client, st } = serverFals()
    const u = await monteaza(client, { ...FACTURA, articole: [art('1000.00', 21, 'Lucrări test A'), art('100.00', 9, 'Poziție test 9%')] })
    await u.apasa(u.buton('💾 Salvează'))
    expect(u.dialog()).not.toBeNull()
    expect(u.scrieri(st)).toBe(0)
    await u.apasa(u.buton('Continui așa'))
    expect(u.salvari(st)).toHaveLength(1)
    expect(u.legari(st)).toHaveLength(0)
    expect(st.upload).toHaveLength(0)
    expect(u.fetch).not.toHaveBeenCalled()
  })
})

// ── Cota generală a facturii 0 (cerința 24.12.2026): ecran = salvat = PDF, la deschidere, salvare și redeschidere ──────
// Valorile așteptate sunt scrise de mână / formatate independent (L25), nu cu funcțiile testate.
const nr2 = v => new Intl.NumberFormat('ro-RO', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(v)
const leiEcran = v => new Intl.NumberFormat('ro-RO', { style: 'currency', currency: 'RON', maximumFractionDigits: 2 }).format(v)
const ZERO = { ...FACTURA, tva_pct: 0, articole: [art('1000.00', 0, 'Poziție test A'), art('500.00', '0', 'Poziție test B'), art('250.00', undefined, 'Poziție test C')] }

// Ce arată ecranul: eticheta + suma din caseta de totaluri, cota fiecărui rând, bifele „TVA 0”
function ecran(d) {
  const tot = [...d.querySelectorAll('div')].find(x => /^TVA[^:]*:/.test(x.textContent) && x.querySelector('strong') && x.children.length === 1)
  return {
    eticheta: tot ? tot.textContent.slice(0, tot.textContent.indexOf(':') + 1) : null,
    tva: tot ? tot.querySelector('strong').textContent : null,
    coteRand: [...d.querySelectorAll('label')].map(l => l.textContent.trim()).filter(t => /^TVA [^ ]+%$/.test(t)),
    bife: [...d.querySelectorAll('label')].filter(l => l.textContent.includes('TVA 0 / neimpozabil')).map(l => l.querySelector('input').checked),
  }
}
// Ce scrie PDF-ul (HTML-ul dat lui html2canvas): cota și TVA-ul fiecărui rând + eticheta totalului TVA
function pdf(d, html) {
  const el = d.createElement('div'); el.innerHTML = html
  // tabelul articolelor = singurul cu antet
  const randuri = [...el.querySelector('thead').parentElement.querySelectorAll('tbody tr')].map(tr => [...tr.children].map(td => td.textContent.trim()))
  const tot = [...el.querySelectorAll('td')].find(td => /^TVA[^:]*:$/.test(td.textContent.trim()))
  return { cote: randuri.map(r => r[6]), tva: randuri.map(r => r[7]), eticheta: tot ? tot.textContent.trim() : null, sumaTva: tot ? tot.nextElementSibling.textContent.trim() : null }
}

// Emailul automat (supabase/functions/send-factura-email, neatins aici) construiește cotele DIN RÂNDUL SALVAT: `${a.tva_pct}%`
// pe fiecare rând și `TVA ${f.tva_pct}%:` lângă totalul TVA. Le luăm din sursa reală (dacă șablonul se schimbă, testul pică)
// și le aplicăm exact pe payload-ul salvat → ce ar scrie emailul.
const SURSA_EMAIL = readFileSync(fileURLToPath(new URL('../supabase/functions/send-factura-email/index.ts', import.meta.url)), 'utf8')
function email(payload) {
  const nr = s => SURSA_EMAIL.split(s).length - 1
  if (nr('<td style="padding:8px;text-align:center">${a.tva_pct}%</td>') !== 1) throw new Error('șablonul rândului din email s-a schimbat')
  if (nr('<td style="padding:6px 12px;color:#666">TVA ${f.tva_pct}%:</td>') !== 1) throw new Error('eticheta TVA din email s-a schimbat')
  return { cote: payload.articole.map(a => `${a.tva_pct}%`), eticheta: `TVA ${payload.tva_pct}%:` }
}
// Cota din eticheta ecranului / PDF-ului („TVA 0% (neimpozabil):” → „0”), null dacă nu e o singură cotă
const cotaDinEticheta = t => { const m = /^TVA (\d+(?:,\d+)?)%/.exec(t || ''); return m ? m[1] : null }

dom(numeDom('FacturaModal: cota generală 0 rămâne 0 (jsdom + react-dom)'), () => {
  it('cazul din review: factură cu cota 0 și un singur rând 21% → ecran = PDF = email (TVA 21%: 210 lei)', async () => {
    const { client, st } = serverFals()
    const u = await monteaza(client, { ...FACTURA, tva_pct: 0, articole: [art('1000.00', 21, 'Lucrări test A')] })
    expect(ecran(u.d)).toMatchObject({ eticheta: 'TVA 21%:', tva: leiEcran(210) })
    await u.apasa(u.buton('Salvează + PDF'))
    const [s] = u.salvari(st)
    expect(s.payload.tva).toBeCloseTo(210, 9)
    expect(s.payload.tva_pct).toBe(21)
    expect(email(s.payload)).toEqual({ cote: ['21%'], eticheta: 'TVA 21%:' })
    expect(pdf(u.d, h.html[0])).toMatchObject({ cote: ['21,00%'], eticheta: 'TVA 21%:', sumaTva: `${nr2(210)} RON` })
  })

  it('toate rândurile 0 pe o factură cu cota 21 → salvată cu cota 0: emailul nu mai scrie „TVA 21%” lângă 0 lei', async () => {
    const { client, st } = serverFals()
    const u = await monteaza(client, { ...FACTURA, articole: [art('1000.00', 0, 'Poziție test A'), art('500.00', 0, 'Poziție test B')] })
    await u.apasa(u.buton('💾 Salvează'))
    await u.apasa(u.buton('Continui așa'))                                  // #1504: rând 0 sub cota 21 → confirmare
    const [s] = u.salvari(st)
    expect(s.payload.tva_pct).toBe(0)
    expect(email(s.payload).eticheta).toBe('TVA 0%:')
    expect(cotaDinEticheta(ecran(u.d).eticheta)).toBe('0')
  })

  it('cote diferite → emailul arată cota facturii (limita funcției de email, neschimbată); ecranul „(mixt)”, PDF fără cotă', async () => {
    const { client, st } = serverFals()
    const u = await monteaza(client, MIXTA)
    await u.apasa(u.buton('💾 Salvează'))
    await u.apasa(u.buton('Continui așa'))
    const [s] = u.salvari(st)
    expect(s.payload.tva_pct).toBe(21)
    expect(email(s.payload)).toEqual({ cote: ['21%', '0%'], eticheta: 'TVA 21%:' })
    expect(ecran(u.d).eticheta).toBe('TVA (mixt):')
  })

  it('„Aplică liniile din borderou” pe o factură cu cota 0: cota lipsă / necitibilă → 0 (cota facturii), cotele date rămân', async () => {
    const { client, st } = serverFals()
    const u = await monteaza(client, { ...ZERO, situatie_plata_ids: [31] })
    const cereri = []
    h.invoke = (fn, opt) => {
      cereri.push({ fn, body: opt.body })
      return Promise.resolve({ data: { incredere: 'test', total_fara_tva: 0, tva: 0, total_cu_tva: 0, diferente: [], linii: [
        { denumire: 'Linie test 1', valoare: 100 }, { denumire: 'Linie test 2', valoare: 50, tva_pct: 'abc' },
        { denumire: 'Linie test 3', valoare: 20, tva_pct: 21 }, { denumire: 'Linie test 4', valoare: 10, tva_pct: '0' },
      ] }, error: null })
    }
    await u.apasa(u.buton('Verifică cu borderoul'))
    expect(cereri).toHaveLength(1)
    expect(cereri[0].body.articole.map(a => a.tva_pct)).toEqual([0, 0, 0])      // cererea trimite cota efectivă, nu „lipsă”
    await u.apasa(u.buton('Aplică liniile din borderou'))
    expect(ecran(u.d).coteRand).toEqual(['TVA 0%', 'TVA 0%', 'TVA 21%', 'TVA 0%'])
    expect(ecran(u.d).tva).toBe(leiEcran(4.2))
    expect(u.scrieri(st)).toBe(0)
  })

  it('factură toată 0: deschidere → salvare → PDF → redeschidere → salvare + PDF rămân 0, fără alarmă', async () => {
    const { client, st } = serverFals()
    const u = await monteaza(client, ZERO)
    expect(ecran(u.d)).toEqual({ eticheta: 'TVA 0% (neimpozabil):', tva: leiEcran(0), coteRand: ['TVA 0%', 'TVA 0%', 'TVA 0%'], bife: [true, true, true] })
    await u.apasa(u.buton('Salvează + PDF'))
    expect(u.dialog()).toBeNull()                                            // toate rândurile 0 = fără alarmă falsă
    const [s1] = u.salvari(st)
    expect(s1.payload.tva_pct).toBe(0)
    expect(s1.payload.articole.map(a => a.tva_pct)).toEqual([0, 0, 0])
    expect(s1.payload.tva).toBe(0)
    expect(s1.payload.total).toBeCloseTo(1750, 9)
    expect(pdf(u.d, h.html[0])).toEqual({ cote: ['0,00%', '0,00%', '0,00%'], tva: ['0,00', '0,00', '0,00'], eticheta: 'TVA 0% (neimpozabil):', sumaTva: '0,00 RON' })
    expect(u.fetch).toHaveBeenCalledTimes(1)                                 // emailul pleacă (citește din BD exact rândul salvat)
    expect(email(s1.payload)).toEqual({ cote: ['0%', '0%', '0%'], eticheta: 'TVA 0%:' })

    // redeschidere: rândul așa cum l-a scris salvarea
    const { client: c2, st: st2 } = serverFals()
    const u2 = await monteaza(c2, { ...ZERO, ...s1.payload, id: 42 })
    expect(ecran(u2.d)).toEqual({ eticheta: 'TVA 0% (neimpozabil):', tva: leiEcran(0), coteRand: ['TVA 0%', 'TVA 0%', 'TVA 0%'], bife: [true, true, true] })
    await u2.apasa(u2.buton('Salvează + PDF'))
    expect(u2.dialog()).toBeNull()
    const [s2] = u2.salvari(st2)
    expect(s2.payload.tva_pct).toBe(0)
    expect(s2.payload.articole.map(a => a.tva_pct)).toEqual([0, 0, 0])
    expect([s2.payload.valoare_neta, s2.payload.tva, s2.payload.total]).toEqual([s1.payload.valoare_neta, s1.payload.tva, s1.payload.total])
    expect(pdf(u2.d, h.html[0]).eticheta).toBe('TVA 0% (neimpozabil):')
  })

  it('cota generală 0 ca text „0” → la fel 0 (salvată ca număr)', async () => {
    const { client, st } = serverFals()
    const u = await monteaza(client, { ...ZERO, tva_pct: '0' })
    await u.apasa(u.buton('💾 Salvează'))
    expect(u.dialog()).toBeNull()
    expect(u.salvari(st)[0].payload.tva_pct).toBe(0)
  })

  it('toate 21 → neschimbat: eticheta, cotele, TVA-ul salvat și PDF-ul', async () => {
    const { client, st } = serverFals()
    const u = await monteaza(client, FACTURA)
    expect(ecran(u.d)).toEqual({ eticheta: 'TVA 21%:', tva: leiEcran(315), coteRand: ['TVA 21%', 'TVA 21%'], bife: [false, false] })
    await u.apasa(u.buton('Salvează + PDF'))
    const [s] = u.salvari(st)
    expect(s.payload.tva_pct).toBe(21)
    expect(s.payload.articole.map(a => a.tva_pct)).toEqual([21, 21])
    expect(s.payload.tva).toBeCloseTo(315, 9)                                // 1500 × 21%
    expect(pdf(u.d, h.html[0])).toEqual({ cote: ['21,00%', '21,00%'], tva: [nr2(210), nr2(105)], eticheta: 'TVA 21%:', sumaTva: `${nr2(315)} RON` })
    expect(email(s.payload)).toEqual({ cote: ['21%', '21%'], eticheta: 'TVA 21%:' })
  })

  it('mixt pe o factură cu cota 0 (un rând 21) → avertisment „cote diferite”; „Continui așa” păstrează cotele', async () => {
    const { client, st } = serverFals()
    const u = await monteaza(client, { ...FACTURA, tva_pct: 0, articole: [art('1000.00', 21, 'Lucrări test A'), art('400.00', 0, 'Poziție test fără TVA')] })
    expect(ecran(u.d).eticheta).toBe('TVA (mixt):')
    await u.apasa(u.buton('Salvează + PDF'))
    expect(u.dialog().textContent).toContain('Rândurile cu valoare au cote de TVA diferite.')
    expect(u.dialog().textContent).not.toContain('Cel puțin un rând are TVA 0%')
    expect(u.scrieri(st)).toBe(0)
    await u.apasa(u.buton('Continui așa'))
    const [s] = u.salvari(st)
    expect(s.payload.tva_pct).toBe(0)
    expect(s.payload.articole.map(a => a.tva_pct)).toEqual([21, 0])
    expect(s.payload.tva).toBeCloseTo(210, 9)
    expect(pdf(u.d, h.html[0])).toEqual({ cote: ['21,00%', '0,00%'], tva: [nr2(210), '0,00'], eticheta: 'TVA :', sumaTva: `${nr2(210)} RON` })
  })

  it('lipsa cotei generale (null / necitibilă) → 21, iar rândurile fără cotă o moștenesc', async () => {
    for (const lipsa of [null, undefined, '', 'abc']) {
      const { client, st } = serverFals()
      const u = await monteaza(client, { ...FACTURA, tva_pct: lipsa, articole: [art('1000.00', undefined, 'Lucrări test A'), art('500.00', null, 'Lucrări test B')] })
      expect(ecran(u.d).eticheta).toBe('TVA 21%:')
      await u.apasa(u.buton('💾 Salvează'))
      expect(u.dialog()).toBeNull()
      const [s] = u.salvari(st)
      expect(s.payload.tva_pct).toBe(21)
      expect(s.payload.articole.map(a => a.tva_pct)).toEqual([21, 21])
      expect(s.payload.tva).toBeCloseTo(315, 9)
    }
  })

  it('factură cu cota 0: linia nouă primește 0', async () => {
    const { client, st } = serverFals()
    const u = await monteaza(client, { ...ZERO, articole: [art('1000.00', 0, 'Poziție test A')] })
    await u.apasa(u.buton('＋ Adaugă linie'))
    expect(ecran(u.d).coteRand).toEqual(['TVA 0%', 'TVA 0%'])
    expect(ecran(u.d).bife).toEqual([true, true])
    expect(u.scrieri(st)).toBe(0)
  })

  it('factură cu cota 0: debifarea „TVA 0” dă 21 (nu rămâne bifat), iar salvarea cere confirmare', async () => {
    const { client, st } = serverFals()
    const u = await monteaza(client, { ...ZERO, articole: [art('1000.00', 0, 'Poziție test A'), art('500.00', 0, 'Poziție test B')] })
    const bifa = [...u.d.querySelectorAll('label')].find(l => l.textContent.includes('TVA 0 / neimpozabil')).querySelector('input')
    await u.act(async () => { u.click(bifa) })
    expect(ecran(u.d)).toMatchObject({ coteRand: ['TVA 21%', 'TVA 0%'], bife: [false, true], tva: leiEcran(210), eticheta: 'TVA (mixt):' })
    await u.apasa(u.buton('💾 Salvează'))
    expect(u.dialog().textContent).toContain('Rândurile cu valoare au cote de TVA diferite.')
    expect(u.scrieri(st)).toBe(0)
    await u.apasa(u.buton('Continui așa'))
    expect(u.salvari(st)[0].payload.articole.map(a => a.tva_pct)).toEqual([21, 0])
    expect(u.salvari(st)[0].payload.tva_pct).toBe(0)
  })
})

// ── Două generări concurente ale ACELEIAȘI facturi, din două ferestre (review #1504 r2 P1) ────────────────────────────
// Server fals CU STARE: rândul facturii (fiecare salvare = versiune nouă, legarea = CAS pe versiune) + bucketul
// (upsert:false refuză o cale existentă, upsert:true suprascrie — ca Storage). Upload-ul ferestrei A e ținut la poartă.
function serverCuStare({ row, obiecte, poartaUpload }) {
  const st = { row, obiecte, upload: [], sterse: [], nrVersiune: 0 }
  const client = {
    from: tabel => {
      const c = { tabel, filtre: {}, op: 'select' }
      const q = {
        select: s => { if (c.op !== 'select') c.select = s; return q }, order: () => q, limit: () => q, neq: () => q, in: () => q,
        eq: (k, v) => { c.filtre[k] = v; return q }, single: () => q, maybeSingle: () => q,
        insert: p => { c.op = 'insert'; c.payload = p; return q },
        update: p => { c.op = 'update'; c.payload = p; return q },
        then: (res, rej) => {
          let r = { data: [], error: null, status: 200 }
          if (c.tabel === 'facturi_emise' && c.op === 'update' && 'pdf_path' in c.payload) {
            const ok = st.row.id === c.filtre.id && st.row.updated_at === c.filtre.updated_at
            if (ok) Object.assign(st.row, c.payload)
            r = { data: ok ? [{ id: st.row.id }] : [], error: null, status: 200 }
          } else if (c.tabel === 'facturi_emise' && c.op === 'update') {
            st.row.updated_at = `2026-12-24T07:00:0${++st.nrVersiune}.000001+00:00`   // versiunea scrisă de server
            r = { data: [{ id: st.row.id, updated_at: st.row.updated_at }], error: null, status: 200 }
          } else if (c.op !== 'select') r = { data: null, error: null, status: 204 }
          return Promise.resolve(r).then(res, rej)
        },
      }
      return q
    },
    rpc: () => Promise.resolve({ data: null, error: null }),
    storage: () => ({
      upload: async (cale, blob, opt) => {
        st.upload.push({ cale, blob, opt })
        const p = poartaUpload(st.upload.length); if (p) await p
        if (st.obiecte.has(cale) && !opt?.upsert) return { data: null, error: { message: 'The resource already exists', statusCode: '409' } }
        st.obiecte.set(cale, blob)
        return { data: { path: cale }, error: null }
      },
      remove: async cai => { st.sterse.push(...cai); return { data: cai.filter(c => st.obiecte.delete(c)).map(name => ({ name })), error: null } },
    }),
  }
  return { client, st }
}

dom(numeDom('FacturaModal: două generări concurente ale aceleiași facturi (jsdom + react-dom)'), () => {
  it('A salvează, B salvează + leagă + trimite; upload-ul întârziat al lui A termină ultimul → pdf_path = PDF-ul lui B, conținut neatins, fără email pentru A', async () => {
    const poartaA = amana()
    const { client, st } = serverCuStare({
      row: { ...FACTURA }, obiecte: new Map([[FACTURA.pdf_path, 'PDF legat inainte']]),
      poartaUpload: n => (n === 1 ? poartaA.p : null),     // primul upload = al ferestrei A
    })
    h.client = client
    const j = new JSDOM('<!doctype html><div id="a"></div><div id="b"></div>', { pretendToBeVisual: true })
    const vechi = { window: globalThis.window, document: globalThis.document, raf: globalThis.requestAnimationFrame, fetch: globalThis.fetch }
    const fetch = vi.fn(async () => ({ ok: true, json: async () => ({ destinatari: ['test@exemplu.ro'] }) }))
    const alert = vi.fn()
    const descarcari = []
    j.window.alert = alert
    j.window.HTMLAnchorElement.prototype.click = function () { descarcari.push(this.download) }
    Object.assign(globalThis, { window: j.window, document: j.window.document, requestAnimationFrame: cb => Promise.resolve().then(cb), fetch })
    globalThis.IS_REACT_ACT_ENVIRONMENT = true
    const { createRoot } = await import('react-dom/client')
    const act = React.act || (await import('react-dom/test-utils')).act
    const d = j.window.document
    const f = {}
    for (const k of ['a', 'b']) {
      f[k] = { el: d.getElementById(k), toast: vi.fn(), onSaved: vi.fn(), root: createRoot(d.getElementById(k)) }
      await act(async () => {
        f[k].root.render(<FacturaModal item={FACTURA} beneficiariLista={[]} profileId={null} onClose={() => {}} onSaved={f[k].onSaved} showToast={f[k].toast} />)
      })
    }
    const liber = k => ![...f[k].el.querySelectorAll('button')].some(b => b.textContent.includes('⏳'))
    curata.push(() => {
      for (const k of ['a', 'b']) act(() => f[k].root.unmount())
      Object.assign(globalThis, { window: vechi.window, document: vechi.document, requestAnimationFrame: vechi.raf, fetch: vechi.fetch })
    })
    const asteaptaPana = async (pana, ms = 5000) => {
      const t0 = Date.now()
      for (;;) {
        await act(async () => { await new Promise(r => setTimeout(r, 5)) })
        if (pana()) return
        if (Date.now() - t0 > ms) throw new Error('timp depășit la așteptare')
      }
    }
    const apasaPdf = async k => {
      const b = [...f[k].el.querySelectorAll('button')].find(x => x.textContent.includes('Salvează + PDF'))
      await act(async () => { b.dispatchEvent(new j.window.MouseEvent('click', { bubbles: true })) })
    }
    const mesaje = k => f[k].toast.mock.calls.map(c => c[0])

    // 1) A: salvează (versiunea 1) și începe upload-ul, care rămâne la poartă
    await apasaPdf('a')
    await asteaptaPana(() => st.upload.length === 1)
    // 2) B: salvează (versiunea 2), urcă, leagă, descarcă, trimite emailul — totul cât A încă urcă
    await apasaPdf('b')
    await asteaptaPana(() => fetch.mock.calls.length === 1 && liber('b'))
    const caleB = st.upload[1].cale, blobB = st.upload[1].blob
    expect(st.row.pdf_path).toBe(caleB)
    // 3) abia acum termină upload-ul lui A (date vechi)
    await act(async () => { poartaA.res() })
    await asteaptaPana(() => liber('a') && f.a.onSaved.mock.calls.length > 0)

    const caleA = st.upload[0].cale
    expect(caleA).not.toBe(caleB)                                          // fiecare generare are obiectul ei
    expect(caleA.split('/').pop()).toBe(caleB.split('/').pop())            // același nume de fișier (= numele de pe NAS)
    expect(st.upload.every(u => u.opt?.upsert === false)).toBe(true)
    expect(st.row.pdf_path).toBe(caleB)                                    // rândul arată PDF-ul bun
    expect(st.row.nas_synced).toBe(false)                                  // și îl trimite din nou pe NAS
    expect(st.obiecte.get(caleB)).toBe(blobB)                              // conținutul PDF-ului bun: neatins
    expect(st.obiecte.has(caleA)).toBe(false)                              // fișierul generării vechi: șters (best-effort)
    expect(st.sterse).toEqual([caleA])                                     // și numai el
    expect(st.obiecte.get(FACTURA.pdf_path)).toBe('PDF legat inainte')    // PDF-ul legat înainte de ambele: neatins
    expect(fetch).toHaveBeenCalledTimes(1)                                 // un singur email: al lui B
    expect(JSON.parse(fetch.mock.calls[0][1].body)).toMatchObject({ factura_id: 42 })
    expect(descarcari).toEqual([caleB.split('/').pop()])                   // descărcare doar la B
    expect(mesaje('b').some(m => m.startsWith('PDF generat'))).toBe(true)
    expect(mesaje('a').some(m => m.startsWith('PDF generat'))).toBe(false)
    expect(mesaje('a').some(m => m.includes('modificată între timp') && m.includes('Emailul NU a fost trimis'))).toBe(true)
    expect(alert).toHaveBeenCalledTimes(1)
  })
})
