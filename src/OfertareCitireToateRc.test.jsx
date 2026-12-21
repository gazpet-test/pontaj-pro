// „Citește toate răspunsurile autorității” (21.12.2026) — ecranul real (hook + buton + panou) pe un client Supabase FALS:
// poarta, confirmarea cu lista și costul, ordinea apelurilor edge, sărirea celor citite, continuarea după eroare, „Oprește”,
// închiderea fișei în timpul rulării, blocarea cât rulează o citire per document. jsdom nu e dependență a proiectului:
// fără el suita e SĂRITĂ VIZIBIL (rulează cu REDARI_JSDOM_DIR=<dir cu jsdom instalat>).
import React from 'react'
import { afterEach, describe, it, expect, vi } from 'vitest'
import { createRequire } from 'node:module'
import path from 'node:path'

const st = vi.hoisted(() => ({ stari: [], tabele: {}, cereri: [], raspuns: {}, amana: {}, eroareRpc: null }))
vi.mock('./lib/supabase.js', () => ({ supabase: clientFals(st) }))
import { useCitireToateRc, ButonCitireToateRc, PanouCitireToateRc } from './OfertareCitireToateRc.jsx'

function clientFals(s) {
  return {
    rpc: (fn, args) => { s.cereri.push({ rpc: fn, args })
      return Promise.resolve(s.eroareRpc ? { data: null, error: { message: s.eroareRpc } } : { data: typeof s.stari === 'function' ? s.stari(args) : s.stari, error: null }) },
    functions: { invoke: (fn, o) => {
      const id = o?.body?.doc_id ?? o?.body?.document_id
      s.cereri.push({ invoke: fn, id })
      if (s.amana[`${fn}:${id}`]) return s.amana[`${fn}:${id}`]()
      const r = s.raspuns[`${fn}:${id}`]
      if (r) return Promise.resolve(r)
      // implicit: citirea pe felii se termină într-o rundă; rezumatul reușește și „scrie” citirea în tabel
      if (fn === 'ofertare-document-nou-citeste') { const rand = (s.tabele.ofertare_documente_atribuire || []).find(x => x.id === id); if (rand) { rand.status_procesare = 'procesat'; rand.citit_la = '2026-12-21T10:00:00Z' } }
      return Promise.resolve({ data: { ok: true, continua: false }, error: null })
    } },
    from: tabel => {
      const q = { filtre: [], inF: null, unic: false }
      q.select = () => q
      q.eq = (c, v) => { q.filtre.push([c, v]); return q }
      q.in = (c, v) => { q.inF = [c, v]; return q }
      q.maybeSingle = () => { q.unic = true; return q }
      q.then = (ok, ko) => {
        s.cereri.push({ tabel, filtre: q.filtre, in: q.inF })
        const rows = (s.tabele[tabel] || []).filter(r => q.filtre.every(([c, v]) => r[c] === v) && (!q.inF || q.inF[1].includes(r[q.inF[0]]))).map(r => ({ ...r }))
        return Promise.resolve({ data: q.unic ? (rows[0] ?? null) : rows, error: null }).then(ok, ko)
      }
      return q
    },
  }
}

let JSDOM = null
const surse = [import.meta.url, process.env.REDARI_JSDOM_DIR && path.join(process.env.REDARI_JSDOM_DIR, 'package.json')].filter(Boolean)
for (const x of surse) { try { JSDOM = createRequire(x)('jsdom').JSDOM; break } catch { /* următoarea sursă */ } }
const MOTIV_SARIT = 'SĂRIT: lipsește jsdom (nu e dependență a proiectului; rulează cu REDARI_JSDOM_DIR=<dir cu jsdom instalat>)'
if (!JSDOM) console.warn(`[OfertareCitireToateRc.test] ${MOTIV_SARIT}`)
const dom = JSDOM ? describe : describe.skip

const LIC = { id: 121, nr_anunt: 'CN-TEST', responsabil_id: 'resp', responsabil_setat_de: 'owner' }
const OWNER = { id: 'owner', is_owner: true }
const RC = (id, stare, zi, in_alerta = stare !== 'partial') => ({ id, nume_original: `Raspuns ${id}.pdf`, created_at: `2026-12-${zi}T08:00:00Z`, stare, in_alerta })
const DOC = (id, status_procesare, zi, o = {}) => ({ id, licitatie_id: LIC.id, nume_original: `Raspuns ${id}.pdf`, tip: 'raspuns_clarificare', fisier_path: `ofertare/121/${id}.pdf`,
  size_bytes: 200_000, status_procesare, pagini: 2, pagini_procesate: 0, created_at: `2026-12-${zi}T08:00:00Z`, citit_la: null, ...o })
// Drobeta: 4 răspunsuri necitite (unul deja citit între timp), unul citit complet (nu e în bandă), RPC-ul le dă în ordinea id-urilor
const scena = () => {
  st.stari = [RC(11, 'necitit', '15'), RC(12, 'perechi_necitite', '10'), RC(13, 'necitit', '18'), RC(14, 'necitit', '12'), RC(15, 'citit', '01', false)]
  st.tabele = { ofertare_documente_atribuire: [DOC(11, 'neprocesat', '15'), DOC(12, 'procesat', '10'), DOC(13, 'eroare', '18'), DOC(14, 'neprocesat', '12'),
    DOC(15, 'procesat', '01', { citit_la: '2026-12-02T08:00:00Z' })] }
}

let comuta = null
function Fisa({ profile }) {
  const [lic, setLic] = React.useState(LIC)
  const [arata, setArata] = React.useState(true)
  comuta = { setLic, setArata }
  return arata ? <Ecran lic={lic} profile={profile} /> : null
}
function Ecran({ lic, profile }) {
  const c = useCitireToateRc({ licitatie: lic, profile, estePlaceholder: d => !d.fisier_path, esteArhiva: d => /\.zip$/i.test(d.nume_original || '') })
  return <>
    <ButonCitireToateRc c={c} n={4} />
    <PanouCitireToateRc c={c} />
    <span id="gata">{c.gataN}</span>
    <button id="ocupat" onClick={() => c.setOcupatExtern(true)}>ocupat</button>
    {/* apelurile directe ale acțiunilor (un buton rămas activ dintr-o randare veche): gărzile din hook trebuie să țină singure */}
    <button id="direct-pregateste" onClick={c.pregateste}>d1</button>
    <button id="direct-porneste" onClick={c.porneste}>d2</button>
  </>
}

let curata = []
afterEach(() => { [...curata].reverse().forEach(f => f()); curata = []; st.stari = []; st.tabele = {}; st.cereri = []; st.raspuns = {}; st.amana = {}; st.eroareRpc = null })

async function monteaza(profile = OWNER) {
  const j = new JSDOM('<!doctype html><div id="r"></div>', { pretendToBeVisual: true })
  const vechi = { window: globalThis.window, document: globalThis.document }
  Object.assign(globalThis, { window: j.window, document: j.window.document })
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  const { createRoot } = await import('react-dom/client')
  const act = React.act
  const root = createRoot(j.window.document.getElementById('r'))
  const asteapta = async () => { await act(async () => { for (let i = 0; i < 200; i++) await Promise.resolve() }) }
  await act(async () => { root.render(<Fisa profile={profile} />) })
  await asteapta()
  curata.push(() => { act(() => root.unmount()); Object.assign(globalThis, vechi) })
  const d = j.window.document
  const apasa = async b => { await act(async () => { b.dispatchEvent(new j.window.MouseEvent('click', { bubbles: true })) }); await asteapta() }
  const buton = txt => [...d.querySelectorAll('button')].find(b => b.textContent.includes(txt))
  const panou = () => d.querySelector('[data-panou-citeste-toate]')?.textContent || ''
  return { d, act, asteapta, apasa, buton, panou, gata: () => d.getElementById('gata').textContent }
}
const invocari = () => st.cereri.filter(c => c.invoke).map(c => `${c.invoke === 'ofertare-ingest-doc' ? 'felii' : 'rezumat'}:${c.id}`)

dom('Citește toate răspunsurile autorității — ecranul', () => {
  it('poarta: cine nu e owner / responsabil numit vede butonul blocat (🔒), iar click-ul nu cere nimic serverului', async () => {
    scena()
    const { d, apasa, panou } = await monteaza({ id: 'coleg', is_owner: false })
    const b = d.querySelector('[data-citeste-toate]')
    expect(b.textContent).toContain('🔒 Citește toate răspunsurile autorității (4)')
    expect(b.disabled).toBe(true)
    await apasa(b)
    await apasa(d.getElementById('direct-pregateste'))   // și apelul direct al acțiunii e refuzat în hook
    expect(st.cereri).toEqual([]); expect(panou()).toBe('')
  })
  it('responsabilul numit de owner trece poarta; cel autoatribuit nu', async () => {
    scena()
    const a = await monteaza({ id: 'resp', is_owner: false })
    expect(a.d.querySelector('[data-citeste-toate]').disabled).toBe(false)
    curata.pop()()
    const b = await monteaza({ id: 'eu', is_owner: false })
    comuta.setLic({ ...LIC, responsabil_id: 'eu', responsabil_setat_de: 'eu' }); await b.asteapta()
    expect(b.d.querySelector('[data-citeste-toate]').disabled).toBe(true)
  })
  it('confirmarea: lista în ordinea datei (vechi → nou), costul estimat, sărite cu motiv; FĂRĂ niciun apel AI înainte de „Pornește”', async () => {
    scena()
    const { d, apasa, buton, panou } = await monteaza()
    await apasa(d.querySelector('[data-citeste-toate]'))
    expect(st.cereri.filter(c => c.rpc).map(c => c.args)).toEqual([{ p_licitatie_id: LIC.id }])
    expect(invocari()).toEqual([])
    const li = [...d.querySelectorAll('[data-panou-citeste-toate] ol li')].map(x => x.textContent.split(' ·')[0])
    expect(li).toEqual(['Raspuns 12.pdf', 'Raspuns 14.pdf', 'Raspuns 11.pdf', 'Raspuns 13.pdf'])
    // 12: doar rezumat 2 × 0,011 + 0,038 = 0,06; 11 / 13 / 14: felii 2 × 0,017 + 0,06 = 0,094 → total 0,342 → 0,35 $
    expect(panou()).toContain('≈ 0,35 $')
    expect(panou()).toContain('doar rezumat (textul e deja extras)')
    expect(buton('Pornește citirea (4)')).toBeTruthy()
  })
  it('rulează secvențial în ordinea datei, sare ce s-a citit între timp, continuă după eroare, rezumă și reîncarcă banda', async () => {
    scena()
    // 14 a fost citit din alt ecran după confirmare; 11 dă eroare terminală la rezumat
    st.raspuns['ofertare-document-nou-citeste:11'] = { data: { error: 'Documentul s-a schimbat', cod: 'sursa_schimbata' }, error: null }
    const { d, apasa, buton, panou, gata } = await monteaza()
    await apasa(d.querySelector('[data-citeste-toate]'))
    Object.assign(st.tabele.ofertare_documente_atribuire.find(x => x.id === 14), { status_procesare: 'procesat', citit_la: '2026-12-21T09:00:00Z' })
    expect(gata()).toBe('0')
    await apasa(buton('Pornește citirea'))
    expect(invocari()).toEqual(['rezumat:12', 'felii:11', 'rezumat:11', 'felii:13', 'rezumat:13'])
    const rez = d.querySelector('[data-rezumat]').textContent
    expect(rez).toContain('citite 2'); expect(rez).toContain('sărite 1'); expect(rez).toContain('erori 1')
    expect(panou()).toContain('Raspuns 11.pdf — Documentul s-a schimbat')
    expect(panou()).toContain('Raspuns 14.pdf — citit între timp')
    expect(gata()).toBe('1')
  })
  it('„Oprește” în timpul primului document: acesta se termină, restul rămân neîncepute', async () => {
    scena()
    let elibereaza = null
    st.amana['ofertare-document-nou-citeste:12'] = () => new Promise(res => { elibereaza = () => res({ data: { ok: true }, error: null }) })
    const { d, apasa, buton, asteapta, act } = await monteaza()
    await apasa(d.querySelector('[data-citeste-toate]'))
    await apasa(buton('Pornește citirea'))
    expect(d.querySelector('[data-progres]').textContent).toBe('1/4')
    expect(d.querySelector('[data-citeste-toate]').disabled).toBe(true)
    await apasa(buton('Oprește'))
    expect(buton('se oprește după documentul în curs')).toBeTruthy()
    await act(async () => { elibereaza() }); await asteapta()
    expect(invocari()).toEqual(['rezumat:12'])
    const rez = d.querySelector('[data-rezumat]').textContent
    expect(rez).toContain('citite 1'); expect(rez).toContain('neîncepute 3')
  })
  it('fișa închisă în timpul rulării: niciun document nou nu mai pornește (cel în curs se termină)', async () => {
    scena()
    let elibereaza = null
    st.amana['ofertare-document-nou-citeste:12'] = () => new Promise(res => { elibereaza = () => res({ data: { ok: true }, error: null }) })
    const { d, apasa, buton, asteapta, act } = await monteaza()
    await apasa(d.querySelector('[data-citeste-toate]'))
    await apasa(buton('Pornește citirea'))
    await act(async () => { comuta.setArata(false) }); await asteapta()
    await act(async () => { elibereaza() }); await asteapta()
    expect(invocari()).toEqual(['rezumat:12'])
  })
  it('altă licitație în timpul rulării: rularea veche se oprește și nu scrie în panoul noii licitații', async () => {
    scena()
    let elibereaza = null
    st.amana['ofertare-document-nou-citeste:12'] = () => new Promise(res => { elibereaza = () => res({ data: { ok: true }, error: null }) })
    const { d, apasa, buton, asteapta, act, panou } = await monteaza()
    await apasa(d.querySelector('[data-citeste-toate]'))
    await apasa(buton('Pornește citirea'))
    await act(async () => { comuta.setLic({ ...LIC, id: 122 }) }); await asteapta()
    await act(async () => { elibereaza() }); await asteapta()
    expect(invocari()).toEqual(['rezumat:12'])
    expect(panou()).toBe('')
    expect(d.getElementById('gata').textContent).toBe('0')
  })
  it('refuzul porții pe server (403 la citirea pe felii) oprește rularea, cu mesajul porții', async () => {
    scena()
    st.raspuns['ofertare-ingest-doc:14'] = { data: null, error: { message: 'Forbidden', context: { status: 403 } } }
    const { d, apasa, buton, panou } = await monteaza()
    await apasa(d.querySelector('[data-citeste-toate]'))
    await apasa(buton('Pornește citirea'))
    expect(invocari()).toEqual(['rezumat:12', 'felii:14'])
    expect(panou()).toContain('🔒 Citirea și rezumatul cu AI costă')
    expect(d.querySelector('[data-rezumat]').textContent).toContain('neîncepute 2')
  })
  it('eroarea la citirea stărilor NU e „nimic de citit”: se afișează și nu pornește nimic', async () => {
    scena(); st.eroareRpc = 'Fără acces la Ofertare'
    const { d, apasa, panou } = await monteaza()
    await apasa(d.querySelector('[data-citeste-toate]'))
    expect(panou()).toContain('Nu pot pregăti lista: Fără acces la Ofertare')
    expect(invocari()).toEqual([])
  })
  it('o citire per document în curs blochează pornirea', async () => {
    scena()
    const { d, apasa, buton } = await monteaza()
    await apasa(d.querySelector('[data-citeste-toate]'))
    await apasa(d.getElementById('ocupat'))
    expect(buton('Pornește citirea').disabled).toBe(true)
    expect(d.querySelector('[data-citeste-toate]').disabled).toBe(true)
    await apasa(buton('Pornește citirea'))
    await apasa(d.getElementById('direct-porneste'))   // și apelul direct al acțiunii e refuzat în hook
    expect(invocari()).toEqual([])
  })
  it('A în zbor → trec pe B și pornesc citirea pe B → rularea veche a lui A NU mai începe alt document (generația, nu doar „Oprește”)', async () => {
    scena()
    const A = st.stari
    st.stari = args => (args.p_licitatie_id === 122 ? [RC(21, 'perechi_necitite', '05')] : A)
    st.tabele.ofertare_documente_atribuire.push(DOC(21, 'procesat', '05', { licitatie_id: 122 }))
    const pend = {}
    for (const id of [12, 21]) st.amana[`ofertare-document-nou-citeste:${id}`] = () => new Promise(res => { pend[id] = () => res({ data: { ok: true }, error: null }) })
    const { d, apasa, buton, asteapta, act } = await monteaza()
    await apasa(d.querySelector('[data-citeste-toate]'))
    await apasa(buton('Pornește citirea'))
    await act(async () => { comuta.setLic({ ...LIC, id: 122 }) }); await asteapta()
    await apasa(d.querySelector('[data-citeste-toate]'))
    await apasa(buton('Pornește citirea (1)'))
    expect(invocari()).toEqual(['rezumat:12', 'rezumat:21'])
    await act(async () => { pend[12]() }); await asteapta()   // documentul în curs al lui A se termină
    expect(invocari()).toEqual(['rezumat:12', 'rezumat:21'])   // A nu trece la 14 / 11 / 13
    await act(async () => { pend[21]() }); await asteapta()
    expect(d.querySelector('[data-rezumat]').textContent).toContain('citite 1')
  })
})
