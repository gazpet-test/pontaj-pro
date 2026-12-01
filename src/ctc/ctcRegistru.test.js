// Testele logicii pure a filei „🔢 Registru” (CTC S0b). Așteptările sunt scrise de mână din contract (docs/ctc/S0_SCHELET_CARTE.md §3),
// nu calculate din codul testat (L25). Listele din BD: forma lui fn_ctc_registru_optiuni() din migrarea 20270123a, copiată de mână.
import { describe, it, expect } from 'vitest'
import {
  optiuniRegistruValide, politicaTip, pozitiiEmitibile, numarAfisat, etichetaSerie, grupeazaRegistru, filtreazaGrupe, rezumatRegistru,
  creeazaRegistruIntentii, decizieIntentie, reconciliazaIntentii, argumenteEmitere, argumenteAnulare, valideazaEmitere, valideazaMotiv,
  mesajRefuzRegistru, PREFIX_INTENTIE,
} from './ctcRegistru.js'

const OPT = {
  stari: ['ciorna', 'tiparit', 'semnat', 'in_carte', 'anulat'],
  tranzitii: { ciorna: ['tiparit', 'anulat'], tiparit: ['semnat', 'anulat'], semnat: ['in_carte', 'anulat'], in_carte: ['anulat'], anulat: [] },
  politici_cu_serie: ['serie_pe_tip_proiect', 'serie_comuna_proiect_volum', 'numerotare_proprie', 'registrul_constructorului'],
  politici_emitere: ['serie_pe_tip_proiect', 'serie_comuna_proiect_volum', 'numerotare_proprie', 'registrul_constructorului', 'fara_numar'],
  roluri: ['ctc', 'sef_santier', 'rte', 'rts', 'diriginte', 'proiectant', 'isc', 'examinator_vt', 'controlor', 'subcontractor'],
  pozitii_tip: { p1_pvrc_material: 'pvrc', p2_pvla: 'pvla', c_pvla: 'pvla', p3_fd_rezistenta: 'fd_proba', p2_pvv: 'pvv', p1_decizie_ctc: 'decizie' },
  tipuri_dezactivate: ['decizie'],
  origini: ['emis', 'import_istoric'],
  operatii: ['emite', 'anuleaza'],
  surse_document: {},
}
const ACTIVA = {
  profil_versiune_id: 1, volume: ['conducta'],
  numerotare: { pvrc: 'serie_comuna_proiect_volum', pvla: 'serie_comuna_proiect_volum', pv_proba: 'necunoscut', fd_proba: 'registrul_constructorului', pvv: 'fara_numar',
    tabel_sudura: 'numerotare_proprie', buletin_vt: 'dezactivat', decizie: 'serie_pe_tip_proiect' },
}
const POZ = [
  { id: 10, profil_versiune_id: 1, cod: 'p2_pvla', denumire: 'PVLA', volum: 'conducta', tip: 'generat', ordine: 420, roluri_semnatari: ['ctc', 'sef_santier'] },
  { id: 11, profil_versiune_id: 1, cod: 'p1_pvrc_material', denumire: 'PVRC', volum: 'conducta', tip: 'generat', ordine: 370, roluri_semnatari: ['ctc'] },
  { id: 12, profil_versiune_id: 1, cod: 'c_pvla', denumire: 'PVLA construcții', volum: 'constructii', tip: 'generat', ordine: 800, roluri_semnatari: ['ctc'] },
  { id: 13, profil_versiune_id: 1, cod: 'p1_decizie_ctc', denumire: 'Decizie CTC', volum: 'conducta', tip: 'generat', ordine: 290, roluri_semnatari: [] },
  { id: 14, profil_versiune_id: 1, cod: 'p1_borderou', denumire: 'Borderou', volum: 'conducta', tip: 'generat', ordine: 100, roluri_semnatari: [] },
  { id: 15, profil_versiune_id: 1, cod: 'p3_diagrama', denumire: 'Diagrama', volum: 'conducta', tip: 'atasat', ordine: 670, roluri_semnatari: [] },
  { id: 16, profil_versiune_id: 2, cod: 'p2_pvv', denumire: 'PVV (alt profil)', volum: 'conducta', tip: 'generat', ordine: 430, roluri_semnatari: ['controlor'] },
]

describe('listele din BD', () => {
  it('forma minimă: valid / lipsă / greșită', () => {
    expect(optiuniRegistruValide(OPT)).toBe(true)
    expect(optiuniRegistruValide(null)).toBe(false)
    expect(optiuniRegistruValide({ ...OPT, roluri: [] })).toBe(false)
    expect(optiuniRegistruValide({ ...OPT, tranzitii: { ...OPT.tranzitii, anulat: undefined } })).toBe(false)
    expect(optiuniRegistruValide({ ...OPT, pozitii_tip: {} })).toBe(false)
    expect(optiuniRegistruValide({ ...OPT, pozitii_tip: { p2_pvla: 3 } })).toBe(false)
    expect(optiuniRegistruValide({ ...OPT, tipuri_dezactivate: undefined })).toBe(false)
  })
})

describe('politica tipului (configurația activă)', () => {
  it('serie / fără număr = se tipărește; necunoscut / dezactivat / decizie / lipsă = nu', () => {
    expect(politicaTip(ACTIVA, 'pvla', OPT)).toMatchObject({ politica: 'serie_comuna_proiect_volum', poateTipari: true })
    expect(politicaTip(ACTIVA, 'pvv', OPT)).toMatchObject({ politica: 'fara_numar', poateTipari: true })
    expect(politicaTip(ACTIVA, 'pv_proba', OPT).poateTipari).toBe(false)
    expect(politicaTip(ACTIVA, 'buletin_vt', OPT).poateTipari).toBe(false)
    // decizia e refuzată chiar cu o politică cu serie în configurație (întrebarea 1, deschisă)
    expect(politicaTip(ACTIVA, 'decizie', OPT)).toMatchObject({ politica: 'serie_pe_tip_proiect', poateTipari: false })
    expect(politicaTip(null, 'pvla', OPT).poateTipari).toBe(false)
    expect(politicaTip({ ...ACTIVA, numerotare: { pvla: 'altceva' } }, 'pvla', OPT).poateTipari).toBe(false)
  })
})

describe('pozițiile emisibile', () => {
  it('doar generate, din pozitii_tip, în profilul și volumele configurației, fără decizie, în ordinea profilului', () => {
    const r = pozitiiEmitibile({ optiuniRegistru: OPT, pozitii: POZ, activa: ACTIVA })
    expect(r.map(p => p.cod)).toEqual(['p1_pvrc_material', 'p2_pvla'])
    expect(r[1]).toEqual({ cod: 'p2_pvla', denumire: 'PVLA', volum: 'conducta', tip: 'pvla', roluri: ['ctc', 'sef_santier'], ordine: 420 })
  })
  it('volumul Construcții intră doar dacă e în configurație; fără configurație = nimic', () => {
    expect(pozitiiEmitibile({ optiuniRegistru: OPT, pozitii: POZ, activa: { ...ACTIVA, volume: ['conducta', 'constructii'] } }).map(p => p.cod)).toEqual(['p1_pvrc_material', 'p2_pvla', 'c_pvla'])
    expect(pozitiiEmitibile({ optiuniRegistru: OPT, pozitii: POZ, activa: null })).toEqual([])
    expect(pozitiiEmitibile({ optiuniRegistru: null, pozitii: POZ, activa: ACTIVA })).toEqual([])
  })
})

const D = (o) => ({ id: 1, document_uid: 'u1', carte_id: 7, volum: 'conducta', tip_document: 'pvla', pozitie_cod: 'p2_pvla', pozitie_denumire: 'PVLA', origine: 'emis',
  politica: 'serie_comuna_proiect_volum', serie_cheie: 'comuna', serie_istorica: false, numar: 1, versiune: 1, stare: 'tiparit', roluri_lipsa: [], ...o })

describe('numărul și seria afișate', () => {
  it('emis / ciornă / fără număr / import istoric', () => {
    expect(numarAfisat(D({ numar: 12 }))).toBe('nr. 12')
    expect(numarAfisat(D({ stare: 'ciorna', numar: null, politica: null }))).toBe('ciornă (fără număr încă)')
    expect(numarAfisat(D({ id: 44, politica: 'fara_numar', numar: null, serie_cheie: null }))).toBe('fără număr · #44')
    expect(numarAfisat(D({ origine: 'import_istoric', numar: null, numar_tiparit: '12 E', serie_eticheta: 'E', politica: null }))).toBe('12 E (istoric · seria E)')
    expect(numarAfisat(null)).toBe('—')
  })
  it('seria: comună pe volum, constructorul, pe tip, proprie, istorică', () => {
    expect(etichetaSerie(D({}))).toBe('comună · Conductă')
    expect(etichetaSerie(D({ serie_cheie: 'constructor' }))).toBe('registrul constructorului')
    expect(etichetaSerie(D({ serie_cheie: 'tip:pv_proba' }))).toBe('pe tip · PV de probă')
    expect(etichetaSerie(D({ serie_cheie: 'proprie:tabel_sudura' }))).toBe('proprie · Tabel de sudură · Conductă')
    expect(etichetaSerie(D({ serie_cheie: 'istorica:E', serie_istorica: true, serie_eticheta: 'E' }))).toBe('istorică E')
    expect(etichetaSerie(D({ serie_cheie: null, politica: 'fara_numar' }))).toBe('—')
  })
})

describe('gruparea pe document (D13) și filtrele', () => {
  const randuri = [
    D({ id: 1, document_uid: 'a', numar: 2, versiune: 1, stare: 'anulat' }),
    D({ id: 5, document_uid: 'a', numar: 2, versiune: 2, stare: 'tiparit', roluri_lipsa: ['rte'] }),
    D({ id: 2, document_uid: 'b', numar: 1, stare: 'semnat' }),
    D({ id: 3, document_uid: 'c', numar: 3, stare: 'anulat' }),
    D({ id: 4, document_uid: 'd', tip_document: 'pvrc', pozitie_denumire: 'PVRC', numar: 4, stare: 'tiparit' }),
    D({ id: 6, document_uid: 'e', origine: 'import_istoric', numar: null, numar_tiparit: '12E', numar_canonic: '12', serie_cheie: 'istorica:E', serie_istorica: true, coliziune_istorica: true, politica: null }),
  ]
  const g = grupeazaRegistru(randuri)
  it('o grupă pe document_uid, versiunea vie curentă, istoricul descrescător; anulat complet = curent anulat', () => {
    const a = g.find(x => x.document_uid === 'a')
    expect(a.vie).toBe(true)
    expect(a.curent.id).toBe(5)
    expect(a.versiuni.map(v => v.versiune)).toEqual([2, 1])
    const c = g.find(x => x.document_uid === 'c')
    expect(c.vie).toBe(false)
    expect(c.curent.id).toBe(3)
    expect(g.length).toBe(5)
  })
  it('ordinea: tipul (PVLA înaintea PVRC), apoi numărul', () => {
    expect(g.map(x => x.document_uid)).toEqual(['b', 'a', 'c', 'e', 'd'])
  })
  it('filtre: doar vii / tip / stare / text în număr', () => {
    expect(filtreazaGrupe(g, { doarVii: true }).map(x => x.document_uid)).toEqual(['b', 'a', 'e', 'd'])
    expect(filtreazaGrupe(g, { tip: 'pvrc' }).map(x => x.document_uid)).toEqual(['d'])
    expect(filtreazaGrupe(g, { stare: 'anulat' }).map(x => x.document_uid)).toEqual(['c'])
    expect(filtreazaGrupe(g, { text: '12e' }).map(x => x.document_uid)).toEqual(['e'])
    expect(filtreazaGrupe(g, { volum: 'constructii' })).toEqual([])
  })
  it('rezumatul: vii / anulate / coliziuni / tipărite fără toate bifele', () => {
    expect(rezumatRegistru(g)).toMatchObject({ documente: 5, vii: 4, anulate: 1, coliziuni: 1, faraBife: 1 })
  })
})

// storage fals ca localStorage (cu chei enumerabile)
function storageFals({ scrieGresit = false, arunca = false } = {}) {
  const m = new Map()
  return {
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => { if (arunca) throw new Error('QuotaExceeded'); m.set(k, scrieGresit ? 'altceva' : String(v)) },
    removeItem: (k) => { m.delete(k) },
    get length() { return m.size },
    key: (i) => [...m.keys()][i] ?? null,
    _m: m,
  }
}

describe('L05: registrul local al intențiilor', () => {
  it('intenția se scrie și se recitește ÎNAINTE de apel; o intrare pe cheie; pe carte, cele mai vechi întâi', () => {
    const s = storageFals(), r = creeazaRegistruIntentii(s)
    r.adauga({ cheie: 'k2', operatie: 'emite', carte: 7, payload: { pozitie_cod: 'p2_pvla' }, la: '2026-12-02T10:00:00Z' })
    r.adauga({ cheie: 'k1', operatie: 'anuleaza', carte: 7, payload: { document: 3, motiv: 'x' }, la: '2026-12-02T09:00:00Z' })
    r.adauga({ cheie: 'k3', operatie: 'emite', carte: 8, payload: {}, la: '2026-12-02T08:00:00Z' })
    expect(s._m.has(PREFIX_INTENTIE + 'k1')).toBe(true)
    expect(r.pentruCarte(7).map(i => i.cheie)).toEqual(['k1', 'k2'])
    r.marcheazaTrimisa('k2')
    expect(r.citeste('k2').trimisa).toBe(true)
    r.scoate('k2')
    expect(r.pentruCarte(7).map(i => i.cheie)).toEqual(['k1'])
  })
  it('storage care nu scrie / nu păstrează = refuz ÎNAINTE de apel', () => {
    expect(() => creeazaRegistruIntentii(storageFals({ arunca: true })).adauga({ cheie: 'k', operatie: 'emite', carte: 1, payload: {} })).toThrow(/nu trimit/)
    expect(() => creeazaRegistruIntentii(storageFals({ scrieGresit: true })).adauga({ cheie: 'k', operatie: 'emite', carte: 1, payload: {} })).toThrow(/nu păstrează/)
    expect(() => creeazaRegistruIntentii(storageFals()).adauga({ operatie: 'emite', carte: 1 })).toThrow(/incompletă/)
  })
  it('decizia: succes / 4xx de business = scoate; rețea / 5xx / 408 / fără status = păstrează; 42501 la retrimitere = păstrează', () => {
    expect(decizieIntentie(null)).toEqual({ actiune: 'scoate', tip: 'ok' })
    expect(decizieIntentie({ code: '23514', status: 400 })).toEqual({ actiune: 'scoate', tip: 'refuz' })
    expect(decizieIntentie({ code: '22023', status: 400 })).toEqual({ actiune: 'scoate', tip: 'refuz' })
    expect(decizieIntentie({ code: '23505', status: 409 })).toEqual({ actiune: 'scoate', tip: 'refuz' })
    expect(decizieIntentie({ code: '42501', status: 403 })).toEqual({ actiune: 'scoate', tip: 'refuz' })
    expect(decizieIntentie({ code: '42501', status: 403 }, { trimisaAnterior: true })).toEqual({ actiune: 'pastreaza', tip: 'necunoscut' })
    expect(decizieIntentie({ message: 'Failed to fetch' })).toEqual({ actiune: 'pastreaza', tip: 'necunoscut' })
    expect(decizieIntentie({ code: 'XX000', status: 500 })).toEqual({ actiune: 'pastreaza', tip: 'necunoscut' })
    expect(decizieIntentie({ status: 408 })).toEqual({ actiune: 'pastreaza', tip: 'necunoscut' })
  })
  it('reconcilierea cu jurnalul serverului: găsită cu rezultat = înregistrată; altfel neconfirmată', () => {
    const locale = [{ cheie: 'a', operatie: 'emite' }, { cheie: 'b', operatie: 'anuleaza' }, { cheie: 'c', operatie: 'emite' }]
    const r = reconciliazaIntentii(locale, [{ cheie: 'a', operatie: 'emite', rezultat_id: 91 }, { cheie: 'c', operatie: 'emite', rezultat_id: null }])
    expect(r.map(x => [x.cheie, x.rezultat, x.rezultat_id ?? null])).toEqual([['a', 'inregistrata', 91], ['b', 'neconfirmata', null], ['c', 'neconfirmata', null]])
  })
  it('argumentele RPC: aceeași formă la prima trimitere și la retrimitere', () => {
    const i = { cheie: 'k', carte: '7', payload: { pozitie_cod: 'p2_pvla', unitate: 3, roluri_extra: [], tipareste: true } }
    expect(argumenteEmitere(i)).toEqual({ p_cheie: 'k', p_carte: 7, p_pozitie_cod: 'p2_pvla', p_unitate: 3, p_proba: null, p_roluri_extra: null, p_tipareste: true })
    expect(argumenteEmitere({ ...i, payload: { pozitie_cod: 'p3_fd_rezistenta', roluri_extra: ['isc'] } }))
      .toEqual({ p_cheie: 'k', p_carte: 7, p_pozitie_cod: 'p3_fd_rezistenta', p_unitate: null, p_proba: null, p_roluri_extra: ['isc'], p_tipareste: false })
    expect(argumenteAnulare({ cheie: 'k', carte: 7, payload: { document: '5', motiv: 'm' } })).toEqual({ p_cheie: 'k', p_document: 5, p_motiv: 'm' })
  })
})

describe('validările de confort și mesajele', () => {
  it('emiterea cere o poziție emisibilă; motivul e obligatoriu, max. 500', () => {
    const em = pozitiiEmitibile({ optiuniRegistru: OPT, pozitii: POZ, activa: ACTIVA })
    expect(valideazaEmitere({ pozitie_cod: 'p2_pvla' }, em)).toBe(null)
    expect(valideazaEmitere({ pozitie_cod: 'p1_decizie_ctc' }, em)).toMatch(/Alege piesa/)
    expect(valideazaMotiv('  ')).toMatch(/obligatoriu/)
    expect(valideazaMotiv('x'.repeat(501))).toMatch(/500/)
    expect(valideazaMotiv('corect')).toBe(null)
  })
  it('mesajele refuzului: drept / cheie refolosită / textul serverului', () => {
    expect(mesajRefuzRegistru({ code: '42501' })).toMatch(/dreptul de scriere/)
    expect(mesajRefuzRegistru({ code: '22023', message: 'ctc: cheia de intenție a fost folosită pentru altă cerere; nimic executat' })).toMatch(/Recitește registrul/)
    expect(mesajRefuzRegistru({ code: '23514', message: 'ctc: documentul e deja anulat' })).toBe('ctc: documentul e deja anulat')
  })
})
