// Achizitii (20270325a, cursul comenzilor in alta moneda): verificari statice ale livrarii (fara baza de date).
// (1) Constantele md5 din migrare / revenire / proba pe clona sunt cele calculate din surse (corpul de azi al intrarii in stoc = cel instalat de
//     20270320a, din fixtura verbatim + 4 inlocuiri numarate; corpurile noi = exact textul din migrare).
// (2) Corpul NOU al intrarii in stoc: pretul 0 ramane 0; lei -> pretul; valuta cu curs -> round(pret x curs, 4) o singura data, cu marcaj in motiv;
//     valuta fara curs -> refuz CF_CURS_LIPSA (nu intra tacit). Revenirea pune la loc VERBATIM corpul 20270320a.
// (3) Forma pentru runner: fara CR / BOM, fara BEGIN / COMMIT, garda cu marcajul exact, fara SQL dinamic; proba pe clona si previzualizarea ASCII.
// Comportamentul pe BD: scripts/pglite/test_achizitii_curs_valuta_local.mjs (PGlite, local) si supabase/tests/..._clona.sql (clona, coordonatoarea).
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { md5, corpDin, corpStocAzi, corpStocNou, corpRegula, corpTrigger, INLOCUIRI_STOC, ANTET_STOC_OR, ANTET_REGULA, ANTET_TRIGGER, MD5_STOC_AZI,
  F_MIG, F_REV, F_CLONA, F_PREV, F_PGLITE, F_SCHELET_320, F_MIG_320 } from '../../scripts/achizitii/20270325a_corpuri.mjs'

const brut = p => readFileSync(new URL('../../' + p, import.meta.url), 'utf8')
const MIG = brut(F_MIG), REV = brut(F_REV), CLONA = brut(F_CLONA), PREV = brut(F_PREV)
const NL = String.fromCharCode(10), CR = String.fromCharCode(13)
const faraComentarii = t => t.split(NL).filter(l => !/^\s*--/.test(l)).join(NL)
const constanta = (t, nume) => {
  const m = [...t.matchAll(new RegExp(`${nume} CONSTANT text := '([0-9a-f]{32})'`, 'g'))]
  expect(m.length).toBeGreaterThan(0)
  return m.map(x => x[1])
}

// valorile scrise de mana (L25): daca se schimba un corp, se recalculeaza CONSTIENT cu scripts/achizitii/20270325a_corpuri.mjs
const MD5_AZI = '77172ed34bf52dbd229784ffdc5dafd3'      // fn_cf_intra_stoc instalat de 20270320a (productie, 27.12.2026)
const MD5_NOU = '69342c67dc61996d9011df0ce4e0944a'
const MD5_REGULA = '02ac9d18eaa7aca6e6012d4b1bb8bf82'
const MD5_TRIGGER = '07f6f7c96f2717093d9b232483357cf2'

describe('20270325a: amprentele corpurilor, derivate din surse', () => {
  it('corpul de azi al fn_cf_intra_stoc (20270320a) are amprenta din preflight si e cel din fixtura verbatim a migrarii 320', () => {
    expect(MD5_STOC_AZI).toBe(MD5_AZI)
    expect(md5(corpStocAzi())).toBe(MD5_AZI)
    expect(constanta(MIG, 'c_stoc_azi')).toEqual([MD5_AZI])
    expect(constanta(REV, 'c_stoc_azi')).toEqual([MD5_AZI])
    // fixtura 320 = textul migrarii 20270320a; scheletul ei insoteste proba locala
    expect(brut(F_MIG_320)).toContain("current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270320a_acces_bani_stoc_motorina:' || txid_current()")
    expect(brut(F_SCHELET_320)).toContain('CREATE TABLE public.comenzi_furnizor (')
  })
  it('corpul nou = corpul de azi + 4 inlocuiri, fiecare exact o data; e cel din migrare, cu amprenta din postconditii, revenire si proba pe clona', () => {
    expect(INLOCUIRI_STOC).toHaveLength(4)
    const nou = corpStocNou()
    expect(md5(nou)).toBe(MD5_NOU)
    expect(corpDin(F_MIG, ANTET_STOC_OR)).toBe(nou)
    expect(constanta(MIG, 'c_stoc_nou')).toEqual([MD5_NOU])
    expect(constanta(REV, 'c_stoc_nou')).toEqual([MD5_NOU])
    expect(CLONA).toContain(MD5_NOU)
  })
  it('regula si trigger-ul cursului: corpurile din migrare au amprentele din postconditii si din revenire', () => {
    expect(md5(corpRegula())).toBe(MD5_REGULA)
    expect(md5(corpTrigger())).toBe(MD5_TRIGGER)
    expect(constanta(MIG, 'c_regula')).toEqual([MD5_REGULA])
    expect(constanta(REV, 'c_regula')).toEqual([MD5_REGULA])
    expect(constanta(MIG, 'c_trigger')).toEqual([MD5_TRIGGER])
    expect(constanta(REV, 'c_trigger')).toEqual([MD5_TRIGGER])
  })
  it('revenirea pune corpul de azi al intrarii in stoc VERBATIM si scoate exact obiectele livrate', () => {
    expect(corpDin(F_REV, ANTET_STOC_OR)).toBe(corpStocAzi())
    expect(REV).toContain('DROP TRIGGER trg_cf_curs_valuta ON public.comenzi_furnizor;')
    expect(REV).toContain('DROP FUNCTION public.fn_cf_curs_valuta();')
    expect(REV).toContain('DROP FUNCTION public.fn_cf_curs_regula_intern(text, public.comenzi_furnizor, public.comenzi_furnizor, uuid, boolean);')
    expect(REV).toContain('ALTER TABLE public.comenzi_furnizor DROP COLUMN curs_ron;')
    // revenirea refuza cat timp exista cursuri scrise (datele nu se arunca tacit)
    expect(REV).toContain('SELECT count(*) INTO v_n FROM public.comenzi_furnizor c WHERE c.curs_ron IS NOT NULL;')
  })
  it('o inlocuire care nu se mai potriveste (corp schimbat) = eroare, nu corp gresit', () => {
    expect(() => corpStocNou(corpStocAzi().replace("SET LOCAL app.cf_cantitati = '1';", "SET LOCAL app.cf_cantitati='1';"))).toThrow(/exact o data/)
  })
})

describe('20270325a: pretul in valuta intra in lei la cursul comenzii; fara curs nu intra; pretul 0 ramane 0', () => {
  const azi = corpStocAzi(), nou = corpStocNou()
  it('azi: pretul liniei (in moneda comenzii) se scrie direct ca pret in lei al miscarii', () => {
    expect(azi).toContain("'comanda_furnizor_linie', p_linie_id, v_uid, v_l.pret_unitar)")
    expect(azi).not.toMatch(/curs_ron/)
  })
  it('nou: 0 -> 0; NULL -> NULL; RON / LEI -> pretul; curs lipsa -> CF_CURS_LIPSA; altfel round(pret x curs, 4) o singura data + marcaj', () => {
    expect(nou).toContain("'comanda_furnizor_linie', p_linie_id, v_uid, v_pret_lei)")
    expect(nou).not.toContain('v_uid, v_l.pret_unitar)')
    const ramura = nou.slice(nou.indexOf('IF v_l.pret_unitar = 0 THEN'), nou.indexOf("SET LOCAL app.cf_cantitati = '1';"))
    expect(ramura).toMatch(/^IF v_l\.pret_unitar = 0 THEN\n\s*v_pret_lei := 0;\n\s*ELSIF v_l\.pret_unitar IS NULL THEN\n\s*v_pret_lei := NULL;\n\s*ELSIF upper\(btrim\(coalesce\(v_cf\.moneda, ''\)\)\) IN \('RON', 'LEI'\) THEN\n\s*v_pret_lei := v_l\.pret_unitar;\n\s*ELSIF v_cf\.curs_ron IS NULL THEN\n\s*RAISE EXCEPTION 'CF_CURS_LIPSA:/)
    expect(ramura).toContain('v_pret_lei := round(v_l.pret_unitar * v_cf.curs_ron, 4);')
    expect(ramura.match(/round\(/g)).toHaveLength(1)
    expect(nou).toContain("'Predare în stoc ' || v_cf.numar_comanda || v_marcaj,")
    // nicio conversie cu un curs ghicit si niciun curs implicit
    expect(nou).not.toMatch(/\bbnr\b|coalesce\(v_cf\.curs_ron/i)
  })
  it('in afara celor 4 locuri, corpul e neschimbat (scoaterea inlocuirilor reda corpul de azi)', () => {
    let s = nou
    for (const [a, b] of [...INLOCUIRI_STOC].reverse()) s = s.replace(b, () => a)
    expect(s).toBe(azi)
  })
  it('regula cursului: dreptul (doar din ecran) -> CF_DREPT; lei cu curs -> CF_CURS_INUTIL; dupa dovada -> CF_CURS_INGHETAT; emitere fara curs -> CF_CURS_LIPSA, cu mostenirea comenzilor vechi', () => {
    const r = corpRegula()
    expect(r).toContain("IF p_client AND v_curs_schimbat AND NOT coalesce(public.fn_cf_drept_achizitii_intern(p_uid), false) THEN")
    expect(r).toContain("RETURN 'CF_DREPT:")
    expect(r).toContain("IF v_lei AND p_new.curs_ron IS NOT NULL THEN")
    expect(r).toContain("RETURN 'CF_CURS_INUTIL:")
    expect(r).toContain('public.fn_cf_dovada_receptie_intern(l, p_old)')
    expect(r).toContain('IF coalesce(v_dovada, true) THEN')
    expect(r).toContain("RETURN 'CF_CURS_INGHETAT:")
    expect(r).toContain("IF v_emisa AND NOT v_lei AND p_new.curs_ron IS NULL AND NOT v_mostenire THEN")
    expect(r).toContain("AND upper(btrim(coalesce(p_old.moneda, ''))) NOT IN ('RON', 'LEI') AND p_old.curs_ron IS NULL;")
    // trigger INVOKER: identitatea din auth.uid(), serverul recunoscut din current_user, lista exacta (ca in 20270320a)
    const t = corpTrigger()
    expect(t).toContain("v_client boolean := current_user NOT IN ('service_role', 'postgres');")
    expect(t).toContain('v_uid uuid := auth.uid();')
    expect(t).toMatch(/IF v_client AND v_uid IS NULL THEN\s*\n\s*RAISE EXCEPTION 'CF_DREPT: operatie nepermisa' USING ERRCODE = '42501';/)
    expect(MIG).toContain('CREATE TRIGGER trg_cf_curs_valuta BEFORE INSERT OR UPDATE OF curs_ron, moneda, status ON public.comenzi_furnizor\n  FOR EACH ROW EXECUTE FUNCTION public.fn_cf_curs_valuta();')
    expect(MIG).toContain('REVOKE ALL ON FUNCTION public.fn_cf_curs_regula_intern(text, public.comenzi_furnizor, public.comenzi_furnizor, uuid, boolean), public.fn_cf_curs_valuta()\n  FROM PUBLIC, anon, authenticated, service_role;')
    expect(MIG).toContain('GRANT EXECUTE ON FUNCTION public.fn_cf_curs_regula_intern(text, public.comenzi_furnizor, public.comenzi_furnizor, uuid, boolean) TO authenticated, service_role;')
    expect(MIG).not.toMatch(/GRANT EXECUTE ON FUNCTION public\.fn_cf_curs_valuta/)
    expect(MIG).toContain('CHECK (curs_ron IS NULL OR (curs_ron > 0 AND curs_ron < 1000 AND curs_ron = round(curs_ron, 4)))')
  })
  it('preflight / postconditii / revenire: corp exact (md5), DEFINER, atribute si drepturi exacte pe fn_cf_intra_stoc; dependenta de 20270320a aplicata', () => {
    const ATR = "concat_ws('|', pg_get_function_arguments(p.oid), pg_get_function_result(p.oid), p.proisstrict, p.proparallel, p.proleakproof, p.procost, p.prorows)"
    for (const t of [MIG, REV]) {
      expect(t.match(/c_atr_stoc CONSTANT text := 'p_cheie uuid, p_linie_id bigint, p_cantitate numeric, p_transfer_proiect boolean DEFAULT false\|jsonb\|f\|u\|f\|100\|0';/g)).toHaveLength(2)
      expect(t.split(`${ATR} = c_atr_stoc)`).length).toBeGreaterThanOrEqual(3)
      expect(t.match(/c_acl_stoc CONSTANT text\[\] := ARRAY\['authenticated\|postgres\|EXECUTE\|false', 'postgres\|postgres\|EXECUTE\|false'\];/g)).toHaveLength(2)
      expect(t.match(/IS DISTINCT FROM c_acl_stoc/g)).toHaveLength(2)
      expect(t.match(/^LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS \$f\$$/gm)).toHaveLength(1)
    }
    const pre = MIG.slice(MIG.indexOf('DO $pre$'), MIG.indexOf('END $pre$;'))
    expect(pre).toContain("md5(replace(p.prosrc, chr(13), '')) = c_stoc_azi")
    expect(pre).toMatch(/necesita 20270320a aplicata/)
    expect(pre).toContain("to_regprocedure('public.fn_transfer_executa_intern(text, bigint, text, bigint, text, jsonb)') IS NULL")
    expect(MIG.slice(MIG.indexOf('DO $post$'))).toContain("current_setting('gazpet.f325_stoc_oid', true)")
    expect(REV.slice(REV.indexOf('DO $post$'))).toContain("md5(replace(p.prosrc, chr(13), '')) = c_stoc_azi")
  })
})

describe('20270325a: forma pentru runner', () => {
  for (const [nume, t, marcaj] of [['migrare', MIG, '20270325a_achizitii_curs_valuta:'], ['revenire', REV, '20270325a_achizitii_curs_valuta_ROLLBACK:']]) {
    it(`${nume}: fara CR / BOM, fara BEGIN / COMMIT, garda cu marcajul exact, fara SQL dinamic, lock-ul tabelului inaintea preflight-ului`, () => {
      expect(t.includes(CR)).toBe(false)
      expect(t.charCodeAt(0)).not.toBe(0xfeff)
      expect(faraComentarii(t)).not.toMatch(/^\s*(BEGIN|COMMIT|ROLLBACK)\s*;/im)
      expect(t).toContain(`current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '${marcaj}' || txid_current()`)
      expect(t).toMatch(/^-- IZO_PORTI: neatins - /m)
      expect(faraComentarii(t)).not.toMatch(/\bEXECUTE\s+(format|'|\$|v_|q)/i)
      expect(t.indexOf('LOCK TABLE public.comenzi_furnizor IN ACCESS EXCLUSIVE MODE;')).toBeLessThan(t.indexOf('DO $pre$'))
      expect(t.trimEnd().endsWith("NOTIFY pgrst, 'reload schema';")).toBe(true)
    })
  }
  it('proba pe clona si previzualizarea: ASCII, fara CR / BOM, fara \\ir; proba se incheie cu ROLLBACK si spune cate scenarii n-a acoperit; previzualizarea doar citeste', () => {
    for (const t of [CLONA, PREV]) {
      expect(t.includes(CR)).toBe(false)
      expect(/^[\x09\x0a\x20-\x7e]*$/.test(t)).toBe(true)
      expect(faraComentarii(t)).not.toMatch(/\\ir\b/)
    }
    expect(CLONA).toMatch(/^ROLLBACK;\s*$/m)
    expect(CLONA).toContain("'PROBA_20270325a_GATA neacoperite=' || current_setting('proba.neacoperit')")
    // B: scenariul 5.200 lei pe acelasi reper (EUR curs 5 -> RON -> gratuit), asteptarile scrise in proba, nu citite din cod
    expect(CLONA).toContain("['EUR', 'EUR', '5', '100', '10', '50', '100', '50.0000', '5000.00']")
    expect(CLONA).toContain("['RON', 'RON', NULL, '1', '200', '200', '101', '51.4851', '5200.00']")
    expect(CLONA).toContain("['ZERO', 'EUR', '5', '100', '0', '0', '201', '25.8706', '5200.00']")
    expect(CLONA).toContain("IF NOT FOUND THEN RAISE EXCEPTION 'PROBA B %: miscarea % intoarsa de RPC nu exista'")
    // C: comanda veche in valuta fara curs: refuz la intrare, completare, inghetare, intrare la pretul convertit
    expect(CLONA).toContain("numar_comanda NOT LIKE 'PROBA325_%'")
    expect(CLONA).toMatch(/PROBA C1: intrarea in stoc fara curs a trecut/)
    expect(faraComentarii(PREV)).not.toMatch(/\b(INSERT|UPDATE|DELETE|TRUNCATE|ALTER|CREATE|DROP|GRANT|REVOKE|COPY)\b/i)
    expect(PREV).toMatch(/BEGIN (TRANSACTION )?READ ONLY|SET TRANSACTION READ ONLY|default_transaction_read_only/i)
    // detaliul = doar pretul efectiv gresit (nu NULL, nu 0, nu convertit cu curs); sumarul numara separat
    expect(PREV).toContain("AND m.pret_unitar IS NOT NULL AND m.pret_unitar <> 0 AND coalesce(m.motiv, '') NOT LIKE '% x curs %'\n ORDER BY m.comanda_id, m.id;")
    expect(PREV).toContain('FILTER (WHERE m.pret_unitar = 0) AS cu_pret_zero')
    expect(PREV).toContain('FILTER (WHERE m.pret_unitar IS NULL) AS fara_pret')
  })
  it('.gitattributes tine migrarea, revenirea, fixturile, testele si logica de ecran pe LF', () => {
    const ga = brut('.gitattributes')
    for (const p of [F_MIG, F_REV, 'supabase/tests/20270325a_*', 'supabase/tests/fixtures/20270325a_*', 'scripts/achizitii/20270325a_corpuri.mjs', F_PGLITE, 'src/achizitiiCurs.js', 'src/achizitiiCurs.test.js']) {
      expect(ga).toContain(`${p} text eol=lf`)
    }
  })
})
