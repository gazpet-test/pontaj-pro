// Proba de PARITATE (L19) a ecranului de activare / intrare F1d cu funcțiile SQL ale migrării 20270306b, pe PGlite 0.4.x (PostgreSQL 17.5),
// în memorie - NU atinge nicio bază reală. Ecranul dublează, DOAR ca ajutor pentru om (serverul decide), patru reguli ale serverului:
//   numele (fn_portal_nume_cheie), telefonul (fn_portal_telefon_e164), PIN-ul slab fără fișă (fn_portal_pin_slab(p, NULL)) și forma codului
//   de activare (normalizarea + expresia din fn_portal_activare_confirma).
// Funcțiile SQL se iau VERBATIM din migrare (blocul CREATE FUNCTION ... $fn$;) și se compară cu src/portal/portalIntrareLogica.js pe același
// tabel de cazuri: PIN-urile = TOATE cele 1.000.000 de combinații de 6 cifre + forme greșite; numele / telefoanele / codurile = cazuri scrise
// de mână + cazuri aleatoare (sămânță fixă). Excepție declarată: caracterele non-ASCII a căror literă mică e ASCII (semnul Kelvin U+212A,
// İ U+0130) depind de locale-ul bazei; ecranul le tratează ca separatori, serverul decide.
// Rulare (din rădăcină): npm install --prefix .tmp/pglite @electric-sql/pglite@0.4 && node scripts/pglite/test_portal_f1d_paritate.mjs
import { readFileSync, existsSync } from 'node:fs'
import { join, resolve, dirname } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')
const PGLITE_DIR = process.env.PGLITE_DIR ? resolve(process.env.PGLITE_DIR)
  : (existsSync(join(ROOT, '.tmp/pglite/node_modules/@electric-sql/pglite')) ? join(ROOT, '.tmp/pglite') : ROOT)
const { PGlite } = await import(pathToFileURL(join(PGLITE_DIR, 'node_modules/@electric-sql/pglite/dist/index.js')).href)
// --logica <cale>: altă copie a logicii ecranului (probele de mutanți: o abatere trebuie să facă proba să pice)
const iL = process.argv.indexOf('--logica')
const L = await import(pathToFileURL(iL > 0 ? resolve(process.argv[iL + 1]) : join(ROOT, 'src/portal/portalIntrareLogica.js')).href)
const MIG = readFileSync(join(ROOT, 'supabase/migrations/20270306b_portal_f1c_login_conturi.sql'), 'utf8').replace(/\r/g, '')

let esec = 0, nrOk = 0
const ok = (cond, msg) => { if (cond) { nrOk++; console.log('  OK  ' + msg) } else { esec++; console.log('  NU  ' + msg) } }

// blocul unei funcții, verbatim din migrare
function bloc(nume) {
  const i = MIG.indexOf(`CREATE FUNCTION public.${nume}(`)
  if (i < 0) throw new Error('lipsește ' + nume)
  const j = MIG.indexOf('$fn$;', i)
  return MIG.slice(i, j + 5)
}
// normalizarea și expresia codului, extrase din fn_portal_activare_confirma
const ACT = bloc('fn_portal_activare_confirma')
const NORM = "upper(regexp_replace(coalesce(p_cod, ''), '[^0-9A-Za-z]', '', 'g'))"
ok(ACT.includes(`v_cod text := ${NORM};`), 'normalizarea codului din migrare = cea așteptată de probă')
const mRe = /v_cod !~ '([^']+)'/.exec(ACT)
ok(!!mRe, 'expresia formei codului găsită în migrare')
ok(mRe && mRe[1] === L.RE_COD.source, `expresia codului din ecran = cea din migrare (${mRe && mRe[1]})`)

const db = await PGlite.create()
await db.exec('CREATE TABLE public.employees (id integer PRIMARY KEY, data_nasterii date, cnp text, telefon text);')
for (const f of ['fn_portal_nume_cheie', 'fn_portal_telefon_e164', 'fn_portal_pin_slab']) await db.exec(bloc(f))
const enc = (await db.query("SELECT current_setting('server_encoding') e, (SELECT datctype FROM pg_database WHERE datname = current_database()) c")).rows[0]
console.log(`PGlite: encoding ${enc.e}, ctype ${enc.c}`)

// generator determinist (sămânță fixă)
let s = 20270306
const rnd = n => { s = (s * 1103515245 + 12345) & 0x7fffffff; return s % n }
const alege = sir => sir[rnd(sir.length)]

async function compara(eticheta, valori, sqlExpr, js, tip = 'text') {
  const dif = []
  for (let k = 0; k < valori.length; k += 50000) {
    const felie = valori.slice(k, k + 50000)
    const r = await db.query(`SELECT x.i::int AS i, ${sqlExpr} AS r FROM unnest($1::text[]) WITH ORDINALITY AS x(v, i)`, [felie])
    for (const row of r.rows) {
      const v = felie[row.i - 1]
      const a = row.r, b = js(v)
      if ((tip === 'bool' ? !!a !== !!b : (a ?? null) !== (b ?? null))) dif.push({ v, sql: a, js: b })
    }
  }
  ok(dif.length === 0, `${eticheta}: ${valori.length} cazuri, ${dif.length} diferențe${dif.length ? ' ex. ' + JSON.stringify(dif.slice(0, 5)) : ''}`)
}

// ── numele ──
const NUME = ['Popescu Ion', '  ion   POPESCU ', 'ȘTEFĂNESCU Țicu-Mihai', 'Ştefănescu Ţicu-Mihai', 'Îonescu Ână', 'Ion', '', '   ', '---', 'O\'Neil Ana',
  'Pop Ion Ion', 'pop.ion', 'Pop_Ion', 'Pop\tIon', 'Pop\nIon', 'POP2 ION3', '12 34', 'Élodie Brâncuși', 'Müller Hans', 'Straße Ana', 'Pop 😀 Ion',
  'a'.repeat(99) + ' ' + 'b'.repeat(100), 'a'.repeat(100) + ' ' + 'b'.repeat(100), 'z y x w', 'B a', 'Ăă Ââ', 'Ț ț', 'ș Ș ş Ş']
const ALF_NUME = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZăâîșşțţĂÂÎȘŞȚŢ0123456789 -.\'_éü'
for (let k = 0; k < 20000; k++) { let x = ''; const n = rnd(40); for (let q = 0; q < n; q++) x += alege(ALF_NUME); NUME.push(x) }
await compara('numele (fn_portal_nume_cheie)', NUME, 'public.fn_portal_nume_cheie(x.v)', L.numeCheie)

// ── telefonul ──
const TEL = ['0722123456', '0722 123 456', '0722-123-456', '(0722) 123.456', '+40722123456', '+40 722 123 456', '0040722123456', '40722123456', '0212345678',
  '072212345', '07221234567', '+4072212345678', '+33612345678', '', '0722/123/456', '0722\t123\t456', '0722\n123456', '+40-722-123-456', '0 0 4 0 7 2 2 1 2 3 4 5 6', '7'.repeat(41)]
const ALF_TEL = '0123456789 +-().\t/'
for (let k = 0; k < 20000; k++) { let x = alege(['07', '+407', '00407', '407', '']); const n = 4 + rnd(12); for (let q = 0; q < n; q++) x += alege(ALF_TEL); TEL.push(x) }
await compara('telefonul (fn_portal_telefon_e164)', TEL, 'public.fn_portal_telefon_e164(x.v)', L.telefonE164)

// ── PIN-ul slab (fără fișă): toate cele 1.000.000 de PIN-uri + forme greșite ──
const PIN = []
for (let p = 0; p < 1000000; p++) PIN.push(String(p).padStart(6, '0'))
PIN.push('', '12345', '1234567', 'abcdef', '12a456', ' 12345', '١٢٣٤٥٦')
await compara('PIN slab (fn_portal_pin_slab(p, NULL))', PIN, 'public.fn_portal_pin_slab(x.v, NULL)', L.pinSlab, 'bool')

// ── forma codului de activare ──
const COD = ['ABCDE23456', 'abcde-23456', 'ABCDE-2345O', 'ABCDE23456ABCDE23456ABCD', '123456', '123 456', '12345', 'ABCDEFGHJK', 'ABCDEFGHIK', 'ABCDLFGHJK',
  '', '   ', 'abcde_23456', 'ÄBCDE23456', 'ABCDE-23456-', 'ABCDE23456ABCDE23456ABC', 'ABCDE23456ABCDE23456ABCDE', '1234567890']
const ALF_COD = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz- _.'
for (let k = 0; k < 30000; k++) { let x = ''; const n = alege([6, 7, 10, 11, 12, 24, 25, 26, rnd(30)]); for (let q = 0; q < n; q++) x += alege(ALF_COD); COD.push(x) }
const sqlCod = `(upper(regexp_replace(coalesce(x.v, ''), '[^0-9A-Za-z]', '', 'g')) ~ '${mRe ? mRe[1] : '^$'}')`
await compara('forma codului (normalizare + expresia din fn_portal_activare_confirma)', COD, sqlCod, v => L.tipCod(v) !== null, 'bool')
// Jakarinos r1 P2-4: validatorul EFECTIV al ecranului (problemaCod) acceptă exact ce acceptă serverul (și codurile numai din cifre 2-9)
for (let k = 0; k < 5000; k++) { let x = ''; const n = alege([10, 24]); for (let q = 0; q < n; q++) x += alege('23456789'); COD.push(x) }
await compara('validatorul ecranului (problemaCod === null) = forma serverului', COD, sqlCod, v => L.problemaCod(v) === null, 'bool')
await compara('normalizarea codului', COD, "upper(regexp_replace(coalesce(x.v, ''), '[^0-9A-Za-z]', '', 'g'))", L.normalizeazaCod)

// ── forma cheii de dispozitiv: cea generată de ecran trece de verificarea serverului (p_cheie ~ '^[0-9a-f]{64}$') ──
const LOGIN = bloc('fn_portal_login')
ok(LOGIN.includes("p_cheie !~ '^[0-9a-f]{64}$'") && ACT.includes("p_cheie !~ '^[0-9a-f]{64}$'"), 'serverul cere cheia ca 64 de caractere hex (login + activare)')
const chei = Array.from({ length: 200 }, () => L.cheieNoua())
const rk = await db.query("SELECT bool_and(c ~ '^[0-9a-f]{64}$') AS t, count(DISTINCT c)::int AS n FROM unnest($1::text[]) c", [chei])
ok(rk.rows[0].t === true && rk.rows[0].n === 200, 'cheile generate de ecran (200) au forma cerută de server și sunt distincte')

await db.close()
console.log(`\nREZULTAT: ${nrOk} OK, ${esec} NU`)
process.exit(esec ? 1 : 0)
