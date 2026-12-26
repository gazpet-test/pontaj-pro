// Financiar (20270319a): verificari statice ale livrarii (fara baza de date).
// (1) Constantele md5 din migrare / revenire / proba pe clona sunt cele calculate din surse (corpul de azi al intrarii in stoc din 20270110a +
//     4 inlocuiri numarate; corpul de AZI al numerotarii = fixture-ul verbatim din productie; corpul nou = exact textul din migrare): o editare
//     a unui corp fara constanta noua pica aici.
// (2) Corpul NOU al intrarii in stoc: pretul in valuta nu mai ajunge in stocuri_miscari.pret_unitar; doar RON / LEI trec pretul.
// (3) Corpul NOU al numerotarii: lacat pe serie inaintea scrierii, poarta de rol IDENTICA cu cea de azi, greatest(contor, max) + 1, seria
//     necunoscuta = refuz (nu NULL). Revenirea pune la loc VERBATIM corpul de azi (fixture) si corpul din 20270110a.
// (4) Forma pentru runner: fara CR / BOM, fara BEGIN / COMMIT, garda cu marcajul exact, ritualul portilor; fara SQL dinamic.
// Comportamentul pe BD: scripts/pglite/test_financiar_nr_factura_local.mjs (PGlite, local) si supabase/tests/..._clona.sql (clona, coordonatoarea).
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { md5, corpDin, corpStocVechi, corpStocNou, corpNumarDin, corpContorAzi, definitieContorAzi, INLOCUIRI_STOC, ANTET_STOC, ANTET_NUMAR, F_FIXTURE_CONTOR } from '../../scripts/financiar/20270319a_corpuri.mjs'

const brut = p => readFileSync(new URL('../../' + p, import.meta.url), 'utf8')
const F_MIG = 'supabase/migrations/20270319a_financiar_nr_factura_stoc_valuta.sql'
const F_REV = 'supabase/revenire/20270319a_financiar_nr_factura_stoc_valuta_ROLLBACK.sql'
const F_CLONA = 'supabase/tests/20270319a_financiar_nr_factura_stoc_valuta_clona.sql'
const F_PREV = 'supabase/tests/20270319a_previzualizare_stoc_valuta.sql'
const F_PGLITE = 'scripts/pglite/test_financiar_nr_factura_local.mjs'
const MIG = brut(F_MIG), REV = brut(F_REV), CLONA = brut(F_CLONA), PREV = brut(F_PREV), FIX = brut(F_FIXTURE_CONTOR)
const NL = String.fromCharCode(10), CR = String.fromCharCode(13)
const faraComentarii = t => t.split(NL).filter(l => !/^\s*--/.test(l)).join(NL)
const constanta = (t, nume) => {
  const m = [...t.matchAll(new RegExp(`${nume} CONSTANT text := '([0-9a-f]{32})'`, 'g'))]
  expect(m.length).toBeGreaterThan(0)
  return m.map(x => x[1])
}

// valorile scrise de mana (L25): daca se schimba un corp, se recalculeaza CONSTIENT cu scripts/financiar/20270319a_corpuri.mjs
const MD5_STOC_VECHI = 'ff1eb257aab2118afe9a34dfd0250d67'
const MD5_STOC_NOU = 'e0a386ea68d351d0065f99433dda0df4'
const MD5_CONTOR_AZI = 'a5bc9cce0f5b6658828ff4f82b82a373'   // = md5 fara CR din productie (corpuri_productie, 26.12.2026 23:27)
const MD5_NUMAR = '4b9afdb09975bb38c80ad143879c61d8'

describe('20270319a: amprentele corpurilor, derivate din surse', () => {
  it('corpul de azi al fn_cf_intra_stoc (20270110a) are amprenta din preflight', () => {
    expect(md5(corpStocVechi())).toBe(MD5_STOC_VECHI)
    expect(constanta(MIG, 'c_stoc_vechi')).toEqual([MD5_STOC_VECHI])
    expect(constanta(REV, 'c_stoc_vechi')).toEqual([MD5_STOC_VECHI])
  })
  it('corpul nou = corpul de azi + 4 inlocuiri, fiecare exact o data; e cel din migrare', () => {
    expect(INLOCUIRI_STOC).toHaveLength(4)
    const nou = corpStocNou()
    expect(md5(nou)).toBe(MD5_STOC_NOU)
    expect(corpDin(F_MIG, ANTET_STOC.replace('CREATE FUNCTION', 'CREATE OR REPLACE FUNCTION'))).toBe(nou)
    expect(constanta(MIG, 'c_stoc_nou')).toEqual([MD5_STOC_NOU])
    expect(constanta(REV, 'c_stoc_nou')).toEqual([MD5_STOC_NOU])
  })
  it('revenirea pune corpul de azi al intrarii in stoc VERBATIM', () => {
    expect(corpDin(F_REV, ANTET_STOC.replace('CREATE FUNCTION', 'CREATE OR REPLACE FUNCTION'))).toBe(corpStocVechi())
  })
  it('corpul DE AZI al numerotarii (fixture din productie): amprenta revizuita, aceeasi in migrare (preflight) si revenire (postconditie)', () => {
    const azi = corpContorAzi()
    expect(md5(azi)).toBe(MD5_CONTOR_AZI)
    expect(FIX.includes(CR)).toBe(false)
    expect(FIX.split(NL).some(l => /[ \t]$/.test(l))).toBe(false)
    expect(constanta(MIG, 'c_contor_azi')).toEqual([MD5_CONTOR_AZI])
    expect(constanta(REV, 'c_contor_azi')).toEqual([MD5_CONTOR_AZI])
    // contractul de azi, citit din corp: poarta de rol pe profiles + contorul pe aceeasi serie, intoarce last_nr (NULL daca seria lipseste)
    expect(azi).toContain("IF NOT EXISTS (SELECT 1 FROM profiles WHERE id = auth.uid()\n    AND (is_owner = true OR role IN ('superadmin','admin_logistica','contabilitate'))) THEN\n    RAISE EXCEPTION 'Acces interzis';")
    expect(azi).toContain('UPDATE facturi_serii_counter SET last_nr = last_nr + 1\n    WHERE serie = p_serie RETURNING last_nr INTO v_nr;\n  RETURN v_nr;')
    expect(definitieContorAzi()).toMatch(/^CREATE OR REPLACE FUNCTION public\.fn_get_next_nr_factura\(p_serie text\)\n RETURNS integer\n LANGUAGE plpgsql\n SECURITY DEFINER\n SET search_path TO 'public', 'pg_temp'\nAS \$function\$/)
  })
  it('revenirea pune corpul de azi al numerotarii VERBATIM (intre $f$ ... $f$)', () => {
    expect(corpDin(F_REV, ANTET_NUMAR)).toBe(corpContorAzi())
  })
  it('corpul nou de numerotare are amprenta din postconditii, revenire si proba pe clona', () => {
    expect(md5(corpNumarDin(F_MIG))).toBe(MD5_NUMAR)
    expect(constanta(MIG, 'c_numar')).toEqual([MD5_NUMAR])
    expect(constanta(REV, 'c_numar')).toEqual([MD5_NUMAR])
    expect(CLONA).toContain(MD5_NUMAR)
    expect(CLONA).toContain(MD5_STOC_NOU)
    expect(CLONA).not.toContain('fn_get_next_nr_factura_contor')
  })
  it('o inlocuire care nu se mai potriveste (corp schimbat) = eroare, nu corp gresit', () => {
    expect(() => corpStocNou(corpStocVechi().replace("SET LOCAL app.cf_cantitati = '1';", "SET LOCAL app.cf_cantitati='1';"))).toThrow(/exact o data/)
  })
})

describe('20270319a: pretul in valuta nu mai intra ca lei', () => {
  const vechi = corpStocVechi(), nou = corpStocNou()
  it('azi: pretul liniei (in moneda comenzii) se scrie direct ca pret in lei al miscarii', () => {
    expect(vechi).toContain("'comanda_furnizor_linie', p_linie_id, v_uid, v_l.pret_unitar)")
    expect(vechi).not.toMatch(/moneda/)
  })
  it('nou: miscarea primeste v_pret_lei = pretul doar pentru RON / LEI, altfel NULL + marcaj in motiv', () => {
    expect(nou).toContain("'comanda_furnizor_linie', p_linie_id, v_uid, v_pret_lei)")
    expect(nou).not.toContain('v_uid, v_l.pret_unitar)')
    const ramura = nou.slice(nou.indexOf("IF upper(btrim(coalesce(v_cf.moneda, ''))) IN ('RON', 'LEI') THEN"), nou.indexOf("SET LOCAL app.cf_cantitati = '1';"))
    expect(ramura).toMatch(/THEN\n\s*v_pret_lei := v_l\.pret_unitar;\n\s*ELSE\n\s*v_pret_lei := NULL;/)
    expect(ramura).toContain('fara curs: cost necunoscut in lei')
    expect(nou).toContain("'Predare în stoc ' || v_cf.numar_comanda || v_marcaj,")
    // nicio conversie cu un curs ghicit
    expect(nou).not.toMatch(/v_curs|\bbnr\b|pret_unitar\s*\*|\*\s*v_l\.pret_unitar/i)
  })
  it('in afara celor 4 locuri, corpul e neschimbat (scoaterea inlocuirilor reda corpul de azi)', () => {
    let s = nou
    for (const [a, b] of [...INLOCUIRI_STOC].reverse()) s = s.replace(b, () => a)
    expect(s).toBe(vechi)
  })
})

describe('20270319a: numerotarea facturilor', () => {
  const corp = corpNumarDin(F_MIG), azi = corpContorAzi()
  it('functia se REscrie pe loc (CREATE OR REPLACE, acelasi oid / drepturi), fara redenumire si fara functie-martor', () => {
    expect(MIG).toContain('CREATE OR REPLACE FUNCTION public.fn_get_next_nr_factura(p_serie text) RETURNS integer')
    expect(MIG).not.toMatch(/RENAME TO|fn_get_next_nr_factura_contor|GRANT EXECUTE ON FUNCTION public\.fn_get_next_nr_factura/)
    expect(REV).not.toMatch(/RENAME TO|fn_get_next_nr_factura_contor|DROP FUNCTION/)
  })
  it('preflight: corpul de azi exact (md5 + plpgsql / DEFINER / volatila / integer / p_serie / proprietar / search_path) si drepturile exacte', () => {
    const pre = MIG.slice(MIG.indexOf('DO $pre$'), MIG.indexOf('END $pre$;'))
    expect(pre).toContain("md5(replace(p.prosrc, chr(13), '')) = c_contor_azi")
    expect(pre).toMatch(/p\.oid = v_nr AND md5\(replace\(p\.prosrc, chr\(13\), ''\)\) = c_contor_azi\n\s*AND p\.prolang = \(SELECT oid FROM pg_language WHERE lanname = 'plpgsql'\) AND p\.provolatile = 'v'\n\s*AND p\.prosecdef AND p\.prokind = 'f' AND p\.prorettype = 'integer'::regtype AND NOT p\.proretset AND p\.pronargs = 1\n\s*AND p\.proargnames = ARRAY\['p_serie'\]/)
    expect(pre).toContain("c_acl_nr CONSTANT text[] := ARRAY['authenticated|postgres|EXECUTE|false', 'postgres|postgres|EXECUTE|false', 'service_role|postgres|EXECUTE|false'];")
    expect(pre.match(/IS DISTINCT FROM c_acl_nr/g)).toHaveLength(1)
    expect(pre.match(/IS DISTINCT FROM c_acl_stoc/g)).toHaveLength(1)
    // postconditiile: acelasi oid, corpul livrat, aceleasi drepturi (si in revenire: corpul de azi la loc)
    const post = MIG.slice(MIG.indexOf('DO $post$'))
    expect(post).toContain("v_nr::text IS DISTINCT FROM current_setting('gazpet.f319_nr_oid', true)")
    expect(post).toContain("md5(replace(p.prosrc, chr(13), '')) = c_numar")
    expect(post).toContain('IS DISTINCT FROM c_acl_nr')
    const postRev = REV.slice(REV.indexOf('DO $post$'))
    expect(postRev).toContain("md5(replace(p.prosrc, chr(13), '')) = c_contor_azi")
    expect(postRev).toContain("v_nr::text IS DISTINCT FROM current_setting('gazpet.f319r_nr_oid', true)")
    expect(postRev).toContain('IS DISTINCT FROM c_acl_nr')
  })
  it('atributele din afara corpului (argumente + valori implicite, tip intors, STRICT, PARALLEL, LEAKPROOF, COST, ROWS) sunt cerute exact, in preflight si postconditii, la migrare si la revenire', () => {
    const ATR = "concat_ws('|', pg_get_function_arguments(p.oid), pg_get_function_result(p.oid), p.proisstrict, p.proparallel, p.proleakproof, p.procost, p.prorows)"
    for (const t of [MIG, REV]) {
      expect(t.match(/c_atr_nr CONSTANT text := 'p_serie text\|integer\|f\|u\|f\|100\|0';/g)).toHaveLength(2)
      expect(t.match(/c_atr_stoc CONSTANT text := 'p_cheie uuid, p_linie_id bigint, p_cantitate numeric, p_transfer_proiect boolean DEFAULT false\|jsonb\|f\|u\|f\|100\|0';/g)).toHaveLength(2)
      expect(t.split(`${ATR} = c_atr_nr)`)).toHaveLength(3)
      expect(t.split(`${ATR} = c_atr_stoc)`)).toHaveLength(3)
      // amprenta "restul functiilor" tine cont si de STRICT / PARALLEL / argumente
      expect(t.match(/p\.prokind, p\.proisstrict, p\.proparallel,\n\s*pg_get_function_arguments\(p\.oid\)\)/g)).toHaveLength(2)
    }
    // definitiile livrate (ambele functii, in migrare si in revenire) au exact antetul de azi: fara STRICT / PARALLEL / LEAKPROOF / COST
    for (const t of [MIG, REV]) expect(t.match(/^LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS \$f\$$/gm)).toHaveLength(2)
  })
  it('corpul nou: lacatul seriei inaintea oricarei citiri / scrieri; poarta de rol IDENTICA cu cea de azi; greatest(contor, max) + 1; seria necunoscuta = refuz', () => {
    const iGol = corp.indexOf("IF p_serie IS NULL OR btrim(p_serie) = '' THEN")
    const iLacat = corp.indexOf("PERFORM pg_advisory_xact_lock(hashtextextended('fn_get_next_nr_factura:' || p_serie, 0));")
    const iRol = corp.indexOf("IF NOT EXISTS (SELECT 1 FROM profiles WHERE id = auth.uid()")
    const iMax = corp.indexOf('SELECT max(f.nr) INTO v_max FROM public.facturi_emise f WHERE f.serie = p_serie;')
    const iUpd = corp.indexOf('UPDATE public.facturi_serii_counter c SET last_nr = greatest(c.last_nr, coalesce(v_max, 0)) + 1\n    WHERE c.serie = p_serie RETURNING c.last_nr INTO v_nr;')
    const iNf = corp.indexOf("IF NOT FOUND THEN\n    RAISE EXCEPTION 'FACT_NR_SERIE: seria % nu exista in contorul de facturi")
    expect(iGol).toBeGreaterThan(0)
    expect(iLacat).toBeGreaterThan(iGol); expect(iRol).toBeGreaterThan(iLacat); expect(iMax).toBeGreaterThan(iRol)
    expect(iUpd).toBeGreaterThan(iMax); expect(iNf).toBeGreaterThan(iUpd)
    expect(corp).toContain("RAISE EXCEPTION 'FACT_NR_SERIE: seria facturii lipseste' USING ERRCODE = 'P0001';")
    // poarta de rol = textul exact din corpul de azi (fixture)
    const poarta = azi.slice(azi.indexOf('IF NOT EXISTS (SELECT 1 FROM profiles'), azi.indexOf('END IF;') + 'END IF;'.length)
    expect(poarta).toContain("'Acces interzis'")
    expect(corp).toContain(poarta)
    // niciun RETURN NULL / niciun numar fara scriere in contor
    expect(corp).not.toMatch(/RETURN NULL|RETURN v_max|last_nr \+ 1/)
    expect(corp.match(/UPDATE public\.facturi_serii_counter/g)).toHaveLength(1)
  })
  it('unicitatea: contorul pe serie si facturile pe (serie, nr), doar indexuri valide / gata / vii, fara expresii; coloanele cu NOT NULL', () => {
    expect(MIG.match(/i\.indisvalid AND i\.indisready AND i\.indislive AND i\.indexprs IS NULL/g)).toHaveLength(2)
    expect(MIG).toContain("i.indrelid = to_regclass('public.facturi_emise')")
    expect(MIG).toContain("= ARRAY['nr', 'serie']")
    expect(MIG).toContain('facturi_serii_counter.last_nr:integer!')
    expect(MIG).toContain('profiles.is_owner:boolean!,profiles.role:text!')
  })
  it('ecranul Financiar arata eroarea functiei (nu salveaza nr = NaN); Situatii de plata o arata deja', () => {
    const faraCR = t => t.split(CR).join('')   // ecranele sunt CRLF in repo
    const fin = faraCR(brut('src/Financiar.jsx')), sl = faraCR(brut('src/TabSituatiiPlata.jsx'))
    expect(fin).toContain("const { data: nextNr, error: errNr } = await supabase.rpc('fn_get_next_nr_factura', { p_serie: form.serie })\n        if (errNr) throw errNr")
    expect(fin).toContain("const { data: nou, error: errNou } = await supabase.rpc('fn_get_next_nr_factura', { p_serie: form.serie })\n          if (errNou) throw errNou")
    expect(fin).not.toMatch(/const \{ data: \w+ \} = await supabase\.rpc\('fn_get_next_nr_factura'/)
    // garda numerica fara coercitie: null (functia veche, serie lipsa) nu trece drept numar; la fel in bucla de reincercare
    expect(fin).toContain('if (!Number.isInteger(nextNr) || nextNr <= 0) throw new Error(')
    expect(fin).toContain('if (!Number.isInteger(nou) || nou <= 0) throw new Error(')
    expect(fin).not.toMatch(/Number\.isInteger\(Number\(/)
    expect(sl).toContain("const { data: nrFinal, error: errNr } = await supabase.rpc('fn_get_next_nr_factura', { p_serie: serie })\n      if (errNr) throw errNr")
  })
})

describe('20270319a: forma pentru runner', () => {
  for (const [nume, t, marcaj] of [['migrare', MIG, '20270319a_financiar_nr_factura_stoc_valuta:'], ['revenire', REV, '20270319a_financiar_nr_factura_stoc_valuta_ROLLBACK:']]) {
    it(`${nume}: fara CR / BOM, fara BEGIN / COMMIT, garda cu marcajul exact, fara SQL dinamic`, () => {
      expect(t.includes(CR)).toBe(false)
      expect(t.charCodeAt(0)).not.toBe(0xfeff)
      expect(faraComentarii(t)).not.toMatch(/^\s*(BEGIN|COMMIT|ROLLBACK)\s*;/im)
      expect(t).toContain(`current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '${marcaj}' || txid_current()`)
      expect(t).toMatch(/^-- IZO_PORTI: neatins - /m)
      expect(faraComentarii(t)).not.toMatch(/\bEXECUTE\s+(format|'|\$|v_|q)/i)
      expect(t.trimEnd().endsWith("NOTIFY pgrst, 'reload schema';")).toBe(true)
    })
  }
  it('proba pe clona si previzualizarea: ASCII, fara CR / BOM, fara \\ir; previzualizarea doar citeste; proba acopera seria necunoscuta', () => {
    for (const t of [CLONA, PREV]) {
      expect(t.includes(CR)).toBe(false)
      expect(/^[\x09\x0a\x20-\x7e]*$/.test(t)).toBe(true)
      expect(faraComentarii(t)).not.toMatch(/\\ir\b/)
    }
    expect(CLONA).toMatch(/^ROLLBACK;\s*$/m)
    expect(CLONA).toContain("IF SQLERRM NOT LIKE 'FACT_NR_SERIE:%' THEN")
    // A4 accepta DOAR refuzul portii de rol; alta eroare se propaga
    expect(CLONA).toContain("IF SQLSTATE <> 'P0001' OR SQLERRM <> 'Acces interzis' THEN RAISE; END IF;")
    // B: miscarea trebuie sa existe, predicatele complete IS TRUE (NULL = esec), moneda din motiv = cea de pe comanda, comanda eligibila
    expect(CLONA).toContain("IF NOT FOUND THEN RAISE EXCEPTION 'PROBA B %: miscarea % intoarsa de RPC nu exista'")
    expect(CLONA.match(/\) IS NOT TRUE THEN/g)).toHaveLength(2)
    expect(CLONA).toContain("v_m.motiv LIKE '% ' || v_l.moneda_sursa || ' / %'")
    expect(CLONA).toContain("AND c.este_servicii IS FALSE AND c.status IN ('emisa', 'in_tranzit', 'ajunsa', 'receptionata', 'in_stoc')")
    expect(faraComentarii(PREV)).not.toMatch(/\b(INSERT|UPDATE|DELETE|TRUNCATE|ALTER|CREATE|DROP|GRANT|REVOKE|COPY)\b/i)
    expect(PREV).toMatch(/BEGIN (TRANSACTION )?READ ONLY|SET TRANSACTION READ ONLY|default_transaction_read_only/i)
  })
  it('.gitattributes tine migrarea, revenirea, fixture-ul si testele pe LF', () => {
    const ga = brut('.gitattributes')
    for (const p of [F_MIG, F_REV, 'supabase/tests/20270319a_*', 'supabase/tests/fixtures/20270319a_*', 'scripts/financiar/20270319a_corpuri.mjs', F_PGLITE]) expect(ga).toContain(`${p} text eol=lf`)
  })
})
