// Test de componentă pentru EmiteFacturaModal (TabSituatiiPlata.jsx): cota 0 a reținerilor rămâne 0 de la încărcare la factură.
// (1) linii salvate cu 0 (număr și text) → ecranul arată TVA doar pe brut, factura scrisă are EXACT totalurile din ecran,
//     iar avertismentul de cote diferite apare fără să blocheze emiterea;
// (2) linii noi (generate din situație + una adăugată cu 0%) → rândurile scrise în BD păstrează 0, iar reîncărcarea
//     exact a acelor rânduri dă aceeași factură.
// Modalul real montat cu react-dom în jsdom, client Supabase FALS. Sume inventate.
// jsdom nu e dependență a proiectului: se caută în node_modules sau în REDARI_JSDOM_DIR; fără el suita e SĂRITĂ VIZIBIL.
import React from 'react'
import { afterEach, describe, it, expect, vi } from 'vitest'
import { createRequire } from 'node:module'
import path from 'node:path'

const h = vi.hoisted(() => ({ client: null }))
vi.mock('@supabase/supabase-js', () => ({
  createClient: () => ({ from: (...a) => h.client.from(...a), rpc: (...a) => h.client.rpc(...a) }),
}))
vi.mock('./lib/storageRls.js', () => ({ instrumenteazaStorageRls: c => c }))
vi.mock('./lib/sesiuneCereri.js', () => ({ optiuniClient: () => ({}) }))
vi.mock('react-router-dom', () => ({ useNavigate: () => () => {} }))
import { EmiteFacturaModal } from './TabSituatiiPlata.jsx'

let JSDOM = null
const surse = [import.meta.url, process.env.REDARI_JSDOM_DIR && path.join(process.env.REDARI_JSDOM_DIR, 'package.json')].filter(Boolean)
for (const s of surse) { try { JSDOM = createRequire(s)('jsdom').JSDOM; break } catch { /* următoarea sursă */ } }
const MOTIV_SARIT = 'SĂRIT: lipsește jsdom (nu e dependență a proiectului; rulează cu REDARI_JSDOM_DIR=<dir cu jsdom instalat>)'
if (!JSDOM) console.warn(`[TabSituatiiPlataTva.test] ${MOTIV_SARIT}`)
const dom = JSDOM ? describe : describe.skip
const numeDom = t => (JSDOM ? t : `${t} — ${MOTIV_SARIT}`)

// Formatul banilor din ecran (RON, 2 zecimale), refăcut independent în test
const lei = v => new Intl.NumberFormat('ro-RO', { style: 'currency', currency: 'RON', minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(v)

const SL = { id: 31, nr_situatie: 'SL TEST 1', luna: 11, an: 2026, valoare_baza_lei: 8000, valoare_ajustare_lei: 0, certificat_plata_valoare: 0 }
const PROIECT = { id: 501, beneficiar: 'BENEFICIAR TEST SA', cod_intern: 'TEST' }

// Serverul fals: liniiBD = rândurile întoarse de executie_situatii_plata_linii; reține fiecare scriere
// insertLinii(c) = răspunsul la scrierea rândurilor situației după emitere (implicit reușită; poate întoarce o eroare sau respinge)
// insertFactura(n) / updateSL() = răspunsurile la scrierea facturii (a n-a încercare) și la trecerea situației în „facturată”
function serverFals(liniiBD, {
  insertLinii = () => ({ data: null, error: null, status: 201 }),
  insertFactura = () => ({ data: { id: 77 }, error: null, status: 201 }),
  updateSL = () => ({ data: null, error: null, status: 204 }),
} = {}) {
  const st = { cereri: [] }
  const client = {
    from: tabel => {
      const c = { tabel, filtre: {}, op: 'select' }
      const q = {
        select: () => q, order: () => q, single: () => q,
        eq: (k, v) => { c.filtre[k] = v; return q },
        insert: p => { c.op = 'insert'; c.payload = p; return q },
        update: p => { c.op = 'update'; c.payload = p; return q },
        then: (res, rej) => {
          st.cereri.push(c)
          let r = { data: null, error: null, status: 204 }
          if (c.op === 'select' && tabel === 'executie_situatii_plata_linii') r = { data: liniiBD, error: null, status: 200 }
          else if (tabel === 'facturi_emise' && c.op === 'insert') r = insertFactura(st.cereri.filter(x => x.tabel === 'facturi_emise' && x.op === 'insert').length)
          else if (tabel === 'executie_situatii_plata' && c.op === 'update') r = updateSL()
          else if (tabel === 'executie_situatii_plata_linii' && c.op === 'insert') r = insertLinii(c)
          return Promise.resolve(r).then(res, rej)
        },
      }
      return q
    },
    rpc: fn => { st.cereri.push({ rpc: fn }); return Promise.resolve({ data: 9002, error: null }) },
  }
  return { client, st, scrieri: (tabel, op) => st.cereri.filter(c => c.tabel === tabel && c.op === op) }
}

let curata = []
afterEach(() => { curata.splice(0).reverse().forEach(f => f()) })

async function monteaza(client) {
  h.client = client
  const j = new JSDOM('<!doctype html><div id="r"></div>', { pretendToBeVisual: true })
  const vechi = { window: globalThis.window, document: globalThis.document }
  const alert = vi.fn()
  j.window.alert = alert
  Object.assign(globalThis, { window: j.window, document: j.window.document })
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  const { createRoot } = await import('react-dom/client')
  const act = React.act || (await import('react-dom/test-utils')).act
  const root = createRoot(j.window.document.getElementById('r'))
  const d = j.window.document
  const toast = vi.fn(), onSuccess = vi.fn()
  const asteapta = async () => { await act(async () => { for (let i = 0; i < 60; i++) await Promise.resolve() }) }
  await act(async () => {
    root.render(<EmiteFacturaModal sl={SL} proiectDate={PROIECT} onClose={() => {}} onSuccess={onSuccess} showToast={toast} />)
  })
  await asteapta()
  curata.push(() => { act(() => root.unmount()); Object.assign(globalThis, vechi) })
  const buton = text => [...d.querySelectorAll('button')].find(x => x.textContent.includes(text)) || null
  // Rândul de totaluri cu eticheta dată → textul sumei
  const total = eticheta => {
    const rand = [...d.querySelectorAll('div')].find(x => x.children.length === 2 && x.children[0].textContent === eticheta)
    return rand ? rand.children[1].textContent : null
  }
  // Schimbare de valoare ca de la tastatură (setter-ul nativ + evenimentul ferestrei jsdom, ca React să-l vadă)
  const seteaza = async (el, valoare, ev) => {
    const proto = el.tagName === 'SELECT' ? j.window.HTMLSelectElement.prototype : j.window.HTMLInputElement.prototype
    Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, String(valoare))
    await act(async () => { el.dispatchEvent(new j.window.Event(ev, { bubbles: true })) })
  }
  const emite = async () => { await act(async () => { buton('📄 Emite').click() }); await asteapta() }
  const coteTva = () => [...d.querySelectorAll('select')].filter(s => s.textContent.includes('% TVA'))   // fără selectorul de serie
  const apasa = async text => { await act(async () => { buton(text).click() }) }
  const apasaDeDouaOri = async b => { await act(async () => { b.click(); b.click() }); await asteapta() }
  return { d, buton, total, seteaza, emite, apasa, apasaDeDouaOri, coteTva, toast, onSuccess, alert }
}

const RETINERI_BD = [
  { id: 1, sl_id: 31, ord: 1, tip: 'lucr_cm', denumire: 'Prestări servicii test', valoare: 100000, um: 'buc', cantitate: 1, tva_pct: 21, sursa: 'xls' },
  { id: 2, sl_id: 31, ord: 2, tip: 'retinere', denumire: 'Reținere GBE test', valoare: -5000, um: 'buc', cantitate: 1, tva_pct: 0, sursa: 'xls' },
  { id: 3, sl_id: 31, ord: 3, tip: 'retinere', denumire: 'Reținere CAR test', valoare: -300, um: 'buc', cantitate: 1, tva_pct: '0', sursa: 'xls' },
]

dom(numeDom('EmiteFacturaModal: cota 0 rămâne 0'), () => {
  it('linii salvate cu 0 → TVA doar pe brut, factura scrisă = ecranul, avertisment fără blocare', async () => {
    const srv = serverFals(RETINERI_BD)
    const m = await monteaza(srv.client)
    const tvaAsteptat = 100000 * 21 / 100, netaAsteptata = 100000 - 5000 - 300
    expect(m.total('TVA (cote diferite)')).toBe(lei(tvaAsteptat))
    expect(m.total('TOTAL de plată')).toBe(lei(netaAsteptata + tvaAsteptat))
    expect(m.coteTva().map(s => s.value)).toEqual(['21', '0', '0'])
    expect(m.d.querySelector('[data-avert-tva]')).not.toBeNull()
    await m.emite()
    const [f] = srv.scrieri('facturi_emise', 'insert')
    expect(f).toBeTruthy()
    expect(f.payload.articole.map(a => a.tva_pct)).toEqual([21, 0, 0])
    expect(f.payload.tva).toBeCloseTo(tvaAsteptat, 6)
    expect(f.payload.valoare_neta).toBeCloseTo(netaAsteptata, 6)
    expect(lei(f.payload.total)).toBe(m.total('TOTAL de plată'))   // totalul salvat = totalul afișat
    expect(srv.scrieri('executie_situatii_plata_linii', 'insert')).toHaveLength(0)   // liniile existau deja
    expect(m.onSuccess).toHaveBeenCalledTimes(1)
  })

  it('toate 21% → fără avertisment, TVA ca înainte', async () => {
    const srv = serverFals([{ ...RETINERI_BD[0] }])
    const m = await monteaza(srv.client)
    expect(m.d.querySelector('[data-avert-tva]')).toBeNull()
    expect(m.total('TVA 21%')).toBe(lei(21000))
    await m.emite()
    const [f] = srv.scrieri('facturi_emise', 'insert')
    expect(f.payload.tva).toBeCloseTo(21000, 6)
    expect(f.payload.articole.map(a => a.tva_pct)).toEqual([21])
  })

  it('cotă salvată în afara listei (5,5%) → selectorul o arată, iar factura o păstrează', async () => {
    const srv = serverFals([{ ...RETINERI_BD[0], valoare: 2000, tva_pct: 5.5 }])
    const m = await monteaza(srv.client)
    const [sel] = m.coteTva()
    expect(sel.value).toBe('5.5')
    expect(sel.options[sel.selectedIndex].textContent).toBe('5,5% TVA')
    expect(m.total('TVA 5,5%')).toBe(lei(110))
    await m.emite()
    const [f] = srv.scrieri('facturi_emise', 'insert')
    expect(f.payload.articole.map(a => a.tva_pct)).toEqual([5.5])
    expect(f.payload.tva).toBeCloseTo(110, 9)
  })

  it('doar rânduri cu 0% → TVA 0, avertismentul de rând cu 0% apare, emiterea merge', async () => {
    const srv = serverFals([{ ...RETINERI_BD[0], valoare: 3000, tva_pct: 0 }, { ...RETINERI_BD[1], valoare: 1000, tva_pct: '0' }])
    const m = await monteaza(srv.client)
    expect(m.total('TVA 0%')).toBe(lei(0))
    expect(m.total('TOTAL de plată')).toBe(lei(4000))
    const avert = m.d.querySelector('[data-avert-tva]')
    expect(avert).not.toBeNull()
    expect(avert.textContent).toContain('Cel puțin un rând are TVA 0%')
    await m.emite()
    const [f] = srv.scrieri('facturi_emise', 'insert')
    expect(f.payload.articole.map(a => a.tva_pct)).toEqual([0, 0])
    expect(f.payload.tva_pct).toBe(0)                                       // cota generală = cota rândurilor (emailul o afișează)
    expect(f.payload.tva).toBe(0)
    expect(f.payload.total).toBe(4000)
  })

  it('linii noi cu 0% → scrise cu 0, reîncărcarea lor dă aceeași factură', async () => {
    const srv = serverFals([])   // fără linii în BD → generate din situație (bază 8.000, 21%)
    const m = await monteaza(srv.client)
    await m.apasa('＋ Adaugă')
    const inputuri = [...m.d.querySelectorAll('input')]
    const denumiri = inputuri.filter(x => x.placeholder === 'Denumire articol...')
    const valori = inputuri.filter(x => x.placeholder === 'Valoare RON')
    await m.seteaza(denumiri[1], 'Reținere test', 'input')
    await m.seteaza(valori[1], '-400', 'input')
    await m.seteaza(m.coteTva()[1], '0', 'change')
    const tvaAsteptat = 8000 * 21 / 100
    expect(m.total('TVA (cote diferite)')).toBe(lei(tvaAsteptat))
    await m.emite()
    const [f1] = srv.scrieri('facturi_emise', 'insert')
    expect(f1.payload.tva).toBeCloseTo(tvaAsteptat, 6)
    const [linii] = srv.scrieri('executie_situatii_plata_linii', 'insert')
    expect(linii.payload.map(r => r.tva_pct)).toEqual([21, 0])
    expect(linii.payload.map(r => r.valoare)).toEqual([8000, -400])

    // reîncărcare: exact rândurile scrise, cu id-uri date de BD
    const srv2 = serverFals(linii.payload.map((r, i) => ({ ...r, id: 200 + i })))
    const m2 = await monteaza(srv2.client)
    expect(m2.coteTva().map(s => s.value)).toEqual(['21', '0'])
    expect(m2.total('TOTAL de plată')).toBe(lei(8000 - 400 + tvaAsteptat))
    await m2.emite()
    const [f2] = srv2.scrieri('facturi_emise', 'insert')
    expect(f2.payload.articole.map(a => [a.valoare, a.tva_pct])).toEqual(f1.payload.articole.map(a => [a.valoare, a.tva_pct]))
    expect(f2.payload.tva).toBe(f1.payload.tva)
    expect(f2.payload.total).toBe(f1.payload.total)
  })
})

// Rândurile situației se scriu DUPĂ emiterea facturii: o eroare acolo nu mai e ignorată (raportat la #1505)
dom(numeDom('EmiteFacturaModal: rândurile situației nesalvate după emitere'), () => {
  it('reușită → mesajul obișnuit, onSuccess fără avertisment', async () => {
    const srv = serverFals([])
    const m = await monteaza(srv.client)
    await m.emite()
    expect(srv.scrieri('executie_situatii_plata_linii', 'insert')).toHaveLength(1)
    expect(m.toast.mock.calls.map(c => c[1])).toEqual(['ok'])
    expect(m.onSuccess).toHaveBeenCalledTimes(1)
    expect(m.onSuccess.mock.calls[0][1]).toBeNull()
    expect(m.alert).not.toHaveBeenCalled()
  })

  it('serverul refuză rândurile → factura rămâne emisă, mesaj clar (toast + alertă), fără a doua factură', async () => {
    const srv = serverFals([], { insertLinii: () => ({ data: null, error: { message: 'permission denied for table' }, status: 403 }) })
    const m = await monteaza(srv.client)
    await m.emite()
    expect(srv.scrieri('facturi_emise', 'insert')).toHaveLength(1)
    expect(srv.scrieri('executie_situatii_plata', 'update')).toHaveLength(1)
    const [mesaj, tip] = m.toast.mock.calls.at(-1)
    expect(tip).toBe('err')
    expect(mesaj).toContain('Factura GAZ 9002 a fost emisă și rămâne emisă')
    expect(mesaj).toContain('rândurile situației de plată NU s-au salvat (permission denied for table)')
    expect(mesaj).toContain('Nu emite din nou factura')
    expect(m.toast.mock.calls.some(c => c[1] === 'ok')).toBe(false)          // fără „✅ emisă” care ar acoperi eroarea
    expect(m.alert).toHaveBeenCalledWith(mesaj)
    expect(m.onSuccess).toHaveBeenCalledTimes(1)                             // modalul se închide: emiterea nu se poate repeta
    expect(m.onSuccess.mock.calls[0]).toEqual(['GAZ 9002', mesaj])
  })

  it('răspuns pierdut (excepție de rețea) → „nu știm dacă” rândurile s-au salvat, fără reîncercare', async () => {
    const srv = serverFals([], { insertLinii: () => Promise.reject(new Error('Failed to fetch')) })
    const m = await monteaza(srv.client)
    await m.emite()
    expect(srv.scrieri('executie_situatii_plata_linii', 'insert')).toHaveLength(1)
    expect(srv.scrieri('facturi_emise', 'insert')).toHaveLength(1)
    const [mesaj, tip] = m.toast.mock.calls.at(-1)
    expect(tip).toBe('err')
    expect(mesaj).toContain('nu știm dacă rândurile situației de plată s-au salvat (Failed to fetch)')
    expect(m.onSuccess.mock.calls[0]).toEqual(['GAZ 9002', mesaj])
  })
})

// O singură emitere pe fereastră: după ce factura a fost (sau poate fi) scrisă, a doua apăsare nu mai emite altă factură
dom(numeDom('EmiteFacturaModal: fără a doua factură din aceeași fereastră'), () => {
  const facturi = srv => srv.scrieri('facturi_emise', 'insert').length
  const numere = srv => srv.st.cereri.filter(c => c.rpc === 'fn_get_next_nr_factura').length

  it('rândurile situației nesalvate, fereastra încă deschisă → a doua apăsare nu emite', async () => {
    const srv = serverFals([], { insertLinii: () => ({ data: null, error: { message: 'refuzat' }, status: 403 }) })
    const m = await monteaza(srv.client)
    await m.emite()
    await m.emite()
    expect(facturi(srv)).toBe(1)
    expect(numere(srv)).toBe(1)
    expect(m.toast.mock.calls.at(-1)).toEqual(['Factura GAZ 9002 a fost deja emisă din această fereastră. Închide fereastra și verifică situația.', 'err'])
  })

  it('situația nu trece în „facturată” după ce factura s-a scris → mesaj „a fost emisă”, fără onSuccess, fără a doua factură', async () => {
    const srv = serverFals(RETINERI_BD, { updateSL: () => ({ data: null, error: { message: 'refuzat test' }, status: 403 }) })
    const m = await monteaza(srv.client)
    await m.emite()
    expect(m.toast.mock.calls.at(-1)).toEqual(['Factura GAZ 9002 a fost emisă, dar un pas de după nu s-a terminat (refuzat test). Nu emite din nou: închide fereastra și verifică situația.', 'err'])
    expect(m.onSuccess).not.toHaveBeenCalled()
    await m.emite()
    expect(facturi(srv)).toBe(1)
  })

  it.each([
    ['răspuns pierdut', () => Promise.reject(new Error('Failed to fetch'))],
    ['eroare 5xx', () => ({ data: null, error: { message: 'eroare server test' }, status: 503 })],
  ])('scrierea facturii: %s → „nu știm”, a doua apăsare nu emite', async (_, raspuns) => {
    const srv = serverFals(RETINERI_BD, { insertFactura: raspuns })
    const m = await monteaza(srv.client)
    await m.emite()
    expect(m.toast.mock.calls.at(-1)[0]).toMatch(/^Nu știm dacă factura GAZ 9002 s-a scris \(.+\)\. Nu emite din nou/)
    await m.emite()
    expect(facturi(srv)).toBe(1)
    expect(numere(srv)).toBe(1)
    expect(m.toast.mock.calls.at(-1)).toEqual(['Nu știm dacă factura GAZ 9002 s-a scris. Nu emite din nou: închide fereastra și verifică lista de facturi.', 'err'])
  })

  it('scrierea facturii refuzată cert (4xx) → se poate reîncerca, a doua oară reușește', async () => {
    const srv = serverFals(RETINERI_BD, { insertFactura: n => (n === 1 ? { data: null, error: { message: 'refuzat test' }, status: 409 } : { data: { id: 78 }, error: null, status: 201 }) })
    const m = await monteaza(srv.client)
    await m.emite()
    expect(m.toast.mock.calls.at(-1)).toEqual(['Eroare: refuzat test', 'err'])
    await m.emite()
    expect(facturi(srv)).toBe(2)
    expect(m.onSuccess).toHaveBeenCalledTimes(1)
  })

  it('două apăsări în același tick → o singură factură', async () => {
    const srv = serverFals(RETINERI_BD)
    const m = await monteaza(srv.client)
    const b = m.buton('📄 Emite')
    await m.apasaDeDouaOri(b)
    expect(facturi(srv)).toBe(1)
    expect(numere(srv)).toBe(1)
  })
})
