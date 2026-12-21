// v3.4 (20270229c, 17.12.2026): funcția SQL testată ca fn_sud_cod_normalizeaza = v3.4 (seria „SCP”: „T4SCP1”, „GAZPET TR4 SCP1R2”, cheia „T4S1#SCP”);
//   corpul v3.3 (20270229a) rulează alături ca v33_cod_normalizeaza, iar TOATE verificările v3.3 de mai jos rulează pe ieșirea lui, neschimbate. Nou:
//   „v3.4 = v3.3 EXACT (jsonb), în afară de textele în forma v3.4 (refuzate de v3.3), citite cu sufixul '#SCP'”, pe tabel, setul generat, granițe,
//   setul v3.3 și un set v3.4; replicile Python / JS = SQL v3.4.
// v3.3 (20270229a, 16.12.2026): funcția SQL testată ca fn_sud_cod_normalizeaza = v3.3 (sudurile NOI de pe T10: „T10S82/ANOU”, „T10SX1NOU”, cheia
//   „T10S1#SXNOU”); corpul v3.2 (20270132a) rulează alături ca v32_cod_normalizeaza și TOATE verificările v3.2 de mai jos (v3.1 / v3 / v2, compatibilitate,
//   granițe) rulează pe ieșirea v3.2, neschimbate. Nou: „v3.3 = v3.2 EXACT (jsonb), în afară de textele care se potrivesc formelor v3.3 (refuzate de
//   v3.2), citite cu sufixul '/<L>NOU' / '#SXNOU'”, pe tabel, pe setul generat, pe granițe și pe un set v3.3; replicile Python / JS = SQL v3.3.
// Paritatea normalizatorului de cod de sudură: funcția SQL REALĂ (fn_sud_cod_normalizeaza din migrarea 20270132a — v3.2: sudura suplimentară
// „/k” în sufix, după serie și traversare, peste v3.1 din 20270125a: traversarea de drum „TD<n>” ca „@TD<n>”, peste v3 din 20270124a: seriile
// SA / SW / SR, BIS / NOU, și remedierea numerotată din 20270120a — și fn_sud_tronson_nr din 20270114a, copiate textual) rulată în PGlite pe cazurile
// din scripts/ctc/ndt_import/cazuri_cod_sql.json.
// v3.2 r4 (compatibilitatea, excepția acceptată de coordonator 03.12.2026): fără „/” = v3.1 EXACT; cu „/” dar fără „/<cifră>” = stare + cheie + câmpuri
//   v3.1, motivul același sau perechea din lista ÎNCHISĂ EXCEPTII_COMPAT („/” fără număr → 'suplimentara_fara_numar'); pe tabel, setul generat și setul (c).
// v3.2 r5: perechile din listă se acceptă DOAR pe textul gardat (ASCII tipăribil, garda normalizatorului) cu „/” la capăt; proba predicatului pe
//   perechi ipotetice (pozitive + negative: „SW65/RR”, „SW65/A”, tab / NBSP / sfârșit de rând) rulează înaintea parității.
// v3.2: „v3.2 = v3.1 EXACT (jsonb) pe tot ce v3.1 citește” (corpul v3.1 din 20270125a, sub alt nume), pe refuzurile v3.1 fără „/” același motiv, iar
//   comparațiile v3 / v2 de mai jos rămân pe codurile fără „/” (setul v3 + v3.1 neschimbat) + un set nou de 22500 de coduri cu „/k” (sămânța 20270132:
//   15000 amestecate, mai ales refuzuri, + 7500 de forme reale combinate).
// Fără argumente: verifică „asteptat” din fișier = ieșirea SQL (cod de ieșire 1 la orice diferență), apoi un SET GENERAT determinist (combinații de
//   prefix / tronson / traversare / serie / număr / marcaj / rest / tronson de context) pe care compară SQL = Python (cod_sudura.py) = JS
//   (src/lib/izoNdt.js), „v3.1 = v3 EXACT (jsonb) pe tot ce v3 citește” (corpul v3 din 20270124a, în aceeași bază sub alt nume; ramura nouă doar
//   unde v3 refuza, iar pe refuzurile v3 fără „TD” / „@” motivul rămâne același) și „v3.1 = v2 pe tot ce v2 recunoaște”, cu SINGURA abatere „RR”
//   (r3 v3: sufixul rămas terminat în R după scoaterea remedierii → 'remediere_ambigua'), plus idempotența pe TOATE codurile acceptate: cheia
//   canonică recitită = aceeași cheie (SQL, Python și JS, fiecare pe propria ieșire).
// --genereaza: rescrie „asteptat” din ieșirea SQL (după o schimbare a migrării sau a cazurilor; apoi se revede diff-ul).
// Rulare din rădăcina repo-ului: npm install --no-save @electric-sql/pglite && node scripts/pglite/test_ndt_import_cod_local.mjs
// (sau PGLITE_DIR=<folder cu node_modules/@electric-sql/pglite>; Python: PYTHON=<interpretor>, implicit „python”).
import { readFileSync, writeFileSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { dirname, resolve, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')
const MIG14 = join(ROOT, 'supabase/migrations/20270114a_izometrie_buletine_ndt.sql')
const MIG20 = join(ROOT, 'supabase/migrations/20270120a_izometrie_ndt_remediere.sql')
const MIG24 = join(ROOT, 'supabase/migrations/20270124a_izometrie_cod_sudura_v3.sql')
const MIG25 = join(ROOT, 'supabase/migrations/20270125a_izometrie_cod_sudura_v31.sql')
const MIG32 = join(ROOT, 'supabase/migrations/20270132a_izometrie_cod_sudura_v32.sql')
const MIG33 = join(ROOT, 'supabase/migrations/20270229a_izometrie_cod_sudura_v33.sql')
const MIG34 = join(ROOT, 'supabase/migrations/20270229c_izometrie_cod_sudura_v34.sql')
const CAZURI = join(ROOT, 'scripts/ctc/ndt_import/cazuri_cod_sql.json')
const { PGlite } = process.env.PGLITE_DIR
  ? await import(pathToFileURL(join(process.env.PGLITE_DIR, 'node_modules/@electric-sql/pglite/dist/index.js')).href)
  : await import('@electric-sql/pglite')
const { normalizeazaRandBuletin, codSuduraExport } = await import(pathToFileURL(join(ROOT, 'src/lib/izoNdt.js')).href)

// funcțiile, exact cum sunt în migrări (de la CREATE [OR REPLACE] FUNCTION până la terminatorul lor)
function bloc(fisier, nume, sfarsit) {
  const sql = readFileSync(fisier, 'utf8').replace(/\r\n/g, '\n')
  const cap = [`CREATE FUNCTION public.${nume}(`, `CREATE OR REPLACE FUNCTION public.${nume}(`].find(c => sql.includes(c))
  if (!cap) throw new Error(`${nume} nu e în ${fisier}`)
  const i = sql.indexOf(cap)
  if (sql.indexOf(cap, i + 1) >= 0) throw new Error(`${nume} apare de mai multe ori în ${fisier}`)
  const j = sql.indexOf(sfarsit, i)
  if (j < 0) throw new Error(`${nume}: terminatorul lipsește`)
  return sql.slice(i, j + sfarsit.length)
}
const fnCod = bloc(MIG34, 'fn_sud_cod_normalizeaza', 'END $f$;')
const fnCodV33 = bloc(MIG33, 'fn_sud_cod_normalizeaza', 'END $f$;').replace('FUNCTION public.fn_sud_cod_normalizeaza(', 'FUNCTION public.v33_cod_normalizeaza(')
const fnCodV32 = bloc(MIG32, 'fn_sud_cod_normalizeaza', 'END $f$;').replace('FUNCTION public.fn_sud_cod_normalizeaza(', 'FUNCTION public.v32_cod_normalizeaza(')
const fnCodV31 = bloc(MIG25, 'fn_sud_cod_normalizeaza', 'END $f$;').replace('FUNCTION public.fn_sud_cod_normalizeaza(', 'FUNCTION public.v31_cod_normalizeaza(')
const fnCodV3 =bloc(MIG24, 'fn_sud_cod_normalizeaza', 'END $f$;').replace('FUNCTION public.fn_sud_cod_normalizeaza(', 'FUNCTION public.v3_cod_normalizeaza(')
const fnCodV2 = bloc(MIG20, 'fn_sud_cod_normalizeaza', 'END $f$;').replace('FUNCTION public.fn_sud_cod_normalizeaza(', 'FUNCTION public.v2_cod_normalizeaza(')
const fnTr = bloc(MIG14, 'fn_sud_tronson_nr', '$f$;\n')

const db = new PGlite()
await db.exec(fnCod)
await db.exec(fnCodV33)
await db.exec(fnCodV32)
await db.exec(fnCodV31)
await db.exec(fnCodV3)
await db.exec(fnCodV2)
await db.exec(fnTr)
const sql = async (raw, t) => (await db.query('SELECT public.fn_sud_cod_normalizeaza($1, $2::int) AS n, public.v33_cod_normalizeaza($1, $2::int) AS v33, public.v32_cod_normalizeaza($1, $2::int) AS v32, public.v31_cod_normalizeaza($1, $2::int) AS v31, public.v2_cod_normalizeaza($1, $2::int) AS v2', [raw, t])).rows[0]
// ── v3.3: formele noi pe textul curățat EXACT ca SQL-ul (btrim pe spații → upper → prefixul firmei → spațiile ASCII → un spațiu → btrim), scrise aici
// independent de replici; pe orice text care NU se potrivește, v3.3 = v3.2 EXACT; pe cele care se potrivesc, v3.2 trebuie să refuze (disjuncția)
const SP33 = '[ \\t\\n\\r\\f\\v]'
const curata33 = b => String(b ?? '').replace(/^ +| +$/g, '').toUpperCase().replace(new RegExp(`^(?:GAZPET${SP33}+INSTAL|GAZPET)${SP33}+`), '')
  .replace(new RegExp(`${SP33}+`, 'g'), ' ').replace(/^ +| +$/g, '')
const V33_A = /^T(?:R)? ?-? ?([0-9]{1,3}) ?-? ?S ?-? ?([0-9]{1,5}) ?\/ ?([A-QS-Z]) ?NOU$/
const V33_B = /^T(?:R)? ?-? ?([0-9]{1,3}) ?-? ?(?:SX ?-? ?([0-9]{1,5}) ?NOU|S ?-? ?([0-9]{1,5})#SXNOU)$/
const asteptatV33 = (s, t) => {
  const c = curata33(s), a = c.match(V33_A), b = a ? null : c.match(V33_B)
  if (!a && !b) return null
  const tr = Number((a || b)[1]), nr = Number(a ? a[2] : (b[2] ?? b[3])), suf = a ? `/${a[3]}NOU` : '#SXNOU', ser = a ? 'S' : 'SX'
  const inl = a ? `T${tr}S${nr}/${a[3]}` : `T${tr}S${nr}#SX`
  if (tr <= 0) return { stare: 'nepotrivit', motiv: 'tronson' }
  if (nr <= 0) return { stare: 'nepotrivit', motiv: 'numar' }
  const baza = { tronson: tr, nr, sufix: suf, refacuta: false, remediere: 0, serie: ser, inlocuieste: inl }
  return t !== null && t !== undefined && tr !== t ? { stare: 'nepotrivit', motiv: 'alt_tronson', ...baza } : { stare: 'ok', motiv: null, ...baza, cheie: `T${tr}S${nr}${suf}` }
}
const nV33 = { formaOk: 0, formaAlt: 0, formaRefuz: 0, egalV32: 0 }
// null = corect; altfel textul abaterii
const verificaV33 = (s, t, n33, n32) => {
  const e = asteptatV33(s, t)
  if (e === null) { if (egal(n33, n32)) { nV33.egalV32++; return null } return `v3.3 ≠ v3.2 pe un text care NU e formă v3.3: ${JSON.stringify(s)} / ${t}: v3.3 ${JSON.stringify(n33)} ≠ v3.2 ${JSON.stringify(n32)}` }
  if (n32.stare === 'ok' || n32.motiv === 'alt_tronson') return `formă v3.3 citită deja de v3.2 (disjuncția încălcată): ${JSON.stringify(s)} / ${t}: ${JSON.stringify(n32)}`
  if (!egal(n33, e)) return `formă v3.3 cu altă ieșire: ${JSON.stringify(s)} / ${t}: SQL ${JSON.stringify(n33)} ≠ așteptat ${JSON.stringify(e)}`
  if (e.stare === 'ok') nV33.formaOk++; else if (e.motiv === 'alt_tronson') nV33.formaAlt++; else nV33.formaRefuz++
  return null
}
// ── v3.4: forma nouă pe același text curățat, scrisă aici independent de replici; pe orice text care NU se potrivește, v3.4 = v3.3 EXACT; pe cele
// care se potrivesc, v3.3 trebuie să refuze (disjuncția)
const V34 = /^T(?:R)? ?-? ?([0-9]{1,3}) ?-? ?(?:SCP ?-? ?([0-9]{1,5})( ?R([0-9])?)?|S ?-? ?([0-9]{1,5})#SCP)$/
const asteptatV34 = (s, t) => {
  const m = curata33(s).match(V34)
  if (!m) return null
  const tr = Number(m[1]), nr = Number(m[2] ?? m[5])
  if (tr <= 0) return { stare: 'nepotrivit', motiv: 'tronson' }
  if (nr <= 0) return { stare: 'nepotrivit', motiv: 'numar' }
  if (m[3] !== undefined && (m[4] === '0' || m[4] === '1')) return { stare: 'nepotrivit', motiv: 'remediere_ambigua' }
  const rem = m[3] === undefined ? 0 : m[4] === undefined ? 1 : Number(m[4])
  const baza = { tronson: tr, nr, sufix: '#SCP', refacuta: rem > 0, remediere: rem, serie: 'SCP', inlocuieste: null }
  return t !== null && t !== undefined && tr !== t ? { stare: 'nepotrivit', motiv: 'alt_tronson', ...baza } : { stare: 'ok', motiv: null, ...baza, cheie: `T${tr}S${nr}#SCP` }
}
const nV34 = { formaOk: 0, formaAlt: 0, formaRefuz: 0, formaRem: 0, egalV33: 0 }
const verificaV34 = (s, t, n34, n33) => {
  const e = asteptatV34(s, t)
  if (e === null) { if (egal(n34, n33)) { nV34.egalV33++; return null } return `v3.4 ≠ v3.3 pe un text care NU e formă v3.4: ${JSON.stringify(s)} / ${t}: v3.4 ${JSON.stringify(n34)} ≠ v3.3 ${JSON.stringify(n33)}` }
  if (n33.stare === 'ok' || n33.motiv === 'alt_tronson') return `formă v3.4 citită deja de v3.3 (disjuncția încălcată): ${JSON.stringify(s)} / ${t}: ${JSON.stringify(n33)}`
  if (!egal(n34, e)) return `formă v3.4 cu altă ieșire: ${JSON.stringify(s)} / ${t}: SQL ${JSON.stringify(n34)} ≠ așteptat ${JSON.stringify(e)}`
  if (e.stare === 'ok') { nV34.formaOk++; if (e.remediere > 0) nV34.formaRem++ } else if (e.motiv === 'alt_tronson') nV34.formaAlt++; else nV34.formaRefuz++
  return null
}
const date = JSON.parse(readFileSync(CAZURI, 'utf8'))
const genereaza = process.argv.includes('--genereaza')
const egal = (a, b) => JSON.stringify(sorteaza(a)) === JSON.stringify(sorteaza(b))
// ── r4: COMPATIBILITATEA v3.2 ↔ v3.1 (excepția acceptată de coordonator, 03.12.2026; docs/izometrie/COD_SUDURA_V32.md §Compatibilitate):
//  (1) codul NU conține „/”                                  → v3.2 = v3.1 EXACT (jsonb);
//  (2) conține „/”, dar NU „/<cifră>” (SLASH_CIFRA, aceeași clasă ca regula brută din migrare: „/” urmat de o cifră, cu orice în afară de litere /
//      cifre între ele) → stare + cheie + toate celelalte câmpuri = v3.1, iar motivul e același SAU perechea v3.1 → v3.2 e în lista ÎNCHISĂ de mai jos;
//  (3) conține „/<cifră>”                                    → ramura nouă (verificările „/k” de mai jos).
// Orice altă abatere pe (1) / (2) = eșec. Se aplică pe tabel, pe setul generat și pe setul de granițe (c).
const SLASH_CIFRA = /\/[^A-Za-z0-9]*[0-9]/
// lista ÎNCHISĂ: „/” fără număr după el („SW65/”, „T10SW65 /”) primește motivul precis în locul celui general v3.1; a doua pereche e aceeași
// excepție pe codurile cu traversare (v3.1 dă 'td_format' în loc de 'format': „TR10 TD14 SW65/”) — migrarea rafinează ambele (același IF).
// Ambele perechi sunt acceptate explicit de coordonator (03.12.2026; 'td_format' în runda 5).
const EXCEPTII_COMPAT = new Set(['format→suplimentara_fara_numar', 'td_format→suplimentara_fara_numar'])
// r5 (Jakarinos P2 r4): excepția se aplică DOAR formei pe care o descrie — textul BRUT trece garda normalizatorului (aceeași clasă ca în migrare,
// v_g := p_raw ~ '^[ -~]*$': ASCII tipăribil + spațiul simplu, fără tab / sfârșit de rând / NBSP / alt non-ASCII) ȘI „/” e la capăt (după el doar
// spații simple), ȘI nu are „/<cifră>”. Altfel („SW65/RR”, „SW65/A”, „SW65⇥/”, „SW65/<NBSP>”) orice schimbare de motiv = abatere.
const GARDAT = /^[ -~]*$/
const SLASH_TERMINAL = /\/ *$/
const formaExceptie = s => GARDAT.test(s) && SLASH_TERMINAL.test(s) && !SLASH_CIFRA.test(s)
const faraMotiv = o => Object.fromEntries(Object.entries(o).filter(([k]) => k !== 'motiv'))
const exceptiiGasite = {}, abateriPerechi = {}
// predicatul PUR (fără numărători; folosit și de proba negativă de mai jos): null = compatibil; 'exceptie' = abaterea din lista închisă; altfel textul
const clasaCompat = (s, n, v31) => {
  if (egal(n, v31)) return null
  if (!String(s).includes('/')) return 'v3.2 ≠ v3.1 pe un cod fără „/”'
  const pereche = `${v31.motiv}→${n.motiv}`
  if (n.stare === v31.stare && egal(faraMotiv(n), faraMotiv(v31)) && EXCEPTII_COMPAT.has(pereche) && formaExceptie(String(s))) return 'exceptie'
  return `v3.2 ≠ v3.1 pe un cod cu „/” fără „/<cifră>” (în afara excepției închise: pereche ${pereche}, text gardat ${GARDAT.test(String(s))}, „/” la capăt ${SLASH_TERMINAL.test(String(s))})`
}
const compatV31 = (s, n, v31) => {
  const v = clasaCompat(s, n, v31)
  if (v === null) return null
  const pereche = `${v31.motiv}→${n.motiv}`
  if (v === 'exceptie') exceptiiGasite[pereche] = (exceptiiGasite[pereche] || 0) + 1
  else abateriPerechi[pereche] = (abateriPerechi[pereche] || 0) + 1
  return v
}
// r5: proba PREDICATULUI pe perechi ipotetice (independentă de migrare: ieșirea v3.2 e scrisă de mână). Pozitivele = formele documentate ale
// excepției; negativele = aceeași schimbare de motiv pe un text care NU e forma excepției (rest după „/”, text negardat) sau altă schimbare
// (altă stare, altă pereche, cod fără „/”) — fiecare TREBUIE să dea abatere. Predicatul r4 (fără gardă / „/” la capăt) le lăsa pe primele să treacă.
{
  const ch = k => String.fromCharCode(k), TAB = ch(9), LF = ch(10), CR = ch(13), NBSP = ch(0xa0), THIN = ch(0x2009)
  const ref = motiv => ({ stare: 'nepotrivit', motiv }), NOU = ref('suplimentara_fara_numar')
  const poz = [['SW65/', 'format'], ['T10SW65/', 'format'], ['T10SW65 /', 'format'], ['T10SW65/  ', 'format'], ['GAZPET T10SW65/', 'format'],
    ['TR10 TD14 SW65/', 'td_format'], ['T10S65#SW@TD14 /', 'td_format']]
  const neg = [['SW65/RR', 'format', NOU], ['SW65/A', 'format', NOU], ['SW65/A1', 'format', NOU], ['T10SW65 / R', 'format', NOU], ['SW65/-', 'format', NOU],
    ['TR10 TD14 SW65/RR', 'td_format', NOU], ['TR10 TD14 SW65/A', 'td_format', NOU],
    ['SW65' + TAB + '/', 'format', NOU], ['SW65/' + TAB, 'format', NOU], ['SW65/' + NBSP, 'format', NOU], ['SW65' + NBSP + '/', 'format', NOU],
    ['SW65/' + LF, 'format', NOU], ['SW65/' + CR + LF, 'format', NOU], ['SW65 /' + THIN, 'format', NOU], [TAB + 'TR10 TD14 SW65/', 'td_format', NOU],
    ['SW65/', 'format', { stare: 'ok', cheie: 'T10S65#SW' }], ['SW65/', 'format', { ...NOU, cheie: 'T10S65#SW' }],
    ['SW65/', 'serie_ambigua', NOU], ['SW65/', 'format', ref('suplimentara_format')], ['SW65', 'format', NOU]]
  const rauPoz = poz.filter(([s, m]) => clasaCompat(s, NOU, ref(m)) !== 'exceptie')
  const rauNeg = neg.filter(([s, m, n]) => { const v = clasaCompat(s, n, ref(m)); return v === null || v === 'exceptie' })
  console.log(`proba predicatului de compatibilitate (r5): ${poz.length - rauPoz.length}/${poz.length} pozitive = excepție, `
    + `${neg.length - rauNeg.length}/${neg.length} negative = abatere`)
  if (rauPoz.length || rauNeg.length) {
    for (const [s, m] of rauPoz) console.log(`  ✗ pozitiv respins: ${JSON.stringify(s)} (${m} → suplimentara_fara_numar)`)
    for (const [s, m, n] of rauNeg) console.log(`  ✗ negativ acceptat: ${JSON.stringify(s)} (${m} → ${JSON.stringify(n)})`)
    console.log('PARITATE_SQL_ESEC'); process.exit(1)
  }
}
const ab = []
let nTabCompat = 0, nTabExceptie = 0, nTabK = 0
for (const c of date.cazuri) {
  const x = await sql(c.in, c.tronson), r = x.n
  if (genereaza) c.asteptat = r
  else if (JSON.stringify(sorteaza(r)) !== JSON.stringify(sorteaza(c.asteptat))) ab.push(`${JSON.stringify(c.in)} / ${c.tronson}: SQL ${JSON.stringify(r)} ≠ fișier ${JSON.stringify(c.asteptat)}`)
  { const v34 = verificaV34(c.in ?? '', c.tronson, r, x.v33) || verificaV33(c.in ?? '', c.tronson, x.v33, x.v32); if (v34) ab.push('tabel ' + v34) }
  if (SLASH_CIFRA.test(c.in ?? '')) { nTabK++; continue }
  const v = compatV31(c.in ?? '', x.v32, x.v31)
  if (v === null) nTabCompat++
  else if (v === 'exceptie') nTabExceptie++
  else ab.push(`tabel ${JSON.stringify(c.in)} / ${c.tronson}: ${v}: v3.2 ${JSON.stringify(r)}, v3.1 ${JSON.stringify(x.v31)}`)
}
for (const c of date.tronsoane) {
  const r = (await db.query('SELECT public.fn_sud_tronson_nr($1) AS n', [c.in])).rows[0].n
  if (genereaza) c.asteptat = r
  else if (r !== c.asteptat) ab.push(`tronson ${JSON.stringify(c.in)}: SQL ${r} ≠ fișier ${c.asteptat}`)
}
if (genereaza) {
  await db.close()
  // spațiile Unicode și caracterele invizibile (NBSP, U+2009, U+3000, U+200B …) se scriu ca \uXXXX, ca fișierul să rămână lizibil și stabil la editare
  writeFileSync(CAZURI, JSON.stringify(date, null, 1).replace(/\p{Zs}|\p{Cf}/gu, c => c === ' ' ? c : '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0')) + '\n')
  console.log(`scris: ${date.cazuri.length} cazuri de cod + ${date.tronsoane.length} de tronson`)
  process.exit(0)
}
console.log(`${date.cazuri.length} cazuri de cod + ${date.tronsoane.length} de tronson, ${ab.length} diferențe față de SQL; compatibilitatea cu v3.1 pe tabel: `
  + `${nTabCompat} identice, ${nTabExceptie} în excepția închisă, ${nTabK} cu „/<cifră>” (ramura nouă)`)

// ── r3 (Jakarinos P2): TOT tabelul comparat DIRECT pe cele trei replici — SQL (ieșirea de mai sus) = Python (jsonb întreg) = JS (starea, motivul,
// cheia și câmpurile, inclusiv pe refuzuri). Singurele abateri admise = divergențele VECHI ale JS pe v3.1 (curățarea .trim() / \s din JS față de
// btrim / \s din SQL, preexistente pe origin/main, NESCHIMBATE aici ca să nu se schimbe v3.1; docs/izometrie/COD_SUDURA_V32.md §r3): lista EXACTĂ
// de mai jos (o abatere nouă sau una dispărută = eșec), toate fără „/” în cod. Tronsonul de context null: ecranul (JS) are mereu tronsonul
// încărcării, deci JS întoarce 'fara_tronson_context' (contractul lui), iar SQL / Python se compară între ele.
const DIVERGENTE_JS_V31 = new Map([
  [JSON.stringify(['\tGAZPET TR1 S148', 1]), 'ok'],               // JS: .trim() scoate tabul, apoi prefixul firmei → T1S148; SQL / Python: format
  [JSON.stringify(['TD' + String.fromCharCode(0xa0) + '14 SW1', 10]), 'ok'], // JS: \s prinde NBSP → TD14 SW1; SQL / Python: td_fara_numar
])
const proiectieJs = n => n.stare === 'ok'
  ? { stare: 'ok', cod: n.cheie, sufix: n.sufix, refacuta: n.refacuta, remediere: n.remediere, serie: n.serie, inlocuieste: n.inlocuieste, localizare: n.localizare ?? null }
  : { stare: 'nepotrivit', motiv: n.motiv, ...(n.motiv === 'alt_tronson' ? { sufix: n.sufix, remediere: n.remediere, serie: n.serie, inlocuieste: n.inlocuieste, localizare: n.localizare ?? null } : {}) }
const dinJsPe = (j, a) => Object.fromEntries(Object.keys(a).map(k => [k, k === 'localizare' ? j[k] ?? null : j[k]]))
const PY_TABEL = 'import json, sys\nsys.path.insert(0, sys.argv[1])\nfrom cod_sudura import normalizeaza_cod\nprint(json.dumps([normalizeaza_cod(s, t) for s, t in json.load(sys.stdin)]))'
const pyTab = spawnSync(process.env.PYTHON || 'python', ['-X', 'utf8', '-c', PY_TABEL, join(ROOT, 'scripts/ctc/ndt_import')],
  { input: JSON.stringify(date.cazuri.map(c => [c.in, c.tronson])), encoding: 'utf8', maxBuffer: 1 << 26 })
if (pyTab.status !== 0) { console.log('  ✗ Python (tabel): ' + (pyTab.stderr || pyTab.error?.message)); process.exit(1) }
const rezPyTab = JSON.parse(pyTab.stdout)
const abTab = [], divGasite = new Set()
let nTabPy = 0, nTabJs = 0, nTabJsRefuz = 0, nTabCtxNull = 0
for (let i = 0; i < date.cazuri.length; i++) {
  const c = date.cazuri[i], n = c.asteptat
  if (JSON.stringify(sorteaza(rezPyTab[i])) === JSON.stringify(sorteaza(n))) nTabPy++
  else abTab.push(`tabel Python ${JSON.stringify(c.in)} / ${c.tronson}: ${JSON.stringify(rezPyTab[i])} ≠ SQL ${JSON.stringify(n)}`)
  const j = normalizeazaRandBuletin(c.in, c.tronson)
  if (c.tronson === null) {
    if (j.stare === 'nepotrivit' && j.motiv === 'fara_tronson_context') nTabCtxNull++
    else abTab.push(`tabel JS fără tronson ${JSON.stringify(c.in)}: ${JSON.stringify(j)} (aștepta fara_tronson_context)`)
    continue
  }
  const a = proiectieJs(n), dinJs = dinJsPe(j, a), cheie = JSON.stringify([c.in, c.tronson])
  if (JSON.stringify(dinJs) === JSON.stringify(a)) { nTabJs++; if (n.stare !== 'ok') nTabJsRefuz++; continue }
  if (DIVERGENTE_JS_V31.has(cheie) && j.stare === DIVERGENTE_JS_V31.get(cheie) && !String(c.in).includes('/')) { divGasite.add(cheie); continue }
  abTab.push(`tabel JS ${JSON.stringify(c.in)} / ${c.tronson}: ${JSON.stringify(dinJs)} ≠ SQL ${JSON.stringify(a)}`)
}
for (const k of DIVERGENTE_JS_V31.keys()) if (!divGasite.has(k)) abTab.push(`divergența veche ${k} nu mai apare (lista trebuie să fie EXACTĂ)`)
ab.push(...abTab)
console.log(`tabelul pe trei replici: Python = SQL pe ${nTabPy}/${date.cazuri.length}; JS = SQL pe ${nTabJs} (din care ${nTabJsRefuz} refuzuri cu același motiv), `
  + `${divGasite.size} divergențe vechi v3.1 documentate, ${nTabCtxNull} fără tronson (JS: fara_tronson_context); ${abTab.length} diferențe`)

// ── setul generat: SQL (v3.1) = Python = JS; v3.1 = v3 pe tot ce v3 citește; v3.1 = v2 (+ serie 'S' / inlocuieste null) pe tot ce v2 nu lasă „format” ──
// (1) setul v3 NESCHIMBAT (aceeași sămânță și aceleași liste ca la 20270124a: 30000 de coduri) — pe el v3.1 trebuie să dea EXACT ieșirea v3 / v2;
// (2) un set în plus de 15000 de coduri cu traversări (sămânța 20270125), pentru ramura nouă și refuzurile ei
let seed = 20270124
// LCG pe 32 de biți (Math.imul: fără pierderea de precizie a produsului în virgulă mobilă), biții de sus
const rnd = n => { seed = (Math.imul(seed, 1103515245) + 12345) >>> 0; return (seed >>> 16) % n }
const alege = l => l[rnd(l.length)]
const PREFIX = ['', '', 'GAZPET ', 'GAZPET INSTAL ', 'gazpet  ', 'GAZPETTR']
const TRONSON = ['T10', 'TR10', 'T 10', 'TR9', 'T9', 'T7', 'T3', 'T0', 'TD10', 'T-10', 'T010', '', '', '', '', '']
const SEP = ['', '', ' ', '-', ' - ']
const SERIE = ['S', 'S', 'S', 'S', 'S', 'S', 'SA', 'SW', 'SR', 'SSA', 'SSR', 'S SA', 'S-SW', 'SX', 'A', 'SS', 'S S', '']
const NR = ['1', '6', '20', '191', '438', '0', '00191', '123456', '5']
const MARCAJ = ['', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '#SA', '#SR', '#SW', '#S', '#SX', ' #SA', '#SA#SA', '#']
const REST = ['', '', '', 'A', '/A', 'A1', '/A1', 'BIS', 'NOU', 'R', 'R2', 'R1', 'R0', 'BISR', 'BISR2', 'NOUR3', 'BISR1', 'AR', 'AR3', '/AR2', ' BIS', 'BIS R',
  'BIS R2', 'ABIS', 'BISA', 'SA', 'RBIS', 'NO', 'BI', '?', 'R9', ' R', 'ABC',
  // r3: „RR” (sufixul rămas terminat în R după scoaterea remedierii) = remediere_ambigua pe toate ramurile; și sufixe cu R în interior (RA, RA1)
  'RR', 'RR2', '/RR', '/RR3', 'RR1', 'ARR', 'RA', 'RA1', '/R', '/R2', 'BISRR']
const CTX = [10, 10, 9, 7, 3, 1, null]
const gen = new Map()
while (gen.size < 30000) {
  const s = alege(PREFIX) + alege(TRONSON) + alege(SEP) + alege(SERIE) + alege(SEP) + alege(NR) + alege(MARCAJ) + alege(REST)
  const t = alege(CTX)
  gen.set(JSON.stringify([s, t]), [s, t])
}
// v3.1: traversarea de drum între tronson și sudură (forma din buletine) și „@TD” după marcaj (forma canonică), plus formele ciudate
const TRAVERSARE = ['', '', '', 'TD14 ', 'TD14', 'TD 14 ', 'TD-14 ', 'TD014 ', 'TD1 ', 'TD999 ', 'TD0 ', 'TD ', 'TD1234 ', 'TD14.5 ', 'TDX ']
const LOCALIZARE = ['', '', '', '', '', '', '@TD14', '@TD1', '@TD014', '@TD0', '@TD', '@', ' @TD14', '@TD14@TD14', '@SW']
seed = 20270125
while (gen.size < 45000) {
  const s = alege(PREFIX) + alege(TRONSON) + alege(SEP) + alege(TRAVERSARE) + alege(SERIE) + alege(SEP) + alege(NR) + alege(MARCAJ) + alege(LOCALIZARE) + alege(REST)
  const t = alege(CTX)
  gen.set(JSON.stringify([s, t]), [s, t])
}
// v3.2: sudura suplimentară „/k” după număr (forma de pe buletine / acte: „T10SW65/2”, „SW 65 / 2”) sau după marcaje (forma canonică „T10S65#SW@TD14/2”),
// plus formele ciudate (k nul / cu zero / 3 cifre / zecimal, „/” gol, literă lângă „/k”, „/2/3”); numerele de sudură includ valori mai mici decât k
const SUPL = ['/2', '/2', '/3', '/3', '/1', ' / 2', '/ 2', ' /2', '/9', '/10', '/65', '/99', '/0', '/00', '/07', '/100', '/2.5', '/', ' /', '/2/3', '/A2', '/2A', '/X', '/66']
const NR_SUP = ['1', '6', '20', '61', '65', '65', '191', '438', '0', '00191', '5', '2']
const TRAVERSARE_SUP = ['', '', '', '', '', '', 'TD14 ', 'TD 14 ', 'TD014 ', 'TD0 ', 'TD ', 'TD1234 ']
const SERIE_SUP = ['S', 'SW', 'SW', 'SA', 'SR', 'SSR', 'S SW', 'S-SW', 'SX', 'SS', '']
const MARCAJ_SUP = ['', '', '', '', '', '', '#SW', '#SA', '#SR', '#SX', '#', ' #SW']
const LOCALIZARE_SUP = ['', '', '', '', '', '', '@TD14', '@TD014', '@TD0', '@', '@TD']
const REST_SUP = ['', '', '', '', 'BIS', 'NOU', 'R', 'R2', 'R1', 'R0', 'RR', 'BISR2', 'NOUR', ' BIS', 'A', 'AR', 'B1', 'ABC', 'BISA', '?', 'BI']
seed = 20270132
while (gen.size < 60000) {
  const dupaNr = rnd(2) === 0
  const s = alege(PREFIX) + alege(TRONSON) + alege(SEP) + alege(TRAVERSARE_SUP) + alege(SERIE_SUP) + alege(SEP) + alege(NR_SUP) + (dupaNr ? alege(SUPL) : '')
    + alege(MARCAJ_SUP) + alege(LOCALIZARE_SUP) + (dupaNr ? '' : alege(SUPL)) + alege(REST_SUP)
  const t = alege(CTX)
  gen.set(JSON.stringify([s, t]), [s, t])
}
// și o parte „curată” (forme reale, combinate), ca ramura acceptată să aibă destule cazuri (amestecul de mai sus e mai ales refuzuri)
const PREFIX_OK = ['', '', 'GAZPET ', 'GAZPET INSTAL '], TRONSON_OK = ['T10', 'TR10', 'T 10', 'TR9', 'T7', '', ''], TRAV_OK = ['', '', '', 'TD14 ', 'TD 14 ', 'TD-014 ']
const SERIE_OK = ['S', 'SW', 'SW', 'SA', 'SR', 'SSR', 'S SW'], NR_OK = ['20', '61', '65', '191', '438', '99', '7']
const SUPL_OK = ['/2', '/3', ' / 2', '/ 2', '/1', '/10', '/19', '/7'], REST_OK = ['', '', '', 'BIS', 'NOU', 'R', 'R2', 'BISR2', ' R3', 'NOU R']
while (gen.size < 67500) {
  const s = alege(PREFIX_OK) + alege(TRONSON_OK) + alege(SEP) + alege(TRAV_OK) + alege(SERIE_OK) + alege(SEP) + alege(NR_OK) + alege(SUPL_OK) + alege(REST_OK)
  const t = alege(CTX)
  gen.set(JSON.stringify([s, t]), [s, t])
}
const lista = [...gen.values()]
const T0 = Date.now(), pas = m => console.log(`  [${((Date.now() - T0) / 1000).toFixed(1)} s] ${m}`)
pas(`setul generat: ${lista.length} coduri`)
const PY = process.env.PYTHON || 'python'
// Python: ieșirea + recitirea propriei chei canonice (idempotența pe replica Python, independent de SQL)
const cod = 'import json, sys\nsys.path.insert(0, sys.argv[1])\nfrom cod_sudura import normalizeaza_cod\nout = []\nfor s, t in json.load(sys.stdin):\n'
  + '    n = normalizeaza_cod(s, t)\n    out.append([n, normalizeaza_cod(n["cheie"], t) if n["stare"] == "ok" else None])\nprint(json.dumps(out))'
const py = spawnSync(PY, ['-X', 'utf8', '-c', cod, join(ROOT, 'scripts/ctc/ndt_import')], { input: JSON.stringify(lista), encoding: 'utf8', maxBuffer: 1 << 28 })
if (py.status !== 0) { console.log('  ✗ Python: ' + (py.stderr || py.error?.message)); process.exit(1) }
const rezPy = JSON.parse(py.stdout)
pas("Python gata")
const abG = []
let nOkV3 = 0, nSerie = 0, nBis = 0, nV2 = 0, nV3 = 0, nRefuzV3 = 0, nTdOk = 0, nTdAlt = 0, nTdMotiv = 0, nLocAmb = 0, nAmb = 0, nRR = 0, nInapoi = 0, nCampuri = 0
let nV31 = 0, nRefuzV31 = 0, nSupOk = 0, nSupAlt = 0, nSupTd = 0, nSupBis = 0, nSupRem = 0
const nSupMotiv = {}
// marcajul „/k” la capătul sufixului (după serie / traversare), urmat doar de BIS / NOU
const areK = suf => /\/[1-9][0-9]?(?:BIS|NOU)?$/.test(suf ?? '')
// câmpurile obiectului JS v3 (normalizeazaRandBuletin din src/lib/izoNdt.js pe origin/main 50816b28), scrise de mână — r2: v3.1 adaugă DOAR 'localizare', doar pe traversări
const CAMPURI_JS_V3 = ['stare', 'cheie', 'cod', 'tronson', 'nr', 'sufix', 'serie', 'inlocuieste', 'refacuta', 'remediere', 'motiv', 'original']
// cheia canonică recitită: aceeași cheie, același număr / serie / traversare / înlocuită, fără remediere (cheia nu poartă remedierea)
const stabila = (n, inapoi) => !!inapoi && inapoi.stare === 'ok' && inapoi.cheie === n.cheie && inapoi.nr === n.nr && inapoi.serie === n.serie
  && inapoi.sufix === n.sufix && (inapoi.inlocuieste ?? null) === (n.inlocuieste ?? null) && (inapoi.localizare ?? null) === (n.localizare ?? null)
  && inapoi.remediere === 0 && inapoi.refacuta === false
// tot setul într-o singură interogare (ieșirea v3.1 + v3 + v2 + cheia v3.1 citită înapoi), în ordinea listei
const lot = (await db.query(`SELECT x.i, public.fn_sud_cod_normalizeaza(x.s, x.t) AS n33, public.v33_cod_normalizeaza(x.s, x.t) AS v33, public.v32_cod_normalizeaza(x.s, x.t) AS n, public.v31_cod_normalizeaza(x.s, x.t) AS v31, public.v3_cod_normalizeaza(x.s, x.t) AS v3,
    public.v2_cod_normalizeaza(x.s, x.t) AS v2, public.fn_sud_cod_normalizeaza(public.fn_sud_cod_normalizeaza(x.s, x.t)->>'cheie', x.t) AS inapoi
  FROM unnest($1::text[], $2::int[]) WITH ORDINALITY x(s, t, i) ORDER BY x.i`, [lista.map(x => x[0]), lista.map(x => x[1])])).rows
pas('SQL gata')
if (lot.length !== lista.length) { console.log('  ✗ lotul SQL are alt număr de rânduri'); process.exit(1) }
let nFaraSlash = 0, nSlashFaraCifra = 0, nSlashExceptie = 0
for (let i = 0; i < lista.length; i++) {
  const [s, t] = lista[i]
  // v3.3: n33 = funcția nouă (replicile se compară cu ea); n = v3.2 (toate verificările v3.2 de mai jos, neschimbate)
  // v3.4: n33 = funcția testată (v3.4), v33 = corpul v3.3 (verificarea v3.4 ↔ v3.3, apoi cea v3.3 ↔ v3.2 pe ieșirea v3.3)
  const { n33, v33: o33, n, v31, v3, v2 } = lot[i]
  const [py0, pyInapoi] = rezPy[i]
  if (!egal(n33, py0)) abG.push(`Python ${JSON.stringify(s)} / ${t}: SQL ${JSON.stringify(n33)} ≠ ${JSON.stringify(py0)}`)
  { const v33 = verificaV34(s, t, n33, o33) || verificaV33(s, t, o33, n); if (v33) abG.push(v33) }
  // v3.2 = v3.1 EXACT (jsonb) pe tot ce v3.1 citește (ok / alt_tronson) — pe toate clasele; pe codurile fără „/<cifră>” regula de compatibilitate r4
  // (fără „/” = EXACT; cu „/” fără cifră după = EXACT în afara listei închise); doar codurile cu „/<cifră>” se pot schimba: citite cu „/k” la capătul
  // sufixului (după serie / traversare) sau refuzate cu motivul nou
  const cuK = SLASH_CIFRA.test(s)
  if (!cuK) {
    const v = compatV31(s, n, v31)
    if (s.includes('/')) nSlashFaraCifra++; else nFaraSlash++
    if (v === 'exceptie') nSlashExceptie++
    else if (v !== null) abG.push(`${v}: ${JSON.stringify(s)} / ${t}: v3.2 ${JSON.stringify(n)}, v3.1 ${JSON.stringify(v31)}`)
  }
  if (v31.stare === 'ok' || v31.motiv === 'alt_tronson') {
    nV31++
    if (!egal(n, v31)) abG.push(`v3.2 ≠ v3.1 pe un cod citit de v3.1: ${JSON.stringify(s)} / ${t}: v3.2 ${JSON.stringify(n)} ≠ v3.1 ${JSON.stringify(v31)}`)
  } else {
    nRefuzV31++
    if (!cuK) {
      // (verificat mai sus, regula de compatibilitate r4)
    } else if (n.stare === 'ok' || n.motiv === 'alt_tronson') {
      if (!areK(n.sufix)) abG.push(`cod nou citit fără „/k” în sufix: ${JSON.stringify(s)} / ${t} → ${JSON.stringify(n)}`)
      if (n.stare === 'ok') nSupOk++; else nSupAlt++
      if (n.localizare) nSupTd++
      if (n.inlocuieste) nSupBis++
      if (n.remediere > 0) nSupRem++
      // BIS / NOU pe „/k” înlocuiesc EXACT cheia „/k” (fără BIS / NOU)
      if (n.inlocuieste && n.inlocuieste !== `T${n.tronson}S${n.nr}${n.sufix.replace(/(?:BIS|NOU)$/, '')}`) abG.push(`inlocuieste greșit pe „/k”: ${JSON.stringify(s)} → ${JSON.stringify(n)}`)
    } else if (!/^suplimentara_/.test(n.motiv) && n.motiv !== v31.motiv
               && !['fara_tronson', 'tronson', 'numar', 'td_numar', 'remediere_ambigua'].includes(n.motiv)) {
      abG.push(`refuz nou cu „/” și motiv neașteptat: ${JSON.stringify(s)} / ${t}: v3.2 ${n.motiv}, v3.1 ${v31.motiv}`)
    }
  }
  if (/^suplimentara_/.test(n.motiv ?? '')) nSupMotiv[n.motiv] = (nSupMotiv[n.motiv] || 0) + 1
  // v3.1 = v3 EXACT (jsonb: aceeași cheie, aceleași câmpuri, fără 'localizare') pe tot ce v3 citește (ok / alt_tronson); pe refuzurile v3 fără „TD” / „@”
  // același refuz cu același motiv; doar codurile cu „TD” / „@” se pot schimba (citite cu 'localizare' sau refuzate cu motivul nou)
  if (v3.stare === 'ok' || v3.motiv === 'alt_tronson') {
    nV3++
    if (!egal(n, v3)) abG.push(`v3.2 ≠ v3 pe un cod citit de v3: ${JSON.stringify(s)} / ${t}: v3.2 ${JSON.stringify(n)} ≠ v3 ${JSON.stringify(v3)}`)
  } else {
    nRefuzV3++
    // (v3.2: codurile cu „/” sunt comparate mai sus, cu v3.1)
    if (!/TD|@|\//.test(s.toUpperCase())) {
      if (!egal(n, v3)) abG.push(`v3.2 ≠ v3 pe un refuz fără TD / @ / „/”: ${JSON.stringify(s)} / ${t}: v3.2 ${JSON.stringify(n)} ≠ v3 ${JSON.stringify(v3)}`)
    } else if (!cuK && (n.stare === 'ok' || n.motiv === 'alt_tronson') && !/^TD[1-9][0-9]{0,2}$/.test(n.localizare ?? '')) {
      abG.push(`cod nou citit fără localizare: ${JSON.stringify(s)} / ${t} → ${JSON.stringify(n)}`)
    }
  }
  if (n.motiv === 'prefix_td_neclar') abG.push(`motivul v3 „prefix_td_neclar” a rămas: ${JSON.stringify(s)} / ${t}`)
  // v3.1 = v2 pe tot ce v2 citește (orice motiv în afară de „format”): aceleași câmpuri, plus serie 'S' / inlocuieste null pe ok / alt_tronson.
  // SINGURA abatere (r3 v3): sufixul v2 rămas terminat în „R” (RR, RR2, /RR — cheia v2 instabilă) → 'remediere_ambigua'
  if (v2.motiv !== 'format') {
    nV2++
    const rr = (v2.stare === 'ok' || v2.motiv === 'alt_tronson') && /R$/.test(v2.sufix)
    if (rr) nRR++
    const asteptat = rr ? { stare: 'nepotrivit', motiv: 'remediere_ambigua' }
      : v2.stare === 'ok' || v2.motiv === 'alt_tronson' ? { ...v2, serie: 'S', inlocuieste: null } : v2
    if (!egal(n, asteptat)) abG.push(`v3.1 ≠ v2 ${JSON.stringify(s)} / ${t}: v3.1 ${JSON.stringify(n)} ≠ v2 ${JSON.stringify(v2)}`)
  } else if (n.stare === 'ok') {
    nOkV3++
    if (n.serie !== 'S') nSerie++
    if (n.inlocuieste) nBis++
    // seria S fără BIS / NOU și fără traversare nu poate apărea pe ramurile v3 / v3.1 (v2 ar fi citit-o)
    if (n.serie === 'S' && !n.inlocuieste && !n.localizare && !areK(n.sufix)) abG.push(`seria S fără BIS / NOU / traversare pe ramura v3: ${JSON.stringify(s)} / ${t} → ${JSON.stringify(n)}`)
  }
  if (n.localizare && n.stare === 'ok') nTdOk++
  if (n.localizare && n.motiv === 'alt_tronson') nTdAlt++
  if (/^td_/.test(n.motiv ?? '')) nTdMotiv++
  if (n.motiv === 'localizare_ambigua') nLocAmb++
  // idempotența (r3, Jakarinos P2) pe TOATE codurile acceptate (v1 / v2 / v3 / v3.1): cheia canonică recitită dă aceeași cheie, în SQL, Python și JS
  if (n33.stare === 'ok') {
    nInapoi++
    if (!stabila(n33, lot[i].inapoi)) abG.push(`SQL: cheia nu se recitește identic: ${JSON.stringify(s)} → ${n33.cheie} → ${JSON.stringify(lot[i].inapoi)}`)
    if (!stabila(n33, pyInapoi)) abG.push(`Python: cheia nu se recitește identic: ${JSON.stringify(s)} → ${n33.cheie} → ${JSON.stringify(pyInapoi)}`)
    const jsInapoi = normalizeazaRandBuletin(n33.cheie, n33.tronson)
    if (jsInapoi.stare !== 'ok' || jsInapoi.cod !== n33.cheie || jsInapoi.remediere !== 0 || jsInapoi.serie !== n33.serie || jsInapoi.inlocuieste !== n33.inlocuieste
        || jsInapoi.localizare !== n33.localizare || ('localizare' in jsInapoi) !== ('localizare' in n33)) {
      abG.push(`JS: cheia nu se recitește identic: ${JSON.stringify(s)} → ${n33.cheie} → ${JSON.stringify(jsInapoi)}`)
    }
  }
  if (n.motiv === 'serie_ambigua') nAmb++
  // JS (ecranul): are mereu tronsonul încărcării
  if (t !== null) {
    const j = normalizeazaRandBuletin(s, t)
    const asteptatJs = n33.stare === 'ok'
      ? { stare: 'ok', cod: n33.cheie, sufix: n33.sufix, refacuta: n33.refacuta, remediere: n33.remediere, serie: n33.serie, inlocuieste: n33.inlocuieste, localizare: n33.localizare ?? null }
      : { stare: 'nepotrivit', motiv: n33.motiv, ...(n33.motiv === 'alt_tronson' ? { sufix: n33.sufix, remediere: n33.remediere, serie: n33.serie, inlocuieste: n33.inlocuieste, localizare: n33.localizare ?? null } : {}) }
    const dinJs = Object.fromEntries(Object.keys(asteptatJs).map(k => [k, k === 'localizare' ? j[k] ?? null : j[k]]))
    if (JSON.stringify(dinJs) !== JSON.stringify(asteptatJs)) abG.push(`JS ${JSON.stringify(s)} / ${t}: ${JSON.stringify(dinJs)} ≠ SQL ${JSON.stringify(asteptatJs)}`)
    // r2 (Jakarinos P2): paritatea CÂMPURILOR, nu doar a valorilor — JS are exact câmpurile v3, plus 'localizare' doar când ieșirea SQL îl are
    const campJs = Object.keys(j).sort().join(','), campAsteptat = [...CAMPURI_JS_V3, ...('localizare' in n33 ? ['localizare'] : [])].sort().join(',')
    if (campJs !== campAsteptat) abG.push(`JS câmpuri ${JSON.stringify(s)} / ${t}: ${campJs} ≠ ${campAsteptat}`)
    else nCampuri++
  }
}
pas("comparațiile gata")

// ── r3 (Jakarinos P1): granițele de rând. Două seturi SEPARATE (setul de 67.500 rămâne neschimbat), cu un caracter „ciudat” (sfârșit de rând, CRLF,
// tab, form feed, VT, NBSP, U+2009, U+3000, U+200B) pus într-o poziție aleatoare (inclusiv capete, lângă „/” și între „/k” și rest):
//  (a) 5000 de coduri „/k” din formele reale combinate (toate citite de v3.2 fără caracterul ciudat): pe TOATE trei replicile EXACT
//      { stare: 'nepotrivit', motiv: 'suplimentara_format' } — nicio formă „/k” nu se mai citește peste o graniță;
//  (b) 5000 de coduri FĂRĂ „/” (formele v1 / v2 / v3 / v3.1): v3.2 = v3.1 EXACT (jsonb) în SQL și Python = SQL (comportamentul v3.1 neschimbat; JS
//      nu se compară aici: divergențele lui vechi pe spațiile ciudate sunt documentate, iar ramura nouă nu le atinge)
const CIUDAT = [10, 13, -1, 9, 12, 11, 0xa0, 0x2009, 0x3000, 0x200b].map(k => k === -1 ? '\r\n' : String.fromCharCode(k))
const insereaza = s => { const p = rnd(s.length + 1); return s.slice(0, p) + alege(CIUDAT) + s.slice(p) }
seed = 20270133
const setK = new Map(), setFara = new Map()
while (setK.size < 5000) {
  const s = alege(PREFIX_OK) + alege(TRONSON_OK) + alege(SEP) + alege(TRAV_OK) + alege(SERIE_OK) + alege(SEP) + alege(NR_OK) + alege(SUPL_OK) + alege(REST_OK)
  const t = alege(CTX)
  setK.set(JSON.stringify([s, t]), [s, insereaza(s), t])
}
while (setFara.size < 5000) {
  const s = alege(PREFIX) + alege(TRONSON) + alege(SEP) + alege(TRAVERSARE) + alege(SERIE) + alege(SEP) + alege(NR) + alege(MARCAJ) + alege(LOCALIZARE)
    + alege(REST.filter(r => !r.includes('/')))
  const t = alege(CTX)
  if (!s.includes('/')) { const x = insereaza(s); setFara.set(JSON.stringify([x, t]), [x, t]) }
}
// r4 (c): 5000 de coduri CU „/” dar FĂRĂ „/<cifră>” („SW65/”, „SW65 /”, „/A1”, „/RR”, „/X”, „//”), cu un caracter ciudat: textul negardat păstrează
// motivul v3.1 → v3.2 = v3.1 EXACT (nici excepția închisă nu se aplică aici: rafinarea „/k” a motivelor cere textul gardat); Python = SQL
const SLASH_FARA = ['/', '/', ' /', '/ ', '/A', '/A1', '/AR2', '/RR', '/R', '/X', '/-', '//']
const setSlash = new Map()
while (setSlash.size < 5000) {
  const s = alege(PREFIX) + alege(TRONSON) + alege(SEP) + alege(TRAVERSARE) + alege(SERIE) + alege(SEP) + alege(NR) + alege(MARCAJ) + alege(LOCALIZARE)
    + alege(SLASH_FARA) + alege(REST)
  const t = alege(CTX)
  if (s.includes('/') && !SLASH_CIFRA.test(s)) { const x = insereaza(s); if (!SLASH_CIFRA.test(x)) setSlash.set(JSON.stringify([x, t]), [x, t]) }
}
const lk = [...setK.values()], lf = [...setFara.values()], lc = [...setSlash.values()]
const toateSp = [...lk.map(([, x, t]) => [x, t]), ...lf, ...lc]
const pySp = spawnSync(PY, ['-X', 'utf8', '-c', PY_TABEL, join(ROOT, 'scripts/ctc/ndt_import')], { input: JSON.stringify(toateSp), encoding: 'utf8', maxBuffer: 1 << 26 })
if (pySp.status !== 0) { console.log('  ✗ Python (spații): ' + (pySp.stderr || pySp.error?.message)); process.exit(1) }
const rezPySp = JSON.parse(pySp.stdout)
const lotSp = (await db.query(`SELECT x.i, public.fn_sud_cod_normalizeaza(x.s, x.t) AS n33, public.v33_cod_normalizeaza(x.s, x.t) AS v33, public.v32_cod_normalizeaza(x.s, x.t) AS n, public.v31_cod_normalizeaza(x.s, x.t) AS v31, public.v32_cod_normalizeaza(x.c, x.t) AS curat
  FROM unnest($1::text[], $2::int[], $3::text[]) WITH ORDINALITY x(s, t, c, i) ORDER BY x.i`,
  [toateSp.map(x => x[0]), toateSp.map(x => x[1]), [...lk.map(([s]) => s), ...lf.map(() => null), ...lc.map(() => null)]])).rows
const abSp = []
let nKCurat = 0, nKRefuz = 0, nFaraEgal = 0, nPyVechi = 0, nSlashEgal = 0
const REFUZ_K = { stare: 'nepotrivit', motiv: 'suplimentara_format' }
// divergența VECHE SQL ↔ Python pe v3.1 (preexistentă pe origin/main, neschimbată aici): \s din Postgres prinde și spațiile Unicode U+0085, U+2000…
// U+200A, U+2028 / U+2029, U+205F, U+3000 (nu și NBSP / U+2007 / U+202F), iar Python curăță doar spațiile ASCII. Pe codurile FĂRĂ „/” cu un astfel
// de caracter, Python poate refuza ce SQL citește (sau alt motiv): se numără separat, NU se acceptă pe setul (a) și nici pe tabel.
const SPATIU_UNICODE_PG = new RegExp('[' + [0x85, 0x2000, 0x2001, 0x2002, 0x2003, 0x2004, 0x2005, 0x2006, 0x2008, 0x2009, 0x200a, 0x2028, 0x2029, 0x205f, 0x3000].map(k => String.fromCharCode(k)).join('') + ']')
for (let i = 0; i < toateSp.length; i++) {
  const [s, t] = toateSp[i], { n33, v33: o33, n, v31, curat } = lotSp[i]
  if (!egal(n33, rezPySp[i])) {
    if (i >= lk.length && SPATIU_UNICODE_PG.test(s)) nPyVechi++
    else abSp.push(`spații Python ${JSON.stringify(s)} / ${t}: ${JSON.stringify(rezPySp[i])} ≠ SQL ${JSON.stringify(n33)}`)
  }
  { const v33 = verificaV34(s, t, n33, o33) || verificaV33(s, t, o33, n); if (v33) abSp.push('granițe ' + v33) }
  if (i < lk.length) {
    // (forma curată poate fi și refuzată — ex. „7/10” = suplimentara_ambigua —; cu caracterul ciudat refuzul e oricum suplimentara_format)
    if (curat.stare === 'ok' || curat.motiv === 'alt_tronson') nKCurat++
    if (!egal(n, REFUZ_K)) abSp.push(`setul (a) SQL ${JSON.stringify(s)} / ${t}: ${JSON.stringify(n)} (aștepta suplimentara_format)`)
    if (t !== null) {
      const j = normalizeazaRandBuletin(s, t)
      if (j.stare !== 'nepotrivit' || j.motiv !== 'suplimentara_format' || j.cheie !== null) abSp.push(`setul (a) JS ${JSON.stringify(s)} / ${t}: ${JSON.stringify(j)}`)
    }
    if (egal(n, REFUZ_K) && egal(n33, REFUZ_K) && egal(rezPySp[i], REFUZ_K)) nKRefuz++
  } else if (i < lk.length + lf.length) {
    if (egal(n, v31)) nFaraEgal++
    else abSp.push(`setul (b): v3.2 ≠ v3.1 pe un cod fără „/” ${JSON.stringify(s)} / ${t}: ${JSON.stringify(n)} ≠ ${JSON.stringify(v31)}`)
  } else if (egal(n, v31)) nSlashEgal++
  else abSp.push(`setul (c): v3.2 ≠ v3.1 pe un cod cu „/” fără „/<cifră>” negardat ${JSON.stringify(s)} / ${t}: ${JSON.stringify(n)} ≠ ${JSON.stringify(v31)}`)
}
abG.push(...abSp)
console.log(`granițele de rând: (a) ${lk.length} coduri „/k” cu un caracter ciudat (${nKCurat} citite fără el) → ${nKRefuz} suplimentara_format pe SQL / Python `
  + `(+ JS); (b) ${lf.length} coduri fără „/” → ${nFaraEgal} cu v3.2 = v3.1 EXACT; (c) ${lc.length} coduri cu „/” fără „/<cifră>” → ${nSlashEgal} cu v3.2 = v3.1 `
  + `EXACT; Python = SQL în afară de ${nPyVechi} divergențe vechi v3.1 (spații Unicode prinse de \\s în Postgres); ${abSp.length} diferențe`)
if (nKCurat < 3000 || nKRefuz !== lk.length || nFaraEgal !== lf.length || nSlashEgal !== lc.length) abG.push(`granițele de rând: acoperire incompletă (${nKCurat} citite fără caracterul ciudat, cerut ≥ 3000)`)
// ── v3.3: set dedicat (sămânța 20270229): formele noi (A „/<L>NOU”, B „SX<nr>NOU”, C cheia „#SXNOU”) cu variații de prefix / tronson / separatori /
// spații / tronson de context, plus vecinii lor care TREBUIE să rămână v3.2 (SX fără NOU, BIS, remediere, litera R, „/A1NOU”, formele scurte, „#SX” cu alt rest)
seed = 20270229
const T33 = ['T10', 'TR10', 'T 10', 'T-10', 'T9', 'T7', 'T0', 'T010', 'TR 10 ', '']
const L33 = ['A', 'A', 'B', 'C', 'Z', 'R', 'N', 'A1', 'AB', '']
const NR33 = ['82', '1', '2', '3', '0', '00082', '123456', '7']
const set33 = new Map()
while (set33.size < 9000) {
  const f = rnd(6), sep = () => alege(['', '', ' ', '-', ' - '])
  const rest = alege(['NOU', 'NOU', 'NOU', ' NOU', 'BIS', 'NOUR', 'NOU R2', 'NOUA', '', 'NO'])
  const s = alege(['', '', 'GAZPET ', 'GAZPET INSTAL ', 'gazpet ']) + alege(T33) + sep()
    + (f === 0 || f === 1 ? 'S' + sep() + alege(NR33) + alege(['/', ' / ', '/ ']) + alege(L33) + rest
      : f === 2 || f === 3 ? 'SX' + sep() + alege(NR33) + rest
      : f === 4 ? 'S' + alege(NR33) + alege(['#SX', '#SX', '#SA', '#SXX']) + rest
      : alege(['SX', 'S', 'X', 'SSX']) + alege(NR33) + alege(['NOU', '/ANOU', '#SXNOU', '']))
  set33.set(JSON.stringify([s, alege(CTX)]), [s, set33.size % 7 === 0 ? null : alege(CTX)])
}
const l33 = [...set33.values()]
const py33 = spawnSync(PY, ['-X', 'utf8', '-c', PY_TABEL, join(ROOT, 'scripts/ctc/ndt_import')], { input: JSON.stringify(l33), encoding: 'utf8', maxBuffer: 1 << 26 })
if (py33.status !== 0) { console.log('  ✗ Python (v3.3): ' + (py33.stderr || py33.error?.message)); process.exit(1) }
const rezPy33 = JSON.parse(py33.stdout)
const lot33 = (await db.query(`SELECT x.i, public.fn_sud_cod_normalizeaza(x.s, x.t) AS n33, public.v33_cod_normalizeaza(x.s, x.t) AS v33, public.v32_cod_normalizeaza(x.s, x.t) AS n,
    public.fn_sud_cod_normalizeaza(public.fn_sud_cod_normalizeaza(x.s, x.t)->>'cheie', x.t) AS inapoi
  FROM unnest($1::text[], $2::int[]) WITH ORDINALITY x(s, t, i) ORDER BY x.i`, [l33.map(x => x[0]), l33.map(x => x[1])])).rows
const ab33 = []
let n33Js = 0
for (let i = 0; i < l33.length; i++) {
  const [s, t] = l33[i], { n33, v33: o33, n, inapoi } = lot33[i]
  if (!egal(n33, rezPy33[i])) ab33.push(`v3.3 Python ${JSON.stringify(s)} / ${t}: ${JSON.stringify(rezPy33[i])} ≠ SQL ${JSON.stringify(n33)}`)
  const v = verificaV34(s, t, n33, o33) || verificaV33(s, t, o33, n); if (v) ab33.push('v3.3 ' + v)
  if (n33.stare === 'ok' && !stabila(n33, inapoi)) ab33.push(`v3.3 SQL: cheia nu se recitește identic: ${JSON.stringify(s)} → ${n33.cheie} → ${JSON.stringify(inapoi)}`)
  if (t !== null) {
    const j = normalizeazaRandBuletin(s, t)
    const a = proiectieJs(n33), dinJs = dinJsPe(j, a)
    if (JSON.stringify(dinJs) !== JSON.stringify(a)) {
      if (!(SPATIU_UNICODE_PG.test(s) || /\s/.test(s.replace(/[ \t\n\r\f\v]/g, '')))) ab33.push(`v3.3 JS ${JSON.stringify(s)} / ${t}: ${JSON.stringify(dinJs)} ≠ SQL ${JSON.stringify(a)}`)
    } else n33Js++
    if (n33.stare === 'ok') {
      const ji = normalizeazaRandBuletin(n33.cheie, n33.tronson)
      if (ji.stare !== 'ok' || ji.cod !== n33.cheie || ji.serie !== n33.serie || ji.inlocuieste !== n33.inlocuieste) ab33.push(`v3.3 JS: cheia nu se recitește: ${n33.cheie} → ${JSON.stringify(ji)}`)
      const ex = codSuduraExport(s, t), je = normalizeazaRandBuletin(ex, t)
      if (je.stare !== 'ok' || je.cod !== n33.cheie) ab33.push(`v3.3 export: ${JSON.stringify(s)} → ${ex} → ${JSON.stringify(je)}`)
    }
  }
}
abG.push(...ab33)
console.log(`v3.3: ${l33.length} coduri dedicate (Python = SQL, JS = SQL pe ${n33Js}); pe tot (tabel + set generat + granițe + set v3.3): ${nV33.egalV32} = v3.2 EXACT, `
  + `forme v3.3: ${nV33.formaOk} ok, ${nV33.formaAlt} alt tronson, ${nV33.formaRefuz} refuzate tronson / număr; ${ab33.length} diferențe în setul v3.3`)
if (nV33.formaOk < 500 || nV33.formaAlt < 100 || nV33.formaRefuz < 50) abG.push(`v3.3: acoperire insuficientă ${JSON.stringify(nV33)}`)
// ── v3.4: set dedicat (sămânța 20270230): seria „SCP” (scrisă / cheia „#SCP”) cu variații de prefix / tronson / separatori / remediere / tronson de
// context, plus vecinii care TREBUIE să rămână v3.3 (SC / SP / SCPX, literă, „/k”, BIS / NOU, „#SC”, „#SCPX”, formele scurte fără tronson)
seed = 20270230
const T34 = ['T4', 'TR4', 'T 4', 'T-4', 'TR 4', 'T5', 'T0', 'T004', 'T12', '']
const NR34 = ['1', '2', '1', '0', '01', '12345', '123456', '7']
const REST34 = ['', '', '', 'R', 'R2', ' R3', 'R1', 'R0', 'R10', 'A', 'NOU', 'BIS', '/2', 'RR', ' R']
const set34 = new Map()
while (set34.size < 9000) {
  const f = rnd(5), sep = () => alege(['', '', ' ', '-', ' - '])
  const s = alege(['', '', 'GAZPET ', 'GAZPET INSTAL ', 'gazpet ']) + alege(T34) + sep()
    + (f <= 2 ? alege(['SCP', 'SCP', 'SCP', 'scp', 'SC', 'SP', 'SCPX', 'S CP', 'SSCP']) + sep() + alege(NR34) + alege(REST34)
      : f === 3 ? 'S' + sep() + alege(NR34) + alege(['#SCP', '#SCP', '#SC', '#SCPX', '#SCP ', '#SCPR']) + alege(['', '', 'R2', 'A'])
      : alege(['SCP', 'S#SCP']) + alege(NR34))
  set34.set(JSON.stringify([s, alege(CTX)]), [s, set34.size % 7 === 0 ? null : alege([4, 4, 4, 5, 12, null])])
}
const l34 = [...set34.values()]
const py34 = spawnSync(PY, ['-X', 'utf8', '-c', PY_TABEL, join(ROOT, 'scripts/ctc/ndt_import')], { input: JSON.stringify(l34), encoding: 'utf8', maxBuffer: 1 << 26 })
if (py34.status !== 0) { console.log('  ✗ Python (v3.4): ' + (py34.stderr || py34.error?.message)); process.exit(1) }
const rezPy34 = JSON.parse(py34.stdout)
const lot34 = (await db.query(`SELECT x.i, public.fn_sud_cod_normalizeaza(x.s, x.t) AS n34, public.v33_cod_normalizeaza(x.s, x.t) AS v33, public.v32_cod_normalizeaza(x.s, x.t) AS n,
    public.fn_sud_cod_normalizeaza(public.fn_sud_cod_normalizeaza(x.s, x.t)->>'cheie', x.t) AS inapoi
  FROM unnest($1::text[], $2::int[]) WITH ORDINALITY x(s, t, i) ORDER BY x.i`, [l34.map(x => x[0]), l34.map(x => x[1])])).rows
const ab34 = []
let n34Js = 0
for (let i = 0; i < l34.length; i++) {
  const [s, t] = l34[i], { n34, v33: o33, n, inapoi } = lot34[i]
  if (!egal(n34, rezPy34[i])) ab34.push(`v3.4 Python ${JSON.stringify(s)} / ${t}: ${JSON.stringify(rezPy34[i])} ≠ SQL ${JSON.stringify(n34)}`)
  const v = verificaV34(s, t, n34, o33) || verificaV33(s, t, o33, n); if (v) ab34.push('v3.4 ' + v)
  if (n34.stare === 'ok' && !stabila(n34, inapoi)) ab34.push(`v3.4 SQL: cheia nu se recitește identic: ${JSON.stringify(s)} → ${n34.cheie} → ${JSON.stringify(inapoi)}`)
  if (t !== null) {
    const j = normalizeazaRandBuletin(s, t)
    const a = proiectieJs(n34), dinJs = dinJsPe(j, a)
    if (JSON.stringify(dinJs) !== JSON.stringify(a)) ab34.push(`v3.4 JS ${JSON.stringify(s)} / ${t}: ${JSON.stringify(dinJs)} ≠ SQL ${JSON.stringify(a)}`)
    else n34Js++
    if (n34.stare === 'ok') {
      const ji = normalizeazaRandBuletin(n34.cheie, n34.tronson)
      if (ji.stare !== 'ok' || ji.cod !== n34.cheie || ji.serie !== n34.serie || ji.remediere !== 0) ab34.push(`v3.4 JS: cheia nu se recitește: ${n34.cheie} → ${JSON.stringify(ji)}`)
      const ex = codSuduraExport(s, t), je = normalizeazaRandBuletin(ex, t)
      if (je.stare !== 'ok' || je.cod !== n34.cheie || je.remediere !== n34.remediere) ab34.push(`v3.4 export: ${JSON.stringify(s)} → ${ex} → ${JSON.stringify(je)}`)
    }
  }
}
abG.push(...ab34)
console.log(`v3.4: ${l34.length} coduri dedicate (Python = SQL, JS = SQL pe ${n34Js}); pe tot (tabel + set generat + granițe + set v3.3 + set v3.4): ${nV34.egalV33} = v3.3 EXACT, `
  + `forme v3.4: ${nV34.formaOk} ok (${nV34.formaRem} cu remediere), ${nV34.formaAlt} alt tronson, ${nV34.formaRefuz} refuzate tronson / număr / remediere; ${ab34.length} diferențe în setul v3.4`)
if (nV34.formaOk < 500 || nV34.formaRem < 100 || nV34.formaAlt < 100 || nV34.formaRefuz < 50) abG.push(`v3.4: acoperire insuficientă ${JSON.stringify(nV34)}`)
await db.close()
console.log(`setul generat: ${lista.length} coduri (${nV3} citite de v3 = v3.1 EXACT, ${nRefuzV3} refuzate de v3; ${nV2} citite de v2 = v3.1, din care ${nRR} „RR” `
  + `refuzate explicit; ${nOkV3} ok doar pe v3 / v3.1: ${nSerie} cu serie, ${nBis} BIS / NOU; traversări: ${nTdOk} ok, ${nTdAlt} alt tronson, ${nTdMotiv} refuzate „td_*”, `
  + `${nLocAmb} localizare ambiguă; ${nAmb} serie ambiguă; ${nInapoi} chei recitite identic în SQL / Python / JS; ${nCampuri} cu câmpurile JS = v3 [+ localizare doar `
  + `pe traversări]; v3.2: ${nV31} citite de v3.1 = v3.2 EXACT, ${nRefuzV31} refuzate de v3.1; „/k”: ${nSupOk} ok, ${nSupAlt} alt tronson, ${nSupTd} cu traversare, `
  + `${nSupBis} BIS / NOU, ${nSupRem} cu remediere; refuzuri ${JSON.stringify(nSupMotiv)}); compatibilitatea r4: ${nFaraSlash} fără „/” = v3.1 EXACT, `
  + `${nSlashFaraCifra} cu „/” fără „/<cifră>” (${nSlashExceptie} în excepția închisă), excepții pe tot (tabel + set): ${JSON.stringify(exceptiiGasite)}, abateri în afara listei: ${JSON.stringify(abateriPerechi)}; ${abG.length} diferențe`)
// idempotența și pe tabelul de cazuri (toate cele acceptate, după SQL)
for (const c of date.cazuri) {
  if (c.asteptat?.stare !== 'ok') continue
  const j = normalizeazaRandBuletin(c.asteptat.cheie, c.asteptat.tronson)
  if (j.stare !== 'ok' || j.cod !== c.asteptat.cheie || j.remediere !== 0 || j.localizare !== c.asteptat.localizare || ('localizare' in j) !== ('localizare' in c.asteptat)) {
    abG.push(`tabel: cheia ${c.asteptat.cheie} nu se recitește identic în JS: ${JSON.stringify(j)}`)
  }
}
for (const x of [...ab, ...abG].slice(0, 25)) console.log('  ✗ ' + x)
// acoperirea setului generat: fiecare ramură are cazuri, iar v3 / v2 sunt comparate pe un număr mare de coduri
if (ab.length || abG.length || !date.cazuri.length || date.cazuri.some(c => c.asteptat === undefined) || nV3 < 5000 || nRefuzV3 < 5000 || nV2 < 2000
    || nSerie < 1000 || nBis < 300 || nTdOk < 500 || nTdAlt < 100 || nTdMotiv < 500 || nLocAmb < 100 || nAmb < 100 || nRR < 100 || nInapoi < 2000 || nCampuri < 45000
    || nV31 < 5000 || nRefuzV31 < 5000 || nSupOk < 500 || nSupAlt < 100 || nSupTd < 50 || nSupBis < 50 || nSupRem < 50
    || nFaraSlash < 30000 || nSlashFaraCifra < 1000 || nSlashExceptie < 20 || nTabExceptie < 2 || nTabCompat < 100
    || [...EXCEPTII_COMPAT].some(p => !(exceptiiGasite[p] >= 10))
    || ['suplimentara_numar', 'suplimentara_fara_numar', 'suplimentara_litera', 'suplimentara_ambigua', 'suplimentara_format'].some(m => !(nSupMotiv[m] >= 20))) {
  console.log('PARITATE_SQL_ESEC'); process.exit(1)
}
console.log('PARITATE_SQL_OK')
function sorteaza(o) { return o && typeof o === 'object' ? Object.fromEntries(Object.keys(o).sort().map(k => [k, o[k]])) : o }
