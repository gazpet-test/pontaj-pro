// HR → Semnături → „📱 Invitații pe telefon”: validarea răspunsului (L18 / L23), cine poate fi bifat, filtre, rezumate și apelurile (client simulat).
import { describe, expect, it } from 'vitest'
import {
  STARI, validareLista, motivNebifabil, poateFiBifat, deRetrimis, filtreaza, numarPeStari, textAfisat, rezumatPrevizualizare, rezumatTrimitere,
  mesajEroare, caleSigura, FILTRU_IMPLICIT,
} from './semnaturiInvitatiiLogica.js'
import { creeazaApi, BUCKET_SEMNATURI } from './semnaturiInvitatiiApi.js'
import { SABLON_SMS_SEMNATURA } from '../../supabase/functions/_shared/semnaturaLink.mjs'

// rândul, în forma întoarsă de fn_hr_semnaturi_invitatii_lista (20270308a)
const rand = (id, stare, o = {}) => ({
  id, nume: `OM ${id}`, departament: 'Executie', mobil: true, telefon_mascat: '07** *** ' + String(id).padStart(3, '0'), optout: false, stare,
  activa_din_link: stare === 'aprobat', invitatii_active: 0, asteptare: null, invitatie: null, sms: null, ...o,
})
const ast = id => ({ id: 7, cale: `${id}/2026-12-21_abcdef12.png`, la: '2026-12-21T10:00:00+02:00' })

describe('validareLista', () => {
  it('acceptă forma corectă (toate stările din BD) și întoarce rândurile', () => {
    const r = Object.keys(STARI).map((s, i) => rand(i + 1, s, s === 'asteptare' ? { asteptare: ast(i + 1) } : {}))
    expect(Object.keys(STARI)).toHaveLength(11)
    expect(validareLista({ total: r.length, randuri: r })).toHaveLength(11)
  })
  it('EROARE (nu listă goală) la: trunchiere, stare necunoscută, formă greșită, dublură, cale străină, null', () => {
    const bun = [rand(1, 'fara'), rand(2, 'invitat')]
    expect(() => validareLista({ total: 3, randuri: bun })).toThrow(/incompletă/)
    expect(() => validareLista({ total: 1, randuri: [rand(1, 'trimis')] })).toThrow()
    expect(() => validareLista({ total: 1, randuri: [{ ...rand(1, 'fara'), mobil: 'da' }] })).toThrow()
    expect(() => validareLista({ total: 2, randuri: [rand(1, 'fara'), rand(1, 'fara')] })).toThrow(/două ori/)
    expect(() => validareLista({ total: 1, randuri: [rand(1, 'asteptare', { asteptare: ast(2) })] })).toThrow()   // calea altui om
    expect(() => validareLista({ total: 1, randuri: [rand(1, 'asteptare')] })).toThrow()                        // asteptare fără rând
    expect(() => validareLista({ total: 1, randuri: [rand(1, 'fara', { asteptare: ast(1) })] })).toThrow()     // rând în plus pe altă stare
    for (const x of [null, [], {}, { total: '1', randuri: [] }, { total: 0 }]) expect(() => validareLista(x)).toThrow()
    expect(validareLista({ total: 0, randuri: [] })).toEqual([])
  })
  it('caleSigura: doar calea decisă de server, cu prefixul omului', () => {
    expect(caleSigura('12/2026-12-21_abcdef12.png', 12)).toBe(true)
    for (const c of ['13/2026-12-21_abcdef12.png', '12/../x.png', '12/2026-12-21_ABCDEF12.png', '12/2026-12-21_abc.png', '', null]) expect(caleSigura(c, 12)).toBe(false)
  })
})

describe('cine poate fi bifat / retrimis', () => {
  it('fără mobil, opt-out, de verificat, deja în coadă, 5 linkuri active = nebifabil, cu motiv', () => {
    expect(motivNebifabil(rand(1, 'fara', { mobil: false, telefon_mascat: null }))).toMatch(/mobil/)
    expect(motivNebifabil(rand(1, 'fara', { optout: true }))).toMatch(/SMS/)
    expect(motivNebifabil(rand(1, 'asteptare', { asteptare: ast(1) }))).toMatch(/verificat/)
    expect(motivNebifabil(rand(1, 'sms_in_coada'))).toMatch(/coadă/)
    expect(motivNebifabil(rand(1, 'invitat', { invitatii_active: 5 }))).toMatch(/5/)
    // r2 (L05): SMS în trimitere / neconfirmat = NU se retrimite (nici nu se bifează) până la lămurire
    expect(motivNebifabil(rand(1, 'sms_in_lucru'))).toMatch(/trimitere/)
    expect(motivNebifabil(rand(1, 'sms_necunoscut'))).toMatch(/pagina SMS/)
    expect(['sms_in_lucru', 'sms_necunoscut'].some(s => deRetrimis(rand(1, s)))).toBe(false)
    for (const s of ['fara', 'invitat', 'expirat', 'sms_esuat', 'respins', 'are_semnatura', 'aprobat']) expect(poateFiBifat(rand(1, s))).toBe(true)
  })
  it('„Retrimite” doar la expirat / SMS netrimis / respins, și doar dacă se poate bifa', () => {
    expect(['expirat', 'sms_esuat', 'respins'].every(s => deRetrimis(rand(1, s)))).toBe(true)
    expect(['fara', 'invitat', 'aprobat', 'are_semnatura', 'sms_in_coada'].some(s => deRetrimis(rand(1, s)))).toBe(false)
    expect(deRetrimis(rand(1, 'expirat', { optout: true }))).toBe(false)
  })
})

describe('filtre și numărători', () => {
  const r = [rand(1, 'fara'), rand(2, 'aprobat'), rand(3, 'are_semnatura'), rand(4, 'asteptare', { asteptare: ast(4) }), rand(5, 'expirat'), { ...rand(6, 'invitat'), nume: 'ȘTEFĂNESCU ION' }]
  it('implicit „fără semnătură” (ascunde aprobat / are_semnatura)', () => {
    expect(FILTRU_IMPLICIT).toBe('fara')
    expect(filtreaza(r, 'fara', '').map(x => x.id)).toEqual([1, 4, 5, 6])
    expect(filtreaza(r, 'de_verificat', '').map(x => x.id)).toEqual([4])
    expect(filtreaza(r, 'de_retrimis', '').map(x => x.id)).toEqual([5])
    expect(filtreaza(r, 'toti', '').map(x => x.id)).toEqual([1, 2, 3, 4, 5, 6])
  })
  it('căutarea ignoră diacriticele și majusculele', () => {
    expect(filtreaza(r, 'toti', 'stefanescu').map(x => x.id)).toEqual([6])
  })
  it('numărători pe toate stările', () => {
    const n = numarPeStari(r)
    expect(n).toMatchObject({ fara: 1, aprobat: 1, are_semnatura: 1, asteptare: 1, expirat: 1, invitat: 1, sms_esuat: 0 })
  })
})

describe('texte', () => {
  it('textul afișat HR-ului: linkul personal se pune la trimitere', () => {
    expect(textAfisat(SABLON_SMS_SEMNATURA)).toBe('Gazpet: inregistreaza-ti semnatura in ERP (1 minut): [link personal] Link personal, 7 zile')
  })
  it('rezumatul previzualizării și al trimiterii', () => {
    expect(rezumatPrevizualizare({ nr_destinatari: 3, excluse_fara_mobil: 1, excluse_optout: 0, excluse_duplicat: 1 })).toEqual([
      '3 SMS-uri (câte unul de om, cu linkul lui)', '1 fără mobil valid — nu primesc', '1 cu același telefon ca altcineva ales — primește doar unul'])
    expect(rezumatTrimitere({ trimise: 4, esuate: 1, necunoscute: 0, motiv: 'kill_switch' })).toMatchObject({ trimise: 4, esuate: 1, motiv: expect.stringMatching(/oprită/) })
  })
  it('mesajele de eroare ale serverului, pe înțelesul omului', () => {
    expect(mesajEroare({ message: 'sms: nu ai acces la modulul SMS (owner sau nivelul utilizator / test, acordat de Razvan)' })).toMatch(/modulul SMS/)
    expect(mesajEroare({ message: '2 dintre angajatii alesi au deja o semnatura de verificat sau un SMS in coada / in curs / neconfirmat; reincarca lista' })).toMatch(/^2 dintre oamenii aleși/)
    expect(mesajEroare({ message: 'cheia intentiei a fost folosita pentru alta cerere' })).toMatch(/pornește din nou/)
    expect(mesajEroare({ message: 'altceva' })).toBe('altceva')
  })
})

describe('apelurile (client simulat)', () => {
  function client(rasp = {}) {
    const apeluri = []
    return {
      apeluri,
      rpc: async (fn, args) => { apeluri.push([fn, args]); return rasp[fn] ?? { data: null, error: null } },
      functions: { invoke: async (fn, o) => { apeluri.push([fn, o]); return rasp[fn] ?? { data: { ok: true, trimise: 1 }, error: null } } },
      storage: { from: b => ({ createSignedUrl: async (cale, sec) => { apeluri.push(['storage', b, cale, sec]); return { data: { signedUrl: 'https://x/semnat' }, error: null } } }) },
    }
  }
  it('lista: RPC-ul HR + validarea (răspuns trunchiat = eroare)', async () => {
    const c = client({ fn_hr_semnaturi_invitatii_lista: { data: { total: 2, randuri: [rand(1, 'fara')] }, error: null } })
    await expect(creeazaApi(c).lista()).rejects.toThrow(/incompletă/)
    const c2 = client({ fn_hr_semnaturi_invitatii_lista: { data: null, error: { message: 'fara drept: invitatiile de semnatura sunt ale HR', code: '42501' } } })
    await expect(creeazaApi(c2).lista()).rejects.toMatchObject({ code: '42501' })
  })
  it('previzualizare / creare: același RPC, cu p_doar_preview explicit; trimiterea = edge-ul sms-trimite cu lot_id', async () => {
    const c = client()
    const api = creeazaApi(c)
    await api.previzualizeaza([3, 1])
    await api.creeazaLot([1, 3], 'K1')
    await api.aprobaLot('L1', 1)
    await api.trimiteLot('L1')
    expect(c.apeluri).toEqual([
      ['fn_hr_semnatura_sms_lot_creeaza', { p_employee_ids: [3, 1], p_doar_preview: true }],
      ['fn_hr_semnatura_sms_lot_creeaza', { p_employee_ids: [1, 3], p_doar_preview: false, p_cheie: 'K1' }],
      ['fn_sms_lot_aproba', { p_lot_id: 'L1', p_versiune: 1 }],
      ['sms-trimite', { body: { lot_id: 'L1' } }],
    ])
  })
  it('trimiterea: eroare sau răspuns fără ok = excepție (ecranul o arată ca „necunoscut”)', async () => {
    await expect(creeazaApi(client({ 'sms-trimite': { data: null, error: new Error('timeout') } })).trimiteLot('L1')).rejects.toThrow('timeout')
    await expect(creeazaApi(client({ 'sms-trimite': { data: { ok: false }, error: null } })).trimiteLot('L1')).rejects.toThrow(/neașteptat/)
  })
  it('aprobarea / respingerea semnăturii: RPC-urile din 20270224a; imaginea: URL semnat 5 minute din hr-semnaturi', async () => {
    const c = client()
    const api = creeazaApi(c)
    await api.confirma('7'); await api.respinge(8)
    expect(await api.urlSemnatura('1/2026-12-21_abcdef12.png')).toBe('https://x/semnat')
    expect(c.apeluri).toEqual([
      ['fn_instruiri_semnatura_confirma', { p_asteptare_id: 7 }], ['fn_instruiri_semnatura_respinge', { p_asteptare_id: 8 }],
      ['storage', BUCKET_SEMNATURI, '1/2026-12-21_abcdef12.png', 300],
    ])
  })
})
