// Linkul personal de semnătură (supabase/functions/_shared/semnaturaLink.mjs): token scurt, textul SMS, fragmentul paginii, CORS / redirecționarea
// funcției edge și paritatea cu migrarea 20270308a + domeniul ERP. Valorile așteptate vin din surse independente (Buffer din Node, textul migrării).
import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import {
  tokenInScurt, scurtInToken, linkSemnaturaSms, textSmsSemnatura, tokenDinFragment, cereLinkPersonal, antetCorsPagina, decizieCererePagina,
  SABLON_SMS_SEMNATURA, MARCAJ_LINK, ORIGINE_PAGINA_SEMNATURA, CALE_PAGINA_SEMNATURA,
} from '../supabase/functions/_shared/semnaturaLink.mjs'
import { lungimeGsm, nepermise } from '../supabase/functions/_shared/smsText.mjs'
import { ORIGINE_ERP } from './redari/domeniuPublic.js'

const HEX = ['0'.repeat(64), 'f'.repeat(64), '0123456789abcdef'.repeat(4), 'a1b2c3d4e5f60718293a4b5c6d7e8f90a1b2c3d4e5f60718293a4b5c6d7e8f90']
const b64urlNode = hex => Buffer.from(hex, 'hex').toString('base64url')

describe('token scurt (base64url, 43 de caractere)', () => {
  it('= codarea base64url din Node, pe tokenuri fixe și aleatoare; drumul invers dă tokenul', () => {
    const aleatori = Array.from({ length: 200 }, () => [...crypto.getRandomValues(new Uint8Array(32))].map(b => b.toString(16).padStart(2, '0')).join(''))
    for (const h of [...HEX, ...aleatori]) {
      const s = tokenInScurt(h)
      expect(s).toBe(b64urlNode(h))
      expect(s).toHaveLength(43)
      expect(scurtInToken(s)).toBe(h)
    }
  })
  it('refuză ce nu e token: hex scurt / lung / cu majuscule, base64 cu padding / alt alfabet / formă necanonică', () => {
    for (const x of ['', 'abc', 'A'.repeat(64), '0'.repeat(63), '0'.repeat(65), null, undefined, 12]) expect(tokenInScurt(x)).toBe(null)
    const bun = tokenInScurt(HEX[3])
    expect(scurtInToken(bun + '=')).toBe(null)
    expect(scurtInToken(bun.slice(0, 42))).toBe(null)
    expect(scurtInToken(bun.slice(0, 42) + '+')).toBe(null)
    // ultimul caracter cu biți în plus (forma necanonică a aceluiași token) = refuz, nu „aproape”
    const ultim = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_'
    const i = ultim.indexOf(bun[42])
    expect(scurtInToken(bun.slice(0, 42) + ultim[i + 1])).toBe(null)
  })
})

describe('textul SMS-ului personal', () => {
  it('un singur SMS GSM-7 (≤ 160), linkul pe domeniul ERP, tokenul recuperabil din link', () => {
    for (const h of HEX) {
      const r = textSmsSemnatura(SABLON_SMS_SEMNATURA, h)
      expect(r.ok).toBe(true)
      expect(lungimeGsm(r.text)).toBeLessThanOrEqual(160)
      expect(nepermise(r.text)).toEqual([])
      expect(r.text).not.toContain(MARCAJ_LINK)
      const link = /https:\/\/\S+/.exec(r.text)[0]
      expect(link.startsWith(`${ORIGINE_PAGINA_SEMNATURA}${CALE_PAGINA_SEMNATURA}#`)).toBe(true)
      expect(tokenDinFragment(new URL(link).hash)).toBe(h)
    }
    // '0123456789abcdef' × 4 → base64url calculat de mână (8 octeți = „ASNFZ4mrze8” + continuarea)
    expect(textSmsSemnatura(SABLON_SMS_SEMNATURA, HEX[2]).text).toBe(
      'Gazpet: inregistreaza-ti semnatura in ERP (1 minut): https://pontaj-pro-sooty.vercel.app/s#ASNFZ4mrze8BI0VniavN7wEjRWeJq83vASNFZ4mrze8 Link personal, 7 zile')
  })
  it('refuză orice alt text de lot (chiar cu marcaj) și tokenul invalid — nimic nu pleacă cu marcajul în clar', () => {
    expect(textSmsSemnatura('Test <link>', HEX[0])).toEqual({ ok: false, motiv: 'sablon_necunoscut' })
    expect(textSmsSemnatura(SABLON_SMS_SEMNATURA + ' ', HEX[0]).ok).toBe(false)
    expect(textSmsSemnatura(SABLON_SMS_SEMNATURA, 'x')).toEqual({ ok: false, motiv: 'token_invalid' })
    expect(textSmsSemnatura(SABLON_SMS_SEMNATURA, null).ok).toBe(false)
    expect(cereLinkPersonal(SABLON_SMS_SEMNATURA)).toBe(true)
    expect(cereLinkPersonal('Salut, maine e sedinta')).toBe(false)
  })
  it('PARITATE: șablonul = fn_hr_semnatura_sms_sablon() din migrarea 20270308a (corp și postcondiție)', () => {
    const mig = readFileSync(new URL('../supabase/migrations/20270308a_hr_semnaturi_invitatii_sms.sql', import.meta.url), 'utf8')
    const corp = /CREATE FUNCTION public\.fn_hr_semnatura_sms_sablon\(\)[\s\S]*?SELECT '([^']*)'::text/.exec(mig)
    expect(corp?.[1]).toBe(SABLON_SMS_SEMNATURA)
    expect(mig).toContain(`IS DISTINCT FROM '${SABLON_SMS_SEMNATURA}'`)
    expect(SABLON_SMS_SEMNATURA.split(MARCAJ_LINK)).toHaveLength(2)
  })
  it('PARITATE: domeniul paginii = ORIGINE_ERP (src/redari/domeniuPublic.js)', () => {
    expect(ORIGINE_PAGINA_SEMNATURA).toBe(ORIGINE_ERP)
  })
})

describe('fragmentul paginii /s', () => {
  it('acceptă tokenul scurt (SMS) și forma veche #t=<hex64> (linkurile MP-ului); altceva = null', () => {
    expect(tokenDinFragment('#' + tokenInScurt(HEX[3]))).toBe(HEX[3])
    expect(tokenDinFragment('#t=' + HEX[3])).toBe(HEX[3])
    for (const x of ['', '#', '#t=', '#t=' + HEX[3].toUpperCase(), '#t=' + HEX[3] + 'a', '#' + tokenInScurt(HEX[3]) + 'x', '?t=' + HEX[3], null]) expect(tokenDinFragment(x)).toBe(null)
  })
})

describe('funcția edge instruiri-semnatura-primeste: CORS + redirecționare', () => {
  it('GET → 302 spre pagina din ERP (fără token în Location: fragmentul îl păstrează browserul)', () => {
    const d = decizieCererePagina('GET', null)
    expect(d).toMatchObject({ tip: 'redirect', status: 302 })
    expect(d.antete.Location).toBe('https://pontaj-pro-sooty.vercel.app/s')
  })
  it('OPTIONS / POST: antetele CORS DOAR pentru originea ERP', () => {
    expect(decizieCererePagina('OPTIONS', ORIGINE_ERP)).toMatchObject({ tip: 'optiuni', status: 204, antete: { 'Access-Control-Allow-Origin': ORIGINE_ERP } })
    expect(decizieCererePagina('POST', ORIGINE_ERP).antete['Access-Control-Allow-Origin']).toBe(ORIGINE_ERP)
    for (const o of ['https://evil.example', 'https://pontaj-pro-sooty.vercel.app.evil.example', 'http://pontaj-pro-sooty.vercel.app', null, '']) {
      expect(antetCorsPagina(o)['Access-Control-Allow-Origin']).toBeUndefined()
      expect(decizieCererePagina('POST', o)).toMatchObject({ tip: 'post' })
    }
  })
  it('alte metode → 405', () => {
    for (const m of ['PUT', 'DELETE', 'PATCH']) expect(decizieCererePagina(m, ORIGINE_ERP)).toMatchObject({ tip: 'interzis', status: 405 })
  })
})
