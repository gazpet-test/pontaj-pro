// Logica edge-ului contab-expert-mail (supabase/functions/_shared/contabExpertMail.mjs) cu Gmail, auth, storage și RPC-urile SIMULATE. Așteptările vin din
// brief-ul owner-ului (06.12.2026: mailul → import ÎN AȘTEPTARE, fără activare automată) și din contractul RPC-urilor (20270208a / 1c). Fără date reale.
import { describe, it, expect } from 'vitest'
import * as XLSX_mod from 'xlsx-js-style'
import { cauta, preia, cron, descrieMesaj, interogareGmail, uuidDinSha, cheiMesaj, perioadaPanaDinMail, IDENTITATE_MAIL, DE_LA_IMPLICIT } from '../supabase/functions/_shared/contabExpertMail.mjs'
import { propuneCaActor, CAPABILITATE_PROPUNE } from '../supabase/functions/_shared/contabExpertHandler.mjs'
import { ANTET_1, ANTET_2 } from '../supabase/functions/_shared/wmeAnalizaDescriptiva.mjs'

const XLSX = XLSX_mod.default ?? XLSX_mod
const UID = '00000000-0000-4000-8000-00000000c0de', AUTO = '00000000-0000-4000-8000-00000000a070', CER = 'a0000000-0000-4000-8000-000000000001'
const R = (nr, extra = {}) => Object.assign([nr, 'F' + nr, '0' + ((nr % 9) + 1) + '.10.2026', 'FURNIZOR ' + nr, 'ART', 'G', 'ORSOVA', null, 100, null, '628', null], extra)
function xlsx(aoa) { const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(aoa), 'Sheet1'); return new Uint8Array(XLSX.write(wb, { type: 'array', bookType: 'xlsx' })) }
const BUN = xlsx([[...ANTET_1], [...ANTET_2], R(1), R(2, { 8: 50.25 })])
const sha = async b => { const { createHash } = await import('node:crypto'); return createHash('sha256').update(b).digest() }
const T_OCT = Date.UTC(2026, 9, 22, 9, 0, 0)   // 22.10.2026 09:00 UTC = 12:00 București
const MSG = (id, subiect, { data = T_OCT, atas = [{ filename: 'export.xlsx', attachmentId: 'ATT1', size: 1234 }], from = 'Contabilitate <contab@exemplu.ro>' } = {}) => ({
  id, internalDate: String(data), payload: { mimeType: 'multipart/mixed', headers: [{ name: 'Subject', value: subiect }, { name: 'From', value: from }],
    parts: [{ mimeType: 'text/plain', body: { data: 'YWJj' } }, ...atas.map(a => ({ filename: a.filename, mimeType: 'application/octet-stream', body: { attachmentId: a.attachmentId, size: a.size } }))] } })
const S_OCT = 'export WinMentor (Analiza Descriptivă) – OCTOMBRIE 2026 VARIANTA INTERMEDIARA', S_SEP = 'export WinMentor (Analiza Descriptiva) - SEPTEMBRIE 2026 VARIANTA FINALA'

function deps({ owner = false, acces = [{ module: CAPABILITATE_PROPUNE, access_level: 'editor' }], user = UID, rpc = {}, mesaje = {}, lista = null, upload = { error: null }, context = null, stari = [] } = {}) {
  const apeluri = [], urcate = [], sterse = []
  return {
    apeluri, urcate, sterse,
    getUser: async () => ({ data: { user: user ? { id: user } : null } }),
    profil: async () => ({ data: { is_owner: owner } }), acces: async () => ({ data: acces }),
    sha256: b => sha(b), uuid: () => '11111111-1111-4111-8111-111111111111',
    urca: async (bucket, cale, b) => { urcate.push({ cale, n: b.length }); return typeof upload === 'function' ? upload(cale) : upload },
    sterge: async (bucket, cale) => { sterse.push(cale); return { error: null } },
    rpcServer: async (nume, args) => {
      apeluri.push({ nume, args })
      if (nume === 'contab_expert_intern_mail_context') return context ?? { data: { ok: true, flux_activ: true, automat_profile_id: AUTO, automat_poate_propune: true } }
      if (nume === 'contab_expert_intern_mail_stari') return { data: { ok: true, stari: stari.filter(s => args.p_ids.includes(s.gmail_message_id)) } }
      const f = rpc[nume]; return typeof f === 'function' ? f(args, apeluri) : (f ?? { data: { ok: true } })
    },
    citesteWorkbook: b => XLSX.read(b, { type: 'array', cellStyles: true, cellNF: true }),
    gmail: { lista: async () => lista ?? Object.keys(mesaje), mesaj: async id => { if (!mesaje[id]) throw new Error('404'); return mesaje[id] }, atasament: async () => BUN },
  }
}
const RPC_OK = {
  contab_expert_intern_creeaza: args => ({ data: { ok: true, import_id: 7, stare: 'procesare', existent: false, _args: args } }),
  contab_expert_intern_adauga_sursa: { data: { ok: true, inserate: 2, existente: 0 } },
  contab_expert_intern_sigileaza: { data: { ok: true, stare: 'propus', snapshot_hash: 'f'.repeat(64), nr_linii: 2, blocante: [], avertismente: [] } },
}

describe('descrierea mesajului (conținut extern → date)', () => {
  it('subiect recunoscut + un xlsx = potrivit; luna / varianta din subiect; domeniul expeditorului, nu adresa', () => {
    const m = descrieMesaj(MSG('m1', S_OCT))
    expect(m).toMatchObject({ id: 'm1', luna: '2026-10-01', varianta: 'intermediar', potrivit: true, motiv: null, expeditor_domeniu: 'exemplu.ro', subiect: S_OCT })
    expect(m.atasament).toMatchObject({ nume: 'export.xlsx', attachmentId: 'ATT1' }); expect(m.data).toBe('2026-10-22T09:00:00.000Z')
    expect(descrieMesaj(MSG('m2', S_SEP))).toMatchObject({ luna: '2026-09-01', varianta: 'final', potrivit: true })
  })
  it('nepotrivit: subiect străin, fără xlsx, două xlsx, prea mare, id greșit, fără dată — cu motiv', () => {
    expect(descrieMesaj(MSG('m3', 'Factura 123')).motiv).toMatch(/subiectul/)
    expect(descrieMesaj(MSG('m4', S_OCT, { atas: [{ filename: 'export.pdf', attachmentId: 'A', size: 1 }] })).motiv).toMatch(/fara atasament/)
    expect(descrieMesaj(MSG('m5', S_OCT, { atas: [{ filename: 'a.xlsx', attachmentId: 'A', size: 1 }, { filename: 'b.XLSX', attachmentId: 'B', size: 1 }] })).motiv).toMatch(/2 atasamente/)
    expect(descrieMesaj(MSG('m6', S_OCT, { atas: [{ filename: 'a.xlsx', attachmentId: 'A', size: 11 * 1024 * 1024 }] })).motiv).toMatch(/10 MB/)
    expect(descrieMesaj(MSG('m 7', S_OCT)).motiv).toMatch(/forma gresita/); expect(descrieMesaj({ ...MSG('m8', S_OCT), internalDate: undefined }).motiv).toMatch(/fara data/)
    expect(descrieMesaj(MSG('m9', 'export WinMentor (Analiza Descriptivă) – OCTOMBRIE 2026')).potrivit).toBe(false)   // fără variantă: nu se ghicește
  })
  it('atașamentele imbricate (multipart în multipart) se găsesc', () => {
    const m = { id: 'n1', internalDate: String(T_OCT), payload: { headers: [{ name: 'subject', value: S_OCT }], parts: [{ mimeType: 'multipart/alternative', parts: [{ filename: 'x.xlsx', body: { attachmentId: 'Z', size: 9 } }] }] } }
    expect(descrieMesaj(m).atasament.attachmentId).toBe('Z')
  })
})

describe('cheile deterministe și perioada', () => {
  it('interogarea Gmail: după dată / ultimele zile, cu filtrul de subiect și atașament', () => {
    expect(interogareGmail({ de_la: '2026-08-01' })).toBe('subject:("export winmentor") has:attachment filename:xlsx after:2026/08/01')
    expect(interogareGmail({ zile: 10 })).toMatch(/newer_than:10d$/); expect(interogareGmail({ zile: 9999 })).toMatch(/newer_than:365d$/)
  })
  it('uuid din sha: forma v4, determinist, diferit pe intrări diferite; cheile mesajului: cerere ≠ obiect', async () => {
    const u = uuidDinSha(await sha(new Uint8Array([1, 2, 3])))
    expect(u).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/); expect(uuidDinSha(await sha(new Uint8Array([1, 2, 3])))).toBe(u)
    expect(uuidDinSha(await sha(new Uint8Array([1, 2, 4])))).not.toBe(u)
    const k = await cheiMesaj('m1', sha), k2 = await cheiMesaj('m1', sha), k3 = await cheiMesaj('m2', sha)
    expect(k).toEqual(k2); expect(k.cerere_id).not.toBe(k.obiect_uuid); expect(k3.cerere_id).not.toBe(k.cerere_id)
  })
  it('„date până la” din ziua mailului (București), tăiată la lună', () => {
    expect(perioadaPanaDinMail('2026-10-01', T_OCT)).toBe('2026-10-22')
    expect(perioadaPanaDinMail('2026-10-01', Date.UTC(2026, 10, 3, 10))).toBe('2026-10-31')      // trimis în noiembrie → ultima zi a lui octombrie
    expect(perioadaPanaDinMail('2026-10-01', Date.UTC(2026, 9, 31, 22, 30))).toBe('2026-10-31')  // 31.10 22:30 UTC = 01.11 00:30 București → tăiat la 31
    expect(perioadaPanaDinMail('2026-11-01', T_OCT)).toBe('2026-11-01')
  })
})

describe('cauta (om cu contab_propune, doar citire)', () => {
  it('fără drept 403, nimic citit din Gmail; cu drept: lista cu stările din ERP, sortată descrescător, fără atașamentul brut', async () => {
    const d0 = deps({ acces: [] }); const r0 = await cauta({ jwt: 'j', cerere: { mod: 'cauta' } }, d0)
    expect(r0.status).toBe(403); expect(d0.apeluri.length).toBe(0)
    const d = deps({ mesaje: { m1: MSG('m1', S_OCT, { data: T_OCT - 86400000 }), m2: MSG('m2', S_SEP), m3: MSG('m3', 'altceva', { data: T_OCT - 2 * 86400000 }) }, stari: [{ gmail_message_id: 'm2', import_id: 5, stare: 'activ', luna: '2026-09-01', varianta: 'final', revizie: 1 }] })
    const r = await cauta({ jwt: 'j', cerere: { mod: 'cauta' } }, d)
    expect(r.status).toBe(200); expect(r.body.de_la).toBe(DE_LA_IMPLICIT); expect(r.body.interogare).toMatch(/after:2026\/08\/01/)
    expect(r.body.mesaje.map(m => m.id)).toEqual(['m2', 'm1', 'm3'])
    expect(r.body.mesaje[0].in_erp).toEqual([{ import_id: 5, stare: 'activ', luna: '2026-09-01', varianta: 'final', revizie: 1 }]); expect(r.body.mesaje[1].in_erp).toEqual([]); expect(r.body.mesaje[2].potrivit).toBe(false)
    expect(r.body.mesaje[0]).not.toHaveProperty('atasament'); expect(d.apeluri.map(a => a.nume)).toEqual(['contab_expert_intern_mail_stari']); expect(d.apeluri[0].args.p_ids).toEqual(['m1', 'm2', 'm3'])
  })
  it('de_la invalid 400; Gmail picat 502; stările cu rezultat necunoscut 503 (nu se presupune „lipsă”)', async () => {
    expect((await cauta({ jwt: 'j', cerere: { de_la: '2026-13-01' } }, deps())).status).toBe(400)
    const d = deps(); d.gmail.lista = async () => { throw new Error('500') }
    expect((await cauta({ jwt: 'j', cerere: {} }, d)).body.cod).toBe('gmail_indisponibil')
    const d2 = deps({ mesaje: { m1: MSG('m1', S_OCT) } }); d2.rpcServer = async () => ({ error: { message: 'fetch failed' } })
    expect((await cauta({ jwt: 'j', cerere: {} }, d2)).status).toBe(503)
  })
})

describe('preia (om): atașamentul → același flux ca încărcarea manuală, import PROPUS, fără activare', () => {
  it('mesaj potrivit: creeaza cu gmail_message_id, perioada din ziua mailului, cerere_id din ecran; 200 propus', async () => {
    const d = deps({ mesaje: { m1: MSG('m1', S_OCT) }, rpc: RPC_OK })
    const r = await preia({ jwt: 'j', cerere: { gmail_message_id: 'm1', cerere_id: CER } }, d)
    expect(r.status).toBe(200); expect(r.body).toMatchObject({ cod: 'propus', import_id: 7, gmail_message_id: 'm1', luna: '2026-10-01', varianta: 'intermediar', perioada_pana: '2026-10-22' })
    const c = d.apeluri.find(a => a.nume === 'contab_expert_intern_creeaza').args
    expect(c).toMatchObject({ p_actor: UID, p_cerere_id: CER, p_luna: '2026-10-01', p_varianta: 'intermediar', p_perioada_pana: '2026-10-22', p_fisier_nume: 'export.xlsx', p_gmail_message_id: 'm1' })
    expect(c.p_storage_path).toBe('GAZPET/2026-10/11111111-1111-4111-8111-111111111111.xlsx'); expect(d.apeluri.map(a => a.nume)).not.toContain('contab_expert_activeaza')
  })
  it('final: perioada NULL; mesaj nepotrivit 422 cu motiv, nimic urcat; mesaj inexistent 502; id / cerere invalide 400; fără drept 403', async () => {
    const d = deps({ mesaje: { m2: MSG('m2', S_SEP) }, rpc: RPC_OK })
    expect((await preia({ jwt: 'j', cerere: { gmail_message_id: 'm2', cerere_id: CER } }, d)).body.perioada_pana).toBeNull()
    const d2 = deps({ mesaje: { m3: MSG('m3', 'altceva') } })
    const r2 = await preia({ jwt: 'j', cerere: { gmail_message_id: 'm3', cerere_id: CER } }, d2)
    expect([r2.status, r2.body.cod]).toEqual([422, 'mesaj_nepotrivit']); expect(r2.body.motiv).toMatch(/subiectul/); expect(d2.urcate.length + d2.apeluri.length).toBe(0)
    expect((await preia({ jwt: 'j', cerere: { gmail_message_id: 'nu', cerere_id: CER } }, deps())).status).toBe(502)
    expect((await preia({ jwt: 'j', cerere: { gmail_message_id: 'a b', cerere_id: CER } }, deps())).body.camp).toBe('gmail_message_id')
    expect((await preia({ jwt: 'j', cerere: { gmail_message_id: 'm1', cerere_id: 'x' } }, deps())).body.camp).toBe('cerere_id')
    expect((await preia({ jwt: 'j', cerere: { gmail_message_id: 'm1', cerere_id: CER } }, deps({ acces: [] }))).status).toBe(403)
  })
  it('identitatea tehnică la invalidare = edge:contab-expert-mail', async () => {
    const d = deps({ mesaje: { m1: MSG('m1', S_OCT) }, rpc: { ...RPC_OK, contab_expert_intern_adauga_sursa: { data: { ok: false, cod: 'RAND_INVALID', mesaj: 'x' } }, contab_expert_intern_invalideaza: { data: { ok: true } } } })
    const r = await preia({ jwt: 'j', cerere: { gmail_message_id: 'm1', cerere_id: CER } }, d)
    expect(r.body.cod).toBe('INVALID'); expect(d.apeluri.find(a => a.nume === 'contab_expert_intern_invalideaza').args.p_identitate_tehnica).toBe(IDENTITATE_MAIL)
  })
})

describe('cron (jobul, cu secretul verificat de index.ts): actorul din BD, chei deterministe, dedup pe mesaj, fără activare', () => {
  it('contextul: poarta închisă 409; fără cont de automatizare 409; cont fără drept 403; context necunoscut 503 — nimic citit din Gmail', async () => {
    for (const [ctx, st, cod] of [[{ data: { ok: true, flux_activ: false, automat_profile_id: AUTO, automat_poate_propune: true } }, 409, 'FLUX_INACTIV'],
      [{ data: { ok: true, flux_activ: true, automat_profile_id: null, automat_poate_propune: false } }, 409, 'automat_neconfigurat'],
      [{ data: { ok: true, flux_activ: true, automat_profile_id: AUTO, automat_poate_propune: false } }, 403, 'automat_fara_drept'],
      [{ data: { ok: false, cod: 'DREPT_LIPSA' } }, 403, 'DREPT_LIPSA'], [{ error: { message: 'fetch failed' } }, 503, 'necunoscut'], [{ error: { code: 'PGRST202', status: 404 } }, 409, 'FLUX_INACTIV']]) {
      const d = deps({ context: ctx, mesaje: { m1: MSG('m1', S_OCT) } }); let citit = false; d.gmail.lista = async () => { citit = true; return ['m1'] }
      const r = await cron(d)
      expect([r.status, r.body.cod]).toEqual([st, cod]); expect(citit).toBe(false)
    }
  })
  it('mesaj nou potrivit → propus cu actorul = contul de automatizare, cerere_id / obiect deterministe, perioada din mail; mesaj existent (orice stare) sărit; nepotrivit sărit', async () => {
    const d = deps({ mesaje: { m1: MSG('m1', S_OCT), m2: MSG('m2', S_SEP), m3: MSG('m3', 'altceva') }, rpc: RPC_OK, stari: [{ gmail_message_id: 'm2', import_id: 3, stare: 'invalid' }] })
    const r = await cron(d)
    expect(r.status).toBe(200); expect(r.body.gasite).toBe(3)
    expect(r.body.raport).toEqual([{ id: 'm1', luna: '2026-10-01', varianta: 'intermediar', cod: 'propus', status: 200, import_id: 7 }, { id: 'm2', cod: 'exista', import_id: 3, stare: 'invalid' }, { id: 'm3', cod: 'nepotrivit', motiv: expect.stringMatching(/subiectul/) }])
    const chei = await cheiMesaj('m1', sha)
    const c = d.apeluri.find(a => a.nume === 'contab_expert_intern_creeaza').args
    expect(c).toMatchObject({ p_actor: AUTO, p_cerere_id: chei.cerere_id, p_gmail_message_id: 'm1', p_perioada_pana: '2026-10-22', p_storage_path: `GAZPET/2026-10/${chei.obiect_uuid}.xlsx` })
    expect(d.apeluri.filter(a => a.nume === 'contab_expert_intern_creeaza').length).toBe(1); expect(JSON.stringify(r.body)).not.toMatch(/OCTOMBRIE|contab@/)
    expect((await cron(d)).body.raport[0].cod).toBe('propus')   // a doua rulare cu aceleași chei = aceeași cerere (BD-ul răspunde existent / FISIER_DUPLICAT, nu se creează alta)
  })
  it('rulare întreruptă reluată: obiectul există deja la calea deterministă → acceptat, nu se șterge nimic; refuz determinist la cale deterministă → obiectul rămâne', async () => {
    const d = deps({ mesaje: { m1: MSG('m1', S_OCT) }, rpc: RPC_OK, upload: { error: { statusCode: '409', message: 'The resource already exists' } } })
    const r = await cron(d)
    expect(r.body.raport[0].cod).toBe('propus'); expect(d.sterse).toEqual([])
    const d2 = deps({ mesaje: { m1: MSG('m1', S_OCT) }, rpc: { ...RPC_OK, contab_expert_intern_creeaza: { data: { ok: false, cod: 'FISIER_DUPLICAT', mesaj: 'm' } } } })
    const r2 = await cron(d2)
    expect(r2.body.raport[0]).toMatchObject({ cod: 'FISIER_DUPLICAT', status: 409 }); expect(d2.sterse).toEqual([])
  })
  it('propuneCaActor la cale ALEATOARE (încărcarea manuală): upload „exists” = 502, refuzul determinist șterge obiectul (comportamentul vechi păstrat)', async () => {
    const cer = { luna: '2026-10-01', varianta: 'final', cerere_id: CER, fisier_nume: 'e.xlsx', bytes: BUN }
    const d = deps({ upload: { error: { statusCode: '409', message: 'exists' } } })
    expect((await propuneCaActor({ actor: UID, cerere: cer }, d)).body.cod).toBe('upload_esuat')
    const d2 = deps({ rpc: { contab_expert_intern_creeaza: { data: { ok: false, cod: 'FISIER_DUPLICAT' } } } })
    await propuneCaActor({ actor: UID, cerere: cer }, d2); expect(d2.sterse.length).toBe(1)
    expect((await propuneCaActor({ actor: 'x', cerere: cer }, deps())).body.cod).toBe('actor_invalid'); expect((await propuneCaActor({ actor: UID, cerere: { ...cer, obiect_uuid: 'rau' } }, deps())).body.camp).toBe('obiect_uuid')
  })
  it('Gmail picat la listare = 502, nimic scris; niciun mesaj = 200 gasite 0', async () => {
    const d = deps(); d.gmail.lista = async () => { throw new Error('500') }
    expect((await cron(d)).body.cod).toBe('gmail_indisponibil'); expect(d.apeluri.map(a => a.nume)).toEqual(['contab_expert_intern_mail_context'])
    expect((await cron(deps({ lista: [] }))).body).toMatchObject({ ok: true, gasite: 0, raport: [] })
  })
})
