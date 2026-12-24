// Motorul chat-ului, documentele de la agrafă, pe un server FALS (date inventate, fără rețea): serverul fals de bază (chatFals.testutil.js)
// + tabelul chat_documente, funcția fn_chatdoc_trimite (regulile contractului din docs/chat/CHAT_WEB.md: membru, fișierul autorului,
// idempotența pe cheie + cererea, 23505 pe altă cerere), bucketul chat-documente FĂRĂ drept de ștergere pentru clienți și o încărcare
// XHR falsă (progres, întrerupere, anulare, 409 „există”). Valorile așteptate vin din serverul fals, nu din motor.
import { describe, it, expect, afterEach } from 'vitest'
import { creeazaMotorChat, stocareMemorie } from './chatMotor.js'
import { mesajeAfisate } from './chatLogica.js'
import { serverFals, clientFals, mediuFals, asteapta, pana, U1, U2, U3 } from './chatFals.testutil.js'

const AGRAFA = String.fromCodePoint(0x1F4CE) + ' '

function ceasManual() {
  let n = 0
  const t = new Map()
  return {
    setTimeout: (f, ms) => { const id = ++n; t.set(id, { f, ms }); return id },
    clearTimeout: id => { t.delete(id) },
    setInterval: () => ++n, clearInterval: () => {},
    ruleaza: () => { const de = [...t.entries()].filter(([, x]) => x.ms !== 99999); de.forEach(([id]) => t.delete(id)); de.forEach(([, x]) => x.f()); return de.length },
  }
}

// ─── serverul documentelor (fals) ───
function cuDocumente(s, { aplicata = true } = {}) {
  Object.assign(s, { docAplicata: aplicata, chat_documente: [], docFisiere: new Map(), xhr: [], semnateDoc: [], pierdeRaspunsDoc: 0, refuzDoc: null, incarcareMod: 'ok' })
  return s
}
const LIPSA_TABEL = { code: 'PGRST205', message: "Could not find the table 'public.chat_documente' in the schema cache" }
const LIPSA_FN = { code: 'PGRST202', message: 'Could not find the function public.fn_chatdoc_trimite(p_cale, p_chat_id, p_client_id, p_nume, p_reply_to_id) in the schema cache' }
const COL_DOC = ['mesaj_id', 'chat_id', 'cale', 'nume', 'extensie', 'mime', 'marime']

function trimiteFals(s, uid, a) {
  if (!s.docAplicata) return { data: null, error: LIPSA_FN, status: 404 }
  if (s.refuzDoc) { const e = s.refuzDoc; s.refuzDoc = null; return { data: null, error: e, status: 400 } }
  const cerere = [a.p_chat_id, a.p_cale, a.p_nume, a.p_reply_to_id ?? ''].join('|')
  const vechi = s.chat_messages.find(m => m.sender_id === uid && m.client_id === a.p_client_id)
  if (vechi) {
    const d = s.chat_documente.find(x => x.mesaj_id === vechi.id)
    return d && d.cerere === cerere ? { data: vechi.id, error: null, status: 200 } : { data: null, error: { code: '23505', message: 'CHAT_CHEIE_REFOLOSITA' }, status: 409 }
  }
  if (!s.membru(a.p_chat_id, uid)) return { data: null, error: { code: '42501', message: 'CHAT_ACCES_REFUZAT' }, status: 403 }
  const f = s.docFisiere.get(a.p_cale)
  if (!f) return { data: null, error: { code: 'PT409', message: 'CHAT_DOC_NEINCARCAT' }, status: 409 }
  if (f.proprietar !== uid) return { data: null, error: { code: '42501', message: 'CHAT_ACCES_REFUZAT' }, status: 403 }
  if (s.chat_documente.some(x => x.cale === a.p_cale)) return { data: null, error: { code: '23505', message: 'CHAT_DOC_DEJA_TRIMIS' }, status: 409 }
  const ext = a.p_cale.split('.').pop()
  const rand = { id: ++s.idMesaj, chat_id: Number(a.p_chat_id), sender_id: uid, content: AGRAFA + a.p_nume, imagine_path: null, created_at: s.ceas(), edited_at: null, deleted: false, client_id: a.p_client_id, reply_to_id: a.p_reply_to_id ?? null }
  s.chat_messages.push(rand)
  s.chat_documente.push({ mesaj_id: rand.id, chat_id: rand.chat_id, cale: a.p_cale, nume: a.p_nume, extensie: ext, mime: f.mime, marime: f.marime, cerere })
  s.emite('INSERT', rand)
  if (s.pierdeRaspunsDoc > 0) { s.pierdeRaspunsDoc--; return { data: null, error: { message: 'TypeError: Failed to fetch', code: '' }, status: 0 } }
  return { data: rand.id, error: null, status: 200 }
}

function clientDoc(s, uid) {
  const c = clientFals(s, uid)
  const fromVechi = c.from, rpcVechi = c.rpc, storageVechi = c.storage.from
  c.supabaseUrl = 'https://fals.local'; c.supabaseKey = 'cheie-anon'
  c.auth.getSession = async () => ({ data: { session: { access_token: 'tok-' + uid } } })
  const thenabil = fn => { const q = { abortSignal: () => q, then: (res, rej) => Promise.resolve().then(fn).then(res, rej) }; return q }
  c.from = tabel => {
    if (tabel !== 'chat_documente') return fromVechi(tabel)
    const f = { in: null, eq: [], lim: null }
    const q = thenabil(() => {
      s.cereri.push({ tabel, op: 'select', ...f })
      if (s.offline) return { data: null, error: { message: 'TypeError: Failed to fetch', code: '' }, status: 0 }
      if (!s.docAplicata) return { data: null, error: LIPSA_TABEL, status: 404 }
      let r = s.chat_documente.filter(d => s.membru(d.chat_id, uid) && s.chat_messages.some(m => m.id === d.mesaj_id && !m.deleted))
      r = r.filter(d => f.eq.every(([k, v]) => String(d[k]) === String(v)))
      if (f.in) r = r.filter(d => f.in[1].map(String).includes(String(d[f.in[0]])))
      if (f.lim != null) r = r.slice(0, f.lim)
      return { data: r.map(d => Object.fromEntries(COL_DOC.map(k => [k, d[k]]))), error: null, status: 200 }
    })
    Object.assign(q, { select: () => q, in: (k, v) => { f.in = [k, v]; return q }, eq: (k, v) => { f.eq.push([k, v]); return q }, limit: n => { f.lim = n; return q } })
    return q
  }
  c.rpc = (fn, args) => {
    if (fn !== 'fn_chatdoc_trimite') return rpcVechi(fn, args)
    return thenabil(() => { s.rpc.push({ fn, args, uid }); return s.offline ? { data: null, error: { message: 'TypeError: Failed to fetch' }, status: 0 } : trimiteFals(s, uid, args) })
  }
  c.storage.from = bucket => {
    const b = storageVechi(bucket)
    if (bucket !== 'chat-documente') return b
    return {
      ...b,
      // clienții NU au drept de ștergere în bucket (ca migrarea): orice cerere = listă goală, nimic șters
      remove: async cai => { s.stergeri.push(...cai); return { data: [], error: null } },
      createSignedUrl: async (cale, sec, opt) => { s.semnateDoc.push({ cale, sec, opt, uid }); return { data: { signedUrl: `https://fals.local/doc/${cale}?e=${sec}` }, error: null } },
    }
  }
  return c
}

// XHR fals: încărcarea în bucket (ca serviciul Storage: doar membrii, 409 dacă există); s.incarcareMod: ok | cade | blocat | refuz
function xhrFals(s, uid) {
  return () => {
    const x = { antete: {}, upload: {}, status: 0, responseText: '', abort() { this.abortat = true; this.onabort?.() } }
    x.open = (metoda, url) => { x.metoda = metoda; x.url = url }
    x.setRequestHeader = (k, v) => { x.antete[k.toLowerCase()] = v }
    x.send = corp => {
      s.xhr.push(x)
      x.corp = corp
      const mod = s.incarcareMod
      Promise.resolve().then(async () => {
        await asteapta(1)
        if (x.abortat) return
        x.upload.onprogress?.({ lengthComputable: true, loaded: Math.floor(corp.size / 2), total: corp.size })
        await asteapta(1)
        if (x.abortat || mod === 'blocat') return
        if (mod === 'cade' || s.offline) { x.onerror?.(); return }
        const cale = decodeURIComponent(x.url.split('/storage/v1/object/chat-documente/')[1] || '')
        const chat = Number(cale.split('/')[0])
        if (mod === 'refuz' || !s.membru(chat, uid)) { x.status = 400; x.responseText = JSON.stringify({ statusCode: '403', error: 'Unauthorized', message: 'new row violates row-level security policy' }); x.onload?.(); return }
        if (s.docFisiere.has(cale)) { x.status = 400; x.responseText = JSON.stringify({ statusCode: '409', error: 'Duplicate', message: 'The resource already exists' }); x.onload?.(); return }
        s.docFisiere.set(cale, { proprietar: uid, marime: corp.size, mime: x.antete['content-type'] })
        x.upload.onprogress?.({ lengthComputable: true, loaded: corp.size, total: corp.size })
        x.status = 200; x.responseText = JSON.stringify({ Key: 'chat-documente/' + cale }); x.onload?.()
      })
    }
    return x
  }
}

const motoare = []
afterEach(() => { motoare.splice(0).forEach(m => m.opreste()) })
let nUuid = 0
const uuidTest = () => `00000000-0000-4000-9000-${String(++nUuid).padStart(12, '0')}`
function motor(s, { uid = U1, ceas = ceasManual(), mediu = mediuFals() } = {}) {
  const m = creeazaMotorChat({ client: clientDoc(s, uid), userId: uid, mediu: { ...mediu, stocare: stocareMemorie(), uuid: uuidTest, timeoutMs: 99999, xhr: xhrFals(s, uid), ...ceas } })
  motoare.push(m)
  return { m, ceas }
}
const pdf = (nume = 'Raport.pdf', n = 64) => new File([new Uint8Array([...'%PDF-1.7\n'].map(c => c.charCodeAt(0)).concat(new Array(n).fill(32)))], nume, { type: 'application/pdf' })
const afisate = m => { const st = m.stare(); return mesajeAfisate(st.conv.mesaje, [...st.coada, ...st.imagini, ...st.documente], st.conv.chatId) }

describe('documente: migrarea neaplicată', () => {
  it('opțiunea devine „indisponibilă” și nimic nu pleacă', async () => {
    const s = cuDocumente(serverFals(), { aplicata: false }); const chat = s.adaugaChat()
    const { m } = motor(s)
    await m.deschideConversatie(chat)
    expect(await m.verificaDocumente()).toBe(false)
    expect(m.stare().docSuport).toBe(false)
    const r = await m.trimiteDocument(chat, pdf())
    expect(r.ok).toBe(false)
    expect(r.motiv).toMatch(/nu sunt încă disponibile/)
    expect(s.xhr).toHaveLength(0)
    expect(s.rpc.filter(x => x.fn === 'fn_chatdoc_trimite')).toHaveLength(0)
  })
  it('o eroare de rețea NU se ia drept „indisponibil” (se mai întreabă)', async () => {
    const s = cuDocumente(serverFals()); const chat = s.adaugaChat()
    const { m } = motor(s)
    await m.deschideConversatie(chat)
    s.offline = true
    expect(await m.verificaDocumente()).toBe(null)
    s.offline = false
    expect(await m.verificaDocumente()).toBe(true)
  })
})

describe('documente: trimiterea', () => {
  it('încărcare cu tipul canonic și fără suprascriere, progres, apoi un singur mesaj „📎 nume” cu documentul', async () => {
    const s = cuDocumente(serverFals()); const chat = s.adaugaChat()
    const { m } = motor(s)
    await m.deschideConversatie(chat)
    const progrese = new Set()
    m.aboneaza(() => { for (const d of m.stare().documente) progrese.add(Math.round(d.progres * 100)) })
    const r = await m.trimiteDocument(chat, new File([new Uint8Array([0x50, 0x4B, 3, 4, 1, 2])], 'C:\\x\\Situație  lucrări.xlsx', { type: 'application/octet-stream' }))
    expect(r.ok).toBe(true)
    expect(m.stare().documente).toHaveLength(1)
    await pana(() => m.stare().documente.length === 0)
    const x = s.xhr[0]
    expect(x.metoda).toBe('POST')
    expect(x.url).toBe(`https://fals.local/storage/v1/object/chat-documente/${chat}/${r.client_id}.xlsx`)
    expect(x.antete['content-type']).toBe('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
    expect(x.antete['x-upsert']).toBe('false')
    expect(x.antete.authorization).toBe('Bearer tok-' + U1)
    expect(progrese.has(50)).toBe(true)
    const trimise = s.chat_messages.filter(z => z.client_id === r.client_id)
    expect(trimise).toHaveLength(1)
    expect(trimise[0].content).toBe(AGRAFA + 'Situație lucrări.xlsx')
    expect(s.chat_documente).toHaveLength(1)
    expect(m.stare().docInfo[trimise[0].id]).toMatchObject({ nume: 'Situație lucrări.xlsx', extensie: 'xlsx', marime: 6 })
    expect(afisate(m).filter(z => z.content === AGRAFA + 'Situație lucrări.xlsx')).toHaveLength(1)
  })
  it.each([
    ['prea mare', { name: 'mare.pdf', size: 26214401, type: 'application/pdf' }, /prea mare/],
    ['tip nepermis', { name: 'pagina.html', size: 10, type: 'text/html' }, /nepermis/],
    ['macro redenumit', new File([new Uint8Array([0x50, 0x4B, 3, 4, ...[...'xl/vbaProject.bin'].map(c => c.charCodeAt(0))])], 'a.xlsx'), /macro/],
  ])('%s: mesaj clar, nimic încărcat', async (_n, f, motiv) => {
    const s = cuDocumente(serverFals()); const chat = s.adaugaChat()
    const { m } = motor(s)
    await m.deschideConversatie(chat)
    const r = await m.trimiteDocument(chat, f)
    expect(r.ok).toBe(false)
    expect(r.motiv).toMatch(motiv)
    await asteapta(5)
    expect(s.xhr).toHaveLength(0)
    expect(m.stare().documente).toHaveLength(0)
  })
  it('legătura cade în timpul încărcării: rămâne în așteptare, se reia singură și pleacă o singură dată', async () => {
    const s = cuDocumente(serverFals()); const chat = s.adaugaChat()
    const { m, ceas } = motor(s)
    await m.deschideConversatie(chat)
    s.incarcareMod = 'cade'
    const r = await m.trimiteDocument(chat, pdf())
    await pana(() => s.xhr.length === 1 && m.stare().documente[0]?.faza === 'coada')
    expect(m.stare().documente[0]).toMatchObject({ stare: 'asteptare', incarcat: false })
    expect(s.docFisiere.size).toBe(0)
    s.incarcareMod = 'ok'
    ceas.ruleaza()
    await pana(() => m.stare().documente.length === 0)
    expect(s.xhr).toHaveLength(2)
    expect(s.chat_messages.filter(z => z.client_id === r.client_id)).toHaveLength(1)
  })
  it('fișierul urcat, răspunsul trimiterii pierdut (mesajul scris): reluarea dă ACELAȘI mesaj, fără dublură; reîncărcarea primește „există”', async () => {
    const s = cuDocumente(serverFals()); const chat = s.adaugaChat()
    const { m, ceas } = motor(s)
    await m.deschideConversatie(chat)
    s.pierdeRaspunsDoc = 1
    const r = await m.trimiteDocument(chat, pdf())
    await pana(() => s.rpc.filter(x => x.fn === 'fn_chatdoc_trimite').length === 1 && m.stare().documente[0]?.faza === 'coada')
    expect(m.stare().documente[0]).toMatchObject({ stare: 'asteptare', incarcat: true })
    ceas.ruleaza()
    await pana(() => m.stare().documente.length === 0)
    const apeluri = s.rpc.filter(x => x.fn === 'fn_chatdoc_trimite')
    expect(apeluri).toHaveLength(2)
    expect(apeluri[1].args).toEqual(apeluri[0].args)
    expect(s.chat_messages.filter(z => z.client_id === r.client_id)).toHaveLength(1)
    expect(s.chat_documente).toHaveLength(1)
  })
  it('încărcarea reluată după ce fișierul a ajuns totuși (409 „există”) merge mai departe', async () => {
    const s = cuDocumente(serverFals()); const chat = s.adaugaChat()
    const { m } = motor(s)
    await m.deschideConversatie(chat)
    const cid = '00000000-0000-4000-9000-' + String(nUuid + 1).padStart(12, '0')
    s.docFisiere.set(`${chat}/${cid}.pdf`, { proprietar: U1, marime: 73, mime: 'application/pdf' })
    const r = await m.trimiteDocument(chat, pdf())
    expect(r.client_id).toBe(cid)
    await pana(() => m.stare().documente.length === 0)
    expect(s.xhr[0].status).toBe(400)
    expect(s.chat_messages.filter(z => z.client_id === cid)).toHaveLength(1)
  })
  it('refuz sigur (nu mai e membru): „eșuat” cu motivul, fără nicio cerere de ștergere; „Renunță” îl scoate', async () => {
    const s = cuDocumente(serverFals()); const chat = s.adaugaChat()
    const { m } = motor(s)
    await m.deschideConversatie(chat)
    s.refuzDoc = { code: '42501', message: 'CHAT_ACCES_REFUZAT' }
    const r = await m.trimiteDocument(chat, pdf())
    await pana(() => m.stare().documente[0]?.stare === 'esuat')
    expect(m.stare().documente[0].motiv).toMatch(/membru/)
    expect(s.stergeri).toEqual([])
    expect(s.docFisiere.size).toBe(1)
    // Reîncearcă: același fișier (deja urcat), aceeași cheie
    m.reincearca(r.client_id)
    await pana(() => m.stare().documente.length === 0)
    expect(s.xhr).toHaveLength(1)
    expect(s.chat_messages.filter(z => z.client_id === r.client_id)).toHaveLength(1)
  })
  it('anularea în timpul încărcării: cererea se oprește, nimic nu se trimite și nimic nu se șterge', async () => {
    const s = cuDocumente(serverFals()); const chat = s.adaugaChat()
    const { m } = motor(s)
    await m.deschideConversatie(chat)
    s.incarcareMod = 'blocat'
    const r = await m.trimiteDocument(chat, pdf())
    await pana(() => s.xhr.length === 1 && m.stare().documente[0]?.faza === 'incarcare')
    await m.anuleazaDocument(r.client_id)
    await pana(() => m.stare().documente.length === 0)
    expect(s.xhr[0].abortat).toBe(true)
    expect(s.rpc.filter(x => x.fn === 'fn_chatdoc_trimite')).toHaveLength(0)
    expect(s.stergeri).toEqual([])
    expect(s.chat_messages.filter(z => z.client_id === r.client_id)).toHaveLength(0)
  })
  it('anularea după o trimitere cu rezultat necunoscut care totuși a scris mesajul: mesajul rămâne (e trimis)', async () => {
    const s = cuDocumente(serverFals()); const chat = s.adaugaChat()
    const { m } = motor(s)
    await m.deschideConversatie(chat)
    s.pierdeRaspunsDoc = 1
    const r = await m.trimiteDocument(chat, pdf())
    await pana(() => s.rpc.filter(x => x.fn === 'fn_chatdoc_trimite').length === 1 && m.stare().documente[0]?.faza === 'coada')
    await m.anuleazaDocument(r.client_id)
    await pana(() => m.stare().documente.length === 0)
    const mesaj = s.chat_messages.find(z => z.client_id === r.client_id)
    expect(mesaj).toBeTruthy()
    expect(m.stare().docInfo[mesaj.id]).toMatchObject({ nume: 'Raport.pdf' })
    expect(afisate(m).filter(z => z.id === mesaj.id)).toHaveLength(1)
  })
})

describe('documente: citirea și descărcarea', () => {
  it('mesajul „📎 …” al altcuiva primește documentul; legătura semnată scurtă cu numele original, cerută la apăsare', async () => {
    const s = cuDocumente(serverFals()); const chat = s.adaugaChat({ members: [U1, U2] })
    const { m: m2 } = motor(s, { uid: U2 })
    await m2.deschideConversatie(chat)
    s.incarcareMod = 'ok'
    await m2.trimiteDocument(chat, pdf('Plan șantier.pdf'))
    await pana(() => s.chat_documente.length === 1)
    const { m } = motor(s)
    await m.deschideConversatie(chat)
    const mid = s.chat_documente[0].mesaj_id
    await pana(() => m.stare().docInfo[mid])
    expect(m.stare().docInfo[mid]).toMatchObject({ nume: 'Plan șantier.pdf', extensie: 'pdf', mime: 'application/pdf' })
    expect(s.semnateDoc).toHaveLength(0)
    const l = await m.linkDocument(s.chat_documente[0].cale, 'Plan șantier.pdf')
    expect(l.ok).toBe(true)
    expect(s.semnateDoc).toEqual([{ cale: s.chat_documente[0].cale, sec: 120, opt: { download: 'Plan șantier.pdf' }, uid: U1 }])
    const v = await m.linkDocument(s.chat_documente[0].cale, 'Plan șantier.pdf', { descarca: false })
    expect(v.ok).toBe(true)
    expect(s.semnateDoc[1].opt).toBeUndefined()
  })
  it('un mesaj „📎 …” fără document (text scris de mână) rămâne mesaj obișnuit; nemembrul nu vede rândul', async () => {
    const s = cuDocumente(serverFals()); const chat = s.adaugaChat({ members: [U1, U2] })
    const scris = s.adaugaMesaj({ chat_id: chat, content: AGRAFA + 'doar text' })
    const { m } = motor(s)
    await m.deschideConversatie(chat)
    await pana(() => scris.id in m.stare().docInfo)
    expect(m.stare().docInfo[scris.id]).toBeNull()
    const { m: m3 } = motor(s, { uid: U3 })
    await m3._intern.asiguraDocumente([scris])
    expect(m3.stare().docInfo[scris.id]).toBeNull()
  })
})
