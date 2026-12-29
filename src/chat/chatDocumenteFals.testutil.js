// Serverul FALS al documentelor de la agrafă (date inventate, fără rețea), peste serverul fals al chat-ului (chatFals.testutil.js):
// tabelul chat_documente, funcția fn_chatdoc_trimite (regulile contractului din docs/chat/CHAT_WEB.md: membru, fișierul autorului,
// idempotența pe cheie + cerere, 23505 pe altă cerere), bucketul chat-documente FĂRĂ drept de ștergere pentru clienți (ca migrarea
// 20270314a), legăturile semnate și o încărcare XHR falsă (progres, întrerupere, blocare, refuz, 409 „există”).
// Comutatoare pe server: docAplicata (false = migrarea neaplicată: PGRST205 / PGRST202), incarcareMod (ok | cade | blocat | refuz),
// pierdeRaspunsDoc (câte trimiteri se scriu dar răspunsul se pierde), refuzDoc (următoarea trimitere refuzată cu eroarea dată),
// amanaCommitDoc (câte trimiteri expiră la client ÎNAINTE să se scrie; scrierea lor stă în commituriAmanate și se face la cerere),
// eroareCitireDoc (câte citiri chat_documente pe id-urile mesajelor dau 503), amanaSemnare (legăturile semnate așteaptă elibereazaSemnari()).
import { clientFals, asteapta } from './chatFals.testutil.js'

export const AGRAFA = String.fromCodePoint(0x1F4CE) + ' '
const LIPSA_TABEL = { code: 'PGRST205', message: "Could not find the table 'public.chat_documente' in the schema cache" }
const LIPSA_FN = { code: 'PGRST202', message: 'Could not find the function public.fn_chatdoc_trimite(p_cale, p_chat_id, p_client_id, p_nume, p_reply_to_id) in the schema cache' }
const COL_DOC = ['mesaj_id', 'chat_id', 'cale', 'nume', 'extensie', 'mime', 'marime']

export function cuDocumente(s, { aplicata = true } = {}) {
  Object.assign(s, { docAplicata: aplicata, chat_documente: [], docFisiere: new Map(), xhr: [], semnateDoc: [], pierdeRaspunsDoc: 0, refuzDoc: null, incarcareMod: 'ok',
    amanaCommitDoc: 0, commituriAmanate: [], eroareCitireDoc: 0, amanaSemnare: false, semnariAmanate: [] })
  s.elibereazaSemnari = () => { const l = s.semnariAmanate.splice(0); l.forEach(f => f()); return l.length }
  return s
}

/** un document deja trimis (fișier + mesaj „📎 nume” + rândul documentului), ca în baza reală */
export function adaugaDocument(s, { chat_id, sender_id, nume = 'Raport.pdf', marime = 2048 }) {
  const ext = nume.split('.').pop().toLowerCase()
  const cale = `${chat_id}/00000000-0000-4000-a000-${String(s.chat_documente.length + 1).padStart(12, '0')}.${ext}`
  const m = s.adaugaMesaj({ chat_id, sender_id, content: AGRAFA + nume })
  s.docFisiere.set(cale, { proprietar: sender_id, marime, mime: ext === 'pdf' ? 'application/pdf' : 'application/octet-stream' })
  s.chat_documente.push({ mesaj_id: m.id, chat_id: Number(chat_id), cale, nume, extensie: ext, mime: s.docFisiere.get(cale).mime, marime, cerere: '' })
  return { mesaj: m, cale }
}

// etapa 3 (20270327a, s.et3): tipurile audio ale listei pozitive (fn_chatdoc_mime), cu tipul canonic al fiecărei extensii
export const MIME_AUDIO = { m4a: 'audio/mp4', mp3: 'audio/mpeg', aac: 'audio/aac', ogg: 'audio/ogg', opus: 'audio/ogg', wav: 'audio/wav', webm: 'audio/webm', amr: 'audio/amr' }
const LIPSA_FN_VOCAL = { code: 'PGRST202', message: 'Could not find the function public.fn_chatdoc_trimite_vocal(p_cale, p_chat_id, p_client_id, p_durata_s, p_reply_to_id) in the schema cache' }

// fn_chatdoc_scrie (20270327a): durata (doar la vocal) verificată ÎNAINTEA lacătului; amprenta cererii include durata; textul „🎤 Mesaj vocal (m:ss)”
function trimiteFals(s, uid, a, vocal = false) {
  if (!s.docAplicata) return { data: null, error: LIPSA_FN, status: 404 }
  if (vocal && !s.et3) return { data: null, error: LIPSA_FN_VOCAL, status: 404 }
  if (s.refuzDoc) { const e = s.refuzDoc; s.refuzDoc = null; return { data: null, error: e, status: 400 } }
  const durata = vocal ? (a.p_durata_s ?? 0) : null
  if (vocal && !(Number.isInteger(durata) && durata >= 1 && durata <= 300)) return { data: null, error: { code: 'PT400', message: 'CHAT_DOC_DURATA_INVALIDA' }, status: 400 }
  if (vocal) a = { ...a, p_nume: 'Mesaj vocal.' + String(a.p_cale || '').split('.')[1] }
  const cerere = [a.p_chat_id, a.p_cale, a.p_nume, a.p_reply_to_id ?? ''].join('|') + (vocal ? `|v${durata}` : '')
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
  // INSERT-ul mesajului: întâi trigger-ul conversațiilor în doi (20270327a, PT409 dacă un cont e inactiv), apoi cheia străină a
  // citatului (același chat), după lacăt și după căutarea cheii; ambele = nimic scris
  const di = s.verificaDirectScriere ? s.verificaDirectScriere(a.p_chat_id, uid) : null
  if (di) return { data: null, error: di, status: 409 }
  const fk = s.verificaCitat ? s.verificaCitat(a.p_chat_id, a.p_reply_to_id ?? null) : null
  if (fk) return { data: null, error: fk, status: 409 }
  const ext = a.p_cale.split('.').pop()
  // vocal: doar audio, iar tipul din Storage = EXACT tipul canonic al extensiei (altfel CHAT_DOC_TIP_NEPERMIS)
  if (vocal && (!MIME_AUDIO[ext] || f.mime !== MIME_AUDIO[ext])) return { data: null, error: { code: 'PT400', message: 'CHAT_DOC_TIP_NEPERMIS' }, status: 400 }
  const continut = vocal ? `${String.fromCodePoint(0x1F3A4)} Mesaj vocal (${Math.floor(durata / 60)}:${String(durata % 60).padStart(2, '0')})` : AGRAFA + a.p_nume
  const rand = { id: ++s.idMesaj, chat_id: Number(a.p_chat_id), sender_id: uid, content: continut, imagine_path: null, created_at: s.ceas(), edited_at: null, deleted: false, client_id: a.p_client_id, reply_to_id: a.p_reply_to_id ?? null }
  s.chat_messages.push(rand)
  s.chat_documente.push({ mesaj_id: rand.id, chat_id: rand.chat_id, cale: a.p_cale, nume: a.p_nume, extensie: ext, mime: f.mime, marime: f.marime, cerere, vocal, durata_s: durata })
  s.emite('INSERT', rand)
  if (s.pierdeRaspunsDoc > 0) { s.pierdeRaspunsDoc--; return { data: null, error: { message: 'TypeError: Failed to fetch', code: '' }, status: 0 } }
  return { data: rand.id, error: null, status: 200 }
}

/** clientul unui utilizator, cu documentele; `baza` = un client fals deja făcut (ex. cu autentificare), altfel clientFals */
export function clientDoc(s, uid, baza = null) {
  const c = baza || clientFals(s, uid)
  const fromVechi = c.from, rpcVechi = c.rpc, storageVechi = c.storage.from
  c.supabaseUrl = 'https://fals.local'; c.supabaseKey = 'cheie-anon'
  if (!c.auth.getSession) c.auth.getSession = async () => ({ data: { session: { access_token: 'tok-' + uid } } })
  const thenabil = fn => { const q = { abortSignal: () => q, then: (res, rej) => Promise.resolve().then(fn).then(res, rej) }; return q }
  c.from = tabel => {
    if (tabel !== 'chat_documente') return fromVechi(tabel)
    const f = { in: null, eq: [], lim: null, cols: '*' }
    const q = thenabil(() => {
      s.cereri.push({ tabel, op: 'select', ...f })
      if (s.offline) return { data: null, error: { message: 'TypeError: Failed to fetch', code: '' }, status: 0 }
      if (!s.docAplicata) return { data: null, error: LIPSA_TABEL, status: 404 }
      const cols = String(f.cols).split(',').map(x => x.trim()).filter(Boolean)
      // coloanele etapei 3 (vocal, durata_s) nu există înainte de migrare
      if (!s.et3 && cols.some(k => k === 'vocal' || k === 'durata_s')) return { data: null, error: { code: '42703', message: 'column chat_documente.vocal does not exist' }, status: 400 }
      if (f.in && s.eroareCitireDoc > 0) { s.eroareCitireDoc--; return { data: null, error: { message: 'upstream unavailable', code: '' }, status: 503 } }
      let r = s.chat_documente.filter(d => s.membru(d.chat_id, uid) && s.chat_messages.some(m => m.id === d.mesaj_id && !m.deleted))
      r = r.filter(d => f.eq.every(([k, v]) => String(d[k]) === String(v)))
      if (f.in) r = r.filter(d => f.in[1].map(String).includes(String(d[f.in[0]])))
      if (f.lim != null) r = r.slice(0, f.lim)
      const ies = cols.length && cols[0] !== '*' ? cols : COL_DOC
      return { data: r.map(d => Object.fromEntries(ies.map(k => [k, k === 'vocal' ? d.vocal === true : k === 'durata_s' ? d.durata_s ?? null : d[k]]))), error: null, status: 200 }
    })
    Object.assign(q, { select: c => { f.cols = c || '*'; return q }, in: (k, v) => { f.in = [k, v]; return q }, eq: (k, v) => { f.eq.push([k, v]); return q }, limit: n => { f.lim = n; return q } })
    return q
  }
  c.rpc = (fn, args) => {
    if (fn !== 'fn_chatdoc_trimite' && fn !== 'fn_chatdoc_trimite_vocal') return rpcVechi(fn, args)
    const vocal = fn === 'fn_chatdoc_trimite_vocal'
    return thenabil(() => {
      s.rpc.push({ fn, args, uid })
      if (s.offline) return { data: null, error: { message: 'TypeError: Failed to fetch' }, status: 0 }
      // cererea a plecat, clientul a renunțat s-o aștepte (timp depășit), serverul o scrie MAI TÂRZIU
      if (s.amanaCommitDoc > 0) { s.amanaCommitDoc--; s.commituriAmanate.push(() => trimiteFals(s, uid, args, vocal)); return { data: null, error: { message: 'Timp depășit', code: '' }, status: 0 } }
      return trimiteFals(s, uid, args, vocal)
    })
  }
  c.storage.from = bucket => {
    const b = storageVechi(bucket)
    if (bucket !== 'chat-documente') return b
    return {
      ...b,
      // clienții NU au drept de ștergere în bucket (ca migrarea): orice cerere = listă goală, nimic șters
      remove: async cai => { s.stergeri.push(...cai); return { data: [], error: null } },
      createSignedUrl: async (cale, sec, opt) => {
        s.semnateDoc.push({ cale, sec, opt, uid })
        if (s.amanaSemnare) await new Promise(res => s.semnariAmanate.push(res))
        const d = s.chat_documente.find(x => x.cale === cale)
        if (!d || !s.membru(d.chat_id, uid)) return { data: null, error: { statusCode: '400', message: 'Object not found' } }
        return { data: { signedUrl: `https://fals.local/doc/${cale}?e=${sec}` }, error: null }
      },
    }
  }
  return c
}

/** fabrica de XHR fals pentru încărcarea în bucket (ca serviciul Storage: doar membrii, 409 dacă există) */
export function xhrFals(s, uid) {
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
        // bucketul: tipurile audio se acceptă doar după 20270327a (înainte: 415 invalid_mime_type)
        if (String(x.antete['content-type'] || '').startsWith('audio/') && !(s.et3 && Object.values(MIME_AUDIO).includes(x.antete['content-type']))) {
          x.status = 415; x.responseText = JSON.stringify({ statusCode: '415', error: 'invalid_mime_type', message: `mime type ${x.antete['content-type']} is not supported` }); x.onload?.(); return
        }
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

/** un PDF mic (semnătura reală la început) */
export const pdfFals = (nume = 'Raport.pdf', n = 64) => new File([new Uint8Array([...'%PDF-1.7\n'].map(c => c.charCodeAt(0)).concat(new Array(n).fill(32)))], nume, { type: 'application/pdf' })
