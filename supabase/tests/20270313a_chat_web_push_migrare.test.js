// Chat Web Gazpet, notificari Web Push (20270313a): verificari statice ale livrarii (fara baza de date).
// (1) Blocurile PIESE_CHAT v1 / AMPRENTA_CHAT v2 = cele din 20270312a (aceeasi definitie a "formei chat-ului", comparata cu amprenta salvata de
//     ea); identice in migrare si in revenire, la fel AMPRENTA_PUSH v1.
// (2) Forma pentru runner (scripts/livrare_migrare.sh + livrare_validator.py): fara CR / BOM / backslash, fara BEGIN / COMMIT, garda pe marcajul
//     exact, SET LOCAL search_path, ritualul portilor Izometrie (5 stampile + PRE / POST).
// (3) Ce creeaza migrarea = ce sterge revenirea (12 functii, 3 tabele, trigger-ul, jobul cron); drepturile declarate; DEFINER cu search_path
//     fix; trigger-ul nu blocheaza niciodata mesajul (sub-bloc cu EXCEPTION, lock_timeout scurt); apelul spre edge = proiectul, antetul secret.
// Comportamentul pe BD: supabase/tests/pglite/20270313a_chat_web_push_local.mjs + supabase/tests/20270313a_chat_web_push.test.sql.
import { describe, it, expect } from 'vitest'
import { readFileSync, existsSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const brut = p => readFileSync(new URL('../../' + p, import.meta.url), 'utf8')
const F_MIG = 'supabase/migrations/20270313a_chat_web_push.sql', F_REV = 'supabase/revenire/20270313a_chat_web_push_ROLLBACK.sql'
const MIG = brut(F_MIG), REV = brut(F_REV), MIG312 = brut('supabase/migrations/20270312a_chat_web_baza.sql')
const NL = String.fromCharCode(10), BS = String.fromCharCode(92), CR = String.fromCharCode(13)
// corpul blocului, fara prima linie (antetul "-- >>> NUME ..." poate spune de unde e copiat)
const bloc = (t, nume) => {
  const a = t.indexOf(`-- >>> ${nume}`), b = t.indexOf(`-- <<< ${nume}`)
  if (a < 0 || b < a) throw new Error('bloc lipsa ' + nume)
  return t.slice(t.indexOf(NL, a), b)
}
const FUNCTII = ['fn_chat_push_destinatar(bigint, uuid, uuid)', 'fn_chat_push_prenume(text)', 'fn_chat_push_necitite(uuid)', 'fn_chat_push_continut(bigint, uuid)',
  'fn_chat_push_cheama(text)', 'trg_chat_push_mesaj_nou()', 'fn_chat_push_aboneaza(text, text, text, text)', 'fn_chat_push_setari(boolean)',
  'fn_chat_push_proba(text)', 'fn_chat_push_preia(uuid, integer, text)', 'fn_chat_push_rezultate(uuid, jsonb)', 'fn_chat_push_plasa()',
  'fn_chat_push_motiv(bigint, text)', 'fn_chat_push_verifica(uuid, bigint, text)', 'fn_chat_push_proba_expirat(bigint, timestamptz)']
const antet = nume => { const i = MIG.indexOf(`CREATE FUNCTION public.${nume}(`); if (i < 0) throw new Error('lipsa ' + nume); return MIG.slice(i, MIG.indexOf(' AS $fn$', i) + 1) }
const corp = nume => { const i = MIG.indexOf(`CREATE FUNCTION public.${nume}(`); const a = MIG.indexOf('AS $fn$', i) + 7; return MIG.slice(a, MIG.indexOf('$fn$;', a)) }

describe('20270313a chat push: blocuri', () => {
  it('PIESE_CHAT v1 / AMPRENTA_CHAT v2 = cele din 20270312a, in migrare si in revenire', () => {
    for (const b of ['PIESE_CHAT v1', 'AMPRENTA_CHAT v2']) {
      expect(bloc(MIG, b), b).toBe(bloc(MIG312, b))
      expect(bloc(REV, b), b).toBe(bloc(MIG312, b))
    }
  })
  it('AMPRENTA_PUSH v1 identic in migrare si revenire; acopera tabelele, trigger-ul, functiile (definitia completa) si jobul cron', () => {
    const b = bloc(MIG, 'AMPRENTA_PUSH v1')
    expect(bloc(REV, 'AMPRENTA_PUSH v1')).toBe(b)
    expect(b).toContain("c.relname ~ '^chat_push_(abonamente|setari|coada)(_id_seq)?$'")
    expect(b).toContain("t.tgname LIKE 'tg_chat_push%'")
    expect(b).toContain('md5(pg_get_functiondef(p.oid))')
    expect(b).toContain("p.proname ~ '^(fn_chat_push_|trg_chat_push_)'")
    expect(b).toContain('cron.job')
    // comentariul cozii (unde se scrie amprenta) NU intra in amprenta
    expect(b).not.toContain('obj_description')
  })
})

describe('20270313a chat push: forma pentru runner', () => {
  for (const [f, t, marcaj] of [[F_MIG, MIG, '20270313a_chat_web_push:'], [F_REV, REV, '20270313a_chat_web_push_ROLLBACK:']]) {
    it(`${f}: fara CR / BOM / backslash, garda cu marcajul exact, fara instructiuni de tranzactie, portile Izometrie`, () => {
      expect(t.includes(CR)).toBe(false)
      expect(t.charCodeAt(0)).not.toBe(0xfeff)
      expect(t.includes(BS)).toBe(false)
      expect(t).toContain(`IS DISTINCT FROM '${marcaj}' || txid_current() THEN`)
      expect(t.split(NL).filter(l => /^SET /.test(l))).toEqual(['SET LOCAL search_path = public, pg_temp;'])
      const sus = t.replace(/\$(\w*)\$[\s\S]*?\$\1\$/g, '').split(NL).filter(l => !/^\s*--/.test(l)).join(NL)
      expect(sus).not.toMatch(/(^|;)\s*(BEGIN|COMMIT|ROLLBACK|START TRANSACTION|END)\s*;/im)
      for (const p of ['porti', 'porti_e3', 'porti_e3b', 'porti_e4', 'porti_e4b']) {
        const fn = p === 'porti' ? 'fn_izo_porti_definitii' : `fn_izo_${p}_definitii`
        expect(t).toContain(`EXECUTE format('COMMENT ON FUNCTION public.${fn}() IS %L', '${p}=' || public.${fn}());`)
      }
      expect(t.split('public.fn_izo_porti_lipsa() IS DISTINCT FROM').length - 1).toBe(2)
    })
  }
  it('antetul: versiunea din nume, NEAPLICAT', () => {
    expect(MIG.split(NL)[0]).toMatch(/^-- Version 20270313100000\. NEAPLICAT\./)
  })
})

describe('20270313a chat push: obiecte si drepturi', () => {
  it('migrarea creeaza exact cele 15 functii; revenirea le sterge pe toate, plus trigger-ul, tabelele si jobul cron', () => {
    const create = [...MIG.matchAll(/^CREATE FUNCTION public\.([a-z_]+)\(/gm)].map(m => m[1]).sort()
    expect(create).toEqual(FUNCTII.map(f => f.split('(')[0]).sort())
    for (const f of FUNCTII) expect(REV, f).toContain(`DROP FUNCTION public.${f};`)
    for (const t of ['chat_push_coada', 'chat_push_setari', 'chat_push_abonamente']) expect(REV).toContain(`DROP TABLE public.${t};`)
    expect(REV).toContain('DROP TRIGGER tg_chat_push_mesaj_nou ON public.chat_messages;')
    expect(REV).toContain("SELECT cron.unschedule('chat_push_plasa');")
    expect(MIG).toContain("SELECT cron.schedule('chat_push_plasa', '* * * * *', 'SELECT public.fn_chat_push_plasa()');")
  })
  it('revenirea refuza cand exista date in tabelele noi (L14)', () => {
    expect(REV).toMatch(/randuri in abonamente \/ setari \/ coada/)
  })
  it('drepturi: REVOKE de la toti; EXECUTE doar unde trebuie; tabelele: clientul doar SELECT / DELETE pe abonamentele lui si SELECT pe setarea lui', () => {
    expect(MIG).toContain('FROM PUBLIC, anon, authenticated, service_role;')
    expect(MIG.match(/^GRANT [^\n]*/gm)).toEqual([
      'GRANT SELECT, DELETE ON public.chat_push_abonamente TO authenticated;',
      'GRANT SELECT ON public.chat_push_setari TO authenticated;',
      'GRANT EXECUTE ON FUNCTION public.fn_chat_push_aboneaza(text, text, text, text), public.fn_chat_push_setari(boolean),',
      'GRANT EXECUTE ON FUNCTION public.fn_chat_push_preia(uuid, integer, text), public.fn_chat_push_rezultate(uuid, jsonb),'])
    expect(MIG).toContain('  public.fn_chat_push_proba(text), public.fn_chat_push_proba_expirat(bigint, timestamptz) TO authenticated;')
    expect(MIG).toContain('  public.fn_chat_push_verifica(uuid, bigint, text) TO service_role;')
    expect(MIG).toContain('  public.fn_chat_push_motiv(bigint, text), public.fn_chat_push_verifica(uuid, bigint, text), public.fn_chat_push_proba_expirat(bigint, timestamptz)\n  FROM PUBLIC, anon, authenticated, service_role;')
    expect(MIG).toContain('CREATE POLICY chat_push_abonamente_citire ON public.chat_push_abonamente FOR SELECT TO authenticated USING (user_id = auth.uid());')
    expect(MIG).toContain('CREATE POLICY chat_push_abonamente_stergere ON public.chat_push_abonamente FOR DELETE TO authenticated USING (user_id = auth.uid());')
    expect(MIG).toContain('CREATE POLICY chat_push_setari_citire ON public.chat_push_setari FOR SELECT TO authenticated USING (user_id = auth.uid());')
    expect(MIG.match(/^CREATE POLICY/gm)).toHaveLength(3)
    for (const t of ['chat_push_abonamente', 'chat_push_setari', 'chat_push_coada']) expect(MIG).toContain(`ALTER TABLE public.${t} ENABLE ROW LEVEL SECURITY;`)
  })
  it('functiile DEFINER au search_path fix; identitatea clientului din auth.uid(), niciodata din parametri (L01)', () => {
    for (const f of FUNCTII) {
      const n = f.split('(')[0]
      if (n === 'fn_chat_push_prenume') { expect(antet(n)).toContain('IMMUTABLE SET search_path = public, pg_temp'); continue }
      expect(antet(n), n).toMatch(/SECURITY DEFINER SET search_path = public, pg_temp( SET lock_timeout = '(200ms|2s)')? $/)
    }
    for (const n of ['fn_chat_push_aboneaza', 'fn_chat_push_setari', 'fn_chat_push_proba', 'fn_chat_push_proba_expirat']) {
      expect(corp(n), n).toContain('v_uid uuid := auth.uid();')
      expect(antet(n), n).not.toMatch(/p_user|p_uid/)
    }
  })
  it('trigger-ul: pe instructiune, sarcinile in aceeasi tranzactie, orice eroare prinsa (mesajul se scrie oricum), lock_timeout 200 ms', () => {
    expect(MIG).toContain('CREATE TRIGGER tg_chat_push_mesaj_nou AFTER INSERT ON public.chat_messages REFERENCING NEW TABLE AS noi\n  FOR EACH STATEMENT EXECUTE FUNCTION public.trg_chat_push_mesaj_nou();')
    expect(antet('trg_chat_push_mesaj_nou')).toContain("SET lock_timeout = '200ms'")
    const c = corp('trg_chat_push_mesaj_nou')
    expect(c).toContain('  EXCEPTION WHEN OTHERS THEN')
    expect(c).toContain('ON CONFLICT (mesaj_id, abonament_id) DO NOTHING;')
    // avertismentul nu cuprinde textul erorii (poate contine date), doar codul
    expect(c).toContain("RAISE WARNING 'chat_push: notificarea nu s-a pus in coada (%)', SQLSTATE;")
    expect(c).not.toContain('SQLERRM')
    // apelul spre edge in ALT sub-bloc, dupa cel al cozii: daca pica, sarcinile raman (le ia plasa)
    const coada = c.indexOf('INSERT INTO public.chat_push_coada'), primulEnd = c.indexOf('  END;', coada), apel = c.indexOf("PERFORM public.fn_chat_push_cheama('mesaj');")
    expect(coada).toBeGreaterThan(0)
    expect(apel).toBeGreaterThan(primulEnd)
    expect(c.slice(apel)).toContain("RAISE WARNING 'chat_push: apelul spre edge ramane pe plasa (%)', SQLSTATE;")
  })
  it('apelul spre edge: URL-ul proiectului, antetul secret din Vault CHAT_PUSH_SECRET, doar cele doua moduri', () => {
    const c = corp('fn_chat_push_cheama')
    expect(c).toContain("url := 'https://dxczwkbciseqniprspcu.supabase.co/functions/v1/chat-push'")
    expect(c).toContain("'x-chat-push-secret', v_secret")
    expect(c).toContain("WHERE s.name = 'CHAT_PUSH_SECRET'")
    expect(c).toContain("p_mod NOT IN ('mesaj', 'plasa')")
    expect(MIG.match(/net\.http_post\(/g)).toHaveLength(2)   // pre (verificarea semnaturii) + apelul
  })
  it('continutul: implicit FARA textul mesajului; textul doar cu setarea arata_text', () => {
    const c = corp('fn_chat_push_continut')
    expect(c).toContain("ELSE 'Mesaj nou de la ' || public.fn_chat_push_prenume(p.name) END")
    expect(c).toContain('WHEN coalesce(s.arata_text, false)')
    expect(MIG).toContain('arata_text boolean NOT NULL DEFAULT false,')
  })
  it('reluarile: cel mult 5 incercari, pauze 30 s / 2 / 10 / 30 / 60 min, Retry-After cel mult 1 ora', () => {
    expect(corp('fn_chat_push_rezultate')).toContain('ARRAY[30, 120, 600, 1800, 3600]')
    expect(corp('fn_chat_push_rezultate')).toContain("least((e ->> 'reia_dupa_s')::integer, 3600)")
    expect(corp('fn_chat_push_rezultate')).toContain("v_rez = 'reia' AND v_inc < 5")
    expect(corp('fn_chat_push_preia')).toContain("CASE WHEN y.incercari >= 5 THEN 'prea_multe_incercari' ELSE public.fn_chat_push_motiv(y.id, p_cheie) END")
    expect(corp('fn_chat_push_preia')).toContain('AND q.incercari < 5')
    expect(corp('fn_chat_push_preia')).toContain('FOR UPDATE OF q SKIP LOCKED')
  })
  it('dovada 404 / 410: plasa sterge abonamentele INAINTEA cozii si nu curata o dovada inca valabila; proba marcheaza doar versiunea testata', () => {
    const p = corp('fn_chat_push_plasa')
    expect(p.indexOf('DELETE FROM public.chat_push_abonamente')).toBeLessThan(p.indexOf('DELETE FROM public.chat_push_coada'))
    expect(p).toContain("AND NOT (q.stare = 'esuat' AND q.rezultat = 'abonament_expirat'")
    expect(corp('fn_chat_push_proba_expirat')).toContain('WHERE a.id = p_id AND a.user_id = v_uid AND a.actualizat_la = p_versiune;')
  })
})

// validatorul real al runner-ului (daca exista Python pe masina); iesirea in UTF-8 (consola Windows pica pe diacritice)
const py = ['python3', 'python'].find(p => { try { return spawnSync(p, ['--version'], { encoding: 'utf8' }).status === 0 } catch { return false } })
const VALIDATOR = fileURLToPath(new URL('../../scripts/livrare_validator.py', import.meta.url))
describe.skipIf(!py || !existsSync(VALIDATOR))('20270313a chat push: validatorul runner-ului', () => {
  it('migrarea si revenirea trec validatorul (fara plafon)', () => {
    for (const f of [F_MIG, F_REV]) {
      const r = spawnSync(py, [VALIDATOR, fileURLToPath(new URL('../../' + f, import.meta.url)), 'reg_0123456789abcdef', '--fara-plafon'],
        { encoding: 'utf8', env: { ...process.env, PYTHONIOENCODING: 'utf-8', PYTHONUTF8: '1' } })
      expect(r.status, f + ': ' + r.stdout + r.stderr).toBe(0)
    }
  })
})

// scriptul de clona (il ruleaza coordonatoarea): sintaxa bash + pasii de concurenta ceruti la review
const F_CLONA = 'supabase/tests/20270313a_chat_web_push_clona.sh', CLONA = brut(F_CLONA)
const bash = (() => { try { return spawnSync('bash', ['--version'], { encoding: 'utf8' }).status === 0 } catch { return false } })()
describe('20270313a chat push: scriptul de clona', () => {
  it.skipIf(!bash)('bash -n trece', () => {
    const r = spawnSync('bash', ['-n', fileURLToPath(new URL('../../' + F_CLONA, import.meta.url))], { encoding: 'utf8' })
    expect(r.status, r.stderr).toBe(0)
  })
  it('2b pe sarcini COMISE: A ia T1, B ia exact T2 fara asteptare, controlul 55P03 pe T1; plasa oprita si repornita', () => {
    expect(CLONA).toContain('cron.alter_job($JOB, active := false)')
    expect(CLONA).toContain('fn_chat_push_preia(gen_random_uuid(), 1, ')
    expect(CLONA).toContain('grep -qx "B_IA $T2"')
    expect(CLONA).toContain("grep -q '^PAS_CTL 55P03'")
    expect(CLONA.split('cron.alter_job($JOB, active := true)').length).toBe(3) // la 2c si in curatare
    expect(CLONA.indexOf('PLASA_OPRITA = 1 ]')).toBeLessThan(CLONA.indexOf('"$(run $R $VR)" = 0 ] && [ "$(aplicata)" = false ] && [ "$(stare)" = "$S0" ]; then'))
  })
  it('2c: 410 comis cat abonamentul e blocat, dovada in coada, plasa sterge abonamentul; urmele citesc abonamentele doar dupa aplicare', () => {
    expect(CLONA).toContain('B_FINAL=COMMIT b_ruleaza 2c')
    expect(CLONA).toContain('"true esuat/abonament_expirat"')
    expect(CLONA).toContain('SELECT public.fn_chat_push_plasa()')
    expect(CLONA).not.toMatch(/^urme\(\)[^\n]*chat_push_abonamente/m)
    expect(CLONA).toContain('case "$(aplicata)" in')
    expect(CLONA.includes(CR)).toBe(false)
    // dovada veche de 4 zile pastrata cat abonamentul e blocat, apoi folosita
    expect(CLONA).toContain("SET terminat_la = now() - interval '4 days' WHERE id = $T3")
    expect(CLONA).toContain('|| pica "2c: cu abonamentul blocat, plasa trebuia sa-l sara si sa pastreze dovada"')
  })
  it('curatarea fixture-urilor = fisierul SQL separat (rulat pe PGlite in t4), parametri prin setarile sesiunii, fara SQL lipit in EXECUTE', () => {
    expect(CLONA).toContain('-f "$F_CURATA"')
    expect(CLONA).toContain("set_config('c313a.ep', '$EP', false)")
    expect(CLONA).not.toMatch(/EXECUTE '[^']*\$UIDS/)
    const cur = brut('supabase/tests/20270313a_chat_web_push_clona_curata.sql')
    expect(cur).toContain("EXECUTE 'DELETE FROM public.chat_push_abonamente WHERE endpoint = $1' USING v_ep;")
    expect(cur).toContain("EXECUTE 'DELETE FROM public.chat_push_setari WHERE user_id = ANY ($1)' USING v_u;")
  })
})
