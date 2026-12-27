// 20270319a - corpurile functiei de intrare in stoc si amprentele lor, derivate din sursele din repo (fara BD):
//   node scripts/achizitii/20270319a_corpuri.mjs          -> afiseaza md5-urile (constantele din migrare / revenire / proba)
// Corpul de AZI al fn_cf_intra_stoc = cel din supabase/migrations/20270110a_achizitii_retur_furnizor.sql (singura definitie din repo).
// Corpul NOU = corpul de azi cu 4 inlocuiri NUMARATE (fiecare exact o data); restul ramane verbatim.
// Folosit si de supabase/tests/20270319a_achizitii_stoc_valuta.test.js (leaga constantele de surse).
import { readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { resolve, dirname } from 'node:path'

const RAD = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')
export const md5 = s => createHash('md5').update(s, 'utf8').digest('hex')
export const F_MIG = 'supabase/migrations/20270319a_achizitii_stoc_valuta.sql'
export const F_REV = 'supabase/revenire/20270319a_achizitii_stoc_valuta_ROLLBACK.sql'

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
export const ANTET_STOC_OR = ANTET_STOC.replace('CREATE FUNCTION', 'CREATE OR REPLACE FUNCTION')
export const corpStocVechi = () => corpDin('supabase/migrations/20270110a_achizitii_retur_furnizor.sql', ANTET_STOC)

export const INLOCUIRI_STOC = [
  ['v_mid bigint; v_tr bigint; k record;\n',
   'v_mid bigint; v_tr bigint; k record;\n' +
   '  -- 20270319a: pretul in LEI al miscarii (NULL = necunoscut) si marcajul din motiv cand linia are pret in alta moneda\n' +
   "  v_pret_lei numeric; v_marcaj text := '';\n"],
  ["  SET LOCAL app.cf_cantitati = '1';\n  INSERT INTO public.stocuri_miscari",
   '  -- 20270319a: pretul liniei e in moneda comenzii, iar stocul tine costul in LEI (cost mediu, valoarea stocului). Pretul explicit 0 (reper\n' +
   '  -- gratuit) ramane 0 in orice moneda, ca azi: intra in costul mediu ca zero lei. Doar o comanda in RON da pretul direct; in alta moneda\n' +
   '  -- (EUR) nu exista curs salvat pe comanda -> pretul in lei e NECUNOSCUT (NULL = fara cost, ca o linie fara pret), iar pretul original si\n' +
   '  -- moneda raman in motivul miscarii. Niciodata euro trecut drept lei.\n' +
   '  IF v_l.pret_unitar = 0 THEN\n' +
   '    v_pret_lei := 0;\n' +
   "  ELSIF upper(btrim(coalesce(v_cf.moneda, ''))) IN ('RON', 'LEI') THEN\n" +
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

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const v = corpStocVechi(), n = corpStocNou(v)
  console.log('fn_cf_intra_stoc vechi      ', md5(v), v.length, '(c_stoc_vechi)')
  console.log('fn_cf_intra_stoc nou        ', md5(n), n.length, '(c_stoc_nou)')
  try { const c = corpDin(F_MIG, ANTET_STOC_OR); console.log('corpul din migrare          ', md5(c), c.length, md5(c) === md5(n) ? '= nou' : '!= nou') } catch (e) { console.log('(migrarea inca nu exista)', e.message) }
  try { const r = corpDin(F_REV, ANTET_STOC_OR); console.log('revenirea pune corpul      ', md5(r), r.length, md5(r) === md5(v) ? '= vechi' : '!= vechi') } catch (e) { console.log('(revenirea inca nu exista)', e.message) }
}
