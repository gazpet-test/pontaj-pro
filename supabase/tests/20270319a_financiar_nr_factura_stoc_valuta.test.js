// Financiar (20270319a): verificari statice ale livrarii (fara baza de date).
// (1) Constantele md5 din migrare / revenire / proba pe clona sunt cele calculate din surse (corpul de azi din 20270110a + 4 inlocuiri
//     numarate; corpul nou de numerotare = exact textul din migrare): o editare a unui corp fara constanta noua pica aici.
// (2) Corpul NOU al intrarii in stoc: pretul in valuta nu mai ajunge in stocuri_miscari.pret_unitar; doar RON / LEI trec pretul.
// (3) Revenirea pune la loc corpul de azi VERBATIM si functia de numerotare de dinainte (RENAME invers).
// (4) Forma pentru runner: fara CR / BOM, fara BEGIN / COMMIT, garda cu marcajul exact, ritualul portilor; fara SQL dinamic.
// Comportamentul pe BD: supabase/tests/20270319a_financiar_nr_factura_stoc_valuta_clona.sql (pe clona, de sesiunea coordonatoare).
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { md5, corpDin, corpStocVechi, corpStocNou, corpNumarDin, INLOCUIRI_STOC, ANTET_STOC } from '../../scripts/financiar/20270319a_corpuri.mjs'

const brut = p => readFileSync(new URL('../../' + p, import.meta.url), 'utf8')
const F_MIG = 'supabase/migrations/20270319a_financiar_nr_factura_stoc_valuta.sql'
const F_REV = 'supabase/revenire/20270319a_financiar_nr_factura_stoc_valuta_ROLLBACK.sql'
const F_CLONA = 'supabase/tests/20270319a_financiar_nr_factura_stoc_valuta_clona.sql'
const F_PREV = 'supabase/tests/20270319a_previzualizare_stoc_valuta.sql'
const MIG = brut(F_MIG), REV = brut(F_REV), CLONA = brut(F_CLONA), PREV = brut(F_PREV)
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
const MD5_NUMAR = 'bc58d8d5a1ddccccb24259f95e74b7cd'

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
  it('revenirea pune corpul de azi VERBATIM', () => {
    expect(corpDin(F_REV, ANTET_STOC.replace('CREATE FUNCTION', 'CREATE OR REPLACE FUNCTION'))).toBe(corpStocVechi())
  })
  it('corpul nou de numerotare are amprenta din postconditii, revenire si proba pe clona', () => {
    expect(md5(corpNumarDin(F_MIG))).toBe(MD5_NUMAR)
    expect(constanta(MIG, 'c_numar')).toEqual([MD5_NUMAR])
    expect(constanta(REV, 'c_numar')).toEqual([MD5_NUMAR])
    expect(CLONA).toContain(MD5_NUMAR)
    expect(CLONA).toContain(MD5_STOC_NOU)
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
  const corp = corpNumarDin(F_MIG)
  it('functia de azi se redenumeste (corp necunoscut in repo, neatins), noua o cheama sub lacatul seriei', () => {
    expect(MIG).toContain('ALTER FUNCTION public.fn_get_next_nr_factura(text) RENAME TO fn_get_next_nr_factura_contor;')
    expect(MIG).toContain('REVOKE ALL ON FUNCTION public.fn_get_next_nr_factura_contor(text) FROM PUBLIC, anon, authenticated, service_role;')
    const iLacat = corp.indexOf('pg_advisory_xact_lock('), iContor = corp.indexOf('public.fn_get_next_nr_factura_contor(p_serie)')
    expect(iLacat).toBeGreaterThan(0)
    expect(iContor).toBeGreaterThan(iLacat)
  })
  it('urmatorul numar = greatest(contor, max(nr) pe serie) + 1, contorul adus la zi conditionat; nimic aduce la zi = eroare', () => {
    expect(corp).toContain('SELECT max(f.nr) INTO v_max FROM public.facturi_emise f WHERE f.serie = p_serie;')
    expect(corp).toMatch(/IF v_max IS NOT NULL AND v_nr <= v_max THEN\n\s*v_nr := v_max \+ 1;\n\s*UPDATE public\.facturi_serii_counter c SET last_nr = v_nr WHERE c\.serie = p_serie AND c\.last_nr < v_nr;\n\s*IF NOT FOUND THEN\n\s*RAISE EXCEPTION/)
  })
  it('drepturile functiei noi = copia celor de azi (static, fara SQL dinamic)', () => {
    expect(MIG).toContain('REVOKE ALL ON FUNCTION public.fn_get_next_nr_factura(text) FROM PUBLIC, anon, authenticated, service_role;')
    for (const r of ['PUBLIC', 'anon', 'authenticated', 'service_role']) {
      expect(MIG).toContain(`IF position(',${r}|EXECUTE|false,' in ',' || current_setting('gazpet.f319_benef', true) || ',') > 0 THEN GRANT EXECUTE ON FUNCTION public.fn_get_next_nr_factura(text) TO ${r}; END IF;`)
    }
  })
  it('amprenta corpului de azi (revizuit din productie): aceeasi in migrare si revenire; necompletata = refuz in ambele', () => {
    const v = t => [...t.matchAll(/c_contor_azi CONSTANT text := '([^']*)'/g)].map(m => m[1])
    expect(v(MIG)).toHaveLength(1)
    expect(v(REV)).toEqual(v(MIG))
    expect(MIG).toContain("IF c_contor_azi !~ '^[0-9a-f]{32}$' THEN")
    expect(MIG).toContain('md5(replace(p.prosrc, chr(13), \'\')) = c_contor_azi')
    expect(REV).toMatch(/IF c_contor_azi !~ '\^\[0-9a-f\]\{32\}\$'\n\s*OR \(SELECT md5\(replace\(p\.prosrc, chr\(13\), ''\)\) FROM pg_proc p WHERE p\.oid = v_contor\) IS DISTINCT FROM c_contor_azi THEN/)
  })
  it('unicitatea: contorul pe serie si facturile pe (serie, nr), doar indexuri valide / gata / vii, fara expresii', () => {
    expect(MIG.match(/i\.indisvalid AND i\.indisready AND i\.indislive AND i\.indexprs IS NULL/g)).toHaveLength(2)
    expect(MIG).toContain("i.indrelid = to_regclass('public.facturi_emise')")
    expect(MIG).toContain("= ARRAY['nr', 'serie']")
  })
  it('revenirea: sterge functia livrata si redenumeste la loc functia de azi, in ordinea asta', () => {
    const iDrop = REV.indexOf('DROP FUNCTION public.fn_get_next_nr_factura(text);')
    const iRen = REV.indexOf('ALTER FUNCTION public.fn_get_next_nr_factura_contor(text) RENAME TO fn_get_next_nr_factura;')
    expect(iDrop).toBeGreaterThan(0)
    expect(iRen).toBeGreaterThan(iDrop)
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
  it('proba pe clona si previzualizarea: ASCII, fara CR / BOM, fara \\ir; previzualizarea doar citeste', () => {
    for (const t of [CLONA, PREV]) {
      expect(t.includes(CR)).toBe(false)
      expect(/^[\x09\x0a\x20-\x7e]*$/.test(t)).toBe(true)
      expect(faraComentarii(t)).not.toMatch(/\\ir\b/)
    }
    expect(CLONA).toMatch(/^ROLLBACK;\s*$/m)
    expect(faraComentarii(PREV)).not.toMatch(/\b(INSERT|UPDATE|DELETE|TRUNCATE|ALTER|CREATE|DROP|GRANT|REVOKE|COPY)\b/i)
    expect(PREV).toMatch(/BEGIN (TRANSACTION )?READ ONLY|SET TRANSACTION READ ONLY|default_transaction_read_only/i)
  })
  it('.gitattributes tine migrarea, revenirea si testele pe LF', () => {
    const ga = brut('.gitattributes')
    for (const p of [F_MIG, F_REV, 'supabase/tests/20270319a_*', 'scripts/financiar/20270319a_corpuri.mjs']) expect(ga).toContain(`${p} text eol=lf`)
  })
})
