// Portal angajat F1b (ecrane) — teste pe logica pură și teste statice față de migrarea 20270305a (F1a).
//   (1) portalLogica.js: JWT, ziua în Europe/Bucharest, calendar, validări, clasificarea rezultatelor (L05 / L18), registrul intenției (L04),
//       paginarea keyset (L23). Așteptările sunt scrise de mână din spec / migrare (L25), nu calculate cu codul testat.
//   (2) concediiHr.js / hrObservatiiLogica.js: rezultatul acțiunilor cu versiune, descrierea conflictului, motivul pasului MP, reasignarea,
//       avertismentul răspunsului HR.
//   (3) static: ecranele angajatului nu citesc tabele / pontaj și cheamă doar fn_portal_*; fiecare RPC chemat de fișierele F1b există în
//       migrări, cu parametrii semnăturii (nume + cei obligatorii); TabConcedii nu mai cheamă cele 3 RPC-uri retrase de 20270305b.
import { describe, it, expect } from 'vitest'
import { readFileSync, readdirSync } from 'node:fs'
import {
  rolJwt, esteContTeren, ziBucuresti, adaugaZile, grilaLuna, lunaVecina, alegeZi, inPerioada, valideazaPerioada, zileCalendaristice,
  esteIsoValid, ziSaptamana, fmtZi, curataText, valideazaObservatie, fereastraObservatie, lungimeText, clasificaRezultat, decizieIntentie,
  citesteIntentie, scrieIntentie, finalizeazaIntentie, intentieDeschisa, trimiteIntentie, renuntaIntentie, continutIntentie, uuidNou,
  cheieRegistru, toatePaginile, cuiAjunge, mesajPortal, mesajTrimitere, RPC_ANGAJAT, MAX_PAGINI,
} from './portal/portalLogica.js'
import { rezultatActiune, descrieSchimbare, motivPasMpCerut, optiuniReasignare, mesajConcedii, ceruReincarcare, MOTIV_HR_APROBATOR } from './concediiHr.js'
import { semnaleRaspuns, valideazaRaspuns, poatePrelua, poateRaspunde, COLOANE_OBS } from './hrObservatiiLogica.js'

const citeste = p => readFileSync(new URL(p, import.meta.url), 'utf8').replace(/\r/g, '')
const faraComentarii = s => s.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/(^|[^:'"`])\/\/[^\n]*/g, '$1')
const MIG = citeste('../supabase/migrations/20270305a_portal_f1a_concediu_observatii.sql')
const DIR_MIG = new URL('../supabase/migrations/', import.meta.url)
// sursele „există în BD”: migrările din repo + scheletul F1a (dump-ul clonei 177 = schema de producție, cu fn_zile_lucratoare)
const TOATE_MIG = readdirSync(DIR_MIG).filter(f => f.endsWith('.sql')).map(f => readFileSync(new URL(f, DIR_MIG), 'utf8')).join('\n')
  + '\n' + citeste('../supabase/tests/20270305a_portal_f1a_schelet.sql')

const jwt = payload => `x.${Buffer.from(JSON.stringify(payload)).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')}.y`
const res = (error, status, data = null) => ({ data, error, status })
const K1 = '0f8fad5b-d9cb-469f-a165-70867728950e', K2 = '7c9e6679-7425-40de-944b-e07fc1f90ae7', K3 = '16fd2706-8baf-433b-82eb-8c7fada847da'
const e = (message, code = 'PT400') => ({ message, code, details: null, hint: null })

describe('identitatea din JWT', () => {
  it('rolul teren se citește din claim-ul role; orice altceva = nu e teren', () => {
    expect(rolJwt(jwt({ role: 'teren', sub: 'a' }))).toBe('teren')
    expect(esteContTeren({ access_token: jwt({ role: 'teren' }) })).toBe(true)
    expect(esteContTeren({ access_token: jwt({ role: 'authenticated' }) })).toBe(false)
    expect(esteContTeren({ access_token: jwt({ app_metadata: { tip_cont: 'teren' } }) })).toBe(false) // doar rolul efectiv contează
    // metadatele contului fără rolul teren în token (hook neactivat) = cont ERP obișnuit, nu portal
    expect(esteContTeren({ access_token: jwt({ role: 'authenticated' }), user: { app_metadata: { tip_cont: 'teren' } } })).toBe(false)
    expect(esteContTeren(null)).toBe(false)
    expect(rolJwt('nu.e-json.x')).toBe(null)
    expect(rolJwt('doar-un-segment')).toBe(null)
    expect(rolJwt(undefined)).toBe(null)
  })
})

describe('zile și calendar', () => {
  it('ziua de azi e în fusul Europe/Bucharest (nu UTC)', () => {
    expect(ziBucuresti(new Date('2026-12-31T22:30:00Z'))).toBe('2027-01-01')   // iarna: UTC+2
    expect(ziBucuresti(new Date('2026-12-31T21:59:00Z'))).toBe('2026-12-31')
    expect(ziBucuresti(new Date('2026-07-15T21:30:00Z'))).toBe('2026-07-16')   // vara: UTC+3
    expect(ziBucuresti(new Date('2026-07-15T20:59:00Z'))).toBe('2026-07-15')
  })
  it('aritmetica pe zile ISO trece corect peste lună, an, an bisect și schimbarea orei', () => {
    expect(adaugaZile('2026-12-31', 1)).toBe('2027-01-01')
    expect(adaugaZile('2028-02-28', 1)).toBe('2028-02-29')
    expect(adaugaZile('2027-03-28', 1)).toBe('2027-03-29')   // schimbarea orei în România (ultima duminică din martie)
    expect(adaugaZile('2026-10-19', 61)).toBe('2026-12-19')
    expect(ziSaptamana('2026-12-01')).toBe(1)                 // marți
    expect(ziSaptamana('2026-12-21')).toBe(0)                 // luni
    expect(esteIsoValid('2027-02-29')).toBe(false)
    expect(esteIsoValid('2028-02-29')).toBe(true)
    expect(esteIsoValid('2026-1-01')).toBe(false)
    expect(fmtZi('2026-12-05')).toBe('05.12.2026')
  })
  it('grila lunii: începe luni, conține toată luna, fără rânduri goale', () => {
    const dec = grilaLuna(2026, 11)
    expect(dec[0][0]).toMatchObject({ iso: '2026-11-30', inLuna: false })
    expect(dec[0][1]).toMatchObject({ iso: '2026-12-01', inLuna: true, zi: 1 })
    expect(dec.flat().filter(z => z.inLuna).length).toBe(31)
    expect(dec.length).toBe(5)
    const feb = grilaLuna(2027, 1)                         // 1 februarie 2027 = luni, 28 de zile -> exact 4 săptămâni
    expect(feb.length).toBe(4)
    expect(feb[0][0].iso).toBe('2027-02-01')
    expect(feb[3][6].iso).toBe('2027-02-28')
    expect(dec[0][5].weekend && dec[0][6].weekend && !dec[0][4].weekend).toBe(true)
    expect(lunaVecina(2026, 11, 1)).toEqual({ an: 2027, luna: 0 })
    expect(lunaVecina(2027, 0, -1)).toEqual({ an: 2026, luna: 11 })
  })
  it('alegerea perioadei: început, sfârșit, inversare, reluare', () => {
    let s = alegeZi(null, '2027-03-10')
    expect(s).toEqual({ start: '2027-03-10', sfarsit: null })
    s = alegeZi(s, '2027-03-08')                           // înainte de început -> noul început
    expect(s).toEqual({ start: '2027-03-08', sfarsit: null })
    s = alegeZi(s, '2027-03-12')
    expect(s).toEqual({ start: '2027-03-08', sfarsit: '2027-03-12' })
    expect(inPerioada(s, '2027-03-08') && inPerioada(s, '2027-03-12') && !inPerioada(s, '2027-03-13')).toBe(true)
    expect(alegeZi(s, '2027-03-20')).toEqual({ start: '2027-03-20', sfarsit: null })
    expect(alegeZi({ start: '2027-03-08', sfarsit: null }, '2027-03-08')).toEqual({ start: '2027-03-08', sfarsit: '2027-03-08' })
    expect(zileCalendaristice('2027-03-08', '2027-03-12')).toBe(5)
  })
  it('validarea perioadei = regulile depunerii (ordine, același an)', () => {
    expect(valideazaPerioada('2027-03-08', '2027-03-12')).toBe(null)
    expect(valideazaPerioada('2027-03-08', '2027-03-08')).toBe(null)
    expect(valideazaPerioada('2027-03-12', '2027-03-08')).toBe('PORTAL_CONCEDIU_INTERVAL')
    expect(valideazaPerioada('2026-12-28', '2027-01-04')).toBe('PORTAL_CONCEDIU_PESTE_ANI')
    expect(valideazaPerioada('2027-03-08', null)).toBe('PERIOADA_INCOMPLETA')
    // codurile sunt cele ale serverului
    expect(MIG).toContain("RAISE EXCEPTION 'PORTAL_CONCEDIU_INTERVAL'")
    expect(MIG).toContain("RAISE EXCEPTION 'PORTAL_CONCEDIU_PESTE_ANI'")
  })
})

describe('observația: validare = regulile serverului', () => {
  const azi = '2026-12-19'
  it('fereastra de 62 de zile (azi și 61 înainte), fără zile viitoare', () => {
    expect(fereastraObservatie(azi)).toEqual({ min: '2026-10-19', max: '2026-12-19' })
    const ok = { tip: 'alta', text: 'x' }
    expect(valideazaObservatie({ ...ok, data: '2026-10-19' }, azi)).toBe(null)
    expect(valideazaObservatie({ ...ok, data: '2026-10-18' }, azi)).toBe('PORTAL_OBS_DATA')
    expect(valideazaObservatie({ ...ok, data: '2026-12-20' }, azi)).toBe('PORTAL_OBS_DATA')
    expect(MIG).toContain('p_data > v_azi OR p_data < v_azi - 61')
  })
  it('tipul pe lista serverului; textul curățat 1..500 caractere, fără caractere de control', () => {
    const b = { data: azi, tip: 'pontaj_gresit' }
    for (const t of ['pontaj_gresit', 'zi_nepontata', 'diurna_lipsa', 'santier_gresit', 'alta']) expect(valideazaObservatie({ ...b, tip: t, text: 'a' }, azi)).toBe(null)
    expect(valideazaObservatie({ ...b, tip: 'corectura', text: 'a' }, azi)).toBe('PORTAL_OBS_TIP')
    expect(valideazaObservatie({ ...b, text: '   \n\t ' }, azi)).toBe('PORTAL_OBS_TEXT')
    expect(valideazaObservatie({ ...b, text: 'a'.repeat(500) }, azi)).toBe(null)
    expect(valideazaObservatie({ ...b, text: 'a'.repeat(501) }, azi)).toBe('PORTAL_OBS_TEXT')
    expect(valideazaObservatie({ ...b, text: '  ' + 'ă'.repeat(500) + '\n\n' }, azi)).toBe(null)  // capetele nu se numără
    expect(valideazaObservatie({ ...b, text: '😀'.repeat(500) }, azi)).toBe(null)                  // caractere, nu unități UTF-16
    expect(valideazaObservatie({ ...b, text: 'a\u0007b' }, azi)).toBe('PORTAL_OBS_TEXT')
    expect(valideazaObservatie({ ...b, text: 'rand 1\r\nrand\t2' }, azi)).toBe(null)
    expect(curataText(' a\r\nb\rc \n')).toBe('a\nb\nc')
    expect(lungimeText('  😀😀 ')).toBe(2)
  })
})

describe('clasificarea rezultatului unui apel (L05 / L18)', () => {
  it('tabelul de cazuri', () => {
    expect(clasificaRezultat(res(null, 200, { id: 1 }))).toBe('ok')
    expect(clasificaRezultat(res(e('PORTAL_CERERE_CONFLICT', 'PT409'), 409))).toBe('conflict')
    expect(clasificaRezultat(res(e('PORTAL_CERERE_NEGASITA', 'PT404'), 404))).toBe('conflict')
    expect(clasificaRezultat(res(e('PORTAL_CONCEDIU_SUPRAPUNERE', 'PT409'), 409))).toBe('refuz')
    expect(clasificaRezultat(res(e('PORTAL_OBS_LIMITA_ZI', 'PT429'), 429))).toBe('refuz')
    expect(clasificaRezultat(res(e('rate limited', ''), 429))).toBe('necunoscut')
    // 429 = limitare (gateway / server); doar limita de observații pe zi (codul nostru) e refuz cert
    expect(clasificaRezultat(res(e('PORTAL_CONCEDIU_SUPRAPUNERE', 'PT409'), 429))).toBe('necunoscut')
    expect(clasificaRezultat(res(e('PORTAL_ACCESS_DENIED', '42501'), 403))).toBe('necunoscut')
    expect(clasificaRezultat(res(e('JWT expired', 'PGRST301'), 401))).toBe('necunoscut')
    expect(clasificaRezultat(res(e('TypeError: Failed to fetch', ''), 0))).toBe('necunoscut')
    expect(clasificaRezultat(res(e('canceling statement due to statement timeout', '57014'), 500))).toBe('necunoscut')
    expect(clasificaRezultat(res(e('x', 'PGRST003'), 504))).toBe('necunoscut')
    expect(clasificaRezultat(res(e('PORTAL_CONCEDIU_SUPRAPUNERE', 'PT409'), undefined))).toBe('necunoscut')
    expect(clasificaRezultat(res(e('PORTAL_CONCEDIU_SUPRAPUNERE', 'PT409'), 408))).toBe('necunoscut')
    expect(clasificaRezultat(res(e('mesaj liber', 'PGRST202'), 404))).toBe('necunoscut')  // funcția lipsă: nu e un refuz al nostru
    expect(clasificaRezultat(null)).toBe('necunoscut')
  })
  it('registrul: iese doar la rezultat dovedit (ok cu id, refuz din lista albă a formularului)', () => {
    expect(decizieIntentie('concediu', res(null, 200, { id: 7, deja: false }))).toBe('gata')
    expect(decizieIntentie('concediu', res(null, 200, null))).toBe('pastreaza')          // ok fără rândul întors = nedovedit
    expect(decizieIntentie('concediu', res(null, 200, { id: '7' }))).toBe('pastreaza')
    expect(decizieIntentie('concediu', res(e('PORTAL_CONCEDIU_SUPRAPUNERE', 'PT409'), 409))).toBe('refuz')
    expect(decizieIntentie('concediu', res(e('PORTAL_CHEIE_FOLOSITA', 'PT409'), 409))).toBe('refuz')
    expect(decizieIntentie('concediu', res(e('PORTAL_RUTA_INVALIDA', 'P0001'), 400))).toBe('pastreaza')
    expect(decizieIntentie('concediu', res(e('PORTAL_ACCESS_DENIED', '42501'), 403))).toBe('pastreaza')
    expect(decizieIntentie('concediu', res(e('TypeError: Failed to fetch', ''), 0))).toBe('pastreaza')
    expect(decizieIntentie('concediu', res(e('PORTAL_OBS_TEXT'), 400))).toBe('pastreaza')     // codul altui formular
    expect(decizieIntentie('observatie', res(e('PORTAL_OBS_LIMITA_ZI', 'PT429'), 429))).toBe('refuz')
    expect(decizieIntentie('observatie', res(e('PORTAL_OBS_TEXT'), 400))).toBe('refuz')
    expect(decizieIntentie('observatie', res(null, 200, { id: 3, stare: 'trimisa', deja: true }))).toBe('gata')
  })
  it('refuzurile care închid intenția sunt verificate DUPĂ căutarea cheii sau pe conținut (ordinea din migrare)', () => {
    const corp = MIG.slice(MIG.indexOf('CREATE FUNCTION public.fn_portal_concediu_depune('), MIG.indexOf('CREATE FUNCTION public.fn_portal_concediu_anuleaza('))
    const iCheie = corp.indexOf('WHERE c.portal_cheie = p_cheie')
    for (const c of ['PORTAL_CONCEDIU_INTERVAL', 'PORTAL_CONCEDIU_PESTE_ANI', 'PORTAL_CONCEDIU_FARA_ZILE_LUCRATOARE', 'PORTAL_CONCEDIU_SUPRAPUNERE']) {
      expect(corp.indexOf(`'${c}'`)).toBeGreaterThan(iCheie)
    }
    const obs = MIG.slice(MIG.indexOf('CREATE FUNCTION public.fn_portal_observatie_depune('), MIG.indexOf('CREATE FUNCTION public.fn_portal_observatie_lista('))
    const iCheieO = obs.indexOf('WHERE o.cheie_client = p_cheie')
    for (const c of ['PORTAL_OBS_DATA', 'PORTAL_OBS_LIMITA_ZI', 'PORTAL_OBS_POZA_LIPSA']) expect(obs.indexOf(`'${c}'`)).toBeGreaterThan(iCheieO)
  })
})

describe('registrul intenției (L04 / L05)', () => {
  const mem = () => { const m = new Map(); return { getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k), m } }
  const cheie = '0f8fad5b-d9cb-469f-a165-70867728950e'
  it('scrie, recitește, finalizează DOAR pe cheia ei; o intrare pe cont și formular', () => {
    const st = mem()
    const i = { cheie, continut: { start: '2027-03-08', sfarsit: '2027-03-12' } }
    expect(scrieIntentie(st, 'u1', 'concediu', i)).toBe(true)
    expect(citesteIntentie(st, 'u1', 'concediu')).toMatchObject({ ...i, stare: 'in_zbor' })
    expect(citesteIntentie(st, 'u2', 'concediu')).toBe(null)
    expect(citesteIntentie(st, 'u1', 'observatie')).toBe(null)
    expect(cheieRegistru('u1', 'concediu')).toBe('gazpet.portal.intentie.u1.concediu')
    expect(finalizeazaIntentie(st, 'u1', 'concediu', K2)).toBe(false)                    // alt cheie: nu atinge nimic
    expect(citesteIntentie(st, 'u1', 'concediu').stare).toBe('in_zbor')
    expect(finalizeazaIntentie(st, 'u1', 'concediu', cheie)).toBe(true)
    expect(citesteIntentie(st, 'u1', 'concediu')).toMatchObject({ cheie, stare: 'finalizata' })
    expect(intentieDeschisa(st, 'u1', 'concediu')).toBe(null)                             // finalizata nu se mai arată ca deschisă
  })
  it('o scriere care nu se poate verifica = false (apelul nu pornește)', () => {
    const plin = { getItem: () => null, setItem: () => { throw new Error('QuotaExceededError') }, removeItem: () => {} }
    expect(scrieIntentie(plin, 'u1', 'concediu', { cheie, continut: {} })).toBe(false)
    const uituc = { getItem: () => null, setItem: () => {}, removeItem: () => {} }
    expect(scrieIntentie(uituc, 'u1', 'concediu', { cheie, continut: {} })).toBe(false)
  })
  it('intrare deteriorată = corupt (blochează), nu „nimic”', () => {
    const st = mem()
    st.setItem(cheieRegistru('u1', 'concediu'), '{nu e json')
    expect(citesteIntentie(st, 'u1', 'concediu')).toEqual({ corupt: true })
    st.setItem(cheieRegistru('u1', 'concediu'), JSON.stringify({ cheie: 'nu-e-uuid', continut: {} }))
    expect(citesteIntentie(st, 'u1', 'concediu')).toEqual({ corupt: true })
    st.setItem(cheieRegistru('u1', 'concediu'), JSON.stringify({ cheie, continut: {}, stare: 'altceva' }))
    expect(citesteIntentie(st, 'u1', 'concediu')).toEqual({ corupt: true })
    expect(intentieDeschisa(st, 'u1', 'concediu')).toEqual({ corupt: true })
  })
  it('conținutul canonic (același obiect se trimite și se compară)', () => {
    expect(continutIntentie('concediu', { start: '2027-03-08', sfarsit: '2027-03-12', extra: 1 })).toEqual({ start: '2027-03-08', sfarsit: '2027-03-12' })
    expect(continutIntentie('observatie', { data: '2026-12-19', tip: 'alta', text: ' a\r\nb ' })).toEqual({ data: '2026-12-19', tip: 'alta', text: 'a\nb' })
  })
})

// ── Două taburi pe același registru (Jakarinos r1 P1-1 / P1-2): lacăt real (coadă), răspunsuri controlate, ordini inverse ──
describe('trimiteIntentie: două taburi, același registru', () => {
  const mem = () => { const m = new Map(); return { getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k), m } }
  // Web Locks fals cu semantica reală: exclusiv, FIFO, fn rulează abia după ce lacătul anterior s-a eliberat
  const lacate = () => { let coada = Promise.resolve(); return { request: (_n, _o, fn) => { const p = coada.then(() => fn()); coada = p.catch(() => {}); return p } } }
  const amanat = () => { let rez; const p = new Promise(r => { rez = r }); return { p, rez } }
  const C = { start: '2027-03-08', sfarsit: '2027-03-12' }
  const cheiNoi = () => { const l = [K1, K2, K3]; return () => l.shift() }
  const OK = id => res(null, 200, { id, deja: false })
  const RETEA = res(e('TypeError: Failed to fetch', ''), 0)

  it('P1-1: tabul A (rezultat necunoscut) retrimite CU CHEIA LUI după ce tabul B a lămurit-o; nicio cheie nouă', async () => {
    const st = mem(), locks = lacate(), chei = cheiNoi(), trimise = []
    const apel = r => async i => { trimise.push(i.cheie); return r }
    const a1 = await trimiteIntentie({ storage: st, uid: 'u', formular: 'concediu', continut: C, apel: apel(RETEA), locks, cheieNoua: chei })
    expect(a1.stare).toBe('necunoscut')
    const peEcranA = a1.intentie
    // tabul B se deschide pe intenția din registru și o lămurește
    const deschisaB = intentieDeschisa(st, 'u', 'concediu')
    const b = await trimiteIntentie({ storage: st, uid: 'u', formular: 'concediu', peEcran: deschisaB, apel: apel(res(null, 200, { id: 9, deja: true })), locks, cheieNoua: chei })
    expect(b.stare).toBe('gata')
    expect(citesteIntentie(st, 'u', 'concediu')).toMatchObject({ cheie: K1, stare: 'finalizata' })
    // tabul A apasă „Retrimite” pe ecranul vechi: tot K1 (serverul întoarce „deja”)
    const a2 = await trimiteIntentie({ storage: st, uid: 'u', formular: 'concediu', peEcran: peEcranA, apel: apel(res(null, 200, { id: 9, deja: true })), locks, cheieNoua: chei })
    expect(a2.stare).toBe('gata')
    expect(trimise).toEqual([K1, K1, K1])
    // registrul golit de alt program (ex. ștergerea datelor site-ului): retrimiterea A rămâne tot pe K1
    st.m.clear()
    const a3 = await trimiteIntentie({ storage: st, uid: 'u', formular: 'concediu', peEcran: peEcranA, apel: apel(RETEA), locks, cheieNoua: chei })
    expect(a3.intentie.cheie).toBe(K1)
    expect(trimise).toEqual([K1, K1, K1, K1])
  })
  it('retrimiterea de pe ecran (K1) când alt tab are ALTĂ intenție în zbor (K2) = blocat, nimic trimis, K2 neatinsă', async () => {
    const st = mem(), trimise = []
    scrieIntentie(st, 'u', 'concediu', { cheie: K2, continut: { start: '2027-04-01', sfarsit: '2027-04-02' } })
    const r = await trimiteIntentie({ storage: st, uid: 'u', formular: 'concediu', peEcran: { cheie: K1, continut: C }, apel: async i => { trimise.push(i.cheie); return OK(1) }, locks: lacate(), cheieNoua: cheiNoi() })
    expect(r.stare).toBe('blocat'); expect(r.intentie.cheie).toBe(K2)
    expect(trimise).toEqual([])
    expect(citesteIntentie(st, 'u', 'concediu')).toMatchObject({ cheie: K2, stare: 'in_zbor' })
    expect(mesajTrimitere(r, 'cererea')).toMatch(/altă fereastră/)
  })
  it('P1-2: două taburi trimit SIMULTAN aceeași cerere nouă -> un singur apel; al doilea cere confirmarea omului', async () => {
    const st = mem(), locks = lacate(), chei = cheiNoi(), trimise = [], d = amanat()
    const pA = trimiteIntentie({ storage: st, uid: 'u', formular: 'observatie', continut: { data: '2026-12-19', tip: 'alta', text: 'x' }, apel: async i => { trimise.push(i.cheie); return d.p }, locks, cheieNoua: chei })
    const pB = trimiteIntentie({ storage: st, uid: 'u', formular: 'observatie', continut: { data: '2026-12-19', tip: 'alta', text: 'x' }, apel: async i => { trimise.push(i.cheie); return OK(2) }, locks, cheieNoua: chei })
    await Promise.resolve(); await Promise.resolve()
    expect(trimise).toEqual([K1])                    // B așteaptă lacătul
    d.rez(OK(1))
    expect((await pA).stare).toBe('gata')
    expect((await pB).stare).toBe('identica_recenta')
    expect(trimise).toEqual([K1])
    // omul confirmă explicit: abia atunci a doua observație, cu cheie nouă
    const c = await trimiteIntentie({ storage: st, uid: 'u', formular: 'observatie', continut: { data: '2026-12-19', tip: 'alta', text: 'x' }, confirmIdentica: true, apel: async i => { trimise.push(i.cheie); return OK(2) }, locks, cheieNoua: chei })
    expect(c.stare).toBe('gata')
    expect(trimise).toEqual([K1, K2])
  })
  it('P1-2: B cu alt conținut așteaptă A; A rămâne necunoscută -> B blocat, nimic trimis', async () => {
    const st = mem(), locks = lacate(), chei = cheiNoi(), trimise = [], d = amanat()
    const pA = trimiteIntentie({ storage: st, uid: 'u', formular: 'concediu', continut: C, apel: async i => { trimise.push(i.cheie); return d.p }, locks, cheieNoua: chei })
    const pB = trimiteIntentie({ storage: st, uid: 'u', formular: 'concediu', continut: { start: '2027-04-01', sfarsit: '2027-04-02' }, apel: async i => { trimise.push(i.cheie); return OK(2) }, locks, cheieNoua: chei })
    d.rez(RETEA)
    expect((await pA).stare).toBe('necunoscut')
    const b = await pB
    expect(b.stare).toBe('blocat')
    expect(b.intentie.cheie).toBe(K1)
    expect(trimise).toEqual([K1])
  })
  it('P1-2 (ordine inversă): un răspuns întârziat pentru K1 nu închide intenția mai nouă K2', async () => {
    const st = mem(), chei = cheiNoi()
    // fără serializare între cele două (lacăt care nu așteaptă), ca să forțăm ordinea: K1 pornește, K2 e scris peste, apoi K1 răspunde
    const faraCoada = { request: (_n, _o, fn) => fn() }
    const d = amanat()
    const pA = trimiteIntentie({ storage: st, uid: 'u', formular: 'concediu', continut: C, apel: async () => d.p, locks: faraCoada, cheieNoua: chei })
    await Promise.resolve()
    scrieIntentie(st, 'u', 'concediu', { cheie: K2, continut: { start: '2027-04-01', sfarsit: '2027-04-02' } })
    d.rez(OK(1))
    expect((await pA).stare).toBe('gata')
    expect(citesteIntentie(st, 'u', 'concediu')).toMatchObject({ cheie: K2, stare: 'in_zbor' })
    // renunțarea la K1 nu atinge K2 nici ea
    expect((await renuntaIntentie({ storage: st, uid: 'u', formular: 'concediu', cheie: K1, locks: faraCoada })).stare).toBe('neschimbat')
    expect(citesteIntentie(st, 'u', 'concediu')).toMatchObject({ cheie: K2, stare: 'in_zbor' })
    expect((await renuntaIntentie({ storage: st, uid: 'u', formular: 'concediu', cheie: K2, locks: faraCoada })).stare).toBe('renuntata')
    expect(intentieDeschisa(st, 'u', 'concediu')).toBe(null)
  })
  it('fără Web Locks / lacăt ocupat / registru nescris / excepție la apel', async () => {
    const trimise = []
    const apel = async i => { trimise.push(i.cheie); return OK(1) }
    expect((await trimiteIntentie({ storage: mem(), uid: 'u', formular: 'concediu', continut: C, apel, locks: null, cheieNoua: cheiNoi() })).stare).toBe('fara_lacat')
    expect((await trimiteIntentie({ storage: mem(), uid: 'u', formular: 'concediu', continut: C, apel, locks: {}, cheieNoua: cheiNoi() })).stare).toBe('fara_lacat')
    const ocupat = { request: async () => { const x = new Error('t'); x.name = 'TimeoutError'; throw x } }
    expect((await trimiteIntentie({ storage: mem(), uid: 'u', formular: 'concediu', continut: C, apel, locks: ocupat, cheieNoua: cheiNoi() })).stare).toBe('ocupat')
    const uituc = { getItem: () => null, setItem: () => {}, removeItem: () => {} }
    expect((await trimiteIntentie({ storage: uituc, uid: 'u', formular: 'concediu', continut: C, apel, locks: lacate(), cheieNoua: cheiNoi() })).stare).toBe('fara_registru')
    expect(trimise).toEqual([])
    const st = mem()
    const r = await trimiteIntentie({ storage: st, uid: 'u', formular: 'concediu', continut: C, apel: async () => { throw new TypeError('NetworkError') }, locks: lacate(), cheieNoua: cheiNoi() })
    expect(r.stare).toBe('necunoscut')
    expect(citesteIntentie(st, 'u', 'concediu')).toMatchObject({ cheie: K1, stare: 'in_zbor' })
    // registru deteriorat = blocat (nimic trimis)
    const cor = mem(); cor.setItem(cheieRegistru('u', 'concediu'), '{x')
    expect((await trimiteIntentie({ storage: cor, uid: 'u', formular: 'concediu', continut: C, apel, locks: lacate(), cheieNoua: cheiNoi() })).stare).toBe('blocat')
    expect(trimise).toEqual([])
  })
  it('refuz dovedit -> intenția se închide; altă cerere poate porni', async () => {
    const st = mem(), chei = cheiNoi()
    const r = await trimiteIntentie({ storage: st, uid: 'u', formular: 'concediu', continut: C, apel: async () => res(e('PORTAL_CONCEDIU_SUPRAPUNERE', 'PT409'), 409), locks: lacate(), cheieNoua: chei })
    expect(r.stare).toBe('refuz')
    expect(intentieDeschisa(st, 'u', 'concediu')).toBe(null)
    const r2 = await trimiteIntentie({ storage: st, uid: 'u', formular: 'concediu', continut: { start: '2027-04-01', sfarsit: '2027-04-02' }, apel: async () => OK(5), locks: lacate(), cheieNoua: chei })
    expect(r2.stare).toBe('gata'); expect(r2.intentie.cheie).toBe(K2)
  })
  it('formularele folosesc DOAR trimiteIntentie / renuntaIntentie (nicio scriere directă în registru)', () => {
    for (const f of ['./portal/PortalConcediu.jsx', './portal/PortalObservatii.jsx']) {
      const c = faraComentarii(citeste(f))
      expect(c).toMatch(/await trimiteIntentie\(\{ storage, uid, formular: FORMULAR, continut, peEcran, confirmIdentica,/)
      expect(c).toMatch(/await renuntaIntentie\(\{ storage, uid, formular: FORMULAR, cheie: intentie\?\.cheie \}\)/)
      expect(c).not.toMatch(/scrieIntentie|stergeIntentie|finalizeazaIntentie|localStorage\.(setItem|removeItem)/)
      expect(c).toMatch(/const peEcran = intentie \|\| null/)
    }
  })
  it('uuid v4 (cu și fără randomUUID)', () => {
    const re = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/
    expect(uuidNou({ getRandomValues: a => { for (let i = 0; i < a.length; i++) a[i] = 255; return a } })).toMatch(re)
    expect(uuidNou({ randomUUID: () => K1 })).toBe(K1)
    expect(() => uuidNou({})).toThrow()
  })
})

describe('paginarea keyset (L23)', () => {
  const pagini = (...p) => { const apeluri = []; return { apeluri, adu: async (dupa, lim) => { apeluri.push([dupa, lim]); return p.shift() } } }
  it('citește până la pagina GOALĂ (nu până la o pagină incompletă)', async () => {
    const f = pagini(res(null, 200, [{ id: 9 }, { id: 8 }]), res(null, 200, [{ id: 5 }]), res(null, 200, []))
    expect((await toatePaginile(f.adu, () => true, 2)).map(r => r.id)).toEqual([9, 8, 5])
    expect(f.apeluri).toEqual([[null, 2], [8, 2], [5, 2]])
  })
  it('eroare = excepție (nu listă parțială), ordine greșită = excepție, abandon = null', async () => {
    await expect(toatePaginile(pagini(res(null, 200, [{ id: 3 }]), res(e('x'), 500)).adu)).rejects.toMatchObject({ message: 'x' })
    await expect(toatePaginile(pagini(res(null, 200, [{ id: 3 }, { id: 4 }])).adu)).rejects.toThrow(/Ordinea/)
    await expect(toatePaginile(pagini(res(null, 200, null)).adu)).rejects.toThrow(/neașteptat/)
    let viu = true
    const f = pagini(res(null, 200, [{ id: 3 }]), res(null, 200, []))
    const p = toatePaginile(async (d, l) => { const r = await f.adu(d, l); viu = false; return r }, () => viu)
    expect(await p).toBe(null)
  })
  it('plafonul de pagini = eroare vizibilă', async () => {
    let id = 1e9
    await expect(toatePaginile(async () => res(null, 200, [{ id: id-- }]), () => true, 1)).rejects.toThrow(/plafon/)
    expect(MAX_PAGINI).toBeGreaterThanOrEqual(10)
  })
})

describe('concediiHr / hrObservatiiLogica (ecranele HR și MP)', () => {
  it('rezultatul unei acțiuni cu versiune', () => {
    expect(rezultatActiune(res(null, 200, { id: 1 }))).toBe('ok')
    expect(rezultatActiune(res(e('CONCEDIU_CONFLICT', 'PT409'), 409))).toBe('conflict')
    expect(rezultatActiune(res(e('CONCEDIU_NEGASITA', 'PT404'), 404))).toBe('conflict')
    expect(rezultatActiune(res(e('PORTAL_OBS_CONFLICT', 'PT409'), 409))).toBe('conflict')
    expect(rezultatActiune(res(e('CONCEDIU_MOTIV'), 400))).toBe('refuz')
    expect(rezultatActiune(res(e('CONCEDIU_ACCES_REFUZAT', '42501'), 403))).toBe('refuz')
    expect(rezultatActiune(res(e('TypeError: Failed to fetch', ''), 0))).toBe('necunoscut')
    expect(rezultatActiune(res(e('x', '57014'), 500))).toBe('necunoscut')
    expect(rezultatActiune(res(e('CONCEDIU_CONFLICT', 'PT409'), 408))).toBe('necunoscut')
    expect(ceruReincarcare(e('CONCEDIU_CONFLICT'))).toBe(true)
    expect(ceruReincarcare(e('CONCEDIU_MOTIV'))).toBe(false)
  })
  it('ce s-a schimbat la conflict: stare, aprobator, perioadă, dispariție', () => {
    const v = { id: 1, status: 'depusa', versiune: 2, aprobator_id: 'a', data_start: '2027-03-08', data_sfarsit: '2027-03-12', nr_zile_lucratoare: 5 }
    expect(descrieSchimbare(v, { ...v, status: 'aprobata_mp', versiune: 3 })).toBe('S-a schimbat starea: depusă → aprobată de manager.')
    expect(descrieSchimbare(v, { ...v, aprobator_id: 'b', versiune: 3 }, { a: 'POPESCU ION', b: 'IONESCU DAN' })).toBe('S-a schimbat aprobatorul: POPESCU ION → IONESCU DAN.')
    expect(descrieSchimbare(v, { ...v, aprobator_id: null, versiune: 3 }, { a: 'POPESCU ION' })).toBe('S-a schimbat aprobatorul: POPESCU ION → HR (fără manager de proiect).')
    expect(descrieSchimbare(v, { ...v, data_sfarsit: '2027-03-15', nr_zile_lucratoare: 6, versiune: 3 })).toBe('S-a schimbat perioada: 08.03.2027–12.03.2027 (5 z) → 08.03.2027–15.03.2027 (6 z).')
    expect(descrieSchimbare(v, null)).toMatch(/nu mai apare/)
    expect(descrieSchimbare(v, { ...v, versiune: 4 })).toMatch(/alte câmpuri/)
    // rândurile MP au „stare”, nu „status”
    expect(descrieSchimbare({ ...v, status: undefined, stare: 'depusa' }, { ...v, status: undefined, stare: 'respinsa' })).toBe('S-a schimbat starea: depusă → respinsă.')
  })
  it('motivul pasului MP făcut de HR: cerut pe portal și pe cererile altui aprobator; altfel motivul fix', () => {
    expect(motivPasMpCerut({ sursa: 'portal', aprobator_id: 'hr' }, 'hr')).toBe(true)
    expect(motivPasMpCerut({ sursa: 'portal', aprobator_id: null }, 'hr')).toBe(true)
    expect(motivPasMpCerut({ sursa: 'erp', aprobator_id: 'mp' }, 'hr')).toBe(true)
    expect(motivPasMpCerut({ sursa: 'erp', aprobator_id: 'hr' }, 'hr')).toBe(false)
    expect(motivPasMpCerut({ sursa: 'reconciliere', aprobator_id: null }, 'hr')).toBe(false)
    expect(MOTIV_HR_APROBATOR.trim().length).toBeGreaterThan(0)
    expect(MOTIV_HR_APROBATOR.length).toBeLessThanOrEqual(500)   // limita fn_concediu_hr_decide
  })
  it('opțiunile de reasignare: HR doar dacă azi e un MP; fără aprobatorul actual, fără solicitant, doar profiluri cu fișă', () => {
    const prof = [{ id: 'a', name: 'A', employee_id: 1 }, { id: 'b', name: 'B', employee_id: 2 }, { id: 'c', name: 'C', employee_id: null }, { id: 'd', name: 'D', employee_id: 9 }]
    expect(optiuniReasignare({ aprobator_id: 'a', employee_id: 9 }, prof).map(o => o.valoare)).toEqual(['HR', 'b'])
    expect(optiuniReasignare({ aprobator_id: null, employee_id: 9 }, prof).map(o => o.valoare)).toEqual(['a', 'b'])
  })
  it('observații HR: avertismentul (ore / sume / șantier) și validarea răspunsului', () => {
    expect(semnaleRaspuns('Ai 8 ore pe 12.11')).toEqual(['ore'])
    expect(semnaleRaspuns('S-au adăugat 2h.')).toEqual(['ore'])
    expect(semnaleRaspuns('Diferența e 150 lei')).toEqual(['sume'])
    expect(semnaleRaspuns('primești 45 € în plus')).toEqual(['sume'])
    expect(semnaleRaspuns('diurna de 60 a fost adăugată')).toContain('sume (diurnă)')
    expect(semnaleRaspuns('Ai fost pe Șantierul Domnești')).toEqual(['șantierul'])
    expect(semnaleRaspuns('Am corectat, mulțumim.')).toEqual([])
    expect(semnaleRaspuns('Am verificat diurna, e în regulă.')).toEqual([])
    expect(semnaleRaspuns('orele au fost corectate')).toEqual([])   // fără cifre, nu e o oră scrisă
    expect(valideazaRaspuns('  ok  ')).toBe(null)
    expect(valideazaRaspuns('   ')).toBe('PORTAL_OBS_RASPUNS')
    expect(valideazaRaspuns('a'.repeat(1001))).toBe('PORTAL_OBS_RASPUNS')
    expect(valideazaRaspuns('a\u0000')).toBe('PORTAL_OBS_RASPUNS')
    expect(poatePrelua({ stare: 'trimisa' }) && !poatePrelua({ stare: 'preluata' })).toBe(true)
    expect(poateRaspunde({ stare: 'preluata' }) && !poateRaspunde({ stare: 'rezolvata' })).toBe(true)
  })
  it('fiecare cod de refuz al RPC-urilor HR / MP din 20270305a are text în ecran; fiecare cod al RPC-urilor portalului are text în /m', () => {
    const corpuri = (lista) => lista.map(f => { const i = MIG.indexOf(`CREATE FUNCTION public.${f}(`); return MIG.slice(i, MIG.indexOf('$fn$;', i)) }).join('\n')
    const coduri = s => new Set([...s.matchAll(/RAISE EXCEPTION '([A-Z_]+)' USING ERRCODE/g)].map(m => m[1]))
    const hr = coduri(corpuri(['fn_concediu_mp_lista', 'fn_concediu_mp_decide', 'fn_concediu_hr_decide', 'fn_concediu_hr_perioada', 'fn_concediu_hr_reasigneaza',
      'fn_portal_obs_hr_preia', 'fn_portal_obs_hr_raspunde', 'fn_hr_cereri_stare']))
    expect(hr.size).toBeGreaterThan(10)
    for (const c of hr) expect(mesajConcedii({ message: c, hint: '__hint__' }), c).not.toBe('__hint__')
    const portal = coduri(corpuri([...RPC_ANGAJAT, 'fn_portal_angajat_curent', 'fn_portal_concediu_sold_calc']))
    expect(portal.size).toBeGreaterThan(10)
    for (const c of portal) expect(mesajPortal({ message: c, hint: '__hint__' }), c).not.toBe('__hint__')
    expect(cuiAjunge('manager_proiect', 'POPESCU ION')).toBe('Managerul de proiect: POPESCU ION')
    expect(cuiAjunge('hr', null)).toBe('HR')
    expect(cuiAjunge(null, null)).toBe(null)
  })
  it('coloanele citite de ecranul HR „Observații” există în tabelul din migrare', () => {
    const tab = MIG.slice(MIG.indexOf('CREATE TABLE public.portal_observatii ('), MIG.indexOf('CREATE INDEX portal_observatii_angajat_zi_idx'))
    for (const c of COLOANE_OBS.split(',').map(s => s.trim())) expect(tab).toMatch(new RegExp(`\\n  ${c} `))
  })
})

// ── Static ──────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
// Semnăturile din migrări: numele parametrilor + care sunt obligatorii (fără DEFAULT)
function semnatura(sql, f) {
  const i = sql.indexOf(`FUNCTION public.${f}(`)
  if (i < 0) return null
  let j = i + `FUNCTION public.${f}(`.length, d = 1, k = j
  while (d > 0 && k < sql.length) { if (sql[k] === '(') d++; else if (sql[k] === ')') d--; k++ }
  const params = sql.slice(j, k - 1).split(',').map(s => s.trim()).filter(Boolean)
  return params.map(p => ({ nume: p.split(/\s+/)[0], obligatoriu: !/\bDEFAULT\b/i.test(p) }))
}
// Apelurile RPC dintr-un fișier: supabase.rpc('f', { ... }) / client.rpc(...) / apelRpc('f', { ... })
function apeluri(cod) {
  return [...cod.matchAll(/(?:\.rpc|\bapelRpc)\(\s*'([a-z0-9_]+)'\s*(?:,\s*\{([^}]*)\})?\s*\)/g)].map(m => ({ f: m[1], chei: m[2] == null ? [] : [...m[2].matchAll(/(p_[a-z0-9_]+)\s*:/g)].map(x => x[1]) }))
}
// RPC-uri chemate de cod existent (neatins de F1b), create în producție înaintea migrărilor versionate din repo
const FARA_MIGRARE_IN_REPO = ['fn_concediu_autogen']
const ANGAJAT = ['./portal/portalLogica.js', './portal/portalStil.js', './portal/CalendarPerioada.jsx', './portal/PortalConcediu.jsx', './portal/PortalObservatii.jsx', './portal/PortalAngajat.jsx']
const F1B = [...ANGAJAT, './ConcediiDeAprobat.jsx', './HrObservatiiPortal.jsx', './hrObservatiiLogica.js', './concediiHr.js', './TabConcedii.jsx', './AppMobilManageri.jsx']

describe('static: ecranele angajatului', () => {
  for (const f of ANGAJAT) {
    it(`${f}: fără tabele directe, fără stocare / realtime / fetch, fără HTML brut, fără pontaj`, () => {
      const cod = faraComentarii(citeste(f))
      expect(cod).not.toMatch(/\.from\(/)
      expect(cod).not.toMatch(/\.storage\b|\.channel\(|\bfetch\(|XMLHttpRequest|dangerouslySetInnerHTML|innerHTML/)
      expect(cod).not.toMatch(/pontaj_records|v_pontaj|check_in|check_out|lunch_break|site_id|\bnorma\b|sites\b|executie_proiecte|user_module_access|employee_id/)
      for (const a of apeluri(cod)) expect(RPC_ANGAJAT).toContain(a.f)
    })
  }
  it('lista RPC-urilor angajatului = exact funcțiile cu EXECUTE pentru teren din migrare', () => {
    const grant = MIG.slice(MIG.indexOf('GRANT EXECUTE ON FUNCTION public.fn_portal_concediu_sold()'))
    const bloc = grant.slice(0, grant.indexOf(';'))
    expect(bloc).toMatch(/TO teren$/)
    const din = [...bloc.matchAll(/public\.(fn_[a-z_]+)\(/g)].map(m => m[1]).sort()
    expect(din).toEqual([...RPC_ANGAJAT].sort())
  })
  it('toate cele 6 RPC-uri ale angajatului sunt chemate (concediu + observații), poza trimisă NULL', () => {
    const cod = ANGAJAT.map(f => faraComentarii(citeste(f))).join('\n')
    const chemate = new Set(apeluri(cod).map(a => a.f))
    for (const f of RPC_ANGAJAT) expect(chemate.has(f)).toBe(true)
    expect(cod).toMatch(/p_poza: null/)
    // anularea trimite versiunea văzută; depunerile trimit cheia din registru (aceeași la retrimitere) și conținutul canonic al intenției
    expect(cod).toMatch(/fn_portal_concediu_anuleaza', \{ p_cerere: c\.id, p_versiune_asteptata: c\.versiune \}/)
    // depunerile trimit cheia și conținutul INTENȚIEI (i = cea aleasă de trimiteIntentie sub lacăt), nu valorile formularului
    expect(cod).toMatch(/fn_portal_concediu_depune', \{ p_cheie: i\.cheie, p_data_start: i\.continut\.start, p_data_sfarsit: i\.continut\.sfarsit \}/)
    expect(cod).toMatch(/fn_portal_observatie_depune', \{ p_cheie: i\.cheie, p_data: i\.continut\.data, p_tip: i\.continut\.tip, p_text: i\.continut\.text, p_poza: null \}/)
    for (const f of ['./portal/PortalConcediu.jsx', './portal/PortalObservatii.jsx']) {
      const c = faraComentarii(citeste(f))
      expect(c.indexOf('if (trimitRef.current) return')).toBeLessThan(c.indexOf('await trimiteIntentie('))
    }
  })
  it('/m: contul teren e recunoscut din JWT ÎNAINTEA oricărei citiri de tabel și primește doar portalul', () => {
    const cod = faraComentarii(citeste('./AppMobilManageri.jsx'))
    const i = cod.indexOf('if (esteContTeren(session))')
    expect(i).toBeGreaterThan(0)
    const ef = cod.slice(cod.indexOf('useEffect(() => {'), i)
    expect(ef).not.toMatch(/\.from\(|\.rpc\(/)
    expect(cod.slice(i, i + 200)).toMatch(/return \}/)
    expect(cod).toMatch(/if \(teren\) return <Shell><PortalAngajat /)
  })
})

describe('static: RPC-urile chemate de fișierele F1b există, cu parametrii semnăturii', () => {
  for (const f of F1B) {
    it(f, () => {
      const cod = faraComentarii(citeste(f))
      for (const a of apeluri(cod)) {
        if (FARA_MIGRARE_IN_REPO.includes(a.f)) continue
        expect(semnatura(TOATE_MIG, a.f), `${a.f} nu există în supabase/migrations`).not.toBe(null)
        const sem = semnatura(MIG, a.f)
        if (!sem) continue                                      // funcții mai vechi (ex. fn_zile_lucratoare): doar existența
        for (const k of a.chei) expect(sem.map(p => p.nume), `${a.f}: parametru necunoscut ${k}`).toContain(k)
        for (const p of sem.filter(p => p.obligatoriu)) expect(a.chei, `${a.f}: lipsește ${p.nume}`).toContain(p.nume)
      }
    })
  }
  it('fiecare literal fn_ chemat ca RPC trece prin forma recunoscută de test (nimic ascuns)', () => {
    for (const f of F1B) {
      // singura excepție: corpul ambalajului apelRpc din TabConcedii (numele vine din apelurile apelRpc('fn_…'), verificate mai sus)
      const cod = faraComentarii(citeste(f)).replace('const apelRpc = async (f, args) => { try { return await supabase.rpc(f, args) }', '')
      const toate = [...cod.matchAll(/(?:\.rpc|\bapelRpc)\(/g)].length
      expect(apeluri(cod).length, f).toBe(toate)
    }
  })
})

describe('static: ecranele ERP (MP / HR) și TabConcedii', () => {
  it('TabConcedii nu mai cheamă RPC-urile retrase de 20270305b și cheamă înlocuitoarele cu versiune', () => {
    const cod = faraComentarii(citeste('./TabConcedii.jsx'))
    for (const f of ['fn_concediu_hr_semneaza', 'fn_concediu_hr_respinge', 'fn_concediu_hr_actualizeaza_perioada']) expect(cod).not.toContain(`'${f}'`)
    const b = citeste('../supabase/migrations/20270305b_portal_f1a_retrage_rpc_vechi.sql')
    expect(b).toMatch(/REVOKE EXECUTE ON FUNCTION public\.fn_concediu_hr_semneaza\(bigint, text\), public\.fn_concediu_hr_respinge\(bigint, text\),\s*public\.fn_concediu_hr_actualizeaza_perioada\(bigint, date, date, integer\) FROM authenticated;/)
    const chemate = new Set(apeluri(cod).map(a => a.f))
    for (const f of ['fn_concediu_hr_decide', 'fn_concediu_hr_perioada', 'fn_concediu_hr_reasigneaza']) expect(chemate.has(f)).toBe(true)
    // fiecare decizie / editare trimite starea și versiunea văzute ale rândului de pe ecran
    for (const a of apeluri(cod).filter(a => ['fn_concediu_hr_decide', 'fn_concediu_hr_perioada', 'fn_concediu_hr_reasigneaza'].includes(a.f))) {
      expect(a.chei).toContain('p_stare_asteptata'); expect(a.chei).toContain('p_versiune_asteptata')
    }
    // FIECARE apel (nu doar unul) trimite starea și versiunea rândului de pe ecran (c în listă, cerere în modalul de perioadă)
    const blocuri = [...cod.matchAll(/apelRpc\('(fn_concediu_hr_decide|fn_concediu_hr_reasigneaza)', \{([^}]*)\}/g)]
    expect(blocuri.length).toBe(3)
    for (const b of blocuri) expect(b[2]).toMatch(/p_stare_asteptata: c\.status, (p_aprobator_anterior_asteptat: c\.aprobator_id \?\? null, )?p_versiune_asteptata: c\.versiune \}?$/)
    const per = [...cod.matchAll(/supabase\.rpc\('fn_concediu_hr_perioada', \{([^}]*)\}/g)]
    expect(per.length).toBe(1)
    expect(per[0][1]).toMatch(/p_cerere: cerere\.id, .*p_stare_asteptata: cerere\.status, p_versiune_asteptata: cerere\.versiune\s*$/)
    expect(cod).toMatch(/p_aprobator_anterior_asteptat: c\.aprobator_id \?\? null/)
  })
  it('ecranul MP nu citește tabele și decide doar prin fn_concediu_mp_decide cu starea / versiunea văzute', () => {
    const cod = faraComentarii(citeste('./ConcediiDeAprobat.jsx'))
    expect(cod).not.toMatch(/\.from\(/)
    expect(new Set(apeluri(cod).map(a => a.f))).toEqual(new Set(['fn_concediu_mp_lista', 'fn_concediu_mp_decide']))
    expect(cod).toMatch(/p_stare_asteptata: c\.stare, p_versiune_asteptata: c\.versiune/)
    // r1 P2-3: orice rezultat în afară de ok / motiv lipsă (conflict, refuz ca 42501 după reasignare, necunoscut) reîncarcă și explică;
    // „nu mai e în listă” (null) se deosebește de „reîncărcarea a eșuat” (undefined)
    expect(cod).toMatch(/\} else if \(r === 'refuz' && res\.error\?\.message === 'CONCEDIU_MOTIV'\) \{/)
    expect(cod).toMatch(/const dupa = noua \? \(noua\.find\(x => x\.id === c\.id\) \?\? null\) : undefined/)
  })
  it('ecranul HR „Observații”: doar citire pe portal_observatii (coloane explicite), scrieri doar prin RPC-uri', () => {
    const cod = faraComentarii(citeste('./HrObservatiiPortal.jsx'))
    const tabele = [...cod.matchAll(/\.from\('([a-z_]+)'\)([\s\S]{0,40})/g)]
    expect(tabele.map(t => t[1]).sort()).toEqual(['portal_observatii', 'profiles'])
    for (const t of tabele) expect(t[2]).toMatch(/^\.select\(/)
    expect(cod).not.toMatch(/\.(insert|update|upsert|delete)\(/)
    expect(cod).not.toMatch(/select\('\*'\)/)
    expect(new Set(apeluri(cod).map(a => a.f))).toEqual(new Set(['fn_portal_obs_hr_preia', 'fn_portal_obs_hr_raspunde']))
    expect(cod).toMatch(/fn_portal_obs_hr_preia', \{ p_id: o\.id, p_versiune_asteptata: o\.versiune \}/)
    expect(cod).toMatch(/fn_portal_obs_hr_raspunde', \{ p_id: o\.id, p_stare: raspuns\.stare, p_raspuns: raspuns\.text, p_versiune_asteptata: o\.versiune \}/)
    expect(cod).toContain('AVERTISMENT_RASPUNS')
    // r1 P2-4: încărcarea pornită după o acțiune folosește filtrul CURENT și se aplică doar dacă filtrul e încă același
    expect(cod).toMatch(/const f = filtruRef\.current\n\s*const viu = \(\) => viuRef\.current && g === gen\.current && f === filtruRef\.current/)
    expect(cod).toMatch(/const stari = FILTRE_OBS\[f\]\.stari/)
    expect(cod).not.toMatch(/FILTRE_OBS\[filtru\]/)
    // r1 P2-5: rândul dispărut (null) se deosebește de reîncărcarea eșuată (undefined)
    expect(cod).toMatch(/const x = noua \? \(noua\.find\(y => y\.id === o\.id\) \?\? null\) : undefined/)
  })
  it('niciun fișier F1b nu scrie drepturi (user_module_access / is_owner / profiles)', () => {
    for (const f of F1B) {
      const cod = faraComentarii(citeste(f))
      expect(cod, f).not.toMatch(/from\('(user_module_access|profiles|conturi_teren|portal_destinatari)'\)\s*\.(insert|update|upsert|delete)/)
    }
  })
  it('vizibilitatea tabului MP vine din server (fn_concediu_mp_este_aprobator), fără cheie de modul nouă', () => {
    const app = faraComentarii(citeste('./App.jsx'))
    expect(app).toMatch(/supabase\.rpc\('fn_concediu_mp_este_aprobator'\)/)
    expect(app).toMatch(/<Route path="\/concedii-aprobare" element=\{<ProtectedRoute><Layout>/)
    expect(app).not.toMatch(/requireModule="concedii/)
    const m = faraComentarii(citeste('./AppMobilManageri.jsx'))
    expect(m).toMatch(/supabase\.rpc\('fn_concediu_mp_este_aprobator'\)/)
    expect(semnatura(MIG, 'fn_concediu_mp_este_aprobator')).toEqual([])
  })
})
