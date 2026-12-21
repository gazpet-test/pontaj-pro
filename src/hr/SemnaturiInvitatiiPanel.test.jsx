// Test de componentă pentru „📱 Invitații pe telefon” (jsdom + react-dom, client Supabase FALS: nimic nu pleacă). jsdom nu e dependență a proiectului:
// se caută în node_modules sau în REDARI_JSDOM_DIR; fără el, suita e SĂRITĂ VIZIBIL (ca la InstruiriZilniceTab.test.jsx).
import React from 'react'
import { afterEach, describe, it, expect, vi } from 'vitest'
import { createRequire } from 'node:module'
import path from 'node:path'
vi.mock('../lib/supabase.js', () => ({ supabase: null }))
import SemnaturiInvitatiiPanel from './SemnaturiInvitatiiPanel.jsx'

let JSDOM = null
for (const s of [import.meta.url, process.env.REDARI_JSDOM_DIR && path.join(process.env.REDARI_JSDOM_DIR, 'package.json')].filter(Boolean)) { try { JSDOM = createRequire(s)('jsdom').JSDOM; break } catch { /* următoarea sursă */ } }
const MOTIV = 'SĂRIT: lipsește jsdom (rulează cu REDARI_JSDOM_DIR=<dir cu jsdom instalat>)'
if (!JSDOM) console.warn(`[SemnaturiInvitatiiPanel.test] ${MOTIV}`)
const dom = JSDOM ? describe : describe.skip

const rand = (id, stare, o = {}) => ({
  id, nume: `OM ${id}`, departament: 'Executie', mobil: true, telefon_mascat: '07** *** ' + String(id).padStart(3, '0'), optout: false, stare,
  activa_din_link: stare === 'aprobat', invitatii_active: 0, asteptare: null, invitatie: null, sms: null, ...o,
})
const LISTA = [rand(1, 'fara'), rand(2, 'expirat', { invitatie: { canal: 'sms', creat_la: '2026-12-01T08:00:00Z', expira_la: '2026-12-08T08:00:00Z', folosit_la: null, sms_stare: 'livrat' } }),
  rand(3, 'fara', { mobil: false, telefon_mascat: null }), rand(4, 'aprobat'),
  rand(5, 'asteptare', { asteptare: { id: 77, cale: '5/2026-12-21_abcdef12.png', la: '2026-12-21T09:00:00Z' } })]

function clientFals({ lista = LISTA, erori = {}, trimite = null, nivel = 'utilizator', esecCreare = 0 } = {}) {
  const apeluri = []
  let creari = 0
  return {
    apeluri,
    rpc: async (n, args) => {
      apeluri.push([n, args])
      if (erori[n]) return { data: null, error: erori[n] }
      if (n === 'fn_sms_nivel') return { data: nivel, error: null }
      // primele `esecCreare` creări: răspuns pierdut (eroare de rețea), ca la un timeout după scriere
      if (n === 'fn_hr_semnatura_sms_lot_creeaza' && !args.p_doar_preview && creari++ < esecCreare) return { data: null, error: { message: 'Failed to fetch' } }
      if (n === 'fn_hr_semnaturi_invitatii_lista') return { data: { total: lista.length, randuri: lista }, error: null }
      if (n === 'fn_hr_semnatura_sms_lot_creeaza') return { data: args.p_doar_preview
        ? { preview: true, lot_id: null, nr_destinatari: args.p_employee_ids.length, excluse_fara_mobil: 0, excluse_optout: 0, excluse_duplicat: 0, text_final: 'Gazpet: inregistreaza-ti semnatura in ERP (1 minut): <link> Link personal, 7 zile' }
        : { preview: false, lot_id: 'L1', nr_destinatari: args.p_employee_ids.length }, error: null }
      if (n === 'fn_sms_lot_destinatari') return { data: { lot_id: 'L1', versiune: 1, nr_destinatari: 2, destinatari: [{ mesaj_id: 'm1', nume: 'OM 1', telefon_mascat: '07** *** 001' }, { mesaj_id: 'm2', nume: 'OM 2', telefon_mascat: '07** *** 002' }] }, error: null }
      if (n === 'fn_sms_lot_aproba') return { data: { lot_id: 'L1', stare: 'aprobat' }, error: null }
      return { data: null, error: null }
    },
    functions: { invoke: async (n, o) => { apeluri.push(['functions:' + n, o?.body]); return trimite ? trimite() : { data: { ok: true, trimise: 2, esuate: 0, necunoscute: 0, motiv: 'gata' }, error: null } } },
    storage: { from: b => ({ createSignedUrl: async (cale, sec) => { apeluri.push(['storage', b, cale, sec]); return { data: { signedUrl: 'http://x/sem.png' }, error: null } } }) },
  }
}

let curata = []
afterEach(() => { curata.forEach(f => f()); curata = [] })
async function monteaza(client) {
  const j = new JSDOM('<!doctype html><div id="r"></div>', { pretendToBeVisual: true })
  const vechi = { window: globalThis.window, document: globalThis.document }
  Object.assign(globalThis, { window: j.window, document: j.window.document })
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  const { createRoot } = await import('react-dom/client')
  const act = React.act || (await import('react-dom/test-utils')).act
  const root = createRoot(j.window.document.getElementById('r'))
  const d = j.window.document
  const asteapta = async () => { await act(async () => { for (let i = 0; i < 40; i++) await Promise.resolve() }) }
  await act(async () => { root.render(<SemnaturiInvitatiiPanel client={client} />) }); await asteapta()
  curata.push(() => { act(() => root.unmount()); Object.assign(globalThis, vechi) })
  const q = s => d.querySelector(`[data-test="${s}"]`)
  const clic = ev => async el => { await act(async () => { el.dispatchEvent(new j.window.MouseEvent(ev, { bubbles: true })) }); await asteapta() }
  const apasa = clic('click')
  const apasaDublu = async el => { await act(async () => { el.dispatchEvent(new j.window.MouseEvent('click', { bubbles: true })); el.dispatchEvent(new j.window.MouseEvent('click', { bubbles: true })) }); await asteapta() }
  // jsdom nu descarcă imagini: evenimentul load / error al imaginii se trimite explicit
  const imagine = async tip => { await act(async () => { d.querySelector('img').dispatchEvent(new j.window.Event(tip)) }); await asteapta() }
  return { d, q, apasa, apasaDublu, asteapta, imagine, text: () => d.body.textContent }
}
const nr = (c, n) => c.apeluri.filter(a => a[0] === n).length

dom('SemnaturiInvitatiiPanel (jsdom + react-dom)', () => {
  it('lista din BD; implicit „fără semnătură” (aprobatul ascuns); fără mobil = nebifabil; „Retrimite” la expirat; „Verifică” la cel de verificat', async () => {
    const u = await monteaza(clientFals())
    expect(u.q('rand-1')).not.toBeNull(); expect(u.q('rand-4')).toBeNull()
    expect(u.q('bifa-3').disabled).toBe(true); expect(u.q('bifa-5').disabled).toBe(true); expect(u.q('bifa-1').disabled).toBe(false)
    expect(u.q('retrimite-2')).not.toBeNull(); expect(u.q('retrimite-1')).toBeNull()
    expect(u.q('verifica-5')).not.toBeNull()
    expect(u.q('trimite').disabled).toBe(true)
  })
  it('eroare la listă = mesaj vizibil, NU „niciun angajat”', async () => {
    const u = await monteaza(clientFals({ erori: { fn_hr_semnaturi_invitatii_lista: { code: '42501', message: 'fara drept: invitatiile de semnatura sunt ale HR' } } }))
    expect(u.q('eroare').textContent).toMatch(/dreptul/)
    expect(u.text()).not.toMatch(/Niciun angajat/)
  })
  it('răspuns trunchiat = eroare vizibilă', async () => {
    const c = clientFals(); const rpc = c.rpc
    c.rpc = async (n, a) => (n === 'fn_hr_semnaturi_invitatii_lista' ? { data: { total: 9, randuri: LISTA }, error: null } : rpc(n, a))
    const u = await monteaza(c)
    expect(u.q('eroare').textContent).toMatch(/incompletă/)
  })
  it('fluxul: bife → previzualizare → lot (lista fixată) → aprobă + trimite (o singură dată, chiar la dublu-click) → rezultat', async () => {
    const c = clientFals(); const u = await monteaza(c)
    await u.apasa(u.q('bifa-2')); await u.apasa(u.q('bifa-1'))
    expect(u.q('trimite').textContent).toMatch(/\(2\)/)
    await u.apasa(u.q('trimite'))
    expect(c.apeluri.find(a => a[0] === 'fn_hr_semnatura_sms_lot_creeaza')[1]).toEqual({ p_employee_ids: [1, 2], p_doar_preview: true })
    expect(u.text()).toMatch(/\[link personal\]/)
    expect(u.text()).not.toMatch(/<link>/)
    await u.apasaDublu(u.q('creeaza-lot'))
    const creari = c.apeluri.filter(a => a[0] === 'fn_hr_semnatura_sms_lot_creeaza' && a[1].p_doar_preview === false)
    expect(creari).toHaveLength(1)
    expect(creari[0][1]).toMatchObject({ p_employee_ids: [1, 2] })
    expect(creari[0][1].p_cheie).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/)
    expect(u.text()).toMatch(/OM 1/)
    await u.apasaDublu(u.q('aproba-trimite'))
    expect(nr(c, 'fn_sms_lot_aproba')).toBe(1)
    expect(c.apeluri.find(a => a[0] === 'fn_sms_lot_aproba')[1]).toEqual({ p_lot_id: 'L1', p_versiune: 1 })
    expect(c.apeluri.filter(a => a[0] === 'functions:sms-trimite')).toEqual([['functions:sms-trimite', { lot_id: 'L1' }]])
    expect(u.q('rezultat').textContent).toMatch(/Trimise: 2/)
  })
  it('trimitere fără răspuns = „NU știm”, fără reîncercare automată', async () => {
    const c = clientFals({ trimite: () => ({ data: null, error: new Error('Failed to fetch') }) }); const u = await monteaza(c)
    await u.apasa(u.q('retrimite-2'))
    await u.apasa(u.q('creeaza-lot'))
    await u.apasa(u.q('aproba-trimite'))
    expect(u.q('rezultat').textContent).toMatch(/NU știm/)
    expect(nr(c, 'functions:sms-trimite')).toBe(1)
  })
  it('fără nivel SMS: crearea lotului e refuzată de BD, mesajul spune ce lipsește; nimic aprobat / trimis', async () => {
    const c = clientFals({ erori: { fn_hr_semnatura_sms_lot_creeaza: { code: '42501', message: 'sms: nu ai acces la modulul SMS (owner sau nivelul utilizator / test, acordat de Razvan)' } } })
    const u = await monteaza(c)
    await u.apasa(u.q('bifa-1')); await u.apasa(u.q('trimite'))
    expect(u.q('eroare').textContent).toMatch(/modulul SMS/)
    expect(nr(c, 'fn_sms_lot_aproba') + nr(c, 'functions:sms-trimite')).toBe(0)
  })
  it('crearea reîncercată după un răspuns pierdut refolosește ACEEAȘI cheie (L04); o fereastră nouă = cheie nouă', async () => {
    const c = clientFals({ esecCreare: 1 }); const u = await monteaza(c)
    await u.apasa(u.q('bifa-1')); await u.apasa(u.q('trimite'))
    await u.apasa(u.q('creeaza-lot'))
    expect(u.q('eroare').textContent).toMatch(/Failed to fetch/)
    await u.apasa(u.q('creeaza-lot'))
    const chei = c.apeluri.filter(a => a[0] === 'fn_hr_semnatura_sms_lot_creeaza' && a[1].p_doar_preview === false).map(a => a[1].p_cheie)
    expect(chei).toHaveLength(2)
    expect(chei[1]).toBe(chei[0])
    expect(u.q('aproba-trimite')).not.toBeNull()
  })
  it('nivelul SMS nu se poate citi: mesaj vizibil, trimiterea rămâne activă (BD-ul decide)', async () => {
    const c = clientFals({ erori: { fn_sms_nivel: { message: 'Failed to fetch' } } }); const u = await monteaza(c)
    expect(u.q('nivel-eroare')).not.toBeNull()
    expect(u.q('fara-sms')).toBeNull()
    await u.apasa(u.q('bifa-1'))
    expect(u.q('trimite').disabled).toBe(false)
  })
  it('SMS în coadă cu ultimul mesaj anulat: detaliul „lot SMS” nu contrazice starea', async () => {
    const lista = [rand(1, 'sms_in_coada', { sms: { stare: 'anulat', lot_stare: 'anulat', la: '2026-12-21T09:00:00Z' } })]
    const u = await monteaza(clientFals({ lista }))
    expect(u.q('rand-1').textContent).not.toMatch(/anulat/)
  })
  it('fără acces SMS: lista și verificarea merg, trimiterea e oprită și explicată (fără „Retrimite”)', async () => {
    const c = clientFals({ nivel: null }); const u = await monteaza(c)
    expect(u.q('fara-sms')).not.toBeNull()
    await u.apasa(u.q('bifa-1'))
    expect(u.q('trimite').disabled).toBe(true)
    expect(u.q('retrimite-2')).toBeNull()
    expect(u.q('verifica-5')).not.toBeNull()
  })
  it('verificarea: imaginea din hr-semnaturi (URL semnat); butoanele DOAR după ce imaginea s-a încărcat; „Aprobă” = confirmarea rândului previzualizat, o singură dată', async () => {
    const c = clientFals(); const u = await monteaza(c)
    const inainte = nr(c, 'fn_hr_semnaturi_invitatii_lista')
    await u.apasa(u.q('verifica-5'))
    expect(c.apeluri.find(a => a[0] === 'storage')).toEqual(['storage', 'hr-semnaturi', '5/2026-12-21_abcdef12.png', 300])
    expect(u.d.querySelector('img').getAttribute('src')).toBe('http://x/sem.png')
    expect(u.q('aproba-semnatura').disabled).toBe(true)
    expect(u.q('respinge-semnatura').disabled).toBe(true)
    await u.apasa(u.q('aproba-semnatura'))
    expect(nr(c, 'fn_instruiri_semnatura_confirma')).toBe(0)
    await u.imagine('load')
    expect(u.q('aproba-semnatura').disabled).toBe(false)
    await u.apasaDublu(u.q('aproba-semnatura'))
    expect(c.apeluri.filter(a => a[0] === 'fn_instruiri_semnatura_confirma')).toEqual([['fn_instruiri_semnatura_confirma', { p_asteptare_id: 77 }]])
    expect(nr(c, 'fn_hr_semnaturi_invitatii_lista')).toBeGreaterThan(inainte)
    expect(u.q('aproba-semnatura')).toBeNull()
  })
  it('imaginea nu se încarcă: eroare vizibilă, aprobarea rămâne oprită', async () => {
    const c = clientFals(); const u = await monteaza(c)
    await u.apasa(u.q('verifica-5'))
    await u.imagine('error')
    expect(u.q('eroare').textContent).toMatch(/nu s-a putut încărca/)
    expect(u.q('aproba-semnatura').disabled).toBe(true)
    await u.apasa(u.q('aproba-semnatura'))
    expect(nr(c, 'fn_instruiri_semnatura_confirma')).toBe(0)
  })
})
