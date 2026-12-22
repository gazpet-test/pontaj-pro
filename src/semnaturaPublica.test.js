// Pagina publică /s (SemnaturaPublicPage.jsx): verificarea desenului și citirea răspunsului funcției edge (semnaturaPublicaLogica.js).
import { describe, expect, it } from 'vitest'
import { desenSuficient, citesteRaspuns, MIN_PUNCTE } from './semnaturaPublicaLogica.js'

const raspuns = (status, corp) => new Response(typeof corp === 'string' ? corp : JSON.stringify(corp), { status })

describe('desenSuficient', () => {
  it('cere cel puțin 25 de puncte ȘI 8% din lățimea chenarului', () => {
    expect(desenSuficient({ puncte: MIN_PUNCTE, minX: 100, maxX: 172 }, 900)).toBe(true)
    expect(desenSuficient({ puncte: MIN_PUNCTE - 1, minX: 100, maxX: 500 }, 900)).toBe(false)
    expect(desenSuficient({ puncte: 200, minX: 100, maxX: 171 }, 900)).toBe(false)
  })
  it('chenar gol sau date lipsă = insuficient (nu „trimite”)', () => {
    for (const d of [null, {}, { puncte: 0, minX: Infinity, maxX: -Infinity }, { puncte: 50, minX: NaN, maxX: 500 }]) expect(desenSuficient(d, 900)).toBe(false)
    expect(desenSuficient({ puncte: 50, minX: 0, maxX: 500 }, 0)).toBe(false)
  })
})

describe('citesteRaspuns', () => {
  it('ok doar cu HTTP 2xx ȘI ok: true; mesajul serverului se păstrează', async () => {
    expect(await citesteRaspuns(raspuns(200, { ok: true, mesaj: 'Mulțumim! Semnătura a fost primită.' }))).toEqual({ ok: true, mesaj: 'Mulțumim! Semnătura a fost primită.' })
    expect((await citesteRaspuns(raspuns(500, { ok: true, mesaj: 'x' }))).ok).toBe(false)
  })
  it('refuzul serverului (link expirat / folosit) se arată cu mesajul lui', async () => {
    expect(await citesteRaspuns(raspuns(400, { ok: false, mesaj: 'Linkul nu mai este valabil.' }))).toEqual({ ok: false, mesaj: 'Linkul nu mai este valabil.' })
  })
  it('corp ilizibil / fără mesaj = eroare cu text generic, nu „trimis”', async () => {
    for (const r of [raspuns(200, 'nu e json'), raspuns(200, { ok: 'da' }), raspuns(502, '')]) {
      const x = await citesteRaspuns(r)
      expect(x.ok).toBe(false)
      expect(x.mesaj).toMatch(/neașteptat/)
    }
  })
})
