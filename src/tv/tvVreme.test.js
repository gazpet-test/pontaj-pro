// Avertizarea de ploaie pe 3 zile (tvVreme.js). Date sintetice. Așteptările sunt scrise de mână (calendarul: 31.12.2026 e joi,
// 01.01.2027 vineri, 02.01 sâmbătă, 03.01 duminică), nu calculate cu codul testat (L25).
import { describe, it, expect } from 'vitest'
import { avertizarePloaie, plouaInZi, listaZile, numeZi, dataPrognozei, PRAG_PROB_PLOAIE, PRAG_MM_CU_PROB, PRAG_MM_SIGUR, ZILE_AVERTIZARE, VECHIME_MAX_VREME_ORE, ORA_TOLERANTA_IERI } from './tvVreme.js'

const ACUM = new Date('2026-12-31T10:00:00+02:00')          // joi, 10:00 ora României
const PROASPAT = '2026-12-31T07:30:00+02:00'
const zi = (data, prob, precip_mm, extra = {}) => ({ data, prob, precip_mm, rafale_kph: 30, vreme: 'Cloudy', icon: 'cloudy.png', min: -2, max: 4, ...extra })
const uscat = () => [zi('2026-12-31', 10, 0), zi('2027-01-01', 10, 0), zi('2027-01-02', 20, 0.2), zi('2027-01-03', 0, 0), zi('2027-01-04', 90, 8)]
const rand = (prognoza, actualizat_la = PROASPAT) => ({ site_id: 1, curent: { temp: 2 }, prognoza, alerte: [], actualizat_la })

describe('pragurile (constante numite)', () => {
  it('valorile propuse în cerere', () => {
    expect([PRAG_PROB_PLOAIE, PRAG_MM_CU_PROB, PRAG_MM_SIGUR, ZILE_AVERTIZARE, VECHIME_MAX_VREME_ORE, ORA_TOLERANTA_IERI]).toEqual([60, 1, 5, 3, 6, 2])
  })
  it('plouă = prob ≥ 60 și ≥ 1 mm, sau ≥ 5 mm; granițele exacte', () => {
    expect(plouaInZi({ prob: 60, precip_mm: 1 })).toBe(true)
    expect(plouaInZi({ prob: 59, precip_mm: 1 })).toBe(false)
    expect(plouaInZi({ prob: 60, precip_mm: 0.9 })).toBe(false)
    expect(plouaInZi({ prob: 10, precip_mm: 5 })).toBe(true)
    expect(plouaInZi({ prob: 10, precip_mm: 4.9 })).toBe(false)
    expect(plouaInZi({ prob: null, precip_mm: 5 })).toBe(true)             // 5 mm ajung singuri
    expect(plouaInZi({ prob: '70', precip_mm: '2' })).toBe(true)
  })
  it('o cifră lipsă / text / gol = NU se poate spune (null), niciodată „nu plouă”', () => {
    for (const z of [{ prob: 80, precip_mm: null }, { prob: null, precip_mm: 0 }, {}, { prob: '', precip_mm: '' }, { prob: 'n/a', precip_mm: 2 }, { prob: 70, precip_mm: true }, { prob: ' ', precip_mm: 0 }]) {
      expect(plouaInZi(z)).toBe(null)
    }
  })
})

describe('avertizarePloaie', () => {
  it('ploaie vineri și sâmbătă: mesajul cerut, zilele după DATĂ', () => {
    const p = avertizarePloaie(rand([zi('2026-12-31', 0, 0), zi('2027-01-01', 80, 3), zi('2027-01-02', 20, 6), zi('2027-01-03', 30, 0.5)]), ACUM)
    expect(p.stare).toBe('ploaie')
    expect(p.mesaj).toBe('Ploaie vineri și sâmbătă: pregătiți lucrări în atelier / interior.')
    expect(p.zilePloaie).toEqual(['2027-01-01', '2027-01-02'])
    expect(p.zile.map(z => z.data)).toEqual(['2027-01-01', '2027-01-02', '2027-01-03'])
    expect(p.nota).toBe(null)
  })
  it('ordinea din listă nu contează; prognoza fără ziua de azi (începe mâine) se citește corect', () => {
    const p = avertizarePloaie(rand([zi('2027-01-03', 90, 9), zi('2027-01-01', 0, 0), zi('2027-01-02', 0, 0)]), ACUM)
    expect(p.stare).toBe('ploaie')
    expect(p.mesaj).toBe('Ploaie duminică: pregătiți lucrări în atelier / interior.')
  })
  it('ziua a 4-a (în afara celor 3) nu declanșează avertizarea; toate complete și proaspete = „fără ploaie”', () => {
    const p = avertizarePloaie(rand(uscat()), ACUM)
    expect(p.stare).toBe('fara')
    expect(p.mesaj).toBe('Fără ploaie semnificativă în următoarele 3 zile.')
  })
  it('vremea neurmărită (fără rând) = stare separată, fără mesaj', () => {
    expect(avertizarePloaie(null, ACUM)).toMatchObject({ stare: 'neurmarit', mesaj: null })
  })
  it('prognoza lipsă / goală / neîn listă = „lipsește”, nu „fără ploaie”', () => {
    for (const prognoza of [null, undefined, [], 'text', [{ data: 'ieri' }]]) {
      const p = avertizarePloaie(rand(prognoza), ACUM)
      expect(p.stare).toBe('necunoscut')
      expect(p.mesaj).toBe('Prognoza pe următoarele zile lipsește: nu se poate spune dacă plouă.')
    }
  })
  // r2 (P1): actualizat_la se rescrie la 2 ore cu vremea CURENTĂ, prognoza doar de 4 ori pe zi → actualizat_la NU dovedește prognoza.
  // Dovada e prognoza[0].data (ziua în care a fost luată): = azi; între 00:00 și 02:00 și ieri; altfel „nu se poate spune”.
  it('P1: prognoza luată IERI, cu rândul rescris acum 30 de minute (doar vremea curentă) = necunoscut, cu data prognozei', () => {
    const deIeri = [zi('2026-12-30', 0, 0), ...uscat()]
    const p = avertizarePloaie(rand(deIeri, '2026-12-31T09:30:00+02:00'), ACUM)
    expect(p.stare).toBe('necunoscut')
    expect(p.mesaj).toBe('Prognoza e veche (din 30.12.2026): nu se poate spune dacă plouă.')
    expect(p.dataPrognoza).toBe('2026-12-30')
    expect(p.mesaj).not.toMatch(/\d\d:\d\d/)                                   // fără oră pretinsă pentru prognoză
  })
  it('P1: prognoza luată AZI e valabilă oricât de vechi ar fi actualizat_la (ora e doar a vremii curente); fără actualizat_la la fel', () => {
    for (const a of ['2026-12-30T20:00:00+02:00', null, 'nu e dată']) {
      const p = avertizarePloaie(rand(uscat(), a), ACUM)
      expect(p.stare).toBe('fara')
      expect(p.dataPrognoza).toBe('2026-12-31')
    }
  })
  it('P1: între 00:00 și 02:00 se acceptă și prognoza de ieri; de la 02:00 nu; prognoza „de mâine” (ceas greșit) nu', () => {
    const deIeri = ['2026-12-31', '2027-01-01', '2027-01-02', '2027-01-03', '2027-01-04'].map(d => zi(d, 10, 0))   // luată 31.12, uscată
    expect(avertizarePloaie(rand(deIeri), new Date('2027-01-01T00:00:00+02:00')).stare).toBe('fara')
    expect(avertizarePloaie(rand(deIeri), new Date('2027-01-01T01:59:00+02:00')).stare).toBe('fara')
    const la2 = avertizarePloaie(rand(deIeri), new Date('2027-01-01T02:00:00+02:00'))
    expect(la2.stare).toBe('necunoscut')
    expect(la2.mesaj).toBe('Prognoza e veche (din 31.12.2026): nu se poate spune dacă plouă.')
    // vara (UTC+3): 01:30 ora României = 22:30 UTC — tot în fereastră
    const vara = [zi('2027-07-01', 0, 0), zi('2027-07-02', 0, 0), zi('2027-07-03', 0, 0), zi('2027-07-04', 0, 0), zi('2027-07-05', 0, 0)]
    expect(avertizarePloaie(rand(vara), new Date('2027-07-01T22:30:00Z')).stare).toBe('fara')
    expect(avertizarePloaie(rand(vara), new Date('2027-07-01T23:00:00Z')).stare).toBe('necunoscut')
    // prima zi = mâine (nu e dovadă de „azi”)
    expect(avertizarePloaie(rand(uscat().slice(1)), ACUM).stare).toBe('necunoscut')
  })
  it('P1: fără dată validă pe prima zi, sau o zi ÎNAINTEA primei (ordine neașteptată) = nu se poate spune', () => {
    const faraData = avertizarePloaie(rand([{ prob: 0, precip_mm: 0 }, ...uscat()]), ACUM)
    expect(faraData.stare).toBe('necunoscut')
    expect(faraData.mesaj).toBe('Prognoza nu are data zilei în care a fost luată: nu se poate spune dacă plouă.')
    expect(dataPrognozei(rand([zi('2026-12-31', 0, 0), zi('2026-12-30', 0, 0)]))).toBe(null)
    expect(dataPrognozei(rand(uscat()))).toBe('2026-12-31')
    expect(dataPrognozei(null)).toBe(null)
  })
  it('prognoza care nu s-a mai reîmprospătat (prima zi e de acum 3 zile), deși rândul e proaspăt = veche', () => {
    const vechi = [zi('2026-12-28', 0, 0), zi('2026-12-29', 0, 0), zi('2026-12-30', 0, 0), zi('2026-12-31', 0, 0), zi('2027-01-01', 0, 0), zi('2027-01-02', 0, 0), zi('2027-01-03', 0, 0)]
    const p = avertizarePloaie(rand(vechi), ACUM)
    expect(p.stare).toBe('necunoscut')
    expect(p.mesaj).toBe('Prognoza e veche (din 28.12.2026): nu se poate spune dacă plouă.')
    expect(avertizarePloaie(rand(vechi.slice(3)), ACUM).stare).toBe('fara')     // luată azi
  })
  it('zi lipsă, zi cu o cifră lipsă sau zi de două ori = incompletă, numită; niciodată „fără ploaie”', () => {
    const azi = zi('2026-12-31', 0, 0)                                          // prognoza luată azi (dovada de prospețime)
    const lipsa = avertizarePloaie(rand([azi, zi('2027-01-01', 0, 0), zi('2027-01-02', 0, 0)]), ACUM)
    expect(lipsa).toMatchObject({ stare: 'necunoscut', mesaj: 'Prognoza e incompletă pentru duminică: nu se poate spune dacă plouă.' })
    expect(lipsa.zile[2].lipsa).toBe(true)
    const faraCifra = avertizarePloaie(rand([azi, zi('2027-01-01', 0, 0), zi('2027-01-02', null, 0), zi('2027-01-03', 0, null)]), ACUM)
    expect(faraCifra.mesaj).toBe('Prognoza e incompletă pentru sâmbătă și duminică: nu se poate spune dacă plouă.')
    const dubla = avertizarePloaie(rand([azi, zi('2027-01-01', 0, 0), zi('2027-01-01', 0, 0), zi('2027-01-02', 0, 0), zi('2027-01-03', 0, 0)]), ACUM)
    expect(dubla.mesaj).toBe('Prognoza e incompletă pentru vineri: nu se poate spune dacă plouă.')
  })
  it('oricare cifră ștearsă din oricare zi a unei prognoze „fără ploaie” scoate concluzia „fără ploaie”', () => {
    for (let i = 1; i <= 3; i++) {
      for (const camp of ['prob', 'precip_mm']) {
        const pr = uscat().map((z, j) => (j === i ? { ...z, [camp]: null } : z))
        const p = avertizarePloaie(rand(pr), ACUM)
        expect(p.stare).toBe('necunoscut')
        expect(p.mesaj).not.toMatch(/fără ploaie/i)
      }
    }
  })
  it('ploaie + zi incompletă / prognoză veche: avertizarea rămâne, cu nota și DATA prognozei (fără oră)', () => {
    const p = avertizarePloaie(rand([zi('2026-12-29', 0, 0), zi('2027-01-01', 90, 12), zi('2027-01-02', null, null)], '2026-12-31T09:30:00+02:00'), ACUM)
    expect(p.stare).toBe('ploaie')
    expect(p.mesaj).toBe('Ploaie vineri: pregătiți lucrări în atelier / interior.')
    expect(p.nota).toBe('Atenție: pentru sâmbătă și duminică prognoza e incompletă; prognoza e veche (din 29.12.2026).')
    expect(p.dataPrognoza).toBe('2026-12-29')
  })
})

describe('numele zilelor', () => {
  it('în română, pe ziua României; lista cu „și”', () => {
    expect(['2026-12-31', '2027-01-01', '2027-01-02', '2027-01-03', '2027-01-04'].map(numeZi)).toEqual(['joi', 'vineri', 'sâmbătă', 'duminică', 'luni'])
    expect(listaZile(['2027-01-01'])).toBe('vineri')
    expect(listaZile(['2027-01-01', '2027-01-02', '2027-01-03'])).toBe('vineri, sâmbătă și duminică')
  })
})
