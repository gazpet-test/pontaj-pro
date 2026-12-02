// Logica împărțirii + a gărzii „metodă ↔ număr” (fără React). Așteptările sunt scrise de mână din regula lui Răzvan (02.12.2026):
// metoda / numărul diferite de antet = blocaj (deblocare doar MP / owner, cu motiv); antet necitit = avertisment. Date inventate.
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import {
  ERORI_FARA_CONSUM, FORMAT_GARDA, citiriGarda, gardaAntet, mapeazaRaspunsImparte, numeParte, parseazaParti, poateInregistra, valideazaPropuneri, valoriDinPropunere,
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

describe('erorile edge-ului → mesaj + soarta cheii (L05)', () => {
  const ERR = (status, eroare, mesaj = 'm') => ({ error: { name: 'FunctionsHttpError', context: { status } }, corp: { success: false, eroare, mesaj } })
  it('nimic consumat sigur (plafon, drept, fișier, numărare) = cheie nouă; în curs / termen / rețea = aceeași cheie', () => {
    expect(mapeazaRaspunsImparte(ERR(429, 'plafon_depasit'), SURSA)).toMatchObject({ tip: 'plafon', cheieNoua: true })
    expect(mapeazaRaspunsImparte(ERR(403, 'fara_drept'), SURSA)).toMatchObject({ tip: 'drept', cheieNoua: true })
    expect(mapeazaRaspunsImparte(ERR(503, 'drept_indisponibil'), SURSA)).toMatchObject({ tip: 'eroare', cheieNoua: true })
    expect(mapeazaRaspunsImparte(ERR(409, 'impartire_in_curs'), SURSA)).toMatchObject({ tip: 'in_curs', cheieNoua: false })
    expect(mapeazaRaspunsImparte(ERR(504, 'termen_depasit'), SURSA)).toMatchObject({ tip: 'eroare', cheieNoua: false })
    expect(mapeazaRaspunsImparte(ERR(422, 'raspuns_ai_invalid'), SURSA)).toMatchObject({ tip: 'eroare', cheieNoua: false })
    expect(mapeazaRaspunsImparte({ error: { name: 'FunctionsFetchError', message: 'Failed to fetch' } }, SURSA)).toMatchObject({ tip: 'necunoscut', cheieNoua: false })
    expect(mapeazaRaspunsImparte({ error: { name: 'FunctionsHttpError', context: { status: 502 } } }, SURSA)).toMatchObject({ tip: 'necunoscut', cheieNoua: false })
  })
  it('404 fără corpul nostru = funcție nepublicată (încărcarea de până acum); 404 cu cod = eroarea codului', () => {
    expect(mapeazaRaspunsImparte({ error: { name: 'FunctionsHttpError', context: { status: 404 } } }, SURSA).tip).toBe('nepublicat')
    expect(mapeazaRaspunsImparte(ERR(404, 'fisier_inaccesibil'), SURSA)).toMatchObject({ tip: 'eroare', cheieNoua: true })
  })
  it('lista „fără consum” nu conține erorile de după pornirea apelului plătit', () => {
    for (const c of ['termen_depasit', 'apel_ai_esuat', 'raspuns_ai_incomplet', 'raspuns_ai_invalid', 'refuz_ai', 'decontare_indisponibila', 'impartire_in_curs', 'urcare_neconfirmata', 'serviciu_indisponibil']) {
      expect(ERORI_FARA_CONSUM.has(c), c).toBe(false)
    }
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
