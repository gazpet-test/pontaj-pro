// 20270326a / 20270326b - corpurile functiilor atinse de salvarea comenzii pe server si de valoarea in lei a returului anulat, cu amprentele lor,
// derivate din surse (fara BD):
//   node scripts/achizitii/20270326a_corpuri.mjs          -> afiseaza md5-urile (constantele din migrari / reveniri / probele pe clona)
// Sursele corpurilor "de azi" (productie): 20270325a pentru fn_cfl_prag_aprobare (textul migrarii, acelasi md5 ca postconditia ei);
// 20270110a pentru fn_cf_intentie_reia_intern / fn_cf_intentie_inchide_intern / fn_cf_retur_inregistreaza / fn_cf_retur_anuleaza / fn_cfl_protectie
// (textul migrarii aplicate, verbatim; scheletul 320 le copiaza identic); scheletul 20270110a pentru functiile cererilor interne
// (fn_cf_touch_updated / fn_cfl_automatch / fn_cfl_sync_cereri / fn_cf_sync_cereri / fn_cerere_rollup_status, copiate verbatim din export).
// Corpurile NOI ale functiilor rescrise = corpul de azi + inlocuiri NUMARATE (fiecare exact o data); restul ramane verbatim.
// Folosit de supabase/tests/20270326a_achizitii_comanda_server.test.js (leaga constantele de surse) si de proba PGlite.
import { readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { resolve, dirname } from 'node:path'
import { corpDin, corpPrag as corpPrag325, F_MIG as F_MIG_325A, F_SCHELET_320, ANTET_PRAG, SIG_PRAG, DEF_TRG_PRAG } from './20270325a_corpuri.mjs'

const RAD = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')
export const md5 = s => createHash('md5').update(s, 'utf8').digest('hex')
export { corpDin, F_MIG_325A, F_SCHELET_320, ANTET_PRAG, SIG_PRAG, DEF_TRG_PRAG }

export const NUME = '20270326a_achizitii_comanda_salvare_server'
export const F_MIG = `supabase/migrations/${NUME}.sql`
export const F_REV = `supabase/revenire/${NUME}_ROLLBACK.sql`
export const F_CLONA = `supabase/tests/${NUME}_clona.sql`
export const F_CONC = `supabase/tests/${NUME}_concurenta.sh`
export const F_TEST = 'supabase/tests/20270326a_achizitii_comanda_server.test.js'
export const F_PGLITE = 'scripts/pglite/test_achizitii_comanda_server_local.mjs'
export const F_MIG_110 = 'supabase/migrations/20270110a_achizitii_retur_furnizor.sql'
export const F_SCHELET_110 = 'supabase/tests/20270110a_achizitii_retur_furnizor_schelet.sql'

export const NUME_B = '20270326b_achizitii_retur_valoare_lei'
export const F_MIG_B = `supabase/migrations/${NUME_B}.sql`
export const F_REV_B = `supabase/revenire/${NUME_B}_ROLLBACK.sql`
export const F_CLONA_B = `supabase/tests/${NUME_B}_clona.sql`

// ---- functia noua: salvarea comenzii (antet + repere + legatura cu cererea interna) intr-o tranzactie ---------------------------------------
export const SIG_SALVEAZA = 'public.fn_cf_salveaza(uuid, bigint, timestamp with time zone, jsonb, jsonb, text)'
export const ANTET_SALVEAZA = "CREATE FUNCTION public.fn_cf_salveaza(p_cheie uuid, p_comanda_id bigint, p_versiune timestamptz, p_antet jsonb, p_linii jsonb, p_mod text DEFAULT 'salveaza') RETURNS jsonb"
export const ATR_SALVEAZA = "p_cheie uuid, p_comanda_id bigint, p_versiune timestamp with time zone, p_antet jsonb, p_linii jsonb, p_mod text DEFAULT 'salveaza'::text|jsonb|f|u|f|100|0"
export const corpSalveaza = () => corpDin(F_MIG, ANTET_SALVEAZA)

// ---- plasa pragului pe linii (20270325a): corpul de azi + O inlocuire numarata (iesirea pe calea functiei de salvare) ------------------------
export const MD5_PRAG_AZI = '08d6c52eff15a1e659bf248ad9cf63ba'
export const corpPragAzi = () => corpPrag325()
export const ANTET_PRAG_OR = 'CREATE OR REPLACE FUNCTION public.fn_cfl_prag_aprobare() RETURNS trigger'
export const INLOCUIRI_PRAG = [
  ['DECLARE\n  v_cf public.comenzi_furnizor; v_lei boolean; v_delta numeric; v_total numeric; v_lei_total numeric;\nBEGIN\n',
   'DECLARE\n  v_cf public.comenzi_furnizor; v_lei boolean; v_delta numeric; v_total numeric; v_lei_total numeric;\n' +
   '  -- 20270326a: lantul apelului (stiva serverului), ca sa deosebim calea functiei de salvare de scrierile directe\n' +
   '  v_lant text;\n' +
   'BEGIN\n' +
   '  -- 20270326a: pe calea functiei de salvare (fn_cf_salveaza) pragul se judeca O DATA, pe totalul FINAL al comenzii, in functie; aici ramane\n' +
   '  -- doar plasa pentru scrierile directe pe linii (client vechi / alte cai). Calea se citeste din stiva serverului (nu dintr-un marcaj sau\n' +
   '  -- parametru), ancorata la ambele capete: acest trigger <- instructiunea SQL a functiei <- fn_cf_salveaza (semnatura exacta) <- nimic\n' +
   '  -- (functia e chemata direct de client). Instructiunile functiei de salvare nu contin ghilimele duble, deci cadrul lor se inchide exact la\n' +
   '  -- ghilimeaua lui. Adancimea 1 = trigger-ul pornit chiar de acea instructiune, nu dintr-un alt trigger.\n' +
   '  GET DIAGNOSTICS v_lant = PG_CONTEXT;\n' +
   '  IF pg_trigger_depth() = 1\n' +
   "     AND (v_lant ~ ('^PL/pgSQL function (public\\.)?fn_cfl_prag_aprobare\\(\\) line [0-9]+ at GET DIAGNOSTICS' || chr(10)\n" +
   "                    || 'SQL statement ' || chr(34) || '[^' || chr(34) || ']*' || chr(34) || chr(10)\n" +
   "                    || 'PL/pgSQL function (public\\.)?fn_cf_salveaza\\(uuid,bigint,timestamp with time zone,jsonb,jsonb,text\\) line [0-9]+ at SQL statement$')) IS TRUE THEN\n" +
   '    RETURN NULL;\n' +
   '  END IF;\n'],
  // r5 (jak, filele vechi): o comanda pe care plasa nu o judeca (ciorna / in aprobare / telefonica) nu mai e luata NOWAIT - altfel un client
  // vechi care sterge reperele ciornei si le reinsereaza (cereri separate) ramanea fara repere cand altcineva tinea antetul (55P03 la INSERT).
  // Statusul se citeste intai fara lock; pe o comanda nejudecata, FOR SHARE CU asteptare (ca fn_cfl_protectie, 20270110a), apoi recitit: tinut
  // pana la final, statusul nu se mai schimba sub scriere; daca intre timp a devenit judecata, se continua pe calea de azi (NOWAIT + pragul).
  ['  SELECT c.* INTO v_cf FROM public.comenzi_furnizor c WHERE c.id = NEW.comanda_furnizor_id FOR NO KEY UPDATE NOWAIT;\n',
   '  -- 20270326a r5: comanda nejudecata (ciorna / in aprobare / telefonica) = fara NOWAIT: FOR SHARE cu asteptare, recitita, apoi iesire\n' +
   '  SELECT c.* INTO v_cf FROM public.comenzi_furnizor c WHERE c.id = NEW.comanda_furnizor_id;\n' +
   "  IF FOUND AND (v_cf.status NOT IN ('emisa', 'in_tranzit', 'ajunsa', 'receptionata', 'in_stoc') OR coalesce(v_cf.fara_formular, false)) IS TRUE THEN\n" +
   '    SELECT c.* INTO v_cf FROM public.comenzi_furnizor c WHERE c.id = NEW.comanda_furnizor_id FOR SHARE;\n' +
   "    IF (v_cf.status NOT IN ('emisa', 'in_tranzit', 'ajunsa', 'receptionata', 'in_stoc') OR coalesce(v_cf.fara_formular, false)) IS TRUE THEN\n" +
   '      RETURN NULL;\n' +
   '    END IF;\n' +
   '  END IF;\n' +
   '  SELECT c.* INTO v_cf FROM public.comenzi_furnizor c WHERE c.id = NEW.comanda_furnizor_id FOR NO KEY UPDATE NOWAIT;\n'],
]
export function corpPragNou(azi = corpPragAzi()) {
  let s = azi
  for (const [a, b] of INLOCUIRI_PRAG) {
    const n = s.split(a).length - 1
    if (n !== 1) throw new Error(`inlocuirea nu apare exact o data (${n}): ${a.slice(0, 60)}`)
    s = s.replace(a, () => b)
  }
  return s
}

// ---- dependente 20270110a (corp exact in preflight): jurnalul intentiilor, dreptul, dovada, protectia liniilor ---------------------------------
export const ANTET_REIA = 'CREATE FUNCTION public.fn_cf_intentie_reia_intern(p_cheie uuid, p_rpc text, p_payload jsonb) RETURNS jsonb'
export const ANTET_INCHIDE = 'CREATE FUNCTION public.fn_cf_intentie_inchide_intern(p_cheie uuid, p_rpc text, p_payload jsonb, p_rezultat jsonb) RETURNS void'
export const ANTET_DREPT = 'CREATE FUNCTION public.fn_cf_drept_achizitii_intern(p_uid uuid) RETURNS boolean'
export const ANTET_DOVADA_RECEPTIE = 'CREATE FUNCTION public.fn_cf_dovada_receptie_intern(p_l public.comenzi_furnizor_linii, p_cf public.comenzi_furnizor) RETURNS boolean'
export const ANTET_PROTECTIE = 'CREATE FUNCTION public.fn_cfl_protectie() RETURNS trigger'
export const SIG_REIA = 'public.fn_cf_intentie_reia_intern(uuid, text, jsonb)'
export const SIG_INCHIDE = 'public.fn_cf_intentie_inchide_intern(uuid, text, jsonb, jsonb)'
export const SIG_DREPT = 'public.fn_cf_drept_achizitii_intern(uuid)'
export const SIG_DOVADA_RECEPTIE = 'public.fn_cf_dovada_receptie_intern(public.comenzi_furnizor_linii, public.comenzi_furnizor)'
export const SIG_PROTECTIE = 'public.fn_cfl_protectie()'
export const corpReia = () => corpDin(F_MIG_110, ANTET_REIA)
export const corpInchide = () => corpDin(F_MIG_110, ANTET_INCHIDE)
export const corpDrept = () => corpDin(F_MIG_110, ANTET_DREPT)
export const corpDovadaReceptie = () => corpDin(F_MIG_110, ANTET_DOVADA_RECEPTIE)
export const corpProtectie = () => corpDin(F_MIG_110, ANTET_PROTECTIE)

// functiile cererilor interne (productie, dinaintea 20270110a; copiate verbatim in scheletul 20270110a, delimitator $$)
export const ANTET_TOUCH = 'CREATE FUNCTION public.fn_cf_touch_updated() RETURNS trigger'
export const ANTET_AUTOMATCH = 'CREATE FUNCTION public.fn_cfl_automatch() RETURNS trigger'
export const ANTET_CFL_SYNC = 'CREATE FUNCTION public.fn_cfl_sync_cereri() RETURNS trigger'
export const ANTET_CF_SYNC = 'CREATE FUNCTION public.fn_cf_sync_cereri() RETURNS trigger'
export const ANTET_ROLLUP = 'CREATE FUNCTION public.fn_cerere_rollup_status(p_cerere_id bigint) RETURNS void'
export const SIG_TOUCH = 'public.fn_cf_touch_updated()'
export const SIG_AUTOMATCH = 'public.fn_cfl_automatch()'
export const SIG_CFL_SYNC = 'public.fn_cfl_sync_cereri()'
export const SIG_CF_SYNC = 'public.fn_cf_sync_cereri()'
export const SIG_ROLLUP = 'public.fn_cerere_rollup_status(bigint)'
export const corpTouch = () => corpDin(F_SCHELET_110, ANTET_TOUCH, '$$')
export const corpAutomatch = () => corpDin(F_SCHELET_110, ANTET_AUTOMATCH, '$$')
export const corpCflSync = () => corpDin(F_SCHELET_110, ANTET_CFL_SYNC, '$$')
export const corpCfSync = () => corpDin(F_SCHELET_110, ANTET_CF_SYNC, '$$')
export const corpRollup = () => corpDin(F_SCHELET_110, ANTET_ROLLUP, '$$')
// numarul comenzii (functie creata direct in BD, fara corp in repo): amprenta inregistrata de 20261209a (lista functiilor 'exclus')
export const MD5_NEXT_NUMAR = 'b3161bc54a9f57c42b2b75b1c6896b44'
export const SIG_NEXT_NUMAR = 'public.fn_next_numar_comanda_furnizor(bigint)'

// definitiile exacte ale trigger-elor cerute de preflight (pg_get_triggerdef fara "public.")
export const DEF_TRG_TOUCH = 'CREATE TRIGGER tg_cf_touch BEFORE UPDATE ON comenzi_furnizor FOR EACH ROW EXECUTE FUNCTION fn_cf_touch_updated()'
export const DEF_TRG_CF_SYNC = 'CREATE TRIGGER trg_cf_sync_cereri AFTER UPDATE OF status ON comenzi_furnizor FOR EACH ROW EXECUTE FUNCTION fn_cf_sync_cereri()'
export const DEF_TRG_AUTOMATCH = 'CREATE TRIGGER trg_cfl_automatch BEFORE INSERT ON comenzi_furnizor_linii FOR EACH ROW EXECUTE FUNCTION fn_cfl_automatch()'
export const DEF_TRG_PROTECTIE = 'CREATE TRIGGER trg_cfl_protectie BEFORE INSERT OR UPDATE ON comenzi_furnizor_linii FOR EACH ROW EXECUTE FUNCTION fn_cfl_protectie()'
export const DEF_TRG_CFL_SYNC = 'CREATE TRIGGER trg_cfl_sync_cereri AFTER INSERT OR DELETE OR UPDATE OF comanda_linie_id ON comenzi_furnizor_linii FOR EACH ROW EXECUTE FUNCTION fn_cfl_sync_cereri()'
// CHECK-ul jurnalului intentiilor: azi (20270110a) si dupa 20270326a (+ fn_cf_salveaza), in forma pg_get_constraintdef
const RPC_110 = ['fn_cf_receptie_adauga', 'fn_cf_intra_stoc', 'fn_cf_retur_inregistreaza', 'fn_cf_retur_anuleaza', 'fn_cf_retur_inchide_fara_inlocuire', 'fn_cf_reconciliaza_linie']
const checkRpc = lista => `CHECK ((rpc = ANY (ARRAY[${lista.map(x => `'${x}'::text`).join(', ')}])))`
export const CHECK_RPC_AZI = checkRpc(RPC_110)
export const CHECK_RPC_NOU = checkRpc([...RPC_110, 'fn_cf_salveaza'])

// ---- 20270326b: valoarea in lei a returului (P1.4): miscarea returului poarta costul mediu, anularea pune la loc aceeasi valoare -------------
export const SIG_RETUR = 'public.fn_cf_retur_inregistreaza(uuid, bigint, numeric, numeric, text, bigint, text, text, boolean)'
export const SIG_ANULEAZA = 'public.fn_cf_retur_anuleaza(uuid, bigint, text)'
// antetul e pe doua randuri in 20270110a (fisier cu CRLF): se cauta doar primul rand
export const ANTET_RETUR = 'CREATE FUNCTION public.fn_cf_retur_inregistreaza(p_cheie uuid, p_linie_id bigint, p_cantitate numeric, p_din_stoc numeric, p_locatie_tip text,'
export const ANTET_ANULEAZA = 'CREATE FUNCTION public.fn_cf_retur_anuleaza(p_cheie uuid, p_retur_id bigint, p_motiv text) RETURNS jsonb'
export const ANTET_RETUR_OR = ANTET_RETUR.replace('CREATE FUNCTION', 'CREATE OR REPLACE FUNCTION')
export const ANTET_ANULEAZA_OR = ANTET_ANULEAZA.replace('CREATE FUNCTION', 'CREATE OR REPLACE FUNCTION')
export const ATR_RETUR = 'p_cheie uuid, p_linie_id bigint, p_cantitate numeric, p_din_stoc numeric, p_locatie_tip text, p_locatie_id bigint, p_motiv text, p_pv_path text, p_asteapta_inlocuire boolean|jsonb|f|u|f|100|0'
export const ATR_ANULEAZA = 'p_cheie uuid, p_retur_id bigint, p_motiv text|jsonb|f|u|f|100|0'
export const corpReturAzi = () => corpDin(F_MIG_110, ANTET_RETUR)
export const corpAnuleazaAzi = () => corpDin(F_MIG_110, ANTET_ANULEAZA)
export const INLOCUIRI_RETUR = [
  ['  v_loc_ok boolean; v_stoc numeric; v_min numeric; v_max numeric; v_din numeric; v_id bigint; v_mid bigint;\n',
   '  v_loc_ok boolean; v_stoc numeric; v_min numeric; v_max numeric; v_din numeric; v_id bigint; v_mid bigint;\n' +
   '  -- 20270326b: costul mediu in LEI al pozitiei de stoc in clipa returului (NULL = necunoscut): valoarea marfii care pleaca, pusa pe miscare\n' +
   '  v_cost numeric;\n'],
  ['    v_stoc := public.fn_stoc_blocheaza(p_locatie_tip, p_locatie_id, v_l.denumire);\n',
   '    v_stoc := public.fn_stoc_blocheaza(p_locatie_tip, p_locatie_id, v_l.denumire);\n' +
   '    -- 20270326b: pozitia e blocata (FOR UPDATE, in fn_stoc_blocheaza); costul ei mediu de acum e valoarea in lei a marfii returnate\n' +
   '    SELECT s.cost_mediu INTO v_cost FROM public.stocuri s\n' +
   '     WHERE s.locatie_tip = p_locatie_tip AND s.locatie_id IS NOT DISTINCT FROM p_locatie_id AND s.material_denumire = v_l.denumire;\n'],
  ["    INSERT INTO public.stocuri_miscari (locatie_tip, locatie_id, material_denumire, um, delta, tip, motiv, ref_tip, ref_id, created_by)\n" +
   "    VALUES (p_locatie_tip, p_locatie_id, v_l.denumire, v_l.um, -v_din, 'retur_furnizor', 'Retur la furnizor, comanda ' || v_cf.numar_comanda || ': ' || btrim(p_motiv),\n" +
   "            'comanda_furnizor_retur', v_id, v_uid)\n",
   "    -- 20270326b: miscarea returului poarta costul mediu in lei de la plecare (anularea pune la loc aceeasi valoare, nu costul de atunci)\n" +
   "    INSERT INTO public.stocuri_miscari (locatie_tip, locatie_id, material_denumire, um, delta, tip, motiv, ref_tip, ref_id, created_by, pret_unitar)\n" +
   "    VALUES (p_locatie_tip, p_locatie_id, v_l.denumire, v_l.um, -v_din, 'retur_furnizor', 'Retur la furnizor, comanda ' || v_cf.numar_comanda || ': ' || btrim(p_motiv),\n" +
   "            'comanda_furnizor_retur', v_id, v_uid, v_cost)\n"],
]
export const INLOCUIRI_ANULEAZA = [
  ['  v_t public.comenzi_furnizor_retururi; v_id bigint; v_mid bigint; v_numar text;\n',
   '  v_t public.comenzi_furnizor_retururi; v_id bigint; v_mid bigint; v_numar text;\n' +
   '  -- 20270326b: valoarea in LEI pe bucata a marfii puse la loc = costul memorat pe miscarea returului; fara el (retur dinaintea migrarii sau\n' +
   '  -- din pozitie cu cost necunoscut) NULL = anularea intra fara pret, exact ca azi (costul mediu de acum ramane; r4: retururile vechi nu se reevalueaza)\n' +
   '  v_pret_lei numeric;\n'],
  ['  SELECT c.numar_comanda INTO v_numar FROM public.comenzi_furnizor c WHERE c.id = v_t.comanda_furnizor_id;\n',
   '  SELECT c.numar_comanda INTO v_numar FROM public.comenzi_furnizor c WHERE c.id = v_t.comanda_furnizor_id;\n' +
   '  -- 20270326b: costul in lei memorat pe miscarea returului; lipsa lui = NULL (comportamentul de azi: intrare fara pret, costul mediu neschimbat)\n' +
   '  SELECT m.pret_unitar INTO v_pret_lei FROM public.stocuri_miscari m WHERE m.id = v_t.stoc_miscare_id;\n'],
  ["    INSERT INTO public.stocuri_miscari (locatie_tip, locatie_id, material_denumire, um, delta, tip, motiv, ref_tip, ref_id, created_by)\n" +
   "    VALUES (v_t.locatie_tip, v_t.locatie_id, v_t.denumire, v_t.um, v_t.din_stoc, 'retur_furnizor_anulare',\n" +
   "            'Anulare retur la furnizor, comanda ' || v_numar || ': ' || btrim(p_motiv), 'comanda_furnizor_retur', v_id, v_uid)\n",
   "    -- 20270326b: marfa pusa la loc intra cu valoarea ei in lei (costul mediu o recalculeaza trigger-ul stocului din acest pret)\n" +
   "    INSERT INTO public.stocuri_miscari (locatie_tip, locatie_id, material_denumire, um, delta, tip, motiv, ref_tip, ref_id, created_by, pret_unitar)\n" +
   "    VALUES (v_t.locatie_tip, v_t.locatie_id, v_t.denumire, v_t.um, v_t.din_stoc, 'retur_furnizor_anulare',\n" +
   "            'Anulare retur la furnizor, comanda ' || v_numar || ': ' || btrim(p_motiv), 'comanda_furnizor_retur', v_id, v_uid, v_pret_lei)\n"],
]
function aplicaInlocuiri(azi, inlocuiri) {
  let s = azi
  for (const [a, b] of inlocuiri) {
    const n = s.split(a).length - 1
    if (n !== 1) throw new Error(`inlocuirea nu apare exact o data (${n}): ${a.slice(0, 70)}`)
    s = s.replace(a, () => b)
  }
  return s
}
export const corpReturNou = (azi = corpReturAzi()) => aplicaInlocuiri(azi, INLOCUIRI_RETUR)
export const corpAnuleazaNou = (azi = corpAnuleazaAzi()) => aplicaInlocuiri(azi, INLOCUIRI_ANULEAZA)

// nota = text sau functie (corp) => text, evaluata doar daca corpul exista
const arata = (eticheta, f, nota = '') => {
  try { const c = f(); console.log(eticheta.padEnd(34), md5(c), String(c.length).padStart(6), typeof nota === 'function' ? nota(c) : nota) }
  catch (e) { console.log(eticheta.padEnd(34), '(lipseste)', e.message) }
}
const egalCu = (asteptat, da, nu) => c => md5(c) === asteptat ? da : nu
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  console.log('--- 20270326a ---')
  arata('fn_cfl_prag_aprobare azi (325a)', corpPragAzi, egalCu(MD5_PRAG_AZI, '= MD5_PRAG_AZI (c_prag_azi)', '!= MD5_PRAG_AZI (325a schimbata?)'))
  arata('fn_cfl_prag_aprobare nou', corpPragNou, '(c_prag_nou)')
  arata('  corpul din migrare 326a', () => corpDin(F_MIG, ANTET_PRAG_OR), egalCu(md5(corpPragNou()), '= nou', '!= nou'))
  arata('  revenirea 326a pune corpul', () => corpDin(F_REV, ANTET_PRAG_OR), egalCu(MD5_PRAG_AZI, '= azi', '!= azi'))
  arata('fn_cf_salveaza', corpSalveaza, '(c_salveaza)')
  arata('fn_cf_intentie_reia_intern', corpReia, '(c_reia)')
  arata('fn_cf_intentie_inchide_intern', corpInchide, '(c_inchide)')
  arata('fn_cf_drept_achizitii_intern', corpDrept, '(c_drept)')
  arata('fn_cf_dovada_receptie_intern', corpDovadaReceptie, '(c_dovada)')
  arata('fn_cfl_protectie', corpProtectie, '(c_protectie)')
  arata('fn_cf_touch_updated', corpTouch, '(c_touch)')
  arata('fn_cfl_automatch', corpAutomatch, '(c_automatch)')
  arata('fn_cfl_sync_cereri', corpCflSync, '(c_cfl_sync)')
  arata('fn_cf_sync_cereri', corpCfSync, '(c_cf_sync)')
  arata('fn_cerere_rollup_status', corpRollup, '(c_rollup)')
  console.log('fn_next_numar_comanda_furnizor'.padEnd(34), MD5_NEXT_NUMAR, '(c_numar, din 20261209a)')
  console.log('--- 20270326b ---')
  arata('fn_cf_retur_inregistreaza azi', corpReturAzi, '(c_retur_azi)')
  arata('fn_cf_retur_inregistreaza nou', corpReturNou, '(c_retur_nou)')
  arata('  corpul din migrare 326b', () => corpDin(F_MIG_B, ANTET_RETUR_OR), egalCu(md5(corpReturNou()), '= nou', '!= nou'))
  arata('  revenirea 326b pune corpul', () => corpDin(F_REV_B, ANTET_RETUR_OR), egalCu(md5(corpReturAzi()), '= azi', '!= azi'))
  arata('fn_cf_retur_anuleaza azi', corpAnuleazaAzi, '(c_anuleaza_azi)')
  arata('fn_cf_retur_anuleaza nou', corpAnuleazaNou, '(c_anuleaza_nou)')
  arata('  corpul din migrare 326b', () => corpDin(F_MIG_B, ANTET_ANULEAZA_OR), egalCu(md5(corpAnuleazaNou()), '= nou', '!= nou'))
  arata('  revenirea 326b pune corpul', () => corpDin(F_REV_B, ANTET_ANULEAZA_OR), egalCu(md5(corpAnuleazaAzi()), '= azi', '!= azi'))
}
