// Teste de componentă pentru Arhiva avizelor (tichetele 0416 / 0417): avizele ERP + avizele ISTORICE grupate din eticheta de pe bucăți.
// Componenta reală montată cu react-dom în jsdom, cu un client Supabase FALS (fără rețea, date inventate: proiect 1, tronsoanele 5 / 6,
// depozitul 3). jsdom nu e dependență a proiectului (ca la src/IzoExportInventarModal.test.jsx): se caută în node_modules sau în
// REDARI_JSDOM_DIR. Fără el, suita e SĂRITĂ VIZIBIL.
import React from 'react'
import { afterEach, describe, it, expect, vi } from 'vitest'
import { createRequire } from 'node:module'
import path from 'node:path'

const st = vi.hoisted(() => ({ tabele: {}, cereri: [], rpc: [], erori: {}, poarta: null }))
vi.mock('html2canvas', () => ({ default: vi.fn() }))
vi.mock('jspdf', () => ({ jsPDF: vi.fn() }))
vi.mock('./lib/supabase.js', () => ({
  supabase: {
    from: tabel => {
      const c = { tabel, select: null, eq: [], not: [], gt: null, in: null, order: null, range: null, limit: null }
      const raspuns = () => {
        if (st.erori[tabel]) return { data: null, error: { message: st.erori[tabel] } }
        // Ca PostgREST: ordinea pe id, plafonul max-rows = 1000 (o pagină mai mare vine trunchiată).
        const toate = (st.tabele[tabel] || []).filter(r => c.eq.every(([k, v]) => String(r[k] ?? '') === String(v)) && (!c.gt || r[c.gt[0]] > c.gt[1])
          && (!c.in || c.in[1].map(String).includes(String(r[c.in[0]])))).sort((a, b) => (c.order === 'id' ? a.id - b.id : 0))
        const rows = (c.range ? toate.slice(c.range[0], c.range[1] + 1) : toate.slice(0, c.limit ?? Infinity)).slice(0, 1000)
        return { data: rows.map(r => ({ ...r })), error: null }
      }
      const q = {
        select: s => { c.select = s; return q }, eq: (k, v) => { c.eq.push([k, v]); return q }, not: (k, op, v) => { c.not.push([k, op, v]); return q },
        gt: (k, v) => { c.gt = [k, v]; return q }, in: (k, v) => { c.in = [k, v]; return q }, order: k => { c.order = k; return q },
        range: (a, b) => { c.range = [a, b]; return q }, limit: n => { c.limit = n; return q },
        then: (res, rej) => {
          st.cereri.push(c)
          // poarta(c) poate întoarce o promisiune: răspunsul cererii așteaptă (curse între încărcări)
          const p = st.poarta?.(c)
          return (p ? p.then(raspuns) : Promise.resolve(raspuns())).then(res, rej)
        },
      }
      return q
    },
    rpc: (nume, args) => { st.rpc.push([nume, args]); return Promise.resolve({ data: null, error: { message: 'nu se cheamă' } }) },
    storage: { from: () => ({ createSignedUrl: () => Promise.resolve({ data: null, error: { message: 'nu' } }) }) },
    auth: { getUser: () => Promise.resolve({ data: { user: { id: 'u-gestionar' } } }) },
  },
}))
import { ArhivaAvize } from './izoAvizIesire.jsx'

let JSDOM = null
const surse = [import.meta.url, process.env.REDARI_JSDOM_DIR && path.join(process.env.REDARI_JSDOM_DIR, 'package.json')].filter(Boolean)
for (const s of surse) { try { JSDOM = createRequire(s)('jsdom').JSDOM; break } catch { /* următoarea sursă */ } }
const MOTIV_SARIT = 'SĂRIT: lipsește jsdom (nu e dependență a proiectului; rulează cu REDARI_JSDOM_DIR=<dir cu jsdom instalat>)'
if (!JSDOM) console.warn(`[izoAvizArhivaIstorice.test] ${MOTIV_SARIT}`)
const dom = JSDOM ? describe : describe.skip

const AVIZ_ERP = { id: 'a1', proiect_id: 1, depozit_id: 3, tronson_id: 5, serie: 'CJPT', numar: 12, nr_complet: 'CJPT 0012', data_aviz: '2026-12-10',
  emis_de: 'u-gestionar', emis_la: '2026-12-10T08:00:00Z', sofer_employee_id: 9, sofer_extern_nume: null, nr_auto: 'PH 01 ABC', antet: { sofer_nume: 'POPESCU ION' },
  total_bucati: 2, total_m: 24, total_kg: 1000, stare: 'emis', pdf_path: '1/CJPT-12.pdf' }
// Rândurile magazie_bucati, deja în forma selectului (aliasurile aviz / origine); proiectul 2 nu trebuie să apară.
const buc = (id, nr, data, extra = {}) => ({ id, proiect_id: 1, provenienta: 'beneficiar', parinte_id: null, serie: `TV${id}`, uid: `U${id}`, stare: 'pe_tronson', tronson_id: 5, depozit_id: null,
  lungime_mm: 12000, greutate_kg: 500, aviz: { nr, data }, origine: '3', ...extra })
const TABELE = () => ({
  izo_avize_iesire: [AVIZ_ERP],
  magazie_bucati: [buc(1, 'CJPT 0007', '2026-05-02'), buc(2, 'CJPT 0007', '2026-05-02', { tronson_id: 6 }), buc(3, 'CJPT 0007', '2026-05-02', { parinte_id: 2, lungime_mm: 4000 }),
    buc(4, 'CJPT 0008', '2026-05-04'), buc(5, 'ALT 1', '2026-05-04', { proiect_id: 2 })],
})

const curata = []
afterEach(() => { while (curata.length) curata.pop()() })

async function monteaza({ tabele = TABELE(), erori = {}, poarta = null, depozite = [{ id: 3, name: 'Depozit Nord' }] } = {}) {
  st.tabele = tabele; st.cereri = []; st.rpc = []; st.erori = erori; st.poarta = poarta
  const j = new JSDOM('<!doctype html><div id="r"></div>', { url: 'https://erp.invalid/' })
  const vechi = { window: globalThis.window, document: globalThis.document }
  Object.assign(globalThis, { window: j.window, document: j.window.document })
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  const { createRoot } = await import('react-dom/client')
  const { act } = await import('react')
  const mesaje = []
  const ui = { setMesaj: m => mesaje.push(m), run: fn => fn(() => true), busy: false }
  const root = createRoot(j.window.document.getElementById('r'))
  const randeaza = async proiectId => {
    await act(async () => {
      root.render(<ArhivaAvize ui={ui} proiectId={proiectId} depozite={depozite} tronsoane={[{ id: 5, cod: 'T5' }, { id: 6, cod: 'T6' }]} disabled={false} reincarca={0} />)
    })
    for (let i = 0; i < 5; i++) await act(async () => { await new Promise(r => setTimeout(r, 0)) })
  }
  await randeaza(1)
  curata.push(() => { act(() => root.unmount()); Object.assign(globalThis, vechi) })
  const d = j.window.document
  const text = () => d.body.textContent
  const randuri = () => [...d.querySelectorAll('tbody tr')].map(r => r.textContent)
  const alege = async (eticheta, valoare) => {
    const s = d.querySelector(`select[aria-label="${eticheta}"]`)
    await act(async () => { s.value = valoare; s.dispatchEvent(new j.window.Event('change', { bubbles: true })) })
  }
  const apasa = async txt => {
    const b = [...d.querySelectorAll('button')].find(x => x.textContent === txt)
    await act(async () => { b.dispatchEvent(new j.window.MouseEvent('click', { bubbles: true })) })
  }
  const asteapta = async () => { for (let i = 0; i < 5; i++) await act(async () => { await new Promise(r => setTimeout(r, 0)) }) }
  return { d, text, randuri, alege, apasa, mesaje, randeaza, asteapta }
}

dom('ArhivaAvize: avizele istorice de pe hârtie', () => {
  it('citește doar bucățile proiectului cu etichetă de aviz, din registru, pe pagini, cu eticheta din atribute', async () => {
    await monteaza()
    const c = st.cereri.filter(x => x.tabel === 'magazie_bucati')
    expect(c).toHaveLength(2)
    for (const x of c) {
      expect(x.eq).toEqual([['proiect_id', 1], ['provenienta', 'beneficiar']])
      expect(x.not).toEqual([['tip_cod', 'is', null], ['atribute->aviz_iesire', 'is', null]])
      expect(x.select).toContain('aviz:atribute->aviz_iesire')
      expect(x.order).toBe('id')
      expect(x.limit).toBe(1000)
    }
    // keyset: a doua pagină pornește după ultimul id al primei (4 pe proiectul 1) și e goală
    expect([c[0].gt, c[1].gt]).toEqual([null, ['id', 4]])
    expect(st.rpc).toEqual([])
  })
  it('peste plafonul de 1000 de rânduri pe cerere: toate bucățile intră în totaluri (keyset până la pagina goală)', async () => {
    const multe = Array.from({ length: 2345 }, (_, i) => buc(i + 1, i < 2000 ? 'MARE 1' : 'MARE 2', '2026-06-01', { lungime_mm: 1000, greutate_kg: 1 }))
    const { randuri } = await monteaza({ tabele: { izo_avize_iesire: [], magazie_bucati: multe } })
    expect(randuri()).toHaveLength(2)
    expect(randuri()[0]).toMatch(/^MARE 12026-06-01T5Depozit Nord20002\.000,002\.000istoric/)
    expect(randuri()[1]).toMatch(/^MARE 22026-06-01T5Depozit Nord345345,00345istoric/)
    expect(st.cereri.filter(x => x.tabel === 'magazie_bucati')).toHaveLength(4)
  })
  it('arată ERP + istorice grupate pe număr (bucăți, m, kg, tronsoane, depozit), eticheta „istoric”, fără PDF / anulare pe ele', async () => {
    const { text, randuri, d } = await monteaza()
    expect(text()).toContain('Arhiva avizelor de ieșire (1 + 2 istorice)')
    expect(text()).toContain('Avize istorice (de pe hârtie, trecute pe țevi) · 2')
    const r = randuri()
    expect(r[0]).toContain('CJPT 0012')
    // CJPT 0008 (04.05) înaintea CJPT 0007 (02.05); copilul tăiat (3) nu dublează: 2 bucăți, 24 m, 1.000 kg
    expect(r[1]).toMatch(/^CJPT 00082026-05-04T5Depozit Nord112,00500istoric \(fără PDF din ERP\)Vezi bucățile$/)
    expect(r[2]).toMatch(/^CJPT 00072026-05-02T5, T6Depozit Nord224,001\.000istoric \(fără PDF din ERP\)Vezi bucățile$/)
    expect(text()).not.toContain('ALT 1')
    const butoane = [...d.querySelectorAll('tbody tr')].slice(1).flatMap(x => [...x.querySelectorAll('button')].map(b => b.textContent))
    expect(butoane).toEqual(['Vezi bucățile', 'Vezi bucățile'])
  })
  it('filtrul „Istorice” ascunde avizele ERP; „Emise” ascunde istoricele; tronsonul și perioada se aplică și istoricelor', async () => {
    const { text, randuri, alege } = await monteaza()
    await alege('Filtru stare', 'istoric')
    expect(text()).not.toContain('CJPT 0012')
    expect(randuri().map(x => x.slice(0, 9))).toEqual(['CJPT 0008', 'CJPT 0007'])
    await alege('Filtru tronson', '6')
    expect(randuri().map(x => x.slice(0, 9))).toEqual(['CJPT 0007'])
    await alege('Filtru tronson', '')
    await alege('Filtru stare', 'emis')
    expect(text()).not.toContain('Avize istorice')
    expect(randuri().map(x => x.slice(0, 9))).toEqual(['CJPT 0012'])
  })
  it('aviz doar cu curbe: „—” la m și numărul de curbe; amestec: m + curbe + fără lungime', async () => {
    const { randuri } = await monteaza({ tabele: { izo_avize_iesire: [], magazie_bucati: [
      buc(1, 'CJPT 0036', '2026-11-20', { tip_cod: 'curba', lungime_mm: null }), buc(2, 'CJPT 0036', '2026-11-20', { tip_cod: 'curba', lungime_mm: null }),
      buc(3, 'CJPJ 0001', '2026-11-19', { tip_cod: 'curba', lungime_mm: null }), buc(4, 'CJPJ 0001', '2026-11-19', { tip_cod: 'teava' }), buc(5, 'CJPJ 0001', '2026-11-19', { tip_cod: 'teava', lungime_mm: null })] } })
    expect(randuri()[0]).toMatch(/^CJPT 00362026-11-20T5Depozit Nord2— · 2 curbe1\.000istoric/)
    expect(randuri()[1]).toMatch(/^CJPJ 00012026-11-19T5Depozit Nord312,00 · 1 curbă · 1 fără lungime1\.500istoric/)
  })
  it('„Vezi bucățile” arată seriile bucăților care au ieșit pe aviz', async () => {
    const { randuri, apasa } = await monteaza()
    await apasa('Vezi bucățile')
    expect(randuri()[2]).toBe('TV4')
    await apasa('Ascunde bucățile')
    expect(randuri()).toHaveLength(3)
  })
  it('eroarea la istorice se vede separat și nu ascunde avizele ERP', async () => {
    const { text, randuri } = await monteaza({ erori: { magazie_bucati: 'permission denied' } })
    expect(text()).toContain('Avizele istorice nu s-au putut citi')
    expect(randuri()[0]).toContain('CJPT 0012')
  })
  it('eroarea la avizele ERP nu ascunde istoricele (mesajul ERP merge în bara ecranului)', async () => {
    const { randuri, mesaje, text } = await monteaza({ erori: { izo_avize_iesire: 'timeout' } })
    expect(mesaje.join(' ')).toMatch(/timeout/)
    expect(text()).toContain('Avize istorice (de pe hârtie, trecute pe țevi) · 2')
    expect(randuri().map(x => x.slice(0, 9))).toEqual(['CJPT 0008', 'CJPT 0007'])
  })
  it('depozitul dezactivat (lipsă din lista primită) apare în filtru, cu numele citit și „(inactiv)”, și filtrează (Jakarinos r1 P2)', async () => {
    const t = TABELE()
    t.magazie_bucati.push(buc(6, 'CJPT 0001', '2026-04-01', { origine: '11' }))
    t.logistica_depozite = [{ id: 3, name: 'Depozit Nord' }, { id: 11, name: 'Depozit Vechi' }]
    const { d, alege, randuri } = await monteaza({ tabele: t })
    const optiuni = [...d.querySelectorAll('select[aria-label="Filtru depozit"] option')].map(o => [o.value, o.textContent])
    expect(optiuni).toEqual([['', 'Toate depozitele'], ['3', 'Depozit Nord'], ['11', 'Depozit Vechi (inactiv)']])
    await alege('Filtru depozit', '11')
    expect(randuri()).toHaveLength(1)
    expect(randuri()[0]).toMatch(/^CJPT 00012026-04-01T5Depozit Vechi \(inactiv\)1/)
    const c = st.cereri.find(x => x.tabel === 'logistica_depozite')
    expect(c.in).toEqual(['id', [3, 11]])
  })
  it('numele depozitului inactiv nu se poate citi: eticheta „depozit #id”, istoricele rămân afișate', async () => {
    const t = TABELE()
    t.magazie_bucati.push(buc(6, 'CJPT 0001', '2026-04-01', { origine: '11' }))
    const { d, text } = await monteaza({ tabele: t, erori: { logistica_depozite: 'permission denied' } })
    expect([...d.querySelectorAll('select[aria-label="Filtru depozit"] option')].map(o => o.textContent)).toContain('depozit #11 (inactiv)')
    expect(text()).not.toContain('nu s-au putut citi')
    expect(text()).toContain('· 3')
  })
  it('proiect schimbat în timpul încărcării: paginile proiectului vechi nu mai sunt cerute și nu suprascriu arhiva (L24)', async () => {
    const t = TABELE()
    t.magazie_bucati = [...Array.from({ length: 1500 }, (_, i) => buc(i + 1, 'VECHI 1', '2026-06-01')), buc(9001, 'NOU 1', '2026-07-01', { proiect_id: 2 })]
    let elibereaza
    const tinut = new Promise(r => { elibereaza = r })
    const { randeaza, asteapta, randuri, text } = await monteaza({ tabele: t,
      poarta: c => (c.tabel === 'magazie_bucati' && c.eq.some(([k, v]) => k === 'proiect_id' && v === 1) ? tinut : null) })
    await randeaza(2)
    expect(randuri().map(x => x.slice(0, 5))).toEqual(['NOU 1'])
    elibereaza(); await asteapta()
    const vechi = st.cereri.filter(x => x.tabel === 'magazie_bucati' && x.eq.some(([k, v]) => k === 'proiect_id' && v === 1))
    expect(vechi).toHaveLength(1)
    expect(randuri().map(x => x.slice(0, 5))).toEqual(['NOU 1'])
    expect(text()).not.toContain('VECHI')
    expect(text()).not.toContain('abandonat')
  })
  it('fără avize istorice: secțiunea nu apare; cu filtrul „Istorice” spune clar că nu sunt', async () => {
    const { text, alege } = await monteaza({ tabele: { izo_avize_iesire: [AVIZ_ERP], magazie_bucati: [] } })
    expect(text()).toContain('Arhiva avizelor de ieșire (1)')
    expect(text()).not.toContain('Avize istorice')
    await alege('Filtru stare', 'istoric')
    expect(text()).toContain('Niciun aviz istoric pentru filtrele alese.')
  })
})
