// Teste pentru scripts/nas_instruiri_lib.cjs (workerul NAS „Instruiri zilnice”, E4): fs în memorie, fără rețea / disc.
import { describe, it, expect, vi } from 'vitest'
import { createRequire } from 'node:module'
import path from 'node:path'
const require = createRequire(import.meta.url)
const { folderOk, caleOk, pdfValid, numeFisier, caleFizica, proceseaza } = require('../scripts/nas_instruiri_lib.cjs')

const BASE = path.resolve('/data/Proiecte_in_Executie')
const PDF = Buffer.concat([Buffer.from('%PDF-1.4\n'), Buffer.alloc(300, 7)])
const row = (o = {}) => ({ zi_id: 5, proiect_id: 7, data: '2027-03-15', pdf_path: '7/instruiri/2027-03-15/instruiri_2027-03-15_ab12cd.pdf', cale_ok: true, folder_nas: 'Lot 1 - Prunisor', ...o })

// fs în memorie: directoare + fișiere (cale → Buffer)
function fsMem({ dirs = [], files = {} } = {}) {
  const d = new Set(dirs.map(x => path.resolve(x))), f = new Map(Object.entries(files).map(([k, v]) => [path.resolve(k), v]))
  const jurnal = []
  return {
    jurnal, dirs: d, files: f,
    existsSync: p => d.has(path.resolve(p)) || f.has(path.resolve(p)),
    statSync: p => ({ isDirectory: () => d.has(path.resolve(p)) }),
    mkdirSync: (p) => { jurnal.push(['mkdir', path.resolve(p)]); d.add(path.resolve(p)) },
    readFileSync: p => f.get(path.resolve(p)),
    writeFileSync: (p, b) => { jurnal.push(['write', path.resolve(p)]); f.set(path.resolve(p), b) },
    renameSync: (a, b) => { jurnal.push(['rename', path.resolve(a), path.resolve(b)]); f.set(path.resolve(b), f.get(path.resolve(a))); f.delete(path.resolve(a)) },
  }
}
const mediu = (o = {}) => {
  const rpc = vi.fn(async () => ({ data: true, error: null })), descarca = vi.fn(o.descarca || (async () => PDF)), log = vi.fn()
  return { rpc, descarca, log, fs: o.fs || fsMem({ dirs: [BASE, path.join(BASE, 'Lot 1 - Prunisor')] }) }
}

describe('validări', () => {
  it('folderOk: un singur nivel, fără separatori / „..” / spații la capete / caractere interzise', () => {
    for (const f of ['Lot 1 - Prunișor (Jupa), 2027', 'A', 'Proiect_2.1']) expect(folderOk(f)).toBe(true)
    for (const f of ['../x', 'a/b', 'a\\b', ' x', 'x ', '.ascuns', 'a..b', 'x:y', 'x'.repeat(121), '', null, 5]) expect(folderOk(f)).toBe(false)
  })
  it('caleOk / pdfValid / numeFisier', () => {
    expect(caleOk(7, '2027-03-15', '7/instruiri/2027-03-15/instruiri_2027-03-15_ab12cd.pdf')).toBe(true)
    for (const c of ['8/instruiri/2027-03-15/instruiri_2027-03-15_ab.pdf', '7/instruiri/2027-03-15/../x.pdf', '7/x.pdf', null]) expect(caleOk(7, '2027-03-15', c)).toBe(false)
    expect(pdfValid(PDF)).toBe(true); expect(pdfValid(Buffer.from('nu-e-pdf'.repeat(40)))).toBe(false); expect(pdfValid(Buffer.alloc(11 * 1024 * 1024, 1))).toBe(false); expect(pdfValid('x')).toBe(false)
    expect(numeFisier('2027-03-15', 5)).toBe('instruiri_zilnice_2027-03-15.pdf'); expect(numeFisier('2027-03-15', 5, true)).toBe('instruiri_zilnice_2027-03-15_5.pdf')
  })
  it('caleFizica rămâne în NAS_BASE, exact trei niveluri; nume de fișier doar din formă fixă', () => {
    const c = caleFizica(BASE, 'Lot 1', 'instruiri_zilnice_2027-03-15.pdf')
    expect(c.fisier).toBe(path.join(BASE, 'Lot 1', 'instruiri zilnice', 'instruiri_zilnice_2027-03-15.pdf')); expect(c.relativ).toBe('Proiecte_in_Executie/Lot 1/instruiri zilnice/instruiri_zilnice_2027-03-15.pdf')
    expect(caleFizica(BASE, '../Alt', 'instruiri_zilnice_2027-03-15.pdf')).toBeNull(); expect(caleFizica(BASE, 'Lot 1', '../x.pdf')).toBeNull(); expect(caleFizica(BASE, 'Lot 1', 'x.pdf')).toBeNull()
  })
})

describe('proceseaza', () => {
  it('calea fericită: subfolderul se creează, PDF-ul se scrie atomic (tmp → rename), apoi se marchează în BD cu calea relativă', async () => {
    const m = mediu(); const r = await proceseaza({ rows: [row()], rpc: m.rpc, descarca: m.descarca, fs: m.fs, base: BASE, log: m.log })
    expect(r).toEqual({ copiate: 1, sarite: 0, esuate: 0 })
    const dir = path.join(BASE, 'Lot 1 - Prunisor', 'instruiri zilnice'); const fis = path.join(dir, 'instruiri_zilnice_2027-03-15.pdf')
    expect(m.fs.jurnal).toEqual([['mkdir', dir], ['write', fis + '.tmp'], ['rename', fis + '.tmp', fis]])
    expect(m.fs.files.get(fis)).toBe(PDF)
    expect(m.rpc).toHaveBeenCalledWith('fn_instruiri_nas_marcheaza', { p_zi: 5, p_nas_path: 'Proiecte_in_Executie/Lot 1 - Prunisor/instruiri zilnice/instruiri_zilnice_2027-03-15.pdf' })
  })
  it('folderul PROIECTULUI lipsește pe NAS → sărit (nu se creează foldere de proiect); fără folder_nas → sărit; cale invalidă → sărit; nimic descărcat / marcat', async () => {
    for (const [z, fs] of [[row(), fsMem({ dirs: [BASE] })], [row({ folder_nas: null }), undefined], [row({ cale_ok: false }), undefined], [row({ pdf_path: '9/instruiri/2027-03-15/instruiri_2027-03-15_ab.pdf' }), undefined], [row({ folder_nas: '../x' }), undefined]]) {
      const m = mediu({ fs }); const r = await proceseaza({ rows: [z], rpc: m.rpc, descarca: m.descarca, fs: m.fs, base: BASE, log: m.log })
      expect(r).toEqual({ copiate: 0, sarite: 1, esuate: 0 }); expect(m.descarca).not.toHaveBeenCalled(); expect(m.rpc).not.toHaveBeenCalled(); expect(m.fs.jurnal.filter(x => x[0] !== 'read')).toEqual([])
    }
  })
  it('fișier existent cu ACELAȘI conținut: nu se rescrie, doar se marchează (idempotent); cu ALT conținut: nu se suprascrie, se scrie cu sufix _<id dosar>', async () => {
    const fis = path.join(BASE, 'Lot 1 - Prunisor', 'instruiri zilnice', 'instruiri_zilnice_2027-03-15.pdf')
    let m = mediu({ fs: fsMem({ dirs: [BASE, path.join(BASE, 'Lot 1 - Prunisor'), path.dirname(fis)], files: { [fis]: PDF } }) })
    expect((await proceseaza({ rows: [row()], rpc: m.rpc, descarca: m.descarca, fs: m.fs, base: BASE, log: m.log })).copiate).toBe(1)
    expect(m.fs.jurnal).toEqual([]); expect(m.rpc).toHaveBeenCalledTimes(1)
    const altul = Buffer.concat([Buffer.from('%PDF-1.4\n'), Buffer.alloc(300, 9)])
    m = mediu({ fs: fsMem({ dirs: [BASE, path.join(BASE, 'Lot 1 - Prunisor'), path.dirname(fis)], files: { [fis]: altul } }) })
    await proceseaza({ rows: [row()], rpc: m.rpc, descarca: m.descarca, fs: m.fs, base: BASE, log: m.log })
    expect(m.fs.files.get(fis)).toBe(altul); expect(m.fs.files.get(fis.replace('.pdf', '_5.pdf'))).toBe(PDF)
    expect(m.rpc.mock.calls[0][1].p_nas_path).toMatch(/instruiri_zilnice_2027-03-15_5\.pdf$/)
  })
  it('descărcare eșuată / nu e PDF / marcare respinsă → „esuat”; NU se marchează copiat decât după scriere', async () => {
    let m = mediu({ descarca: async () => { throw new Error('storage jos') } })
    expect(await proceseaza({ rows: [row()], rpc: m.rpc, descarca: m.descarca, fs: m.fs, base: BASE, log: m.log })).toEqual({ copiate: 0, sarite: 0, esuate: 1 }); expect(m.rpc).not.toHaveBeenCalled()
    m = mediu({ descarca: async () => Buffer.from('nu-e-pdf'.repeat(40)) })
    expect((await proceseaza({ rows: [row()], rpc: m.rpc, descarca: m.descarca, fs: m.fs, base: BASE, log: m.log })).esuate).toBe(1); expect(m.fs.jurnal).toEqual([])
    m = mediu(); m.rpc.mockResolvedValue({ data: null, error: { message: 'baza jos' } })
    expect((await proceseaza({ rows: [row()], rpc: m.rpc, descarca: m.descarca, fs: m.fs, base: BASE, log: m.log })).esuate).toBe(1)
  })
  it('DRY RUN: nu scrie nimic și nu marchează; un dosar eșuat nu oprește următoarele', async () => {
    let m = mediu(); const r = await proceseaza({ rows: [row()], rpc: m.rpc, descarca: m.descarca, fs: m.fs, base: BASE, dryRun: true, log: m.log })
    expect(r.copiate).toBe(1); expect(m.fs.jurnal).toEqual([]); expect(m.rpc).not.toHaveBeenCalled()
    m = mediu({ descarca: vi.fn().mockRejectedValueOnce(new Error('x')).mockResolvedValue(PDF) })
    const r2 = await proceseaza({ rows: [row({ zi_id: 5 }), row({ zi_id: 6, data: '2027-03-16', pdf_path: '7/instruiri/2027-03-16/instruiri_2027-03-16_ab12cd.pdf' })], rpc: m.rpc, descarca: m.descarca, fs: m.fs, base: BASE, log: m.log })
    expect(r2).toEqual({ copiate: 1, sarite: 0, esuate: 1 })
  })
})
