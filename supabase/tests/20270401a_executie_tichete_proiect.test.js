// Executie / lucrare: tichetele de santier (20270401a). Verificari STATICE (fara BD):
// (1) forma pentru runner (fara CR / BOM, fara BEGIN / COMMIT, garda cu marcajul exact de doua ori, versiunile, fara SQL dinamic, lock-urile
//     inaintea preflight-ului, NOTIFY la final, nicio scriere de date in afara corpurilor si a randului bucket-ului), migrarea SI revenirea;
// (2) amprentele: revenirea si proba pe clona cer exact corpurile din migrare (md5 fara CR), lantul de drept si structura identice in
//     migrare si revenire, aceeasi amprenta de structura;
// (3) regulile, citite din text: identitatea doar din auth.uid() (niciun parametru de cont), drepturile (REVOKE de la PUBLIC / anon /
//     authenticated / service_role, EXECUTE doar pe cele 9 functii ale ecranului, DEFINER doar cele declarate), RLS pe toate tabelele,
//     niciun tabel al altui modul scris (in special `tichete*` si bucket-ul tichete-atasamente), bucket-ul privat cu straturi RESTRICTIVE,
//     refuzurile cu cod stabil (HINT);
// (4) probele: clona (ASCII, ROLLBACK, S0..S5), PGlite (fara shebang), .gitattributes.
// Comportamentul pe BD: supabase/tests/pglite/20270401a_executie_tichete_proiect_local.mjs (PGlite, t0..t6) si proba pe clona (coordonatoarea).
import { describe, it, expect } from 'vitest'
import { readFileSync, existsSync } from 'node:fs'
import { createHash } from 'node:crypto'

const NUME = '20270401a_executie_tichete_proiect'
const F_MIG = `supabase/migrations/${NUME}.sql`, F_REV = `supabase/revenire/${NUME}_ROLLBACK.sql`
const F_CLONA = `supabase/tests/${NUME}_clona.sql`, F_PGLITE = `supabase/tests/pglite/${NUME}_local.mjs`, F_SCHELET = `supabase/tests/${NUME}_schelet.sql`
const brut = p => readFileSync(new URL('../../' + p, import.meta.url), 'utf8')
const MIG = brut(F_MIG), REV = brut(F_REV), CLONA = brut(F_CLONA), PGL = brut(F_PGLITE), SCHELET = brut(F_SCHELET)
const NL = String.fromCharCode(10), CR = String.fromCharCode(13)
const md5 = s => createHash('md5').update(s, 'utf8').digest('hex')
const faraComentarii = t => t.split(NL).filter(l => !/^\s*--/.test(l)).join(NL)
const faraCorpuri = t => t.replace(/AS \$(fn|lant|str)\$[\s\S]*?\$\1\$;/g, '').replace(/DO \$(\w+)\$[\s\S]*?\$\1\$;/g, '')

const SEMNATURI = {
  fn_executie_tichet_refuz: 'public.fn_executie_tichet_refuz(text, text, text, jsonb)',
  fn_executie_tichet_text_ok: 'public.fn_executie_tichet_text_ok(text, integer)',
  fn_executie_tichet_text_lung_ok: 'public.fn_executie_tichet_text_lung_ok(text, integer)',
  fn_executie_tichet_cale_ok: 'public.fn_executie_tichet_cale_ok(text)',
  fn_executie_tichet_id: 'public.fn_executie_tichet_id(jsonb)',
  fn_executie_tichet_data: 'public.fn_executie_tichet_data(jsonb)',
  trg_executie_tichet_garda: 'public.trg_executie_tichet_garda()',
  trg_executie_tichet_istoric: 'public.trg_executie_tichet_istoric()',
  trg_executie_tichet_autor: 'public.trg_executie_tichet_autor()',
  trg_executie_tichet_atasament_istoric: 'public.trg_executie_tichet_atasament_istoric()',
  trg_executie_tichet_doar_adaugare: 'public.trg_executie_tichet_doar_adaugare()',
  fn_executie_tichet_poate_deschide: 'public.fn_executie_tichet_poate_deschide(bigint)',
  fn_executie_tichet_poate_gestiona: 'public.fn_executie_tichet_poate_gestiona(bigint)',
  fn_executie_tichet_obiect_permis: 'public.fn_executie_tichet_obiect_permis(text)',
  fn_executie_tichet_valideaza: 'public.fn_executie_tichet_valideaza(jsonb, boolean)',
  fn_executie_tichet_curata: 'public.fn_executie_tichet_curata(text)',
  fn_executie_tichet_negasit: 'public.fn_executie_tichet_negasit()',
  fn_executie_tichet_blocheaza: 'public.fn_executie_tichet_blocheaza(bigint, bigint)',
  fn_executie_tichet_deschide: 'public.fn_executie_tichet_deschide(uuid, jsonb)',
  fn_executie_tichet_modifica: 'public.fn_executie_tichet_modifica(bigint, bigint, jsonb)',
  fn_executie_tichet_inchide: 'public.fn_executie_tichet_inchide(bigint, bigint, text)',
  fn_executie_tichet_redeschide: 'public.fn_executie_tichet_redeschide(bigint, bigint, text)',
  fn_executie_tichet_comenteaza: 'public.fn_executie_tichet_comenteaza(bigint, uuid, text)',
  fn_executie_tichet_ataseaza: 'public.fn_executie_tichet_ataseaza(bigint, text, text, text)',
  fn_executie_tichete_lista: 'public.fn_executie_tichete_lista(bigint)',
  fn_executie_tichet_detalii: 'public.fn_executie_tichet_detalii(bigint)',
}
// functiile chemate de ecran (RPC) + cea chemata de politicile Storage
const CLIENT = ['fn_executie_tichet_deschide', 'fn_executie_tichet_modifica', 'fn_executie_tichet_inchide', 'fn_executie_tichet_redeschide',
  'fn_executie_tichet_comenteaza', 'fn_executie_tichet_ataseaza', 'fn_executie_tichete_lista', 'fn_executie_tichet_detalii', 'fn_executie_tichet_obiect_permis']
const DEFINER = [...CLIENT, 'fn_executie_tichet_poate_deschide', 'fn_executie_tichet_poate_gestiona']
const CORPURI = Object.fromEntries([...MIG.matchAll(/^CREATE FUNCTION public\.(\w+)\(([\s\S]*?) AS \$fn\$([\s\S]*?)\$fn\$;/gm)].map(m => [m[1], m[3]]))
const ANTETE = Object.fromEntries([...MIG.matchAll(/^CREATE FUNCTION public\.(\w+)\(([\s\S]*?) AS \$fn\$/gm)].map(m => [m[1], m[2]]))
const TABELE = ['executie_tichete', 'executie_tichete_comentarii', 'executie_tichete_atasamente', 'executie_tichete_istoric']

describe('20270401a: forma pentru runner', () => {
  for (const [nume, t, marcaj, versiune] of [['migrarea', MIG, `${NUME}:`, '-- Version 20270401100000. NEAPLICAT.'],
    ['revenirea', REV, `${NUME}_ROLLBACK:`, `-- REVENIRE ${NUME}. Versiunea 20270401100001. NEAPLICAT.`]]) {
    it(`${nume}: fara CR / BOM, fara BEGIN / COMMIT, marcajul exact de doua ori (start + final), versiunea, fara SQL dinamic, NOTIFY la final`, () => {
      expect(t.includes(CR)).toBe(false)
      expect(t.charCodeAt(0)).not.toBe(0xfeff)
      expect(t.startsWith(versiune)).toBe(true)
      expect(faraComentarii(t)).not.toMatch(/^\s*(BEGIN|COMMIT|ROLLBACK)\s*;/im)
      expect(t.split(`current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '${marcaj}' || txid_current()`).length - 1).toBe(2)
      expect(faraComentarii(t)).not.toMatch(/\bEXECUTE\s+(format|'|\$|v_|q|s\b)/i)
      expect(t).toContain("PERFORM set_config('lock_timeout', '2000ms', true);")
      expect(t).toContain('SET LOCAL search_path = public, pg_temp;')
      expect(t.trimEnd().endsWith("NOTIFY pgrst, 'reload schema';")).toBe(true)
      // validatorul runner-ului: fara backslash in literalii de nivel superior, fara meta-comenzi psql
      expect(faraComentarii(faraCorpuri(t))).not.toMatch(/'[^'\n]*\\[^'\n]*'/)
      expect(faraComentarii(faraCorpuri(t))).not.toMatch(/^\s*\\/m)
    })
  }
  it('migrarea: singura scriere de date de nivel superior e randul bucket-ului; revenirea nu scrie nimic la nivel superior', () => {
    const scrieri = faraComentarii(faraCorpuri(MIG)).match(/^\s*(INSERT|UPDATE|DELETE|TRUNCATE)\b.*$/gim) || []
    expect(scrieri.map(s => s.trim())).toEqual(['INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)'])
    expect(faraComentarii(faraCorpuri(REV))).not.toMatch(/^\s*(INSERT|UPDATE|DELETE|TRUNCATE)\b/im)
    // stergerea randului bucket-ului: intr-un bloc, doar acel id, cu comutatorul Storage pus si scos in aceeasi tranzactie
    expect(REV).toContain("  PERFORM set_config('storage.allow_delete_query', 'true', true);\n  DELETE FROM storage.buckets b WHERE b.id = 'executie-tichete';")
    expect(REV).toContain("  PERFORM set_config('storage.allow_delete_query', 'false', true);")
  })
  it('lock-urile (executie_proiecte -> employees -> storage.objects) inaintea preflight-ului, aceeasi ordine in revenire; revenirea blocheaza si tabelele tichetelor', () => {
    const Lk = ['LOCK TABLE public.executie_proiecte IN SHARE ROW EXCLUSIVE MODE;', 'LOCK TABLE public.employees IN SHARE ROW EXCLUSIVE MODE;',
      'LOCK TABLE storage.objects IN ACCESS EXCLUSIVE MODE;']
    for (const t of [MIG, REV]) {
      const i = Lk.map(l => t.indexOf(l))
      expect(i.every(x => x > 0)).toBe(true)
      expect(i[0]).toBeLessThan(i[1]); expect(i[1]).toBeLessThan(i[2])
      expect(i[2]).toBeLessThan(t.indexOf('DO $pre$'))
    }
    const lt = REV.indexOf('LOCK TABLE public.executie_tichete_istoric, public.executie_tichete_atasamente, public.executie_tichete_comentarii, public.executie_tichete\n  IN ACCESS EXCLUSIVE MODE;')
    expect(lt).toBeGreaterThan(REV.indexOf('LOCK TABLE storage.objects'))
    expect(lt).toBeLessThan(REV.indexOf('DO $pre$'))
  })
  it('migrarea nu atinge tabelele / functiile / bucket-ul modulului Tichete existent', () => {
    const cod = faraComentarii(MIG) + faraComentarii(REV)
    expect(cod).not.toMatch(/\bpublic\.tichete\b|\bpublic\.tichete_(asignati|comentarii|istoric)\b|tichete-atasamente|fn_tichete_/)
    expect(cod).not.toMatch(/\b(ALTER|DROP)\s+(TABLE|FUNCTION|POLICY|TRIGGER)\s+(IF EXISTS\s+)?(?!(public\.)?(executie_tichet|fn_executie_tichet|trg_executie_tichet)|pg_temp\.|executie_tichete_obiect_\w+ ON storage\.objects)/i)
    expect(cod).not.toMatch(/user_module_access\s*(\(|SET|VALUES)|INSERT INTO public\.(user_module_access|executie_acces_proiect|profiles)/i)
  })
})

describe('20270401a: amprentele', () => {
  it('26 de functii publice in migrare, exact cele asteptate', () => {
    expect(Object.keys(CORPURI).sort()).toEqual(Object.keys(SEMNATURI).sort())
    expect(MIG.split(/^CREATE FUNCTION public\./m).length - 1).toBe(26)
  })
  it('revenirea si proba pe clona cer exact corpurile din migrare (md5 fara CR), pe semnatura lor', () => {
    for (const [f, s] of Object.entries(SEMNATURI)) {
      const m = md5(CORPURI[f].split(CR).join(''))
      expect(REV, f).toContain(`('${s}', '${m}')`)
      expect(CLONA, f).toContain(`('${s}', '${m}', ${DEFINER.includes(f)}, ${CLIENT.includes(f)})`)
    }
  })
  it('lantul de drept si structura: aceleasi blocuri in migrare si revenire, aceeasi amprenta de structura', () => {
    const bloc = (t, a, b) => { const i = t.indexOf(a), j = t.indexOf(b); expect(i).toBeGreaterThan(0); expect(j).toBeGreaterThan(i); return t.slice(i, j) }
    expect(bloc(REV, '-- >>> LANT_DREPT_20270401a', '-- <<< LANT_DREPT_20270401a')).toBe(bloc(MIG, '-- >>> LANT_DREPT_20270401a', '-- <<< LANT_DREPT_20270401a'))
    expect(bloc(REV, '-- >>> STRUCTURA_20270401a', '-- <<< STRUCTURA_20270401a')).toBe(bloc(MIG, '-- >>> STRUCTURA_20270401a', '-- <<< STRUCTURA_20270401a'))
    for (const m of ['1f0faa030d0459412aafb6e1a024beff', 'bd4320f76e9f36f492c7186c0a982155', 'b863c5324684dbf4eb9af81474fbc4e1', '9a07e0089139e54ba5c6a0cfaaf093cc',
      'd9e123a46b83530a7203d4a24da5cf9b', 'e7cf9b852002a1c1cbe781772c33bf0c']) expect(bloc(MIG, '-- >>> LANT_DREPT_20270401a', '-- <<< LANT_DREPT_20270401a')).toContain(m)
    const am = t => [...t.matchAll(/IF md5\(s\) IS DISTINCT FROM '([0-9a-f]{32})' THEN/g)].map(m => m[1])
    expect(am(MIG)).toHaveLength(1)
    expect(am(REV)).toEqual(am(MIG))
    // amprenta acopera si politicile de pe storage.objects si randul bucket-ului
    const s = bloc(MIG, '-- >>> STRUCTURA_20270401a', '-- <<< STRUCTURA_20270401a')
    for (const x of ["'polobj '", "po.polrelid = 'storage.objects'::regclass", "'bucket '", "' definer='", "' cfg='", "'trg '", "'fk '", "'regula '", "'mostenire '"]) expect(s, x).toContain(x)
  })
})

describe('20270401a: regulile', () => {
  it('identitatea doar din auth.uid(): niciun parametru de cont / autor; autorii si datele le pun trigger-ele', () => {
    for (const [f, a] of Object.entries(ANTETE)) expect(a, f).not.toMatch(/p_(uid|user|profil|profile|autor|cont|deschis_de|inchis_de|employee)\b/i)
    expect(CORPURI.trg_executie_tichet_garda).toContain('NEW.deschis_de := v_uid;')
    expect(CORPURI.trg_executie_tichet_garda).toContain('NEW.inchis_de := v_uid;')
    expect(CORPURI.trg_executie_tichet_garda).toContain('NEW.modificat_de := v_uid;')
    expect(CORPURI.trg_executie_tichet_autor).toContain('NEW.autor := v_uid;')
    expect(CORPURI.trg_executie_tichet_autor).toContain('NEW.incarcat_de := v_uid;')
    for (const f of CLIENT.filter(f => f !== 'fn_executie_tichet_obiect_permis')) expect(CORPURI[f], f).toMatch(/auth\.uid\(\) IS NULL|v_uid IS NULL/)
  })
  it('drepturile functiilor: REVOKE de la toti pe toate 26, EXECUTE pentru authenticated doar pe cele 9; DEFINER doar cele declarate; lock_timeout pe scrieri', () => {
    const rev = MIG.slice(MIG.indexOf('REVOKE ALL ON FUNCTION public.fn_executie_tichet_refuz'), MIG.indexOf('GRANT EXECUTE ON FUNCTION public.fn_executie_tichet_deschide'))
    for (const s of Object.values(SEMNATURI)) expect(rev, s).toContain(s)
    expect(rev.trimEnd().endsWith('FROM PUBLIC, anon, authenticated, service_role;')).toBe(true)
    const gr = MIG.slice(MIG.indexOf('GRANT EXECUTE ON FUNCTION public.fn_executie_tichet_deschide'), MIG.indexOf('TO authenticated;', MIG.indexOf('GRANT EXECUTE ON FUNCTION public.fn_executie_tichet_deschide')))
    expect([...gr.matchAll(/public\.(\w+)\(/g)].map(m => m[1]).sort()).toEqual([...CLIENT].sort())
    expect(MIG.split('GRANT EXECUTE').length - 1).toBe(1)
    for (const [f, a] of Object.entries(ANTETE)) {
      expect(a.includes('SECURITY DEFINER'), f).toBe(DEFINER.includes(f))
      expect(a, f).toMatch(/SET search_path = public, pg_temp/)
      const scriere = ['deschide', 'modifica', 'inchide', 'redeschide', 'comenteaza', 'ataseaza'].some(x => f === 'fn_executie_tichet_' + x)
      expect(a.includes("SET lock_timeout = '2s'"), f).toBe(scriere)
    }
  })
  it('tabelele: RLS activ, fara DML pentru clienti, SELECT doar authenticated pe dreptul de citire pe proiect; secventele retrase', () => {
    for (const t of TABELE) {
      expect(MIG).toContain(`ALTER TABLE public.${t} ENABLE ROW LEVEL SECURITY;`)
      expect(MIG).toMatch(new RegExp(`CREATE POLICY ${t}_citire ON public\\.${t} FOR SELECT TO authenticated\\n  USING \\(public\\.fn_executie_nod_drept\\(proiect_id, false\\)\\);`))
    }
    expect(MIG.split(/^CREATE POLICY \w+ ON public\./m).length - 1).toBe(4)
    expect(MIG).toContain('REVOKE ALL ON TABLE public.executie_tichete, public.executie_tichete_comentarii, public.executie_tichete_atasamente, public.executie_tichete_istoric\n  FROM PUBLIC, anon, authenticated, service_role;')
    expect(MIG).toContain('GRANT SELECT ON TABLE public.executie_tichete, public.executie_tichete_comentarii, public.executie_tichete_atasamente, public.executie_tichete_istoric\n  TO authenticated;')
    expect(faraComentarii(MIG)).not.toMatch(/GRANT (INSERT|UPDATE|DELETE|ALL)/i)
    expect(MIG).toMatch(/REVOKE ALL ON SEQUENCE public\.executie_tichete_id_seq, public\.executie_tichete_comentarii_id_seq, public\.executie_tichete_atasamente_id_seq,\n  public\.executie_tichete_istoric_id_seq FROM PUBLIC, anon, authenticated, service_role;/)
    expect(faraComentarii(MIG)).not.toMatch(/USING \(true\)|WITH CHECK \(true\)/)
  })
  it('Storage: bucket privat (10 MiB, JPEG + PDF), politici permisive doar pentru authenticated, straturi RESTRICTIVE pe citire / incarcare / modificare / stergere / anon', () => {
    expect(MIG).toContain("VALUES ('executie-tichete', 'executie-tichete', false, 10485760, ARRAY['image/jpeg', 'application/pdf']);")
    const pol = [...MIG.matchAll(/^CREATE POLICY (executie_tichete_obiect_\w+) ON storage\.objects (AS RESTRICTIVE )?FOR (\w+) TO ([\w, ]+)$/gm)].map(m => [m[1], !!m[2], m[3], m[4]])
    expect(pol).toEqual([
      ['executie_tichete_obiect_citire', false, 'SELECT', 'authenticated'], ['executie_tichete_obiect_incarcare', false, 'INSERT', 'authenticated'],
      ['executie_tichete_obiect_r_citire', true, 'SELECT', 'authenticated'], ['executie_tichete_obiect_r_incarcare', true, 'INSERT', 'authenticated'],
      ['executie_tichete_obiect_r_modificare', true, 'UPDATE', 'anon, authenticated'], ['executie_tichete_obiect_r_stergere', true, 'DELETE', 'anon, authenticated'],
      ['executie_tichete_obiect_r_anon', true, 'ALL', 'anon']])
    // revenirea le scoate pe toate 7
    for (const [p] of pol) expect(REV).toContain(`DROP POLICY ${p} ON storage.objects;`)
    // incarcarea doar ca proprietar al obiectului; fisierul il verifica RPC-ul pe metadatele Storage (nu pe ce spune clientul)
    expect(MIG).toContain("(owner_id = (auth.uid())::text) AND public.fn_executie_tichet_obiect_permis(name)")
    expect(CORPURI.fn_executie_tichet_ataseaza).toContain("SELECT o.owner_id, o.metadata INTO v_owner, v_meta FROM storage.objects o WHERE o.bucket_id = 'executie-tichete' AND o.name = p_cale;")
    expect(ANTETE.fn_executie_tichet_ataseaza).not.toMatch(/p_(mime|marime|size|tip)/)
  })
  it('refuzurile: cod stabil in HINT prin fn_executie_tichet_refuz; L01 (blocarea randului inaintea dreptului / starii / versiunii); L04 (cheie + amprenta)', () => {
    const coduri = new Set([...MIG.matchAll(/'(TICHET_[A-Z_]+)'/g)].map(m => m[1]))
    for (const c of ['TICHET_FARA_CONT', 'TICHET_FARA_DREPT', 'TICHET_NEGASIT', 'TICHET_VERSIUNE', 'TICHET_INCHIS', 'TICHET_CHEIE_FOLOSITA', 'TICHET_CAMP_INVALID',
      'TICHET_CERERE_INVALIDA', 'TICHET_INCHIDERE_FARA_DOVADA', 'TICHET_REDESCHIDERE_FARA_MOTIV', 'TICHET_TRONSON', 'TICHET_RESPONSABIL', 'TICHET_CALE',
      'TICHET_FISIER_LIPSA', 'TICHET_FISIER_ALTCUIVA', 'TICHET_FISIER_TIP', 'TICHET_FISIER_MARIME', 'TICHET_PREA_MULTE', 'TICHET_NU_E_INCHIS']) expect(coduri.has(c), c).toBe(true)
    const b = CORPURI.fn_executie_tichet_blocheaza
    expect(b.indexOf('FOR NO KEY UPDATE')).toBeLessThan(b.indexOf('fn_executie_tichet_poate_gestiona'))
    expect(b.indexOf('fn_executie_tichet_poate_gestiona')).toBeLessThan(b.indexOf('v_t.versiune IS DISTINCT FROM p_versiune'))
    for (const f of ['fn_executie_tichet_modifica', 'fn_executie_tichet_inchide', 'fn_executie_tichet_redeschide']) {
      expect(CORPURI[f], f).toContain('v_t := public.fn_executie_tichet_blocheaza(p_tichet, p_versiune);')
      expect(CORPURI[f], f).toContain('WHERE t.id = p_tichet AND t.versiune = p_versiune')
    }
    expect(CORPURI.fn_executie_tichet_deschide).toContain('ON CONFLICT (cheie) DO NOTHING')
    expect(CORPURI.fn_executie_tichet_deschide).toContain('v_t.amprenta IS DISTINCT FROM v_amp')
    expect(CORPURI.fn_executie_tichet_comenteaza).toContain('ON CONFLICT (cheie) DO NOTHING')
    expect(CORPURI.fn_executie_tichet_ataseaza).toContain('ON CONFLICT (cale) DO NOTHING')
  })
  it('lista: fara plafonul max-rows (un singur rand jsonb), peste 1.000 deschise = refuz vizibil, ultimele 100 inchise cu totalul (L23)', () => {
    expect(ANTETE.fn_executie_tichete_lista).toMatch(/RETURNS jsonb/)
    expect(CORPURI.fn_executie_tichete_lista).toContain('IF v_deschise > 1000 THEN')
    expect(CORPURI.fn_executie_tichete_lista).toContain("'inchise_total', v_inchise, 'inchise_afisate', least(v_inchise, 100)")
    expect(CORPURI.fn_executie_tichet_detalii).toContain("'istoric_total'")
  })
})

describe('20270401a: probele', () => {
  it('proba pe clona: ASCII, fara CR / BOM / \\ir, o tranzactie anulata, S0..S5, iesirea PROBA_..._GATA', () => {
    expect(/^[\x09\x0a\x20-\x7e]*$/.test(CLONA)).toBe(true)
    expect(CLONA.startsWith('-- Proba pe CLONA pentru 20270401a')).toBe(true)
    expect(faraComentarii(CLONA)).not.toMatch(/\\ir\b/)
    expect(CLONA).toMatch(/^\\set ON_ERROR_STOP 1\nBEGIN;\n/m)
    expect(CLONA.trimEnd().endsWith('ROLLBACK;')).toBe(true)
    expect(faraComentarii(CLONA)).not.toMatch(/^\s*COMMIT\s*;/im)
    for (const s of ['OK S0:', 'OK S1a:', 'OK S1b:', 'OK S1c:', 'OK S1d:', 'OK S2:', 'OK S3:', 'OK S4:', 'OK S5:']) expect(CLONA, s).toContain(s)
    expect(CLONA).toContain("SELECT 'PROBA_20270401a_GATA neacoperite=' || current_setting('proba.neacoperit') AS rezultat;")
  })
  it('proba PGlite: fara shebang, sectiunile t0..t6, date sintetice; scheletul fara date reale', () => {
    expect(PGL.startsWith('#!')).toBe(false)
    for (const s of ["ruleaza('t0')", "ruleaza('t1')", "ruleaza('t4')", "ruleaza('t5')", "ruleaza('t6')"]) expect(PGL).toContain(s)
    expect(SCHELET).toContain('Doar date SINTETICE')
    expect(PGL).toMatch(/LUCRARE_TEST_A/)
  })
  it('.gitattributes: LF pe migrare, revenire, probe', () => {
    const ga = brut('.gitattributes')
    for (const l of [`${F_MIG} text eol=lf`, `${F_REV} text eol=lf`, 'supabase/tests/20270401a_* text eol=lf', `${F_PGLITE} text eol=lf`]) expect(ga, l).toContain(l)
    expect(existsSync(new URL('../../scripts/livrare_migrare.sh', import.meta.url))).toBe(true)
  })
})
