# CTC S0 — scheletul cărții tehnice: profil, configurație, unități, PCCVI, registru (contractul BD ↔ ecran)

Data: 01.12.2026 · Spec-mamă: `docs/ctc/SPEC_CARTE_TEHNICA_TRONSOANE.md` v1.3 (§1 D2 / D13 / D14 / D15 + S0-1…S0-5, §2, §4 rândul S0, §5 regula
comună, §6, §7) · Stare: **S0a** = migrarea `20270122a_ctc_carte_schelet` APLICATĂ pe producție (01.12.2026) + ecranul „Schelet carte” (#1242,
#1243); **S0b** = PR-BD (migrarea `20270123a_ctc_registru_documente`, NEAPLICATĂ; contractul în §3 / §3b) + PR-ecran (fila „Registru”).

## 0. Împărțirea feliei S0 și ordinea

| Felie | Conținut | Migrare | De ce separat |
|---|---|---|---|
| **S0a** (acest PR) | profilul cărții (versionat, seed Transgaz v1), configurația cărții pe proiect (versionată, valori enumerate), unitățile cărții cu tip, PCCVI structurat + confirmarea listei, view-ul de stare, ecranul minimal | `20270122a_ctc_carte_schelet` | fundația pe care se sprijină tot restul; fără scrieri pe tabelele existente |
| **S0b** (PR-BD + PR-ecran) | registrul comun al documentelor emise (serii, numere, versiuni D13, anulări, bife pe rol D14; seriile S0-1 / S0-2; importul istoric §5.10), extinderea surselor din `ctc_documente_carte` (`izo-ndt`, probe, documentele generate) | `20270123a_ctc_registru_documente` | atinge un tabel existent (`ctc_documente_carte`: CHECK-urile `sursa` / `fisier_bucket` din 20260930h) și bucket-ul `izo-ndt` (porțile Izometrie, ritual propriu); registrul cere configurația activă din S0a (politica de numerotare pe tip de document) |

Ordinea: 20270121a (S2b, dreptul CTC pe buletinele NDT, APLICATĂ pe producție 01.12.2026) → 20270122a → merge PR-ecran S0a → 20270123a (S0b) → S9a → S6 → S4 (§4 din spec).
Versiunea S0a a fost renumerotată din 20270121a în 20270122a (01.12.2026): 20270121a e a feliei S2b (`izometrie_ndt_drept_ctc`, PR #1241 + #1244), aplicată înainte.
**S0a vine după S2b și o cere** (aliniere 01.12.2026, după aplicarea S2b): S2b a adus două funcții cu prefixul `fn_ctc_` (`fn_ctc_responsabil_adauga` / `_retrage`,
care cheamă `_hr_azi()`), iar verificările S0a pe `fn_ctc_%` le excludeau doar pe cele „`fn_ctc_autoriza%`” → postcondiția migrării și verificarea finală a revenirii
ar fi picat pe producție (reprodus pe PGlite). Acum: `$pre$` cere S2b (rubrica `ctc_responsabili` cu RLS + cele 3 funcții cu amprentele corpurilor din postcondiția
20270121a, DEFINER, calea, proprietarul, EXECUTE doar `authenticated`); funcțiile `fn_ctc_` străine = EXACT 7 nume (`v_straine`: cele 5 ale autorizațiilor
20261222b / 20270111a + cele 2 ale rubricii), orice altă `fn_ctc_%` = refuz; revenirea lucrează pe EXACT cele 21 de nume proprii (`v_proprii`) și verifică la final
că S2b e încă acolo. S0a nu atinge nimic din S2b (rubrica și rândurile ei, `fn_sud_*`, politicile storage `sud_ndt_*`, comentariile-ștampilă `fn_izo_porti_*_definitii`).
Amprenta globală L15 v2 „înainte” a livrării S0a se citește pe starea de după 20270121a (runnerul o citește în aceeași tranzacție cu livrarea; o amprentă citită înainte de S2b nu se refolosește). Generatoarele (S4, S5, S3, S7) citesc profilul + configurația +
unitățile din S0a și alocă numere din registrul S0b.

## 1. Ce intră în BD (S0a)

Toate obiectele sunt NOI (prefixul `ctc_` / `fn_ctc_` / `v_ctc_`); tabelele din 20260930h (`ctc_carti`, `ctc_templates`, `ctc_template_pozitii`,
`ctc_documente_carte`) nu primesc coloane, politici sau drepturi noi. Cartea rămâne `ctc_carti` (o carte pe proiect, Q2-B); scheletul se leagă de ea
prin `carte_id`.

### 1.1 Profilul (D15) — `ctc_profiluri` → `ctc_profil_versiuni` → `ctc_profil_pozitii`

* Un profil pe tip de beneficiar (`cod`: `transgaz`; celelalte — Romgaz, Depogaz, Conpet, Primării apă / gaze — se adaugă **când există o carte
  predată de acel tip**, prin migrare). O versiune de profil = lista de piese la un moment dat; o schimbare a listei = versiune nouă, cărțile își
  fixează versiunea în configurație și nu se mută singure.
* Poziția (`ctc_profil_pozitii`): `cod` stabil (ex. `p2_pvla`), `ordine`, `volum` (conducta / constructii / fibra_optica / electrice), `partea`
  (I / II / III), `denumire`, `cod_formular` (`il_029_001`, `MP-002-F1`), `granularitate` (proiect / volum / unitate / faza / lot_examinare / sudura /
  proba / material / laborator / persoana / aparat), `tip` (generat / atasat / comun), `obligativitate` (**cerut / conditionat / optional /
  de_confirmat**) cu `conditie` enumerată obligatorie la condiționat (`isc_participa_fd`, `proba_cere_etanseitate`, `pachet_proba_cerut`,
  `pachet_lansare_cerut`, `informare_autoritati_ceruta`, `obiect_foraj`, `ordin_sistare_emis`, `laborator_ndt_extern`, `volum_contractat`,
  `etalonari_in_partea_I`, `etalonari_langa_proba`, `proiect_cere`), `pccvi_tip_cerinta` (legătura cu rândul PCCVI, aceeași listă
  `fn_ctc_pccvi_tipuri()`), `ordonare` (**profil / dupa_parinte / bloc_unitate / proba / bloc_final_as_built**), `roluri_semnatari` (D14: ctc,
  sef_santier, rte, rts, diriginte, proiectant, isc, examinator_vt, controlor, subcontractor), `observatii`.
* `de_confirmat` = §7 pct. 17 (PVRC al unității) și 23 (pachetul de lansare validat): până la confirmarea CTC rezultatul pe piesă e „necunoscut”,
  nu omitere (§5.18, regula comună).
* Seed-ul **Transgaz v1**: 60 de poziții din §7, confirmate de opisul cărții predate (30.11.2026; opisul și notele stau în arhiva internă, nu în
  repo): Partea I (29), Partea II (15), probe (9), as-built-ul final (1), volumul Construcții (3), volumele subcontractorilor (3). Cuplările de
  după proba finală NU sunt poziții separate: sunt **unități** cu `pozitie_in_carte = 'bloc_final_cuplare'`, cu piesele lor din Partea II;
  piesele de închidere (pistonare, astupare după proba finală) sunt faze PVLA ale poziției `p2_pvla`, așezate de regula din S4 după data probei
  finale și setarea `inchidere_dupa_proba_finala`.
* Scriere DOAR prin migrare (clienții doar citesc, prin dreptul de modul). Ecranul le arată, nu le editează.

### 1.2 Configurația cărții (D15 precizări, S0-1, S0-2) — `ctc_carte_configuratii`

* Pe carte, versionată: `versiune`, `stare` (activa / inlocuita; cel mult una activă — index unic parțial), `profil_versiune_id`, setările
  enumerate și `motiv`. O schimbare = **versiune nouă cu motiv** (`fn_ctc_config_noua`); versiunea veche rămâne `inlocuita`, cu `inlocuita_la`.
  O configurație identică cu cea activă = refuz 23505 (fără versiuni goale).
* **O singură definiție a listelor**: `fn_ctc_config_optiuni()` (jsonb IMMUTABLE) — citită de CHECK-urile coloanelor (`fn_ctc_config_valori`),
  de validatorul payload-ului (`fn_ctc_config_setari_valide`) și de ecran (RPC `fn_ctc_config_optiuni`). Schimbarea unei liste = migrare.
* Setările (fiecare cu valoarea explicită `necunoscut`; necunoscut ≠ „nu se aplică” — piesele dependente rămân „necunoscut”):

| Setare | Valori | Spec |
|---|---|---|
| `numerotare` (jsonb, pe tip de document: pvrc, pvla, pv_proba, fd_proba, pvv, tabel_sudura, buletin_vt, decizie) | serie_pe_tip_proiect / serie_comuna_proiect_volum / numerotare_proprie / registrul_constructorului / fara_numar / dezactivat / necunoscut | D2, S0-1, S0-2; `decizie` = propunere (dezactivat) |
| `plansa_pvla` | plansa_unitatii / plansele_traseului_dupa_km / necunoscut | S4 |
| `forma_tabel_sudura` | grupat_pe_echipe / un_rand_pe_sudura / necunoscut | S3 |
| `locul_probelor` | grupate / intercalate / necunoscut | §2 |
| `cuplari_dupa_proba_finala`, `inchidere_dupa_proba_finala` | da / nu / necunoscut | §2 blocul final |
| `locul_etalonarilor` | langa_proba / o_data_partea_I / necunoscut | §2, S0-3 |
| `isc_pe_fd` | dupa_program_avizat / fara_participare / necunoscut | D15 precizări; participarea pe fiecare FD e setare pe FD (S7) |
| `informare_autoritati` | ceruta / neceruta / necunoscut | §5.9 |
| `pachet_proba`, `pachet_lansare` | cerut / necerut / necunoscut | §7 pct. 23 / 26 |
| `volume` (text[]) | submulțime fără dubluri din conducta / constructii / fibra_optica / electrice, cu `conducta` mereu | §2 Volumele |

* Valorile Transgaz pentru emiterile noi (S0-1 / S0-2), propuse de ecran ca implicit: PVRC + PVLA + PV probă = `serie_comuna_proiect_volum`;
  tabel sudură + buletin VT = `numerotare_proprie`; FD probă = `registrul_constructorului`; PVV = `fara_numar`; decizie = `dezactivat`.
  Toleranța de lungime (§5.3) și catalogul fazelor vin cu S4, nu aici.

### 1.3 Unitățile cărții (§0, §2) — `ctc_carte_unitati`

* `tip` (tronson / etapa_montaj / subtraversare / robinet / statie_dn / obiect / portiune_probata), `cod` (eticheta scurtă: T3, „Mal drept”, F6),
  `denumire`, `volum` (din **configurația activă** — fără configurație nu se adaugă unități), `localizare` (interval_km cu `km_start_m` ≤
  `km_end_m` / fara_km / segmente_km cu `segmente` jsonb `[{de_la_m, pana_la_m}]` ordonate, fără suprapuneri), `tronson_id` (legătura
  **opțională** cu `executie_tronsoane`, pe același proiect — verificată de gardă), `pozitie_in_carte` (normala / bloc_final_cuplare), `ordine`,
  `stare` (activa / retrasa cu `motiv_retragere`, `retrasa_de`, `retrasa_la` puse de server).
* Tipurile cu km (tronson, etapă de montaj, subtraversare, porțiune probată) nu pot fi `fara_km` (CHECK).
* **Identitatea e înghețată** (gardă BEFORE UPDATE): altă localizare = altă unitate; cea greșită se **retrage** cu motiv (istoric), nu se șterge
  (DELETE / TRUNCATE refuzate). Codul e unic doar între unitățile active (index unic parțial, L16), deci după retragere codul se poate refolosi.
* **Proiectul cărții e înghețat cât cartea are schelet** (trigger `trg_ctc_carti_proiect_inghetat` pe `ctc_carti`, BEFORE UPDATE OF proiect_id, SECURITY
  DEFINER): altfel un UPDATE direct al conturilor CTC pe `ctc_carti.proiect_id` (politicile 20260930h) ar lăsa unitățile legate de tronsoanele altui proiect
  (Jakarinos r1 P1). E singura schimbare pe un tabel existent. Consecință: un proiect cu o carte cu schelet nu se mai poate șterge (FK-ul `ON DELETE SET
  NULL` al cărții ar schimba proiectul → refuz).
* **Volumele cu unități active nu se pot scoate** din configurație (`fn_ctc_config_noua` refuză 23514 cât o unitate activă e într-un volum care dispare);
  unitatea se retrage întâi (Jakarinos r1 P2).
* **Fără FK la `executie_tronsoane`**: un FK ar pune trigger-e interne pe `executie_tronsoane`, obiect amprentat de porțile Izometrie
  (`docs/izometrie/PORTI_REGULA.md`: „orice trigger de pe executie_tronsoane”); S0 nu atinge Izometria. Existența și proiectul tronsonului le
  verifică garda la inserare; un tronson șters ulterior (Izometria refuză ștergerea tronsoanelor cu date) ar lăsa `tronson_id` orfan, pe care
  ecranul îl arată ca „tronson negăsit”.
* Relația cu `ctc_carti.tronsoane text[]` / `ctc_documente_carte.tronson` (20260930h): rămân cum sunt pentru checklist-ul de azi; S10 (dosarul
  unității) leagă pozițiile de `ctc_carte_unitati`. Până atunci cele două liste coexistă, fără sincronizare automată.

### 1.4 PCCVI structurat (§5.18) — `ctc_pccvi_randuri` + `ctc_pccvi_confirmari`

* Rândul: `identificator` (nr. crt. din PT, unic pe carte), `tip_cerinta` (`fn_ctc_pccvi_tipuri()`: faza_determinanta, proba_presiune,
  control_ndt, examinare_vizuala, verificare_izolatie, lucrare_ascunsa, receptie_material, trasare, calificare_personal, procedura_sudare,
  etalonare_aparat, documentatie_as_built, alta), `descriere`, `faza_determinanta`, `piesa_ceruta`, `sursa` (pt / manual), `stare` (extras /
  confirmat / respins). În S0a rândurile se introduc **manual** (`sursa = 'manual'`); extragerea automată din PT e felie separată (vezi §4).
* **Confirmarea listei** (`fn_ctc_pccvi_confirma`): cere cel puțin un rând și niciun rând `extras`; scrie amprenta md5 a rândurilor
  (`fn_ctc_pccvi_amprenta`, o singură definiție, INVOKER: sub RLS; **serializare structurată jsonb**, un tablou pe rând cu NULL păstrat — o concatenare
  cu separator ar fi ambiguă când textul conține separatorul, Jakarinos r1 P1). View-ul dă starea: `lipsa` (fără rânduri) / `neconfirmat` / `schimbat`
  (rândurile s-au schimbat după confirmare) / `confirmat`. Doar `confirmat` înseamnă „PCCVI confirmat” pentru §5.18; restul = cerințe
  „necunoscute”.
* Rândurile nu se șterg (se resping); identificatorul și sursa sunt înghețate.

### 1.5 Dreptul și scrierile

* `fn_ctc_drept(p_scriere)`: `auth.uid()` (L08) e owner sau are `user_module_access` `ctc` / `ctc.%` — editor / admin la scriere, viewer doar la
  citire. Aceeași regulă de modul ca `fn_ctc_autorizatii_drept` (20261222b) și ca intrarea în modul din `App.jsx` (`requireModule: 'ctc'`);
  proba PGlite verifică paritatea la citire pe 8 conturi. **Nu folosește `profiles.can_access_ctc`** (steagul din 20260930h, a doua definiție
  istorică a accesului CTC): un cont doar cu steagul vede cărțile vechi, dar nu scheletul. Alinierea tabelelor vechi la modul = migrare separată
  (de decis de owner).
* `fn_ctc_carte_drept(p_carte, p_scriere)` = dreptul + cartea există; refuzul RPC-urilor e generic (42501), fără oracol pe existența cărții.
* Clienții (`authenticated`) au DOAR SELECT (prin politici cu dreptul); `anon` / `service_role` nimic. Toate scrierile trec prin RPC-uri
  SECURITY DEFINER (proprietar postgres, `search_path = public, pg_temp`, EXECUTE doar authenticated): `fn_ctc_config_noua`,
  `fn_ctc_unitate_adauga`, `fn_ctc_unitate_retrage`, `fn_ctc_pccvi_rand_salveaza`, `fn_ctc_pccvi_confirma`. Proveniența (`creat_de`,
  `actualizat_de`, `retrasa_de`, `confirmat_de`) o scriu gărzile BEFORE din `auth.uid()` pe **toate cele patru tabele de date** (unități, rânduri PCCVI,
  configurații — imuabile în afara trecerii activa → inlocuita —, confirmări); fără cont logat scrierea e refuzată chiar și pentru proprietar (sesiune
  administrativă fără JWT).
* View-ul `v_ctc_carte_schelet` dă rânduri **doar conturilor cu dreptul scheletului** (`WHERE fn_ctc_drept(false)`): un cont doar cu steagul vechi ar
  vedea cartea fără configurație și cu „PCCVI lipsă” (RLS i-ar ascunde rândurile) — ecranul îi spune „fără drept”, nu minte.
* Lock-uri (L01 / L06), în fiecare RPC: rândul cărții (`ctc_carti FOR UPDATE`) → copiii cărții `ORDER BY id`. Nimic pe alte tabele.
* Ștergerea unei cărți (owner, 20260930h) e refuzată prin FK cât timp are configurații / unități / PCCVI: cartea se închide (`status`), nu
  dispare cu istoricul.

### 1.6 Codurile de eroare pentru ecran

| Cod | Când | Ce arată ecranul |
|---|---|---|
| 42501 | fără drept (sau carte inexistentă) | „Nu ai dreptul de scriere în CTC” |
| 22023 | payload invalid: setare în afara listei, cheie lipsă / în plus, motiv gol, profil inexistent | mesajul serverului |
| 23505 | configurație identică cu cea activă; cod de unitate deja activ | mesajul serverului |
| 23514 | regulă de business (fără configurație activă, volum în afara configurației, localizare greșită, tronsonul altui proiect, unitate deja retrasă, rând PCCVI extras la confirmare) | mesajul serverului |
| 42P01 / PGRST202 | migrarea neaplicată | „Scheletul cărții nu e încă activ în baza de date” (fără scrieri) |

## 2. Ecranul (PR-ecran S0a): CTC → „🧱 Schelet carte”

Fila nouă în `src/CTC.jsx`, componenta `src/ctc/CtcScheletCarte.jsx`, logica pură în `src/ctc/ctcSchelet.js` (testată cu vitest):
1. alegerea cărții (din `ctc_carti`, aceleași cărți ca fila „Cărți tehnice”);
2. **Profilul** (citire): versiunile și pozițiile, grupate pe volum și parte, cu obligativitatea, condiția, granularitatea, ordonarea, semnatarii;
3. **Configurația** (editare cu versiune): formularul cu toate setările (liste din `fn_ctc_config_optiuni`), implicitul Transgaz S0-1 / S0-2 la
   prima configurare, motivul obligatoriu, istoricul versiunilor; „identică” și erorile serverului afișate ca atare;
4. **Unitățile** (listă + adăugare + retragere cu motiv): tip, cod, denumire, volum (doar din configurația activă), localizarea după tip,
   tronsonul opțional (din `executie_tronsoane` ale proiectului cărții), poziția în carte;
5. **PCCVI** (listă + rând nou / editare + confirmarea listei), cu starea din view (`lipsa` / `neconfirmat` / `schimbat` / `confirmat`);
6. **Registrul** (citire): rezervat pentru S0b — fila arată „registrul comun vine cu S0b”.
Fără migrare aplicată ecranul arată „încă neactiv” și nu scrie nimic.

## 3. S0b — registrul comun al documentelor emise + sursele (migrarea `20270123a_ctc_registru_documente`, NEAPLICATĂ; PR-BD + PR-ecran)

S0b vine după S0a (aplicată) și o cere în `$pre$`: tabelele ei cu RLS și funcțiile chemate de registru (`fn_ctc_drept`, `fn_ctc_carte_drept`,
`fn_ctc_config_optiuni`) cu amprentele corpurilor livrate (= blocul DETALII al revenirii 20270122a), plus `fn_sud_drept_buletine` (S2b) și
`fn_executie_proiect_permis` (20261209a). Funcțiile `fn_ctc_` străine = EXACT 28 de nume (5 autorizații, 2 rubrica S2b, 21 S0a); S0b nu schimbă
nimic din S0a, S2b, Izometrie sau Execuție.

### 3.1 Tabelele (toate noi; clienții doar CITESC, prin `fn_ctc_carte_drept(carte, false)`; scrierile doar prin RPC-uri)

* **`ctc_registru_serii`**: carte, `volum` (NULL = pe proiect), `cheie`, `istorica`, `politica` / `tip_document` (seriile emiterilor noi) sau
  `eticheta` + `descriere` (seriile istorice, confirmate de contul CTC care le creează: `confirmata_de` / `_la`), `ultimul_numar`. Unicitate
  `UNIQUE NULLS NOT DISTINCT (carte_id, volum, cheie)` (L16). Cheia unei serii noi = EXACT `fn_ctc_registru_cheie_serie(politica, tip, volum)` (aceeași
  funcție la alocare și în CHECK, L19):

| Politica (configurația activă) | Seria | `volum` | `cheie` |
|---|---|---|---|
| `serie_pe_tip_proiect` | carte × tip | NULL | `tip:<tip>` |
| `serie_comuna_proiect_volum` (S0-1: PVRC + PVLA + PV probă) | carte × volum | volumul | `comuna` |
| `numerotare_proprie` (tabel de sudură, buletin VT: n = 1..k) | carte × volum × tip | volumul | `proprie:<tip>` |
| `registrul_constructorului` (S0-2: FD-ul de probă) | carte (= proiect) | NULL | `constructor` |
| `fara_numar` (PVV) | — (identitate internă: `document_uid` / `id`) | — | — |
| `necunoscut` / `dezactivat` | refuz 23514 la tipărire | | |

* **`ctc_registru_documente`**: o **versiune** pe rând. Identitatea documentului `document_uid` (comună versiunilor), carte, `pozitie_id` (o piesă
  GENERATĂ a profilului configurației; poziția dă tipul de document și volumul, lista `fn_ctc_registru_optiuni()->pozitii_tip`), `unitate_id`
  (unitate activă a cărții, în volumul poziției) și `proba_id` (`executie_probe_tronsoane` al proiectului cărții) opționale, `origine` (emis /
  import_istoric), `politica` + `configuratie_id` (fixate la tipărire), `serie_id` + `numar` (sau NULL pe fara_numar), `numar_tiparit` +
  `numar_canonic` (doar import istoric), `versiune` + `versiune_precedenta_id` + `motiv_versiune`, `stare`, `roluri_cerute` (= semnatarii poziției
  ∪ rolurile în plus date la emitere, ex. `isc` pe FD-urile cu participare), `sursa_fisier` (scanul, în `ctc-documente`, sub
  `registru/<carte>/<document>/`), anularea (`motiv_anulare`, `anulat_de` / `_la`). Indexuri unice (L16): `(document_uid, versiune)`; O SINGURĂ versiune
  vie pe document (`document_uid WHERE stare <> 'anulat'`); numărul ținut pe versiunea 1 pentru totdeauna (`(serie_id, numar) WHERE numar IS NOT NULL
  AND versiune = 1`) — **anularea nu eliberează numărul**.
* **`ctc_registru_semnaturi`** (D14): document, rol (lista rolurilor din profil), `employee_id` SAU `extern_nume`, `data_semnare` (nu în viitor,
  Europe/Bucharest), `hr_decizie_id` rezervat S9a (CHECK: NULL până atunci), retragere cu motiv o singură dată. O bifă activă pe (document, rol).
* **`ctc_registru_intentii`** (L04 / L05): cheia UUID a fiecărei scrieri, operația, amprenta cererii (md5), rezultatul. Contul își vede doar cheile
  proprii (după un răspuns necunoscut ecranul își caută cheia). Retry cu aceeași cheie = același rezultat (aceeași serie, același număr); aceeași cheie
  cu altă cerere sau de alt cont = **CT409** (cod propriu: apelul nu execută nimic, dar cheia EXISTĂ pe server — clientul nu o tratează ca refuz
  care dovedește neexecutarea, L05).
* Fără DELETE / TRUNCATE pe niciun tabel al registrului (trigger-e de refuz); proveniența (`creat_de`, `actualizat_de`, `anulat_de`, `retrasa_de`,
  `confirmata_de`) o scriu gărzile BEFORE din `auth.uid()`; fără cont logat = 42501.

### 3.2 Stările și tranzițiile (o singură definiție: `fn_ctc_registru_optiuni()->tranzitii`, citită de gardă și de RPC-uri, L20)

`ciorna → tiparit | anulat`, `tiparit → semnat | anulat`, `semnat → in_carte | anulat`, `in_carte → anulat`, `anulat` = final. Numărul se alocă O DATĂ,
la `ciorna → tiparit`; scanul se pune doar pe `tiparit`; „semnat” cere scanul ȘI bifa activă pe FIECARE rol cerut (§5.11); corectura unui document
tipărit / semnat / în carte = **versiune nouă cu motiv** (D13): același număr, versiunea veche devine `anulat` cu motivul „Înlocuit de versiunea N: …”,
versiunea nouă pornește `tiparit` (se semnează din nou).

### 3.3 RPC-urile (SECURITY DEFINER, `search_path = public, pg_temp`, EXECUTE doar `authenticated`; toate cer `p_cheie uuid`)

| RPC | Ce face |
|---|---|
| `fn_ctc_registru_emite(cheie, carte, pozitie_cod, unitate, proba, roluri_extra[], tipareste)` | ciornă pe o poziție generată; cu `tipareste` = și numărul |
| `fn_ctc_registru_tipareste(cheie, document)` | ciorna → tipărit: numărul după politica configurației ACTIVE de acum |
| `fn_ctc_registru_versiune_noua(cheie, document, motiv)` | D13 |
| `fn_ctc_registru_anuleaza(cheie, document, motiv)` | anulare cu motiv (numărul rămâne ocupat) |
| `fn_ctc_registru_scan(cheie, document, cale)` | scanul unui document tipărit (fișierul există în `ctc-documente`, sub `registru/<carte>/<document>/`) |
| `fn_ctc_registru_avanseaza(cheie, document, stare)` | `semnat` (scan + toate bifele) / `in_carte` |
| `fn_ctc_registru_bifa(cheie, document, rol, employee, extern, data)` / `fn_ctc_registru_bifa_retrage(cheie, semnatura, motiv)` | D14, doar pe `tiparit` |
| `fn_ctc_registru_serie_istorica(cheie, carte, volum, eticheta, descriere)` | seria istorică observată + semnificația ei, confirmate de contul CTC |
| `fn_ctc_registru_import_istoric(cheie, serie, pozitie_cod, unitate, proba, numar_tiparit, numar_canonic)` | §5.10: numărul tipărit ca text; coliziunile NU se refuză |

Alocarea (`fn_ctc_registru_aloca`, internă): politica din configurația activă; `necunoscut` / `dezactivat` = 23514; **tipul `decizie` e refuzat mereu**
(la emitere și la alocare), oricare ar fi configurația — întrebarea 1 din §4 rămâne deschisă la owner. Altfel `pg_advisory_xact_lock(carte, volum,
cheie)` → seria creată la nevoie (`INSERT … ON CONFLICT DO NOTHING`) → `SELECT … FOR UPDATE` pe rândul seriei → `ultimul_numar + 1`.
**Ordinea lock-urilor** (L06, scrisă în fiecare RPC): cheia intenției (înaintea oricărui lock) → `ctc_carti FOR KEY SHARE` → configurația activă
`FOR SHARE` → documentul `FOR UPDATE` → advisory-ul seriei → seria `FOR UPDATE`; unitatea legată `FOR KEY SHARE`. Cartea e luată `FOR KEY SHARE`
(nu `FOR UPDATE`): emiterile pe serii diferite ale aceleiași cărți nu se așteaptă; o schimbare de configurație (S0a, cartea `FOR UPDATE`) se
serializează cu emiterea, deci politica e cea a configurației active la tipărire (proba de concurență: ambele ordini).

**Coliziunea istorică** (`v_ctc_registru.coliziune_istorica`): aceeași serie istorică + același `numar_canonic` pe documente DISTINCTE, vii (§5.10:
„neconcordanță”, fără „reparare”; versiunile aceluiași document și documentele anulate nu se numără). `v_ctc_registru` (security_invoker) mai dă
`roluri_lipsa` (rolurile cerute fără bifă activă) și `bife_active`.

### 3.4 Sursele din `ctc_documente_carte` (tabelul 20260930h)

* `sursa` ∈ upload / arhiva_comenzi / **buletin_ndt** (`sud_buletine.id`, bucket `izo-ndt`; numele NU începe cu `izo_`: poarta E2 a Izometriei
  citește corpurile funcțiilor textual și ar trata un `'izo_…'` dintr-o funcție DEFINER ca citire a registrului ei) / **probe** (`executie_probe_presiune.id`, bucket
  `executie-contracte`) / **registru** (`ctc_registru_documente.id`, bucket `ctc-documente`); coloana nouă `referinta_id`; CHECK-urile
  `ctc_documente_carte_sursa_check` / `_fisier_bucket_check` / `ctc_doc_sursa_coerenta` înlocuite (aceleași nume) cu listele extinse; pe sursele
  vechi `referinta_id` e NULL. `$stare$` verifică definițiile 20260930h exacte și că toate rândurile existente sunt pe sursele vechi: **aplicarea nu
  modifică date** (preview-ul de producție numără rândurile pe sursă / bucket și pe cele respinse de noul CHECK, așteptat 0).
* Garda `trg_ctc_doc_sursa_garda` (BEFORE INSERT OR UPDATE OR DELETE, ROW; SECURITY DEFINER cu verificări explicite; Jakarinos r1): rândurile EXCLUSIV pe
  sursele vechi trec neatinse (politicile 20260930h cu steagul `can_access_ctc`). ORICE scriere care atinge un rând pe o sursă nouă — inserarea,
  modificarea oricărei coloane, întoarcerea pe o sursă veche, ștergerea — cere contul logat + scrierea CTC pe carte (modulul). Pe sursa nouă: cartea are
  **configurație** (S0a îi îngheață atunci proiectul, deci o legătură nu poate ajunge pe proiectul altei cărți), plus dreptul pe entitatea referită, pe
  proiectul cărții (L09): buletinul **confirmat** cu `fn_sud_drept_buletine` (owner / MP / responsabilul CTC, S2b) ȘI `fn_sud_drept(proiect, 'citire')`
  (citirea fișierului; un MP cu sub-modulul `ctc.carti` scrie pe buletine, dar nu le citește), proba de presiune **cu fișier** cu
  `fn_executie_proiect_permis` (contul restrâns în Execuție nu leagă proiectele nepermise; aceeași regulă la `p_proba` în emitere / import), documentul
  registrului **semnat / în carte** (cu scan) al aceleiași cărți. Calea, bucket-ul și numele fișierului le scrie SERVERUL din sursă (L08); o schimbare
  doar de metadate (status, observații, pagini) nu le atinge. Întoarcerea pe o sursă veche (acțiunile vechi ale ecranului: încarcă / atașează din
  arhivă / scoate fișierul, `src/ctc/ctcDb.js`) golește `referinta_id` pe server.
* **Politica nouă `ctc_documente_carte_surse_noi_r`** (RESTRICTIVE, SELECT): rândurile pe sursele noi se văd DOAR cu dreptul CTC de modul (cele vechi exact
  ca azi). E o schimbare de politică pe un tabel existent: intră la „da”-ul owner-ului la aplicare. Efect: un cont doar cu steagul vechi nu vede
  legăturile din arhive (nici în progresul cărții).
* **Fișierele din `izo-ndt` NU primesc politică nouă**: CTC le citește prin politicile existente ale Izometriei (`sud_ndt_citire` + restrictiva
  `sud_ndt_r_sel` cer `fn_sud_drept(proiect, 'citire')`, verificat explicit la legare). Porțile Izometrie amprentează
  politicile `storage.objects`, deci S0b nu le atinge (`IZO_PORTI: neatins`).

### 3.5 Codurile de eroare pentru ecran

| Cod | Când |
|---|---|
| 42501 | fără drept de scriere CTC (sau document / carte inexistente); sursa referită inexistentă / a altui proiect / fără drept pe ea; fără cont logat |
| CT409 | cheia de intenție există deja pentru altă cerere / alt cont (apelul nu a executat nimic; intenția locală rămâne de lămurit) |
| 22023 | cheie lipsă; poziție care nu se emite din registru; motiv / etichetă / număr tipărit gol; bifă cu doi semnatari / niciunul / dată viitoare; scan în afara `registru/<carte>/<document>/` |
| 23505 | serie istorică cu aceeași etichetă pe volum; a doua bifă activă pe același rol |
| 23514 | regulă de business: fără configurație activă, politica necunoscută / dezactivată, tipul `decizie`, tranziție nepermisă, a doua tipărire, unitate / probă străină, rol necerut, „semnat” fără scan sau fără toate bifele, buletin neconfirmat, probă fără fișier, document din registru nesemnat |
| 42P01 / PGRST202 | migrarea neaplicată → ecranul arată „registrul nu e încă activ”, fără scrieri |

### 3.6 Ce NU intră în S0b

* Proba DOCX → PDF pe un formular (D12) rămâne în **S4**, pe PVLA (`il_029_001`), primul formular generat (decizia 6 din §4 se mută acolo).
* Lotul de examinare (S3) nu are încă tabel: legătura documentului cu lotul vine în S3, cu FK-ul ei.
* Legătura bifei cu titularul din `hr_decizii` (D5) = S9a (coloana `hr_decizie_id` e rezervată, NULL).
* Încărcarea scanului din ecran cere scrierea în bucket-ul `ctc-documente`, a cărui politică e azi pe steagul vechi `can_access_ctc` (întrebarea 2
  din §4): RPC-ul scanului verifică doar că fișierul există sub calea documentului. Fila „Registru” din S0b doar listează, emite numere de probă
  și anulează; bifele / scanul / semnarea din ecran vin cu S4.

## 4. Decizii luate aici și întrebări deschise pentru owner

**Decizii (în limita spec-ului):**
1. Felia S0 e împărțită S0a / S0b (§0). S0a nu atinge Izometria; pe tabelele existente adaugă DOAR trigger-ul `trg_ctc_carti_proiect_inghetat` pe `ctc_carti`
   (plus trigger-ele interne ale FK-urilor noi).
2. Fără FK la `executie_tronsoane` (porțile Izometrie); legătura e verificată de gardă pe proiect.
3. Dreptul scheletului = modulul `ctc` (editor / admin la scriere), nu steagul `can_access_ctc`; refuz generic 42501.
4. Cuplările de după proba finală = unități cu `pozitie_in_carte = 'bloc_final_cuplare'`; piesele de închidere = faze PVLA (S4).
5. PCCVI: în S0a rândurile se introduc manual; **extragerea automată din PT** rămâne felie separată (cititor PDF + confirmare om, după modelul S2).
6. Șablonul DOCX și calea DOCX → PDF: decizia e `completeazaDocx()` (JSZip, `src/redari/docx.js`) pentru DOCX și **Edge cu pdf-lib** pentru
   PDF (precedentul `merge-declaratie-anexe`); proba pe un formular NU încape în S0a (nu există încă un registru care să dea numărul și nici
   șablonul aprobat al unui formular, D12) — se face în **S4**, pe PVLA (`il_029_001`), primul formular generat (S0b aduce registrul care dă
   numărul, dar nu și șablonul aprobat).
7. Ștergerea unei cărți cu schelet e refuzată (istoricul rămâne); cartea se închide prin `status`.
8. (S0b) Un document din registru = o **poziție generată a profilului**; poziția dă tipul de document, volumul și semnatarii ceruți (D14). Lista
   pozițiilor emise (`pozitii_tip`) e legată de codurile profilului Transgaz v1; o versiune de profil cu alte coduri = migrare care schimbă lista.
9. (S0b) Seriile: `numerotare_proprie` = pe carte × volum × tip (tabelul n și buletinul VT n au serii separate, numerotate la fel de S3 pe același
   lot); `serie_pe_tip_proiect` și `registrul_constructorului` = pe carte (= proiect), fără volum; registrul constructorului e comun tuturor tipurilor
   care îl folosesc (azi doar FD-ul de probă). Sufixele „nA” pe obiecte (Bentu) nu sunt modelate: numerotarea istorică se importă ca text.
10. (S0b) Coliziunile istorice nu se refuză și nu se repară: se arată (§5.10); CTC le rezolvă prin anulare / versiune.
11. (S0b) Tipul `decizie` nu intră în registru (refuz la emitere și la alocare) până la răspunsul la întrebarea 1.

**Întrebări pentru owner (nu blochează S0a):**
1. Registrul comun să acopere și deciziile de numire (propunerea din §7)? Până la răspuns `decizie` = `dezactivat` în politica de numerotare.
2. Alinierea tabelelor CTC vechi (20260930h) la dreptul de modul (`user_module_access` `ctc`) în locul steagului `can_access_ctc` — migrare
   separată; azi un cont doar cu steagul vede cărțile vechi, dar nu scheletul (și invers, un cont doar cu modulul vede scheletul, dar nu cărțile,
   deci nici lista din ecran).
3. Obligativitatea PVRC-ului unității și a pachetului de lansare validat (§7 pct. 17 / 23): confirmarea CTC schimbă `de_confirmat` → `cerut` /
   `optional` printr-o versiune nouă de profil (migrare).
4. Toleranța de lungime pe proiect (§5.3) și fereastra orară a FD / PV față de sfârșitul fazei (§5.9): setări de configurație în S4 / S7, nu în S0a.
5. (S0b) Numerotarea proprie a tabelului de sudură / buletinului VT: o serie pe volum (decizia 9) sau o singură serie pe carte, indiferent de volum?
   Azi pe volum (doar Conducta are tabele de sudură în profil).
6. (S0b) Încărcarea scanurilor registrului din ecran: bucket-ul `ctc-documente` cere azi steagul vechi `can_access_ctc` (întrebarea 2). Până la
   alinierea dreptului, scanul și semnarea din ecran (S4) merg doar pentru conturile care au ȘI modulul ȘI steagul.

## 5. Probe

* `scripts/pglite/test_ctc_carte_schelet_local.mjs`: validatorul runnerului; scheletul = blocurile verbatim 20260930h / 20261222b; detaliul
  funcțiilor din revenire = calculat; migrarea ca runnerul (plafon 5000, pașii L15 v2 reali, garda finală) + dry-run-ul de pe clonă
  (`supabase/tests/20270122a_ctc_carte_schelet_dryrun.sql`, 4 blocuri) + paritatea dreptului pe 8 conturi; manifestul L15 = lista revizuită
  `supabase/tests/20270122a_ctc_carte_schelet.l15.obiecte.tsv`; refuzurile migrării și ale revenirii; apply → revenire → re-apply; mutanți
  comportamentali (prinși de dry-run), structurali (prinși de postcondiții), pe gărzi (același scenariu, alt rezultat).
* Fixtura dry-run-ului scrie doar ce acceptă schema PRODUCȚIEI (proba de clonă din 01.12.2026 a picat pe `user_module_access_module_fk`: modulul
  sintetic `ctcx` nu era în `app_modules`): modulele străine sunt `ctcx` (înregistrat în `app_modules` doar în tranzacția dry-run-ului, ROLLBACK) și
  modulul real `executie`; rolul profilului explicit (implicitul `'manager'` nu trece `profiles_role_chk`); `cod_intern` pe proiecte (NOT NULL UNIQUE).
  Scheletul PGlite are pe tabelele fixturii EXACT constrângerile și NOT NULL-urile producției (listă scrisă de mână din dumpul schemei clonei, comparată în
  secțiunea 2b a probei); fixtura veche pică acolo pe același FK ca pe clonă, iar fiecare reparație scoasă pe rând pică pe constrângerea ei.
* `supabase/tests/20270122a_ctc_carte_schelet_concurenta.sh` (două sesiuni psql reale, barieră `pg_blocking_pids`, cluster dispensabil): două configurații
  simultane (v2, o singură activă), configurație identică (23505), cod de unitate dublu (23505), confirmare după editare (amprenta cuprinde editarea → `confirmat`),
  editare după confirmare (`schimbat`), mutarea proiectului cărții cu unitate comisă (23514 prin trigger-ul de pe `ctc_carti`).
* Revenirea refuză și când profilul nu mai e seed-ul livrat (amprentă structurată a profilului + versiunilor + pozițiilor, aceeași constantă în postcondiția
  migrării): o versiune / poziție adăugată sau modificată ulterior nu se pierde în tăcute (Jakarinos r1 P1).
* Pe clonă (coordonatorul): `C:\Users\Gazpet-Ai\claude-tasks\s0_clona\` după tiparul `s1_clona` (citire → manifest → aplicare → dry-run →
  revenire → istoric → reaplicare; concurența din WSL pe clusterul dispensabil).
* **S0b**: `scripts/pglite/test_ctc_registru_local.mjs` (baza = scheletul S0a + `supabase/tests/20270123a_ctc_registru_documente_schelet.sql` + migrarea
  S0a REALĂ prin pașii runnerului): validatorul (5000 / 2000), blocurile verbatim (20270114a `sud_buletine` + `fn_sud_drept`, 20260914, 20261209a),
  amprentele din `$pre$` = blocul DETALII al revenirii 20270122a, dry-run-ul de pe clonă (`supabase/tests/20270123a_ctc_registru_documente_dryrun.sql`,
  6 blocuri: t_drept, t_alocare, t_versiuni, t_semnare, t_istoric, t_surse), rândurile vechi `ctc_documente_carte` identice după aplicare și după
  revenire, manifestul L15 = lista revizuită (`…l15.obiecte.tsv`), refuzurile migrării / revenirii, lanțul S0b → S0a desfăcut în ordine, mutanți
  comportamentali / structurali / pe gărzi. Concurența: `supabase/tests/20270123a_ctc_registru_documente_concurenta.sh` (8 emiteri paralele pe aceeași
  serie, retry cu aceeași cheie după commit / rollback / altă cerere, configurație ↔ emitere în ambele ordini, versiune ↔ anulare, revenirea ținută
  deschisă / refuzată NOWAIT). Preview pe producție: `supabase/tests/20270123a_ctc_registru_documente_preview.sql` (doar citire).
* Limite declarate: PGlite = o conexiune, superuser; concurența reală se probează cu scriptul de mai sus pe clusterul dispensabil; RPC-urile iau lock pe
  rândul cărții, deci cererile se serializează pe carte; postcondiția „funcțiile noi cheamă doar auth.uid() și funcții proprii” e un diagnostic textual
  (regex pe apeluri), nu garanția L15 — aceea e amprenta globală a runnerului.

## 6. Implicitele profilului aplicate automat la o carte nouă (migrarea `20270204b_ctc_implicite_profil_carte`, NEAPLICATĂ; PR-BD + PR-ecran, 05.12.2026)

Decizia owner-ului (04.12.2026): (1) la deschiderea unei cărți pe un profil care are implicite, ERP-ul creează SINGUR configurația v1 și regulile PVLA v1
din implicitele PROFILULUI, cu motivul „implicitele profilului <cod> v<n>” și autorul = cel care a creat cartea; CTC schimbă doar abaterile (versiune
nouă + motiv, ca azi). (2) O decizie „pentru toate cărțile” = versiune nouă a implicitelor profilului (migrare); cărțile existente NU se mută singure (D15).
(3) Implicitele configurației stau pe SERVER, pe versiunea de profil, ca implicitele regulilor (`ctc_pvla_reguli_implicite`, S4a); ecranul le citește de acolo
(L19: o singură definiție; valorile scrise până acum în client — `configImplicita` din `ctcSchelet.js`, varianta unei singure cărți — dispar).
Numărul migrării e `20270204b` (`20270204a` e luat de `izometrie/inventar-tronson`, `20270203a` de `izometrie/clase-drept-ctc`, ambele pe branch-uri).

### 6.1 Ce intră în BD

* **`ctc_config_implicite`** (PK `profil_versiune_id` → `ctc_profil_versiuni`): `numerotare` jsonb, cele 10 setări, `volume`, `sursa`, cu ACELEAȘI CHECK-uri ca
  `ctc_carte_configuratii` (`fn_ctc_numerotare_valida` / `fn_ctc_config_valori` / `fn_ctc_volume_valide`: listele o singură dată). Tabel separat, nu
  extinderea `ctc_pvla_reguli_implicite`: alt concept (S0a, nu S4a) și un tabel S4a scris doar prin migrare nu se lărgește dintr-o migrare S0. Scriere
  DOAR prin migrare (UPDATE / DELETE / TRUNCATE refuzate); citire = cine citește profilul (`fn_ctc_drept(false)`).
* **Seed Transgaz v1**: numerotarea S0-1 / S0-2 (PVRC + PVLA + PV probă = serie comună pe proiect × volum; FD probă = registrul constructorului; PVV = fără
  număr; tabel sudură + buletin VT = numerotare proprie; decizie = dezactivat), volumele `{conducta}`, **toate cele 10 setări = `necunoscut`** (nedecise —
  întrebările din §6.4; clientul punea până acum varianta unei singure cărți: probele intercalate, cuplări / închidere „da”, planșa unității, un rând pe
  sudură, etalonările o dată în Partea I, ISC după programul avizat — fără decizie).
* **`fn_ctc_carte_creeaza(cheie, profil_versiune, proiect, contract, template, denumire, beneficiar, nr. contract, data, localitate, județ, tronsoane)`**
  → jsonb — RPC SECURITY DEFINER: inserează cartea (`ctc_carti`, F1), apoi, DACĂ profilul dat are implicite ale configurației, cheamă `fn_ctc_config_noua`
  (S0a, corpul 20270130b: validările, lock-urile, proveniența) cu setările implicite și motivul „implicitele profilului <cod> v<n>”; dacă profilul are și
  implicite de reguli ȘI cartea are proiect (`ctc_pvla_reguli.proiect_id` e obligatoriu), cheamă `fn_ctc_pvla_reguli_noua` (S4a) cu cheia derivată
  `md5(cheie || ':reguli')::uuid`. Fără profil / fără implicite = carte fără configurație și fără reguli, NU eroare. **Carte fără proiect în Execuție =
  NICI configurație, nici reguli, chiar cu profil**: o configurație ar îngheța `proiect_id = NULL` (`trg_ctc_carti_proiect_inghetat`, 20270122a: proiectul nu
  se mai schimbă cât cartea are schelet) și cartea n-ar mai putea primi niciodată un proiect; implicitele se aplică din „Schelet carte” după legarea
  proiectului (ecranul le propune de pe server). Lipsurile sunt explicate pe FIECARE ramură (L18, niciodată NULL fără configurație / reguli):
  `configuratie_lipsa` și `reguli_lipsa` ∈ fara_profil / carte_fara_proiect / profil_fara_implicite (regulile cer configurația activă, deci un profil fără
  implicite de configurație nu dă nici reguli). Răspunsul: `carte_id`, `carte` (rândul), `profil`, `configuratie_id` / `_versiune`, `reguli_id` / `_versiune`,
  `motiv`. Validările de STARE (template activ, proiectul / contractul există, versiunea de profil activă) sunt doar ale unei creări NOI și stau DUPĂ cheie
  (vezi Idempotență); validările FORMEI cererii (denumire, lungimi, tronsoane) sunt deterministe pe cerere și stau înaintea cheii. Checklist-ul din template
  (`ctc_documente_carte`) rămâne pasul client de după creare (F1; `populeazaCarte` e IDEMPOTENTĂ: inserează doar pozițiile din template care lipsesc, pe cheia
  poziție-template + unitate, deci o populare oprită la jumătate — loturi de 200 — se reia fără dubluri; eșecul ei = cartea există, avertisment vizibil în
  listă și „Completează din template (N)” în detaliu când checklist-ul e incomplet față de template).
* **Dreptul**: (a) de a crea cartea = ACEEAȘI regulă ca politica `ctc_carti_insert` (20260930h: owner sau steagul `can_access_ctc`), într-o funcție
  (`fn_ctc_carte_creare_drept`; paritatea cu politica se probează pe 8 conturi în dry-run; `$pre$` cere deparsarea EXACTĂ a politicilor `ctc_carti`);
  (b) accesul la proiectul cărții în Execuție (`fn_executie_proiect_permis(proiect, false)`; fără proiect = doar conturile nerestrânse — convenția
  20270130b; azi un cont restrâns putea crea o carte fără proiect prin inserare directă: nu mai poate prin RPC); (c) cu profil: și dreptul de scriere pe
  modulul CTC (`fn_ctc_drept(true)`) — configurația o scrie `fn_ctc_config_noua`, cu drepturile ei; un cont doar cu steagul deschide cartea fără profil, ca
  azi. Refuz generic 42501, fără oracol (proiect nepermis = proiect inexistent; dreptul înaintea oricărei validări). Tiparul 20270130b / 20270131a /
  20270201a: PRE → ÎNCADRARE (handler care reverifică dreptul + accesul la orice eroare; încălcarea indexului unic pe proiect — a doua carte, inclusiv la
  concurență — = mesajul propriu 23505 al contractului, dat DOAR de handler, fără verificare EXISTS înainte: la concurență n-ar ajuta) → RETRY (cheia deja scrisă: cartea rezultată RECITITĂ — lipsă = 42501 — și
  reverificarea pe proiectul ei ACTUAL, nu pe cel din cerere: cartea se poate muta cât n-are schelet; apoi rezultatul vechi) → FINAL (reverificare pe
  proiectul EFECTIV, înaintea rezultatului).
* **Idempotență (L04 / L05)**: `ctc_carte_intentii` — o cheie UUID pe cerere, amprenta cererii (md5 pe forma canonică: textele fără alb la capete), rezultatul
  scris o singură dată (gardă BEFORE: proveniența din `auth.uid()`, restul înghețat; fără DELETE / TRUNCATE). Retry cu aceeași cheie și aceeași cerere =
  același rezultat (aceeași carte) **chiar dacă între timp template-ul s-a dezactivat sau versiunea de profil s-a retras** (validările de stare stau după
  cheie; o creare NOUĂ cu acel template / profil = 22023); aceeași cheie cu altă cerere / alt cont = CT409 (nimic executat). Citibil doar contului care a
  scris cheia, cu dreptul de creare, când cartea rezultată e vizibilă lui (politicile `ctc_carti`) ȘI accesul la proiectul EFECTIV al cărții e încă al lui
  (`fn_executie_proiect_permis(c.proiect_id, false)`, aceeași regulă ca RETRY-ul: un cont restrâns între timp la alt proiect nu mai vede rezultatul nici prin
  jurnal, deci reconcilierea nu ocolește restricția).
* **Lock-uri** (L01 / L06): cheia (INSERT … ON CONFLICT) → INSERT `ctc_carti` (indexul unic pe proiect poate aștepta o inserare necomisă) →
  `fn_ctc_config_noua` (cartea FOR UPDATE → configurații / unități → INSERT; KEY SHARE pe `ctc_profil_versiuni`) → `fn_ctc_pvla_reguli_noua` (cheia derivată
  → cartea FOR UPDATE → configurația FOR SHARE → regulile FOR UPDATE → INSERT). Toate rândurile blocate sunt ale cărții noi (invizibile altora): fără ciclu cu
  RPC-urile existente. Migrarea: LOCK static `SHARE ROW EXCLUSIVE NOWAIT` pe `ctc_profil_versiuni` (ținta FK-ului), plafonul standard 5000; revenirea refuză
  cu chei scrise (istoricul creărilor), dacă `ctc_config_implicite` nu e EXACT seed-ul livrat (un rând, Transgaz v1, valorile seed-ului) și dacă STRUCTURA
  celor două tabele nu e cea livrată (coloane cu tip / NOT NULL / default, constrângeri, indexuri — constantele generate de proba PGlite): versiunile noi
  ale implicitelor sau o coloană adăugată de o migrare de după se revin întâi ele, altfel `DROP TABLE` le-ar șterge.
* **Checklist-ul și concurența (PR-ecran, Jakarinos r2 P1)**: `ctc_documente_carte` NU are unicitate pe (carte, poziție-template, unitate); două sesiuni
  DIFERITE care completează același checklist în același timp pot insera amândouă aceeași poziție. Ecranul: lacăt exclusiv pe carte între taburile aceluiași
  browser (Web Locks, fail-closed), recitire după inserare și RAPORTAREA dublurilor ca eroare vizibilă (banner roșu în detaliu, cu rândurile de șters), nu
  ascundere. Garanția pe server = **propunere de migrare separată, la decizia owner-ului** (atinge un tabel existent cu date): index unic parțial
  `(carte_id, template_pozitie_id, tronson) NULLS NOT DISTINCT WHERE template_pozitie_id IS NOT NULL` + preflight pe dublurile existente (nu se știe dacă
  producția are) + un RPC de completare cu `ON CONFLICT DO NOTHING` (PostgREST nu poate ținti un index parțial). Până atunci riscul rămâne cel de azi
  (crearea veche insera tot checklist-ul fără nicio protecție), dar vizibil.

### 6.2 Codurile de eroare pentru ecran

| Cod | Când |
|---|---|
| 42501 | fără dreptul de creare (nici owner, nici steag), proiect nepermis / inexistent pentru un cont restrâns, carte fără proiect la un cont restrâns, profil ales fără dreptul de scriere CTC; fără cont logat |
| CT409 | cheia există deja pentru altă cerere / alt cont (nimic executat) |
| 22023 | denumire goală / prea lungă, tronsoane cu dubluri / goale / peste 200, cheie lipsă (forma cererii, înaintea cheii); template lipsă sau inactiv, proiect / contract inexistent (cont nerestrâns), profil inexistent sau inactiv (starea, doar la o creare NOUĂ, după cheie) |
| 23505 | proiectul are deja o carte (mesaj propriu, și când indexul unic pică la concurență; indexul rămâne garanția) |
| PGRST202 / 42P01 | migrarea neaplicată → ecranul spune „încă neactiv” și NU creează nimic (nu cade pe inserarea directă); la o RETRIMITERE codul dovedește doar încercarea curentă → cheia rămâne „de lămurit” |
| 200 fără forma așteptată | răspuns fără `carte_id` numeric → ecranul NU îl ia drept succes: cheia rămâne, formularul înghețat, lista se recitește |

### 6.3 Ecranul (PR-ecran)

* `CtcCarti.jsx`: „➕ Carte nouă” trece prin RPC (controlerul fără React `ctcCarteNouaControler.js`: cheie pe cerere scrisă local înaintea apelului, formular
  înghețat la rezultat necunoscut / CT409 cu „Retrimite identic”, reconcilierea cu jurnalul `ctc_carte_intentii`, Web Locks între taburi); profilul e PROPUS
  după beneficiarul template-ului (`Transgaz` → `transgaz` v1), cu previzualizarea implicitelor de pe server („configurația v1 din implicitele profilului”,
  numărul setărilor necunoscute, regulile PVLA doar cu proiect; fără proiect: „fără configurație și fără reguli, se aplică din Schelet carte după legarea
  proiectului”); un cont fără scriere CTC creează fără profil (ca azi). Stările citirii implicitelor sunt DISTINCTE (ok / eroare / neactivat): o eroare nu
  devine „profilul nu are implicite”. Succesul se dovedește înaintea ștergerii urmei (răspuns 200 fără cartea = necunoscut); după necunoscut / CT409 lista se
  recitește efectiv și cheile se reconciliază; controlerul se reface la schimbarea contului; încărcările au generație (L24); profilurile / versiunile /
  implicitele se citesc pe pagini până la pagina goală (L23). Jurnalul indisponibil (tabel lipsă) NU șterge urmele locale: rămân „de lămurit”, fără trimiteri
  noi, iar starea se ridică la prima citire reușită; rezultatul din jurnal e luat în seamă doar cu un identificator de carte valid (aceeași regulă ca la RPC).
  Checklist-ul din detaliu se citește ÎNTREG (pe pagini), altfel completitudinea față de template ar fi falsă pe cărțile mari; navigarea (listă ↔ detaliu)
  invalidează continuările pornite înainte (generația navigării reținută la PORNIREA cererii: crearea A nu înlocuiește ecranul cărții B deschise cât RPC-ul
  aștepta); schimbarea contului resetează cartea deschisă și avertismentele. Catalogul profilurilor necitit (eroare) la un cont care poate alege profil =
  profilul blocat cu explicație și crearea oprită (nu „fără profil” din greșeală). Lipsurile față de template se derivează din template + checklist-ul
  curent (se actualizează imediat la ștergere).
* Checklist-ul după creare: eșecul lui lasă un avertisment PERSISTENT în listă („Cartea #N s-a creat, dar checklist-ul … Deschide cartea”), nu un toast pierdut
  la schimbarea ecranului; `CtcCarteDetaliu.jsx` arată „Checklist-ul nu e complet față de template: N poziții lipsesc” + „Completează din template (N)” când
  popularea s-a oprit la jumătate (comparația pe cheia poziție-template + unitate, `pozitiiLipsa` în `ctcUtil.js`; `populeazaCarte` inserează doar lipsa).
* `CtcScheletCarte.jsx`: prima configurare pornește de la implicitele profilului de pe server (`ctc_config_implicite`; `configDinImplicite` în `ctcSchelet.js`
  înlocuiește `configImplicita`); profil fără implicite = totul „necunoscut”.
* `CtcCatalogPvla.jsx`: mesajul regulilor spune că cărțile noi primesc implicitele automat; pe o carte veche se aplică doar după salvare (neschimbat).

### 6.4 Întrebări pentru owner (până la răspuns, în implicite stau `necunoscut`) — RĂSPUNSE 05.12.2026, vezi §6.6

1. Locul probelor în carte: grupate (Partea III) sau intercalate după unitatea probată? (clientul propunea „intercalate”, varianta unei singure cărți)
2. Cuplările după proba finală: da / nu? Piesele de închidere (pistonare, astupare) după proba finală: da / nu? (clientul propunea „da / da”)
3. Planșele PVLA: planșa unității sau planșele traseului după km? (clientul propunea planșa unității)
4. Forma tabelului de sudură: grupat pe echipe sau un rând pe sudură? (clientul propunea un rând pe sudură)
5. Certificatele de etalonare: lângă fiecare probă sau o dată în Partea I? (clientul propunea o dată în Partea I)
6. Participarea ISC la fazele determinante: după programul avizat sau fără participare? (clientul propunea „după programul avizat”)
7. Informarea autorităților, pachetul de probă, pachetul de lansare: cerute / necerute? (nedecise și în client)
8. Cărțile existente (create înainte) rămân fără configurație până le configurează CTC (D15) — confirmare.
9. Cărțile FĂRĂ proiect în Execuție: la creare nu primesc configurația / regulile din implicite nici cu profil (altfel proiectul n-ar mai putea fi legat
   niciodată); se aplică din „Schelet carte” după legarea proiectului. Convine, sau o carte cu profil trebuie să ceară obligatoriu proiectul?

### 6.5 Probe

* `scripts/pglite/test_ctc_implicite_profil_local.mjs` (baza = lanțul real până la 20270201a): validatorul (5000 / 2000), fișierele LF, LOCK-ul static (setul
  de zi din text), structura RPC-ului (PRE → ÎNCADRARE → RETRY → FINAL → handler exact), amprentele funcțiilor chemate = corpurile din textul migrărilor
  anterioare, politicile deparsate (`ctc_carti`, jurnalul), DETALII din revenire = calculat, aplicarea + dry-run (`supabase/tests/20270204b_…_dryrun.sql`:
  t_drept, t_creare, t_citire, t_reincercare — inclusiv retry după dezactivarea template-ului / retragerea profilului și cheia INVIZIBILĂ după restrângerea
  la alt proiect —, t_in_timpul), regresiile dry-run-urilor vechi (20270130b, 20270131a, 20270201a) pe baza cu 20270204b, preview, manifestul L15 = lista
  revizuită, refuzurile migrării / revenirii (și revenirea cu implicite v2 adăugate după), aplicare → revenire →
  reaplicare, mutanți comportamentali (dry-run) / structurali (postcondiții) / echivalenți comportamental (PRE-ul pe profil și handler-ul: îi prinde doar
  verificarea de structură a textului) / pe gărzile de stare. Concurența (cluster dispensabil):
  `supabase/tests/20270204b_…_concurenta.sh` (migrarea NOWAIT vs o versiune de profil necomisă, migrarea nu blochează `fn_ctc_config_noua`, revenirea
  NOWAIT / ROLLBACK, retry cu aceeași cheie, altă cerere pe cheie, unicitatea pe proiect, accesul retras la retry și la o cheie așteptată).

## 6.6 Implicitele v2 ale profilului Transgaz + unicitatea checklist-ului (migrarea `20270206a_ctc_implicite_v2_checklist_unic`, NEAPLICATĂ; PR-BD, 05.12.2026)

Răspunsurile owner-ului (05.12.2026) la întrebările §6.4: **1 + 2** → `locul_probelor = intercalate`, `cuplari_dupa_proba_finala = da`,
`inchidere_dupa_proba_finala = da`; **3–7** rămân `necunoscut` în implicite (diferă de la un proiect la altul; CTC le alege pe fiecare carte); **8** confirmat
(cărțile existente nu se mută, D15); **9** confirmat (carte fără proiect = fără configurație / reguli la creare; se aplică din „Schelet carte” după legarea
proiectului); **10** varianta A (migrare separată pentru unicitatea checklist-ului). Numărul: `20270206a` (`20270203a` / `20270204a` = Izometrie, `20270204b` = #1284 pe
main, `20270205a` = S4b #1286). Ordinea față de 20270205a rămâne la coordonator: ambele cer lista EXACTĂ a funcțiilor `fn_ctc_` (a doua aplicată trebuie să le
cunoască pe ale primei).

### 6.6.1 Ce intră în BD

* **`ctc_config_implicite` versionat**: coloana `versiune integer NOT NULL` (CHECK ≥ 1, FĂRĂ default după adăugare: versiunile se scriu explicit), PK →
  `(profil_versiune_id, versiune)`. Rândul v1 (seed-ul 20270204b) rămâne NEATINS (primește `versiune = 1` prin DEFAULT la `ADD COLUMN`, apoi DEFAULT-ul e scos; niciun
  UPDATE / DELETE: trigger-ele de refuz rămân cum sunt). Rândul **v2** = v1 cu cele 3 decizii, numerotarea / volumele identice, `sursa` = decizia din 05.12.2026.
  O decizie viitoare „pentru toate cărțile” = rând nou, versiunea următoare, prin migrare (istoricul rămâne).
* **`v_ctc_config_implicite_active`** (vedere, `security_invoker = on`, SELECT doar `authenticated`): implicitele ACTIVE ale fiecărei versiuni de profil = ULTIMA
  versiune (`DISTINCT ON (profil_versiune_id) … ORDER BY versiune DESC`). Singura definiție (L19), folosită de `fn_ctc_carte_creeaza` și de ecran (Carte nouă,
  Schelet carte citesc vederea, nu tabelul).
* **`fn_ctc_carte_creeaza`** (20270204b): corpul VERBATIM în afara a două blocuri marcate `-- >>> 20270206a` / `-- <<< 20270206a`: implicitele se citesc prin vedere;
  motivul configurației devine „implicitele profilului <cod> v<n> **(implicite v<k>)**”, răspunsul primește `implicite_versiune` (NULL fără configurație);
  regulile PVLA (S4a, neversionate) păstrează motivul profilului. Semnătura, drepturile, DEFINER, calea, structura PRE → ÎNCADRARE → RETRY → FINAL → handler:
  neschimbate (proba verifică textual diferența față de 20270204b: exact 4 linii înlocuite, restul marcat).
* **Unicitatea checklist-ului (L16)**: index UNIC parțial `ctc_documente_carte_template_unitate_uq (carte_id, template_pozitie_id, tronson) NULLS NOT DISTINCT
  WHERE template_pozitie_id IS NOT NULL` — o singură poziție din template pe (carte, poziție, unitate); `tronson NULL` = poziția generală (de aceea NULLS NOT
  DISTINCT); pozițiile adăugate de mână (fără `template_pozitie_id`) nu intră. **PREFLIGHT** (L14, sub lock): dublurile EXISTENTE pe această cheie = migrarea refuză
  fail-closed (`DUBLURI_CHECKLIST: N grupuri …`, cu primele 20 de grupuri și id-urile rândurilor); NU se șterg automat — omul decide pe preview-ul §2
  (`supabase/tests/20270206a_…_preview.sql`), apoi se reia.
* **`fn_ctc_checklist_completeaza(carte_id, pozitii jsonb)`** → jsonb — RPC SECURITY DEFINER: primește de la ecran lista `[{template_pozitie_id, tronson, ordine}]`
  (clonarea din template rămâne O definiție, în client: `ctcUtil.clonarePozitii` / `pozitiiLipsa`; serverul nu o dublează), VALIDEAZĂ forma (listă ≤ 5000, exact cele
  3 chei, întregi / text / null, fără dubluri în cerere) și starea (poziția e a template-ului cărții; unitatea e una din `ctc_carti.tronsoane` sau NULL; o poziție
  nerepetabilă nu are unitate; cartea are template), COPIAZĂ conținutul din template (`categorie`, `denumire_document`, `obligatoriu`; `status = lipsa`, sursa /
  bucket-ul din DEFAULT-urile 20260930h) și inserează cu `ON CONFLICT (carte_id, template_pozitie_id, tronson) WHERE template_pozitie_id IS NOT NULL DO NOTHING`
  (PostgREST nu poate ținti indexul parțial). Idempotent prin construcție: retry = 0 inserate; fără cheie de intenție (nu e cantitate / bani / mail, L04; rezultatul
  e determinat de stare). Răspunsul: `carte_id`, `cerute`, `inserate`, `existente_template`, `ids`. **Dreptul** = EXACT regula politicii de INSERT pe
  `ctc_documente_carte` (20260930h: owner sau steagul `can_access_ctc` = `fn_ctc_carte_creare_drept`; `$pre$` verifică pe deparsare că WITH CHECK-ul ei e identic cu cel
  al `ctc_carti_insert`) + accesul la proiectul cărții (`fn_executie_proiect_permis(proiect, false)`; fără proiect = doar conturile nerestrânse). Refuz generic 42501,
  fără oracol (carte inexistentă = carte nepermisă; dreptul înaintea validărilor). **Lock-uri** (L01 / L06): cartea `FOR NO KEY UPDATE` (părintele, întâi — aceeași
  ordine ca `fn_ctc_config_noua`; NO KEY, ca verificarea FK a unei inserări directe concurente — KEY SHARE — să nu aștepte cartea cât RPC-ul așteaptă intrarea ei din
  index: ciclul semnalat de Jakarinos r1) → pozițiile SURSĂ ale template-ului `FOR SHARE`, `ORDER BY id`, înaintea validării și ținute până după copiere (editarea /
  mutarea / ștergerea lor concurentă nu mai intră între validare și INSERT; L03) → INSERT (indexul unic așteaptă o inserare necomisă a aceleiași poziții). După
  INSERT, verificarea L12: fiecare poziție cerută există pe carte, altfel eroare (nu succes parțial). PRE → ÎNCADRARE → FINAL → handler (accesul retras în timpul
  cererii = 42501, nimic scris).
* **Migrarea**: 2 LOCK-uri statice NOWAIT (`ACCESS EXCLUSIVE` pe `ctc_config_implicite` — ALTER TABLE, 1 rând; `SHARE ROW EXCLUSIVE` pe `ctc_documente_carte` —
  CREATE INDEX cere SHARE, preflight-ul sub lock), plafonul standard 5000. Nicio dată existentă modificată. **Revenirea**: scoate RPC-ul, vederea, indexul, rândul v2
  (singura ștergere; trigger-ul de refuz scos și repus identic, DROP / CREATE TRIGGER), coloana (PK înapoi pe `profil_versiune_id`), pune la loc corpul 20270204b al
  `fn_ctc_carte_creeaza` VERBATIM (md5 din DETALII 20270204b); refuză cu alte versiuni de implicite decât v1 + v2, cu structura schimbată, cu definiția vederii
  schimbată (comparată prin deparsarea pe același server cu o vedere temporară cu textul livrat, nu printr-o constantă de pe PG 18) sau cu obiecte străine care
  depind de vedere / RPC / index; NU refuză pentru cărțile create pe implicitele v2 sau pentru checklist-urile completate prin RPC (rămân: sunt date ale cărții).
  Revenirea 20270204b refuză cât 20270206a e aplicată (structura / corpul diferă) — se revine întâi 20270206a.

### 6.6.2 Codurile de eroare pentru ecran (completarea checklist-ului)

| Cod | Când |
|---|---|
| 42501 | fără dreptul de scriere pe checklist (nici owner, nici steag), carte nepermisă / inexistentă pentru un cont restrâns, carte fără proiect la un cont restrâns; fără cont logat; accesul retras în timpul cererii |
| 22023 | forma cererii (nu e listă, chei lipsă / în plus, tipuri greșite, peste 5000, dubluri în cerere), poziția nu e a template-ului cărții, unitatea nu e a cărții, poziție nerepetabilă cu unitate, cartea fără template |
| 23505 | DOAR pe calea veche (inserare directă): aceeași poziție din template pe aceeași unitate (indexul unic rămâne garanția pe orice cale, L07) |
| PGRST202 / 42P01 | migrarea neaplicată → ecranul spune „încă neactiv” și NU scrie nimic (nu cade pe inserarea directă); vederea lipsă = implicitele „indisponibile”, nu „profil fără implicite” |
| 200 fără forma așteptată | răspuns fără `inserate` / `carte_id` numerice → necunoscut: checklist-ul se recitește, nimic afirmat |

### 6.6.3 Ecranul (PR-ecran #1285, după 20270206a)

* `ctcDb.populeazaCarte` / `adaugaUnitate`: rândurile de clonat (calculate în client, ca azi) merg prin `fn_ctc_checklist_completeaza`, nu prin inserarea directă,
  în LOTURI de cel mult 1000 (serverul refuză peste 5000 pe apel; 26 poziții × 200 unități = 5200), fiecare apel idempotent (un eșec la mijloc lasă loturile
  dinainte scrise; reluarea cere doar lipsa). Erorile (L05): PGRST202 = neactiv (nimic scris); SQLSTATE determinist / PGRST3xx = refuz (nimic scris); transport /
  5xx / fără cod sau 200 fără forma contractului = NECUNOSCUT → detaliul recitește checklist-ul. `adaugaUnitate` scrie lista unităților cu CAS (UPDATE doar dacă
  `tronsoane` e exact lista citită + `.select('id')`; 0 rânduri = conflict, recitire) și, dacă RPC-ul pică după UPDATE, spune că unitatea a rămas pe carte fără
  pozițiile ei (detaliul recitește și arată „Completează din template (N)”). Dublurile nu mai pot apărea (lacătul între taburi și raportarea dublurilor la scriere
  dispar; detaliul păstrează o verificare defensivă pe datele citite).
* `CtcCarti.jsx` / `CtcScheletCarte.jsx`: implicitele se citesc din `v_ctc_config_implicite_active` (o linie pe versiune de profil; `versiune` afișabilă); vederea lipsă =
  stare „neactivat” (migrarea 20270206a neaplicată), nu „profil fără implicite”.

### 6.6.4 Probe

* `scripts/pglite/test_ctc_implicite_v2_local.mjs` (baza = lanțul real până la 20270204b): validatorul (5000 / 2000), LOCK-urile statice (setul de zi din text),
  structura ambelor RPC-uri, corpul 20270204b VERBATIM (revenire) / cu doar liniile marcate schimbate (migrare), amprentele (19) = corpurile din textul migrărilor,
  STRUCTURA 20270204b = blocul din revenirea 20270204b, DETALII / STRUCTURA 20270206a generate, POLITICI_DOC_MD5 pe scheletul verbatim, aplicarea + dry-run
  (`supabase/tests/20270206a_…_dryrun.sql`: t_drept — paritatea dreptului cu politica pe 8 conturi, 23505 pe inserarea directă, pozițiile de mână libere —,
  t_implicite — vederea = v2, cartea nouă primește v2, profiluri cu 0 / 1 / 3 versiuni —, t_checklist — 4 rânduri calculate de mână, retry 0, reinserarea unei
  poziții șterse, 14 refuzuri fără urme —, t_in_timpul), regresiile 20270130b / 20270131a / 20270201a, dry-run-ul 20270204b = depășit (pică pe fixtura lui, fără
  urme), preview (25 amprente egal, 0 dubluri), manifestul L15 = lista revizuită, refuzurile (inclusiv DUBLURI_CHECKLIST), aplicare → revenire → reaplicare,
  mutanți (comportamentali / structurali / pe gărzi). Concurența (cluster dispensabil): `supabase/tests/20270206a_…_concurenta.sh` — migrarea NOWAIT sub un rând de
  checklist necomis / sub o citire a implicitelor necomisă, migrarea nu blochează citirea checklist-ului, revenirea NOWAIT, două completări simultane (0 inserate,
  fără dubluri), completarea vs inserarea directă (23505), două inserări directe (ROLLBACK → a doua trece), accesul retras cât completarea așteaptă (42501 generic),
  cartea ținută FOR NO KEY UPDATE nu blochează verificarea FK a unei inserări directe (fără ciclu), FOR SHARE pe pozițiile sursă blochează UPDATE-ul lor cât
  completarea e necomisă, garda L12 pe PG real (un trigger străin înghite un rând → P0001, nimic scris), crearea pe profil = implicitele v2. Garda L12 e probată
  și comportamental în PGlite (originalul refuză atomic; mutantul fără RAISE lasă succes parțial și e prins).
