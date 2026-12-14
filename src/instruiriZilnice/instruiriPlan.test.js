import { describe, it, expect } from 'vitest'
import { ultimaZiLucratoare, listaDeLucru, valideaza, planDocumente, contextZi, persoanaLucreazaCuFoc, titluProiect, lotDinNume, compareTronson } from './instruiriPlan'

const om = (id, nume, extra = {}) => ({ employee_id: id, nume, functie: 'MUNCITOR', meserie: '', tronson_cod: 'T1', echipa: '', prezent: true, ...extra })

describe('zile', () => {
  it('ultima zi lucrătoare: luni → sâmbăta dinainte, restul → ziua dinainte', () => {
    expect(ultimaZiLucratoare('2026-12-14')).toBe('2026-12-12')   // luni → sâmbătă
    expect(ultimaZiLucratoare('2026-12-15')).toBe('2026-12-14')
    expect(ultimaZiLucratoare('2026-12-19')).toBe('2026-12-18')   // sâmbătă → vineri
  })
})

describe('meserii cu foc', () => {
  it('cheia alocării are prioritate; altfel funcția din fișă, exact (nu „inginer sudor”)', () => {
    expect(persoanaLucreazaCuFoc({ meserie: 'sudor', functie: 'MUNCITOR' })).toBe(true)
    expect(persoanaLucreazaCuFoc({ meserie: 'sofer', functie: 'SUDOR' })).toBe(false)
    expect(persoanaLucreazaCuFoc({ functie: 'SUDOR MANUAL CU ARC' })).toBe(true)
    expect(persoanaLucreazaCuFoc({ functie: 'INGINER SUDOR - RTE - 1H' })).toBe(false)
    expect(persoanaLucreazaCuFoc({ functie: 'MUNCITOR NECALIFICAT' })).toBe(false)
  })
})

describe('lista de lucru', () => {
  const angajati = { 1: { nume: 'ZAMFIR ION', functie: 'SUDOR' }, 2: { nume: 'AVRAM DAN', functie: 'MUNCITOR' }, 3: { nume: 'BADEA TUDOR', functie: 'MUNCITOR' } }
  it('pontajul de azi; tronson / echipă moștenite din ultima prezență; sortare alfabetică', () => {
    const l = listaDeLucru({ pontatiAzi: [{ employee_id: 1 }, { employee_id: 2 }], ultimaPrezenta: { 1: { tronson_cod: 'T2', echipa: 'B' } }, angajati })
    expect(l.sursa).toBe('pontaj_azi')
    expect(l.randuri.map(r => r.nume)).toEqual(['AVRAM DAN', 'ZAMFIR ION'])
    expect(l.randuri[1]).toMatchObject({ tronson_cod: 'T2', echipa: 'B', prezent: true })
  })
  it('fără pontaj azi: lista din ultima zi lucrătoare', () => {
    const l = listaDeLucru({ pontatiAzi: [], pontatiAnterior: [{ employee_id: 3 }], angajati })
    expect(l.sursa).toBe('ultima_zi'); expect(l.randuri).toHaveLength(1)
  })
  it('prezența deja salvată în ciornă bate moștenirea (inclusiv „nu mai e prezent”)', () => {
    const l = listaDeLucru({ pontatiAzi: [{ employee_id: 2 }], prezentaSalvata: [{ employee_id: 2, tronson_cod: 'T5', echipa: 'C', prezent: false, confirmat_la: '2026-12-14T06:00:00Z' }], ultimaPrezenta: { 2: { tronson_cod: 'T1' } }, angajati })
    expect(l.randuri[0]).toMatchObject({ tronson_cod: 'T5', echipa: 'C', prezent: false, confirmata: true })
  })
  it('nimeni nu e pontat', () => { expect(listaDeLucru({}).sursa).toBe('nimeni') })
})

describe('lista de lucru: absenți', () => {
  const ang = { 1: { nume: 'A' }, 2: { nume: 'B' }, 3: { nume: 'C' } }
  it('angajații cu cod de absență azi (CO, LL…) nu apar, nici când lista vine din ultima zi lucrătoare; rândul deja salvat în ciornă rămâne (alegerea MP-ului)', () => {
    const l = listaDeLucru({ pontatiAzi: [], pontatiAnterior: [{ employee_id: 1 }, { employee_id: 2 }, { employee_id: 3 }], absentiAzi: [2], angajati: ang })
    expect(l.randuri.map(r => r.employee_id)).toEqual([1, 3]); expect(l.sursa).toBe('ultima_zi')
    const s = listaDeLucru({ pontatiAzi: [{ employee_id: 1 }], absentiAzi: [2], prezentaSalvata: [{ employee_id: 2, tronson_cod: 'T1', echipa: '', prezent: true }], angajati: ang })
    expect(s.randuri.map(r => r.employee_id)).toEqual([1, 2])   // salvat = rămâne (amprenta prezenței salvate)
    expect(listaDeLucru({ pontatiAzi: [{ employee_id: 1 }], angajati: ang }).randuri.map(r => r.employee_id)).toEqual([1])   // fără absenți: neschimbat
  })
})

describe('validare', () => {
  it('cere prezenți, tronson pe fiecare prezent, echipă = literă', () => {
    expect(valideaza([])).toEqual(['Nu e nicio persoană prezentă.'])
    expect(valideaza([om(1, 'A', { tronson_cod: '' })])[0]).toMatch(/nu au tronson/)
    expect(valideaza([om(1, 'A', { echipa: 'ab' })])).toEqual(['Echipa trebuie să fie o literă mare (A, B, C…).'])
    expect(valideaza([om(1, 'A'), om(2, 'B', { prezent: false, tronson_cod: '' })])).toEqual([])
  })
})

describe('plan de documente', () => {
  it('permis doar unde sunt cu foc, PV pe tronson / echipă, utilaje o dată; ordine naturală a tronsoanelor', () => {
    const r = [om(1, 'S1', { functie: 'SUDOR', tronson_cod: 'T10' }), om(2, 'M1', { tronson_cod: 'T2', echipa: 'A' }), om(3, 'M2', { tronson_cod: 'T2', echipa: 'B' }), om(4, 'S2', { meserie: 'lacatus', tronson_cod: 'T2', echipa: 'A' }), om(5, 'X', { tronson_cod: 'OS' }), om(6, 'absent', { tronson_cod: 'T7', prezent: false })]
    expect(planDocumente(r)).toEqual([
      { tip: 'permis_foc', tronson_cod: 'T2' }, { tip: 'permis_foc', tronson_cod: 'T10' },
      { tip: 'pv_instruire', tronson_cod: 'T2', echipa: 'A' }, { tip: 'pv_instruire', tronson_cod: 'T2', echipa: 'B' }, { tip: 'pv_instruire', tronson_cod: 'T10', echipa: null }, { tip: 'pv_instruire', tronson_cod: 'OS', echipa: null },
      { tip: 'utilaje' },
    ])
  })
  it('compareTronson: T2 < T10 < OS', () => { expect(['OS', 'T10', 'T2'].sort(compareTronson)).toEqual(['T2', 'T10', 'OS']) })
})

describe('titlu și lot', () => {
  it('scoate „Lot N -” din titlu și îl ia ca lot', () => {
    expect(titluProiect('Lot 1 - CONDUCTĂ DE TRANSPORT PRUNIȘOR - JUPA')).toBe('CONDUCTĂ DE TRANSPORT PRUNIȘOR - JUPA')
    expect(lotDinNume('Lot 2 - X')).toBe('2'); expect(lotDinNume('Fără lot')).toBe('')
    expect(titluProiect('x'.repeat(200))).toHaveLength(88)
  })
})

describe('contextul PDF', () => {
  const randuri = [om(1, 'SUDOR UNU', { functie: 'SUDOR', tronson_cod: 'T1', echipa: 'C' }), om(2, 'MUNCITOR DOI', { tronson_cod: 'T1', echipa: 'C' }), om(3, 'OS TREI', { tronson_cod: 'OS' })]
  const docsRezervate = [{ tip: 'permis_foc', tronson_cod: 'T1', echipa: null, numar_text: '86' }, { tip: 'pv_instruire', tronson_cod: 'T1', echipa: 'C', numar_text: '85C' }, { tip: 'pv_instruire', tronson_cod: 'OS', echipa: null, numar_text: '86' }]
  const ctx = contextZi({ proiect: { nume: 'Lot 1 - COTG Prunișor' }, setari: { cod_transgaz: '29-30-TGN-HSE-DOC-00001', isu_text: 'ISU DR.TR.SEVERIN' }, data: '2026-12-14', randuri, docsRezervate,
    utilaje: [{ tip: 'Excavator', buc: 2 }], roluri: { sefSantier: 'SEF S', mp: 'MP M', supraveghetor: 'SUP S', ajutor: 'AJUT A' } })
  it('permis: un singur tronson cu foc, roluri la locul lor, executanți doar cu foc', () => {
    expect(ctx.permise).toHaveLength(1)
    expect(ctx.permise[0]).toMatchObject({ loc: 'T1', numarText: '86', eliberatLa: 'SUP S', ajutatDe: 'AJUT A', emitent: 'SEF S', sefSector: 'MP M', supraveghetor: 'SUP S', controlMasuri: 'SEF S', isu: 'ISU DR.TR.SEVERIN', cod: '29-30-TGN-HSE-DOC-00001' })
    expect(ctx.permise[0].executanti).toEqual([{ nume: 'SUDOR UNU' }])
  })
  it('permis: „domnului” = supraveghetorul proiectului, „ajutat de” = setarea nouă (nu MP-ul); fără ajutor rămâne gol', () => {
    const f = contextZi({ proiect: { nume: 'Lot 1 - X' }, setari: {}, data: '2026-12-14', randuri, docsRezervate, roluri: { sefSantier: 'S', mp: 'MP M', supraveghetor: 'JENO' } })
    expect(f.permise[0]).toMatchObject({ eliberatLa: 'JENO', ajutatDe: '' })
  })
  it('PV: număr cu litera echipei, tronson fără „T”, OS separat, instructor = șeful de șantier', () => {
    expect(ctx.pv).toHaveLength(2)
    expect(ctx.pv[0]).toMatchObject({ numarText: '85C', tronson: '1', echipa: 'C', os: '-', lot: '1', instructor: 'SEF S' })
    expect(ctx.pv[0].persoane.map(p => p.nume)).toEqual(['SUDOR UNU', 'MUNCITOR DOI'])
    expect(ctx.pv[1]).toMatchObject({ tronson: '-', os: 'OS', numarText: '86' })
  })
  it('semnături: intră pe executanții permisului și pe persoanele din PV, după employee_id; cine nu are rămâne fără', () => {
    const SEM = 'data:image/png;base64,AAAA'
    const f = contextZi({ proiect: { nume: 'Lot 1 - X' }, setari: {}, data: '2026-12-14', randuri, docsRezervate, roluri: {}, semnaturi: { 1: SEM } })
    expect(f.permise[0].executanti[0]).toMatchObject({ nume: 'SUDOR UNU', semnatura: SEM })
    const pv = f.pv[0].persoane
    expect(pv.find(p => p.nume === 'SUDOR UNU').semnatura).toBe(SEM); expect(pv.find(p => p.nume === 'MUNCITOR DOI').semnatura).toBeUndefined()
  })
  it('utilaje: titlu și responsabil', () => { expect(ctx.utilaje).toMatchObject({ responsabil: 'SEF S', titluProiect: 'COTG Prunișor', utilaje: [{ tip: 'Excavator', buc: 2 }] }) })
})
