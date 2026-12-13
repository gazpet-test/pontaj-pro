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
  const jurnal = [], mtimes = new Map(), symlinks = new Map()   // symlinks: cale → țintă
  return {
    jurnal, dirs: d, files: f, mtimes, symlinks,
    lstatSync: p => { const k = path.resolve(p); if (!d.has(k) && !f.has(k) && !symlinks.has(k)) { const e = new Error('nu exista'); e.code = 'ENOENT'; throw e } return { isSymbolicLink: () => symlinks.has(k), isDirectory: () => d.has(k) && !symlinks.has(k), isFile: () => f.has(k) && !symlinks.has(k) } },
    realpathSync: p => { const k = path.resolve(p); return symlinks.get(k) ?? k },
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

const proceseazaCron_NAS = m => proceseaza({ rows: [row()], rpc: m.rpc, descarca: m.descarca, fs: m.fs, base: BASE, log: m.log, sufixTmp: () => 'abc' })

describe('proceseaza', () => {
  it('calea fericită: subfolderul se creează, PDF-ul se scrie atomic (tmp → link dur), apoi se marchează în BD cu calea relativă', async () => {
    const m = mediu(); const r = await proceseaza({ rows: [row()], rpc: m.rpc, descarca: m.descarca, fs: m.fs, base: BASE, log: m.log, sufixTmp: () => 'abc' })
    expect(r).toEqual({ copiate: 1, sarite: 0, esuate: 0 })
    const dir = path.join(BASE, 'Lot 1 - Prunisor', 'instruiri zilnice'); const fis = path.join(dir, 'instruiri_zilnice_2027-03-15.pdf')
    expect(m.fs.jurnal).toEqual([['mkdir', dir], ['write', fis + '.abc.tmp'], ['link', fis + '.abc.tmp', fis], ['unlink', fis + '.abc.tmp']])   // fără lock: publicare atomică prin link dur, fără suprascriere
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
  it('două dosare, aceeași destinație, conținut diferit, în paralel: nimeni nu suprascrie pe nimeni (primul publică, al doilea primește EEXIST și scrie sub sufix); același conținut = succes fără sufix', async () => {
    const dir = path.join(BASE, 'Lot 1 - Prunisor', 'instruiri zilnice'); const fis = path.join(dir, 'instruiri_zilnice_2027-03-15.pdf'); const altul = Buffer.concat([Buffer.from('%PDF-1.4\n'), Buffer.alloc(300, 9)])
    for (const [continut, sufixat] of [[altul, true], [PDF, false]]) {
      const m = mediu(); const linkVechi = m.fs.linkSync; let o = 0
      m.fs.linkSync = (a, b) => { if (!o++) m.fs.files.set(path.resolve(b), continut); return linkVechi(a, b) }   // altcineva a publicat chiar înaintea noastră (după existsSync)
      const r = await proceseaza({ rows: [row()], rpc: m.rpc, descarca: m.descarca, fs: m.fs, base: BASE, log: m.log, sufixTmp: () => 'abc' })
      expect(r).toEqual({ copiate: 1, sarite: 0, esuate: 0 }); expect(m.fs.files.get(fis)).toBe(continut)   // fișierul altuia rămâne neatins
      if (sufixat) { expect(m.fs.files.get(fis.replace('.pdf', '_5.pdf'))).toBe(PDF); expect(m.rpc.mock.calls[0][1].p_nas_path).toMatch(/_5\.pdf$/) } else expect(m.rpc.mock.calls[0][1].p_nas_path).toMatch(/2027-03-15\.pdf$/)
    }
    // și sufixul ocupat cu alt conținut → eșec, nu suprascriere
    const m = mediu({ fs: fsMem({ dirs: [BASE, path.join(BASE, 'Lot 1 - Prunisor'), dir], files: { [fis]: altul, [fis.replace('.pdf', '_5.pdf')]: Buffer.concat([Buffer.from('%PDF-1.4\n'), Buffer.alloc(300, 3)]) } }) })
    expect(await proceseaza({ rows: [row()], rpc: m.rpc, descarca: m.descarca, fs: m.fs, base: BASE, log: m.log, sufixTmp: () => 'abc' })).toEqual({ copiate: 0, sarite: 0, esuate: 1 })
  })
  it('filesystem fără link-uri dure (EPERM / ENOTSUP): publicarea EȘUEAZĂ cu mesaj clar, NU se folosește copiere neatomică; fără fișier țintă parțial, fără temporar rămas, fără marcare', async () => {
    for (const cod of ['EPERM', 'ENOTSUP', 'EXDEV']) {
      const m = mediu(); m.fs.linkSync = () => { const e = new Error('nu'); e.code = cod; throw e }; m.fs.copyFileSync = () => { throw new Error('copiere interzisa') }
      const r = await proceseaza({ rows: [row()], rpc: m.rpc, descarca: m.descarca, fs: m.fs, base: BASE, log: m.log, sufixTmp: () => 'abc' })
      expect(r).toEqual({ copiate: 0, sarite: 0, esuate: 1 })
      expect([...m.fs.files.keys()]).toEqual([]); expect(m.rpc.mock.calls.map(c => c[0])).toEqual(['fn_instruiri_nas_esec']); expect(m.rpc.mock.calls[0][1].p_eroare).toMatch(/link dur/)
    }
  })
  it('legături simbolice: folderul proiectului symlink → sărit și notat (nimic descărcat / scris); subfolderul „instruiri zilnice” symlink → eșec, NIMIC scris în ținta legăturii, nemarcat', async () => {
    const proj = path.join(BASE, 'Lot 1 - Prunisor'), sub = path.join(proj, 'instruiri zilnice'), afara = path.resolve('/alt/loc')
    let m = mediu(); m.fs.symlinks.set(proj, afara)   // folderul proiectului e legătură simbolică spre altundeva
    let r = await proceseaza({ rows: [row()], rpc: m.rpc, descarca: m.descarca, fs: m.fs, base: BASE, log: m.log, sufixTmp: () => 'abc' })
    expect(r).toEqual({ copiate: 0, sarite: 1, esuate: 0 }); expect(m.descarca).not.toHaveBeenCalled(); expect(m.fs.jurnal).toEqual([]); expect(m.rpc.mock.calls.map(c => c[0])).toEqual(['fn_instruiri_nas_esec'])
    m = mediu({ fs: fsMem({ dirs: [BASE, proj, sub] }) }); m.fs.symlinks.set(sub, afara)   // subfolderul există, dar e legătură simbolică
    r = await proceseaza({ rows: [row()], rpc: m.rpc, descarca: m.descarca, fs: m.fs, base: BASE, log: m.log, sufixTmp: () => 'abc' })
    expect(r).toEqual({ copiate: 0, sarite: 0, esuate: 1 }); expect(m.fs.jurnal.filter(x => x[0] === 'write' || x[0] === 'link')).toEqual([]); expect(m.rpc.mock.calls.map(c => c[0])).toEqual(['fn_instruiri_nas_esec'])
    expect(m.rpc.mock.calls[0][1].p_eroare).toMatch(/folder real/)
    m = mediu(); m.fs.symlinks.set(sub, afara)   // legătura apare doar după creare (alt proces): verificarea de după mkdir o prinde
    const mk = m.fs.mkdirSync; m.fs.mkdirSync = p => { mk(p); m.fs.symlinks.set(sub, afara) }
    r = await proceseaza({ rows: [row()], rpc: m.rpc, descarca: m.descarca, fs: m.fs, base: BASE, log: m.log, sufixTmp: () => 'abc' })
    expect(r.esuate).toBe(1); expect(m.rpc.mock.calls.some(c => c[0] === 'fn_instruiri_nas_marcheaza')).toBe(false)
  })
  it('ținta există dar e SYMLINK spre un PDF identic din altă parte: NU se acceptă ca „identică”, eșec, nemarcat; fișier regulat identic = succes idempotent', async () => {
    const dir = path.join(BASE, 'Lot 1 - Prunisor', 'instruiri zilnice'), fis = path.join(dir, 'instruiri_zilnice_2027-03-15.pdf')
    const m = mediu({ fs: fsMem({ dirs: [BASE, path.join(BASE, 'Lot 1 - Prunisor'), dir], files: { [fis]: PDF, [path.resolve('/alt/loc/x.pdf')]: PDF } }) }); m.fs.symlinks.set(fis, path.resolve('/alt/loc/x.pdf'))
    const r = await proceseazaCron_NAS(m); expect(r).toEqual({ copiate: 0, sarite: 0, esuate: 1 }); expect(m.rpc.mock.calls.some(c => c[0] === 'fn_instruiri_nas_marcheaza')).toBe(false); expect(m.rpc.mock.calls[0][1].p_eroare).toMatch(/fisier regulat/)
    const m2 = mediu({ fs: fsMem({ dirs: [BASE, path.join(BASE, 'Lot 1 - Prunisor'), dir], files: { [fis]: PDF } }) })
    expect((await proceseazaCron_NAS(m2)).copiate).toBe(1)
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
