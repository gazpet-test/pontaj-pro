import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import {
  verificaSerii, rezultatInsert, bucatiPeComanda, cheieSerie, intentiiDeschise, controlerReceptie, semnReceptii, verificaInainteDeScriere,
  PREFIX_REGISTRU, FEREASTRA_RENUNTARE_MS,
} from './receptieBucatiGarda.js'

// registru local fals (API-ul localStorage), comun „taburilor” care îl primesc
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

// lacăte false cu semantica Web Locks: exclusiv pe nume, coadă FIFO, eliberat la terminarea funcției
function lacate() {
  const cozi = new Map()
  let maxSimultan = 0, active = 0
  return {
    get maxSimultan() { return maxSimultan },
    request(nume, opt, fn) {
      const prev = cozi.get(nume) || Promise.resolve()
      const run = prev.then(async () => {
        active++; maxSimultan = Math.max(maxSimultan, active)
        try { return await fn() } finally { active-- }
      })
      cozi.set(nume, run.catch(() => {}))
      return run
    },
  }
}

// baza falsă pentru magazie_bucati: INSERT-uri (cu răspuns pierdut / întârziat la cerere) + numărătoarea după cheia intenției
function baza({ pierdeRaspunsul = 0, nuAjunge = 0 } = {}) {
  const randuri = []
  let pierderi = pierdeRaspunsul, neajunse = nuAjunge, inserturi = 0
  return {
    randuri,
    get inserturi() { return inserturi },
    from: () => {
      const st = { cheie: null, eq: {}, isNull: [], gt: null, lim: null, desc: false, count: false }
      const q = {
        insert: async rs => {
          inserturi++
          await new Promise(r => setTimeout(r, 5))   // timp de zbor: un alt tab ar putea intra aici fără lacăt
          if (neajunse > 0) { neajunse--; return { data: null, error: { message: 'Failed to fetch' }, status: 0 } }
          randuri.push(...rs.map(r => ({ ...r, id: randuri.length + 1, stare: r.stare || 'sosit' })))   // serverul SCRIE (id-uri crescătoare)
          if (pierderi > 0) { pierderi--; return { data: null, error: { message: 'Failed to fetch' }, status: 0 } }
          return { data: null, error: null, status: 201 }
        },
        select: (c, o) => { st.count = !!o?.count; return q },
        eq: (c, v) => { if (c === 'atribute->>receptie_cheie') st.cheie = v; else st.eq[c] = v; return q },
        is: (c, v) => { if (v === null) st.isNull.push(c); return q },
        order: (c, o) => { st.desc = o?.ascending === false; return q },
        limit: n => { st.lim = Math.min(n, 1000); return q },
        gt: (c, v) => { st.gt = v; return q },
        then: (ok, ko) => {
          if (st.cheie != null) return Promise.resolve({ count: randuri.filter(r => r.atribute?.receptie_cheie === st.cheie).length, error: null }).then(ok, ko)
          let d = randuri.filter(r => Object.entries(st.eq).every(([c, v]) => r[c] === v) && st.isNull.every(c => r[c] == null))
          const count = d.length
          d = d.filter(r => st.gt == null || r.id > st.gt).sort((a, b) => (st.desc ? b.id - a.id : a.id - b.id)).slice(0, st.lim ?? undefined)
          return Promise.resolve({ data: d.map(r => ({ ...r })), count: st.count ? count : null, error: null }).then(ok, ko)
        },
      }
      return q
    },
  }
}

const RAND = { proiect_id: 5, comanda_furnizor_id: 77, tip_material_id: 1, serie: null, sarja: null, cantitate: 1 }
const T0 = Date.parse('2026-12-26T10:00:00.000Z')
let nr = 0
const ctl = (o) => controlerReceptie({ comandaId: 77, proiectId: 5, acum: () => T0, cheieNoua: () => 'k-' + (++nr), ...o })

describe('recepția de bucăți: rezultat necunoscut fără retrimitere (review r2 P1)', () => {
  it('răspuns pierdut, rândurile SCRISE → reconcilierea dă „salvata”, intenția iese; o salvare nouă din formularul vechi nu mai scrie', async () => {
    const storage = registru(), locks = lacate(), db = baza({ pierdeRaspunsul: 1 })
    const c = ctl({ supabase: db, storage, locks })
    const r1 = await c.salveaza([RAND, RAND, RAND])
    expect(r1.stare).toBe('necunoscut')
    expect(intentiiDeschise(storage, 77, 5)).toHaveLength(1)
    // „Verifică din nou” / redeschidere
    const l = await c.lamureste()
    expect(l.stare).toBe('salvata')
    expect(l.n).toBe(3)
    expect(intentiiDeschise(storage, 77, 5)).toEqual([])
    expect(db.randuri).toHaveLength(3)
    // ecranul închide formularul pe „salvata” (setSalvat + linii goale), deci nu mai există o a doua salvare
    const src = readFileSync(new URL('./ReceptieBucatiModal.jsx', import.meta.url), 'utf8')
    const ap = src.slice(src.indexOf('const aplicaLamurire'), src.indexOf('const lamuresteNeconfirmate'))
    expect(ap).toMatch(/r\.stare === 'salvata'[\s\S]*setSalvat\(true\)[\s\S]*setLinii\(\[\]\)/)
  })

  it('cerere neajunsă: fereastra se măsoară de la TRIMITERE; în fereastră „asteapta”, după ea „nelamurita”; nimic nu se retrimite', async () => {
    const storage = registru(), locks = lacate(), db = baza({ nuAjunge: 1 })
    let t = T0
    const c = ctl({ supabase: db, storage, locks, acum: () => t })
    expect((await c.salveaza([RAND])).stare).toBe('necunoscut')
    t = T0 + FEREASTRA_RENUNTARE_MS - 1
    expect((await c.lamureste()).stare).toBe('asteapta')
    expect((await c.salveaza([RAND])).stare).toBe('asteapta')     // salvarea nouă e oprită
    expect((await c.renunta('k-' + nr)).stare).toBe('asteapta')   // renunțarea nu e permisă în fereastră
    t = T0 + FEREASTRA_RENUNTARE_MS
    const l = await c.lamureste()
    expect(l.stare).toBe('nelamurita')
    expect(db.inserturi).toBe(1)                                   // nicio retrimitere automată
    expect((await c.renunta('alta-cheie')).stare).toBe('nelamurita')
    expect((await c.renunta(l.cheie)).stare).toBe('liber')
    expect(intentiiDeschise(storage, 77, 5)).toEqual([])
    expect((await c.salveaza([RAND])).stare).toBe('ok')
    expect(db.randuri).toHaveLength(1)
  })

  it('renunțarea e refuzată dacă, între timp, rândurile au apărut (recepția s-a salvat)', async () => {
    const storage = registru(), locks = lacate(), db = baza({ pierdeRaspunsul: 1 })
    let t = T0
    const c = ctl({ supabase: db, storage, locks, acum: () => t })
    const r1 = await c.salveaza([RAND])
    t = T0 + FEREASTRA_RENUNTARE_MS + 1
    expect((await c.renunta(r1.cheie)).stare).toBe('salvata')
    expect(db.randuri).toHaveLength(1)
  })

  it('două taburi pe aceeași comandă: lacăt exclusiv, al doilea vede intenția primului și nu scrie', async () => {
    const storage = registru(), locks = lacate(), db = baza({ pierdeRaspunsul: 1 })
    const tabA = ctl({ supabase: db, storage, locks }), tabB = ctl({ supabase: db, storage, locks })
    const [a, b] = await Promise.all([tabA.salveaza([RAND, RAND]), tabB.salveaza([RAND, RAND])])
    expect(a.stare).toBe('necunoscut')
    expect(b.stare).toBe('salvata')   // B a reconciliat intenția lui A (rândurile erau scrise), fără să scrie ale lui
    expect(db.inserturi).toBe(1)
    expect(db.randuri).toHaveLength(2)
    expect(locks.maxSimultan).toBe(1)
    // tabul A, „Verifică din nou” după ce B a lămurit intenția: află din bază că e SALVATĂ (nu „liber”, care i-ar redeschide formularul)
    expect((await tabA.lamureste()).stare).toBe('liber')
    const la = await tabA.lamureste(a.cheie)
    expect(la.stare).toBe('salvata')
    expect(la.n).toBe(2)
  })

  it('ecranul ține cheia proprie la rezultat necunoscut și o dă la verificare', () => {
    const src = readFileSync(new URL('./ReceptieBucatiModal.jsx', import.meta.url), 'utf8')
    expect(src).toMatch(/if \(r\.stare === 'necunoscut'\) \{\r?\n\s*cheieProprie\.current = r\.cheie/)
    expect(src).toMatch(/controler\(\)\.lamureste\(cheieProprie\.current\)/)
  })

  it('două taburi cu aceleași serii: verificarea sub lacăt (recitire) oprește al doilea', async () => {
    const storage = registru(), locks = lacate(), db = baza()
    const linie = { ...RAND, serie: 'S1' }
    const verifica = async () => verificaSerii([linie], db.randuri.map(r => ({ ...r, stare: 'sosit' }))).eroare
    const tabA = ctl({ supabase: db, storage, locks }), tabB = ctl({ supabase: db, storage, locks })
    const [a, b] = await Promise.all([tabA.salveaza([linie], verifica), tabB.salveaza([linie], verifica)])
    expect(a.stare).toBe('ok')
    expect(b.stare).toBe('refuz')
    expect(db.randuri).toHaveLength(1)
  })

  it('r3: două taburi, ambele cu succes normal, fără serii: al doilea e refuzat sub lacăt (starea confirmată s-a schimbat)', async () => {
    const storage = registru(), locks = lacate(), db = baza()
    // ambele formulare citesc comanda goală și confirmă starea aceea
    const s0a = await semnReceptii(db, 77, 5), s0b = await semnReceptii(db, 77, 5)
    expect(s0a.semn).toBe(s0b.semn)
    const v = s0 => () => verificaInainteDeScriere(db, { comandaId: 77, proiectId: 5, linii: [RAND, RAND], semnConfirmat: s0.semn })
    const tabA = ctl({ supabase: db, storage, locks }), tabB = ctl({ supabase: db, storage, locks })
    const [a, b] = await Promise.all([tabA.salveaza([RAND, RAND], v(s0a)), tabB.salveaza([RAND, RAND], v(s0b))])
    expect(a.stare).toBe('ok')
    expect(b.stare).toBe('refuz')
    expect(b.mesaj).toMatch(/Între timp s-au recepționat/)
    expect(db.inserturi).toBe(1)
    expect(db.randuri).toHaveLength(2)
  })

  it('r3: fără comandă (din Magazie, pe proiect): aceeași gardă pe bucățile proiectului fără comandă', async () => {
    const storage = registru(), locks = lacate(), db = baza()
    const R = { ...RAND, comanda_furnizor_id: null }
    const s0a = await semnReceptii(db, null, 5), s0b = await semnReceptii(db, null, 5)
    expect(s0a.semn).toBe('0:0')
    const v = s0 => () => verificaInainteDeScriere(db, { comandaId: null, proiectId: 5, linii: [R], semnConfirmat: s0.semn })
    const c = o => controlerReceptie({ comandaId: null, proiectId: 5, acum: () => T0, cheieNoua: () => 'p-' + (++nr), ...o })
    const [a, b] = await Promise.all([c({ supabase: db, storage, locks }).salveaza([R], v(s0a)), c({ supabase: db, storage, locks }).salveaza([R], v(s0b))])
    expect([a.stare, b.stare]).toEqual(['ok', 'refuz'])
    expect((await semnReceptii(db, null, 5)).semn).toBe('1:1')
    // o recepție NOUĂ, după ce omul vede starea nouă și confirmă din nou, trece
    const s1 = await semnReceptii(db, null, 5)
    expect((await c({ supabase: db, storage, locks }).salveaza([R], v(s1))).stare).toBe('ok')
  })

  it('r3: „Renunț la ea” după ce alt tab a găsit rândurile = „salvata”, formularul nu se redeschide', async () => {
    const storage = registru(), locks = lacate(), db = baza({ pierdeRaspunsul: 1 })
    let t = T0
    const tabA = ctl({ supabase: db, storage, locks, acum: () => t }), tabB = ctl({ supabase: db, storage, locks, acum: () => t })
    const a = await tabA.salveaza([RAND])
    expect(a.stare).toBe('necunoscut')
    t = T0 + FEREASTRA_RENUNTARE_MS + 1
    expect((await tabB.lamureste()).stare).toBe('salvata')          // B lămurește și scoate intenția din registru
    const r = await tabA.renunta(a.cheie)                           // A apasă „Renunț la ea” pe ecranul vechi
    expect(r.stare).toBe('salvata')
    expect(db.randuri).toHaveLength(1)
    // renunțarea la o cheie care chiar nu e în bază și nici în registru = „liber” (nimic de lămurit)
    expect((await tabA.renunta('fara-randuri')).stare).toBe('liber')
  })

  it('fără lacăte în browser = nu se salvează nimic (fail-closed)', async () => {
    const db = baza()
    await expect(ctl({ supabase: db, storage: registru(), locks: undefined }).salveaza([RAND])).rejects.toThrow(/blocarea între taburi/)
    expect(db.inserturi).toBe(0)
  })

  it('registrul nu poate fi scris → nu se trimite nimic', async () => {
    const db = baza()
    await expect(ctl({ supabase: db, storage: registru({ stricat: true }), locks: lacate() }).salveaza([RAND])).rejects.toThrow(/registrul/)
    expect(db.inserturi).toBe(0)
  })

  it('cheia stă pe fiecare rând (atributele existente păstrate); 4xx = eșec sigur și intenția iese', async () => {
    const storage = registru(), db = baza()
    const r = await ctl({ supabase: db, storage, locks: lacate() }).salveaza([RAND, { ...RAND, atribute: { x: 1 } }])
    expect(r.stare).toBe('ok')
    expect(db.randuri.map(x => x.atribute.receptie_cheie)).toEqual([r.cheie, r.cheie])
    expect(db.randuri[1].atribute.x).toBe(1)
    expect(intentiiDeschise(storage, 77, 5)).toEqual([])
  })

  it('intențiile altei comenzi / intrările străine nu se amestecă și nu se șterg', () => {
    const reg = registru()
    const v = (cheie, tinta) => JSON.stringify({ cheie, tinta, trimisLa: '2026-12-26T10:00:00.000Z', nrRanduri: 1 })
    reg.setItem(PREFIX_REGISTRU + 'k-a', v('k-a', 'c77'))
    reg.setItem(PREFIX_REGISTRU + 'k-b', v('k-b', 'c78'))
    reg.setItem(PREFIX_REGISTRU + 'k-c', '{stricat')
    reg.setItem(PREFIX_REGISTRU + 'k-d', v('alta', 'c77'))
    reg.setItem(PREFIX_REGISTRU + 'k-e', JSON.stringify({ cheie: 'k-e', tinta: 'c77' }))   // fără nrRanduri
    expect(intentiiDeschise(reg, 77, 5).map(x => x.cheie)).toEqual(['k-a'])
    expect(reg._m.has(PREFIX_REGISTRU + 'k-c')).toBe(true)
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

describe('ecranul recepției folosește controlerul (lacăt + reconciliere, fără retrimitere)', () => {
  const src = readFileSync(new URL('./ReceptieBucatiModal.jsx', import.meta.url), 'utf8')
  it('blocare din primul click, după succes și cât există o intenție nelămurită; salvarea trece prin controler, cu verificarea seriilor sub lacăt', () => {
    const save = src.slice(src.indexOf('const handleSave = async'), src.indexOf('if (!open) return null'))
    expect(save).toMatch(/if \(inZbor\.current \|\| salvat \|\| neconf\) return/)
    expect(save).toMatch(/inZbor\.current = true/)
    expect(save).toMatch(/if \(!\(await lamuresteNeconfirmate\(\)\)\) return/)
    expect(save).not.toMatch(/from\('magazie_bucati'\)\.insert/)
    expect(src).not.toMatch(/Retrimite/)
    expect(src).toMatch(/disabled=\{blocat\}/)
    expect(src).toMatch(/const blocat = saving \|\| salvat \|\| !!neconf \|\| verifNeconf/)
  })
  it('la deschidere intențiile neconfirmate se reconciliază; controlerul primește lacătele browserului', () => {
    expect(src).toMatch(/useEffect\(\(\) => \{ if \(open\) lamuresteNeconfirmate\(\) \}, \[open, lamuresteNeconfirmate\]\)/)
    expect(src).toMatch(/locks: typeof navigator !== 'undefined' \? navigator\.locks : undefined/)
  })
  it('r3: la deschidere se citesc bucățile deja recepționate pe comandă (banda de avertisment)', () => {
    const ef = src.slice(src.indexOf('// ce e deja recepționat pe comandă'), src.indexOf('// ── OCR packing list'))
    expect(ef).toMatch(/if \(!open \|\| !comandaFurnizorId\) return/)
    expect(ef).toMatch(/bucatiPeComanda\(supabase, comandaFurnizorId\)[\s\S]*setExistente\(r\)[\s\S]*setExistenteErr\(/)
    expect(src).toMatch(/comandaFurnizorId && \(existenteErr \|\| existente\?\.length > 0\)/)
  })
  it('r3: starea confirmată de om (semnul) se recompară sub lacăt, înainte de INSERT', () => {
    const save = src.slice(src.indexOf('const handleSave = async'), src.indexOf('if (!open) return null'))
    const iSemn = save.indexOf('const s0 = await semnReceptii(supabase, comandaFurnizorId, Number(pid))')
    const iConf = save.indexOf('window.confirm(')
    expect(iSemn).toBeGreaterThan(0)
    expect(iConf).toBeGreaterThan(iSemn)
    expect(save).toMatch(/controler\(\)\.salveaza\(rows, \(\) => verificaInainteDeScriere\(supabase, \{\s*comandaId: comandaFurnizorId, proiectId: Number\(pid\), linii, semnConfirmat: s0\.semn,/)
  })
})
