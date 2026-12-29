// TKT-2026-0424 — test de ecran: CTC → Arhivă comenzi, „ZIP calitate” → „doar noi” → „nimic nou” și filtrul pe proiect.
// Montat cu react-dom în jsdom, cu un client Supabase FALS (tabele în memorie + Storage simulat) și un localStorage fals. Fără rețea,
// date inventate; valorile așteptate sunt scrise de mână (L25).
// jsdom nu e dependență a proiectului: se caută în node_modules sau în REDARI_JSDOM_DIR. Fără el, suita e SĂRITĂ VIZIBIL.
import React from 'react'
import { afterEach, describe, it, expect, vi } from 'vitest'
import { createRequire } from 'node:module'
import path from 'node:path'
import JSZip from 'jszip'

// clientul real nu se construiește în test (fără .env): componenta primește clientul fals prin prop
// (CTC.jsx aduce și celelalte file ale modulului; unele își fac propriul client la import — aici un obiect gol, nefolosit de Arhivă)
vi.mock('../lib/supabase.js', () => ({ supabase: null }))
vi.mock('@supabase/supabase-js', () => ({ createClient: () => ({}) }))
vi.mock('../lib/storageRls.js', () => ({ instrumenteazaStorageRls: c => c }))
import { ArhivaComenzi } from '../CTC.jsx'

let JSDOM = null
const surse = [import.meta.url, process.env.REDARI_JSDOM_DIR && path.join(process.env.REDARI_JSDOM_DIR, 'package.json')].filter(Boolean)
for (const s of surse) { try { JSDOM = createRequire(s)('jsdom').JSDOM; break } catch { /* următoarea sursă */ } }
const MOTIV_SARIT = 'SĂRIT: lipsește jsdom (nu e dependență a proiectului; rulează cu REDARI_JSDOM_DIR=<dir cu jsdom instalat>)'
if (!JSDOM) console.warn(`[CtcArhivaComenzi.test] ${MOTIV_SARIT}`)
const dom = JSDOM ? describe : describe.skip
const numeDom = t => (JSDOM ? t : `${t} — ${MOTIV_SARIT}`)

const AZI = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Bucharest', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date())
const MEM = 'ctc_arhiva_calitate_descarcate_v1'

// client fals: from(t).select().order().limit().gt() pe tabele în memorie + storage.download(path) din `fisiere` (obiect mutabil)
function clientFals({ tabele, fisiere = {}, eroarePe = null }) {
  const descarcari = []
  return {
    descarcari,
    from(t) {
      const st = { gt: null, limit: Infinity }
      const q = {
        select: () => q, order: () => q,
        limit(n) { st.limit = n; return q },
        gt(_c, u) { st.gt = u; return q },
        then(res, rej) {
          if (eroarePe === t) return Promise.resolve({ data: null, error: { message: `eroare ${t}` } }).then(res, rej)
          const data = (tabele[t] || []).filter(r => st.gt == null || r.id > st.gt).sort((a, b) => a.id - b.id).slice(0, st.limit).map(r => ({ ...r }))
          return Promise.resolve({ data, error: null }).then(res, rej)
        },
      }
      return q
    },
    storage: {
      from: (bucket) => ({
        download: async (p) => {
          descarcari.push([bucket, p])
          const r = fisiere[p]
          if (typeof r === 'function') return r()
          if (r instanceof Error) throw r
          return r ?? { data: null, error: { message: 'Object not found' } }
        },
        createSignedUrl: async () => ({ data: null, error: null }),
      }),
    },
  }
}
const ok = (text) => ({ data: new Blob([text], { type: 'application/pdf' }), error: null })
const lipsa = () => ({ data: null, error: { message: 'Object not found' } })

function depozitFals(initial = {}) {
  const m = new Map(Object.entries(initial))
  const apeluri = []
  return {
    m, apeluri,
    getItem(k) { apeluri.push(['get', k]); return m.has(k) ? m.get(k) : null },
    setItem(k, v) { apeluri.push(['set', k]); m.set(k, String(v)) },
  }
}

const D = (id, comanda_id, tip, fisier_nume, uploadat_la) => ({ id, comanda_id, tip, fisier_nume, fisier_path: `d/${id}.pdf`, uploadat_la })
const TABELE = () => ({
  comenzi_furnizor_documente: [
    D(1, 10, 'calitate', 'cert1.pdf', '2026-12-10T08:00:00+00:00'),
    D(2, 10, 'declaratie', 'decl.pdf', '2026-12-09T08:00:00+00:00'),
    D(3, 11, 'aviz', 'aviz.pdf', '2026-12-08T08:00:00+00:00'),
    D(4, 10, 'factura', 'fact.pdf', '2026-12-07T08:00:00+00:00'),
    D(5, 10, 'altele', 'alt.pdf', '2026-12-06T08:00:00+00:00'),
    D(6, 12, 'calitate', 'cert2.pdf', '2026-12-05T08:00:00+00:00'),
    D(7, 99, 'calitate', 'cert3.pdf', '2026-12-04T08:00:00+00:00'),   // comandă negăsită → „Fără proiect”
  ],
  comenzi_furnizor: [
    { id: 10, numar_comanda: 'C-10', furnizor_id: 7, proiect_id: 1 },
    { id: 11, numar_comanda: 'C-11', furnizor_id: 8, proiect_id: 1 },
    { id: 12, numar_comanda: 'C-12', furnizor_id: 7, proiect_id: 2 },
  ],
  logistica_furnizori: [{ id: 7, nume: 'Furnizor A' }, { id: 8, nume: 'Furnizor B' }],
  executie_proiecte: [{ id: 1, cod_intern: 'PR-1', nume: 'Lucrare 1' }, { id: 2, cod_intern: 'PR-2', nume: 'Lucrare 2' }],
})

async function continutZip(blob) {
  const z = await JSZip.loadAsync(await blob.arrayBuffer())
  const out = {}
  for (const n of Object.keys(z.files).sort()) if (!z.files[n].dir) out[n] = await z.file(n).async('string')
  return out
}

let curata = []
afterEach(() => { [...curata].reverse().forEach(f => f()); curata = [] })

async function monteaza({ utilizator = 'u1', tabele = TABELE(), fisiere = {}, storage = depozitFals(), eroarePe = null } = {}) {
  const sb = clientFals({ tabele, fisiere, eroarePe })
  const descarcate = []
  const j = new JSDOM('<!doctype html><div id="r"></div>', { url: 'https://erp.invalid/' })
  const vechi = { window: globalThis.window, document: globalThis.document }
  Object.assign(globalThis, { window: j.window, document: j.window.document })
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  const { createRoot } = await import('react-dom/client')
  const act = React.act || (await import('react-dom/test-utils')).act
  const d = j.window.document
  const root = createRoot(d.getElementById('r'))
  const asteapta = async () => { await act(async () => { for (let i = 0; i < 60; i++) await Promise.resolve() }) }
  await act(async () => {
    root.render(<ArhivaComenzi utilizator={utilizator} client={sb} storage={storage} descarca={(blob, nume) => descarcate.push({ blob, nume })} />)
  })
  await asteapta()
  curata.push(() => { act(() => root.unmount()); Object.assign(globalThis, vechi) })
  // așteaptă (cu timp real: JSZip lucrează pe timere) până e îndeplinită condiția
  const asteptaPana = async (cond) => {
    for (let i = 0; i < 300 && !cond(); i++) await act(async () => { await new Promise(r => setTimeout(r, 5)) })
    expect(cond()).toBe(true)
  }
  const lucrare = (cheie) => d.querySelector(`[data-lucrare="${cheie}"]`)
  const antet = (cheie) => lucrare(cheie)?.firstElementChild.textContent ?? null
  const buton = (cheie, re) => [...(lucrare(cheie)?.querySelectorAll('button') || [])].find(b => re.test(b.textContent))
  const marcaje = (cheie) => lucrare(cheie).querySelectorAll('[data-descarcat]').length
  const lucrari = () => [...d.querySelectorAll('[data-lucrare]')].map(e => e.getAttribute('data-lucrare'))
  const click = async (el) => { await act(async () => { el.click() }); await asteapta() }
  // filtrele de tip: <button><span>emoji</span>{eticheta}<span>număr</span></button>
  const chip = (eticheta) => {
    const b = [...d.querySelectorAll('button')].find(x => x.childNodes[1]?.textContent === eticheta && x.lastElementChild)
    return b ? Number(b.lastElementChild.textContent) : null
  }
  const select = () => d.querySelector('select[aria-label="Filtru pe proiect"]')
  const alege = async (v) => {
    const el = select()
    await act(async () => {
      Object.getOwnPropertyDescriptor(j.window.HTMLSelectElement.prototype, 'value').set.call(el, v)
      el.dispatchEvent(new j.window.Event('change', { bubbles: true }))
    })
    await asteapta()
  }
  const text = () => d.body.textContent
  const eveniment = async (key) => { await act(async () => { j.window.dispatchEvent(new j.window.StorageEvent('storage', { key })) }); await asteapta() }
  return { d, sb, descarcate, storage, asteptaPana, lucrare, antet, buton, marcaje, lucrari, click, chip, select, alege, text, eveniment }
}

dom(numeDom('CTC Arhivă — ZIP calitate și „doar noi”'), () => {
  it('toate → doar noi → nimic nou; cele eșuate rămân noi; doar calitate / declarații / avize, pe dosare', async () => {
    const fisiere = { 'd/1.pdf': ok('c1'), 'd/2.pdf': lipsa(), 'd/3.pdf': ok('a3'), 'd/6.pdf': ok('c6') }
    const e = await monteaza({ fisiere })
    expect(e.lucrari()).toEqual(['p1', 'p2', 'fara_proiect'])
    expect(e.antet('p1')).toContain('🗜 ZIP facturi (1)')
    expect(e.antet('p1')).toContain('🗜 ZIP calitate (3)')
    expect(e.antet('p1')).not.toContain('doar noi')
    expect(e.antet('p1')).not.toContain('nimic nou')
    expect(e.antet('p2')).toContain('🗜 ZIP calitate (1)')
    expect(e.antet('fara_proiect')).not.toContain('ZIP')
    expect(e.marcaje('p1')).toBe(0)

    await e.click(e.buton('p1', /ZIP calitate/))
    await e.asteptaPana(() => e.descarcate.length === 1)
    expect(e.descarcate[0].nume).toBe(`Calitate_PR-1_${AZI}.zip`)
    expect(Object.keys(await continutZip(e.descarcate[0].blob))).toEqual([
      '000_EROARE_fisiere_necitite.txt', 'Avize/Furnizor_B_C-11_aviz.pdf', 'Calitate/Furnizor_A_C-10_cert1.pdf',
    ])
    await e.asteptaPana(() => e.text().includes('ZIP gata pentru „PR-1”, dar 1 din 3 fișiere nu s-au putut citi'))
    // memoria: doar id-urile puse efectiv (1 și 3); declarația eșuată (2) rămâne nouă
    expect([...e.storage.m.keys()].filter(k => k.startsWith(MEM))).toEqual([`${MEM}:u1:p1:1`, `${MEM}:u1:p1:3`])
    expect(e.antet('p1')).toContain('🆕 doar noi (1)')
    expect(e.marcaje('p1')).toBe(2)
    expect(e.marcaje('p2')).toBe(0)

    fisiere['d/2.pdf'] = ok('d2')
    await e.click(e.buton('p1', /doar noi/))
    await e.asteptaPana(() => e.descarcate.length === 2)
    expect(e.descarcate[1].nume).toBe(`Calitate_noi_PR-1_${AZI}.zip`)
    expect(await continutZip(e.descarcate[1].blob)).toEqual({ 'Declaratii/Furnizor_A_C-10_decl.pdf': 'd2' })
    await e.asteptaPana(() => e.text().includes('ZIP gata pentru „PR-1”: 1 document nou.'))
    expect(e.antet('p1')).toContain('nimic nou de la ultima descărcare')
    expect(e.antet('p1')).not.toContain('doar noi')
    expect(e.marcaje('p1')).toBe(3)
    // s-au cerut doar documentele de calitate ale lucrării (factura 4 și „altele” 5 nu), din bucket-ul arhivei
    expect(e.sb.descarcari).toEqual([
      ['comenzi-furnizor', 'd/1.pdf'], ['comenzi-furnizor', 'd/2.pdf'], ['comenzi-furnizor', 'd/3.pdf'], ['comenzi-furnizor', 'd/2.pdf'],
    ])
  })

  it('document încărcat ulterior cu dată veche = nou; alt utilizator nu vede memoria primului', async () => {
    const storage = depozitFals({ [`${MEM}:u1:p1:1`]: '1', [`${MEM}:u1:p1:2`]: '1', [`${MEM}:u1:p1:3`]: '1' })
    const tabele = TABELE()
    tabele.comenzi_furnizor_documente.push(D(8, 10, 'calitate', 'cert vechi.pdf', '2020-01-01T08:00:00+00:00'))
    const e = await monteaza({ tabele, storage })
    expect(e.antet('p1')).toContain('🗜 ZIP calitate (4)')
    expect(e.antet('p1')).toContain('🆕 doar noi (1)')
    expect(e.marcaje('p1')).toBe(3)
    const alt = await monteaza({ utilizator: 'u2', tabele, storage })
    expect(alt.antet('p1')).toContain('🗜 ZIP calitate (4)')
    expect(alt.antet('p1')).not.toContain('doar noi')
    expect(alt.antet('p1')).not.toContain('nimic nou')
    expect(alt.marcaje('p1')).toBe(0)
  })

  it('alt tab a descărcat între timp: „doar noi” spune că nu e nimic nou; evenimentul storage împrospătează singur (Jak r1)', async () => {
    const storage = depozitFals({ [`${MEM}:u1:p1:1`]: '1', [`${MEM}:u1:p1:2`]: '1' })
    const e = await monteaza({ storage })
    expect(e.antet('p1')).toContain('🆕 doar noi (1)')
    storage.m.set(`${MEM}:u1:p1:3`, '1')
    await e.click(e.buton('p1', /doar noi/))
    expect(e.text()).toContain('„PR-1”: nimic nou de la ultima descărcare.')
    expect(e.antet('p1')).not.toContain('doar noi')
    expect(e.descarcate).toEqual([])
    storage.m.set(`${MEM}:u1:p2:6`, '1')
    expect(e.marcaje('p2')).toBe(0)
    await e.eveniment(`${MEM}:u1:p2:6`)
    expect(e.marcaje('p2')).toBe(1)
    expect(e.antet('p2')).toContain('nimic nou de la ultima descărcare')
  })

  it('memorie care nu se poate citi (stocarea blocată) = nimic descărcat, fără eroare în ecran', async () => {
    const e = await monteaza({ storage: { getItem() { throw new Error('SecurityError') }, setItem() { throw new Error('SecurityError') } } })
    expect(e.antet('p1')).toContain('🗜 ZIP calitate (3)')
    expect(e.antet('p1')).not.toContain('doar noi')
    expect(e.marcaje('p1')).toBe(0)
    expect(e.text()).not.toContain('⚠️')
  })

  it('fără utilizator cunoscut: ZIP-ul merge, memoria nu se citește și nu se scrie', async () => {
    const storage = depozitFals({ [`${MEM}:null:p1:1`]: '1' })
    const e = await monteaza({ utilizator: null, storage, fisiere: { 'd/1.pdf': ok('c1'), 'd/2.pdf': ok('d2'), 'd/3.pdf': ok('a3') } })
    expect(e.marcaje('p1')).toBe(0)
    await e.click(e.buton('p1', /ZIP calitate/))
    await e.asteptaPana(() => e.descarcate.length === 1)
    await e.asteptaPana(() => e.text().includes('ZIP gata pentru „PR-1”: 3 documente de calitate.'))
    expect(e.antet('p1')).not.toContain('doar noi')
    expect(e.antet('p1')).not.toContain('nimic nou')
    expect(storage.apeluri).toEqual([])
  })

  it('un singur ZIP odată: cât lucrează, celelalte butoane sunt oprite', async () => {
    let elibereaza
    const fisiere = { 'd/1.pdf': () => new Promise(r => { elibereaza = () => r(ok('c1')) }), 'd/2.pdf': ok('d2'), 'd/3.pdf': ok('a3'), 'd/6.pdf': ok('c6') }
    const e = await monteaza({ fisiere })
    await e.click(e.buton('p1', /ZIP calitate/))
    await e.asteptaPana(() => e.sb.descarcari.length === 1)
    expect(e.antet('p1')).toContain('⏳ Se descarcă 1/3')
    expect(e.buton('p1', /ZIP facturi/).disabled).toBe(true)
    expect(e.buton('p2', /ZIP calitate/).disabled).toBe(true)
    await e.click(e.buton('p2', /ZIP calitate/))
    expect(e.sb.descarcari).toEqual([['comenzi-furnizor', 'd/1.pdf']])
    elibereaza()
    await e.asteptaPana(() => e.descarcate.length === 1)
    await e.asteptaPana(() => !e.buton('p2', /ZIP calitate/).disabled)
    expect(e.antet('p1')).toContain('nimic nou de la ultima descărcare')
  })

  it('arhiva necitită complet → fără butoane ZIP, eroarea afișată', async () => {
    const e = await monteaza({ eroarePe: 'comenzi_furnizor' })
    expect(e.lucrari()).toEqual([])
    expect(e.text()).toContain('Arhiva nu s-a putut citi complet (eroare comenzi_furnizor)')
    expect(e.text()).not.toContain('ZIP calitate')
  })
})

dom(numeDom('CTC Arhivă — filtrul pe proiect'), () => {
  it('lista proiectelor cu numărul lor; alegerea filtrează lucrările și contoarele de tip și se ține minte pe utilizator', async () => {
    const storage = depozitFals()
    const e = await monteaza({ storage })
    expect([...e.select().options].map(o => [o.value, o.textContent])).toEqual([['toate', 'Toate proiectele'], ['p1', 'PR-1 (5)'], ['p2', 'PR-2 (1)']])
    expect([e.chip('Toate'), e.chip('Calitate'), e.chip('Factură'), e.chip('Aviz')]).toEqual([7, 3, 1, 1])
    await e.alege('p2')
    expect(e.lucrari()).toEqual(['p2'])
    expect([e.chip('Toate'), e.chip('Calitate'), e.chip('Factură'), e.chip('Aviz')]).toEqual([1, 1, 0, 0])
    expect(storage.m.get('ctc_arhiva_filtru_proiect_v1:u1')).toBe('p2')

    const iar = await monteaza({ storage })
    expect(iar.select().value).toBe('p2')
    expect(iar.lucrari()).toEqual(['p2'])
    const alt = await monteaza({ storage, utilizator: 'u2' })
    expect(alt.select().value).toBe('toate')
    expect(alt.lucrari()).toEqual(['p1', 'p2', 'fara_proiect'])
  })

  it('proiectul salvat care nu mai are documente → „Toate proiectele”', async () => {
    const storage = depozitFals({ 'ctc_arhiva_filtru_proiect_v1:u1': 'p2' })
    const tabele = TABELE()
    tabele.comenzi_furnizor_documente = tabele.comenzi_furnizor_documente.filter(r => r.id !== 6)
    const e = await monteaza({ storage, tabele })
    expect(e.select().value).toBe('toate')
    expect([...e.select().options].map(o => o.value)).toEqual(['toate', 'p1'])
    expect(e.lucrari()).toEqual(['p1', 'fara_proiect'])
  })
})
