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
  citesteRegistru, scrieRegistru, finalizeazaIntentie, intentieDeschisa, ramaneIntentia, intentiePastrata, MAX_FINALIZATE, MAX_RECUPERATE, cuRecuperata, renuntareReusita, mesajRenuntare, trimiteIntentie, renuntaIntentie, continutIntentie, uuidNou,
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
// un tab = alt obiect de stocare (depozitul paginii e legat de el) peste ACELEAȘI date (localStorage comun browserului)
const tab = st => ({ getItem: k => st.getItem(k), setItem: (k, v) => st.setItem(k, v), removeItem: k => st.removeItem(k), m: st.m })
const G = 'b1c2d3e4-0000-4000-8000-00000000000a', G2 = 'b1c2d3e4-0000-4000-8000-00000000000b'
const K1 = '0f8fad5b-d9cb-469f-a165-70867728950e', K2 = '7c9e6679-7425-40de-944b-e07fc1f90ae7', K3 = '16fd2706-8baf-433b-82eb-8c7fada847da', K4 = 'a3bb189e-8bf9-4888-9912-ace4e6543002'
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
  const C1 = { start: '2027-03-08', sfarsit: '2027-03-12' }, C2 = { start: '2027-04-01', sfarsit: '2027-04-02' }
  it('in_zbor și finalizate separate; o intrare pe cont și formular; finalizarea golește in_zbor DOAR pe cheia ei', () => {
    const st = mem()
    expect(citesteRegistru(st, 'u1', 'concediu')).toEqual({ in_zbor: null, finalizate: [], recuperate: [], seq: 0, gen: null })
    expect(scrieRegistru(st, 'u1', 'concediu', { gen: G, in_zbor: { cheie: K1, continut: C1, nr: 1, gen: G }, finalizate: [], seq: 1 })).toBe(true)
    expect(intentieDeschisa(tab(st), 'u1', 'concediu')).toMatchObject({ cheie: K1, continut: C1 })
    expect(intentieDeschisa(tab(st), 'u2', 'concediu')).toBe(null)
    expect(intentieDeschisa(tab(st), 'u1', 'observatie')).toBe(null)
    expect(cheieRegistru('u1', 'concediu')).toBe('gazpet.portal.intentie.u1.concediu')
    // finalizarea altei chei (K2): intră în finalizate, dar K1 rămâne în zbor
    expect(finalizeazaIntentie(st, 'u1', 'concediu', { cheie: K2, continut: C2, nr: 2, gen: G })).toBe(true)
    expect(citesteRegistru(st, 'u1', 'concediu')).toMatchObject({ in_zbor: { cheie: K1 }, finalizate: [{ cheie: K2 }] })
    expect(finalizeazaIntentie(st, 'u1', 'concediu', { cheie: K1, continut: C1, nr: 1, gen: G })).toBe(true)
    expect(citesteRegistru(st, 'u1', 'concediu')).toMatchObject({ in_zbor: null, finalizate: [{ cheie: K1 }, { cheie: K2 }], seq: 2 })   // ordonate după nr
    expect(finalizeazaIntentie(st, 'u1', 'concediu', { cheie: K1, continut: C1, nr: 1, gen: G })).toBe(true)        // o singură dată pe cheie
    expect(citesteRegistru(st, 'u1', 'concediu').finalizate.length).toBe(2)
    expect(intentieDeschisa(tab(st), 'u1', 'concediu')).toBe(null)
  })
  it('finalizatele păstrează cele mai noi MAX_FINALIZATE', () => {
    const st = mem()
    scrieRegistru(st, 'u', 'observatie', { gen: G, in_zbor: null, finalizate: [], seq: MAX_FINALIZATE + 5 })
    for (let i = 0; i < MAX_FINALIZATE + 5; i++) finalizeazaIntentie(st, 'u', 'observatie', { cheie: `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`, continut: { i }, nr: i + 1, gen: G })
    const f = citesteRegistru(st, 'u', 'observatie').finalizate
    expect(f.length).toBe(MAX_FINALIZATE)
    expect(f[0].continut).toEqual({ i: 5 }); expect(f.at(-1).continut).toEqual({ i: MAX_FINALIZATE + 4 })
  })
  it('o scriere care nu se poate verifica = false (apelul nu pornește)', () => {
    const plin = { getItem: () => null, setItem: () => { throw new Error('QuotaExceededError') }, removeItem: () => {} }
    expect(scrieRegistru(plin, 'u1', 'concediu', { gen: G, in_zbor: null, finalizate: [] })).toBe(false)
    const uituc = { getItem: () => null, setItem: () => {}, removeItem: () => {} }
    expect(scrieRegistru(uituc, 'u1', 'concediu', { gen: G, in_zbor: null, finalizate: [] })).toBe(false)
  })
  it('intrare deteriorată = corupt (blochează), nu „nimic”', () => {
    const st = mem()
    const pune = v => st.setItem(cheieRegistru('u1', 'concediu'), v)
    for (const v of ['{nu e json', '[]', JSON.stringify({ in_zbor: null }), JSON.stringify({ in_zbor: { cheie: 'nu-e-uuid', continut: {} }, finalizate: [] }),
      JSON.stringify({ in_zbor: null, finalizate: [{ cheie: K1 }] }),
      JSON.stringify({ in_zbor: { cheie: K1, continut: {} }, finalizate: [], seq: 1 }),                       // fără nr
      JSON.stringify({ in_zbor: { cheie: K1, continut: {}, nr: 3 }, finalizate: [], seq: 2 }),               // nr peste contor
      JSON.stringify({ in_zbor: null, finalizate: [], seq: -1 }),
      JSON.stringify({ in_zbor: null, finalizate: [], seq: 0 }),                                               // fără gen
      JSON.stringify({ gen: G, in_zbor: null, finalizate: [{ cheie: K1, continut: {}, nr: 1, gen: G2 }], seq: 1 }),   // finalizată din altă generație
      JSON.stringify({ gen: G, in_zbor: { cheie: K1, continut: {}, nr: 3, gen: G }, finalizate: [], recuperate: [], seq: 2 }),
      JSON.stringify({ gen: G, in_zbor: null, finalizate: [], seq: 0 }),                                      // fără recuperate
      JSON.stringify({ gen: G, in_zbor: null, finalizate: [], recuperate: [{ cheie: K1, continut: {} }], seq: 0 })]) {
      pune(v)
      expect(citesteRegistru(st, 'u1', 'concediu'), v).toEqual({ corupt: true })
      expect(intentieDeschisa(st, 'u1', 'concediu')).toEqual({ corupt: true })
    }
  })
  it('conținutul canonic (același obiect se trimite și se compară)', () => {
    expect(continutIntentie('concediu', { start: '2027-03-08', sfarsit: '2027-03-12', extra: 1 })).toEqual(C1)
    expect(continutIntentie('observatie', { data: '2026-12-19', tip: 'alta', text: ' a\r\nb ' })).toEqual({ data: '2026-12-19', tip: 'alta', text: 'a\nb' })
  })
})

// ── Două / trei taburi pe același registru (Jakarinos r1 P1-1 / P1-2, r2 P1-1 / P1-2 / P2): lacăt real (coadă FIFO cu anulare), răspunsuri
// controlate, ordini inverse ──
describe('trimiteIntentie: mai multe taburi, același registru', () => {
  const mem = () => { const m = new Map(); return { getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k), m } }
  // Web Locks fals cu semantica reală: exclusiv, FIFO; o cerere încă neacordată se anulează prin signal (AbortError), iar fn ei nu mai rulează
  const lacate = () => {
    let coada = Promise.resolve()
    return { request: (_n, opt, fn) => new Promise((rez, resp) => {
      let st = 'asteapta'
      opt?.signal?.addEventListener('abort', () => { if (st === 'asteapta') { st = 'anulat'; const x = new Error('anulat'); x.name = 'AbortError'; resp(x) } })
      coada = coada.then(async () => { if (st === 'anulat') return; st = 'acordat'; try { rez(await fn()) } catch (x) { resp(x) } })
    }) }
  }
  const amanat = () => { let rez; const p = new Promise(r => { rez = r }); return { p, rez } }
  const C = { start: '2027-03-08', sfarsit: '2027-03-12' }, C2 = { start: '2027-04-01', sfarsit: '2027-04-02' }
  const X = { data: '2026-12-19', tip: 'alta', text: 'x' }, Y = { data: '2026-12-18', tip: 'alta', text: 'y' }
  const cheiNoi = () => { const l = [K1, K2, K3, K4]; return () => l.shift() }
  const OK = id => res(null, 200, { id, deja: false })
  const RETEA = res(e('TypeError: Failed to fetch', ''), 0)

  it('r1 P1-1: tabul A (rezultat necunoscut) retrimite CU CHEIA LUI după ce tabul B a lămurit-o; nicio cheie nouă', async () => {
    const st = mem(), locks = lacate(), chei = cheiNoi(), trimise = []
    const apel = r => async i => { trimise.push(i.cheie); return r }
    const a1 = await trimiteIntentie({ storage: st, uid: 'u', formular: 'concediu', continut: C, apel: apel(RETEA), locks, cheieNoua: chei })
    expect(a1.stare).toBe('necunoscut')
    const peEcranA = a1.intentie
    const b = await trimiteIntentie({ storage: st, uid: 'u', formular: 'concediu', peEcran: intentieDeschisa(st, 'u', 'concediu'), apel: apel(res(null, 200, { id: 9, deja: true })), locks, cheieNoua: chei })
    expect(b.stare).toBe('gata')
    expect(citesteRegistru(st, 'u', 'concediu')).toMatchObject({ in_zbor: null, finalizate: [{ cheie: K1 }] })
    const a2 = await trimiteIntentie({ storage: st, uid: 'u', formular: 'concediu', peEcran: peEcranA, apel: apel(res(null, 200, { id: 9, deja: true })), locks, cheieNoua: chei })
    expect(a2.stare).toBe('gata')
    st.m.clear()                                        // registrul golit (ex. datele site-ului șterse): retrimiterea A rămâne pe K1
    const a3 = await trimiteIntentie({ storage: st, uid: 'u', formular: 'concediu', peEcran: peEcranA, apel: apel(RETEA), locks, cheieNoua: chei })
    expect(a3.intentie.cheie).toBe(K1)
    expect(trimise).toEqual([K1, K1, K1, K1])
  })
  it('r2 P1-2: trei taburi - retrimiterea veche K1/X NU șterge evidența lui K2/Y; formularul vechi Y cere confirmare (nimic trimis)', async () => {
    const st = mem(), locks = lacate(), chei = cheiNoi(), trimise = []
    const apel = r => async i => { trimise.push(i.cheie); return r }
    const a = await trimiteIntentie({ storage: st, uid: 'u', formular: 'observatie', continut: X, apel: apel(RETEA), locks, cheieNoua: chei })   // A: K1/X necunoscut
    await trimiteIntentie({ storage: st, uid: 'u', formular: 'observatie', peEcran: intentieDeschisa(st, 'u', 'observatie'), apel: apel(OK(1)), locks, cheieNoua: chei })  // B lămurește K1
    const b2 = await trimiteIntentie({ storage: st, uid: 'u', formular: 'observatie', continut: Y, apel: apel(OK(2)), locks, cheieNoua: chei })  // B: Y/K2
    expect(b2.stare).toBe('gata'); expect(b2.intentie.cheie).toBe(K2)
    const a2 = await trimiteIntentie({ storage: st, uid: 'u', formular: 'observatie', peEcran: a.intentie, apel: apel(res(null, 200, { id: 1, deja: true })), locks, cheieNoua: chei })
    expect(a2.stare).toBe('gata')
    expect(citesteRegistru(st, 'u', 'observatie').finalizate.map(x => x.cheie)).toEqual([K1, K2])
    // C are formularul Y pregătit: fără confirmare explicită nu pleacă nimic
    const c = await trimiteIntentie({ storage: st, uid: 'u', formular: 'observatie', continut: Y, confirmIdentica: false, apel: apel(OK(3)), locks, cheieNoua: chei })
    expect(c.stare).toBe('identica_recenta')
    expect(trimise).toEqual([K1, K1, K2, K1])
  })
  it('r2 P1-1: doar confirmIdentica === true e confirmare (un eveniment de clic / alt obiect NU)', async () => {
    const st = mem(), locks = lacate(), chei = cheiNoi(), trimise = []
    const apel = async i => { trimise.push(i.cheie); return OK(1) }
    await trimiteIntentie({ storage: st, uid: 'u', formular: 'observatie', continut: X, apel, locks, cheieNoua: chei })
    for (const conf of [{ type: 'click', target: {} }, 'true', 1, [], () => true]) {
      expect((await trimiteIntentie({ storage: st, uid: 'u', formular: 'observatie', continut: X, confirmIdentica: conf, apel, locks, cheieNoua: chei })).stare).toBe('identica_recenta')
    }
    expect(trimise).toEqual([K1])
    expect((await trimiteIntentie({ storage: st, uid: 'u', formular: 'observatie', continut: X, confirmIdentica: true, apel, locks, cheieNoua: chei })).stare).toBe('gata')
    expect(trimise).toEqual([K1, K2])
  })
  it('retrimiterea de pe ecran (K1) când alt tab are ALTĂ intenție în zbor (K2) = blocat, nimic trimis, K2 neatinsă', async () => {
    const st = mem(), trimise = []
    scrieRegistru(st, 'u', 'concediu', { gen: G, in_zbor: { cheie: K2, continut: C2, nr: 5, gen: G }, finalizate: [], seq: 5 })
    const r = await trimiteIntentie({ storage: st, uid: 'u', formular: 'concediu', peEcran: { cheie: K1, continut: C, nr: 1, gen: G }, apel: async i => { trimise.push(i.cheie); return OK(1) }, locks: lacate(), cheieNoua: cheiNoi() })
    expect(r.stare).toBe('blocat'); expect(r.intentie.cheie).toBe(K2)
    expect(trimise).toEqual([])
    expect(citesteRegistru(st, 'u', 'concediu')).toMatchObject({ in_zbor: { cheie: K2 } })
    expect(mesajTrimitere(r, 'cererea')).toMatch(/altă fereastră/)
  })
  it('r3 P1: retrimiterea unei intenții EVACUATE (K0 ieșită din listă) nu scoate o intenție mai nouă; Y cere tot confirmare', async () => {
    const st = mem(), locks = lacate(), trimise = []
    const U = i => `00000000-0000-4000-8000-${String(100 + i).padStart(12, '0')}`
    let k = 0
    const chei = () => U(k++)
    const apel = r => async i => { trimise.push(i.cheie); return r }
    const a = await trimiteIntentie({ storage: st, uid: 'u', formular: 'observatie', continut: X, apel: apel(RETEA), locks, cheieNoua: chei })   // A: K0/X, nr 1
    expect(a.intentie.nr).toBe(1)
    await trimiteIntentie({ storage: st, uid: 'u', formular: 'observatie', peEcran: intentieDeschisa(st, 'u', 'observatie'), apel: apel(OK(1)), locks, cheieNoua: chei })   // B lămurește K0
    await trimiteIntentie({ storage: st, uid: 'u', formular: 'observatie', continut: Y, apel: apel(OK(2)), locks, cheieNoua: chei })                                         // B: Y, nr 2
    for (let i = 0; i < MAX_FINALIZATE - 1; i++) {
      expect((await trimiteIntentie({ storage: st, uid: 'u', formular: 'observatie', continut: { data: '2026-12-17', tip: 'alta', text: 'z' + i }, apel: apel(OK(3 + i)), locks, cheieNoua: chei })).stare).toBe('gata')
    }
    const inainte = citesteRegistru(st, 'u', 'observatie')
    expect(inainte.finalizate.length).toBe(MAX_FINALIZATE)
    expect(inainte.finalizate.some(x => x.cheie === U(0))).toBe(false)                 // K0 a ieșit din listă
    expect(inainte.finalizate[0].continut).toEqual(Y)
    // A retrimite K0 de pe ecranul vechi: serverul o întoarce „deja”; lista NU se schimbă (K0 e mai veche decât toate)
    const a2 = await trimiteIntentie({ storage: st, uid: 'u', formular: 'observatie', peEcran: a.intentie, apel: apel(res(null, 200, { id: 1, deja: true })), locks, cheieNoua: chei })
    expect(a2.stare).toBe('gata'); expect(a2.intentie.cheie).toBe(U(0))
    expect(citesteRegistru(st, 'u', 'observatie').finalizate).toEqual(inainte.finalizate)
    // C cu formularul Y: tot confirmare, nimic trimis
    const n = trimise.length
    expect((await trimiteIntentie({ storage: st, uid: 'u', formular: 'observatie', continut: Y, apel: apel(OK(99)), locks, cheieNoua: chei })).stare).toBe('identica_recenta')
    expect(trimise.length).toBe(n)
    // o intenție nouă după toate acestea primește nr mai mare decât oricare (contorul nu coboară)
    const nou = await trimiteIntentie({ storage: st, uid: 'u', formular: 'observatie', continut: { data: '2026-12-16', tip: 'alta', text: 'nou' }, apel: apel(OK(100)), locks, cheieNoua: chei })
    expect(nou.intentie.nr).toBe(MAX_FINALIZATE + 2)
  })
  it('r4 P1: intenția din memorie a unui registru PIERDUT (altă generație) se retrimite cu cheia ei, dar nu evacuează finalizatele refăcute', async () => {
    const st = mem(), locks = lacate(), trimise = [], tB = tab(st), tC = tab(st)
    const U = i => `00000000-0000-4000-8000-${String(500 + i).padStart(12, '0')}`
    let k = 0
    const chei = () => U(k++)
    const apel = r => async i => { trimise.push(i.cheie); return r }
    // generația 1: A pornește K0 după 20 de intenții (nr 21), rezultat necunoscut, și o ține în memorie
    for (let i = 0; i < MAX_FINALIZATE; i++) await trimiteIntentie({ storage: st, uid: 'u', formular: 'observatie', continut: { data: '2026-12-10', tip: 'alta', text: 'v' + i }, apel: apel(OK(i)), locks, cheieNoua: chei, genNoua: () => G })
    const a = await trimiteIntentie({ storage: st, uid: 'u', formular: 'observatie', continut: X, apel: apel(RETEA), locks, cheieNoua: chei, genNoua: () => G })
    expect(a.intentie).toMatchObject({ nr: 21, gen: G })
    // registrul se pierde; B reface lista în generația 2: Y + 19 altele (nr 1..20)
    st.m.clear()
    await trimiteIntentie({ storage: tB, uid: 'u', formular: 'observatie', continut: Y, apel: apel(OK(100)), locks, cheieNoua: chei, genNoua: () => G2 })
    for (let i = 0; i < MAX_FINALIZATE - 1; i++) await trimiteIntentie({ storage: tB, uid: 'u', formular: 'observatie', continut: { data: '2026-12-11', tip: 'alta', text: 'w' + i }, apel: apel(OK(200 + i)), locks, cheieNoua: chei, genNoua: () => G2 })
    const inainte = citesteRegistru(st, 'u', 'observatie')
    expect(inainte.gen).toBe(G2); expect(inainte.seq).toBe(MAX_FINALIZATE); expect(inainte.finalizate[0].continut).toEqual(Y)
    // A retrimite K0 (nr 21, generația 1): aceeași cheie; lista și contorul generației 2 neschimbate
    const a2 = await trimiteIntentie({ storage: st, uid: 'u', formular: 'observatie', peEcran: a.intentie, apel: apel(res(null, 200, { id: 1, deja: true })), locks, cheieNoua: chei, genNoua: () => G2 })
    expect(a2.stare).toBe('gata'); expect(a2.intentie.cheie).toBe(U(MAX_FINALIZATE))
    expect(trimise.at(-1)).toBe(U(MAX_FINALIZATE))
    const dupa = citesteRegistru(st, 'u', 'observatie')
    expect({ ...dupa, recuperate: [] }).toEqual({ ...inainte, recuperate: [] })
    expect(dupa.recuperate.map(x => x.cheie)).toEqual([U(MAX_FINALIZATE)])
    // C cu Y: tot confirmare, nimic trimis
    const n = trimise.length
    expect((await trimiteIntentie({ storage: tC, uid: 'u', formular: 'observatie', continut: Y, apel: apel(OK(999)), locks, cheieNoua: chei, genNoua: () => G2 })).stare).toBe('identica_recenta')
    expect(trimise.length).toBe(n)
    // intenția de pe ecran fără nr / gen valide = invalidă
    expect((await trimiteIntentie({ storage: st, uid: 'u', formular: 'observatie', peEcran: { cheie: K1, continut: X, nr: 1 }, apel: apel(OK(1)), locks, cheieNoua: chei })).stare).toBe('blocat')
    expect((await trimiteIntentie({ storage: st, uid: 'u', formular: 'observatie', peEcran: { cheie: K1, continut: X, gen: G }, apel: apel(OK(1)), locks, cheieNoua: chei })).stare).toBe('blocat')
  })
  it('r5 P1: X recuperat dintr-un registru pierdut și lămurit cere confirmare la retrimiterea ca intenție nouă; Y rămâne protejată', async () => {
    const st = mem(), locks = lacate(), trimise = [], tB = tab(st), tC = tab(st)
    const chei = cheiNoi()
    const apel = r => async i => { trimise.push(i.cheie); return r }
    // A: X cu K1 în generația G1, răspuns pierdut; A ține intenția în memorie
    const a = await trimiteIntentie({ storage: st, uid: 'u', formular: 'observatie', continut: X, apel: apel(RETEA), locks, cheieNoua: chei, genNoua: () => G })
    st.m.clear()                                                                     // registrul se pierde
    // B: Y în generația G2
    const b = await trimiteIntentie({ storage: tB, uid: 'u', formular: 'observatie', continut: Y, apel: apel(OK(2)), locks, cheieNoua: chei, genNoua: () => G2 })
    expect(b.intentie.gen).toBe(G2)
    // A retrimite K1: „deja”, gata; X intră în recuperate, nu în finalizatele G2
    const a2 = await trimiteIntentie({ storage: st, uid: 'u', formular: 'observatie', peEcran: a.intentie, apel: apel(res(null, 200, { id: 1, deja: true })), locks, cheieNoua: chei, genNoua: () => G2 })
    expect(a2.stare).toBe('gata')
    const reg = citesteRegistru(st, 'u', 'observatie')
    expect(reg.finalizate.map(x => x.cheie)).toEqual([K2]); expect(reg.recuperate.map(x => x.cheie)).toEqual([K1]); expect(reg.seq).toBe(1)
    // C: X fără confirmare -> identica_recenta, ZERO apeluri; Y la fel
    const n = trimise.length
    expect((await trimiteIntentie({ storage: tC, uid: 'u', formular: 'observatie', continut: X, apel: apel(OK(9)), locks, cheieNoua: chei, genNoua: () => G2 })).stare).toBe('identica_recenta')
    expect((await trimiteIntentie({ storage: tC, uid: 'u', formular: 'observatie', continut: Y, apel: apel(OK(9)), locks, cheieNoua: chei, genNoua: () => G2 })).stare).toBe('identica_recenta')
    expect(trimise.length).toBe(n)
    // a doua lămurire a lui K1 nu o dublează în recuperate
    await trimiteIntentie({ storage: st, uid: 'u', formular: 'observatie', peEcran: a.intentie, apel: apel(res(null, 200, { id: 1, deja: true })), locks, cheieNoua: chei, genNoua: () => G2 })
    expect(citesteRegistru(st, 'u', 'observatie').recuperate.length).toBe(1)
    // o intenție nouă Z (scrie in_zbor, apoi se finalizează) nu șterge recuperatele: X cere în continuare confirmare
    expect((await trimiteIntentie({ storage: tC, uid: 'u', formular: 'observatie', continut: { data: '2026-12-15', tip: 'alta', text: 'z' }, apel: apel(OK(10)), locks, cheieNoua: chei, genNoua: () => G2 })).stare).toBe('gata')
    expect(citesteRegistru(st, 'u', 'observatie').recuperate.map(x => x.cheie)).toEqual([K1])
    const m = trimise.length
    expect((await trimiteIntentie({ storage: tC, uid: 'u', formular: 'observatie', continut: X, apel: apel(OK(11)), locks, cheieNoua: chei, genNoua: () => G2 })).stare).toBe('identica_recenta')
    expect(trimise.length).toBe(m)
  })
  it('r5 P1: renunțarea la o intenție din altă generație o trece în recuperate; recuperate ține ultimele MAX_RECUPERATE', async () => {
    const st = mem(), locks = lacate()
    const a = await trimiteIntentie({ storage: st, uid: 'u', formular: 'concediu', continut: C, apel: async () => RETEA, locks, cheieNoua: cheiNoi(), genNoua: () => G })
    st.m.clear()
    scrieRegistru(st, 'u', 'concediu', { gen: G2, in_zbor: a.intentie, finalizate: [], recuperate: [], seq: 0 })   // in_zbor din G1 într-un registru G2
    expect((await renuntaIntentie({ storage: st, uid: 'u', formular: 'concediu', intentie: a.intentie, locks })).stare).toBe('renuntata')
    expect(citesteRegistru(st, 'u', 'concediu')).toMatchObject({ in_zbor: null, finalizate: [], recuperate: [{ cheie: K1, gen: G }] })
    let r = []
    for (let i = 0; i < MAX_RECUPERATE + 3; i++) r = cuRecuperata(r, { cheie: `00000000-0000-4000-8000-${String(900 + i).padStart(12, '0')}`, continut: { i }, nr: 1, gen: G }, G2)
    expect(r.length).toBe(MAX_RECUPERATE); expect(r[0].continut).toEqual({ i: 3 })
    expect(cuRecuperata([], { cheie: K1, continut: {}, nr: 1, gen: G2 }, G2)).toEqual([])                   // aceeași generație nu intră aici
  })
  it('r6 P1: „Renunț” direct dintr-un tab vechi (intenția doar în memorie, registrul pierdut și refăcut) salvează evidența; X cere confirmare', async () => {
    const st = mem(), locks = lacate(), trimise = [], tB = tab(st), tC = tab(st)
    const apel = r => async i => { trimise.push(i.cheie); return r }
    const chei = cheiNoi()
    const a = await trimiteIntentie({ storage: st, uid: 'u', formular: 'observatie', continut: X, apel: apel(RETEA), locks, cheieNoua: chei, genNoua: () => G })
    st.m.clear()                                                                     // registrul se pierde; A ține K1 în memorie
    await trimiteIntentie({ storage: tB, uid: 'u', formular: 'observatie', continut: Y, apel: apel(OK(2)), locks, cheieNoua: chei, genNoua: () => G2 })
    const ren = await renuntaIntentie({ storage: st, uid: 'u', formular: 'observatie', intentie: a.intentie, locks })
    expect(ren.stare).toBe('renuntata'); expect(renuntareReusita(ren)).toBe(true)
    const reg = citesteRegistru(st, 'u', 'observatie')
    expect(reg.finalizate.map(x => x.cheie)).toEqual([K2]); expect(reg.recuperate.map(x => x.cheie)).toEqual([K1]); expect(reg.seq).toBe(1); expect(reg.gen).toBe(G2)
    const n = trimise.length
    expect((await trimiteIntentie({ storage: tC, uid: 'u', formular: 'observatie', continut: X, apel: apel(OK(9)), locks, cheieNoua: chei, genNoua: () => G2 })).stare).toBe('identica_recenta')
    expect(trimise.length).toBe(n)
    // registru complet gol (nicio scriere de după pierdere): renunțarea creează o generație nouă și păstrează evidența în recuperate
    const st2 = mem()
    expect((await renuntaIntentie({ storage: st2, uid: 'u', formular: 'observatie', intentie: a.intentie, locks, genNoua: () => G2 })).stare).toBe('renuntata')
    expect(citesteRegistru(st2, 'u', 'observatie')).toMatchObject({ gen: G2, in_zbor: null, finalizate: [], recuperate: [{ cheie: K1 }], seq: 0 })
    // salvarea care nu se poate verifica = fara_registru, intenția rămâne pe ecran
    const uituc = { getItem: () => null, setItem: () => {}, removeItem: () => {} }
    const r3 = await renuntaIntentie({ storage: uituc, uid: 'u', formular: 'observatie', intentie: a.intentie, locks })
    expect(r3.stare).toBe('fara_registru'); expect(renuntareReusita(r3)).toBe(false)
    // intenția de pe ecran fără formă validă = invalida (nu deblochează)
    expect((await renuntaIntentie({ storage: mem(), uid: 'u', formular: 'observatie', intentie: { cheie: K1 }, locks })).stare).toBe('invalida')
  })
  it('r7 P1-1: „Renunț” cu registrul DETERIORAT și o intenție validă pe ecran: registrul se reface cu evidența ei; X cere confirmare', async () => {
    const st = mem(), locks = lacate(), trimise = []
    const apel = r => async i => { trimise.push(i.cheie); return r }
    const chei = cheiNoi()
    const a = await trimiteIntentie({ storage: st, uid: 'u', formular: 'observatie', continut: X, apel: apel(RETEA), locks, cheieNoua: chei, genNoua: () => G })
    st.setItem(cheieRegistru('u', 'observatie'), '{deteriorat')
    const ren = await renuntaIntentie({ storage: st, uid: 'u', formular: 'observatie', intentie: a.intentie, locks, genNoua: () => G2 })
    expect(ren.stare).toBe('renuntata'); expect(renuntareReusita(ren)).toBe(true)
    expect(citesteRegistru(st, 'u', 'observatie')).toMatchObject({ gen: G2, in_zbor: null, recuperate: [{ cheie: K1 }] })
    const n = trimise.length
    expect((await trimiteIntentie({ storage: st, uid: 'u', formular: 'observatie', continut: X, apel: apel(OK(9)), locks, cheieNoua: chei, genNoua: () => G2 })).stare).toBe('identica_recenta')
    expect(trimise.length).toBe(n)
    // ștergerea reușește, dar salvarea evidenței nu: fara_registru, intenția rămâne pe ecran
    const st2 = mem(); const set2 = st2.setItem
    st2.setItem(cheieRegistru('u', 'observatie'), '{deteriorat')
    st2.setItem = () => { throw new Error('QuotaExceededError') }
    const r2 = await renuntaIntentie({ storage: st2, uid: 'u', formular: 'observatie', intentie: a.intentie, locks, genNoua: () => G2 })
    expect(r2.stare).toBe('fara_registru'); expect(renuntareReusita(r2)).toBe(false)
    st2.setItem = set2
    // ecranul ținea doar indicatorul de registru deteriorat: ștergerea verificată ajunge
    const st3 = mem(); st3.setItem(cheieRegistru('u', 'observatie'), '{x')
    expect((await renuntaIntentie({ storage: st3, uid: 'u', formular: 'observatie', intentie: { corupt: true }, locks })).stare).toBe('sters_corupt')
  })
  it('r7 P1-2: registrul pierdut ÎN TIMPUL apelului reușit se reface cu evidența; salvarea imposibilă = gata_nesalvat (intenția rămâne)', async () => {
    const st = mem(), locks = lacate(), trimise = []
    const chei = cheiNoi()
    // registrul dispare cât apelul e în curs; serverul răspunde cu succes
    const r = await trimiteIntentie({ storage: st, uid: 'u', formular: 'observatie', continut: X, locks, cheieNoua: chei, genNoua: (() => { const g = [G, G2]; return () => g.shift() })(),
      apel: async i => { trimise.push(i.cheie); st.m.clear(); return OK(1) } })
    expect(r.stare).toBe('gata')
    expect(citesteRegistru(st, 'u', 'observatie')).toMatchObject({ gen: G2, in_zbor: null, recuperate: [{ cheie: K1 }] })
    expect((await trimiteIntentie({ storage: st, uid: 'u', formular: 'observatie', continut: X, apel: async i => { trimise.push(i.cheie); return OK(2) }, locks, cheieNoua: chei })).stare).toBe('identica_recenta')
    expect(trimise).toEqual([K1])
    // registrul nu mai poate fi scris după apel: gata_nesalvat, intenția rămâne pe ecran; retrimiterea cu aceeași cheie o salvează
    const st2 = mem(); let blocat = false; const set = st2.setItem
    st2.setItem = (k, v) => { if (blocat) throw new Error('QuotaExceededError'); set(k, v) }
    const g = await trimiteIntentie({ storage: st2, uid: 'u', formular: 'observatie', continut: Y, locks, cheieNoua: cheiNoi(), genNoua: () => G,
      apel: async () => { blocat = true; return OK(3) } })
    expect(g.stare).toBe('gata_nesalvat'); expect(ramaneIntentia(g)).toBe(true)
    expect(mesajTrimitere(g, 'observația')).toMatch(/a ajuns, dar telefonul nu a putut salva/)
    blocat = false
    const g2 = await trimiteIntentie({ storage: st2, uid: 'u', formular: 'observatie', peEcran: g.intentie, locks, apel: async i => { expect(i.cheie).toBe(g.intentie.cheie); return res(null, 200, { id: 3, deja: true }) } })
    expect(g2.stare).toBe('gata')
    expect(citesteRegistru(st2, 'u', 'observatie').finalizate.map(x => x.cheie)).toEqual([g.intentie.cheie])
    // refuz dovedit + salvare imposibilă = refuz_nesalvat (intenția rămâne)
    const st3 = mem(); let b3 = false; const set3 = st3.setItem
    st3.setItem = (k, v) => { if (b3) throw new Error('QuotaExceededError'); set3(k, v) }
    const rf = await trimiteIntentie({ storage: st3, uid: 'u', formular: 'concediu', continut: C, locks, cheieNoua: cheiNoi(), genNoua: () => G,
      apel: async () => { b3 = true; return res(e('PORTAL_CONCEDIU_SUPRAPUNERE', 'PT409'), 409) } })
    expect(rf.stare).toBe('refuz_nesalvat'); expect(ramaneIntentia(rf)).toBe(true)
    expect(ramaneIntentia({ stare: 'gata', intentie: rf.intentie })).toBe(false)
  })
  it('r8 P1 + P2: după „Înapoi” intenția nesalvată revine din depozitul paginii; „Retrimite” doar salvează local (zero apeluri noi)', async () => {
    const st = mem(), locks = lacate(), trimise = []
    let blocat = false; const set = st.setItem
    st.setItem = (k, v) => { if (blocat) throw new Error('QuotaExceededError'); set(k, v) }
    // succes la server, registrul pierdut și nescriibil în timpul apelului
    const g = await trimiteIntentie({ storage: st, uid: 'u', formular: 'observatie', continut: X, locks, cheieNoua: cheiNoi(), genNoua: () => G,
      apel: async i => { trimise.push(i.cheie); st.m.clear(); blocat = true; return OK(1) } })
    expect(g.stare).toBe('gata_nesalvat')
    // formularul a fost demontat („Înapoi”): la redeschidere, intenția revine din depozit (registrul e gol)
    expect(citesteRegistru(st, 'u', 'observatie').gen).toBe(null)
    const redeschis = intentieDeschisa(st, 'u', 'observatie')
    expect(redeschis).toMatchObject({ cheie: K1 })
    expect(intentiePastrata(st, 'u', 'observatie').dovedit.stare).toBe('gata')
    // tot nesalvabil: rămâne gata_nesalvat, FĂRĂ apel la server
    const g2 = await trimiteIntentie({ storage: st, uid: 'u', formular: 'observatie', peEcran: redeschis, locks, apel: async i => { trimise.push(i.cheie); return OK(1) } })
    expect(g2.stare).toBe('gata_nesalvat'); expect(g2.doarSalvare).toBe(true)
    blocat = false
    const g3 = await trimiteIntentie({ storage: st, uid: 'u', formular: 'observatie', peEcran: redeschis, locks, apel: async i => { trimise.push(i.cheie); return OK(1) } })
    expect(g3.stare).toBe('gata'); expect(g3.res.data.id).toBe(1)
    expect(trimise).toEqual([K1])                                                       // un singur apel la server, în total
    expect(intentieDeschisa(st, 'u', 'observatie')).toBe(null)
    expect(intentiePastrata(st, 'u', 'observatie')).toBe(null)
    expect((await trimiteIntentie({ storage: st, uid: 'u', formular: 'observatie', continut: X, locks, apel: async () => OK(9) })).stare).toBe('identica_recenta')
    // refuz dovedit nesalvat (ex. limita zilei): „Retrimite” NU mai întreabă serverul (mâine ar putea accepta)
    const st2 = mem(); let b2 = false; const set2 = st2.setItem
    st2.setItem = (k, v) => { if (b2) throw new Error('QuotaExceededError'); set2(k, v) }
    const apeluri2 = []
    const rf = await trimiteIntentie({ storage: st2, uid: 'u', formular: 'observatie', continut: Y, locks, cheieNoua: cheiNoi(), genNoua: () => G,
      apel: async i => { apeluri2.push(i.cheie); b2 = true; return res(e('PORTAL_OBS_LIMITA_ZI', 'PT429'), 429) } })
    expect(rf.stare).toBe('refuz_nesalvat')
    expect(mesajTrimitere(rf, 'observația')).toMatch(/nu se mai trimite nimic/)
    expect(mesajTrimitere(rf, 'observația')).not.toMatch(/același răspuns/)
    b2 = false
    const rf2 = await trimiteIntentie({ storage: st2, uid: 'u', formular: 'observatie', peEcran: intentieDeschisa(st2, 'u', 'observatie'), locks, apel: async i => { apeluri2.push(i.cheie); return OK(5) } })
    expect(rf2.stare).toBe('refuz'); expect(rf2.res.error.message).toBe('PORTAL_OBS_LIMITA_ZI')
    expect(apeluri2.length).toBe(1)
  })
  it('depozitul paginii: o intenție necunoscută supraviețuiește pierderii registrului; renunțarea și rezultatul salvat o scot; separat pe localStorage', async () => {
    const st = mem(), locks = lacate()
    const a = await trimiteIntentie({ storage: st, uid: 'u', formular: 'concediu', continut: C, apel: async () => RETEA, locks, cheieNoua: cheiNoi(), genNoua: () => G })
    st.m.clear()
    expect(intentieDeschisa(st, 'u', 'concediu')).toMatchObject({ cheie: K1 })
    expect(intentieDeschisa(mem(), 'u', 'concediu')).toBe(null)                        // alt localStorage = alt depozit
    expect((await renuntaIntentie({ storage: st, uid: 'u', formular: 'concediu', intentie: a.intentie, locks, genNoua: () => G2 })).stare).toBe('renuntata')
    expect(intentiePastrata(st, 'u', 'concediu')).toBe(null)
    expect(intentieDeschisa(st, 'u', 'concediu')).toBe(null)
  })
  it('r9 P1: intenția RECUPERATĂ din registru la deschidere intră în depozit; renunțarea nesalvată + „Înapoi” nu o pierd', async () => {
    const st = mem(), locks = lacate(), trimise = []
    const a = await trimiteIntentie({ storage: st, uid: 'u', formular: 'observatie', continut: X, apel: async i => { trimise.push(i.cheie); return RETEA }, locks, cheieNoua: cheiNoi(), genNoua: () => G })
    const pagina = tab(st)                                                           // pagina redeschisă: depozit nou, același localStorage
    expect(intentiePastrata(pagina, 'u', 'observatie')).toBe(null)
    expect(intentieDeschisa(pagina, 'u', 'observatie')).toMatchObject({ cheie: K1 })
    expect(intentiePastrata(pagina, 'u', 'observatie').intentie.cheie).toBe(K1)    // recuperată = reținută
    st.setItem(cheieRegistru('u', 'observatie'), '{deteriorat')
    const set = st.setItem
    st.setItem = () => { throw new Error('QuotaExceededError') }                    // ștergerea merge, salvarea nu
    const ren = await renuntaIntentie({ storage: pagina, uid: 'u', formular: 'observatie', intentie: a.intentie, locks })
    expect(ren.stare).toBe('fara_registru')
    expect(st.getItem(cheieRegistru('u', 'observatie'))).toBe(null)
    // „Înapoi” + redeschidere pe aceeași pagină: intenția revine din depozit
    expect(intentieDeschisa(pagina, 'u', 'observatie')).toMatchObject({ cheie: K1 })
    st.setItem = set
    // fără intenția de pe ecran, o observație nouă nu pornește cât pagina ține K1 (nimic trimis)
    const nou = await trimiteIntentie({ storage: pagina, uid: 'u', formular: 'observatie', continut: X, apel: async i => { trimise.push(i.cheie); return OK(2) }, locks, cheieNoua: cheiNoi() })
    expect(nou.stare).toBe('blocat'); expect(nou.intentie.cheie).toBe(K1)
    expect(trimise).toEqual([K1])
    // retrimiterea K1 (ce face formularul) lămurește; apoi depozitul se golește
    const r = await trimiteIntentie({ storage: pagina, uid: 'u', formular: 'observatie', peEcran: intentieDeschisa(pagina, 'u', 'observatie'), apel: async i => { trimise.push(i.cheie); return res(null, 200, { id: 1, deja: true }) }, locks })
    expect(r.stare).toBe('gata'); expect(trimise).toEqual([K1, K1])
    expect(intentiePastrata(pagina, 'u', 'observatie')).toBe(null)
  })
  it('r9 P1: renunțarea și retrimiterea rețin intenția de pe ecran în depozit ÎNAINTE de operație (eșecul nu o pierde)', async () => {
    const st = mem(), locks = lacate()
    const a = await trimiteIntentie({ storage: st, uid: 'u', formular: 'observatie', continut: X, apel: async () => RETEA, locks, cheieNoua: cheiNoi(), genNoua: () => G })
    const set = st.setItem
    st.setItem = () => { throw new Error('QuotaExceededError') }
    // pagină nouă (depozit gol) care ține intenția doar în starea formularului: renunțarea eșuează -> intenția e în depozit
    const p1 = tab(st)
    expect((await renuntaIntentie({ storage: p1, uid: 'u', formular: 'observatie', intentie: a.intentie, locks })).stare).toBe('fara_registru')
    expect(intentiePastrata(p1, 'u', 'observatie').intentie.cheie).toBe(K1)
    // la fel retrimiterea care nu poate scrie registrul (fara_registru, nimic trimis)
    const p2 = tab(st), trimise = []
    const r = await trimiteIntentie({ storage: p2, uid: 'u', formular: 'observatie', peEcran: a.intentie, apel: async i => { trimise.push(i.cheie); return OK(1) }, locks })
    expect(r.stare).toBe('fara_registru'); expect(trimise).toEqual([])
    expect(intentiePastrata(p2, 'u', 'observatie').intentie.cheie).toBe(K1)
    st.setItem = set
  })
  it('r4 P2: registrul deteriorat care nu se poate șterge = fara_registru (nu e prezentat ca reușit)', async () => {
    const st = mem()
    st.setItem(cheieRegistru('u', 'concediu'), '{x')
    st.removeItem = () => { throw new Error('SecurityError') }
    const r1 = await renuntaIntentie({ storage: st, uid: 'u', formular: 'concediu', intentie: { corupt: true }, locks: lacate() })
    expect(r1.stare).toBe('fara_registru'); expect(renuntareReusita(r1)).toBe(false)
    const st2 = mem()
    st2.setItem(cheieRegistru('u', 'concediu'), '{x')
    st2.removeItem = () => {}                          // „șterge” fără efect: verificarea lipsei prinde
    const r2 = await renuntaIntentie({ storage: st2, uid: 'u', formular: 'concediu', intentie: { corupt: true }, locks: lacate() })
    expect(r2.stare).toBe('fara_registru')
    const st3 = mem()
    st3.setItem(cheieRegistru('u', 'concediu'), '{x')
    const r3 = await renuntaIntentie({ storage: st3, uid: 'u', formular: 'concediu', intentie: { corupt: true }, locks: lacate() })
    expect(r3.stare).toBe('sters_corupt'); expect(renuntareReusita(r3)).toBe(true)
    expect(citesteRegistru(st3, 'u', 'concediu')).toEqual({ in_zbor: null, finalizate: [], recuperate: [], seq: 0, gen: null })
  })
  it('r3 P2: renunțarea care nu se poate salva păstrează intenția (fara_registru) și nu e prezentată ca reușită', async () => {
    let blocat = false
    const st = mem()
    const set = st.setItem
    st.setItem = (k, v) => { if (blocat) throw new Error('QuotaExceededError'); set(k, v) }
    const r = await trimiteIntentie({ storage: st, uid: 'u', formular: 'concediu', continut: C, apel: async () => RETEA, locks: lacate(), cheieNoua: cheiNoi() })
    blocat = true
    const ren = await renuntaIntentie({ storage: st, uid: 'u', formular: 'concediu', intentie: r.intentie, locks: lacate() })
    expect(ren.stare).toBe('fara_registru')
    expect(renuntareReusita(ren)).toBe(false)
    expect(mesajRenuntare(ren, 'cererea')).toMatch(/rămâne pornită/)
    expect(mesajRenuntare(ren, 'cererea')).not.toMatch(/Nu s-a trimis nimic/)
    expect(intentieDeschisa(st, 'u', 'concediu')).toMatchObject({ cheie: K1 })
    for (const x of ['renuntata', 'sters_corupt']) expect(renuntareReusita({ stare: x })).toBe(true)
    for (const x of ['neschimbat', 'invalida', 'fara_lacat', 'ocupat', 'fara_registru', undefined]) expect(renuntareReusita({ stare: x })).toBe(false)
  })
  it('două taburi trimit SIMULTAN aceeași observație nouă -> un singur apel; al doilea cere confirmarea', async () => {
    const st = mem(), locks = lacate(), chei = cheiNoi(), trimise = [], d = amanat()
    const pA = trimiteIntentie({ storage: st, uid: 'u', formular: 'observatie', continut: X, apel: async i => { trimise.push(i.cheie); return d.p }, locks, cheieNoua: chei })
    const pB = trimiteIntentie({ storage: st, uid: 'u', formular: 'observatie', continut: X, apel: async i => { trimise.push(i.cheie); return OK(2) }, locks, cheieNoua: chei })
    await Promise.resolve(); await Promise.resolve()
    expect(trimise).toEqual([K1])
    d.rez(OK(1))
    expect((await pA).stare).toBe('gata')
    expect((await pB).stare).toBe('identica_recenta')
    expect(trimise).toEqual([K1])
  })
  it('B cu alt conținut așteaptă A; A rămâne necunoscută -> B blocat, nimic trimis', async () => {
    const st = mem(), locks = lacate(), chei = cheiNoi(), trimise = [], d = amanat()
    const pA = trimiteIntentie({ storage: st, uid: 'u', formular: 'concediu', continut: C, apel: async i => { trimise.push(i.cheie); return d.p }, locks, cheieNoua: chei })
    const pB = trimiteIntentie({ storage: tab(st), uid: 'u', formular: 'concediu', continut: C2, apel: async i => { trimise.push(i.cheie); return OK(2) }, locks, cheieNoua: chei })   // B = alt tab
    d.rez(RETEA)
    expect((await pA).stare).toBe('necunoscut')
    const b = await pB
    expect(b.stare).toBe('blocat'); expect(b.intentie.cheie).toBe(K1)
    expect(trimise).toEqual([K1])
  })
  it('ordine inversă: un răspuns întârziat pentru K1 nu închide intenția mai nouă K2; renunțarea la K1 nu o atinge nici ea', async () => {
    const st = mem(), chei = cheiNoi()
    const faraCoada = { request: (_n, _o, fn) => fn() }      // fără serializare, ca să forțăm ordinea
    const d = amanat()
    const pA = trimiteIntentie({ storage: st, uid: 'u', formular: 'concediu', continut: C, apel: async () => d.p, locks: faraCoada, cheieNoua: chei })
    await Promise.resolve()
    { const g = citesteRegistru(st, 'u', 'concediu').gen; scrieRegistru(st, 'u', 'concediu', { gen: g, in_zbor: { cheie: K2, continut: C2, nr: 5, gen: g }, finalizate: [], seq: 5 }) }   // altă intenție, ACEEAȘI generație
    d.rez(OK(1))
    expect((await pA).stare).toBe('gata')
    expect(citesteRegistru(st, 'u', 'concediu')).toMatchObject({ in_zbor: { cheie: K2 }, finalizate: [{ cheie: K1 }] })
    const k1 = (await pA).intentie
    expect((await renuntaIntentie({ storage: st, uid: 'u', formular: 'concediu', intentie: k1, locks: faraCoada })).stare).toBe('renuntata')
    expect(citesteRegistru(st, 'u', 'concediu').finalizate.filter(x => x.cheie === K1).length).toBe(1)
    expect(intentieDeschisa(st, 'u', 'concediu')).toMatchObject({ cheie: K2 })
    expect((await renuntaIntentie({ storage: st, uid: 'u', formular: 'concediu', intentie: intentieDeschisa(st, 'u', 'concediu'), locks: faraCoada })).stare).toBe('renuntata')
    expect(intentieDeschisa(st, 'u', 'concediu')).toBe(null)
    // după renunțare, aceeași cerere trimisă din nou cere confirmare (poate a ajuns totuși)
    expect((await trimiteIntentie({ storage: st, uid: 'u', formular: 'concediu', continut: C2, apel: async () => OK(3), locks: faraCoada, cheieNoua: chei })).stare).toBe('identica_recenta')
  })
  it('r2 P2: așteptarea lacătului e limitată și fără AbortSignal.timeout; cererea anulată nu mai trimite nimic', async () => {
    const st = mem(), locks = lacate(), chei = cheiNoi(), trimise = [], d = amanat()
    const original = AbortSignal.timeout
    AbortSignal.timeout = undefined
    try {
      const pA = trimiteIntentie({ storage: st, uid: 'u', formular: 'concediu', continut: C, apel: async i => { trimise.push(i.cheie); return d.p }, locks, cheieNoua: chei })
      const b = await trimiteIntentie({ storage: st, uid: 'u', formular: 'concediu', continut: C2, apel: async i => { trimise.push(i.cheie); return OK(2) }, locks, cheieNoua: chei, asteptareMs: 30 })
      expect(b.stare).toBe('ocupat')
      d.rez(OK(1))
      expect((await pA).stare).toBe('gata')
      await new Promise(r => setTimeout(r, 20))
      expect(trimise).toEqual([K1])                      // fn-ul lui B (anulat) nu a mai rulat după eliberarea lacătului
      expect(mesajTrimitere(b, 'cererea')).toMatch(/altă fereastră/)
    } finally { AbortSignal.timeout = original }
  })
  it('fără Web Locks / registru nescris / excepție la apel / registru deteriorat', async () => {
    const trimise = []
    const apel = async i => { trimise.push(i.cheie); return OK(1) }
    expect((await trimiteIntentie({ storage: mem(), uid: 'u', formular: 'concediu', continut: C, apel, locks: null, cheieNoua: cheiNoi() })).stare).toBe('fara_lacat')
    expect((await trimiteIntentie({ storage: mem(), uid: 'u', formular: 'concediu', continut: C, apel, locks: {}, cheieNoua: cheiNoi() })).stare).toBe('fara_lacat')
    const uituc = { getItem: () => null, setItem: () => {}, removeItem: () => {} }
    expect((await trimiteIntentie({ storage: uituc, uid: 'u', formular: 'concediu', continut: C, apel, locks: lacate(), cheieNoua: cheiNoi() })).stare).toBe('fara_registru')
    expect(trimise).toEqual([])
    const st = mem()
    const r = await trimiteIntentie({ storage: st, uid: 'u', formular: 'concediu', continut: C, apel: async () => { throw new TypeError('NetworkError') }, locks: lacate(), cheieNoua: cheiNoi() })
    expect(r.stare).toBe('necunoscut')
    expect(intentieDeschisa(st, 'u', 'concediu')).toMatchObject({ cheie: K1 })
    const cor = mem(); cor.setItem(cheieRegistru('u', 'concediu'), '{x')
    expect((await trimiteIntentie({ storage: cor, uid: 'u', formular: 'concediu', continut: C, apel, locks: lacate(), cheieNoua: cheiNoi() })).stare).toBe('blocat')
    expect(trimise).toEqual([])
  })
  it('refuz dovedit -> intenția se închide; altă cerere poate porni', async () => {
    const st = mem(), chei = cheiNoi()
    const r = await trimiteIntentie({ storage: st, uid: 'u', formular: 'concediu', continut: C, apel: async () => res(e('PORTAL_CONCEDIU_SUPRAPUNERE', 'PT409'), 409), locks: lacate(), cheieNoua: chei })
    expect(r.stare).toBe('refuz')
    expect(intentieDeschisa(st, 'u', 'concediu')).toBe(null)
    const r2 = await trimiteIntentie({ storage: st, uid: 'u', formular: 'concediu', continut: C2, apel: async () => OK(5), locks: lacate(), cheieNoua: chei })
    expect(r2.stare).toBe('gata'); expect(r2.intentie.cheie).toBe(K2)
  })
  it('formularele: DOAR trimiteIntentie / renuntaIntentie, butonul cheamă trimite(false), confirmarea e strict true', () => {
    for (const f of ['./portal/PortalConcediu.jsx', './portal/PortalObservatii.jsx']) {
      const c = faraComentarii(citeste(f))
      expect(c).toMatch(/await trimiteIntentie\(\{ storage, locks, uid, formular: FORMULAR, continut, peEcran, confirmIdentica: confirmIdentica === true,/)
      expect(c).toMatch(/await renuntaIntentie\(\{ storage, locks, uid, formular: FORMULAR, intentie \}\)/)
      expect(c).not.toMatch(/scrieRegistru|finalizeazaIntentie|localStorage\.(setItem|removeItem)/)
      expect(c).toMatch(/const peEcran = intentie \|\| null/)
      expect(c).not.toMatch(/onClick=\{trimite\}/)
      expect(c).toMatch(/onClick=\{\(\) => trimite\(false\)\}/)
      expect(c).toMatch(/if \(reconfirma && viuRef\.current\) trimite\(true\)/)
      expect(c).toMatch(/if \(!renuntareReusita\(r\)\) \{ set(Eroare|Mesaj)\(/)
      expect(c).toMatch(/else if \(ramaneIntentia\(r\)\) \{ setIntentie\(r\.intentie\);/)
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
  it('toate cele 6 RPC-uri ale angajatului sunt chemate (concediu + observații), poza = id-ul din intenție sau NULL', () => {
    const cod = ANGAJAT.map(f => faraComentarii(citeste(f))).join('\n')
    const chemate = new Set(apeluri(cod).map(a => a.f))
    for (const f of RPC_ANGAJAT) expect(chemate.has(f)).toBe(true)
    // 20270307c: poza vine DOAR din conținutul intenției (id-ul confirmat de funcția edge), altfel NULL
    expect(cod).toMatch(/p_poza: i\.continut\.poza \?\? null/)
    // anularea trimite versiunea văzută; depunerile trimit cheia din registru (aceeași la retrimitere) și conținutul canonic al intenției
    expect(cod).toMatch(/fn_portal_concediu_anuleaza', \{ p_cerere: c\.id, p_versiune_asteptata: c\.versiune \}/)
    // depunerile trimit cheia și conținutul INTENȚIEI (i = cea aleasă de trimiteIntentie sub lacăt), nu valorile formularului
    expect(cod).toMatch(/fn_portal_concediu_depune', \{ p_cheie: i\.cheie, p_data_start: i\.continut\.start, p_data_sfarsit: i\.continut\.sfarsit \}/)
    expect(cod).toMatch(/fn_portal_observatie_depune', \{ p_cheie: i\.cheie, p_data: i\.continut\.data, p_tip: i\.continut\.tip, p_text: i\.continut\.text, p_poza: i\.continut\.poza \?\? null \}/)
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
    // F1d: contul teren primește ecranul de intrare al portalului (PIN + sesiunea de 15 min), care abia apoi arată PortalAngajat
    expect(cod).toMatch(/if \(teren\) return <PortalPagina \/>/)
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
