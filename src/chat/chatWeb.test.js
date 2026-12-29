// Chat Web Gazpet (PR 2): adresa proprie (chatHost), sesiunea comună (chatSesiune), tema, ruta din Vite, rewrite-urile din vercel.json,
// manifestul și iconițele aplicației, chat.html. Fără rețea, date inventate.
import { describe, it, expect, vi } from 'vitest'
vi.mock('../lib/supabase.js', () => ({ supabase: {} }))
import { readFileSync, existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { esteHostChat, tintaRadacinaHostChat, tintaErpDeLaHostChat, tintaChatDeLaErp, legaturaChat, legaturaErp, HOST_CHAT, CALE_CHAT } from './chatHost.js'
import { laEvenimentAuthChat, confirmaIesireChat, numaraNetrimiseChat } from './chatSesiune.js'
import { temaInitiala, CHEIE_TEMA } from './chatTema.jsx'
import { titluFila, idDinRuta } from './ChatWebPagina.jsx'
import { platformaInstalare, PASI_INSTALARE, bandaAmanata, amanaBanda, CHEIE_AMANARE, browserInAplicatie, situatieInstalare, adresaChat } from './chatInstalare.jsx'
import { esteRutaChat } from '../../vite.config.js'
import { stocareMemorie } from './chatMotor.js'
import { scrieElement, cheieCiorne } from './chatLogica.js'
import { ORIGINE_ERP } from '../redari/domeniuPublic.js'
import { U1, U2 } from './chatFals.testutil.js'

const rad = p => resolve(process.cwd(), p)
const loc = (hostname, pathname = '/', search = '', hash = '') => ({ hostname, pathname, search, hash })
const H = 'chat.exemplu.test'

describe('adresa proprie a chat-ului (chatHost.js)', () => {
  const ERP = new URL(ORIGINE_ERP).hostname
  it('adresa aleasă e chat.gazpet.ro; pe alt host (previzualizare, local) nimic nu se redirecționează', () => {
    expect(HOST_CHAT).toBe('chat.gazpet.ro')
    expect(CALE_CHAT).toBe('/chat/')
    expect(legaturaChat(loc(ERP, '/hr', '?t=1'))).toBe('https://chat.gazpet.ro/chat/')
    expect(legaturaChat(loc(ERP), '')).toBe('/chat/')
    expect(legaturaChat(null)).toBe('/chat/')
    for (const h of ['pontaj-abc-proiect.vercel.app', 'localhost']) for (const c of ['/', '/hr', '/chat/', '/chat/c/4']) {
      expect(tintaRadacinaHostChat(loc(h, c))).toBeNull()
      expect(tintaErpDeLaHostChat(loc(h, c))).toBeNull()
      expect(tintaChatDeLaErp(loc(h, c))).toBeNull()
      expect(legaturaErp(loc(h, c))).toBe('/')
      expect(legaturaChat(loc(h, c))).toBe('/chat/')
    }
  })
  it('chat-ul deschis pe domeniul ERP → aceeași conversație pe adresa proprie; fără adresă aleasă rămâne pe loc', () => {
    expect(tintaChatDeLaErp(loc(ERP, '/chat/c/4', '?a=1', '#x'))).toBe('https://chat.gazpet.ro/chat/c/4?a=1#x')
    for (const c of ['/chat', '/chat/', '/chat.html']) expect(tintaChatDeLaErp(loc(ERP, c))).toBe('https://chat.gazpet.ro/chat/')
    expect(tintaChatDeLaErp(loc(ERP, '/chat/'), '')).toBeNull()
    expect(tintaChatDeLaErp(null)).toBeNull()
  })
  it('căile ERP-ului pe adresa chat-ului → domeniul principal; căile chat-ului rămân; fără buclă între cele două', () => {
    expect(tintaErpDeLaHostChat(loc(HOST_CHAT, '/hr', '?t=2', '#y'))).toBe(`${ORIGINE_ERP}/hr?t=2#y`)
    expect(tintaErpDeLaHostChat(loc(HOST_CHAT, '/chatarie'))).toBe(`${ORIGINE_ERP}/chatarie`)
    for (const c of ['/', '/chat', '/chat.html', '/chat/', '/chat/c/4']) {
      expect(tintaErpDeLaHostChat(loc(HOST_CHAT, c))).toBeNull()
      expect(tintaChatDeLaErp(loc(HOST_CHAT, c))).toBeNull()
    }
    expect(tintaErpDeLaHostChat(loc(ERP, '/hr'))).toBeNull()
  })
  it('cu adresa aleasă: „/” (cu query / fragment) → /chat/; restul căilor nu se ating; alt host nu e afectat', () => {
    expect(tintaRadacinaHostChat(loc(H, '/'), H)).toBe('/chat/')
    expect(tintaRadacinaHostChat(loc(H, '/', '?a=1', '#x'), H)).toBe('/chat/?a=1#x')
    expect(tintaRadacinaHostChat(loc(H.toUpperCase() + '.', '/'), H)).toBe('/chat/')
    expect(tintaRadacinaHostChat(loc(H, '/chat/'), H)).toBeNull()
    expect(tintaRadacinaHostChat(loc(H, '/hr'), H)).toBeNull()
    expect(tintaRadacinaHostChat(loc('erp.exemplu.test', '/'), H)).toBeNull()
    expect(tintaRadacinaHostChat(null, H)).toBeNull()
  })
  it('legăturile: din ERP spre chat pe adresa proprie; din chat spre ERP pe domeniul principal', () => {
    expect(legaturaChat(loc(ERP), H)).toBe(`https://${H}/chat/`)
    expect(legaturaErp(loc(H, '/chat/'), H)).toBe(`${ORIGINE_ERP}/`)
    expect(legaturaErp(loc('erp.exemplu.test', '/chat/'), H)).toBe('/')
  })
  it('main.jsx folosește garda înainte să pornească ERP-ul', () => {
    const m = readFileSync(rad('src/main.jsx'), 'utf8')
    expect(m).toContain("import { tintaRadacinaHostChat, tintaErpDeLaHostChat } from './chat/chatHost.js'")
    expect(m).toContain('const tintaErp = tintaRedirectHostPublic(window.location) || tintaRecuperareHostChat || tintaHostChat')
    // codul portalului / tokenul semnăturii: ținta se ia înainte de curățarea adresei, altfel s-ar pierde la mutare
    const t = m.indexOf('const tintaHostChat = tintaRadacinaHostChat(window.location) || tintaErpDeLaHostChat(window.location)')
    expect(t).toBeGreaterThan(0)
    expect(t).toBeLessThan(m.indexOf('\npreiaCodDinAdresa('))
    expect(t).toBeLessThan(m.indexOf('\npreiaTokenSemnatura('))
    expect(tintaErpDeLaHostChat(loc(HOST_CHAT, '/portal', '', '#cod=abc'))).toBe(`${ORIGINE_ERP}/portal#cod=abc`)
    expect(tintaErpDeLaHostChat(loc(HOST_CHAT, '/s', '', '#tok'))).toBe(`${ORIGINE_ERP}/s#tok`)
    const c = readFileSync(rad('src/chat/chatMain.jsx'), 'utf8')
    expect(c.indexOf('tintaChatDeLaErp(window.location)')).toBeGreaterThan(0)
    expect(c.indexOf('tintaChatDeLaErp(window.location)')).toBeLessThan(c.indexOf('ReactDOM.createRoot'))
    expect(m.indexOf('const tintaErp')).toBeLessThan(m.indexOf('ReactDOM.createRoot'))
  })
})

describe('sesiunea comună ERP / Chat Web (chatSesiune.js)', () => {
  const el = (cid, extra) => ({ client_id: cid, chat_id: 11, content: 'netrimis', stare: 'asteptare', creat_local: '2026-12-20T08:00:00Z', ...extra })
  const C1 = '00000000-0000-4000-8000-00000000000a', C2 = '00000000-0000-4000-8000-00000000000b'
  it('SIGNED_OUT golește coada și ciornele tuturor; intrarea unui cont păstrează doar ale lui; fără sesiune nu se atinge nimic', () => {
    const s = stocareMemorie()
    scrieElement(s, U1, el(C1)); scrieElement(s, U2, el(C2)); s.setItem(cheieCiorne(U1), '{"11":"ciornă"}'); s.setItem('alta_cheie', 'x')
    laEvenimentAuthChat('INITIAL_SESSION', null, s)
    expect(numaraNetrimiseChat(U1, s)).toBe(1)
    laEvenimentAuthChat('SIGNED_IN', { user: { id: U1 } }, s)
    expect(numaraNetrimiseChat(U1, s)).toBe(1)
    expect(numaraNetrimiseChat(U2, s)).toBe(0)
    laEvenimentAuthChat('SIGNED_OUT', null, s)
    expect(numaraNetrimiseChat(U1, s)).toBe(0)
    expect(s.getItem(cheieCiorne(U1))).toBeNull()
    expect(s.getItem('alta_cheie')).toBe('x')
  })
  it('ieșirea cu mesaje netrimise cere confirmare (refuz = rămâi); fără netrimise iese direct; stocare stricată nu blochează', () => {
    const s = stocareMemorie()
    const intrebari = []
    expect(confirmaIesireChat(U1, t => { intrebari.push(t); return false }, s)).toBe(true)
    expect(intrebari).toHaveLength(0)
    scrieElement(s, U1, el(C1)); scrieElement(s, U1, el(C2))
    expect(confirmaIesireChat(U1, t => { intrebari.push(t); return false }, s)).toBe(false)
    expect(intrebari[0]).toContain('2 mesaje netrimise')
    expect(confirmaIesireChat(U1, () => true, s)).toBe(true)
    const stricata = { get length() { throw new Error('refuz') }, key() { throw new Error('refuz') } }
    expect(confirmaIesireChat(U1, () => false, stricata)).toBe(true)
  })
  it('App.jsx folosește aceeași regulă (o singură sursă)', () => {
    const a = readFileSync(rad('src/App.jsx'), 'utf8')
    expect(a).toContain("import { laEvenimentAuthChat, confirmaIesireChat } from './chat/chatSesiune.js'")
    expect(a).toContain('laEvenimentAuthChat(ev, session)')
    expect(a).toContain('if (!confirmaIesireChat(session?.user?.id)) return')
    const p = readFileSync(rad('src/chat/ChatWebApp.jsx'), 'utf8')
    expect(p).toContain('laEvenimentAuthChat(ev, s)')
    expect(p).toContain('if (!confirmaIesireChat(uid, undefined, undefined, partajari)) return undefined')
  })
})

describe('pagina: titlu, rută, temă, instalare', () => {
  it('titlul filei arată necititele', () => {
    expect(titluFila(0)).toBe('Chat Web Gazpet')
    expect(titluFila(3)).toBe('(3) Chat Web Gazpet')
    expect(titluFila(250)).toBe('(99+) Chat Web Gazpet')
  })
  it('id-ul din /c/<id>: doar întreg pozitiv', () => {
    expect(idDinRuta('12')).toBe(12)
    for (const v of ['0', '-1', '1.5', 'abc', '', null, '12abc', '9'.repeat(20)]) expect(idDinRuta(v), String(v)).toBeNull()
  })
  it('tema: alegerea omului, altfel a sistemului; valoare stricată = a sistemului', () => {
    const s = stocareMemorie()
    expect(temaInitiala(s, true)).toBe('inchisa')
    expect(temaInitiala(s, false)).toBe('deschisa')
    s.setItem(CHEIE_TEMA, 'deschisa'); expect(temaInitiala(s, true)).toBe('deschisa')
    s.setItem(CHEIE_TEMA, 'mov'); expect(temaInitiala(s, false)).toBe('deschisa')
    expect(temaInitiala({ getItem() { throw new Error('refuz') } }, true)).toBe('inchisa')
  })
  it('pașii de instalare: dispozitivul omului primul', () => {
    expect(platformaInstalare('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Safari/604.1')).toBe('iphone')
    expect(platformaInstalare('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Safari/605.1', 5)).toBe('iphone')   // iPad nou
    expect(platformaInstalare('Mozilla/5.0 (Linux; Android 15) Chrome/131.0 Mobile Safari/537.36')).toBe('android')
    expect(platformaInstalare('Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/131.0 Safari/537.36 Edg/131.0')).toBe('edge')
    expect(platformaInstalare('Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/131.0 Safari/537.36')).toBe('chrome')
    expect(platformaInstalare('Mozilla/5.0 (X11; Linux x86_64; rv:133.0) Gecko/20100101 Firefox/133.0')).toBe('alt')
    for (const k of ['edge', 'chrome', 'android', 'iphone', 'mac']) expect(PASI_INSTALARE[k].pasi.length).toBeGreaterThan(1)
    expect(platformaInstalare('Mozilla/5.0 (Macintosh; Intel Mac OS X 14_5) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Safari/605.1.15')).toBe('mac')
    expect(platformaInstalare('Mozilla/5.0 (Macintosh; Intel Mac OS X 14.5; rv:133.0) Gecko/20100101 Firefox/133.0')).toBe('alt')
  })
  it('pașii Edge: iconița pe desktop („Creează comandă rapidă pe desktop”); Chrome: din meniu (merge și cu ERP-ul deja instalat)', () => {
    expect(PASI_INSTALARE.edge.pasi.join(' ')).toContain('bifează „Creează comandă rapidă pe desktop”')
    expect(PASI_INSTALARE.edge.pasi[0]).toContain('„Instalați acest site ca aplicație”')
    // meniul actual Edge: ⋯ → Mai multe instrumente → Aplicații (ghidul Microsoft „Install, manage, or uninstall apps in Microsoft Edge”)
    expect(PASI_INSTALARE.edge.pasi[0]).toMatch(/^Meniul ⋯ din dreapta sus → „Mai multe instrumente” → „Aplicații” → /)
    expect(PASI_INSTALARE.chrome.pasi[0]).toContain('„Instalați pagina ca aplicație…”')
    // fila deschisă din WhatsApp pe Android (custom tab) are userAgent de Chrome: pasul „Deschide în Chrome” e scris în pași
    expect(PASI_INSTALARE.android.nota).toContain('„Deschide în Chrome”')
    expect(PASI_INSTALARE.iphone.nota).toContain('„Deschide în Safari”')
  })
  it('banda „mai târziu”: ascunsă exact 14 zile de la X; lipsă / stricată / din viitor / stocare care refuză = vizibilă', () => {
    const ZI = 86400000, t0 = Date.UTC(2026, 11, 24, 10, 0, 0)
    const s = stocareMemorie()
    expect(bandaAmanata(s, t0)).toBe(false)
    expect(amanaBanda(s, t0)).toBe(true)
    expect(s.getItem(CHEIE_AMANARE)).toBe(String(t0))
    expect(bandaAmanata(s, t0)).toBe(true)
    expect(bandaAmanata(s, t0 + 13 * ZI)).toBe(true)
    expect(bandaAmanata(s, t0 + 14 * ZI - 1)).toBe(true)
    expect(bandaAmanata(s, t0 + 14 * ZI)).toBe(false)          // a 14-a zi împlinită: banda revine
    expect(bandaAmanata(s, t0 - 1)).toBe(false)                // momentul din viitor (ceas dat înapoi) nu ascunde la nesfârșit
    for (const v of ['', 'abc', '-5', '1.5', '1e12', ' 123', '9'.repeat(16)]) { s.setItem(CHEIE_AMANARE, v); expect(bandaAmanata(s, t0), v).toBe(false) }
    const refuz = { getItem() { throw new Error('refuz') }, setItem() { throw new Error('refuz') } }
    expect(bandaAmanata(refuz, t0)).toBe(false)
    expect(amanaBanda(refuz, t0)).toBe(false)
    expect(bandaAmanata(null, t0)).toBe(false)
  })
  it('browserul din altă aplicație: „Deschide în Chrome / Edge”; Firefox pe calculator: fără suport', () => {
    const da = [
      'Mozilla/5.0 (Linux; Android 14; SM-A546B Build/UP1A; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/131.0 Mobile Safari/537.36',
      'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/131.0 Mobile Safari/537.36 [FB_IAB/FB4A;FBAV/490.0]',
      'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 350.0',
      'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148',
      'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) GSA/340.0 Mobile/15E148 Safari/604.1',
    ]
    const nu = [
      'Mozilla/5.0 (Linux; Android 15) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36',
      'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1',
      'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/131.0 Mobile/15E148 Safari/604.1',
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36 Edg/131.0',
      'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36 Wvx',
    ]
    for (const ua of da) { expect(browserInAplicatie(ua), ua).toBe(true); expect(situatieInstalare(ua), ua).toBe('aplicatie') }
    for (const ua of nu) expect(browserInAplicatie(ua), ua).toBe(false)
    expect(situatieInstalare('Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:133.0) Gecko/20100101 Firefox/133.0')).toBe('faraSuport')
    expect(situatieInstalare(nu[3])).toBe('edge')
    expect(situatieInstalare(nu[0])).toBe('android')
    expect(adresaChat({ origin: 'https://exemplu.test' })).toBe('https://exemplu.test/chat/')
  })
})

describe('aplicația proprie: chat.html, Vite, vercel.json, manifest, iconițe', () => {
  it('ruta din Vite (dev / preview): paginile /chat* → chat.html, fișierele nu', () => {
    for (const u of ['/chat', '/chat/', '/chat/c/12', '/chat/c/12?x=1', '/chat/?a#b']) expect(esteRutaChat(u), u).toBe(true)
    for (const u of ['/', '/chatbot', '/chat.html', '/chat/manifest.webmanifest', '/chat/icon-192.png', '/hr', '/api/chat']) expect(esteRutaChat(u), u).toBe(false)
  })
  it('vercel.json: /chat și /chat/... → chat.html ÎNAINTEA rewrite-ului ERP, care rămâne neschimbat și ultimul; /api neatins', () => {
    const v = JSON.parse(readFileSync(rad('vercel.json'), 'utf8'))
    const rw = v.rewrites
    expect(rw.slice(0, 2)).toEqual([{ source: '/chat', destination: '/chat.html' }, { source: '/chat/(.*)', destination: '/chat.html' }])
    // „/chat/:path*” NU prinde „/chat/” (start_url) pe Vercel: ajungea la ERP (văzut pe preview, 24.12.2026); „(.*)” prinde și șirul gol
    const prinde = cale => rw.find(r => new RegExp(`^${r.source}$`).test(cale))?.destination
    for (const u of ['/chat', '/chat/', '/chat/c/12']) expect(prinde(u), u).toBe('/chat.html')
    for (const u of ['/', '/hr', '/chatbot']) expect(prinde(u), u).toBe('/index.html')
    expect(rw.at(-1)).toEqual({ source: '/((?!api/).*)', destination: '/index.html' })
    expect(rw).toHaveLength(3)
    expect(rw.some(r => /^\/api/.test(r.source))).toBe(false)
  })
  it('chat.html: manifestul propriu, iconițele proprii, intrarea chat-ului (nu ERP-ul)', () => {
    const h = readFileSync(rad('chat.html'), 'utf8')
    expect(h).toContain('<link rel="manifest" href="/chat/manifest.webmanifest" />')
    expect(h).toContain('<title>Chat Web Gazpet</title>')
    expect(h).toContain('src="/src/chat/chatMain.jsx"')
    expect(h).not.toContain('/src/main.jsx')
    expect(h).not.toMatch(/whatsapp/i)
  })
  it('manifestul: id / start_url / scope „/chat/”, numele „Chat Web Gazpet”, iconițe proprii care există, cu mărimea declarată', () => {
    const m = JSON.parse(readFileSync(rad('public/chat/manifest.webmanifest'), 'utf8'))
    expect(m).toMatchObject({ name: 'Chat Web Gazpet', id: '/chat/', start_url: '/chat/', scope: '/chat/', display: 'standalone', lang: 'ro' })
    expect(JSON.stringify(m)).not.toMatch(/whatsapp/i)
    expect(m.icons.some(i => i.purpose === 'maskable')).toBe(true)
    const erp = JSON.parse(readFileSync(rad('public/manifest.webmanifest'), 'utf8'))
    expect(m.id).not.toBe(erp.id)
    for (const i of [...m.icons, { src: '/chat/apple-touch-icon.png', sizes: '180x180' }]) {
      expect(i.src.startsWith('/chat/'), i.src).toBe(true)
      const f = rad('public' + i.src)
      expect(existsSync(f), i.src).toBe(true)
      const b = readFileSync(f)
      expect(b.subarray(1, 4).toString('latin1')).toBe('PNG')
      expect(`${b.readUInt32BE(16)}x${b.readUInt32BE(20)}`, i.src).toBe(i.sizes)
    }
  })
  it('vite.config: două intrări (ERP-ul își păstrează numele „index”)', () => {
    const c = readFileSync(rad('vite.config.js'), 'utf8')
    expect(c).toContain("input: { index: resolve(radacina, 'index.html'), chat: resolve(radacina, 'chat.html') }")
  })
  it('panoul din ERP folosește aceleași componente și are legătura spre Chat Web', () => {
    const p = readFileSync(rad('src/InternalChat.jsx'), 'utf8')
    expect(p).toContain('<CorpConversatie ')
    expect(p).toContain('href={legaturaChat(window.location)}')
    // pagina nu montează panoul ERP
    expect(readFileSync(rad('src/chat/ChatWebPagina.jsx'), 'utf8')).not.toContain('InternalChat')
    expect(readFileSync(rad('src/chat/chatMain.jsx'), 'utf8')).not.toMatch(/\/App\.jsx|InternalChat/)
  })
})

describe('iPhone: pagina nu se mărește singură la atingerea unui câmp', () => {
  it('chat.html dă câmpurilor de scris cel puțin 16px pe ecrane tactile, fără să blocheze mărirea făcută de om', () => {
    const h = readFileSync(rad('chat.html'), 'utf8')
    expect(h).toMatch(/@media \(pointer: coarse\) \{ input, textarea, select \{ font-size: 16px !important; \} \}/)
    expect(h).not.toMatch(/user-scalable\s*=\s*no|maximum-scale/i)
  })
})
