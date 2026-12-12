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
  const jurnal = [], mtimes = new Map()
  return {
    jurnal, dirs: d, files: f, mtimes,
    existsSync: p => d.has(path.resolve(p)) || f.has(path.resolve(p)),
    statSync: p => ({ isDirectory: () => d.has(path.resolve(p)), mtimeMs: mtimes.get(path.resolve(p)) ?? 0 }),
    mkdirSync: (p) => { jurnal.push(['mkdir', path.resolve(p)]); d.add(path.resolve(p)) },
    readFileSync: p => f.get(path.resolve(p)),
    writeFileSync: (p, b, o) => { const k = path.resolve(p); if (o && o.flag === 'wx' && f.has(k)) { const e = new Error('exists'); e.code = 'EEXIST'; throw e } jurnal.push([o && o.flag === 'wx' ? 'lock' : 'write', k]); f.set(k, Buffer.isBuffer(b) ? b : Buffer.from(String(b))); if (o && o.flag === 'wx') mtimes.set(k, Date.now()) },
    linkSync: (a, b) => { const k = path.resolve(b); if (f.has(k)) { const e = new Error('exists'); e.code = 'EEXIST'; throw e } jurnal.push(['link', path.resolve(a), k]); f.set(k, f.get(path.resolve(a))) },
    copyFileSync: (a, b) => { const k = path.resolve(b); if (f.has(k)) { const e = new Error('exists'); e.code = 'EEXIST'; throw e } jurnal.push(['copy', path.resolve(a), k]); f.set(k, f.get(path.resolve(a))) },
    constants: { COPYFILE_EXCL: 1 },
    unlinkSync: p => { const k = path.resolve(p); if (!f.has(k)) { const e = new Error('nu exista'); e.code = 'ENOENT'; throw e } jurnal.push([k.endsWith('.lock') ? 'unlock' : 'unlink', k]); f.delete(k) },
    renameSync: (a, b) => { jurnal.push(['rename', path.resolve(a), path.resolve(b)]); f.set(path.resolve(b), f.get(path.resolve(a))); f.delete(path.resolve(a)); if (mtimes.has(path.resolve(a))) mtimes.set(path.resolve(b), mtimes.get(path.resolve(a))) },
  }
}
const mediu = (o = {}) => {
  const rpc = vi.fn(async (n) => (o.rpcRez && o.rpcRez[n]) || { data: true, error: null }), descarca = vi.fn(o.descarca || (async () => PDF)), log = vi.fn()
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
    const m = mediu(); const r = await proceseaza({ rows: [row()], rpc: m.rpc, descarca: m.descarca, fs: m.fs, base: BASE, log: m.log, sufixTmp: () => 'abc' })
    expect(r).toEqual({ copiate: 1, sarite: 0, esuate: 0 })
    const dir = path.join(BASE, 'Lot 1 - Prunisor', 'instruiri zilnice'); const fis = path.join(dir, 'instruiri_zilnice_2027-03-15.pdf')
    const lockul = path.join(dir, '.instruiri_2027-03-15.lock')
    expect(m.fs.jurnal).toEqual([['mkdir', dir], ['lock', lockul], ['write', fis + '.abc.tmp'], ['link', fis + '.abc.tmp', fis], ['unlink', fis + '.abc.tmp'], ['unlock', lockul]])
    expect(m.fs.files.get(fis)).toBe(PDF)
    expect(m.rpc).toHaveBeenCalledWith('fn_instruiri_nas_marcheaza', { p_zi: 5, p_pdf_path: '7/instruiri/2027-03-15/instruiri_2027-03-15_ab12cd.pdf', p_nas_path: 'Proiecte_in_Executie/Lot 1 - Prunisor/instruiri zilnice/instruiri_zilnice_2027-03-15.pdf' })
  })
  it('folderul PROIECTULUI lipsește pe NAS / cale invalidă / folder_nas invalid → sărit și NOTAT ca eșec (rotația cozii); fără folder_nas → sărit fără notă; nimic descărcat, scris sau marcat', async () => {
    const cazuri = [[row(), fsMem({ dirs: [BASE] }), 'folderul proiectului'], [row({ cale_ok: false }), undefined, 'calea PDF'], [row({ pdf_path: '9/instruiri/2027-03-15/instruiri_2027-03-15_ab.pdf' }), undefined, 'calea PDF'], [row({ folder_nas: '../x' }), undefined, 'folder_nas invalid']]
    for (const [z, fs, motiv] of cazuri) {
      const m = mediu({ fs }); const r = await proceseaza({ rows: [z], rpc: m.rpc, descarca: m.descarca, fs: m.fs, base: BASE, log: m.log })
      expect(r).toEqual({ copiate: 0, sarite: 1, esuate: 0 }); expect(m.descarca).not.toHaveBeenCalled(); expect(m.fs.jurnal).toEqual([])
      expect(m.rpc.mock.calls.map(c => c[0])).toEqual(['fn_instruiri_nas_esec']); expect(m.rpc.mock.calls[0][1].p_eroare).toMatch(new RegExp(motiv, 'i'))
    }
    const m = mediu(); const r = await proceseaza({ rows: [row({ folder_nas: null })], rpc: m.rpc, descarca: m.descarca, fs: m.fs, base: BASE, log: m.log })
    expect(r.sarite).toBe(1); expect(m.rpc).not.toHaveBeenCalled(); expect(m.fs.jurnal).toEqual([])
  })
  it('fișier existent cu ACELAȘI conținut: nu se rescrie, doar se marchează (idempotent); cu ALT conținut: nu se suprascrie, se scrie cu sufix _<id dosar>', async () => {
    const fis = path.join(BASE, 'Lot 1 - Prunisor', 'instruiri zilnice', 'instruiri_zilnice_2027-03-15.pdf')
    let m = mediu({ fs: fsMem({ dirs: [BASE, path.join(BASE, 'Lot 1 - Prunisor'), path.dirname(fis)], files: { [fis]: PDF } }) })
    expect((await proceseaza({ rows: [row()], rpc: m.rpc, descarca: m.descarca, fs: m.fs, base: BASE, log: m.log, sufixTmp: () => 'abc' })).copiate).toBe(1)
    expect(m.fs.jurnal.filter(x => x[0] === 'write' || x[0] === 'link')).toEqual([]); expect(m.rpc).toHaveBeenCalledTimes(1)
    const altul = Buffer.concat([Buffer.from('%PDF-1.4\n'), Buffer.alloc(300, 9)])
    m = mediu({ fs: fsMem({ dirs: [BASE, path.join(BASE, 'Lot 1 - Prunisor'), path.dirname(fis)], files: { [fis]: altul } }) })
    await proceseaza({ rows: [row()], rpc: m.rpc, descarca: m.descarca, fs: m.fs, base: BASE, log: m.log, sufixTmp: () => 'abc' })
    expect(m.fs.files.get(fis)).toBe(altul); expect(m.fs.files.get(fis.replace('.pdf', '_5.pdf'))).toBe(PDF)
    expect(m.rpc.mock.calls[0][1].p_nas_path).toMatch(/instruiri_zilnice_2027-03-15_5\.pdf$/)
  })
  it('LOCK pe dosar: o altă instanță activă (lock proaspăt) → sărit fără scriere; lock vechi de > 10 minute (proces mort) → preluat; lock-ul se eliberează și după eșec', async () => {
    const dir = path.join(BASE, 'Lot 1 - Prunisor', 'instruiri zilnice'); const lockul = path.join(dir, '.instruiri_2027-03-15.lock')
    let m = mediu({ fs: fsMem({ dirs: [BASE, path.join(BASE, 'Lot 1 - Prunisor'), dir], files: { [lockul]: Buffer.alloc(0) } }) }); m.fs.mtimes.set(lockul, 1_000_000)
    let r = await proceseaza({ rows: [row()], rpc: m.rpc, descarca: m.descarca, fs: m.fs, base: BASE, log: m.log, acum: () => 1_000_000 + 60_000 })
    expect(r).toEqual({ copiate: 0, sarite: 1, esuate: 0 }); expect(m.fs.jurnal.filter(x => x[0] === 'write')).toEqual([]); expect(m.fs.files.has(lockul)).toBe(true)   // lock-ul altuia rămâne
    m = mediu({ fs: fsMem({ dirs: [BASE, path.join(BASE, 'Lot 1 - Prunisor'), dir], files: { [lockul]: Buffer.alloc(0) } }) }); m.fs.mtimes.set(lockul, 1_000_000)
    r = await proceseaza({ rows: [row()], rpc: m.rpc, descarca: m.descarca, fs: m.fs, base: BASE, log: m.log, sufixTmp: () => 'abc', acum: () => 1_000_000 + 11 * 60_000 })
    expect(r.copiate).toBe(1); expect(m.fs.files.has(lockul)).toBe(false)
    m = mediu(); m.rpc.mockImplementation(async n => (n === 'fn_instruiri_nas_marcheaza' ? { data: null, error: { message: 'baza jos' } } : { data: true, error: null }))
    r = await proceseaza({ rows: [row()], rpc: m.rpc, descarca: m.descarca, fs: m.fs, base: BASE, log: m.log, sufixTmp: () => 'abc' })
    expect(r.esuate).toBe(1); expect(m.fs.files.has(lockul)).toBe(false)   // eliberat și la eșec
  })
  it('lock pe DESTINAȚIE (folder + dată), nu pe dosar: două dosare ale aceluiași proiect și aceleiași date se exclud reciproc; lock-ul altcuiva nu se șterge la eliberare', async () => {
    const dir = path.join(BASE, 'Lot 1 - Prunisor', 'instruiri zilnice'); const lockul = path.join(dir, '.instruiri_2027-03-15.lock')
    const m = mediu({ fs: fsMem({ dirs: [BASE, path.join(BASE, 'Lot 1 - Prunisor'), dir] }) })
    // altă instanță (alt token) ține lock-ul destinației, pentru ALT dosar (zi_id 9) al aceleiași date
    m.fs.files.set(lockul, Buffer.from('alt-token')); m.fs.mtimes.set(lockul, Date.now())
    const r = await proceseaza({ rows: [row({ zi_id: 5 })], rpc: m.rpc, descarca: m.descarca, fs: m.fs, base: BASE, log: m.log })
    expect(r).toEqual({ copiate: 0, sarite: 1, esuate: 0 }); expect(String(m.fs.files.get(lockul))).toBe('alt-token')   // nu l-a șters
    // lock preluat din greșeală de altcineva în timpul lucrului: eliberarea NU șterge lock-ul cu alt token
    const m2 = mediu({ fs: fsMem({ dirs: [BASE, path.join(BASE, 'Lot 1 - Prunisor'), dir] }) })
    m2.rpc.mockImplementation(async n => { if (n === 'fn_instruiri_nas_marcheaza') m2.fs.files.set(lockul, Buffer.from('token-nou')); return { data: true, error: null } })
    await proceseaza({ rows: [row()], rpc: m2.rpc, descarca: m2.descarca, fs: m2.fs, base: BASE, log: m2.log, sufixTmp: () => 'abc' })
    expect(String(m2.fs.files.get(lockul))).toBe('token-nou')
  })
  it('ținta apare în paralel cu ALT conținut între verificare și publicare: link-ul eșuează cu EEXIST, NU se suprascrie, rezultat „esuat”; cu același conținut = succes', async () => {
    const fis = path.join(BASE, 'Lot 1 - Prunisor', 'instruiri zilnice', 'instruiri_zilnice_2027-03-15.pdf'); const altul = Buffer.concat([Buffer.from('%PDF-1.4\n'), Buffer.alloc(300, 9)])
    for (const [continut, asteptat] of [[altul, { copiate: 0, sarite: 0, esuate: 1 }], [PDF, { copiate: 1, sarite: 0, esuate: 0 }]]) {
      const m = mediu(); const linkVechi = m.fs.linkSync
      m.fs.linkSync = (a, b) => { m.fs.files.set(path.resolve(b), continut); return linkVechi(a, b) }   // altcineva a publicat chiar acum
      const r = await proceseaza({ rows: [row()], rpc: m.rpc, descarca: m.descarca, fs: m.fs, base: BASE, log: m.log, sufixTmp: () => 'abc' })
      expect(r).toEqual(asteptat); expect(m.fs.files.get(fis)).toBe(continut)
    }
  })
  it('descărcare eșuată / nu e PDF → „esuat” notat; marcare respinsă (false) sau cu eroare → „esuat” (NU succes); nimic marcat copiat fără scriere', async () => {
    let m = mediu({ descarca: async () => { throw new Error('storage jos') } })
    expect(await proceseaza({ rows: [row()], rpc: m.rpc, descarca: m.descarca, fs: m.fs, base: BASE, log: m.log })).toEqual({ copiate: 0, sarite: 0, esuate: 1 })
    expect(m.rpc.mock.calls.map(c => c[0])).toEqual(['fn_instruiri_nas_esec'])
    m = mediu({ descarca: async () => Buffer.from('nu-e-pdf'.repeat(40)) })
    expect((await proceseaza({ rows: [row()], rpc: m.rpc, descarca: m.descarca, fs: m.fs, base: BASE, log: m.log })).esuate).toBe(1); expect(m.fs.jurnal).toEqual([])
    m = mediu({ rpcRez: { fn_instruiri_nas_marcheaza: { data: false, error: null } } })
    expect((await proceseaza({ rows: [row()], rpc: m.rpc, descarca: m.descarca, fs: m.fs, base: BASE, log: m.log, sufixTmp: () => 'abc' })).esuate).toBe(1)
    expect(m.rpc.mock.calls.some(c => c[0] === 'fn_instruiri_nas_esec' && /marcare respinsa/.test(c[1].p_eroare))).toBe(true)
  })
  it('DRY RUN: nu scrie, nu marchează, nu notează eșecuri; un dosar eșuat nu oprește următoarele', async () => {
    let m = mediu(); const r = await proceseaza({ rows: [row()], rpc: m.rpc, descarca: m.descarca, fs: m.fs, base: BASE, dryRun: true, log: m.log })
    expect(r.copiate).toBe(1); expect(m.fs.jurnal).toEqual([]); expect(m.rpc).not.toHaveBeenCalled()
    m = mediu({ descarca: vi.fn().mockRejectedValueOnce(new Error('x')).mockResolvedValue(PDF) })
    const r2 = await proceseaza({ rows: [row({ zi_id: 5 }), row({ zi_id: 6, data: '2027-03-16', pdf_path: '7/instruiri/2027-03-16/instruiri_2027-03-16_ab12cd.pdf' })], rpc: m.rpc, descarca: m.descarca, fs: m.fs, base: BASE, log: m.log, sufixTmp: () => 'abc' })
    expect(r2).toEqual({ copiate: 1, sarite: 0, esuate: 1 })
  })
})
