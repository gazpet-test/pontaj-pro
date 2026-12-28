// Achizitii (20270325a, cursul comenzilor in alta moneda): verificari statice ale livrarii (fara baza de date).
// (1) Constantele md5 din migrare / revenire / proba pe clona sunt cele calculate din surse (corpul de azi al intrarii in stoc = cel instalat de
//     20270320a, din fixtura verbatim + 4 inlocuiri numarate; corpurile noi = exact textul din migrare).
// (2) Corpul NOU al intrarii in stoc: pretul 0 ramane 0; lei -> pretul; valuta cu curs -> round(pret x curs, 4) o singura data, cu marcaj in motiv;
//     valuta fara curs -> refuz CF_CURS_LIPSA (nu intra tacit). Revenirea pune la loc VERBATIM corpul 20270320a.
// (3) Forma pentru runner: fara CR / BOM, fara BEGIN / COMMIT, garda cu marcajul exact, fara SQL dinamic; proba pe clona si previzualizarea ASCII.
// Comportamentul pe BD: scripts/pglite/test_achizitii_curs_valuta_local.mjs (PGlite, local) si supabase/tests/..._clona.sql (clona, coordonatoarea).
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { md5, corpDin, corpStocAzi, corpStocNou, corpDovada, corpRegula, corpTrigger, corpProtejata, corpPrag, corpAccesScriere, corpAccesModul, corpIdentitate, INLOCUIRI_STOC,
  ANTET_STOC_OR, MD5_STOC_AZI, DEF_TRG_IDENTITATE, DEF_TRG_CURS, DEF_TRG_PROTEJATA, DEF_TRG_PRAG, MD5_APLICA_AZI, F_MIG, F_REV, F_CLONA, F_PREV, F_PGLITE, F_SCHELET_320, F_MIG_320 } from '../../scripts/achizitii/20270325a_corpuri.mjs'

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
const MD5_NOU = '6f873b96f17e15219ea2171a9ed81621'
const MD5_DOVADA = '2668a484927efa08f716180701317422'
const MD5_REGULA = 'b462aa23431f9694df6e8a73a05ba62c'
const MD5_TRIGGER = '90665117ef929c062df26142c7596f9a'
const MD5_PROTEJATA = 'ce11d70238bb442f9b183954700fdc92'
const MD5_PRAG = '08d6c52eff15a1e659bf248ad9cf63ba'
// 20270320a aplicata (corpurile din textul migrarii aplicate): preflight-ul le cere exact
const MD5_ACCES_SCRIERE = 'e7568bb0b4b937b5697e34b91641f69f'
const MD5_ACCES_MODUL = '78fb4c6f6b3b41851ff31f26d37787f8'
const MD5_IDENTITATE = '7937b5abb7c287f3de75594ed636b350'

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
  it('dovada, regula si trigger-ul cursului: corpurile din migrare au amprentele din postconditii si din revenire', () => {
    expect(md5(corpDovada())).toBe(MD5_DOVADA)
    expect(md5(corpRegula())).toBe(MD5_REGULA)
    expect(md5(corpTrigger())).toBe(MD5_TRIGGER)
    expect(md5(corpProtejata())).toBe(MD5_PROTEJATA)
    expect(md5(corpPrag())).toBe(MD5_PRAG)
    for (const [c, v] of [['c_dovada_nou', MD5_DOVADA], ['c_regula', MD5_REGULA], ['c_trigger', MD5_TRIGGER], ['c_protejata', MD5_PROTEJATA], ['c_prag', MD5_PRAG]]) {
      expect(constanta(MIG, c)).toEqual([v])
      expect(constanta(REV, c)).toEqual([v])
    }
  })
  it('protectia liniilor receptionate (review r3): BEFORE DELETE pe comenzi_furnizor_linii, DEFINER doar citiri, refuz CF_LINIE_RECEPTIONATA pe dovada de pe linie; scoasa de revenire', () => {
    const p = corpProtejata()
    expect(p).toContain('IF OLD.cantitate_primita IS NOT NULL OR OLD.cantitate_intrata_stoc > 0\n     OR EXISTS (SELECT 1 FROM public.comenzi_furnizor_receptii r WHERE r.linie_id = OLD.id) THEN')
    expect(p).toContain("RAISE EXCEPTION 'CF_LINIE_RECEPTIONATA:")
    expect(p).toContain('RETURN OLD;')
    expect(MIG).toContain('CREATE FUNCTION public.fn_cfl_receptionata_protejata() RETURNS trigger\nLANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$')
    expect(MIG).toContain('REVOKE ALL ON FUNCTION public.fn_cfl_receptionata_protejata() FROM PUBLIC, anon, authenticated, service_role;')
    expect(MIG).not.toMatch(/GRANT EXECUTE ON FUNCTION public\.fn_cfl_receptionata_protejata/)
    expect(MIG).toContain('CREATE TRIGGER trg_cfl_receptionata_protejata BEFORE DELETE ON public.comenzi_furnizor_linii\n  FOR EACH ROW EXECUTE FUNCTION public.fn_cfl_receptionata_protejata();')
    expect(MIG).toContain(`c_trg_protejata CONSTANT text := '${DEF_TRG_PROTEJATA}';`)
    expect(MIG).toContain("t.tgrelid = v_cfl AND t.tgname = 'trg_cfl_receptionata_protejata' AND NOT t.tgisinternal AND t.tgfoid = v_protejata\n                   AND t.tgtype = 11")
    expect(REV).toContain('DROP TRIGGER trg_cfl_receptionata_protejata ON public.comenzi_furnizor_linii;')
    expect(REV).toContain('DROP FUNCTION public.fn_cfl_receptionata_protejata();')
    // (fn_cf_dovada_receptie_intern din 20270110a are exact aceleasi trei conditii pe linie: paritate cu dovada regulii)
    expect(brut(F_SCHELET_320)).toMatch(/SELECT coalesce\(p_l\.cantitate_primita IS NOT NULL\n\s+OR p_l\.cantitate_intrata_stoc > 0\n[\s\S]{0,200}OR EXISTS \(SELECT 1 FROM public\.comenzi_furnizor_receptii r WHERE r\.linie_id = p_l\.id\)/)
    // mesajul din ecran
    expect(brut('src/achizitiiRetur.js')).toContain("CF_LINIE_RECEPTIONATA: 'Reperul are recepție sau intrare în stoc — nu se șterge")
  })
  it('pragul si pe liniile comenzii emise (review r5, runda 2): AFTER INSERT OR UPDATE OF cele 3 coloane comerciale, DEFINER doar citiri, comanda blocata NOWAIT, doar cresterea, CF_CURS_LIPSA in valuta fara curs; scos de revenire', () => {
    const p = corpPrag()
    // doar randurile care CRESC valoarea; linia noua / mutata aici = tot randul
    expect(p).toContain("v_delta := coalesce(NEW.cantitate, 0) * coalesce(NEW.pret_unitar, 0)\n             - (CASE WHEN TG_OP = 'UPDATE' AND OLD.comanda_furnizor_id = NEW.comanda_furnizor_id THEN coalesce(OLD.cantitate, 0) * coalesce(OLD.pret_unitar, 0) ELSE 0 END);")
    expect(p).toContain('IF v_delta <= 0 THEN\n    RETURN NULL;')
    // comanda se blocheaza (NOWAIT: ocupata = 55P03), apoi statusul / telefonica
    expect(p).toContain('SELECT c.* INTO v_cf FROM public.comenzi_furnizor c WHERE c.id = NEW.comanda_furnizor_id FOR NO KEY UPDATE NOWAIT;')
    expect(p).toContain("IF NOT FOUND OR v_cf.status NOT IN ('emisa', 'in_tranzit', 'ajunsa', 'receptionata', 'in_stoc') OR coalesce(v_cf.fara_formular, false) THEN\n    RETURN NULL;")
    // totalul DUPA intreaga scriere (AFTER), in lei la cursul comenzii; fara curs = CF_CURS_LIPSA; la / peste 2500 fara aprobare completa = refuz
    expect(p).toContain('v_total := coalesce((SELECT sum(coalesce(l.cantitate, 0) * coalesce(l.pret_unitar, 0)) FROM public.comenzi_furnizor_linii l WHERE l.comanda_furnizor_id = v_cf.id), 0);')
    expect(p).toContain("RAISE EXCEPTION 'CF_CURS_LIPSA: comanda % e emisa in % fara curs; completati cursul pe comanda inainte de a mari reperele'")
    expect(p).toContain('v_lei_total := v_total * (CASE WHEN v_lei THEN 1 ELSE v_cf.curs_ron END);')
    expect(p).toContain('IF v_lei_total >= 2500\n')
    expect(p).toContain("AND NOT EXISTS (SELECT 1 FROM public.comenzi_furnizor_aprobari a WHERE a.comanda_furnizor_id = v_cf.id AND a.status IS DISTINCT FROM 'aprobat')) THEN")
    expect(p).toContain("RAISE EXCEPTION 'CF_PRAG_APROBARE: comanda % ajunge la % lei prin repere, peste pragul de 2500 lei, fara aprobare; retrageti comanda in draft sau trimiteti-o la aprobare'")
    expect(p).not.toMatch(/^\s*(INSERT|UPDATE|DELETE)\b/m)
    expect(MIG).toContain('CREATE FUNCTION public.fn_cfl_prag_aprobare() RETURNS trigger\nLANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$')
    expect(MIG).toContain('REVOKE ALL ON FUNCTION public.fn_cfl_prag_aprobare() FROM PUBLIC, anon, authenticated, service_role;')
    expect(MIG).not.toMatch(/GRANT EXECUTE ON FUNCTION public\.fn_cfl_prag_aprobare/)
    expect(MIG).toContain('CREATE TRIGGER trg_cfl_prag_aprobare AFTER INSERT OR UPDATE OF cantitate, pret_unitar, comanda_furnizor_id ON public.comenzi_furnizor_linii\n  FOR EACH ROW EXECUTE FUNCTION public.fn_cfl_prag_aprobare();')
    for (const t of [MIG, REV]) {
      expect(t).toContain(`c_trg_prag CONSTANT text := '${DEF_TRG_PRAG}';`)
      // tgtype 21 = ROW + INSERT + UPDATE (AFTER), exact 3 coloane in UPDATE OF
      expect(t).toMatch(/t\.tgname = 'trg_cfl_prag_aprobare' AND NOT t\.tgisinternal AND t\.tgfoid = v_prag\n\s+AND t\.tgtype = 21 AND t\.tgenabled = 'O' AND t\.tgqual IS NULL AND t\.tgnargs = 0\n\s+AND \(SELECT count\(\*\) FROM unnest\(t\.tgattr\)\) = 3/)
      expect(t).toContain("' fn_cfl_prag_aprobare=' || c_prag || ':true:v:postgres:{\"search_path=public, pg_temp\"}:postgres|EXECUTE'")
      expect(t).toContain("'fn_cfl_receptionata_protejata', 'fn_cfl_prag_aprobare')) <> 5")
    }
    expect(REV).toContain('DROP TRIGGER trg_cfl_prag_aprobare ON public.comenzi_furnizor_linii;')
    expect(REV).toContain('DROP FUNCTION public.fn_cfl_prag_aprobare();')
    // preflight-ul refuza daca obiectele exista deja
    expect(MIG).toContain("t.tgname IN ('trg_cfl_receptionata_protejata', 'trg_cfl_prag_aprobare')")
    // mesajul "ocupat" (55P03) in ecran
    expect(brut('src/achizitiiRetur.js')).toContain("if (error.code === '55P03') return")
  })
  it('ordinea revenirilor (review r5, runda 2): revenirea 325a refuza cat timp trigger-ul stocului nu e corpul din productie (20270325b aplicata peste el)', () => {
    expect(constanta(REV, 'c_aplica_azi')).toEqual([MD5_APLICA_AZI])
    expect(REV).toContain("FROM pg_proc p WHERE p.oid = to_regprocedure('public.fn_stocuri_aplica_miscare()')) IS DISTINCT FROM c_aplica_azi THEN")
    expect(REV).toMatch(/RAISE EXCEPTION '20270325a revenire: fn_stocuri_aplica_miscare nu e corpul din productie \(20270325b aplicata peste el\?\): reveniti intai 20270325b; nimic schimbat'/)
    expect(REV.indexOf('IS DISTINCT FROM c_aplica_azi')).toBeLessThan(REV.indexOf('-- 1. corpul scris de 20270320a'))
  })
  it('preflight-ul cere exact obiectele 20270320a de care depinde: predicatele / trigger-ul de identitate (corp din migrarea aplicata), definitia trigger-ului, politicile', () => {
    expect(md5(corpAccesScriere())).toBe(MD5_ACCES_SCRIERE)
    expect(md5(corpAccesModul())).toBe(MD5_ACCES_MODUL)
    expect(md5(corpIdentitate())).toBe(MD5_IDENTITATE)
    expect(constanta(MIG, 'c_acces_scriere')).toEqual([MD5_ACCES_SCRIERE])
    expect(constanta(MIG, 'c_acces_modul')).toEqual([MD5_ACCES_MODUL])
    expect(constanta(MIG, 'c_identitate')).toEqual([MD5_IDENTITATE])
    // trigger-ul de identitate: definitia din migrarea 320 (verbatim, fara "public."), ceruta exact si activa
    const mig320 = brut(F_MIG_320)
    expect(mig320).toContain(DEF_TRG_IDENTITATE.replace('ON comenzi_furnizor', 'ON public.comenzi_furnizor').replace('EXECUTE FUNCTION fn_acces', 'EXECUTE FUNCTION public.fn_acces').replace(' FOR EACH ROW', '\n  FOR EACH ROW'))
    expect(MIG).toContain(`c_trg_identitate CONSTANT text := '${DEF_TRG_IDENTITATE.replace(/'/g, "''")}';`)
    expect(MIG).toContain("regexp_replace(pg_get_triggerdef(t.oid), 'public\\.', '', 'g') || CASE WHEN t.tgenabled = 'O' THEN '' ELSE ':' || t.tgenabled::text END")
    // politicile comenzii dupa 320: cf_select (ramasa) + cf_creare / cf_modificare / cf_stergere pe predicate, toate patru cerute textual
    expect(mig320).toContain('CREATE POLICY cf_creare ON public.comenzi_furnizor FOR INSERT TO authenticated WITH CHECK (public.fn_acces_achizitii_scriere());')
    expect(mig320).toContain('CREATE POLICY cf_modificare ON public.comenzi_furnizor FOR UPDATE TO authenticated USING (public.fn_acces_achizitii_modul()) WITH CHECK (public.fn_acces_achizitii_modul());')
    expect(mig320).toContain('CREATE POLICY cf_stergere ON public.comenzi_furnizor FOR DELETE TO authenticated USING (public.fn_acces_achizitii_scriere());')
    expect(brut(F_SCHELET_320)).toContain('CREATE POLICY cf_select ON public.comenzi_furnizor FOR SELECT TO authenticated USING (true);')
    expect(MIG).toContain("c_politici CONSTANT text := 'cf_creare:a:true:authenticated:-:fn_acces_achizitii_scriere() cf_modificare:w:true:authenticated:fn_acces_achizitii_modul():fn_acces_achizitii_modul()'\n                           || ' cf_select:r:true:authenticated:true:- cf_stergere:d:true:authenticated:fn_acces_achizitii_scriere():-';")
    // fn_transfer_executa_intern: forma (semnatura, DEFINER, proprietar, drepturi doar postgres, search_path, plpgsql); corpul nu e in niciun export citit
    const pre = MIG.slice(MIG.indexOf('DO $pre$'), MIG.indexOf('END $pre$;'))
    expect(pre).toContain("p.oid = to_regprocedure('public.fn_transfer_executa_intern(text, bigint, text, bigint, text, jsonb)')")
    expect(pre).toContain("pg_get_function_arguments(p.oid) = 'p_de_la_tip text, p_de_la_id bigint, p_la_tip text, p_la_id bigint, p_obs text, p_linii jsonb'")
    expect(pre).toMatch(/fn_transfer_executa_intern\(text, bigint, text, bigint, text, jsonb\)'\)\n\s+AND p\.prosecdef AND pg_get_userbyid\(p\.proowner\) = 'postgres'/)
  })
  it('revenirea pune corpul de azi al intrarii in stoc VERBATIM si scoate exact obiectele livrate', () => {
    expect(corpDin(F_REV, ANTET_STOC_OR)).toBe(corpStocAzi())
    expect(REV).toContain('DROP TRIGGER trg_cf_curs_valuta ON public.comenzi_furnizor;')
    expect(REV).toContain('DROP FUNCTION public.fn_cf_curs_valuta();')
    expect(REV).toContain('DROP FUNCTION public.fn_cf_curs_regula_intern(text, public.comenzi_furnizor, public.comenzi_furnizor, uuid, boolean);')
    expect(REV).toContain('DROP FUNCTION public.fn_cf_curs_dovada_intern(public.comenzi_furnizor);')
    expect(REV).toContain('ALTER TABLE public.comenzi_furnizor DROP COLUMN curs_ron;')
    expect(REV).toContain('ALTER TABLE public.comenzi_furnizor DROP COLUMN curs_inghetat_la;')
    // revenirea refuza cat timp exista cursuri scrise (datele nu se arunca tacit); marcajul derivat nu o opreste
    expect(REV).toContain('SELECT count(*) INTO v_n FROM public.comenzi_furnizor c WHERE c.curs_ron IS NOT NULL;')
    expect(REV).not.toMatch(/curs_inghetat_la IS NOT NULL/)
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
  it('nou: RON / LEI -> pretul; curs lipsa -> CF_CURS_LIPSA INAINTE de ramurile 0 / NULL (jak r1); apoi NULL -> NULL, 0 -> 0, altfel round(pret x curs, 4) o singura data + marcaj', () => {
    expect(nou).toContain("'comanda_furnizor_linie', p_linie_id, v_uid, v_pret_lei)")
    expect(nou).not.toContain('v_uid, v_l.pret_unitar)')
    const ramura = nou.slice(nou.indexOf("IF upper(btrim(coalesce(v_cf.moneda, ''))) IN ('RON', 'LEI') THEN"), nou.indexOf("SET LOCAL app.cf_cantitati = '1';"))
    expect(ramura).toMatch(/^IF upper\(btrim\(coalesce\(v_cf\.moneda, ''\)\)\) IN \('RON', 'LEI'\) THEN\n\s*v_pret_lei := v_l\.pret_unitar;\n\s*ELSIF v_cf\.curs_ron IS NULL THEN\n\s*RAISE EXCEPTION 'CF_CURS_LIPSA:[^\n]*\n[^\n]*\n\s*ELSIF v_l\.pret_unitar IS NULL THEN\n\s*v_pret_lei := NULL;\n\s*ELSIF v_l\.pret_unitar = 0 THEN\n\s*v_pret_lei := 0;\n\s*ELSE\n/)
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
  it('regula cursului: dreptul (doar din ecran) -> CF_DREPT; lei cu curs -> CF_CURS_INUTIL; dupa dovada (marcaj permanent / randul vechi / randul nou) -> CF_CURS_INGHETAT; emitere fara curs -> CF_CURS_LIPSA, mostenirea doar cu aceeasi moneda', () => {
    const r = corpRegula()
    expect(r).toContain("IF p_client AND v_curs_schimbat AND NOT coalesce(public.fn_cf_drept_achizitii_intern(p_uid), false) THEN")
    expect(r).toContain("RETURN 'CF_DREPT:")
    expect(r).toContain("IF v_lei AND p_new.curs_ron IS NOT NULL THEN")
    expect(r).toContain("RETURN 'CF_CURS_INUTIL:")
    // jak r1 P1: inghetarea permanenta = marcajul de pe rand SAU dovada pe randul vechi SAU pe cel nou; marcajul nu se scrie de mana
    expect(r).toContain('v_dovada := p_old.curs_inghetat_la IS NOT NULL OR public.fn_cf_curs_dovada_intern(p_old) OR public.fn_cf_curs_dovada_intern(p_new);')
    expect(r).toContain('IF coalesce(v_dovada, true) THEN')
    expect(r).toContain("RETURN 'CF_CURS_INGHETAT:")
    // (CASE ... END) in paranteze: plpgsql citeste conditia IF pana la primul THEN neparantezat
    expect(r).toContain('IF (CASE WHEN v_update THEN p_new.curs_inghetat_la IS DISTINCT FROM p_old.curs_inghetat_la ELSE p_new.curs_inghetat_la IS NOT NULL END) THEN')
    expect(r).toContain("IF v_emisa AND NOT v_lei AND p_new.curs_ron IS NULL AND NOT v_mostenire THEN")
    // jak r1 P2: mostenirea doar cu aceeasi moneda
    expect(r).toContain("v_mostenire := v_update AND NOT v_moneda_schimbata AND p_old.status IN ('emisa', 'in_tranzit', 'ajunsa', 'receptionata', 'in_stoc')")
    expect(r).toContain("AND upper(btrim(coalesce(p_old.moneda, ''))) NOT IN ('RON', 'LEI') AND p_old.curs_ron IS NULL;")
    // review r5 (P1.1): pragul de aprobare pe server - la emitere si la schimbarea cursului / monedei pe o comanda emisa, pe liniile din baza x
    // cursul randului NOU, inclusiv la 2500, doar fara aprobare completa; scutite comenzile telefonice; nu la INSERT (liniile nu exista inca);
    // (runda 2) pe comanda emisa doar CRESTEREA valorii in lei fata de cursul / moneda veche; la emitere orice valoare la / peste prag
    expect(r).toContain("v_emitere := v_update AND p_old.status NOT IN ('emisa', 'in_tranzit', 'ajunsa', 'receptionata', 'in_stoc');")
    // runda 3: trecerea telefonica -> formala pe o comanda emisa se judeca ca o emitere (altfel pragul se ocolea: telefonica, linii marite, formala la loc)
    expect(r).toContain('v_formalizare := v_update AND coalesce(p_old.fara_formular, false) AND NOT coalesce(p_new.fara_formular, false);')
    expect(r).toContain("IF v_update AND v_emisa AND NOT coalesce(p_new.fara_formular, false)\n     AND (v_emitere OR v_formalizare OR v_moneda_schimbata OR (p_old.curs_ron IS NOT NULL AND v_curs_schimbat)) THEN")
    expect(r).toContain('v_suma := (SELECT sum(coalesce(l.cantitate, 0) * coalesce(l.pret_unitar, 0)) FROM public.comenzi_furnizor_linii l WHERE l.comanda_furnizor_id = p_new.id);')
    expect(r).toContain('v_lei_total := v_suma * (CASE WHEN v_lei THEN 1 ELSE p_new.curs_ron END);')
    expect(r).toContain("v_lei_vechi := CASE WHEN v_emitere OR v_formalizare THEN NULL\n                        ELSE v_suma * (CASE WHEN upper(btrim(coalesce(p_old.moneda, ''))) IN ('RON', 'LEI') THEN 1 ELSE p_old.curs_ron END) END;")
    expect(r).toContain('IF v_lei_total >= 2500 AND (v_lei_vechi IS NULL OR v_lei_total > v_lei_vechi)\n')
    expect(r).toContain("AND NOT EXISTS (SELECT 1 FROM public.comenzi_furnizor_aprobari a WHERE a.comanda_furnizor_id = p_new.id AND a.status IS DISTINCT FROM 'aprobat')) THEN")
    expect(r).toContain("RETURN 'CF_PRAG_APROBARE: comanda '")
    expect(r.indexOf("RETURN 'CF_CURS_LIPSA:")).toBeLessThan(r.indexOf("RETURN 'CF_PRAG_APROBARE:"))
    // pragul din ecran (achizitiiCurs.js) = acelasi numar
    expect(brut('src/achizitiiCurs.js')).toContain('export const PRAG_APROBARE_LEI = 2500')
    // preflight-ul cere coloanele citite de regula noua
    expect(MIG).toContain("('comenzi_furnizor', 'fara_formular'),\n             ('comenzi_furnizor_aprobari', 'comanda_furnizor_id'), ('comenzi_furnizor_aprobari', 'status'),")
    expect(MIG).toContain('comenzi_furnizor_aprobari.comanda_furnizor_id:bigint!,comenzi_furnizor_aprobari.status:text!,')
    // dovada: campurile comenzii, statusul, liniile / jurnalul (20270110a); fail-closed fara id / status
    const d = corpDovada()
    expect(d).toContain('IF p_cf.id IS NULL OR p_cf.status IS NULL THEN\n    RETURN true;')
    expect(d).toContain("IF p_cf.receptie_mp_la IS NOT NULL OR p_cf.receptie_achizitii_la IS NOT NULL OR p_cf.status IN ('receptionata', 'in_stoc') THEN")
    expect(d).toContain('RETURN EXISTS (SELECT 1 FROM public.comenzi_furnizor_linii l WHERE l.comanda_furnizor_id = p_cf.id AND public.fn_cf_dovada_receptie_intern(l, p_cf));')
    // trigger INVOKER: identitatea din auth.uid(), serverul recunoscut din current_user, lista exacta (ca in 20270320a); marcajul pus dupa regula
    const t = corpTrigger()
    expect(t).toContain("v_client boolean := current_user NOT IN ('service_role', 'postgres');")
    expect(t).toContain('v_uid uuid := auth.uid();')
    expect(t).toMatch(/IF v_client AND v_uid IS NULL THEN\s*\n\s*RAISE EXCEPTION 'CF_DREPT: operatie nepermisa' USING ERRCODE = '42501';/)
    // jak r2 P1: marcajul si din dovada randului VECHI (comanda receptionata inaintea migrarii, prima scriere ii intoarce statusul)
    expect(t).toContain("IF NEW.curs_inghetat_la IS NULL AND (public.fn_cf_curs_dovada_intern(NEW) OR (TG_OP = 'UPDATE' AND public.fn_cf_curs_dovada_intern(OLD))) THEN\n    NEW.curs_inghetat_la := now();\n  END IF;")
    expect(t.indexOf('v_err := public.fn_cf_curs_regula_intern(TG_OP, OLD, NEW, v_uid, v_client);')).toBeLessThan(t.indexOf('NEW.curs_inghetat_la := now();'))
    // trigger-ul pe TOATE coloanele (dovada vine si din campurile de receptie); drepturile: dovada + regula pentru clienti, functia trigger doar postgres
    expect(MIG).toContain('CREATE TRIGGER trg_cf_curs_valuta BEFORE INSERT OR UPDATE ON public.comenzi_furnizor\n  FOR EACH ROW EXECUTE FUNCTION public.fn_cf_curs_valuta();')
    expect(MIG).toContain(`c_trg_curs CONSTANT text := '${DEF_TRG_CURS}';`)
    expect(MIG).toContain('REVOKE ALL ON FUNCTION public.fn_cf_curs_dovada_intern(public.comenzi_furnizor),\n  public.fn_cf_curs_regula_intern(text, public.comenzi_furnizor, public.comenzi_furnizor, uuid, boolean), public.fn_cf_curs_valuta()\n  FROM PUBLIC, anon, authenticated, service_role;')
    expect(MIG).toContain('GRANT EXECUTE ON FUNCTION public.fn_cf_curs_dovada_intern(public.comenzi_furnizor),\n  public.fn_cf_curs_regula_intern(text, public.comenzi_furnizor, public.comenzi_furnizor, uuid, boolean) TO authenticated, service_role;')
    expect(MIG).not.toMatch(/GRANT EXECUTE ON FUNCTION public\.fn_cf_curs_valuta/)
    expect(MIG).toContain('CHECK (curs_ron IS NULL OR (curs_ron > 0 AND curs_ron < 1000 AND curs_ron = round(curs_ron, 4)))')
    expect(MIG).toContain('ALTER TABLE public.comenzi_furnizor ADD COLUMN curs_inghetat_la timestamptz;')
  })
  it('preflight / postconditii / revenire: corp exact (md5), DEFINER, atribute si drepturi exacte pe fn_cf_intra_stoc; dependenta de 20270320a aplicata', () => {
    const ATR = "concat_ws('|', pg_get_function_arguments(p.oid), pg_get_function_result(p.oid), p.proisstrict, p.proparallel, p.proleakproof, p.procost, p.prorows)"
    for (const t of [MIG, REV]) {
      expect(t.match(/c_atr_stoc CONSTANT text := 'p_cheie uuid, p_linie_id bigint, p_cantitate numeric, p_transfer_proiect boolean DEFAULT false\|jsonb\|f\|u\|f\|100\|0';/g)).toHaveLength(2)
      expect(t.split(`${ATR} = c_atr_stoc)`).length).toBeGreaterThanOrEqual(3)
      expect(t.match(/c_acl_stoc CONSTANT text\[\] := ARRAY\['authenticated\|postgres\|EXECUTE\|false', 'postgres\|postgres\|EXECUTE\|false'\];/g)).toHaveLength(2)
      expect(t.match(/IS DISTINCT FROM c_acl_stoc/g)).toHaveLength(2)
      // DEFINER doar fn_cf_intra_stoc (in MIG si REV) + protectia liniilor si pragul liniilor (doar in MIG, r3 / r5)
      expect(t.match(/^LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS \$f\$$/gm)).toHaveLength(t === MIG ? 3 : 1)
    }
    const pre = MIG.slice(MIG.indexOf('DO $pre$'), MIG.indexOf('END $pre$;'))
    expect(pre).toContain("md5(replace(p.prosrc, chr(13), '')) = c_stoc_azi")
    expect(pre).toMatch(/necesita 20270320a aplicata \(fn_acces_achizitii_\*/)
    expect(pre).toMatch(/necesita 20270320a aplicata \(trigger-ul trg_acces_identitate si politicile comenzii, exact, cu RLS activ\)/)
    // jak r2 P2: politicile exacte nu inseamna nimic cu RLS dezactivat
    expect(pre).toContain('OR (SELECT c.relrowsecurity FROM pg_class c WHERE c.oid = v_cf) IS DISTINCT FROM true')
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
    // C: comanda veche in valuta fara curs: refuz la intrare, moneda neschimbabila fara curs, completare (+ marcaj), inghetare, intrare la pretul convertit
    expect(CLONA).toContain("numar_comanda NOT LIKE 'PROBA325_%'")
    expect(CLONA).toMatch(/PROBA C1: intrarea in stoc fara curs a trecut/)
    expect(CLONA).toMatch(/PROBA C1b: schimbarea monedei % -> % fara curs a trecut/)
    expect(CLONA).toMatch(/PROBA C1c: comanda veche % cu statusul intors si campurile de receptie golite, marcajul inghetarii lipseste/)
    expect(CLONA).toContain("RAISE EXCEPTION USING ERRCODE = 'P0325', MESSAGE = 'C1c: anulez scrierea de proba';")
    // r3: C1c doar cand dovada sta exclusiv in antet (fara marcaj, fara dovada pe linii); altfel NEACOPERIT C1c declarat
    expect(CLONA).toContain('IF v_c.dovada_doar_antet THEN')
    expect(CLONA).toMatch(/NEACOPERIT C1c: comanda veche % are marcaj sau dovada pe linii/)
    expect(CLONA).toMatch(/PROBA C2: comanda % are dovada de receptie, dar marcajul inghetarii lipseste/)
    // A: inghetarea permanenta (A5, cu NEACOPERIT declarat daca statusul nu se poate intoarce pe clona) si marcajul care nu se sterge de mana (A6)
    expect(CLONA).toMatch(/PROBA A5: schimbarea cursului dupa intoarcerea statusului la emisa a trecut/)
    expect(CLONA).toMatch(/PROBA A6: stergerea marcajului inghetarii a trecut/)
    expect(CLONA).toContain("v_a5 := 'A5 NEACOPERIT (statusul nu se poate intoarce pe clona: ' || left(SQLERRM, 80) || ');';")
    // r5 (P1.1): A7 pragul de aprobare pe server (curs 5.01 pe 500 EUR la 4.99; RON exact 2500 la emitere; cu aprobarea completa trece)
    expect(CLONA).toMatch(/PROBA A7: schimbarea cursului peste pragul de aprobare \(5\.01 x 500 EUR = 2505 lei\) a trecut/)
    expect(CLONA).toMatch(/PROBA A7b: emiterea la exact 2500 lei fara aprobare a trecut/)
    expect(CLONA).toMatch(/PROBA A7b: emiterea cu aprobarea completa a fost refuzata/)
    // aprobarea pe calea ecranului (politica cfa_creare din 20270320a cere "in_asteptare" la creare; decizia e UPDATE-ul aprobatorului)
    expect(CLONA).toContain("INSERT INTO public.comenzi_furnizor_aprobari (comanda_furnizor_id, profile_id, status) VALUES (v_id, current_setting('proba.owner')::uuid, 'in_asteptare');")
    expect(CLONA).toContain("UPDATE public.comenzi_furnizor_aprobari SET status = 'aprobat', decis_la = now() WHERE comanda_furnizor_id = v_id AND profile_id = current_setting('proba.owner')::uuid;")
    // r5 runda 2: A8 pragul pe liniile comenzii emise (pret marit = refuz si pretul ramane; cantitate scazuta trece; reper nou peste / sub prag)
    expect(CLONA).toMatch(/PROBA A8: marirea pretului reperului peste prag \(1\.01 x 500 EUR la 4\.98 = 2514\.9 lei\) a trecut/)
    expect(CLONA).toMatch(/PROBA A8: pretul reperului s-a schimbat desi serverul a refuzat/)
    expect(CLONA).toMatch(/PROBA A8: scaderea cantitatii reperului \(400\) a fost refuzata/)
    expect(CLONA).toMatch(/PROBA A8: reperul nou peste prag \(400 x 1 \+ 100 x 1\.1 = 510 EUR la 4\.98 = 2539\.8 lei\) a trecut/)
    expect(CLONA).toMatch(/PROBA A8: reperul nou sub prag \(401 EUR = 1996\.98 lei\) a fost refuzat/)
    // runda 3: A9 comutarea telefonica -> repere marite -> formala la loc = refuz; comanda ramane telefonica; sub prag trece
    expect(CLONA).toMatch(/PROBA A9: intoarcerea din telefonica in formala peste prag \(601\.5 EUR la 4\.98 = 2995\.47 lei\) a trecut/)
    expect(CLONA).toMatch(/PROBA A9: comanda a devenit formala desi serverul a refuzat/)
    expect(CLONA).toMatch(/PROBA A9: intoarcerea in formala sub prag \(401 EUR\) a fost refuzata/)
    // r5 (P2): C alege doar linii CU dovada de receptie (altfel C1 ar primi CF_FARA_RECEPTIE, nu CF_CURS_LIPSA)
    expect(CLONA).toContain("AND coalesce(l.cantitate_primita, l.cantitate) - l.cantitate_intrata_stoc >= 0.001\n     AND public.fn_cf_dovada_receptie_intern(l, c)\n")
    expect(faraComentarii(PREV)).not.toMatch(/\b(INSERT|UPDATE|DELETE|TRUNCATE|ALTER|CREATE|DROP|GRANT|REVOKE|COPY)\b/i)
    expect(PREV).toMatch(/BEGIN (TRANSACTION )?READ ONLY|SET TRANSACTION READ ONLY|default_transaction_read_only/i)
    // detaliul = doar pretul efectiv gresit (nu NULL, nu 0, nu convertit cu curs); sumarul numara separat
    expect(PREV).toContain("AND m.pret_unitar IS NOT NULL AND m.pret_unitar <> 0 AND coalesce(m.motiv, '') NOT LIKE '% x curs %'\n ORDER BY m.comanda_id, m.id;")
    expect(PREV).toContain('FILTER (WHERE m.pret_unitar = 0) AS cu_pret_zero')
    expect(PREV).toContain('FILTER (WHERE m.pret_unitar IS NULL) AS fara_pret')
  })
  it('proba de concurenta pe clona (review r5, runda 2): doua sesiuni psql reale, lock-ul comenzii la cresterea reperelor (NOWAIT) si fata de curs; ASCII, codul de iesire al psql pastrat', () => {
    const t = brut('supabase/tests/20270325a_achizitii_curs_valuta_concurenta.sh')
    expect(t.includes(CR)).toBe(false)
    expect(/^[\x09\x0a\x20-\x7e]*$/.test(t)).toBe(true)
    expect(t).toMatch(/^set -euo pipefail$/m)
    expect(t).toContain('[ "${PROBA_325_CLONA_SCRIE:-}" = da ] ||')
    expect(t).toContain("coproc H { \"${PSQL[@]}\" -v ON_ERROR_STOP=0 -f - 2>&1 1>\"$TMP/h.out\"; }")
    // C1 / C3: a doua operatie e oprita IMEDIAT (NOWAIT: "could not obtain lock"), C2 asteapta (lock_timeout), C4 regula dupa commit
    expect(t).toContain('[ "$(cod "$S")" = 55P03 ] || esec "C1: a doua crestere (impreuna 2.988 lei) trebuia oprita de lock-ul comenzii (55P03), a dat $S"')
    expect(t).toContain('case "$(msg "$S")" in *"could not obtain lock"*) ;; *) esec "C1: refuzul trebuia sa fie imediat (NOWAIT, \'could not obtain lock\'), a fost: $(msg "$S")" ;; esac')
    expect(t).toContain('case "$(msg "$S")" in *"lock timeout"*) ;; *) esec "C2: asteptarea trebuia sa se termine prin lock_timeout, a fost: $(msg "$S")" ;; esac')
    expect(t).toContain('[ "$(cod "$S")" = P0001 ] || esec "C4: a doua crestere dupa prima comisa trebuia refuzata de regula (P0001), a dat $S"')
    expect(t).toContain('case "$(msg "$S")" in "CF_PRAG_APROBARE: "*"ajunge la 2988 lei prin repere"*) ;; *)')
    // nimic ramas scris; datele de proba sterse in trap; fara "|| true" pe rezultatele psql de proba (doar pe inchiderea sesiunii tinute)
    expect(t).toContain('[ "$INAINTE" = "$DUPA" ] || esec')
    expect(t).toContain('trap curata EXIT INT TERM')
    // (runda 3) stergerea datelor de proba e VERIFICATA inaintea marcajului de succes (ramane ceva = cod 1); trap-ul ramane pentru iesirile premature
    expect(t).toContain('[ "$n" = 0 ] || esec "datele de proba NU s-au sters (ramase: $n)')
    // (runda 3, P2) stergerea si numaratoarea = instructiuni separate (o numaratoare in aceeasi instructiune cu DELETE-urile din CTE-uri vede snapshotul dinaintea stergerii)
    expect(t).not.toMatch(/WITH \w+ AS \(DELETE/)
    expect(t).toContain('|| esec "stergerea datelor de proba a esuat - de curatat manual comanda $CF ($NR)"')
    expect(t.indexOf('|| esec "stergerea datelor de proba a esuat')).toBeLessThan(t.indexOf('n=$("${PSQL[@]}" -At -c "SELECT (SELECT count(*) FROM public.comenzi_furnizor WHERE id = $CF'))
    expect(t.indexOf('\nsterge_proba\n')).toBeGreaterThan(t.indexOf('[ "$INAINTE" = "$DUPA" ] || esec'))
    expect(t.indexOf('\nsterge_proba\n')).toBeLessThan(t.indexOf('echo "PROBA_CONCURENTA_GATA"'))
    for (const l of t.split('\n').filter(l => /\|\| true/.test(l))) expect(l).toMatch(/wait "\$HPID"|printf 'ROLLBACK;/)
    expect(t.trimEnd().endsWith('echo "PROBA_CONCURENTA_GATA"')).toBe(true)
    // proba locala declara limita si trimite aici
    const pgl = brut(F_PGLITE)
    expect(pgl).toContain("if (nume === 'liniile: fara lock pe comanda') { ok(prins === null,")
    expect(pgl).toContain('supabase/tests/20270325a_achizitii_curs_valuta_concurenta.sh')
  })
  it('.gitattributes tine migrarea, revenirea, fixturile, testele si logica de ecran pe LF', () => {
    const ga = brut('.gitattributes')
    for (const p of [F_MIG, F_REV, 'supabase/tests/20270325a_*', 'supabase/tests/fixtures/20270325a_*', 'scripts/achizitii/20270325a_corpuri.mjs', F_PGLITE, 'src/achizitiiCurs.js', 'src/achizitiiCurs.test.js']) {
      expect(ga).toContain(`${p} text eol=lf`)
    }
  })
})
