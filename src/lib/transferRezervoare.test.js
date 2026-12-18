// Testele logicii pure a transferului între rezervoare (src/lib/transferRezervoare.js). Valorile așteptate sunt scrise de mână (L25), nu calculate cu codul testat.
import { describe, it, expect } from 'vitest'
import * as T from './transferRezervoare.js'

const AZI = '2026-12-18'
const R = [
  { id: 1, nume: 'Gazpet - Oscar 1', tip: 'rezervor_propriu', activ: true, stoc_curent_litri: 5000, capacitate_litri: 10000 },
  { id: 2, nume: 'Gazpet - Oscar 2', tip: 'rezervor_propriu', activ: true, stoc_curent_litri: -46225, capacitate_litri: 10000 },
  { id: 3, nume: 'Rezervor necunoscut', tip: 'rezervor_propriu', activ: true, stoc_curent_litri: null, capacitate_litri: 5000 },
  { id: 4, nume: 'Inactiv', tip: 'rezervor_propriu', activ: false, stoc_curent_litri: 100, capacitate_litri: 5000 },
  { id: 5, nume: 'Rompetrol', tip: 'statie_externa', activ: true, stoc_curent_litri: 0, capacitate_litri: null },
  { id: 6, nume: 'Mic', tip: 'rezervor_propriu', activ: true, stoc_curent_litri: '900.00', capacitate_litri: '1000.00' },
]
const f = o => ({ sursa: '1', destinatie: '2', litri: '300', data: AZI, observatii: '', motiv: '', ...o })

describe('stocul: NULL = necunoscut, nu 0 (L18)', () => {
  it('stocSutimi', () => {
    expect(T.stocSutimi({ stoc_curent_litri: null })).toBe(null)
    expect(T.stocSutimi({ stoc_curent_litri: undefined })).toBe(null)
    expect(T.stocSutimi({ stoc_curent_litri: '' })).toBe(null)
    expect(T.stocSutimi({ stoc_curent_litri: 0 })).toBe(0)
    expect(T.stocSutimi({ stoc_curent_litri: '1200.50' })).toBe(120050)
    expect(T.stocSutimi({ stoc_curent_litri: -46225 })).toBe(-4622500)
    expect(T.stocSutimi(undefined)).toBe(null)
  })
  it('rezervoarele eligibile = proprii și active (ca RPC-ul), după nume', () => {
    expect(T.rezervoareEligibile(R).map(r => r.id)).toEqual([1, 2, 6, 3])
    expect(T.rezervoareEligibile(null)).toEqual([])
  })
})

describe('valideazaTransfer', () => {
  it('caz normal: fără erori, stocurile estimate', () => {
    const v = T.valideazaTransfer(f({ litri: '300.5' }), R, AZI)
    expect(v.ok).toBe(true)
    expect(v.erori).toEqual([])
    expect(v.stocSursaDupa).toBe(4699.5)
    expect(v.stocDestDupa).toBe(-45924.5)
    expect(v.necesitaMotiv).toBe(false)
    expect(v.depasesteCapacitate).toBe(false)
  })
  it('sursa = destinația / lipsă', () => {
    expect(T.valideazaTransfer(f({ destinatie: '1' }), R, AZI).erori).toContain(T.MESAJ_COD.ACELASI_REZERVOR)
    expect(T.valideazaTransfer(f({ sursa: '' }), R, AZI).erori).toContain(T.MESAJ_COD.REZERVOR_LIPSA)
    expect(T.valideazaTransfer(f({ destinatie: '99' }), R, AZI).erori).toContain(T.MESAJ_COD.REZERVOR_LIPSA)
  })
  it('cantitatea: pozitivă, cel mult 2 zecimale, cel mult 200.000; câmpul type=number dă punct zecimal', () => {
    for (const bun of ['1', '0.01', '1500.5', '1500.25', '200000']) expect(T.valideazaTransfer(f({ litri: bun, sursa: '1', destinatie: '6' }), R, AZI).erori, bun).not.toContain(T.MESAJ_COD.CANTITATE_INVALIDA)
    for (const rau of ['', '0', '-5', '1.234', '200000.01', 'abc', '1,5', '1e3', ' ']) expect(T.valideazaTransfer(f({ litri: rau }), R, AZI).erori, rau).toContain(T.MESAJ_COD.CANTITATE_INVALIDA)
  })
  it('data: între 2020-01-01 și azi (România), dată reală', () => {
    expect(T.valideazaTransfer(f({ data: AZI }), R, AZI).ok).toBe(true)
    expect(T.valideazaTransfer(f({ data: '2020-01-01' }), R, AZI).ok).toBe(true)
    for (const rau of ['2026-12-19', '2019-12-31', '2026-02-30', '', '18.12.2026']) expect(T.valideazaTransfer(f({ data: rau }), R, AZI).erori, rau).toContain(T.MESAJ_COD.DATA_INVALIDA)
    expect(T.valideazaTransfer(f(), R, undefined).erori).toContain(T.MESAJ_COD.DATA_INVALIDA)
  })
  it('stoc insuficient: cere motiv (min 3 caractere, spațiile nu contează)', () => {
    const fara = T.valideazaTransfer(f({ sursa: '2', destinatie: '1', litri: '10' }), R, AZI)
    expect(fara.ok).toBe(false)
    expect(fara.necesitaMotiv).toBe(true)
    expect(fara.stocInsuficient).toBe(true)
    expect(fara.erori).toContain(T.MESAJ_COD.STOC_INSUFICIENT)
    expect(T.valideazaTransfer(f({ sursa: '2', destinatie: '1', litri: '10', motiv: '   ' }), R, AZI).erori).toContain(T.MESAJ_COD.STOC_INSUFICIENT)
    expect(T.valideazaTransfer(f({ sursa: '2', destinatie: '1', litri: '10', motiv: 'ab' }), R, AZI).erori).toContain(T.MESAJ_COD.MOTIV_STOC_INVALID)
    const cu = T.valideazaTransfer(f({ sursa: '2', destinatie: '1', litri: '10', motiv: '  stoc vechi  ' }), R, AZI)
    expect(cu.ok).toBe(true)
    expect(cu.stocSursaDupa).toBe(-46235)
    // exact stocul: nu cere motiv
    expect(T.valideazaTransfer(f({ litri: '5000' }), R, AZI).necesitaMotiv).toBe(false)
    expect(T.valideazaTransfer(f({ litri: '5000.01' }), R, AZI).necesitaMotiv).toBe(true)
  })
  it('stoc necunoscut: cere motiv; stocul rămâne necunoscut în estimare', () => {
    const v = T.valideazaTransfer(f({ sursa: '3', destinatie: '1', litri: '1' }), R, AZI)
    expect(v.necesitaMotiv).toBe(true)
    expect(v.stocNecunoscut).toBe(true)
    expect(v.erori).toContain(T.MESAJ_COD.STOC_NECUNOSCUT)
    const cu = T.valideazaTransfer(f({ sursa: '3', destinatie: '1', litri: '1', motiv: 'necitit' }), R, AZI)
    expect(cu.ok).toBe(true)
    expect(cu.stocSursaDupa).toBe(null)
    expect(cu.stocDestDupa).toBe(5001)
    const dest = T.valideazaTransfer(f({ sursa: '1', destinatie: '3', litri: '1' }), R, AZI)
    expect(dest.ok).toBe(true)
    expect(dest.stocDestDupa).toBe(null)
    expect(dest.avertismente.join(' ')).toMatch(/destinației nu e cunoscut/)
  })
  it('capacitatea: doar avertisment, nu eroare', () => {
    const v = T.valideazaTransfer(f({ sursa: '1', destinatie: '6', litri: '100.01' }), R, AZI)
    expect(v.ok).toBe(true)
    expect(v.depasesteCapacitate).toBe(true)
    expect(v.avertismente[0]).toMatch(/peste capacitatea de 1\.000 L/)
    expect(T.valideazaTransfer(f({ sursa: '1', destinatie: '6', litri: '100' }), R, AZI).depasesteCapacitate).toBe(false)
  })
  it('observațiile: cel mult 500 de caractere după curățare', () => {
    expect(T.valideazaTransfer(f({ observatii: 'x'.repeat(500) }), R, AZI).ok).toBe(true)
    expect(T.valideazaTransfer(f({ observatii: 'x'.repeat(501) }), R, AZI).erori).toContain(T.MESAJ_COD.OBSERVATII_INVALIDE)
    expect(T.valideazaTransfer(f({ observatii: '  ' + 'x'.repeat(500) + '\n' }), R, AZI).ok).toBe(true)
  })
})

describe('payloadTransfer + potrivesteRand (o singură construcție, L19)', () => {
  const K = '11111111-2222-4333-8444-555555555555', UID = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee'
  it('parametrii RPC-ului: numere, curățare ca în BD (spațiu / tab / CR / LF), gol = null', () => {
    expect(T.payloadTransfer(K, f({ litri: '1500.5', observatii: ' \t text \r\n', motiv: '  ' }))).toEqual({
      p_cheie: K, p_sursa: 1, p_destinatie: 2, p_cantitate: 1500.5, p_data: AZI, p_observatii: 'text', p_motiv_stoc: null })
    expect(T.payloadTransfer(K, f({ litri: '1.234' })).p_cantitate).toBe(null)
  })
  it('rândul de pe server = cererea (toate câmpurile + contul)', () => {
    const p = T.payloadTransfer(K, f({ litri: '300.5', observatii: 'pompa', motiv: '' }))
    const rand = { cheie: K, rezervor_sursa_id: 1, rezervor_destinatie_id: 2, cantitate_litri: 300.5, data_transfer: AZI, observatii: 'pompa', motiv_stoc: null, creat_de: UID }
    expect(T.potrivesteRand(rand, p, UID)).toBe(true)
    expect(T.potrivesteRand({ ...rand, cantitate_litri: '300.50' }, p, UID)).toBe(true)
    for (const [k, v] of [['cheie', 'alta'], ['rezervor_sursa_id', 6], ['rezervor_destinatie_id', 6], ['cantitate_litri', 300.51], ['data_transfer', '2026-12-17'],
      ['observatii', 'alta'], ['motiv_stoc', 'x'], ['creat_de', 'altcineva']]) expect(T.potrivesteRand({ ...rand, [k]: v }, p, UID), k).toBe(false)
    expect(T.potrivesteRand(null, p, UID)).toBe(false)
  })
})

describe('clasificaRaspuns (L05: doar 4xx fără 408 = refuz cert)', () => {
  const BUN = { ok: true, deja: false, id: 7, numar_aviz: 'TR-2026-0007' }
  it('succes = status 2xx + forma completă a contractului', () => {
    expect(T.clasificaRaspuns({ data: BUN, error: null, status: 200 })).toEqual({ tip: 'ok', rezultat: BUN })
    expect(T.clasificaRaspuns({ data: { ...BUN, numar_aviz: 'TR-2026-10000', deja: true }, error: null, status: 200 }).tip).toBe('ok')
  })
  it('răspuns incomplet sau cu status ne-2xx = necunoscut (r2: nu se șterge nimic, cheia rămâne)', () => {
    for (const data of [null, { ok: false }, { ok: true }, { ...BUN, id: undefined }, { ...BUN, id: '7' }, { ...BUN, deja: undefined }, { ...BUN, numar_aviz: 'TR-26-1' }, { ...BUN, numar_aviz: null }])
      expect(T.clasificaRaspuns({ data, error: null, status: 200 }).tip, JSON.stringify(data)).toBe('necunoscut')
    for (const status of [503, 0, 302, undefined]) expect(T.clasificaRaspuns({ data: BUN, error: null, status }).tip, String(status)).toBe('necunoscut')
  })
  it('refuzurile RPC-ului (PTxxx): codul = mesajul, textul = indiciul serverului, detaliul JSON', () => {
    const c = T.clasificaRaspuns({ data: null, status: 409, error: { code: 'PT409', message: 'STOC_INSUFICIENT', details: '{"rezervor": "Gazpet - Oscar 2", "stoc": -46225}', hint: 'Stocul e mai mic.' } })
    expect(c).toEqual({ tip: 'refuz', cod: 'STOC_INSUFICIENT', mesaj: 'Stocul e mai mic.', detaliu: { rezervor: 'Gazpet - Oscar 2', stoc: -46225 } })
    expect(T.clasificaRaspuns({ data: null, status: 400, error: { code: 'PT400', message: 'DATA_INVALIDA', details: null, hint: null } }).mesaj).toBe(T.MESAJ_COD.DATA_INVALIDA)
    expect(T.clasificaRaspuns({ data: null, status: 409, error: { code: 'PT409', message: 'X', details: 'nu e json' } }).detaliu).toBe(null)
    expect(T.clasificaRaspuns({ data: null, status: 409, error: { code: '23505', message: 'duplicate key' } })).toMatchObject({ tip: 'refuz', cod: '23505' })
  })
  it('dreptul: 42501 / 401 / 403', () => {
    expect(T.clasificaRaspuns({ status: 403, error: { code: '42501', message: 'fara drept' } }).tip).toBe('drept')
    expect(T.clasificaRaspuns({ status: 401, error: { code: 'PGRST301', message: 'JWT' } }).tip).toBe('drept')
  })
  it('rețea (status 0), 5xx, 408, PGRST cu 5xx, status lipsă = necunoscut', () => {
    for (const res of [{ status: 0, error: { message: 'TypeError: Failed to fetch' } }, { status: 500, error: { code: '55P03', message: 'lock' } },
      { status: 503, error: { code: 'PGRST003', message: 'timeout' } }, { status: 504, error: { message: 'gateway' } }, { status: 408, error: { message: 'timeout' } },
      { error: { code: 'PT409', message: 'X' } }]) expect(T.clasificaRaspuns(res).tip, JSON.stringify(res)).toBe('necunoscut')
  })
})

describe('registrul local al cererilor nelămurite', () => {
  const stocare = () => { const m = new Map(); return { get length() { return m.size }, key: i => [...m.keys()][i] ?? null, getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k), m } }
  const p = (k, extra = {}) => ({ p_cheie: k, p_sursa: 1, p_destinatie: 2, p_cantitate: 1, p_data: AZI, p_observatii: null, p_motiv_stoc: null, ...extra })
  it('scrie (cu recitire), citește doar contul curent, șterge pe cheie', () => {
    const s = stocare()
    T.scrieInZbor(s, p('k1'), 'u1')
    T.scrieInZbor(s, p('k2'), 'u2')
    s.setItem(T.PREFIX_REGISTRU + 'k3', '{stricat')
    s.setItem(T.PREFIX_REGISTRU + 'k4', JSON.stringify({ v: 1, uid: 'u1', payload: p('alta-cheie') }))   // cheia din nume ≠ cheia din conținut
    s.setItem('alt.prefix', 'x')
    expect(T.citesteInZbor(s, 'u1').map(x => x.payload.p_cheie)).toEqual(['k1'])
    expect(T.citesteInZbor(s, 'u2').map(x => x.payload.p_cheie)).toEqual(['k2'])
    T.stergeInZbor(s, 'k1')
    expect(T.citesteInZbor(s, 'u1')).toEqual([])
    expect(s.getItem('alt.prefix')).toBe('x')
  })
  it('marcajul „nelămurită”: pus, păstrat la rescriere (cererea modificată cu aceeași cheie), citit', () => {
    const s = stocare()
    T.scrieInZbor(s, p('k1'), 'u1')
    expect(T.intrare(s, 'k1').ambiguu).toBe(false)
    expect(T.marcheazaAmbiguu(s, 'k1')).toBe(true)
    expect(T.intrare(s, 'k1').ambiguu).toBe(true)
    T.scrieInZbor(s, p('k1', { p_cantitate: 2 }), 'u1')
    expect(T.intrare(s, 'k1')).toMatchObject({ ambiguu: true, payload: { p_cantitate: 2 } })
    expect(T.marcheazaAmbiguu(s, 'lipsa')).toBe(false)
    expect(T.intrare(s, 'lipsa')).toBe(null)
    const ro = stocare(); T.scrieInZbor(ro, p('k2'), 'u1'); ro.setItem = () => {}
    expect(T.marcheazaAmbiguu(ro, 'k2')).toBe(false)
  })
  it('formularul refăcut dintr-o cerere din registru', () => {
    expect(T.formDinPayload(p('k1', { p_cantitate: 300.5, p_observatii: 'pompa', p_motiv_stoc: null }))).toEqual({ sursa: '1', destinatie: '2', litri: '300.5', data: AZI, observatii: 'pompa', motiv: '' })
    expect(T.payloadTransfer('k1', T.formDinPayload(p('k1', { p_cantitate: 300.5, p_motiv_stoc: 'x y z' })))).toEqual(p('k1', { p_cantitate: 300.5, p_motiv_stoc: 'x y z' }))
  })
  it('stocarea care nu păstrează / lipsește = excepție (cererea nu se trimite)', () => {
    const s = stocare(); s.setItem = () => {}
    expect(() => T.scrieInZbor(s, p('k1'), 'u1')).toThrow(/nu a păstrat/)
    expect(() => T.scrieInZbor(null, p('k1'), 'u1')).toThrow(/nu e disponibilă/)
    const plin = stocare(); plin.setItem = () => { throw new Error('QuotaExceededError') }
    expect(() => T.scrieInZbor(plin, p('k1'), 'u1')).toThrow(/Quota/)
  })
})

describe('ordinea listei', () => {
  it('cele mai noi întâi (data, apoi id)', () => {
    expect(T.ordoneazaTransferuri([{ id: 1, data_transfer: '2026-12-01' }, { id: 3, data_transfer: '2026-11-01' }, { id: 2, data_transfer: '2026-12-01' }]).map(x => x.id)).toEqual([2, 1, 3])
  })
})
