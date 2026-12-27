// Cursul comenzilor în altă monedă (20270325a): regulile din ecran + legarea lor în Achizitii.jsx / CereriInterneProiect.jsx (sursă, fără DOM)
import { describe, it, expect, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { PRAG_APROBARE_LEI, esteLei, cursValid, cursComenzii, lipsesteCursul, totalInLei, totalComenziiInLei, pretInLei, pragAprobare, poateSchimbaCursul } from './achizitiiCurs.js'

vi.mock('./lib/supabase.js', () => ({ supabase: {} }))
vi.mock('./ReceptieBucatiModal.jsx', () => ({ default: () => null }))
vi.mock('./CereriInterneProiect.jsx', () => ({ default: () => null }))
vi.mock('jspdf', () => ({ default: function () {} }))
vi.mock('html2canvas', () => ({ default: async () => null }))
import { buildComandaPdfHtml, MONEDE_COMANDA } from './Achizitii.jsx'

const citeste = f => readFileSync(new URL('./' + f, import.meta.url), 'utf8').replace(/\r/g, '')

describe('cursValid: numărul scris de om', () => {
  it('acceptă 5 / 5,05 / 4.9871; refuză gol, text, 0, negativ, ≥ 1000, 5 zecimale (limitele CHECK-ului)', () => {
    expect(cursValid('5')).toMatchObject({ ok: true, valoare: 5 })
    expect(cursValid(' 5,05 ')).toMatchObject({ ok: true, valoare: 5.05 })
    expect(cursValid('4.9871')).toMatchObject({ ok: true, valoare: 4.9871 })
    expect(cursValid('')).toMatchObject({ ok: false, gol: true })
    expect(cursValid(null)).toMatchObject({ ok: false, gol: true })
    expect(cursValid('cinci')).toMatchObject({ ok: false, gol: false })
    expect(cursValid('0')).toMatchObject({ ok: false })
    expect(cursValid('-5')).toMatchObject({ ok: false })
    expect(cursValid('1000')).toMatchObject({ ok: false })
    expect(cursValid('5.12345')).toMatchObject({ ok: false, eroare: expect.stringMatching(/4 zecimale/) })
    expect(cursValid('1e3')).toMatchObject({ ok: false })
  })
})

describe('lei / curs / total în lei', () => {
  it('RON și LEI (orice literă, cu spații) sunt lei; EUR nu', () => {
    expect(esteLei('RON')).toBe(true); expect(esteLei(' lei ')).toBe(true); expect(esteLei('EUR')).toBe(false); expect(esteLei('')).toBe(false); expect(esteLei(null)).toBe(false)
  })
  it('cursul comenzii vine ca text din PostgREST; lipsa cursului contează doar în valută', () => {
    expect(cursComenzii({ curs_ron: '5.0500' })).toBe(5.05)
    expect(cursComenzii({ curs_ron: null })).toBe(null)
    expect(lipsesteCursul({ moneda: 'EUR', curs_ron: null })).toBe(true)
    expect(lipsesteCursul({ moneda: 'EUR', curs_ron: '5' })).toBe(false)
    expect(lipsesteCursul({ moneda: 'RON', curs_ron: null })).toBe(false)
    expect(lipsesteCursul(null)).toBe(false)
  })
  it('totalul în lei: lei = totalul; valută × curs; valută fără curs = necunoscut (null), nu 0 și nu totalul în valută', () => {
    expect(totalInLei(1000, 'RON', null)).toBe(1000)
    expect(totalInLei(1000, 'EUR', 5)).toBe(5000)
    expect(totalInLei(1000, 'EUR', null)).toBe(null)
    expect(totalComenziiInLei({ moneda: 'EUR', curs_ron: '4.97', linii: [{ cantitate: 100, pret_unitar: 10 }, { cantitate: 2, pret_unitar: null }] })).toBe(4970)
    expect(totalComenziiInLei({ moneda: 'EUR', curs_ron: null, linii: [{ cantitate: 100, pret_unitar: 10 }] })).toBe(null)
  })
  it('prețul în lei al intrării în stoc = regula serverului: 0 → 0, lipsă → lipsă, lei → preț, valută → o rotunjire la 4 zecimale', () => {
    expect(pretInLei(0, 'EUR', 5)).toBe(0)
    expect(pretInLei(null, 'EUR', 5)).toBe(null)
    expect(pretInLei(12.5, 'RON', null)).toBe(12.5)
    expect(pretInLei(10, 'EUR', 5)).toBe(50)
    expect(pretInLei(3.3333, 'EUR', 4.9871)).toBe(16.6235)
    expect(pretInLei(12.5, 'EUR', null)).toBe(null)
  })
})

describe('pragul de aprobare de 2.500 lei se judecă pe valoarea în LEI', () => {
  const judeca = (total, moneda, curs) => pragAprobare({ total, moneda, curs, monedeAcceptate: MONEDE_COMANDA })
  it('1.000 EUR la cursul 5 = 5.000 lei → intră în aprobare (răspunsul la întrebarea din brief)', () => {
    expect(judeca(1000, 'EUR', 5)).toBe('aprobare')
  })
  it('400 EUR × 5 = 2.000 lei → emitere directă; 500 EUR × 5 = 2.500 lei → aprobare (pragul e inclusiv); același total, alt curs → alt rezultat', () => {
    expect(judeca(400, 'EUR', 5)).toBe('direct')
    expect(judeca(500, 'EUR', 5)).toBe('aprobare')
    expect(judeca(510, 'EUR', 4.8)).toBe('direct')
    expect(judeca(510, 'EUR', 5)).toBe('aprobare')
  })
  it('lei: 2.499 direct, 2.500 aprobare; fără curs în valută nu se decide (fara_curs); fără monedă / fără preț la fel', () => {
    expect(judeca(2499, 'RON', null)).toBe('direct')
    expect(judeca(2500, 'RON', null)).toBe('aprobare')
    expect(judeca(1000, 'EUR', null)).toBe('fara_curs')
    expect(judeca(1000, '', null)).toBe('fara_moneda')
    expect(judeca(0, 'EUR', 5)).toBe('gol')
    expect(PRAG_APROBARE_LEI).toBe(2500)
  })
})

describe('schimbarea cursului în ecran (aproximația dovezii de recepție; serverul decide)', () => {
  const baza = { status: 'emisa', moneda: 'EUR', curs_ron: '5', linii: [{ cantitate_primita: null, cantitate_intrata_stoc: 0 }] }
  it('fără recepție se schimbă; după recepție (status / câmpuri / linii primite) nu; cursul LIPSĂ se completează oricând', () => {
    expect(poateSchimbaCursul(baza)).toBe(true)
    expect(poateSchimbaCursul({ ...baza, status: 'receptionata' })).toBe(false)
    expect(poateSchimbaCursul({ ...baza, receptie_mp_la: '2026-12-27' })).toBe(false)
    expect(poateSchimbaCursul({ ...baza, linii: [{ cantitate_primita: 2 }] })).toBe(false)
    expect(poateSchimbaCursul({ ...baza, status: 'receptionata', curs_ron: null })).toBe(true)
    expect(poateSchimbaCursul({ ...baza, status: 'anulata', curs_ron: null })).toBe(false)
  })
  it('marcajul înghețării (curs_inghetat_la, scris de server) e definitiv: cu statusul întors la „emisă” cursul nu se mai schimbă; cursul LIPSĂ se completează', () => {
    expect(poateSchimbaCursul({ ...baza, curs_inghetat_la: '2026-12-27T10:00:00+02:00' })).toBe(false)
    expect(poateSchimbaCursul({ ...baza, status: 'emisa', receptie_mp_la: null, curs_inghetat_la: '2026-12-27T10:00:00+02:00' })).toBe(false)
    expect(poateSchimbaCursul({ ...baza, curs_ron: null, curs_inghetat_la: '2026-12-27T10:00:00+02:00' })).toBe(true)
    expect(poateSchimbaCursul({ ...baza, curs_inghetat_la: null })).toBe(true)
  })
})

describe('PDF-ul comenzii: prețul în moneda comenzii, cursul NU apare', () => {
  const c = {
    id: 1, numar_comanda: 'CF-TEST-VALUTA', status: 'emisa', moneda: 'EUR', curs_ron: '4.9871', data_emitere: '2026-12-27', livrare_tip: 'sediu',
    linii: [{ id: 10, denumire: 'Robinet DN100', um: 'buc', cantitate: 3, pret_unitar: 3.3333, display_order: 1 }], aprobari: [],
  }
  const ctx = { furnizorNume: 'Furnizor Test SRL', furnizorCui: 'RO1', contractNr: '', proiectNume: 'Proiect test', livrareTxt: 'Sediu', semnaturi: [] }
  it('conține moneda și prețul în EUR; nu conține cursul, cuvântul „curs” sau totalul în lei', () => {
    // fără imaginile în base64 (logo, semnături): literele lor sunt întâmplătoare
    const html = buildComandaPdfHtml(c, ctx).replace(/data:image\/[a-z]+;base64,[A-Za-z0-9+/=]+/g, 'IMG')
    expect(html).toContain('CF-TEST-VALUTA')
    expect(html).toContain('EUR')
    expect(html).not.toContain('4.9871')
    expect(html).not.toContain('4,9871')
    expect(html).not.toMatch(/curs(?!or)/i)   // „cursor:” din stiluri nu e cursul
    expect(html).not.toMatch(/\blei\b/i)
    expect(html).not.toContain('16,62')
  })
})

describe('legarea în ecrane (sursă)', () => {
  const ach = citeste('Achizitii.jsx')
  const form = ach.slice(ach.indexOf('function ComandaFormModal'), ach.indexOf('\nfunction ', ach.indexOf('function ComandaFormModal') + 30))
  const detaliu = ach.slice(ach.indexOf('function ComandaDetailModal'), ach.indexOf('\nfunction ', ach.indexOf('function ComandaDetailModal') + 30))
  it('Achizitii.jsx: fără curs fix de 5 lei; totalul în lei și „sub prag” vin din cursul comenzii', () => {
    expect(ach).not.toMatch(/CURS_EUR_APROX/)
    expect(ach).toMatch(/const totalInLei = \(c\) => totalComenziiInLei\(c\)/)
    expect(ach).toMatch(/const subPrag = \(c\) => \{ const lei = totalInLei\(c\); return lei != null && lei < PRAG_APROBARE_LEI && totalComanda\(c\) > 0 \}/)
  })
  it('formularul: câmpul de curs lângă monedă, obligatoriu la „Trimite” în valută; cursul intră în antet (null pe lei); banda de prag cere cursul', () => {
    expect(form).toMatch(/curs_ron: comanda\.curs_ron ?\?\? ''/)
    expect(form).toMatch(/Curs \(lei pentru 1 \{form\.moneda\}\)/)
    expect(form).toMatch(/curs_ron: esteLei\(form\.moneda\) \? null : \(cursForm\.ok \? cursForm\.valoare : null\),/)
    expect(form).toMatch(/if \(apoiTrimite && cereCurs && !cursForm\.ok\)/)
    expect(form).toMatch(/if \(cereCurs && !cursForm\.gol && !cursForm\.ok\)/)
    expect(form).toMatch(/const vaSariAprobarea = cursCunoscut && total > 0 && totalLei < PRAG_APROBARE_LEI/)
    expect(form).toMatch(/\{total > 0 && monedaAleasa && !cursCunoscut && \(/)
    expect(form).toMatch(/!cursCunoscut \? '🚀 Trimite' : vaSariAprobarea \?/)
  })
  it('detaliul: rândurile „Curs” și „Total în lei” pe valută; butonul de completare / modificare a cursului pentru cine poate crea comenzi', () => {
    expect(detaliu).toMatch(/<Info k="Curs"/)
    expect(detaliu).toMatch(/<Info k="Total în lei"/)
    expect(detaliu).toMatch(/poateScrieCursul = ctx\.canCreate && !esteLei\(c\.moneda\) && poateSchimbaCursul\(c\)/)
    expect(detaliu).toMatch(/actions\.salveazaCurs\(c, cursLocal\)/)
  })
  it('„Trimite” refuză în ecran o comandă în valută fără curs (înainte de orice scriere); salvarea cursului: CAS pe updated_at, mesajele CF_CURS_*', () => {
    const trimite = ach.slice(ach.indexOf('    trimite: async (c) => {'), ach.indexOf('    decideAprobare:'))
    expect(trimite).toMatch(/if \(lipsesteCursul\(c\)\) \{ showToast\(/)
    expect(trimite.indexOf('lipsesteCursul(c)')).toBeLessThan(trimite.indexOf('setBusy(true)'))
    expect(trimite).toMatch(/mesajEroareCF\(e\)/)
    const salv = ach.slice(ach.indexOf('    salveazaCurs: async (c, text) => {'), ach.indexOf('    salveazaAntet:'))
    expect(salv).toMatch(/const v = cursValid\(text\)/)
    expect(salv).toMatch(/\.update\(\{ curs_ron: v\.valoare, updated_at: ?new Date\(\)\.toISOString\(\) \}\)\.eq\('id', c\.id\)/)
    expect(salv).toMatch(/query = c\.updated_at \? query\.eq\('updated_at', c\.updated_at\) : query\.is\('updated_at', null\)/)
    expect(salv).toMatch(/mesajEroareCF\(e\)/)
  })
  it('cererea internă → comandă: cursul se cere când comanda se emite direct („fără formular”) în valută și intră în comandă', () => {
    const src = citeste('CereriInterneProiect.jsx')
    expect(src).toMatch(/const \[repCurs, setRepCurs\] = useState\(''\)/)
    expect(src).toMatch(/repFaraForm, repTermen \|\| null, repLivrare, repMoneda, repCurs\)/)
    expect(src).toMatch(/async \(cerere, lineIds, furnizorId, faraFormular, termen, livrareTip, moneda, curs\) =>/)
    expect(src).toMatch(/if \(faraFormular && !esteLei\(moneda\) && !cursOk\.ok\)/)
    expect(src).toMatch(/curs_ron: esteLei\(moneda\) \? null : \(cursOk\.ok \? cursOk\.valoare : null\),/)
    expect(src).toMatch(/disabled=\{busy \|\| !nrLiniiAlese \|\| !monedaAleasa \|\| !cursGata\}/)
  })
})
