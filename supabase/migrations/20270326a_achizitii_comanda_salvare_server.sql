-- Version 20270326100000. NEAPLICAT. Runner: scripts/livrare_migrare.sh (plafonul standard; marcajul gazpet.livrare_migrare legat de txid).
-- 20270326a - Achizitii: salvarea comenzii furnizor pe SERVER, atomic (antet + repere + legatura cu cererea interna intr-o tranzactie), cu
--   versiune verificata sub lock si cheie de intentie (docs/achizitii/SALVARE_COMANDA_SERVER.md, propunerea B; review r63 pe PR #1527 r4 /
--   #1540 r5; temelia pentru cursul in euro). Se aplica DUPA 20270325a (pragul pe linii, cursul) si 20270325b.
-- Fapte (azi): formularul comenzii scrie din browser 3-4 cereri separate (antet cu CAS, DELETE linii, INSERT linii), fara tranzactie: intre ele
--   raman ferestre (linie legata de cerere cu cantitatea redusa; comanda pe proiectul B cu cererea proiectului A; ciorna fara linii dupa un
--   refuz NOWAIT al pragului pe o linie; pragul judecat pe rand - 8/8/8 -> 7/11/6 refuzat pe starea intermediara 7/11/8 = 2.600 lei).
-- Ce face (o tranzactie; o deschide runner-ul, fisierul nu are BEGIN / COMMIT):
--   1. public.fn_cf_salveaza(p_cheie uuid, p_comanda_id bigint, p_versiune timestamptz, p_antet jsonb, p_linii jsonb, p_mod text) RETURNS jsonb
--      (DEFINER postgres, search_path public, pg_temp; EXECUTE doar authenticated + proprietar; fara SQL dinamic, fara ghilimele duble in corp):
--      p_mod = 'salveaza' (formularul: antetul din lista alba + TOATA lista reperelor; p_comanda_id NULL = creare, numarul prin
--      fn_next_numar_comanda_furnizor, status draft sau - doar telefonica, fara_formular = true - emisa), 'linii' (panourile "Modifica repere" /
--      "Termene": doar reperele existente - cantitate / observatii / termen / stergere - si, optional, termenul general), 'emite' (draft /
--      in_aprobare -> emisa, cu data si PDF-ul; reperele nu se schimba). Identitatea = auth.uid() (NULL = 42501), dreptul = fn_cf_drept_achizitii_intern
--      (acelasi predicat ca politicile cf_creare / cf_stergere din 20270320a: formularul rescrie liniile, deci are nevoie de dreptul de scriere;
--      viewer-ul = 42501), dreptul pe tinta = comanda (proiectul ei) si cererile interne referite, care trebuie sa fie ale aceluiasi proiect.
--      Cheia de intentie (L04 / L05): jurnalul comenzi_furnizor_intentii prin fn_cf_intentie_reia_intern / _inchide_intern (20270110a), hash pe
--      TOTI parametrii; aceeasi cheie = acelasi rezultat (reluat = true), fara a doua scriere; alta incarcatura = CF_CHEIE_ALTI_PARAMETRI.
--      VERSIUNEA = comenzi_furnizor.updated_at (tg_cf_touch il pune la ORICE scriere pe antet; functia scrie MEREU antetul, deci orice salvare
--      prin ea il misca) + pe fiecare reper existent valorile CITITE de ecran (denumire, um, cantitate, pret, termen, observatii, legatura) si
--      multimea id-urilor (toate reperele de azi trebuie sa fie in lista: pastrate sau sterse). Orice diferenta sub lock = raspuns
--      {ok:false, conflict:true, versiune, status, linii:[starea curenta]} FARA nicio scriere si FARA inchiderea intentiei (ecranul pastreaza
--      valorile omului, arata diferenta pe id-ul liniei si retrimite ca intentie NOUA). Un rand VECHI sters direct (client vechi) nu misca
--      antetul, dar lipseste din multime -> tot conflict (de aceea nu e nevoie de trigger pe linii care sa bata antetul; un astfel de trigger
--      ar intra in deadlock cu RPC-urile 20270110a care tin comanda FOR SHARE si scriu linia).
--      Regulile legaturii cu cererea interna (r63 #1527 r4), in functie: un reper legat (comanda_linie_id) nu-si schimba materialul / UM-ul
--      (CF_LEGATURA_MATERIAL), cantitatea lui nu scade sub cea ceruta (CF_LEGATURA_CANTITATE: altfel receptia "finalizeaza" cererea cu
--      jumatate), comanda nu se muta pe alt proiect cat are repere legate (CF_LEGATURA_PROIECT) si nu-si schimba felul materiale / servicii
--      (CF_LEGATURA_SERVICII); desprinderea e EXPLICITA pe reper (desprinde = true, confirmata de om), in aceeasi intentie; o legatura noua
--      (comanda_linie_id dat) cere linia cererii din acelasi proiect, cerere neanulata, acelasi material, cantitate >= ceruta
--      (CF_LEGATURA_INVALIDA); stergerea unui reper legat e permisa (rollup-ul cererii o vede). Potrivirea automata (trg_cfl_automatch) ramane
--      pe reperele noi fara legatura, ca azi. Reperele cu dovada de receptie nu-si schimba materialul / UM-ul / cantitatea
--      (CF_MATERIAL_RECEPTIONAT) si nu se sterg (CF_LINIE_RECEPTIONATA) - aceleasi reguli ca plasele din 20270110a / 20270325a.
--      PRAGUL de aprobare (2.500 lei, decizia owner-ului 12.06.2026) se judeca O DATA, pe totalul FINAL al comenzii (dupa toate scrierile), pe
--      numeric, rotunjit la bani: round(total_lei, 2) >= 2500 fara aprobare completa = CF_PRAG_APROBARE, cand comanda e / devine emisa si
--      formala si (e emitere, e trecere telefonica -> formala sau valoarea in lei CRESTE fata de cea dinainte; cu cursul lipsa pe o comanda
--      veche, cresterea se judeca in moneda ei); in valuta fara curs: emiterea / formalizarea / cresterea = CF_CURS_LIPSA. Ciornele si comenzile
--      telefonice nu se judeca. 8/8/8 -> 7/11/6 trece (totalul final e acelasi); emiterea unei comenzi de 2.600 lei fara aprobare = refuz.
--      (15 x 32,80 + 8) x 5 = exact 2.500 pe numeric; ecranul rotunjeste la bani la fel (src/achizitiiCurs.js).
--      Ordinea lock-urilor (L06), in comentariu si in cod: 0 cheia intentiei (advisory, in fn_cf_intentie_reia_intern) -> lock_timeout 5 s ->
--      1 LOCK TABLE comenzi_furnizor ROW EXCLUSIVE -> 2 LOCK TABLE comenzi_furnizor_linii ROW EXCLUSIVE -> 3 randul comenzii FOR UPDATE (fara
--      NOWAIT: a doua salvare ASTEAPTA prima si apoi vede versiunea noua = conflict curat) -> 3b aprobarile comenzii ORDER BY id FOR SHARE (r4)
--      -> 4 reperele ORDER BY id FOR UPDATE -> 5 cererile
--      interne atinse (comenzi FOR NO KEY UPDATE NOWAIT, apoi comanda_linii FOR SHARE NOWAIT, ambele ORDER BY id; alt modul: ultimele, NOWAIT,
--      ocupat = 55P03, nimic scris) -> dreptul -> validari -> scrieri. RPC-urile 20270110a iau comanda FOR SHARE apoi linia FOR UPDATE (parinte
--      -> copil, aceeasi ordine); trigger-ul pragului pe linii (scrieri directe) ia parintele NOWAIT (pica imediat, nu asteapta) doar pe o
--      comanda judecata (emisa si mai departe); pe ciorna / in aprobare / telefonica ia FOR SHARE cu asteptare (r5, ca fn_cfl_protectie).
--      PRAGUL se judeca INAINTE de orice scriere, pe totalul FINAL adunat din reperele trimise (cele pastrate cu valorile noi + cele noi; la
--      emitere, fara repere trimise, totalul de azi), iar dupa scrieri functia verifica ca totalul ramas in baza e exact cel judecat (CF_INTERN).
--      ORDINEA SCRIERILOR: la editare intai reperele existente (DELETE, un singur UPDATE pentru toate cele schimbate), apoi antetul (versiunea),
--      apoi reperele NOI (un singur INSERT); la creare antetul intai (id-ul). Reperele noi dupa antet (review jak r1, P1): potrivirea automata
--      (trg_cfl_automatch, productie) citeste proiectul din antet, deci leaga reperul nou de o cerere a proiectului FINAL, nu a celui vechi;
--      liniile de cerere pe care le poate alege sunt blocate la pasul 5, iar dupa INSERT functia verifica legaturile pe proiectul final
--      (CF_INTERN). Regula 5 din trigger-ul antetului (fn_cf_curs_regula_intern, 20270325a) vede reperele pastrate x antetul nou: un total cel
--      mult egal cu cel final (cantitati / preturi >= 0), deci refuza cel mult ce ar fi refuzat si pe reperele finale (refuzul care se vede e
--      al functiei, dat mai devreme). La conflict raspunsul aduce si antetul curent (ecranul nu retrimite peste el). Trigger-ul pragului pe linii
--      (fn_cfl_prag_aprobare) iese pe calea functiei (pct. 2) - altfel ar judeca starea de dupa fiecare instructiune (7/11/8), pe rand.
--   2. public.fn_cfl_prag_aprobare(): CREATE OR REPLACE cu corpul 20270325a (verificat pe md5) + DOUA inlocuiri numarate; a doua (r5, review
--      jak pe filele vechi): pe o comanda nejudecata (ciorna / in aprobare / telefonica) parintele nu mai e luat NOWAIT - un client vechi care
--      sterge reperele ciornei si le reinsereaza (cereri separate) ar fi ramas fara repere cand altcineva tinea antetul (55P03 la INSERT, iar
--      pe main inserarea doar astepta); statusul se citeste fara lock, apoi FOR SHARE cu asteptare (acelasi lock ca fn_cfl_protectie) si
--      recitit: nejudecata = iesire, judecata intre timp = calea de azi (NOWAIT + pragul). Prima inlocuire
--      (scripts/achizitii/20270326a_corpuri.mjs, INLOCUIRI_PRAG): la inceput, daca stiva serverului (GET DIAGNOSTICS PG_CONTEXT, ancorata la
--      ambele capete: acest trigger <- instructiunea SQL <- fn_cf_salveaza cu semnatura exacta <- nimic, si pg_trigger_depth() = 1) arata calea
--      functiei de salvare, trigger-ul iese fara judecata: pragul e judecat o data, in functie, pe totalul final, iar NOWAIT-ul lui nu mai e pe
--      calea functiei (comanda e oricum tinuta FOR UPDATE de aceeasi tranzactie). Pentru scrierile directe pe linii (client vechi, alte cai)
--      ramane plasa de azi (pe comenzile judecate neschimbata; vezi a doua inlocuire). Niciun marcaj / parametru / GUC: calea nu se poate imita din client (o instructiune PostgREST nu apare
--      in stiva; functia cu acest nume exista deja; actiunile FK / regulile nu lasa cadru PL, deci nu pot potrivi tiparul ancorat).
--      Oid / trigger / ACL neschimbate.
--   3. comenzi_furnizor_intentii_rpc_check: CHECK-ul jurnalului (20270110a, text exact verificat) primeste si 'fn_cf_salveaza' (DROP + ADD,
--      ACCESS EXCLUSIVE pe jurnal; tabelul e mic, fara alte dependente).
-- NU face: nicio scriere de date; nicio schimbare de politici / drepturi pe tabele / alte functii; drepturile directe ale clientului pe
--   comenzi_furnizor_linii raman (tranzitie: ecranele vechi deschise); retragerea lor = migrare separata, dupa deploy (L-salvari).
-- Fisa de securitate a-e: (a) nu citeste continut extern; (b) scrie comenzi_furnizor / comenzi_furnizor_linii (ca ecranul azi, intr-o
--   tranzactie) si jurnalul intentiilor; nu trimite nimic, nu atinge bani / drepturi; (c) DEFINER postgres - RLS-ul comenzii e sarit, de aceea
--   dreptul (acelasi predicat ca politicile), identitatea (emisa_de / confirmare_juridica_de = auth.uid(), niciodata din parametri) si tintele
--   se verifica in functie; (d) EXECUTE doar authenticated (anon / service_role / PUBLIC nu); (e) nicio actiune fara om (salvarea e a omului).
-- Dependente (L15, amprente pe md5(replace(prosrc, chr(13), ''))): 20270325a aplicata (fn_cfl_prag_aprobare, fn_cf_curs_regula_intern,
--   fn_cf_curs_valuta, fn_cfl_receptionata_protejata + trigger-ele lor), 20270110a (jurnalul intentiilor: reia / inchide, dreptul, dovada,
--   protectia liniilor + trigger), functiile cererilor interne din productie (touch, automatch, sync x2, rollup + trigger-ele lor; corpurile
--   din scheletul 20270110a = exportul productiei), fn_next_numar_comanda_furnizor(bigint) (DEFINER, amprenta din 20261209a), CHECK-ul
--   jurnalului (text exact), coloanele citite / scrise (tip exact), lista statusurilor. Revenirea 20270325a refuza cat timp 20270326a e
--   aplicata (corpul fn_cfl_prag_aprobare difera): se revine intai 20270326a.
-- Revenire: supabase/revenire/20270326a_achizitii_comanda_salvare_server_ROLLBACK.sql (scoate functia, pune la loc corpul 20270325a verbatim,
--   CHECK-ul vechi daca jurnalul n-are inca randuri fn_cf_salveaza - altfel il lasa extins si spune; nu e revenire exacta de schema in acest
--   caz, dar reaplicarea trece si pastreaza istoricul: preflight-ul accepta si CHECK-ul extins). Proba pe clona:
--   supabase/tests/20270326a_achizitii_comanda_salvare_server_clona.sql + _concurenta.sh (doua sesiuni). Proba locala PGlite:
--   scripts/pglite/test_achizitii_comanda_server_local.mjs.
-- IZO_PORTI: neatins - doar Achizitii (comenzi_furnizor, comenzi_furnizor_linii, jurnalul intentiilor; citiri pe comenzi / comanda_linii);
--   fara izo / executie_*, fara SQL dinamic, fara storage
-- Poarta Izometriei (clona 28.12.2026, varful a4e661a2: PORTI_ROSII_NOI la 326a): corpul fn_cf_salveaza avea set_config pentru lock_timeout =
--   samanta "mutator de cale" a lui fn_izo_porti_lipsa (corp cu set_config / search_path), propagata la fn_cfl_prag_aprobare (o numeste, pentru
--   stiva) si, prin fn_cf_curs_regula_intern (comentariul ei o numeste), la fn_cf_curs_valuta -> cele doua trigger-e = invocari implicite
--   neanalizate. Reparat la sursa: plafonul de asteptare e SET LOCAL lock_timeout (acelasi efect ca forma veche cu is_local: aceeasi valoare,
--   pana la finalul tranzactiei; ca in 20270302d); niciun corp nou nu mai contine samanta; poarta nu e schimbata, nicio exceptie.
--   Proba: scripts/pglite/test_achizitii_comanda_server_local.mjs t7 (poarta reala inainte / dupa fiecare pas, reveniri, reaplicare).
-- Runda 4 (review r63 pe #1541, 28.12.2026), in functie:
--   a. lista goala: o salvare care ar lasa fara repere o comanda care are repere = CF_FARA_LINII; singura exceptie = modul linii cu
--      goleste_confirmat = true (stergerea ULTIMULUI reper, confirmata explicit de om in ecran); formularul nu poate goli comanda.
--   b. emiterea comenzii aprobate: modul dedicat emite_aprobare (doar din in_aprobare, aprobare completa); dreptul = dreptul general SAU randul
--      apelantului (auth.uid()) din comenzi_furnizor_aprobari al ACESTEI comenzi, aprobat; aprobarile se blocheaza FOR SHARE dupa randul comenzii
--      (L06: comanda -> aprobari -> repere -> cereri). Fara drept general intentia se inchide direct in jurnal (fn_cf_intentie_inchide_intern
--      cere dreptul general), dupa reverificarea randului aprobatorului. Celelalte moduri: neschimbat (dreptul general).
--   c. confirmarea juridica: identitatea / data = auth.uid() / now() la prima confirmare, la reconfirmarea explicita
--      (confirmare_juridica_reconfirmata) si la ORICE schimbare de furnizor / contract; furnizorul schimbat fara confirmare = confirmarea cade.
--   d. regulile legaturii pe reperele care raman legate de ACEEASI linie de cerere judeca doar ce se schimba (material / UM daca se schimba,
--      cantitatea daca scade, proiectul daca se muta comanda): termenul / observatiile / pretul se schimba pe orice reper existent.
-- Runda 5 (review r63 pe #1541 r4, 28.12.2026), in functie:
--   e. reper primit PARTIAL: cantitatea comandata se corecteaza (10 comandate, 4 primite -> 8), ca pe main, dar nu sub cantitatea primita plus
--      inlocuirile asteptate din retururile deschise (CF_CANTITATE_SUB_PRIMIT); materialul / UM-ul raman blocate; fara cantitatea primita pe
--      reper (dovada doar pe comanda) = CF_MATERIAL_RECEPTIONAT, ca azi. Citeste comenzi_furnizor_retururi (coloanele in preflight).
--   f. o legatura NOUA cu o linie de cerere deja repartizata altei comenzi active (sau de doua ori in aceeasi comanda) = CF_LEGATURA_REPARTIZATA,
--      cu numarul comenzii care o tine (comanda telefonica reluata dupa ce un coleg a repartizat reperul); sub lock-ul cererii de la pasul 5.
--      La EMITERE (emite / emite_aprobare) se judeca toate legaturile comenzii, nu doar cele noi (review Jakarinos r1).
--   g. conditia de instalare, verificata de preflight sub lock: 0 randuri in comenzi_furnizor_retururi si 0 comenzi draft in valuta; altfel
--      migrarea refuza (nimic schimbat); retururile istorice si ciornele in valuta ale ecranului vechi se rezolva procedural inainte.
DO $garda$ BEGIN
  IF current_user IS DISTINCT FROM 'postgres'
     OR current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270326a_achizitii_comanda_salvare_server:' || txid_current() THEN
    RAISE EXCEPTION '20270326a: garda start invalida';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_db_role_setting s, unnest(s.setconfig) c WHERE lower(c) LIKE 'gazpet.livrare_migrare=%') THEN
    RAISE EXCEPTION '20270326a: armare persistenta refuzata';
  END IF;
  IF current_setting('transaction_isolation') IS DISTINCT FROM 'read committed' THEN
    RAISE EXCEPTION '20270326a: necesita READ COMMITTED';
  END IF;
  PERFORM set_config('lock_timeout', '2000ms', true);
END $garda$;
SET LOCAL search_path = public, pg_temp;
-- L06: intai comenzile (conditia de instalare pe date, r5), apoi liniile (corpul trigger-ului lor se schimba; nicio scriere directa cat se
-- schimba), apoi retururile (conditia de instalare), apoi jurnalul (ALTER TABLE), apoi catalogul; ordinea RPC-urilor existente (comanda ->
-- repere -> retururi). Un lock ocupat peste 2 s = migrarea pica, nimic schimbat.
LOCK TABLE public.comenzi_furnizor IN SHARE MODE;
LOCK TABLE public.comenzi_furnizor_linii IN SHARE ROW EXCLUSIVE MODE;
LOCK TABLE public.comenzi_furnizor_retururi IN SHARE MODE;
LOCK TABLE public.comenzi_furnizor_intentii IN ACCESS EXCLUSIVE MODE;

DO $pre$
DECLARE
  -- C_PRE inceput (md5 pe prosrc fara CR; scripts/achizitii/20270326a_corpuri.mjs)
  c_prag_azi CONSTANT text := '08d6c52eff15a1e659bf248ad9cf63ba';
  c_regula CONSTANT text := 'b462aa23431f9694df6e8a73a05ba62c';
  c_trigger CONSTANT text := '90665117ef929c062df26142c7596f9a';
  c_protejata CONSTANT text := 'ce11d70238bb442f9b183954700fdc92';
  c_reia CONSTANT text := '27beea114f11a4d92fcfcece210d6d4b';
  c_inchide CONSTANT text := '85f52e87bdcb1476bbe46abf452efcf9';
  c_drept CONSTANT text := '4199571f0ae2403ff4ee871358b8ec7f';
  c_dovada CONSTANT text := 'ded162f2b6bdfd5db27635108b96568d';
  c_protectie CONSTANT text := 'cdad11340a85d9b15197ef8e30fdf3cf';
  c_touch CONSTANT text := '6fce9e428a2c64a161492b8d31e9491d';
  c_automatch CONSTANT text := 'cf167608e329c87b294e5e76102dfe02';
  c_cfl_sync CONSTANT text := '800ff2655c3b5cd2e971cd86a99b5bf1';
  c_cf_sync CONSTANT text := 'eb08f2a7d01e091d1c03b3de5382537f';
  c_rollup CONSTANT text := 'ed06d5aa3bc5f5977a393c50a007b010';
  c_numar CONSTANT text := 'b3161bc54a9f57c42b2b75b1c6896b44';
  -- C_PRE sfarsit
  c_trg_prag CONSTANT text := 'CREATE TRIGGER trg_cfl_prag_aprobare AFTER INSERT OR UPDATE OF cantitate, pret_unitar, comanda_furnizor_id ON comenzi_furnizor_linii FOR EACH ROW EXECUTE FUNCTION fn_cfl_prag_aprobare()';
  c_trg_curs CONSTANT text := 'CREATE TRIGGER trg_cf_curs_valuta BEFORE INSERT OR UPDATE ON comenzi_furnizor FOR EACH ROW EXECUTE FUNCTION fn_cf_curs_valuta()';
  c_trg_protejata CONSTANT text := 'CREATE TRIGGER trg_cfl_receptionata_protejata BEFORE DELETE ON comenzi_furnizor_linii FOR EACH ROW EXECUTE FUNCTION fn_cfl_receptionata_protejata()';
  c_trg_touch CONSTANT text := 'CREATE TRIGGER tg_cf_touch BEFORE UPDATE ON comenzi_furnizor FOR EACH ROW EXECUTE FUNCTION fn_cf_touch_updated()';
  c_trg_cf_sync CONSTANT text := 'CREATE TRIGGER trg_cf_sync_cereri AFTER UPDATE OF status ON comenzi_furnizor FOR EACH ROW EXECUTE FUNCTION fn_cf_sync_cereri()';
  c_trg_automatch CONSTANT text := 'CREATE TRIGGER trg_cfl_automatch BEFORE INSERT ON comenzi_furnizor_linii FOR EACH ROW EXECUTE FUNCTION fn_cfl_automatch()';
  c_trg_protectie CONSTANT text := 'CREATE TRIGGER trg_cfl_protectie BEFORE INSERT OR UPDATE ON comenzi_furnizor_linii FOR EACH ROW EXECUTE FUNCTION fn_cfl_protectie()';
  c_trg_cfl_sync CONSTANT text := 'CREATE TRIGGER trg_cfl_sync_cereri AFTER INSERT OR DELETE OR UPDATE OF comanda_linie_id ON comenzi_furnizor_linii FOR EACH ROW EXECUTE FUNCTION fn_cfl_sync_cereri()';
  c_check_azi CONSTANT text := 'CHECK ((rpc = ANY (ARRAY[''fn_cf_receptie_adauga''::text, ''fn_cf_intra_stoc''::text, ''fn_cf_retur_inregistreaza''::text, ''fn_cf_retur_anuleaza''::text, ''fn_cf_retur_inchide_fara_inlocuire''::text, ''fn_cf_reconciliaza_linie''::text])))';
  c_check_extins CONSTANT text := 'CHECK ((rpc = ANY (ARRAY[''fn_cf_receptie_adauga''::text, ''fn_cf_intra_stoc''::text, ''fn_cf_retur_inregistreaza''::text, ''fn_cf_retur_anuleaza''::text, ''fn_cf_retur_inchide_fara_inlocuire''::text, ''fn_cf_reconciliaza_linie''::text, ''fn_cf_salveaza''::text])))';
  c_status_check CONSTANT text := 'CHECK ((status = ANY (ARRAY[''draft''::text, ''in_aprobare''::text, ''emisa''::text, ''in_tranzit''::text, ''ajunsa''::text, ''receptionata''::text, ''in_stoc''::text, ''anulata''::text, ''respinsa''::text])))';
  v_cf CONSTANT oid := 'public.comenzi_furnizor'::regclass;
  v_cfl CONSTANT oid := 'public.comenzi_furnizor_linii'::regclass;
  v_j CONSTANT oid := 'public.comenzi_furnizor_intentii'::regclass;
  v_prag oid := to_regprocedure('public.fn_cfl_prag_aprobare()');
  v text;
BEGIN
  IF v_prag IS NULL THEN
    RAISE EXCEPTION '20270326a: necesita 20270325a aplicata (fn_cfl_prag_aprobare lipseste) - nimic schimbat';
  END IF;
  -- 20270325a aplicata, exact: pragul pe linii (corpul de azi, care se rescrie), regula / trigger-ul cursului, protectia liniilor receptionate
  v := (SELECT string_agg(p.proname || '=' || md5(replace(p.prosrc, chr(13), '')) || ':' || p.prosecdef::text || ':' || p.provolatile::text || ':' || pg_get_userbyid(p.proowner)
                          || ':' || coalesce(p.proconfig::text, '-') || ':' || (SELECT string_agg(q.x, ',' ORDER BY q.x COLLATE "C") FROM (
                               SELECT (CASE WHEN a.grantee = 0 THEN 'PUBLIC' ELSE pg_get_userbyid(a.grantee)::text END) || '|' || a.privilege_type AS x
                                 FROM aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a) q), ' ' ORDER BY p.proname COLLATE "C")
          FROM pg_proc p WHERE p.oid IN (v_prag, to_regprocedure('public.fn_cf_curs_regula_intern(text, public.comenzi_furnizor, public.comenzi_furnizor, uuid, boolean)'),
                                         to_regprocedure('public.fn_cf_curs_valuta()'), to_regprocedure('public.fn_cfl_receptionata_protejata()')));
  IF v IS DISTINCT FROM 'fn_cf_curs_regula_intern=' || c_regula || ':true:s:postgres:{"search_path=public, pg_temp"}:authenticated|EXECUTE,postgres|EXECUTE,service_role|EXECUTE'
                     || ' fn_cf_curs_valuta=' || c_trigger || ':false:v:postgres:{"search_path=public, pg_temp"}:postgres|EXECUTE'
                     || ' fn_cfl_prag_aprobare=' || c_prag_azi || ':true:v:postgres:{"search_path=public, pg_temp"}:postgres|EXECUTE'
                     || ' fn_cfl_receptionata_protejata=' || c_protejata || ':true:v:postgres:{"search_path=public, pg_temp"}:postgres|EXECUTE'
     OR (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname = 'fn_cfl_prag_aprobare') <> 1
     OR NOT EXISTS (SELECT 1 FROM pg_proc p WHERE p.oid = v_prag AND p.prokind = 'f' AND p.prorettype = 'trigger'::regtype AND NOT p.proisstrict AND p.pronargs = 0
                      AND p.prolang = (SELECT oid FROM pg_language WHERE lanname = 'plpgsql'))
     OR NOT EXISTS (SELECT 1 FROM pg_attribute a WHERE a.attrelid = v_cf AND a.attname = 'curs_ron' AND NOT a.attisdropped)
     OR NOT EXISTS (SELECT 1 FROM pg_attribute a WHERE a.attrelid = v_cf AND a.attname = 'curs_inghetat_la' AND NOT a.attisdropped) THEN
    RAISE EXCEPTION '20270326a: necesita 20270325a aplicata (fn_cfl_prag_aprobare / fn_cf_curs_regula_intern / fn_cf_curs_valuta / fn_cfl_receptionata_protejata cu corpul exact, coloanele cursului) - nimic schimbat: %', coalesce(v, 'NULL');
  END IF;
  -- trigger-ele 20270325a: definitii exacte, active; pragul pe linii folosit de UN singur trigger
  IF NOT EXISTS (SELECT 1 FROM pg_trigger t WHERE t.tgrelid = v_cfl AND t.tgname = 'trg_cfl_prag_aprobare' AND NOT t.tgisinternal AND t.tgfoid = v_prag
                   AND t.tgtype = 21 AND t.tgenabled = 'O' AND t.tgqual IS NULL AND t.tgnargs = 0 AND (SELECT count(*) FROM unnest(t.tgattr)) = 3
                   AND regexp_replace(pg_get_triggerdef(t.oid), 'public\.', '', 'g') = c_trg_prag)
     OR (SELECT count(*) FROM pg_trigger t WHERE NOT t.tgisinternal AND t.tgfoid = v_prag) <> 1
     OR NOT EXISTS (SELECT 1 FROM pg_trigger t WHERE t.tgrelid = v_cf AND t.tgname = 'trg_cf_curs_valuta' AND NOT t.tgisinternal AND t.tgtype = 23 AND t.tgenabled = 'O'
                      AND regexp_replace(pg_get_triggerdef(t.oid), 'public\.', '', 'g') = c_trg_curs)
     OR NOT EXISTS (SELECT 1 FROM pg_trigger t WHERE t.tgrelid = v_cfl AND t.tgname = 'trg_cfl_receptionata_protejata' AND NOT t.tgisinternal AND t.tgtype = 11 AND t.tgenabled = 'O'
                      AND regexp_replace(pg_get_triggerdef(t.oid), 'public\.', '', 'g') = c_trg_protejata) THEN
    RAISE EXCEPTION '20270326a: trigger-ele 20270325a (trg_cfl_prag_aprobare / trg_cf_curs_valuta / trg_cfl_receptionata_protejata) nu sunt cele livrate sau nu sunt active - nimic schimbat';
  END IF;
  -- 20270110a: jurnalul intentiilor (reia / inchide), dreptul, dovada, protectia liniilor - corp exact, DEFINER, proprietar postgres, fara drept pentru clienti
  v := (SELECT string_agg(p.proname || '=' || md5(replace(p.prosrc, chr(13), '')) || ':' || p.prosecdef::text || ':' || pg_get_userbyid(p.proowner)
                          || ':' || (SELECT string_agg(q.x, ',' ORDER BY q.x COLLATE "C") FROM (
                               SELECT (CASE WHEN a.grantee = 0 THEN 'PUBLIC' ELSE pg_get_userbyid(a.grantee)::text END) || '|' || a.privilege_type AS x
                                 FROM aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a) q), ' ' ORDER BY p.proname COLLATE "C")
          FROM pg_proc p WHERE p.oid IN (to_regprocedure('public.fn_cf_intentie_reia_intern(uuid, text, jsonb)'), to_regprocedure('public.fn_cf_intentie_inchide_intern(uuid, text, jsonb, jsonb)'),
                                         to_regprocedure('public.fn_cf_drept_achizitii_intern(uuid)'),
                                         to_regprocedure('public.fn_cf_dovada_receptie_intern(public.comenzi_furnizor_linii, public.comenzi_furnizor)'),
                                         to_regprocedure('public.fn_cfl_protectie()')));
  IF v IS DISTINCT FROM 'fn_cf_dovada_receptie_intern=' || c_dovada || ':true:postgres:postgres|EXECUTE fn_cf_drept_achizitii_intern=' || c_drept || ':true:postgres:postgres|EXECUTE'
                     || ' fn_cf_intentie_inchide_intern=' || c_inchide || ':true:postgres:postgres|EXECUTE fn_cf_intentie_reia_intern=' || c_reia || ':true:postgres:postgres|EXECUTE'
                     || ' fn_cfl_protectie=' || c_protectie || ':true:postgres:postgres|EXECUTE' THEN
    RAISE EXCEPTION '20270326a: necesita 20270110a (jurnalul intentiilor, dreptul, dovada, protectia liniilor cu corpul exact si fara drept pentru clienti) - nimic schimbat: %', coalesce(v, 'NULL');
  END IF;
  -- functiile cererilor interne (productie) si numarul comenzii: corp exact, DEFINER, proprietar postgres
  v := (SELECT string_agg(p.proname || '=' || md5(replace(p.prosrc, chr(13), '')) || ':' || p.prosecdef::text || ':' || pg_get_userbyid(p.proowner), ' ' ORDER BY p.proname COLLATE "C")
          FROM pg_proc p WHERE p.oid IN (to_regprocedure('public.fn_cf_touch_updated()'), to_regprocedure('public.fn_cfl_automatch()'), to_regprocedure('public.fn_cfl_sync_cereri()'),
                                         to_regprocedure('public.fn_cf_sync_cereri()'), to_regprocedure('public.fn_cerere_rollup_status(bigint)'),
                                         to_regprocedure('public.fn_next_numar_comanda_furnizor(bigint)')));
  IF v IS DISTINCT FROM 'fn_cerere_rollup_status=' || c_rollup || ':true:postgres fn_cf_sync_cereri=' || c_cf_sync || ':true:postgres fn_cf_touch_updated=' || c_touch || ':true:postgres'
                     || ' fn_cfl_automatch=' || c_automatch || ':true:postgres fn_cfl_sync_cereri=' || c_cfl_sync || ':true:postgres fn_next_numar_comanda_furnizor=' || c_numar || ':true:postgres'
     OR NOT EXISTS (SELECT 1 FROM pg_proc p WHERE p.oid = to_regprocedure('public.fn_next_numar_comanda_furnizor(bigint)') AND p.prorettype = 'text'::regtype AND NOT p.proretset
                      AND p.proconfig = ARRAY['search_path=public, pg_temp']) THEN
    RAISE EXCEPTION '20270326a: functiile cererilor interne / numarul comenzii nu sunt cele din productie (corp / DEFINER / proprietar) - nimic schimbat: %', coalesce(v, 'NULL');
  END IF;
  -- trigger-ele cererilor interne si ale antetului: definitii exacte, active (versiunea = updated_at pus de tg_cf_touch la orice scriere pe antet)
  IF (SELECT string_agg(t.tgname || '=' || regexp_replace(pg_get_triggerdef(t.oid), 'public\.', '', 'g') || CASE WHEN t.tgenabled = 'O' THEN '' ELSE ':' || t.tgenabled::text END, ' ' ORDER BY t.tgname COLLATE "C")
        FROM pg_trigger t WHERE NOT t.tgisinternal AND ((t.tgrelid = v_cf AND t.tgname IN ('tg_cf_touch', 'trg_cf_sync_cereri'))
                                                       OR (t.tgrelid = v_cfl AND t.tgname IN ('trg_cfl_automatch', 'trg_cfl_protectie', 'trg_cfl_sync_cereri'))))
     IS DISTINCT FROM 'tg_cf_touch=' || c_trg_touch || ' trg_cf_sync_cereri=' || c_trg_cf_sync || ' trg_cfl_automatch=' || c_trg_automatch
                      || ' trg_cfl_protectie=' || c_trg_protectie || ' trg_cfl_sync_cereri=' || c_trg_cfl_sync THEN
    RAISE EXCEPTION '20270326a: trigger-ele tg_cf_touch / trg_cf_sync_cereri / trg_cfl_automatch / trg_cfl_protectie / trg_cfl_sync_cereri nu sunt cele din productie sau nu sunt active - nimic schimbat';
  END IF;
  -- jurnalul intentiilor: CHECK-ul rpc exact (20270110a), hash-ul, cheia primara. Dupa o revenire cu jurnalul folosit, CHECK-ul a ramas extins
  -- si randurile fn_cf_salveaza sunt istoric (revenirea nu le sterge): reaplicarea le pastreaza (aceleasi chei = aceleasi rezultate jurnalizate);
  -- randuri fn_cf_salveaza cu CHECK-ul vechi nu pot exista (CHECK-ul le-ar fi refuzat)
  IF (SELECT pg_get_constraintdef(k.oid) FROM pg_constraint k WHERE k.conrelid = v_j AND k.conname = 'comenzi_furnizor_intentii_rpc_check') IS DISTINCT FROM c_check_azi
        AND (SELECT pg_get_constraintdef(k.oid) FROM pg_constraint k WHERE k.conrelid = v_j AND k.conname = 'comenzi_furnizor_intentii_rpc_check') IS DISTINCT FROM c_check_extins
     OR (SELECT pg_get_constraintdef(k.oid) FROM pg_constraint k WHERE k.conrelid = v_j AND k.conname = 'comenzi_furnizor_intentii_hash_check') IS DISTINCT FROM 'CHECK ((payload_hash ~ ''^[0-9a-f]{32}$''::text))'
     OR (SELECT pg_get_constraintdef(k.oid) FROM pg_constraint k WHERE k.conrelid = v_j AND k.contype = 'p') IS DISTINCT FROM 'PRIMARY KEY (cheie)' THEN
    RAISE EXCEPTION '20270326a: jurnalul intentiilor (comenzi_furnizor_intentii: CHECK-ul rpc / hash / cheia) nu e cel din 20270110a - nimic schimbat';
  END IF;
  -- coloanele citite / scrise (tip exact) si lista statusurilor
  IF (SELECT string_agg(c.relname || '.' || a.attname || ':' || format_type(a.atttypid, a.atttypmod) || CASE WHEN a.attnotnull THEN '!' ELSE '' END,
                        ',' ORDER BY c.relname, a.attname)
        FROM pg_attribute a JOIN pg_class c ON c.oid = a.attrelid
       WHERE c.relnamespace = 'public'::regnamespace AND NOT a.attisdropped AND (c.relname, a.attname) IN (
             ('comenzi_furnizor', 'id'), ('comenzi_furnizor', 'numar_comanda'), ('comenzi_furnizor', 'proiect_id'), ('comenzi_furnizor', 'furnizor_id'),
             ('comenzi_furnizor', 'furnizor_contract_id'), ('comenzi_furnizor', 'persoana_contact'), ('comenzi_furnizor', 'telefon_contact'),
             ('comenzi_furnizor', 'livrare_tip'), ('comenzi_furnizor', 'livrare_site_id'), ('comenzi_furnizor', 'moneda'), ('comenzi_furnizor', 'curs_ron'),
             ('comenzi_furnizor', 'confirmare_juridica'), ('comenzi_furnizor', 'confirmare_juridica_de'), ('comenzi_furnizor', 'confirmare_juridica_la'),
             ('comenzi_furnizor', 'status'), ('comenzi_furnizor', 'data_emitere'), ('comenzi_furnizor', 'emisa_de'), ('comenzi_furnizor', 'emisa_la'),
             ('comenzi_furnizor', 'pdf_comanda_path'), ('comenzi_furnizor', 'receptie_mp_la'), ('comenzi_furnizor', 'receptie_achizitii_la'),
             ('comenzi_furnizor', 'observatii'), ('comenzi_furnizor', 'updated_at'), ('comenzi_furnizor', 'fara_formular'), ('comenzi_furnizor', 'data_livrare_estimata'),
             ('comenzi_furnizor', 'este_servicii'),
             ('comenzi_furnizor_linii', 'id'), ('comenzi_furnizor_linii', 'comanda_furnizor_id'), ('comenzi_furnizor_linii', 'comanda_linie_id'),
             ('comenzi_furnizor_linii', 'denumire'), ('comenzi_furnizor_linii', 'um'), ('comenzi_furnizor_linii', 'cantitate'), ('comenzi_furnizor_linii', 'pret_unitar'),
             ('comenzi_furnizor_linii', 'termen_livrare'), ('comenzi_furnizor_linii', 'observatii'), ('comenzi_furnizor_linii', 'display_order'),
             ('comenzi_furnizor_aprobari', 'comanda_furnizor_id'), ('comenzi_furnizor_aprobari', 'status'),
             ('comenzi_furnizor_aprobari', 'id'), ('comenzi_furnizor_aprobari', 'profile_id'),
             ('comenzi_furnizor_intentii', 'cheie'), ('comenzi_furnizor_intentii', 'rpc'), ('comenzi_furnizor_intentii', 'payload_hash'),
             ('comenzi_furnizor_intentii', 'autor'), ('comenzi_furnizor_intentii', 'rezultat'),
             ('comenzi_furnizor_retururi', 'linie_id'), ('comenzi_furnizor_retururi', 'tip'), ('comenzi_furnizor_retururi', 'asteapta_inlocuire'),
             ('comenzi_furnizor_retururi', 'inchis_fel'), ('comenzi_furnizor_retururi', 'cantitate'), ('comenzi_furnizor_retururi', 'cantitate_inlocuita'),
             ('comenzi_furnizor_retururi', 'cantitate_renuntata'),
             ('comenzi', 'id'), ('comenzi', 'proiect_id'), ('comenzi', 'status'),
             ('comanda_linii', 'id'), ('comanda_linii', 'comanda_id'), ('comanda_linii', 'denumire'), ('comanda_linii', 'um'), ('comanda_linii', 'cantitate')))
     IS DISTINCT FROM 'comanda_linii.cantitate:numeric(15,3)!,comanda_linii.comanda_id:bigint!,comanda_linii.denumire:text!,comanda_linii.id:bigint!,comanda_linii.um:text,'
       || 'comenzi.id:bigint!,comenzi.proiect_id:bigint,comenzi.status:text!,'
       || 'comenzi_furnizor.confirmare_juridica:boolean!,comenzi_furnizor.confirmare_juridica_de:uuid,comenzi_furnizor.confirmare_juridica_la:timestamp with time zone,'
       || 'comenzi_furnizor.curs_ron:numeric,comenzi_furnizor.data_emitere:date,comenzi_furnizor.data_livrare_estimata:date,comenzi_furnizor.emisa_de:uuid,'
       || 'comenzi_furnizor.emisa_la:timestamp with time zone,comenzi_furnizor.este_servicii:boolean!,comenzi_furnizor.fara_formular:boolean!,'
       || 'comenzi_furnizor.furnizor_contract_id:bigint,comenzi_furnizor.furnizor_id:bigint,comenzi_furnizor.id:bigint!,comenzi_furnizor.livrare_site_id:bigint,'
       || 'comenzi_furnizor.livrare_tip:text!,comenzi_furnizor.moneda:text!,comenzi_furnizor.numar_comanda:text!,comenzi_furnizor.observatii:text,'
       || 'comenzi_furnizor.pdf_comanda_path:text,comenzi_furnizor.persoana_contact:text,comenzi_furnizor.proiect_id:bigint,'
       || 'comenzi_furnizor.receptie_achizitii_la:timestamp with time zone,comenzi_furnizor.receptie_mp_la:timestamp with time zone,comenzi_furnizor.status:text!,'
       || 'comenzi_furnizor.telefon_contact:text,comenzi_furnizor.updated_at:timestamp with time zone!,'
       || 'comenzi_furnizor_aprobari.comanda_furnizor_id:bigint!,comenzi_furnizor_aprobari.id:bigint!,comenzi_furnizor_aprobari.profile_id:uuid!,comenzi_furnizor_aprobari.status:text!,'
       || 'comenzi_furnizor_intentii.autor:uuid!,comenzi_furnizor_intentii.cheie:uuid!,comenzi_furnizor_intentii.payload_hash:text!,'
       || 'comenzi_furnizor_intentii.rezultat:jsonb!,comenzi_furnizor_intentii.rpc:text!,'
       || 'comenzi_furnizor_linii.cantitate:numeric!,comenzi_furnizor_linii.comanda_furnizor_id:bigint!,comenzi_furnizor_linii.comanda_linie_id:bigint,'
       || 'comenzi_furnizor_linii.denumire:text!,comenzi_furnizor_linii.display_order:integer!,comenzi_furnizor_linii.id:bigint!,'
       || 'comenzi_furnizor_linii.observatii:text,comenzi_furnizor_linii.pret_unitar:numeric,comenzi_furnizor_linii.termen_livrare:date,comenzi_furnizor_linii.um:text,'
       || 'comenzi_furnizor_retururi.asteapta_inlocuire:boolean!,comenzi_furnizor_retururi.cantitate:numeric!,comenzi_furnizor_retururi.cantitate_inlocuita:numeric!,'
       || 'comenzi_furnizor_retururi.cantitate_renuntata:numeric!,comenzi_furnizor_retururi.inchis_fel:text,comenzi_furnizor_retururi.linie_id:bigint!,'
       || 'comenzi_furnizor_retururi.tip:text!' THEN
    RAISE EXCEPTION '20270326a: coloanele comenzi_furnizor / linii / aprobari / retururi / comenzi / comanda_linii nu sunt cele asteptate - nimic schimbat';
  END IF;
  IF (SELECT pg_get_constraintdef(k.oid) FROM pg_constraint k WHERE k.conrelid = v_cf AND k.conname = 'comenzi_furnizor_status_check') IS DISTINCT FROM c_status_check THEN
    RAISE EXCEPTION '20270326a: lista statusurilor comenzii (comenzi_furnizor_status_check) nu e cea asteptata - nimic schimbat';
  END IF;
  -- conditia de instalare pe date (r5, sub lock-urile de mai sus): niciun retur la furnizor si nicio comanda draft in valuta. Retururile
  -- istorice si ciornele in valuta scrise de ecranul vechi nu au fost judecate de regulile noi; se rezolva procedural INAINTE de instalare.
  IF EXISTS (SELECT 1 FROM public.comenzi_furnizor_retururi) THEN
    RAISE EXCEPTION '20270326a: exista retururi la furnizor (conditia de instalare: 0) - nimic schimbat';
  END IF;
  IF EXISTS (SELECT 1 FROM public.comenzi_furnizor c WHERE c.status = 'draft' AND upper(btrim(coalesce(c.moneda, ''))) NOT IN ('RON', 'LEI')) THEN
    RAISE EXCEPTION '20270326a: exista comenzi draft in valuta (conditia de instalare: 0) - nimic schimbat';
  END IF;
  -- obiectul nou nu exista inca (nume liber, oricare ar fi semnatura)
  IF EXISTS (SELECT 1 FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname = 'fn_cf_salveaza') THEN
    RAISE EXCEPTION '20270326a: o functie fn_cf_salveaza exista deja - nimic schimbat';
  END IF;
  -- fotografia INAINTE (postconditiile o compara): oid-ul pragului, restul functiilor din public, trigger-ele / politicile / drepturile celor doua tabele si ale jurnalului
  PERFORM set_config('gazpet.f326_prag_oid', v_prag::text, true);
  PERFORM set_config('gazpet.f326_alte', (SELECT 'f' || count(*) || ':' || coalesce(md5(string_agg(concat_ws(':', p.oid::regprocedure::text, md5(p.prosrc), p.prosecdef,
        coalesce(p.proconfig::text, '-'), coalesce(p.proacl::text, '-'), pg_get_userbyid(p.proowner), p.provolatile, p.prokind, p.proisstrict, p.proparallel,
        pg_get_function_arguments(p.oid)), ',' ORDER BY p.oid::regprocedure::text COLLATE "C")), '-')
        FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.oid <> v_prag), true);
  PERFORM set_config('gazpet.f326_tab', (SELECT string_agg(
        (SELECT 'p' || count(*) || ':' || coalesce(md5(string_agg(po.polname || ':' || po.polcmd::text || ':' || po.polpermissive::text || ':'
             || array_to_string(po.polroles, '+') || ':' || coalesce(pg_get_expr(po.polqual, po.polrelid), '-') || ':' || coalesce(pg_get_expr(po.polwithcheck, po.polrelid), '-'),
             ',' ORDER BY po.polname COLLATE "C")), '-') FROM pg_policy po WHERE po.polrelid = c.oid)
        || ' t' || (SELECT count(*) || ':' || coalesce(md5(string_agg(t.tgname || ':' || pg_get_triggerdef(t.oid) || ':' || t.tgenabled::text, ',' ORDER BY t.tgname COLLATE "C")), '-')
             FROM pg_trigger t WHERE t.tgrelid = c.oid AND NOT t.tgisinternal)
        || ' r' || coalesce(c.relacl::text, '-') || ':' || c.relrowsecurity::text || ':' || c.relforcerowsecurity::text
        || ' k' || (SELECT count(*) || ':' || coalesce(md5(string_agg(k.conname || ':' || pg_get_constraintdef(k.oid), ',' ORDER BY k.conname COLLATE "C")), '-')
             FROM pg_constraint k WHERE k.conrelid = c.oid AND NOT (c.oid = v_j AND k.conname = 'comenzi_furnizor_intentii_rpc_check')),
        ' | ' ORDER BY c.oid) FROM pg_class c WHERE c.oid IN (v_cf, v_cfl, v_j)), true);
END $pre$;

-- --- 1. Salvarea comenzii pe server -------------------------------------------------------------------------------------------------------------
-- (fara ghilimele duble in corp: instructiunile ei apar in stiva citita de fn_cfl_prag_aprobare; fara SQL dinamic)
CREATE FUNCTION public.fn_cf_salveaza(p_cheie uuid, p_comanda_id bigint, p_versiune timestamptz, p_antet jsonb, p_linii jsonb, p_mod text DEFAULT 'salveaza') RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$
DECLARE
  v_uid uuid := auth.uid(); v_payload jsonb; v_rez jsonb; v_mod text := coalesce(p_mod, 'salveaza');
  v_creare boolean := p_comanda_id IS NULL;
  v_cf public.comenzi_furnizor; v_n public.comenzi_furnizor; v_l public.comenzi_furnizor_linii;
  v_antet jsonb := coalesce(p_antet, '{}'::jsonb); v_chei_rele text[]; v_permise text[];
  j jsonb; v_ord int; v_id bigint; v_lid bigint;
  v_ids_azi bigint[]; v_ids_trimise bigint[] := ARRAY[]::bigint[]; v_sterse bigint[] := ARRAY[]::bigint[];
  v_upd jsonb := '[]'::jsonb; v_ins jsonb := '[]'::jsonb; v_el jsonb; v_citit jsonb;
  v_den text; v_um text; v_cant numeric; v_pret numeric; v_termen date; v_obs text; v_disp int; v_leg bigint; v_leg_noua bigint; v_desprinde boolean;
  v_leg_atinse bigint[] := ARRAY[]::bigint[]; v_cereri bigint[]; v_cl record; v_are_legate boolean := false;
  v_dovada boolean; v_conflict boolean := false;
  v_emisa_veche boolean; v_emisa_noua boolean; v_emitere boolean; v_formalizare boolean;
  v_lei_vechi boolean; v_lei_nou boolean; v_suma_veche numeric := 0; v_suma_noua numeric; v_suma_db numeric; v_lei_total numeric; v_lei_total_vechi numeric; v_crestere boolean;
  v_aprobata boolean; v_linii_rez jsonb;
  -- r4 (review r63 #1541): emiterea comenzii aprobate (modul emite_aprobare) e si a aprobatorului ei; dreptul general se tine minte
  v_emite boolean := coalesce(p_mod, 'salveaza') IN ('emite', 'emite_aprobare'); v_drept boolean; v_aprobator boolean := false;
  v_mutata boolean := false; v_furnizor_schimbat boolean := false; v_pastrate_leg bigint[] := ARRAY[]::bigint[]; v_schimba_mat boolean; v_scade boolean;
  -- r5 (review r63 pe #1541 r4): minimul cantitatii pe un reper primit partial; legaturile noi ale acestei salvari si comanda care tine deja linia cererii
  v_minim numeric; v_leg_noi bigint[] := ARRAY[]::bigint[]; v_alta text; v_leg_emise bigint[] := ARRAY[]::bigint[]; v_den_alta text;
BEGIN
  -- identitatea: doar din JWT (L08); modul cerut
  IF v_uid IS NULL THEN RAISE EXCEPTION 'CF_DREPT: operatie nepermisa' USING ERRCODE = '42501'; END IF;
  IF v_mod NOT IN ('salveaza', 'linii', 'emite', 'emite_aprobare') THEN
    RAISE EXCEPTION 'CF_MOD_INVALID: modul % nu exista (salveaza / linii / emite / emite_aprobare)', v_mod USING ERRCODE = 'P0001';
  END IF;
  -- 0. cheia intentiei: TOTI parametrii in hash; aceeasi cheie = acelasi rezultat (L04 / L05); ia si lock-ul consultativ pe cheie
  v_payload := jsonb_build_object('cheie', p_cheie, 'comanda_id', p_comanda_id, 'versiune', p_versiune, 'antet', p_antet, 'linii', p_linii, 'mod', v_mod);
  v_rez := public.fn_cf_intentie_reia_intern(p_cheie, 'fn_cf_salveaza', v_payload);
  IF v_rez IS NOT NULL THEN RETURN v_rez; END IF;
  -- forma incarcaturii (inaintea oricarui lock)
  IF jsonb_typeof(v_antet) IS DISTINCT FROM 'object' THEN
    RAISE EXCEPTION 'CF_ANTET_INVALID: antetul trebuie sa fie un obiect' USING ERRCODE = 'P0001';
  END IF;
  v_permise := CASE v_mod
    WHEN 'salveaza' THEN ARRAY['proiect_id', 'furnizor_id', 'furnizor_contract_id', 'persoana_contact', 'telefon_contact', 'livrare_tip', 'livrare_site_id',
                               'moneda', 'curs_ron', 'confirmare_juridica', 'confirmare_juridica_reconfirmata', 'este_servicii', 'observatii', 'fara_formular',
                               'data_livrare_estimata', 'data_emitere']
    WHEN 'linii' THEN ARRAY['data_livrare_estimata', 'goleste_confirmat']
    ELSE ARRAY['data_emitere', 'pdf_comanda_path'] END;
  SELECT array_agg(k ORDER BY k) INTO v_chei_rele FROM jsonb_object_keys(v_antet) k WHERE NOT (k = ANY (v_permise));
  IF v_chei_rele IS NOT NULL THEN
    RAISE EXCEPTION 'CF_ANTET_INVALID: campuri nepermise in modul %: %', v_mod, array_to_string(v_chei_rele, ', ') USING ERRCODE = 'P0001';
  END IF;
  IF p_linii IS NOT NULL AND jsonb_typeof(p_linii) IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'CF_LINII_INVALIDE: reperele trebuie sa fie o lista' USING ERRCODE = 'P0001';
  END IF;
  IF v_emite AND p_linii IS NOT NULL THEN
    RAISE EXCEPTION 'CF_LINII_INVALIDE: la emitere reperele nu se schimba' USING ERRCODE = 'P0001';
  END IF;
  IF v_creare AND (v_mod <> 'salveaza' OR p_linii IS NULL OR jsonb_array_length(p_linii) = 0) THEN
    RAISE EXCEPTION 'CF_FARA_LINII: o comanda noua se salveaza cu cel putin un reper' USING ERRCODE = 'P0001';
  END IF;
  -- formularul trimite MEREU lista reperelor (fara ea legaturile nu s-ar mai judeca fata de antetul nou, de ex. proiectul mutat)
  IF v_mod = 'salveaza' AND p_linii IS NULL THEN
    RAISE EXCEPTION 'CF_LINII_INVALIDE: salvarea formularului cere lista reperelor' USING ERRCODE = 'P0001';
  END IF;
  IF NOT v_creare AND p_versiune IS NULL THEN
    RAISE EXCEPTION 'CF_VERSIUNE_LIPSA: versiunea citita a comenzii lipseste; reincarcati pagina' USING ERRCODE = 'P0001';
  END IF;
  -- 1-2. lock-urile pe tabele (L06; inaintea randurilor, ca migrarile sa nu se intercaleze), apoi dreptul pe modul (acelasi predicat ca politicile).
  -- Plafonul de asteptare: SET LOCAL pe numele fix al parametrului, pana la finalul tranzactiei; calea de cautare a functiei nu se schimba
  SET LOCAL lock_timeout = '5000ms';
  LOCK TABLE public.comenzi_furnizor IN ROW EXCLUSIVE MODE;
  LOCK TABLE public.comenzi_furnizor_linii IN ROW EXCLUSIVE MODE;
  -- dreptul general (creare / procesare comenzi); fara el ramane doar emiterea comenzii aprobate de catre aprobatorul ei (verificata sub lock, mai jos)
  v_drept := coalesce(public.fn_cf_drept_achizitii_intern(v_uid), false);
  IF NOT v_drept AND v_mod <> 'emite_aprobare' THEN
    RAISE EXCEPTION 'CF_DREPT: operatie nepermisa' USING ERRCODE = '42501';
  END IF;
  -- 3-4. randul comenzii (FOR UPDATE, asteapta), aprobarile ei (ORDER BY id FOR SHARE: decizia unui aprobator nu se schimba cat se judeca
  -- pragul / emiterea) si reperele ei (ORDER BY id FOR UPDATE)
  IF NOT v_creare THEN
    SELECT c.* INTO v_cf FROM public.comenzi_furnizor c WHERE c.id = p_comanda_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'CF_COMANDA_INEXISTENTA: comanda nu mai exista; reincarcati pagina' USING ERRCODE = 'P0001'; END IF;
    PERFORM a.id FROM public.comenzi_furnizor_aprobari a WHERE a.comanda_furnizor_id = v_cf.id ORDER BY a.id FOR SHARE;
    -- emiterea comenzii aprobate: dreptul = dreptul general SAU randul aprobatorului (el insusi, aprobat) pe ACEASTA comanda (r4, P1)
    IF v_mod = 'emite_aprobare' AND NOT v_drept THEN
      v_aprobator := EXISTS (SELECT 1 FROM public.comenzi_furnizor_aprobari a WHERE a.comanda_furnizor_id = v_cf.id AND a.profile_id = v_uid AND a.status = 'aprobat');
      IF NOT v_aprobator THEN RAISE EXCEPTION 'CF_DREPT: operatie nepermisa' USING ERRCODE = '42501'; END IF;
    END IF;
    SELECT array_agg(l.id ORDER BY l.id) INTO v_ids_azi FROM (SELECT l.id FROM public.comenzi_furnizor_linii l WHERE l.comanda_furnizor_id = v_cf.id ORDER BY l.id FOR UPDATE) l;
    v_ids_azi := coalesce(v_ids_azi, ARRAY[]::bigint[]);
    SELECT coalesce(sum(coalesce(l.cantitate, 0) * coalesce(l.pret_unitar, 0)), 0) INTO v_suma_veche FROM public.comenzi_furnizor_linii l WHERE l.comanda_furnizor_id = v_cf.id;
    -- versiunea antetului sub lock: alta = conflict (raspuns cu starea curenta, nimic scris, intentia ramane deschisa)
    v_conflict := v_cf.updated_at IS DISTINCT FROM p_versiune;
    -- statusul permite operatia
    IF v_emite THEN
      IF v_cf.status NOT IN ('draft', 'in_aprobare') OR (v_mod = 'emite_aprobare' AND v_cf.status <> 'in_aprobare') THEN
        RAISE EXCEPTION 'CF_COMANDA_INVALIDA: comanda % nu se poate emite din statusul %', v_cf.numar_comanda, v_cf.status USING ERRCODE = 'P0001';
      END IF;
    ELSIF NOT (v_cf.status = 'draft' OR (v_cf.status IN ('emisa', 'in_tranzit', 'ajunsa') AND v_cf.receptie_mp_la IS NULL AND v_cf.receptie_achizitii_la IS NULL)) THEN
      RAISE EXCEPTION 'CF_COMANDA_INVALIDA: comanda % nu se mai modifica (status %, receptie %)', v_cf.numar_comanda, v_cf.status,
        CASE WHEN v_cf.receptie_mp_la IS NULL AND v_cf.receptie_achizitii_la IS NULL THEN 'nu' ELSE 'da' END USING ERRCODE = 'P0001';
    END IF;
  ELSE
    v_ids_azi := ARRAY[]::bigint[];
  END IF;
  -- antetul NOU = cel vechi (sau implicitele tabelului, la creare) + campurile trimise; identitatile le pune serverul
  v_n := v_cf;
  IF v_creare THEN
    v_n.livrare_tip := 'santier'; v_n.moneda := 'EUR'; v_n.confirmare_juridica := false; v_n.este_servicii := false; v_n.fara_formular := false; v_n.status := 'draft';
  END IF;
  IF v_antet ? 'proiect_id' THEN v_n.proiect_id := (v_antet ->> 'proiect_id')::bigint; END IF;
  IF v_antet ? 'furnizor_id' THEN v_n.furnizor_id := (v_antet ->> 'furnizor_id')::bigint; END IF;
  IF v_antet ? 'furnizor_contract_id' THEN v_n.furnizor_contract_id := (v_antet ->> 'furnizor_contract_id')::bigint; END IF;
  IF v_antet ? 'persoana_contact' THEN v_n.persoana_contact := nullif(btrim(v_antet ->> 'persoana_contact'), ''); END IF;
  IF v_antet ? 'telefon_contact' THEN v_n.telefon_contact := nullif(btrim(v_antet ->> 'telefon_contact'), ''); END IF;
  IF v_antet ? 'livrare_tip' THEN v_n.livrare_tip := coalesce(nullif(btrim(v_antet ->> 'livrare_tip'), ''), 'santier'); END IF;
  IF v_antet ? 'livrare_site_id' THEN v_n.livrare_site_id := (v_antet ->> 'livrare_site_id')::bigint; END IF;
  IF v_antet ? 'moneda' THEN v_n.moneda := coalesce(nullif(btrim(v_antet ->> 'moneda'), ''), v_n.moneda); END IF;
  IF v_antet ? 'curs_ron' THEN v_n.curs_ron := (v_antet ->> 'curs_ron')::numeric; END IF;
  IF v_antet ? 'este_servicii' THEN v_n.este_servicii := coalesce((v_antet ->> 'este_servicii')::boolean, false); END IF;
  IF v_antet ? 'observatii' THEN v_n.observatii := nullif(btrim(v_antet ->> 'observatii'), ''); END IF;
  IF v_antet ? 'fara_formular' THEN v_n.fara_formular := coalesce((v_antet ->> 'fara_formular')::boolean, false); END IF;
  IF v_antet ? 'data_livrare_estimata' THEN v_n.data_livrare_estimata := (v_antet ->> 'data_livrare_estimata')::date; END IF;
  IF v_antet ? 'data_emitere' THEN v_n.data_emitere := (v_antet ->> 'data_emitere')::date; END IF;
  -- confirmarea juridica (r4, P1): e a FURNIZORULUI de pe comanda; identitatea si data o pune serverul, din sesiune, la prima confirmare, la
  -- reconfirmarea explicita (bifa data din nou in formular) si la orice schimbare de furnizor / contract (B schimba furnizorul si confirma =
  -- confirmarea lui B, nu a lui A); furnizorul schimbat FARA confirmare noua = confirmarea veche cade (era pentru alt furnizor)
  v_furnizor_schimbat := NOT v_creare AND (v_n.furnizor_id IS DISTINCT FROM v_cf.furnizor_id OR v_n.furnizor_contract_id IS DISTINCT FROM v_cf.furnizor_contract_id);
  IF v_antet ? 'confirmare_juridica' THEN
    IF coalesce((v_antet ->> 'confirmare_juridica')::boolean, false) THEN
      IF v_creare OR NOT coalesce(v_cf.confirmare_juridica, false) OR v_furnizor_schimbat
         OR coalesce((v_antet ->> 'confirmare_juridica_reconfirmata')::boolean, false) THEN
        v_n.confirmare_juridica_de := v_uid; v_n.confirmare_juridica_la := now();
      END IF;
      v_n.confirmare_juridica := true;
    ELSE
      v_n.confirmare_juridica := false; v_n.confirmare_juridica_de := NULL; v_n.confirmare_juridica_la := NULL;
    END IF;
  ELSIF v_furnizor_schimbat THEN
    v_n.confirmare_juridica := false; v_n.confirmare_juridica_de := NULL; v_n.confirmare_juridica_la := NULL;
  END IF;
  v_mutata := NOT v_creare AND v_n.proiect_id IS DISTINCT FROM v_cf.proiect_id;
  IF v_n.livrare_tip <> 'santier' THEN v_n.livrare_site_id := NULL; END IF;
  IF v_creare AND coalesce(v_n.fara_formular, false) THEN
    -- comanda telefonica: se naste emisa, de cine o salveaza (cursul in valuta il cere trigger-ul antetului: CF_CURS_LIPSA)
    v_n.status := 'emisa'; v_n.emisa_de := v_uid; v_n.emisa_la := now(); v_n.data_emitere := coalesce(v_n.data_emitere, current_date);
  END IF;
  IF v_emite THEN
    v_n.status := 'emisa'; v_n.emisa_de := v_uid; v_n.emisa_la := now(); v_n.data_emitere := coalesce(v_n.data_emitere, current_date);
    v_n.pdf_comanda_path := v_antet ->> 'pdf_comanda_path';
    IF v_n.pdf_comanda_path IS NULL OR v_n.pdf_comanda_path NOT LIKE v_cf.id::text || '/%' OR position('..' IN v_n.pdf_comanda_path) > 0 THEN
      RAISE EXCEPTION 'CF_PDF_INVALID: PDF-ul comenzii lipseste sau apartine altei comenzi' USING ERRCODE = 'P0001';
    END IF;
  END IF;
  -- reperele trimise: forma, multimea id-urilor, valorile citite (CAS pe rand), regulile legaturii; se pregatesc scrierile (nimic scris inca)
  v_suma_noua := v_suma_veche;   -- fara repere trimise (emitere) totalul ramane cel de azi
  IF p_linii IS NOT NULL THEN
    v_ord := 0; v_suma_noua := 0;
    FOR j IN SELECT e.value FROM jsonb_array_elements(p_linii) e LOOP
      IF jsonb_typeof(j) IS DISTINCT FROM 'object' THEN RAISE EXCEPTION 'CF_LINII_INVALIDE: reperul % nu e un obiect', v_ord + 1 USING ERRCODE = 'P0001'; END IF;
      v_lid := CASE WHEN jsonb_typeof(j -> 'id') = 'number' THEN (j ->> 'id')::bigint END;
      IF v_lid IS NOT NULL THEN
        IF v_creare THEN RAISE EXCEPTION 'CF_LINII_INVALIDE: o comanda noua nu are repere existente (id)' USING ERRCODE = 'P0001'; END IF;
        IF v_lid = ANY (v_ids_trimise) THEN RAISE EXCEPTION 'CF_LINII_INVALIDE: reperul % apare de doua ori', v_lid USING ERRCODE = 'P0001'; END IF;
        v_ids_trimise := v_ids_trimise || v_lid;
        IF NOT (v_lid = ANY (v_ids_azi)) THEN v_conflict := true; EXIT; END IF;   -- reper disparut intre timp: conflict (se raspunde dupa bucla)
        SELECT l.* INTO v_l FROM public.comenzi_furnizor_linii l WHERE l.id = v_lid;
        -- valorile citite de ecran, pe rand (CAS): lipsa lor = refuz; altceva in baza = conflict
        v_citit := j -> 'citit';
        IF jsonb_typeof(v_citit) IS DISTINCT FROM 'object' THEN
          RAISE EXCEPTION 'CF_LINIE_CITIT_LIPSA: reperul % nu are valorile citite (citit)', v_lid USING ERRCODE = 'P0001';
        END IF;
        IF (v_citit ->> 'denumire') IS DISTINCT FROM v_l.denumire OR (v_citit ->> 'um') IS DISTINCT FROM v_l.um
           OR (v_citit ->> 'cantitate')::numeric IS DISTINCT FROM v_l.cantitate OR (v_citit ->> 'pret_unitar')::numeric IS DISTINCT FROM v_l.pret_unitar
           OR (v_citit ->> 'termen_livrare')::date IS DISTINCT FROM v_l.termen_livrare OR (v_citit ->> 'observatii') IS DISTINCT FROM v_l.observatii
           OR (v_citit ->> 'comanda_linie_id')::bigint IS DISTINCT FROM v_l.comanda_linie_id THEN
          v_conflict := true; EXIT;
        END IF;
        v_dovada := coalesce(public.fn_cf_dovada_receptie_intern(v_l, v_cf), true);
        IF coalesce((j ->> 'sterge')::boolean, false) THEN
          IF v_dovada THEN RAISE EXCEPTION 'CF_LINIE_RECEPTIONATA: reperul % are receptie sau intrare in stoc si nu se sterge', v_l.denumire USING ERRCODE = 'P0001'; END IF;
          v_sterse := v_sterse || v_lid;
          IF v_l.comanda_linie_id IS NOT NULL THEN v_leg_atinse := v_leg_atinse || v_l.comanda_linie_id; END IF;
          CONTINUE;
        END IF;
      END IF;
      IF v_emite THEN RAISE EXCEPTION 'CF_LINII_INVALIDE: la emitere reperele nu se schimba' USING ERRCODE = 'P0001'; END IF;
      IF v_lid IS NULL AND v_mod = 'linii' THEN RAISE EXCEPTION 'CF_LINII_INVALIDE: in modul linii nu se adauga repere noi' USING ERRCODE = 'P0001'; END IF;
      -- valorile noi ale reperului (pastrat sau nou)
      v_den := nullif(btrim(j ->> 'denumire'), '');
      v_um := nullif(btrim(j ->> 'um'), '');
      v_cant := CASE WHEN jsonb_typeof(j -> 'cantitate') = 'number' THEN (j ->> 'cantitate')::numeric END;
      v_pret := CASE WHEN jsonb_typeof(j -> 'pret_unitar') = 'number' THEN (j ->> 'pret_unitar')::numeric END;
      v_termen := (j ->> 'termen_livrare')::date;
      v_obs := nullif(btrim(j ->> 'observatii'), '');
      v_disp := CASE WHEN jsonb_typeof(j -> 'display_order') = 'number' THEN (j ->> 'display_order')::int ELSE v_ord END;
      v_desprinde := coalesce((j ->> 'desprinde')::boolean, false);
      IF v_den IS NULL OR v_cant IS NULL OR v_cant < 0 OR (v_lid IS NULL AND v_cant = 0) OR (v_pret IS NOT NULL AND v_pret < 0)
         OR (j ? 'pret_unitar' AND jsonb_typeof(j -> 'pret_unitar') NOT IN ('number', 'null')) THEN
        RAISE EXCEPTION 'CF_LINIE_INVALIDA: reperul % are denumirea goala, cantitatea lipsa / negativa (0 doar pe reper existent) sau pretul negativ', v_ord + 1 USING ERRCODE = 'P0001';
      END IF;
      v_suma_noua := v_suma_noua + coalesce(v_cant, 0) * coalesce(v_pret, 0);   -- totalul FINAL = reperele pastrate (valorile noi) + cele noi
      -- legatura cu cererea interna: cea de azi, pastrata implicit; schimbata doar explicit (comanda_linie_id in incarcatura); ruperea = desprinde
      v_leg := CASE WHEN v_lid IS NULL THEN NULL ELSE v_l.comanda_linie_id END;
      IF v_desprinde THEN
        v_leg_noua := NULL;
      ELSIF j ? 'comanda_linie_id' THEN
        v_leg_noua := (j ->> 'comanda_linie_id')::bigint;
        IF v_leg IS NOT NULL AND v_leg_noua IS DISTINCT FROM v_leg THEN
          RAISE EXCEPTION 'CF_LEGATURA_DESPRINDERE: reperul % e legat de o cerere interna; ruperea legaturii se confirma explicit (desprinde)', v_den USING ERRCODE = 'P0001';
        END IF;
      ELSE
        v_leg_noua := v_leg;
      END IF;
      IF v_leg IS NOT NULL THEN v_leg_atinse := v_leg_atinse || v_leg; END IF;
      IF v_leg_noua IS NOT NULL THEN v_leg_atinse := v_leg_atinse || v_leg_noua; v_are_legate := true; END IF;
      IF v_lid IS NOT NULL THEN
        -- reper cu dovada de receptie: materialul / UM-ul / cantitatea nu se mai schimba (aceeasi regula ca protectia liniilor din 20270110a)
        IF v_dovada AND (v_den IS DISTINCT FROM v_l.denumire OR v_um IS DISTINCT FROM v_l.um) THEN
          RAISE EXCEPTION 'CF_MATERIAL_RECEPTIONAT: reperul % a fost receptionat; corectati prin retur sau ajustare de stoc', v_l.denumire USING ERRCODE = 'P0001';
        END IF;
        -- r5 (P1): dupa o receptie PARTIALA cantitatea comandata se corecteaza (furnizorul confirma mai putin: 10 comandate, 4 primite -> 8), ca
        -- pe main (protectia liniilor din 20270110a o lasa cand reperul are cantitatea primita), dar niciodata sub ce s-a primit plus ce mai e de
        -- inlocuit din retururile deschise (marfa datorata de furnizor). Fara cantitatea primita pe reper (dovada doar pe comanda / intrari
        -- vechi) ramane refuzul, ca pe main. Retururile se scriu doar de RPC-urile 20270110a, care tin reperul FOR UPDATE: tinut si aici (pasul 4).
        IF v_dovada AND v_cant IS DISTINCT FROM v_l.cantitate THEN
          IF v_l.cantitate_primita IS NULL THEN
            RAISE EXCEPTION 'CF_MATERIAL_RECEPTIONAT: reperul % a fost receptionat; corectati prin retur sau ajustare de stoc', v_l.denumire USING ERRCODE = 'P0001';
          END IF;
          v_minim := v_l.cantitate_primita + coalesce((SELECT sum(t.cantitate - t.cantitate_inlocuita - t.cantitate_renuntata) FROM public.comenzi_furnizor_retururi t
                                                         WHERE t.linie_id = v_l.id AND t.tip = 'retur' AND t.asteapta_inlocuire AND t.inchis_fel IS NULL), 0);
          IF v_cant < v_minim THEN
            RAISE EXCEPTION 'CF_CANTITATE_SUB_PRIMIT: reperul % are % primite (cu inlocuirile asteptate); cantitatea comandata nu scade sub ele', v_l.denumire, trim_scale(v_minim)
              USING ERRCODE = 'P0001';
          END IF;
        END IF;
        -- r4 (P1, termene pe reperele legate): pe un reper care ramane legat de ACEEASI linie de cerere, regulile legaturii judeca doar ce se
        -- SCHIMBA acum - materialul / UM-ul daca se schimba, cantitatea doar daca SCADE (si ajunge sub cea ceruta), proiectul doar daca se muta
        -- comanda. Termenul, observatiile, pretul sau ordinea se schimba oricand, chiar daca legatura veche (ex. potrivirea automata 10 m <-> 10 buc)
        -- nu respecta regulile de azi.
        v_schimba_mat := v_den IS DISTINCT FROM v_l.denumire OR v_um IS DISTINCT FROM v_l.um;
        v_scade := coalesce(v_cant < v_l.cantitate, true);
        IF v_leg IS NOT NULL AND v_leg_noua IS NOT DISTINCT FROM v_leg THEN v_pastrate_leg := v_pastrate_leg || v_lid; END IF;
        v_upd := v_upd || jsonb_build_object('id', v_lid, 'denumire', v_den, 'um', v_um, 'cantitate', v_cant, 'pret_unitar', v_pret, 'termen_livrare', v_termen,
                                             'observatii', v_obs, 'display_order', v_disp, 'comanda_linie_id', v_leg_noua, 'legatura_veche', v_leg,
                                             'schimba_material', v_schimba_mat, 'scade', v_scade);
      ELSE
        v_ins := v_ins || jsonb_build_object('denumire', v_den, 'um', v_um, 'cantitate', v_cant, 'pret_unitar', v_pret, 'termen_livrare', v_termen,
                                             'observatii', v_obs, 'display_order', v_disp, 'comanda_linie_id', v_leg_noua);
      END IF;
      v_ord := v_ord + 1;
    END LOOP;
    -- toate reperele de azi trebuie sa fie in lista (pastrate sau sterse): un reper lipsa = sters de altcineva / necunoscut ecranului = conflict
    IF NOT (v_ids_azi <@ v_ids_trimise) THEN v_conflict := true; END IF;
  END IF;
  IF v_conflict THEN
    SELECT coalesce(jsonb_agg(to_jsonb(l) ORDER BY l.display_order, l.id), '[]'::jsonb) INTO v_linii_rez FROM public.comenzi_furnizor_linii l WHERE l.comanda_furnizor_id = v_cf.id;
    -- antetul curent intra in raspuns: ecranul il compara cu ce a citit si NU retrimite peste schimbarea altcuiva (formularul se redeschide)
    RETURN jsonb_build_object('ok', false, 'conflict', true, 'comanda_id', v_cf.id, 'numar_comanda', v_cf.numar_comanda, 'status', v_cf.status,
                              'versiune', v_cf.updated_at, 'antet', to_jsonb(v_cf), 'linii', v_linii_rez, 'reluat', false);
  END IF;
  -- r4 (P1, doua file): o salvare care ar lasa FARA repere o comanda care are repere = refuz, cu o singura exceptie: stergerea explicita a
  -- ultimului reper (modul linii, goleste_confirmat = true, confirmata de om in ecran). O lista goala venita din greseala (un tab care
  -- retrimite fara sa fi redesenat formularul) nu mai poate sterge toate reperele.
  IF NOT v_creare AND p_linii IS NOT NULL AND cardinality(v_ids_azi) > 0 AND jsonb_array_length(v_upd) = 0 AND jsonb_array_length(v_ins) = 0
     AND NOT (v_mod = 'linii' AND coalesce(v_antet -> 'goleste_confirmat' = 'true'::jsonb, false)) THEN
    RAISE EXCEPTION 'CF_FARA_LINII: comanda % ar ramane fara repere; stergerea ultimului reper se confirma explicit', v_cf.numar_comanda USING ERRCODE = 'P0001';
  END IF;
  -- potrivirea automata (trg_cfl_automatch) a reperelor noi fara legatura se face pe proiectul FINAL (antetul se scrie inaintea lor, mai jos):
  -- liniile de cerere pe care le poate alege intra in lock-urile pasului 5 (NOWAIT), ca cele legate explicit
  IF v_n.proiect_id IS NOT NULL AND jsonb_array_length(v_ins) > 0 THEN
    SELECT v_leg_atinse || coalesce(array_agg(cl.id ORDER BY cl.id), ARRAY[]::bigint[]) INTO v_leg_atinse
      FROM jsonb_array_elements(v_ins) e
      JOIN public.comanda_linii cl ON lower(btrim(cl.denumire)) = lower(btrim(e ->> 'denumire')) AND cl.cantitate = (e ->> 'cantitate')::numeric
      JOIN public.comenzi c ON c.id = cl.comanda_id AND c.proiect_id = v_n.proiect_id AND c.status NOT IN ('anulata', 'respinsa')
     WHERE (e ->> 'comanda_linie_id') IS NULL;
  END IF;
  -- r5 (jak r1): la EMITERE (emite / emite_aprobare) se judeca TOATE legaturile comenzii, nu doar cele noi (o ciorna legata inainte, iar
  -- intre timp aceeasi linie de cerere a ajuns pe alta comanda, de ex. prin potrivirea automata): reperele sunt tinute FOR UPDATE (pasul 4),
  -- cererile lor intra in lock-urile pasului 5
  IF v_emite THEN
    SELECT coalesce(array_agg(l.comanda_linie_id ORDER BY l.id), ARRAY[]::bigint[]) INTO v_leg_emise FROM public.comenzi_furnizor_linii l
     WHERE l.id = ANY (v_ids_azi) AND l.comanda_linie_id IS NOT NULL;
    v_leg_atinse := v_leg_atinse || v_leg_emise;
  END IF;
  -- 5. cererile interne atinse (alt modul: ultimele, NOWAIT): intai cererile (parintii), apoi liniile lor; apoi regulile legaturii
  IF cardinality(v_leg_atinse) > 0 THEN
    SELECT array_agg(DISTINCT cl.comanda_id) INTO v_cereri FROM public.comanda_linii cl WHERE cl.id = ANY (v_leg_atinse);
    PERFORM c.id FROM public.comenzi c WHERE c.id = ANY (coalesce(v_cereri, ARRAY[]::bigint[])) ORDER BY c.id FOR NO KEY UPDATE NOWAIT;
    PERFORM cl.id FROM public.comanda_linii cl WHERE cl.id = ANY (v_leg_atinse) ORDER BY cl.id FOR SHARE NOWAIT;
  END IF;
  IF v_are_legate AND NOT v_creare AND v_n.este_servicii IS DISTINCT FROM v_cf.este_servicii THEN
    RAISE EXCEPTION 'CF_LEGATURA_SERVICII: comanda are repere legate de cereri interne; felul ei (materiale / servicii) nu se schimba cat sunt legate' USING ERRCODE = 'P0001';
  END IF;
  -- legatura NOUA (nou): toate regulile. Legatura PASTRATA: doar ce se schimba acum (r4): proiectul daca se muta comanda, materialul / UM-ul
  -- daca se schimba, cantitatea daca scade. r5: liniile de cerere tinute de reperele PASTRATE ale acestei comenzi nu se leaga a doua oara
  SELECT coalesce(array_agg((e ->> 'comanda_linie_id')::bigint), ARRAY[]::bigint[]) INTO v_leg_noi FROM jsonb_array_elements(v_upd) e
   WHERE (e ->> 'comanda_linie_id') IS NOT NULL AND (e ->> 'legatura_veche')::bigint IS NOT DISTINCT FROM (e ->> 'comanda_linie_id')::bigint;
  FOR v_cl IN SELECT x.den, x.um, x.cant, x.leg, x.nou, x.schimba_mat, x.scade, cl.id AS cl_id, cl.denumire AS cl_den, cl.um AS cl_um, cl.cantitate AS cl_cant,
                     c.proiect_id AS cl_proiect, c.status AS cl_status
                FROM (SELECT e ->> 'denumire' AS den, e ->> 'um' AS um, (e ->> 'cantitate')::numeric AS cant, (e ->> 'comanda_linie_id')::bigint AS leg,
                             (e ->> 'legatura_veche')::bigint IS DISTINCT FROM (e ->> 'comanda_linie_id')::bigint AS nou,
                             (e ->> 'schimba_material')::boolean AS schimba_mat, (e ->> 'scade')::boolean AS scade
                        FROM jsonb_array_elements(v_upd) e
                      UNION ALL
                      SELECT e ->> 'denumire', e ->> 'um', (e ->> 'cantitate')::numeric, (e ->> 'comanda_linie_id')::bigint, true, true, true FROM jsonb_array_elements(v_ins) e) x
                LEFT JOIN public.comanda_linii cl ON cl.id = x.leg
                LEFT JOIN public.comenzi c ON c.id = cl.comanda_id
               WHERE x.leg IS NOT NULL LOOP
    IF (v_cl.nou OR v_mutata) AND (v_cl.cl_id IS NULL OR v_cl.cl_proiect IS NULL OR v_cl.cl_proiect IS DISTINCT FROM v_n.proiect_id) THEN
      IF v_cl.nou THEN
        RAISE EXCEPTION 'CF_LEGATURA_INVALIDA: reperul % nu se poate lega de cererea interna % (lipseste sau e pe alt proiect)', v_cl.den, v_cl.leg USING ERRCODE = 'P0001';
      END IF;
      RAISE EXCEPTION 'CF_LEGATURA_PROIECT: comanda are repere legate de cererile proiectului ei (%); mutarea pe alt proiect cere desprinderea lor explicita', v_cl.den USING ERRCODE = 'P0001';
    END IF;
    IF v_cl.nou AND v_cl.cl_status IN ('anulata', 'respinsa') THEN
      RAISE EXCEPTION 'CF_LEGATURA_INVALIDA: cererea interna a reperului % e anulata / respinsa', v_cl.den USING ERRCODE = 'P0001';
    END IF;
    -- r5 (P1, comanda telefonica dubla): o legatura NOUA cere ca linia cererii sa nu fie deja repartizata altei comenzi active (orice status in
    -- afara de anulata / respinsa) si sa nu apara de doua ori in aceeasi salvare. Sub lock: cererea (parintele liniei) e tinuta FOR NO KEY
    -- UPDATE NOWAIT la pasul 5, deci doua salvari care leaga aceeasi linie nu trec deodata (a doua = 55P03, iar la reincercare vede legatura).
    IF v_cl.nou THEN
      IF v_cl.leg = ANY (v_leg_noi) THEN
        RAISE EXCEPTION 'CF_LEGATURA_REPARTIZATA: reperul % al cererii interne apare de doua ori in aceeasi comanda', v_cl.den USING ERRCODE = 'P0001';
      END IF;
      v_leg_noi := v_leg_noi || v_cl.leg;
      SELECT c.numar_comanda INTO v_alta FROM public.comenzi_furnizor_linii l JOIN public.comenzi_furnizor c ON c.id = l.comanda_furnizor_id
       WHERE l.comanda_linie_id = v_cl.leg AND c.id IS DISTINCT FROM v_cf.id AND c.status NOT IN ('anulata', 'respinsa') ORDER BY c.id LIMIT 1;
      IF FOUND THEN
        RAISE EXCEPTION 'CF_LEGATURA_REPARTIZATA: reperul % al cererii interne e deja pe comanda %; reincarcati cererea (nimic salvat)', v_cl.den, coalesce(v_alta, '?')
          USING ERRCODE = 'P0001';
      END IF;
    END IF;
    IF (v_cl.nou OR v_cl.schimba_mat)
       AND (lower(btrim(v_cl.den)) IS DISTINCT FROM lower(btrim(v_cl.cl_den)) OR lower(btrim(coalesce(v_cl.um, ''))) IS DISTINCT FROM lower(btrim(coalesce(v_cl.cl_um, '')))) THEN
      RAISE EXCEPTION 'CF_LEGATURA_MATERIAL: reperul % e legat de cererea interna (%, %); materialul / UM-ul nu se schimba cat e legat - desprindeti-l explicit', v_cl.den, v_cl.cl_den, coalesce(v_cl.cl_um, '-') USING ERRCODE = 'P0001';
    END IF;
    -- r6 (review r63 #1541 r5, P1 supracomandare): pe comanda EMISA reducerea unui reper legat (furnizorul livreaza mai putin) PASTREAZA
    -- legatura, ca pe main: restul cererii nu se elibereaza pentru o alta comanda. Pe ciorna (si pe legatura noua) regula ramane
    IF (v_cl.nou OR (v_cl.scade AND v_cf.status = 'draft')) AND v_cl.cant < v_cl.cl_cant THEN
      RAISE EXCEPTION 'CF_LEGATURA_CANTITATE: reperul % e legat de cererea interna care cere %; cantitatea nu scade sub ea cat e legat (restul nu are gestiune) - desprindeti-l explicit', v_cl.den, trim_scale(v_cl.cl_cant) USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
  -- r5 (jak r1): emiterea, sub lock-ul cererilor: nicio linie de cerere a comenzii nu e pe alta comanda activa si nici de doua ori pe aceasta.
  -- r6 (review r63 #1541 r5, P1): conteaza doar legaturile in care reperul are ACELASI material si UM ca linia cererii, pe aceasta comanda si
  -- pe celelalte; o legatura pusa de potrivirea automata cu alt UM (10 m <-> cererea de 10 buc) nu blocheaza emiterea
  IF v_emite AND cardinality(v_leg_emise) > 0 THEN
    SELECT coalesce(array_agg(l.comanda_linie_id ORDER BY l.id), ARRAY[]::bigint[]) INTO v_leg_emise
      FROM public.comenzi_furnizor_linii l JOIN public.comanda_linii cl ON cl.id = l.comanda_linie_id
     WHERE l.id = ANY (v_ids_azi) AND lower(btrim(l.denumire)) = lower(btrim(cl.denumire))
       AND lower(btrim(coalesce(l.um, ''))) = lower(btrim(coalesce(cl.um, '')));
    IF cardinality(v_leg_emise) <> (SELECT count(DISTINCT x) FROM unnest(v_leg_emise) x) THEN
      RAISE EXCEPTION 'CF_LEGATURA_REPARTIZATA: comanda % are doua repere legate de aceeasi linie a cererii interne; desprindeti unul (nimic emis)', v_cf.numar_comanda
        USING ERRCODE = 'P0001';
    END IF;
    SELECT l.denumire, c.numar_comanda INTO v_den_alta, v_alta FROM public.comenzi_furnizor_linii l JOIN public.comenzi_furnizor c ON c.id = l.comanda_furnizor_id
      JOIN public.comanda_linii cl ON cl.id = l.comanda_linie_id
     WHERE l.comanda_linie_id = ANY (v_leg_emise) AND c.id <> v_cf.id AND c.status NOT IN ('anulata', 'respinsa')
       AND lower(btrim(l.denumire)) = lower(btrim(cl.denumire)) AND lower(btrim(coalesce(l.um, ''))) = lower(btrim(coalesce(cl.um, '')))
     ORDER BY c.id, l.id LIMIT 1;
    IF FOUND THEN
      RAISE EXCEPTION 'CF_LEGATURA_REPARTIZATA: reperul % al cererii interne e deja pe comanda %; reincarcati cererea (nimic emis)', v_den_alta, coalesce(v_alta, '?')
        USING ERRCODE = 'P0001';
    END IF;
  END IF;
  -- emiterea: din in_aprobare doar cu aprobarea completa; cel putin un reper
  v_aprobata := NOT v_creare AND EXISTS (SELECT 1 FROM public.comenzi_furnizor_aprobari a WHERE a.comanda_furnizor_id = v_cf.id)
                AND NOT EXISTS (SELECT 1 FROM public.comenzi_furnizor_aprobari a WHERE a.comanda_furnizor_id = v_cf.id AND a.status IS DISTINCT FROM 'aprobat');
  IF v_emite THEN
    IF (v_cf.status = 'in_aprobare' OR v_mod = 'emite_aprobare') AND NOT v_aprobata THEN
      RAISE EXCEPTION 'CF_APROBARE_INCOMPLETA: comanda % asteapta aprobarile; se emite dupa ce toti aprobatorii au aprobat', v_cf.numar_comanda USING ERRCODE = 'P0001';
    END IF;
    IF cardinality(v_ids_azi) = 0 THEN
      RAISE EXCEPTION 'CF_FARA_LINII: comanda % nu are repere; nu se emite', v_cf.numar_comanda USING ERRCODE = 'P0001';
    END IF;
  END IF;
  -- PRAGUL (o data, pe totalul FINAL, pe numeric) si cursul lipsa, pe comanda emisa si formala - INAINTE de orice scriere (refuzul functiei
  -- e cel care se vede; trigger-ul antetului 20270325a ramane plasa, conditia lui e inclusa in a functiei)
  v_lei_nou := upper(btrim(coalesce(v_n.moneda, ''))) IN ('RON', 'LEI');
  v_lei_vechi := NOT v_creare AND upper(btrim(coalesce(v_cf.moneda, ''))) IN ('RON', 'LEI');
  v_emisa_veche := NOT v_creare AND v_cf.status IN ('emisa', 'in_tranzit', 'ajunsa', 'receptionata', 'in_stoc');
  v_emisa_noua := v_n.status IN ('emisa', 'in_tranzit', 'ajunsa', 'receptionata', 'in_stoc');
  v_emitere := v_emisa_noua AND NOT v_emisa_veche;
  v_formalizare := NOT v_creare AND coalesce(v_cf.fara_formular, false) AND NOT coalesce(v_n.fara_formular, false);
  v_lei_total := CASE WHEN v_lei_nou THEN v_suma_noua WHEN v_n.curs_ron IS NOT NULL THEN v_suma_noua * v_n.curs_ron END;
  v_lei_total_vechi := CASE WHEN v_creare THEN NULL WHEN v_lei_vechi THEN v_suma_veche WHEN v_cf.curs_ron IS NOT NULL THEN v_suma_veche * v_cf.curs_ron END;
  IF v_emisa_noua AND NOT coalesce(v_n.fara_formular, false) THEN
    v_crestere := CASE WHEN v_lei_total IS NOT NULL AND v_lei_total_vechi IS NOT NULL THEN v_lei_total > v_lei_total_vechi ELSE v_suma_noua > v_suma_veche END;
    IF v_emitere OR v_formalizare OR v_crestere THEN
      IF v_lei_total IS NULL THEN
        RAISE EXCEPTION 'CF_CURS_LIPSA: comanda % e in % fara cursul in lei; completati cursul pe comanda inainte', coalesce(v_n.numar_comanda, '?'),
          coalesce(nullif(btrim(v_n.moneda), ''), 'moneda necunoscuta') USING ERRCODE = 'P0001';
      END IF;
      IF round(v_lei_total, 2) >= 2500 AND NOT v_aprobata THEN
        RAISE EXCEPTION 'CF_PRAG_APROBARE: comanda % ajunge la % lei, la / peste pragul de 2500 lei, fara aprobare completa; retrageti-o in draft sau trimiteti-o la aprobare',
          coalesce(v_n.numar_comanda, '?'), trim_scale(round(v_lei_total, 2))::text USING ERRCODE = 'P0001';
      END IF;
    END IF;
  END IF;
  -- SCRIERILE. Creare: antetul intai (id-ul), apoi reperele. Editare: reperele existente intai (DELETE, un UPDATE), apoi antetul (versiunea),
  -- apoi reperele NOI (un INSERT): potrivirea automata (trg_cfl_automatch) citeste proiectul din antet, deci il vede pe cel FINAL.
  IF v_creare THEN
    INSERT INTO public.comenzi_furnizor (numar_comanda, proiect_id, furnizor_id, furnizor_contract_id, persoana_contact, telefon_contact, livrare_tip, livrare_site_id,
                                         moneda, curs_ron, confirmare_juridica, confirmare_juridica_de, confirmare_juridica_la, este_servicii, observatii, fara_formular,
                                         data_livrare_estimata, data_emitere, status, emisa_de, emisa_la)
    VALUES (public.fn_next_numar_comanda_furnizor(v_n.proiect_id), v_n.proiect_id, v_n.furnizor_id, v_n.furnizor_contract_id, v_n.persoana_contact, v_n.telefon_contact,
            v_n.livrare_tip, v_n.livrare_site_id, v_n.moneda, v_n.curs_ron, v_n.confirmare_juridica, v_n.confirmare_juridica_de, v_n.confirmare_juridica_la,
            v_n.este_servicii, v_n.observatii, v_n.fara_formular, v_n.data_livrare_estimata, v_n.data_emitere, v_n.status, v_n.emisa_de, v_n.emisa_la)
    RETURNING * INTO v_n;
  END IF;
  v_id := v_n.id;
  IF cardinality(v_sterse) > 0 THEN
    DELETE FROM public.comenzi_furnizor_linii l WHERE l.comanda_furnizor_id = v_id AND l.id = ANY (v_sterse);
  END IF;
  IF jsonb_array_length(v_upd) > 0 THEN
    UPDATE public.comenzi_furnizor_linii l
       SET denumire = u.denumire, um = u.um, cantitate = u.cantitate, pret_unitar = u.pret_unitar, termen_livrare = u.termen_livrare,
           observatii = u.observatii, display_order = u.display_order, comanda_linie_id = u.comanda_linie_id
      FROM jsonb_to_recordset(v_upd) AS u(id bigint, denumire text, um text, cantitate numeric, pret_unitar numeric, termen_livrare date, observatii text, display_order int, comanda_linie_id bigint)
     WHERE l.id = u.id AND l.comanda_furnizor_id = v_id
       AND (l.denumire, l.um, l.cantitate, l.pret_unitar, l.termen_livrare, l.observatii, l.display_order, l.comanda_linie_id)
           IS DISTINCT FROM (u.denumire, u.um, u.cantitate, u.pret_unitar, u.termen_livrare, u.observatii, u.display_order, u.comanda_linie_id);
  END IF;
  IF NOT v_creare THEN
    -- antetul: MEREU scris (tg_cf_touch pune updated_at = now() = versiunea noua); trigger-ul cursului (20270325a) isi aplica regulile pe el
    UPDATE public.comenzi_furnizor c
       SET proiect_id = v_n.proiect_id, furnizor_id = v_n.furnizor_id, furnizor_contract_id = v_n.furnizor_contract_id, persoana_contact = v_n.persoana_contact,
           telefon_contact = v_n.telefon_contact, livrare_tip = v_n.livrare_tip, livrare_site_id = v_n.livrare_site_id, moneda = v_n.moneda, curs_ron = v_n.curs_ron,
           confirmare_juridica = v_n.confirmare_juridica, confirmare_juridica_de = v_n.confirmare_juridica_de, confirmare_juridica_la = v_n.confirmare_juridica_la,
           este_servicii = v_n.este_servicii, observatii = v_n.observatii, fara_formular = v_n.fara_formular, data_livrare_estimata = v_n.data_livrare_estimata,
           data_emitere = v_n.data_emitere, pdf_comanda_path = v_n.pdf_comanda_path, status = v_n.status, emisa_de = v_n.emisa_de, emisa_la = v_n.emisa_la,
           updated_at = now()
     WHERE c.id = v_id
     RETURNING c.* INTO v_n;
  END IF;
  IF jsonb_array_length(v_ins) > 0 THEN
    INSERT INTO public.comenzi_furnizor_linii (comanda_furnizor_id, denumire, um, cantitate, pret_unitar, termen_livrare, observatii, display_order, comanda_linie_id)
    SELECT v_id, u.denumire, u.um, u.cantitate, u.pret_unitar, u.termen_livrare, u.observatii, u.display_order, u.comanda_linie_id
      FROM jsonb_to_recordset(v_ins) AS u(denumire text, um text, cantitate numeric, pret_unitar numeric, termen_livrare date, observatii text, display_order int, comanda_linie_id bigint)
     ORDER BY u.display_order;
  END IF;
  -- legaturile scrise (inclusiv cele puse de potrivirea automata) sunt pe proiectul FINAL al comenzii: toate, daca s-a mutat comanda; altfel
  -- toate in afara celor PASTRATE neschimbate (r4: o legatura veche nu blocheaza schimbarea unui termen); plasa: altfel refuz, nimic scris
  IF p_linii IS NOT NULL AND EXISTS (SELECT 1 FROM public.comenzi_furnizor_linii l JOIN public.comanda_linii cl ON cl.id = l.comanda_linie_id
                                        LEFT JOIN public.comenzi c ON c.id = cl.comanda_id
                                       WHERE l.comanda_furnizor_id = v_id AND c.proiect_id IS DISTINCT FROM v_n.proiect_id
                                         AND (v_mutata OR NOT (l.id = ANY (v_pastrate_leg)))) THEN
    RAISE EXCEPTION 'CF_INTERN: un reper a ramas legat de cererea altui proiect decat al comenzii; nimic salvat' USING ERRCODE = 'P0001';
  END IF;
  -- ce a ramas in baza = exact totalul judecat (altfel judecata n-a fost pe starea scrisa: refuz, nimic ramane scris)
  SELECT coalesce(sum(coalesce(l.cantitate, 0) * coalesce(l.pret_unitar, 0)), 0) INTO v_suma_db FROM public.comenzi_furnizor_linii l WHERE l.comanda_furnizor_id = v_id;
  IF v_suma_db IS DISTINCT FROM v_suma_noua THEN
    RAISE EXCEPTION 'CF_INTERN: totalul scris (%) difera de cel judecat (%); nimic salvat', trim_scale(v_suma_db), trim_scale(v_suma_noua) USING ERRCODE = 'P0001';
  END IF;
  -- rezultatul (comis odata cu intentia)
  SELECT coalesce(jsonb_agg(jsonb_build_object('id', l.id, 'comanda_linie_id', l.comanda_linie_id, 'display_order', l.display_order) ORDER BY l.display_order, l.id), '[]'::jsonb)
    INTO v_linii_rez FROM public.comenzi_furnizor_linii l WHERE l.comanda_furnizor_id = v_id;
  v_rez := jsonb_build_object('ok', true, 'comanda_id', v_id, 'numar_comanda', v_n.numar_comanda, 'status', v_n.status, 'versiune', v_n.updated_at,
                              'total_lei', CASE WHEN v_lei_total IS NULL THEN NULL ELSE trim_scale(round(v_lei_total, 2)) END, 'linii', v_linii_rez, 'reluat', false);
  IF v_drept THEN
    PERFORM public.fn_cf_intentie_inchide_intern(p_cheie, 'fn_cf_salveaza', v_payload, v_rez);
  ELSE
    -- r4: aprobatorul fara drept general (doar modul emite_aprobare ajunge aici): inchiderea comuna (20270110a) ar cere dreptul general, deci
    -- intentia se inchide aici, la fel (cheia tinuta de la pasul 0, acelasi hash, autorul din sesiune), dupa reverificarea randului aprobatorului
    IF v_mod <> 'emite_aprobare' OR NOT EXISTS (SELECT 1 FROM public.comenzi_furnizor_aprobari a WHERE a.comanda_furnizor_id = v_id AND a.profile_id = v_uid AND a.status = 'aprobat') THEN
      RAISE EXCEPTION 'CF_DREPT: operatie nepermisa' USING ERRCODE = '42501';
    END IF;
    INSERT INTO public.comenzi_furnizor_intentii (cheie, rpc, payload_hash, autor, rezultat)
    VALUES (p_cheie, 'fn_cf_salveaza', md5(v_payload::text), v_uid, v_rez);
  END IF;
  RETURN v_rez;
END $f$;
REVOKE ALL ON FUNCTION public.fn_cf_salveaza(uuid, bigint, timestamptz, jsonb, jsonb, text) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.fn_cf_salveaza(uuid, bigint, timestamptz, jsonb, jsonb, text) TO authenticated;
COMMENT ON FUNCTION public.fn_cf_salveaza(uuid, bigint, timestamptz, jsonb, jsonb, text) IS
  '20270326a: salvarea comenzii furnizor (antet + repere + legatura cu cererea interna) intr-o tranzactie, cu versiune (updated_at + valorile citite pe reper) si cheie de intentie; pragul de 2500 lei judecat o data pe totalul final. Moduri: salveaza / linii / emite / emite_aprobare (si aprobatorul comenzii).';

-- --- 2. Plasa pragului pe linii iese pe calea functiei de salvare (corpul 20270325a + o inlocuire numarata) ------------------------------------
CREATE OR REPLACE FUNCTION public.fn_cfl_prag_aprobare() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$
DECLARE
  v_cf public.comenzi_furnizor; v_lei boolean; v_delta numeric; v_total numeric; v_lei_total numeric;
  -- 20270326a: lantul apelului (stiva serverului), ca sa deosebim calea functiei de salvare de scrierile directe
  v_lant text;
BEGIN
  -- 20270326a: pe calea functiei de salvare (fn_cf_salveaza) pragul se judeca O DATA, pe totalul FINAL al comenzii, in functie; aici ramane
  -- doar plasa pentru scrierile directe pe linii (client vechi / alte cai). Calea se citeste din stiva serverului (nu dintr-un marcaj sau
  -- parametru), ancorata la ambele capete: acest trigger <- instructiunea SQL a functiei <- fn_cf_salveaza (semnatura exacta) <- nimic
  -- (functia e chemata direct de client). Instructiunile functiei de salvare nu contin ghilimele duble, deci cadrul lor se inchide exact la
  -- ghilimeaua lui. Adancimea 1 = trigger-ul pornit chiar de acea instructiune, nu dintr-un alt trigger.
  GET DIAGNOSTICS v_lant = PG_CONTEXT;
  IF pg_trigger_depth() = 1
     AND (v_lant ~ ('^PL/pgSQL function (public\.)?fn_cfl_prag_aprobare\(\) line [0-9]+ at GET DIAGNOSTICS' || chr(10)
                    || 'SQL statement ' || chr(34) || '[^' || chr(34) || ']*' || chr(34) || chr(10)
                    || 'PL/pgSQL function (public\.)?fn_cf_salveaza\(uuid,bigint,timestamp with time zone,jsonb,jsonb,text\) line [0-9]+ at SQL statement$')) IS TRUE THEN
    RETURN NULL;
  END IF;
  -- cat adauga ACEST rand la totalul comenzii lui (in moneda ei): linie noua / mutata aici = tot randul; altfel diferenta fata de randul vechi
  v_delta := coalesce(NEW.cantitate, 0) * coalesce(NEW.pret_unitar, 0)
             - (CASE WHEN TG_OP = 'UPDATE' AND OLD.comanda_furnizor_id = NEW.comanda_furnizor_id THEN coalesce(OLD.cantitate, 0) * coalesce(OLD.pret_unitar, 0) ELSE 0 END);
  IF v_delta <= 0 THEN
    RETURN NULL;
  END IF;
  -- 20270326a r5: comanda nejudecata (ciorna / in aprobare / telefonica) = fara NOWAIT: FOR SHARE cu asteptare, recitita, apoi iesire
  SELECT c.* INTO v_cf FROM public.comenzi_furnizor c WHERE c.id = NEW.comanda_furnizor_id;
  IF FOUND AND (v_cf.status NOT IN ('emisa', 'in_tranzit', 'ajunsa', 'receptionata', 'in_stoc') OR coalesce(v_cf.fara_formular, false)) IS TRUE THEN
    SELECT c.* INTO v_cf FROM public.comenzi_furnizor c WHERE c.id = NEW.comanda_furnizor_id FOR SHARE;
    IF (v_cf.status NOT IN ('emisa', 'in_tranzit', 'ajunsa', 'receptionata', 'in_stoc') OR coalesce(v_cf.fara_formular, false)) IS TRUE THEN
      RETURN NULL;
    END IF;
  END IF;
  SELECT c.* INTO v_cf FROM public.comenzi_furnizor c WHERE c.id = NEW.comanda_furnizor_id FOR NO KEY UPDATE NOWAIT;
  IF NOT FOUND OR v_cf.status NOT IN ('emisa', 'in_tranzit', 'ajunsa', 'receptionata', 'in_stoc') OR coalesce(v_cf.fara_formular, false) THEN
    RETURN NULL;
  END IF;
  -- totalul comenzii (in moneda ei) DUPA intreaga scriere: toate randurile instructiunii sunt deja in tabel (AFTER)
  v_total := coalesce((SELECT sum(coalesce(l.cantitate, 0) * coalesce(l.pret_unitar, 0)) FROM public.comenzi_furnizor_linii l WHERE l.comanda_furnizor_id = v_cf.id), 0);
  v_lei := upper(btrim(coalesce(v_cf.moneda, ''))) IN ('RON', 'LEI');
  IF NOT v_lei AND v_cf.curs_ron IS NULL THEN
    RAISE EXCEPTION 'CF_CURS_LIPSA: comanda % e emisa in % fara curs; completati cursul pe comanda inainte de a mari reperele',
      coalesce(v_cf.numar_comanda, '?'), coalesce(nullif(btrim(v_cf.moneda), ''), 'moneda necunoscuta') USING ERRCODE = 'P0001';
  END IF;
  v_lei_total := v_total * (CASE WHEN v_lei THEN 1 ELSE v_cf.curs_ron END);
  IF v_lei_total >= 2500
     AND NOT (EXISTS (SELECT 1 FROM public.comenzi_furnizor_aprobari a WHERE a.comanda_furnizor_id = v_cf.id)
              AND NOT EXISTS (SELECT 1 FROM public.comenzi_furnizor_aprobari a WHERE a.comanda_furnizor_id = v_cf.id AND a.status IS DISTINCT FROM 'aprobat')) THEN
    RAISE EXCEPTION 'CF_PRAG_APROBARE: comanda % ajunge la % lei prin repere, peste pragul de 2500 lei, fara aprobare; retrageti comanda in draft sau trimiteti-o la aprobare',
      coalesce(v_cf.numar_comanda, '?'), trim_scale(round(v_lei_total, 2))::text USING ERRCODE = 'P0001';
  END IF;
  RETURN NULL;
END $f$;

-- --- 3. Jurnalul intentiilor primeste numele noii functii ---------------------------------------------------------------------------------------
ALTER TABLE public.comenzi_furnizor_intentii DROP CONSTRAINT comenzi_furnizor_intentii_rpc_check;
ALTER TABLE public.comenzi_furnizor_intentii ADD CONSTRAINT comenzi_furnizor_intentii_rpc_check CHECK (rpc IN ('fn_cf_receptie_adauga', 'fn_cf_intra_stoc', 'fn_cf_retur_inregistreaza',
  'fn_cf_retur_anuleaza', 'fn_cf_retur_inchide_fara_inlocuire', 'fn_cf_reconciliaza_linie', 'fn_cf_salveaza'));

-- --- 4. Postconditii ---------------------------------------------------------------------------------------------------------------------------
DO $post$
DECLARE
  -- C_POST inceput (md5 pe prosrc fara CR al corpurilor de mai sus; scripts/achizitii/20270326a_corpuri.mjs)
  c_salveaza CONSTANT text := 'efcca0929c605f4e9d4a2fe82618ec85';
  c_prag_nou CONSTANT text := '58db3d231962c50b4b4823df355bf839';
  -- C_POST sfarsit
  c_atr_salveaza CONSTANT text := 'p_cheie uuid, p_comanda_id bigint, p_versiune timestamp with time zone, p_antet jsonb, p_linii jsonb, p_mod text DEFAULT ''salveaza''::text|jsonb|f|u|f|100|0';
  c_trg_prag CONSTANT text := 'CREATE TRIGGER trg_cfl_prag_aprobare AFTER INSERT OR UPDATE OF cantitate, pret_unitar, comanda_furnizor_id ON comenzi_furnizor_linii FOR EACH ROW EXECUTE FUNCTION fn_cfl_prag_aprobare()';
  c_check_nou CONSTANT text := 'CHECK ((rpc = ANY (ARRAY[''fn_cf_receptie_adauga''::text, ''fn_cf_intra_stoc''::text, ''fn_cf_retur_inregistreaza''::text, ''fn_cf_retur_anuleaza''::text, ''fn_cf_retur_inchide_fara_inlocuire''::text, ''fn_cf_reconciliaza_linie''::text, ''fn_cf_salveaza''::text])))';
  v_cf CONSTANT oid := 'public.comenzi_furnizor'::regclass;
  v_cfl CONSTANT oid := 'public.comenzi_furnizor_linii'::regclass;
  v_j CONSTANT oid := 'public.comenzi_furnizor_intentii'::regclass;
  v_s oid := to_regprocedure('public.fn_cf_salveaza(uuid, bigint, timestamp with time zone, jsonb, jsonb, text)');
  v_prag oid := to_regprocedure('public.fn_cfl_prag_aprobare()');
  v text;
BEGIN
  -- functia noua: corp, DEFINER, VOLATILE, plpgsql, proprietar, search_path, atribute, drepturi exacte (doar authenticated + proprietar), fara ghilimele duble in corp
  IF v_s IS NULL
     OR NOT EXISTS (SELECT 1 FROM pg_proc p WHERE p.oid = v_s AND md5(replace(p.prosrc, chr(13), '')) = c_salveaza AND p.prosecdef AND p.provolatile = 'v' AND p.prokind = 'f'
                      AND p.prolang = (SELECT oid FROM pg_language WHERE lanname = 'plpgsql') AND p.prorettype = 'jsonb'::regtype AND NOT p.proretset AND p.pronargs = 6
                      AND pg_get_userbyid(p.proowner) = 'postgres' AND p.proconfig = ARRAY['search_path=public, pg_temp'] AND position(chr(34) IN p.prosrc) = 0
                      AND concat_ws('|', pg_get_function_arguments(p.oid), pg_get_function_result(p.oid), p.proisstrict, p.proparallel, p.proleakproof, p.procost, p.prorows) = c_atr_salveaza)
     OR (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname = 'fn_cf_salveaza') <> 1
     OR (SELECT array_agg(q.x ORDER BY q.x COLLATE "C") FROM (
           SELECT (CASE WHEN a.grantee = 0 THEN 'PUBLIC' ELSE pg_get_userbyid(a.grantee)::text END) || '|' || pg_get_userbyid(a.grantor) || '|' || a.privilege_type || '|' || a.is_grantable::text AS x
             FROM pg_proc p CROSS JOIN LATERAL aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a WHERE p.oid = v_s) q)
        IS DISTINCT FROM ARRAY['authenticated|postgres|EXECUTE|false', 'postgres|postgres|EXECUTE|false']
     OR obj_description(v_s, 'pg_proc') NOT LIKE '20270326a: salvarea comenzii furnizor%' THEN
    RAISE EXCEPTION '20270326a post: fn_cf_salveaza nu e cea livrata (corp / atribute / drepturi / comentariu)';
  END IF;
  -- plasa pragului: acelasi oid, corpul nou, atributele si drepturile de dinainte, acelasi trigger
  IF v_prag IS NULL OR v_prag::text IS DISTINCT FROM current_setting('gazpet.f326_prag_oid', true)
     OR NOT EXISTS (SELECT 1 FROM pg_proc p WHERE p.oid = v_prag AND md5(replace(p.prosrc, chr(13), '')) = c_prag_nou AND p.prosecdef AND p.provolatile = 'v' AND p.prokind = 'f'
                      AND p.prolang = (SELECT oid FROM pg_language WHERE lanname = 'plpgsql') AND p.prorettype = 'trigger'::regtype AND NOT p.proisstrict AND p.pronargs = 0
                      AND pg_get_userbyid(p.proowner) = 'postgres' AND p.proconfig = ARRAY['search_path=public, pg_temp'])
     OR (SELECT string_agg(q.x, ',' ORDER BY q.x COLLATE "C") FROM (
           SELECT (CASE WHEN a.grantee = 0 THEN 'PUBLIC' ELSE pg_get_userbyid(a.grantee)::text END) || '|' || a.privilege_type AS x
             FROM pg_proc p CROSS JOIN LATERAL aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a WHERE p.oid = v_prag) q) IS DISTINCT FROM 'postgres|EXECUTE'
     OR NOT EXISTS (SELECT 1 FROM pg_trigger t WHERE t.tgrelid = v_cfl AND t.tgname = 'trg_cfl_prag_aprobare' AND NOT t.tgisinternal AND t.tgfoid = v_prag
                      AND t.tgtype = 21 AND t.tgenabled = 'O' AND t.tgqual IS NULL AND t.tgnargs = 0 AND (SELECT count(*) FROM unnest(t.tgattr)) = 3
                      AND regexp_replace(pg_get_triggerdef(t.oid), 'public\.', '', 'g') = c_trg_prag)
     OR (SELECT count(*) FROM pg_trigger t WHERE NOT t.tgisinternal AND t.tgfoid = v_prag) <> 1 THEN
    RAISE EXCEPTION '20270326a post: fn_cfl_prag_aprobare nu are corpul livrat / atributele de dinainte sau trigger-ul ei s-a schimbat';
  END IF;
  -- jurnalul: CHECK-ul nou exact
  IF (SELECT pg_get_constraintdef(k.oid) FROM pg_constraint k WHERE k.conrelid = v_j AND k.conname = 'comenzi_furnizor_intentii_rpc_check') IS DISTINCT FROM c_check_nou THEN
    RAISE EXCEPTION '20270326a post: CHECK-ul jurnalului intentiilor nu e cel livrat';
  END IF;
  -- restul functiilor din public, politicile / trigger-ele / drepturile / celelalte constrangeri ale celor trei tabele: neschimbate
  IF (SELECT 'f' || count(*) || ':' || coalesce(md5(string_agg(concat_ws(':', p.oid::regprocedure::text, md5(p.prosrc), p.prosecdef,
        coalesce(p.proconfig::text, '-'), coalesce(p.proacl::text, '-'), pg_get_userbyid(p.proowner), p.provolatile, p.prokind, p.proisstrict, p.proparallel,
        pg_get_function_arguments(p.oid)), ',' ORDER BY p.oid::regprocedure::text COLLATE "C")), '-')
        FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.oid NOT IN (v_prag, v_s)) IS DISTINCT FROM current_setting('gazpet.f326_alte', true) THEN
    RAISE EXCEPTION '20270326a post: alte functii din public s-au schimbat';
  END IF;
  IF (SELECT string_agg(
        (SELECT 'p' || count(*) || ':' || coalesce(md5(string_agg(po.polname || ':' || po.polcmd::text || ':' || po.polpermissive::text || ':'
             || array_to_string(po.polroles, '+') || ':' || coalesce(pg_get_expr(po.polqual, po.polrelid), '-') || ':' || coalesce(pg_get_expr(po.polwithcheck, po.polrelid), '-'),
             ',' ORDER BY po.polname COLLATE "C")), '-') FROM pg_policy po WHERE po.polrelid = c.oid)
        || ' t' || (SELECT count(*) || ':' || coalesce(md5(string_agg(t.tgname || ':' || pg_get_triggerdef(t.oid) || ':' || t.tgenabled::text, ',' ORDER BY t.tgname COLLATE "C")), '-')
             FROM pg_trigger t WHERE t.tgrelid = c.oid AND NOT t.tgisinternal)
        || ' r' || coalesce(c.relacl::text, '-') || ':' || c.relrowsecurity::text || ':' || c.relforcerowsecurity::text
        || ' k' || (SELECT count(*) || ':' || coalesce(md5(string_agg(k.conname || ':' || pg_get_constraintdef(k.oid), ',' ORDER BY k.conname COLLATE "C")), '-')
             FROM pg_constraint k WHERE k.conrelid = c.oid AND NOT (c.oid = v_j AND k.conname = 'comenzi_furnizor_intentii_rpc_check')),
        ' | ' ORDER BY c.oid) FROM pg_class c WHERE c.oid IN (v_cf, v_cfl, v_j)) IS DISTINCT FROM current_setting('gazpet.f326_tab', true) THEN
    RAISE EXCEPTION '20270326a post: politicile / trigger-ele / drepturile / constrangerile comenzii, liniilor sau jurnalului s-au schimbat';
  END IF;
  IF current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270326a_achizitii_comanda_salvare_server:' || txid_current() THEN
    RAISE EXCEPTION '20270326a: garda finala invalida';
  END IF;
  PERFORM set_config('gazpet.f326_prag_oid', '', true);
  PERFORM set_config('gazpet.f326_alte', '', true);
  PERFORM set_config('gazpet.f326_tab', '', true);
END $post$;
NOTIFY pgrst, 'reload schema';
