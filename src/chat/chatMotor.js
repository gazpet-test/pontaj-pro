// ════════════════════════════════════════════════════════════════════════════
// Chat Web Gazpet: MOTORUL chat-ului (fără React). Îl folosesc la fel panoul din ERP (InternalChat.jsx) și pagina /chat/.
// Ține: lista conversațiilor, conversația deschisă (ultimele 50 + „mesaje mai vechi”), coada de trimitere, pozele în zbor,
// legăturile semnate ale pozelor, membrii conversației. Ecranul doar citește starea (aboneaza / stare) și cheamă acțiunile.
//
// Reguli (docs: chat_comun.md, _LECTII_REVIEW.md):
//  - L04 / L05: fiecare mesaj are client_id generat ÎNAINTE de trimitere și scris întâi în coada locală; retrimiterea folosește
//    ACEEAȘI cheie (23505 = era deja trimis → se citește rândul). Rețea / 5xx / timp depășit = NECUNOSCUT: mesajul rămâne „în așteptare”
//    și se reia singur (la revenirea internetului, a ferestrei, a sesiunii, la Realtime reconectat, apoi cu pauze 2 s → 60 s).
//    Doar un refuz sigur (4xx) îl trece în „eșuat” (Reîncearcă / Șterge, la alegerea omului).
//  - Migrarea chat-ului (client_id) poate să nu fie încă aplicată: coloana lipsă (PGRST204 / 42703) = cererea NU a scris nimic → se
//    reface fără coloană, fără eroare pe ecran. Fără client_id, o retrimitere după un rezultat necunoscut caută întâi mesajul identic
//    al omului din ultima oră (pozele: după calea unică a fișierului) ca să nu-l dubleze.
//  - Mai multe file: coada e una pe utilizator (localStorage); o singură filă o golește odată (Web Locks, altfel un lacăt cu termen în
//    stocare); serverul oricum nu acceptă dubluri pe client_id.
//  - L24: orice răspuns se aplică doar dacă e al conversației încă deschise (generație); un răspuns întârziat din alt chat se ignoră.
//  - Realtime grăbește afișarea, nu ține locul sincronizării: la reconectare / revenire se citesc din server mesajele lipsă ale
//    conversației deschise (pe pagini, până la pagina goală) și ultima fereastră (editări, ștergeri).
//  - Citit: doar când conversația e chiar pe ecran (setată de ecran) și fila e vizibilă; eroarea RPC-ului se vede, nu se înghite.
// ════════════════════════════════════════════════════════════════════════════
import { pornestePolling, eEroareSesiune } from '../lib/sesiuneCereri.js'
import * as L from './chatLogica.js'

export const CONV_GOALA = Object.freeze({ chatId: null, mesaje: [], incarcat: false, eroare: null, areMaiVechi: false, incarcaVechi: false, eroareVechi: null, citDinainte: null })
export const STARE_GOALA = Object.freeze({
  chats: [], chatsIncarcat: false, chatsEroare: null, totalNecitite: 0,
  conv: CONV_GOALA, coada: [], imagini: [], urlImagini: {}, membri: [], membriChatId: null, membriEroare: null,
  suportClientId: null, vizibil: false, realtime: 'pornire', online: true, eroareCitit: null, coadaDoarInMemorie: false,
})
const MARIME_MAXIMA_POZA = 8 * 1024 * 1024
const BUCKET = 'chat-imagini'

/** stocare de rezervă în memorie (aceeași interfață ca localStorage) */
export function stocareMemorie(initial = {}) {
  const m = new Map(Object.entries(initial))
  return {
    get length() { return m.size },
    key: i => [...m.keys()][i] ?? null,
    getItem: k => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => { m.set(k, String(v)) },
    removeItem: k => { m.delete(k) },
    clear: () => m.clear(),
  }
}
function stocareImplicita() {
  try { const s = globalThis.localStorage; if (s) { s.getItem('__proba__'); return s } } catch { /* fără localStorage */ }
  return stocareMemorie()
}

export function creeazaMotorChat({ client, userId, mediu = {} }) {
  if (!client || !userId) throw new Error('creeazaMotorChat: lipsesc clientul sau utilizatorul')
  const fer = mediu.fereastra !== undefined ? mediu.fereastra : globalThis.window
  const doc = mediu.documentul !== undefined ? mediu.documentul : globalThis.document
  const nav = mediu.navigatorul !== undefined ? mediu.navigatorul : globalThis.navigator
  let stocare = mediu.stocare || stocareImplicita()
  const uuid = mediu.uuid || L.uuidNou
  const acum = mediu.acum || (() => Date.now())
  const timeoutMs = mediu.timeoutMs ?? 20000
  const sT = mediu.setTimeout || ((f, ms) => setTimeout(f, ms))
  const cT = mediu.clearTimeout || (t => clearTimeout(t))
  const sI = mediu.setInterval || ((f, ms) => setInterval(f, ms))
  const cI = mediu.clearInterval || (t => clearInterval(t))
  const urlObiect = mediu.urlObiect || {
    creeaza: f => { try { return URL.createObjectURL(f) } catch { return null } },
    elibereaza: u => { try { if (u) URL.revokeObjectURL(u) } catch { /* nimic */ } },
  }
  const tabId = uuid()

  let st = { ...STARE_GOALA, coada: L.citesteCoada(stocare, userId), online: nav?.onLine !== false }
  let oprit = false
  const abonati = new Set()
  const ascultatoriEv = new Set()
  const set = patch => {
    st = { ...st, ...patch }
    for (const f of [...abonati]) { try { f() } catch (e) { console.warn('chat: abonat', e) } }
  }
  const emite = ev => { for (const f of [...ascultatoriEv]) { try { f(ev) } catch (e) { console.warn('chat: eveniment', e) } } }
  const docVizibil = () => !doc || doc.visibilityState !== 'hidden'
  const areFocus = () => { try { return doc?.hasFocus ? !!doc.hasFocus() : true } catch { return true } }
  const isoAcum = () => new Date(acum()).toISOString()

  // ─── cereri cu limită de timp (o cerere agățată = rezultat necunoscut, nu așteptare la nesfârșit) ───
  async function cuTimp(q) {
    const ac = typeof AbortController !== 'undefined' ? new AbortController() : null
    let t = null
    try {
      const cerere = ac && typeof q?.abortSignal === 'function' ? q.abortSignal(ac.signal) : q
      const limita = new Promise(res => { t = sT(() => { try { ac?.abort() } catch { /* nimic */ } res({ data: null, error: { message: 'Timp depășit' }, status: 0 }) }, timeoutMs) })
      return await Promise.race([Promise.resolve(cerere), limita])
    } catch (e) {
      return { data: null, error: { message: String(e?.message || e) }, status: 0 }
    } finally { if (t) cT(t) }
  }
  const seteazaSuport = v => { if (st.suportClientId !== v) set({ suportClientId: v }) }
  // citire de mesaje: cu client_id când există coloana; coloana lipsă (migrarea neaplicată) = aceeași citire fără ea, fără eroare
  async function citesteMesaje(construieste) {
    if (st.suportClientId !== false) {
      const r = await cuTimp(construieste(L.COLOANE_CU_CLIENT))
      if (!L.eLipsaColoana(r?.error)) { if (r && !r.error) seteazaSuport(true); return r || { data: null, error: { message: 'fără răspuns' }, status: 0 } }
      seteazaSuport(false)
    }
    return (await cuTimp(construieste(L.COLOANE))) || { data: null, error: { message: 'fără răspuns' }, status: 0 }
  }
  const coloaneMesaj = () => (st.suportClientId === false ? L.COLOANE : L.COLOANE_CU_CLIENT)

  // ─── lista conversațiilor ───
  let seqChats = 0
  async function loadChats() {
    const seq = ++seqChats
    const { data, error, status } = await cuTimp(client.from('v_chat_list').select('*'))
    // fără sesiune (401 / 403): polling-ul se oprește și repornește la sesiune (src/lib/sesiuneCereri.js)
    if (eEroareSesiune(error, status)) return { error, status }
    if (oprit || seq !== seqChats) return { error: null, status }
    if (error) { set({ chatsEroare: L.textEroare(error) }); return { error, status } }
    const chats = (data || []).map(c => ({ ...c, id: Number(c.id) }))
    const patch = { chats, chatsIncarcat: true, chatsEroare: null, totalNecitite: L.totalNecitite(chats) }
    // ultima citire de dinaintea deschiderii (pentru „mesaje necitite”), dacă lista a venit după deschidere
    if (st.conv.chatId != null && st.conv.citDinainte == null) {
      const c = chats.find(x => x.id === st.conv.chatId)
      if (c) patch.conv = { ...st.conv, citDinainte: c.last_read_at ?? null }
    }
    set(patch)
    poateMarcaCitit()
    return { error: null, status }
  }
  let timerChats = null
  const programeazaChats = (ms = 400) => { if (timerChats || oprit) return; timerChats = sT(() => { timerChats = null; loadChats() }, ms) }

  // ─── conversația deschisă ───
  let genConv = 0, incarcInCurs = null
  async function deschideConversatie(chatId, { fortat = false } = {}) {
    const id = chatId == null || chatId === '' ? null : Number(chatId)
    if (id !== null && !(Number.isSafeInteger(id) && id > 0)) return
    if (!fortat && id === st.conv.chatId && id !== null && (st.conv.incarcat || incarcInCurs === genConv)) { sincronizeaza(); return }
    const gen = ++genConv
    const chat = st.chats.find(c => c.id === id)
    set({ conv: { ...CONV_GOALA, chatId: id, citDinainte: chat ? (chat.last_read_at ?? null) : null }, membri: [], membriChatId: id, membriEroare: null })
    if (id === null) return
    incarcInCurs = gen
    incarcaMembri(id, gen)
    const r = await citesteMesaje(col => client.from('chat_messages').select(col).eq('chat_id', id).eq('deleted', false)
      .order('created_at', { ascending: false }).order('id', { ascending: false }).limit(L.PAGINA))
    if (incarcInCurs === gen) incarcInCurs = null
    if (oprit || gen !== genConv) return                // răspuns întârziat dintr-o conversație părăsită: ignorat
    if (r.error) { set({ conv: { ...st.conv, incarcat: false, eroare: L.textEroare(r.error) } }); return }
    const randuri = r.data || []
    // ce a adus Realtime cât se încărca rămâne (combinare, nu înlocuire)
    set({ conv: { ...st.conv, mesaje: L.combinaMesaje(st.conv.mesaje, randuri), incarcat: true, eroare: null, areMaiVechi: randuri.length >= L.PAGINA } })
    asiguraUrlImagini(st.conv.mesaje.map(m => m.imagine_path))
    poateMarcaCitit()
  }
  async function incarcaMaiVechi() {
    const c = st.conv
    if (oprit || c.chatId == null || !c.incarcat || c.incarcaVechi || !c.areMaiVechi) return
    const cel = c.mesaje[0]
    if (!cel) { set({ conv: { ...c, areMaiVechi: false } }); return }
    const gen = genConv
    set({ conv: { ...c, incarcaVechi: true, eroareVechi: null } })
    const r = await citesteMesaje(col => client.from('chat_messages').select(col).eq('chat_id', c.chatId).eq('deleted', false)
      .or(L.filtruMaiVechi(cel)).order('created_at', { ascending: false }).order('id', { ascending: false }).limit(L.PAGINA))
    if (oprit || gen !== genConv) return
    if (r.error) { set({ conv: { ...st.conv, incarcaVechi: false, eroareVechi: L.textEroare(r.error) } }); return }
    const randuri = r.data || []
    set({ conv: { ...st.conv, mesaje: L.combinaMesaje(st.conv.mesaje, randuri), incarcaVechi: false, areMaiVechi: randuri.length >= L.PAGINA } })
    asiguraUrlImagini(randuri.map(m => m.imagine_path))
  }

  // reconcilierea conversației deschise cu serverul (după Realtime pierdut, internet revenit, fereastră revenită, periodic)
  let sincInCurs = false, sincIar = false
  async function sincronizeaza() {
    if (oprit || st.conv.chatId == null || !st.conv.incarcat) return
    if (sincInCurs) { sincIar = true; return }
    sincInCurs = true
    const gen = genConv, chatId = st.conv.chatId
    // ultimele PAGINA mesaje cunoscute ÎNAINTEA golului (editările / ștergerile lor se recitesc după id, la pasul 2)
    const cunoscuteInainte = st.conv.mesaje.slice(-L.PAGINA).map(m => m.id)
    try {
      // 1) golul: tot ce e mai nou decât cel mai nou mesaj cunoscut, pe pagini, până la pagina goală (L23)
      let ultim = st.conv.mesaje[st.conv.mesaje.length - 1]
      for (let pag = 0; ultim; pag++) {
        if (pag >= 40) { sincInCurs = false; await deschideConversatie(chatId, { fortat: true }); return }   // > 2000 lipsă: de la capăt
        const r = await citesteMesaje(col => client.from('chat_messages').select(col).eq('chat_id', chatId).eq('deleted', false)
          .or(L.filtruMaiNoi(ultim)).order('created_at', { ascending: true }).order('id', { ascending: true }).limit(L.PAGINA))
        if (oprit || gen !== genConv || r.error) return
        const randuri = r.data || []
        if (!randuri.length) break
        set({ conv: { ...st.conv, mesaje: L.combinaMesaje(st.conv.mesaje, randuri) } })
        asiguraUrlImagini(randuri.map(m => m.imagine_path))
        ultim = [...randuri].sort(L.comparaMesaje)[randuri.length - 1]
      }
      // 2) mesajele cunoscute dinaintea golului, recitite după id (și cele șterse între timp): editări, ștergeri logice sau definitive
      if (cunoscuteInainte.length) {
        const r1 = await citesteMesaje(col => client.from('chat_messages').select(col).eq('chat_id', chatId).in('id', cunoscuteInainte))
        if (oprit || gen !== genConv || r1.error) return
        set({ conv: { ...st.conv, mesaje: L.aplicaRecitire(st.conv.mesaje, cunoscuteInainte, r1.data) } })
      }
      // 3) ultima fereastră: editări / ștergeri printre mesajele noi și rândurile care au ajuns în bază în altă ordine decât created_at
      const cunoscute = new Set(st.conv.mesaje.map(m => String(m.id)))
      const r2 = await citesteMesaje(col => client.from('chat_messages').select(col).eq('chat_id', chatId).eq('deleted', false)
        .order('created_at', { ascending: false }).order('id', { ascending: false }).limit(L.PAGINA))
      if (oprit || gen !== genConv || r2.error) return
      const f = r2.data || []
      const plin = f.length >= L.PAGINA
      set({ conv: { ...st.conv, mesaje: L.aplicaFereastra(st.conv.mesaje, f, { plin, cunoscuteLaCerere: cunoscute }), ...(plin ? {} : { areMaiVechi: false }) } })
      asiguraUrlImagini(f.map(m => m.imagine_path))
      poateMarcaCitit()
    } finally {
      sincInCurs = false
      if (sincIar && !oprit) { sincIar = false; sincronizeaza() }
    }
  }

  // ─── membrii conversației (nume pe bule) ───
  const numeCache = new Map()
  async function incarcaMembri(chatId, gen) {
    const { data: md, error } = await cuTimp(client.from('chat_members').select('user_id, member_role').eq('chat_id', chatId))
    if (oprit || gen !== genConv) return
    if (error) { set({ membriEroare: L.textEroare(error) }); return }
    const ids = (md || []).map(m => m.user_id)
    let prof = []
    if (ids.length) {
      const r = await cuTimp(client.from('profiles').select('id, name, role, email').in('id', ids))
      if (oprit || gen !== genConv) return
      if (r.error) { set({ membriEroare: L.textEroare(r.error) }); return }
      prof = r.data || []
    }
    const pm = new Map(prof.map(p => [p.id, p]))
    const membri = (md || []).map(m => {
      const p = pm.get(m.user_id)
      const name = p?.name || p?.email?.split('@')[0] || 'Necunoscut'
      numeCache.set(m.user_id, name)
      return { user_id: m.user_id, member_role: m.member_role, name, role: p?.role }
    })
    set({ membri, membriChatId: chatId, membriEroare: null })
  }
  const reincarcaMembri = () => { if (st.conv.chatId != null) incarcaMembri(st.conv.chatId, genConv) }
  async function numeUtilizator(id) {
    if (numeCache.has(id)) return numeCache.get(id)
    const { data } = await cuTimp(client.from('profiles').select('name, email').eq('id', id).maybeSingle())
    const n = data?.name || data?.email?.split('@')[0] || 'Cineva'
    if (data) numeCache.set(id, n)
    return n
  }

  // ─── citit ───
  let citInCurs = false, citIar = false
  async function poateMarcaCitit() {
    const c = st.conv
    if (oprit || !st.vizibil || !docVizibil() || c.chatId == null || !c.incarcat) return
    const chat = st.chats.find(x => x.id === c.chatId)
    if (!L.areNecitite(chat, c.mesaje, userId)) return
    if (citInCurs) { citIar = true; return }
    citInCurs = true
    const chatId = c.chatId
    try {
      const { error } = await cuTimp(client.rpc('fn_chat_mark_read', { p_chat_id: chatId }))
      if (oprit) return
      if (error) { set({ eroareCitit: L.textEroare(error) }); return }
      // pe ecran: citit până la cel mai nou mesaj cunoscut (ceasul telefonului poate fi în urma serverului)
      const ultim = st.conv.chatId === chatId ? st.conv.mesaje[st.conv.mesaje.length - 1] : null
      const us = Math.max(L.microsDin(isoAcum()), ultim ? L.microsDin(ultim.created_at) : 0)
      const chats = st.chats.map(x => (x.id === chatId ? { ...x, unread_count: 0, last_read_at: L.isoDinMicros(us) } : x))
      set({ eroareCitit: null, chats, totalNecitite: L.totalNecitite(chats) })
      programeazaChats()
    } finally {
      citInCurs = false
      if (citIar && !oprit) { citIar = false; poateMarcaCitit() }
    }
  }
  function seteazaVizibil(v) {
    const b = !!v
    if (b === st.vizibil) return
    set({ vizibil: b })
    if (b) poateMarcaCitit()
  }

  // ─── coada de text (localStorage, pe utilizator) ───
  function scrieInCoada(fn) {
    let r = L.modificaCoada(stocare, userId, fn)
    if (!r.ok) {
      // stocarea locală refuză (plină / blocată): coada continuă în memoria filei; omul vede că nu supraviețuiește închiderii
      const copie = stocareMemorie()
      L.scrieJson(copie, L.cheieCoada(userId), L.citesteCoada(stocare, userId))
      L.scrieJson(copie, L.cheieCiorne(userId), L.citesteCiorne(stocare, userId))
      stocare = copie
      r = L.modificaCoada(stocare, userId, fn)
      set({ coadaDoarInMemorie: true })
    }
    set({ coada: r.lista })
    return r.lista
  }
  const recitesteCoada = () => set({ coada: L.citesteCoada(stocare, userId) })

  function trimiteText(chatId, text) {
    if (oprit) return { ok: false, motiv: 'Chat-ul s-a închis.' }
    const id = Number(chatId)
    if (!(Number.isSafeInteger(id) && id > 0)) return { ok: false, motiv: 'Nicio conversație aleasă.' }
    const v = L.verificaText(text)
    if (!v.ok) return v
    const el = { client_id: uuid(), chat_id: id, content: v.text, creat_local: isoAcum(), stare: 'asteptare', incercari: 0, dupa_id: idMaximCunoscut(id) }
    scrieInCoada(l => [...l, el])                       // întâi în coadă (cheia există înainte de orice cerere), apoi trimiterea
    golesteCoada()
    return { ok: true, client_id: el.client_id }
  }

  function confirma(clientId, rand) {
    if (rand?.id != null) idsPotrivite.add(String(rand.id))
    if (clientId) scrieInCoada(l => l.filter(x => x.client_id !== clientId))
    if (rand && st.conv.chatId != null && Number(rand.chat_id) === st.conv.chatId) set({ conv: { ...st.conv, mesaje: L.combinaMesaje(st.conv.mesaje, [rand]) } })
    programeazaChats()
  }

  async function citesteDupaCheie(clientId) {
    const r = await cuTimp(client.from('chat_messages').select(L.COLOANE_CU_CLIENT).eq('sender_id', userId).eq('client_id', clientId).maybeSingle())
    if (r.error) return undefined
    return r.data || null
  }
  // fără client_id (migrarea neaplicată): mesajul identic al omului apărut DUPĂ ce a fost scris în coadă = trimis deja.
  // „După” = id mai mare decât cel mai mare id cunoscut la scriere (id-urile vin dintr-o secvență: nu depinde de ceasul telefonului);
  // dacă atunci nu se știa niciun mesaj al conversației, fereastra e ultima oră. Un rând deja potrivit altui mesaj din coadă nu se refolosește.
  const idsPotrivite = new Set()
  function idMaximCunoscut(chatId) {
    if (st.conv.chatId !== chatId || !st.conv.incarcat) return null
    const m = st.conv.mesaje.reduce((a, x) => Math.max(a, Number(x.id) || 0), 0)
    return m > 0 ? m : null
  }
  async function cautaDejaTrimis(el) {
    let q = client.from('chat_messages').select(L.COLOANE).eq('chat_id', el.chat_id).eq('sender_id', userId).eq('content', el.content)
    q = el.dupa_id != null ? q.gt('id', Number(el.dupa_id)) : q.gte('created_at', L.isoDinMicros(L.microsDin(el.creat_local) - 3600e6))
    const r = await cuTimp(q.order('id', { ascending: true }).limit(20))
    if (r.error) return undefined
    const g = (r.data || []).find(x => !idsPotrivite.has(String(x.id))) || null
    if (g) idsPotrivite.add(String(g.id))
    return g
  }

  async function trimiteUnText(el) {
    const curent = L.citesteCoada(stocare, userId).find(x => x.client_id === el.client_id)
    if (!curent || curent.stare !== 'asteptare') return 'sari'           // confirmat / șters între timp (altă filă, Realtime)
    const cuCheie = st.suportClientId !== false
    if (!cuCheie && curent.incercari > 0) {
      const g = await cautaDejaTrimis(curent)
      if (g === undefined) return 'opreste'
      if (g) { confirma(curent.client_id, g); return 'ok' }
    }
    // încercarea se notează ÎNAINTEA cererii: după o închidere bruscă știm că poate a plecat
    scrieInCoada(l => l.map(x => (x.client_id === curent.client_id ? { ...x, incercari: (x.incercari || 0) + 1 } : x)))
    const rand = { chat_id: curent.chat_id, sender_id: userId, content: curent.content }
    if (cuCheie) rand.client_id = curent.client_id
    const r = await cuTimp(client.from('chat_messages').insert(rand).select(cuCheie ? L.COLOANE_CU_CLIENT : L.COLOANE).single())
    if (oprit) return 'opreste'
    if (!r.error && r.data) { if (cuCheie) seteazaSuport(true); confirma(curent.client_id, r.data); return 'ok' }
    const tip = L.clasificaEroare(r.error, r.status)
    if (tip === 'lipsa_coloana' && cuCheie) { seteazaSuport(false); return trimiteUnText(curent) }   // n-a scris nimic: din nou fără coloană
    if (tip === 'duplicat' && cuCheie) {
      const g = await citesteDupaCheie(curent.client_id)
      if (g) { confirma(curent.client_id, g); return 'ok' }
      return 'opreste'
    }
    if (tip === 'sesiune' || tip === 'necunoscut') return 'opreste'
    scrieInCoada(l => l.map(x => (x.client_id === curent.client_id ? { ...x, stare: 'esuat', motiv: L.textEroare(r.error) } : x)))
    return 'ok'
  }

  async function cuLacat(fn) {
    const sigur = async () => { try { return await fn() } catch (e) { console.warn('chat: coada', e); return 'opreste' } }
    if (nav?.locks?.request) {
      let rulat = false
      try {
        return await nav.locks.request(L.cheieLacat(userId), { ifAvailable: true }, async lacat => { if (!lacat) return 'ocupat'; rulat = true; return sigur() })
      } catch (e) { if (rulat) return 'opreste' /* lacătele nu merg: varianta din stocare */ }
    }
    const k = L.cheieLacat(userId)
    const v = L.citesteJson(stocare, k, null)
    if (v && v.tab !== tabId && Number(v.pana) > acum()) return 'ocupat'
    L.scrieJson(stocare, k, { tab: tabId, pana: acum() + 30000 })
    const v2 = L.citesteJson(stocare, k, null)
    if (!v2 || v2.tab !== tabId) return 'ocupat'
    const reinnoire = sI(() => L.scrieJson(stocare, k, { tab: tabId, pana: acum() + 30000 }), 10000)
    try { return await sigur() } finally {
      cI(reinnoire)
      if (L.citesteJson(stocare, k, null)?.tab === tabId) { try { stocare.removeItem(k) } catch { /* nimic */ } }
    }
  }

  let golireInCurs = false, golireIar = false, esecuriLaRand = 0, timerReincercare = null
  async function golesteCoada() {
    if (oprit) return
    if (golireInCurs) { golireIar = true; return }
    golireInCurs = true
    let rez = 'gata'
    try {
      if (L.citesteCoada(stocare, userId).some(x => x.stare === 'asteptare')) {
        rez = await cuLacat(async () => {
          const incercate = new Set()
          for (;;) {
            if (oprit) return 'opreste'
            const urm = L.citesteCoada(stocare, userId).filter(x => x.stare === 'asteptare' && !incercate.has(x.client_id))
              .sort((a, b) => L.microsDin(a.creat_local) - L.microsDin(b.creat_local))[0]
            if (!urm) return 'gata'
            incercate.add(urm.client_id)
            if ((await trimiteUnText(urm)) === 'opreste') return 'opreste'
          }
        })
      }
      const rezImg = await trimiteImagini()
      if (rez === 'gata' && rezImg === 'opreste') rez = 'opreste'
    } finally {
      golireInCurs = false
      if (!oprit) {
        recitesteCoada()
        if (golireIar) { golireIar = false; golesteCoada() } else programeazaReincercare(rez)
      }
    }
  }
  function programeazaReincercare(rez) {
    if (timerReincercare) { cT(timerReincercare); timerReincercare = null }
    const raman = L.citesteCoada(stocare, userId).some(x => x.stare === 'asteptare') || st.imagini.some(x => x.stare === 'asteptare')
    if (!raman || oprit) { esecuriLaRand = 0; return }
    const ms = rez === 'ocupat' ? 10000 : L.pauzaReincercare(esecuriLaRand++)
    timerReincercare = sT(() => { timerReincercare = null; golesteCoada() }, ms)
  }

  function reincearca(clientId) {
    const img = st.imagini.find(x => x.client_id === clientId)
    if (img) { actualizeazaImagine(clientId, { stare: 'asteptare', motiv: null }); esecuriLaRand = 0; golesteCoada(); return }
    scrieInCoada(l => l.map(x => (x.client_id === clientId && x.stare === 'esuat' ? { ...x, stare: 'asteptare', motiv: null } : x)))
    esecuriLaRand = 0
    golesteCoada()
  }
  /** renunță la un mesaj EȘUAT (refuzat sigur de server); cele în așteptare nu se pot scoate (poate au plecat deja) */
  async function renunta(clientId) {
    const img = st.imagini.find(x => x.client_id === clientId)
    if (img) {
      if (img.stare !== 'esuat' || inZbor.has(clientId)) return
      if (img.incarcat) {
        const g = await cautaDupaCale(img.cale)
        if (g === undefined) return
        if (g) { confirmaImagine(clientId, g); return }
        await client.storage.from(BUCKET).remove([img.cale]).catch(() => {})
      }
      urlObiect.elibereaza(img.previzualizare)
      set({ imagini: st.imagini.filter(x => x.client_id !== clientId) })
      return
    }
    scrieInCoada(l => l.filter(x => !(x.client_id === clientId && x.stare === 'esuat')))
  }

  // ─── poze (în memoria filei: fișierul nu se păstrează după închidere) ───
  const inZbor = new Set()
  const actualizeazaImagine = (cid, patch) => set({ imagini: st.imagini.map(x => (x.client_id === cid ? { ...x, ...(typeof patch === 'function' ? patch(x) : patch) } : x)) })
  function trimiteImagine(chatId, fisier, text = '') {
    if (oprit) return { ok: false, motiv: 'Chat-ul s-a închis.' }
    const id = Number(chatId)
    if (!(Number.isSafeInteger(id) && id > 0)) return { ok: false, motiv: 'Nicio conversație aleasă.' }
    if (!fisier || !String(fisier.type || '').startsWith('image/')) return { ok: false, motiv: 'Se pot trimite doar imagini.' }
    if (!(fisier.size > 0)) return { ok: false, motiv: 'Fișierul e gol.' }
    if (fisier.size > MARIME_MAXIMA_POZA) return { ok: false, motiv: 'Imaginea e prea mare (max. 8 MB).' }
    const t = String(text ?? '').trim()
    if (t.length > L.LUNGIME_MAXIMA) return { ok: false, motiv: `Textul are ${t.length} caractere; se pot trimite cel mult ${L.LUNGIME_MAXIMA}.` }
    const cid = uuid()
    const el = { client_id: cid, chat_id: id, content: t, creat_local: isoAcum(), stare: 'asteptare', incercari: 0, imagine: true,
      fisier, cale: `${id}/${cid}.${L.extensiePoza(fisier)}`, incarcat: false, previzualizare: urlObiect.creeaza(fisier) }
    set({ imagini: [...st.imagini, el] })
    golesteCoada()
    return { ok: true, client_id: cid }
  }
  async function cautaDupaCale(cale) {
    const r = await cuTimp(client.from('chat_messages').select(coloaneMesaj()).eq('sender_id', userId).eq('imagine_path', cale).limit(1))
    if (L.eLipsaColoana(r.error)) { seteazaSuport(false); return cautaDupaCale(cale) }
    if (r.error) return undefined
    return (r.data || [])[0] || null
  }
  function confirmaImagine(cid, rand) {
    const el = st.imagini.find(x => x.client_id === cid)
    if (el) urlObiect.elibereaza(el.previzualizare)
    set({ imagini: st.imagini.filter(x => x.client_id !== cid) })
    if (rand) { confirma(null, rand); asiguraUrlImagini([rand.imagine_path]) }
  }
  async function cuTimpPromisiune(p) {
    let t = null
    try {
      return await Promise.race([p, new Promise(res => { t = sT(() => res({ data: null, error: { message: 'Timp depășit', status: 0 } }), timeoutMs * 3) })])
    } catch (e) { return { data: null, error: { message: String(e?.message || e), status: 0 } } } finally { if (t) cT(t) }
  }
  async function trimiteImagini() {
    let rez = 'gata'
    for (const el of st.imagini.filter(x => x.stare === 'asteptare' && !inZbor.has(x.client_id))) {
      if (oprit) return 'opreste'
      if ((await trimiteOImagine(el.client_id)) === 'opreste') rez = 'opreste'
    }
    return rez
  }
  async function trimiteOImagine(cid) {
    inZbor.add(cid)
    try {
      let el = st.imagini.find(x => x.client_id === cid)
      if (!el || el.stare !== 'asteptare') return 'sari'
      if (el.incercari > 0 || el.incarcat) {
        const g = await cautaDupaCale(el.cale)      // calea e unică (uuid): o poză deja trimisă se recunoaște și fără client_id
        if (g === undefined) return 'opreste'
        if (g) { confirmaImagine(cid, g); return 'ok' }
      }
      actualizeazaImagine(cid, x => ({ incercari: (x.incercari || 0) + 1 }))
      if (!el.incarcat) {
        const up = await cuTimpPromisiune(client.storage.from(BUCKET).upload(el.cale, el.fisier, { contentType: el.fisier.type, upsert: false }))
        if (oprit) return 'opreste'
        const t = L.clasificaEroareStorage(up?.error)
        if (t === 'necunoscut' || t === 'sesiune') return 'opreste'
        if (t === 'refuz') { actualizeazaImagine(cid, { stare: 'esuat', motiv: L.textEroare(up.error) }); return 'ok' }
        actualizeazaImagine(cid, { incarcat: true })
      }
      el = st.imagini.find(x => x.client_id === cid)
      if (!el) return 'sari'
      for (let pas = 0; pas < 2; pas++) {
        const cuCheie = st.suportClientId !== false
        const rand = { chat_id: el.chat_id, sender_id: userId, content: el.content, imagine_path: el.cale }
        if (cuCheie) rand.client_id = el.client_id
        const r = await cuTimp(client.from('chat_messages').insert(rand).select(cuCheie ? L.COLOANE_CU_CLIENT : L.COLOANE).single())
        if (oprit) return 'opreste'
        if (!r.error && r.data) { if (cuCheie) seteazaSuport(true); confirmaImagine(cid, r.data); return 'ok' }
        const tip = L.clasificaEroare(r.error, r.status)
        if (tip === 'lipsa_coloana' && cuCheie) { seteazaSuport(false); continue }
        if (tip === 'duplicat') { const g = await cautaDupaCale(el.cale); if (g) { confirmaImagine(cid, g); return 'ok' } return 'opreste' }
        if (tip === 'sesiune' || tip === 'necunoscut') return 'opreste'
        // refuz sigur: rândul NU s-a scris → fișierul încărcat se șterge (nu rămâne orfan)
        await cuTimpPromisiune(client.storage.from(BUCKET).remove([el.cale]))
        actualizeazaImagine(cid, { stare: 'esuat', incarcat: false, motiv: L.textEroare(r.error) })
        return 'ok'
      }
      return 'opreste'
    } finally { inZbor.delete(cid) }
  }

  // ─── legăturile semnate ale pozelor (expiră după o oră → se cer din nou înainte) ───
  const urlInCurs = new Set()
  const ultimaFortare = new Map()
  async function asiguraUrlImagini(cai, { fortat = false } = {}) {
    if (oprit) return
    const t0 = acum()
    const noi = [...new Set((cai || []).filter(Boolean))].filter(p => !urlInCurs.has(p) && (fortat || L.trebuieReinnoit(st.urlImagini[p], t0)))
    if (!noi.length) return
    noi.forEach(p => urlInCurs.add(p))
    try {
      const { data, error } = await cuTimpPromisiune(client.storage.from(BUCKET).createSignedUrls(noi, 3600))
      if (oprit || error || !Array.isArray(data)) return
      const expira = t0 + 3600 * 1000 - 60 * 1000
      const adaug = {}
      data.forEach((d, i) => { const p = d?.path || noi[i]; if (d?.signedUrl && !d.error) adaug[p] = { url: d.signedUrl, expira } })
      if (Object.keys(adaug).length) set({ urlImagini: { ...st.urlImagini, ...adaug } })
    } catch (e) { console.warn('chat: legături poze', e) } finally { noi.forEach(p => urlInCurs.delete(p)) }
  }
  /** <img> n-a putut încărca legătura (expirată / revocată): una nouă, cel mult o dată la 30 s pe poză */
  function reinnoiesteUrl(cale) {
    const t = acum()
    if (t - (ultimaFortare.get(cale) || 0) < 30000) return
    ultimaFortare.set(cale, t)
    asiguraUrlImagini([cale], { fortat: true })
  }

  // ─── ciorne pe conversație ───
  const ciorna = chatId => (chatId == null ? '' : String(L.citesteCiorne(stocare, userId)[String(chatId)] || ''))
  const scrieCiorna = (chatId, text) => { if (chatId != null) L.scrieCiorna(stocare, userId, chatId, text) }

  // ─── Realtime ───
  const notificate = new Set()
  async function decideNotificare(m) {
    const k = String(m.id)
    if (m.sender_id === userId || notificate.has(k)) return
    notificate.add(k)
    if (notificate.size > 500) notificate.delete(notificate.values().next().value)
    let chat = st.chats.find(c => c.id === Number(m.chat_id))
    if (!chat) { await loadChats(); chat = st.chats.find(c => c.id === Number(m.chat_id)) }
    if (oprit) return
    const ok = L.trebuieNotificat({ mesaj: m, chat, uid: userId, conversatieVizibila: st.vizibil && docVizibil(), chatDeschisId: st.conv.chatId, fereastraActiva: areFocus() })
    if (!ok) return
    const nume = await numeUtilizator(m.sender_id)
    if (oprit) return
    emite({ tip: 'notificare', chatId: chat.id, mesajId: m.id, titlu: `${chat.avatar_emoji || '💬'} ${chat.name}`,
      corp: `${nume}: ${m.content || (m.imagine_path ? '🖼️ a trimis o poză' : '')}`.slice(0, 200) })
  }
  function laMesajNou(m) {
    if (oprit || !m || m.id == null) return
    if (m.sender_id === userId && m.client_id) {
      if (L.citesteCoada(stocare, userId).some(x => x.client_id === m.client_id)) scrieInCoada(l => l.filter(x => x.client_id !== m.client_id))
      if (st.imagini.some(x => x.client_id === m.client_id) && !inZbor.has(m.client_id)) confirmaImagine(m.client_id, null)
    }
    if (st.conv.chatId != null && Number(m.chat_id) === st.conv.chatId && !m.deleted) {
      set({ conv: { ...st.conv, mesaje: L.combinaMesaje(st.conv.mesaje, [m]) } })
      if (m.imagine_path) asiguraUrlImagini([m.imagine_path])
      poateMarcaCitit()
    }
    programeazaChats()
    if (!m.deleted) decideNotificare(m)
  }
  function laMesajModificat(m) {
    if (oprit || !m || m.id == null) return
    if (st.conv.chatId != null && Number(m.chat_id) === st.conv.chatId) set({ conv: { ...st.conv, mesaje: L.combinaMesaje(st.conv.mesaje, [m]) } })
    programeazaChats()
  }
  let canal = null, aFostAbonat = false
  function laStareCanal(status) {
    if (oprit) return
    set({ realtime: status })
    if (status === 'SUBSCRIBED') {
      // (re)conectat: ce s-a pierdut între timp se citește din server
      if (aFostAbonat) loadChats()
      aFostAbonat = true
      sincronizeaza()
      golesteCoada()
    }
  }

  // ─── evenimentele ferestrei ───
  const laRevenire = () => { if (oprit) return; set({ online: nav?.onLine !== false }); esecuriLaRand = 0; golesteCoada(); sincronizeaza(); poateMarcaCitit() }
  const laOffline = () => set({ online: false })
  const laVizibilitate = () => { if (docVizibil()) laRevenire() }
  const laStocare = e => {
    if (!e || e.key == null || e.key === L.cheieCoada(userId)) { recitesteCoada(); programeazaReincercare('gata') }
  }

  let opresteSondaj = () => {}, dezabAuth = () => {}, timerUrl = null
  function porneste() {
    if (oprit) return
    try {
      canal = client.channel(`chat-mesaje-${tabId}`)
        .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'chat_messages' }, p => laMesajNou(p?.new))
        .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'chat_messages' }, p => laMesajModificat(p?.new))
        .subscribe(s => laStareCanal(s))
    } catch (e) { console.warn('chat: Realtime', e) }
    // lista se recitește la 60 s (rezervă pentru Realtime); conversația deschisă se reconciliază la fel
    opresteSondaj = pornestePolling(async () => { const r = await loadChats(); if (st.vizibil) sincronizeaza(); return r }, 60000, { client, imediat: false })
    try {
      const sub = client.auth?.onAuthStateChange?.(ev => {
        if (ev === 'SIGNED_IN' || ev === 'TOKEN_REFRESHED') { esecuriLaRand = 0; golesteCoada() }
        // ieșire din cont: motorul se oprește PE LOC (nicio scriere ulterioară în stocare) și golește coada / ciornele
        if (ev === 'SIGNED_OUT') { opreste(); L.curataChatLocal(stocare) }
      })
      const s = sub?.data?.subscription
      if (s) dezabAuth = () => s.unsubscribe()
    } catch { /* fără abonare */ }
    fer?.addEventListener?.('online', laRevenire)
    fer?.addEventListener?.('offline', laOffline)
    fer?.addEventListener?.('focus', laRevenire)
    fer?.addEventListener?.('storage', laStocare)
    doc?.addEventListener?.('visibilitychange', laVizibilitate)
    timerUrl = sI(() => { if (st.conv.chatId != null) asiguraUrlImagini(st.conv.mesaje.map(m => m.imagine_path)) }, 120000)
    loadChats()
    golesteCoada()
  }
  function opreste() {
    if (oprit) return
    oprit = true
    try { if (canal) client.removeChannel(canal) } catch { /* nimic */ }
    canal = null
    opresteSondaj(); dezabAuth()
    fer?.removeEventListener?.('online', laRevenire)
    fer?.removeEventListener?.('offline', laOffline)
    fer?.removeEventListener?.('focus', laRevenire)
    fer?.removeEventListener?.('storage', laStocare)
    doc?.removeEventListener?.('visibilitychange', laVizibilitate)
    for (const t of [timerChats, timerReincercare]) if (t) cT(t)
    if (timerUrl) cI(timerUrl)
    for (const x of st.imagini) urlObiect.elibereaza(x.previzualizare)
    abonati.clear(); ascultatoriEv.clear()
  }

  // ─── crearea unui chat (atomic prin fn_chat_creeaza; fără migrare: calea de azi) ───
  async function creeazaChat({ nume, descriere, emoji }) {
    const n = String(nume || '').trim()
    if (!n) return { ok: false, motiv: 'Numele chat-ului e obligatoriu' }
    const d = String(descriere || '').trim() || null
    const e = emoji || '💬'
    const r = await cuTimp(client.rpc('fn_chat_creeaza', { p_nume: n, p_descriere: d, p_emoji: e, p_membri: [] }))
    let id = null
    if (!r.error) id = Number(r.data)
    else if (L.eLipsaFunctie(r.error, 'fn_chat_creeaza')) {
      const { data: chat, error: e1 } = await cuTimp(client.from('internal_chats')
        .insert({ name: n, description: d, chat_type: 'group', is_general: false, avatar_emoji: e, created_by: userId }).select('id').single())
      if (e1) return { ok: false, motiv: L.textEroare(e1) }
      const { error: e2 } = await cuTimp(client.from('chat_members').insert({ chat_id: chat.id, user_id: userId, member_role: 'admin' }))
      if (e2) return { ok: false, motiv: L.textEroare(e2) }
      id = Number(chat.id)
    } else return { ok: false, motiv: L.textEroare(r.error) }
    if (!(Number.isSafeInteger(id) && id > 0)) return { ok: false, motiv: 'Răspuns neașteptat de la server' }
    await loadChats()
    return { ok: true, id }
  }

  return {
    stare: () => st,
    aboneaza: f => { abonati.add(f); return () => { abonati.delete(f) } },
    laEveniment: f => { ascultatoriEv.add(f); return () => { ascultatoriEv.delete(f) } },
    porneste, opreste,
    incarcaChats: loadChats, deschideConversatie, incarcaMaiVechi, sincronizeaza, reincarcaMembri,
    trimiteText, trimiteImagine, reincearca, renunta, golesteCoada,
    seteazaVizibil, poateMarcaCitit, asiguraUrlImagini, reinnoiesteUrl,
    ciorna, scrieCiorna, creeazaChat,
    // doar pentru teste / diagnostic
    _intern: { tabId, laMesajNou, laMesajModificat, laStareCanal, laRevenire, laStocare },
  }
}
