// Testele de ecran ale secțiunii „Jurnal de șantier” din Rest de decontat (20270402a): sonda (migrarea neaplicată = nimic afișat), încărcarea
// jurnalului (previzualizare, acceptări, cheia intenției scrisă ÎNAINTE de trimitere, rezultat necunoscut = retrimitere identică, L05),
// oferta Doclib pe obiecte (oprire la necunoscut, „Continuă” identic) și comparația (doar citire). Client Supabase FALS, fișiere SINTETICE.
import React from 'react'
import { it, expect, afterEach, vi } from 'vitest'
vi.mock('../lib/supabase.js', () => ({ supabase: null }))
import XLSX from 'xlsx-js-style'
import { domObligatoriu, monteaza, curataTot, clientFals, amana } from './restDecontat.testutil.jsx'
import { foaieJurnal, randuriOferta } from './jurnalOferta.fixture.js'
import JurnalSantierSectiune from './JurnalSantierSectiune.jsx'
import IncarcareJurnal from './IncarcareJurnal.jsx'
import IncarcareOfertaDoclib from './IncarcareOfertaDoclib.jsx'
import ComparatieJurnal from './ComparatieJurnal.jsx'
import { cheieRegistruJurnal } from './jurnalEcranLogica.js'

afterEach(() => curataTot())

const Z = ['2026-03-02', '2026-03-03', '2026-03-04', '2026-03-05']
const RANDURI = [
  { b: 'Obiect nr. ', c: '3 TRONSON FICTIV 3' },
  { b: 'STADIUL FIZIC :', c: 'ZZ0301 4.1.3/1 Firul conductei' },
  { b: 'QA01X1    [ 1]', c: 'SAPATURA SINTETICA', d: '100 MC.', e: 12.5, h: 12.5, zile: { [Z[0]]: 1, [Z[1]]: 2 } },
  { b: 'QB02X1', c: 'MONTAJ SINTETIC', d: 'HM.', e: 3, h: 3, zile: { [Z[2]]: 1.5 } },
]
const fisierJurnal = (nume = 'jurnal.xlsx', randuri = RANDURI) => {
  const wb = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(wb, foaieJurnal({ randuri }), 'Baza Date')
  const buf = XLSX.write(wb, { type: 'array', bookType: 'xlsx' })
  return { name: nume, arrayBuffer: async () => buf.slice(0) }
}
const fisierOferta = (nume, opt) => {
  const wb = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(randuriOferta(opt)), 'form_c4c5')
  const buf = XLSX.write(wb, { type: 'array', bookType: 'xlsx' })
  return { name: nume, arrayBuffer: async () => buf.slice(0) }
}
// sursele (forma lui fn_executie_jurnal_surse): oferta proiectului cu codurile jurnalului
const SURSE = {
  schema: 'jurnal2',
  oferta: [
    { obiect_cod: '0003', obiect_nume: 'TRONSON FICTIV 3', deviz_cod: 'ZZ0301', deviz_nume: '4.1.3/1 Firul conductei', nr: '001', cod: 'QA01X1', denumire: 'SAPATURA', um: '100 MC.', cantitate: 12.5, pret_unitar: 100, valoare: 1250, tip_rand: 'articol', cheie: '0003|ZZ0301|QA01X1', confirmat: true },
    { obiect_cod: '0003', obiect_nume: 'TRONSON FICTIV 3', deviz_cod: 'ZZ0301', deviz_nume: '4.1.3/1 Firul conductei', nr: '002', cod: 'QB02X1', denumire: 'MONTAJ', um: 'HM.', cantitate: 3, pret_unitar: 310, valoare: 930, tip_rand: 'articol', cheie: '0003|ZZ0301|QB02X1', confirmat: true },
  ],
  devize: [{ obiect_cod: '0003', deviz_cod: 'ZZ0301', fisier_nume: 'ZZ0301.xls', suma_articole: 2180, total_general: 2616, factor: 1.2, complet: true, probleme: 0, reconciliat: true, alte_randuri: 0 }],
  modificari: [], loturi: [],
  situatii: [], jurnal: null, versiuni: [],
}
const mem = () => { const m = new Map(); return { getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k),
  key: i => [...m.keys()][i] ?? null, get length() { return m.size }, m } }
// fișierele ofertei (aceleași octeți pentru amprente și pentru ecran) + amprenta lotului obiectului 0003
const fisiereOferta = () => [fisierOferta('ZZ0301.xls'), fisierOferta('ZZ0302.xls', { deviz: 'Deviz oferta ZZ0302 4.1.3/2 Subtraversare' })]
const amprentaLotului = async fs => {
  const { sha256Hex } = await import('./incarcareLogica.js')
  const { amprentaLot } = await import('./jurnalEcranLogica.js')
  return amprentaLot(await Promise.all(fs.map(async f => sha256Hex(await f.arrayBuffer()))), sha256Hex)
}
const alegeOferta = async (u, fs) => {
  const inp = u.camp('fișierele ofertei')
  Object.defineProperty(inp, 'files', { value: fs, configurable: true })
  await u.act(async () => { inp.dispatchEvent(new u.j.window.Event('change', { bubbles: true })) })
  await u.pana(() => u.d.querySelector('[data-previzualizare-oferta]'))
}
const CHEIE = '11111111-2222-4333-8444-555555555555'

domObligatoriu('JurnalSantierSectiune (jsdom + react-dom)', () => {
  it('migrarea neaplicată (PGRST202) = secțiunea nu apare deloc; o altă eroare a sondei se arată (L18)', async () => {
    const a = clientFals({ rpc: () => ({ data: null, error: { code: 'PGRST202', message: 'Could not find the function' }, status: 404 }) })
    const u = await monteaza(<JurnalSantierSectiune proiectId={1} client={a.client} />)
    expect(u.d.querySelector('[data-jurnal-sectiune]')).toBe(null)
    expect(u.text()).toBe('')
    expect(a.st.rpc).toEqual([{ fn: 'fn_executie_jurnal_stare', args: { p_proiect: 1 } }])
    curataTot()
    const b = clientFals({ rpc: () => ({ data: null, error: { code: '57014', message: 'timeout' }, status: 500 }) })
    const v = await monteaza(<JurnalSantierSectiune proiectId={1} client={b.client} />)
    await v.pana(() => v.d.querySelector('[data-jurnal-eroare]'))
    expect(v.text()).toMatch(/nu s-a putut citi: timeout/)
  })

  it('fără drept de confirmare: doar comparația; cu drept: încărcările; versiunea activă descrisă', async () => {
    const st = { schema: 'jurnal2', poate_confirma: false, jurnal_activ: { id: 4, fisier_nume: 'j4.xlsx', prima_zi: '2026-03-02', ultima_zi: '2026-03-05', data_raport: '2026-03-05', confirmat_la: '2026-03-06T10:00:00Z', articole: 2, celule: 3 }, versiuni: 2, oferta_loturi: 1 }
    const a = clientFals({ rpc: fn => (fn === 'fn_executie_jurnal_stare' ? { data: st, error: null } : { data: SURSE, error: null }) })
    const u = await monteaza(<JurnalSantierSectiune proiectId={1} client={a.client} />)
    await u.pana(() => u.d.querySelector('[data-jurnal-sectiune]'))
    expect(u.butoane().some(b => b.textContent.includes('Încarcă jurnalul'))).toBe(false)
    expect(u.butoane().some(b => b.textContent.includes('Încarcă oferta'))).toBe(false)
    expect(u.d.querySelector('[data-jurnal-activ]').textContent).toMatch(/j4\.xlsx · zile 02\.03\.2026 – 05\.03\.2026/)
    await u.apasa(u.buton('Comparația la o dată'))
    await u.pana(() => u.d.querySelector('[data-comparatie]'))
    expect(a.st.rpc.map(x => x.fn)).toEqual(['fn_executie_jurnal_stare', 'fn_executie_jurnal_surse'])
    curataTot()
    const b = clientFals({ rpc: () => ({ data: { ...st, poate_confirma: true }, error: null }) })
    const v = await monteaza(<JurnalSantierSectiune proiectId={1} client={b.client} />)
    await v.pana(() => v.d.querySelector('[data-jurnal-sectiune]'))
    expect(v.butoane().some(x => x.textContent.includes('Încarcă jurnalul'))).toBe(true)
    expect(v.butoane().some(x => x.textContent.includes('Încarcă oferta'))).toBe(true)
  })

  it('jurnal: previzualizare → „Confirm” → cheia intenției scrisă ÎNAINTE de RPC; cererea are exact p_proiect / p_cheie / p_activa_anterioara / p_date', async () => {
    const s = mem()
    let laTrimitere = null
    const c = clientFals({ rpc: (fn, args) => { laTrimitere = s.getItem(cheieRegistruJurnal(1)); return { data: { deja: false, id: 9, articole: 2, celule: 3, ultima_zi: Z[2], diferente: 0 }, error: null } } })
    let gata = 0
    const u = await monteaza(<IncarcareJurnal proiectId={1} client={c.client} surse={SURSE} storage={s} uuid={() => CHEIE} onGata={() => { gata++ }} />)
    await u.alegeFisier(u.camp('fișierul jurnalului'), fisierJurnal())
    await u.pana(() => u.d.querySelector('[data-previzualizare-jurnal]'))
    expect(u.d.querySelector('[data-perioada]').textContent).toBe('02.03.2026 – 04.03.2026')
    expect(u.d.querySelector('[data-legate]').textContent).toBe('2')
    expect(u.d.querySelector('[data-potrivire-slaba]')).toBe(null)
    expect(c.st.rpc).toEqual([])                          // nimic trimis înainte de „Confirm”
    await u.apasa(u.buton('Confirm jurnalul'))
    await u.pana(() => u.d.querySelector('[data-jurnal-confirmat]'))
    expect(c.st.rpc).toHaveLength(1)
    const { fn, args } = c.st.rpc[0]
    expect(fn).toBe('fn_executie_jurnal_confirma')
    expect(Object.keys(args).sort()).toEqual(['p_activa_anterioara', 'p_cheie', 'p_date', 'p_proiect'])
    expect([args.p_proiect, args.p_cheie, args.p_activa_anterioara]).toEqual([1, CHEIE, null])
    expect([args.p_date.prima_zi, args.p_date.ultima_zi, args.p_date.articole.length, args.p_date.fisier_nume]).toEqual([Z[0], Z[2], 2, 'jurnal.xlsx'])
    expect(args.p_date.acceptari).toEqual({})
    expect(JSON.parse(laTrimitere)).toMatchObject({ cheie: CHEIE, amprenta: args.p_date.amprenta, fisier: 'jurnal.xlsx' })
    expect(s.getItem(cheieRegistruJurnal(1))).toBe(null)   // rezultat dovedit → intrarea iese
    expect(gata).toBe(1)
  })

  it('jurnal străin (potrivire slabă) = avertizare tare; „Confirm” doar cu motivul scris, care pleacă în acceptări', async () => {
    const c = clientFals({ rpc: () => ({ data: { deja: false, id: 9 }, error: null }) })
    const u = await monteaza(<IncarcareJurnal proiectId={1} client={c.client} surse={{ ...SURSE, oferta: [{ ...SURSE.oferta[0], cod: 'ALTCEVA' }] }} storage={mem()} uuid={() => CHEIE} />)
    await u.alegeFisier(u.camp('fișierul jurnalului'), fisierJurnal())
    await u.pana(() => u.d.querySelector('[data-potrivire-slaba]'))
    expect(u.d.querySelector('[data-potrivire-slaba]').textContent).toMatch(/Doar 0% din codurile jurnalului/)
    expect(u.buton('Confirm jurnalul').disabled).toBe(true)
    await u.scrie(u.camp('motivul potrivirii slabe'), 'codurile din jurnal sunt scrise altfel')
    expect(u.buton('Confirm jurnalul').disabled).toBe(false)
    await u.apasa(u.buton('Confirm jurnalul'))
    await u.pana(() => c.st.rpc.length === 1)
    expect(c.st.rpc[0].args.p_date.acceptari).toEqual({ potrivire_motiv: 'codurile din jurnal sunt scrise altfel' })
  })

  it('L05: rețea picată = NECUNOSCUT (câmpuri înghețate, intrarea rămâne); 403 la reîncercare NU lămurește; „Retrimite identic” = aceeași cerere → „deja”', async () => {
    const s = mem()
    const raspunsuri = [new Error('Failed to fetch'), { data: null, error: { code: '42501', hint: 'drept', message: 'fara drept' }, status: 403 }, { data: { deja: true, id: 9 }, error: null }]
    const c = clientFals({ rpc: () => { const r = raspunsuri.shift(); if (r instanceof Error) throw r; return r } })
    const u = await monteaza(<IncarcareJurnal proiectId={1} client={c.client} surse={SURSE} storage={s} uuid={() => CHEIE} />)
    await u.alegeFisier(u.camp('fișierul jurnalului'), fisierJurnal())
    await u.pana(() => u.d.querySelector('[data-previzualizare-jurnal]'))
    await u.apasa(u.buton('Confirm jurnalul'))
    await u.pana(() => u.d.querySelector('[data-jurnal-necunoscut]'))
    expect(u.camp('fișierul jurnalului').disabled).toBe(true)
    expect(JSON.parse(s.getItem(cheieRegistruJurnal(1))).cheie).toBe(CHEIE)
    await u.apasa(u.buton('Retrimite identic'))
    await u.pana(() => c.st.rpc.length === 2)
    expect(u.d.querySelector('[data-jurnal-necunoscut]')).not.toBe(null)   // 42501 vine înaintea căutării cheii: nu dovedește nimic
    expect(s.getItem(cheieRegistruJurnal(1))).not.toBe(null)
    await u.apasa(u.buton('Retrimite identic'))
    await u.pana(() => u.d.querySelector('[data-jurnal-confirmat]'))
    expect(c.st.rpc[2].args).toEqual(c.st.rpc[0].args)                      // aceeași cheie, același conținut
    expect(s.getItem(cheieRegistruJurnal(1))).toBe(null)
  })

  it('refuz după căutarea cheii (conflict PT409) = dovedit nescris: intrarea iese, mesajul cere reîncărcarea', async () => {
    const s = mem()
    const c = clientFals({ rpc: () => ({ data: null, error: { code: 'PT409', hint: 'conflict', message: 'conflict' }, status: 409 }) })
    const u = await monteaza(<IncarcareJurnal proiectId={1} client={c.client} surse={SURSE} storage={s} uuid={() => CHEIE} />)
    await u.alegeFisier(u.camp('fișierul jurnalului'), fisierJurnal())
    await u.pana(() => u.d.querySelector('[data-previzualizare-jurnal]'))
    await u.apasa(u.buton('Confirm jurnalul'))
    await u.pana(() => u.d.querySelector('[data-jurnal-refuz="conflict"]'))
    expect(u.text()).toMatch(/altcineva a confirmat o altă versiune/)
    expect(s.getItem(cheieRegistruJurnal(1))).toBe(null)
  })

  it('după reîncărcarea paginii: intrarea rămasă blochează ALT fișier; același fișier refolosește aceeași cheie', async () => {
    const s = mem()
    const f = fisierJurnal()
    const { sha256Hex } = await import('./incarcareLogica.js')
    const amprenta = await sha256Hex(await f.arrayBuffer())
    s.setItem(cheieRegistruJurnal(1), JSON.stringify({ cheie: CHEIE, amprenta, fisier: 'jurnal.xlsx', la: '2026-03-06T08:00:00Z' }))
    const c = clientFals({ rpc: () => ({ data: { deja: true, id: 9 }, error: null }) })
    const u = await monteaza(<IncarcareJurnal proiectId={1} client={c.client} surse={SURSE} storage={s} uuid={() => 'alta-cheie-nu-trebuie-folosita'} />)
    expect(u.d.querySelector('[data-intentie-nelamurita]')).not.toBe(null)
    await u.alegeFisier(u.camp('fișierul jurnalului'), fisierJurnal('alt.xlsx', [...RANDURI, { b: 'QC03', c: 'ALT', d: 'M', e: 1, h: 1, zile: { [Z[3]]: 1 } }]))
    await u.pana(() => u.d.querySelector('[data-previzualizare-jurnal]'))
    expect(u.buton('Confirm jurnalul').disabled).toBe(true)
    await u.alegeFisier(u.camp('fișierul jurnalului'), f)
    await u.pana(() => !u.buton('Confirm jurnalul').disabled)
    await u.apasa(u.buton('Confirm jurnalul'))
    await u.pana(() => u.d.querySelector('[data-jurnal-confirmat]'))
    expect(c.st.rpc[0].args.p_cheie).toBe(CHEIE)
    expect(s.getItem(cheieRegistruJurnal(1))).toBe(null)
  })

  it('oferta Doclib: două devize pe același obiect = UN apel; necunoscut = oprire; „Continuă” retrimite identic', async () => {
    const s = mem()
    let laTrimitere = null
    const raspunsuri = [new Error('Failed to fetch'), { data: { deja: true, lot_id: 3 }, error: null }]
    const c = clientFals({ rpc: () => { laTrimitere = [...s.m.values()]; const r = raspunsuri.shift(); if (r instanceof Error) throw r; return r } })
    const fs = fisiereOferta(), L = await amprentaLotului(fs)
    const u = await monteaza(<IncarcareOfertaDoclib proiectId={1} client={c.client} surse={{ ...SURSE, oferta: [], devize: [] }} storage={s} />)
    await alegeOferta(u, fs)
    expect(u.d.querySelector('[data-devize]').textContent).toBe('2')
    expect(u.d.querySelector('[data-obiect="0003"]')).not.toBe(null)
    expect(c.st.rpc).toEqual([])
    await u.pana(() => !u.buton('Confirm oferta').disabled)        // amprenta lotului calculată
    await u.apasa(u.buton('Confirm oferta'))
    await u.pana(() => u.d.querySelector('[data-stare-obiect="necunoscut"]'))
    expect(c.st.rpc).toHaveLength(1)
    const a0 = c.st.rpc[0].args
    expect(Object.keys(a0).sort()).toEqual(['p_amprenta', 'p_devize', 'p_inlocuieste', 'p_linii', 'p_motiv', 'p_proiect'])
    expect([a0.p_amprenta, a0.p_devize.length, a0.p_inlocuieste, a0.p_motiv]).toEqual([L, 2, false, null])
    // registrul intenției scris ÎNAINTE de RPC, pe amprenta lotului; rămâne la rezultat necunoscut
    expect(laTrimitere.map(v => JSON.parse(v)).map(v => [v.obiect_k, v.amprenta, v.inlocuieste, v.motiv])).toEqual([['0003', L, false, null]])
    expect(s.m.size).toBe(1)
    await u.apasa(u.buton('Continuă'))
    await u.pana(() => u.d.querySelector('[data-oferta-confirmata]'))
    expect(c.st.rpc[1].args).toEqual(a0)
    expect(s.m.size).toBe(0)                                       // rezultat dovedit → intrarea iese
  })

  // pct. 2: după reîncărcarea paginii, registrul se reconciliază cu SERVERUL (loturile din surse), nu cu markerul local
  it('după reîncărcare: lotul intrat pe server = „era deja scris”, fără retrimitere; intenție fără lot = necunoscut, retrimisă IDENTIC (opțiunile din registru)', async () => {
    const fs = fisiereOferta(), L = await amprentaLotului(fs)
    const s = mem()
    s.setItem(`gazpet.rd.oferta.intentie.1.${L}`, JSON.stringify({ obiect_k: '0003', obiect_cod: '0003', amprenta: L, inlocuieste: false, motiv: null, la: '2026-03-06T08:00:00Z' }))
    const c = clientFals({ rpc: () => ({ data: { deja: false, lot_id: 4 }, error: null }) })
    const u = await monteaza(<IncarcareOfertaDoclib proiectId={1} client={c.client} surse={{ ...SURSE, oferta: [], devize: [], loturi: [{ id: 3, amprenta: L, activ: true, obiect_k: '0003||' }] }} storage={s} />)
    await alegeOferta(u, fs)
    await u.pana(() => u.d.querySelector('[data-oferta-confirmata]'))
    expect(u.d.querySelector('[data-stare-obiect="deja"]').textContent).toMatch(/verificat pe server/)
    expect(c.st.rpc).toEqual([])
    expect(s.m.size).toBe(0)                                       // intrarea găsită pe server iese
    curataTot()
    // aceeași intenție (trimisă atunci cu „înlocuiește”), dar serverul NU are lotul: rezultat necunoscut → „Continuă” retrimite cu opțiunile de atunci
    const s2 = mem()
    s2.setItem(`gazpet.rd.oferta.intentie.1.${L}`, JSON.stringify({ obiect_k: '0003', obiect_cod: '0003', amprenta: L, inlocuieste: true, motiv: null, la: '2026-03-06T08:00:00Z' }))
    const c2 = clientFals({ rpc: () => ({ data: { deja: false, lot_id: 4 }, error: null }) })
    const v = await monteaza(<IncarcareOfertaDoclib proiectId={1} client={c2.client} surse={{ ...SURSE, oferta: [], devize: [] }} storage={s2} />)
    await alegeOferta(v, fs)
    await v.pana(() => v.d.querySelector('[data-stare-obiect="necunoscut"]'))
    await v.pana(() => !v.buton('Continuă').disabled)
    await v.apasa(v.buton('Continuă'))
    await v.pana(() => v.d.querySelector('[data-oferta-confirmata]'))
    expect([c2.st.rpc.length, c2.st.rpc[0].args.p_amprenta, c2.st.rpc[0].args.p_inlocuieste]).toEqual([1, L, true])
    expect(s2.m.size).toBe(0)
  })

  it('cerere nelămurită a obiectului cu ALTE fișiere: blocat (spus pe ecran) până la renunțarea explicită, permisă doar când serverul nu o are', async () => {
    const fs = fisiereOferta(), X = 'e'.repeat(64)
    const s = mem()
    s.setItem(`gazpet.rd.oferta.intentie.1.${X}`, JSON.stringify({ obiect_k: '0003', obiect_cod: '0003', amprenta: X, inlocuieste: false, motiv: null, la: '2026-03-06T08:00:00Z' }))
    const c = clientFals({ rpc: () => ({ data: { deja: false, lot_id: 4 }, error: null }) })
    const u = await monteaza(<IncarcareOfertaDoclib proiectId={1} client={c.client} surse={{ ...SURSE, oferta: [], devize: [] }} storage={s} />)
    await alegeOferta(u, fs)
    await u.pana(() => u.d.querySelector('[data-oferta-nelamurite="1"]'))
    expect(u.buton('Confirm oferta').disabled).toBe(true)
    expect(u.text()).toMatch(/lămuriți întâi cererile anterioare ale obiectelor 0003/)
    await u.apasa(u.buton('Renunț la ea'))
    await u.pana(() => !u.buton('Confirm oferta').disabled)
    expect(s.m.size).toBe(0)
    expect(c.st.rpc).toEqual([])
  })

  it('secțiunea: timeout la ofertă + recitire picată = panoul rămâne montat, cu cererea și starea lui; recitirea ulterioară reconciliază cu serverul', async () => {
    const s = mem()
    vi.stubGlobal('localStorage', s)
    try {
      const fs = fisiereOferta(), L = await amprentaLotului(fs)
      const st = { schema: 'jurnal2', poate_confirma: true, jurnal_activ: null, versiuni: 0, oferta_loturi: 0 }
      let faza = 'inainte'
      const c = clientFals({ rpc: fn => {
        if (fn === 'fn_executie_jurnal_oferta_confirma') { faza = 'dupa'; throw new Error('Failed to fetch') }
        if (faza === 'dupa') throw new Error('Failed to fetch')       // și recitirea (stare + surse) pică
        if (fn === 'fn_executie_jurnal_stare') return { data: st, error: null }
        return { data: faza === 'server' ? { ...SURSE, oferta: [], devize: [], loturi: [{ id: 3, amprenta: L, activ: true, obiect_k: '0003||' }] } : { ...SURSE, oferta: [], devize: [] }, error: null }
      } })
      const u = await monteaza(<JurnalSantierSectiune proiectId={1} client={c.client} />)
      await u.pana(() => u.d.querySelector('[data-jurnal-sectiune]'))
      await u.apasa(u.buton('Încarcă oferta'))
      await u.pana(() => u.d.querySelector('[data-incarcare-oferta]'))
      await alegeOferta(u, fs)
      await u.pana(() => !u.buton('Confirm oferta').disabled)
      await u.apasa(u.buton('Confirm oferta'))
      await u.pana(() => u.d.querySelector('[data-eroare-recitire]'))
      expect(u.d.querySelector('[data-incarcare-oferta]')).not.toBe(null)     // panoul NU s-a demontat
      expect(u.d.querySelector('[data-stare-obiect="necunoscut"]')).not.toBe(null)
      expect(u.d.querySelector('[data-previzualizare-oferta]')).not.toBe(null)
      expect(s.m.size).toBe(1)
      // serverul avea de fapt lotul: recitirea reușită îl arată → „era deja scris”, fără retrimitere, intrarea iese
      faza = 'server'
      await u.apasa(u.butoane().find(b => b.textContent === 'Reîncearcă'))
      await u.pana(() => u.d.querySelector('[data-oferta-confirmata]'))
      expect(c.st.rpc.filter(x => x.fn === 'fn_executie_jurnal_oferta_confirma')).toHaveLength(1)
      expect(s.m.size).toBe(0)
    } finally { vi.unstubAllGlobals() }
  })

  it('comparația: nota „cheltuieli directe”, totalurile pe tronson, „cu indirecte + profit” doar cu factor cunoscut', async () => {
    const jur = { id: 4, fisier_nume: 'j.xlsx', complet: true, probleme: 0, prima_zi: Z[0], ultima_zi: Z[2], articole: [
      { cheie_jurnal: '3|ZZ0301|QA01X1[1]|1', rand: 25, grup: 1, obiect_text: '3 TRONSON', obiect_nr: 3, stadiu_text: 'ZZ0301 4.1.3/1', deviz_cod: 'ZZ0301', capitol: '4.1.3/1', pozitie: 1, cod: 'QA01X1', faza: 1, denumire: 'S', um: '100 MC.', cantitate_oferta: 12.5, nr_renuntare: null, ncs: null, revizuit: null, realizat_excel: null, context_incert: false, incert: [], necitite: {}, zile: [[Z[0], 1], [Z[1], 2]] },
      { cheie_jurnal: '3|ZZ0301|QB02X1|1', rand: 26, grup: 1, obiect_text: '3 TRONSON', obiect_nr: 3, stadiu_text: 'ZZ0301 4.1.3/1', deviz_cod: 'ZZ0301', capitol: '4.1.3/1', pozitie: 2, cod: 'QB02X1', faza: null, denumire: 'M', um: 'HM.', cantitate_oferta: 3, nr_renuntare: null, ncs: null, revizuit: null, realizat_excel: null, context_incert: false, incert: [], necitite: {}, zile: [[Z[2], 1.5]] },
    ] }
    const u = await monteaza(<ComparatieJurnal surse={{ ...SURSE, jurnal: jur }} codProiect="TEST" />)
    await u.scrie(u.camp('data comparației'), '2026-03-31')
    expect(u.d.querySelector('[data-nota-directe]').textContent).toMatch(/cheltuieli directe/)
    const tr = u.d.querySelector('[data-total-rand="0003"]')
    expect(tr).not.toBe(null)
    // lucrat 3 × 100 + 1,5 × 310 = 765 lei (nimic decontat) → de facturat 765; cu factorul 1,2 → 918
    expect(tr.textContent).toMatch(/765,00/)
    expect(u.d.querySelector('[data-cu-indirecte="0003"]').textContent).toBe('918,00')
    expect(u.d.querySelector('[data-modificari-nelegate]')).toBe(null)
    curataTot()
    // pct. 3: cheia ale cărei surse nu se pot separa = spus pe ecran, cu motivul (revizuitul necunoscut, nu dedus din diferența netă)
    const v = await monteaza(<ComparatieJurnal surse={{ ...SURSE, jurnal: jur, modificari: [{ cheie: '0003|ZZ0301|QB02X1', um: 'HM', nr: 0, ncs: 0, aa: 0, separat: false, motiv: 'lista_completa', nou: false, articol: null }] }} codProiect="TEST" />)
    await v.scrie(v.camp('data comparației'), '2026-03-31')
    expect(v.d.querySelector('[data-modificari-nelegate="1"]').textContent).toMatch(/0003\|ZZ0301\|QB02X1: nu se poate separa pe surse: un act adițional „listă completă”/)
  })
})
