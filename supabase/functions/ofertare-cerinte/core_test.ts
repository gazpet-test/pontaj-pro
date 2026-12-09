import { deepStrictEqual as assertEquals } from 'node:assert/strict'
import { extrageCerinte, mapaPozitii, MODELE, modelCerut, verificaPasaj } from './core.ts'

const autentic = 'Ofertantul va prezenta personal autorizat pentru toate categoriile de lucrări cerute în documentația de atribuire.'
const document = `⟦PAGINA 2⟧\n${'Context fără citat. '.repeat(20)}\n⟦PAGINA 7⟧\n${autentic}`
function verifica(text: string, pasaj: string) {
  const { n, mapa } = mapaPozitii(text)
  return verificaPasaj(text, n, mapa, pasaj)
}

Deno.test('R15: început autentic + final inventat = parțial, neverificat, pagina păstrată', () => {
  const r = verifica(document, autentic + ' Sunt obligatorii exact nouă ingineri.')
  assertEquals(r.verificat, false)
  assertEquals(r.pasaj_partial, true)
  assertEquals(r.pagina, 7)
})

Deno.test('R15: pasaj integral normalizat = verificat, fără marcaj parțial', () => {
  const r = verifica(document, autentic.toUpperCase().replaceAll(' ', '\n  '))
  assertEquals(r.verificat, true)
  assertEquals(r.pasaj_partial, false)
  assertEquals(r.pagina, 7)
})

Deno.test('R15: finalul inventat după caracterul 300 nu dispare înainte de verificare', () => {
  const lung = autentic.repeat(4)
  const pasaj = lung + ' Final inventat.'
  const r = verifica(`⟦PAGINA 9⟧\n${lung}`, pasaj)
  assertEquals(r.verificat, false)
  assertEquals(r.pasaj_partial, true)
  assertEquals(r.pagina, 9)
  assertEquals(r.pasaj, pasaj)
})

Deno.test('R15: lipsă potrivire sau normalizare goală nu verifică și nu inventează pagina', () => {
  for (const pasaj of ['', 'inventat '.repeat(20), '„” '.repeat(20)]) {
    const r = verifica(document, pasaj)
    assertEquals([r.verificat, r.pasaj_partial, r.pagina], [false, false, null])
  }
})

// Calea reală extrageCerinte, cu transport și BD simulate; nicio rețea/scriere reală.
// Poarta pe loturi (fn_ofertare_document_eligibil) simulată: implicit eligibil; `eligibil` = motivul de neeligibilitate,
// `rpcEroare` = RPC-ul pică (fail-closed). `lot` = valoarea dată de model; `nume` = numele documentului.
// F08 r2: `stergereEroare` = ștergerea de la reset întoarce eroare; `apeluri.ordine` = ordinea scrierilor pe ofertare_cerinte.
type Opt = { stop?: string; brut?: string; pasaj?: string; nume?: string; lot?: unknown; eligibil?: string; rpcEroare?: boolean;
  corp?: Record<string, unknown>; stergereEroare?: boolean }
async function extrage(n: number, opt: Opt = {}) {
  const scrise: any[] = []
  const apeluri = { ai: 0, rpc: [] as unknown[], sterse: 0, ordine: [] as string[] }
  const db = { rpc(nume: string, args: Record<string, unknown>) {
    apeluri.rpc.push({ nume, args })
    if (opt.rpcEroare) return Promise.resolve({ data: null, error: { message: 'cădere' } })
    return Promise.resolve({ data: opt.eligibil ? { eligibil: false, motiv: opt.eligibil, licitatie_id: 1 }
      : { eligibil: true, motiv: 'comun', licitatie_id: 1 }, error: null })
  }, from(tabel: string) {
    const fisa = [{ id: 3, nume_original: 'Fisa de date.pdf', text_extras: 'Secțiunea II ' + document.repeat(3) }]
    const rezultat = { data: tabel === 'ofertare_licitatii' ? { id: 1, autoritate: 'Test', nr_anunt: 'Test' }
      : tabel === 'ofertare_documente_atribuire' ? (opt.corp && !opt.corp.doc_id ? fisa
        : { id: 2, tip: 'cs_volum', text_extras: document, nume_original: opt.nume ?? 'Test' }) : [], error: null }
    let stergere = false
    const q: any = {
      select: () => q, eq: () => q, order: () => q, limit: () => q, in: () => q, is: () => q,
      delete: () => { if (tabel === 'ofertare_cerinte') { apeluri.sterse++; apeluri.ordine.push('delete'); stergere = true } return q },
      single: () => Promise.resolve(rezultat),
      then: (resolve: any) => Promise.resolve(stergere && opt.stergereEroare ? { data: null, error: { message: 'cădere la ștergere' } } : rezultat).then(resolve),
      insert: (rows: any) => {
        if (tabel === 'ofertare_cerinte') { scrise.push(...rows); apeluri.ordine.push('insert') }
        return Promise.resolve({ error: null })
      },
    }
    return q
  } }
  const fetchVechi = globalThis.fetch
  globalThis.fetch = (() => { apeluri.ai++; return Promise.resolve(new Response(JSON.stringify({
    stop_reason: opt.stop || 'end_turn', usage: {}, content: [{ type: 'text', text: opt.brut ?? JSON.stringify({
      cerinte: Array.from({ length: n }, (_, i) => ({ text_cerinta: `Cerință ${i}`, pasaj: opt.pasaj ?? autentic, pagina: 2,
        ...('lot' in opt ? { lot: opt.lot } : {}) })),
    }) }],
  }))) }) as typeof fetch
  try {
    return { rezultat: await extrageCerinte(db, opt.corp ?? { licitatie_id: 1, doc_id: 2 }), scrise, apeluri }
  } finally { globalThis.fetch = fetchVechi }
}

// F08 (audit edge 09.12.2026): contractul s-a schimbat — trunchierea nu mai e „succes cu semnal”, ci REFUZ înaintea oricărei
// scrieri (L21). 149 = rezultat; 150 / 151 (nu se poate dovedi că lista e completă) = eroare, nimic scris.
for (const n of [149, 150, 151]) Deno.test(`R15/F08: ${n} cerințe — la plafon (150) refuz, nimic scris`, async () => {
  const { rezultat, scrise } = await extrage(n)
  if (n < 150) {
    assertEquals([rezultat.ok, rezultat.trunchiat, rezultat.cerinte, scrise.length], [true, false, n, n])
  } else {
    assertEquals(typeof rezultat.error, 'string')
    assertEquals([rezultat.ok, rezultat.trunchiat, scrise.length], [undefined, true, 0])
  }
})

Deno.test('F08: max_tokens cu JSON valid = refuz (trunchiat), nimic scris, nicio continuare', async () => {
  const { rezultat, scrise } = await extrage(3, { stop: 'max_tokens' })
  assertEquals(typeof rezultat.error, 'string')
  assertEquals([rezultat.trunchiat, scrise.length, rezultat.continua], [true, 0, undefined])
})

Deno.test('F08: JSON incomplet (fără recuperare din fragmente) = refuz, nimic scris', async () => {
  const { rezultat, scrise } = await extrage(0, { brut: '{"cerinte":[{"text_cerinta":"Cerință recuperată"},{"text_cerinta":' })
  assertEquals(typeof rezultat.error, 'string')
  assertEquals(scrise.length, 0)
})

Deno.test('F08: refuz / stop necunoscut / fără text / fără cheia „cerinte” = refuz, nimic scris', async () => {
  for (const opt of [{ stop: 'refusal' }, { stop: 'pause_turn' }, { stop: 'tool_use' }, { brut: '' }, { brut: '{"altceva":[]}' }] as Opt[]) {
    const { rezultat, scrise } = await extrage(2, opt)
    assertEquals(typeof rezultat.error, 'string', JSON.stringify(opt))
    assertEquals(scrise.length, 0, JSON.stringify(opt))
  }
})

Deno.test('F08: reset cu răspuns AI refuzat NU mai șterge extragerea veche; cu răspuns valid, ștergerea vine înaintea inserării', async () => {
  const refuz = await extrage(3, { stop: 'max_tokens', corp: { licitatie_id: 1, doc_id: 2, reset: true } })
  assertEquals([refuz.apeluri.sterse, refuz.scrise.length], [0, 0])
  const ok = await extrage(3, { corp: { licitatie_id: 1, doc_id: 2, reset: true } })
  assertEquals([ok.apeluri.sterse, ok.scrise.length], [1, 3])
  // r2 (jak F08 r1 P2): ORDINEA, nu doar numărul — ștergerea înaintea inserării
  assertEquals(ok.apeluri.ordine, ['delete', 'insert'])
})

// r2 (jak F08 r1 P1, L21): reset + set validat GOL (listă goală sau numai elemente invalide) = refuz ÎNAINTEA ștergerii
Deno.test('F08 r2: reset cu lista goală / numai elemente invalide → refuz, extragerea veche NU se șterge, fără continuare', async () => {
  for (const brut of ['{"cerinte":[]}', '{"cerinte":[{"text_cerinta":"   "},{"x":1},null,{"text_cerinta":7}]}']) {
    const r = await extrage(0, { brut, corp: { licitatie_id: 1, doc_id: 2, reset: true } })
    assertEquals(typeof r.rezultat.error, 'string', brut)
    assertEquals([r.rezultat.gol_la_reset, r.rezultat.continua, r.rezultat.ok], [true, undefined, undefined], brut)
    assertEquals([r.apeluri.sterse, r.scrise.length, r.apeluri.ordine.length], [0, 0, 0], brut)
  }
  // la fel pe fișa de date (secțiune), calea pe care workerul trimite reset
  const s = await extrage(0, { brut: '{"cerinte":[]}', corp: { licitatie_id: 1, sectiune: 'II', reset: true } })
  assertEquals([typeof s.rezultat.error, s.rezultat.gol_la_reset, s.apeluri.sterse], ['string', true, 0])
})

Deno.test('F08 r2: fără reset, o bucată validă goală rămâne rezultat (0 cerințe, nimic șters) — doar înlocuirea cere set nevid', async () => {
  const r = await extrage(0, { brut: '{"cerinte":[]}' })
  assertEquals([r.rezultat.ok, r.rezultat.cerinte, r.apeluri.sterse, r.scrise.length], [true, 0, 0, 0])
})

Deno.test('F08 r2: reset + ștergerea întoarce eroare → eroare, inserarea NU se mai face', async () => {
  const r = await extrage(3, { stergereEroare: true, corp: { licitatie_id: 1, doc_id: 2, reset: true } })
  assertEquals(typeof r.rezultat.error, 'string')
  assertEquals([r.apeluri.ordine, r.scrise.length, r.rezultat.continua], [['delete'], 0, undefined])
})

Deno.test('R15: răspuns trunchiat fără obiect complet nu devine succes gol', async () => {
  const { rezultat, scrise } = await extrage(0, { brut: '{"cerinte":[', stop: 'max_tokens' })
  assertEquals(typeof rezultat.error, 'string')
  assertEquals(rezultat.trunchiat, true)
  assertEquals(scrise.length, 0)
})

Deno.test('R15: INSERT păstrează neverificat + pagina găsită; rezultatul identifică pasajul parțial', async () => {
  const { rezultat, scrise } = await extrage(1, { pasaj: autentic + ' Final inventat.' })
  assertEquals(scrise[0].pasaj_verificat, false)
  assertEquals(scrise[0].sursa_pagina, 7)
  assertEquals('pasaj_partial' in scrise[0], false) // nu există această coloană
  assertEquals(rezultat.pasaje_verificate, 0)
  assertEquals(rezultat.pasaje_partiale, [{ index: 0, pagina: 7 }])
})

// ── loturi (20261024b) ──────────────────────────────────────────────────────────────────────────────
const lotCol = (r: any) => [r.lot, r.lot_domeniu, r.lot_nr, r.lot_sursa, r.lot_brut]

Deno.test('Loturi: „Lot 12” în numele documentului → [12] (nu 1), sursa nume_fisier când modelul nu spune nimic', async () => {
  const { scrise } = await extrage(1, { nume: 'Caiet de sarcini LOT 12.pdf' })
  assertEquals(lotCol(scrise[0]), ['12', 'lista', [12], 'nume_fisier', null])
})
Deno.test('Loturi: modelul dă „Lot 12” → [12] cu sursa model și lot_brut păstrat', async () => {
  const { scrise } = await extrage(1, { lot: 'Lot 12' })
  assertEquals(lotCol(scrise[0]), ['Lot 12', 'lista', [12], 'model', 'Lot 12'])
})
Deno.test('Loturi: conflict nume/model → câștigă modelul (text explicit), conflictul se numără', async () => {
  const { rezultat, scrise } = await extrage(2, { nume: 'CS Lot 12.pdf', lot: 'lotul 3' })
  assertEquals(lotCol(scrise[0]), ['lotul 3', 'lista', [3], 'model', 'lotul 3'])
  assertEquals(rezultat.lot_conflict_nume, 2)
})
Deno.test('Loturi: model neinterpretabil + lot în nume → lista din nume, lot_brut = textul modelului', async () => {
  const { scrise } = await extrage(1, { nume: 'CS_Lot2_vol1.pdf', lot: 'vezi anexa' })
  assertEquals(lotCol(scrise[0]), ['vezi anexa', 'lista', [2], 'nume_fisier', 'vezi anexa'])
})
Deno.test('Loturi: necunoscut ≠ toate — coloanele noi rămân necunoscut, coloana veche „toate” (compatibilitate UI)', async () => {
  const { rezultat, scrise } = await extrage(1, {})
  assertEquals(lotCol(scrise[0]), ['toate', 'necunoscut', null, 'model', null])
  assertEquals(rezultat.lot_necunoscut, 1)
  const gol = await extrage(1, { lot: '' })
  assertEquals(lotCol(gol.scrise[0]), ['toate', 'necunoscut', null, 'model', null])
  const toate = await extrage(1, { lot: 'toate' })                    // „toate” doar explicit
  assertEquals(lotCol(toate.scrise[0]), ['toate', 'toate', null, 'model', 'toate'])
  const numar = await extrage(1, { lot: 2 })                          // număr JSON, nu text: coloana veche ca înainte
  assertEquals(lotCol(numar.scrise[0]), ['toate', 'lista', [2], 'model', '2'])
})
Deno.test('Poarta loturi (corpus): document neeligibil → zero apeluri AI, zero scrieri, răspuns de business', async () => {
  const { rezultat, scrise, apeluri } = await extrage(3, { eligibil: 'in_afara_loturilor' })
  assertEquals([apeluri.ai, scrise.length], [0, 0])
  assertEquals([rezultat.ok, rezultat.blocat_lot, rezultat.motiv, rezultat.continua, 'error' in rezultat], [false, true, 'in_afara_loturilor', false, false])
  assertEquals(apeluri.rpc, [{ nume: 'fn_ofertare_document_eligibil', args: { p_document_id: 2 } }])
})
Deno.test('Poarta loturi: RPC căzut = neeligibil (fail-closed), zero AI', async () => {
  const { rezultat, apeluri } = await extrage(3, { rpcEroare: true })
  assertEquals([apeluri.ai, rezultat.blocat_lot, rezultat.motiv], [0, true, 'eroare_poarta'])
})
Deno.test('Poarta loturi (fișa de date): fără excepție în cod — fișa neeligibilă nu ajunge la AI', async () => {
  const blocat = await extrage(3, { eligibil: 'loturi_neinitializate', corp: { licitatie_id: 1, sectiune: 'II' } })
  assertEquals([blocat.apeluri.ai, blocat.scrise.length, blocat.rezultat.blocat_lot, blocat.rezultat.doc_id], [0, 0, true, 3])
  assertEquals(blocat.apeluri.rpc, [{ nume: 'fn_ofertare_document_eligibil', args: { p_document_id: 3 } }])
  const ok = await extrage(1, { corp: { licitatie_id: 1, sectiune: 'II' } })
  assertEquals([ok.apeluri.ai, ok.scrise.length, ok.scrise[0].lot_domeniu], [1, 1, 'necunoscut'])
})

Deno.test('model (17.10.2026): Sonnet 5.5 la 2/10 $; cererile vechi „claude-sonnet-5” merg pe 5.5, nu cad pe Opus; necunoscut → implicit', () => {
  assertEquals(MODELE['claude-sonnet-5-5'], { in: 2 / 1e6, out: 10 / 1e6 }); assertEquals(MODELE['claude-sonnet-5'], undefined)
  assertEquals(modelCerut('claude-sonnet-5', 'claude-opus-5'), 'claude-sonnet-5-5')
  assertEquals(modelCerut('claude-sonnet-5-5', 'claude-opus-5'), 'claude-sonnet-5-5')
  assertEquals(modelCerut('claude-opus-5', 'claude-opus-5'), 'claude-opus-5')
  assertEquals([modelCerut(undefined, 'claude-opus-5'), modelCerut('claude-fable-5-1', 'claude-opus-5'), modelCerut('constructor', 'claude-opus-5')], ['claude-opus-5', 'claude-opus-5', 'claude-opus-5'])
})
