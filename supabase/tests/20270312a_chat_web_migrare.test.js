// Chat Web Gazpet, lucrarea A (20270312a): verificari statice ale livrarii (fara baza de date).
// (1) Blocurile PIESE_CHAT / AMPRENTA_CHAT / DATE_CHAT identice octet cu octet in migrare si in revenire (aceeasi definitie a "formei").
// (2) Constantele: C_INAINTE si C_DUPA identice in migrare si in revenire; md5-urile corpurilor din C_DUPA = md5-ul corpurilor scrise in
//     migrare (o functie editata fara constante regenerate = vazuta aici, nu abia la aplicare). Functiile de azi: TOATE amprentele (C_INAINTE,
//     C_DUPA pentru cele neatinse, c_mark_read_vechi, DEF_CHAT) si definitia refacuta de revenire vin din fixture-ul cu definitiile EXACTE din
//     productie (supabase/tests/fixtures/20270312a_chat_functii_exact.txt, pg_get_functiondef in base64); scheletul de test le creeaza din
//     aceleasi randuri. (Defectul gasit la proba pe clona: exportul vechi, prin afisare text, pierduse spatiile de la final de rand.)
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
// cifrele intra in nume (fn_enforce_max_3_admins); o semnatura nedespartita = cheie lipsa, deci comparatiile de mai jos cer si cheile
const functii = c => Object.fromEntries(c.functii.split(/,(?=[a-z0-9_]+\()/).map(x => { const [sem, h] = x.split(':'); return [sem, h] }))
// definitiile EXACTE de azi: pg_get_functiondef din productie (exportul coordonatoarei 24.12.2026, octet cu octet, base64), copiate ca fixture
// (doar definitii de functii, fara date). Randul: <semnatura> <md5 corp fara CR> <are CR> <base64>
const F_FIX = 'supabase/tests/fixtures/20270312a_chat_functii_exact.txt', F_SCH = 'supabase/tests/20270312a_chat_web_schelet.sql'
const FIX_TEXT = brut(F_FIX), SCH = brut(F_SCH)
const FIX = FIX_TEXT.split(NL).filter(Boolean).map(l => {
  const [sem, h, cr, b64, ...rest] = l.split(' ')
  const def = Buffer.from(b64, 'base64').toString('utf8')
  // prosrc = textul dintre AS $function$ si $function$ (pg_get_functiondef)
  const m = /\nAS \$function\$([\s\S]*)\$function\$\n$/.exec(def)
  return { sem, h, cr, b64, rest, def, corp: m ? m[1] : null }
})
const EXACT = Object.fromEntries(FIX.map(x => [x.sem, x]))
const SEMN_AZI = ['fn_chat_mark_read(bigint)', 'fn_chat_total_unread()', 'fn_chat_touch_on_message()', 'fn_enforce_max_3_admins()', 'fn_is_app_owner(uuid)',
  'fn_is_chat_admin(bigint,uuid)', 'fn_is_chat_member(bigint,uuid)']
const NEATINSE = SEMN_AZI.filter(s => s !== 'fn_chat_mark_read(bigint)')

describe('20270312a chat web: definitiile exacte de azi (fixture)', () => {
  it('fixture-ul: 7 functii, fara CR, md5-ul corpului = cel calculat din definitie, base64 = definitia', () => {
    expect(FIX_TEXT.includes(CR)).toBe(false)
    expect(FIX.map(x => x.sem).sort()).toEqual([...SEMN_AZI].sort())
    for (const x of FIX) {
      expect(x.rest, x.sem).toEqual([])
      expect(x.cr, x.sem).toBe('false')
      expect(x.def.includes(CR), x.sem).toBe(false)
      expect(x.corp, x.sem).not.toBeNull()
      expect(md5(x.corp.split(CR).join('')), x.sem).toBe(x.h)
      expect(Buffer.from(x.def, 'utf8').toString('base64'), x.sem).toBe(x.b64)
      expect(x.def.startsWith('CREATE OR REPLACE FUNCTION public.' + x.sem.split('(')[0] + '('), x.sem).toBe(true)
    }
    // corpurile de productie au spatii la final de rand (de aici defectul exportului vechi, prin afisare text)
    for (const s of ['fn_chat_mark_read(bigint)', 'fn_chat_total_unread()', 'fn_enforce_max_3_admins()', 'fn_is_chat_admin(bigint,uuid)', 'fn_is_chat_member(bigint,uuid)']) {
      expect(/ \n/.test(EXACT[s].corp), s).toBe(true)
    }
  })
  it('C_INAINTE (migrare + revenire): md5-ul fiecarui corp de azi = fixture-ul', () => {
    for (const t of [MIG, REV]) {
      const f = functii(constanta(t, 'c_inainte'))
      expect(Object.keys(f).sort()).toEqual([...SEMN_AZI].sort())
      for (const s of SEMN_AZI) expect(f[s], s).toBe(EXACT[s].h)
    }
  })
  it('C_DUPA (migrare + revenire): functiile neatinse au md5-ul din fixture', () => {
    for (const t of [MIG, REV]) {
      const f = functii(constanta(t, 'c_dupa'))
      for (const s of NEATINSE) expect(f[s], s).toBe(EXACT[s].h)
    }
  })
  it('migrarea: c_mark_read_vechi = md5-ul corpului de azi din fixture', () => {
    expect(MIG).toContain(`c_mark_read_vechi CONSTANT text := '${EXACT['fn_chat_mark_read(bigint)'].h}';`)
  })
  it('DEF_CHAT (identic in migrare si revenire): constanta = md5(pg_get_functiondef) al fiecarei definitii din fixture, in ordinea C', () => {
    expect(bloc(REV, 'DEF_CHAT v1')).toBe(bloc(MIG, 'DEF_CHAT v1'))
    const b = bloc(MIG, 'DEF_CHAT v1')
    const lista = [...b.slice(b.indexOf('ARRAY[') + 6, b.indexOf(']::text[]')).matchAll(/'([^']*)'/g)].map(x => x[1])
    const asteptat = [...SEMN_AZI].sort((a, c) => (a < c ? -1 : a > c ? 1 : 0)).map(s => s + ':' + md5(EXACT[s].def))
    expect(lista).toEqual(asteptat)
  })
  it('revenirea reface fn_chat_mark_read din definitia exacta (acelasi base64, garda pe md5-ul definitiei)', () => {
    const x = EXACT['fn_chat_mark_read(bigint)']
    expect(REV).toContain(`v_def text := convert_from(decode('${x.b64}', 'base64'), 'UTF8');`)
    expect(REV).toContain(`IF md5(v_def) <> '${md5(x.def)}' THEN`)
    expect(REV).toContain('  EXECUTE v_def;')
    // POST: toate cele 7, octet cu octet
    expect(REV).toContain('IF pg_temp.chat_web_def() IS DISTINCT FROM pg_temp.chat_web_def_azi() THEN')
    expect(MIG).toContain('IF pg_temp.chat_web_def() IS DISTINCT FROM pg_temp.chat_web_def_azi() THEN')
  })
  it('scheletul: cele 7 functii vin din aceleasi randuri ale fixture-ului (nu scrise de mana)', () => {
    for (const x of FIX) expect(SCH, x.sem).toContain(`('${x.sem}', '${x.h}', '${x.b64}')`)
    expect(SCH.split(`convert_from(decode(x.b, 'base64'), 'UTF8') AS def FROM (VALUES`).length - 1).toBe(1)
    expect(SCH).toContain('OR pg_get_functiondef(to_regprocedure(' + "'public.' || r.sig)) IS DISTINCT FROM r.def THEN")
    for (const s of SEMN_AZI) expect(SCH, s).not.toContain('FUNCTION public.' + s.split('(')[0] + '(')
  })
})

describe('20270312a chat web: blocuri si constante', () => {
  it('PIESE / AMPRENTA / DATE / DEF identice in migrare si revenire', () => {
    for (const b of ['PIESE_CHAT v1', 'AMPRENTA_CHAT v2', 'DATE_CHAT v1', 'DEF_CHAT v1']) expect(bloc(REV, b)).toBe(bloc(MIG, b))
    // amprenta salvata de migrare (si ceruta de revenire) cuprinde definitia completa a TUTUROR functiilor chat-ului (antetul: COST etc.)
    expect(bloc(MIG, 'AMPRENTA_CHAT v2')).toContain(`(SELECT string_agg(p.oid::regprocedure::text || ':' || md5(pg_get_functiondef(p.oid)), ',' ORDER BY p.oid::regprocedure::text COLLATE "C")`)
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
      expect(f[sem], sem).toMatch(/^[0-9a-f]{32}$/)
      expect(f[sem], sem).toBe(i[sem])
    }
    expect(Object.keys(f)).toHaveLength(13)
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
