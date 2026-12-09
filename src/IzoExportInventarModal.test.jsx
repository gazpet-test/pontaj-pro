// Teste de componentă pentru fereastra „Export INVENTAR după lansare”: componenta reală montată cu react-dom în jsdom, cu un client
// Supabase FALS (tabele în memorie, RPC-uri, Storage). Fără rețea, date inventate (proiect 1, tronson 5 = T10, pachetele 21 / 22).
// jsdom nu e dependență a proiectului (ca la src/IzoBuletineNdt.test.jsx): se caută în node_modules sau în REDARI_JSDOM_DIR.
// Fără el, suita e SĂRITĂ VIZIBIL.
import React from 'react'
import { afterEach, describe, it, expect, vi } from 'vitest'
import { createRequire } from 'node:module'
import path from 'node:path'

const st = vi.hoisted(() => ({ tabele: {}, cereri: [], rpc: [], rpcRaspuns: {}, urcari: [], scoase: [], inserari: [], fisiere: [], erori: {} }))
vi.mock('./lib/supabase.js', () => {
  const potriveste = (r, f) => f.eq.every(([c, v]) => String(r[c]) === String(v)) && (!f.in || f.in[1].map(String).includes(String(r[f.in[0]])))
    && (f.gt == null || r.id > f.gt) && (!f.like || String(r[f.like[0]] ?? '').startsWith(f.like[1].replace(/%$/, '')))
  return {
    supabase: {
      from: tabel => {
        const f = { eq: [], in: null, gt: null, like: null, lim: Infinity, single: false }
        const rezultat = () => {
          st.cereri.push(tabel)
          if (st.erori?.[tabel] > 0) { st.erori[tabel]--; return { data: null, error: { message: 'retea' } } }
          const rows = (st.tabele[tabel] || []).filter(r => potriveste(r, f)).sort((a, b) => a.id - b.id).slice(0, Math.min(f.lim, 1000)).map(r => ({ ...r }))
          return f.single ? { data: rows[0] || null, error: null } : { data: rows, error: null }
        }
        const q = {
          select: () => q, order: () => q,
          eq: (c, v) => { f.eq.push([c, v]); return q }, in: (c, v) => { f.in = [c, v]; return q },
          gt: (_c, v) => { f.gt = v; return q }, like: (c, v) => { f.like = [c, v]; return q },
          limit: n => { f.lim = n; return q }, maybeSingle: () => { f.single = true; return q },
          insert: row => {
            st.inserari.push([tabel, row])
            ;(st.tabele[tabel] = st.tabele[tabel] || []).push({ id: 5000 + st.inserari.length, uploadat_la: '2026-12-02T12:00:00Z', ...row })
            return Promise.resolve({ data: null, error: null })
          },
          then: (res, rej) => Promise.resolve(rezultat()).then(res, rej),
        }
        return q
      },
      rpc: (nume, args) => {
        st.rpc.push([nume, args])
        const r = st.rpcRaspuns[nume]
        return Promise.resolve(typeof r === 'function' ? r(args) : r ?? { data: null, error: { message: 'necunoscut' } })
      },
      storage: {
        from: () => ({
          upload: (p, _b, o) => { st.urcari.push([p, o]); return Promise.resolve({ data: { path: p }, error: null }) },
          remove: l => { st.scoase.push(l); return Promise.resolve({ data: l, error: null }) },
          createSignedUrl: p => Promise.resolve({ data: { signedUrl: `https://fals.invalid/${p}` }, error: null }),
          list: (dir, o) => Promise.resolve({ data: (st.fisiere || []).filter(p => p.startsWith(dir + '/')).map(p => ({ name: p.slice(dir.length + 1), metadata: { size: 99 } }))
            .filter(x => x.name.includes(o?.search || '')), error: null }),
        }),
      },
      auth: { getUser: () => Promise.resolve({ data: { user: { id: 'u-mp' } } }) },
    },
  }
})
import IzoExportInventarModal from './IzoExportInventarModal.jsx'

let JSDOM = null
const surse = [import.meta.url, process.env.REDARI_JSDOM_DIR && path.join(process.env.REDARI_JSDOM_DIR, 'package.json')].filter(Boolean)
for (const s of surse) { try { JSDOM = createRequire(s)('jsdom').JSDOM; break } catch { /* următoarea sursă */ } }
const MOTIV_SARIT = 'SĂRIT: lipsește jsdom (nu e dependență a proiectului; rulează cu REDARI_JSDOM_DIR=<dir cu jsdom instalat>)'
if (!JSDOM) console.warn(`[IzoExportInventarModal.test] ${MOTIV_SARIT}`)
const dom = JSDOM ? describe : describe.skip

const A = c => c.repeat(32)
const rand = (id, pachet_id, poz, sud, serie, km) => ({ id, pachet_id, poz_in_pachet: poz, tip_rand: 'teava', serie_unica: serie, sarja: 'SJ-' + serie,
  dimensiune: '610X7.1', lungime_m: 10, sudura_cod: sud, poz_km_m: km, lot: '1' })
const TRONSON = { id: 5, cod: 'T10', proiect_id: 1 }
const P1 = { id: 21, proiect_id: 1, tronson_id: 5, cod_document_full: 'DOC-A', revizie: 0, km_start_m: 0, status: 'lansat', updated_at: 'u1' }
const P2 = { id: 22, proiect_id: 1, tronson_id: 5, cod_document_full: 'DOC-B', revizie: 0, km_start_m: 40, status: 'aprobat', updated_at: 'u1' }
const TABELE = () => ({
  executie_pachete_lansare: [P1, P2],
  executie_tevi: [rand(101, 21, 1, 'T10S1', 'E1', 10), rand(102, 21, 2, 'T10SA1', 'E2', 20), rand(103, 21, 3, 'T10S2', 'E3', 30), rand(201, 22, 1, 'T10S3', 'E4', 50)],
  sud_buletine: [], sud_suduri_eliminate: [], sud_metode_proiect: [],
  sud_coordonate: [
    { id: 901, tronson_id: 5, proiect_id: 1, cheie: 'T10S1', x: 584100, y: 350000, z: 120, stare: 'activ' },
    { id: 902, tronson_id: 5, proiect_id: 1, cheie: 'T10S1#SA', x: 584110, y: 350000, z: 120, stare: 'activ' },
    { id: 903, tronson_id: 5, proiect_id: 1, cheie: 'T10S2', x: 584120, y: 350000, z: 120, stare: 'activ' },
    { id: 904, tronson_id: 5, proiect_id: 1, cheie: 'T10S3', x: 584130, y: 350000, z: 120, stare: 'activ' },
  ],
  sud_clase_surse: [{ id: 7, versiune: 2, tronson_id: 5, proiect_id: 1, stare: 'confirmat' }],
  sud_clase_interval: [{ id: 1, sursa_id: 7, ordine: 1, km_de: 0, km_pana: 100, clasa: '2', anulat: false }],
  sud_exporturi: [], executie_pachete_documente: [],
})

const curata = []
afterEach(() => { while (curata.length) curata.pop()() })

async function monteaza({ drept = { citire: true, scriere: true, export: true }, tabele = null, rpc = {} } = {}) {
  st.tabele = tabele ? tabele(TABELE()) : TABELE(); st.cereri = []; st.rpc = []; st.urcari = []; st.scoase = []; st.inserari = []; st.erori = {}
  st.rpcRaspuns = {
    fn_sud_drept: a => ({ data: drept[a.p_nivel], error: null }),
    fn_sud_amprenta_pachet: a => ({ data: { 21: A('a'), 22: A('b') }[a.p_pachet], error: null }),
    fn_sud_export_deblocheaza: { data: 55, error: null },
    fn_sud_export_inregistreaza: { data: 77, error: null },
    fn_sud_export_tronson_deblocheaza: { data: 56, error: null },
    fn_sud_export_tronson_inregistreaza: { data: 78, error: null },
    ...rpc,
  }
  const j = new JSDOM('<!doctype html><div id="r"></div>', { url: 'https://erp.invalid/' })
  j.window.URL.createObjectURL = vi.fn(() => 'blob:fals')
  j.window.URL.revokeObjectURL = vi.fn()
  j.window.HTMLAnchorElement.prototype.click = vi.fn()
  const vechi = { window: globalThis.window, document: globalThis.document, URL: globalThis.URL }
  Object.assign(globalThis, { window: j.window, document: j.window.document })
  globalThis.URL.createObjectURL = j.window.URL.createObjectURL
  globalThis.URL.revokeObjectURL = j.window.URL.revokeObjectURL
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  const { createRoot } = await import('react-dom/client')
  const { act } = await import('react')
  const root = createRoot(j.window.document.getElementById('r'))
  const asteapta = async () => { await act(async () => { for (let i = 0; i < 80; i++) await Promise.resolve() }) }
  const ev = { onClose: vi.fn(), onSuccess: vi.fn(), onError: vi.fn(), onWarn: vi.fn(), onSalt: vi.fn(), onSurseSchimbate: vi.fn() }
  await act(async () => { root.render(<IzoExportInventarModal pachet={P1} tronson={TRONSON} {...ev} />) })
  await asteapta()
  curata.push(() => { act(() => root.unmount()); Object.assign(globalThis, vechi) })
  const d = j.window.document
  const text = () => d.body.textContent
  const buton = t => [...d.querySelectorAll('button')].find(b => b.textContent.includes(t))
  const click = async el => { await act(async () => { el.click(); for (let i = 0; i < 5; i++) await new Promise(r => setTimeout(r, 5)) }); await asteapta() }
  const scrie = async (el, v) => {
    const proto = el.tagName === 'TEXTAREA' ? j.window.HTMLTextAreaElement.prototype : el.tagName === 'SELECT' ? j.window.HTMLSelectElement.prototype : j.window.HTMLInputElement.prototype
    await act(async () => { Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, v); el.dispatchEvent(new j.window.Event(el.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true })) })
    await asteapta()
  }
  return { d, text, buton, click, scrie, ev }
}
const genereaza = u => u.buton('Generează')

dom('IzoExportInventarModal', () => {
  it('Tot tronsonul: enumeră pachetele, exportă cumulativ și arată ambele tipuri în istoric', async () => {
    const u = await monteaza({ tabele: t => ({ ...t,
      executie_pachete_documente: [{ id: 1, pachet_id: 21, tip_document: 'altul', observatii: 'Export INVENTAR după lansare', fisier_nume: 'pachet.xlsx', fisier_path: '21/pachet.xlsx' }],
      sud_exporturi: [{ id: 2, tip: 'inventar_tronson', tronson_id: 5, pachet_id: null, fisier_path: '22/tot.xlsx', creat_la: '2026-12-01' }],
    }) })
    expect(u.text()).toContain('pachet.xlsx')
    expect(u.text()).toContain('tot.xlsx')
    await u.click(u.buton('Tot tronsonul'))
    expect(u.text()).toContain('Pachete incluse (revizii active): DOC-A')
    expect(u.text()).toContain('DOC-B')
    expect(u.text()).toContain('Suduri pe tronson')
    expect(u.text()).toContain('Tronson_T10_Inventar.xlsx')
    expect(genereaza(u).disabled).toBe(false)
    await u.click(genereaza(u))
    expect(st.rpc.find(([n]) => n === 'fn_sud_export_tronson_inregistreaza')[1]).toMatchObject({ p_tronson: 5, p_deblocare_id: null,
      p_fotografie: { tip: 'inventar_tronson', pachet: null, pachete: [{ id: 21, amprenta: A('a') }, { id: 22, amprenta: A('b') }] } })
    expect(st.inserari).toEqual([])
    expect(u.ev.onSuccess).toHaveBeenCalledWith(expect.stringContaining('(4 suduri)'))
  })
  it('cumulativ: lipsurile altui pachet cer deblocare; schimbarea modului resetează acordul', async () => {
    const u = await monteaza({ tabele: t => ({ ...t, sud_coordonate: t.sud_coordonate.filter(c => c.id !== 904) }) })
    expect(genereaza(u).disabled).toBe(false)
    await u.click(u.buton('Tot tronsonul'))
    expect(u.text()).toContain('T10S3: fără coordonate confirmate')
    expect(genereaza(u).disabled).toBe(true)
    await u.click(u.d.querySelector('input[type="checkbox"]'))
    await u.scrie(u.d.querySelector('textarea'), 'coordonatele vin mâine')
    expect(genereaza(u).disabled).toBe(false)
    await u.click([...u.d.querySelectorAll('button')].find(b => b.textContent === 'Pachet'))
    await u.click(u.buton('Tot tronsonul'))
    expect(genereaza(u).disabled).toBe(true)
    expect(u.d.querySelector('input[type="checkbox"]').checked).toBe(false)
  })
  it('o citire întârziată a modului anterior nu înlocuiește fotografia cumulativă (L24)', async () => {
    const u = await monteaza()
    let termina, intarzie = true
    st.rpcRaspuns.fn_sud_amprenta_pachet = a => {
      if (intarzie) { intarzie = false; return new Promise(resolve => { termina = () => resolve({ data: A('a'), error: null }) }) }
      return { data: { 21: A('a'), 22: A('b') }[a.p_pachet], error: null }
    }
    await u.click(u.buton('Tot tronsonul'))
    expect(genereaza(u).disabled).toBe(true)
    await u.click([...u.d.querySelectorAll('button')].find(b => b.textContent === 'Pachet'))
    expect(u.text()).toContain('DOC-A_rev0_Inventar.xlsx')
    const { act } = await import('react')
    await act(async () => { termina(); for (let i=0;i<80;i++) await Promise.resolve() })
    expect(u.d.querySelector('button[aria-pressed="true"]').textContent).toBe('Pachet')
    expect(u.text()).toContain('DOC-A_rev0_Inventar.xlsx')
    expect(u.text()).not.toContain('Pachete incluse (revizii active)')
  })
  it('complet: o singură citire, „Nicio lipsă”, butonul activ; exportul se înregistrează ca inventar și fereastra se închide', async () => {
    const u = await monteaza()
    expect(u.text()).toContain('Nicio lipsă: inventarul e complet.')
    expect(u.text()).toContain('DOC-A_rev0_Inventar.xlsx')
    // o singură citire a fotografiei (ultimul export se citește o dată pe citire; listele = keyset, deci pagina + pagina goală);
    // sud_exporturi = ultimul export (1) + exporturile fără document din istoric (1: keyset pe tabel gol)
    expect(st.cereri.filter(t => t === 'sud_exporturi')).toHaveLength(3)
    expect(st.cereri.filter(t => t === 'executie_tevi')).toHaveLength(2)
    expect(genereaza(u).disabled).toBe(false)
    await u.click(genereaza(u))
    expect(st.rpc.filter(([n]) => n === 'fn_sud_export_inregistreaza').map(([, a]) => [a.p_tip, a.p_deblocare_id])).toEqual([['inventar', null]])
    expect(st.urcari).toHaveLength(1)
    expect(st.inserari.map(([t, r]) => [t, r.tip_document])).toEqual([['executie_pachete_documente', 'altul']])
    expect(u.ev.onSuccess).toHaveBeenCalledWith(expect.stringContaining('DOC-A_rev0_Inventar.xlsx'))
    expect(u.ev.onClose).toHaveBeenCalled()
  })
  it('sudură fără coordonate: blocaj cu deblocare, salt la rând; MP-ul bifează + motiv → export cu deblocare', async () => {
    const u = await monteaza({ tabele: t => ({ ...t, sud_coordonate: t.sud_coordonate.filter(c => c.id !== 902) }) })
    expect(u.text()).toContain('Blocaj cu deblocare de MP')
    expect(u.text()).toContain('T10 SA1: fără coordonate confirmate')
    expect(u.text()).toContain('DOC-A_rev0_INCOMPLET_Inventar.xlsx')
    await u.click(u.buton('#2'))
    expect(u.ev.onSalt).toHaveBeenCalledWith(2)
    expect(genereaza(u).disabled).toBe(true)
    await u.click(u.d.querySelector('input[type="checkbox"]'))
    expect(genereaza(u).disabled).toBe(true)
    await u.scrie(u.d.querySelector('textarea'), 'coordonatele vin mâine')
    expect(genereaza(u).disabled).toBe(false)
    await u.click(genereaza(u))
    expect(st.rpc.map(([n]) => n).filter(n => n.startsWith('fn_sud_export'))).toEqual(['fn_sud_export_deblocheaza', 'fn_sud_export_inregistreaza'])
    expect(st.rpc.find(([n]) => n === 'fn_sud_export_deblocheaza')[1]).toMatchObject({ p_tip: 'inventar', p_motiv: 'coordonatele vin mâine', p_lipsuri: [expect.objectContaining({ cod: 'fara_coordonate', rand: 2 })] })
  })
  it('fără drept de scriere: lipsurile nu se pot debloca (mesaj), butonul rămâne oprit', async () => {
    const u = await monteaza({ drept: { citire: true, scriere: false, export: true }, tabele: t => ({ ...t, sud_coordonate: t.sud_coordonate.filter(c => c.id !== 902) }) })
    expect(u.text()).toContain('Doar managerul de proiect (sau owner-ul) poate debloca exportul')
    expect(u.d.querySelector('input[type="checkbox"]')).toBeNull()
    expect(genereaza(u).disabled).toBe(true)
  })
  it('granița a două clase: alegerea omului apare în listă și intră în deblocare', async () => {
    const u = await monteaza({ tabele: t => ({ ...t, sud_clase_interval: [{ id: 1, sursa_id: 7, ordine: 1, km_de: 0, km_pana: 20, clasa: '1', anulat: false }, { id: 2, sursa_id: 7, ordine: 2, km_de: 20, km_pana: 100, clasa: '2', anulat: false }] }) })
    const sel = u.d.querySelector('select[aria-label="Clasa pentru T10 SA1"]')
    expect([...sel.options].map(o => o.value)).toEqual(['', '1', '2'])
    await u.scrie(sel, '2')
    expect(u.text()).toContain('aleasă: 2')
    expect(u.text()).toContain('DOC-A_rev0_Inventar.xlsx')   // nimic nerezolvat → fără INCOMPLET
    await u.click(u.d.querySelector('input[type="checkbox"]'))
    await u.scrie(u.d.querySelector('textarea'), 'granita confirmata pe teren')
    await u.click(genereaza(u))
    expect(st.rpc.find(([n]) => n === 'fn_sud_export_deblocheaza')[1].p_lipsuri).toEqual([expect.objectContaining({ cod: 'clasa_la_granita', alegere: '2' })])
  })
  it('40001 la înregistrare: „sursele s-au schimbat” + Redeschide (o citire nouă); editorul e anunțat', async () => {
    const u = await monteaza({ rpc: { fn_sud_export_inregistreaza: { data: null, error: { code: '40001', message: 'sud: sursele s-au schimbat (coordonate)' } } } })
    await u.click(genereaza(u))
    expect(u.text()).toContain('Sursele s-au schimbat — redeschide fereastra de export.')
    expect(st.scoase).toHaveLength(1)
    expect(u.ev.onSurseSchimbate).toHaveBeenCalledWith(21)
    expect(u.ev.onClose).not.toHaveBeenCalled()
    expect(st.cereri.filter(t => t === 'sud_exporturi')).toHaveLength(3)   // ultimul export + istoricul pachet + tronson
    await u.click(u.buton('Redeschide verificarea'))
    expect(st.cereri.filter(t => t === 'sud_exporturi')).toHaveLength(6)
    expect(u.text()).not.toContain('Sursele s-au schimbat — redeschide')
  })
  it('export depășit: ultimul export are alte poziții confirmate → lista diferențelor', async () => {
    const vechi = { buletine: [], eliminate: [], metode: [], lipsuri_blocante: [], avertismente: [], coordonate: [901, 902], clase: { id: 7, versiune: 2 },
      pachete: [{ id: 21, amprenta: A('a') }, { id: 22, amprenta: A('b') }], amprenta_pachet: A('a'), pachet: null, randuri: null }
    const u = await monteaza({ tabele: t => ({ ...t, sud_exporturi: [{ id: 1, pachet_id: 21, tip: 'inventar', fotografie: vechi, creat_la: '2026-11-30T10:00:00Z' }] }) })
    expect(u.text()).toContain('Export depășit')
    expect(u.text()).toContain('Coordonatele confirmate s-au schimbat după export (2 poziții noi, 0 ieșite).')
  })
  it('export înregistrat fără rând în istoric: apare separat, „Trece în istoric” scrie rândul o dată și lista se reîncarcă (#1251 r1 P2)', async () => {
    const cale = '21/2026-12-02_k7_DOC-A_rev0_Inventar.xlsx'
    st.fisiere = [cale]
    const u = await monteaza({ tabele: t => ({ ...t, sud_exporturi: [{ id: 70, pachet_id: 21, tip: 'inventar', incomplet: false, fisier_path: cale, fotografie: {}, creat_la: '2026-12-02T10:00:00Z' }] }) })
    expect(u.text()).toContain('Exporturi înregistrate fără rând în istoric (1)')
    expect(u.text()).toContain('export #70')
    await u.click(u.buton('Trece în istoric'))
    expect(st.inserari).toEqual([['executie_pachete_documente', expect.objectContaining({ pachet_id: 21, tip_document: 'altul', fisier_path: cale, fisier_nume: 'DOC-A_rev0_Inventar.xlsx' })]])
    expect(u.ev.onSuccess).toHaveBeenCalledWith(expect.stringContaining('#70'))
    expect(u.text()).not.toContain('Exporturi înregistrate fără rând în istoric')
    expect(u.text()).toContain('Istoric exporturi inventar (1)')
    expect(st.urcari).toEqual([])
    expect(st.scoase).toEqual([])
    st.fisiere = []
  })
  it('export cu înregistrare necunoscută (rețea): istoricul se reîncarcă și arată exportul ajuns totuși în BD', async () => {
    const u = await monteaza({ rpc: { fn_sud_export_inregistreaza: a => {
      // înregistrarea ajunge în BD, dar răspunsul se pierde, iar recitirea imediată după cale cade și ea (rețea)
      st.tabele.sud_exporturi.push({ id: 80, pachet_id: 21, tip: 'inventar', incomplet: false, fisier_path: a.p_fisier_path, creat_la: '2026-12-02T10:00:00Z' })
      st.erori.sud_exporturi = 1
      return { data: null, error: { message: 'Failed to fetch' } }
    } } })
    await u.click(genereaza(u))
    expect(u.text()).toContain('Verifică istoricul înainte de a reîncerca')
    expect(u.text()).toContain('Exporturi înregistrate fără rând în istoric (1)')
    expect(u.ev.onClose).not.toHaveBeenCalled()
  })
})
