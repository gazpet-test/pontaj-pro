// Audit de noapte 26.12.2026 — alertele de birou (D2, D4, D8, D12, D13) + dovezi din sursă că ecranele folosesc regulile de aici.
// Fiecare „it” pică pe codul vechi: regula veche dădea alt rezultat (comentat la fiecare caz).
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import {
  adunaZile, ziAnterioara, inceputSaptamanii, zileLucratoareInapoi, absentiInZilele, contracteDeAlertat, textContracte, textZileContract,
  expirareEfectivaPolita, zilePolita, statusDocumentPersonal,
} from './alerteBirou.js'
import { alerteFlota, ultimulDocumentPeTip } from '../adminAlerte.js'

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
  ]
  it('păstrează și contractele EXPIRATE ale activilor (codul vechi: .gte(contract_expiry, azi) le pierdea a doua zi), scoate plecații', () => {
    const l = contracteDeAlertat(rows, '2026-12-26')
    expect(l.map(c => [c.employee_id, c.zile, c.expirat])).toEqual([[1, -6, true], [6, 0, false], [3, 15, false]])
    expect(textContracte(l)).toBe('1 contract EXPIRAT (angajat activ) · 2 contracte expiră în următoarele 30 zile')
    expect(l.map(textZileContract)).toEqual(['expirat de 6 zile', 'expiră azi', 'în 15 zile'])
  })
  it('sursa Panoului nu mai exclude expiratele și citește și `active`', () => {
    const app = sursa('../App.jsx')
    expect(app).not.toMatch(/\.gte\('contract_expiry'/)
    expect(app).toMatch(/employees\(name,active\)'\)\.not\('contract_expiry','is',null\)\.lte\('contract_expiry',adunaZile\(azi, 30\)\)/)
    expect(app).toMatch(/setExpiringContracts\(contracteDeAlertat\(expiring, azi\)\)/)
    expect(app).toMatch(/zileLucratoareInapoi\(azi, 3, new Set\(/)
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
  it('document fără dată: alertă „de stabilit” doar dacă perechea n-are niciun document datat; „fără expirare” (om) închide perechea', () => {
    const faraData = [{ id: 1, active_id: 7, tip_id: 4, data_expirare: null, fara_expirare: false }]
    expect(alerteFlota(faraData, activ, tipuri, azi).map(a => [a.id, a.priority])).toEqual([['flota:1', 'missing']])
    const cuDatat = [...faraData, { id: 2, active_id: 7, tip_id: 4, data_expirare: '2027-12-01' }]
    expect(alerteFlota(cuDatat, activ, tipuri, azi)).toEqual([])
    const cuFaraExp = [{ id: 1, active_id: 7, tip_id: 4, data_expirare: '2020-01-01' }, { id: 2, active_id: 7, tip_id: 4, data_expirare: null, fara_expirare: true }]
    expect(alerteFlota(cuFaraExp, activ, tipuri, azi)).toEqual([])
  })
  it('„Citește orice” nu mai transformă data lipsă în „fără expirare” (codul vechi: fara_expirare: !dataExp → documentul tăcea pe veci)', () => {
    const s = sursa('../CitesteOricePanel.jsx')
    expect(s).not.toMatch(/fara_expirare: !dataExp/)
    expect((s.match(/fara_expirare: false,/g) || []).length).toBe(2)   // dosarul HR și documentul de flotă
  })
})
