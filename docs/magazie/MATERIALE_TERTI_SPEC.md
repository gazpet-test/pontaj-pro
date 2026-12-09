# Magazie — materiale primite de la beneficiar / terți (Magazie + Carte tehnică + Financiar)

Data: 09.12.2026 · Stare: **specificație, fără cod și fără migrări** · Pentru: owner + sesiunea coordonatoare (review Jakarinos înainte de cod).

## 0. Scop și decizia owner-ului

Azi ERP-ul ține ca „material de la beneficiar” doar țeava și curbele (registrul Izometriei din `magazie_bucati`). Restul materialelor primite
de la beneficiar sau de la subcontractori, care ajung în cartea tehnică (aparatură, traductoare, manometre, regulatoare, contoare, grupuri
generatoare, tuburi etc.), nu au loc în ERP. Decizia owner-ului (09.12.2026):

1. le văd **magazia de șantier, CTC și financiarul**;
2. intră cu **valoare zero** (sunt bunuri ale altcuiva, nu stoc Gazpet);
3. **ies la final** din stoc și **dispar din evidența activă** (fără ștergere: istoricul rămâne);
4. regula se aplică la **toate proiectele**;
5. întâi specificația (acest document), apoi implementarea, pe PR-uri mici.

Cazul care a pornit discuția: un aviz de însoțire primit la un nod tehnologic al Lotului 1 (12.2026), cu 10 linii: traductoare de presiune și
temperatură, un dispozitiv de blocare la sub- / suprapresiune, manometre DN100, un senzor la ușa gării PIG, tub gofrat (100 m), un contor G6,
două regulatoare de presiune și un grup generator. Avizul nu are prețuri, iar la mai multe linii seria e „T.B.A.” (se află la montaj). Maparea
lui pe modelul de mai jos e în §9.

## 1. Ce există azi (verificat în cod, 09.12.2026)

| Ce | Unde | Ce înseamnă pentru noi |
|---|---|---|
| `magazie_bucati` | creat în afara migrărilor; forma din `scripts/izometrie/e3_gen/proba_pg17/branch_schelet.sql:74-100`, coloanele E2a în `20261102a_izometrie_e2a_registru.sql:193-217` | registru pe bucată (serie, șarjă, lungime). `provenienta` ∈ gazpet / beneficiar (CHECK). **Nu are nicio coloană de valoare.** Rândurile `beneficiar` pe proiectele cu Izometria pornită le scrie doar registrul (`fn_izo_garda_bucati`, `20261102a:733-765`; politicile restrictive `magbuc_izo_client_*`, `:1396-1406`). |
| Porțile Izometriei | `docs/izometrie/PORTI_REGULA.md`, detectorul `scripts/izometrie/porti_regula.mjs` (`RE_IZO`, `:179`) | orice DDL pe `magazie_bucati*` cere ritualul porților. **O coloană nouă pe `magazie_bucati` face poarta E3 roșie** (setul exact `fn_izo_coloane_c()`, `20261103b:512`, și ACL-ul pe coloane, `:1549-1553, 1649-1660`). O funcție DEFINER din afara `fn_izo_*` care citește registrul face poarta E2 roșie (`20261102a:481-590`). |
| `magazie_tipuri_material` | creat în afara migrărilor; id-urile în `src/ReceptieBucatiModal.jsx:39-43` | catalogul tipurilor de bucăți (teava 1 … godevil 14, produs_productie 16). Câmpurile `categorie` (teava / fiting / armatura), `are_serie`, `are_lungime`, `um_implicit`. E cheia străină a registrului (`magazie_bucati.tip_material_id`) și alimentează lista din recepția de bucăți. |
| `ReceptieBucatiModal.jsx` | `:45-50`, `:217-261` | opțiunea „Puse la dispoziție de beneficiar — doar evidență, fără cost” = doar `provenienta = 'beneficiar'`. Un singur fișier (bucket `packing-lists`, coloana `mtc_path`), INSERT direct din client, fără RPC. Pe proiectele protejate de Izometrie inserarea `beneficiar` e refuzată. |
| `stocuri` / `stocuri_miscari` | forma în `supabase/tests/20270110a_achizitii_retur_furnizor_schelet.sql:189-268` | stocul Gazpet pe sediu / proiect, cu `cost_mediu` (medie ponderată din `pret_unitar`). Valoarea stocului din Magazie = Σ cantitate × cost_mediu (`src/Magazie.jsx:147-156`, `:2093-2100`). **Nu are proveniență.** |
| Producție | `src/MagazieProductie.jsx:51-58, 634-641` | ieșiri proiect / vânzare / custodie / retur în `productie_stoc_miscari` (cu `valoare_lei`). Nu se aplică materialelor terților. |
| Recepția documentelor de țeavă | `izo_documente_intrare` (+ `_randuri`, `_scanuri`, bucket `izo-documente`), `20261103b:393-495` | doar șabloanele `aviz_teava` / `lista_ambalare_curbe`, doar pentru registru. Model bun pentru flux (ciornă → confirmat → PV), nu se reutilizează (e în perimetrul porților). |
| Registrul AMC | `logistica_amc` (creat în afara migrărilor; câmpurile din `src/AmcSection.jsx:243-258`), cheia `logistica` | aparatele de măsură **ale Gazpet** (serie, `data_verificare`, `data_expirare`, PDF în `documente-amc`), cu alerte de scadență calculate în ecran. **Nu are proprietar / proveniență / proiect.** |
| Cartea tehnică (checklist) | `20260930h_ctc_carti_tehnice_f1.sql:36-146, 212-223` | `ctc_template_pozitii` → `ctc_documente_carte` (o carte pe proiect, **un fișier pe rând**). Categoria „Certificate materiale + PVRC” are 11 poziții (ordine 410–495: țeavă, PV custodie beneficiar, curbe, izolație, benzi / manșoane, bicomponent, electrozi, fitinguri speciale, robinete, weldolet / flanșe, obturator). Categoria e text liber, editabil din ecran (`src/ctc/CtcTemplate.jsx`). Pozițiile noi din template ajung în cărțile existente doar prin „Completează din template” (`fn_ctc_checklist_completeaza`, `20270206a:514-610`). |
| Sursele unui document de carte | `20270123a_ctc_registru_documente.sql:1000-1092` | `sursa` ∈ upload / arhiva_comenzi / buletin_ndt / probe / registru, cu CHECK de coerență + garda `fn_ctc_doc_sursa_garda`. Exemplul de **referință fără reîncărcare** există deja: `arhiva_comenzi` (`cfd_id`, `src/ctc/ctcDb.js:162-172`). |
| Scheletul cărții (S0a) | `20270122a_ctc_carte_schelet.sql:336-380, 880-914` | pozițiile de profil `p1_pvrc_material` (granularitate „material”) și `p1_certificate_material` (după părinte). Maparea certificatelor pe șarjă = felia **S12** (`SPEC_CARTE_TEHNICA_TRONSOANE.md` D8), PVRC pe unitate = **S8**. |
| Accesul CTC | `fn_ctc_drept` (`20270122a:204-214`), `fn_ctc_carte_citire` (`20270201a:254-258`) | cheia `ctc` / `ctc.%` (viewer citește, editor / admin scrie) + accesul pe proiect `fn_executie_proiect_permis`. Tabelele vechi (F1) merg încă pe steagul `profiles.can_access_ctc`. Migrările CTC cer **lista exactă** a funcțiilor `fn_ctc_%`. |
| Accesul pe proiect | `fn_executie_proiect_permis(p_proiect, p_scriere)` (`20261209a_executie_acces_proiect.sql:748-753`) | contul fără rânduri în `executie_acces_proiect` (și owner-ul) e nerestrâns; contul restrâns vede doar proiectele lui (scrierea cere nivelul `editor` pe proiect). |
| Chei de modul | `src/App.jsx:133-140, 1071-1098, 7594-7605` | `magazie`, `ctc`, `financiar` (+ sub-cheile `x.*`). În pagina Magazie scrierile se decid azi pe steaguri de profil (`can_manage_stoc`, `can_process_achizitii`, `Magazie.jsx:99, 1234`), nu pe cheie. Gestionarul pe depozit există doar în Izometrie (`izo_atribuiri`, rol `gestionar`). |
| Financiar | `src/financiarAcces.js:4-21`, `src/Financiar.jsx:1482` | filele emise / furnizori / consumuri / contab / gbe / garantii; **niciun raport de stoc**. Accesul complet: owner, rolurile superadmin / contabilitate, cheia `financiar` sau un sub-modul altul decât `financiar.garantii`. |
| Recepția lucrării | `contracte_terti.gbe_data_receptie_terminare` / `_finala` (`20261002d_sec_gbe_iban.sql:221-222`) | proiectul (`executie_proiecte`) nu are stare sau dată de recepție, doar `activ`. Data recepției la terminare stă pe contract. |
| Terții | `ofertare_parteneri` (CUI, `tip_relatie` subcontractant / furnizor_servicii / …), `contracte_terti` (subcontracte cu `contract_parinte_id`), `executie_tura_subcontractori.firma_text` | nu există un registru unic de terți; peste tot numele e și text liber. |

## 2. Deciziile de design (recomandările mele, cu motivul)

**D1. Tabele noi, separate (`mat_terti_*`), nu `magazie_bucati`, nu `stocuri`, nu `logistica_amc`.**
* `magazie_bucati`: o proveniență nouă (`CHECK`), coloanele pentru terț / etalonare și orice funcție nouă de citire ar intra în perimetrul
  porților (ritual + poarta E3 roșie la orice coloană nouă + închiderea citirilor E2). Registrul e făcut pentru bucăți de țeavă (serie, șarjă,
  lungime, tronson), iar regulile lui (gardă, scriitori dedicați) nu se potrivesc unui contor G6 sau la 100 m de tub gofrat.
* `stocuri`: e stocul **valoric** Gazpet (cost mediu ponderat, consumuri, transferuri). Owner-ul a cerut ca terții să nu se amestece în stocul
  Gazpet; o coloană de proveniență acolo ar obliga fiecare raport existent să o filtreze (o singură omisiune = valoare greșită).
* `logistica_amc`: e registrul aparatelor Gazpet folosite la lucru (alerte de reverificare, cheia `logistica`). Un manometru montat definitiv
  într-o stație a beneficiarului nu e aparatul nostru de măsură; nu vrem alertele lui de scadență în Logistica după predare. Datele de etalonare
  ale aparaturii terților stau pe documentul lor (buletinul), §3.5. Legarea de registrul AMC rămâne întrebare pentru owner (Q2).
* Prefixul `mat_terti_` / `fn_mat_terti_` nu e prins de `RE_IZO` și nici de regula listei exacte `fn_ctc_%`, deci migrările acestei lucrări nu
  depind de lanțul Izometriei sau al CTC (se verifică cu detectorul la fiecare PR-BD).

**D2. Valoarea zero este o proprietate a modelului, nu o coloană.** Tabelele noi nu au nicio coloană de preț / valoare. Raportul financiar
afișează valoarea 0 explicit. Nimic din `mat_terti_*` nu intră în `stocuri`, în bonurile de consum (`ConsumuriBonuriTab` citește doar
`magazie_bucati`) sau în valoarea stocului din Magazie.

**D3. Documentul se încarcă o dată, pe proiect, și se leagă de recepție / linie / ieșire.** Un certificat sau o declarație de conformitate poate
acoperi mai multe linii sau mai multe livrări: documentul stă o singură dată (unic pe proiect × sha256), iar legăturile spun ce acoperă.

**D4. Cartea tehnică citește prin legătură, nu primește copii.** CTC nu primește rânduri copiate în `ctc_documente_carte`. Secțiunea
„Materiale de la terți” a cărții se construiește din vederea `v_mat_terti_carte` (security_invoker), legată de carte prin `proiect_id`.
Motivele:
* lecția din review-urile anterioare: sincronizarea copiilor între module cu trigger-e și lock-uri a dat 4 runde NO-GO la Polițe (#1043);
  soluția aprobată a fost citirea prin legătură;
* `ctc_documente_carte` are un fișier pe rând, iar o categorie de terți adună N documente;
* o sursă nouă acolo ar cere schimbarea CHECK-ului de coerență, a gărzii și a `fn_ctc_registru_optiuni` (migrare pe lanțul CTC cu lista exactă).

Efect: **toate cărțile, inclusiv cele existente**, văd imediat materialele terților de pe proiectul lor, fără „Completează din template” și
fără backfill. O carte fără proiect nu vede nimic.

**D5. Stocul se ține pe proiect** (magazia de șantier = proiectul; șantierul vine din `executie_proiecte.site_id`), cu un câmp text opțional
„loc de depozitare”. Fără depozite (`logistica_depozite` e în perimetrul porților E4b). Transferul între proiecte rămâne întrebare (Q11).

**D6. Toate scrierile trec prin RPC-uri `SECURITY DEFINER`.** Clienții au doar SELECT, sub RLS. Fiecare RPC primește o cheie de intenție
(UUID) și ține un jurnal de operații (L01, L02, L04).

## 3. Modelul de date (propus; migrările se scriu în PR-urile din §11)

Reguli comune (CLAUDE.md pct. 4):
* toate tabelele au RLS activ și `GRANT SELECT` către `authenticated`, fără INSERT / UPDATE / DELETE pentru clienți;
* `service_role` primește doar ce cere o funcție de server (azi: nimic);
* funcțiile sunt `SECURITY DEFINER SET search_path = public, pg_temp`, cu `REVOKE EXECUTE FROM PUBLIC, anon` și `GRANT EXECUTE TO authenticated`
  doar pentru RPC-urile din UI;
* vederile sunt `WITH (security_invoker = on)`;
* identitatea vine din `auth.uid()`: NULL = refuz, iar coloanele de autor / moment le scrie serverul (L08).

### 3.1 Dreptul — o singură definiție (L19)

`fn_mat_terti_drept(p_proiect bigint, p_actiune text) RETURNS boolean` (STABLE, DEFINER). Răspunde `false` dacă `auth.uid()` e NULL.
Owner-ul are drept la toate acțiunile. Altfel:

| `p_actiune` | Regula |
|---|---|
| `citire` | (cheia `magazie` / `magazie.%` sau `ctc` / `ctc.%`, orice nivel) **și** `fn_executie_proiect_permis(p_proiect, false)`; **sau** `financiar` (mai jos) |
| `scriere` (recepții, documente, ieșiri) | cheia `magazie` / `magazie.%` cu nivel editor / admin **și** `fn_executie_proiect_permis(p_proiect, true)` (Q5) |
| `corectie` (corecturi de cantitate, anularea unei recepții confirmate) | cheia `magazie` admin **și** acces de scriere pe proiect |
| `verificare_ctc` | cheia `ctc` / `ctc.%` editor / admin **și** `fn_executie_proiect_permis(p_proiect, true)`, aceeași regulă ca scrierile CTC din 20270130b |
| `financiar` | rolurile superadmin / contabilitate sau cheia `financiar` / `financiar.%` (fără `financiar.garantii` singură), pe **toate** proiectele (Q6). E aceeași regulă ca `accesFinanciar().complet` din `src/financiarAcces.js`; testul de paritate le compară pe același tabel de conturi. |

Nicio cheie nouă nu e obligatorie. Dacă owner-ul alege o sub-cheie pentru magazionerii de șantier (Q5 B, de ex. `magazie.terti`), regula de
mai sus o acceptă deja (`magazie.%`). Acordarea cheilor o face owner-ul, nu migrarea.

### 3.2 Catalogul categoriilor — `mat_terti_categorii` (scris doar prin migrare)

* `cod` text PK (`^[a-z][a-z0-9_]{1,40}$`), `denumire`, `ordine` int UNIQUE;
* `um_implicit` (CHECK în lista UM de la §3.4);
* `are_serie` bool: linia se ține pe bucată, cu serie;
* `cere_etalonare` bool: cere un buletin metrologic / certificat de etalonare cu dată de expirare;
* `denumire_carte` text: titlul grupului din cartea tehnică;
* `activ` bool.

RLS: SELECT pentru orice utilizator autentificat (`auth.uid() IS NOT NULL`).

Seed propus (lista o confirmă owner-ul, Q1):

| ordine | cod | denumire | are_serie | cere_etalonare | um |
|---|---|---|---|---|---|
| 10 | `aparatura_amc` | Aparate de măsură (manometre, termometre) | da | da | buc |
| 20 | `traductoare` | Traductoare de presiune / temperatură | da | da | buc |
| 30 | `regulatoare_siguranta` | Regulatoare de presiune și dispozitive de siguranță (blocare sub- / suprapresiune) | da | nu | buc |
| 40 | `contoare` | Contoare de gaz | da | da | buc |
| 50 | `senzori_automatizari` | Senzori, automatizări, SCADA | da | nu | buc |
| 60 | `echipamente_electrice` | Echipamente electrice și grupuri generatoare | da | nu | buc |
| 70 | `armaturi_fitinguri` | Robinete, armături, fitinguri, flanșe (de la terți) | nu | nu | buc |
| 80 | `tuburi_cabluri` | Tuburi, cabluri, materiale la metru | nu | nu | m |
| 90 | `echipament_general` | Echipament / aparatură — general | da | nu | buc |
| 99 | `altele` | Alte materiale | nu | nu | buc |

### 3.3 Recepția — `mat_terti_receptii`

* `id` bigint identity;
* `proiect_id` bigint NOT NULL → `executie_proiecte`, fără CASCADE: un proiect cu recepții nu se mai poate șterge (aceeași formă ca 20270108a;
  detectorul porților confirmă la PR că FK-ul nu e atingere);
* `provenienta` CHECK ∈ (`beneficiar`, `subcontractor`, `tert`);
* `tert_denumire` text NOT NULL, cu `trim()` nevid și ≤ 200 caractere;
* `tert_cui` text NULL, cu CHECK de formă `^(RO)?[0-9]{2,10}$` după normalizare (Q7);
* `document_tip` CHECK ∈ (`aviz`, `pv_predare_primire`, `alt_document`); la `alt_document`, `document_descriere` NOT NULL;
* `document_nr` text NOT NULL;
* `document_data` date NOT NULL și `data_receptie` date NOT NULL, ambele ≤ ziua curentă în Europe/Bucharest (L17);
* `loc_depozitare` text NULL, `observatii` text NULL;
* `stare` CHECK ∈ (`ciorna`, `confirmata`, `anulata`), cu tranzițiile din §4.1;
* `versiune` int: crește la fiecare scriere (trigger), iar RPC-urile o folosesc pentru CAS (L01);
* `creat_de` / `creat_la`, `confirmat_de` / `confirmat_la`, `anulat_de` / `anulat_la` / `anulat_motiv`, scrise de server; CHECK de coerență pe
  stare (de ex. `anulata` ⇔ motiv + autor + moment).

**Unicitate (L16)**: index unic parțial pe `(proiect_id, provenienta, tert_cheie, document_tip, document_nr_cheie, document_data)
WHERE stare <> 'anulata'`. `tert_cheie` și `document_nr_cheie` sunt coloane generate din `fn_mat_terti_cheie(text)` (IMMUTABLE: litere mici,
fără diacritice, spațiile comprimate, caracterele fără lățime eliminate). Aceeași funcție o folosește validarea din RPC, iar ecranul primește
rezultatul ei, nu o copie JS. Același aviz nu se poate recepționa de două ori pe proiect.

### 3.4 Liniile / pozițiile de stoc — `mat_terti_pozitii`

O linie a documentului de recepție. Pentru o categorie `are_serie`, o linie = o bucată (cantitate 1 buc), deci un aviz cu „3 buc traductoare”
dă 3 rânduri.

* `id`, `receptie_id` → `mat_terti_receptii`;
* `proiect_id`, copiat de server din recepție și verificat egal (trigger BEFORE), ca să fie folosit direct de politici;
* `nr_crt_document` int NULL: numărul liniei pe aviz;
* `categorie_cod` → `mat_terti_categorii`, doar categorii active la inserare;
* `denumire` text NOT NULL, `cod_produs` text NULL (simbolul de pe aviz), `producator`, `model` text NULL;
* `serie` text NULL. Poate lipsi la recepție („T.B.A.”) și se completează ulterior, o singură dată, prin RPC. Corectarea unei serii completate
  cere motiv și rămâne în jurnal;
* `um` CHECK ∈ (`buc`, `m`, `kg`, `set`, `l`, `mp`);
* `cantitate_primita` numeric(14,3) > 0;
* `cantitate_ramasa` numeric(14,3), cu CHECK `0 ≤ cantitate_ramasa ≤ cantitate_primita`;
* CHECK pentru serie: `serie IS NULL OR (cantitate_primita = 1 AND um = 'buc')`. Regula „categoria cu serie ⇒ 1 buc pe rând” o verifică
  trigger-ul, pentru că depinde de catalog;
* `anulata` bool, pusă de anularea recepției;
* `versiune` int (CAS), `creat_de` / `creat_la`.

**Unicitate (L16)**: index unic parțial pe `(proiect_id, categorie_cod, serie_cheie) WHERE serie IS NOT NULL AND cantitate_ramasa > 0 AND
NOT anulata`. Același aparat nu poate fi de două ori în stocul activ al unui proiect. După retur sau predare poate reintra printr-o recepție nouă.

Rezultatul de pe linie are o singură sursă: `cantitate_ramasa` se scrie **doar** de RPC-urile de mișcare, în aceeași tranzacție cu mișcarea.
Invariantul `cantitate_primita − Σ ieșiri + Σ corecturi = cantitate_ramasa` e verificat de test pe fiecare linie, după fiecare scenariu.

### 3.5 Documentele — `mat_terti_documente` + `mat_terti_doc_legaturi` + bucket `materiale-terti`

**`mat_terti_documente`**:
* `id`, `proiect_id`;
* `tip` CHECK ∈ (`aviz`, `pv_predare_primire`, `certificat_calitate`, `declaratie_conformitate`, `certificat_inspectie_31`,
  `buletin_metrologic`, `certificat_etalonare`, `fisa_tehnica`, `pv_predare_beneficiar`, `aviz_retur`, `alt_document`);
* `nr_document`, `data_document` date NULL. Pentru buletin / certificat de etalonare, `data_document` = data etalonării;
* `data_expirare` date NULL: scadența etalonării. NULL la un tip de etalonare = „necunoscut”, nu „valabil” (decizia S0-3 din spec-ul CTC);
* `fisier_path` text NOT NULL, calculat de server: `<proiect_id>/<sha256>.pdf`;
* `sha256` CHECK `^[0-9a-f]{64}$`, `bytes`, `etag`. Mărimea și eTag-ul se citesc de server din `storage.objects`, nu din browser;
* `stare` ∈ (`activ`, `retras`), cu `retras_motiv` / `_de` / `_la`;
* `incarcat_de` (proprietarul obiectului din Storage), `atasat_de` / `atasat_la`, puse de server.

Unicitate: index unic parțial pe `(proiect_id, sha256) WHERE stare = 'activ'`. Același fișier se încarcă o singură dată pe proiect, iar a
doua încercare primește documentul existent (idempotent).

**`mat_terti_doc_legaturi`**:
* `document_id`, `receptie_id` NULL, `pozitie_id` NULL, `miscare_id` NULL;
* CHECK `num_nonnulls(receptie_id, pozitie_id, miscare_id) = 1`;
* unic pe pereche;
* același proiect pe ambele capete, verificat în RPC sub lock (L09).

**Ce acoperă un document legat**: un document legat de o recepție acoperă toate liniile recepției (avizul, o declarație de conformitate
comună). Unul legat de o linie acoperă doar acea linie (buletinul unui manometru, certificatul unui regulator).

**Bucket-ul `materiale-terti`**:
* privat, doar PDF, maximum 20 MB. Pozele se transformă în PDF în client, cu `imageToPdf`, ca peste tot în ERP (Q12);
* politicile pe `storage.objects`:
  * INSERT: `bucket_id = 'materiale-terti'`, prima componentă a căii e un număr (validată cu regex înainte de cast) și
    `fn_mat_terti_drept(<proiect>, 'scriere')`;
  * SELECT: `fn_mat_terti_drept(<proiect>, 'citire')` sau `'financiar'`;
  * fără UPDATE / DELETE: conținutul nu se poate înlocui, deci sha256 din cale rămâne legat de primul fișier.
* **Politicile vechi pe `storage.objects` (OR între politicile permisive)**: o politică existentă care nu filtrează pe `bucket_id` (de ex.
  „orice autentificat citește”) ar deschide și bucket-ul nou, iar politicile noi nu o pot restrânge. Migrarea are un preflight care listează
  politicile permisive de pe `storage.objects` pentru `authenticated` / `anon` / `public` și refuză dacă vreuna nu exclude bucket-ul nou, adică
  nu are în expresie o condiție de egalitate pe `bucket_id` cu alt bucket. Lista se verifică întâi pe producție (§14 pct. 6). Dacă o astfel de
  politică există, rescrierea ei e o felie separată, cu „da”-ul owner-ului, nu o ocolim.
* Inserarea rândului în `storage.buckets` e atingere **„posibilă”** pentru porțile Izometriei. Politicile altor module pe `storage.objects` nu
  intră în ștampile (`porti_regula.mjs:299-313`). Migrarea poartă deci declarația `-- IZO_PORTI: neatins — bucket nou al Magaziei, fără obiecte
  izo` și se verifică la PR cu detectorul.
* Limită declarată: sha256 îl calculează clientul. Serverul verifică forma, calea și mărimea, dar nu conținutul. Integritatea se sprijină pe
  politica „doar INSERT”. Verificarea pe server (o funcție edge care recalculează sha256) e o felie ulterioară, dacă owner-ul o vrea.
* Fișierele încărcate dar neatașate (pagina închisă între încărcare și RPC) rămân în bucket ca orfani. Nu se șterg automat: ștergerea cere
  dovadă că nu sunt legate, deci curățenia e o unealtă separată, nu parte din flux.

### 3.6 Mișcările — `mat_terti_miscari` (doar adăugare)

* `id`, `operatie_cheie` uuid → `mat_terti_operatii`, `pozitie_id`, `proiect_id`;
* `tip` CHECK ∈ (`intrare`, `iesire_montat`, `iesire_predat`, `iesire_retur`, `corectie_plus`, `corectie_minus`, `storno`);
* `cantitate` numeric(14,3) > 0;
* `data_miscare` date ≤ azi (Europe/Bucharest);
* `destinatar` text NULL: beneficiarul la predare, terțul la retur;
* `motiv` text, obligatoriu la corecții și storno (CHECK);
* `autor` / `creat_la`, puse de server;
* trigger-e care refuză UPDATE / DELETE / TRUNCATE. O greșeală se repară cu `storno` sau corecție, nu cu ștergere.

### 3.7 Jurnalul operațiilor — `mat_terti_operatii` (idempotență, L04 / L05)

* `cheie` uuid PK, `tip_operatie`, `autor`;
* `hash_cerere` = sha256 pe payload-ul canonic (jsonb cu cheile sortate);
* `rezultat` jsonb, `creat_la`.

RLS: fiecare cont își citește doar rândurile proprii (`autor = auth.uid()`), ca ecranul să poată reconcilia o operație „necunoscută” după
cheie. Aceeași cheie cu același autor și același hash întoarce rezultatul salvat. Cu alt hash sau alt autor dă eroarea `cheie_refolosita`. Ecranul
generează cheia înaintea primului `await`, o păstrează la reîncercări, iar la timeout / 5xx reîncearcă cu **aceeași** cheie (L05).

### 3.8 Verificarea CTC — `mat_terti_verificari_ctc` (doar adăugare)

* `document_id` sau `pozitie_id` (exact unul);
* `rezultat` ∈ (`conform`, `neconform`), `observatii`;
* `verificat_de` / `verificat_la`, puse de server.

Contează ultima verificare. Se scrie doar prin `fn_mat_terti_ctc_verifica` cu dreptul `verificare_ctc`. Prefixul `fn_mat_terti_` ține
funcția în afara listei exacte `fn_ctc_%`.

### 3.9 Ce lipsește — `fn_mat_terti_lipsuri(p_pozitie bigint) RETURNS text[]` (o singură definiție, L19)

Funcția STABLE întoarce codurile, iar vederile și ecranele le afișează fără să le recalculeze:

| Cod | Când apare |
|---|---|
| `fara_document_receptie` | recepția liniei nu are un document activ de tip aviz / PV predare-primire / alt document |
| `fara_certificat` | nici linia, nici recepția ei nu au un `certificat_calitate` / `declaratie_conformitate` / `certificat_inspectie_31` activ |
| `serie_lipsa` | categoria are serie, iar linia nu are |
| `fara_etalonare` | categoria cere etalonare, iar linia nu are `buletin_metrologic` / `certificat_etalonare` activ |
| `scadenta_necunoscuta` | buletinul liniei nu are `data_expirare` |
| `etalonare_expirata` | cea mai apropiată `data_expirare` < ziua curentă în Europe/Bucharest |
| `neverificat_ctc` | ultima verificare CTC lipsește sau e `neconform` |

O eroare de citire nu e „nimic lipsă” (L18): ecranul afișează eroarea, nu lista goală.

### 3.10 Vederile (security_invoker, deci sub RLS-ul apelantului)

* `v_mat_terti_stoc`: o linie pe poziție, cu recepția, categoria, cantitățile, `lipsuri` și starea derivată:
  * `ciorna`: recepția e încă ciornă (rămasa = 0, linia nu e în stoc; se pune egală cu primita abia la confirmare);
  * `in_stoc`: rămasa = primita;
  * `partial`: 0 < rămasa < primita;
  * `inchis`: rămasa = 0;
  * `anulat`: linia e anulată.

  Starea derivată e definită într-o funcție, pentru că o vedere nu ar putea fi refolosită de RPC-uri.
* `v_mat_terti_carte`: liniile active și închise ale proiectului, grupate pe categorie, cu documentele lor și lipsurile. O citește cartea
  tehnică (§5).
* `v_mat_terti_sold_proiect`: pe proiect, numărul pozițiilor cu `cantitate_ramasa > 0` și numărul celor cu lipsuri. Data recepției la
  terminare (`contracte_terti.gbe_data_receptie_terminare`, prin `executie_proiecte.contract_id`) **nu** intră în vedere: ecranul o citește
  separat, cu drepturile apelantului. Dacă nu o poate citi sau citirea pică, afișează „data recepției: necunoscută”, nu „fără recepție” (L18).

### 3.11 RPC-urile (toate cu `p_cheie uuid` și jurnal, §3.7)

| RPC | Drept | Ce face |
|---|---|---|
| `fn_mat_terti_receptie_salveaza(p_cheie, p_receptie, p_versiune, p_antet jsonb, p_linii jsonb)` | scriere | creează sau înlocuiește o **ciornă**: antetul și toate liniile într-un singur apel (L02), cu CAS pe `versiune` (L01). Cheile payload-ului sunt exacte; un câmp necunoscut sau peste limită = refuz, nu tăiere. |
| `fn_mat_terti_receptie_confirma(p_cheie, p_receptie, p_versiune)` | scriere | ciornă → confirmată. Cere un document de recepție legat (§3.9 primul cod). Scrie mișcarea `intrare` pe fiecare linie și pune `cantitate_ramasa = cantitate_primita`. |
| `fn_mat_terti_receptie_anuleaza(p_cheie, p_receptie, p_versiune, p_motiv)` | scriere pentru ciornă, `corectie` pentru confirmată | o ciornă se anulează simplu. O recepție confirmată se anulează doar dacă **nicio** linie n-are altă mișcare decât `intrare` (nicio ieșire, nicio corecție): se scrie `storno`, rămasa devine 0 și `anulata` devine true. |
| `fn_mat_terti_pozitie_completeaza(p_cheie, p_pozitie, p_versiune, p_campuri jsonb)` | scriere | completează seria / producătorul / modelul. Seria se pune o singură dată; o corectură cere motiv și dreptul `corectie`. |
| `fn_mat_terti_document_ataseaza(p_cheie, p_proiect, p_sha256, p_meta jsonb)` | scriere | calea o calculează serverul (`<proiect>/<sha256>.pdf`); obiectul trebuie să existe în `storage.objects`, cu mimetype PDF și mărime între 1 KB și 20 MB. Același sha256 activ pe proiect întoarce documentul existent. Calea fiind sha-ul, a doua încărcare a aceluiași fișier primește 409 de la Storage, deci obiectul poate fi al altui coleg: `incarcat_de` = `owner_id` al obiectului, `atasat_de` = apelantul (ambele puse de server). Un document retras și reatașat = rând nou pe același obiect. |
| `fn_mat_terti_document_leaga(p_cheie, p_document, p_tinta_tip, p_tinta_id)` / `_dezleaga` | scriere | leagă un document de o recepție, de o linie sau de o ieșire din același proiect. Dezlegarea refuză documentul obligatoriu al unei recepții confirmate sau al unei ieșiri. |
| `fn_mat_terti_document_retrage(p_cheie, p_document, p_motiv)` | scriere | stare = `retras`, cu aceleași refuzuri ca la dezlegare. |
| `fn_mat_terti_iesire(p_cheie, p_proiect, p_tip, p_data, p_linii jsonb, p_document, p_destinatar, p_motiv)` | scriere | ieșiri pe mai multe linii, toate din același proiect, într-o tranzacție. Cantitatea ≤ rămasa; la o linie cu serie, doar întreaga bucată. `iesire_predat` cere un document `pv_predare_beneficiar`, `iesire_retur` cere un `aviz_retur`, iar `iesire_montat` urmează Q3. |
| `fn_mat_terti_corectie(p_cheie, p_pozitie, p_versiune, p_delta, p_motiv)` | corectie | corecție plus sau minus, cu motiv, doar pe linii fără serie dintr-o recepție confirmată; rămasa rămâne în intervalul [0, primita]. O bucată cu serie nu se „corectează”: iese (predat / retur) sau i se anulează recepția. |
| `fn_mat_terti_ctc_verifica(p_cheie, p_tinta_tip, p_tinta_id, p_rezultat, p_observatii)` | verificare_ctc | adaugă o verificare. |

**Ordinea lock-urilor (L06), aceeași pe toate căile și scrisă în comentariul fiecărui RPC**:
1. `pg_advisory_xact_lock` pe cheia operației;
2. recepția `FOR UPDATE`;
3. documentele implicate `FOR UPDATE`, ORDER BY id;
4. pozițiile `FOR UPDATE`, ORDER BY id;
5. inserările în mișcări / legături / jurnal.

Legarea, dezlegarea și retragerea unui document blochează **întâi ținta** (recepția; la o linie, recepția ei; la o ieșire, recepțiile liniilor
ei, ORDER BY id), apoi documentul. Astfel confirmarea unei recepții și dezlegarea avizului ei nu se pot intercala. FK-urile spre
`executie_proiecte` iau un lock `FOR KEY SHARE` implicit pe proiect. Nicio cale nu blochează proiectul în alt mod.

Plafoane pe apel (refuz, nu tăiere): cel mult 500 de linii într-o recepție și 500 de linii într-o ieșire. O livrare mai mare = mai multe
recepții.

Erorile au coduri stabile, pe care ecranul le traduce în mesaje: `drept` (42501, mesaj generic), `conflict_versiune`, `cheie_refolosita`,
`cantitate_insuficienta`, `document_lipsa`, `document_alt_proiect`, `receptie_cu_iesiri`, `serie_duplicat`.

## 4. Fluxurile

### 4.1 Recepția (magazia de șantier)

1. Pe fila „Materiale terți” din Magazie, utilizatorul alege proiectul (doar cele pe care are drept de scriere) → „Recepție nouă”.
2. Completează antetul: proveniența, terțul, documentul (tip, număr, dată), data recepției, locul. Apoi liniile: categoria, denumirea, codul,
   cantitatea, UM și seria, dacă o știe. La o categorie cu serie și cantitatea N, ecranul propune N rânduri.
3. Salvează ciorna. Încarcă avizul (obligatoriu) și, dacă le are, certificatele / declarațiile / buletinele: la nivelul recepției sau pe linie.
4. „Confirmă recepția”: stocul apare pe proiect. Ce lipsește (certificat, buletin, serie) rămâne pe listă (§3.9). Recepția nu blochează din
   cauza lipsurilor: le închide CTC-ul până la predarea cărții.

Stările: `ciorna → confirmata`, `ciorna → anulata`, `confirmata → anulata` (doar fără ieșiri). Nicio altă tranziție, nicio ștergere.

### 4.2 Ieșirile la final (valoare zero)

* **Montat în lucrare** (`iesire_montat`): aparatul e încorporat. Cu sau fără PV separat, după Q3.
* **Predat beneficiarului** (`iesire_predat`): cu PV de predare-primire încărcat și legat de ieșire.
* **Returnat** (`iesire_retur`): cu aviz de retur către terț (avizul îl emite cine îl emite azi; ERP-ul doar îl atașează, fără serie Gazpet nouă).

Ieșirea se face pe mai multe linii deodată (un PV acoperă tot ce s-a predat). Rămasa scade; la 0 linia devine „închisă” și dispare din lista
implicită (filtrul „și închise” o arată, cu tot istoricul).

### 4.3 Recepția lucrării: soldul trebuie să fie zero

* `v_mat_terti_sold_proiect` dă, pe fiecare proiect, câte poziții mai au rest.
* Avertismentul apare în trei locuri: în fila Magazie (pe proiect), în cartea tehnică (antetul secțiunii „Materiale de la terți”) și în
  raportul financiar. Când contractul are data recepției la terminare și soldul ≠ 0, rândul e marcat roșu.
* Ce lipsește la predare / retur se vede pe poziții: categoria, terțul, documentul de intrare, cantitatea rămasă.
* Avertisment sau blocare la marcarea cărții „predată”: Q4. Blocarea ar atinge `ctc_carti` (politicile vechi F1), deci ar fi o felie separată.

## 5. Cartea tehnică (CTC)

* **Unde**: în `CtcCarteDetaliu`, imediat după categoria „Certificate materiale + PVRC”, o secțiune **„Materiale de la terți”** (doar citire),
  construită din `v_mat_terti_carte`. Câte un grup pe categorie (titlul = `mat_terti_categorii.denumire_carte`), și doar categoriile cu
  recepții pe proiect. Fiecare grup arată liniile, documentele (deschidere prin URL semnat), lipsurile (§3.9) și butoanele „Conform” /
  „Neconform” pentru cei cu dreptul `verificare_ctc`.
* **Fără încărcare dublă**: CTC nu încarcă și nu copiază fișiere. Un document lipsă se încarcă din Magazie, de oricine are drept de scriere
  (inclusiv un responsabil CTC cu cheia `magazie`), sau i se cere magaziei.
* **Borderou și ZIP** (`src/ctc/ctcExport.js`): grupurile intră după poziția 495 (obturator), în ordinea `mat_terti_categorii.ordine`. Pe
  fiecare grup: avizul / avizele, apoi certificatele, apoi buletinele, în ordinea liniilor. Fișierele din ZIP se iau prin URL semnat. Un
  document neverificat apare în borderou marcat „neverificat”. Ce intră în carte doar „conform” rămâne de decis de CTC; implicit intră tot ce e
  activ.
* **Cărțile existente**: văd automat secțiunea (citire prin `proiect_id`), fără migrare de date și fără „Completează din template”.
* **Toate proiectele**: regula nu depinde de profilul cărții. Template-urile și profilurile nu se schimbă în această lucrare.
* **Legătura cu feliile CTC viitoare**: S8 (PVRC pe unitate, pe categorii de material) și S12 (certificatele pe șarjă) pot citi aceleași
  vederi pentru materialele terților; nu e nevoie de o a doua evidență. PVRC-ul „pe material” (`p1_pvrc_material`) poate primi categoriile de
  aici ca listă de materiale când generatorul lui se scrie.
* **Drept**: secțiunea apare celor cu `fn_ctc_carte_citire(carte)`, iar rândurile vin sub RLS-ul `mat_terti_*` (`citire` include cheia `ctc`).
  Un cont care vede cartea doar prin steagul vechi `can_access_ctc`, fără cheia `ctc`, nu vede secțiunea. E aceeași limită ca la scheletul S0a,
  deja deschisă la owner (`docs/ctc/S0_SCHELET_CARTE.md`, §5).

## 6. Vizibilitatea pe rol

| Cine | Unde | Ce vede / face | Cheia (existentă) |
|---|---|---|---|
| Magazia de șantier | Magazie → fila nouă „Materiale terți” | stocul pe proiectele lui, recepții, documente, ieșiri | `magazie` (editor / admin pentru scriere; viewer doar citire) + accesul pe proiect din Execuție |
| CTC | Cartea tehnică → secțiunea „Materiale de la terți” (și, la citire, fila din Magazie dacă are și `magazie`) | documentele, ce lipsește, verificarea conform / neconform | `ctc` + accesul pe proiect |
| Financiar | Financiar → fila nouă „Materiale de la terți” | raportul pe proiect / terț / categorie, cantități, **valoare 0**, soldul la recepție; doar citire | `financiar` (sau rolurile superadmin / contabilitate) |
| Owner | peste tot | tot | `is_owner` |

Fila nouă din Financiar intră în `TABURI_TOATE` (`src/financiarAcces.js`), deci nu o văd conturile doar `financiar.garantii`.

## 7. Raportul financiar „Materiale de la terți”

* Filtre: proiect, terț, categorie, stare (în stoc / parțial / închis), perioadă de recepție.
* Coloanele: proiect, terț (proveniență), document de intrare (tip, număr, dată), categorie, denumire, serie, UM, primit, ieșit (montat /
  predat / returnat), rămas, **valoare 0,00 lei**, lipsuri.
* Totaluri **doar pe cantități și UM** (fără sumă în lei). Titlul spune explicit: „Bunuri ale terților — nu fac parte din stocul Gazpet”.
* Export XLSX (`xlsx-js-style`, deja în proiect). Citirea paginează keyset pe `(proiect_id, id)` până la pagina goală, nu cu `.limit()`
  (plafonul PostgREST de 1000, L23).
* Țeava / curbele de la beneficiar din registrul Izometriei **nu** intră aici: conturile financiare nu le văd (politica `magbuc_izo_client_sel`
  cere atribuire în Izometrie), iar o citire DEFINER ar înroși poarta E2. Includerea lor = Q9.

## 8. Datele existente

* **Țeava și curbele de la beneficiar** (registrul Izometriei, ~4.300 de bucăți) rămân unde sunt; nu se mută nimic.
* **Alte bucăți „beneficiar” din `magazie_bucati`** (rânduri în afara registrului, `tip_cod IS NULL`, primite prin `ReceptieBucatiModal` pe
  proiecte fără Izometrie): numărul nu se cunoaște. Interogarea de previzualizare, doar citire, pentru chat:
  ```sql
  SELECT b.proiect_id, b.tip_material_id, t.nume, count(*) AS bucati, sum(b.cantitate) AS cantitate, b.um,
         count(*) FILTER (WHERE b.stare IN ('montata','consumata','retur')) AS iesite
    FROM public.magazie_bucati b JOIN public.magazie_tipuri_material t ON t.id = b.tip_material_id
   WHERE b.provenienta = 'beneficiar' AND b.tip_cod IS NULL
   GROUP BY 1,2,3,6 ORDER BY 1,2;
  ```
  Implicit (Q8 A) rămân ca istoric. Importul lor în `mat_terti_*` (Q8 B) ar fi un PR separat, cu previzualizare → „da” → aplicare.
* **`ReceptieBucatiModal`**: opțiunea „Puse la dispoziție de beneficiar” rămâne pentru țeavă / curbe. Pentru celelalte tipuri, ecranul afișează
  o trimitere spre fila „Materiale terți” (doar un mesaj, fără blocare; PR 2).
* Fără migrare de date în CTC (§5).

## 9. Exemplul avizului (12.2026, nod tehnologic, Lot 1)

| Linia de pe aviz | Categorie | Rânduri în `mat_terti_pozitii` | Ce va lipsi după recepție |
|---|---|---|---|
| Traductor de presiune, 3 buc | `traductoare` | 3 (câte 1 buc, serie „T.B.A.” → NULL) | serie, certificat, buletin + scadență |
| Dispozitiv de blocare sub- / suprapresiune, 1 buc | `regulatoare_siguranta` | 1 | serie (dacă nu e pe plăcuță), certificat |
| Traductor de temperatură, 1 buc | `traductoare` | 1 | serie, certificat, buletin + scadență |
| Manometru DN100, 5 buc | `aparatura_amc` | 5 | serie, certificat, buletin + scadență |
| Senzor ușă gară PIG, 1 buc | `senzori_automatizari` | 1 | certificat |
| Tub gofrat, 100 m | `tuburi_cabluri` | 1 (100 m, fără serie) | certificat / declarație |
| Contor G6, 1 buc | `contoare` | 1 | serie, certificat, buletin metrologic + scadență |
| Regulator de presiune (2 tipuri), 1 + 1 buc | `regulatoare_siguranta` | 2 | serie, certificat |
| Grup generator, 1 buc | `echipamente_electrice` | 1 (seria din aviz) | certificat / declarație |

Total: 16 rânduri, plus avizul legat de recepție. Ce ar vedea CTC în cartea proiectului: 7 grupuri (AMC, traductoare, regulatoare și
siguranță, contoare, senzori, echipamente electrice, tuburi), cu lipsurile pe fiecare linie.

**Observație pentru owner (Q10):** avizul are **Gazpet ca client**, deci nu e clar dacă e material al beneficiarului / subcontractorului
(intră aici, valoare 0) sau o achiziție Gazpet (intră prin Achiziții, cu cost). Regula propusă: **dacă Gazpet primește factura, e achiziție, nu
terț.**

## 10. Riscuri și limite

| Risc | Măsura |
|---|---|
| Aceeași aparatură recepționată de două ori (două avize sau același aviz de două ori) | index unic pe document (§3.3) + pe serie în stocul activ (§3.4); seria „T.B.A.” rămâne NULL și nu e prinsă până la completare: lista „serie lipsă” o arată. |
| Materialul cumpărat de Gazpet trecut din greșeală la terți (valoare pierdută din costul lucrării) | regula din Q10 în ecran (întrebare explicită la recepție: „cine plătește?”) + raportul financiar le arată separat, ca să poată fi văzute de contabilitate. |
| Magazionerul de șantier nu are cheia `magazie` (azi Magazie merge pe steaguri) | Q5; până la acordare, fila e vizibilă doar celor cu cheia. Acordarea e a owner-ului. |
| Etalonare expirată la predare | `etalonare_expirata` / `scadenta_necunoscuta` în lipsuri; avertisment în carte și în raport. |
| Fișiere orfane în bucket (încărcate, neatașate) | fără ștergere automată; doar unealtă cu dovadă (§3.5). |
| sha256 declarat de client | forma, calea și mărimea verificate pe server, bucket doar INSERT; verificarea conținutului = felie opțională. |
| Atingerea porților Izometriei | numele `mat_terti_*`, fără FK spre `logistica_depozite` / `executie_tronsoane`, fără citiri ale registrului; detectorul rulează pe fiecare PR-BD (CI `izometrie-porti-regula`). |
| Conturile CTC doar pe steagul vechi | aceeași limită ca S0a (§5), declarată. |
| Volum | zeci–sute de linii pe proiect; vederile sunt simple, cu indexuri pe `(proiect_id, id)` și `(receptie_id)`; listele paginează keyset (L23). |

## 11. Împărțirea în PR-uri (ordinea de livrare)

| # | PR | Conținut | Depinde de | Între timp (ce merge până la PR-ul următor) | Efort (zile de lucru, cu 2–3 runde de review) |
|---|---|---|---|---|---|
| 0 | **acesta** | specificația | — | nimic nou | — |
| 1 | PR-BD 1 „recepție + documente” (o migrare + revenire) | toate tabelele din §3 (catalogul cu seed, recepții, poziții, mișcări, operații, documente, legături, verificări CTC); `fn_mat_terti_drept`, `_cheie`, `_lipsuri`, starea derivată; bucket + politici storage (cu preflight-ul din §3.5); RPC-urile de recepție, documente, completare, corecție și verificare CTC; vederile `v_mat_terti_stoc`, `_carte`, `_sold_proiect`. CHECK-ul `tip` din mișcări are deja tipurile de ieșire, dar nicio funcție nu le scrie încă. Teste PGlite (NOSUPERUSER, conturi non-owner, mutanți, revenire) + script de concurență pentru clonă | Q1, Q5, Q6, Q7, Q12; răspunsurile din §14 | niciun ecran nu folosește tabelele; ce e vechi merge neschimbat | 4–5 |
| 2 | PR-ecran 1 Magazie | fila „Materiale terți”: lista stocului pe proiect (lipsuri, filtre, închise), recepția (antet + linii, ciornă, confirmare), încărcarea și legarea documentelor, completarea seriilor, fișa liniei; mesajul din `ReceptieBucatiModal` | PR 1 aplicat | recepțiile intră și stau în stoc; ieșirile nu există încă (doar anularea unei recepții fără mișcări și corecțiile) | 2–3 |
| 3 | PR-BD 2 + ecran 2 „ieșiri” | `fn_mat_terti_iesire` (montat / predat / retur, documentele obligatorii pe tip) — funcție nouă, nu rescrie nimic din PR 1; ecranul de ieșire pe mai multe linii | PR 2; Q3 | — | 2–3 |
| 4 | PR-ecran 3 CTC | secțiunea „Materiale de la terți” în `CtcCarteDetaliu`, verificare conform / neconform, borderou + ZIP | PR 1 aplicat (poate merge în paralel cu 2–3) | — | 2 |
| 5 | PR-ecran 4 Financiar | fila „Materiale de la terți”, export XLSX, soldul la recepție (roșu când contractul are data recepției și soldul ≠ 0) | PR 1 aplicat; Q4, Q6 | — | 1–2 |
| 6 | opțional | importul bucăților vechi „beneficiar” (Q8 B), țeava de la beneficiar în raportul financiar (Q9 B, cu ritualul porților), blocarea predării cărții cu sold ≠ 0 (Q4 B), verificarea sha256 pe server, transferul între proiecte (Q11 B), legarea de registrul AMC (Q2 B) | deciziile owner-ului | — | 1–3 fiecare |

Total pentru PR 1–5: ~11–15 zile de lucru. PR 1 și PR 3 conțin migrări: le aplică chat-ul, după review și „da”-ul owner-ului. Merge-ul
PR-urilor de ecran vine după aplicarea migrării de care depind. Numerele migrărilor se aleg la scriere, după `git ls-tree` pe toate
branch-urile din origin.

Testele, pe fiecare PR-BD:
* proba PGlite cu schemă tip Supabase și conturi non-owner (owner, magazie editor / viewer, cont restrâns pe proiect, ctc, financiar,
  doar `financiar.garantii`, fără chei);
* mutanți pe fiecare gardă;
* idempotența (aceeași cheie → același rezultat; alt hash → refuz);
* invariantul cantităților;
* revenirea apply → rollback → re-apply;
* testul de paritate `fn_mat_terti_drept('financiar')` ↔ `accesFinanciar()`.

Concurența cu două sesiuni reale (două ieșiri pe aceeași linie, două confirmări ale aceleiași recepții) o rulează chat-ul pe clonă. Pe
ecrane: vitest + build, apoi o probă Playwright pe TEST-RAZVAN (doar proiectul de test).

## 12. Întrebări deschise pentru owner (A / B)

| # | Întrebare | A | B |
|---|---|---|---|
| Q1 | Categoriile din §3.2 | A: lista e bună așa | B: modificări (care) |
| Q2 | Aparatele de măsură de la terți (manometre, traductoare, contoare) | A: doar aici, cu buletinul și scadența pe document | B: și în registrul AMC din Logistica (coloană nouă „proprietar”, alerte de scadență) |
| Q3 | „Montat în lucrare” | A: ieșire definitivă, fără PV separat (PV-ul de recepție al lucrării acoperă) | B: montat = doar marcaj; ieșirea definitivă doar cu PV de predare către beneficiar |
| Q4 | Recepția lucrării cu sold de terți ≠ 0 | A: avertisment (roșu în Magazie, CTC, Financiar) | B: și blocarea marcării cărții „predată” (felie separată) |
| Q5 | Cine scrie recepțiile și ieșirile | A: cheia `magazie` editor / admin + accesul pe proiect din Execuție | B: o sub-cheie nouă `magazie.terti` pentru magazionerii de șantier (fără restul Magaziei) |
| Q6 | Financiarul vede | A: toate proiectele (ca restul Financiarului) | B: doar proiectele pe care le vede în Execuție |
| Q7 | Terțul | A: nume tastat + CUI opțional | B: ales din registrul de parteneri (Ofertare) |
| Q8 | Bucățile „beneficiar” vechi, altele decât țeava / curbele, din Magazie | A: rămân ca istoric | B: se importă în noua evidență (previzualizare → „da”) |
| Q9 | Țeava / curbele de la beneficiar în raportul financiar | A: nu, rămân în Izometrie | B: da, felie separată (atinge porțile Izometriei) |
| Q10 | Material cu factură pe Gazpet (ca avizul din exemplu) | A: factura pe Gazpet = achiziție (Achiziții, cu cost), nu terț | B: tot ce e pentru beneficiar intră la terți, indiferent de factură |
| Q11 | Mutarea între proiecte | A: nu (retur + recepție nouă) | B: da, mișcare de transfer |
| Q12 | Formatul documentelor | A: doar PDF (pozele se transformă automat în PDF) | B: și imagini păstrate ca atare |

## 13. Regulile din review-uri (L01–L25) în acest design

| Regula | Cum e respectată |
|---|---|
| L01 | CAS pe `versiune` la recepție / poziție; lock înaintea verificărilor, în ordinea din §3.11 |
| L02 | antet + linii într-un RPC; mișcare + `cantitate_ramasa` + jurnal în aceeași tranzacție; nicio scriere înlănțuită din client |
| L03 | rezultatul unei operații se scrie doar cu versiunea citită; conflict = reîncărcare, nu suprascriere |
| L04 | cheie UUID pe intenție + `hash_cerere`; aceeași cheie cu alt hash = refuz (§3.7) |
| L05 | timeout / 5xx = necunoscut; reîncercare cu aceeași cheie; fișierul încărcat nu se șterge |
| L06 | ordinea lock-urilor scrisă în fiecare RPC (§3.11) |
| L07 | clienții doar SELECT; regulile în RPC DEFINER + trigger-e BEFORE (proiect copiat, mișcări doar adăugare, refuzuri UPDATE / DELETE / TRUNCATE) |
| L08 | `auth.uid()`; autor / momente / proiect copiat puse de server |
| L09 | `fn_mat_terti_drept` pe proiectul fiecărui id atins (recepție, linie, document, ieșire, legătură, cale Storage); refuz generic; teste cu conturi non-owner |
| L10 | n/a (fără secrete) |
| L11–L13 | n/a (fără extragere automată; OCR-ul avizului nu e în această lucrare, iar orice cifră citită automat ar cere confirmarea omului) |
| L14 | migrări într-o tranzacție, cu postcondiții; revenire cu LOCK + refuz dacă există date; apply → rollback → re-apply pe clonă |
| L15 | livrarea cu amprenta globală L15 v2, ca restul migrărilor; declarația `IZO_PORTI` la bucket |
| L16 | indexuri unice parțiale pe cheia canonică completă (§3.3, §3.4, §3.5); aceeași funcție de cheie în validare și ecran |
| L17 | datele în Europe/Bucharest; cantitățile numeric(14,3), fără reparsare din text; UM pe linie, ieșirea în aceeași UM |
| L18 | eroare ≠ listă goală ≠ „nimic lipsă” în ecran; NULL la scadență = „necunoscut” |
| L19 | `fn_mat_terti_drept`, `fn_mat_terti_lipsuri`, `fn_mat_terti_cheie`, starea derivată: o definiție, citită de vederi, RPC-uri și ecrane; paritate cu `accesFinanciar()` |
| L20 | testele acoperă căile legitime (recepție, ieșire, anulare fără ieșiri) și refuzurile (anulare cu ieșiri, document din alt proiect, serie dublă) |
| L21, L22 | n/a (fără AI) |
| L23 | listele și raportul paginează keyset până la pagina goală |
| L24 | token de generație + id-ul proiectului în fiecare încărcare de ecran; cheia de intenție creată înaintea primului `await` |
| L25 | PGlite NOSUPERUSER cu FK / CHECK reale; conturi non-owner; concurența cu două sesiuni pe clonă (chat) |

## 14. Ce îi cer chat-ului din BD (doar citire, înainte de PR-BD 1)

1. Interogarea din §8 (bucățile „beneficiar” din afara registrului).
2. Rândurile din `magazie_tipuri_material` (toate coloanele), ca să confirm că nicio categorie nouă nu dublează un tip existent.
3. Coloanele reale din `logistica_amc` (`information_schema.columns`), pentru Q2.
4. Rândurile live ale categoriei „Certificate materiale + PVRC” din `ctc_template_pozitii` (template-ul e editabil din ecran, deci seed-ul din
   repo poate fi depășit).
5. Câte conturi au azi cheia `magazie` (pe niveluri) și câte au doar steagul `can_manage_stoc`, pentru Q5. Doar numere, fără nume.
6. Politicile permisive de pe `storage.objects` (`polname`, `roles`, `cmd`, `pg_get_expr(polqual)`, `pg_get_expr(polwithcheck)`), pentru
   preflight-ul din §3.5; plus confirmarea că numele de bucket `materiale-terti` e liber.
