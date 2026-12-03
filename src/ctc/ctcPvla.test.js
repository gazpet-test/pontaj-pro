// Testele logicii pure a filei „📑 Catalog PVLA” (CTC S4a). Listele = forma lui fn_ctc_pvla_optiuni din migrarea 20270131a, scrise de mână (L25); proba
// PGlite a migrării verifică aceleași liste în BD.
import { describe, it, expect } from 'vitest'
import {
  optiuniPvlaValide, campuriText, problemaText, payloadText, formularTextDin, pasiPermisi, payloadDecizie, formularReguliDin, payloadReguli, reguliIdentice,
  formularColoaneDin, payloadColoane, propuneriPccvi, payloadLegatura, payloadRetragere, grupeazaCatalog, OPERATII, argumenteOperatie, jurnalNormalizat,
  mesajRefuzPvla, tranzitiePermisa, deciziePvla, poateRetrimite,
} from './ctcPvla.js'

export const OPT = {
  lanturi: ['fir_curent', 'subtr_lest', 'subtr_tub', 'traversare_utilitate', 'alte'],
  formulare: ['pv', 'pvla', 'pv_bm', 'pvla_bm'], obiecte: ['conducta', 'tub_protectie'], bm: ['rugozitate', 'aderenta', 'izolatie_tub', 'anozi', 'contact_tub'],
  cantitati: { L_m: { tip: 'numar', unitate: 'm' }, N_suduri: { tip: 'intreg', unitate: 'buc' }, grosime_pat_cm: { tip: 'numar', unitate: 'cm' } },
  campuri_comune: ['tronson', 'subtraversare', 'dn', 'de_mm', 'grosimi_mm', 'marca', 'dn_tub'],
  text_stari: ['propus', 'aprobat_ctc_rte', 'aprobat', 'respins', 'inlocuit'],
  text_tranzitii: ['propus>aprobat_ctc_rte', 'propus>respins', 'aprobat_ctc_rte>aprobat', 'aprobat_ctc_rte>respins', 'aprobat>inlocuit'],
  text_pasi: ['confirma_rte', 'aproba', 'respinge'], text_max: { titlu: 500, concluzie: 2000, se_poate_trece_la: 300, motiv: 500 },
  reguli: { montaj_echivalat_lansare: ['permis_pana_la', 'interzis', 'necunoscut'], pat_cerut: ['F_si_L', 'doar_L', 'nu', 'necunoscut'], restante_ciorne: ['erp', 'ctc', 'necunoscut'],
    anunt_10_zile: ['verificat', 'neverificat', 'necunoscut'], serie_pvla: ['continua_serie_istorica', 'serie_noua', 'necunoscut'] },
  reguli_chei: ['montaj_echivalat_lansare', 'montaj_echivalat_pana_la', 'pat_cerut', 'restante_ciorne', 'toleranta_lungime_pct', 'anunt_10_zile', 'serie_pvla'],
  pccvi_formulare: ['pv', 'pvla', 'bm', 'bv', 'cc', 'fp', 'ft', 'pm'], pccvi_semnatari: ['B', 'E', 'P', 'PS', 'I'], pccvi_da_nu: ['da', 'nu', 'nu_se_aplica', 'necunoscut'],
  pccvi_isc: ['da', 'partial', 'nu', 'necunoscut'], pccvi_granularitati: ['lot', 'sector', 'traversare', 'necunoscut'],
  operatii: ['text_propune', 'text_decide', 'reguli_noua', 'pccvi_leaga', 'pccvi_retrage', 'pccvi_preia_model', 'pccvi_coloane'],
}
const PAS_PAT = { lant: 'fir_curent', faza_cod: 'PAT', obiect: 'conducta', ordine: 60, pccvi_ref: [], titlu_model: 'pat – TRONSON {tronson}',
  concluzie_model: 'Pat de {grosime_pat_cm} cm.', se_poate_model: 'lansarea conductei' }
const FAZA_PAT = { cod: 'PAT', cantitati: ['grosime_pat_cm'] }

describe('listele din BD', () => {
  it('forma minimă; lipsa / „necunoscut” lipsă dintr-o setare / tranziție neordonată = invalid', () => {
    expect(optiuniPvlaValide(OPT)).toBe(true)
    expect(optiuniPvlaValide({ ...OPT, lanturi: [] })).toBe(false)
    expect(optiuniPvlaValide({ ...OPT, reguli: { ...OPT.reguli, pat_cerut: ['F_si_L', 'nu'] } })).toBe(false)
    expect(optiuniPvlaValide({ ...OPT, text_tranzitii: [['propus', 'aprobat']] })).toBe(false)
    expect(optiuniPvlaValide(null)).toBe(false)
  })
  it('tranzițiile sunt ORDONATE (respins → propus nu e permis)', () => {
    expect(tranzitiePermisa(OPT, 'propus', 'aprobat_ctc_rte')).toBe(true)
    expect(tranzitiePermisa(OPT, 'aprobat_ctc_rte', 'propus')).toBe(false)
    expect(tranzitiePermisa(OPT, 'respins', 'propus')).toBe(false)
  })
})

describe('textele: câmpurile {…} și payload-ul', () => {
  it('câmpurile = forma exactă, ordinea primei apariții, fără dubluri; acolade în afara formei = null', () => {
    expect(campuriText('a {L_m} b {tronson} {L_m}')).toEqual(['L_m', 'tronson'])
    expect(campuriText('a {L_m b')).toBe(null)
    expect(campuriText('a } b')).toBe(null)
    expect(campuriText('{1x}')).toBe(null)
    expect(campuriText(null)).toEqual([])
  })
  it('câmpurile permise = comune + cantitățile fazei', () => {
    expect(problemaText({ titlu: 'pat {tronson}', concluzie: '{grosime_pat_cm} cm', se_poate: 'x' }, FAZA_PAT, OPT)).toBe(null)
    expect(problemaText({ titlu: 'pat {tronson}', concluzie: '{L_m} m', se_poate: 'x' }, FAZA_PAT, OPT)).toMatch(/L_m/)
  })
  it('payload: tăiat la capete; fără „Se poate trece la” doar bifat explicit; motiv obligatoriu; rând nou doar în concluzie', () => {
    const f = { titlu: '  pat – TRONSON {tronson} ', concluzie: 'Pat de {grosime_pat_cm} cm.\nRând 2.', se_poate: 'lansarea conductei', fara_se_poate: false, motiv: ' propunere ' }
    expect(payloadText(f, PAS_PAT, FAZA_PAT, OPT, '7').payload).toEqual({ carte: 7, lant: 'fir_curent', faza: 'PAT', obiect: 'conducta', titlu: 'pat – TRONSON {tronson}',
      concluzie: 'Pat de {grosime_pat_cm} cm.\nRând 2.', se_poate: 'lansarea conductei', motiv: 'propunere' })
    expect(payloadText({ ...f, se_poate: ' ' }, PAS_PAT, FAZA_PAT, OPT, 7).eroare).toMatch(/Se poate trece la/)
    expect(payloadText({ ...f, se_poate: '', fara_se_poate: true }, PAS_PAT, FAZA_PAT, OPT, 7).payload.se_poate).toBe(null)
    expect(payloadText({ ...f, motiv: '' }, PAS_PAT, FAZA_PAT, OPT, 7).eroare).toMatch(/obligatorii/)
    expect(payloadText({ ...f, titlu: 'a\nb' }, PAS_PAT, FAZA_PAT, OPT, 7).eroare).toMatch(/control/)
    expect(payloadText({ ...f, titlu: 'x'.repeat(501) }, PAS_PAT, FAZA_PAT, OPT, 7).eroare).toMatch(/Lungimi/)
    expect(payloadText({ ...f, concluzie: '{nr_curbe}' }, PAS_PAT, FAZA_PAT, OPT, 7).eroare).toMatch(/nr_curbe/)
  })
  it('formularul pornește din textul aprobat al cărții, altfel din modelul catalogului', () => {
    expect(formularTextDin(PAS_PAT, null).titlu).toBe('pat – TRONSON {tronson}')
    const ap = { titlu: 'T', concluzie: 'C', se_poate_trece_la: null }
    expect(formularTextDin(PAS_PAT, ap)).toEqual({ titlu: 'T', concluzie: 'C', se_poate: '', fara_se_poate: true, motiv: '' })
  })
})

describe('deciziile D12 (rolurile vin de la server)', () => {
  it('propus: RTE confirmă; CTC / RTE resping. Confirmat: MP aprobă; RTE / MP resping. Altfel nimic', () => {
    expect(pasiPermisi({ stare: 'propus' }, { ctc: true })).toEqual(['respinge'])
    expect(pasiPermisi({ stare: 'propus' }, { rte: true })).toEqual(['confirma_rte', 'respinge'])
    expect(pasiPermisi({ stare: 'aprobat_ctc_rte' }, { mp: true })).toEqual(['aproba', 'respinge'])
    expect(pasiPermisi({ stare: 'aprobat_ctc_rte' }, { ctc: true })).toEqual([])
    expect(pasiPermisi({ stare: 'aprobat' }, { ctc: true, rte: true, mp: true })).toEqual([])
  })
  it('decizia poartă starea CITITĂ (CAS); respingerea cere motiv', () => {
    expect(payloadDecizie({ id: 3, stare: 'propus' }, 'confirma_rte', '').payload).toEqual({ text: 3, stare_citita: 'propus', pas: 'confirma_rte', motiv: null })
    expect(payloadDecizie({ id: 3, stare: 'propus' }, 'respinge', ' ').eroare).toMatch(/motivul/)
  })
})

describe('regulile cărții', () => {
  const IMPL = { montaj_echivalat_lansare: 'permis_pana_la', montaj_echivalat_pana_la: '2026-01-31', pat_cerut: 'F_si_L', restante_ciorne: 'erp', toleranta_lungime_pct: null,
    anunt_10_zile: 'verificat', serie_pvla: 'continua_serie_istorica' }
  it('implicitele (deciziile owner-ului) → payload cu cheile în ordinea din BD, toleranța „necunoscut”', () => {
    const r = payloadReguli({ ...formularReguliDin(IMPL), motiv: 'deciziile owner-ului 03.12' }, OPT, null, 7)
    expect(Object.keys(r.payload.setari)).toEqual(OPT.reguli_chei)
    expect(r.payload).toEqual({ carte: 7, versiune_citita: null, motiv: 'deciziile owner-ului 03.12', setari: { montaj_echivalat_lansare: 'permis_pana_la',
      montaj_echivalat_pana_la: '2026-01-31', pat_cerut: 'F_si_L', restante_ciorne: 'erp', toleranta_lungime_pct: 'necunoscut', anunt_10_zile: 'verificat',
      serie_pvla: 'continua_serie_istorica' } })
  })
  it('fără reguli = toate necunoscute; CAS pe versiunea activă citită', () => {
    const f = { ...formularReguliDin(null), motiv: 'x' }
    expect(payloadReguli(f, OPT, { versiune: 3 }, 7).payload.versiune_citita).toBe(3)
    expect(Object.values(payloadReguli(f, OPT, null, 7).payload.setari).filter(v => v === 'necunoscut').length).toBe(6)
  })
  it('toleranța: RO / EN, cel mult 2 zecimale (refuz, nu rotunjire), 0…100', () => {
    const f = { ...formularReguliDin(IMPL), toleranta_necunoscuta: false, motiv: 'x' }
    expect(payloadReguli({ ...f, toleranta: '2,5' }, OPT, null, 7).payload.setari.toleranta_lungime_pct).toBe(2.5)
    expect(payloadReguli({ ...f, toleranta: '2,555' }, OPT, null, 7).eroare).toBeTruthy()
    expect(payloadReguli({ ...f, toleranta: '101' }, OPT, null, 7).eroare).toMatch(/0…100/)
    expect(payloadReguli({ ...f, toleranta: '' }, OPT, null, 7).eroare).toMatch(/0…100/)
  })
  it('data limitei doar la „permis până la”, validă', () => {
    const f = { ...formularReguliDin(IMPL), motiv: 'x' }
    expect(payloadReguli({ ...f, montaj_echivalat_pana_la: '2026-02-30' }, OPT, null, 7).eroare).toMatch(/Data limită/)
    expect(payloadReguli({ ...f, montaj_echivalat_lansare: 'interzis' }, OPT, null, 7).eroare).toMatch(/doar la/)
    expect(payloadReguli({ ...f, montaj_echivalat_lansare: 'interzis', montaj_echivalat_pana_la: '' }, OPT, null, 7).payload.setari.montaj_echivalat_pana_la).toBe(null)
  })
  it('identice cu versiunea activă (ecranul o spune înainte; serverul refuză oricum cu 23505)', () => {
    const p = payloadReguli({ ...formularReguliDin(IMPL), motiv: 'x' }, OPT, null, 7).payload
    expect(reguliIdentice(p, { ...IMPL, versiune: 1 })).toBe(true)
    expect(reguliIdentice(p, { ...IMPL, pat_cerut: 'doar_L' })).toBe(false)
    expect(reguliIdentice(p, { ...IMPL, toleranta_lungime_pct: '5.00' })).toBe(false)
  })
})

describe('PCCVI pe coloane și legăturile', () => {
  it('listele canonice în ordinea din BD; null = necunoscut, [] = niciunul; CAS pe versiunea coloanelor', () => {
    const f = { ...formularColoaneDin(null), formular: ['bm', 'pv'], semnatari: ['P', 'E', 'B'], bm_cerute: [], granularitate: 'traversare' }
    expect(payloadColoane(f, { id: 5 }, null, OPT).payload).toEqual({ rand: 5, versiune_citita: null, coloane: { formular: ['pv', 'bm'], semnatari: ['B', 'E', 'P'],
      sondaj_proiectant: 'necunoscut', isc_participa: 'necunoscut', granularitate: 'traversare', bm_cerute: [] } })
    expect(payloadColoane(f, { id: 5 }, { versiune: 2 }, OPT).payload.versiune_citita).toBe(2)
    expect(payloadColoane({ ...f, semnatari: ['X'] }, { id: 5 }, null, OPT).eroare).toBeTruthy()
    expect(payloadColoane({ ...f, isc_participa: 'poate' }, { id: 5 }, null, OPT).eroare).toBeTruthy()
  })
  it('propunerile = rândurile cărții cu identificatorul din pccvi_ref, fără cele deja legate activ', () => {
    const pas = { lant: 'fir_curent', faza_cod: 'LANSARE', obiect: 'conducta', pccvi_ref: ['4.15'] }
    const randuri = [{ id: 1, identificator: '4.15' }, { id: 2, identificator: '4.4' }]
    expect(propuneriPccvi(pas, randuri, []).map(r => r.id)).toEqual([1])
    expect(propuneriPccvi(pas, randuri, [{ ...pas, pccvi_rand_id: 1, stare: 'activa' }])).toEqual([])
    expect(propuneriPccvi(pas, randuri, [{ ...pas, pccvi_rand_id: 1, stare: 'retrasa' }]).map(r => r.id)).toEqual([1])
    expect(payloadLegatura(7, pas, randuri[0]).payload).toEqual({ carte: 7, lant: 'fir_curent', faza: 'LANSARE', obiect: 'conducta', rand: 1 })
    expect(payloadRetragere({ id: 9 }, ' ').eroare).toMatch(/obligatoriu/)
  })
})

describe('vederea catalogului', () => {
  it('pașii pe lanțuri în ordinea reală; textul aprobat / în lucru / versiunile; lanțurile goale ascunse', () => {
    const lanturi = [{ ...PAS_PAT }, { lant: 'fir_curent', faza_cod: 'SANT', obiect: 'conducta', ordine: 50 }]
    const texte = [{ id: 1, lant: 'fir_curent', faza_cod: 'PAT', obiect: 'conducta', versiune: 1, stare: 'inlocuit' },
      { id: 2, lant: 'fir_curent', faza_cod: 'PAT', obiect: 'conducta', versiune: 2, stare: 'aprobat' },
      { id: 3, lant: 'fir_curent', faza_cod: 'PAT', obiect: 'conducta', versiune: 3, stare: 'propus' }]
    const g = grupeazaCatalog({ lanturi, faze: [FAZA_PAT], texte, legaturi: [], optiuni: OPT })
    expect(g.map(x => x.lant)).toEqual(['fir_curent'])
    expect(g[0].pasi.map(p => p.faza_cod)).toEqual(['SANT', 'PAT'])
    const pat = g[0].pasi[1]
    expect([pat.aprobat.id, pat.inLucru.id, pat.versiuni.map(v => v.versiune), pat.faza.cod]).toEqual([2, 3, [3, 2, 1], 'PAT'])
  })
})

describe('L05: argumentele și jurnalul', () => {
  it('o singură formă a argumentelor pe operație (aceeași la retrimitere)', () => {
    const i = { cheie: 'k', operatie: 'reguli_noua', payload: { carte: 7, versiune_citita: null, setari: { pat_cerut: 'nu' }, motiv: 'm' } }
    expect(argumenteOperatie(i)).toEqual({ p_cheie: 'k', p_carte: 7, p_versiune_citita: null, p_setari: { pat_cerut: 'nu' }, p_motiv: 'm' })
    expect(Object.keys(OPERATII).sort()).toEqual([...OPT.operatii].sort())
    expect(argumenteOperatie({ cheie: 'k', operatie: 'text_decide', payload: { text: 3, stare_citita: 'propus', pas: 'confirma_rte', motiv: null } }))
      .toEqual({ p_cheie: 'k', p_text: 3, p_stare_citita: 'propus', p_pas: 'confirma_rte', p_motiv: null })
  })
  it('retrimiterea unei intenții de lămurit: pe operație (deciziile D12 după roluri, fără scrierea CTC; restul cu scrierea CTC)', () => {
    const rte = { proiect: true, scriere: false, ctc: false, rte: true, mp: false }
    expect(poateRetrimite('text_decide', { poateScrie: false, roluri: rte, cont: 'u' })).toBe(true)
    expect(poateRetrimite('text_decide', { poateScrie: false, roluri: { ...rte, rte: false, mp: true }, cont: 'u' })).toBe(true)
    expect(poateRetrimite('reguli_noua', { poateScrie: false, roluri: rte, cont: 'u' })).toBe(false)
    expect(poateRetrimite('pccvi_coloane', { poateScrie: true, roluri: { ...rte, scriere: true }, cont: 'u' })).toBe(true)
    expect(poateRetrimite('text_decide', { poateScrie: false, roluri: { ...rte, rte: false }, cont: 'u' })).toBe(false)
    expect(poateRetrimite('text_decide', { poateScrie: false, roluri: { ...rte, proiect: false }, cont: 'u' })).toBe(false)
    expect(poateRetrimite('text_decide', { poateScrie: false, roluri: rte, cont: null })).toBe(false)
    expect(poateRetrimite('altceva', { poateScrie: true, roluri: rte, cont: 'u' })).toBe(false)
  })
  it('jurnalul serverului (rezultat jsonb) → rezultat_id; fără rezultat = nescris', () => {
    expect(jurnalNormalizat([{ cheie: 'a', operatie: 'reguli_noua', rezultat: { id: 4 } }, { cheie: 'b', operatie: 'pccvi_coloane', rezultat: { rand_id: 9, versiune: 2 } },
      { cheie: 'c', operatie: 'pccvi_preia_model', rezultat: { inserate: 0, existente: 47 } }, { cheie: 'd', operatie: 'text_propune', rezultat: null }]).map(j => j.rezultat_id))
      .toEqual([4, 9, 'ok', null])
  })
  it('40001 dovedit = refuz; fără status 4xx = necunoscut; mesajele', () => {
    expect(deciziePvla({ code: '40001', status: 409 }).tip).toBe('refuz')
    expect(deciziePvla({ code: '40001', status: 503 }).tip).toBe('necunoscut')
    expect(mesajRefuzPvla({ code: '42501', message: 'ctc: textele PVLA le propune responsabilul CTC titular (D12)' })).toMatch(/D12/)
    expect(mesajRefuzPvla({ code: '40001' })).toMatch(/formularul s-a închis/)
  })
})
