// Verificări STATICE ale migrărilor 20270302a / 20270302b (FleetLink faza 1) și ale revenirilor: gărzile runnerului, ordinea lock-urilor,
// constantele md5 (migrare ↔ revenire), paritatea funcție edge ↔ BD (codurile de eroare, cheile rezultatului, regula seriei), publicarea
// funcției (NO_JWT). Comportamentul (aplicare, drepturi, judecata citirilor, revenire, mutanți): scripts/pglite/test_logistica_fleetlink_local.mjs;
// pe clonă: scripts/probe/proba_20270302a_fleetlink.sh.
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const cale = p => fileURLToPath(new URL('../' + p, import.meta.url))
const citeste = p => readFileSync(cale(p), 'utf8').replace(/\r/g, '')
const A = '20270302a_logistica_fleetlink', B = '20270302b_logistica_fleetlink_cron'
const MIG = citeste(`supabase/migrations/${A}.sql`), REV = citeste(`supabase/revenire/${A}_ROLLBACK.sql`)
const MIGB = citeste(`supabase/migrations/${B}.sql`), REVB = citeste(`supabase/revenire/${B}_ROLLBACK.sql`)
const EDGE = citeste('supabase/functions/_shared/fleetlink.mjs'), INDEX = citeste('supabase/functions/fleetlink-sync/index.ts')
const DEPLOY = citeste('.github/workflows/deploy-edge-function.yml')
const MD5_VECHI = 'f4abd58fbf7db4c9da09eb17300e5a78', MD5_NOU = '23e99915a1f99c1356e70260d041d10a'
// ce vede runner-ul la nivel superior: fără comentarii, literali și corpuri $tag$…$tag$
const nivelSuperior = t => {
  let s = '', i = 0
  while (i < t.length) {
    if (t.startsWith('--', i)) { const j = t.indexOf('\n', i); i = j < 0 ? t.length : j; continue }
    const m = /^\$([A-Za-z_][A-Za-z0-9_]*)?\$/.exec(t.slice(i))
    if (m) { const j = t.indexOf(m[0], i + m[0].length); i = j + m[0].length; s += ' $corp$ '; continue }
    if (t[i] === "'") { const j = t.indexOf("'", i + 1); i = j + 1; s += " 'lit' "; continue }
    s += t[i++]
  }
  return s
}
const poz = (t, s) => { const i = t.indexOf(s); if (i < 0) throw new Error('lipsește: ' + s); return i }
const corp = (t, semnatura) => { const i = poz(t, semnatura); const a = t.indexOf('$fn$', i) + 4; return t.slice(a, t.indexOf('$fn$', a)) }
const fnInchide = corp(MIG, 'CREATE FUNCTION public.fn_fleetlink_rulare_inchide(')
const fnPorneste = corp(MIG, 'CREATE FUNCTION public.fn_fleetlink_rulare_porneste(')

describe('20270302a / b — gărzile runnerului, tranzacția, preflight-ul sub lock', () => {
  it('fără BEGIN / COMMIT / ROLLBACK la nivel superior; antet NEAPLICAT; marcajul legat de txid la început și la final', () => {
    for (const [t, n] of [[MIG, A], [REV, A + '_ROLLBACK'], [MIGB, B], [REVB, B + '_ROLLBACK']]) {
      expect(nivelSuperior(t)).not.toMatch(/\b(BEGIN|COMMIT|ROLLBACK|START\s+TRANSACTION|SAVEPOINT)\b\s*;/i)
      expect(t.split('\n')[0]).toMatch(/NEAPLICAT\. Runner: scripts\/livrare_migrare\.sh/)
      expect(t.split(`current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '${n}:' || txid_current()`).length - 1).toBe(2)
      expect(t).toContain("IF current_user IS DISTINCT FROM 'postgres'")
    }
  })
  it('versiunile (runner-ul derivă versiunea din nume): a = 20270302100000 / 100001, b = 20270302100100 / 100101', () => {
    expect(MIG.split('\n')[0]).toMatch(/^-- Version 20270302100000\./)
    expect(REV.split('\n')[0]).toMatch(/Versiunea 20270302100001\./)
    expect(MIGB.split('\n')[0]).toMatch(/^-- Version 20270302100100\./)
    expect(REVB.split('\n')[0]).toMatch(/Versiunea 20270302100101\./)
  })
  it('ordinea în migrare: lock DOAR pe view (ALTER VIEW … OWNER) → LOCK telemetria → md5 / constrângeri / trigger-e verificate → abia apoi DDL', () => {
    const v = poz(MIG, 'ALTER VIEW public.v_logistica_alerte_globale OWNER TO postgres;')
    const t = poz(MIG, 'LOCK TABLE public.logistica_telemetrie_zilnica IN ACCESS EXCLUSIVE MODE;')
    const m = poz(MIG, `md5(pg_get_viewdef('public.v_logistica_alerte_globale'::regclass, true)) IS DISTINCT FROM '${MD5_VECHI}'`)
    const d = poz(MIG, 'ALTER TABLE public.logistica_telemetrie_zilnica DROP CONSTRAINT')
    expect(v).toBeLessThan(t); expect(t).toBeLessThan(m); expect(m).toBeLessThan(d)
    expect(d).toBeLessThan(poz(MIG, 'CREATE TABLE public.logistica_fleetlink_rulari'))
    expect(nivelSuperior(MIG)).not.toMatch(/LOCK\s+TABLE\s+public\.v_logistica_alerte_globale/i)   // ar bloca recursiv tabelele view-ului
    expect(MIG).toContain("md5(replace(p.prosrc, chr(13), '')) = '4dd19f90f3117ab5898dd0f9acaa74b5'")
  })
  it('constantele md5: vechiul (preflight migrare = postcondiția revenirii) și noul (postcondiția migrării = preflight-ul revenirii)', () => {
    expect(MIG.split(MD5_VECHI).length - 1).toBeGreaterThanOrEqual(2)
    expect(MIG).toContain(`IF md5(v_def) IS DISTINCT FROM '${MD5_NOU}'`)
    expect(REV).toContain(`md5(pg_get_viewdef('public.v_logistica_alerte_globale'::regclass, true)) IS DISTINCT FROM '${MD5_NOU}'`)
    expect(REV).toContain(`md5(pg_get_viewdef('public.v_logistica_alerte_globale'::regclass, true)) IS DISTINCT FROM '${MD5_VECHI}'`)
  })
  it('revenirea: lock înaintea verificării „fără date” (L14), refuz cu rulări / citiri / telemetrie fleetlink, refuz cât timp cronul există', () => {
    const l = poz(REV, 'LOCK TABLE public.logistica_telemetrie_zilnica, public.logistica_fleetlink_rulari, public.logistica_fleetlink_citiri IN ACCESS EXCLUSIVE MODE;')
    expect(l).toBeLessThan(poz(REV, 'SELECT count(*) INTO v_r FROM public.logistica_fleetlink_rulari;'))
    expect(REV).toContain("IF v_r > 0 OR v_c > 0 OR v_t > 0 THEN")
    expect(REV).toContain("EXECUTE 'SELECT EXISTS (SELECT 1 FROM cron.job WHERE jobname = $1)' INTO v_cron USING 'fleetlink_sync';")
    expect(poz(REV, 'DO $date$')).toBeLessThan(poz(REV, 'DROP TABLE public.logistica_fleetlink_citiri;'))
  })
})

describe('20270302a — RPC-urile: lock-uri (L06), identitate (L08), atomic (L02), idempotență (L04)', () => {
  it('ambele RPC-uri: advisory global ÎNAINTEA oricărei citiri / scrieri; închiderea: rularea FOR UPDATE, apoi CAS pe stare = in_curs', () => {
    const adv = "pg_advisory_xact_lock(hashtextextended('logistica_fleetlink', 0))"
    expect(poz(fnPorneste, adv)).toBeLessThan(poz(fnPorneste, 'UPDATE public.logistica_fleetlink_rulari'))
    expect(poz(fnInchide, adv)).toBeLessThan(poz(fnInchide, 'FROM public.logistica_fleetlink_rulari r WHERE r.id = p_rulare FOR UPDATE'))
    expect(fnInchide.split("WHERE r.id = p_rulare AND r.stare = 'in_curs'").length - 1).toBe(3)
    expect(fnInchide).toContain("ORDER BY CASE WHEN g.n = 1 THEN g.id END NULLS LAST, x.serie, x.citit_la, x.ore")
  })
  it('r2: activele candidate blocate O dată, în ordinea id-ului, ÎNAINTEA scrierilor; asocierea reverificată sub lock; legarea doar pe cele blocate', () => {
    const l = poz(fnInchide, 'ORDER BY la.id FOR NO KEY UPDATE) x;')
    expect(l).toBeLessThan(poz(fnInchide, 'IF v_acum IS DISTINCT FROM v_blocate THEN'))
    expect(poz(fnInchide, 'IF v_acum IS DISTINCT FROM v_blocate THEN')).toBeLessThan(poz(fnInchide, 'FOR c IN'))
    expect(fnInchide).toContain("WHERE la.id = ANY (v_blocate) AND la.vandut IS NOT TRUE),")
    expect(fnInchide.indexOf('INSERT INTO public.logistica_fleetlink_citiri')).toBeGreaterThan(l)
    // importul EvoGPS ia activele în aceeași ordine (crescător după activ, apoi zi)
    const evo = citeste('src/ImportEvoGPSModal.jsx')
    expect(evo).toContain(".sort((a, b) => (Number(a.asset_id) - Number(b.asset_id)) || String(a.data).localeCompare(String(b.data)))")
  })
  it('r2: toată validarea rezultatului e într-o subtranzacție (o conversie care aruncă = rezultat_invalid, rularea se închide)', () => {
    const b = poz(fnInchide, '-- ── forma rezultatului')
    const e = poz(fnInchide, "EXCEPTION WHEN OTHERS THEN\n    v_err := 'rezultat_invalid'; v_eroare_edge := NULL;")
    expect(b).toBeLessThan(e)
    expect(fnInchide.slice(b, e)).toContain("(e ->> 'citit_la')::timestamptz")
    expect(e).toBeLessThan(poz(fnInchide, 'IF v_err IS NULL AND v_eroare_edge IS NOT NULL THEN'))
    expect(citeste('src/logisticaFleetlink/FleetlinkButon.jsx')).toContain('useEffect(() => { montat.current = true; return () => { montat.current = false } }, [])')
  })
  it('butonul: dreptul reverificat în BD pe contul trimis de funcția edge; poate_porni() = auth.uid()', () => {
    expect(fnPorneste).toContain("IF p_apelant = 'buton' AND public.fn_fleetlink_drept(p_user) IS NOT TRUE THEN")
    expect(corp(MIG, 'CREATE FUNCTION public.fn_fleetlink_poate_porni(')).toContain('public.fn_fleetlink_drept(auth.uid())')
    expect(MIG).toContain('GRANT EXECUTE ON FUNCTION public.fn_fleetlink_rulare_porneste(text, uuid), public.fn_fleetlink_rulare_inchide(bigint, jsonb) TO service_role;')
    expect(MIG).toContain('GRANT EXECUTE ON FUNCTION public.fn_fleetlink_poate_porni() TO authenticated;')
  })
  it('scrierea în telemetrie e în subtranzacție (EXCEPTION → scriere_bd, nimic scris) și nu coboară orele (WHERE pe upsert + ROW_COUNT)', () => {
    expect(fnInchide).toContain("EXCEPTION WHEN OTHERS THEN\n      v_err := 'scriere_bd'; v_sqlstate := SQLSTATE;")
    expect(fnInchide).toContain('WHERE t.ore_motor_secunde IS NULL OR t.ore_motor_secunde <= EXCLUDED.ore_motor_secunde;')
    expect(MIG).toContain('CREATE UNIQUE INDEX ux_lfc_serie_moment ON public.logistica_fleetlink_citiri (serie, citit_la);')
  })
})

describe('paritatea funcția edge ↔ BD (L19)', () => {
  const coduriSql = t => [...t.matchAll(/'([a-z_]+)'/g)].map(m => m[1])
  it('codurile de eroare trimise de funcția edge = lista albă din fn_fleetlink_rulare_inchide; CHECK-ul jurnalului = ele + cele de BD', () => {
    const edge = new Set([...EDGE.matchAll(/eroare: '([a-z_]+)'/g)].map(m => m[1]))
    const lista = fnInchide.slice(poz(fnInchide, "(p_rezultat ->> 'eroare') NOT IN ("), poz(fnInchide, "'eroare_interna')") + 18)
    expect(new Set(coduriSql(lista.slice(lista.indexOf('NOT IN'))))).toEqual(edge)
    const chk = MIG.slice(poz(MIG, 'CONSTRAINT ck_lfr_eroare CHECK ('), poz(MIG, 'CONSTRAINT ck_lfr_sqlstate'))
    const dinCheck = new Set(coduriSql(chk).filter(c => !['eroare'].includes(c)))
    expect(dinCheck).toEqual(new Set([...edge, 'rezultat_invalid', 'scriere_bd']))
  })
  it('cheile rezultatului trimis de funcția edge ⊆ cheile acceptate de BD; regula seriei = aceeași expresie', () => {
    const acceptate = coduriSql(fnInchide.slice(poz(fnInchide, 'WHERE k NOT IN ('), poz(fnInchide, "'citiri')) THEN") + 9))
    for (const k of ['eroare', 'http_status', 'pagini', 'utilaje_citite', 'fara_ore', 'invalide', 'campuri', 'citiri']) expect(acceptate).toContain(k)
    expect(EDGE).toContain("return { eroare: null, pagini: f.pagini, utilaje_citite: f.echipamente.length, fara_ore: x.fara_ore, invalide: x.invalide, campuri: x.campuri, citiri: x.citiri }")
    expect(EDGE).toContain('const SERIE = /^[A-Za-z0-9][A-Za-z0-9._/-]{0,63}$/')
    expect(MIG).toContain("CASE WHEN x ~ '^[A-Za-z0-9][A-Za-z0-9._/-]{0,63}$' THEN upper(x) END")
    expect(EDGE).toContain('const SPATII = /[\\t\\n\\v\\f\\r ]+/g')
    expect(MIG).toContain("'[' || chr(32) || chr(9) || chr(10) || chr(11) || chr(12) || chr(13) || ']+'")
  })
})

describe('publicarea și cronul', () => {
  it('fleetlink-sync e în NO_JWT (cronul nu are JWT); poarta din cod: secretul intern injectat din poartaIntern.ts', () => {
    expect(DEPLOY).toMatch(/^\s*NO_JWT=".* fleetlink-sync .*"/m)
    expect(INDEX).toContain("import { esteApelIntern } from '../_shared/poartaIntern.ts'")
    expect(INDEX).toContain("import { handler } from '../_shared/fleetlink.mjs'")
    expect(INDEX).not.toMatch(/console\.(log|error)/)
  })
  it('20270302b: un singur job zilnic, 06:20 iarna (04:20 UTC), după o rulare manuală reușită; revenirea îl scoate', () => {
    expect(MIGB).toContain("SELECT cron.schedule('fleetlink_sync', '20 4 * * *', $cmd$SELECT net.http_post(url := 'https://dxczwkbciseqniprspcu.supabase.co/functions/v1/fleetlink-sync'")
    expect(MIGB).toContain("(SELECT s.decrypted_secret FROM vault.decrypted_secrets s WHERE s.name = 'INTERN_EDGE_SECRET')")
    expect(MIGB).toContain("WHERE r.apelant = 'buton' AND r.stare = 'ok'")
    expect(REVB).toContain("SELECT cron.unschedule('fleetlink_sync');")
  })
})
