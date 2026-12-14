// Teste de componentă (20270212a): încărcarea autorizațiilor NDT din CTC — butonul pe rol, formularul (document nou, firmă nouă, corectură),
// erorile (refuz cert vs rezultat necunoscut, reluarea IDENTICĂ), registrul local și reconcilierea la deschidere (L05), montate cu react-dom
// în jsdom, cu un client Supabase FALS. jsdom nu e dependență: se caută în node_modules sau în REDARI_JSDOM_DIR; fără el, suita e SĂRITĂ VIZIBIL.
import React from 'react'
import { afterEach, describe, it, expect, vi } from 'vitest'
import { createRequire } from 'node:module'
import path from 'node:path'
vi.mock('./lib/supabase.js', () => ({ supabase: null }))
import { SectiuneNdt } from './ctc/CtcAutorizatii.jsx'

let JSDOM = null
const surse = [import.meta.url, process.env.REDARI_JSDOM_DIR && path.join(process.env.REDARI_JSDOM_DIR, 'package.json')].filter(Boolean)
for (const s of surse) { try { JSDOM = createRequire(s)('jsdom').JSDOM; break } catch { /* următoarea sursă */ } }
const MOTIV_SARIT = 'SĂRIT: lipsește jsdom (nu e dependență a proiectului; rulează cu REDARI_JSDOM_DIR=<dir cu jsdom instalat>)'
if (!JSDOM) console.warn(`[CtcNdtIncarcare.test] ${MOTIV_SARIT}`)
const dom = JSDOM ? describe : describe.skip
const numeDom = t => (JSDOM ? t : `${t} — ${MOTIV_SARIT}`)

let curata = []
afterEach(() => { [...curata].reverse().forEach(f => f()); curata = [] })

async function monteaza(element) {
  const j = new JSDOM('<!doctype html><div id="r"></div>', { pretendToBeVisual: true })
  const vechi = { window: globalThis.window, document: globalThis.document }
  Object.assign(globalThis, { window: j.window, document: j.window.document })
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  const { createRoot } = await import('react-dom/client')
  const act = React.act || (await import('react-dom/test-utils')).act
  const root = createRoot(j.window.document.getElementById('r'))
  const d = j.window.document
  const asteapta = async () => { await act(async () => { for (let i = 0; i < 40; i++) await Promise.resolve() }) }
  await act(async () => { root.render(element) })
  await asteapta()
  curata.push(() => { act(() => root.unmount()); Object.assign(globalThis, vechi) })
  const butoane = text => [...d.querySelectorAll('button')].filter(x => x.textContent.includes(text))
  const apasa = async el => { await act(async () => { el.dispatchEvent(new j.window.MouseEvent('click', { bubbles: true })) }); await asteapta() }
  const camp = eticheta => d.querySelector(`[aria-label="${eticheta}"]`)
  const seteaza = async (el, val, ev = 'input') => {
    const set = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), 'value').set
    await act(async () => { set.call(el, val); el.dispatchEvent(new j.window.Event(ev, { bubbles: true })) })
    await asteapta()
  }
  const scrie = (eticheta, val) => seteaza(camp(eticheta), val)
  const alege = (eticheta, val) => seteaza(camp(eticheta), val, 'change')
  // fișierul: File din Node (Blob complet: slice / arrayBuffer), pus pe input și anunțat prin „change”
  const fisier = async (continut = '%PDF-1.7 test', tip = 'application/pdf') => {
    const el = camp('Fișier PDF')
    Object.defineProperty(el, 'files', { value: [new File([continut], 'scan.pdf', { type: tip })], configurable: true })
    await act(async () => { el.dispatchEvent(new j.window.Event('change', { bubbles: true })) })
    await asteapta()
  }
  return { j, d, butoane, apasa, camp, scrie, alege, fisier, asteapta, text: () => d.body.textContent }
}

// stocarea locală falsă (Map); `refuza` = scrierea nu se păstrează
function stocare({ refuza = false, initial = {} } = {}) {
  const m = new Map(Object.entries(initial))
  return { m, setItem: (k, v) => { if (!refuza) m.set(k, String(v)) }, getItem: k => (m.has(k) ? m.get(k) : null), removeItem: k => m.delete(k),
    key: i => [...m.keys()][i] ?? null, get length() { return m.size } }
}
const ROWS = [
  { id: 1, firma: 'NDT CONTROL SRL', cui: 'RO1590082', numar_document: 'RT-1', emitent: 'ISCIR', metoda: 'RT', data_emitere: '2025-01-10', data_valabilitate: '2027-01-01', fara_expirare: false, stare: 'valabil', are_fisier: true },
]
const FIRME = [{ id: 1, nume: 'NDT CONTROL SRL', cui: 'RO1590082' }, { id: 2, nume: 'LABORATOR UT SRL', cui: '13068733' }]
const DET = { id: 1, partener_id: 1, firma: 'NDT CONTROL SRL', cui: 'RO1590082', numar_document: 'RT-1', emitent: 'ISCIR', metoda: 'RT', data_emitere: '2025-01-10',
  data_valabilitate: '2027-01-01', fara_expirare: false, are_fisier: true, versiune: 'a'.repeat(32), creat_de: 'OFERTARE', creat_la: '2026-11-01T10:00:00+00:00',
  modificat_la: '2026-11-02T10:00:00+00:00', jurnal: [{ actiune: 'inlocuieste_fisier', stare: 'aplicat', la: '2026-12-01T09:00:00+00:00', autor: 'CTC ADMIN', motiv: null }] }
const keyset = (rows, st, nume) => {
  const q = { gt: null }
  const b = { select() { return b }, order() { return b }, limit() { return b }, gt(_c, v) { q.gt = v; return b },
    then(res, rej) { st.liste.push(nume); return Promise.resolve({ data: rows.filter(x => q.gt == null || x.id > q.gt), error: null }).then(res, rej) } }
  return b
}
// contul logat al clientului fals (registrul local e separat pe cont)
const UID = '00000000-0000-4000-8000-0000000000aa'
const ALT_UID = '00000000-0000-4000-8000-0000000000bb'
const intr = (uid, k, d, la = new Date().toISOString()) => [`ctc_ndt_intentie:${uid}:${k}`, JSON.stringify({ cheie: k, tip: 'incarca_nou', descriere: d, la })]
// clientul fals: dreptul, lista NDT, firmele, RPC-urile fn_ndt_aut_* (răspunsuri configurabile, funcții sau valori) și edge-ul
function client({ drept = { data: true, error: null }, rows = ROWS, rasp = {}, invoke = { data: { stare: 'aplicat', document_id: 9 }, error: null }, uid = UID } = {}) {
  const st = { rpc: [], invoke: [], liste: [] }
  const c = {
    auth: { getSession: async () => ({ data: { session: uid ? { user: { id: uid } } : null }, error: null }) },
    rpc(nume, arg) {
      if (nume === 'fn_ctc_autorizatii_ndt') return keyset(rows, st, nume)
      // r2: firmele vin din RPC-ul propriu (toate, și cele fără NDT), nu din tabelul Ofertării
      if (nume === 'fn_ndt_aut_firme') return keyset(FIRME, st, nume)
      st.rpc.push([nume, arg])
      if (nume === 'fn_ctc_drept') return Promise.resolve(drept)
      const r = rasp[nume]
      return Promise.resolve(typeof r === 'function' ? r(arg) : (r ?? { data: null, error: { code: 'PGRST202', message: 'lipsă' } }))
    },
    from(t) { st.from = (st.from || []).concat(t); return keyset([], st, t) },
    functions: { invoke: async (n, o) => { st.invoke.push([n, JSON.parse(o.body.get('cerere')), [...o.body.keys()].sort()]); return typeof invoke === 'function' ? invoke(st.invoke.length) : invoke } },
  }
  return { c, st }
}
const eroareEdge = (status, corp) => ({ data: null, error: { message: 'non-2xx', context: { status, json: async () => corp } } })
async function completeazaNou(u, { firma = '1', valab = '2028-01-09' } = {}) {
  await u.apasa(u.butoane('+ Încarcă autorizație')[0])
  await u.alege('Firma', firma)
  await u.scrie('Nr. autorizație', ' RT-99 ')
  await u.scrie('Emitent', 'ISCIR')
  await u.scrie('Metoda', 'RT')
  await u.scrie('Data emiterii', '2026-01-10')
  if (valab) await u.scrie('Valabilă până la', valab)
  await u.fisier()
}
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/   // v7 (ecran r2)

dom(numeDom('Încărcarea NDT din CTC (jsdom + react-dom)'), () => {
  it('butonul și ✏️ DOAR pentru scriere (fn_ctc_drept(true)); viewer fără; dreptul necitit = mesaj, fără butoane (L18)', async () => {
    let x = client()
    let u = await monteaza(<SectiuneNdt client={x.c} stocare={stocare()} />)
    expect(x.st.rpc[0]).toEqual(['fn_ctc_drept', { p_scriere: true }])
    expect(u.butoane('+ Încarcă autorizație')).toHaveLength(1)
    expect(u.d.querySelectorAll('[aria-label="Corectează RT-1"]')).toHaveLength(1)
    expect(u.text()).toContain('încărcare și corectură')
    x = client({ drept: { data: false, error: null } })
    u = await monteaza(<SectiuneNdt client={x.c} stocare={stocare()} />)
    expect(u.butoane('+ Încarcă autorizație')).toHaveLength(0)
    expect(u.d.querySelectorAll('[aria-label^="Corectează"]')).toHaveLength(0)
    expect(u.text()).toContain('doar citire')
    x = client({ drept: { data: null, error: { code: '57014', message: 'timeout' } } })
    u = await monteaza(<SectiuneNdt client={x.c} stocare={stocare()} />)
    expect(u.butoane('+ Încarcă autorizație')).toHaveLength(0)
    expect(u.text()).toContain('Nu am putut verifica dreptul de încărcare')
    expect(u.text()).toContain('RT-1')
  })

  it('document nou: cererea are cheie UUID, firma și datele normalizate, fișierul; registrul scris înainte, golit după; lista se reîncarcă', async () => {
    const s = stocare()
    let inRegistruLaTrimitere = null
    const x = client({ invoke: () => { inRegistruLaTrimitere = s.m.size; return { data: { stare: 'aplicat', document_id: 9 }, error: null } } })
    const u = await monteaza(<SectiuneNdt client={x.c} stocare={s} />)
    await completeazaNou(u)
    await u.apasa(u.butoane('⬆ Încarcă')[0])
    expect(x.st.invoke).toHaveLength(1)
    const [nume, cerere, chei] = x.st.invoke[0]
    expect(nume).toBe('ctc-ndt-incarca')
    expect(chei).toEqual(['cerere', 'fisier'])
    expect(cerere.cheie).toMatch(UUID)
    expect(cerere).toEqual({ cheie: cerere.cheie, partener_id: 1,
      date: { numar_document: 'RT-99', emitent: 'ISCIR', metoda: 'RT', data_emitere: '2026-01-10', data_valabilitate: '2028-01-09', fara_expirare: false } })
    expect(inRegistruLaTrimitere).toBe(1)
    expect(s.m.size).toBe(0)
    expect(u.butoane('⬆ Încarcă')).toHaveLength(0)
    expect(x.st.liste.filter(n => n === 'fn_ctc_autorizatii_ndt').length).toBeGreaterThanOrEqual(2)
    expect(x.st.liste).toContain('fn_ndt_aut_firme')
    expect(x.st.from).toBe(undefined)
  })

  it('erorile din formular: fără dată de valabilitate / nu e PDF = mesaj, nimic trimis', async () => {
    const x = client()
    const u = await monteaza(<SectiuneNdt client={x.c} stocare={stocare()} />)
    await completeazaNou(u, { valab: null })
    await u.apasa(u.butoane('⬆ Încarcă')[0])
    expect(u.text()).toContain('Data de valabilitate e obligatorie')
    await u.scrie('Valabilă până la', '2028-01-09')
    await u.fisier('<html>nu e pdf')
    await u.apasa(u.butoane('⬆ Încarcă')[0])
    expect(u.text()).toContain('Fișierul nu e un PDF valid.')
    await u.fisier('%PDF-1.7', 'image/png')
    await u.apasa(u.butoane('⬆ Încarcă')[0])
    expect(u.text()).toContain('Doar fișiere PDF.')
    expect(x.st.invoke).toHaveLength(0)
  })

  it('firmă nouă: CUI invalid = mesaj; valid = întâi RPC-ul firmei (cheia ei), apoi încărcarea pe firma creată', async () => {
    const x = client({ rasp: { fn_ndt_aut_firma_noua: a => ({ data: { stare: 'aplicat', partener_id: 77, repetat: false }, error: null }) } })
    const u = await monteaza(<SectiuneNdt client={x.c} stocare={stocare()} />)
    await completeazaNou(u, { firma: 'noua' })
    await u.scrie('Nume firmă nouă', 'NDT NOU SRL')
    await u.scrie('CUI', 'RO1590083')
    await u.apasa(u.butoane('⬆ Încarcă')[0])
    expect(u.text()).toContain('CUI invalid')
    expect(x.st.rpc.filter(r => r[0] === 'fn_ndt_aut_firma_noua')).toHaveLength(0)
    await u.scrie('CUI', 'RO 14399840')
    await u.apasa(u.butoane('⬆ Încarcă')[0])
    const f = x.st.rpc.filter(r => r[0] === 'fn_ndt_aut_firma_noua')
    expect(f).toHaveLength(1)
    expect(f[0][1]).toEqual({ p_cheie: f[0][1].p_cheie, p_nume: 'NDT NOU SRL', p_cui: 'RO 14399840' })
    expect(f[0][1].p_cheie).toMatch(UUID)
    expect(x.st.invoke[0][1].partener_id).toBe(77)
    expect(x.st.invoke[0][1].cheie).not.toBe(f[0][1].p_cheie)
  })

  it('rezultat necunoscut (5xx): formularul se blochează, „Reîncearcă identic” trimite ACEEAȘI cerere; registrul ține cheia până la rezultat', async () => {
    const s = stocare()
    const x = client({ invoke: n => (n === 1 ? eroareEdge(500, { error: 'Eroare internă', necunoscut: true }) : { data: { stare: 'aplicat', document_id: 9 }, error: null }) })
    const u = await monteaza(<SectiuneNdt client={x.c} stocare={s} />)
    await completeazaNou(u)
    await u.apasa(u.butoane('⬆ Încarcă')[0])
    expect(u.text()).toContain('Rezultat necunoscut')
    expect(u.camp('Nr. autorizație').disabled).toBe(true)
    expect(u.butoane('⬆ Încarcă')).toHaveLength(0)
    expect(s.m.size).toBe(1)
    await u.apasa(u.butoane('Reîncearcă identic')[0])
    expect(x.st.invoke).toHaveLength(2)
    expect(x.st.invoke[1][1]).toEqual(x.st.invoke[0][1])
    expect(s.m.size).toBe(0)
  })

  it('refuz cert (409 abandonat / 400): mesajul, registrul golit, formularul rămâne editabil (cererea următoare = cheie nouă)', async () => {
    const s = stocare()
    const x = client({ invoke: n => (n === 1 ? eroareEdge(409, { stare: 'abandonat', motiv: 'conflict', error: 'x' }) : eroareEdge(400, { error: 'ndt: câmpul metoda e obligatoriu' })) })
    const u = await monteaza(<SectiuneNdt client={x.c} stocare={s} />)
    await completeazaNou(u)
    await u.apasa(u.butoane('⬆ Încarcă')[0])
    expect(u.text()).toContain('Autorizația a fost modificată între timp')
    expect(s.m.size).toBe(0)
    expect(u.camp('Nr. autorizație').disabled).toBe(false)
    await u.apasa(u.butoane('⬆ Încarcă')[0])
    expect(x.st.invoke[1][1].cheie).not.toBe(x.st.invoke[0][1].cheie)
  })

  it('registrul local indisponibil: nimic trimis', async () => {
    const x = client()
    const u = await monteaza(<SectiuneNdt client={x.c} stocare={stocare({ refuza: true })} />)
    await completeazaNou(u)
    await u.apasa(u.butoane('⬆ Încarcă')[0])
    expect(u.text()).toContain('Nu pot ține evidența cererii')
    expect(x.st.invoke).toHaveLength(0)
  })

  it('(ecran r1) reconcilierea: stări acceptate explicit; doar rezultatul dovedit scoate cheia; rezervat → „Renunță” (abandon atomic); cheile altui cont neatinse', async () => {
    const vechi = new Date(Date.now() - 20 * 60 * 1000).toISOString()
    const s = stocare({ initial: Object.fromEntries([
      intr(UID, 'k1', 'Autorizație NDT RT nr. A'), intr(UID, 'k2', 'Autorizație NDT UT nr. B'), intr(UID, 'k3', 'Corectură C', vechi), intr(UID, 'k5', 'Corectură E'),
      intr(UID, 'k4', 'Fișier D'), intr(UID, 'k6', 'Fișier F'), intr(ALT_UID, 'k9', 'Al altui cont')]) })
    let abandon = 0
    const x = client({ rasp: {
      fn_ndt_aut_intentie: a => ({ k1: { data: { stare: 'aplicat' }, error: null }, k2: { data: { stare: 'rezervat' }, error: null },
        k3: { data: { stare: 'necunoscuta', expirata: true }, error: null }, k5: { data: { stare: 'necunoscuta', expirata: false }, error: null }, k4: { data: null, error: { code: '57014', message: 'timeout' } },
        k6: { data: { stare: 'ciudat' }, error: null } })[a.p_cheie],
      fn_ndt_aut_abandoneaza: a => { abandon++; return a.p_cheie === 'k2' ? { data: { stare: 'abandonat', motiv: 'renuntat', repetat: false }, error: null } : { data: null, error: null } },
    } })
    const u = await monteaza(<SectiuneNdt client={x.c} stocare={s} />)
    expect(u.text()).toContain('„Autorizație NDT RT nr. A”: s-a salvat.')
    expect(u.text()).toContain('„Autorizație NDT UT nr. B”: încărcare neterminată')
    expect(u.text()).toContain('„Corectură C”: nu a ajuns la server și nu mai poate ajunge (nimic salvat).')
    expect(u.text()).toContain('„Corectură E”: încă nu e înregistrată la server')
    expect(u.text()).toContain('„Fișier D”: starea nu a putut fi verificată acum')
    expect(u.text()).toContain('„Fișier F”: stare necunoscută')
    expect(u.text()).not.toContain('Al altui cont')
    expect(x.st.rpc.filter(r => r[0] === 'fn_ndt_aut_intentie').map(r => r[1].p_cheie)).not.toContain('k9')
    const rest = () => [...s.m.keys()].sort()
    expect(rest()).toEqual([`ctc_ndt_intentie:${UID}:k2`, `ctc_ndt_intentie:${UID}:k4`, `ctc_ndt_intentie:${UID}:k5`, `ctc_ndt_intentie:${UID}:k6`, `ctc_ndt_intentie:${ALT_UID}:k9`])
    // „Renunță” pe rezervare: abandonul atomic din BD, apoi cheia iese
    expect(u.butoane('Renunță')).toHaveLength(1)
    await u.apasa(u.butoane('Renunță')[0])
    expect(abandon).toBe(1)
    expect(x.st.rpc.find(r => r[0] === 'fn_ndt_aut_abandoneaza')[1]).toEqual({ p_cheie: 'k2' })
    expect(u.text()).toContain('Ai renunțat; nimic salvat.')
    expect(rest()).toEqual([`ctc_ndt_intentie:${UID}:k4`, `ctc_ndt_intentie:${UID}:k5`, `ctc_ndt_intentie:${UID}:k6`, `ctc_ndt_intentie:${ALT_UID}:k9`])
  })

  it('(ecran r2) NULL explicit / răspuns fără data / {} — oricât de veche e cheia după ceasul ecranului — o păstrează', async () => {
    const vechi = '2000-01-01T00:00:00.000Z'
    const s = stocare({ initial: Object.fromEntries([intr(UID, 'k1', 'A', vechi), intr(UID, 'k2', 'B', vechi), intr(UID, 'k3', 'C', vechi)]) })
    const x = client({ rasp: { fn_ndt_aut_intentie: a => ({ k1: { data: null, error: null }, k2: { error: null }, k3: { data: {}, error: null } })[a.p_cheie] } })
    const u = await monteaza(<SectiuneNdt client={x.c} stocare={s} />)
    expect(u.text()).not.toContain('nimic salvat')
    expect(s.m.size).toBe(3)
  })

  it('(ecran r3 P1) succes comis → răspuns pierdut → reluare refuzată (42501) = cheia RĂMÂNE; doar starea intenției (abandonat) o scoate', async () => {
    // corectura: prima încercare = necunoscut (timeout), reluarea = 42501 (dreptul retras între timp)
    let s = stocare()
    let n = 0
    let x = client({ rasp: { fn_ndt_aut_detalii: () => ({ data: DET, error: null }),
      fn_ndt_aut_corecteaza: () => (++n === 1 ? { data: null, error: { code: '57014', message: 'timeout' } } : { data: null, error: { code: '42501', message: 'fără drept' } }) } })
    let u = await monteaza(<SectiuneNdt client={x.c} stocare={s} />)
    await u.apasa(u.d.querySelector('[aria-label="Corectează RT-1"]'))
    await u.apasa(u.butoane('Salvează corecturile')[0])
    expect(s.m.size).toBe(1)
    await u.apasa(u.butoane('Reîncearcă identic')[0])
    expect(n).toBe(2)
    expect(s.m.size).toBe(1)
    expect(u.text()).toContain('o încercare anterioară are rezultat necunoscut')
    expect(u.butoane('Reîncearcă identic')).toHaveLength(1)
    // încărcarea prin edge: necunoscut (500) → reluare 403 = rămâne; a treia → 409 „abandonat” (starea intenției din jurnal) = iese
    s = stocare()
    x = client({ invoke: i => (i === 1 ? eroareEdge(500, { error: 'Eroare internă', necunoscut: true }) : i === 2 ? eroareEdge(403, { error: 'Fără drept de scriere în CTC' })
      : eroareEdge(409, { stare: 'abandonat', motiv: 'conflict', error: 'x' })) })
    u = await monteaza(<SectiuneNdt client={x.c} stocare={s} />)
    await completeazaNou(u)
    await u.apasa(u.butoane('⬆ Încarcă')[0])
    await u.apasa(u.butoane('Reîncearcă identic')[0])
    expect(s.m.size).toBe(1)
    await u.apasa(u.butoane('Reîncearcă identic')[0])
    expect(x.st.invoke.map(v => v[1].cheie).every(k => k === x.st.invoke[0][1].cheie)).toBe(true)
    expect(s.m.size).toBe(0)
    expect(u.text()).toContain('Autorizația a fost modificată între timp')
  })

  it('(ecran r3 P2) „Renunță” cu promisiune respinsă: butonul se eliberează, cheia rămâne; a doua încercare reușește', async () => {
    const s = stocare({ initial: Object.fromEntries([intr(UID, 'k2', 'Autorizație NDT UT nr. B')]) })
    let n = 0
    const x = client({ rasp: { fn_ndt_aut_intentie: () => ({ data: { stare: 'rezervat' }, error: null }),
      fn_ndt_aut_abandoneaza: () => { if (++n === 1) throw new Error('Failed to fetch'); return { data: { stare: 'abandonat', motiv: 'renuntat', repetat: false }, error: null } } } })
    const u = await monteaza(<SectiuneNdt client={x.c} stocare={s} />)
    await u.apasa(u.butoane('Renunță')[0])
    expect(u.text()).toContain('renunțarea nu a putut fi confirmată acum')
    expect(s.m.size).toBe(1)
    expect(u.butoane('Renunță')[0].disabled).toBe(false)
    await u.apasa(u.butoane('Renunță')[0])
    expect(n).toBe(2)
    expect(s.m.size).toBe(0)
  })

  it('(ecran r4 P2) renunțare suspendată → formular deschis / închis (reload) → respingerea veche → „Renunță” activ → renunțare nouă reușită', async () => {
    const s = stocare({ initial: Object.fromEntries([intr(UID, 'k2', 'Autorizație NDT UT nr. B')]) })
    let n = 0, respinge
    const x = client({ rasp: { fn_ndt_aut_intentie: () => ({ data: { stare: 'rezervat' }, error: null }),
      fn_ndt_aut_abandoneaza: () => (++n === 1 ? new Promise((_, rej) => { respinge = rej }) : { data: { stare: 'abandonat', motiv: 'renuntat', repetat: false }, error: null }) } })
    // rpc-ul fals întoarce Promise.resolve(r(arg)): o promisiune în promisiune se „aplatizează”, deci prima renunțare rămâne suspendată
    const u = await monteaza(<SectiuneNdt client={x.c} stocare={s} />)
    await u.apasa(u.butoane('Renunță')[0])
    expect(u.butoane('Se renunță…')).toHaveLength(1)
    await u.apasa(u.butoane('+ Încarcă autorizație')[0])
    await u.apasa(u.butoane('Închide')[0])          // reload → reconcilierea nouă găsește tot „rezervat”
    expect(u.butoane('Renunță')).toHaveLength(1)
    expect(u.butoane('Renunță')[0].disabled).toBe(false)
    respinge(new Error('Failed to fetch'))           // răspunsul vechi: ignorat
    await u.asteapta()
    expect(u.butoane('Renunță')[0].disabled).toBe(false)
    expect(s.m.size).toBe(1)
    await u.apasa(u.butoane('Renunță')[0])
    expect(n).toBe(2)
    expect(s.m.size).toBe(0)
    expect(u.text()).toContain('Ai renunțat; nimic salvat.')
  })

  it('(ecran r1) renunțarea neconfirmată (eroare / răspuns neașteptat) NU scoate cheia', async () => {
    const s = stocare({ initial: Object.fromEntries([intr(UID, 'k2', 'Autorizație NDT UT nr. B')]) })
    const x = client({ rasp: { fn_ndt_aut_intentie: () => ({ data: { stare: 'rezervat' }, error: null }), fn_ndt_aut_abandoneaza: () => ({ data: null, error: { code: '57014', message: 'timeout' } }) } })
    const u = await monteaza(<SectiuneNdt client={x.c} stocare={s} />)
    await u.apasa(u.butoane('Renunță')[0])
    expect(u.text()).toContain('renunțarea nu a putut fi confirmată acum')
    expect([...s.m.keys()]).toEqual([`ctc_ndt_intentie:${UID}:k2`])
  })

  it('(ecran r1) dublu-clic cât citirea PDF-ului întârzie = o singură intenție; închiderea înainte de rezolvare = zero trimiteri', async () => {
    // un PDF a cărui citire o eliberează testul (Blob real, ca FormData să-l accepte)
    const fisierLent = () => {
      let elibereaza
      const p = new Promise(r => { elibereaza = r })
      class Lent extends Blob { slice() { return { arrayBuffer: () => p.then(() => new TextEncoder().encode('%PDF-').buffer) } } }
      return { f: new Lent(['%PDF-1.7 lent'], { type: 'application/pdf' }), elibereaza }
    }
    const puneFisier = async (u, f) => {
      const el = u.camp('Fișier PDF')
      Object.defineProperty(el, 'files', { value: [f], configurable: true })
      el.dispatchEvent(new u.j.window.Event('change', { bubbles: true }))
      await u.asteapta()
    }
    let x = client()
    let u = await monteaza(<SectiuneNdt client={x.c} stocare={stocare()} />)
    await completeazaNou(u)
    let l = fisierLent()
    await puneFisier(u, l.f)
    const b = u.butoane('⬆ Încarcă')[0]
    b.dispatchEvent(new u.j.window.MouseEvent('click', { bubbles: true }))
    b.dispatchEvent(new u.j.window.MouseEvent('click', { bubbles: true }))
    await u.asteapta()
    l.elibereaza()
    await u.asteapta(); await u.asteapta()
    expect(x.st.invoke).toHaveLength(1)
    // închiderea formularului (demontarea) înainte de rezolvarea citirii: nimic nu mai pleacă
    x = client()
    u = await monteaza(<SectiuneNdt client={x.c} stocare={stocare()} />)
    await completeazaNou(u)
    l = fisierLent()
    await puneFisier(u, l.f)
    u.butoane('⬆ Încarcă')[0].dispatchEvent(new u.j.window.MouseEvent('click', { bubbles: true }))
    await u.asteapta()
    curata.pop()()   // demontarea
    l.elibereaza()
    await new Promise(r => setTimeout(r, 20))
    expect(x.st.invoke).toHaveLength(0)
  })

  it('(ecran r1) localStorage indisponibil (getter-ul aruncă) sau contul necunoscut: formularul nu cade, nimic trimis', async () => {
    let x = client()
    let u = await monteaza(<SectiuneNdt client={x.c} />)   // fără stocare injectată: jsdom pe about:blank aruncă SecurityError la window.localStorage
    await completeazaNou(u)
    await u.apasa(u.butoane('⬆ Încarcă')[0])
    expect(u.text()).toContain('Nu pot ține evidența cererii')
    expect(x.st.invoke).toHaveLength(0)
    x = client({ uid: null })
    u = await monteaza(<SectiuneNdt client={x.c} stocare={stocare()} />)
    await completeazaNou(u)
    await u.apasa(u.butoane('⬆ Încarcă')[0])
    expect(u.text()).toContain('Nu pot ține evidența cererii')
    expect(x.st.invoke).toHaveLength(0)
  })

  it('corectura: detaliile (versiunea), datele trimise normalizate cu versiunea; conflictul (PT409) = mesaj, registrul golit; istoricul se vede', async () => {
    const s = stocare()
    const x = client({ rasp: { fn_ndt_aut_detalii: () => ({ data: DET, error: null }),
      fn_ndt_aut_corecteaza: () => ({ data: null, error: { code: 'PT409', message: 'ndt: autorizația a fost modificată între timp; redeschide-o și reia corectura' } }) } })
    const u = await monteaza(<SectiuneNdt client={x.c} stocare={s} />)
    await u.apasa(u.d.querySelector('[aria-label="Corectează RT-1"]'))
    expect(x.st.rpc.find(r => r[0] === 'fn_ndt_aut_detalii')[1]).toEqual({ p_document_id: 1 })
    expect(u.camp('Nr. autorizație').value).toBe('RT-1')
    expect(u.text()).toContain('Încărcată de OFERTARE')
    expect(u.text()).toContain('CTC ADMIN · fișier înlocuit')
    expect(u.camp('Firma')).toBe(null)
    await u.scrie('Nr. autorizație', 'RT-1/c')
    await u.apasa(u.d.querySelector('[aria-label="fără expirare"]'))
    await u.apasa(u.butoane('Salvează corecturile')[0])
    const c = x.st.rpc.find(r => r[0] === 'fn_ndt_aut_corecteaza')[1]
    expect(c).toEqual({ p_cheie: c.p_cheie, p_document_id: 1, p_versiune: 'a'.repeat(32),
      p_date: { numar_document: 'RT-1/c', emitent: 'ISCIR', metoda: 'RT', data_emitere: '2025-01-10', data_valabilitate: null, fara_expirare: true } })
    expect(u.text()).toContain('autorizația a fost modificată între timp')
    expect(s.m.size).toBe(0)
    expect(u.butoane('Înlocuiește fișierul')[0].disabled).toBe(true)
  })

  it('fișierul înlocuit: cererea cu documentul și versiunea, fără date', async () => {
    const x = client({ rasp: { fn_ndt_aut_detalii: () => ({ data: DET, error: null }) } })
    const u = await monteaza(<SectiuneNdt client={x.c} stocare={stocare()} />)
    await u.apasa(u.d.querySelector('[aria-label="Corectează RT-1"]'))
    await u.fisier()
    await u.apasa(u.butoane('Înlocuiește fișierul')[0])
    const cerere = x.st.invoke[0][1]
    expect(cerere).toEqual({ cheie: cerere.cheie, document_id: 1, versiune: 'a'.repeat(32) })
  })
})
