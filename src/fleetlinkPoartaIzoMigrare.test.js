// 20270302d: fn_fleetlink_rulare_inchide fără „set_config” (mutator de cale pentru poarta Izometrie) și fără cuvântul „cast” în corp
// (realtime."cast" e în închiderea citirilor) — restul corpului IDENTIC cu 20270302a. Teste de text, fără BD.
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
const citeste = p => readFileSync(new URL('../' + p, import.meta.url), 'utf8').replace(/\r\n/g, '\n')
const MIG = citeste('supabase/migrations/20270302d_logistica_fleetlink_poarta_izo.sql')
const REV = citeste('supabase/revenire/20270302d_logistica_fleetlink_poarta_izo_ROLLBACK.sql')
const ORIG = citeste('supabase/migrations/20270302a_logistica_fleetlink.sql')
const functia = s => { const i = s.indexOf('FUNCTION public.fn_fleetlink_rulare_inchide('); const j = s.indexOf('$fn$;\n', i); return s.slice(s.lastIndexOf('\n', i) + 1, j + 5) }
const corp = f => f.slice(f.indexOf('AS $fn$') + 7, f.lastIndexOf('$fn$'))
const md5 = s => createHash('md5').update(s).digest('hex')
describe('20270302d — fn_fleetlink_rulare_inchide pentru poarta Izometrie', () => {
  it('corpul vechi (20270302a) = md5 de pe producție; preflight-ul îl cere, postcondiția cere corpul nou', () => {
    expect(md5(corp(functia(ORIG)))).toBe('aa20963502cb6b8cc590d435d7d35d63')
    expect(md5(corp(functia(MIG)))).toBe('de6b6cb3b15fc28ea8ddc60b2a69ce59')
    expect(MIG).toContain("md5(p.prosrc) = 'aa20963502cb6b8cc590d435d7d35d63'"); expect(MIG).toContain("md5(p.prosrc) = 'de6b6cb3b15fc28ea8ddc60b2a69ce59'")
    expect(corp(functia(REV))).toBe(corp(functia(ORIG)))
  })
  it('corpul nou: fără set_config / search_path / cuvântul cast; diferă de cel vechi DOAR pe cele două linii', () => {
    const n = corp(functia(MIG)), v = corp(functia(ORIG))
    expect(n).not.toMatch(/set_config|search_path|\bcast\b/i)
    const ln = n.split('\n'), lv = v.split('\n')
    expect(ln.length).toBe(lv.length)
    const dif = ln.map((l, i) => [l, lv[i]]).filter(([a, b]) => a !== b)
    expect(dif).toHaveLength(2)
    expect(dif[0][1]).toContain("PERFORM set_config('lock_timeout', '5s', true);"); expect(dif[0][0]).toMatch(/^\s*SET LOCAL lock_timeout = '5s';/)
    expect(dif[1][1]).toMatch(/un cast poate rula/); expect(dif[1][0]).toBe(dif[1][1].replace('un cast poate rula', 'o conversie de tip poate rula'))
  })
  it('gărzile runner-ului, preflight sub lock (ALTER OWNER), postcondiția porții verzi, fără BEGIN / COMMIT', () => {
    for (const s of [MIG, REV]) {
      expect(s).toMatch(/current_setting\('gazpet\.livrare_migrare', true\) IS DISTINCT FROM '20270302d_logistica_fleetlink_poarta_izo(_ROLLBACK)?:' \|\| txid_current\(\)/)
      // r1: verificarea proprietarului ÎNAINTEA lock-ului (ALTER OWNER), apoi reverificarea cu același xmin
      const pre = s.slice(s.indexOf('DO $pre$'), s.indexOf('END $pre$'))
      expect(pre.indexOf("pg_get_userbyid(p.proowner) = 'postgres'")).toBeLessThan(pre.indexOf('ALTER FUNCTION public.fn_fleetlink_rulare_inchide(bigint, jsonb) OWNER TO postgres'))
      expect(pre).toContain('IF v_xmin2 IS DISTINCT FROM v_xmin THEN')
      expect(s.slice(0, s.indexOf('DO $pre$')).split('\n').filter(l => !l.trim().startsWith('--')).join('\n')).not.toContain('OWNER TO')
      expect(s).not.toMatch(/^\s*(BEGIN|COMMIT)\s*;/m)
      expect(s).toContain("coalesce(p.proacl::text, '-') = '{postgres=X/postgres,service_role=X/postgres}'")
    }
    expect(MIG).toContain("public.fn_izo_porti_lipsa() IS DISTINCT FROM '{}'::text[]")
    // r2: amprenta atributelor rescrise de CREATE OR REPLACE — în cele două citiri din $pre$ și în postcondiție, în ambele fișiere
    for (const s of [MIG, REV]) expect(s.split('439327cd855c8e1817580d53d5415721').length - 1).toBe(3)
  })
})
