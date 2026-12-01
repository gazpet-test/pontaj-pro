// Testele logicii pure a filei „🔢 Registru” (CTC S0b). Așteptările sunt scrise de mână din contract (docs/ctc/S0_SCHELET_CARTE.md §3),
// nu calculate din codul testat (L25). Listele din BD: forma lui fn_ctc_registru_optiuni() din migrarea 20270123a, copiată de mână.
// Fluxul acțiunilor (L05 / L24) e testat în ctcRegistruControler.test.js.
import { describe, it, expect } from 'vitest'
import {
  optiuniRegistruValide, politicaTip, pozitiiEmitibile, numarAfisat, etichetaSerie, grupeazaRegistru, filtreazaGrupe, rezumatRegistru,
  creeazaRegistruIntentii, decizieIntentie, reconciliazaIntentii, bucatiChei, argumenteEmitere, argumenteAnulare, valideazaEmitere, valideazaMotiv,
  mesajRefuzRegistru, PREFIX_INTENTIE, abandonExpirat,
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
  it('emis / ciornă / ciornă anulată / fără număr / import istoric', () => {
    expect(numarAfisat(D({ numar: 12 }))).toBe('nr. 12')
    expect(numarAfisat(D({ stare: 'ciorna', numar: null, politica: null }))).toBe('ciornă (fără număr încă)')
    expect(numarAfisat(D({ stare: 'anulat', numar: null, politica: null }))).toBe('ciornă anulată (fără număr)')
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

function storageFals({ scrieGresit = false, arunca = false, nuSterge = false } = {}) {
  const m = new Map()
  return {
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => { if (arunca) throw new Error('QuotaExceeded'); m.set(k, scrieGresit ? 'altceva' : String(v)) },
    removeItem: (k) => { if (!nuSterge) m.delete(k) },
    get length() { return m.size },
    key: (i) => [...m.keys()][i] ?? null,
    _m: m,
  }
}

describe('L05: registrul local al intențiilor', () => {
  it('o intrare pe cheie, cu contul; pe carte ȘI pe cont, cele mai vechi întâi', () => {
    const s = storageFals(), r = creeazaRegistruIntentii(s)
    r.adauga({ cheie: 'k2', operatie: 'emite', carte: 7, cont: 'A', payload: { pozitie_cod: 'p2_pvla' }, la: '2026-12-02T10:00:00Z' })
    r.adauga({ cheie: 'k1', operatie: 'anuleaza', carte: 7, cont: 'A', payload: { document: 3, motiv: 'x' }, la: '2026-12-02T09:00:00Z' })
    r.adauga({ cheie: 'k3', operatie: 'emite', carte: 8, cont: 'A', payload: {}, la: '2026-12-02T08:00:00Z' })
    r.adauga({ cheie: 'k4', operatie: 'emite', carte: 7, cont: 'B', payload: {}, la: '2026-12-02T07:00:00Z' })
    expect(s._m.has(PREFIX_INTENTIE + 'k1')).toBe(true)
    expect(r.pentruCarte(7, 'A').map(i => i.cheie)).toEqual(['k1', 'k2'])
    expect(r.pentruCarte(7, 'B').map(i => i.cheie)).toEqual(['k4'])
    // modificările verifică proprietarul (cont ȘI carte): alt cont / altă carte / cheie lipsă = false, nimic scris
    expect(r.marcheazaAbandonata('k2', { cont: 'B', carte: 7 }, '2026-12-02T11:00:00Z')).toBe(false)
    expect(r.marcheazaAbandonata('k2', { cont: 'A', carte: 8 }, '2026-12-02T11:00:00Z')).toBe(false)
    expect(r.citeste('k2').abandonata).toBe(undefined)
    expect(r.marcheazaAbandonata('k2', { cont: 'A', carte: 7 }, '2026-12-02T11:00:00Z')).toBe(true)
    expect([r.citeste('k2').abandonata, r.citeste('k2').abandonata_la]).toEqual([true, '2026-12-02T11:00:00Z'])
    expect(r.marcheazaAbandonata('lipsa', { cont: 'A', carte: 7 }, '2026-12-02T11:00:00Z')).toBe(false)
    expect(r.marcheazaIncercare('k1', { cont: 'A', carte: 7 }, '2026-12-02T12:00:00Z')).toBe(true)
    expect(r.citeste('k1').ultima_incercare).toBe('2026-12-02T12:00:00Z')
    expect(r.marcheazaTerminala('k1', { cont: 'B', carte: 7 })).toBe(false)
    expect(r.marcheazaTerminala('k1', { cont: 'A', carte: 7 })).toBe(true)
    expect(r.citeste('k1').terminala).toBe(true)
    expect(r.scoate('k2')).toBe(true)
    expect(r.pentruCarte(7, 'A').map(i => i.cheie)).toEqual(['k1'])
  })
  it('expirarea abandonului curge de la cel mai nou moment (prima trimitere, ultima încercare, abandon)', () => {
    const H = 3600 * 1000, t0 = Date.parse('2026-12-02T00:00:00Z'), P = 24 * H
    const i = { la: '2026-12-02T00:00:00Z', abandonata: true, abandonata_la: '2026-12-02T01:00:00Z' }
    expect(abandonExpirat({ ...i, abandonata: false }, t0 + 100 * H, P)).toBe(false)
    expect(abandonExpirat(i, t0 + 24 * H + 1000, P)).toBe(false)
    expect(abandonExpirat(i, t0 + 25 * H + 1000, P)).toBe(true)
    // o retrimitere la 23 h (scrisă înaintea apelului) mută pragul la 47 h
    const j = { ...i, ultima_incercare: '2026-12-02T23:00:00Z' }
    expect(abandonExpirat(j, t0 + 46 * H, P)).toBe(false)
    expect(abandonExpirat(j, t0 + 47 * H + 1000, P)).toBe(true)
    // fără niciun moment citibil = nu expiră
    expect(abandonExpirat({ abandonata: true, la: 'x' }, t0 + 1000 * H, P)).toBe(false)
  })
  it('storage care nu scrie / nu păstrează = refuz ÎNAINTE de apel; ștergerea neconfirmată = false', () => {
    expect(() => creeazaRegistruIntentii(storageFals({ arunca: true })).adauga({ cheie: 'k', operatie: 'emite', carte: 1, cont: 'A', payload: {} })).toThrow(/nu trimit/)
    expect(() => creeazaRegistruIntentii(storageFals({ scrieGresit: true })).adauga({ cheie: 'k', operatie: 'emite', carte: 1, cont: 'A', payload: {} })).toThrow(/nu păstrează/)
    expect(() => creeazaRegistruIntentii(storageFals()).adauga({ cheie: 'k', operatie: 'emite', carte: 1, payload: {} })).toThrow(/incompletă/)
    const s = storageFals({ nuSterge: true }), r = creeazaRegistruIntentii(s)
    r.adauga({ cheie: 'k', operatie: 'emite', carte: 1, cont: 'A', payload: {} })
    expect(r.scoate('k')).toBe(false)
  })
  it('tabelul de decizie (scris de mână din contract)', () => {
    const T = [
      [null, false, 'scoate', 'ok'],
      [{ code: '23514', status: 400 }, false, 'scoate', 'refuz'], [{ code: '22023', status: 400 }, true, 'scoate', 'refuz'], [{ code: '23505', status: 409 }, false, 'scoate', 'refuz'],
      [{ code: '42501', status: 403 }, false, 'scoate', 'refuz'], [{ code: '42501', status: 403 }, true, 'pastreaza', 'necunoscut'],
      [{ code: 'CT409', status: 400 }, false, 'pastreaza', 'conflict'], [{ code: 'CT409', status: 400 }, true, 'pastreaza', 'conflict'],
      [{ code: 'PGRST301', status: 401 }, false, 'pastreaza', 'necunoscut'], [{ code: '', status: 429 }, false, 'pastreaza', 'necunoscut'],
      [{ message: 'Failed to fetch' }, false, 'pastreaza', 'necunoscut'], [{ code: 'XX000', status: 500 }, false, 'pastreaza', 'necunoscut'], [{ status: 408 }, false, 'pastreaza', 'necunoscut'],
    ]
    for (const [err, retr, actiune, tip] of T) expect([JSON.stringify(err), retr, decizieIntentie(err, { trimisaAnterior: retr })]).toEqual([JSON.stringify(err), retr, { actiune, tip }])
  })
  it('reconcilierea cu jurnalul serverului: găsită cu rezultat = înregistrată; altfel neconfirmată', () => {
    const locale = [{ cheie: 'a', operatie: 'emite' }, { cheie: 'b', operatie: 'anuleaza' }, { cheie: 'c', operatie: 'emite' }]
    const r = reconciliazaIntentii(locale, [{ cheie: 'a', operatie: 'emite', rezultat_id: 91 }, { cheie: 'c', operatie: 'emite', rezultat_id: null }])
    expect(r.map(x => [x.cheie, x.rezultat, x.rezultat_id ?? null])).toEqual([['a', 'inregistrata', 91], ['b', 'neconfirmata', null], ['c', 'neconfirmata', null]])
  })
  it('cheile pe bucăți pentru jurnal (sub plafonul serverului)', () => {
    const chei = Array.from({ length: 121 }, (_, i) => 'k' + i)
    expect(bucatiChei(chei, 50).map(b => b.length)).toEqual([50, 50, 21])
    expect(bucatiChei([], 50)).toEqual([])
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
  it('mesajele refuzului: drept / conflictul de cheie / textul serverului', () => {
    expect(mesajRefuzRegistru({ code: '42501' })).toMatch(/dreptul de scriere/)
    expect(mesajRefuzRegistru({ code: 'CT409', message: 'ctc: cheia...' })).toMatch(/există deja pe server/)
    expect(mesajRefuzRegistru({ code: '23514', message: 'ctc: documentul e deja anulat' })).toBe('ctc: documentul e deja anulat')
  })
})
