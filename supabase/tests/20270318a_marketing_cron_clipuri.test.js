// Marketing (20270318a): verificari statice ale livrarii ceasului (fara baza de date).
// (1) Corpul nou = corpul de azi + adaugiri exacte (variabile, inchiderea locala, conditia extinsa, blocul apelului); liniile de azi
//     VERBATIM; corpul de azi din revenire = exportul
//     productiei (md5 independent, din dump); amprentele din migrare / revenire / proba de clona = cele calculate din fisiere.
// (2) Paritatea pragurilor SQL cu meta-publish/acces.ts (INCERCARE_BLOCATA_MS, PROCESARE_PLAFON_MS + CEAS_REZERVA_MS) - o singura regula.
// (3) Plafonul din meta-publish (procesareExpirata): limita exacta, data lipsa / de necitit = peste plafon; mesajul pentru om.
// (4) Forma fisierelor pentru runner (fara CR / BOM / BEGIN / COMMIT, garda cu marcajul exact, ASCII) si perimetrul (doar ceasul; fara
//     secrete, fara apeluri reale in proba de clona).
// Comportamentul pe BD: supabase/tests/pglite/20270318a_marketing_cron_local.mjs (87 verificari: stiva 20270315a, lotul mare, refuz / coada picata, mutanti) +
// proba de clona.
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { CEAS_REZERVA_MS, INCERCARE_BLOCATA_MS, mesajPlafonClip, PROCESARE_PLAFON_MS, procesareExpirata } from '../functions/meta-publish/acces.ts'

const brut = p => readFileSync(new URL('../../' + p, import.meta.url), 'utf8')
const NL = String.fromCharCode(10), CR = String.fromCharCode(13)
const fara = t => t.split(CR).join('')
const MIG = brut('supabase/migrations/20270318a_marketing_cron_clipuri.sql')
const REV = brut('supabase/revenire/20270318a_marketing_cron_clipuri_ROLLBACK.sql')
const CLONA = brut('supabase/tests/20270318a_marketing_cron_clipuri_clona.sql')
const md5 = s => createHash('md5').update(s, 'utf8').digest('hex')
const CREATE = 'CREATE OR REPLACE FUNCTION public.marketing_cron_tick() RETURNS void'
const corp = t => {
  t = fara(t)
  const i = t.indexOf(CREATE)
  expect(i).toBeGreaterThanOrEqual(0); expect(t.indexOf(CREATE, i + 1)).toBe(-1)
  const a = t.indexOf('AS $$', i) + 5
  return t.slice(a, t.indexOf('$$;', a))
}
const VECHI = corp(REV), NOU = corp(MIG)
// exportul productiei (dump-ul clonei 176, pg_dump): sursa independenta de fisierele acestui PR
const MD5_EXPORT = '0554897d02c068007c5a7783b5765004'
const LINIA_VECHE = "  IF NOT EXISTS (SELECT 1 FROM public.marketing_postari WHERE status = 'aprobata' AND programat_la IS NOT NULL AND programat_la <= now()) THEN RETURN; END IF;"
const faraComentarii = t => t.split(NL).filter(l => !/^\s*--/.test(l)).join(NL)

describe('20270318a: corpul ceasului', () => {
  it('corpul de azi din revenire = exportul productiei', () => {
    expect(md5(VECHI)).toBe(MD5_EXPORT)
    expect(VECHI.split(LINIA_VECHE).length - 1).toBe(1)
  })
  it('corpul nou = corpul de azi + adaugiri exacte (variabile, inchiderea locala inaintea conditiei extinse, blocul apelului); liniile de azi verbatim', () => {
    const [inainte, dupa] = VECHI.split(LINIA_VECHE)
    expect(inainte).toBe(NL + 'DECLARE s text;' + NL + 'BEGIN' + NL)
    expect(dupa.startsWith(NL) && dupa.endsWith(NL + 'END ')).toBe(true)
    const APEL = dupa.slice(1, dupa.length - 'END '.length)   // citirea secretului + apelul, exact ca azi
    // (a) variabilele noi, intre "DECLARE s text;" si "BEGIN"
    expect(NOU.startsWith(NL + 'DECLARE s text;' + NL)).toBe(true)
    const iB = NOU.indexOf(NL + 'BEGIN' + NL)
    expect(faraComentarii(NOU.slice((NL + 'DECLARE s text;' + NL).length, iB + 1)))
      .toBe(['  v_r record;', '  v_inchise integer := 0;', '  v_refuzate integer := 0;', "  v_ids text := '';", ''].join(NL))
    const rest = NOU.slice(iB + (NL + 'BEGIN' + NL).length)
    const iIf = rest.indexOf(LINIA_VECHE.replace(' THEN RETURN; END IF;', NL))
    expect(iIf).toBeGreaterThan(0)
    const upd = faraComentarii(rest.slice(0, iIf))
    const dupaIf = rest.slice(iIf)
    const iExit = dupaIf.indexOf(' THEN RETURN; END IF;' + NL) + (' THEN RETURN; END IF;' + NL).length
    const cond = dupaIf.slice(0, iExit - 1)
    // (c) blocul apelului: liniile de azi neschimbate, intre "BEGIN" si handler-ul care relanseaza eroarea daca nu s-a inchis nimic
    const apel = faraComentarii(dupaIf.slice(iExit))
    expect(apel).toBe('  BEGIN' + NL + APEL + '  EXCEPTION WHEN OTHERS THEN' + NL + '    IF v_inchise = 0 THEN RAISE; END IF;' + NL
      + "    RAISE WARNING '20270318a marketing_cron_tick: apelul nu a putut fi pus in coada (%); cele % inchideri locale raman', SQLSTATE, v_inchise;" + NL
      + '  END;' + NL + 'END ')
    // (b) inchiderea locala: rand cu rand (ordinea id), fiecare in blocul lui; un refuz e numarat si raportat, nu anuleaza lotul
    const COND_EXPIRAT = "status IN ('in_procesare', 'in_publicare') AND publicare_inceput_la <= now() - interval '25 hours'"
    expect(upd.startsWith(['  FOR v_r IN SELECT id FROM public.marketing_postari', `              WHERE ${COND_EXPIRAT} ORDER BY id LOOP`, '    BEGIN',
      '      UPDATE public.marketing_postari', "         SET status = 'de_verificat', updated_at = now(),", '             eroare = CASE WHEN status = '].join(NL))).toBe(true)
    expect(upd.endsWith([`       WHERE id = v_r.id AND ${COND_EXPIRAT};`, '      IF FOUND THEN v_inchise := v_inchise + 1; END IF;',
      '    EXCEPTION WHEN OTHERS THEN', '      v_refuzate := v_refuzate + 1;', "      IF v_refuzate <= 20 THEN v_ids := v_ids || ' ' || v_r.id; END IF;", '    END;', '  END LOOP;',
      '  IF v_refuzate > 0 THEN',
      "    RAISE WARNING '20270318a marketing_cron_tick: % incercari expirate NU au putut fi date omului (id:%), % inchise', v_refuzate, v_ids, v_inchise;",
      '  END IF;', ''].join(NL))).toBe(true)
    const faraTexte = upd.replace(/'[^']*'/g, "''")
    expect(faraTexte.match(/\bUPDATE\b/g)).toHaveLength(1)
    expect(faraTexte.match(/\bRAISE\b/g)).toHaveLength(1); expect(faraTexte).not.toMatch(/RAISE\s+(EXCEPTION|NOTICE)|SQLERRM/)
    expect(upd).not.toMatch(/\b(fb_\w+|publicare_incercare|publicat_\w+|aprobat_\w+|programat_\w+)\s*=/)
    // prefixul de azi (pana la conditie) ramane la inceputul conditiei noi
    expect(cond.startsWith(LINIA_VECHE.replace(' THEN RETURN; END IF;', NL))).toBe(true)
    // mesajele pentru om: nu se retrimite, ce are de facut; fara AI / unelte
    const mesaje = [...upd.matchAll(/THEN '([^']+)'|ELSE '([^']+)' END/g)].map(m => m[1] || m[2])
    expect(mesaje).toHaveLength(2)
    for (const m of mesaje) {
      expect(m).toMatch(/NU se retrimite/); expect(m).toContain('"Verifica acum"'); expect(m).toContain('"Nu a aparut pe pagina"')
      expect(m).not.toMatch(/\b(AI|Claude|Rocky|cron|edge)\b/)
    }
    // 2. conditia de azi (fara iesire), aceeasi iesire, exact cele doua conditii noi
    expect(cond.endsWith(' THEN RETURN; END IF;')).toBe(true)
    expect(cond.match(/AND NOT EXISTS/g)).toHaveLength(2)
    expect(cond).toContain("AND NOT EXISTS (SELECT 1 FROM public.marketing_postari WHERE status = 'in_procesare' AND publicare_inceput_la > now() - interval '25 hours')")
    expect(cond).toContain("AND NOT EXISTS (SELECT 1 FROM public.marketing_postari WHERE status = 'in_publicare' AND publicare_inceput_la < now() - interval '15 minutes'")
    expect(cond).toContain("AND publicare_inceput_la > now() - interval '25 hours') THEN RETURN; END IF;")
    // nimic altceva: nicio alta scriere, niciun alt apel, niciun RAISE (secretul nu ajunge in mesaje)
    expect(faraComentarii(cond)).not.toMatch(/\b(INSERT|UPDATE|DELETE|RAISE|EXECUTE|PERFORM)\b/i)
    expect(upd).not.toMatch(/\b(INSERT|DELETE|EXECUTE|PERFORM|vault|net\.)\b/i)
  })
  it('amprentele din migrare, revenire si proba de clona = cele calculate din corpuri', () => {
    const c = (t, nume) => { const m = fara(t).match(new RegExp(`${nume} CONSTANT text := '([0-9a-f]{32})'`, 'g')); return m }
    expect(c(MIG, 'c_vechi')).toEqual([`c_vechi CONSTANT text := '${md5(VECHI)}'`])
    expect(c(MIG, 'c_nou')).toEqual([`c_nou CONSTANT text := '${md5(NOU)}'`])
    expect(c(REV, 'c_nou')).toEqual([`c_nou CONSTANT text := '${md5(NOU)}'`])
    expect(c(REV, 'c_vechi')).toEqual([`c_vechi CONSTANT text := '${md5(VECHI)}'`])
    expect(c(CLONA, 'c_nou')).toEqual([`c_nou CONSTANT text := '${md5(NOU)}'`])
  })
  it('antetul functiei repeta exact atributele de azi (DEFINER, search_path) in migrare si revenire', () => {
    for (const t of [MIG, REV]) {
      expect(fara(t)).toContain(`${CREATE}\n    LANGUAGE plpgsql SECURITY DEFINER\n    SET search_path TO 'public', 'pg_temp'\n    AS $$`)
      expect(faraComentarii(fara(t))).not.toMatch(/\b(GRANT|REVOKE|ALTER FUNCTION|DROP)\b/)
    }
  })
})

describe('20270318a: o singura regula (SQL = meta-publish/acces.ts)', () => {
  it('pragul in_publicare = INCERCARE_BLOCATA_MS; plafonul = PROCESARE_PLAFON_MS + CEAS_REZERVA_MS', () => {
    expect(INCERCARE_BLOCATA_MS).toBe(15 * 60 * 1000)
    expect(PROCESARE_PLAFON_MS + CEAS_REZERVA_MS).toBe(25 * 3600 * 1000)
    const cod = faraComentarii(NOU)
    const intervale = [...cod.matchAll(/interval '(\d+) (minutes|hours)'/g)].map(m => +m[1] * (m[2] === 'hours' ? 3600e3 : 60e3))
    // inchiderea locala (25 h), apoi conditiile ceasului (in_procesare 25 h; in_publicare 15 min .. 25 h)
    const P = PROCESARE_PLAFON_MS + CEAS_REZERVA_MS
    expect(intervale).toEqual([P, P, P, INCERCARE_BLOCATA_MS, P])   // selectia + UPDATE-ul inchiderii, apoi conditiile ceasului
    // inchiderea (<=) si ceasul (>) se completeaza exact: la orice ora o incercare e fie inchisa, fie inca urmarita
    expect(cod).toContain("publicare_inceput_la <= now() - interval '25 hours';")
    // rezerva lasa cel putin 3 tick-uri de 10 minute intre trecerea la om si oprirea ceasului
    expect(CEAS_REZERVA_MS).toBeGreaterThanOrEqual(3 * 10 * 60 * 1000)
  })
  it('meta-publish citeste in_publicare cu .lt (strict), ca SQL-ul (<)', () => {
    const idx = fara(brut('supabase/functions/meta-publish/index.ts'))
    expect(idx).toContain(".eq('status', 'in_publicare').lt('publicare_inceput_la', limita)")
    expect(idx).toContain('const limita = new Date(Date.now() - INCERCARE_BLOCATA_MS).toISOString();')
  })
})

describe('20270318a: plafonul din meta-publish', () => {
  const t0 = Date.parse('2026-12-26T10:00:00+00:00')
  it('limita exacta: la 24 h fix nu, la 24 h + 1 ms da', () => {
    expect(procesareExpirata('2026-12-26T10:00:00+00:00', t0 + PROCESARE_PLAFON_MS)).toBe(false)
    expect(procesareExpirata('2026-12-26T10:00:00+00:00', t0 + PROCESARE_PLAFON_MS + 1)).toBe(true)
    expect(procesareExpirata('2026-12-26T10:00:00+00:00', t0 + 3600e3)).toBe(false)
    expect(procesareExpirata('2026-12-26T12:00:00+02:00', t0 + PROCESARE_PLAFON_MS + 1)).toBe(true)
  })
  it('data lipsa / de necitit / alt tip = peste plafon (decide omul)', () => {
    for (const v of [null, undefined, '', 'nu-e-data', 12345, {}, []]) expect(procesareExpirata(v, t0)).toBe(true)
    expect(procesareExpirata('2026-12-26T10:00:00+00:00', Number.NaN)).toBe(true)
  })
  it('mesajul pentru om: spune ca NU se retrimite si ce are de facut; fara AI / nume de unelte', () => {
    const m = mesajPlafonClip('Facebook încă îl prelucrează')
    expect(m).toContain('după 24 de ore'); expect(m).toContain('NU se retrimite'); expect(m).toContain('„Verifică acum”')
    expect(m).toContain('„Nu a apărut pe pagină”'); expect(m).toContain('Facebook încă îl prelucrează')
    expect(m).not.toMatch(/\b(AI|Claude|Rocky|cron|edge)\b/)
  })
})

describe('20270318a: forma pentru runner si perimetrul', () => {
  for (const [nume, t, marcaj] of [['migrare', MIG, '20270318a_marketing_cron_clipuri:'], ['revenire', REV, '20270318a_marketing_cron_clipuri_ROLLBACK:']]) {
    it(`${nume}: fara CR / BOM, ASCII, fara BEGIN / COMMIT, garda cu marcajul exact (inceput + final)`, () => {
      expect(t.includes(CR)).toBe(false)
      expect(/^[\x09\x0a\x20-\x7e]*$/.test(t)).toBe(true)
      expect(faraComentarii(t)).not.toMatch(/^\s*(BEGIN|COMMIT|ROLLBACK)\s*;/im)
      expect(t.split(`current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '${marcaj}' || txid_current()`).length - 1).toBe(2)
      expect(t).toContain('SET LOCAL search_path = public, pg_temp;')
      expect(t).toContain("PERFORM set_config('lock_timeout', '2000ms', true);")
    })
  }
  it('migrarea: antetul cu versiunea, NEAPLICAT, IZO_PORTI; atinge doar ceasul', () => {
    expect(MIG.startsWith('-- Version 20270318100000. NEAPLICAT.')).toBe(true)
    expect(REV.startsWith('-- REVENIRE 20270318a_marketing_cron_clipuri. Versiunea 20270318100001. NEAPLICAT.')).toBe(true)
    expect(MIG).toMatch(/^-- IZO_PORTI: /m)
    const cod = faraComentarii(MIG)
    expect(cod.match(/CREATE OR REPLACE FUNCTION public\./g)).toHaveLength(1)
    // in afara corpului functiei (care ruleaza doar la tick-uri): nicio scriere de date, nicio schimbare de schema / cron
    const faraCorp = faraComentarii(fara(MIG).replace(NOU, ''))
    expect(faraCorp).not.toMatch(/\b(CREATE TABLE|ALTER TABLE|CREATE POLICY|CREATE TRIGGER|cron\.schedule|cron\.job|INSERT INTO|UPDATE public|DELETE FROM)\b/i)
    expect(faraComentarii(NOU)).not.toMatch(/\b(CREATE|ALTER|DROP|GRANT|REVOKE|INSERT INTO|DELETE FROM|cron\.)\b/i)
  })
  it('proba de clona: tranzactie anulata, fara apelul real si fara citirea secretului real, ASCII, fara \\ir', () => {
    expect(CLONA.includes(CR)).toBe(false)
    expect(/^[\x09\x0a\x20-\x7e]*$/.test(CLONA)).toBe(true)
    const cod = faraComentarii(CLONA)
    expect(cod.trim().endsWith('ROLLBACK;')).toBe(true)
    expect(cod).toMatch(/^BEGIN;$/m)
    expect(cod).not.toMatch(/\\ir\b|^\s*COMMIT\s*;/m)
    expect(cod).not.toMatch(/public\.marketing_cron_tick\(\)\s*;|SELECT public\.marketing_cron_tick|PERFORM public\.marketing_cron_tick/)
    // vault apare doar in textul cautat (c_secret, intre ghilimele), nu intr-o citire executata
    expect(cod.split('FROM vault.').length - 1).toBe(1)
    expect(cod).toContain("c_secret CONSTANT text := 'SELECT decrypted_secret INTO s FROM vault.decrypted_secrets WHERE name = ''MARKETING_CRON_SECRET'' LIMIT 1;';")
    expect(cod).toContain("replace(replace(replace(v_corp, c_tabel, 'pg_temp.mk318_postari'), c_secret, 's := ''secret-proba'';'), c_http, 'PERFORM pg_temp.mk318_apel(')")
  })
})
