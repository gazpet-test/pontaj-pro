// Logica edge-ului contab-expert-mail (supabase/functions/_shared/contabExpertMail.mjs) cu Gmail, auth, storage și RPC-urile SIMULATE (BD-ul simulat ține STAREA:
// creeaza / sigileaza schimbă stările întoarse de intern_mail_stari, ca a doua rulare să fie reală). Așteptările vin din brief-ul owner-ului (06.12.2026: mailul →
// import ÎN AȘTEPTARE, fără activare automată), din contractul RPC-urilor (20270301a / 1c) și din review-ul Jakarinos mail r1. Fără date reale.
import { describe, it, expect } from 'vitest'
import * as XLSX_mod from 'xlsx-js-style'
import { cauta, preia, cron, trateazaCerere, descrieMesaj, interogareGmail, zileFereastra, epocaInceputZi, proiecteazaCampuri, uuidDinSha, cheiMesaj, perioadaPanaDinMail, IDENTITATE_MAIL, DE_LA_IMPLICIT, PAGINA, MAX_PAGINI_ZI, ZILE_CRON, ADANCIME_MIME, CAMPURI_MESAJ } from '../supabase/functions/_shared/contabExpertMail.mjs'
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
// calea obiectului legată de tipul din subiect (Jakarinos #1425 r1 P1): uuid din sha256('contab-expert:obiect-tip:v1:<bază>:<tip>'), prefixul scris AICI de mână
const uuidCuTip = async (baza, tip) => uuidDinSha(await sha(new TextEncoder().encode(`contab-expert:obiect-tip:v1:${baza}:${tip}`)))

const AZI = '2026-10-22'   // „acum” al probelor = T_OCT (12:00 București): fereastra cronului = 2026-10-12 … 2026-10-22
/**
 * Dependențele simulate. BD-ul simulat e STATEFUL: `bd.importuri` = rândurile create (creeaza), sigilarea le trece în 'propus'; intern_mail_stari citește din ele +
 * `stari` fixe. Gmail: `pagini` = paginile ([[ids], [ids]]) întoarse la căutarea omului (after:) și, la cron, DOAR pentru ziua de azi; `peZi` = { 'YYYY-MM-DD': [[ids]…] }
 * pentru zilele ferestrei cronului. `gmailApeluri` numără citirile din Gmail (porțile trebuie să le oprească).
 */
function deps({ owner = false, acces = [{ module: CAPABILITATE_PROPUNE, access_level: 'editor' }], user = UID, rpc = {}, mesaje = {}, pagini = null, peZi = null, upload = { error: null }, context = null, stari = [], bd = { importuri: [], nextId: 7 } } = {}) {
  const apeluri = [], urcate = [], sterse = [], gmailApeluri = []
  const pag = pagini ?? [Object.keys(mesaje)]
  const d = {
    apeluri, urcate, sterse, gmailApeluri, bd, acum: () => T_OCT,
    getUser: async () => ({ data: { user: user ? { id: user } : null } }),
    profil: async () => ({ data: { is_owner: owner } }), acces: async () => ({ data: acces }),
    sha256: b => sha(b), uuid: () => '11111111-1111-4111-8111-111111111111',
    urca: async (bucket, cale, b) => { urcate.push({ cale, n: b.length }); return typeof upload === 'function' ? upload(cale) : upload },
    sterge: async (bucket, cale) => { sterse.push(cale); return { error: null } },
    rpcServer: async (nume, args) => {
      apeluri.push({ nume, args })
      if (rpc[nume] !== undefined) { const f = rpc[nume]; return typeof f === 'function' ? f(args, apeluri) : f }
      if (nume === 'contab_expert_intern_mail_context') return context ?? { data: { ok: true, flux_activ: true, automat_profile_id: AUTO, automat_poate_propune: true } }
      if (nume === 'contab_expert_intern_mail_stari') return { data: { ok: true, stari: [...stari, ...bd.importuri].filter(s => args.p_ids.includes(s.gmail_message_id)) } }
      if (nume === 'contab_expert_intern_creeaza') {
        const e = bd.importuri.find(i => i.cerere_id === args.p_cerere_id)
        if (e) return { data: { ok: true, import_id: e.import_id, stare: e.stare, existent: true } }
        if (bd.importuri.some(i => i.gmail_message_id === args.p_gmail_message_id && i.sha === args.p_sha256_fisier && ['procesare', 'propus', 'activ'].includes(i.stare))) return { data: { ok: false, cod: 'FISIER_DUPLICAT', mesaj: 'm' } }
        const n = { import_id: bd.nextId++, stare: 'procesare', gmail_message_id: args.p_gmail_message_id, cerere_id: args.p_cerere_id, propus_de: args.p_actor, luna: args.p_luna, varianta: args.p_varianta, sha: args.p_sha256_fisier }
        bd.importuri.push(n); return { data: { ok: true, import_id: n.import_id, stare: 'procesare', existent: false } }
      }
      if (nume === 'contab_expert_intern_adauga_sursa') return { data: { ok: true, inserate: 2, existente: 0 } }
      if (nume === 'contab_expert_intern_sigileaza') { const i = bd.importuri.find(x => x.import_id === args.p_import_id); if (i) i.stare = 'propus'; return { data: { ok: true, stare: 'propus', snapshot_hash: 'f'.repeat(64), nr_linii: 2, blocante: [], avertismente: [] } } }
      if (nume === 'contab_expert_intern_invalideaza') { const i = bd.importuri.find(x => x.import_id === args.p_import_id); if (i) i.stare = 'invalid'; return { data: { ok: true } } }
      return { data: { ok: true } }
    },
    citesteWorkbook: b => XLSX.read(b, { type: 'array', cellStyles: true, cellNF: true }),
    gmail: {
      lista: async (q, max, cursor) => {
        gmailApeluri.push('lista')
        const s = q.match(/after:(\d+) before:(\d+)/)   // interogarea pe o zi (cron, secunde Unix București) sau pe interval deschis (om)
        const zi = s ? new Date((Number(s[1]) + 3 * 3600) * 1000).toISOString().slice(0, 10) : null   // începutul zilei București (EEST +3 în octombrie) → ziua
        const pg = zi ? (peZi ? (peZi[zi] || [[]]) : (zi === AZI ? pag : [[]])) : pag
        const i = cursor ? Number(cursor.replace('p', '')) : 0
        return { ids: pg[i] || [], next: i + 1 < pg.length ? `p${i + 1}` : null }
      },
      mesaj: async id => { gmailApeluri.push('mesaj'); if (!mesaje[id]) throw new Error('404'); return mesaje[id] },
      atasament: async () => { gmailApeluri.push('atasament'); return BUN },
    },
  }
  return d
}

describe('descrierea mesajului (conținut extern → date)', () => {
  it('subiect recunoscut + un xlsx = potrivit; luna / varianta din subiect; domeniul expeditorului, nu adresa', () => {
    const m = descrieMesaj(MSG('m1', S_OCT))
    expect(m).toMatchObject({ id: 'm1', luna: '2026-10-01', varianta: 'intermediar', potrivit: true, motiv: null, expeditor_domeniu: 'exemplu.ro', subiect: S_OCT })
    expect(m.atasament).toMatchObject({ nume: 'export.xlsx', attachmentId: 'ATT1' }); expect(m.data).toBe('2026-10-22T09:00:00.000Z')
    expect(descrieMesaj(MSG('m2', S_SEP))).toMatchObject({ luna: '2026-09-01', varianta: 'final', potrivit: true })
  })
  it('nepotrivit: subiect străin, două perioade, text în plus, prea lung, fără xlsx, două xlsx, prea mare, id greșit, fără dată — cu motiv', () => {
    expect(descrieMesaj(MSG('m3', 'Factura 123')).motiv).toMatch(/subiectul/)
    expect(descrieMesaj(MSG('m3b', S_OCT.replace('INTERMEDIARA', 'FINALA') + '; corectie NOIEMBRIE 2026 VARIANTA INTERMEDIARA')).motiv).toMatch(/subiectul/)
    expect(descrieMesaj(MSG('m3c', S_OCT + ' (refacut)')).motiv).toMatch(/subiectul/)
    expect(descrieMesaj(MSG('m3d', S_OCT + ' ' + 'x'.repeat(300))).motiv).toMatch(/peste 300/)
    expect(descrieMesaj(MSG('m4', S_OCT, { atas: [{ filename: 'export.pdf', attachmentId: 'A', size: 1 }] })).motiv).toMatch(/fara atasament/)
    expect(descrieMesaj(MSG('m5', S_OCT, { atas: [{ filename: 'a.xlsx', attachmentId: 'A', size: 1 }, { filename: 'b.XLSX', attachmentId: 'B', size: 1 }] })).motiv).toMatch(/2 atasamente/)
    expect(descrieMesaj(MSG('m6', S_OCT, { atas: [{ filename: 'a.xlsx', attachmentId: 'A', size: 11 * 1024 * 1024 }] })).motiv).toMatch(/10 MB/)
    expect(descrieMesaj(MSG('m 7', S_OCT)).motiv).toMatch(/forma gresita/); expect(descrieMesaj({ ...MSG('m8', S_OCT), internalDate: undefined }).motiv).toMatch(/fara data/)
    expect(descrieMesaj(MSG('m9', 'export WinMentor (Analiza Descriptivă) – OCTOMBRIE 2026')).potrivit).toBe(false)   // fără variantă: nu se ghicește
    // mail r4 P2: părțile .xlsx cu octeții INLINE (fără attachmentId) se numără; două .xlsx (una inline) = refuz; una singură inline = nepotrivit explicit (încărcare manuală)
    const inline = { id: 'm10', internalDate: String(T_OCT), payload: { headers: [{ name: 'Subject', value: S_OCT }], parts: [{ filename: 'a.xlsx', body: { attachmentId: 'A', size: 9 } }, { filename: 'b.xlsx', body: { data: 'UEsDBA', size: 9 } }] } }
    expect(descrieMesaj(inline).motiv).toMatch(/2 atasamente/); expect(descrieMesaj(proiecteazaCampuri(inline)).motiv).toMatch(/2 atasamente/)
    const doarInline = { ...inline, id: 'm11', payload: { ...inline.payload, parts: [inline.payload.parts[1]] } }
    expect(descrieMesaj(doarInline).motiv).toMatch(/inline/); expect(descrieMesaj(doarInline).atasament).toBeNull(); expect(descrieMesaj(doarInline).atasamente[0].inline).toBe(true)
  })
  it('atașamentele imbricate (multipart în multipart) se găsesc; arborele MIME mai adânc decât ce cerem Google-ului = „structură incompletă”, NU „exact un atașament” (proiecția adapterului)', () => {
    const m = { id: 'n1', internalDate: String(T_OCT), payload: { headers: [{ name: 'subject', value: S_OCT }], parts: [{ mimeType: 'multipart/alternative', parts: [{ filename: 'x.xlsx', body: { attachmentId: 'Z', size: 9 } }] }] } }
    expect(descrieMesaj(m).atasament.attachmentId).toBe('Z'); expect(descrieMesaj(proiecteazaCampuri(m)).atasament.attachmentId).toBe('Z')
    // un xlsx vizibil + altul ascuns la nivelul ADANCIME_MIME + 1: mesajul ÎNTREG are 2 xlsx (nepotrivit); proiecția Google (CAMPURI_MESAJ) păstrează santinela → tot nepotrivit, nu „1 atașament”
    const adanc = (niv, frunza) => niv === 0 ? frunza : { mimeType: 'multipart/mixed', partId: String(niv), parts: [adanc(niv - 1, frunza)] }
    const m2 = { id: 'n2', internalDate: String(T_OCT), payload: { headers: [{ name: 'subject', value: S_OCT }], parts: [{ filename: 'a.xlsx', body: { attachmentId: 'A', size: 9 } }, adanc(ADANCIME_MIME, { filename: 'b.xlsx', body: { attachmentId: 'B', size: 9 } })] } }
    expect(descrieMesaj(m2).motiv).toMatch(/2 atasamente|MIME incompleta/)
    const proiectat = descrieMesaj(proiecteazaCampuri(m2))
    expect(proiectat.potrivit).toBe(false); expect(proiectat.motiv).toMatch(/structura MIME incompleta/)
    expect(JSON.stringify(proiecteazaCampuri({ ...m, payload: { ...m.payload, parts: [{ mimeType: 'text/plain', body: { data: 'SECRET', size: 6 } }, ...m.payload.parts] } }))).not.toMatch(/SECRET/)   // body.data nu trece de proiecție
    expect(CAMPURI_MESAJ).toBe('id,internalDate,payload(headers,filename,mimeType,body(attachmentId,size),parts(filename,mimeType,body(attachmentId,size),parts(filename,mimeType,body(attachmentId,size),parts(filename,mimeType,body(attachmentId,size),parts(filename,mimeType,body(attachmentId,size),parts(partId))))))')
  })
})

describe('cheile deterministe și perioada', () => {
  it('limitele zilelor în secunde Unix pe fusul București (nu miezul nopții PST al lui after:YYYY/MM/DD), inclusiv la trecerea orei de vară / iarnă', () => {
    const iso = s => new Date(s * 1000).toISOString()
    expect(iso(epocaInceputZi('2026-08-01'))).toBe('2026-07-31T21:00:00.000Z')   // EEST (+3)
    expect(iso(epocaInceputZi('2026-12-06'))).toBe('2026-12-05T22:00:00.000Z')   // EET (+2)
    expect(iso(epocaInceputZi('2026-10-25'))).toBe('2026-10-24T21:00:00.000Z'); expect(iso(epocaInceputZi('2026-10-26'))).toBe('2026-10-25T22:00:00.000Z')   // ziua trecerii la ora de iarnă are 25 h
    expect(epocaInceputZi('2026-10-26') - epocaInceputZi('2026-10-25')).toBe(25 * 3600)
    expect(iso(epocaInceputZi('2026-03-29'))).toBe('2026-03-28T22:00:00.000Z'); expect(epocaInceputZi('2026-03-30') - epocaInceputZi('2026-03-29')).toBe(23 * 3600)   // ora de vară: 23 h
    expect(iso(epocaInceputZi('2026-10-22', 'UTC'))).toBe('2026-10-22T00:00:00.000Z')
  })
  it('interogarea Gmail: după dată / o singură zi (after + before în secunde) / ultimele zile, cu filtrul de subiect și atașament; zilele ferestrei cronului', () => {
    expect(interogareGmail({ de_la: '2026-08-01' })).toBe(`subject:("export winmentor") has:attachment filename:xlsx after:${epocaInceputZi('2026-08-01')}`)
    expect(interogareGmail({ zi: '2026-10-31' })).toBe(`subject:("export winmentor") has:attachment filename:xlsx after:${epocaInceputZi('2026-10-31')} before:${epocaInceputZi('2026-11-01')}`)
    expect(interogareGmail({ zi: '2026-10-31' })).toMatch(/after:\d{10} before:\d{10}$/)
    expect(interogareGmail({ zile: 10 })).toMatch(/newer_than:10d$/); expect(interogareGmail({ zile: 9999 })).toMatch(/newer_than:365d$/)
    const z = zileFereastra(T_OCT)
    expect(z.length).toBe(ZILE_CRON + 1); expect(z[0]).toBe('2026-10-12'); expect(z[z.length - 1]).toBe(AZI)
    expect(zileFereastra(Date.UTC(2026, 9, 31, 22, 30), 2)).toEqual(['2026-10-30', '2026-10-31', '2026-11-01'])   // 31.10 22:30 UTC = 01.11 București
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

describe('porțile (d) înaintea oricărei citiri din Gmail: secret / JWT / capabilitate / poarta fluxului', () => {
  it('trateazaCerere: secret greșit (intern=false) fără JWT = 401; JWT fără utilizator (anon) = 401; mod necunoscut = 400 — zero apeluri Gmail / RPC', async () => {
    const d1 = deps(); expect((await trateazaCerere({ intern: false, jwt: '', corp: { mod: 'cauta' } }, d1)).status).toBe(401)
    const d2 = deps({ user: null }); expect((await trateazaCerere({ intern: false, jwt: 'anon', corp: { mod: 'cauta' } }, d2)).status).toBe(401)
    const d3 = deps(); expect((await trateazaCerere({ intern: false, jwt: 'j', corp: { mod: 'x' } }, d3)).body.camp).toBe('mod')
    const d4 = deps(); expect((await trateazaCerere({ intern: false, jwt: 'j', corp: null }, d4)).status).toBe(400)
    for (const d of [d1, d2, d3, d4]) expect(d.gmailApeluri.length + d.apeluri.length).toBe(0)
    const d5 = deps({ mesaje: { m1: MSG('m1', S_OCT) } }); const r5 = await trateazaCerere({ intern: true, jwt: '', corp: null }, d5)
    expect(r5.body.ok).toBe(true); expect(d5.apeluri[0].nume).toBe('contab_expert_intern_mail_context')
  })
  it('poarta fluxului închisă: cauta / preia / cron = 409 FLUX_INACTIV, Gmail și storage neatinse', async () => {
    const ctx = { data: { ok: true, flux_activ: false, automat_profile_id: AUTO, automat_poate_propune: true } }
    for (const f of [d => cauta({ jwt: 'j', cerere: {} }, d), d => preia({ jwt: 'j', cerere: { gmail_message_id: 'm1', cerere_id: CER } }, d), d => cron(d)]) {
      const d = deps({ context: ctx, mesaje: { m1: MSG('m1', S_OCT) } })
      const r = await f(d)
      expect([r.status, r.body.cod]).toEqual([409, 'FLUX_INACTIV']); expect(d.gmailApeluri).toEqual([]); expect(d.urcate).toEqual([])
    }
  })
  it('fără drept 403 (cauta / preia), context necunoscut 503, poarta se consultă ÎNAINTE de Gmail', async () => {
    const d0 = deps({ acces: [] }); expect((await cauta({ jwt: 'j', cerere: {} }, d0)).status).toBe(403); expect(d0.apeluri.length + d0.gmailApeluri.length).toBe(0)
    const d1 = deps({ context: { error: { message: 'fetch failed' } }, mesaje: { m1: MSG('m1', S_OCT) } })
    expect((await cauta({ jwt: 'j', cerere: {} }, d1)).status).toBe(503); expect(d1.gmailApeluri).toEqual([])
  })
})

describe('cauta (om cu contab_propune, doar citire, pagină cu pagină)', () => {
  it('lista cu stările din ERP, sortată descrescător, fără atașamentul brut; cursorul paginii următoare', async () => {
    const d = deps({ mesaje: { m1: MSG('m1', S_OCT, { data: T_OCT - 86400000 }), m2: MSG('m2', S_SEP), m3: MSG('m3', 'altceva', { data: T_OCT - 2 * 86400000 }) }, stari: [{ gmail_message_id: 'm2', import_id: 5, stare: 'activ', luna: '2026-09-01', varianta: 'final', revizie: 1, cerere_id: CER }] })
    const r = await cauta({ jwt: 'j', cerere: { mod: 'cauta' } }, d)
    expect(r.status).toBe(200); expect(r.body.de_la).toBe(DE_LA_IMPLICIT); expect(r.body.interogare).toBe(interogareGmail({ de_la: DE_LA_IMPLICIT })); expect(r.body.partial).toBe(false); expect(r.body.urmatoarea_pagina).toBeNull()
    expect(r.body.mesaje.map(m => m.id)).toEqual(['m2', 'm1', 'm3'])
    expect(r.body.mesaje[0].in_erp).toEqual([{ import_id: 5, stare: 'activ', luna: '2026-09-01', varianta: 'final', revizie: 1, cerere_id: CER }]); expect(r.body.mesaje[1].in_erp).toEqual([]); expect(r.body.mesaje[2].potrivit).toBe(false)
    expect(r.body.mesaje[0]).not.toHaveProperty('atasament'); expect(d.apeluri.map(a => a.nume)).toEqual(['contab_expert_intern_mail_context', 'contab_expert_intern_mail_stari']); expect(d.apeluri[1].args.p_ids).toEqual(['m1', 'm2', 'm3'])
  })
  it('paginare: 51 de mesaje → prima pagină (50) cu partial + cursor; a doua cerere cu cursorul aduce restul; cursor cu forma greșită = 400', async () => {
    const ids = Array.from({ length: 51 }, (_, i) => `m${i}`), mesaje = Object.fromEntries(ids.map(id => [id, MSG(id, S_OCT)]))
    const d = deps({ mesaje, pagini: [ids.slice(0, PAGINA), ids.slice(PAGINA)] })
    const r1 = await cauta({ jwt: 'j', cerere: {} }, d)
    expect(r1.body.mesaje.length).toBe(50); expect(r1.body.partial).toBe(true); expect(r1.body.urmatoarea_pagina).toBe('p1')
    const r2 = await cauta({ jwt: 'j', cerere: { pagina: r1.body.urmatoarea_pagina } }, d)
    expect(r2.body.mesaje.map(m => m.id)).toEqual(['m50']); expect(r2.body.partial).toBe(false); expect(r2.body.urmatoarea_pagina).toBeNull()
    expect((await cauta({ jwt: 'j', cerere: { pagina: 'a b' } }, d)).body.camp).toBe('pagina')
  })
  it('de_la invalid (lună 13 / zi inexistentă) 400; Gmail picat 502; stările cu rezultat necunoscut 503 (nu se presupune „lipsă”)', async () => {
    expect((await cauta({ jwt: 'j', cerere: { de_la: '2026-13-01' } }, deps())).status).toBe(400); expect((await cauta({ jwt: 'j', cerere: { de_la: '2026-02-30' } }, deps())).status).toBe(400)
    const d = deps(); d.gmail.lista = async () => { throw new Error('500') }
    expect((await cauta({ jwt: 'j', cerere: {} }, d)).body.cod).toBe('gmail_indisponibil')
    const d2 = deps({ mesaje: { m1: MSG('m1', S_OCT) }, rpc: { contab_expert_intern_mail_stari: { error: { message: 'fetch failed' } } } })
    expect((await cauta({ jwt: 'j', cerere: {} }, d2)).status).toBe(503)
  })
})

describe('preia (om): atașamentul → același flux ca încărcarea manuală, import PROPUS, fără activare', () => {
  it('mesaj potrivit: creeaza cu gmail_message_id, perioada din ziua mailului (etichetată dedusă), cerere_id din ecran; 200 propus', async () => {
    const d = deps({ mesaje: { m1: MSG('m1', S_OCT) } })
    const r = await preia({ jwt: 'j', cerere: { gmail_message_id: 'm1', cerere_id: CER } }, d)
    expect(r.status).toBe(200); expect(r.body).toMatchObject({ cod: 'propus', import_id: 7, gmail_message_id: 'm1', luna: '2026-10-01', varianta: 'intermediar', perioada_pana: '2026-10-22', perioada_dedusa: true })
    const c = d.apeluri.find(a => a.nume === 'contab_expert_intern_creeaza').args
    expect(c).toMatchObject({ p_actor: UID, p_cerere_id: CER, p_luna: '2026-10-01', p_varianta: 'intermediar', p_perioada_pana: '2026-10-22', p_fisier_nume: 'export.xlsx', p_gmail_message_id: 'm1' })
    expect(c.p_storage_path).toBe(`GAZPET/2026-10/${await uuidCuTip('11111111-1111-4111-8111-111111111111', 'analiza_descriptiva')}.xlsx`); expect(d.apeluri.map(a => a.nume)).not.toContain('contab_expert_activeaza')
    expect(d.apeluri[0].nume).toBe('contab_expert_intern_mail_context')   // poarta fluxului înaintea Gmail
  })
  it('retrimiterea aceleiași cereri după un răspuns pierdut DUPĂ creare = aceeași tentativă, continuată (existent în procesare → loturi + sigilare), nu un import nou', async () => {
    const bd = { importuri: [], nextId: 7 }
    const d1 = deps({ mesaje: { m1: MSG('m1', S_OCT) }, bd, rpc: { contab_expert_intern_sigileaza: { error: { message: 'fetch failed' } } } })
    const r1 = await preia({ jwt: 'j', cerere: { gmail_message_id: 'm1', cerere_id: CER } }, d1)
    expect([r1.status, r1.body.cod]).toEqual([503, 'necunoscut']); expect(bd.importuri[0].stare).toBe('procesare')
    const d2 = deps({ mesaje: { m1: MSG('m1', S_OCT) }, bd })
    const r2 = await preia({ jwt: 'j', cerere: { gmail_message_id: 'm1', cerere_id: CER } }, d2)
    expect(r2.body).toMatchObject({ cod: 'propus', import_id: 7 }); expect(bd.importuri.length).toBe(1); expect(bd.importuri[0].stare).toBe('propus')
    expect(d2.apeluri.map(a => a.nume)).toEqual(['contab_expert_intern_mail_context', 'contab_expert_intern_creeaza', 'contab_expert_intern_adauga_sursa', 'contab_expert_intern_sigileaza'])
  })
  it('final: perioada NULL, nededusă; mesaj nepotrivit 422 cu motiv, nimic urcat; mesaj inexistent 502; id / cerere invalide 400; fără drept 403', async () => {
    const d = deps({ mesaje: { m2: MSG('m2', S_SEP) } })
    const rf = await preia({ jwt: 'j', cerere: { gmail_message_id: 'm2', cerere_id: CER } }, d); expect(rf.body.perioada_pana).toBeNull(); expect(rf.body.perioada_dedusa).toBe(false)
    const d2 = deps({ mesaje: { m3: MSG('m3', 'altceva') } })
    const r2 = await preia({ jwt: 'j', cerere: { gmail_message_id: 'm3', cerere_id: CER } }, d2)
    expect([r2.status, r2.body.cod]).toEqual([422, 'mesaj_nepotrivit']); expect(r2.body.motiv).toMatch(/subiectul/); expect(d2.urcate.length).toBe(0); expect(d2.apeluri.map(a => a.nume)).toEqual(['contab_expert_intern_mail_context'])
    expect((await preia({ jwt: 'j', cerere: { gmail_message_id: 'nu', cerere_id: CER } }, deps())).status).toBe(502)
    expect((await preia({ jwt: 'j', cerere: { gmail_message_id: 'a b', cerere_id: CER } }, deps())).body.camp).toBe('gmail_message_id')
    expect((await preia({ jwt: 'j', cerere: { gmail_message_id: 'm1', cerere_id: 'x' } }, deps())).body.camp).toBe('cerere_id')
    expect((await preia({ jwt: 'j', cerere: { gmail_message_id: 'm1', cerere_id: CER } }, deps({ acces: [] }))).status).toBe(403)
  })
  it('identitatea tehnică la invalidare = edge:contab-expert-mail', async () => {
    const d = deps({ mesaje: { m1: MSG('m1', S_OCT) }, rpc: { contab_expert_intern_adauga_sursa: { data: { ok: false, cod: 'RAND_INVALID', mesaj: 'x' } } } })
    const r = await preia({ jwt: 'j', cerere: { gmail_message_id: 'm1', cerere_id: CER } }, d)
    expect(r.body.cod).toBe('INVALID'); expect(d.apeluri.find(a => a.nume === 'contab_expert_intern_invalideaza').args.p_identitate_tehnica).toBe(IDENTITATE_MAIL)
  })
})

describe('cron (jobul, cu secretul verificat de index.ts): actorul din BD, chei deterministe, dedup pe mesaj, reluarea propriei cereri, fără activare', () => {
  it('contextul: fără cont de automatizare 409; cont fără drept 403; context refuzat 403; PGRST202 = FLUX_INACTIV — nimic citit din Gmail', async () => {
    for (const [ctx, st, cod] of [[{ data: { ok: true, flux_activ: true, automat_profile_id: null, automat_poate_propune: false } }, 409, 'automat_neconfigurat'],
      [{ data: { ok: true, flux_activ: true, automat_profile_id: AUTO, automat_poate_propune: false } }, 403, 'automat_fara_drept'],
      [{ data: { ok: false, cod: 'DREPT_LIPSA' } }, 403, 'DREPT_LIPSA'], [{ error: { code: 'PGRST202', status: 404 } }, 409, 'FLUX_INACTIV']]) {
      const d = deps({ context: ctx, mesaje: { m1: MSG('m1', S_OCT) } })
      const r = await cron(d)
      expect([r.status, r.body.cod]).toEqual([st, cod]); expect(d.gmailApeluri).toEqual([])
    }
  })
  it('mesaj nou potrivit → propus cu actorul = contul de automatizare, cerere_id / obiect deterministe, perioada din mail; mesaj existent (invalid) sărit; în procesare al altcuiva lăsat în pace; nepotrivit sărit; raportul fără subiecte', async () => {
    const d = deps({ mesaje: { m1: MSG('m1', S_OCT), m2: MSG('m2', S_SEP), m3: MSG('m3', 'altceva'), m4: MSG('m4', S_SEP) },
      stari: [{ gmail_message_id: 'm2', import_id: 3, stare: 'invalid' }, { gmail_message_id: 'm4', import_id: 4, stare: 'procesare', cerere_id: CER, propus_de: UID }] })
    const r = await cron(d)
    expect(r.status).toBe(200); expect(r.body.gasite).toBe(4); expect(r.body.partial).toBe(false)
    expect(r.body.raport).toEqual([{ id: 'm1', luna: '2026-10-01', varianta: 'intermediar', cod: 'propus', status: 200, import_id: 7 }, { id: 'm2', cod: 'exista', import_id: 3, stare: 'invalid' },
      { id: 'm3', cod: 'nepotrivit', motiv: expect.stringMatching(/subiectul/) }, { id: 'm4', cod: 'in_lucru', import_id: 4, stare: 'procesare' }])
    const chei = await cheiMesaj('m1', sha)
    const c = d.apeluri.find(a => a.nume === 'contab_expert_intern_creeaza').args
    expect(c).toMatchObject({ p_actor: AUTO, p_cerere_id: chei.cerere_id, p_gmail_message_id: 'm1', p_perioada_pana: '2026-10-22', p_storage_path: `GAZPET/2026-10/${await uuidCuTip(chei.obiect_uuid, 'analiza_descriptiva')}.xlsx` })
    expect(d.apeluri.filter(a => a.nume === 'contab_expert_intern_creeaza').length).toBe(1); expect(JSON.stringify(r.body)).not.toMatch(/OCTOMBRIE|contab@/)
    // a doua rulare REALĂ (BD-ul simulat a reținut importul propus): mesajul e sărit ca `exista`, nimic creat
    const r2 = await cron(d)
    expect(r2.body.raport[0]).toEqual({ id: 'm1', cod: 'exista', import_id: 7, stare: 'propus' }); expect(d.apeluri.filter(a => a.nume === 'contab_expert_intern_creeaza').length).toBe(1)
  })
  it('rulare întreruptă DUPĂ creare (sigilarea cu rezultat necunoscut): la rularea următoare importul propriu în procesare se RELUĂ cu aceleași chei → propus (cod reluat)', async () => {
    const bd = { importuri: [], nextId: 7 }
    const d1 = deps({ mesaje: { m1: MSG('m1', S_OCT) }, bd, rpc: { contab_expert_intern_sigileaza: { error: { message: 'fetch failed' } } } })
    const r1 = await cron(d1)
    expect(r1.body.raport[0]).toMatchObject({ cod: 'necunoscut', status: 503, import_id: 7 }); expect(bd.importuri[0]).toMatchObject({ stare: 'procesare', propus_de: AUTO })
    const d2 = deps({ mesaje: { m1: MSG('m1', S_OCT) }, bd })
    const r2 = await cron(d2)
    expect(r2.body.raport[0]).toMatchObject({ cod: 'reluat', status: 200, import_id: 7 }); expect(bd.importuri.length).toBe(1); expect(bd.importuri[0].stare).toBe('propus')
    const cr = d2.apeluri.find(a => a.nume === 'contab_expert_intern_creeaza').args; expect(cr.p_cerere_id).toBe((await cheiMesaj('m1', sha)).cerere_id)
    expect(d2.apeluri.map(a => a.nume).slice(-2)).toEqual(['contab_expert_intern_adauga_sursa', 'contab_expert_intern_sigileaza'])
  })
  it('completitudine: fereastra se parcurge ZI cu ZI, fiecare zi complet — 51 de mesaje azi cu prima pagină importată → a doua pagină preluată; 501 mesaje pe 11 zile → toate într-o rulare', async () => {
    const ids = Array.from({ length: 51 }, (_, i) => `m${i}`), mesaje = Object.fromEntries(ids.map(id => [id, MSG(id, S_OCT)]))
    const stari = ids.slice(0, 50).map((id, i) => ({ gmail_message_id: id, import_id: 100 + i, stare: 'propus' }))
    const d = deps({ mesaje, pagini: [ids.slice(0, 50), ids.slice(50)], stari })
    const r = await cron(d)
    expect(r.body.gasite).toBe(51); expect(r.body.partial).toBe(false); expect(r.body.zile).toEqual(['2026-10-12', AZI]); expect(r.body.raport.filter(x => x.cod === 'exista').length).toBe(50)
    expect(r.body.raport.find(x => x.id === 'm50')).toMatchObject({ cod: 'propus', import_id: 7 })
    expect(d.gmailApeluri.filter(x => x === 'lista').length).toBe(ZILE_CRON + 2)   // 11 zile, azi are 2 pagini
    expect(d.gmailApeluri.filter(x => x === 'mesaj').length).toBe(1)              // metadatele se citesc DOAR pentru mesajele fără import (durata ∝ mesajele noi)
    // 501 mesaje: 500 deja importate în zilele 12–21 (50 / zi), 1 nou azi → fiecare zi e citită complet, mesajul nou e găsit în aceeași rulare (nimic nu depinde de totalul ferestrei)
    const zile = zileFereastra(T_OCT), peZi = {}, stariMulte = [], mesajeMulte = {}
    zile.slice(0, 10).forEach((zi, k) => { const l = Array.from({ length: 50 }, (_, i) => `z${k}_${i}`); peZi[zi] = [l]; l.forEach((id, i) => { stariMulte.push({ gmail_message_id: id, import_id: 1000 + k * 50 + i, stare: 'activ' }); mesajeMulte[id] = MSG(id, S_OCT) }) })
    peZi[AZI] = [['nou']]; mesajeMulte.nou = MSG('nou', S_OCT)
    const d2 = deps({ mesaje: mesajeMulte, peZi, stari: stariMulte })
    const r2 = await cron(d2)
    expect(r2.body.gasite).toBe(501); expect(r2.body.partial).toBe(false); expect(r2.body.raport.find(x => x.id === 'nou')).toMatchObject({ cod: 'propus', import_id: 7 }); expect(r2.body.raport.filter(x => x.cod === 'exista').length).toBe(500)
    // o zi peste plafon (MAX_PAGINI_ZI pagini) → partial + ziua raportată; celelalte zile se citesc oricum
    const multe = deps({ mesaje: {}, peZi: { [AZI]: Array.from({ length: MAX_PAGINI_ZI + 2 }, () => []) } })
    const rm = await cron(multe); expect(rm.body.partial).toBe(true); expect(rm.body.zile_partiale).toEqual([AZI]); expect(multe.gmailApeluri.filter(x => x === 'lista').length).toBe(MAX_PAGINI_ZI + ZILE_CRON)
  })
  it('P1 (Jakarinos #1425 r1): tipul din subiect e legat de cerere — import al cronului rămas în procesare; aceeași cerere_id + obiect fără tip / cu alt tip → CONFLICT_CERERE (fără parser); cronul cu același tip → reluat', async () => {
    // intern_creeaza ca în 20270301a: existent DOAR cu același hash al cererii (luna, varianta, perioada, CALEA, sha, nume, gmail) și același actor
    const bd = { importuri: [], nextId: 7 }
    const creeaza = args => {
      const h = JSON.stringify([args.p_luna, args.p_varianta, args.p_perioada_pana, args.p_storage_path, args.p_sha256_fisier, args.p_fisier_nume, args.p_gmail_message_id])
      const e = bd.importuri.find(i => i.cerere_id === args.p_cerere_id)
      if (e) return e.hash === h && e.propus_de === args.p_actor ? { data: { ok: true, import_id: e.import_id, stare: e.stare, existent: true } } : { data: { ok: false, cod: 'CONFLICT_CERERE', mesaj: 'm' } }
      const n = { import_id: bd.nextId++, stare: 'procesare', gmail_message_id: args.p_gmail_message_id, cerere_id: args.p_cerere_id, propus_de: args.p_actor, luna: args.p_luna, varianta: args.p_varianta, sha: args.p_sha256_fisier, hash: h }
      bd.importuri.push(n); return { data: { ok: true, import_id: n.import_id, stare: 'procesare', existent: false } }
    }
    const d1 = deps({ mesaje: { m1: MSG('m1', S_OCT) }, bd, rpc: { contab_expert_intern_creeaza: creeaza, contab_expert_intern_sigileaza: { error: { message: 'fetch failed' } } } })
    expect((await cron(d1)).body.raport[0]).toMatchObject({ cod: 'necunoscut', import_id: 7 }); expect(bd.importuri[0].stare).toBe('procesare')
    const chei = await cheiMesaj('m1', sha)
    const cer = { luna: '2026-10-01', varianta: 'intermediar', perioada_pana: '2026-10-22', fisier_nume: 'export.xlsx', bytes: BUN, gmail_message_id: 'm1', ...chei }
    for (const tip of [null, 'balanta_verificare']) {
      const d = deps({ bd, rpc: { contab_expert_intern_creeaza: creeaza } })
      const r = await propuneCaActor({ actor: AUTO, cerere: { ...cer, tip_subiect: tip }, identitate: IDENTITATE_MAIL }, d)
      expect([r.status, r.body.cod]).toEqual([409, 'CONFLICT_CERERE']); expect(d.apeluri.map(a => a.nume)).toEqual(['contab_expert_intern_creeaza']); expect(d.sterse).toEqual([])
    }
    const d2 = deps({ mesaje: { m1: MSG('m1', S_OCT) }, bd, rpc: { contab_expert_intern_creeaza: creeaza } })
    expect((await cron(d2)).body.raport[0]).toMatchObject({ cod: 'reluat', status: 200, import_id: 7 }); expect(bd.importuri).toHaveLength(1); expect(bd.importuri[0].stare).toBe('propus')
  })
  it('P1: preia (om) creează cu tipul din subiect; aceeași cerere_id trimisă apoi fără tip (încărcare manuală) → CONFLICT_CERERE, nu continuă importul', async () => {
    const bd = { importuri: [], nextId: 7 }
    const creeaza = args => {
      const h = JSON.stringify([args.p_luna, args.p_varianta, args.p_perioada_pana, args.p_storage_path, args.p_sha256_fisier, args.p_fisier_nume, args.p_gmail_message_id])
      const e = bd.importuri.find(i => i.cerere_id === args.p_cerere_id)
      if (e) return e.hash === h && e.propus_de === args.p_actor ? { data: { ok: true, import_id: e.import_id, stare: e.stare, existent: true } } : { data: { ok: false, cod: 'CONFLICT_CERERE', mesaj: 'm' } }
      bd.importuri.push({ import_id: bd.nextId++, stare: 'procesare', gmail_message_id: args.p_gmail_message_id, cerere_id: args.p_cerere_id, propus_de: args.p_actor, hash: h }); return { data: { ok: true, import_id: bd.nextId - 1, stare: 'procesare', existent: false } }
    }
    const d1 = deps({ mesaje: { m1: MSG('m1', S_OCT) }, bd, rpc: { contab_expert_intern_creeaza: creeaza, contab_expert_intern_adauga_sursa: { error: { status: 503 } } } })
    expect((await preia({ jwt: 'j', cerere: { gmail_message_id: 'm1', cerere_id: CER } }, d1)).body.cod).toBe('necunoscut')
    const cer = { luna: '2026-10-01', varianta: 'intermediar', perioada_pana: '2026-10-22', cerere_id: CER, fisier_nume: 'export.xlsx', bytes: BUN, gmail_message_id: 'm1' }
    const d2 = deps({ bd, rpc: { contab_expert_intern_creeaza: creeaza } })
    const r2 = await propuneCaActor({ actor: UID, cerere: cer }, d2)
    expect([r2.status, r2.body.cod]).toEqual([409, 'CONFLICT_CERERE']); expect(d2.apeluri.map(a => a.nume)).toEqual(['contab_expert_intern_creeaza'])
    const d3 = deps({ mesaje: { m1: MSG('m1', S_OCT) }, bd, rpc: { contab_expert_intern_creeaza: creeaza } })
    expect((await preia({ jwt: 'j', cerere: { gmail_message_id: 'm1', cerere_id: CER } }, d3)).body).toMatchObject({ cod: 'propus', import_id: 7 })   // același tip → continuă
  })
  it('obiectul există deja la calea deterministă → acceptat, nu se șterge nimic; refuz determinist la cale deterministă → obiectul rămâne', async () => {
    const d = deps({ mesaje: { m1: MSG('m1', S_OCT) }, upload: { error: { statusCode: '409', message: 'The resource already exists' } } })
    const r = await cron(d)
    expect(r.body.raport[0].cod).toBe('propus'); expect(d.sterse).toEqual([])
    const d2 = deps({ mesaje: { m1: MSG('m1', S_OCT) }, rpc: { contab_expert_intern_creeaza: { data: { ok: false, cod: 'FISIER_DUPLICAT', mesaj: 'm' } } } })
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
    expect((await cron(deps({ pagini: [[]] }))).body).toMatchObject({ ok: true, gasite: 0, raport: [] })
  })
})
