// Teste de componentă pentru IzoCoordonateClase (Izometrie → Coordonate & clase): componenta reală montată cu react-dom în jsdom,
// cu un client Supabase FALS (tabele în memorie, RPC-uri și Storage simulate). Fără rețea, date inventate.
// jsdom nu e dependență a proiectului (ca la src/IzoBuletineNdt.test.jsx): se caută în node_modules sau în REDARI_JSDOM_DIR. Fără el, suita e SĂRITĂ VIZIBIL.
import React from 'react'
import { afterEach, describe, it, expect, vi } from 'vitest'
import { createRequire } from 'node:module'
import path from 'node:path'
import { createHash } from 'node:crypto'

const st = vi.hoisted(() => ({ tabele: {}, erori: {}, rpc: [], rpcRaspuns: {}, urcari: [], fisiere: {}, intarzieri: {} }))
vi.mock('./lib/supabase.js', () => {
  const potriveste = (r, f) => f.eq.every(([c, v]) => r[c] === v) && f.neq.every(([c, v]) => r[c] !== v)
    && (!f.in || f.in[1].includes(r[f.in[0]])) && (f.gt == null || r.id > f.gt)
  return {
    supabase: {
      from: tabel => {
        const f = { eq: [], neq: [], in: null, gt: null, lim: Infinity, single: false }
        const rezultat = () => {
          if (st.erori[tabel]) return { data: null, error: st.erori[tabel] }
          const rows = (st.tabele[tabel] || []).filter(r => potriveste(r, f)).sort((a, b) => a.id - b.id).slice(0, Math.min(f.lim, 1000)).map(r => ({ ...r }))
          if (f.single) return { data: rows[0] || null, error: null }
          return { data: rows, error: null }
        }
        const q = {
          select: () => q, order: () => q,
          eq: (c, v) => { f.eq.push([c, v]); return q },
          neq: (c, v) => { f.neq.push([c, v]); return q },
          in: (c, v) => { f.in = [c, v]; return q },
          gt: (_c, v) => { f.gt = v; return q },
          limit: n => { f.lim = n; return q },
          maybeSingle: () => { f.single = true; return q },
          then: (res, rej) => {
            // întârzierea unei citiri (promisiune dată de test) — pentru gărzile de generație (L24)
            const t = f.eq.find(([c]) => c === 'tronson_id')
            const p = st.intarzieri[`${tabel}:${t?.[1]}`]
            return (p ? p.then(() => rezultat()) : Promise.resolve(rezultat())).then(res, rej)
          },
        }
        return q
      },
      rpc: (nume, args) => {
        st.rpc.push([nume, args])
        const r = st.rpcRaspuns[nume]
        return Promise.resolve(typeof r === 'function' ? r(args) : r).then(v => ({ status: 200, ...(v ?? { data: null, error: null }) }))
      },
      storage: {
        from: bucket => ({
          upload: async (p, blob, o) => { const text = await blob.text(); st.urcari.push([bucket, p, o, text]); st.fisiere[p] = text; return { data: { path: p }, error: null } },
          download: async p => (p in st.fisiere ? { data: new Blob([st.fisiere[p]]), error: null } : { data: null, error: { message: 'Object not found' } }),
        }),
      },
    },
  }
})
import IzoCoordonateClase from './IzoCoordonateClase.jsx'

let JSDOM = null
const surse = [import.meta.url, process.env.REDARI_JSDOM_DIR && path.join(process.env.REDARI_JSDOM_DIR, 'package.json')].filter(Boolean)
for (const s of surse) { try { JSDOM = createRequire(s)('jsdom').JSDOM; break } catch { /* următoarea sursă */ } }
const MOTIV_SARIT = 'SĂRIT: lipsește jsdom (nu e dependență a proiectului; rulează cu REDARI_JSDOM_DIR=<dir cu jsdom instalat>)'
if (!JSDOM) console.warn(`[IzoCoordonateClase.test] ${MOTIV_SARIT}`)
const dom = JSDOM ? describe : describe.skip
const numeDom = t => (JSDOM ? t : `${t} — ${MOTIV_SARIT}`)

// date inventate: proiectul 1, tronsonul 50 = T10 (și 51 = T11), un pachet cu cinci țevi de 12 m (S1, S2, S3, SA4, S5)
const TRONSOANE = [{ id: 50, proiect_id: 1, cod: 'T10' }, { id: 51, proiect_id: 1, cod: 'T11' }]
const INC = (id, o = {}) => ({ id, proiect_id: 1, tronson_id: 50, fisier_path: `1/50/coord-0f8fad5b-d9cb-469f-a165-70867728950${id}.txt`, fisier_nume: `c${id}.txt`,
  fisier_sha256: String(id).repeat(64).slice(0, 64), nr_randuri: 2, rezumat: null, stare: 'confirmat', versiune: 2, incarcat_de: 'u1', incarcat_la: '2026-11-30T10:00:00Z',
  confirmat_de: 'u1', confirmat_la: '2026-11-30T11:00:00Z', anulat_de: null, anulat_la: null, anulat_motiv: null, ...o })
const COORD = (id, incarcare_id, linie, cheie, x, stare = 'activ', o = {}) => ({ id, incarcare_id, proiect_id: 1, tronson_id: 50, linie, cod_raw: cheie, cod: cheie, cheie, cod_corectat: false, x, y: 2000, z: 50, stare, ...o })
const TABELE = () => ({
  sud_coordonate_incarcari: [INC(9)],
  sud_coordonate: [COORD(1, 9, 1, 'T10S1', 1000), COORD(2, 9, 2, 'T10S1#SA', 1500)],
  sud_clase_surse: [], sud_clase_interval: [], sud_suduri_eliminate: [],
  profiles: [{ id: 'u1', name: 'POPESCU ION' }],
  executie_pachete_lansare: [{ id: 7, tronson_id: 50, cod_document_full: 'P-1', revizie: 0, km_start_m: 0 }],
  executie_tevi: ['T10S1', 'T10S2', 'T10S3', 'T10SA4', 'T10S5'].map((c, i) => ({ id: 101 + i, pachet_id: 7, poz_in_pachet: i + 1, tip_rand: 'teava', lungime_m: 12, sudura_cod: c, poz_km_m: 12 * (i + 1) })),
})

const curata = []
afterEach(() => { while (curata.length) curata.pop()() })

async function monteaza({ scriere = true, clase = null, rpc = {}, tabele = null, erori = {}, intarzieri = {}, fisiere = {}, onGarda } = {}) {
  st.tabele = tabele ? tabele(TABELE()) : TABELE(); st.rpc = []; st.urcari = []; st.fisiere = { ...fisiere }; st.erori = erori; st.intarzieri = intarzieri
  st.rpcRaspuns = {
    fn_sud_drept: { data: scriere, error: null },
    // azi funcția claselor lipsește (migrarea propusă nu e scrisă): rezerva = 'scriere'
    fn_sud_drept_clase: clase === null ? { data: null, error: { code: 'PGRST202', message: 'Could not find the function public.fn_sud_drept_clase' }, status: 404 } : { data: clase, error: null },
    ...rpc,
  }
  const j = new JSDOM('<!doctype html><div id="r"></div>', { url: 'https://erp.invalid/' })
  const vechi = { window: globalThis.window, document: globalThis.document }
  Object.assign(globalThis, { window: j.window, document: j.window.document })
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  const { createRoot } = await import('react-dom/client')
  const { act } = await import('react')
  const root = createRoot(j.window.document.getElementById('r'))
  const asteapta = async () => { await act(async () => { for (let i = 0; i < 80; i++) await Promise.resolve() }); await act(async () => { await new Promise(r => setTimeout(r, 5)) }) }
  await act(async () => { root.render(<IzoCoordonateClase proiectId={1} tronsoane={TRONSOANE} initialTronsonId={50} onGarda={onGarda} />) })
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
  const camp = eticheta => d.querySelector(`[aria-label="${eticheta}"]`)
  const randCu = t => [...d.querySelectorAll('tbody tr')].find(tr => tr.textContent.includes(t))
  return { d, j, text, buton, click, scrie, camp, randCu, asteapta, act }
}
const amanat = () => { let rezolva; const p = new Promise(r => { rezolva = r }); return { p, rezolva } }
const UUID = '[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}'
const sha = s => createHash('sha256').update(Buffer.from(s, 'utf8')).digest('hex')

dom(numeDom('IzoCoordonateClase — citire și drepturi'), () => {
  it('fără drept: lista încărcărilor și pozițiile active (cod „T10 SA1”), fără butoane, cu „doar MP / owner”', async () => {
    const e = await monteaza({ scriere: false })
    expect(e.randCu('c9.txt').textContent).toContain('confirmat')
    expect(e.randCu('c9.txt').textContent).toContain('POPESCU ION')
    expect(e.text()).toContain('T10 SA1')
    expect(e.text()).toContain('2 poziții active')
    // sudurile din pachete fără coordonate: S2, S3, SA4, S5 (S1 are poziție; SA1 nu e în pachete)
    expect(e.text()).toContain('4 suduri din pachete fără coordonate')
    expect(e.buton('Încărcare nouă')).toBeUndefined()
    expect(e.buton('Introdu clasele')).toBeUndefined()
    expect(e.text()).toContain('Doar citire: coordonatele le încarcă doar managerul de proiect sau owner-ul.')
    expect(e.text()).toContain('Doar citire: clasele le introduce managerul de proiect sau owner-ul.')
    expect(st.rpc).toEqual(expect.arrayContaining([['fn_sud_drept', { p_proiect: 1, p_nivel: 'scriere' }], ['fn_sud_drept_clase', { p_proiect: 1 }]]))
    expect(st.rpc.filter(([n]) => !n.startsWith('fn_sud_drept'))).toEqual([])
  })
  it('dreptul care nu se poate verifica = eroare afișată, nu „n-ai drept” (L18)', async () => {
    const e = await monteaza({ rpc: { fn_sud_drept: { data: null, error: { message: 'Failed to fetch' } } } })
    expect(e.text()).toContain('Dreptul nu s-a putut verifica')
    expect(e.buton('Încărcare nouă')).toBeUndefined()
  })
  it('după migrarea propusă: responsabilul CTC (fără scriere) introduce clase, dar nu coordonate', async () => {
    const e = await monteaza({ scriere: false, clase: true })
    expect(e.buton('Încărcare nouă')).toBeUndefined()
    expect(e.buton('Introdu clasele')).toBeTruthy()
  })
  it('o citire eșuată = eroare vizibilă, nu listă goală (L18)', async () => {
    const e = await monteaza({ erori: { sud_coordonate: { message: 'permission denied' } } })
    expect(e.text()).toContain('Nu s-au putut citi coordonatele / clasele: permission denied')
    expect(e.text()).not.toContain('Nicio poziție confirmată')
  })
  it('L24: răspunsul întârziat al tronsonului vechi nu suprascrie tronsonul nou', async () => {
    // întârzierea pe o citire cu rezultat GOL (sudurile eliminate): paginarea nu mai cheamă `viu()` după ea, deci doar garda dinaintea lui setDate protejează
    const lent = amanat()
    const e = await monteaza({ intarzieri: { 'sud_suduri_eliminate:50': lent.p }, tabele: t => ({ ...t, sud_coordonate_incarcari: [INC(9), INC(8, { tronson_id: 51, fisier_nume: 'pe-T11.txt' })] }) })
    expect(e.text()).toContain('Se încarcă')
    await e.scrie(e.camp('Tronson'), '51')
    expect(e.text()).toContain('pe-T11.txt')
    lent.rezolva()
    await e.asteapta()
    expect(e.text()).toContain('pe-T11.txt')
    expect(e.text()).not.toContain('c9.txt')
  })
})

dom(numeDom('IzoCoordonateClase — încărcare nouă: verificări → ciornă'), () => {
  const LIPIT = ['T10S1 1000.000 2000.000 50.000', 'T10S2 1012.000 2000.000 50.000', 'T10S3 1030.000 2000.000 50.000', 'T10S?4 1042.000 2000.000 50.000', 'T11S1 1 2 3'].join('\n')
  it('rândurile cu probleme se decid de om; avertismentele cer bifa; se trimit EXACT rândurile rezolvate', async () => {
    let id = 30
    const e = await monteaza({ rpc: { fn_sud_coord_incarca: a => { st.tabele.sud_coordonate_incarcari.push(INC(id, { stare: 'ciorna', versiune: 1, fisier_path: a.p_fisier_path, fisier_sha256: a.p_sha256, nr_randuri: a.p_randuri.length, confirmat_de: null, confirmat_la: null })); return { data: id, error: null } } } })
    await e.click(e.buton('Încărcare nouă'))
    await e.scrie(e.camp('Coordonate lipite'), LIPIT)
    await e.click(e.buton('Verifică textul lipit'))
    // de decis: linia 4 (cod nesigur, propunere SA4) și linia 5 (alt tronson); salvarea e blocată
    expect(e.randCu('T10S?4').textContent).toContain('propunere: T10 SA4')
    expect(e.randCu('T11S1').textContent).toContain('alt tronson')
    expect(e.buton('Salvează ca ciornă').disabled).toBe(true)
    // verificările §16: abaterea S2–S3 (18 m față de 12 m), sudurile din pachete fără coordonate
    expect(e.text()).toContain('1 abateri')
    expect(e.text()).toContain('T10S2 – T10S3')
    expect(e.text()).toContain('T10S5')
    await e.click(e.buton('acceptă T10 SA4'))
    await e.click([...e.randCu('T11S1').querySelectorAll('button')].find(b => b.textContent.includes('scot rândul')))
    // avertismentele (abaterea, S5 fără coordonate) cer bifa
    expect(e.buton('Salvează ca ciornă').disabled).toBe(true)
    await e.click(e.camp('Am văzut avertismentele'))
    expect(e.buton('Salvează ca ciornă (4 rânduri)').disabled).toBe(false)
    await e.click(e.buton('Salvează ca ciornă'))
    expect(st.urcari).toHaveLength(1)
    const [bucket, cale, opt, continut] = st.urcari[0]
    expect(bucket).toBe('izo-sud-doc')
    expect(cale).toMatch(new RegExp(`^1/50/coord-${UUID}\\.txt$`))
    expect(opt).toMatchObject({ upsert: false, contentType: 'text/plain' })
    expect(continut).toBe(LIPIT)
    const apel = st.rpc.find(([n]) => n === 'fn_sud_coord_incarca')[1]
    expect(apel).toMatchObject({ p_tronson: 50, p_fisier_path: cale, p_sha256: sha(LIPIT) })
    expect(apel.p_randuri).toEqual([
      { linie: 1, cod_raw: 'T10S1', cod: 'T10S1', x: 1000, y: 2000, z: 50 },
      { linie: 2, cod_raw: 'T10S2', cod: 'T10S2', x: 1012, y: 2000, z: 50 },
      { linie: 3, cod_raw: 'T10S3', cod: 'T10S3', x: 1030, y: 2000, z: 50 },
      { linie: 4, cod_raw: 'T10S?4', cod: 'T10S4#SA', x: 1042, y: 2000, z: 50 },
    ])
    expect(apel.p_rezumat).toMatchObject({ format: 'pr4-coord-v1', sursa: 'lipire', randuri_fisier: 5, trimise: 4 })
    expect(apel.p_rezumat.excluse).toEqual([{ linie: 5, cod_raw: 'T11S1', motiv: 'tronson_11', auto: false }])
    // ciorna se deschide pentru confirmare
    expect(e.text()).toContain('Încărcarea #30')
  })
  it('cât se salvează (RPC ținut): deciziile și acțiunile de pe rânduri sunt blocate, se trimite exact ce se vedea (Jak PR4 r1 P2)', async () => {
    const tinut = amanat()
    const e = await monteaza({ rpc: { fn_sud_coord_incarca: a => tinut.p.then(() => {
      st.tabele.sud_coordonate_incarcari.push(INC(30, { stare: 'ciorna', versiune: 1, fisier_path: a.p_fisier_path, fisier_sha256: a.p_sha256, nr_randuri: a.p_randuri.length, confirmat_de: null, confirmat_la: null }))
      return { data: 30, error: null }
    }) } })
    await e.click(e.buton('Încărcare nouă'))
    await e.scrie(e.camp('Coordonate lipite'), LIPIT)
    await e.click(e.buton('Verifică textul lipit'))
    await e.click(e.buton('acceptă T10 SA4'))
    await e.click([...e.randCu('T11S1').querySelectorAll('button')].find(b => b.textContent.includes('scot rândul')))
    await e.click(e.camp('Am văzut avertismentele'))
    const rezumatVazut = e.text().match(/De trimis: \d+ · scoase: \d+ · nerezolvate: \d+/)[0]
    expect(rezumatVazut).toBe('De trimis: 4 · scoase: 1 · nerezolvate: 0')
    const codVazut = e.camp('Cod linia 4').value
    await e.click(e.buton('Salvează ca ciornă (4 rânduri)'))
    // salvarea a pornit (fișierul e urcat, RPC-ul așteaptă): totul ce schimbă trimiterea e dezactivat
    expect(st.urcari).toHaveLength(1)
    expect(e.buton('Se salvează').disabled).toBe(true)
    const rand4 = e.randCu('T10S?4')
    for (const b of rand4.querySelectorAll('button')) expect(b.disabled).toBe(true)
    for (const b of e.randCu('T11S1').querySelectorAll('button')) expect(b.disabled).toBe(true)
    expect(e.camp('Cod linia 4').disabled).toBe(true)
    expect(e.buton('Acceptă propunerile fără conflict').disabled).toBe(true)
    expect(e.buton('Scoate ilizibilele').disabled).toBe(true)
    expect(e.camp('Am văzut avertismentele').disabled).toBe(true)
    expect(e.camp('Coordonate lipite').disabled).toBe(true)
    expect(e.camp('Fișier coordonate').disabled).toBe(true)
    // încercările (și pe câmpul de cod, unde evenimentul ajunge oricum) nu schimbă nimic
    await e.click([...rand4.querySelectorAll('button')].find(b => b.textContent.includes('scot rândul')))
    await e.click([...e.randCu('T11S1').querySelectorAll('button')].find(b => b.textContent.includes('păstrez') || b.textContent.includes('scot rândul')))
    await e.scrie(e.camp('Cod linia 4'), 'T10S9')
    await e.click(e.buton('Scoate ilizibilele'))
    expect(e.camp('Cod linia 4').value).toBe(codVazut)
    expect(e.text()).toContain(rezumatVazut)
    expect(e.camp('Am văzut avertismentele').checked).toBe(true)
    tinut.rezolva()
    await e.asteapta()
    const apeluri = st.rpc.filter(([n]) => n === 'fn_sud_coord_incarca')
    expect(apeluri).toHaveLength(1)
    expect(apeluri[0][1].p_randuri.map(r => [r.linie, r.cod])).toEqual([[1, 'T10S1'], [2, 'T10S2'], [3, 'T10S3'], [4, 'T10S4#SA']])
    expect(apeluri[0][1].p_rezumat.excluse).toEqual([{ linie: 5, cod_raw: 'T11S1', motiv: 'tronson_11', auto: false }])
    expect(e.text()).toContain('Încărcarea #30')
  })
  it('un al doilea click pe salvare în același tic nu pornește a doua trimitere, iar o decizie din același tic nu intră', async () => {
    const tinut = amanat()
    const e = await monteaza({ rpc: { fn_sud_coord_incarca: () => tinut.p.then(() => ({ data: 30, error: null })) } })
    await e.click(e.buton('Încărcare nouă'))
    await e.scrie(e.camp('Coordonate lipite'), 'T10S2 1012 2000 50\nT11S1 1 2 3')
    await e.click(e.buton('Verifică textul lipit'))
    await e.click([...e.randCu('T11S1').querySelectorAll('button')].find(b => b.textContent.includes('scot rândul')))
    await e.click(e.camp('Am văzut avertismentele'))
    const salv = e.buton('Salvează ca ciornă (1 rânduri)')
    const pastrez = [...e.randCu('T11S1').querySelectorAll('button')].find(b => b.textContent.includes('păstrez'))
    // ambele click-uri înaintea oricărei randări (butoanele încă active în DOM): garda e ref-ul, nu atributul disabled
    await e.act(async () => { salv.click(); salv.click(); if (pastrez) pastrez.click() })
    await e.asteapta()
    expect(e.text()).toContain('De trimis: 1 · scoase: 1')
    tinut.rezolva()
    await e.asteapta()
    expect(st.urcari).toHaveLength(1)
    expect(st.rpc.filter(([n]) => n === 'fn_sud_coord_incarca')).toHaveLength(1)
  })
  it('garda la schimbarea vederii: fără panou pleacă liber; cu panou deschis cere confirmare (ca la NDT)', async () => {
    let garda = null
    const e = await monteaza({ onGarda: f => { garda = f } })
    const intrebari = []
    e.j.window.confirm = m => { intrebari.push(m); return false }
    expect(typeof garda).toBe('function')
    expect(garda()).toBe(true)
    expect(intrebari).toEqual([])
    await e.click(e.buton('Încărcare nouă'))
    expect(garda()).toBe(false)
    expect(intrebari).toHaveLength(1)
    expect(intrebari[0]).toMatch(/nesalvat|n-ai salvat/)
    e.j.window.confirm = () => true
    expect(garda()).toBe(true)
    await e.click(e.buton('Închide'))
    e.j.window.confirm = () => { throw new Error('nu trebuia întrebat') }
    expect(garda()).toBe(true)
    // panoul claselor = tot lucru nesalvat
    await e.click(e.buton('Introdu clasele'))
    e.j.window.confirm = () => false
    expect(garda()).toBe(false)
  })
  it('L05: răspuns pierdut la înregistrare → se recitește după amprentă și se deschide încărcarea găsită', async () => {
    const e = await monteaza({ rpc: { fn_sud_coord_incarca: a => { st.tabele.sud_coordonate_incarcari.push(INC(31, { stare: 'ciorna', versiune: 1, fisier_sha256: a.p_sha256, confirmat_de: null, confirmat_la: null })); return { data: null, error: { message: 'Failed to fetch' }, status: 0 } } } })
    await e.click(e.buton('Încărcare nouă'))
    await e.scrie(e.camp('Coordonate lipite'), 'T10S2 1012 2000 50')
    await e.click(e.buton('Verifică textul lipit'))
    await e.click(e.camp('Am văzut avertismentele'))
    await e.click(e.buton('Salvează ca ciornă'))
    expect(st.rpc.filter(([n]) => n === 'fn_sud_coord_incarca')).toHaveLength(1)
    expect(e.text()).toContain('Încărcarea #31')
  })
  it('încărcare în lucru pe tronson: butonul nou nu apare, se cere confirmarea / anularea ei', async () => {
    const e = await monteaza({ tabele: t => ({ ...t, sud_coordonate_incarcari: [INC(9), INC(12, { stare: 'ciorna', versiune: 1, confirmat_de: null, confirmat_la: null })] }) })
    expect(e.buton('Încărcare nouă')).toBeUndefined()
    expect(e.text()).toContain('Încărcarea #12 e în lucru')
  })
})

dom(numeDom('IzoCoordonateClase — confirmare și anulare'), () => {
  const CU_CIORNA = t => ({ ...t,
    sud_coordonate_incarcari: [INC(9), INC(12, { stare: 'ciorna', versiune: 1, confirmat_de: null, confirmat_la: null, nr_randuri: 2 })],
    sud_coordonate: [...t.sud_coordonate, COORD(20, 12, 1, 'T10S1', 1000.25, 'propus'), COORD(21, 12, 2, 'T10S2', 1012, 'propus')] })
  it('lista EXACTĂ a înlocuirilor se bifează de om și se trimite cu versiunea (CAS)', async () => {
    const e = await monteaza({ tabele: CU_CIORNA, rpc: { fn_sud_coord_confirma: { data: { active: 2, inlocuite_diferite: 1, inlocuite_identice: 0 }, error: null } } })
    await e.click(e.randCu('c12.txt'))
    expect(e.text()).toContain('1 suduri primesc prima poziție')
    expect(e.randCu('(#9)').textContent).toContain('T10S1')
    expect(e.buton('Confirmă coordonatele').disabled).toBe(true)
    await e.click(e.camp('Confirm înlocuirile'))
    await e.click(e.buton('Confirmă coordonatele'))
    expect(st.rpc.find(([n]) => n === 'fn_sud_coord_confirma')[1]).toEqual({ p_incarcare: 12, p_versiune: 1, p_inlocuiri: ['T10S1'] })
    expect(e.text()).toContain('Încărcarea #12 e confirmată: 2 poziții active, 1 înlocuite cu alte valori')
  })
  it('40001 (alte înlocuiri pe server) = mesaj + recitire, nimic pierdut', async () => {
    // între timp altă încărcare a schimbat poziția activă a lui S1 (serverul refuză cu 40001)
    const e = await monteaza({ tabele: CU_CIORNA, rpc: { fn_sud_coord_confirma: () => {
      st.tabele.sud_coordonate.find(c => c.id === 1).x = 999
      return { data: null, error: { code: '40001', message: 'sud: inlocuirile confirmate nu sunt cele de pe server (1 pozitii diferite de cele active); reincarca' } }
    } } })
    await e.click(e.randCu('c12.txt'))
    await e.click(e.camp('Confirm înlocuirile'))
    const citiriInainte = st.rpc.length
    await e.click(e.buton('Confirmă coordonatele'))
    expect(e.text()).toContain('Datele s-au schimbat între timp')
    expect(st.rpc.length).toBe(citiriInainte + 1)
    expect(e.text()).toContain('Încărcarea #12')   // panoul rămâne deschis, recitit
    // lista recitită arată noua valoare activă, iar bifa (dată pe lista veche) s-a șters: confirmarea cere din nou omul
    expect(e.randCu('(#9)').textContent).toContain('999,000')
    expect(e.camp('Confirm înlocuirile').checked).toBe(false)
    expect(e.buton('Confirmă coordonatele').disabled).toBe(true)
  })
  it('anularea unei încărcări confirmate afișează lista „fara_pozitie”', async () => {
    const e = await monteaza({ rpc: { fn_sud_coord_anuleaza: a => {
      const inc = st.tabele.sud_coordonate_incarcari.find(i => i.id === a.p_incarcare)
      Object.assign(inc, { stare: 'anulat', anulat_de: 'u1', anulat_la: '2026-12-01T10:00:00Z', anulat_motiv: a.p_motiv, versiune: inc.versiune + 1 })
      for (const c of st.tabele.sud_coordonate) if (c.incarcare_id === a.p_incarcare) c.stare = 'anulat'
      return { data: { anulate: 2, fara_pozitie: ['T10S1', 'T10S1#SA'] }, error: null }
    } } })
    await e.click(e.randCu('c9.txt'))
    await e.click(e.buton('Anulează încărcarea'))
    expect(e.text()).toContain('Motivul anulării e obligatoriu')
    expect(st.rpc.some(([n]) => n === 'fn_sud_coord_anuleaza')).toBe(false)
    await e.scrie(e.camp('Motivul anulării'), 'fișier greșit')
    await e.click(e.buton('Anulează încărcarea'))
    expect(st.rpc.find(([n]) => n === 'fn_sud_coord_anuleaza')[1]).toEqual({ p_incarcare: 9, p_versiune: 2, p_motiv: 'fișier greșit' })
    expect(e.text()).toContain('Suduri rămase fără poziție după anulare: T10S1, T10 SA1')
    expect(e.text()).toContain('0 poziții active')
  })
})

dom(numeDom('IzoCoordonateClase — clasele de locație (fără AI)'), () => {
  it('tabel lipit → validare → fișierul sursei → încărcare → confirmare cu versiunea citită de pe server', async () => {
    const e = await monteaza({ rpc: {
      fn_sud_clase_incarca: a => { st.tabele.sud_clase_surse.push({ id: 5, proiect_id: 1, tronson_id: 50, fisier_path: a.p_fisier_path, fisier_nume: a.p_fisier_nume, fisier_sha256: a.p_sha256, stare: 'ciorna', versiune: 1, incarcat_de: 'u1', incarcat_la: '2026-12-01T10:00:00Z' }); return { data: 5, error: null } },
      fn_sud_clase_confirma: { data: 2, error: null },
    } })
    await e.click(e.buton('Introdu clasele'))
    await e.scrie(e.camp('Tabel clase lipit'), 'De la\tPână la\tClasa\n0+000\t0+030\t1b\n0+030\t0+040\t3\n')
    await e.click(e.buton('Preia tabelul lipit'))
    expect(e.text()).toContain('Rânduri sărite ca antet: l. 1')
    // acoperirea: S1 (12 m) și S2 (24 m) în 1B [0, 30], S3 (36 m) în 3 [30, 40]; SA4 (48) și S5 (60) fără clasă
    expect(e.text()).toContain('Sudurile tronsonului după POZ KM: 3 cu clasă')
    expect(e.text()).toContain('Fără clasă (2): T10 SA4 @ 0+048, T10S5 @ 0+060')
    await e.click(e.buton('Confirmă 2 intervale'))
    const [bucket, cale, , continut] = st.urcari[0]
    expect(bucket).toBe('izo-sud-doc')
    expect(cale).toMatch(new RegExp(`^1/50/clase-${UUID}\\.txt$`))
    expect(continut).toBe('# clase de locatie - tronson T10 (id 50)\n# km_de\tkm_pana\tclasa\n0+000\t0+030\t1B\n0+030\t0+040\t3\n')
    expect(st.rpc.find(([n]) => n === 'fn_sud_clase_incarca')[1]).toEqual({ p_tronson: 50, p_fisier_path: cale, p_fisier_nume: 'clase_T10.txt', p_sha256: sha(continut), p_citire: null })
    expect(st.rpc.find(([n]) => n === 'fn_sud_clase_confirma')[1]).toEqual({ p_sursa: 5, p_versiune: 1, p_intervale: [{ km_de: 0, km_pana: 30, clasa: '1B' }, { km_de: 30, km_pana: 40, clasa: '3' }] })
    expect(e.text()).toContain('Clasele de pe T10 sunt confirmate (2 intervale).')
  })
  it('suprapunerile se văd ÎNAINTE de trimitere; butonul rămâne blocat', async () => {
    const e = await monteaza()
    await e.click(e.buton('Introdu clasele'))
    await e.scrie(e.camp('De la 1'), '0'); await e.scrie(e.camp('Până la 1'), '100'); await e.scrie(e.camp('Clasa 1'), '1')
    await e.scrie(e.camp('De la 2'), '50'); await e.scrie(e.camp('Până la 2'), '150'); await e.scrie(e.camp('Clasa 2'), '2')
    expect(e.text()).toContain('Intervale care se suprapun (serverul le refuză): 1 și 2')
    expect(e.buton('Confirmă').disabled).toBe(true)
    await e.scrie(e.camp('De la 2'), '1.250')
    expect(e.text()).toContain('ambiguu')
  })
  it('o ciornă rămasă neconfirmată se recitește din fișierul ei și se confirmă cu aceleași intervale', async () => {
    const cale = '1/50/clase-0f8fad5b-d9cb-469f-a165-708677289501.txt'
    const sursa = { id: 6, proiect_id: 1, tronson_id: 50, fisier_path: cale, fisier_nume: 'clase_T10.txt', fisier_sha256: 'b'.repeat(64), stare: 'ciorna', versiune: 1, incarcat_de: 'u1', incarcat_la: '2026-12-01T10:00:00Z' }
    const e = await monteaza({ tabele: t => ({ ...t, sud_clase_surse: [sursa] }), rpc: { fn_sud_clase_confirma: { data: 1, error: null } },
      fisiere: { [cale]: '# clase de locatie - tronson T10 (id 50)\n# km_de\tkm_pana\tclasa\n0+000\t1+000\t2\n' } })
    expect(e.text()).toContain('Sursa #6 e ciornă')
    expect(e.buton('Introdu clasele')).toBeUndefined()
    await e.click(e.buton('Confirmă 1 intervale'))
    expect(st.urcari).toEqual([])
    expect(st.rpc.some(([n]) => n === 'fn_sud_clase_incarca')).toBe(false)
    expect(st.rpc.find(([n]) => n === 'fn_sud_clase_confirma')[1]).toEqual({ p_sursa: 6, p_versiune: 1, p_intervale: [{ km_de: 0, km_pana: 1000, clasa: '2' }] })
  })
  it('ciorna al cărei fișier nu se poate citi: eroare vizibilă, confirmarea blocată (doar anulare)', async () => {
    const sursa = { id: 6, proiect_id: 1, tronson_id: 50, fisier_path: '1/50/clase-lipsa.txt', fisier_nume: 'clase_T10.txt', fisier_sha256: 'b'.repeat(64), stare: 'ciorna', versiune: 1, incarcat_de: 'u1', incarcat_la: '2026-12-01T10:00:00Z' }
    const e = await monteaza({ tabele: t => ({ ...t, sud_clase_surse: [sursa] }) })
    expect(e.text()).toContain('Fișierul sursei nu s-a putut citi: Object not found')
    expect(e.buton('Confirmă').disabled).toBe(true)
    expect(e.buton('Anulează clasele')).toBeTruthy()
  })
  it('anularea claselor cere motiv și trimite versiunea', async () => {
    const e = await monteaza({ tabele: t => ({ ...t,
      sud_clase_surse: [{ id: 6, proiect_id: 1, tronson_id: 50, fisier_path: 'x', fisier_nume: 'clase_T10.txt', fisier_sha256: 'b'.repeat(64), stare: 'confirmat', versiune: 2, incarcat_de: 'u1', incarcat_la: '2026-12-01T10:00:00Z', confirmat_de: 'u1', confirmat_la: '2026-12-01T10:05:00Z' }],
      sud_clase_interval: [{ id: 1, sursa_id: 6, proiect_id: 1, tronson_id: 50, ordine: 1, km_de: 0, km_pana: 1000, clasa: '2', anulat: false }] }),
      rpc: { fn_sud_clase_anuleaza: { data: null, error: null } } })
    expect(e.randCu('1+000').textContent).toContain('2')
    await e.scrie(e.camp('Motivul anulării claselor'), 'schemă nouă')
    await e.click(e.buton('Anulează clasele'))
    expect(st.rpc.find(([n]) => n === 'fn_sud_clase_anuleaza')[1]).toEqual({ p_sursa: 6, p_versiune: 2, p_motiv: 'schemă nouă' })
  })
})
