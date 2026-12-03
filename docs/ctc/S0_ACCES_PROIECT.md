# CTC — accesul la proiectul cărții în RPC-urile S0a / S0b (migrarea 20270130b)

Decizia owner-ului (03.12.2026, varianta A): migrare separată, mică, înaintea S4a (20270131a). Doar corpurile funcțiilor: nicio politică, niciun drept pe
tabele, nicio dată atinsă. Owner-ul și conturile cu acces la proiect lucrează exact ca azi.

## 1. Scopul

RPC-urile S0a (scheletul cărții) și ale registrului S0b se aliniază la convenția S9a / S6 / S4a: pe lângă dreptul pe modulul CTC, cer și accesul la
proiectul cărții în Execuție (`fn_executie_proiect_permis(proiect, false)`), cu aceleași restricții pe proiect ca restul modulelor.

## 2. Inventarul (RPC-urile S0a / S0b / S9a / S6 care scriu sau întorc date ale unei cărți)

| Felia | Funcția | În 20270130b |
|---|---|---|
| S0a | `fn_ctc_config_noua`, `fn_ctc_unitate_adauga`, `fn_ctc_unitate_retrage`, `fn_ctc_pccvi_rand_salveaza`, `fn_ctc_pccvi_confirma` | aliniate aici |
| S0b | `fn_ctc_registru_emite`, `_tipareste`, `_versiune_noua`, `_anuleaza`, `_scan`, `_avanseaza`, `_bifa`, `_bifa_retrage`, `_serie_istorica`, `_import_istoric` | aliniate aici |
| S0b | `fn_ctc_doc_sursa_garda` (trigger BEFORE pe `ctc_documente_carte`, sursele noi) | **NU aici** (03.12.2026, varianta B): neschimbată; intră în migrarea politicilor de citire S0a / S0b (20270201a, §6) |
| S0b | `fn_ctc_registru_intentie`, `fn_ctc_registru_aloca` (interne, fără EXECUTE pentru clienți) | neschimbate (chemate doar din RPC-urile de mai sus) |
| S0a | `fn_ctc_pccvi_amprenta` (INVOKER, citește sub RLS-ul apelantului) | neschimbată |
| S9a | `fn_ctc_executie_salveaza` / `_retrage`, `fn_ctc_sudor_adauga` / `_retrage`, `fn_ctc_sudori_propune` / `_verificare`, `fn_ctc_titulari`, `fn_ctc_semnatari_perioade` / `_verifica` | neschimbate (au deja accesul pe proiect) |
| S9a | procedurile, poansoanele, domeniile, `fn_ctc_sudori_persoane` | neschimbate (date ale firmei, nu ale unei cărți) |
| S6 | `fn_ctc_subtraversare_salveaza` / `_anuleaza` | neschimbate (au deja accesul pe proiect) |

## 3. Ce face 20270130b

Corpul nou = corpul aplicat (VERBATIM) + blocuri inserate, marcate `-- >>> 20270130b … -- <<< 20270130b` (generatorul `scripts/pglite/genereaza_20270130b.cjs`;
proba verifică: corpul nou fără blocuri = corpul aplicat, octet cu octet):

1. **PRE** (toate 15): imediat după dreptul pe carte, înaintea oricărui răspuns diferențiat (validări, cheia de intenție, stări) — accesul la proiectul cărții
   în Execuție, același 42501 ca o carte inexistentă.
2. **RETRY** (cele 10 ale registrului, cu cheie de intenție): la reîncercarea cu o cheie deja scrisă, dreptul pe carte și accesul sunt reverificate înainte de
   rezultatul vechi.
3. **FINAL** (toate 15): imediat înaintea rezultatului (ultima instrucțiune, după toate lock-urile, așteptările și scrierile), dreptul și accesul reverificate
   pe proiectul efectiv — acces retras oricând în timpul cererii = 42501, tot ce a scris cererea se anulează.
4. **INCEPUT** (doar `fn_ctc_unitate_retrage`, singura care valida motivul înaintea dreptului): dreptul pe cartea unității și accesul, înaintea oricărei validări.
5. **ÎNCADRARE** (toate 15; review r6 P1, închis pe clasă): de imediat după PRE până la rezultat, corpul stă într-un bloc `BEGIN … EXCEPTION WHEN OTHERS`.
   Orice eroare de acolo — validare, stare („configurația e identică cu versiunea activă N”, „deja anulat / retras”, starea documentului), cheia de intenție
   (CT409), indexul unic / CHECK-ul instrucțiunii însăși, lock — se întoarce doar dacă dreptul pe carte și accesul sunt încă valabile **în momentul erorii**,
   deci după orice așteptare de lock care a precedat-o; altfel 42501 cu mesajul generic, fără nimic din starea cărții (în afara `query_canceled` /
   `assert_failure`, pe care `WHEN OTHERS` nu le prinde și care nu poartă stare).

### Ordinea verificărilor după lock (pentru fiecare funcție)

Orice răspuns de după PRE e fie (a) un `RETURN` precedat imediat de FINAL / RETRY (dreptul + accesul reverificate), fie (b) o eroare, prinsă de handlerul
ÎNCADRĂRII (dreptul + accesul reverificate, apoi răspunsul). Excepțiile pe care `WHEN OTHERS` nu le prinde (`query_canceled` — anularea / plafonul de timp —
și `assert_failure`, care nu apare în aceste corpuri) nu conțin stare a cărții. Înaintea PRE nu există nicio instrucțiune care poate aștepta un lock de rând
sau de tabel luat explicit (`FOR UPDATE / SHARE / KEY SHARE`, `LOCK`), nicio scriere, nicio cheie de intenție și niciun lock consultativ (generatorul refuză
altfel); citirile simple de acolo iau doar `ACCESS SHARE`, care nu așteaptă după scrierile de rând. Cartea verificată de handler nu se mai schimbă după PRE
(generatorul verifică). Proba PGlite verifică structura independent de generator.

| Funcția | Lock-urile / așteptările după PRE (în ordine) | Răspunsuri diferențiate posibile după ele | După lock: întâi |
|---|---|---|---|
| `fn_ctc_config_noua` | carte FOR UPDATE; configurații FOR UPDATE; unități FOR SHARE; UPDATE + INSERT | „identică cu versiunea N” (23505), volum cu unități active (23514), profil (22023) | handler: drept + acces → 42501 / FINAL |
| `fn_ctc_unitate_adauga` | carte FOR UPDATE; unități FOR UPDATE; INSERT | fără configurație / volum (23514), CHECK-uri | handler / FINAL |
| `fn_ctc_unitate_retrage` | carte FOR UPDATE; unitate FOR UPDATE; UPDATE | „deja retrasă” (23514) | handler / FINAL |
| `fn_ctc_pccvi_rand_salveaza` | carte FOR UPDATE; rând FOR UPDATE; UPDATE / INSERT | CHECK tip / stare (23514), garda | handler / FINAL |
| `fn_ctc_pccvi_confirma` | carte FOR UPDATE; rânduri FOR UPDATE; INSERT … ON CONFLICT | fără rânduri / N extrase (23514) | handler / FINAL |
| `fn_ctc_registru_emite` | cheia (INSERT … ON CONFLICT); carte FOR KEY SHARE; configurație FOR SHARE; unitate FOR KEY SHARE; INSERT; alocarea (advisory + serie FOR UPDATE) | CT409, poziția / volumul / unitatea / proba (22023 / 23514 / 42501), numerotarea | RETRY / handler / FINAL |
| `fn_ctc_registru_tipareste` | cheia; carte FOR KEY SHARE; configurație FOR SHARE; document FOR UPDATE; alocarea | CT409, fără configurație, „doar o ciornă (documentul e …)” | RETRY / handler / FINAL |
| `fn_ctc_registru_versiune_noua` | cheia; carte FOR KEY SHARE; document FOR UPDATE; UPDATE + INSERT | CT409, starea documentului | RETRY / handler / FINAL |
| `fn_ctc_registru_anuleaza` | cheia; document FOR UPDATE; UPDATE | CT409, „deja anulat” | RETRY / handler / FINAL |
| `fn_ctc_registru_scan` | cheia; document FOR UPDATE; UPDATE | CT409, starea documentului, fișierul lipsă | RETRY / handler / FINAL |
| `fn_ctc_registru_avanseaza` | cheia; document FOR UPDATE; UPDATE | CT409, tranziția, scanul / bifele lipsă | RETRY / handler / FINAL |
| `fn_ctc_registru_bifa` | cheia; document FOR UPDATE; INSERT | CT409, starea documentului, rolul, angajatul | RETRY / handler / FINAL |
| `fn_ctc_registru_bifa_retrage` | cheia; document FOR UPDATE; semnătură FOR UPDATE; UPDATE | CT409, starea documentului, „deja retrasă” | RETRY / handler / FINAL |
| `fn_ctc_registru_serie_istorica` | cheia; carte FOR KEY SHARE; configurație FOR SHARE; INSERT (index unic) | CT409, volumul, eticheta dublă (23505 din index) | RETRY / handler / FINAL |
| `fn_ctc_registru_import_istoric` | cheia; carte FOR KEY SHARE; configurație FOR SHARE; serie FOR SHARE; unitate FOR KEY SHARE; INSERT | CT409, seria / poziția / unitatea / proba | RETRY / handler / FINAL |

Nivelul accesului = citire în Execuție: scrierea CTC o dă modulul CTC; proiectul trebuie doar să fie vizibil contului. Conturile nerestrânse (fără rânduri în
`executie_acces_proiect`) și owner-ul: neschimbat. Conturile restrânse: neschimbat pe proiectele lor; pe celelalte (și pe o carte fără proiect) = 42501
(„fără drept”, ca la S9a / S6). Ecranul nu se schimbă.

Livrarea: plafonul extins 15000 + amprenta globală L15 v2 (ca 20270129a / 20270130a); LOCK-ul `ctc_carti SHARE ROW EXCLUSIVE NOWAIT` scris static, la nivelul
de sus (se poate livra și ziua cu acordul owner-ului); nu blochează lock-urile de rând ale RPC-urilor. Ordinea: 20270130a → 20270130b → 20270131a (S4a).

## 4. Probe

- `scripts/pglite/test_ctc_acces_proiect_carte_local.mjs` (PGlite): validatorul runnerului, LOCK-ul static (verificarea de zi), sursele independente
  (corpurile, DETALII, STARE 20270130a, lista celor 89), aplicarea prin runner + dry-run, manifestul L15 = `supabase/tests/20270130b_ctc_acces_proiect_carte.l15.obiecte.tsv`,
  refuzurile migrării / revenirii, aplicare → revenire → reaplicare, **acces luat în timpul cererii** pe fiecare din cele 15 funcții (injecție pe funcția de
  acces, doar în probă) + mutanți (fiecare bloc FINAL / RETRY / PRE / INCEPUT scos), poarta E2 a Izometriei.
- `supabase/tests/20270130b_ctc_acces_proiect_carte_dryrun.sql` (clona, ROLLBACK): conturi sintetice nerestrâns / restrâns / restrâns căruia i se ia accesul;
  același refuz ca pentru un id inexistent, parametrii invalizi, reîncercarea după acces luat, acces luat în timpul cererii (trigger temporar pe jurnalul cheilor)
  și, pe clasă (r6 P1), acces luat după verificarea de la început cu o cerere care ar da un răspuns diferențiat după lock, pe fiecare din cele 15 funcții
  (martor = răspunsul diferențiat; cu injecție = EXACT 42501 + mesajul generic; injecția pe funcția de acces stă într-un SAVEPOINT întors la final).
- `supabase/tests/20270130b_ctc_acces_proiect_carte_concurenta.sh` (cluster dispensabil, două sesiuni reale): NOWAIT-ul migrării / revenirii, migrarea nu
  blochează RPC-urile, acces luat în timpul confirmării / configurației / emiterii / tipăririi / versiunii noi / anulării, acces / drept luat la reîncercare;
  r6 P1: configurația identică, documentul anulat între timp, eticheta dublă (indexul unic), cheia altei cereri (CT409) — fiecare cu martor.
- `supabase/tests/20270130b_ctc_acces_proiect_carte_preview.sql` (producția, doar citire): câte conturi / cărți sunt atinse, doar numărători.

## 5. Garda surselor (în afara acestei migrări)

Garda `fn_ctc_doc_sursa_garda` e un trigger BEFORE: după verificarea lui finală instrucțiunea mai poate aștepta (de ex. unicitatea cheii primare), deci
nicio verificare din corpul ei nu poate prinde un acces retras după acea așteptare. Decizia (03.12.2026, varianta B): 20270130b n-o atinge (rămâne exact
ca azi); accesul pe proiect la legarea surselor intră în migrarea separată a politicilor de citire S0a / S0b (20270201a, §6), cu o verificare de după
toate așteptările instrucțiunii, unde se schimbă oricum drepturi pe tabele.

## 6. Migrarea 20270201a — citirea pe proiect + garda surselor după așteptări (decizia owner-ului 03.12.2026: o singură migrare, varianta A, după S4a)

Ordinea: 20270130a → 20270130b → 20270131a (S4a) → **20270201a** → PR-ul de ecran (lista cărților din „Schelet carte”).

1. **`fn_ctc_carte_citire(carte)`** — o singură definiție a citirii pe carte: dreptul CTC de citire pe carte (`fn_ctc_carte_drept(carte, false)`) ȘI accesul
   la proiectul cărții în Execuție (`fn_executie_proiect_permis(proiect, false)`). SECURITY DEFINER (proiectul se citește ca proprietar: răspunsul nu depinde
   de steagul vechi `can_access_ctc` al contului), EXECUTE doar pentru `authenticated`. O carte inexistentă, a unui proiect nepermis sau fără proiect (cont
   restrâns) = același „nu” (fără oracol).
2. **Politicile de citire** (ALTER POLICY: același nume / comandă / roluri, doar expresia):

   | Tabel | Azi | După 20270201a |
   |---|---|---|
   | `ctc_carte_configuratii`, `ctc_carte_unitati`, `ctc_pccvi_randuri`, `ctc_pccvi_confirmari`, `ctc_registru_serii`, `ctc_registru_documente`, `ctc_registru_semnaturi` | `fn_ctc_carte_drept(carte_id, false)` | `fn_ctc_carte_citire(carte_id)` |
   | `ctc_registru_intentii` (cheile proprii) | `creat_de = auth.uid() AND fn_ctc_drept(false)` | + rezultatul cheii (bifa / seria / documentul) citibil, pe cartea lui |
   | `ctc_documente_carte_surse_noi_r` (RESTRICTIVE) | surse vechi SAU `fn_ctc_carte_drept` | surse vechi SAU `fn_ctc_carte_citire` |
   | vederea `v_ctc_carte_schelet` (filtru în definiție) | `fn_ctc_drept(false)` | `fn_ctc_carte_citire(c.id)` (altfel rândul ar „minți”: fără configurație / PCCVI lipsă) |

   Owner-ul și conturile nerestrânse: exact ca azi. Conturile restrânse: exact ca azi pe proiectele lor; cărțile altor proiecte și cele fără proiect nu le
   mai văd. Neatinse (F1, steagul vechi): `ctc_carti`, rândurile `ctc_documente_carte` pe sursele vechi, bucket-ul `ctc-documente`.
3. **Garda surselor (varianta A)**: `fn_ctc_doc_sursa_garda` (BEFORE) = corpul 20270123a + accesul la proiect pe cartea veche (la mutare / întoarcere /
   ștergere) și pe cea nouă, imediat după dreptul pe carte; PLUS trei trigger-e la **sfârșitul instrucțiunii** (`trg_ctc_doc_sursa_garda_final_ins` /
   `_upd` / `_del`: AFTER … FOR EACH STATEMENT, cu tabelele de tranziție `vechi` / `noi`; `fn_ctc_doc_sursa_garda_final`): după TOATE așteptările
   instrucțiunii (id-ul dat explicit care se ciocnește cu o inserare necomisă, cheile străine — verificate de trigger-ele lor de rând, care rulează
   înainte —, un lock de rând), pe TOATE rândurile scrise deodată, reverifică pe fiecare rând pe o sursă nouă contul logat, scrierea CTC + accesul pe cartea
   veche și pe cea nouă și, când legătura s-a schimbat, dreptul pe entitatea referită. **De ce nu la COMMIT** (cum spunea varianta A): runnerul L15 refuză
   obiectele amânabile într-o livrare cu plafon (`PLAFON_AMANABIL`: cod rulat la COMMIT, după garda de timp); o cerere a unui client (PostgREST) e o singură
   instrucțiune, iar nicio RPC nu scrie în `ctc_documente_carte`, deci sfârșitul instrucțiunii e ultimul pas înaintea COMMIT-ului. De ce pe instrucțiune și
   nu pe rând: o verificare pe rând ar trece primul rând înaintea așteptării celui de-al doilea. Rândurile UPDATE se împerechează după id: garda BEFORE
   refuză (23514) schimbarea id-ului unui rând pe o sursă nouă (înainte sau după); pe sursele vechi id-ul se schimbă ca azi, fără nicio verificare nouă.
4. **Reîncercarea S6** (`fn_ctc_subtraversare_salveaza` / `_anuleaza`): RETRY (dreptul + accesul reverificate când cheia există — poate după așteptarea
   unei cereri necomise) + FINAL (înaintea rezultatului, după toate lock-urile și scrierile).
5. **Restul S4a** (`fn_ctc_pccvi_coloane_salveaza`): reîncercarea cu aceeași cheie întoarce rezultatul PRIMEI salvări (rândul scris atunci e păstrat în
   jurnalul cheilor), nu starea de acum; o cheie scrisă înainte de 20270201a (forma veche: rand_id + versiune) primește rândul de acum doar dacă e aceeași
   versiune, altfel 40001 explicit; + FINAL.
6. **ÎNCADRAREA la 4–5** (aceeași clasă ca P1-ul 20270130b r6; Jakarinos #1268 r7: P1 pentru S6): de imediat după verificarea de la început a dreptului +
   accesului până la rezultat, corpul stă într-un bloc cu handler (aceeași formă ca în 20270130b §3, expresia = cea a FINAL-ului). O eroare de după o
   așteptare — versiunea „acum vN” / „deja anulată” citite sub lock, codul deja folosit, indexul unic ridicat de INSERT-ul însuși, cheia CT409 — se
   întoarce doar dacă dreptul și accesul sunt încă valabile; altfel 42501 generic. Probe: dry-run (martor + acces refuzat după limita apelurilor, cu
   numărătoarea într-o secvență temporară, netranzacțională: o ștergere în aceeași tranzacție s-ar anula odată cu blocul, înaintea handlerului) și
   concurența (`c_s6_unic`, `c_s6_anulata`, fiecare cu martor).

Corpurile 3–5 = corpul aplicat VERBATIM + blocuri `-- >>> 20270201a … -- <<< 20270201a`; un singur rând înlocuit (jurnalul S4a), cu rândul vechi păstrat în
bloc, în comentariu (generatorul `scripts/pglite/genereaza_20270201a.cjs`; proba verifică: corpul nou fără blocuri, cu rândul vechi repus = corpul aplicat).

Livrarea: plafonul extins 15000 + amprenta globală L15 v2; LOCK-ul `ACCESS EXCLUSIVE NOWAIT` pe cele 9 tabele + vedere, scris static, pe o linie (se poate
livra și ziua cu acordul owner-ului; citirile CTC așteaptă câteva secunde cât ține). Probe: `scripts/pglite/test_ctc_citire_proiect_local.mjs` (PGlite),
`supabase/tests/20270201a_ctc_citire_proiect_carte_dryrun.sql` (clona, ROLLBACK), `…_concurenta.sh` (cluster dispensabil, două sesiuni: id ciocnit, cheie
străină, index unic S6, cheia S6, rândul coloanelor S4a), `…_preview.sql` (producția, doar numărători).

## 7. Ce NU face 20270201a (de decis separat)

- **RPC-urile S9a cu cheie** (`fn_ctc_executie_salveaza` / `_retrage`, `fn_ctc_sudor_adauga` / `_retrage`): aceeași fereastră de reîncercare (rezultatul vechi
  întors fără reverificarea accesului, dacă accesul e retras cât cheia e așteptată) și nicio verificare după lock-uri. Corpurile citesc `izo_suduri`: o
  schimbare a lor intră sub regula porților Izometrie (ritualul ștampilelor), deci într-o migrare S9a separată, cu aceeași formă RETRY + FINAL.
- **Tabelele F1** (`ctc_carti`, `ctc_documente_carte` pe sursele vechi, Storage `ctc-documente`): rămân pe steagul vechi `can_access_ctc`, fără filtrul pe
  proiect (lista cărților o vede orice cont cu steagul). Ecranul „Schelet carte” își filtrează singur lista după `fn_ctc_carte_citire` (PR-ul de ecran).
- Restul RPC-urilor S4a (textele, regulile, legăturile) — revizuite în S4a; neatinse aici.
