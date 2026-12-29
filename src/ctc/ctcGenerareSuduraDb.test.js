// Teste pentru citirea datelor ERP pe tronson și atașarea ciornei (ctcGenerareSuduraDb.js), cu un client Supabase FALS (fără rețea).
// Scenariile: dreptul necunoscut ≠ „nu”; sursele opționale fără drept nu se citesc (și se spun „fara_drept”), cu eroare = „eroare” (nu gol);
// RPC-urile de listă se citesc pe pagini până la pagina goală; ciorna: CAS pe starea citită, fișierul nou scos la conflict / refuz cert,
// nimic șters la rezultat necunoscut, ciorna veche scoasă DOAR după rândul confirmat, documentul unui om nu se atinge.
import { describe, it, expect } from 'vitest'
import { dreptGenerare, citesteFotografie, citesteFotografieVt, ataseazaCiorna, esecCert } from './ctcGenerareSuduraDb.js'
import { caleCiorna, construiesteRanduriVt, randuriBuletinVt } from './ctcGenerareSudura.js'

function clientFals({ rpc = {}, tabele = {}, update = null, upload = null } = {}) {
  const jurnal = { rpc: [], citiri: [], update: [], upload: [], remove: [] }
  const from = (tabel) => {
    const f = []
    let lim = null, patch = null
    const q = {
      select: () => q, order: () => q,
      eq: (c, v) => { f.push([c, 'eq', v]); return q },
      gt: (c, v) => { f.push([c, 'gt', v]); return q },
      in: (c, v) => { f.push([c, 'in', v]); return q },
      is: (c, v) => { f.push([c, 'is', v]); return q },
      limit: (n) => { lim = n; return q },
      update: (p) => { patch = p; return q },
      then: (a, b) => {
        // forma reală a răspunsului supabase-js: { data, error, status } — status-ul HTTP e pe răspuns, NU în eroare
        if (patch) { jurnal.update.push({ tabel, patch, filtre: f }); return Promise.resolve(update ? update(patch, f) : { data: [{ id: 1, ...patch }], error: null, status: 200 }).then(a, b) }
        jurnal.citiri.push({ tabel, filtre: f })
        const potriveste = (r) => f.every(([c, op, v]) => (op === 'eq' ? r[c] === v : op === 'gt' ? r[c] > v : op === 'in' ? v.includes(r[c]) : r[c] === v))
        let d = (tabele[tabel] || []).filter(potriveste).sort((x, y) => x.id - y.id)
        if (lim != null) d = d.slice(0, lim)
        return Promise.resolve({ data: d, error: null }).then(a, b)
      },
    }
    return q
  }
  return {
    jurnal,
    from,
    rpc: async (nume, args) => { jurnal.rpc.push([nume, args]); const h = rpc[nume]; return h ? h(args) : { data: null, error: { message: 'necunoscut: ' + nume } } },
    storage: { from: () => ({
      upload: async (cale) => { jurnal.upload.push(cale); return upload ? upload(cale) : { data: { path: cale }, error: null } },
      remove: async (l) => { jurnal.remove.push(...l); return { data: l, error: null } },
    }) },
  }
}
const pagini = (randuri, cheie) => (args) => {
  const dupa = args.p_dupa
  const rest = randuri.filter(r => dupa == null || r[cheie] > dupa)
  return { data: rest.slice(0, args.p_limita), error: null }
}

describe('dreptGenerare', () => {
  const cu = (carte, proiect) => clientFals({ rpc: { fn_ctc_carte_drept: () => carte, fn_executie_proiect_permis: () => proiect } })
  const DA = { data: true, error: null }, NU = { data: false, error: null }, ERR = { data: null, error: { message: 'x' } }
  it('true doar cu scriere CTC pe carte ȘI acces la proiect; oricare „nu” = false; eroare / alt răspuns / proiect lipsă = null', async () => {
    expect(await dreptGenerare(cu(DA, DA), 2, 5)).toBe(true)
    expect(await dreptGenerare(cu(NU, DA), 2, 5)).toBe(false)
    expect(await dreptGenerare(cu(DA, NU), 2, 5)).toBe(false)   // editor CTC fără acces în Execuție: citirea sudurilor ar pica
    expect(await dreptGenerare(cu(ERR, NU), 2, 5)).toBe(false)
    expect(await dreptGenerare(cu(ERR, DA), 2, 5)).toBe(null)
    expect(await dreptGenerare(cu(DA, ERR), 2, 5)).toBe(null)
    expect(await dreptGenerare(cu({ data: 'da', error: null }, DA), 2, 5)).toBe(null)
    expect(await dreptGenerare(cu(DA, DA), 2, null)).toBe(null)
    const c = cu(DA, DA)
    await dreptGenerare(c, 2, 5)
    expect(c.jurnal.rpc).toEqual([['fn_ctc_carte_drept', { p_carte: 2, p_scriere: true }], ['fn_executie_proiect_permis', { p_proiect: 5, p_scriere: false }]])
  })
  it('esecCert: doar HTTP 4xx (fără 408); rețea, 5xx și status lipsă = necunoscut', () => {
    for (const s of [400, 403, 404, 409, 422]) expect(esecCert(s)).toBe(true)
    for (const s of [0, undefined, null, 408, 500, 503, 504]) expect(esecCert(s)).toBe(false)
  })
})

describe('citesteFotografie', () => {
  const CARTE = { id: 2, proiect_id: 5 }, TR = { id: 7, cod: 'T3', proiect_id: 5 }
  const suduri = Array.from({ length: 1203 }, (_, i) => ({ sudura_id: i + 1, tronson_id: 7, nr: i + 1, sufix: '', stare_sudura: 'aprobata' }))
  const baza = (o = {}) => ({
    fn_ctc_sudori_propune: pagini(suduri, 'sudura_id'),
    fn_ctc_sudori_verificare: () => ({ data: [], error: null }),
    fn_izo_citire: () => ({ data: false, error: null }),
    fn_sud_drept: () => ({ data: null, error: { message: 'Failed to fetch' } }),
    ...o,
  })
  it('sudurile pe pagini până la pagina goală (fără plafon tăcut); Izometria fără drept nu se citește; NDT cu eroare = „eroare”, nu gol', async () => {
    const c = clientFals({ rpc: baza() })
    const f = await citesteFotografie(c, { carte: CARTE, tronson: TR, acum: 1 })
    expect(f.suduri.length).toBe(1203)
    expect(c.jurnal.rpc.filter(([n]) => n === 'fn_ctc_sudori_propune').length).toBe(4)   // 500 + 500 + 203 + pagina goală
    expect(f.izo).toEqual({ stare: 'fara_drept' })
    expect(c.jurnal.citiri.some(x => x.tabel.startsWith('izo_') || x.tabel === 'executie_tevi' || x.tabel === 'magazie_bucati')).toBe(false)
    expect(f.ndt).toEqual({ stare: 'eroare', mesaj: 'Failed to fetch' })
    expect(c.jurnal.citiri.some(x => x.tabel.startsWith('sud_'))).toBe(false)
  })
  it('cu drept: Izometria și arhiva NDT (doar buletinele confirmate ale tronsonului); țevile negăsite se numără', async () => {
    const c = clientFals({
      rpc: baza({ fn_izo_citire: () => ({ data: true, error: null }), fn_sud_drept: () => ({ data: true, error: null }), fn_ctc_sudori_propune: pagini(suduri.slice(0, 2), 'sudura_id') }),
      tabele: {
        izo_dosar_suduri: [{ id: 1, sudura_id: 1, serie_teava: 'S1', teava_id: 61, remediere: 0 }, { id: 2, sudura_id: 2, serie_teava: 'S2', teava_id: 62, remediere: 0 }],
        executie_tevi: [{ id: 61, dimensiune: 'D1' }],
        sud_buletine: [{ id: 9, proiect_id: 5, tronson_id: 7, stare: 'confirmat', metoda: 'VT' }, { id: 10, proiect_id: 5, tronson_id: 7, stare: 'ciorna', metoda: 'PM' }],
        sud_buletin_randuri: [{ id: 1, buletin_id: 9 }, { id: 2, buletin_id: 10 }],
      },
    })
    const f = await citesteFotografie(c, { carte: CARTE, tronson: TR })
    expect(f.izo.stare).toBe('ok')
    expect(f.izo.negasite).toBe(1)
    expect(f.ndt.buletine.map(b => b.id)).toEqual([9])
    expect(f.ndt.randuri.map(r => r.id)).toEqual([1])
  })
  it('o sursă obligatorie care pică oprește citirea (nu document cu suduri lipsă)', async () => {
    const c = clientFals({ rpc: baza({ fn_ctc_sudori_propune: () => ({ data: null, error: { code: '42501', message: 'fără drept' } }) }) })
    await expect(citesteFotografie(c, { carte: CARTE, tronson: TR })).rejects.toMatchObject({ code: '42501' })
  })
  it('tronsonul altui proiect / cartea fără proiect = refuz înainte de orice citire', async () => {
    const c = clientFals({ rpc: baza() })
    await expect(citesteFotografie(c, { carte: CARTE, tronson: { id: 8, cod: 'T1', proiect_id: 6 } })).rejects.toThrow('nu e al proiectului')
    await expect(citesteFotografie(c, { carte: { id: 2, proiect_id: null }, tronson: TR })).rejects.toThrow('nu are proiect')
    expect(c.jurnal.rpc.length).toBe(0)
  })
  it('un răspuns cu sudura altui tronson = eroare (nu intră tăcut)', async () => {
    const c = clientFals({ rpc: baza({ fn_ctc_sudori_propune: pagini([{ sudura_id: 1, tronson_id: 8 }], 'sudura_id') }) })
    await expect(citesteFotografie(c, { carte: CARTE, tronson: TR })).rejects.toThrow('nu e pe tronsonul ales')
  })
})

describe('citesteFotografieVt (buletinul VT pe macheta CTC)', () => {
  const CARTE = { id: 2, proiect_id: 5 }, TR = { id: 7, cod: 'T3', proiect_id: 5 }
  const tabele = () => ({
    // două pachete: cel cu km mai mic e AL DOILEA ca id → ordinea de pe traseu e după km, apoi poziția în pachet (nu după id)
    executie_pachete_lansare: [{ id: 11, proiect_id: 5, tronson_id: 7, km_start_m: 500 }, { id: 12, proiect_id: 5, tronson_id: 7, km_start_m: 100 }, { id: 13, proiect_id: 5, tronson_id: 8, km_start_m: 0 }],
    executie_tevi: [
      { id: 1, pachet_id: 11, poz_in_pachet: 2, tip_rand: 'teava', sudura_cod: 'T3S4' },
      { id: 2, pachet_id: 11, poz_in_pachet: 1, tip_rand: 'teava', sudura_cod: 'T3S3' },
      { id: 3, pachet_id: 12, poz_in_pachet: 2, tip_rand: 'teava', sudura_cod: 'T3S2' },
      { id: 4, pachet_id: 12, poz_in_pachet: 1, tip_rand: 'teava', sudura_cod: 'T3S1' },
      { id: 5, pachet_id: 13, poz_in_pachet: 1, tip_rand: 'teava', sudura_cod: 'T1S1' },
    ],
    sud_buletine: [{ id: 9, proiect_id: 5, tronson_id: 7, stare: 'confirmat', metoda: 'VT' }, { id: 10, proiect_id: 5, tronson_id: 7, stare: 'ciorna', metoda: 'VT' }],
    sud_buletin_randuri: [{ id: 1, buletin_id: 9 }, { id: 2, buletin_id: 10 }],
    sud_suduri_eliminate: [{ id: 1, tronson_id: 7, cheie: 'T3S4', activ: true }, { id: 2, tronson_id: 7, cheie: 'T3S3', activ: false }],
  })
  const rpc = (o = {}) => ({ fn_ctc_sudori_propune: pagini([{ sudura_id: 1, tronson_id: 7, nr: 1, sufix: '', stare_sudura: 'anulata' }], 'sudura_id'),
    fn_sud_drept: () => ({ data: true, error: null }), ...o })
  it('pachetele tronsonului în ordinea de pe traseu; sudurile Izometriei; arhiva NDT confirmată + sudurile eliminate ACTIVE', async () => {
    const c = clientFals({ rpc: rpc(), tabele: tabele() })
    const f = await citesteFotografieVt(c, { carte: CARTE, tronson: TR, acum: 3 })
    expect(f.tevi.map(t => t.sudura_cod)).toEqual(['T3S1', 'T3S2', 'T3S3', 'T3S4'])
    expect(f.suduri.map(s => s.stare_sudura)).toEqual(['anulata'])
    expect(f.ndt.stare).toBe('ok')
    expect(f.ndt.buletine.map(b => b.id)).toEqual([9])
    expect(f.ndt.randuri.map(r => r.id)).toEqual([1])
    expect(f.ndt.eliminate.map(e => e.id)).toEqual([1])
    // de aici, logica: S1 anulată, S4 eliminată → rămân S2, S3 în ordinea de pe traseu
    expect(construiesteRanduriVt(f).randuri.map(r => r.cod)).toEqual(['T3S2', 'T3S3'])
  })
  it('sudura „respins” pe buletinul VT al ALTUI tronson nu primește „ADMIS”; alte metode / alt proiect / neconfirmate nu contează', async () => {
    const rand = (id, buletin_id, nr, o = {}) => ({ id, buletin_id, stare_cod: 'ok', tronson_nr: 3, nr, sufix: '', refacuta: false, remediere: 0, rezultat: 'respins', data_inspectie: '2026-01-02', ...o })
    const bul = (id, o = {}) => ({ id, proiect_id: 5, tronson_id: 8, stare: 'confirmat', metoda: 'VT', numar: `B${id}`, data_buletin: '2026-01-02', ...o })
    const t = { ...tabele(), sud_suduri_eliminate: [],
      sud_buletine: [bul(20), bul(21, { metoda: 'PM' }), bul(22, { proiect_id: 6 }), bul(23, { stare: 'ciorna' })],
      sud_buletin_randuri: [rand(1, 20, 2), rand(2, 20, 3, { tronson_nr: 1 }), rand(3, 21, 3), rand(4, 22, 3), rand(5, 23, 3)] }
    const f = await citesteFotografieVt(clientFals({ rpc: rpc(), tabele: t }), { carte: CARTE, tronson: TR })
    expect(f.ndt.buletine.map(b => b.id)).toEqual([20])
    const rez = randuriBuletinVt(construiesteRanduriVt(f), { admis: true, normativ: 'N' })
    // S1 e anulată în Izometrie; S2 e respinsă pe buletinul altui tronson
    expect(rez.randuri.map(r => [r.cod, r.rezultat])).toEqual([['T3S2', ''], ['T3S3', 'ADMIS'], ['T3S4', 'ADMIS']])
    expect(rez.respinse).toEqual(['T3S2'])
  })
  it('remedierile din dosarul Izometriei se citesc cu dreptul ei; fără drept = „fara_drept”, nu listă goală', async () => {
    const t = { ...tabele(), izo_dosar_suduri: [{ id: 1, sudura_id: 1, remediere: 1 }, { id: 2, sudura_id: 99, remediere: 1 }] }
    const f = await citesteFotografieVt(clientFals({ rpc: rpc({ fn_izo_citire: () => ({ data: true, error: null }) }), tabele: t }), { carte: CARTE, tronson: TR })
    expect(f.izo).toEqual({ stare: 'ok', dosar: [{ id: 1, sudura_id: 1, remediere: 1 }] })
    const g = await citesteFotografieVt(clientFals({ rpc: rpc({ fn_izo_citire: () => ({ data: false, error: null }) }), tabele: t }), { carte: CARTE, tronson: TR })
    expect(g.izo).toEqual({ stare: 'fara_drept' })
  })
  it('arhiva NDT fără drept = nu se citește nimic din sud_* (nici sudurile eliminate), starea „fara_drept”; cu eroare = „eroare”', async () => {
    const c = clientFals({ rpc: rpc({ fn_sud_drept: () => ({ data: false, error: null }) }), tabele: tabele() })
    const f = await citesteFotografieVt(c, { carte: CARTE, tronson: TR })
    expect(f.ndt).toEqual({ stare: 'fara_drept' })
    expect(c.jurnal.citiri.some(x => x.tabel.startsWith('sud_'))).toBe(false)
    const e = await citesteFotografieVt(clientFals({ rpc: rpc({ fn_sud_drept: () => ({ data: null, error: { message: 'Failed to fetch' } }) }), tabele: tabele() }), { carte: CARTE, tronson: TR })
    expect(e.ndt).toEqual({ stare: 'eroare', mesaj: 'Failed to fetch' })
  })
  it('sursele obligatorii care pică opresc citirea; tronsonul altui proiect = refuz înainte de orice citire', async () => {
    await expect(citesteFotografieVt(clientFals({ rpc: rpc({ fn_ctc_sudori_propune: () => ({ data: null, error: { code: '42501', message: 'fără drept' } }) }), tabele: tabele() }),
      { carte: CARTE, tronson: TR })).rejects.toMatchObject({ code: '42501' })
    const c = clientFals({ rpc: rpc(), tabele: tabele() })
    await expect(citesteFotografieVt(c, { carte: CARTE, tronson: { id: 8, cod: 'T1', proiect_id: 6 } })).rejects.toThrow('nu e al proiectului')
    expect(c.jurnal.rpc.length + c.jurnal.citiri.length).toBe(0)
  })
})

describe('ataseazaCiorna', () => {
  const blob = { size: 1234 }
  const gol = { id: 55, carte_id: 2, sursa: 'upload', fisier_bucket: 'ctc-documente', referinta_id: null, status: 'lipsa', fisier_path: null,
    denumire_document: 'Tabel de execuție a sudurilor', tronson: 'T3' }
  const veche = caleCiorna(2, 55, 'tabel_sudura', 'vechi')
  const cuCiorna = { ...gol, status: 'incarcat', fisier_path: veche }
  const arg = (doc) => ({ carteId: 2, doc, tip: 'tabel_sudura', tronsonCod: 'T3', blob, nrPagini: 3, profileId: 'u1', unic: 'nou', acum: new Date(Date.UTC(2026, 11, 7)) })

  it('poziție goală: încarcă, scrie rândul cu CAS (status lipsă + fără fișier), status „încărcat”, nu „verificat”', async () => {
    const c = clientFals()
    const r = await ataseazaCiorna(c, arg(gol))
    expect(c.jurnal.upload).toEqual(['carte-2/generat/55_tabel_sudura_nou.pdf'])
    const u = c.jurnal.update[0]
    expect(u.patch).toMatchObject({ status: 'incarcat', verificat_de: null, verificat_la: null, fisier_path: 'carte-2/generat/55_tabel_sudura_nou.pdf',
      fisier_nume: 'CIORNA_Tabel_executie_suduri_T3.pdf', nr_pagini: 3, sursa: 'upload', fisier_bucket: 'ctc-documente', uploadat_de: 'u1' })
    expect(u.filtre).toEqual(expect.arrayContaining([['id', 'eq', 55], ['carte_id', 'eq', 2], ['sursa', 'eq', 'upload'], ['status', 'eq', 'lipsa'], ['fisier_path', 'is', null],
      ['denumire_document', 'eq', 'Tabel de execuție a sudurilor'], ['tronson', 'eq', 'T3']]))
    expect(c.jurnal.remove).toEqual([])
    expect(r.inlocuit).toBe(false)
  })
  it('regenerarea: CAS pe calea ciornei citite; ciorna veche se scoate DOAR după rândul confirmat', async () => {
    const c = clientFals()
    const r = await ataseazaCiorna(c, arg(cuCiorna))
    expect(c.jurnal.update[0].filtre).toEqual(expect.arrayContaining([['status', 'eq', 'incarcat'], ['fisier_path', 'eq', veche]]))
    expect(c.jurnal.remove).toEqual([veche])
    expect(r.inlocuit).toBe(true)
  })
  it('conflict (0 rânduri: altă sesiune a schimbat poziția): fișierul NOU se scoate, ciorna veche rămâne', async () => {
    const c = clientFals({ update: () => ({ data: [], error: null, status: 200 }) })
    await expect(ataseazaCiorna(c, arg(cuCiorna))).rejects.toMatchObject({ conflict: true })
    expect(c.jurnal.remove).toEqual(['carte-2/generat/55_tabel_sudura_nou.pdf'])
  })
  it('refuz cert (HTTP 4xx pe răspuns, cu sau fără cod): fișierul nou se scoate', async () => {
    for (const r of [{ data: null, error: { code: '42501', message: 'rls' }, status: 403 }, { data: null, error: { message: 'fără cod' }, status: 403 },
      { data: null, error: { code: '23514', message: 'check' }, status: 400 }]) {
      const c = clientFals({ update: () => r })
      await expect(ataseazaCiorna(c, arg(cuCiorna))).rejects.toThrow('refuzată')
      expect(c.jurnal.remove).toEqual(['carte-2/generat/55_tabel_sudura_nou.pdf'])
    }
  })
  it('rezultat necunoscut (rețea, 5xx — inclusiv PGRST003 cu 504 —, 408, status lipsă, excepție): NIMIC șters', async () => {
    const cazuri = [() => ({ data: null, error: { message: 'Failed to fetch' }, status: 0 }), () => ({ data: null, error: { code: 'PGRST003', message: 'timeout' }, status: 504 }),
      () => ({ data: null, error: { message: 'gateway' }, status: 503 }), () => ({ data: null, error: { message: 'x' }, status: 408 }),
      () => ({ data: null, error: { code: '42501', message: 'fără status' } }), () => { throw new Error('rețea') }]
    for (const u of cazuri) {
      const c = clientFals({ update: u })
      await expect(ataseazaCiorna(c, arg(cuCiorna))).rejects.toMatchObject({ necunoscut: true })
      expect(c.jurnal.remove).toEqual([])
    }
  })
  it('fereastra închisă / altă cerere după încărcare: fișierul nou se scoate, rândul NU se scrie', async () => {
    let valid = true
    const c = clientFals({ upload: (cale) => { valid = false; return { data: { path: cale }, error: null } } })
    await expect(ataseazaCiorna(c, { ...arg(cuCiorna), esteValid: () => valid })).rejects.toMatchObject({ abandonat: true })
    expect(c.jurnal.update).toEqual([])
    expect(c.jurnal.remove).toEqual(['carte-2/generat/55_tabel_sudura_nou.pdf'])
    const c2 = clientFals()
    await expect(ataseazaCiorna(c2, { ...arg(gol), esteValid: () => false })).rejects.toMatchObject({ abandonat: true })
    expect(c2.jurnal.upload).toEqual([])
  })
  it('poziția redenumită / mutată pe alt tronson între timp (alt utilizator): CAS = 0 rânduri → conflict, fișierul nou scos, ciorna veche păstrată', async () => {
    // „serverul”: rândul curent are altă denumire / alt tronson decât cel citit; UPDATE-ul atinge rândul doar dacă TOATE filtrele se potrivesc
    for (const server of [{ ...cuCiorna, denumire_document: 'Buletin VT' }, { ...cuCiorna, tronson: 'T4' }]) {
      const c = clientFals({ update: (_p, f) => ({ data: f.every(([col, op, v]) => (op === 'is' ? server[col] === v : server[col] === v)) ? [{ id: 55 }] : [], error: null, status: 200 }) })
      await expect(ataseazaCiorna(c, arg(cuCiorna))).rejects.toMatchObject({ conflict: true })
      expect(c.jurnal.remove).toEqual(['carte-2/generat/55_tabel_sudura_nou.pdf'])
    }
  })
  it('tipul cerut diferă de tipul poziției: refuz înainte de orice încărcare', async () => {
    const c = clientFals()
    await expect(ataseazaCiorna(c, { ...arg(gol), tip: 'buletin_vt' })).rejects.toThrow('nu corespunde poziției')
    await expect(ataseazaCiorna(c, arg({ ...gol, denumire_document: 'Lista WPS' }))).rejects.toThrow('nu corespunde poziției')
    expect(c.jurnal.upload).toEqual([])
  })
  it('încărcarea picată: nimic scris pe poziție', async () => {
    const c = clientFals({ upload: () => ({ data: null, error: { message: 'quota' } }) })
    await expect(ataseazaCiorna(c, arg(gol))).rejects.toThrow('Încărcarea ciornei')
    expect(c.jurnal.update).toEqual([])
  })
  it('poziția cu documentul unui om / verificată: refuz înainte de orice încărcare', async () => {
    for (const d of [{ ...gol, status: 'incarcat', fisier_path: 'carte-2/55_1_scan.pdf' }, { ...cuCiorna, status: 'verificat' }]) {
      const c = clientFals()
      await expect(ataseazaCiorna(c, arg(d))).rejects.toThrow()
      expect(c.jurnal.upload).toEqual([])
      expect(c.jurnal.update).toEqual([])
    }
  })
})
