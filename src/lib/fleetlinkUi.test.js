// Teste pentru src/lib/fleetlinkUi.js (textele butonului / jurnalului FleetLink). L05: răspunsul pierdut = necunoscut, nu „eșuat”.
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { TEXT_EROARE, textEroare, textCitire, rezumatRulare, areProbleme, clasificaRaspuns, fmtMoment } from './fleetlinkUi.js'

describe('fleetlinkUi', () => {
  it('fiecare cod din lista albă a jurnalului (CHECK ck_lfr_eroare din 20270302a) are text', () => {
    const mig = readFileSync(fileURLToPath(new URL('../../supabase/migrations/20270302a_logistica_fleetlink.sql', import.meta.url)), 'utf8')
    const chk = mig.slice(mig.indexOf('CONSTRAINT ck_lfr_eroare CHECK ('), mig.indexOf('CONSTRAINT ck_lfr_sqlstate'))
    const coduri = [...chk.matchAll(/'([a-z_]+)'/g)].map(m => m[1]).filter(c => c !== 'eroare')
    expect(coduri.length).toBe(15)
    for (const c of coduri) expect(TEXT_EROARE[c], c).toBeTruthy()
    expect(textEroare('necunoscut_x')).toBe('Eroare (necunoscut_x).')
  })
  it('citirile de verificat: nelegată / ambiguă / suspectă (motiv) au text clar', () => {
    expect(textCitire({ stare: 'nelegata' })).toMatch(/Serie șasiu/)
    expect(textCitire({ stare: 'ambigua' })).toMatch(/mai multe utilaje/)
    expect(textCitire({ stare: 'suspecta', motiv: 'scade' })).toMatch(/mai mici/)
    expect(textCitire({ stare: 'suspecta', motiv: 'altul' })).toBe('citire de verificat')
  })
  it('rezumatul și „are probleme”', () => {
    expect(rezumatRulare(null)).toBe('Nicio sincronizare încă.')
    expect(rezumatRulare({ stare: 'ok', utilaje_citite: 3, noi_valide: 2, suspecte: 1, nelegate: 1 })).toBe('3 utilaje citite · 2 citiri noi intrate în ore · 1 de verificat · 1 serii nelegate')
    expect(rezumatRulare({ stare: 'eroare', eroare: 'token_refuzat' })).toMatch(/refuzat contul/)
    expect(areProbleme({ stare: 'ok', utilaje_citite: 3, noi_valide: 3 })).toBe(false)
    expect(areProbleme({ stare: 'ok', conflicte: 1 })).toBe(true)
    expect(areProbleme({ stare: 'abandonata' })).toBe(true)
  })
  it('clasificarea răspunsului funcției edge', () => {
    expect(clasificaRaspuns(200, { ok: true, contoare: { utilaje_citite: 3, noi_valide: 3 } }).tip).toBe('ok')
    expect(clasificaRaspuns(200, { ok: true, contoare: { utilaje_citite: 3, noi_valide: 2, nelegate: 1 } }).tip).toBe('avertisment')
    expect(clasificaRaspuns(200, { ok: false, eroare: 'flota_refuzata' })).toEqual({ tip: 'eroare', text: TEXT_EROARE.flota_refuzata })
    expect(clasificaRaspuns(409, { error: 'prea_des' }).text).toMatch(/2 minute/)
    expect(clasificaRaspuns(409, { error: 'ocupat' }).text).toMatch(/deja în curs/)
    expect(clasificaRaspuns(403, { error: 'fara_drept' }).tip).toBe('eroare')
    for (const [s, c] of [[500, { error: 'rezultat_necunoscut' }], [0, null], [502, null]]) expect(clasificaRaspuns(s, c).tip).toBe('necunoscut')
  })
  it('momentul în ora României', () => {
    expect(fmtMoment('2026-12-17T05:12:00.000Z')).toMatch(/17\.12\.2026.*07:12/)
    expect(fmtMoment(null)).toBe('—')
    expect(fmtMoment('x')).toBe('—')
  })
})
