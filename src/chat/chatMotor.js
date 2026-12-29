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
//    reface fără coloană, fără eroare pe ecran. Fără client_id, un mesaj text cu rezultat necunoscut NU se retrimite singur și NU se
//    „confirmă” după conținut (un text identic poate fi alt mesaj, de pe alt dispozitiv): trece în „necunoscut”, iar omul decide
//    (Trimite din nou / Șterge). Pozele se recunosc sigur după calea unică a fișierului (<chat_id>/<client_id>.<ext>).
//  - Mai multe file: fiecare mesaj al cozii stă pe cheia lui (adăugările nu se suprascriu); o singură filă trimite odată (Web Locks).
//    Fără Web Locks (browsere vechi): o filă trimite doar mesajele scrise de ea, iar ale altor file doar dacă serverul deosebește
//    dublurile (client_id); altfel omul le preia cu „Trimite de aici”.
//  - L24: orice răspuns se aplică doar dacă e al conversației încă deschise (generație); un răspuns întârziat din alt chat se ignoră.
//  - Realtime grăbește afișarea, nu ține locul sincronizării: la reconectare / revenire se citesc din server mesajele lipsă ale
//    conversației deschise, de la ANCORĂ (cel mai nou rând adus din server fără gol; rândurile Realtime nu o mută), pe pagini, până
//    la pagina goală, apoi ultima fereastră (editări, ștergeri).
//  - Citit: doar când conversația e chiar pe ecran (setată de ecran), fila e vizibilă ȘI mesajele aduse fără gol acoperă tot ce se
//    știe mai nou (lista, Realtime); altfel întâi reconcilierea. Eroarea RPC-ului se vede, nu se înghite.
//  - După ieșirea din cont (oprit) nicio continuare nu mai scrie în stocare și nu mai trimite nimic.
//  - Răspunsul la un mesaj (chatRaspuns.js): reply_to_id doar spre un mesaj confirmat al conversației deschise, păstrat pe elementul din
//    coadă (aceeași cheie = același răspuns); originalul dispărut (23503) = același mesaj, fără citat. Citatele se citesc LIVE din original.
// ════════════════════════════════════════════════════════════════════════════
import { pornestePolling, eEroareSesiune } from '../lib/sesiuneCereri.js'
import * as L from './chatLogica.js'
import * as D from './chatDocumente.js'
import * as M from './chatMentiuni.js'
import * as R from './chatRaspuns.js'
import * as V from './chatVocal.js'

// ancora = cel mai nou rând adus din server FĂRĂ gol înaintea lui (citirea inițială, golul, fereastra); Realtime nu o mută
// mentiuniVechi = mențiunile mele necitite mai vechi decât pagina încărcată ([{ id, created_at }]; null = necitite încă / nu e cazul)
export const CONV_GOALA = Object.freeze({ chatId: null, mesaje: [], incarcat: false, eroare: null, areMaiVechi: false, incarcaVechi: false, eroareVechi: null, citDinainte: null, ancora: null, mentiuniVechi: null })
export const STARE_GOALA = Object.freeze({
  chats: [], chatsIncarcat: false, chatsEroare: null, totalNecitite: 0,
  conv: CONV_GOALA, coada: [], imagini: [], urlImagini: {}, membri: [], membriChatId: null, membriEroare: null,
  suportClientId: null, vizibil: false, realtime: 'pornire', online: true, eroareCitit: null, coadaDoarInMemorie: false,
  tabId: null, preluareManuala: false,
  // documentele: cele în zbor (în memoria filei), rândurile chat_documente pe id-ul mesajului (null = mesajul nu are document),
  // disponibilitatea (null = încă nu se știe, false = migrarea 20270314a neaplicată → „Document: indisponibil deocamdată”)
  // docEroare: id-urile mesajelor „📎 …” a căror citire de document a dat eroare (≠ „fără document”; se reia la sincronizare / Reîncearcă)
  documente: [], docInfo: {}, docSuport: null, docEroare: {},
  // mențiunile necitite pe conversație ({ [chatId]: true }), citite odată cu lista; eroarea lor nu atinge lista (rămâne ultima știută)
  mentiuni: {},
  // răspunsurile: originalele citate care NU sunt printre mesajele încărcate, aduse separat, doar din conversația deschisă
  // ({ [id]: rând | null }; null = serverul nu l-a dat: șters definitiv / fără drept); citateEroare = citirea a eșuat (se reia)
  citate: {}, citateEroare: {},
  // etapa 3 (migrarea 20270327a): null = încă nu se știe, true = aplicată, false = neaplicată (fn_chat_directe_mele lipsește: butoanele
  // noi nu apar și nu se mai întreabă până la reîncărcarea paginii). directe = conversațiile mele în doi ({ [chatId]: { celalalt, nume,
  // poate_scrie } }); directeIncarcat = lista lor s-a citit cel puțin o dată (o eroare ulterioară păstrează ultima știută)
  et3: null, directe: {}, directeIncarcat: false,
})
export const MARIME_MAXIMA_POZA = 8 * 1024 * 1024
const BUCKET = 'chat-imagini'
const UUID_CHEIE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/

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

  let lacateMerg = !!nav?.locks?.request
  let st = { ...STARE_GOALA, coada: L.citesteCoada(stocare, userId), online: nav?.onLine !== false, tabId, preluareManuala: !lacateMerg }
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
  // „Trimite de aici” e nevoie doar fără Web Locks și fără client_id dovedit (atunci două file ar putea trimite același mesaj)
  const seteazaSuport = v => {
    if (st.suportClientId === v) return
    set({ suportClientId: v, preluareManuala: !lacateMerg && v !== true })
    // fără Web Locks, client_id dovedit face trimisibile și mesajele altor file (serverul oprește dublura): golirea pornește acum,
    // nu la următorul eveniment (altfel ar sta „în așteptare” fără buton și fără temporizare)
    if (v === true && !lacateMerg && !oprit) golesteCoada()
  }
  // citire de mesaje: cu client_id când există coloana; coloana lipsă (migrarea neaplicată) = aceeași citire fără ea, fără eroare
  async function citesteMesaje(construieste) {
    if (st.suportClientId !== false) {
      const r = await cuTimp(construieste(L.COLOANE_CU_CLIENT))
      if (!L.eLipsaColoana(r?.error) && !L.eLipsaColoana(r?.error, 'reply_to_id')) { if (r && !r.error) seteazaSuport(true); return r || { data: null, error: { message: 'fără răspuns' }, status: 0 } }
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
    // conversațiile în doi: numele celuilalt (ultima listă știută; se recitește mai jos), cele ale altora nu apar
    const chats = L.aplicaDirecte((data || []).map(c => ({ ...c, id: Number(c.id) })), st.directe, st.directeIncarcat)
    const patch = { chats, chatsIncarcat: true, chatsEroare: null, totalNecitite: L.totalNecitite(chats) }
    // ultima citire de dinaintea deschiderii (pentru „mesaje necitite”), dacă lista a venit după deschidere
    if (st.conv.chatId != null && st.conv.citDinainte == null) {
      const c = chats.find(x => x.id === st.conv.chatId)
      if (c) patch.conv = { ...st.conv, citDinainte: c.last_read_at ?? null }
    }
    set(patch)
    poateMarcaCitit()
    incarcaMentiuni(seq)
    incarcaMentiuniVechi()
    // o dată la pornire (se află dacă etapa 3 e aplicată), apoi doar cât există conversații în doi (numele, „poate scrie”)
    if (st.et3 === null || (st.et3 === true && chats.some(c => c.direct))) await incarcaDirecte()
    return { error: null, status }
  }

  // ─── conversațiile în doi (etapa 3) ───
  // fn_chat_directe_mele: lipsa funcției (PGRST202 / 42883) = migrarea neaplicată → et3 = false, fără alte cereri până la reîncărcarea
  // paginii (după aplicare, butoanele apar la următoarea încărcare, fără alt deploy). Eroarea (rețea, sesiune) păstrează ultima listă
  // știută și se reia la următoarea citire a listei (L18: eroarea ≠ „nicio conversație în doi”).
  // Cât nu se știe dacă etapa 3 e aplicată (et3 = null), citirile concurente ale listei împart ACEEAȘI întrebare (una pe pagină deschisă).
  let seqDirecte = 0, primaIntrebare = null
  function incarcaDirecte() {
    if (st.et3 !== null) return citesteDirecte()
    if (!primaIntrebare) primaIntrebare = citesteDirecte().finally(() => { primaIntrebare = null })
    return primaIntrebare
  }
  async function citesteDirecte() {
    if (oprit || st.et3 === false) return
    const seq = ++seqDirecte
    const r = await cuTimp(client.rpc('fn_chat_directe_mele'))
    if (oprit || seq !== seqDirecte) return
    if (L.eLipsaFunctie(r?.error, 'fn_chat_directe_mele')) { if (st.et3 !== false) set({ et3: false }); return }
    if (!r || r.error) return
    const directe = L.directeDinRanduri(r.data)
    const era = st.et3
    set({ et3: true, directe, directeIncarcat: true, chats: L.aplicaDirecte(st.chats, directe, true) })
    // mesajele vocale citite înainte să se știe că etapa 3 e aplicată (documentele lor se cer cu marcajul vocal)
    if (era !== true) asiguraDocumente(st.conv.mesaje)
  }
  /** chat în doi cu celălalt cont inactiv / șters: nimic nu se pune în coadă (serverul ar refuza oricum: PT409) */
  const refuzDirect = id => {
    const c = st.chats.find(x => x.id === id)
    return c?.direct && c.poate_scrie === false ? { ok: false, motiv: L.MOTIV_COLEG_INACTIV } : null
  }
  /**
   * Deschide (sau găsește) conversația în doi cu un coleg: fn_chat_direct_deschide e idempotentă și fără curse pe server (aceeași
   * pereche = același chat, din orice filă). Aici: un dublu clic pe același coleg primește ACEEAȘI cerere. 55P03 (ocupat) se reia o dată.
   * { ok, id } | { ok: false, motiv }. Rezultat necunoscut (rețea): se poate apăsa din nou fără risc (aceeași conversație).
   */
  const deschideriDirect = new Map()
  function deschideDirect(altul) {
    if (oprit) return Promise.resolve({ ok: false, motiv: 'Chat-ul s-a închis.' })
    const u = String(altul ?? '').toLowerCase()
    if (!UUID_CHEIE.test(u)) return Promise.resolve({ ok: false, motiv: 'Colegul ales nu e valid.' })
    if (u === String(userId).toLowerCase()) return Promise.resolve({ ok: false, motiv: 'Nu poți deschide o conversație cu tine însuți.' })
    if (st.et3 === false) return Promise.resolve({ ok: false, motiv: 'Conversațiile în doi nu sunt încă disponibile.' })
    if (deschideriDirect.has(u)) return deschideriDirect.get(u)
    const p = (async () => {
      try {
        let r = null
        for (let k = 0; k < 2; k++) {
          r = await cuTimp(client.rpc('fn_chat_direct_deschide', { p_user: u }))
          if (oprit) return { ok: false, motiv: 'Chat-ul s-a închis.' }
          if (r?.error?.code !== '55P03' || k) break
          await new Promise(ok => sT(ok, 400))
        }
        if (L.eLipsaFunctie(r?.error, 'fn_chat_direct_deschide')) { set({ et3: false }); return { ok: false, motiv: 'Conversațiile în doi nu sunt încă disponibile.' } }
        const id = Number(r?.data)
        if (r && !r.error && Number.isSafeInteger(id) && id > 0) {
          await loadChats()                                   // conversația nouă apare în listă, cu numele colegului
          if (oprit) return { ok: false, motiv: 'Chat-ul s-a închis.' }
          return { ok: true, id }
        }
        return { ok: false, motiv: textEroareDirect(r?.error, r?.status) }
      } finally { deschideriDirect.delete(u) }
    })()
    deschideriDirect.set(u, p)
    return p
  }
  function textEroareDirect(error, status) {
    const m = String(error?.message ?? '').trim()
    if (error?.code === 'PT409' && m === 'CHAT_DIRECT_CONT_INACTIV') return 'Colegul nu mai are cont activ; nu se poate începe o conversație nouă cu el.'
    if (error?.code === 'PT400' && m === 'CHAT_DIRECT_INVALID') return 'Nu poți deschide o conversație cu tine însuți.'
    if (error?.code === '42501') return 'Contul tău nu poate deschide conversații acum (ieși și intră din nou în cont).'
    if (error?.code === '55P03') return 'Serverul e ocupat chiar acum; încearcă din nou.'
    if (L.clasificaEroare(error, status) === 'necunoscut') return 'Conversația nu s-a putut deschide (fără internet?). Încearcă din nou.'
    return `Conversația nu s-a putut deschide: ${L.textEroare(error)}`
  }
  /**
   * colegii pentru „Mesaj nou”: profilurile cu nume (id, name, email), fără mine, pe pagini keyset pe id (L23: până la pagina goală,
   * sub plafonul serverului). Dacă un cont e activ o știe doar serverul: un coleg inactiv e refuzat clar la deschidere (PT409).
   */
  async function colegi() {
    if (oprit) return { ok: false, motiv: 'Chat-ul s-a închis.' }
    const tot = []
    let dupa = null
    for (let pag = 0; ; pag++) {
      if (pag >= 40) return { ok: false, motiv: 'Lista colegilor e neașteptat de lungă; încearcă din nou.' }
      let q = client.from('profiles').select('id, name, email').neq('id', userId)
      if (dupa) q = q.gt('id', dupa)
      const r = await cuTimp(q.order('id', { ascending: true }).limit(500))
      if (oprit) return { ok: false, motiv: 'Chat-ul s-a închis.' }
      if (!r || r.error) return { ok: false, motiv: `Lista colegilor nu s-a putut citi: ${L.textEroare(r?.error)}` }
      const d = r.data || []
      if (!d.length) break
      const u = d[d.length - 1].id
      if (typeof u !== 'string' || (dupa != null && !(u > dupa))) return { ok: false, motiv: 'Lista colegilor a venit în altă ordine; încearcă din nou.' }
      tot.push(...d)
      dupa = u
    }
    return { ok: true, colegi: L.colegiDinProfile(tot, userId) }
  }
  /**
   * „Fără sunet” pe conversație (rândul MEU din chat_members; garda bazei lasă doar membrul însuși): CAS pe valoarea afișată (L01),
   * 0 rânduri = schimbat între timp din altă fereastră → lista se recitește și omul vede starea reală. Eroarea se spune (nimic presupus).
   */
  async function seteazaFaraSunet(chatId, valoare) {
    if (oprit) return { ok: false, motiv: 'Chat-ul s-a închis.' }
    const id = Number(chatId)
    const chat = st.chats.find(c => c.id === id)
    if (!chat) return { ok: false, motiv: 'Conversația nu mai e în listă.' }
    const vechi = chat.muted === true, nou = !!valoare
    if (vechi === nou) return { ok: true }
    const r = await cuTimp(client.from('chat_members').update({ muted: nou }).eq('chat_id', id).eq('user_id', userId).eq('muted', vechi).select('id'))
    if (oprit) return { ok: false, motiv: 'Chat-ul s-a închis.' }
    await loadChats()
    if (!r || r.error) return { ok: false, motiv: `Setarea nu s-a salvat: ${L.textEroare(r?.error)}. Verifică starea afișată și încearcă din nou.` }
    if (!(r.data || []).length) return { ok: false, motiv: 'Setarea s-a schimbat între timp (din altă fereastră); verifică starea afișată.' }
    return { ok: true }
  }

  // ─── mențiunile necitite (semnul „@” din listă): o citire ușoară, prin politicile existente, la aceleași momente ca lista ───
  // Doar conversațiile cu necitite; doar mesajele altora mai noi decât citirea mea din fiecare conversație, care conțin „@<numele meu>”
  // (ILIKE, caracterele speciale scăpate); apoi verificarea exactă după contract (chatMentiuni.js) pe numele membrilor. Pagini keyset pe
  // id, cu limita (200) sub plafonul serverului (1000): o pagină mai scurtă decât limita e chiar ultima. Eroarea: lista rămâne, semnul
  // rămâne cel știut (care oricum se vede doar cât conversația are necitite).
  const profilNume = new Map()           // user_id -> profiles.name (forma contractului), din membrii citiți
  let numeMeu                            // undefined = încă necitit; null = profilul nu are nume (nu poate fi menționat)
  async function asiguraNumeMeu() {
    if (numeMeu !== undefined) return numeMeu
    const r = await cuTimp(client.from('profiles').select('name').eq('id', userId).maybeSingle())
    if (oprit || r?.error) return undefined
    if (numeMeu === undefined) numeMeu = M.normalizeazaNume(r?.data?.name) || null
    if (numeMeu) profilNume.set(userId, numeMeu)
    return numeMeu
  }
  // Numele care contează la recunoașterea mea, pe conversație: al meu + membrii ACELEI conversații al căror nume începe cu al meu
  // („@Ion Pop” nu e pentru „Ion” dacă Ion Pop e în grup; un Ion Pop din alt grup nu contează). Se citește doar când un text chiar
  // conține „@<numele meu>”; de obicei nu există niciun nume suprapus (o singură cerere mică). null = citirea a dat eroare.
  async function numePeConversatii(chatIds) {
    const eu = { user_id: userId, nume: numeMeu }
    const harta = new Map(chatIds.map(id => [Number(id), [eu]]))
    const p = await cuTimp(client.from('profiles').select('id, name').neq('id', userId).ilike('name', M.tiparNumeMaiLungi(numeMeu)))
    if (!p || p.error) return null
    const mici = numeMeu.toLowerCase()
    const altii = new Map((p.data || []).map(x => [x.id, M.normalizeazaNume(x.name)]).filter(([, n]) => n.toLowerCase().startsWith(mici)))
    if (!altii.size) return harta
    const m = await cuTimp(client.from('chat_members').select('chat_id, user_id').in('chat_id', [...harta.keys()]).in('user_id', [...altii.keys()]))
    if (!m || m.error) return null
    for (const x of m.data || []) harta.get(Number(x.chat_id))?.push({ user_id: x.user_id, nume: altii.get(x.user_id) })
    return harta
  }
  const PAGINA_MENTIUNI = 200
  async function incarcaMentiuni(seq) {
    try { await citesteMentiuni(seq) } catch (e) { console.warn('chat: mențiuni', e) }   // nimic din ea nu strică lista
  }
  async function citesteMentiuni(seq) {
    if (oprit) return
    const cu = st.chats.filter(c => (c.unread_count || 0) > 0)
    if (!cu.length) { if (Object.keys(st.mentiuni).length) set({ mentiuni: {} }); return }
    const nume = await asiguraNumeMeu()
    if (oprit || seq !== seqChats || nume === undefined) return
    const tipar = M.tiparLike(nume)
    if (!tipar) { set({ mentiuni: {} }); return }
    const citit = new Map(cu.map(c => [c.id, L.microsDin(c.last_read_at)]))
    const filtru = cu.map(c => {
      const ts = L.isoCanonic(c.last_read_at)
      return ts ? `and(chat_id.eq.${c.id},created_at.gt."${ts}")` : `chat_id.eq.${c.id}`
    }).join(',')
    const candidati = []
    let dupa = 0
    for (;;) {                         // până la epuizare: fiecare pagină avansează pe id, iar o citire nouă a listei o oprește
      let q = client.from('chat_messages').select('id, chat_id, content, created_at').eq('deleted', false).neq('sender_id', userId)
        .ilike('content', tipar).or(filtru)
      if (dupa) q = q.gt('id', dupa)
      const r = await cuTimp(q.order('id', { ascending: true }).limit(PAGINA_MENTIUNI))
      if (oprit || seq !== seqChats) return
      if (r?.error) { console.warn('chat: mențiuni', L.textEroare(r.error)); return }
      const randuri = r?.data || []
      for (const m of randuri) {
        const cid = Number(m.chat_id), t = citit.get(cid)
        if (Number.isFinite(t) && !(L.microsDin(m.created_at) > t)) continue
        candidati.push([cid, m.content])
      }
      if (randuri.length < PAGINA_MENTIUNI) {
        const nume = candidati.length ? await numePeConversatii([...new Set(candidati.map(x => x[0]))]) : new Map()
        if (oprit || seq !== seqChats || !nume) return
        set({ mentiuni: Object.fromEntries(candidati.filter(([cid, t]) => M.mentioneaza(t, userId, nume.get(cid))).map(([cid]) => [cid, true])) })
        return
      }
      dupa = Number(randuri[randuri.length - 1].id)
    }
  }
  // Mențiunile mele necitite rămase ÎNAINTEA paginii încărcate (peste 50 de necitite): butonul „@ N” le numără și le aduce la cerere.
  // O dată pe deschidere, când se știe ultima citire; eroarea = se reia la următoarea citire a listei.
  let genMentiuniVechi = null
  async function incarcaMentiuniVechi() {
    const c = st.conv, gen = genConv
    if (oprit || c.chatId == null || !c.incarcat || c.mentiuniVechi || !c.areMaiVechi || genMentiuniVechi === gen) return
    const cel = c.mesaje[0], ts = L.isoCanonic(c.citDinainte)
    if (!cel || !ts || !(L.microsDin(cel.created_at) > L.microsDin(ts))) return
    genMentiuniVechi = gen
    let gata = false
    try {
      const nume = await asiguraNumeMeu()
      if (oprit || gen !== genConv || nume === undefined) return
      const gasite = []
      if (nume) {
        // pagini keyset pe id (ca la listă): verificarea exactă poate respinge oricâte rânduri fără să ascundă o mențiune de după ele
        const randuri = []
        let dupa = 0, pline = true
        while (pline) {                    // până la epuizare: fiecare pagină avansează pe id, iar schimbarea conversației oprește
          let q = client.from('chat_messages').select('id, content, created_at').eq('chat_id', c.chatId).eq('deleted', false)
            .neq('sender_id', userId).ilike('content', M.tiparLike(nume)).gt('created_at', ts).or(L.filtruMaiVechi(cel))
          if (dupa) q = q.gt('id', dupa)
          const r = await cuTimp(q.order('id', { ascending: true }).limit(PAGINA_MENTIUNI))
          if (oprit || gen !== genConv || !r || r.error) return
          randuri.push(...(r.data || []))
          pline = (r.data || []).length >= PAGINA_MENTIUNI
          if (pline) dupa = Number(randuri[randuri.length - 1].id)
        }
        const harta = randuri.length ? await numePeConversatii([c.chatId]) : new Map()
        if (oprit || gen !== genConv || !harta) return
        for (const m of randuri) if (M.mentioneaza(m.content, userId, harta.get(c.chatId))) gasite.push({ id: m.id, created_at: m.created_at })
        gasite.sort(L.comparaMesaje)
      }
      gata = true
      set({ conv: { ...st.conv, mentiuniVechi: gasite } })
    } catch (e) { console.warn('chat: mențiuni vechi', e) } finally { if (!gata && genMentiuniVechi === gen) genMentiuniVechi = null }
  }
  let timerChats = null
  const programeazaChats = (ms = 400) => { if (timerChats || oprit) return; timerChats = sT(() => { timerChats = null; loadChats() }, ms) }

  // ─── conversația deschisă ───
  let genConv = 0, incarcInCurs = null
  // id-urile conversației deschise ȘTIUTE șterse (eveniment Realtime sau citire): o citire pornită înaintea ștergerii și sosită după ea
  // (pagină mai veche, recitire) nu le readuce în listă. Golit la fiecare deschidere / reîncărcare a conversației.
  const stersi = new Set()
  const faraStersi = lista => (stersi.size ? lista.filter(m => !stersi.has(String(m.id))) : lista)
  const noteazaStersi = randuri => { for (const m of randuri || []) if (m && m.id != null && m.deleted === true) stersi.add(String(m.id)) }
  // o citire REUȘITĂ după id, fără filtrul deleted: id-ul cerut care nu vine = șters definitiv / fără drept, deci tot „șters” pentru ecran
  const noteazaLipsa = (ids, randuri) => { const v = new Set((randuri || []).map(m => String(m?.id))); for (const id of ids) if (!v.has(String(id))) stersi.add(String(id)) }
  const idCitate = () => new Set([...st.conv.mesaje, ...st.coada, ...st.imagini, ...st.documente].filter(m => m.reply_to_id != null).map(m => String(m.reply_to_id)))
  // lista după o reconciliere: un original citat care a ieșit din ea (șters în timpul golului) nu mai arată valoarea veche din `citate`:
  // se cere din nou (un original deja știut șters rămâne așa)
  function puneLista(lista, inPlus = {}) {
    const noua = faraStersi(lista), ramase = new Set(noua.map(m => String(m.id))), citate = idCitate()
    const iesite = st.conv.mesaje.map(m => String(m.id)).filter(k => !ramase.has(k) && citate.has(k) && st.citate[k]?.deleted !== true)
    const c = { ...st.citate }
    for (const k of iesite) { atingeCitat(k); delete c[k]; citateDeRecitit.delete(k) }
    set({ conv: { ...st.conv, mesaje: noua, ...inPlus }, ...(iesite.length ? { citate: c } : {}) })
    if (iesite.length) asiguraCitate()
  }
  async function deschideConversatie(chatId, { fortat = false } = {}) {
    const id = chatId == null || chatId === '' ? null : Number(chatId)
    if (id !== null && !(Number.isSafeInteger(id) && id > 0)) return
    if (!fortat && id === st.conv.chatId && id !== null && (st.conv.incarcat || incarcInCurs === genConv)) { sincronizeaza(); return }
    const gen = ++genConv
    reluariGol = 0
    const chat = st.chats.find(c => c.id === id)
    // citatele sunt ale conversației deschise: la schimbare se golesc (nu se amestecă între conversații)
    set({ conv: { ...CONV_GOALA, chatId: id, citDinainte: chat ? (chat.last_read_at ?? null) : null }, membri: [], membriChatId: id, membriEroare: null,
      citate: {}, citateEroare: {} })
    citateDeRecitit.clear()
    stersi.clear()
    if (id === null) return
    incarcInCurs = gen
    incarcaMembri(id, gen)
    const r = await citesteMesaje(col => client.from('chat_messages').select(col).eq('chat_id', id).eq('deleted', false)
      .order('created_at', { ascending: false }).order('id', { ascending: false }).limit(L.PAGINA))
    if (incarcInCurs === gen) incarcInCurs = null
    if (oprit || gen !== genConv) return                // răspuns întârziat dintr-o conversație părăsită: ignorat
    if (r.error) { set({ conv: { ...st.conv, incarcat: false, eroare: L.textEroare(r.error) } }); return }
    const randuri = r.data || []
    // ce a adus Realtime cât se încărca rămâne (combinare, nu înlocuire); ancora = cel mai nou rând CITIT (nu cel venit prin Realtime)
    set({ conv: { ...st.conv, mesaje: faraStersi(L.combinaMesaje(st.conv.mesaje, randuri)), incarcat: true, eroare: null, areMaiVechi: randuri.length >= L.PAGINA, ancora: L.celMaiNou(randuri) } })
    asiguraUrlImagini(st.conv.mesaje.map(m => m.imagine_path))
    asiguraDocumente(st.conv.mesaje)
    asiguraCitate()
    poateMarcaCitit()
    incarcaMentiuniVechi()
  }
  // aduce paginile mai vechi până apare mesajul cerut: 'gasit' | 'disparut' (s-a citit tot și nu e) | 'oprit' (eroare, conversație
  // schimbată sau prea multe pagini într-o apăsare: se poate cere din nou, continuă de unde a rămas)
  async function incarcaPanaLa(id) {
    const gen = genConv
    for (let k = 0; k < 100 && !oprit && gen === genConv; k++) {
      const c = st.conv
      if (c.mesaje.some(m => String(m.id) === String(id))) return 'gasit'
      if (!c.areMaiVechi) return 'disparut'
      if (c.incarcaVechi) { await new Promise(ok => sT(ok, 100)); continue }
      await incarcaMaiVechi()
      if (st.conv.eroareVechi) return 'oprit'
    }
    return 'oprit'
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
    set({ conv: { ...st.conv, mesaje: faraStersi(L.combinaMesaje(st.conv.mesaje, randuri)), incarcaVechi: false, areMaiVechi: randuri.length >= L.PAGINA } })
    asiguraUrlImagini(randuri.map(m => m.imagine_path))
    asiguraDocumente(randuri)
    asiguraCitate()
  }

  // reconcilierea conversației deschise cu serverul (după Realtime pierdut, internet revenit, fereastră revenită, periodic)
  let sincInCurs = false, sincIar = false, reluariGol = 0
  const RELUARI_GOL_MAX = 3
  async function sincronizeaza() {
    if (oprit || st.conv.chatId == null || !st.conv.incarcat) return
    if (sincInCurs) { sincIar = true; return }
    sincInCurs = true
    const gen = genConv, chatId = st.conv.chatId
    // citatele încărcate separat (originale în afara listei): recitite în lot la FIECARE sincronizare, independent de pașii de mai jos
    // (o ștergere / editare din timpul golului nu vine prin Realtime); eșecul păstrează ultima valoare și se reia
    asiguraCitate({ recitire: true })
    // ultimele PAGINA mesaje cunoscute ÎNAINTEA golului (editările / ștergerile lor se recitesc după id, la pasul 2)
    // + originalele citate încărcate prin derulare / salt, oricât de vechi: altfel citatul lor ar păstra conținutul de dinaintea golului
    const citateAcum = idCitate()
    const cunoscuteInainte = st.conv.mesaje.filter((m, i, l) => i >= l.length - L.PAGINA || citateAcum.has(String(m.id))).map(m => m.id)
    // reîncărcarea de la capăt ÎNLOCUIEȘTE reconcilierea: consumă și reluarea deja cerută (un eveniment venit în timpul rundei), altfel
    // finally ar porni imediat altă rundă și limita s-ar ocoli. Cât se reîncarcă, conversația nu e „încărcată” → nicio rundă paralelă.
    let reincarcat = false
    const reincarca = async () => { reincarcat = true; sincIar = false; sincInCurs = false; await deschideConversatie(chatId, { fortat: true }) }
    try {
      // 1) golul: tot ce e mai nou decât ANCORA (cel mai nou rând citit fără gol; un rând Realtime recent NU e cursor, altfel mesajele
      //    dintre ancoră și el s-ar sări), pe pagini, până la pagina goală (L23). Fără ancoră (conversația era goală): de la început.
      for (let pag = 0; ; pag++) {
        if (pag >= 40) { await reincarca(); return }   // > 2000 lipsă: de la capăt
        const ancora = st.conv.ancora
        const r = await citesteMesaje(col => {
          let q = client.from('chat_messages').select(col).eq('chat_id', chatId).eq('deleted', false)
          if (ancora) q = q.or(L.filtruMaiNoi(ancora))
          return q.order('created_at', { ascending: true }).order('id', { ascending: true }).limit(L.PAGINA)
        })
        if (oprit || gen !== genConv || r.error) return
        const randuri = r.data || []
        if (!randuri.length) break
        set({ conv: { ...st.conv, mesaje: faraStersi(L.combinaMesaje(st.conv.mesaje, randuri)), ancora: L.celMaiNou(randuri) } })
        asiguraUrlImagini(randuri.map(m => m.imagine_path))
        asiguraDocumente(randuri)
      }
      // 2) mesajele cunoscute dinaintea golului, recitite după id (și cele șterse între timp): editări, ștergeri logice sau definitive
      for (let i = 0; i < cunoscuteInainte.length; i += 100) {
        const parte = cunoscuteInainte.slice(i, i + 100)
        const r1 = await citesteMesaje(col => client.from('chat_messages').select(col).eq('chat_id', chatId).in('id', parte))
        if (oprit || gen !== genConv || r1.error) return
        noteazaStersi(r1.data)
        noteazaLipsa(parte, r1.data)
        puneLista(L.aplicaRecitire(st.conv.mesaje, parte, r1.data))
      }
      // 3) ultima fereastră: editări / ștergeri printre mesajele noi și rândurile care au ajuns în bază în altă ordine decât created_at
      const cunoscute = new Set(st.conv.mesaje.map(m => String(m.id)))
      const r2 = await citesteMesaje(col => client.from('chat_messages').select(col).eq('chat_id', chatId).eq('deleted', false)
        .order('created_at', { ascending: false }).order('id', { ascending: false }).limit(L.PAGINA))
      if (oprit || gen !== genConv || r2.error) return
      const f = r2.data || []
      const plin = f.length >= L.PAGINA
      // fereastra mută ancora DOAR dacă e continuă cu ea (cel mai vechi rând al ferestrei nu e mai nou decât ancora, sau fereastra nu e plină
      // = tot istoricul). Mesaje sosite între pași (fără Realtime) pot lăsa un gol între ancoră și fereastră: ancora rămâne pe loc și
      // reconcilierea se reia, ca golul să se citească pe pagini
      const ancora = st.conv.ancora
      const continua = !plin || (ancora && f.length && L.comparaMesaje([...f].sort(L.comparaMesaje)[0], ancora) <= 0)
      // limită globală: dacă și la a treia reluare la rând golul nu se închide (trafic mai rapid decât citirea), conversația se
      // reîncarcă de la capăt (ultimele 50, continue prin construcție; restul prin „mesaje mai vechi”) și bucla se oprește
      if (!continua && ++reluariGol >= RELUARI_GOL_MAX) { reluariGol = 0; await reincarca(); return }
      if (continua) reluariGol = 0
      puneLista(L.aplicaFereastra(st.conv.mesaje, f, { plin, cunoscuteLaCerere: cunoscute }), {
        ...(continua ? { ancora: L.celMaiNou(ancora ? [ancora] : [], f) } : {}),
        ...(plin ? {} : { areMaiVechi: false }) })
      if (!continua) sincIar = true
      asiguraUrlImagini(f.map(m => m.imagine_path))
      // toate mesajele încărcate (și cele mai vechi decât fereastra): cele deja știute se sar, cele necitite din cauza unei erori se reiau
      asiguraDocumente(st.conv.mesaje)
      asiguraCitate()               // și cele a căror citire a eșuat, și originalele scoase între timp (șterse)
      poateMarcaCitit()
    } finally {
      sincInCurs = false
      if (reincarcat) sincIar = false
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
      // numeProfil = profiles.name în forma mențiunilor (null = fără nume: nu poate fi menționat)
      const numeProfil = M.normalizeazaNume(p?.name) || null
      if (numeProfil) profilNume.set(m.user_id, numeProfil)
      return { user_id: m.user_id, member_role: m.member_role, name, role: p?.role, numeProfil }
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
  let citInCurs = false, citIar = false, sincPentruCitit = null
  async function poateMarcaCitit() {
    const c = st.conv
    if (oprit || !st.vizibil || !docVizibil() || c.chatId == null || !c.incarcat) return
    const chat = st.chats.find(x => x.id === c.chatId)
    if (!L.areNecitite(chat, c.mesaje, userId)) return
    // citit doar ce e chiar pe ecran: dacă lista / Realtime știu ceva mai nou decât ce s-a adus fără gol, întâi reconcilierea
    // (o singură dată pentru aceeași stare: un ultim mesaj șters între timp nu pornește o buclă)
    if (!L.laZi(c.ancora, chat, c.mesaje)) {
      const cheie = `${c.chatId}|${chat.last_message_at}|${L.celMaiNou(c.mesaje)?.id}`
      if (sincPentruCitit !== cheie) { sincPentruCitit = cheie; sincronizeaza() }
      return
    }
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

  // ─── coada de text (localStorage, pe utilizator; un mesaj pe cheie) ───
  // stocarea locală refuză (plină / blocată): coada continuă în memoria filei; omul vede că nu supraviețuiește închiderii
  function treciInMemorie() {
    const copie = stocareMemorie()
    for (const x of L.citesteCoada(stocare, userId)) L.scrieElement(copie, userId, x)
    L.scrieJson(copie, L.cheieCiorne(userId), L.citesteCiorne(stocare, userId))
    stocare = copie
    set({ coadaDoarInMemorie: true })
  }
  const recitesteCoada = () => { if (!oprit) set({ coada: L.citesteCoada(stocare, userId) }) }
  function puneElement(el) {
    if (oprit) return false
    if (!L.scrieElement(stocare, userId, el)) { treciInMemorie(); if (!L.scrieElement(stocare, userId, el)) return false }
    recitesteCoada()
    return true
  }
  /** modifică un mesaj din coadă doar dacă încă există; după ieșirea din cont: nimic (nicio scriere în stocare) */
  function modificaElement(cid, fn) {
    if (oprit) return null
    let r = L.modificaElement(stocare, userId, cid, fn)
    if (!r.ok) { treciInMemorie(); r = L.modificaElement(stocare, userId, cid, fn) }
    recitesteCoada()
    return r.el
  }
  // fila asta poate trimite mesajul: cu Web Locks oricare (una odată); fără ele doar al ei, sau oricare dacă serverul deosebește dublurile
  const poateTrimiteAici = x => lacateMerg || x.tab === tabId || st.suportClientId === true

  // clientId dat din afară (reluarea unei expedieri „Partajare”, chatPartajare.js): ACEEAȘI cheie la fiecare reluare → ce a ajuns deja
  // se recunoaște pe server (sender_id + client_id; la poze / documente și calea unică, care iese din cheie); elementul deja în lucru
  // aici nu se dublează. Fără el: cheie nouă, ca până acum. inchis: true = motorul oprit (nu e un refuz al elementului)
  const cheieData = (clientId, exista) => {
    if (clientId == null) return { cid: null }
    const c = String(clientId).toLowerCase()
    if (!UUID_CHEIE.test(c)) return { eroare: { ok: false, motiv: 'Cheie de trimitere invalidă.' } }
    return exista(c) ? { eroare: { ok: true, client_id: c, exista: true } } : { cid: c }
  }
  // raspunsLa: id-ul mesajului citat (doar un mesaj confirmat de server al conversației deschise); rămâne pe element în coada
  // persistentă, deci și la reîncercare (aceeași cheie = același răspuns)
  function trimiteText(chatId, text, { clientId = null, raspunsLa = null } = {}) {
    if (oprit) return { ok: false, motiv: 'Chat-ul s-a închis.', inchis: true }
    const id = Number(chatId)
    if (!(Number.isSafeInteger(id) && id > 0)) return { ok: false, motiv: 'Nicio conversație aleasă.' }
    const v = L.verificaText(text)
    if (!v.ok) return v
    const rd = refuzDirect(id)
    if (rd) return rd
    const k = cheieData(clientId, c => L.citesteCoada(stocare, userId).some(x => x.client_id === c))
    if (k.eroare) return k.eroare
    const cit = citatCerut(id, raspunsLa)
    if (cit.eroare) return cit.eroare
    const el = { client_id: k.cid || uuid(), chat_id: id, content: v.text, creat_local: isoAcum(), stare: 'asteptare', incercari: 0, tab: tabId }
    if (cit.id != null) el.reply_to_id = cit.id
    if (!puneElement(el)) return { ok: false, motiv: 'Mesajul nu s-a putut pune în coadă.' }   // întâi în coadă (cheia există înainte de orice cerere)
    golesteCoada()
    return { ok: true, client_id: el.client_id }
  }

  function confirma(clientId, rand) {
    if (oprit) return
    if (clientId) modificaElement(clientId, () => null)
    if (rand && st.conv.chatId != null && Number(rand.chat_id) === st.conv.chatId) set({ conv: { ...st.conv, mesaje: faraStersi(L.combinaMesaje(st.conv.mesaje, [rand])) } })
    programeazaChats()
  }

  async function citesteDupaCheie(clientId) {
    const r = await cuTimp(client.from('chat_messages').select(L.COLOANE_CU_CLIENT).eq('sender_id', userId).eq('client_id', clientId).maybeSingle())
    if (r.error) return undefined
    return r.data || null
  }

  async function trimiteUnText(el) {
    if (oprit) return 'opreste'
    const curent = L.citesteCoada(stocare, userId).find(x => x.client_id === el.client_id)
    if (!curent || curent.stare !== 'asteptare' || !poateTrimiteAici(curent)) return 'sari'   // confirmat / șters între timp (altă filă, Realtime)
    if (nav?.onLine === false) return 'opreste'                         // fără internet nu pleacă nimic (încercarea nu se consumă)
    const cuCheie = st.suportClientId !== false
    // fără cheie (migrarea neaplicată): după o încercare cu rezultat necunoscut nu se poate dovedi că mesajul a ajuns (un text identic
    // poate fi alt mesaj) → nu se retrimite singur și nu se confirmă după conținut; decide omul (L05)
    if (!cuCheie && curent.incercari > 0) {
      modificaElement(curent.client_id, x => (x.stare === 'asteptare' ? { ...x, stare: 'necunoscut', motiv: null } : x))
      return 'ok'
    }
    // încercarea se notează ÎNAINTEA cererii: după o închidere bruscă știm că poate a plecat
    const notat = modificaElement(curent.client_id, x => (x.stare === 'asteptare' ? { ...x, incercari: (x.incercari || 0) + 1 } : x))
    if (!notat || notat.stare !== 'asteptare') return 'sari'
    const rand = { chat_id: curent.chat_id, sender_id: userId, content: curent.content }
    if (cuCheie) rand.client_id = curent.client_id
    // citatul pleacă doar cu cheia (aceeași migrare); fără ea mesajul pleacă fără citat
    const citat = cuCheie && curent.reply_to_id != null ? curent.reply_to_id : null
    if (citat != null) rand.reply_to_id = citat
    const r = await cuTimp(client.from('chat_messages').insert(rand).select(cuCheie ? L.COLOANE_CU_CLIENT : L.COLOANE).single())
    if (oprit) return 'opreste'
    if (!r.error && r.data) { if (cuCheie) seteazaSuport(true); confirma(curent.client_id, r.data); return 'ok' }
    if (citat != null && (R.eCitatRefuzat(r.error) || L.eLipsaColoana(r.error, 'reply_to_id'))) {
      // originalul a dispărut între timp (23503 pe cheia străină a citatului): NIMIC nu s-a scris — cheia străină se verifică la finalul
      // instrucțiunii, DUPĂ unicitatea (expeditor, client_id), deci o încercare anterioară deja scrisă ar fi dat 23505, nu 23503.
      // Mesajul pleacă din nou cu ACEEAȘI cheie, fără citat (nu se pierde, nu se dublează); încercarea nu contează
      modificaElement(curent.client_id, x => (x.stare === 'asteptare' ? { ...x, reply_to_id: null, citatPierdut: true, incercari: Math.max(0, (x.incercari || 0) - 1) } : x))
      return trimiteUnText(curent)
    }
    const tip = L.clasificaEroare(r.error, r.status)
    if (tip === 'lipsa_coloana' && cuCheie) {
      // coloana lipsă = cererea n-a scris nimic: încercarea nu contează, se reface fără coloană
      seteazaSuport(false)
      modificaElement(curent.client_id, x => ({ ...x, incercari: Math.max(0, (x.incercari || 0) - 1) }))
      return trimiteUnText(curent)
    }
    if (tip === 'duplicat' && cuCheie) {
      const g = await citesteDupaCheie(curent.client_id)
      if (oprit) return 'opreste'
      if (g) { confirma(curent.client_id, g); return 'ok' }
      if (g === undefined) return 'opreste'                            // citirea n-a mers: se reia
      // 23505 fără rândul cu cheia mea = altă unicitate a încălcat-o: refuz sigur
    } else if (tip === 'sesiune' || tip === 'necunoscut') return 'opreste'
    else if (cuCheie && (notat.incercari || 0) > 1) {
      // un refuz venit DUPĂ o încercare cu rezultat necunoscut (trigger-ele BEFORE INSERT, ex. colegul dezactivat între timp, rulează
      // înaintea unicității): încercarea anterioară poate fi deja scrisă → întâi căutarea după cheie (L05), abia apoi „eșuat”
      const g = await citesteDupaCheie(curent.client_id)
      if (oprit) return 'opreste'
      if (g) { confirma(curent.client_id, g); return 'ok' }
      if (g === undefined) return 'opreste'
    }
    if (L.eColegInactiv(r.error)) programeazaChats()               // „poate scrie” s-a schimbat: lista (și caseta) se actualizează
    modificaElement(curent.client_id, x => (x.stare === 'asteptare' ? { ...x, stare: 'esuat', motiv: L.textEroare(r.error) } : x))
    return 'ok'
  }

  // o singură filă golește coada odată (Web Locks, „ifAvailable”: ocupat = altă filă trimite, se reîncearcă mai târziu).
  // Fără Web Locks nu există lacăt: fiecare filă trimite doar ce poate trimite fără dublură (poateTrimiteAici).
  async function cuLacat(fn) {
    const sigur = async () => { try { return await fn() } catch (e) { console.warn('chat: coada', e); return 'opreste' } }
    if (!lacateMerg) return sigur()
    let rulat = false
    try {
      return await nav.locks.request(L.cheieLacat(userId), { ifAvailable: true }, async lacat => {
        if (!lacat) return 'ocupat'
        if (oprit) return 'opreste'
        rulat = true
        return sigur()
      })
    } catch (e) {
      if (rulat) return 'opreste'
      // lacătele nu merg în acest browser / context: de acum, regula fără lacăt
      console.warn('chat: Web Locks', e)
      lacateMerg = false
      set({ preluareManuala: st.suportClientId !== true })
      return sigur()
    }
  }

  let golireInCurs = false, golireIar = false, esecuriLaRand = 0, timerReincercare = null
  const deTrimisAici = () => L.citesteCoada(stocare, userId).filter(x => x.stare === 'asteptare' && poateTrimiteAici(x))
  async function golesteCoada() {
    if (oprit) return
    if (golireInCurs) { golireIar = true; return }
    golireInCurs = true
    let rez = 'gata'
    try {
      if (deTrimisAici().length) {
        rez = await cuLacat(async () => {
          const incercate = new Set()
          for (;;) {
            if (oprit) return 'opreste'
            const urm = deTrimisAici().filter(x => !incercate.has(x.client_id))[0]
            if (!urm) return 'gata'
            incercate.add(urm.client_id)
            if ((await trimiteUnText(urm)) === 'opreste') return 'opreste'
          }
        })
      }
      if (oprit) return
      trimiteDocumente()      // documentele au firul lor (o încărcare mare nu ține pe loc textele)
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
    const raman = deTrimisAici().length > 0 || st.imagini.some(x => x.stare === 'asteptare')
    if (!raman || oprit) { esecuriLaRand = 0; return }
    const ms = rez === 'ocupat' ? 10000 : L.pauzaReincercare(esecuriLaRand++)
    timerReincercare = sT(() => { timerReincercare = null; golesteCoada() }, ms)
  }

  /**
   * Omul cere din nou trimiterea: un mesaj eșuat (refuz sigur: nimic scris) sau „necunoscut” (omul a verificat că nu a ajuns).
   * Un mesaj în așteptare al altei file (fără Web Locks) se preia aici: „Trimite de aici”.
   */
  function reincearca(clientId) {
    if (oprit) return
    const img = st.imagini.find(x => x.client_id === clientId)
    if (img) { if (img.stare === 'esuat') actualizeazaImagine(clientId, { stare: 'asteptare', motiv: null }); esecuriLaRand = 0; golesteCoada(); return }
    const dc = st.documente.find(x => x.client_id === clientId)
    if (dc) { if (dc.stare === 'esuat') actualizeazaDocument(clientId, { stare: 'asteptare', motiv: null }); esecuriDoc = 0; trimiteDocumente(); return }
    modificaElement(clientId, x => {
      if (x.stare === 'esuat' || x.stare === 'necunoscut') return { ...x, stare: 'asteptare', motiv: null, incercari: 0, tab: tabId }
      if (x.stare === 'asteptare' && x.tab !== tabId) return { ...x, tab: tabId }
      return x
    })
    esecuriLaRand = 0
    golesteCoada()
  }
  /** renunță la un mesaj EȘUAT sau NECUNOSCUT (decizia omului); cele în așteptare nu se pot scoate (poate pleacă chiar acum) */
  async function renunta(clientId) {
    if (oprit) return
    if (st.documente.some(x => x.client_id === clientId)) return anuleazaDocument(clientId)
    const img = st.imagini.find(x => x.client_id === clientId)
    if (img) {
      if (img.stare !== 'esuat' || inZbor.has(clientId)) return
      if (img.incarcat) {
        const g = await cautaDupaCale(img.cale)
        if (oprit) return
        if (g === undefined) return
        if (g) { confirmaImagine(clientId, g); return }
        // fișierul încărcat fără mesaj: se încearcă din nou ștergerea; dacă serverul nu o permite, rămâne notat în consolă
        const sters = await stergeFisier(img.cale)
        if (oprit) return
        if (!sters) console.warn('chat: fișierul pozei netrimise nu s-a putut șterge de pe server')
      }
      urlObiect.elibereaza(img.previzualizare)
      set({ imagini: st.imagini.filter(x => x.client_id !== clientId) })
      return
    }
    modificaElement(clientId, x => (x.stare === 'esuat' || x.stare === 'necunoscut' ? null : x))
  }

  // ─── poze (în memoria filei: fișierul nu se păstrează după închidere) ───
  const inZbor = new Set()
  const actualizeazaImagine = (cid, patch) => set({ imagini: st.imagini.map(x => (x.client_id === cid ? { ...x, ...(typeof patch === 'function' ? patch(x) : patch) } : x)) })
  function trimiteImagine(chatId, fisier, text = '', { clientId = null, raspunsLa = null } = {}) {
    if (oprit) return { ok: false, motiv: 'Chat-ul s-a închis.', inchis: true }
    const id = Number(chatId)
    if (!(Number.isSafeInteger(id) && id > 0)) return { ok: false, motiv: 'Nicio conversație aleasă.' }
    if (!fisier || !String(fisier.type || '').startsWith('image/')) return { ok: false, motiv: 'Se pot trimite doar imagini.' }
    if (!(fisier.size > 0)) return { ok: false, motiv: 'Fișierul e gol.' }
    if (fisier.size > MARIME_MAXIMA_POZA) return { ok: false, motiv: 'Imaginea e prea mare (max. 8 MB).' }
    const t = String(text ?? '').trim()
    if (t.length > L.LUNGIME_MAXIMA) return { ok: false, motiv: `Textul are ${t.length} caractere; se pot trimite cel mult ${L.LUNGIME_MAXIMA}.` }
    const rd = refuzDirect(id)
    if (rd) return rd
    const k = cheieData(clientId, c => st.imagini.some(x => x.client_id === c))
    if (k.eroare) return k.eroare
    const cit = citatCerut(id, raspunsLa)
    if (cit.eroare) return cit.eroare
    const cid = k.cid || uuid()
    // reluare (cheie dată): poza poate fi deja pe server (fișier și / sau mesaj) → întâi căutarea după calea unică, ca la a doua încercare
    const el = { client_id: cid, chat_id: id, content: t, creat_local: isoAcum(), stare: 'asteptare', incercari: 0, imagine: true, reluare: !!k.cid,
      fisier, cale: `${id}/${cid}.${L.extensiePoza(fisier)}`, incarcat: false, previzualizare: urlObiect.creeaza(fisier), reply_to_id: cit.id }
    set({ imagini: [...st.imagini, el] })
    golesteCoada()
    return { ok: true, client_id: cid }
  }
  async function cautaDupaCale(cale) {
    const r = await cuTimp(client.from('chat_messages').select(coloaneMesaj()).eq('sender_id', userId).eq('imagine_path', cale).limit(1))
    if (oprit) return undefined
    if ((L.eLipsaColoana(r.error) || L.eLipsaColoana(r.error, 'reply_to_id')) && st.suportClientId !== false) { seteazaSuport(false); return cautaDupaCale(cale) }
    if (r.error) return undefined
    return (r.data || [])[0] || null
  }
  /** șterge fișierul unei poze netrimise; true doar dacă serverul confirmă ștergerea (fără drept de ștergere vine o listă goală, fără eroare) */
  async function stergeFisier(cale) {
    const r = await cuTimpPromisiune(client.storage.from(BUCKET).remove([cale]))
    return !r?.error && Array.isArray(r?.data) && r.data.length > 0
  }
  function confirmaImagine(cid, rand) {
    if (oprit) return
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
      if (oprit) return 'opreste'
      let el = st.imagini.find(x => x.client_id === cid)
      if (!el || el.stare !== 'asteptare') return 'sari'
      if (nav?.onLine === false) return 'opreste'
      if (el.incercari > 0 || el.incarcat || el.reluare) {
        const g = await cautaDupaCale(el.cale)      // calea e unică (uuid): o poză deja trimisă se recunoaște și fără client_id
        if (oprit) return 'opreste'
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
      // pașii: cel mult o refacere fără coloana client_id și una fără citat (originalul dispărut); fiecare e sigur „nimic scris”
      for (let pas = 0; pas < 3; pas++) {
        const cuCheie = st.suportClientId !== false
        const rand = { chat_id: el.chat_id, sender_id: userId, content: el.content, imagine_path: el.cale }
        if (cuCheie) rand.client_id = el.client_id
        const citat = cuCheie ? (st.imagini.find(x => x.client_id === cid)?.reply_to_id ?? null) : null
        if (citat != null) rand.reply_to_id = citat
        actualizeazaImagine(cid, { mesajIncercat: true })        // de aici mesajul poate fi scris (retrage: nu se mai scoate fără lămurire)
        const r = await cuTimp(client.from('chat_messages').insert(rand).select(cuCheie ? L.COLOANE_CU_CLIENT : L.COLOANE).single())
        if (oprit) return 'opreste'
        if (!r.error && r.data) { if (cuCheie) seteazaSuport(true); confirmaImagine(cid, r.data); return 'ok' }
        // originalul citat a dispărut (23503 pe cheia citatului): nimic scris (ca la text) → aceeași cheie și aceeași cale, fără citat
        if (citat != null && (R.eCitatRefuzat(r.error) || L.eLipsaColoana(r.error, 'reply_to_id'))) { actualizeazaImagine(cid, { reply_to_id: null, citatPierdut: true }); continue }
        const tip = L.clasificaEroare(r.error, r.status)
        if (tip === 'lipsa_coloana' && cuCheie) { seteazaSuport(false); continue }
        if (tip === 'duplicat') {
          const g = await cautaDupaCale(el.cale)
          if (oprit) return 'opreste'
          if (g) { confirmaImagine(cid, g); return 'ok' }
          // cheia (expeditor, client_id) e deja a unui mesaj al meu pe altă cale (aceeași partajare trimisă din altă filă fără Web Locks,
          // altă conversație): mesajul există o dată, deci poza e trimisă; fișierul urcat aici rămâne nefolosit (ca la refuz)
          const k = cuCheie ? await citesteDupaCheie(el.client_id) : undefined
          if (oprit) return 'opreste'
          if (k) { confirmaImagine(cid, k); return 'ok' }
          return 'opreste'
        }
        if (tip === 'sesiune' || tip === 'necunoscut') return 'opreste'
        if (L.eColegInactiv(r.error)) programeazaChats()
        // refuz sigur: rândul NU s-a scris → fișierul încărcat se șterge; „incarcat” rămâne adevărat până când ștergerea e CONFIRMATĂ
        // (altfel „Șterge” / „Reîncearcă” trebuie să știe că fișierul e încă pe server)
        const sters = await stergeFisier(el.cale)
        if (oprit) return 'opreste'
        actualizeazaImagine(cid, { stare: 'esuat', incarcat: !sters, mesajIncercat: false, motiv: L.textEroare(r.error) })
        return 'ok'
      }
      return 'opreste'
    } finally { inZbor.delete(cid) }
  }

  // ─── documente (PDF, Word, Excel…; în memoria filei, ca pozele) ───
  // Pașii: verificarea locală (tip din lista pozitivă, mărime, nume) → încărcarea DIRECTĂ în Storage cu XHR (progres, anulare; tipul
  // canonic al extensiei, nu ce spune browserul) → fn_chatdoc_trimite cu client_id: serverul verifică fișierul și scrie mesajul +
  // rândul documentului împreună; reluarea cu aceeași cheie întoarce același mesaj (L04 / L05). Rețea / 5xx / timp = NECUNOSCUT: se
  // reia singur (încărcarea de la capăt; fișierul deja urcat răspunde „există” și merge mai departe). Refuz sigur = „eșuat”
  // (Reîncearcă / Șterge). Anularea: doar până la trimiterea mesajului; fișierul deja urcat RĂMÂNE pe server, necitibil pentru ceilalți
  // (clienții nu au drept de ștergere în bucket: un fișier trimis nu poate dispărea de sub mesaj; curățarea = serverul).
  // Documentele au firul lor: o încărcare de 25 MB nu ține pe loc textele și pozele.
  const docZbor = new Set()            // documentele în lucru aici (încărcare sau trimitere)
  const incarcari = new Map()          // client_id -> { anuleaza(motiv) } pentru încărcarea în curs
  const docInfoInCurs = new Set()
  let docInCurs = false, docIar = false, esecuriDoc = 0, timerDoc = null
  const xhrNou = mediu.xhr || (() => new XMLHttpRequest())
  const actualizeazaDocument = (cid, patch) => set({ documente: st.documente.map(x => (x.client_id === cid ? { ...x, ...(typeof patch === 'function' ? patch(x) : patch) } : x)) })
  const scoateDocument = cid => { if (st.documente.some(x => x.client_id === cid)) set({ documente: st.documente.filter(x => x.client_id !== cid) }) }
  const seteazaDocSuport = v => { if (st.docSuport !== v) set({ docSuport: v }) }
  const docEl = cid => st.documente.find(x => x.client_id === cid)

  /** documentele sunt disponibile? (tabelul chat_documente există): o întrebare scurtă, repetată doar cât nu se știe sigur că da */
  let verifInCurs = null
  function verificaDocumente() {
    if (oprit || st.docSuport === true) return Promise.resolve(st.docSuport)
    if (verifInCurs) return verifInCurs
    verifInCurs = (async () => {
      try {
        const r = await cuTimp(client.from('chat_documente').select('mesaj_id').limit(1))
        if (oprit) return st.docSuport
        if (D.eLipsaDocumente(r?.error)) seteazaDocSuport(false)
        else if (r && !r.error) seteazaDocSuport(true)      // altă eroare (rețea): rămâne „nu se știe”, se întreabă iar
        return st.docSuport
      } finally { verifInCurs = null }
    })()
    return verifInCurs
  }

  // coloanele rândului unui document; vocal / durata_s există doar cu etapa 3 aplicată (înainte: 42703)
  const coloaneDoc = () => `mesaj_id, chat_id, cale, nume, extensie, mime, marime${st.et3 === true ? ', vocal, durata_s' : ''}`
  /** rândurile chat_documente ale mesajelor „📎 …” / „🎤 Mesaj vocal (…)” (pe id; null = mesajul nu are document). Eroarea NU se notează
   *  ca „fără document”. Vocalele se citesc DOAR cu etapa 3 știută (altfel marcajul vocal n-ar veni): până atunci rămân text */
  async function asiguraDocumente(mesaje) {
    if (oprit || st.docSuport === false) return
    const ids = [...new Set((mesaje || []).filter(m => D.poateFiDocument(m) || (st.et3 === true && V.poateFiVocal(m))).map(m => Number(m.id)))]
      .filter(id => Number.isSafeInteger(id) && id > 0 && !(id in st.docInfo) && !docInfoInCurs.has(id))
    if (!ids.length) return
    ids.forEach(id => docInfoInCurs.add(id))
    try {
      for (let i = 0; i < ids.length; i += 100) {
        const parte = ids.slice(i, i + 100)
        const r = await cuTimp(client.from('chat_documente').select(coloaneDoc()).in('mesaj_id', parte))
        if (oprit) return
        if (D.eLipsaDocumente(r?.error)) { seteazaDocSuport(false); return }
        if (!r || r.error) {
          // L18: eroarea ≠ „fără document”: mesajele rămase se notează „necitite” (ecranul spune și oferă Reîncearcă); sincronizarea
          // le reia pe TOATE mesajele încărcate, nu doar pe ultima fereastră
          const er = { ...st.docEroare }
          for (const id of ids.slice(i)) er[id] = true
          set({ docEroare: er })
          return
        }
        seteazaDocSuport(true)
        const adaug = {}
        for (const id of parte) adaug[id] = null
        for (const d of r.data || []) if (d && d.mesaj_id != null) adaug[Number(d.mesaj_id)] = d
        const er = { ...st.docEroare }
        for (const id of parte) delete er[id]
        set({ docInfo: { ...st.docInfo, ...adaug }, docEroare: er })
      }
    } finally { ids.forEach(id => docInfoInCurs.delete(id)) }
  }
  /** Reîncearcă (din ecran): documentele necitite ale conversației deschise */
  function reincarcaDocumente() { if (!oprit) return asiguraDocumente(st.conv.mesaje) }

  // ─── citatele (răspunsurile): originalele neîncărcate, cerute în lot, DOAR din conversația deschisă ───
  // Citire prin politicile existente (contul vede doar ce are drept), fără filtrul „deleted” (un original șters se arată „Mesaj șters”),
  // pe bucăți de 100 de id-uri (sub plafonul serverului de 1000 de rânduri). Un id cerut care nu vine = indisponibil (null). Eroarea NU e
  // „indisponibil” (L18): id-urile rămase se notează în citateEroare și se cer din nou la sincronizare / Reîncearcă. L24: răspunsul se
  // aplică doar dacă e al conversației încă deschise (generație).
  // Ordinea pe fiecare id (marcajCitat): fiecare cerere și fiecare eveniment Realtime pe original primesc un marcaj nou; un răspuns se
  // aplică pe un id DOAR dacă marcajul lui e încă al cererii (nicio cerere mai nouă, niciun eveniment venit între timp). Iar un original
  // știut șters nu mai revine la viu dintr-o citire (ștergerea e definitivă pentru ecran).
  // recitire = sincronizarea (după Realtime pierdut / internet revenit / periodic): se recitesc și originalele DEJA știute (o ștergere sau
  // o editare din timpul golului n-a venit prin Realtime). Eșecul recitirii nu le face „indisponibile” (rămâne ultima valoare știută):
  // ele stau în citateDeRecitit și se cer din nou la următoarea citire a citatelor / sincronizare / Reîncearcă.
  const citateInCurs = new Map()         // `${gen}:${id}` → câte citiri sunt în curs (recitirea poate suprapune o citire)
  const inCursCitat = (k, d) => { const n = (citateInCurs.get(k) || 0) + d; if (n > 0) citateInCurs.set(k, n); else citateInCurs.delete(k) }
  const marcajCitat = new Map()          // id → ultimul marcaj (cerere sau eveniment)
  let marcajUltim = 0
  const citateDeRecitit = new Set()      // id-uri știute a căror recitire a eșuat (conversația deschisă; golit la schimbare)
  const atingeCitat = id => { marcajCitat.set(String(id), ++marcajUltim) }
  async function asiguraCitate({ recitire = false } = {}) {
    const c = st.conv, chatId = c.chatId, gen = genConv
    if (oprit || chatId == null || st.suportClientId === false) return
    const incarcate = new Set(c.mesaje.map(m => String(m.id)))
    const locale = [...st.coada, ...st.imagini, ...st.documente]
    const referite = R.citateDeAdus([...c.mesaje, ...locale], { chatId, incarcate, cunoscute: {} })
    const ids = referite.filter(id => recitire || citateDeRecitit.has(String(id)) || !Object.prototype.hasOwnProperty.call(st.citate, String(id)))
      // o citire în curs a acelorași id-uri ajunge, în afară de recitire (aceea poate porni după o ștergere pe care citirea veche n-o vede)
      .filter(id => recitire || !citateInCurs.has(`${gen}:${id}`))
    if (!ids.length) return
    ids.forEach(id => inCursCitat(`${gen}:${id}`, 1))
    let sarite = false
    try {
      for (let i = 0; i < ids.length; i += 100) {
        const parte = ids.slice(i, i + 100)
        const marcaj = ++marcajUltim
        for (const id of parte) marcajCitat.set(String(id), marcaj)
        const r = await cuTimp(client.from('chat_messages').select(L.COLOANE_CITAT).eq('chat_id', chatId).in('id', parte))
        if (oprit || gen !== genConv) return
        const alMeu = id => marcajCitat.get(String(id)) === marcaj
        if (!r || r.error) {
          const er = { ...st.citateEroare }
          for (const id of ids.slice(i)) {
            const k = String(id)
            if (parte.includes(id) && !alMeu(k)) continue                                       // o cerere / un eveniment mai nou decide
            if (Object.prototype.hasOwnProperty.call(st.citate, k)) citateDeRecitit.add(k)   // știut: rămâne valoarea, se reia
            else er[k] = true
          }
          set({ citateEroare: er })
          return
        }
        const venite = new Map()
        for (const m of r.data || []) if (m && Number(m.chat_id) === chatId && parte.includes(Number(m.id))) venite.set(String(m.id), m)
        const adaug = {}
        const er = { ...st.citateEroare }
        for (const id of parte) {
          const k = String(id)
          if (!alMeu(k)) { sarite = true; continue }            // a venit între timp ceva mai nou (eveniment / altă cerere): rămâne acela
          const v = venite.get(k) || null
          if (v) noteazaStersi([v]); else stersi.add(k)
          const acum = st.citate[k]
          // un original știut șters nu revine la viu dintr-o citire
          adaug[k] = acum && acum.deleted === true && v && v.deleted !== true ? acum : v
          delete er[k]
          citateDeRecitit.delete(k)
        }
        // originalul poate fi intrat între timp în listă dintr-o pagină citită înaintea ștergerii: iese și de acolo (lista are prioritate la afișare)
        const lista = faraStersi(st.conv.mesaje)
        set({ citate: { ...st.citate, ...adaug }, citateEroare: er, ...(lista.length !== st.conv.mesaje.length ? { conv: { ...st.conv, mesaje: lista } } : {}) })
      }
    } finally {
      ids.forEach(id => inCursCitat(`${gen}:${id}`, -1))
      // un id sărit și încă neștiut (evenimentul nu l-a putut scrie): se cere din nou
      if (sarite && !oprit && gen === genConv) asiguraCitate()
    }
  }
  /** Reîncearcă (din ecran): citatele care nu s-au putut citi */
  function reincarcaCitate() { if (!oprit) return asiguraCitate() }   // cele eșuate nu sunt în `citate`: se cer din nou
  /** răspunsul cerut la trimitere: { id } (null = fără citat) sau { eroare } (nu e un mesaj confirmat al conversației deschise) */
  function citatCerut(chatId, raspunsLa) {
    if (raspunsLa == null) return { id: null }
    if (st.suportClientId === false) return { eroare: { ok: false, motiv: 'Răspunsul la un mesaj nu e disponibil deocamdată.' } }
    if (!R.raspunsPermis(st, chatId, raspunsLa)) return { eroare: { ok: false, motiv: 'Poți răspunde doar la un mesaj trimis din această conversație.' } }
    return { id: Number(raspunsLa) }
  }

  /** trimiterea unui document: verificările locale (tip, mărime, nume, conținut) ÎNAINTE de orice încărcare; apoi coada documentelor */
  // raspunsLa: ca la text; fn_chatdoc_trimite primește citatul (p_reply_to_id) și îl ține în amprenta cererii (aceeași cheie = același răspuns)
  async function trimiteDocument(chatId, fisier, { clientId = null, raspunsLa = null } = {}) {
    if (oprit) return { ok: false, motiv: 'Chat-ul s-a închis.', inchis: true }
    const id = Number(chatId)
    if (!(Number.isSafeInteger(id) && id > 0)) return { ok: false, motiv: 'Nicio conversație aleasă.' }
    if (st.docSuport === false) return { ok: false, motiv: 'Documentele nu sunt încă disponibile.' }
    const rd = refuzDirect(id)
    if (rd) return rd
    const cit0 = citatCerut(id, raspunsLa)                 // verificat întâi aici (refuzul se vede imediat) și din nou după verificarea conținutului
    if (cit0.eroare) return cit0.eroare
    const v = D.verificaDocument(fisier)               // prea mare / tip nepermis: spus ÎNAINTE de încărcare
    if (!v.ok) return v
    const c = await D.verificaContinut(fisier, v.extensie)
    if (!c.ok) return c
    if (oprit) return { ok: false, motiv: 'Chat-ul s-a închis.', inchis: true }
    // reluarea cu aceeași cheie: fișierul deja urcat răspunde „există” (merge mai departe), iar fn_chatdoc_trimite întoarce același mesaj
    const k = cheieData(clientId, c => st.documente.some(x => x.client_id === c))
    if (k.eroare) return k.eroare
    const cit = citatCerut(id, raspunsLa)
    if (cit.eroare) return cit.eroare
    const cid = k.cid || String(uuid()).toLowerCase()
    const el = { client_id: cid, chat_id: id, content: D.continutDocument(v.nume), creat_local: isoAcum(), stare: 'asteptare', faza: 'coada',
      incercari: 0, document: true, fisier, cale: `${id}/${cid}.${v.extensie}`, nume: v.nume, extensie: v.extensie, mime: v.mime,
      marime: v.marime, incarcat: false, progres: 0, motiv: null, anulat: false, trimitereIncercata: false, reply_to_id: cit.id }
    set({ documente: [...st.documente, el] })
    trimiteDocumente()
    return { ok: true, client_id: cid }
  }

  /**
   * Mesajul VOCAL (etapa 3): aceeași coadă și aceleași garanții ca documentele (cheie client_id păstrată la reluare, încărcare cu tipul
   * canonic, „există” la reîncărcare, rezultat necunoscut = reapel cu aceeași cheie, răspunsul la mesaj inclus), dar pe
   * fn_chatdoc_trimite_vocal (numele „Mesaj vocal.<ext>” îl pune serverul; durata intră în amprenta cererii). inregistrare =
   * { blob, durata_s, extensie, mime } (chatVocal.js). Fără etapa 3 aplicată: refuz, nimic urcat.
   */
  function trimiteVocal(chatId, inregistrare, { raspunsLa = null } = {}) {
    if (oprit) return { ok: false, motiv: 'Chat-ul s-a închis.', inchis: true }
    const id = Number(chatId)
    if (!(Number.isSafeInteger(id) && id > 0)) return { ok: false, motiv: 'Nicio conversație aleasă.' }
    if (st.et3 !== true) return { ok: false, motiv: 'Mesajele vocale nu sunt încă disponibile.' }
    const rd = refuzDirect(id)
    if (rd) return rd
    const v = V.verificaVocal(inregistrare)
    if (!v.ok) return v
    const cit = citatCerut(id, raspunsLa)
    if (cit.eroare) return cit.eroare
    const cid = String(uuid()).toLowerCase()
    const el = { client_id: cid, chat_id: id, content: V.continutVocal(v.durata_s), creat_local: isoAcum(), stare: 'asteptare', faza: 'coada',
      incercari: 0, document: true, vocal: true, durata_s: v.durata_s, fisier: inregistrare.blob, cale: `${id}/${cid}.${v.extensie}`,
      nume: `Mesaj vocal.${v.extensie}`, extensie: v.extensie, mime: v.mime, marime: v.marime, incarcat: false, progres: 0, motiv: null,
      anulat: false, trimitereIncercata: false, reply_to_id: cit.id }
    set({ documente: [...st.documente, el] })
    trimiteDocumente()
    return { ok: true, client_id: cid }
  }

  async function trimiteDocumente() {
    if (oprit) return
    if (docInCurs) { docIar = true; return }
    docInCurs = true
    let rez = 'gata'
    try {
      const incercate = new Set()
      for (;;) {
        if (oprit) return
        const urm = st.documente.find(x => x.stare === 'asteptare' && !docZbor.has(x.client_id) && !incercate.has(x.client_id))
        if (!urm) break
        incercate.add(urm.client_id)
        if ((await trimiteUnDocument(urm.client_id)) === 'opreste') { rez = 'opreste'; break }
      }
    } finally {
      docInCurs = false
      if (!oprit) { if (docIar) { docIar = false; trimiteDocumente() } else programeazaDoc(rez) }
    }
  }
  function programeazaDoc(rez) {
    if (timerDoc) { cT(timerDoc); timerDoc = null }
    if (oprit || !st.documente.some(x => x.stare === 'asteptare' && !docZbor.has(x.client_id))) { esecuriDoc = 0; return }
    timerDoc = sT(() => { timerDoc = null; trimiteDocumente() }, rez === 'opreste' ? L.pauzaReincercare(esecuriDoc++) : 2000)
  }

  // progresul se scrie doar la schimbarea procentului (nu la fiecare eveniment)
  function progresDocument(cid, p) {
    const el = docEl(cid)
    const v = Math.max(0, Math.min(1, Number(p) || 0))
    if (el && Math.floor(v * 100) !== Math.floor((el.progres || 0) * 100)) actualizeazaDocument(cid, { progres: v })
  }

  /** încărcarea fișierului cu XHR (supabase-js nu dă progres și nici anulare): { tip: ok | anulat | refuz | sesiune | necunoscut, motiv } */
  function incarcaDocument(el) {
    return new Promise(resolve => {
      let gata = false, xhr = null, timerPaza = null, ultimSemn = acum()
      const termina = rez => {
        if (gata) return
        gata = true
        if (timerPaza) cT(timerPaza)
        incarcari.delete(el.client_id)
        resolve(rez)
      }
      // anularea omului = „anulat”; oprirea motorului (ieșire din cont) = necunoscut (nimic nu se mai scrie oricum)
      incarcari.set(el.client_id, { anuleaza: motiv => { try { xhr?.abort() } catch { /* nimic */ } termina({ tip: motiv === 'oprit' ? 'necunoscut' : 'anulat' }) } })
      ;(async () => {
        let token = null
        try { const s = await client.auth.getSession(); token = s?.data?.session?.access_token || null } catch { token = null }
        if (gata) return
        if (!token) { termina({ tip: 'sesiune' }); return }
        const baza = String(mediu.urlServer || client.supabaseUrl || '').replace(/\/+$/, '')
        if (!baza) { termina({ tip: 'refuz', motiv: 'Adresa serverului lipsește.' }); return }
        try {
          xhr = xhrNou()
          // calea are doar cifre, uuid și extensie (verificate): nimic de codat
          xhr.open('POST', `${baza}/storage/v1/object/${D.BUCKET_DOCUMENTE}/${el.cale}`)
          xhr.setRequestHeader('authorization', `Bearer ${token}`)
          if (client.supabaseKey) xhr.setRequestHeader('apikey', client.supabaseKey)
          xhr.setRequestHeader('content-type', el.mime)
          xhr.setRequestHeader('x-upsert', 'false')
          xhr.setRequestHeader('cache-control', 'max-age=3600')
          if (xhr.upload) xhr.upload.onprogress = e => { ultimSemn = acum(); if (e?.lengthComputable && e.total > 0) progresDocument(el.client_id, e.loaded / e.total) }
          xhr.onload = () => {
            const t = D.clasificaIncarcare(xhr.status, xhr.responseText)
            if (t === 'ok' || t === 'exista') termina({ tip: 'ok' })
            else termina({ tip: t, motiv: t === 'refuz' ? D.textRefuzIncarcare(xhr.status, xhr.responseText) : null })
          }
          xhr.onerror = () => termina({ tip: 'necunoscut' })
          xhr.ontimeout = () => termina({ tip: 'necunoscut' })
          xhr.onabort = () => termina({ tip: 'necunoscut' })    // anularea omului a terminat deja cu „anulat”
          xhr.send(el.fisier)
          // legătură blocată (niciun semn 60 s): necunoscut, se reia
          const paza = () => {
            if (gata) return
            if (acum() - ultimSemn > 60000) { try { xhr.abort() } catch { /* nimic */ } termina({ tip: 'necunoscut' }); return }
            timerPaza = sT(paza, 10000)
          }
          timerPaza = sT(paza, 10000)
        } catch { termina({ tip: 'necunoscut' }) }
      })()
    })
  }

  async function trimiteUnDocument(cid) {
    docZbor.add(cid)
    try {
      if (oprit) return 'opreste'
      let el = docEl(cid)
      if (!el || el.stare !== 'asteptare') return 'sari'
      if (el.anulat) { await curataAnulat(cid); return 'ok' }
      if (nav?.onLine === false) return 'opreste'
      actualizeazaDocument(cid, x => ({ incercari: (x.incercari || 0) + 1, motiv: null }))
      if (!el.incarcat) {
        actualizeazaDocument(cid, { faza: 'incarcare', progres: 0 })
        const up = await incarcaDocument(el)
        if (oprit) return 'opreste'
        el = docEl(cid)
        if (!el) return 'sari'
        if (up.tip === 'anulat' || el.anulat) { await curataAnulat(cid); return 'ok' }
        if (up.tip === 'sesiune' || up.tip === 'necunoscut') { actualizeazaDocument(cid, { faza: 'coada' }); return 'opreste' }
        if (up.tip === 'refuz') {
          actualizeazaDocument(cid, { stare: 'esuat', faza: 'coada', progres: 0, motiv: up.motiv })
          verificaDocumente()                              // bucketul lipsă (migrarea neaplicată) → opțiunea devine „indisponibil”
          return 'ok'
        }
        actualizeazaDocument(cid, { incarcat: true, progres: 1 })
      }
      // cel mult o refacere: fără citat, după ce serverul a refuzat cheia străină a citatului (originalul dispărut)
      for (let pas = 0; ; pas++) {
        el = docEl(cid)
        if (!el) return 'sari'
        if (el.anulat) { await curataAnulat(cid); return 'ok' }
        // de aici mesajul poate pleca: anularea nu mai e posibilă până la un răspuns SIGUR al serverului pe această cheie (rpcNecunoscut).
        // O citire goală NU dovedește nimic (cererea anterioară poate fi încă în lucru și comite mai târziu): după un rezultat necunoscut
        // documentul se reconciliază doar prin reapelul cu ACEEAȘI cheie (L05). Concludente: succesul (același mesaj) și refuzurile funcției
        // de DUPĂ lacătul pe cale (D.refuzDupaLacat): RPC-ul ia lacătul înaintea căutării cheii, deci a așteptat orice cerere anterioară
        // ajunsă la server și i-a văzut rezultatul. Un refuz de dinaintea funcției nu stinge incertitudinea (mai jos).
        actualizeazaDocument(cid, { faza: 'trimitere', trimitereIncercata: true, rpcNecunoscut: true })
        // citatul se trimite doar când există (fără el, apelul e exact cel de până acum)
        // vocalul: funcția lui (numele îl pune serverul, durata intră în amprentă); documentul: apelul de până acum, neschimbat
        const argumente = el.vocal ? { p_chat_id: el.chat_id, p_cale: el.cale, p_durata_s: el.durata_s, p_client_id: el.client_id }
          : { p_chat_id: el.chat_id, p_cale: el.cale, p_nume: el.nume, p_client_id: el.client_id }
        if (el.reply_to_id != null) argumente.p_reply_to_id = el.reply_to_id
        const r = await cuTimp(client.rpc(el.vocal ? 'fn_chatdoc_trimite_vocal' : 'fn_chatdoc_trimite', argumente))
        if (oprit) return 'opreste'
        // 23503 pe citat: vine din INSERT-ul funcției, DUPĂ lacătul pe cale și după căutarea cheii (o cerere anterioară deja scrisă ar fi
        // întors același mesaj) → nimic scris, concludent: aceeași cheie, fără citat. O cerere veche încă pe drum, cu citat, găsește apoi
        // cheia cu altă amprentă (23505, nimic scris) sau același refuz: documentul nu se dublează
        if (pas === 0 && el.reply_to_id != null && R.eCitatRefuzat(r?.error)) {
          actualizeazaDocument(cid, { reply_to_id: null, citatPierdut: true, faza: 'coada', rpcNecunoscut: false })
          continue
        }
        const mid = Number(r?.data)
        if (r && !r.error && Number.isSafeInteger(mid) && mid > 0) {
          seteazaDocSuport(true)
          set({ docInfo: { ...st.docInfo, [mid]: { mesaj_id: mid, chat_id: el.chat_id, cale: el.cale, nume: el.nume, extensie: el.extensie, mime: el.mime, marime: el.marime,
            ...(el.vocal ? { vocal: true, durata_s: el.durata_s } : {}) } } })
          const rand = await citesteDupaCheie(el.client_id)      // rândul mesajului (ora serverului); lipsa lui = se aduce la sincronizare
          if (oprit) return 'opreste'
          confirmaDocument(cid, rand || null)
          return 'ok'
        }
        const lipsa = D.eLipsaDocumente(r?.error)
        if (lipsa) seteazaDocSuport(false)
        // funcția vocalelor lipsă (etapa 3 retrasă): refuz sigur de dinaintea funcției, doar vocalul (documentele rămân disponibile)
        const lipsaVocal = !!el.vocal && D.eLipsaVocal(r?.error)
        if (lipsaVocal && !el.rpcNecunoscut) {
          actualizeazaDocument(cid, { stare: 'esuat', faza: 'coada', rpcNecunoscut: false, progres: 0, motiv: 'Mesajele vocale nu sunt disponibile acum pe server.' })
          return 'ok'
        }
        const tip = lipsa ? 'refuz' : L.clasificaEroare(r?.error, r?.status)
        if (tip === 'sesiune' || tip === 'necunoscut') { actualizeazaDocument(cid, { faza: 'coada' }); return 'opreste' }
        if (tip === 'duplicat') {
          // fișierul e deja într-un mesaj: dacă e al meu (aceeași cale, unică), e trimis
          const g = await cautaDocDupaCale(el.cale)
          if (oprit) return 'opreste'
          if (g === undefined) { actualizeazaDocument(cid, { faza: 'coada' }); return 'opreste' }
          if (g) { await confirmaDocumentDinRand(cid, g); return 'ok' }
          // cheia mea e deja a unui mesaj pe altă cale (aceeași partajare din altă filă, altă conversație): documentul e trimis o dată
          const k = await citesteDupaCheie(el.client_id)
          if (oprit) return 'opreste'
          if (k === undefined) { actualizeazaDocument(cid, { faza: 'coada' }); return 'opreste' }
          if (k) { confirmaDocument(cid, k); return 'ok' }
        }
        // după o încercare anterioară cu rezultat necunoscut (el = starea dinaintea acestui apel), doar un refuz al funcției de DUPĂ lacăt
        // e concludent; un refuz de dinaintea ei (schema veche PGRST202, drept, cale) lasă incertitudinea: documentul rămâne „Se verifică…”
        // și se reapelează cu aceeași cheie (cu pauze), fără „eșuat” și fără posibilitatea de a-l scoate
        if (el.rpcNecunoscut && !D.refuzDupaLacat(r?.error)) { actualizeazaDocument(cid, { faza: 'coada' }); return 'opreste' }
        // refuz sigur: mesajul NU s-a scris. Fișierul urcat rămâne pe server (clienții nu șterg fișiere din bucket; curățarea = serverul);
        // „Reîncearcă” refolosește același fișier, doar CHAT_DOC_NEINCARCAT (fișierul nu e acolo) cere o încărcare nouă
        if (L.eColegInactiv(r?.error)) programeazaChats()
        const neincarcat = String(r?.error?.message || '').includes('CHAT_DOC_NEINCARCAT')
        actualizeazaDocument(cid, { stare: 'esuat', faza: 'coada', incarcat: neincarcat ? false : el.incarcat, rpcNecunoscut: false,
          progres: 0, motiv: D.textEroareDocument(r?.error) })
        return 'ok'
      }
    } finally { docZbor.delete(cid) }
  }

  /** documentul trimis (rândul din chat_documente, căutat după calea unică) sau null; undefined = căutarea n-a mers */
  async function cautaDocDupaCale(cale) {
    const r = await cuTimp(client.from('chat_documente').select(coloaneDoc()).eq('cale', cale).limit(1))
    if (oprit || !r || r.error) return undefined
    const d = (r.data || [])[0] || null
    return d && d.mesaj_id != null ? d : null
  }
  function confirmaDocument(cid, rand) {
    if (oprit) return
    scoateDocument(cid)
    if (rand) confirma(null, rand)
    else { programeazaChats(); sincronizeaza() }
  }
  async function confirmaDocumentDinRand(cid, d) {
    const mid = Number(d.mesaj_id)
    set({ docInfo: { ...st.docInfo, [mid]: d } })
    const r = await cuTimp(client.from('chat_messages').select(coloaneMesaj()).eq('id', mid).maybeSingle())
    if (oprit) return
    confirmaDocument(cid, r && !r.error ? r.data || null : null)
  }
  /** după anulare: elementul local dispare DOAR dacă niciun mesaj nu poate fi încă scris (nicio trimitere, sau ultima trimitere a primit
   *  un refuz sigur pe aceeași cheie). După un rezultat necunoscut anularea nu se confirmă: documentul rămâne în coadă și se reconciliază
   *  prin reapel cu aceeași cheie. Fișierul deja urcat rămâne pe server, necitibil pentru ceilalți (clienții nu șterg fișiere) */
  async function curataAnulat(cid) {
    const el = docEl(cid)
    if (!el) return
    if (el.rpcNecunoscut) { actualizeazaDocument(cid, { anulat: false }); return }
    scoateDocument(cid)
  }
  /** anularea omului: în așteptare / în încărcare / eșuat; NU în timpul trimiterii mesajului și NU după o trimitere cu rezultat necunoscut
   *  (mesajul poate fi scris chiar acum: se așteaptă răspunsul sigur pe aceeași cheie) */
  async function anuleazaDocument(cid) {
    if (oprit) return
    const el = docEl(cid)
    if (!el || el.faza === 'trimitere' || el.rpcNecunoscut) return
    actualizeazaDocument(cid, { anulat: true })
    const inc = incarcari.get(cid)
    if (inc) { inc.anuleaza('om'); return }                 // trimiteUnDocument curăță după încărcarea oprită
    if (docZbor.has(cid)) return                             // între pași: trimiteUnDocument vede „anulat” înaintea trimiterii
    docZbor.add(cid)
    try { await curataAnulat(cid) } finally { docZbor.delete(cid) }
  }

  // ─── retragerea unui element (DOAR expirarea unei expedieri „Partajare”, chatPartajare.js; trimiterile obișnuite nu o folosesc) ───
  // Scoate elementul din motor numai dacă nicio cerere de MESAJ n-a plecat pentru el și nu mai poate pleca. Răspuns:
  // 'retras' (scos; nimic scris pe server și nimic nu-l mai trimite) | 'in_zbor' (o cerere e pe drum chiar acum) | 'necunoscut' (o cerere
  // anterioară are rezultat neștiut, sau serverul nu s-a putut întreba: elementul rămâne și se lămurește prin reluarea cu aceeași cheie)
  // | 'iesit' (mesajul cu cheia asta e pe server) | 'refuzat' (refuz sigur / fără cheie: e în conversație, decide omul).
  // Textul stă în coada comună a filelor (localStorage): se retrage sub lacătul cozii (aceleași reguli ca golirea), ca nicio filă să nu-l
  // trimită între citire și ștergere. Un element pe care motorul nu-l mai are se caută pe server după cheie.
  async function dupaCheie(cid) {
    const g = await citesteDupaCheie(cid)
    if (oprit || g === undefined) return 'necunoscut'
    return g ? 'iesit' : 'retras'
  }
  async function retrageText(cid) {
    const x = L.citesteCoada(stocare, userId).find(e => e.client_id === cid)
    if (!x) return dupaCheie(cid)
    if (x.stare === 'esuat' || x.stare === 'necunoscut') return 'refuzat'
    if (x.incercari > 0) return 'necunoscut'                   // încercarea se notează ÎNAINTEA cererii: poate a plecat
    modificaElement(cid, e => (e.stare === 'asteptare' && !(e.incercari > 0) ? null : e))
    return L.citesteCoada(stocare, userId).some(e => e.client_id === cid) ? 'necunoscut' : 'retras'
  }
  async function retrage(clientId, fel) {
    if (oprit) return 'necunoscut'
    const cid = String(clientId ?? '').toLowerCase()
    if (!UUID_CHEIE.test(cid)) return 'necunoscut'
    if (fel === 'text') {
      const r = await cuLacat(() => retrageText(cid))
      return r === 'ocupat' ? 'in_zbor' : r === 'opreste' ? 'necunoscut' : r
    }
    if (fel === 'poza') {
      const img = st.imagini.find(x => x.client_id === cid)
      if (!img) return dupaCheie(cid)
      if (inZbor.has(cid)) return 'in_zbor'
      if (img.stare === 'esuat') return 'refuzat'
      if (img.mesajIncercat) return 'necunoscut'
      urlObiect.elibereaza(img.previzualizare)
      set({ imagini: st.imagini.filter(x => x.client_id !== cid) })
      // fișierul poate fi deja urcat (fără mesaj): curățarea de pe drumul existent (fără drept de ștergere rămâne pe server)
      if (img.incarcat || img.incercari > 0) stergeFisier(img.cale).then(ok => { if (!ok) console.warn('chat: fișierul pozei retrase nu s-a putut șterge de pe server') }, () => {})
      return 'retras'
    }
    if (fel === 'document') {
      const d = docEl(cid)
      if (!d) return dupaCheie(cid)
      if (docZbor.has(cid)) return 'in_zbor'
      if (d.stare === 'esuat') return 'refuzat'
      if (d.rpcNecunoscut) return 'necunoscut'
      scoateDocument(cid)                                       // fișierul urcat rămâne pe server (clienții nu șterg; curățarea = serverul)
      return 'retras'
    }
    return 'necunoscut'
  }

  /** legătură semnată SCURTĂ (2 min), cerută la apăsare; descarca = cu numele original (Content-Disposition: attachment) */
  async function linkDocument(cale, nume, { descarca = true } = {}) {
    if (oprit) return { ok: false, motiv: 'Chat-ul s-a închis.' }
    const r = await cuTimpPromisiune(client.storage.from(D.BUCKET_DOCUMENTE).createSignedUrl(cale, 120))
    if (oprit) return { ok: false, motiv: 'Chat-ul s-a închis.' }
    if (r?.error || !r?.data?.signedUrl) return { ok: false, motiv: `Documentul nu s-a putut deschide${r?.error ? `: ${L.textEroare(r.error)}` : '.'}` }
    if (!descarca) return { ok: true, url: r.data.signedUrl }
    // numele se pune aici, codificat O dată: opțiunea `download` a bibliotecii (storage-js 2.105) îl codifică de două ori și fișierul cu
    // diacritice s-ar salva „Prob%C4%83.pdf” (probat pe Storage real 25.12.2026)
    const url = r.data.signedUrl
    return { ok: true, url: `${url}${url.includes('?') ? '&' : '?'}download=${encodeURIComponent(nume || '')}` }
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
    // „fără sunet”: cu etapa 3 aplicată, o mențiune trece (ca notificarea push, fn_chat_push_destinatar); înainte de ea, nimic nu trece
    const treceSunet = st.et3 === true && chat?.muted === true && !!m.content?.includes('@')
    const ok = L.trebuieNotificat({ mesaj: m, chat, uid: userId, conversatieVizibila: st.vizibil && docVizibil(), chatDeschisId: st.conv.chatId, fereastraActiva: areFocus(), mentionat: treceSunet })
    if (!ok) return
    const nume = await numeUtilizator(m.sender_id)
    if (oprit) return
    // mesajul te menționează: „<prenume> te-a menționat în <chat>” (numele meu citit o dată; fără el, notificarea obișnuită)
    const eu = m.content && m.content.includes('@') ? await asiguraNumeMeu() : null
    let mentiune = !!eu && M.mentioneaza(m.content, userId, [{ user_id: userId, nume: eu }])
    if (mentiune) mentiune = M.mentioneaza(m.content, userId, (await numePeConversatii([chat.id]))?.get(chat.id))
    if (oprit) return
    if (chat.muted === true && !(treceSunet && mentiune)) return
    emite({ tip: 'notificare', chatId: chat.id, mesajId: m.id, titlu: `${chat.avatar_emoji || '💬'} ${chat.name}`, mentiune,
      corp: (mentiune ? `${M.prenume(profilNume.get(m.sender_id) || nume)} te-a menționat${chat.direct ? '' : ` în ${chat.name}`}\n${m.content}`
        : `${nume}: ${m.content || (m.imagine_path ? '🖼️ a trimis o poză' : '')}`).slice(0, 200) })
  }
  function laMesajNou(m) {
    if (oprit || !m || m.id == null) return
    if (m.sender_id === userId && m.client_id) {
      if (L.citesteCoada(stocare, userId).some(x => x.client_id === m.client_id)) modificaElement(m.client_id, () => null)
      if (st.imagini.some(x => x.client_id === m.client_id) && !inZbor.has(m.client_id)) confirmaImagine(m.client_id, null)
      // documentul trimis de altă filă / confirmare pierdută: rândul a ajuns, elementul local pleacă (nu și cât e în zbor aici)
      if (st.documente.some(x => x.client_id === m.client_id) && !docZbor.has(m.client_id)) scoateDocument(m.client_id)
    }
    if (st.conv.chatId != null && Number(m.chat_id) === st.conv.chatId && !m.deleted) {
      set({ conv: { ...st.conv, mesaje: faraStersi(L.combinaMesaje(st.conv.mesaje, [m])) } })
      if (m.imagine_path) asiguraUrlImagini([m.imagine_path])
      asiguraDocumente([m])
      asiguraCitate()
      poateMarcaCitit()
    }
    programeazaChats()
    if (!m.deleted) decideNotificare(m)
  }
  function laMesajModificat(m) {
    if (oprit || !m || m.id == null) return
    if (st.conv.chatId != null && Number(m.chat_id) === st.conv.chatId) {
      // citatele se citesc LIVE: originalul editat / șters se actualizează și când nu e printre mesajele încărcate (un original șters
      // iese din listă: rândul lui rămâne printre citate, ca răspunsurile să arate „Mesaj șters”)
      // Evenimentul e mai nou decât orice citire a originalului pornită înaintea lui: marcajul nou face ca răspunsul ei să nu-l mai
      // suprascrie (asiguraCitate); de aceea rândul se scrie printre citate și când originalul e doar citat (încă necitit)
      const k = String(m.id)
      atingeCitat(k)
      noteazaStersi([m])
      const citat = st.conv.mesaje.some(x => x.reply_to_id != null && String(x.reply_to_id) === k)
        || [...st.coada, ...st.imagini, ...st.documente].some(x => x.reply_to_id != null && String(x.reply_to_id) === k)
      const acum = st.citate[k]
      // ștergerea e definitivă pentru ecran: un eveniment mai vechi, livrat după ea, nu o anulează
      const nou = acum && acum.deleted === true && m.deleted !== true ? acum : { ...(acum || {}), ...m }
      const citate = Object.prototype.hasOwnProperty.call(st.citate, k) || m.deleted === true || citat
        ? { citate: { ...st.citate, [k]: nou } } : {}
      set({ conv: { ...st.conv, mesaje: faraStersi(L.combinaMesaje(st.conv.mesaje, [m])) }, ...citate })
      asiguraCitate()
    }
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
  const laRevenire = () => { if (oprit) return; set({ online: nav?.onLine !== false }); esecuriLaRand = 0; esecuriDoc = 0; golesteCoada(); sincronizeaza(); poateMarcaCitit() }
  const laOffline = () => set({ online: false })
  const laVizibilitate = () => { if (docVizibil()) laRevenire() }
  const laStocare = e => {
    if (oprit) return
    if (!e || e.key == null || String(e.key).startsWith(L.cheieCoada(userId))) { recitesteCoada(); programeazaReincercare('gata') }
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
        if (ev === 'SIGNED_OUT') { opreste(); L.curataChatLocal(stocare); st = { ...st, coada: [], imagini: [], documente: [], docInfo: {} } }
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
    verificaDocumente()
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
    for (const t of [timerChats, timerReincercare, timerDoc]) if (t) cT(t)
    if (timerUrl) cI(timerUrl)
    for (const x of st.imagini) urlObiect.elibereaza(x.previzualizare)
    for (const c of [...incarcari.values()]) { try { c.anuleaza('oprit') } catch { /* nimic */ } }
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
    porneste, opreste, esteOprit: () => oprit,
    incarcaChats: loadChats, deschideConversatie, incarcaMaiVechi, incarcaPanaLa, sincronizeaza, reincarcaMembri,
    trimiteText, trimiteImagine, reincearca, renunta, golesteCoada,
    trimiteDocument, anuleazaDocument, linkDocument, verificaDocumente, reincarcaDocumente, retrage, reincarcaCitate,
    seteazaVizibil, poateMarcaCitit, asiguraUrlImagini, reinnoiesteUrl,
    ciorna, scrieCiorna, creeazaChat,
    incarcaDirecte, deschideDirect, colegi, seteazaFaraSunet, trimiteVocal,
    // doar pentru teste / diagnostic
    _intern: { tabId, laMesajNou, laMesajModificat, laStareCanal, laRevenire, laStocare, asiguraDocumente, asiguraCitate },
  }
}
