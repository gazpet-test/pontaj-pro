// HR „Conturi portal”: starea REALĂ a creării (sonda spre portal-cont-creeaza, fără rezervare). Așteptările vin din edge-ul REAL
// (supabase/functions/_shared/portalContCreare.mjs, rulat aici cu baza „otrăvită”), nu din logica testată (L25).
import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { clasificaSonda, stareCreare, corpEroare, SONDA_CREARE, MOTIVE_CREARE, actiuni } from './hrConturiLogica.js'
import { trateazaCreare } from '../../supabase/functions/_shared/portalContCreare.mjs'

const ECRAN = readFileSync(join(__dirname, '..', 'HrConturiPortal.jsx'), 'utf8').replace(/\r/g, '')

// edge-ul real; orice atingere a bazei (service_role sau JWT-ul HR) e numărată și aruncă
function edgeReal(comutator, cuJwt = true) {
  const atingeri = []
  const otrava = nume => new Proxy({}, { get: (_, k) => { atingeri.push(`${nume}.${String(k)}`); return () => { throw new Error('baza atinsa') } } })
  const invoke = async (fn, { body }) => {
    expect(fn).toBe('portal-cont-creeaza')
    const req = new Request('https://x/functions/v1/portal-cont-creeaza', { method: 'POST', body: JSON.stringify(body),
      headers: { 'content-type': 'application/json', ...(cuJwt ? { authorization: 'Bearer jwt.hr' } : {}) } })
    const resp = await trateazaCreare(req, { sb: otrava('sb'), sbUtilizator: () => otrava('utilizator'),
      env: k => (k === 'PORTAL_CONT_CREARE_ACTIV' ? comutator : '') })
    // ca supabase.functions.invoke: non-2xx = FunctionsHttpError cu Response-ul (necitit) în context
    return resp.ok ? { data: await resp.json(), error: null } : { data: null, error: { name: 'FunctionsHttpError', context: resp } }
  }
  return { atingeri, client: { functions: { invoke } } }
}

describe('starea reala a crearii (sonda, fara rezervare)', () => {
  it('comutator oprit / lipsa -> oprit; pornit -> activ; edge-ul nu atinge baza in niciun caz', async () => {
    const oprit = edgeReal(undefined), nu = edgeReal('nu'), pornit = edgeReal('da')
    expect(await stareCreare(oprit.client)).toBe('oprit')
    expect(await stareCreare(nu.client)).toBe('oprit')
    expect(await stareCreare(pornit.client)).toBe('activ')
    expect([...oprit.atingeri, ...nu.atingeri, ...pornit.atingeri]).toEqual([])
  })
  it('fara sesiune (401) = necunoscut, nu activ', async () => {
    const e = edgeReal('da', false)
    expect(await stareCreare(e.client)).toBe('necunoscut')
    expect(e.atingeri).toEqual([])
  })
  it('sonda nu are provisioning_id (altfel edge-ul ar citi rezervarea / ar crea)', () => {
    expect(SONDA_CREARE).toEqual({ sonda: true })
    expect(Object.isFrozen(SONDA_CREARE)).toBe(true)
  })
  it('nepublicat (404) / retea / 5xx / 2xx neasteptat / corp ilizibil', async () => {
    const ctx = st => ({ status: st })
    expect(clasificaSonda({ error: { context: ctx(404) } }, null)).toBe('nepublicat')
    expect(clasificaSonda({ error: { context: ctx(503) } }, null)).toBe('necunoscut')
    expect(clasificaSonda({ error: { context: ctx(503) } }, { ok: false, eroare: 'necunoscut' })).toBe('necunoscut')
    expect(clasificaSonda({ error: { context: ctx(400) } }, { ok: false, eroare: 'altceva' })).toBe('necunoscut')
    expect(clasificaSonda({ error: { context: ctx(500) } }, { ok: false, eroare: 'cerere' })).toBe('necunoscut')
    expect(clasificaSonda({ data: { ok: true }, error: null }, null)).toBe('necunoscut')
    expect(clasificaSonda(null, null)).toBe('necunoscut')
    expect(await corpEroare({ status: 503, json: async () => { throw new Error('x') } })).toBe(null)
    expect(await corpEroare(undefined)).toBe(null)
    expect(await stareCreare({ functions: { invoke: async () => { throw new TypeError('Failed to fetch') } } })).toBe('necunoscut')
    expect(await stareCreare({ functions: { invoke: async () => ({ data: null, error: { name: 'FunctionsFetchError', context: {} } }) } })).toBe('necunoscut')
    for (const k of ['verificare', 'oprit', 'nepublicat', 'necunoscut']) expect(MOTIVE_CREARE[k]).toMatch(/\S/)
  })
  it('fara sonda activa butonul de creare e oprit', () => {
    const r = { employee_id: 1, eligibil: true, propunere_id: 3, dispozitive: [] }
    expect(actiuni(r).creeaza).toBe(false)
    expect(actiuni(r, false, true).creeaza).toBe(true)
  })
  it('ecranul verifica starea INAINTEA cheii si a rezervarii; constanta veche nu mai exista', () => {
    const corp = ECRAN.slice(ECRAN.indexOf('const creeaza = async'), ECRAN.indexOf('const emiteCod'))
    const i = corp.indexOf('await verificaCreare()')
    expect(i).toBeGreaterThan(-1)
    expect(i).toBeLessThan(corp.indexOf('cheieCreare('))
    expect(i).toBeLessThan(corp.indexOf("'fn_portal_cont_pregateste'"))
    expect(ECRAN).not.toMatch(/CREARE_ACTIVA/)
  })
})
