// Handlerele edge-urilor contab-expert-propune / -reia / -fisier (supabase/functions/_shared/contabExpertHandler.mjs) cu dependențele SIMULATE: auth, drepturi,
// storage, RPC-urile de staging. Așteptările vin din spec (§3 ordinea creare → parser, §8 fișa a–e) și din contractul RPC-urilor (migrarea 20270301a), scrise de mână.
// Fără date reale.
import { describe, it, expect } from 'vitest'
import * as XLSX_mod from 'xlsx-js-style'
import { propune, reia, fisier, poartaPropune, felEroareRpc, BUCKET, CAPABILITATE_PROPUNE } from '../supabase/functions/_shared/contabExpertHandler.mjs'
import { ANTET_1, ANTET_2 } from '../supabase/functions/_shared/wmeAnalizaDescriptiva.mjs'

const XLSX = XLSX_mod.default ?? XLSX_mod
const UID = '00000000-0000-4000-8000-00000000c0de', CER = 'a0000000-0000-4000-8000-000000000001'
const R = (nr, extra = {}) => Object.assign([nr, 'F' + nr, '0' + ((nr % 9) + 1) + '.10.2026', 'FURNIZOR ' + nr, 'ART', 'G', 'ORSOVA', null, 100, null, '628', null], extra)
function xlsx(aoa) {
  const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(aoa), 'Sheet1')
  return new Uint8Array(XLSX.write(wb, { type: 'array', bookType: 'xlsx' }))
}
const BUN = xlsx([[...ANTET_1], [...ANTET_2], R(1), R(2, { 8: 50.25 })])
const RAU = xlsx([[...ANTET_1], [...ANTET_2], R(1), ['Observatii', 'x']])
const sha = async b => { const { createHash } = await import('node:crypto'); return createHash('sha256').update(b).digest() }

// dependențele simulate: înregistrează apelurile; răspunsurile RPC pot fi programate pe nume
function deps({ owner = false, acces = [{ module: CAPABILITATE_PROPUNE, access_level: 'editor' }], user = UID, rpc = {}, upload = { error: null }, fisierStorage = null } = {}) {
  const apeluri = [], sterse = [], urcate = []
  const d = {
    apeluri, sterse, urcate,
    getUser: async () => (user === 'eroare5xx' ? { error: { status: 503 } } : user === 'eroare4xx' ? { error: { status: 401 } } : { data: { user: user ? { id: user } : null } }),
    profil: async () => ({ data: { is_owner: owner } }),
    acces: async () => ({ data: acces }),
    sha256: async b => sha(b),
    uuid: () => '11111111-1111-4111-8111-111111111111',
    urca: async (bucket, cale, b) => { urcate.push({ bucket, cale, n: b.length }); return upload },
    sterge: async (bucket, cale) => { sterse.push(cale); return { error: null } },
    descarca: async (bucket, cale) => fisierStorage ? { data: fisierStorage } : { error: { message: 'lipsa' } },
    rpcServer: async (nume, args) => { apeluri.push({ nume, args }); const f = rpc[nume]; return typeof f === 'function' ? f(args, apeluri) : (f ?? { data: { ok: true } }) },
    rpcUtilizator: async (nume, args) => { apeluri.push({ nume, args }); const f = rpc[nume]; return typeof f === 'function' ? f(args) : (f ?? { data: { ok: true } }) },
    semneaza: async (bucket, cale, sec) => ({ data: { signedUrl: `https://x/${bucket}/${cale}?t=${sec}` } }),
    citesteWorkbook: b => XLSX.read(b, { type: 'array', cellStyles: true, cellNF: true }),
  }
  return d
}
const cerere = (extra = {}) => ({ luna: '2026-10-01', varianta: 'intermediar', perioada_pana: '2026-10-22', cerere_id: CER, fisier_nume: 'export.xlsx', bytes: BUN, ...extra })
const RPC_OK = {
  contab_expert_intern_creeaza: { data: { ok: true, import_id: 7, stare: 'procesare', existent: false } },
  contab_expert_intern_adauga_sursa: { data: { ok: true, inserate: 2, existente: 0 } },
  contab_expert_intern_sigileaza: { data: { ok: true, stare: 'propus', snapshot_hash: 'f'.repeat(64), nr_linii: 2, blocante: [], avertismente: [{ cod: 'storno', nr: 0 }] } },
}

describe('poarta (d): JWT + capabilitatea din BD', () => {
  it('fără JWT 401; auth 4xx 401; auth 5xx 503; fără capabilitate 403; owner trece; editor pe cheia exactă trece; viewer nu', async () => {
    expect((await poartaPropune('', deps())).raspuns.status).toBe(401)
    expect((await poartaPropune('j', deps({ user: 'eroare4xx' }))).raspuns.status).toBe(401)
    expect((await poartaPropune('j', deps({ user: 'eroare5xx' }))).raspuns.status).toBe(503)
    expect((await poartaPropune('j', deps({ acces: [] }))).raspuns.body.cod).toBe('fara_drept_propune')
    expect((await poartaPropune('j', deps({ acces: [{ module: CAPABILITATE_PROPUNE, access_level: 'viewer' }] }))).raspuns.status).toBe(403)
    expect((await poartaPropune('j', deps({ acces: [{ module: 'financiar.contab_activeaza', access_level: 'admin' }] }))).raspuns.status).toBe(403)
    expect((await poartaPropune('j', deps({ owner: true, acces: [] }))).uid).toBe(UID)
    expect((await poartaPropune('j', deps())).uid).toBe(UID)
  })
  it('felEroareRpc: 4xx / SQLSTATE determinist = cert; 5xx / rețea = necunoscut', () => {
    expect(felEroareRpc({ error: { status: 400 } })).toBe('cert'); expect(felEroareRpc({ error: { code: '42501' } })).toBe('cert'); expect(felEroareRpc({ error: { code: 'CT409' } })).toBe('cert')
    expect(felEroareRpc({ error: { status: 503 } })).toBe('necunoscut'); expect(felEroareRpc({ error: { message: 'fetch failed' } })).toBe('necunoscut'); expect(felEroareRpc({ data: 1 })).toBeNull()
  })
})

describe('propune: ordinea creare → parser, idempotență, refuzuri', () => {
  it('fișier bun: upload → creeaza → lot → sigileaza; răspuns 200 propus; nimic șters', async () => {
    const d = deps({ rpc: RPC_OK })
    const r = await propune({ jwt: 'j', cerere: cerere() }, d)
    expect(r.status).toBe(200); expect(r.body).toMatchObject({ ok: true, cod: 'propus', import_id: 7, nr_linii: 2, inserate: 2 })
    expect(d.urcate).toEqual([{ bucket: BUCKET, cale: 'GAZPET/2026-10/11111111-1111-4111-8111-111111111111.xlsx', n: BUN.length }])
    expect(d.apeluri.map(a => a.nume)).toEqual(['contab_expert_intern_creeaza', 'contab_expert_intern_adauga_sursa', 'contab_expert_intern_sigileaza'])
    const c = d.apeluri[0].args
    expect(c).toMatchObject({ p_actor: UID, p_cerere_id: CER, p_luna: '2026-10-01', p_varianta: 'intermediar', p_perioada_pana: '2026-10-22', p_fisier_nume: 'export.xlsx', p_gmail_message_id: null })
    expect(c.p_sha256_fisier).toMatch(/^[0-9a-f]{64}$/); expect(c.p_storage_path).toBe(d.urcate[0].cale)
    expect(d.apeluri[1].args.p_batch.length).toBe(2); expect(d.apeluri[2].args.p_manifest).toMatchObject({ nr_linii: 2, suma_chelt: '150.2500', sha256_fisier: c.p_sha256_fisier })
    expect(d.sterse).toEqual([])
  })
  it('final: perioada_pana nu se cere și se trimite NULL', async () => {
    const d = deps({ rpc: RPC_OK })
    const r = await propune({ jwt: 'j', cerere: cerere({ varianta: 'final', perioada_pana: undefined }) }, d)
    expect(r.status).toBe(200); expect(d.apeluri[0].args.p_perioada_pana).toBeNull()
  })
  it('cerere invalidă (luna, varianta, cerere_id, nume, fișier gol) = 400 ÎNAINTE de orice efect', async () => {
    for (const [c, camp] of [[cerere({ luna: '2026-10-05' }), 'luna'], [cerere({ varianta: 'legacy' }), 'varianta'], [cerere({ perioada_pana: null }), 'perioada_pana'], [cerere({ cerere_id: '7' }), 'cerere_id'],
      [cerere({ fisier_nume: 'export.xls' }), 'fisier_nume'], [cerere({ bytes: new Uint8Array(0) }), 'fisier'], [cerere({ gmail_message_id: 'a b' }), 'gmail_message_id']]) {
      const d = deps({ rpc: RPC_OK })
      const r = await propune({ jwt: 'j', cerere: c }, d)
      expect([r.status, r.body.camp]).toEqual([400, camp]); expect(d.urcate.length + d.apeluri.length).toBe(0)
    }
  })
  it('arhivă respinsă (nu e xlsx) = 422 fisier_respins, nimic urcat, nimic în BD', async () => {
    const d = deps({ rpc: RPC_OK })
    const r = await propune({ jwt: 'j', cerere: cerere({ bytes: new Uint8Array([1, 2, 3, 4, 5, 6]) }) }, d)
    expect(r.status).toBe(422); expect(r.body.cod).toBe('fisier_respins'); expect(d.urcate.length + d.apeluri.length).toBe(0)
  })
  it('fișier prea mare = 413 înaintea upload-ului', async () => {
    const d = deps({ rpc: RPC_OK })
    const r = await propune({ jwt: 'j', cerere: cerere({ bytes: new Uint8Array(10 * 1024 * 1024 + 1) }) }, d)
    expect(r.status).toBe(413); expect(d.urcate.length).toBe(0)
  })
  it('refuzuri deterministe ale creării (FISIER_DUPLICAT / CONFLICT_CERERE / DREPT_LIPSA / FLUX_INACTIV): obiectul urcat se șterge, nimic parsat', async () => {
    for (const [cod, st] of [['FISIER_DUPLICAT', 409], ['CONFLICT_CERERE', 409], ['DREPT_LIPSA', 403], ['FLUX_INACTIV', 409]]) {
      const d = deps({ rpc: { ...RPC_OK, contab_expert_intern_creeaza: { data: { ok: false, cod, mesaj: 'm' } } } })
      const r = await propune({ jwt: 'j', cerere: cerere() }, d)
      expect([r.status, r.body.cod]).toEqual([st, cod]); expect(d.sterse).toEqual([d.urcate[0].cale]); expect(d.apeluri.length).toBe(1)
    }
  })
  it('creare cu rezultat NECUNOSCUT (5xx): 503 necunoscut, obiectul NU se șterge (L05)', async () => {
    const d = deps({ rpc: { ...RPC_OK, contab_expert_intern_creeaza: { error: { status: 503, message: 'gateway' } } } })
    const r = await propune({ jwt: 'j', cerere: cerere() }, d)
    expect([r.status, r.body.cod]).toEqual([503, 'necunoscut']); expect(d.sterse).toEqual([])
  })
  it('aceeași cerere deja creată (existent): procesare → continuă parsarea; propus → 200 existent fără alt lot; obiectul nou se șterge', async () => {
    const d1 = deps({ rpc: { ...RPC_OK, contab_expert_intern_creeaza: { data: { ok: true, import_id: 7, stare: 'procesare', existent: true } } } })
    const r1 = await propune({ jwt: 'j', cerere: cerere() }, d1)
    expect(r1.status).toBe(200); expect(d1.sterse.length).toBe(1); expect(d1.apeluri.map(a => a.nume)).toContain('contab_expert_intern_sigileaza')
    const d2 = deps({ rpc: { ...RPC_OK, contab_expert_intern_creeaza: { data: { ok: true, import_id: 7, stare: 'propus', existent: true } } } })
    const r2 = await propune({ jwt: 'j', cerere: cerere() }, d2)
    expect(r2.body).toMatchObject({ cod: 'existent', import_id: 7, stare: 'propus' }); expect(d2.apeluri.length).toBe(1)
  })
  it('parserul refuză (rând necunoscut) DUPĂ creare → intern_invalideaza cu identitatea edge-ului, 422 INVALID', async () => {
    const d = deps({ rpc: { ...RPC_OK, contab_expert_intern_invalideaza: { data: { ok: true } } } })
    const r = await propune({ jwt: 'j', cerere: cerere({ bytes: RAU }) }, d)
    expect([r.status, r.body.cod, r.body.import_id]).toEqual([422, 'INVALID', 7]); expect(r.body.motiv).toMatch(/rand necunoscut la 4/)
    const inv = d.apeluri.find(a => a.nume === 'contab_expert_intern_invalideaza')
    expect(inv.args).toMatchObject({ p_import_id: 7, p_identitate_tehnica: 'edge:contab-expert-propune', p_actor: UID }); expect(inv.args.p_raport.probleme[0]).toMatch(/rand necunoscut/)
    expect(d.apeluri.some(a => a.nume === 'contab_expert_intern_adauga_sursa')).toBe(false); expect(d.sterse).toEqual([])
  })
  it('fișier corupt (SheetJS aruncă) după creare → invalidat durabil', async () => {
    const d = deps({ rpc: { ...RPC_OK, contab_expert_intern_invalideaza: { data: { ok: true } } } })
    d.citesteWorkbook = () => { throw new Error('zip corupt') }
    const r = await propune({ jwt: 'j', cerere: cerere() }, d)
    expect([r.status, r.body.cod]).toEqual([422, 'INVALID']); expect(r.body.motiv).toMatch(/corupt/)
  })
  it('lot refuzat de BD (RAND_INVALID) → invalidat; lot cu rezultat necunoscut → 503, importul rămâne în procesare (fără invalidare)', async () => {
    const d = deps({ rpc: { ...RPC_OK, contab_expert_intern_adauga_sursa: { data: { ok: false, cod: 'RAND_INVALID', mesaj: 'x' } }, contab_expert_intern_invalideaza: { data: { ok: true } } } })
    const r = await propune({ jwt: 'j', cerere: cerere() }, d)
    expect([r.status, r.body.cod]).toEqual([422, 'INVALID']); expect(d.apeluri.map(a => a.nume)).toContain('contab_expert_intern_invalideaza')
    const d2 = deps({ rpc: { ...RPC_OK, contab_expert_intern_adauga_sursa: { error: { message: 'fetch failed' } } } })
    const r2 = await propune({ jwt: 'j', cerere: cerere() }, d2)
    expect([r2.status, r2.body.cod, r2.body.pas]).toEqual([503, 'necunoscut', 'adauga_sursa']); expect(d2.apeluri.some(a => a.nume === 'contab_expert_intern_invalideaza')).toBe(false)
  })
  it('sigilarea întoarce INVALID (controalele din SQL) → 422 cu problemele, fără altă invalidare', async () => {
    const d = deps({ rpc: { ...RPC_OK, contab_expert_intern_sigileaza: { data: { ok: false, cod: 'INVALID', probleme: ['sumele recalculate difera de manifest'] } } } })
    const r = await propune({ jwt: 'j', cerere: cerere() }, d)
    expect([r.status, r.body.cod]).toEqual([422, 'INVALID']); expect(r.body.probleme[0]).toMatch(/sumele/); expect(d.apeluri.some(a => a.nume === 'contab_expert_intern_invalideaza')).toBe(false)
  })
  it('loturile: un fișier cu 1203 linii → 3 apeluri adauga_sursa (500 / 500 / 203), în ordine', async () => {
    const aoa = [[...ANTET_1], [...ANTET_2]]; for (let i = 1; i <= 1203; i++) aoa.push(R(i))
    const d = deps({ rpc: { ...RPC_OK, contab_expert_intern_adauga_sursa: args => ({ data: { ok: true, inserate: args.p_batch.length, existente: 0 } }) } })
    const r = await propune({ jwt: 'j', cerere: cerere({ bytes: xlsx(aoa) }) }, d)
    expect(r.status).toBe(200); expect(r.body.inserate).toBe(1203)
    expect(d.apeluri.filter(a => a.nume === 'contab_expert_intern_adauga_sursa').map(a => a.args.p_batch.length)).toEqual([500, 500, 203])
  })
})

describe('reia: tentativa + fișierul din storage', () => {
  const TENT = { data: { ok: true, import_id: 9, stare: 'procesare', existent: false, storage_path: 'GAZPET/2026-10/11111111-1111-4111-8111-111111111111.xlsx', sha256_fisier: null } }
  it('tentativă → descarcă → verifică sha → lot → sigilează', async () => {
    const h = Buffer.from(await sha(BUN)).toString('hex')
    const d = deps({ fisierStorage: BUN, rpc: { ...RPC_OK, contab_expert_intern_tentativa: { data: { ...TENT.data, sha256_fisier: h } } } })
    const r = await reia({ jwt: 'j', cerere: { sursa_id: 3, cerere_id: CER } }, d)
    expect(r.status).toBe(200); expect(r.body).toMatchObject({ cod: 'propus', import_id: 9 })
    expect(d.apeluri.map(a => a.nume)).toEqual(['contab_expert_intern_tentativa', 'contab_expert_intern_adauga_sursa', 'contab_expert_intern_sigileaza'])
    expect(d.apeluri[0].args).toEqual({ p_actor: UID, p_sursa_id: 3, p_cerere_id: CER })
  })
  it('sha diferit față de importul sursă → invalidat (edge:contab-expert-reia), 422', async () => {
    const d = deps({ fisierStorage: BUN, rpc: { ...RPC_OK, contab_expert_intern_tentativa: { data: { ...TENT.data, sha256_fisier: 'b'.repeat(64) } }, contab_expert_intern_invalideaza: { data: { ok: true } } } })
    const r = await reia({ jwt: 'j', cerere: { sursa_id: 3, cerere_id: CER } }, d)
    expect([r.status, r.body.cod]).toEqual([422, 'INVALID']); expect(d.apeluri.find(a => a.nume === 'contab_expert_intern_invalideaza').args.p_identitate_tehnica).toBe('edge:contab-expert-reia')
  })
  it('fișierul nu se poate citi → invalidat, 502; sursa_id / cerere_id greșite → 400; STARE_INVALIDA → 409; fără drept → 403', async () => {
    const d = deps({ rpc: { ...RPC_OK, contab_expert_intern_tentativa: { data: { ...TENT.data, sha256_fisier: 'b'.repeat(64) } }, contab_expert_intern_invalideaza: { data: { ok: true } } } })
    expect((await reia({ jwt: 'j', cerere: { sursa_id: 3, cerere_id: CER } }, d)).status).toBe(502)
    expect((await reia({ jwt: 'j', cerere: { sursa_id: '3', cerere_id: CER } }, deps())).status).toBe(400)
    expect((await reia({ jwt: 'j', cerere: { sursa_id: 3, cerere_id: CER } }, deps({ rpc: { contab_expert_intern_tentativa: { data: { ok: false, cod: 'STARE_INVALIDA' } } } }))).status).toBe(409)
    expect((await reia({ jwt: 'j', cerere: { sursa_id: 3, cerere_id: CER } }, deps({ acces: [] }))).status).toBe(403)
  })
  it('P2 (Jakarinos #1425 r1): invalidarea refuzată de BD ({ok:false}) nu e prezentată ca invalid durabil — sha diferit → 500 invalidare_neconfirmata; fișier necitibil → 503 invalidat:false', async () => {
    const REFUZ = { data: { ok: false, cod: 'STARE_INVALIDA', mesaj: 'doar un import in procesare se poate invalida' } }
    const d = deps({ fisierStorage: BUN, rpc: { ...RPC_OK, contab_expert_intern_tentativa: { data: { ...TENT.data, sha256_fisier: 'b'.repeat(64) } }, contab_expert_intern_invalideaza: REFUZ } })
    const r = await reia({ jwt: 'j', cerere: { sursa_id: 3, cerere_id: CER } }, d)
    expect([r.status, r.body.cod, r.body.cod_bd]).toEqual([500, 'invalidare_neconfirmata', 'STARE_INVALIDA'])
    const d2 = deps({ rpc: { ...RPC_OK, contab_expert_intern_tentativa: { data: { ...TENT.data, sha256_fisier: 'b'.repeat(64) } }, contab_expert_intern_invalideaza: REFUZ } })
    const r2 = await reia({ jwt: 'j', cerere: { sursa_id: 3, cerere_id: CER } }, d2)
    expect([r2.status, r2.body.cod, r2.body.invalidat]).toEqual([503, 'fisier_necitibil', false])
    const d3 = deps({ rpc: { ...RPC_OK, contab_expert_intern_tentativa: { data: { ...TENT.data, sha256_fisier: 'b'.repeat(64) } }, contab_expert_intern_invalideaza: { data: { ok: true } } } })
    expect((await reia({ jwt: 'j', cerere: { sursa_id: 3, cerere_id: CER } }, d3)).body).toMatchObject({ cod: 'fisier_necitibil', invalidat: true })
  })
  it('P2: parserul refuză și invalidarea întoarce {ok:false} → 500 invalidare_neconfirmata (nu 422 INVALID)', async () => {
    const d = deps({ rpc: { ...RPC_OK, contab_expert_intern_invalideaza: { data: { ok: false, cod: 'CERERE_INVALIDA', mesaj: 'motiv lipsa' } } } })
    const r = await propune({ jwt: 'j', cerere: cerere({ bytes: RAU }) }, d)
    expect([r.status, r.body.cod, r.body.cod_bd]).toEqual([500, 'invalidare_neconfirmata', 'CERERE_INVALIDA'])
  })
})

describe('fisier: URL semnat doar după dreptul din BD', () => {
  it('drept OK → url semnat 60 s pe EXACT calea din BD; refuzuri', async () => {
    const d = deps({ rpc: { contab_expert_fisier_drept: { data: { ok: true, storage_path: 'GAZPET/2026-10/11111111-1111-4111-8111-111111111111.xlsx', fisier_nume: 'x.xlsx' } } } })
    const r = await fisier({ jwt: 'j', cerere: { import_id: 7 } }, d)
    expect(r.status).toBe(200); expect(r.body.url).toContain('/contabilitate/GAZPET/2026-10/11111111-1111-4111-8111-111111111111.xlsx?t=60'); expect(r.body.expira_in_sec).toBe(60)
    expect((await fisier({ jwt: '', cerere: { import_id: 7 } }, d)).status).toBe(401)
    expect((await fisier({ jwt: 'j', cerere: { import_id: 'x' } }, d)).status).toBe(400)
    expect((await fisier({ jwt: 'j', cerere: { import_id: 7 } }, deps({ rpc: { contab_expert_fisier_drept: { data: { ok: false, cod: 'DREPT_LIPSA' } } } }))).status).toBe(403)
    expect((await fisier({ jwt: 'j', cerere: { import_id: 7 } }, deps({ rpc: { contab_expert_fisier_drept: { data: { ok: false, cod: 'STARE_INVALIDA' } } } }))).status).toBe(404)
    expect((await fisier({ jwt: 'j', cerere: { import_id: 7 } }, deps({ rpc: { contab_expert_fisier_drept: { data: { ok: true, storage_path: '../x.xlsx' } } } }))).status).toBe(422)
    expect((await fisier({ jwt: 'j', cerere: { import_id: 7 } }, deps({ rpc: { contab_expert_fisier_drept: { error: { status: 503 } } } }))).status).toBe(503)
  })
})
