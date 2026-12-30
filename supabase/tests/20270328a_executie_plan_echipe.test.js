// Executie / fila "Echipe" (20270328a): planul echipelor, preluat din zi in zi, PR 2 = baza de date. Verificari STATICE (fara BD):
// (1) forma pentru runner (fara CR / BOM, fara BEGIN / COMMIT, garda cu marcajul exact de doua ori, versiunile, fara SQL dinamic, lock-urile
//     inaintea preflight-ului, NOTIFY la final, nicio scriere de date in afara corpurilor), migrarea SI revenirea;
// (2) amprentele: revenirea si proba pe clona cer exact corpurile din migrare (md5 fara CR), lantul de drept identic in migrare si revenire
//     si cu amprentele 20261209a / 20261225a;
// (3) regulile, citite din text: identitatea doar din auth.uid(), drepturile (REVOKE de la PUBLIC / anon / authenticated / service_role,
//     EXECUTE doar pe cele 2 RPC-uri, DEFINER doar ele), RLS pe toate tabelele, niciun tabel al altui modul scris, nicio coloana sensibila
//     citita, cheia cererii inaintea versiunii, ordinea lock-urilor (tinta, apoi sursa), refuzurile cu cod stabil (HINT) si SQLSTATE PT4xx;
// (4) contractul cu ecranul: forma cererii = iesirea lui diferente() din src/echipePlan/echipePlanLogica.js (cheile, citite din logica, nu
//     copiate), bifa „completa” dupa echipeSchimbate() (decizia owner-ului 30.12.2026), preluarea din componenta de baza;
// (5) probele: clona (ASCII, ROLLBACK, S0..S9), concurenta (bash strict, nimic comis implicit, C1..C12), PGlite (fara shebang), .gitattributes.
// Comportamentul pe BD: supabase/tests/pglite/20270328a_executie_plan_echipe_local.mjs (PGlite, t0..t6) si probele pe clona (coordonatoarea).
import { describe, it, expect } from 'vitest'
import { readFileSync, existsSync } from 'node:fs'
import { createHash } from 'node:crypto'
import * as L from '../../src/echipePlan/echipePlanLogica.js'

const NUME = '20270328a_executie_plan_echipe'
const F_MIG = `supabase/migrations/${NUME}.sql`, F_REV = `supabase/revenire/${NUME}_ROLLBACK.sql`
const F_CLONA = `supabase/tests/${NUME}_clona.sql`, F_CONC = `supabase/tests/${NUME}_concurenta.sh`, F_PGLITE = `supabase/tests/pglite/${NUME}_local.mjs`
const F_DOC = 'docs/executie/ECHIPE_BD.md'
const brut = p => readFileSync(new URL('../../' + p, import.meta.url), 'utf8')
const MIG = brut(F_MIG), REV = brut(F_REV), CLONA = brut(F_CLONA), CONC = brut(F_CONC), PGL = brut(F_PGLITE)
const NL = String.fromCharCode(10), CR = String.fromCharCode(13)
const md5 = s => createHash('md5').update(s, 'utf8').digest('hex')
const faraComentarii = t => t.split(NL).filter(l => !/^\s*--/.test(l)).join(NL)
const faraCorpuri = t => t.replace(/AS \$(fn|lant|str)\$[\s\S]*?\$\1\$;/g, '').replace(/DO \$(\w+)\$[\s\S]*?\$\1\$;/g, '')

// corpurile functiilor publice din migrare: semnatura (forma regprocedure) -> prosrc
const SEMNATURI = {
  trg_executie_plan_doar_adaugare: 'public.trg_executie_plan_doar_adaugare()',
  fn_executie_plan_refuz: 'public.fn_executie_plan_refuz(text, text, text, jsonb)',
  fn_executie_plan_azi: 'public.fn_executie_plan_azi()',
  fn_executie_plan_data: 'public.fn_executie_plan_data(jsonb)',
  fn_executie_plan_chei: 'public.fn_executie_plan_chei(jsonb)',
  fn_executie_plan_text_ok: 'public.fn_executie_plan_text_ok(text, integer)',
  fn_executie_plan_id: 'public.fn_executie_plan_id(jsonb, bigint)',
  fn_executie_plan_canonic: 'public.fn_executie_plan_canonic(text)',
  fn_executie_plan_sarcina_ok: 'public.fn_executie_plan_sarcina_ok(jsonb)',
  fn_executie_plan_valideaza: 'public.fn_executie_plan_valideaza(jsonb)',
  fn_executie_plan_sursa: 'public.fn_executie_plan_sursa(bigint, date)',
  fn_executie_plan_membri: 'public.fn_executie_plan_membri(date, bigint, boolean, integer[], integer[])',
  fn_executie_plan_stare: 'public.fn_executie_plan_stare(bigint, date)',
  fn_executie_plan_disponibilitate: 'public.fn_executie_plan_disponibilitate(bigint, date, integer[], integer[])',
  fn_executie_plan_liste: 'public.fn_executie_plan_liste(bigint, date, integer[])',
  fn_executie_plan_raspuns: 'public.fn_executie_plan_raspuns(bigint, date, integer[], integer[])',
  fn_executie_plan_aplica: 'public.fn_executie_plan_aplica(jsonb, text)',
  fn_executie_plan_citeste: 'public.fn_executie_plan_citeste(bigint, date, jsonb)',
  fn_executie_plan_salveaza_lot: 'public.fn_executie_plan_salveaza_lot(jsonb)',
}
const RPC = ['fn_executie_plan_citeste', 'fn_executie_plan_salveaza_lot']
const CORPURI = Object.fromEntries([...MIG.matchAll(/^CREATE FUNCTION public\.(\w+)\(([\s\S]*?) AS \$fn\$([\s\S]*?)\$fn\$;/gm)].map(m => [m[1], m[3]]))
const ANTETE = Object.fromEntries([...MIG.matchAll(/^CREATE FUNCTION public\.(\w+)\(([\s\S]*?) AS \$fn\$/gm)].map(m => [m[1], m[2]]))
const arr = a => `ARRAY[${a.map(x => `'${x}'`).join(', ')}]`
const chei = o => Object.keys(o).sort()

describe('20270328a: forma pentru runner', () => {
  for (const [nume, t, marcaj, versiune] of [['migrarea', MIG, `${NUME}:`, '-- Version 20270328100000. NEAPLICAT.'],
    ['revenirea', REV, `${NUME}_ROLLBACK:`, `-- REVENIRE ${NUME}. Versiunea 20270328100001. NEAPLICAT.`]]) {
    it(`${nume}: fara CR / BOM, fara BEGIN / COMMIT, marcajul exact de doua ori (start + final), versiunea, fara SQL dinamic, NOTIFY la final`, () => {
      expect(t.includes(CR)).toBe(false)
      expect(t.charCodeAt(0)).not.toBe(0xfeff)
      expect(t.startsWith(versiune)).toBe(true)
      expect(faraComentarii(t)).not.toMatch(/^\s*(BEGIN|COMMIT|ROLLBACK)\s*;/im)
      expect(t.split(`current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '${marcaj}' || txid_current()`).length - 1).toBe(2)
      expect(t).toMatch(/^-- IZO_PORTI: neatins/m)
      expect(faraComentarii(t)).not.toMatch(/\bEXECUTE\s+(format|'|\$|v_|q|s\b)/i)
      expect(t).toContain("PERFORM set_config('lock_timeout', '2000ms', true);")
      expect(t).toContain('SET LOCAL search_path = public, pg_temp;')
      expect(t.trimEnd().endsWith("NOTIFY pgrst, 'reload schema';")).toBe(true)
      expect(faraComentarii(faraCorpuri(t))).not.toMatch(/^\s*(INSERT|UPDATE|DELETE|TRUNCATE)\b/im)
    })
  }
  it('lock-urile pe tabelele referite (executie_proiecte, employees, logistica_active) inaintea preflight-ului, in aceeasi ordine in revenire', () => {
    const Lk = ['LOCK TABLE public.executie_proiecte IN SHARE ROW EXCLUSIVE MODE;', 'LOCK TABLE public.employees IN SHARE ROW EXCLUSIVE MODE;',
      'LOCK TABLE public.logistica_active IN SHARE ROW EXCLUSIVE MODE;']
    for (const t of [MIG, REV]) {
      const i = Lk.map(l => t.indexOf(l))
      expect(i.every(x => x > 0)).toBe(true)
      expect(i[0]).toBeLessThan(i[1]); expect(i[1]).toBeLessThan(i[2])
      expect(i[2]).toBeLessThan(t.indexOf('DO $pre$'))
    }
  })
  it('scriptul runner-ului si validatorul de livrare exista (formatul cerut de scripts/livrare_migrare.sh)', () => {
    expect(existsSync(new URL('../../scripts/livrare_migrare.sh', import.meta.url))).toBe(true)
    expect(MIG).toMatch(/^-- Version 20270328100000\. NEAPLICAT\. Runner: scripts\/livrare_migrare\.sh/)
  })
})

describe('20270328a: amprentele', () => {
  it('19 functii publice in migrare, exact cele asteptate (fara copierea saptamanii)', () => {
    expect(Object.keys(CORPURI).sort()).toEqual(Object.keys(SEMNATURI).sort())
    expect(MIG.split(/^CREATE FUNCTION public\./m).length - 1).toBe(19)
    expect(MIG).not.toContain('copiaza_saptamana')
  })
  it('revenirea si proba pe clona cer exact corpurile din migrare (md5 fara CR), pe semnatura lor', () => {
    for (const [f, s] of Object.entries(SEMNATURI)) {
      const m = md5(CORPURI[f].split(CR).join(''))
      expect(REV, f).toContain(`('${s}', '${m}',`)
      expect(CLONA, f).toContain(`('${s}', '${m}',`)
    }
  })
  it('lantul de drept (fn_executie_nod_drept + 5): acelasi bloc in migrare si revenire, cu amprentele 20261209a / 20261225a', () => {
    const bloc = t => { const a = t.indexOf('-- >>> LANT_DREPT_20270328a'), b = t.indexOf('-- <<< LANT_DREPT_20270328a'); expect(a).toBeGreaterThan(0); expect(b).toBeGreaterThan(a); return t.slice(a, b) }
    expect(bloc(REV)).toBe(bloc(MIG))
    for (const m of ['1f0faa030d0459412aafb6e1a024beff', 'bd4320f76e9f36f492c7186c0a982155', 'b863c5324684dbf4eb9af81474fbc4e1', '9a07e0089139e54ba5c6a0cfaaf093cc',
      'd9e123a46b83530a7203d4a24da5cf9b', 'e7cf9b852002a1c1cbe781772c33bf0c']) {
      expect(bloc(MIG)).toContain(m)
      expect(brut('supabase/migrations/20261225a_executie_uscare.sql').includes(m) || brut('supabase/migrations/20261209a_executie_acces_proiect.sql').includes(m), m).toBe(true)
    }
  })
  it('structura tabelelor: acelasi bloc STRUCTURA in migrare si revenire, aceeasi amprenta md5 in postconditie si in revenire', () => {
    const bloc = t => { const a = t.indexOf('-- >>> STRUCTURA_20270328a'), b = t.indexOf('-- <<< STRUCTURA_20270328a'); expect(a).toBeGreaterThan(0); expect(b).toBeGreaterThan(a); return t.slice(a, b) }
    expect(bloc(REV)).toBe(bloc(MIG))
    const am = t => [...t.matchAll(/IF md5\(s\) IS DISTINCT FROM '([0-9a-f]{32})' THEN/g)].map(m => m[1])
    expect(am(MIG)).toHaveLength(1)
    expect(am(REV)).toEqual(am(MIG))
    for (const t of [MIG, REV]) expect(t).toContain('DROP FUNCTION pg_temp.structura_20270328a();')
    // amprenta acopera si securitatea: proprietar, RLS / FORCE, drepturi cu grant option pe tabele / coloane / secvente, politici, trigger-e,
    // proprietatile si EXECUTE-ul functiilor, regulile, mostenirea, optiunile, coloanele generate, secventele
    const b = bloc(MIG)
    for (const x of ["'tab '", "' rls='", "' force='", "'seq '", "'pol '", "'trg '", "'fn '", "' vol='", "' definer='", "' cfg='",
                     'aclexplode(a.attacl)', 'e.is_grantable::text', "acldefault('r', t.relowner)", "acldefault('s', sq.relowner)", "acldefault('f', fn.proowner)",
                     "' coloane=' || coalesce(tg.tgattr::text, '-')", "'fk '", 'JOIN pg_trigger tg ON tg.tgconstraint = k.oid', 'SET quote_all_identifiers = off AS $str$',
                     'JOIN pg_rewrite rw ON rw.ev_class = t.oid', 'FROM pg_inherits i', "' persist='", "' replident='", "' optiuni='",
                     "' args=' || pg_get_function_arguments(fn.oid)", "' implicite=' || fn.pronargdefaults::text", "' suport=' || fn.prosupport::regproc::text",
                     "' gen=' || a.attgenerated::text", "' colatie='",
                     'FROM pg_sequence s WHERE s.seqrelid = sq.oid', "'dep '", 'dp.refobjid IN (SELECT t.oid FROM t)', "format('%I.%I', cn.nspname, co.collname)"]) {
      expect(b, x).toContain(x)
    }
    for (const t of [MIG, REV]) {
      expect(t.split('\nSET LOCAL quote_all_identifiers = off;\n').length - 1).toBe(1)
      expect(t.indexOf('\nSET LOCAL quote_all_identifiers = off;\n')).toBeLessThan(t.indexOf('-- >>> STRUCTURA_20270328a'))
    }
  })
  it('postconditia si revenirea compara EXACT politicile, trigger-ele si setarile functiilor (lock_timeout doar la salvare)', () => {
    for (const t of [MIG, REV]) {
      expect(t).toContain("executie_plan_alocari.executie_plan_alocari_citire:r:true:authenticated:fn_executie_nod_drept(proiect_id, false):-,")
      expect(t).toContain("executie_plan_jurnal.executie_plan_jurnal_imuabil:27:O:trg_executie_plan_doar_adaugare():0:true,")
      expect(t).toContain("ARRAY['search_path=public, pg_temp', 'lock_timeout=1s']")
    }
  })
})

describe('20270328a: regulile, citite din text', () => {
  it('identitatea doar din auth.uid(): niciun parametru de cont / autor; cele 2 RPC-uri refuza fara cont', () => {
    expect(MIG).not.toMatch(/\bp_(uid|autor|user|profil|profile|cont)\b/i)
    for (const f of RPC) expect(CORPURI[f], f).toMatch(/IF auth\.uid\(\) IS NULL THEN\n\s+PERFORM public\.fn_executie_plan_refuz\('42501', 'PLAN_FARA_CONT'/)
    expect(CORPURI.fn_executie_plan_aplica).toContain('v_uid uuid := auth.uid();')
    // cine a bifat: contul care salveaza (nu un camp din cerere)
    expect(CORPURI.fn_executie_plan_aplica).toContain('completa_de = CASE WHEN NOT cur.la THEN NULL WHEN cur.ex THEN v_uid ELSE e.completa_de END,')
  })
  it('drepturile: DEFINER doar cele 2 RPC-uri, search_path fixat peste tot, EXECUTE doar authenticated pe ele; REVOKE de la toti pe toate 19', () => {
    for (const f of Object.keys(SEMNATURI)) {
      expect(ANTETE[f], f).toContain('SET search_path = public, pg_temp')
      expect(ANTETE[f].includes('SECURITY DEFINER'), f).toBe(RPC.includes(f))
    }
    const revoke = MIG.slice(MIG.indexOf('REVOKE ALL ON FUNCTION'), MIG.indexOf('GRANT EXECUTE ON FUNCTION'))
    for (const s of Object.values(SEMNATURI)) expect(revoke.replace(/\s+/g, ' ')).toContain(s)
    expect(revoke).toMatch(/FROM PUBLIC, anon, authenticated, service_role;/)
    expect(MIG.replace(/\s+/g, ' ')).toContain('GRANT EXECUTE ON FUNCTION public.fn_executie_plan_citeste(bigint, date, jsonb), public.fn_executie_plan_salveaza_lot(jsonb) TO authenticated;')
    expect(faraComentarii(MIG).match(/GRANT EXECUTE/g)).toHaveLength(1)
    expect(ANTETE.fn_executie_plan_salveaza_lot).toContain("SET lock_timeout = '1s'")
    expect(ANTETE.fn_executie_plan_citeste).toContain('STABLE SECURITY DEFINER')
  })
  it('tabelele: RLS pe toate 6, doar SELECT pentru authenticated (nu pe operatii), nicio secventa acordata; politicile prin fn_executie_nod_drept(.., false)', () => {
    const T = ['executie_plan_saptamani', 'executie_plan_echipe', 'executie_plan_echipe_zile', 'executie_plan_alocari', 'executie_plan_operatii', 'executie_plan_jurnal']
    for (const t of T) {
      expect(MIG).toContain(`CREATE TABLE public.${t} (`)
      expect(MIG).toContain(`ALTER TABLE public.${t} ENABLE ROW LEVEL SECURITY;`)
    }
    const grant = MIG.slice(MIG.indexOf('GRANT SELECT ON TABLE'), MIG.indexOf(';', MIG.indexOf('GRANT SELECT ON TABLE')))
    expect(grant).not.toContain('executie_plan_operatii')
    expect(grant).toMatch(/TO authenticated$/)
    expect(faraComentarii(MIG)).not.toMatch(/GRANT (INSERT|UPDATE|DELETE|ALL)/i)
    expect(faraComentarii(MIG)).not.toMatch(/GRANT [^;]*ON SEQUENCE/i)
    expect(MIG.split('USING (public.fn_executie_nod_drept(proiect_id, false))').length - 1).toBe(5)
  })
  it('niciun tabel al altui modul scris (pontaj, alimentari, alocari vechi, instruiri, diurne); trigger-e doar pe operatii / jurnal', () => {
    const cod = faraComentarii(MIG)
    for (const t of ['executie_alocari_personal', 'logistica_alocari', 'logistica_alimentari', 'pontaj', 'instruir', 'diurn', 'employees', 'logistica_active',
                     'executie_proiecte', 'profiles', 'hr_']) {
      expect(cod, t).not.toMatch(new RegExp(`(INSERT INTO|UPDATE|DELETE FROM|TRUNCATE)\\s+(public\\.)?${t}`, 'i'))
    }
    const trg = [...cod.matchAll(/CREATE TRIGGER \w+[\s\S]*? ON public\.(\w+)/g)].map(m => m[1])
    expect([...new Set(trg)].sort()).toEqual(['executie_plan_jurnal', 'executie_plan_operatii'])
  })
  it('nicio coloana sensibila citita: disponibilitatea (CNP, salariu, observatii, diagnostic, documente, autorizatii), listele (litri, pret, card, sofer, codul absentei)', () => {
    const corp = CORPURI.fn_executie_plan_disponibilitate
    expect(corp).not.toMatch(/\b(cnp|salariu\w*|observatii|diagnostic\w*|numar_autorizatie|pdf_url|fisier\w*|motiv\w*|telefon|email)\b/i)
    expect(corp).not.toMatch(/\bc\.tip\b/)
    for (const f of Object.keys(CORPURI)) expect(CORPURI[f], f).not.toMatch(/\b(cnp|salariu\w*|numar_autorizatie|diagnostic_lucrari|litri|pret_litru|card_nr|sofer_nume)\b/i)
    expect(corp).toContain('AND public.fn_executie_nod_drept(pr.id, false)),')
    // pontajul: codul absentei NU iese, doar verdictul (o singura citire a coloanei, ca boolean)
    const li = CORPURI.fn_executie_plan_liste
    expect(li.split('norma').length - 1).toBe(2)
    expect(li).toContain("(r.norma IS NOT NULL AND btrim(r.norma) <> '') AS absent")
    expect(li).toContain("jsonb_build_object('stare', 'fara_santier')")
    // numele celui care a bifat: doar profiles.name
    expect(CORPURI.fn_executie_plan_stare).toContain('(SELECT pf.name FROM public.profiles pf WHERE pf.id = e.completa_de)')
  })
  it('cheia cererii (L04) INAINTEA versiunii; CAS pe versiune; tinta FOR UPDATE inaintea sursei FOR SHARE; zilele trecute pe ora Romaniei; lock = PT409', () => {
    const a = CORPURI.fn_executie_plan_aplica
    const i = s => { const k = a.indexOf(s); expect(k, s).toBeGreaterThan(-1); return k }
    expect(i('pg_advisory_xact_lock(')).toBeLessThan(i('FROM public.executie_plan_operatii o WHERE o.autor_id = v_uid AND o.cheie = v_cheie;'))
    expect(i("RETURN r_op.rezultat || jsonb_build_object('deja', true);")).toBeLessThan(i('IF r_s.versiune IS DISTINCT FROM v_versiune THEN'))
    expect(i('FOR UPDATE;')).toBeLessThan(i('IF r_s.versiune IS DISTINCT FROM v_versiune THEN'))
    // ordinea lock-urilor (antetul migrarii): antetul saptamanii-tinta, apoi antetul sursei (o saptamana ANTERIOARA, deci fara ciclu)
    expect(i('IF r_s.versiune IS DISTINCT FROM v_versiune THEN')).toBeLessThan(i('FOR SHARE;'))
    expect(i('FOR SHARE;')).toBeLessThan(i("IF (p -> 'sursa') IS DISTINCT FROM v_sursa THEN"))
    expect(CORPURI.fn_executie_plan_sursa).toContain('s.luni < p_luni ORDER BY s.luni DESC LIMIT 1')
    // jak r8: alegerea sursei sub lacatul pe PROIECT (primele salvari serializate: o saptamana intermediara nu se poate comite intre timp)
    const lp = "PERFORM pg_advisory_xact_lock(hashtextextended('executie_plan.proiect:' || v_proiect::text, 0));"
    expect(a.split(lp).length - 1).toBe(1)
    // jak r9: lacatul pe proiect INAINTEA antetului (cine il asteapta nu tine niciun antet), doar cand antetul nu exista inca comis
    expect(i('pg_advisory_xact_lock(hashtextextended(\'executie_plan.cheie:')).toBeLessThan(i(lp))
    expect(i('IF NOT EXISTS (SELECT 1 FROM public.executie_plan_saptamani s WHERE s.proiect_id = v_proiect AND s.luni = v_luni) THEN')).toBeLessThan(i(lp))
    expect(i(lp)).toBeLessThan(i('INSERT INTO public.executie_plan_saptamani (proiect_id, luni, creat_de, modificat_de)'))
    expect(i(lp)).toBeLessThan(i('WHERE s.id = public.fn_executie_plan_sursa(v_proiect, v_luni) FOR SHARE;'))
    // jak r9: doar READ COMMITTED (alegerea sursei cere un snapshot nou dupa lacat), refuz inaintea oricarui lock
    const iz = "IF current_setting('transaction_isolation') IS DISTINCT FROM 'read committed' THEN"
    expect(i(iz)).toBeLessThan(i('pg_advisory_xact_lock(hashtextextended(\'executie_plan.cheie:'))
    expect(a.slice(i(iz), i(iz) + 200)).toContain("fn_executie_plan_refuz('PT400', 'PLAN_IZOLARE'")
    // jak r8: unicitatea numelui amanata INAINTEA echipelor noi (o echipa noua poate lua numele uneia redenumite / dizolvate), verificata la final
    const amana = 'SET CONSTRAINTS public.executie_plan_echipe_nume_uq DEFERRED;'
    expect(a.split(amana).length - 1).toBe(1)
    expect(i(amana)).toBeLessThan(i("FOR r IN SELECT q.n, q.x FROM jsonb_array_elements(v_dif -> 'echipeNoi')"))
    expect(i('SET CONSTRAINTS public.executie_plan_echipe_nume_uq IMMEDIATE;')).toBeGreaterThan(i('DELETE FROM public.executie_plan_echipe e WHERE e.saptamana_id = r_s.id AND e.id = ANY (v_diz)'))
    expect(i("'PLAN_ZI_TRECUTA'")).toBeLessThan(i('DELETE FROM public.executie_plan_alocari c'))
    expect(a).toContain('EXCEPTION WHEN lock_not_available OR deadlock_detected THEN')
    expect(a).toMatch(/fn_executie_plan_refuz\('PT409', 'PLAN_OCUPAT'/)
    expect(CORPURI.fn_executie_plan_azi).toContain("(now() AT TIME ZONE 'Europe/Bucharest')::date")
    expect(a).not.toMatch(/\bcurrent_date\b/i)
  })
  it('preluarea: din componenta de BAZA a duminicii sursei (exceptiile nu trec), bifa nu trece, citirea nu scrie', () => {
    const m = CORPURI.fn_executie_plan_membri
    expect(m).toContain('a.data = w.sl + 6 AND a.echipa_baza_id IS NOT NULL')
    expect(m).toContain('a.employee_id, a.active_id, a.echipa_baza_id, a.echipa_baza_id, a.ordine, true')
    const a = CORPURI.fn_executie_plan_aplica
    expect(a).toContain('WHERE a.saptamana_id = v_src_id AND a.data = v_src_luni + 6 AND a.echipa_baza_id IS NOT NULL')
    expect(a).toContain('(v_harta ->> a.echipa_baza_id::text)::bigint,\n               (v_harta ->> a.echipa_baza_id::text)::bigint')
    expect(a).toMatch(/INSERT INTO public\.executie_plan_echipe \(saptamana_id, proiect_id, luni, denumire, ordine, sarcina_tip, sarcina_valoare, prima_zi, creat_de, modificat_de\)\n\s+VALUES \(r_s\.id, v_proiect, v_luni, r\.denumire/)
    expect(CORPURI.fn_executie_plan_stare).toContain("'completa', e.proprie AND e.completa,")
    // citirile: functii STABLE, fara scrieri
    for (const f of ['fn_executie_plan_sursa', 'fn_executie_plan_membri', 'fn_executie_plan_stare', 'fn_executie_plan_disponibilitate', 'fn_executie_plan_liste',
                     'fn_executie_plan_raspuns', 'fn_executie_plan_citeste']) {
      expect(ANTETE[f], f).toMatch(/\bSTABLE\b/)
      expect(CORPURI[f], f).not.toMatch(/\b(INSERT|UPDATE|DELETE)\b/)
    }
  })
  it('zilele trecute: sarcina zilelor trecute se fixeaza la schimbarea sarcinii saptamanii (decizia 8 = A); echipa noua incepe azi', () => {
    const a = CORPURI.fn_executie_plan_aplica
    expect(a).toContain('WHERE v_luni + g.k < v_azi AND v_luni + g.k >= e.prima_zi')
    expect(a).toContain('greatest(v_luni, v_azi), v_uid, v_uid) RETURNING id INTO v_id;')
    expect(MIG).toContain('CONSTRAINT executie_plan_echipe_prima_zi_ck CHECK (prima_zi BETWEEN luni AND luni + 6)')
  })
  it('jurnalul pastreaza: preluarea, echipele (noi / dizolvate / redenumite / sarcini / bife), mutarile cu de / la, sarcinile pe zi fixate / sterse', () => {
    const a = CORPURI.fn_executie_plan_aplica
    expect(MIG).toContain('  sarcini_zi jsonb NOT NULL,')
    expect(MIG).toContain('  preluare jsonb,')
    expect(a).toContain("jsonb_build_object('noi', v_j_noi, 'dizolvate', v_j_diz, 'redenumite', v_j_ren, 'sarcini', v_j_sar, 'complete', v_j_com)")
    expect(a).toContain("jsonb_build_object('fixate', v_fixate, 'sterse', v_sterse)")
  })
  it('refuzurile: SQLSTATE de clasa PT4xx / 42501 si un cod stabil (HINT) PLAN_*; toate codurile sunt descrise in documentul pentru ecran', () => {
    const coduri = [...new Set([...MIG.matchAll(/fn_executie_plan_refuz\('(PT4\d\d|42501)', '(PLAN_[A-Z_]+)'/g)].map(m => m[2]))].sort()
    expect(coduri.length).toBeGreaterThanOrEqual(20)
    expect(MIG).not.toMatch(/fn_executie_plan_refuz\('(?!PT4\d\d|42501)/)
    const doc = brut(F_DOC)
    for (const c of [...coduri, 'PLAN_JURNAL_IMUABIL']) expect(doc, c).toContain(c)
  })
})

describe('20270328a: contractul cu ecranul (echipePlanLogica.js)', () => {
  // un plan mic al ecranului: o echipa noua, un om mutat, bifa pusa -> diferente() da toate listele
  const ZI = '2027-01-04', AZI = { azi: '2027-01-01' }
  const p0 = L.creeazaPlan({ saptamana: ZI, resurse: [{ cheie: 'o:1' }, { cheie: 'o:2' }], echipe: [], alocare: {}, baza: {} }).plan
  const r1 = L.echipaNoua(p0, 'Echipa A', null, AZI)
  const p1 = L.muta(r1.plan, ['o:1'], r1.id, { mod: 'saptamana', ...AZI }).plan
  const p2 = L.marcheazaCompleta(p1, r1.id, true, AZI).plan
  const d = L.diferente(p0, p2)
  it('cererea de salvare: {proiect_id, luni, versiune, cheie, sursa, diferente}; diferentele = exact cheile lui diferente()', () => {
    const v = CORPURI.fn_executie_plan_valideaza
    expect(v).toContain(`fn_executie_plan_chei(p) IS DISTINCT FROM ${arr(['cheie', 'diferente', 'luni', 'proiect_id', 'sursa', 'versiune'])}`)
    expect(v).toContain(`fn_executie_plan_chei(v_d) IS DISTINCT FROM ${arr(chei(d))}`)
    expect(v).toContain(`fn_executie_plan_chei(e.x) IS DISTINCT FROM ${arr(chei(d.echipeNoi[0]))}`)
    expect(v).toContain(`fn_executie_plan_chei(m.x) IS DISTINCT FROM ${arr(chei(d.mutari[0]))}`)
    expect(v).toContain(`fn_executie_plan_chei(e.x) IS DISTINCT FROM ${arr(chei(d.complete[0]))}`)
    const p3 = L.redenumeste(L.creeazaPlan({ saptamana: ZI, resurse: [{ cheie: 'o:1' }], echipe: [{ id: '7', nume: 'X', sarcina: null }], alocare: {}, baza: {} }).plan, '7', 'Y', AZI).plan
    expect(chei(L.diferente(L.creeazaPlan({ saptamana: ZI, resurse: [{ cheie: 'o:1' }], echipe: [{ id: '7', nume: 'X', sarcina: null }], alocare: {}, baza: {} }).plan, p3).redenumite[0]))
      .toEqual(['de', 'id', 'la'])
    expect(v).toContain(`fn_executie_plan_chei(e.x) IS DISTINCT FROM ${arr(['de', 'id', 'la'])}`)
    // exceptie = (la != laBaza), aceeasi verificare ca aplicaDiferente
    expect(d.mutari.every(m => m.exceptie === (m.la !== m.laBaza))).toBe(true)
    expect(v).toContain("(m.x ->> 'exceptie')::boolean IS DISTINCT FROM ((m.x -> 'la') <> (m.x -> 'laBaza'))")
  })
  it('bifa: echipa schimbata = echipeSchimbate() (redenumita, sarcina, mutare de != la); serverul ii scoate bifa, apoi intrarile explicite', () => {
    expect(typeof L.echipeSchimbate).toBe('function')
    // o mutare doar pe componenta de baza (de = la) nu schimba echipa; una vizibila schimba ambele echipe
    expect([...L.echipeSchimbate({ mutari: [{ de: 'a', la: 'a', deBaza: 'b', laBaza: 'a' }] })]).toEqual([])
    expect([...L.echipeSchimbate({ mutari: [{ de: 'a', la: 'b' }], redenumite: [{ id: 'c' }], sarcini: [{ id: 'd' }] })].sort()).toEqual(['a', 'b', 'c', 'd'])
    const a = CORPURI.fn_executie_plan_aplica
    for (const x of ["WITH sch AS (SELECT x.id FROM jsonb_to_recordset(v_dif -> 'redenumite') x(id text)",
                     "UNION SELECT x.id FROM jsonb_to_recordset(v_dif -> 'sarcini') x(id text)",
                     'UNION SELECT q.de FROM jsonb_to_recordset(v_m) q(de text, la text) WHERE q.de IS DISTINCT FROM q.la AND q.de IS NOT NULL',
                     'UNION SELECT q.la FROM jsonb_to_recordset(v_m) q(de text, la text) WHERE q.de IS DISTINCT FROM q.la AND q.la IS NOT NULL',
                     'coalesce(t.explicit, CASE WHEN t.schimbata THEN false ELSE e.completa END)']) {
      expect(a, x).toContain(x)
    }
    // de = la: doar {true, true} pe o echipa schimbata (refuz de forma, ca in aplicaDiferente)
    expect(() => L.aplicaDiferente(p1, { ...L.diferente(p1, p1), complete: [{ id: r1.id, de: false, la: false }], gol: false })).toThrow()
    expect(CORPURI.fn_executie_plan_valideaza).toContain("WHERE (e.x -> 'de') = (e.x -> 'la')")
  })
})

describe('20270328a: probele, .gitattributes', () => {
  it('proba pe clona: ASCII, fara CR / BOM, fara \\ir, ROLLBACK la final, S0..S9, linia GATA', () => {
    expect(CLONA.includes(CR)).toBe(false)
    expect(/^[\x09\x0a\x20-\x7e]*$/.test(CLONA)).toBe(true)
    expect(faraComentarii(CLONA)).not.toMatch(/\\ir\b/)
    expect(CLONA).toMatch(/^\\set ON_ERROR_STOP 1$/m)
    expect(CLONA.trimEnd().endsWith('ROLLBACK;')).toBe(true)
    expect(faraComentarii(CLONA)).not.toMatch(/^\s*COMMIT\s*;/im)
    for (const s of ['S0', 'S1', 'S2', 'S2b', 'S3', 'S4', 'S5', 'S5b', 'S5c', 'S6', 'S7', 'S8', 'S9']) expect(CLONA).toContain(`'OK ${s}:`)
    for (const t of ['saptamani', 'echipe', 'echipe_zile', 'alocari', 'operatii', 'jurnal']) expect(CLONA).toMatch(new RegExp(`string_agg\\(to_jsonb\\(\\w\\)::text, ';' ORDER BY [^)]*\\) FROM public\\.executie_plan_${t} \\w\\)`))
    expect(CLONA).toContain("SELECT 'PROBA_20270328a_GATA neacoperite=' || current_setting('proba.neacoperit') AS rezultat;")
  })
  it('proba de concurenta: bash strict, poarta de mediu, C1..C12, PT409, tipul lock-ului, durata; COMMIT doar in modul comis; ASCII, fara CR', () => {
    expect(CONC.startsWith('#!/usr/bin/env bash\n')).toBe(true)
    expect(CONC).toContain('set -euo pipefail')
    expect(CONC).toContain('[ "${PROBA_328_CLONA:-}" = da ] ||')
    for (const c of ['C1', 'C2', 'C3', 'C4', 'C5', 'C6', 'C7', 'C8', 'C9', 'C10', 'C11', 'C12']) expect(CONC).toMatch(new RegExp(`^#\\s+${c}:`, 'm'))
    // jak r8: primele salvari ale aceluiasi proiect se asteapta (lacatul pe proiect), saptamana intermediara -> sursa schimbata
    expect(CONC).toContain("asteapta_s_blocata C3 \"$HPG\" '^advisory$'")
    expect(CONC).toContain("asteapta_s_blocata C10 \"$HPG\" '^advisory$'")
    expect(CONC).toContain('ASTEPTAT=26')
    expect(CONC).toContain('PT409')
    expect(CONC).toContain('[ $(( DUPA - INAINTE )) = "$ASTEPTAT" ]')
    // jak r9: lacatul pe proiect vine inaintea antetului -> o a doua prima salvare asteapta advisory, nu antetul
    expect(CONC).toContain("asteapta_s_blocata C1 \"$HPG\" '^advisory$'")
    expect(CONC).toContain("asteapta_s_blocata C2 \"$HPG\" '^advisory$'")
    expect(CONC).toContain("asteapta_s_blocata C9 \"$HPG\" '^advisory$'")
    expect(CONC).toContain("asteapta_s_blocata C11 \"$HPG\" '^advisory$'")
    expect(CONC).toContain("for IZ in 'REPEATABLE READ' 'SERIALIZABLE'; do")
    expect(CONC).toContain('durata_ok C1 "$MS_S"')
    // cererea are forma ecranului (sursa + diferente), nu forma veche cu echipe / alocari
    expect(CONC).toContain("'sursa', '%s'::jsonb, 'diferente', jsonb_build_object('echipeNoi'")
    expect(CONC).not.toContain('copiaza')
    const iCom = CONC.indexOf('if [ "${PROBA_328_COMITE:-}" = da ]; then'), iElse = CONC.indexOf(NL + 'else' + NL, iCom)
    expect(iCom).toBeGreaterThan(0)
    expect(iElse).toBeGreaterThan(iCom)
    expect(CONC.slice(0, iCom)).not.toMatch(/COMMIT;/)
    expect(CONC.slice(iElse)).not.toMatch(/COMMIT;/)
    expect(CONC).toMatch(/^trap curata EXIT/m)
    expect(CONC).toContain('PROBA_CONCURENTA_GATA')
    expect(CONC.includes(CR)).toBe(false)
    expect(/^[\x09\x0a\x20-\x7e]*$/.test(CONC)).toBe(true)
  })
  it('proba PGlite: fara shebang, fara CR, sectiunile t0..t6, logica ecranului din src', () => {
    expect(PGL.startsWith('#!')).toBe(false)
    expect(PGL.includes(CR)).toBe(false)
    for (const s of ['t0', 't1', 't2', 't4', 't5', 't6']) expect(PGL).toContain(`ruleaza('${s}')`)
    expect(PGL).toContain("join(ROOT, 'src/echipePlan/echipePlanLogica.js')")
  })
  it('.gitattributes tine migrarea, revenirea, probele si scriptul PGlite pe LF', () => {
    const ga = brut('.gitattributes')
    for (const p of [F_MIG, F_REV, 'supabase/tests/20270328a_*', F_PGLITE]) expect(ga).toContain(`${p} text eol=lf`)
  })
  it('documentul pentru ecran exista, descrie cele 2 RPC-uri si e marcat NEAPLICAT', () => {
    const doc = brut(F_DOC)
    for (const f of RPC) expect(doc).toContain(f)
    expect(doc).toContain('NEAPLICAT')
  })
})
