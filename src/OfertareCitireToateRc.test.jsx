// „Citește toate răspunsurile autorității” (21.12.2026) — ecranul pe un client Supabase FALS. Două niveluri:
//  (1) controlerul real (hook + buton + panou) într-un ecran minim: poarta, confirmarea, ordinea, sărirea, erorile, „Oprește”,
//      închiderea / schimbarea fișei, inclusiv cu RECITIREA STĂRII suspendată (review jak r1 P1-1), starea canonică recitită (P2-3),
//      eligibilitatea pe loturi proaspătă (P2-4), citirile paginate cu plafon de server (P2-5);
//  (2) integrarea cu banda roșie și fila Clarificări REALE (BannerRcNecitit + DocumenteNoiSection din OfertareLicitatii.jsx), legate ca
//      în fișă: citirea per document pornită, fila schimbată → „citește toate” rămâne blocat până se termină citirea (P1-2).
// Stările benzii (ofertare_rc_stari) se calculează în clientul fals din rândurile documentelor, după precedența din
// 20261104a_ofertare_rc_stare_precedenta.sql (nu din codul testat). jsdom nu e dependență: fără el suita e SĂRITĂ VIZIBIL.
import React from 'react'
import { afterEach, describe, it, expect, vi } from 'vitest'
import { createRequire } from 'node:module'
import path from 'node:path'

const st = vi.hoisted(() => ({ tabele: {}, rpcExtra: {}, cereri: [], raspuns: {}, amana: {}, intarzie: null, eroareRpc: null, plafon: 1000 }))
vi.mock('./lib/supabase.js', () => ({ supabase: clientFals(st) }))
vi.mock('./App.jsx', () => ({ NotificationBell: () => null }))
vi.mock('@supabase/supabase-js', () => {
  const inert = () => new Proxy(function () {}, { get: (_t, k) => (k === 'then' ? undefined : inert()), apply: () => inert() })
  return { createClient: () => inert() }
})
import { useCitireToateRc, ButonCitireToateRc, PanouCitireToateRc } from './OfertareCitireToateRc.jsx'
import { BannerRcNecitit, DocumenteNoiSection } from './OfertareLicitatii.jsx'
import { numarRc } from './ofertareCitireToateRc.js'

// precedența din ofertare_rc_doc_stare (20261104a): ignorat → citit; OCR local neverificat → text_neverificat; partial → partial;
// procesat cu citire_noi → citit; procesat → perechi_necitite; altfel necitit. in_alerta = necitit / perechi_necitite / text_neverificat.
const stareSql = (d) => d.status_procesare === 'ignorat' ? 'citit' : d.ocr_neverificat ? 'text_neverificat' : d.status_procesare === 'partial' ? 'partial'
  : d.status_procesare === 'procesat' && d.citire_noi != null ? 'citit' : d.status_procesare === 'procesat' ? 'perechi_necitite' : 'necitit'
// rândurile fixturii țin `citire_noi` (= analiza.citire_noi) și `citit_la` (= ce întoarce aliasul citit_la:analiza->citire_noi->>citit_la)
const scrieCitirea = (d, la) => Object.assign(d, { citire_noi: la == null ? {} : { citit_la: la }, citit_la: la ?? null })
const rcStari = (s, lic) => (s.tabele.ofertare_documente_atribuire || []).filter(d => d.licitatie_id === lic && d.tip === 'raspuns_clarificare')
  .map(d => ({ id: d.id, nume_original: d.nume_original, created_at: d.created_at, stare: stareSql(d), in_alerta: ['necitit', 'perechi_necitite', 'text_neverificat'].includes(stareSql(d)) }))

function clientFals(s) {
  // constructor generic: filtre eq / gt / in, order, limit / range (cu plafonul de server, ca max-rows), maybeSingle, then
  const cerere = (sursa, sursaRanduri) => {
    const q = { eq: [], gt: null, in: null, ord: null, lim: null, rg: null, unic: false }
    const b = {
      select: () => b,
      eq: (c, v) => { q.eq.push([c, v]); return b },
      gt: (c, v) => { q.gt = [c, v]; return b },
      in: (c, v) => { q.in = [c, v]; return b },
      order: (c, o) => { q.ord = [c, o?.ascending !== false]; return b },
      limit: n => { q.lim = n; return b },
      range: (a, z) => { q.rg = [a, z]; return b },
      maybeSingle: () => { q.unic = true; return b },
      then: (ok, ko) => {
        s.cereri.push({ sursa, eq: q.eq, gt: q.gt, in: q.in })
        const calc = () => {
          const src = sursaRanduri()
          if (src.error) return { data: null, error: src.error }
          let r = src.data.filter(x => q.eq.every(([c, v]) => x[c] === v) && (!q.gt || x[q.gt[0]] > q.gt[1]) && (!q.in || q.in[1].includes(x[q.in[0]]))).map(x => ({ ...x }))
          if (q.ord) r.sort((x, y) => (x[q.ord[0]] > y[q.ord[0]] ? 1 : x[q.ord[0]] < y[q.ord[0]] ? -1 : 0) * (q.ord[1] ? 1 : -1))
          if (q.rg) r = r.slice(q.rg[0], q.rg[1] + 1)
          r = r.slice(0, Math.min(q.lim ?? Infinity, s.plafon))   // plafonul serverului (max-rows) taie orice cerere
          return { data: q.unic ? (r[0] ?? null) : r, error: null }
        }
        const p = s.intarzie?.(sursa, q)
        return (p ? p.then(calc) : Promise.resolve(calc())).then(ok, ko)
      },
    }
    return b
  }
  return {
    rpc: (fn, args) => cerere(`rpc:${fn}`, () => {
      if (fn === 'ofertare_rc_stari') return s.eroareRpc ? { error: { message: s.eroareRpc } } : { data: rcStari(s, args.p_licitatie_id) }
      if (s.rpcExtra[fn]) return { data: s.rpcExtra[fn](args) }
      return { error: { message: `rpc necunoscut ${fn}` } }
    }),
    functions: { invoke: (fn, o) => {
      const id = o?.body?.doc_id ?? o?.body?.document_id
      s.cereri.push({ invoke: fn, id })
      const fa = () => {
        const r = s.raspuns[`${fn}:${id}`]
        if (r) return r
        // implicit: citirea pe felii se termină într-o rundă (→ procesat); rezumatul reușește și scrie citirea
        const rand = (s.tabele.ofertare_documente_atribuire || []).find(x => x.id === id)
        if (rand && fn === 'ofertare-ingest-doc') rand.status_procesare = 'procesat'
        if (rand && fn === 'ofertare-document-nou-citeste') { rand.status_procesare = rand.status_procesare === 'partial' ? 'partial' : 'procesat'; scrieCitirea(rand, '2026-12-21T10:00:00Z') }
        return { data: { ok: true, continua: false }, error: null }
      }
      return s.amana[`${fn}:${id}`] ? s.amana[`${fn}:${id}`]().then(fa) : Promise.resolve(fa())
    } },
    from: tabel => cerere(`tabel:${tabel}`, () => ({ data: s.tabele[tabel] || [] })),
    storage: { from: () => ({ createSignedUrl: async () => ({ data: null, error: { message: 'n/a' } }) }) },
  }
}

let JSDOM = null
const surse = [import.meta.url, process.env.REDARI_JSDOM_DIR && path.join(process.env.REDARI_JSDOM_DIR, 'package.json')].filter(Boolean)
for (const x of surse) { try { JSDOM = createRequire(x)('jsdom').JSDOM; break } catch { /* următoarea sursă */ } }
const MOTIV_SARIT = 'SĂRIT: lipsește jsdom (nu e dependență a proiectului; rulează cu REDARI_JSDOM_DIR=<dir cu jsdom instalat>)'
if (!JSDOM) console.warn(`[OfertareCitireToateRc.test] ${MOTIV_SARIT}`)
const dom = JSDOM ? describe : describe.skip

const LIC = { id: 121, nr_anunt: 'CN-TEST', responsabil_id: 'resp', responsabil_setat_de: 'owner', termen_depunere: '2027-01-30' }
const OWNER = { id: 'owner', is_owner: true }
const DOC = (id, status_procesare, zi, o = {}) => ({ id, licitatie_id: LIC.id, nume_original: `Raspuns ${id}.pdf`, tip: 'raspuns_clarificare', fisier_path: `ofertare/121/${id}.pdf`,
  size_bytes: 200_000, status_procesare, pagini: 2, pagini_procesate: 0, created_at: `2026-12-${zi}T08:00:00Z`, citit_la: null, citire_noi: null, aparut_ulterior: true, analiza: null, eroare: null, ...o })
// Drobeta: 4 răspunsuri în bandă (12 procesat fără rezumat, 11 / 14 neprocesate, 13 cu eroare) + unul citit complet (15)
const scena = () => {
  st.tabele = {
    ofertare_documente_atribuire: [DOC(11, 'neprocesat', '15'), DOC(12, 'procesat', '10'), DOC(13, 'eroare', '18'), DOC(14, 'neprocesat', '12'),
      scrieCitirea(DOC(15, 'procesat', '01'), '2026-12-02T08:00:00Z')],
    v_ofertare_loturi_triere: [{ licitatie_id: LIC.id, stare_loturi: 'fara_loturi' }],
  }
  st.rpcExtra.fn_ofertare_eligibilitate = () => (st.tabele.ofertare_documente_atribuire || []).map(d => ({ document_id: d.id, eligibil: !d.lot_blocat, motiv: d.lot_blocat ? 'in_afara_loturilor' : 'ok' }))
}
const doc = id => st.tabele.ofertare_documente_atribuire.find(x => x.id === id)

let comuta = null
function Fisa({ profile }) {
  const [lic, setLic] = React.useState(LIC)
  const [arata, setArata] = React.useState(true)
  comuta = { setLic, setArata }
  return arata ? <Ecran lic={lic} profile={profile} /> : null
}
function Ecran({ lic, profile }) {
  const c = useCitireToateRc({ licitatie: lic, profile, estePlaceholder: d => !d.fisier_path, esteArhiva: d => /\.zip$/i.test(d.nume_original || '') })
  const [elib, setElib] = React.useState(null)
  return <>
    <ButonCitireToateRc c={c} n={4} />
    <PanouCitireToateRc c={c} />
    <span id="gata">{c.gataN}</span>
    {/* o citire per document ținută de controler (ca DocumenteNoiSection): ocupă / eliberează */}
    <button id="ocupa" onClick={() => setElib(() => c.ocupaDoc())}>ocupă</button>
    <button id="elibereaza" onClick={() => elib?.()}>eliberează</button>
    {/* apelurile directe ale acțiunilor (un buton rămas activ dintr-o randare veche): gărzile din hook trebuie să țină singure */}
    <button id="direct-pregateste" onClick={c.pregateste}>d1</button>
    <button id="direct-porneste" onClick={c.porneste}>d2</button>
  </>
}
// fișa reală, legată exact ca în LicitatieDetailModal (banda + panoul sus, fila Clarificări montată doar pe fila ei)
function FisaReala({ profile }) {
  const [tab, setTab] = React.useState('clarificari')
  comuta = { setTab }
  const c = useCitireToateRc({ licitatie: LIC, profile, estePlaceholder: d => !d.fisier_path, esteArhiva: d => /\.zip$/i.test(d.nume_original || '') })
  const [rc, setRc] = React.useState(null)
  return <>
    <div id="banda"><BannerRcNecitit licitatie={LIC} reloadKey={`${tab}:${c.gataN}`} onProceseaza={() => {}} citire={c} onStari={setRc} /></div>
    <PanouCitireToateRc c={c} />
    {tab === 'clarificari' && <div id="fila"><DocumenteNoiSection licitatie={LIC} citire={c} nRc={numarRc(rc)} reloadKey={c.gataN} /></div>}
  </>
}

let curata = []
afterEach(() => { [...curata].reverse().forEach(f => f()); curata = []; Object.assign(st, { tabele: {}, rpcExtra: {}, cereri: [], raspuns: {}, amana: {}, intarzie: null, eroareRpc: null, plafon: 1000 }) })

async function monteaza(profile = OWNER, Comp = Fisa) {
  const j = new JSDOM('<!doctype html><div id="r"></div>', { pretendToBeVisual: true })
  const vechi = { window: globalThis.window, document: globalThis.document }
  Object.assign(globalThis, { window: j.window, document: j.window.document })
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  const { createRoot } = await import('react-dom/client')
  const act = React.act
  const root = createRoot(j.window.document.getElementById('r'))
  const asteapta = async () => { await act(async () => { for (let i = 0; i < 300; i++) await Promise.resolve() }) }
  await act(async () => { root.render(<Comp profile={profile} />) })
  await asteapta()
  curata.push(() => { act(() => root.unmount()); Object.assign(globalThis, vechi) })
  const d = j.window.document
  const apasa = async b => { await act(async () => { b.dispatchEvent(new j.window.MouseEvent('click', { bubbles: true })) }); await asteapta() }
  const buton = (txt, rad = d) => [...rad.querySelectorAll('button')].find(b => b.textContent.includes(txt))
  const panou = () => d.querySelector('[data-panou-citeste-toate]')?.textContent || ''
  return { d, act, asteapta, apasa, buton, panou, gata: () => d.getElementById('gata')?.textContent }
}
const invocari = () => st.cereri.filter(c => c.invoke).map(c => `${c.invoke === 'ofertare-ingest-doc' ? 'felii' : 'rezumat'}:${c.id}`)
// suspendă recitirea stării canonice a unui document (rpc ofertare_rc_stari filtrat pe id) până o eliberează testul
const suspendaStarea = (id) => { const h = {}; st.intarzie = (sursa, q) => (sursa === 'rpc:ofertare_rc_stari' && q.eq.some(([c, v]) => c === 'id' && v === id) && !h.folosit
  ? (h.folosit = true, new Promise(res => { h.elibereaza = res })) : null); return h }
const amana = (cheie) => { const h = {}; st.amana[cheie] = () => new Promise(res => { h.elibereaza = res }); return h }

dom('Citește toate răspunsurile autorității — controlerul', () => {
  it('poarta: cine nu e owner / responsabil numit vede butonul blocat (🔒); nici click-ul, nici apelul direct nu cer nimic serverului', async () => {
    scena()
    const { d, apasa, panou } = await monteaza({ id: 'coleg', is_owner: false })
    const b = d.querySelector('[data-citeste-toate]')
    expect(b.textContent).toContain('🔒 Citește toate răspunsurile autorității (4)')
    expect(b.disabled).toBe(true)
    await apasa(b)
    await apasa(d.getElementById('direct-pregateste'))
    expect(st.cereri).toEqual([]); expect(panou()).toBe('')
  })
  it('responsabilul numit de owner trece poarta', async () => {
    scena()
    const { d } = await monteaza({ id: 'resp', is_owner: false })
    expect(d.querySelector('[data-citeste-toate]').disabled).toBe(false)
  })
  it('confirmarea: lista în ordinea datei (vechi → nou), costul estimat; FĂRĂ niciun apel AI înainte de „Pornește”', async () => {
    scena()
    const { d, apasa, buton, panou } = await monteaza()
    await apasa(d.querySelector('[data-citeste-toate]'))
    expect(invocari()).toEqual([])
    const li = [...d.querySelectorAll('[data-panou-citeste-toate] ol li')].map(x => x.textContent.split(' ·')[0])
    expect(li).toEqual(['Raspuns 12.pdf', 'Raspuns 14.pdf', 'Raspuns 11.pdf', 'Raspuns 13.pdf'])
    // 12: doar rezumat 2 × 0,011 + 0,038 = 0,06; 11 / 13 / 14: felii 2 × 0,017 + 0,06 = 0,094 → total 0,342 → 0,35 $
    expect(panou()).toContain('≈ 0,35 $')
    expect(panou()).toContain('doar rezumat (textul e deja extras)')
    expect(buton('Pornește citirea (4)')).toBeTruthy()
  })
  it('rulează secvențial în ordinea datei, sare ce s-a citit între timp, continuă după eroare, rezumă și reîncarcă', async () => {
    scena()
    st.raspuns['ofertare-document-nou-citeste:11'] = { data: { error: 'Documentul s-a schimbat', cod: 'sursa_schimbata' }, error: null }
    const { d, apasa, buton, panou, gata } = await monteaza()
    await apasa(d.querySelector('[data-citeste-toate]'))
    scrieCitirea(Object.assign(doc(14), { status_procesare: 'procesat' }), '2026-12-21T09:00:00Z')   // citit din alt ecran după confirmare
    await apasa(buton('Pornește citirea'))
    expect(invocari()).toEqual(['rezumat:12', 'felii:11', 'rezumat:11', 'felii:13', 'rezumat:13'])
    const rez = d.querySelector('[data-rezumat]').textContent
    expect(rez).toContain('citite 2'); expect(rez).toContain('sărite 1'); expect(rez).toContain('erori 1')
    expect(panou()).toContain('Raspuns 11.pdf — Documentul s-a schimbat')
    expect(panou()).toContain('Raspuns 14.pdf — citit între timp')
    expect(gata()).toBe('1')
  })
  it('procesat cu analiza.citire_noi = {} (fără citit_la) e „citit” în SQL: nu intră în plan; citit așa după confirmare → sărit, fără apel (review r2 P3)', async () => {
    scena()
    scrieCitirea(doc(13), null); doc(13).status_procesare = 'procesat'
    const { d, apasa, buton, panou } = await monteaza()
    await apasa(d.querySelector('[data-citeste-toate]'))
    expect(panou()).not.toContain('Raspuns 13.pdf')
    expect(buton('Pornește citirea (3)')).toBeTruthy()
    scrieCitirea(Object.assign(doc(11), { status_procesare: 'procesat' }), null)   // citit din alt ecran, rezumat fără citit_la
    await apasa(buton('Pornește citirea'))
    expect(invocari()).toEqual(['rezumat:12', 'felii:14', 'rezumat:14'])
    expect(panou()).toContain('Raspuns 11.pdf — citit între timp')
  })
  it('textul devenit OCR local neverificat DUPĂ confirmare → sărit la recitirea stării canonice, fără apel (review r1 P2-3)', async () => {
    scena()
    const { d, apasa, buton, panou } = await monteaza()
    await apasa(d.querySelector('[data-citeste-toate]'))
    doc(14).ocr_neverificat = true
    await apasa(buton('Pornește citirea'))
    expect(invocari()).not.toContain('felii:14'); expect(invocari()).not.toContain('rezumat:14')
    expect(panou()).toContain('Raspuns 14.pdf — textul vine din citirea locală (OCR)')
  })
  it('„Oprește” în timpul primului document: acesta se termină, restul rămân neîncepute', async () => {
    scena()
    const h = amana('ofertare-document-nou-citeste:12')
    const { d, apasa, buton, asteapta, act } = await monteaza()
    await apasa(d.querySelector('[data-citeste-toate]'))
    await apasa(buton('Pornește citirea'))
    expect(d.querySelector('[data-progres]').textContent).toBe('1/4')
    await apasa(buton('Oprește'))
    expect(buton('se oprește după documentul în curs')).toBeTruthy()
    await act(async () => { h.elibereaza() }); await asteapta()
    expect(invocari()).toEqual(['rezumat:12'])
    expect(d.querySelector('[data-rezumat]').textContent).toContain('neîncepute 3')
  })
  it('„Oprește” cât se RECITEȘTE starea documentului: apelul plătit NU mai pornește (review r1 P1-1)', async () => {
    scena()
    const h = suspendaStarea(12)
    const { d, apasa, buton, asteapta, act } = await monteaza()
    await apasa(d.querySelector('[data-citeste-toate]'))
    await apasa(buton('Pornește citirea'))
    await apasa(buton('Oprește'))
    await act(async () => { h.elibereaza() }); await asteapta()
    expect(invocari()).toEqual([])
    expect(d.querySelector('[data-rezumat]').textContent).toContain('neîncepute 4')
  })
  it('fișa închisă cât se recitește starea: niciun apel plătit (review r1 P1-1)', async () => {
    scena()
    const h = suspendaStarea(12)
    const { d, apasa, buton, asteapta, act } = await monteaza()
    await apasa(d.querySelector('[data-citeste-toate]'))
    await apasa(buton('Pornește citirea'))
    await act(async () => { comuta.setArata(false) }); await asteapta()
    await act(async () => { h.elibereaza() }); await asteapta()
    expect(invocari()).toEqual([])
  })
  it('altă licitație cât se recitește starea: niciun apel plătit, panoul noii licitații rămâne curat (review r1 P1-1)', async () => {
    scena()
    const h = suspendaStarea(12)
    const { d, apasa, buton, asteapta, act, panou, gata } = await monteaza()
    await apasa(d.querySelector('[data-citeste-toate]'))
    await apasa(buton('Pornește citirea'))
    await act(async () => { comuta.setLic({ ...LIC, id: 122 }) }); await asteapta()
    await act(async () => { h.elibereaza() }); await asteapta()
    expect(invocari()).toEqual([])
    expect(panou()).toBe(''); expect(gata()).toBe('0')
  })
  it('fișa închisă în timpul unui document: niciun document nou nu mai pornește (cel în curs se termină)', async () => {
    scena()
    const h = amana('ofertare-document-nou-citeste:12')
    const { d, apasa, buton, asteapta, act } = await monteaza()
    await apasa(d.querySelector('[data-citeste-toate]'))
    await apasa(buton('Pornește citirea'))
    await act(async () => { comuta.setArata(false) }); await asteapta()
    await act(async () => { h.elibereaza() }); await asteapta()
    expect(invocari()).toEqual(['rezumat:12'])
  })
  it('A în zbor → trec pe B: B nu poate porni cât A își termină documentul curent; A nu mai începe altul; apoi B pornește', async () => {
    scena()
    st.tabele.ofertare_documente_atribuire.push(DOC(21, 'procesat', '05', { licitatie_id: 122 }))
    st.tabele.v_ofertare_loturi_triere.push({ licitatie_id: 122, stare_loturi: 'fara_loturi' })
    const h = amana('ofertare-document-nou-citeste:12')
    const { d, apasa, buton, asteapta, act } = await monteaza()
    await apasa(d.querySelector('[data-citeste-toate]'))
    await apasa(buton('Pornește citirea'))
    await act(async () => { comuta.setLic({ ...LIC, id: 122 }) }); await asteapta()
    expect(d.querySelector('[data-citeste-toate]').disabled).toBe(true)   // rularea veche e încă în zbor
    await apasa(d.getElementById('direct-pregateste'))                    // pregătirea (fără cost) e permisă
    expect(buton('Pornește citirea (1)').disabled).toBe(true)
    await apasa(d.getElementById('direct-porneste'))
    expect(invocari()).toEqual(['rezumat:12'])
    await act(async () => { h.elibereaza() }); await asteapta()
    expect(invocari()).toEqual(['rezumat:12'])                              // A nu trece la 14 / 11 / 13
    await apasa(buton('Pornește citirea (1)'))
    expect(invocari()).toEqual(['rezumat:12', 'rezumat:21'])
    expect(d.querySelector('[data-rezumat]').textContent).toContain('citite 1')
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
  it('eligibilitatea pe loturi se citește PROASPĂT la pregătire (triere schimbată cu fișa deschisă) (review r1 P2-4)', async () => {
    scena()
    const { d, apasa, buton, panou } = await monteaza()
    await apasa(d.querySelector('[data-citeste-toate]'))
    expect(panou()).not.toContain('Blocat pe loturi')
    await apasa(buton('Renunț'))
    doc(13).lot_blocat = true
    await apasa(d.querySelector('[data-citeste-toate]'))
    expect(panou()).toContain('Raspuns 13.pdf — 🧩 Blocat pe loturi')
    expect(buton('Pornește citirea (3)')).toBeTruthy()
  })
  it('plafon de server mic (2 rânduri pe răspuns): lista e totuși completă — citire pe chei până la pagina goală (review r1 P2-5)', async () => {
    scena(); st.plafon = 2
    const { d, apasa, buton } = await monteaza()
    await apasa(d.querySelector('[data-citeste-toate]'))
    const li = [...d.querySelectorAll('[data-panou-citeste-toate] ol li')].map(x => x.textContent.split(' ·')[0])
    expect(li).toEqual(['Raspuns 12.pdf', 'Raspuns 14.pdf', 'Raspuns 11.pdf', 'Raspuns 13.pdf'])
    expect(buton('Pornește citirea (4)')).toBeTruthy()
  })
  it('o citire per document în curs blochează pornirea; eliberarea o deblochează', async () => {
    scena()
    const { d, apasa, buton } = await monteaza()
    await apasa(d.querySelector('[data-citeste-toate]'))
    await apasa(d.getElementById('ocupa'))
    expect(buton('Pornește citirea').disabled).toBe(true)
    expect(d.querySelector('[data-citeste-toate]').disabled).toBe(true)
    await apasa(d.getElementById('direct-porneste'))
    expect(invocari()).toEqual([])
    await apasa(d.getElementById('elibereaza'))
    expect(buton('Pornește citirea').disabled).toBe(false)
  })
})

dom('Citește toate — integrarea cu banda și fila Clarificări reale', () => {
  const butonBanda = d => d.querySelector('#banda [data-citeste-toate]')
  const butonDoc = (d, id) => [...d.querySelectorAll('#fila button')].find(b => b.textContent.includes('Citește cu AI') && b.parentElement.parentElement.textContent.includes(`Raspuns ${id}.pdf`))
  it('butonul apare în bandă și în fila Clarificări, cu N = necitite + parțiale', async () => {
    scena()
    const { d } = await monteaza(OWNER, FisaReala)
    expect(butonBanda(d).textContent).toContain('Citește toate răspunsurile autorității (4)')
    expect(d.querySelector('#fila [data-citeste-toate]').textContent).toContain('(4)')
  })
  it('citire per document pornită → fila schimbată → „citește toate” rămâne blocat până se TERMINĂ citirea (review r1 P1-2)', async () => {
    scena()
    const h = amana('ofertare-ingest-doc:11')
    const { d, apasa, asteapta, act } = await monteaza(OWNER, FisaReala)
    await apasa(butonDoc(d, 11))
    expect(invocari()).toEqual(['felii:11'])
    expect(butonBanda(d).disabled).toBe(true)
    await act(async () => { comuta.setTab('documente') }); await asteapta()   // fila Clarificări se demontează
    expect(d.querySelector('#fila')).toBeNull()
    expect(butonBanda(d).disabled).toBe(true)                                // citirea per document e încă în zbor
    await apasa(butonBanda(d))
    expect(d.querySelector('[data-panou-citeste-toate]')).toBeNull()
    await act(async () => { h.elibereaza() }); await asteapta()
    expect(butonBanda(d).disabled).toBe(false)
  })
  it('cât rulează „citește toate”, butoanele per document din fila Clarificări sunt blocate; la final banda și fila se reîncarcă', async () => {
    scena()
    const h = amana('ofertare-document-nou-citeste:12')
    const { d, apasa, buton, asteapta, act } = await monteaza(OWNER, FisaReala)
    expect(d.getElementById('banda').textContent).toContain('NECITIT')
    await apasa(butonBanda(d))
    await apasa(buton('Pornește citirea (4)'))
    expect(butonDoc(d, 11).disabled).toBe(true)
    await act(async () => { comuta.setTab('documente') }); await asteapta()
    await act(async () => { comuta.setTab('clarificari') }); await asteapta()
    expect(butonDoc(d, 11).disabled).toBe(true)                             // și după remontarea filei
    await act(async () => { h.elibereaza() }); await asteapta()
    expect(d.querySelector('[data-rezumat]').textContent).toContain('citite 4')
    expect(d.getElementById('banda').textContent).not.toContain('NECITIT')  // banda recitită după rulare
    expect(butonDoc(d, 11)).toBeUndefined()                                  // fila recitită: 11 are acum rezumat → „recitește”
  })
})
