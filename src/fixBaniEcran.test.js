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
    expect(src).toMatch(/repFaraForm, repTermen \|\| null, repLivrare, repMoneda\)/)
    expect(src).toMatch(/disabled=\{busy \|\| !nrLiniiAlese \|\| !monedaAleasa\}/)
    expect(src).toMatch(/async \(cerere, lineIds, furnizorId, faraFormular, termen, livrareTip, moneda\) =>/)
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
    expect(form).toMatch(/const vaSariAprobarea = monedaAleasa && total > 0 && totalLei < PRAG_APROBARE_LEI/)
    expect(form).toMatch(/\{total > 0 && !monedaAleasa && \(/)
    expect(form).toMatch(/\{total > 0 && monedaAleasa && \(/)
    expect(form).toMatch(/!monedaAleasa \? '🚀 Trimite' : vaSariAprobarea \?/)
  })
  it('antetul se rescrie doar dacă starea e cea deschisă și fără recepție (0 rânduri = nimic salvat)', () => {
    expect(form).toMatch(/\.update\(header\)\.eq\('id', comandaId\)\n\s+\.eq\('status', comanda\.status\)\.is\('receptie_mp_la', null\)\.is\('receptie_achizitii_la', null\)\.select\('id'\)/)
    expect(form).toMatch(/if \(!Array\.isArray\(upd\) \|\| upd\.length !== 1\) throw new Error\(/)
    // ștergerea reperelor vechi vine DUPĂ verificarea antetului
    expect(form.indexOf("upd.length !== 1")).toBeLessThan(form.indexOf(".from('comenzi_furnizor_linii').select('*')"))
  })
})
