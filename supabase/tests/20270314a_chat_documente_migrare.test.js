// Chat Web Gazpet, documente la agrafa (20270314a): verificari statice ale livrarii (fara baza de date).
// (1) Blocul AMPRENTA_DOC identic octet cu octet in migrare si in revenire.
// (2) Independenta fata de 20270313a: nimic din amprenta 20270312a (numele functiilor fn_chat_* / fn_is_chat_* / trg_chat_*, politicile
//     chat_imagini*, cele 3 tabele ale chat-ului ca tinta de ALTER / politica / trigger) nu e atins de migrare.
// (3) Dependentele: amprentele fn_is_chat_member / fn_is_app_owner din PRE = definitiile EXACTE din productie (fixture-ul 20270312a).
// (4) O singura definitie a listei pozitive (L19): fn_chatdoc_mime = bucket-ul = tabelul comun cu ecranul (src/chat/chatDocumente.cazuri.js).
// (5) Forma fisierelor pentru runner: fara CR / BOM / backslash, fara BEGIN / COMMIT, garda cu marcajul exact, SET LOCAL search_path, ritualul
//     portilor Izometrie.
// Comportamentul pe BD: supabase/tests/pglite/20270314a_chat_documente_local.mjs + supabase/tests/20270314a_chat_documente.test.sql.
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { CAZURI_TIP } from '../../src/chat/chatDocumente.cazuri.js'

const brut = p => readFileSync(new URL('../../' + p, import.meta.url), 'utf8')
const F_MIG = 'supabase/migrations/20270314a_chat_documente.sql', F_REV = 'supabase/revenire/20270314a_chat_documente_ROLLBACK.sql'
const MIG = brut(F_MIG), REV = brut(F_REV)
const NL = String.fromCharCode(10), BS = String.fromCharCode(92), CR = String.fromCharCode(13)
const md5 = s => createHash('md5').update(s, 'utf8').digest('hex')
const bloc = (t, nume) => {
  const a = t.indexOf(`-- >>> ${nume}`), b = t.indexOf(`-- <<< ${nume}`)
  if (a < 0 || b < a) throw new Error('bloc lipsa ' + nume)
  return t.slice(t.indexOf(NL, a), b)
}
// instructiunile SQL fara comentarii (pentru cautari pe ce se executa)
const faraComentarii = t => t.split(NL).filter(l => !/^\s*--/.test(l)).join(NL)

describe('20270314a documente: blocurile comune', () => {
  it('AMPRENTA_DOC identic in migrare si in revenire', () => {
    expect(bloc(MIG, 'AMPRENTA_DOC v1')).toBe(bloc(REV, 'AMPRENTA_DOC v1'))
    expect(bloc(MIG, 'AMPRENTA_DOC v1').length).toBeGreaterThan(1000)
  })
})

describe('20270314a documente: independenta de 20270312a / 20270313a', () => {
  const sql = faraComentarii(MIG)
  it('nicio functie noua in amprenta 20270312a (fn_chat_ / fn_is_chat_ / trg_chat_)', () => {
    const noi = [...sql.matchAll(/CREATE (?:OR REPLACE )?FUNCTION public\.(\w+)\(/g)].map(m => m[1])
    expect(noi.sort()).toEqual(['fn_chatdoc_mime', 'fn_chatdoc_nume_curat', 'fn_chatdoc_permis', 'fn_chatdoc_trimite'])
    for (const f of noi) expect(f).not.toMatch(/^(fn_chat_|fn_is_chat_|trg_chat_)/)
  })
  it('cele 3 tabele ale chat-ului, politicile chat_imagini* si bucket-ul chat-imagini nu se schimba', () => {
    expect(sql).not.toMatch(/ALTER TABLE public\.(chat_messages|chat_members|internal_chats)/)
    expect(sql).not.toMatch(/(CREATE|DROP|ALTER) (POLICY|TRIGGER) \w+ ON public\.(chat_messages|chat_members|internal_chats)/)
    expect(sql).not.toMatch(/(GRANT|REVOKE)[^;]*ON (TABLE )?public\.(chat_messages|chat_members|internal_chats)/)
    expect(sql).not.toMatch(/POLICY chat_imagini/)
    expect(sql).not.toContain("'chat-imagini'")
    // politicile noi pe storage.objects: toate cu prefixul chat_documente (in afara filtrului left(polname, 12) = 'chat_imagini')
    const pol = [...sql.matchAll(/CREATE POLICY (\w+) ON storage\.objects/g)].map(m => m[1])
    expect(pol).toHaveLength(6)
    for (const p of pol) expect(p.startsWith('chat_documente')).toBe(true)
  })
})

describe('20270314a documente: dependentele = definitiile exacte din productie', () => {
  it('md5(pg_get_functiondef) din PRE = fixture-ul exportului (fn_is_app_owner, fn_is_chat_member)', () => {
    const exact = Object.fromEntries(brut('supabase/tests/fixtures/20270312a_chat_functii_exact.txt').replace(/\r/g, '').split(NL).filter(Boolean)
      .map(l => l.split(' ')).map(([s, , , b]) => [s, md5(Buffer.from(b, 'base64').toString('utf8'))]))
    const asteptat = `fn_is_app_owner(uuid):${exact['fn_is_app_owner(uuid)']}:postgres,fn_is_chat_member(bigint,uuid):${exact['fn_is_chat_member(bigint,uuid)']}:postgres`
    expect(MIG).toContain(`IS DISTINCT FROM '${asteptat}' THEN`)
  })
})

describe('20270314a documente: lista pozitiva (L19)', () => {
  const permise = CAZURI_TIP.filter(x => x[1])
  it('fn_chatdoc_mime = tabelul comun, exact 14 tipuri', () => {
    const i = MIG.indexOf('CREATE FUNCTION public.fn_chatdoc_mime(')
    const corp = MIG.slice(i, MIG.indexOf('$fn$;', i))
    const din = [...corp.matchAll(/WHEN '(\w+)' THEN '([^']+)'/g)].map(m => [m[1], m[2]])
    expect(din).toEqual(permise)
    expect(permise).toHaveLength(14)
  })
  it('bucket-ul = exact aceleasi tipuri; fara html / svg / js / macro-uri / exe', () => {
    const i = MIG.indexOf('INSERT INTO storage.buckets')
    const ins = MIG.slice(i, MIG.indexOf(';', i))
    const tipuri = [...ins.matchAll(/'([a-z]+\/[^']+)'/g)].map(m => m[1])
    expect([...tipuri].sort()).toEqual(permise.map(x => x[1]).sort())
    expect(ins).toContain("'chat-documente', 'chat-documente', false, 26214400,")
    expect(tipuri.join(' ')).not.toMatch(/html|svg|javascript|macroEnabled|msdownload|octet-stream|image\//)
  })
})

describe('20270314a documente: forma pentru runner', () => {
  for (const [f, t, marcaj] of [[F_MIG, MIG, '20270314a_chat_documente:'], [F_REV, REV, '20270314a_chat_documente_ROLLBACK:']]) {
    it(`${f}: fara CR / BOM / backslash, garda cu marcajul exact, portile Izometrie`, () => {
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
  it('drepturile: REVOKE de la toti, EXECUTE doar unde trebuie; DEFINER cu search_path fix', () => {
    expect(MIG).toContain('REVOKE ALL ON TABLE public.chat_documente FROM PUBLIC, anon, authenticated, service_role;')
    expect(MIG).toContain('GRANT SELECT ON TABLE public.chat_documente TO authenticated, service_role;')
    expect(MIG).toContain('GRANT EXECUTE ON FUNCTION public.fn_chatdoc_trimite(bigint, text, text, uuid, bigint) TO authenticated;')
    expect(MIG).toContain('GRANT EXECUTE ON FUNCTION public.fn_chatdoc_permis(text, text, text, jsonb) TO anon, authenticated;')
    expect(MIG.match(/GRANT /g)).toHaveLength(3)
    for (const nume of ['fn_chatdoc_permis', 'fn_chatdoc_trimite']) {
      const i = MIG.indexOf(`CREATE FUNCTION public.${nume}(`)
      expect(MIG.slice(i, MIG.indexOf('AS $fn$', i))).toMatch(/SECURITY DEFINER SET search_path = public, pg_temp $/)
    }
  })
  it('L08: identitatea doar din auth.uid(); fara parametri de utilizator', () => {
    expect(faraComentarii(MIG)).not.toMatch(/p_user|request\.jwt|set_config\('request/)
    expect(MIG).toContain('v_uid uuid := auth.uid();')
  })
  it('L01 / L06: un singur lacat pe cale in trimitere, inaintea citirilor (VOLATILE); politica fara lacat si fara ramura de stergere', () => {
    const corp = nume => { const a = MIG.indexOf(`CREATE FUNCTION public.${nume}(`); return MIG.slice(a, MIG.indexOf('$fn$;', a)) }
    const t = corp('fn_chatdoc_trimite'), p = corp('fn_chatdoc_permis')
    const lacat = v => `PERFORM pg_advisory_xact_lock(hashtext('chat-documente'), hashtext(${v}));`
    expect(MIG.split('pg_advisory').length).toBe(2)
    expect(t.split(lacat('p_cale')).length).toBe(2)
    // trimiterea: lacatul inaintea cautarii dupa cheie si a citirii obiectului
    expect(t.indexOf(lacat('p_cale'))).toBeLessThan(t.indexOf('FROM public.chat_messages m LEFT JOIN'))
    expect(t.indexOf(lacat('p_cale'))).toBeLessThan(t.indexOf('FROM storage.objects o'))
    expect(t).toMatch(/LANGUAGE plpgsql VOLATILE SECURITY DEFINER/)
    expect(p).toMatch(/LANGUAGE plpgsql STABLE SECURITY DEFINER/)
    expect(faraComentarii(p)).not.toMatch(/'delete'|'update'/)
  })
  it('clientii nu sterg fisiere: nicio politica permisiva de stergere, stratul restrictiv refuza tot bucket-ul', () => {
    expect(MIG).not.toMatch(/CREATE POLICY \w+ ON storage\.objects FOR DELETE/)
    expect(MIG).toContain("CREATE POLICY chat_documente_r_stergere ON storage.objects AS RESTRICTIVE FOR DELETE TO anon, authenticated\n  USING (bucket_id IS DISTINCT FROM 'chat-documente'::text);")
    expect(faraComentarii(MIG)).not.toMatch(/fn_chatdoc_permis\(name, owner_id, 'delete'\)/)
  })
  it('revenirea scoate exact ce adauga migrarea', () => {
    const pol = [...MIG.matchAll(/CREATE POLICY (chat_documente\w+) ON storage\.objects/g)].map(m => m[1]).sort()
    const scoase = [...REV.matchAll(/DROP POLICY (chat_documente\w+) ON storage\.objects;/g)].map(m => m[1]).sort()
    expect(scoase).toEqual(pol)
    for (const f of ['fn_chatdoc_trimite(bigint, text, text, uuid, bigint)', 'fn_chatdoc_permis(text, text, text, jsonb)', 'fn_chatdoc_nume_curat(text)', 'fn_chatdoc_mime(text)']) {
      expect(REV).toContain(`DROP FUNCTION public.${f};`)
    }
    expect(REV).toContain('DROP TABLE public.chat_documente;')
    expect(REV).toContain("DELETE FROM storage.buckets b WHERE b.id = 'chat-documente';")
  })
})
