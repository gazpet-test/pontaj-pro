// Logica de ecran a service-ului pe trepte (src/lib/mentenantaTrepte.js): gruparea listei, bifele, validarea, parametrii RPC-urilor,
// clasificarea răspunsului (L05) și registrul local al cererilor cu rezultat necunoscut. Așteptările sunt scrise de mână (L25).
import { describe, it, expect } from 'vitest'
import * as T from './mentenantaTrepte.js'

const PROP = { asignare_id: 7, asignare_versiune: 3, treapta_ore: 1500, eticheta_ore: 500,
  linii: [{ preset_id: 1, denumire: 'Ulei motor', motiv: 'treapta', cantitate: '25 L' }, { preset_id: 2, denumire: 'Filtru', motiv: 'treapta', cantitate: null },
    { preset_id: 9, denumire: 'Reductor', motiv: 'restanta', cantitate: null }] }
const memorie = () => { const m = new Map(); return { get length() { return m.size }, key: i => [...m.keys()][i] ?? null, getItem: k => m.has(k) ? m.get(k) : null,
  setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k) } }

describe('grupeazaStare', () => {
  it('de făcut (depășit înaintea lui aproape, apoi după orele rămase), ore necunoscute, la zi, fără bază; nivel necunoscut = separat, nu „la zi”', () => {
    const g = T.grupeazaStare([{ activ_id: 1, nivel: 'aproape', ore_ramase: 20 }, { activ_id: 2, nivel: 'depasit', ore_ramase: 5 }, { activ_id: 3, nivel: 'depasit', ore_ramase: -40 },
      { activ_id: 4, nivel: 'ok', ore_ramase: 300 }, { activ_id: 5, nivel: 'fara_baza', ore_ramase: null }, { activ_id: 6, nivel: 'fara_ore', ore_ramase: null }, { activ_id: 7, nivel: 'altceva' }])
    expect(g.deFacut.map(r => r.activ_id)).toEqual([3, 2, 1])
    expect(g.ok.map(r => r.activ_id)).toEqual([4])
    expect(g.faraBaza.map(r => r.activ_id)).toEqual([5])
    expect(g.faraOre.map(r => r.activ_id)).toEqual([6])
    expect(g.necunoscut.map(r => r.activ_id)).toEqual([7])
    expect(T.grupeazaStare(null).deFacut).toEqual([])
  })
})

describe('textTreapta', () => {
  it('nivelul și treapta', () => {
    expect(T.textTreapta(500, 500)).toBe('Service 500 h')
    expect(T.textTreapta(1000, 3000)).toBe('Service 1000 h (la 3000 h)')
    expect(T.textTreapta(null, 1500)).toBe('Service 1500 h')
    expect(T.textTreapta(null, null)).toBe('Service: restanțe')
  })
})

describe('bife, validare, parametri', () => {
  it('toate operațiile propuse pornesc BIFATE, cu cantitatea orientativă', () => {
    expect(T.bifeInitiale(PROP)).toEqual({ 1: { bifat: true, cantitate: '25 L' }, 2: { bifat: true, cantitate: '' }, 9: { bifat: true, cantitate: '' } })
  })
  it('validarea: ore întregi, data până azi, cel puțin o bifă; nebifatele de treaptă = restanțe noi (restanța veche nebifată nu e „nouă”)', () => {
    const bife = { 1: { bifat: true, cantitate: ' 24 L ' }, 2: { bifat: false, cantitate: '' }, 9: { bifat: false, cantitate: '' } }
    const v = T.valideazaService({ ore: '1480', data: '2026-12-18', bife }, PROP, '2026-12-18')
    expect(v.ok).toBe(true)
    expect(v.restanteNoi.map(l => l.preset_id)).toEqual([2])
    expect(v.nebifate.map(l => l.preset_id)).toEqual([2, 9])
    for (const ore of ['', '-1', '1480.5', '1.480', '1 480', '100000', 'abc']) expect(T.valideazaService({ ore, data: '2026-12-18', bife }, PROP, '2026-12-18').ok, ore).toBe(false)
    expect(T.valideazaService({ ore: '1480', data: '2026-12-19', bife }, PROP, '2026-12-18').erori).toContain(T.MESAJ_COD.DATA_INVALIDA)
    expect(T.valideazaService({ ore: '1480', data: '2019-12-31', bife }, PROP, '2026-12-18').erori).toContain(T.MESAJ_COD.DATA_INVALIDA)
    expect(T.valideazaService({ ore: '1480', data: '2026-12-18', bife: {} }, PROP, '2026-12-18').erori).toContain(T.MESAJ_COD.LINII_INVALIDE)
    expect(T.valideazaService({ ore: '1480', data: '2026-12-18', bife: { 1: { bifat: true, cantitate: 'x'.repeat(61) } } }, PROP, '2026-12-18').erori).toContain(T.MESAJ_COD.CANTITATE_INVALIDA)
  })
  it('parametrii finalizării: doar bifele dintre cele propuse (o bifă străină nu pleacă), textele curățate, treapta NULL la „doar restanțe”', () => {
    const bife = { 1: { bifat: true, cantitate: ' 24 L ' }, 2: { bifat: false }, 99: { bifat: true, cantitate: 'x' } }
    const p = T.payloadService('k1', '108', PROP, { ore: '1480', data: '2026-12-18', observatii: '  ok \n', bife })
    expect(p).toEqual({ p_cheie: 'k1', p_activ: 108, p_asignare_versiune: 3, p_treapta_ore: 1500, p_ore_contor: 1480, p_data: '2026-12-18',
      p_linii: [{ preset_id: 1, cantitate: '24 L' }], p_observatii: 'ok' })
    expect(T.payloadService('k1', 108, PROP, { ore: '1480', data: '2026-12-18', bife, doarRestante: true }).p_treapta_ore).toBeNull()
  })
  it('parametrii asignării: fără bază = bază și sursă NULL; rodajul doar când e bifat', () => {
    expect(T.payloadAsignare('101', { sablon: '4', baza: '1000', bazaSursa: ' fisa ', rodaj: true, rodajDeLa: '0' }, 2))
      .toEqual({ p_activ: 101, p_sablon: 4, p_baza: 1000, p_baza_sursa: 'fisa', p_rodaj_de_la_ore: 0, p_versiune: 2 })
    expect(T.payloadAsignare(101, { sablon: '4', faraBaza: true, baza: '1000', bazaSursa: 'x', rodaj: false, rodajDeLa: '7' }, null))
      .toEqual({ p_activ: 101, p_sablon: 4, p_baza: null, p_baza_sursa: null, p_rodaj_de_la_ore: null, p_versiune: null })
  })
})

describe('clasificaRaspuns (L05)', () => {
  const ok = { ok: true, deja: false, serviciu_id: 5, fisa_id: 9 }
  it('ok doar cu 2xx ȘI forma contractului', () => {
    expect(T.clasificaRaspuns({ data: ok, error: null, status: 200 }, T.serviciuValid).tip).toBe('ok')
    expect(T.clasificaRaspuns({ data: { ok: true }, error: null, status: 200 }, T.serviciuValid).tip).toBe('necunoscut')
    expect(T.clasificaRaspuns({ data: ok, error: null, status: 0 }, T.serviciuValid).tip).toBe('necunoscut')
  })
  it('5xx / 408 / rețea = necunoscut; 4xx PT = refuz cu codul; 42501 / 401 / 403 = drept', () => {
    expect(T.clasificaRaspuns({ error: { message: 'x' }, status: 503 }, T.serviciuValid).tip).toBe('necunoscut')
    expect(T.clasificaRaspuns({ error: { message: 'x' }, status: 408 }, T.serviciuValid).tip).toBe('necunoscut')
    expect(T.clasificaRaspuns({ error: { message: 'Failed to fetch' }, status: 0 }, T.serviciuValid).tip).toBe('necunoscut')
    const r = T.clasificaRaspuns({ error: { code: 'PT409', message: 'TREAPTA_SCHIMBATA', hint: '' }, status: 409 }, T.serviciuValid)
    expect(r).toEqual({ tip: 'refuz', cod: 'TREAPTA_SCHIMBATA', mesaj: T.MESAJ_COD.TREAPTA_SCHIMBATA })
    expect(T.clasificaRaspuns({ error: { code: 'PT409', message: 'ORE_REGRES', hint: 'Orele sunt mai mici (900 h)' }, status: 409 }, T.serviciuValid).mesaj).toBe('Orele sunt mai mici (900 h)')
    expect(T.clasificaRaspuns({ error: { code: '42501', message: 'fara drept' }, status: 403 }, T.serviciuValid).tip).toBe('drept')
  })
})

describe('r1 (Jakarinos): bife păstrate, lămurire în trei stări, citire completă, migrare lipsă ≠ acces', () => {
  it('bifeDupaPropunere: o operație debifată rămâne debifată și cantitatea editată rămâne; operația nouă pornește bifată; cea ieșită dispare', () => {
    const prev = { 1: { bifat: true, cantitate: '19 L' }, 2: { bifat: false, cantitate: '' }, 5: { bifat: true, cantitate: 'x' } }
    const prop = { linii: [{ preset_id: 1, cantitate: '20 L' }, { preset_id: 2, cantitate: null }, { preset_id: 3, cantitate: '1 buc' }] }
    expect(T.bifeDupaPropunere(prev, prop)).toEqual({ 1: { bifat: true, cantitate: '19 L' }, 2: { bifat: false, cantitate: '' }, 3: { bifat: true, cantitate: '1 buc' } })
    expect(T.bifeDupaPropunere(null, prop)).toEqual(T.bifeInitiale(prop))
  })
  it('rezultatLamurire: eroare de citire = necunoscut (cheia rămâne), listă goală = absent, rândul cererii = găsit, rând străin pe cheie = necunoscut', () => {
    const P = { p_cheie: 'c', p_activ: 1, p_asignare_versiune: 3, p_treapta_ore: 500, p_ore_contor: 520, p_data: '2026-12-18', p_observatii: null,
      p_linii: [{ preset_id: 1, cantitate: '20 L' }, { preset_id: 2, cantitate: null }] }
    const rand = { cheie: 'c', activ_id: 1, versiune_asignare: 3, treapta_ore: 500, ore_contor: 520, data_service: '2026-12-18', observatii: null,
      linii: { 2: null, 1: '20 L' }, creat_de: 'u' }
    expect(T.rezultatLamurire({ data: null, error: { message: '401' } }, P, 'u')).toBe('necunoscut')
    expect(T.rezultatLamurire(undefined, P, 'u')).toBe('necunoscut')
    expect(T.rezultatLamurire({ data: [], error: null }, P, null)).toBe('necunoscut')   // fără cont confirmat nu se decide nimic (r2)
    expect(T.rezultatLamurire({ data: [], error: null }, P, 'u')).toBe('absent')
    expect(T.rezultatLamurire({ data: [rand], error: null }, P, 'u')).toBe('gasit')
    // r2 P2: intenția COMPLETĂ — altă cantitate / altă bifă / altă versiune / alt cont pe aceeași cheie = conflict, niciodată succes
    for (const alt of [{ linii: { 1: '21 L', 2: null } }, { linii: { 1: '20 L' } }, { linii: { 1: '20 L', 2: null, 3: null } }, { versiune_asignare: 4 },
      { ore_contor: 600 }, { creat_de: 'v' }, { linii: null }])
      expect(T.rezultatLamurire({ data: [{ ...rand, ...alt }], error: null }, P, 'u'), JSON.stringify(alt)).toBe('conflict')
  })
  it('citesteToate: keyset până la pagina goală (nu „mai puțin decât pagina”); eroarea oricărei pagini = eroare, nu listă parțială', async () => {
    const tot = Array.from({ length: 1234 }, (_, i) => ({ id: i + 1 }))
    const pag = plafon => async dupa => ({ data: tot.filter(r => dupa == null || r.id > dupa).slice(0, plafon), error: null })
    for (const plafon of [500, 300, 1000]) expect((await T.citesteToate(pag(plafon))).rows.map(r => r.id)).toEqual(tot.map(r => r.id))
    let n = 0
    const cuEroare = async dupa => (++n === 2 ? { data: null, error: { message: 'timeout' } } : { data: tot.filter(r => dupa == null || r.id > dupa).slice(0, 500), error: null })
    expect(await T.citesteToate(cuEroare)).toEqual({ rows: null, error: { message: 'timeout' } })
    expect((await T.citesteToate(async () => ({ data: [{ id: 1 }], error: null }))).error.message).toMatch(/fără progres/)
    expect((await T.citesteToate(async d => ({ data: [{ asignare_id: (d ?? 0) + 1 }], error: null }), { cheie: 'asignare_id', maxPagini: 3 })).error.message).toMatch(/3 pagini/)
  })
  it('migrareLipsa: doar obiect inexistent; 42501 pe tabelul nou e eroare de acces', () => {
    expect(T.migrareLipsa({ code: '42P01', message: 'relation "logistica_ment_sabloane" does not exist' })).toBe(true)
    expect(T.migrareLipsa({ code: 'PGRST205', message: "Could not find the table 'public.v_ment_trepte_stare'" })).toBe(true)
    expect(T.migrareLipsa({ code: '42501', message: 'permission denied for table logistica_ment_sabloane' })).toBe(false)
    expect(T.migrareLipsa({ code: '57014', message: 'canceling statement due to statement timeout on v_ment_trepte_stare' })).toBe(false)
    expect(T.migrareLipsa(null)).toBe(false)
  })
})

describe('registrul local (L05)', () => {
  const P = { p_cheie: 'c-1', p_activ: 108, p_asignare_versiune: 2, p_treapta_ore: 500, p_ore_contor: 520, p_data: '2026-12-18', p_observatii: null, p_linii: [] }
  it('r2 P1: fără cont confirmat nu se scrie și nu se citește nimic', () => {
    const s = memorie()
    expect(() => T.scrieInZbor(s, P, null)).toThrow(/identitatea/)
    expect(() => T.scrieInZbor(s, P, undefined)).toThrow(/identitatea/)
    s.setItem(T.PREFIX_REGISTRU + 'c-1', JSON.stringify({ v: 1, uid: null, payload: P, la: 'x' }))
    expect(T.citesteInZbor(s, null, 108)).toHaveLength(0)
    expect(T.citesteInZbor(s, 'u1', 108)).toHaveLength(0)
  })
  it('scris și recitit înainte de RPC; pe cont și utilaj; stricat = ignorat', () => {
    const s = memorie()
    T.scrieInZbor(s, P, 'u1')
    expect(T.citesteInZbor(s, 'u1', 108)).toHaveLength(1)
    expect(T.citesteInZbor(s, 'u1', 107)).toHaveLength(0)
    expect(T.citesteInZbor(s, 'u2', 108)).toHaveLength(0)
    s.setItem(T.PREFIX_REGISTRU + 'c-2', '{stricat')
    expect(T.citesteInZbor(s, 'u1', null)).toHaveLength(1)
    T.stergeInZbor(s, 'c-1')
    expect(T.citesteInZbor(s, 'u1', 108)).toHaveLength(0)
  })
  it('stocarea care nu păstrează = excepție (cererea nu pleacă)', () => {
    const s = { ...memorie(), setItem: () => {}, getItem: () => null }
    expect(() => T.scrieInZbor(s, P, 'u1')).toThrow()
    expect(() => T.scrieInZbor(null, P, 'u1')).toThrow()
  })
  it('potrivirea rândului de pe server cu cererea (aceleași câmpuri ca amprenta) și contul', () => {
    const rand = { cheie: 'c-1', activ_id: 108, versiune_asignare: 2, treapta_ore: 500, ore_contor: 520, data_service: '2026-12-18', observatii: null, linii: {}, creat_de: 'u1' }
    expect(T.potrivesteServiciu(rand, P, 'u1')).toBe(true)
    expect(T.potrivesteServiciu({ ...rand, ore_contor: 521 }, P, 'u1')).toBe(false)
    expect(T.potrivesteServiciu({ ...rand, creat_de: 'u2' }, P, 'u1')).toBe(false)
    expect(T.potrivesteServiciu(null, P, 'u1')).toBe(false)
  })
})
