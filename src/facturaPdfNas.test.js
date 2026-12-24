// Teste pentru legarea PDF-ului (re)generat de factură (facturaPdfNas.js): nas_synced:false, CAS pe versiunea salvată,
// verificarea rezultatului. Client fals; date fictive.
import { describe, it, expect } from 'vitest'
import { legaPdfDeFactura, versiuneSalvata, idGenerareNou, caleUnicaPdf, urcaSiLeagaPdf } from './facturaPdfNas.js'

const V = '2026-12-24T09:00:00.123+00:00'

// Client fals: înregistrează cererea și întoarce răspunsul dat de test (sau aruncă)
function client(raspuns) {
  const cereri = []
  return {
    cereri,
    from: tabel => {
      const c = { tabel, filtre: {} }
      const q = {
        update: p => { c.update = p; return q },
        eq: (k, v) => { c.filtre[k] = v; return q },
        select: s => { c.select = s; cereri.push(c); return typeof raspuns === 'function' ? raspuns(c) : Promise.resolve(raspuns) },
      }
      return q
    },
  }
}

describe('legaPdfDeFactura', () => {
  it('pune pdf_path, status și nas_synced:false (nu atinge nas_path), pe id + versiunea salvată, cu select pentru numărul de rânduri', async () => {
    const cl = client({ data: [{ id: 42 }], error: null, status: 200 })
    expect(await legaPdfDeFactura(cl, 42, '2026/Factura_TEST.pdf', V)).toEqual({ ok: true })
    expect(cl.cereri).toHaveLength(1)
    expect(cl.cereri[0]).toEqual({ tabel: 'facturi_emise', update: { pdf_path: '2026/Factura_TEST.pdf', status: 'emisa', nas_synced: false },
      filtre: { id: 42, updated_at: V }, select: 'id' })
    expect('nas_path' in cl.cereri[0].update).toBe(false)
  })

  it('eroare 4xx = refuz sigur (nu „necunoscut”), mesaj fără „PDF generat”', async () => {
    const rez = await legaPdfDeFactura(client({ data: null, error: { message: 'permission denied' }, status: 403 }), 42, '2026/a.pdf', V)
    expect(rez.ok).toBe(false)
    expect(rez.necunoscut).toBe(false)
    expect(rez.mesaj).toContain('NU a fost actualizată')
    expect(rez.mesaj).toContain('Emailul NU a fost trimis')
    expect(rez.mesaj).not.toContain('PDF generat')
  })

  it('eroare 5xx / fără status = necunoscut', async () => {
    for (const status of [500, 503, undefined, 0]) {
      const rez = await legaPdfDeFactura(client({ data: null, error: { message: 'timeout' }, status }), 42, '2026/a.pdf', V)
      expect(rez).toMatchObject({ ok: false, necunoscut: true })
      expect(rez.mesaj).toContain('nu știm dacă')
    }
  })

  it('excepție de rețea = necunoscut', async () => {
    const rez = await legaPdfDeFactura(client(() => Promise.reject(new Error('Failed to fetch'))), 42, '2026/a.pdf', V)
    expect(rez).toMatchObject({ ok: false, necunoscut: true })
    expect(rez.mesaj).toContain('Failed to fetch')
  })

  it('0 rânduri (versiune schimbată între timp / ștearsă / fără drept) = conflict, eșec sigur', async () => {
    for (const data of [[], null, undefined, [{ id: 42 }, { id: 43 }]]) {
      const rez = await legaPdfDeFactura(client({ data, error: null, status: 200 }), 42, '2026/a.pdf', V)
      expect(rez).toMatchObject({ ok: false, necunoscut: false, conflict: true })
      expect(rez.mesaj).toContain('modificată între timp')
    }
  })

  it('fără id sau fără versiune nu trimite nimic', async () => {
    const cl = client({ data: [{ id: 1 }], error: null, status: 200 })
    expect((await legaPdfDeFactura(cl, null, '2026/a.pdf', V)).ok).toBe(false)
    for (const v of [null, undefined, '', 0, {}]) expect((await legaPdfDeFactura(cl, 42, '2026/a.pdf', v)).ok).toBe(false)
    expect(cl.cereri).toHaveLength(0)
  })
})

// ── Obiect Storage unic per generare ──────────────────────────────────────────────────────────────────────────────────
const ID_A = '11111111-1111-4111-8111-111111111111'
const ID_B = '22222222-2222-4222-8222-222222222222'
const NUME = 'Factura_GAZPET_GAZ-9001_BENEFICIAR_TEST_01.12.2026.pdf'
// Ultimul segment al căii = numele scris pe NAS de container („Facturi <an>/” + numele din pdf_path).
const numeNas = cale => cale.split('/').pop()
const amana = () => { let res; const p = new Promise(r => { res = r }); return { p, res } }

// Server fals CU STARE: rândul facturii (CAS real pe updated_at) + bucketul (upsert:false refuză o cale existentă).
function serverStare({ row, obiecte = new Map(), poartaUpload = () => null, legare = null }) {
  const st = { row, obiecte, upload: [], sterse: [], legari: [] }
  const bucket = {
    upload: async (cale, blob, opt) => {
      st.upload.push({ cale, blob, opt })
      const p = poartaUpload(cale); if (p) await p
      if (st.obiecte.has(cale) && !opt?.upsert) return { data: null, error: { message: 'The resource already exists', statusCode: '409' } }
      st.obiecte.set(cale, blob)
      return { data: { path: cale }, error: null }
    },
    remove: async cai => {
      st.sterse.push(...cai)
      const data = cai.filter(c => st.obiecte.delete(c)).map(name => ({ name }))
      return { data, error: null }
    },
  }
  const client = {
    storage: { from: b => { st.bucket = b; return bucket } },
    from: tabel => {
      const c = { tabel, filtre: {} }
      const q = {
        update: p => { c.update = p; return q },
        eq: (k, v) => { c.filtre[k] = v; return q },
        select: async () => {
          st.legari.push(c)
          if (legare) return legare(c)
          const r = st.row
          if (r.id !== c.filtre.id || r.updated_at !== c.filtre.updated_at) return { data: [], error: null, status: 200 }
          Object.assign(r, c.update)
          return { data: [{ id: r.id }], error: null, status: 200 }
        },
      }
      return q
    },
  }
  return { client, st }
}

describe('idGenerareNou / caleUnicaPdf', () => {
  it('UUID aleator, diferit la fiecare apel; fără generator criptografic = refuz', () => {
    const a = idGenerareNou(), b = idGenerareNou()
    expect(a).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/)
    expect(a).not.toBe(b)
    expect(idGenerareNou({ getRandomValues: x => x.fill(255) })).toMatch(/^ffffffff-ffff-4fff-bfff-ffffffffffff$/)
    expect(() => idGenerareNou({})).toThrow()
    expect(() => idGenerareNou(null)).toThrow()
  })

  it('<an>/<id>/<nume>: numele (deci numele de pe NAS) rămâne exact cel dat', () => {
    const cale = caleUnicaPdf(2026, ID_A, NUME)
    expect(cale).toBe(`2026/${ID_A}/${NUME}`)
    expect(numeNas(cale)).toBe(NUME)
    expect(cale.split('/')[0]).toBe('2026')
  })

  it('intrări invalide = null (an, id, nume cu separatori / control / fără .pdf)', () => {
    for (const an of [null, undefined, '', '26', '20261', 'abcd', 2026.5]) expect(caleUnicaPdf(an, ID_A, NUME)).toBeNull()
    for (const id of [null, '', 'x', 'AAAAAAAA-AAAA-4AAA-8AAA-AAAAAAAAAAAA', `${ID_A}/..`, '../2026', `${ID_A}x`]) expect(caleUnicaPdf(2026, id, NUME)).toBeNull()
    for (const n of [null, '', '.pdf', 'a/b.pdf', 'a\\b.pdf', 'fara_extensie', 'a' + String.fromCharCode(10) + '.pdf', 'a' + String.fromCharCode(0) + '.pdf', 'x'.repeat(250) + '.pdf']) {
      expect(caleUnicaPdf(2026, ID_A, n)).toBeNull()
    }
  })
})

describe('urcaSiLeagaPdf', () => {
  const VECHI = '2026/Factura_vechi_test.pdf'
  const rand = () => ({ id: 42, updated_at: V, pdf_path: VECHI, nas_synced: true, nas_path: '/data/facturi/Facturi 2026/Factura_vechi_test.pdf' })

  it('urcă la calea unică cu upsert:false în facturi-emise, leagă rândul de ea (nas_synced:false), PDF-ul vechi rămâne', async () => {
    const blob = { pdf: 'nou' }, vechi = { pdf: 'vechi' }
    const { client, st } = serverStare({ row: rand(), obiecte: new Map([[VECHI, vechi]]) })
    const rez = await urcaSiLeagaPdf(client, { idFactura: 42, an: 2026, numeFisier: NUME, blob, versiune: V, idGen: ID_A })
    expect(rez).toEqual({ ok: true, cale: `2026/${ID_A}/${NUME}` })
    expect(st.bucket).toBe('facturi-emise')
    expect(st.upload).toEqual([{ cale: rez.cale, blob, opt: { contentType: 'application/pdf', upsert: false } }])
    expect(st.row).toMatchObject({ pdf_path: rez.cale, status: 'emisa', nas_synced: false })
    expect(st.legari[0].filtre).toEqual({ id: 42, updated_at: V })
    expect(st.obiecte.get(rez.cale)).toBe(blob)
    expect(st.obiecte.get(VECHI)).toBe(vechi)     // nu se șterge PDF-ul vechi după o legare reușită
    expect(st.sterse).toEqual([])
  })

  it('fără id generare explicit → UUID nou la fiecare generare (două generări = două căi, același nume pe NAS)', async () => {
    const { client, st } = serverStare({ row: rand() })
    const r1 = await urcaSiLeagaPdf(client, { idFactura: 42, an: 2026, numeFisier: NUME, blob: {}, versiune: V })
    st.row.updated_at = V
    const r2 = await urcaSiLeagaPdf(client, { idFactura: 42, an: 2026, numeFisier: NUME, blob: {}, versiune: V })
    expect(r1.ok && r2.ok).toBe(true)
    expect(r1.cale).not.toBe(r2.cale)
    expect(numeNas(r1.cale)).toBe(NUME)
    expect(numeNas(r2.cale)).toBe(NUME)
  })

  it('DOUĂ GENERĂRI CONCURENTE, cea veche termină ultima → pdf_path = PDF-ul bun, conținutul lui neatins, fișierul vechii generări șters', async () => {
    const poartaA = amana()
    const { client, st } = serverStare({
      row: { ...rand(), updated_at: 'v1' },
      obiecte: new Map([[VECHI, { pdf: 'vechi' }]]),
      poartaUpload: cale => (cale.includes(ID_A) ? poartaA.p : null),
    })
    const blobA = { pdf: 'A — date vechi' }, blobB = { pdf: 'B — date noi' }
    // A a salvat versiunea v1 și urcă (upload-ul lui A întârzie)
    const pA = urcaSiLeagaPdf(client, { idFactura: 42, an: 2026, numeFisier: NUME, blob: blobA, versiune: 'v1', idGen: ID_A })
    await Promise.resolve()
    // între timp B salvează (v2), urcă și leagă
    st.row.updated_at = 'v2'
    const rB = await urcaSiLeagaPdf(client, { idFactura: 42, an: 2026, numeFisier: NUME, blob: blobB, versiune: 'v2', idGen: ID_B })
    expect(rB.ok).toBe(true)
    // abia acum termină upload-ul lui A
    poartaA.res()
    const rA = await pA
    expect(rA).toMatchObject({ ok: false, etapa: 'legare', necunoscut: false, conflict: true, sters: true })
    expect(rA.mesaj).toContain('Emailul NU a fost trimis')
    expect(rA.mesaj).toContain('PDF-ul legat înainte de factură a rămas neatins')
    expect(st.row.pdf_path).toBe(rB.cale)
    expect(st.obiecte.get(rB.cale)).toBe(blobB)                 // conținutul PDF-ului bun neatins
    expect(st.obiecte.has(rA.cale)).toBe(false)                 // fișierul generării vechi, șters
    expect(st.sterse).toEqual([rA.cale])                        // și DOAR el
    expect(st.obiecte.get(VECHI)).toEqual({ pdf: 'vechi' })     // PDF-ul legat înainte de ambele: neatins
    expect(numeNas(rA.cale)).toBe(numeNas(rB.cale))             // pe NAS: același nume ca înainte
  })

  it('legare refuzată sigur (403) → se șterge doar fișierul acestei generări', async () => {
    const { client, st } = serverStare({ row: rand(), obiecte: new Map([[VECHI, 'v']]), legare: () => ({ data: null, error: { message: 'permission denied' }, status: 403 }) })
    const rez = await urcaSiLeagaPdf(client, { idFactura: 42, an: 2026, numeFisier: NUME, blob: 'b', versiune: V, idGen: ID_A })
    expect(rez).toMatchObject({ ok: false, etapa: 'legare', necunoscut: false, sters: true })
    expect(st.sterse).toEqual([`2026/${ID_A}/${NUME}`])
    expect(st.obiecte.get(VECHI)).toBe('v')
  })

  it('legare NECUNOSCUTĂ (rețea / 5xx) → fișierul NU se șterge (poate rândul arată deja spre el)', async () => {
    for (const legare of [() => Promise.reject(new Error('Failed to fetch')), () => ({ data: null, error: { message: 'timeout' }, status: 504 })]) {
      const { client, st } = serverStare({ row: rand(), legare })
      const rez = await urcaSiLeagaPdf(client, { idFactura: 42, an: 2026, numeFisier: NUME, blob: 'b', versiune: V, idGen: ID_A })
      expect(rez).toMatchObject({ ok: false, etapa: 'legare', necunoscut: true, sters: false })
      expect(st.sterse).toEqual([])
      expect(st.obiecte.has(rez.cale)).toBe(true)
    }
  })

  it('ștergerea refuzată / aruncată nu schimbă rezultatul (best-effort)', async () => {
    const { client, st } = serverStare({ row: { ...rand(), updated_at: 'altceva' } })
    const b = client.storage.from('facturi-emise')
    b.remove = async () => { throw new Error('rețea') }
    const rez = await urcaSiLeagaPdf(client, { idFactura: 42, an: 2026, numeFisier: NUME, blob: 'b', versiune: V, idGen: ID_A })
    expect(rez).toMatchObject({ ok: false, conflict: true, sters: false })
    expect(st.row.pdf_path).toBe(VECHI)
  })

  it('upload eșuat (inclusiv cale existentă cu upsert:false) → fără legare, fără ștergere, rândul neatins', async () => {
    const cale = `2026/${ID_A}/${NUME}`
    const { client, st } = serverStare({ row: rand(), obiecte: new Map([[cale, 'existent']]) })
    const rez = await urcaSiLeagaPdf(client, { idFactura: 42, an: 2026, numeFisier: NUME, blob: 'nou', versiune: V, idGen: ID_A })
    expect(rez).toMatchObject({ ok: false, etapa: 'upload', necunoscut: false })   // 409 = refuz sigur
    expect(rez.mesaj).toContain('NU a fost urcat')
    expect(st.obiecte.get(cale)).toBe('existent')
    expect(st.legari).toHaveLength(0)
    expect(st.sterse).toEqual([])
    expect(st.row.pdf_path).toBe(VECHI)
    // rețea (excepție) / 5xx / fără status = NECUNOSCUT (L05): „nu a fost confirmată”, fără legare, fără ștergere
    const variante = [
      async () => { throw new Error('Failed to fetch') },
      async () => ({ data: null, error: { message: 'gateway', statusCode: '504' } }),
      async () => ({ data: null, error: { message: 'internal', status: 500 } }),
      async () => ({ data: null, error: { message: 'fără status' } }),
      async () => null,
    ]
    for (const upload of variante) {
      const { client: c2, st: s2 } = serverStare({ row: rand() })
      c2.storage.from('facturi-emise').upload = upload
      const r2 = await urcaSiLeagaPdf(c2, { idFactura: 42, an: 2026, numeFisier: NUME, blob: 'b', versiune: V, idGen: ID_A })
      expect(r2).toMatchObject({ ok: false, etapa: 'upload', necunoscut: true })
      expect(r2.mesaj).toContain('nu a fost confirmată')
      expect(r2.mesaj).toContain('emailul NU a fost trimis')
      expect(s2.legari).toHaveLength(0)
      expect(s2.sterse).toEqual([])
    }
    // 403 cu status numeric = refuz sigur
    const { client: c3 } = serverStare({ row: rand() })
    c3.storage.from('facturi-emise').upload = async () => ({ data: null, error: { message: 'denied', status: 403 } })
    expect(await urcaSiLeagaPdf(c3, { idFactura: 42, an: 2026, numeFisier: NUME, blob: 'b', versiune: V, idGen: ID_A })).toMatchObject({ etapa: 'upload', necunoscut: false })
  })

  it('fără id factură / versiune / cale validă → nu urcă nimic', async () => {
    const cazuri = [
      { idFactura: null, an: 2026, numeFisier: NUME, versiune: V, idGen: ID_A },
      { idFactura: 42, an: 2026, numeFisier: NUME, versiune: null, idGen: ID_A },
      { idFactura: 42, an: 2026, numeFisier: 'GAZ/1.pdf', versiune: V, idGen: ID_A },
      { idFactura: 42, an: 'x', numeFisier: NUME, versiune: V, idGen: ID_A },
      { idFactura: 42, an: 2026, numeFisier: NUME, versiune: V, idGen: 'nu-e-uuid' },
    ]
    for (const c of cazuri) {
      const { client, st } = serverStare({ row: rand() })
      expect(await urcaSiLeagaPdf(client, { ...c, blob: 'b' })).toMatchObject({ ok: false, etapa: 'pregatire' })
      expect(st.upload).toHaveLength(0)
      expect(st.legari).toHaveLength(0)
    }
  })
})

describe('versiuneSalvata', () => {
  it('ia updated_at întors de server (obiect sau listă cu exact un rând)', () => {
    expect(versiuneSalvata({ id: 1, updated_at: V })).toBe(V)
    expect(versiuneSalvata([{ id: 1, updated_at: V }])).toBe(V)
    expect(versiuneSalvata([])).toBeNull()
    expect(versiuneSalvata([{ updated_at: V }, { updated_at: V }])).toBeNull()
    expect(versiuneSalvata({ id: 1 })).toBeNull()
    expect(versiuneSalvata({ id: 1, updated_at: '' })).toBeNull()
    expect(versiuneSalvata(null)).toBeNull()
  })
})
