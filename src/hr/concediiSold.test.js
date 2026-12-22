// HR → Concedii → Sold zile CO (20270310b): logica ecranului + legătura cu migrarea (numele RPC-ului și al parametrului, coloanele).
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { anCurentRo, citesteSoldPaginat, normalizeazaSold, sorteazaSold, filtreazaSold, totaluriSold, zileFaraCerere, stareSold, mesajEroareSold } from './concediiSold.js'

const MIG = readFileSync(new URL('../../supabase/migrations/20270310b_concedii_pe_luni_sold.sql', import.meta.url), 'utf8').replace(/\r/g, '')
const PANOU = readFileSync(new URL('./ConcediiSold.jsx', import.meta.url), 'utf8').replace(/\r/g, '')
const TAB = readFileSync(new URL('../TabConcedii.jsx', import.meta.url), 'utf8').replace(/\r/g, '')

const rand = (o = {}) => ({ angajat_id: 1, an: 2027, drept_zile: 21, zile_aprobate: 5, zile_in_curs: 2, zile_co_pontaj: 7, zile_co_fara_cerere: 0, zile_ramase: 14, ...o })

describe('anCurentRo (L17: ora României)', () => {
  it('31 decembrie 23:30 UTC = deja 1 ianuarie la București', () => {
    expect(anCurentRo(new Date('2026-12-31T23:30:00Z'))).toBe(2027)
  })
  it('31 decembrie 21:00 UTC = încă 31 decembrie la București', () => {
    expect(anCurentRo(new Date('2026-12-31T21:00:00Z'))).toBe(2026)
  })
})

describe('normalizeazaSold (L18: lipsă ≠ 0)', () => {
  it('rândurile complete trec, cu exact câmpurile contractului', () => {
    const n = normalizeazaSold([{ ...rand(), extra: 'x' }], 2027)
    expect(n).toEqual({ randuri: [rand()], invalide: 0, eroare: null })
  })
  it('valoare lipsă, null, text sau alt an = rând neclar, nu 0', () => {
    const n = normalizeazaSold([rand({ zile_ramase: null }), rand({ zile_aprobate: '5' }), rand({ an: 2026 }), (({ zile_in_curs, ...r }) => r)(rand()), null,
      (({ zile_co_fara_cerere, ...r }) => r)(rand()), rand({ angajat_id: 2 })], 2027)
    expect(n.randuri.map(r => r.angajat_id)).toEqual([2])
    expect(n.invalide).toBe(6)
  })
  it('răspuns care nu e listă = eroare, nu listă goală', () => {
    const n = normalizeazaSold(null, 2027)
    expect(n.eroare).toBeTruthy()
    expect(n.randuri).toEqual([])
  })
})

// server fals: N angajați (id 1..N), plafon de server `plafon` rânduri pe răspuns (ca max-rows din PostgREST), ordine pe angajat_id
const serverFals = (n, plafon) => {
  const toti = Array.from({ length: n }, (_, i) => rand({ angajat_id: i + 1 }))
  const cereri = []
  const cere = async (dupa, pas) => {
    cereri.push([dupa, pas])
    return { data: toti.filter(r => dupa == null || r.angajat_id > dupa).slice(0, Math.min(pas, plafon)), error: null }
  }
  return { toti, cereri, cere }
}

describe('citesteSoldPaginat (L23: keyset până la pagina goală)', () => {
  it('1.234 de angajați cu plafonul serverului 1000 și pasul 500: toți, o singură dată, în ordine', async () => {
    const s = serverFals(1234, 1000)
    const r = await citesteSoldPaginat(s.cere, 500)
    expect(r.error).toBe(null)
    expect(r.data.map(x => x.angajat_id)).toEqual(s.toti.map(x => x.angajat_id))
    expect(s.cereri).toEqual([[null, 500], [500, 500], [1000, 500], [1234, 500]])   // se oprește doar la pagina goală
  })
  it('un plafon de server MAI MIC decât pasul (7 < 500) nu taie lista: paginarea continuă până la pagina goală', async () => {
    const s = serverFals(30, 7)
    const r = await citesteSoldPaginat(s.cere, 500)
    expect(r.data.length).toBe(30)
    expect(s.cereri.length).toBe(6)   // 7 + 7 + 7 + 7 + 2 + pagina goală
  })
  it('eroarea unei pagini = eroare (nu lista parțială); excepția la fel', async () => {
    let k = 0
    const r = await citesteSoldPaginat(async () => (++k === 2 ? { data: null, error: { message: 'timeout' } } : { data: [rand({ angajat_id: k })], error: null }), 1)
    expect(r).toEqual({ data: null, error: { message: 'timeout' } })
    const r2 = await citesteSoldPaginat(async () => { throw new Error('Failed to fetch') })
    expect(r2.data).toBe(null)
    expect(r2.error.message).toBe('Failed to fetch')
  })
  it('id lipsă, nenumeric sau care nu crește strict (duplicat / neordonat) = eroare, nu buclă și nu listă greșită', async () => {
    for (const pag of [[rand({ angajat_id: 2 }), rand({ angajat_id: 2 })], [rand({ angajat_id: 3 }), rand({ angajat_id: 1 })], [rand({ angajat_id: null })], [rand({ angajat_id: '4' })]]) {
      let dat = false
      const r = await citesteSoldPaginat(async () => { if (dat) return { data: [], error: null }; dat = true; return { data: pag, error: null } })
      expect(r.data).toBe(null)
      expect(r.error.message).toMatch(/neordonată sau fără angajat/)
    }
  })
  it('răspuns care nu e listă = eroare', async () => {
    const r = await citesteSoldPaginat(async () => ({ data: { x: 1 }, error: null }))
    expect(r.data).toBe(null)
    expect(r.error.message).toMatch(/nu e o listă/)
  })
  it('zero angajați = listă goală reală (o singură cerere), nu eroare', async () => {
    const s = serverFals(0, 1000)
    expect(await citesteSoldPaginat(s.cere)).toEqual({ data: [], error: null })
    expect(s.cereri.length).toBe(1)
  })
})

// L24 (review jak r3): bucla de pagini se OPREȘTE la anulare (demontare, alt an, reîncărcare), nu doar își aruncă rezultatul la final
describe('citesteSoldPaginat (L24: anularea oprește bucla)', () => {
  const ANULAT = { data: null, error: null, anulat: true }
  it('semnal deja anulat: nicio cerere', async () => {
    const s = serverFals(30, 7)
    const c = new AbortController(); c.abort()
    expect(await citesteSoldPaginat(s.cere, 5, { signal: c.signal })).toEqual(ANULAT)
    expect(s.cereri).toEqual([])
  })
  it('anulare după prima pagină: a doua pagină NU se mai cere, fără listă parțială', async () => {
    const s = serverFals(30, 7)
    const c = new AbortController()
    const cere = async (dupa, pas, sig) => { const r = await s.cere(dupa, pas); if (s.cereri.length === 1) c.abort(); return r }
    expect(await citesteSoldPaginat(cere, 5, { signal: c.signal })).toEqual(ANULAT)
    expect(s.cereri).toEqual([[null, 5]])
  })
  it('anulare cât o cerere e în zbor: răspunsul sosit după nu se folosește și nu mai pleacă nicio cerere', async () => {
    const c = new AbortController()
    let elibereaza, n = 0
    const cere = (dupa, pas) => { n++; return new Promise(res => { elibereaza = () => res({ data: [rand({ angajat_id: 1 })], error: null }) }) }
    const p = citesteSoldPaginat(cere, 5, { signal: c.signal })
    await Promise.resolve()
    c.abort()
    elibereaza()
    expect(await p).toEqual(ANULAT)
    expect(n).toBe(1)
  })
  it('cererea anulată care se termină cu eroare (AbortError de la fetch / supabase-js) = anulată, nu eroare de arătat', async () => {
    const c = new AbortController()
    const viaEroare = async (dupa, pas, sig) => { c.abort(); return { data: null, error: { message: 'AbortError: The user aborted a request.' } } }
    expect(await citesteSoldPaginat(viaEroare, 5, { signal: c.signal })).toEqual(ANULAT)
    const c2 = new AbortController()
    const viaExceptie = async () => { c2.abort(); throw new DOMException('aborted', 'AbortError') }
    expect(await citesteSoldPaginat(viaExceptie, 5, { signal: c2.signal })).toEqual(ANULAT)
  })
  it('semnalul ajunge la FIECARE cerere (ca cererea în zbor să poată fi anulată), iar fără anulare citirea e completă', async () => {
    const s = serverFals(12, 5)
    const c = new AbortController()
    const semnale = []
    const r = await citesteSoldPaginat(async (dupa, pas, sig) => { semnale.push(sig); return s.cere(dupa, pas) }, 5, { signal: c.signal })
    expect(r.data.length).toBe(12)
    expect(r.anulat).toBe(undefined)
    expect(semnale.length).toBe(4)
    expect(semnale.every(x => x === c.signal)).toBe(true)
  })
})

describe('calculele afișate', () => {
  it('zile CO din pontaj fără cerere = valoarea calculată pe ZILE în BD, nu diferența totalurilor (review r4)', () => {
    // 5 zile CO în iulie fără cerere + o cerere pe 5 zile în august: totalurile dau 0, zilele neacoperite sunt 5
    expect(zileFaraCerere(rand({ zile_co_pontaj: 5, zile_aprobate: 0, zile_in_curs: 5, zile_co_fara_cerere: 5 }))).toBe(5)
    expect(zileFaraCerere(rand({ zile_co_pontaj: 9, zile_aprobate: 5, zile_in_curs: 2, zile_co_fara_cerere: 0 }))).toBe(0)
  })
  it('migrarea: fără cerere = zilele CO care NU sunt în mulțimea zilelor acoperite (diferență de mulțimi)', () => {
    expect(MIG).toContain('count(*) FILTER (WHERE NOT EXISTS (SELECT 1 FROM zc WHERE zc.e = zpd.e AND zc.d = zpd.d))::integer AS fara')
  })
  it('starea soldului: depășit < 0, puțin ≤ 3, altfel ok', () => {
    expect(stareSold(rand({ zile_ramase: -1 }))).toBe('depasit')
    expect(stareSold(rand({ zile_ramase: 0 }))).toBe('putin')
    expect(stareSold(rand({ zile_ramase: 3 }))).toBe('putin')
    expect(stareSold(rand({ zile_ramase: 4 }))).toBe('ok')
  })
  it('totalurile', () => {
    const t = totaluriSold([rand(), rand({ angajat_id: 2, zile_aprobate: 1, zile_in_curs: 0, zile_co_pontaj: 4, zile_co_fara_cerere: 3, zile_ramase: -2 })])
    expect(t).toEqual({ angajati: 2, aprobate: 6, inCurs: 2, faraCerere: 3, depasiti: 1 })
  })
})

describe('ordinea și filtrele', () => {
  const nume = { 1: 'POPESCU ION', 2: 'ANDREI ANA', 3: 'ȘERBAN DAN' }
  const r = [rand({ angajat_id: 1, zile_ramase: 10 }), rand({ angajat_id: 2, zile_ramase: 10 }), rand({ angajat_id: 3, zile_ramase: -1 })]
  it('puține zile rămase întâi, apoi alfabetic', () => {
    expect(sorteazaSold(r, nume, 'ramase').map(x => x.angajat_id)).toEqual([3, 2, 1])
  })
  it('alfabetic (cu diacritice, ordinea românească)', () => {
    expect(sorteazaSold(r, nume, 'nume').map(x => x.angajat_id)).toEqual([2, 1, 3])
  })
  it('filtrul pe angajat și căutarea după nume', () => {
    expect(filtreazaSold(r, { angajatId: 2, numeDupaId: nume }).map(x => x.angajat_id)).toEqual([2])
    expect(filtreazaSold(r, { cauta: 'șerb', numeDupaId: nume }).map(x => x.angajat_id)).toEqual([3])
    expect(filtreazaSold(r, { numeDupaId: nume }).length).toBe(3)
  })
})

describe('mesajEroareSold (L18: refuz ≠ gol)', () => {
  it('refuzul de drept e spus ca atare', () => {
    expect(mesajEroareSold({ code: '42501', message: 'CONCEDII_FARA_DREPT' })).toMatch(/doar HR/)
  })
  it('altă eroare = nu s-a putut citi', () => {
    expect(mesajEroareSold({ message: 'Failed to fetch' })).toMatch(/nu s-a putut citi/)
    expect(mesajEroareSold(null)).toBe(null)
  })
})

describe('legătura ecran ↔ migrarea 20270310b', () => {
  it('panoul cheamă fn_hr_concediu_sold cu parametrul din semnătura SQL, pe pagini keyset pe angajat_id (L23)', () => {
    expect(PANOU).toContain("supabase.rpc('fn_hr_concediu_sold', { p_an: anCerut }).order('angajat_id', { ascending: true }).limit(pas)")
    expect(PANOU).toContain("if (dupa != null) q = q.gt('angajat_id', dupa)")
    expect(PANOU).toContain('const res = await citesteSoldPaginat(')
    expect(MIG).toContain('     ORDER BY a.e;\nEND $fn$;')   // RPC-ul intoarce un rand pe angajat, ordonat pe id
    expect(MIG).toContain('CREATE FUNCTION public.fn_hr_concediu_sold(p_an integer DEFAULT NULL) RETURNS TABLE(angajat_id integer, an integer, drept_zile integer,')
    for (const c of ['zile_aprobate integer', 'zile_in_curs integer', 'zile_co_pontaj integer', 'zile_co_fara_cerere integer', 'zile_ramase integer']) expect(MIG).toContain(c)
  })
  it('soldul: doar HR (refuz explicit), EXECUTE doar pentru authenticated', () => {
    expect(MIG).toMatch(/IF auth\.uid\(\) IS NULL OR public\.fn_concediu_este_hr\(auth\.uid\(\)\) IS NOT TRUE THEN\n\s+RAISE EXCEPTION 'CONCEDII_FARA_DREPT' USING ERRCODE = '42501'/)
    expect(MIG).toContain('GRANT EXECUTE ON FUNCTION public.fn_hr_concediu_sold(integer) TO authenticated;')
  })
  it('ecranul Concedii arată panoul doar pentru HR, cu filtrul de angajat', () => {
    expect(TAB).toContain("import ConcediiSold from './hr/ConcediiSold.jsx'")
    expect(TAB).toContain('{isHR && vederSold && <div style={{ marginBottom:16 }}><ConcediiSold employees={employees} fltEmp={fltEmp} reloadKey={reloadSold} /></div>}')
  })
  it('L24: panoul aplică doar ultima încărcare', () => {
    expect(PANOU).toMatch(/const g = \+\+genRef\.current[\s\S]{0,900}if \(res\.anulat \|\| g !== genRef\.current\) return/)
  })
  it('L24 (review jak r3): încărcarea nouă și demontarea ANULEAZĂ încărcarea veche; semnalul ajunge la cererea supabase', () => {
    expect(PANOU).toMatch(/const g = \+\+genRef\.current\n\s+ctrlRef\.current\?\.abort\(\)\n\s+const ctrl = new AbortController\(\)\n\s+ctrlRef\.current = ctrl/)
    expect(PANOU).toContain('return q.abortSignal(signal)')
    expect(PANOU).toContain('}, PAS_SOLD, { signal: ctrl.signal })')
    expect(PANOU).toContain('useEffect(() => () => { genRef.current++; ctrlRef.current?.abort() }, [])')
  })
  it('L24 (review r5): soldul se recitește la fiecare reîncărcare a cererilor (reloadKey), nu doar la schimbarea anului', () => {
    expect(PANOU).toContain("export default function ConcediiSold({ employees = [], fltEmp = '', reloadKey = 0 })")
    expect(PANOU).toContain('useEffect(() => { incarca(an) }, [an, incarca, reloadKey])')
    // loadAll (chemat după creare, ștergere, schimbarea perioadei, semnare, respingere, reasignare, import) crește cheia
    expect(TAB).toMatch(/const loadAll = useCallback\(async \(\) => \{\n\s+const g = \+\+genRef\.current\n\s+const viu = \(\) => g === genRef\.current\n\s+setLoading\(true\)\n\s+setReloadSold\(k => k \+ 1\)/)
  })
})

describe('consolidarea nouă păstrează lanțul 20270309c', () => {
  const corp = (() => { const a = MIG.indexOf('AS $function$\n') + 'AS $function$\n'.length; return MIG.slice(a, MIG.indexOf('END $function$;', a)) })()
  it('corpul nu conține ghilimele duble (garda din fn_hr_cereri_stare)', () => {
    expect(corp.length).toBeGreaterThan(1000)
    expect(corp).not.toContain('"')
  })
  it('INSERT-ul cererii e scris direct în consolidare, cu forma din stiva verificată', () => {
    expect(corp.split('INSERT INTO public.hr_cereri_concediu (').length).toBe(2)
  })
  it('anularea / refacerea doar fără JWT sau HR (managerul doar creează)', () => {
    expect(corp).toContain('v_poate_anula := v_uid IS NULL OR public.fn_concediu_este_hr(v_uid) IS TRUE;')
    expect(corp).toMatch(/IF v_poate_anula THEN\n\s+FOR r IN/)
  })
  it('L06 (review jak r3, UPSERT mixt): lock-ul GLOBAL o dată, imediat înaintea lock-ului de angajat, același în copia din revenire', () => {
    const K = "    PERFORM pg_advisory_xact_lock(hashtextextended('concediu.consolidare', 0));\n"
    const E = "    PERFORM pg_advisory_xact_lock(hashtextextended('concediu.consolidare:' || v_emp::text, 0));\n"
    expect(corp.split(K).length).toBe(2)
    expect(corp.split(E).length).toBe(2)
    expect(corp.split('pg_advisory_xact_lock').length).toBe(3)   // doar cele două
    expect(corp).toMatch(/LOOP\n    -- L06 \(r6\)[^\n]*\n    PERFORM pg_advisory_xact_lock\(hashtextextended\('concediu\.consolidare', 0\)\);\n    -- L01[^\n]*\n    PERFORM pg_advisory_xact_lock\(hashtextextended\('concediu\.consolidare:' \|\| v_emp::text, 0\)\);\n/)
    const REV = readFileSync(new URL('../../supabase/revenire/20270310b_concedii_pe_luni_sold_ROLLBACK.sql', import.meta.url), 'utf8').replace(/\r/g, '')
    const copie = REV.slice(REV.indexOf('c_corp_nou CONSTANT text := $nou$\n') + 'c_corp_nou CONSTANT text := $nou$\n'.length, REV.indexOf('$nou$;'))
    expect(copie.split(K).length).toBe(2)
    expect(copie).toBe(corp + 'END ')   // copia din revenire = corpul din migrare, octet cu octet (inclusiv END-ul final)
  })
  it('planul taie perioadele închise pe luni calendaristice', () => {
    expect(MIG).toContain("PARTITION BY lb.e, date_trunc('month', lb.d::timestamp) ORDER BY lb.d")
    expect(MIG).toContain('GROUP BY x.e, x.luna, x.g')
  })
})
