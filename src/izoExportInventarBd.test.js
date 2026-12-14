// „Export INVENTAR după lansare” — citirea fotografiei + exportul (Excel, Storage, înregistrare), cu un client Supabase fals.
// Date inventate: proiect 1, tronson 5 = „T10”, pachetele 21 / 22.
import { describe, it, expect } from 'vitest'
import XLSX from 'xlsx-js-style'
import { citesteFotografieInventar, executaExportInventar, citesteIstoricInventar, recupereazaDocumentInventar, MIME_INVENTAR_STORAGE } from './izoExportInventarBd.js'
import { descarcaExportIstoric } from './izoExportIzoBd.js'
import { evalueazaExportInventar, TIP_DOCUMENT_INVENTAR, OBSERVATII_INVENTAR } from './lib/izoExportInventar.js'

const A = c => c.repeat(32)
const rand = (id, pachet_id, poz, sud, serie, km) => ({ id, pachet_id, poz_in_pachet: poz, tip_rand: 'teava', serie_unica: serie, sarja: 'SJ-' + serie,
  dimensiune: '610X7.1', lungime_m: 10, sudura_cod: sud, poz_km_m: km, lot: '1' })
const TRONSON = { id: 5, cod: 'T10', proiect_id: 1 }
const P1 = { id: 21, proiect_id: 1, tronson_id: 5, cod_document_full: 'DOC-A', revizie: 0, km_start_m: 0, status: 'lansat', updated_at: 'u1' }
const P2 = { id: 22, proiect_id: 1, tronson_id: 5, cod_document_full: 'DOC-B', revizie: 0, km_start_m: 40, status: 'aprobat', updated_at: 'u1' }

function tabeleBaza() {
  return {
    executie_pachete_lansare: [P1, P2, { ...P1, id: 99, tronson_id: 6, cod_document_full: 'ALT' }],
    executie_tevi: [rand(101, 21, 1, 'T10S1', 'E1', 10), rand(102, 21, 2, 'T10SA1', 'E2', 20), rand(103, 21, 3, 'T10S2', 'E3', 30),
      rand(201, 22, 1, 'T10S3', 'E4', 50), rand(202, 22, 2, 'T10S4', 'E5', 60)],
    sud_buletine: [{ id: 3, versiune: 1, tronson_id: 5, metoda: 'PM', numar: '12', data_buletin: '2026-11-20', stare: 'confirmat' },
      { id: 4, versiune: 1, tronson_id: 5, metoda: 'PM', numar: '13', data_buletin: '2026-11-21', stare: 'ciorna' }],
    sud_suduri_eliminate: [],
    sud_metode_proiect: [],
    sud_coordonate: [
      { id: 901, tronson_id: 5, proiect_id: 1, cheie: 'T10S1', x: 584100, y: 350000, z: 120, stare: 'activ' },
      { id: 902, tronson_id: 5, proiect_id: 1, cheie: 'T10S1#SA', x: 584110, y: 350000, z: 120, stare: 'activ' },
      { id: 903, tronson_id: 5, proiect_id: 1, cheie: 'T10S2', x: 584120, y: 350000, z: 120, stare: 'activ' },
      { id: 800, tronson_id: 5, proiect_id: 1, cheie: 'T10S2', x: 1, y: 1, z: 1, stare: 'inlocuit' },
    ],
    sud_clase_surse: [{ id: 7, versiune: 2, tronson_id: 5, proiect_id: 1, stare: 'confirmat' }],
    sud_clase_interval: [{ id: 1, sursa_id: 7, ordine: 1, km_de: 0, km_pana: 100, clasa: '2', anulat: false },
      { id: 2, sursa_id: 7, ordine: 2, km_de: 100, km_pana: 200, clasa: '3', anulat: true }],
    sud_exporturi: [],
    executie_pachete_documente: [],
  }
}

describe('export și istoric cumulativ', () => {
  async function cumulativ(opt = {}) {
    const sb = clientFals(opt)
    const date = await citesteFotografieInventar(sb, { proiectId: 1, tronsonId: 5, pachetId: 21, totTronsonul: true })
    const evaluare = evalueazaExportInventar({ pachet: P1, tronson: TRONSON, date, totTronsonul: true })
    return { sb, evaluare }
  }
  it('înregistrează tronsonul prin RPC propriu, cu deblocarea tuturor lipsurilor; fără document de pachet', async () => {
    const { sb, evaluare } = await cumulativ({ rpc: {
      fn_sud_export_tronson_deblocheaza: () => ({ data: 55, error: null }),
      fn_sud_export_tronson_inregistreaza: () => ({ data: 77, error: null }),
    } })
    const r = await executaExportInventar(sb, { pachet: P1, evaluare, incomplet: true, motiv: 'Date în lucru', uniq: 'tot' })
    expect(r).toMatchObject({ ok: true, exportId: 77, nume: 'Tronson_T10_INCOMPLET_Inventar.xlsx' })
    // Contractul cererii este verificat și prin funcțiile server reale în proba PGlite.
    expect(JSON.stringify(sb.jurnal.rpc)).toContain('fn_sud_export_tronson_inregistreaza')
    expect(JSON.stringify(sb.jurnal.rpc)).toContain('"p_tronson":5')
    expect(sb.jurnal.insert).toEqual([])
    expect(sb.jurnal.remove).toEqual([])
  })
  it('40001 cumulativ scoate doar fișierul refuzat; timeout păstrează fișierul', async () => {
    for (const error of [{ code: '40001', message: 'schimbat' }, { message: 'Failed to fetch' }]) {
      const { sb, evaluare } = await cumulativ({ rpc: {
        fn_sud_export_tronson_deblocheaza: () => ({ data: 55, error: null }),
        fn_sud_export_tronson_inregistreaza: () => ({ data: null, error }),
      } })
      const r = await executaExportInventar(sb, { pachet: P1, evaluare, incomplet: true, motiv: 'Date în lucru' })
      expect(r.ok).toBe(false)
      expect(sb.jurnal.remove).toHaveLength(error.code === '40001' ? 1 : 0)
    }
  })
  it('înregistrarea fără id nu produce descărcare sau ștergere (L18/L05)', async () => {
    const { sb, evaluare } = await cumulativ({ rpc: {
      fn_sud_export_tronson_deblocheaza: () => ({ data: 55, error: null }),
      fn_sud_export_tronson_inregistreaza: () => ({ data: null, error: null }),
    } })
    const r = await executaExportInventar(sb, { pachet: P1, evaluare, incomplet: true, motiv: 'Date în lucru' })
    expect(r.ok).toBe(false)
    expect(r.eroare).toContain('nu a întors un număr')
    expect(sb.jurnal.remove).toEqual([])
    expect(sb.jurnal.insert).toEqual([])
  })
  it('istoricul afișează ambele tipuri și parcurge toate paginile cumulative', async () => {
    const t = tabeleBaza()
    t.sud_exporturi = [
      { id: 1, tip: 'inventar', pachet_id: 21, fisier_path: '21/pachet.xlsx' },
      ...[2,3,4].map(id => ({ id, tip: 'inventar_tronson', tronson_id: 5, pachet_id: null, fisier_path: `21/tot${id}.xlsx`, creat_la: '2026-12-01' })),
      { id: 5, tip: 'inventar_tronson', tronson_id: 6, fisier_path: '99/alt.xlsx' },
    ]
    const r = await citesteIstoricInventar(clientFals({ tabele: t, maxRows: 1 }),21,5)
    expect(r.faraDocument.map(x => x.exportId)).toEqual([1])
    expect(r.data.map(x => x.fisier_nume).sort()).toEqual(['tot2.xlsx','tot3.xlsx','tot4.xlsx'])
    expect(r.data.every(x => x.observatii === 'Tot tronsonul')).toBe(true)
  })
})

// clientul fals: filtrele PostgREST folosite de cod, plafon max-rows (L23), jurnalul ordinii apelurilor
function clientFals({ tabele = tabeleBaza(), rpc = {}, maxRows = 1000, drept = { citire: true, scriere: true, export: true }, amprente = { 21: A('a'), 22: A('b') }, storage = {}, laSelect, laRpc } = {}) {
  const jurnal = { ordine: [], rpc: [], upload: [], remove: [], insert: [] }
  const filtru = (rows, f) => rows.filter(r => f.every(([op, c, v]) => {
    if (op === 'eq') return String(r[c]) === String(v)
    if (op === 'gt') return r[c] > v
    if (op === 'in') return v.map(String).includes(String(r[c]))
    if (op === 'like') return String(r[c] ?? '').startsWith(String(v).replace(/%$/, ''))
    return true
  }))
  const from = (t) => {
    const st = { f: [], ord: [], lim: null, single: null }
    const q = {
      select() { return q },
      eq(c, v) { st.f.push(['eq', c, v]); return q }, gt(c, v) { st.f.push(['gt', c, v]); return q },
      in(c, v) { st.f.push(['in', c, v]); return q }, like(c, v) { st.f.push(['like', c, v]); return q },
      order(c, o = {}) { st.ord.push([c, o.ascending !== false]); return q }, limit(n) { st.lim = n; return q },
      maybeSingle() { st.single = 'maybe'; return q },
      insert(row) {
        jurnal.insert.push({ t, row })
        const r = tabele[`${t}:insert`] || { data: null, error: null }
        if (!r.error) (tabele[t] = tabele[t] || []).push({ id: 1000 + jurnal.insert.length, uploadat_la: '2026-12-02T12:00:00Z', ...row })
        return Promise.resolve(r)
      },
      then(res, rej) {
        jurnal.ordine.push(`select:${t}`)
        if (laSelect) laSelect(t, tabele)
        if (tabele[`${t}:eroare`]) return Promise.resolve({ data: null, error: tabele[`${t}:eroare`] }).then(res, rej)
        let rows = filtru(tabele[t] || [], st.f)
        for (const [c, asc] of [...st.ord].reverse()) rows = [...rows].sort((a, b) => (a[c] === b[c] ? 0 : (a[c] > b[c]) === asc ? 1 : -1))
        rows = rows.slice(0, Math.min(st.lim ?? Infinity, maxRows))
        return Promise.resolve(st.single === 'maybe' ? { data: rows[0] ?? null, error: null } : { data: rows, error: null }).then(res, rej)
      },
    }
    return q
  }
  return {
    jurnal, from,
    rpc: async (n, a) => {
      jurnal.ordine.push(`rpc:${n}`)
      if (laRpc) laRpc(n, a, tabele, amprente)
      if (n === 'fn_sud_drept') return { data: drept[a.p_nivel], error: null }
      if (n === 'fn_sud_amprenta_pachet') return amprente[a.p_pachet] ? { data: amprente[a.p_pachet], error: null } : { data: null, error: { message: 'fara drept', code: '42501' } }
      jurnal.rpc.push([n, a])
      const h = rpc[n]
      return h ? h(a) : { data: null, error: { message: 'necunoscut' } }
    },
    storage: {
      from: (b) => ({
        upload: async (p, blob, o) => { jurnal.ordine.push('upload'); jurnal.upload.push({ b, p, o, marime: blob.size, tip: blob.type }); return storage.uploadEroare ? { error: { message: 'plin' } } : { data: { path: p }, error: null } },
        remove: async (l) => { jurnal.ordine.push('remove'); jurnal.remove.push({ b, l }); return { data: l, error: null } },
        createSignedUrl: async (p) => ({ data: { signedUrl: `https://fals/${b}/${p}` }, error: null }),
        list: async (dir, o) => {
          jurnal.ordine.push('list')
          if (storage.listEroare) return { data: null, error: { message: 'list' } }
          const toate = [...(storage.fisiere || []), ...jurnal.upload.map(u => u.p)].filter(p => p.startsWith(dir + '/'))
          return { data: toate.map(p => p.slice(dir.length + 1)).filter(n => n.includes(o?.search || '')).map(name => ({ name, metadata: { size: 1234 } })), error: null }
        },
      }),
    },
    auth: { getUser: async () => ({ data: { user: { id: 'u-mp' } } }) },
  }
}

const citeste = sb => citesteFotografieInventar(sb, { proiectId: 1, tronsonId: 5, pachetId: 21 })

describe('citesteFotografieInventar — o singură citire', () => {
  it('toate pachetele tronsonului cu rândurile lor, amprentele ÎNAINTEA rândurilor, doar pozițiile active, intervalele neanulate', async () => {
    const sb = clientFals()
    const d = await citeste(sb)
    expect(d.ok).toBe(true)
    expect(d.pachete.map(p => [p.id, p.tevi.length])).toEqual([[21, 3], [22, 2]])
    expect(d.amprente).toEqual({ 21: A('a'), 22: A('b') })
    expect(d.coordonate.map(c => c.id)).toEqual([901, 902, 903])
    expect(d.clase).toMatchObject({ sursa: { id: 7, versiune: 2 }, intervale: [expect.objectContaining({ clasa: '2' })] })
    expect(d.buletine.map(b => b.id)).toEqual([3])
    const o = sb.jurnal.ordine
    expect(o.lastIndexOf('rpc:fn_sud_amprenta_pachet')).toBeLessThan(o.indexOf('select:executie_tevi'))
    expect(o.filter(x => x === 'rpc:fn_sud_amprenta_pachet')).toHaveLength(2)
    expect(o.at(-1)).toBe('select:sud_exporturi')
  })
  it('plafonul de 1000 de rânduri: pozițiile se citesc pe pagini până la pagina goală (L23)', async () => {
    const t = tabeleBaza()
    t.sud_coordonate = Array.from({ length: 2500 }, (_, i) => ({ id: i + 1, tronson_id: 5, proiect_id: 1, cheie: `T10S${i + 1}`, x: 1, y: 2, z: 3, stare: 'activ' }))
    const d = await citeste(clientFals({ tabele: t }))
    expect(d.coordonate).toHaveLength(2500)
  })
  it('o sursă care dă eroare = ok:false (nu „gol”); fără drept de citire = ok:false', async () => {
    const t = tabeleBaza(); t['sud_coordonate:eroare'] = { message: 'timeout' }
    expect(await citeste(clientFals({ tabele: t }))).toMatchObject({ ok: false, eroare: 'timeout' })
    expect(await citeste(clientFals({ drept: { citire: false } }))).toMatchObject({ ok: false })
    expect(await citeste(clientFals({ drept: { citire: null } }))).toMatchObject({ ok: false, eroare: expect.stringContaining('nu s-a putut verifica') })
  })
  it('fără drept de export: datele se citesc, amprentele nu (exportul rămâne blocat)', async () => {
    const d = await citeste(clientFals({ drept: { citire: true, scriere: false, export: false } }))
    expect(d.ok).toBe(true)
    expect(d.amprente).toEqual({})
    expect(d.eroareAmprente).toBe('fără drept de export')
    expect(evalueazaExportInventar({ pachet: P1, tronson: TRONSON, date: d }).fotografie).toBeNull()
  })
  it('antetele folosite = citirea de DUPĂ amprente (Jakarinos #1251 r1 P1)', async () => {
    const sb = clientFals()
    await citeste(sb)
    const o = sb.jurnal.ordine
    expect(o.filter(x => x === 'select:executie_pachete_lansare')).toHaveLength(4)   // 2 citiri × (pagina + pagina goală)
    const dupa = o.slice(o.lastIndexOf('rpc:fn_sud_amprenta_pachet'))
    expect(dupa.filter(x => x === 'select:executie_pachete_lansare')).toHaveLength(2)
    expect(o.lastIndexOf('select:executie_pachete_lansare')).toBeGreaterThan(o.lastIndexOf('rpc:fn_sud_amprenta_pachet'))
    expect(o.lastIndexOf('select:executie_pachete_lansare')).toBeLessThan(o.indexOf('select:executie_tevi'))
  })
  it('km start / revizie / cod schimbate între listă și amprente: ok:false, surseSchimbate — nu antet vechi cu amprentă nouă (#1251 r1 P1)', async () => {
    for (const schimbare of [{ km_start_m: 45 }, { revizie: 1 }, { cod_document_full: 'DOC-A2' }]) {
      let facut = false
      // „serverul”: pachetul 21 se schimbă exact când se cere prima amprentă → amprenta e deja a stării noi
      const sb = clientFals({ laRpc: (n, a, tab, ampr) => {
        if (n !== 'fn_sud_amprenta_pachet' || facut) return
        facut = true
        tab.executie_pachete_lansare = tab.executie_pachete_lansare.map(p => (p.id === 21 ? { ...p, ...schimbare, updated_at: 'u2' } : p))
        ampr[21] = A('c')
      } })
      const d = await citeste(sb)
      expect(d).toMatchObject({ ok: false, surseSchimbate: true, eroare: expect.stringContaining('s-au schimbat') })
      expect(evalueazaExportInventar({ pachet: P1, tronson: TRONSON, date: d }).fotografie).toBeNull()
      expect(sb.jurnal.ordine).not.toContain('select:executie_tevi')
    }
  })
  it('pachet nou pe tronson apărut după listă (fără amprentă): ok:false, surseSchimbate', async () => {
    let facut = false
    const sb = clientFals({ laRpc: (n, a, tab) => {
      if (n !== 'fn_sud_amprenta_pachet' || facut) return
      facut = true
      tab.executie_pachete_lansare = [...tab.executie_pachete_lansare, { ...P2, id: 23, cod_document_full: 'DOC-C', km_start_m: 80 }]
    } })
    expect(await citeste(sb)).toMatchObject({ ok: false, surseSchimbate: true })
  })
  it('sursa claselor schimbată în timpul citirii = eroare (redeschide)', async () => {
    let n = 0
    const sb = clientFals({ laSelect: (t, tab) => { if (t === 'sud_clase_surse' && ++n === 2) tab.sud_clase_surse = [{ ...tab.sud_clase_surse[0], versiune: 3 }] } })
    expect(await citeste(sb)).toMatchObject({ ok: false, eroare: expect.stringContaining('clasele de locație s-au schimbat') })
  })
})

async function pregatit(over = {}) {
  const sb = clientFals(over)
  const d = await citeste(sb)
  const evaluare = evalueazaExportInventar({ pachet: P1, tronson: TRONSON, date: d, alegeri: over.alegeri })
  return { sb, evaluare }
}
const reg = (r = { data: 77, error: null }) => ({ fn_sud_export_inregistreaza: () => r, fn_sud_export_deblocheaza: () => ({ data: 55, error: null }) })

describe('executaExportInventar', () => {
  it('complet: Excel → Storage (octet-stream, fără suprascriere) → înregistrare tip inventar cu fotografia → istoric „altul”', async () => {
    const { sb, evaluare } = await pregatit({ rpc: reg() })
    const r = await executaExportInventar(sb, { pachet: P1, evaluare, incomplet: false, acum: new Date('2026-12-02T10:00:00Z'), uniq: 'k1' })
    expect(r).toMatchObject({ ok: true, nume: 'DOC-A_rev0_Inventar.xlsx', storagePath: '21/2026-12-02_k1_DOC-A_rev0_Inventar.xlsx', exportId: 77 })
    expect(sb.jurnal.upload).toEqual([expect.objectContaining({ b: 'executie-pachete-pdf', tip: MIME_INVENTAR_STORAGE, o: { contentType: MIME_INVENTAR_STORAGE, upsert: false } })])
    expect(sb.jurnal.rpc.map(x => x[0])).toEqual(['fn_sud_export_inregistreaza'])
    const a = sb.jurnal.rpc[0][1]
    expect(a).toMatchObject({ p_pachet: 21, p_tip: 'inventar', p_deblocare_id: null, p_fisier_path: r.storagePath })
    expect(a.p_fotografie).toBe(evaluare.fotografie)   // exact fotografia verificată
    expect(sb.jurnal.insert).toEqual([{ t: 'executie_pachete_documente', row: expect.objectContaining({
      pachet_id: 21, tip_document: TIP_DOCUMENT_INVENTAR, fisier_path: r.storagePath, fisier_nume: r.nume, uploadat_de: 'u-mp',
      observatii: `${OBSERVATII_INVENTAR}: 3 suduri` }) }])
    expect(sb.jurnal.remove).toEqual([])
    // fișierul se poate reciti: antetul modelului + cele 3 suduri, LOT și coordonatele ca numere
    const ws = XLSX.read(r.bytes).Sheets.Sheet1
    expect(['A1', 'B1', 'S1', 'S2', 'T2', 'U2'].map(c => ws[c]?.v)).toEqual(['LOT', 'Nr_Sudura', 'COORDONATE', 'X', 'Y', 'Z'])
    expect([3, 4, 5].map(i => [ws[`A${i}`].v, ws[`B${i}`].v, ws[`F${i}`].v, ws[`Q${i}`].v, ws[`S${i}`].v])).toEqual([
      [1, 'T10S1', '2', 'E2', 584100], [1, 'T10 SA1', '2', 'E3', 584110], [1, 'T10S2', '2', 'E4', 584120]])
  })
  it('40001 la înregistrare: fișierul urcat se scoate, „sursele s-au schimbat”, nimic în istoric', async () => {
    const { sb, evaluare } = await pregatit({ rpc: reg({ data: null, error: { code: '40001', message: 'sud: sursele s-au schimbat (coordonate)' } }) })
    const r = await executaExportInventar(sb, { pachet: P1, evaluare, incomplet: false, uniq: 'k2' })
    expect(r).toMatchObject({ ok: false, surseSchimbate: true })
    expect(sb.jurnal.remove).toEqual([{ b: 'executie-pachete-pdf', l: [sb.jurnal.upload[0].p] }])
    expect(sb.jurnal.insert).toEqual([])
  })
  it('eroare de rețea la înregistrare = necunoscut (L05): fișierul rămâne; exportul găsit în BD după cale = reușită', async () => {
    const t = tabeleBaza()
    const { sb, evaluare } = await pregatit({ tabele: t, rpc: { fn_sud_export_inregistreaza: (a) => { t.sud_exporturi.push({ id: 88, pachet_id: 21, tip: 'inventar', fisier_path: a.p_fisier_path }); return { data: null, error: { message: 'Failed to fetch' } } } } })
    const r = await executaExportInventar(sb, { pachet: P1, evaluare, incomplet: false, uniq: 'k3' })
    expect(r).toMatchObject({ ok: true, exportId: 88 })
    expect(sb.jurnal.remove).toEqual([])
  })
  it('eroare de rețea fără export în BD: nu șterge fișierul, cere verificarea istoricului', async () => {
    const { sb, evaluare } = await pregatit({ rpc: { fn_sud_export_inregistreaza: () => ({ data: null, error: { message: 'Failed to fetch' } }) } })
    const r = await executaExportInventar(sb, { pachet: P1, evaluare, incomplet: false })
    expect(r).toMatchObject({ ok: false, eroare: expect.stringContaining('Verifică istoricul') })
    expect(sb.jurnal.remove).toEqual([])
  })
  it('incomplet: deblocarea MP-ului pentru EXACT lipsurile din fotografie (cu alegerea de la graniță), înaintea încărcării; numele poartă INCOMPLET', async () => {
    const t = tabeleBaza()
    t.sud_coordonate = t.sud_coordonate.filter(c => c.id !== 903)                     // S2 fără coordonate
    t.sud_clase_interval = [{ id: 1, sursa_id: 7, ordine: 1, km_de: 0, km_pana: 20, clasa: '1', anulat: false }, { id: 3, sursa_id: 7, ordine: 2, km_de: 20, km_pana: 100, clasa: '2', anulat: false }]
    const { sb, evaluare } = await pregatit({ tabele: t, rpc: reg(), alegeri: { '10|1|#SA': '1' } })
    expect(evaluare.fotografie.lipsuri_blocante.map(x => [x.cod, x.alegere ?? null])).toEqual([['clasa_la_granita', '1'], ['fara_coordonate', null]])
    const r = await executaExportInventar(sb, { pachet: P1, evaluare, incomplet: true, motiv: '  coordonate S2 în lucru  ' })
    expect(r).toMatchObject({ ok: true, nume: 'DOC-A_rev0_INCOMPLET_Inventar.xlsx' })
    expect(sb.jurnal.rpc.map(x => x[0])).toEqual(['fn_sud_export_deblocheaza', 'fn_sud_export_inregistreaza'])
    expect(sb.jurnal.rpc[0][1]).toEqual({ p_pachet: 21, p_tip: 'inventar', p_motiv: 'coordonate S2 în lucru', p_lipsuri: evaluare.fotografie.lipsuri_blocante })
    expect(sb.jurnal.rpc[1][1]).toMatchObject({ p_deblocare_id: 55 })
    const o = sb.jurnal.ordine
    expect(o.indexOf('rpc:fn_sud_export_deblocheaza')).toBeLessThan(o.indexOf('upload'))
    // S2 rămâne afară; SA1 are clasa aleasă de om
    const ws = XLSX.read(r.bytes).Sheets.Sheet1
    expect([ws.B3.v, ws.F3.v, ws.B4.v, ws.F4.v, ws.B5]).toEqual(['T10S1', '1', 'T10 SA1', '1', undefined])
    expect(sb.jurnal.insert[0].row.observatii).toBe(`${OBSERVATII_INVENTAR} — cu deblocare MP: 2 suduri`)
  })
  it('doar granița aleasă (nicio lipsă nerezolvată): tot deblocare MP, dar fără „INCOMPLET” în nume', async () => {
    const t = tabeleBaza()
    t.sud_clase_interval = [{ id: 1, sursa_id: 7, ordine: 1, km_de: 0, km_pana: 20, clasa: '1', anulat: false }, { id: 3, sursa_id: 7, ordine: 2, km_de: 20, km_pana: 100, clasa: '2', anulat: false }]
    const { sb, evaluare } = await pregatit({ tabele: t, rpc: reg(), alegeri: { '10|1|#SA': '2' } })
    const r = await executaExportInventar(sb, { pachet: P1, evaluare, incomplet: true, motiv: 'granita confirmata' })
    expect(r).toMatchObject({ ok: true, nume: 'DOC-A_rev0_Inventar.xlsx' })
    expect(sb.jurnal.rpc[0][0]).toBe('fn_sud_export_deblocheaza')
  })
  it('refuzuri înaintea oricărei scrieri: blocaje, lipsuri fără deblocare, deblocare fără lipsuri, deblocare refuzată, upload eșuat', async () => {
    const t = tabeleBaza(); t.sud_coordonate = t.sud_coordonate.filter(c => c.id !== 903)
    const cuLipsa = await pregatit({ tabele: t, rpc: reg() })
    expect(await executaExportInventar(cuLipsa.sb, { pachet: P1, evaluare: cuLipsa.evaluare, incomplet: false })).toMatchObject({ ok: false, eroare: expect.stringContaining('deblocarea') })
    const curat = await pregatit({ rpc: reg() })
    expect(await executaExportInventar(curat.sb, { pachet: P1, evaluare: curat.evaluare, incomplet: true, motiv: 'motiv bun' })).toMatchObject({ ok: false, eroare: 'Nu există lipsuri de deblocat.' })
    const t2 = tabeleBaza(); t2.executie_tevi = t2.executie_tevi.map(r => (r.id === 103 ? { ...r, sudura_cod: 'TD5' } : r))
    const blocat = await pregatit({ tabele: t2, rpc: reg() })
    expect(await executaExportInventar(blocat.sb, { pachet: P1, evaluare: blocat.evaluare, incomplet: false })).toMatchObject({ ok: false, eroare: 'Exportul are blocaje fără deblocare.' })
    const refuz = await pregatit({ tabele: t, rpc: { fn_sud_export_deblocheaza: () => ({ data: null, error: { code: '42501', message: 'sud: doar managerul de proiect' } }) } })
    expect(await executaExportInventar(refuz.sb, { pachet: P1, evaluare: refuz.evaluare, incomplet: true, motiv: 'motiv bun' })).toMatchObject({ ok: false, eroare: expect.stringContaining('refuzată') })
    const plin = await pregatit({ rpc: reg(), storage: { uploadEroare: true } })
    expect(await executaExportInventar(plin.sb, { pachet: P1, evaluare: plin.evaluare, incomplet: false })).toMatchObject({ ok: false, eroare: expect.stringContaining('nu s-a înregistrat nimic') })
    for (const x of [cuLipsa, curat, blocat, refuz, plin]) {
      expect(x.sb.jurnal.rpc.filter(([n]) => n === 'fn_sud_export_inregistreaza')).toEqual([])
      expect(x.sb.jurnal.insert).toEqual([])
    }
    for (const x of [cuLipsa, curat, blocat, refuz]) expect(x.sb.jurnal.upload).toEqual([])
  })
  it('fereastra altui pachet: refuz, nimic scris', async () => {
    const { sb, evaluare } = await pregatit({ rpc: reg() })
    expect(await executaExportInventar(sb, { pachet: P2, evaluare, incomplet: false })).toMatchObject({ ok: false, surseSchimbate: true })
    expect(sb.jurnal.upload).toEqual([])
  })
})

describe('istoricul exporturilor inventar', () => {
  it('doar rândurile „altul” ale exportului inventar, ale pachetului', async () => {
    const t = tabeleBaza()
    t.executie_pachete_documente = [
      { id: 1, pachet_id: 21, tip_document: 'altul', observatii: `${OBSERVATII_INVENTAR}: 3 suduri`, uploadat_la: '2026-12-01' },
      { id: 2, pachet_id: 21, tip_document: 'altul', observatii: 'alt document', uploadat_la: '2026-12-01' },
      { id: 3, pachet_id: 21, tip_document: 'centralizator', observatii: `${OBSERVATII_INVENTAR}`, uploadat_la: '2026-12-01' },
      { id: 4, pachet_id: 22, tip_document: 'altul', observatii: `${OBSERVATII_INVENTAR}: 2 suduri`, uploadat_la: '2026-12-01' },
    ]
    const r = await citesteIstoricInventar(clientFals({ tabele: t }), 21)
    expect(r.data.map(d => d.id)).toEqual([1])
    expect(r.faraDocument).toEqual([])
    const t2 = tabeleBaza(); t2['executie_pachete_documente:eroare'] = { message: 'x' }
    expect(await citesteIstoricInventar(clientFals({ tabele: t2 }), 21)).toEqual({ eroare: 'x' })
  })
  it('exporturile din sud_exporturi fără rând de document apar „fără document”; cele cu document, de tip izo sau ale altui pachet nu (#1251 r1 P2)', async () => {
    const t = tabeleBaza()
    const cale = n => `21/2026-12-0${n}_k${n}_DOC-A_rev0_Inventar.xlsx`
    t.executie_pachete_documente = [{ id: 1, pachet_id: 21, tip_document: 'altul', observatii: `${OBSERVATII_INVENTAR}: 3 suduri`, fisier_path: cale(1), uploadat_la: '2026-12-01' }]
    t.sud_exporturi = [
      { id: 61, pachet_id: 21, tip: 'inventar', incomplet: false, fisier_path: cale(1), creat_la: '2026-12-01T09:00:00Z' },
      { id: 62, pachet_id: 21, tip: 'inventar', incomplet: true, fisier_path: cale(2), creat_la: '2026-12-02T09:00:00Z' },
      { id: 63, pachet_id: 21, tip: 'izo', incomplet: false, fisier_path: '21/2026-12-02_k3_DOC-A_rev0.zip', creat_la: '2026-12-02T09:00:00Z' },
      { id: 64, pachet_id: 22, tip: 'inventar', incomplet: false, fisier_path: '22/2026-12-02_k4_DOC-B_rev0_Inventar.xlsx', creat_la: '2026-12-02T09:00:00Z' },
      { id: 65, pachet_id: 21, tip: 'inventar', incomplet: false, fisier_path: '22/2026-12-03_k5_x_Inventar.xlsx', creat_la: '2026-12-03T09:00:00Z' },
    ]
    const r = await citesteIstoricInventar(clientFals({ tabele: t }), 21)
    expect(r.data.map(d => d.id)).toEqual([1])
    expect(r.faraDocument.map(x => [x.exportId, x.fisier_nume, x.incomplet, x.recuperabil])).toEqual([
      [65, 'x_Inventar.xlsx', false, false], [62, 'DOC-A_rev0_Inventar.xlsx', true, true]])
    // exporturile necitite = eroare separată, documentele rămân (necunoscut ≠ „toate au document”, L18)
    t['sud_exporturi:eroare'] = { message: 'rls' }
    expect(await citesteIstoricInventar(clientFals({ tabele: t }), 21)).toMatchObject({ data: [expect.objectContaining({ id: 1 })], faraDocument: [], eroareExporturi: 'rls' })
  })
  it('rândul din istoric eșuat după înregistrare: exportul apare „fără document”, se descarcă și se recuperează o singură dată (#1251 r1 P2)', async () => {
    const t = tabeleBaza()
    t['executie_pachete_documente:insert'] = { data: null, error: { message: 'Failed to fetch' } }
    const { sb, evaluare } = await pregatit({ tabele: t, rpc: { fn_sud_export_inregistreaza: a => {
      t.sud_exporturi.push({ id: 77, pachet_id: 21, tip: 'inventar', incomplet: false, fisier_path: a.p_fisier_path, creat_la: '2026-12-02T10:00:00Z' })
      return { data: 77, error: null }
    } } })
    const r = await executaExportInventar(sb, { pachet: P1, evaluare, incomplet: false, acum: new Date('2026-12-02T10:00:00Z'), uniq: 'k9' })
    expect(r).toMatchObject({ ok: true, exportId: 77, avertisment: expect.stringContaining('fără document') })
    const ist = await citesteIstoricInventar(sb, 21)
    expect(ist.data).toEqual([])
    expect(ist.faraDocument).toEqual([expect.objectContaining({ exportId: 77, pachet_id: 21, fisier_path: r.storagePath, fisier_nume: r.nume, recuperabil: true })])
    // descărcarea fișierului urcat (aceeași funcție ca istoricul obișnuit)
    expect(await descarcaExportIstoric(sb, ist.faraDocument[0])).toEqual({ ok: true, url: `https://fals/executie-pachete-pdf/${r.storagePath}` })
    // recuperarea: rândul de istoric pe aceeași cale, fără fișier nou și fără ștergeri
    delete t['executie_pachete_documente:insert']
    expect(await recupereazaDocumentInventar(sb, ist.faraDocument[0])).toEqual({ ok: true })
    expect(sb.jurnal.insert.at(-1)).toEqual({ t: 'executie_pachete_documente', row: {
      pachet_id: 21, tip_document: TIP_DOCUMENT_INVENTAR, fisier_path: r.storagePath, fisier_nume: 'DOC-A_rev0_Inventar.xlsx', fisier_size_bytes: 1234,
      mime_type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', observatii: `${OBSERVATII_INVENTAR}: recuperat din exportul înregistrat #77`, uploadat_de: 'u-mp' } })
    const ist2 = await citesteIstoricInventar(sb, 21)
    expect(ist2.faraDocument).toEqual([])
    expect(ist2.data.map(d => d.fisier_path)).toEqual([r.storagePath])
    // a doua recuperare (alt tab, listă veche): fără dublură
    expect(await recupereazaDocumentInventar(sb, ist.faraDocument[0])).toEqual({ ok: true, deja: true })
    expect(sb.jurnal.insert.filter(x => x.t === 'executie_pachete_documente')).toHaveLength(2)   // cel eșuat + recuperarea
    expect(sb.jurnal.upload).toHaveLength(1)
    expect(sb.jurnal.remove).toEqual([])
  })
  it('recuperarea refuză fără să scrie: cale nevalidă, export care nu mai corespunde, fișier lipsă / neverificabil în Storage', async () => {
    const t = tabeleBaza()
    const cale = '21/2026-12-02_k1_DOC-A_rev0_Inventar.xlsx'
    t.sud_exporturi = [{ id: 70, pachet_id: 21, tip: 'inventar', incomplet: false, fisier_path: cale, creat_la: '2026-12-02T09:00:00Z' }]
    const exp = { exportId: 70, pachet_id: 21, fisier_path: cale }
    const cazuri = [
      [clientFals({ tabele: t, storage: { fisiere: [cale] } }), { ...exp, fisier_path: '22/2026-12-02_k1_DOC-A_rev0_Inventar.xlsx' }, 'cale de fișier validă'],
      [clientFals({ tabele: t, storage: { fisiere: [cale] } }), { ...exp, fisier_path: '21/../x_Inventar.xlsx' }, 'cale de fișier validă'],
      [clientFals({ tabele: t, storage: { fisiere: [cale] } }), { ...exp, exportId: 71 }, 'nu mai corespunde'],
      [clientFals({ tabele: t, storage: { fisiere: [] } }), exp, 'nu mai există'],
      [clientFals({ tabele: t, storage: { fisiere: [cale], listEroare: true } }), exp, 'nu s-a putut verifica'],
    ]
    for (const [sb, e, text] of cazuri) {
      expect(await recupereazaDocumentInventar(sb, e)).toMatchObject({ ok: false, eroare: expect.stringContaining(text) })
      expect(sb.jurnal.insert).toEqual([])
    }
    // insert refuzat (RLS) ≠ necunoscut (rețea)
    const t2 = tabeleBaza(); t2.sud_exporturi = t.sud_exporturi
    t2['executie_pachete_documente:insert'] = { data: null, error: { code: '42501', message: 'rls' } }
    expect(await recupereazaDocumentInventar(clientFals({ tabele: t2, storage: { fisiere: [cale] } }), exp)).toMatchObject({ ok: false, eroare: expect.stringContaining('refuzat') })
    t2['executie_pachete_documente:insert'] = { data: null, error: { message: 'Failed to fetch' } }
    expect(await recupereazaDocumentInventar(clientFals({ tabele: t2, storage: { fisiere: [cale] } }), exp)).toMatchObject({ ok: false, eroare: expect.stringContaining('reîncarcă istoricul') })
  })
})
