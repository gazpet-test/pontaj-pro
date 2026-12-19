// 20270229f_izometrie_avize_istorice (A155): testele pe TEXTUL migrației și al revenirii — gărzile runnerului, ritualul porților, drepturile,
// ordinea lock-urilor, lipsa datelor reale. Semantica (aplicare, mutanți, revenire) o probează scripts/pglite/test_izometrie_avize_istorice_local.mjs
// (PGlite) și, pe clonă, scripts/probe/proba_20270229f_avize_istorice.sh.
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { verifica, perimetru, fisiere, POARTA_REL } from '../scripts/izometrie/porti_regula.mjs'

const RAD = new URL('../', import.meta.url)
const citeste = (p) => readFileSync(new URL(p, RAD), 'utf8').replace(/\r/g, '')
const N = '20270229f_izometrie_avize_istorice'
const MIG = citeste(`supabase/migrations/${N}.sql`)
const REV = citeste(`supabase/revenire/${N}_ROLLBACK.sql`)
// fără comentariile „--” (ordinea instrucțiunilor se judecă pe cod)
const cod = (t) => t.split('\n').map((l) => l.replace(/--.*$/, '')).join('\n')
const corp = (nume) => {
  const i = MIG.indexOf(`CREATE FUNCTION public.${nume}(`)
  expect(i, nume).toBeGreaterThan(-1)
  return MIG.slice(i, MIG.indexOf('$f$;', MIG.indexOf('$f$', i) + 3))
}
const FUNCTII = ['fn_izo_avize_istorice_eticheta', 'fn_izo_avize_istorice_pachete', 'fn_izo_avize_istorice_legaturi', 'fn_izo_avize_istorice_canonic',
  'fn_izo_avize_istorice_abateri', 'fn_izo_avize_istorice_previzualizare', 'fn_izo_avize_istorice_tinta', 'fn_izo_avize_istorice_scrie',
  'fn_izo_avize_istorice_aplica', 'fn_izo_avize_istorice_revino']
const DEFINER = ['fn_izo_avize_istorice_tinta', 'fn_izo_avize_istorice_scrie', 'fn_izo_avize_istorice_aplica', 'fn_izo_avize_istorice_revino']
const spatiu = (s) => s.replace(/\s+/g, ' ')

describe('20270229f: forma livrării (runner, plafon, amprentă globală)', () => {
  it('antetul: plafonul extins + amprenta globală + manifestul; fără BEGIN / COMMIT la nivel de sus', () => {
    for (const [t, et] of [[MIG, 'migrare'], [REV, 'revenire']]) {
      expect(t.split('\n')[0], et).toContain('--plafon-tranzactie-ms 15000 --plafon-extins --amprenta-globala')
      expect(t.split('\n')[0], et).toContain('NEAPLICAT')
      expect(cod(t), et).not.toMatch(/^\s*(BEGIN|COMMIT|ROLLBACK|START TRANSACTION)\s*;/im)
      expect((t.match(/'15000\/session'/g) || []).length, et).toBe(1)
      expect(t, et).toContain('AMPRENTA_GLOBALA_LIPSA')
      expect(t, et).toContain("current_setting('transaction_isolation') IS DISTINCT FROM 'read committed'")
      expect(t, et).toContain("lower(c) LIKE 'gazpet.livrare_migrare=%'")
    }
    expect(MIG).toContain(`IS DISTINCT FROM '${N}:' || txid_current() THEN RAISE EXCEPTION '20270229f: garda start invalida'`)
    expect(MIG).toContain(`IS DISTINCT FROM '${N}:' || txid_current() THEN RAISE EXCEPTION '20270229f: garda finala invalida'`)
    expect(REV).toContain(`'${N}_ROLLBACK:' || txid_current()`)
    expect(MIG).toContain("supabase/migrations/20270229f_izometrie_avize_istorice.l15.tsv")
    expect(REV).toContain("supabase/revenire/20270229f_izometrie_avize_istorice_ROLLBACK.l15.tsv")
  })
  it('ritualul porților: PRE → schimbări → 5 ștampile calculate → POST (detectorul CI, pe ambele fișiere)', () => {
    const fs = fisiere(fileURLToPath(RAD))
    const P = perimetru(citeste(POARTA_REL), fs.filter((f) => f.cale.startsWith('migrations/')).map((f) => f.text))
    for (const t of [MIG, REV]) {
      const v = verifica(t, P)
      expect(v.atinge.length).toBeGreaterThan(0)
      expect(v.lipsa ?? []).toEqual([])
      expect(v.ok).toBe(true)
    }
  })
})

describe('20270229f: doar mașinărie generică, fără date reale', () => {
  it('nicio serie / număr de aviz / tronson / bucată reală; nicio scriere de date în migrare', () => {
    for (const t of [MIG, REV]) {
      expect(t).not.toMatch(/CJP[JT]|\bT1[23]\b|\b0{1,2}(4[5-9]|5[0-6])\b|\b264DB|\b254CA|\bSA0\d{4}/)
      // în afara corpurilor de funcții (care scriu doar la apel): nicio scriere de date la livrare
      const sus = cod(t).replace(/\$f\$[\s\S]*?\$f\$/g, '')
      expect(sus).not.toMatch(/\b(INSERT\s+INTO|UPDATE\s+public\.|DELETE\s+FROM)\b/i)
    }
    // izo_tronson_config / flux_montaj: nici citit pentru decizie, nici scris (doar amprenta „neschimbat”)
    expect(cod(MIG)).not.toMatch(/flux_montaj|izo_tronson_config/)
    expect(cod(MIG)).not.toMatch(/fn_izo_seteaza_flux|fn_izo_iesire_intern|fn_izo_iesire_cu_aviz/)
    expect(cod(MIG)).not.toMatch(/UPDATE\s+public\.izo_tronson_config/)
    expect(cod(MIG)).not.toMatch(/INSERT\s+INTO\s+public\.izo_avize_iesire/)
  })
  it('postcondiția migrației: niciun lot, niciun eveniment „izo_aviz_istoric”', () => {
    expect(MIG).toContain("EXISTS (SELECT 1 FROM public.izo_avize_istorice_loturi) OR EXISTS (SELECT 1 FROM public.magazie_bucati_evenimente e WHERE e.document_tip = 'izo_aviz_istoric')")
  })
})

describe('20270229f: staging și drepturi', () => {
  it('3 tabele cu RLS, fără politici, totul retras de la PUBLIC / anon / authenticated / service_role', () => {
    for (const t of ['loturi', 'contoare', 'randuri']) {
      expect(MIG).toContain(`CREATE TABLE public.izo_avize_istorice_${t} (`)
      expect(MIG).toContain(`ALTER TABLE public.izo_avize_istorice_${t} ENABLE ROW LEVEL SECURITY;`)
    }
    expect(MIG).toContain('REVOKE ALL ON TABLE public.izo_avize_istorice_loturi, public.izo_avize_istorice_contoare, public.izo_avize_istorice_randuri\n  FROM PUBLIC, anon, authenticated, service_role;')
    expect(cod(MIG)).not.toMatch(/CREATE\s+POLICY/i)
    expect(cod(MIG)).not.toMatch(/GRANT[^;]*\bTO\b[^;]*\b(anon|authenticated|service_role|PUBLIC)\b/i)
  })
  it('10 funcții, toate cu calea fixă; DEFINER doar tinta / scrie / aplica / revino; EXECUTE retras tuturor; scrie = owner scriitorul; tinta doar pentru scriitor', () => {
    for (const f of FUNCTII) {
      const c = corp(f)
      expect(c, f).toMatch(/SET search_path = public, pg_temp/)
      expect(/SECURITY DEFINER/.test(c.split('$f$')[0]), f).toBe(DEFINER.includes(f))
      expect(c, f).not.toMatch(/\bEXECUTE\b(?!\s+format\('COMMENT)/)   // fără SQL dinamic (închiderea porții E2)
    }
    const rev = MIG.slice(MIG.indexOf('REVOKE ALL ON FUNCTION public.fn_izo_avize_istorice_eticheta'), MIG.indexOf('DO $proprietar$'))
    for (const f of FUNCTII) expect(rev, f).toContain(`public.${f}(`)
    expect(rev).toContain('FROM PUBLIC, anon, authenticated, service_role;')
    const pr = MIG.slice(MIG.indexOf('DO $proprietar$'), MIG.indexOf('END $proprietar$'))
    expect(pr.indexOf('GRANT CREATE ON SCHEMA public TO izo_registru_writer')).toBeLessThan(pr.indexOf('OWNER TO izo_registru_writer'))
    expect(pr.indexOf('OWNER TO izo_registru_writer')).toBeLessThan(pr.indexOf('REVOKE CREATE ON SCHEMA public FROM izo_registru_writer'))
    expect(pr).toContain('SET LOCAL ROLE izo_registru_writer;\n  GRANT EXECUTE ON FUNCTION public.fn_izo_avize_istorice_scrie(uuid, bigint, text) TO postgres;\n  RESET ROLE;')
    expect(MIG).toContain('GRANT EXECUTE ON FUNCTION public.fn_izo_avize_istorice_tinta(uuid, bigint, text) TO izo_registru_writer;')
    expect((cod(MIG).match(/GRANT EXECUTE/g) || []).length).toBe(2)
    // postcondiția: allowlist pe ACL (aclexplode), nu doar has_function_privilege
    expect(MIG).toContain("pg_get_userbyid(a.grantee) NOT IN ('postgres', pg_get_userbyid(p.proowner))")
  })
})

describe('20270229f: identitate, idempotență, tot sau nimic', () => {
  it('cale administrativă: session_user = postgres în aplica / revino / scrie (nu current_user în DEFINER, nu parametri, nu GUC)', () => {
    for (const f of ['fn_izo_avize_istorice_aplica', 'fn_izo_avize_istorice_revino']) {
      expect(corp(f), f).toContain("IF session_user IS DISTINCT FROM 'postgres' THEN RAISE EXCEPTION 'fara_drept' USING ERRCODE = '42501'; END IF;")
    }
    expect(corp('fn_izo_avize_istorice_scrie')).toContain("IF session_user IS DISTINCT FROM 'postgres' OR current_user IS DISTINCT FROM 'izo_registru_writer' THEN")
  })
  it('sha256: recalculat din staging DUPĂ lock, comparat cu parametrul ȘI cu cel declarat; lotul = cheia de intenție (duplicat = rezultatul anterior)', () => {
    for (const f of ['fn_izo_avize_istorice_aplica', 'fn_izo_avize_istorice_revino']) {
      const c = cod(corp(f))
      const lock = c.indexOf('FOR UPDATE NOWAIT'), calc = c.indexOf("v_sha := encode(sha256(convert_to(public.fn_izo_avize_istorice_canonic(p_lot), 'UTF8')), 'hex');")
      expect(lock, f).toBeGreaterThan(-1)
      expect(calc, f).toBeGreaterThan(lock)
      expect(c, f).toContain('IF v_sha IS DISTINCT FROM p_sha OR v_sha IS DISTINCT FROM v_l.sha256 THEN RAISE EXCEPTION')
      expect(c, f).toContain("p_sha !~ '^[0-9a-f]{64}$'")
      expect(c, f).toContain("'duplicat', true")
    }
  })
  it('aplica: preflight-ul (abaterile) DUPĂ toate lock-urile și ÎNAINTEA primei scrieri; postcondiții după', () => {
    const c = cod(corp('fn_izo_avize_istorice_aplica'))
    const ab = c.indexOf('FROM public.fn_izo_avize_istorice_abateri(p_lot)'), scr = c.indexOf('public.fn_izo_avize_istorice_scrie(')
    expect(c.lastIndexOf('NOWAIT', ab)).toBeGreaterThan(c.indexOf('LOCK TABLE public.magazie_bucati'))
    expect(ab).toBeGreaterThan(c.lastIndexOf('FOR UPDATE NOWAIT', scr))
    expect(scr).toBeGreaterThan(ab)
    expect(c.indexOf("RAISE EXCEPTION 'postconditie'")).toBeGreaterThan(scr)
    expect(c).toContain("RAISE EXCEPTION 'abateri")
  })
  it('previzualizarea folosește ACEEAȘI funcție de abateri (L19) și nu scrie nimic', () => {
    const c = cod(corp('fn_izo_avize_istorice_previzualizare'))
    expect(c).toContain('public.fn_izo_avize_istorice_abateri(p_lot)')
    expect(c).toMatch(/LANGUAGE sql STABLE/)
    expect(c).not.toMatch(/\b(INSERT|UPDATE|DELETE)\b/)
  })
})

describe('20270229f: ordinea lock-urilor (L01 / L06) — aceeași în aplica și revino, totul fără așteptare', () => {
  // Jakarinos r1 P1-1: fiecare tabel direct în modul final (scrise: SHARE ROW EXCLUSIVE / ROW EXCLUSIVE; citite: SHARE; referite: ROW SHARE)
  const PASI = [
    'pg_try_advisory_xact_lock_shared(hashtext(\'gazpet.livrare_migrare\'))',
    'public.fn_izo_porti_lipsa()',
    'LOCK TABLE public.izo_avize_istorice_loturi, public.izo_avize_istorice_contoare, public.izo_avize_istorice_randuri IN SHARE ROW EXCLUSIVE MODE NOWAIT',
    'FROM public.izo_avize_istorice_loturi l WHERE l.id = p_lot FOR UPDATE NOWAIT',
    'LOCK TABLE public.magazie_bucati, public.izo_avize_serii IN SHARE ROW EXCLUSIVE MODE NOWAIT',
    'LOCK TABLE public.magazie_bucati_evenimente, public.magazie_bucati_miscari IN ROW EXCLUSIVE MODE NOWAIT',
    'LOCK TABLE public.izo_avize_iesire, public.izo_rezervari, public.izo_declaratii, public.izo_bucati_declarate, public.izo_suduri_capete, public.executie_pachete_lansare, public.executie_tevi IN SHARE MODE NOWAIT',
    'LOCK TABLE public.executie_proiecte, public.executie_tronsoane, public.logistica_depozite, public.izo_proiect_config, public.izo_documente_intrare IN ROW SHARE MODE NOWAIT',
    'pg_try_advisory_xact_lock(73010, v_l.proiect_id::integer)',
    'FROM public.executie_proiecte p WHERE p.id = v_l.proiect_id FOR SHARE NOWAIT',
    'ORDER BY t.id FOR SHARE NOWAIT',
    'ORDER BY d.id FOR SHARE NOWAIT',
  ]
  for (const f of ['fn_izo_avize_istorice_aplica', 'fn_izo_avize_istorice_revino']) {
    it(f, () => {
      const c = spatiu(cod(corp(f)))
      expect(corp(f)).toContain("SET lock_timeout TO '1s'")
      let p = -1
      for (const s of PASI) { const i = c.indexOf(s); expect(i, s).toBeGreaterThan(p); p = i }
      if (f.endsWith('aplica')) {
        const s = c.indexOf('ORDER BY s.depozit_id FOR UPDATE NOWAIT'); expect(s).toBeGreaterThan(p); p = s
      }
      expect(c.indexOf('ORDER BY b.id FOR UPDATE NOWAIT')).toBeGreaterThan(p)
      // nicio așteptare: niciun lock consultativ blocant, orice FOR UPDATE / FOR SHARE / LOCK cu NOWAIT
      expect(c).not.toMatch(/pg_advisory_xact_lock(_shared)?\(/)
      for (const m of c.matchAll(/\b(FOR (?:UPDATE|SHARE)|LOCK TABLE)\b[^;]*;/g)) expect(m[0], m[0]).toMatch(/NOWAIT/)
    })
  }
  it('comentariul cu ordinea lock-urilor stă deasupra funcțiilor care blochează mai multe tabele', () => {
    expect(MIG).toContain('-- Ordinea lock-urilor (L01 / L06), aceeași în aplicare și în revenire, TOATE fără așteptare (NOWAIT / try)')
  })
  it('scrie: fără JSON liber (lot, bucată, operație); ținta din fn_izo_avize_istorice_tinta; CAS pe rândul întreg; marcajul pus și golit', () => {
    const c = cod(corp('fn_izo_avize_istorice_scrie'))
    expect(MIG).toContain('CREATE FUNCTION public.fn_izo_avize_istorice_scrie(p_lot uuid, p_bucata bigint, p_op text) RETURNS jsonb')
    expect(c).toContain('v_t := public.fn_izo_avize_istorice_tinta(p_lot, p_bucata, p_op);')
    expect(c.indexOf('fn_izo_avize_istorice_tinta(')).toBeLessThan(c.indexOf("set_config('izo.registru_tx', txid_current()::text, true)"))
    expect(c).toContain("PERFORM set_config('izo.registru_tx', txid_current()::text, true);")
    expect(c).toContain("PERFORM set_config('izo.registru_tx', '', true);")
    expect(c).toContain("IF NOT FOUND OR to_jsonb(v_b) IS DISTINCT FROM v_t -> 'inainte' THEN RAISE EXCEPTION 'bucata_schimbata'; END IF;")
    expect(c).toContain('WHERE b.id = p_bucata AND b.server_ver = v_b.server_ver;')
    expect((c.match(/INSERT INTO public\.magazie_bucati_evenimente/g) || []).length).toBe(1)
    expect((c.match(/INSERT INTO public\.magazie_bucati_miscari/g) || []).length).toBe(1)
    expect(c).toContain("'izo_aviz_istoric'")
    expect(c).toContain('v_b.lungime_mm, to_jsonb(v_b), v_dupa')
    expect(c).toContain("'tranzitie_invalida'")
  })
  it('tinta: contextul aplicării (marcajul tranzacției + lock-ul exclusiv al proiectului ținut de sesiune), sha256, abaterile bucății, legăturile la revenire', () => {
    const c = spatiu(cod(corp('fn_izo_avize_istorice_tinta')))
    expect(c).toContain("IF current_setting('izo.avize_istorice_ctx', true) IS DISTINCT FROM txid_current()::text || '|' || p_lot::text || '|' || p_op THEN")
    expect(c).toContain("k.locktype = 'advisory' AND k.pid = pg_backend_pid() AND k.granted AND k.mode = 'ExclusiveLock' AND k.classid = 73010")
    expect(c).toContain("IS DISTINCT FROM v_l.sha256 THEN RAISE EXCEPTION 'sha_diferit'")
    expect(c).toContain('FROM public.fn_izo_avize_istorice_abateri(p_lot, p_bucata) a')
    expect(c).toContain("RAISE EXCEPTION 'legaturi_schimbate_dupa_import'")
    expect(c).toContain("p_op NOT IN ('aplica','revino')")
    for (const f of ['fn_izo_avize_istorice_aplica', 'fn_izo_avize_istorice_revino']) {
      const a = spatiu(cod(corp(f)))
      expect(a, f).toContain("PERFORM set_config('izo.avize_istorice_ctx', txid_current()::text || '|' || p_lot::text || '|")
      expect(a, f).toContain("PERFORM set_config('izo.avize_istorice_ctx', '', true);")
    }
    expect(spatiu(cod(corp('fn_izo_avize_istorice_revino')))).toContain("IS DISTINCT FROM (v_l.rezultat -> 'legaturi' ->> v_r.bucata_id::text)")
    expect(spatiu(cod(corp('fn_izo_avize_istorice_aplica')))).toContain("'legaturi', v_leg")
  })
})

describe('20270229f: abaterile (o singură definiție) acoperă cerințele A155', () => {
  const c = cod(corp('fn_izo_avize_istorice_abateri'))
  for (const cod_ of ['lot_lipsa', 'lot_gol', 'proiect_nivel', 'rand_alt_tip', 'contoare_serii', 'contor_schimbat:', 'numar_emis_erp:', 'numere_neconsecutive:', 'aviz_incoerent',
    'bucata_lipsa', 'proiect', 'tip', 'serie', 'stare', 'depozit', 'tronson', 'locatie', 'aviz', 'legata_in_fisa', 'descendenti', 'sudura', 'declaratie', 'rezervata',
    'aviz_erp', 'tronson_nou', 'pachete', 'pachet_alt_tronson', 'pachet_aprobat', 'data_viitoare', 'serie_aviz', 'serie_depozit', 'aviz_folosit', 'depozit_invalid',
    'fara_pv', 'instantaneu_incomplet', 'aviz_peste_contor', 'serie_schimbata']) {
    it(cod_, () => expect(c).toContain(`'${cod_}`))
  }
  it('B: orice pachet care nu e ciornă exclude bucata; datele zilei în Europe/Bucharest', () => {
    expect(c).toContain("split_part(x.p, ':', 3) <> 'draft'")
    expect(c).toContain("(now() AT TIME ZONE 'Europe/Bucharest')::date")
  })
})

describe('20270229f revenirea codului', () => {
  const c = cod(REV)
  it('lock-ul ÎNAINTEA verificării „fără date” (L14), NOWAIT; refuz cu loturi / rânduri / contoare / evenimente', () => {
    const lk = c.indexOf('LOCK TABLE public.izo_avize_istorice_loturi, public.izo_avize_istorice_contoare, public.izo_avize_istorice_randuri IN ACCESS EXCLUSIVE MODE NOWAIT;')
    expect(lk).toBeGreaterThan(-1)
    expect(c.indexOf('LOCK TABLE public.magazie_bucati_evenimente IN SHARE MODE NOWAIT;')).toBeGreaterThan(lk)
    expect(c.indexOf('DO $date$')).toBeGreaterThan(lk)
    expect(c).toContain("e.document_tip = 'izo_aviz_istoric'")
    expect(c).toContain('IF v_l + v_r + v_c + v_e > 0 THEN')
  })
  it('scoate tot ce a creat migrarea: 10 funcții (scrie ca owner-ul ei) și 3 tabele; postcondiția: nimic rămas', () => {
    for (const f of FUNCTII.filter((x) => x !== 'fn_izo_avize_istorice_scrie')) expect(c).toMatch(new RegExp(`DROP FUNCTION public\\.${f}\\(`))
    expect(c).toContain('SET LOCAL ROLE izo_registru_writer;\n  DROP FUNCTION public.fn_izo_avize_istorice_scrie(uuid, bigint, text);\n  RESET ROLE;')
    for (const t of ['loturi', 'contoare', 'randuri']) expect(c).toContain(`DROP TABLE public.izo_avize_istorice_${t};`)
    expect(c).toContain("RAISE EXCEPTION '20270229f revenire post: obiecte ramase'")
  })
})
