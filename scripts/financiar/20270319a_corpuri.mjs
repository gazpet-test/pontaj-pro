// 20270319a - corpurile functiilor si amprentele lor, derivate din sursele din repo (fara BD):
//   node scripts/financiar/20270319a_corpuri.mjs          -> afiseaza md5-urile (constantele din migrare / revenire / proba)
// Corpul de AZI al fn_cf_intra_stoc = cel din supabase/migrations/20270110a_achizitii_retur_furnizor.sql (singura definitie din repo).
// Corpul NOU = corpul de azi cu 4 inlocuiri NUMARATE (fiecare exact o data); restul ramane verbatim.
// Folosit si de supabase/tests/20270319a_financiar_nr_factura_stoc_valuta.test.js (leaga constantele de surse).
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

export const ANTET_STOC = 'CREATE FUNCTION public.fn_cf_intra_stoc(p_cheie uuid, p_linie_id bigint, p_cantitate numeric, p_transfer_proiect boolean DEFAULT false) RETURNS jsonb'
export const corpStocVechi = () => corpDin('supabase/migrations/20270110a_achizitii_retur_furnizor.sql', ANTET_STOC)

export const INLOCUIRI_STOC = [
  ['v_mid bigint; v_tr bigint; k record;\n',
   'v_mid bigint; v_tr bigint; k record;\n' +
   '  -- 20270319a: pretul in LEI al miscarii (NULL = necunoscut) si marcajul din motiv cand linia are pret in alta moneda\n' +
   "  v_pret_lei numeric; v_marcaj text := '';\n"],
  ["  SET LOCAL app.cf_cantitati = '1';\n  INSERT INTO public.stocuri_miscari",
   '  -- 20270319a: pretul liniei e in moneda comenzii, iar stocul tine costul in LEI (cost mediu, valoarea stocului). Doar o comanda in RON\n' +
   '  -- da pretul direct; in alta moneda (EUR) nu exista curs salvat pe comanda -> pretul in lei e NECUNOSCUT (NULL = fara cost, ca o\n' +
   '  -- linie fara pret), iar pretul original si moneda raman in motivul miscarii. Niciodata euro trecut drept lei.\n' +
   "  IF upper(btrim(coalesce(v_cf.moneda, ''))) IN ('RON', 'LEI') THEN\n" +
   '    v_pret_lei := v_l.pret_unitar;\n' +
   '  ELSE\n' +
   '    v_pret_lei := NULL;\n' +
   '    IF v_l.pret_unitar IS NOT NULL THEN\n' +
   "      v_marcaj := ' - pret ' || trim_scale(v_l.pret_unitar)::text || ' ' || coalesce(nullif(btrim(v_cf.moneda), ''), 'moneda necunoscuta')\n" +
   "                  || ' / ' || coalesce(nullif(btrim(v_l.um), ''), 'um') || ', fara curs: cost necunoscut in lei';\n" +
   '    END IF;\n' +
   '  END IF;\n' +
   "  SET LOCAL app.cf_cantitati = '1';\n  INSERT INTO public.stocuri_miscari"],
  ["'Predare în stoc ' || v_cf.numar_comanda,", "'Predare în stoc ' || v_cf.numar_comanda || v_marcaj,"],
  ["'comanda_furnizor_linie', p_linie_id, v_uid, v_l.pret_unitar)", "'comanda_furnizor_linie', p_linie_id, v_uid, v_pret_lei)"],
]

export function corpStocNou(vechi = corpStocVechi()) {
  let s = vechi
  for (const [a, b] of INLOCUIRI_STOC) {
    const n = s.split(a).length - 1
    if (n !== 1) throw new Error(`inlocuirea nu apare exact o data (${n}): ${a.slice(0, 60)}`)
    s = s.replace(a, () => b)
  }
  return s
}

// corpul functiei noi de numerotare (exact textul dintre $f$ ... $f$ din migrare / din revenire pentru corpul de azi)
export const ANTET_NUMAR = 'CREATE OR REPLACE FUNCTION public.fn_get_next_nr_factura(p_serie text) RETURNS integer'
export const corpNumarDin = fisier => corpDin(fisier, ANTET_NUMAR)

// corpul DE AZI al fn_get_next_nr_factura: fixture-ul VERBATIM din productie (pg_get_functiondef, 26.12.2026), textul dintre
// "AS $function$" si "$function$" (= prosrc). Revenirea il pune la loc exact (intre $f$ ... $f$).
export const F_FIXTURE_CONTOR = 'supabase/tests/fixtures/20270319a_fn_get_next_nr_factura_azi.sql'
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
  const v = corpStocVechi(), n = corpStocNou(v), a = corpContorAzi()
  console.log('fn_cf_intra_stoc vechi      ', md5(v), v.length)
  console.log('fn_cf_intra_stoc nou        ', md5(n), n.length)
  console.log('fn_get_next_nr_factura azi  ', md5(a), a.length, '(c_contor_azi)')
  try { const c = corpNumarDin('supabase/migrations/20270319a_financiar_nr_factura_stoc_valuta.sql'); console.log('fn_get_next_nr_factura nou  ', md5(c), c.length, '(c_numar)') } catch (e) { console.log('(migrarea inca nu exista)', e.message) }
}
