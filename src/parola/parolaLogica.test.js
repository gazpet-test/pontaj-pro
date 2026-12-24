// „Am uitat parola”: logica fără ecran (src/parola/parolaLogica.js), scriptul din <head> (index.html / chat.html) și clientul separat al
// recuperării cu biblioteca Supabase REALĂ pe o rețea falsă (fără server, date inventate). Valorile așteptate sunt scrise de mână din cerință
// și din contractul Supabase Auth (coduri de eroare), nu calculate cu funcțiile testate.
import { describe, it, expect, beforeEach } from 'vitest'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
import vm from 'node:vm'
import {
  MESAJE, CALE_PAROLA_NOUA, PAUZA_MS, CHEIE_ULTIMA_CERERE, citesteFragmentRecuperare, preiaRecuperareDinAdresa, recuperarePreluata, cerereDinChat,
  uitaRecuperarea, reseteazaPreluarea, recuperareSpreParolaNoua, origineRedirect, redirectParolaNoua, emailValid, esteEmailTeren, clasificaCerere,
  mesajCerere, ultimaCerere, noteazaCerere, secundePauza, reseteazaPauza, creeazaPauza, clasificaVerificare, mesajVerificare, valideazaParolaNoua, clasificaSalvare,
  esteContTeren, mesajDupaSchimbare, adresaIntrareDupa, CHEIE_FEREASTRA,
} from './parolaLogica.js'
import { optiuniRecuperare, CHEIE_STOCARE_RECUPERARE } from './clientRecuperare.js'
import { createClient } from '@supabase/supabase-js'

const rad = (...p) => path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', ...p)
const ERP = 'https://pontaj-pro-sooty.vercel.app'
const TH = 'pkce_0123456789abcdefABCDEF-_xyz'

/** o adresă de browser falsă + istoricul ei (replaceState schimbă adresa, ca în browser) */
function adresa(url) {
  const u = new URL(url)
  const loc = { hostname: u.hostname, origin: u.origin, pathname: u.pathname, search: u.search, hash: u.hash }
  const apeluri = []
  const hist = {
    state: { idx: 3 },
    replaceState(st, _t, nou) {
      apeluri.push(nou)
      const v = new URL(nou, u.origin)
      loc.pathname = v.pathname; loc.search = v.search; loc.hash = v.hash
    },
  }
  return { loc, hist, apeluri, acum: () => loc.pathname + loc.search + loc.hash }
}

beforeEach(() => { reseteazaPreluarea(); reseteazaPauza() })

describe('linkul din mail: citirea fragmentului', () => {
  it('șablonul nou (token_hash), șablonul implicit Supabase (sesiune în adresă), erori, alte fragmente', () => {
    expect(citesteFragmentRecuperare(`#token_hash=${TH}&type=recovery`, true)).toEqual({ tip: 'cod', tokenHash: TH })
    expect(citesteFragmentRecuperare(`#type=RECOVERY&token_hash=${TH}`, false)).toEqual({ tip: 'cod', tokenHash: TH })
    expect(citesteFragmentRecuperare('#access_token=a.b.c&expires_in=3600&refresh_token=r1&token_type=bearer&type=recovery', false))
      .toEqual({ tip: 'sesiune', accessToken: 'a.b.c', refreshToken: 'r1' })
    // pe pagină: eroarea trimisă de Supabase (link expirat / folosit)
    expect(citesteFragmentRecuperare('#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid', true)).toEqual({ tip: 'eroare', cod: 'otp_expired' })
    // token_hash stricat / lipsă = link nefolosibil, nu cod
    expect(citesteFragmentRecuperare('#token_hash=a b<script>&type=recovery', true)).toEqual({ tip: 'eroare', cod: 'link_invalid' })
    expect(citesteFragmentRecuperare('#type=recovery', false)).toEqual({ tip: 'eroare', cod: 'link_invalid' })
    // NU e recuperare: invitație / magic link pe altă cale, ancore obișnuite, fragment gol
    expect(citesteFragmentRecuperare('#access_token=a&refresh_token=r&type=invite', false)).toBeNull()
    expect(citesteFragmentRecuperare('#sectiunea-3', false)).toBeNull()
    expect(citesteFragmentRecuperare('', true)).toBeNull()
    expect(citesteFragmentRecuperare('#error=access_denied&error_code=otp_expired', false)).toBeNull()   // fără type, pe altă cale: nu e al nostru
  })
})

describe('preluarea din adresă (înaintea clienților Supabase și a Sentry)', () => {
  it('pe /parola-noua: codul trece în memorie, adresa rămâne /parola-noua fără fragment, istoricul nu crește', () => {
    const a = adresa(`${ERP}/parola-noua#token_hash=${TH}&type=recovery`)
    expect(preiaRecuperareDinAdresa(a.loc, a.hist)).toEqual({ tip: 'cod', tokenHash: TH })
    expect(a.acum()).toBe('/parola-noua')
    expect(a.apeluri).toEqual(['/parola-noua'])
    expect(recuperarePreluata()).toEqual({ tip: 'cod', tokenHash: TH })
    expect(cerereDinChat()).toBe(false)
    uitaRecuperarea()
    expect(recuperarePreluata()).toBeNull()
  })
  it('cerut din chat (?din=chat) se păstrează; adresa de bază cu type=recovery (redirect respins de Supabase) → /parola-noua', () => {
    const a = adresa(`${ERP}/parola-noua?din=chat#token_hash=${TH}&type=recovery`)
    preiaRecuperareDinAdresa(a.loc, a.hist)
    expect(a.acum()).toBe('/parola-noua?din=chat')
    expect(cerereDinChat()).toBe(true)
    reseteazaPreluarea()
    const b = adresa(`${ERP}/#access_token=x.y.z&expires_in=3600&refresh_token=r&token_type=bearer&type=recovery`)
    expect(preiaRecuperareDinAdresa(b.loc, b.hist)).toEqual({ tip: 'sesiune', accessToken: 'x.y.z', refreshToken: 'r' })
    expect(b.acum()).toBe('/parola-noua')
  })
  it('altceva nu se atinge (alte pagini, ancore, invitații); /parola-noua fără link rămâne așa (reîncărcare = fără sesiune)', () => {
    for (const u of [`${ERP}/hr#sectiune`, `${ERP}/portal#cod=ABCDE-23456`, `${ERP}/#access_token=a&refresh_token=r&type=invite`, `${ERP}/s#tok`]) {
      const a = adresa(u)
      expect(preiaRecuperareDinAdresa(a.loc, a.hist), u).toBeNull()
      expect(a.apeluri, u).toEqual([])
    }
    const r = adresa(`${ERP}/parola-noua`)
    expect(preiaRecuperareDinAdresa(r.loc, r.hist)).toBeNull()
    expect(r.apeluri).toEqual([])
    expect(recuperarePreluata()).toBeNull()
  })
  it('a doua preluare (fără fragment) nu șterge linkul deja ținut în memorie', () => {
    const a = adresa(`${ERP}/parola-noua#token_hash=${TH}&type=recovery`)
    preiaRecuperareDinAdresa(a.loc, a.hist)
    preiaRecuperareDinAdresa(a.loc, a.hist)
    expect(recuperarePreluata()).toEqual({ tip: 'cod', tokenHash: TH })
  })
  it('chat.html: linkul ajuns pe /chat… pleacă la /parola-noua?din=chat cu fragmentul; adresa chat-ului rămâne fără el', () => {
    const a = adresa(`${ERP}/chat/#token_hash=${TH}&type=recovery`)
    expect(recuperareSpreParolaNoua(a.loc, a.hist)).toBe(`/parola-noua?din=chat#token_hash=${TH}&type=recovery`)
    expect(a.acum()).toBe('/chat/')
    const b = adresa(`${ERP}/chat/c/12#mesaj-5`)
    expect(recuperareSpreParolaNoua(b.loc, b.hist)).toBeNull()
    // pe adresa proprie a chat-ului: direct pe domeniul ERP, cu fragmentul întreg (o a doua mutare l-ar pierde)
    for (const cale of ['/chat/', '/parola-noua', '/']) for (const frag of [`#token_hash=${TH}&type=recovery`, '#access_token=aaa.bbb.ccc&refresh_token=rrr&type=recovery']) {
      const c = { loc: { hostname: 'chat.gazpet.ro', pathname: cale, search: '', hash: frag }, hist: { state: null, replaceState() {} } }
      expect(recuperareSpreParolaNoua(c.loc, c.hist)).toBe(`${ERP}/parola-noua?din=chat${frag}`)
    }
    expect(b.apeluri).toEqual([])
  })
})

// ── scriptul clasic din <head> (rulează înaintea oricărui modul; la build clientul Supabase stă într-un pachet comun evaluat ÎNAINTEA intrării) ──
const scriptCap = fisier => {
  const h = readFileSync(rad(fisier), 'utf8')
  const m = h.match(/<script data-gazpet="parola">([\s\S]*?)<\/script>/)
  return { h, cod: m ? m[1] : null }
}
function ruleazaScript(cod, url) {
  const a = adresa(url)
  const w = { location: a.loc, history: a.hist }
  vm.runInNewContext(cod, { window: w, decodeURIComponent })
  return { ...a, w }
}

describe('scriptul din <head>: index.html și chat.html', () => {
  it('există în ambele, identic, ÎNAINTEA oricărui <script type="module">', () => {
    const i = scriptCap('index.html'), c = scriptCap('chat.html')
    expect(i.cod).toBeTruthy()
    expect(c.cod).toBe(i.cod)
    for (const { h } of [i, c]) expect(h.indexOf('data-gazpet="parola"')).toBeLessThan(h.indexOf('type="module"'))
  })
  // tabelul de cazuri: [cale + fragment, e link de recuperare?] — scris de mână
  const CAZURI = [
    [`/parola-noua#token_hash=${TH}&type=recovery`, true],
    [`/parola-noua?din=chat#type=recovery&token_hash=${TH}`, true],
    [`/#token_hash=${TH}&type=recovery`, true],
    ['/#access_token=a.b&expires_in=3600&refresh_token=r&token_type=bearer&type=recovery', true],
    ['/login#access_token=a.b&refresh_token=r&type=Recovery', true],
    [`/#token%5Fhash=${TH}&%74ype=recovery`, true],
    ['/parola-noua#error=access_denied&error_code=otp_expired&error_description=x', true],
    ['/hr#sectiune', false],
    ['/portal#cod=ABCDE-23456', false],
    ['/#access_token=a&refresh_token=r&type=invite', false],
    ['/#nota-recovery-plan', false],   // conține „recovery”, dar nu e link: scriptul îl ia, modulul îl pune înapoi
    ['/s#t=' + 'a'.repeat(64), false],
  ]
  for (const [cale, eLink] of CAZURI) {
    it(`${cale} → ${eLink ? 'preluat' : 'neatins la final'}`, () => {
      const r = ruleazaScript(scriptCap('index.html').cod, ERP + cale)
      const original = new URL(ERP + cale)
      const pastrat = r.w[CHEIE_FEREASTRA]
      // paritate (L19): tot ce modulul consideră link de recuperare a fost deja scos din adresă de script
      const pePagina = /^\/parola-noua\/*$/i.test(original.pathname)
      if (citesteFragmentRecuperare(original.hash, pePagina)) {
        expect(pastrat).toEqual({ pathname: original.pathname, search: original.search, hash: original.hash })
        expect(r.loc.hash).toBe('')
      }
      // apoi modulul (main.jsx): adresa finală
      reseteazaPreluarea()
      const g = preiaRecuperareDinAdresa(r.loc, r.hist, r.w)
      expect(CHEIE_FEREASTRA in r.w).toBe(false)
      if (eLink) {
        expect(g).not.toBeNull()
        expect(r.acum()).toBe(original.search.includes('din=chat') ? '/parola-noua?din=chat' : '/parola-noua')
      } else {
        expect(g).toBeNull()
        expect(r.acum()).toBe(original.pathname + original.search + original.hash)
      }
    })
  }
  it('fără fragment sau cu fragment gol: scriptul nu face nimic', () => {
    for (const u of [`${ERP}/`, `${ERP}/parola-noua`, `${ERP}/hr#`]) {
      const r = ruleazaScript(scriptCap('index.html').cod, u)
      expect(r.apeluri, u).toEqual([])
      expect(CHEIE_FEREASTRA in r.w, u).toBe(false)
    }
  })
  it('chat.html: script + modul → /parola-noua?din=chat cu fragmentul original', () => {
    const r = ruleazaScript(scriptCap('chat.html').cod, `${ERP}/chat/#token_hash=${TH}&type=recovery`)
    expect(r.loc.hash).toBe('')
    expect(recuperareSpreParolaNoua(r.loc, r.hist, r.w)).toBe(`/parola-noua?din=chat#token_hash=${TH}&type=recovery`)
    const n = ruleazaScript(scriptCap('chat.html').cod, `${ERP}/chat/c/9#recovery-notes`)
    expect(recuperareSpreParolaNoua(n.loc, n.hist, n.w)).toBeNull()
    expect(n.acum()).toBe('/chat/c/9#recovery-notes')
  })
})

describe('ordinea de pornire', () => {
  it('main.jsx: preluarea e PRIMUL import (înaintea App.jsx și Sentry); chatMain.jsx la fel', () => {
    const imp = f => [...readFileSync(rad(f), 'utf8').matchAll(/^import\s.*$/gm)].map(m => m[0])
    expect(imp('src/main.jsx')[0]).toBe("import { tintaRecuperareHostChat } from './parola/parolaPreluareTimpurie.js'")
    expect(imp('src/chat/chatMain.jsx')[0]).toBe("import { tintaRecuperareChat } from '../parola/chatPreluareTimpurie.js'")
  })
  it('parolaLogica.js nu încarcă niciun client Supabase (altfel l-ar crea înaintea preluării)', () => {
    const s = readFileSync(rad('src/parola/parolaLogica.js'), 'utf8')
    expect([...s.matchAll(/^import .* from '([^']+)'/gm)].map(m => m[1]).sort()).toEqual(['../chat/chatHost.js', '../redari/domeniuPublic.js'])
  })
})

describe('adresa din mail (redirectTo)', () => {
  it('producție (ERP, Redări public, chat pe host propriu) = originea ERP; preview / local = originea curentă', () => {
    expect(origineRedirect({ hostname: 'pontaj-pro-sooty.vercel.app', origin: ERP })).toBe(ERP)
    expect(origineRedirect({ hostname: 'PONTAJ-PRO-SOOTY.vercel.app.', origin: 'https://PONTAJ-PRO-SOOTY.vercel.app.' })).toBe(ERP)
    expect(origineRedirect({ hostname: 'redari.gazpet.ro', origin: 'https://redari.gazpet.ro' })).toBe(ERP)
    expect(origineRedirect({ hostname: 'chat.exemplu.ro', origin: 'https://chat.exemplu.ro' }, { hostChat: 'chat.exemplu.ro' })).toBe(ERP)
    expect(origineRedirect({ hostname: 'pontaj-pro-git-x-echipa.vercel.app', origin: 'https://pontaj-pro-git-x-echipa.vercel.app' })).toBe('https://pontaj-pro-git-x-echipa.vercel.app')
    expect(origineRedirect({ hostname: 'localhost', origin: 'http://localhost:4173' })).toBe('http://localhost:4173')
    expect(origineRedirect({ hostname: 'x', origin: 'null' })).toBe(ERP)
    expect(origineRedirect(null)).toBe(ERP)
    expect(redirectParolaNoua({ hostname: 'pontaj-pro-sooty.vercel.app', origin: ERP }, { dinChat: true })).toBe(`${ERP}/parola-noua?din=chat`)
    expect(redirectParolaNoua({ hostname: 'localhost', origin: 'http://localhost:5173' })).toBe('http://localhost:5173/parola-noua')
    expect(CALE_PAROLA_NOUA).toBe('/parola-noua')
  })
})

describe('cererea linkului: răspunsul afișat', () => {
  const T = 'Dacă adresa are cont, primești un mail în câteva minute. Uită-te și în Spam.'
  it('textul neutru e exact cel cerut', () => { expect(MESAJE.TRIMIS).toBe(T) })
  it('orice răspuns al serverului (cont / fără cont / mail nepornit) = același text; 429 = ritm; fără răspuns = rețea', () => {
    const C = [
      [{ data: {}, error: null }, null, 'trimis'],
      [{ data: null, error: { name: 'AuthApiError', status: 500, code: 'unexpected_failure', message: 'Error sending recovery email' } }, null, 'trimis'],
      [{ data: null, error: { name: 'AuthApiError', status: 400, code: 'validation_failed' } }, null, 'trimis'],
      [{ data: null, error: { name: 'AuthApiError', status: 422, code: 'email_address_invalid' } }, null, 'trimis'],
      [{ data: null, error: { name: 'AuthApiError', status: 429, code: 'over_email_send_rate_limit' } }, null, 'ritm'],
      [{ data: null, error: { name: 'AuthApiError', status: 429, code: 'over_request_rate_limit' } }, null, 'ritm'],
      [{ data: null, error: { name: 'AuthRetryableFetchError', status: 0, message: 'Failed to fetch' } }, null, 'retea'],
      // porțile 502–504 sunt TOT răspunsuri ale serverului (r1 P1-1): același text neutru
      [{ data: null, error: { name: 'AuthRetryableFetchError', status: 502 } }, null, 'trimis'],
      [{ data: null, error: { name: 'AuthRetryableFetchError', status: 503 } }, null, 'trimis'],
      [{ data: null, error: { name: 'AuthRetryableFetchError', status: 504 } }, null, 'trimis'],
      [{ data: null, error: { name: 'AuthUnknownError', message: 'Unexpected token <' } }, null, 'trimis'],
      [null, new TypeError('Failed to fetch'), 'retea'],
    ]
    for (const [r, ex, asteptat] of C) expect(clasificaCerere(r, ex), JSON.stringify(r)).toBe(asteptat)
    expect(mesajCerere('trimis')).toBe(T)
    expect(mesajCerere('ritm')).toMatch(/Prea multe cereri/)
    expect(mesajCerere('retea')).toMatch(/internetul/)
  })
  it('adresa: validare + conturile de portal (PIN)', () => {
    for (const e of ['ion@gazpet.ro', '  ion.pop@exemplu.com ']) expect(emailValid(e), e).toBe(true)
    for (const e of ['', 'ion', 'ion@', '@gazpet.ro', 'ion@gazpet', 'i on@gazpet.ro']) expect(emailValid(e), e).toBe(false)
    expect(esteEmailTeren('T55@Teren.Gazpet.ro')).toBe(true)
    expect(esteEmailTeren('ion@gazpet.ro')).toBe(false)
    expect(esteContTeren({ app_metadata: { tip_cont: 'teren' }, email: 'x@gazpet.ro' })).toBe(true)
    expect(esteContTeren({ app_metadata: {}, email: 't9@teren.gazpet.ro' })).toBe(true)
    expect(esteContTeren({ app_metadata: { tip_cont: 'intern' }, email: 'ion@gazpet.ro' })).toBe(false)
  })
  const stoc = () => { const m = new Map(); return { m, getItem: k => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)) } }
  const stricata = { getItem() { throw new Error('x') }, setItem() { throw new Error('x') } }
  it('pauza de 60 s în pagina deschisă: pe ceasul monoton (ceasul telefonului dat înapoi / înainte nu contează)', () => {
    expect(PAUZA_MS).toBe(60000)
    const s = stoc()
    expect(secundePauza(s, 1_000_000, 500)).toBe(0)
    noteazaCerere(s, 1_000_000, 500)
    expect(s.m.get(CHEIE_ULTIMA_CERERE)).toBe('1000000')
    expect(secundePauza(s, 1_000_000, 500)).toBe(60)
    expect(secundePauza(s, 1_000_001, 501)).toBe(60)
    expect(secundePauza(s, 1_059_001, 59_501)).toBe(1)
    expect(secundePauza(s, 1_060_000, 60_500)).toBe(0)
    // ceasul de perete dat înapoi cu o oră: după 60 s monotone, gata (r1 P2-5)
    expect(secundePauza(s, 1_000_000 - 3_600_000 + 60_000, 60_500)).toBe(0)
    expect(secundePauza(s, 1_000_000 + 3_600_000, 10_500)).toBe(50)   // înainte cu o oră: tot 50 s rămase
  })
  it('fără stocare funcțională: pauza rămâne în memorie (două cereri la rând nu trec; r1 P2-4)', () => {
    expect(() => noteazaCerere(stricata, 1_000_000, 100)).not.toThrow()
    expect(ultimaCerere(stricata)).toBe(0)
    expect(secundePauza(stricata, 1_000_001, 101)).toBe(60)
    expect(secundePauza(stricata, 1_030_000, 30_100)).toBe(30)
  })
  it('după reîncărcare (doar stocarea): rămâne restul pauzei; o oră din viitor (ceas dat înapoi) e normalizată o dată → cel mult o pauză', () => {
    const s = stoc()
    s.m.set(CHEIE_ULTIMA_CERERE, '1000000')
    expect(secundePauza(s, 1_010_000, 100)).toBe(50)
    expect(secundePauza(s, 1_060_000, 50_100)).toBe(0)
    s.m.set(CHEIE_ULTIMA_CERERE, '10000000')                       // cerută „la ora 10.000.000”, apoi ceasul dat înapoi o oră
    expect(secundePauza(s, 6_400_000, 60_000)).toBe(60)
    expect(s.m.get(CHEIE_ULTIMA_CERERE)).toBe('6400000')          // normalizată
    expect(secundePauza(s, 6_460_000, 120_000)).toBe(0)           // după 60 s reale: deblocat (înainte rămânea blocat o oră)
    s.m.set(CHEIE_ULTIMA_CERERE, 'abc'); expect(secundePauza(s, 5, 120_001)).toBe(0)
    expect(secundePauza(stricata, 5, 120_002)).toBe(0)
  })
  it('pauza restaurată din stocare trece pe ceasul monoton: ceasul telefonului mutat în timpul paginii nu o schimbă (r2 P2-1)', () => {
    const s = stoc()
    s.m.set(CHEIE_ULTIMA_CERERE, '1000000')
    expect(secundePauza(s, 1_010_000, 100)).toBe(50)
    expect(secundePauza(s, 1_010_000 - 3_600_000, 30_100)).toBe(20)   // ceas dat înapoi o oră: tot 20 s rămase
    expect(secundePauza(s, 1_010_000 + 3_600_000, 40_100)).toBe(10)   // ceas dat înainte: tot 10 s, nu 0
    expect(secundePauza(s, 0, 50_100)).toBe(0)
  })
  it('data din viitor cu stocare care citește dar nu scrie: o singură pauză de 60 s, apoi deblocat (r2 P2-1)', () => {
    const doarCitire = { getItem: () => '10000000', setItem() { throw new Error('plin') } }
    expect(secundePauza(doarCitire, 6_400_000, 0)).toBe(60)
    expect(secundePauza(doarCitire, 6_430_000, 30_000)).toBe(30)
    expect(secundePauza(doarCitire, 6_460_000, 60_000)).toBe(0)
    expect(secundePauza(doarCitire, 6_500_000, 100_000)).toBe(0)     // aceeași valoare nu se mai procesează
  })
  it('două file cu memorie separată și stocare comună: cererea din cealaltă filă pornește pauza și aici (r2 P2-2)', () => {
    const s = stoc()
    const A = creeazaPauza(), B = creeazaPauza()
    expect(A.secunde(s, 1_000_000, 0)).toBe(0)
    expect(B.secunde(s, 1_000_000, 0)).toBe(0)                       // memoria lui B e deja „pornită”
    A.noteaza(s, 1_000_000, 0)
    expect(A.secunde(s, 1_005_000, 5_000)).toBe(55)
    expect(B.secunde(s, 1_005_000, 5_000)).toBe(55)                  // B vede cererea nouă din A
    expect(B.secunde(s, 1_005_000 - 3_600_000, 35_000)).toBe(25)     // și o ține pe ceasul lui monoton
    expect(B.secunde(s, 1_061_000, 61_000)).toBe(0)
    A.noteaza(s, 1_070_000, 70_000)                                  // a doua cerere din A (marcaj nou)
    expect(B.secunde(s, 1_070_500, 70_500)).toBe(60)
    expect(B.secunde(s, 1_131_000, 131_000)).toBe(0)                 // marcajul deja procesat nu mai repornește pauza
    B.noteaza(s, 1_140_000, 140_000)
    expect(A.secunde(s, 1_141_000, 141_000)).toBe(59)
  })
})

describe('verificarea linkului și parola nouă', () => {
  it('erorile verificării', () => {
    expect(clasificaVerificare(null, null)).toBeNull()
    expect(clasificaVerificare({ status: 403, code: 'otp_expired' })).toBe('expirat')
    expect(clasificaVerificare({ status: 403, code: 'user_banned', message: 'User is banned' })).toBe('inactiv')
    expect(clasificaVerificare({ name: 'AuthRetryableFetchError', status: 0 })).toBe('retea')
    expect(clasificaVerificare(null, new Error('x'))).toBe('retea')
    expect(clasificaVerificare({ name: 'AuthSessionMissingError', status: 400 })).toBe('expirat')
    expect(clasificaVerificare({ status: 500, code: 'unexpected_failure' })).toBe('altul')
    expect(mesajVerificare('expirat')).toBe(MESAJE.LINK_EXPIRAT)
    expect(mesajVerificare('inactiv')).toBe(MESAJE.CONT_INACTIV)
    expect(mesajVerificare('altul')).toBe(MESAJE.VERIFICARE_EROARE)
  })
  it('regulile parolei = cele din „Schimbă parola” (minim 8, de două ori la fel)', () => {
    expect(valideazaParolaNoua('1234567', '1234567')).toBe('Parola nouă trebuie minim 8 caractere')
    expect(valideazaParolaNoua('12345678', '12345679')).toBe('Parolele nu se potrivesc')
    expect(valideazaParolaNoua('12345678', '12345678')).toBe('')
    expect(valideazaParolaNoua('', '')).toBe('Parola nouă trebuie minim 8 caractere')
    const app = readFileSync(rad('src/App.jsx'), 'utf8')
    const modal = app.slice(app.indexOf('function ChangePasswordModal'), app.indexOf('function ChangePasswordModal') + 1500)
    expect(modal).toContain('valideazaParolaNoua(newPwd, confirmPwd)')
    expect(modal).not.toContain("'Parola nouă trebuie minim 8 caractere'")
  })
  it('salvarea: ok / refuz / necunoscut (L05) / expirat', () => {
    expect(clasificaSalvare({ data: { user: {} }, error: null })).toEqual({ stare: 'ok', mesaj: '' })
    expect(clasificaSalvare(null, new Error('rețea'))).toEqual({ stare: 'necunoscut', mesaj: MESAJE.SALVARE_RETEA })
    expect(clasificaSalvare({ error: { name: 'AuthRetryableFetchError', status: 0 } }).stare).toBe('necunoscut')
    expect(clasificaSalvare({ error: { status: 422, code: 'same_password' } })).toEqual({ stare: 'refuz', mesaj: 'Parola nouă trebuie să fie diferită de cea veche' })
    // după o încercare fără răspuns cu EXACT această parolă: „la fel ca vechea” = încercarea de atunci a reușit
    expect(clasificaSalvare({ error: { status: 422, code: 'same_password' } }, null, { parolaNecunoscuta: 'Nou-12345', parola: 'Nou-12345' }).stare).toBe('ok')
    expect(clasificaSalvare({ error: { status: 422, code: 'same_password' } }, null, { parolaNecunoscuta: 'Alta-1234', parola: 'Nou-12345' }).stare).toBe('refuz')
    expect(clasificaSalvare({ error: { name: 'AuthWeakPasswordError', status: 422, code: 'weak_password' } }).mesaj).toBe(MESAJE.PAROLA_SLABA)
    expect(clasificaSalvare({ error: { status: 401, code: 'bad_jwt' } }).stare).toBe('expirat')
    expect(clasificaSalvare({ error: { status: 403, code: 'user_banned' } })).toEqual({ stare: 'expirat', mesaj: MESAJE.CONT_INACTIV })
    // 5xx / corp neinterpretabil = rezultat necunoscut (r1 P1-2), nu eșec sigur; alt 4xx = refuz
    for (const e of [{ status: 500, code: 'unexpected_failure' }, { name: 'AuthRetryableFetchError', status: 503 }, { name: 'AuthUnknownError' }]) expect(clasificaSalvare({ error: e }).stare, JSON.stringify(e)).toBe('necunoscut')
    expect(clasificaSalvare({ error: { status: 500 } }, null, { parolaNecunoscuta: null, parola: 'x' }).mesaj).toBe(MESAJE.SALVARE_RETEA)
    expect(clasificaSalvare({ error: { status: 400, code: 'validation_failed' } }).stare).toBe('refuz')
  })
  it('întoarcerea la intrare și mesajul de acolo', () => {
    expect(adresaIntrareDupa({ dinChat: false, iesireGlobala: true })).toBe('/login?parola=schimbata')
    expect(adresaIntrareDupa({ dinChat: true, iesireGlobala: true })).toBe('/chat/?parola=schimbata')
    expect(adresaIntrareDupa({ dinChat: false, iesireGlobala: false })).toBe('/login?parola=schimbata-local')
    expect(mesajDupaSchimbare('?parola=schimbata')).toBe('Parola a fost schimbată. Intră cu parola nouă.')
    expect(mesajDupaSchimbare('?parola=schimbata-local')).toMatch(/alte dispozitive/)
    expect(mesajDupaSchimbare('?parola=altceva')).toBe('')
    expect(mesajDupaSchimbare('')).toBe('')
  })
})

// ── clientul separat al recuperării, cu biblioteca Supabase REALĂ și o rețea falsă ──
function retea(raspunsuri) {
  const cereri = []
  const f = async (input, init = {}) => {
    const u = new URL(typeof input === 'string' ? input : input.url)
    const corp = init.body ? JSON.parse(init.body) : null
    cereri.push({ metoda: init.method || 'GET', cale: u.pathname, cautare: u.search, corp })
    const r = raspunsuri(u.pathname, init.method || 'GET', corp)
    return new Response(r.corp == null ? null : JSON.stringify(r.corp), { status: r.status || 200, headers: { 'Content-Type': 'application/json' } })
  }
  return { f, cereri }
}
const UTIL = { id: '00000000-0000-4000-8000-0000000000a1', aud: 'authenticated', role: 'authenticated', email: 'test.unu@exemplu.ro', app_metadata: {}, user_metadata: {} }

describe('clientul recuperării (biblioteca reală, rețea falsă)', () => {
  it('opțiunile: doar în memorie, fără reîmprospătare, fără citirea adresei, flux implicit (merge pe alt dispozitiv), cheie proprie', () => {
    const o = optiuniRecuperare('cheie-falsa')
    expect(o.auth).toEqual({ persistSession: false, autoRefreshToken: false, detectSessionInUrl: false, flowType: 'implicit', storageKey: CHEIE_STOCARE_RECUPERARE })
    expect(typeof o.global.fetch).toBe('function')
  })
  it('erorile REALE ale bibliotecii: orice răspuns HTTP (500/502/503/504, corp HTML) = text neutru la cerere și „necunoscut” la salvare; fără răspuns = rețea', async () => {
    const client = fetch => createClient('https://fals.supabase.co', 'cheie-falsa', { ...optiuniRecuperare('cheie-falsa'), global: { fetch } })
    for (const status of [500, 502, 503, 504]) {
      const f = async () => new Response(JSON.stringify({ code: 'unexpected_failure', msg: 'x' }), { status, headers: { 'Content-Type': 'application/json', 'X-Supabase-Api-Version': '2024-01-01' } })
      const r = await client(f).auth.resetPasswordForEmail('a@exemplu.ro')
      expect(r.error, String(status)).toBeTruthy()
      expect(clasificaCerere(r), String(status)).toBe('trimis')
      expect(clasificaSalvare(r).stare, String(status)).toBe('necunoscut')
    }
    const html = await client(async () => new Response('<html>eroare</html>', { status: 500, headers: { 'Content-Type': 'text/html' } })).auth.resetPasswordForEmail('a@exemplu.ro')
    expect(clasificaCerere(html)).toBe('trimis')
    const ritm = await client(async () => new Response(JSON.stringify({ code: 'over_email_send_rate_limit', msg: 'x' }), { status: 429, headers: { 'Content-Type': 'application/json', 'X-Supabase-Api-Version': '2024-01-01' } })).auth.resetPasswordForEmail('a@exemplu.ro')
    expect(clasificaCerere(ritm)).toBe('ritm')
    const cazut = await client(async () => { throw new TypeError('Failed to fetch') }).auth.resetPasswordForEmail('a@exemplu.ro')
    expect(cazut.error.name).toBe('AuthRetryableFetchError')
    expect(clasificaCerere(cazut)).toBe('retea')
    expect(clasificaSalvare(cazut).stare).toBe('necunoscut')
  })
  it('cerere → verificare cu codul → parolă nouă → ieșire globală: corpurile cererilor și NIMIC scris în localStorage', async () => {
    const scrieri = []
    const ls = { getItem: () => null, setItem: (k) => { scrieri.push(k) }, removeItem: () => {}, key: () => null, length: 0 }
    const vechi = globalThis.localStorage
    globalThis.localStorage = ls
    try {
      const { f, cereri } = retea((cale, metoda) => {
        if (cale === '/auth/v1/recover') return { corp: {} }
        if (cale === '/auth/v1/verify') return { corp: { access_token: 'h.e.s', refresh_token: 'rt-1', expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, token_type: 'bearer', user: UTIL } }
        if (cale === '/auth/v1/user' && metoda === 'PUT') return { corp: UTIL }
        if (cale === '/auth/v1/logout') return { status: 204, corp: null }
        return { status: 404, corp: { code: 'not_found' } }
      })
      const c = createClient('https://fals.supabase.co', 'cheie-falsa', { ...optiuniRecuperare('cheie-falsa'), global: { fetch: f } })
      const r1 = await c.auth.resetPasswordForEmail('test.unu@exemplu.ro', { redirectTo: `${ERP}/parola-noua` })
      expect(r1.error).toBeNull()
      const v = await c.auth.verifyOtp({ token_hash: TH, type: 'recovery' })
      expect(v.error).toBeNull()
      expect(v.data.user.id).toBe(UTIL.id)
      const u = await c.auth.updateUser({ password: 'Parola-Noua-1' })
      expect(u.error).toBeNull()
      const o = await c.auth.signOut({ scope: 'global' })
      expect(o.error).toBeNull()
      const pe = cale => cereri.find(x => x.cale === cale)
      // flux implicit: fără code_challenge (PKCE ar lega linkul de browserul care a cerut)
      expect(pe('/auth/v1/recover').corp).toMatchObject({ email: 'test.unu@exemplu.ro', code_challenge: null, code_challenge_method: null })
      expect(new URLSearchParams(pe('/auth/v1/recover').cautare).get('redirect_to')).toBe(`${ERP}/parola-noua`)
      expect(pe('/auth/v1/verify').corp).toMatchObject({ token_hash: TH, type: 'recovery' })
      expect(pe('/auth/v1/user').corp).toMatchObject({ password: 'Parola-Noua-1' })
      expect(new URLSearchParams(pe('/auth/v1/logout').cautare).get('scope')).toBe('global')
      expect(scrieri).toEqual([])
      expect((await c.auth.getSession()).data.session).toBeNull()
    } finally { globalThis.localStorage = vechi }
  })
})
