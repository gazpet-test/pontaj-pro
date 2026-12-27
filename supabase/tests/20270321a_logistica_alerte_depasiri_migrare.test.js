// 20270321a (Logistica: depasirile extreme de revizie nu mai dispar din alerte; „fara ore” = nu se stie): verificari statice ale livrarii.
// (1) Forma fisierelor pentru runner: fara CR / BOM, fara BEGIN / COMMIT, garda cu marcajul exact, SET LOCAL search_path, versiunile.
// (2) Lantul md5: preflight-ul migrarii cere definitiile de azi (20270302c / 20270229d), revenirea cere definitiile puse de migrare si
//     verifica la final intoarcerea la md5-urile de azi (aceleasi constante in ambele fisiere).
// (3) Revenirea repune EXACT textul view-ului de alerte din 20270302c si al declaratiei din 20270229d (comparatie pe textul SQL normalizat).
// (4) Migrarea pastreaza filtrul „are plan pe trepte” in cele 3 CTE vechi si nu mai are limitele de jos; mesajele „de verificat” sunt 4.
// (5) Ecranul: nivelurile folosite in Logistica.jsx raman critic / urgent / aproape (view-ul nu introduce altul).
// (6) r2: postconditiile pe date sunt O SINGURA instructiune (o singura fotografie a datelor), cu „martorul” inlinat ca CTE: in migrare textul
//     VECHI (20270302c / 20270229d pe alertele vechi), in revenire textul NOU al migrarii — comparate aici pe textul SQL normalizat; proprietarul
//     e verificat INAINTE de ALTER VIEW … OWNER; fara temporare.
// (7) r3: mesajele NOI au COALESCE pe marca (marca NULL nu mai anuleaza mesajul); revenirea clasifica randurile disparute cu IS NOT TRUE
//     (mesaj NULL = strain); lantul functiilor e inchis si peste apelurile dintre functii (pg_depend + numele din corpuri).
// Comportamentul pe BD: supabase/tests/pglite/20270321a_logistica_alerte_depasiri_local.mjs (PGlite, cu mutanti).
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'

const brut = p => readFileSync(new URL('../../' + p, import.meta.url), 'utf8')
const NUME = '20270321a_logistica_alerte_depasiri_extreme'
const MIG = brut(`supabase/migrations/${NUME}.sql`)
const REV = brut(`supabase/revenire/${NUME}_ROLLBACK.sql`)
const TREPTE = brut('supabase/migrations/20270302c_logistica_mentenanta_trepte.sql')
const ROVINIETA = brut('supabase/migrations/20270229d_logistica_rovinieta_peste_3_5t.sql')
const NL = String.fromCharCode(10), CR = String.fromCharCode(13)
const faraComentarii = t => t.split(NL).filter(l => !/^\s*--/.test(l)).join(NL)
const MD5_ALERTE_VECHI = 'db2838940bd1921b49d3eee75cd9a1f4', MD5_DECL_VECHI = '8f6ccc095813657bf4345b5474b94ed4'
// textul unui CREATE OR REPLACE VIEW … ; normalizat: fara comentarii, fara calificarea public., spatii stranse
const viewText = (t0, nume) => {
  const t = t0.replace(/\r/g, '') // migrarile vechi (20270229d) sunt CRLF in repo
  const a = t.indexOf(`CREATE OR REPLACE VIEW public.${nume}`)
  if (a < 0) throw new Error('view lipsa ' + nume)
  const b = t.indexOf(';' + NL, a)
  return faraComentarii(t.slice(a, b)).replace(/public\./g, '').replace(/security_invoker\s*=\s*'?on'?/g, 'security_invoker=on').replace(/\s+/g, ' ').trim()
}
// corpul view-ului (de la primul WITH al definitiei), normalizat ca mai sus
const viewCorp = (t0, nume, inceput) => { const v = viewText(t0, nume); const i = v.indexOf(inceput); if (i < 0) throw new Error('corp lipsa ' + nume); return v.slice(i) }
const normalizat = t => faraComentarii(t.replace(/\r/g, '')).replace(/public\./g, '').replace(/\s+/g, ' ')

describe('20270321a: forma pentru runner', () => {
  for (const [nume, t, marcaj, versiune] of [['migrare', MIG, `${NUME}:`, '20270321100000'], ['revenire', REV, `${NUME}_ROLLBACK:`, '20270321100001']]) {
    it(`${nume}: fara CR / BOM, fara BEGIN / COMMIT, garda cu marcajul exact, versiunea, search_path`, () => {
      expect(t.includes(CR)).toBe(false)
      expect(t.charCodeAt(0)).not.toBe(0xfeff)
      expect(faraComentarii(t)).not.toMatch(/^\s*(BEGIN|COMMIT|ROLLBACK)\s*;/im)
      expect(t).toContain(`current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '${marcaj}' || txid_current()`)
      expect(t.split(`'${marcaj}' || txid_current()`).length).toBe(3) // garda de start + garda finala
      expect(t.split(NL)[0]).toContain(versiune)
      expect(t).toContain('SET LOCAL search_path = public, pg_temp;')
      expect(t).toMatch(/^-- IZO_PORTI: neatins — .{10,}$/m)
    })
  }
  it('fisierele probei: fara CR', () => {
    for (const p of ['supabase/tests/pglite/20270321a_logistica_alerte_depasiri_local.mjs', 'supabase/tests/20270321a_logistica_alerte_depasiri_clona.sql']) {
      expect(brut(p).includes(CR), p).toBe(false)
    }
    expect(brut('supabase/tests/20270321a_logistica_alerte_depasiri_clona.sql')).toMatch(/^[\x00-\x7f]*$/) // doar ASCII (psql pe orice codificare)
  })
})

describe('20270321a: lantul md5 si lock-urile', () => {
  it('preflight-ul cere definitiile de azi; revenirea le repune si verifica aceleasi md5', () => {
    expect(MIG).toContain(`IF v_m1 IS DISTINCT FROM '${MD5_ALERTE_VECHI}' THEN`)
    expect(MIG).toContain(`IF v_m2 IS DISTINCT FROM '${MD5_DECL_VECHI}' THEN`)
    expect(REV).toContain(`IF v_m1 IS DISTINCT FROM '${MD5_ALERTE_VECHI}' THEN`)
    expect(REV).toContain(`IF v_m2 IS DISTINCT FROM '${MD5_DECL_VECHI}' THEN`)
    // constantele de azi sunt cele din migrarile aplicate (20270302c: md5 nou in revenirea ei; 20270229d: md5 nou in postconditii)
    expect(brut('supabase/revenire/20270302c_logistica_mentenanta_trepte_ROLLBACK.sql')).toContain(`IS DISTINCT FROM '${MD5_ALERTE_VECHI}'`)
    expect(ROVINIETA).toContain(`<> '${MD5_DECL_VECHI}'`)
    // revenirea cere definitiile puse de migrare (md5 calculate pe PG17 / PGlite; proba PGlite le verifica fata de aplicarea reala)
    const noi = [...REV.matchAll(/IF v_m[12] IS DISTINCT FROM '([0-9a-f]{32})' THEN\n    RAISE EXCEPTION '20270321a revenire: v_\w+ nu e definitia pusa de migrare/g)].map(m => m[1])
    expect(noi.length).toBe(2)
    expect(noi).not.toContain(MD5_ALERTE_VECHI)
    expect(noi).not.toContain(MD5_DECL_VECHI)
    expect(MIG).toContain(`md5(v_def) IN ('23e99915a1f99c1356e70260d041d10a', '${MD5_ALERTE_VECHI}')`)
  })
  it('lock-urile: doar cele doua view-uri, in aceeasi ordine (alerte, apoi declaratie) in migrare si revenire; proprietarul verificat INAINTE', () => {
    for (const t of [MIG, REV]) {
      const s = faraComentarii(t)
      expect(s).not.toMatch(/LOCK TABLE/)
      const a = s.indexOf('ALTER VIEW public.v_logistica_alerte_globale OWNER TO postgres;'), d = s.indexOf('ALTER VIEW public.v_declaratie_tehnica_status OWNER TO postgres;')
      expect(a).toBeGreaterThan(0); expect(d).toBeGreaterThan(a)
      expect(d).toBeLessThan(s.indexOf('DO $pre$'))
      // r1 P2: proprietarul ambelor view-uri e verificat in garda de start, INAINTE de ALTER VIEW … OWNER (si din nou sub lock, in $pre$)
      const garda = s.slice(s.indexOf('DO $garda$'), s.indexOf('END $garda$'))
      expect(garda).toContain("FROM pg_class c WHERE c.oid = 'public.v_logistica_alerte_globale'::regclass) IS DISTINCT FROM 'postgres'")
      expect(garda).toContain("FROM pg_class c WHERE c.oid = 'public.v_declaratie_tehnica_status'::regclass) IS DISTINCT FROM 'postgres'")
      expect(garda).toMatch(/proprietarul view-urilor nu e postgres/)
      expect(s.indexOf('END $garda$')).toBeLessThan(a)
      const pre = s.slice(s.indexOf('DO $pre$'), s.indexOf('END $pre$'))
      expect(pre).toMatch(/proprietarul view-urilor nu e postgres \(sub lock\)/)
      // r1 P2: fotografia unica cere functii STABLE / IMMUTABLE in lantul view-urilor (verificare recursiva prin pg_rewrite / pg_depend)
      expect(pre).toContain('WITH RECURSIVE dep(classid, objid) AS (')
      expect(pre).toContain("FILTER (WHERE p.provolatile = 'v')")
      // r2 P2: lantul e inchis si peste apelurile dintre functii: pg_depend (corpuri SQL standard) + numele din corpuri (prosrc), pana la punct fix
      expect(pre).toContain("WHERE d.classid = 'pg_proc'::regclass AND d.objid = ANY (v_fn) AND d.refclassid = 'pg_proc'::regclass")
      expect(pre).toContain("AND p.prosrc ~* ('\\m' || p2.proname || '\\M')")
      expect(pre).toContain('EXIT WHEN v_fn_noi IS NULL')
      expect(pre).toContain('INTO v_vol')
      // doar CREATE OR REPLACE VIEW: nimic din schema permanenta, nicio scriere de date, niciun drept schimbat, nicio temporara (r2)
      expect(s).not.toMatch(/\b(DROP (TABLE|VIEW|FUNCTION|POLICY|TRIGGER)|CREATE (TABLE|TEMP|TEMPORARY|FUNCTION|POLICY|TRIGGER|INDEX)|ALTER TABLE|INSERT INTO|UPDATE public|DELETE FROM|GRANT |REVOKE )/)
      expect(s).not.toContain('pg_temp.')
      expect(s.split('CREATE OR REPLACE VIEW public.').length).toBe(3)
    }
  })
  it('postconditiile pe date = O instructiune, cu martorul inlinat exact (migrare: textele vechi; revenire: textul nou)', () => {
    // migrarea: alerte_vechi = corpul view-ului din 20270302c; decl_veche = corpul din 20270229d citind alerte_vechi
    const m = normalizat(MIG.slice(MIG.indexOf('DO $post$')))
    const corpAlerteVechi = viewCorp(TREPTE, 'v_logistica_alerte_globale', 'WITH ultima_fisa_per_activ AS (')
    const corpDeclVeche = viewCorp(ROVINIETA, 'v_declaratie_tehnica_status', 'WITH cat AS (')
    expect(corpDeclVeche.split('FROM v_logistica_alerte_globale WHERE').length).toBe(2)
    expect(m).toContain(`WITH alerte_vechi AS ( ${corpAlerteVechi} ), decl_veche AS ( ${corpDeclVeche.replace('FROM v_logistica_alerte_globale WHERE', 'FROM alerte_vechi v_logistica_alerte_globale WHERE')} ), alerte_noi_def AS (`)
    // o singura instructiune: un singur SELECT … INTO in blocul $post$ (pe langa verificarile de forma), care citeste view-urile noi si martorii
    expect(m.split(' INTO v_').length).toBe(2)
    expect(m).toContain('SELECT x.* INTO v_inainte, v_dupa, v_disparute, v_extreme, v_necunoscute, v_straine, v_noi, v_decl_straine, v_decl_schimbate, v_decl_true_nou, v_decl_sok FROM ( WITH alerte_vechi AS (')
    // revenirea: alerte_migrare = corpul view-ului NOU din migrare
    const r = normalizat(REV.slice(REV.indexOf('DO $post$')))
    const corpAlerteNoi = viewCorp(MIG, 'v_logistica_alerte_globale', 'WITH ultima_fisa_per_activ AS (')
    expect(corpAlerteNoi).toContain("'fara_ore'::text")
    expect(r).toContain(`SELECT x.* INTO v_noi, v_straine FROM ( WITH alerte_migrare AS ( ${corpAlerteNoi} ), alerte_acum AS (`)
    expect(r.split(' INTO v_').length).toBe(2)
    // r2 P2: un rand disparut e „al migrarii” doar daca predicatul e ADEVARAT (IS NOT TRUE); NOT (…) ar lasa un mesaj NULL neclasificat
    expect(r).toContain("WHERE (d.mesaj LIKE 'de verificat: revizie dep%' AND d.nivel = 'critic') IS NOT TRUE AND (d.tip = 'revizie_ore' AND d.nivel = 'urgent' AND d.km_ramase IS NULL AND d.mesaj LIKE 'Service %(ore necunoscute, de verificat)%') IS NOT TRUE")
    expect(r).not.toMatch(/WHERE NOT \(d\.mesaj/)
  })
})

describe('20270321a: continutul view-urilor', () => {
  it('revenirea repune EXACT textul alertelor din 20270302c si al declaratiei din 20270229d', () => {
    expect(viewText(REV, 'v_logistica_alerte_globale')).toBe(viewText(TREPTE, 'v_logistica_alerte_globale'))
    expect(viewText(REV, 'v_declaratie_tehnica_status')).toBe(viewText(ROVINIETA, 'v_declaratie_tehnica_status'))
  })
  it('migrarea: filtrul „are plan pe trepte” in cele 3 CTE vechi, fara limitele de jos, 4 mesaje „de verificat”, fara_ore in trepte_service', () => {
    const v = viewText(MIG, 'v_logistica_alerte_globale')
    expect(v.split('NOT (EXISTS (SELECT 1 FROM pe_trepte pt WHERE pt.activ_id = a.id))').length).toBe(4)
    expect(v).not.toContain('> (- (50000)::numeric)')
    expect(v).not.toContain('> (- (5000)::numeric)')
    expect(v).not.toContain("> '-365'::integer")
    expect(v.split('de verificat').length).toBe(5)
    // r2 P1: cele 3 mesaje noi au COALESCE pe marca (marca NULL nu anuleaza mesajul); mesajele vechi raman textual ca in 20270302c
    expect(v.split("— '::text || COALESCE(a.marca, ''::text))").length).toBe(4)
    expect(v).not.toContain("— '::text || a.marca)")
    expect(v.split("'::text || a.marca)").length).toBe(viewText(TREPTE, 'v_logistica_alerte_globale').split("'::text || a.marca)").length)
    expect(v).toContain("ARRAY['depasit'::text, 'aproape'::text, 'fara_ore'::text]")
    // r1 P1: „de verificat” DOAR la fara_ore; „depasit” cu ore necunoscute pastreaza mesajul vechi (rândul critic existent ramane identic)
    expect(v).toContain("WHEN (t.nivel = 'fara_ore'::text) THEN ' (ore necunoscute, de verificat)'::text WHEN (t.ore_ramase IS NULL) THEN ' (ore necunoscute)'::text")
    expect(viewText(TREPTE, 'v_logistica_alerte_globale')).toContain("WHEN (t.ore_ramase IS NULL) THEN ' (ore necunoscute)'::text")
    // pragurile vechi raman
    for (const p of ['< (500)::numeric', '< (1000)::numeric', '< (1500)::numeric', '< (50)::numeric', '< (100)::numeric', '< (200)::numeric', '< 7)', '< 14)', '< 30)']) expect(v).toContain(p)
    // nivelurile ramân cele trei cunoscute de ecran (Logistica.jsx le bucheteaza doar pe acestea)
    const niveluri = [...v.matchAll(/THEN '(\w+)'::text|ELSE '(\w+)'::text/g)].map(m => m[1] || m[2]).filter(x => ['critic', 'urgent', 'aproape', 'fara_ore', 'depasit'].includes(x) || /^[a-z_]+$/.test(x))
    const nivelOut = [...v.matchAll(/(?:THEN|ELSE) '(critic|urgent|aproape|[a-z_]+)'::text(?=\s+(?:WHEN|ELSE|END AS nivel))/g)].map(m => m[1])
    expect(new Set(nivelOut)).toEqual(new Set(['critic', 'urgent', 'aproape']))
    expect(niveluri.length).toBeGreaterThan(0)
    const ecran = brut('src/Logistica.jsx')
    for (const n of ['critic', 'urgent', 'aproape']) expect(ecran).toContain(`a.nivel === '${n}'`)
  })
  it('declaratia: service_nec pe km_ramase NULL, service_ok cu trei stari, poate_emite cere lipsa ambelor', () => {
    const d = viewText(MIG, 'v_declaratie_tehnica_status')
    expect(d).toContain('service_nec AS ( SELECT DISTINCT g.asset_id AS activ_id FROM v_logistica_alerte_globale g WHERE')
    expect(d).toContain('AND g.km_ramase IS NULL )')
    expect(d).toContain('WHEN cat.fara_service THEN true WHEN sd.activ_id IS NOT NULL THEN false WHEN sn.activ_id IS NOT NULL THEN NULL::boolean ELSE true END AS service_ok')
    expect(d.split('(cat.fara_service OR (sd.activ_id IS NULL AND sn.activ_id IS NULL))').length).toBe(3)
    expect(d).toContain('LEFT JOIN service_nec sn ON sn.activ_id = cat.activ_id')
    // ecranul trateaza NULL ca „nu se stie”
    expect(brut('src/lib/declaratieTehnicaCerinte.js')).toContain('st.service_ok === null')
  })
})
