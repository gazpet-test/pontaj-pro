// Chat Web Gazpet, etapa 3 (20270327a: conversatii in doi, audio, notificarea la mentiune): verificari statice ale livrarii (fara baza de date).
// (1) Blocurile copiate (PIESE_CHAT / AMPRENTA_CHAT din 20270312a, AMPRENTA_PUSH din 20270313a, AMPRENTA_DOC din 20270314a) identice octet cu
//     octet cu sursa lor; toate blocurile identice in migrare si in revenire.
// (2) Forma pentru runner: fara CR / BOM / backslash, fara BEGIN / COMMIT, garda cu marcajul exact, un singur SET LOCAL, ritualul portilor.
// (3) Constantele generate (C_INAINTE / C_DUPA) si multimea "caracter de cuvant" (aceeasi ca in JS, pe versiunea Unicode a generatorului).
// (4) O singura definitie (L19): regula owner-ului, lista pozitiva (documente + audio = bucket), destinatarul push.
// (5) Drepturile exacte; revenirea scoate exact ce adauga migrarea si reface exact ce rescrie; identitatea doar din auth.uid() (L08).
// (6) Mentiunile: jumatatea JS a paritatii pe vectorii comuni (jumatatea SQL: proba PGlite t4 + testul SQL, sectiunea M).
// Comportamentul pe BD: supabase/tests/pglite/20270327a_chat_direct_audio_mentiuni_local.mjs + supabase/tests/20270327a_chat_direct_audio_mentiuni.test.sql.
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { CAZURI_TIP } from '../../src/chat/chatDocumente.cazuri.js'
import { mentioneaza } from '../../src/chat/chatMentiuni.js'

const brut = p => readFileSync(new URL('../../' + p, import.meta.url), 'utf8')
const F_MIG = 'supabase/migrations/20270327a_chat_direct_audio_mentiuni.sql', F_REV = 'supabase/revenire/20270327a_chat_direct_audio_mentiuni_ROLLBACK.sql'
const MIG = brut(F_MIG), REV = brut(F_REV)
const NL = String.fromCharCode(10), BS = String.fromCharCode(92), CR = String.fromCharCode(13)
const V = JSON.parse(brut('supabase/tests/fixtures/20270327a_chat_mentiuni_vectori.json'))
const AUDIO = JSON.parse(brut('supabase/tests/fixtures/20270327a_chat_audio_tipuri.json'))
const bloc = (t, nume) => {
  const a = t.indexOf(`-- >>> ${nume}`), b = t.indexOf(`-- <<< ${nume}`)
  if (a < 0 || b < a) throw new Error('bloc lipsa ' + nume)
  return t.slice(t.indexOf(NL, a), b)
}
const faraComentarii = t => t.split(NL).filter(l => !/^\s*--/.test(l)).join(NL)
const corp = (t, cap) => { const a = t.indexOf(cap); if (a < 0) throw new Error('lipsa ' + cap); return t.slice(a, t.indexOf('$fn$;', a)) }
const constanta = (t, nume) => {
  const a = t.indexOf(`${nume} CONSTANT jsonb := '`); if (a < 0) throw new Error('constanta lipsa ' + nume)
  const s = a + `${nume} CONSTANT jsonb := '`.length
  return JSON.parse(t.slice(s, t.indexOf("}';", s) + 1).replace(/''/g, "'"))
}

describe('20270327a: blocurile copiate si comune', () => {
  for (const [nume, sursa] of [['PIESE_CHAT v1', 'supabase/migrations/20270312a_chat_web_baza.sql'], ['AMPRENTA_CHAT v2', 'supabase/migrations/20270312a_chat_web_baza.sql'],
    ['AMPRENTA_PUSH v1', 'supabase/migrations/20270313a_chat_web_push.sql'], ['AMPRENTA_DOC v1', 'supabase/migrations/20270314a_chat_documente.sql']]) {
    it(`${nume} = copia exacta din ${sursa.split('/')[2]}`, () => {
      expect(bloc(MIG, nume)).toBe(bloc(brut(sursa).replace(/\r/g, ''), nume))
    })
  }
  for (const nume of ['PIESE_CHAT v1', 'AMPRENTA_CHAT v2', 'AMPRENTA_PUSH v1', 'AMPRENTA_DOC v1', 'AMPRENTA_ET3 v1', 'DATE_ET3 v1', 'DEF_ET3 v1']) {
    it(`${nume} identic in migrare si in revenire`, () => {
      expect(bloc(REV, nume)).toBe(bloc(MIG, nume))
      expect(bloc(MIG, nume).length).toBeGreaterThan(300)
    })
  }
  it('r2: FORMA_ET3 = PIESE_CHAT cu colatia C fixa pe FIECARE cheie de ordonare (rezultatul nu depinde de colatia bazei)', () => {
    const f = bloc(MIG, 'FORMA_ET3 v1'), p = bloc(MIG, 'PIESE_CHAT v1')
    const iF = f.indexOf('CREATE OR REPLACE FUNCTION pg_temp.chat_et3_forma()'), iP = p.indexOf('CREATE OR REPLACE FUNCTION pg_temp.chat_web_piese()')
    expect(iF).toBeGreaterThanOrEqual(0)
    expect(iP).toBeGreaterThanOrEqual(0)
    const corpF = f.slice(iF), corpP = p.slice(iP)
    expect(corpP.length).toBeGreaterThan(2000)
    expect(corpF.split(' COLLATE "C"').join('').replace('pg_temp.chat_et3_forma()', 'pg_temp.chat_web_piese()')).toBe(corpP)
    // fiecare ORDER BY din forma: toate cheile cu COLLATE "C"
    const orderBy = [...corpF.matchAll(/ORDER BY ([^)]*?)\)/g)].map(m => m[1])
    expect(orderBy.length).toBeGreaterThanOrEqual(7)
    for (const o of orderBy) for (const k of o.split(',')) expect(k.trim()).toMatch(/ COLLATE "C"$/)
    expect(REV).not.toContain('chat_et3_forma')
    // PRE si POST compara forma cu C_INAINTE / C_DUPA prin chat_et3_forma (nu prin chat_web_piese, care intra in amprenta 12a si ramane neschimbata)
    for (const d of ['$pre$', '$post$']) {
      const a = MIG.indexOf('DO ' + d), b = MIG.indexOf('END ' + d, a)
      expect(MIG.slice(a, b)).toContain('v := pg_temp.chat_et3_forma();')
      expect(MIG.slice(a, b)).not.toContain('chat_web_piese()')
    }
    expect(MIG).toContain('DROP FUNCTION pg_temp.chat_et3_forma();')
  })
  it('r2: in migrare, revenire si testul SQL, orice lista ordonata pe text comparata cu o valoare fixa are colatia C', () => {
    const T = brut('supabase/tests/20270327a_chat_direct_audio_mentiuni.test.sql')
    const fara = []
    for (const [f, t] of [[F_MIG, MIG], [F_REV, REV], ['test.sql', T]]) {
      // string_agg(... ORDER BY <chei>) : cheile pe text / name au COLLATE "C" (exceptii: blocurile copiate, cu amprente salvate pe productie)
      let x = t
      for (const b of ['PIESE_CHAT v1', 'AMPRENTA_CHAT v2', 'AMPRENTA_PUSH v1', 'AMPRENTA_DOC v1']) if (x.includes(`-- >>> ${b}`)) x = x.replace(bloc(x, b), '')
      for (const m of x.matchAll(/string_agg\([^;]*? ORDER BY ([^)]*?)\)/g)) {
        for (const k of m[1].split(',').map(s => s.trim())) {
          if (/^(i|m\.id|c\.id|d\.id|o\.id|x\.c|x\.ord|ord|n|\w+\.attnum|char_length\(.*)$/.test(k)) continue // chei numerice
          if (!/ COLLATE "C"$/.test(k)) fara.push(`${f}: ${k}`)
        }
      }
    }
    expect(fara).toEqual([])
  })
  it('AMPRENTA_ET3 nu depinde de OID-uri (fara trigger-ele interne ale cheilor externe)', () => {
    expect(bloc(MIG, 'AMPRENTA_ET3 v1')).toContain('AND NOT t.tgisinternal')
    expect(bloc(MIG, 'AMPRENTA_ET3 v1')).not.toMatch(/\boid::text|relfilenode/)
  })
})

describe('20270327a: forma pentru runner', () => {
  for (const [f, t, marcaj] of [[F_MIG, MIG, '20270327a_chat_direct_audio_mentiuni:'], [F_REV, REV, '20270327a_chat_direct_audio_mentiuni_ROLLBACK:']]) {
    it(`${f}: fara CR / BOM / backslash, garda cu marcajul exact, un SET LOCAL, fara tranzactii proprii, portile Izometrie`, () => {
      expect(t.includes(CR)).toBe(false)
      expect(t.charCodeAt(0)).not.toBe(0xfeff)
      expect(t.includes(BS)).toBe(false)
      expect(/[\u0000-\u0008\u000b-\u001f]/.test(t)).toBe(false)
      expect(t).toContain(`IS DISTINCT FROM '${marcaj}' || txid_current() THEN`)
      expect(t).toContain("IF current_setting('transaction_isolation') IS DISTINCT FROM 'read committed' THEN")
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
  for (const [f, t, cine] of [[F_MIG, MIG, '20270327a'], [F_REV, REV, '20270327a revenire']]) {
    it(`r2: ${f.split('/')[2]}: plafonul tranzactiei 15000 (forma exacta ceruta de validatorul runner-ului), verificat inaintea lacatelor`, () => {
      expect(t.split(NL).slice(0, 2).join(' ')).toMatch(/Runner:\s+(--\s+)?scripts\/livrare_migrare\.sh --plafon-tranzactie-ms 15000 /)
      const citire = "SELECT setting || '/' || source INTO v_plafon FROM pg_catalog.pg_settings WHERE name = 'transaction_timeout';"
      const cond = "IF v_plafon IS DISTINCT FROM '15000/session' OR current_setting('gazpet.plafon_tranzactie', true) IS DISTINCT FROM '15000:' || txid_current() THEN"
      expect(t.split(citire).length - 1).toBe(1)
      expect(t.split(cond).length - 1).toBe(1)
      expect(t.split('transaction_timeout').length - 1).toBe(1) // validatorul refuza orice alta mentiune
      expect(t).toContain(`RAISE EXCEPTION '${cine}: PLAFON_TRANZACTIE lipsa: % (cerut 15000/session pus de runner)', coalesce(v_plafon, 'lipsa');`)
      const lock = t.indexOf(NL + 'LOCK TABLE ')
      expect(lock).toBeGreaterThan(0)
      expect(t.indexOf(citire)).toBeLessThan(lock)
      expect(t.indexOf(cond)).toBeLessThan(t.indexOf('END $garda$'))
      // portile Izometrie "inainte" in garda, inaintea lacatelor (chat-ul nu sta blocat pe calculul lor); POST-ul ramane dupa schimbari
      const porti = t.indexOf('public.fn_izo_porti_lipsa() IS DISTINCT FROM')
      expect(porti).toBeGreaterThan(t.indexOf('DO $garda$'))
      expect(porti).toBeLessThan(t.indexOf('END $garda$'))
      expect(porti).toBeLessThan(lock)
      expect(t.lastIndexOf('public.fn_izo_porti_lipsa() IS DISTINCT FROM')).toBeGreaterThan(t.indexOf('DO $post$'))
    })
  }
  it('r3: LOCK_CHAT_MS porneste INAINTEA cererii lacatului (cu asteptarea lui) si spune ca nu e durata completa (LIVRARE_TIMP)', () => {
    const marcaj = "PERFORM set_config('gazpet.et3_lock_la', extract(epoch FROM clock_timestamp())::text, true);"
    expect(MIG.split(marcaj).length - 1).toBe(1)
    const m = MIG.indexOf(marcaj), lock = MIG.indexOf(NL + 'LOCK TABLE ')
    expect(m).toBeGreaterThan(MIG.indexOf('DO $garda$'))
    expect(m).toBeGreaterThan(MIG.indexOf('public.fn_izo_porti_lipsa() IS DISTINCT FROM')) // dupa verificarile garzii (un refuz nu masoara nimic)
    expect(m).toBeLessThan(MIG.indexOf('END $garda$'))
    expect(m).toBeLessThan(lock)
    // intre marcaj si primul LOCK TABLE: doar sfarsitul garzii si SET LOCAL (nimic care sa consume timp nemasurat)
    expect(MIG.slice(m + marcaj.length, lock).split(NL).map(l => l.trim()).filter(l => l && !l.startsWith('--'))).toEqual(['END $garda$;', 'SET LOCAL search_path = public, pg_temp;'])
    const notice = MIG.slice(MIG.indexOf("RAISE NOTICE 'LOCK_CHAT_MS %"), MIG.indexOf("PERFORM set_config('gazpet.et3_lock_la', '', true);"))
    expect(notice).toContain('NU e durata completa')
    expect(notice).toContain('LIVRARE_TIMP')
    expect(notice).toContain('cererea lacatului')
    expect(MIG.split(NL).slice(0, 12).join(NL)).toContain('NOTICE LIVRARE_TIMP al runner-ului')
  })
  it('L14 / L06: lock-urile inaintea verificarilor; revenirea cu NOWAIT', () => {
    const lockMig = MIG.indexOf('LOCK TABLE public.chat_messages, public.chat_members, public.internal_chats IN ACCESS EXCLUSIVE MODE;')
    expect(lockMig).toBeGreaterThan(0)
    expect(lockMig).toBeLessThan(MIG.indexOf('DO $pre$'))
    const locks = REV.split(NL).filter(l => /^LOCK TABLE/.test(l))
    expect(locks.length).toBeGreaterThanOrEqual(3)
    for (const l of locks) expect(l).toMatch(/ NOWAIT;$/)
    expect(REV.indexOf(locks[locks.length - 1])).toBeLessThan(REV.indexOf('DO $pre$'))
  })
})

describe('20270327a: constantele generate', () => {
  const CHEI = ['bucket', 'coloane', 'constrangeri', 'functii', 'indecsi', 'politici', 'triggere', 'vedere']
  it('C_INAINTE / C_DUPA: exact cele 8 piese ale chat-ului', () => {
    expect(Object.keys(constanta(MIG, 'c_inainte')).sort()).toEqual(CHEI)
    expect(Object.keys(constanta(MIG, 'c_dupa')).sort()).toEqual(CHEI)
  })
  it('C_DUPA: owner-ul doar prin fn_chat_owner_peste (cele 10 politici din piese), direct doar la crearea unui grup; trigger-ele noi', () => {
    const d = constanta(MIG, 'c_dupa'), i = constanta(MIG, 'c_inainte')
    expect(d.politici.split('fn_chat_owner_peste(').length - 1).toBe(11) // 10 politici ale celor 3 tabele, una cu USING + WITH CHECK (chat_documente_citire e in afara pieselor)
    expect(d.politici.split('fn_is_app_owner(').length - 1).toBe(1)
    expect(d.politici).toContain('internal_chats.chats_insert_owner:a:true:authenticated:-:(fn_is_app_owner(auth.uid()) AND (created_by = auth.uid()))')
    expect(i.politici.split('fn_chat_owner_peste(').length - 1).toBe(0)
    for (const t of ['tg_chat_direct_chats', 'tg_chat_direct_membri', 'tg_chat_direct_mesaj']) {
      expect(d.triggere).toContain(t)
      expect(i.triggere).not.toContain(t)
    }
    expect(d.coloane).toBe(i.coloane)
    expect(d.constrangeri).toBe(i.constrangeri)
    expect(d.vedere).toBe(i.vedere)
  })
  it('multimea "caracter de cuvant" = RE_CUVANT din JS pe planul de baza (aceeasi versiune Unicode ca generatorul)', () => {
    const m = MIG.match(/ascii\(p_c\) <@ '(\{[^']*\})'::int4multirange/)
    expect(m).not.toBeNull()
    const lit = m[1]
    expect(lit).toContain('[48,58)')
    expect(lit).toContain('[65,91)')
    expect(lit).toContain('[97,123)')
    for (const [, a, b] of lit.matchAll(/\[(\d+),(\d+)\)/g)) expect(+b <= 0xd800 || +a >= 0xe000).toBe(true) // fara surogati
    if (process.versions.unicode === '17.0') {
      const re = new RegExp('[' + BS + 'p{L}' + BS + 'p{N}' + BS + 'p{M}]', 'u')
      const r = []; let s = -1
      for (let c = 0; c <= 0x10000; c++) {
        const ok = c < 0x10000 && !(c >= 0xd800 && c <= 0xdfff) && re.test(String.fromCharCode(c))
        if (ok && s < 0) s = c
        if (!ok && s >= 0) { r.push(`[${s},${c})`); s = -1 }
      }
      expect(lit).toBe('{' + r.join(',') + '}')
    }
  })
})

describe('20270327a: o singura definitie (L19)', () => {
  const sql = faraComentarii(MIG)
  it('regula owner-ului: o functie, o linie; nicio politica ALTER-ata nu mai numeste fn_is_app_owner', () => {
    expect(corp(MIG, 'CREATE FUNCTION public.fn_chat_owner_peste(')).toContain('SELECT coalesce(public.fn_is_app_owner(p_user), false) AND NOT public.fn_chat_e_direct(p_chat_id)')
    const alter = [...sql.matchAll(/ALTER POLICY (\w+) ON public\.(\w+)([\s\S]*?);/g)]
    expect(alter).toHaveLength(11)
    for (const a of alter) {
      expect(a[3]).not.toMatch(/fn_is_app_owner|is_owner/)
      expect(a[3]).toContain('public.fn_chat_owner_peste(')
    }
    expect(corp(MIG, 'CREATE OR REPLACE FUNCTION public.fn_chat_imagine_permis(')).not.toContain('fn_is_app_owner')
    expect(corp(MIG, 'CREATE OR REPLACE FUNCTION public.fn_chatdoc_permis(')).not.toContain('fn_is_app_owner')
  })
  it('lista pozitiva = documentele de azi + audio din fisierul comun; bucket-ul = imaginea ei', () => {
    const din = [...corp(MIG, 'CREATE OR REPLACE FUNCTION public.fn_chatdoc_mime(').matchAll(/WHEN '(\w+)' THEN '([^']+)'/g)].map(m => [m[1], m[2]])
    const audio = AUDIO.tipuri.filter(x => x[1])
    expect(din).toEqual([...CAZURI_TIP.filter(x => x[1]), ...audio])
    expect(audio).toHaveLength(8)
    const adaugate = corp(MIG, 'DO $bucket$').match(/allowed_mime_types \|\| ARRAY\[([^\]]*)\]/)[1].match(/'[^']+'/g).map(s => s.slice(1, -1))
    expect([...adaugate].sort()).toEqual([...new Set(audio.map(x => x[1]))].sort())
    for (const [, , canonic] of AUDIO.inregistrare) expect(adaugate).toContain(canonic)
  })
  it('destinatarul push: o definitie; forma veche o cheama pe cea noua; coada / preluarea / continutul folosesc aceeasi mentiune', () => {
    expect(corp(MIG, 'CREATE OR REPLACE FUNCTION public.fn_chat_push_destinatar(p_chat_id bigint, p_user uuid, p_autor uuid)'))
      .toContain('SELECT public.fn_chat_push_destinatar(p_chat_id, p_user, p_autor, false)')
    expect(corp(MIG, 'CREATE OR REPLACE FUNCTION public.trg_chat_push_mesaj_nou(')).toContain('public.fn_chat_mentionati(n.chat_id, n.content)')
    expect(corp(MIG, 'CREATE OR REPLACE FUNCTION public.fn_chat_push_motiv(')).toContain('public.fn_chat_mentionati(m.chat_id, m.content)')
    expect(corp(MIG, 'CREATE OR REPLACE FUNCTION public.fn_chat_push_continut(')).toContain('public.fn_chat_mentionati(m.chat_id, m.content)')
    expect(corp(MIG, 'CREATE OR REPLACE FUNCTION public.fn_chat_push_continut(')).toContain("CASE WHEN x.mentionat THEN jsonb_build_object('me', true) ELSE '{}'::jsonb END")
  })
})

describe('20270327a: drepturile, revenirea, identitatea', () => {
  const sql = faraComentarii(MIG)
  const noi = [...sql.matchAll(/^CREATE FUNCTION public\.(\w+)\(/gm)].map(m => m[1]).sort()
  const rescrise = [...sql.matchAll(/^CREATE OR REPLACE FUNCTION public\.(\w+)\(/gm)].map(m => m[1]).sort()
  it('drepturile: REVOKE pe toate functiile noi; EXECUTE doar pe cele 5; tabelul fara drepturi', () => {
    const rev = sql.match(/REVOKE ALL ON FUNCTION ([\s\S]*?) FROM PUBLIC, anon, authenticated, service_role;/)[1]
    expect([...rev.matchAll(/public\.(\w+)\(/g)].map(m => m[1]).sort()).toEqual(noi)
    const grant = [...sql.matchAll(/GRANT EXECUTE ON FUNCTION ([\s\S]*?) TO (\w+);/g)]
    expect(grant.map(g => g[2])).toEqual(['authenticated', 'authenticated'])
    expect(grant.flatMap(g => [...g[1].matchAll(/public\.(\w+)\(/g)].map(m => m[1])).sort())
      .toEqual(['fn_chat_direct_deschide', 'fn_chat_directe_mele', 'fn_chat_e_direct', 'fn_chat_owner_peste', 'fn_chatdoc_trimite_vocal'])
    expect(sql.match(/GRANT /g)).toHaveLength(2)
    expect(sql).toContain('REVOKE ALL ON TABLE public.chat_directe FROM PUBLIC, anon, authenticated, service_role;')
    expect(sql).not.toMatch(/CREATE POLICY \w+ ON public\.chat_directe/)
  })
  it('functiile DEFINER au search_path fix; trigger-ele de garda INVOKER (ruleaza ca rolul instructiunii)', () => {
    for (const m of sql.matchAll(/^CREATE (?:OR REPLACE )?FUNCTION public\.(\w+)\([\s\S]*?AS \$fn\$/gm)) {
      if (/SECURITY DEFINER/.test(m[0])) expect(m[0]).toMatch(/SET search_path = public, pg_temp/)
    }
    for (const t of ['trg_chat_direct_chats', 'trg_chat_direct_membri']) expect(corp(MIG, `CREATE FUNCTION public.${t}(`)).toContain('SECURITY INVOKER')
  })
  it('revenirea scoate EXACT functiile noi si reface EXACT functiile rescrise (lista din DEF_ET3)', () => {
    const scoase = [...REV.matchAll(/^DROP FUNCTION public\.(\w+)\(/gm)].map(m => m[1]).sort()
    expect(scoase).toEqual(noi)
    const lista = bloc(MIG, 'DEF_ET3 v1').match(/ARRAY\[([\s\S]*?)\]::text\[\]/)[1].match(/'([^']+)'/g).map(s => s.slice(1, s.indexOf('(')))
    expect([...new Set(lista)].sort()).toEqual(rescrise)
    expect(rescrise).toHaveLength(10) // r2: + fn_is_chat_member, fn_is_chat_admin
    expect(rescrise).toEqual(expect.arrayContaining(['fn_is_chat_member', 'fn_is_chat_admin']))
    expect(REV).toContain('DROP TABLE public.chat_directe;')
    expect(REV).toContain('ALTER TABLE public.chat_documente DROP COLUMN vocal, DROP COLUMN durata_s;')
    for (const t of ['tg_chat_direct_mesaj ON public.chat_messages', 'tg_chat_direct_membri ON public.chat_members', 'tg_chat_direct_chats ON public.internal_chats']) {
      expect(REV).toContain(`DROP TRIGGER ${t};`)
    }
    const pm = [...faraComentarii(MIG).matchAll(/ALTER POLICY (\w+) ON/g)].map(m => m[1]).sort()
    const pr = [...faraComentarii(REV).matchAll(/ALTER POLICY (\w+) ON/g)].map(m => m[1]).sort()
    expect(pr).toEqual(pm)
  })
  it('revenirea refuza la date scrise dupa aplicare (L14) si la deriva', () => {
    for (const s of ['exista conversatii in doi', 'documente audio', 'fisiere audio', 'deriva']) expect(REV).toContain(s)
  })
  it('L08: identitatea doar din auth.uid(); p_user = celalalt, comparat cu apelantul', () => {
    expect(sql).not.toMatch(/request\.jwt|set_config\('request/)
    const d = corp(MIG, 'CREATE FUNCTION public.fn_chat_direct_deschide(')
    expect(d).toContain('v_uid uuid := auth.uid();')
    expect(d).toContain('IF p_user IS NULL OR p_user = v_uid THEN')
    expect(corp(MIG, 'CREATE FUNCTION public.fn_chatdoc_scrie(')).toContain('v_uid uuid := auth.uid();')
    expect(corp(MIG, 'CREATE FUNCTION public.fn_chat_directe_mele(')).toContain('v_uid uuid := auth.uid();')
  })
  it('L01 / L06: deschiderea ia lacatul perechii ordonate inaintea cautarii; un singur lacat consultativ nou', () => {
    const d = corp(MIG, 'CREATE FUNCTION public.fn_chat_direct_deschide(')
    const lacat = "PERFORM pg_advisory_xact_lock(hashtextextended('chat.direct:' || v_mic::text || ':' || v_mare::text, 0));"
    expect(d.split(lacat).length).toBe(2)
    expect(d.indexOf('v_mic := least(v_uid, p_user);')).toBeLessThan(d.indexOf(lacat))
    expect(d.indexOf(lacat)).toBeLessThan(d.indexOf('FROM public.chat_directe d'))
    expect(d).toMatch(/LANGUAGE plpgsql VOLATILE SECURITY DEFINER/)
  })
  it('r3 (0e): nicio functie creata / rescrisa de migrare nu contine set_config; asteptarile sunt clauze SET ale functiilor', () => {
    const corpuri = [...MIG.matchAll(/^CREATE (?:OR REPLACE )?FUNCTION public\.(\w+)\([\s\S]*?\$fn\$;/gm)]
    expect(corpuri.length).toBe(noi.length + rescrise.length)
    for (const c of corpuri) expect(`${c[1]}: ${c[0].includes('set_config')}`).toBe(`${c[1]}: false`)
    const d = corp(MIG, 'CREATE FUNCTION public.fn_chat_direct_deschide(')
    expect(d).toContain("SET search_path = public, pg_temp SET lock_timeout = '2s' AS $fn$")
    // scrierea doar in functia interna, chemata DUPA lacatul perechii si cautare
    expect(d).not.toMatch(/INSERT INTO/)
    const apel = 'RETURN public.fn_chat_direct_creeaza(v_mic, v_mare);'
    expect(d.split(apel).length - 1).toBe(1)
    expect(d.indexOf(apel)).toBeGreaterThan(d.indexOf('FROM public.chat_directe d'))
    expect(d.indexOf(apel)).toBeGreaterThan(d.indexOf('pg_advisory_xact_lock('))
  })
  it('r3: functia interna fn_chat_direct_creeaza: DEFINER, search_path fix, clauza de 200 ms, fara EXECUTE pentru clienti; reverifica tot', () => {
    const c = corp(MIG, 'CREATE FUNCTION public.fn_chat_direct_creeaza(')
    expect(c).toContain("LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public, pg_temp SET lock_timeout = '200ms' AS $fn$")
    expect(c).toContain('v_uid uuid := auth.uid();')
    expect(c).toContain('IF p_mic IS NULL OR p_mare IS NULL OR p_mic >= p_mare OR v_uid NOT IN (p_mic, p_mare) THEN')
    expect(c).toContain('IF public.fn_chat_utilizator_activ(p_mic) IS NOT TRUE OR public.fn_chat_utilizator_activ(p_mare) IS NOT TRUE THEN')
    expect(c).toMatch(/FROM pg_catalog\.pg_locks l WHERE l\.locktype = 'advisory' AND l\.pid = pg_backend_pid\(\) AND l\.granted/)
    expect(c).toContain("v_k := hashtextextended('chat.direct:' || p_mic::text || ':' || p_mare::text, 0);") // aceeasi cheie ca lacatul din deschidere
    expect(c.indexOf('pg_locks')).toBeLessThan(c.indexOf('INSERT INTO'))
    expect(c).not.toContain('pg_advisory_xact_lock(') // nu ia lacatul: cere sa fie deja tinut (cautarea apelantului s-a facut sub el)
    const rev = sql.match(/REVOKE ALL ON FUNCTION ([\s\S]*?) FROM PUBLIC, anon, authenticated, service_role;/)[1]
    expect(rev).toContain('public.fn_chat_direct_creeaza(uuid, uuid)')
    for (const g of sql.matchAll(/GRANT EXECUTE ON FUNCTION ([\s\S]*?) TO (\w+);/g)) expect(g[1]).not.toContain('fn_chat_direct_creeaza')
    expect(constanta(MIG, 'c_dupa').functii).toMatch(/fn_chat_direct_creeaza\(uuid,uuid\):[0-9a-f]{32}:plpgsql:true:v:search_path=public, pg_temp;lock_timeout=200ms,/)
    expect(REV).toContain('DROP FUNCTION public.fn_chat_direct_creeaza(uuid, uuid);')
  })
  it('r3: testul SQL contine interogarea EXACTA din scripts/control_0e.sql (poarta runner-ului)', () => {
    const c0e = brut('scripts/control_0e.sql').replace(/\r/g, '')
    const q = c0e.slice(c0e.indexOf('WITH f AS ('), c0e.lastIndexOf(' ORDER BY 1;') + ' ORDER BY 1'.length)
    expect(q.length).toBeGreaterThan(2000)
    const T = brut('supabase/tests/20270327a_chat_direct_audio_mentiuni.test.sql').replace(/\r/g, '')
    expect(bloc(T, 'CONTROL_0E').slice(1)).toBe(q + NL)
  })
})

describe('20270327a: mentiunile - jumatatea JS a paritatii (vectorii comuni)', () => {
  it(`${V.cazuri.length} vectori; divergentele declarate au asteptari separate`, () => {
    expect(V.cazuri.length).toBeGreaterThanOrEqual(40)
    expect(V.cazuri.filter(c => c.divergent).map(c => c.nume)).toHaveLength(2)
    for (const c of V.cazuri) if (c.divergent) expect(JSON.stringify(c.js)).not.toBe(JSON.stringify(c.sql))
  })
  for (const c of V.cazuri) {
    it(`JS: ${c.nume}`, () => {
      const mb = c.membri || V.membri
      const js = [...new Set(mb.map(m => m.user_id))].filter(id => mentioneaza(c.text, id, mb)).sort()
      expect(js).toEqual(c.js || c.mentionati)
    })
  }
  it('numele fictive (repo public)', () => {
    for (const m of V.membri) expect(m.user_id).toMatch(/^e0000000-0000-4000-8000-0000000000\d\d$/)
  })
})
