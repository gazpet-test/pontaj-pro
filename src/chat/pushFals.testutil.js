// Mediu Web Push FALS pentru teste (date inventate): browserul (Notification, service worker, PushManager, abonamente, localStorage) și
// partea de server a livrării A văzută de client (funcția edge chat-push: config / proba; RPC-urile și tabelele chat_push_*), cu RLS pe cont.
// Fiecare cerere spre server se notează în `jurnal`, ca testele să poată dovedi că o pagină fără notificări pornite NU cere nimic.
import { stocareMemorie } from './chatMotor.js'

export const CHEIE_A = 'B' + 'A'.repeat(86)                 // cheie publică VAPID inventată (87 de caractere base64url)
export const CHEIE_B = 'B' + 'Q'.repeat(86)
export const UA = {
  edge: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36 Edg/131.0',
  android: 'Mozilla/5.0 (Linux; Android 14; SM-A546B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36',
  iphone: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1',
  iphoneVechi: 'Mozilla/5.0 (iPhone; CPU iPhone OS 16_3 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/16.3 Mobile/15E148 Safari/604.1',
}
const b64 = s => { const b = String(s).replace(/-/g, '+').replace(/_/g, '/'); return Uint8Array.from(atob(b + '='.repeat((4 - (b.length % 4)) % 4)), c => c.charCodeAt(0)) }

/** browserul: { m (mediul pentru chatPush.js), abonamente (create / anulate), permisiune, cereriPermisiune, mesajeSw(...) } */
export function browserFals({ ua = UA.edge, permisiune = 'default', raspunsPermisiune = 'granted', instalata = false, faraPush = false, faraSw = false, stocare = stocareMemorie() } = {}) {
  const b = { permisiune, cereriPermisiune: 0, abonamente: [], ordine: [], ascultatori: new Set(), insigne: [], abonareEsueaza: false }
  let nr = 0
  const faAbonament = cheie => {
    const ab = {
      endpoint: `https://fcm.googleapis.com/fcm/send/test-${++nr}`, anulat: false, cheie,
      options: { applicationServerKey: b64(cheie).buffer },
      toJSON() { return { endpoint: this.endpoint, keys: { p256dh: 'P'.repeat(87), auth: 'a'.repeat(22) } } },
      unsubscribe: async () => { ab.anulat = true; b.ordine.push('anulare'); if (b.curent === ab) b.curent = null; return true },
    }
    b.abonamente.push(ab)
    return ab
  }
  b.curent = null
  b.puneAbonament = cheie => { b.curent = faAbonament(cheie); return b.curent }
  const reg = {
    pushManager: {
      getSubscription: async () => b.curent,
      subscribe: async ({ applicationServerKey }) => {
        b.ordine.push('abonare')
        if (b.abonareEsueaza) throw new Error('AbortError: push service error')
        if (b.permisiune !== 'granted') throw new Error('NotAllowedError')
        let s = ''; for (const x of applicationServerKey) s += String.fromCharCode(x)
        b.curent = faAbonament(btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''))
        return b.curent
      },
    },
  }
  function Notif(titlu, o) { (b.notificariPagina ||= []).push({ titlu, ...o }); this.close = () => {} }
  Object.defineProperty(Notif, 'permission', { get: () => b.permisiune })
  Notif.requestPermission = async () => { b.cereriPermisiune++; b.ordine.push('permisiune'); if (b.permisiune === 'default') b.permisiune = raspunsPermisiune; return b.permisiune }
  const nav = {
    userAgent: ua, maxTouchPoints: /iPhone|Android/.test(ua) ? 5 : 0, standalone: instalata && /iPhone/.test(ua) ? true : undefined,
    serviceWorker: faraSw ? undefined : {
      ready: Promise.resolve(reg),
      addEventListener: (t, f) => { if (t === 'message') b.ascultatori.add(f) },
      removeEventListener: (t, f) => { if (t === 'message') b.ascultatori.delete(f) },
      startMessages() {},
    },
    setAppBadge: async n => { b.insigne.push(n) },
    clearAppBadge: async () => { b.insigne.push(0) },
  }
  const faWin = () => {
    const asc = new Set()
    const w = { matchMedia: q => ({ matches: instalata && q === '(display-mode: standalone)' }),
      addEventListener: (t, f) => { if (t === 'storage') asc.add(f) }, removeEventListener: (t, f) => { if (t === 'storage') asc.delete(f) } }
    w.emiteStorage = key => { for (const f of [...asc]) f({ key }) }
    if (!faraPush) w.PushManager = function PushManager() {}
    return w
  }
  const win = faWin()
  b.m = { nav, win, Notif, stocare }
  /** a doua filă a aceluiași browser: aceeași stocare, același service worker / abonament, același lacăt; alt navigator (altă „epocă”) */
  // stocarea e aceeași (localStorage comun), dar obiectul e altul: ca în browser, fiecare filă are memoria ei (modulul încărcat separat)
  const vedere = st => ({ getItem: k => st.getItem(k), setItem: (k, v) => st.setItem(k, v), removeItem: k => st.removeItem(k), get length() { return st.length }, key: i => st.key(i) })
  b.fila2 = () => ({ nav: { ...nav }, win: faWin(), Notif, stocare: vedere(stocare) })
  /** Web Locks fals cu excludere REALĂ (o cerere așteaptă eliberarea celei de dinainte), comun filelor */
  b.cuLacatReal = () => {
    let coada = Promise.resolve()
    b.lacat = { tinut: 0, maxTinut: 0 }
    nav.locks = { request: (nume, f) => {
      const p = coada.then(async () => { b.lacat.tinut++; b.lacat.maxTinut = Math.max(b.lacat.maxTinut, b.lacat.tinut); try { return await f() } finally { b.lacat.tinut-- } })
      coada = p.catch(() => {})
      return p
    } }
  }
  /** mesaj de la service worker spre pagină; întoarce răspunsul pe port (sau null) */
  b.mesajSw = async data => {
    let raspuns = null
    const port = { postMessage: d => { raspuns = d } }
    for (const f of [...b.ascultatori]) f({ data, ports: [port] })
    await Promise.resolve()
    return raspuns
  }
  return b
}

const raspunsEdge = (status, corp) => ({ data: null, error: { name: 'FunctionsHttpError', context: new Response(JSON.stringify(corp), { status, headers: { 'content-type': 'application/json' } }) } })

/** serverul livrării A, așa cum îl vede clientul. aplicat=false → edge nepublicat (404) și RPC / tabele lipsă (PGRST202 / PGRST205) */
export function serverPushFals({ aplicat = true, cheie = CHEIE_A } = {}) {
  const s = { aplicat, cheie, abonamente: [], setari: new Map(), jurnal: [], idAb: 0, offline: false, agatat: false, raspunsProba: null, eroareAboneaza: null }
  const lipsa = (cod, status) => ({ data: null, error: { code: cod, message: 'lipsește din schema cache' }, status })
  const retea = () => ({ data: null, error: { message: 'TypeError: Failed to fetch', code: '' }, status: 0 })
  s.decoreaza = (client, uid) => {
    const fromVechi = client.from?.bind(client), rpcVechi = client.rpc?.bind(client)
    client.functions = {
      invoke: async (nume, { body }) => {
        s.jurnal.push({ tip: 'edge', nume, actiune: body?.actiune, uid })
        if (s.offline) return { data: null, error: { name: 'FunctionsFetchError', context: new TypeError('Failed to fetch') } }
        if (!s.aplicat || nume !== 'chat-push') return raspunsEdge(404, { code: 'NOT_FOUND', message: 'Requested function was not found' })
        if (body.actiune === 'config') return s.cheie ? { data: { ok: true, cheie_publica: s.cheie }, error: null } : raspunsEdge(503, { ok: false, eroare: 'CHAT_PUSH_NECONFIGURAT' })
        if (body.actiune === 'proba') {
          if (s.probaAgatata) await s.probaAgatata   // proba rămasă în așteptare (rețea blocată)
          if (s.raspunsProba) { const r = s.raspunsProba; s.raspunsProba = null; return raspunsEdge(r.status, r.corp) }
          const ab = s.abonamente.find(a => a.endpoint === body.endpoint && a.user_id === uid)
          if (!ab) return raspunsEdge(404, { ok: false, eroare: 'ABONAMENT_LIPSA' })
          if (ab.cheie_vapid !== s.cheie) return raspunsEdge(409, { ok: false, eroare: 'CHEIE_SCHIMBATA' })
          return { data: { ok: true, rezultat: 'trimis', cod: 201 }, error: null }
        }
        return raspunsEdge(400, { ok: false, eroare: 'CERERE_INVALIDA' })
      },
    }
    client.rpc = (fn, args) => {
      if (!fn.startsWith('fn_chat_push_')) return rpcVechi(fn, args)
      const q = {
        abortSignal: () => q,
        then: (res, rej) => (async () => {
          s.jurnal.push({ tip: 'rpc', fn, args, uid })
          if (s.offline) return retea()
          if (!s.aplicat) return lipsa('PGRST202', 404)
          if (fn === 'fn_chat_push_aboneaza') {
            if (s.aboneazaAgatat) await s.aboneazaAgatat   // înregistrarea rămasă în așteptare (ajunge târziu la server)
            if (s.eroareAboneaza) { const e = s.eroareAboneaza; s.eroareAboneaza = null; return { data: null, error: e, status: 400 } }
            const vechi = s.abonamente.find(a => a.endpoint === args.p_endpoint)
            if (vechi && vechi.user_id !== uid) s.abonamente.splice(s.abonamente.indexOf(vechi), 1)
            const al = s.abonamente.find(a => a.endpoint === args.p_endpoint && a.user_id === uid)
            if (al) { al.cheie_vapid = args.p_cheie; return { data: al.id, error: null, status: 200 } }
            const r = { id: ++s.idAb, user_id: uid, endpoint: args.p_endpoint, cheie_vapid: args.p_cheie }
            s.abonamente.push(r)
            return { data: r.id, error: null, status: 200 }
          }
          if (fn === 'fn_chat_push_setari') { s.setari.set(uid, args.p_arata_text === true); return { data: args.p_arata_text === true, error: null, status: 200 } }
          return lipsa('PGRST202', 404)
        })().then(res, rej),
      }
      return q
    }
    client.from = tabel => {
      if (!tabel.startsWith('chat_push_')) return fromVechi(tabel)
      const f = { op: 'select', eq: [] }
      let semnal = null
      const q = {
        select: () => q, delete: () => { f.op = 'delete'; return q }, eq: (c, v) => { f.eq.push([c, v]); return q },
        maybeSingle: () => q, abortSignal: sg => { semnal = sg; return q },
        then: (res, rej) => (async () => {
          s.jurnal.push({ tip: 'tabel', tabel, op: f.op, eq: f.eq, uid })
          if (s.agatat) await new Promise((ok, nu) => { semnal?.addEventListener?.('abort', () => nu(new Error('AbortError'))) })
          if (s.offline) return retea()
          if (!s.aplicat) return lipsa('PGRST205', 404)
          const potriveste = r => r.user_id === uid && f.eq.every(([c, v]) => String(r[c]) === String(v))
          if (tabel === 'chat_push_abonamente') {
            if (f.op === 'delete') { s.abonamente = s.abonamente.filter(r => !potriveste(r)); return { data: null, error: null, status: 204 } }
            const r = s.abonamente.find(potriveste)
            return { data: r ? { id: r.id, cheie_vapid: r.cheie_vapid } : null, error: null, status: 200 }
          }
          if (tabel === 'chat_push_setari') return { data: s.setari.has(uid) ? { arata_text: s.setari.get(uid) } : null, error: null, status: 200 }
          return lipsa('PGRST205', 404)
        })().then(res, rej),
      }
      return q
    }
    return client
  }
  return s
}

/** client minim (doar partea de push) pentru testele fără ecran */
export const clientPush = (s, uid) => s.decoreaza({}, uid)
