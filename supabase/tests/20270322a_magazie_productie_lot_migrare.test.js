// 20270322a (Magazie / Productie: finalizarea lotului intr-o singura tranzactie): verificari statice ale livrarii.
// (1) Forma fisierelor pentru runner: fara CR / BOM, fara BEGIN / COMMIT, garda cu marcajul exact (start + final), SET LOCAL search_path, versiunile.
// (2) Ritualul portilor Izometrie (RPC-ul numeste magazie_bucati): PRE verde inaintea primei schimbari, cele 5 stampile calculate, POST verde —
//     in migrare SI in revenire; fara declaratia „neatins”.
// (3) RPC-ul: SECURITY INVOKER, search_path fixat in antet, identitatea din auth.uid() (nu din parametri), lock-urile in ordinea
//     lot FOR UPDATE → produs FOR SHARE → lacat consultativ pe prefix → scrieri; corpul fara EXECUTE / set_config / search_path / fn_izo_
//     (inchiderea citirilor din fn_izo_porti_lipsa ar deveni rosie); fara GRANT catre anon / PUBLIC.
// (4) Lantul md5: revenirea cere exact corpul RPC-ului din migrare (md5 pe prosrc fara CR); ordinea lock-urilor pe tabele = aceeasi.
// (5) Ecranul: finalizarea doar prin RPC (nicio scriere directa in magazie_bucati / productie_serii / productie_stoc_miscari din LotModal),
//     registrul intentiei scris si recitit inainte de rpc(), mesajul „migrarea lipseste” fara cale veche, caseta loturilor incomplete.
// Comportamentul pe BD: supabase/tests/pglite/20270322a_magazie_productie_lot_local.mjs (PGlite, cu mutanti).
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
  it('fisierele probei: fara CR; scriptul de clona doar ASCII', () => {
    for (const p of ['supabase/tests/pglite/20270322a_magazie_productie_lot_local.mjs', 'supabase/tests/20270322a_magazie_productie_lot_clona.sql', 'supabase/tests/20270322a_magazie_productie_lot_schelet.sql']) {
      expect(brut(p).includes(CR), p).toBe(false)
    }
    expect(brut('supabase/tests/20270322a_magazie_productie_lot_clona.sql')).toMatch(/^[\x00-\x7f]*$/)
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
    const iUpd = CORP.indexOf("UPDATE public.productie_loturi l SET status = 'finalizat', data_finalizare = v_azi, finalizare_cheie = p_cheie")
    expect(iLot).toBeGreaterThan(0); expect(iProd).toBeGreaterThan(iLot); expect(iLacat).toBeGreaterThan(iProd)
    expect(iBuc).toBeGreaterThan(iLacat); expect(iSer).toBeGreaterThan(iBuc); expect(iMis).toBeGreaterThan(iSer); expect(iUpd).toBeGreaterThan(iMis)
    expect(CORP).toContain("WHERE l.id = p_lot_id AND l.status = 'in_lucru' AND l.cantitate = v_lot.cantitate AND l.finalizare_cheie IS NULL;")
    expect(CORP.split('INSERT INTO').length - 1).toBe(3)
    expect(CORP).not.toMatch(/\b(DELETE|TRUNCATE)\b/)
  })
  it('cheia intentiei: aceeasi cheie pe lot finalizat = raspunsul deja scris; alta cheie = PT409; cheia altui lot = refuz; CAS pe cantitate si cost', () => {
    expect(CORP).toContain("IF v_lot.status = 'finalizat' THEN\n    IF v_lot.finalizare_cheie IS NOT DISTINCT FROM p_cheie THEN")
    expect(CORP).toContain("RETURN jsonb_build_object('ok', true, 'deja', true,")
    expect(CORP).toContain("RAISE EXCEPTION 'LOT_FINALIZAT' USING ERRCODE = 'PT409'")
    expect(CORP).toContain('IF EXISTS (SELECT 1 FROM public.productie_loturi x WHERE x.finalizare_cheie = p_cheie AND x.id <> p_lot_id) THEN')
    expect(CORP).toContain('IF p_cantitate::numeric <> v_lot.cantitate THEN')
    expect(CORP).toContain('IF abs(v_cost - p_cost_total) > 0.005 THEN')
    expect(MIG).toContain('CREATE UNIQUE INDEX productie_loturi_finalizare_cheie_unic ON public.productie_loturi (finalizare_cheie) WHERE finalizare_cheie IS NOT NULL;')
    expect(MIG).toContain('CREATE UNIQUE INDEX productie_serii_serie_unic ON public.productie_serii (serie);')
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
  it('cere exact corpul RPC-ului pus de migrare (md5 pe prosrc fara CR) si atributele; aceeasi ordine a lock-urilor pe tabele', () => {
    const md5 = createHash('md5').update(CORP.replace(/\r/g, ''), 'utf8').digest('hex')
    expect(REV).toContain(`IF v_p.m IS DISTINCT FROM '${md5}' OR v_p.prosecdef OR v_p.provolatile <> 'v' OR v_p.owner <> 'postgres' OR v_p.ret <> 'jsonb'`)
    expect(REV).toContain("md5(replace(p.prosrc, chr(13), '')) AS m")
    for (const t of [MIG, REV]) {
      const a = t.indexOf('LOCK TABLE public.productie_loturi IN ACCESS EXCLUSIVE MODE;'), b = t.indexOf('LOCK TABLE public.productie_serii IN ')
      expect(a).toBeGreaterThan(0); expect(b).toBeGreaterThan(a)
      expect(t.indexOf('DO $pre$')).toBeGreaterThan(b) // lock-urile INAINTEA verificarilor pe date
    }
    expect(REV).toContain("obj_description('public.productie_serii_serie_unic'::regclass, 'pg_class') IS DISTINCT FROM\n       '20270322a: seriile produselor finite sunt unice in baza (nu doar prin numerotarea din ecran)'")
  })
  it('scoate exact obiectele migrarii si verifica la final coloanele de dinainte', () => {
    for (const s of ['DROP VIEW public.v_productie_loturi_incomplete;', 'DROP FUNCTION public.fn_productie_lot_finalizeaza(uuid, bigint, integer, numeric);',
      'DROP INDEX public.productie_loturi_finalizare_cheie_unic;', 'DROP INDEX public.productie_serii_serie_unic;', 'ALTER TABLE public.productie_loturi DROP COLUMN finalizare_cheie;']) expect(REV).toContain(s)
    expect(REV).toContain("IS DISTINCT FROM 'cantitate,cod_lot,created_at,created_by,data_finalizare,data_start,id,note,produs_id,status' THEN")
    expect(faraComentarii(REV)).not.toMatch(/\b(DELETE FROM|UPDATE public\.productie|TRUNCATE)\b/)
  })
})

describe('20270322a: ecranul (src/MagazieProductie.jsx)', () => {
  const lotModal = ECRAN.slice(ECRAN.indexOf('function LotModal('), ECRAN.indexOf('// ─── Modal mișcare') > 0 ? ECRAN.indexOf('// ─── Modal mișcare') : undefined)
  it('finalizarea doar prin RPC: LotModal nu mai scrie direct in magazie_bucati / productie_serii / productie_stoc_miscari si nu mai marcheaza lotul finalizat direct', () => {
    expect(lotModal).toContain("supabase.rpc('fn_productie_lot_finalizeaza', { p_cheie: cheie, p_lot_id: lot.id, p_cantitate: cant, p_cost_total:")
    expect(lotModal).not.toMatch(/from\('magazie_bucati'\)\.insert/)
    expect(lotModal).not.toMatch(/from\('productie_serii'\)\.insert/)
    expect(lotModal).not.toMatch(/from\('productie_stoc_miscari'\)\.insert/)
    expect(lotModal).not.toMatch(/update\(\{ status:'finalizat'/)
  })
  it('registrul intentiei (L05): cheia scrisa si recitita INAINTE de rpc(); eșec = nu se trimite; stearsa doar la ok / deja / refuz sigur', () => {
    const iScrie = lotModal.indexOf('if (!reg.scrie(lot.id, cheie, cant, costRotunjit))'), iRpc = lotModal.indexOf("supabase.rpc('fn_productie_lot_finalizeaza'")
    expect(iScrie).toBeGreaterThan(0); expect(iRpc).toBeGreaterThan(iScrie)
    expect(lotModal).toContain('const cheie = pending?.cheie || cheieNoua()')
    expect(lotModal).toContain("if (c.fel === 'lipsa_migrare' || c.fel === 'refuz') reg.sterge(lot.id)")
    expect(lotModal).not.toMatch(/fel === 'necunoscut'[^\n]*sterge/)
  })
  it('fara migrare: mesaj clar, nicio cale veche; caseta loturilor incomplete citeste view-ul si spune cand lipseste', () => {
    expect(ECRAN).toContain("supabase.from('v_productie_loturi_incomplete').select('*').order('lot_id')")
    expect(ECRAN).toContain('vedereLipsa(incomplete.eroare)')
    expect(ECRAN).toMatch(/migrarea 20270322a|MIGRARE_FINALIZARE/)
  })
})
