// Marketing (20270315a): verificari statice ale livrarii (fara baza de date).
// (1) Blocul AMPRENTA_MK identic octet cu octet in migrare, revenire si starea probei pe clona.
// (2) Forma fisierelor pentru runner: fara CR / BOM, fara BEGIN / COMMIT, garda cu marcajul exact, SET LOCAL search_path, ritualul portilor.
// (3) Perimetrul: politicile noi pe storage.objects au toate prefixul marketing_media; functiile vechi ale modulului (marketing_cron_tick,
//     marketing_meta_token, marketing_cron_secret) nu sunt atinse; revenirea scoate exact ce a creat migrarea.
// (4) Scrierile ecranului de azi (src/Marketing.jsx) sunt exact cele acoperite de testul SQL (sectiunile E1-E9): o scriere noua in ecran
//     fara proba pe drepturi pica aici.
// Comportamentul pe BD: supabase/tests/pglite/20270315a_marketing_local.mjs + supabase/tests/20270315a_marketing.test.sql.
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'

const brut = p => readFileSync(new URL('../../' + p, import.meta.url), 'utf8')
const MIG = brut('supabase/migrations/20270315a_marketing_drepturi_media.sql')
const REV = brut('supabase/revenire/20270315a_marketing_drepturi_media_ROLLBACK.sql')
const STARE = brut('supabase/tests/20270315a_marketing_stare.sql')
const TEST = brut('supabase/tests/20270315a_marketing.test.sql')
const NL = String.fromCharCode(10), CR = String.fromCharCode(13)
const bloc = (t, nume) => {
  const a = t.indexOf(`-- >>> ${nume}`), b = t.indexOf(`-- <<< ${nume}`)
  if (a < 0 || b < a) throw new Error('bloc lipsa ' + nume)
  return t.slice(t.indexOf(NL, a), b)
}
const faraComentarii = t => t.split(NL).filter(l => !/^\s*--/.test(l)).join(NL)

describe('20270315a marketing: blocurile comune', () => {
  it('AMPRENTA_MK identic in migrare, revenire si starea probei', () => {
    expect(bloc(MIG, 'AMPRENTA_MK v1')).toBe(bloc(REV, 'AMPRENTA_MK v1'))
    expect(bloc(STARE, 'AMPRENTA_MK v1')).toBe(bloc(MIG, 'AMPRENTA_MK v1'))
    expect(bloc(MIG, 'AMPRENTA_MK v1').length).toBeGreaterThan(1000)
  })
})

describe('20270315a marketing: forma pentru runner', () => {
  for (const [nume, t, marcaj] of [['migrare', MIG, '20270315a_marketing_drepturi_media:'], ['revenire', REV, '20270315a_marketing_drepturi_media_ROLLBACK:']]) {
    it(`${nume}: fara CR / BOM, fara BEGIN / COMMIT, garda cu marcajul exact`, () => {
      expect(t.includes(CR)).toBe(false)
      expect(t.charCodeAt(0)).not.toBe(0xfeff)
      expect(faraComentarii(t)).not.toMatch(/^\s*(BEGIN|COMMIT|ROLLBACK)\s*;/im)
      expect(t).toContain(`current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '${marcaj}' || txid_current()`)
      expect(t).toContain('SET LOCAL search_path = public, pg_temp;')
      expect(t).toContain("IF public.fn_izo_porti_lipsa() IS DISTINCT FROM '{}'::text[] THEN")
      for (const f of ['fn_izo_porti_definitii', 'fn_izo_porti_e3_definitii', 'fn_izo_porti_e3b_definitii', 'fn_izo_porti_e4_definitii', 'fn_izo_porti_e4b_definitii']) {
        expect(t).toContain(`EXECUTE format('COMMENT ON FUNCTION public.${f}() IS %L'`)
      }
    })
  }
  it('testul, starea si scriptul clonei: fara CR', () => {
    for (const p of ['supabase/tests/20270315a_marketing.test.sql', 'supabase/tests/20270315a_marketing_stare.sql', 'supabase/tests/20270315a_marketing_clona.sh']) {
      expect(brut(p).includes(CR), p).toBe(false)
    }
  })
})

describe('20270315a marketing: perimetrul', () => {
  const sql = faraComentarii(MIG)
  it('politicile noi pe storage.objects: toate marketing_media*, 2 permisive + 4 restrictive', () => {
    const pol = [...sql.matchAll(/CREATE POLICY (\w+) ON storage\.objects( AS RESTRICTIVE)?/g)]
    expect(pol.map(m => m[1]).every(p => p.startsWith('marketing_media'))).toBe(true)
    expect(pol.filter(m => m[2]).length).toBe(4)
    expect(pol.length).toBe(6)
  })
  it('functiile vechi ale modulului nu sunt atinse', () => {
    expect(sql).not.toMatch(/FUNCTION public\.marketing_(cron_tick|meta_token|cron_secret)/)
  })
  it('revenirea scoate exact functiile, politicile si trigger-ele create', () => {
    const fnMig = [...sql.matchAll(/CREATE FUNCTION public\.(\w+)\(/g)].map(m => m[1]).sort()
    const fnRev = [...faraComentarii(REV).matchAll(/DROP FUNCTION public\.(\w+)\(/g)].map(m => m[1]).sort()
    expect(fnRev).toEqual(fnMig)
    const polMig = [...sql.matchAll(/CREATE POLICY (\w+) ON/g)].map(m => m[1]).sort()
    const polRev = [...faraComentarii(REV).matchAll(/DROP POLICY (\w+) ON/g)].map(m => m[1]).sort()
    expect(polRev).toEqual(polMig)
    const polVechi = [...sql.matchAll(/DROP POLICY (\w+) ON/g)].map(m => m[1]).sort()
    const polRefacute = [...faraComentarii(REV).matchAll(/CREATE POLICY (\w+) ON/g)].map(m => m[1]).sort()
    expect(polRefacute).toEqual(polVechi)
    const trg = [...sql.matchAll(/CREATE TRIGGER (\w+)/g)].map(m => m[1]).sort()
    expect([...faraComentarii(REV).matchAll(/DROP TRIGGER (\w+)/g)].map(m => m[1]).sort()).toEqual(trg)
  })
})

describe('20270315a marketing: scrierile ecranului de azi sunt probate', () => {
  it('src/Marketing.jsx din main: scrierile directe sunt cele 9 probate (E1-E9) in testul SQL', () => {
    // sursa: ecranul de azi; o scriere noua (alt tabel, alta operatie) trebuie adaugata in testul SQL inainte de a trece aici
    const ecran = brut('src/Marketing.jsx')
    const scrieri = [...ecran.matchAll(/from\('(marketing_\w+)'\)\.(insert|update|upsert|delete)\(/g)].map(m => m[1] + '.' + m[2])
    expect(new Set(scrieri)).toEqual(new Set(['marketing_postari.insert', 'marketing_postari.update', 'marketing_santiere.upsert']))
    for (const s of ['E1', 'E2', 'E3', 'E4', 'E5', 'E6', 'E7', 'E8', 'E9']) expect(TEST).toContain(`'${s} `)
  })
})
