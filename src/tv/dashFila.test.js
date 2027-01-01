// Contract, Situații neîncasate (doar owner), Autorizații la oamenii prezenți — fila „📈 Dashboard”. Date SINTETICE.
// Fiecare regulă are proba inversă; necunoscut ≠ zero (L18); nimic din acestea nu se citește pentru televizor.
import { describe, it, expect } from 'vitest'
import {
  sumarContract, citesteContract, situatiiNeincasate, autorizatiiLaOameni, citesteAutorizatii, MESAJ_CONTRACT_GOL, ZILE_EXPIRARE, etichetaAct,
  randDateVechi, PRAG_RAPORT_ZILE, PRAG_UTILAJE_ZILE,
} from './dashFila.js'
import { citesteTot } from './tvDate.js'
import { clientFals } from './tvClientFals.testutil.js'

const AZI = '2026-12-31'

// ---- E. rândul „Date vechi” ----
describe('randDateVechi', () => {
  const ACUM = Date.parse('2026-12-31T10:00:00+02:00')
  const ok = date => ({ ok: true, date })
  const baza = (extra = {}) => ({
    azi: AZI, acumMs: ACUM,
    ultimulRaport: ok('2026-12-30'),
    utilaje: ok({ total: 2, dinData: '2026-12-30', vechimeZile: 1 }),
    meteo: ok({ actualizat_la: '2026-12-31T08:00:00+02:00' }),
    ...extra,
  })
  it('totul la zi = niciun rând', () => {
    expect(randDateVechi(baza())).toBe(null)
    expect([PRAG_RAPORT_ZILE, PRAG_UTILAJE_ZILE]).toEqual([3, 3])
  })
  it('raportul de vineri, luni dimineața (3 zile) nu e vechi; de 4 zile da — raportul și utilajele, un singur rând cu data', () => {
    expect(randDateVechi(baza({ ultimulRaport: ok('2026-12-28'), utilaje: ok({ total: 2, dinData: '2026-12-28', vechimeZile: 3 }) }))).toBe(null)
    const r = randDateVechi(baza({ ultimulRaport: ok('2026-12-27'), utilaje: ok({ total: 2, dinData: '2026-12-27', vechimeZile: 4 }) }))
    expect(r.text).toBe('Date vechi: raportul de lucru și utilajele (ultimul raport din 27.12.2026).')
    expect(r.elemente.map(e => e.cheie)).toEqual(['raport', 'utilaje'])
  })
  it('vremea peste 6 ore / fără dată; toate trei într-un singur rând', () => {
    expect(randDateVechi(baza({ meteo: ok({ actualizat_la: '2026-12-31T04:00:00+02:00' }) }))).toBe(null)   // exact 6 ore
    const r = randDateVechi(baza({ ultimulRaport: ok('2026-12-20'), utilaje: ok({ total: 1, dinData: '2026-12-20', vechimeZile: 11 }), meteo: ok({ actualizat_la: '2026-12-31T03:00:00+02:00' }) }))
    expect(r.text).toBe('Date vechi: raportul de lucru și utilajele (ultimul raport din 20.12.2026) · vremea (ultima actualizare 31.12.2026 03:00).')
    expect(randDateVechi(baza({ meteo: ok({ actualizat_la: null }) })).text).toBe('Date vechi: vremea (fără dată de actualizare).')
  })
  it('P2 r2: socotit pe CEASUL curent, nu pe ora citirii — citirea blocată de ieri nu mai ascunde trecerea de miezul nopții', () => {
    // citit joi 31.12 la 10:00: raportul de luni 28.12 (3 zile) și vremea de la 08:00 sunt la zi
    const d = baza({ ultimulRaport: ok('2026-12-28'), utilaje: ok({ total: 2, dinData: '2026-12-28', vechimeZile: 3 }) })
    expect(randDateVechi(d, ACUM)).toBe(null)
    // citirile s-au blocat; ceasul ecranului a trecut de miezul nopții (vineri 01.01, 00:01): raportul are 4 zile, vremea 16 ore
    const r = randDateVechi(d, Date.parse('2027-01-01T00:01:00+02:00'))
    expect(r.text).toBe('Date vechi: raportul de lucru și utilajele (ultimul raport din 28.12.2026) · vremea (ultima actualizare 31.12.2026 08:00).')
    // fără ceas dat: rezerva e momentul citirii (compatibil)
    expect(randDateVechi(d)).toBe(null)
  })
  it('citire picată, vreme neurmărită, fără raport sau listă de utilaje goală NU apar ca „vechi”', () => {
    const pic = { ok: false, eroare: 'cod 500' }
    expect(randDateVechi(baza({ ultimulRaport: pic, utilaje: pic, meteo: pic }))).toBe(null)
    expect(randDateVechi(baza({ meteo: ok(null) }))).toBe(null)
    expect(randDateVechi(baza({ ultimulRaport: ok(null), utilaje: ok({ total: 0, dinData: null, vechimeZile: null }) }))).toBe(null)
    expect(randDateVechi(baza({ ultimulRaport: ok('2026-12-30'), utilaje: ok({ total: 0, dinData: '2026-12-01', vechimeZile: 30 }) }))).toBe(null)
  })
  it('citesteTot dă data ultimului raport și momentul citirii (pentru rând și pentru ploaie)', async () => {
    const acum = new Date(ACUM)
    const c = clientFals({ rapoarte_zilnice: st => st.filtre.some(f => f[0] === 'lte') ? { data: '2026-12-22', utilaje_snapshot: [] } : null, meteo_cache: null, logistica_tipuri_documente: [] })
    const d = await citesteTot(c, { id: 25, site_id: 40 }, acum)
    expect(d.acumMs).toBe(ACUM)
    expect(d.ultimulRaport).toEqual({ ok: true, date: '2026-12-22' })
    expect(randDateVechi(d).text).toBe('Date vechi: raportul de lucru (ultimul raport din 22.12.2026).')
  })
})

describe('eticheta actului adițional (r2: fără „Act Act …”)', () => {
  it('numărul care începe deja cu „Act” rămâne cum e; proba inversă: un număr simplu primește „Act”', () => {
    expect(etichetaAct('Act aditional nr.1')).toBe('Act aditional nr.1')
    expect(etichetaAct('ACT 3')).toBe('ACT 3')
    expect(etichetaAct('Actul adițional 2')).toBe('Actul adițional 2')
    expect(etichetaAct('2')).toBe('Act 2')
    expect(etichetaAct('AA-1')).toBe('Act AA-1')
    for (const v of [null, '', '  ', '—']) expect(etichetaAct(v)).toBe('Act fără număr')
  })
})

describe('Contract: acte adiționale, termene din fișa Contract', () => {
  const ev = (id, cod, stare, termen_urmator, extra = {}) => ({ id, sectiune: 'eveniment', cod, titlu: `Eveniment ${cod}`, stare, termen_urmator, activ: true, ...extra })
  it('actele cu activ = false nu apar; activ lipsă = activ; prelungirile se adună; fără valori', () => {
    const r = sumarContract({ acte: [
      { id: 1, numar_act: '2', data_semnare: '2026-09-01', prelungire_luni: 3, activ: true, modificare_valoare_lei: 999 },
      { id: 2, numar_act: '3', data_semnare: '2026-10-01', prelungire_luni: 2, activ: false },
      { id: 3, numar_act: '1', data_semnare: '2026-05-01', prelungire_luni: null, activ: null },
    ], repere: [] }, AZI)
    expect(r.acte.map(a => a.numar)).toEqual(['1', '2'])
    expect(r.prelungireLuni).toBe(3)
    expect(JSON.stringify(r)).not.toContain('999')
  })
  it('evenimente DESCHISE cu termen: cele depășite întâi, apoi cele apropiate; închise / arhivate / alte secțiuni nu apar', () => {
    const r = sumarContract({ acte: [], repere: [
      ev(1, 'E01', 'de_notificat', '2027-01-05'), ev(2, 'E02', 'asteapta_raspuns', '2026-12-20'), ev(3, 'E03', 'inchis', '2026-12-01'),
      ev(4, 'E04', 'notificat', '2027-03-01', { activ: false }), ev(5, 'E05', 'in_curs', null), { id: 6, sectiune: 'clauza', cod: 'A01', titlu: 'x', activ: true },
      { id: 7, sectiune: 'termen', cod: 'T01', titlu: 'Notificare revendicare', termen_text: '28 de zile', ordine: 1, activ: true },
    ] }, AZI)
    expect(r.termene.map(t => [t.cod, t.nivel])).toEqual([['E02', 'depasit'], ['E01', 'urgent']])
    expect(r.depasite).toBe(1)
    expect(r.faraData.map(x => x.cod)).toEqual(['E05'])
    expect(r.reguli).toEqual([{ id: 7, cod: 'T01', titlu: 'Notificare revendicare', text: '28 de zile' }])
    expect(r.completat).toBe(true)
  })
  it('fără rânduri în fișă: „necompletat”, NU „0 termene”; proba inversă: un singur rând de termen = completat', () => {
    const gol = sumarContract({ acte: [], repere: [] }, AZI)
    expect(gol.completat).toBe(false)
    expect(MESAJ_CONTRACT_GOL).toBe('Termenele din contract nu sunt completate în fila Contract.')
    // rândurile arhivate sau doar clauze nu înseamnă „completat”
    expect(sumarContract({ acte: [], repere: [{ id: 1, sectiune: 'termen', cod: 'T01', titlu: 'x', activ: false }, { id: 2, sectiune: 'clauza', cod: 'A1', titlu: 'y' }] }, AZI).completat).toBe(false)
    expect(sumarContract({ acte: [], repere: [{ id: 1, sectiune: 'termen', cod: 'T01', titlu: 'x', activ: true }] }, AZI).completat).toBe(true)
  })
  it('citirea: pe proiect, fără coloane de bani, paginată', async () => {
    const c = clientFals({ executie_acte_aditionale: [{ id: 1, proiect_id: 25, numar_act: '1', activ: true }, { id: 2, proiect_id: 99, numar_act: 'X', activ: true }], executie_contract_repere: [] })
    const d = await citesteContract(c, 25)
    expect(d.acte.map(a => a.id)).toEqual([1])
    expect(c.apeluri.map(a => a.coloane).join(',')).not.toMatch(/valoare|lei|suma|pret/)
    expect(c.apeluri.find(a => a.tabel === 'executie_contract_repere').filtre).toEqual([['eq', 'proiect_id', 25], ['in', 'sectiune', ['termen', 'eveniment']]])
  })
})

describe('Situații facturate și neîncasate', () => {
  it('doar „facturata”; zile de la factură; fără dată = „data facturii lipsește” (la final); cele mai vechi întâi', () => {
    const r = situatiiNeincasate([
      { id: 1, nr_situatie: 'SL1', luna: 9, an: 2026, status: 'facturata', data_factura: '2026-10-15', nr_factura: 'F-1' },
      { id: 2, nr_situatie: 'SL2', luna: 10, an: 2026, status: 'incasata', data_factura: '2026-11-10' },
      { id: 3, nr_situatie: 'SL3', luna: 11, an: 2026, status: 'facturata', data_factura: null },
      { id: 4, nr_situatie: 'SL4', luna: 12, an: 2026, status: 'facturata', data_factura: '2026-12-21' },
      { id: 5, nr_situatie: 'SL5', luna: 12, an: 2026, status: 'aprobata', data_factura: null },
    ], AZI)
    expect(r.map(s => [s.numar, s.luna, s.zile])).toEqual([['SL1', '09.2026', 77], ['SL4', '12.2026', 10], ['SL3', '11.2026', null]])
    expect(r[2].dataFactura).toBe(null)
    expect(r[0].factura).toBe('F-1')
  })
})

describe('Autorizații: doar oamenii prezenți pe șantier în ultimele 14 zile', () => {
  const pz = (id, employee_id, date, extra = {}) => ({ id, employee_id, date, site_id: 40, check_in: '07:00', norma: null, ...extra })
  const aut = (id, employee_id, data_expirare, extra = {}) => ({ id, employee_id, employee_name: `PERSOANA ${employee_id}`, tip_denumire: 'Sudor', data_expirare, fara_expirare: false, inlocuita_de_id: null, ...extra })
  it('expirate și cele care expiră în 45 de zile; restul nu; înlocuite / fără expirare nu; numărul pe tip', () => {
    const r = autorizatiiLaOameni({
      prezente: [pz(1, 1, '2026-12-30'), pz(2, 2, '2026-12-20'), pz(3, 3, '2026-12-29', { norma: 'CO' }), pz(4, 4, '2026-12-29', { check_in: null })],
      autorizatii: [
        aut(10, 1, '2026-12-30'),                                   // expirată ieri
        aut(11, 1, '2027-02-14', { tip_denumire: 'ISCIR' }),          // exact 45 de zile → intră
        aut(12, 2, '2027-02-15'),                                   // 46 de zile → nu
        aut(13, 2, '2026-01-01', { inlocuita_de_id: 99 }),          // înlocuită → nu
        aut(14, 2, null, { fara_expirare: true }),                   // fără expirare → nu
        aut(15, 2, null),                                           // fără dată → se spune separat
        aut(16, 3, '2026-12-01'),                                   // absent (concediu) → nu e „prezent”
        aut(17, 4, '2026-12-01'),                                   // fără oră de intrare → nu e „prezent”
      ],
    }, AZI)
    expect(r.oameni).toBe(2)
    expect(r.lista.map(x => [x.id, x.expirata, x.zile])).toEqual([[10, true, -1], [11, false, 45]])
    expect(r.peTip).toEqual([{ tip: 'ISCIR', expirate: 0, expira: 1 }, { tip: 'Sudor', expirate: 1, expira: 0 }])
    expect(r.faraData).toBe(1)
    expect(r.neverificat).toBe(false)
    expect(ZILE_EXPIRARE).toBe(45)
  })
  it('azi = ultima zi de valabilitate: încă valabilă (expiră în 0 zile), nu „expirată”', () => {
    const r = autorizatiiLaOameni({ prezente: [pz(1, 1, AZI)], autorizatii: [aut(1, 1, AZI)] }, AZI)
    expect(r.lista[0]).toMatchObject({ expirata: false, zile: 0 })
  })
  it('oameni prezenți dar NICIO autorizație vizibilă: „neverificat”, nu zero; proba inversă: o autorizație valabilă vizibilă = verificat, 0 probleme', () => {
    expect(autorizatiiLaOameni({ prezente: [pz(1, 1, AZI)], autorizatii: [] }, AZI)).toMatchObject({ oameni: 1, neverificat: true, lista: [] })
    expect(autorizatiiLaOameni({ prezente: [pz(1, 1, AZI)], autorizatii: [aut(1, 1, '2028-01-01')] }, AZI)).toMatchObject({ neverificat: false, lista: [] })
    expect(autorizatiiLaOameni({ prezente: [], autorizatii: [] }, AZI)).toMatchObject({ oameni: 0, neverificat: false })
  })
  it('citirea: pontajul pe șantier, ultimele 14 zile (azi inclusiv), doar cu oră de intrare; autorizațiile doar pentru prezenți', async () => {
    const c = clientFals({ pontaj_records: [pz(1, 1, '2026-12-30'), pz(2, 2, '2026-12-28', { norma: 'CO' })], v_hr_autorizatii_status: [aut(10, 1, '2026-12-01')] })
    const d = await citesteAutorizatii(c, 40, AZI)
    const p = c.apeluri.find(a => a.tabel === 'pontaj_records')
    expect(p.filtre).toEqual([['eq', 'site_id', 40], ['gte', 'date', '2026-12-18'], ['lte', 'date', AZI], ['not', 'check_in', 'is', null]])
    expect(c.apeluri.find(a => a.tabel === 'v_hr_autorizatii_status').filtre).toEqual([['in', 'employee_id', [1]]])
    expect(autorizatiiLaOameni(d, AZI).lista).toHaveLength(1)
  })
})

describe('citesteTot: ce se citește doar în filă, doar pentru owner, niciodată pe televizor', () => {
  const acum = new Date('2026-12-31T08:00:00Z')
  const P = { id: 25, site_id: 40, data_termen: '2027-06-30' }
  const baza = () => ({ executie_tronsoane: [], izo_documente_intrare: [], executie_situatii_plata: [{ id: 1, proiect_id: 25, nr_situatie: 'SL1', status: 'facturata', data_factura: '2026-12-01' }],
    executie_acte_aditionale: [], executie_contract_repere: [], pontaj_records: [], v_hr_autorizatii_status: [] })
  const tabele = c => new Set(c.apeluri.map(a => a.tabel))
  it('televizorul (fără opțiuni): nici contract, nici situații, nici autorizații', async () => {
    const c = clientFals(baza())
    const d = await citesteTot(c, P, acum)
    for (const t of ['executie_situatii_plata', 'executie_contract_repere', 'executie_acte_aditionale', 'pontaj_records', 'v_hr_autorizatii_status']) expect(tabele(c).has(t)).toBe(false)
    expect(d).not.toHaveProperty('situatii'); expect(d).not.toHaveProperty('contract'); expect(d).not.toHaveProperty('autorizatii')
  })
  it('fila, owner: situațiile se citesc; fila, NE-owner: cererea către situații nu pornește (nici cu isOwner „true” text)', async () => {
    const o = clientFals(baza())
    const d = await citesteTot(o, P, acum, { fila: true, isOwner: true })
    expect(d.situatii).toMatchObject({ ok: true }); expect(d.situatii.date[0].zile).toBe(30)
    expect(d.contract.ok).toBe(true); expect(d.autorizatii.ok).toBe(true)
    for (const isOwner of [false, undefined, 'true', 1]) {
      const n = clientFals(baza())
      const dn = await citesteTot(n, P, acum, { fila: true, isOwner })
      expect(tabele(n).has('executie_situatii_plata')).toBe(false)
      expect(dn).not.toHaveProperty('situatii')
      expect(dn.contract.ok).toBe(true)
    }
  })
  it('eroare pe contract / autorizații: doar cardul lor e eroare (nu „0”); proiect fără șantier: autorizațiile spun asta', async () => {
    const d = await citesteTot(clientFals({ ...baza(), executie_contract_repere: { error: { code: '42501' } }, pontaj_records: { error: { code: '500' } } }), P, acum, { fila: true, isOwner: true })
    expect(d.contract).toEqual({ ok: false, eroare: 'cod 42501' })
    expect(d.autorizatii).toEqual({ ok: false, eroare: 'cod 500' })
    expect(d.situatii.ok).toBe(true)
    const f = await citesteTot(clientFals(baza()), { id: 25, site_id: null }, acum, { fila: true })
    expect(f.autorizatii).toEqual({ ok: false, eroare: 'cod fără șantier legat' })
  })
})
