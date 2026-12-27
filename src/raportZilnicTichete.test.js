// mesajTichete: textul de pe ecran din răspunsul fn_raport_zilnic_tichete (20270323a). Așteptările vin din regulile R1–R10 (docs/RAPORT_ZILNIC_TICHETE.md):
// ce a plecat se spune; ce cere omul (fără responsabil, cerere închisă, utilaj fără fișă) e avertisment; o zi trecută nu trimite nimic.
import { describe, it, expect } from 'vitest'
import { mesajTichete } from './raportZilnicTichete.js'

const av = (x = {}) => ({ activ_id: 7, eticheta: 'EX01', tichet: 'nou', tichet_id: 901, numar_tichet: 'TKT-2026-0901', responsabil: true,
  problema: 'noua', problema_id: 300, stare: 'Nefunctional', stare_schimbata: true, ...x })
const rasp = (x = {}) => ({ ok: true, raport_id: 55, zi: 'azi', avarii: [], manuale: [], aprovizionare: { stare: 'fara' }, ...x })

describe('mesajTichete', () => {
  it('tichet nou + problemă nouă + cerere nouă: totul a plecat, fără avertisment', () => {
    const m = mesajTichete(rasp({ avarii: [av()], aprovizionare: { stare: 'noua', numar_tichet: 'TKT-2026-0902', responsabil: true } }))
    expect(m.avert).toBe(false)
    expect(m.text).toContain('1 tichet deschis la Logistică pt. utilaje defecte (TKT-2026-0901)')
    expect(m.text).toContain('1 problemă nouă în Probleme Parc')
    expect(m.text).toContain('Cererea de aprovizionare a plecat la Achiziții (TKT-2026-0902)')
  })
  it('zi trecută: un singur rând informativ, fără avertisment', () => {
    const m = mesajTichete(rasp({ zi: 'trecuta', aprovizionare: { stare: 'zi_trecuta' } }))
    expect(m).toEqual({ text: expect.stringContaining('Zi anterioară'), avert: false })
  })
  it('tichet existent (R5) și notă la problema deschisă (R6): spuse ca atare, nu ca „nou”', () => {
    const m = mesajTichete(rasp({ avarii: [av({ tichet: 'exista', problema: 'nota', responsabil: true })] }))
    expect(m.avert).toBe(false)
    expect(m.text).toContain('EX01: avaria era deja la mecanic')
    expect(m.text).toContain('Notă adăugată la problema deja deschisă (EX01)')
    expect(m.text).not.toContain('tichet deschis la Logistică')
    expect(m.text).not.toContain('FĂRĂ responsabil')
  })
  it('tichet existent FĂRĂ responsabil (verificarea 6.3 r6, P2): NU „deja la mecanic” — avertisment cu „sună-l”', () => {
    const m = mesajTichete(rasp({ avarii: [av({ tichet: 'exista', problema: 'nota', responsabil: false, numar_tichet: 'TKT-2026-0777' })] }))
    expect(m.avert).toBe(true)
    expect(m.text).not.toContain('deja la mecanic')
    expect(m.text).toContain('EX01: există deja un tichet de avarie deschis (TKT-2026-0777), dar FĂRĂ responsabil')
    expect(m.text).toContain('sună-l')
  })
  it('R11: avaria din acest raport închisă de mecanic între timp, raport resalvat → informativ „nu s-a redeschis”, cu îndemnul ✕ din nou; fără avertisment', () => {
    const m = mesajTichete(rasp({ avarii: [av({ deja: true, tichet_inchis: true, responsabil: true })] }))
    expect(m.avert).toBe(false)
    expect(m.text).toContain('EX01 (TKT-2026-0901): avaria raportată din acest raport a fost închisă de mecanic între timp; nu s-a redeschis')
    expect(m.text).toContain('Apasă ✕ din nou')
    expect(m.text).toContain('1 utilaj era deja trimis din acest raport')
    // tichet deschis (nu închis) la reluare → fără acest rând
    expect(mesajTichete(rasp({ avarii: [av({ deja: true, responsabil: true })] })).text).not.toContain('închisă de mecanic')
  })
  it('R11 + fără responsabil (verificarea r63, P2): tichetul închis de mecanic NU mai e „deschis FĂRĂ responsabil” — un singur mesaj, fără contradicție', () => {
    const m = mesajTichete(rasp({ avarii: [av({ deja: true, tichet_inchis: true, responsabil: false })] }))
    expect(m.avert).toBe(false)
    expect(m.text).toContain('a fost închisă de mecanic între timp; nu s-a redeschis')
    expect(m.text).not.toContain('FĂRĂ responsabil')
    expect(m.text).not.toContain('sună la mecanic')
    // același lucru pentru tichetul care exista deja (R5) și e acum închis
    const e = mesajTichete(rasp({ avarii: [av({ deja: true, tichet: 'exista', tichet_inchis: true, responsabil: false, problema: 'nota' })] }))
    expect(e.avert).toBe(false)
    expect(e.text).not.toContain('FĂRĂ responsabil')
    // un tichet DESCHIS fără responsabil rămâne avertisment, și la reluare
    expect(mesajTichete(rasp({ avarii: [av({ deja: true, tichet_inchis: false, responsabil: false })] }))).toMatchObject({ avert: true, text: expect.stringContaining('FĂRĂ responsabil') })
  })
  it('R11b: varianta sigură la reluare — reparat între ✕ și tichete → avertisment, nu succes; „rămâne In service” nu se mai repetă peste el', () => {
    const m = mesajTichete(rasp({ avarii: [av({ tichet: 'reparat_intre_timp', problema: null, numar_tichet: 'TKT-2026-0700', stare: 'In service', stare_schimbata: false })] }))
    expect(m.avert).toBe(true)
    expect(m.text).toContain('EX01: tichetul de avarie (TKT-2026-0700) a fost închis de mecanic DUPĂ ce ai apăsat ✕')
    expect(m.text).toContain('apasă ✕ din nou')
    expect(m.text).not.toContain('rămâne „In service”')
    expect(m.text).not.toContain('tichet deschis la Logistică')
  })
  it('R11b la RELUARE (review r7 P2): „reparat între timp” deja răspuns o dată → același avertisment, nu „era deja trimis” și nu „închisă de mecanic între timp”', () => {
    const m = mesajTichete(rasp({ avarii: [av({ deja: true, tichet_inchis: true, tichet: 'reparat_intre_timp', problema: null, numar_tichet: 'TKT-2026-0700', stare: 'In service', stare_schimbata: false })] }))
    expect(m.avert).toBe(true)
    expect(m.text).toContain('EX01: tichetul de avarie (TKT-2026-0700) a fost închis de mecanic DUPĂ ce ai apăsat ✕')
    expect(m.text).not.toContain('era deja trimis')
    expect(m.text).not.toContain('închisă de mecanic între timp')
    expect(m.text).not.toContain('tichet deschis la Logistică')
  })
  it('R12: necesarul șters din raport → cererea rămâne DESCHISĂ la Achiziții, avertisment (nu se închide singură)', () => {
    const m = mesajTichete(rasp({ aprovizionare: { stare: 'golita', numar_tichet: 'TKT-2026-0902', responsabil: true } }))
    expect(m.avert).toBe(true)
    expect(m.text).toContain('ai șters necesarul din raport, dar cererea de aprovizionare TKT-2026-0902 rămâne DESCHISĂ la Achiziții')
    expect(m.text).toContain('sună la Achiziții')
    expect(mesajTichete(rasp({ aprovizionare: { stare: 'golita', responsabil: false } })).text).toContain('FĂRĂ responsabil')
  })
  it('fără responsabil implicit (R9) și stare rămasă „In service” (R4): avertismente, cu ce are omul de făcut', () => {
    const m = mesajTichete(rasp({ avarii: [av({ responsabil: false, stare: 'In service', stare_schimbata: false })] }))
    expect(m.avert).toBe(true)
    expect(m.text).toContain('FĂRĂ responsabil')
    expect(m.text).toContain('sună la mecanic')
    expect(m.text).toContain('EX01 rămâne „In service” în Logistica')
  })
  it('utilaj fără fișă (R10) → avertisment cu calea manuală', () => {
    const m = mesajTichete(rasp({ manuale: ['Generator vechi'] }))
    expect(m.avert).toBe(true)
    expect(m.text).toContain('„Generator vechi”: utilaj fără fișă')
    expect(m.text).toContain('Raportare problemă')
  })
  it('cerere închisă / ștearsă (R8) → avertisment „sună la Achiziții”; actualizată / neschimbată → informativ', () => {
    expect(mesajTichete(rasp({ aprovizionare: { stare: 'inchisa' } }))).toMatchObject({ avert: true, text: expect.stringContaining('ÎNCHISĂ la Achiziții') })
    expect(mesajTichete(rasp({ aprovizionare: { stare: 'stearsa' } }))).toMatchObject({ avert: true, text: expect.stringContaining('ștearsă') })
    expect(mesajTichete(rasp({ aprovizionare: { stare: 'actualizata', responsabil: true } }))).toEqual({ avert: false, text: '🛒 Cererea de aprovizionare a fost actualizată la Achiziții.' })
    expect(mesajTichete(rasp({ aprovizionare: { stare: 'neschimbata', responsabil: true } }))).toEqual({ avert: false, text: '' })
    expect(mesajTichete(rasp({ aprovizionare: { stare: 'neschimbata', responsabil: false } }))).toMatchObject({ avert: true, text: expect.stringContaining('FĂRĂ responsabil') })
    expect(mesajTichete(rasp({ aprovizionare: { stare: 'noua', responsabil: false } }))).toMatchObject({ avert: true, text: expect.stringContaining('FĂRĂ responsabil') })
  })
  it('reluare (R2): ce era deja trimis se spune o dată, nu ca tichet nou', () => {
    const m = mesajTichete(rasp({ avarii: [av({ deja: true }), av({ activ_id: 8, eticheta: 'PH 01 ABC', numar_tichet: 'TKT-2026-0903' })] }))
    expect(m.text).toContain('1 utilaj era deja trimis din acest raport')
    expect(m.text).toContain('1 tichet deschis la Logistică pt. utilaje defecte (TKT-2026-0903)')
    expect(m.avert).toBe(false)
  })
  it('răspuns pierdut + reluare (R2): tichetul deschis atunci FĂRĂ responsabil și cererea neschimbată fără responsabil rămân avertismente (ecranul nu se închide)', () => {
    const m = mesajTichete(rasp({ avarii: [av({ deja: true, responsabil: false })], aprovizionare: { stare: 'neschimbata', responsabil: false } }))
    expect(m.avert).toBe(true)
    expect(m.text).toContain('tichetul pentru EX01 e deschis FĂRĂ responsabil')
    expect(m.text).toContain('cererea de aprovizionare e deschisă FĂRĂ responsabil')
    expect(m.text).toContain('1 utilaj era deja trimis din acest raport')
    // starea rămasă „In service” nu se mai repetă la reluare (nu e nimic nou), lipsa responsabilului da
    expect(mesajTichete(rasp({ avarii: [av({ deja: true, responsabil: true, stare: 'In service', stare_schimbata: false })] })).avert).toBe(false)
  })
  it('răspuns lipsă / neașteptat → avertisment, nu „succes”', () => {
    expect(mesajTichete(null)).toMatchObject({ avert: true, neasteptat: true })
    expect(mesajTichete({ ok: false })).toMatchObject({ avert: true, neasteptat: true })
  })
  it('răspuns INCOMPLET (r63 P2): { ok: true, zi: "azi" } fără liste / fără aprovizionare, sau zi necunoscută → neașteptat (nu „nimic de spus” + succes)', () => {
    for (const r of [{ ok: true, zi: 'azi' }, { ok: true, zi: 'azi', avarii: [], manuale: [] }, { ok: true, zi: 'azi', avarii: [], aprovizionare: { stare: 'fara' } },
      { ok: true, zi: 'azi', avarii: null, manuale: [], aprovizionare: { stare: 'fara' } }, { ok: true, zi: 'azi', avarii: [], manuale: [], aprovizionare: {} },
      { ok: true, avarii: [], manuale: [], aprovizionare: { stare: 'fara' } }, { ok: true, zi: 'maine', avarii: [], manuale: [], aprovizionare: { stare: 'fara' } }]) {
      expect(mesajTichete(r)).toMatchObject({ avert: true, neasteptat: true, text: expect.stringContaining('Răspuns neașteptat') })
    }
    // forma completă fără nimic de raportat = succes tăcut (nu neașteptat); zi trecută rămâne informativă
    expect(mesajTichete(rasp())).toEqual({ text: '', avert: false })
    expect(mesajTichete({ ok: true, zi: 'trecuta' })).toMatchObject({ avert: false })
    expect(mesajTichete(rasp()).neasteptat).toBeUndefined()
  })
})
