// Amprentele folosite de migrarea 20270317a (legarea contului teren dupa createUser) si de revenirea ei, calculate DIN FISIERE (nu din catalog).
// Corpul unei functii = textul dintre delimitatorii $tag$ (exact ce pune PostgreSQL in pg_proc.prosrc), fara CR.
// Rulare (din radacina): node scripts/portal/leaga_amprente.mjs  -> afiseaza valorile; proba PGlite le recalculeaza din catalog si le compara.
import { readFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createHash } from 'node:crypto'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..')
export const citeste = f => readFileSync(join(ROOT, f), 'utf8').replace(/\r/g, '')
const md5 = s => createHash('md5').update(s, 'utf8').digest('hex')

// corpul functiei `semn` (ex. 'public.fn_portal_cont_finalizeaza(') din textul `sql`: prima aparitie a CREATE [OR REPLACE] FUNCTION semn
export function corp(sql, semn) {
  const re = new RegExp('CREATE (OR REPLACE )?FUNCTION ' + semn.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
  const m = re.exec(sql)
  if (!m) throw new Error('functia lipseste: ' + semn)
  const as = /AS (\$[a-z_]*\$)/g
  as.lastIndex = m.index
  const d = as.exec(sql)
  if (!d) throw new Error('delimitator lipsa: ' + semn)
  const start = d.index + d[0].length
  const end = sql.indexOf(d[1], start)
  if (end < 0) throw new Error('delimitator neinchis: ' + semn)
  return sql.slice(start, end)
}
// amprenta portilor portalului: corp | DEFINER | proprietar | configuratie | volatilitate (aceeasi formula ca fn_portal_porti_lipsa_f1c / _co)
export const amprenta = (body, definer, proconfig = '{"search_path=public, pg_temp"}', vol = 'v') =>
  md5(body + '|' + String(definer) + '|postgres|' + proconfig + '|' + vol)

export function valori() {
  const m19 = citeste('supabase/migrations/20261119a_portal_teren_provisioning.sql')
  const m09c = citeste('supabase/migrations/20270309c_pontaj_co_autogen_b.sql')
  const mig = citeste('supabase/migrations/20270317a_portal_cont_leaga.sql')
  // handle_new_user: definitia din 19a (a doua din fisier; prima e textul de referinta din manifest, fara CREATE)
  const handle = corp(m19, 'public.handle_new_user(')
  return {
    handle_19a: md5(handle),
    finalizeaza_19a: md5(corp(m19, 'public.fn_portal_cont_finalizeaza(')),
    poarta_co: md5(corp(m09c, 'public.fn_portal_porti_lipsa_co(')),
    leaga: amprenta(corp(mig, 'public.fn_portal_cont_leaga('), true),
    poarta_leaga: md5(corp(mig, 'public.fn_portal_porti_lipsa_leaga('))
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) console.log(JSON.stringify(valori(), null, 1))
