// Tokenul paginii /s se preia în memorie și se șterge din adresă ÎNAINTEA Sentry.init (Jakarinos r4 P1, L10): telemetria nu vede adresa cu token,
// nici dacă pagina /s nu se mai încarcă (componenta e lazy). Adresă falsă: replaceState chiar schimbă adresa, ca în browser.
import { afterEach, describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { matchRoutes } from 'react-router-dom'
import { preiaTokenSemnatura, tokenSemnaturaPreluat, uitaTokenulSemnaturii, esteCaleaSemnatura } from './semnaturaPreluare.js'
import { tokenInScurt } from '../supabase/functions/_shared/semnaturaLink.mjs'

const HEX = 'a1b2c3d4e5f60718293a4b5c6d7e8f90a1b2c3d4e5f60718293a4b5c6d7e8f90'
function adresa(href) {
  const u = new URL(href)
  const loc = { get pathname() { return u.pathname }, get hash() { return u.hash }, get search() { return u.search }, get href() { return u.href } }
  const apeluri = []
  const hist = { state: null, replaceState: (_s, _t, url) => { apeluri.push(url); const n = new URL(url, u.origin); u.hash = n.hash; u.search = n.search; u.pathname = n.pathname } }
  return { loc, hist, apeluri }
}
afterEach(() => uitaTokenulSemnaturii())

describe('preiaTokenSemnatura', () => {
  it('SMS (#<base64url>) și linkul MP-ului (#t=<hex64>): tokenul în memorie, adresa fără fragment', () => {
    for (const f of ['#' + tokenInScurt(HEX), '#t=' + HEX]) {
      uitaTokenulSemnaturii()
      const a = adresa('https://pontaj-pro-sooty.vercel.app/s' + f)
      expect(preiaTokenSemnatura(a.loc, a.hist)).toBe(HEX)
      expect(a.loc.href).toBe('https://pontaj-pro-sooty.vercel.app/s')
      expect(a.loc.href).not.toContain(HEX.slice(0, 12))
      expect(tokenSemnaturaPreluat()).toBe(HEX)
      // a doua citire (componenta, după main.jsx): același token din memorie, adresa rămâne curată
      expect(preiaTokenSemnatura(a.loc, a.hist)).toBe(HEX)
      expect(a.apeluri).toHaveLength(1)
    }
  })
  it('fragment invalid / query pe /s: adresa se curăță oricum, tokenul = null', () => {
    for (const s of ['/s#ceva-gresit', '/s?t=' + HEX, '/s/#t=' + HEX.toUpperCase()]) {
      uitaTokenulSemnaturii()
      const a = adresa('https://pontaj-pro-sooty.vercel.app' + s)
      expect(preiaTokenSemnatura(a.loc, a.hist)).toBe(null)
      expect(a.loc.href).not.toMatch(/[#?]/)
    }
  })
  it('alte căi nu se ating (portalul, /co, /semnaturi)', () => {
    for (const s of ['/portal#cod=ABCDE-23456', '/co?t=abc', '/sx#t=' + HEX, '/hr#t=' + HEX]) {
      const a = adresa('https://pontaj-pro-sooty.vercel.app' + s)
      expect(preiaTokenSemnatura(a.loc, a.hist)).toBe(null)
      expect(a.apeluri).toEqual([])
    }
  })
  it('PARITATE cu routerul (matchRoutes din react-router, ruta „/s”): orice cale care deschide pagina e curățată; restul nu', () => {
    const cai = ['/s', '/s/', '/S', '/S/', '/s//', '/s///', '/%73', '/%53', '/%73/', '/%73%2F', '/s%2F', '//s', '/s/x', '/sx', '/xs', '/', '/s%20', '/%2573',
      '/%E2', '/s/%73', '/portal', '/co', '/S%2f', '/%73%73']
    for (const c of cai) {
      const router = !!matchRoutes([{ path: '/s' }], c)
      expect([c, esteCaleaSemnatura(c)]).toEqual([c, router])
      const a = adresa('https://pontaj-pro-sooty.vercel.app' + c + '#t=' + HEX)
      uitaTokenulSemnaturii()
      preiaTokenSemnatura(a.loc, a.hist)
      // routerul deschide pagina ⇒ adresa nu mai conține tokenul înaintea telemetriei
      if (router) expect([c, a.loc.href.includes(HEX)]).toEqual([c, false])
    }
    expect(['/S', '/s//', '/%73'].every(c => matchRoutes([{ path: '/s' }], c))).toBe(true)   // cazurile din review chiar deschid pagina
  })
  it('main.jsx: tokenul se preia și se șterge din adresă ÎNAINTEA Sentry.init', () => {
    const m = readFileSync(new URL('./main.jsx', import.meta.url), 'utf8')
    const i = m.indexOf('preiaTokenSemnatura(window.location, window.history)')
    expect(i).toBeGreaterThan(0)
    expect(i).toBeLessThan(m.indexOf('Sentry.init('))
  })
  it('pagina nu mai citește fragmentul direct (doar prin preluare)', () => {
    const p = readFileSync(new URL('./SemnaturaPublicPage.jsx', import.meta.url), 'utf8')
    expect(p).toContain('preiaTokenSemnatura(')
    expect(p).not.toMatch(/location\.hash/)
  })
})
