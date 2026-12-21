// Teste pentru ecranul de activare / intrare al angajatului (portal F1d): logica pură (portalIntrareLogica.js) + statice pe sursele ecranului.
// Așteptările vin din specificație (docs/HR/PORTAL_ANGAJAT_SPEC.md §5) și din contractul edge-ului / migrării 20270306b, scrise de mână (L25);
// paritatea exactă cu funcțiile SQL (nume / telefon / PIN slab / forma codului) o face scripts/pglite/test_portal_f1d_paritate.mjs pe PGlite.
import { describe, expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import {
  numeCheie, numeValid, telefonE164, normalizeazaCod, tipCod, formateazaCod, problemaCod, pinSlab, problemaPin, cheieNoua,
  STOCARE_DISPOZITIVE, MAX_NUME_PE_TELEFON, citesteDispozitive, salveazaDispozitiv, scoateDispozitiv, stocareDisponibila, areDispozitive, numeAfisate,
  corpActivare, corpLogin, corpSms, clasificaRaspuns, sesiuneValida, activareValida, apelPortalAcces, eroareSesiune, termenSesiune, minuteRamase,
  TTL_SESIUNE_MS, preiaCodDinAdresa, codDinAdresa, uitaCodul, SMS_ACTIV, RE_COD, amprentaActivare, locLiber, termeneSesiune, sesiuneExpirata,
  minuteRamaseSesiune, subJwt,
} from './portalIntrareLogica.js'

const citeste = rel => readFileSync(new URL(rel, import.meta.url), 'utf8').replace(/\r/g, '')
const faraComentarii = s => s.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/(^|[^:'"`\\])\/\/[^\n]*/g, '$1')
const mem = () => { const m = new Map(); return { getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k), m } }
const ID1 = '11111111-2222-4333-8444-555555555555', ID2 = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee'
const K1 = 'a'.repeat(64), K2 = '0123456789abcdef'.repeat(4)

describe('numele (cheia de nume a serverului)', () => {
  it('ordinea cuvintelor, majusculele, diacriticele (virgulă și sedilă) și separatorii nu contează', () => {
    expect(numeCheie('Popescu Ion')).toBe('ion popescu')
    expect(numeCheie('  ion   POPESCU ')).toBe('ion popescu')
    expect(numeCheie('ȘTEFĂNESCU Țicu-Mihai')).toBe('mihai stefanescu ticu')
    expect(numeCheie('Ştefănescu Ţicu-Mihai')).toBe('mihai stefanescu ticu')
    expect(numeCheie('Îonescu Ână')).toBe('ana ionescu')
  })
  it('cel puțin două cuvinte; cel mult 200 de caractere; altfel null', () => {
    for (const x of ['Ion', '', '   ', '---', null, undefined, 42, 'a'.repeat(100) + ' ' + 'b'.repeat(100)]) expect(numeCheie(x)).toBe(null)
    expect(numeCheie('a'.repeat(99) + ' ' + 'b'.repeat(100))).not.toBe(null)
    expect(numeValid('Pop Ion')).toBe(true)
    expect(numeValid('Ion')).toBe(false)
  })
})

describe('telefonul (+407xxxxxxxx, doar mobil RO)', () => {
  it('formele acceptate', () => {
    for (const t of ['0722123456', '0722 123 456', '0722-123-456', '(0722) 123.456', '+40722123456', '+40 722 123 456', '0040722123456', '40722123456'])
      expect(telefonE164(t), t).toBe('+40722123456')
  })
  it('fix, prea scurt / lung, străin = null', () => {
    for (const t of ['0212345678', '072212345', '07221234567', '+4072212345678', '+33612345678', '', null, '0722/123/456']) expect(telefonE164(t), String(t)).toBe(null)
  })
})

describe('codul de activare', () => {
  it('normalizarea = a serverului (fără separatori, majuscule)', () => {
    expect(normalizeazaCod(' abcde-23456 ')).toBe('ABCDE23456')
    expect(tipCod('abcde-23456')).toBe('hartie')
    expect(tipCod('ABCDE23456ABCDE23456ABCD')).toBe('qr')
    expect(tipCod('123 456')).toBe('sms')
  })
  it('alfabetul fără confuzii: O, I, L, 0, 1 nu există în codurile HR', () => {
    expect(tipCod('ABCDE2345O')).toBe(null)
    expect(problemaCod('ABCDE2345O')).toBe('COD_LITERE')
    expect(problemaCod('ABCDE-1234')).toBe('COD_LITERE')
    expect(problemaCod('1234567890')).toBe('COD_LITERE')
    expect(problemaCod('ABCD')).toBe('COD_LUNGIME')
    expect(problemaCod('12345')).toBe('COD_LUNGIME')
    expect(problemaCod('2345678')).toBe('COD_LUNGIME')
    expect(problemaCod('')).toBe('COD_GOL')
    expect(problemaCod('ABCDE-23456')).toBe(null)
    expect(RE_COD.test('ABCDEFGHJK')).toBe(true)
  })
  it('r1 P2-4: orice formă validă e acceptată (și codurile HR numai din cifre 2-9); validatorul ecranului = forma serverului', () => {
    for (const c of ['2345678923', '23456-78923', '234567892345678923456789', '123456', '012345']) expect(problemaCod(c), c).toBe(null)
    // pe orice șir: problemaCod acceptă EXACT ce acceptă tipCod (paritatea cu SQL a lui tipCod e pe PGlite)
    let s = 7
    const alf = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabc- '
    for (let k = 0; k < 5000; k++) {
      let x = ''; const n = [6, 10, 11, 24, 25][k % 5]
      for (let q = 0; q < n; q++) { s = (s * 1103515245 + 12345) & 0x7fffffff; x += alf[s % alf.length] }
      expect(problemaCod(x) === null, x).toBe(tipCod(x) !== null)
    }
  })
  it('r1 P2-6: amprenta intenției de activare (nume + cod + telefon, normalizate)', () => {
    expect(amprentaActivare({ nume: 'Pop Ion', cod: 'abcde-23456' })).toBe(amprentaActivare({ nume: ' ion  POP', cod: 'ABCDE23456' }))
    expect(amprentaActivare({ nume: 'Pop Ion', cod: 'ABCDE23456' })).not.toBe(amprentaActivare({ nume: 'Pop Ion', cod: 'FGHJK23456' }))
    expect(amprentaActivare({ nume: 'Pop Ion', cod: 'ABCDE23456' })).not.toBe(amprentaActivare({ nume: 'Pop Ana', cod: 'ABCDE23456' }))
    expect(amprentaActivare({ nume: 'Pop Ion', cod: '123456', telefon: '0722123456' })).not.toBe(amprentaActivare({ nume: 'Pop Ion', cod: '123456', telefon: '0733123456' }))
  })
  it('afișarea codului de pe hârtie ca XXXXX-XXXXX', () => {
    expect(formateazaCod('abcde2')).toBe('ABCDE-2')
    expect(formateazaCod('abcde23456')).toBe('ABCDE-23456')
    expect(formateazaCod('ABCDE23456ABCDE23456ABCD')).toBe('ABCDE23456ABCDE23456ABCD')
  })
})

describe('PIN-ul (refuz local al PIN-urilor evident slabe; restul îl refuză serverul cu pin_slab)', () => {
  it('slabe: aceeași cifră, secvențe +1 / -1 (și cu trecere 9 -> 0), ababab, abcabc, aabbcc, formă greșită', () => {
    for (const p of ['000000', '777777', '123456', '654321', '890123', '210987', '121212', '909090', '123123', '582582', '112233', '990011', '12345', '1234567', 'abcdef', '', null])
      expect(pinSlab(p), String(p)).toBe(true)
  })
  it('acceptabile local', () => {
    for (const p of ['583920', '271845', '904417', '130579']) expect(pinSlab(p), p).toBe(false)
  })
  it('cele două PIN-uri trebuie să coincidă', () => {
    expect(problemaPin('583920', '583920')).toBe(null)
    expect(problemaPin('583920', '583921')).toBe('PIN_DIFERIT')
    expect(problemaPin('123456', '123456')).toBe('PIN_SLAB')
    expect(problemaPin('58392', '58392')).toBe('PIN_FORMA')
  })
})

describe('cheia de dispozitiv (CSPRNG, 32 de octeți, hex ca la server)', () => {
  it('folosește crypto.getRandomValues pe 32 de octeți', () => {
    const fals = { getRandomValues: vi.fn(a => { for (let i = 0; i < a.length; i++) a[i] = i; return a }) }
    expect(cheieNoua(fals)).toBe(Array.from({ length: 32 }, (_, i) => i.toString(16).padStart(2, '0')).join(''))
    expect(fals.getRandomValues).toHaveBeenCalledTimes(1)
    expect(fals.getRandomValues.mock.calls[0][0]).toBeInstanceOf(Uint8Array)
    expect(fals.getRandomValues.mock.calls[0][0].length).toBe(32)
  })
  it('cheia reală: 64 hex, diferită la fiecare apel; fără CSPRNG = eroare (nu Math.random)', () => {
    const a = cheieNoua(), b = cheieNoua()
    expect(a).toMatch(/^[0-9a-f]{64}$/)
    expect(a).not.toBe(b)
    expect(() => cheieNoua(null)).toThrow()
    expect(() => cheieNoua({})).toThrow()
    expect(faraComentarii(citeste('./portalIntrareLogica.js'))).not.toMatch(/Math\.random/)
  })
})

describe('dispozitivele de pe telefon (localStorage: doar dispozitiv_id + cheie + nume)', () => {
  it('salvare -> citire; intrarea are EXACT câmpurile ei (fără PIN / tichet / sesiune)', () => {
    const st = mem()
    expect(salveazaDispozitiv(st, { dispozitiv_id: ID1.toUpperCase(), cheie: K1, nume: ' Pop Ion ', activat_la: '2026-12-20', pin: '583920', tichet: 'x' })).toBe(true)
    const brut = JSON.parse(st.getItem(STOCARE_DISPOZITIVE))
    expect(brut).toEqual([{ dispozitiv_id: ID1, cheie: K1, nume: 'Pop Ion', activat_la: '2026-12-20' }])
    expect([...st.m.keys()]).toEqual([STOCARE_DISPOZITIVE])
    expect(citesteDispozitive(st)).toEqual({ lista: [{ dispozitiv_id: ID1, cheie: K1, nume: 'Pop Ion', activat_la: '2026-12-20' }], stricate: 0, eroare: false })
    expect(areDispozitive(st)).toBe(true)
    // lista pentru afișare NU conține cheia
    expect(numeAfisate(st)).toEqual([{ dispozitiv_id: ID1, nume: 'Pop Ion', activat_la: '2026-12-20' }])
    expect(salveazaDispozitiv(mem(), { dispozitiv_id: ID1, cheie: K1, nume: 'Pop Ion', activat_la: '20.12.2026' })).toBe(false)
  })
  it('r1 P2-5: identitatea = dispozitiv_id: omonimii rămân intrări distincte; același id se înlocuiește; plafonul NU elimină nimic', () => {
    const st = mem()
    salveazaDispozitiv(st, { dispozitiv_id: ID1, cheie: K1, nume: 'Pop Ion' })
    salveazaDispozitiv(st, { dispozitiv_id: ID2, cheie: K2, nume: 'Ștefan Vasile' })
    expect(citesteDispozitive(st).lista.map(x => x.nume)).toEqual(['Ștefan Vasile', 'Pop Ion'])
    const ID3 = '33333333-2222-4333-8444-555555555555'
    salveazaDispozitiv(st, { dispozitiv_id: ID3, cheie: 'b'.repeat(64), nume: 'ion pop' })
    expect(citesteDispozitive(st).lista.map(x => x.dispozitiv_id)).toEqual([ID3, ID2, ID1])
    salveazaDispozitiv(st, { dispozitiv_id: ID1, cheie: 'd'.repeat(64), nume: 'Pop Ion' })
    expect(citesteDispozitive(st).lista.map(x => x.dispozitiv_id)).toEqual([ID1, ID3, ID2])
    expect(citesteDispozitive(st).lista[0].cheie).toBe('d'.repeat(64))
    for (let i = 0; i < 7; i++) expect(salveazaDispozitiv(st, { dispozitiv_id: `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`, cheie: 'c'.repeat(64), nume: `Nume Test${'x'.repeat(i)}` })).toBe(true)
    expect(citesteDispozitive(st).lista.length).toBe(MAX_NUME_PE_TELEFON)
    expect(locLiber(st)).toBe(false)
    const inainte = st.getItem(STOCARE_DISPOZITIVE)
    expect(salveazaDispozitiv(st, { dispozitiv_id: '44444444-2222-4333-8444-555555555555', cheie: 'e'.repeat(64), nume: 'Altul Nou' })).toBe(false)
    expect(st.getItem(STOCARE_DISPOZITIVE)).toBe(inainte)
    expect(locLiber(mem())).toBe(true)
  })
  it('intrările stricate se ignoră și se NUMĂRĂ (nu dispar tăcut); JSON stricat; stocare care aruncă', () => {
    const st = mem()
    st.setItem(STOCARE_DISPOZITIVE, JSON.stringify([{ dispozitiv_id: ID1, cheie: K1, nume: 'Pop Ion' }, { dispozitiv_id: 'x', cheie: K1, nume: 'A B' },
      { dispozitiv_id: ID2, cheie: 'scurt', nume: 'A B' }, { dispozitiv_id: ID2, cheie: K2, nume: 'Ion' }]))
    expect(citesteDispozitive(st)).toMatchObject({ stricate: 3, lista: [{ dispozitiv_id: ID1 }] })
    st.setItem(STOCARE_DISPOZITIVE, '{nu e json')
    expect(citesteDispozitive(st)).toEqual({ lista: [], stricate: 1, eroare: false })
    const arunca = { getItem: () => { throw new Error('x') }, setItem: () => { throw new Error('x') }, removeItem: () => {} }
    expect(citesteDispozitive(arunca)).toEqual({ lista: [], stricate: 0, eroare: true })
    expect(citesteDispozitive(null).lista).toEqual([])
  })
  it('scrierea se verifică după (scriere tăcută eșuată = false); stocare indisponibilă = false', () => {
    const tacut = { ...mem(), setItem: () => {} }
    expect(salveazaDispozitiv(tacut, { dispozitiv_id: ID1, cheie: K1, nume: 'Pop Ion' })).toBe(false)
    expect(stocareDisponibila(mem())).toBe(true)
    expect(stocareDisponibila({ getItem: () => null, setItem: () => { throw new Error('QuotaExceededError') }, removeItem: () => {} })).toBe(false)
    expect(stocareDisponibila(null)).toBe(false)
    expect(salveazaDispozitiv(mem(), { dispozitiv_id: 'x', cheie: K1, nume: 'Pop Ion' })).toBe(false)
  })
  it('scoaterea unui nume de pe telefon (doar local)', () => {
    const st = mem()
    salveazaDispozitiv(st, { dispozitiv_id: ID1, cheie: K1, nume: 'Pop Ion' })
    salveazaDispozitiv(st, { dispozitiv_id: ID2, cheie: K2, nume: 'Vasile Ana' })
    expect(scoateDispozitiv(st, ID2)).toBe(true)
    expect(citesteDispozitive(st).lista.map(x => x.dispozitiv_id)).toEqual([ID1])
    expect(scoateDispozitiv(st, ID1)).toBe(true)
    expect(st.getItem(STOCARE_DISPOZITIVE)).toBe(null)
  })
})

describe('contractul edge-ului portal-acces', () => {
  it('corpurile au EXACT câmpurile citite de edge (supabase/functions/_shared/portalAcces.mjs)', () => {
    const edge = faraComentarii(citeste('../../supabase/functions/_shared/portalAcces.mjs'))
    const citite = new Set([...edge.matchAll(/corp\.([a-z_]+)/g)].map(m => m[1]))
    const a = corpActivare({ nume: ' Pop Ion ', cod: 'abcde-23456', cheie: K1, pin: '583920' })
    expect(a).toEqual({ actiune: 'activare', nume: 'Pop Ion', telefon: null, cod: 'ABCDE23456', cheie: K1, pin: '583920' })
    expect(corpActivare({ nume: 'Pop Ion', telefon: '0722 123 456', cod: '123456', cheie: K1, pin: '583920' }).telefon).toBe('+40722123456')
    const l = corpLogin({ dispozitiv_id: ID1, cheie: K1, nume: 'Pop Ion', pin: '583920' })
    expect(l).toEqual({ actiune: 'login', dispozitiv_id: ID1, cheie: K1, nume: 'Pop Ion', pin: '583920' })
    const s = corpSms({ nume: 'Pop Ion', telefon: '0722123456' })
    expect(s).toEqual({ actiune: 'sms', nume: 'Pop Ion', telefon: '+40722123456' })
    for (const c of [a, l, s]) for (const k of Object.keys(c)) expect(citite.has(k), `edge-ul nu citește ${k}`).toBe(true)
    // acțiunile edge-ului = cele trimise de ecran
    for (const act of ['activare', 'login', 'sms']) expect(edge).toContain(`corp.actiune === '${act}'`)
  })
  it('clasificarea răspunsurilor (uniform = refuz; distincte doar pin_slab / dispozitive_maxim; 503 temporar = necunoscut)', () => {
    expect(clasificaRaspuns(200, { ok: true, dispozitiv_id: ID1 })).toEqual({ tip: 'ok', date: { ok: true, dispozitiv_id: ID1 } })
    expect(clasificaRaspuns(200, { ok: false })).toEqual({ tip: 'refuz' })
    expect(clasificaRaspuns(400, { ok: false })).toEqual({ tip: 'refuz' })
    expect(clasificaRaspuns(405, { ok: false })).toEqual({ tip: 'refuz' })
    expect(clasificaRaspuns(200, { ok: false, pin_slab: true })).toEqual({ tip: 'pin_slab' })
    expect(clasificaRaspuns(200, { ok: false, dispozitive_maxim: true })).toEqual({ tip: 'dispozitive_maxim' })
    expect(clasificaRaspuns(503, { ok: false, eroare: 'temporar' })).toEqual({ tip: 'temporar' })
    expect(clasificaRaspuns(503, { ok: false, eroare: 'inactiv' })).toEqual({ tip: 'indisponibil' })
    expect(clasificaRaspuns(503, { ok: false, eroare: 'configurare' })).toEqual({ tip: 'indisponibil' })
    for (const [st, c] of [[500, null], [502, { ok: false }], [200, null], [200, []], [200, 'ok'], [0, null], [429, null], [200, { ok: 'true' }]])
      expect(clasificaRaspuns(st, c).tip, `${st} ${JSON.stringify(c)}`).toBe('temporar')
  })
  it('sesiunea de login: forma exactă (altfel nu se folosește)', () => {
    const d = { ok: true, access_token: 'a.b.c', refresh_token: 'r', expires_at: 1, tichet: 'f'.repeat(64), expira_la: '2027-01-01T10:15:00+00:00' }
    expect(sesiuneValida(d)).toBe(true)
    for (const k of ['access_token', 'refresh_token', 'tichet', 'expira_la']) expect(sesiuneValida({ ...d, [k]: undefined }), k).toBe(false)
    expect(sesiuneValida({ ...d, tichet: 'F'.repeat(64) })).toBe(false)
    expect(sesiuneValida({ ...d, expira_la: 'mâine' })).toBe(false)
    const b64u = o => Buffer.from(JSON.stringify(o)).toString('base64url')
    expect(subJwt(`${b64u({ alg: 'HS256' })}.${b64u({ sub: ID1.toUpperCase() })}.x`)).toBe(ID1)
    for (const t of [null, '', 'a.b', `x.${b64u({ sub: 'nu-e-uuid' })}.y`, `x.${b64u({})}.y`, 'x.!!!.y']) expect(subJwt(t), String(t)).toBe(null)
    expect(activareValida({ dispozitiv_id: ID1 })).toBe(true)
    expect(activareValida({ dispozitiv_id: 'x' })).toBe(false)
  })
  it('apelul: POST fără token de utilizator (doar apikey public), corpul exact; rețea / corp ilizibil / timeout = temporar', async () => {
    const fetchFn = vi.fn(async () => ({ status: 200, json: async () => ({ ok: false }) }))
    const corp = corpLogin({ dispozitiv_id: ID1, cheie: K1, nume: 'Pop Ion', pin: '583920' })
    expect(await apelPortalAcces(corp, { url: 'https://x.test/functions/v1/portal-acces', cheiePublica: 'anon', fetchFn })).toEqual({ tip: 'refuz' })
    const [url, init] = fetchFn.mock.calls[0]
    expect(url).toBe('https://x.test/functions/v1/portal-acces')
    expect(init.method).toBe('POST')
    expect(JSON.parse(init.body)).toEqual(corp)
    expect(Object.keys(init.headers).sort()).toEqual(['apikey', 'content-type'])
    expect(init.credentials).toBe('omit')
    expect(init.referrerPolicy).toBe('no-referrer')
    expect(await apelPortalAcces(corp, { url: 'u', fetchFn: async () => { throw new TypeError('Failed to fetch') } })).toEqual({ tip: 'temporar' })
    expect(await apelPortalAcces(corp, { url: 'u', fetchFn: async () => ({ status: 200, json: async () => { throw new SyntaxError('x') } }) })).toEqual({ tip: 'temporar' })
    expect(await apelPortalAcces(corp, { url: null, fetchFn })).toEqual({ tip: 'temporar' })
    // timeout: cererea agățată e abandonată
    const agatat = (u, i) => new Promise((_, rej) => i.signal.addEventListener('abort', () => rej(new Error('abort'))))
    expect(await apelPortalAcces(corp, { url: 'u', fetchFn: agatat, timeoutMs: 5 })).toEqual({ tip: 'temporar' })
  })
})

describe('sesiunea de 15 minute', () => {
  it('termenul se socotește de la trimiterea PIN-ului (ceas fals)', () => {
    const t0 = Date.UTC(2027, 0, 1, 10, 0, 0)
    expect(termenSesiune(t0)).toBe(t0 + 15 * 60 * 1000)
    expect(TTL_SESIUNE_MS).toBe(900000)
    expect(minuteRamase(termenSesiune(t0), t0)).toBe(15)
    expect(minuteRamase(termenSesiune(t0), t0 + 14 * 60000 + 1)).toBe(1)
    expect(minuteRamase(termenSesiune(t0), t0 + 15 * 60000)).toBe(0)
    expect(minuteRamase(termenSesiune(t0), t0 + 99 * 60000)).toBe(0)
  })
  it('r1 P2-3: două ceasuri; expirat când ORICARE trece de termen (ceasul telefonului dat înapoi nu prelungește)', () => {
    const t0 = Date.UTC(2027, 0, 1, 10, 0, 0), m0 = 123.5
    const s = termeneSesiune(t0, m0)
    expect(s).toEqual({ termen: t0 + 900000, termenMonoton: m0 + 900000 })
    expect(sesiuneExpirata(s, t0 + 899999, m0 + 899999)).toBe(false)
    expect(sesiuneExpirata(s, t0 - 3600000, m0 + 900000)).toBe(true)     // ceasul dat înapoi cu o oră
    expect(sesiuneExpirata(s, t0 + 900000, m0 + 1000)).toBe(true)         // ceasul monoton oprit în somn, ora a trecut
    expect(minuteRamaseSesiune(s, t0 - 3600000, m0 + 600000)).toBe(5)
    expect(minuteRamaseSesiune(s, t0 + 600000, m0)).toBe(5)
  })
  it('erorile RPC: refuz cert vs necunoscut', () => {
    expect(eroareSesiune({ data: { ok: true }, error: null })).toBe(null)
    expect(eroareSesiune({ error: { code: '42501' }, status: 403 })).toBe('invalida')
    expect(eroareSesiune({ error: { code: 'FARA_SESIUNE' }, status: 401 })).toBe('invalida')
    expect(eroareSesiune({ error: { code: 'PGRST301' } })).toBe('invalida')
    expect(eroareSesiune({ error: { message: 'Failed to fetch', code: '' }, status: 0 })).toBe('necunoscut')
    expect(eroareSesiune({ error: { code: '57014' }, status: 500 })).toBe('necunoscut')
    expect(eroareSesiune(null)).toBe('necunoscut')
  })
})

describe('codul din adresa QR', () => {
  const loc = (pathname, search = '', hash = '') => ({ pathname, search, hash })
  it('din fragment (#cod=) sau din query (?cod=): preluat, adresa curățată (replaceState doar cu calea)', () => {
    const hist = { state: { k: 1 }, replaceState: vi.fn() }
    expect(preiaCodDinAdresa(loc('/portal', '', '#cod=ABCDE23456ABCDE23456ABCD'), hist)).toBe('ABCDE23456ABCDE23456ABCD')
    expect(hist.replaceState).toHaveBeenCalledWith({ k: 1 }, '', '/portal')
    expect(codDinAdresa()).toBe('ABCDE23456ABCDE23456ABCD')
    uitaCodul()
    expect(codDinAdresa()).toBe(null)
    const h2 = { state: null, replaceState: vi.fn() }
    expect(preiaCodDinAdresa(loc('/portal/', '?cod=abcde-23456'), h2)).toBe('ABCDE23456')
    expect(h2.replaceState).toHaveBeenCalledWith(null, '', '/portal/')
    uitaCodul()
  })
  it('cod invalid: adresa se curăță oricum, codul NU se păstrează; altă cale = neatinsă', () => {
    const h = { state: null, replaceState: vi.fn() }
    expect(preiaCodDinAdresa(loc('/portal', '', '#cod=<script>'), h)).toBe(null)
    expect(h.replaceState).toHaveBeenCalledTimes(1)
    expect(codDinAdresa()).toBe(null)
    const h3 = { state: null, replaceState: vi.fn() }
    expect(preiaCodDinAdresa(loc('/m', '?cod=ABCDE23456'), h3)).toBe(null)
    expect(preiaCodDinAdresa(loc('/portal'), h3)).toBe(null)
    expect(h3.replaceState).not.toHaveBeenCalled()
  })
})

// ── statice: sursele ecranului ───────────────────────────────────────────────────────────────────────────────────────────────────
const NOI = ['./portalIntrareLogica.js', './PortalIntrare.jsx', './PortalPagina.jsx', './portalClient.js']
const MIG = readFileSync(new URL('../../supabase/migrations/20270306b_portal_f1c_login_conturi.sql', import.meta.url), 'utf8').replace(/\r/g, '')
const apeluriRpc = cod => [...cod.matchAll(/rpcSigur\([a-zA-Z.]+, '([a-z0-9_]+)'(?:, \{([^}]*)\})?|\.rpc\(\s*'([a-z0-9_]+)'/g)].map(m => ({ f: m[1] || m[3], chei: m[2] ? [...m[2].matchAll(/(p_[a-z0-9_]+)\s*:/g)].map(x => x[1]) : [] }))

describe('static: ecranul angajatului', () => {
  for (const f of NOI) {
    it(`${f}: fără tabele, fără loguri, fără sessionStorage, fără HTML brut, fără scripturi terțe`, () => {
      const cod = faraComentarii(citeste(f))
      expect(cod.replace(/\bArray\.from\(/g, '')).not.toMatch(/\.from\(/)
      expect(cod).not.toMatch(/console\.|Sentry|captureException|captureMessage/)
      expect(cod).not.toMatch(/sessionStorage|indexedDB|document\.cookie/)
      expect(cod).not.toMatch(/dangerouslySetInnerHTML|innerHTML|<script|import\(\s*['"]https?:/)
      expect(cod).not.toMatch(/Math\.random/)
    })
  }
  it('localStorage: DOAR prin portalIntrareLogica (cheia + dispozitiv_id + nume); tichetul / sesiunea / PIN-ul nu ajung în stocare', () => {
    for (const f of ['./PortalIntrare.jsx', './portalClient.js']) expect(faraComentarii(citeste(f)), f).not.toMatch(/localStorage|setItem/)
    const pag = faraComentarii(citeste('./PortalPagina.jsx'))
    expect(pag).not.toMatch(/setItem/)
    const log = faraComentarii(citeste('./portalIntrareLogica.js'))
    // singura scriere a listei: obiectul cu exact cele patru câmpuri
    expect(log).toMatch(/JSON\.stringify\(lista\.map\(x => \(\{ dispozitiv_id: x\.dispozitiv_id, cheie: x\.cheie, nume: x\.nume, activat_la: x\.activat_la \?\? null \}\)\)\)/)
    expect([...log.matchAll(/\.setItem\(/g)].length).toBe(2)   // lista + proba de disponibilitate
    expect(log).not.toMatch(/setItem\([^)]*(tichet|access_token|refresh_token|pin)/)
  })
  it('sesiunea portalului (r2 P1-1): client FĂRĂ modulul Auth (opțiunea accessToken), tokenul într-o singură variabilă, garda comună', () => {
    const c = faraComentarii(citeste('./portalClient.js'))
    expect(c).toMatch(/createClient\(url, cheiePublica, \{ \.\.\.optiuniClient\(cheiePublica\), accessToken: async \(\) => tok \}\)/)
    expect(c).not.toMatch(/\.auth\.|setSession|persistSession|refresh_token/)
    expect(c.slice(c.indexOf('dezafecteaza() {'), c.indexOf('dezafecteaza() {') + 120)).toMatch(/const vechi = tok\s+tok = null/)
    const p = faraComentarii(citeste('./PortalIntrare.jsx'))
    expect(p).not.toMatch(/\.auth\.|setSession|refresh_token/)
  })
  it('RPC-urile ecranului = funcțiile de sesiune ale rolului teren (EXECUTE în 20270306b), cu parametrii semnăturii', () => {
    const cod = faraComentarii(citeste('./PortalIntrare.jsx')) + faraComentarii(citeste('./portalClient.js'))
    const a = apeluriRpc(cod)
    expect(new Set(a.map(x => x.f))).toEqual(new Set(['fn_portal_sesiune_porneste', 'fn_portal_sesiune_stare', 'fn_portal_sesiune_inchide']))
    expect(a.find(x => x.f === 'fn_portal_sesiune_porneste').chei).toEqual(['p_tichet'])
    expect(MIG).toMatch(/CREATE FUNCTION public\.fn_portal_sesiune_porneste\(p_tichet text\)/)
    expect(MIG).toMatch(/CREATE FUNCTION public\.fn_portal_sesiune_inchide\(\)/)
    expect(MIG).toMatch(/CREATE FUNCTION public\.fn_portal_sesiune_stare\(\)/)
    expect(MIG).toMatch(/GRANT EXECUTE ON FUNCTION public\.fn_portal_sesiune_porneste\(text\), public\.fn_portal_sesiune_inchide\(\), public\.fn_portal_sesiune_stare\(\) TO teren;/)
    // orice .rpc( din fișiere trece prin forma recunoscută (nimic ascuns): rpcSigur în ecran + apelul revocării din portalClient
    expect([...cod.matchAll(/\.rpc\(/g)].length).toBe(2)
    expect([...cod.matchAll(/rpcSigur\([a-zA-Z.]+, '/g)].length + [...cod.matchAll(/\.rpc\('/g)].length).toBe(a.length)
  })
  it('ordinea la intrare: sesiune NOUĂ -> token instalat -> fn_portal_sesiune_porneste (cu termen) -> abia apoi ecranul portalului', () => {
    const cod = faraComentarii(citeste('./PortalIntrare.jsx'))
    const iNou = cod.indexOf('const portal = creeazaSesiune()')
    const iSet = cod.indexOf('portal.instaleaza(r.date.access_token)')
    const iPorn = cod.indexOf("rpcSigur(portal.client, 'fn_portal_sesiune_porneste', { p_tichet: r.date.tichet }, termenPornireMs)")
    const iPortal = cod.indexOf("setStare({ ecran: 'portal'")
    expect(iNou).toBeGreaterThan(0)
    expect(iSet).toBeGreaterThan(iNou)
    expect(iPorn).toBeGreaterThan(iSet)
    expect(iPortal).toBeGreaterThan(iPorn)
    // r1 P1-1 / r2 P1-1: la ieșire / expirare portalul dispare și sesiunea e dezafectată SINCRON (fără await), revocarea după, în fundal
    const inch = cod.slice(cod.indexOf('const inchide = (mesaj) => {'), cod.indexOf('const inchideRef'))
    expect(inch).not.toMatch(/await/)
    expect(inch.indexOf('puneSesiune(null)')).toBeLessThan(inch.indexOf('abandoneaza(s.portal)'))
    const ab = cod.slice(cod.indexOf('const abandoneaza = p => {'), cod.indexOf('const inchide = (mesaj) => {'))
    expect(ab).not.toMatch(/await/)
    expect(ab.indexOf('p.dezafecteaza()')).toBeLessThan(ab.indexOf('revocaAcces(t)'))
    // r2 P2-1: fiecare RPC al sesiunii are termen (Promise.race cu NECUNOSCUT)
    expect(cod).toMatch(/const rpcSigur = \(client, f, args, ms = 15000\) => Promise\.race\(\[/)
    // revocarea (portalClient): inchide apoi logout, fiecare cu termen
    const pc = faraComentarii(citeste('./portalClient.js'))
    const rev = pc.slice(pc.indexOf('export async function revocaAccesPortal('))
    expect(rev.indexOf("tmp.client.rpc('fn_portal_sesiune_inchide')")).toBeLessThan(rev.indexOf('/auth/v1/logout?scope=local'))
    expect([...rev.matchAll(/cuTermen\(/g)].length).toBe(2)
  })
  it('SMS (calea B) oprit în ecran până la „da” separat', () => {
    expect(SMS_ACTIV).toBe(false)
  })
  it('rutarea: /m cu sesiune ERP = exact ca înainte; portalul doar fără sesiune ERP și cu angajat activat pe telefon; /portal public', () => {
    const app = faraComentarii(readFileSync(new URL('../App.jsx', import.meta.url), 'utf8').replace(/\r/g, ''))
    expect(app).toMatch(/<Route path="\/m" element=\{<RutaMobil\/>\}\/>/)
    expect(app).toMatch(/<Route path="\/portal" element=\{<RutaPortal\/>\}\/>/)
    const rm = app.slice(app.indexOf('function RutaMobil()'), app.indexOf('function RutaPortal()'))
    expect(rm).toMatch(/if \(session === undefined\) return <LoadingScreen \/>/)
    expect(rm).toMatch(/if \(!session && areDispozitive\(stocareTelefon\(\)\)\) return <PortalPagina \/>/)
    // porțile /m (21.12.2026): aceeași poartă, ecranul primește în plus profilul din AuthContext ca prop (doar vizibilitatea butoanelor)
    expect(rm).toMatch(/return <ProtectedRoute><AppMobilManageri authProfile=\{profile\} authGata=\{profileReady\}\/><\/ProtectedRoute>/)
    // ProtectedRoute neschimbat; nicio cheie de modul nouă pentru portal
    expect(app).not.toMatch(/requireModule(Exact)?="portal/)
    expect(app).toMatch(/function ProtectedRoute\(\{ children, adminOnly = false, salaryAccess = false, requireModule = null, requireModuleExact = null \}\)/)
  })
  it('main.jsx: codul din QR se preia și se șterge din adresă ÎNAINTEA Sentry.init', () => {
    const m = faraComentarii(readFileSync(new URL('../main.jsx', import.meta.url), 'utf8').replace(/\r/g, ''))
    const i = m.indexOf('preiaCodDinAdresa(window.location, window.history)')
    expect(i).toBeGreaterThan(0)
    expect(i).toBeLessThan(m.indexOf('Sentry.init('))
  })
  it('QR-ul din ecranul HR pune codul în fragment, pe calea preluată de ecran', () => {
    const h = faraComentarii(citeste('./hrConturiLogica.js'))
    expect(h).toMatch(/`\$\{origine\}\/portal#cod=\$\{encodeURIComponent\(cod\)\}`/)
  })
})
