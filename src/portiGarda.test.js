// Garda porților în runner (runda 21) + alarma porților (20270309a) — refacerea PR #1378.
// Static (fără BD): paritatea evaluării runner ↔ migrare (L19), amprentele corpurilor (migrare = revenire = calculate aici),
// ordinea pașilor în runner, drepturile din migrare, revenirea, sursa „Porți de siguranță” din Administrator.
// Forma livrării (psql fals): scripts/test_livrare_porti.sh, rulat aici dacă există bash.
// Semantica pe PostgreSQL 17 real: scripts/probe/proba_porti_garda_pg17_local.sh (local, efemer; pe clonă o rulează coordonatoarea).
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { alertePorti, modulPoarta, SURSE_ADMIN, SELECT_ADMIN, areAccesSursa, incarcaSursaAdmin } from './adminAlerte.js'

const citeste = rel => readFileSync(new URL('../' + rel, import.meta.url), 'utf8').replace(/\r/g, '')
const LIB = citeste('scripts/livrare_porti.sh')
const RUN = citeste('scripts/livrare_migrare.sh')
const MIG = citeste('supabase/migrations/20270309a_porti_alarma.sql')
const REV = citeste('supabase/revenire/20270309a_porti_alarma_ROLLBACK.sql')
const md5 = s => createHash('md5').update(s, 'utf8').digest('hex')
const RE = LIB.match(/^PORTI_RE='([^']+)'$/m)?.[1]
// corpul din bibliotecă, expandat ca în bash (ghilimelele scăpate + $PORTI_RE); nimic altceva nu se expandează în el
const corpLib = () => {
  const a = LIB.indexOf('PORTI_EVAL_CORP="') + 'PORTI_EVAL_CORP="'.length, b = LIB.indexOf('\nEND\n"', a) + '\nEND\n'.length
  const brut = LIB.slice(a, b)
  expect(brut.replaceAll('$PORTI_RE', '').includes('$')).toBe(false)
  expect(brut.replaceAll('\\"', '').includes('\\')).toBe(false)
  return brut.replaceAll('\\"', '"').replaceAll('$PORTI_RE', RE)
}
const corpMig = nume => {
  const i = MIG.indexOf(`CREATE FUNCTION public.${nume}()`)
  expect(i, nume).toBeGreaterThan(0)
  const a = MIG.indexOf('AS $fn$', i) + 'AS $fn$'.length
  return MIG.slice(a, MIG.indexOf('$fn$;', a))
}

describe('garda porților — o singură definiție (L19)', () => {
  it('tiparul porților: ancorat, prinde porțile reale, nu prinde funcțiile vecine', () => {
    expect(RE).toBe('^fn_[a-z0-9]+_porti(_[a-z0-9]+)?_lipsa(_[a-z0-9]+)?$')
    const r = new RegExp(RE)
    for (const da of ['fn_izo_porti_lipsa', 'fn_izo_porti_e3_lipsa', 'fn_izo_porti_e3b_lipsa', 'fn_izo_porti_e4_lipsa', 'fn_izo_porti_e4b_lipsa',
      'fn_portal_porti_lipsa', 'fn_portal_porti_lipsa_1b', 'fn_portal_porti_lipsa_f1', 'fn_portal_porti_lipsa_f1c', 'fn_portal_porti_lipsa_erp', 'fn_probe_porti_lipsa'])
      expect(r.test(da), da).toBe(true)
    for (const nu of ['fn_izo_porti_definitii', 'fn_izo_porti_e3_definitii', 'fn_porti_lipsa', 'fn_porti_lipsa_fara_modul', 'fn_porti_verifica', 'fn_porti_evalueaza',
      'fn_porti_alerte', 'fn_izo_porti_lipsa_detaliu_x_y', 'xfn_izo_porti_lipsa', 'fn_izo_porti_lipsa ', 'fn_Izo_porti_lipsa'])
      expect(r.test(nu), nu).toBe(false)
  })
  it('evaluarea din migrare = evaluarea din runner, octet cu octet; tiparul din CHECK = același', () => {
    expect(corpMig('fn_porti_evalueaza')).toBe(corpLib())
    expect(MIG).toContain(`CONSTRAINT porti_stare_functie_ck CHECK (functie ~ '${RE}')`)
    // aceeași semnătură / mod: STABLE, INVOKER, search_path fix
    expect(MIG).toContain('CREATE FUNCTION public.fn_porti_evalueaza() RETURNS TABLE (functie text, element text)\nLANGUAGE plpgsql STABLE SET search_path = pg_catalog, pg_temp AS $fn$')
    expect(LIB).toContain("RETURNS TABLE (functie text, element text)\\n' \"$T\"\n  printf 'LANGUAGE plpgsql STABLE SET search_path = pg_catalog, pg_temp AS")
  })
  it('amprentele corpurilor: postcondiția migrării = verificarea revenirii = calculate din fișier', () => {
    for (const f of ['fn_porti_evalueaza', 'fn_porti_verifica', 'fn_porti_alerte']) {
      const linie = `WHERE p.oid = 'public.${f}()'::regprocedure) IS DISTINCT FROM '${md5(corpMig(f))}'`
      expect(MIG, f).toContain(linie)
      expect(REV, f).toContain(linie)
    }
    expect(MIG + REV).not.toMatch(/'MD5_[A-Z]+'/)
  })
})

describe('runnerul — runda 21 (garda porților)', () => {
  const cod = t => t.replace(/^\s*#.*$/gm, '')
  it('biblioteca se încarcă MEREU, înaintea copiei / conexiunii; excepția validată local (refuz 2)', () => {
    const i = RUN.indexOf('. "$LIB_PORTI"')
    expect(i).toBeGreaterThan(0)
    expect(i).toBeLessThan(RUN.indexOf('DIR="$(mktemp -d)"'))
    expect(RUN).toContain('PORTI_MSG="$(porti_optiuni_ok "$PORTI_PERM" "$PORTI_MOTIV" 2>&1)" || refuz 2 "$PORTI_MSG"')
    // nicio condiție în jurul încărcării (garda nu se poate sări)
    expect(RUN.slice(RUN.lastIndexOf('\n', RUN.indexOf('LIB_PORTI="')), i)).not.toMatch(/\bif\b/)
    expect(cod(RUN)).not.toMatch(/--fara-porti|--sari-porti|PORTI_OFF/)
  })
  it('fără plafon: fotografia după 1_pre, comparația imediat după copie, ambele în --single-transaction (și pe calea L15)', () => {
    expect(RUN).toContain('-f "$DIR/0_prolog.sql" -f "$DIR/1_pre.sql" -f "$P_INA" -f "$COPIE" -f "$DIR/4_porti_dupa.sql" -f "$DIR/3_inreg.sql" "${CONN[@]}"')
    expect(RUN).toContain('-f "$DIR/0_prolog.sql" -f "$DIR/1_pre.sql" -f "$P_INA" -f "$DIR/2_ag_inainte.sql" -f "$COPIE" -f "$DIR/4_porti_dupa.sql" -f "$DIR/3_inreg.sql" -f "$DIR/4_ag_dupa.sql" "${CONN[@]}"')
    expect(RUN).toContain('else P_INA="$DIR/2_porti_inainte.sql"; porti_inainte_sql "$TAG_P" tranzactie > "$P_INA"')
  })
  it('cu plafon: fotografia în tranzacția ei, ÎNAINTEA SET-ului de sesiune (nu consumă plafonul); pasul după în mesajul unic, după copie', () => {
    expect(RUN).toContain('"$PSQL" -X -q -v ON_ERROR_STOP=1 -f "$P_INA" -f "$DIR/00_sesiune.sql" -f "$DIR/5_mesaj.sql" -f "$DIR/9_reset.sql" "${CONN[@]}"')
    expect(RUN).toContain('if [ -n "$PLAFON_MS" ]; then P_INA="$DIR/01_porti_inainte.sql"; porti_inainte_sql "$TAG_P" separat > "$P_INA"')
    expect(RUN).toContain('{ cat "$COPIE"; lm_sep; cat "$DIR/4_porti_dupa.sql"; cat "$DIR/3_inreg.sql";')
    const sep = LIB.slice(LIB.indexOf('    separat)'), LIB.indexOf('    *) echo "porti_inainte_sql'))
    expect(sep.indexOf("printf 'SET transaction_timeout = 0;\\n'")).toBeLessThan(sep.indexOf("printf 'BEGIN;\\n'"))
    expect(sep).toContain("pg_advisory_xact_lock(hashtext('gazpet.livrare_migrare'))")
  })
  it('pasul după: fotografia, reamânarea, triggerele amânate, evaluarea + istoricul din același snapshot, apoi refuzurile în ordine', () => {
    const d = LIB.slice(LIB.indexOf('porti_dupa_sql() {'))
    const ordine = ['PORTI_FARA_INAINTE', '"$PORTI_CONTOARE_REFUZ"', "printf '  SET CONSTRAINTS ALL IMMEDIATE;", 'PORTI_REAMANARE', 'CREATE TEMP TABLE porti_dup_', 'PORTI_ISTORIC_SCHIMBAT',
      'PORTI_ROSII_NOI', 'PORTI_EXCEPTIE_NEFOLOSITA', 'PORTI_EXCEPTIE: ', 'DROP FUNCTION pg_temp.porti_eval_']
    const poz = ordine.map(x => d.indexOf(x))
    expect(poz.every(p => p > 0)).toBe(true)
    expect([...poz].sort((a, b) => a - b)).toEqual(poz)
    // „functia portii a disparut” = poartă prezentă înainte și absentă după
    expect(d).toContain("'PORTI_GARDA:functia portii a disparut'")
    // r2 (Jakarinos r1 P1): fotografia și evaluarea „după” iau amprenta istoricului în ACEEAȘI instrucțiune (un snapshot)
    const ina = LIB.slice(LIB.indexOf('porti_inainte_sql() {'), LIB.indexOf('porti_dupa_sql() {'))
    expect(ina).toContain("AS SELECT a.amprenta, f.functie, f.element FROM (SELECT %s AS amprenta) a LEFT JOIN LATERAL pg_temp.porti_eval_%s() f ON true;")
    expect(ina).toContain('AS SELECT DISTINCT b.amprenta FROM pg_temp.porti_ina_%s b;')
    expect(d).toContain("ON COMMIT DROP AS SELECT a.amprenta, f.functie, f.element FROM (SELECT %s AS amprenta) a LEFT JOIN LATERAL pg_temp.porti_eval_%s() f ON true;")
  })
  it('r5: reamânarea = scrieri ale livrării în tabele cu triggere amânabile proprii (contoarele tranzacției), DUPĂ golire; fără analiză de text', () => {
    const d = LIB.slice(LIB.indexOf('porti_dupa_sql() {'))
    const tc = d.indexOf('"$PORTI_CONTOARE_REFUZ"'), sc = d.indexOf("printf '  SET CONSTRAINTS ALL IMMEDIATE;"), ct = d.indexOf('pg_stat_get_xact_tuples_inserted(c.oid) + pg_catalog.pg_stat_get_xact_tuples_updated(c.oid) + pg_catalog.pg_stat_get_xact_tuples_deleted(c.oid) > 0')
    expect(tc > 0 && sc > tc && ct > sc).toBe(true)
    // r6-r7: contoarele garantate pe toata tranzactia, la nivel de cluster (ACL-ul parametrului gol, sesiunea nu poate deveni superuser,
    // nicio functie nu-l seteaza), verificat si la fotografie si inaintea golirii
    const sig = LIB.slice(LIB.indexOf('PORTI_CONTOARE_SIGURE="'), LIB.indexOf('PORTI_CONTOARE_REFUZ="'))
    for (const x of ["pg_catalog.current_setting('track_counts') = 'on'", "pg_catalog.aclexplode(a.paracl) x WHERE a.parname = 'track_counts')",
      "pg_catalog.pg_has_role(session_user, r.oid, 'MEMBER') OR pg_catalog.pg_has_role(current_user, r.oid, 'MEMBER')",
      "unnest(p.proconfig) AS g(c) WHERE lower(g.c) LIKE 'track%counts=%'"]) expect(sig, x).toContain(x)
    expect(d.slice(0, sc)).toContain('"$PORTI_CONTOARE_REFUZ"')
    const ina = LIB.slice(LIB.indexOf('porti_inainte_sql() {'), LIB.indexOf('porti_dupa_sql() {'))
    expect(ina.indexOf('$PORTI_CONTOARE_REFUZ')).toBeLessThan(ina.indexOf('porti_eval_sql "$T"'))
    expect(d).toContain('WHERE t.tgdeferrable AND NOT t.tgisinternal')
    expect(d).not.toMatch(/prosrc ~\*|lanname|PORTI_AMANATE/)
    expect(LIB).not.toContain('PORTI_AMANATE_')
  })
  it('evaluarea: prezența pe NUME (orice formă), porți doar STABLE, eroarea fără textul brut (L10)', () => {
    const c = corpLib()
    expect(c.indexOf("element := 'PORTI_GARDA:prezenta'; RETURN NEXT;")).toBeLessThan(c.indexOf('IF r.k <> 1 OR NOT r.forma THEN'))
    expect(c).toContain("AND p.provolatile IN ('s', 'i')")
    expect(c).toContain("element := 'PORTI_GARDA:eroare ' || SQLSTATE; RETURN NEXT; CONTINUE;")
    expect(c).not.toMatch(/SQLERRM|MESSAGE_TEXT/)
  })
  it('excepția: doar împreună, nume de poartă, motiv fără $ / backslash / control (validarea locală)', () => {
    const v = LIB.slice(LIB.indexOf('porti_optiuni_ok() {'), LIB.indexOf('# PORTI_EVAL_CORP'))
    for (const x of ['se folosesc IMPREUNA', '$PORTI_RE', 'apare de doua ori', 'sub 10 caractere', 'depaseste 500', '[[:cntrl:]]', "*'\\'*", "*'$'*"]) expect(v, x).toContain(x)
  })
})

describe('migrarea 20270309a — alarma porților', () => {
  it('antet NEAPLICAT, garda runnerului, nicio programare pg_cron în cod', () => {
    expect(MIG.split('\n')[0]).toBe('-- Version 20270309120000. NEAPLICAT. Runner: scripts/livrare_migrare.sh (fara plafon; garda portilor din runda 21 activa la livrare).')
    expect(MIG).toContain("current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270309a_porti_alarma:' || txid_current()")
    const codSql = MIG.replace(/--[^\n]*/g, '')
    expect(codSql).not.toMatch(/cron\.|net\.http|pg_net/i)
  })
  it('drepturi: tabelele fără clienți, doar fn_porti_alerte + vederea pentru authenticated; owner-ul verificat exact (fn_sms_e_owner md5)', () => {
    expect(MIG).toContain('REVOKE ALL ON TABLE public.porti_stare, public.porti_jurnal FROM PUBLIC, anon, authenticated, service_role;')
    expect(MIG).toContain('REVOKE ALL ON FUNCTION public.fn_porti_evalueaza(), public.fn_porti_verifica(), public.fn_porti_alerte() FROM PUBLIC, anon, authenticated, service_role;')
    expect(MIG.match(/^GRANT [^\n]*/gm)).toEqual(['GRANT EXECUTE ON FUNCTION public.fn_porti_alerte() TO authenticated;', 'GRANT SELECT ON public.v_porti_alerte TO authenticated;'])
    expect(MIG).toContain("md5(replace(p.prosrc, chr(13), '')) = '4ea29d605a2a8b491594f9d43da7385c'")
    expect(MIG).toContain('CREATE VIEW public.v_porti_alerte WITH (security_invoker = on) AS')
    // gate 0e: funcția expusă (authenticated) nu conține execute / set_config / jwt; DEFINER doar ea
    const al = corpMig('fn_porti_alerte').toLowerCase()
    expect(al).not.toMatch(/\bexecute\b|set_config|jwt|session_authorization/)
    expect((MIG.match(/SECURITY DEFINER/g) || []).length).toBe(1)
    expect(MIG).toContain('CREATE FUNCTION public.fn_porti_alerte() RETURNS TABLE (functie text, stare text, lipsuri text[], rosu_din timestamptz, verificat_la timestamptz)\nLANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public, pg_temp AS $fn$')
  })
  it('fn_porti_verifica: lock consultativ, apoi rândurile FOR UPDATE ordonate (L01 / L06); fără backslash în literali', () => {
    const v = corpMig('fn_porti_verifica')
    expect(v.indexOf("pg_advisory_xact_lock(pg_catalog.hashtext('gazpet.porti_verifica'))")).toBeLessThan(v.indexOf('ORDER BY s.functie FOR UPDATE'))
    expect(v).toContain('ON CONFLICT ON CONSTRAINT porti_stare_pkey')
    expect(MIG.replace(/--[^\n]*/g, '')).not.toContain('\\')
  })
  it('revenirea: LOCK NOWAIT înaintea verificărilor; refuză date / pg_cron (IF imbricat); scoate exact obiectele', () => {
    expect(REV.split('\n')[0]).toBe('-- REVENIRE 20270309a_porti_alarma. Versiunea 20270309120001. NEAPLICAT. Runner: scripts/livrare_migrare.sh (fara plafon).')
    expect(REV).toContain("'20270309a_porti_alarma_ROLLBACK:' || txid_current()")
    const lock = REV.indexOf('LOCK TABLE public.porti_stare, public.porti_jurnal IN ACCESS EXCLUSIVE MODE NOWAIT;')
    expect(lock).toBeGreaterThan(0)
    expect(lock).toBeLessThan(REV.indexOf('DO $pre$'))
    expect(REV).toContain("IF to_regclass('cron.job') IS NOT NULL THEN\n    IF EXISTS (SELECT 1 FROM cron.job j WHERE j.command ILIKE '%fn_porti_verifica%') THEN")
    expect(REV).toContain('IF EXISTS (SELECT 1 FROM public.porti_stare) OR EXISTS (SELECT 1 FROM public.porti_jurnal) THEN')
    expect(REV).toContain('DROP VIEW public.v_porti_alerte;\nDROP FUNCTION public.fn_porti_alerte(), public.fn_porti_verifica(), public.fn_porti_evalueaza();\nDROP TABLE public.porti_jurnal, public.porti_stare;')
  })
})

describe('Administrator → Alerte: sursa „Porți de siguranță”', () => {
  const owner = { id: 'o', is_owner: true, module_access: ['admin_alerte'] }
  const sursa = SURSE_ADMIN.find(s => s.id === 'porti')
  it('doar owner-ul (și în BD: fn_porti_alerte); proiecția explicită', () => {
    expect(sursa).toMatchObject({ ownerOnly: true, module: 'admin_alerte' })
    expect(areAccesSursa(owner, sursa)).toBe(true)
    expect(areAccesSursa({ id: 'u', is_owner: false, module_access: ['admin_alerte', 'izometrie'] }, sursa)).toBe(false)
    expect(SELECT_ADMIN.v_porti_alerte).toBe('id,functie,stare,lipsuri,rosu_din,verificat_la')
  })
  it('poartă roșie / eroare / dispărută = critic; verde ignorat; primele 5 lipsuri, fără marcajul tehnic', () => {
    const r = alertePorti([
      { functie: 'fn_izo_porti_lipsa', stare: 'rosu', lipsuri: ['a', 'b', 'c', 'd', 'e', 'f', 'g'], rosu_din: '2026-12-20T10:00:00Z', verificat_la: '2026-12-21T10:00:00Z' },
      { functie: 'fn_portal_porti_lipsa_f1c', stare: 'eroare', lipsuri: ['PORTI_GARDA:eroare P0001'], rosu_din: '2026-12-21T09:00:00Z' },
      { functie: 'fn_probe_porti_lipsa', stare: 'absenta', lipsuri: ['PORTI_GARDA:functia portii a disparut'], rosu_din: '2026-12-21T09:30:00Z' },
      { functie: 'fn_alt_porti_lipsa', stare: 'verde', lipsuri: [] },
    ])
    expect(r.map(x => [x.id, x.priority])).toEqual([['porti:fn_izo_porti_lipsa', 'critical'], ['porti:fn_portal_porti_lipsa_f1c', 'critical'], ['porti:fn_probe_porti_lipsa', 'critical']])
    expect(r[0].title).toBe('Poarta Izometrie e roșie (fn_izo_porti_lipsa): 7 lipsuri')
    expect(r[0].reference).toBe('a · b · c · d · e · și încă 2')
    expect(r[0].timestamp).toBe('2026-12-20T10:00:00Z')
    expect(r[1].title).toBe('Poarta Portal angajat nu se poate verifica (fn_portal_porti_lipsa_f1c)')
    expect(r[1].reference).toBe('eroare P0001')
    expect(r[2].title).toBe('Poarta Probe a dispărut din bază (fn_probe_porti_lipsa)')
    for (const a of r) expect(`${a.title} ${a.impact} ${a.reason}`).not.toMatch(/\bAI\b|Claude|Rocky|paw-data/)
  })
  it('„neverificat”: niciodată (fără dată) sau veche (cu data ultimei verificări) = date lipsă, nu verde', () => {
    const [n] = alertePorti([{ functie: 'verificarea_portilor', stare: 'neverificat', lipsuri: [], verificat_la: null }])
    expect(n).toMatchObject({ id: 'porti:verificare', priority: 'missing', title: 'Verificarea automată a porților nu rulează încă', timestamp: null })
    const [v] = alertePorti([{ functie: 'verificarea_portilor', stare: 'neverificat', lipsuri: [], verificat_la: '2026-12-21T05:00:00Z' }], Date.parse('2026-12-21T10:00:00Z'))
    expect(v).toMatchObject({ priority: 'missing', title: 'Verificarea automată a porților nu a mai rulat de peste 2 ore', timestamp: '2026-12-21T05:00:00.000Z' })
  })
  it('modulul din numele porții', () => {
    expect(modulPoarta('fn_izo_porti_e4b_lipsa')).toBe('Izometrie')
    expect(modulPoarta('fn_portal_porti_lipsa_erp')).toBe('Portal angajat')
    expect(modulPoarta('fn_xyz_porti_lipsa')).toBe('xyz')
    expect(modulPoarta(null)).toBe('necunoscut')
  })
  it('sursa citește vederea v_porti_alerte cu proiecția explicită; 42501 din BD = „Acces insuficient”; eroarea nu devine „gol”', async () => {
    const cereri = []
    const client = rez => ({ from: t => { const q = { select: (c, o) => { cereri.push([t, c, o]); return q }, order: () => q, range: () => q, abortSignal: async () => rez }; return q } })
    const rand = { id: 'fn_izo_porti_lipsa', functie: 'fn_izo_porti_lipsa', stare: 'rosu', lipsuri: ['x'], rosu_din: '2026-12-20T10:00:00Z', verificat_la: '2026-12-21T10:00:00Z' }
    const r = await incarcaSursaAdmin(client({ data: [rand], error: null, count: 1 }), sursa, owner)
    expect(r.state).toBe('ok')
    expect(r.rows.map(x => x.id)).toEqual(['porti:fn_izo_porti_lipsa'])
    expect(cereri[0]).toEqual(['v_porti_alerte', 'id,functie,stare,lipsuri,rosu_din,verificat_la', { count: 'exact' }])
    const e = Object.assign(new Error('doar owner'), { code: '42501' })
    expect((await incarcaSursaAdmin(client({ data: null, error: e, count: null }), sursa, owner)).state).toBe('denied')
    const x = await incarcaSursaAdmin(client({ data: null, error: Object.assign(new Error('lipsa'), { code: 'PGRST205' }), count: null }), sursa, owner)
    expect(x).toMatchObject({ state: 'error', rows: [] })
  })
})

describe('forma livrării (bash, psql fals)', () => {
  const bash = spawnSync('bash', ['--version'], { encoding: 'utf8' })
  it.skipIf(bash.status !== 0)('scripts/test_livrare_porti.sh trece', () => {
    const ref = spawnSync('git', ['cat-file', '-e', '4cc622d2c7205ae3d909740073081e63ea7ad2b6^{commit}'], { encoding: 'utf8' })
    const r = spawnSync('bash', [fileURLToPath(new URL('../scripts/test_livrare_porti.sh', import.meta.url))], {
      encoding: 'utf8', env: { ...process.env, PORTI_PARITATE_OPTIONALA: ref.status === 0 ? '0' : '1' } })
    expect(r.status, r.stdout + r.stderr).toBe(0)
    expect(r.stdout).toContain('PASS test_livrare_porti')
  }, 240000)
})
