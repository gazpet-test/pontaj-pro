"""Generare determinista din corpurile revizuite; nu acceseaza baze sau reteaua."""
from pathlib import Path
import hashlib
import json
import re
import sys

ROOT = Path(__file__).resolve().parents[2]
def read(p): return (ROOT / p).read_text(encoding='utf-8').replace('\r', '')
def write(p, t): (ROOT / p).write_text(t, encoding='utf-8', newline='\n')
def fn(t, name):
    m = re.search(r'CREATE (?:OR REPLACE )?FUNCTION public\.' + name + r'\(.*?\$f\$;', t, re.S)
    if not m: raise ValueError(name)
    return m[0]
def digest(t): return hashlib.md5(t.split('AS $f$')[1].split('$f$;')[0].encode()).hexdigest()
def lit(t):
    return ("E'" + t.replace('\\', '\\\\').replace("'", "''") + "'") if '\\' in t else "'" + t.replace("'", "''") + "'"

N = '20270203a_izometrie_clase_drept_ctc'
M16 = read('supabase/migrations/20270116a_izometrie_coordonate_clase_subcontr.sql')
M21 = read('supabase/migrations/20270121a_izometrie_ndt_drept_ctc.sql')
names = ['fn_sud_clase_incarca', 'fn_sud_clase_confirma', 'fn_sud_clase_anuleaza']
sigs = ['bigint, text, text, text, jsonb', 'bigint, integer, jsonb', 'bigint, integer, text']
old = [fn(M16, n).replace('CREATE FUNCTION', 'CREATE OR REPLACE FUNCTION', 1) for n in names]
new = [re.sub(r"public.fn_sud_drept\((.*), 'scriere'\)", r'public.fn_sud_drept_clase(\1)', f).replace(
    "'sud: doar managerul de proiect'", "'sud: doar managerul de proiect sau responsabilul CTC'") for f in old]
helper = '''CREATE FUNCTION public.fn_sud_drept_clase(p_proiect bigint) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $f$
  SELECT coalesce(public.fn_sud_drept_buletine(p_proiect), false)
$f$;'''
acl = '''REVOKE ALL ON FUNCTION public.fn_sud_drept_clase(bigint) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.fn_sud_drept_clase(bigint) TO authenticated;'''
polnames = ['sud_doc_incarcare', 'sud_doc_r_ins']
oldpol = [re.search(r'CREATE POLICY ' + n + r' .*?;', M16, re.S)[0] for n in polnames]
oldpol = [re.sub(r'CREATE POLICY (\w+) ON storage.objects .*?\n', r'ALTER POLICY \1 ON storage.objects\n', p) for p in oldpol]
rx = r'^clase-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.txt$'
right = "public.fn_sud_drept(split_part(name, '/', 1)::bigint, 'scriere')"
newright = "(" + right + " OR (public.fn_sud_drept_clase(split_part(name, '/', 1)::bigint) AND split_part(name, '/', 3) ~ " + lit(rx) + "))"
newpol = [p.replace(right, newright) for p in oldpol]
if '--politici-sql' in sys.argv:
    (ROOT / '.tmp').mkdir(exist_ok=True)
    write('.tmp/20270203a_politici_sql.json', json.dumps({'old': oldpol, 'new': newpol}))
    raise SystemExit(0)
# Texte deparsate independent cu PGlite din instructiunile de mai sus (snapshot revizuit, nu citire live la apply).
policy_texts = json.loads(read('scripts/pglite/fixturi/20270203a_politici.json'))

def funcs_guard(bodies, added, stage):
    rows = [(f'public.{n}({s})', digest(f), 'plpgsql', 'v', True, True) for n, s, f in zip(names, sigs, bodies)]
    rows += [('public.fn_sud_drept_buletine(bigint)', digest(fn(M21, 'fn_sud_drept_buletine')), 'sql', 's', True, True),
             ('public.fn_sud_doc_fisier_ok(bigint, bigint, text)', digest(fn(M16, 'fn_sud_doc_fisier_ok')), 'sql', 's', False, False)]
    if added: rows += [('public.fn_sud_drept_clase(bigint)', digest(helper), 'sql', 's', True, True)]
    rows = [r + ('bigint' if 'fn_sud_clase_incarca(' in r[0] else 'integer' if 'fn_sud_clase_confirma(' in r[0] else 'void' if 'fn_sud_clase_anuleaza(' in r[0] else 'boolean',) for r in rows]
    vals = ',\n'.join('    (' + ', '.join(str(x).lower() if isinstance(x, bool) else lit(x) for x in r) + ')' for r in rows)
    return f'''  IF EXISTS (SELECT 1 FROM (VALUES
{vals}) a(sig, amprenta, limbaj, volatil, definer, cu_auth, rezultat)
    LEFT JOIN pg_proc p ON p.oid = to_regprocedure(a.sig)
    LEFT JOIN pg_language l ON l.oid = p.prolang
    WHERE p.oid IS NULL OR md5(replace(p.prosrc, chr(13), '')) IS DISTINCT FROM a.amprenta
       OR pg_get_userbyid(p.proowner) IS DISTINCT FROM 'postgres' OR p.prosecdef IS DISTINCT FROM a.definer
       OR p.proconfig IS DISTINCT FROM ARRAY['search_path=public, pg_temp']
       OR l.lanname IS DISTINCT FROM a.limbaj OR p.provolatile::text IS DISTINCT FROM a.volatil
       OR p.proretset OR p.prorettype IS DISTINCT FROM to_regtype(a.rezultat)
       OR has_function_privilege('authenticated', p.oid, 'EXECUTE') IS DISTINCT FROM a.cu_auth
       OR (SELECT string_agg(CASE WHEN e.grantee = 0 THEN 'PUBLIC' ELSE pg_get_userbyid(e.grantee) END || '=' || e.privilege_type || ':' || e.is_grantable::text || ':' || pg_get_userbyid(e.grantor), ',' ORDER BY e.grantee::regrole::text, e.privilege_type)
             FROM aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) e)
          IS DISTINCT FROM CASE WHEN a.cu_auth THEN 'authenticated=EXECUTE:false:postgres,postgres=EXECUTE:false:postgres' ELSE 'postgres=EXECUTE:false:postgres' END) THEN
    RAISE EXCEPTION '20270203a {stage}: functii corp / owner / DEFINER / cale / ACL';
  END IF;
'''

def policies_guard(which, stage):
    vals = ',\n'.join(f'    ({lit(n)}, {str(n == polnames[0]).lower()}, {lit(policy_texts[which][n])})' for n in polnames)
    return f'''  IF EXISTS (SELECT 1 FROM (VALUES
{vals}) a(n, permisiva, expresie)
    LEFT JOIN pg_policy p ON p.polrelid = 'storage.objects'::regclass AND p.polname = a.n
    WHERE p.polname IS NULL OR p.polcmd IS DISTINCT FROM 'a'::"char" OR p.polpermissive IS DISTINCT FROM a.permisiva
       OR p.polroles IS DISTINCT FROM ARRAY['authenticated'::regrole::oid] OR p.polqual IS NOT NULL
       OR regexp_replace(pg_get_expr(p.polwithcheck, p.polrelid), '\\s+', ' ', 'g') IS DISTINCT FROM a.expresie) THEN
    RAISE EXCEPTION '20270203a {stage}: politici Storage text / rol / comanda';
  END IF;
'''

proto = M21[M21.index('DO $pre$'):M21.index("  IF to_regclass('public.sud_buletine')")].replace('20270121a_izometrie_ndt_drept_ctc', N).replace('20270121a', '20270203a')
gates = '''  IF to_regprocedure('public.fn_izo_porti_lipsa()') IS NULL THEN RAISE EXCEPTION '20270203a: portile lipsesc'; END IF;
  IF public.fn_izo_porti_lipsa() IS DISTINCT FROM '{}'::text[] THEN
    RAISE EXCEPTION '20270203a: portile Izometrie nu sunt verzi';
  END IF;
'''
absent = '''  IF EXISTS (SELECT 1 FROM pg_proc WHERE pronamespace = 'public'::regnamespace AND proname = 'fn_sud_drept_clase') THEN
    RAISE EXCEPTION '20270203a: fn_sud_drept_clase exista deja';
  END IF;
'''
stamps = M21[M21.index("  EXECUTE format('COMMENT ON FUNCTION public.fn_izo_porti_definitii()"):M21.index('  -- IZO POST')]
def finish(n): return f'''  IF current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '{n}:' || txid_current() THEN
    RAISE EXCEPTION '20270203a: garda final invalida';
  END IF;
  RAISE NOTICE '20270203a: sfarsit la % ms de la BEGIN', round(extract(epoch FROM clock_timestamp() - now()) * 1000);
END $post$;
'''
header = f'''-- Version 20270203120000. NEAPLICAT. Runner: scripts/livrare_migrare.sh --plafon-tranzactie-ms 15000 --plafon-extins --amprenta-globala <md5> --diferente-globale
-- PLAFONUL EXTINS: aceeasi clasa Izometrie ca 20270121a / 20270133a; amprenta globala depaseste bugetul standard pe productie.
-- Manifest: supabase/migrations/{N}.l15.tsv (generat de coordonator pe clona, L15 v2).
-- Numar liber LOCAL; verificarea tuturor branch-urilor origin ramane coordonatorului (fara Git aici).
-- Decizia owner 28.11.2026: CTC activ cu citirea proiectului poate incarca / confirma / anula CLASE.
-- Doar dreptul + mesajul 42501 se schimba in corpurile 20270116a; coordonate / subcontractor / export neatinse.
-- Lock-uri RPC neschimbate: tronson FOR UPDATE -> sursa FOR UPDATE -> intervale.
-- Storage CTC: numai clase-<uuid minuscul>.txt; MP / owner pastreaza scrierea existenta.
-- Fara scrieri de date. Runnerul furnizeaza BEGIN / COMMIT si fingerprint global L15 v2.
-- Revenire: supabase/revenire/{N}_ROLLBACK.sql; 2000 ms, fara amprenta globala.
'''
mig = header + proto + gates + absent + funcs_guard(old, False, 'pre') + policies_guard('old', 'pre') + 'END $pre$;\n\n'
mig += helper + '\n' + acl + '\n\n' + '\n\n'.join(new + newpol) + '\n\nDO $post$\nBEGIN\n'
mig += funcs_guard(new, True, 'post') + policies_guard('new', 'post') + stamps + gates + finish(N)
write(f'supabase/migrations/{N}.sql', mig)
revproto = proto.replace(N, N + '_ROLLBACK').replace('15000', '2000')
a = revproto.index('  IF NOT EXISTS (SELECT 1 FROM pg_class c WHERE c.relnamespace = pg_my_temp_schema()')
b = revproto.index("  PERFORM set_config('lock_timeout'", a)
revproto = revproto[:a] + revproto[b:]
revproto = revproto.replace(' --plafon-extins', '')
rev = f'-- REVENIRE {N}. Runner: scripts/livrare_migrare.sh --plafon-tranzactie-ms 2000 (fara amprenta globala).\n-- Datele claselor raman valide; revenirea restaureaza numai codul si politicile, fara stergere de date.\n'
rev += revproto + gates + funcs_guard(new, True, 'revenire pre') + policies_guard('new', 'revenire pre') + 'END $pre$;\n\n'
rev += '\n\n'.join(old + oldpol) + '\nDROP FUNCTION public.fn_sud_drept_clase(bigint);\n\nDO $post$\nBEGIN\n'
rev += funcs_guard(old, False, 'revenire post') + policies_guard('old', 'revenire post') + absent + stamps + gates + finish(N + '_ROLLBACK')
write(f'supabase/revenire/{N}_ROLLBACK.sql', rev)
entries = [('functie', f'functie public.{n}({s.replace(", ", ",")})', 'schimbat') for n, s in zip(names, sigs)]
entries += [('functie', 'functie public.fn_sud_drept_clase(bigint)', 'creat')]
entries += [('politica', 'politica storage.objects.' + n, 'schimbat') for n in polnames]
write(f'supabase/tests/{N}.l15.obiecte.tsv', '# Allow-list revizuita: trei corpuri, dreptul claselor si cele doua politici.\n' + ''.join('\t'.join(r) + '\n' for r in sorted(entries)))
