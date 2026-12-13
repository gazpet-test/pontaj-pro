// Teste de componentă: fereastra „Tabel sudori autorizați” (CtcGenerareTabelSudori.jsx), montată cu react-dom în jsdom, cu un client Supabase FALS
// (fără rețea). Date SINTETICE. Poarta de drept, rezumatul, debifarea / alegerea autorizațiilor, ciorna pe poziția generală, recitirea dinaintea
// atașării (date schimbate = nimic atașat), documentul unui om neînlocuit.
// jsdom nu e dependență a proiectului: se caută în node_modules sau în REDARI_JSDOM_DIR. Fără el, suita e SĂRITĂ VIZIBIL.
import React from 'react'
import { afterEach, describe, it, expect, vi } from 'vitest'
import { createRequire } from 'node:module'
import path from 'node:path'

const fals = vi.hoisted(() => ({ rpc: [], tabele: {}, drept: true, proiect: true, update: [], upload: [], remove: [], laUpload: null, persoane: [], laCitire: null, updateRezultat: null, numarPoansoane: null }))
vi.mock('../lib/supabase.js', () => {
  const from = (tabel) => {
    const f = []
    let lim = null, patch = null, numara = false, interval = null
    const q = {
      select: (_c, o) => { if (o?.count) numara = true; return q }, order: () => q, range: (a, b) => { interval = [a, b]; return q },
      eq: (c, v) => { f.push(r => r[c] === v); return q },
      gt: (c, v) => { f.push(r => r[c] > v); return q },
      in: (c, v) => { f.push(r => v.includes(r[c])); return q },
      is: (c, v) => { f.push(r => r[c] === v); return q },
      limit: (n) => { lim = n; return q },
      update: (p) => { patch = p; return q },
      then: (a, b) => {
        if (patch) {
          fals.update.push({ tabel, patch })
          if (fals.updateRezultat === 'conflict') return Promise.resolve({ data: [], error: null, status: 200 }).then(a, b)   // CAS: 0 rânduri
          if (fals.updateRezultat === 'necunoscut') return Promise.resolve({ data: null, error: { message: 'Failed to fetch' }, status: 0 }).then(a, b)
          return Promise.resolve({ data: [{ id: 55, ...patch }], error: null, status: 200 }).then(a, b)
        }
        if (tabel === 'ctc_poansoane') {   // „registrul”: id-urile poansoanelor active (derivate din persoane, sau forțate de test); keyset (gt + limit),
          // cu un plafon de server mai mic decât cererea (fals.plafonServer), ca să se vadă că paginarea nu sare id-uri
          const ids = (fals.numarPoansoane ?? fals.persoane.flatMap(x => x.poansoane.filter(z => z.stare === 'activa').map(z => z.id))).slice().sort((x, y) => x - y)
          fals.pagini = (fals.pagini || 0) + 1
          const d = ids.map(id => ({ id, stare: 'activa' })).filter(r => f.every(p => p(r))).slice(0, Math.min(lim ?? ids.length, fals.plafonServer ?? Infinity))
          return Promise.resolve({ data: d, error: null }).then(a, b)
        }
        let d = (fals.tabele[tabel] || []).filter(r => f.every(p => p(r)))
        if (lim != null) d = d.slice(0, lim)
        return Promise.resolve({ data: d, error: null }).then(a, b)
      },
    }
    return q
  }
  const pagina = (rows, k) => (a) => ({ data: rows.filter(r => a.p_dupa == null || r[k] > a.p_dupa).slice(0, a.p_limita), error: null })
  return { supabase: {
    from,
    rpc: async (nume, args) => {
      fals.rpc.push([nume, args])
      if (nume === 'fn_ctc_carte_drept') return fals.drept === 'eroare' ? { data: null, error: { message: 'Failed to fetch' } } : { data: fals.drept, error: null }
      if (nume === 'fn_executie_proiect_permis') return { data: fals.proiect, error: null }
      if (nume === 'fn_ctc_sudori_persoane') { if (fals.laCitire) fals.laCitire(); return { data: JSON.parse(JSON.stringify(fals.persoane)), error: null } }
      if (nume === 'fn_ctc_sudori_propune') return pagina(fals.tabele.suduri || [], 'sudura_id')(args)
      if (nume === 'fn_ctc_sudori_verificare') return { data: [], error: null }
      if (nume === 'fn_izo_citire' || nume === 'fn_sud_drept') return { data: false, error: null }
      return { data: null, error: { message: 'neașteptat: ' + nume } }
    },
    storage: { from: () => ({
      upload: async (c) => { fals.upload.push(c); if (fals.laUpload) await fals.laUpload(); return { data: {}, error: null } },
      remove: async (l) => { fals.remove.push(...l); return { data: [], error: null } },
    }) },
  } }
})
import CtcGenerareTabelSudori from './CtcGenerareTabelSudori.jsx'

let JSDOM = null
const surse = [import.meta.url, process.env.REDARI_JSDOM_DIR && path.join(process.env.REDARI_JSDOM_DIR, 'package.json')].filter(Boolean)
for (const s of surse) { try { JSDOM = createRequire(s)('jsdom').JSDOM; break } catch { /* următoarea sursă */ } }
const MOTIV_SARIT = 'SĂRIT: lipsește jsdom (nu e dependență a proiectului; rulează cu REDARI_JSDOM_DIR=<dir cu jsdom instalat>)'
if (!JSDOM) console.warn(`[CtcGenerareTabelSudori.test] ${MOTIV_SARIT}`)
const dom = JSDOM ? describe : describe.skip
const numeDom = t => (JSDOM ? t : `${t} — ${MOTIV_SARIT}`)

let curata = []
afterEach(() => { [...curata].reverse().forEach(f => f()); curata = [] })
async function monteaza(element) {
  const j = new JSDOM('<!doctype html><div id="r"></div>', { pretendToBeVisual: true, url: 'https://erp.local/' })
  const vechi = { window: globalThis.window, document: globalThis.document }
  Object.assign(globalThis, { window: j.window, document: j.window.document })
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  const { createRoot } = await import('react-dom/client')
  const act = React.act || (await import('react-dom/test-utils')).act
  const root = createRoot(j.window.document.getElementById('r'))
  const d = j.window.document
  const asteapta = async () => { await act(async () => { for (let i = 0; i < 120; i++) await Promise.resolve() }) }
  await act(async () => { root.render(element) })
  await asteapta()
  let montat = true
  const demonteaza = () => { if (montat) { montat = false; act(() => root.unmount()) } }
  curata.push(() => { demonteaza(); Object.assign(globalThis, vechi) })
  const buton = text => [...d.querySelectorAll('button')].find(x => x.textContent.includes(text))
  const apasa = async el => { await act(async () => { el.dispatchEvent(new j.window.MouseEvent('click', { bubbles: true })) }); await asteapta() }
  const rerender = async (el) => { await act(async () => { root.render(el) }); await asteapta() }
  return { d, buton, apasa, asteapta, demonteaza, act, rerender, text: () => d.body.textContent }
}

const CARTE = { id: 2, proiect_id: 5, denumire_obiectiv: 'Conductă test' }
const DOC = { id: 78, carte_id: 2, tronson: null, denumire_document: 'Tabel sudori autorizați', sursa: 'upload', fisier_bucket: 'ctc-documente', referinta_id: null, status: 'lipsa', fisier_path: null }
const aut = (id, numar, procedeu, extra = {}) => ({ id, numar, procedeu_hr: procedeu, data_expirare: '2099-01-01', fara_expirare: false, inlocuita: false, ...extra })
const poans = (id, cod, extra = {}) => ({ id, cod, de_la: '2026-01-01', pana_la: null, stare: 'activa', ...extra })
const pregateste = () => {
  fals.rpc = []; fals.update = []; fals.upload = []; fals.remove = []; fals.drept = true; fals.proiect = true; fals.laUpload = null; fals.laCitire = null; fals.updateRezultat = null; fals.numarPoansoane = null; fals.plafonServer = null; fals.pagini = 0
  fals.tabele = { ctc_documente_carte: [] }
  fals.persoane = [
    { employee_id: 1, extern_id: null, nume: 'ALFA ANG', firma: null, autorizatii: [aut(11, 'AUT-1', '111'), aut(12, 'AUT-2', '141')], poansoane: [poans(21, 'P1')] },
    { employee_id: null, extern_id: 7, nume: 'BETA EXT', firma: 'Firma X', autorizatii: [], poansoane: [poans(22, 'P2')] },
    { employee_id: 2, extern_id: null, nume: 'GAMA ANG', firma: null, autorizatii: [aut(13, 'AUT-3', '111')], poansoane: [poans(23, 'P3', { stare: 'retrasa' })] },
  ]
}
const AZI = '2026-12-13'
const bifa = async (m, sel) => { const el = m.d.querySelector(sel); await m.act(async () => { el.dispatchEvent(new window.MouseEvent('click', { bubbles: true })) }); await m.asteapta() }

dom('CtcGenerareTabelSudori — rezumat și ciornă', () => {
  it(numeDom('rezumatul: poansoanele active (retrasul nu), autorizațiile implicite, avertismentul „fără autorizație”; ciorna pe poziția generală'), async () => {
    pregateste()
    const pdf = vi.fn(async () => ({ blob: { size: 5 }, pagini: 1 }))
    const atasat = vi.fn()
    const m = await monteaza(<CtcGenerareTabelSudori carte={CARTE} doc={DOC} profile={{ id: 'u1' }} onClose={() => {}} onAtasat={atasat} genereazaPdf={pdf} azi={AZI} />)
    expect(m.text()).toContain('Rezumat: 2 sudori în tabel (din 2 poansoane active)')
    expect(m.text()).not.toContain('GAMA ANG')
    expect(m.text()).toContain('1 sudori fără autorizație în HR')
    expect(fals.upload).toEqual([])
    await m.apasa(m.buton('Generează ciorna'))
    const a = pdf.mock.calls[0][0]
    expect(a.tabel.randuri.map(r => [r.nr, r.nume, r.autorizatie, r.poanson])).toEqual([[1, 'ALFA ANG', 'AUT-1 (111); AUT-2 (141)', 'P1'], [2, 'BETA EXT', '-', 'P2']])
    expect(a.ctx).toEqual({ obiectiv: 'Conductă test', rts: '' })
    expect(fals.upload[0]).toMatch(/^carte-2\/generat\/78_tabel_sudori_autorizati_/)
    expect(fals.update[0].patch).toMatchObject({ status: 'incarcat', fisier_nume: 'CIORNA_Tabel_sudori_autorizati_Lot.pdf' })
    expect(atasat).toHaveBeenCalledTimes(1)
    expect(fals.rpc.filter(([n]) => n === 'fn_ctc_sudori_persoane')).toHaveLength(2)   // citirea + recitirea dinaintea atașării
  })
  it(numeDom('rând debifat și o autorizație scoasă: PDF-ul primește exact ce arată rezumatul, numerotarea refăcută; numele RTS luat la click'), async () => {
    pregateste()
    const pdf = vi.fn(async () => ({ blob: { size: 5 }, pagini: 1 }))
    const m = await monteaza(<CtcGenerareTabelSudori carte={CARTE} doc={DOC} onClose={() => {}} genereazaPdf={pdf} azi={AZI} />)
    await bifa(m, '[data-aut="21:12"]')
    await bifa(m, '[data-inclus="22"]')
    expect(m.text()).toContain('Rezumat: 1 sudori în tabel (din 2 poansoane active)')
    const el = m.d.querySelector('[data-camp="rts"]')
    await m.act(async () => { Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set.call(el, 'Ing Test'); el.dispatchEvent(new window.Event('input', { bubbles: true })) })
    await m.asteapta()
    await m.apasa(m.buton('Generează ciorna'))
    const a = pdf.mock.calls[0][0]
    expect(a.tabel.randuri.map(r => [r.nr, r.nume, r.autorizatie])).toEqual([[1, 'ALFA ANG', 'AUT-1 (111)']])
    expect(a.ctx.rts).toBe('Ing Test')
  })
  it(numeDom('datele schimbate între citire și atașare: nimic atașat, rezumatul se reface din datele noi'), async () => {
    pregateste()
    const pdf = vi.fn(async () => { fals.persoane[1].autorizatii.push(aut(30, 'AUT-NOU', '111')); return { blob: { size: 5 }, pagini: 1 } })
    const atasat = vi.fn()
    const m = await monteaza(<CtcGenerareTabelSudori carte={CARTE} doc={DOC} onClose={() => {}} onAtasat={atasat} genereazaPdf={pdf} azi={AZI} />)
    await m.apasa(m.buton('Generează ciorna'))
    expect(fals.upload).toEqual([]); expect(fals.update).toEqual([]); expect(atasat).not.toHaveBeenCalled()
    expect(m.text()).toContain('Datele sudorilor s-au schimbat de la citire')
    expect(m.text()).toContain('AUT-NOU (111)')
  })
  it(numeDom('poziția cu document pus de om: oprit, cu motiv; fără drept: oprit'), async () => {
    pregateste()
    const m = await monteaza(<CtcGenerareTabelSudori carte={CARTE} doc={{ ...DOC, status: 'incarcat', fisier_path: 'carte-2/78_1_scan.pdf' }} onClose={() => {}} genereazaPdf={vi.fn()} azi={AZI} />)
    expect(m.text()).toContain('Poziția are deja un document încărcat')
    expect(m.buton('Generează ciorna').disabled).toBe(true)
    m.demonteaza()
    pregateste(); fals.drept = false
    const m2 = await monteaza(<CtcGenerareTabelSudori carte={CARTE} doc={DOC} onClose={() => {}} genereazaPdf={vi.fn()} azi={AZI} />)
    expect(m2.text()).toContain('Nu ai drept de editare')
    expect(m2.buton('Generează ciorna').disabled).toBe(true)
  })
  it(numeDom('CAS: poziția schimbată între timp (0 rânduri) = conflict: fișierul încărcat se șterge, reîncărcarea cărții e cerută'), async () => {
    pregateste(); fals.updateRezultat = 'conflict'
    const atasat = vi.fn()
    const m = await monteaza(<CtcGenerareTabelSudori carte={CARTE} doc={DOC} onClose={() => {}} onAtasat={atasat} genereazaPdf={async () => ({ blob: { size: 5 }, pagini: 1 })} azi={AZI} />)
    await m.apasa(m.buton('Generează ciorna'))
    expect(fals.upload).toHaveLength(1); expect(fals.remove).toEqual(fals.upload)
    expect(m.text()).toContain('Poziția s-a schimbat între timp')
    expect(atasat).toHaveBeenCalledWith(null, expect.objectContaining({ reincarca: true }))
  })
  it(numeDom('rezultatul salvării necunoscut (rețea): nu se pretinde succes, reîncărcarea cărții e cerută, fișierul nu se șterge orb'), async () => {
    pregateste(); fals.updateRezultat = 'necunoscut'
    const atasat = vi.fn()
    const m = await monteaza(<CtcGenerareTabelSudori carte={CARTE} doc={DOC} onClose={() => {}} onAtasat={atasat} genereazaPdf={async () => ({ blob: { size: 5 }, pagini: 1 })} azi={AZI} />)
    await m.apasa(m.buton('Generează ciorna'))
    expect(m.text()).toContain('Rezultatul salvării nu se cunoaște')
    expect(fals.remove).toEqual([])
    expect(atasat).toHaveBeenCalledWith(null, expect.objectContaining({ reincarca: true }))
  })
  it(numeDom('regenerarea propriei ciorne: butonul „Regenerează”, ciorna nouă pe poziție, cea veche ștearsă din arhivă'), async () => {
    pregateste()
    const veche = 'carte-2/generat/78_tabel_sudori_autorizati_vechi.pdf'
    const doc = { ...DOC, status: 'incarcat', fisier_path: veche, fisier_nume: 'CIORNA_Tabel_sudori_autorizati_Lot.pdf' }
    const atasat = vi.fn()
    const m = await monteaza(<CtcGenerareTabelSudori carte={CARTE} doc={doc} onClose={() => {}} onAtasat={atasat} genereazaPdf={async () => ({ blob: { size: 5 }, pagini: 1 })} azi={AZI} />)
    expect(m.buton('Regenerează ciorna')).toBeTruthy()
    await m.apasa(m.buton('Regenerează ciorna'))
    expect(fals.update).toHaveLength(1)
    expect(fals.remove).toContain(veche)
    expect(atasat).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ inlocuit: true }))
  })
  it(numeDom('lista sudorilor incompletă: plafonul serverului atins sau numărul poansoanelor active diferit de registru = eroare, nimic de generat'), async () => {
    pregateste(); fals.numarPoansoane = [21, 22, 99]
    const m = await monteaza(<CtcGenerareTabelSudori carte={CARTE} doc={DOC} onClose={() => {}} genereazaPdf={vi.fn()} azi={AZI} />)
    expect(m.text()).toContain('Lista sudorilor nu corespunde registrului de poansoane (2 poansoane active citite, 3 în registru')
    expect(m.buton('Generează ciorna').disabled).toBe(true)
    m.demonteaza()
    pregateste(); fals.numarPoansoane = [21, 99]   // același NUMĂR, alt poanson (înlocuit între citiri): tot eroare
    const m1 = await monteaza(<CtcGenerareTabelSudori carte={CARTE} doc={DOC} onClose={() => {}} genereazaPdf={vi.fn()} azi={AZI} />)
    expect(m1.text()).toContain('Lista sudorilor nu corespunde registrului de poansoane')
    m1.demonteaza()
    pregateste(); fals.numarPoansoane = Array.from({ length: 1200 }, (_, i) => i + 1); fals.plafonServer = 300; fals.pagini = 0   // pagini mai mici decât cererea
    const mp = await monteaza(<CtcGenerareTabelSudori carte={CARTE} doc={DOC} onClose={() => {}} genereazaPdf={vi.fn()} azi={AZI} />)
    expect(mp.text()).toContain('2 poansoane active citite, 1200 în registru')   // toate cele 1200, deși serverul dă câte 300
    expect(fals.pagini).toBeGreaterThanOrEqual(5)
    fals.plafonServer = null
    mp.demonteaza()
    pregateste()
    const m0 = await monteaza(<CtcGenerareTabelSudori carte={CARTE} doc={DOC} onClose={() => {}} genereazaPdf={vi.fn()} azi={AZI} />)
    expect(m0.text()).toContain('Rezumat: 2 sudori')
    m0.demonteaza()
    pregateste()
    fals.persoane = Array.from({ length: 1000 }, (_, i) => ({ employee_id: i + 1, extern_id: null, nume: `S${i}`, firma: null, autorizatii: [], poansoane: [] }))
    const m2 = await monteaza(<CtcGenerareTabelSudori carte={CARTE} doc={DOC} onClose={() => {}} genereazaPdf={vi.fn()} azi={AZI} />)
    expect(m2.text()).toContain('a atins plafonul serverului')
  })
  it(numeDom('generarea în curs, cartea schimbată: cererea veche nu încarcă și nu scrie nimic (L24)'), async () => {
    pregateste()
    let elibereaza
    const pdf = vi.fn(() => new Promise(r => { elibereaza = () => r({ blob: { size: 5 }, pagini: 1 }) }))
    const atasat = vi.fn()
    const m = await monteaza(<CtcGenerareTabelSudori carte={CARTE} doc={DOC} onClose={() => {}} onAtasat={atasat} genereazaPdf={pdf} azi={AZI} />)
    const b = m.buton('Generează ciorna')
    await m.act(async () => { b.dispatchEvent(new window.MouseEvent('click', { bubbles: true })) })
    await m.asteapta()
    expect(m.d.querySelector('[data-camp="rts"]').disabled).toBe(true)
    await m.rerender(<CtcGenerareTabelSudori carte={{ ...CARTE, id: 3 }} doc={DOC} onClose={() => {}} onAtasat={atasat} genereazaPdf={pdf} azi={AZI} />)
    await m.act(async () => { elibereaza() })
    await m.asteapta()
    expect(fals.upload).toEqual([]); expect(fals.update).toEqual([]); expect(atasat).not.toHaveBeenCalled()
  })
  it(numeDom('eticheta din fereastră: „fără autorizație în HR” doar fără nimic în HR; autorizații fără număr = altă etichetă'), async () => {
    pregateste()
    fals.persoane[1].autorizatii = [aut(50, '', '111')]
    const m = await monteaza(<CtcGenerareTabelSudori carte={CARTE} doc={DOC} onClose={() => {}} genereazaPdf={vi.fn()} azi={AZI} />)
    expect(m.d.querySelector('[data-fara-aut="22"]').textContent).toContain('autorizații în HR fără număr')
    expect(m.d.querySelector('[data-fara-aut="22"]').textContent).not.toContain('fără autorizație în HR')
  })
  it(numeDom('niciun rând bifat: oprit (tabel gol)'), async () => {
    pregateste()
    const m = await monteaza(<CtcGenerareTabelSudori carte={CARTE} doc={DOC} onClose={() => {}} genereazaPdf={vi.fn()} azi={AZI} />)
    await bifa(m, '[data-inclus="21"]'); await bifa(m, '[data-inclus="22"]')
    expect(m.text()).toContain('Tabelul n-ar avea niciun sudor')
    expect(m.buton('Generează ciorna').disabled).toBe(true)
  })
})
