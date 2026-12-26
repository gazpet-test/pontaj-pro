import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import {
  verificaSerii, rezultatInsert, bucatiPeComanda, cheieSerie, intentieNoua, intentiiDeschise, reconciliaza, trimiteIntentie,
  PREFIX_REGISTRU, FEREASTRA_MS,
} from './receptieBucatiGarda.js'

// registru local fals (API-ul localStorage)
function registru({ stricat = false } = {}) {
  const m = new Map()
  return {
    get length() { return m.size },
    key: i => [...m.keys()][i] ?? null,
    getItem: k => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => { if (!stricat) m.set(k, String(v)) },
    removeItem: k => { m.delete(k) },
    _m: m,
  }
}

// baza falsă pentru magazie_bucati: INSERT-uri (cu un răspuns pierdut la cerere) + numărătoarea după cheia intenției
function baza({ pierdeRaspunsul = 0 } = {}) {
  const randuri = []
  let deFacutPierderi = pierdeRaspunsul
  return {
    randuri,
    from: () => {
      const st = { cheie: null }
      const q = {
        insert: rs => {
          randuri.push(...rs.map(r => ({ ...r })))   // serverul SCRIE
          if (deFacutPierderi > 0) { deFacutPierderi--; return Promise.resolve({ data: null, error: { message: 'Failed to fetch' }, status: 0 }) }
          return Promise.resolve({ data: null, error: null, status: 201 })
        },
        select: () => q,
        eq: (c, v) => { if (c === 'atribute->>receptie_cheie') st.cheie = v; return q },
        then: (ok, ko) => Promise.resolve({ count: randuri.filter(r => r.atribute?.receptie_cheie === st.cheie).length, error: null }).then(ok, ko),
      }
      return q
    },
  }
}

const RAND = { proiect_id: 5, comanda_furnizor_id: 77, tip_material_id: 1, serie: null, sarja: null, cantitate: 1 }
const T0 = '2026-12-26T10:00:00.000Z'

describe('recepția de bucăți: reluare idempotentă după un rezultat necunoscut (review r1 P1)', () => {
  it('INSERT scris în server, răspuns pierdut → la redeschidere reconcilierea găsește rândurile; NU se mai scrie nimic', async () => {
    const reg = registru(), db = baza({ pierdeRaspunsul: 1 })
    const it1 = intentieNoua({ cheie: 'k-1', comandaId: 77, proiectId: 5, randuri: [RAND, RAND, RAND], acum: T0 })   // fără serii
    expect((await trimiteIntentie(db, reg, it1)).stare).toBe('necunoscut')
    expect(db.randuri).toHaveLength(3)
    // redeschidere: intenția e în registru, se reconciliază
    const deschise = intentiiDeschise(reg, 77, 5)
    expect(deschise.map(x => x.cheie)).toEqual(['k-1'])
    const r = await reconciliaza(db, reg, deschise[0], Date.parse(T0) + 10_000)
    expect(r.stare).toBe('salvata')
    expect(intentiiDeschise(reg, 77, 5)).toEqual([])
    expect(db.randuri).toHaveLength(3)   // nicio a doua scriere
  })

  it('nimic în bază: în fereastră = așteaptă; după fereastră = se retrimite ACEEAȘI cerere (aceeași cheie, aceleași rânduri)', async () => {
    const reg = registru(), db = baza()
    const it1 = intentieNoua({ cheie: 'k-2', comandaId: 77, proiectId: 5, randuri: [RAND], acum: T0 })
    reg.setItem(PREFIX_REGISTRU + 'k-2', JSON.stringify(it1))   // trimisă, dar cererea nu a ajuns
    expect((await reconciliaza(db, reg, it1, Date.parse(T0) + 30_000)).stare).toBe('asteapta')
    expect((await reconciliaza(db, reg, it1, Date.parse(T0) + FEREASTRA_MS + 1)).stare).toBe('retrimite')
    expect((await trimiteIntentie(db, reg, it1)).stare).toBe('ok')
    expect(db.randuri.map(r => r.atribute.receptie_cheie)).toEqual(['k-2'])
    expect(intentiiDeschise(reg, 77, 5)).toEqual([])
  })

  it('registrul nu poate fi scris → nu se trimite nimic', async () => {
    const db = baza()
    const it1 = intentieNoua({ cheie: 'k-3', comandaId: 77, proiectId: 5, randuri: [RAND], acum: T0 })
    await expect(trimiteIntentie(db, registru({ stricat: true }), it1)).rejects.toThrow(/registrul/)
    expect(db.randuri).toEqual([])
  })

  it('cheia stă pe fiecare rând; intențiile altei comenzi / intrările străine nu se amestecă', () => {
    const reg = registru()
    const a = intentieNoua({ cheie: 'k-a', comandaId: 77, proiectId: 5, randuri: [RAND, { ...RAND, atribute: { x: 1 } }], acum: T0 })
    expect(a.randuri.map(r => r.atribute.receptie_cheie)).toEqual(['k-a', 'k-a'])
    expect(a.randuri[1].atribute.x).toBe(1)
    reg.setItem(PREFIX_REGISTRU + 'k-a', JSON.stringify(a))
    reg.setItem(PREFIX_REGISTRU + 'k-b', JSON.stringify(intentieNoua({ cheie: 'k-b', comandaId: 78, proiectId: 5, randuri: [RAND], acum: T0 })))
    reg.setItem(PREFIX_REGISTRU + 'k-c', '{stricat')
    reg.setItem(PREFIX_REGISTRU + 'k-d', JSON.stringify({ ...a, cheie: 'alta' }))
    expect(intentiiDeschise(reg, 77, 5).map(x => x.cheie)).toEqual(['k-a'])
    expect(reg._m.has(PREFIX_REGISTRU + 'k-c')).toBe(true)   // nu se șterge ce nu e al nostru
  })

  it('rezultatul INSERT: 4xx = eșec sigur, rețea / 5xx / fără status = necunoscut', () => {
    expect(rezultatInsert({ error: null, status: 201 })).toBe('ok')
    expect(rezultatInsert({ error: { code: '23505' }, status: 409 })).toBe('esec')
    expect(rezultatInsert({ error: { message: 'Failed to fetch' }, status: 0 })).toBe('necunoscut')
    expect(rezultatInsert({ error: { message: 'x' }, status: 503 })).toBe('necunoscut')
    expect(rezultatInsert({ error: { message: 'x' } })).toBe('necunoscut')
  })
})

describe('recepția de bucăți: seriile deja recepționate (review r1 P2)', () => {
  it('bucata anulată NU blochează recepția corectă a aceleiași bucăți', () => {
    expect(verificaSerii([{ tip_material_id: 1, serie: 'S1' }], [{ tip_material_id: 1, serie: 'S1', stare: 'anulata' }]).eroare).toBe('')
  })
  it('aceeași serie pe alt tip / altă șarjă = altă bucată', () => {
    expect(verificaSerii([{ tip_material_id: 1, serie: 'S1', sarja: 'A' }], [{ tip_material_id: 3, serie: 'S1', sarja: 'A', stare: 'sosit' }]).eroare).toBe('')
    expect(verificaSerii([{ tip_material_id: 1, serie: 'S1', sarja: 'A' }], [{ tip_material_id: 1, serie: 'S1', sarja: 'B', stare: 'sosit' }]).eroare).toBe('')
  })
  it('aceeași bucată (tip + serie canonică + șarjă) deja recepționată = refuz', () => {
    const r = verificaSerii([{ tip_material_id: 1, serie: ' ab-12.3 ', sarja: 'a' }], [{ tip_material_id: 1, serie: 'AB123', sarja: 'A', stare: 'sosit' }])
    expect(r.eroare).toMatch(/AB123/)
  })
  it('aceeași bucată de două ori în formular = refuz; fără serie nu se compară', () => {
    expect(verificaSerii([{ tip_material_id: 1, serie: 'S1' }, { tip_material_id: 1, serie: 's 1' }], []).eroare).toMatch(/de două ori/)
    expect(verificaSerii([{ serie: '' }, { serie: null }], []).eroare).toBe('')
    expect(cheieSerie('  ')).toBeNull()
  })
  it('bucățile existente se citesc TOATE (keyset pe id, peste plafonul de 1.000), cu starea', async () => {
    const toate = Array.from({ length: 2345 }, (_, i) => ({ id: i + 1, serie: 'S' + (i + 1), stare: 'sosit' }))
    const cereri = []
    const fals = {
      from: () => {
        const st = { gt: null, lim: null, eq: null, sel: null }
        const q = {
          select: c => { st.sel = c; return q }, eq: (c, v) => { st.eq = [c, v]; return q }, order: () => q,
          limit: n => { st.lim = Math.min(n, 1000); return q }, gt: (c, v) => { st.gt = v; return q },
          then: (ok, ko) => { cereri.push({ ...st }); const d = toate.filter(r => st.gt == null || r.id > st.gt).slice(0, st.lim); return Promise.resolve({ data: d, error: null }).then(ok, ko) },
        }
        return q
      },
    }
    expect(await bucatiPeComanda(fals, 77)).toHaveLength(2345)
    expect(cereri.every(c => c.eq[0] === 'comanda_furnizor_id' && c.eq[1] === 77 && /stare/.test(c.sel) && /sarja/.test(c.sel))).toBe(true)
  })
})

describe('ecranul recepției folosește intenția și reconcilierea', () => {
  const src = readFileSync(new URL('./ReceptieBucatiModal.jsx', import.meta.url), 'utf8')
  it('blocare din primul click, după succes și cât există o intenție nelămurită', () => {
    const save = src.slice(src.indexOf('const handleSave = async'), src.indexOf('if (!open) return null'))
    expect(save).toMatch(/if \(inZbor\.current \|\| salvat \|\| neconf\) return/)
    expect(save).toMatch(/inZbor\.current = true/)
    expect(save).toMatch(/if \(!\(await lamuresteNeconfirmate\(\)\)\) return/)
    expect(save).toMatch(/intentieNoua\(\{ cheie: crypto\.randomUUID\(\)/)
    expect(save).not.toMatch(/from\('magazie_bucati'\)\.insert/)
    expect(src).toMatch(/disabled=\{blocat\}/)
    expect(src).toMatch(/const blocat = saving \|\| salvat \|\| !!neconf \|\| verifNeconf/)
  })
  it('la deschidere intențiile neconfirmate se reconciliază', () => {
    expect(src).toMatch(/useEffect\(\(\) => \{ if \(open\) lamuresteNeconfirmate\(\) \}, \[open, lamuresteNeconfirmate\]\)/)
  })
})
