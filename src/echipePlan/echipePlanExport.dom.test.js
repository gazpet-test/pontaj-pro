// Paginarea PDF cu DOM REAL (jsdom), nu cu înălțimi estimate (runda 3, P2-1): masoaraInDom construiește paginile de măsurat în document, iar
// înălțimile sunt puse PE ELEMENTE (getBoundingClientRect al fiecărui element), inclusiv pe rândurile tabelului din ANTET (proiect, perioadă…),
// care nu trebuie numărate printre membri. Așteptările se recalculează aici din numele de pe fiecare pagină (L25), nu din funcțiile testate.
// Fără jsdom (REDARI_JSDOM_DIR) suita e SĂRITĂ VIZIBIL.
import { describe, it, expect } from 'vitest'
import { createRequire } from 'node:module'
import path from 'node:path'
import { pregatesteExport, masoaraInDom, paginare, paginiHtml, construiestePdf, INALTIME_UTILA } from './echipePlanExport.js'

let JSDOM = null
for (const s of [import.meta.url, process.env.REDARI_JSDOM_DIR && path.join(process.env.REDARI_JSDOM_DIR, 'package.json')].filter(Boolean)) { try { JSDOM = createRequire(s)('jsdom').JSDOM; break } catch { /* următoarea sursă */ } }
if (!JSDOM) console.warn('[echipePlanExport.dom.test] SĂRIT: lipsește jsdom (rulează cu REDARI_JSDOM_DIR=<dir cu jsdom instalat>)')
const dom = JSDOM ? describe : describe.skip

const SAPT = ['2027-03-22', '2027-03-23', '2027-03-24', '2027-03-25', '2027-03-26', '2027-03-27', '2027-03-28']
const H_ANTET = 300, H_ANTET_CONT = 60, H_CAP = 25, H_RAND_ANTET = 400   // rândurile tabelului din antet: FOARTE înalte (prinse dacă sunt numărate)
// echipa 0: rânduri normale și FOARTE înalte (600 / 900 px: câte unul pe pagină); echipa 1: puține rânduri; echipa 2: goală („Nimeni…”)
const INALTIMI = [
  [30, 30, 600, 30, 900, 30, 30, 30, 900, 600, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30],
  [40, 40, 40],
  [],
]
const numeOm = (e, k) => `Om ${e}-${k} ` + 'Nume foarte lung de familie '.repeat(k % 3)
function intrare() {
  return {
    proiect: 'P-SINT — Proiect sintetic', perioada: { de: SAPT[0], pana: SAPT[6] }, zileData: SAPT, generatLa: '30.12.2026, 10:00', simulare: true,
    echipe: INALTIMI.map((h, e) => ({ nume: `Echipa ${e}`, sarcina: 'Tronson T' + e, completa: e !== 1,
      oameni: h.map((_, k) => ({ nume: numeOm(e, k), meserie: 'Sudor', zile: SAPT.map(() => true) })), utilaje: [], masini: [] })),
  }
}

// jsdom nu face layout: înălțimea fiecărui element e pusă de test, după CE element e (nu după poziție)
function documentCuInaltimi(inaltimeRand) {
  const j = new JSDOM('<!doctype html><body></body>', { pretendToBeVisual: true })
  const w = j.window
  w.Element.prototype.getBoundingClientRect = function () {
    const el = this
    let h = 0
    if (el.tagName === 'TR' && el.closest('table')?.getAttribute('data-membri') !== '1') h = H_RAND_ANTET          // rând al tabelului din antet
    else if (el.tagName === 'TR' && el.getAttribute('data-rand') === '1') h = inaltimeRand(el.cells[1].textContent)
    else if (el.tagName === 'TR' && el.getAttribute('data-rand') === 'gol') h = 20
    else if (el.tagName === 'THEAD') h = H_CAP
    else if (el.tagName === 'DIV' && el.firstElementChild?.getAttribute('data-antet') === 'prima') h = H_ANTET
    else if (el.tagName === 'DIV' && el.firstElementChild?.getAttribute('data-antet') === 'cont') h = H_ANTET_CONT
    return { x: 0, y: 0, top: 0, left: 0, width: 734, height: h, right: 734, bottom: h }
  }
  return j
}
const hDupaNume = new Map(INALTIMI.flatMap((h, e) => h.map((v, k) => [numeOm(e, k).replace(/\s+/g, ' ').trim(), v])))
const inaltimeRand = nume => { const v = hDupaNume.get(nume.trim()); if (v == null) throw new Error('rând necunoscut: ' + nume); return v }

// pe fiecare pagină randată: antetul (prima / continuare), capul și rândurile membrilor; înălțimea recalculată din numele de pe pagină
function citestePagini(j, pagini) {
  const d = j.window.document
  return pagini.map(html => {
    const t = d.createElement('div'); t.innerHTML = html
    const membri = [...t.querySelectorAll('table')].find(x => x.tHead)                 // tabelul cu cap de coloane = membrii (antetul n-are)
    const nume = [...membri.tBodies[0].rows].filter(r => r.getAttribute('data-rand') === '1').map(r => r.cells[1].textContent.trim())
    const gol = !!membri.querySelector('tr[data-rand="gol"]')
    const cont = !!t.querySelector('[data-antet="cont"]')
    return { nume, gol, cont, h: (cont ? H_ANTET_CONT + 2 : H_ANTET + 2) + H_CAP + 1 + nume.reduce((s, n) => s + inaltimeRand(n) + 1, 0) + (gol ? 21 : 0) }
  })
}

dom('PDF: paginarea cu DOM real și înălțimi puse pe elemente (P2-1)', () => {
  it('se măsoară DOAR rândurile tabelului de membri (rândurile din antet, de 400 px, nu intră), în ordine, câte unul pe membru', () => {
    const j = documentCuInaltimi(inaltimeRand)
    const date = pregatesteExport(intrare())
    const b = masoaraInDom(date, j.window.document)
    expect(b.length).toBe(3)
    b.forEach((x, e) => {
      expect(x.hAntet).toBe(H_ANTET + 2); expect(x.hAntetCont).toBe(H_ANTET_CONT + 2); expect(x.hCap).toBe(H_CAP + 1)
      expect(x.randuri).toEqual(e === 2 ? [21] : INALTIMI[e].map(v => v + 1))      // echipa goală: rândul „Nimeni…”
    })
    expect(j.window.document.body.children.length).toBe(0)                           // gazda măsurării a fost scoasă
  })
  it('rânduri FOARTE înalte: fiecare pagină încape în A4, are cel puțin un membru (nicio pagină goală), fiecare membru o singură dată, în ordine', async () => {
    const j = documentCuInaltimi(inaltimeRand)
    const date = pregatesteExport(intrare())
    let pagini = null
    const r = await construiestePdf(date, { masoara: d => masoaraInDom(d, j.window.document), randeaza: async p => { pagini = p; return { blob: new Uint8Array([37, 80, 68, 70]) } } })
    expect(r.pagini).toBe(pagini.length)
    const citite = citestePagini(j, pagini)
    for (const p of citite) {
      expect(p.h).toBeLessThanOrEqual(INALTIME_UTILA)
      expect(p.nume.length > 0 || p.gol).toBe(true)
    }
    // ordinea și unicitatea membrilor; un rând de 900 px ajunge singur pe o pagină (după el nu mai încape al doilea de 600)
    const toate = citite.flatMap(p => p.nume)
    expect(toate).toEqual(INALTIMI.flatMap((h, e) => h.map((_, k) => numeOm(e, k).trim())))
    expect(citite.some(p => p.nume.length === 1 && inaltimeRand(p.nume[0]) === 900)).toBe(true)
    // echipa 0 are mai multe pagini (prima + continuări), echipele 1 și 2 câte una
    expect(citite.filter(p => p.cont).length).toBe(citite.length - 3)
    expect(citite.at(-1).gol).toBe(true)
    expect(pagini.length).toBeGreaterThan(4)
  })
  it('un rând care nu încape sub antetul complet al primei pagini = eroare clară (nu o pagină doar cu antet); măsurarea nepotrivită = refuz', async () => {
    const j = documentCuInaltimi(n => (n.startsWith('Om 0-0') ? INALTIME_UTILA - H_ANTET - H_CAP : inaltimeRand(n)))
    const date = pregatesteExport(intrare())
    await expect(construiestePdf(date, { masoara: d => masoaraInDom(d, j.window.document), randeaza: async () => ({ blob: new Uint8Array([1]) }) })).rejects.toThrow(/nu încape/)
    // măsurători care nu corespund rândurilor (ex. rândurile antetului numărate printre membri) = refuz, nu pagini greșite
    const b = masoaraInDom(date, documentCuInaltimi(inaltimeRand).window.document)
    const prea = b.map((x, e) => (e === 0 ? { ...x, randuri: [H_RAND_ANTET, H_RAND_ANTET, ...x.randuri] } : x))
    expect(() => paginiHtml(date, prea)).toThrow(/nu corespunde/)
    expect(() => paginiHtml(date, b.slice(1))).toThrow(/nu corespunde/)
    expect(() => paginare([{ hAntet: 10, hAntetCont: 10, hCap: 10, randuri: [] }])).toThrow(/invalidă/)
    expect(() => paginare([{ hAntet: 10, hAntetCont: 10, hCap: 10, randuri: [NaN] }])).toThrow(/invalidă/)
  })
})
