import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'

// Teste de legare pe ecrane (sursa, fără DOM): reparațiile din runda 2 a auditului „bani pe ecran” (26.12) sunt la locul lor.
// Fișierele .jsx au CRLF → se scoate CR înainte de potrivire.
const citeste = f => readFileSync(new URL('./' + f, import.meta.url), 'utf8').replace(/\r/g, '')

describe('Financiar → analiza WinMentor: detaliul unui șantier', () => {
  const src = citeste('Financiar.jsx')
  const i = src.indexOf('function ContabilitateWMTab')
  const tab = src.slice(i, src.indexOf('\nfunction ', i + 30))
  it('doar ultimul click contează și eroarea detaliului se vede, fără să ascundă sumarul', () => {
    expect(tab).toMatch(/const drillGen = useRef\(0\)/)
    expect(tab).toMatch(/const \[eroareDrill, setEroareDrill\] = useState\(''\)/)
    expect(tab).toMatch(/const g = gen\.current, dg = \+\+drillGen\.current\n\s+setDrill\(null\); setEroareDrill\(''\)/)
    expect(tab).toMatch(/if \(g !== gen\.current \|\| dg !== drillGen\.current\) return/)
    expect(tab).toMatch(/setEroareDrill\(/)
    expect(tab).toMatch(/\{eroareDrill && \(\n\s*<div/)
    // schimbarea lunii curăță și eroarea detaliului
    expect(tab).toMatch(/setEroareDrill\(''\)[\s\S]*liniiExpertToate\(supabase, lunaSel\)/)
  })
})

describe('Generator contract montaj: valoarea se verifică înainte de a intra în text', () => {
  const src = citeste('GeneratorContractMontaj.jsx')
  it('completeaza() refuză o valoare necitibilă în loc să scrie un contract cu suma greșită', () => {
    const i = src.indexOf('const completeaza = ')
    const fn = src.slice(i, src.indexOf('setCorp(t)', i))
    expect(fn).toMatch(/citesteSumaRo\(meta\.valoare_lei\)/)
    expect(fn).toMatch(/if \([^)]*\.eroare\)/)
  })
})

describe('Cerere internă → comandă furnizor: moneda se alege explicit', () => {
  const src = citeste('CereriInterneProiect.jsx')
  it('selectorul de monedă, butonul blocat fără monedă, moneda ajunge în comandă (nu mai e RON din oficiu)', () => {
    expect(src).toMatch(/import \{[^}]*MONEDE_COMANDA[^}]*\} from '\.\/Achizitii\.jsx'/)
    expect(src).toMatch(/const \[repMoneda, setRepMoneda\] = useState\(''\)/)
    expect(src).toMatch(/const monedaAleasa = MONEDE_COMANDA\.includes\(repMoneda\)/)
    expect(src).toMatch(/<option value="" disabled>— alege —<\/option>/)
    expect(src).toMatch(/if \(!grupuri\.length \|\| !monedaAleasa\) return/)
    // 20270325a: cursul comenzii merge pe lângă monedă (obligatoriu la emiterea directă în valută)
    expect(src).toMatch(/repFaraForm, repTermen \|\| null, repLivrare, repMoneda, repCurs\)/)
    expect(src).toMatch(/disabled=\{busy \|\| !nrLiniiAlese \|\| !monedaAleasa \|\| !cursGata\}/)
    expect(src).toMatch(/async \(cerere, lineIds, furnizorId, faraFormular, termen, livrareTip, moneda, curs\) =>/)
    expect(src).toMatch(/if \(!MONEDE_COMANDA\.includes\(moneda\)\) \{ showToast\(/)
    const ins = src.slice(src.indexOf('const generateComandaFurnizor'), src.indexOf('}, [', src.indexOf('const generateComandaFurnizor')))
    expect(ins).toMatch(/livrare_tip: livrareTip \|\| 'sediu',\n\s+moneda,/)
    expect(ins).not.toMatch(/moneda: 'RON'/)
  })
  // r2 (P2): aleg EUR în panou, dar PDF-ul cererii de ofertă cerea prețuri „(RON)”
  it('PDF-ul cererii de ofertă poartă moneda aleasă (sau niciuna), nu RON din oficiu', () => {
    expect(src).toMatch(/moneda: monedaAleasa \? repMoneda : '',/)
    expect(src).not.toMatch(/moneda: 'RON'/)
    const ach = citeste('Achizitii.jsx')
    expect(ach).toMatch(/c\.moneda \? `Preț unitar ofertat \(\$\{c\.moneda\}\)` : 'Preț unitar ofertat'/)
    expect(ach).not.toMatch(/c\.moneda \|\| 'RON'/)
  })
})

describe('Catalog piese: la o citire picată indicatorii nu arată zero', () => {
  const src = citeste('PieseCatalogSection.jsx')
  it('KPI-urile arată „—” și cardul spune că istoricul lipsește, nu „nicio mașină”', () => {
    expect(src).toMatch(/value=\{eroareIncarcare \? '—' : kpi\.totCatalog\}/)
    expect(src).toMatch(/value=\{eroareIncarcare \? '—' : kpi\.totIstoric\}/)
    expect(src).toMatch(/value=\{eroareIncarcare \? '—' : kpi\.masiniCuIstoric\}/)
    expect(src).toMatch(/istoricIndisponibil=\{!!eroareIncarcare\}/)
    expect(src).toMatch(/function CodCard\(\{[^}]*istoricIndisponibil = false \}\)/)
    expect(src).toMatch(/istoricIndisponibil \? 'Istoricul montărilor nu s-a putut citi/)
    // r2 (P2): și cifrele din card („0 mașini · 0 utilizări”) arată „—” când istoricul nu s-a putut citi
    expect(src).toMatch(/\{istoricIndisponibil \? '—' : nrMasini\}/)
    expect(src).toMatch(/\{istoricIndisponibil \? '—' : nrUtilizari\}/)
  })
})

describe('Comanda furnizor: pragul de aprobare și editarea unei comenzi deschise', () => {
  const src = citeste('Achizitii.jsx')
  const form = src.slice(src.indexOf('function ComandaFormModal'), src.indexOf('\nfunction ', src.indexOf('function ComandaFormModal') + 30))
  it('banda „sub / peste prag” apare doar după alegerea monedei; fără monedă butonul nu promite emitere directă', () => {
    expect(form).toMatch(/const monedaAleasa = MONEDE_COMANDA\.includes\(form\.moneda\)/)
    // 20270325a: pe valută pragul se judecă doar cu cursul scris (cursCunoscut = monedă aleasă și, pe valută, curs valid)
    expect(form).toMatch(/const cursCunoscut = monedaAleasa && \(!cereCurs \|\| cursForm\.ok\)/)
    expect(form).toMatch(/const vaSariAprobarea = cursCunoscut && total > 0 && totalLei < PRAG_APROBARE_LEI/)
    expect(form).toMatch(/\{total > 0 && !monedaAleasa && \(/)
    expect(form).toMatch(/\{total > 0 && cursCunoscut && \(/)
    expect(form).toMatch(/!cursCunoscut \? '🚀 Trimite' : vaSariAprobarea \?/)
  })
  // salvarea comenzii (antet + linii + legătura cu cererea + versiune pe server) rămâne în docs/achizitii/SALVARE_COMANDA_SERVER.md;
  // 20270325a (review r1): antetul din formular (care acum poartă și curs_ron) se scrie cu CAS pe updated_at, ca celelalte scrieri de antet (L01)
  it('editarea din formular: antetul se scrie cu CAS pe updated_at al comenzii deschise; 0 rânduri = eroare, reperele nu se ating', () => {
    expect(form).toMatch(/let qUpd = supabase\.from\('comenzi_furnizor'\)\.update\(header\)\.eq\('id', comandaId\)\n/)
    expect(form).toMatch(/qUpd = comanda\.updated_at \? qUpd\.eq\('updated_at', comanda\.updated_at\) : qUpd\.is\('updated_at', null\)/)
    expect(form).toMatch(/const \{ data: upd, error: eUpd \} = await qUpd\.select\('id, updated_at'\)\.maybeSingle\(\)/)
    expect(form).toMatch(/if \(!upd\) throw new Error\('Comanda a fost modificată între timp/)
    // refuzul vine ÎNAINTE de citirea / ștergerea reperelor vechi
    expect(form.indexOf("if (!upd) throw new Error(")).toBeLessThan(form.indexOf(".from('comenzi_furnizor_linii').delete()"))
    expect(form).not.toMatch(/\.eq\('status', comanda\.status\)/)
    expect(form).not.toMatch(/comanda_linie_id/)
    // review r2: antetul și reperele nu sunt o tranzacție (server-side în SALVARE_COMANDA_SERVER.md); după repere se recitește updated_at și
    // o salvare străină intercalată se spune explicit (nu se raportează „Comandă actualizată.”)
    const dupaRepere = form.slice(form.indexOf(".insert(rows)"), form.indexOf("showToast(editMode ? 'Comandă actualizată.'"))
    expect(dupaRepere).toMatch(/\.select\('updated_at'\)\.eq\('id', comandaId\)\.maybeSingle\(\)/)
    // review r3: comparatia ca TIMP, pe valoarea intoarsa de server (PostgREST da „+00:00”, clientul a trimis „Z”): fara conflict fals
    expect(dupaRepere).toMatch(/if \(Date\.parse\(dupa\.updated_at\) !== Date\.parse\(antetScris\)\) throw new Error\('Comanda a fost salvată și de altcineva în același timp/)
    expect(dupaRepere).not.toMatch(/dupa\.updated_at !== header\.updated_at/)
    // r4: `upd` trăiește doar în ramura de editare; afară se folosește variabila comună (altfel ReferenceError după ce s-a scris tot)
    expect(dupaRepere).not.toMatch(/\bupd\b/)
    expect(form).toMatch(/let antetScris = null/); expect(form).toMatch(/antetScris = upd\.updated_at/)
    expect(Date.parse('2026-12-28T10:00:00.123Z')).toBe(Date.parse('2026-12-28T10:00:00.123+00:00'))
  })
})
