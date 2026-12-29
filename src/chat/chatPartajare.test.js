// „Partajare” din telefon, partea fără ecran (chatPartajare.js): manifestul (share_target) egal cu regulile din cod, textul propus,
// clasificarea fișierelor (aceleași limite ca la agrafă), citirea depozitului (cont, expirare, depozit incomplet) și expedierea
// scrisă la Trimite (forma ei, „trimisă”, Renunță, întrebarea de la ieșire). Valorile așteptate sunt scrise de mână (L25). Date inventate.
// Trimiterea propriu-zisă (reluare, dublură, 24 h) e în chatPartajareExpediere.test.js.
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import {
  ACCEPT_PARTAJARE, PARTAJARE_PRIMIRE, textPropus, clasificaFisier, citestePartajare, idPartajareValid,
  marcheazaCont, stergePartajare, expediereValida, renuntaPartajare,
} from './chatPartajare.js'
import { confirmaIesireChat } from './chatSesiune.js'
import { ACCEPT_DOCUMENTE } from './chatDocumente.js'
import { cachesFals, depune, ID_A, ID_B } from './partajareFals.testutil.js'
import { stocareMemorie } from './chatMotor.js'
import { HOST_CHAT } from './chatHost.js'
import { lacateComune } from './chatFals.testutil.js'

const MANIFEST = JSON.parse(readFileSync(resolve(process.cwd(), 'public/chat/manifest.webmanifest'), 'utf8'))
const U1 = '00000000-0000-4000-8000-000000000001'
const U2 = '00000000-0000-4000-8000-000000000002'
const T0 = Date.UTC(2026, 11, 29, 9, 0, 0)

describe('manifestul: share_target', () => {
  it('POST multipart pe o cale dedicată din scope-ul /chat/, cu titlu / text / url și fișiere', () => {
    const st = MANIFEST.share_target
    expect(st).toMatchObject({ action: '/chat/partajare-primire', method: 'POST', enctype: 'multipart/form-data' })
    expect(st.action).toBe(PARTAJARE_PRIMIRE)
    expect(st.action.startsWith(MANIFEST.scope)).toBe(true)
    expect(st.params).toMatchObject({ title: 'titlu', text: 'text', url: 'url' })
    expect(st.params.files).toHaveLength(1)
    expect(st.params.files[0].name).toBe('fisiere')
  })
  it('lista „accept” din manifest = lista din cod (documentele agrafei + image/*), fără dubluri', () => {
    const acc = MANIFEST.share_target.params.files[0].accept
    expect(acc).toEqual([...ACCEPT_PARTAJARE])
    expect(new Set(acc).size).toBe(acc.length)
    // aceleași documente ca selectorul agrafei, plus pozele
    expect(acc.filter(x => x !== 'image/*')).toEqual(ACCEPT_DOCUMENTE.split(','))
    for (const x of ['.pdf', '.docx', '.xlsx', '.dwg', '.zip', 'application/pdf', 'text/csv', 'application/x-zip-compressed', 'image/*']) expect(acc).toContain(x)
    expect(acc).not.toContain('.exe')
    expect(acc).not.toContain('*/*')
  })
})

describe('vercel.json: POST-ul ajuns la server (fără service worker activ)', () => {
  it('303 spre pagina chat-ului cu mesajul „fara-sw” (nu 405), doar pe adresa chat-ului', () => {
    const vercel = JSON.parse(readFileSync(resolve(process.cwd(), 'vercel.json'), 'utf8'))
    const r = vercel.redirects.filter(x => x.source === '/chat/partajare-primire')
    expect(r).toEqual([{ source: '/chat/partajare-primire', has: [{ type: 'host', value: HOST_CHAT }], destination: '/chat/partajare?eroare=fara-sw', statusCode: 303 }])
    expect(HOST_CHAT).toBe('chat.gazpet.ro')
    // fără „permanent” (307 / 308 ar face browserul să repete POST-ul, care ar primi iar eroare)
    expect('permanent' in r[0]).toBe(false)
  })
})

describe('textul propus în câmpul mesajului', () => {
  it.each([
    [{ titlu: '', text: '', url: '' }, ''],
    [{ text: '  Salut  ' }, 'Salut'],
    [{ text: 'Vezi https://exemplu.test/a', url: 'https://exemplu.test/a' }, 'Vezi https://exemplu.test/a'],
    [{ titlu: 'Știre', text: 'Știre https://exemplu.test/s' }, 'Știre https://exemplu.test/s'],
    [{ titlu: 'Plan', url: 'https://exemplu.test/p' }, 'Plan\nhttps://exemplu.test/p'],
    [{ titlu: 'Titlu', text: 'altceva', url: 'https://exemplu.test/x' }, 'Titlu\naltceva\nhttps://exemplu.test/x'],
  ])('%j → %j', (intrare, asteptat) => { expect(textPropus(intrare)).toBe(asteptat) })
})

describe('clasificarea fișierelor primite (aceleași reguli ca agrafa)', () => {
  const f = (nume, tip, n = 10) => ({ n: 0, nume, tip, marime: n, fisier: new File([new Uint8Array(n)], nume, { type: tip }) })
  it('poză → poză; document permis → document; nepermis / gol / prea mare → motiv', () => {
    expect(clasificaFisier(f('a.jpg', 'image/jpeg'))).toMatchObject({ ok: true, fel: 'poza' })
    expect(clasificaFisier(f('b.heic', ''))).toMatchObject({ ok: true, fel: 'poza' })             // tipul lipsă: din extensie
    expect(clasificaFisier(f('Deviz.pdf', 'application/pdf'))).toMatchObject({ ok: true, fel: 'document' })
    expect(clasificaFisier(f('setup.exe', 'application/octet-stream')).motiv).toMatch(/^Tip de fișier nepermis \(\.exe\)/)
    expect(clasificaFisier(f('desen.svg', 'image/svg+xml')).motiv).toMatch(/nepermis \(\.svg\)/)
    expect(clasificaFisier(f('gol.pdf', 'application/pdf', 0)).motiv).toBe('Fișierul e gol.')
    expect(clasificaFisier(f('mare.jpg', 'image/jpeg', 8 * 1024 * 1024 + 1)).motiv).toBe('Imaginea e prea mare (max. 8 MB).')
    expect(clasificaFisier({ n: 1, nume: 'Plan.pdf', tip: 'application/pdf', marime: 26214401, fisier: null }).motiv).toBe('Fișierul e prea mare (25,0 MB); se pot trimite cel mult 25 MB.')
    expect(clasificaFisier(f('Deviz.pdf', 'application/pdf'), { docSuport: false }).motiv).toBe('Documentele nu sunt încă disponibile.')
  })
})

describe('citirea depozitului', () => {
  it('id invalid → lipsă (fără să atingă depozitele); fără Cache Storage → eroare', async () => {
    const cs = cachesFals()
    await depune(cs, { id: ID_A, creat: T0 })
    for (const id of ['', 'abc', ID_A.toUpperCase(), '../' + ID_A, ID_A + 'x']) expect(await citestePartajare(id, U1, { caches: cs, acum: T0 })).toEqual({ stare: 'lipsa' })
    expect(cs.depozite()).toEqual(['gazpet-partajare-d-' + ID_A])
    expect(await citestePartajare(ID_A, U1, { caches: null, acum: T0 })).toEqual({ stare: 'eroare' })
    expect(idPartajareValid(ID_B)).toBe(true)
  })
  it('contul: cel de la partajare îl vede; altul nu (și depozitul se șterge); cont necunoscut la partajare → îl vede cel logat', async () => {
    const cs = cachesFals()
    await depune(cs, { id: ID_A, creat: T0, cont: U1, text: 'pentru unu' })
    expect((await citestePartajare(ID_A, U1, { caches: cs, acum: T0 })).text).toBe('pentru unu')
    expect(await citestePartajare(ID_A, U2, { caches: cs, acum: T0 })).toEqual({ stare: 'lipsa' })
    expect(cs.depozite()).toEqual([])
    await depune(cs, { id: ID_B, creat: T0, cont: null })
    expect((await citestePartajare(ID_B, U2, { caches: cs, acum: T0 })).stare).toBe('ok')
  })
  it('o oră: 59:59 merge, 60:00 a expirat (și se șterge); din viitor = expirat; incomplet = șters', async () => {
    const cs = cachesFals()
    await depune(cs, { id: ID_A, creat: T0 })
    expect((await citestePartajare(ID_A, U1, { caches: cs, acum: T0 + 3599999 })).stare).toBe('ok')
    expect(await citestePartajare(ID_A, U1, { caches: cs, acum: T0 + 3600000 })).toEqual({ stare: 'expirat' })
    expect(cs.depozite()).toEqual([])
    await depune(cs, { id: ID_A, creat: T0 + 120000 })
    expect(await citestePartajare(ID_A, U1, { caches: cs, acum: T0 })).toEqual({ stare: 'expirat' })
    await depune(cs, { id: ID_B, creat: T0, complet: false })
    expect(await citestePartajare(ID_B, U1, { caches: cs, acum: T0 })).toEqual({ stare: 'incomplet' })
    expect(cs.depozite()).toEqual([])
  })
  it('marcajul contului se scrie doar pentru un id de cont valid; ștergerea unui depozit e țintită', async () => {
    const cs = cachesFals()
    expect(await marcheazaCont('nu-e-uuid', cs)).toBe(false)
    expect(cs.nume()).toEqual([])
    await depune(cs, { id: ID_A, creat: T0 }); await depune(cs, { id: ID_B, creat: T0 })
    await stergePartajare(ID_A, cs)
    expect(cs.depozite()).toEqual(['gazpet-partajare-d-' + ID_B])
  })
})

describe('după Trimite: expedierea scrisă în depozit', () => {
  const K = '0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d'
  const exp = (x = {}) => ({ v: 1, cont: U1, chatId: 12, trimis: T0, semn: K, text: { cid: K, continut: 'salut' }, fisiere: [{ n: 0, fel: 'poza', cid: K }], gata: {}, ...x })
  const cuExpediere = async (cs, e) => { await depune(cs, { id: ID_A, creat: T0, cont: U1 }); await (await cs.open('gazpet-partajare-d-' + ID_A)).put('/chat/__partajare/expediere', new Response(JSON.stringify(e))) }
  it('contul care a trimis vede „trimisă” (nu iar alegerea), oricât ar trece de la partajare; altul nu vede nimic și nu șterge', async () => {
    const cs = cachesFals()
    await cuExpediere(cs, exp())
    expect(await citestePartajare(ID_A, U1, { caches: cs, acum: T0 + 5 * 3600000 })).toEqual({ stare: 'trimisa', chatId: 12 })
    expect(await citestePartajare(ID_A, U2, { caches: cs, acum: T0 })).toEqual({ stare: 'lipsa' })
    expect(cs.depozite()).toEqual(['gazpet-partajare-d-' + ID_A])
  })
  it('forma expedierii: completă = validă; orice câmp lipsă / greșit = nevalidă (nu se reia, nu se arată)', () => {
    expect(expediereValida(exp())).toBe(true)
    expect(expediereValida(exp({ text: null }))).toBe(true)
    for (const x of [{ v: 2 }, { cont: 'x' }, { chatId: 0 }, { chatId: '12' }, { trimis: 1.5 }, { text: { cid: K, continut: '  ' } }, { text: { cid: 'x', continut: 'a' } },
      { fisiere: [{ n: 0, fel: 'video', cid: K }] }, { fisiere: [{ n: -1, fel: 'poza', cid: K }] }, { fisiere: {} }, { gata: [] }, { gata: null }]) expect([x, expediereValida(exp(x))]).toEqual([x, false])
    expect(expediereValida(null)).toBe(false)
  })
  it('Renunță: șterge doar o partajare nealeasă; cu expedierea scrisă (altă filă a apăsat Trimite) → „deja”, nimic șters', async () => {
    const cs = cachesFals(); const locks = lacateComune()
    await depune(cs, { id: ID_B, creat: T0 })
    expect(await renuntaPartajare(ID_B, { caches: cs, locks: null })).toBe('fara_lacat')     // fără lacăt: nimic șters
    expect(cs.depozite()).toEqual(['gazpet-partajare-d-' + ID_B])
    expect(await renuntaPartajare(ID_B, { caches: cs, locks })).toBe('ok')
    expect(await renuntaPartajare(ID_B, { caches: cs, locks })).toBe('lipsa')
    await cuExpediere(cs, exp())
    expect(await renuntaPartajare(ID_A, { caches: cs, locks })).toBe('deja')
    expect(cs.depozite()).toEqual(['gazpet-partajare-d-' + ID_A])
  })
  it('ieșirea din cont: întrebarea numără și partajările netrimise (același text de azi când nu sunt)', () => {
    const s = stocareMemorie()
    const intrebari = []
    expect(confirmaIesireChat(U1, t => { intrebari.push(t); return false }, s, 0)).toBe(true)
    expect(intrebari).toEqual([])
    expect(confirmaIesireChat(U1, t => { intrebari.push(t); return false }, s, 1)).toBe(false)
    expect(confirmaIesireChat(U1, t => { intrebari.push(t); return true }, s, 2)).toBe(true)
    expect(intrebari).toEqual([
      'Ai 1 partajare netrimisă (din meniul Partajare al telefonului) în chat. Dacă ieși acum, se pierd. Ieși oricum?',
      'Ai 2 partajări netrimise (din meniul Partajare al telefonului) în chat. Dacă ieși acum, se pierd. Ieși oricum?',
    ])
  })
})
