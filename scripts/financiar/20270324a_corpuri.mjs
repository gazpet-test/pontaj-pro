// 20270324a - corpurile functiei de numerotare a facturilor si amprentele lor, derivate din sursele din repo (fara BD):
//   node scripts/financiar/20270324a_corpuri.mjs          -> afiseaza md5-urile (constantele din migrare / revenire / proba)
// Corpul de AZI al fn_get_next_nr_factura = fixture-ul VERBATIM din productie (pg_get_functiondef, 26.12.2026).
// Corpul NOU = exact textul dintre $f$ ... $f$ din migrare (logica revizuita in #1529, livrata aici separat de stocul in valuta).
// Folosit si de supabase/tests/20270324a_financiar_nr_factura.test.js (leaga constantele de surse).
import { readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { resolve, dirname } from 'node:path'

const RAD = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')
export const md5 = s => createHash('md5').update(s, 'utf8').digest('hex')

// prosrc = textul dintre "AS $f$" si "$f$;" al definitiei, fara CR (ca md5(replace(prosrc, chr(13), '')) din BD)
export function corpDin(fisier, antet) {
  const t = readFileSync(resolve(RAD, fisier), 'utf8')
  const i = t.indexOf(antet)
  if (i < 0 || t.indexOf(antet, i + 1) >= 0) throw new Error(`antetul nu apare exact o data in ${fisier}`)
  const a = t.indexOf('AS $f$', i) + 'AS $f$'.length
  const b = t.indexOf('$f$;', a)
  return t.slice(a, b).replace(/\r/g, '')
}

// corpul functiei noi de numerotare (exact textul dintre $f$ ... $f$ din migrare / din revenire pentru corpul de azi)
export const ANTET_NUMAR = 'CREATE OR REPLACE FUNCTION public.fn_get_next_nr_factura(p_serie text) RETURNS integer'
export const corpNumarDin = fisier => corpDin(fisier, ANTET_NUMAR)
export const F_MIG = 'supabase/migrations/20270324a_financiar_nr_factura.sql'
export const F_REV = 'supabase/revenire/20270324a_financiar_nr_factura_ROLLBACK.sql'

// corpul DE AZI al fn_get_next_nr_factura: fixture-ul VERBATIM din productie (pg_get_functiondef, 26.12.2026), textul dintre
// "AS $function$" si "$function$" (= prosrc). Revenirea il pune la loc exact (intre $f$ ... $f$).
export const F_FIXTURE_CONTOR = 'supabase/tests/fixtures/20270324a_fn_get_next_nr_factura_azi.sql'
export function definitieContorAzi() {
  const t = readFileSync(resolve(RAD, F_FIXTURE_CONTOR), 'utf8')
  if (t.includes('\r')) throw new Error('fixture-ul are CR')
  const i = t.indexOf('CREATE OR REPLACE FUNCTION public.fn_get_next_nr_factura(p_serie text)')
  const a = t.indexOf('AS $function$', i)
  const b = t.indexOf('$function$', a + 'AS $function$'.length)
  if (i < 0 || a < 0 || b < 0) throw new Error('fixture-ul nu are definitia asteptata')
  return t.slice(i, b + '$function$'.length)
}
export function corpContorAzi() {
  const d = definitieContorAzi()
  return d.slice(d.indexOf('AS $function$') + 'AS $function$'.length, d.lastIndexOf('$function$'))
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const a = corpContorAzi()
  console.log('fn_get_next_nr_factura azi  ', md5(a), a.length, '(c_contor_azi)')
  try { const c = corpNumarDin(F_MIG); console.log('fn_get_next_nr_factura nou  ', md5(c), c.length, '(c_numar)') } catch (e) { console.log('(migrarea inca nu exista)', e.message) }
  try { const r = corpNumarDin(F_REV); console.log('revenirea pune corpul      ', md5(r), r.length, md5(r) === md5(a) ? '= azi' : '!= azi') } catch (e) { console.log('(revenirea inca nu exista)', e.message) }
}
