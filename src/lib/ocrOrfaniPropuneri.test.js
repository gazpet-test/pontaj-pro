import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { acumuleazaLotOcr, lotFaraProgres, rezumatGol, ETICHETE_STARE_OCR, interpreteazaSondaOcr, raspunsDoarPropunere, VERSIUNE_OCR_MINIMA, SLUG_OCR } from './ocrOrfaniPropuneri.js'

const radacina = fileURLToPath(new URL('../../', import.meta.url))
const citeste = p => readFileSync(radacina + p, 'utf8')

// răspunsul edge-ului v6 (doar propunere) pentru un lot
const lotV6 = {
  success: true,
  summary: { total: 3, plates_detected: 2, propuse: 1, fara_candidata: 1, fara_alimentare: 0, conflicte: 0, errors: 1, matched: 0 },
  results: [
    { msg_id: 1, placuta: 'XX 00 AAA', confidence: 0.97, stare: 'propus', matched_alim_id: null, alimentare_candidata: { id: 10, data_alimentare: '2026-10-02', cantitate_litri: 120.5, distanta_zile: 0 } },
    { msg_id: 2, placuta: 'XX 00 AAA', confidence: 0.9, stare: 'fara_candidata', matched_alim_id: null, alimentare_candidata: null, candidati_echivalenti: 2 },
    { msg_id: 3, placuta: null, confidence: 0, stare: 'esuat', matched_alim_id: null, alimentare_candidata: null, error: 'parse_failed' },
  ],
  meta: { cost_usd: 0.00006, versiune: 6, doar_propunere: true },
}
// răspunsul edge-ului VECHI (v5): fără `propuse`, `stare`, `fara_candidata`
const lotV5 = { success: true, summary: { total: 2, plates_detected: 1, matched: 1, errors: 0 }, results: [{ msg_id: 4, placuta: 'XX 00 AAA', confidence: 0.9, matched_alim_id: 10 }], meta: { cost_usd: 0.00004 } }

describe('acumuleazaLotOcr', () => {
  it('adună loturile v6 și păstrează detaliile pentru tabel', () => {
    const a = acumuleazaLotOcr(acumuleazaLotOcr(rezumatGol(), lotV6), lotV6)
    expect(a).toMatchObject({ total: 6, plates_detected: 4, propuse: 2, fara_candidata: 2, conflicte: 0, errors: 2, batches: 2 })
    expect(a.cost_usd).toBeCloseTo(0.00012, 10)
    expect(a.details).toHaveLength(6)
    expect(a.details[0].alimentare_candidata.id).toBe(10)
  })
  it('fara_candidata din ecran = candidată neclară + nicio alimentare în fereastră', () => {
    const a = acumuleazaLotOcr(rezumatGol(), { summary: { total: 2, fara_candidata: 1, fara_alimentare: 1 }, results: [] })
    expect(a.fara_candidata).toBe(2)
  })
  it('edge vechi (fără cheile v6) → 0, nu NaN; nimic declarat propus', () => {
    const a = acumuleazaLotOcr(rezumatGol(), lotV5)
    expect(a).toMatchObject({ total: 2, plates_detected: 1, propuse: 0, fara_candidata: 0, conflicte: 0, errors: 0, batches: 1 })
    expect(Number.isNaN(a.cost_usd)).toBe(false)
    expect(a.details).toHaveLength(1)
  })
  it('răspuns fără summary / results / meta nu aruncă și nu strică acumulatorul', () => {
    const acc = acumuleazaLotOcr(rezumatGol(), lotV6)
    const a = acumuleazaLotOcr(acc, {})
    expect(a).toMatchObject({ total: 3, propuse: 1, batches: 2 })
    expect(a.details).toHaveLength(3)
    expect(acc.batches).toBe(1)  // nemutat
  })
  it('cost nenumeric (text, null) nu devine NaN', () => {
    const a = acumuleazaLotOcr(rezumatGol(), { summary: { total: '1', propuse: 'x' }, meta: { cost_usd: null }, results: [] })
    expect(a.total).toBe(1); expect(a.propuse).toBe(0); expect(a.cost_usd).toBe(0)
  })
})

describe('lotFaraProgres', () => {
  it('doar conflicte / erori de scriere = fără progres (bucla se oprește)', () => {
    expect(lotFaraProgres({ summary: { total: 2 }, results: [{ stare: 'conflict' }, { stare: 'eroare' }] })).toBe(true)
  })
  it('un mesaj scos din coadă (propus, no_match, esuat) = progres', () => {
    for (const stare of ['propus', 'fara_candidata', 'fara_alimentare', 'fara_vehicul', 'fara_placuta', 'esuat']) {
      expect(lotFaraProgres({ summary: { total: 2 }, results: [{ stare: 'conflict' }, { stare }] })).toBe(false)
    }
  })
  it('lot gol sau edge vechi (fără stare) = nu e „fără progres”', () => {
    expect(lotFaraProgres({ summary: { total: 0 }, results: [] })).toBe(false)
    expect(lotFaraProgres(lotV5)).toBe(false)
    expect(lotFaraProgres(null)).toBe(false)
    expect(lotFaraProgres({ summary: { total: 1 } })).toBe(false)
  })
})

describe('interpreteazaSondaOcr (poarta de versiune a edge-ului)', () => {
  it('v6: 200 + contract → ok', () => {
    expect(interpreteazaSondaOcr(200, { versiune: 6, doar_propunere: true })).toEqual({ stare: 'ok', versiune: 6 })
    expect(interpreteazaSondaOcr('200', { versiune: 7, doar_propunere: true }).stare).toBe('ok')
  })
  it('v5 (poarta): 401 / 403 → vechi (butonul rămâne dezactivat)', () => {
    expect(interpreteazaSondaOcr(401, { error: 'Neautorizat' }).stare).toBe('vechi')
    expect(interpreteazaSondaOcr(403, null).stare).toBe('vechi')
  })
  it('404 (slug-ul nou nepublicat încă) → lipsa, cu numele slug-ului în detaliu', () => {
    const r = interpreteazaSondaOcr(404, { message: 'not found' })
    expect(r.stare).toBe('lipsa'); expect(r.detaliu).toContain(SLUG_OCR)
  })
  it('slug-ul chemat de ecran e cel nou, nu cel vechi (v5 atașa automat)', () => {
    expect(SLUG_OCR).toBe('wa-ocr-propuneri')
    const modal = citeste('src/ImportWhatsAppModal.jsx')
    expect(modal).not.toMatch(/invoke\(\s*['"]detect_plate_orphan_msgs['"]/)
    expect(modal).toMatch(/invoke\(SLUG_OCR\)/)
    // și handler-ul noului slug jurnalizează consumul sub același nume
    expect(citeste('supabase/functions/wa-ocr-propuneri/handler.ts')).toMatch(/export const SLUG = 'wa-ocr-propuneri'/)
    // slug-ul vechi e doar stub 410
    expect(citeste('supabase/functions/detect_plate_orphan_msgs/index.ts')).toMatch(/status: 410/)
  })
  it('200 fără contract sau cu versiune mică → vechi; alte stări → eroare', () => {
    expect(interpreteazaSondaOcr(200, {}).stare).toBe('vechi')
    expect(interpreteazaSondaOcr(200, { versiune: 5, doar_propunere: true }).stare).toBe('vechi')
    expect(interpreteazaSondaOcr(200, { versiune: 6, doar_propunere: 'da' }).stare).toBe('vechi')
    expect(interpreteazaSondaOcr(200, null).stare).toBe('vechi')
    expect(interpreteazaSondaOcr(500, null).stare).toBe('eroare')
    expect(interpreteazaSondaOcr(undefined, null).stare).toBe('eroare')
  })
  it('versiunea minimă cerută de ecran = cea exportată de handler.ts (paritate textuală)', () => {
    const h = citeste('supabase/functions/wa-ocr-propuneri/handler.ts')
    const m = /export const VERSIUNE = (\d+)/.exec(h)
    expect(m).not.toBeNull()
    expect(Number(m[1])).toBe(VERSIUNE_OCR_MINIMA)
  })
})

describe('raspunsDoarPropunere (a doua plasă, pe fiecare lot)', () => {
  it('acceptă doar meta.doar_propunere === true cu versiune ≥ minimă', () => {
    expect(raspunsDoarPropunere(lotV6)).toBe(true)
    expect(raspunsDoarPropunere(lotV5)).toBe(false)
    expect(raspunsDoarPropunere({ meta: { doar_propunere: true, versiune: 5 } })).toBe(false)
    expect(raspunsDoarPropunere({ meta: { doar_propunere: 'true', versiune: 6 } })).toBe(false)
    expect(raspunsDoarPropunere(null)).toBe(false)
    expect(raspunsDoarPropunere({ summary: { total: 0 } })).toBe(false)
  })
})

describe('paritate L19: lista deciziilor OCR manuale e aceeași în edge și în ecran', () => {
  it('OCR_DECIZII_MANUALE identic în handler.ts și ImportWhatsAppModal.jsx', () => {
    const lista = text => {
      const m = /OCR_DECIZII_MANUALE = \[([^\]]*)\]/.exec(text)
      expect(m).not.toBeNull()
      return m[1].split(',').map(s => s.trim().replace(/^['"]|['"]$/g, '')).filter(Boolean).sort()
    }
    const edge = lista(citeste('supabase/functions/wa-ocr-propuneri/handler.ts'))
    const ecran = lista(citeste('src/ImportWhatsAppModal.jsx'))
    expect(edge).toEqual(['accepted_manual', 'rejected_manual'])
    expect(ecran).toEqual(edge)
  })
})

describe('ETICHETE_STARE_OCR', () => {
  it('are o etichetă pentru fiecare stare a edge-ului v6', () => {
    const stari = ['propus', 'fara_candidata', 'fara_alimentare', 'fara_vehicul', 'fara_placuta', 'esuat', 'conflict', 'eroare']
    for (const s of stari) expect(typeof ETICHETE_STARE_OCR[s]).toBe('string')
    expect(Object.keys(ETICHETE_STARE_OCR).sort()).toEqual(stari.slice().sort())
  })
})
