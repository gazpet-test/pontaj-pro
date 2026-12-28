// Loturi: butoanele de setare și de triere doar pentru cine are dreptul (jurnal 28.12: un editor Ofertare fără drept a primit 3 refuzuri).
// Regula serverului: fn_ofertare_source_pack_poate_decide(p_licitatie_id) — aceeași pe fn_ofertare_licitatie_loturi_seteaza și pe
// fn_ofertare_documente_lot_seteaza (20261024b). Ecranul montat pe un client Supabase FALS; jsdom nu e dependență → fără el suita e SĂRITĂ VIZIBIL.
import React from 'react'
import { afterEach, describe, it, expect, vi } from 'vitest'
import { createRequire } from 'node:module'
import path from 'node:path'

const st = vi.hoisted(() => ({ cereri: [], drept: null, amanaDrept: null, stare: 'neinitializat', rpcRaspuns: {}, nDocs: 1 }))
vi.mock('./lib/supabase.js', () => ({ supabase: clientFals(st) }))
import OfertareLoturi, { stareDrept, textFaraDreptLoturi, textFaraDreptTriere } from './OfertareLoturi.jsx'

const LIC = 103
const doc = (id, nume) => ({ id, licitatie_id: LIC, nume_original: nume, tip: 'caiet', status_procesare: 'procesat', lot_stare: 'necunoscut', lot_nota: null, lot_setat_la: null })
// primul document e „Caiet de sarcini”; restul (pentru trierea pe mai multe bucăți de 500) au nume generice
const docsAll = () => [doc(11, 'Caiet de sarcini.pdf'), ...Array.from({ length: st.nDocs - 1 }, (_, i) => doc(1000 + i, `Anexa ${i + 1}.pdf`))]
const LOTURI = [{ licitatie_id: LIC, nr: 1, denumire: 'Lot 1', valoare: null, participam: true }]

function clientFals(s) {
  const cerere = (sursa, rezultat) => {
    const b = {
      select: () => b, eq: () => b, order: () => b, range: () => b, maybeSingle: () => b,
      then: (ok, ko) => { s.cereri.push(sursa); return Promise.resolve().then(rezultat).then(ok, ko) },
    }
    return b
  }
  const tabel = t => () => {
    if (t === 'v_ofertare_loturi_triere') return { data: { licitatie_id: LIC, stare_loturi: s.stare, documente: 1, procesabile: 0, in_afara_loturilor: 0, de_triat: 1, blocate_alt_motiv: 0 }, error: null }
    if (t === 'ofertare_licitatie_loturi') return { data: s.stare === 'are_loturi' ? LOTURI : [], error: null }
    if (t === 'ofertare_documente_atribuire') return { data: docsAll(), error: null }
    return { data: [], error: null }
  }
  return {
    from: t => cerere(`from:${t}`, tabel(t)),
    rpc: (fn, args) => cerere(`rpc:${fn}`, () => {
      if (fn === 'fn_ofertare_eligibilitate') return { data: docsAll().map(d => ({ document_id: d.id, eligibil: false, motiv: s.stare === 'neinitializat' ? 'loturi_neinitializate' : 'de_triat' })), error: null }
      if (fn === 'fn_ofertare_source_pack_poate_decide') {
        expect(args).toEqual({ p_licitatie_id: LIC })
        const r = () => (s.drept?.eroare ? { data: null, error: { message: s.drept.eroare } } : { data: s.drept, error: null })
        if (s.amanaDrept) { const h = s.amanaDrept; s.amanaDrept = null; return new Promise(res => { h.elibereaza = () => res(r()) }) }
        return r()
      }
      if (s.rpcRaspuns[fn]) return s.rpcRaspuns[fn](args)
      return { data: { ok: true, documente: 1 }, error: null }
    }),
  }
}

let JSDOM = null
const surse = [import.meta.url, process.env.REDARI_JSDOM_DIR && path.join(process.env.REDARI_JSDOM_DIR, 'package.json')].filter(Boolean)
for (const x of surse) { try { JSDOM = createRequire(x)('jsdom').JSDOM; break } catch { /* următoarea sursă */ } }
if (!JSDOM) console.warn('[OfertareLoturi.drept.test] SĂRIT: lipsește jsdom (nu e dependență a proiectului; rulează cu REDARI_JSDOM_DIR=<dir cu jsdom instalat>)')
const dom = JSDOM ? describe : describe.skip

let curata = []
afterEach(() => { [...curata].reverse().forEach(f => f()); curata = []; Object.assign(st, { cereri: [], drept: null, amanaDrept: null, stare: 'neinitializat', rpcRaspuns: {}, nDocs: 1 }) })

async function monteaza(props = {}) {
  const j = new JSDOM('<!doctype html><div id="r"></div>', { pretendToBeVisual: true })
  const vechi = { window: globalThis.window, document: globalThis.document }
  Object.assign(globalThis, { window: j.window, document: j.window.document })
  j.window.confirm = () => true
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  const { createRoot } = await import('react-dom/client')
  const act = React.act
  const root = createRoot(j.window.document.getElementById('r'))
  const asteapta = async () => { await act(async () => { for (let i = 0; i < 200; i++) await Promise.resolve() }) }
  const randeaza = async p => { await act(async () => { root.render(<OfertareLoturi licitatieId={LIC} profileId="u1" responsabilNume="POPESCU ION" {...p} />) }); await asteapta() }
  await randeaza(props)
  let montat = true
  const demonteaza = () => { if (montat) { montat = false; act(() => root.unmount()) } }
  curata.push(() => { demonteaza(); Object.assign(globalThis, vechi) })
  const d = j.window.document
  const apasa = async b => { await act(async () => { b.dispatchEvent(new j.window.MouseEvent('click', { bubbles: true })) }); await asteapta() }
  const btn = sel => d.querySelector(sel)
  const scrieri = () => st.cereri.filter(c => c === 'rpc:fn_ofertare_licitatie_loturi_seteaza' || c === 'rpc:fn_ofertare_documente_lot_seteaza')
  const citiriDrept = () => st.cereri.filter(c => c === 'rpc:fn_ofertare_source_pack_poate_decide').length
  const bifeazaPrimul = async () => apasa([...d.querySelectorAll('label')].find(l => l.textContent.includes('Caiet de sarcini')).querySelector('input[type=checkbox]'))
  const selecteazaToate = async () => apasa([...d.querySelectorAll('button')].find(b => b.textContent.includes('selectează toate cele')))
  return { d, act, asteapta, apasa, btn, scrieri, citiriDrept, randeaza, bifeazaPrimul, selecteazaToate, demonteaza, text: () => d.body.textContent }
}

describe('Loturi — starea dreptului (funcții pure)', () => {
  it('doar true pe aceeași licitație și același cont deschide; altfel verific / refuz / eroare', () => {
    expect(stareDrept(null, LIC, 'u1')).toBe('verific')
    expect(stareDrept({ licId: LIC, uid: 'u1', permis: true }, LIC, 'u1')).toBe('permis')
    expect(stareDrept({ licId: LIC, uid: 'u1', permis: false }, LIC, 'u1')).toBe('refuz')
    expect(stareDrept({ licId: LIC, uid: 'u1', eroare: 'x' }, LIC, 'u1')).toBe('eroare')
    expect(stareDrept({ licId: 102, uid: 'u1', permis: true }, LIC, 'u1')).toBe('verific')     // altă licitație = necitit
    expect(stareDrept({ licId: LIC, uid: 'u2', permis: true }, LIC, 'u1')).toBe('verific')     // alt cont = necitit
  })
  it('textul spune cine setează, cu numele responsabilului doar dacă e cunoscut', () => {
    expect(textFaraDreptLoturi(null)).toBe('Loturile le setează responsabilul licitației sau un administrator Ofertare')
    expect(textFaraDreptLoturi('  ')).toBe('Loturile le setează responsabilul licitației sau un administrator Ofertare')
    expect(textFaraDreptLoturi('POPESCU ION')).toBe('Loturile le setează responsabilul licitației (POPESCU ION) sau un administrator Ofertare')
    expect(textFaraDreptTriere('POPESCU ION')).toContain('responsabilul licitației (POPESCU ION) sau un administrator Ofertare')
  })
})

dom('Loturi — butoanele de setare după drept', () => {
  it('fără drept: „Fără loturi” / „Are loturi” dezactivate, cu motivul și numele responsabilului; click-ul nu cere nimic serverului', async () => {
    st.drept = false
    const { btn, apasa, scrieri, text, d } = await monteaza()
    const fara = btn('[data-lot-buton=fara]'), are = btn('[data-lot-buton=are]')
    expect(fara.disabled).toBe(true); expect(are.disabled).toBe(true)
    expect(fara.title).toBe('Loturile le setează responsabilul licitației (POPESCU ION) sau un administrator Ofertare')
    expect(d.querySelector('[data-lot-drept=refuz]').textContent).toContain('Loturile le setează responsabilul licitației (POPESCU ION) sau un administrator Ofertare')
    await apasa(fara); await apasa(are)
    expect(scrieri()).toEqual([])
    expect(text()).not.toContain('Lista loturilor')   // editorul nu se deschide
  })
  it('cu drept: butoanele active, „Fără loturi” cheamă RPC-ul', async () => {
    st.drept = true
    const { btn, apasa, scrieri, d } = await monteaza()
    expect(btn('[data-lot-buton=fara]').disabled).toBe(false); expect(btn('[data-lot-buton=are]').disabled).toBe(false)
    expect(d.querySelector('[data-lot-drept]')).toBe(null)
    await apasa(btn('[data-lot-buton=fara]'))
    expect(scrieri()).toEqual(['rpc:fn_ofertare_licitatie_loturi_seteaza'])
  })
  it('dreptul necitit: butoanele AȘTEAPTĂ („se verifică”), fără mesaj de eroare sau de refuz; apoi se deschid', async () => {
    st.drept = true; st.amanaDrept = {}
    const h = st.amanaDrept
    const { btn, d, asteapta, act } = await monteaza()
    expect(btn('[data-lot-buton=fara]').disabled).toBe(true)
    expect(d.querySelector('[data-lot-drept=verific]')).not.toBe(null)
    expect(d.querySelector('[data-lot-drept=refuz]')).toBe(null); expect(d.querySelector('[data-lot-drept=eroare]')).toBe(null)
    await act(async () => { h.elibereaza() }); await asteapta()
    expect(btn('[data-lot-buton=fara]').disabled).toBe(false)
  })
  it('eroare la citirea dreptului: afișată (nu „n-ai drept”), butoanele blocate; „↻ Reîncearcă” recitește', async () => {
    st.drept = { eroare: 'timeout' }
    const { btn, d, apasa, citiriDrept } = await monteaza()
    const e = d.querySelector('[data-lot-drept=eroare]')
    expect(e.textContent).toContain('nu s-a putut verifica: timeout')
    expect(d.querySelector('[data-lot-drept=refuz]')).toBe(null)
    expect(btn('[data-lot-buton=fara]').disabled).toBe(true)
    const n = citiriDrept()
    st.drept = true
    await apasa([...e.querySelectorAll('button')].find(b => b.textContent.includes('Reîncearcă')))
    expect(citiriDrept()).toBe(n + 1)
    expect(btn('[data-lot-buton=fara]').disabled).toBe(false)
  })
  it('răspuns fără eroare dar ne-boolean (null): NECUNOSCUT → eroare afișată, nu „n-ai drept” (review jak r1 P2)', async () => {
    for (const v of [null, 'true', 1]) {
      st.drept = v
      const { d, btn } = await monteaza()
      expect(d.querySelector('[data-lot-drept=eroare]')?.textContent, String(v)).toContain('răspuns neașteptat de la server')
      expect(d.querySelector('[data-lot-drept=refuz]')).toBe(null)
      expect(btn('[data-lot-buton=fara]').disabled).toBe(true)
      ;[...curata].reverse().forEach(f => f()); curata = []
    }
  })
  it('alt cont pe același ecran: dreptul vechi nu se folosește cât cel nou nu e citit', async () => {
    st.drept = true
    const { btn, randeaza, asteapta, act } = await monteaza()
    expect(btn('[data-lot-buton=fara]').disabled).toBe(false)
    st.drept = false; st.amanaDrept = {}
    const h = st.amanaDrept
    await randeaza({ profileId: 'u2' })
    expect(btn('[data-lot-buton=fara]').disabled).toBe(true)
    await act(async () => { h.elibereaza() }); await asteapta()
    expect(btn('[data-lot-buton=fara]').disabled).toBe(true)
  })
  it('refuz 42501 de la server (dreptul s-a schimbat între timp): mesajul se afișează și dreptul se recitește → butoanele se blochează', async () => {
    st.drept = true
    st.rpcRaspuns.fn_ofertare_licitatie_loturi_seteaza = () => { st.drept = false; return { data: null, error: { code: '42501', message: 'Doar owner-ul, responsabilul licitației sau un admin Ofertare setează loturile' } } }
    const { btn, apasa, text, citiriDrept } = await monteaza()
    const n = citiriDrept()
    await apasa(btn('[data-lot-buton=fara]'))
    expect(text()).toContain('🔒 Doar owner-ul, responsabilul licitației sau un admin Ofertare setează loturile')
    expect(citiriDrept()).toBe(n + 1)
    expect(btn('[data-lot-buton=fara]').disabled).toBe(true)
  })
  it('licitația „are loturi”, fără drept: lista se vede doar de citit (câmpuri și „Salvează” dezactivate)', async () => {
    st.drept = false; st.stare = 'are_loturi'
    const { btn, d, text } = await monteaza()
    expect(text()).toContain('Lista loturilor')
    expect(btn('[data-lot-buton=salveaza]').disabled).toBe(true)
    expect(text()).toContain('lista e doar de citit')
    const campuri = [...d.querySelectorAll('input')].filter(i => i.value === 'Lot 1' || i.value === '1')
    expect(campuri.length).toBeGreaterThan(0)
    for (const i of campuri) expect(i.disabled).toBe(true)
  })
})

dom('Loturi — trierea documentelor după drept (aceeași regulă pe fn_ofertare_documente_lot_seteaza)', () => {
  it('fără drept: Comun / Lot / Resetează dezactivate, cu motivul; nimic trimis', async () => {
    st.drept = false; st.stare = 'are_loturi'
    const { d, btn, apasa, scrieri, bifeazaPrimul } = await monteaza()
    await bifeazaPrimul()
    expect(d.querySelector('[data-triere-drept=refuz]').textContent).toContain('Trierea documentelor pe loturi o face responsabilul licitației (POPESCU ION) sau un administrator Ofertare')
    for (const k of ['comun', 'lot', 'reseteaza']) expect(btn(`[data-triere-buton=${k}]`).disabled).toBe(true)
    expect(btn('[data-triere-lot="1"]').disabled).toBe(true)   // review jak r1 P2: și bifele de alegere a lotului
    await apasa(btn('[data-triere-buton=comun]')); await apasa(btn('[data-triere-buton=reseteaza]'))
    expect(scrieri()).toEqual([])
  })
  it('cu drept: Comun trimite trierea', async () => {
    st.drept = true; st.stare = 'are_loturi'
    const { d, btn, apasa, scrieri, bifeazaPrimul } = await monteaza()
    await bifeazaPrimul()
    expect(d.querySelector('[data-triere-drept]')).toBe(null)
    expect(btn('[data-triere-buton=comun]').disabled).toBe(false)
    expect(btn('[data-triere-lot="1"]').disabled).toBe(false)
    await apasa(btn('[data-triere-buton=comun]'))
    expect(scrieri()).toEqual(['rpc:fn_ofertare_documente_lot_seteaza'])
  })

  // review jak r1 P1 (L24): trierea pe bucăți (500 / apel) se oprește dacă ecranul se schimbă între bucăți
  const trierePeBucati = async (schimba) => {
    st.drept = true; st.stare = 'are_loturi'; st.nDocs = 600
    const h = {}; let apeluri = 0
    st.rpcRaspuns.fn_ofertare_documente_lot_seteaza = a => { apeluri++
      return apeluri === 1 ? new Promise(res => { h.elibereaza = () => res({ data: { ok: true, documente: a.p_document_ids.length }, error: null }) })
        : { data: { ok: true, documente: a.p_document_ids.length }, error: null } }
    const m = await monteaza()
    await m.selecteazaToate()
    expect(m.text()).toContain('600 selectate')
    await m.apasa(m.btn('[data-triere-buton=comun]'))   // prima bucată rămâne în zbor
    expect(apeluri).toBe(1)
    await schimba(m)
    await m.act(async () => { h.elibereaza() }); await m.asteapta()
    return { m, apeluri: () => apeluri }
  }
  it('fără schimbare: ambele bucăți pleacă (controlul pozitiv al testelor de mai jos)', async () => {
    const { m, apeluri } = await trierePeBucati(async () => {})
    expect(apeluri()).toBe(2)
    expect(m.text()).toContain('✅ 600 documente comune')
  })
  it('alt cont în timpul primei bucăți: a doua NU mai pleacă, nimic din rezultatul vechi nu se afișează', async () => {
    const { m, apeluri } = await trierePeBucati(async (m) => { st.amanaDrept = {}; await m.randeaza({ profileId: 'u2' }) })
    expect(apeluri()).toBe(1)
    expect(m.text()).not.toContain('documente comune')
    expect(m.text()).not.toContain('aplic ')   // „ocupat” eliberat
  })
  it('A → B → A în timpul primei bucăți (cheia redevine egală): a doua NU mai pleacă, nimic vechi afișat (review jak r2 P1)', async () => {
    const { m, apeluri } = await trierePeBucati(async (m) => { await m.randeaza({ profileId: 'u2' }); await m.randeaza({ profileId: 'u1' }) })
    expect(apeluri()).toBe(1)
    expect(m.text()).not.toContain('documente comune')
    expect(m.text()).not.toContain('aplic ')
  })
  it('ecranul închis în timpul primei bucăți: a doua NU mai pleacă', async () => {
    const { apeluri } = await trierePeBucati(async (m) => { m.demonteaza() })
    expect(apeluri()).toBe(1)
  })
  it('dreptul necitit: trierea așteaptă („se verifică”), nu arată refuz', async () => {
    st.drept = true; st.stare = 'are_loturi'; st.amanaDrept = {}
    const { d, btn, bifeazaPrimul } = await monteaza()
    await bifeazaPrimul()
    expect(d.querySelector('[data-triere-drept=verific]')).not.toBe(null)
    expect(btn('[data-triere-buton=reseteaza]').disabled).toBe(true)
  })
})
