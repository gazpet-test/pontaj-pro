// Teste de componentă pentru IzoBuletineNdt (Izometrie → Buletine NDT): componenta reală montată cu react-dom în jsdom,
// cu un client Supabase FALS (tabele în memorie, RPC-uri, Storage și funcția edge simulate). Fără rețea, date inventate.
// jsdom nu e dependență a proiectului (ca la src/IzoBandaTronson.test.jsx): se caută în node_modules sau în REDARI_JSDOM_DIR.
// Fără el, suita e SĂRITĂ VIZIBIL.
import React from 'react'
import { afterEach, describe, it, expect, vi } from 'vitest'
import { createRequire } from 'node:module'
import path from 'node:path'
import { createHash } from 'node:crypto'

const st = vi.hoisted(() => ({ tabele: {}, erori: {}, cereri: [], rpc: [], rpcRaspuns: {}, urcari: [], edge: null, edgeApeluri: [] }))
vi.mock('./lib/supabase.js', () => {
  const potriveste = (r, f) => f.eq.every(([c, v]) => r[c] === v) && f.neq.every(([c, v]) => r[c] !== v)
    && (!f.in || f.in[1].includes(r[f.in[0]])) && (f.gt == null || r.id > f.gt)
  return {
    supabase: {
      from: tabel => {
        const f = { eq: [], neq: [], in: null, gt: null, lim: Infinity, head: false, single: false }
        const calc = () => {
          if (st.erori[tabel]) return { data: null, error: st.erori[tabel] }
          const rows = (st.tabele[tabel] || []).filter(r => potriveste(r, f)).sort((a, b) => a.id - b.id).slice(0, Math.min(f.lim, 1000)).map(r => ({ ...r }))
          if (f.head) return { count: rows.length, data: null, error: null }
          if (f.single) return { data: rows[0] || null, error: null }
          return { data: rows, error: null }
        }
        // `laCitire` (r7): ce se întâmplă în altă parte (alt tab, serverul) DUPĂ ce această citire și-a luat răspunsul
        const rezultat = () => { st.cereri.push(tabel); const r = calc(); if (st.laCitire) st.laCitire(tabel); return r }
        const q = {
          select: (_c, o) => { if (o?.head) f.head = true; return q },
          order: () => q,
          eq: (c, v) => { f.eq.push([c, v]); return q },
          neq: (c, v) => { f.neq.push([c, v]); return q },
          in: (c, v) => { f.in = [c, v]; return q },
          gt: (_c, v) => { f.gt = v; return q },
          limit: n => { f.lim = n; return q },
          maybeSingle: () => { f.single = true; return q },
          then: (res, rej) => Promise.resolve(rezultat()).then(res, rej),
        }
        return q
      },
      rpc: (nume, args) => {
        st.rpc.push([nume, args])
        const r = st.rpcRaspuns[nume]
        // răspunsul poate fi și o promisiune (amânată de test, ca să se vadă ecranul în timpul cererii)
        return Promise.resolve(typeof r === 'function' ? r(args) : r).then(v => ({ status: 200, ...(v ?? { data: null, error: null }) }))
      },
      storage: {
        from: () => ({
          list: (p, o) => { st.listari.push([p, o]); return st.listaNdt ? st.listaNdt(p, o) : Promise.resolve({ data: st.obiecteNdt.slice(o.offset, o.offset + o.limit), error: null }) },
          remove: paths => { st.stergeriNdt.push(paths); return st.removeNdt ? st.removeNdt(paths) : Promise.resolve({ data: [], error: null }) },
          upload: (p, file, o) => { st.urcari.push([p, o]); return Promise.resolve({ data: { path: p }, error: null }) },
          createSignedUrl: p => Promise.resolve({ data: { signedUrl: `https://fals.invalid/${p}` }, error: null }),
        }),
      },
      functions: {
        invoke: (nume, o) => { st.edgeApeluri.push([nume, o.body]); return Promise.resolve(typeof st.edge === 'function' ? st.edge(o.body) : st.edge || { data: null, error: { name: 'FunctionsHttpError', context: { status: 404 } } }) },
      },
    },
  }
})
import IzoBuletineNdt from './IzoBuletineNdt.jsx'
import { readFileSync } from 'node:fs'
import { citesteJsonImport, citireLocalaPentruServer } from './izoNdtImportDosar.js'
import { MODEL_OPUS, MODEL_SONNET } from '../supabase/functions/_shared/modele.mjs'

let JSDOM = null
const surse = [import.meta.url, process.env.REDARI_JSDOM_DIR && path.join(process.env.REDARI_JSDOM_DIR, 'package.json')].filter(Boolean)
for (const s of surse) { try { JSDOM = createRequire(s)('jsdom').JSDOM; break } catch { /* următoarea sursă */ } }
const MOTIV_SARIT = 'SĂRIT: lipsește jsdom (nu e dependență a proiectului; rulează cu REDARI_JSDOM_DIR=<dir cu jsdom instalat>)'
if (!JSDOM) console.warn(`[IzoBuletineNdt.test] ${MOTIV_SARIT}`)
const dom = JSDOM ? describe : describe.skip
const numeDom = t => (JSDOM ? t : `${t} — ${MOTIV_SARIT}`)

// date inventate: proiectul 1, tronsonul 50 = T12, un pachet cu suduri T12S125–T12S127
const TRONSON = { id: 50, proiect_id: 1, cod: 'T12' }
const BUL = (id, o = {}) => ({ id, proiect_id: 1, tronson_id: 50, metoda: 'PA-UT', numar: `40${id}`, data_buletin: '2026-10-28', firma_citita: null,
  fisier_path: `1/50/0f8fad5b-d9cb-469f-a165-70867728950${id}.pdf`, fisier_nume: 'b.pdf', fisier_sha256: 'a'.repeat(64), stare: 'ciorna', fortat_motiv: null,
  versiune: 1, incarcat_de: 'u1', incarcat_la: '2026-11-27T10:00:00Z', confirmat_de: null, confirmat_la: null, anulat_de: null, anulat_la: null, anulat_motiv: null, ...o })
const TABELE = () => ({
  sud_buletine: [BUL(1), BUL(2, { metoda: 'PM', stare: 'confirmat', confirmat_de: 'u1', confirmat_la: '2026-11-27T11:00:00Z' })],
  sud_buletin_randuri: [{ id: 10, buletin_id: 2, ordine: 1, cod_raw: 'T12S125', stare_cod: 'ok', motiv_cod: null, cheie: 'T12S125', tronson_nr: 12, nr: 125, sufix: '', refacuta: false, rezultat: 'acceptat', data_inspectie: '2026-10-20' }],
  sud_suduri_eliminate: [],
  sud_metode_proiect: [{ id: 1, proiect_id: 1, metode: ['PA-UT'] }],
  profiles: [{ id: 'u1', name: 'POPESCU ION' }],
  executie_pachete_lansare: [{ id: 7, tronson_id: 50 }],
  executie_tevi: [125, 126, 127].map((n, i) => ({ id: 100 + i, pachet_id: 7, tip_rand: 'teava', sudura_cod: `T12S${n}` })),
})

const curata = []
afterEach(() => { while (curata.length) curata.pop()() })

// scriere = fn_sud_drept 'scriere' (owner / MP); buletine = fn_sud_drept_buletine (20270121a: + responsabilul CTC; implicit = scriere);
// buletineLipsa = migrarea neaplicată (RPC-ul lipsește: PGRST202) → ecranul cade pe nivelul scriere
async function monteaza({ scriere = true, buletine = scriere, buletineLipsa = false, rpc = {}, edge = null, tronsoane = [TRONSON], tabele = null, onGarda, erori = {}, stocare = {}, stocareRupta = false } = {}) {
  st.tabele = tabele ? tabele(TABELE()) : TABELE(); st.cereri = []; st.rpc = []; st.urcari = []; st.edgeApeluri = []; st.edge = edge; st.erori = erori; st.laCitire = null
  st.obiecteNdt = []; st.listari = []; st.stergeriNdt = []; st.removeNdt = null; st.listaNdt = null
  st.rpcRaspuns = {
    fn_sud_drept: { data: scriere, error: null },
    fn_sud_drept_buletine: buletineLipsa ? { data: null, error: { code: 'PGRST202', message: 'Could not find the function public.fn_sud_drept_buletine' }, status: 404 } : { data: buletine, error: null },
    ...rpc,
  }
  // origine proprie (localStorage cere o origine; about:blank n-are): cererile de citire păstrate în browser (PR #1222 r2)
  const j = new JSDOM('<!doctype html><div id="r"></div>', { url: 'https://erp.invalid/' })
  for (const [k, v] of Object.entries(stocare)) j.window.localStorage.setItem(k, typeof v === 'string' ? v : JSON.stringify(v))
  if (stocareRupta) j.window.Storage.prototype.setItem = () => { throw new j.window.DOMException('plin', 'QuotaExceededError') }
  j.window.confirm = vi.fn(() => true)   // jsdom nu are confirm(); testele îl schimbă unde contează
  const vechi = { window: globalThis.window, document: globalThis.document }
  Object.assign(globalThis, { window: j.window, document: j.window.document })
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  const { createRoot } = await import('react-dom/client')
  const { act } = await import('react')
  const root = createRoot(j.window.document.getElementById('r'))
  const asteapta = async () => { await act(async () => { for (let i = 0; i < 60; i++) await Promise.resolve() }) }
  await act(async () => { root.render(<IzoBuletineNdt proiectId={1} tronsoane={tronsoane} initialTronsonId={50} onGarda={onGarda} />) })
  await asteapta()
  curata.push(() => { act(() => root.unmount()); Object.assign(globalThis, vechi) })
  const d = j.window.document
  const text = () => d.body.textContent
  const buton = t => [...d.querySelectorAll('button')].find(b => b.textContent.includes(t))
  const click = async el => { await act(async () => { el.click() }); await asteapta() }
  const scrie = async (el, v) => {
    const proto = el.tagName === 'TEXTAREA' ? j.window.HTMLTextAreaElement.prototype : el.tagName === 'SELECT' ? j.window.HTMLSelectElement.prototype : j.window.HTMLInputElement.prototype
    await act(async () => { Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, v); el.dispatchEvent(new j.window.Event(el.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true })) })
    await asteapta()
  }
  const randBuletin = nr => [...d.querySelectorAll('tbody tr')].find(tr => tr.textContent.includes(nr))
  // alege un PDF în panoul de încărcare și așteaptă amprenta (crypto.subtle e asincron în afara microtask-urilor)
  const alegeFisier = async (continut = '%PDF-1.7 test') => {
    const fisier = new File([new TextEncoder().encode(continut)], 'buletin.pdf', { type: 'application/pdf' })
    const inp = d.querySelector('input[type="file"]')
    Object.defineProperty(inp, 'files', { value: [fisier] })
    await act(async () => { inp.dispatchEvent(new j.window.Event('change', { bubbles: true })) })
    for (let i = 0; i < 5; i++) await new Promise(r => setTimeout(r, 5))
    await asteapta()
  }
  return { d, j, text, buton, click, scrie, randBuletin, asteapta, act, alegeFisier }
}
// o promisiune pe care testul o rezolvă când vrea (răspunsul serverului „în drum”)
const amanat = () => { let rezolva; const p = new Promise(r => { rezolva = r }); return { p, rezolva } }
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/

dom(numeDom('IzoBuletineNdt — fișiere neînregistrate'), () => {
  const fisier = name => ({ id: name, name, created_at: new Date(Date.now() - 3 * 3600000).toISOString(), metadata: { size: 120 } })

  it('utilizator CTC fără scriere: preview, confirmare refuzată, rezultat parțial și recitire', async () => {
    const e = await monteaza({ scriere: false, buletine: true })
    st.obiecteNdt = [fisier('al-meu.pdf'), fisier('alt-user.pdf')]
    await e.click(e.buton('Curăță fișierele neînregistrate'))
    expect(e.text()).toContain('2 fișiere · Total: 240 B')
    expect(e.text()).toContain('Cel mai vechi:')
    expect(e.text()).toContain('Poți șterge doar fișierele încărcate de tine')
    expect(st.stergeriNdt).toEqual([])
    e.j.window.confirm.mockReturnValue(false)
    await e.click(e.buton('Confirmă curățarea'))
    expect(st.stergeriNdt).toEqual([])
    e.j.window.confirm.mockReturnValue(true)
    st.removeNdt = paths => {
      st.obiecteNdt = [fisier('alt-user.pdf')]
      return Promise.resolve({ data: [{ name: paths[0] }], error: null })
    }
    await e.click(e.buton('Confirmă curățarea'))
    expect(st.stergeriNdt).toEqual([['1/50/al-meu.pdf', '1/50/alt-user.pdf']])
    expect(e.text()).toContain('Șterse 1, rămase 1 (încărcate de alt utilizator sau înregistrate între timp)')
    expect(e.text()).toContain('1 fișiere · Total: 120 B')
    expect(st.listari).toHaveLength(4)
  })

  it('eroare remove: mesaj vizibil, fără succes, dar lista este recitită', async () => {
    const e = await monteaza()
    st.obiecteNdt = [fisier('orfan.pdf')]
    await e.click(e.buton('Curăță fișierele neînregistrate'))
    st.removeNdt = () => Promise.resolve({ data: null, error: { message: 'timeout' } })
    await e.click(e.buton('Confirmă curățarea'))
    expect(e.d.querySelector('[role="alert"]').textContent).toContain('necunoscut')
    expect(e.text()).not.toContain('Șterse')
    expect(st.listari).toHaveLength(4)
  })

  it('butonul există și pentru citire; referințe ascunse de RLS = blocaj vizibil, fără ștergere', async () => {
    const e = await monteaza({ scriere: false })
    st.obiecteNdt = [fisier('orfan.pdf')]
    await e.click(e.buton('Curăță fișierele neînregistrate'))
    expect(e.d.querySelector('[role="alert"]').textContent).toContain('accesul la toate sursele')
    expect(e.buton('Confirmă curățarea').disabled).toBe(true)
    expect(st.stergeriNdt).toEqual([])
  })

  it('fișier înregistrat între preview și confirmare: ecranul nu îl trimite la remove', async () => {
    const e = await monteaza()
    st.obiecteNdt = [fisier('orfan.pdf')]
    await e.click(e.buton('Curăță fișierele neînregistrate'))
    st.tabele.sud_buletine.push(BUL(3, { fisier_path: '1/50/orfan.pdf' }))
    await e.click(e.buton('Confirmă curățarea'))
    expect(st.stergeriNdt).toEqual([])
    expect(e.text()).toContain('Șterse 0, rămase 1')
    expect(e.buton('Confirmă curățarea').disabled).toBe(true)
  })

  it('schimbarea tronsonului în timpul preview-ului oprește bucla și nu afișează rezultate vechi', async () => {
    const e = await monteaza({ tronsoane: [TRONSON, { id: 51, proiect_id: 1, cod: 'T13' }] })
    const intarziat = amanat()
    st.listaNdt = () => intarziat.p
    await e.click(e.buton('Curăță fișierele neînregistrate'))
    await e.scrie(e.d.querySelector('[aria-label="Tronson"]'), '51')
    await e.act(async () => { intarziat.rezolva({ data: [fisier('vechi.pdf')], error: null }) })
    await e.asteapta()
    expect(st.listari).toHaveLength(1)
    expect(e.text()).not.toContain('vechi.pdf')
    expect(e.d.querySelector('[aria-label="Fișiere NDT neînregistrate"]')).toBeNull()
  })
})

dom(numeDom('IzoBuletineNdt — lista și drepturile'), () => {
  it('lista buletinelor tronsonului, cu stare, rânduri și cine a încărcat; fără drept nu apare „Încarcă”', async () => {
    const e = await monteaza({ scriere: false })
    expect(e.text()).toContain('401')
    expect(e.text()).toContain('402')
    expect(e.randBuletin('402').textContent).toContain('confirmat')
    expect(e.randBuletin('402').textContent).toContain('POPESCU ION')
    expect(e.buton('Încarcă buletin')).toBeUndefined()
    expect(e.text()).toContain('Doar citire (încarcă managerul de proiect, responsabilul CTC sau owner-ul).')
    // ambele drepturi se cer la montare, cu aceleași funcții ca serverul (R9)
    expect(st.rpc).toEqual(expect.arrayContaining([['fn_sud_drept', { p_proiect: 1, p_nivel: 'scriere' }], ['fn_sud_drept_buletine', { p_proiect: 1 }]]))
  })
  it('filtrul pe metodă', async () => {
    const e = await monteaza()
    await e.scrie(e.d.querySelector('[aria-label="Filtru metodă"]'), 'PM')
    expect(e.randBuletin('401')).toBeUndefined()
    expect(e.randBuletin('402')).toBeTruthy()
  })
})

// 20270121a (CTC S2b, decizia S0-4 / 4A): dreptul buletinelor deschide încărcarea / importul / confirmarea; nivelul scriere rămâne pentru anulare,
// metode obligatorii și suduri eliminate. Așteptatul e scris de mână din decizie, nu din cod (L25).
dom(numeDom('IzoBuletineNdt — dreptul responsabilului CTC (20270121a)'), () => {
  it('responsabilul CTC (buletine fără scriere): încarcă, importă, confirmă; NU anulează, NU setează metodele, NU elimină suduri', async () => {
    const e = await monteaza({ scriere: false, buletine: true })
    expect(e.buton('Încarcă buletin')).toBeTruthy()
    expect(e.buton('Import în masă din dosar')).toBeTruthy()
    expect(e.text()).not.toContain('Doar citire')
    expect(e.text()).not.toContain('nu s-a putut verifica')
    // metodele obligatorii: cele 3 bife dezactivate; sudurile eliminate: fără formular
    expect([...e.d.querySelectorAll('input[type="checkbox"][disabled]')].length).toBeGreaterThanOrEqual(3)
    expect(e.d.querySelector('input[placeholder="Cod sudură (fără R)"]')).toBeNull()
    await e.click(e.randBuletin('401'))
    expect(e.buton('+ Rând')).toBeTruthy()                 // confirmarea ciornei e deschisă
    expect(e.buton('Citește cu AI')).toBeTruthy()
    expect(e.buton('Anulează buletinul')).toBeUndefined()  // anularea rămâne la MP / owner
    expect(e.text()).not.toContain('rândurile le confirmă managerul')
  })
  it('migrarea 20270121a neaplicată (RPC-ul buletinelor lipsește): MP-ul lucrează ca azi, fără avertisment', async () => {
    const e = await monteaza({ scriere: true, buletineLipsa: true })
    expect(e.buton('Încarcă buletin')).toBeTruthy()
    expect(e.text()).not.toContain('nu s-a putut verifica')
    await e.click(e.randBuletin('401'))
    expect(e.buton('+ Rând')).toBeTruthy()
    expect(e.buton('Anulează buletinul')).toBeTruthy()
  })
  it('migrarea neaplicată + fără scriere: doar citire, cu mesajul complet', async () => {
    const e = await monteaza({ scriere: false, buletineLipsa: true })
    expect(e.buton('Încarcă buletin')).toBeUndefined()
    expect(e.text()).toContain('Doar citire (încarcă managerul de proiect, responsabilul CTC sau owner-ul).')
    await e.click(e.randBuletin('401'))
    expect(e.text()).toContain('Ciornă: rândurile le confirmă managerul de proiect sau responsabilul CTC.')
  })
  it('RPC-ul buletinelor cu ALTĂ eroare (rețea / 5xx): necunoscut ≠ fals — MP-ul păstrează ce dovedește scriere, cu avertisment (L18)', async () => {
    const e = await monteaza({ scriere: true, rpc: { fn_sud_drept_buletine: { data: null, error: { code: '', message: 'TypeError: Failed to fetch' }, status: 0 } } })
    expect(e.buton('Încarcă buletin')).toBeTruthy()
    expect(e.text()).toContain('Dreptul buletinelor nu s-a putut verifica complet')
    const f = await monteaza({ scriere: false, rpc: { fn_sud_drept_buletine: { data: null, error: { code: '', message: 'TypeError: Failed to fetch' }, status: 0 } } })
    expect(f.buton('Încarcă buletin')).toBeUndefined()
    expect(f.text()).toContain('Dreptul nu s-a putut verifica')
    expect(f.text()).not.toContain('Doar citire')
  })
  it('edge-ul răspunde 503 drept_indisponibil (verificarea dreptului a picat): mesaj de eroare, NU „o pornesc doar…” (L18)', async () => {
    const corp = { success: false, eroare: 'drept_indisponibil', mesaj: 'x' }
    // ca FunctionsHttpError real: context = Response (status, json(), clone())
    const e = await monteaza({ edge: { data: null, error: { name: 'FunctionsHttpError', context: { status: 503, json: async () => corp, clone: () => ({ json: async () => corp }) } } } })
    await e.click(e.randBuletin('401'))
    await e.click(e.buton('Citește cu AI'))
    expect(e.text()).toContain('Dreptul nu s-a putut verifica pe server')
    expect(e.text()).not.toContain('o pornesc doar managerul')
    expect(e.buton('+ Rând')).toBeTruthy()
  })
  it('răspuns care nu e strict `true` (text, 1) = fără drept', async () => {
    const e = await monteaza({ scriere: false, buletine: 'true' })
    expect(e.buton('Încarcă buletin')).toBeUndefined()
    expect(e.text()).toContain('Doar citire')
  })
})

dom(numeDom('IzoBuletineNdt — confirmarea'), () => {
  it('lipire din Excel → verificări pe rând → confirmă cu versiunea citită și rândurile exacte', async () => {
    const e = await monteaza({ rpc: { fn_sud_buletin_confirma: { data: 2, error: null } } })
    await e.click(e.randBuletin('401'))
    expect(e.d.querySelector('iframe').getAttribute('src')).toContain('1/50/')
    await e.click(e.buton('Lipește din Excel'))
    await e.scrie(e.d.querySelector('textarea'), 'T12S126\tacceptat\t28.10.2026\nT12S999\trespins\t28.10.2026\t1\t2\t3\t\t0,5\tfisura')
    await e.click(e.buton('Adaugă rândurile'))
    expect(e.text()).toContain('Sudura T12S999 nu există în pachetele tronsonului.')
    expect(e.text()).toContain('ultimul rezultat PA-UT e „respins”')
    expect(e.text()).toContain('n-are încă buletin PM')
    // avertismentele cer bifa „am verificat”
    await e.click(e.buton('Confirmă 2 rânduri'))
    expect(st.rpc.find(r => r[0] === 'fn_sud_buletin_confirma')).toBeUndefined()
    await e.click(e.d.querySelector('input[type="checkbox"]:not([disabled])'))
    await e.click(e.buton('Confirmă 2 rânduri'))
    const c = st.rpc.find(r => r[0] === 'fn_sud_buletin_confirma')
    expect(c[1]).toEqual({ p_id: 1, p_versiune: 1, p_randuri: [
      { cod_raw: 'T12S126', rezultat: 'acceptat', data_inspectie: '2026-10-28', start_mm: null, end_mm: null, lungime_mm: null, inaltime_mm: null, adancime_mm: null, observatii: null },
      { cod_raw: 'T12S999', rezultat: 'respins', data_inspectie: '2026-10-28', start_mm: 1, end_mm: 2, lungime_mm: 3, inaltime_mm: null, adancime_mm: 0.5, observatii: 'fisura' },
    ] })
  })
  it('40001 la confirmare: mesaj de reîncărcare, lista se recitește, rândurile rămân', async () => {
    const e = await monteaza({ rpc: { fn_sud_buletin_confirma: { data: null, error: { code: '40001', message: 'sud: buletinul s-a schimbat intre timp; reincarca' } } } })
    await e.click(e.randBuletin('401'))
    await e.click(e.buton('+ Rând'))
    const inp = e.d.querySelectorAll('input[aria-label$="rând 1"]')
    await e.scrie(inp[0], 'T12S125')
    await e.scrie(inp[1], 'acceptat')
    await e.scrie(inp[2], '28.10.2026')
    const citiriInainte = st.cereri.filter(t => t === 'sud_buletine').length
    await e.click(e.buton('Confirmă 1 rânduri'))
    expect(e.text()).toContain('Buletinul s-a schimbat între timp')
    expect(st.cereri.filter(t => t === 'sud_buletine').length).toBeGreaterThan(citiriInainte)
    expect(e.d.querySelectorAll('input[aria-label$="rând 1"]')[0].value).toBe('T12S125')
  })
  it('funcția edge nepublicată: mesaj clar, introducerea manuală rămâne', async () => {
    const e = await monteaza()
    await e.click(e.randBuletin('401'))
    await e.click(e.buton('Citește cu AI'))
    expect(st.edgeApeluri).toEqual([['izo-ndt-citeste', { buletin_id: 1, model: 'principal', cerere: expect.stringMatching(UUID) }]])
    expect(e.text()).toContain('nu e publicată încă')
    expect(e.buton('+ Rând')).toBeTruthy()
  })
  it('citirea AI precompletează tabelul; „Citește din nou” compară și cere alegerea pe rândul diferit', async () => {
    const citire = (rez) => ({ data: { ok: true, citire: { antet: { numar: '401', data: '2026-10-28', nr_randuri_tiparit: 1 }, randuri: [{ cod_raw: 'T12S126', rezultat: rez, data_inspectie: '2026-10-28' }], incerte: [] } }, error: null })
    const e = await monteaza({ edge: citire('ACCEPTED') })
    await e.click(e.randBuletin('401'))
    await e.click(e.buton('Citește cu AI'))
    expect(e.d.querySelectorAll('input[aria-label$="rând 1"]')[0].value).toBe('T12S126')
    st.edge = citire('REJECTED')
    await e.click(e.buton('Citește din nou cu alt model'))
    expect(st.edgeApeluri[1]).toEqual(['izo-ndt-citeste', { buletin_id: 1, model: 'alternativ', cerere: expect.stringMatching(UUID) }])
    // două intenții (principal, alternativ) = două chei diferite
    expect(st.edgeApeluri[1][1].cerere).not.toBe(st.edgeApeluri[0][1].cerere)
    expect(e.text()).toContain('alege varianta corectă')
    expect(e.buton('Confirmă 1 rânduri').disabled).toBe(true)
    const radio = [...e.d.querySelectorAll('input[type="radio"]')]
    await e.click(radio[1])
    await e.click(e.buton('Aplică alegerile'))
    expect(e.d.querySelectorAll('input[aria-label$="rând 1"]')[1].value).toBe('REJECTED')
  })
})

dom(numeDom('IzoBuletineNdt — încărcarea'), () => {
  it('buletin_deja_incarcat → „încarcă oricum” cu motiv, pe același fișier urcat (fără a doua urcare)', async () => {
    let apel = 0
    const e = await monteaza({ rpc: { fn_sud_buletin_incarca: () => (++apel === 1 ? { data: null, error: { code: '23505', message: 'sud: buletin_deja_incarcat:1' } } : { data: 3, error: null }) } })
    await e.click(e.buton('Încarcă buletin'))
    const fisier = new File([new TextEncoder().encode('%PDF-1.7 test')], 'buletin.pdf', { type: 'application/pdf' })
    const inp = e.d.querySelector('input[type="file"]')
    Object.defineProperty(inp, 'files', { value: [fisier] })
    await e.act(async () => { inp.dispatchEvent(new e.j.window.Event('change', { bubbles: true })) })
    for (let i = 0; i < 5; i++) await new Promise(r => setTimeout(r, 5))
    await e.asteapta()
    expect(e.text()).toContain('amprentă')
    await e.scrie(e.d.querySelectorAll('select')[3], 'PA-UT')
    const campuri = [...e.d.querySelectorAll('input:not([type])')]
    await e.scrie(campuri[0], '401')
    await e.scrie(campuri[1], '28.10.2026')
    await e.click([...e.d.querySelectorAll('button')].find(b => b.textContent === 'Încarcă'))
    expect(st.urcari).toHaveLength(1)
    expect(st.urcari[0][0]).toMatch(/^1\/50\/[0-9a-f-]{36}\.pdf$/)
    expect(e.text()).toContain('deja încărcat pe tronson (#1)')
    expect(e.text()).toContain('Poți încărca oricum')
    // fără motiv nu pleacă a doua cerere
    await e.click(e.buton('Încarcă oricum'))
    expect(st.rpc.filter(r => r[0] === 'fn_sud_buletin_incarca')).toHaveLength(1)
    expect(e.text()).toContain('Motivul e obligatoriu')
    const motiv = [...e.d.querySelectorAll('label')].find(l => l.textContent.startsWith('Motivul (obligatoriu)')).querySelector('input')
    await e.scrie(motiv, 'alt laborator')
    await e.click(e.buton('Încarcă oricum'))
    expect(st.urcari).toHaveLength(1)
    const inc = st.rpc.filter(r => r[0] === 'fn_sud_buletin_incarca')
    expect(inc).toHaveLength(2)
    expect(inc[1][1]).toMatchObject({ p_tronson: 50, p_metoda: 'PA-UT', p_numar: '401', p_data: '2026-10-28', p_fisier_path: st.urcari[0][0], p_forteaza_motiv: 'alt laborator', p_citiri: null })
    expect(inc[1][1].p_sha256).toMatch(/^[0-9a-f]{64}$/)
    expect(inc[0][1].p_forteaza_motiv).toBeNull()
  })
})

// ── runda 2 (Jakarinos #1218 r1): fiecare test pică pe codul din r1 ─────
const CITIRE = (o = {}) => ({ data: { ok: true, citire: { antet: { numar: '401', data: '2026-10-28', nr_randuri_tiparit: 1 }, randuri: [{ cod_raw: 'T12S126', rezultat: 'ACCEPTED', data_inspectie: '2026-10-28' }], incerte: [], ...o } }, error: null })
async function cuRandLipit(e) {
  await e.click(e.randBuletin('401'))
  await e.click(e.buton('Lipește din Excel'))
  await e.scrie(e.d.querySelector('textarea'), 'T12S126\tacceptat\t28.10.2026')
  await e.click(e.buton('Adaugă rândurile'))
}

dom(numeDom('IzoBuletineNdt — runda 2: citirile, blocarea, închiderea'), () => {
  it('P1 :544 — a doua citire parțială / cu pagini necitite: avertismentele rămân după „Aplică alegerile”', async () => {
    const e = await monteaza({ edge: CITIRE() })
    await e.click(e.randBuletin('401'))
    await e.click(e.buton('Citește cu AI'))
    expect(e.text()).not.toContain('Pagini necitite')
    st.edge = CITIRE({ randuri: [{ cod_raw: 'T12S126', rezultat: 'REJECTED', data_inspectie: '2026-10-28' }], partial: true, pagini_necitite: [2], incerte: ['T12S126.rezultat'] })
    await e.click(e.buton('Citește din nou cu alt model'))
    await e.click([...e.d.querySelectorAll('input[type="radio"]')][0])
    await e.click(e.buton('Aplică alegerile'))
    expect(e.buton('Aplică alegerile')).toBeUndefined()
    expect(e.text()).toContain('Pagini necitite: 2.')
    expect(e.text()).toContain('Citirea AI spune că e parțială (a doua citire)')
    expect(e.text()).toContain('1 valori incerte')
    // confirmarea cere bifa, deci avertismentele contează
    await e.click(e.buton('Confirmă 1 rânduri'))
    expect(st.rpc.find(r => r[0] === 'fn_sud_buletin_confirma')).toBeUndefined()
  })

  it('P1 :614 — în timpul confirmării celulele, ștergerea și bifa sunt blocate; se trimite ce se vedea', async () => {
    const raspuns = amanat()
    const e = await monteaza({ rpc: { fn_sud_buletin_confirma: () => raspuns.p } })
    await cuRandLipit(e)
    await e.click(e.buton('Confirmă 1 rânduri'))
    expect(e.buton('Se confirmă')).toBeTruthy()
    const celule = [...e.d.querySelectorAll('input[aria-label$="rând 1"]')]
    expect(celule.length).toBe(9)
    expect(celule.every(x => x.disabled)).toBe(true)
    expect(e.d.querySelector('button[aria-label="Șterge rândul 1"]').disabled).toBe(true)
    expect(e.buton('+ Rând').disabled).toBe(true)
    // chiar dacă evenimentul ajunge (ex. extensie / tastatură), tabelul nu se schimbă
    await e.scrie(celule[1], 'respins')
    expect(e.d.querySelectorAll('input[aria-label$="rând 1"]')[1].value).toBe('acceptat')
    const c = st.rpc.find(r => r[0] === 'fn_sud_buletin_confirma')
    expect(c[1].p_randuri[0].rezultat).toBe('acceptat')
    await e.act(async () => { raspuns.rezolva({ data: null, error: { code: '40001', message: 'sud: buletinul s-a schimbat' } }) })
    await e.asteapta()
    expect(e.d.querySelectorAll('input[aria-label$="rând 1"]')[1].disabled).toBe(false)
  })

  it('P1 :291/:523 (provizoriu) — avertisment „nesalvat” + confirmare la închiderea panoului', async () => {
    const e = await monteaza()
    await cuRandLipit(e)
    expect(e.text()).toContain('nu sunt salvate')
    e.j.window.confirm.mockReturnValue(false)
    await e.click(e.buton('Închide'))
    expect(e.j.window.confirm).toHaveBeenCalledTimes(1)
    expect(e.d.querySelector('iframe')).toBeTruthy()
    expect(e.d.querySelectorAll('input[aria-label$="rând 1"]')[0].value).toBe('T12S126')
    // alt buletin din listă: aceeași întrebare
    await e.click(e.randBuletin('402'))
    expect(e.j.window.confirm).toHaveBeenCalledTimes(2)
    expect(e.d.querySelectorAll('input[aria-label$="rând 1"]')[0].value).toBe('T12S126')
    e.j.window.confirm.mockReturnValue(true)
    await e.click(e.buton('Închide'))
    expect(e.d.querySelector('iframe')).toBeNull()
  })

  it('Jak r2 P1 :257 — garda pentru alt tab din Izometrie: fără citire trece mut, cu citire nesalvată întreabă', async () => {
    let garda = 'nesetat'
    const e = await monteaza({ onGarda: f => { garda = f } })
    expect(typeof garda).toBe('function')
    expect(garda()).toBe(true)
    expect(e.j.window.confirm).not.toHaveBeenCalled()
    await cuRandLipit(e)
    e.j.window.confirm.mockReturnValue(false)
    expect(garda()).toBe(false)
    expect(e.j.window.confirm).toHaveBeenCalledTimes(1)
    e.j.window.confirm.mockReturnValue(true)
    expect(garda()).toBe(true)
    curata.pop()()   // demontarea scoate garda
    expect(garda).toBeNull()
  })

  it('fără nimic în tabel, închiderea nu întreabă', async () => {
    const e = await monteaza()
    await e.click(e.randBuletin('401'))
    await e.click(e.buton('Închide'))
    expect(e.j.window.confirm).not.toHaveBeenCalled()
    expect(e.d.querySelector('iframe')).toBeNull()
  })

  it('P1 :257 — lipirea „ILIZIBIL<TAB>respins” păstrează rândul, marcat de verificat', async () => {
    const e = await monteaza()
    await e.click(e.randBuletin('401'))
    await e.click(e.buton('Lipește din Excel'))
    await e.scrie(e.d.querySelector('textarea'), 'ILIZIBIL\trespins\t28.10.2026\nT12S125\tacceptat\t28.10.2026')
    await e.click(e.buton('Adaugă rândurile'))
    expect(e.d.querySelectorAll('input[aria-label$="rând 1"]')[0].value).toBe('ILIZIBIL')
    expect(e.d.querySelectorAll('input[aria-label$="rând 2"]')[0].value).toBe('T12S125')
    expect(e.text()).toContain('Adăugate 2 rânduri (1 cu codul fără cifre, marcate de verificat)')
    expect(e.text()).toContain('poate un antet nerecunoscut')
  })
})

dom(numeDom('IzoBuletineNdt — runda 2: încărcarea'), () => {
  async function completeaza(e) {
    await e.alegeFisier()
    await e.scrie(e.d.querySelectorAll('select')[3], 'PA-UT')
    const campuri = [...e.d.querySelectorAll('input:not([type])')]
    await e.scrie(campuri[0], '409')
    await e.scrie(campuri[1], '28.10.2026')
  }

  it('P2 :249/:294 — răspunsul unei încărcări din panoul închis nu închide panoul nou și nu deschide nimic', async () => {
    const raspuns = amanat()
    const e = await monteaza({ rpc: { fn_sud_buletin_incarca: () => raspuns.p } })
    await e.click(e.buton('Încarcă buletin'))
    await completeaza(e)
    await e.click([...e.d.querySelectorAll('button')].find(b => b.textContent === 'Încarcă'))
    expect(e.buton('Se încarcă…')).toBeTruthy()
    await e.click(e.buton('Închide'))
    await e.click(e.buton('Încarcă buletin'))
    expect(e.text()).toContain('Buletin nou pe T12')
    await e.act(async () => { raspuns.rezolva({ data: 1, error: null }) })
    await e.asteapta()
    expect(e.text()).toContain('Buletin nou pe T12')
    expect(e.d.querySelector('iframe')).toBeNull()
  })

  it('P2 :349 — dublura de pe alt tronson: arată tronsonul și „Deschide” trece pe el și deschide buletinul', async () => {
    const sha = createHash('sha256').update('%PDF-1.7 test').digest('hex')
    const T13 = { id: 51, proiect_id: 1, cod: 'T13' }
    const e = await monteaza({ tronsoane: [TRONSON, T13], tabele: t => ({ ...t, sud_buletine: [...t.sud_buletine, BUL(5, { tronson_id: 51, metoda: 'PM', fisier_sha256: sha, fisier_path: '1/51/0f8fad5b-d9cb-469f-a165-708677289505.pdf' })] }) })
    expect(e.randBuletin('405')).toBeUndefined()
    await e.click(e.buton('Încarcă buletin'))
    await e.alegeFisier()
    const leg = [...e.d.querySelectorAll('a')].find(a => a.textContent.includes('405'))
    expect(leg.textContent).toContain('pe tronsonul T13')
    await e.click(leg)
    await e.asteapta()
    expect(e.d.querySelector('[aria-label="Tronson"]').value).toBe('51')
    expect(e.d.querySelector('iframe').getAttribute('src')).toContain('1/51/')
    expect(e.text()).toContain('PM 405')
    expect(e.text()).not.toContain('Buletin nou pe')
  })
})

// ── 20270115b: citirea păstrată pe server (sud_citiri) + cheia cererii ───────────────────────────────
const SALVAT = (cod, rez = 'acceptat') => ({ antet: { firma: null, metoda: 'PA-UT', numar: '401', data: '2026-10-28', tronson: 'T12', nr_randuri_tiparit: 1, partial: false, pagini_necitite: [] },
  randuri: [{ cod_raw: cod, rezultat: rez, data_inspectie: '2026-10-28', start_mm: null, end_mm: null, lungime_mm: null, inaltime_mm: null, adancime_mm: null, observatii: null }],
  incerte: [], partial: false, pagini_necitite: [] })
const CIT = (id, tip, citire, o = {}) => ({ id, buletin_id: 1, proiect_id: 1, tip, model: tip === 'principal' ? MODEL_SONNET : MODEL_OPUS, stare: 'gata', citire, creat_la: '2026-11-28T09:00:00Z', ...o })
// forma reală a răspunsului edge (handler.ts): cost_usd + cost_cunoscut sunt mereu prezente
const EDGE_OK = (citire, o = {}) => ({ data: { success: true, salvata: true, citire_id: 31, idempotent: false, model: MODEL_SONNET, citire, cost_usd: 0.0123, cost_cunoscut: true, ...o }, error: null })
const NESALVAT = { salvata: false, citire_id: null, avertisment: 'salvare_neconfirmata' }
const EDGE_ERR = (status, eroare, mesaj = 'm') => () => ({ data: null, error: { name: status ? 'FunctionsHttpError' : 'FunctionsFetchError', message: 'x', context: status ? { status, clone: () => ({ json: () => Promise.resolve({ success: false, eroare, mesaj }) }), json: () => Promise.resolve({}) } : undefined } })

dom(numeDom('IzoBuletineNdt — 20270115b: citirile salvate pe server'), () => {
  it('la deschiderea ciornei se încarcă ultima citire principală salvată; fără corecturi nu e nimic „nesalvat” (închiderea nu întreabă)', async () => {
    const e = await monteaza({ tabele: t => ({ ...t, sud_citiri: [CIT(3, 'principal', SALVAT('T12S125')), CIT(4, 'principal', SALVAT('T12S126')), CIT(5, 'principal', SALVAT('T12S127'), { stare: 'in_curs', citire: null })] }) })
    await e.click(e.randBuletin('401'))
    expect(e.d.querySelectorAll('input[aria-label$="rând 1"]')[0].value).toBe('T12S126')
    expect(e.text()).toContain(`Citirea AI salvată (${MODEL_SONNET}`)
    expect(e.text()).toContain('nicio corectură nesalvată')
    expect(e.text()).not.toContain('nu sunt salvate')
    expect(st.edgeApeluri).toEqual([])   // nicio citire nouă, nicio plată
    await e.click(e.buton('Închide'))
    expect(e.j.window.confirm).not.toHaveBeenCalled()
    expect(e.d.querySelector('iframe')).toBeNull()
  })

  it('o corectură manuală peste citirea salvată = avertisment „corecturile nu sunt salvate” + confirmare la închidere; refăcută = fără', async () => {
    const e = await monteaza({ tabele: t => ({ ...t, sud_citiri: [CIT(3, 'principal', SALVAT('T12S126'))] }) })
    await e.click(e.randBuletin('401'))
    const rez = () => e.d.querySelectorAll('input[aria-label$="rând 1"]')[1]
    await e.scrie(rez(), 'respins')
    expect(e.text()).toContain('Corecturile tale din tabel nu sunt salvate')
    e.j.window.confirm.mockReturnValue(false)
    await e.click(e.buton('Închide'))
    expect(e.j.window.confirm).toHaveBeenCalledTimes(1)
    expect(e.d.querySelector('iframe')).toBeTruthy()
    await e.scrie(rez(), 'acceptat')
    expect(e.text()).not.toContain('nu sunt salvate')
    await e.click(e.buton('Închide'))
    expect(e.j.window.confirm).toHaveBeenCalledTimes(1)
    expect(e.d.querySelector('iframe')).toBeNull()
  })

  it('a doua citire salvată, mai nouă decât principala, redeschide comparația; una mai veche nu', async () => {
    const e = await monteaza({ tabele: t => ({ ...t, sud_citiri: [CIT(3, 'principal', SALVAT('T12S126')), CIT(6, 'alternativ', SALVAT('T12S126', 'respins'))] }) })
    await e.click(e.randBuletin('401'))
    expect(e.text()).toContain('A doua citire salvată e deschisă pentru comparație')
    expect(e.buton('Aplică alegerile')).toBeTruthy()
    const v = await monteaza({ tabele: t => ({ ...t, sud_citiri: [CIT(2, 'alternativ', SALVAT('T12S126', 'respins')), CIT(3, 'principal', SALVAT('T12S126'))] }) })
    await v.click(v.randBuletin('401'))
    expect(v.buton('Aplică alegerile')).toBeUndefined()
    expect(v.d.querySelectorAll('input[aria-label$="rând 1"]')[1].value).toBe('acceptat')
  })

  it('citirea salvărilor eșuată = eroare vizibilă (nu „nicio citire”); introducerea manuală rămâne', async () => {
    const e = await monteaza({ erori: { sud_citiri: { code: '42P01', message: 'relation "public.sud_citiri" does not exist' } } })
    await e.click(e.randBuletin('401'))
    expect(e.text()).toContain('Citirile AI salvate nu s-au putut citi')
    expect(e.buton('+ Rând')).toBeTruthy()
  })

  it('citire nouă salvată de server: fără avertisment; nesalvată (salvata ≠ true): avertismentul rămâne și închiderea întreabă', async () => {
    const e = await monteaza({ edge: EDGE_OK(SALVAT('T12S126')) })
    await e.click(e.randBuletin('401'))
    await e.click(e.buton('Citește cu AI'))
    expect(e.d.querySelectorAll('input[aria-label$="rând 1"]')[0].value).toBe('T12S126')
    expect(e.text()).toContain('nicio corectură nesalvată')
    await e.click(e.buton('Închide'))
    expect(e.j.window.confirm).not.toHaveBeenCalled()
    const n = await monteaza({ edge: EDGE_OK(SALVAT('T12S126'), NESALVAT) })
    await n.click(n.randBuletin('401'))
    await n.click(n.buton('Citește cu AI'))
    expect(n.text()).toContain('serverul NU a confirmat salvarea')
    expect(n.text()).toContain('nu sunt salvate')
    n.j.window.confirm.mockReturnValue(false)
    await n.click(n.buton('Închide'))
    expect(n.j.window.confirm).toHaveBeenCalledTimes(1)
  })

  it('L05: după un răspuns necunoscut (rețea / 5xx / în lucru) apăsarea următoare trimite ACEEAȘI cheie; după un rezultat cert, cheie nouă', async () => {
    const e = await monteaza({ edge: EDGE_ERR(0) })
    await e.click(e.randBuletin('401'))
    await e.click(e.buton('Citește cu AI'))
    expect(e.text()).toContain('se reia ACEEAȘI cerere')
    st.edge = EDGE_ERR(409, 'citire_in_curs', 'O citire e în lucru.')
    await e.click(e.buton('Citește cu AI'))
    expect(e.text()).toContain('nu se plătește de două ori')
    st.edge = EDGE_OK(SALVAT('T12S126'), { idempotent: true })
    await e.click(e.buton('Citește cu AI'))
    expect(e.text()).toContain('fără o nouă plată')
    const k = st.edgeApeluri.map(a => a[1].cerere)
    expect(k[0]).toMatch(UUID); expect(k[1]).toBe(k[0]); expect(k[2]).toBe(k[0])
    // după citirea certă: o apăsare nouă = intenție nouă
    st.edge = EDGE_ERR(429, 'prea_multe_citiri', 'maxim 5')
    await e.click(e.buton('Citește cu AI'))
    expect(st.edgeApeluri[3][1].cerere).not.toBe(k[0])
    expect(e.text()).toContain('maxim 5')
    // refuzul cert scoate și el cheia
    st.edge = EDGE_OK(SALVAT('T12S126'))
    await e.click(e.buton('Citește cu AI'))
    expect(st.edgeApeluri[4][1].cerere).not.toBe(st.edgeApeluri[3][1].cerere)
  })
})

// ── review PR #1222 r1 P1: cheia cererii nu se pierde după o salvare neconfirmată ───────────────────────────────
// Pe r1 aceste teste pică: răspunsul 200 cu salvata:false era clasificat „ok” și cheia se ștergea (reprodus de Jakarinos), iar la
// redeschidere se încărcau doar rândurile „gata”.
const PREF = 'izoNdtCitire:'
const KP = '0b8f7a32-5c1d-4e2f-9a6b-1c2d3e4f5a6b'
const intrari = e => {
  const s = e.j.window.localStorage, out = []
  for (let i = 0; i < s.length; i++) { const k = s.key(i); if (k.startsWith(PREF)) out.push(JSON.parse(s.getItem(k))) }
  return out
}
const salvari = () => st.rpc.filter(r => r[0] === 'fn_sud_citire_salveaza')
const rand1 = e => e.d.querySelectorAll('input[aria-label$="rând 1"]')[0]?.value

dom(numeDom('IzoBuletineNdt — PR #1222 r2: cheia păstrată și reluarea salvării'), () => {
  it('200 cu salvata:false: cheia + citirea rămân (și în browser); „Citește” nu mai plătește; «Reia salvarea» salvează cu ACEEAȘI cheie, fără apel AI', async () => {
    const e = await monteaza({ edge: EDGE_OK(SALVAT('T12S126'), NESALVAT), rpc: { fn_sud_citire_salveaza: { data: 31, error: null } } })
    await e.click(e.randBuletin('401'))
    await e.click(e.buton('Citește cu AI'))
    const cheie = st.edgeApeluri[0][1].cerere
    expect(cheie).toMatch(UUID)
    expect(intrari(e)).toEqual([expect.objectContaining({ cerere: cheie, buletin_id: 1, tip: 'principal', faza: 'nesalvata',
      raspuns: { citire: SALVAT('T12S126'), cost_usd: 0.0123, cost_cunoscut: true, model: MODEL_SONNET } })])
    expect(e.text()).toContain('Citire nesalvată')
    expect(e.text()).toContain('E păstrată în acest browser')
    // o nouă apăsare pe „Citește” NU pornește un apel plătit cât citirea nesalvată e păstrată
    await e.click(e.buton('Citește cu AI'))
    expect(st.edgeApeluri).toHaveLength(1)
    expect(e.text()).toContain('apasă «Reia salvarea»')
    await e.click(e.buton('Reia salvarea'))
    expect(salvari()).toEqual([['fn_sud_citire_salveaza', { p_cheie: cheie, p_citire: SALVAT('T12S126'), p_cost_usd: 0.0123, p_cost_cunoscut: true, p_eroare: null }]])
    expect(st.edgeApeluri).toHaveLength(1)
    expect(e.text()).toContain('salvată pe server (#31)')
    expect(e.text()).toContain('nicio corectură nesalvată')
    expect(e.buton('Reia salvarea')).toBeUndefined()
    expect(intrari(e)).toEqual([])
    // intenția s-a încheiat: o citire nouă = cheie nouă
    st.edge = EDGE_OK(SALVAT('T12S126'))
    await e.click(e.buton('Citește cu AI'))
    expect(st.edgeApeluri[1][1].cerere).not.toBe(cheie)
    expect(intrari(e)).toEqual([])
  })

  it('reluarea cu rezultat necunoscut (rețea, 42501) păstrează cheia și citirea; 55000 (încheiată altfel) o scoate, cu mesaj; rândurile rămân', async () => {
    const e = await monteaza({ edge: EDGE_OK(SALVAT('T12S126'), NESALVAT), rpc: { fn_sud_citire_salveaza: { data: null, error: { code: '', message: 'TypeError: Failed to fetch' }, status: 0 } } })
    await e.click(e.randBuletin('401'))
    await e.click(e.buton('Citește cu AI'))
    const cheie = st.edgeApeluri[0][1].cerere
    await e.click(e.buton('Reia salvarea'))
    expect(e.text()).toContain('Salvarea nu s-a confirmat')
    expect(intrari(e)).toHaveLength(1); expect(e.buton('Reia salvarea')).toBeTruthy()
    st.rpcRaspuns.fn_sud_citire_salveaza = { data: null, error: { code: '42501', message: 'sud: doar cel care a pornit citirea o poate inchide' } }
    await e.click(e.buton('Reia salvarea'))
    expect(intrari(e)).toHaveLength(1); expect(e.buton('Reia salvarea')).toBeTruthy()
    st.rpcRaspuns.fn_sud_citire_salveaza = { data: null, error: { code: '55000', message: 'sud: cererea de citire e deja incheiata (esuat)' } }
    await e.click(e.buton('Reia salvarea'))
    expect(intrari(e)).toEqual([]); expect(e.buton('Reia salvarea')).toBeUndefined()
    expect(e.text()).toContain('deja încheiată pe server')
    expect(salvari().map(r => r[1].p_cheie)).toEqual([cheie, cheie, cheie])
    expect(st.edgeApeluri).toHaveLength(1)
    expect(rand1(e)).toBe('T12S126')
    expect(e.text()).toContain('nu sunt salvate')
  })

  it('redeschiderea: încărcarea citește și rândul in_curs al cheii păstrate → citirea nesalvată revine cu «Reia salvarea»; cu rândul „gata”, intrarea iese', async () => {
    const e = await monteaza({ edge: EDGE_OK(SALVAT('T12S127'), NESALVAT), tabele: t => ({ ...t, sud_citiri: [CIT(3, 'principal', SALVAT('T12S125'))] }) })
    await e.click(e.randBuletin('401'))
    expect(rand1(e)).toBe('T12S125')
    await e.click(e.buton('Citește cu AI'))
    const cheie = st.edgeApeluri[0][1].cerere
    expect(rand1(e)).toBe('T12S127')
    // pe server cererea a rămas in_curs (salvarea edge-ului nu s-a confirmat)
    st.tabele.sud_citiri.push(CIT(4, 'principal', null, { stare: 'in_curs', cheie_idempotenta: cheie }))
    await e.click(e.buton('Închide'))
    expect(e.d.querySelector('iframe')).toBeNull()
    await e.click(e.randBuletin('401'))
    expect(rand1(e)).toBe('T12S127')                       // cea nesalvată (#4, in_curs) e mai nouă decât #3
    expect(e.text()).toContain('NU e salvată pe server')
    expect(e.buton('Reia salvarea')).toBeTruthy()
    expect(intrari(e)).toHaveLength(1)
    expect(st.edgeApeluri).toHaveLength(1)
    // serverul a salvat-o de fapt (doar răspunsul s-a pierdut): la redeschidere intrarea iese, citirea vine din server
    st.tabele.sud_citiri[1] = { ...st.tabele.sud_citiri[1], stare: 'gata', citire: SALVAT('T12S127') }
    await e.click(e.buton('Închide'))
    await e.click(e.randBuletin('401'))
    expect(intrari(e)).toEqual([])
    expect(e.buton('Reia salvarea')).toBeUndefined()
    expect(e.text()).toContain(`Citirea AI salvată (${MODEL_SONNET}`)
    expect(rand1(e)).toBe('T12S127')
    expect(st.edgeApeluri).toHaveLength(1)
  })

  it('pagină nouă: cheia păstrată „trimisa” cu rând in_curs se refolosește; cu rând „esuat” iese, iar apăsarea pornește o cerere nouă', async () => {
    const intr = { v: 1, cerere: KP, buletin_id: 1, tip: 'principal', faza: 'trimisa', creat_la: '2026-11-28T10:00:00.000Z' }
    const e = await monteaza({ stocare: { [PREF + KP]: intr }, edge: EDGE_ERR(409, 'citire_in_curs', 'O citire e în lucru.'),
      tabele: t => ({ ...t, sud_citiri: [CIT(4, 'principal', null, { stare: 'in_curs', cheie_idempotenta: KP })] }) })
    await e.click(e.randBuletin('401'))
    expect(e.text()).toContain('reia aceeași cerere')
    await e.click(e.buton('Citește cu AI'))
    expect(st.edgeApeluri[0][1].cerere).toBe(KP)
    expect(intrari(e).map(x => x.cerere)).toEqual([KP])
    const v = await monteaza({ stocare: { [PREF + KP]: intr }, edge: EDGE_OK(SALVAT('T12S126')),
      tabele: t => ({ ...t, sud_citiri: [CIT(4, 'principal', null, { stare: 'esuat', cheie_idempotenta: KP, eroare_cod: 'apel_ai_esuat' })] }) })
    await v.click(v.randBuletin('401'))
    expect(intrari(v)).toEqual([])
    expect(v.text()).toContain('s-a încheiat pe server cu eroare (apel_ai_esuat)')
    await v.click(v.buton('Citește cu AI'))
    expect(st.edgeApeluri[0][1].cerere).not.toBe(KP)
  })

  it('pagină nouă cu o citire nesalvată păstrată: fără rând pe server → în tabel + «Reia salvarea»; citirea serverului picată → intrarea rămâne neatinsă', async () => {
    const intr = { v: 1, cerere: KP, buletin_id: 1, tip: 'principal', faza: 'nesalvata', creat_la: '2026-11-28T10:00:00.000Z',
      raspuns: { citire: SALVAT('T12S126'), cost_usd: 0.0123, cost_cunoscut: true, model: MODEL_SONNET } }
    const e = await monteaza({ stocare: { [PREF + KP]: intr }, rpc: { fn_sud_citire_salveaza: { data: 44, error: null } } })
    await e.click(e.randBuletin('401'))
    expect(rand1(e)).toBe('T12S126')
    expect(e.buton('Reia salvarea')).toBeTruthy(); expect(intrari(e)).toHaveLength(1)
    await e.click(e.buton('Reia salvarea'))
    expect(salvari()[0][1]).toEqual({ p_cheie: KP, p_citire: SALVAT('T12S126'), p_cost_usd: 0.0123, p_cost_cunoscut: true, p_eroare: null })
    expect(intrari(e)).toEqual([]); expect(e.text()).toContain('nicio corectură nesalvată')
    expect(st.edgeApeluri).toEqual([])
    const v = await monteaza({ stocare: { [PREF + KP]: intr }, erori: { sud_citiri: { code: '', message: 'TypeError: Failed to fetch' } } })
    await v.click(v.randBuletin('401'))
    expect(v.text()).toContain('Citirile AI salvate nu s-au putut citi')
    expect(v.buton('Reia salvarea')).toBeTruthy(); expect(intrari(v)).toHaveLength(1)
  })

  it('panoul închis cât răspunsul e în drum: „salvare neconfirmată” ajunge totuși în browser (decizia cheii înaintea tokenului) și revine la redeschidere', async () => {
    const a = amanat()
    const e = await monteaza({ edge: () => a.p })
    await e.click(e.randBuletin('401'))
    await e.click(e.buton('Citește cu AI'))
    expect(intrari(e)).toEqual([expect.objectContaining({ faza: 'trimisa' })])
    await e.click(e.buton('Închide'))
    expect(e.d.querySelector('iframe')).toBeNull()
    a.rezolva(EDGE_OK(SALVAT('T12S126'), NESALVAT))
    await e.asteapta()
    expect(intrari(e)).toEqual([expect.objectContaining({ faza: 'nesalvata', raspuns: expect.objectContaining({ cost_usd: 0.0123 }) })])
    await e.click(e.randBuletin('401'))
    expect(rand1(e)).toBe('T12S126')
    expect(e.buton('Reia salvarea')).toBeTruthy()
  })

  it('L05: dacă browserul nu poate păstra cheia, citirea plătită NU pornește (introducerea manuală rămâne)', async () => {
    const e = await monteaza({ stocareRupta: true, edge: EDGE_OK(SALVAT('T12S126')) })
    await e.click(e.randBuletin('401'))
    await e.click(e.buton('Citește cu AI'))
    expect(st.edgeApeluri).toEqual([])
    expect(e.text()).toContain('Browserul nu permite păstrarea cererii')
    expect(e.buton('+ Rând')).toBeTruthy()
  })

  it('«Renunță la ea» = alegerea omului: intrarea iese după confirmare, apăsarea următoare pornește o cerere nouă', async () => {
    const e = await monteaza({ edge: EDGE_OK(SALVAT('T12S126'), NESALVAT) })
    await e.click(e.randBuletin('401'))
    await e.click(e.buton('Citește cu AI'))
    const cheie = st.edgeApeluri[0][1].cerere
    e.j.window.confirm.mockReturnValueOnce(false)
    await e.click(e.buton('Renunță la ea'))
    expect(intrari(e)).toHaveLength(1)
    await e.click(e.buton('Renunță la ea'))
    expect(intrari(e)).toEqual([]); expect(e.buton('Reia salvarea')).toBeUndefined()
    st.edge = EDGE_OK(SALVAT('T12S126'))
    await e.click(e.buton('Citește cu AI'))
    expect(st.edgeApeluri[1][1].cerere).not.toBe(cheie)
  })

  it('ordinea livrării: edge nou + bază fără 20270115b → mesajul „actualizare”, nimic păstrat în browser, introducerea manuală rămâne', async () => {
    const e = await monteaza({ edge: EDGE_ERR(503, 'actualizare_in_curs', 'Citirea cu AI e oprită cât se face actualizarea serverului. Nimic consumat.') })
    await e.click(e.randBuletin('401'))
    await e.click(e.buton('Citește cu AI'))
    expect(e.text()).toContain('actualizarea serverului')
    expect(intrari(e)).toEqual([])
    expect(e.buton('+ Rând')).toBeTruthy()
  })
})

// ── Import în masă din dosar (CTC S2): JSON-ul extractorului (fixture comun cu testele Python) + PDF-urile împărțite ──
const JSON_IMPORT = readFileSync(new URL('../scripts/ctc/ndt_import/fixtures/ndt_import_T1_sintetic.json', import.meta.url), 'utf8')
const BUL_IMPORT = citesteJsonImport(JSON_IMPORT).date.buletine
const T1 = { id: 50, proiect_id: 1, cod: 'T1' }
const TABELE_T1 = t => ({ ...t, sud_buletine: [], sud_buletin_randuri: [],
  executie_tevi: [10, 11, 12, 20, 21, 22].map((n, i) => ({ id: 200 + i, pachet_id: 7, tip_rand: 'teava', sudura_cod: `T1S${n}` })) })
// o ciornă deja încărcată din import, cu citirea locală păstrată la buletin (sud_buletine.citiri)
const CIORNA_IMPORT = (id, i) => BUL(id, { metoda: BUL_IMPORT[i].metoda, numar: BUL_IMPORT[i].numar, data_buletin: BUL_IMPORT[i].data, fisier_sha256: BUL_IMPORT[i].pdf.sha256,
  citiri: citireLocalaPentruServer(BUL_IMPORT[i], { jsonSha256: 'b'.repeat(64) }) })
async function alegeFisiereImport(e, eticheta, fisiere) {
  const inp = e.d.querySelector(`input[aria-label="${eticheta}"]`)
  Object.defineProperty(inp, 'files', { value: fisiere, configurable: true })
  await e.act(async () => { inp.dispatchEvent(new e.j.window.Event('change', { bubbles: true })) })
  for (let i = 0; i < 20; i++) await new Promise(r => setTimeout(r, 5))
  await e.asteapta()
}
const pdfImport = nume => new File([new TextEncoder().encode(`%PDF-1.7 ${nume}`)], nume, { type: 'application/pdf' })

dom(numeDom('IzoBuletineNdt — import în masă din dosar (CTC S2)'), () => {
  it('previzualizare cu numărători, nimic scris; „Încarcă” = ciorne prin fn_sud_buletin_incarca cu citirea locală; nicio confirmare, niciun apel AI', async () => {
    let id = 600
    const e = await monteaza({ tronsoane: [T1], tabele: TABELE_T1, rpc: { fn_sud_buletin_incarca: args => {
      st.tabele.sud_buletine.push(BUL(++id, { metoda: args.p_metoda, numar: args.p_numar, data_buletin: args.p_data, fisier_sha256: args.p_sha256, fisier_path: args.p_fisier_path, citiri: args.p_citiri }))
      return { data: id, error: null }
    } } })
    await e.click(e.buton('Import în masă din dosar'))
    await alegeFisiereImport(e, 'JSON import', [new File([JSON_IMPORT], 'ndt_import_T1.json', { type: 'application/json' })])
    await alegeFisiereImport(e, 'PDF-uri import', [...BUL_IMPORT.map(b => pdfImport(b.pdf.nume)), pdfImport('străin.pdf')])
    const n = e.d.querySelector('[aria-label="Numărători"]').textContent
    expect(n).toContain('5 buletine în JSON')
    expect(n).toContain('4 sigure din citirea locală')
    expect(n).toContain('1 de citit cu AI')
    expect(n).toContain('5 de încărcat acum (16 rânduri)')
    expect(n).toContain('0 nu se încarcă')
    expect(n).toContain('6 PDF-uri alese, 1 nefolosite')
    // laboratorul citit apare sub număr
    expect(e.text()).toContain('LABFICTIV')
    expect(st.urcari).toEqual([])
    expect(st.rpc.filter(r => r[0] !== 'fn_sud_drept' && r[0] !== 'fn_sud_drept_buletine')).toEqual([])
    e.j.window.confirm.mockReturnValueOnce(false)
    await e.click(e.buton('Încarcă 5 ciorne'))
    expect(st.urcari).toEqual([])
    await e.click(e.buton('Încarcă 5 ciorne'))
    for (let i = 0; i < 10; i++) await e.asteapta()
    const inc = st.rpc.filter(r => r[0] === 'fn_sud_buletin_incarca').map(r => r[1])
    expect(inc.map(a => [a.p_metoda, a.p_numar, a.p_data, a.p_tronson])).toEqual([['PA-UT', '501', '2025-10-05', 50], ['PM', '502', '2025-10-05', 50], ['PA-UT', '503', '2025-10-12', 50], ['PM', '504', '2025-10-12', 50], ['PA-UT', '505', '2025-10-14', 50]])
    expect(inc.map(a => a.p_sha256)).toEqual(BUL_IMPORT.map(b => b.pdf.sha256))
    // laboratorul citit de extractor merge în p_firma (firma_citita); la al cincilea nu s-a citit → null
    expect(inc.every(a => a.p_citiri.format === 'gazpet-ndt-citire-locala' && a.p_forteaza_motiv === null)).toBe(true)
    expect(inc.map(a => a.p_firma)).toEqual(['LABFICTIV', 'LABFICTIV', 'LABFICTIV', 'LABFICTIV', null])
    expect(inc.map(a => a.p_citiri.antet.laborator)).toEqual(['LABFICTIV', 'LABFICTIV', 'LABFICTIV', 'LABFICTIV', null])
    expect(inc[2].p_citiri.stare).toBe('ai_necesar')
    expect(inc[0].p_citiri.randuri).toEqual(BUL_IMPORT[0].randuri)
    // S438 / S438R / S438R2 pleacă la server cu remedierea 0 / 1 / 2 pe aceeași sudură (serverul o recalculează oricum la confirmare)
    expect(inc[4].p_citiri.randuri.map(r => [r.cod, r.remediere])).toEqual([['T1S438', 0], ['T1S438', 1], ['T1S438', 2]])
    expect(st.urcari.map(u => u[0])).toEqual(inc.map(a => a.p_fisier_path))
    expect(st.urcari.every(u => /^1\/50\/[0-9a-f-]{36}\.pdf$/.test(u[0]) && u[1].upsert === false)).toBe(true)
    expect(st.rpc.some(r => r[0] === 'fn_sud_buletin_confirma')).toBe(false)
    expect(st.edgeApeluri).toEqual([])
    expect(e.d.querySelectorAll('button').length).toBeGreaterThan(0)
    expect([...e.d.querySelectorAll('button')].filter(b => b.textContent.includes('Deschide pentru confirmare'))).toHaveLength(5)
  })

  it('ciorna din import, „local sigur”: rândurile precompletate, marcate L, confirmarea trimite exact rândurile; fără AI', async () => {
    const e = await monteaza({ tronsoane: [T1], tabele: t => ({ ...TABELE_T1(t), sud_buletine: [CIORNA_IMPORT(1, 1)] }), rpc: { fn_sud_buletin_confirma: { data: 3, error: null } } })
    await e.click(e.randBuletin('502'))
    expect(e.d.querySelector('[aria-label="Citire locală"]').textContent).toContain('aceleași rânduri')
    const coduri = [...e.d.querySelectorAll('input[aria-label^="Cod sudură rând"]')].map(x => x.value)
    expect(coduri).toEqual(['GAZPET TR1 S10', 'GAZPET TR1 S11R', 'GAZPET TR1 S12'])
    expect([...e.d.querySelectorAll('tbody td')].filter(td => /^\d+ L$/.test(td.textContent))).toHaveLength(3)
    expect(e.buton('Citește din nou cu alt model')).toBeUndefined()
    expect(e.text()).toContain('Citirea locală e salvată pe server')
    const bifa = e.d.querySelector('input[type="checkbox"]:not([disabled])')
    if (bifa) await e.click(bifa)
    await e.click(e.buton('Confirmă 3 rânduri'))
    const c = st.rpc.find(r => r[0] === 'fn_sud_buletin_confirma')
    expect(c[1].p_randuri.map(r => [r.cod_raw, r.rezultat, r.data_inspectie])).toEqual([
      ['GAZPET TR1 S10', 'acceptat', '2025-10-01'], ['GAZPET TR1 S11R', 'acceptat', '2025-10-03'], ['GAZPET TR1 S12', 'acceptat', '2025-10-02']])
    expect(st.edgeApeluri).toEqual([])
  })

  it('rândul cu indicații multiple: valorile în observații, avertisment pe rând până la confirmare', async () => {
    const e = await monteaza({ tronsoane: [T1], tabele: t => ({ ...TABELE_T1(t), sud_buletine: [CIORNA_IMPORT(1, 0)] }) })
    await e.click(e.randBuletin('501'))
    expect(e.d.querySelector('input[aria-label="Observații rând 2"]').value).toBe('Indicații multiple: start 231/740; end 264/965; lungime 33/225')
    expect(e.text()).toContain('Mai multe indicații în aceeași celulă')
    await e.scrie(e.d.querySelector('input[aria-label="Cod sudură rând 2"]'), 'GAZPET TR1 S11 ')
    expect(e.text()).toContain('Mai multe indicații în aceeași celulă')
  })

  it('ciorna „AI necesar”: nimic precompletat, motivul vizibil, butonul AI existent; precompletarea la cerere aduce avertismentele', async () => {
    const e = await monteaza({ tronsoane: [T1], tabele: t => ({ ...TABELE_T1(t), sud_buletine: [CIORNA_IMPORT(1, 2)] }) })
    await e.click(e.randBuletin('503'))
    expect(e.d.querySelectorAll('input[aria-label^="Cod sudură rând"]')).toHaveLength(0)
    expect(e.text()).toContain('Citirea locală NU e sigură')
    expect(e.text()).toContain('sudura T1S22 e citită doar de MinerU')
    expect(e.buton('Citește cu AI')).toBeTruthy()
    expect(st.edgeApeluri).toEqual([])
    await e.click(e.buton('Precompletează totuși din citirea locală'))
    expect(e.d.querySelectorAll('input[aria-label^="Cod sudură rând"]')).toHaveLength(3)
    expect(e.text()).toContain('Citirea locală nu e sigură: pagina 2: sudura T1S22 e citită doar de MinerU')
    expect(e.text()).toContain('Rând citit de un singur cititor')
  })

  it('citirea locală a altui buletin (metodă / număr / dată diferite) nu se folosește și se spune', async () => {
    const r = CIORNA_IMPORT(1, 1)
    const e = await monteaza({ tronsoane: [T1], tabele: t => ({ ...TABELE_T1(t), sud_buletine: [{ ...r, numar: '777' }] }) })
    await e.click(e.randBuletin('777'))
    expect(e.text()).toContain('e a altui buletin')
    expect(e.d.querySelectorAll('input[aria-label^="Cod sudură rând"]')).toHaveLength(0)
  })

  it('ciorna cu o citire AI deja făcută: rândurile locale NU se pun peste ea (se restaurează AI-ul), cele locale rămân la cerere (r1 P1)', async () => {
    const citireAi = { antet: { numar: '502', data: '2025-10-05' }, randuri: [{ cod_raw: 'GAZPET TR1 S10', rezultat: 'acceptat', data_inspectie: '2025-10-01' }], incerte: [], partial: false, pagini_necitite: [] }
    const e = await monteaza({ tronsoane: [T1], tabele: t => ({ ...TABELE_T1(t), sud_buletine: [CIORNA_IMPORT(1, 1)],
      sud_citiri: [{ id: 5, buletin_id: 1, tip: 'principal', model: 'sonnet', stare: 'gata', citire: citireAi, creat_la: '2026-11-29T08:00:00Z', cheie_idempotenta: '0f8fad5b-d9cb-469f-a165-708677289501', eroare_cod: null }] }) })
    await e.click(e.randBuletin('502'))
    expect([...e.d.querySelectorAll('input[aria-label^="Cod sudură rând"]')].map(x => x.value)).toEqual(['GAZPET TR1 S10'])
    expect(e.text()).toContain('Rândurile locale nu au fost puse automat: buletinul are deja o citire AI')
    expect(e.text()).toContain('Citirea AI salvată')
    await e.click(e.buton('Precompletează din citirea locală'))
    expect(e.d.querySelectorAll('input[aria-label^="Cod sudură rând"]')).toHaveLength(3)
  })

  it('ciorna cu o cerere AI păstrată în browser: nicio precompletare automată (r1 P1)', async () => {
    const cheie = '0f8fad5b-d9cb-469f-a165-708677289502'
    const e = await monteaza({ tronsoane: [T1], tabele: t => ({ ...TABELE_T1(t), sud_buletine: [CIORNA_IMPORT(1, 1)] }),
      stocare: { [`izoNdtCitire:${cheie}`]: { v: 1, cerere: cheie, buletin_id: 1, tip: 'principal', faza: 'trimisa', creat_la: '2026-11-29T08:00:00Z' } } })
    await e.click(e.randBuletin('502'))
    expect(e.d.querySelectorAll('input[aria-label^="Cod sudură rând"]')).toHaveLength(0)
    expect(e.text()).toContain('e păstrată o cerere de citire AI')
  })

  it('„AI necesar”: bannerul spune ce pagini sunt nesigure și că AI-ul ia tot buletinul; după citire, comparația cu citirea locală', async () => {
    const e = await monteaza({ tronsoane: [T1], tabele: t => ({ ...TABELE_T1(t), sud_buletine: [CIORNA_IMPORT(1, 2)] }),
      edge: () => ({ data: { ok: true, salvata: true, citire_id: 9, citire: { antet: { numar: '503', data: '2025-10-12' },
        randuri: [20, 21, 22].map(n => ({ cod_raw: `GAZPET TR1 S${n}`, rezultat: n === 22 ? 'respins' : 'acceptat', data_inspectie: '2025-10-10' })), incerte: [] } }, error: null }) })
    await e.click(e.randBuletin('503'))
    expect(e.text()).toContain('citirea ia tot buletinul (2 pagini), deși nesigure sunt doar paginile 2 din PDF')
    await e.click(e.buton('Citește cu AI'))
    expect(st.edgeApeluri).toHaveLength(1)
    expect(e.text()).toContain('Față de citirea locală: 2 rânduri identice, 1 diferite')
  })

  it('excepție la înregistrare după urcare: necunoscut → recitire după amprentă; reîncercarea refolosește fișierul urcat (r1 P2)', async () => {
    let prima = true
    const e = await monteaza({ tronsoane: [T1], tabele: TABELE_T1, rpc: { fn_sud_buletin_incarca: args => {
      if (prima) { prima = false; throw new TypeError('Failed to fetch') }
      st.tabele.sud_buletine.push(BUL(700 + st.tabele.sud_buletine.length, { metoda: args.p_metoda, numar: args.p_numar, data_buletin: args.p_data, fisier_sha256: args.p_sha256, fisier_path: args.p_fisier_path }))
      return { data: 700 + st.tabele.sud_buletine.length - 1, error: null }
    } } })
    await e.click(e.buton('Import în masă din dosar'))
    await alegeFisiereImport(e, 'JSON import', [new File([JSON_IMPORT], 'ndt_import_T1.json', { type: 'application/json' })])
    await alegeFisiereImport(e, 'PDF-uri import', [pdfImport(BUL_IMPORT[0].pdf.nume)])
    await e.click(e.buton('Încarcă 1 ciorne'))
    for (let i = 0; i < 10; i++) await e.asteapta()
    expect(e.text()).toContain('Buletinul nu apare în bază: poți reîncerca')
    expect(st.urcari).toHaveLength(1)
    await e.click(e.buton('Încarcă 1 ciorne'))
    for (let i = 0; i < 10; i++) await e.asteapta()
    const inc = st.rpc.filter(r => r[0] === 'fn_sud_buletin_incarca')
    expect(inc).toHaveLength(2)
    expect(st.urcari).toHaveLength(1)
    expect(inc[1][1].p_fisier_path).toBe(st.urcari[0][0])
    expect(e.text()).toContain('Deschide pentru confirmare')
  })

  it('fără drept de scriere: importul nu apare', async () => {
    const e = await monteaza({ scriere: false, tronsoane: [T1], tabele: TABELE_T1 })
    expect(e.buton('Import în masă din dosar')).toBeUndefined()
  })
})

// ── 02.12.2026: PDF cu mai multe buletine (împărțit de edge, modul „imparte”) + garda „metodă ↔ număr” ─────────────
// Edge-ul fals întoarce propunerile pentru PDF-ul urcat (sursa = calea primită); părțile au căi proprii în același tronson.
const PARTE = n => `1/50/aaaaaaaa-bbbb-8ccc-9ddd-${String(n).padStart(12, '0')}.pdf`
const PROPUNERE = (o = {}) => ({ sha256: 'c'.repeat(64), intreg: false, metoda_citita: 'PA-UT', metoda_document: 'PAUT', numar_citit: '331', data_citita: '2026-11-12', incredere: 'text', motive: [], ...o })
const EDGE_IMP = (propuneri, o = {}) => body => (body.mod !== 'imparte' ? { data: null, error: { name: 'FunctionsHttpError', context: { status: 404 } } } : {
  data: { success: true, idempotent: false, sursa: { fisier_path: body.fisier_path, sha256: body.sha256, pagini: o.pagini ?? 4 }, citire: o.citire ?? 'text', cost_usd: 0, cost_cunoscut: true,
    propuneri: (typeof propuneri === 'function' ? propuneri(body) : propuneri).map(p => (p.intreg ? { ...p, fisier_path: body.fisier_path, sha256: body.sha256 } : p)), avertismente: [] },
  error: null,
})
const EDGE_IMP_ERR = (status, eroare, mesaj = 'mesajul serverului', extra = {}) => () => ({ data: null, error: { name: 'FunctionsHttpError', message: 'x', context: { status, clone: () => ({ json: () => Promise.resolve({ success: false, eroare, mesaj, ...extra }) }), json: () => Promise.resolve({}) } } })
// rezultatul plătit nesalvat (503): datele reluării pe cheia trimisă (body.cerere)
const PAGINI_SALVATE = [{ pagina: 1, tip: 'raport', metoda: 'PA-UT', metoda_document: 'PAUT', numar: '331', data: '2026-11-12', anexa_pagina: null, anexa_din: null, sursa: 'ai', motiv: null }]
const EDGE_NESALVAT = body => EDGE_IMP_ERR(503, 'rezultat_nesalvat', 'Antetele au fost citite, dar rezultatul nu s-a putut salva.', {
  reluare: { p_cheie: body.cerere, p_rezultat: { versiune: 1, pagini: PAGINI_SALVATE }, p_cost_usd: 0.0014, p_cost_cunoscut: true, p_eroare: null } })()
const DOUA = [PROPUNERE({ fisier_path: PARTE(1), pagini: [1, 2] }), PROPUNERE({ fisier_path: PARTE(2), pagini: [3, 4], sha256: 'd'.repeat(64), metoda_citita: 'PM', metoda_document: 'MT', numar_citit: '332' })]
const INTREG = (o = {}) => [PROPUNERE({ intreg: true, pagini: [1, 2, 3, 4], ...o })]
const INC_OK = { fn_sud_buletin_incarca: () => ({ data: 90, error: null }) }

dom(numeDom('IzoBuletineNdt — PDF cu mai multe buletine și garda metodă ↔ număr (02.12.2026)'), () => {
  async function formular(e, metoda, numar, data = '12.11.2026') {
    await e.scrie(e.d.querySelectorAll('select')[3], metoda)
    const campuri = [...e.d.querySelectorAll('input:not([type])')]
    await e.scrie(campuri[0], numar)
    await e.scrie(campuri[1], data)
  }
  const incarca = e => e.click([...e.d.querySelectorAll('button')].find(b => b.textContent === 'Încarcă'))
  const inc = () => st.rpc.filter(r => r[0] === 'fn_sud_buletin_incarca')

  it('cazul Lot 2: în antet e PM 331, omul a ales PA-UT 331 → blocaj cu explicație; responsabilul CTC NU poate debloca', async () => {
    const e = await monteaza({ scriere: false, buletine: true, edge: EDGE_IMP(INTREG({ metoda_citita: 'PM', metoda_document: 'MT' })), rpc: INC_OK })
    await e.click(e.buton('Încarcă buletin'))
    await e.alegeFisier()
    await formular(e, 'PA-UT', '331')
    await incarca(e)
    expect(e.text()).toContain('În antet e PM 331, ai scris PA-UT 331.')
    expect(e.text()).toContain('doar managerul de proiect sau owner-ul pot încărca oricum')
    expect(e.text()).not.toContain('Încarc oricum (managerul de proiect / owner)')
    expect(inc()).toHaveLength(0)
    // corectat pe PM: trece, cu urma gărzii în p_citiri, pe fișierul urcat (o singură urcare, o singură citire a antetului)
    await e.scrie(e.d.querySelectorAll('select')[3], 'PM')
    await incarca(e)
    expect(inc()).toHaveLength(1)
    expect(st.urcari).toHaveLength(1)
    expect(st.edgeApeluri).toHaveLength(1)
    expect(inc()[0][1]).toMatchObject({ p_metoda: 'PM', p_numar: '331', p_fisier_path: st.urcari[0][0], p_citiri: { format: 'gazpet-ndt-garda-antet', garda: { nivel: 'ok', deblocata: false }, antet_citit: { metoda: 'PM', numar: '331' } } })
    expect(st.edgeApeluri[0][1]).toMatchObject({ mod: 'imparte', fisier_path: st.urcari[0][0], ai: true })
    expect(st.edgeApeluri[0][1].sha256).toBe(inc()[0][1].p_sha256)
  })

  it('MP / owner: deblocare explicită cu motiv obligatoriu; motivul ajunge în p_citiri', async () => {
    const e = await monteaza({ edge: EDGE_IMP(INTREG({ metoda_citita: 'PM' })), rpc: INC_OK })
    await e.click(e.buton('Încarcă buletin'))
    await e.alegeFisier()
    await formular(e, 'PA-UT', '331')
    await incarca(e)
    expect(e.text()).toContain('În antet e PM 331, ai scris PA-UT 331.')
    const bifa = [...e.d.querySelectorAll('label')].find(l => l.textContent.includes('Încarc oricum (managerul de proiect / owner)')).querySelector('input')
    await e.click(bifa)
    await incarca(e)
    expect(e.text()).toContain('Motivul deblocării e obligatoriu')
    expect(inc()).toHaveLength(0)
    await e.scrie(e.d.querySelector('[aria-label="Motivul deblocării"]'), 'laboratorul a tipărit greșit metoda')
    await incarca(e)
    expect(inc()).toHaveLength(1)
    expect(inc()[0][1].p_citiri.garda).toMatchObject({ nivel: 'blocaj', deblocata: true, motiv_deblocare: 'laboratorul a tipărit greșit metoda' })
    expect(inc()[0][1].p_forteaza_motiv).toBeNull()      // deblocarea gărzii NU e forțarea dublurii (alt sens în BD)
  })

  it('„Citește antetul” precompletează formularul; numărul schimbat apoi = blocaj', async () => {
    const e = await monteaza({ edge: EDGE_IMP(INTREG()), rpc: INC_OK })
    await e.click(e.buton('Încarcă buletin'))
    await e.alegeFisier()
    await e.click(e.buton('Citește antetul'))
    expect(e.d.querySelectorAll('select')[3].value).toBe('PA-UT')
    const campuri = [...e.d.querySelectorAll('input:not([type])')]
    expect([campuri[0].value, campuri[1].value]).toEqual(['331', '12.11.2026'])
    expect(e.text()).toContain('Antet: PA-UT 331 din 12.11.2026 (din textul PDF-ului)')
    await e.scrie(campuri[0], '332')
    expect(e.text()).toContain('În antet e PA-UT 331, ai scris PA-UT 332.')
    await incarca(e)
    expect(inc()).toHaveLength(0)
    await e.scrie(campuri[0], '0331')
    await incarca(e)
    expect(inc()).toHaveLength(1)
  })

  it('antetul necitit (plafon atins) = avertisment, nu blocaj: se încarcă după bifa „am verificat pe PDF”', async () => {
    const e = await monteaza({ scriere: false, buletine: true, edge: EDGE_IMP_ERR(429, 'plafon_depasit', 'Plafonul AI lunar e atins.'), rpc: INC_OK })
    await e.click(e.buton('Încarcă buletin'))
    await e.alegeFisier()
    await formular(e, 'PM', '331')
    await incarca(e)
    expect(e.text()).toContain('Antetul nu s-a putut citi: Plafonul AI lunar e atins.')
    expect(e.text()).toContain('Bifează „am verificat pe PDF”')
    expect(inc()).toHaveLength(0)
    await e.click([...e.d.querySelectorAll('label')].find(l => l.textContent.includes('Am verificat singur pe PDF')).querySelector('input'))
    await incarca(e)
    expect(inc()).toHaveLength(1)
    expect(inc()[0][1].p_citiri).toMatchObject({ antet_citit: null, garda: { nivel: 'avertisment', verificat_pe_pdf: true } })
  })

  it('funcția edge nepublicată (404): încărcarea de până acum, fără gardă (p_citiri null), fără bifă', async () => {
    const e = await monteaza({ rpc: INC_OK })
    await e.click(e.buton('Încarcă buletin'))
    await e.alegeFisier()
    await formular(e, 'PA-UT', '331')
    await incarca(e)
    expect(inc()).toHaveLength(1)
    expect(inc()[0][1].p_citiri).toBeNull()
  })

  it('L05: răspuns necunoscut (rețea) → „Citește din nou” trimite ACEEAȘI cheie; arhiva picată DUPĂ o posibilă plată NU schimbă cheia (r1 P1)', async () => {
    let n = 0
    const e = await monteaza({ edge: body => (++n === 1 ? { data: null, error: { name: 'FunctionsFetchError', message: 'Failed to fetch' } }
      : n === 2 ? EDGE_IMP_ERR(503, 'stocare_indisponibila')() : EDGE_IMP(INTREG())(body)), rpc: INC_OK })
    await e.click(e.buton('Încarcă buletin'))
    await e.alegeFisier()
    await e.click(e.buton('Citește antetul'))
    expect(e.text()).toContain('nu a răspuns')
    await e.click(e.buton('Citește din nou antetul'))
    await e.click(e.buton('Citește din nou antetul'))
    const chei = st.edgeApeluri.map(a => a[1].cerere)
    expect(chei.every(c => UUID.test(c))).toBe(true)
    // cheia a putut fi plătită la primul apel (răspuns pierdut): nici „arhiva nu a răspuns” de la reluare nu o mai schimbă
    expect(chei[1]).toBe(chei[0])
    expect(chei[2]).toBe(chei[1])
    expect(st.urcari).toHaveLength(1)
  })

  it('r1 P1 (reprodus): succes plătit → arhiva picată la reluare → ACEEAȘI cheie (nu „cheie nouă”), deci reluarea nu plătește din nou', async () => {
    let n = 0
    const e = await monteaza({ edge: body => (++n === 2 ? EDGE_IMP_ERR(503, 'stocare_indisponibila')() : EDGE_IMP(INTREG(), { citire: 'ai' })(body)), rpc: INC_OK })
    await e.click(e.buton('Încarcă buletin'))
    await e.alegeFisier()
    await e.click(e.buton('Citește antetul'))
    expect(e.text()).toContain('Antet: PA-UT 331')
    await e.click(e.buton('Citește din nou antetul'))
    expect(e.text()).toContain('Antetul nu s-a putut citi: mesajul serverului')
    await e.click(e.buton('Citește din nou antetul'))
    const chei = st.edgeApeluri.map(a => a[1].cerere)
    expect(chei).toHaveLength(3)
    expect(new Set(chei).size).toBe(1)
  })

  it('cheie proaspătă + refuz cert înaintea cererii (arhiva picată) sau plafon = cheie nouă la apăsarea următoare', async () => {
    let n = 0
    const e = await monteaza({ edge: body => (++n === 1 ? EDGE_IMP_ERR(503, 'stocare_indisponibila')() : n === 2 ? EDGE_IMP_ERR(429, 'plafon_depasit')()
      : EDGE_IMP(INTREG())(body)), rpc: INC_OK })
    await e.click(e.buton('Încarcă buletin'))
    await e.alegeFisier()
    await e.click(e.buton('Citește antetul'))
    await e.click(e.buton('Citește din nou antetul'))
    await e.click(e.buton('Citește din nou antetul'))
    const chei = st.edgeApeluri.map(a => a[1].cerere)
    expect(chei).toHaveLength(3)
    expect(new Set(chei).size).toBe(3)
  })

  it('r1 P1: rezultatul plătit NESALVAT → avertisment „Rezultat nesalvat” + «Reia salvarea»: RPC-ul cu datele primite pe ACEEAȘI cheie, apoi cererea cu aceeași cheie', async () => {
    let n = 0
    const salv = []
    const e = await monteaza({ edge: body => (++n === 1 ? EDGE_NESALVAT(body) : EDGE_IMP(INTREG(), { citire: 'ai' })(body)),
      rpc: { ...INC_OK, fn_sud_impartire_salveaza: a => { salv.push(a); return salv.length === 1 ? { data: null, error: { code: '', message: 'Failed to fetch' } } : { data: 12, error: null } } } })
    await e.click(e.buton('Încarcă buletin'))
    await e.alegeFisier()
    await e.click(e.buton('Citește antetul'))
    expect(e.text()).toContain('⚠ Rezultat nesalvat')
    expect(e.text()).not.toContain('Antet: PA-UT 331')
    const cheie = st.edgeApeluri[0][1].cerere
    // „Încarcă” nu pleacă fără rezultatul salvat
    await formular(e, 'PA-UT', '331')
    await incarca(e)
    expect(e.text()).toContain('apasă întâi „Reia salvarea”')
    expect(inc()).toHaveLength(0)
    // prima reluare: rețea → mesaj, cheia și butonul rămân, nicio cerere nouă la edge
    await e.click(e.buton('Reia salvarea'))
    expect(e.text()).toContain('Reia salvarea din nou: nu se plătește')
    expect(st.edgeApeluri).toHaveLength(1)
    // a doua: salvată → cererea cu ACEEAȘI cheie → propunerea
    await e.click(e.buton('Reia salvarea'))
    expect(salv).toEqual([
      { p_cheie: cheie, p_rezultat: { versiune: 1, pagini: PAGINI_SALVATE }, p_cost_usd: 0.0014, p_cost_cunoscut: true, p_eroare: null },
      { p_cheie: cheie, p_rezultat: { versiune: 1, pagini: PAGINI_SALVATE }, p_cost_usd: 0.0014, p_cost_cunoscut: true, p_eroare: null },
    ])
    expect(st.edgeApeluri).toHaveLength(2)
    expect(st.edgeApeluri[1][1].cerere).toBe(cheie)
    expect(e.text()).not.toContain('⚠ Rezultat nesalvat')
    expect(e.text()).toContain('Antet: PA-UT 331')
  })

  it('reluarea salvării refuzată (55000) = mesaj; „în curs” → «Pornește o împărțire nouă» = cheie NOUĂ doar la cererea omului și doar după ce serverul arată cererea veche încheiată (r6)', async () => {
    let n = 0
    const e = await monteaza({ edge: body => (++n === 1 ? EDGE_NESALVAT(body) : n === 2 ? EDGE_IMP_ERR(409, 'impartire_in_curs')() : EDGE_IMP(INTREG())(body)),
      rpc: { ...INC_OK, fn_sud_impartire_salveaza: () => ({ data: null, error: { code: '55000', message: 'deja incheiata' } }) }, tabele: t => ({ ...t, sud_impartiri: [] }) })
    await e.click(e.buton('Încarcă buletin'))
    await e.alegeFisier()
    await e.click(e.buton('Citește antetul'))
    await e.click(e.buton('Reia salvarea'))
    expect(e.text()).toContain('Rezultatul nu mai poate fi salvat')
    expect(st.edgeApeluri).toHaveLength(1)
    await e.click(e.buton('Citește din nou antetul'))
    expect(st.edgeApeluri[1][1].cerere).toBe(st.edgeApeluri[0][1].cerere)
    expect(e.text()).toContain('se plătește din nou citirea antetelor')
    const nou = () => e.click([...e.d.querySelectorAll('a')].find(a => a.textContent === 'Pornește o împărțire nouă'))
    // rândul cheii vechi nu apare încă pe server, iar ultima ei trimitere e de acum: poate încă rezerva → nimic nou
    await nou()
    expect(st.edgeApeluri).toHaveLength(2)
    expect(e.text()).toContain('Împărțirea anterioară e încă în lucru')
    // serverul o arată încheiată (eșuată) → abia acum cheie NOUĂ
    st.tabele.sud_impartiri.push({ id: 1, cheie_idempotenta: st.edgeApeluri[0][1].cerere, proiect_id: 1, tronson_id: 50, fisier_path: st.edgeApeluri[0][1].fisier_path,
      fisier_sha256: st.edgeApeluri[0][1].sha256, stare: 'esuat', eroare_cod: 'salvare_esuata', cost_cunoscut: true, creat_la: '2026-12-02T10:00:00Z', incheiat_la: '2026-12-02T10:01:00Z' })
    await nou()
    expect(st.edgeApeluri).toHaveLength(3)
    expect(st.edgeApeluri[2][1].cerere).not.toBe(st.edgeApeluri[1][1].cerere)
  })

  // Review r2 P1: edge-ul fals urmează serverul — cererea pe cheia rezervată și nesalvată = „în curs”, după salvare = rezultatul (gata)
  const SERVER_IMP = () => {
    const s = { salvat: false, salvari: [] }
    s.edge = body => (st.edgeApeluri.length === 1 ? EDGE_NESALVAT(body) : s.salvat ? EDGE_IMP(INTREG(), { citire: 'ai' })(body) : EDGE_IMP_ERR(409, 'impartire_in_curs')())
    s.salveaza = (raspunsuri = []) => a => {
      s.salvari.push(a)
      const r = raspunsuri[s.salvari.length - 1]
      if (r) return r
      s.salvat = true
      return { data: 12, error: null }
    }
    return s
  }
  const restante = e => Object.keys(e.j.window.localStorage).filter(k => k.startsWith('izoNdtImpartire:'))
  const trimise = e => Object.keys(e.j.window.localStorage).filter(k => k.startsWith('izoNdtImpCerere:'))

  it('r2 P1 (succesiunea din review): 503 rezultat_nesalvat → recitire → (în curs) → «Reia salvarea» rămâne disponibilă și salvează pe ACEEAȘI cheie', async () => {
    const srv = SERVER_IMP()
    const e = await monteaza({ edge: srv.edge, rpc: { ...INC_OK, fn_sud_impartire_salveaza: srv.salveaza() } })
    await e.click(e.buton('Încarcă buletin'))
    await e.alegeFisier()
    await e.click(e.buton('Citește antetul'))
    const cheie = st.edgeApeluri[0][1].cerere
    expect(e.text()).toContain('⚠ Rezultat nesalvat')
    // datele reluării sunt și în browser, pe cheia cererii
    expect(restante(e)).toEqual([`izoNdtImpartire:${cheie}`])
    expect(JSON.parse(e.j.window.localStorage.getItem(`izoNdtImpartire:${cheie}`))).toMatchObject({ cheie, sha: st.edgeApeluri[0][1].sha256, path: st.urcari[0][0],
      reluare: { p_cheie: cheie, p_rezultat: { versiune: 1, pagini: PAGINI_SALVATE }, p_cost_usd: 0.0014, p_cost_cunoscut: true, p_eroare: null } })
    // recitirea: butonul e dezactivat; apăsată oricum (handler-ul React chemat direct — React ignoră click-ul pe un buton disabled),
    // cererea NU pleacă: garda e în cod, nu doar în buton
    const recitire = e.buton('Citește din nou antetul')
    expect(recitire.disabled).toBe(true)
    const props = recitire[Object.keys(recitire).find(k => k.startsWith('__reactProps'))]
    await e.act(async () => { props.onClick() })
    await e.asteapta()
    expect(e.text()).toContain('apasă întâi „Reia salvarea”')
    // „Încarcă” cu formularul completat: nici el nu pornește o cerere
    await formular(e, 'PA-UT', '331')
    await incarca(e)
    expect(st.edgeApeluri).toHaveLength(1)
    expect(inc()).toHaveLength(0)
    // «Reia salvarea» e tot acolo și funcționează: salvarea cu datele primite, apoi cererea cu aceeași cheie → antetul
    expect(e.buton('Reia salvarea')?.disabled).toBe(false)
    await e.click(e.buton('Reia salvarea'))
    expect(srv.salvari).toEqual([{ p_cheie: cheie, p_rezultat: { versiune: 1, pagini: PAGINI_SALVATE }, p_cost_usd: 0.0014, p_cost_cunoscut: true, p_eroare: null }])
    expect(st.edgeApeluri.map(a => a[1].cerere)).toEqual([cheie, cheie])
    expect(e.text()).toContain('Antet: PA-UT 331')
    expect(e.text()).not.toContain('⚠ Rezultat nesalvat')
    expect(restante(e)).toEqual([])
    expect(e.buton('Citește din nou antetul').disabled).toBe(false)
    expect(st.urcari).toHaveLength(1)
  })

  it('r2 P1: panoul închis după „rezultat nesalvat” → redeschis, același PDF → «Reia salvarea» revine din browser (aceeași cheie, același fișier urcat); 42501 o păstrează', async () => {
    const srv = SERVER_IMP()
    const e = await monteaza({ edge: srv.edge, rpc: { ...INC_OK, fn_sud_impartire_salveaza: srv.salveaza([{ data: null, error: { code: '42501', message: 'x' } }]) } })
    await e.click(e.buton('Încarcă buletin'))
    await e.alegeFisier()
    await e.click(e.buton('Citește antetul'))
    const cheie = st.edgeApeluri[0][1].cerere, cale = st.urcari[0][0]
    await e.click(e.buton('Închide'))
    expect(e.text()).not.toContain('Rezultat nesalvat')
    await e.click(e.buton('Încarcă buletin'))
    await e.alegeFisier()
    expect(e.text()).toContain('⚠ Rezultat nesalvat')
    expect(e.text()).toContain('păstrate în acest browser')
    expect(e.buton('Citește din nou antetul').disabled).toBe(true)
    // „Încarcă” fără antet citit ar porni o citire nouă: garda o oprește
    await formular(e, 'PA-UT', '331')
    await incarca(e)
    expect(e.text()).toContain('apasă întâi „Reia salvarea”')
    expect(st.edgeApeluri).toHaveLength(1)
    // 42501 nu dovedește nimic: salvarea restantă rămâne (și în browser)
    await e.click(e.buton('Reia salvarea'))
    expect(e.text()).toContain('reia salvarea după ce te reconectezi')
    expect(restante(e)).toEqual([`izoNdtImpartire:${cheie}`])
    expect(st.edgeApeluri).toHaveLength(1)
    await e.click(e.buton('Reia salvarea'))
    expect(srv.salvari.map(a => a.p_cheie)).toEqual([cheie, cheie])
    expect(st.edgeApeluri.map(a => [a[1].cerere, a[1].fisier_path])).toEqual([[cheie, cale], [cheie, cale]])
    expect(st.urcari).toHaveLength(1)                                   // același fișier urcat, nicio urcare nouă
    expect(e.text()).toContain('Antet: PA-UT 331')
    expect(restante(e)).toEqual([])
  })

  it('r2 P1: browserul nu poate păstra rezultatul nesalvat → avertisment; închiderea și alt fișier întreabă; «Renunță la el» = alegerea omului', async () => {
    const srv = SERVER_IMP()
    const e = await monteaza({ edge: srv.edge, rpc: { ...INC_OK, fn_sud_impartire_salveaza: srv.salveaza() }, stocareRupta: true })
    await e.click(e.buton('Încarcă buletin'))
    await e.alegeFisier()
    await e.click(e.buton('Citește antetul'))
    expect(e.text()).toContain('browserul nu le-a putut păstra')
    // r6 P1-1: browserul nu putea păstra nici cheia → trimiterea a cerut întâi „știu că pot plăti din nou”
    expect(e.j.window.confirm).toHaveBeenCalledTimes(1)
    e.j.window.confirm.mockReturnValue(false)
    await e.click(e.buton('Închide'))
    expect(e.text()).toContain('⚠ Rezultat nesalvat')                 // panoul a rămas deschis
    expect(e.j.window.confirm).toHaveBeenCalledTimes(2)
    const renunta = () => e.click([...e.d.querySelectorAll('a')].find(a => a.textContent === 'Renunță la el'))
    await renunta()                                                     // omul răspunde „nu” → rămâne
    expect(e.text()).toContain('⚠ Rezultat nesalvat')
    expect(e.j.window.confirm).toHaveBeenCalledTimes(3)
    e.j.window.confirm.mockReturnValue(true)
    await renunta()
    expect(e.text()).not.toContain('⚠ Rezultat nesalvat')
    expect(e.text()).toContain('Pornește o împărțire nouă')
    expect(srv.salvari).toHaveLength(0)
  })

  // ── Review r3 (P1 ecran): registrul din browser recitit înaintea fiecărei cereri, eroarea lui blochează, garda părintelui ──────────────
  const SHA_TEST = createHash('sha256').update('%PDF-1.7 test').digest('hex')
  const CHEIE_ALTA = '7c9e6679-7425-40de-944b-e07fc1f90ae7'
  const CALE_ALTA = '1/50/9b2d3c4e-5f60-4718-8a9b-0c1d2e3f4a5b.pdf'
  // intrarea scrisă de „alt panou / alt tab” (aceeași formă ca a ecranului: izoNdtImparteLogica.restantaImpartire)
  const INTRARE_ALTA = () => ({ v: 1, cheie: CHEIE_ALTA, proiect_id: 1, tronson_id: 50, sha: SHA_TEST, path: CALE_ALTA, creat_la: '2026-12-02T18:00:00.000Z',
    reluare: { p_cheie: CHEIE_ALTA, p_rezultat: { versiune: 1, pagini: PAGINI_SALVATE }, p_cost_usd: 0.0014, p_cost_cunoscut: true, p_eroare: null } })
  const apasaOricum = async (e, el) => { const props = el[Object.keys(el).find(k => k.startsWith('__reactProps'))]; await e.act(async () => { props.onClick() }); await e.asteapta() }
  const T13 = { id: 51, proiect_id: 1, cod: 'T13' }

  it('r3 P1 (succesiunea din review): răspunsul 503 întârziat ajunge DUPĂ redeschiderea panoului → preluat imediat; nicio cheie nouă, «Reia salvarea» pe cheia lui', async () => {
    const srv = SERVER_IMP()
    const intarziat = amanat()
    const e = await monteaza({ edge: body => (st.edgeApeluri.length === 1 ? intarziat.p.then(() => EDGE_NESALVAT(body)) : srv.edge(body)),
      rpc: { ...INC_OK, fn_sud_impartire_salveaza: srv.salveaza() } })
    await e.click(e.buton('Încarcă buletin'))
    await e.alegeFisier()
    await e.click(e.buton('Citește antetul'))               // cererea plătită pleacă; răspunsul întârzie
    const cheie = st.edgeApeluri[0][1].cerere, cale = st.urcari[0][0]
    await e.click(e.buton('Închide'))                       // stocarea merge: răspunsul va ajunge în browser → închiderea nu întreabă
    expect(e.j.window.confirm).not.toHaveBeenCalled()
    await e.click(e.buton('Încarcă buletin'))
    await e.alegeFisier()
    expect(e.text()).not.toContain('Rezultat nesalvat')     // încă nimic în browser
    // r4 P1: cheia a fost scrisă în browser ÎNAINTEA trimiterii → panoul nou o preia; r6: starea ei se citește gratuit (rândul nu apare încă),
    // cererea NU se repetă singură
    expect(st.edgeApeluri.map(a => [a[1].cerere, a[1].fisier_path])).toEqual([[cheie, cale]])
    expect(e.text()).toContain('nu apare pe server')
    expect(e.buton('Citește antetul').disabled).toBe(false)
    // răspunsul întârziat ajunge acum (panoul vechi e demontat): scrie în browser și anunță → panoul nou îl preia fără nicio acțiune
    await e.act(async () => { intarziat.rezolva() })
    for (let i = 0; i < 3; i++) await e.asteapta()
    expect(restante(e)).toEqual([`izoNdtImpartire:${cheie}`])
    expect(e.text()).toContain('⚠ Rezultat nesalvat')
    expect(e.text()).toContain('păstrate în acest browser')
    const recitire = e.buton('Citește din nou antetul')
    expect(recitire.disabled).toBe(true)
    await apasaOricum(e, recitire)                          // garda e în cod, nu doar în buton
    expect(e.text()).toContain('apasă întâi „Reia salvarea”')
    await formular(e, 'PA-UT', '331')
    await incarca(e)
    expect(st.edgeApeluri).toHaveLength(1)                  // NICIO cerere în plus, nicio cheie nouă
    expect(inc()).toHaveLength(0)
    await e.click(e.buton('Reia salvarea'))
    expect(srv.salvari.map(a => a.p_cheie)).toEqual([cheie])
    expect(st.edgeApeluri.map(a => [a[1].cerere, a[1].fisier_path])).toEqual([[cheie, cale], [cheie, cale]])
    expect(st.urcari).toHaveLength(1)
    expect(e.text()).toContain('Antet: PA-UT 331')
    expect(restante(e)).toEqual([])
    expect(trimise(e)).toEqual([`izoNdtImpCerere:${cheie}`])   // r6: iese abia la înregistrare
  })

  it('r3 P1: restanța scrisă în browser DUPĂ alegerea fișierului (fără niciun eveniment) e găsită de recitirea dinaintea cererii: nimic urcat, nicio cheie nouă', async () => {
    const srv = SERVER_IMP()
    const e = await monteaza({ edge: srv.edge, rpc: { ...INC_OK, fn_sud_impartire_salveaza: srv.salveaza() } })
    await e.click(e.buton('Încarcă buletin'))
    await e.alegeFisier()
    expect(e.text()).not.toContain('Rezultat nesalvat')
    e.j.window.localStorage.setItem(`izoNdtImpartire:${CHEIE_ALTA}`, JSON.stringify(INTRARE_ALTA()))
    await e.click(e.buton('Citește antetul'))
    expect(st.edgeApeluri).toHaveLength(0)
    expect(st.urcari).toHaveLength(0)
    expect(e.text()).toContain('⚠ Rezultat nesalvat')
    expect(e.text()).toContain('apasă întâi „Reia salvarea”')
    // „Încarcă” cu formularul completat trece prin aceeași garda
    await formular(e, 'PA-UT', '331')
    await incarca(e)
    expect(st.edgeApeluri).toHaveLength(0)
    await e.click(e.buton('Reia salvarea'))
    expect(srv.salvari.map(a => a.p_cheie)).toEqual([CHEIE_ALTA])
    // SERVER_IMP: primul apel la edge = 503; aici reluarea e primul apel → răspunde „nesalvat” din nou pe ACEEAȘI cheie (nicio cheie nouă)
    expect(st.edgeApeluri.map(a => [a[1].cerere, a[1].fisier_path])).toEqual([[CHEIE_ALTA, CALE_ALTA]])
    expect(st.urcari).toHaveLength(0)
  })

  it('r3 P1: scrierea din alt tab (evenimentul „storage”) e preluată imediat: butoanele de cerere se dezactivează fără click', async () => {
    const e = await monteaza({ edge: EDGE_IMP(INTREG()), rpc: INC_OK })
    await e.click(e.buton('Încarcă buletin'))
    await e.alegeFisier()
    expect(e.buton('Citește antetul').disabled).toBe(false)
    await e.act(async () => {
      e.j.window.localStorage.setItem(`izoNdtImpartire:${CHEIE_ALTA}`, JSON.stringify(INTRARE_ALTA()))
      e.j.window.dispatchEvent(new e.j.window.StorageEvent('storage', { key: `izoNdtImpartire:${CHEIE_ALTA}` }))
    })
    await e.asteapta()
    expect(e.text()).toContain('⚠ Rezultat nesalvat')
    expect(e.buton('Citește din nou antetul').disabled).toBe(true)
    expect(st.edgeApeluri).toHaveLength(0)
  })

  it('r3 P1 (L18): registrul din browser nu se poate citi → blocaj (nu doar avertisment) până la recitire reușită sau confirmarea explicită a omului', async () => {
    const e = await monteaza({ edge: EDGE_IMP(INTREG()), rpc: INC_OK, stocare: { altceva: 'x' } })
    const P = e.j.window.Storage.prototype, keyOrig = P.key
    P.key = function () { throw new e.j.window.DOMException('acces refuzat', 'SecurityError') }
    curata.push(() => { P.key = keyOrig })
    await e.click(e.buton('Încarcă buletin'))
    await e.alegeFisier()
    expect(e.text()).toContain('⛔ Salvările restante din acest browser nu s-au putut citi (acces refuzat)')
    const citeste = e.buton('Citește antetul')
    expect(citeste.disabled).toBe(true)
    await apasaOricum(e, citeste)
    expect(st.edgeApeluri).toHaveLength(0)
    expect(e.text()).toContain('o citire nouă a antetelor poate plăti din nou una deja făcută')
    await formular(e, 'PA-UT', '331')
    await incarca(e)
    expect(st.edgeApeluri).toHaveLength(0)
    expect(st.urcari).toHaveLength(0)
    expect(inc()).toHaveLength(0)
    // recitirea tot nereușită → tot blocat
    await e.click(e.buton('Reîncearcă citirea'))
    expect(e.buton('Citește antetul').disabled).toBe(true)
    // omul răspunde „nu” la confirmare → tot blocat
    e.j.window.confirm.mockReturnValue(false)
    await e.click([...e.d.querySelectorAll('a')].find(a => a.textContent === 'Știu că pot plăti din nou'))
    expect(e.j.window.confirm).toHaveBeenCalledTimes(1)
    await apasaOricum(e, e.buton('Citește antetul'))
    expect(st.edgeApeluri).toHaveLength(0)
    // registrul devine citibil și ARE o restanță pentru acest PDF: „Reîncearcă citirea” o preia (blocajul păzea o plată reală)
    P.key = keyOrig
    e.j.window.localStorage.setItem(`izoNdtImpartire:${CHEIE_ALTA}`, JSON.stringify(INTRARE_ALTA()))
    await e.click(e.buton('Reîncearcă citirea'))
    expect(e.text()).not.toContain('nu s-au putut citi')
    expect(e.text()).toContain('⚠ Rezultat nesalvat')
    expect(e.buton('Citește din nou antetul').disabled).toBe(true)
    expect(st.edgeApeluri).toHaveLength(0)
  })

  it('r3 P1 (L18): registrul necitibil + confirmarea explicită „știu că pot plăti din nou” → abia atunci pleacă o cheie nouă', async () => {
    const e = await monteaza({ edge: EDGE_IMP(INTREG()), rpc: INC_OK, stocare: { altceva: 'x' } })
    const P = e.j.window.Storage.prototype, keyOrig = P.key
    P.key = function () { throw new e.j.window.DOMException('acces refuzat', 'SecurityError') }
    curata.push(() => { P.key = keyOrig })
    await e.click(e.buton('Încarcă buletin'))
    await e.alegeFisier()
    await e.click([...e.d.querySelectorAll('a')].find(a => a.textContent === 'Știu că pot plăti din nou'))
    expect(e.j.window.confirm).toHaveBeenCalledTimes(1)
    expect(e.text()).toContain('ai ales să pornești totuși o citire nouă')
    await e.click(e.buton('Citește antetul'))
    expect(st.edgeApeluri).toHaveLength(1)
    expect(UUID.test(st.edgeApeluri[0][1].cerere)).toBe(true)
    expect(e.text()).toContain('Antet: PA-UT 331')
    // panoul redeschis (aceeași sursă): acceptarea nu se moștenește, omul confirmă din nou
    await e.click(e.buton('Închide'))
    await e.click(e.buton('Încarcă buletin'))
    await e.alegeFisier()
    expect(e.text()).toContain('⛔ Salvările restante din acest browser nu s-au putut citi')
    expect(e.buton('Citește antetul').disabled).toBe(true)
    expect(st.edgeApeluri).toHaveLength(1)
  })

  it('r3 P1 (succesiunea din review): fără stocare, schimbarea tronsonului / alt tab / închiderea paginii cer confirmare cât rezultatul nesalvat nu e păstrat', async () => {
    const srv = SERVER_IMP()
    let garda = null
    const e = await monteaza({ edge: srv.edge, rpc: { ...INC_OK, fn_sud_impartire_salveaza: srv.salveaza() }, stocareRupta: true, tronsoane: [TRONSON, T13],
      onGarda: f => { garda = f } })
    await e.click(e.buton('Încarcă buletin'))
    await e.alegeFisier()
    await e.click(e.buton('Citește antetul'))
    expect(e.text()).toContain('browserul nu le-a putut păstra')
    expect(restante(e)).toEqual([])
    expect(e.j.window.confirm).toHaveBeenCalledTimes(1)                // r6 P1-1: „știu că pot plăti din nou” înaintea trimiterii
    const selTronson = e.d.querySelector('[aria-label="Tronson"]')
    e.j.window.confirm.mockReturnValue(false)
    await e.scrie(selTronson, '51')
    expect(e.j.window.confirm).toHaveBeenCalledTimes(2)
    expect(e.j.window.confirm.mock.calls[1][0]).toContain('browserul nu l-a putut păstra')
    expect(selTronson.value).toBe('50')
    expect(e.text()).toContain('⚠ Rezultat nesalvat')
    expect(e.buton('Reia salvarea')).toBeDefined()
    // navigarea internă din Izometrie (garda dată părintelui) și închiderea paginii
    expect(garda()).toBe(false)
    expect(e.j.window.confirm).toHaveBeenCalledTimes(3)
    const ev = new e.j.window.Event('beforeunload', { cancelable: true })
    e.j.window.dispatchEvent(ev)
    expect(ev.defaultPrevented).toBe(true)
    // linkul „Deschide buletinul” al panoului (demontează panoul) trece și el prin gardă
    // omul confirmă → abia atunci se schimbă tronsonul
    e.j.window.confirm.mockReturnValue(true)
    await e.scrie(selTronson, '51')
    expect(e.j.window.confirm).toHaveBeenCalledTimes(4)
    expect(e.d.querySelector('[aria-label="Tronson"]').value).toBe('51')
    expect(e.text()).not.toContain('Rezultat nesalvat')
    // după demontare garda panoului nu mai cere nimic
    expect(garda()).toBe(true)
    expect(e.j.window.confirm).toHaveBeenCalledTimes(4)
  })

  it('r3 P1: cerere plătită în drum + browserul nu poate păstra răspunsul → schimbarea tronsonului cere confirmare; cu stocare, nu', async () => {
    const intarziat = amanat()
    const e = await monteaza({ edge: body => intarziat.p.then(() => EDGE_NESALVAT(body)), rpc: INC_OK, stocareRupta: true, tronsoane: [TRONSON, T13] })
    await e.click(e.buton('Încarcă buletin'))
    await e.alegeFisier()
    await e.click(e.buton('Citește antetul'))
    expect(st.edgeApeluri).toHaveLength(1)
    expect(e.j.window.confirm).toHaveBeenCalledTimes(1)                // r6 P1-1: confirmarea dinaintea trimiterii
    e.j.window.confirm.mockReturnValue(false)
    await e.scrie(e.d.querySelector('[aria-label="Tronson"]'), '51')
    expect(e.j.window.confirm).toHaveBeenCalledTimes(2)
    expect(e.j.window.confirm.mock.calls[1][0]).toContain('e în curs')
    expect(e.d.querySelector('[aria-label="Tronson"]').value).toBe('50')
    await e.act(async () => { intarziat.rezolva() })
    for (let i = 0; i < 3; i++) await e.asteapta()
    expect(e.text()).toContain('browserul nu le-a putut păstra')   // răspunsul a ajuns în panoul rămas deschis
    // cu stocarea funcțională: răspunsul ar ajunge în browser → schimbarea nu întreabă
    const amanat2 = amanat()
    const f = await monteaza({ edge: body => amanat2.p.then(() => EDGE_NESALVAT(body)), rpc: INC_OK, tronsoane: [TRONSON, T13] })
    await f.click(f.buton('Încarcă buletin'))
    await f.alegeFisier()
    await f.click(f.buton('Citește antetul'))
    await f.scrie(f.d.querySelector('[aria-label="Tronson"]'), '51')
    expect(f.j.window.confirm).not.toHaveBeenCalled()
    expect(f.d.querySelector('[aria-label="Tronson"]').value).toBe('51')
    await f.act(async () => { amanat2.rezolva() })
    for (let i = 0; i < 3; i++) await f.asteapta()
    expect(restante(f)).toHaveLength(1)                              // păstrat în browser: revine la alegerea aceluiași PDF pe T12
  })

  // ── Review r4 + r6 (P1 ecran): cheia scrisă în browser ÎNAINTEA trimiterii; reconcilierea GRATUITĂ din sud_impartiri, fără repetări singure ──
  // Serverul fals urmează 20270128a + funcția edge: rândul din sud_impartiri (st.tabele, citit de ecran prin from('sud_impartiri')) e adevărul;
  // o rezervare nouă pe cheie = o plată (s.plati); aceeași cheie `gata` = același rezultat fără plată; `rezervat` = în curs (după 5 minute
  // „necunoscută”); `esuat` = eșuată; o altă cerere proaspătă pe sursă = „alta în curs”. Fără AI = text, nimic rezervat.
  // mod(body, n, s) → 'normal' | 'pierdut' (serverul termină, răspunsul nu mai ajunge) | 'in_lucru' (rezervă, rămâne în lucru, fără răspuns)
  //   | 'in_lucru_retea' (rezervă, rămâne în lucru, ecranul primește eroare de rețea) | 'retea_dupa' (serverul termină, ecranul primește eroare
  //   de rețea) | 'neajuns' (rețea, nimic pe server) | 'neajuns_pierdut' (nimic pe server, niciun răspuns) | { dupa: Promise } | răspuns direct
  const inUrma = m => new Date(Date.now() - m * 60000).toISOString()
  const SERVER_BD = (mod = () => 'normal', { propuneri = INTREG() } = {}) => {
    const s = { plati: [], n: 0, citiriLaApel: [] }
    const randuri = () => (st.tabele.sud_impartiri ||= [])
    s.rand = (cheie, o = {}) => { randuri().push({ id: randuri().length + 1, cheie_idempotenta: cheie, proiect_id: 1, tronson_id: 50, fisier_path: CALE_ALTA,
      fisier_sha256: SHA_TEST, stare: 'gata', eroare_cod: null, cost_cunoscut: true, creat_la: inUrma(3), incheiat_la: inUrma(2), ...o }) }
    s.stare = cheie => randuri().find(r => r.cheie_idempotenta === cheie)?.stare ?? 'absent'
    const proceseaza = (body, ramane) => {
      if (!body.ai) return EDGE_IMP(propuneri, { citire: 'text' })(body)
      const x = randuri().find(r => r.cheie_idempotenta === body.cerere)
      if (x) {
        if (x.stare === 'gata') return EDGE_IMP(propuneri, { citire: 'ai' })(body)
        if (x.stare === 'rezervat') return EDGE_IMP_ERR(409, Date.now() - Date.parse(x.creat_la) > 5 * 60000 ? 'impartire_necunoscuta' : 'impartire_in_curs')()
        return EDGE_IMP_ERR(409, 'impartire_esuata', 'Împărțirea s-a încheiat cu eroare.', { nimic_consumat: false })()
      }
      if (randuri().some(r => r.fisier_sha256 === body.sha256 && r.stare === 'rezervat' && Date.now() - Date.parse(r.creat_la) < 5 * 60000)) return EDGE_IMP_ERR(409, 'alta_impartire_in_curs')()
      const rand = { id: randuri().length + 1, cheie_idempotenta: body.cerere, proiect_id: 1, tronson_id: 50, fisier_path: body.fisier_path, fisier_sha256: body.sha256,
        stare: 'rezervat', eroare_cod: null, cost_cunoscut: null, creat_la: new Date().toISOString(), incheiat_la: null }
      randuri().push(rand)
      s.plati.push(body.cerere)                       // rezervarea nouă = apelul AI plătit
      if (ramane) return null
      Object.assign(rand, { stare: 'gata', cost_cunoscut: true, incheiat_la: new Date().toISOString() })
      return EDGE_IMP(propuneri, { citire: 'ai' })(body)
    }
    s.edge = body => {
      s.n++
      s.citiriLaApel.push(st.cereri.filter(t => t === 'sud_impartiri').length)
      const m = mod(body, s.n, s)
      if (m && typeof m === 'object' && !m.dupa) return m
      if (m === 'neajuns') return { data: null, error: { name: 'FunctionsFetchError', message: 'Failed to fetch' } }
      if (m === 'neajuns_pierdut') return new Promise(() => {})
      const r = proceseaza(body, m === 'in_lucru' || m === 'in_lucru_retea')
      if (m === 'pierdut' || m === 'in_lucru') return new Promise(() => {})
      if (m === 'retea_dupa' || m === 'in_lucru_retea') return { data: null, error: { name: 'FunctionsFetchError', message: 'Failed to fetch' } }
      if (m?.dupa) return m.dupa.then(() => r)
      return r
    }
    return s
  }
  const intrareTrimisa = (e, k) => JSON.parse(e.j.window.localStorage.getItem(`izoNdtImpCerere:${k}`))
  // intrarea „trimisa” scrisă de alt panou / altă pagină (forma ecranului: izoNdtImparteLogica.cerereTrimisa, v2)
  const TRIMISA = (o = {}) => ({ v: 2, faza: 'trimisa', cheie: CHEIE_ALTA, proiect_id: 1, tronson_id: 50, sha: SHA_TEST, path: CALE_ALTA, ai: true, parti: null,
    creat_la: inUrma(1), trimis_la: inUrma(1), ...o })
  const citiriImp = () => st.cereri.filter(t => t === 'sud_impartiri').length
  const linkNou = e => [...e.d.querySelectorAll('a')].find(a => a.textContent === 'Pornește o împărțire nouă')
  const cheieRupta = e => {
    const P = e.j.window.Storage.prototype, setOrig = P.setItem
    P.setItem = function (k, v) { if (String(k).startsWith('izoNdtImpCerere:')) throw new e.j.window.DOMException('plin', 'QuotaExceededError'); return setOrig.call(this, k, v) }
    curata.push(() => { P.setItem = setOrig })
  }

  it('r4 P1: răspuns PIERDUT (serverul a terminat) + panou închis → redeschis: starea citită GRATUIT (gata) → rezultatul pe ACEEAȘI cheie, o singură plată', async () => {
    const srv = SERVER_BD((b, n) => (n === 1 ? 'pierdut' : 'normal'))
    const e = await monteaza({ edge: srv.edge, rpc: INC_OK })
    await e.click(e.buton('Încarcă buletin'))
    await e.alegeFisier()
    await e.click(e.buton('Citește antetul'))
    const cheie = st.edgeApeluri[0][1].cerere, cale = st.urcari[0][0]
    // cheia + sursa + momentul sunt în browser din momentul trimiterii (faza „trimisa”)
    expect(trimise(e)).toEqual([`izoNdtImpCerere:${cheie}`])
    expect(intrareTrimisa(e, cheie)).toMatchObject({ v: 2, faza: 'trimisa', cheie, proiect_id: 1, tronson_id: 50, sha: SHA_TEST, path: cale, ai: true, parti: null })
    expect(Date.parse(intrareTrimisa(e, cheie).trimis_la)).toBeGreaterThan(Date.now() - 60000)
    await e.click(e.buton('Închide'))                       // cheia e păstrată → închiderea nu întreabă
    expect(e.j.window.confirm).not.toHaveBeenCalled()
    await e.click(e.buton('Încarcă buletin'))
    await e.alegeFisier()
    // rândul s-a citit ÎNAINTEA apelului; apelul pleacă doar pentru că rândul e `gata` (fără plată), pe aceeași cheie și același fișier
    expect(srv.citiriLaApel[1]).toBeGreaterThanOrEqual(1)
    expect(st.edgeApeluri.map(a => [a[1].cerere, a[1].fisier_path, a[1].ai])).toEqual([[cheie, cale, true], [cheie, cale, true]])
    expect(st.urcari).toHaveLength(1)
    expect(e.text()).toContain('Antet: PA-UT 331')
    expect(srv.plati).toEqual([cheie])
    expect(trimise(e)).toEqual([`izoNdtImpCerere:${cheie}`])   // r6: succesul afișat NU scoate intrarea (abia înregistrarea)
    await e.click(e.buton('Citește din nou antetul'))
    expect(srv.plati).toEqual([cheie])
  })

  it('r6 P1-2 (succesiunea din review): succes afișat → închidere → același PDF → ACEEAȘI cheie (gata, fără plată); intrarea iese abia la înregistrarea buletinului', async () => {
    const srv = SERVER_BD()
    const e = await monteaza({ edge: srv.edge, rpc: INC_OK })
    await e.click(e.buton('Încarcă buletin'))
    await e.alegeFisier()
    await e.click(e.buton('Citește antetul'))
    expect(e.text()).toContain('Antet: PA-UT 331')
    const cheie = st.edgeApeluri[0][1].cerere, cale = st.urcari[0][0]
    expect(trimise(e)).toEqual([`izoNdtImpCerere:${cheie}`])   // pe fcd1bc0e intrarea ieșea aici (:291 / :518)
    await e.click(e.buton('Închide'))
    expect(e.j.window.confirm).not.toHaveBeenCalled()
    await e.click(e.buton('Încarcă buletin'))
    await e.alegeFisier()
    expect(st.edgeApeluri.map(a => [a[1].cerere, a[1].fisier_path])).toEqual([[cheie, cale], [cheie, cale]])
    expect(srv.plati).toEqual([cheie])
    expect(st.urcari).toHaveLength(1)
    expect(e.text()).toContain('Antet: PA-UT 331')
    expect(trimise(e)).toEqual([`izoNdtImpCerere:${cheie}`])
    // „Încarcă” (formularul precompletat din antet): înregistrarea pe fișierul cheii → abia acum intrarea iese
    await incarca(e)
    expect(inc().map(r => r[1].p_fisier_path)).toEqual([cale])
    expect(trimise(e)).toEqual([])
    expect(st.edgeApeluri).toHaveLength(2)
  })

  it('r6 P1-1 (succesiunea din review): cheia nu se poate scrie → cererea NU pleacă fără „știu că pot plăti din nou”; după rețea picată, închiderea întreabă', async () => {
    const srv = SERVER_BD((b, n) => (n === 1 ? 'retea_dupa' : 'normal'))
    const e = await monteaza({ edge: srv.edge, rpc: INC_OK })
    cheieRupta(e)
    await e.click(e.buton('Încarcă buletin'))
    await e.alegeFisier()
    e.j.window.confirm.mockReturnValue(false)
    await e.click(e.buton('Citește antetul'))
    expect(e.j.window.confirm).toHaveBeenCalledTimes(1)
    expect(e.j.window.confirm.mock.calls[0][0]).toContain('Știu că pot plăti din nou')
    expect(st.edgeApeluri).toHaveLength(0)                      // pe fcd1bc0e cererea pleca oricum (:501)
    expect(e.text()).toContain('Cererea nu a plecat')
    // omul confirmă explicit → pleacă; serverul plătește, răspunsul se pierde pe rețea
    e.j.window.confirm.mockReturnValue(true)
    await e.click(e.buton('Citește antetul'))
    expect(st.edgeApeluri).toHaveLength(1)
    expect(srv.plati).toHaveLength(1)
    expect(e.text()).toContain('nu a răspuns')
    expect(trimise(e)).toEqual([])
    // închiderea: cheia (poate plătită) e doar în memorie → întreabă; „nu” = panoul rămâne
    e.j.window.confirm.mockReturnValue(false)
    await e.click(e.buton('Închide'))
    expect(e.j.window.confirm).toHaveBeenCalledTimes(3)
    expect(e.j.window.confirm.mock.calls[2][0]).toContain('nu e păstrată în acest browser')
    expect(e.d.querySelector('input[type="file"]')).not.toBeNull()
    // reluarea pe ACEEAȘI cheie (cu confirmarea, browserul tot nu o poate scrie) → gata, fără a doua plată
    e.j.window.confirm.mockReturnValue(true)
    await e.click(e.buton('Citește din nou antetul'))
    expect(st.edgeApeluri.map(a => a[1].cerere)).toEqual([st.edgeApeluri[0][1].cerere, st.edgeApeluri[0][1].cerere])
    expect(srv.plati).toHaveLength(1)
    expect(e.text()).toContain('Antet: PA-UT 331')
  })

  it('r6 P1-4 (succesiunea din review): cererea n-a ajuns pe server + panou închis → redeschis: alegerea PDF-ului NU trimite nimic (pe fcd1bc0e: apel cu AI = plată)', async () => {
    const srv = SERVER_BD((b, n) => (n === 1 ? 'neajuns_pierdut' : 'normal'))
    const e = await monteaza({ edge: srv.edge, rpc: INC_OK })
    await e.click(e.buton('Încarcă buletin'))
    await e.alegeFisier()
    await e.click(e.buton('Citește antetul'))                  // cererea nu ajunge pe server, răspunsul nu vine
    const cheie = st.edgeApeluri[0][1].cerere, cale = st.urcari[0][0]
    await e.click(e.buton('Închide'))
    await e.click(e.buton('Încarcă buletin'))
    await e.alegeFisier()
    expect(st.edgeApeluri).toHaveLength(1)                     // nicio cerere singură la alegerea fișierului
    expect(srv.plati).toEqual([])
    expect(citiriImp()).toBeGreaterThanOrEqual(1)               // starea s-a aflat gratuit
    expect(e.text()).toContain('nu apare pe server')
    expect(trimise(e)).toEqual([`izoNdtImpCerere:${cheie}`])
    // abia apăsarea explicită: aceeași cheie, același fișier, o singură plată
    await e.click(e.buton('Trimite din nou aceeași cerere'))
    expect(st.edgeApeluri.map(a => [a[1].cerere, a[1].fisier_path, a[1].ai])).toEqual([[cheie, cale, true], [cheie, cale, true]])
    expect(srv.plati).toEqual([cheie])
    expect(st.urcari).toHaveLength(1)
  })

  it('r6 P1-4: intrarea scrisă de alt panou / altă pagină, rând absent → nimic trimis la alegere; «Trimite din nou aceeași cerere» = aceeași cheie, o plată', async () => {
    const srv = SERVER_BD()
    const e = await monteaza({ edge: srv.edge, rpc: INC_OK, stocare: { [`izoNdtImpCerere:${CHEIE_ALTA}`]: TRIMISA() } })
    await e.click(e.buton('Încarcă buletin'))
    await e.alegeFisier()
    expect(citiriImp()).toBe(1)                                 // starea s-a citit din sud_impartiri (gratuit)
    expect(st.edgeApeluri).toHaveLength(0)                      // pe fcd1bc0e: un apel cu ai:true la simpla alegere (:557)
    expect(srv.plati).toEqual([])
    expect(e.text()).toContain('nu apare pe server')
    expect(trimise(e)).toEqual([`izoNdtImpCerere:${CHEIE_ALTA}`])
    await e.click(e.buton('Trimite din nou aceeași cerere'))
    expect(st.edgeApeluri.map(a => [a[1].cerere, a[1].fisier_path, a[1].ai])).toEqual([[CHEIE_ALTA, CALE_ALTA, true]])
    expect(st.urcari).toHaveLength(0)
    expect(srv.plati).toEqual([CHEIE_ALTA])
    expect(e.text()).toContain('Antet: PA-UT 331')
    await e.click(e.buton('Citește din nou antetul'))
    expect(st.edgeApeluri.map(a => a[1].cerere)).toEqual([CHEIE_ALTA, CHEIE_ALTA])
    expect(srv.plati).toEqual([CHEIE_ALTA])
  })

  // r7 P1-1: două cereri trimise pe același PDF — A (rândul `gata`, plătită) și B (fără rând pe server, cu AI)
  const CHEIE_B = '3f2504e0-4f89-41d3-9a0c-0305e82c3301'
  const CALE_B = '1/50/1a2b3c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d.pdf'
  const DOUA_TRIMISE = () => ({ [`izoNdtImpCerere:${CHEIE_ALTA}`]: TRIMISA({ creat_la: inUrma(3), trimis_la: inUrma(3) }),
    [`izoNdtImpCerere:${CHEIE_B}`]: TRIMISA({ cheie: CHEIE_B, path: CALE_B, creat_la: inUrma(2), trimis_la: inUrma(2) }) })

  it('r7 P1-1 (succesiunea din review): A gata + B absentă; alt tab scoate A după verificare → preluarea automată NU trimite B (pe a30e16d4: B plătită, zero confirmări)', async () => {
    const srv = SERVER_BD()
    const e = await monteaza({ edge: srv.edge, rpc: INC_OK, stocare: DOUA_TRIMISE(), tabele: t => ({ ...t, sud_impartiri: [] }) })
    srv.rand(CHEIE_ALTA)                                         // A: gata (plătită); B: niciun rând
    // alt tab înregistrează buletinul lui A și îi scoate intrarea imediat după ce acest panou a citit starea (evenimentul încă n-a sosit)
    let n = 0
    st.laCitire = tabel => { if (tabel === 'sud_impartiri' && ++n === 1) e.j.window.localStorage.removeItem(`izoNdtImpCerere:${CHEIE_ALTA}`) }
    await e.click(e.buton('Încarcă buletin'))
    await e.alegeFisier()
    expect(st.edgeApeluri).toHaveLength(0)                       // pe a30e16d4: [[CHEIE_B, CALE_B, ai:true]] → o plată
    expect(srv.plati).toEqual([])
    expect(st.urcari).toHaveLength(0)
    expect(e.j.window.confirm).not.toHaveBeenCalled()
    expect(e.text()).toContain('cererea anterioară s-a schimbat după verificare')
    expect(trimise(e)).toEqual([`izoNdtImpCerere:${CHEIE_B}`])
    // «Verifică din nou» (gratuit) arată starea reală a lui B: absentă → nimic automat, doar apăsarea explicită a omului
    await e.click(e.buton('Verifică din nou'))
    expect(st.edgeApeluri).toHaveLength(0)
    expect(e.text()).toContain('nu apare pe server')
  })

  it('r7 P1-1: rândul cheii verificate se RECITEȘTE chiar înaintea preluării — citirea picată / rândul dispărut / legat de alt fișier = nimic trimis', async () => {
    const cazuri = [
      ['citire picată', () => { st.erori.sud_impartiri = { message: 'Failed to fetch' } }],
      ['rând dispărut', () => { st.tabele.sud_impartiri.length = 0 }],
      ['alt fișier', () => { st.tabele.sud_impartiri[0].fisier_path = CALE_B }],
      ['nu mai e gata', () => { Object.assign(st.tabele.sud_impartiri[0], { stare: 'esuat', eroare_cod: 'x' }) }],
    ]
    for (const [nume, schimba] of cazuri) {
      const srv = SERVER_BD()
      const e = await monteaza({ edge: srv.edge, rpc: INC_OK, stocare: { [`izoNdtImpCerere:${CHEIE_ALTA}`]: TRIMISA() }, tabele: t => ({ ...t, sud_impartiri: [] }) })
      srv.rand(CHEIE_ALTA)
      let n = 0
      st.laCitire = tabel => { if (tabel === 'sud_impartiri' && ++n === 1) schimba() }
      await e.click(e.buton('Încarcă buletin'))
      await e.alegeFisier()
      expect(citiriImp(), nume).toBe(2)                           // reconcilierea + recitirea dinaintea trimiterii
      expect(st.edgeApeluri, nume).toHaveLength(0)
      expect(srv.plati, nume).toEqual([])
      expect(e.text(), nume).toContain('cererea anterioară s-a schimbat după verificare')
      expect(trimise(e), nume).toEqual([`izoNdtImpCerere:${CHEIE_ALTA}`])
    }
  })

  it('r7 P1-1: alt tab scoate A CHIAR în timpul recitirii dinaintea trimiterii (rândul lui A tot gata) → cheia panoului devine B → nimic trimis', async () => {
    const srv = SERVER_BD()
    const e = await monteaza({ edge: srv.edge, rpc: INC_OK, stocare: DOUA_TRIMISE(), tabele: t => ({ ...t, sud_impartiri: [] }) })
    srv.rand(CHEIE_ALTA)
    let n = 0
    st.laCitire = tabel => {
      if (tabel !== 'sud_impartiri' || ++n !== 2) return
      const k = `izoNdtImpCerere:${CHEIE_ALTA}`
      e.j.window.localStorage.removeItem(k)
      e.j.window.dispatchEvent(new e.j.window.StorageEvent('storage', { key: k }))   // evenimentul celuilalt tab ajunge cât recitirea e în drum
    }
    await e.click(e.buton('Încarcă buletin'))
    await e.alegeFisier()
    expect(citiriImp()).toBe(2)
    expect(st.edgeApeluri).toHaveLength(0)
    expect(srv.plati).toEqual([])
    expect(e.text()).toContain('cererea anterioară s-a schimbat după verificare')
    expect(trimise(e)).toEqual([`izoNdtImpCerere:${CHEIE_B}`])
  })

  it('r7 P1-1: fără interferențe, preluarea automată pleacă pe cheia verificată, după recitirea rândului (tot gata), o singură dată, fără plată', async () => {
    const srv = SERVER_BD()
    const e = await monteaza({ edge: srv.edge, rpc: INC_OK, stocare: DOUA_TRIMISE(), tabele: t => ({ ...t, sud_impartiri: [] }) })
    srv.rand(CHEIE_ALTA)
    await e.click(e.buton('Încarcă buletin'))
    await e.alegeFisier()
    expect(st.edgeApeluri.map(a => [a[1].cerere, a[1].fisier_path, a[1].ai])).toEqual([[CHEIE_ALTA, CALE_ALTA, true]])
    expect(srv.citiriLaApel).toEqual([2])                         // reconcilierea + recitirea chiar înaintea apelului
    expect(srv.plati).toEqual([])
    expect(e.text()).toContain('Antet: PA-UT 331')
  })

  it('r7 P1-2 (L12 / L18): o intrare a registrului cu formă veche (v:1) pe același PDF = blocaj pentru o cheie nouă, „Renunță la ele” explicit (pe a30e16d4: ignorată, cheie nouă plătită)', async () => {
    const srv = SERVER_BD()
    const veche = { ...TRIMISA(), v: 1 }
    const e = await monteaza({ edge: srv.edge, rpc: INC_OK, stocare: { [`izoNdtImpCerere:${CHEIE_ALTA}`]: veche }, tabele: t => ({ ...t, sud_impartiri: [] }) })
    srv.rand(CHEIE_ALTA)                                         // pe server cheia veche e chiar `gata` (plătită)
    await e.click(e.buton('Încarcă buletin'))
    await e.alegeFisier()
    expect(e.text()).toContain('Registru local necunoscut')
    const citeste = e.buton('Citește antetul')
    expect(citeste.disabled).toBe(true)
    await apasaOricum(e, citeste)                                // garda e în cod, nu doar în buton
    await formular(e, 'PA-UT', '331')
    await incarca(e)
    expect(st.edgeApeluri).toHaveLength(0)
    expect(srv.plati).toEqual([])
    expect(st.urcari).toHaveLength(0)
    expect(inc()).toHaveLength(0)
    // refuzul confirmării = nimic șters, tot blocat
    const renunta = () => e.click([...e.d.querySelectorAll('a')].find(a => a.textContent === 'Renunță la ele'))
    e.j.window.confirm.mockReturnValue(false)
    await renunta()
    expect(e.j.window.localStorage.getItem(`izoNdtImpCerere:${CHEIE_ALTA}`)).not.toBeNull()
    expect(e.buton('Citește antetul').disabled).toBe(true)
    // renunțarea explicită → intrarea iese, abia apoi pleacă o cheie nouă (o plată, cu știrea omului)
    e.j.window.confirm.mockReturnValue(true)
    await renunta()
    expect(e.j.window.confirm.mock.calls.at(-1)[0]).toContain('se plătește din nou')
    expect(e.j.window.localStorage.getItem(`izoNdtImpCerere:${CHEIE_ALTA}`)).toBeNull()
    expect(e.text()).not.toContain('Registru local necunoscut')
    await e.click(e.buton('Citește antetul'))
    expect(st.edgeApeluri).toHaveLength(1)
    expect(st.edgeApeluri[0][1].cerere).not.toBe(CHEIE_ALTA)
    expect(st.edgeApeluri[0][1].cerere).toMatch(UUID)
  })

  it('r7 P1-2: orice intrare stricată cu prefixele împărțirii (JSON rupt, cheie ≠ nume, restanță de altă formă) blochează o cheie nouă; reluarea pe cheia existentă rămâne', async () => {
    const stricate = [
      ['JSON rupt', { 'izoNdtImpCerere:abc': '{nu e json' }],
      ['cheie ≠ nume', { [`izoNdtImpCerere:${CHEIE_B}`]: TRIMISA() }],
      ['restanță stricată', { 'izoNdtImpartire:xyz': { v: 9 } }],
      ['alt PDF, formă veche', { [`izoNdtImpCerere:${CHEIE_B}`]: { ...TRIMISA({ cheie: CHEIE_B, path: CALE_B, sha: 'e'.repeat(64) }), v: 1 } }],
    ]
    for (const [nume, stocare] of stricate) {
      const srv = SERVER_BD()
      const e = await monteaza({ edge: srv.edge, rpc: INC_OK, stocare })
      await e.click(e.buton('Încarcă buletin'))
      await e.alegeFisier()
      expect(e.text(), nume).toContain('Registru local necunoscut')
      await apasaOricum(e, e.buton('Citește antetul'))
      expect(st.edgeApeluri, nume).toHaveLength(0)
      expect(st.urcari, nume).toHaveLength(0)
      expect(Object.keys(e.j.window.localStorage).length, nume).toBe(1)   // nimic șters fără omul
    }
    // o cheie existentă (rând absent) + o intrare stricată: «Trimite din nou aceeași cerere» rămâne (aceeași cheie nu plătește de două ori)
    const srv = SERVER_BD()
    const e = await monteaza({ edge: srv.edge, rpc: INC_OK, stocare: { [`izoNdtImpCerere:${CHEIE_ALTA}`]: TRIMISA(), 'izoNdtImpCerere:abc': '{nu e json' } })
    await e.click(e.buton('Încarcă buletin'))
    await e.alegeFisier()
    expect(e.text()).toContain('Registru local necunoscut')
    await e.click(e.buton('Trimite din nou aceeași cerere'))
    expect(st.edgeApeluri.map(a => a[1].cerere)).toEqual([CHEIE_ALTA])
    expect(srv.plati).toEqual([CHEIE_ALTA])
    // „Pornește o împărțire nouă” (cheie nouă) după o cerere eșuată: blocată, nimic șters, nimic trimis
    const srv2 = SERVER_BD()
    const d = await monteaza({ edge: srv2.edge, rpc: INC_OK, stocare: { [`izoNdtImpCerere:${CHEIE_ALTA}`]: TRIMISA(), 'izoNdtImpCerere:abc': '{nu e json' }, tabele: t => ({ ...t, sud_impartiri: [] }) })
    srv2.rand(CHEIE_ALTA, { stare: 'esuat', eroare_cod: 'plafon_depasit' })
    await d.click(d.buton('Încarcă buletin'))
    await d.alegeFisier()
    expect(d.text()).toContain('s-a încheiat cu eroare')
    await d.click(linkNou(d))
    expect(st.edgeApeluri).toHaveLength(0)
    expect(st.urcari).toHaveLength(0)
    expect(Object.keys(d.j.window.localStorage).sort()).toEqual([`izoNdtImpCerere:${CHEIE_ALTA}`, 'izoNdtImpCerere:abc'])
    expect(d.text()).toContain('Registru local necunoscut')
  })

  // r8 P1: cheia ALOCATĂ (nimic trimis) nu e o reluare. Stocarea cererilor se strică doar cât vrea testul (`repara` o readuce).
  const stocareStricata = (e, fel = 'arunca') => {
    const P = e.j.window.Storage.prototype, setOrig = P.setItem
    P.setItem = function (k, v) {
      if (!String(k).startsWith('izoNdtImpCerere:')) return setOrig.call(this, k, v)
      if (fel === 'arunca') throw new e.j.window.DOMException('plin', 'QuotaExceededError')
      return setOrig.call(this, k, `${v} `)           // scrisă, dar recitirea nu e identică (JSON-ul rămâne valid): „nepăstrată”
    }
    const repara = () => { P.setItem = setOrig }
    curata.push(repara)
    return repara
  }
  // intrarea JSON deteriorată a ALTEI chei a aceluiași PDF (pe server chiar `gata`, plătită), apărută după refuz (alt tab)
  const apareIntrareStricata = async e => {
    const k = `izoNdtImpCerere:${CHEIE_ALTA}`
    e.j.window.localStorage.setItem(k, '{"v":2,"cheie":')
    await e.act(async () => { e.j.window.dispatchEvent(new e.j.window.StorageEvent('storage', { key: k })) })
    await e.asteapta()
  }

  it('r8 P1 (succesiunea din review): cheia nescrisă + refuzul trimiterii → stocarea revine + intrare deteriorată (gata pe server) → „Citește antetul” blocat (pe 5ee002f0: cheia netrimisă pleca, o plată)', async () => {
    const srv = SERVER_BD()
    const e = await monteaza({ edge: srv.edge, rpc: INC_OK, tabele: t => ({ ...t, sud_impartiri: [] }) })
    srv.rand(CHEIE_ALTA)
    const repara = stocareStricata(e)
    await e.click(e.buton('Încarcă buletin'))
    await e.alegeFisier()
    e.j.window.confirm.mockReturnValue(false)
    await e.click(e.buton('Citește antetul'))                   // cheia nu se poate scrie → omul refuză trimiterea
    expect(e.j.window.confirm.mock.calls[0][0]).toContain('Știu că pot plăti din nou')
    expect(e.text()).toContain('Cererea nu a plecat')
    expect(st.edgeApeluri).toHaveLength(0)
    repara()
    await apareIntrareStricata(e)
    expect(e.text()).toContain('Registru local necunoscut')
    const citeste = e.buton('Citește antetul')
    expect(citeste.disabled).toBe(true)                         // pe 5ee002f0: activ (cheia alocată trecea drept „reluare”)
    await apasaOricum(e, citeste)
    expect(st.edgeApeluri).toHaveLength(0)
    expect(srv.plati).toEqual([])
    expect(e.text()).toContain('Nu pornesc o cerere nouă')
    expect(e.j.window.confirm).toHaveBeenCalledTimes(1)         // nicio confirmare nouă cerută, nimic trimis
    // abia renunțarea explicită a omului deblochează: pleacă o cheie NOUĂ (cea refuzată nu a costat nimic)
    e.j.window.confirm.mockReturnValue(true)
    await e.click([...e.d.querySelectorAll('a')].find(a => a.textContent === 'Renunță la ele'))
    await e.click(e.buton('Citește antetul'))
    expect(st.edgeApeluri).toHaveLength(1)
    expect(st.edgeApeluri[0][1].cerere).toMatch(UUID)
    expect(st.edgeApeluri[0][1].cerere).not.toBe(CHEIE_ALTA)
    expect(srv.plati).toHaveLength(1)
  })

  it('r8 P1: cheia alocată și refuzată nu trece nici de blocajul „registru necitibil” (L18)', async () => {
    const srv = SERVER_BD()
    const e = await monteaza({ edge: srv.edge, rpc: INC_OK, stocare: { altceva: 'x' } })   // o intrare oarecare: registrul se parcurge
    const repara = stocareStricata(e)
    await e.click(e.buton('Încarcă buletin'))
    await e.alegeFisier()
    e.j.window.confirm.mockReturnValue(false)
    await e.click(e.buton('Citește antetul'))
    expect(e.text()).toContain('Cererea nu a plecat')
    repara()
    const P = e.j.window.Storage.prototype, keyOrig = P.key
    P.key = function () { throw new e.j.window.DOMException('acces refuzat', 'SecurityError') }
    curata.push(() => { P.key = keyOrig })
    await e.act(async () => { e.j.window.dispatchEvent(new e.j.window.StorageEvent('storage', { key: null })) })
    await e.asteapta()
    expect(e.text()).toContain('nu s-au putut citi')
    expect(e.buton('Citește antetul').disabled).toBe(true)
    await apasaOricum(e, e.buton('Citește antetul'))
    expect(st.edgeApeluri).toHaveLength(0)
    expect(srv.plati).toEqual([])
    expect(e.text()).toContain('o citire nouă a antetelor poate plăti din nou una deja făcută')
  })

  it('r8 P1: intrarea scrisă dar nerecitită a cheii refuzate iese din browser (nu devine o „cerere trimisă” care ocolește gărzile)', async () => {
    const srv = SERVER_BD()
    const e = await monteaza({ edge: srv.edge, rpc: INC_OK, tabele: t => ({ ...t, sud_impartiri: [] }) })
    srv.rand(CHEIE_ALTA)
    const repara = stocareStricata(e, 'nerecitita')
    await e.click(e.buton('Încarcă buletin'))
    await e.alegeFisier()
    e.j.window.confirm.mockReturnValue(false)
    await e.click(e.buton('Citește antetul'))
    expect(e.j.window.confirm.mock.calls[0][0]).toContain('Știu că pot plăti din nou')
    expect(st.edgeApeluri).toHaveLength(0)
    expect(trimise(e)).toEqual([])                              // intrarea cheii netrimise a fost scoasă
    repara()
    await apareIntrareStricata(e)
    expect(e.buton('Citește antetul').disabled).toBe(true)
    await apasaOricum(e, e.buton('Citește antetul'))
    expect(st.edgeApeluri).toHaveLength(0)
    expect(srv.plati).toEqual([])
    expect(e.text()).toContain('Registru local necunoscut')
  })

  it('r8 P1: cheia TRIMISĂ (confirmată de om, răspuns pierdut pe rețea) rămâne reluare: cu intrarea deteriorată apărută, reluarea pe ea pleacă, fără a doua plată', async () => {
    const srv = SERVER_BD((b, n) => (n === 1 ? 'retea_dupa' : 'normal'))
    const e = await monteaza({ edge: srv.edge, rpc: INC_OK, tabele: t => ({ ...t, sud_impartiri: [] }) })
    const repara = stocareStricata(e)
    await e.click(e.buton('Încarcă buletin'))
    await e.alegeFisier()
    e.j.window.confirm.mockReturnValue(true)
    await e.click(e.buton('Citește antetul'))                   // trimisă cu știrea omului; serverul plătește, răspunsul se pierde
    expect(srv.plati).toHaveLength(1)
    const cheie = st.edgeApeluri[0][1].cerere
    repara()
    await apareIntrareStricata(e)
    expect(e.text()).toContain('Registru local necunoscut')
    expect(e.buton('Citește din nou antetul').disabled).toBe(false)
    await e.click(e.buton('Citește din nou antetul'))
    expect(st.edgeApeluri.map(a => a[1].cerere)).toEqual([cheie, cheie])
    expect(srv.plati).toEqual([cheie])
    expect(e.text()).toContain('Antet: PA-UT 331')
  })

  it('r8 P1: cererea trimisă de alt tab DUPĂ alegerea fișierului (preluată doar de recitirea registrului) e `trimisa`: următoarea cerere pleacă pe cheia și fișierul ei, nimic urcat', async () => {
    const srv = SERVER_BD()
    const e = await monteaza({ edge: srv.edge, rpc: INC_OK })
    await e.click(e.buton('Încarcă buletin'))
    await e.alegeFisier()
    const k = `izoNdtImpCerere:${CHEIE_ALTA}`
    e.j.window.localStorage.setItem(k, JSON.stringify(TRIMISA()))
    await e.act(async () => { e.j.window.dispatchEvent(new e.j.window.StorageEvent('storage', { key: k })) })
    await e.asteapta()
    await e.click(e.buton('Citește antetul'))
    expect(st.edgeApeluri.map(a => [a[1].cerere, a[1].fisier_path])).toEqual([[CHEIE_ALTA, CALE_ALTA]])
    expect(st.urcari).toHaveLength(0)
    expect(srv.plati).toEqual([CHEIE_ALTA])
  })

  it('r6: reconcilierea e gratuită — la alegerea fișierului niciun apel plătit, oricare ar fi starea; doar `gata` cheamă funcția (fără plată)', async () => {
    const cazuri = [
      ['absent', null, 0, 'nu apare pe server'],
      ['rezervat proaspăt', { stare: 'rezervat', cost_cunoscut: null, incheiat_la: null, creat_la: inUrma(1) }, 0, 'e încă în lucru pe server'],
      ['rezervat vechi', { stare: 'rezervat', cost_cunoscut: null, incheiat_la: null, creat_la: inUrma(30) }, 0, 'costul ei e necunoscut'],
      ['esuat', { stare: 'esuat', eroare_cod: 'plafon_depasit', cost_cunoscut: true }, 0, 's-a încheiat cu eroare (plafon_depasit)'],
      ['gata', {}, 1, 'Antet: PA-UT 331'],
      ['citire picată', 'eroare', 0, 'nu s-a putut verifica pe server (Failed to fetch)'],
    ]
    for (const [nume, rand, apeluri, mesaj] of cazuri) {
      const srv = SERVER_BD()
      const e = await monteaza({ edge: srv.edge, rpc: INC_OK, stocare: { [`izoNdtImpCerere:${CHEIE_ALTA}`]: TRIMISA() },
        tabele: rand && rand !== 'eroare' ? t => ({ ...t, sud_impartiri: [] }) : null,
        erori: rand === 'eroare' ? { sud_impartiri: { message: 'Failed to fetch' } } : {} })
      if (rand && rand !== 'eroare') srv.rand(CHEIE_ALTA, rand)
      await e.click(e.buton('Încarcă buletin'))
      await e.alegeFisier()
      expect(srv.plati, nume).toEqual([])
      expect(st.edgeApeluri.length, nume).toBe(apeluri)
      if (apeluri) expect(st.edgeApeluri[0][1], nume).toMatchObject({ cerere: CHEIE_ALTA, fisier_path: CALE_ALTA, ai: true })
      expect(e.text(), nume).toContain(mesaj)
      expect(trimise(e), nume).toEqual([`izoNdtImpCerere:${CHEIE_ALTA}`])   // nimic nu iese din browser la simpla alegere
      expect(st.urcari, nume).toHaveLength(0)
    }
  })

  it('r6: rândul `rezervat` = „în lucru, așteaptă”: nicio cerere (nici forțată, nici prin „Încarcă”); «Verifică din nou» (gratuit) → gata → rezultatul pe aceeași cheie', async () => {
    const srv = SERVER_BD()
    const e = await monteaza({ edge: srv.edge, rpc: INC_OK, stocare: { [`izoNdtImpCerere:${CHEIE_ALTA}`]: TRIMISA() }, tabele: t => ({ ...t, sud_impartiri: [] }) })
    srv.rand(CHEIE_ALTA, { stare: 'rezervat', cost_cunoscut: null, incheiat_la: null, creat_la: inUrma(1) })
    await e.click(e.buton('Încarcă buletin'))
    await e.alegeFisier()
    expect(e.text()).toContain('e încă în lucru pe server')
    const citeste = e.buton('Citește antetul')
    expect(citeste.disabled).toBe(true)
    await apasaOricum(e, citeste)                                // garda e în cod, nu doar în buton
    await formular(e, 'PA-UT', '331')
    await incarca(e)
    expect(st.edgeApeluri).toHaveLength(0)
    expect(e.text()).toContain('Împărțirea anterioară e încă în lucru')
    expect(inc()).toHaveLength(0)
    // tot în lucru → tot nimic
    const citiri = citiriImp()
    await e.click(e.buton('Verifică din nou'))
    expect(citiriImp()).toBe(citiri + 1)
    expect(st.edgeApeluri).toHaveLength(0)
    // serverul a terminat între timp → preluarea pe aceeași cheie, fără plată
    Object.assign(st.tabele.sud_impartiri[0], { stare: 'gata', cost_cunoscut: true, incheiat_la: inUrma(0) })
    await e.click(e.buton('Verifică din nou'))
    expect(st.edgeApeluri.map(a => [a[1].cerere, a[1].fisier_path])).toEqual([[CHEIE_ALTA, CALE_ALTA]])
    expect(srv.plati).toEqual([])
    expect(e.text()).toContain('Antet: PA-UT 331')
  })

  it('r6 P1-3 (succesiunea din review): cheia veche răspunde „în curs” → «Pornește o împărțire nouă» NU șterge cheia și nu pornește alta (pe fcd1bc0e: „alta în curs” + registrul gol)', async () => {
    // prima trimitere rezervă pe server (rămâne în lucru) și pierde răspunsul; reluarea pe aceeași cheie → „în curs”
    const srv = SERVER_BD((b, n) => (n === 1 ? 'in_lucru_retea' : 'normal'))
    const e = await monteaza({ edge: srv.edge, rpc: INC_OK })
    await e.click(e.buton('Încarcă buletin'))
    await e.alegeFisier()
    await e.click(e.buton('Citește antetul'))
    const cheie = st.edgeApeluri[0][1].cerere
    await e.click(e.buton('Citește din nou antetul'))
    expect(st.edgeApeluri[1][1].cerere).toBe(cheie)
    expect(e.text()).toContain('mesajul serverului')            // „în curs”
    await e.click(linkNou(e))
    expect(st.edgeApeluri).toHaveLength(2)                      // nicio cerere nouă
    expect(e.text()).toContain('Împărțirea anterioară e încă în lucru')
    expect(trimise(e)).toEqual([`izoNdtImpCerere:${cheie}`])   // cheia rămâne (rezultatul ei poate veni)
    expect(srv.plati).toEqual([cheie])
    // serverul termină cererea veche → «Verifică din nou» (gratuit) → rezultatul ei, fără a doua plată
    Object.assign(st.tabele.sud_impartiri[0], { stare: 'gata', cost_cunoscut: true, incheiat_la: inUrma(0) })
    await e.click(e.buton('Verifică din nou'))
    expect(e.text()).toContain('Antet: PA-UT 331')
    expect(st.edgeApeluri.map(a => a[1].cerere)).toEqual([cheie, cheie, cheie])
    expect(srv.plati).toEqual([cheie])
  })

  it('r6 P1-3: rezervarea veche rămasă „în lucru” peste prag (cost necunoscut) → cheie nouă doar cu renunțarea explicită a omului', async () => {
    // alt tab a trimis aceeași cerere, care ajunge pe server chiar înaintea apăsării de aici → serverul răspunde „în curs”
    const srv = SERVER_BD((b, n, s) => { if (n === 1) s.rand(b.cerere, { stare: 'rezervat', cost_cunoscut: null, incheiat_la: null, creat_la: inUrma(0) }); return 'normal' })
    const e = await monteaza({ edge: srv.edge, rpc: INC_OK, stocare: { [`izoNdtImpCerere:${CHEIE_ALTA}`]: TRIMISA() } })
    await e.click(e.buton('Încarcă buletin'))
    await e.alegeFisier()
    await e.click(e.buton('Trimite din nou aceeași cerere'))
    expect(e.text()).toContain('Antetul nu s-a putut citi')
    expect(linkNou(e)).toBeDefined()
    await e.click(linkNou(e))
    // pe fcd1bc0e: cheile ștergeau, cererea nouă era refuzată „alta în curs” și registrul rămânea gol (:568)
    expect(st.edgeApeluri).toHaveLength(1)
    expect(e.text()).toContain('Împărțirea anterioară e încă în lucru')
    expect(trimise(e)).toEqual([`izoNdtImpCerere:${CHEIE_ALTA}`])
    expect(e.j.window.confirm).not.toHaveBeenCalled()
    // 30 de minute mai târziu, cererea veche tot rezervată (funcția s-a oprit fără s-o închidă): doar renunțarea explicită a omului
    st.tabele.sud_impartiri[0].creat_la = inUrma(30)
    e.j.window.confirm.mockReturnValue(false)
    await e.click(e.buton('Verifică din nou'))
    expect(e.text()).toContain('costul ei e necunoscut')
    await e.click(linkNou(e))
    expect(e.j.window.confirm).toHaveBeenCalledTimes(1)
    expect(e.j.window.confirm.mock.calls[0][0]).toContain('nu s-a încheiat pe server')
    expect(st.edgeApeluri).toHaveLength(1)
    expect(trimise(e)).toEqual([`izoNdtImpCerere:${CHEIE_ALTA}`])
    e.j.window.confirm.mockReturnValue(true)
    await e.click(linkNou(e))
    const noua = st.edgeApeluri[1][1].cerere
    expect(UUID.test(noua) && noua !== CHEIE_ALTA).toBe(true)
    expect(st.urcari).toHaveLength(1)                            // fișier urcat nou pentru cheia nouă
    expect(st.edgeApeluri[1][1].fisier_path).toBe(st.urcari[0][0])
    expect(trimise(e)).toEqual([`izoNdtImpCerere:${noua}`])
    expect(srv.plati).toEqual([noua])
  })

  it('r6 P1-3: «Pornește o împărțire nouă» — citirea serverului picată / absent recent = blocaj; absent vechi / eșuat = cheie nouă; gata neînregistrat = doar cu renunțarea omului', async () => {
    // fișierul cheii nu mai e accesibil (eroare pe cheie, cu linkul „împărțire nouă”); rândul absent.
    // absent recent: ultima trimitere acum un minut → poate încă rezerva → blocaj
    const b = await monteaza({ edge: EDGE_IMP_ERR(404, 'fisier_inaccesibil', 'Fișierul nu mai e accesibil.'), rpc: INC_OK, stocare: { [`izoNdtImpCerere:${CHEIE_ALTA}`]: TRIMISA() } })
    await b.click(b.buton('Încarcă buletin'))
    await b.alegeFisier()
    await b.click(b.buton('Trimite din nou aceeași cerere'))
    expect(b.text()).toContain('Fișierul nu mai e accesibil.')
    b.j.window.localStorage.setItem(`izoNdtImpCerere:${CHEIE_ALTA}`, JSON.stringify(TRIMISA({ trimis_la: inUrma(1) })))
    await b.click(linkNou(b))
    expect(b.text()).toContain('Împărțirea anterioară e încă în lucru')
    expect(st.edgeApeluri).toHaveLength(1)
    expect(trimise(b)).toEqual([`izoNdtImpCerere:${CHEIE_ALTA}`])
    // citirea serverului picată → blocaj, nimic șters
    st.erori.sud_impartiri = { message: 'Failed to fetch' }
    b.j.window.localStorage.setItem(`izoNdtImpCerere:${CHEIE_ALTA}`, JSON.stringify(TRIMISA({ trimis_la: inUrma(10) })))
    await b.click(linkNou(b))
    expect(b.text()).toContain('nu s-a putut verifica pe server (Failed to fetch)')
    expect(st.edgeApeluri).toHaveLength(1)
    expect(trimise(b)).toEqual([`izoNdtImpCerere:${CHEIE_ALTA}`])
    // citirea merge, rândul absent și ultima trimitere de acum 10 minute → absent cert → cheie nouă, fără confirmare
    st.erori.sud_impartiri = null
    st.edge = SERVER_BD().edge
    await b.click(linkNou(b))
    expect(b.j.window.confirm).not.toHaveBeenCalled()
    expect(st.edgeApeluri).toHaveLength(2)
    expect(st.edgeApeluri[1][1].cerere).not.toBe(CHEIE_ALTA)
    expect(trimise(b)).toEqual([`izoNdtImpCerere:${st.edgeApeluri[1][1].cerere}`])
    // gata neînregistrat (fișierul cheii expirat la înregistrare) → renunțarea explicită; eșuat → fără confirmare
    const srv = SERVER_BD()
    const c = await monteaza({ edge: srv.edge, rpc: { fn_sud_buletin_incarca: () => ({ data: null, error: { code: '22023',
      message: 'sud: fisierul nu e in arhiva tronsonului, nu e incarcat de tine sau e mai vechi de o ora (reincarca-l)' } }) } })
    await c.click(c.buton('Încarcă buletin'))
    await c.alegeFisier()
    await c.click(c.buton('Citește antetul'))
    const veche = st.edgeApeluri[0][1].cerere
    await incarca(c)
    expect(inc()).toHaveLength(1)
    expect(trimise(c)).toEqual([`izoNdtImpCerere:${veche}`])       // înregistrarea n-a reușit: intrarea rămâne (r5 o scotea singură)
    expect(linkNou(c)).toBeDefined()
    c.j.window.confirm.mockReturnValue(false)
    await c.click(linkNou(c))
    expect(c.j.window.confirm).toHaveBeenCalledTimes(1)
    expect(c.j.window.confirm.mock.calls[0][0]).toContain('e gata (plătită), dar buletinele ei nu sunt înregistrate')
    expect(st.edgeApeluri).toHaveLength(1)
    expect(trimise(c)).toEqual([`izoNdtImpCerere:${veche}`])
    c.j.window.confirm.mockReturnValue(true)
    await c.click(linkNou(c))
    expect(st.edgeApeluri).toHaveLength(2)
    expect(st.edgeApeluri[1][1].cerere).not.toBe(veche)
    expect(srv.plati).toHaveLength(2)
    expect(trimise(c)).toEqual([`izoNdtImpCerere:${st.edgeApeluri[1][1].cerere}`])
    // eșuat: iese fără confirmare
    const srv2 = SERVER_BD()
    const d = await monteaza({ edge: srv2.edge, rpc: INC_OK, stocare: { [`izoNdtImpCerere:${CHEIE_ALTA}`]: TRIMISA() }, tabele: t => ({ ...t, sud_impartiri: [] }) })
    srv2.rand(CHEIE_ALTA, { stare: 'esuat', eroare_cod: 'apel_ai_esuat', cost_cunoscut: false })
    await d.click(d.buton('Încarcă buletin'))
    await d.alegeFisier()
    expect(st.edgeApeluri).toHaveLength(0)
    await d.click(linkNou(d))
    expect(d.j.window.confirm).not.toHaveBeenCalled()
    expect(st.edgeApeluri).toHaveLength(1)
    expect(st.edgeApeluri[0][1].cerere).not.toBe(CHEIE_ALTA)
    expect(trimise(d)).toEqual([`izoNdtImpCerere:${st.edgeApeluri[0][1].cerere}`])
  })

  it('r6: cheie dovedit nefolosită (plafon, prima trimitere) → rândul verificat pe server: eșuat / absent → iese; citirea picată → rămâne (aceeași cheie, L18)', async () => {
    let n = 0
    const e = await monteaza({ edge: body => (++n <= 2 ? EDGE_IMP_ERR(429, 'plafon_depasit')() : EDGE_IMP(INTREG())(body)), rpc: INC_OK, tabele: t => ({ ...t, sud_impartiri: [] }) })
    await e.click(e.buton('Încarcă buletin'))
    await e.alegeFisier()
    // serverul a închis cererea „eșuat”, cost 0 (ca fn_sud_impartire_rezerva + inchide în edge)
    st.edge = body => { st.tabele.sud_impartiri.push({ id: 1, cheie_idempotenta: body.cerere, proiect_id: 1, tronson_id: 50, fisier_path: body.fisier_path, fisier_sha256: body.sha256,
      stare: 'esuat', eroare_cod: 'plafon_depasit', cost_cunoscut: true, creat_la: inUrma(0), incheiat_la: inUrma(0) }); n++; return EDGE_IMP_ERR(429, 'plafon_depasit')() }
    await e.click(e.buton('Citește antetul'))
    expect(trimise(e)).toEqual([])
    // a doua: citirea rândului picată după răspuns → intrarea rămâne, apăsarea următoare = ACEEAȘI cheie
    st.edge = () => { n++; st.erori.sud_impartiri = { message: 'Failed to fetch' }; return EDGE_IMP_ERR(429, 'plafon_depasit')() }
    await e.click(e.buton('Citește din nou antetul'))
    const k2 = st.edgeApeluri[1][1].cerere
    expect(k2).not.toBe(st.edgeApeluri[0][1].cerere)
    expect(trimise(e)).toEqual([`izoNdtImpCerere:${k2}`])
    st.erori.sud_impartiri = null
    st.edge = EDGE_IMP(INTREG())
    await e.click(e.buton('Citește din nou antetul'))
    expect(st.edgeApeluri[2][1].cerere).toBe(k2)
  })

  it('r6: PDF cu mai multe buletine — intrarea iese abia după ce TOATE fișele sunt înregistrate', async () => {
    let id = 90
    const srv = SERVER_BD(undefined, { propuneri: DOUA })
    const e = await monteaza({ edge: srv.edge, rpc: { fn_sud_buletin_incarca: () => ({ data: ++id, error: null }) } })
    await e.click(e.buton('Încarcă buletin'))
    await e.alegeFisier()
    await e.click([...e.d.querySelectorAll('label')].find(l => l.textContent.includes('PDF cu mai multe buletine')).querySelector('input'))
    await e.click(e.buton('Împarte PDF-ul pe buletine'))
    const cheie = st.edgeApeluri[0][1].cerere
    expect(e.text()).toContain('2 buletine găsite în PDF')
    await e.click(e.buton('Înregistrează buletinul 1'))
    expect(inc()).toHaveLength(1)
    expect(trimise(e)).toEqual([`izoNdtImpCerere:${cheie}`])
    await e.click(e.buton('Înregistrează buletinul 2'))
    expect(inc()).toHaveLength(2)
    expect(trimise(e)).toEqual([])
  })

  it('r6: cererea preluată FĂRĂ AI (granițe de mână) nu poate costa: la alegere iese din browser, nimic trimis singur', async () => {
    const e = await monteaza({ edge: EDGE_IMP(DOUA), rpc: INC_OK, stocare: { [`izoNdtImpCerere:${CHEIE_ALTA}`]: TRIMISA({ ai: false, parti: [[1, 2], [3, 4]] }) } })
    await e.click(e.buton('Încarcă buletin'))
    await e.alegeFisier()
    expect(st.edgeApeluri).toHaveLength(0)
    expect(trimise(e)).toEqual([])
  })

  it('r4 P1: browserul nu poate scrie cheia → trimiterea cere întâi confirmarea; în timpul cererii închiderea tot întreabă (refuz = panoul rămâne)', async () => {
    const intarziat = amanat()
    const e = await monteaza({ edge: body => intarziat.p.then(() => EDGE_IMP(INTREG())(body)), rpc: INC_OK, stocareRupta: true })
    await e.click(e.buton('Încarcă buletin'))
    await e.alegeFisier()
    await e.click(e.buton('Citește antetul'))
    expect(e.j.window.confirm).toHaveBeenCalledTimes(1)                // „știu că pot plăti din nou”
    expect(st.edgeApeluri).toHaveLength(1)
    e.j.window.confirm.mockReturnValue(false)
    await e.click(e.buton('Închide'))
    expect(e.j.window.confirm).toHaveBeenCalledTimes(2)
    expect(e.j.window.confirm.mock.calls[1][0]).toContain('e în curs')
    expect(e.d.querySelector('input[type="file"]')).not.toBeNull()   // panoul a rămas deschis
    await e.act(async () => { intarziat.rezolva() })
    for (let i = 0; i < 3; i++) await e.asteapta()
    expect(e.text()).toContain('Antet: PA-UT 331')
  })

  it('r4 P1: proba de stocare trece, dar CHEIA nu încape → confirmare înainte; în timpul cererii și după ea (cheia doar în memorie) închiderea întreabă', async () => {
    const intarziat = amanat()
    const e = await monteaza({ edge: body => intarziat.p.then(() => EDGE_IMP(INTREG())(body)), rpc: INC_OK })
    cheieRupta(e)
    await e.click(e.buton('Încarcă buletin'))
    await e.alegeFisier()
    await e.click(e.buton('Citește antetul'))
    expect(e.j.window.confirm).toHaveBeenCalledTimes(1)
    expect(st.edgeApeluri).toHaveLength(1)
    expect(trimise(e)).toEqual([])
    e.j.window.confirm.mockReturnValue(false)
    await e.click(e.buton('Închide'))
    expect(e.j.window.confirm).toHaveBeenCalledTimes(2)
    expect(e.j.window.confirm.mock.calls[1][0]).toContain('e în curs')
    expect(e.d.querySelector('input[type="file"]')).not.toBeNull()
    await e.act(async () => { intarziat.rezolva() })
    for (let i = 0; i < 3; i++) await e.asteapta()
    // răspunsul a ajuns, dar cheia (cu AI) nu e în browser: închiderea întreabă din nou (r6 P1-1); „da” = se închide
    e.j.window.confirm.mockReturnValue(true)
    await e.click(e.buton('Închide'))
    expect(e.j.window.confirm).toHaveBeenCalledTimes(3)
    expect(e.j.window.confirm.mock.calls[2][0]).toContain('nu e păstrată în acest browser')
    expect(e.d.querySelector('input[type="file"]')).toBeNull()
  })

  it('r1 P1 garda: PDF-ul se contrazice (raport PM 331 + anexă 332) → blocaj chiar dacă omul scrie exact antetul; CTC nu deblochează, MP da', async () => {
    const SCAZ = INTREG({ metoda_citita: 'PM', metoda_document: 'MT', numar_citit: '332', incredere: 'scazuta', motive: ['numar_raport_diferit_de_anexa'] })
    const c = await monteaza({ scriere: false, buletine: true, edge: EDGE_IMP(SCAZ), rpc: INC_OK })
    await c.click(c.buton('Încarcă buletin'))
    await c.alegeFisier()
    await c.click(c.buton('Citește antetul'))
    expect(c.text()).toContain('încredere scăzută — PDF-ul se contrazice')
    expect(c.text()).toContain('PDF-ul se contrazice: numărul de pe raport diferă de cel de pe anexă')
    await incarca(c)
    expect(inc()).toHaveLength(0)
    expect(c.text()).toContain('doar managerul de proiect sau owner-ul pot încărca oricum')
    const m = await monteaza({ edge: EDGE_IMP(SCAZ), rpc: INC_OK })
    await m.click(m.buton('Încarcă buletin'))
    await m.alegeFisier()
    await m.click(m.buton('Citește antetul'))
    await m.click([...m.d.querySelectorAll('label')].find(l => l.textContent.includes('Încarc oricum (managerul de proiect / owner)')).querySelector('input'))
    await m.scrie(m.d.querySelector('[aria-label="Motivul deblocării"]'), 'verificat pe PDF: anexa 332 e corectă')
    await incarca(m)
    expect(inc()).toHaveLength(1)
    expect(inc()[0][1].p_citiri).toMatchObject({ antet_citit: { incredere: 'scazuta', motive: ['numar_raport_diferit_de_anexa'] }, garda: { nivel: 'blocaj', deblocata: true } })
  })

  it('PDF cu PA-UT + PM: fișe separate, precompletate; fiecare parte se înregistrează cu calea, amprenta și paginile ei', async () => {
    let id = 90
    const e = await monteaza({ edge: EDGE_IMP(DOUA), rpc: { fn_sud_buletin_incarca: () => ({ data: ++id, error: null }) } })
    await e.click(e.buton('Încarcă buletin'))
    await e.alegeFisier()
    await e.click([...e.d.querySelectorAll('label')].find(l => l.textContent.includes('PDF cu mai multe buletine')).querySelector('input'))
    await e.click(e.buton('Împarte PDF-ul pe buletine'))
    expect(e.text()).toContain('2 buletine găsite în PDF')
    expect(e.text()).toContain('Buletinul 1: paginile 1–2')
    expect(e.text()).toContain('Buletinul 2: paginile 3–4')
    expect(e.d.querySelector('[aria-label="Metoda buletinului 2"]').value).toBe('PM')
    expect(e.d.querySelector('[aria-label="Numărul buletinului 2"]').value).toBe('332')
    await e.click(e.buton('Înregistrează buletinul 1'))
    expect(inc()).toHaveLength(1)
    expect(inc()[0][1]).toMatchObject({ p_metoda: 'PA-UT', p_numar: '331', p_data: '2026-11-12', p_fisier_path: PARTE(1), p_sha256: 'c'.repeat(64), p_fisier_nume: 'buletin - pag 1-2.pdf' })
    expect(inc()[0][1].p_citiri.impartire).toMatchObject({ pagini: [1, 2] })
    expect(inc()[0][1].p_citiri.impartire.sursa_sha256).toBe(st.edgeApeluri[0][1].sha256)
    expect(e.text()).toContain('Deschide buletinul #91')
    // a doua fișă cu metoda inversată de om = blocaj; corectată = înregistrată
    await e.scrie(e.d.querySelector('[aria-label="Metoda buletinului 2"]'), 'PA-UT')
    expect(e.text()).toContain('În antet e PM 332, ai scris PA-UT 332.')
    await e.click(e.buton('Înregistrează buletinul 2'))
    expect(inc()).toHaveLength(1)
    await e.scrie(e.d.querySelector('[aria-label="Metoda buletinului 2"]'), 'PM')
    await e.click(e.buton('Înregistrează buletinul 2'))
    expect(inc()).toHaveLength(2)
    expect(inc()[1][1]).toMatchObject({ p_metoda: 'PM', p_fisier_path: PARTE(2), p_sha256: 'd'.repeat(64) })
    expect(st.urcari).toHaveLength(1)         // doar sursa: părțile le urcă edge-ul
    // previzualizarea părții (link semnat, nimic scris)
    expect(e.buton('Previzualizare')).toBeUndefined()   // fișele înregistrate nu mai au butoanele
  })

  it('fără bifă, dar PDF-ul are două buletine: „Încarcă” NU înregistrează formularul, arată fișele', async () => {
    const e = await monteaza({ edge: EDGE_IMP(DOUA), rpc: INC_OK })
    await e.click(e.buton('Încarcă buletin'))
    await e.alegeFisier()
    await formular(e, 'PA-UT', '331')
    await incarca(e)
    expect(inc()).toHaveLength(0)
    expect(e.text()).toContain('2 buletine găsite în PDF')
    await e.click(e.buton('Previzualizare'))
    expect(e.d.querySelector('iframe').getAttribute('src')).toContain(PARTE(1))
  })

  it('granițele corectate de om: aceeași cheie, intervalele trimise; o singură propunere găsită → mesaj și câmpul de pagini', async () => {
    const e = await monteaza({ edge: body => EDGE_IMP(body.parti ? [PROPUNERE({ fisier_path: PARTE(5), pagini: [1, 2, 3] }), PROPUNERE({ fisier_path: PARTE(6), pagini: [4], metoda_citita: 'PM' })] : INTREG())(body), rpc: INC_OK })
    await e.click(e.buton('Încarcă buletin'))
    await e.alegeFisier()
    await e.click([...e.d.querySelectorAll('label')].find(l => l.textContent.includes('PDF cu mai multe buletine')).querySelector('input'))
    await e.click(e.buton('Împarte PDF-ul pe buletine'))
    expect(e.text()).toContain('S-a găsit un singur buletin în PDF')
    await e.scrie(e.d.querySelector('[aria-label="Paginile fiecărui buletin"]'), '1-3, 5')
    await e.click(e.buton('Împarte pe aceste pagini'))
    expect(e.text()).toContain('consecutive')
    expect(st.edgeApeluri).toHaveLength(1)
    await e.scrie(e.d.querySelector('[aria-label="Paginile fiecărui buletin"]'), '1-3, 4')
    await e.click(e.buton('Împarte pe aceste pagini'))
    expect(st.edgeApeluri).toHaveLength(2)
    expect(st.edgeApeluri[1][1]).toMatchObject({ parti: [[1, 3], [4, 4]], ai: true })
    expect(st.edgeApeluri[1][1].cerere).toBe(st.edgeApeluri[0][1].cerere)
    expect(e.text()).toContain('Buletinul 2: pagina 4')
  })

  it('răspunsul împărțirii cu altă formă (o pagină lipsă) nu se folosește: mesaj, nicio fișă, nimic înregistrat', async () => {
    const e = await monteaza({ edge: EDGE_IMP([PROPUNERE({ fisier_path: PARTE(1), pagini: [1, 2] }), PROPUNERE({ fisier_path: PARTE(2), pagini: [4] })]), rpc: INC_OK })
    await e.click(e.buton('Încarcă buletin'))
    await e.alegeFisier()
    await formular(e, 'PA-UT', '331')
    await incarca(e)
    expect(e.text()).toContain('nu are forma așteptată')
    expect(e.text()).not.toContain('buletine găsite')
    expect(inc()).toHaveLength(0)
  })
})

// ── „✔ Confirmă buletinele curate” (07.12.2026): pe tronson, doar ciornele fără erori și fără avertismente ──
// ciornele 1 (curată: citire AI salvată T12S126) și 3 (curată: T12S127); 4 = citire cu sudură lipsă din pachete (avertisment); 5 = fără citire
const TABELE_LOT = t => ({ ...t,
  sud_buletine: [...t.sud_buletine, BUL(3, { numar: '403' }), BUL(4, { numar: '404' }), BUL(5, { numar: '405' })],
  sud_citiri: [
    CIT(11, 'principal', SALVAT('T12S126')),
    CIT(13, 'principal', { ...SALVAT('T12S127'), antet: { ...SALVAT('T12S127').antet, numar: '403' } }, { buletin_id: 3 }),
    CIT(14, 'principal', { ...SALVAT('T12S999'), antet: { ...SALVAT('T12S999').antet, numar: '404' } }, { buletin_id: 4 }),
  ] })
const P_RAND = cod => ({ cod_raw: cod, rezultat: 'acceptat', data_inspectie: '2026-10-28', start_mm: null, end_mm: null, lungime_mm: null, inaltime_mm: null, adancime_mm: null, observatii: null })
const confirmari = () => st.rpc.filter(r => r[0] === 'fn_sud_buletin_confirma').map(r => r[1])

dom(numeDom('IzoBuletineNdt — Confirmă buletinele curate (07.12.2026)'), () => {
  it('butonul arată doar ciornele curate; restul sunt numărate pe motive; confirmarea cere „da” și trimite fiecare cu versiunea citită', async () => {
    const e = await monteaza({ tabele: TABELE_LOT, rpc: { fn_sud_buletin_confirma: { data: 1, error: null } } })
    expect(e.text()).toContain('Ciorne pe tronsonul T12: 4')
    expect(e.text()).toContain('2 curate')
    expect(e.text()).toContain('1 fără citire salvată')
    expect(e.text()).toContain('1 avertismente de verificat pe PDF')
    e.j.window.confirm.mockReturnValueOnce(false)
    await e.click(e.buton('Confirmă buletinele curate (2)'))
    expect(e.j.window.confirm.mock.calls[0][0]).toContain('PA-UT 401')
    expect(e.j.window.confirm.mock.calls[0][0]).toContain('PA-UT 403')
    expect(e.j.window.confirm.mock.calls[0][0]).not.toContain('404')
    expect(confirmari()).toEqual([])   // „nu” = nimic trimis
    await e.click(e.buton('Confirmă buletinele curate (2)'))
    expect(confirmari()).toEqual([
      { p_id: 1, p_versiune: 1, p_randuri: [P_RAND('T12S126')] },
      { p_id: 3, p_versiune: 1, p_randuri: [P_RAND('T12S127')] },
    ])
    expect(e.text()).toContain('Confirmate 2 din 2.')
  })

  it('paritate cu ecranul individual (L19): aceeași ciornă → aceleași argumente pentru fn_sud_buletin_confirma', async () => {
    const e1 = await monteaza({ tabele: TABELE_LOT, rpc: { fn_sud_buletin_confirma: { data: 1, error: null } } })
    await e1.click(e1.randBuletin('403'))
    await e1.click(e1.buton('Confirmă 1 rânduri'))
    const individual = confirmari()[0]
    curata.pop()()
    const e2 = await monteaza({ tabele: t => { const x = TABELE_LOT(t); x.sud_citiri = x.sud_citiri.filter(c => c.buletin_id === 3); return x }, rpc: { fn_sud_buletin_confirma: { data: 1, error: null } } })
    await e2.click(e2.buton('Confirmă buletinele curate (1)'))
    expect(confirmari()).toEqual([individual])
  })

  it('conflict de versiune la primul → oprire: al doilea nu se trimite, lista se recitește', async () => {
    const e = await monteaza({ tabele: TABELE_LOT, rpc: { fn_sud_buletin_confirma: { data: null, error: { code: '40001', message: 'versiune' }, status: 409 } } })
    const inainte = st.cereri.filter(t => t === 'sud_buletine').length
    await e.click(e.buton('Confirmă buletinele curate (2)'))
    expect(confirmari().map(a => a.p_id)).toEqual([1])
    expect(e.text()).toContain('Confirmate 0 din 2.')
    expect(e.text()).toContain('M-am oprit la PA-UT 401')
    expect(st.cereri.filter(t => t === 'sud_buletine').length).toBeGreaterThan(inainte)
  })

  it('buletinul s-a schimbat după afișare (altă versiune) → nimic trimis pentru el', async () => {
    const e = await monteaza({ tabele: TABELE_LOT, rpc: { fn_sud_buletin_confirma: { data: 1, error: null } } })
    st.tabele.sud_buletine.find(b => b.id === 1).versiune = 2
    await e.click(e.buton('Confirmă buletinele curate (2)'))
    expect(confirmari()).toEqual([])
    expect(e.text()).toContain('s-a schimbat între timp')
  })

  it('contextul verificărilor necitit (pachetele) → nimic eligibil, fără buton', async () => {
    const e = await monteaza({ tabele: TABELE_LOT, erori: { executie_pachete_lansare: { code: 'XX000', message: 'timeout' } } })
    expect(e.text()).toContain('Verificările nu s-au putut face complet')
    expect(e.buton('Confirmă buletinele curate')).toBeUndefined()
  })

  it('fără dreptul de confirmare → panoul nu apare; cu dreptul dar fără ciorne curate → fără buton', async () => {
    const e = await monteaza({ tabele: TABELE_LOT, scriere: false, buletine: false })
    expect(e.text()).not.toContain('Ciorne pe tronsonul')
    expect(e.buton('Confirmă buletinele curate')).toBeUndefined()
    curata.pop()()
    const e2 = await monteaza()
    expect(e2.text()).toContain('Ciorne pe tronsonul T12: 1')
    expect(e2.buton('Confirmă buletinele curate')).toBeUndefined()
  })

  it('r1 P1: o citire AI nouă apare cât se confirmă primul → acela e semnalat „verifică-l”, lotul se oprește, al doilea nu pleacă', async () => {
    const server = args => {   // serverul: confirmă (stare + versiune); între timp alt utilizator salvează o citire nouă a buletinului 1
      const b = st.tabele.sud_buletine.find(x => x.id === args.p_id)
      if (b.versiune !== args.p_versiune || b.stare !== 'ciorna') return { data: null, error: { code: '40001', message: 'versiune' }, status: 409 }
      Object.assign(b, { stare: 'confirmat', versiune: b.versiune + 1 })
      if (args.p_id === 1) st.tabele.sud_citiri.push(CIT(20, 'principal', SALVAT('T12S125')))
      return { data: args.p_randuri.length, error: null }
    }
    const e = await monteaza({ tabele: TABELE_LOT, rpc: { fn_sud_buletin_confirma: server } })
    await e.click(e.buton('Confirmă buletinele curate (2)'))
    expect(confirmari().map(a => a.p_id)).toEqual([1])
    expect(e.text()).toContain('Confirmate 1 din 2.')
    expect(e.text()).toContain('ATENȚIE: PA-UT 401 a fost confirmat')
  })

  it('r2 P1: ultima ciornă confirmată + sursă schimbată → după recitire (0 ciorne) avertismentul „verifică-l” rămâne pe ecran', async () => {
    const server = args => {
      const b = st.tabele.sud_buletine.find(x => x.id === args.p_id)
      Object.assign(b, { stare: 'confirmat', versiune: b.versiune + 1 })
      st.tabele.sud_citiri.push(CIT(20, 'principal', SALVAT('T12S125')))
      return { data: args.p_randuri.length, error: null }
    }
    const e = await monteaza({ tabele: t => { const x = TABELE_LOT(t); x.sud_buletine = x.sud_buletine.filter(b => b.id <= 2); return x }, rpc: { fn_sud_buletin_confirma: server } })
    await e.click(e.buton('Confirmă buletinele curate (1)'))
    expect(confirmari().map(a => a.p_id)).toEqual([1])
    expect(st.tabele.sud_buletine.some(b => b.stare === 'ciorna')).toBe(false)
    expect(e.text()).toContain('ATENȚIE: PA-UT 401 a fost confirmat')
    expect(e.text()).not.toContain('Se verifică ciornele')
    expect(e.buton('Confirmă buletinele curate')).toBeUndefined()
  })

  it('r3 P1: confirmat, verificarea de după pică ȘI recitirea listei pică → avertismentul cu buletinul rămâne lângă eroarea de încărcare', async () => {
    const server = args => {
      const b = st.tabele.sud_buletine.find(x => x.id === args.p_id)
      Object.assign(b, { stare: 'confirmat', versiune: b.versiune + 1 })
      st.erori.sud_suduri_eliminate = { code: 'XX000', message: 'timeout' }   // de acum citirile pică: verificarea de după și lista
      return { data: args.p_randuri.length, error: null }
    }
    const e = await monteaza({ tabele: TABELE_LOT, rpc: { fn_sud_buletin_confirma: server } })
    await e.click(e.buton('Confirmă buletinele curate (2)'))
    expect(confirmari().map(a => a.p_id)).toEqual([1])
    expect(e.text()).toContain('Nu s-au putut citi buletinele')
    expect(e.text()).toContain('ATENȚIE: PA-UT 401 a fost confirmat, dar verificarea de după nu s-a putut face')
    expect(e.text()).not.toContain('Ciorne pe tronsonul')   // panoul lotului a dispărut odată cu lista; rezultatul a rămas
    await e.click(e.d.querySelector('button[aria-label="Închide rezultatul confirmării în lot"]'))
    expect(e.text()).not.toContain('ATENȚIE')
  })

  it('același server, fără schimbări concurente → ambele confirmate (verificarea de după nu dă alarme false)', async () => {
    const server = args => {
      const b = st.tabele.sud_buletine.find(x => x.id === args.p_id)
      if (b.versiune !== args.p_versiune || b.stare !== 'ciorna') return { data: null, error: { code: '40001', message: 'versiune' }, status: 409 }
      Object.assign(b, { stare: 'confirmat', versiune: b.versiune + 1 })
      args.p_randuri.forEach((r, i) => st.tabele.sud_buletin_randuri.push({ id: 100 + args.p_id * 10 + i, buletin_id: args.p_id, ordine: i + 1, cod_raw: r.cod_raw, stare_cod: 'ok', motiv_cod: null,
        cheie: r.cod_raw, tronson_nr: 12, nr: Number(r.cod_raw.slice(4)), sufix: '', refacuta: false, rezultat: r.rezultat, data_inspectie: r.data_inspectie }))
      return { data: args.p_randuri.length, error: null }
    }
    const e = await monteaza({ tabele: TABELE_LOT, rpc: { fn_sud_buletin_confirma: server } })
    await e.click(e.buton('Confirmă buletinele curate (2)'))
    expect(confirmari().map(a => a.p_id)).toEqual([1, 3])
    expect(e.text()).toContain('Confirmate 2 din 2.')
    expect(e.text()).not.toContain('ATENȚIE')
    expect(e.buton('Confirmă buletinele curate')).toBeUndefined()   // recitit: nu mai sunt ciorne curate
  })

  it('r1 P2: ecranul închis cu o confirmare în drum → răspunsul ei nu mai pornește nimic (al doilea nu pleacă)', async () => {
    let elibereaza
    const e = await monteaza({ tabele: TABELE_LOT, rpc: { fn_sud_buletin_confirma: () => new Promise(r => { elibereaza = () => r({ data: 1, error: null }) }) } })
    await e.act(async () => { e.buton('Confirmă buletinele curate (2)').click() })
    await e.asteapta()
    expect(confirmari().map(a => a.p_id)).toEqual([1])
    expect(e.d.querySelector('select[aria-label="Tronson"]').disabled).toBe(true)   // cât rulează lotul
    curata.pop()()
    elibereaza()
    for (let i = 0; i < 20; i++) await Promise.resolve()
    await new Promise(r => setTimeout(r, 20))
    expect(confirmari().map(a => a.p_id)).toEqual([1])
  })

  it('cu panoul de încărcare deschis, butonul e blocat (nimic trimis)', async () => {
    const e = await monteaza({ tabele: TABELE_LOT, rpc: { fn_sud_buletin_confirma: { data: 1, error: null } } })
    await e.click(e.buton('Încarcă buletin'))
    expect(e.buton('Confirmă buletinele curate (2)').disabled).toBe(true)
    expect(e.text()).toContain('Închide întâi panoul de încărcare.')
    expect(confirmari()).toEqual([])
  })
})
