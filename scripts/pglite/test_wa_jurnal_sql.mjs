// Proba LOCALĂ (PGlite, nicio bază reală) a SQL-ului pe care scripts/wa/wa_jurnal.py îl trimite lui psql pe stdin (driverul „psql”):
// Python generează SQL-ul (sql_apel_psql: fiecare valoare = convert_from(decode('<base64>', 'base64'), 'UTF8')::<tip>), PGlite îl EXECUTĂ pe funcții-ecou
// și valoarea întoarsă trebuie să fie EXACT cea trimisă: newline / CR, ghilimele simple și duble, backslash, `:'a0'` / `:a1` (variabile psql), `$$`,
// diacritice + emoji, șir gol, 1 MB de text, lot jsonb de 500 de mesaje, o încercare de injecție (tabelul-martor rămâne). NUL = eroare explicită (nu trunchiere).
// Plus: SQL-ul nu conține, în afara literalilor base64, nimic pe care psql l-ar interpola (`:` izolat, `\`).
// Rulare (din rădăcina repo-ului; cere bash + python3 în PATH): node scripts/pglite/test_wa_jurnal_sql.mjs   (PGLITE_DIR ca la celelalte probe)
import { existsSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { dirname, resolve, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')
const PGLITE_DIR = process.env.PGLITE_DIR ? resolve(process.env.PGLITE_DIR) : (existsSync(join(ROOT, '.tmp/pglite/node_modules/@electric-sql/pglite')) ? join(ROOT, '.tmp/pglite') : ROOT)
const { PGlite } = await import(pathToFileURL(join(PGLITE_DIR, 'node_modules/@electric-sql/pglite/dist/index.js')).href)

let esec = 0, nrOk = 0
const ok = (cond, msg) => { if (cond) { nrOk++; console.log('  OK  ' + msg) } else { esec++; console.log('  NU  ' + msg) } }
const ch = (...c) => String.fromCodePoint(...c)

// cazurile: [eticheta, tip, valoare]
const lot = Array.from({ length: 500 }, (_, i) => ({ cheie_sursa: `k${String(i).padStart(6, '0')}`, directie: 'primit', ora_mesaj: '2026-12-06T08:00:00Z', text: `ă'\\\n"$$:'a0'` + 'x'.repeat(2000) }))
const CAZURI = [
  ['text simplu', 'text', 'Buna, ai primit PV-ul?'],
  ['newline + CR', 'text', 'linie1\r\nlinie2\rlinie3\n'],
  ['ghilimele simple si duble', 'text', `it's "quoted" ''dublu''`],
  ['backslash', 'text', 'a\\b \\\\ \\\' \\n literal'],
  ['variabile psql in text', 'text', ":'a0' :a1 :\"a2\" :{?a3} \\set x 1 \\gset"],
  ['dolari', 'text', '$$ $f$ $1 dolar$$'],
  ['diacritice + emoji', 'text', 'ăîșțâ ĂÎȘȚÂ ' + ch(0x1F600) + ch(0x2003)],
  ['sir gol', 'text', ''],
  ['injectie', 'text', "x'); DROP TABLE martor; --"],
  ['1 MB de text', 'text', 'm'.repeat(1024 * 1024)],
  ['uuid', 'uuid', 'b0000000-0000-4000-8000-000000000001'],
  ['bigint', 'bigint', 9007199254740991],
  ['int', 'int', -42],
  ['bool adevarat', 'bool', true],
  ['bool fals', 'bool', false],
  ['moment cu fus', 'ts', '2026-12-07T10:01:00+02:00'],
  ['lot jsonb de 500 de mesaje', 'jsonb', lot],
  ['jsonb cu chei ciudate', 'jsonb', { "a'b": 'c\\d', '$$': [1, null, true], 'k:\'x': ch(0x1F600) }],
]

const PY = `
import sys, json
sys.path.insert(0, sys.argv[1])
import wa_jurnal as J
cazuri = json.load(sys.stdin)
out = []
for et, tip, v in cazuri:
    try: out.append({"sql": J.sql_apel_psql("public.ecou_" + tip, [(v, tip)])})
    except Exception as e: out.append({"eroare": type(e).__name__ + ": " + str(e)})
out.append({"sql_null": J.sql_apel_psql("public.ecou_text", [(None, "text")])})
out.append({"sql_nul": J.sql_apel_psql("public.ecou_text", [("a" + chr(0) + "b", "text")])})
print(json.dumps(out))
`
const py = JSON.parse(execFileSync('bash', ['-c', 'exec python3 -X utf8 -c "$1" "$2"', '_', PY, join(ROOT, 'scripts/wa')],
  { input: JSON.stringify(CAZURI), encoding: 'utf8', maxBuffer: 1 << 28 }))

const db = await PGlite.create()
await db.exec(`
  CREATE TABLE public.martor (id int); INSERT INTO public.martor VALUES (1);
  CREATE FUNCTION public.ecou_text(p text) RETURNS text LANGUAGE sql AS $f$ SELECT p $f$;
  CREATE FUNCTION public.ecou_uuid(p uuid) RETURNS uuid LANGUAGE sql AS $f$ SELECT p $f$;
  CREATE FUNCTION public.ecou_bigint(p bigint) RETURNS bigint LANGUAGE sql AS $f$ SELECT p $f$;
  CREATE FUNCTION public.ecou_int(p integer) RETURNS integer LANGUAGE sql AS $f$ SELECT p $f$;
  CREATE FUNCTION public.ecou_bool(p boolean) RETURNS boolean LANGUAGE sql AS $f$ SELECT p $f$;
  CREATE FUNCTION public.ecou_ts(p timestamptz) RETURNS timestamptz LANGUAGE sql AS $f$ SELECT p $f$;
  CREATE FUNCTION public.ecou_jsonb(p jsonb) RETURNS jsonb LANGUAGE sql AS $f$ SELECT p $f$;`)

const egal = (a, b) => JSON.stringify(sorteaza(a)) === JSON.stringify(sorteaza(b))
function sorteaza(x) { return Array.isArray(x) ? x.map(sorteaza) : (x && typeof x === 'object') ? Object.fromEntries(Object.keys(x).sort().map(k => [k, sorteaza(x[k])])) : x }

console.log('1. SQL-ul generat de Python, executat: valoarea întoarsă = valoarea trimisă')
for (let i = 0; i < CAZURI.length; i++) {
  const [et, tip, v] = CAZURI[i]
  const g = py[i]
  if (g.eroare) { ok(false, `${et}: Python a refuzat (${g.eroare})`); continue }
  const fara = g.sql.replace(/'[A-Za-z0-9+/=]*'/g, "''")
  ok(!/\\/.test(fara) && !/(?<!:):(?!:)/.test(fara) && !/\$/.test(fara), `${et}: în afara literalilor base64 nu e nimic interpolabil de psql (\\, : izolat, $)`)
  let r
  try { r = (await db.query(g.sql)).rows[0] } catch (e) { ok(false, `${et}: execuția a picat: ${e.message}`); continue }
  const t = Object.values(r)[0]
  let bun
  if (tip === 'text') bun = t === v
  else if (tip === 'uuid') bun = t === v.toLowerCase()
  else if (tip === 'bigint' || tip === 'int') bun = t === String(v)
  else if (tip === 'bool') bun = t === String(v)
  else if (tip === 'ts') bun = new Date(t.replace(' ', 'T').replace(/\+00$/, 'Z')).getTime() === new Date(v).getTime()
  else bun = egal(JSON.parse(t), v)
  ok(bun, `${et}: dus-întors exact` + (bun ? '' : ` (primit ${String(t).slice(0, 80)})`))
}
ok((await db.query('SELECT count(*)::int AS n FROM public.martor')).rows[0].n === 1, 'tabelul-martor există încă după textul cu „DROP TABLE” (nimic interpretat)')
const rn = (await db.query(py[CAZURI.length].sql_null)).rows[0]
ok(Object.values(rn)[0] === null, 'NULL rămâne NULL (NULL::text, fără literal)')
let nul
try { await db.query(py[CAZURI.length + 1].sql_nul); nul = 'executat' } catch (e) { nul = e.code || e.message }
ok(nul !== 'executat', `textul cu NUL = eroare explicită a BD (${nul}), nu trunchiere tăcută`)
await db.close()

console.log(esec ? `\nEȘEC: ${esec} verificări picate (${nrOk} trecute)` : `\nTOATE VERIFICĂRILE AU TRECUT (${nrOk})`)
process.exit(esec ? 1 : 0)
