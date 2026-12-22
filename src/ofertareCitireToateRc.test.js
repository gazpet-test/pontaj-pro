// „Citește toate răspunsurile autorității” (21.12.2026) — logica pură: ce intră, ordinea, costul, rularea secvențială.
// Valorile așteptate la cost sunt calculate de mână din prețul Sonnet 5.5 din edge-uri (2 / 10 $ pe 1M), nu din funcția testată.
import { describe, it, expect } from 'vitest'
import { candidatiRc, numarRc, planCitire, nimicDeCitit, costEstimat, costEstimatDoc, paginiDoc, citesteToate, MOTIV, fmtUsd } from './ofertareCitireToateRc.js'

// rânduri ca ale RPC-ului ofertare_rc_stari (id, nume_original, created_at, stare, in_alerta)
const S = (id, stare, created_at, in_alerta = stare !== 'partial' && stare !== 'citit') => ({ id, nume_original: `R${id}.pdf`, created_at, stare, in_alerta })
// rânduri din ofertare_documente_atribuire
const D = (id, status_procesare, o = {}) => ({ id, nume_original: `R${id}.pdf`, fisier_path: `lic/${id}.pdf`, size_bytes: 300_000, status_procesare, pagini: 3, pagini_procesate: 0, citit_la: null, ...o })

describe('candidații = exact banda (necitite + citite parțial)', () => {
  it('citit nu intră; necitit / perechi_necitite / text_neverificat / partial intră; in_alerta lipsă = necitit (fail-closed, ca banda)', () => {
    const stari = [S(1, 'citit', '2026-12-01T08:00:00Z'), S(2, 'necitit', '2026-12-02T08:00:00Z'), S(3, 'perechi_necitite', '2026-12-03T08:00:00Z'),
      S(4, 'text_neverificat', '2026-12-04T08:00:00Z'), S(5, 'partial', '2026-12-05T08:00:00Z'), { id: 6, stare: 'stare_noua', created_at: '2026-12-06T08:00:00Z' }]
    expect(candidatiRc(stari).map(x => x.id).sort()).toEqual([2, 3, 4, 5, 6])
    expect(numarRc(stari)).toBe(5)
    expect(numarRc(null)).toBe(0)
    expect(numarRc([S(1, 'citit', '2026-12-01T08:00:00Z')])).toBe(0)
  })
})

describe('planCitire: ordinea și ce se sare', () => {
  it('ordinea = data documentului, de la cel mai vechi (egal → id), indiferent de ordinea RPC-ului', () => {
    const stari = [S(30, 'necitit', '2026-12-10T08:00:00Z'), S(10, 'necitit', '2026-12-12T08:00:00Z'), S(20, 'perechi_necitite', '2026-12-08T08:00:00Z'), S(5, 'necitit', '2026-12-10T08:00:00Z')]
    const p = planCitire(stari, [D(30, 'neprocesat'), D(10, 'eroare'), D(20, 'procesat'), D(5, 'in_lucru')])
    expect(p.deCitit.map(d => d.id)).toEqual([20, 5, 30, 10])
    expect(p.sarite).toEqual([])
  })
  it('sare: deja citit complet (procesat cu rezumat), ignorat, parțial cu rezumat, text OCR neverificat, fișier lipsă, arhivă, lot blocat, rând lipsă', () => {
    const stari = [1, 2, 3, 4, 5, 6, 7, 8, 9].map(i => S(i, i === 4 ? 'text_neverificat' : i === 3 || i === 9 ? 'partial' : 'necitit', `2026-12-0${i}T08:00:00Z`))
    const det = [D(1, 'procesat', { citit_la: '2026-12-15T10:00:00Z' }), D(2, 'ignorat'), D(3, 'partial', { citit_la: '2026-12-15T10:00:00Z' }), D(4, 'procesat'),
      D(5, 'neprocesat', { fisier_path: null }), D(6, 'neprocesat', { nume_original: 'arhiva.zip' }), D(7, 'neprocesat'), D(9, 'partial')]
    const p = planCitire(stari, det, { estePlaceholder: d => !d.fisier_path, esteArhiva: d => /\.zip$/i.test(d.nume_original), blocat: id => (id === 7 ? 'blocat pe loturi' : null) })
    expect(p.deCitit.map(d => d.id)).toEqual([9])   // parțial FĂRĂ rezumat → se citește (doar rezumatul)
    expect(p.sarite.map(x => [x.doc.id, x.motiv])).toEqual([[1, MOTIV.citit], [2, MOTIV.ignorat], [3, MOTIV.partialCitit], [4, MOTIV.neverificat],
      [5, MOTIV.placeholder], [6, MOTIV.arhiva], [7, 'blocat pe loturi'], [8, MOTIV.lipsa]])
  })
  it('nimicDeCitit: necitit / în lucru / eroare / procesat fără rezumat = nu', () => {
    for (const s of ['neprocesat', 'in_lucru', 'eroare', null]) expect(nimicDeCitit({ status_procesare: s, citit_la: '2026-12-01' })).toBe(false)
    expect(nimicDeCitit({ status_procesare: 'procesat', citit_la: null })).toBe(false)
    expect(nimicDeCitit({ status_procesare: 'procesat', citit_la: '2026-12-01' })).toBe(true)
    expect(nimicDeCitit(null)).toBe(false)
  })
})

describe('costul estimat (Sonnet 5.5, 2 / 10 $ pe 1M)', () => {
  // pe pagină, la felii: 2500 × 2e-6 + 1200 × 1e-5 = 0,017 $; la rezumat: 1500 × 2e-6 + 800 × 1e-5 = 0,011 $; sinteza: 4000 × 2e-6 + 3000 × 1e-5 = 0,038 $
  it('necitit de 4 pagini = felii + rezumat + sinteză = 0,068 + 0,044 + 0,038 = 0,15 $', () => {
    const k = costEstimatDoc(D(1, 'neprocesat', { pagini: 4 }))
    expect(k.usd).toBeCloseTo(0.15, 10); expect(k).toMatchObject({ pagini: 4, estimat: false, peFelii: true })
  })
  it('procesat de 2 pagini = doar rezumat + sinteză = 0,022 + 0,038 = 0,06 $', () => {
    const k = costEstimatDoc(D(2, 'procesat', { pagini: 2 }))
    expect(k.usd).toBeCloseTo(0.06, 10); expect(k.peFelii).toBe(false)
  })
  it('în lucru: feliile doar pe paginile rămase (10 pagini, 6 citite → 4 × 0,017)', () => {
    expect(costEstimatDoc(D(3, 'in_lucru', { pagini: 10, pagini_procesate: 6 })).usd).toBeCloseTo(4 * 0.017 + 10 * 0.011 + 0.038, 10)
  })
  it('pagini necunoscute: din mărime (150 KB / pagină, rotunjit în sus), altfel 10 — marcate „estimat”', () => {
    expect(paginiDoc({ pagini: null, size_bytes: 450_001 })).toEqual({ pagini: 4, estimat: true })
    expect(paginiDoc({ pagini: 0, size_bytes: 10 })).toEqual({ pagini: 1, estimat: true })
    expect(paginiDoc({})).toEqual({ pagini: 10, estimat: true })
  })
  it('totalul se rotunjește în SUS la 5 cenți și numără documentele cu pagini estimate', () => {
    const t = costEstimat([D(1, 'neprocesat', { pagini: 4 }), D(2, 'procesat', { pagini: 2 }), D(3, 'neprocesat', { pagini: null, size_bytes: 150_000 })])
    // 0,15 + 0,06 + (1 × 0,017 + 1 × 0,011 + 0,038 = 0,066) = 0,276 → 0,30
    expect(t).toEqual({ usd: 0.3, pagini: 7, cuPaginiEstimate: 1 })
    expect(costEstimat([])).toEqual({ usd: 0, pagini: 0, cuPaginiEstimate: 0 })
    expect(fmtUsd(0.3)).toBe('0,30 $')
  })
})

describe('citesteToate: secvențial, sare ce s-a citit între timp, continuă după eroare, se oprește', () => {
  const lista = [D(1, 'neprocesat'), D(2, 'procesat'), D(3, 'neprocesat'), D(4, 'neprocesat')]
  const stareDin = (harta) => async d => (d.id in harta ? harta[d.id] : { status_procesare: d.status_procesare, citit_la: null })

  it('un document după altul, în ordinea listei; nu pornește următorul până nu se termină cel curent', async () => {
    const jurnal = []
    let inZbor = 0
    const citesteUnul = async (d, status) => { inZbor++; expect(inZbor).toBe(1); jurnal.push([d.id, status]); await Promise.resolve(); inZbor--; return { ok: true } }
    const r = await citesteToate(lista, { citesteUnul, stareProaspata: stareDin({}) })
    expect(jurnal).toEqual([[1, 'neprocesat'], [2, 'procesat'], [3, 'neprocesat'], [4, 'neprocesat']])
    expect(r.citite.map(x => x.doc.id)).toEqual([1, 2, 3, 4]); expect(r.erori).toEqual([]); expect(r.oprit).toBe(false)
  })
  it('starea se recitește înainte: citit între timp → sărit fără apel; starea proaspătă (nu cea din plan) ajunge la citire', async () => {
    const jurnal = []
    const r = await citesteToate(lista, { citesteUnul: async (d, s) => { jurnal.push([d.id, s]); return { ok: true } },
      stareProaspata: stareDin({ 2: { status_procesare: 'procesat', citit_la: '2026-12-21T09:00:00Z' }, 3: { status_procesare: 'procesat', citit_la: null } }) })
    expect(jurnal).toEqual([[1, 'neprocesat'], [3, 'procesat'], [4, 'neprocesat']])
    expect(r.sarite).toEqual([{ doc: lista[1], motiv: MOTIV.intreTimp }])
  })
  it('eroare pe un document (răspuns sau excepție) → trece la următorul, cu motivul', async () => {
    const r = await citesteToate(lista, { stareProaspata: stareDin({}), citesteUnul: async d => {
      if (d.id === 2) return { ok: false, eroare: 'Citirea a depășit timpul' }
      if (d.id === 3) throw new Error('rețea căzută')
      return { ok: true } } })
    expect(r.citite.map(x => x.doc.id)).toEqual([1, 4])
    expect(r.erori.map(x => [x.doc.id, x.motiv])).toEqual([[2, 'Citirea a depășit timpul'], [3, 'rețea căzută']])
  })
  it('starea nu se poate reciti → eroare, FĂRĂ apel plătit; documentul dispărut → eroare', async () => {
    const chemate = []
    const r = await citesteToate(lista.slice(0, 3), { citesteUnul: async d => { chemate.push(d.id); return { ok: true } },
      stareProaspata: async d => (d.id === 1 ? { eroare: 'JWT expired' } : d.id === 2 ? null : { status_procesare: 'neprocesat' }) })
    expect(chemate).toEqual([3])
    expect(r.erori.map(x => [x.doc.id, x.motiv])).toEqual([[1, `${MOTIV.stareNecitita}: JWT expired`], [2, MOTIV.disparut]])
  })
  it('„Oprește” în timpul documentului 2: documentul 2 se termină, 3 și 4 rămân neîncepute', async () => {
    let oprit = false
    const chemate = [], recitite = []
    const r = await citesteToate(lista, { stareProaspata: async d => { recitite.push(d.id); return stareDin({})(d) }, oprit: () => oprit,
      citesteUnul: async d => { chemate.push(d.id); if (d.id === 2) oprit = true; return { ok: true } } })
    expect(chemate).toEqual([1, 2])
    expect(recitite).toEqual([1, 2])   // după „Oprește” nu se mai atinge nici măcar starea următorului document
    expect(r.oprit).toBe(true); expect(r.citite.map(x => x.doc.id)).toEqual([1, 2]); expect(r.neincepute.map(d => d.id)).toEqual([3, 4])
  })
  it('refuzul porții pe cheltuială e terminal: nu se mai încearcă restul', async () => {
    const chemate = []
    const r = await citesteToate(lista, { stareProaspata: stareDin({}),
      citesteUnul: async d => { chemate.push(d.id); return d.id === 2 ? { ok: false, poarta: true, eroare: 'poarta' } : { ok: true } } })
    expect(chemate).toEqual([1, 2])
    expect(r.poarta).toBe(true); expect(r.erori.map(x => x.doc.id)).toEqual([2]); expect(r.neincepute.map(d => d.id)).toEqual([3, 4])
  })
  it('„Oprește” / fișa închisă CÂT se recitește starea: apelul plătit nu mai pornește, documentul rămâne neînceput (review r1 P1-1)', async () => {
    let oprit = false
    const chemate = []
    const r = await citesteToate(lista, { oprit: () => oprit, citesteUnul: async d => { chemate.push(d.id); return { ok: true } },
      stareProaspata: async d => { if (d.id === 2) oprit = true; return { status_procesare: d.status_procesare, citit_la: null } } })
    expect(chemate).toEqual([1])
    expect(r.oprit).toBe(true); expect(r.neincepute.map(d => d.id)).toEqual([2, 3, 4])
  })
  it('starea canonică recitită: text OCR neverificat → sărit cu motivul lui; „citit” (ex. ignorat) → citit între timp; fără apel (review r1 P2-3)', async () => {
    const chemate = []
    const r = await citesteToate(lista.slice(0, 3), { citesteUnul: async d => { chemate.push(d.id); return { ok: true } },
      stareProaspata: stareDin({ 1: { stare: 'text_neverificat', status_procesare: 'procesat', citit_la: null }, 2: { stare: 'citit', status_procesare: 'procesat', citit_la: null } }) })
    expect(chemate).toEqual([3])
    expect(r.sarite.map(x => [x.doc.id, x.motiv])).toEqual([[1, MOTIV.neverificat], [2, MOTIV.intreTimp]])
  })
  it('progresul anunță i/n și numele documentului curent, inclusiv textul citirii pe felii', async () => {
    const p = []
    await citesteToate(lista.slice(0, 2), { stareProaspata: stareDin({}), onProgres: x => p.push(`${x.i}/${x.n} ${x.doc.id} ${x.text}`),
      citesteUnul: async (d, s, anunta) => { anunta('⏳ citesc pe felii (1)…'); return { ok: true } } })
    expect(p).toEqual(['1/2 1 ⏳ verific starea…', '1/2 1 ⏳ citesc pe felii (1)…', '2/2 2 ⏳ verific starea…', '2/2 2 ⏳ citesc pe felii (1)…'])
  })
})
