// Verificări STATICE ale migrării 20270302c (service pe trepte) și ale revenirii ei: gărzile runnerului, preflight-ul md5 sub lock, ordinea
// lock-urilor (L06), identitatea (L08), drepturile, filtrul nou în TOATE cele 3 CTE vechi ale v_logistica_alerte_globale, revenirea (L14),
// paritatea JS ↔ SQL (codurile de refuz, pragul, limitele, parametrii RPC-urilor). Comportamentul (aplicare, cazuri, revenire, mutanți):
// scripts/pglite/test_logistica_mentenanta_trepte_local.mjs; concurența reală: scripts/probe/proba_20270302c_mentenanta_trepte.sh (pe clonă).
import { describe, it, expect } from 'vitest'
import { readFileSync, existsSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import * as T from './lib/mentenantaTrepte.js'

const cale = p => fileURLToPath(new URL('../' + p, import.meta.url))
const citeste = p => readFileSync(cale(p), 'utf8').replace(/\r/g, '')
const NUME = '20270302c_logistica_mentenanta_trepte'
const F_MIG = `supabase/migrations/${NUME}.sql`, F_REV = `supabase/revenire/${NUME}_ROLLBACK.sql`
const F_PROBA = 'scripts/probe/proba_20270302c_mentenanta_trepte.sh', F_DOC = 'docs/logistica/MENTENANTA_TREPTE.md', F_SEED = 'scripts/logistica/20270302c_sablon_senile_orientativ.sql'
const MIG = citeste(F_MIG), REV = citeste(F_REV)
const MD5_VECHI = '23e99915a1f99c1356e70260d041d10a'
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
const corp = (t, semnatura) => { const i = t.indexOf(semnatura); if (i < 0) throw new Error('lipsește ' + semnatura); const a = t.indexOf('$fn$', i) + 4; return t.slice(a, t.indexOf('$fn$', a)) }
const fnF = corp(MIG, 'CREATE FUNCTION public.fn_ment_service_finalizeaza(')
const fnA = corp(MIG, 'CREATE FUNCTION public.fn_ment_asignare_salveaza(')
const fnP = corp(MIG, 'CREATE FUNCTION public.fn_ment_propunere(')
const poz = (t, s) => { const i = t.indexOf(s); if (i < 0) throw new Error('lipsește: ' + s); return i }
const VIEW_NOU = MIG.slice(poz(MIG, 'CREATE OR REPLACE VIEW public.v_logistica_alerte_globale'), poz(MIG, 'FROM telemetrie_veche;'))
const cte = nume => { const a = poz(VIEW_NOU, `), ${nume} AS (`); const b = VIEW_NOU.indexOf('\n          ), ', a + 5); return VIEW_NOU.slice(a, b < 0 ? undefined : b) }

describe('20270302c — gărzile runnerului, tranzacția, preflight-ul sub lock', () => {
  it('fără BEGIN / COMMIT / ROLLBACK la nivel superior; antet NEAPLICAT; marcajul legat de txid la început și la final', () => {
    for (const t of [MIG, REV]) {
      expect(nivelSuperior(t)).not.toMatch(/\b(BEGIN|COMMIT|ROLLBACK|START\s+TRANSACTION|SAVEPOINT)\b\s*;/i)
      expect(t.split('\n')[0]).toMatch(/NEAPLICAT\. Runner: scripts\/livrare_migrare\.sh/)
    }
    const m = `current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '${NUME}:' || txid_current()`
    const r = `current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '${NUME}_ROLLBACK:' || txid_current()`
    expect(MIG.split(m).length - 1).toBe(2)
    expect(REV.split(r).length - 1).toBe(2)
    expect(poz(MIG, m)).toBeLessThan(poz(MIG, 'CREATE TABLE'))
    expect(MIG.lastIndexOf(m)).toBeGreaterThan(poz(MIG, 'DO $post$'))
  })
  it('preflight: md5 al view-ului de alerte DUPĂ lock-ul doar pe view (ALTER VIEW … OWNER), înaintea oricărui obiect nou; fără LOCK TABLE pe view', () => {
    const lock = poz(MIG, 'ALTER VIEW public.v_logistica_alerte_globale OWNER TO postgres;')
    const md5 = poz(MIG, `md5(pg_get_viewdef('public.v_logistica_alerte_globale'::regclass, true)) IS DISTINCT FROM '${MD5_VECHI}'`)
    expect(lock).toBeLessThan(md5)
    expect(md5).toBeLessThan(poz(MIG, 'CREATE TABLE'))
    expect(nivelSuperior(MIG)).not.toMatch(/LOCK\s+TABLE\s+public\.v_logistica_alerte_globale/i)
    expect(MIG).toContain("md5(replace(p.prosrc, chr(13), '')) = '4372f65347dd0c73abe769ea148afc09'")
    expect(MIG).toContain('logistica_service_fise / _intrari au trigger-e nerevizuite')
  })
  it('validatorul refuză backslash în literali: nici unul în migrare / revenire', () => {
    for (const t of [MIG, REV]) expect(t).not.toContain('\\')
  })
})

describe('20270302c — RPC-urile: lock-uri (L06), identitate (L08), idempotență (L04), atomicitate (L02)', () => {
  it('finalizarea: advisory pe cheie → advisory pe utilaj → asignarea FOR UPDATE → CAS → scrieri', () => {
    const k = poz(fnF, "pg_advisory_xact_lock(hashtextextended('logistica_ment_service:' || p_cheie::text, 0))")
    const u = poz(fnF, "pg_advisory_xact_lock(hashtextextended('logistica_ment_activ:' || p_activ::text, 0))")
    const x = poz(fnF, 'FROM public.logistica_ment_asignari a WHERE a.activ_id = p_activ AND a.activa FOR UPDATE;')
    const cas = poz(fnF, 'IF v_x.versiune <> p_asignare_versiune THEN')
    const w = poz(fnF, 'INSERT INTO public.logistica_service_fise (')
    expect(k).toBeLessThan(u); expect(u).toBeLessThan(x); expect(x).toBeLessThan(cas); expect(cas).toBeLessThan(w)
    // cheia existentă se verifică după lock-ul ei și înaintea lock-ului pe utilaj
    expect(poz(fnF, 'SELECT * INTO v_ex FROM public.logistica_ment_servicii s WHERE s.cheie = p_cheie;')).toBeGreaterThan(k)
    expect(poz(fnF, 'SELECT * INTO v_ex FROM public.logistica_ment_servicii s WHERE s.cheie = p_cheie;')).toBeLessThan(u)
    // operațiile așteptate: citite O dată, înaintea scrierilor; fără tabel temporar (nume rezolvabil de apelant)
    expect(poz(fnF, 'FROM public.fn_ment_asteptate(v_x.id, p_treapta_ore) e;')).toBeLessThan(w)
    expect(fnF).not.toMatch(/TEMP\s+TABLE|pg_temp\./i)
  })
  it('r1 P1: versiunea e monotonă pe UTILAJ (și după „scoate din plan”), unică pe (utilaj, versiune)', () => {
    expect(fnA).toContain('(SELECT coalesce(max(a.versiune), 0) + 1 FROM public.logistica_ment_asignari a WHERE a.activ_id = p_activ), v_uid, v_nume)')
    expect(fnA).not.toContain('coalesce(v_x.versiune, 0) + 1')
    expect(MIG).toContain('CREATE UNIQUE INDEX ux_lma_activ_versiune ON public.logistica_ment_asignari (activ_id, versiune);')
  })
  it('r1 P1: dovada — gărzi BEFORE UPDATE pe fișe și intrări (redeschidere, utilaj, denumire, stare, date, ore), revenirea le scoate', () => {
    expect(MIG).toContain('CREATE TRIGGER lmsv_dovada_fisa BEFORE UPDATE ON public.logistica_service_fise FOR EACH ROW EXECUTE FUNCTION public.fn_ment_tg_dovada_fisa();')
    expect(MIG).toContain('CREATE TRIGGER lme_dovada_intrare BEFORE UPDATE ON public.logistica_service_intrari FOR EACH ROW EXECUTE FUNCTION public.fn_ment_tg_dovada_intrare();')
    const f = corp(MIG, 'CREATE FUNCTION public.fn_ment_tg_dovada_fisa(')
    for (const c of ['activ_id', 'tip', 'status', 'data_fisei', 'ore_iesire', 'ore_intrare']) expect(f, c).toContain(`NEW.${c} IS DISTINCT FROM OLD.${c}`)
    const i = corp(MIG, 'CREATE FUNCTION public.fn_ment_tg_dovada_intrare(')
    for (const c of ['activ_id', 'fisa_id', 'tip', 'status', 'data', 'denumire', 'ore_iesire', 'ore_intrare']) expect(i, c).toContain(`NEW.${c} IS DISTINCT FROM OLD.${c}`)
    expect(REV).toContain('DROP TRIGGER lmsv_dovada_fisa ON public.logistica_service_fise;')
    expect(REV).toContain('DROP TRIGGER lme_dovada_intrare ON public.logistica_service_intrari;')
    expect(T.MESAJ_COD).toHaveProperty('DOVADA_TREPTE')
  })
  it('asignarea: advisory pe utilaj → asignarea FOR UPDATE → CAS pe versiune', () => {
    const u = poz(fnA, "pg_advisory_xact_lock(hashtextextended('logistica_ment_activ:' || p_activ::text, 0))")
    const x = poz(fnA, 'FROM public.logistica_ment_asignari a WHERE a.activ_id = p_activ AND a.activa FOR UPDATE;')
    expect(u).toBeLessThan(x)
    expect(x).toBeLessThan(poz(fnA, 'IF p_versiune IS DISTINCT FROM v_x.versiune THEN'))
  })
  it('identitatea doar din auth.uid(); dreptul verificat înaintea oricărei citiri / lock; asignarea cere dreptul larg de Logistică', () => {
    for (const f of [fnF, fnA, fnP]) {
      expect(f).toContain('v_uid uuid := auth.uid();')
      expect(f).not.toMatch(/request\.jwt|set_config|current_user|session_user|\bexecute\b/i)
    }
    expect(poz(fnF, 'IF public.fn_ment_poate_service() IS NOT TRUE THEN')).toBeLessThan(poz(fnF, 'pg_advisory_xact_lock'))
    expect(poz(fnP, 'IF public.fn_ment_poate_service() IS NOT TRUE THEN')).toBeLessThan(poz(fnP, 'FROM public.logistica_ment_asignari'))
    expect(poz(fnA, 'IF public.fn_logistica_alocari_poate_scrie() IS NOT TRUE THEN')).toBeLessThan(poz(fnA, 'pg_advisory_xact_lock'))
    expect(fnA).not.toContain('fn_ment_poate_service')
    expect(MIG).toContain("u.module IN ('logistica', 'logistica.service') AND u.access_level IN ('admin', 'editor')")
    expect(MIG).not.toMatch(/p_user|p_uid|p_profil/)
  })
  it('idempotența: amprenta intenției cuprinde utilajul, versiunea, treapta, orele, data, observațiile, bifele (cu cantitatea) și contul', () => {
    expect(fnF).toContain("v_canon := jsonb_build_object('activ', p_activ, 'versiune', p_asignare_versiune, 'treapta', p_treapta_ore, 'ore', p_ore_contor, 'data', p_data,\n    'obs', v_obs, 'linii', v_bif, 'uid', v_uid);")
    expect(MIG).toContain('CREATE UNIQUE INDEX ux_lmsv_cheie ON public.logistica_ment_servicii (cheie);')
    // r2: intenția (versiunea + bifele) salvată pe rând, ca ecranul s-o compare COMPLET la lămurire; SELECT-ul ecranului le cere
    expect(fnF).toContain('p_asignare_versiune, v_bif, p_ore_contor, p_data, v_obs, v_uid, v_nume)')
    for (const c of ['versiune_asignare', 'linii', 'treapta_ore', 'ore_contor', 'data_service', 'observatii', 'creat_de', 'activ_id']) expect(T.COLOANE_LAMURIRE, c).toContain(c)
    expect(MIG).toContain('CREATE UNIQUE INDEX ux_lme_serviciu_preset ON public.logistica_ment_efectuari (serviciu_id, preset_id);')
  })
  it('evidența: legată de intrarea din fișă prin ID (FK), nu prin text; nefăcut doar pentru operațiile de treaptă', () => {
    expect(MIG).toContain('CONSTRAINT fk_lme_intrare FOREIGN KEY (intrare_id) REFERENCES public.logistica_service_intrari(id),')
    expect(MIG).toContain("CONSTRAINT ck_lme_dovada CHECK ((stare = 'facut') = (intrare_id IS NOT NULL))")
    expect(MIG).toContain("CONSTRAINT ck_lme_nefacut_treapta CHECK (stare = 'facut' OR motiv = 'treapta')")
    expect(fnF).toContain('RETURNING id INTO v_intr;')
    // fără CASCADE pe FK-urile noi: istoricul nu dispare odată cu fișa / utilajul
    expect(nivelSuperior(MIG)).not.toMatch(/ON\s+DELETE\s+CASCADE/i)
  })
})

describe('20270302c — drepturile', () => {
  it('RPC-urile: DEFINER, search_path fix, REVOKE de la toți, apoi EXECUTE doar pentru authenticated; funcțiile de calcul INVOKER', () => {
    // 3 RPC-uri + 2 gărzi ale dovezii (trigger-e, fără EXECUTE pentru nimeni)
    expect(MIG.match(/LANGUAGE plpgsql (STABLE )?SECURITY DEFINER SET search_path = public, pg_temp AS \$fn\$/g)).toHaveLength(5)
    expect(MIG).toContain('REVOKE ALL ON FUNCTION public.fn_ment_tg_dovada_fisa(), public.fn_ment_tg_dovada_intrare() FROM PUBLIC, anon, authenticated, service_role;')
    expect(MIG).toContain('public.fn_ment_service_finalizeaza(uuid, integer, integer, integer, integer, date, jsonb, text) FROM PUBLIC, anon, authenticated, service_role;')
    expect(MIG).toContain('public.fn_ment_service_finalizeaza(uuid, integer, integer, integer, integer, date, jsonb, text) TO authenticated;')
    for (const f of ['fn_ment_prag_ore', 'fn_ment_treapta_tinta', 'fn_ment_eticheta', 'fn_ment_asteptate']) {
      const d = MIG.slice(poz(MIG, `CREATE FUNCTION public.${f}(`), MIG.indexOf('$fn$', poz(MIG, `CREATE FUNCTION public.${f}(`)))
      expect(d, f).not.toContain('SECURITY DEFINER')
      expect(d, f).toContain('SET search_path = public, pg_temp')
    }
    expect(nivelSuperior(MIG).match(/GRANT\s+EXECUTE/g)).toHaveLength(2)
  })
  it('tabelele: RLS, o singură politică SELECT pentru authenticated, citire authenticated + service_role, nicio scriere pentru clienți', () => {
    for (const t of ['logistica_ment_sabloane', 'logistica_ment_sablon_linii', 'logistica_ment_asignari', 'logistica_ment_servicii', 'logistica_ment_efectuari'])
      expect(MIG).toContain(`ALTER TABLE public.${t} ENABLE ROW LEVEL SECURITY;`)
    const g = nivelSuperior(MIG).match(/GRANT\s+[A-Z, ]+\s+ON\s+TABLE[^;]+;/g)
    expect(g).toHaveLength(2)
    expect(g.every(x => /^GRANT SELECT ON TABLE /.test(x) && /TO authenticated, service_role;$/.test(x))).toBe(true)
    const pol = nivelSuperior(MIG).match(/CREATE POLICY[^;]+;/g)
    expect(pol).toHaveLength(5)
    expect(pol.every(p => / FOR SELECT TO authenticated USING \(auth\.uid\(\) IS NOT NULL\);$/.test(p))).toBe(true)
  })
  it('postcondițiile verifică fiecare drept SEPARAT (has_table_privilege cu listă = oricare)', () => {
    expect(MIG).toContain("FOREACH v_dr IN ARRAY ARRAY['INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER'] LOOP")
    expect(MIG.replace(/--[^\n]*/g, '')).not.toMatch(/has_table_privilege\([^)]*'[A-Z]+,[A-Z]/)
  })
})

describe('20270302c — v_logistica_alerte_globale (CLAUDE.md: filtrul nou în TOATE cele 3 CTE-uri)', () => {
  it('filtrul „plan pe trepte cu bază” e în revizii_km, revizii_ore ȘI revizii_data', () => {
    for (const c of ['revizii_km', 'revizii_ore', 'revizii_data']) expect(cte(c), c).toContain('AND NOT (EXISTS (SELECT 1 FROM pe_trepte pt WHERE pt.activ_id = a.id))')
    expect(VIEW_NOU.split('FROM pe_trepte pt').length - 1).toBe(3)
    expect(cte('pe_trepte')).toContain('WHERE x.activa AND x.baza_treapta_ore IS NOT NULL')
  })
  it('CTE-ul nou: un rând pe utilaj (tip revizie_ore, ca să-l citească declarația / QR / TV), aceleași excluderi, „fără bază” nu intră', () => {
    const t = cte('trepte_service')
    expect(t).toContain("SELECT 'revizie_ore'::text AS tip,")
    expect(t).toContain("WHERE ((t.nivel = ANY (ARRAY['depasit'::text, 'aproape'::text])) AND (a.vandut = false) AND (a.deep_sleep = false) AND (COALESCE(a.service_la_cerere, false) = false))")
    expect(t).toContain("WHEN (t.nivel = 'depasit'::text) THEN 'critic'::text")
    expect(VIEW_NOU).toContain('FROM trepte_service')
    // restul CTE-urilor vechi: neschimbate (comparat fără indentare și fără paranteze: scheletul are acum textul pg_get_viewdef al definiției
    // FleetLink 20270302a de pe producție, migrarea are forma cu paranteze — același SQL)
    const SCH = citeste(`supabase/tests/${NUME}_schelet.sql`)
    const vechi = SCH.slice(poz(SCH, 'CREATE VIEW public.v_logistica_alerte_globale'), poz(SCH, '-- VIEW_ALERTE_SFARSIT'))
    const norm = s => s.replace(/[()]/g, '').replace(/\s+/g, ' ')
    for (const bucata of ["'Revizie km: '::text || a.marca", "WHEN (((uf.urm_ore)::numeric - (km.ore_live)::numeric) < (50)::numeric) THEN 'critic'::text",
      "HAVING ((CURRENT_DATE - max(logistica_telemetrie_zilnica.data)) > 7)"]) {
      expect(norm(vechi)).toContain(norm(bucata)); expect(norm(VIEW_NOU)).toContain(norm(bucata))
    }
  })
})

describe('20270302c — revenirea (L14)', () => {
  it('lock (view → tabele) ÎNAINTEA verificării „fără date”; refuz cu orice rând; definiția veche exactă; DROP după view', () => {
    const v = poz(REV, 'ALTER VIEW public.v_logistica_alerte_globale OWNER TO postgres;')
    const l = poz(REV, 'LOCK TABLE public.logistica_ment_efectuari, public.logistica_ment_servicii, public.logistica_ment_asignari, public.logistica_ment_sablon_linii,')
    const d = poz(REV, 'IF v_n IS NOT NULL THEN')
    expect(v).toBeLessThan(l); expect(l).toBeLessThan(d)
    expect(poz(REV, 'CREATE OR REPLACE VIEW public.v_logistica_alerte_globale')).toBeLessThan(poz(REV, 'DROP VIEW public.v_ment_trepte_stare;'))
    expect(d).toBeLessThan(poz(REV, 'DROP TABLE public.logistica_ment_efectuari;'))
    expect(REV).toContain(`IS DISTINCT FROM '${MD5_VECHI}'`)
    // textul vechi din revenire = textul din scheletul probei (= dump-ul clonei 177)
    const SCH = citeste(`supabase/tests/${NUME}_schelet.sql`)
    const vechi = t => t.slice(poz(t, ' WITH ultima_fisa_per_activ AS ('), poz(t, '   FROM telemetrie_veche;'))
    expect(vechi(REV).length).toBeGreaterThan(5000)
    expect(vechi(REV)).toBe(vechi(SCH))
  })
  it('md5 al definiției noi: o singură valoare, aceeași în revenire, în proba pe clonă și în document', () => {
    const m = REV.match(/IS DISTINCT FROM '([0-9a-f]{32})'\n     OR NOT EXISTS/)
    expect(m).not.toBeNull()
    expect(m[1]).not.toBe(MD5_VECHI)
    for (const f of [F_PROBA, F_DOC]) expect(citeste(f), f).toContain(m[1])
  })
  it('șablonul orientativ NU e în migrare (date separate, aplicate după confirmare)', () => {
    expect(nivelSuperior(MIG)).not.toMatch(/INSERT\s+INTO\s+public\.logistica_ment_sabloane/i)
    expect(nivelSuperior(MIG)).not.toMatch(/INSERT\s+INTO\s+public\.logistica_service_itemi_preset/i)
    expect(existsSync(cale(F_SEED))).toBe(true)
    // propunerea de date: tot ce scrie e comentat (rulat de coordonator după „da”), pasul 1 e doar citire
    expect(nivelSuperior(citeste(F_SEED)).replace(/\s+/g, ' ')).not.toMatch(/\b(INSERT|UPDATE|DELETE|CREATE|ALTER|DROP)\b/i)
  })
})

describe('paritatea JS ↔ SQL (L19)', () => {
  it('fiecare cod de refuz din RPC-uri are text în ecran', () => {
    const coduri = [...MIG.matchAll(/RAISE EXCEPTION '([A-Z_]+)' USING ERRCODE = 'PT\d{3}'/g)].map(x => x[1])
    expect(new Set(coduri).size).toBeGreaterThanOrEqual(25)
    // gărzile șablonului le vede doar scriptul de date (coordonatorul); DOVADA_TREPTE apare în fișa de service (ecranul vechi) → are text
    const ale_rpc = coduri.filter(c => !['SABLON_NU_SE_STERGE', 'SABLON_IMUABIL', 'SABLON_STARE', 'SABLON_INGHETAT', 'INTERVAL_NU_E_TREAPTA'].includes(c))
    for (const c of ale_rpc) expect(T.MESAJ_COD, c).toHaveProperty(c)
  })
  it('pragul, limitele și data minimă', () => {
    expect(MIG).toContain(`$fn$ SELECT ${T.PRAG_ORE} $fn$`)
    expect(fnF).toContain(`p_ore_contor > ${T.ORE_MAX}`)
    expect(fnF).toContain(`p_data < DATE '${T.DATA_MIN}'`)
    expect(fnF).toContain(`length(v_obs) > ${T.OBS_MAX}`)
    expect(fnF).toContain(`length(v_cant) > ${T.CANTITATE_MAX}`)
    expect(fnA).toContain(`length(v_sursa) < ${T.SURSA_MIN} OR length(v_sursa) > ${T.SURSA_MAX}`)
  })
  it('parametrii RPC-urilor = cheile construite de payloadService / payloadAsignare (aceeași ordine)', () => {
    const param = re => [...MIG.match(re)[1].matchAll(/\b(p_[a-z_]+)\s/g)].map(x => x[1])
    expect(param(/CREATE FUNCTION public\.fn_ment_service_finalizeaza\(([^)]*)\)/))
      .toEqual(Object.keys(T.payloadService('k', 1, { asignare_versiune: 1, treapta_ore: 500, linii: [] }, { ore: '1', data: '2026-01-01', bife: {} })))
    expect(param(/CREATE FUNCTION public\.fn_ment_asignare_salveaza\(([^)]*)\)/))
      .toEqual(Object.keys(T.payloadAsignare(1, { sablon: '1', baza: '0', bazaSursa: 'x' }, null)))
  })
  it('curățarea textelor: aceleași caractere la capete (spațiu, tab, LF, CR) în SQL și în JS', () => {
    expect(fnF).toContain("btrim(coalesce(p_observatii, ''), ' ' || chr(9) || chr(10) || chr(13))")
    expect(fnF).toContain("btrim(coalesce(v_el ->> 'cantitate', ''), ' ' || chr(9) || chr(10) || chr(13))")
    expect(T.curata(' \t\r\nx\n\r\t ')).toBe('x')
  })
})

describe('ecranul (r3): ferestrele copil nu închid panoul; nimic nu pleacă dintr-o fereastră închisă', () => {
  const J = citeste('src/MentenantaTrepte.jsx')
  it('fundalul fișei și al planului oprește propagarea și nu închide cât se salvează', () => {
    expect(J.split("onClick={e => { e.stopPropagation(); if (!trimite) onClose() }} style={{...S.overlay, zIndex:330}}").length - 1).toBe(2)
    expect(J).not.toContain('<div onClick={onClose} style={{...S.overlay, zIndex:330}}>')
  })
  it('retrimiterea și trimiterea verifică întâi că fereastra e montată; rezultatele trec prin gardă', () => {
    expect(J).toContain("if (l === 'absent' && montat.current) await ruleaza(p)")
    expect(J).toContain('  const ruleaza = async (payload) => {\n    if (!montat.current) return')
    expect(J).toContain('const gata = r => { if (montat.current) onGata(r) }')
    expect(J).not.toMatch(/[^.]onGata\(c\.rezultat\)|[^.]onGata\(res\.data/)
  })
})

const py = ['python3', 'python'].find(p => { try { return spawnSync(p, ['--version'], { encoding: 'utf8' }).status === 0 } catch { return false } })
describe.skipIf(!py || !existsSync(cale('scripts/livrare_validator.py')))('validatorul runnerului', () => {
  it('migrarea și revenirea trec validatorul (fără plafon)', () => {
    for (const f of [F_MIG, F_REV]) {
      const r = spawnSync(py, [cale('scripts/livrare_validator.py'), cale(f), 'reg_0123456789abcdef', '--fara-plafon'], { encoding: 'utf8' })
      expect(r.status, f + ': ' + r.stderr).toBe(0)
    }
  })
})
