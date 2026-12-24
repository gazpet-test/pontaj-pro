// Chat Web Gazpet, lucrarea A (20270312a): verificari statice ale livrarii (fara baza de date).
// (1) Blocurile PIESE_CHAT / AMPRENTA_CHAT / DATE_CHAT identice octet cu octet in migrare si in revenire (aceeasi definitie a "formei").
// (2) Constantele: C_INAINTE si C_DUPA identice in migrare si in revenire; md5-urile corpurilor din C_DUPA = md5-ul corpurilor scrise in
//     migrare (o functie editata fara constante regenerate = vazuta aici, nu abia la aplicare); corpul de azi al fn_chat_mark_read (exportul,
//     cu spatiul de la final de rand) = constanta din migrare = cea din C_INAINTE = cea din revenire.
// (3) Forma fisierelor pentru runner (scripts/livrare_migrare.sh + livrare_validator.py): fara CR, fara BOM, fara backslash, fara BEGIN / COMMIT,
//     garda pe marcajul cu numele exact, SET LOCAL search_path in forma acceptata; ritualul portilor Izometrie (cele 5 stampile + PRE / POST).
// Comportamentul pe BD (roluri, mesaje, membri, fisiere, revenire, mutanti): supabase/tests/pglite/20270312a_chat_web_local.mjs + supabase/tests/20270312a_chat_web.test.sql.
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'

const brut = p => readFileSync(new URL('../../' + p, import.meta.url), 'utf8')
const F_MIG = 'supabase/migrations/20270312a_chat_web_baza.sql', F_REV = 'supabase/revenire/20270312a_chat_web_baza_ROLLBACK.sql'
const MIG = brut(F_MIG), REV = brut(F_REV)
const NL = String.fromCharCode(10), BS = String.fromCharCode(92), CR = String.fromCharCode(13)
const md5 = s => createHash('md5').update(s, 'utf8').digest('hex')
const bloc = (t, nume) => {
  const a = t.indexOf(`-- >>> ${nume}`), b = t.indexOf(`-- <<< ${nume}`)
  if (a < 0 || b < a) throw new Error('bloc lipsa ' + nume)
  return t.slice(t.indexOf(NL, a), b)
}
const constanta = (t, nume) => {
  const a = t.indexOf(`${nume} CONSTANT jsonb := '`)
  if (a < 0) throw new Error('constanta lipsa ' + nume)
  const s = a + `${nume} CONSTANT jsonb := '`.length
  return JSON.parse(t.slice(s, t.indexOf(`}';`, s) + 1).replace(/''/g, "'"))
}
// corpul unei functii noi din migrare (intre AS $fn$ si $fn$;)
const corpNou = nume => {
  const i = MIG.indexOf(`CREATE FUNCTION public.${nume}(`)
  if (i < 0) throw new Error('functie lipsa ' + nume)
  const a = MIG.indexOf('AS $fn$', i) + 'AS $fn$'.length
  return MIG.slice(a, MIG.indexOf('$fn$;', a))
}
const corpMarkReadNou = () => {
  const i = MIG.indexOf('CREATE OR REPLACE FUNCTION public.fn_chat_mark_read(p_chat_id bigint)')
  const a = MIG.indexOf('AS $function$', i) + 'AS $function$'.length
  return MIG.slice(a, MIG.indexOf('$function$;', a))
}
// corpul de azi (exportul productiei 24.12.2026): randul UPDATE se termina cu un spatiu
const CORP_AZI = [NL + 'BEGIN', '  UPDATE public.chat_members ', '  SET last_read_at = now()', '  WHERE chat_id = p_chat_id AND user_id = auth.uid();', 'END;', ''].join(NL)
const functii = c => Object.fromEntries(c.functii.split(/,(?=[a-z_]+\()/).map(x => { const [sem, h] = x.split(':'); return [sem, h] }))

describe('20270312a chat web: blocuri si constante', () => {
  it('PIESE / AMPRENTA / DATE identice in migrare si revenire', () => {
    for (const b of ['PIESE_CHAT v1', 'AMPRENTA_CHAT v1', 'DATE_CHAT v1']) expect(bloc(REV, b)).toBe(bloc(MIG, b))
  })
  it('C_INAINTE si C_DUPA identice in migrare si revenire, cu aceleasi chei', () => {
    expect(constanta(REV, 'c_inainte')).toEqual(constanta(MIG, 'c_inainte'))
    expect(constanta(REV, 'c_dupa')).toEqual(constanta(MIG, 'c_dupa'))
    const chei = ['bucket', 'coloane', 'constrangeri', 'functii', 'indecsi', 'politici', 'triggere', 'vedere']
    expect(Object.keys(constanta(MIG, 'c_inainte')).sort()).toEqual(chei)
    expect(Object.keys(constanta(MIG, 'c_dupa')).sort()).toEqual(chei)
  })
  it('md5-urile din C_DUPA = corpurile scrise in migrare', () => {
    const f = functii(constanta(MIG, 'c_dupa'))
    for (const [sem, nume] of [['fn_chat_creeaza(text,text,text,uuid[])', 'fn_chat_creeaza'], ['fn_chat_imagine_permis(text,text,text)', 'fn_chat_imagine_permis'],
      ['fn_chat_membru_nou_verifica(bigint,uuid)', 'fn_chat_membru_nou_verifica'], ['fn_chat_utilizator_activ(uuid)', 'fn_chat_utilizator_activ'],
      ['trg_chat_members_garda()', 'trg_chat_members_garda'], ['trg_chat_messages_garda()', 'trg_chat_messages_garda']]) {
      expect(f[sem], sem).toBe(md5(corpNou(nume)))
    }
    expect(f['fn_chat_mark_read(bigint)']).toBe(md5(corpMarkReadNou()))
    // functiile de azi neatinse: acelasi md5 inainte si dupa
    const i = functii(constanta(MIG, 'c_inainte'))
    for (const sem of ['fn_chat_total_unread()', 'fn_chat_touch_on_message()', 'fn_enforce_max_3_admins()', 'fn_is_app_owner(uuid)', 'fn_is_chat_admin(bigint,uuid)', 'fn_is_chat_member(bigint,uuid)']) {
      expect(f[sem], sem).toBe(i[sem])
    }
  })
  it('corpul de azi al fn_chat_mark_read: exportul = constanta migrarii = C_INAINTE = revenirea', () => {
    const h = md5(CORP_AZI)
    expect(h).toBe('19081ee69be75e3949a3c6b1cfd23cb1')
    expect(MIG).toContain(`c_mark_read_vechi CONSTANT text := '${h}';`)
    expect(functii(constanta(MIG, 'c_inainte'))['fn_chat_mark_read(bigint)']).toBe(h)
    expect(REV).toContain(`IF md5(v_corp) <> '${h}' THEN`)
    // revenirea il construieste cu chr(32) la finalul randului UPDATE (un editor nu-l poate taia in tacere)
    expect(REV).toContain("|| '  UPDATE public.chat_members' || chr(32) || chr(10)")
  })
})

describe('20270312a chat web: forma pentru runner', () => {
  for (const [f, t, marcaj] of [[F_MIG, MIG, '20270312a_chat_web_baza:'], [F_REV, REV, '20270312a_chat_web_baza_ROLLBACK:']]) {
    it(`${f}: fara CR / BOM / backslash, garda cu marcajul exact`, () => {
      expect(t.includes(CR)).toBe(false)
      expect(t.charCodeAt(0)).not.toBe(0xfeff)
      expect(t.includes(BS)).toBe(false)
      expect(t).toContain(`IS DISTINCT FROM '${marcaj}' || txid_current() THEN`)
      expect(t.split(NL).filter(l => /^SET /.test(l))).toEqual(['SET LOCAL search_path = public, pg_temp;'])
      // la nivel superior (fara corpurile $tag$...$tag$ si fara comentarii): nicio instructiune de tranzactie
      const sus = t.replace(/\$(\w*)\$[\s\S]*?\$\1\$/g, '').split(NL).filter(l => !/^\s*--/.test(l)).join(NL)
      expect(sus).not.toMatch(/(^|;)\s*(BEGIN|COMMIT|ROLLBACK|START TRANSACTION|END)\s*;/im)
      // ritualul portilor Izometrie: cele 5 stampile calculate + PRE / POST
      for (const p of ['porti', 'porti_e3', 'porti_e3b', 'porti_e4', 'porti_e4b']) {
        const fn = p === 'porti' ? 'fn_izo_porti_definitii' : `fn_izo_${p}_definitii`
        expect(t).toContain(`EXECUTE format('COMMENT ON FUNCTION public.${fn}() IS %L', '${p}=' || public.${fn}());`)
      }
      expect(t.split('public.fn_izo_porti_lipsa() IS DISTINCT FROM').length - 1).toBe(2)
    })
  }
  it('drepturile functiilor noi: REVOKE de la toti, EXECUTE doar unde trebuie', () => {
    expect(MIG).toContain('FROM PUBLIC, anon, authenticated, service_role;')
    expect(MIG).toContain('GRANT EXECUTE ON FUNCTION public.fn_chat_creeaza(text, text, text, uuid[]), public.fn_chat_membru_nou_verifica(bigint, uuid) TO authenticated;')
    expect(MIG).toContain('GRANT EXECUTE ON FUNCTION public.fn_chat_imagine_permis(text, text, text) TO anon, authenticated;')
    expect(MIG.match(/GRANT EXECUTE/g)).toHaveLength(2)
    // functiile DEFINER: search_path fix
    for (const nume of ['fn_chat_creeaza', 'fn_chat_imagine_permis', 'fn_chat_membru_nou_verifica', 'fn_chat_utilizator_activ']) {
      const i = MIG.indexOf(`CREATE FUNCTION public.${nume}(`)
      expect(MIG.slice(i, MIG.indexOf('AS $fn$', i))).toMatch(/SECURITY DEFINER SET search_path = public, pg_temp (SET lock_timeout = '200ms' )?$/)
    }
  })
  it('L06: lacatul membrilor se ia FARA asteptare pe ambele cai (adaugare, promovare): ocupat = 55P03; nicio asteptare de lacat consultativ', () => {
    const g = corpNou('trg_chat_members_garda'), v = corpNou('fn_chat_membru_nou_verifica')
    const lacat = c => `hashtextextended('chat.membri:' || ${c}::text, 0)`
    expect(g).toContain(`AND NOT pg_try_advisory_xact_lock(${lacat('OLD.chat_id')}) THEN` + NL + "    RAISE EXCEPTION 'CHAT_MEMBRI_OCUPAT' USING ERRCODE = '55P03';")
    expect(v).toContain(`IF NOT pg_try_advisory_xact_lock(${lacat('p_chat_id')}) THEN` + NL + "    RAISE EXCEPTION 'CHAT_MEMBRI_OCUPAT' USING ERRCODE = '55P03';")
    // nicio forma care asteapta (pg_advisory_lock / pg_advisory_xact_lock / variantele shared) in tot fisierul migrarii
    expect(MIG).not.toMatch(/pg_advisory_(xact_)?lock(_shared)?\(/)
  })
  it('L06: fn_chat_creeaza nu asteapta lacate de cheie peste 200 ms (sub deadlock_timeout)', () => {
    const i = MIG.indexOf('CREATE FUNCTION public.fn_chat_creeaza(')
    expect(MIG.slice(i, MIG.indexOf('AS $fn$', i))).toMatch(/SECURITY DEFINER SET search_path = public, pg_temp SET lock_timeout = '200ms' $/)
  })
})
