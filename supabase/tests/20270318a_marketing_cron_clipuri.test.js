// Marketing (20270318a): verificari statice ale livrarii ceasului (fara baza de date).
// (1) Corpul nou = corpul de azi + adaugiri exacte (variabile, inchiderea locala rand cu rand cu FOR UPDATE SKIP LOCKED, conditia extinsa,
//     blocul apelului); liniile de azi VERBATIM; corpul de azi din revenire = exportul productiei (md5 independent, din dump); amprentele
//     din migrare / revenire / proba de clona = cele calculate din fisiere.
// (2) O singura regula: pragurile SQL = constantele din meta-publish/acces.ts (INCERCARE_BLOCATA_MS, CLIP_VERIFICARE_DEASA_MS,
//     CLIP_VERIFICARE_RARA_MS, INCERCARE_INCHIDERE_MS), selectia din index.ts si pragul din ecran (Marketing.jsx) le folosesc pe aceleasi.
// (3) clipVechi (ritmul rar / mesajul "de peste o zi"): limita exacta, data lipsa / de necitit = vechi.
// (4) Forma fisierelor pentru runner (fara CR / BOM / BEGIN / COMMIT, garda cu marcajul exact, ASCII) si perimetrul (ceasul + garda
//     codului cunoscut; fara secrete, fara apeluri reale in proba de clona; scriptul de concurenta doar pe schema lui de proba).
// (5) Textele pe care proba de clona si scriptul de concurenta le NUMARA in corpul instalat (tabela x5, secretul x1, apelul x1, selectia
//     FOR UPDATE SKIP LOCKED x1) apar exact de atatea ori in corpul nou (r5 Jakarinos P2: un text generic aparea si intr-un comentariu).
// (6) Garda codului cunoscut (r5 Jakarinos P1): functia trigger INVOKER cu conditia exacta si codul PT409 MARKETING_CLIP_CUNOSCUT,
//     trigger BEFORE UPDATE pe rand numit inaintea regulilor 20270315a, EXECUTE retras; revenirea le scoate exact pe ele; ecranul traduce codul.
// Comportamentul pe BD: supabase/tests/pglite/20270318a_marketing_cron_local.mjs + proba de clona + proba de concurenta (doua sesiuni).
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { CLIP_VERIFICARE_DEASA_MS, CLIP_VERIFICARE_RARA_MS, clipVechi, INCERCARE_BLOCATA_MS, INCERCARE_INCHIDERE_MS } from '../functions/meta-publish/acces.ts'
import { mesajBaza } from '../../src/marketing/marketingStari.js'

const brut = p => readFileSync(new URL('../../' + p, import.meta.url), 'utf8')
const NL = String.fromCharCode(10), CR = String.fromCharCode(13)
const fara = t => t.split(CR).join('')
const MIG = brut('supabase/migrations/20270318a_marketing_cron_clipuri.sql')
const REV = brut('supabase/revenire/20270318a_marketing_cron_clipuri_ROLLBACK.sql')
const CLONA = brut('supabase/tests/20270318a_marketing_cron_clipuri_clona.sql')
const CONCURENTA = brut('supabase/tests/20270318a_marketing_cron_clipuri_concurenta.sh')
const PGLITE = brut('supabase/tests/pglite/20270318a_marketing_cron_local.mjs')
const DENO = fara(brut('supabase/functions/meta-publish/p1_clip_test.ts'))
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
// garda codului cunoscut: functia trigger (corpul intre "AS $tg$" si "$tg$;"), REVOKE-ul si CREATE TRIGGER, exact cum sunt livrate
const CREATE_TG = 'CREATE FUNCTION public.fn_marketing_postari_clip_cunoscut() RETURNS trigger' + NL + 'LANGUAGE plpgsql SECURITY INVOKER SET search_path = public, pg_temp AS $tg$'
// (null daca lipseste sau apare de mai multe ori: testele de mai jos pica fiecare pe asertiunea lui, nu tot fisierul la incarcare)
const corpTg = t => { t = fara(t); const i = t.indexOf(CREATE_TG); if (i < 0 || t.indexOf(CREATE_TG, i + 1) >= 0) return null; const a = i + CREATE_TG.length; return t.slice(a, t.indexOf('$tg$;', a)) }
const CORP_TG = corpTg(MIG) ?? ''
const REVOKE_TG = 'REVOKE ALL ON FUNCTION public.fn_marketing_postari_clip_cunoscut() FROM PUBLIC, anon, authenticated, service_role;'
const TRIGGER_TG = 'CREATE TRIGGER trg_marketing_postari_clip_cunoscut BEFORE UPDATE ON public.marketing_postari' + NL + '  FOR EACH ROW EXECUTE FUNCTION public.fn_marketing_postari_clip_cunoscut();'
const apare = (t, s) => t.split(s).length - 1
// exportul productiei (dump-ul clonei 176, pg_dump): sursa independenta de fisierele acestui PR
const MD5_EXPORT = '0554897d02c068007c5a7783b5765004'
const LINIA_VECHE = "  IF NOT EXISTS (SELECT 1 FROM public.marketing_postari WHERE status = 'aprobata' AND programat_la IS NOT NULL AND programat_la <= now()) THEN RETURN; END IF;"
const EXPIRAT = "status = 'in_publicare' AND publicare_inceput_la <= now() - interval '25 hours'"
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
    // (b) inchiderea locala: DOAR incercarile 'in_publicare' de 25 h+, rand cu rand (ordinea id), FOR UPDATE SKIP LOCKED (un rand blocat de
    //     alta tranzactie e sarit, nu asteptat), fiecare in blocul lui; un refuz e numarat si raportat, nu anuleaza lotul
    expect(upd.startsWith(['  FOR v_r IN SELECT id FROM public.marketing_postari', `              WHERE ${EXPIRAT} ORDER BY id FOR UPDATE SKIP LOCKED LOOP`, '    BEGIN',
      '      UPDATE public.marketing_postari', "         SET status = 'de_verificat', updated_at = now(),", "             eroare = 'Publicarea s-a intrerupt"].join(NL))).toBe(true)
    expect(upd.endsWith([`       WHERE id = v_r.id AND ${EXPIRAT};`, '      IF FOUND THEN v_inchise := v_inchise + 1; END IF;',
      '    EXCEPTION WHEN OTHERS THEN', '      v_refuzate := v_refuzate + 1;', "      IF v_refuzate <= 20 THEN v_ids := v_ids || ' ' || v_r.id; END IF;", '    END;', '  END LOOP;',
      '  IF v_refuzate > 0 THEN',
      "    RAISE WARNING '20270318a marketing_cron_tick: % incercari expirate NU au putut fi date omului (id:%), % inchise', v_refuzate, v_ids, v_inchise;",
      '  END IF;', ''].join(NL))).toBe(true)
    const faraTexte = upd.replace(/'[^']*'/g, "''")
    expect(faraTexte.match(/\bUPDATE\b/g)).toHaveLength(2)   // FOR UPDATE SKIP LOCKED + UPDATE-ul
    expect(faraTexte.match(/FOR UPDATE SKIP LOCKED/g)).toHaveLength(1); expect(faraTexte).not.toMatch(/FOR UPDATE(?! SKIP LOCKED)|NOWAIT|FOR SHARE/)
    expect(faraTexte.match(/\bRAISE\b/g)).toHaveLength(1); expect(faraTexte).not.toMatch(/RAISE\s+(EXCEPTION|NOTICE)|SQLERRM/)
    expect(upd).not.toMatch(/\b(fb_\w+|publicare_incercare|publicat_\w+|aprobat_\w+|programat_\w+)\s*=/)
    expect(upd).not.toMatch(/in_procesare/)   // clipurile NU se inchid (r2 P1-01)
    // prefixul de azi (pana la conditie) ramane la inceputul conditiei noi
    expect(cond.startsWith(LINIA_VECHE.replace(' THEN RETURN; END IF;', NL))).toBe(true)
    // mesajul pentru om: nu se retrimite, ce are de facut; fara AI / unelte
    const mesaje = [...upd.matchAll(/eroare = '([^']+)'/g)].map(m => m[1])
    expect(mesaje).toHaveLength(1)
    expect(mesaje[0]).toMatch(/NU se retrimite/); expect(mesaje[0]).toContain('"Verifica acum"'); expect(mesaje[0]).toContain('"Nu a aparut pe pagina"')
    expect(mesaje[0]).not.toMatch(/\b(AI|Claude|Rocky|cron|edge)\b/)
    // 2. conditia de azi (fara iesire), aceeasi iesire, exact cele doua conditii noi (clipuri: prima zi SAU ultima verificare veche)
    expect(cond.endsWith(' THEN RETURN; END IF;')).toBe(true)
    expect(cond.match(/AND NOT EXISTS/g)).toHaveLength(2)
    expect(cond).toContain("AND NOT EXISTS (SELECT 1 FROM public.marketing_postari WHERE status = 'in_procesare'" + NL
      + "                       AND (publicare_inceput_la > now() - interval '24 hours' OR updated_at < now() - interval '6 hours'))")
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
    // functia trigger: aceeasi amprenta in migrare (post), revenire (garda) si proba de clona
    expect(CORP_TG).not.toBe('')
    for (const t of [MIG, REV, CLONA]) expect(c(t, 'c_tg_nou')).toEqual([`c_tg_nou CONSTANT text := '${md5(CORP_TG)}'`])
    // scriptul de concurenta ia amprenta din proba de clona (o singura sursa), nu o repeta
    expect(CONCURENTA).toContain("c_nou CONSTANT text := '")
    expect(fara(CONCURENTA)).not.toMatch(/[0-9a-f]{32}/)
  })
  it('antetul functiei repeta exact atributele de azi (DEFINER, search_path) in migrare si revenire; in afara gardei codului cunoscut niciun GRANT / REVOKE / DROP', () => {
    for (const t of [MIG, REV]) {
      expect(fara(t)).toContain(`${CREATE}\n    LANGUAGE plpgsql SECURITY DEFINER\n    SET search_path TO 'public', 'pg_temp'\n    AS $$`)
    }
    expect(faraComentarii(fara(MIG)).replace(REVOKE_TG, '')).not.toMatch(/\b(GRANT|REVOKE|ALTER FUNCTION|DROP)\b/)
    expect(faraComentarii(fara(REV)).replace('DROP TRIGGER trg_marketing_postari_clip_cunoscut ON public.marketing_postari;', '')
      .replace('DROP FUNCTION public.fn_marketing_postari_clip_cunoscut();', '')).not.toMatch(/\b(GRANT|REVOKE|ALTER FUNCTION|DROP)\b/)
  })
  it('textele numarate de proba de clona si de scriptul de concurenta apar in corpul nou exact de atatea ori (tabela 5, secretul 1, apelul 1, selectia 1)', () => {
    const c = (t, nume) => { const m = fara(t).match(new RegExp(`${nume} CONSTANT text := '((?:[^']|'')*)';`)); expect(m, `${nume} in fisier`).not.toBeNull(); return m[1].split("''").join("'") }
    for (const [t, nume] of [[CLONA, 'clona'], [CONCURENTA, 'concurenta']]) {
      const tabel = c(t, 'c_tabel'), secret = c(t, 'c_secret'), http = c(t, 'c_http')
      expect(tabel).toBe('public.marketing_postari'); expect(http).toBe('PERFORM net.http_post(')
      expect(secret).toBe("SELECT decrypted_secret INTO s FROM vault.decrypted_secrets WHERE name = 'MARKETING_CRON_SECRET' LIMIT 1;")
      expect(apare(NOU, tabel), `${nume}: tabela`).toBe(5); expect(apare(NOU, secret), `${nume}: secretul`).toBe(1); expect(apare(NOU, http), `${nume}: apelul`).toBe(1)
      // si in corpul de azi, cele trei texte exista (copia probei pleaca de la aceeasi forma)
      expect(apare(VECHI, secret)).toBe(1); expect(apare(VECHI, http)).toBe(1)
    }
    // selectia inchiderii: instructiunea exacta, o singura data (textul generic "FOR UPDATE SKIP LOCKED" apare si in comentariul din corp)
    const skip = c(CONCURENTA, 'c_skip')
    expect(skip).toBe('ORDER BY id FOR UPDATE SKIP LOCKED LOOP')
    expect(apare(NOU, skip)).toBe(1); expect(apare(NOU, 'FOR UPDATE SKIP LOCKED')).toBeGreaterThan(1)
    expect(fara(CLONA)).toContain(`position('${skip}' IN v_corp)`)
    expect(fara(CONCURENTA)).toContain("replace(v_corp, c_skip, 'ORDER BY id FOR UPDATE LOOP')")
    expect(fara(CONCURENTA)).toContain('/ length(c_skip) <> 1 THEN')
  })
})

describe('20270318a: garda codului cunoscut (trigger-ul din baza)', () => {
  it('functia trigger: INVOKER, search_path, conditia exacta (din client, de_verificat -> eroare, OLD.fb_video_id cunoscut) si codul PT409; nimic altceva', () => {
    expect(CORP_TG, 'functia trigger livrata exact o data in migrare').not.toBe('')
    const cod = faraComentarii(CORP_TG)
    expect(cod).toBe(['', 'BEGIN',
      "  IF current_user IN ('authenticated', 'anon') AND OLD.status = 'de_verificat' AND NEW.status = 'eroare' AND OLD.fb_video_id IS NOT NULL THEN",
      "    RAISE EXCEPTION 'MARKETING_CLIP_CUNOSCUT' USING ERRCODE = 'PT409';",
      '  END IF;', '  RETURN NEW;', 'END '].join(NL))
    expect(apare(fara(MIG), REVOKE_TG)).toBe(1); expect(apare(fara(MIG), TRIGGER_TG)).toBe(1)
    // ordinea de rulare: numele gardei inaintea regulilor 20270315a (alfabetic, C)
    expect('trg_marketing_postari_clip_cunoscut' < 'trg_marketing_postari_reguli').toBe(true)
    // postconditia o verifica (tgtype 19 = ROW + BEFORE + UPDATE, activ, fara WHEN / argumente) si revenirea o cere la fel
    for (const t of [MIG, REV, CLONA]) expect(fara(t)).toContain("t.tgtype = 19 AND t.tgenabled = 'O' AND t.tgqual IS NULL AND t.tgnargs = 0")
    expect(fara(MIG)).toContain(`'trg_marketing_postari_clip_cunoscut' COLLATE "C" >= 'trg_marketing_postari_reguli' COLLATE "C"`)
    // preconditia refuza daca functia / trigger-ul exista deja; revenirea le scoate exact pe ele
    expect(fara(MIG)).toContain('fn_marketing_postari_clip_cunoscut / trg_marketing_postari_clip_cunoscut exista deja - nimic schimbat')
    expect(fara(REV)).toContain('DROP TRIGGER trg_marketing_postari_clip_cunoscut ON public.marketing_postari;' + NL + 'DROP FUNCTION public.fn_marketing_postari_clip_cunoscut();')
  })
  it('ecranul traduce codul (mesajBaza), iar lamurirea trimite la „Verifica acum”', () => {
    const m = mesajBaza({ message: 'MARKETING_CLIP_CUNOSCUT' })
    expect(m).toMatch(/codul de la Facebook/); expect(m).toMatch(/Verific. acum/)
    expect(mesajBaza({ code: 'PT409', message: 'x', details: 'MARKETING_CLIP_CUNOSCUT' })).toBe(m)
    expect(m).not.toMatch(/\b(AI|Claude|Rocky)\b/)
  })
  it('aceeasi fixtura a postarii programate in proba PGlite (t7) si in testul handlerului (P2-05)', () => {
    const text = "'Postare programata (proba)'"
    expect(apare(PGLITE, text)).toBeGreaterThanOrEqual(1); expect(apare(DENO, text)).toBeGreaterThanOrEqual(1)
    expect(DENO).toContain("const FIXTURA_9100 = { id: 9100, tip: 'santier', site_id: 7, status: 'aprobata', text_postare: 'Postare programata (proba)', poze: ['r/1.jpg'],")
    expect(PGLITE).toContain("VALUES (9100, 'santier', 1, 'aprobata', 'Postare programata (proba)', '{r/1.jpg}', now() - interval '1 minute', '${APROBATOR}', '${APROBATOR}', now() - interval '1 hour')")
    expect(PGLITE).toContain("fn_marketing_poate_aproba('${APROBATOR}') AS apr, public.fn_marketing_santier_postabil(1) AS post")
  })
})

describe('20270318a: o singura regula (SQL = meta-publish/acces.ts = index.ts = ecran)', () => {
  it('pragurile din corp, in ordine: inchiderea (25 h, selectie + UPDATE), clipurile (24 h des, 6 h rar), incercarile (15 min .. 25 h)', () => {
    expect(INCERCARE_BLOCATA_MS).toBe(15 * 60 * 1000)
    expect(CLIP_VERIFICARE_DEASA_MS).toBe(24 * 3600 * 1000)
    expect(CLIP_VERIFICARE_RARA_MS).toBe(6 * 3600 * 1000)
    expect(INCERCARE_INCHIDERE_MS).toBe(25 * 3600 * 1000)
    const cod = faraComentarii(NOU)
    const intervale = [...cod.matchAll(/interval '(\d+) (minutes|hours)'/g)].map(m => +m[1] * (m[2] === 'hours' ? 3600e3 : 60e3))
    expect(intervale).toEqual([INCERCARE_INCHIDERE_MS, INCERCARE_INCHIDERE_MS, CLIP_VERIFICARE_DEASA_MS, CLIP_VERIFICARE_RARA_MS, INCERCARE_BLOCATA_MS, INCERCARE_INCHIDERE_MS])
    // inchiderea (<=) si ceasul (>) se completeaza exact: la orice ora o incercare e fie inchisa, fie inca urmarita
    expect(cod).toContain("publicare_inceput_la <= now() - interval '25 hours';")
    expect(cod).toContain("AND publicare_inceput_la > now() - interval '25 hours') THEN RETURN; END IF;")
    // o incercare e dusa la om de functie (15 min) cu mult inaintea inchiderii locale (25 h); verificarea rara e mai deasa decat prima zi
    expect(INCERCARE_INCHIDERE_MS).toBeGreaterThan(INCERCARE_BLOCATA_MS + 3 * 10 * 60 * 1000)
    expect(CLIP_VERIFICARE_RARA_MS).toBeLessThan(CLIP_VERIFICARE_DEASA_MS)
  })
  it('meta-publish selecteaza exact randurile ceasului: aceleasi constante, aceleasi comparatii stricte (.gt / .lt)', () => {
    const idx = fara(brut('supabase/functions/meta-publish/index.ts'))
    expect(idx).toContain('const limita = new Date(acumMs - INCERCARE_BLOCATA_MS).toISOString();')
    expect(idx).toContain('const limitaInchidere = new Date(acumMs - INCERCARE_INCHIDERE_MS).toISOString();')
    expect(idx).toContain('const limitaDeasa = new Date(acumMs - CLIP_VERIFICARE_DEASA_MS).toISOString();')
    expect(idx).toContain('const limitaRara = new Date(acumMs - CLIP_VERIFICARE_RARA_MS).toISOString();')
    expect(idx).toContain(".eq('status', 'in_procesare')" + NL + '          .or(`publicare_inceput_la.gt.${limitaDeasa},updated_at.lt.${limitaRara}`)')
    expect(idx).toContain(".eq('status', 'in_publicare').lt('publicare_inceput_la', limita).gt('publicare_inceput_la', limitaInchidere)")
    // niciun plafon care sa duca un clip "in prelucrare" la om (r2 P1-01): starea de_verificat se scrie doar pentru in_publicare
    //   (cele doua treceri la om: raspunsul neclar din publicaPost si incercarea 'in_publicare' blocata > 15 min)
    expect([...idx.matchAll(/status: 'de_verificat'/g)].length).toBe(2)
    expect(idx).toContain("cas('in_publicare', { status: 'de_verificat'")
    expect(idx).not.toMatch(/cas\('in_procesare', \{ status: 'de_verificat'|casClip\(\{ status: 'de_verificat'/)
    // ritmul rar / mesajul "de peste o zi" din acelasi prag
    expect(idx).toContain('clipVechi(ps.publicare_inceput_la, Date.now())')
  })
  it('ecranul foloseste acelasi prag (24 h) pentru „de peste o zi” si nu ofera „Nu a aparut” cand codul clipului e cunoscut', () => {
    const ui = fara(brut('src/Marketing.jsx'))
    expect(ui).toContain(`const CLIP_VERIFICARE_DEASA_MS = ${CLIP_VERIFICARE_DEASA_MS}`)
    expect(ui).toContain('acumMs - t > CLIP_VERIFICARE_DEASA_MS')
    expect(ui).toContain("p.status === 'de_verificat' && poateAproba && !p.fb_video_id && <button")
  })
})

describe('20270318a: clipVechi (ritmul rar si mesajul "de peste o zi")', () => {
  const t0 = Date.parse('2026-12-26T10:00:00+00:00')
  it('limita exacta: la 24 h fix nu, la 24 h + 1 ms da', () => {
    expect(clipVechi('2026-12-26T10:00:00+00:00', t0 + CLIP_VERIFICARE_DEASA_MS)).toBe(false)
    expect(clipVechi('2026-12-26T10:00:00+00:00', t0 + CLIP_VERIFICARE_DEASA_MS + 1)).toBe(true)
    expect(clipVechi('2026-12-26T10:00:00+00:00', t0 + 3600e3)).toBe(false)
    expect(clipVechi('2026-12-26T12:00:00+02:00', t0 + CLIP_VERIFICARE_DEASA_MS + 1)).toBe(true)
  })
  it('data lipsa / de necitit / alt tip = vechi (necunoscut nu inseamna proaspat)', () => {
    for (const v of [null, undefined, '', 'nu-e-data', 12345, {}, []]) expect(clipVechi(v, t0)).toBe(true)
    expect(clipVechi('2026-12-26T10:00:00+00:00', Number.NaN)).toBe(true)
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
  it('migrarea: antetul cu versiunea, NEAPLICAT, IZO_PORTI; atinge doar ceasul si garda codului cunoscut', () => {
    expect(MIG.startsWith('-- Version 20270318100000. NEAPLICAT.')).toBe(true)
    expect(REV.startsWith('-- REVENIRE 20270318a_marketing_cron_clipuri. Versiunea 20270318100001. NEAPLICAT.')).toBe(true)
    expect(MIG).toMatch(/^-- IZO_PORTI: /m)
    const cod = faraComentarii(MIG)
    expect(cod.match(/CREATE OR REPLACE FUNCTION public\./g)).toHaveLength(1)
    expect(cod.match(/CREATE FUNCTION public\./g)).toHaveLength(1)
    expect(cod.match(/CREATE TRIGGER/g)).toHaveLength(1)
    // in afara corpurilor (ceasul ruleaza doar la tick-uri, garda doar la scrieri) si a celor doua instructiuni ale gardei: nicio scriere
    // de date, nicio schimbare de schema / cron
    expect(CORP_TG).not.toBe('')
    const faraCorp = faraComentarii(fara(MIG).replace(NOU, '').replace(CORP_TG, '').replace(TRIGGER_TG, '').replace(REVOKE_TG, ''))
    expect(faraCorp).not.toMatch(/\b(CREATE TABLE|ALTER TABLE|CREATE POLICY|CREATE TRIGGER|cron\.schedule|cron\.job|INSERT INTO|UPDATE public|DELETE FROM)\b/i)
    expect(faraComentarii(NOU)).not.toMatch(/\b(CREATE|ALTER|DROP|GRANT|REVOKE|INSERT INTO|DELETE FROM|cron\.)\b/i)
    expect(faraComentarii(CORP_TG)).not.toMatch(/\b(CREATE|ALTER|DROP|GRANT|REVOKE|INSERT|UPDATE|DELETE|PERFORM|EXECUTE|SELECT)\b/i)
    // lock-ul pentru CREATE TRIGGER e anuntat in antet (L06) si limitat (lock_timeout)
    expect(MIG).toMatch(/CREATE TRIGGER ia SHARE ROW EXCLUSIVE pe marketing_postari/)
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
    expect(cod).toContain("position('ORDER BY id FOR UPDATE SKIP LOCKED LOOP' IN v_corp)")
  })
  it('proba de concurenta: doua sesiuni, doar schema ei de proba (stearsa la final), fara functia reala, fara secret, LF', () => {
    expect(CONCURENTA.includes(CR)).toBe(false)
    expect(CONCURENTA.startsWith('#!/usr/bin/env bash')).toBe(true)
    expect(CONCURENTA).toContain('set -euo pipefail'); expect(CONCURENTA).toContain('trap curata EXIT INT TERM')
    // schema de proba e a rularii (nume unic), creata inainte de a fi marcata pentru stergere, si doar ea e stearsa (r5 Jakarinos P2)
    expect(CONCURENTA).toContain('SCH="mk318_proba_$$_$(date +%s)"')
    expect(CONCURENTA).toContain('"${PSQL[@]}" -c "CREATE SCHEMA $SCH"' + NL + 'SCHEMA_CREATA=1')
    expect(CONCURENTA).toContain('"DROP SCHEMA IF EXISTS $SCH CASCADE"')
    expect(CONCURENTA).not.toMatch(/mk318_proba[^_]/)   // nicio referire la o schema cu nume fix
    expect(CONCURENTA).toContain(`IF v_sch !~ '^mk318_proba_[0-9]+_[0-9]+$' THEN RAISE EXCEPTION`)
    expect(fara(REV)).toContain('DROP TRIGGER ia ACCESS EXCLUSIVE pe marketing_postari')
    expect(CONCURENTA).not.toMatch(/SELECT public\.marketing_cron_tick|PERFORM public\.marketing_cron_tick/)
    expect(CONCURENTA.split('FROM vault.').length - 1).toBe(1)   // doar textul cautat in corp
    expect(CONCURENTA).not.toMatch(/net\.http_post\(\s*url/)   // apelul real nu e scris nicaieri
    expect(CONCURENTA).toContain("c_skip CONSTANT text := 'ORDER BY id FOR UPDATE SKIP LOCKED LOOP';")   // mutantul fara SKIP LOCKED trebuie sa astepte (55P03 / 57014)
    expect(CONCURENTA).toContain('55P03'); expect(CONCURENTA).toContain('57014')
    expect(CONCURENTA).toContain('PROBA_CONCURENTA_GATA')
    // nu scrie in tabela reala
    expect(CONCURENTA).not.toMatch(/(INSERT INTO|UPDATE|DELETE FROM)\s+public\.marketing_postari/)
    // curatenia nu tace: schema de proba e verificata ca a disparut, iar codul de iesire al rularii se pastreaza (fara "|| true" pe verdict)
    expect(CONCURENTA).toContain('local rc=$? ramasa')
    expect(CONCURENTA).toContain(`ramasa=$("\${PSQL[@]}" -At -c "SELECT count(*) FROM pg_namespace WHERE nspname = '$SCH'" 2>/dev/null || echo necunoscut)`)
    expect(CONCURENTA).toContain('[ "$rc" = 0 ] && rc=1'); expect(CONCURENTA).toContain('exit "$rc"'); expect(CONCURENTA).toContain('PROBA_CONCURENTA_ATENTIE')
  })
})
