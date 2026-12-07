// Teste pentru încărcarea pe o poziție a cărții CTC (ctcIncarcare.js) și lipirea mai multor fișiere (ctcLipirePdf.js), cu un client Supabase FALS (fără rețea).
// Scenariile: rețeaua („Failed to fetch”) se reîncearcă o dată pe ACEEAȘI cale (fără dublarea fișierului), cu mesaj clar în română; refuzul serverului
// (fără drept) nu se reîncearcă și nu scrie poziția; înlocuirea scrie rândul cu CAS și scoate fișierul vechi DOAR după rândul confirmat; adăugarea pe alt
// tronson / probă merge pe poziția goală existentă sau creează poziția soră; mai multe fișiere = un singur document cu suma paginilor, numărat corect în borderou.
import { describe, it, expect, vi } from 'vitest'
import {
  felEroareStorage, urcaFisier, incarcaPePozitie, tintaAdaugare, unitatiSora, creeazaPozitieSora, verificaSelectie, mutaInLista, scoateDinLista,
  numeDocumentLipit, ceriAlegere, caleIncarcare, MESAJ_RETEA, MESAJ_FARA_DREPT, MAX_PAGINI_LIPITE,
  registruLocal, reconciliazaRegistru, incarcaDocument, EXPIRARE_INTRARE_MS, TAB_ID,
} from './ctcIncarcare.js'
import { lipesteFisiere } from './ctcLipirePdf.js'
import { calculeazaBorderou, numeProba } from './ctcUtil.js'

// erorile reale din storage-js: StorageUnknownError (fără status) la rețea, StorageApiError cu status HTTP + statusCode din corp
const RETEA = { name: 'StorageUnknownError', message: 'Failed to fetch' }
const api = (status, statusCode, message) => ({ name: 'StorageApiError', status, statusCode, message })

// `obiecte` = Storage-ul fals (cale → mărime): upload-ul reușit / „ajuns dar răspuns pierdut” îl scrie, remove îl scoate, info îl citește
function clientFals({ upload = [], info = null, update = null, insert = null, randuri = [], remove = null, inainteUpload = null, inainteInsert = null } = {}) {
  const jurnal = { upload: [], remove: [], update: [], insert: [], info: [], citiri: [] }
  const obiecte = new Map()
  let nUpload = 0
  const from = (tabel) => {
    const f = []
    let patch = null, rand = null
    const q = {
      eq: (c, v) => { f.push([c, 'eq', v]); return q },
      is: (c, v) => { f.push([c, 'is', v]); return q },
      update: (p) => { patch = p; return q },
      insert: (r) => { rand = r; return q },
      select: () => q,
      then: (a, b) => {
        let p
        if (patch) { jurnal.update.push({ tabel, patch, filtre: f }); p = update ? update(patch, f) : { data: [{ id: 7, ...patch }], error: null, status: 200 } }
        else if (rand) { jurnal.insert.push({ tabel, rand }); inainteInsert && inainteInsert(); p = insert ? insert(rand) : { data: [{ id: 99, ...rand }], error: null, status: 201 } }
        else { jurnal.citiri.push({ tabel, filtre: f }); p = { data: randuri.filter(r => f.every(([c, , v]) => r[c] === v)), error: null, status: 200 } }
        return Promise.resolve(p).then(a, b)
      },
    }
    return q
  }
  return {
    jurnal, from, obiecte,
    storage: { from: () => ({
      // `upload` = lista răspunsurilor, pe rând (ultimul se repetă); implicit succes. { ajuns: eroare } = fișierul a ajuns, răspunsul s-a pierdut
      upload: async (cale, blob, opt) => {
        jurnal.upload.push({ cale, marime: blob.size, opt })
        inainteUpload && inainteUpload()
        const r = upload.length ? upload[Math.min(nUpload++, upload.length - 1)] : null
        if (r instanceof Error) throw r
        if (r && r.ajuns) { obiecte.set(cale, blob.size); return { data: null, error: r.ajuns } }
        if (r) return { data: null, error: r }
        if (obiecte.has(cale)) return { data: null, error: api(400, '409', 'The resource already exists') }
        obiecte.set(cale, blob.size)
        return { data: { path: cale }, error: null }
      },
      remove: async (l) => { jurnal.remove.push(...l); if (remove) return remove(l); l.forEach(c => obiecte.delete(c)); return { data: l, error: null } },
      info: async (cale) => {
        jurnal.info.push(cale)
        if (info) return info(cale)
        return obiecte.has(cale) ? { data: { size: obiecte.get(cale) }, error: null } : { data: null, error: api(404, '404', 'not found') }
      },
    }) },
  }
}
// registrul local pe un Storage fals (aceeași interfață ca localStorage), ca registruLocal să fie testat cu tot cu chei / serializare
function storageFals({ stricat = false } = {}) {
  const m = new Map()
  return {
    m,
    get length() { return m.size },
    key: (i) => [...m.keys()][i] ?? null,
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => { if (stricat) throw new Error('QuotaExceededError'); m.set(k, String(v)) },
    removeItem: (k) => { m.delete(k) },
  }
}
const fara = async () => {}   // fără pauză între încercări în teste
// conținutul (pentru SHA-256) e separat de mărimea declarată: două fișiere pot avea același nume + mărime și alt conținut
const pdf = (nume = 'diagrama.pdf', size = 1000, continut = nume) => ({ name: nume, type: 'application/pdf', size, arrayBuffer: async () => new TextEncoder().encode(continut).buffer })
const DOC_GOL = { id: 7, carte_id: 2, status: 'lipsa', sursa: 'upload', fisier_bucket: 'ctc-documente', fisier_path: null, denumire_document: 'Diagramă înregistrator presiune / temperatură', tronson: null, ordine: 400, categorie: 'Probe presiune', obligatoriu: true }
const DOC_PLIN = { ...DOC_GOL, status: 'incarcat', fisier_path: 'carte-2/7_1_vechi_diagrama.pdf', fisier_nume: 'diagrama.pdf' }
const ACUM = new Date('2026-12-07T18:00:00Z')

describe('felEroareStorage', () => {
  it('rețea / 5xx / 408 = necunoscut; 4xx = refuz; „există deja” (corp 409 pe HTTP 400) = duplicat', () => {
    expect(felEroareStorage(RETEA)).toBe('necunoscut')
    expect(felEroareStorage(api(500, '500', 'internal'))).toBe('necunoscut')
    expect(felEroareStorage(api(408, '408', 'timeout'))).toBe('necunoscut')
    expect(felEroareStorage(api(403, '403', 'new row violates row-level security policy'))).toBe('refuz')
    expect(felEroareStorage(api(400, '409', 'The resource already exists'))).toBe('duplicat')
    expect(felEroareStorage(api(409, 'Duplicate', 'x'))).toBe('duplicat')
    expect(felEroareStorage(null)).toBe(null)
  })
})

describe('urcaFisier — o reîncercare automată la rețea, pe aceeași cale', () => {
  it('„Failed to fetch” apoi succes = 2 încercări pe ACEEAȘI cale, fără upsert', async () => {
    const sb = clientFals({ upload: [RETEA, null] })
    expect(await urcaFisier(sb, 'carte-2/x.pdf', pdf(), { asteapta: fara })).toEqual({ reincercat: true })
    expect(sb.jurnal.upload.map(u => u.cale)).toEqual(['carte-2/x.pdf', 'carte-2/x.pdf'])
    expect(sb.jurnal.upload.every(u => u.opt.upsert === false)).toBe(true)
  })
  it('rețea de două ori = mesaj clar în română, rezultat necunoscut, exact 2 încercări (nu mai multe)', async () => {
    const sb = clientFals({ upload: [RETEA] })
    const e = await urcaFisier(sb, 'c.pdf', pdf(), { asteapta: fara }).catch(x => x)
    expect(e.message).toBe(MESAJ_RETEA)
    expect(e.message).not.toMatch(/Failed to fetch|Upload:/)
    expect(e.fel).toBe('necunoscut')
    expect(sb.jurnal.upload).toHaveLength(2)
  })
  it('excepție aruncată de fetch (nu doar { error }) = tot rețea, se reîncearcă', async () => {
    const sb = clientFals({ upload: [new TypeError('Failed to fetch'), null] })
    expect((await urcaFisier(sb, 'c.pdf', pdf(), { asteapta: fara })).reincercat).toBe(true)
  })
  it('refuz fără drept (403) = NU se reîncearcă, mesajul spune că lipsește dreptul', async () => {
    const sb = clientFals({ upload: [api(403, '403', 'new row violates row-level security policy')] })
    const e = await urcaFisier(sb, 'c.pdf', pdf(), { asteapta: fara }).catch(x => x)
    expect(e.message).toBe(MESAJ_FARA_DREPT)
    expect(e.fel).toBe('refuz')
    expect(sb.jurnal.upload).toHaveLength(1)
  })
  it('rețea, apoi „există deja” cu aceeași mărime = prima încercare a ajuns (succes, un singur obiect)', async () => {
    const sb = clientFals({ upload: [RETEA, api(400, '409', 'The resource already exists')], info: () => ({ data: { size: 1000 }, error: null }) })
    expect(await urcaFisier(sb, 'c.pdf', pdf(), { asteapta: fara })).toEqual({ reincercat: true })
    expect(sb.jurnal.info).toEqual(['c.pdf'])
  })
  it('rețea, apoi „există deja” cu ALTĂ mărime / fără info = necunoscut (nu se scrie poziția)', async () => {
    for (const info of [() => ({ data: { size: 10 }, error: null }), () => ({ data: null, error: RETEA })]) {
      const sb = clientFals({ upload: [RETEA, api(400, '409', 'The resource already exists')], info })
      const e = await urcaFisier(sb, 'c.pdf', pdf(), { asteapta: fara }).catch(x => x)
      expect(e.fel).toBe('necunoscut')
    }
  })
  it('„există deja” din PRIMA încercare = refuz (calea nu e a noastră), fără reîncercare', async () => {
    const sb = clientFals({ upload: [api(400, '409', 'The resource already exists')] })
    const e = await urcaFisier(sb, 'c.pdf', pdf(), { asteapta: fara }).catch(x => x)
    expect(e.fel).toBe('refuz'); expect(sb.jurnal.upload).toHaveLength(1)
  })
})

describe('incarcaPePozitie — înlocuire cu CAS', () => {
  const opt = (doc, extra = {}) => ({ carteId: 2, doc, fisier: pdf('diagrama noua.pdf', 2048), nrPagini: 3, profileId: 'u1', unic: 'abc', acum: ACUM, asteapta: fara, registru: registruLocal(storageFals()), ...extra })
  it('poziție goală: o cale nouă unică, rândul scris cu CAS pe „fără fișier” + status, nimic șters', async () => {
    const sb = clientFals()
    const r = await incarcaPePozitie(sb, opt(DOC_GOL))
    const cale = caleIncarcare(2, 7, 'diagrama noua.pdf', ACUM.getTime(), 'abc')
    expect(sb.jurnal.upload.map(u => u.cale)).toEqual([cale])
    expect(sb.jurnal.update).toHaveLength(1)
    const { patch, filtre } = sb.jurnal.update[0]
    expect(patch).toMatchObject({ fisier_path: cale, fisier_nume: 'diagrama noua.pdf', nr_pagini: 3, status: 'incarcat', sursa: 'upload', fisier_bucket: 'ctc-documente', verificat_de: null })
    expect(filtre).toEqual(expect.arrayContaining([['id', 'eq', 7], ['carte_id', 'eq', 2], ['status', 'eq', 'lipsa'], ['fisier_path', 'is', null]]))
    expect(sb.jurnal.remove).toEqual([])
    expect(r.row.fisier_path).toBe(cale)
  })
  it('înlocuire: CAS pe fișierul vechi; fișierul vechi propriu se șterge DOAR după rândul confirmat', async () => {
    const sb = clientFals()
    await incarcaPePozitie(sb, opt(DOC_PLIN))
    expect(sb.jurnal.update[0].filtre).toEqual(expect.arrayContaining([['fisier_path', 'eq', DOC_PLIN.fisier_path], ['status', 'eq', 'incarcat']]))
    expect(sb.jurnal.remove).toEqual([DOC_PLIN.fisier_path])
  })
  it('înlocuirea unui document din arhiva comenzilor NU îl șterge (nu e al cărții)', async () => {
    const sb = clientFals()
    await incarcaPePozitie(sb, opt({ ...DOC_PLIN, sursa: 'arhiva_comenzi', fisier_bucket: 'comenzi-furnizor', fisier_path: 'cmd/9/factura.pdf' }))
    expect(sb.jurnal.update[0].filtre).toEqual(expect.arrayContaining([['fisier_bucket', 'eq', 'comenzi-furnizor'], ['fisier_path', 'eq', 'cmd/9/factura.pdf']]))
    expect(sb.jurnal.remove).toEqual([])
  })
  it('conflict (altă sesiune a schimbat poziția: 0 rânduri) = fișierul NOU se scoate, cel vechi rămâne', async () => {
    const sb = clientFals({ update: () => ({ data: [], error: null, status: 200 }) })
    const e = await incarcaPePozitie(sb, opt(DOC_PLIN)).catch(x => x)
    expect(e.conflict).toBe(true)
    expect(sb.jurnal.remove).toEqual([sb.jurnal.upload[0].cale])
  })
  it('rezultat necunoscut la salvarea rândului (rețea) = nu se șterge NIMIC (nici nou, nici vechi)', async () => {
    const sb = clientFals({ update: () => ({ data: null, error: { message: 'TypeError: Failed to fetch' }, status: 0 }) })
    const e = await incarcaPePozitie(sb, opt(DOC_PLIN)).catch(x => x)
    expect(e.necunoscut).toBe(true)
    expect(e.message).toMatch(/conexiunea s-a întrerupt/)
    expect(sb.jurnal.remove).toEqual([])
  })
  it('refuz fără drept la încărcare (403) = poziția NU se scrie, nimic șters', async () => {
    const sb = clientFals({ upload: [api(403, '403', 'new row violates row-level security policy')] })
    const e = await incarcaPePozitie(sb, opt(DOC_PLIN)).catch(x => x)
    expect(e.message).toBe(MESAJ_FARA_DREPT)
    expect(sb.jurnal.update).toEqual([]); expect(sb.jurnal.remove).toEqual([])
  })
  it('refuz fără drept la salvarea rândului (RLS: 0 rânduri / 403) = fișierul nou se scoate, cel vechi rămâne', async () => {
    const sb = clientFals({ update: () => ({ data: null, error: { code: '42501', message: 'permission denied for table ctc_documente_carte' }, status: 403 }) })
    const e = await incarcaPePozitie(sb, opt(DOC_PLIN)).catch(x => x)
    expect(e.refuz).toBe(true); expect(e.message).toBe(MESAJ_FARA_DREPT)
    expect(sb.jurnal.remove).toEqual([sb.jurnal.upload[0].cale])
  })
  it('„Failed to fetch” la încărcare, apoi succes = UN singur fișier pe poziție (aceeași cale), o singură scriere a rândului', async () => {
    const sb = clientFals({ upload: [RETEA, null] })
    const r = await incarcaPePozitie(sb, opt(DOC_GOL))
    expect(new Set(sb.jurnal.upload.map(u => u.cale)).size).toBe(1)
    expect(sb.jurnal.update).toHaveLength(1)
    expect(r.reincercat).toBe(true)
  })
  it('pagini nedetectate = gol (nu numărul fișierului vechi); N/A, fișier gol, peste 50 MB = refuz local, fără rețea', async () => {
    const sb = clientFals()
    await incarcaPePozitie(sb, opt({ ...DOC_PLIN, nr_pagini: 12 }, { nrPagini: null }))
    expect(sb.jurnal.update[0].patch.nr_pagini).toBe(null)
    const sb2 = clientFals()
    for (const o of [opt({ ...DOC_GOL, status: 'na' }), opt(DOC_GOL, { fisier: pdf('a.pdf', 0) }), opt(DOC_GOL, { fisier: pdf('a.pdf', 51 * 1048576) }), opt(DOC_GOL, { fisier: { name: 'a.docx', type: 'application/msword', size: 9 } })]) {
      await expect(incarcaPePozitie(sb2, o)).rejects.toThrow()
    }
    expect(sb2.jurnal.upload).toEqual([])
  })
})

describe('incarcaPePozitie — CAS pe denumire + tronson (ținta aleasă după ele)', () => {
  const opt = (doc) => ({ carteId: 2, doc, fisier: pdf('n.pdf', 50), nrPagini: 1, unic: 'k1', acum: ACUM, asteapta: fara, registru: registruLocal(storageFals()) })
  it('tronson NULL = filtru „is null”; tronson dat = egalitate; denumirea mereu', async () => {
    const sb = clientFals()
    await incarcaPePozitie(sb, opt(DOC_GOL))
    expect(sb.jurnal.update[0].filtre).toEqual(expect.arrayContaining([['denumire_document', 'eq', DOC_GOL.denumire_document], ['tronson', 'is', null]]))
    const sb2 = clientFals()
    await incarcaPePozitie(sb2, opt({ ...DOC_GOL, tronson: 'FOD' }))
    expect(sb2.jurnal.update[0].filtre).toEqual(expect.arrayContaining([['tronson', 'eq', 'FOD']]))
  })
  it('poziția redenumită / mutată pe alt tronson între alegere și scriere (serverul nu mai potrivește: 0 rânduri) = conflict, fișierul nou scos', async () => {
    // serverul fals aplică filtrele pe rândul „curent”, schimbat de altă sesiune
    for (const curent of [{ ...DOC_GOL, denumire_document: 'Alt document' }, { ...DOC_GOL, tronson: 'FOD' }]) {
      const sb = clientFals({ update: (_p, f) => ({ data: f.every(([c, op, v]) => (op === 'is' ? curent[c] == null : curent[c] === v)) ? [curent] : [], error: null, status: 200 }) })
      const e = await incarcaPePozitie(sb, opt(DOC_GOL)).catch(x => x)
      expect(e.conflict).toBe(true)
      expect(sb.jurnal.remove).toEqual([sb.jurnal.upload[0].cale])
    }
  })
})

describe('registrul local: reluarea și curățenia fără legături rupte', () => {
  const fisier = pdf('diagrama.pdf', 2048, 'AAAA')
  const baza = (registru, extra = {}) => ({ carteId: 2, doc: DOC_GOL, fisier, nrPagini: 2, asteapta: fara, registru, acum: ACUM, ...extra })
  const randPe = (fisier_path) => [{ id: 7, carte_id: 2, fisier_path }]
  it('ambele răspunsuri pierdute (fișierul A AJUNS), apoi reluare cu ACELAȘI conținut = aceeași cale, un singur obiect, poziția scrisă o dată', async () => {
    const registru = registruLocal(storageFals())
    const sb = clientFals({ upload: [{ ajuns: RETEA }, RETEA, null], randuri: randPe(null) })
    const e = await incarcaPePozitie(sb, baza(registru, { unic: 'u1' })).catch(x => x)
    expect(e.necunoscut).toBe(true)
    expect(sb.jurnal.update).toEqual([])
    expect(registru.lista(2, 7)).toHaveLength(1)                       // intenția rămâne până la reconciliere
    const r = await incarcaPePozitie(sb, baza(registru, { unic: 'u2', fisier: pdf('diagrama.pdf', 2048, 'AAAA') }))
    expect(new Set(sb.jurnal.upload.map(u => u.cale)).size).toBe(1)    // nicio cale nouă
    expect(sb.obiecte.size).toBe(1)
    expect(sb.jurnal.update).toHaveLength(1)
    expect(r.row.fisier_path).toBe(sb.jurnal.upload[0].cale)
    expect(registru.lista(2, 7)).toEqual([])
  })
  it('același nume + aceeași mărime, ALT conținut = NU se reia calea veche (altfel s-ar atașa conținutul primei încercări)', async () => {
    const registru = registruLocal(storageFals())
    const sb = clientFals({ upload: [{ ajuns: RETEA }, RETEA, null], randuri: randPe(null) })
    await incarcaPePozitie(sb, baza(registru, { unic: 'u1' })).catch(() => {})
    const vechi = sb.jurnal.upload[0].cale
    const r = await incarcaPePozitie(sb, baza(registru, { unic: 'u2', fisier: pdf('diagrama.pdf', 2048, 'BBBB') }))
    expect(r.row.fisier_path).not.toBe(vechi)
    expect(sb.jurnal.update[0].patch.fisier_path).toBe(r.row.fisier_path)
    expect(sb.jurnal.remove).toEqual([])                               // poziția era goală: fără dovadă, obiectul vechi rămâne (orfan, nu legătură ruptă)
  })
  it('încărcare încă ACTIVĂ (răspuns întârziat): reconcilierea din alt tab / altă deschidere nu-i șterge fișierul, oricât ar trece', async () => {
    const registru = registruLocal(storageFals())
    let elibereaza
    const sb = clientFals({ randuri: randPe(DOC_PLIN.fisier_path), inainteUpload: () => {} })
    // uploadul primește fișierul, dar răspunsul vine abia după reconciliere
    const lent = { ...sb, storage: { from: () => ({ ...sb.storage.from(), upload: async (cale, blob, o) => { const r = await sb.storage.from().upload(cale, blob, o); await new Promise(res => { elibereaza = res }); return r } }) } }
    const p = incarcaPePozitie(lent, baza(registru, { doc: DOC_PLIN, unic: 'u1' }))
    await new Promise(r => setTimeout(r, 0))
    // altă deschidere a cărții (în acest tab: intrarea e în zbor) și un alt tab (registrul văzut fără „în zbor”) — după 30 de zile
    await reconciliazaRegistru(sb, { carteId: 2, registru, acum: ACUM.getTime() + 30 * 86400000 })
    expect(sb.jurnal.remove).toEqual([])
    elibereaza()
    const r = await p
    expect(sb.obiecte.has(r.row.fisier_path)).toBe(true)               // rândul confirmat are obiectul
  })
  it('două încărcări SIMULTANE în același tab pe aceeași poziție merg PE RÂND: a doua începe după prima și nu-i reia calea', async () => {
    const registru = registruLocal(storageFals())
    let elibereaza
    const sb = clientFals({ randuri: randPe(null) })
    const lent = { ...sb, storage: { from: () => ({ ...sb.storage.from(), upload: async (cale, blob, o) => { const r = await sb.storage.from().upload(cale, blob, o); if (!elibereaza) await new Promise(res => { elibereaza = res }); return r } }) } }
    // prima: încărcarea ei ajunge, răspunsul întârzie
    const p1 = incarcaPePozitie(lent, baza(registru, { unic: 'u1' }))
    await new Promise(r => setTimeout(r, 0))
    // a doua: altă fereastră a aceluiași tab, același fișier → așteaptă (nici măcar nu urcă)
    const sbFals2 = clientFals({ randuri: randPe(null), update: () => ({ data: [], error: null, status: 200 }) })
    sbFals2.obiecte = sb.obiecte
    const p2 = incarcaPePozitie({ ...sbFals2, storage: sb.storage }, baza(registru, { unic: 'u2', fisier: pdf('diagrama.pdf', 2048, 'AAAA') })).catch(x => x)
    await new Promise(r => setTimeout(r, 0))
    expect(sb.jurnal.upload).toHaveLength(1)
    elibereaza()
    const r1 = await p1
    const e2 = await p2
    expect(e2.conflict).toBe(true)
    expect(sb.jurnal.upload.map(u => u.cale)[1]).not.toBe(r1.row.fisier_path)
    expect(sb.obiecte.has(r1.row.fisier_path)).toBe(true)              // fișierul primei, atașat, n-a fost șters de a doua
  })
  it('runda 4: două RELUĂRI concurente ale aceleiași căi, cu citirea din BD întârziată după alegerea intrării → una singură o folosește, obiectul rândului există', async () => {
    const registru = registruLocal(storageFals())
    // 1) intrare reluabilă P (acest tab, rezultat necunoscut, același conținut / context)
    const sb0 = clientFals({ upload: [{ ajuns: RETEA }, RETEA, null] })
    await incarcaPePozitie(sb0, baza(registru, { doc: DOC_PLIN, unic: 'u1' })).catch(() => {})
    const P = sb0.jurnal.upload[0].cale
    // 2) încă o intrare pe poziție (alt tab, faza „rând”) — cere citirea rândului din BD
    registru.scrie(registru.cheie(2, 7, 'q'), { cale: 'carte-2/7_1_q_d.pdf', docId: 7, nume: 'd.pdf', marime: 1, sha: null, asteptat: DOC_PLIN.fisier_path, vechi: DOC_PLIN.fisier_path, faza: 'rand', la: ACUM.getTime(), tab: 'alt' })
    // serverul fals cu stare: rândul + CAS pe fisier_path; citirile așteaptă bariera
    const rand = { id: 7, carte_id: 2, fisier_path: DOC_PLIN.fisier_path }
    let deschide
    const bariera = new Promise(r => { deschide = r })
    const updateuri = []
    const sb = { ...sb0, from: () => {
      let patch = null
      const f = []
      const q = {
        select: () => q, update: (p) => { patch = p; return q },
        eq: (c, v) => { f.push([c, v]); return q }, is: (c) => { f.push([c, null]); return q },
        then: (a, b) => {
          if (patch) {
            const potriveste = f.every(([c, v]) => c !== 'fisier_path' || (rand.fisier_path ?? null) === v)
            updateuri.push({ cale: patch.fisier_path, ok: potriveste })
            if (potriveste) rand.fisier_path = patch.fisier_path
            return Promise.resolve({ data: potriveste ? [{ ...rand }] : [], error: null, status: 200 }).then(a, b)
          }
          return bariera.then(() => ({ data: [{ ...rand }], error: null, status: 200 })).then(a, b)
        },
      }
      return q
    } }
    const A = incarcaPePozitie(sb, baza(registru, { doc: DOC_PLIN, unic: 'uA', fisier: pdf('diagrama.pdf', 2048, 'AAAA') })).catch(x => x)
    const B = incarcaPePozitie(sb, baza(registru, { doc: DOC_PLIN, unic: 'uB', fisier: pdf('diagrama.pdf', 2048, 'AAAA') })).catch(x => x)
    await new Promise(r => setTimeout(r, 0))
    deschide()
    const [ra, rb] = await Promise.all([A, B])
    expect(ra.row?.fisier_path).toBe(P)                                // prima a reluat P
    expect(rb.conflict).toBe(true)                                     // a doua: cale nouă, CAS pe contextul vechi → conflict
    expect(updateuri.filter(u => u.cale === P)).toHaveLength(1)        // P folosită de UNA singură
    expect(rand.fisier_path).toBe(P)
    expect(sb0.obiecte.has(P)).toBe(true)                              // rândul confirmat are obiectul
  })
  it('runda 3 (două taburi): reluarea după ce poziția s-a schimbat NU refolosește calea → reconcilierea întârziată a celuilalt tab nu rupe legătura', async () => {
    // tabul B = altă instanță a modulului (alt TAB_ID, alt „în zbor”), pe același registru local
    vi.resetModules()
    const tabB = await import('./ctcIncarcare.js?tabB')
    const st = storageFals()
    const regA = registruLocal(st), regB = tabB.registruLocal(st)
    expect(tabB.TAB_ID).not.toBe(TAB_ID)                               // instanță separată = alt tab
    const B = 'carte-2/7_5_b_alt.pdf'
    // 1) tabul A: încărcare cu rezultat necunoscut (fișierul P ajunge, răspunsurile se pierd), poziția pe fișierul vechi propriu
    const sbA = clientFals({ upload: [{ ajuns: RETEA }, RETEA, null], randuri: randPe(DOC_PLIN.fisier_path) })
    await incarcaPePozitie(sbA, baza(regA, { doc: DOC_PLIN, unic: 'u1' })).catch(() => {})
    const P = sbA.jurnal.upload[0].cale
    // 2) poziția e înlocuită între timp (altă sesiune) cu B
    const rand = { id: 7, carte_id: 2, fisier_path: B }
    // 3) tabul B începe reconcilierea; citirea rândului întârzie
    let elibereazaCitirea
    const sbB = clientFals({ randuri: [] })
    sbB.obiecte = sbA.obiecte
    const sbBlent = { ...sbB, storage: sbA.storage, from: () => {
      const q = { select: () => q, eq: () => q, then: (a, b) => new Promise(res => { elibereazaCitirea = () => res({ data: [{ ...rand }], error: null, status: 200 }) }).then(a, b) }
      return q
    } }
    const recB = tabB.reconciliazaRegistru(sbBlent, { carteId: 2, registru: regB })
    await new Promise(r => setTimeout(r, 0))
    // 4) tabul A reia ACELAȘI conținut, cu ecranul recitit (poziția pe B); UPDATE-ul cu CAS pe B reușește
    const sbA2 = clientFals({ randuri: [rand], update: (patch) => { rand.fisier_path = patch.fisier_path; return { data: [{ ...rand }], error: null, status: 200 } } })
    sbA2.obiecte = sbA.obiecte
    const r = await incarcaPePozitie({ ...sbA2, storage: sbA.storage }, baza(regA, { doc: { ...DOC_PLIN, fisier_path: B, fisier_nume: 'alt.pdf' }, unic: 'u2' }))
    // 5) citirea întârziată a tabului B: vede rândul (acum pe calea nouă a lui A) — dovada lui B privește doar P, care nu mai e folosită
    elibereazaCitirea()
    await recB
    expect(r.row.fisier_path).not.toBe(P)                              // context CAS schimbat (A → B) = cale nouă
    expect(sbA.obiecte.has(r.row.fisier_path)).toBe(true)              // rândul confirmat are obiectul (nicio legătură ruptă)
    expect(sbA.jurnal.remove).toContain(P)                             // P (dovedit neatașabil: rândul ≠ fișierul vechi cerut de CAS) s-a scos
    vi.resetModules()
  })
  it('reluarea păstrează intrarea NESCHIMBATĂ (contextul CAS, fișierul vechi, momentul)', async () => {
    const st = storageFals(), registru = registruLocal(st)
    const sb = clientFals({ upload: [{ ajuns: RETEA }, RETEA, null], update: () => ({ data: null, error: { message: 'Failed to fetch' }, status: 0 }) })
    await incarcaPePozitie(sb, baza(registru, { doc: DOC_PLIN, unic: 'u1' })).catch(() => {})
    const [{ cheie, valoare: v1 }] = registru.lista(2, 7)
    await incarcaPePozitie(sb, baza(registru, { doc: DOC_PLIN, unic: 'u2', acum: new Date(ACUM.getTime() + 60000) })).catch(() => {})
    const l = registru.lista(2, 7)
    expect(l.map(x => x.cheie)).toEqual([cheie])
    expect(l[0].valoare).toEqual({ ...v1, faza: 'rand' })
    expect(sb.jurnal.update.map(u => u.filtre.find(f => f[0] === 'fisier_path'))).toEqual([['fisier_path', 'eq', DOC_PLIN.fisier_path]])
  })
  it('alt tab: intrarea în faza „rând” cu poziția încă pe fișierul vechi = fără dovadă, nimic șters; poziția goală = idem, chiar după expirare (doar intrarea se uită)', async () => {
    const st = storageFals(), registru = registruLocal(st)
    const altTab = (cheie, v) => registru.scrie(registru.cheie(2, 7, cheie), { docId: 7, nume: 'd.pdf', marime: 1, sha: null, la: ACUM.getTime(), tab: 'alt', ...v })
    altTab('a', { cale: 'carte-2/7_1_a_d.pdf', vechi: DOC_PLIN.fisier_path, faza: 'rand' })
    altTab('b', { cale: 'carte-2/7_1_b_d.pdf', vechi: null, faza: 'upload' })
    const sb = clientFals({ randuri: randPe(DOC_PLIN.fisier_path) })
    expect((await reconciliazaRegistru(sb, { carteId: 2, registru, acum: ACUM.getTime() + 86400000 })).ramase).toBe(2)
    expect(sb.jurnal.remove).toEqual([])
    const sbGol = clientFals({ randuri: randPe(null) })
    await reconciliazaRegistru(sbGol, { carteId: 2, registru, acum: ACUM.getTime() + EXPIRARE_INTRARE_MS + 1 })
    // „a”: rândul a plecat de pe fișierul vechi cerut de CAS (acum e gol) → dovadă, calea ei se scoate;
    // „b”: poziția era goală și e tot goală (gol poate reveni) → fără dovadă: obiectul rămâne, doar intrarea expirată se uită
    expect(sbGol.jurnal.remove).toEqual(['carte-2/7_1_a_d.pdf'])
    expect(registru.lista(2)).toEqual([])
  })
  it('dovada: rândul are ALT fișier decât cel vechi cerut de CAS → calea nouă nu mai poate fi atașată, se scoate; rândul cu calea nouă = atașat → se scoate DOAR cel vechi', async () => {
    const registru = registruLocal(storageFals())
    registru.scrie(registru.cheie(2, 7, 'a'), { cale: 'carte-2/7_1_a_d.pdf', docId: 7, nume: 'd.pdf', marime: 1, sha: null, vechi: DOC_PLIN.fisier_path, faza: 'rand', la: ACUM.getTime(), tab: 'alt' })
    registru.scrie(registru.cheie(2, 8, 'b'), { cale: 'carte-2/8_1_b_d.pdf', docId: 8, nume: 'd.pdf', marime: 1, sha: null, vechi: 'carte-2/8_0_v_d.pdf', faza: 'rand', la: ACUM.getTime(), tab: 'alt' })
    const sb = clientFals({ randuri: [{ id: 7, carte_id: 2, fisier_path: 'carte-2/7_9_z_altul.pdf' }, { id: 8, carte_id: 2, fisier_path: 'carte-2/8_1_b_d.pdf' }] })
    await reconciliazaRegistru(sb, { carteId: 2, registru, acum: ACUM.getTime() })
    expect(sb.jurnal.remove.sort()).toEqual(['carte-2/7_1_a_d.pdf', 'carte-2/8_0_v_d.pdf'])
    expect(registru.lista(2)).toEqual([])
  })
  it('poziție invizibilă / citire eșuată = fără dovadă (nu „ștearsă”), nimic scos', async () => {
    const registru = registruLocal(storageFals())
    registru.scrie(registru.cheie(2, 7, 'a'), { cale: 'carte-2/7_1_a_d.pdf', docId: 7, nume: 'd.pdf', marime: 1, sha: null, vechi: DOC_PLIN.fisier_path, faza: 'rand', la: ACUM.getTime(), tab: 'alt' })
    const sb = clientFals({ randuri: [] })
    expect((await reconciliazaRegistru(sb, { carteId: 2, registru })).ramase).toBe(1)
    expect(sb.jurnal.remove).toEqual([])
  })
  it('ștergerea fișierului vechi eșuează după rândul confirmat → avertisment + intrarea rămâne (faza „curățenie”), reluată la următoarea reconciliere', async () => {
    const registru = registruLocal(storageFals())
    const sb = clientFals({ remove: () => ({ data: null, error: RETEA }) })
    const r = await incarcaPePozitie(sb, baza(registru, { doc: DOC_PLIN, unic: 'u1' }))
    expect(r.avertisment).toMatch(/cel vechi n-a putut fi șters/)
    const l = registru.lista(2, 7)
    expect(l.map(x => x.valoare.faza)).toEqual(['curatenie'])
    const sbOk = clientFals()
    await reconciliazaRegistru(sbOk, { carteId: 2, registru })
    expect(sbOk.jurnal.remove).toEqual([DOC_PLIN.fisier_path])
    expect(registru.lista(2)).toEqual([])
  })
  it('conflict cert + scoaterea fișierului nou eșuează → faza „orfan” (dovedit neatașabil), scos la următoarea reconciliere', async () => {
    const registru = registruLocal(storageFals())
    const sb = clientFals({ update: () => ({ data: [], error: null, status: 200 }), remove: () => ({ data: null, error: RETEA }) })
    await incarcaPePozitie(sb, baza(registru, { doc: DOC_PLIN, unic: 'u1' })).catch(() => {})
    const nou = sb.jurnal.upload[0].cale
    expect(registru.lista(2, 7).map(x => x.valoare.faza)).toEqual(['orfan'])
    const sbOk = clientFals({ randuri: randPe(DOC_PLIN.fisier_path) })
    await reconciliazaRegistru(sbOk, { carteId: 2, registru })
    expect(sbOk.jurnal.remove).toEqual([nou])
    expect(registru.lista(2)).toEqual([])
  })
  it('intrare cu formă străină nu duce la ștergeri; refuz cert din prima = intrarea iese; registru nescriibil = nu se trimite nimic', async () => {
    const st = storageFals(), registru = registruLocal(st)
    st.setItem('ctc_incarcare:2:7:rau', JSON.stringify({ cale: 'carte-9/altceva.pdf', docId: 7, faza: 'orfan', la: 0 }))
    const sb = clientFals()
    expect((await reconciliazaRegistru(sb, { carteId: 2, registru })).ramase).toBe(1)
    expect(sb.jurnal.remove).toEqual([])
    const registru2 = registruLocal(storageFals())
    await incarcaPePozitie(clientFals({ upload: [api(403, '403', 'row-level security')] }), baza(registru2, { unic: 'u1' })).catch(() => {})
    expect(registru2.lista(2)).toEqual([])
    const sb3 = clientFals()
    const e = await incarcaPePozitie(sb3, baza(registruLocal(storageFals({ stricat: true })), { unic: 'u1' })).catch(x => x)
    expect(e.message).toMatch(/evidența încărcării/)
    expect(sb3.jurnal.upload).toEqual([])
  })
})

describe('fereastra / ecranul închise în timpul scrierilor (L24)', () => {
  const P2 = numeProba('etanșeitate')
  const carte = { id: 2, tronsoane: ['FOD', P2] }
  const comun = (sb, valid, extra = {}) => ({ carte, docs: [DOC_PLIN], doc: DOC_PLIN, fisier: pdf('n.pdf', 70), nrPagini: 1, profileId: 'u1', registru: registruLocal(storageFals()), esteValid: () => valid.v, ...extra })
  it('închisă în timpul creării poziției surori = nu se mai încarcă nimic', async () => {
    const valid = { v: true }
    const sb = clientFals({ inainteInsert: () => { valid.v = false } })
    const noi = []
    const e = await incarcaDocument(sb, comun(sb, valid, { mod: 'adauga', unitate: P2, onPozitieNoua: (r) => noi.push(r) })).catch(x => x)
    expect(e.abandonat).toBe(true)
    expect(e.message).toMatch(/s-a creat pe etanșeitate \(goală\)/)
    expect(sb.jurnal.insert).toHaveLength(1); expect(noi).toHaveLength(1)
    expect(sb.jurnal.upload).toEqual([])
  })
  it('închisă în timpul încărcării = fișierul nou se scoate, poziția nu se atinge, registrul curat', async () => {
    const valid = { v: true }
    const sb = clientFals({ inainteUpload: () => { valid.v = false } })
    const o = comun(sb, valid, { mod: 'inlocuieste' })
    const e = await incarcaDocument(sb, o).catch(x => x)
    expect(e.abandonat).toBe(true)
    expect(sb.jurnal.update).toEqual([])
    expect(sb.jurnal.remove).toEqual([sb.jurnal.upload[0].cale])
    expect(o.registru.lista(2)).toEqual([])
  })
  it('închisă înainte de orice = nimic scris; „adaug” pe poziția goală existentă = fără poziție nouă', async () => {
    const sb = clientFals()
    const e = await incarcaDocument(sb, comun(sb, { v: false }, { mod: 'adauga', unitate: P2 })).catch(x => x)
    expect(e.abandonat).toBe(true)
    expect(sb.jurnal.insert).toEqual([]); expect(sb.jurnal.upload).toEqual([])
    const goala = { ...DOC_GOL, id: 31, tronson: P2 }
    const sb2 = clientFals()
    const r = await incarcaDocument(sb2, comun(sb2, { v: true }, { mod: 'adauga', unitate: P2, docs: [DOC_PLIN, goala] }))
    expect(sb2.jurnal.insert).toEqual([])
    expect(sb2.jurnal.update[0].filtre).toEqual(expect.arrayContaining([['id', 'eq', 31], ['tronson', 'eq', P2], ['fisier_path', 'is', null]]))
    expect(r.tinta.id).toBe(31)
  })
  it('mod lipsă = refuz local', async () => {
    const sb = clientFals()
    await expect(incarcaDocument(sb, comun(sb, { v: true }, { mod: null }))).rejects.toThrow(/Alege ce faci/)
    expect(sb.jurnal.upload).toEqual([])
  })
})

describe('adăugare pe alt tronson / altă probă (poziția soră)', () => {
  const P1 = numeProba('rezistență întreg fir'), P2 = numeProba('etanșeitate')
  const carte = { id: 2, tronsoane: ['FOD', P1, P2] }
  it('unitățile propuse = ale cărții, fără cea a poziției', () => {
    expect(unitatiSora(carte, DOC_GOL)).toEqual(['FOD', P1, P2])
    expect(unitatiSora(carte, { ...DOC_GOL, tronson: P1 })).toEqual(['FOD', P2])
    expect(unitatiSora({ tronsoane: null }, DOC_GOL)).toEqual([])
  })
  it('există pe unitate o poziție GOALĂ cu aceeași denumire → se încarcă pe ea (fără poziție nouă)', () => {
    const goala = { ...DOC_GOL, id: 31, tronson: P1, ordine: 2400 }
    expect(tintaAdaugare([DOC_PLIN, goala], DOC_PLIN, P1)).toEqual({ tip: 'existenta', doc: goala })
  })
  it('poziția de pe unitate are deja fișier / e N/A / nu există → poziție nouă, imediat după ultima cu aceeași denumire (sau după cea de pornire)', () => {
    const plina = { ...DOC_PLIN, id: 31, tronson: P1, ordine: 2400 }
    expect(tintaAdaugare([DOC_PLIN, plina], DOC_PLIN, P1)).toEqual({ tip: 'noua', ordine: 2401 })
    expect(tintaAdaugare([DOC_PLIN, { ...DOC_GOL, id: 32, tronson: P1, status: 'na', ordine: 2400 }], DOC_PLIN, P1)).toEqual({ tip: 'noua', ordine: 2401 })
    expect(tintaAdaugare([DOC_PLIN], DOC_PLIN, P2)).toEqual({ tip: 'noua', ordine: 401 })
  })
  it('creeazaPozitieSora: aceeași denumire / categorie, unitatea aleasă, fără legătură cu template-ul', async () => {
    const sb = clientFals()
    const row = await creeazaPozitieSora(sb, { carteId: 2, carte, doc: DOC_PLIN, unitate: P2, ordine: 401 })
    expect(sb.jurnal.insert[0].rand).toEqual({ carte_id: 2, categorie: 'Probe presiune', denumire_document: DOC_PLIN.denumire_document, tronson: P2, obligatoriu: true, ordine: 401, status: 'lipsa' })
    expect(row.id).toBe(99)
  })
  it('unitate care nu e a cărții / aceeași unitate = refuz local, nimic scris', async () => {
    const sb = clientFals()
    await expect(creeazaPozitieSora(sb, { carteId: 2, carte, doc: DOC_PLIN, unitate: 'Inventat', ordine: 1 })).rejects.toThrow(/tronson/)
    await expect(creeazaPozitieSora(sb, { carteId: 2, carte, doc: { ...DOC_PLIN, tronson: P1 }, unitate: P1, ordine: 1 })).rejects.toThrow()
    expect(sb.jurnal.insert).toEqual([])
  })
  it('refuz fără drept la crearea poziției (RLS 403) = `refuz`, mesaj de drept; rețea = `necunoscut`', async () => {
    const sb = clientFals({ insert: () => ({ data: null, error: { code: '42501', message: 'new row violates row-level security policy for table "ctc_documente_carte"' }, status: 403 }) })
    const e = await creeazaPozitieSora(sb, { carteId: 2, carte, doc: DOC_PLIN, unitate: P2, ordine: 401 }).catch(x => x)
    expect(e.refuz).toBe(true); expect(e.message).toBe(MESAJ_FARA_DREPT)
    const sb2 = clientFals({ insert: () => ({ data: null, error: { message: 'TypeError: Failed to fetch' }, status: 0 }) })
    const e2 = await creeazaPozitieSora(sb2, { carteId: 2, carte, doc: DOC_PLIN, unitate: P2, ordine: 401 }).catch(x => x)
    expect(e2.necunoscut).toBe(true)
  })
  it('fereastra apare doar când omul are de ales: mai multe fișiere SAU poziția are deja fișier', () => {
    expect(ceriAlegere(DOC_GOL, [pdf()])).toBe(false)
    expect(ceriAlegere(DOC_GOL, [pdf(), pdf('b.pdf')])).toBe(true)
    expect(ceriAlegere(DOC_PLIN, [pdf()])).toBe(true)
  })
})

describe('lista de fișiere a unui document', () => {
  const a = pdf('a.pdf'), b = pdf('b.pdf'), c = { name: 'c.jpg', type: 'image/jpeg', size: 500 }
  it('ordine: ↑ ↓ ✕; în afara listei = neschimbată', () => {
    expect(mutaInLista([a, b, c], 2, -1)).toEqual([a, c, b])
    expect(mutaInLista([a, b, c], 0, 1)).toEqual([b, a, c])
    expect(mutaInLista([a, b], 0, -1)).toEqual([a, b])
    expect(scoateDinLista([a, b, c], 1)).toEqual([a, c])
  })
  it('verificare: tip, gol, număr, mărime', () => {
    expect(verificaSelectie([a, c])).toBe(null)
    expect(verificaSelectie([])).toMatch(/cel puțin/)
    expect(verificaSelectie([a, { name: 'x.docx', type: 'application/msword', size: 3 }])).toMatch(/x\.docx/)
    expect(verificaSelectie([a, pdf('gol.pdf', 0)])).toMatch(/gol\.pdf/)
    expect(verificaSelectie(Array.from({ length: 21 }, (_, i) => pdf(i + '.pdf')))).toMatch(/cel mult 20/)
    expect(verificaSelectie([pdf('mare.pdf', 51 * 1048576)])).toMatch(/50 MB/)
  })
  it('numele documentului lipit', () => {
    expect(numeDocumentLipit([pdf('Diagrama proba 1.pdf'), b])).toBe('Diagrama proba 1 (+1 fișier).pdf')
    expect(numeDocumentLipit([a, b, c])).toBe('a (+2 fișiere).pdf')
  })
})

// pdf.js / jsPDF falși: fiecare fișier are un număr de pagini cunoscut; pagina randată poartă „fișier#pagină” ca să verificăm ordinea
function depFalse({ pagini = {}, stricat = null, parola = null } = {}) {
  const jurnal = { randari: [], pagini: [], distruse: [], convertite: [] }
  const pdfFals = {
    addPage: (dim) => { jurnal.pagini.push(dim) },
    addImage: (jpeg) => { jurnal.randari.push(jpeg) },
    output: () => ({ size: jurnal.randari.length * 100 }),
  }
  return {
    jurnal,
    dep: {
      convertesteImagine: async (f) => { jurnal.convertite.push(f.name); return { name: f.name + '.pdf', type: 'application/pdf', size: f.size, _din: f.name } },
      deschide: async (f) => {
        const nume = f._din || f.name
        if (nume === stricat) throw new Error('Invalid PDF structure')
        if (nume === parola) { const e = new Error('No password given'); e.name = 'PasswordException'; throw e }
        return { nume, numPages: pagini[nume], destroy: () => jurnal.distruse.push(nume) }
      },
      randeaza: async (p, nr) => ({ jpeg: `${p.nume}#${nr}`, latime: 595, inaltime: 842 }),
      nouPdf: () => { jurnal.pagini.push('prima'); return pdfFals },
    },
  }
}

describe('lipesteFisiere — mai multe fișiere = un singur document', () => {
  it('paginile în ordinea fișierelor și a paginilor; numărul de pagini = suma EXACTĂ; imaginile convertite întâi', async () => {
    const { dep, jurnal } = depFalse({ pagini: { 'p1.pdf': 2, 'foto.jpg': 1, 'p2.pdf': 3 } })
    const r = await lipesteFisiere([pdf('p1.pdf'), { name: 'foto.jpg', type: 'image/jpeg', size: 10 }, pdf('p2.pdf')], dep)
    expect(r.pagini).toBe(6)
    expect(r.paginiPeFisier).toEqual([2, 1, 3])
    expect(jurnal.randari).toEqual(['p1.pdf#1', 'p1.pdf#2', 'foto.jpg#1', 'p2.pdf#1', 'p2.pdf#2', 'p2.pdf#3'])
    expect(jurnal.convertite).toEqual(['foto.jpg'])
    expect(jurnal.distruse.sort()).toEqual(['foto.jpg', 'p1.pdf', 'p2.pdf'])
  })
  it('un fișier stricat / cu parolă oprește TOT înainte de randare (nu un document cu bucăți lipsă)', async () => {
    const s = depFalse({ pagini: { 'a.pdf': 2, 'b.pdf': 1 }, stricat: 'b.pdf' })
    await expect(lipesteFisiere([pdf('a.pdf'), pdf('b.pdf')], s.dep)).rejects.toThrow(/„b\.pdf” nu se poate citi/)
    expect(s.jurnal.randari).toEqual([])
    expect(s.jurnal.distruse).toEqual(['a.pdf'])
    const p = depFalse({ pagini: { 'a.pdf': 2, 'b.pdf': 1 }, parola: 'b.pdf' })
    await expect(lipesteFisiere([pdf('a.pdf'), pdf('b.pdf')], p.dep)).rejects.toThrow(/parolă/)
  })
  it('peste plafonul de pagini = refuz înainte de randare', async () => {
    const { dep, jurnal } = depFalse({ pagini: { 'a.pdf': MAX_PAGINI_LIPITE, 'b.pdf': 1 } })
    await expect(lipesteFisiere([pdf('a.pdf'), pdf('b.pdf')], dep)).rejects.toThrow(/cel mult 300/)
    expect(jurnal.randari).toEqual([])
  })
  it('fereastra închisă la jumătate = oprire fără rezultat (abandonat)', async () => {
    const { dep } = depFalse({ pagini: { 'a.pdf': 2, 'b.pdf': 2 } })
    let n = 0
    const e = await lipesteFisiere([pdf('a.pdf'), pdf('b.pdf')], { ...dep, esteValid: () => n++ < 4 }).catch(x => x)
    expect(e.abandonat).toBe(true)
  })
})

describe('borderoul cu documente din mai multe fișiere', () => {
  it('documentul lipit (2 + 3 pagini) ocupă 5 pagini; poziția soră pe altă probă e numărată separat, imediat după', async () => {
    const { dep } = depFalse({ pagini: { 'diag-1.pdf': 2, 'diag-2.pdf': 3 } })
    const { pagini } = await lipesteFisiere([pdf('diag-1.pdf'), pdf('diag-2.pdf')], dep)
    const P2 = numeProba('etanșeitate')
    const docs = [
      { id: 1, ordine: 100, status: 'incarcat', fisier_path: 'a', nr_pagini: 4, denumire_document: 'PV recepție' },
      { id: 7, ordine: 400, status: 'incarcat', fisier_path: 'lipit', nr_pagini: pagini, denumire_document: 'Diagramă' },
      { id: 99, ordine: 401, status: 'incarcat', fisier_path: 'sora', nr_pagini: 1, denumire_document: 'Diagramă', tronson: P2 },
      { id: 8, ordine: 500, status: 'verificat', fisier_path: 'b', nr_pagini: 2, denumire_document: 'Buletin' },
    ]
    // borderoul ocupă pagina 1: PV 2–5, diagrama lipită 6–10 (5 pagini), sora 11, buletinul 12–13 (calculat de mână)
    const b = calculeazaBorderou(docs, 1)
    expect(b.randuri.map(r => [r.nr, r.doc.id, r.start, r.end])).toEqual([[1, 1, 2, 5], [2, 7, 6, 10], [3, 99, 11, 11], [4, 8, 12, 13]])
    expect(b.totalPagini).toBe(13)
    expect(b.faraPagini).toBe(0)
  })
})
