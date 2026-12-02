// Logica împărțirii + a gărzii „metodă ↔ număr” (fără React). Așteptările sunt scrise de mână din regula lui Răzvan (02.12.2026):
// metoda / numărul diferite de antet = blocaj (deblocare doar MP / owner, cu motiv); antet necitit = avertisment. Date inventate.
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import {
  ERORI_CHEIE_NEFOLOSITA, ERORI_INAINTEA_CERERII, FORMAT_GARDA, MOTIVE_BLOCANTE, cheiaDupaRaspuns, citiriGarda, gardaAntet, mapeazaRaspunsImparte, mapeazaReluareSalvare,
  numeParte, parseazaParti, poateInregistra, valideazaPropuneri, valideazaReluare, valoriDinPropunere,
  PREFIX_RESTANTA_IMPARTIRE, restantaImpartire, scrieRestantaImpartire, stergeRestantaImpartire, restanteImpartire,
  PREFIX_CERERE_IMPARTIRE, cerereTrimisa, scrieCerereTrimisa, stergeCerereTrimisa, cereriTrimise, decizieCerereTrimisa,
  dupaVerificare, stariImpartiri, decizieReconciliere, stergereLaImpartireNoua, COLOANE_IMPARTIRI, PRAG_IN_DRUM_MS, PRAG_IN_LUCRU_MS,
  stergeIntrareNecunoscuta,
} from './izoNdtImparteLogica.js'
import { canonNumar, metodaDinCamp } from './lib/ndtAntet.js'
import { citireLocalaDinServer } from './izoNdtImportDosar.js'

const SURSA = '1/50/0b8f7a32-5c1d-4e2f-9a6b-1c2d3e4f5a6b.pdf'
const P1 = '1/50/aaaaaaaa-bbbb-8ccc-9ddd-eeeeeeeeeeee.pdf', P2 = '1/50/aaaaaaaa-bbbb-8ccc-9ddd-ffffffffffff.pdf'
const PROP = (o = {}) => ({ fisier_path: P1, sha256: 'b'.repeat(64), pagini: [1, 2], intreg: false, metoda_citita: 'PA-UT', metoda_document: 'PAUT', numar_citit: '331', data_citita: '2026-11-12', incredere: 'text', motive: [], ...o })
const OK = (propuneri, o = {}) => ({ data: { success: true, idempotent: false, sursa: { fisier_path: SURSA, sha256: 'a'.repeat(64), pagini: 4 }, citire: 'text', cost_usd: 0, cost_cunoscut: true, propuneri, avertismente: [], ...o }, error: null })

describe('paritate cu edge-ul (același tabel de cazuri, L19)', () => {
  const cazuri = JSON.parse(readFileSync(new URL('../supabase/functions/izo-ndt-citeste/cazuri_antet.json', import.meta.url), 'utf8'))
  it('metoda din câmp și forma numărului', () => {
    for (const [i, a] of cazuri.metoda) expect(metodaDinCamp(i), i).toBe(a)
    for (const [i, a] of cazuri.numar) expect(canonNumar(i), i).toBe(a)
  })
})

describe('propunerile primite de la edge', () => {
  it('două părți care acoperă paginile 1..4 trec; copii, nu referințe', () => {
    const r = mapeazaRaspunsImparte(OK([PROP(), PROP({ fisier_path: P2, pagini: [3, 4], metoda_citita: 'PM', numar_citit: '332' })]), SURSA)
    expect(r.tip).toBe('ok')
    expect(r.pagini).toBe(4)
    expect(r.propuneri.map(p => [p.pagini, p.metoda_citita, p.numar_citit])).toEqual([[[1, 2], 'PA-UT', '331'], [[3, 4], 'PM', '332']])
  })
  it('o pagină lipsă, suprapusă, altă ordine, alt tronson, altă metodă = răspuns invalid (nu se folosește parțial, L12)', () => {
    const rau = [
      [PROP(), PROP({ fisier_path: P2, pagini: [4] })],
      [PROP(), PROP({ fisier_path: P2, pagini: [2, 3, 4] })],
      [PROP({ pagini: [3, 4] }), PROP({ fisier_path: P2, pagini: [1, 2] })],
      [PROP(), PROP({ fisier_path: '1/51/aaaaaaaa-bbbb-8ccc-9ddd-ffffffffffff.pdf', pagini: [3, 4] })],
      [PROP({ metoda_citita: 'MT' }), PROP({ fisier_path: P2, pagini: [3, 4] })],
      [PROP({ sha256: 'x' }), PROP({ fisier_path: P2, pagini: [3, 4] })],
      [PROP({ intreg: true }), PROP({ fisier_path: P2, pagini: [3, 4] })],
      [],
    ]
    for (const p of rau) expect(mapeazaRaspunsImparte(OK(p), SURSA).tip, JSON.stringify(p)).toBe('invalid')
    expect(valideazaPropuneri(OK([PROP()]).data, '1/50/x.pdf')).toBeNull()
  })
  it('întregul PDF = sursa însăși (o singură propunere)', () => {
    const r = mapeazaRaspunsImparte(OK([PROP({ fisier_path: SURSA, pagini: [1, 2, 3, 4], intreg: true })]), SURSA)
    expect(r.tip).toBe('ok'); expect(r.propuneri[0].intreg).toBe(true)
  })
})

describe('erorile edge-ului → mesaj + soarta cheii (L05, review PR #1255 r1 P1)', () => {
  const ERR = (status, eroare, mesaj = 'm', extra = {}) => ({ error: { name: 'FunctionsHttpError', context: { status } }, corp: { success: false, eroare, mesaj, ...extra } })
  const K = '1d2e3f40-5a6b-4c7d-8e9f-0a1b2c3d4e5f'
  const NOUA = { sha: 'a', cheie: K, atinsa: false }, FOLOSITA = { sha: 'a', cheie: K, atinsa: true }
  const dupa = (cer, r) => cheiaDupaRaspuns(cer, mapeazaRaspunsImparte(r, SURSA, K))
  it('cheia nefolosită dovedit (plafon, numărare, migrare lipsă, altă cerere pe sursă, limita, cheie străină, esuat cu 0 cunoscut) = cheie nouă, oricare ar fi istoria', () => {
    for (const c of ['plafon_depasit', 'plafon_neconfigurat', 'plafon_indisponibil', 'rezervare_indisponibila', 'numarare_indisponibila', 'pdf_neacceptat',
      'pdf_prea_multi_tokeni', 'actualizare_in_curs', 'alta_impartire_in_curs', 'prea_multe_impartiri', 'cheie_alta_cerere']) {
      expect(dupa(FOLOSITA, ERR(429, c)), c).toBeNull()
    }
    expect(dupa(FOLOSITA, ERR(409, 'impartire_esuata', 'm', { nimic_consumat: true }))).toBeNull()
    expect(mapeazaRaspunsImparte(ERR(429, 'plafon_depasit'), SURSA)).toMatchObject({ tip: 'plafon', consum: 'niciodata' })
  })
  it('refuz ÎNAINTEA cererii (arhiva, dreptul, fișierul, granițele) = cheie nouă DOAR dacă cheia n-a mai fost folosită (r1: arhiva picată la reluarea unei cereri plătite)', () => {
    for (const c of ['stocare_indisponibila', 'drept_indisponibil', 'fara_drept', 'fisier_inaccesibil', 'amprenta_diferita', 'parti_invalide', 'cerere_respinsa']) {
      expect(dupa(NOUA, ERR(503, c)), c).toBeNull()
      expect(dupa(FOLOSITA, ERR(503, c)), c).toEqual(FOLOSITA)
    }
  })
  it('orice posibilă plată păstrează cheia (și o marchează folosită): rețea, 5xx, termen, AI, în curs, necunoscută, eșuată cu cost, nesalvat, urcare, succes', () => {
    const pastrate = [ERR(504, 'termen_depasit'), ERR(502, 'apel_ai_esuat'), ERR(422, 'raspuns_ai_invalid'), ERR(422, 'refuz_ai'), ERR(503, 'decontare_indisponibila'),
      ERR(409, 'impartire_in_curs'), ERR(409, 'impartire_necunoscuta'), ERR(409, 'impartire_esuata', 'm', { nimic_consumat: false }), ERR(409, 'impartire_esuata'),
      ERR(503, 'cerere_indisponibila'), ERR(503, 'urcare_neconfirmata'), ERR(502, 'salvare_refuzata'), ERR(503, 'rezultat_nesalvat'), ERR(502, 'serviciu_indisponibil'),
      { error: { name: 'FunctionsFetchError', message: 'Failed to fetch' } }, { error: { name: 'FunctionsHttpError', context: { status: 502 } } },
      OK([PROP({ fisier_path: SURSA, pagini: [1, 2, 3, 4], intreg: true })])]
    for (const r of pastrate) expect(dupa(NOUA, r), JSON.stringify(r).slice(0, 80)).toEqual(FOLOSITA)
    expect(mapeazaRaspunsImparte({ error: { name: 'FunctionsFetchError', message: 'x' } }, SURSA)).toMatchObject({ tip: 'necunoscut', consum: 'posibil' })
    expect(mapeazaRaspunsImparte(ERR(409, 'impartire_necunoscuta'), SURSA).tip).toBe('necunoscuta')
    expect(mapeazaRaspunsImparte(ERR(409, 'impartire_esuata'), SURSA).tip).toBe('esuata')
    expect(mapeazaRaspunsImparte(ERR(409, 'alta_impartire_in_curs'), SURSA).tip).toBe('in_curs')
  })
  it('listele sunt disjuncte și nu conțin erorile de după pornirea apelului plătit', () => {
    for (const c of ERORI_CHEIE_NEFOLOSITA) expect(ERORI_INAINTEA_CERERII.has(c), c).toBe(false)
    for (const c of ['termen_depasit', 'apel_ai_esuat', 'raspuns_ai_incomplet', 'raspuns_ai_invalid', 'refuz_ai', 'decontare_indisponibila', 'impartire_in_curs',
      'impartire_necunoscuta', 'impartire_esuata', 'urcare_neconfirmata', 'urcare_refuzata', 'parte_diferita', 'rezultat_nesalvat', 'salvare_refuzata', 'rezultat_invalid',
      'cerere_indisponibila', 'serviciu_indisponibil']) {
      expect(ERORI_CHEIE_NEFOLOSITA.has(c) || ERORI_INAINTEA_CERERII.has(c), c).toBe(false)
    }
  })
  it('404 fără corpul nostru = funcție nepublicată (nimic consumat); 404 cu cod = eroarea codului', () => {
    expect(mapeazaRaspunsImparte({ error: { name: 'FunctionsHttpError', context: { status: 404 } } }, SURSA)).toMatchObject({ tip: 'nepublicat', consum: 'niciodata' })
    expect(mapeazaRaspunsImparte(ERR(404, 'fisier_inaccesibil'), SURSA)).toMatchObject({ tip: 'eroare', consum: 'nu_acum' })
  })
  it('„rezultat_nesalvat”: datele reluării doar pe ACEEAȘI cheie și cu forma exactă; altfel eroare (cheia rămâne)', () => {
    const rel = { p_cheie: K, p_rezultat: { versiune: 1, pagini: [{ pagina: 1 }] }, p_cost_usd: 0.0014, p_cost_cunoscut: true, p_eroare: null }
    const r = mapeazaRaspunsImparte(ERR(503, 'rezultat_nesalvat', 'm', { reluare: rel }), SURSA, K)
    expect(r).toMatchObject({ tip: 'nesalvat', consum: 'posibil', reluare: rel })
    expect(mapeazaRaspunsImparte(ERR(503, 'rezultat_nesalvat', 'm', { reluare: { ...rel, p_cheie: '2e3f4051-6b7c-4d8e-9fa0-1b2c3d4e5f60' } }), SURSA, K)).toMatchObject({ tip: 'eroare', consum: 'posibil' })
    for (const rau of [{ ...rel, x: 1 }, { ...rel, p_cost_usd: -1 }, { ...rel, p_cost_usd: '0.01' }, { ...rel, p_cost_cunoscut: null }, { ...rel, p_eroare: 'x' },
      { ...rel, p_rezultat: { versiune: 2, pagini: [{}] } }, { ...rel, p_rezultat: { versiune: 1, pagini: [] } }, null]) {
      expect(valideazaReluare(rau, K), JSON.stringify(rau)).toBeNull()
    }
  })
  it('reluarea salvării: id = ok; DOAR 55000 / 22023 (codurile de reguli ale fn_sud_impartire_salveaza) = refuz cert; 42501 / rețea / 5xx = necunoscut (r3)', () => {
    expect(mapeazaReluareSalvare({ data: 12, error: null }).tip).toBe('ok')
    expect(mapeazaReluareSalvare({ data: '12', error: null }).tip).toBe('ok')
    for (const c of ['22023', '55000']) expect(mapeazaReluareSalvare({ data: null, error: { code: c } }).tip, c).toBe('refuz')
    // 42501: dreptul / sesiunea se verifică înaintea cheii (ca la sud_citiri, PR #1222) → nu dovedește că salvarea nu mai poate reuși
    for (const c of ['42501', '42883', '23505', '', '57014', 'PGRST301', '08006']) expect(mapeazaReluareSalvare({ data: null, error: { code: c } }).tip, c).toBe('necunoscut')
    for (const d of [null, 0, -1, true, {}, 1.5]) expect(mapeazaReluareSalvare({ data: d, error: null }).tip, JSON.stringify(d)).toBe('necunoscut')
  })
})

describe('salvarea restantă păstrată în browser (review PR #1255 r2 P1)', () => {
  const K = '1d2e3f40-5a6b-4c7d-8e9f-0a1b2c3d4e5f', K2 = '2e3f4051-6b7c-4d8e-9fa0-1b2c3d4e5f60', SHA = 'a'.repeat(64)
  const REL = (k = K) => ({ p_cheie: k, p_rezultat: { versiune: 1, pagini: [{ pagina: 1 }] }, p_cost_usd: 0.0014, p_cost_cunoscut: true, p_eroare: null })
  const X = (o = {}) => restantaImpartire({ cheie: K, proiectId: 1, tronsonId: 50, sha: SHA, path: SURSA, reluare: REL(), creatLa: '2026-12-02T10:00:00Z', ...o })
  // stocare în memorie cu interfața Storage (length / key / getItem / setItem / removeItem)
  const stocare = (init = {}, { rupta = false } = {}) => {
    const m = new Map(Object.entries(init))
    return { get length() { return m.size }, key: i => [...m.keys()][i] ?? null, getItem: k => (m.has(k) ? m.get(k) : null),
      setItem: (k, v) => { if (rupta) throw new Error('QuotaExceededError'); m.set(k, String(v)) }, removeItem: k => { m.delete(k) }, _m: m }
  }
  it('intrarea: doar cu cheia reluării, calea în proiectul + tronsonul ei, amprenta hex; altfel null', () => {
    expect(X()).toMatchObject({ v: 1, cheie: K, proiect_id: 1, tronson_id: 50, sha: SHA, path: SURSA })
    expect(X({ reluare: REL(K2) })).toBeNull()                 // datele reluării pe altă cheie
    expect(X({ tronsonId: 51 })).toBeNull()                    // calea e în tronsonul 50
    expect(X({ sha: 'x' })).toBeNull()
    expect(X({ path: '1/50/x.pdf' })).toBeNull()
  })
  it('o intrare pe CHEIE, scrisă și recitită; ștergerea scoate doar cheia ei; stocarea ruptă = false (nu „păstrată”)', () => {
    const s = stocare()
    expect(scrieRestantaImpartire(s, X())).toBe(true)
    expect(scrieRestantaImpartire(s, X({ cheie: K2, reluare: REL(K2), creatLa: '2026-12-02T11:00:00Z' }))).toBe(true)
    expect([...s._m.keys()].sort()).toEqual([PREFIX_RESTANTA_IMPARTIRE + K, PREFIX_RESTANTA_IMPARTIRE + K2])
    expect(restanteImpartire(s, { proiectId: 1, tronsonId: 50, sha: SHA }).intrari.map(x => x.cheie)).toEqual([K2, K])   // cea mai nouă întâi
    expect(stergeRestantaImpartire(s, K2)).toBe(true)
    expect(restanteImpartire(s, { proiectId: 1, tronsonId: 50, sha: SHA }).intrari.map(x => x.cheie)).toEqual([K])
    expect(scrieRestantaImpartire(stocare({}, { rupta: true }), X())).toBe(false)
    expect(scrieRestantaImpartire(null, X())).toBe(false)
    expect(scrieRestantaImpartire(s, { ...X(), reluare: null })).toBe(false)
  })
  it('căutarea: doar același proiect + tronson + amprentă; intrările stricate se numără (L12); stocarea care aruncă = eroare (L18)', () => {
    const s = stocare({ [PREFIX_RESTANTA_IMPARTIRE + K]: JSON.stringify(X()), [PREFIX_RESTANTA_IMPARTIRE + K2]: '{stricat', 'izoNdtCitire:x': '{}',
      [PREFIX_RESTANTA_IMPARTIRE + 'alta']: JSON.stringify(X()) })
    expect(restanteImpartire(s, { proiectId: 1, tronsonId: 50, sha: SHA })).toMatchObject({ intrari: [expect.objectContaining({ cheie: K })], invalide: 2, eroare: null })
    expect(restanteImpartire(s, { proiectId: 1, tronsonId: 50, sha: 'b'.repeat(64) }).intrari).toEqual([])
    expect(restanteImpartire(s, { proiectId: 2, tronsonId: 50, sha: SHA }).intrari).toEqual([])
    const rupta = { get length() { throw new Error('SecurityError') } }
    expect(restanteImpartire(rupta, { proiectId: 1, tronsonId: 50, sha: SHA })).toMatchObject({ intrari: [], eroare: 'SecurityError' })
  })
})

describe('cererea trimisă păstrată în browser ÎNAINTEA trimiterii (review PR #1255 r4 P1)', () => {
  const K = '1d2e3f40-5a6b-4c7d-8e9f-0a1b2c3d4e5f', K2 = '2e3f4051-6b7c-4d8e-9fa0-1b2c3d4e5f60', SHA = 'a'.repeat(64)
  const X = (o = {}) => cerereTrimisa({ cheie: K, proiectId: 1, tronsonId: 50, sha: SHA, path: SURSA, ai: true, parti: null, creatLa: '2026-12-02T10:00:00Z', trimisLa: '2026-12-02T10:05:00Z', ...o })
  const stocare = (init = {}, { rupta = false } = {}) => {
    const m = new Map(Object.entries(init))
    return { get length() { return m.size }, key: i => [...m.keys()][i] ?? null, getItem: k => (m.has(k) ? m.get(k) : null),
      setItem: (k, v) => { if (rupta) throw new Error('QuotaExceededError'); m.set(k, String(v)) }, removeItem: k => { m.delete(k) }, _m: m }
  }
  it('intrarea: faza „trimisa”, cheie UUID, calea în proiectul + tronsonul ei, ai boolean, granițe consecutive de la 1; altfel null', () => {
    expect(X()).toEqual({ v: 2, faza: 'trimisa', cheie: K, proiect_id: 1, tronson_id: 50, sha: SHA, path: SURSA, ai: true, parti: null,
      creat_la: '2026-12-02T10:00:00Z', trimis_la: '2026-12-02T10:05:00Z' })
    expect(X({ parti: [[1, 2], [3, 4]], ai: false })).toMatchObject({ parti: [[1, 2], [3, 4]], ai: false })
    // fără creatLa = prima trimitere chiar acum; momentele nevalide = null (pragul „încă în drum” se socotește de la trimis_la)
    expect(X({ creatLa: undefined })).toMatchObject({ creat_la: '2026-12-02T10:05:00Z', trimis_la: '2026-12-02T10:05:00Z' })
    expect(X({ trimisLa: 'ieri' })).toBeNull()
    expect(X({ creatLa: '' })).toBeNull()
    expect(X({ cheie: 'x' })).toBeNull()
    expect(X({ tronsonId: 51 })).toBeNull()                        // calea e în tronsonul 50
    expect(X({ sha: 'x' })).toBeNull()
    expect(X({ path: '1/50/x.pdf' })).toBeNull()
    expect(X({ ai: 'da' })).toBeNull()
    for (const p of [[], [[2, 3]], [[1, 2], [4, 5]], [[1, 0]], [[1, 2, 3]], [['1', 2]], 'x']) expect(X({ parti: p }), JSON.stringify(p)).toBeNull()
  })
  it('o intrare pe CHEIE, prefix propriu (nu e salvare restantă), scrisă și recitită; ștergerea scoate doar cheia ei; stocarea ruptă = false', () => {
    const s = stocare()
    expect(scrieCerereTrimisa(s, X())).toBe(true)
    expect(scrieCerereTrimisa(s, X({ cheie: K2, creatLa: '2026-12-02T11:00:00Z' }))).toBe(true)
    expect([...s._m.keys()].sort()).toEqual([PREFIX_CERERE_IMPARTIRE + K, PREFIX_CERERE_IMPARTIRE + K2])
    expect(PREFIX_CERERE_IMPARTIRE.startsWith(PREFIX_RESTANTA_IMPARTIRE)).toBe(false)
    expect(restanteImpartire(s, { proiectId: 1, tronsonId: 50, sha: SHA })).toMatchObject({ intrari: [], invalide: 0 })
    expect(cereriTrimise(s, { proiectId: 1, tronsonId: 50, sha: SHA }).intrari.map(x => x.cheie)).toEqual([K2, K])
    expect(stergeCerereTrimisa(s, K2)).toBe(true)
    expect(cereriTrimise(s, { proiectId: 1, tronsonId: 50, sha: SHA }).intrari.map(x => x.cheie)).toEqual([K])
    expect(scrieCerereTrimisa(stocare({}, { rupta: true }), X())).toBe(false)
    expect(scrieCerereTrimisa(null, X())).toBe(false)
    expect(scrieCerereTrimisa(s, { ...X(), faza: 'gata' })).toBe(false)
  })
  it('căutarea: doar același proiect + tronson + amprentă; intrările stricate se numără (L12); stocarea care aruncă = eroare (L18)', () => {
    const s = stocare({ [PREFIX_CERERE_IMPARTIRE + K]: JSON.stringify(X()), [PREFIX_CERERE_IMPARTIRE + K2]: '{stricat',
      [PREFIX_CERERE_IMPARTIRE + 'alta']: JSON.stringify(X()), [PREFIX_RESTANTA_IMPARTIRE + K]: '{}' })
    expect(cereriTrimise(s, { proiectId: 1, tronsonId: 50, sha: SHA })).toMatchObject({ intrari: [expect.objectContaining({ cheie: K })], invalide: 2, eroare: null })
    expect(cereriTrimise(s, { proiectId: 1, tronsonId: 50, sha: 'b'.repeat(64) }).intrari).toEqual([])
    expect(cereriTrimise(s, { proiectId: 1, tronsonId: 51, sha: SHA }).intrari).toEqual([])
    expect(cereriTrimise({ get length() { throw new Error('SecurityError') } }, { proiectId: 1, tronsonId: 50, sha: SHA })).toMatchObject({ intrari: [], eroare: 'SecurityError' })
  })
  it('r7 P1-2: intrările nerecunoscute (formă veche v:1, JSON rupt, cheie ≠ nume) se întorc pe NUME în `necunoscute`, oricare ar fi PDF-ul; doar prefixele împărțirii', () => {
    const v1 = { ...X(), v: 1 }
    const s = stocare({ [PREFIX_CERERE_IMPARTIRE + K]: JSON.stringify(v1), [PREFIX_CERERE_IMPARTIRE + K2]: '{stricat',
      [PREFIX_CERERE_IMPARTIRE + 'alta']: JSON.stringify(X()), [PREFIX_RESTANTA_IMPARTIRE + 'z']: '{}', 'izoNdtCitire:x': '{}', 'izoNdtImpartire.proba': '1' })
    // aceeași listă pentru orice sursă: forma lor nu spune a cui sunt
    for (const sha of [SHA, 'b'.repeat(64)]) {
      const r = cereriTrimise(s, { proiectId: 1, tronsonId: 50, sha })
      expect(r.intrari).toEqual([])
      expect(r.necunoscute.sort()).toEqual([PREFIX_CERERE_IMPARTIRE + K, PREFIX_CERERE_IMPARTIRE + K2, PREFIX_CERERE_IMPARTIRE + 'alta'].sort())
      expect(r.invalide).toBe(3)
    }
    expect(restanteImpartire(s, { proiectId: 1, tronsonId: 50, sha: SHA }).necunoscute).toEqual([PREFIX_RESTANTA_IMPARTIRE + 'z'])
    expect(cereriTrimise(stocare({ [PREFIX_CERERE_IMPARTIRE + K]: JSON.stringify(X()) }), { proiectId: 1, tronsonId: 50, sha: SHA }).necunoscute).toEqual([])
    // ștergerea explicită: doar cheile cu prefixele împărțirii
    expect(stergeIntrareNecunoscuta(s, 'izoNdtCitire:x')).toBe(false)
    expect(s._m.has('izoNdtCitire:x')).toBe(true)
    expect(stergeIntrareNecunoscuta(s, 'izoNdtImpartire.proba')).toBe(false)
    expect(stergeIntrareNecunoscuta(s, PREFIX_CERERE_IMPARTIRE + K)).toBe(true)
    expect(stergeIntrareNecunoscuta(s, PREFIX_RESTANTA_IMPARTIRE + 'z')).toBe(true)
    expect(stergeIntrareNecunoscuta(null, PREFIX_CERERE_IMPARTIRE + K2)).toBe(false)
    expect([...s._m.keys()].sort()).toEqual([PREFIX_CERERE_IMPARTIRE + K2, PREFIX_CERERE_IMPARTIRE + 'alta', 'izoNdtCitire:x', 'izoNdtImpartire.proba'].sort())
  })
  it('decizia după răspuns (r6): `ok` NU scoate intrarea; răspunsul „nimic consumat” cere verificarea rândului; fără AI pe cheie = iese', () => {
    const cer = { sha: SHA, cheie: K, atinsa: false, ai: true }
    const R = (status, eroare, extra = {}) => mapeazaRaspunsImparte({ error: { context: { status } }, corp: { success: false, eroare, ...extra } }, SURSA, K)
    const ok = mapeazaRaspunsImparte(OK([PROP({ intreg: true, fisier_path: SURSA, pagini: [1, 2, 3, 4] })]), SURSA, K)
    expect(ok.tip).toBe('ok')
    // răspuns cert „nimic consumat” de ACEASTĂ trimitere → se verifică rândul pe server (nu se șterge direct)
    expect(decizieCerereTrimisa(cer, R(429, 'plafon_depasit'))).toBe('verifica')
    expect(decizieCerereTrimisa(cer, R(409, 'alta_impartire_in_curs'))).toBe('verifica')
    expect(decizieCerereTrimisa(cer, R(409, 'impartire_esuata', { nimic_consumat: true }))).toBe('verifica')
    expect(decizieCerereTrimisa(cer, R(503, 'stocare_indisponibila'))).toBe('verifica')                    // cheie neatinsă, înaintea cererii
    // r5 P1-2: succesul afișat NU scoate intrarea (iese la înregistrare / renunțare)
    expect(decizieCerereTrimisa(cer, ok)).toBe('pastreaza')
    expect(decizieCerereTrimisa({ ...cer, atinsa: true }, ok)).toBe('pastreaza')
    // nicio trimitere pe cheie n-a cerut AI → pe ea nu se poate plăti nimic
    expect(decizieCerereTrimisa({ ...cer, ai: false }, ok)).toBe('sterge')
    expect(decizieCerereTrimisa({ ...cer, ai: false }, mapeazaRaspunsImparte({ error: { name: 'FunctionsFetchError', message: 'x' } }, SURSA, K))).toBe('sterge')
    // necert: rămâne
    expect(decizieCerereTrimisa({ ...cer, atinsa: true }, R(503, 'stocare_indisponibila'))).toBe('pastreaza')
    for (const [st, c, x] of [[409, 'impartire_in_curs'], [409, 'impartire_necunoscuta'], [409, 'impartire_esuata', { nimic_consumat: false }], [502, 'apel_ai_esuat'], [504, 'termen_depasit']]) {
      expect(decizieCerereTrimisa(cer, R(st, c, x)), c).toBe('pastreaza')
    }
    expect(decizieCerereTrimisa(cer, mapeazaRaspunsImparte({ error: { name: 'FunctionsFetchError', message: 'Failed to fetch' } }, SURSA, K))).toBe('pastreaza')
    expect(decizieCerereTrimisa(cer, mapeazaRaspunsImparte({ data: { success: true }, error: null }, SURSA, K))).toBe('pastreaza')   // formă greșită
    expect(decizieCerereTrimisa(null, ok)).toBe('pastreaza')
  })
  it('după verificare: eșuat = iese; absent iese DOAR la prima trimitere (altă trimitere a cheii poate fi în drum); necitit / rezervat / gata = rămâne', () => {
    expect(dupaVerificare('esuat')).toBe('sterge')
    expect(dupaVerificare('absent', { primaTrimitere: true })).toBe('sterge')
    expect(dupaVerificare('absent', { primaTrimitere: false })).toBe('pastreaza')
    expect(dupaVerificare('absent')).toBe('pastreaza')
    for (const s of ['rezervat', 'gata', undefined, null, 'altceva']) expect(dupaVerificare(s, { primaTrimitere: true }), String(s)).toBe('pastreaza')
  })
})

// ── r6: reconcilierea GRATUITĂ din sud_impartiri (fără funcția edge) ──────────────
describe('reconcilierea din sud_impartiri (review PR #1255 r5 → r6)', () => {
  const K = '1d2e3f40-5a6b-4c7d-8e9f-0a1b2c3d4e5f', K2 = '2e3f4051-6b7c-4d8e-9fa0-1b2c3d4e5f60', SHA = 'a'.repeat(64)
  const ACUM = Date.parse('2026-12-02T12:00:00Z')
  const min = m => new Date(ACUM - m * 60000).toISOString()
  const I = (o = {}) => cerereTrimisa({ cheie: K, proiectId: 1, tronsonId: 50, sha: SHA, path: SURSA, ai: true, creatLa: min(30), trimisLa: min(1), ...o })
  // rândul exact ca în 20270128a (coloanele COLOANE_IMPARTIRI)
  const RAND = (o = {}) => ({ cheie_idempotenta: K, proiect_id: 1, tronson_id: 50, fisier_path: SURSA, fisier_sha256: SHA, stare: 'gata', eroare_cod: null,
    cost_cunoscut: true, creat_la: min(2), incheiat_la: min(1), ...o })

  it('coloanele citite sunt cele ale tabelului din migrare (fără `rezultat`, jsonb mare)', () => {
    const sql = readFileSync(new URL('../supabase/migrations/20270128a_izometrie_ndt_impartiri.sql', import.meta.url), 'utf8')
    const tabel = /CREATE TABLE public\.sud_impartiri \(([\s\S]*?)\n\);/.exec(sql)[1]
    const coloane = [...tabel.matchAll(/^\s+([a-z0-9_]+) (?:bigint|uuid|text|integer|jsonb|numeric|boolean|timestamptz)/gm)].map(m => m[1])
    const citite = COLOANE_IMPARTIRI.split(',').map(s => s.trim())
    expect(citite.every(c => coloane.includes(c)), citite.filter(c => !coloane.includes(c)).join(',')).toBe(true)
    expect(citite).not.toContain('rezultat')
    // politica de citire a clienților = dreptul buletinelor pe proiect (RLS), deci SELECT-ul ecranului nu costă și nu ocolește dreptul
    expect(sql).toMatch(/CREATE POLICY sud_impartiri_citire ON public\.sud_impartiri FOR SELECT TO authenticated\s+USING \(\(SELECT public\.fn_sud_drept_buletine\(proiect_id\)\)\);/)
  })

  it('stările: rând → starea lui; lipsă → absent; eroarea de citire = eroare (L18), nu absent', () => {
    const s = stariImpartiri({ data: [RAND()], error: null }, [I(), I({ cheie: K2 })])
    expect(s.eroare).toBeNull()
    expect(s.stari.get(K)).toMatchObject({ stare: 'gata' })
    expect(s.stari.get(K2)).toEqual({ stare: 'absent', rand: null })
    expect(stariImpartiri({ data: null, error: { message: 'Failed to fetch' } }, [I()])).toEqual({ eroare: 'Failed to fetch', stari: null })
    expect(stariImpartiri({ data: null, error: { code: '42P01' } }, [I()]).eroare).toBe('42P01')
    expect(stariImpartiri({ data: null, error: null }, [I()]).eroare).toMatch(/forma/)
    // cheia întoarsă cu majuscule (uuid) se potrivește
    expect(stariImpartiri({ data: [RAND({ cheie_idempotenta: K.toUpperCase() })], error: null }, [I()]).stari.get(K).stare).toBe('gata')
  })

  it('rândul altei cereri (cale / amprentă / proiect / tronson), altă stare, fără creat_la, dublat sau necerut = eroare, nu folosit parțial (L12)', () => {
    for (const [nume, r] of [['cale', RAND({ fisier_path: '1/50/9b2d3c4e-5f60-4718-8a9b-0c1d2e3f4a5b.pdf' })], ['amprenta', RAND({ fisier_sha256: 'b'.repeat(64) })],
      ['proiect', RAND({ proiect_id: 2 })], ['tronson', RAND({ tronson_id: 51 })], ['stare', RAND({ stare: 'anulat' })], ['creat_la', RAND({ creat_la: null })],
      ['necerut', RAND({ cheie_idempotenta: K2 })], ['nu e obiect', 'x']]) {
      expect(stariImpartiri({ data: [r], error: null }, [I()]).eroare, nume).toBeTruthy()
    }
    expect(stariImpartiri({ data: [RAND(), RAND()], error: null }, [I()]).eroare).toBeTruthy()
  })

  it('decizia de reconciliere: rezervat proaspăt > gata > rezervat vechi > absent > eșuat; intrările fără AI și fără rând nu contează', () => {
    const st = (...p) => new Map(p)
    const a = I(), b = I({ cheie: K2 })
    const D = (stari, intr = [a, b]) => decizieReconciliere(intr, stari, { acum: ACUM })
    expect(D(st([K, { stare: 'gata', rand: RAND() }], [K2, { stare: 'rezervat', rand: RAND({ cheie_idempotenta: K2, stare: 'rezervat', creat_la: min(2) }) }]))).toMatchObject({ tip: 'in_lucru', intrare: b })
    expect(D(st([K, { stare: 'gata', rand: RAND() }], [K2, { stare: 'rezervat', rand: RAND({ stare: 'rezervat', creat_la: min(11) }) }]))).toMatchObject({ tip: 'gata', intrare: a })
    expect(D(st([K, { stare: 'esuat', rand: RAND({ stare: 'esuat' }) }], [K2, { stare: 'rezervat', rand: RAND({ stare: 'rezervat', creat_la: min(11) }) }]))).toMatchObject({ tip: 'necunoscuta', intrare: b })
    expect(D(st([K, { stare: 'esuat', rand: RAND({ stare: 'esuat' }) }], [K2, { stare: 'absent', rand: null }]))).toMatchObject({ tip: 'absent', intrare: b })
    expect(D(st([K, { stare: 'esuat', rand: RAND({ stare: 'esuat' }) }], [K2, { stare: 'esuat', rand: RAND({ stare: 'esuat' }) }]))).toMatchObject({ tip: 'esuat', intrare: a })
    // un creat_la de neînțeles = tratat ca proaspăt (în lucru), nu ca vechi
    expect(D(st([K, { stare: 'rezervat', rand: { creat_la: 'x' } }]), [a])).toMatchObject({ tip: 'in_lucru' })
    // fără AI pe cheie și fără rând: nimic de reconciliat
    expect(D(st([K, { stare: 'absent', rand: null }]), [I({ ai: false })])).toBeNull()
    expect(D(new Map(), [a])).toBeNull()
  })

  it('„împărțire nouă”: eșuat / absent cert ies; gata și rezervat vechi doar cu renunțarea omului; rezervat proaspăt / absent recent / în drum / necitit NU', () => {
    const S = (stare, o = {}) => ({ stare, rand: stare === 'absent' ? null : RAND({ stare, ...o }) })
    const Z = (x, s, o = {}) => stergereLaImpartireNoua(x, s, { acum: ACUM, ...o })
    expect(Z(I(), S('esuat'))).toBe('sterge')
    expect(Z(I(), S('gata'))).toBe('confirma_gata')
    expect(Z(I(), S('rezervat', { creat_la: min(9) }))).toBe('in_lucru')
    expect(Z(I(), S('rezervat', { creat_la: min(11) }))).toBe('confirma_necunoscuta')
    expect(Z(I({ trimisLa: min(1) }), S('absent'))).toBe('poate_in_drum')            // ultima trimitere acum un minut: poate încă rezerva
    expect(Z(I({ trimisLa: min(6) }), S('absent'))).toBe('sterge')                    // > 5 minute: nicio trimitere nu mai poate crea rândul
    expect(Z(I({ trimisLa: min(6) }), S('absent'), { inDrum: true })).toBe('poate_in_drum')
    expect(Z(I({ ai: false }), S('absent'))).toBe('sterge')                           // fără AI: nimic de plătit
    expect(Z(I({ ai: false }), S('absent'), { inDrum: true })).toBe('poate_in_drum')
    expect(Z({ ...I(), trimis_la: null }, S('absent'))).toBe('poate_in_drum')         // moment necunoscut = recent
    expect(Z(I(), undefined)).toBe('poate_in_drum')                                     // starea necitită (L18)
    expect(PRAG_IN_DRUM_MS).toBe(5 * 60 * 1000)
    expect(PRAG_IN_LUCRU_MS).toBe(10 * 60 * 1000)
  })
})

describe('garda metodă ↔ număr', () => {
  it('cazul real (Lot 2): în antet e PM 331, omul a scris PA-UT 331 → blocaj cu explicație', () => {
    const g = gardaAntet({ metoda: 'PA-UT', numar: '331', data: '2026-11-12' }, PROP({ metoda_citita: 'PM' }))
    expect(g.nivel).toBe('blocaj')
    expect(g.mesaje[0]).toBe('În antet e PM 331, ai scris PA-UT 331.')
  })
  it('numerele inversate (PA-UT 332 în loc de 331) → blocaj; zerourile din față și spațiile nu contează', () => {
    expect(gardaAntet({ metoda: 'PA-UT', numar: '332' }, PROP()).nivel).toBe('blocaj')
    expect(gardaAntet({ metoda: 'PA-UT', numar: ' 0331 ', data: '12.11.2026' }, PROP()).nivel).toBe('ok')
  })
  it('antet necitit / lipsă / funcție picată = avertisment, nu blocaj; citit parțial = avertisment pe ce lipsește', () => {
    expect(gardaAntet({ metoda: 'PM', numar: '1' }, null).nivel).toBe('avertisment')
    expect(gardaAntet({ metoda: 'PM', numar: '1' }, PROP({ incredere: 'necitit', metoda_citita: null, numar_citit: null })).nivel).toBe('avertisment')
    const g = gardaAntet({ metoda: 'PM', numar: '331' }, PROP({ metoda_citita: null }))
    expect(g.nivel).toBe('avertisment'); expect(g.mesaje.join(' ')).toContain('Metoda nu s-a putut citi')
    // numărul citit diferă chiar dacă metoda lipsește = blocaj
    expect(gardaAntet({ metoda: 'PM', numar: '330' }, PROP({ metoda_citita: null })).nivel).toBe('blocaj')
  })
  it('r1 P1: PDF-ul se contrazice (raport PM 331 + anexă 332) → BLOCAJ cu motivul explicit, chiar dacă omul scrie exact ce s-a citit', () => {
    const p = PROP({ metoda_citita: 'PM', numar_citit: '332', incredere: 'scazuta', motive: ['numar_raport_diferit_de_anexa'] })
    const g = gardaAntet({ metoda: 'PM', numar: '332', data: '12.11.2026' }, p)
    expect(g.nivel).toBe('blocaj')
    expect(g.mesaje[0]).toBe('PDF-ul se contrazice: numărul de pe raport diferă de cel de pe anexă (antet: PM 332). Verifică pe PDF care e corect.')
    // fiecare motiv blocant blochează și fără „scazuta”; contradicția primează și când antetul pare necitit
    for (const m of MOTIVE_BLOCANTE) expect(gardaAntet({ metoda: 'PM', numar: '332' }, PROP({ motive: [m] })).nivel, m).toBe('blocaj')
    expect(gardaAntet({ metoda: 'PM', numar: '1' }, PROP({ incredere: 'scazuta', metoda_citita: null, numar_citit: null, motive: ['numar_contradictoriu'] })).nivel).toBe('blocaj')
    // CTC (fără deblocare) nu trece; MP cu motiv da
    expect(poateInregistra(g, { poateDebloca: false, deblocat: true, motiv: 'x'.repeat(10) }).ok).toBe(false)
    expect(poateInregistra(g, { poateDebloca: true, deblocat: true, motiv: 'anexa 332 verificată' }).ok).toBe(true)
  })
  it('numărul raportului necitit = avertisment explicit (neverificat față de anexă), nu „ok”', () => {
    const g = gardaAntet({ metoda: 'PA-UT', numar: '331', data: '12.11.2026' }, PROP({ motive: ['numar_raport_necitit'] }))
    expect(g.nivel).toBe('avertisment')
    expect(g.mesaje.join(' ')).toContain('raportul și anexa au același număr')
  })
  it('încrederea „scazuta” e acceptată în propuneri; altă valoare nu', () => {
    expect(mapeazaRaspunsImparte(OK([PROP({ fisier_path: SURSA, pagini: [1, 2, 3, 4], intreg: true, incredere: 'scazuta', motive: ['numar_raport_diferit_de_anexa'] })]), SURSA).tip).toBe('ok')
    expect(mapeazaRaspunsImparte(OK([PROP({ fisier_path: SURSA, pagini: [1, 2, 3, 4], intreg: true, incredere: 'mare' })]), SURSA).tip).toBe('invalid')
  })
  it('data diferită = avertisment (nu blocaj); citirea AI egală = ok cu nota de verificare', () => {
    const g = gardaAntet({ metoda: 'PA-UT', numar: '331', data: '13.11.2026' }, PROP())
    expect(g.nivel).toBe('avertisment'); expect(g.mesaje[0]).toContain('12.11.2026')
    const a = gardaAntet({ metoda: 'PA-UT', numar: '331', data: '12.11.2026' }, PROP({ incredere: 'ai' }))
    expect(a.nivel).toBe('ok'); expect(a.mesaje[0]).toContain('AI')
  })
  it('deblocarea: doar MP / owner, cu bifă și motiv (3–500); avertismentul cere bifa „am verificat”', () => {
    const b = { nivel: 'blocaj', mesaje: ['x'] }, a = { nivel: 'avertisment', mesaje: ['y'] }
    expect(poateInregistra(b, { poateDebloca: false, deblocat: true, motiv: 'alt laborator' }).ok).toBe(false)
    expect(poateInregistra(b, { poateDebloca: true, deblocat: false, motiv: 'alt laborator' }).ok).toBe(false)
    expect(poateInregistra(b, { poateDebloca: true, deblocat: true, motiv: ' a ' }).ok).toBe(false)
    expect(poateInregistra(b, { poateDebloca: true, deblocat: true, motiv: 'x'.repeat(501) }).ok).toBe(false)
    expect(poateInregistra(b, { poateDebloca: true, deblocat: true, motiv: 'buletin refăcut de laborator' }).ok).toBe(true)
    expect(poateInregistra(a, {}).ok).toBe(false)
    expect(poateInregistra(a, { verificat: true }).ok).toBe(true)
    expect(poateInregistra({ nivel: 'ok', mesaje: [] }, {}).ok).toBe(true)
    expect(poateInregistra(null, {}).ok).toBe(false)
  })
})

describe('urma gărzii în p_citiri (fără migrare)', () => {
  it('formatul propriu; deblocarea cu motiv; partea împărțită cu amprenta sursei; nu e confundat cu citirea locală a importului', () => {
    const c = citiriGarda({ propunere: PROP(), garda: { nivel: 'blocaj', mesaje: ['m'] }, valori: { metoda: 'PM', numar: '331', data: '2026-11-12' },
      deblocare: { bifat: true, motiv: ' refăcut ' }, sursa: { sha256: 'a'.repeat(64), nume: 'dosar.pdf' }, citire: 'text' })
    expect(c).toMatchObject({ format: FORMAT_GARDA, versiune: 1, introdus: { metoda: 'PM', numar: '331' }, garda: { nivel: 'blocaj', deblocata: true, motiv_deblocare: 'refăcut' },
      antet_citit: { metoda: 'PA-UT', numar: '331', sursa_citirii: 'text' }, impartire: { sursa_sha256: 'a'.repeat(64), pagini: [1, 2] } })
    expect(citireLocalaDinServer(c)).toBeNull()
    expect(citiriGarda({ garda: null })).toBeNull()
    expect(citiriGarda({ propunere: PROP({ intreg: true }), garda: { nivel: 'ok', mesaje: [] }, valori: {}, sursa: { sha256: 'a'.repeat(64) } }).impartire).toBeNull()
    expect(JSON.stringify(c).length).toBeLessThan(2000)
  })
})

describe('granițele scrise de om', () => {
  it('„1-3, 4-6” / „1-2;3” / pagină unică; goluri, suprapuneri, acoperire incompletă = eroare explicită', () => {
    expect(parseazaParti('1-3, 4-6', 6)).toEqual({ parti: [[1, 3], [4, 6]] })
    expect(parseazaParti('1 - 2; 3', 3)).toEqual({ parti: [[1, 2], [3, 3]] })
    expect(parseazaParti('1-3, 5-6', 6).eroare).toContain('consecutive')
    expect(parseazaParti('1-3, 3-6', 6).eroare).toContain('consecutive')
    expect(parseazaParti('1-3', 6).eroare).toContain('toate cele 6')
    expect(parseazaParti('1-3, x', 6).eroare).toContain('„x”')
    expect(parseazaParti('', 6).eroare).toBeTruthy()
    expect(parseazaParti('1-3, 4-9').parti).toEqual([[1, 3], [4, 9]])   // fără numărul paginilor, edge-ul verifică acoperirea
  })
})

describe('precompletarea și numele părții', () => {
  it('valorile citite intră în formular (data în ZZ.LL.AAAA); numele părții are paginile și ≤ 300 de caractere', () => {
    expect(valoriDinPropunere(PROP())).toEqual({ metoda: 'PA-UT', numar: '331', data: '12.11.2026', firma: '', forteazaMotiv: '' })
    expect(valoriDinPropunere(PROP({ metoda_citita: null, numar_citit: null, data_citita: null }))).toMatchObject({ metoda: '', numar: '', data: '' })
    expect(numeParte('PAUT 331 si MT 332.pdf', [3, 4])).toBe('PAUT 331 si MT 332 - pag 3-4.pdf')
    expect(numeParte('a.pdf', [5])).toBe('a - pag 5.pdf')
    expect(numeParte('x'.repeat(299) + '.pdf', [1, 2])).toBe('buletin - pag 1-2.pdf')
  })
})
