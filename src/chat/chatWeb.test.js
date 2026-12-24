// Chat Web Gazpet (PR 2): adresa proprie (chatHost), sesiunea comună (chatSesiune), tema, ruta din Vite, rewrite-urile din vercel.json,
// manifestul și iconițele aplicației, chat.html. Fără rețea, date inventate.
import { describe, it, expect, vi } from 'vitest'
vi.mock('../lib/supabase.js', () => ({ supabase: {} }))
import { readFileSync, existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { esteHostChat, tintaRadacinaHostChat, legaturaChat, legaturaErp, HOST_CHAT, CALE_CHAT } from './chatHost.js'
import { laEvenimentAuthChat, confirmaIesireChat, numaraNetrimiseChat } from './chatSesiune.js'
import { temaInitiala, CHEIE_TEMA } from './chatTema.jsx'
import { titluFila, idDinRuta } from './ChatWebPagina.jsx'
import { platformaInstalare, PASI_INSTALARE } from './chatInstalare.jsx'
import { esteRutaChat } from '../../vite.config.js'
import { stocareMemorie } from './chatMotor.js'
import { scrieElement, cheieCiorne } from './chatLogica.js'
import { ORIGINE_ERP } from '../redari/domeniuPublic.js'
import { U1, U2 } from './chatFals.testutil.js'

const rad = p => resolve(process.cwd(), p)
const loc = (hostname, pathname = '/', search = '', hash = '') => ({ hostname, pathname, search, hash })
const H = 'chat.exemplu.test'

describe('adresa proprie a chat-ului (chatHost.js)', () => {
  it('nealeasă încă: HOST_CHAT gol → nimic nu se redirecționează, legăturile rămân pe aceeași adresă', () => {
    expect(HOST_CHAT).toBe('')
    expect(CALE_CHAT).toBe('/chat/')
    expect(esteHostChat(loc('oricare.test'))).toBe(false)
    expect(tintaRadacinaHostChat(loc('oricare.test'))).toBeNull()
    expect(legaturaChat()).toBe('/chat/')
    expect(legaturaErp(loc('oricare.test'))).toBe('/')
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
    expect(legaturaChat(H)).toBe(`https://${H}/chat/`)
    expect(legaturaErp(loc(H, '/chat/'), H)).toBe(`${ORIGINE_ERP}/`)
    expect(legaturaErp(loc('erp.exemplu.test', '/chat/'), H)).toBe('/')
  })
  it('main.jsx folosește garda înainte să pornească ERP-ul', () => {
    const m = readFileSync(rad('src/main.jsx'), 'utf8')
    expect(m).toContain("import { tintaRadacinaHostChat } from './chat/chatHost.js'")
    expect(m).toContain('const tintaErp = tintaRedirectHostPublic(window.location) || tintaRadacinaHostChat(window.location)')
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
    expect(p).toContain('if (!confirmaIesireChat(uid)) return undefined')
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
    for (const k of ['edge', 'chrome', 'android', 'iphone']) expect(PASI_INSTALARE[k].pasi.length).toBeGreaterThan(1)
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
    expect(p).toContain('href={legaturaChat()}')
    // pagina nu montează panoul ERP
    expect(readFileSync(rad('src/chat/ChatWebPagina.jsx'), 'utf8')).not.toContain('InternalChat')
    expect(readFileSync(rad('src/chat/chatMain.jsx'), 'utf8')).not.toMatch(/\/App\.jsx|InternalChat/)
  })
})
