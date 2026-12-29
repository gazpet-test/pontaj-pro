// 20270325a - corpurile functiilor atinse de migrarea cursului valutar si amprentele lor, derivate din surse (fara BD):
//   node scripts/achizitii/20270325a_corpuri.mjs          -> afiseaza md5-urile (constantele din migrare / revenire / proba pe clona)
// Corpul de AZI al fn_cf_intra_stoc = cel scris de 20270320a (aplicata pe productie 27.12.2026), pastrat ca fixtura verbatim in
// supabase/tests/fixtures/20270325a_migrare_320.sql (md5(prosrc) 77172ed34bf52dbd229784ffdc5dafd3, acelasi cu postconditia 20270320a).
// Corpul NOU = corpul de azi cu 4 inlocuiri NUMARATE (fiecare exact o data); restul ramane verbatim.
// Tot de aici vin amprentele obiectelor 20270320a pe care preflight-ul le cere exact (predicatele fn_acces_achizitii_*, trigger-ul de identitate):
// corpurile lor sunt textul migrarii 20270320a aplicate (fixtura verbatim), deci md5(replace(prosrc, chr(13), '')) e cel din productie.
// Folosit si de supabase/tests/20270325a_achizitii_curs_valuta.test.js (leaga constantele de surse) si de proba PGlite.
import { readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { resolve, dirname } from 'node:path'

const RAD = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')
export const md5 = s => createHash('md5').update(s, 'utf8').digest('hex')
export const NUME = '20270325a_achizitii_curs_valuta'
export const F_MIG = `supabase/migrations/${NUME}.sql`
export const F_REV = `supabase/revenire/${NUME}_ROLLBACK.sql`
export const F_CLONA = `supabase/tests/${NUME}_clona.sql`
export const F_PREV = 'supabase/tests/20270325a_previzualizare_curs_valuta.sql'
export const F_PGLITE = 'scripts/pglite/test_achizitii_curs_valuta_local.mjs'
export const F_SCHELET_320 = 'supabase/tests/fixtures/20270325a_schelet_320.sql'
export const F_MIG_320 = 'supabase/tests/fixtures/20270325a_migrare_320.sql'

// prosrc = textul dintre "AS <delim>" si "<delim>;" al definitiei, fara CR (ca md5(replace(prosrc, chr(13), '')) din BD)
export function corpDin(fisier, antet, delim = '$f$') {
  const t = readFileSync(resolve(RAD, fisier), 'utf8')
  const i = t.indexOf(antet)
  if (i < 0 || t.indexOf(antet, i + 1) >= 0) throw new Error(`antetul nu apare exact o data in ${fisier}: ${antet.slice(0, 60)}`)
  const a = t.indexOf('AS ' + delim, i) + ('AS ' + delim).length
  const b = t.indexOf(delim + ';', a)
  if (a < ('AS ' + delim).length || b < 0) throw new Error(`corpul nu s-a gasit in ${fisier}`)
  return t.slice(a, b).replace(/\r/g, '')
}

export const SIG_STOC = 'public.fn_cf_intra_stoc(uuid, bigint, numeric, boolean)'
export const ANTET_STOC_OR = 'CREATE OR REPLACE FUNCTION public.fn_cf_intra_stoc(p_cheie uuid, p_linie_id bigint, p_cantitate numeric, p_transfer_proiect boolean DEFAULT false)'
// in fixtura 320 antetul e pe mai multe randuri (forma exportata), delimitatorul $function$
export const corpStocAzi = () => corpDin(F_MIG_320, ANTET_STOC_OR + '\n RETURNS jsonb', '$function$')
export const MD5_STOC_AZI = '77172ed34bf52dbd229784ffdc5dafd3'

export const INLOCUIRI_STOC = [
  ['v_mid bigint; v_tr bigint; k record;\n',
   'v_mid bigint; v_tr bigint; k record;\n' +
   '  -- 20270325a: pretul in LEI al miscarii (NULL = fara pret) si marcajul din motiv cand pretul liniei e convertit cu cursul comenzii\n' +
   "  v_pret_lei numeric; v_marcaj text := '';\n"],
  ["  SET LOCAL app.cf_cantitati = '1';\n  INSERT INTO public.stocuri_miscari",
   '  -- 20270325a: stocul tine costul in LEI, pretul liniei e in moneda comenzii. RON / LEI = pretul liniei (0 / NULL raman 0 / NULL). Alta moneda\n' +
   '  -- FARA curs = refuz CF_CURS_LIPSA inaintea oricarei scrieri, oricare ar fi pretul liniei (si 0, si NULL: o comanda veche in valuta nu intra\n' +
   '  -- tacit in stoc; se completeaza cursul pe comanda, apoi se reia). Cu curs: fara pret = fara cost (NULL, costul mediu nu se schimba); pretul\n' +
   '  -- explicit 0 (reper gratuit) ramane 0 (intra in costul mediu ca zero lei); altfel pretul x cursul scris pe comanda (curs_ron = lei pentru o\n' +
   '  -- unitate), rotunjit O SINGURA DATA aici, la 4 zecimale, pe pretul unitar al miscarii (costul mediu il calculeaza trigger-ul de stoc din\n' +
   '  -- acest pret). Niciodata un pret in valuta trecut drept lei.\n' +
   "  IF upper(btrim(coalesce(v_cf.moneda, ''))) IN ('RON', 'LEI') THEN\n" +
   '    v_pret_lei := v_l.pret_unitar;\n' +
   '  ELSIF v_cf.curs_ron IS NULL THEN\n' +
   "    RAISE EXCEPTION 'CF_CURS_LIPSA: comanda % in % nu are cursul in lei; completati cursul pe comanda inainte de intrarea in stoc',\n" +
   "      v_cf.numar_comanda, coalesce(nullif(btrim(v_cf.moneda), ''), 'moneda necunoscuta') USING ERRCODE = 'P0001';\n" +
   '  ELSIF v_l.pret_unitar IS NULL THEN\n' +
   '    v_pret_lei := NULL;\n' +
   '  ELSIF v_l.pret_unitar = 0 THEN\n' +
   '    v_pret_lei := 0;\n' +
   '  ELSE\n' +
   '    v_pret_lei := round(v_l.pret_unitar * v_cf.curs_ron, 4);\n' +
   "    v_marcaj := ' - ' || trim_scale(v_l.pret_unitar)::text || ' ' || btrim(v_cf.moneda) || ' x curs ' || trim_scale(v_cf.curs_ron)::text\n" +
   "                || ' = ' || trim_scale(v_pret_lei)::text || ' lei';\n" +
   '  END IF;\n' +
   "  SET LOCAL app.cf_cantitati = '1';\n  INSERT INTO public.stocuri_miscari"],
  ["'Predare în stoc ' || v_cf.numar_comanda,", "'Predare în stoc ' || v_cf.numar_comanda || v_marcaj,"],
  ["'comanda_furnizor_linie', p_linie_id, v_uid, v_l.pret_unitar)", "'comanda_furnizor_linie', p_linie_id, v_uid, v_pret_lei)"],
]

export function corpStocNou(azi = corpStocAzi()) {
  let s = azi
  for (const [a, b] of INLOCUIRI_STOC) {
    const n = s.split(a).length - 1
    if (n !== 1) throw new Error(`inlocuirea nu apare exact o data (${n}): ${a.slice(0, 60)}`)
    s = s.replace(a, () => b)
  }
  return s
}

// functiile NOI (dovada receptiei, regula cursului, trigger-ul): corpul exact din migrare (amprentele din postconditii / revenire / proba)
export const ANTET_DOVADA = 'CREATE FUNCTION public.fn_cf_curs_dovada_intern(p_cf public.comenzi_furnizor) RETURNS boolean'
export const ANTET_REGULA = 'CREATE FUNCTION public.fn_cf_curs_regula_intern(p_op text, p_old public.comenzi_furnizor, p_new public.comenzi_furnizor, p_uid uuid, p_client boolean) RETURNS text'
export const ANTET_TRIGGER = 'CREATE FUNCTION public.fn_cf_curs_valuta() RETURNS trigger'
export const SIG_DOVADA = 'public.fn_cf_curs_dovada_intern(public.comenzi_furnizor)'
export const SIG_REGULA = 'public.fn_cf_curs_regula_intern(text, public.comenzi_furnizor, public.comenzi_furnizor, uuid, boolean)'
export const SIG_TRIGGER = 'public.fn_cf_curs_valuta()'
export const corpDovada = () => corpDin(F_MIG, ANTET_DOVADA)
export const corpRegula = () => corpDin(F_MIG, ANTET_REGULA)
export const corpTrigger = () => corpDin(F_MIG, ANTET_TRIGGER)

// 20270320a aplicata: corpurile predicatelor Achizitii si ale trigger-ului de identitate, verbatim din migrarea aplicata (fixtura), delimitator $fn$
export const ANTET_ACCES_SCRIERE = 'CREATE FUNCTION public.fn_acces_achizitii_scriere() RETURNS boolean'
export const ANTET_ACCES_MODUL = 'CREATE FUNCTION public.fn_acces_achizitii_modul() RETURNS boolean'
export const ANTET_IDENTITATE = 'CREATE FUNCTION public.fn_acces_identitate_proprie() RETURNS trigger'
export const corpAccesScriere = () => corpDin(F_MIG_320, ANTET_ACCES_SCRIERE, '$fn$')
export const corpAccesModul = () => corpDin(F_MIG_320, ANTET_ACCES_MODUL, '$fn$')
export const corpIdentitate = () => corpDin(F_MIG_320, ANTET_IDENTITATE, '$fn$')
// definitia exacta a trigger-ului de identitate din 20270320a (pg_get_triggerdef, fara calificarea schemei "public.")
export const DEF_TRG_IDENTITATE = "CREATE TRIGGER trg_acces_identitate BEFORE INSERT OR UPDATE ON comenzi_furnizor FOR EACH ROW EXECUTE FUNCTION fn_acces_identitate_proprie('emisa_de', 'confirmare_juridica_de', 'receptie_mp_profile', 'receptie_achizitii_profile', 'predare_achizitii_profile', 'primire_magazioner_profile')"
export const DEF_TRG_CURS = 'CREATE TRIGGER trg_cf_curs_valuta BEFORE INSERT OR UPDATE ON comenzi_furnizor FOR EACH ROW EXECUTE FUNCTION fn_cf_curs_valuta()'
// protectia liniilor receptionate (review r3): o linie cu dovada de receptie pe ea nu se sterge (ultima dovada a receptiei unei comenzi)
export const ANTET_PROTEJATA = 'CREATE FUNCTION public.fn_cfl_receptionata_protejata() RETURNS trigger'
export const SIG_PROTEJATA = 'public.fn_cfl_receptionata_protejata()'
export const corpProtejata = () => corpDin(F_MIG, ANTET_PROTEJATA)
export const DEF_TRG_PROTEJATA = 'CREATE TRIGGER trg_cfl_receptionata_protejata BEFORE DELETE ON comenzi_furnizor_linii FOR EACH ROW EXECUTE FUNCTION fn_cfl_receptionata_protejata()'
// pragul de aprobare si pe liniile comenzii emise (review r5, runda 2): schimbarile comerciale care cresc valoarea peste prag fara aprobare = refuz
export const ANTET_PRAG = 'CREATE FUNCTION public.fn_cfl_prag_aprobare() RETURNS trigger'
export const SIG_PRAG = 'public.fn_cfl_prag_aprobare()'
export const corpPrag = () => corpDin(F_MIG, ANTET_PRAG)
export const DEF_TRG_PRAG = 'CREATE TRIGGER trg_cfl_prag_aprobare AFTER INSERT OR UPDATE OF cantitate, pret_unitar, comanda_furnizor_id ON comenzi_furnizor_linii FOR EACH ROW EXECUTE FUNCTION fn_cfl_prag_aprobare()'

// ---- 20270325b (review r5, P1.3): costul mediu NECUNOSCUT ramane necunoscut la o intrare cu pret -------------------------------------------
// fn_stocuri_aplica_miscare (trigger-ul costului mediu, productie): corpul de AZI = fixtura verbatim (md5 fara CR b56c13c686ad49f4c641eb461be371b5,
// cel cerut si de preflight-ul 20270325a); corpul NOU = corpul de azi cu DOUA inlocuiri numarate: (1) ramura "cost vechi NULL" nu mai ia pretul
// nou; (2) transfer_in / intrare_achizitie FARA pret (costul sursei / al marfii e necunoscut) fac necunoscut si costul destinatiei (review r5
// runda 2, P1 #2; runda 3: si intrarea din comanda fara pret, altfel transportul direct ducea costul vechi al sediului spre proiect).
export const NUME_B = '20270325b_stocuri_cost_necunoscut'
export const F_MIG_B = `supabase/migrations/${NUME_B}.sql`
export const F_REV_B = `supabase/revenire/${NUME_B}_ROLLBACK.sql`
export const F_CLONA_B = `supabase/tests/${NUME_B}_clona.sql`
export const F_APLICA_AZI = 'supabase/tests/fixtures/20270325a_fn_stocuri_aplica_miscare_azi.sql'
export const SIG_APLICA = 'public.fn_stocuri_aplica_miscare()'
export const ANTET_APLICA_OR = 'CREATE OR REPLACE FUNCTION public.fn_stocuri_aplica_miscare()'
export const MD5_APLICA_AZI = 'b56c13c686ad49f4c641eb461be371b5'
// in fixtura (forma exportata) corpul se termina cu "$function$" + rand nou + ";" - se taie la primul "$function$" de dupa "AS $function$"
export function corpAplicaAzi() {
  const t = readFileSync(resolve(RAD, F_APLICA_AZI), 'utf8').replace(/\r/g, '')
  const a = t.indexOf('AS $function$') + 'AS $function$'.length
  const b = t.indexOf('$function$', a)
  if (a < 'AS $function$'.length || b < 0) throw new Error('corpul fn_stocuri_aplica_miscare nu s-a gasit in fixtura')
  return t.slice(a, b)
}
export const INLOCUIRI_APLICA = [
  ['      -- intrare cu preț → WAC. Dacă nu știm costul vechi, luăm prețul nou (ultimul cunoscut).\n' +
   '      IF v_cost_vechi IS NULL OR v_cant_veche <= 0 THEN\n' +
   '        v_cost_nou := NEW.pret_unitar;\n' +
   '      ELSE\n',
   '      -- intrare cu preț → WAC. 20270325b: o poziție CU cantitate și cu costul necunoscut (NULL) rămâne cu costul necunoscut - prețul noii\n' +
   '      -- intrări nu se întinde peste cantitatea veche (100 buc fără cost + 1 buc la 50 lei nu fac 5.050 lei); costul îl pune omul în Magazie.\n' +
   '      -- Poziția goală (cantitate <= 0) ia prețul noii intrări, ca până acum.\n' +
   '      IF v_cant_veche <= 0 THEN\n' +
   '        v_cost_nou := NEW.pret_unitar;\n' +
   '      ELSIF v_cost_vechi IS NULL THEN\n' +
   '        v_cost_nou := NULL;\n' +
   '      ELSE\n'],
  ['    ELSE\n' +
   '      -- ieșire sau intrare fără preț → cost_mediu neschimbat\n' +
   '      UPDATE public.stocuri\n' +
   '         SET cantitate = cantitate + NEW.delta, um = COALESCE(um, NEW.um), updated_at = now()\n' +
   '       WHERE id = v_id;\n' +
   '    END IF;\n',
   "    ELSIF NEW.delta > 0 AND NEW.tip IN ('transfer_in', 'intrare_achizitie') THEN\n" +
   '      -- 20270325b: transfer FĂRĂ preț = costul sursei era necunoscut; intrare din comandă FĂRĂ preț = valoarea mărfii e necunoscută.\n' +
   '      -- Cantitatea primită are cost necunoscut, deci și media destinației devine necunoscută (10 buc la 20 lei + 1 buc fără cost nu fac\n' +
   '      -- 220 lei cunoscuți; transportul direct nu mai duce un cost "cunoscut" spre proiect); costul îl pune omul în Magazie.\n' +
   '      -- Ajustarea fără preț (corecție de cantitate) păstrează costul, ca până acum.\n' +
   '      UPDATE public.stocuri\n' +
   '         SET cantitate = cantitate + NEW.delta, cost_mediu = NULL, um = COALESCE(um, NEW.um), updated_at = now()\n' +
   '       WHERE id = v_id;\n' +
   '    ELSE\n' +
   '      -- ieșire sau intrare fără preț → cost_mediu neschimbat\n' +
   '      UPDATE public.stocuri\n' +
   '         SET cantitate = cantitate + NEW.delta, um = COALESCE(um, NEW.um), updated_at = now()\n' +
   '       WHERE id = v_id;\n' +
   '    END IF;\n'],
]
export function corpAplicaNou(azi = corpAplicaAzi()) {
  let s = azi
  for (const [a, b] of INLOCUIRI_APLICA) {
    const n = s.split(a).length - 1
    if (n !== 1) throw new Error(`inlocuirea nu apare exact o data (${n}): ${a.slice(0, 60)}`)
    s = s.replace(a, () => b)
  }
  return s
}
export const DEF_TRG_APLICA = 'CREATE TRIGGER trg_stocuri_aplica_miscare AFTER INSERT ON stocuri_miscari FOR EACH ROW EXECUTE FUNCTION fn_stocuri_aplica_miscare()'

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  { const a = corpAplicaAzi(), n = corpAplicaNou(a)
    console.log('fn_stocuri_aplica_miscare azi', md5(a), a.length, md5(a) === MD5_APLICA_AZI ? '= MD5_APLICA_AZI' : '!= MD5_APLICA_AZI (fixtura schimbata?)', '(c_aplica_azi, 20270325b)')
    console.log('fn_stocuri_aplica_miscare nou', md5(n), n.length, '(c_aplica_nou, 20270325b)')
    try { const c = corpDin(F_MIG_B, ANTET_APLICA_OR, '$function$'); console.log('corpul din migrarea 325b     ', md5(c), c.length, md5(c) === md5(n) ? '= nou' : '!= nou') } catch (e) { console.log('(migrarea 325b inca nu exista)', e.message) }
    try { const r = corpDin(F_REV_B, ANTET_APLICA_OR, '$function$'); console.log('revenirea 325b pune corpul   ', md5(r), r.length, md5(r) === md5(a) ? '= azi' : '!= azi') } catch (e) { console.log('(revenirea 325b inca nu exista)', e.message) } }
  const v = corpStocAzi(), n = corpStocNou(v)
  console.log('fn_cf_intra_stoc azi (320)  ', md5(v), v.length, md5(v) === MD5_STOC_AZI ? '= MD5_STOC_AZI' : '!= MD5_STOC_AZI (fixtura 320 schimbata?)', '(c_stoc_azi)')
  console.log('fn_cf_intra_stoc nou        ', md5(n), n.length, '(c_stoc_nou)')
  try { const c = corpDin(F_MIG, ANTET_STOC_OR + ' RETURNS jsonb'); console.log('corpul din migrare          ', md5(c), c.length, md5(c) === md5(n) ? '= nou' : '!= nou') } catch (e) { console.log('(migrarea inca nu exista)', e.message) }
  try { const r = corpDin(F_REV, ANTET_STOC_OR + ' RETURNS jsonb'); console.log('revenirea pune corpul       ', md5(r), r.length, md5(r) === md5(v) ? '= azi' : '!= azi') } catch (e) { console.log('(revenirea inca nu exista)', e.message) }
  try { const d = corpDovada(); console.log('fn_cf_curs_dovada_intern    ', md5(d), d.length, '(c_dovada_nou)') } catch (e) { console.log('(dovada inca nu exista)', e.message) }
  try { const r = corpRegula(); console.log('fn_cf_curs_regula_intern    ', md5(r), r.length, '(c_regula)') } catch (e) { console.log('(regula inca nu exista)', e.message) }
  try { const t = corpTrigger(); console.log('fn_cf_curs_valuta           ', md5(t), t.length, '(c_trigger)') } catch (e) { console.log('(trigger-ul inca nu exista)', e.message) }
  try { const p = corpProtejata(); console.log('fn_cfl_receptionata_protejata', md5(p), p.length, '(c_protejata)') } catch (e) { console.log('(protectia liniilor inca nu exista)', e.message) }
  try { const p = corpPrag(); console.log('fn_cfl_prag_aprobare        ', md5(p), p.length, '(c_prag)') } catch (e) { console.log('(pragul liniilor inca nu exista)', e.message) }
  console.log('fn_acces_achizitii_scriere  ', md5(corpAccesScriere()), '(c_acces_scriere, 20270320a)')
  console.log('fn_acces_achizitii_modul    ', md5(corpAccesModul()), '(c_acces_modul, 20270320a)')
  console.log('fn_acces_identitate_proprie ', md5(corpIdentitate()), '(c_identitate, 20270320a)')
}
