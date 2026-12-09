# Magazie — materiale primite de la beneficiar / terți (Magazie + Carte tehnică + Financiar)

Data: 09.12.2026 · Stare: **specificație, fără cod și fără migrări** · Pentru: owner + sesiunea coordonatoare · v2: după review-ul Jakarinos r1
(NO-GO, 17 constatări, toate preluate: fișier ≠ document ≠ legătură, lock pe proiect, versiunea agregatului, verificarea CTC pe amprentă,
regulile de etalonare, soldul ca sumă cu semn, anularea ieșirilor, recepții pe loturi, manifestul exportului, cei trei indicatori, calea
veche, drepturile CTC, deciziile owner-ului înaintea feliilor) · v3: după r2 (NO-GO, 12 constatări noi, toate preluate: EXECUTE pe funcțiile
din politici, jurnalul după dreptul actual, amprenta așteptată la verificarea CTC, obligațiile documentelor ca predicat, reînnoire ≠
înlocuire, data evaluării pe toate stările, ZIP pe fișier, pagini corectabile, anvelopa canonică și refuzurile, Q10 înainte de PR 1,
dependențele dintre PR-uri, ciclul de viață al documentelor) · v4: după r3 (NO-GO, 6 constatări, toate preluate: dreptul pe fiecare
operație de document, referința la document cu versiune în ieșire / înlocuire / creare, înlocuirea cu un document existent, Q16 B pe fișier,
predicatul unic „dosar incomplet” fără liniile anulate, `nr_document` text + `nr_cheie`) · v5: după r4 (GO cu condiții, 3 P2 preluate:
eligibilitatea pe fișier din `v_mat_terti_fisiere_export`, rândurile „omis” fără pagini pentru orice fișier exclus, `drept_cerut` memorat
în jurnal pentru reluare).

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
* `magazie_bucati`: o proveniență nouă (CHECK), coloanele pentru terț / etalonare și orice funcție nouă de citire ar intra în perimetrul
  porților: ritual, poarta E3 roșie la orice coloană nouă și închiderea citirilor E2. Registrul e făcut pentru bucăți de țeavă (serie, șarjă,
  lungime, tronson); gărzile și scriitorii lui dedicați nu se potrivesc unui contor G6 sau la 100 m de tub gofrat.
* `stocuri`: e stocul **valoric** Gazpet (cost mediu ponderat, consumuri, transferuri). Owner-ul a cerut ca terții să nu se amestece în stocul
  Gazpet. O coloană de proveniență acolo ar obliga fiecare raport existent să o filtreze; o singură omisiune = valoare greșită.
* `logistica_amc`: e registrul aparatelor Gazpet folosite la lucru (alerte de reverificare, cheia `logistica`). Un manometru montat definitiv
  în stația beneficiarului nu e aparatul nostru de măsură. Datele de etalonare ale aparaturii terților stau pe buletinul lor (§3.5, §3.9).
  Legarea de registrul AMC = Q2.
* **Porțile Izometriei** (verificat cu detectorul `scripts/izometrie/porti_regula.mjs`, runda 1 a review-ului):
  * tabelele `mat_terti_*` cu FK spre `executie_proiecte`, `INSERT INTO storage.buckets` pentru un bucket fără nume `izo` și politicile proprii
    pe `storage.objects` dau **zero atingeri**, deci migrarea nu cere nici ritual, nici declarație;
  * `DELETE FROM storage.buckets` din revenire e atingere **„posibilă”**, deci **revenirea** poartă declarația
    `-- IZO_PORTI: neatins — <motiv>`.

  Concluzia e valabilă pentru aceste forme, nu e o garanție dată de prefix: drepturi / RLS pe tabelele Storage, SQL dinamic în funcții
  DEFINER sau orice citire a registrului ar schimba încadrarea. Detectorul și CI-ul `izometrie-porti-regula` rulează pe fiecare PR-BD.
* Prefixul `fn_mat_terti_` ține funcțiile și în afara regulii listei exacte `fn_ctc_%` a migrărilor CTC.

**D2. Valoarea zero este o proprietate a modelului, nu o coloană.** Tabelele noi nu au nicio coloană de preț sau valoare. Raportul financiar
afișează 0 explicit. Nimic din `mat_terti_*` nu intră în `stocuri`, în bonurile de consum (`ConsumuriBonuriTab` citește doar `magazie_bucati`)
sau în valoarea stocului din Magazie. Calea veche prin care un material „beneficiar” încă poate intra în `magazie_bucati` = Q14 (§8).

**D3. Fișierul, documentul și legătura sunt trei lucruri diferite.**
* **Fișierul** (binarul) se încarcă o singură dată pe proiect, unic pe sha256.
* **Documentul** (aviz, certificat, buletin …) e un rol semantic peste un fișier. Un PDF scanat poate purta două documente, de exemplu avizul
  și declarația de conformitate.
* **Legătura** spune ce acoperă documentul: o recepție, o linie sau o ieșire.

**D4. Cartea tehnică citește prin legătură, nu primește copii.**
* Secțiunea „Materiale de la terți” se construiește din vederea `v_mat_terti_carte` (security_invoker), legată de carte prin `proiect_id`.
  Nu se copiază rânduri în `ctc_documente_carte`.
* De ce:
  * sincronizarea copiilor între module cu trigger-e și lock-uri a dat 4 runde NO-GO la Polițe (#1043), iar soluția aprobată acolo a fost
    citirea prin legătură;
  * `ctc_documente_carte` are un fișier pe rând, iar o categorie de terți adună N documente;
  * o sursă nouă acolo ar cere o migrare pe lanțul CTC (CHECK-ul de coerență, garda, `fn_ctc_registru_optiuni`, lista exactă).
* Efect: **toate cărțile, inclusiv cele existente**, văd secțiunea imediat, fără backfill.
* Cele două sisteme de drept ale CTC (§5.4) se tratează explicit: secțiunea distinge „fără drept” de „fără materiale”, iar alinierea
  conturilor = Q13.

**D5. Stocul se ține pe proiect.** Magazia de șantier = proiectul; șantierul vine din `executie_proiecte.site_id`. Locul se ține ca text
opțional („loc de depozitare”). Fără depozite: `logistica_depozite` e în perimetrul porților E4b. Transferul între proiecte = Q11.

**D6. Toate scrierile trec prin RPC-uri `SECURITY DEFINER`, serializate pe proiect.** Clienții au doar SELECT, sub RLS. Fiecare RPC:
* primește o cheie de intenție (UUID), înregistrată în jurnalul de operații;
* ia întâi un lock consultativ pe proiect. Toate scrierile unui proiect se fac una după alta: volumul (zeci–sute de operații pe proiect)
  permite asta, iar ordinea lock-urilor devine trivială (§3.11).

## 3. Modelul de date (propus; migrările se scriu în PR-urile din §11)

**Reguli comune** (CLAUDE.md pct. 4):
* toate tabelele au RLS activ, `GRANT SELECT` către `authenticated` și nimic pentru `anon`;
* fără INSERT / UPDATE / DELETE / TRUNCATE pentru clienți. Trigger-ele refuză scrierile din afara RPC-urilor: ca la marcajul Izometriei, RPC-ul
  setează `SET LOCAL` un marcaj static, iar trigger-ul cere marcajul ȘI `current_user` = proprietarul funcțiilor. Astfel PostgREST direct,
  CASCADE și scrierile din alte funcții sunt refuzate;
* funcțiile au `SET search_path = public, pg_temp` și `REVOKE EXECUTE FROM PUBLIC, anon`. Tabelul de mai jos spune ce primește
  `GRANT EXECUTE TO authenticated` și de ce. O politică sau o vedere cheamă funcția cu dreptul apelantului, deci apelantul trebuie să o poată
  executa (ca `fn_ctc_carte_citire` în 20270201a):

  | Funcții | Tip | EXECUTE pentru `authenticated` | Motiv |
  |---|---|---|---|
  | RPC-urile din §3.11, `fn_mat_terti_pot`, `fn_mat_terti_operatie_stare` | DEFINER | da | apelate din ecran |
  | `fn_mat_terti_drept`, `fn_mat_terti_financiar` | DEFINER (citesc `user_module_access` / `profiles`) | da | apelate din politici. Întorc doar un boolean pentru apelant. Pentru un cont nerestrâns, `fn_executie_proiect_permis` e adevărat pe orice id, deci nu spun dacă un proiect există |
  | `fn_mat_terti_cheie`, `fn_mat_terti_cale_proiect` | IMMUTABLE, fără citiri | da | coloane generate / politici Storage |
  | `fn_mat_terti_acopera`, `_lipsuri`, `_data_evaluare`, `_stare`, `_amprenta_*`, `_obligatii`, `_doc_confirmat`, `_dosar_incomplet` | **INVOKER** | da | apelate din vederi. Citesc doar prin RLS-ul apelantului, deci nu pot scoate nimic ce apelantul nu vede deja. RPC-urile DEFINER le cheamă cu drepturile proprietarului, după verificarea dreptului |
* vederile sunt `WITH (security_invoker = on)`;
* identitatea vine din `auth.uid()`; NULL = refuz. Coloanele de autor / moment / proiect le scrie serverul și sunt înghețate (L08);
* `proiect_id`, `receptie_id` și legăturile spre părinte sunt înghețate după inserare (gardă BEFORE UPDATE). Nimic nu se mută între recepții
  sau proiecte.

### 3.1 Dreptul — o singură definiție (L19)

`fn_mat_terti_drept(p_proiect bigint, p_actiune text) RETURNS boolean` (STABLE, DEFINER). O folosesc politicile, RPC-urile și
`fn_mat_terti_pot`. EXECUTE pentru `authenticated`, după tabelul din regulile comune.
* `auth.uid()` NULL sau `p_proiect` NULL → `false`.
* Owner-ul are drept la toate acțiunile.
* Altfel:

| `p_actiune` | Regula |
|---|---|
| `citire` | [(cheia `magazie` / `magazie.%` sau `ctc` / `ctc.%`, orice nivel) **și** `fn_executie_proiect_permis(p_proiect, false)`] **sau** `fn_mat_terti_financiar()` |
| `scriere` (recepții, documente, ieșiri) | cheia `magazie` / `magazie.%` cu nivel editor / admin **și** `fn_executie_proiect_permis(p_proiect, true)` (Q5) |
| `corectie` (corecturi de cantitate / categorie / serie, anularea unei recepții confirmate, anularea unei ieșiri) | cheia `magazie` / `magazie.%` admin **și** `fn_executie_proiect_permis(p_proiect, true)` |
| `verificare_ctc` | cheia `ctc` / `ctc.%` editor / admin **și** `fn_executie_proiect_permis(p_proiect, true)`, aceeași regulă ca scrierile CTC din 20270130b |

`fn_mat_terti_financiar() RETURNS boolean` = owner, rolurile superadmin / contabilitate, sau o cheie `financiar` / `financiar.%` care nu e
`financiar.garantii`. Pe **toate** proiectele (Q6).
* În JS, aceeași regulă devine un predicat **exportat** din `src/financiarAcces.js`: `areFinanciarComplet(profile, module)`. Azi `complet` e
  doar o variabilă locală, iar lista de taburi nu e un predicat de autorizare. `accesFinanciar()` îl va folosi pe cel exportat.
* Testul de paritate compară cele două pe aceeași matrice de conturi: owner, superadmin, contabilitate, `financiar` viewer / editor,
  `financiar.x`, doar `financiar.garantii`, fără chei.

`fn_mat_terti_pot(p_proiect bigint) RETURNS jsonb` (RPC pentru ecran) întoarce `{citire, scriere, corectie, verificare_ctc}` pentru
apelant. Ecranul distinge astfel „fără drept” de „fără date” (L18); pentru un proiect invizibil întoarce toate `false`, fără să spună dacă
proiectul există.

Nicio cheie nouă nu e obligatorie. O sub-cheie de tipul `magazie.terti` (Q5 B) e acceptată deja de regula `magazie.%`. Acordarea cheilor o
face owner-ul, nu migrarea.

### 3.2 Catalogul categoriilor — `mat_terti_categorii` (scris doar prin migrare)

* `cod` text PK (`^[a-z][a-z0-9_]{1,40}$`), `denumire`, `ordine` int UNIQUE;
* `um_implicit` (în lista UM de la §3.4);
* `are_serie` bool: linia se ține pe bucată, cu serie;
* `cere_etalonare` bool: cere buletin metrologic / certificat de etalonare (§3.9);
* `denumire_carte`: titlul grupului în cartea tehnică;
* `activ` bool.

RLS: SELECT pentru `auth.uid() IS NOT NULL`. Seed propus (lista o confirmă owner-ul, Q1):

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

**Coloanele**:
* `id` bigint identity;
* `proiect_id` bigint NOT NULL → `executie_proiecte`, fără CASCADE: un proiect cu recepții nu se mai poate șterge;
* `provenienta` CHECK ∈ (`beneficiar`, `subcontractor`, `tert`);
* `tert_denumire` text NOT NULL (`trim()` nevid, ≤ 200 caractere), `tert_cui` text NULL (CHECK de formă după normalizare, Q7);
* `document_tip` CHECK ∈ (`aviz`, `pv_predare_primire`, `alt_document`), cu `document_descriere` NOT NULL la `alt_document`;
* `document_nr` text NOT NULL;
* `document_data` și `data_receptie` date NOT NULL, ≤ ziua curentă în Europe/Bucharest (L17);
* `cine_plateste` CHECK ∈ (`beneficiar`, `subcontractor`, `alt_tert`), obligatoriu. Ecranul întreabă explicit; un material plătit de Gazpet nu
  are loc aici (Q10, §10);
* `loc_depozitare`, `observatii` text NULL;
* `stare` CHECK ∈ (`ciorna`, `confirmata`, `anulata`);
* `versiune` int;
* `nr_linii` int, întreținut de RPC;
* `creat_de` / `_la`, `confirmat_de` / `_la`, `anulat_de` / `_la` / `_motiv`, scrise de server, cu CHECK de coerență pe stare.

**Versiunea agregatului (L01–L03)**: `versiune` e versiunea **recepției cu tot cu liniile ei**. Crește la orice scriere pe antet sau pe o
linie: salvare, completare, corecție, anulare, confirmare. Toate RPC-urile care ating o linie cresc și versiunea recepției, în aceeași
tranzacție. RPC-urile de salvare / completare / confirmare primesc `p_versiune` și refuză `conflict_versiune` dacă nu e cea curentă.

**Unicitate (L16)**: index unic parțial pe `(proiect_id, provenienta, tert_cheie, document_tip, document_nr_cheie, document_data)
WHERE stare <> 'anulata'`.
* `tert_cheie` și `document_nr_cheie` sunt coloane generate din `fn_mat_terti_cheie(text)` (IMMUTABLE): litere mici, fără diacritice,
  spațiile comprimate, caracterele fără lățime eliminate.
* Aceeași funcție o folosește validarea din RPC.
* Un aviz = o recepție pe proiect, oricât de multe linii are (livrările mari se construiesc pe loturi, §3.11).

### 3.4 Liniile / pozițiile de stoc — `mat_terti_pozitii`

O linie a documentului de recepție. Pentru o categorie `are_serie`, o linie = o bucată (1 buc).

**Coloanele**:
* `id` (identitate stabilă: o salvare de ciornă nu șterge și recreează liniile);
* `receptie_id` și `proiect_id`, copiat de server și înghețat;
* `nr_crt_document` int NULL, `categorie_cod` → catalog (activ la inserare);
* `denumire` NOT NULL, `cod_produs`, `producator`, `model` text NULL;
* `serie` text NULL (poate lipsi la recepție: „T.B.A.”);
* `um` CHECK ∈ (`buc`, `m`, `kg`, `set`, `l`, `mp`);
* `cantitate_primita` numeric(14,3) > 0 (cantitatea declarată pe document);
* `cantitate_ramasa` numeric(14,3), cu CHECK `0 ≤ cantitate_ramasa ≤ cantitate_primita`;
* CHECK `serie IS NULL OR (cantitate_primita = 1 AND um = 'buc')`. Regula „categoria cu serie ⇒ 1 buc” o impune trigger-ul, pentru că
  depinde de catalog;
* `anulata` bool, `versiune_linie` int, `creat_de` / `_la`.

**Ce se poate schimba și când**:
* În **ciornă**: orice câmp descriptiv, prin salvarea agregatului.
* După **confirmare**:
  * `serie` / `producator` / `model` se pot completa o singură dată, când erau goale (dreptul `scriere`);
  * orice modificare a unei valori deja completate și orice schimbare de categorie cer dreptul `corectie` și motiv, cu rând în
    `mat_terti_istoric` (vechi / nou / motiv / autor / moment);
  * cantitatea primită și UM nu se mai schimbă (diferențele se fac prin corecții, §3.6).

**Soldul (o singură definiție, L19)**: `cantitate_ramasa` = Σ cantităților cu semn din `mat_terti_miscari` pe linie (§3.6). E un cache
întreținut în aceeași tranzacție cu mișcarea. Testul de invariant verifică, după fiecare scenariu, `cantitate_ramasa = Σ semn × cantitate`.
* O ciornă nu are mișcări, deci soldul ei e 0.
* Confirmarea scrie `intrare` = `cantitate_primita`.

**Unicitate (L16)**: index unic parțial pe `(proiect_id, categorie_cod, serie_cheie) WHERE serie IS NOT NULL AND cantitate_ramasa > 0 AND
NOT anulata`. Același aparat nu poate fi de două ori în stocul activ al unui proiect.

### 3.5 Fișierele, documentele, legăturile — `mat_terti_fisiere`, `mat_terti_documente`, `mat_terti_doc_legaturi`

**`mat_terti_fisiere`** (binarul, unic pe proiect × sha256):
* `id`, `proiect_id`;
* `sha256` CHECK `^[0-9a-f]{64}$`;
* `fisier_path` = `<proiect_id>/<sha256>.pdf`, calculat de server;
* `bytes`, `etag`, citite de server din `storage.objects`;
* `nr_pagini` int NULL: declarat de client la atașare (pdf.js, ca la CTC), cu CHECK 1–5000. NULL = „pagini necunoscute”, semnalat în export;
* `versiune` int;
* `incarcat_de` = `owner_id` al obiectului, `atasat_de` / `_la` = apelantul.

UNIQUE `(proiect_id, sha256)`. Binarul, calea și sha256 sunt imuabile. Fișierele nu se retrag: un fișier nefolosit de niciun document activ
nu apare nicăieri.

**Numărul de pagini** (`fn_mat_terti_fisier_pagini(p_cheie, p_fisier, p_versiune, p_nr_pagini, p_motiv)`):
* din NULL se completează cu dreptul `scriere`;
* o valoare existentă se schimbă doar cu dreptul `corectie` și motiv;
* CAS pe `versiune`, rând în `mat_terti_istoric`;
* refuz dacă noul număr e mai mic decât `pagina_pana_la` maxim al documentelor active pe fișier;
* reatașarea aceluiași sha nu schimbă nimic: întoarce fișierul existent, cu `nr_pagini` curent, iar ecranul propune completarea când e NULL.

**`mat_terti_documente`** (rolul semantic):
* `id`, `proiect_id`, `fisier_id`;
* `tip` CHECK ∈ (`aviz`, `pv_predare_primire`, `certificat_calitate`, `declaratie_conformitate`, `certificat_inspectie_31`,
  `buletin_metrologic`, `certificat_etalonare`, `fisa_tehnica`, `pv_predare_beneficiar`, `aviz_retur`, `alt_document`);
* `nr_document` text NULL: `trim()`, cu CHECK `nr_document IS NULL OR nr_document ~ '[^[:space:]]'` (șirul gol se salvează ca NULL);
* `nr_cheie` text, coloană generată = `fn_mat_terti_cheie(nr_document)` (aceeași normalizare ca la recepție; NULL rămâne NULL). Validarea din
  RPC și deduplicarea o folosesc pe ea;
* `data_document` date NULL (la etalonare = data etalonării), `data_expirare` date NULL;
* CHECK `data_expirare IS NULL OR data_document IS NULL OR data_expirare >= data_document`;
* `pagina_de_la` / `pagina_pana_la` int NULL: documentul ocupă doar o parte din fișier, ca aviz + declarație în același PDF. CHECK:
  * amândouă sau niciuna;
  * `pagina_de_la ≥ 1` și `pagina_pana_la ≥ pagina_de_la`;
  * RPC-ul cere `pagina_pana_la ≤ nr_pagini` când numărul e cunoscut;
* `stare` ∈ (`activ`, `inlocuit`, `retras`), `inlocuit_de` → documentul nou, `retras_motiv` / `_de` / `_la`;
* `versiune` int, `creat_de` / `_la`.

Unicitate: index unic parțial pe `(fisier_id, tip, nr_cheie, pagina_de_la) NULLS NOT DISTINCT WHERE stare = 'activ'`. Același rol pe același
fișier nu se dublează, dar același fișier poate avea mai multe roluri.

**Referința la un document în RPC-uri** (aceeași formă peste tot: ieșire, înlocuire, creare):
* `p_document` = `{"id": <id>, "versiune": <v>}` **reutilizează** un document existent. Sub lock-ul proiectului se verifică CAS pe
  `versiune`, starea `activ`, proiectul și tipul cerut; legarea îi crește versiunea.
* `p_document` = `{"creeaza": {"fisier_id", "tip", "nr_document", "data_document", "data_expirare", "pagina_de_la", "pagina_pana_la"}}`
  **creează** un document nou. Dacă un document activ cu aceeași cheie de unicitate există deja, refuz `document_existent`, cu id-ul și
  versiunea lui. Ecranul i-l arată operatorului, care îl alege explicit (forma de reutilizare), fără reîncercare automată.
* Operatorul vede deci întotdeauna versiunea pe care o leagă: un PV corectat între afișare și confirmarea ieșirii dă `conflict_versiune`.

**Dreptul pe fiecare operație de document (L07 / L09)**: un document e **„sub dovadă confirmată”** dacă are cel puțin o legătură activă cu o
recepție confirmată, cu o linie a unei recepții confirmate sau cu o operație de ieșire neanulată. Predicatul e unic:
`fn_mat_terti_doc_confirmat(document)`.

| Operația | Document neconfirmat (ciornă / nelegat) | Document sub dovadă confirmată |
|---|---|---|
| creare, reînnoire (document nou + legare), legare | scriere | scriere (adaugă dovadă, nu schimbă) |
| corectare metadate | scriere | **corectie** |
| înlocuire (ca **sursă**, dovada greșită) | scriere | **corectie** |
| retragere, dezlegare | scriere | **corectie** (și doar dacă obligațiile rămân îndeplinite) |
| `fisier_pagini` | §3.5 „Numărul de pagini” | idem |

Dreptul se evaluează pe proiectul documentului, iar toate țintele afectate sunt din același proiect (§3.5, L09).

**Ciclul de viață și versiunea (L01, L03)**:
* `versiune` crește la **orice** operație pe document: corectare, înlocuire, retragere, legare, dezlegare.
* Fiecare RPC de document primește `p_versiune_document` și refuză `conflict_versiune` dacă nu e cea curentă. O cerere veche de retragere nu
  poate atinge un document corectat între timp.
* Legarea / dezlegarea cresc și versiunea agregatului țintă: recepția, recepția liniei, sau recepțiile liniilor ieșirii.

**Obligațiile — `fn_mat_terti_obligatii(p_tinta_tip, p_tinta)` (o singură definiție, L19)**:

| Ținta | Obligația |
|---|---|
| recepție confirmată | cel puțin un document **activ** de tip aviz / PV predare-primire / alt_document legat **de recepție** |
| ieșire `iesire_predat` | un `pv_predare_beneficiar` activ legat de operație |
| ieșire `iesire_retur` | un `aviz_retur` activ legat de operație |
| ieșire `iesire_montat` | după Q3 |

* Confirmarea și ieșirea o cer la creare.
* **Orice** RPC care schimbă un document sau o legătură (corectare de tip, înlocuire, retragere, dezlegare) o reverifică, sub lock, pentru fiecare
  țintă afectată, după schimbare și înainte de COMMIT. Dacă nu mai e îndeplinită → refuz `document_obligatoriu`.
* Astfel nici schimbarea tipului singurului aviz în „fișă tehnică” nu poate lăsa recepția fără dovadă.
* Ieșirile anulate (toate mișcările stornate) nu mai au obligații.

**Corectarea metadatelor** (L02, L20):
* `fn_mat_terti_document_corecteaza` schimbă tipul, numărul, datele și paginile, cu CAS, motiv, rând în `mat_terti_istoric` și reverificarea
  obligațiilor.
* Verificările CTC ale documentului devin neactuale (§3.8).
* Documentul rămâne același rând.

**Înlocuirea = dovada era greșită** (alt fișier pentru același document: scan ilizibil, certificatul greșit):
* `fn_mat_terti_document_inlocuieste(p_cheie, p_sursa_id, p_sursa_versiune, p_destinatie, p_motiv)` primește ca destinație fie un document
  nou (`creeaza`), fie unul **existent** (`{id, versiune}`, de exemplu documentul corect din alt PDF, deja legat de altă linie). Pe cel existent
  se verifică CAS.
* Sursa trece în `inlocuit` (cu `inlocuit_de` = destinația).
* Pentru fiecare legătură a sursei: inserare pe destinație cu `ON CONFLICT (pereche) DO NOTHING` (fără duplicate, dacă destinația era deja
  legată acolo), apoi ștergerea legăturii sursei. Legăturile nu se modifică prin UPDATE, deci înghețarea părinților rămâne valabilă.
* Fiecare mutare are rând în `mat_terti_istoric` (vechi, nou, „deja legat” dacă a fost cazul, autor, moment).
* Versiunile sursei și destinației cresc. Totul e atomic, cu reverificarea obligațiilor.
* Sursa și destinația nu pot fi același document. Destinația trebuie să fie activă și din același proiect.

**Reînnoirea ≠ înlocuirea**: un buletin nou după reverificare, sau un certificat suplimentar, se **adaugă** ca document nou, legat de aceeași
linie. Cel vechi rămâne activ, ca istoric. Buletinul aplicabil la o dată se alege după §3.9, deci reînnoirea nu schimbă evaluarea unei
predări făcute înainte de ea. Ecranul oferă „Reînnoiește buletinul” (adaugă) separat de „Înlocuiește (document greșit)”.

**Retragerea și dezlegarea**: refuzate dacă ar încălca o obligație. Altfel permise, cu CAS și istoric. Un document obligatoriu se poate doar
corecta sau înlocui, deci dovada există în permanență.

**`mat_terti_doc_legaturi`**:
* `document_id`, `receptie_id` NULL, `pozitie_id` NULL, `miscare_operatie` uuid NULL (ieșirea, pe cheia operației);
* CHECK `num_nonnulls(receptie_id, pozitie_id, miscare_operatie) = 1`;
* unic pe pereche;
* același proiect la ambele capete (RPC, sub lock-ul proiectului; L09);
* `creat_de` / `_la`;
* rândurile nu se modifică (trigger BEFORE UPDATE refuză). Se inserează sau se șterg doar prin RPC, cu rând în `mat_terti_istoric` pentru
  fiecare ștergere.

**Acoperirea** (o singură definiție, `fn_mat_terti_acopera(document, pozitie)`):

| Tipul documentului | Legat de recepție | Legat de linie |
|---|---|---|
| aviz, PV predare-primire, alt_document, certificat de calitate, declarație de conformitate, certificat 3.1, fișă tehnică | acoperă **toate liniile** recepției | acoperă linia |
| buletin metrologic, certificat de etalonare | **nu acoperă nimic** pentru etalonare: un buletin e al unui aparat. Un buletin comun pentru mai multe aparate se leagă de fiecare linie | acoperă linia |
| PV predare către beneficiar, aviz retur | — (doar pe ieșire) | — |

**Bucket-ul `materiale-terti`**:
* privat, doar `application/pdf`, maximum 20 MB. Pozele se transformă în PDF în client cu `imageToPdf` (Q12).
* Toate politicile noi au `bucket_id = 'materiale-terti'` ca prim termen, în **fiecare** expresie.
* Proiectul se ia din cale cu `fn_mat_terti_cale_proiect(name) RETURNS bigint` (IMMUTABLE, o singură definiție, folosită și de RPC):
  * calea trebuie să se potrivească cu `^[1-9][0-9]{0,17}/[0-9a-f]{64}\.pdf$`;
  * altfel întoarce NULL, iar `fn_mat_terti_drept(NULL, …)` = `false`;
  * numărul are cel mult 18 cifre, deci încape în bigint și nu dă eroare la conversie.
* Politicile:
  * INSERT: `bucket_id = 'materiale-terti' AND fn_mat_terti_drept(fn_mat_terti_cale_proiect(name), 'scriere')`;
  * SELECT: `bucket_id = 'materiale-terti' AND fn_mat_terti_drept(fn_mat_terti_cale_proiect(name), 'citire')`;
  * fără UPDATE / DELETE: conținutul nu se poate înlocui, deci sha256 din cale rămâne al primului fișier.
* **Preflight pe politicile existente** (OR între permisive, L07):
  * migrarea citește **toate** politicile de pe `storage.objects` (permisive și restrictive, toate comenzile, toate rolurile);
  * le compară cu o **listă revizuită** (nume, comandă, roluri, permisivă / restrictivă, md5 pe `USING` și pe `WITH CHECK` deparsate),
    fixată în migrare din instantaneul de producție (§14 pct. 6), după ce fiecare a fost citită și s-a constatat că nu poate autoriza
    bucket-ul nou;
  * orice politică în plus, lipsă sau schimbată = refuz. Nu se încearcă o deducție automată din text.
  * Dacă instantaneul arată o politică care deschide toate bucket-urile, rescrierea ei e o felie separată, cu „da”-ul owner-ului. Nu se ocolește.
* Limită declarată: sha256 îl calculează clientul. Serverul verifică forma, calea, mărimea și eTag-ul, nu conținutul; integritatea se sprijină
  pe politica „doar INSERT”. Verificarea pe server = felie opțională (§11).
* Fișierele încărcate dar neatașate rămân în bucket ca orfani, fără ștergere automată (ștergerea cere dovadă, deci e o unealtă separată).

### 3.6 Mișcările — `mat_terti_miscari` (doar adăugare)

**Coloanele**:
* `id`, `operatie_cheie` uuid → `mat_terti_operatii`, `pozitie_id`, `proiect_id`;
* `tip` CHECK ∈ (`intrare`, `iesire_montat`, `iesire_predat`, `iesire_retur`, `corectie_plus`, `corectie_minus`, `storno`);
* `semn` smallint ∈ (+1, −1), cu CHECK de coerență: intrare / corectie_plus = +1, ieșiri / corectie_minus = −1, storno = −(semnul mișcării
  anulate);
* `cantitate` numeric(14,3) > 0;
* `storno_de` → `mat_terti_miscari(id)`: obligatoriu la `storno`, interzis în rest. UNIQUE pe `storno_de` (o mișcare se anulează cel mult o
  dată); o mișcare `storno` nu se poate anula la rândul ei;
* `data_miscare` date ≤ azi (Europe/Bucharest), `destinatar` text NULL;
* `motiv` text, obligatoriu la corecții și storno;
* `autor` / `creat_la`, puși de server.

Trigger-e refuză UPDATE / DELETE / TRUNCATE.

**Soldul**: `cantitate_ramasa = Σ (semn × cantitate)` pe linie (§3.4).

**Starea derivată a liniei** (funcție unică, prioritatea în ordinea listei):
1. `anulat`: linia e anulată, chiar dacă soldul e 0;
2. `ciorna`: recepția e ciornă;
3. `inchis`: sold 0;
4. `partial`: 0 < sold < primit;
5. `in_stoc`: sold = primit.

### 3.7 Jurnalul operațiilor — `mat_terti_operatii` (idempotență, L04 / L05)

* `cheie` uuid PK, `tip_operatie`, `proiect_id`, `autor`;
* `drept_cerut` CHECK ∈ (`scriere`, `corectie`, `verificare_ctc`): acțiunea de autorizare **cerută la execuția reușită**, stabilită sub
  lock-ul proiectului înaintea oricărei modificări (de exemplu `corectie` pentru înlocuirea unui document sub dovadă confirmată);
* `hash_cerere` = sha256 pe **anvelopa canonică** `{"op": <numele RPC-ului>, "v": 1, "args": {<toate argumentele în afară de p_cheie,
  inclusiv versiunile așteptate>}}`, serializată jsonb cu cheile sortate. Operația intră în hash, deci două RPC-uri diferite cu argumente
  identice dau hash-uri diferite;
* `rezultat` jsonb, `creat_la`.

**Ce persistă**:
* **Doar operațiile reușite** scriu în jurnal, în aceeași tranzacție cu efectul lor.
* Un refuz (RAISE) anulează tot, deci nu lasă nici jurnal, nici rezervarea cheii. Aceeași cheie poate fi trimisă din nou (cu același payload
  sau corectat) și e tratată ca nouă.
* Două trimiteri simultane cu aceeași cheie sunt serializate de lock-ul pe cheie (§3.11 pasul 1): a doua vede rezultatul primei sau, dacă
  prima a fost refuzată, e evaluată de la capăt.

**Reluarea și dreptul actual (L09)**:
* aceeași cheie, același autor, aceeași operație și același hash → rezultatul salvat, dar **numai dacă apelantul are acum**
  `fn_mat_terti_drept(proiect_id, drept_cerut)` (dreptul memorat; nu se recalculează din starea de după operație); altfel `drept`;
* alt hash, altă operație sau alt autor → `cheie_refolosita`;
* RLS pe jurnal: `autor = auth.uid() AND fn_mat_terti_drept(proiect_id, 'citire')`. După retragerea accesului, contul nu mai citește
  payload-ul sau rezultatul;
* pentru reconcilierea minimă după revocare, `fn_mat_terti_operatie_stare(p_cheie)` întoarce doar `{exista, tip_operatie, creat_la}` pentru o
  cheie proprie: dacă operația a avut loc, nu și ce a conținut;
* ecranul generează cheia înaintea primului `await` și reîncearcă cu **aceeași** cheie la timeout / 5xx (L05).

**Istoricul — `mat_terti_istoric`** (doar adăugare): `proiect_id`, `entitate` (receptie / pozitie / document / fisier / legatura),
`entitate_id`, `actiune`, `vechi` jsonb, `nou` jsonb, `motiv`, `operatie_cheie`, `autor`, `creat_la`. Îl scriu toate RPC-urile care schimbă
ceva deja confirmat sau șterg o legătură. RLS: `fn_mat_terti_drept(proiect_id, 'citire')`.

### 3.8 Verificarea CTC — `mat_terti_verificari_ctc` (doar adăugare)

**Coloanele**:
* exact una dintre `document_id` și `pozitie_id`;
* `amprenta` text NOT NULL = amprenta conținutului verificat, calculată de server la momentul verificării;
* `rezultat` ∈ (`conform`, `neconform`), `observatii`;
* `verificat_de` / `verificat_la`, puse de server.

**Amprentele** (o definiție fiecare, md5 pe jsonb canonic):
* `fn_mat_terti_amprenta_document(d)` = (`fisier.sha256`, `tip`, `nr_document`, `data_document`, `data_expirare`, `pagina_de_la` /
  `pagina_pana_la`, `stare`);
* `fn_mat_terti_amprenta_pozitie(p)` = (`categorie_cod`, `denumire`, `cod_produs`, `producator`, `model`, `serie`, `um`, `cantitate_primita`,
  lista sortată a (`document_id`, amprenta documentului) pentru documentele active care o acoperă).

**Ultima verificare** = cea mai nouă după (`verificat_la`, `id`). E **actuală** doar dacă amprenta ei = amprenta de acum. Orice corectare de
serie, înlocuire de document sau legare / dezlegare o face neactuală.

**Conformitatea liniei** (L18 / L19):
* **conformă** = ultima verificare a liniei e actuală și `conform`, **și** fiecare document activ care o acoperă are ultima verificare actuală
  și `conform`;
* **neconformă** = oricare dintre ele e actuală și `neconform`; neconformitatea are prioritate;
* **neverificată** = restul (lipsă sau neactuală).

**Verificatorul confirmă ce a văzut (L03)**:
* `v_mat_terti_carte` și `v_mat_terti_stoc` expun amprenta curentă a fiecărui document și a fiecărei linii.
* Ecranul trimite amprenta afișată ca `p_amprenta_asteptata`. RPC-ul o recalculează sub lock-ul proiectului și refuză `conflict_amprenta` dacă
  diferă: conținutul s-a schimbat între afișare și apăsare, iar ecranul reîncarcă.
* Se scrie amprenta verificată, care e și cea așteptată.

Doar `fn_mat_terti_ctc_verifica(p_cheie, p_tinta_tip, p_tinta_id, p_amprenta_asteptata, p_rezultat, p_observatii)`, cu dreptul
`verificare_ctc`, scrie aici. Prefixul `fn_mat_terti_` ține funcția în afara listei exacte
`fn_ctc_%`.

### 3.9 Ce lipsește — `fn_mat_terti_lipsuri(p_pozitie bigint, p_la date) RETURNS text[]` (o singură definiție, L19)

`p_la` = data evaluării, aleasă de `fn_mat_terti_data_evaluare(p_pozitie)` (o singură definiție). Fiecare stare admisă are o regulă:

| Starea liniei (§3.6) | `p_la` |
|---|---|
| `ciorna` | ziua curentă (Europe/Bucharest); lipsurile sunt informative, recepția nu e în stoc |
| `in_stoc`, `partial` (sold > 0) | ziua curentă |
| `inchis` (sold 0) | data **ultimei mișcări neanulate care a scăzut soldul**: ieșire **sau** `corectie_minus`, oricare e mai recentă. Un aparat predat cu buletin valabil nu devine „expirat” peste un an |
| `anulat` | nu se aplică: `fn_mat_terti_lipsuri` întoarce `{anulat}` (un cod explicit), nu o listă goală |

* Funcția întoarce mereu o dată NOT NULL pentru stările neanulate. O combinație neprevăzută (linie închisă fără nicio mișcare de scădere
  neanulată) aruncă eroare, nu întoarce NULL: o dată necunoscută nu înseamnă „nimic lipsă”. Testul de mutanți acoperă fiecare rând al
  tabelului.
* Pentru o linie închisă prin corecție, dosarul se evaluează la data corecției, iar `destinatie_nejustificata` rămâne pe listă (Q15).

Codurile:

| Cod | Când |
|---|---|
| `fara_document_receptie` | niciun document activ de tip aviz / PV predare-primire / alt_document nu acoperă linia |
| `fara_certificat` | niciun certificat de calitate / declarație de conformitate / certificat 3.1 activ nu acoperă linia |
| `serie_lipsa` | categoria are serie, iar linia nu are |
| `fara_etalonare` | categoria cere etalonare și niciun buletin / certificat de etalonare activ nu e legat de linie |
| `data_etalonare_necunoscuta` | există buletine, dar niciunul nu are `data_document` ≤ `p_la`, iar cel puțin unul are `data_document` NULL |
| `etalonare_in_viitor` | există buletine, dar toate au `data_document` > `p_la` |
| `scadenta_necunoscuta` | buletinul aplicabil nu are `data_expirare` (NULL = necunoscut, nu „valabil”) |
| `etalonare_expirata` | buletinul aplicabil are `data_expirare` < `p_la` |
| `neverificat_ctc` / `neconform_ctc` | după §3.8 |
| `destinatie_nejustificata` | pe linie, Σ `corectie_minus` > Σ `corectie_plus`: o parte din cantitate a ieșit prin corecție, nu prin montat / predat / retur |

**Buletinul aplicabil** = dintre buletinele active legate de linie cu `data_document` ≤ `p_la`, cel cu `data_document` maxim (la egalitate,
`id` maxim). Un buletin vechi, expirat, nu mai contează după reînnoire, iar unul cu dată de etalonare în viitor nu e aplicabil.

Lipsurile se calculează și pentru liniile **închise**: dosarul trebuie complet și după predare. O eroare de citire nu e „nimic lipsă”
(L18): ecranul afișează eroarea.

### 3.10 Vederile (security_invoker, deci sub RLS-ul apelantului)

* `v_mat_terti_stoc`: o linie pe poziție, cu recepția, categoria, cantitățile, starea derivată și `lipsuri` (la data din
  `fn_mat_terti_data_evaluare`).
* `v_mat_terti_fisiere_export`: un rând pe fișier, cu eligibilitatea pentru exportul „doar conform” și motivele (§5.3).
* `v_mat_terti_carte`: manifestul cărții (§5.3). Un rând pe (categorie, document, rol: intrare / linie / ieșire), cu fișierul, paginile,
  starea verificării și lipsurile liniilor.
* `v_mat_terti_sold_proiect`: pe proiect, cei trei indicatori de la §4.3: pozițiile cu sold > 0, cele cu `destinatie_nejustificata` și cele cu
  dosar incomplet. „Dosar incomplet” are un predicat unic, `fn_mat_terti_dosar_incomplet(p)` = linia **nu e anulată** și lipsurile ei sunt
  nevide, **inclusiv la liniile închise**. Codul `{anulat}` nu contează niciodată. Vederea, indicatorii și listele de detaliu din toate
  ecranele folosesc același predicat. Testul cuprinde o recepție anulată care nu crește indicatorul. Data recepției la terminare nu intră aici: ecranul o citește separat, cu
  drepturile apelantului; nedisponibilă = „necunoscută”, nu „fără recepție” (L18).

### 3.11 RPC-urile (toate cu `p_cheie uuid`, jurnal §3.7, lock pe proiect)

| RPC | Drept | Ce face |
|---|---|---|
| `fn_mat_terti_receptie_salveaza(p_cheie, p_receptie, p_versiune, p_antet, p_linii)` | scriere | creează ciorna sau o actualizează, pe **loturi**: `p_linii` are cel mult 500 de elemente, fiecare cu `id` (linie existentă: actualizare), fără `id` (linie nouă) sau `{id, sterge:true}`. Liniile omise rămân neschimbate (nu se șterg implicit). O linie de ciornă se șterge doar dacă n-are legături de documente și verificări; altfel refuz. Total pe recepție: cel mult 5.000 de linii. Cheile payload-ului sunt exacte; un câmp necunoscut sau peste limită = refuz, nu tăiere. CAS pe `p_versiune`. |
| `fn_mat_terti_receptie_confirma(p_cheie, p_receptie, p_versiune)` | scriere | ciornă → confirmată. Cere cel puțin o linie și obligația recepției din §3.5 (`fn_mat_terti_obligatii`). Scrie `intrare` pe fiecare linie (până la 5.000 într-o tranzacție). |
| `fn_mat_terti_receptie_anuleaza(p_cheie, p_receptie, p_versiune, p_motiv)` | `scriere` pentru ciornă, `corectie` pentru confirmată | o ciornă se anulează simplu. O recepție confirmată se anulează doar dacă, pe fiecare linie, orice mișcare în afară de `intrare` e fie un `storno`, fie are deja un `storno`. Adică singurul efect net rămas e intrarea: o ieșire anulată nu mai blochează, o corecție (care nu se stornează) blochează. Se scrie `storno` pe fiecare intrare și liniile devin `anulata`. |
| `fn_mat_terti_pozitie_completeaza(p_cheie, p_pozitie, p_versiune_receptie, p_campuri)` | scriere sau corectie (§3.4) | completează / corectează seria, producătorul, modelul, categoria. |
| `fn_mat_terti_corectie(p_cheie, p_pozitie, p_versiune_receptie, p_tip, p_cantitate, p_motiv)` | corectie | `corectie_plus` / `corectie_minus`, doar pe linii fără serie dintr-o recepție confirmată; soldul rămâne în [0, primit]. Minusul marchează `destinatie_nejustificata` (Q15). |
| `fn_mat_terti_fisier_ataseaza(p_cheie, p_proiect, p_sha256, p_nr_pagini)` | scriere | verifică obiectul din `storage.objects` (calea calculată, mimetype PDF, 1 KB – 20 MB). Același sha256 pe proiect → fișierul existent; obiectul poate fi încărcat de alt coleg, pentru că a doua încărcare a aceluiași conținut primește 409. |
| `fn_mat_terti_fisier_pagini(p_cheie, p_fisier, p_versiune, p_nr_pagini, p_motiv)` | scriere (din NULL) / corectie | §3.5 „Numărul de pagini”. |
| `fn_mat_terti_document_creeaza(p_cheie, p_document /* forma creeaza */, p_legaturi)` | scriere | documentul + legăturile lui, într-un apel (tot așa se face și reînnoirea unui buletin); `document_existent` la duplicat. |
| `fn_mat_terti_document_leaga` / `_dezleaga` / `_corecteaza` / `_inlocuieste` / `_retrage` (fiecare cu versiunea așteptată a documentului) | după tabelul „Dreptul pe fiecare operație de document” (§3.5) | CAS pe document(e), istoric, reverificarea obligațiilor fiecărei ținte afectate înainte de COMMIT. |
| `fn_mat_terti_iesire(p_cheie, p_proiect, p_tip, p_data, p_linii, p_document, p_destinatar, p_motiv)` | scriere | ieșiri pe cel mult 500 de linii din același proiect, într-o tranzacție. Cantitatea ≤ sold; la o linie cu serie, doar bucata întreagă. Documentul obligatoriu (`p_document` în una dintre cele două forme din §3.5: reutilizare cu versiune așteptată sau creare), legat atomic de operație: `pv_predare_beneficiar` la predat, `aviz_retur` la retur. La montat depinde de Q3, care se decide înainte de PR 1 (§12). |
| `fn_mat_terti_iesire_anuleaza(p_cheie, p_operatie, p_motiv)` | corectie | anulează **întreaga** operație de ieșire: `storno` pe fiecare mișcare, soldul revine. Dacă între timp o linie cu aceeași serie a reintrat în stocul activ (altă recepție), refuz `serie_duplicat`: se rezolvă întâi cealaltă. Documentele ieșirii rămân legate, ca istoric. Nu există anulare parțială: se anulează și se refac. |
| `fn_mat_terti_ctc_verifica(p_cheie, p_tinta_tip, p_tinta_id, p_amprenta_asteptata, p_rezultat, p_observatii)` | verificare_ctc | adaugă o verificare doar dacă amprenta curentă = cea așteptată (§3.8). |
| `fn_mat_terti_operatie_stare(p_cheie)` | doar autorul cheii | `{exista, tip_operatie, creat_la}` (§3.7). |

**Ordinea lock-urilor (L06), aceeași pe toate căile și scrisă în comentariul fiecărui RPC**:
1. `pg_advisory_xact_lock(hashtextextended('mat_terti|op|' || p_cheie, 0))`: cheia operației; dacă cheia există deja, se întoarce rezultatul
   salvat (§3.7);
2. `pg_advisory_xact_lock(hashtextextended('mat_terti|proiect|' || proiect, 0))`. Proiectul se ia din parametru sau, pentru un id, dintr-o
   citire fără lock a rândului; după lock se recitește și se verifică că proiectul e același (e oricum înghețat);
3. rândurile atinse, `FOR UPDATE`, în ordinea recepții → documente → poziții, fiecare grup ORDER BY id.

Toate scrierile unui proiect trec prin pasul 2, deci mulțimea legăturilor unui document, soldurile și stările nu se pot schimba între
descoperire și verificare. Lock-urile pe rânduri de la pasul 3 apără doar de căi neprevăzute. Lock-ul FK implicit (`FOR KEY SHARE` pe
`executie_proiecte`) e același pe toate căile. Testele de concurență (chat, pe clonă, două sesiuni reale cu barieră):
* confirmare ↔ dezlegarea avizului;
* retragere ↔ legare;
* două ieșiri pe aceeași linie;
* ieșire ↔ anulare de recepție;
* anularea unei ieșiri ↔ o recepție nouă cu aceeași serie;
* două salvări de ciornă pe aceeași versiune.

**Erorile** au coduri stabile, pe care ecranul le traduce în mesaje: `drept` (42501, mesaj generic), `conflict_versiune`, `cheie_refolosita`,
`conflict_amprenta`, `cantitate_insuficienta`, `document_lipsa`, `document_obligatoriu`, `document_alt_proiect`, `receptie_cu_miscari`,
`serie_duplicat`, `plafon_linii`, `pagini_invalide`.

## 4. Fluxurile

### 4.1 Recepția (magazia de șantier)

1. Pe fila „Materiale terți” din Magazie, utilizatorul alege proiectul (doar cele cu drept de scriere) → „Recepție nouă”.
2. Completează antetul: proveniența, terțul, **cine plătește**, documentul (tip, număr, dată), data recepției, locul. Apoi liniile: categoria,
   denumirea, codul, cantitatea, UM și seria, dacă o știe. La o categorie cu serie și cantitatea N, ecranul propune N rânduri.
3. Salvează ciorna; la peste 500 de linii, pe loturi. Încarcă avizul (obligatoriu) și, dacă le are, certificatele / declarațiile / buletinele:
   la nivelul recepției sau pe linie.
4. „Confirmă recepția”: stocul apare pe proiect. Lipsurile (certificat, buletin, serie) rămân pe listă (§3.9). Recepția nu se blochează din
   cauza lor: le închide CTC-ul până la predarea cărții.

Stările: `ciorna → confirmata`, `ciorna → anulata`, `confirmata → anulata` (doar fără mișcări în afara intrării). Nicio altă tranziție,
nicio ștergere.

### 4.2 Ieșirile la final (valoare zero)

* **Montat în lucrare** (`iesire_montat`): după Q3.
* **Predat beneficiarului** (`iesire_predat`): cu PV de predare-primire încărcat și legat de operație.
* **Returnat** (`iesire_retur`): cu aviz de retur către terț. Avizul îl emite cine îl emite azi; ERP-ul doar îl atașează, fără serie nouă de
  aviz Gazpet.
* **Ieșire greșită**: se anulează întreaga operație (`fn_mat_terti_iesire_anuleaza`, dreptul `corectie`, motiv), apoi se reface.

O ieșire se face pe mai multe linii deodată: un PV acoperă tot ce s-a predat. La sold 0, linia devine „închisă” și dispare din lista
implicită; filtrul „și închise” o arată, cu tot istoricul.

### 4.3 Recepția lucrării: trei indicatori, nu unul

| Indicator | Ce numără | De ce |
|---|---|---|
| **Stoc rămas** | liniile cu sold > 0 | materialul fizic încă în custodia noastră |
| **Destinație nejustificată** | liniile cu `destinatie_nejustificata` (sold scăzut prin corecție, nu prin montat / predat / retur) | soldul 0 obținut prin corecție nu dovedește unde a ajuns materialul |
| **Dosar incomplet** | liniile neanulate cu lipsuri, **inclusiv cele închise** | cartea tehnică are nevoie de documente și după predare |

* Indicatorii apar în fila Magazie (pe proiect), în antetul secțiunii din cartea tehnică și în raportul financiar.
* Când contractul are data recepției la terminare și oricare indicator ≠ 0, rândul e marcat roșu.
* Pe fiecare indicator se vede lista liniilor: categoria, terțul, documentul de intrare, soldul, lipsurile.
* Avertisment sau blocare = Q4; oricare ar fi răspunsul, se aplică pe toate cele trei ecrane. Blocarea ar atinge `ctc_carti` (politicile vechi
  F1), deci ar fi o felie separată.

## 5. Cartea tehnică (CTC)

### 5.1 Secțiunea

* În `CtcCarteDetaliu`, după ultima poziție a categoriei „Certificate materiale + PVRC” din **cartea respectivă**: cea cu `ordine` maximă
  dintre rândurile acelei categorii, căutată după textul categoriei. Template-ul e editabil, deci nu se folosește un număr fix.
* Dacă cartea nu are categoria (template schimbat), secțiunea vine la sfârșitul cărții, cu mențiunea „categoria «Certificate materiale» lipsește
  din template”.
* Secțiunea e doar citire și se construiește din `v_mat_terti_carte`: câte un grup pe categorie de material (titlul =
  `mat_terti_categorii.denumire_carte`), doar categoriile cu recepții neanulate pe proiect.
* Fiecare grup arată liniile, documentele (deschise prin URL semnat), lipsurile și verificarea (conform / neconform / neverificat, §3.8).
  Butoanele „Conform” / „Neconform” apar celor cu `verificare_ctc`.

### 5.2 Fără încărcare dublă

CTC nu încarcă și nu copiază fișiere. Un document lipsă se încarcă din Magazie, de oricine are drept de scriere (și de un responsabil CTC care
are și cheia `magazie`), sau i se cere magaziei.

### 5.3 Borderou și ZIP — un manifest comun

* `src/ctc/ctcTertiManifest.js` (nou) construiește lista **o singură dată**, din rândurile `v_mat_terti_carte`. Borderoul (`ctcExport.js`) și
  ZIP-ul o folosesc pe aceeași (L19).
* Ordinea:
  1. categoriile, după `mat_terti_categorii.ordine`;
  2. în fiecare categorie, recepțiile după (`data_receptie`, `id`);
  3. pentru fiecare recepție: documentele de intrare (aviz / PV), certificatele / declarațiile de la nivelul recepției, apoi documentele
     liniilor, după (`nr_crt_document`, `id`), cu buletinele după certificate;
  4. la final, documentele ieșirilor categoriei (PV predare, aviz retur), după (`data_miscare`, operație).
* **Deduplicare (pe document, în borderou)**: un document apare o singură dată pe categorie, la prima apariție în ordinea de mai sus. Un
  document care acoperă linii din două categorii apare în fiecare.
* **Fișierele (pe fișier, în ZIP și la paginare)**:
  * se alege includerea unică a fișierului, fără extragerea intervalelor: ZIP-ul conține **fiecare fișier o singură dată** în toată secțiunea,
    numit `MT-<nnn>.pdf` în ordinea primei apariții;
  * paginile din borderou se numără **pe fișier**: un fișier ocupă `nr_pagini` pagini o singură dată, la prima apariție;
  * fiecare rând de document din borderou spune în ce fișier stă și la ce pagini (`MT-003.pdf, pp. 3–4`), sau „tot fișierul”;
  * un aviz (pp. 1–2) și o declarație (pp. 3–4) din același PDF dau deci 4 pagini și un singur fișier în ZIP.
* **Paginile necunoscute**: un fișier cu `nr_pagini` NULL întrerupe numerotarea paginilor din borderou de la el încolo, cu mențiunea „pagini
  necunoscute” și „EXPORT INCOMPLET”. Ecranul trimite la completarea numărului (§3.5).
* **Starea exportului**: borderoul și ZIP-ul poartă mențiunea **„EXPORT INCOMPLET”**, cu motivul, dacă:
  * citirea pică;
  * apelantul nu are drept de citire pe materialele proiectului (`fn_mat_terti_pot`);
  * un fișier nu se poate descărca;
  * lipsesc paginile.

  Secțiunea nu se omite niciodată în tăcere.
* **Ce intră**: implicit (Q16 A) tot ce e activ; documentele neverificate sau neconforme apar marcate ca atare. La Q16 B (doar „conform”)
  filtrul se aplică **pe fișier**, pentru că ZIP-ul conține fișiere întregi:
  * eligibilitatea se ia din vederea `v_mat_terti_fisiere_export` (security_invoker): un rând pe fișier, cu `eligibil_doar_conform`
    calculat peste **toate** documentele active ale fișierului, inclusiv cele nelegate sau legate în altă categorie, plus `motive` (lista
    documentelor neconforme / neverificate, cu tipul și numărul). Manifestul consumă acest rezultat; nu îl recalculează din rândurile
    cărții. Testul cuprinde un document activ nelegat, neverificat, care face fișierul neeligibil;
  * un fișier intră în ZIP doar dacă e eligibil;
  * **orice** fișier exclus (mixt sau numai cu documente neconforme / neverificate) primește în borderou, în locul primei lui apariții, un rând
    „omis: <documentele categoriei din el> — motiv: <motive>”. O categorie cu toate fișierele excluse apare doar cu aceste rânduri, nu dispare;
  * fișierele omise **nu consumă pagini** în numerotarea exportului și nu apar ca fișiere livrate (fără nume `MT-<nnn>`);
  * orice omisiune pune „EXPORT INCOMPLET” pe borderou și pe ZIP;
  * nimic exclus nu ajunge fizic în ZIP fără rândul care îi explică starea.

  Extragerea intervalelor de pagini în PDF-uri separate nu face parte din această lucrare.

### 5.4 Cărțile existente, toate proiectele și drepturile

* **Cărțile existente** văd automat secțiunea (citire prin `proiect_id`), fără migrare de date și fără „Completează din template”. Regula nu
  depinde de profilul cărții; template-urile și profilurile nu se schimbă.
* **Cele două sisteme de drept ale CTC**:
  * cartea (F1) se vede cu steagul `profiles.can_access_ctc`;
  * materialele terților se citesc cu cheia `ctc` (sau `magazie`) + accesul pe proiect.

  | Cont | Ce vede |
  |---|---|
  | steag + cheie | cartea și secțiunea |
  | doar steag | cartea, iar secțiunea afișează „Nu aveți drept pe materialele terților: cereți cheia CTC” (din `fn_mat_terti_pot`), nu „fără materiale”; exportul poartă „EXPORT INCOMPLET” |
  | doar cheie | nu ajunge la carte (F1), dar vede materialele din fila Magazie, dacă are și `magazie` |
  | proiect restrâns | doar proiectele lui |

  Testele de ecran (vitest) și de BD acoperă toate combinațiile. Alinierea conturilor CTC = Q13: e o acordare de drepturi, deci o face
  owner-ul, nu o migrare.
* **Legătura cu feliile CTC viitoare**: S8 (PVRC pe unitate, pe categorii de material) și S12 (certificatele pe șarjă) pot citi aceleași
  vederi; nu e nevoie de o a doua evidență.

## 6. Vizibilitatea pe rol

| Cine | Unde | Ce vede / face | Cheia (existentă) |
|---|---|---|---|
| Magazia de șantier | Magazie → fila nouă „Materiale terți” | stocul pe proiectele lui, recepții, documente, ieșiri | `magazie` (editor / admin scriu, admin corectează; viewer doar citește) + accesul pe proiect din Execuție |
| CTC | Cartea tehnică → secțiunea „Materiale de la terți” | documentele, ce lipsește, verificarea conform / neconform | `ctc` + accesul pe proiect (+ steagul vechi pentru carte, §5.4) |
| Financiar | Financiar → fila nouă „Materiale de la terți” | raportul pe proiect / terț / categorie, cantități, valoare 0, cei trei indicatori; doar citire | `fn_mat_terti_financiar()` (§3.1) |
| Owner | peste tot | tot | `is_owner` |

Fila nouă din Financiar se arată după predicatul exportat `areFinanciarComplet` (§3.1), nu după lista de taburi.

## 7. Raportul financiar „Materiale de la terți”

* **Filtre**: proiect, terț, categorie, stare (în stoc / parțial / închis / anulat), perioadă de recepție.
* **Coloane**:
  * proiect; terț (proveniență, cine plătește); documentul de intrare (tip, număr, dată);
  * categorie, denumire, serie, UM;
  * primit, ieșit (montat / predat / returnat), corecții, rămas;
  * **valoare 0,00 lei**;
  * lipsuri.
* **Totaluri** doar pe cantități și UM, fără sumă în lei. Titlul spune explicit: „Bunuri ale terților — nu fac parte din stocul Gazpet”.
* **Cei trei indicatori** de la §4.3, pe proiect.
* **Evidența veche**: un rând de semnalare „X bucăți «beneficiar» în evidența veche a Magaziei (în afara acestui raport)”, numărat din
  `magazie_bucati` cu `provenienta = 'beneficiar' AND tip_cod IS NULL`. E citire directă a clientului, sub politicile existente (rândurile din
  afara registrului se văd: `magbuc_sel` + `magbuc_izo_client_sel`), fără funcție sau vedere nouă peste registru. Leagă raportul de Q14.
* **Export** XLSX (`xlsx-js-style`, deja în proiect). Citirea paginează keyset pe `(proiect_id, id)` până la pagina goală (plafonul PostgREST
  de 1000 de rânduri, L23).
* **Țeava / curbele de la beneficiar** din registrul Izometriei nu intră aici: conturile financiare nu le văd (`magbuc_izo_client_sel` cere
  atribuire în Izometrie), iar o citire DEFINER ar înroși poarta E2. Includerea lor = Q9.

## 8. Datele existente și calea veche

* **Țeava și curbele de la beneficiar** (registrul Izometriei, ~4.300 de bucăți) rămân unde sunt.
* **Alte bucăți „beneficiar” din `magazie_bucati`** (în afara registrului, `tip_cod IS NULL`, primite prin `ReceptieBucatiModal` pe proiecte
  fără Izometrie): numărul nu se cunoaște. Interogarea de previzualizare (doar citire) pentru chat:
  ```sql
  SELECT b.proiect_id, b.tip_material_id, t.nume, count(*) AS bucati, sum(b.cantitate) AS cantitate, b.um,
         count(*) FILTER (WHERE b.stare IN ('montata','consumata','retur')) AS iesite
    FROM public.magazie_bucati b JOIN public.magazie_tipuri_material t ON t.id = b.tip_material_id
   WHERE b.provenienta = 'beneficiar' AND b.tip_cod IS NULL
   GROUP BY 1,2,3,6 ORDER BY 1,2;
  ```
  Istoric (Q8): A rămân, B se importă (felie separată, previzualizare → „da”).
* **Calea veche pentru recepțiile viitoare** (Q14, se decide înainte de PR 2). `ReceptieBucatiModal` permite azi un INSERT direct
  `beneficiar` pe proiectele fără Izometrie, iar bonurile de consum exclud beneficiarul doar pe proiectele protejate
  (`ConsumuriBonuriTab.jsx:133`). Variante:
  * **A**: în PR 2, modalul nu mai oferă „beneficiar” pentru alte tipuri decât țeava / curbele (trimite spre fila nouă). Tot în PR 2, fila
    nouă semnalează pe proiect ce intră totuși pe calea veche; aceeași semnalare apare apoi în raportul financiar (PR 4, §7). Impunerea e doar
    în ecran: un client vechi sau un INSERT direct pot ocoli modalul, iar semnalarea e plasa de control (risc declarat, §10).
  * **B**: A + impunerea în BD (o regulă pe `magazie_bucati` = atingere sigură a porților, deci ritual), felie separată.
  * **C**: coexistența rămâne (doar mesaj).

  Recomandarea mea: A acum, B după ce Q8 e lămurit.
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

Total: 16 rânduri, plus avizul legat de recepție. În cartea proiectului, CTC ar vedea 7 grupuri (AMC, traductoare, regulatoare și siguranță,
contoare, senzori, echipamente electrice, tuburi), cu lipsurile pe fiecare linie.

**Observație pentru owner (Q10):** avizul are **Gazpet ca client**. Nu e clar dacă e material al beneficiarului / subcontractorului (intră
aici, valoare 0) sau o achiziție Gazpet (intră prin Achiziții, cu cost). Regula propusă: **dacă Gazpet primește factura, e achiziție, nu terț.**
Q10 se decide **înainte de PR 1**, pentru că fixează modelul. Spec-ul e scris pentru Q10 A: bunuri ale altora, fără valoare, fără opțiunea
„plătește Gazpet”. Dacă owner-ul alege B, modelul (proprietatea, tratamentul valoric, relația cu Achizițiile) se respecifică înaintea
migrării; nu se adaugă peste.

## 10. Riscuri și limite

| Risc | Măsura |
|---|---|
| Aceeași aparatură recepționată de două ori | index unic pe document (§3.3) + pe serie în stocul activ (§3.4). Seria „T.B.A.” rămâne NULL și nu e prinsă până la completare; lista „serie lipsă” o arată. |
| Material cumpărat de Gazpet trecut la terți (cost pierdut din lucrare) | câmpul obligatoriu „cine plătește” (fără opțiunea Gazpet) + Q10 + raportul financiar le arată separat, ca să le vadă contabilitatea |
| Calea veche (`ReceptieBucatiModal` „beneficiar”) | Q14 + semnalarea din raportul financiar (§7, §8) |
| Magazionerul de șantier nu are cheia `magazie` (azi Magazie merge pe steaguri) | Q5; până la acordare, fila e vizibilă doar celor cu cheia. Acordarea e a owner-ului. |
| Conturile CTC doar pe steagul vechi | mesajul „fără drept” + „EXPORT INCOMPLET” (§5.4) + Q13 |
| Etalonare expirată / necunoscută la predare | codurile din §3.9, evaluate și la data ieșirii |
| Sold 0 obținut prin corecții | indicatorul „destinație nejustificată” (§4.3) + Q15 |
| Fișiere orfane în bucket | fără ștergere automată; doar o unealtă cu dovadă |
| sha256 declarat de client | formă, cale, mărime și eTag verificate de server; bucket doar INSERT; verificarea conținutului = felie opțională |
| Politici vechi pe `storage.objects` | preflight pe lista revizuită, fixată din producție (§3.5, §14 pct. 6) |
| Atingerea porților Izometriei | formele verificate cu detectorul (D1); detectorul + CI pe fiecare PR-BD |
| Serializarea pe proiect | volumul pe proiect e mic (zeci–sute de operații); o recepție de 5.000 de linii ține lock-ul câteva secunde, acceptabil. Plafonul de timp al migrărilor / RPC-urilor se fixează la implementare. |

## 11. Împărțirea în PR-uri (ordinea de livrare)

| # | PR | Conținut | Decizii înainte | Între timp (ce merge până la PR-ul următor) | Efort (zile de lucru, cu 2–3 runde de review) |
|---|---|---|---|---|---|
| 0 | **acesta** | specificația | — | nimic nou | — |
| 1 | PR-BD 1 „recepție + documente” (o migrare + revenire) | toate tabelele din §3 (și `mat_terti_istoric`); funcțiile `drept`, `financiar`, `pot`, `cheie`, `cale_proiect`, `acopera`, `lipsuri`, `amprenta_*`, starea derivată; bucket + politici + preflight; toate RPC-urile din §3.11, **inclusiv ieșirile și anularea lor** (modelul e decis prin Q3); vederile din §3.10. JS: predicatul `areFinanciarComplet` exportat + testul de paritate. Teste PGlite (NOSUPERUSER, conturi non-owner pe matricea din §3.1, mutanți, invariantul soldului, revenire) + script de concurență pentru clonă (§3.11). Revenirea cu declarația `IZO_PORTI` (D1). | Q1, Q2, Q3, Q5, Q6, Q7, **Q10**, Q12, Q15; răspunsurile din §14 | niciun ecran nu folosește tabelele; ce e vechi merge neschimbat | 5–6 |
| 2 | PR-ecran 1 Magazie | fila „Materiale terți”: stocul pe proiect (lipsuri, cei trei indicatori și avertismentul după Q4, filtre, închise), recepția (antet + linii, loturi, ciornă, confirmare), fișiere / documente (încărcare, roluri, legare, corectare, înlocuire, reînnoire, pagini), completarea seriilor, ieșirile și anularea lor, fișa liniei. **Calea veche, după Q14 A, în același PR**: modalul trimite spre fila nouă **și** fila nouă semnalează pe proiect „X bucăți «beneficiar» în evidența veche”. Componenta de avertisment și cea de semnalare sunt comune (`src/magazie/mtIndicatori.jsx`), refolosite în PR 3–4 (L19). | PR 1 aplicat; Q4, Q14 | Magazia are fluxul complet și semnalarea căii vechi; CTC și Financiarul nu văd încă nimic (fără secțiune / filă, nu o filă goală) | 3–4 |
| 3 | PR-ecran 2 CTC | secțiunea din `CtcCarteDetaliu` cu avertismentul comun, verificare conform / neconform cu amprenta afișată, manifestul comun + borderou + ZIP (§5.3), mesajele de drept (§5.4) | PR 1 aplicat, PR 2 îmbinat (componenta comună); Q4, Q13, Q16 | Financiarul nu vede încă | 2–3 |
| 4 | PR-ecran 3 Financiar | fila „Materiale de la terți”, export XLSX, indicatorii și semnalarea evidenței vechi cu componentele comune | PR 1 aplicat, PR 2 îmbinat; Q4 | — | 1–2 |
| 5 | opțional | importul bucăților vechi (Q8 B), impunerea în BD pe calea veche (Q14 B, ritualul porților), țeava de la beneficiar în raport (Q9 B, ritualul porților), blocarea predării cărții (Q4 B), verificarea sha256 pe server, transferul între proiecte (Q11 B), legarea de registrul AMC (Q2 B) | deciziile owner-ului | — | 1–3 fiecare |

Total pentru PR 1–4: ~11–15 zile de lucru.
* Toate funcțiile BD vin în PR 1, ca niciun PR ulterior să nu rescrie o funcție deja aplicată. Q3 (montat) se decide înainte de PR 1, pentru
  că schimbă modelul.
* PR 1 conține migrarea: o aplică chat-ul, după review și „da”-ul owner-ului.
* Merge-ul PR-urilor de ecran vine după aplicarea migrării.
* Numărul migrării se alege la scriere, după `git ls-tree` pe toate branch-urile din origin.
* Concurența cu două sesiuni reale o rulează chat-ul pe clonă.
* Pe ecrane: vitest + build, apoi o probă Playwright pe TEST-RAZVAN (doar proiectul de test).

## 12. Întrebări deschise pentru owner (A / B)

| # | Înainte de | Întrebare | A | B |
|---|---|---|---|---|
| Q1 | PR 1 | Categoriile din §3.2 | lista e bună așa | modificări (care) |
| Q2 | PR 1 | Aparatele de măsură de la terți | doar aici, cu buletinul și scadența | și în registrul AMC din Logistica (coloană „proprietar”, alerte), felie separată |
| Q3 | PR 1 | „Montat în lucrare” | ieșire definitivă, fără PV separat (PV-ul de recepție al lucrării acoperă) | montat = ieșire care cere și ea un document (PV de montaj / PVLA), cu tipul ales din lista §3.5 |
| Q4 | PR 2 (primul ecran cu indicatori; aceeași regulă în PR 3–4) | Recepția lucrării cu oricare indicator ≠ 0 (§4.3) | avertisment roșu în Magazie, CTC, Financiar | și blocarea marcării cărții „predată” (felie separată) |
| Q5 | PR 1 | Cine scrie recepțiile și ieșirile | cheia `magazie` editor / admin + accesul pe proiect din Execuție | o sub-cheie nouă `magazie.terti` pentru magazionerii de șantier (fără restul Magaziei) |
| Q6 | PR 1 | Financiarul vede | toate proiectele (ca restul Financiarului) | doar proiectele pe care le vede în Execuție |
| Q7 | PR 1 | Terțul | nume tastat + CUI opțional | ales din registrul de parteneri (Ofertare) |
| Q8 | felia 5 | Bucățile „beneficiar” vechi, altele decât țeava / curbele | rămân ca istoric | se importă (previzualizare → „da”) |
| Q9 | felia 5 | Țeava / curbele de la beneficiar în raportul financiar | nu, rămân în Izometrie | da (atinge porțile Izometriei) |
| Q10 | PR 1 (fixează modelul) | Material cu factura pe Gazpet (ca avizul din exemplu) | factura pe Gazpet = achiziție (Achiziții, cu cost), nu terț | tot ce e pentru beneficiar intră la terți, indiferent de factură |
| Q11 | felia 5 | Mutarea între proiecte | nu (retur + recepție nouă) | da, mișcare de transfer |
| Q12 | PR 1 | Formatul documentelor | doar PDF (pozele se transformă automat în PDF) | și imagini păstrate ca atare |
| Q13 | PR 3 | Conturile CTC care au doar steagul vechi `can_access_ctc` | owner-ul le dă cheia `ctc` (lista o pregătește chat-ul) | rămân fără secțiune (mesaj „fără drept”) |
| Q14 | PR 2 | Calea veche „beneficiar” din recepția de bucăți (§8) | modalul trimite spre fila nouă (doar ecran) + semnalare în raport | A + impunere în BD (ritualul porților, felie separată) |
| Q15 | PR 1 | Poate o corecție minus să închidă custodia (lipsă / pierdere)? | da, cu motiv, dar rămâne „destinație nejustificată” până o vede owner-ul / contabilitatea | nu: corecția minus doar până la cantitatea care rămâne de justificat cu montat / predat / retur |
| Q16 | PR 3 | Documentele neverificate / neconforme în export | intră, marcate | intră doar cele „conform”; un PDF care amestecă un document conform cu unul neconform / neverificat se omite întreg, cu mențiune (§5.3) |

## 13. Regulile din review-uri (L01–L25) în acest design

| Regula | Cum e respectată |
|---|---|
| L01 | CAS pe versiunea agregatului (recepție + linii, §3.3), pe document și pe linie; lock-urile înaintea verificărilor (§3.11) |
| L02 | antet + linii într-un RPC; mișcare + sold + jurnal în aceeași tranzacție; document + legături, înlocuire + mutarea legăturilor, ieșire + document: atomic |
| L03 | rezultatul se scrie doar pe versiunea citită; verificarea CTC legată de amprenta conținutului, neactuală la orice schimbare (§3.8) |
| L04 | cheie UUID pe intenție + `hash_cerere`; aceeași cheie cu alt hash = refuz (§3.7) |
| L05 | timeout / 5xx = necunoscut; reîncercare cu aceeași cheie, reconciliere din jurnal; fișierul încărcat nu se șterge |
| L06 | cheia operației → lock pe proiect → rânduri (recepții, documente, poziții, ORDER BY id), pe toate căile (§3.11) |
| L07 | clienții doar SELECT; trigger-e cu marcaj + `current_user` refuză scrierile din afara RPC-urilor; politicile Storage cu `bucket_id` în fiecare expresie; preflight pe politicile vechi |
| L08 | `auth.uid()`; autor / momente / proiect puse de server și înghețate |
| L09 | dreptul pe proiectul fiecărui id atins (recepție, linie, document, fișier, legătură, operație, cale Storage); refuz generic; teste cu conturi non-owner |
| L10 | n/a (fără secrete) |
| L11–L13 | n/a: fără extragere automată. OCR-ul avizului nu e în această lucrare, iar orice cifră citită automat ar cere confirmarea omului. |
| L14 | migrarea într-o tranzacție, cu postcondiții și preflight; revenire cu LOCK + refuz dacă există date; apply → rollback → re-apply pe clonă |
| L15 | livrarea cu amprenta globală L15 v2; declarația `IZO_PORTI` la revenire (D1) |
| L16 | indexuri unice parțiale pe cheia canonică completă (§3.3–§3.6); aceeași funcție de cheie în validare și ecran |
| L17 | datele în Europe/Bucharest; cantitățile numeric(14,3), fără reparsare din text; ieșirea în UM-ul liniei |
| L18 | eroare ≠ listă goală ≠ „fără drept” (`fn_mat_terti_pot`); NULL la etalonare = necunoscut; „EXPORT INCOMPLET” în loc de omitere |
| L19 | o definiție pentru drept, financiar, cheie, cale, acoperire, lipsuri, amprente, sold, stare derivată, manifestul exportului; paritate `fn_mat_terti_financiar` ↔ `areFinanciarComplet` |
| L20 | testele acoperă căile legitime (recepție pe loturi, ieșire, anulare, înlocuire) și refuzurile (document obligatoriu, serie dublă, recepție cu mișcări, alt proiect) |
| L21, L22 | n/a (fără AI) |
| L23 | listele, raportul și manifestul paginează keyset până la pagina goală |
| L24 | token de generație + id-ul proiectului în fiecare încărcare de ecran; cheia de intenție creată înaintea primului `await` |
| L25 | PGlite NOSUPERUSER cu FK / CHECK reale; matricea de conturi non-owner; concurența cu două sesiuni pe clonă (chat), cazurile din §3.11 |

## 14. Ce îi cer chat-ului din BD (doar citire, înainte de PR 1)

1. Interogarea din §8 (bucățile „beneficiar” din afara registrului).
2. Rândurile din `magazie_tipuri_material` (toate coloanele), ca să confirm că nicio categorie nouă nu dublează un tip existent.
3. Coloanele reale din `logistica_amc` (`information_schema.columns`), pentru Q2.
4. Rândurile live ale categoriei „Certificate materiale + PVRC” din `ctc_template_pozitii` (template-ul e editabil, deci seed-ul din repo poate
   fi depășit).
5. Câte conturi au azi cheia `magazie` (pe niveluri), câte au doar steagul `can_manage_stoc`, câte au `can_access_ctc` fără cheia `ctc`
   (pentru Q5 / Q13). Doar numere, fără nume.
6. **Toate** politicile de pe `storage.objects` (`polname`, `polcmd`, `polroles`, `polpermissive`, `pg_get_expr(polqual)`,
   `pg_get_expr(polwithcheck)`), pentru lista revizuită a preflight-ului (§3.5); plus confirmarea că numele de bucket `materiale-terti` e liber.
