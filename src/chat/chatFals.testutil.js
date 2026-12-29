// Server Supabase FALS pentru testele chat-ului (date inventate, fără rețea): tabelele reale ale chat-ului (structura din producție,
// chat_schema_prod_2412), v_chat_list calculată pe utilizator, RLS simplificat (mesajele / membrii doar pentru membri), unicitatea
// (sender_id, client_id) din contract (23505), CHECK-ul pe conținut, Realtime (INSERT / UPDATE doar către membri), Storage (chat-imagini).
// Comutatoare: areClientId = false → migrarea chat-ului NEaplicată (PGRST204 la scriere, 42703 la citire), areFnCreeaza = false;
// politicaStergere = false (ca azi în producție: bucketul nu are politică DELETE → remove nu șterge nimic, fără eroare);
// offline = orice cerere întoarce status 0 fără efect; pierdeConfirmari = câte scrieri se fac în bază dar răspunsul se pierde (status 0);
// opreste(tabel) = următoarea citire din tabel așteaptă până o eliberezi (răspuns întârziat).
import { microsDin, isoDinMicros } from './chatLogica.js'

export const U1 = '00000000-0000-4000-8000-000000000001'
export const U2 = '00000000-0000-4000-8000-000000000002'
export const U3 = '00000000-0000-4000-8000-000000000003'

const cmp = (a, b) => (a < b ? -1 : a > b ? 1 : 0)

/** ILIKE ca în Postgres: „\” scapă următorul caracter, % = orice șir, _ = un caracter; „*” = % (PostgREST); fără majuscule */
function likeRegex(tipar) {
  let re = ''
  for (let i = 0; i < tipar.length; i++) {
    const ch = tipar[i]
    if (ch === '\\' && i + 1 < tipar.length) { re += tipar[++i].replace(/[.*+?^${}()|[\]\\/]/g, '\\$&'); continue }
    if (ch === '%' || ch === '*') re += '[\\s\\S]*'
    else if (ch === '_') re += '[\\s\\S]'
    else re += ch.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&')
  }
  return new RegExp('^' + re + '$', 'iu')
}
/** filtrul .or al citirii mențiunilor: and(chat_id.eq.N,created_at.gt."ts") sau chat_id.eq.N, separate prin virgulă; altceva = null */
function termeniChatCitit(or) {
  const r = []
  const re = /(?:^|,)(?:and\(chat_id\.eq\.(\d+),created_at\.gt\."([^"]+)"\)|chat_id\.eq\.(\d+))(?=,|$)/gy
  let m, p = 0
  while ((m = re.exec(or))) { r.push(m[1] ? [Number(m[1]), m[2]] : [Number(m[3]), null]); p = re.lastIndex }
  return r.length && p === or.length ? r : null
}

// Etapa 3 (et3 = true: migrarea 20270327a APLICATĂ; implicit neaplicată = funcțiile lipsesc, PGRST202), după SQL-ul migrării:
//   fn_chat_direct_deschide (42501 fără cont activ, PT400 CHAT_DIRECT_INVALID, găsește perechea ÎNAINTE de verificarea celuilalt,
//   PT409 CHAT_DIRECT_CONT_INACTIV doar la creare, ocupatDirect = câte apeluri dau 55P03), fn_chat_directe_mele (numele celuilalt cu
//   spațiile comprimate, „Coleg” fără nume, poate_scrie = ambii membri activi), trigger-ul mesajelor (PT409 pentru cei doi membri, înaintea
//   politicii și a unicității), chat_members.muted modificabil doar de membrul însuși. inactivi = conturile dezactivate.
export function serverFals({ areClientId = true, areFnCreeaza = true, start = '2026-12-20T08:00:00.000000Z', et3 = false } = {}) {
  let us = microsDin(start)
  const ceas = () => { us += 1000; return isoDinMicros(us) }
  const s = {
    areClientId, areFnCreeaza, offline: false, pierdeConfirmari: 0, politicaStergere: false,
    internal_chats: [], chat_members: [], chat_messages: [], profiles: [],
    fisiere: new Map(), semnate: 0, idMesaj: 1000, idChat: 10,
    canale: [], realtimeOprit: false, opriri: new Map(), cereri: [], rpc: [], stergeri: [],
    et3, chat_directe: [], inactivi: new Set(), ocupatDirect: 0,
  }
  s.activ = u => !!u && !s.inactivi.has(u) && s.profiles.some(p => p.id === u)
  s.eDirect = chatId => s.internal_chats.some(c => c.id === Number(chatId) && c.chat_type === 'direct')
  s.directPoateScrie = chatId => !s.eDirect(chatId) || s.chat_members.filter(m => m.chat_id === Number(chatId) && s.activ(m.user_id)).length === 2
  /** trigger-ul trg_chat_direct_mesaj (BEFORE INSERT, orice cale): null sau eroarea PT409, doar pentru membrii conversației */
  s.verificaDirectScriere = (chatId, uid) => (s.et3 && !s.directPoateScrie(chatId) && s.membru(chatId, uid)
    ? { code: 'PT409', message: 'CHAT_DIRECT_CONT_INACTIV', details: null, hint: null } : null)
  /** o conversație în doi deja existentă (perechea ordonată, ca în chat_directe) */
  s.adaugaDirect = (a, b) => {
    const [mic, mare] = a < b ? [a, b] : [b, a]
    const id = ++s.idChat
    s.internal_chats.push({ id, name: 'Conversație în doi', description: null, chat_type: 'direct', is_general: false, avatar_emoji: '💬', created_by: a, archived: false, created_at: ceas(), updated_at: ceas() })
    for (const u of [mic, mare]) s.chat_members.push({ id: s.chat_members.length + 1, chat_id: id, user_id: u, member_role: 'member', joined_at: ceas(), last_read_at: start, muted: false, notifications_enabled: true })
    s.chat_directe.push({ user_mic: mic, user_mare: mare, chat_id: id })
    return id
  }
  s.ceas = ceas
  s.ascAuth = new Set()
  s.emiteAuth = ev => { for (const f of [...s.ascAuth]) f(ev, null) }
  s.membru = (chatId, uid) => s.chat_members.some(m => m.chat_id === Number(chatId) && m.user_id === uid)
  s.adaugaChat = ({ id, name, members = [U1, U2], muted = {} } = {}) => {
    const cid = id ?? ++s.idChat
    s.internal_chats.push({ id: cid, name: name || `Grup ${cid}`, description: null, chat_type: 'group', is_general: false, avatar_emoji: '🏗️', created_by: members[0], archived: false, created_at: ceas(), updated_at: ceas() })
    members.forEach((u, i) => s.chat_members.push({ id: s.chat_members.length + 1, chat_id: cid, user_id: u, member_role: i === 0 ? 'admin' : 'member', joined_at: ceas(), last_read_at: start, muted: !!muted[u], notifications_enabled: true }))
    return cid
  }
  s.adaugaMesaj = ({ chat_id, sender_id = U2, content = 'mesaj', created_at, imagine_path = null, client_id = null, reply_to_id = null } = {}) => {
    const r = { id: ++s.idMesaj, chat_id: Number(chat_id), sender_id, content, imagine_path, created_at: created_at || ceas(), edited_at: null, deleted: false, client_id, reply_to_id }
    s.chat_messages.push(r)
    return r
  }
  // ștergerea DEFINITIVĂ a unui mesaj, ca cheia străină a citatului (ON DELETE SET NULL (reply_to_id)): răspunsurile rămân fără citat
  s.stergeDefinitiv = id => {
    const i = s.chat_messages.findIndex(m => m.id === Number(id))
    if (i < 0) return false
    const [m] = s.chat_messages.splice(i, 1)
    for (const x of s.chat_messages) if (x.chat_id === m.chat_id && x.reply_to_id === m.id) x.reply_to_id = null
    return true
  }
  /** cheia străină compusă (chat_id, reply_to_id) → (chat_id, id): null = în regulă, altfel eroarea 23503 a Postgres-ului (prin PostgREST) */
  s.verificaCitat = (chatId, replyTo) => {
    if (replyTo == null || s.chat_messages.some(m => m.id === Number(replyTo) && m.chat_id === Number(chatId))) return null
    return { code: '23503', message: 'insert or update on table "chat_messages" violates foreign key constraint "chat_messages_reply_to_fkey"',
      details: `Key (chat_id, reply_to_id)=(${chatId}, ${replyTo}) is not present in table "chat_messages".`, hint: null }
  }
  s.emite = (tip, rand) => {
    if (s.realtimeOprit) return
    for (const c of s.canale) {
      if (!c.abonat || !s.membru(rand.chat_id, c.uid)) continue
      for (const h of c.h) if (h.event === tip) h.fn({ new: { ...rand } })
    }
  }
  s.opreste = tabel => { let elib; const p = new Promise(r => { elib = r }); s.opriri.set(tabel, p); return () => elib() }
  s.deconecteaza = () => { s.realtimeOprit = true; for (const c of s.canale) if (c.abonat) c.cb?.('CHANNEL_ERROR') }
  s.reconecteaza = () => { s.realtimeOprit = false; for (const c of s.canale) if (c.abonat) c.cb?.('SUBSCRIBED') }
  // vedeTot = un cont care vede prin politici și chat-urile în care NU e membru (ex. owner-ul): rândul vine cu my_role null
  s.vedeTot = false
  s.vedereChats = uid => s.internal_chats.filter(c => !c.archived).map(c => {
    const cm = s.chat_members.find(m => m.chat_id === c.id && m.user_id === uid)
      || (s.vedeTot ? { member_role: null, last_read_at: start, muted: false, notifications_enabled: true } : null)
    if (!cm) return null
    const vii = s.chat_messages.filter(m => m.chat_id === c.id && !m.deleted).sort((a, b) => microsDin(a.created_at) - microsDin(b.created_at))
    const ultim = vii[vii.length - 1]
    return { id: c.id, name: c.name, description: c.description, chat_type: c.chat_type, is_general: c.is_general, avatar_emoji: c.avatar_emoji,
      created_at: c.created_at, updated_at: c.updated_at, my_role: cm.member_role, last_read_at: cm.last_read_at, muted: cm.muted, notifications_enabled: cm.notifications_enabled,
      unread_count: vii.filter(m => microsDin(m.created_at) > microsDin(cm.last_read_at) && m.sender_id !== uid).length,
      last_message: ultim ? ultim.content.slice(0, 100) : null, last_message_at: ultim?.created_at || null,
      total_members: s.chat_members.filter(m => m.chat_id === c.id).length }
  }).filter(Boolean)
  return s
}

/** client pentru un utilizator (o filă = un client; două file = doi clienți pe același server) */
export function clientFals(s, uid) {
  const raspunde = async (tabel, fn, op = null) => {
    // o oprire prinde O SINGURĂ cerere (prima care ajunge); următoarele trec. opreste('tabel:op') prinde doar operația aceea
    const k = op && s.opriri.has(`${tabel}:${op}`) ? `${tabel}:${op}` : tabel
    if (s.opriri.has(k)) { const p = s.opriri.get(k); s.opriri.delete(k); await p }
    if (s.offline) return { data: null, error: { message: 'TypeError: Failed to fetch', code: '' }, status: 0 }
    return fn()
  }
  const from = tabel => {
    const f = { op: 'select', cols: '*', eq: [], neq: [], gte: [], gt: [], in: null, or: null, ilike: null, ord: [], lim: null, unul: null, rand: null }
    const q = {
      select: c => { if (f.op === 'select') f.cols = c || '*'; else f.ret = c || '*'; return q },
      insert: r => { f.op = 'insert'; f.rand = r; return q },
      update: r => { f.op = 'update'; f.rand = r; return q },
      delete: () => { f.op = 'delete'; return q },
      eq: (c, v) => { f.eq.push([c, v]); return q }, gte: (c, v) => { f.gte.push([c, v]); return q }, gt: (c, v) => { f.gt.push([c, v]); return q },
      neq: (c, v) => { f.neq.push([c, v]); return q }, ilike: (c, v) => { f.ilike = [c, v]; return q },
      in: (c, v) => { if (f.in) f.in2 = [c, v]; else f.in = [c, v]; return q }, or: x => { f.or = x; return q },
      order: (c, o) => { f.ord.push([c, o?.ascending !== false]); return q }, limit: n => { f.lim = n; return q },
      single: () => { f.unul = 'single'; return q }, maybeSingle: () => { f.unul = 'maybe'; return q },
      abortSignal: () => q,
      then: (res, rej) => executa().then(res, rej),
    }
    const coloane = () => (f.op === 'select' ? f.cols : f.ret || '*')
    const proiecteaza = r => {
      const c = coloane()
      if (c === '*') return { ...r }
      const o = {}
      for (const k of c.split(',').map(x => x.trim()).filter(Boolean)) o[k] = r[k]
      return o
    }
    const lipsaCitire = () => tabel === 'chat_messages' && !s.areClientId && /\b(client_id|reply_to_id)\b/.test(coloane())
    const filtreaza = rows => {
      let r = rows.filter(x => f.eq.every(([c, v]) => String(x[c]) === String(v)))
      r = r.filter(x => f.gte.every(([c, v]) => (c === 'created_at' ? microsDin(x[c]) >= microsDin(v) : x[c] >= v)))
      // id numeric (mesaje) = comparație numerică; uuid (profiles) = comparație de text, ca ordinea uuid din Postgres pe forma canonică
      r = r.filter(x => f.gt.every(([c, v]) => (c === 'created_at' ? microsDin(x[c]) > microsDin(v)
        : typeof x[c] === 'string' && !/^\d+$/.test(x[c]) ? x[c] > String(v) : Number(x[c]) > Number(v))))
      if (f.in) r = r.filter(x => f.in[1].map(String).includes(String(x[f.in[0]])))
      if (f.in2) r = r.filter(x => f.in2[1].map(String).includes(String(x[f.in2[0]])))
      r = r.filter(x => f.neq.every(([c, v]) => String(x[c]) !== String(v)))
      if (f.ilike) { const re = likeRegex(f.ilike[1]); r = r.filter(x => re.test(String(x[f.ilike[0]] ?? ''))) }
      if (f.or) {
        const m = /^created_at\.(lt|gt)\."([^"]+)",and\(created_at\.eq\."([^"]+)",id\.(lt|gt)\.(\d+)\)$/.exec(f.or)
        const termeni = m ? null : termeniChatCitit(f.or)
        if (!m && !termeni) throw new Error('filtru .or necunoscut în fals: ' + f.or)
        if (m) {
          const t = microsDin(m[2]), id = Number(m[5])
          r = r.filter(x => { const tx = microsDin(x.created_at); return m[1] === 'lt' ? (tx < t || (tx === t && x.id < id)) : (tx > t || (tx === t && x.id > id)) })
        } else r = r.filter(x => termeni.some(([cid, ts]) => x.chat_id === cid && (ts == null || microsDin(x.created_at) > microsDin(ts))))
      }
      if (f.ord.length) {
        r = [...r].sort((a, b) => {
          for (const [c, asc] of f.ord) {
            const d = c === 'created_at' ? microsDin(a[c]) - microsDin(b[c]) : cmp(a[c], b[c])
            if (d) return asc ? d : -d
          }
          return 0
        })
      }
      if (f.lim != null) r = r.slice(0, f.lim)
      return r
    }
    const fin = (rows, status = 200) => {
      const data = rows.map(proiecteaza)
      if (f.unul === 'single') return data.length === 1 ? { data: data[0], error: null, status } : { data: null, error: { code: 'PGRST116', message: 'rânduri: ' + data.length }, status: 406 }
      if (f.unul === 'maybe') return { data: data[0] || null, error: null, status }
      return { data, error: null, status }
    }
    async function executa() {
      s.cereri.push({ tabel, op: f.op, ...f })
      s.laCerere?.({ tabel, ...f })              // testul poate schimba datele chiar înaintea răspunsului (ex. mesaje sosite între doi pași)
      const esec = s.esueaza?.({ tabel, ...f })  // eșec țintit pe O cerere (ex. un lot de citate): { data, error, status }
      if (esec) return esec
      return raspunde(tabel, () => {
        if (tabel === 'v_chat_list') return fin(s.vedereChats(uid))
        if (tabel === 'profiles') return fin(filtreaza(s.profiles))
        if (tabel === 'chat_members') {
          if (f.op === 'insert') {
            if (s.et3 && s.eDirect(f.rand.chat_id)) return { data: null, error: { code: '42501', message: 'CHAT_DIRECT_MEMBRI_FICSI' }, status: 403 }
            s.chat_members.push({ id: s.chat_members.length + 1, last_read_at: s.ceas(), muted: false, notifications_enabled: true, joined_at: s.ceas(), ...f.rand }); return { data: null, error: null, status: 201 }
          }
          if (f.op === 'update') {
            // politica: rândurile chat-urilor mele; garda: muted / notifications_enabled doar pe rândul meu (altfel 42501)
            const tinte = filtreaza(s.chat_members.filter(m => s.membru(m.chat_id, uid)))
            const chei = Object.keys(f.rand)
            if (chei.some(k => !['muted', 'notifications_enabled'].includes(k))) throw new Error('fals: update chat_members doar pe setările proprii')
            if (tinte.some(m => m.user_id !== uid)) return { data: null, error: { code: '42501', message: 'CHAT_SETARI_DOAR_ALE_TALE' }, status: 403 }
            if (s.offline) return { data: null, error: { message: 'TypeError: Failed to fetch', code: '' }, status: 0 }
            tinte.forEach(m => Object.assign(m, f.rand))
            return { data: f.ret ? tinte.map(proiecteaza) : null, error: null, status: 200 }
          }
          return fin(filtreaza(s.chat_members.filter(m => s.membru(m.chat_id, uid))))
        }
        if (tabel === 'internal_chats') {
          if (f.op === 'insert') { const id = ++s.idChat; const r = { id, archived: false, created_at: s.ceas(), updated_at: s.ceas(), ...f.rand }; s.internal_chats.push(r); return fin([r], 201) }
          return fin(filtreaza(s.internal_chats))
        }
        if (tabel !== 'chat_messages') return { data: null, error: { message: 'tabel necunoscut ' + tabel }, status: 404 }
        if (f.op === 'insert') {
          const r = f.rand
          if (!s.areClientId && 'client_id' in r) return { data: null, error: { code: 'PGRST204', message: "Could not find the 'client_id' column of 'chat_messages' in the schema cache" }, status: 400 }
          if (!s.areClientId && 'reply_to_id' in r) return { data: null, error: { code: 'PGRST204', message: "Could not find the 'reply_to_id' column of 'chat_messages' in the schema cache" }, status: 400 }
          // trigger-ul BEFORE INSERT al conversațiilor în doi rulează înaintea politicii și a unicității (doar pentru membri)
          const di = s.verificaDirectScriere(r.chat_id, uid)
          if (di) return { data: null, error: di, status: 409 }
          if (r.sender_id !== uid || !s.membru(r.chat_id, uid)) return { data: null, error: { code: '42501', message: 'new row violates row-level security policy for table "chat_messages"' }, status: 403 }
          if (!(r.content.length <= 4000 && (r.content.length > 0 || r.imagine_path))) return { data: null, error: { code: '23514', message: 'violates check constraint "chat_messages_content_check"' }, status: 400 }
          if (r.client_id && s.chat_messages.some(m => m.sender_id === r.sender_id && m.client_id === r.client_id)) return { data: null, error: { code: '23505', message: 'duplicate key value violates unique constraint' }, status: 409 }
          // cheia străină se verifică la finalul instrucțiunii, DUPĂ unicitate (ca în Postgres): 23503 = nimic scris
          const fk = s.verificaCitat(r.chat_id, r.reply_to_id)
          if (fk) return { data: null, error: fk, status: 409 }
          const rand = { id: ++s.idMesaj, created_at: s.ceas(), edited_at: null, deleted: false, imagine_path: null, client_id: null, reply_to_id: null, ...r, chat_id: Number(r.chat_id) }
          s.chat_messages.push(rand)
          s.emite('INSERT', rand)
          if (s.pierdeConfirmari > 0) { s.pierdeConfirmari--; return { data: null, error: { message: 'TypeError: Failed to fetch', code: '' }, status: 0 } }
          return fin([rand], 201)
        }
        if (lipsaCitire()) return { data: null, error: { code: '42703', message: 'column chat_messages.client_id does not exist' }, status: 400 }
        return fin(filtreaza(s.chat_messages.filter(m => s.membru(m.chat_id, uid))))
      }, f.op)
    }
    return q
  }
  const c = {
    from,
    rpc: (fn, args) => {
      const q = {
        abortSignal: () => q,
        then: (res, rej) => (async () => {
          s.rpc.push({ fn, args, uid })
          return raspunde('rpc:' + fn, () => {
            if (fn === 'fn_chat_mark_read') {
              const m = s.chat_members.find(x => x.chat_id === Number(args.p_chat_id) && x.user_id === uid)
              if (m) m.last_read_at = s.ceas()
              return { data: null, error: null, status: 204 }
            }
            if (fn === 'fn_chat_creeaza') {
              if (!s.areFnCreeaza) return { data: null, error: { code: 'PGRST202', message: 'Could not find the function public.fn_chat_creeaza(p_descriere, p_emoji, p_membri, p_nume) in the schema cache' }, status: 404 }
              const id = s.adaugaChat({ name: args.p_nume, members: [uid, ...(args.p_membri || [])] })
              return { data: id, error: null, status: 200 }
            }
            if (s.et3 && fn === 'fn_chat_direct_deschide') {
              const p = args?.p_user ?? null
              if (!uid || !s.activ(uid)) return { data: null, error: { code: '42501', message: 'CHAT_ACCES_REFUZAT' }, status: 403 }
              if (p == null || p === uid) return { data: null, error: { code: 'PT400', message: 'CHAT_DIRECT_INVALID' }, status: 400 }
              if (s.ocupatDirect > 0) { s.ocupatDirect--; return { data: null, error: { code: '55P03', message: 'canceling statement due to lock timeout' }, status: 500 } }
              const [mic, mare] = uid < p ? [uid, p] : [p, uid]
              const gasit = s.chat_directe.find(d => d.user_mic === mic && d.user_mare === mare)
              if (gasit) return { data: gasit.chat_id, error: null, status: 200 }
              if (!s.activ(p)) return { data: null, error: { code: 'PT409', message: 'CHAT_DIRECT_CONT_INACTIV' }, status: 409 }
              return { data: s.adaugaDirect(uid, p), error: null, status: 200 }
            }
            if (s.et3 && fn === 'fn_chat_directe_mele') {
              if (!uid) return { data: null, error: { code: '42501', message: 'CHAT_ACCES_REFUZAT' }, status: 403 }
              const randuri = s.chat_directe.filter(d => (d.user_mic === uid || d.user_mare === uid) && s.membru(d.chat_id, uid))
                .sort((a, b) => a.chat_id - b.chat_id)
                .map(d => {
                  const c = d.user_mic === uid ? d.user_mare : d.user_mic
                  const nume = String(s.profiles.find(x => x.id === c)?.name ?? '').replace(/\s+/g, ' ').trim() || 'Coleg'
                  return { chat_id: d.chat_id, celalalt: c, nume, poate_scrie: s.directPoateScrie(d.chat_id) }
                })
              return { data: randuri, error: null, status: 200 }
            }
            return { data: null, error: { code: 'PGRST202', message: 'Could not find the function ' + fn }, status: 404 }
          })
        })().then(res, rej),
      }
      return q
    },
    storage: {
      from: () => ({
        upload: async (cale, fisier) => raspunde('storage', () => {
          if (s.fisiere.has(cale)) return { data: null, error: { statusCode: '409', error: 'Duplicate', message: 'The resource already exists' } }
          s.fisiere.set(cale, { proprietar: uid, marime: fisier?.size }); return { data: { path: cale }, error: null }
        }),
        // ca în producție: fără politică DELETE pe bucket, ștergerea întoarce o listă GOALĂ, fără eroare (nimic șters);
        // cu politicaStergere = true, fiecare își poate șterge propriile fișiere
        remove: async cai => raspunde('storage', () => {
          s.stergeri.push(...cai)
          const sterse = s.politicaStergere ? cai.filter(x => s.fisiere.get(x)?.proprietar === uid) : []
          sterse.forEach(x => s.fisiere.delete(x))
          return { data: sterse.map(x => ({ name: x })), error: null }
        }),
        createSignedUrls: async (cai, sec) => raspunde('storage', () => ({ data: cai.map(p => ({ path: p, signedUrl: `https://fals.local/${p}?t=${++s.semnate}&e=${sec}`, error: null })), error: null })),
      }),
    },
    channel: () => {
      const canal = { uid, h: [], abonat: false, cb: null }
      const o = { track: () => {}, presenceState: () => ({}), on: (_t, filtru, fn) => { canal.h.push({ event: filtru.event, fn }); return o }, subscribe: cb => { canal.abonat = true; canal.cb = cb; s.canale.push(canal); Promise.resolve().then(() => cb?.('SUBSCRIBED')); return o } }
      o._canal = canal
      return o
    },
    removeChannel: o => { const i = s.canale.indexOf(o?._canal); if (i >= 0) s.canale.splice(i, 1) },
    // evenimentele de sesiune (SIGNED_OUT etc.) se trimit din test cu s.emiteAuth(ev)
    auth: { onAuthStateChange: cb => { s.ascAuth.add(cb); return { data: { subscription: { unsubscribe() { s.ascAuth.delete(cb) } } } } } },
  }
  return c
}

/** fereastră / document / navigator falși (evenimente reale prin EventTarget din Node) */
export function mediuFals({ onLine = true, locks = null } = {}) {
  const fereastra = new EventTarget()
  const documentul = new EventTarget()
  documentul.visibilityState = 'visible'
  documentul.hasFocus = () => documentul.focus !== false
  const navigatorul = { onLine, locks }
  return { fereastra, documentul, navigatorul }
}

/** Web Locks minimale, comune mai multor „file” (aceeași origine) */
export function lacateComune() {
  const tinute = new Set()
  return {
    request: async (nume, opt, fn) => {
      if (tinute.has(nume)) { if (opt?.ifAvailable) return fn(null); throw new Error('fals: doar ifAvailable') }
      tinute.add(nume)
      try { return await fn({ name: nume }) } finally { tinute.delete(nume) }
    },
  }
}

export const asteapta = async (n = 30) => { for (let i = 0; i < n; i++) { await Promise.resolve(); await new Promise(r => setTimeout(r, 0)) } }
export async function pana(cond, max = 200) { for (let i = 0; i < max; i++) { if (cond()) return; await asteapta(2) } throw new Error('condiția nu s-a îndeplinit') }
