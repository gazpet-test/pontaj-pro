import { describe, it, expect } from 'vitest'
import { motivBlocareStergere, verificaStergere, stergePachet, codConfirmare } from './izoStergePachet.js'

// BD falsă: pachete (id → { cod_document_full, status }), număr de rânduri pe tabel, plus comportamentul DELETE.
// Interogările se recunosc după tabel; filtrele sunt înregistrate ca să verificăm condiția CAS.
function bd({ pachete = {}, numere = {}, eroareCount = null, eroareDelete = null, aruncaDelete = false, stergeLaDelete = true, eroareRecitire = null } = {}) {
  const jurnal = []
  const from = (tabel) => {
    const q = { tabel, filtre: [], op: 'select' }
    q.select = (cols, opt) => { q.opt = opt; return q }
    q.eq = (c, v) => { q.filtre.push(['eq', c, v]); return q }
    q.or = (s) => { q.filtre.push(['or', s]); return q }
    q.delete = () => { q.op = 'delete'; return q }
    q.maybeSingle = async () => {
      jurnal.push({ tabel, op: 'citire', filtre: q.filtre })
      if (eroareRecitire && jurnal.some(j => j.op === 'delete')) return { data: null, error: { message: eroareRecitire } }
      const id = q.filtre.find(f => f[1] === 'id')?.[2]
      const p = pachete[id]
      return { data: p ? { id, ...p } : null, error: null }
    }
    q.then = (res, rej) => {   // await pe query = count (head) sau rezultatul DELETE … select('id')
      let r
      if (q.op === 'delete') {
        jurnal.push({ tabel, op: 'delete', filtre: q.filtre })
        if (aruncaDelete) return Promise.reject(new Error('Failed to fetch')).then(res, rej)
        const id = q.filtre.find(f => f[1] === 'id')?.[2]
        const cereStatus = q.filtre.find(f => f[1] === 'status')?.[2]
        const p = pachete[id]
        if (eroareDelete) { if (stergeLaDelete && p && p.status === cereStatus) delete pachete[id]; r = { data: null, error: eroareDelete } }
        else if (p && p.status === cereStatus) { delete pachete[id]; r = { data: [{ id }], error: null } }
        else r = { data: [], error: null }
      } else {
        const cheie = tabel + (q.filtre.some(f => f[0] === 'or') && tabel === 'executie_tevi' ? ':completate' : '')
        r = eroareCount === cheie ? { count: null, error: { message: 'retea' } } : { count: numere[cheie] ?? 0, error: null }
      }
      return Promise.resolve(r).then(res, rej)
    }
    return q
  }
  return { supabase: { from }, jurnal, pachete }
}

describe('motivBlocareStergere', () => {
  const ok = { status: 'draft', nrDocumente: 0, nrExporturi: 0, nrSuduraSant: 0, nrReferinte: 0 }
  it('ciornă fără legături → se poate', () => { expect(motivBlocareStergere(ok)).toBeNull() })
  it('aprobat / lansat / finalizat / necunoscut → refuz', () => {
    for (const status of ['aprobat', 'lansat', 'finalizat', 'trimis_aprobare', 'respins', null])
      expect(motivBlocareStergere({ ...ok, status })).toMatch(/doar pachetele în ciornă/i)
  })
  it('documente / exporturi / suduri de șanț / referințe → refuz cu motiv', () => {
    expect(motivBlocareStergere({ ...ok, nrDocumente: 1 })).toMatch(/1 documente atașate/)
    expect(motivBlocareStergere({ ...ok, nrExporturi: 2 })).toMatch(/exporturi/)
    expect(motivBlocareStergere({ ...ok, nrSuduraSant: 3 })).toMatch(/suduri de șanț/)
    expect(motivBlocareStergere({ ...ok, nrReferinte: 1 })).toMatch(/alte pachete/)
  })
  it('număr necunoscut (null / NaN) ≠ 0 → refuz (L18)', () => {
    expect(motivBlocareStergere({ ...ok, nrDocumente: null })).toMatch(/Nu am putut verifica/)
    expect(motivBlocareStergere({ ...ok, nrExporturi: NaN })).toMatch(/Nu am putut verifica/)
  })
})

describe('codConfirmare', () => {
  it('ultimul segment al codului', () => {
    expect(codConfirmare('43_GAZ_CTG2_DWG_00054')).toBe('00054')
    expect(codConfirmare('43_GAZ_CTG2_DWG_00040_rev_1')).toBe('1')
    expect(codConfirmare('X')).toBe('X')
  })
})

describe('verificaStergere', () => {
  it('ciornă: numără rândurile și cele completate, fără motiv de blocare', async () => {
    const b = bd({ pachete: { 54: { cod_document_full: '43_GAZ_CTG2_DWG_00054', status: 'draft' } }, numere: { executie_tevi: 315, 'executie_tevi:completate': 304 } })
    expect(await verificaStergere(b.supabase, 54)).toEqual({ ok: true, pachet: { id: 54, cod: '43_GAZ_CTG2_DWG_00054', status: 'draft' }, nrRanduri: 315, nrCompletate: 304, motiv: null })
  })
  it('aprobat cu PDF Transgaz → motiv (nu se șterge)', async () => {
    const b = bd({ pachete: { 47: { cod_document_full: 'C47', status: 'aprobat' } }, numere: { executie_pachete_documente: 1 } })
    expect((await verificaStergere(b.supabase, 47)).motiv).toMatch(/ciornă/)
  })
  it('ciornă cu document atașat → motiv', async () => {
    const b = bd({ pachete: { 9: { cod_document_full: 'C9', status: 'draft' } }, numere: { executie_pachete_documente: 1 } })
    expect((await verificaStergere(b.supabase, 9)).motiv).toMatch(/documente atașate/)
  })
  it('eroare la o numărătoare → ok:false (nu „0 legături”)', async () => {
    const b = bd({ pachete: { 9: { cod_document_full: 'C9', status: 'draft' } }, eroareCount: 'executie_pachete_exports' })
    expect(await verificaStergere(b.supabase, 9)).toEqual({ ok: false, eroare: 'retea' })
  })
  it('pachet inexistent → ok:false', async () => {
    expect((await verificaStergere(bd().supabase, 404)).ok).toBe(false)
  })
})

describe('stergePachet', () => {
  it('ciornă → șters, cu condiția status = draft în DELETE (CAS, L01)', async () => {
    const b = bd({ pachete: { 54: { cod_document_full: 'C54', status: 'draft' } } })
    expect(await stergePachet(b.supabase, 54)).toEqual({ stare: 'sters' })
    const del = b.jurnal.find(j => j.op === 'delete')
    expect(del.filtre).toEqual([['eq', 'id', 54], ['eq', 'status', 'draft']])
    expect(b.pachete[54]).toBeUndefined()
  })
  it('a devenit aprobat între verificare și ștergere → conflict, nimic șters', async () => {
    const b = bd({ pachete: { 54: { cod_document_full: 'C54', status: 'aprobat' } } })
    expect(await stergePachet(b.supabase, 54)).toEqual({ stare: 'conflict' })
    expect(b.pachete[54]).toBeDefined()
  })
  it('refuz sigur din BD (garda montaj / registru, 42501) → eroare, nimic șters', async () => {
    const b = bd({ pachete: { 54: { cod_document_full: 'C54', status: 'draft' } }, eroareDelete: { code: '42501', message: 'izo: pachetul 54 are rânduri legate de registru' }, stergeLaDelete: false })
    expect(await stergePachet(b.supabase, 54)).toEqual({ stare: 'eroare', eroare: 'izo: pachetul 54 are rânduri legate de registru' })
    expect(b.pachete[54]).toBeDefined()
  })
  it('FK (23503) → eroare sigură', async () => {
    const b = bd({ pachete: { 54: { cod_document_full: 'C54', status: 'draft' } }, eroareDelete: { code: '23503', message: 'fk' }, stergeLaDelete: false })
    expect((await stergePachet(b.supabase, 54)).stare).toBe('eroare')
  })
  it('răspuns pierdut, dar serverul a șters → recitire: șters (L05)', async () => {
    const b = bd({ pachete: { 54: { cod_document_full: 'C54', status: 'draft' } }, eroareDelete: { message: 'Failed to fetch', code: '' }, stergeLaDelete: true })
    expect(await stergePachet(b.supabase, 54)).toEqual({ stare: 'sters' })
  })
  it('răspuns pierdut și pachetul există încă → eroare (nimic șters)', async () => {
    const b = bd({ pachete: { 54: { cod_document_full: 'C54', status: 'draft' } }, eroareDelete: { message: 'timeout', code: '57014' }, stergeLaDelete: false })
    expect(await stergePachet(b.supabase, 54)).toEqual({ stare: 'eroare', eroare: 'timeout' })
  })
  it('excepție + recitirea pică → necunoscut', async () => {
    const b = bd({ pachete: { 54: { cod_document_full: 'C54', status: 'draft' } }, aruncaDelete: true, eroareRecitire: 'retea' })
    expect(await stergePachet(b.supabase, 54)).toEqual({ stare: 'necunoscut', eroare: 'Failed to fetch' })
  })
})
