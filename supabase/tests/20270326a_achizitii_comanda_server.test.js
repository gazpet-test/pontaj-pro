// Achizitii (20270326a + 20270326b): salvarea comenzii furnizor pe SERVER, atomic (fn_cf_salveaza) si anularea returului cu valoarea in lei.
// Verificari STATICE (fara BD):
// (1) amprentele (md5 pe prosrc fara CR) din migrari / reveniri / probele pe clona vin din surse (scripts/achizitii/20270326a_corpuri.mjs), nu
//     scrise de mana; corpul nou al plasei pe linii = corpul 20270325a + O inlocuire numarata, reversibila; revenirea pune corpul 20270325a VERBATIM;
// (2) regulile functiei, citite din text: identitatea doar din JWT, pragul judecat O DATA, pe numeric rotunjit la bani, INAINTE de scrieri, pe
//     totalul adunat din reperele trimise; ordinea lock-urilor; cererile interne NOWAIT; versiunea = updated_at + valorile citite pe reper;
//     cheia de intentie (reia / inchide); fara ghilimele duble in corp (stiva citita de plasa); EXECUTE doar authenticated;
// (3) forma pentru runner (fara CR / BOM, fara BEGIN / COMMIT, garda cu marcajul exact, fara SQL dinamic, lock-urile inaintea preflight-ului,
//     NOTIFY la final), probele pe clona (ASCII, ROLLBACK, fara \ir), scriptul de concurenta, .gitattributes, ecranul (doar functia, fara DELETE +
//     INSERT pe repere din browser).
// Comportamentul pe BD: scripts/pglite/test_achizitii_comanda_server_local.mjs (PGlite, local, t0..t6) si supabase/tests/20270326[ab]_*_clona.sql
// + 20270326a_*_concurenta.sh (clona, rulate de coordonatoare).
import { describe, it, expect } from 'vitest'
import { readFileSync, existsSync } from 'node:fs'
import { md5, corpDin, NUME, F_MIG, F_REV, F_CLONA, F_CONC, F_TEST, F_PGLITE, F_MIG_110, F_SCHELET_110,
  SIG_SALVEAZA, ANTET_SALVEAZA, corpSalveaza, MD5_PRAG_AZI, corpPragAzi, ANTET_PRAG_OR, INLOCUIRI_PRAG, corpPragNou, DEF_TRG_PRAG,
  corpReia, corpInchide, corpDrept, corpDovadaReceptie, corpProtectie, corpTouch, corpAutomatch, corpCflSync, corpCfSync, corpRollup, MD5_NEXT_NUMAR,
  CHECK_RPC_AZI, CHECK_RPC_NOU,
  NUME_B, F_MIG_B, F_REV_B, F_CLONA_B, ANTET_RETUR_OR, ANTET_ANULEAZA_OR, INLOCUIRI_RETUR, INLOCUIRI_ANULEAZA,
  corpReturAzi, corpAnuleazaAzi, corpReturNou, corpAnuleazaNou } from '../../scripts/achizitii/20270326a_corpuri.mjs'

const brut = p => readFileSync(new URL('../../' + p, import.meta.url), 'utf8')
const MIG = brut(F_MIG), REV = brut(F_REV), CLONA = brut(F_CLONA), CONC = brut(F_CONC)
const MIG_B = brut(F_MIG_B), REV_B = brut(F_REV_B), CLONA_B = brut(F_CLONA_B)
const NL = String.fromCharCode(10), CR = String.fromCharCode(13), GH = String.fromCharCode(34)
const faraComentarii = t => t.split(NL).filter(l => !/^\s*--/.test(l)).join(NL)
const faraCorpuri = t => t.replace(/AS \$f\$[\s\S]*?\$f\$;/g, '')
const constanta = (t, nume) => {
  const m = [...t.matchAll(new RegExp(`\\b${nume} CONSTANT text := '([0-9a-f]{32})'`, 'g'))]
  expect(m.length, nume).toBeGreaterThan(0)
  return m.map(x => x[1])
}
const SALVEAZA = corpSalveaza()

describe('20270326a: amprentele, derivate din surse', () => {
  it('fn_cf_salveaza: md5 din corpul migrarii in postconditii, revenire si proba pe clona; semnatura unica', () => {
    const m = md5(SALVEAZA)
    expect(constanta(MIG, 'c_salveaza')).toEqual([m])
    expect(constanta(REV, 'c_salveaza')).toEqual([m])
    expect(CLONA).toContain(`IS DISTINCT FROM '${m}'`)
    expect(MIG.split(ANTET_SALVEAZA).length).toBe(2)
    expect(REV).toContain('DROP FUNCTION public.fn_cf_salveaza(uuid, bigint, timestamptz, jsonb, jsonb, text);')
    expect(SIG_SALVEAZA).toBe('public.fn_cf_salveaza(uuid, bigint, timestamp with time zone, jsonb, jsonb, text)')
  })
  it('plasa pe linii: corpul de azi (20270325a) = c_prag_azi in preflight si revenire; corpul nou = azi + 1 inlocuire, reversibila; revenirea il pune VERBATIM', () => {
    expect(md5(corpPragAzi())).toBe(MD5_PRAG_AZI)
    expect(constanta(MIG, 'c_prag_azi')).toEqual([MD5_PRAG_AZI])
    expect(constanta(REV, 'c_prag_azi')).toEqual([MD5_PRAG_AZI])
    expect(INLOCUIRI_PRAG).toHaveLength(2)
    const nou = corpPragNou()
    expect(corpDin(F_MIG, ANTET_PRAG_OR)).toBe(nou)
    expect(constanta(MIG, 'c_prag_nou')).toEqual([md5(nou)])
    expect(constanta(REV, 'c_prag_nou')).toEqual([md5(nou)])
    expect(CLONA).toContain(md5(nou))
    expect(corpDin(F_REV, ANTET_PRAG_OR)).toBe(corpPragAzi())
    expect(nou.replace(INLOCUIRI_PRAG[0][1], () => INLOCUIRI_PRAG[0][0]).replace(INLOCUIRI_PRAG[1][1], () => INLOCUIRI_PRAG[1][0])).toBe(corpPragAzi())
    expect(() => corpPragNou(corpPragAzi().replace('v_total numeric;', 'v_total  numeric;'))).toThrow(/exact o data/)
    for (const t of [MIG, REV]) expect(t).toContain(`c_trg_prag CONSTANT text := '${DEF_TRG_PRAG}';`)
  })
  it('dependentele 20270110a (L15): amprente din textul aplicat (migrarea 110a / scheletul ei), nu scrise de mana; fn_next_numar din registrul 20261209a', () => {
    for (const [c, f] of [['c_reia', corpReia], ['c_inchide', corpInchide], ['c_drept', corpDrept], ['c_dovada', corpDovadaReceptie], ['c_protectie', corpProtectie],
      ['c_touch', corpTouch], ['c_automatch', corpAutomatch], ['c_cfl_sync', corpCflSync], ['c_cf_sync', corpCfSync], ['c_rollup', corpRollup]]) {
      expect(constanta(MIG, c), c).toEqual([md5(f())])
    }
    expect(constanta(MIG, 'c_numar')).toEqual([MD5_NEXT_NUMAR])
    expect(brut('supabase/migrations/20261209a_executie_acces_proiect.sql')).toContain(MD5_NEXT_NUMAR)
    expect(existsSync(new URL('../../' + F_MIG_110, import.meta.url)) && existsSync(new URL('../../' + F_SCHELET_110, import.meta.url))).toBe(true)
  })
  it('jurnalul intentiilor: CHECK-ul primeste fn_cf_salveaza; revenirea il pune la loc doar daca jurnalul nu are randuri ale ei', () => {
    const sql = s => s.split("'").join("''")   // constantele text din plpgsql dubleaza apostroful
    expect(MIG).toContain(`c_check_azi CONSTANT text := '${sql(CHECK_RPC_AZI)}';`)
    expect(MIG).toContain(`c_check_nou CONSTANT text := '${sql(CHECK_RPC_NOU)}';`)
    expect(REV).toContain(`c_check_azi CONSTANT text := '${sql(CHECK_RPC_AZI)}';`)
    expect(REV).toContain(`c_check_nou CONSTANT text := '${sql(CHECK_RPC_NOU)}';`)
    const plat = t => t.replace(/\s+/g, ' ')   // instructiunile ALTER TABLE sunt pe mai multe randuri
    expect(plat(MIG)).toContain("ADD CONSTRAINT comenzi_furnizor_intentii_rpc_check CHECK (rpc IN ('fn_cf_receptie_adauga', 'fn_cf_intra_stoc', 'fn_cf_retur_inregistreaza', 'fn_cf_retur_anuleaza', 'fn_cf_retur_inchide_fara_inlocuire', 'fn_cf_reconciliaza_linie', 'fn_cf_salveaza'))")
    expect(plat(REV)).toContain("ADD CONSTRAINT comenzi_furnizor_intentii_rpc_check CHECK (rpc IN ('fn_cf_receptie_adauga', 'fn_cf_intra_stoc', 'fn_cf_retur_inregistreaza', 'fn_cf_retur_anuleaza', 'fn_cf_retur_inchide_fara_inlocuire', 'fn_cf_reconciliaza_linie'))")
    expect(REV).toMatch(/rpc = 'fn_cf_salveaza'/)
    expect(REV).toMatch(/RAISE NOTICE/)
  })
})

describe('20270326a: regulile functiei, citite din corp', () => {
  it('identitatea doar din JWT; antetul pe lista alba per mod, fara identitati din incarcatura', () => {
    expect(SALVEAZA).toContain('v_uid uuid := auth.uid();')
    expect(SALVEAZA).toMatch(/IF v_uid IS NULL[\s\S]*?CF_DREPT: operatie nepermisa' USING ERRCODE = '42501'/)
    // r4: dreptul general (sesiunea); fara el, doar emiterea comenzii aprobate de catre aprobatorul ei (randul lui, sub lock, si la inchidere)
    expect(SALVEAZA).toContain('v_drept := coalesce(public.fn_cf_drept_achizitii_intern(v_uid), false);')
    expect(SALVEAZA).toContain("IF NOT v_drept AND v_mod <> 'emite_aprobare' THEN")
    expect(SALVEAZA.split("a.comanda_furnizor_id = v_cf.id AND a.profile_id = v_uid AND a.status = 'aprobat'").length).toBe(2)
    expect(SALVEAZA.split("a.comanda_furnizor_id = v_id AND a.profile_id = v_uid AND a.status = 'aprobat'").length).toBe(2)
    expect(SALVEAZA).toContain('PERFORM a.id FROM public.comenzi_furnizor_aprobari a WHERE a.comanda_furnizor_id = v_cf.id ORDER BY a.id FOR SHARE;')
    expect(SALVEAZA).toContain("VALUES (p_cheie, 'fn_cf_salveaza', md5(v_payload::text), v_uid, v_rez);")
    // r4: confirmarea juridica = sesiunea la prima confirmare, la reconfirmare si la schimbarea furnizorului; fara bifa la furnizor nou = cade
    expect(SALVEAZA).toContain('v_n.confirmare_juridica_de := v_uid; v_n.confirmare_juridica_la := now();')
    expect(SALVEAZA).toMatch(/IF v_creare OR NOT coalesce\(v_cf\.confirmare_juridica, false\) OR v_furnizor_schimbat\n\s*OR coalesce\(\(v_antet ->> 'confirmare_juridica_reconfirmata'\)::boolean, false\) THEN/)
    expect(SALVEAZA).toMatch(/ELSIF v_furnizor_schimbat THEN\n\s*v_n\.confirmare_juridica := false; v_n\.confirmare_juridica_de := NULL; v_n\.confirmare_juridica_la := NULL;/)
    // r4: golirea comenzii doar explicit (linii + goleste_confirmat = true boolean; cheia lipsa nu e NULL in conditie)
    expect(SALVEAZA).toContain("AND NOT (v_mod = 'linii' AND coalesce(v_antet -> 'goleste_confirmat' = 'true'::jsonb, false)) THEN")
    const liste =SALVEAZA.slice(SALVEAZA.indexOf('v_permise := CASE v_mod'), SALVEAZA.indexOf('END;', SALVEAZA.indexOf('v_permise := CASE v_mod')))
    for (const c of ['emisa_de', 'emisa_la', 'confirmare_juridica_de', 'confirmare_juridica_la', 'status', 'numar_comanda', 'updated_at', 'created_by']) expect(liste).not.toContain(`'${c}'`)
    expect(SALVEAZA).toContain("v_n.status := 'emisa'; v_n.emisa_de := v_uid; v_n.emisa_la := now();")
    expect(SALVEAZA).not.toContain(GH)   // stiva citita de plasa se inchide la ghilimeaua instructiunii SQL
  })
  it('cheia de intentie: reia inainte de orice citire sub lock, inchide dupa rezultat; conflictul nu inchide (fara scriere)', () => {
    expect(SALVEAZA).toContain("v_rez := public.fn_cf_intentie_reia_intern(p_cheie, 'fn_cf_salveaza', v_payload);")
    expect(SALVEAZA).toContain("PERFORM public.fn_cf_intentie_inchide_intern(p_cheie, 'fn_cf_salveaza', v_payload, v_rez);")
    expect(SALVEAZA.indexOf('fn_cf_intentie_reia_intern')).toBeLessThan(SALVEAZA.indexOf('LOCK TABLE public.comenzi_furnizor IN ROW EXCLUSIVE MODE;'))
    expect(SALVEAZA.split('fn_cf_intentie_inchide_intern').length).toBe(2)
    expect(SALVEAZA).toContain("'conflict', true")
    expect(SALVEAZA.indexOf("'conflict', true")).toBeLessThan(SALVEAZA.indexOf('INSERT INTO public.comenzi_furnizor ('))
  })
  it('ordinea lock-urilor (L06): tabelele ROW EXCLUSIVE (parinte, copil), randul FOR UPDATE fara NOWAIT, reperele FOR UPDATE, cererile altui modul ultimele si NOWAIT', () => {
    const i = s => { const k = SALVEAZA.indexOf(s); expect(k, s).toBeGreaterThan(-1); return k }
    expect(i("SET LOCAL lock_timeout = '5000ms';")).toBeLessThan(i('LOCK TABLE public.comenzi_furnizor IN ROW EXCLUSIVE MODE;'))
    expect(i('LOCK TABLE public.comenzi_furnizor IN ROW EXCLUSIVE MODE;')).toBeLessThan(i('LOCK TABLE public.comenzi_furnizor_linii IN ROW EXCLUSIVE MODE;'))
    expect(i('LOCK TABLE public.comenzi_furnizor_linii IN ROW EXCLUSIVE MODE;')).toBeLessThan(i('WHERE c.id = p_comanda_id FOR UPDATE;'))
    expect(i('WHERE c.id = p_comanda_id FOR UPDATE;')).toBeLessThan(i('ORDER BY l.id FOR UPDATE'))
    expect(i('ORDER BY l.id FOR UPDATE')).toBeLessThan(i('ORDER BY c.id FOR NO KEY UPDATE NOWAIT;'))
    expect(i('ORDER BY c.id FOR NO KEY UPDATE NOWAIT;')).toBeLessThan(i('ORDER BY cl.id FOR SHARE NOWAIT;'))
    expect(SALVEAZA).not.toMatch(/p_comanda_id FOR UPDATE NOWAIT/)
  })
  it('versiunea: updated_at al comenzii + valorile citite pe fiecare reper + multimea reperelor; conflictul raspunde cu starea curenta, fara scriere', () => {
    expect(SALVEAZA).toContain('v_conflict := v_cf.updated_at IS DISTINCT FROM p_versiune;')
    expect(SALVEAZA).toContain("CF_VERSIUNE_LIPSA")
    expect(SALVEAZA).toContain("CF_LINIE_CITIT_LIPSA")
    expect(SALVEAZA).toContain("(v_citit ->> 'cantitate')::numeric IS DISTINCT FROM v_l.cantitate OR (v_citit ->> 'pret_unitar')::numeric IS DISTINCT FROM v_l.pret_unitar")
    expect(SALVEAZA).toContain('IF NOT (v_ids_azi <@ v_ids_trimise) THEN v_conflict := true; END IF;')
    expect(SALVEAZA).toContain("jsonb_build_object('ok', false, 'conflict', true,")
    // r2 (jak r1 P1): conflictul aduce si antetul curent; formularul cere lista reperelor (jak r1 P2)
    expect(SALVEAZA).toContain("'versiune', v_cf.updated_at, 'antet', to_jsonb(v_cf), 'linii', v_linii_rez")
    expect(SALVEAZA).toContain("IF v_mod = 'salveaza' AND p_linii IS NULL THEN")
    expect(SALVEAZA.indexOf("IF v_mod = 'salveaza' AND p_linii IS NULL THEN")).toBeLessThan(SALVEAZA.indexOf('LOCK TABLE public.comenzi_furnizor IN ROW EXCLUSIVE MODE;'))
    expect(SALVEAZA).toContain("'versiune', v_n.updated_at")
    expect(SALVEAZA).toContain('updated_at = now()')
  })
  it('pragul: O DATA, pe totalul FINAL adunat din reperele trimise, numeric rotunjit la bani, INAINTE de scrieri; dupa scrieri totalul din baza = cel judecat', () => {
    const i = s => { const k = SALVEAZA.indexOf(s); expect(k, s).toBeGreaterThan(-1); return k }
    expect(SALVEAZA).toContain('v_suma_noua := v_suma_veche;')
    expect(SALVEAZA).toContain('v_suma_noua := v_suma_noua + coalesce(v_cant, 0) * coalesce(v_pret, 0);')
    expect(SALVEAZA.split('IF round(v_lei_total, 2) >= 2500 AND NOT v_aprobata THEN').length).toBe(2)
    expect(i('IF round(v_lei_total, 2) >= 2500 AND NOT v_aprobata THEN')).toBeLessThan(i('INSERT INTO public.comenzi_furnizor ('))
    expect(i('CF_CURS_LIPSA')).toBeLessThan(i('INSERT INTO public.comenzi_furnizor ('))
    expect(i('INSERT INTO public.comenzi_furnizor (')).toBeLessThan(i('DELETE FROM public.comenzi_furnizor_linii l'))
    expect(i('DELETE FROM public.comenzi_furnizor_linii l')).toBeLessThan(i('UPDATE public.comenzi_furnizor_linii l'))
    // r2 (jak r1 P1): reperele NOI dupa antet (potrivirea automata vede proiectul final), apoi plasa legaturilor pe proiectul final
    expect(i('UPDATE public.comenzi_furnizor_linii l')).toBeLessThan(i('UPDATE public.comenzi_furnizor c'))
    expect(i('UPDATE public.comenzi_furnizor c')).toBeLessThan(i('INSERT INTO public.comenzi_furnizor_linii ('))
    expect(i('INSERT INTO public.comenzi_furnizor_linii (')).toBeLessThan(i('un reper a ramas legat de cererea altui proiect'))
    expect(i('un reper a ramas legat de cererea altui proiect')).toBeLessThan(i('IF v_suma_db IS DISTINCT FROM v_suma_noua THEN'))
    expect(SALVEAZA).toContain('IF v_emitere OR v_formalizare OR v_crestere THEN')
    expect(SALVEAZA).toContain("'total_lei', CASE WHEN v_lei_total IS NULL THEN NULL ELSE trim_scale(round(v_lei_total, 2)) END")
    expect(SALVEAZA).toContain("v_lei_total := CASE WHEN v_lei_nou THEN v_suma_noua WHEN v_n.curs_ron IS NOT NULL THEN v_suma_noua * v_n.curs_ron END;")
    expect(SALVEAZA).not.toMatch(/::float|::double|::real/)
  })
  it('legatura cu cererea interna (r63 pe #1527 r4): alt proiect / fel / material / cantitate sub cerere = refuz; ruperea doar explicita (desprinde)', () => {
    for (const c of ['CF_LEGATURA_PROIECT', 'CF_LEGATURA_SERVICII', 'CF_LEGATURA_MATERIAL', 'CF_LEGATURA_CANTITATE', 'CF_LEGATURA_DESPRINDERE', 'CF_LEGATURA_INVALIDA']) expect(SALVEAZA).toContain(c)
    expect(SALVEAZA).toContain("v_desprinde := coalesce((j ->> 'desprinde')::boolean, false);")
    // r4: legatura PASTRATA judeca doar ce se schimba acum (material / UM schimbat, cantitate care scade, comanda mutata); cea noua, tot
    // r6 (review r63 #1541 r5, P1): scaderea pe o legatura PASTRATA se judeca doar pe ciorna (pe comanda emisa legatura ramane, ca pe main)
    expect(SALVEAZA).toContain("IF (v_cl.nou OR (v_cl.scade AND v_cf.status = 'draft')) AND v_cl.cant < v_cl.cl_cant THEN")
    expect(SALVEAZA).toContain('IF (v_cl.nou OR v_cl.schimba_mat)\n')
    expect(SALVEAZA).toContain('IF (v_cl.nou OR v_mutata) AND (v_cl.cl_id IS NULL')
    expect(SALVEAZA).toContain('v_scade := coalesce(v_cant < v_l.cantitate, true);')
    expect(SALVEAZA).toContain('AND (v_mutata OR NOT (l.id = ANY (v_pastrate_leg)))) THEN')
    expect(SALVEAZA).toContain('CF_LINIE_RECEPTIONATA')
    expect(SALVEAZA).toContain('CF_MATERIAL_RECEPTIONAT')
  })
  it('plasa pe linii: ancora pe stiva la ambele capete + adancimea 1; corpul judeca nerotunjit (plasa, nu regula)', () => {
    const nou = corpPragNou()
    expect(nou).toContain('GET DIAGNOSTICS v_lant = PG_CONTEXT;')
    expect(nou).toContain('IF pg_trigger_depth() = 1')
    expect(nou).toContain("'^PL/pgSQL function (public\\.)?fn_cfl_prag_aprobare\\(\\) line [0-9]+ at GET DIAGNOSTICS' || chr(10)")
    expect(nou).toContain("fn_cf_salveaza\\(uuid,bigint,timestamp with time zone,jsonb,jsonb,text\\) line [0-9]+ at SQL statement$'")
    expect(nou).toContain('FOR NO KEY UPDATE NOWAIT;')
    expect(nou).toContain('prin repere')
    // r5 (jak, filele vechi): pe o comanda nejudecata nimic NOWAIT inaintea iesirii; FOR SHARE cu asteptare si recitire
    const iNowait = nou.indexOf('FOR NO KEY UPDATE NOWAIT;'), iShare = nou.indexOf('WHERE c.id = NEW.comanda_furnizor_id FOR SHARE;\n')
    expect(iShare).toBeGreaterThan(0)
    expect(iShare).toBeLessThan(iNowait)
    expect(nou.split('NOWAIT;').length - 1).toBe(1)
    expect(nou).toMatch(/FOR SHARE;\n    IF \(v_cf\.status NOT IN \('emisa', 'in_tranzit', 'ajunsa', 'receptionata', 'in_stoc'\) OR coalesce\(v_cf\.fara_formular, false\)\) IS TRUE THEN\n      RETURN NULL;/)
  })
  it('drepturi: EXECUTE doar authenticated (+ proprietar), DEFINER, search_path fixat; postconditiile verifica ACL-ul exact', () => {
    expect(MIG).toContain(`REVOKE ALL ON FUNCTION public.fn_cf_salveaza(uuid, bigint, timestamptz, jsonb, jsonb, text) FROM PUBLIC, anon, authenticated, service_role;`)
    expect(MIG).toContain(`GRANT EXECUTE ON FUNCTION public.fn_cf_salveaza(uuid, bigint, timestamptz, jsonb, jsonb, text) TO authenticated;`)
    expect(MIG).toContain("IS DISTINCT FROM ARRAY['authenticated|postgres|EXECUTE|false', 'postgres|postgres|EXECUTE|false']")
    expect(MIG).toMatch(new RegExp(ANTET_SALVEAZA.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\nLANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS \\$f\\$'))
  })
  it('poarta Izometriei (clona 28.12.2026, a4e661a2: PORTI_ROSII_NOI): niciun corp nou nu e „mutator de cale” (samanta portii = set_config / search_path in prosrc, si in comentarii)', () => {
    // samanta din fn_izo_porti_lipsa (20270229b): k.corp ~* '(set_config|search_path)'; fn_cfl_prag_aprobare numeste fn_cf_salveaza (stiva), deci
    // un mutator in fn_cf_salveaza inroseste trigger-ele trg_cfl_prag_aprobare si (prin fn_cf_curs_regula_intern) trg_cf_curs_valuta
    const SAMANTA = /(set_config|search_path)/i
    for (const [nume, corp] of [['fn_cf_salveaza', SALVEAZA], ['fn_cfl_prag_aprobare (nou)', corpPragNou()], ['fn_cf_retur_inregistreaza (nou)', corpReturNou()],
      ['fn_cf_retur_anuleaza (nou)', corpAnuleazaNou()]]) expect(corp, nume).not.toMatch(SAMANTA)
    // plafonul de asteptare ramane, pe numele fix al parametrului, o singura data, inaintea primului LOCK TABLE
    expect(SALVEAZA.split("SET LOCAL lock_timeout = '5000ms';").length).toBe(2)
    expect(faraComentarii(SALVEAZA).match(/\bSET\s+(LOCAL|SESSION)\b/gi)).toEqual(['SET LOCAL'])
    // proba locala cu poarta reala (t7) exista si cere exact cele doua lipsuri pe forma a4e661a2
    const P = brut(F_PGLITE)
    expect(P).toContain("if (ruleaza('t7'))")
    expect(P).toContain('trigger trg_cf_curs_valuta on table comenzi_furnizor → fn_cf_curs_valuta() (obiect din catalog care cheamă un mutator de cale)')
    expect(P).toContain('trigger trg_cfl_prag_aprobare on table comenzi_furnizor_linii → fn_cfl_prag_aprobare() (obiect din catalog care cheamă un mutator de cale)')
  })
})

describe('20270326b: anularea returului cu valoarea in lei (P1.4)', () => {
  it('corpurile de azi = 20270110a verbatim (c_*_azi in preflight; revenirea le pune VERBATIM); cele noi = azi + inlocuiri numarate, reversibile', () => {
    expect(constanta(MIG_B, 'c_retur_azi')).toEqual([md5(corpReturAzi())])
    expect(constanta(MIG_B, 'c_anuleaza_azi')).toEqual([md5(corpAnuleazaAzi())])
    expect(constanta(REV_B, 'c_retur')).toEqual([md5(corpReturAzi())])
    expect(constanta(REV_B, 'c_anuleaza')).toEqual([md5(corpAnuleazaAzi())])
    expect(corpDin(F_REV_B, ANTET_RETUR_OR)).toBe(corpReturAzi())
    expect(corpDin(F_REV_B, ANTET_ANULEAZA_OR)).toBe(corpAnuleazaAzi())
    const retur = corpReturNou(), anuleaza = corpAnuleazaNou()
    expect(corpDin(F_MIG_B, ANTET_RETUR_OR)).toBe(retur)
    expect(corpDin(F_MIG_B, ANTET_ANULEAZA_OR)).toBe(anuleaza)
    expect(constanta(MIG_B, 'c_retur')).toEqual([md5(retur)])
    expect(constanta(MIG_B, 'c_anuleaza')).toEqual([md5(anuleaza)])
    expect(constanta(REV_B, 'c_retur_nou')).toEqual([md5(retur)])
    expect(constanta(REV_B, 'c_anuleaza_nou')).toEqual([md5(anuleaza)])
    expect(CLONA_B).toContain(md5(retur))
    expect(CLONA_B).toContain(md5(anuleaza))
    let s = retur; for (const [a, b] of [...INLOCUIRI_RETUR].reverse()) s = s.replace(b, () => a); expect(s).toBe(corpReturAzi())
    s = anuleaza; for (const [a, b] of [...INLOCUIRI_ANULEAZA].reverse()) s = s.replace(b, () => a); expect(s).toBe(corpAnuleazaAzi())
  })
  it('regula: miscarea returului poarta costul mediu in lei la plecare; anularea pune la loc acea valoare (fara ea: fara pret, ca azi), nu costul de atunci', () => {
    const retur = corpReturNou(), anuleaza = corpAnuleazaNou()
    expect(retur).toContain("'comanda_furnizor_retur', v_id, v_uid, v_cost)")
    expect(anuleaza).toContain('SELECT m.pret_unitar INTO v_pret_lei FROM public.stocuri_miscari m WHERE m.id = v_t.stoc_miscare_id;')
    // r4 (review r63): fara rezerva "pretul liniei" (un retur dinaintea migrarii ar fi fost reevaluat: 550 in loc de 600)
    expect(anuleaza).not.toMatch(/curs_ron|v_l\.pret_unitar|v_cf\b/)
    expect(anuleaza.split('v_pret_lei').length - 1).toBe(3)   // declaratia, citirea de pe miscarea returului, INSERT-ul anularii
    expect(anuleaza).toContain("'retur_furnizor_anulare'")
    expect(MIG_B).toContain("necesita 20270325a si 20270325b aplicate")
    expect(constanta(MIG_B, 'c_aplica_325b')).toEqual([brut('supabase/tests/20270325b_stocuri_cost_necunoscut.test.js').match(/MD5_NOU = '([0-9a-f]{32})'/)[1]])
  })
})

describe('20270326a / 20270326b: forma pentru runner, probele pe clona, scriptul de concurenta, ecranul', () => {
  for (const [nume, t, marcaj, lock] of [
    ['migrarea 326a', MIG, `${NUME}:`, 'LOCK TABLE public.comenzi_furnizor_linii IN SHARE ROW EXCLUSIVE MODE;'],
    ['revenirea 326a', REV, `${NUME}_ROLLBACK:`, 'LOCK TABLE public.comenzi_furnizor_linii IN SHARE ROW EXCLUSIVE MODE;'],
    ['migrarea 326b', MIG_B, `${NUME_B}:`, 'LOCK TABLE public.comenzi_furnizor_retururi IN SHARE ROW EXCLUSIVE MODE;'],
    ['revenirea 326b', REV_B, `${NUME_B}_ROLLBACK:`, 'LOCK TABLE public.comenzi_furnizor_retururi IN SHARE ROW EXCLUSIVE MODE;']]) {
    it(`${nume}: fara CR / BOM, fara BEGIN / COMMIT, garda cu marcajul exact, fara SQL dinamic, lock-urile inaintea preflight-ului, NOTIFY la final, nicio scriere de date in afara corpurilor`, () => {
      expect(t.includes(CR)).toBe(false)
      expect(t.charCodeAt(0)).not.toBe(0xfeff)
      expect(faraComentarii(t)).not.toMatch(/^\s*(BEGIN|COMMIT|ROLLBACK)\s*;/im)
      expect(t).toContain(`current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '${marcaj}' || txid_current()`)
      expect(t).toMatch(/^-- IZO_PORTI: neatins - /m)
      expect(faraComentarii(t)).not.toMatch(/\bEXECUTE\s+(format|'|\$|v_|q)/i)
      expect(t.indexOf(lock)).toBeGreaterThan(-1)
      expect(t.indexOf(lock)).toBeLessThan(t.indexOf('DO $pre$'))
      expect(t.trimEnd().endsWith("NOTIFY pgrst, 'reload schema';")).toBe(true)
      expect(faraComentarii(faraCorpuri(t))).not.toMatch(/^\s*(INSERT|UPDATE|DELETE|TRUNCATE)\b/im)
    })
  }
  it('versiunile: 326a = 20270326100000 / revenirea 100001; 326b = 20270326200000 / 200001; NEAPLICATE', () => {
    expect(MIG.startsWith('-- Version 20270326100000. NEAPLICAT.')).toBe(true)
    expect(REV).toMatch(/^-- REVENIRE 20270326a_achizitii_comanda_salvare_server\. Versiunea 20270326100001\. NEAPLICAT\./)
    expect(MIG_B.startsWith('-- Version 20270326200000. NEAPLICAT.')).toBe(true)
    expect(REV_B).toMatch(/^-- REVENIRE 20270326b_achizitii_retur_valoare_lei\. Versiunea 20270326200001\. NEAPLICAT\./)
    // ordinea: 326a cere 325a + 325b nu (independenta); 326b cere 325a + 325b; revenirea 325a cere revenirea 326a (plasa cu corpul 326a)
    expect(MIG).toMatch(/necesita 20270325a aplicata/)
    expect(MIG_B).toMatch(/necesita 20270325a si 20270325b aplicate/)
  })
  it('probele pe clona: ASCII, fara CR / BOM, fara \\ir, ROLLBACK la final, S1..S9 (326a) / S1..S3 (326b), linia finala GATA; mesajele de refuz cer refuzul FUNCTIEI (la / peste pragul)', () => {
    for (const c of [CLONA, CLONA_B]) {
      expect(c.includes(CR)).toBe(false)
      expect(/^[\x09\x0a\x20-\x7e]*$/.test(c)).toBe(true)
      expect(faraComentarii(c)).not.toMatch(/\\ir\b/)
      expect(c).toMatch(/^ROLLBACK;\s*$/m)
      expect(c).toMatch(/^\\set ON_ERROR_STOP 1$/m)
    }
    for (let n = 1; n <= 13; n++) expect(CLONA).toContain(`'OK S${n}:`)
    // r4: S10 golirea, S11 aprobatorul (emite_aprobare), S12 confirmarea juridica, S13 termenul pe legatura veche
    expect(CLONA).toContain("'emite_aprobare')")
    expect(CLONA).toContain('{"goleste_confirmat": true}')
    expect(CLONA).toContain("'confirmare_juridica_reconfirmata', true")
    for (let n = 1; n <= 3; n++) expect(CLONA_B).toContain(`'OK S${n}:`)
    expect(CLONA).toContain("SELECT 'PROBA_20270326a_GATA neacoperite=' || current_setting('proba.neacoperit') AS rezultat;")
    expect(CLONA_B).toContain("SELECT 'PROBA_20270326b_GATA neacoperite=' || current_setting('proba.neacoperit') AS rezultat;")
    expect(CLONA).toContain("NOT LIKE '%ajunge la 2600 lei, la / peste pragul%'")
    expect(CLONA).toContain("NOT LIKE '%ajunge la 2500 lei, la / peste pragul%'")
    expect(CLONA).toContain("NOT LIKE '%ajunge la 3000 lei, la / peste pragul%'")
    expect(CLONA).toContain("to_jsonb(116.666::numeric)")
    // S9: apelul DIRECT (calea PostgREST) la nivelul de sus, nu prin ajutorul plpgsql (stiva diferita)
    expect(CLONA).toMatch(/^SELECT set_config\('proba\.r9', public\.fn_cf_salveaza\(gen_random_uuid\(\), pg_temp\.p_g\('cf9'\)::bigint/m)
    expect(CLONA).toContain("'{\"curs_ron\": 4.9}'::jsonb")
    expect(CLONA).toContain("LIKE '%prin repere%'")
    // versiunea: intr-o tranzactie now() e constant -> clientul vechi e simulat cu versiunea - 1 s (mutarea reala: PGlite + concurenta C4)
    expect(CLONA).toContain("v_veche := pg_temp.p_ver(cf) - interval '1 second';")
    // rolurile: 326b revine la utilizatorul probei inaintea semintelor directe in stocuri (scrierea directa e retrasa de la authenticated din 20270320a)
    expect(CLONA_B).toContain('  RESET ROLE;\n  INSERT INTO public.stocuri (')
  })
  it('scriptul de concurenta: bash strict, poarta de mediu, C1..C5, asteapta 55P03 (lock_timeout) si conflict, PROBA_CONCURENTA_GATA, fara CR, curatenie in trap', () => {
    expect(CONC.startsWith('#!/usr/bin/env bash\n')).toBe(true)
    expect(CONC).toContain('set -euo pipefail')
    expect(CONC).toContain('[ "${PROBA_326_CLONA_SCRIE:-}" = da ] ||')
    for (const c of ['C1', 'C2', 'C3', 'C4', 'C5']) expect(CONC).toMatch(new RegExp(`^#\\s+${c}:`, 'm'))
    expect(CONC).toContain('55P03')
    expect(CONC).toContain('"conflict": true')
    expect(CONC).toContain('PROBA_CONCURENTA_GATA')
    expect(CONC).toMatch(/^trap curata EXIT/m)
    expect(CONC.includes(CR)).toBe(false)
    // r3 (jak r2): \gset pe aceeasi linie cu instructiunea fara ";" (dupa ";" ar retrimite-o); C6 dovedeste "nimic scris" in tranzactia lui S
    expect(CONC).not.toMatch(/\\n\\\\gset/)
    expect(CONC).toContain('%s \\\\gset')
    expect(CONC).toContain('[ "$S_JUR" = "$JURNAL0" ]')
    expect(CONC).toMatch(/pg_blocking_pids\(w\.pid\)/)
    // r4 (review r63): C7 = emite_aprobare fata de retragerea aprobarii, in ambele sensuri; comanda de proba -A stearsa in trap si verificat
    expect(CONC).toMatch(/^#\s+C7:/m)
    expect(CONC).toContain("'emite_aprobare') AS r;")
    expect(CONC).toMatch(/pas_h 26 "\$RETRAGE_A"[\s\S]*sesiune_s "\$EMITE_A"/)
    expect(CONC).toMatch(/pas_h 30 "\$EMITE_A"[\s\S]*sesiune_s "RESET ROLE; \$RETRAGE_A"/)
    expect(CONC).toMatch(/if \[ -n "\$CF2" \]; then\n\s+"\$\{PSQL\[@\]\}" -c "\$STERGE_A"/)
    expect(CONC).toContain("numar_comanda IN ('$NR', '$NR-A')")
    // r5 (jak): C8 = reperul inserat direct pe o comanda nejudecata asteapta antetul (blocat in pg_locks), apoi trece
    expect(CONC).toMatch(/^#\s+C8:/m)
    expect(CONC).toMatch(/sesiune_s_fundal "INSERT INTO public\.comenzi_furnizor_linii [^\n]*RETURNING id AS r;"\nasteapta_s_blocata C8 "\$PIDH8"\nopreste_h 35 'ROLLBACK;'/)
  })
  it('.gitattributes tine migrarile, revenirile, probele, scripturile si modulul ecranului pe LF', () => {
    const ga = brut('.gitattributes')
    for (const p of [F_MIG, F_REV, 'supabase/tests/20270326a_*', F_MIG_B, F_REV_B, 'supabase/tests/20270326b_*', 'scripts/achizitii/20270326a_corpuri.mjs', F_PGLITE,
      'src/achizitiiSalvare.js', 'src/achizitiiSalvare.test.js']) expect(ga).toContain(`${p} text eol=lf`)
    expect(F_TEST).toBe('supabase/tests/20270326a_achizitii_comanda_server.test.js')
    const pg = brut(F_PGLITE)
    expect(pg.startsWith('#!')).toBe(false)   // .mjs cu shebang pica in vitest pe CRLF
    expect(pg.includes(CR)).toBe(false)
  })
  it('ecranul: salvarea / emiterea / reperele trec DOAR prin fn_cf_salveaza; nicio scriere directa pe repere din browser; pragul comparat cu rotunjirea serverului', () => {
    const ecran = brut('src/Achizitii.jsx'), modul = brut('src/achizitiiSalvare.js')
    expect(modul).toContain("export const RPC_SALVARE = 'fn_cf_salveaza'")
    expect(modul).toContain("export const MODURI_SALVARE = ['salveaza', 'linii', 'emite', 'emite_aprobare']")
    expect(ecran).not.toMatch(/from\('comenzi_furnizor_linii'\)\s*\.\s*(insert|delete|upsert|update)\(/)
    expect(ecran).not.toMatch(/from\('comenzi_furnizor'\)\s*\.\s*insert\(/)
    expect(ecran).toMatch(/planSalvare\(\{/)
    expect(ecran).toMatch(/rezultatSalvare\(rez\)/)
    expect(ecran).toContain('ID_PLAN.emitere(c.id, cine.uid)')   // r5: planul emiterii e al utilizatorului logat
    expect(ecran).toContain('ID_PLAN.salvare(')
    // pragul in ecran: aceeasi rotunjire la bani ca serverul (round(total, 2) >= 2500; (15 x 32,80 + 8) x 5 = 2500)
    expect(brut('src/achizitiiCurs.js')).toContain('export const leiRotunjiti = lei => (lei == null ? null : Math.round(Number(lei) * 100) / 100)')
  })
})
