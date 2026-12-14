import { describe, it, expect } from 'vitest'
import { activStationar, statusDocumentActiv, filtreazaAlerteActiveStationare, STARI_STATIONAR } from './logisticaActivStationar.js'
import { readFileSync } from 'node:fs'
import { alerteFlota, SELECT_ADMIN } from '../adminAlerte.js'

// Valorile vin din CHECK-ul logistica_active_stare_check ('Functional' | 'Nefunctional' | 'In service')
// și din variantele vechi pe care StareBadge din Logistica.jsx le afișează ca „În service”.
describe('activStationar', () => {
  it('nefuncțional și în service = staționar (inclusiv variantele vechi și spații / litere mari)', () => {
    for (const stare of ['Nefunctional', 'In service', 'In_service', 'Service', ' NEFUNCTIONAL ', 'in service'])
      expect(activStationar({ id: 1, stare })).toBe(true)
  })
  it('funcțional, lipsă sau necunoscut = în uz (alertele rămân)', () => {
    for (const a of [{ stare: 'Functional' }, { stare: null }, { stare: '' }, {}, { stare: 'Vandut' }, { stare: 5 }, null, undefined])
      expect(activStationar(a)).toBe(false)
  })
})

describe('statusDocumentActiv', () => {
  const stationar = { id: 7, stare: 'In service' }
  it('expirat / expiră la un activ staționar devine eticheta neutră', () => {
    for (const s of ['expirat', 'expira_30z', 'expira_90z']) expect(statusDocumentActiv(s, stationar)).toBe('stationar')
  })
  it('documentul în regulă rămâne „ok”, iar la activ în uz statusul nu se schimbă', () => {
    expect(statusDocumentActiv('ok', stationar)).toBe('ok')
    expect(statusDocumentActiv('expirat', { stare: 'Functional' })).toBe('expirat')
    expect(statusDocumentActiv('expirat', null)).toBe('expirat')  // utilaj lipsă din listă: nu ascundem
  })
})

describe('filtreazaAlerteActiveStationare', () => {
  const active = [{ id: 1, stare: 'Functional' }, { id: 2, stare: 'Nefunctional' }, { id: 3, stare: 'In service' }]
  const alerte = [
    { tip: 'revizie_km', asset_id: 1, nivel: 'critic' },
    { tip: 'revizie_data', asset_id: 2, nivel: 'critic' },
    { tip: 'revizie_ore', asset_id: '3', nivel: 'urgent' },  // id ca text: tot se potrivește
    { tip: 'telemetrie_veche', asset_id: null, nivel: 'aproape' },
    { tip: 'revizie_km', asset_id: 99, nivel: 'urgent' },    // activ necunoscut: rămâne
  ]
  it('scoate doar alertele activelor staționare', () => {
    expect(filtreazaAlerteActiveStationare(alerte, active).map(a => a.asset_id)).toEqual([1, null, 99])
  })
  it('lista de active încă neîncărcată sau fără staționare = alertele neatinse', () => {
    expect(filtreazaAlerteActiveStationare(alerte, [])).toBe(alerte)
    expect(filtreazaAlerteActiveStationare(alerte, undefined)).toBe(alerte)
    expect(filtreazaAlerteActiveStationare(alerte, [{ id: 1, stare: 'Functional' }])).toBe(alerte)
  })
  it('intrare invalidă = listă goală, nu eroare', () => {
    expect(filtreazaAlerteActiveStationare(null, active)).toEqual([])
  })
})

describe('Administrator → Alerte (flotă)', () => {
  const today = '2026-12-11'
  it('documentele expirate ale activelor nefuncționale / în service nu mai sunt alerte', () => {
    const docs = [1, 2, 3, 4].map(id => ({ id, active_id: id, data_expirare: '2026-12-01' }))
    const assets = [{ id: 1, stare: 'Functional' }, { id: 2, stare: 'Nefunctional' }, { id: 3, stare: 'In service' }, { id: 4 }]
    expect(alerteFlota(docs, assets, [], today).map(r => r.id)).toEqual(['flota:1', 'flota:4'])
  })
  it('proiecția citește coloana stare', () => {
    expect(SELECT_ADMIN.logistica_active.split(',')).toContain('stare')
  })
})

describe('paritate cu SQL (v_kpi_logistica, migrarea 20270222a)', () => {
  it('lista stărilor „staționar” din view e identică cu cea din ecran', () => {
    const sql = readFileSync(new URL('../../supabase/migrations/20270222a_logistica_kpi_fara_stationare.sql', import.meta.url), 'utf8')
    const m = sql.match(/lower\(btrim\(COALESCE\(a\.stare, ''::text\)\)\) = ANY \(ARRAY\[([^\]]+)\]\)/)
    expect(m).toBeTruthy()
    const dinSql = [...m[1].matchAll(/'([^']*)'::text/g)].map(x => x[1]).sort()
    expect(dinSql).toEqual([...STARI_STATIONAR].sort())
  })
  it('comportament: pentru valorile permise de CHECK, aceeași decizie ca regula SQL (lower(btrim(stare)) ∈ listă)', () => {
    const sqlStationar = (v) => STARI_STATIONAR.has(String(v).trim().toLowerCase())
    // aceleași trei cazuri ca proba SQL (supabase/tests/20270222a_…_proba.sql), care le trece prin view-ul real: Functional numărat, celelalte nu
    for (const v of ['Functional', 'Nefunctional', 'In service']) expect(activStationar({ stare: v })).toBe(sqlStationar(v))
    expect(['Functional', 'Nefunctional', 'In service'].filter(v => activStationar({ stare: v }))).toEqual(['Nefunctional', 'In service'])
  })
})
