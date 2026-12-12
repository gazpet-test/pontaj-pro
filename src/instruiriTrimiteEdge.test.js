// Teste pentru supabase/functions/_shared/instruiriTrimite.mjs (logica funcției edge „instruiri-trimite”, E4). Fără rețea: RPC, Storage și Resend sunt injectate.
import { describe, it, expect, vi } from 'vitest'
import { caleOk, inFereastra, inFereastraAlerta, esteEmail, pdfValid, emailDosar, emailAlerta, numeFisier, trimiteResend, proceseazaCron, proceseazaManual, MAX_PDF, EXPEDITOR } from '../supabase/functions/_shared/instruiriTrimite.mjs'

const PDF = Uint8Array.from([0x25, 0x50, 0x44, 0x46, 0x2d, ...new Array(200).fill(7)])
const ACUM = new Date('2027-03-15T06:10:00Z')
const dosar = (o = {}) => ({ zi_id: 5, proiect_id: 7, data: '2027-03-15', pdf_path: '7/instruiri/2027-03-15/instruiri_2027-03-15_ab12cd.pdf', cale_ok: true, proiect_nume: 'Lot 1 <b>x</b>', destinatari: ['mp@t.ro', 'sef@t.ro'], lipsa: [], ...o })
const ACUM_ALERTA = new Date('2027-03-15T06:35:00Z')   // 08:35 ora României (EET): în fereastra alertei „0830”
const alerta = (o = {}) => ({ proiect_id: 7, proiect_nume: 'Lot 1', data: '2027-03-15', tip: '0830', destinatari: ['mp@t.ro'], lipsa: [], ...o })

// RPC fals: ține evidența apelurilor; răspunsurile se configurează pe nume
function mediu({ acum = ACUM, claimAlerta = null, dosare = [], alerte = [], revendica = true, claim = null, rezultat = null, alertaRezultat = null, alertaId = 11, erori = {}, descarca = async () => PDF, trimite = async () => ({ stare: 'trimis', id: 're_1' }) } = {}) {
  const apeluri = []
  const rpc = vi.fn(async (nume, args) => {
    apeluri.push([nume, args])
    if (erori[nume]) return { data: null, error: { message: erori[nume] } }
    // revendicarea întoarce rândul CITIT DUPĂ revendicare (implicit = rândul din listă; `claim` îl poate schimba; revendica:false = zero rânduri); rezultatul întoarce starea EFECTIV scrisă (implicit = cea cerută)
    const d = { fn_instruiri_trimitere_expira: 0, fn_instruiri_trimitere_de_facut: dosare,
      fn_instruiri_trimitere_revendica: revendica === false ? [] : claim ? claim(args) : dosare.filter(x => x.zi_id === args.p_zi),
      fn_instruiri_trimitere_rezultat: rezultat ? rezultat(args) : args.p_stare,
      fn_instruiri_alerte_de_facut: alerte,
      fn_instruiri_alerta_revendica: alertaId == null ? [] : claimAlerta ? claimAlerta(args) : alerte.filter(x => x.proiect_id === args.p_proiect && x.tip === args.p_tip).map(x => ({ ...x, alerta_id: alertaId })), fn_instruiri_alerta_rezultat: alertaRezultat ? alertaRezultat(args) : args.p_stare }
    return { data: d[nume], error: null }
  })
  const desc = vi.fn(descarca), tr = vi.fn(trimite), jurnal = vi.fn()
  return { apeluri, rpc, desc, tr, jurnal, argumente: { acum, rpc, descarca: desc, trimite: tr, jurnal } }
}
const nume = m => m.apeluri.map(a => a[0])
const rezultate = m => m.apeluri.filter(a => a[0] === 'fn_instruiri_trimitere_rezultat').map(a => a[1])

describe('helpers', () => {
  it('caleOk: exact <proiect>/instruiri/<data>/instruiri_<data>_<sufix>.pdf', () => {
    expect(caleOk(7, '2027-03-15', '7/instruiri/2027-03-15/instruiri_2027-03-15_ab12cd.pdf')).toBe(true)
    for (const c of ['8/instruiri/2027-03-15/instruiri_2027-03-15_ab.pdf', '7/instruiri/2027-03-16/instruiri_2027-03-15_ab.pdf', '7/instruiri/2027-03-15/../x/instruiri_2027-03-15_ab.pdf',
      '7/instruiri/2027-03-15/scan_1_x.pdf', '7/instruiri/2027-03-15/instruiri_2027-03-15_AB.pdf', '7/instruiri/2027-03-15/instruiri_2027-03-15_ab.exe', '77/instruiri/2027-03-15/instruiri_2027-03-15_ab.pdf', null, 5]) expect(caleOk(7, '2027-03-15', c)).toBe(false)
    expect(caleOk('7; DROP', '2027-03-15', 'x')).toBe(false)
  })
  it('esteEmail / pdfValid', () => {
    expect(esteEmail('a@b.ro')).toBe(true); for (const e of ['', 'a@b', 'a b@c.ro', '@c.ro', null, 'x'.repeat(250) + '@b.ro']) expect(esteEmail(e)).toBe(false)
    expect(pdfValid(PDF)).toBe(true); expect(pdfValid(Uint8Array.from([1, 2, 3]))).toBe(false); expect(pdfValid(new Uint8Array(MAX_PDF + 1))).toBe(false); expect(pdfValid(null)).toBe(false)
    const fals = new Uint8Array(300); expect(pdfValid(fals)).toBe(false)
  })
  it('emailuri: HTML scăpat (fără injecție), subiect cu data și proiectul, alerta 08:50 e „URGENT”', () => {
    const m = emailDosar({ proiectNume: 'Lot <script>alert(1)</script> "x"', data: '2027-03-15' })
    expect(m.html).not.toContain('<script>'); expect(m.html).toContain('&lt;script&gt;'); expect(m.subject).toBe('Instruiri zilnice 15.03.2027 — Lot <script>alert(1)</script> "x"')
    expect(emailAlerta({ proiectNume: 'L', data: '2027-03-15', tip: '0850' }).subject).toMatch(/^URGENT/); expect(emailAlerta({ proiectNume: 'L', data: '2027-03-15', tip: '0830' }).subject).not.toMatch(/URGENT/)
    expect(numeFisier('2027-03-15', 7)).toBe('instruiri_zilnice_2027-03-15_proiect7.pdf')
  })
})

describe('inFereastra (a doua verificare a termenului)', () => {
  it('doar în ziua dosarului și înainte de 09:00 ora României (iarna EET și vara EEST)', () => {
    expect(inFereastra(new Date('2027-03-15T06:59:59Z'), '2027-03-15')).toBe(true)    // 08:59:59 EET
    expect(inFereastra(new Date('2027-03-15T07:00:00Z'), '2027-03-15')).toBe(false)   // 09:00:00 EET
    expect(inFereastra(new Date('2027-04-06T05:59:59Z'), '2027-04-06')).toBe(true)    // 08:59:59 EEST
    expect(inFereastra(new Date('2027-04-06T06:00:00Z'), '2027-04-06')).toBe(false)   // 09:00:00 EEST
    expect(inFereastra(new Date('2027-03-16T05:00:00Z'), '2027-03-15')).toBe(false)   // altă zi
  })
})

describe('trimiteResend', () => {
  const baza = { cheie: 'k', to: ['a@b.ro'], subject: 's', html: 'h', atasament: { nume: 'x.pdf', bytes: PDF }, cheieIdempotenta: 'idem-1' }
  const raspuns = (status, json) => async () => ({ ok: status >= 200 && status < 300, status, json: async () => json })
  it('2xx cu id = trimis; antete (Bearer, Idempotency-Key), expeditor, atașament base64', async () => {
    const f = vi.fn(raspuns(200, { id: 're_9' }))
    expect(await trimiteResend({ fetchFn: f, ...baza })).toEqual({ stare: 'trimis', id: 're_9' })
    const [url, o] = f.mock.calls[0]; const corp = JSON.parse(o.body)
    expect(url).toBe('https://api.resend.com/emails'); expect(o.headers.Authorization).toBe('Bearer k'); expect(o.headers['Idempotency-Key']).toBe('idem-1')
    expect(corp.from).toBe(EXPEDITOR); expect(corp.to).toEqual(['a@b.ro']); expect(corp.attachments[0].filename).toBe('x.pdf'); expect(atob(corp.attachments[0].content).length).toBe(PDF.length)
  })
  it('4xx = esuat (refuz clar); 5xx / 2xx fără id / rețea = necunoscut (NU se retrimite orbește); fără cheie = esuat fără apel', async () => {
    expect((await trimiteResend({ fetchFn: raspuns(422, { message: 'invalid' }), ...baza })).stare).toBe('esuat')
    expect((await trimiteResend({ fetchFn: raspuns(500, {}), ...baza })).stare).toBe('necunoscut')
    expect((await trimiteResend({ fetchFn: raspuns(200, {}), ...baza })).stare).toBe('necunoscut')
    expect((await trimiteResend({ fetchFn: async () => { throw new Error('timeout') }, ...baza })).stare).toBe('necunoscut')
    const f = vi.fn(); expect((await trimiteResend({ fetchFn: f, ...baza, cheie: '' })).stare).toBe('esuat'); expect(f).not.toHaveBeenCalled()
  })
})

describe('proceseazaCron — dosare', () => {
  it('calea fericită: expira → de_facut → revendica → rezultat „trimis” cu destinatarii; atașamentul e PDF-ul descărcat; cheie de idempotență pe dosar', async () => {
    const m = mediu({ dosare: [dosar()] }); const r = await proceseazaCron(m.argumente)
    expect(nume(m).slice(0, 5)).toEqual(['fn_instruiri_trimitere_expira', 'fn_instruiri_alerte_de_facut', 'fn_instruiri_trimitere_de_facut', 'fn_instruiri_trimitere_revendica', 'fn_instruiri_trimitere_rezultat'])
    expect(m.desc).toHaveBeenCalledWith('7/instruiri/2027-03-15/instruiri_2027-03-15_ab12cd.pdf')
    const a = m.tr.mock.calls[0][0]; expect(a.to).toEqual(['mp@t.ro', 'sef@t.ro']); expect(a.atasament.bytes).toBe(PDF); expect(a.cheieIdempotenta).toBe('instruiri-zi-5'); expect(a.subject).toMatch(/15\.03\.2027/)
    expect(rezultate(m)).toEqual([{ p_zi: 5, p_stare: 'trimis', p_catre: ['mp@t.ro', 'sef@t.ro'], p_id_extern: 're_1', p_eroare: null }])
    expect(r.dosare[0].rezultat).toBe('trimis')
  })
  it('nerevendicat (alt executant a câștigat): nicio descărcare, niciun mail, niciun rezultat', async () => {
    const m = mediu({ dosare: [dosar()], revendica: false }); const r = await proceseazaCron(m.argumente)
    expect(m.desc).not.toHaveBeenCalled(); expect(m.tr).not.toHaveBeenCalled(); expect(rezultate(m)).toEqual([]); expect(r.dosare[0].rezultat).toBe('deja_revendicat')
  })
  it('cale invalidă (marcată de BD SAU descoperită la consumator): nu se descarcă, nu se trimite; rezultat „esuat”', async () => {
    for (const d of [dosar({ cale_ok: false }), dosar({ pdf_path: '9/instruiri/2027-03-15/instruiri_2027-03-15_ab.pdf' }), dosar({ pdf_path: '7/instruiri/2027-03-15/../../x.pdf' })]) {
      const m = mediu({ dosare: [d] }); await proceseazaCron(m.argumente)
      expect(m.desc).not.toHaveBeenCalled(); expect(m.tr).not.toHaveBeenCalled(); expect(rezultate(m)[0].p_stare).toBe('esuat'); expect(rezultate(m)[0].p_eroare).toMatch(/cale/i)
    }
  })
  it('fără destinatari valizi → „esuat”, fără mail; adresele invalide se elimină, cele valide rămân', async () => {
    let m = mediu({ dosare: [dosar({ destinatari: [] })] }); await proceseazaCron(m.argumente)
    expect(m.tr).not.toHaveBeenCalled(); expect(rezultate(m)[0]).toMatchObject({ p_stare: 'esuat' })
    m = mediu({ dosare: [dosar({ destinatari: ['nu-e-email', 'ok@t.ro', 'a b@c.ro'] })] }); await proceseazaCron(m.argumente)
    expect(m.tr.mock.calls[0][0].to).toEqual(['ok@t.ro'])
  })
  it('lipsește adresa unui rol configurat (MP sau șef de șantier): NU pleacă mailul către celălalt; „esuat” cu rolul lipsă în motiv', async () => {
    const m = mediu({ dosare: [dosar({ destinatari: ['mp@t.ro'], lipsa: ['sef de santier'] })] }); await proceseazaCron(m.argumente)
    expect(m.tr).not.toHaveBeenCalled(); expect(m.desc).not.toHaveBeenCalled(); expect(rezultate(m)[0]).toMatchObject({ p_stare: 'esuat', p_catre: null }); expect(rezultate(m)[0].p_eroare).toMatch(/sef de santier/)
  })
  it('ora se citește DIN NOU la fiecare revendicare (nu o singură dată la început) și termenul se reverifică înainte de Resend: o rulare care trece de 09:00 nu mai trimite', async () => {
    const m = mediu({ dosare: [dosar()] })   // ceasul „trece” de 09:00 DUPĂ revendicare (între revendicare și Resend)
    m.argumente.acum = () => (m.apeluri.some(a => a[0] === 'fn_instruiri_trimitere_revendica') ? new Date('2027-03-15T07:00:05Z') : new Date('2027-03-15T06:59:30Z'))
    const r = await proceseazaCron(m.argumente)
    const rev = m.apeluri.find(a => a[0] === 'fn_instruiri_trimitere_revendica')[1]; expect(rev.p_acum).toBe('2027-03-15T06:59:30.000Z')
    expect(m.tr).not.toHaveBeenCalled(); expect(rezultate(m)[0]).toMatchObject({ p_stare: 'esuat' }); expect(rezultate(m)[0].p_eroare).toMatch(/09:00/); expect(r.dosare[0].rezultat).toBe('esuat')
  })
  it('descărcare eșuată / PDF lipsă / nu e PDF / prea mare → „esuat”, fără mail', async () => {
    for (const descarca of [async () => { throw new Error('not found') }, async () => null, async () => Uint8Array.from([1, 2, 3, 4, 5, 6]), async () => new Uint8Array(MAX_PDF + 1)]) {
      const m = mediu({ dosare: [dosar()], descarca }); await proceseazaCron(m.argumente)
      expect(m.tr).not.toHaveBeenCalled(); expect(rezultate(m)[0].p_stare).toBe('esuat')
    }
  })
  it('Resend: refuz 4xx → „esuat”; 5xx / rețea → „necunoscut” (cu p_catre NULL)', async () => {
    let m = mediu({ dosare: [dosar()], trimite: async () => ({ stare: 'esuat', eroare: 'Resend 422' }) }); await proceseazaCron(m.argumente)
    expect(rezultate(m)[0]).toMatchObject({ p_stare: 'esuat', p_catre: null, p_eroare: 'Resend 422' })
    m = mediu({ dosare: [dosar()], trimite: async () => ({ stare: 'necunoscut', eroare: 'timeout' }) }); await proceseazaCron(m.argumente)
    expect(rezultate(m)[0]).toMatchObject({ p_stare: 'necunoscut', p_catre: null })
  })
  it('eroare la scrierea rezultatului: dosarul rămâne „in_curs” (expirarea îl va trece în „necunoscut”), se jurnalizează și se continuă cu următorul dosar', async () => {
    const m = mediu({ dosare: [dosar({ zi_id: 5 }), dosar({ zi_id: 6 })], erori: { fn_instruiri_trimitere_rezultat: 'baza indisponibila' } }); const r = await proceseazaCron(m.argumente)
    expect(m.tr).toHaveBeenCalledTimes(2); expect(m.jurnal).toHaveBeenCalledTimes(2); expect(r.dosare.map(d => d.rezultat)).toEqual([expect.stringMatching(/^eroare/), expect.stringMatching(/^eroare/)])
  })
  it('BD refuză rezultatul (revendicare expirată între timp): nu se raportează „trimis”; se jurnalizează cu id-ul Resend', async () => {
    const m = mediu({ dosare: [dosar()] }); const baza = m.rpc.getMockImplementation()
    m.rpc.mockImplementation(async (n, a) => (n === 'fn_instruiri_trimitere_rezultat' ? (m.apeluri.push([n, a]), { data: null, error: null }) : baza(n, a)))
    const r = await proceseazaCron(m.argumente)
    expect(r.dosare[0].rezultat).toBe('rezultat_pierdut'); expect(m.jurnal).toHaveBeenCalledWith('rezultat_pierdut', 5, 'trimis re_1')
  })
  it('trimiterea folosește datele din REVENDICARE, nu din lista veche: destinatari / cale PDF schimbate între listare și revendicare', async () => {
    const nou = { ...dosar(), zi_id: 5, pdf_path: '7/instruiri/2027-03-15/instruiri_2027-03-15_zz99aa.pdf', destinatari: ['nou@t.ro'], lipsa: [] }
    const m = mediu({ dosare: [dosar()], claim: () => [nou] }); await proceseazaCron(m.argumente)
    expect(m.desc).toHaveBeenCalledWith('7/instruiri/2027-03-15/instruiri_2027-03-15_zz99aa.pdf'); expect(m.tr.mock.calls[0][0].to).toEqual(['nou@t.ro']); expect(rezultate(m)[0]).toMatchObject({ p_stare: 'trimis', p_catre: ['nou@t.ro'] })
    const m2 = mediu({ dosare: [dosar()], claim: () => [{ ...nou, cale_ok: false }] }); await proceseazaCron(m2.argumente)   // calea din revendicare e invalidă → nu se atașează, nu se trimite
    expect(m2.tr).not.toHaveBeenCalled(); expect(rezultate(m2)[0]).toMatchObject({ p_stare: 'esuat' })
    const m3 = mediu({ dosare: [dosar()], claim: () => [{ ...nou, destinatari: [], lipsa: ['MP'] }] }); await proceseazaCron(m3.argumente)   // rolurile s-au schimbat: lipsește MP → nu se trimite nimănui
    expect(m3.tr).not.toHaveBeenCalled(); expect(rezultate(m3)[0]).toMatchObject({ p_stare: 'esuat' })
  })
  it('dosar anulat în timpul trimiterii: BD scrie „necunoscut” deși s-a cerut „trimis” → cronul raportează „necunoscut” (NU „trimis”) și jurnalizează', async () => {
    const m = mediu({ dosare: [dosar()], rezultat: () => 'necunoscut' }); const r = await proceseazaCron(m.argumente)
    expect(r.dosare[0].rezultat).toBe('necunoscut'); expect(m.jurnal).toHaveBeenCalledWith('rezultat_diferit', 5, expect.stringContaining('cerut trimis, scris necunoscut'))
  })
  it('alertă expirată între timp: BD refuză rezultatul (null) → „rezultat_pierdut”, NU „trimis”', async () => {
    const m = mediu({ acum: ACUM_ALERTA, alerte: [alerta()], alertaRezultat: () => null }); const r = await proceseazaCron(m.argumente)
    expect(r.alerte[0].rezultat).toBe('rezultat_pierdut'); expect(m.jurnal).toHaveBeenCalledWith('alerta_rezultat_pierdut', 7, 'trimis')
  })
  it('eroare la lista „de făcut” sau la expirare: se aruncă (cronul raportează eroare, nu „nimic de făcut”)', async () => {
    await expect(proceseazaCron(mediu({ erori: { fn_instruiri_trimitere_de_facut: 'x' } }).argumente)).rejects.toThrow(/de_facut/)
    await expect(proceseazaCron(mediu({ erori: { fn_instruiri_trimitere_expira: 'x' } }).argumente)).rejects.toThrow(/expira/)
  })
  it('lista mare e plafonată la 50 de dosare pe rulare', async () => {
    const m = mediu({ dosare: Array.from({ length: 80 }, (_, i) => dosar({ zi_id: i + 1 })) }); const r = await proceseazaCron(m.argumente)
    expect(r.dosare).toHaveLength(50)
  })
})

describe('proceseazaCron — alerte', () => {
  it('alerta se revendică, se trimite către MP, rezultatul se scrie', async () => {
    const m = mediu({ acum: ACUM_ALERTA, alerte: [alerta()] }); const r = await proceseazaCron(m.argumente)
    expect(m.tr.mock.calls[0][0]).toMatchObject({ to: ['mp@t.ro'], cheieIdempotenta: 'instruiri-alerta-7-2027-03-15-0830' }); expect(m.tr.mock.calls[0][0].atasament).toBeUndefined()
    const a = m.apeluri.find(x => x[0] === 'fn_instruiri_alerta_rezultat')[1]; expect(a).toMatchObject({ p_id: 11, p_stare: 'trimis', p_catre: ['mp@t.ro'] }); expect(r.alerte[0].rezultat).toBe('trimis')
  })
  it('alertă deja revendicată (id NULL) = nimic trimis; fără email la MP = „esuat” fără mail', async () => {
    let m = mediu({ acum: ACUM_ALERTA, alerte: [alerta()], alertaId: null }); await proceseazaCron(m.argumente); expect(m.tr).not.toHaveBeenCalled()
    m = mediu({ acum: ACUM_ALERTA, alerte: [alerta({ destinatari: [] })] }); await proceseazaCron(m.argumente)
    expect(m.tr).not.toHaveBeenCalled(); expect(m.apeluri.find(x => x[0] === 'fn_instruiri_alerta_rezultat')[1]).toMatchObject({ p_stare: 'esuat' })
  })
  it('alerta folosește destinatarii din REVENDICARE (MP schimbat între listare și revendicare), nu din lista veche', async () => {
    const m = mediu({ acum: ACUM_ALERTA, alerte: [alerta()], claimAlerta: () => [{ ...alerta({ destinatari: ['nou@t.ro'] }), alerta_id: 11, proiect_nume: 'Lot Nou' }] }); await proceseazaCron(m.argumente)
    expect(m.tr.mock.calls[0][0].to).toEqual(['nou@t.ro']); expect(m.tr.mock.calls[0][0].subject).toContain('Lot Nou')
    const m2 = mediu({ acum: ACUM_ALERTA, alerte: [alerta()], claimAlerta: () => [{ ...alerta(), alerta_id: 11, lipsa: ['MP'], destinatari: [] }] }); await proceseazaCron(m2.argumente)   // MP-ul a rămas fără adresă
    expect(m2.tr).not.toHaveBeenCalled(); expect(m2.apeluri.find(x => x[0] === 'fn_instruiri_alerta_rezultat')[1]).toMatchObject({ p_stare: 'esuat' })
  })
  it('fereastra alertei se reverifică chiar înainte de Resend: revendicată la 08:49:50, dar ceasul trece de 08:50 → alerta „0830” NU mai pleacă; „0850” pleacă până la 09:00 și nu după', async () => {
    let m; const ceas = () => (m.apeluri.some(a => a[0] === 'fn_instruiri_alerta_revendica') ? new Date('2027-03-15T06:50:10Z') : new Date('2027-03-15T06:49:50Z'))   // 08:49:50 până la revendicare, apoi 08:50:10 (înainte de Resend)
    m = mediu({ alerte: [alerta()], acum: ceas }); const r = await proceseazaCron(m.argumente)
    expect(m.tr).not.toHaveBeenCalled(); expect(r.alerte[0].rezultat).toBe('esuat'); expect(m.apeluri.find(x => x[0] === 'fn_instruiri_alerta_rezultat')[1].p_eroare).toMatch(/fereastra alertei/)
    expect(inFereastraAlerta(new Date('2027-03-15T06:50:00Z'), '2027-03-15', '0850')).toBe(true); expect(inFereastraAlerta(new Date('2027-03-15T06:59:59Z'), '2027-03-15', '0850')).toBe(true)
    expect(inFereastraAlerta(new Date('2027-03-15T07:00:00Z'), '2027-03-15', '0850')).toBe(false); expect(inFereastraAlerta(new Date('2027-03-15T06:29:59Z'), '2027-03-15', '0830')).toBe(false)
    expect(inFereastraAlerta(new Date('2027-03-15T06:35:00Z'), '2027-03-16', '0830')).toBe(false); expect(inFereastraAlerta(new Date('2027-03-15T06:35:00Z'), '2027-03-15', 'xx')).toBe(false)
  })
  it('alertele se procesează ÎNAINTEA dosarelor, iar o rulare lungă pe dosare se oprește la buget (restul rămân „netrimise” pentru rularea următoare)', async () => {
    let m; let t = 0
    m = mediu({ acum: ACUM_ALERTA, dosare: [dosar({ zi_id: 5 }), dosar({ zi_id: 6 }), dosar({ zi_id: 7 })], alerte: [alerta()] })
    const ordine = []; const baza = m.rpc.getMockImplementation(); m.rpc.mockImplementation(async (n, a) => { ordine.push(n); return baza(n, a) })
    await proceseazaCron(m.argumente); expect(ordine.indexOf('fn_instruiri_alerta_revendica')).toBeLessThan(ordine.indexOf('fn_instruiri_trimitere_de_facut'))
    // buget: ceasul avansează 40 s la fiecare citire → după primul dosar bugetul (90 s) e depășit
    const m2 = mediu({ dosare: [dosar({ zi_id: 5 }), dosar({ zi_id: 6 }), dosar({ zi_id: 7 })] }); const baza0 = Date.parse('2027-03-15T06:10:00Z')
    m2.argumente.acum = () => new Date(baza0 + (t++) * 40_000)
    const r = await proceseazaCron(m2.argumente)
    expect(r.oprit).toBe('buget'); expect(r.dosare.length).toBeLessThan(3); expect(m2.apeluri.filter(a => a[0] === 'fn_instruiri_trimitere_revendica').length).toBe(r.dosare.length)   // dosarele neatinse nu au fost revendicate
    expect(m2.jurnal).toHaveBeenCalledWith('buget', expect.any(Number), expect.stringContaining('urmatoarea rulare'))
  })
  it('dosarul și alerta nu se amestecă: o eroare la dosar nu oprește alertele', async () => {
    const m = mediu({ acum: ACUM_ALERTA, dosare: [dosar()], alerte: [alerta()], erori: { fn_instruiri_trimitere_revendica: 'x' } }); const r = await proceseazaCron(m.argumente)
    expect(r.dosare[0].rezultat).toMatch(/^eroare/); expect(r.alerte[0].rezultat).toBe('trimis')
  })
})

describe('proceseazaManual („Trimite acum”)', () => {
  const manual = (o = {}) => {
    const apeluri = []
    const rpcUser = vi.fn(async (n, a) => { apeluri.push([n, a]); return o.userRez ?? { data: [{ zi_id: 5, proiect_id: 7, data: '2027-03-15', pdf_path: '7/instruiri/2027-03-15/instruiri_2027-03-15_ab12cd.pdf', cale_ok: true, proiect_nume: 'L', destinatari: ['mp@t.ro'], lipsa: [], tarziu: false }], error: null } })
    const rpc = vi.fn(async (n, a) => { apeluri.push([n, a]); return { data: n === 'fn_instruiri_trimitere_rezultat' ? (o.rezultat ? o.rezultat(a) : a.p_stare) : true, error: null } })
    const tr = vi.fn(o.trimite || (async () => ({ stare: 'trimis', id: 're_m' }))), desc = vi.fn(o.descarca || (async () => PDF))
    return { apeluri, rpcUser, rpc, tr, desc, arg: { ziId: 'ziId' in o ? o.ziId : 5, confirmaTarziu: o.confirma, rpcUser, rpc, descarca: desc, trimite: tr } }
  }
  it('calea fericită: revendicare cu JWT-ul utilizatorului, mail, rezultat scris cu service_role', async () => {
    const m = manual({ confirma: false }); const r = await proceseazaManual(m.arg)
    expect(r.status).toBe(200); expect(m.apeluri[0]).toEqual(['fn_instruiri_trimite_manual_revendica', { p_zi: 5, p_confirma_tarziu: false }])
    expect(m.apeluri[1][0]).toBe('fn_instruiri_trimitere_rezultat'); expect(m.apeluri[1][1]).toMatchObject({ p_stare: 'trimis', p_catre: ['mp@t.ro'], p_id_extern: 're_m' })
  })
  it('confirmarea de după 09:00 se transmite BD-ului DOAR când e exact true', async () => {
    for (const [c, asteptat] of [[true, true], ['true', false], [1, false], [undefined, false]]) { const m = manual({ confirma: c }); await proceseazaManual(m.arg); expect(m.apeluri[0][1].p_confirma_tarziu).toBe(asteptat) }
  })
  it('id invalid → 400 fără apeluri; 42501 → 403; refuz BD „confirmare explicită” → 409 cu cere_confirmare; altă eroare → 502', async () => {
    for (const id of [0, -1, 1.5, NaN, undefined]) { const m = manual({ ziId: id }); expect((await proceseazaManual(m.arg)).status).toBe(400); expect(m.rpcUser).not.toHaveBeenCalled() }
    expect((await proceseazaManual(manual({ userRez: { data: null, error: { code: '42501', message: 'x' } } }).arg)).status).toBe(403)
    const r = await proceseazaManual(manual({ userRez: { data: null, error: { code: '23514', message: 'trimitere dupa 09:00 (sau in alta zi): cere confirmare explicita' } } }).arg)
    expect(r.status).toBe(409); expect(r.corp.cere_confirmare).toBe(true)
    expect((await proceseazaManual(manual({ userRez: { data: null, error: { code: '08006', message: 'retea' } } }).arg)).status).toBe(502)
    expect((await proceseazaManual(manual({ userRez: { data: [], error: null } }).arg)).status).toBe(502)
  })
  it('după revendicare, orice blocaj (cale, destinatari, descărcare, PDF) scrie „esuat” — dosarul nu rămâne „in_curs” — și nu trimite', async () => {
    for (const o of [{ userRez: { data: [{ zi_id: 5, proiect_id: 7, data: '2027-03-15', pdf_path: 'x.pdf', cale_ok: false, proiect_nume: 'L', destinatari: ['a@b.ro'] }], error: null } },
      { userRez: { data: [{ zi_id: 5, proiect_id: 7, data: '2027-03-15', pdf_path: '7/instruiri/2027-03-15/instruiri_2027-03-15_ab12cd.pdf', cale_ok: true, proiect_nume: 'L', destinatari: [] }], error: null } },
      { descarca: async () => { throw new Error('lipsa') } }, { descarca: async () => Uint8Array.from([1, 2, 3, 4, 5, 6]) }]) {
      const m = manual(o); const r = await proceseazaManual(m.arg)
      expect(m.tr).not.toHaveBeenCalled(); expect(r.status).toBeGreaterThanOrEqual(422); expect(m.apeluri.at(-1)[1].p_stare).toBe('esuat')
    }
  })
  it('manual: lipsește adresa unui rol → „esuat” + 422, fără mail', async () => {
    const m = manual({ userRez: { data: [{ zi_id: 5, proiect_id: 7, data: '2027-03-15', pdf_path: '7/instruiri/2027-03-15/instruiri_2027-03-15_ab12cd.pdf', cale_ok: true, proiect_nume: 'L', destinatari: ['mp@t.ro'], lipsa: ['sef de santier'] }], error: null } })
    const r = await proceseazaManual(m.arg); expect(r.status).toBe(422); expect(m.tr).not.toHaveBeenCalled(); expect(m.apeluri.at(-1)[1].p_stare).toBe('esuat')
  })
  it('manual: rezultat refuzat de BD (expirat / anulat între timp) → 409 „necunoscut” cu id-ul Resend, NU „trimis”', async () => {
    const m = manual(); m.rpc.mockImplementation(async (n, a) => { m.apeluri.push([n, a]); return { data: null, error: null } })
    const r = await proceseazaManual(m.arg); expect(r.status).toBe(409); expect(r.corp.ok).toBe(false); expect(r.corp.mesaj).toMatch(/re_m/)
  })
  it('manual: dosar anulat în timpul trimiterii (BD scrie „necunoscut” deși mailul a plecat) → 409, NU 200 „trimis”', async () => {
    const m = manual({ rezultat: () => 'necunoscut' }); const r = await proceseazaManual(m.arg)
    expect(r.status).toBe(409); expect(r.corp.ok).toBe(false); expect(r.corp.stare).toBe('necunoscut'); expect(r.corp.mesaj).toMatch(/re_m/)
  })
  it('Resend: refuz → 502 „esuat”; necunoscut → 504 cu mesaj de verificare manuală', async () => {
    let r = await proceseazaManual(manual({ trimite: async () => ({ stare: 'esuat', eroare: 'Resend 422' }) }).arg); expect(r.status).toBe(502)
    r = await proceseazaManual(manual({ trimite: async () => ({ stare: 'necunoscut', eroare: 't' }) }).arg); expect(r.status).toBe(504); expect(r.corp.mesaj).toMatch(/verifică/)
  })
})
