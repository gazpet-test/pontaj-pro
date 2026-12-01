# CTC S0 — scheletul cărții tehnice: profil, configurație, unități, PCCVI, registru (contractul BD ↔ ecran)

Data: 01.12.2026 · Spec-mamă: `docs/ctc/SPEC_CARTE_TEHNICA_TRONSOANE.md` v1.3 (§1 D2 / D13 / D14 / D15 + S0-1…S0-5, §2, §4 rândul S0, §5 regula
comună, §6, §7) · Stare: **S0a** = PR-BD (migrarea `20270122a_ctc_carte_schelet`, NEAPLICATĂ) + PR-ecran; **S0b** = felie următoare (registrul
comun + sursele extinse), proiectată aici, fără cod încă.

## 0. Împărțirea feliei S0 și ordinea

| Felie | Conținut | Migrare | De ce separat |
|---|---|---|---|
| **S0a** (acest PR) | profilul cărții (versionat, seed Transgaz v1), configurația cărții pe proiect (versionată, valori enumerate), unitățile cărții cu tip, PCCVI structurat + confirmarea listei, view-ul de stare, ecranul minimal | `20270122a_ctc_carte_schelet` | fundația pe care se sprijină tot restul; fără scrieri pe tabelele existente |
| **S0b** (următorul PR-BD) | registrul comun al documentelor emise (serii, numere, versiuni D13, anulări, bife pe rol D14; seriile S0-1 / S0-2), extinderea surselor din `ctc_documente_carte` (`izo-ndt`, probe, documentele generate) | `20270123a` (propus) | atinge un tabel existent (`ctc_documente_carte`: CHECK-urile `sursa` / `fisier_bucket` din 20260930h) și bucket-ul `izo-ndt` (porțile Izometrie, ritual propriu); registrul cere configurația activă din S0a (politica de numerotare pe tip de document) |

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

## 3. S0b — registrul comun al documentelor emise + sursele (proiectare; migrarea `20270123a`, PR separat)

* `ctc_registru_serii` (carte, volum, `cheie_serie` = politica aplicată: `tip × proiect`, `comun × proiect × volum`, `registrul_constructorului`;
  ultimul număr alocat; serii istorice importate ca atare, cu `istorica = true`) și `ctc_registru_documente` (carte, volum, unitate / probă /
  lot opțional, tip de document (aceeași listă ca `numerotare`), serie, număr alocat de server (sau NULL = identitate internă, pentru PVV),
  `versiune` cu motiv (D13: numărul rămâne, versiunea veche `anulata`), `stare` (ciorna / tiparit / semnat / in_carte / anulat), `bife`
  pe rol (D14: `ctc_registru_semnaturi`: rol, employee / extern, data, din `hr_decizii` prin S9a), `sursa_fisier` (scanul)).
* Alocarea numărului: RPC cu `pg_advisory_xact_lock` pe seria (carte, volum, cheie) → `SELECT … FOR UPDATE` pe rândul seriei → număr = ultimul + 1
  (L01, L04: cheie UUID per intenție, retry cu aceeași cheie = același număr); anularea cu motiv nu eliberează numărul.
* Politica tipului vine din `ctc_carte_configuratii.numerotare` (configurația activă la emitere); `necunoscut` = refuz de emitere („configurația
  nu spune cum se numerotează acest tip”). `decizie` rămâne `dezactivat` până la decizia owner-ului (propunerea din §7).
* Importul istoric (§5.10): numărul tipărit ca text, seria istorică confirmată de CTC; coliziunile se judecă pe seria istorică, nu pe politica nouă.
* Sursele `ctc_documente_carte`: `sursa` ∈ upload / arhiva_comenzi / **izo_ndt** (bucket `izo-ndt`, `sud_buletine.id`) / **probe**
  (`executie_probe_presiune`) / **registru** (documentul generat din `ctc_registru_documente`), cu CHECK-ul de coerență extins și o coloană
  `referinta_id` pe tip. Atinge CHECK-urile din 20260930h și bucket-ul `izo-ndt` (porțile Izometrie: ritualul PRE / ștampile / POST).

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
   șablonul aprobat al unui formular, D12) — se face în S0b sau în S4, pe PVLA (`il_029_001`), primul formular generat.
7. Ștergerea unei cărți cu schelet e refuzată (istoricul rămâne); cartea se închide prin `status`.

**Întrebări pentru owner (nu blochează S0a):**
1. Registrul comun să acopere și deciziile de numire (propunerea din §7)? Până la răspuns `decizie` = `dezactivat` în politica de numerotare.
2. Alinierea tabelelor CTC vechi (20260930h) la dreptul de modul (`user_module_access` `ctc`) în locul steagului `can_access_ctc` — migrare
   separată; azi un cont doar cu steagul vede cărțile vechi, dar nu scheletul (și invers, un cont doar cu modulul vede scheletul, dar nu cărțile,
   deci nici lista din ecran).
3. Obligativitatea PVRC-ului unității și a pachetului de lansare validat (§7 pct. 17 / 23): confirmarea CTC schimbă `de_confirmat` → `cerut` /
   `optional` printr-o versiune nouă de profil (migrare).
4. Toleranța de lungime pe proiect (§5.3) și fereastra orară a FD / PV față de sfârșitul fazei (§5.9): setări de configurație în S4 / S7, nu în S0a.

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
* Limite declarate: PGlite = o conexiune, superuser; concurența reală se probează cu scriptul de mai sus pe clusterul dispensabil; RPC-urile iau lock pe
  rândul cărții, deci cererile se serializează pe carte; postcondiția „funcțiile noi cheamă doar auth.uid() și funcții proprii” e un diagnostic textual
  (regex pe apeluri), nu garanția L15 — aceea e amprenta globală a runnerului.
