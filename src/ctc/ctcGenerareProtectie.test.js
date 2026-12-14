// Teste pentru generatorul „PV verificare protecție mecanică” (ctcGenerareProtectie.js + pagina PDF). Date SINTETICE (fără serii, km sau nume reale);
// așteptările scrise de mână din regulile CTC (12.12.2026): un PV pe traversarea cu tub; sudurile din pachete cu km în [început, sfârșit], în ordinea km.
import { describe, it, expect } from 'vitest'
import { CONFIG_PROTECTIE, TIP_PROTECTIE, estePozitieProtectie, kmInMetri, kmText, valideazaTraversari, pvPeTraversari, textePvProtectie, sudurileText,
  rezumatProtectie, sudScurta, traversariPropuse, aplicaPropuneri } from './ctcGenerareProtectie.js'
import { paginaPvProtectieHtml } from './ctcGenerareProtectiePdf.js'
import { tipGenerare } from './ctcGenerareSudura.js'

// rânduri de pachet: o țeavă la fiecare 12 m de la kmStart, cu sudura Tn S<k>
const rand = (km, k, dim = '610X8.8', extra = {}) => ({ tip_rand: 'teava', dimensiune: dim, lungime_m: '12', poz_km_m: km, poz_km_manual_m: null, sudura_cod: `T5S${k}`, ...extra })
const sir = (de, n, k0, dim) => Array.from({ length: n }, (_, i) => rand(de + i * 12, k0 + i, dim))
const TR = { km_start_m: 20000, km_end_m: 25000 }
const trav = (denumire, a, b, mod = 'sant') => ({ denumire, kmInceput: a, kmSfarsit: b, mod })

describe('poziția', () => {
  it('recunoaște PV-ul de verificare a protecției mecanice, nu PVLA-ul de protecție și nu PV-ul de izolație', () => {
    expect(estePozitieProtectie('PV verificare protecție mecanică')).toBe(true)
    expect(estePozitieProtectie('PVLA protecție mecanică zonă suduri')).toBe(false)
    expect(estePozitieProtectie('PV verificare izolatie (defectoscop cu scanteie)')).toBe(false)
    expect(tipGenerare({ denumire_document: 'PV verificare protecție mecanică', tronson: 'T5' })).toBe(TIP_PROTECTIE)
    expect(tipGenerare({ denumire_document: 'PVLA protecție mecanică zonă suduri', tronson: 'T5' })).toBe(null)
    expect(tipGenerare({ denumire_document: 'PV verificare izolatie (defectoscop cu scanteie)', tronson: 'T5' })).toBe('pv_izolatie')
  })
})

describe('km', () => {
  it('„12+345”, „12+345,5”, „12345” → același / corect', () => {
    expect(kmInMetri('12+345')).toBe(12345)
    expect(kmInMetri('12345')).toBe(12345)
    expect(kmInMetri('km 12+345')).toBe(12345)
    expect(kmInMetri('12+345,5')).toBe(12345.5)
    expect(kmInMetri('12+345.5')).toBe(12345.5)
    expect(kmInMetri('23+16')).toBe(null)
    expect(kmInMetri('abc')).toBe(null)
    expect(kmText(12345.5)).toBe('12+345,5')
    expect(kmText(23006)).toBe('23+006')
  })
  it('validarea: sfârșit înainte de început, lipsă mod / denumire = eroare; în afara tronsonului / suprapuse = avertisment', () => {
    const v = valideazaTraversari([trav('A', '21+100', '21+000'), trav('', '21+0', '21+1'), { ...trav('C', '21+000', '21+050'), mod: '' }, trav('D', '26+000', '26+010'),
      trav('E', '22+000', '22+100'), trav('F', '22+050', '22+200')], TR)
    expect(v.erori.map(e => e.index)).toEqual([0, 1, 2])
    expect(v.erori[0].mesaj).toMatch(/sfârșit/)
    expect(v.ok.map(t => t.denumire)).toEqual(['E', 'F', 'D'])
    expect(v.avertismente.join(' ')).toMatch(/„D”.*iese din limitele/)
    expect(v.avertismente.join(' ')).toMatch(/„E” și „F” se suprapun/)
  })
})

describe('validare — cazuri limită', () => {
  it('limitele tronsonului lipsă = necunoscute (nu 0+000), cu avertisment de neverificat', () => {
    const v = valideazaTraversari([trav('A', '21+000', '21+010')], { km_start_m: null, km_end_m: null })
    expect(v.avertismente.join(' ')).not.toMatch(/iese din limitele/)
    expect(v.avertismente.join(' ')).toMatch(/nu sunt în ERP/)
  })
  it('suprapuneri imbricate (nu doar vecinii)', () => {
    const v = valideazaTraversari([trav('Mare', '21+000', '21+100'), trav('Mic1', '21+010', '21+020'), trav('Mic2', '21+030', '21+040')], TR)
    const t = v.avertismente.join(' ')
    expect(t).toMatch(/„Mare” și „Mic1”/)
    expect(t).toMatch(/„Mare” și „Mic2”/)
    expect(t).not.toMatch(/„Mic1” și „Mic2”/)
  })
  it('propunerea din registrul subtraversărilor: doar tub de protecție, activ, pe tronson, cu km; metoda → mod', () => {
    const sub = [
      { id: 3, tronson_id: 7, stare: 'activa', tip: 'tub_protectie', cod: 'X2', km_start_m: 21500, km_end_m: 21530, metoda: 'foraj_orizontal' },
      { id: 1, tronson_id: 7, stare: 'activa', tip: 'tub_protectie', cod: 'X1', km_start_m: 21000, km_end_m: 21020, metoda: 'sapatura_deschisa' },
      { id: 2, tronson_id: 7, stare: 'activa', tip: 'lest', cod: 'L', km_start_m: 21100, km_end_m: 21120, metoda: 'sapatura_deschisa' },
      { id: 4, tronson_id: 8, stare: 'activa', tip: 'tub_protectie', cod: 'Y', km_start_m: 1, km_end_m: 2, metoda: 'necunoscut' },
      { id: 5, tronson_id: 7, stare: 'anulata', tip: 'tub_protectie', cod: 'Z', km_start_m: 21600, km_end_m: 21610, metoda: 'necunoscut' },
      { id: 6, tronson_id: 7, stare: 'activa', tip: 'tub_protectie', cod: 'N', km_start_m: null, km_end_m: 21700, metoda: 'necunoscut' },
    ]
    expect(traversariPropuse(sub, 7)).toEqual([
      { denumire: 'X1', kmInceput: '21+000', kmSfarsit: '21+020', mod: 'sant' },
      { denumire: 'X2', kmInceput: '21+500', kmSfarsit: '21+530', mod: 'foraj' },
    ])
  })
})

describe('propunerile nu suprascriu ce a scris omul', () => {
  const P = [{ denumire: 'P', kmInceput: '1+000', kmSfarsit: '1+010', mod: 'sant' }]
  it('tabel gol → propunerile; orice câmp scris (chiar și doar modul) → tabelul rămâne', () => {
    expect(aplicaPropuneri([{ denumire: '', kmInceput: '', kmSfarsit: '', mod: '' }], P)).toBe(P)
    const scris = [{ denumire: '', kmInceput: '', kmSfarsit: '', mod: 'foraj' }]
    expect(aplicaPropuneri(scris, P)).toBe(scris)
    const doua = [{ denumire: '', kmInceput: '', kmSfarsit: '', mod: '' }, { denumire: '', kmInceput: '', kmSfarsit: '', mod: '' }]
    expect(aplicaPropuneri(doua, P)).toBe(doua)
    const gol = [{ denumire: '', kmInceput: '', kmSfarsit: '', mod: '' }]
    expect(aplicaPropuneri(gol, [])).toBe(gol)
  })
})

describe('PV-urile pe traversări', () => {
  it('6 suduri în interval → „6 buc suduri S701 - S706”; capetele incluse; ordinea km', () => {
    const randuri = [...sir(21000, 3, 220, '610X7.1'), ...sir(21036, 6, 701), ...sir(21108, 2, 300, '610X7.1')].reverse()
    const v = valideazaTraversari([trav('Trav A', '21+036', '21+096')], TR)
    const r = pvPeTraversari(randuri, v.ok)
    expect(r.pv).toHaveLength(1)
    expect(sudurileText(r.pv[0])).toBe('6 buc suduri S701 - S706')
    expect(r.pv[0].grosimi).toEqual(['8,8'])
    expect(r.pv[0].dn).toBe(600)
  })
  it('două traversări → 2 PV în ordinea km; foraj și șanț deschis dau concluzii diferite', () => {
    const randuri = [...sir(22000, 4, 10), ...sir(21000, 3, 1)]
    const v = valideazaTraversari([trav('Doi', '22+000', '22+036', 'foraj'), trav('Unu', '21+000', '21+024', 'sant')], TR)
    const r = pvPeTraversari(randuri, v.ok)
    expect(r.pv.map(p => p.traversare)).toEqual(['Unu', 'Doi'])
    const [a, b] = r.pv.map(p => textePvProtectie(p, { tronsonNr: '5', aparat: null }))
    expect(a.concluzie).toBe(CONFIG_PROTECTIE.concluzii.sant)
    expect(b.concluzie).toBe(CONFIG_PROTECTIE.concluzii.foraj)
    expect(a.concluzie).not.toBe(b.concluzie)
    expect(a.subtitlu).toBe('LA ȚEAVA  Dn600 - Unu - TRONSON 5')
  })
  it('interval fără suduri → avertisment, fără PV; toate fără → rezumat gol', () => {
    const v = valideazaTraversari([trav('Gol', '23+000', '23+100')], TR)
    const r = pvPeTraversari(sir(21000, 3, 1), v.ok)
    expect(r.pv).toHaveLength(0)
    expect(r.avertismente.join(' ')).toMatch(/„Gol”.*nu are nicio sudură/)
    expect(rezumatProtectie(r, { validare: v }).gol).toBe(true)
  })
  it('rezumatul arată concluzia care se tipărește, după mod', () => {
    const v = valideazaTraversari([trav('F', '21+000', '21+012', 'foraj')], TR)
    const z = rezumatProtectie(pvPeTraversari(sir(21000, 2, 1), v.ok), { validare: v })
    expect(z.lista[0].concluzie).toBe(CONFIG_PROTECTIE.concluzii.foraj)
  })
  it('două grosimi în interval → ambele, crescător; km scris de mână are prioritate', () => {
    const randuri = [rand(21000, 1, '610X10'), rand(21012, 2, '610X8.8'), rand(99999, 3, '610X8.8', { poz_km_manual_m: 21024 })]
    const r = pvPeTraversari(randuri, valideazaTraversari([trav('X', '21+000', '21+030')], TR).ok)
    expect(r.pv[0].grosimi).toEqual(['8,8', '10'])
    expect(sudurileText(r.pv[0])).toBe('3 buc suduri S1 - S3')
  })
  it('o singură sudură → fără interval; rânduri fără km semnalate', () => {
    const r = pvPeTraversari([rand(21000, 7), { ...rand(null, 8), poz_km_m: null }], valideazaTraversari([trav('Y', '21+000', '21+010')], TR).ok)
    expect(sudurileText(r.pv[0])).toBe('1 buc suduri S7')
    expect(r.avertismente.join(' ')).toMatch(/1 rânduri din pachete nu au km/)
    expect(sudScurta('T12S5A')).toBe('S5A')
  })
  it('parametrii schimbați apar în texte (nu sunt fixați în cod)', () => {
    const cfg = { ...CONFIG_PROTECTIE, tensiuneKv: 40, norme: 'NORMA TEST', concluzii: { foraj: 'CONC F', sant: 'CONC S' }, tipProtectie: 'TIP TEST' }
    const r = pvPeTraversari(sir(21000, 2, 1), valideazaTraversari([trav('Z', '21+000', '21+012', 'foraj')], TR).ok, cfg)
    const t = textePvProtectie(r.pv[0], { tronsonNr: '5', aparat: { denumire: 'Ap', serie: 'S9' } }, cfg)
    expect(t).toMatchObject({ tensiuneKv: '40', norme: 'NORMA TEST', concluzie: 'CONC F', tipIzolatie: 'TIP TEST', serie: 'S9' })
  })
})

describe('pagina PDF', () => {
  const r = pvPeTraversari(sir(21000, 6, 701), valideazaTraversari([trav('Trav A', '21+000', '21+060', 'foraj')], TR).ok)
  const html = paginaPvProtectieHtml(r.pv[0], { tronsonNr: '5', aparat: { denumire: 'Aparat test', serie: 'SER-T' }, obiectiv: 'Obiectiv test', semnatari: { sefSantier: 'Nume Sef', controlor: 'Nume Controlor' } })
  const text = html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ')
  it('textele machetei, antetul, numele sub rubrici, fără dată', () => {
    for (const s of ['PROCES VERBAL DE VERIFICARE A PROTECȚIEI MECANICE', 'LA ȚEAVA Dn600 - Trav A - TRONSON 5', 'Dimensiunile țevii : Dn600 ( 610 x 8,8mm)',
      'Lungime traseu verificat : 6 buc suduri S701 - S706', CONFIG_PROTECTIE.tipProtectie, '35', CONFIG_PROTECTIE.norme, CONFIG_PROTECTIE.concluzii.foraj,
      'OBIECTIVUL:', 'Obiectiv test', CONFIG_PROTECTIE.codFormular, 'Nume Sef', 'Nume Controlor', 'Aparat test , seria : SER-T']) expect(text).toContain(s)
    expect(text).not.toMatch(/\d{2}\.\d{2}\.\d{4}|\d{4}-\d{2}-\d{2}/)
  })
})
