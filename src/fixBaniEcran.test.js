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
    // r4: antetul îl compune comandaDinCerere (achizitiiSalvare.js), cu moneda aleasă
    expect(ins).toMatch(/const intentie = comandaDinCerere\(\{[^}]*livrareTip, moneda,/)
    expect(citeste('achizitiiSalvare.js')).toMatch(/livrare_tip: livrareTip \|\| 'sediu',\n\s+moneda,/)
    expect(ins).not.toMatch(/moneda: 'RON'/)
    expect(citeste('achizitiiSalvare.js')).not.toMatch(/moneda: 'RON'/)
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
    // 20270326a: comparat pe lei rotunjiți la ban, ca pe server
    expect(form).toMatch(/const vaSariAprobarea = cursCunoscut && total > 0 && subPragLei\(totalLei\)/)
    expect(form).toMatch(/\{total > 0 && !monedaAleasa && \(/)
    expect(form).toMatch(/\{total > 0 && cursCunoscut && \(/)
    expect(form).toMatch(/!cursCunoscut \? '🚀 Trimite' : vaSariAprobarea \?/)
  })
  // 20270326a: salvarea comenzii (antet + repere + legătura cu cererea internă) e pe SERVER, într-un singur apel (fn_cf_salveaza), cu versiunea
  // comenzii (updated_at) verificată sub lock și cheie de intenție; formularul nu mai scrie direct nici antetul, nici reperele
  it('editarea din formular: un singur apel pe server cu versiunea citită; „conflict” = nimic scris, formularul păstrează valorile omului', () => {
    expect(form).toMatch(/const \[versiune, setVersiune\] = useState\(comanda\?\.updated_at \?\? null\)/)
    // r2 (jak r1): reperele citite se înlocuiesc la conflict (liniiCitite); versiunea nouă se adoptă doar dacă antetul e neschimbat
    // r7: antetul poartă starea citită la deschidere (cuStareCitita)
    expect(form).toMatch(/salvareCF\.executa\(idPlan, \(\) => planSalvare\(\{\n\s*comandaId: comanda\?\.id \?\? null, versiune, antet: cuStareCitita\(header, comanda\), linii: liniiFormularPentruServer\(deSalvat, liniiCitite\), mod: 'salveaza',/)
    expect(form).toMatch(/if \(u\.stare === 'conflict'\) \{[\s\S]*?rezolvaConflictFormular\(\{ liniiForm: linii, antetCitit: comanda, rezultat: u\.rezultat, cheieNoua: uniq8 \}\)[\s\S]*?else setVersiune\(rc\.versiune\)/)
    // identitățile (cine confirmă juridic, numărul comenzii, cine emite) le pune serverul din sesiune, nu ecranul
    expect(form).not.toMatch(/confirmare_juridica_de|fn_next_numar_comanda_furnizor|updated_at: new Date\(\)/)
    expect(form).not.toMatch(/\.from\('comenzi_furnizor_linii'\)|\.from\('comenzi_furnizor'\)\.(insert|update)/)
    // reperele existente păstrează identitatea și valorile citite (CAS pe rând, pe server)
    expect(form).toMatch(/\.map\(l => linieFormularDinComanda\(l, uniq8\(\)\)\)/)
    expect(Date.parse('2026-12-28T10:00:00.123Z')).toBe(Date.parse('2026-12-28T10:00:00.123+00:00'))
  })
})
