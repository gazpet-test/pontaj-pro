import { describe, it, expect } from 'vitest'
import { readFileSync, readdirSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { genereaza } from '../scripts/izometrie/reconciliere/gen_20270202a.mjs'

const name = '20270202a_izometrie_porti_ordine_stabila'
const raw = p => readFileSync(new URL('../' + p, import.meta.url), 'utf8')
const read = p => raw(p).replace(/\r/g, '')
const hash = t => createHash('md5').update(t, 'utf8').digest('hex')
const mig = read(`supabase/migrations/${name}.sql`), rev = read(`supabase/revenire/${name}_ROLLBACK.sql`)
const extract = t => {
  const m = /CREATE(?: OR REPLACE)? FUNCTION public\.fn_izo_porti_definitii\(\) RETURNS text\s+LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS (\$[\w]*\$)/.exec(t)
  expect(m).toBeTruthy()
  const start = m.index + m[0].length
  return t.slice(start, t.indexOf(m[1], start))
}
const old = extract(read('supabase/migrations/20261102a_izometrie_e2a_registru.sql'))
const next = extract(mig)

describe('20270202a: ordine stabila', () => {
  it('ultima definitie anterioara din repo este CREATE din 20261102a, nu reconcilierea', () => {
    const sources = readdirSync(new URL('../supabase/migrations/', import.meta.url)).filter(f => f.endsWith('.sql') && f < name + '.sql')
      .filter(f => /CREATE(?: OR REPLACE)? FUNCTION public\.fn_izo_porti_definitii\(/.test(read('supabase/migrations/' + f)))
    expect(sources).toEqual(['20261102a_izometrie_e2a_registru.sql'])
    expect(hash(old)).toBe('ad3b94b0eb39955db07e6ec1bd5b5e8f')
  })
  it('exact doua schimbari; revenirea este verbatim (LF), metadatele declarate sunt identice', () => {
    expect(next).toBe(old.replace('ORDER BY g.tgname)', 'ORDER BY g.tgname, g.tgrelid::regclass::text)')
      .replace('ORDER BY p.polname)', 'ORDER BY p.polname, p.polrelid::regclass::text)'))
    expect(hash(next)).toBe('4f206071f104bbd581c25fcbe4dbb5f4')
    expect(extract(rev)).toBe(old)
    for (const [t, before, after] of [[mig, old, next], [rev, next, old]]) {
      expect(t.slice(0, t.indexOf('CREATE OR REPLACE FUNCTION'))).toContain(`IS DISTINCT FROM '${hash(before)}'`)
      expect(t.slice(t.indexOf('DO $post$'))).toContain(`IS DISTINCT FROM '${hash(after)}'`)
      expect(t.match(/CREATE OR REPLACE FUNCTION/g)).toHaveLength(1)
      expect(t).toContain("to_jsonb(p) - 'prosrc'")
      expect(t).toContain("pg_get_userbyid(p.proowner) = 'postgres'")
      expect(t).toContain("p.proconfig = ARRAY['search_path=public, pg_temp']::text[]")
    }
  })
  it('cele cinci stampile dupa corp, PRE si POST refuza portile rosii, protocol standard', () => {
    for (const t of [mig, rev]) {
      expect(t.match(/EXECUTE format\('COMMENT ON FUNCTION/g)).toHaveLength(5)
      expect(t.indexOf('DO $stampile$')).toBeGreaterThan(t.indexOf('CREATE OR REPLACE FUNCTION'))
      expect(t.match(/v_lipsa IS DISTINCT FROM '\{\}'::text\[\]/g)).toHaveLength(2)
      expect(t).toContain('EXCEPT SELECT * FROM ordine_20270202a_inainte')
    }
    // migrarea: plafonul extins + amprenta globala L15 v2; revenirea: 2000 fara amprenta globala (regula clasei, ca 20270125a)
    expect(mig).toContain('AMPRENTA_GLOBALA_LIPSA')
    expect(mig).toContain("c.xmin::text = (txid_current() % 4294967296)::text")
    expect(mig.split('\n')[0]).toContain('--plafon-tranzactie-ms 15000 --plafon-extins --amprenta-globala')
    expect(mig).toContain("'15000/session'")
    expect(rev).not.toContain('AMPRENTA_GLOBALA_LIPSA')
    expect(rev).not.toContain('--plafon-extins')
    expect(rev).toContain("'2000/session'")
    expect(read(`supabase/tests/${name}.l15.obiecte.tsv`).split('\n').filter(l => l && !l.startsWith('#')))
      .toEqual(['functie\tfunctie public.fn_izo_porti_definitii()\tschimbat'])
  })
  it('generatorul reproduce artefactele; fisiere noi LF fara BOM', () => {
    const g = genereaza()
    expect(g.migrare).toBe(mig)
    expect(g.revenire).toBe(rev)
    for (const p of [`supabase/migrations/${name}.sql`, `supabase/revenire/${name}_ROLLBACK.sql`,
      `supabase/tests/${name}.l15.obiecte.tsv`, `supabase/tests/${name}_dryrun.sql`,
      'scripts/izometrie/reconciliere/gen_20270202a.mjs', 'scripts/pglite/test_izometrie_porti_ordine_local.mjs', 'src/izoPortiOrdine.test.js']) {
      expect(raw(p), p).not.toContain('\r')
      expect(raw(p).charCodeAt(0), p).not.toBe(0xfeff)
      expect(read('.gitattributes'), p).toContain(p.startsWith('supabase/tests/') ? 'supabase/tests/20270202a_* text eol=lf' : p + ' text eol=lf')
    }
  })
})
