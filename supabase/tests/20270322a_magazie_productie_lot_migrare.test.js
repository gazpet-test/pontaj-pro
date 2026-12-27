// 20270322a (Magazie / Productie: finalizarea lotului intr-o singura tranzactie): verificari statice ale livrarii.
// (1) Forma fisierelor pentru runner: fara CR / BOM, fara BEGIN / COMMIT, garda cu marcajul exact (start + final), SET LOCAL search_path, versiunile.
// (2) Ritualul portilor Izometrie (RPC-ul numeste magazie_bucati): PRE verde inaintea primei schimbari, cele 5 stampile calculate, POST verde —
//     in migrare SI in revenire; fara declaratia „neatins”.
// (3) RPC-ul: SECURITY INVOKER, search_path fixat in antet, identitatea din auth.uid() (nu din parametri), lock-urile in ordinea
//     lot FOR UPDATE → produs FOR SHARE → lacat consultativ pe prefix → scrieri; corpul fara EXECUTE / set_config / search_path / fn_izo_
//     (inchiderea citirilor din fn_izo_porti_lipsa ar deveni rosie); fara GRANT catre anon / PUBLIC.
// (4) Lantul md5: revenirea cere exact corpurile RPC-ului si ale garzii din migrare (md5 pe prosrc fara CR); ordinea lock-urilor pe tabele = aceeasi.
// (5) Ecranul: finalizarea doar prin RPC (nicio scriere directa in magazie_bucati / productie_serii / productie_stoc_miscari din LotModal),
//     registrul intentiei scris si recitit inainte de rpc(), reincercarea cu ACELASI continut (L04), butonul de lamurire si pe lot finalizat,
//     mesajul „migrarea lipseste” fara cale veche, caseta loturilor incomplete citita pe chei (L23).
// (6) r2 (Jakarinos): garda componentelor (trigger BEFORE INVOKER, lotul FOR SHARE, LOT_INCHIS), cheia legata de continut (finalizare_cost,
//     CHEIE_ALT_CONTINUT), seria peste 9999 nu se taie, revenirea cu dovada (NOTICE pe lot) si verificari exacte (definitii, trigger, drepturi).
// (7) r3 (Jakarinos): trimiterea sub lacatul intre file (Web Locks) cu registru recitit sub lacat si stergere doar cu cheia proprie
//     (src/productieLot.js, finalizeazaCuIntentie), costul normalizat la intrare (COST_PRECIZIE) + „deja” comparat exact, garda ia loturile
//     in ordine crescatoare, preflight TRUNCATE pe componente, proba C4 (deadlock detectat) in scriptul de concurenta.
// (8) r5: baza reala are deja indexul unic pe serie (productie_serii_serie_key): migrarea il pastreaza (nu il redenumeste / dubleaza / sterge),
//     creeaza al ei doar daca lipseste, scrie decizia in comentariul coloanei finalizare_cheie; revenirea o citeste de acolo si nu atinge indexul
//     pastrat; scheletul PGlite = schema reala; proba de clona isi pune singura tipul 16 (tranzactie anulata), cea de concurenta il pune si il sterge.
// (9) r6 (auditul de noapte, P1-1): costul confirmat = suma rotunjita la bani PE ZECIMALE (rotunjesteLei, acelasi numar in lista / confirmare /
//     RPC; 1,3 x 10,45 → 13,58 peste tot, nu 13,59), serverul refuza COST_SCHIMBAT doar de la un ban in sus (>= 0.01); P2: salvarea cantitatii
//     doar pe lot in_lucru (0 randuri = mesaj), SecurityError la localStorage prins in registru + busy eliberat la orice exceptie.
// Comportamentul pe BD: supabase/tests/pglite/20270322a_magazie_productie_lot_local.mjs (PGlite, cu mutanti); concurenta pe doua sesiuni:
// supabase/tests/20270322a_magazie_productie_lot_concurenta.sh (clona).
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'

const brut = p => readFileSync(new URL('../../' + p, import.meta.url), 'utf8')
const NUME = '20270322a_magazie_productie_lot_finalizare'
const MIG = brut(`supabase/migrations/${NUME}.sql`)
const REV = brut(`supabase/revenire/${NUME}_ROLLBACK.sql`)
const ECRAN = brut('src/MagazieProductie.jsx').replace(/\r/g, '')
const NL = String.fromCharCode(10), CR = String.fromCharCode(13)
const faraComentarii = t => t.split(NL).filter(l => !/^\s*--/.test(l)).join(NL)
const CORP = MIG.slice(MIG.indexOf('AS $fn$') + 'AS $fn$'.length, MIG.indexOf('$fn$;'))
const CORP_TG = MIG.slice(MIG.indexOf('AS $tg$') + 'AS $tg$'.length, MIG.indexOf('$tg$;'))
const CONC = brut('supabase/tests/20270322a_magazie_productie_lot_concurenta.sh')
const CLONA = brut('supabase/tests/20270322a_magazie_productie_lot_clona.sql')
const SCHELET = brut('supabase/tests/20270322a_magazie_productie_lot_schelet.sql')
const LIB = brut('src/productieLot.js').replace(/\r/g, '')
// predicatul „index unic EXACT pe (serie)” (o coloana, fara expresie, nepartial, valid, btree text_ops, colationarea coloanei, nedeferabil)
const PREDICAT_SERIE = 'AND i.indpred IS NULL AND i.indexprs IS NULL AND i.indisvalid AND i.indisready AND i.indislive\n     AND am.amname = \'btree\'\n'
  + "     AND i.indclass[0] = (SELECT oc.oid FROM pg_opclass oc WHERE oc.opcname = 'text_ops' AND oc.opcmethod = am.oid)"
const STAMPILE = ['fn_izo_porti_definitii', 'fn_izo_porti_e3_definitii', 'fn_izo_porti_e3b_definitii', 'fn_izo_porti_e4_definitii', 'fn_izo_porti_e4b_definitii']

describe('20270322a: forma pentru runner', () => {
  for (const [nume, t, marcaj, versiune] of [['migrare', MIG, `${NUME}:`, '20270322100000'], ['revenire', REV, `${NUME}_ROLLBACK:`, '20270322100001']]) {
    it(`${nume}: fara CR / BOM, fara BEGIN / COMMIT, garda cu marcajul exact (start + final), versiunea, search_path`, () => {
      expect(t.includes(CR)).toBe(false)
      expect(t.charCodeAt(0)).not.toBe(0xfeff)
      expect(faraComentarii(t)).not.toMatch(/^\s*(BEGIN|COMMIT|ROLLBACK)\s*;/im)
      expect(t).toContain(`current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '${marcaj}' || txid_current()`)
      expect(t.split(`'${marcaj}' || txid_current()`).length).toBe(3)
      expect(t.split(NL)[0]).toContain(versiune)
      expect(t).toContain('SET LOCAL search_path = public, pg_temp;')
      expect(t).toContain("PERFORM set_config('lock_timeout', '2000ms', true);")
    })
  }
  it('fisierele probei: fara CR; scriptul de clona si cel de concurenta doar ASCII', () => {
    for (const p of ['supabase/tests/pglite/20270322a_magazie_productie_lot_local.mjs', 'supabase/tests/20270322a_magazie_productie_lot_clona.sql', 'supabase/tests/20270322a_magazie_productie_lot_schelet.sql',
      'supabase/tests/20270322a_magazie_productie_lot_concurenta.sh']) {
      expect(brut(p).includes(CR), p).toBe(false)
    }
    expect(brut('supabase/tests/20270322a_magazie_productie_lot_clona.sql')).toMatch(/^[\x00-\x7f]*$/)
    expect(CONC).toMatch(/^[\x00-\x7f]*$/)
  })
})

describe('20270322a: ritualul portilor Izometrie (migrare + revenire)', () => {
  for (const [nume, t, prefix] of [['migrare', MIG, '20270322a'], ['revenire', REV, '20270322a revenire']]) {
    it(`${nume}: PRE verde inaintea primei schimbari, 5 stampile calculate, POST verde; fara „neatins”`, () => {
      expect(t).not.toMatch(/^-- IZO_PORTI: neatins/m)
      const pre = t.indexOf(`RAISE EXCEPTION '${prefix}: portile Izometrie nu sunt verzi inainte: %', public.fn_izo_porti_lipsa();`)
      const post = t.indexOf(`RAISE EXCEPTION '${prefix} post: portile Izometrie nu sunt verzi dupa: %', public.fn_izo_porti_lipsa();`)
      expect(pre).toBeGreaterThan(0); expect(post).toBeGreaterThan(pre)
      const primaSchimbare = nume === 'migrare' ? t.indexOf('ALTER TABLE public.productie_loturi ADD COLUMN finalizare_cheie uuid;') : t.indexOf('DROP VIEW public.v_productie_loturi_incomplete;')
      expect(primaSchimbare).toBeGreaterThan(pre)
      for (const f of STAMPILE) {
        const s = t.indexOf(`EXECUTE format('COMMENT ON FUNCTION public.${f}() IS %L', '${f.replace('fn_izo_', '').replace('_definitii', '')}=' || public.${f}());`)
        expect(s, f).toBeGreaterThan(primaSchimbare); expect(s).toBeLessThan(post)
      }
      expect(t.split("IS DISTINCT FROM '{}'::text[] THEN").length).toBe(3) // PRE + POST
    })
  }
})

describe('20270322a: RPC-ul fn_productie_lot_finalizeaza', () => {
  it('SECURITY INVOKER, volatile, search_path fixat in antet, RETURNS jsonb, 4 parametri', () => {
    expect(MIG).toContain('CREATE FUNCTION public.fn_productie_lot_finalizeaza(p_cheie uuid, p_lot_id bigint, p_cantitate integer, p_cost_total numeric)\n  RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path = public, pg_temp AS $fn$')
    expect(MIG).not.toMatch(/SECURITY DEFINER SET search_path = public, pg_temp AS \$fn\$/)
  })
  it('identitatea din auth.uid() (NULL = refuz), niciodata din parametri (L02)', () => {
    expect(CORP).toContain('v_uid uuid := auth.uid();')
    expect(CORP).toContain("IF v_uid IS NULL THEN\n    RAISE EXCEPTION 'NEAUTENTIFICAT' USING ERRCODE = '42501'")
    expect(CORP).not.toMatch(/p_(uid|user|profil|created_by)/)
    expect(CORP.split('v_uid').length - 1).toBeGreaterThanOrEqual(4) // declaratie + verificare + created_by pe bucati si pe miscare
  })
  it('ordinea lock-urilor (L06): lotul FOR UPDATE → produsul FOR SHARE → lacatul consultativ pe prefix → scrieri; CAS pe lot la final', () => {
    const iLot = CORP.indexOf('FROM public.productie_loturi l WHERE l.id = p_lot_id FOR UPDATE;')
    const iProd = CORP.indexOf('FROM public.productie_produse p WHERE p.id = v_lot.produs_id FOR SHARE;')
    const iLacat = CORP.indexOf("PERFORM pg_advisory_xact_lock(hashtextextended('productie_serii:' || v_prefix, 0));")
    const iBuc = CORP.indexOf('INSERT INTO public.magazie_bucati ('), iSer = CORP.indexOf('INSERT INTO public.productie_serii ('), iMis = CORP.indexOf('INSERT INTO public.productie_stoc_miscari (')
    const iUpd = CORP.indexOf("UPDATE public.productie_loturi l SET status = 'finalizat', data_finalizare = v_azi, finalizare_cheie = p_cheie, finalizare_cost = p_cost_total")
    expect(iLot).toBeGreaterThan(0); expect(iProd).toBeGreaterThan(iLot); expect(iLacat).toBeGreaterThan(iProd)
    expect(iBuc).toBeGreaterThan(iLacat); expect(iSer).toBeGreaterThan(iBuc); expect(iMis).toBeGreaterThan(iSer); expect(iUpd).toBeGreaterThan(iMis)
    expect(CORP).toContain("WHERE l.id = p_lot_id AND l.status = 'in_lucru' AND l.cantitate = v_lot.cantitate AND l.finalizare_cheie IS NULL;")
    expect(CORP.split('INSERT INTO').length - 1).toBe(3)
    expect(CORP).not.toMatch(/\b(DELETE|TRUNCATE)\b/)
    // RPC-ul nu blocheaza randuri de componente (garda ia componenta → lot; RPC-ul ia lot → produs → lacat: fara ciclu)
    expect(faraComentarii(CORP)).not.toMatch(/productie_lot_componente[^\n]*FOR (UPDATE|SHARE)/)
  })
  it('cheia intentiei: aceeasi cheie + acelasi continut = raspunsul deja scris; alt continut = CHEIE_ALT_CONTINUT (L04); alta cheie = PT409; cheia altui lot = refuz; CAS pe cantitate si cost', () => {
    expect(CORP).toContain("IF v_lot.status = 'finalizat' THEN\n    IF v_lot.finalizare_cheie IS NOT DISTINCT FROM p_cheie THEN")
    // r3: continutul normalizat la intrare (2 zecimale, nenegativ) si comparat EXACT la „deja” (fara toleranta)
    expect(CORP).toContain('IF p_cost_total < 0 OR p_cost_total > 1000000000 OR p_cost_total <> round(p_cost_total, 2) THEN')
    expect(CORP).toContain("RAISE EXCEPTION 'COST_PRECIZIE' USING ERRCODE = '22023'")
    expect(CORP.indexOf("RAISE EXCEPTION 'COST_PRECIZIE'")).toBeLessThan(CORP.indexOf('FROM public.productie_loturi l WHERE l.id = p_lot_id FOR UPDATE;'))
    expect(CORP).toContain('IF p_cantitate::numeric <> v_lot.cantitate OR v_lot.finalizare_cost IS DISTINCT FROM p_cost_total THEN')
    expect(CORP).not.toMatch(/abs\(v_lot\.finalizare_cost/)
    expect(CORP).toContain("RAISE EXCEPTION 'CHEIE_ALT_CONTINUT' USING ERRCODE = 'PT409'")
    expect(CORP).toContain("RETURN jsonb_build_object('ok', true, 'deja', true,")
    expect(CORP).toContain("RAISE EXCEPTION 'LOT_FINALIZAT' USING ERRCODE = 'PT409'")
    expect(CORP).toContain('IF EXISTS (SELECT 1 FROM public.productie_loturi x WHERE x.finalizare_cheie = p_cheie AND x.id <> p_lot_id) THEN')
    expect(CORP).toContain('IF p_cantitate::numeric <> v_lot.cantitate THEN')
    // r6 (P1-1): refuz doar de la un ban in sus; rotunjirea ecranului (<= 0,005) trece
    expect(CORP).toContain('IF abs(v_cost - p_cost_total) >= 0.01 THEN')
    expect(CORP).not.toContain('0.005')
    expect(MIG).toContain('ALTER TABLE public.productie_loturi ADD COLUMN finalizare_cost numeric;')
    expect(MIG).toContain('CREATE UNIQUE INDEX productie_loturi_finalizare_cheie_unic ON public.productie_loturi (finalizare_cheie) WHERE finalizare_cheie IS NOT NULL;')
    expect(MIG).toContain('CREATE UNIQUE INDEX productie_serii_serie_unic ON public.productie_serii (serie);')
  })
  it('indexul unic existent pe serie (r5): pastrat daca e exact pe (serie), nepartial, valid; al migrarii doar daca lipseste; nimic sters / redenumit; decizia in marcajul coloanei', () => {
    // preflight: clasificarea (predicatul complet, cu indimmediate si colationarea coloanei), refuzul „de alt fel sau mai multe”, decizia in parametrul local tranzactiei
    expect(MIG.split(PREDICAT_SERIE).length).toBe(3)   // PRE + POST, acelasi predicat
    expect(MIG).toContain("WHERE i.indrelid = 'public.productie_serii'::regclass AND i.indisunique AND i.indimmediate\n     AND i.indnatts = 1 AND i.indnkeyatts = 1")
    expect(MIG).toContain("AND i.indcollation[0] = (SELECT a.attcollation FROM pg_attribute a WHERE a.attrelid = i.indrelid AND a.attname = 'serie' AND NOT a.attisdropped);")
    expect(MIG).toContain("RAISE EXCEPTION '20270322a: productie_serii(serie) are indexuri unice de alt fel sau mai multe (%) — se revizuieste inainte; nimic schimbat'")
    expect(MIG).toContain("PERFORM set_config('gazpet.m20270322a_serie_pastrat', CASE WHEN v_idx.nr = 1 THEN v_idx.m || ' ' || v_idx.nume ELSE '' END, true);")
    expect(MIG).not.toContain("productie_serii(serie) are deja un index unic (alt nume) — se revizuieste inainte")
    // pasul 2: crearea DOAR fara index existent; marcajul pe coloana in ambele cai; indexul pastrat nu primeste nici comentariu
    const serie = MIG.slice(MIG.indexOf('DO $serie$'), MIG.indexOf('END $serie$;'))
    expect(serie).toContain("DECLARE v_pastrat text := nullif(current_setting('gazpet.m20270322a_serie_pastrat', true), '');")
    expect(serie).toContain('  IF v_pastrat IS NULL THEN\n    CREATE UNIQUE INDEX productie_serii_serie_unic ON public.productie_serii (serie);\n    COMMENT ON INDEX public.productie_serii_serie_unic IS')
    expect(serie).toContain("v_text || ' | serie_unic=creat:productie_serii_serie_unic'")
    expect(serie).toContain("  ELSE\n    EXECUTE format('COMMENT ON COLUMN public.productie_loturi.finalizare_cheie IS %L', v_text || ' | serie_unic=pastrat:' || substr(v_pastrat, 34));\n  END IF;")
    expect(serie.split('COMMENT ON INDEX').length).toBe(2)
    // migrarea nu sterge / redenumeste / modifica niciun index sau constrangere existenta
    expect(faraComentarii(MIG)).not.toMatch(/DROP (INDEX|CONSTRAINT)|ALTER INDEX|RENAME|REINDEX/)
    // POST: exact un index unic exact pe serie; creat → definitia + comentariul + marcajul „creat”; pastrat → acelasi nume si definitie ca la PRE, al nostru lipsa, marcajul „pastrat:<nume>”
    expect(MIG).toContain("RAISE EXCEPTION '20270322a post: % indexuri unice exact pe productie_serii(serie) (asteptat exact 1)', v_idx.nr;")
    expect(MIG).toContain("OR v_marcaj IS DISTINCT FROM 'creat:productie_serii_serie_unic' THEN")
    expect(MIG).toContain("IF to_regclass('public.productie_serii_serie_unic') IS NOT NULL OR v_idx.nume IS DISTINCT FROM substr(v_pastrat, 34) OR v_idx.m IS DISTINCT FROM left(v_pastrat, 32)\n       OR v_marcaj IS DISTINCT FROM 'pastrat:' || v_idx.nume THEN")
    // revenirea: citeste marcajul, scoate indexul migrarii doar la „creat”, la „pastrat” cere indexul tot acolo si al migrarii lipsa, refuza marcaj lipsa; la final indexul pastrat neschimbat
    expect(REV).toContain("' | serie_unic=', 2);\n  v_fel := split_part(v_marcaj, ':', 1); v_nume := split_part(v_marcaj, ':', 2);")
    expect(REV).toContain("  IF v_fel = 'creat' THEN\n    IF v_nume <> 'productie_serii_serie_unic' OR to_regclass('public.productie_serii_serie_unic') IS NULL OR v_idx.nr <> 1 OR v_idx.nume <> 'productie_serii_serie_unic'")
    expect(REV).toContain("  ELSIF v_fel = 'pastrat' THEN\n    IF to_regclass('public.productie_serii_serie_unic') IS NOT NULL OR v_idx.nr <> 1 OR v_idx.nume IS DISTINCT FROM v_nume OR v_nume = '' THEN")
    expect(REV).toContain("PERFORM set_config('gazpet.r20270322a_serie_pastrat', v_idx.m || ' ' || v_idx.nume, true);")
    expect(REV).toContain("RAISE EXCEPTION '20270322a revenire: marcajul deciziei pe indexul seriei lipseste din comentariul coloanei finalizare_cheie (%); nimic schimbat'")
    expect(REV).toContain("  IF nullif(current_setting('gazpet.r20270322a_serie_pastrat', true), '') IS NULL THEN\n    DROP INDEX public.productie_serii_serie_unic;\n  ELSE\n    RAISE NOTICE")
    expect(REV).toContain("RAISE EXCEPTION '20270322a revenire post: indexul unic pastrat pe serie (\"%\") nu mai e acolo neschimbat', substr(v_pastrat, 34);")
    expect(faraComentarii(REV).match(/DROP INDEX/g).length).toBe(2)   // cheia + (conditionat) seria; nimic altceva
    expect(faraComentarii(REV)).not.toMatch(/DROP CONSTRAINT|ALTER INDEX|RENAME/)
    // scheletul PGlite = schema reala (constrangerea UNIQUE pe serie exista); probele: tipul 16 pus de proba de clona in tranzactia anulata, de cea de concurenta pus + sters
    expect(SCHELET).toContain('ALTER TABLE ONLY public.productie_serii ADD CONSTRAINT productie_serii_serie_key UNIQUE (serie);')
    expect(CLONA).toContain("INSERT INTO public.magazie_tipuri_material (id, nume, categorie) VALUES (16, 'Produs finit productie (PROBA 322)', 'altele');")
    expect(CLONA).not.toContain("RAISE EXCEPTION 'PROBA: tipul de material 16 lipseste'")
    expect(CLONA).toContain("IF v_idx1 <> v_idx0 OR to_regclass('public.productie_serii_serie_unic') IS NOT NULL OR v_marcaj <> 'pastrat:' || split_part(v_idx0, '=', 1) THEN")
    expect(CONC).toContain("INSERT INTO public.magazie_tipuri_material (id, nume, categorie) VALUES (16, 'PROBA-TIP16-322', 'altele')")
    expect(CONC).toContain("DELETE FROM public.magazie_tipuri_material t WHERE t.id = 16 AND t.nume = 'PROBA-TIP16-322' AND NOT EXISTS (SELECT 1 FROM public.magazie_bucati b WHERE b.tip_material_id = 16)")
    expect(CONC.indexOf('TIP16_PUS=1')).toBeGreaterThan(CONC.indexOf('trap curata EXIT INT TERM'))
  })
  it('seria: zerouri doar pana la 4 cifre (peste 9999 se lungeste, nu se taie)', () => {
    expect(CORP).toContain("lpad(v_nr::text, greatest(4, length(v_nr::text)), '0')")
    expect(CORP).not.toMatch(/lpad\(v_nr::text, 4, '0'\)/)
    expect(CORP).toContain("~ '^[0-9]{1,9}$'")   // sufixul numeric citit cu oricate cifre (nu doar 4)
  })
  it('garda componentelor (r2): trigger BEFORE ROW INSERT / UPDATE / DELETE, functie INVOKER, lotul FOR SHARE, LOT_INCHIS pe lot finalizat, ambele loturi la reparentare, fara drepturi pentru roluri', () => {
    expect(MIG).toContain('CREATE FUNCTION public.fn_productie_lot_componente_garda() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path = public, pg_temp AS $tg$')
    expect(CORP_TG).toContain('SELECT l.status INTO v_status FROM public.productie_loturi l WHERE l.id = v_lot_id FOR SHARE;')
    expect(CORP_TG).toContain("IF v_status = 'finalizat' THEN\n      RAISE EXCEPTION 'LOT_INCHIS' USING ERRCODE = 'PT409'")
    expect(CORP_TG).toContain("IF TG_OP <> 'DELETE' THEN v_ids := array_append(v_ids, NEW.lot_id); END IF;")
    expect(CORP_TG).toContain("IF TG_OP = 'DELETE' OR (TG_OP = 'UPDATE' AND OLD.lot_id IS DISTINCT FROM NEW.lot_id) THEN v_ids := array_append(v_ids, OLD.lot_id); END IF;")
    expect(CORP_TG).toContain("CONTINUE WHEN TG_OP = 'DELETE';")   // cascada FK: parintele deja sters
    expect(CORP_TG).toContain("SELECT coalesce(array_agg(x ORDER BY x), '{}'::bigint[]) INTO v_ids FROM unnest(v_ids) x WHERE x IS NOT NULL;")   // r3: ordinea crescatoare (L06)
    expect(CORP_TG.indexOf('array_agg(x ORDER BY x)')).toBeLessThan(CORP_TG.indexOf('FOREACH v_lot_id IN ARRAY v_ids LOOP'))
    expect(CORP_TG).not.toMatch(/magazie_bucati|FOR UPDATE|pg_advisory/)
    expect(MIG).toContain("OR v_t.prosrc !~ 'FOR SHARE' OR v_t.prosrc !~ 'array_agg\\(x ORDER BY x\\)' OR v_t.prosrc ~* 'magazie_bucati'")
    // r3: TRUNCATE ocoleste triggerele de rand → preflight-ul refuza daca rolurile de client il au
    expect(MIG).toContain("IF has_table_privilege('anon', 'public.productie_lot_componente', 'TRUNCATE')\n     OR has_table_privilege('authenticated', 'public.productie_lot_componente', 'TRUNCATE') THEN")
    expect(MIG).toContain('CREATE TRIGGER trg_productie_lot_componente_garda BEFORE INSERT OR UPDATE OR DELETE ON public.productie_lot_componente\n  FOR EACH ROW EXECUTE FUNCTION public.fn_productie_lot_componente_garda();')
    expect(MIG).toContain('REVOKE ALL ON FUNCTION public.fn_productie_lot_componente_garda() FROM PUBLIC, anon, authenticated, service_role;')
    // postconditii: forma exacta a triggerului (tgtype 31 = BEFORE ROW INSERT + DELETE + UPDATE), FOR SHARE in corp, singurul trigger pe tabel
    expect(MIG).toContain("IF NOT FOUND OR v_t.tgtype <> 31 OR v_t.tgenabled <> 'O' OR v_t.tgnargs <> 0 OR NOT v_t.fara_when OR v_t.prosecdef")
    // preflight: niciun trigger strain pe componente; lock-ul pe componente in ordinea loturi → serii → componente
    expect(MIG).toContain("IF EXISTS (SELECT 1 FROM pg_trigger t WHERE t.tgrelid = 'public.productie_lot_componente'::regclass AND NOT t.tgisinternal) THEN")
    expect(MIG).toContain('LOCK TABLE public.productie_lot_componente IN SHARE ROW EXCLUSIVE MODE;')
  })
  it('proba de concurenta pe doua sesiuni (clona): garda vs RPC in ambele sensuri, lacatul pe prefix, nimic comis; cere acordul explicit', () => {
    expect(CONC).toContain('[ "${PROBA_322_CLONA_SCRIE:-}" = da ] ||')
    expect(CONC).toContain('coproc H {')
    expect(CONC).toMatch(/UPDATE public\.productie_lot_componente SET valoare_lei = 11 WHERE lot_id = \$LOTA;[\s\S]*fn_productie_lot_finalizeaza\('\$K1', \$LOTA, 1, 10\);"\)\n\[ "\$S" = 55P03 \]/)   // C1: garda tine lotul → RPC asteapta
    expect(CONC).toMatch(/fn_productie_lot_finalizeaza\('\$K1', \$LOTA, 1, 10\);"; \[ "\$REZ" = 00000 \][\s\S]*UPDATE public\.productie_lot_componente SET valoare_lei = 12[\s\S]*\[ "\$S" = 55P03 \]/)   // C2: RPC tine lotul → componenta asteapta
    expect(CONC).toContain("l.locktype = 'advisory' AND l.granted")
    expect(CONC).toMatch(/fn_productie_lot_finalizeaza\('\$K2', \$LOTB, 1, 10\);"\)\n\[ "\$S" = 55P03 \]/)   // lacatul pe prefix: alt lot al produsului asteapta
    expect(CONC).toMatch(/\[ "\$S" = PT409 \]/)   // C3: dupa finalizare, componenta refuzata
    // C4 (r3 / r4): doua sesiuni tinute (H, H2) cu lock-uri exclusive pe loturi diferite CONFIRMATE (bariera 1), H asteapta efectiv la lock
    // (bariera 2 pe pg_stat_activity) inainte ca H2 sa reparenteze invers → exact una cade cu 40P01 (detectorul de deadlock), nimic comis
    const iA = CONC.indexOf(`UPDATE public.productie_loturi SET note = 'c4' WHERE id = $LOTA;"; [ "$REZ" = 00000 ] ||`)
    const iB = CONC.indexOf(`UPDATE public.productie_loturi SET note = 'c4' WHERE id = $LOTB;"; [ "$REZ" = 00000 ] ||`)
    const iR1 = CONC.indexOf(`trimite_ses "$HIN" 16 "UPDATE public.productie_lot_componente SET lot_id = $LOTA WHERE lot_id = $LOTB;"`)
    const iBar = CONC.indexOf("EXIT WHEN EXISTS (SELECT 1 FROM pg_stat_activity a WHERE a.pid = $PIDH AND a.wait_event_type = 'Lock');")
    const iR2 = CONC.indexOf(`trimite_ses "$H2IN" 4 "UPDATE public.productie_lot_componente SET lot_id = $LOTB WHERE lot_id = $LOTA;"`)
    expect(iA).toBeGreaterThan(0); expect(iB).toBeGreaterThan(iA); expect(iR1).toBeGreaterThan(iB); expect(iBar).toBeGreaterThan(iR1); expect(iR2).toBeGreaterThan(iBar)
    expect(CONC).toContain('  40P01/00000|00000/40P01) ;;')
    expect(CONC).toContain('opreste_h 17; opreste_h2 5')
    expect(CONC).toContain('[ "$INAINTE" = "$DUPA" ] ||')
    expect(CONC).toContain('trap curata EXIT INT TERM')
    expect(CONC).not.toMatch(/\bsleep\b/)
  })
  it('corpul e curat pentru inchiderea citirilor magazie_bucati (fn_izo_porti_lipsa r12 / r15): fara EXECUTE, set_config, search_path, fn_izo_', () => {
    expect(CORP).not.toMatch(/\bexecute\b/i)
    expect(CORP).not.toMatch(/set_config|search_path/i)
    expect(CORP).not.toMatch(/fn_izo_/i)
    // iar migrarea o verifica si pe server (POST)
    expect(MIG).toContain("IF v_p.prosrc ~* '\\mexecute\\M' OR v_p.prosrc ~* '(set_config|search_path)' OR v_p.prosrc ~* 'fn_izo_' THEN")
  })
  it('drepturi: EXECUTE doar authenticated / service_role (nu anon / PUBLIC); view security_invoker, SELECT doar authenticated / service_role', () => {
    expect(MIG).toContain('REVOKE ALL ON FUNCTION public.fn_productie_lot_finalizeaza(uuid, bigint, integer, numeric) FROM PUBLIC, anon;\nGRANT EXECUTE ON FUNCTION public.fn_productie_lot_finalizeaza(uuid, bigint, integer, numeric) TO authenticated, service_role;')
    expect(MIG).toContain('CREATE VIEW public.v_productie_loturi_incomplete WITH (security_invoker = on) AS')
    expect(MIG).toContain('REVOKE ALL ON public.v_productie_loturi_incomplete FROM PUBLIC, anon, authenticated, service_role;\nGRANT SELECT ON public.v_productie_loturi_incomplete TO authenticated, service_role;')
    expect(MIG).not.toMatch(/GRANT [^\n]* TO [^\n]*\banon\b/)
    // view-ul nu numeste magazie_bucati (ar intra in perimetrul Izometrie): seriile fara bucata se vad din productie_serii.magazie_bucata_id
    const view = MIG.slice(MIG.indexOf('CREATE VIEW public.v_productie_loturi_incomplete'), MIG.indexOf('REVOKE ALL ON public.v_productie_loturi_incomplete'))
    expect(view).not.toContain('magazie_bucati ')
    expect(view).toContain('FILTER (WHERE s0.magazie_bucata_id IS NULL)')
  })
})

describe('20270322a: revenirea', () => {
  it('cere exact corpurile RPC-ului si garzii puse de migrare (md5 pe prosrc fara CR) si atributele; aceeasi ordine a lock-urilor pe tabele', () => {
    const md5 = createHash('md5').update(CORP.replace(/\r/g, ''), 'utf8').digest('hex')
    const md5tg = createHash('md5').update(CORP_TG.replace(/\r/g, ''), 'utf8').digest('hex')
    expect(REV).toContain(`IF v_p.m IS DISTINCT FROM '${md5}' OR v_p.prosecdef OR v_p.provolatile <> 'v' OR v_p.owner <> 'postgres' OR v_p.ret <> 'jsonb'`)
    expect(REV).toContain(`IF v_g.m IS DISTINCT FROM '${md5tg}' OR v_g.prosecdef OR v_g.owner <> 'postgres' OR v_g.ret <> 'trigger'`)
    expect(REV.split("md5(replace(p.prosrc, chr(13), '')) AS m").length).toBe(3)
    for (const t of [MIG, REV]) {
      const a = t.indexOf('LOCK TABLE public.productie_loturi IN ACCESS EXCLUSIVE MODE;'), b = t.indexOf('LOCK TABLE public.productie_serii IN '), c = t.indexOf('LOCK TABLE public.productie_lot_componente IN ')
      expect(a).toBeGreaterThan(0); expect(b).toBeGreaterThan(a); expect(c).toBeGreaterThan(b)
      expect(t.indexOf('DO $pre$')).toBeGreaterThan(c) // lock-urile INAINTEA verificarilor pe date
    }
    // indexul lipsa nu arunca 42P01 inaintea mesajului: to_regclass (NULL) in loc de ::regclass
    expect(REV).toContain("OR obj_description(to_regclass('public.productie_serii_serie_unic'), 'pg_class') IS DISTINCT FROM\n          '20270322a: seriile produselor finite sunt unice in baza (nu doar prin numerotarea din ecran)'")
    expect(REV).toContain("OR pg_get_indexdef(to_regclass('public.productie_serii_serie_unic')) IS DISTINCT FROM")
  })
  it('„exact acelasi obiect” (r2 P2): definitia view-ului prin md5-ul scris de migrare in comentariu, indexurile prin pg_get_indexdef, triggerul exact, drepturile exacte', () => {
    const DEF = "|| ' | def=' || md5(pg_get_viewdef('public.v_productie_loturi_incomplete'::regclass))"
    expect(MIG).toContain("EXECUTE format('COMMENT ON VIEW public.v_productie_loturi_incomplete IS %L',\n    obj_description('public.v_productie_loturi_incomplete'::regclass, 'pg_class') " + DEF)
    expect(REV).toContain("          " + DEF)
    expect(MIG).toContain("pg_get_indexdef('public.productie_serii_serie_unic'::regclass) IS DISTINCT FROM 'CREATE UNIQUE INDEX productie_serii_serie_unic ON public.productie_serii USING btree (serie)'")
    expect(REV).toContain("pg_get_indexdef(to_regclass('public.productie_serii_serie_unic')) IS DISTINCT FROM 'CREATE UNIQUE INDEX productie_serii_serie_unic ON public.productie_serii USING btree (serie)'")
    for (const t of [MIG, REV]) {
      expect(t).toContain("pg_get_indexdef('public.productie_loturi_finalizare_cheie_unic'::regclass) IS DISTINCT FROM 'CREATE UNIQUE INDEX productie_loturi_finalizare_cheie_unic ON public.productie_loturi USING btree (finalizare_cheie) WHERE (finalizare_cheie IS NOT NULL)'")
    }
    expect(REV).toContain("IF v_t.tgtype <> 31 OR v_t.tgenabled <> 'O' OR v_t.tgnargs <> 0 OR NOT v_t.fara_when OR v_t.tgfoid <> 'public.fn_productie_lot_componente_garda()'::regprocedure")
    expect(REV).toContain("AND (a.grantee = 0 OR a.grantee NOT IN (p.proowner, 'authenticated'::regrole, 'service_role'::regrole))")
    expect(REV).toContain("AND (a.grantee = 0 OR a.grantee <> p.proowner)")
  })
  it('dovada pentru reconciliere (r2 P2): un NOTICE pe fiecare lot finalizat prin RPC (id, cod, cheie, cost, data) INAINTE de DROP', () => {
    const iDovada = REV.indexOf("RAISE NOTICE '20270322a revenire: dovada lot % (%): cheie %, cost confirmat %, finalizat %', v_l.id, coalesce(v_l.cod_lot, '-'), v_l.finalizare_cheie, v_l.finalizare_cost, v_l.data_finalizare;")
    expect(iDovada).toBeGreaterThan(0); expect(iDovada).toBeLessThan(REV.indexOf('DROP VIEW public.v_productie_loturi_incomplete;'))
    expect(REV).toContain('FOR v_l IN SELECT l.id, l.cod_lot, l.finalizare_cheie, l.finalizare_cost, l.data_finalizare FROM public.productie_loturi l WHERE l.finalizare_cheie IS NOT NULL ORDER BY l.id LOOP')
  })
  it('scoate exact obiectele migrarii (view, RPC, trigger, garda, indexuri, coloane) si verifica la final coloanele de dinainte', () => {
    for (const s of ['DROP VIEW public.v_productie_loturi_incomplete;', 'DROP FUNCTION public.fn_productie_lot_finalizeaza(uuid, bigint, integer, numeric);',
      'DROP TRIGGER trg_productie_lot_componente_garda ON public.productie_lot_componente;', 'DROP FUNCTION public.fn_productie_lot_componente_garda();',
      'DROP INDEX public.productie_loturi_finalizare_cheie_unic;', 'DROP INDEX public.productie_serii_serie_unic;',
      'ALTER TABLE public.productie_loturi DROP COLUMN finalizare_cheie;', 'ALTER TABLE public.productie_loturi DROP COLUMN finalizare_cost;']) expect(REV).toContain(s)
    expect(REV).toContain("IS DISTINCT FROM 'cantitate,cod_lot,created_at,created_by,data_finalizare,data_start,id,note,produs_id,status' THEN")
    expect(faraComentarii(REV)).not.toMatch(/\b(DELETE FROM|UPDATE public\.productie|TRUNCATE)\b/)
  })
})

describe('20270322a: ecranul (src/MagazieProductie.jsx)', () => {
  const lotModal = ECRAN.slice(ECRAN.indexOf('function LotModal('), ECRAN.indexOf('// ─── Modal mișcare') > 0 ? ECRAN.indexOf('// ─── Modal mișcare') : undefined)
  it('finalizarea doar prin RPC: LotModal nu mai scrie direct in magazie_bucati / productie_serii / productie_stoc_miscari si nu mai marcheaza lotul finalizat direct', () => {
    expect(lotModal).toContain("finalizeazaCuIntentie({ lotId: lot.id, pending, cant, cost, reg, trimite: p => supabase.rpc('fn_productie_lot_finalizeaza', p) })")
    expect(LIB).toContain('const r = await trimite({ p_cheie: cheie, p_lot_id: lotId, p_cantitate: cant, p_cost_total: cost })')
    expect(lotModal.split('supabase.rpc(').length - 1).toBe(1)
    expect(lotModal).not.toMatch(/from\('magazie_bucati'\)\.insert/)
    expect(lotModal).not.toMatch(/from\('productie_serii'\)\.insert/)
    expect(lotModal).not.toMatch(/from\('productie_stoc_miscari'\)\.insert/)
    expect(lotModal).not.toMatch(/update\(\{ status:'finalizat'/)
  })
  it('registrul intentiei (L05 / L04, doua file r3): trimiterea DOAR sub lacatul intre file, registrul recitit sub lacat, incercarea altei file nu se suprascrie, cheia scrisa si recitita INAINTE de rpc(), reincercarea retrimite ACELASI continut, stergerea doar cu cheia proprie si doar la rezultat dovedit', () => {
    const iLacat = LIB.indexOf("return locks.request(CHEIE_REG(lotId), { mode: 'exclusive' }, async () => {"), iCiteste = LIB.indexOf('const acum = reg.citeste(lotId)')
    const iScrie = LIB.indexOf('if (!pending && !reg.scrie(lotId, cheie, cant, cost))'), iRpc = LIB.indexOf('const r = await trimite({ p_cheie: cheie')
    expect(iLacat).toBeGreaterThan(0); expect(iCiteste).toBeGreaterThan(iLacat); expect(iScrie).toBeGreaterThan(iCiteste); expect(iRpc).toBeGreaterThan(iScrie)
    expect(LIB).toContain("if (typeof locks?.request !== 'function') {\n    return { fel: 'fara_lacat'")
    expect(LIB).toContain("if (acum && acum.cheie !== pending?.cheie) {\n      return { fel: 'alta_fila'")
    expect(LIB).toContain('const cheie = pending?.cheie || cheieNoua()')
    // r4: stergerea doar la o dovada despre INTENTIE: ok / deja; prima trimitere: orice 4xx / RPC lipsa; reincercare: doar refuzurile care spun
    // ca lotul nu e finalizat cu cheia noastra (sau ca e, CHEIE_ALT_CONTINUT); 401 / 42501 / RPC lipsa / COST_PRECIZIE la reincercare = cheia ramane
    expect(LIB).toContain("const dovedit = c.fel === 'ok' || c.fel === 'deja'\n      || (!pending && (c.fel === 'refuz' || c.fel === 'lipsa_migrare'))\n      || (c.fel === 'refuz' && REFUZ_LAMURESTE_INTENTIA.has(c.cod))")
    expect(LIB).toContain('if (dovedit) reg.sterge(lotId, cheie)')
    expect(LIB).toContain("export const REFUZ_LAMURESTE_INTENTIA = new Set(['LOT_FINALIZAT', 'LOT_STARE', 'CANTITATE_INVALIDA', 'CANTITATE_SCHIMBATA', 'COST_SCHIMBAT',\n  'COD_SERIE_LIPSA', 'LOT_SCHIMBAT', 'CHEIE_FOLOSITA', 'CHEIE_ALT_CONTINUT'])")
    expect(LIB).not.toMatch(/REFUZ_LAMURESTE_INTENTIA = new Set\(\[[^\]]*(NEAUTENTIFICAT|PARAMETRI|COST_PRECIZIE|LOT_INEXISTENT|PRODUS_INEXISTENT)/)
    expect(LIB).toContain('if (reg.citeste(lotId)?.cheie !== cheie) return false')   // stergerea conditionata de cheia proprie
    expect(lotModal).toContain('cant = Number(pending.cantitate); cost = Number(pending.cost)')   // reincercarea: valorile notate, nu cele curente
    expect(lotModal).toContain('cant = vf.cant; cost = costTotal')                                   // incercare noua: cantitatea salvata + EXACT costul afisat (r6)
    expect(lotModal).toContain('setPendingLocal(reg.citeste(lot.id))')
    expect(lotModal).not.toMatch(/reg\.sterge\(lot\.id\)/)                                       // niciodata fara cheie
    expect(lotModal).not.toMatch(/localStorage|cheieNoua|clasificaFinalizare/)                      // tot prin productieLot.js
  })
  it('r6 (P1-1): un singur numar rotunjit la bani PE ZECIMALE (rotunjesteLei) pentru lista, confirmare si RPC; nicio rotunjire pe float in ecran', () => {
    expect(LIB).toContain('export function rotunjesteLei(n) {')
    expect(LIB).toContain('const [mant, exp] = x.toExponential().split(\'e\')')   // cifrele zecimale, nu Math.round pe float
    expect(LIB).toContain("export const costTotalLot = componente => rotunjesteLei((componente || []).reduce((s, c) => s + Number(c?.valoare_lei || 0), 0))")
    expect(lotModal).toContain('const costTotal = costTotalLot(comp)')
    expect(lotModal).toContain('Cost confirmat: ${fmt(cost)} lei')             // confirmarea arata exact numarul trimis
    expect(lotModal).toContain('{fmt(costTotal)} lei</span>')                   // lista arata acelasi numar
    expect(lotModal).not.toMatch(/Math\.round\(costTotal/)
    expect(lotModal).not.toMatch(/comp\.reduce\(/)                              // suma doar prin costTotalLot
  })
  it('r6 (P2): salvarea lotului conditionata de status in_lucru (0 randuri = mesaj); exceptiile din finalizare elibereaza busy; registrul tolereaza SecurityError la acces', () => {
    expect(lotModal).toContain(".eq('id', lot.id).eq('status', 'in_lucru').select('id')")
    expect(lotModal).toContain("if (!data?.length) return onError('Lotul nu mai e „în lucru”")
    expect(lotModal).toContain('try { await finalizeazaIntern() } catch (e) {\n      setBusy(false)')
    expect(LIB).toContain('export function registruIntentie(...args) {\n  const stocare = () => (args.length ? args[0] : globalThis.localStorage)')
    expect(LIB).not.toMatch(/registruIntentie\(storage = globalThis\.localStorage\)/)   // accesul la localStorage nu mai e evaluat in afara try
  })
  it('lamurirea e accesibila si pe lot finalizat, dupa reincarcare (r2 P1): butonul apare cand registrul are o incercare pentru lot; la „deja” omul decide mailul', () => {
    expect(lotModal).toContain("useState(() => (ctx.lot ? registruIntentie().citeste(ctx.lot.id) : null))")
    expect(lotModal).toContain('{lot && finalizat && pendingLocal && <button onClick={finalizeaza}')
    expect(lotModal).toContain("const trimiteMail = c.fel === 'ok'\n        || window.confirm(")
    expect(lotModal).toContain("' Mailul nu s-a retrimis.'")
  })
  it('fara migrare: mesaj clar, nicio cale veche; caseta loturilor incomplete citeste view-ul pe chei (L23) si spune cand lipseste', () => {
    expect(ECRAN).toContain("supabase.from('v_productie_loturi_incomplete').select('*').order('lot_id').limit(pas)")
    expect(ECRAN).toContain("return ultim == null ? q : q.gt('lot_id', ultim)\n      }, 1000, 'lot_id')")
    expect(ECRAN).toContain('vedereLipsa(incomplete.eroare)')
    expect(ECRAN).toMatch(/migrarea 20270322a|MIGRARE_FINALIZARE/)
  })
})
