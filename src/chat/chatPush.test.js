// Clientul notificărilor push (chatPush.js) cu browserul și serverul FALSE (pushFals.testutil.js, date inventate): fără marcaj nicio
// cerere la server, permisiunea prima, abonare / reabonare la cheie nouă, alt cont nu moștenește, ieșirea fără rețea, proba (200 / 404 /
// 409 / 410 / 429 / 503), livrarea A neaplicată = „indisponibil”, legătura cu service worker-ul.
import { describe, it, expect } from 'vitest'
import {
  STARE, sincronizeaza, pregateste, porneste, opreste, dezleaga, dezleagaLocal, trimiteProba, citesteArataText, seteazaArataText,
  ascultaServiceWorker, stareInitiala, stareLocala, cheieMarcaj, aceeasiCheie, versiuneIos, MESAJ_SW_VIZIBIL, MESAJ_SW_DESCHIDE, opriteExplicit, paginaPoateNotifica,
  CHEIE_EPOCA, citesteMarcaj,
} from './chatPush.js'
import { browserFals, serverPushFals, clientPush, CHEIE_A, CHEIE_B, UA } from './pushFals.testutil.js'
import { stocareMemorie } from './chatMotor.js'

const U1 = '00000000-0000-4000-8000-000000000001'
const U2 = '00000000-0000-4000-8000-000000000002'

async function pornit({ uid = U1, b = browserFals(), s = serverPushFals() } = {}) {
  const client = clientPush(s, uid)
  const r = await porneste(b.m, { client, uid })
  return { b, s, client, r }
}

describe('chatPush: starea fără rețea', () => {
  it('iPhone neinstalat → „doar din iconiță”; iOS < 16.4 → nesuportat; blocat → blocat; fără push → nesuportat', () => {
    expect(stareLocala(browserFals({ ua: UA.iphone }).m)).toBe(STARE.IPHONE)
    expect(stareLocala(browserFals({ ua: UA.iphone, instalata: true }).m)).toBe(null)
    expect(stareLocala(browserFals({ ua: UA.iphoneVechi, faraPush: true, instalata: true }).m)).toBe(STARE.NESUPORTAT)
    expect(stareLocala(browserFals({ ua: UA.iphoneVechi, faraPush: true }).m)).toBe(STARE.NESUPORTAT)
    expect(stareLocala(browserFals({ permisiune: 'denied' }).m)).toBe(STARE.BLOCAT)
    expect(stareLocala(browserFals({ faraSw: true }).m)).toBe(STARE.NESUPORTAT)
    expect(versiuneIos(UA.iphone)).toEqual([18, 1])
    expect(versiuneIos(UA.edge)).toBe(null)
  })
  it('starea inițială: fără marcajul contului = oprit; cu marcaj = „se verifică”; marcajul altui cont nu contează', () => {
    const b = browserFals({ permisiune: 'granted' })
    expect(stareInitiala(b.m, U1)).toBe(STARE.OPRIT)
    b.m.stocare.setItem(cheieMarcaj(U2), '1')
    expect(stareInitiala(b.m, U1)).toBe(STARE.OPRIT)
    b.m.stocare.setItem(cheieMarcaj(U1), '1')
    expect(stareInitiala(b.m, U1)).toBe(STARE.VERIFIC)
  })
})

describe('chatPush: pornire și sincronizare', () => {
  it('fără marcaj: la deschidere NICIO cerere la server; abonamentul rămas în browser (alt cont) se anulează, nu se preia', async () => {
    const b = browserFals({ permisiune: 'granted' })
    const s = serverPushFals()
    const strain = b.puneAbonament(CHEIE_A)
    const r = await sincronizeaza(b.m, { client: clientPush(s, U1), uid: U1 })
    expect(r.stare).toBe(STARE.OPRIT)
    expect(s.jurnal).toEqual([])
    expect(strain.anulat).toBe(true)
    expect(b.cereriPermisiune).toBe(0)
  })
  it('livrarea A neaplicată: fereastra spune „indisponibil”, pornirea la fel, fără excepții', async () => {
    const b = browserFals()
    const s = serverPushFals({ aplicat: false })
    const client = clientPush(s, U1)
    expect((await pregateste(b.m, { client })).stare).toBe(STARE.INDISPONIBIL)
    const r = await porneste(b.m, { client, uid: U1 })
    expect(r.stare).toBe(STARE.INDISPONIBIL)
    expect(b.m.stocare.getItem(cheieMarcaj(U1))).toBe(null)
    // edge publicat, dar fără cheile VAPID (503) = tot indisponibil
    const s2 = serverPushFals({ cheie: null })
    expect((await pregateste(b.m, { client: clientPush(s2, U1) })).stare).toBe(STARE.INDISPONIBIL)
  })
  it('pornire: permisiunea ÎNTÂI (înaintea oricărei cereri), apoi abonarea cu cheia serverului și înregistrarea pe cont', async () => {
    const b = browserFals()
    const s = serverPushFals()
    const client = clientPush(s, U1)
    const ordine = []
    const inv = client.functions.invoke
    client.functions.invoke = (...a) => { ordine.push('server'); return inv(...a) }
    b.m.Notif.requestPermission = (rp => async () => { ordine.push('permisiune'); return rp() })(b.m.Notif.requestPermission)
    const r = await porneste(b.m, { client, uid: U1 })
    expect(ordine[0]).toBe('permisiune')
    expect(r.stare).toBe(STARE.PORNIT)
    expect(b.curent.cheie).toBe(CHEIE_A)
    const ab = s.jurnal.find(x => x.fn === 'fn_chat_push_aboneaza')
    expect(ab.args).toEqual({ p_endpoint: b.curent.endpoint, p_p256dh: 'P'.repeat(87), p_auth: 'a'.repeat(22), p_cheie: CHEIE_A })
    expect(s.abonamente).toEqual([{ id: 1, user_id: U1, endpoint: b.curent.endpoint, cheie_vapid: CHEIE_A }])
    expect(b.m.stocare.getItem(cheieMarcaj(U1))).toBe('1')
  })
  it('cheia știută dinainte (fereastra deschisă): după permisiune abonarea urmează fără nicio cerere de rețea între ele (Safari)', async () => {
    const b = browserFals()
    const s = serverPushFals()
    const client = clientPush(s, U1)
    const { cheie } = await pregateste(b.m, { client })
    expect(cheie).toBe(CHEIE_A)
    const inainte = s.jurnal.length
    b.ordine.length = 0
    await porneste(b.m, { client, uid: U1, cheie })
    expect(b.ordine.slice(0, 2)).toEqual(['permisiune', 'abonare'])
    expect(s.jurnal.slice(inainte).map(x => x.fn || x.actiune)).toEqual(['fn_chat_push_aboneaza'])
  })
  it('permisiune refuzată → blocat (nimic abonat); închisă fără răspuns → oprit; abonarea browserului eșuată → oprit, fără marcaj', async () => {
    const b = browserFals({ raspunsPermisiune: 'denied' })
    const s = serverPushFals()
    expect((await porneste(b.m, { client: clientPush(s, U1), uid: U1 })).stare).toBe(STARE.BLOCAT)
    expect(b.abonamente).toEqual([])
    const b2 = browserFals({ raspunsPermisiune: 'default' })
    expect((await porneste(b2.m, { client: clientPush(s, U1), uid: U1 })).stare).toBe(STARE.OPRIT)
    const b3 = browserFals()
    b3.abonareEsueaza = true
    const r3 = await porneste(b3.m, { client: clientPush(s, U1), uid: U1 })
    expect(r3.stare).toBe(STARE.OPRIT)
    expect(r3.mesaj).toMatch(/nu a reușit/)
    expect(b3.m.stocare.getItem(cheieMarcaj(U1))).toBe(null)
  })
  it('refuz sigur la înregistrare (serviciu necunoscut PT400 / cont inactiv 42501) → abonament anulat, marcaj șters', async () => {
    for (const [cod, stare] of [['PT400', STARE.NESUPORTAT], ['42501', STARE.OPRIT]]) {
      const b = browserFals()
      const s = serverPushFals()
      s.eroareAboneaza = { code: cod, message: 'refuz' }
      const r = await porneste(b.m, { client: clientPush(s, U1), uid: U1 })
      expect(r.stare).toBe(stare)
      expect(b.abonamente[0].anulat).toBe(true)
      expect(b.m.stocare.getItem(cheieMarcaj(U1))).toBe(null)
    }
  })
  it('înregistrarea fără răspuns (rețea) = NECUNOSCUT: pornit „neconfirmat”, intenția rămâne, la următoarea deschidere se reînregistrează', async () => {
    const b = browserFals()
    const s = serverPushFals()
    const client = clientPush(s, U1)
    const { cheie } = await pregateste(b.m, { client })
    s.offline = true
    const r = await porneste(b.m, { client, uid: U1, cheie })
    expect(r).toMatchObject({ stare: STARE.PORNIT, neconfirmat: true })
    expect(b.m.stocare.getItem(cheieMarcaj(U1))).toBe('1')
    expect(b.curent.anulat).toBe(false)
    s.offline = false
    const r2 = await sincronizeaza(b.m, { client, uid: U1 })
    expect(r2.stare).toBe(STARE.PORNIT)
    expect(r2.neconfirmat).toBeFalsy()
    expect(s.abonamente.map(a => a.endpoint)).toEqual([b.curent.endpoint])
  })
  it('la deschidere, cu marcaj: aceeași cheie → același abonament (reînregistrare idempotentă); cheie nouă pe server → abonament NOU', async () => {
    const { b, s, client } = await pornit()
    const primul = b.curent
    let r = await sincronizeaza(b.m, { client, uid: U1 })
    expect(r.stare).toBe(STARE.PORNIT)
    expect(b.curent).toBe(primul)
    expect(s.abonamente).toHaveLength(1)
    s.cheie = CHEIE_B                                             // owner-ul a schimbat cheile VAPID
    r = await sincronizeaza(b.m, { client, uid: U1 })
    expect(r.stare).toBe(STARE.PORNIT)
    expect(primul.anulat).toBe(true)
    expect(b.curent).not.toBe(primul)
    expect(aceeasiCheie(b.curent, CHEIE_B)).toBe(true)
    expect(s.jurnal.filter(x => x.fn === 'fn_chat_push_aboneaza').at(-1).args.p_cheie).toBe(CHEIE_B)
  })
  it('browserul nu spune cheia abonamentului: se compară cu rândul de pe server (altă cheie → abonament nou)', async () => {
    const { b, s, client } = await pornit()
    const primul = b.curent
    delete primul.options
    s.cheie = CHEIE_B
    await sincronizeaza(b.m, { client, uid: U1 })
    expect(primul.anulat).toBe(true)
    expect(s.jurnal.some(x => x.tip === 'tabel' && x.tabel === 'chat_push_abonamente' && x.op === 'select')).toBe(true)
  })
  it('permisiunea resetată din browser după pornire → oprit, abonament anulat, marcaj șters', async () => {
    const { b, client } = await pornit()
    b.permisiune = 'default'
    const ab = b.curent
    expect((await sincronizeaza(b.m, { client, uid: U1 })).stare).toBe(STARE.OPRIT)
    expect(ab.anulat).toBe(true)
    expect(b.m.stocare.getItem(cheieMarcaj(U1))).toBe(null)
  })
})

describe('chatPush: oprire, ieșire din cont, alt cont', () => {
  it('„Oprește”: rândul propriu șters, abonamentul anulat, marcajul șters', async () => {
    const { b, s, client } = await pornit()
    const ab = b.curent
    expect((await opreste(b.m, { client, uid: U1 })).stare).toBe(STARE.OPRIT)
    expect(ab.anulat).toBe(true)
    expect(s.abonamente).toEqual([])
    expect(b.m.stocare.getItem(cheieMarcaj(U1))).toBe('0')          // oprite explicit (nu doar „nealese”)
  })
  it('ieșirea din cont: rândul șters + abonamentul anulat; marcajul rămâne (la revenirea aceluiași cont repornesc singure)', async () => {
    const { b, s, client } = await pornit()
    const ab = b.curent
    await dezleaga({ client }, b.m)
    expect(ab.anulat).toBe(true)
    expect(s.abonamente).toEqual([])
    expect(s.jurnal.find(x => x.op === 'delete').eq).toEqual([['endpoint', ab.endpoint]])
    expect(b.m.stocare.getItem(cheieMarcaj(U1))).toBe('1')
    const r = await sincronizeaza(b.m, { client, uid: U1 })
    expect(r.stare).toBe(STARE.PORNIT)
    expect(b.curent).not.toBe(ab)
    expect(s.abonamente).toHaveLength(1)
  })
  it('ieșirea fără rețea (cererea agățată): abonamentul se anulează local oricum, iar ieșirea nu așteaptă peste termen', async () => {
    const { b, s, client } = await pornit()
    const ab = b.curent
    s.agatat = true
    const t0 = Date.now()
    await dezleaga({ client }, b.m, 400)
    expect(Date.now() - t0).toBeLessThan(1500)
    expect(ab.anulat).toBe(true)
    expect(s.abonamente).toHaveLength(1)                          // rândul rămâne pe server: serviciul de push răspunde 410 → plasa îl șterge
  })
  it('alt cont pe același dispozitiv nu moștenește: nici abonamentul rămas, nici notificările primului', async () => {
    const b = browserFals()
    const s = serverPushFals()
    await porneste(b.m, { client: clientPush(s, U1), uid: U1 })
    const alPrimului = b.curent
    // primul cont a ieșit fără butonul „Ieși” (sesiune expirată) și abonamentul n-a apucat să fie anulat
    const r = await sincronizeaza(b.m, { client: clientPush(s, U2), uid: U2 })
    expect(r.stare).toBe(STARE.OPRIT)
    expect(alPrimului.anulat).toBe(true)
    expect(s.jurnal.filter(x => x.uid === U2)).toEqual([])
    // al doilea pornește singur: abonament nou, pe contul lui
    await porneste(b.m, { client: clientPush(s, U2), uid: U2 })
    expect(s.abonamente.filter(a => a.user_id === U2)).toHaveLength(1)
    expect(s.abonamente.find(a => a.user_id === U2).endpoint).toBe(b.curent.endpoint)
  })
  it('sesiunea încheiată în altă filă: anularea locală, fără server', async () => {
    const { b, s } = await pornit()
    const ab = b.curent
    const n = s.jurnal.length
    await dezleagaLocal(b.m)
    expect(ab.anulat).toBe(true)
    expect(s.jurnal.length).toBe(n)
  })
})

describe('chatPush: operații suprapuse, ieșirea din cont, necunoscut (r1 Jakarinos)', () => {
  const amanare = () => { let elib; const p = new Promise(r => { elib = r }); return { p, elib } }
  it('sincronizarea de la deschidere (încă în lucru) nu anulează o pornire făcută între timp: operațiile rulează pe rând', async () => {
    const b = browserFals({ permisiune: 'granted' })
    const s = serverPushFals()
    const c = clientPush(s, U1)
    const reg = await b.m.nav.serviceWorker.ready
    const orig = reg.pushManager.getSubscription
    const a = amanare()
    let prima = true
    reg.pushManager.getSubscription = () => (prima ? ((prima = false), a.p.then(() => orig())) : orig())
    const sync = sincronizeaza(b.m, { client: c, uid: U1 })
    const start = porneste(b.m, { client: c, uid: U1, cheie: CHEIE_A })
    for (let i = 0; i < 20; i++) await Promise.resolve()
    a.elib()
    await sync
    expect((await start).stare).toBe(STARE.PORNIT)
    expect(b.curent).not.toBe(null)
    expect(b.curent.anulat).toBe(false)
    expect(s.abonamente.map(x => x.endpoint)).toEqual([b.curent.endpoint])
  })
  it('„Oprește” apăsat cât sincronizarea de la deschidere așteaptă serverul: rămân OPRITE (sincronizarea nu reabonează după oprire)', async () => {
    const { b, s, client } = await pornit()
    const inv = client.functions.invoke
    const a = amanare()
    client.functions.invoke = (...x) => a.p.then(() => inv(...x))
    const sync = sincronizeaza(b.m, { client, uid: U1 })
    for (let i = 0; i < 20; i++) await Promise.resolve()
    const stop = opreste(b.m, { client, uid: U1 })
    for (let i = 0; i < 20; i++) await Promise.resolve()
    a.elib()
    await sync
    expect((await stop).stare).toBe(STARE.OPRIT)
    expect(b.curent).toBe(null)
    expect(s.abonamente).toEqual([])
  })
  it('ieșirea din cont cât o sincronizare așteaptă serverul: după ieșire nu se mai abonează și nu se mai înregistrează nimic', async () => {
    const b = browserFals({ permisiune: 'granted' })
    const s = serverPushFals()
    const c = clientPush(s, U1)
    b.m.stocare.setItem(cheieMarcaj(U1), '1')
    const inv = c.functions.invoke
    const a = amanare()
    c.functions.invoke = (...x) => a.p.then(() => inv(...x))
    const sync = sincronizeaza(b.m, { client: c, uid: U1 })
    for (let i = 0; i < 20; i++) await Promise.resolve()
    const t0 = Date.now()
    await dezleaga({ client: c }, b.m, 300)
    expect(Date.now() - t0).toBeLessThan(1500)                 // lacătul ocupat nu ține ieșirea peste termen
    a.elib()
    expect((await sync).intrerupta).toBe(true)
    await new Promise(r => setTimeout(r, 20))
    expect(b.curent).toBe(null)
    expect(b.abonamente).toEqual([])
    expect(s.abonamente).toEqual([])
    expect(s.jurnal.filter(x => x.fn === 'fn_chat_push_aboneaza')).toEqual([])
  })
  it('ieșirea oprește sincronizarea în curs și când stocarea comună refuză scrierea (epoca filei)', async () => {
    const st = stocareMemorie()
    const set = st.setItem
    st.setItem = (k, v) => { if (k === CHEIE_EPOCA) throw new Error('QuotaExceededError'); return set(k, v) }
    const b = browserFals({ permisiune: 'granted', stocare: st })
    const s = serverPushFals()
    const c = clientPush(s, U1)
    b.m.stocare.setItem(cheieMarcaj(U1), '1')
    const inv = c.functions.invoke
    const a = amanare()
    c.functions.invoke = (...x) => a.p.then(() => inv(...x))
    const sync = sincronizeaza(b.m, { client: c, uid: U1 })
    for (let i = 0; i < 20; i++) await Promise.resolve()
    await dezleaga({ client: c }, b.m, 300)
    a.elib()
    expect((await sync).intrerupta).toBe(true)
    expect(b.abonamente).toEqual([])
    expect(s.jurnal.filter(x => x.fn === 'fn_chat_push_aboneaza')).toEqual([])
  })
  it('„Oprește” când stocarea refuză scrierea: abonamentul și rândul tot se scot, iar oprirea e ținută minte în pagină (r3)', async () => {
    const st = stocareMemorie()
    const b = browserFals({ permisiune: 'granted', stocare: st })
    const s = serverPushFals()
    const c = clientPush(s, U1)
    await porneste(b.m, { client: c, uid: U1, cheie: CHEIE_A })
    expect(s.abonamente.length).toBe(1)
    st.setItem = () => { throw new Error('QuotaExceededError') }
    st.removeItem = () => { throw new Error('SecurityError') }
    const r = await opreste(b.m, { client: c, uid: U1 }, 500)
    expect(r.stare).toBe(STARE.OPRIT)
    expect(b.abonamente.filter(x => !x.anulat)).toEqual([])
    expect(s.abonamente).toEqual([])
    expect(opriteExplicit(b.m.stocare, U1)).toBe(true)
    expect(paginaPoateNotifica(b.m, U1, { stare: STARE.OPRIT })).toBe(false)
  })
  it('oprirea întârziată (fără lacăt) nu anulează o pornire făcută între timp în altă filă (r3)', async () => {
    const b = browserFals({ permisiune: 'granted' })
    const t2 = b.fila2()
    const s = serverPushFals()
    const c1 = clientPush(s, U1), c2 = clientPush(s, U1)
    await porneste(b.m, { client: c1, uid: U1, cheie: CHEIE_A })
    // fila 2 își ține lacătul: o probă care așteaptă serverul
    const inv2 = c2.functions.invoke
    const blocat = amanare()
    c2.functions.invoke = (...x) => blocat.p.then(() => inv2(...x))
    const proba = trimiteProba(t2, { client: c2, uid: U1 })
    for (let i = 0; i < 20; i++) await Promise.resolve()
    // citirea abonamentului de către oprirea fără lacăt întârzie
    const reg = await b.m.nav.serviceWorker.ready
    const get = reg.pushManager.getSubscription
    const poarta = amanare()
    let opritaLaPoarta = false, prinde = true
    reg.pushManager.getSubscription = async () => { if (prinde) { prinde = false; opritaLaPoarta = true; await poarta.p } return get() }
    const op = opreste(t2, { client: c2, uid: U1 }, 300)
    const t0 = Date.now()
    while (!opritaLaPoarta && Date.now() - t0 < 3000) await new Promise(r => setTimeout(r, 10))
    expect(opritaLaPoarta).toBe(true)
    // între timp omul repornește din fila 1
    const r = await porneste(b.m, { client: c1, uid: U1, cheie: CHEIE_A })
    expect(r.stare).toBe(STARE.PORNIT)
    poarta.elib()
    await op
    blocat.elib()
    await proba
    expect(b.curent && !b.curent.anulat).toBe(true)
    expect(s.abonamente.map(a => a.endpoint)).toEqual([b.curent.endpoint])
    expect(opriteExplicit(b.m.stocare, U1)).toBe(false)
  })
  it('pornire cu stocarea indisponibilă, apoi oprire din altă filă după revenirea stocării: prima filă nu reface abonamentul (r4)', async () => {
    const st = stocareMemorie()
    const set = st.setItem
    let refuza = false
    st.setItem = (k, v) => { if (refuza) throw new Error('QuotaExceededError'); return set(k, v) }
    const b = browserFals({ permisiune: 'granted', stocare: st })
    const t2 = b.fila2()                                   // altă filă: aceeași stocare, memoria ei
    const s = serverPushFals()
    const c1 = clientPush(s, U1), c2 = clientPush(s, U1)
    refuza = true
    expect((await porneste(b.m, { client: c1, uid: U1, cheie: CHEIE_A })).stare).toBe(STARE.PORNIT)
    expect(citesteMarcaj(b.m.stocare, U1)).toBe(true)      // ținut în memoria filei 1
    expect(st.getItem(cheieMarcaj(U1))).toBe(null)
    refuza = false
    await opreste(t2, { client: c2, uid: U1 }, 500)
    expect(opriteExplicit(t2.stocare, U1)).toBe(true)
    const r = await sincronizeaza(b.m, { client: c1, uid: U1 })   // fila 1 se resincronizează (evenimentul storage)
    expect(r.stare).toBe(STARE.OPRIT)
    expect(opriteExplicit(b.m.stocare, U1)).toBe(true)
    expect(b.abonamente.filter(x => !x.anulat)).toEqual([])
    expect(s.abonamente).toEqual([])
  })
  // stocarea nu se poate nici citi, nici scrie cât `cazuta.v` (r5: „nu știu” nu e intenția altei file)
  const cuStocareCazuta = async () => {
    const st = stocareMemorie(), get = st.getItem, set = st.setItem, sterge = st.removeItem, cazuta = { v: false }
    const p = () => { if (cazuta.v) throw new Error('SecurityError') }
    st.getItem = k => { p(); return get(k) }; st.setItem = (k, v) => { p(); return set(k, v) }; st.removeItem = k => { p(); return sterge(k) }
    const b = browserFals({ permisiune: 'granted', stocare: st }), s = serverPushFals(), c = clientPush(s, U1)
    return { st, b, s, c, cazuta }
  }
  it('oprit cât stocarea e căzută cu totul: revenirea ei cu vechiul „pornit” nu repornește, iar oprirea se scrie la loc (r5)', async () => {
    const { st, b, s, c, cazuta } = await cuStocareCazuta()
    await porneste(b.m, { client: c, uid: U1, cheie: CHEIE_A })
    cazuta.v = true
    await opreste(b.m, { client: c, uid: U1 }, 500)
    expect(opriteExplicit(st, U1)).toBe(true)
    cazuta.v = false
    expect((await sincronizeaza(b.m, { client: c, uid: U1 })).stare).toBe(STARE.OPRIT)
    expect(b.abonamente.filter(x => !x.anulat)).toEqual([])
    expect(s.abonamente).toEqual([])
    expect(st.getItem(cheieMarcaj(U1))).toBe('0')          // și după reîncărcarea paginii rămâne oprit
  })
  it('oprit cu stocarea bună, apoi citirea cade o clipă: intenția rămâne; pornirea din altă filă de după e respectată (r5)', async () => {
    const { st, b, s, c, cazuta } = await cuStocareCazuta()
    const t2 = b.fila2()
    await porneste(b.m, { client: c, uid: U1, cheie: CHEIE_A })
    cazuta.v = true
    await opreste(b.m, { client: c, uid: U1 }, 500)
    cazuta.v = false
    expect(opriteExplicit(st, U1)).toBe(true)
    cazuta.v = true
    expect(opriteExplicit(st, U1)).toBe(true)
    cazuta.v = false
    expect((await porneste(t2, { client: clientPush(s, U1), uid: U1, cheie: CHEIE_A })).stare).toBe(STARE.PORNIT)
    expect(citesteMarcaj(st, U1)).toBe(true)
  })
  it('pornit cât stocarea e căzută, oprire scrisă de altă filă înainte de prima citire: câștigă oprirea (r5)', async () => {
    const { st, b, c, cazuta } = await cuStocareCazuta()
    cazuta.v = true
    await porneste(b.m, { client: c, uid: U1, cheie: CHEIE_A })
    expect(citesteMarcaj(st, U1)).toBe(true)
    cazuta.v = false
    st.setItem(cheieMarcaj(U1), '0')
    expect(citesteMarcaj(st, U1)).toBe(false)
    expect(opriteExplicit(st, U1)).toBe(true)
  })
  it('cu lacăt comun real: proba agățată nu ține pe loc „Oprește” și nici „Pornește” de după (r4)', async () => {
    const b = browserFals({ permisiune: 'granted' })
    b.cuLacatReal()
    const s = serverPushFals()
    const c = clientPush(s, U1)
    await porneste(b.m, { client: c, uid: U1, cheie: CHEIE_A })
    let elib
    s.probaAgatata = new Promise(r => { elib = r })
    const proba = trimiteProba(b.m, { client: c, uid: U1 })
    await new Promise(r => setTimeout(r, 30))
    expect(b.lacat.tinut).toBe(1)
    const t0 = Date.now()
    await opreste(b.m, { client: c, uid: U1 })
    expect(Date.now() - t0).toBeLessThan(1500)              // fără așteptarea termenului de 4 s
    expect(b.abonamente.filter(x => !x.anulat)).toEqual([])
    expect(s.abonamente).toEqual([])
    s.probaAgatata = null
    const rp = await Promise.race([porneste(b.m, { client: c, uid: U1, cheie: CHEIE_A }), new Promise(r => setTimeout(() => r('blocat'), 2000))])
    expect(rp).not.toBe('blocat')
    expect(rp.stare).toBe(STARE.PORNIT)
    expect((await proba).intrerupta).toBe(true)
    expect(b.lacat.maxTinut).toBe(1)
    expect(s.abonamente.length).toBe(1)
    expect(citesteMarcaj(b.m.stocare, U1)).toBe(true)
    elib()
  })
  it('cu lacăt comun real: înregistrarea agățată nu ține „Oprește”; rândul sosit târziu la server se șterge după sosire (r4)', async () => {
    const b = browserFals({ permisiune: 'granted' })
    b.cuLacatReal()
    const s = serverPushFals()
    const c = clientPush(s, U1)
    let elib
    s.aboneazaAgatat = new Promise(r => { elib = r })
    const pornire = porneste(b.m, { client: c, uid: U1, cheie: CHEIE_A })
    await new Promise(r => setTimeout(r, 30))
    expect(b.lacat.tinut).toBe(1)
    const t0 = Date.now()
    await opreste(b.m, { client: c, uid: U1 })
    expect(Date.now() - t0).toBeLessThan(1500)
    expect((await pornire).intrerupta).toBe(true)
    expect(b.abonamente.filter(x => !x.anulat)).toEqual([])
    s.aboneazaAgatat = null
    elib()                                                  // cererea ajunge acum la server și scrie rândul
    await new Promise(r => setTimeout(r, 50))
    expect(s.abonamente).toEqual([])                        // … care se șterge imediat după
    expect(opriteExplicit(b.m.stocare, U1)).toBe(true)
  })
  it('cu lacăt comun real ținut de browserul care nu răspunde (nu de rețea): „Oprește” din altă filă se face în termen (r4)', async () => {
    const b = browserFals({ permisiune: 'granted' })
    b.cuLacatReal()
    const s = serverPushFals()
    const c1 = clientPush(s, U1)
    await porneste(b.m, { client: c1, uid: U1, cheie: CHEIE_A })
    const t2 = b.fila2()
    const reg = await b.m.nav.serviceWorker.ready
    const get = reg.pushManager.getSubscription
    let prima = true
    reg.pushManager.getSubscription = () => { if (prima) { prima = false; return new Promise(() => {}) } return get() }
    sincronizeaza(b.m, { client: c1, uid: U1 })
    await new Promise(r => setTimeout(r, 30))
    expect(b.lacat.tinut).toBe(1)
    const r = await Promise.race([opreste(t2, { client: clientPush(s, U1), uid: U1 }, 300), new Promise(res => setTimeout(() => res('blocat'), 3000))])
    expect(r).not.toBe('blocat')
    expect(b.abonamente.filter(x => !x.anulat)).toEqual([])
    expect(s.abonamente).toEqual([])
  })
  it('stocarea refuză doar marcajul: epoca scrisă chiar de filă nu șterge intenția din memorie (ieșire, apoi același cont)', async () => {
    const st = stocareMemorie()
    const set = st.setItem
    st.setItem = (k, v) => { if (k === cheieMarcaj(U1)) throw new Error('QuotaExceededError'); return set(k, v) }
    const b = browserFals({ permisiune: 'granted', stocare: st })
    const s = serverPushFals()
    const c = clientPush(s, U1)
    expect((await porneste(b.m, { client: c, uid: U1, cheie: CHEIE_A })).stare).toBe(STARE.PORNIT)
    await dezleaga({ client: c }, b.m, 500)
    expect(citesteMarcaj(b.m.stocare, U1)).toBe(true)      // la o nouă intrare a aceluiași cont, notificările repornesc
    expect((await sincronizeaza(b.m, { client: c, uid: U1 })).stare).toBe(STARE.PORNIT)
  })
  it('fără Web Locks: operațiile aceleiași file merg pe rând (proba așteaptă sincronizarea în curs)', async () => {
    const b = browserFals({ permisiune: 'granted' })
    const s = serverPushFals()
    const c = clientPush(s, U1)
    await porneste(b.m, { client: c, uid: U1, cheie: CHEIE_A })
    expect(b.m.nav.locks).toBe(undefined)
    let citiri = 0
    const reg = await b.m.nav.serviceWorker.ready
    const get = reg.pushManager.getSubscription
    reg.pushManager.getSubscription = async () => { citiri++; return get() }
    const inv = c.functions.invoke
    const a = amanare()
    c.functions.invoke = (...x) => a.p.then(() => inv(...x))
    const sync = sincronizeaza(b.m, { client: c, uid: U1 })
    for (let i = 0; i < 20; i++) await Promise.resolve()
    const inainte = citiri
    const proba = trimiteProba(b.m, { client: c, uid: U1 })
    for (let i = 0; i < 20; i++) await Promise.resolve()
    expect(citiri).toBe(inainte)                     // proba nu a început cât sincronizarea ține rândul
    a.elib()
    expect((await sync).stare).toBe(STARE.PORNIT)
    expect((await proba).stare).toBe(STARE.PORNIT)
    expect(citiri).toBeGreaterThan(inainte)
  })
  it('abonament creat chiar în timpul ieșirii (sesiunea închisă în altă filă) → anulat, neînregistrat', async () => {
    const b = browserFals({ permisiune: 'granted' })
    const s = serverPushFals()
    const c = clientPush(s, U1)
    const reg = await b.m.nav.serviceWorker.ready
    const sub = reg.pushManager.subscribe
    const a = amanare()
    reg.pushManager.subscribe = o => a.p.then(() => sub(o))
    const start = porneste(b.m, { client: c, uid: U1, cheie: CHEIE_A })
    for (let i = 0; i < 20; i++) await Promise.resolve()
    const iesire = dezleagaLocal(b.m, 200)
    a.elib()
    await iesire
    expect((await start).intrerupta).toBe(true)
    expect(b.abonamente.every(x => x.anulat)).toBe(true)
    expect(s.jurnal.filter(x => x.fn === 'fn_chat_push_aboneaza')).toEqual([])
  })
  it('sesiunea clientului e a ALTUI cont (s-a schimbat între timp) → nicio înregistrare, abonamentul anulat (L08)', async () => {
    const b = browserFals()
    const s = serverPushFals()
    const c = clientPush(s, U1)
    c.auth = { getSession: async () => ({ data: { session: { user: { id: U2 } } }, error: null }) }
    const r = await porneste(b.m, { client: c, uid: U1, cheie: CHEIE_A })
    expect(r.intrerupta).toBe(true)
    expect(b.abonamente[0].anulat).toBe(true)
    expect(s.jurnal.filter(x => x.fn === 'fn_chat_push_aboneaza')).toEqual([])
    c.auth = { getSession: async () => ({ data: { session: { user: { id: U1 } } }, error: null }) }
    expect((await porneste(b.m, { client: c, uid: U1, cheie: CHEIE_A })).stare).toBe(STARE.PORNIT)
  })
  it('browserul nu spune cheia și citirea rândului pică (rețea) → NECUNOSCUT: abonamentul existent rămâne neatins (L05 / L18)', async () => {
    const { b, s, client } = await pornit()
    const vechi = b.curent
    delete vechi.options
    s.offline = true
    const inv = client.functions.invoke
    client.functions.invoke = async (...x) => { s.offline = false; const r = await inv(...x); s.offline = true; return r }
    const r = await sincronizeaza(b.m, { client, uid: U1 })
    expect(r).toMatchObject({ stare: STARE.PORNIT, neconfirmat: true })
    expect(vechi.anulat).toBe(false)
    expect(b.curent).toBe(vechi)
  })
  it('„Oprește” e ținut minte (oprite explicit); o nouă pornire îl șterge; lacătul comun filelor (Web Locks) e folosit când există', async () => {
    const { b, client } = await pornit()
    const cereri = []
    b.m.nav.locks = { request: (nume, f) => { cereri.push(nume); return Promise.resolve().then(f) } }
    await opreste(b.m, { client, uid: U1 })
    expect(opriteExplicit(b.m.stocare, U1)).toBe(true)
    expect(stareInitiala(b.m, U1)).toBe(STARE.OPRIT)
    expect((await sincronizeaza(b.m, { client, uid: U1 })).stare).toBe(STARE.OPRIT)
    await porneste(b.m, { client, uid: U1 })
    expect(opriteExplicit(b.m.stocare, U1)).toBe(false)
    expect(cereri.length).toBeGreaterThanOrEqual(3)
    expect(new Set(cereri)).toEqual(new Set(['gazpet-chat-push']))
  })
  it('pagina închisă (viu = fals) înainte de pas: operația nu mai atinge abonamentul', async () => {
    const b = browserFals({ permisiune: 'granted' })
    const strain = b.puneAbonament(CHEIE_A)
    const r = await sincronizeaza(b.m, { client: clientPush(serverPushFals(), U1), uid: U1, viu: () => false })
    expect(r.intrerupta).toBe(true)
    expect(strain.anulat).toBe(false)
  })
})

describe('chatPush: două file și oprirea fără așteptare (r2 Jakarinos)', () => {
  const amanare = () => { let elib; const p = new Promise(r => { elib = r }); return { p, elib } }
  it('lacătul fals exclude cu adevărat: două operații din file diferite nu rulează deodată', async () => {
    const b = browserFals({ permisiune: 'granted' })
    b.cuLacatReal()
    const t2 = b.fila2()
    const s = serverPushFals()
    await Promise.all([porneste(b.m, { client: clientPush(s, U1), uid: U1, cheie: CHEIE_A }), sincronizeaza(t2, { client: clientPush(s, U1), uid: U1 }),
      sincronizeaza(b.m, { client: clientPush(s, U1), uid: U1 })])
    expect(b.lacat.maxTinut).toBe(1)
    expect(b.curent.anulat).toBe(false)
    expect(s.abonamente).toHaveLength(1)
  })
  it('„Oprește” în fila 2 cât fila 1 ține lacătul așteptând serverul: oprirea se face în termen, iar fila 1 nu reabonează după aceea', async () => {
    const b = browserFals({ permisiune: 'granted' })
    b.cuLacatReal()
    const t2 = b.fila2()
    const s = serverPushFals()
    const c1 = clientPush(s, U1), c2 = clientPush(s, U1)
    await porneste(b.m, { client: c1, uid: U1, cheie: CHEIE_A })
    const primul = b.curent
    s.cheie = CHEIE_B                                                   // fila 1 ar face abonament NOU după ce primește cheia
    const inv = c1.functions.invoke
    const a = amanare()
    c1.functions.invoke = (...x) => a.p.then(() => inv(...x))
    const sync = sincronizeaza(b.m, { client: c1, uid: U1 })
    for (let i = 0; i < 20; i++) await Promise.resolve()
    expect(b.lacat.tinut).toBe(1)
    const t0 = Date.now()
    const r = await opreste(t2, { client: c2, uid: U1 }, 300)
    expect(Date.now() - t0).toBeLessThan(2500)                          // nu a așteptat cererea agățată
    expect(r.stare).toBe(STARE.OPRIT)
    expect(opriteExplicit(b.m.stocare, U1)).toBe(true)
    expect(primul.anulat).toBe(true)
    expect(s.abonamente).toEqual([])
    a.elib()
    expect((await sync).intrerupta).toBe(true)
    await new Promise(x => setTimeout(x, 20))
    expect(b.curent).toBe(null)
    expect(b.abonamente.filter(x => !x.anulat)).toEqual([])
    expect(s.abonamente).toEqual([])
  })
  it('„Oprește” în altă filă cât fila 1 aștepta răspunsul înregistrării: abonamentul abia creat e anulat și rândul șters', async () => {
    const b = browserFals()
    const t2 = b.fila2()
    const s = serverPushFals()
    const c1 = clientPush(s, U1)
    const rpc = c1.rpc
    const a = amanare()
    c1.rpc = (fn, x) => ({ then: (ok, nu) => a.p.then(() => rpc(fn, x)).then(ok, nu) })
    const start = porneste(b.m, { client: c1, uid: U1, cheie: CHEIE_A })
    for (let i = 0; i < 40; i++) await Promise.resolve()
    const opr = opreste(t2, { client: clientPush(s, U1), uid: U1 }, 300)
    a.elib()
    await opr
    expect((await start).intrerupta).toBe(true)
    await new Promise(x => setTimeout(x, 20))
    expect(b.abonamente.every(x => x.anulat)).toBe(true)
    expect(s.abonamente).toEqual([])
  })
  it('o probă în curs în fila 1 (care ar reînregistra la 404) nu rescrie „pornite” peste „Oprește” din fila 2', async () => {
    const b = browserFals()
    const t2 = b.fila2()
    const s = serverPushFals()
    const c1 = clientPush(s, U1)
    await porneste(b.m, { client: c1, uid: U1, cheie: CHEIE_A })
    s.raspunsProba = { status: 404, corp: { ok: false, eroare: 'ABONAMENT_LIPSA' } }
    const inv = c1.functions.invoke
    const a = amanare()
    c1.functions.invoke = (...x) => a.p.then(() => inv(...x))
    const proba = trimiteProba(b.m, { client: c1, uid: U1 })
    for (let i = 0; i < 20; i++) await Promise.resolve()
    await opreste(t2, { client: clientPush(s, U1), uid: U1 }, 300)
    a.elib()
    expect((await proba).intrerupta).toBe(true)
    expect(opriteExplicit(b.m.stocare, U1)).toBe(true)
    expect(s.abonamente).toEqual([])
    expect(b.abonamente.filter(x => !x.anulat)).toEqual([])
  })
  it('„Oprește” venit cât proba citește răspunsul 404 nu e rescris în „pornite”', async () => {
    const b = browserFals()
    const t2 = b.fila2()
    const s = serverPushFals()
    const c1 = clientPush(s, U1)
    await porneste(b.m, { client: c1, uid: U1, cheie: CHEIE_A })
    s.raspunsProba = { status: 404, corp: { ok: false, eroare: 'ABONAMENT_LIPSA' } }
    const inv = c1.functions.invoke
    const a = amanare()
    c1.functions.invoke = async (...x) => {
      const r = await inv(...x)
      const ctx = r.error.context
      r.error.context = { status: ctx.status, headers: ctx.headers, clone: () => ({ json: () => a.p.then(() => ctx.clone().json()) }) }
      return r
    }
    const proba = trimiteProba(b.m, { client: c1, uid: U1 })
    for (let i = 0; i < 20; i++) await Promise.resolve()
    await opreste(t2, { client: clientPush(s, U1), uid: U1 }, 300)
    a.elib()
    expect((await proba).intrerupta).toBe(true)
    expect(opriteExplicit(b.m.stocare, U1)).toBe(true)
    expect(b.abonamente.filter(x => !x.anulat)).toEqual([])
  })
  it('proba fără rețea păstrează „neconfirmat” (nu dovedește înregistrarea); proba reușită o confirmă', async () => {
    const b = browserFals()
    const s = serverPushFals()
    const c = clientPush(s, U1)
    s.offline = true
    expect(await porneste(b.m, { client: c, uid: U1, cheie: CHEIE_A })).toMatchObject({ stare: STARE.PORNIT, neconfirmat: true })
    const r = await trimiteProba(b.m, { client: c, uid: U1 })
    expect(r).toMatchObject({ stare: STARE.PORNIT, pastreazaConfirmarea: true })
    expect(r.neconfirmat).toBeUndefined()
  })
  it('notificările paginii, citite la afișare: nealese → da; oprite → nu; pornite (chiar dacă fila are starea veche „oprit”) → nu; neconfirmate / server lipsă → da', () => {
    const b = browserFals()
    expect(paginaPoateNotifica(b.m, U1, { stare: STARE.OPRIT })).toBe(true)
    b.m.stocare.setItem(cheieMarcaj(U1), '0')
    expect(paginaPoateNotifica(b.m, U1, { stare: STARE.OPRIT })).toBe(false)
    b.m.stocare.setItem(cheieMarcaj(U1), '1')
    expect(paginaPoateNotifica(b.m, U1, { stare: STARE.OPRIT })).toBe(false)
    expect(paginaPoateNotifica(b.m, U1, { stare: STARE.PORNIT, neconfirmat: false })).toBe(false)
    expect(paginaPoateNotifica(b.m, U1, { stare: STARE.PORNIT, neconfirmat: true })).toBe(true)
    expect(paginaPoateNotifica(b.m, U1, { stare: STARE.INDISPONIBIL })).toBe(true)
    expect(paginaPoateNotifica(b.m, U2, { stare: STARE.OPRIT })).toBe(true)          // marcajul altui cont nu contează
  })
})

describe('chatPush: proba', () => {
  it('200 → a plecat; 429 → mai târziu; 503 / 404 fără corpul edge-ului (funcția nepublicată) → indisponibil', async () => {
    const { b, s, client } = await pornit()
    expect((await trimiteProba(b.m, { client, uid: U1 })).mesaj).toMatch(/a plecat/)
    s.raspunsProba = { status: 429, corp: { ok: false, eroare: 'PREA_DES' } }
    expect((await trimiteProba(b.m, { client, uid: U1 })).mesaj).toMatch(/jumătate de minut/)
    s.raspunsProba = { status: 503, corp: { ok: false, eroare: 'CHAT_PUSH_NECONFIGURAT' } }
    expect((await trimiteProba(b.m, { client, uid: U1 })).stare).toBe(STARE.INDISPONIBIL)
    s.raspunsProba = { status: 404, corp: { code: 'NOT_FOUND', message: 'Requested function was not found' } }
    expect((await trimiteProba(b.m, { client, uid: U1 })).stare).toBe(STARE.INDISPONIBIL)
    s.raspunsProba = { status: 502, corp: { ok: false, rezultat: 'reluare', cod: 500 } }
    expect((await trimiteProba(b.m, { client, uid: U1 })).mesaj).toMatch(/nu a primit proba/)
  })
  it('404 ABONAMENT_LIPSA → reînregistrarea aceluiași abonament (fără o nouă permisiune)', async () => {
    const { b, s, client } = await pornit()
    const ab = b.curent
    s.abonamente = []                                               // rândul a dispărut de pe server
    const r = await trimiteProba(b.m, { client, uid: U1 })
    expect(r.mesaj).toMatch(/reînnoit/)
    expect(b.curent).toBe(ab)
    expect(s.abonamente.map(a => a.endpoint)).toEqual([ab.endpoint])
    expect(b.cereriPermisiune).toBe(1)
  })
  it('410 (abonamentul browserului a expirat) → abonament NOU înregistrat; 409 (cheie schimbată) → abonament cu cheia nouă', async () => {
    const { b, s, client } = await pornit()
    const vechi = b.curent
    s.raspunsProba = { status: 410, corp: { ok: false, eroare: 'ABONAMENT_EXPIRAT', marcat: true } }
    expect((await trimiteProba(b.m, { client, uid: U1 })).stare).toBe(STARE.PORNIT)
    expect(vechi.anulat).toBe(true)
    expect(s.abonamente.at(-1).endpoint).toBe(b.curent.endpoint)
    const alDoilea = b.curent
    s.cheie = CHEIE_B
    const r = await trimiteProba(b.m, { client, uid: U1 })
    expect(r.mesaj).toMatch(/reînnoit/)
    expect(alDoilea.anulat).toBe(true)
    expect(aceeasiCheie(b.curent, CHEIE_B)).toBe(true)
  })
})

describe('chatPush: „arată textul” și service worker-ul', () => {
  it('setarea: citită (implicit fals), schimbată; serverul lipsă / eroare = necunoscut (null), nu „fals”', async () => {
    const s = serverPushFals()
    const client = clientPush(s, U1)
    expect(await citesteArataText(client, U1)).toBe(false)
    expect(await seteazaArataText(client, true)).toEqual({ arataText: true })
    expect(await citesteArataText(client, U1)).toBe(true)
    expect(await citesteArataText(clientPush(serverPushFals({ aplicat: false }), U1), U1)).toBe(null)
    const s2 = serverPushFals(); s2.offline = true
    expect(await seteazaArataText(clientPush(s2, U1), true)).toEqual({ eroare: true })
  })
  it('întrebarea „conversația e pe ecran?” primește răspuns pe port; clic pe notificare deschide conversația și confirmă', async () => {
    const b = browserFals()
    const deschise = []
    const opreste = ascultaServiceWorker({ vizibil: id => id === 7, deschide: id => { deschise.push(id); return true } }, b.m.nav)
    expect(await b.mesajSw({ tip: MESAJ_SW_VIZIBIL, chatId: 7 })).toEqual({ chatId: 7, vizibil: true })
    expect(await b.mesajSw({ tip: MESAJ_SW_VIZIBIL, chatId: 8 })).toEqual({ chatId: 8, vizibil: false })
    expect(await b.mesajSw({ tip: MESAJ_SW_DESCHIDE, chatId: 9 })).toEqual({ chatId: 9, deschis: true })
    expect(await b.mesajSw({ tip: MESAJ_SW_DESCHIDE, chatId: -1 })).toBe(null)
    expect(await b.mesajSw({ tip: MESAJ_SW_VIZIBIL, chatId: 'x' })).toEqual({ chatId: NaN, vizibil: false })
    expect(deschise).toEqual([9])
    opreste()
    expect(b.ascultatori.size).toBe(0)
  })
})
