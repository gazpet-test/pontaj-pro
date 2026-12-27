// Achizitii (20270319a): verificari statice ale livrarii (fara baza de date).
// (1) Constantele md5 din migrare / revenire / proba pe clona sunt cele calculate din surse (corpul de azi al intrarii in stoc din 20270110a +
//     4 inlocuiri numarate; corpul nou = exact textul din migrare): o editare a unui corp fara constanta noua pica aici.
// (2) Corpul NOU al intrarii in stoc: pretul explicit 0 ramane 0 in orice moneda; pretul in valuta nu mai ajunge in stocuri_miscari.pret_unitar;
//     doar RON / LEI trec pretul. Revenirea pune la loc VERBATIM corpul din 20270110a.
// (3) Forma pentru runner: fara CR / BOM, fara BEGIN / COMMIT, garda cu marcajul exact, ritualul portilor; fara SQL dinamic.
// Comportamentul pe BD: scripts/pglite/test_achizitii_stoc_valuta_local.mjs (PGlite, local) si supabase/tests/..._clona.sql (clona, coordonatoarea).
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { md5, corpDin, corpStocVechi, corpStocNou, INLOCUIRI_STOC, ANTET_STOC_OR, F_MIG, F_REV } from '../../scripts/achizitii/20270319a_corpuri.mjs'

const brut = p => readFileSync(new URL('../../' + p, import.meta.url), 'utf8')
const F_CLONA = 'supabase/tests/20270319a_achizitii_stoc_valuta_clona.sql'
const F_PREV = 'supabase/tests/20270319a_previzualizare_stoc_valuta.sql'
const F_PGLITE = 'scripts/pglite/test_achizitii_stoc_valuta_local.mjs'
const MIG = brut(F_MIG), REV = brut(F_REV), CLONA = brut(F_CLONA), PREV = brut(F_PREV)
const NL = String.fromCharCode(10), CR = String.fromCharCode(13)
const faraComentarii = t => t.split(NL).filter(l => !/^\s*--/.test(l)).join(NL)
const constanta = (t, nume) => {
  const m = [...t.matchAll(new RegExp(`${nume} CONSTANT text := '([0-9a-f]{32})'`, 'g'))]
  expect(m.length).toBeGreaterThan(0)
  return m.map(x => x[1])
}

// valorile scrise de mana (L25): daca se schimba un corp, se recalculeaza CONSTIENT cu scripts/achizitii/20270319a_corpuri.mjs
const MD5_STOC_VECHI = 'ff1eb257aab2118afe9a34dfd0250d67'
const MD5_STOC_NOU = '9c8cdceedb8d9a9db4de97580a0fa4dd'

describe('20270319a: amprentele corpurilor, derivate din surse', () => {
  it('corpul de azi al fn_cf_intra_stoc (20270110a) are amprenta din preflight', () => {
    expect(md5(corpStocVechi())).toBe(MD5_STOC_VECHI)
    expect(constanta(MIG, 'c_stoc_vechi')).toEqual([MD5_STOC_VECHI])
    expect(constanta(REV, 'c_stoc_vechi')).toEqual([MD5_STOC_VECHI])
  })
  it('corpul nou = corpul de azi + 4 inlocuiri, fiecare exact o data; e cel din migrare, cu amprenta din postconditii, revenire si proba pe clona', () => {
    expect(INLOCUIRI_STOC).toHaveLength(4)
    const nou = corpStocNou()
    expect(md5(nou)).toBe(MD5_STOC_NOU)
    expect(corpDin(F_MIG, ANTET_STOC_OR)).toBe(nou)
    expect(constanta(MIG, 'c_stoc_nou')).toEqual([MD5_STOC_NOU])
    expect(constanta(REV, 'c_stoc_nou')).toEqual([MD5_STOC_NOU])
    expect(CLONA).toContain(MD5_STOC_NOU)
  })
  it('revenirea pune corpul de azi al intrarii in stoc VERBATIM', () => {
    expect(corpDin(F_REV, ANTET_STOC_OR)).toBe(corpStocVechi())
  })
  it('o inlocuire care nu se mai potriveste (corp schimbat) = eroare, nu corp gresit', () => {
    expect(() => corpStocNou(corpStocVechi().replace("SET LOCAL app.cf_cantitati = '1';", "SET LOCAL app.cf_cantitati='1';"))).toThrow(/exact o data/)
  })
  it('numerotarea facturilor NU mai e aici (livrata in 20270324a): nicio urma in migrare / revenire / proba', () => {
    for (const t of [MIG, REV, CLONA]) expect(t).not.toMatch(/fn_get_next_nr_factura|facturi_serii_counter|c_contor_azi|c_numar\b/)
    expect(MIG.match(/^CREATE OR REPLACE FUNCTION /gm)).toHaveLength(1)
    expect(REV.match(/^CREATE OR REPLACE FUNCTION /gm)).toHaveLength(1)
  })
})

describe('20270319a: pretul in valuta nu mai intra ca lei; pretul 0 ramane 0', () => {
  const vechi = corpStocVechi(), nou = corpStocNou()
  it('azi: pretul liniei (in moneda comenzii) se scrie direct ca pret in lei al miscarii', () => {
    expect(vechi).toContain("'comanda_furnizor_linie', p_linie_id, v_uid, v_l.pret_unitar)")
    expect(vechi).not.toMatch(/moneda/)
  })
  it('nou: pretul 0 -> 0 in orice moneda (inaintea testului de moneda); RON / LEI -> pretul liniei; altfel NULL + marcaj in motiv', () => {
    expect(nou).toContain("'comanda_furnizor_linie', p_linie_id, v_uid, v_pret_lei)")
    expect(nou).not.toContain('v_uid, v_l.pret_unitar)')
    const ramura = nou.slice(nou.indexOf('IF v_l.pret_unitar = 0 THEN'), nou.indexOf("SET LOCAL app.cf_cantitati = '1';"))
    expect(ramura).toMatch(/^IF v_l\.pret_unitar = 0 THEN\n\s*v_pret_lei := 0;\n\s*ELSIF upper\(btrim\(coalesce\(v_cf\.moneda, ''\)\)\) IN \('RON', 'LEI'\) THEN\n\s*v_pret_lei := v_l\.pret_unitar;\n\s*ELSE\n\s*v_pret_lei := NULL;/)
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
  it('preflight / postconditii / revenire: corp exact (md5), DEFINER, atribute (argumente cu valori implicite, STRICT, PARALLEL, LEAKPROOF, COST, ROWS) si drepturi exacte', () => {
    const ATR = "concat_ws('|', pg_get_function_arguments(p.oid), pg_get_function_result(p.oid), p.proisstrict, p.proparallel, p.proleakproof, p.procost, p.prorows)"
    for (const t of [MIG, REV]) {
      expect(t.match(/c_atr_stoc CONSTANT text := 'p_cheie uuid, p_linie_id bigint, p_cantitate numeric, p_transfer_proiect boolean DEFAULT false\|jsonb\|f\|u\|f\|100\|0';/g)).toHaveLength(2)
      expect(t.split(`${ATR} = c_atr_stoc)`)).toHaveLength(3)
      expect(t.match(/c_acl_stoc CONSTANT text\[\] := ARRAY\['authenticated\|postgres\|EXECUTE\|false', 'postgres\|postgres\|EXECUTE\|false'\];/g)).toHaveLength(2)
      expect(t.match(/IS DISTINCT FROM c_acl_stoc/g)).toHaveLength(2)
      expect(t.match(/p\.prokind, p\.proisstrict, p\.proparallel,\n\s*pg_get_function_arguments\(p\.oid\)\)/g)).toHaveLength(2)
      // definitia livrata are exact antetul de azi: fara STRICT / PARALLEL / LEAKPROOF / COST
      expect(t.match(/^LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS \$f\$$/gm)).toHaveLength(1)
    }
    const pre = MIG.slice(MIG.indexOf('DO $pre$'), MIG.indexOf('END $pre$;'))
    expect(pre).toContain("md5(replace(p.prosrc, chr(13), '')) = c_stoc_vechi")
    expect(MIG.slice(MIG.indexOf('DO $post$'))).toContain("v_stoc::text IS DISTINCT FROM current_setting('gazpet.f319_stoc_oid', true)")
    expect(REV.slice(REV.indexOf('DO $post$'))).toContain("md5(replace(p.prosrc, chr(13), '')) = c_stoc_vechi")
  })
})

describe('20270319a: forma pentru runner', () => {
  for (const [nume, t, marcaj] of [['migrare', MIG, '20270319a_achizitii_stoc_valuta:'], ['revenire', REV, '20270319a_achizitii_stoc_valuta_ROLLBACK:']]) {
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
  it('proba pe clona si previzualizarea: ASCII, fara CR / BOM, fara \\ir; previzualizarea doar citeste si separa pretul efectiv gresit', () => {
    for (const t of [CLONA, PREV]) {
      expect(t.includes(CR)).toBe(false)
      expect(/^[\x09\x0a\x20-\x7e]*$/.test(t)).toBe(true)
      expect(faraComentarii(t)).not.toMatch(/\\ir\b/)
    }
    expect(CLONA).toMatch(/^ROLLBACK;\s*$/m)
    // B: miscarea trebuie sa existe, predicatele complete IS TRUE (NULL = esec), moneda din motiv = cea de pe comanda, comanda eligibila,
    // linia EUR aleasa are pret diferit de 0; cazul ZERO cere pret 0 (nu NULL) si fara marcaj
    expect(CLONA).toContain("IF NOT FOUND THEN RAISE EXCEPTION 'PROBA B %: miscarea % intoarsa de RPC nu exista'")
    expect(CLONA.match(/\) IS NOT TRUE THEN/g)).toHaveLength(3)
    expect(CLONA).toContain("v_m.motiv LIKE '% ' || v_l.moneda_sursa || ' / %'")
    expect(CLONA).toContain("WHEN 'EUR' THEN upper(btrim(coalesce(c.moneda, ''))) = 'EUR' AND l.pret_unitar <> 0")
    expect(CLONA).toContain("ELSE upper(btrim(coalesce(c.moneda, ''))) NOT IN ('RON', 'LEI') AND l.pret_unitar = 0")
    expect(CLONA).toContain("(v_m.pret_unitar = 0 AND v_m.motiv NOT LIKE '%fara curs%') IS NOT TRUE")
    expect(CLONA).toContain("AND c.este_servicii IS FALSE AND c.status IN ('emisa', 'in_tranzit', 'ajunsa', 'receptionata', 'in_stoc')")
    expect(faraComentarii(PREV)).not.toMatch(/\b(INSERT|UPDATE|DELETE|TRUNCATE|ALTER|CREATE|DROP|GRANT|REVOKE|COPY)\b/i)
    expect(PREV).toMatch(/BEGIN (TRANSACTION )?READ ONLY|SET TRANSACTION READ ONLY|default_transaction_read_only/i)
    // P2 (Astra r63): detaliul = doar pretul efectiv gresit (nu NULL, nu 0); sumarul numara separat pretul 0 si lipsa pretului
    expect(PREV).toContain('AND m.pret_unitar IS NOT NULL AND m.pret_unitar <> 0\n ORDER BY m.comanda_id, m.id;')
    expect(PREV).toContain('FILTER (WHERE m.pret_unitar = 0) AS cu_pret_zero')
    expect(PREV).toContain('FILTER (WHERE m.pret_unitar IS NULL) AS fara_pret')
  })
  it('.gitattributes tine migrarea, revenirea si testele pe LF', () => {
    const ga = brut('.gitattributes')
    for (const p of [F_MIG, F_REV, 'supabase/tests/20270319a_*', 'scripts/achizitii/20270319a_corpuri.mjs', F_PGLITE]) expect(ga).toContain(`${p} text eol=lf`)
  })
})
