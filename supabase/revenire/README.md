# supabase/revenire/ — rollback-uri tehnice (NU migrări)

Aici stau fișierele de revenire tehnică ale patch-urilor de securitate. **Nu sunt migrări forward** și nu se aplică odată cu patch-ul.

## De ce e un director separat
- **Niciun runner nu parcurge acest director.** Migrările se aplică manual, fișier cu fișier (MCP `apply_migration`, cu conținutul exact al fișierului). În repo nu există `supabase/config.toml` și nici un flux `supabase db push` care să enumere directoare.
- **CI-ul nu-l atinge.** `.github/workflows/*` referă doar fișiere anume din `supabase/migrations/` (ex. `supabase/migrations/20260929b_ofertare_derogare_audit*.sql`), ca trigger de cale. Scripturile din `scripts/pg/` citesc fișiere numite explicit. Nimic nu referă `supabase/revenire/`. Harness-ul `scripts/test_sec_rsvti.sh` verifică static ambele lucruri, la fiecare rulare (pasul S).
- Armarea care face un rollback să eșueze **nu e** același lucru cu excluderea lui: un rollback descoperit ca migrare ar opri tot traseul de migrări. De aceea mutarea.

## Statut
Fiecare fișier de aici e **artefact de test / revenire excepțională, fără GO de execuție**. Harness-ul îl folosește ca să dovedească faptul că migrarea se desface curat. O folosire în producție cere decizia explicită a lui Răzvan, cu motivul consemnat, plus un review separat (Copilot). Comutatorul de armare nu e o autorizare.

## 20261003c — SEC RSVTI (`20261003c_sec_rsvti_poarta_jurnal_ROLLBACK.sql`)
Redeschide gaura RSVTI (RPC fără poartă, jurnal falsificabil). Revenirea care păstrează poarta e descrisă în `docs/SECURITATE_PATCH_RSVTI.md` §6.

**Procedura (doar după decizie + review).** Fișierul nu conține `BEGIN`/`COMMIT`, deci gestionarul tranzacției e operatorul. Se trimite **un singur string**:
```sql
BEGIN;
SELECT set_config('gazpet.rollback_tehnic_20261003c', 'REDESCHIDE_GAURA_RSVTI:' || txid_current(), true);
-- <conținutul exact al fișierului>
COMMIT;
```
1. Preview read-only: md5-urile curente (RPC, helper, politica jurnalului) și `SELECT * FROM pg_db_role_setting`.
2. Execuția string-ului de mai sus.
3. Verificare read-only: RPC `md5(prosrc)` = `527c0e4708dfe1f88cec03a77b6a26dd`, semnătura cu `DEFAULT CURRENT_DATE`, helper absent.

**Siguranțe:**
- Armarea e legată de tranzacția curentă (`txid_current()`): o setare rămasă în sesiune, una dintr-o tranzacție anterioară sau eșuată și o armare persistentă (`ALTER DATABASE/ROLE … SET`, verificată în `pg_db_role_setting`, cu numele comparat prin `lower()`) sunt refuzate.
- Precondițiile cer starea exactă a patch-ului. Postcondițiile cer starea exactă din 29.09.
- La final, fișierul dezarmează și sesiunea.

## 20260930k — garda citirii automate Ofertare (`20260930k_ofertare_ingest_garda_ROLLBACK.sql`, PR #553)
Scoate tabelul `ofertare_ingest_garda` și cele 4 funcții. Cu edge-ul `ofertare-ingest-doc` v13 deployat, citirea automată se oprește complet (fail-closed). Revenirea la v12 e o decizie separată.

**Procedura (doar după decizie + review).** Un singur string:
```sql
BEGIN;
SELECT set_config('gazpet.revenire_20260930k', 'SCOATE_GARDA_INGEST:' || txid_current(), true);
-- <conținutul exact al fișierului>
COMMIT;
```
Siguranțele (armare legată de txid, refuz la armare persistentă, precondiție pe amprenta exactă, DROP fără CASCADE) sunt descrise în antetul fișierului.
## 20261003d — SEC HR tokenuri concediu (NEAPLICAT)

Fișierele de aici **nu sunt migrări** și **nu le parcurge niciun runner** (Supabase CLI/MCP citesc doar
`supabase/migrations/`; CI-ul referă doar fișiere anume de acolo). Sunt reveniri tehnice păstrate pentru
test și pentru o eventuală revenire excepțională.

Reguli:
- **Fără GO de execuție.** Un fișier de aici se rulează doar la cererea explicită a lui Răzvan, după o decizie
  și un review specifice (Copilot). Existența comutatorului de armare nu e autorizare.
- **Gestionarul tranzacției e operatorul**: fișierele nu conțin `BEGIN/COMMIT`; se trimit într-un singur string
  `BEGIN; SELECT set_config('<comutator>', '<valoare>:' || txid_current(), true); <fișier> COMMIT;`
  (valoarea exactă e scrisă în antetul fiecărui fișier). Armarea persistentă (`ALTER DATABASE/ROLE … SET`) e refuzată.
- Fiecare fișier pornește doar dintr-o stare exactă cunoscută și are postcondiție înainte de `COMMIT`.
## 20261003e — SEC trezorerie (NEAPLICAT)

Reveniri tehnice (rollback) pentru migrările de securitate. **Nu sunt migrări forward.**

- Directorul e în afara `supabase/migrations/`, singurul pe care convenția Supabase CLI îl descoperă automat. Nimic de aici nu se aplică odată cu un patch.
- Un fișier de aici nu are GO de execuție implicit. Se folosește doar la o revenire excepțională, cu decizia lui Răzvan și review, prin procedura din antetul fișierului.
- Fișierele nu conțin `BEGIN`/`COMMIT`. Operatorul trimite un singur string, iar armarea stă în aceeași tranzacție, legată de `txid_current()`. Exemplu: `BEGIN; SELECT set_config('gazpet.rollback_tehnic_<id>', '<TOKEN>:' || txid_current(), true); <fișier> COMMIT;`.
- Fiecare revenire refuză armarea persistentă (`pg_db_role_setting`), pornește doar din starea exactă a patch-ului, are postcondiție înainte de COMMIT și se dezarmează la final.
## 20261001a — J05 gardă derogări Ofertare (NEAPLICAT)

Artefacte de **revenire** (rollback tehnic, oprire controlată). **Nu sunt migrări**: niciun runner nu parcurge directorul ăsta (`supabase db push`, `apply_migration` și harness-urile citesc doar `supabase/migrations/`).

- Fiecare fișier are antetul lui: ce redeschide, cine îl poate cere, cum se armează.
- Rollback-urile tehnice redeschid o gaură de securitate. Se rulează doar la cererea explicită a lui Răzvan, după decizie și review specifice (Copilot). Existența fișierului sau a comutatorului de armare nu e autorizare.
- Gestionarul tranzacției e operatorul. Fișierele nu conțin `BEGIN`/`COMMIT` și se trimit într-un singur string: `BEGIN;` + armarea legată de `txid_current()` + fișierul + `COMMIT;`.
- Directorul poate apărea și pe alte branch-uri, cu alte fișiere. La merge se păstrează toate fișierele, iar README-ul se unește.

## 20261005a — SEC RSVTI P1b + jurnal A (`20261005a_sec_rsvti_p1b_jurnal_insert_ROLLBACK.sql`)
Readuce starea 20261003c (poarta RPC rămâne): redeschide scrierea directă `rsvti_*` de către HR și INSERT-ul direct în jurnal. Același statut: fără GO de execuție.
```sql
BEGIN;
SELECT set_config('gazpet.rollback_tehnic_20261005a', 'REDESCHIDE_P1B_RSVTI:' || txid_current(), true);
-- <conținutul exact al fișierului>
COMMIT;
```
Precondiții = exact 20261005a; postcondiții = exact 20261003c (RPC `6185a9dd…`, fără trigger/funcții P1b, INSERT authenticated pe jurnal). Testat în `scripts/test_sec_rsvti_p1b.sh` pasul 6.
## 20261003b — SEC Ofertare (APLICAT 01.10, v20261001130000)

Aici stau fișierele de revenire ale patch-ului de securitate Ofertare 20261003b. Nu sunt migrări forward și nu trebuie descoperite ca migrări.

| Fișier | Ce face | Cine decide |
|---|---|---|
| `20261003b_sec_ofertare_porti_alege_inventar_OPRIRE_CONTROLATA.sql` | Păstrează corpurile patch-ului și retrage EXECUTE pe cele 2 funcții (authenticated, anon, PUBLIC, service_role). Funcționalitatea se **oprește**, nu se redeschide. | Răzvan, explicit (schimbare de drepturi). Efectivă doar după verificarea separată și reconcilierea apelurilor în curs (docs §12.3). |
| `20261003b_sec_ofertare_porti_alege_inventar_REPORNIRE.sql` | **Singura** ieșire din oprire: doar din starea „oprire”, reface GRANT-urile patch-ului; postcondiție = patch (ACL + privilegii efective). Migrarea refuză starea „oprire” (runda 4). | Răzvan, explicit. |
| `20261003b_sec_ofertare_porti_alege_inventar_ROLLBACK.sql` | ROLLBACK TEHNIC: readuce starea live din 29.09 și **redeschide bypass-ul**. Artefact **fără GO de execuție**. | Doar la cererea explicită a lui Răzvan, după o decizie și un review Copilot specifice. |

### De ce nu le rulează nimeni automat
- Niciun runner nu parcurge directorul: nu există `supabase/config.toml`, niciun workflow nu rulează `supabase db push`/`migration`, iar `.github/workflows/ofertare-regresie.yml` referă doar fișiere anume din `supabase/migrations` ca trigger de cale.
- `scripts/test_sec_ofertare.sh` verifică asta la fiecare rulare (pasul 0).

### Cum se execută (gestionarul tranzacției e operatorul)
Fișierele nu conțin `BEGIN`/`COMMIT`; fiecare e un singur bloc `DO`. Se trimit ca **un singur string** (ex. `execute_sql`), cu armarea legată de tranzacția curentă:

```sql
BEGIN;
SELECT set_config('gazpet.oprire_controlata_20261003b', 'OPRESTE_ALEGE_SI_PERECHE:' || txid_current(), true);
<conținutul integral al fișierului de oprire>
COMMIT;
```

Repornirea: `gazpet.repornire_20261003b` = `'REPORNESTE_ALEGE_SI_PERECHE:' || txid_current()`. Rollback-ul tehnic: `gazpet.rollback_tehnic_20261003b` = `'REDESCHIDE_BYPASS:' || txid_current()`.

Migrarea forward NU se rulează așa: ea trece doar prin `scripts/livrare_migrare.sh` (psql `--single-transaction`: marcaj de livrare + migrare + înregistrare în `schema_migrations`).

O armare din altă tranzacție (SET de sesiune, `set_config(…, false)`, o tranzacție eșuată, o conexiune refolosită) are alt txid și e refuzată. Armarea persistentă (`ALTER DATABASE/ROLE … SET`) e refuzată. Fiecare fișier verifică înainte de COMMIT că starea rezultată e exact cea țintă; altfel se anulează tot. Detalii: `docs/SECURITATE_PATCH_OFERTARE.md` §7 și §11.

## 20261006a — SEC F1b MAINTAIN (`20261006a_sec_f1b_maintain_revoke_ROLLBACK.sql`, NEAPLICAT)
Redă MAINTAIN exact pe lista live din 01.10, recitită după #540/#541 (474 relații) + default ACL postgres; **redeschide** gaura. Fără GO de execuție.
```sql
BEGIN;
SELECT set_config('gazpet.rollback_tehnic_20261006a', 'REDESCHIDE_MAINTAIN:' || txid_current(), true);
-- <conținutul exact al fișierului>
COMMIT;
```
Testat în `scripts/test_sec_f1b_maintain.sh` pasul 5.

## 20261006b — IBAN garanții (`20261006b_sec_garantii_iban_ROLLBACK.sql`, NEAPLICAT)
Readuce starea live din 01.10 (SELECT pe tot tabelul `garantii`, view/RPC cu `g.iban` direct, fără `fn_garantie_iban`) și **redeschide expunerea IBAN**. Fără GO de execuție.
```sql
BEGIN;
SELECT set_config('gazpet.rollback_tehnic_20261006b', 'REDESCHIDE_IBAN_GARANTII:' || txid_current(), true);
-- <conținutul exact al fișierului>
COMMIT;
```
Testat în `scripts/test_sec_garantii_iban.sh` pasul 5.
## 20261005b — RLS garanții (`20261005b_rls_garantii_scriere_ROLLBACK.sql`)
Redeschide scrierea pentru orice cont logat pe `garantii`, `gbe_polite`, `gbe_restituiri`, `contracte_terti` (politicile din 01.10) și șterge `fn_poate_scrie_garantii()`. Același statut: fără GO de execuție.
```sql
BEGIN;
SELECT set_config('gazpet.revenire_20261005b', 'REDESCHIDE_GARANTII:' || txid_current(), true);
-- <conținutul exact al fișierului>
COMMIT;
```
Precondiție = md5 politici `baf4aced…` (patch); postcondiție = `62f69c59…` (live 01.10). Testat în `scripts/test_rls_garantii.sh` pasul 5.

## 20261002b — Conturi, follow-up P2 (`20261002b_conturi_p2_followup_ROLLBACK.sql`, NEAPLICAT)
Readuce EXACT starea live r11 a pachetului Conturi (c v20261001230000 / d v20261001231500): cele 6 funcții înlocuite de `20261002b` (r2: + `fn_cont_coada_pune`) revin verbatim la corpurile din `20260929c` / `20260929d` (md5 r11) și coloanele `conturi_inchideri_coada.amanari` / `ultima_amanare_alertata` dispar. **Redeschide cele 4 P2** acceptate ca risc documentat pe #529 (deadlock la legarea pe loturi, garda fără tgqual/tgattr, notificări pierdute fără reluare, amânare nelimitată la contenție). Fără GO de execuție.
```sql
BEGIN;
SELECT set_config('gazpet.rollback_tehnic_20261002b', 'REVINE_P2_FOLLOWUP:' || txid_current(), true);
-- <conținutul exact al fișierului>
COMMIT;
```
Precondiție = md5 propriu 20261002b pe toate cele 6 funcții + coloanele prezente; postcondiție = md5 live r11 + ACL-uri neschimbate + coloanele absente; dezarmare la final. Testat în `scripts/test_conturi_ciclu_viata.sh --rollback` (harness-ul citește rollback-ul din `supabase/revenire/` și îl armează după antetul `-- harness-armare: <guc> <token>`; schema de după rollback = schema de după `20260929e`).

## 20261002c — Conturi, corecție gate 0e (`20261002c_conturi_0e_nowait_param_ROLLBACK.sql`, NEAPLICAT)
Readuce EXACT starea live r4 a lui `20261002b` (v20261002124500): `fn_cont_leaga_automat` revine verbatim la corpul din `20261002b` (md5 `a32cb851…`, cu cele două `PERFORM set_config(...)`) și `fn_cont_lot_nowait(boolean)` dispare. **Redeschide incidentul gate 0e** (`scripts/control_0e.sql` ⇒ 1 rând: `fn_cont_leaga_automat [set_config]`) — nu e o altă rezolvare. Fără GO de execuție. Ordine: ÎNAINTEA revenirii `20261002b` (care cere md5 `a32cb851…`).
```sql
BEGIN;
SELECT set_config('gazpet.rollback_tehnic_20261002c', 'REVINE_0E_NOWAIT:' || txid_current(), true);
-- <conținutul exact al fișierului>
COMMIT;
```
Precondiție = md5 propriu 20261002c (`b07f3800…` / `0477bce8…`), ACL-uri, unicitate, niciun alt apelant al lui `fn_cont_lot_nowait`; postcondiție = md5 live r4 pe `fn_cont_leaga_automat` + `fn_cont_revalideaza_candidat` (`ecbbd64c…`) + `fn_cont_lock_chei` (`db9b9899…`), ACL-uri neschimbate, funcția nouă absentă; dezarmare la final. Testat în `scripts/test_conturi_ciclu_viata.sh --rollback` (armare după antetul `-- harness-armare:`; schema de după revenire = schema de după `20261002b`).

## 20261002e — tip nou de garanție „car” (`20261002e_garantii_tip_car_ROLLBACK.sql`, NEAPLICAT)
Readuce `garantii_tip_check` la cele 4 valori din 02.10 și scoate `fn_garantii_tipuri()`. Nu redeschide o gaură de securitate, dar **refuză dacă există rânduri cu `tip = 'car'`** (datele nu se ating de aici — decizie separată). Același statut: fără GO de execuție.
```sql
BEGIN;
SELECT set_config('gazpet.rollback_tehnic_20261002e', 'SCOATE_TIP_CAR:' || txid_current(), true);
-- <conținutul exact al fișierului>
COMMIT;
```

## 20261003a — bilete la ordin pe polițe (`20261003a_garantii_bilete_ordin_ROLLBACK.sql`, NEAPLICAT)
Scoate tabela `garantii_bilete_ordin` (cu secvența, indecșii, politicile, triggerul ei), amprentele `bo_scadent`/`bo_expirat` din `garantii_alerte_amprenta` și readuce `garantii_alerte()` la corpul live din 02.10 (md5 `fd35c645…`, inclus verbatim în fișier; ACL-ul rămâne neatins). **Revenirea reintroduce cele două buguri reparate de 20261003a** în blocul vechi al `garantii_alerte()` — `modul = 'financiar'` (respins de `notifications_modul_check`) și `ON CONFLICT (garantie_id, fel)` ambiguu cu coloanele OUT — pentru că readuce corpul vechi exact (e revenire, nu reparație): după revenire, prima garanție care intră pe o ramură veche oprește din nou toată execuția cronului. Nu redeschide o gaură de securitate, dar **refuză dacă tabela are rânduri** (evidența biletelor nu se șterge de aici — decizie separată). Notificările deja trimise rămân. Același statut: fără GO de execuție.
```sql
BEGIN;
SELECT set_config('gazpet.rollback_tehnic_20261003a', 'SCOATE_BILETE_ORDIN:' || txid_current(), true);
-- <conținutul exact al fișierului>
COMMIT;
```
Precondiție = tabela există și e goală + md5-ul propriu 20261003a pe `garantii_alerte()` (`bd170a0f…`); postcondiție = starea live (fără tabelă/secvență, md5 `fd35c645…`, ACL neatins, fără amprente `bo_*`); dezarmare la final. Testat în `scripts/test_garantii_bilete_ordin.sh` pasul 6 (schelet: `supabase/tests/garantii_bilete_ordin_schelet.sql`). Migrarea: sha256 `a115d367…` (vezi PR), validator OK.

## 20261002d — SEC IBAN GBE contracte (`20261002d_sec_gbe_iban_ROLLBACK.sql`, NEAPLICAT)
Readaugă coloana `contracte_terti.gbe_cont_iban` (la FINALUL listei — PostgreSQL nu păstrează poziția), copiază valorile înapoi din `contracte_terti_gbe_cont`, readuce `v_gbe_per_contract` cu `c.gbe_cont_iban` direct (md5 live `b9861ba0…`) și șterge funcțiile `fn_gbe_cont_iban` / `fn_gbe_cont_iban_set` și tabela nouă. **Redeschide** expunerea IBAN pentru orice cont logat. Fără GO de execuție.
```sql
BEGIN;
SELECT set_config('gazpet.rollback_tehnic_20261002d', 'REDESCHIDE_IBAN_GBE:' || txid_current(), true);
-- <conținutul exact al fișierului>
COMMIT;
```
Precondiții = exact starea patch-ului (tabela + funcțiile există, coloana lipsește, view-ul trece prin funcție); postcondiții = starea live din 02.10 (valorile înapoi 1:1, 55 de coloane cu `gbe_cont_iban text`, SELECT pe tabel, fără funcții/tabelă nouă). După revenire, migrarea NU se mai poate reaplica fără re-amprentare (precondiția 0c cere ordinea live a coloanelor). UI-ul (`GbeEvidenta.jsx`) de pe `main` citește IBAN-ul prin RPC: după revenire, fișa GBE nu mai arată contul până se revine și codul. Testat în `scripts/test_sec_gbe_iban.sh` pasul 5.

## 20260930h — CTC F1 cărți tehnice (`20260930h_ctc_carti_tehnice_f1_ROLLBACK.sql`, mutat din `supabase/migrations/` la 05.10.2026)
Șterge cărțile, pozițiile și template-urile CTC + bucketul `ctc-documente` (după golirea lui din Storage). Migrarea F1 e aplicată pe live din 30.09.2026 (#548/#550). Fișierul nu are gardă de armare și e **distructiv**: stătea în `supabase/migrations/`, unde un `supabase db push` l-ar fi rulat ca migrare — de aceea a fost mutat aici (restanța task #6 din `handoff_ctc`). Fără GO de execuție; doar la cererea explicită a lui Răzvan, după preview pe datele CTC existente.

## 20261030b — un contract ↔ un proiect din Execuție (`20261030b_executie_contract_id_unic_ROLLBACK.sql`, NEAPLICAT)
Scoate indexul unic parțial `executie_proiecte_contract_id_unic`. Nu atinge date și nu redeschide o gaură de securitate: regula 1:1 contract ↔ proiect rămâne doar în UI (Administrativ dezleagă înainte să lege; „Leagă” din Execuție ascunde contractele ocupate), deci revine cursa dintre două sesiuni care leagă același contract. Postcondiție = indexul nu mai există. Fără gardă de armare (nedistructiv); tot fără GO de execuție. Testat în `scripts/test_executie_contract_id_unic.sh` pasul 4 (schelet: `supabase/tests/executie_contract_id_unic_schelet.sql`).

## 20261030c — BMW CarData append-only (`20261030c_bmw_cardata_ROLLBACK.sql`, NEAPLICAT)
Scoate `v_bmw_cardata_vs_evogps`, `bmw_cardata_brut`, `bmw_cardata_locatii`, `bmw_cardata_citiri` (cu triggerele și politicile lor) și cele 6 funcții `bmw_cardata_*`; nu atinge `logistica_*` (view-ul doar le citea). Citirile sunt date de audit, deci două niveluri de armare: `SCOATE_BMW_CARDATA` merge DOAR pe tabele goale; `SCOATE_BMW_CARDATA_CU_DATE` pierde citirile, locațiile și brutul (export înainte, decizie explicită). Fără GO de execuție.
```sql
BEGIN ISOLATION LEVEL READ COMMITTED;   -- obligatoriu: la REPEATABLE READ / SERIALIZABLE fișierul refuză (Jakarinos r2 P1)
SELECT set_config('gazpet.rollback_tehnic_20261030c', 'SCOATE_BMW_CARDATA:' || txid_current(), true);
-- <conținutul exact al fișierului>
COMMIT;
```
Precondiție = exact obiectele patch-ului (4 relații + 6 funcții, niciun alt view dependent); armare persistentă = refuz; `LOCK TABLE … IN ACCESS EXCLUSIVE MODE` pe toate trei tabelele (cu `lock_timeout` 5 s) ÎNAINTEA verificării „goale”, ca un INSERT concurent să nu fie numărat 0 și apoi șters de DROP (Jakarinos r1 P1-2); DROP fără CASCADE; postcondiție = niciun obiect `bmw_cardata_*`; dezarmare la final. Testat în `scripts/test_bmw_cardata.sh` pasul 5 (nearmat → refuz; armat simplu peste date → refuz; CU_DATE → scos; reaplicare → suita; cursă cu două sesiuni → revenirea așteaptă și refuză, mutantul fără LOCK pierde rândul; aceeași cursă la REPEATABLE READ și SERIALIZABLE → refuz explicit de izolare, mutantul fără garda de izolare pierde rândul la RR; armat simplu pe tabele goale → scos).

## 20261103a — HR «Citește orice»: proveniența structurală `sursa_inbox_id` (`20261103a_hr_doc_sursa_inbox_ROLLBACK.sql`, NEAPLICAT)
Scoate trigger-ele `trg_hr_docp_sursa_inbox_verifica` (BEFORE INSERT, garda de proveniență — review extern #821) și `trg_hr_docp_sursa_inbox_imutabil` (BEFORE UPDATE), funcțiile `hr_docp_sursa_inbox_verifica()` / `hr_docp_sursa_inbox_imutabil()`, indexul unic `hr_documente_personale_sursa_inbox_unic` și coloana `hr_documente_personale.sursa_inbox_id`. Nu redeschide o gaură de securitate, dar redeschide cursa „două taburi pe același rând din coadă → două documente” și **refuză dacă vreun document are `sursa_inbox_id`** (nu se scoate o coloană cu date — decizie separată întâi). Consecință (limitarea b din antetul migrării): după prima folosire revenirea BD nu mai trece, deci o problemă în UI se repară cu un build nou (forward-fix), nu cu UI-ul de dinainte de #821. **Golirea datelor NU merge cu `UPDATE … SET sursa_inbox_id = NULL`**: `trg_hr_docp_sursa_inbox_imutabil` îl refuză intenționat cu 23514 pentru oricine, inclusiv `postgres` / `service_role` (testul T9c). Pasul separat, aprobat de Răzvan (preview → da → apply, cu `array_agg(id)` pentru refacere), are doar două căi: (a) dezactivarea trigger-ului în aceeași tranzacție cu golirea (`ALTER TABLE public.hr_documente_personale DISABLE TRIGGER trg_hr_docp_sursa_inbox_imutabil; UPDATE …; ENABLE TRIGGER …`, sau `session_replication_role = replica`, care oprește TOATE trigger-ele, inclusiv `trg_hr_docp_modificat_la`) — se pierde doar proveniența; (b) ștergerea documentelor respective — se pierd documentele, nu doar proveniența. Înainte se revine și UI-ul (`CitesteOricePanel` și `HrAngajatNouWizard` cer coloana; fără ea salvarea HR se oprește cu „migrarea pentru sursa_inbox_id nu e aplicată”). Fără GO de execuție.
```sql
BEGIN ISOLATION LEVEL READ COMMITTED;   -- obligatoriu: la REPEATABLE READ / SERIALIZABLE fișierul refuză
SELECT set_config('gazpet.revenire_20261103a', 'SCOATE_SURSA_INBOX:' || txid_current(), true);
-- <conținutul exact al fișierului>
COMMIT;
```
Precondiție = exact obiectele patch-ului (coloana bigint, indexul, cele două funcții și cele două trigger-e; niciun view pe coloană); armare persistentă = refuz; `LOCK TABLE public.hr_documente_personale IN ACCESS EXCLUSIVE MODE` (cu `lock_timeout` 5 s) ÎNAINTEA numărării `sursa_inbox_id IS NOT NULL`; DROP fără CASCADE; `NOTIFY pgrst`; postcondiție = niciun obiect al patch-ului; dezarmare la final. Testat în `scripts/test_hr_doc_sursa_inbox.sh` pasul 4 (schelet: `supabase/tests/hr_doc_sursa_inbox_schelet.sql`).

## 20261131e — „❓ Întreabă echipa” din cercetare (`20261131e_intrebari_cercetare_surse_ROLLBACK.sql`, NEAPLICAT)
Readuce starea exactă de după `20261105a`: scoate coloanele `surse` / `de_verificat_la` / `interogari_web`, starea `de_verificat`, jurnalul `intrebari_preluari`, funcțiile `fn_intrebari_de_verificat` / `fn_intrebari_reia` și semnătura cu 8 parametri a lui `fn_intrebari_raspunde`; readuce verbatim corpurile din `20261105a` (`fn_intrebari_raspunde` cu 6 parametri, `fn_intrebari_preia`, `fn_intrebari_amana`, `fn_intrebari_inainte_insert`). Nu redeschide o gaură (fără reluare în UI, plafonul revine la numărarea din `preluat_la` / `raspuns_la`). Fără GO de execuție. Ordinea: întâi edge-ul v1 + workerul vechi, apoi fișierul.
Două niveluri de armare: `SCOATE_CERCETARE` **refuză** dacă există date noi (surse / interogări nenule, `de_verificat`, `de_verificat_la`, preluări în jurnal după livrare); `SCOATE_CERCETARE_ARHIVEAZA` (decizie Răzvan) le copiază explicit în `intrebari_cercetare_arhiva_20261131e` (RLS, fără politici, SELECT doar `service_role`), trece `de_verificat` → `raspuns`, apoi scoate.
```sql
BEGIN ISOLATION LEVEL READ COMMITTED;   -- obligatoriu: la REPEATABLE READ / SERIALIZABLE fișierul refuză
SELECT set_config('gazpet.revenire_20261131e', 'SCOATE_CERCETARE:' || txid_current(), true);
-- <conținutul exact al fișierului>
COMMIT;
```
Armare legată de txid (în afara unei tranzacții explicite = refuz); armare persistentă = refuz; `LOCK TABLE intrebari_tehnice, intrebari_preluari IN ACCESS EXCLUSIVE MODE` (cu `lock_timeout` 5 s) ÎNAINTEA numărării datelor noi; precondiție = obiectele exacte ale lui 20261131e (semnături, coloane, constrângeri, corpurile noi recunoscute după jurnal, nicio vedere pe coloanele noi); DROP fără CASCADE; `NOTIFY pgrst`; postcondiție = starea 20261105a (semnături, ACL, corpuri fără jurnal, constrângerea cu 4 stări); dezarmare la final. Runda 3 (review r2 P2-4): postcondiția verifică arhiva DOAR prin OID-ul din `to_regclass()`, într-un bloc separat pe calea ARHIVEAZA (înainte, literalul `'…arhiva…'::regclass` făcea revenirea standard, fără arhivă, să pice). Netestat încă pe o clonă PG (sesiunea care l-a scris nu are acces la BD) — înainte de orice folosire: `supabase/tests/20261131e_intrebari_cercetare_surse_dryrun.sql` (T1 apply → revenire standard → re-apply, T2 revenire cu arhivă) pe clonă izolată.

## 20261103c — storage ai-documente-inbox (`20261103c_ai_inbox_storage_politici_ROLLBACK.sql`, NEAPLICAT)
**Redeschide gaura de confidențialitate** (și rândul falsificat exploatabil prin edge-urile service_role): recreează exact `ai_inbox_obj_all` (FOR ALL TO authenticated, doar `bucket_id`) și scoate `ai_inbox_obj_insert` / `_select` / `_delete`, trigger-ele `trg_ai_inbox_fisier_legat` / `trg_ai_inbox_fisier_imutabil`, funcțiile `ai_inbox_fisier_legat()` / `ai_inbox_fisier_imutabil()` și indexul unic `idx_ai_inbox_fisier_path`. Fără GO de execuție; o cale de upload nouă refuzată se repară cu o migrare nouă (forward-fix), nu prin revenire. Fișierele șterse între timp nu se recuperează (bucket fără versionare).
```sql
BEGIN;
SELECT set_config('gazpet.revenire_20261103c', 'REDESCHIDE_INBOX_STORAGE:' || txid_current(), true);
-- <conținutul exact al fișierului>
COMMIT;
```
Armare verificată înaintea lock-urilor; `LOCK` `ai_documente_inbox` (SHARE ROW EXCLUSIVE) apoi `storage.objects` (ACCESS EXCLUSIVE) înaintea verificării stării (ordinea unui INSERT în coadă, al cărui trigger citește storage — fără ciclu de deadlock); nu atinge E3 (`izo_doc_*`); precondiție = exact patch-ul (expresiile comparate cu aceleași constante ca postcondiția migrării; definiția indexului unic; atributele, ACL-ul și corpul — md5 cu spațiile albe comprimate — ale celor două funcții; tipul / funcția / starea celor două trigger-e); armare persistentă = refuz; DROP fără CASCADE; postcondiție = exact politica veche, niciun obiect al patch-ului; dezarmare. Testat în `scripts/test_ai_inbox_storage_politici.sh` pasul 4 (inclusiv refuz la corp de funcție / index fără UNIQUE / trigger dezactivat / ACL schimbate). Plan: `docs/HR/INBOX_STORAGE_RLS.md`.

## 20261201a — Execuție: sudurile nodului de cuplare (`20261201a_executie_noduri_suduri_ROLLBACK.sql`, NEAPLICAT)
Scoate tabelul `executie_noduri_suduri` (cu trigger-ul de proveniență și politica de citire), cele 6 funcții `fn_executie_nod_*`, politica `noduri_scheme_citire` de pe `storage.objects` și bucket-ul `noduri-scheme`. Nu redeschide o gaură de securitate, dar **refuză dacă tabelul are rânduri sau bucket-ul are fișiere** (lista sudurilor, stările bifate și imaginile schemei nu se șterg de aici — decizie separată, cu export înainte). Fără GO de execuție.
```sql
BEGIN ISOLATION LEVEL READ COMMITTED;   -- obligatoriu: altfel fișierul refuză
SELECT set_config('gazpet.revenire_20261201a', 'SCOATE_NODURI_SUDURI:' || txid_current(), true);
-- <conținutul exact al fișierului>
COMMIT;
```
Un singur bloc `DO` (un refuz nu lasă nimic să ruleze după el). Armare legată de txid, armare persistentă = refuz; precondiție = exact obiectele migrării; `LOCK` `storage.objects` apoi tabelul (ACCESS EXCLUSIVE, `lock_timeout` 5 s) înaintea verificării „gol”; DROP fără CASCADE; postcondiție = niciun obiect al migrării; dezarmare. Testat în `scripts/test_executie_noduri_suduri.sql` (T12 nearmat / cu date = refuz, cu SQLSTATE și mesaj verificate explicit; T13 armat pe gol = scos, apoi re-aplicare).

## 20261207a — Execuție: elementele de construcții ale nodului de cuplare (`20261207a_executie_noduri_constructii_ROLLBACK.sql`, NEAPLICAT)
Scoate tabelul `executie_noduri_constructii` (cu trigger-ul de proveniență, politica de citire, indexurile și CHECK-urile lui) și cele 4 funcții `fn_executie_constr_*`. Nu atinge 20261201a (sudurile, `fn_executie_nod_*`, storage). Nu redeschide o gaură de securitate, dar **refuză dacă tabelul are rânduri** (lista elementelor și etapele bifate nu se șterg de aici — decizie separată, cu export înainte). Fără GO de execuție. **Ordinea:** 20261207a se scoate ÎNAINTEA lui 20261201a (revenirea 20261201a refuză cât timp politica de aici folosește `fn_executie_nod_drept`).
```sql
BEGIN ISOLATION LEVEL READ COMMITTED;   -- obligatoriu: altfel fișierul refuză
SELECT set_config('gazpet.revenire_20261207a', 'SCOATE_NODURI_CONSTRUCTII:' || txid_current(), true);
-- <conținutul exact al fișierului>
COMMIT;
```
Un singur bloc `DO`. Armare legată de txid, armare persistentă = refuz; precondiție = starea EXACTĂ a migrării (corpul celor 4 funcții — md5 fără CR —, limbaj, DEFINER, volatilitate, search_path, proprietar, EXECUTE; trigger-ul; politica cu expresia ei; privilegiile pe tabel / coloane / secvență); nimic altceva nu depinde de tabel / funcții; `LOCK … ACCESS EXCLUSIVE NOWAIT` înaintea verificării „gol”; DROP fără CASCADE; postcondiție (inclusiv că dreptul din 20261201a a rămas); dezarmare. Testat în `scripts/test_executie_noduri_constructii.sql` (T12 nearmat / cu date = refuz; T15 revenirea 20261201a refuză cât timp tabelul există; T16 corp de funcție / politică schimbate = refuz; T13 armat pe gol = scos, apoi re-aplicare).

## 20261206a — Meteo: istoricul zilnic pe șantiere (`20261206a_meteo_istoric_zilnic_ROLLBACK.sql`, NEAPLICAT)
Scoate vederea `v_meteo_zile`, funcția `fn_meteo_praguri_seteaza`, tabelele `meteo_istoric_zilnic` și `meteo_praguri_nelucrabil` (cu politicile lor). Nu redeschide o gaură de securitate, dar **refuză dacă istoricul are rânduri sau dacă pragurile nu mai sunt cele de pornire** (datele meteo preluate și pragurile alese de owner nu se șterg de aici — decizie separată, cu export înainte). Înainte de revenire se scoate din `meteo-sync` pasul de istoric (altfel scrierea zilnică eșuează și apare în răspunsul funcției). Fără GO de execuție.
```sql
BEGIN ISOLATION LEVEL READ COMMITTED;   -- obligatoriu: altfel fișierul refuză
SELECT set_config('gazpet.revenire_20261206a', 'SCOATE_METEO_ISTORIC:' || txid_current(), true);
-- <conținutul exact al fișierului>
COMMIT;
```
Un singur bloc `DO`. Armare legată de txid, armare persistentă = refuz; precondiție = exact obiectele migrării; `LOCK` istoricul apoi pragurile (ACCESS EXCLUSIVE, `lock_timeout` 5 s) înaintea verificărilor „gol / neschimbat”; DROP fără CASCADE; postcondiție = niciun obiect al migrării; dezarmare. Testat în `scripts/test_meteo_istoric.sql` (T6 nearmat / cu rânduri / praguri schimbate = refuz, cu SQLSTATE și mesaj verificate explicit; T7 armat pe stare goală = scos, apoi re-aplicare).

## 20261211a — Execuție: fibra optică pe tronsoane (`20261211a_executie_fibra_optica_ROLLBACK.sql`, NEAPLICAT)
Scoate tabelele `executie_fibra_jurnal`, `executie_fibra_intervale`, `executie_fibra_camerete` (cu trigger-ele, politicile și constrângerile lor), trigger-ul de gardă `trg_executie_fibra_garda_tronson` de pe `executie_tronsoane` și cele 14 funcții `fn_executie_fibra_*`. Nu redeschide o gaură de securitate, dar **refuză dacă oricare tabel are rânduri** (cameretele, raportările și jurnalul nu se șterg de aici — decizie separată, cu export înainte). **Golirea** (pasul separat, aprobat de Răzvan) trece doar în aceeași tranzacție armată, după `set_config` și înaintea fișierului: altfel `trg_executie_fibra_fara_stergere_*` refuză `DELETE` / `TRUNCATE` cu 42501 pentru oricine, inclusiv `postgres`. Fără GO de execuție.
```sql
BEGIN ISOLATION LEVEL READ COMMITTED;   -- obligatoriu: altfel fișierul refuză
SELECT set_config('gazpet.revenire_20261211a', 'SCOATE_FIBRA_OPTICA:' || txid_current(), true);
-- <conținutul exact al fișierului>
COMMIT;
```
Un singur bloc `DO`. Armare legată de txid, armare persistentă = refuz; precondiție = exact obiectele migrării (cele 14 funcții, cele 9 trigger-e proprii — 3 de reguli + 6 fără ștergere, cu funcția și tipul lor —, garda de pe tronsoane cu funcția și tipul ei); nimic altceva nu depinde de tabele / funcții; lock-uri `NOWAIT` în ordinea RPC-urilor (`executie_proiecte`, `executie_tronsoane`, apoi tabelele de aici) înaintea verificării „gol”; DROP fără CASCADE; postcondiție; dezarmare. Testat în `scripts/test_executie_fibra_optica.sql` (T9b DELETE / TRUNCATE ca postgres = refuz 42501, și cu marcaj din altă tranzacție; T10 nearmat / cu date = refuz, cu SQLSTATE și mesaj verificate explicit; T11 golire armată, armat pe gol = scos, apoi re-aplicare cu garda din nou activă) și în `scripts/test_executie_fibra_concurenta.sh` (S0: cu o raportare deschisă = refuz imediat 55P03).

## 20261214a — Logistică: EXECUTE pe `fn_nr_inventar_norm` pentru `authenticated` (`20261214a_logistica_nr_inventar_grant_ROLLBACK.sql`, NEAPLICAT)
Ia înapoi dreptul dat de 20261214a. **Readuce defectul** din TKT-2026-0384 / 0386 („permission denied for function fn_nr_inventar_norm” la activ nou și la schimbarea numărului de inventar), deci se rulează doar dacă dreptul trebuie retras din alt motiv. Armare:
```sql
BEGIN ISOLATION LEVEL READ COMMITTED;
SELECT set_config('gazpet.revenire_20261214a', 'IA_INAPOI_EXECUTE:' || txid_current(), true);
-- conținutul exact al fișierului
COMMIT;
```
Un singur bloc `DO`. Armare legată de txid, armare persistentă = refuz; precondiție = `authenticated` are EXECUTE; la final `authenticated` fără, `service_role` cu. Nu atinge date, politici sau triggerul.

## 20261213a — Execuție: acces pe proiect, performanța politicilor (`20261213a_executie_acces_proiect_perf_ROLLBACK.sql`, NEAPLICAT)
Redă EXACT politicile `executie_acces_*` din 20261209a (predicatele pe rând) pe tabelele acoperite și pe `storage.objects` și scoate cele 4 funcții ale migrării (`fn_executie_acces_proprii_citire` / `_scriere`, `fn_executie_acces_politici`, `fn_executie_acces_politici_verifica`). Nu redeschide nimic: regula de acces e aceeași (un cont restrâns rămâne restrâns, doar mai lent), deci NU refuză când există conturi restrânse. **Trebuie rulată înaintea revenirii 20261209a** (aceea refuză cât timp funcțiile de aici există). Fără GO de execuție.
```sql
SET transaction_timeout = 3000;          -- r2: plafonul total, SET de sesiune ÎNAINTEA lui BEGIN (altfel fișierul refuză)
BEGIN ISOLATION LEVEL READ COMMITTED;   -- obligatoriu: altfel fișierul refuză
SELECT set_config('gazpet.revenire_20261213a', 'REDA_POLITICILE_20261209A:' || txid_current(), true);
-- <conținutul exact al fișierului>
COMMIT;
RESET transaction_timeout;
```
Un singur bloc `DO`. Armare legată de txid, armare persistentă = refuz; r2: PostgreSQL 17 + plafonul `3000/session` (ceasul de tranzacție pornit la BEGIN: ~3 s de la BEGIN până la intrarea în COMMIT, altfel serverul închide sesiunea și nu se schimbă nimic); precondiție = cele 4 funcții (corp, securitate, drepturi) + funcțiile 20261209a pe care le cheamă politicile; un singur punct de blocare după verificările de catalog (din `pg_locks`: nimic din public / storage / auth blocat înaintea lui), `NOWAIT` pe toate (tabelele acoperite în ordinea numelui + `storage.objects` ACCESS EXCLUSIVE, tabelul de acces + `sites` ACCESS SHARE), reîncercare în subtranzacție până la 1 s de la BEGIN, apoi 55P03 `BUGET_LOCK`, nimic scris — ÎNAINTEA verificării: fiecare politică `executie_acces_*` a 20261209a (inclusiv `executie_acces_proiect_citire`) = exact forma 20261213a și nicio politică în plus cu prefixul nostru; `ALTER POLICY` înapoi la textul 20261209a din același generator; postcondiție = forma 20261209a exactă, nimic nu mai depinde de funcțiile de aici, celelalte politici neschimbate; DROP fără CASCADE; dezarmare. Testat în `scripts/test_executie_acces_perf.sql` (T9r: revenirea 20261209a refuzată cât timp 20261213a e aplicată, nearmată = refuz, politică schimbată = refuz, fără plafon = refuz, politica tabelului de acces ștearsă = refuz, armată = amprenta politicilor 20261209a + echivalența pe conturi + planul vechi, re-aplicare), `scripts/test_executie_acces_perf_revenire.sql` (T9z, după T3–T6) și `scripts/test_executie_acces_perf_concurenta.sh` (clona: refuz curat cu un tabel ocupat, plafonul închide sesiunea, revenirea reală măsurată sub trafic).

## 20261215a — Achiziții: notițe interne pe comandă (`20261215a_achizitii_note_interne_ROLLBACK.sql`, NEAPLICAT)
Scoate coloana `comenzi_furnizor.note_interne` și CHECK-ul ei de lungime (TKT-2026-0361). Nu redeschide nimic; **refuză dacă vreo comandă are o notiță scrisă** (notițele nu se pierd de aici — export + golire aprobată separat). Aplicația merge și fără coloană (câmpul se arată dezactivat). Fără GO de execuție.
```sql
BEGIN ISOLATION LEVEL READ COMMITTED;
SELECT set_config('gazpet.revenire_20261215a', 'SCOATE_NOTE_INTERNE:' || txid_current(), true);
-- conținutul exact al fișierului
COMMIT;
```
Un singur bloc `DO`. Armare legată de txid, armare persistentă = refuz; precondiție = coloana text + CHECK-ul migrării; `LOCK TABLE … ACCESS EXCLUSIVE NOWAIT` (ocupat = 55P03, nimic scris) înaintea verificării „fără notițe”; DROP fără CASCADE; postcondiție; dezarmare. Testat cu PGlite (aplicare → revenire → re-aplicare, refuzuri) — pe clonă îl rulează chat-ul.

## 20261215b — Ofertare: contactul la beneficiar pe oferta de probe (`20261215b_probe_oferte_contact_ROLLBACK.sql`, NEAPLICAT)
Scoate coloanele `probe_oferte.client_contact_nume` / `_telefon` / `_email` și CHECK-urile lor de lungime (TKT-2026-0374). Nu redeschide nimic; **refuză dacă vreo ofertă are date de contact completate** (export + golire aprobată separat). Aplicația merge și fără coloane (câmpurile se arată dezactivate). Fără GO de execuție.
```sql
BEGIN ISOLATION LEVEL READ COMMITTED;
SELECT set_config('gazpet.revenire_20261215b', 'SCOATE_CONTACT_PROBE:' || txid_current(), true);
-- conținutul exact al fișierului
COMMIT;
```
Un singur bloc `DO`. Armare legată de txid, armare persistentă = refuz; precondiție = cele 3 coloane text + cele 3 CHECK-uri ale migrării; `LOCK TABLE … ACCESS EXCLUSIVE NOWAIT` (ocupat = 55P03, nimic scris) înaintea verificării „fără date”; DROP fără CASCADE; postcondiție; dezarmare. Testat cu PGlite (aplicare → revenire → re-aplicare, refuzuri, RLS-ul existent pe cont fără acces) — pe clonă îl rulează chat-ul.

## 20261215c — Izometrie: mută o piesă la început (`20261215c_izometrie_muta_pozitie_ROLLBACK.sql`, NEAPLICAT)
Scoate RPC-ul `fn_executie_tevi_muta_pozitie` (TKT-2026-0388). Nu atinge date: ordinea pieselor rămâne cea de acum; butonul ⤒ revine la „disponibil după actualizarea bazei de date”, ↑ / ↓ rămân ca azi. Nu redeschide nimic. **Dacă se scot amândouă, se rulează ÎNAINTEA revenirii 20261209a.** Fără GO de execuție.
```sql
BEGIN ISOLATION LEVEL READ COMMITTED;
SELECT set_config('gazpet.revenire_20261215c', 'SCOATE_MUTA_POZITIE:' || txid_current(), true);
-- conținutul exact al fișierului
COMMIT;
```
Un singur bloc `DO`. Armare legată de txid, armare persistentă = refuz; precondiție = funcția migrării (INVOKER, jsonb) și nimic legat de ea în `pg_depend`; DROP fără CASCADE; postcondiție; dezarmare. Testat cu PGlite (aplicare → revenire → re-aplicare); scenariul pe clonă: `supabase/tests/20261215c_izometrie_muta_pozitie.sql`.

## 20261216a — Execuție: rezumatul scurt al raportului zilnic (`20261216a_executie_raport_rezumat_ROLLBACK.sql`, NEAPLICAT)
Scoate cele 3 trigger-e (`trg_raport_zilnic_zz_rezumat` pe `rapoarte_zilnice`, `trg_raport_zilnic_salvari_rezumat` pe `raport_zilnic_salvari`, r4: `trg_raport_rezumat_santier_mutat` pe `sites`), cele 10 funcții `fn_raport_rezumat_*` (r3: + `fn_raport_rezumat_curata_editat`; r4: + `fn_raport_rezumat_santier_mutat`), constrângerea `rapoarte_zilnice_rezumat_ck` și coloanele `rezumat_text` / `rezumat_sursa` / `rezumat_la` / `rezumat_de` / `rezumat_eroare` / (r4) `rezumat_proiect_id`. Nu redeschide nicio gaură. **Refuză dacă există rezumate corectate de om** (`rezumat_sursa = 'editat'`): golirea lor e o decizie separată (preview → „da” Răzvan → export → apply). Rezumatele automate / „de refăcut” se pierd fără refuz (sunt derivate din raport). Rapoartele, liniile, jurnalul salvărilor și șantierele (în afară de trigger) nu se ating. Fără GO de execuție.

**r4: livrarea prin runner, DOAR cu plafon** (Jakarinos r3 P2; armarea veche `gazpet.revenire_20261216a` nu mai e acceptată):
```
bash scripts/livrare_migrare.sh --migrare supabase/revenire/20261216a_executie_raport_rezumat_ROLLBACK.sql --sha256 <sha256 al fișierului> \
     --versiune 20261216120001 --tinta-db postgres --tinta-sistem <system_identifier> --tinta-host <H> --tinta-port <P> --user postgres \
     --plafon-tranzactie-ms 2000
```
Plafonul: ~2 s de la BEGIN până la intrarea în COMMIT (COMMIT-ul neplafonat). Se măsoară pe clonă cu aceeași comandă: NOTICE-urile „SHARE la … / corecturi cautate la … / exclusiv la … / sfarsit la … ms de la BEGIN” + LIVRARE_TIMP / PLAFON_TIMP; țintă < 1000 ms, ≥ 1500 ms = nu se rulează. Corecturile se caută ÎNAINTEA lock-ului exclusiv: o citire fără lock (refuz devreme), apoi sub `SHARE` (oprește scrierile, nu și citirile) căutarea autoritară; abia apoi `ACCESS EXCLUSIVE` (doar catalog sub el; `SHARE` e ținut neîntrerupt, deci nicio corectură nu poate apărea între timp). Runnerul înregistrează revenirea în istoric sub numele ei.

Un singur bloc `DO`. Armare legată de txid (marcajul runnerului), armare persistentă = refuz; precondiție = exact obiectele migrării (cele 9 funcții cu amprenta corpului, securitatea, proprietarul și — r3 — configurația `search_path` și drepturile, fără EXECUTE pentru clienți / PUBLIC; cele 2 trigger-e cu funcția, tipul, fără condiție și — r3 — active; constrângerea cu — r3 — definiția exactă, cu sau fără `NOT VALID`; coloanele); nimic altceva nu depinde de coloane / funcții (catalog + apeluri textuale în alte funcții, politici); lock-uri `NOWAIT` în ordinea salvării (`rapoarte_zilnice`, `raport_zilnic_salvari`) ÎNAINTEA verificării „fără corecturi”; DROP fără CASCADE; postcondiție (inclusiv trigger-ul de versiune 20261208a neatins); dezarmare. Testat în `scripts/test_executie_raport_rezumat.sql` (T9a nearmat = refuz; T9b armat cu un rezumat corectat = refuz, cu SQLSTATE și mesaj verificate; armat fără = scos, salvarea prin RPC merge, apoi re-aplicare) și local în `scripts/pglite/test_raport_rezumat_local.mjs` (mutantul M12: revenirea care nu refuză corecturile e prinsă; r3, S15 / S16: configurația unei funcții, un EXECUTE dat, un trigger oprit și alt CHECK = refuz, iar cu verificarea respectivă scoasă aceeași stare trece — dovada că ea refuză).

## 20261218a / b / c — drepturile rolului anon (NEAPLICAT)

Trei reveniri, una pe treaptă (`docs/SECURITATE_ANON_DREPTURI.md`): `20261218c_securitate_anon_drepturi_implicite_ROLLBACK.sql`, `20261218b_securitate_anon_drepturi_tabele_ROLLBACK.sql`, `20261218a_securitate_anon_drepturi_ROLLBACK.sql`, în această ordine. Fiecare trece prin runner (`--plafon-tranzactie-ms 2000`), e un singur bloc `DO` și reface **exact** drepturile retrase din jurnalul `securitate_intern.anon_revocari` (aclitem-urile lui anon cu acordantul și opțiunea de acordare, pe obiect și pe coloane; la `c`, drepturile implicite ale lui postgres pe public), apoi verifică: anon are exact drepturile din jurnal, celelalte roluri sunt neatinse (amprenta `ALTE_ROLURI v1`, înainte = după). Refuză, nimic schimbat: obiect din jurnal șters / redenumit / alt tip, drept nou dat lui anon după livrare, acordant diferit de postgres; `a` cât timp `b` / `c` au rânduri (`a` șterge apoi jurnalul și schema lui). Revenirea lui `c` nu dă drepturi retroactiv obiectelor create între timp. Testat local în `scripts/pglite/test_anon_drepturi_local.mjs` (aplicare → reveniri → instantaneul complet al drepturilor = cel de la început → re-aplicare; refuzurile; mutanții: revenire fără coloane, cu TRUNCATE în plus, care atinge alt rol, fără secvențele implicite).

## 20261220a — SMS: numere de serviciu (NEAPLICAT)

`20261220a_sms_numere_serviciu_ROLLBACK.sql`, prin runner (`--plafon-tranzactie-ms 2000`). Precondiție = exact starea migrării (tabelul cu triggerul lui, cele 5 funcții noi DEFINER ale lui postgres, varianta cu 5 parametri a `fn_sms_lot_intern_creeaza` și corpul nou al `fn_sms_lot_destinatari` cu amprenta lor, drepturile — EXECUTE doar authenticated, nimic pentru anon / service_role / PUBLIC —, CHECK-ul `destinatar_tip` cu `serviciu`), nimic altceva nu depinde de tabel / funcții; lock-uri `NOWAIT` (numere -> loturi -> mesaje) ÎNAINTEA verificării „fără date”. **Refuză** (nimic schimbat) dacă există mesaje către numere de serviciu (jurnalul trimiterii nu se șterge; în loc de revenire: **oprirea** — owner-ul dezactivează numerele din ⚙ Setări, loturile active se anulează din Istoric) sau numere salvate (configurare nouă: întâi decizia owner-ului, vezi antetul fișierului). Reface **exact** corpurile 20261130b (aceleași amprente ca garda migrării) și drepturile variantei cu 4 parametri; DROP fără CASCADE; postcondiție. Testat local în `scripts/pglite/test_sms_numere_serviciu_local.mjs` (S16: aplicare → revenire → amprenta L15 = cea dinainte de migrare → re-aplicare; S17 / S18 refuzurile cu motivul lor; S20 / S21 stare schimbată; S22: revenirea fără verificarea mesajelor e oprită abia de CHECK, nu cu motivul ei; S23 un obiect străin care cheamă funcțiile noi).

## 20270106a — Execuție: „🔔 Semnale”, agentul verificator faza 1 (NEAPLICAT)

`20270106a_executie_semnale_ROLLBACK.sql`, prin runner (`--plafon-tranzactie-ms 2000`, fără amprentă globală — varianta A din `docs/LIVRARE_L15_V2.md` §9, declarată în antet). Scoate vederea `v_executie_semnale`, tabelele `executie_semnale` și `executie_semnale_jurnal` (cu politicile, trigger-ele, cheile și indexurile lor) și cele 12 funcții `fn_executie_semnal_*`; nu atinge `executie_proiecte`, `employees` sau lanțul 20261209a (amprentele lui sunt verificate și DUPĂ). Precondiție = starea EXACTĂ a migrării, pe DEFINIȚIILE EFECTIVE (blocul `DEFINITII`, generat de pe baza cu migrarea aplicată și verificat de probă la fiecare rulare; expresia care citește starea reală, `DEF-ACTUAL`, e aceeași în probă): coloanele (nume, tip, NOT NULL, implicit, identitate, ordine), textul fiecărei constrângeri (`pg_get_constraintdef`, validată) și al fiecărui index (`pg_get_indexdef`, valid), textul vederii (`pg_get_viewdef`) + `security_invoker`, politicile (comanda, rolurile, expresia), trigger-ele (funcția, tipul, active), funcțiile (amprenta corpului fără CR, limbajul, DEFINER-ul, search_path-ul, proprietarul, EXECUTE pe clasă), drepturile pe tabele / vedere / secvențe și ACL-ul exact, nimic străin dependent — un CHECK înlocuit sub același nume, un index recreat pe alte coloane, un implicit schimbat sau o vedere rescrisă = refuz. Lock-uri `NOWAIT` (semnale -> jurnal, ACCESS EXCLUSIVE, bugetul de 1 s de la BEGIN) ÎNAINTEA verificării „fără date”. **Refuză** (nimic schimbat) dacă există vreun semnal sau rând de jurnal: semnalele și deciziile oamenilor sunt istoric; golirea e decizie separată a owner-ului (trigger-ele refuză DELETE / TRUNCATE pentru oricine, inclusiv postgres, deci golirea cere dezactivarea lor în aceeași tranzacție armată). DROP fără CASCADE; postcondiție; dezarmare. Testat local în `scripts/pglite/test_executie_semnale_local.mjs` (secțiunea 3: refuz fără plafon / marcaj / cu date, 23 de definiții schimbate = refuz cu motivul lor — inclusiv 8 care păstrează numele obiectelor —, aplicare -> revenire -> re-aplicare + verificările); pe clonă (PG17) îl rulează coordonatorul; dacă deparse-ul PG17 diferă de PGlite în blocul `DEFINITII`, revenirea refuză (direcția sigură) și blocul se regenerează de pe clonă.

## 20270118a — Ofertare: oferte probe de presiune pe mai multe tronsoane (`20270118a_probe_oferta_tronsoane_ROLLBACK.sql`, NEAPLICAT)

Prin runner (`--plafon-tranzactie-ms 2000`, fără amprentă globală). Scoate RPC-ul `fn_probe_oferta_salveaza`, funcția `probe_oferta_calc_scos`, tabelul `probe_oferta_tronsoane` (cu cele două triggere de gardă, politicile, indecșii și secvența lui) și funcția gărzii de scriere, versiunea ofertei (r2: trigger-ul `probe_oferte_versiune`, funcția lui, CHECK-ul și coloana `probe_oferte.versiune` — un contor folosit doar de CAS-ul ecranului nou) și readuce cele două politici de citire pe `probe_calcule` (`probe_calc_teren_citire`, `probe_calc_teren_filtru`) la textul exact din 20261114a. Restul `probe_oferte` (cu `calc_id`, primul tronson) rămâne neatins; calculele rămân toate. Lock-uri `NOWAIT` (probe_calcule → probe_oferte ACCESS EXCLUSIVE → probe_oferta_tronsoane) ÎNAINTEA verificărilor. Refuză și dacă un obiect nou depinde de coloana `versiune` (ex. o vedere). **Refuză** (nimic schimbat) dacă vreo ofertă are mai mult de un tronson, un tronson are etichetă sau un tronson nu e exact calculul ofertei: ofertele se reduc întâi la un tronson, de un om. Precondiție = starea exactă a migrării (politicile pe cele trei tabele, trigger-ul, detaliul RPC-ului cu amprenta corpului, nimic străin dependent). Ordinea: întâi ecranul (care cade singur pe salvarea de azi la RPC lipsă, pentru un tronson), apoi revenirea. Testat local în `scripts/pglite/test_probe_oferta_tronsoane_local.mjs` (aplicare → revenire → re-aplicare, refuzurile, mutanți).

## 20270216a — WhatsApp: grupurile în colector + urmărirea din ERP (`20270216a_wa_grupuri_ROLLBACK.sql`, NEAPLICAT)

Prin runner (`--plafon-tranzactie-ms 2000`, fără amprentă globală). Scoate rolul `wa_cititor`, funcțiile `wa.srv_lista_colectare` / `wa.cit_mesaje_noi` / `wa.cit_context`, garda `wa_grupuri_garda` cu cele două trigger-e, coloanele `wa_contacte.tip` / `grup_jid` (cu constrângerile lor) și `wa_mesaje.autor_nume` / `autor_numar`; readuce corpurile `wa_contacte_garda` / `wa.srv_mesaje_scrie` / `wa.srv_lista_alba` identice octet cu octet cu 20270209a și NOT NULL pe `wa_contacte.employee_id` / `numar`. Refuză (nimic schimbat) dacă starea nu e exact cea livrată de 20270216a sau dacă există ORICE grup în `wa_contacte` / ORICE autor în `wa_mesaje` (nu șterge date: se decide separat). Proba: `scripts/pglite/test_wa_grupuri_local.mjs` (aplicare → revenire → starea 20270209a EXACT → reaplicare). Înainte de revenire: colectorul oprit (`OPRIT`) și codul readus la cel de dinaintea 20270216a (colectorul nou cere `wa.srv_lista_colectare`).

## 20270209a — WhatsApp: starea conversațiilor în BD (`20270209a_wa_continuitate_ROLLBACK.sql`, NEAPLICAT)

Prin runner (`--plafon-tranzactie-ms 2000`, fără amprentă globală). Scoate vederea `v_wa_fire_rezumat`, cele 5 tabele `wa_*` (contacte, fire, mesaje, trimiteri, colectari — cu trigger-ele, politicile, indexurile și cheile lor), cele 18 funcții `wa_*` din public, cele 14 funcții din schema `wa`, schema `wa` și rolul `wa_colector` (cu setările lui și cu apartenența implicită ADMIN a creatorului NOSUPERUSER, dacă există). Nu atinge `employees` / `profiles` (FK-ul dispare cu tabelul). **Refuză** (nimic schimbat) dacă există ORICE rând în cele 5 tabele (contactele = configurarea owner-ului, restul istoric: export + decizie separată), dacă starea nu e EXACT cea livrată (inventarul funcțiilor + detaliul fiecăreia — corp, DEFINER, proprietar, ACL —, structura tabelelor pe DEFINIȚII — coloane, textul constrângerilor, definiția indexurilor, politicile cu expresii și roluri, ACL, RLS —, trigger-ele, definiția vederii deparsată pe același server, ACL-ul vederii și al schemei; o migrare ulterioară se revine întâi ea), dacă alte obiecte depind de tabele / funcții / rol (FK-uri, vederi, apeluri textuale, drepturi) sau dacă rolul are sesiuni deschise (scripturile de pe server se opresc înainte). Lock-uri `NOWAIT` (cele 5 tabele ACCESS EXCLUSIVE, `employees` SHARE ROW EXCLUSIVE) ÎNAINTEA verificărilor; DROP fără CASCADE; postcondiție (nimic `wa` rămas, vecinii neschimbați); dezarmare. Ordinea: întâi colectorul oprit și ecranul (fila cade singur pe „încă neactiv” la vedere lipsă), apoi revenirea. Testat local în `scripts/pglite/test_wa_continuitate_local.mjs` (aplicare → revenire → starea inițială EXACT → reaplicare; refuzurile: cu date, nearmată, cu plafonul greșit, cu o funcție / coloană schimbată, cu o vedere străină, cu un drept al rolului pe alt obiect) — pe clonă îl rulează coordonatorul.
