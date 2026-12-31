// Audit de noapte 26.12.2026 — alertele de birou (D2, D4, D8, D12, D13) + dovezi din sursă că ecranele folosesc regulile de aici.
// Fiecare „it” pică pe codul vechi: regula veche dădea alt rezultat (comentat la fiecare caz).
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import {
  adunaZile, ziAnterioara, inceputSaptamanii, zileLucratoareInapoi, absentiInZilele, contracteDeAlertat, textContracte, textZileContract,
  expirareEfectivaPolita, zilePolita, statusDocumentPersonal, lipsaObligatorii, tipuriPrezentePeAngajat,
} from './alerteBirou.js'
import { alerteFlota, ultimulDocumentPeTip } from '../adminAlerte.js'
import { calculeazaAlerte } from '../tv/tvAlerte.js'
import { marcheazaDubluri, bazaRandului, MSG_DUBLURA, MSG_DUBLURA_LOT, MSG_MARIME } from './hrImportDubluri.js'

const sursa = cale => readFileSync(new URL(cale, import.meta.url), 'utf8').replace(/\r\n?/g, '\n')

describe('zile (ISO, fără fus)', () => {
  it('adună / scade zile pe calendar, inclusiv peste schimbarea de an', () => {
    expect(adunaZile('2026-12-26', 30)).toBe('2027-01-25')
    expect(ziAnterioara('2027-01-01')).toBe('2026-12-31')
    expect(adunaZile('2026-12-26', -30)).toBe('2026-11-26')
  })
  it('începutul săptămânii e LUNEA zilei date (codul vechi: toISOString() după setHours(0) dădea duminica dinainte în România)', () => {
    expect(inceputSaptamanii('2026-12-26')).toBe('2026-12-21')   // sâmbătă → luni
    expect(inceputSaptamanii('2026-12-27')).toBe('2026-12-21')   // duminică → lunea aceleiași săptămâni, nu lunea următoare
    expect(inceputSaptamanii('2026-12-21')).toBe('2026-12-21')   // luni → ea însăși
  })
})

describe('D2 — „fără pontaj 3 zile”: 3 zile LUCRĂTOARE înapoi', () => {
  it('luni se uită la miercuri, joi, vineri (codul vechi: doar 3 zile calendaristice, luni avea 1 zi → alerta nu se calcula)', () => {
    expect(zileLucratoareInapoi('2026-12-28', 3)).toEqual(['2026-12-25', '2026-12-24', '2026-12-23'])
  })
  it('sărbătorile legale din calendar se sar (codul vechi: 25.12 număra ca zi fără pontaj)', () => {
    const libere = new Set(['2026-12-25', '2027-01-01'])
    expect(zileLucratoareInapoi('2027-01-04', 3, libere)).toEqual(['2026-12-31', '2026-12-30', '2026-12-29'])
    expect(zileLucratoareInapoi('2026-12-28', 3, libere)).toEqual(['2026-12-24', '2026-12-23', '2026-12-22'])
  })
  it('absent = fără prezență ȘI fără normă în TOATE zilele; un rând cu normă protejează', () => {
    const zile = ['2026-12-24', '2026-12-23', '2026-12-22']
    const recs = [
      { employee_id: 1, date: '2026-12-23', check_in: '07:00', norma: null },
      { employee_id: 2, date: '2026-12-22', check_in: null, norma: 'CO' },
      { employee_id: 3, date: '2026-12-22', check_in: null, norma: null },   // rând gol = tot absent
    ]
    expect(absentiInZilele([{ id: 1 }, { id: 2 }, { id: 3 }, { id: 4 }], recs, zile).map(e => e.id)).toEqual([3, 4])
    expect(absentiInZilele([{ id: 1 }], recs, [])).toEqual([])   // fără zile de verificat = fără alertă (nu toți absenți)
  })
})

describe('D13 — contractele cu termen pe Panou', () => {
  const rows = [
    { employee_id: 1, contract_expiry: '2026-12-20', employees: { name: 'POP ION', active: true } },        // expirat de 6 zile, om activ
    { employee_id: 2, contract_expiry: '2026-12-20', employees: { name: 'PLECAT GEO', active: false } },   // plecat: nu apare
    { employee_id: 3, contract_expiry: '2027-01-10', employees: { name: 'NOU DAN', active: true } },        // în 15 zile
    { employee_id: 4, contract_expiry: '2027-03-01', employees: { name: 'TÂRZIU', active: true } },         // > 30 zile: nu
    { employee_id: 5, contract_expiry: null, employees: { name: 'NEDETERMINAT', active: true } },
    { employee_id: 6, contract_expiry: '2026-12-26', employees: { name: 'AZI', active: true } },
    // review Astra 6.3 P2: fără angajat identificat (relația null / fără `active`) nu e „contract EXPIRAT (angajat activ)”
    { employee_id: 7, contract_expiry: '2026-12-20', employees: null },
    { employee_id: 8, contract_expiry: '2026-12-20', employees: { name: 'FĂRĂ ACTIVE' } },
  ]
  it('păstrează și contractele EXPIRATE ale activilor (codul vechi: .gte(contract_expiry, azi) le pierdea a doua zi), scoate plecații și rândurile fără angajat', () => {
    const l = contracteDeAlertat(rows, '2026-12-26')
    expect(l.map(c => [c.employee_id, c.zile, c.expirat])).toEqual([[1, -6, true], [6, 0, false], [3, 15, false]])
    expect(textContracte(l)).toBe('1 contract EXPIRAT (angajat activ) · 2 contracte expiră în următoarele 30 zile')
    expect(l.map(textZileContract)).toEqual(['expirat de 6 zile', 'expiră azi', 'în 15 zile'])
  })
  it('sursa Panoului nu mai exclude expiratele și citește și `active`', () => {
    const app = sursa('../App.jsx')
    expect(app).not.toMatch(/\.gte\('contract_expiry'/)
    expect(app).toMatch(/citesteToate\(\(\) => supabase\.from\('employee_salaries'\)\.select\('\*,employees\(name,active\)'\)\.not\('contract_expiry','is',null\)\.lte\('contract_expiry',adunaZile\(azi, 30\)\)\)/)
    expect(app).toMatch(/setExpiringContracts\(contracteDeAlertat\(expiring, azi\)\)/)
  })
  it('D2 pe Panou: calendarul citit acoperă toată căutarea (60 de zile) și fără 3 zile lucrătoare alerta nu se calculează (review r1 P2)', () => {
    const app = sursa('../App.jsx')
    expect(app).toMatch(/from\('calendar_days'\)\.select\('date,type'\)\.gte\('date', adunaZile\(azi, -60\)\)\.lt\('date', azi\)/)
    expect(app).toMatch(/zileLucratoareInapoi\(azi, 3, new Set\([^\n]*\), 60\)\n\s*if \(last3\.length < 3\) throw new Error/)
  })
  it('Raport Lunar: raportul vechi se golește înaintea citirii și doar generația curentă mai scrie rezultatul (review r1 P1, r2 P1)', () => {
    const app = sursa('../App.jsx')
    expect(app).toMatch(/const loadReport=async\(\)=>\{\n\s*setLoad\(true\)\n\s*\/\/[^\n]*\n\s*setData\(\[\]\); setDetailed\(\[\]\)\n\s*\/\/[^\n]*\n\s*const actuala=generatieNoua\(genRaport\)\n/)
    // după fiecare await: eroarea pontajului, pontajul citit, angajații — toate verifică generația înainte să scrie ceva
    expect(app).toMatch(/catch \(e\) \{ if\(!actuala\(\)\) return; showToast\(mesajCitireIncompleta\('Pontajul lunii', e\), 'error'\); setLoad\(false\); return \}\n\s*if\(!actuala\(\)\) return\n/)
    expect(app).toMatch(/const \{data:emps\}=await eq; if\(!actuala\(\)\) return; if\(!emps\)\{setLoad\(false\);return\}/)
    expect(app).toMatch(/if\(!actuala\(\)\) return\n\s*setData\(stats\)\n/)
  })
})

describe('D8 — anti-dublura importului în masă se reverifică pe lista COMPLETĂ (review r1 P1)', () => {
  const BAZA_READY = { action: 'ready', errorMsg: null }, BAZA_REVIEW = { action: 'review', errorMsg: null }
  const rand = (id, employeeId, nume, extra = {}) => ({ id, employeeId, tipId: 2, file: { name: nume }, action: 'ready', isDuplicate: false, errorMsg: null, statusFinal: null, baza: BAZA_READY, ...extra })
  const incert = (id, employeeId, nume, extra = {}) => rand(id, employeeId, nume, { action: 'review', baza: BAZA_REVIEW, ...extra })
  it('fișierele alese cât lista se încărca devin „skip” când lista ajunge; cele deja importate nu se ating; lista necitită = neschimbat', () => {
    const rows = [rand(1, 7, 'ci.pdf'), rand(2, 7, 'nou.pdf'), rand(3, 8, 'ci.pdf', { statusFinal: 'success' })]
    expect(marcheazaDubluri(rows, null)).toBe(rows)
    const dupa = marcheazaDubluri(rows, new Set(['7::ci.pdf', '8::ci.pdf']))
    expect(dupa.map(r => [r.id, r.action, r.isDuplicate, r.errorMsg])).toEqual([[1, 'skip', true, MSG_DUBLURA], [2, 'ready', false, null], [3, 'ready', false, null]])
    expect(marcheazaDubluri(dupa, new Set(['7::ci.pdf', '8::ci.pdf']))).toBe(dupa)   // nimic nou = același tablou (fără re-randare)
  })
  it('un rând marcat dublură greșit (angajat schimbat) revine la BAZA lui („ready” / „review” / „peste 10 MB”), nu la ce ar ieși din employeeId && tipId', () => {
    const rows = [
      rand(1, 9, 'ci.pdf', { action: 'skip', isDuplicate: true, errorMsg: MSG_DUBLURA }),
      incert(2, 9, 'x.pdf', { action: 'skip', isDuplicate: true, errorMsg: MSG_DUBLURA }),                                    // încredere mică: rămâne „⚠ Verifică”
      rand(3, 9, 'mare.pdf', { action: 'skip', isDuplicate: true, errorMsg: MSG_DUBLURA, baza: { action: 'skip', errorMsg: MSG_MARIME } }),
      rand(4, 9, 'vechi.pdf', { action: 'skip', isDuplicate: true, errorMsg: MSG_DUBLURA, baza: undefined }),                 // fără baza (rând vechi): nu se promovează
    ]
    expect(marcheazaDubluri(rows, new Set(['7::ci.pdf'])).map(r => [r.action, r.isDuplicate, r.errorMsg]))
      .toEqual([['ready', false, null], ['review', false, null], ['skip', false, MSG_MARIME], ['review', false, null]])
    expect(bazaRandului({ action: 'review', errorMsg: null, isDuplicate: false })).toEqual(BAZA_REVIEW)
  })
  it('review Astra 6.3 P1: două exemplare ale aceluiași fișier cu angajat INCERT + un document bun → „Import 1”; șterg primul exemplar → al doilea rămâne „⚠ Verifică”, tot „Import 1” (codul vechi îl făcea „ready” și intrau DOUĂ)', () => {
    const lista = new Set()
    const lot = marcheazaDubluri([incert(1, 7, 'ci.pdf'), incert(2, 7, 'ci.pdf'), rand(3, 7, 'ok.pdf')], lista)
    expect(lot.map(r => [r.id, r.action, r.errorMsg])).toEqual([[1, 'review', null], [2, 'skip', MSG_DUBLURA_LOT], [3, 'ready', null]])
    const gata = l => l.filter(r => r.action === 'ready' && r.statusFinal !== 'success').map(r => r.id)
    expect(gata(lot)).toEqual([3])
    const dupaStergere = marcheazaDubluri(lot.filter(r => r.id !== 1), lista)   // exact ce face removeRow
    expect(dupaStergere.map(r => [r.id, r.action, r.isDuplicate, r.errorMsg])).toEqual([[2, 'review', false, null], [3, 'ready', false, null]])
    expect(gata(dupaStergere)).toEqual([3])
  })
  it('același fișier de două ori în lot: primul rămâne, al doilea „skip”; după un rând importat din lot, geamănul lui e dublură „în BD” (review r2)', () => {
    const rows = [rand(1, 7, 'ci.pdf'), rand(2, 7, 'ci.pdf'), rand(3, 7, 'Ci.pdf')]   // numele diferă prin majusculă = alt fișier (ca în BD)
    const dupa = marcheazaDubluri(rows, new Set())
    expect(dupa.map(r => [r.id, r.action, r.errorMsg])).toEqual([[1, 'ready', null], [2, 'skip', MSG_DUBLURA_LOT], [3, 'ready', null]])
    const importat = [rand(1, 7, 'ci.pdf', { statusFinal: 'success' }), rand(2, 7, 'ci.pdf')]
    expect(marcheazaDubluri(importat, new Set()).map(r => [r.id, r.action, r.errorMsg])).toEqual([[1, 'ready', null], [2, 'skip', MSG_DUBLURA]])
    // dublura din lot dispare dacă primul rând e scos (angajat schimbat)
    expect(marcheazaDubluri([rand(1, 9, 'ci.pdf'), dupa[1]], new Set()).map(r => r.action)).toEqual(['ready', 'ready'])
  })
  it('ecranul remarchează la alegerea fișierelor, la sosirea listei și încă o dată înaintea importului', () => {
    const m = sursa('../DocumenteBulkImportModal.jsx')
    expect(m).toMatch(/setRows\(prev => marcheazaDubluri\(\[\.\.\.prev, \.\.\.newRows\], existingDocs\)\)/)
    expect(m).toMatch(/useEffect\(\(\) => \{ if \(existingDocs\) setRows\(prev => marcheazaDubluri\(prev, existingDocs\)\) \}, \[existingDocs\]\)/)
    // review Astra 6.3 P1: se importă EXACT rândurile arătate „✓ Ready”; dacă reverificarea schimbă ceva, lista se actualizează și importul NU pornește
    expect(m).toMatch(/const verificate = marcheazaDubluri\(rows, existingDocs\)\n\s*if \(verificate !== rows\) \{ setRows\(verificate\); showToast\([^\n]*\); return \}\n\s*const toImport = rows\.filter\(r => r\.action === 'ready' && r\.statusFinal !== 'success'\)/)
    expect(m).toMatch(/ready: rows\.filter\(r => r\.action === 'ready' && r\.statusFinal !== 'success'\)\.length/)
    expect(m).not.toMatch(/checkDuplicate/)   // dublura o decide doar marcheazaDubluri, din baza rândului
    // review r3 P2: și după ștergerea unui rând / schimbarea angajatului (altfel geamănul rămas singur stătea „skip” cu importul blocat)
    expect(m).toMatch(/const removeRow = \(id\) => setRows\(prev => marcheazaDubluri\(prev\.filter\(r => r\.id !== id\), existingDocs\)\)/)
    expect(m).toMatch(/setRows\(prev => marcheazaDubluri\(prev\.map\(r => \{\n[\s\S]*?\n\s*return updated\n\s*\}\), existingDocs\)\)/)
  })
  it('review Jakarinos r63 P2: două documente DIFERITE cu același nume (scan.pdf), mărimi / tipuri diferite → amândouă „ready” (ca pe main); același nume + mărime + tip = dublură în lot', () => {
    const f = (nume, size, type) => ({ file: { name: nume, size, type } })
    const lot = marcheazaDubluri([rand(1, 7, 'scan.pdf', f('scan.pdf', 120000, 'application/pdf')), rand(2, 7, 'scan.pdf', f('scan.pdf', 98000, 'image/jpeg'))], new Set())
    expect(lot.map(r => [r.id, r.action, r.isDuplicate])).toEqual([[1, 'ready', false], [2, 'ready', false]])   // codul vechi: al doilea „skip”, un singur import
    expect(lot.filter(r => r.action === 'ready').length).toBe(2)
    const identice = marcheazaDubluri([rand(1, 7, 'scan.pdf', f('scan.pdf', 120000, 'application/pdf')), rand(2, 7, 'scan.pdf', f('scan.pdf', 120000, 'application/pdf'))], new Set())
    expect(identice.map(r => [r.action, r.errorMsg])).toEqual([['ready', null], ['skip', MSG_DUBLURA_LOT]])
    // față de BD cheia rămâne angajat + nume (atât păstrează tabelul): un scan.pdf existent în BD marchează ORICE scan.pdf al angajatului
    expect(marcheazaDubluri([rand(1, 7, 'scan.pdf', f('scan.pdf', 1, 'image/png'))], new Set(['7::scan.pdf'])).map(r => r.errorMsg)).toEqual([MSG_DUBLURA])
    // după importul primului din lot, un document diferit cu același nume NU e „dublură în BD” din lot (mărimea diferă), ci intră și el
    const dupaImport = marcheazaDubluri([rand(1, 7, 'scan.pdf', { ...f('scan.pdf', 120000, 'application/pdf'), statusFinal: 'success' }), rand(2, 7, 'scan.pdf', f('scan.pdf', 98000, 'image/jpeg'))], new Set())
    expect(dupaImport[1].action).toBe('ready')
  })
  it('traseul „șterg primul exemplar” → geamănul rămas devine „ready” și intră la import (review r3 P2)', () => {
    const lista = new Set()
    const lot = marcheazaDubluri([rand(1, 7, 'ci.pdf'), rand(2, 7, 'ci.pdf')], lista)
    expect(lot.map(r => r.action)).toEqual(['ready', 'skip'])
    const dupaStergere = marcheazaDubluri(lot.filter(r => r.id !== 1), lista)   // exact ce face removeRow
    expect(dupaStergere.map(r => [r.id, r.action, r.isDuplicate, r.errorMsg])).toEqual([[2, 'ready', false, null]])
    expect(dupaStergere.filter(r => r.action === 'ready').length).toBe(1)   // stats.ready > 0 → butonul Import e activ
  })
})

describe('D4 — polița prelungită prin act adițional', () => {
  const p = { tip: 'GBE', status: 'activa', data_expirare: '2026-12-01', contracte_polite_acte: [{ data_expirare_noua: '2027-03-31' }, { data_expirare_noua: '2027-01-15' }, { data_expirare_noua: null }] }
  it('expirarea efectivă = cea mai târzie dată din acte, altfel cea de pe poliță', () => {
    expect(expirareEfectivaPolita(p)).toBe('2027-03-31')
    expect(expirareEfectivaPolita({ data_expirare: '2026-12-01', contracte_polite_acte: [] })).toBe('2026-12-01')
    expect(expirareEfectivaPolita({ data_expirare: '2026-12-01' })).toBe('2026-12-01')
    expect(expirareEfectivaPolita({ data_expirare: null })).toBeNull()
  })
  it('zilele se socotesc pe expirarea efectivă (codul vechi: pe data inițială → „GBE EXPIRATĂ” la 26.12, deși e valabilă până la 31.03)', () => {
    expect(zilePolita(p, '2026-12-26')).toBe(95)
    expect(zilePolita({ data_expirare: '2026-12-26' }, '2026-12-26')).toBe(0)   // ziua expirării = 0 (codul vechi: Math.round pe ore → -1 după-amiaza)
    expect(zilePolita({ data_expirare: null }, '2026-12-26')).toBeNull()
  })
  it('lista contractelor citește actele și folosește aceeași regulă ca panoul poliței', () => {
    const s = sursa('../ContracteTertiTab.jsx')
    expect(s).toMatch(/from\('contracte_polite'\)\.select\('id, contract_id, tip, status, data_expirare, contracte_polite_acte\(data_expirare_noua\)'\)/)
    expect(s).toMatch(/const zile = zilePolita\(p, azi\)/)
    expect(s).toMatch(/const getExpEf = expirareEfectivaPolita/)
    expect(s).not.toMatch(/Math\.(ceil|round)\(\(new Date\(/)
  })
})

describe('D8 — starea documentului personal, pe ziua României', () => {
  it('în ziua expirării documentul e „expiră” (0 zile), nu „expirat” (codul vechi: Math.floor pe ore → -1 după miezul nopții UTC)', () => {
    expect(statusDocumentPersonal({ data_expirare: '2026-12-26' }, true, '2026-12-26')).toEqual({ status: 'expira_30z', zile: 0 })
    expect(statusDocumentPersonal({ data_expirare: '2026-12-25' }, true, '2026-12-26')).toEqual({ status: 'expirat', zile: -1 })
    expect(statusDocumentPersonal({ data_expirare: '2027-01-24' }, true, '2026-12-26')).toEqual({ status: 'expira_30z', zile: 29 })
    expect(statusDocumentPersonal({ data_expirare: '2027-02-23' }, true, '2026-12-26')).toEqual({ status: 'expira_60z', zile: 59 })
    expect(statusDocumentPersonal({ data_expirare: '2027-02-24' }, true, '2026-12-26')).toEqual({ status: 'valid', zile: 60 })
  })
  it('fără expirare / tip fără expirare / dată lipsă', () => {
    expect(statusDocumentPersonal({ fara_expirare: true, data_expirare: '2020-01-01' }, true, '2026-12-26').status).toBe('fara_exp')
    expect(statusDocumentPersonal({ data_expirare: '2020-01-01' }, false, '2026-12-26').status).toBe('fara_exp')
    expect(statusDocumentPersonal({ data_expirare: null }, true, '2026-12-26')).toEqual({ status: 'fara_data', zile: null })
    expect(statusDocumentPersonal({ data_expirare: 'nu e dată' }, true, '2026-12-26').status).toBe('fara_data')
  })
  it('ecranul HR calculează starea cu această regulă și citește lista complet', () => {
    const s = sursa('../TabDocumentePersonale.jsx')
    expect(s).toMatch(/statusDocumentPersonal\(d, tip\.are_expirare, azi\)/)
    expect(s).toMatch(/citesteToate\(\(\) => supabase\.from\('hr_documente_personale'\)/)
    expect(s).not.toMatch(/Math\.floor\(diffMs/)
    const m = sursa('../DocumenteBulkImportModal.jsx')
    expect(m).toMatch(/citesteToate\(\(\) => supabase\.from\('hr_documente_personale'\)\.select\('id, employee_id, fisier_nume'\)\)/)
    expect(m).toMatch(/disabled=\{importing \|\| stats\.ready === 0 \|\| importBlocat\}/)
  })
})

describe('D8 — „lipsă obligatorii” pe persoană se calculează pe TOATE actele active, nu pe cele rămase după filtre (review Astra 6.3 P2)', () => {
  const tipuri = [
    { id: 1, activ: true, obligatoriu_ro: true, obligatoriu_non_ue: true },
    { id: 2, activ: true, obligatoriu_ro: true, permite_multiple: true },     // multiple: nu intră la „lipsă”
    { id: 3, activ: true, obligatoriu_non_ue: true },
    { id: 4, activ: false, obligatoriu_ro: true },                            // tip dezactivat: nu
  ]
  const documente = [
    { employee_id: 7, tip_id: 1, status: 'valid', activ: true },
    { employee_id: 7, tip_id: 3, status: 'expirat', activ: false },            // în istoric: nu contează ca prezent
    { employee_id: 8, tip_id: 3, status: 'expirat', activ: true },
  ]
  it('cu filtrul „EXPIRATE” ales, actul VALID al omului nu devine „lipsă”', () => {
    const prezente = tipuriPrezentePeAngajat(documente)
    expect([...prezente.get(7)]).toEqual([1])
    expect(lipsaObligatorii(tipuri, 'roman', prezente.get(7))).toEqual([])
    expect(lipsaObligatorii(tipuri, 'non_ue', prezente.get(7)).map(t => t.id)).toEqual([3])
    expect(lipsaObligatorii(tipuri, 'roman', prezente.get(9)).map(t => t.id)).toEqual([1])   // fără documente: lipsă tot ce e obligatoriu
    // regula veche: prezența din lista FILTRATĂ (doar expiratele) → tipul 1 lipsea fals
    const filtrate = documente.filter(d => d.status === 'expirat')
    expect(lipsaObligatorii(tipuri, 'roman', tipuriPrezentePeAngajat(filtrate).get(7)).map(t => t.id)).toEqual([1])
  })
  it('ecranul folosește regula pe `documente` (toate) și nu arată nimic din listă cât citirea e picată', () => {
    const s = sursa('../TabDocumentePersonale.jsx')
    expect(s).toMatch(/const prezente = tipuriPrezentePeAngajat\(documente\)\n\s*for \(const grp of map\.values\(\)\) \{\n\s*grp\.missing = lipsaObligatorii\(tipuri, grp\.cetatenie, prezente\.get\(grp\.employee_id\)\)/)
    expect(s).toMatch(/\{!eroareLista && <>\n\s*\{\/\* KPI Bar \*\/\}/)
    expect(s).toMatch(/Cele cu „lipsă obligatorii" sunt sus`\}\n\s*<\/div>\n\s*<\/>\}/)
  })
})

describe('D12 — documentele flotei', () => {
  const azi = '2026-12-26'
  const activ = [{ id: 7, nr_inmatriculare: 'PH 01 TST' }]
  const tipuri = [{ id: 3, nume: 'ITP' }, { id: 4, nume: 'RCA' }]
  it('ITP reînnoit: rămâne doar documentul cu data cea mai târzie (codul vechi: și cel vechi striga „Expirat de 200 zile”)', () => {
    const docs = [
      { id: 1, active_id: 7, tip_id: 3, data_expirare: '2026-06-01' },
      { id: 2, active_id: 7, tip_id: 3, data_expirare: '2027-06-01' },
      { id: 3, active_id: 7, tip_id: 4, data_expirare: '2026-12-20' },   // RCA expirat, singur pe tip → alertă
    ]
    expect(ultimulDocumentPeTip(docs).map(d => d.id).sort()).toEqual([2, 3])
    expect(alerteFlota(docs, activ, tipuri, azi).map(a => a.id)).toEqual(['flota:3'])
  })
  it('document fără dată: alertă „de stabilit” doar dacă perechea n-are niciun document datat', () => {
    const faraData = [{ id: 1, active_id: 7, tip_id: 4, data_expirare: null, fara_expirare: false }]
    expect(alerteFlota(faraData, activ, tipuri, azi).map(a => [a.id, a.priority])).toEqual([['flota:1', 'missing']])
    const cuDatat = [...faraData, { id: 2, active_id: 7, tip_id: 4, data_expirare: '2027-12-01' }]
    expect(alerteFlota(cuDatat, activ, tipuri, azi)).toEqual([])
  })
  it('flagul „fără expirare” (pus automat de codul vechi la dată necitită) NU ascunde un document datat (review r1 P1); bate doar documentele fără dată', () => {
    const rcaExpirat = { id: 1, active_id: 7, tip_id: 4, data_expirare: '2026-12-20' }
    const vechiFaraData = { id: 2, active_id: 7, tip_id: 4, data_expirare: null, fara_expirare: true }
    // (r63 P2) documentul fără dată e mai NOU decât cel datat → rămâne și el pe listă; flagul lui îl tace în alerteFlota, cel datat alertează
    expect(ultimulDocumentPeTip([rcaExpirat, vechiFaraData]).map(d => d.id)).toEqual([1, 2])
    expect(ultimulDocumentPeTip([vechiFaraData, rcaExpirat]).map(d => d.id)).toEqual([1, 2])
    expect(alerteFlota([vechiFaraData, rcaExpirat], activ, tipuri, azi).map(a => [a.id, a.priority])).toEqual([['flota:1', 'critical']])
    // documentul fără dată mai VECHI decât cel datat (id mai mic) e ascuns de acesta
    expect(ultimulDocumentPeTip([{ id: 0, active_id: 7, tip_id: 4, data_expirare: null }, rcaExpirat]).map(d => d.id)).toEqual([1])
    // două datate: data cea mai târzie, indiferent de ordinea rândurilor
    expect(ultimulDocumentPeTip([{ id: 5, active_id: 7, tip_id: 4, data_expirare: '2027-01-01' }, rcaExpirat]).map(d => d.id)).toEqual([5])
  })
  it('review Astra 6.3 P1: între documentele FĂRĂ dată câștigă cel mai nou — un document vechi cu flagul pus automat nu amuțește un RCA nou necitit', () => {
    const vechiFlag = { id: 2, active_id: 7, tip_id: 4, data_expirare: null, fara_expirare: true }
    const nouFaraData = { id: 5, active_id: 7, tip_id: 4, data_expirare: null, fara_expirare: false }
    expect(ultimulDocumentPeTip([vechiFlag, nouFaraData]).map(d => d.id)).toEqual([5])
    expect(ultimulDocumentPeTip([nouFaraData, vechiFlag]).map(d => d.id)).toEqual([5])
    expect(alerteFlota([vechiFlag, nouFaraData], activ, tipuri, azi).map(a => [a.id, a.priority])).toEqual([['flota:5', 'missing']])   // „valabilitatea nu poate fi stabilită”
    // același caz pe TV (calculeazaAlerte trece prin alerteFlota): alerta apare
    // documentul NOU cu flagul bifat de om tace, ca înainte; cel vechi fără dată nu-l contrazice
    const nouFlagOm = { id: 6, active_id: 7, tip_id: 4, data_expirare: null, fara_expirare: true }
    expect(ultimulDocumentPeTip([nouFaraData, nouFlagOm]).map(d => d.id)).toEqual([6])
    expect(alerteFlota([nouFaraData, nouFlagOm], activ, tipuri, azi)).toEqual([])
    // (r63 P2) un document datat NU mai ascunde un document fără dată mai NOU decât el: amândouă rămân (cel datat expirat = critic, cel nou = de stabilit)
    expect(ultimulDocumentPeTip([{ id: 9, active_id: 7, tip_id: 4, data_expirare: null }, { id: 1, active_id: 7, tip_id: 4, data_expirare: '2026-12-20' }]).map(d => d.id)).toEqual([1, 9])
  })
  it('review Jakarinos r63 P2: RCA vechi datat, valabil peste 30 de zile + RCA NOU fără dată (necitită) → alerta „de stabilit” APARE (main o arăta; codul din r2 o ascundea)', () => {
    const vechiValabil = { id: 1, active_id: 7, tip_id: 4, data_expirare: '2027-06-01' }
    const nouFaraData = { id: 9, active_id: 7, tip_id: 4, data_expirare: null, fara_expirare: false }
    expect(ultimulDocumentPeTip([vechiValabil, nouFaraData]).map(d => d.id)).toEqual([1, 9])
    expect(alerteFlota([vechiValabil, nouFaraData], activ, tipuri, azi).map(a => [a.id, a.priority])).toEqual([['flota:9', 'missing']])
    expect(alerteFlota([nouFaraData, vechiValabil], activ, tipuri, azi).map(a => a.id)).toEqual(['flota:9'])   // indiferent de ordinea rândurilor
    // dintre mai multe documente noi fără dată rămâne doar cel mai nou; un document nou fără dată cu flagul bifat de om tace
    const siMaiNou = { id: 12, active_id: 7, tip_id: 4, data_expirare: null, fara_expirare: false }
    expect(ultimulDocumentPeTip([vechiValabil, nouFaraData, siMaiNou]).map(d => d.id)).toEqual([1, 12])
    expect(alerteFlota([vechiValabil, nouFaraData, { ...siMaiNou, fara_expirare: true }], activ, tipuri, azi)).toEqual([])
    // reînnoirea DATATĂ a documentului nou (același RCA citit a doua oară, cu dată) îl scoate din „de stabilit”
    expect(alerteFlota([vechiValabil, nouFaraData, { id: 13, active_id: 7, tip_id: 4, data_expirare: '2027-12-01' }], activ, tipuri, azi)).toEqual([])
    // același caz pe TV + fila „Dashboard” (calculeazaAlerte trece prin alerteFlota, 31.12.2026): „de stabilit” apare pe slide-ul „Alerte”,
    // grupat, galben (attention), NU pe tot ecranul
    const tv = calculeazaAlerte({ docs: [vechiValabil, nouFaraData], active: activ, tipuri, idsSantier: [7], azi })
    expect(tv.grupuri.map(g => [g.titlu, g.nr, g.prioritate, g.urgent])).toEqual([['RCA: fără dată de expirare', 1, 'attention', false]])
    expect(tv.urgente).toEqual([])
  })
  it('Jakarinos r7 P2: două documente datate cu ACEEAȘI expirare → câștigă id-ul mai mare (în orice ordine), deci un document nedatat intermediar e ascuns de reînnoirea datată mai nouă', () => {
    const vechi = { id: 1, active_id: 7, tip_id: 4, data_expirare: '2027-06-01' }
    const intermediar = { id: 5, active_id: 7, tip_id: 4, data_expirare: null, fara_expirare: false }
    const reinnoit = { id: 9, active_id: 7, tip_id: 4, data_expirare: '2027-06-01' }   // aceeași dată ca „vechi”
    for (const ordine of [[vechi, intermediar, reinnoit], [reinnoit, intermediar, vechi], [intermediar, reinnoit, vechi]]) {
      expect(ultimulDocumentPeTip(ordine).map(d => d.id), ordine.map(d => d.id).join(',')).toEqual([9])   // codul din r7: la egalitate rămânea primul întâlnit → [1, 5] într-una din ordini
      expect(alerteFlota(ordine, activ, tipuri, azi)).toEqual([])
    }
  })
  it('„Citește orice” nu mai transformă data lipsă în „fără expirare” (codul vechi: fara_expirare: !dataExp → documentul tăcea pe veci)', () => {
    const s = sursa('../CitesteOricePanel.jsx')
    expect(s).not.toMatch(/fara_expirare: !dataExp/)
    expect((s.match(/fara_expirare: false,/g) || []).length).toBe(2)   // dosarul HR și documentul de flotă
  })
})
