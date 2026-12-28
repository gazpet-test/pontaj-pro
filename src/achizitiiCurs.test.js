// Cursul comenzilor în altă monedă (20270325a): regulile din ecran + legarea lor în Achizitii.jsx / CereriInterneProiect.jsx (sursă, fără DOM)
import { describe, it, expect, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { PRAG_APROBARE_LEI, esteLei, cursValid, cursComenzii, lipsesteCursul, totalInLei, totalComenziiInLei, pretInLei, pragAprobare, poateSchimbaCursul,
  pragLaSchimbareaCursului, aprobataComplet, STATUSURI_EMISE, leiRotunjiti, subPragLei, totalLeiExact } from './achizitiiCurs.js'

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
  it('20270326a: aceeași rotunjire ca serverul (round(total, 2) >= 2500): (15 × 32,80 + 8) × 5 = 2.500,00 → aprobare; 2.499,996 lei → aprobare; 2.499,994 → direct', () => {
    expect(judeca(15 * 32.80 + 8, 'EUR', 5)).toBe('aprobare')
    expect(judeca(499.9992, 'EUR', 5)).toBe('aprobare')      // 2499,996 → 2500,00
    expect(judeca(499.9988, 'EUR', 5)).toBe('direct')        // 2499,994 → 2499,99
    expect(leiRotunjiti(2499.996)).toBe(2500); expect(leiRotunjiti(null)).toBe(null)
    expect(subPragLei(2499.996)).toBe(false); expect(subPragLei(2499.99)).toBe(true); expect(subPragLei(null)).toBe(false)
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

describe('review r5 (P1.1): după emitere, cursul nu poate trece comanda peste pragul de aprobare fără aprobare (regula serverului CF_PRAG_APROBARE, spusă în ecran)', () => {
  // scenariul din review: 500 EUR x 4,99 = 2.495 lei (emisă direct); cursul 5,01 → 2.505 lei = peste prag; 4,98 → 2.490 rămâne sub
  const emisa = { numar_comanda: 'CF-PRAG', status: 'emisa', moneda: 'EUR', curs_ron: '4.99', fara_formular: false, aprobari: [], linii: [{ cantitate: 500, pret_unitar: 1 }] }
  it('5,01 pe comanda emisă fără aprobare = mesaj cu suma, pragul și calea (draft / aprobare); 4,98 = nimic; exact 2.500 = oprit (pragul e inclusiv)', () => {
    const m = pragLaSchimbareaCursului(emisa, 5.01)
    expect(m).toMatch(/2\.505/); expect(m).toMatch(/2500 lei/); expect(m).toMatch(/draft/); expect(m).toMatch(/aprobare/)
    expect(pragLaSchimbareaCursului(emisa, 4.98)).toBe(null)
    expect(pragLaSchimbareaCursului(emisa, 5)).not.toBe(null)
  })
  it('ca pe server (runda 2 / 3): doar creșterea valorii în lei e oprită — pe o comandă veche de 1.000 EUR la 5 (5.000 lei, fără aprobare) scăderea la 4,9 și cursul egal trec, 5,1 e oprit', () => {
    const mare = { ...emisa, curs_ron: '5', linii: [{ cantitate: 1000, pret_unitar: 1 }] }
    expect(pragLaSchimbareaCursului(mare, 4.9)).toBe(null)
    expect(pragLaSchimbareaCursului(mare, 5)).toBe(null)
    expect(pragLaSchimbareaCursului(mare, 5.1)).toMatch(/5\.100/)
    // cursul vechi ca număr / text cu virgulă: aceeași judecată
    expect(pragLaSchimbareaCursului({ ...mare, curs_ron: 5 }, 4.9)).toBe(null)
    expect(pragLaSchimbareaCursului({ ...mare, curs_ron: 5 }, 5.1)).not.toBe(null)
  })
  it('nu se aplică: comandă în draft / în aprobare, telefonică (fără formular), în lei, cu aprobarea completă, fără curs (completarea unui curs LIPSĂ) sau cu un curs nou invalid', () => {
    expect(pragLaSchimbareaCursului({ ...emisa, status: 'draft' }, 5.01)).toBe(null)
    expect(pragLaSchimbareaCursului({ ...emisa, status: 'in_aprobare' }, 5.01)).toBe(null)
    expect(pragLaSchimbareaCursului({ ...emisa, fara_formular: true }, 5.01)).toBe(null)
    expect(pragLaSchimbareaCursului({ ...emisa, moneda: 'RON', curs_ron: null }, 5.01)).toBe(null)
    expect(pragLaSchimbareaCursului({ ...emisa, aprobari: [{ status: 'aprobat' }, { status: 'aprobat' }] }, 5.01)).toBe(null)
    expect(pragLaSchimbareaCursului({ ...emisa, aprobari: [{ status: 'aprobat' }, { status: 'in_asteptare' }] }, 5.01)).not.toBe(null)
    expect(pragLaSchimbareaCursului({ ...emisa, curs_ron: null }, 5.01)).toBe(null)
    expect(pragLaSchimbareaCursului(emisa, 0)).toBe(null)
    expect(pragLaSchimbareaCursului(null, 5.01)).toBe(null)
    for (const s of ['in_tranzit', 'ajunsa', 'receptionata', 'in_stoc']) expect(pragLaSchimbareaCursului({ ...emisa, status: s }, 5.01)).not.toBe(null)
    expect(STATUSURI_EMISE).toEqual(['emisa', 'in_tranzit', 'ajunsa', 'receptionata', 'in_stoc'])
    expect(aprobataComplet({ aprobari: [] })).toBe(false)
    expect(aprobataComplet({ aprobari: [{ status: 'aprobat' }] })).toBe(true)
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
    // 20270326a: comparat pe lei rotunjiți la ban, ca pe server
    expect(ach).toMatch(/const subPrag = \(c\) => subPragLei\(totalInLei\(c\)\) && totalComanda\(c\) > 0/)
  })
  it('formularul: câmpul de curs lângă monedă, obligatoriu la „Trimite” în valută; cursul intră în antet (null pe lei); banda de prag cere cursul', () => {
    expect(form).toMatch(/curs_ron: comanda\.curs_ron ?\?\? ''/)
    expect(form).toMatch(/Curs \(lei pentru 1 \{form\.moneda\}\)/)
    expect(form).toMatch(/curs_ron: esteLei\(form\.moneda\) \? null : \(cursForm\.ok \? cursForm\.valoare : null\),/)
    expect(form).toMatch(/if \(apoiTrimite && cereCurs && !cursForm\.ok\)/)
    expect(form).toMatch(/if \(cereCurs && !cursForm\.gol && !cursForm\.ok\)/)
    expect(form).toMatch(/const vaSariAprobarea = cursCunoscut && total > 0 && subPragLei\(totalLei\)/)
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
    // r5 (P1.1): pragul se spune în ecran înainte de trimitere (serverul refuză oricum cu CF_PRAG_APROBARE)
    expect(salv).toMatch(/const prag = pragLaSchimbareaCursului\(c, v\.valoare\)\n\s*if \(prag\) \{ showToast\(prag, 'error'\); return false \}/)
    expect(salv.indexOf('pragLaSchimbareaCursului(c, v.valoare)')).toBeLessThan(salv.indexOf('setBusy(true)'))
  })
  it('r5 (P1.1) + 20270326a: emiterea recitește versiunea comenzii ÎNAINTE de PDF și scrie „emisă” prin fn_cf_salveaza (mod emite, versiunea citită; conflict = nu emis); trecerea în aprobare cu CAS', () => {
    const emite = ach.slice(ach.indexOf('  const emiteComanda = async (c) => {'), ach.indexOf('\n  }\n', ach.indexOf('  const emiteComanda = async (c) => {')) + 4)
    expect(emite.length).toBeGreaterThan(200)
    expect(emite).toMatch(/\.select\('id, status, updated_at'\)\.eq\('id', c\.id\)\.maybeSingle\(\)/)
    expect(emite).toMatch(/if \(!acum \|\| !\['draft', 'in_aprobare'\]\.includes\(acum\.status\) \|\| Date\.parse\(acum\.updated_at\) !== Date\.parse\(c\.updated_at\)\)/)
    // r3: PDF-ul se generează în facePdf, chemată abia la încărcare — recitirea vine înaintea ei
    expect(emite.indexOf("select('id, status, updated_at')")).toBeGreaterThan(0)
    expect(emite.indexOf("select('id, status, updated_at')")).toBeLessThan(emite.indexOf('await uploadPdf(await facePdf(), path, { upsert: false })'))
    // 20270326a: scrierea „emisă” o face serverul, pe versiunea citită; o emitere fără răspuns se retrimite identic (același PDF)
    // r4: emiterea nouă = o intenție nouă (salvareCF.executa); reluarea = EXACT planul vechi (salvareCF.reia), fără recompunere; comanda
    // aprobată („în aprobare”) se emite prin modul dedicat emite_aprobare
    expect(emite).toMatch(/: await salvareCF\.executa\(idEmitere, \(\) => planSalvare\(\{\n\s*comandaId: c\.id, versiune: c\.updated_at, antet: \{ data_emitere: cFull\.data_emitere, pdf_comanda_path: path \}, linii: null,\n\s*mod: c\.status === 'in_aprobare' \? 'emite_aprobare' : 'emite',/)
    expect(emite).toMatch(/const rez = pdf\.reluare\n\s*\? await salvareCF\.reia\(idEmitere, planVechi, cine\.uid\)/)
    // r2 (jak r1 P1): calea PDF-ului la reluare vine din planul vechi (pdfEmitere), fără regenerare / reîncărcare
    expect(emite).toMatch(/const pdf = pdfEmitere\(planVechi, \(\) => /)
    expect(emite).toMatch(/const path = pdf\.cale\n/)
    expect(emite).toMatch(/\n    if \(!pdf\.reluare\) \{/)
    expect(emite).toMatch(/if \(u\.stare === 'conflict'\) throw new Error\(/)
    expect(emite).toMatch(/if \(u\.stare !== 'ok'\) throw new Error\(u\.mesaj\)/)
    expect(emite).not.toMatch(/status: 'emisa'|emisa_de: profile\.id|\.from\('comenzi_furnizor'\)\.update/)
    const trimite = ach.slice(ach.indexOf('    trimite: async (c) => {'), ach.indexOf('    decideAprobare:'))
    expect(trimite).toMatch(/\.update\(\{ status: 'in_aprobare', updated_at: new Date\(\)\.toISOString\(\) \}\)\.eq\('id', c\.id\)\.eq\('status', 'draft'\)/)
    expect(trimite).toMatch(/q2 = c\.updated_at \? q2\.eq\('updated_at', c\.updated_at\) : q2\.is\('updated_at', null\)/)
    expect(trimite).toMatch(/if \(!d2\) throw new Error\(/)
    // mesajul codului de server în ecran
    expect(citeste('achizitiiRetur.js')).toMatch(/CF_PRAG_APROBARE: 'Comanda trece de pragul de 2\.500 lei fără aprobare — retrageți-o în draft sau trimiteți-o la aprobare/)
  })
  it('r5 (P1.2): „Recepție + transport” și predarea verifică cursul în PLAN (înainte de PDF și de primul RPC): planul refuză, iar ecranul rulează planul de probă înaintea documentelor; reluarea planurilor neconfirmate rămâne', () => {
    const retur = citeste('achizitiiRetur.js')
    expect(retur).toMatch(/import \{ lipsesteCursul \} from '\.\/achizitiiCurs\.js'/)
    const pp = retur.slice(retur.indexOf('export function planPredare('), retur.indexOf('export function planTransportDirect('))
    const pt = retur.slice(retur.indexOf('export function planTransportDirect('), retur.indexOf('\n}\n', retur.indexOf('export function planTransportDirect(')))
    for (const p of [pp, pt]) {
      expect(p).toMatch(/const fc = eroareCursLipsa\(comanda\)\s*\n?\s*if \(fc\) return \{ eroare: fc, blocate \}/)
      expect(p.indexOf('eroareCursLipsa(comanda)')).toBeLessThan(p.indexOf('rpc:'))
    }
    const rt = ach.slice(ach.indexOf('  const finalizeazaReceptieTransport = async'), ach.indexOf('  const finalizeazaReceptieTransport = async') + 6000)
    expect(rt.length).toBeGreaterThan(200)
    expect(rt).toMatch(/if \(!reluare\) \{[\s\S]*?const proba = planTransportDirect\(c\)[\s\S]*?if \(proba\?\.eroare\)/)
    expect(rt.indexOf('planTransportDirect(c)')).toBeLessThan(rt.indexOf('renderHtmlToPdfBlob'))
    expect(rt.indexOf('executaCF(idPlan')).toBeGreaterThan(0)
    expect(rt.indexOf('planTransportDirect(c)')).toBeLessThan(rt.indexOf('executaCF(idPlan'))
    expect(rt).toMatch(/reluare/)
  })
  it('Magazie (r5 runda 2): totalurile „Valoare stoc” și valoarea pe magazie poartă „*” când există poziții fără cost cunoscut (valoare incompletă), ca grupele', () => {
    const mag = citeste('Magazie.jsx')
    expect(mag).toMatch(/const valoarePartiala = valoareTotala > 0 && stocuri\.some\(s => s\.cost_mediu == null\)/)
    expect(mag).toMatch(/fmtLei\(valoareTotala\) \+ \(valoarePartiala \? ' \*' : ''\)/)
    expect(mag).toMatch(/const partial = valoare > 0 && items\.some\(s => s\.cost_mediu == null\)/)
    expect(mag).toMatch(/return \{ pozitii, subPrag, valoare, partial \}/)
    expect(mag).toMatch(/fmtNr\(Math\.round\(st\.valoare\)\) \+ ' lei' \+ \(st\.partial \? ' \*' : ''\)/)
    // grupele aveau deja marcajul
    expect(mag).toMatch(/const partial = gr\.items\.some\(s => s\.cost_mediu == null\) && valGrup > 0/)
  })
  it('cererea internă → comandă: cursul se cere când comanda se emite direct („fără formular”) în valută și intră în comandă', () => {
    const src = citeste('CereriInterneProiect.jsx')
    expect(src).toMatch(/const \[repCurs, setRepCurs\] = useState\(''\)/)
    expect(src).toMatch(/repFaraForm, repTermen \|\| null, repLivrare, repMoneda, repCurs\)/)
    expect(src).toMatch(/async \(cerere, lineIds, furnizorId, faraFormular, termen, livrareTip, moneda, curs\) =>/)
    expect(src).toMatch(/if \(faraFormular && !esteLei\(moneda\) && !cursOk\.ok\)/)
    expect(src).toMatch(/curs: esteLei\(moneda\) \? null : \(cursOk\.ok \? cursOk\.valoare : null\),/)
    expect(citeste('achizitiiSalvare.js')).toMatch(/\n    curs_ron: curs,\n/)
    expect(src).toMatch(/disabled=\{busy \|\| !nrLiniiAlese \|\| !monedaAleasa \|\| !cursGata\}/)
  })
})

describe('r4 (P2): totalul în lei din ecran = cel al serverului (zecimale exacte, rotunjit la bani o dată, la final)', () => {
  // 2,5 × 897,81 + 255,47 = 2.499,995 → serverul (numeric, round(…, 2)) = 2.500 = la prag; pe float ecranul vedea 2.499,99 (sub prag)
  const c = { moneda: 'RON', linii: [{ cantitate: 2.5, pret_unitar: 897.81 }, { cantitate: 1, pret_unitar: 255.47 }] }
  it('exemplul din review: 2.500 lei, deci NU sub prag (cere aprobare, ca serverul)', () => {
    expect(totalComenziiInLei(c)).toBe(2500)
    expect(subPragLei(totalComenziiInLei(c))).toBe(false)
    expect(totalLeiExact([{ cantitate: '2.500', pret_unitar: '897.81' }, { cantitate: '1', pret_unitar: '255.47' }], 'RON')).toBe(2500)
  })
  it('în valută: suma exactă × cursul, rotunjită la bani; fără curs valid = necunoscut', () => {
    expect(totalLeiExact([{ cantitate: 3, pret_unitar: 0.1 }], 'EUR', 4.9775)).toBe(1.49)
    expect(totalLeiExact([{ cantitate: 15, pret_unitar: 32.8 }, { cantitate: 1, pret_unitar: 8 }], 'EUR', 5)).toBe(2500)
    expect(totalLeiExact([{ cantitate: 1, pret_unitar: 1 }], 'EUR', null)).toBe(null)
    expect(totalComenziiInLei({ moneda: 'EUR', curs_ron: 5, linii: [{ cantitate: 6, pret_unitar: 116.666 }, { cantitate: 18, pret_unitar: 100 }] })).toBe(12499.98)
  })
  it('cursul schimbat: pragul se judecă pe totalul exact (același calcul ca serverul)', () => {
    const e = { moneda: 'EUR', curs_ron: 4.9, status: 'emisa', linii: [{ cantitate: 2.5, pret_unitar: 179.562 }, { cantitate: 1, pret_unitar: 51.094 }] }
    // 2,5 × 179,562 + 51,094 = 499,999 EUR; × 5 = 2.499,995 → 2.500 lei (la prag) — refuz în ecran, ca pe server
    expect(totalLeiExact(e.linii, 'EUR', 5)).toBe(2500)
    expect(pragLaSchimbareaCursului(e, 5)).toEqual(expect.any(String))
  })
})
