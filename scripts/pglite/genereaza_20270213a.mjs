// Generatorul părților copiate ale lui 20270213a (determinist; rulat din nou = fișiere identice):
//   1. în revenire, între markerii „>>> 20270210a_RPC” / „<<< 20270210a_RPC”: RPC-ul fn_qr_alimentare_oscar din 20270210a, VERBATIM (de la
//      CREATE FUNCTION până la COMMENT ON FUNCTION inclusiv), copiat din fișierul migrării 20270210a;
//   2. în revenire, între „-- AMPRENTA_20270213a_INCEPUT” / „-- AMPRENTA_20270213a_SFARSIT”: blocul AMPRENTA din postcondițiile migrării;
//   3. md5 al corpului RPC-ului din 20270210a (prosrc = textul dintre delimitatorii $f$, fără CR) în locul lui MD5_OSCAR_20270210A (ambele fișiere).
// Constantele AMPRENTA_20270213A / TRIGGERE_20270213A le pune proba PGlite (--scrie-constante), din catalogul real după aplicare.
// Rulare: node scripts/pglite/genereaza_20270213a.mjs [--verifica]  (--verifica = cod 1 dacă fișierele nu sunt deja la zi)
import { readFileSync, writeFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { dirname, resolve, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')
const F_VECHE = join(ROOT, 'supabase/migrations/20270210b_logistica_rezervor_santier.sql')  // pe main: 20270210a → 20270210b (corp identic)
const F_MIG = join(ROOT, 'supabase/migrations/20270213a_logistica_qr_tronson.sql')
const F_REV = join(ROOT, 'supabase/revenire/20270213a_logistica_qr_tronson_ROLLBACK.sql')
const citeste = f => readFileSync(f, 'utf8').replace(/\r/g, '')
const unic = (t, s, ce) => { const n = t.split(s).length - 1; if (n !== 1) throw new Error(`${ce}: „${s.slice(0, 60)}” apare de ${n} ori (cerut 1)`); return t.indexOf(s) }

const veche = citeste(F_VECHE)
const a = unic(veche, 'CREATE FUNCTION public.fn_qr_alimentare_oscar(', '20270210a')
const sfarsitComentariu = "Doar service_role (funcția edge qr-alimentare-submit).';\n"
const b = veche.indexOf(sfarsitComentariu, a)
if (b < 0) throw new Error('20270210a: sfârșitul COMMENT ON FUNCTION nu se găsește')
const rpc = veche.slice(a, b + sfarsitComentariu.length)
const i1 = rpc.indexOf('AS $f$'), i2 = rpc.indexOf('$f$;', i1 + 6)
const prosrc = rpc.slice(i1 + 'AS $f$'.length, i2)
const md5 = createHash('md5').update(prosrc, 'utf8').digest('hex')

let mig = citeste(F_MIG)
let rev = citeste(F_REV)
const A0 = '  -- AMPRENTA_20270213a_INCEPUT\n', A1 = '  -- AMPRENTA_20270213a_SFARSIT\n'
const blocMig = mig.slice(unic(mig, A0, 'migrare') + A0.length, unic(mig, A1, 'migrare'))
rev = rev.slice(0, unic(rev, A0, 'revenire') + A0.length) + blocMig + rev.slice(unic(rev, A1, 'revenire'))
const R0 = '-- >>> 20270210a_RPC\n', R1 = '-- <<< 20270210a_RPC\n'
rev = rev.slice(0, unic(rev, R0, 'revenire') + R0.length) + rpc + rev.slice(unic(rev, R1, 'revenire'))
const pune = (t, ce) => t.replace(/'(MD5_OSCAR_20270210A|[0-9a-f]{32})(:true:postgres:search_path=public, pg_temp')/g, (m, x, rest) => `'${md5}${rest}`)
mig = pune(mig); rev = pune(rev)

const verifica = process.argv.includes('--verifica')
const scrie = (f, t) => {
  const vechi = readFileSync(f, 'utf8')
  if (vechi === t) return false
  if (verifica) { console.log('NU E LA ZI: ' + f); process.exitCode = 1; return true }
  writeFileSync(f, t); console.log('scris: ' + f); return true
}
scrie(F_MIG, mig); scrie(F_REV, rev)
console.log(`md5 corp 20270210a = ${md5}; bloc AMPRENTA ${blocMig.length} caractere; RPC copiat ${rpc.length} caractere`)
