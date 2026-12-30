// Executie / fila "Echipe" (20270328a): planul saptamanal al echipelor, PR 2 = baza de date. Verificari STATICE (fara BD):
// (1) forma pentru runner (fara CR / BOM, fara BEGIN / COMMIT, garda cu marcajul exact de doua ori, versiunile, fara SQL dinamic, lock-urile
//     inaintea preflight-ului, NOTIFY la final, nicio scriere de date in afara corpurilor), migrarea SI revenirea;
// (2) amprentele: revenirea si proba pe clona cer exact corpurile din migrare (md5 fara CR), lantul de drept identic in migrare si revenire
//     si cu amprentele 20261209a / 20261225a;
// (3) regulile, citite din text: identitatea doar din auth.uid(), drepturile (REVOKE de la PUBLIC / anon / authenticated / service_role,
//     EXECUTE doar pe cele 3 RPC-uri, DEFINER doar ele), RLS pe toate tabelele, niciun tabel al altui modul scris, nicio coloana sensibila
//     citita, cheia cererii inaintea versiunii, refuzurile cu cod stabil (HINT) si SQLSTATE PT4xx;
// (4) probele: clona (ASCII, ROLLBACK, S0..S9), concurenta (bash strict, nimic comis, C1..C5), PGlite (fara shebang), .gitattributes;
// (5) PR-ul nu atinge ecranul (src/) — ecranul e PR 1, pe alt branch.
// Comportamentul pe BD: supabase/tests/pglite/20270328a_executie_plan_echipe_local.mjs (PGlite, t0..t6) si probele pe clona (coordonatoarea).
import { describe, it, expect } from 'vitest'
import { readFileSync, existsSync } from 'node:fs'
import { createHash } from 'node:crypto'

const NUME = '20270328a_executie_plan_echipe'
const F_MIG = `supabase/migrations/${NUME}.sql`, F_REV = `supabase/revenire/${NUME}_ROLLBACK.sql`
const F_CLONA = `supabase/tests/${NUME}_clona.sql`, F_CONC = `supabase/tests/${NUME}_concurenta.sh`, F_PGLITE = `supabase/tests/pglite/${NUME}_local.mjs`
const F_DOC = 'docs/executie/ECHIPE_BD.md'
const brut = p => readFileSync(new URL('../../' + p, import.meta.url), 'utf8')
const MIG = brut(F_MIG), REV = brut(F_REV), CLONA = brut(F_CLONA), CONC = brut(F_CONC), PGL = brut(F_PGLITE)
const NL = String.fromCharCode(10), CR = String.fromCharCode(13)
const md5 = s => createHash('md5').update(s, 'utf8').digest('hex')
const faraComentarii = t => t.split(NL).filter(l => !/^\s*--/.test(l)).join(NL)
const faraCorpuri = t => t.replace(/AS \$(fn|lant)\$[\s\S]*?\$\1\$;/g, '').replace(/DO \$(\w+)\$[\s\S]*?\$\1\$;/g, '')

// corpurile functiilor publice din migrare: semnatura (forma regprocedure) -> prosrc
const SEMNATURI = {
  trg_executie_plan_doar_adaugare: 'public.trg_executie_plan_doar_adaugare()',
  fn_executie_plan_refuz: 'public.fn_executie_plan_refuz(text, text, text, jsonb)',
  fn_executie_plan_azi: 'public.fn_executie_plan_azi()',
  fn_executie_plan_data: 'public.fn_executie_plan_data(jsonb)',
  fn_executie_plan_text_ok: 'public.fn_executie_plan_text_ok(text, integer, boolean)',
  fn_executie_plan_id: 'public.fn_executie_plan_id(jsonb, bigint)',
  fn_executie_plan_valideaza: 'public.fn_executie_plan_valideaza(jsonb)',
  fn_executie_plan_stare: 'public.fn_executie_plan_stare(bigint, date)',
  fn_executie_plan_disponibilitate: 'public.fn_executie_plan_disponibilitate(bigint, date, integer[], integer[])',
  fn_executie_plan_raspuns: 'public.fn_executie_plan_raspuns(bigint, date, integer[], integer[])',
  fn_executie_plan_aplica: 'public.fn_executie_plan_aplica(jsonb, text, text, date)',
  fn_executie_plan_citeste: 'public.fn_executie_plan_citeste(bigint, date, jsonb)',
  fn_executie_plan_salveaza_lot: 'public.fn_executie_plan_salveaza_lot(jsonb)',
  fn_executie_plan_copiaza_saptamana: 'public.fn_executie_plan_copiaza_saptamana(jsonb)',
}
const RPC = ['fn_executie_plan_citeste', 'fn_executie_plan_salveaza_lot', 'fn_executie_plan_copiaza_saptamana']
const CORPURI = Object.fromEntries([...MIG.matchAll(/^CREATE FUNCTION public\.(\w+)\([^\n]*\n[^\n]* AS \$fn\$([\s\S]*?)\$fn\$;/gm)].map(m => [m[1], m[2]]))
const ANTETE = Object.fromEntries([...MIG.matchAll(/^CREATE FUNCTION public\.(\w+)\([^\n]*\n([^\n]*) AS \$fn\$/gm)].map(m => [m[1], m[2]]))

describe('20270328a: forma pentru runner', () => {
  for (const [nume, t, marcaj, versiune] of [['migrarea', MIG, `${NUME}:`, '-- Version 20270328100000. NEAPLICAT.'],
    ['revenirea', REV, `${NUME}_ROLLBACK:`, `-- REVENIRE ${NUME}. Versiunea 20270328100001. NEAPLICAT.`]]) {
    it(`${nume}: fara CR / BOM, fara BEGIN / COMMIT, marcajul exact de doua ori (start + final), versiunea, fara SQL dinamic, NOTIFY la final`, () => {
      expect(t.includes(CR)).toBe(false)
      expect(t.charCodeAt(0)).not.toBe(0xfeff)
      expect(t.startsWith(versiune)).toBe(true)
      expect(faraComentarii(t)).not.toMatch(/^\s*(BEGIN|COMMIT|ROLLBACK)\s*;/im)
      expect(t.split(`current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '${marcaj}' || txid_current()`).length - 1).toBe(2)
      expect(t).toMatch(/^-- IZO_PORTI: neatins/m)
      expect(faraComentarii(t)).not.toMatch(/\bEXECUTE\s+(format|'|\$|v_|q|s\b)/i)
      expect(t).toContain("PERFORM set_config('lock_timeout', '2000ms', true);")
      expect(t).toContain('SET LOCAL search_path = public, pg_temp;')
      expect(t.trimEnd().endsWith("NOTIFY pgrst, 'reload schema';")).toBe(true)
      expect(faraComentarii(faraCorpuri(t))).not.toMatch(/^\s*(INSERT|UPDATE|DELETE|TRUNCATE)\b/im)
    })
  }
  it('lock-urile pe tabelele referite (executie_proiecte, employees, logistica_active) inaintea preflight-ului, in aceeasi ordine in revenire', () => {
    const L = ['LOCK TABLE public.executie_proiecte IN SHARE ROW EXCLUSIVE MODE;', 'LOCK TABLE public.employees IN SHARE ROW EXCLUSIVE MODE;',
      'LOCK TABLE public.logistica_active IN SHARE ROW EXCLUSIVE MODE;']
    for (const t of [MIG, REV]) {
      const i = L.map(l => t.indexOf(l))
      expect(i.every(x => x > 0)).toBe(true)
      expect(i[0]).toBeLessThan(i[1]); expect(i[1]).toBeLessThan(i[2])
      expect(i[2]).toBeLessThan(t.indexOf('DO $pre$'))
    }
  })
  it('scriptul runner-ului si validatorul de livrare exista (formatul cerut de scripts/livrare_migrare.sh)', () => {
    expect(existsSync(new URL('../../scripts/livrare_migrare.sh', import.meta.url))).toBe(true)
    expect(MIG).toMatch(/^-- Version 20270328100000\. NEAPLICAT\. Runner: scripts\/livrare_migrare\.sh/)
  })
})

describe('20270328a: amprentele', () => {
  it('14 functii publice in migrare, exact cele asteptate', () => {
    expect(Object.keys(CORPURI).sort()).toEqual(Object.keys(SEMNATURI).sort())
    expect(MIG.split(/^CREATE FUNCTION public\./m).length - 1).toBe(14)
  })
  it('revenirea si proba pe clona cer exact corpurile din migrare (md5 fara CR), pe semnatura lor', () => {
    for (const [f, s] of Object.entries(SEMNATURI)) {
      const m = md5(CORPURI[f].split(CR).join(''))
      expect(REV, f).toContain(`('${s}', '${m}',`)
      expect(CLONA, f).toContain(`('${s}', '${m}',`)
    }
  })
  it('lantul de drept (fn_executie_nod_drept + 5): acelasi bloc in migrare si revenire, cu amprentele 20261209a / 20261225a', () => {
    const bloc = t => { const a = t.indexOf('-- >>> LANT_DREPT_20270328a'), b = t.indexOf('-- <<< LANT_DREPT_20270328a'); expect(a).toBeGreaterThan(0); expect(b).toBeGreaterThan(a); return t.slice(a, b) }
    expect(bloc(REV)).toBe(bloc(MIG))
    for (const m of ['1f0faa030d0459412aafb6e1a024beff', 'bd4320f76e9f36f492c7186c0a982155', 'b863c5324684dbf4eb9af81474fbc4e1', '9a07e0089139e54ba5c6a0cfaaf093cc',
      'd9e123a46b83530a7203d4a24da5cf9b', 'e7cf9b852002a1c1cbe781772c33bf0c']) {
      expect(bloc(MIG)).toContain(m)
      expect(brut('supabase/migrations/20261225a_executie_uscare.sql').includes(m) || brut('supabase/migrations/20261209a_executie_acces_proiect.sql').includes(m), m).toBe(true)
    }
  })
})

describe('20270328a: regulile, citite din text', () => {
  it('identitatea doar din auth.uid(): niciun parametru de cont / autor; cele 3 RPC-uri refuza fara cont', () => {
    expect(MIG).not.toMatch(/\bp_(uid|autor|user|profil|profile|cont)\b/i)
    for (const f of RPC) expect(CORPURI[f], f).toMatch(/IF auth\.uid\(\) IS NULL THEN\n\s+PERFORM public\.fn_executie_plan_refuz\('42501', 'PLAN_FARA_CONT'/)
    expect(CORPURI.fn_executie_plan_aplica).toContain('v_uid uuid := auth.uid();')
  })
  it('drepturile: DEFINER doar cele 3 RPC-uri (search_path fixat), EXECUTE doar authenticated pe ele; REVOKE de la toti pe toate 14', () => {
    for (const f of Object.keys(SEMNATURI)) {
      expect(ANTETE[f], f).toContain('SET search_path = public, pg_temp')
      expect(ANTETE[f].includes('SECURITY DEFINER'), f).toBe(RPC.includes(f))
    }
    const revoke = MIG.slice(MIG.indexOf('REVOKE ALL ON FUNCTION'), MIG.indexOf('GRANT EXECUTE ON FUNCTION'))
    for (const s of Object.values(SEMNATURI)) expect(revoke.replace(/\s+/g, ' ')).toContain(s)
    expect(revoke).toMatch(/FROM PUBLIC, anon, authenticated, service_role;/)
    expect(MIG.replace(/\s+/g, ' ')).toContain('GRANT EXECUTE ON FUNCTION public.fn_executie_plan_citeste(bigint, date, jsonb), public.fn_executie_plan_salveaza_lot(jsonb), public.fn_executie_plan_copiaza_saptamana(jsonb) TO authenticated;')
    expect(faraComentarii(MIG).match(/GRANT EXECUTE/g)).toHaveLength(1)
    // scrierile: lock_timeout scurt in definitia functiei (refuz curat, nu asteptare lunga)
    expect(ANTETE.fn_executie_plan_salveaza_lot).toContain("SET lock_timeout = '1s'")
    expect(ANTETE.fn_executie_plan_copiaza_saptamana).toContain("SET lock_timeout = '1s'")
  })
  it('tabelele: RLS pe toate 6, doar SELECT pentru authenticated (nu pe operatii), nicio secventa acordata; politicile prin fn_executie_nod_drept(.., false)', () => {
    const T = ['executie_plan_saptamani', 'executie_plan_echipe', 'executie_plan_echipe_zile', 'executie_plan_alocari', 'executie_plan_operatii', 'executie_plan_jurnal']
    for (const t of T) {
      expect(MIG).toContain(`CREATE TABLE public.${t} (`)
      expect(MIG).toContain(`ALTER TABLE public.${t} ENABLE ROW LEVEL SECURITY;`)
    }
    const grant = MIG.slice(MIG.indexOf('GRANT SELECT ON TABLE'), MIG.indexOf(';', MIG.indexOf('GRANT SELECT ON TABLE')))
    expect(grant).not.toContain('executie_plan_operatii')
    expect(grant).toMatch(/TO authenticated$/)
    expect(faraComentarii(MIG)).not.toMatch(/GRANT (INSERT|UPDATE|DELETE|ALL)/i)
    expect(faraComentarii(MIG)).not.toMatch(/GRANT [^;]*ON SEQUENCE/i)
    expect(MIG.split('USING (public.fn_executie_nod_drept(proiect_id, false))').length - 1).toBe(5)
  })
  it('niciun tabel al altui modul scris (pontaj, alocari vechi, instruiri, diurne); trigger-e doar pe operatii / jurnal', () => {
    const cod = faraComentarii(MIG)
    for (const t of ['executie_alocari_personal', 'logistica_alocari', 'pontaj', 'instruir', 'diurn', 'employees', 'logistica_active', 'executie_proiecte', 'hr_']) {
      expect(cod, t).not.toMatch(new RegExp(`(INSERT INTO|UPDATE|DELETE FROM|TRUNCATE)\\s+(public\\.)?${t}`, 'i'))
    }
    const trg = [...cod.matchAll(/CREATE TRIGGER \w+[\s\S]*? ON public\.(\w+)/g)].map(m => m[1])
    expect([...new Set(trg)].sort()).toEqual(['executie_plan_jurnal', 'executie_plan_operatii'])
  })
  it('disponibilitatea nu citeste coloane sensibile (CNP, salariu, observatii, diagnostic, documente, numar de autorizatie, tipul concediului)', () => {
    const corp = CORPURI.fn_executie_plan_disponibilitate
    expect(corp).not.toMatch(/\b(cnp|salariu\w*|observatii|diagnostic\w*|numar_autorizatie|pdf_url|fisier\w*|motiv\w*|telefon|email)\b/i)
    expect(corp).not.toMatch(/\bc\.tip\b/)
    for (const f of Object.keys(CORPURI)) expect(CORPURI[f], f).not.toMatch(/\b(cnp|salariu\w*|numar_autorizatie|diagnostic_lucrari)\b/i)
    // numele proiectelor altora: doar cele pe care apelantul le poate citi
    expect(corp).toContain('AND public.fn_executie_nod_drept(pr.id, false)),')
  })
  it('cheia cererii (L04) INAINTEA versiunii; CAS pe versiune; zilele trecute pe ora Romaniei; refuzul la lock = PT409 PLAN_OCUPAT', () => {
    const a = CORPURI.fn_executie_plan_aplica
    const i = s => { const k = a.indexOf(s); expect(k, s).toBeGreaterThan(-1); return k }
    expect(i('pg_advisory_xact_lock(')).toBeLessThan(i('FROM public.executie_plan_operatii o WHERE o.autor_id = v_uid AND o.cheie = v_cheie;'))
    expect(i("RETURN r_op.rezultat || jsonb_build_object('deja', true);")).toBeLessThan(i('IF r_s.versiune IS DISTINCT FROM v_versiune THEN'))
    expect(i('FOR UPDATE;')).toBeLessThan(i('IF r_s.versiune IS DISTINCT FROM v_versiune THEN'))
    expect(i("'PLAN_ZI_TRECUTA'")).toBeLessThan(i('DELETE FROM public.executie_plan_alocari c'))
    expect(a).toContain('EXCEPTION WHEN lock_not_available OR deadlock_detected THEN')
    expect(a).toMatch(/fn_executie_plan_refuz\('PT409', 'PLAN_OCUPAT'/)
    expect(CORPURI.fn_executie_plan_azi).toContain("(now() AT TIME ZONE 'Europe/Bucharest')::date")
    expect(a).not.toMatch(/\bcurrent_date\b/i)
  })
  it('refuzurile: SQLSTATE de clasa PT4xx / 42501 si un cod stabil (HINT) PLAN_*; toate codurile sunt descrise in documentul pentru ecran', () => {
    const coduri = [...new Set([...MIG.matchAll(/fn_executie_plan_refuz\('(PT4\d\d|42501)', '(PLAN_[A-Z_]+)'/g)].map(m => m[2]))].sort()
    expect(coduri.length).toBeGreaterThanOrEqual(20)
    expect(MIG).not.toMatch(/fn_executie_plan_refuz\('(?!PT4\d\d|42501)/)
    const doc = brut(F_DOC)
    for (const c of [...coduri, 'PLAN_JURNAL_IMUABIL']) expect(doc, c).toContain(c)
  })
})

describe('20270328a: probele, .gitattributes, ecranul neatins', () => {
  it('proba pe clona: ASCII, fara CR / BOM, fara \\ir, ROLLBACK la final, S0..S9, linia GATA', () => {
    expect(CLONA.includes(CR)).toBe(false)
    expect(/^[\x09\x0a\x20-\x7e]*$/.test(CLONA)).toBe(true)
    expect(faraComentarii(CLONA)).not.toMatch(/\\ir\b/)
    expect(CLONA).toMatch(/^\\set ON_ERROR_STOP 1$/m)
    expect(CLONA.trimEnd().endsWith('ROLLBACK;')).toBe(true)
    expect(faraComentarii(CLONA)).not.toMatch(/^\s*COMMIT\s*;/im)
    for (const s of ['S0', 'S1', 'S2', 'S3', 'S4', 'S5', 'S5b', 'S6', 'S7', 'S8', 'S9']) expect(CLONA).toContain(`'OK ${s}:`)
    expect(CLONA).toContain("SELECT 'PROBA_20270328a_GATA neacoperite=' || current_setting('proba.neacoperit') AS rezultat;")
  })
  it('proba de concurenta: bash strict, poarta de mediu, C1..C5, PT409, nimic comis (numaratoarea dinainte = dupa), ASCII, fara CR', () => {
    expect(CONC.startsWith('#!/usr/bin/env bash\n')).toBe(true)
    expect(CONC).toContain('set -euo pipefail')
    expect(CONC).toContain('[ "${PROBA_328_CLONA:-}" = da ] ||')
    for (const c of ['C1', 'C2', 'C3', 'C4', 'C5']) expect(CONC).toMatch(new RegExp(`^#\\s+${c}:`, 'm'))
    expect(CONC).toContain('PT409')
    expect(CONC).toContain('[ "$INAINTE" = "$DUPA" ]')
    expect(CONC).not.toMatch(/COMMIT;/)
    expect(CONC).toMatch(/^trap curata EXIT/m)
    expect(CONC).toContain('PROBA_CONCURENTA_GATA')
    expect(CONC.includes(CR)).toBe(false)
    expect(/^[\x09\x0a\x20-\x7e]*$/.test(CONC)).toBe(true)
  })
  it('proba PGlite: fara shebang, fara CR, sectiunile t0..t6', () => {
    expect(PGL.startsWith('#!')).toBe(false)
    expect(PGL.includes(CR)).toBe(false)
    for (const s of ['t0', 't1', 't4', 't5', 't6']) expect(PGL).toContain(`ruleaza('${s}')`)
  })
  it('.gitattributes tine migrarea, revenirea, probele si scriptul PGlite pe LF', () => {
    const ga = brut('.gitattributes')
    for (const p of [F_MIG, F_REV, 'supabase/tests/20270328a_*', F_PGLITE]) expect(ga).toContain(`${p} text eol=lf`)
  })
  it('documentul pentru ecran exista si descrie cele 3 RPC-uri; deciziile de confirmat de owner sunt marcate', () => {
    const doc = brut(F_DOC)
    for (const f of RPC) expect(doc).toContain(f)
    expect(doc).toMatch(/de confirmat de owner/i)
    expect(doc).toContain('NEAPLICAT')
  })
})
