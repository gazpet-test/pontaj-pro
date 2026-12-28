// Stocuri (20270325b, review r5 al PR #1540, P1.3): costul mediu NECUNOSCUT ramane necunoscut la o intrare cu pret. Verificari statice (fara BD):
// (1) corpul de azi al fn_stocuri_aplica_miscare = fixtura verbatim din productie (md5 cerut si de preflight-ul 20270325a); corpul nou = azi +
//     DOUA inlocuiri numarate; constantele md5 din migrare / revenire / proba pe clona vin din surse; revenirea pune corpul de azi VERBATIM.
// (2) Regula: pozitia goala ia pretul nou (ca azi); cost vechi NULL cu cantitate > 0 ramane NULL; altfel media ponderata, neschimbata;
//     (review runda 2 + 3) transfer_in / intrare_achizitie FARA pret (sursa / marfa cu cost necunoscut) fac necunoscut costul destinatiei;
//     ajustarea fara pret, ca azi.
// (3) Forma pentru runner: fara CR / BOM, fara BEGIN / COMMIT, garda cu marcajul exact, fara SQL dinamic, lock-ul tabelului inaintea preflight-ului;
//     ordinea fata de 20270325a (preflight-ul 325b cere 325a aplicata; corpul fn_cf_intra_stoc = cel livrat de 325a).
// Comportamentul pe BD: scripts/pglite/test_achizitii_curs_valuta_local.mjs t7 (PGlite, local) si supabase/tests/20270325b_*_clona.sql (clona).
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { md5, corpDin, corpAplicaAzi, corpAplicaNou, corpStocNou, INLOCUIRI_APLICA, ANTET_APLICA_OR, MD5_APLICA_AZI, DEF_TRG_APLICA,
  F_MIG_B, F_REV_B, F_CLONA_B, F_MIG, F_APLICA_AZI } from '../../scripts/achizitii/20270325a_corpuri.mjs'

const brut = p => readFileSync(new URL('../../' + p, import.meta.url), 'utf8')
const MIG = brut(F_MIG_B), REV = brut(F_REV_B), CLONA = brut(F_CLONA_B)
const NL = String.fromCharCode(10), CR = String.fromCharCode(13)
const faraComentarii = t => t.split(NL).filter(l => !/^\s*--/.test(l)).join(NL)
const constanta = (t, nume) => {
  const m = [...t.matchAll(new RegExp(`${nume} CONSTANT text := '([0-9a-f]{32})'`, 'g'))]
  expect(m.length).toBeGreaterThan(0)
  return m.map(x => x[1])
}
// valorile scrise de mana (L25): daca se schimba un corp, se recalculeaza CONSTIENT cu scripts/achizitii/20270325a_corpuri.mjs
const MD5_AZI = 'b56c13c686ad49f4c641eb461be371b5'
const MD5_NOU = '3a3e3e5fc7fb9feefea0b0b50e0a257a'

describe('20270325b: amprentele corpurilor, derivate din surse', () => {
  it('corpul de azi = fixtura din productie (acelasi md5 cu c_aplica din preflight-ul 20270325a); revenirea il pune VERBATIM', () => {
    expect(MD5_APLICA_AZI).toBe(MD5_AZI)
    expect(md5(corpAplicaAzi())).toBe(MD5_AZI)
    expect(constanta(MIG, 'c_aplica_azi')).toEqual([MD5_AZI])
    expect(constanta(REV, 'c_aplica_azi')).toEqual([MD5_AZI])
    expect(constanta(brut(F_MIG), 'c_aplica')).toEqual([MD5_AZI])
    expect(corpDin(F_REV_B, ANTET_APLICA_OR, '$function$')).toBe(corpAplicaAzi())
    expect(brut(F_APLICA_AZI)).toContain('CREATE OR REPLACE FUNCTION public.fn_stocuri_aplica_miscare()')
  })
  it('corpul nou = corpul de azi + 2 inlocuiri, fiecare exact o data; e cel din migrare, cu amprenta din postconditii, revenire si proba pe clona', () => {
    expect(INLOCUIRI_APLICA).toHaveLength(2)
    const nou = corpAplicaNou()
    expect(md5(nou)).toBe(MD5_NOU)
    expect(corpDin(F_MIG_B, ANTET_APLICA_OR, '$function$')).toBe(nou)
    expect(constanta(MIG, 'c_aplica_nou')).toEqual([MD5_NOU])
    expect(constanta(REV, 'c_aplica_nou')).toEqual([MD5_NOU])
    expect(CLONA).toContain(MD5_NOU)
  })
  it('o inlocuire care nu se mai potriveste (corp schimbat) = eroare, nu corp gresit; scoaterea inlocuirii reda corpul de azi', () => {
    expect(() => corpAplicaNou(corpAplicaAzi().replace('v_cost_vechi IS NULL OR v_cant_veche <= 0', 'v_cost_vechi IS NULL OR v_cant_veche<=0'))).toThrow(/exact o data/)
    let s = corpAplicaNou()
    for (const [a, b] of [...INLOCUIRI_APLICA].reverse()) s = s.replace(b, () => a)
    expect(s).toBe(corpAplicaAzi())
  })
  it('ordinea fata de 20270325a: preflight-ul 325b cere coloana curs_ron si corpul fn_cf_intra_stoc livrat de 325a (constanta legata de sursa)', () => {
    expect(constanta(MIG, 'c_intra_325a')).toEqual([md5(corpStocNou())])
    const pre = MIG.slice(MIG.indexOf('DO $pre$'), MIG.indexOf('END $pre$;'))
    expect(pre).toContain("a.attrelid = 'public.comenzi_furnizor'::regclass AND a.attname = 'curs_ron' AND NOT a.attisdropped")
    expect(pre).toMatch(/necesita 20270325a aplicata/)
  })
})

describe('20270325b: regula costului mediu', () => {
  const azi = corpAplicaAzi(), nou = corpAplicaNou()
  it('azi: costul vechi NULL ia pretul noii intrari (bug-ul din review: 100 buc fara cost + 1 x 50 lei = 5.050 lei)', () => {
    expect(azi).toContain('IF v_cost_vechi IS NULL OR v_cant_veche <= 0 THEN\n        v_cost_nou := NEW.pret_unitar;')
  })
  it('nou: pozitia goala ia pretul (ca azi); cost vechi NULL cu cantitate > 0 ramane NULL; media ponderata, pozitia noua, iesirile si intrarile fara pret neschimbate', () => {
    expect(nou).toContain('IF v_cant_veche <= 0 THEN\n        v_cost_nou := NEW.pret_unitar;\n      ELSIF v_cost_vechi IS NULL THEN\n        v_cost_nou := NULL;\n      ELSE\n        v_cost_nou := (v_cant_veche * v_cost_vechi + NEW.delta * NEW.pret_unitar)')
    expect(nou).not.toContain('v_cost_vechi IS NULL OR v_cant_veche <= 0')
    expect(nou).toContain('CASE WHEN NEW.delta > 0 AND NEW.pret_unitar IS NOT NULL THEN NEW.pret_unitar ELSE NULL END);')
    expect(nou).toContain('SET cantitate = cantitate + NEW.delta, um = COALESCE(um, NEW.um), updated_at = now()')
    // (runda 2) transfer_in fara pret = sursa cu cost necunoscut -> destinatia devine necunoscuta; ramura e INAINTEA celei generale "fara pret"
    // (runda 3) si intrare_achizitie fara pret: altfel transportul direct (intrare la sediu fara pret, apoi transfer cu pretul = costul sediului)
    // ducea costul vechi al sediului spre proiect ca pret cunoscut; ajustarea fara pret ramane in ramura generala
    expect(nou).toContain("    ELSIF NEW.delta > 0 AND NEW.tip IN ('transfer_in', 'intrare_achizitie') THEN\n")
    expect(nou).not.toContain("NEW.tip = 'transfer_in'")
    expect(nou).toContain('SET cantitate = cantitate + NEW.delta, cost_mediu = NULL, um = COALESCE(um, NEW.um), updated_at = now()')
    expect(nou.indexOf("NEW.tip IN ('transfer_in', 'intrare_achizitie')")).toBeLessThan(nou.indexOf('-- ieșire sau intrare fără preț → cost_mediu neschimbat'))
    expect(nou.indexOf("NEW.tip IN ('transfer_in', 'intrare_achizitie')")).toBeGreaterThan(nou.indexOf('ELSIF v_cost_vechi IS NULL THEN'))
    // tipul scris de predarea in stoc (fn_cf_intra_stoc) e exact 'intrare_achizitie' (fixtura din productie)
    expect(brut('supabase/tests/fixtures/20270325a_schelet_320.sql')).toContain("p_cantitate, 'intrare_achizitie', 'Predare în stoc ' || v_cf.numar_comanda,")
    // preflight-ul cere si coloana tip (citita de ramura noua)
    expect(MIG).toContain("('stocuri_miscari', 'tip')")
    expect(MIG).toContain('stocuri_miscari.pret_unitar:numeric,stocuri_miscari.tip:text!')
    // RPC-ul transferului trimite pe transfer_in pretul = costul sursei (NULL cand sursa n-are cost): fixtura din productie
    expect(brut('supabase/tests/fixtures/20270325a_schelet_320.sql')).toContain("(p_la_tip, p_la_id, v_den, v_um, v_qty, 'transfer_in',\n       'Transfer #'||v_transfer, 'transfer', v_transfer, v_uid, v_cost);")
    // nicio moneda / curs aici: pretul miscarii e deja in lei (fn_cf_intra_stoc, 20270325a); regula e aceeasi pentru orice sursa a miscarii
    expect(nou).not.toMatch(/moneda|curs/i)
  })
  it('preflight / postconditii / revenire: corp exact (md5), DEFINER, trigger-ul AFTER INSERT activ, folosit de un singur trigger; oid / drepturi / atribute din fotografie', () => {
    for (const t of [MIG, REV]) {
      expect(t).toContain("md5(replace(p.prosrc, chr(13), ''))")
      expect(t).toContain(`c_trg_aplica CONSTANT text := '${DEF_TRG_APLICA}';`)
      expect(t).toContain("AND t.tgfoid = v_fn AND t.tgtype = 5 AND t.tgenabled = 'O' AND t.tgqual IS NULL AND t.tgnargs = 0")
      expect(t).toContain('OR (SELECT count(*) FROM pg_trigger t WHERE NOT t.tgisinternal AND t.tgfoid = v_fn) <> 1')
      expect(t).toContain("AND NOT p.proretset AND p.pronargs = 0 AND NOT p.proisstrict AND pg_get_userbyid(p.proowner) = 'postgres'")
      expect(t).toContain("AND p.proconfig = ARRAY['search_path=public, pg_temp']")
      expect(t.match(/^LANGUAGE plpgsql SECURITY DEFINER/gm)).toBeNull()   // antetul e in forma exportata (pe randuri), nu se recreeaza alt atribut
      expect(t).toContain(" RETURNS trigger\n LANGUAGE plpgsql\n SECURITY DEFINER\n SET search_path TO 'public', 'pg_temp'\nAS $function$")
    }
    expect(MIG.slice(MIG.indexOf('DO $post$'))).toContain("current_setting('gazpet.f325b_oid', true)")
    expect(MIG.slice(MIG.indexOf('DO $post$'))).toContain("current_setting('gazpet.f325b_fn', true)")
    expect(REV.slice(REV.indexOf('DO $post$'))).toContain("IS DISTINCT FROM c_aplica_azi")
  })
})

describe('20270325b: forma pentru runner', () => {
  for (const [nume, t, marcaj] of [['migrare', MIG, '20270325b_stocuri_cost_necunoscut:'], ['revenire', REV, '20270325b_stocuri_cost_necunoscut_ROLLBACK:']]) {
    it(`${nume}: fara CR / BOM, fara BEGIN / COMMIT, garda cu marcajul exact, fara SQL dinamic, lock-ul tabelului inaintea preflight-ului`, () => {
      expect(t.includes(CR)).toBe(false)
      expect(t.charCodeAt(0)).not.toBe(0xfeff)
      expect(faraComentarii(t)).not.toMatch(/^\s*(BEGIN|COMMIT|ROLLBACK)\s*;/im)
      expect(t).toContain(`current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '${marcaj}' || txid_current()`)
      expect(t).toMatch(/^-- IZO_PORTI: neatins - /m)
      expect(faraComentarii(t)).not.toMatch(/\bEXECUTE\s+(format|'|\$|v_|q)/i)
      expect(t.indexOf('LOCK TABLE public.stocuri_miscari IN SHARE ROW EXCLUSIVE MODE;')).toBeLessThan(t.indexOf('DO $pre$'))
      // nicio scriere de date in afara corpului functiei (corpul scrie stocuri, ca azi)
      expect(faraComentarii(t.replace(/AS \$function\$[\s\S]*?\$function\$;/, ''))).not.toMatch(/^\s*(INSERT|UPDATE|DELETE|TRUNCATE)\b/im)
    })
  }
  it('migrarea: Version 20270325200000 (litera b), revenirea 20270325200001', () => {
    expect(MIG.startsWith('-- Version 20270325200000. NEAPLICAT.')).toBe(true)
    expect(REV).toMatch(/^-- REVENIRE 20270325b_stocuri_cost_necunoscut\. Versiunea 20270325200001\. NEAPLICAT\./)
  })
  it('proba pe clona: ASCII, fara CR / BOM, fara \\ir, ROLLBACK la final; cele 8 cazuri directe + S9 prin RPC-ul real, asteptarile scrise in proba (S1 = cazul din review)', () => {
    expect(CLONA.includes(CR)).toBe(false)
    expect(/^[\x09\x0a\x20-\x7e]*$/.test(CLONA)).toBe(true)
    expect(faraComentarii(CLONA)).not.toMatch(/\\ir\b/)
    expect(CLONA).toMatch(/^ROLLBACK;\s*$/m)
    // (runda 3, P2) tipurile de miscare sunt cele REALE din CHECK-ul stocuri_miscari_tip_check (20270110a); 'intrare' / 'iesire' nu exista
    expect(CLONA).toContain("['S1', '100', NULL, '1', '50', 'intrare_achizitie', '101', NULL]")
    expect(CLONA).toContain("['S3', '0', NULL, '5', '20', 'intrare_achizitie', '5', '20']")
    expect(CLONA).toContain("['S4', '10', '10', '10', '30', 'intrare_achizitie', '20', '20']")
    expect(CLONA).toContain("['S5', '10', '10', '5', NULL, 'ajustare_plus', '15', '10']")
    expect(CLONA).toContain("['S6', '100', NULL, '-10', NULL, 'consum_proiect', '90', NULL]")
    expect(CLONA).not.toMatch(/'intrare'|'iesire'|'ajustare'/)
    const tipuriReale = brut('supabase/migrations/20270110a_achizitii_retur_furnizor.sql').match(/ADD CONSTRAINT stocuri_miscari_tip_check CHECK \(tip = ANY \(ARRAY\[([^\]]+)\]\)\)/)[1]
    for (const tip of [...CLONA.matchAll(/\['S\d+', (?:'[^']*'|NULL), (?:'[^']*'|NULL), '[^']*', (?:'[^']*'|NULL), '([a-z_]+)'/g)].map(m => m[1])) expect(tipuriReale).toContain(`'${tip}'::text`)
    expect(CLONA).toContain("['S7', '20', NULL, '5', '12', 'transfer_in', '25', NULL]")
    // runda 2: S8 direct (transfer_in fara pret pe destinatie 10 x 20 -> 11, necunoscut) si S9 prin fn_transfer_executa (RPC-ul real), NEACOPERIT declarat fara proiect
    expect(CLONA).toContain("['S8', '10', '20', '1', NULL, 'transfer_in', '11', NULL]")
    expect(CLONA).toContain('FOR i IN 1..8 LOOP')
    expect(CLONA).toContain("v_tr := public.fn_transfer_executa('sediu', NULL, 'proiect', v_p, 'Proba 20270325b S9',")
    expect(CLONA).toMatch(/PROBA S9: costul destinatiei a ramas % dupa un transfer din sursa cu cost necunoscut/)
    expect(CLONA).toMatch(/NEACOPERIT S9: pe clona nu exista niciun proiect/)
    // runda 3: S10 transportul direct real (fn_cf_intra_stoc cu transfer) al unei linii fara pret: sediul si proiectul raman cu cost necunoscut
    expect(CLONA).toContain('v_j := public.fn_cf_intra_stoc(gen_random_uuid(), v_lid, 1, true);')
    expect(CLONA).toContain("VALUES (v_cf, v_r2, 'buc', 1, NULL) RETURNING id INTO v_lid;")
    expect(CLONA).toMatch(/PROBA S10: sediul are % buc \/ cost % dupa transportul direct fara pret \(asteptat 10 \/ necunoscut\)/)
    expect(CLONA).toMatch(/PROBA S10: proiectul are % buc \/ cost % dupa transportul direct fara pret \(asteptat 11 \/ necunoscut\)/)
    expect(CLONA).toMatch(/PROBA S10: o miscare a transportului direct fara pret are pret scris/)
    expect(CLONA).toContain("RAISE EXCEPTION 'PROBA %: costul mediu a devenit % (asteptat: ramane necunoscut / NULL)'")
    expect(CLONA).toContain("SELECT 'PROBA_20270325b_GATA neacoperite=' || current_setting('proba.neacoperit') AS rezultat;")
  })
  it('.gitattributes tine migrarea, revenirea si testele pe LF', () => {
    const ga = brut('.gitattributes')
    for (const p of [F_MIG_B, F_REV_B, 'supabase/tests/20270325b_*']) expect(ga).toContain(`${p} text eol=lf`)
  })
})
