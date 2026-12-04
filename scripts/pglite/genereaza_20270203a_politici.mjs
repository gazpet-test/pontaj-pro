// Snapshot independent al deparsarii PostgreSQL; numai PGlite in memorie.
// Reproducere: python scripts/pglite/genereaza_20270203a.py --politici-sql
// node scripts/pglite/genereaza_20270203a_politici.mjs
// python scripts/pglite/genereaza_20270203a.py
import { PGlite } from '@electric-sql/pglite'
import { readFileSync, writeFileSync } from 'node:fs'
const db = await PGlite.create()
await db.exec(`CREATE ROLE authenticated; CREATE SCHEMA storage; CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS 'SELECT NULL::uuid';
CREATE TABLE storage.objects(bucket_id text, name text, owner_id text);
CREATE TABLE public.executie_tronsoane(id bigint, proiect_id bigint);
CREATE FUNCTION public.fn_sud_drept(bigint,text) RETURNS boolean LANGUAGE sql AS 'SELECT false';
CREATE FUNCTION public.fn_sud_drept_clase(bigint) RETURNS boolean LANGUAGE sql AS 'SELECT false';`)
const sql = JSON.parse(readFileSync('.tmp/20270203a_politici_sql.json', 'utf8'))
const out = {}
for (const stage of ['old', 'new']) {
  if (stage === 'old') for (const [i, name] of ['sud_doc_incarcare', 'sud_doc_r_ins'].entries()) {
    await db.exec(`CREATE POLICY ${name} ON storage.objects ${i ? 'AS RESTRICTIVE' : ''} FOR INSERT TO authenticated WITH CHECK (false)`)
  }
  await db.exec(sql[stage].join('\n'))
  out[stage] = Object.fromEntries((await db.query(`SELECT polname, regexp_replace(pg_get_expr(polwithcheck,polrelid), '\\s+', ' ', 'g') AS expr FROM pg_policy ORDER BY polname`)).rows.map(r => [r.polname, r.expr]))
}
writeFileSync('scripts/pglite/fixturi/20270203a_politici.json', JSON.stringify(out, null, 2) + '\n')
await db.close()
