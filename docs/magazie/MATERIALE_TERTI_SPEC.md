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
în jurnal pentru reluare) · **v6: deciziile owner-ului din 09.12.2026** (Q1–Q15 = A, inclusiv Q10 A: factura / avizul pe Gazpet =
achiziție; fluxul documentelor de calitate: recepția o înregistrează managerul de proiect / șeful de șantier, CTC e notificat și încarcă
documentele de calitate, materialul fără ele nu poate fi montat / predat, reamintire la 3 zile lucrătoare și raportul owner-ului după încă 7;
§3.12, §4.4, §12) · v6.1: după r6 (NO-GO, 2 P1 + 6 P2, toate preluate: schimbarea categoriei / catalogului reverifică liniile montate,
atașarea fișierului pe `scriere_calitate`, livrarea pe cont cu recuperare și rolurile neservite, calendarul suspendă doar treptele
temporizate, alerta globală unică pe zi, ținta linkului după regula rutelor, monitorizarea pe episod, testul de concurență în ambele ordini) · v6.2: după r7 (GO cu condiții, 2 P2 preluate: recuperarea pe cont
cu o singură treaptă pe evaluare, restanțele inferioare ale rolului stinse prin escaladare) · v6.3: după r8 (GO cu condiții, 1 P2
preluat: ramura suprimată stinge restanțele rolului prin livrarea anterioară, cu dovada păstrată).

## 0. Scop și decizia owner-ului

Azi ERP-ul ține ca „material de la beneficiar” doar țeava și curbele (registrul Izometriei din `magazie_bucati`). Restul materialelor primite
de la beneficiar sau de la subcontractori, care ajung în cartea tehnică (aparatură, traductoare, manometre, regulatoare, contoare, grupuri
generatoare, tuburi etc.), nu au loc în ERP. Decizia owner-ului (09.12.2026):

1. le văd **magazia de șantier, CTC și financiarul**;
2. intră cu **valoare zero** (sunt bunuri ale altcuiva, nu stoc Gazpet);
3. **ies la final** din stoc și **dispar din evidența activă** (fără ștergere: istoricul rămâne);
4. regula se aplică la **toate proiectele**;
5. întâi specificația (acest document), apoi implementarea, pe PR-uri mici.

Deciziile din 09.12.2026 (după v5), reguli ale acestui document:

6. **un material cu factura sau avizul emis către Gazpet ca client e achiziție** (Achiziții, cu cost) și **nu intră aici** (Q10 A, §9);
7. **recepția la șantier o înregistrează managerul de proiect sau șeful de șantier** (cine primește fizic marfa), în Magazie, cu avizul / PV-ul
   de primire și proveniența;
8. **CTC primește automat o notificare** „recepție fără documente de calitate” și **cere și încarcă** documentele de calitate la aceeași
   recepție;
9. **un material de terț fără documente de calitate nu poate fi trecut „montat în lucrare” sau „predat”**; starea „documente lipsă” se vede
   în Magazie, la CTC și în cartea tehnică;
10. **reamintire** către CTC + managerul de proiect după **3 zile lucrătoare**; după **încă 7 zile lucrătoare** recepția intră în
    **raportul owner-ului**.

Cazul care a pornit discuția: un aviz de însoțire primit la un nod tehnologic al Lotului 1 (12.2026), cu 10 linii (traductoare, manometre,
regulatoare, un contor G6, un grup generator etc.). Avizul are **Gazpet ca client**, deci, după decizia 6, e o achiziție și **nu** intră în
această evidență. A rămas exemplul „de ce NU intră aici” (§9).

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
| Notificările din aplicație | `public.notifications` (`profile_id`, `type`, `modul`, `title`, `message`, `link_to`, `read_at`); clopoțelul din `src/App.jsx:503-564` (click = citit + navigare la `link_to`); scrise din BD de alertele polițelor (`20261205a:637-685`, rezervare cu dedup în jurnal + INSERT în aceeași instrucțiune) | **mecanismul reutilizat** pentru notificările de calitate (§3.12), fără canal nou. `notifications_modul_check` acceptă o listă fixă (`general`, `Logistică`, `Pontaj`, `Execuție`, `Financiar`, …, fără `Magazie` / `CTC`), deci folosim `Execuție`. Pe tabel există cel puțin un trigger de rutare (`trg_notificari_ruteaza_ofertare`, `20260930e:7`). |
| Zilele lucrătoare | `fn_upa_zi_lucratoare(date)` (luni–vineri, fără sărbătorile legale din `calendar_days`) și `fn_upa_calendar_lipsa(an)` (câte sărbători lipsesc din calendar), `20270101a:346-365` | definiția unică reutilizată pentru „3 + 7 zile lucrătoare” (§3.12); un an cu calendarul incomplet nu se numără. |
| Raportul owner-ului | Administrator → Alerte (`src/adminAlerte.js:4-20`, `SURSE_ADMIN`, surse `ownerOnly`) | locul unde intră recepțiile cu documentele de calitate restante de peste 10 zile lucrătoare (§3.12). |
| Managerul de proiect / șeful de șantier | `executie_proiecte.mp_employee_id` (`20270106a:33, 108`), `executie_proiecte.sef_santier_employee_id` (`20261017a:55`); contul = `profiles.employee_id` | destinatarii „MP” ai reamintirilor (§3.12). |
| Restricția pe proiect a unui cont oarecare | `fn_executie_acces_nerestrans_cont(uuid)`, `fn_executie_acces_lista_cont(uuid, bool)` (`20261209a:722-735`, fără EXECUTE pentru clienți, `:875-876`) | variantele pe cont ale `fn_executie_proiect_permis`, folosite la alegerea destinatarilor (fără JWT în cron). |

## 2. Deciziile de design (recomandările mele, cu motivul)

**D1. Tabele noi, separate (`mat_terti_*`), nu `magazie_bucati`, nu `stocuri`, nu `logistica_amc`.**
* `magazie_bucati`: o proveniență nouă (CHECK), coloanele pentru terț / etalonare și orice funcție nouă de citire ar intra în perimetrul
  porților: ritual, poarta E3 roșie la orice coloană nouă și închiderea citirilor E2. Registrul e făcut pentru bucăți de țeavă (serie, șarjă,
  lungime, tronson); gărzile și scriitorii lui dedicați nu se potrivesc unui contor G6 sau la 100 m de tub gofrat.
* `stocuri`: e stocul **valoric** Gazpet (cost mediu ponderat, consumuri, transferuri). Owner-ul a cerut ca terții să nu se amestece în stocul
  Gazpet. O coloană de proveniență acolo ar obliga fiecare raport existent să o filtreze; o singură omisiune = valoare greșită.
* `logistica_amc`: e registrul aparatelor Gazpet folosite la lucru (alerte de reverificare, cheia `logistica`). Un manometru montat definitiv
  în stația beneficiarului nu e aparatul nostru de măsură. Datele de etalonare ale aparaturii terților stau pe buletinul lor (§3.5, §3.9).
  Q2 A (decis 09.12): fără legare de registrul AMC.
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
sau în valoarea stocului din Magazie. Calea veche prin care un material „beneficiar” încă poate intra în `magazie_bucati`: Q14 A (§8).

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
  conturilor = Q13 A (owner-ul dă cheia `ctc`).

**D5. Stocul se ține pe proiect.** Magazia de șantier = proiectul; șantierul vine din `executie_proiecte.site_id`. Locul se ține ca text
opțional („loc de depozitare”). Fără depozite: `logistica_depozite` e în perimetrul porților E4b. Transferul între proiecte: nu (Q11 A, retur + recepție nouă).

**D6. Toate scrierile trec prin RPC-uri `SECURITY DEFINER`, serializate pe proiect.** Clienții au doar SELECT, sub RLS. Fiecare RPC:
* primește o cheie de intenție (UUID), înregistrată în jurnalul de operații;
* ia întâi un lock consultativ pe proiect. Toate scrierile unui proiect se fac una după alta: volumul (zeci–sute de operații pe proiect)
  permite asta, iar ordinea lock-urilor devine trivială (§3.11).

**D7. Documentele de calitate au un responsabil și un termen (decizia owner-ului, 09.12.2026).**
* Recepția (antet, linii, avizul / PV-ul) o face magazia de șantier: managerul de proiect sau șeful de șantier, pe cheia `magazie` (§3.1).
* Documentele de calitate (certificat, declarație de conformitate, certificat 3.1, buletin metrologic / certificat de etalonare, fișă tehnică)
  le poate încărca și CTC, pe cheia `ctc`, la aceeași recepție (acțiunea `scriere_calitate`, §3.1). Nu se copiază nimic în cartea tehnică:
  documentul încărcat de CTC e în aceleași tabele `mat_terti_*` (D4).
* Lipsa lor are o singură definiție (`fn_mat_terti_calitate_lipsa`, §3.12), care decide trei lucruri: notificarea / reamintirea, blocarea
  ieșirilor „montat” / „predat” și starea „documente lipsă” din cele trei ecrane.
* Notificările merg prin `public.notifications` (clopoțelul existent); raportul owner-ului = Administrator → Alerte. Fără mail, SMS sau canal
  nou.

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
  | `fn_mat_terti_drept_cont`, `fn_mat_terti_financiar_cont`, `fn_mat_terti_ruta_permisa`, `fn_mat_terti_destinatari`, `fn_mat_terti_calitate_sincronizeaza`, `fn_mat_terti_calitate_ruleaza` | DEFINER | **nu** (nici `service_role`) | interne: definiția dreptului pe un cont oarecare (altfel ar fi un oracol pe drepturile altora), alegerea destinatarilor și notificările (§3.12); le cheamă doar RPC-urile DEFINER și jobul pg_cron |
  | `fn_mat_terti_notificari_comuta` | DEFINER | da | doar owner-ul (verificat în corp, §3.12) |
  | `fn_mat_terti_cheie`, `fn_mat_terti_cale_proiect` | IMMUTABLE, fără citiri | da | coloane generate / politici Storage |
  | `fn_mat_terti_acopera`, `_lipsuri`, `_calitate_lipsa`, `_data_evaluare`, `_stare`, `_amprenta_*`, `_obligatii`, `_doc_confirmat`, `_dosar_incomplet` | **INVOKER** | da | apelate din vederi. Citesc doar prin RLS-ul apelantului, deci nu pot scoate nimic ce apelantul nu vede deja. RPC-urile DEFINER le cheamă cu drepturile proprietarului, după verificarea dreptului |
* vederile sunt `WITH (security_invoker = on)`;
* identitatea vine din `auth.uid()`; NULL = refuz. Coloanele de autor / moment / proiect le scrie serverul și sunt înghețate (L08);
* `proiect_id`, `receptie_id` și legăturile spre părinte sunt înghețate după inserare (gardă BEFORE UPDATE). Nimic nu se mută între recepții
  sau proiecte.

### 3.1 Dreptul — o singură definiție (L19)

Definiția unică e pe cont: `fn_mat_terti_drept_cont(p_cont uuid, p_proiect bigint, p_actiune text) RETURNS boolean` (STABLE, DEFINER,
**fără** EXECUTE pentru clienți). Restricția pe proiect se ia din variantele pe cont ale Execuției (`fn_executie_acces_nerestrans_cont`,
`fn_executie_acces_lista_cont`), cu aceeași regulă ca `fn_executie_proiect_permis`. Pentru apelant:
`fn_mat_terti_drept(p_proiect bigint, p_actiune text)` = `fn_mat_terti_drept_cont(auth.uid(), p_proiect, p_actiune)` (STABLE, DEFINER).
O folosesc politicile, RPC-urile și `fn_mat_terti_pot`; EXECUTE pentru `authenticated`, după tabelul din regulile comune. Varianta pe cont
o folosește doar alegerea destinatarilor notificărilor (§3.12), care rulează și fără JWT (jobul pg_cron).
* `p_cont` NULL (apelantul fără `auth.uid()`) sau `p_proiect` NULL → `false`. O acțiune necunoscută → `false`.
* Owner-ul are drept la toate acțiunile.
* Altfel:

| `p_actiune` | Regula |
|---|---|
| `citire` | [(cheia `magazie` / `magazie.%` sau `ctc` / `ctc.%`, orice nivel) **și** proiectul permis la citire] **sau** `fn_mat_terti_financiar_cont(p_cont)` |
| `scriere` (recepții, documente, ieșiri) | cheia `magazie` / `magazie.%` cu nivel editor / admin **și** proiectul permis la scriere (Q5 A, decis 09.12) |
| `corectie` (corecturi de cantitate / categorie / serie, anularea unei recepții confirmate, anularea unei ieșiri) | cheia `magazie` / `magazie.%` admin **și** proiectul permis la scriere |
| `verificare_ctc` | cheia `ctc` / `ctc.%` editor / admin **și** proiectul permis la scriere, aceeași regulă ca scrierile CTC din 20270130b |
| `scriere_calitate` (încărcarea și legarea documentelor de calitate, §3.5) | `scriere` **sau** `verificare_ctc` |
| `corectie_calitate` (corectarea / înlocuirea / retragerea unui document de calitate aflat sub dovadă confirmată) | `corectie` **sau** [cheia `ctc` / `ctc.%` admin **și** proiectul permis la scriere] |

„Proiectul permis la citire / scriere” = `fn_executie_acces_nerestrans_cont(p_cont)` sau `p_proiect = ANY (fn_executie_acces_lista_cont(p_cont,
<scriere>))`, exact forma din `fn_executie_proiect_permis` (`20261209a:748-753`). Testul de paritate compară, pe matricea de conturi și
proiecte, `fn_mat_terti_drept_cont(c, p, a)` cu `fn_mat_terti_drept(p, a)` rulat ca `c`. Corpurile celor două funcții ale Execuției intră
în amprenta md5 din preflight (dependență de altă migrare).

`fn_mat_terti_financiar_cont(p_cont uuid) RETURNS boolean` = owner, rolurile superadmin / contabilitate, sau o cheie `financiar` /
`financiar.%` care nu e `financiar.garantii`. Pe **toate** proiectele (Q6 A, decis 09.12). `fn_mat_terti_financiar()` =
`fn_mat_terti_financiar_cont(auth.uid())`.
* În JS, aceeași regulă devine un predicat **exportat** din `src/financiarAcces.js`: `areFinanciarComplet(profile, module)`. Azi `complet` e
  doar o variabilă locală, iar lista de taburi nu e un predicat de autorizare. `accesFinanciar()` îl va folosi pe cel exportat.
* Testul de paritate compară cele două pe aceeași matrice de conturi: owner, superadmin, contabilitate, `financiar` viewer / editor,
  `financiar.x`, doar `financiar.garantii`, fără chei.

`fn_mat_terti_pot(p_proiect bigint) RETURNS jsonb` (RPC pentru ecran) întoarce `{citire, scriere, corectie, verificare_ctc,
scriere_calitate, corectie_calitate}` pentru apelant. Ecranul distinge astfel „fără drept” de „fără date” (L18); pentru un proiect invizibil întoarce toate `false`, fără să spună dacă
proiectul există.

Nicio cheie nouă nu e obligatorie (Q5 A). O sub-cheie de tipul `magazie.terti` ar fi acceptată deja de regula `magazie.%`. Acordarea cheilor o
face owner-ul, nu migrarea.

### 3.2 Catalogul categoriilor — `mat_terti_categorii` (scris doar prin migrare)

* `cod` text PK (`^[a-z][a-z0-9_]{1,40}$`), `denumire`, `ordine` int UNIQUE;
* `um_implicit` (în lista UM de la §3.4);
* `are_serie` bool: linia se ține pe bucată, cu serie;
* `cere_etalonare` bool: cere buletin metrologic / certificat de etalonare (§3.9);
* `denumire_carte`: titlul grupului în cartea tehnică;
* `activ` bool.

RLS: SELECT pentru `auth.uid() IS NOT NULL`. Seed-ul (Q1 A, decis 09.12: lista rămâne așa). O migrare ulterioară care schimbă
`cere_etalonare` sau `activ` are în preflight verificarea liniilor deja montate / predate (refuz dacă ar rămâne fără documente, §3.12
„Blocarea”) și rulează la final `fn_mat_terti_calitate_sincronizeaza` pe toate recepțiile confirmate afectate, ca starea „documente lipsă”
să nu rămână veche:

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
* `tert_denumire` text NOT NULL (`trim()` nevid, ≤ 200 caractere), `tert_cui` text NULL (CHECK de formă după normalizare; Q7 A, decis
  09.12: nume tastat + CUI opțional);
* `document_tip` CHECK ∈ (`aviz`, `pv_predare_primire`, `alt_document`), cu `document_descriere` NOT NULL la `alt_document`;
* `document_nr` text NOT NULL;
* `document_data` și `data_receptie` date NOT NULL, ≤ ziua curentă în Europe/Bucharest (L17);
* `cine_plateste` CHECK ∈ (`beneficiar`, `subcontractor`, `alt_tert`), obligatoriu. Ecranul întreabă explicit; un material plătit de Gazpet nu
  are loc aici (Q10 A, decis 09.12, §9);
* `atestat_nu_achizitie` boolean NOT NULL DEFAULT false, cu CHECK `confirmat_la IS NULL OR atestat_nu_achizitie` și înghețat după
  confirmare: cel care confirmă recepția atestă explicit că documentul **nu** e o factură sau un aviz emis către Gazpet ca client (regula
  Q10 A). Ecranul arată regula și trimite spre Achiziții; fără bifă, confirmarea e refuzată `atestare_lipsa`. Cine și când = `confirmat_de`
  / `confirmat_la`;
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
* din NULL se completează cu dreptul `scriere_calitate` (CTC își poate completa fișierele încărcate);
* o valoare existentă se schimbă doar cu dreptul `corectie` și motiv; `corectie_calitate` ajunge doar dacă toate documentele active ale
  fișierului sunt de calitate;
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

**Documentele de calitate (D7)**: tipurile `certificat_calitate`, `declaratie_conformitate`, `certificat_inspectie_31`, `buletin_metrologic`,
`certificat_etalonare`, `fisa_tehnica` (predicat unic `fn_mat_terti_tip_calitate(tip)`, IMMUTABLE). Pentru o operație în care **toate**
tipurile implicate sunt de calitate (la corectare: tipul vechi **și** cel nou; la înlocuire: sursa **și** destinația), în tabelul de mai sus
`scriere` devine `scriere_calitate`, iar `corectie` devine `corectie_calitate` (§3.1). Dacă oricare tip implicat nu e de calitate (aviz, PV,
`alt_document`, documentele ieșirilor), rămâne regula din tabel. Excepție: legarea / dezlegarea de o **operație de ieșire** cere mereu
`scriere` / `corectie`, indiferent de tip (ieșirile sunt ale magaziei). Astfel CTC poate încărca, lega și corecta certificatele și buletinele,
dar nu poate crea, schimba sau retrage avizul unei recepții.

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
| ieșire `iesire_montat` | niciun document (Q3 A, decis 09.12: ieșire definitivă, PV-ul de recepție al lucrării acoperă) |
| linie cu cel puțin o ieșire `iesire_montat` / `iesire_predat` neanulată | `fn_mat_terti_calitate_lipsa(linie)` = `{}` (documentele de calitate rămân, D7, §3.12) |

* Confirmarea și ieșirea o cer la creare.
* Ultima obligație face blocarea de la §3.12 durabilă: după montaj / predare, certificatul sau buletinul liniei nu mai poate fi retras,
  dezlegat sau transformat în alt tip decât printr-o înlocuire cu un document de același rol.
* **Orice** RPC care schimbă un document, o legătură (corectare de tip, înlocuire, retragere, dezlegare) sau **categoria unei linii**
  (`fn_mat_terti_pozitie_completeaza`) o reverifică, sub lock, pentru fiecare țintă afectată (inclusiv liniile închise), după schimbare și
  înainte de COMMIT. Dacă nu mai e îndeplinită → refuz `document_obligatoriu`.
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
* privat, doar `application/pdf`, maximum 20 MB. Pozele se transformă în PDF în client cu `imageToPdf` (Q12 A, decis 09.12).
* Toate politicile noi au `bucket_id = 'materiale-terti'` ca prim termen, în **fiecare** expresie.
* Proiectul se ia din cale cu `fn_mat_terti_cale_proiect(name) RETURNS bigint` (IMMUTABLE, o singură definiție, folosită și de RPC):
  * calea trebuie să se potrivească cu `^[1-9][0-9]{0,17}/[0-9a-f]{64}\.pdf$`;
  * altfel întoarce NULL, iar `fn_mat_terti_drept(NULL, …)` = `false`;
  * numărul are cel mult 18 cifre, deci încape în bigint și nu dă eroare la conversie.
* Politicile:
  * INSERT: `bucket_id = 'materiale-terti' AND fn_mat_terti_drept(fn_mat_terti_cale_proiect(name), 'scriere_calitate')` (`scriere` e
    inclus în `scriere_calitate`, iar CTC trebuie să poată încărca documentele de calitate, D7);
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
* `drept_cerut` CHECK ∈ (`scriere`, `corectie`, `verificare_ctc`, `scriere_calitate`, `corectie_calitate`): acțiunea de autorizare **cerută la execuția reușită**, stabilită sub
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
* Pentru o linie închisă prin corecție, dosarul se evaluează la data corecției, iar `destinatie_nejustificata` rămâne pe listă (Q15 A).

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

**Documentele de calitate lipsă** (D7, §3.12): `fn_mat_terti_calitate_lipsa(p_pozitie) RETURNS text[]` = intersecția lui
`fn_mat_terti_lipsuri(p_pozitie, <data evaluării>)` cu `{fara_certificat, fara_etalonare}`, deci aceeași definiție, nu una paralelă (L19).
Cele două coduri spun doar dacă **există** documentul, nu depind de dată, deci rezultatul nu se schimbă de la o zi la alta: se schimbă
doar printr-o scriere (document, legătură, categorie), adică doar în RPC-uri. Valabilitatea buletinului (`etalonare_expirata`,
`scadenta_necunoscuta` etc.) rămâne în lipsuri și în „dosar incomplet”, dar nu blochează ieșirea (Q17, §12). Linia anulată întoarce `{anulat}`
din `fn_mat_terti_lipsuri`, deci intersecția e `{}`: o linie anulată nu are „documente de calitate lipsă”.

### 3.10 Vederile (security_invoker, deci sub RLS-ul apelantului)

* `v_mat_terti_stoc`: o linie pe poziție, cu recepția, categoria, cantitățile, starea derivată, `lipsuri` (la data din
  `fn_mat_terti_data_evaluare`) și `calitate_lipsa` (§3.9), plus starea documentelor de calitate a recepției (episodul deschis, zilele
  lucrătoare scurse (sau „necunoscut”), treapta atinsă: inițial / reamintire / owner, rolurile neservite; §3.12).
* `v_mat_terti_calitate_restante`: un rând pe episod deschis (§3.12), cu proiectul, recepția, terțul, documentul de intrare, numărul de
  linii fără documente de calitate, data deschiderii, zilele lucrătoare scurse și treapta. Sursa stării „documente lipsă” din Magazie și
  din cartea tehnică și a raportului owner-ului (Administrator → Alerte).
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
| `fn_mat_terti_receptie_confirma(p_cheie, p_receptie, p_versiune, p_atestat_nu_achizitie)` | scriere | ciornă → confirmată. Cere `p_atestat_nu_achizitie = true` (altfel `atestare_lipsa`, Q10 A), cel puțin o linie și obligația recepției din §3.5 (`fn_mat_terti_obligatii`). Scrie `intrare` pe fiecare linie (până la 5.000 într-o tranzacție), apoi sincronizează starea documentelor de calitate (§3.12): dacă lipsesc, deschide episodul și notifică CTC în aceeași tranzacție. |
| `fn_mat_terti_receptie_anuleaza(p_cheie, p_receptie, p_versiune, p_motiv)` | `scriere` pentru ciornă, `corectie` pentru confirmată | o ciornă se anulează simplu. O recepție confirmată se anulează doar dacă, pe fiecare linie, orice mișcare în afară de `intrare` e fie un `storno`, fie are deja un `storno`. Adică singurul efect net rămas e intrarea: o ieșire anulată nu mai blochează, o corecție (care nu se stornează) blochează. Se scrie `storno` pe fiecare intrare și liniile devin `anulata`. |
| `fn_mat_terti_pozitie_completeaza(p_cheie, p_pozitie, p_versiune_receptie, p_campuri)` | scriere sau corectie (§3.4) | completează / corectează seria, producătorul, modelul, categoria. |
| `fn_mat_terti_corectie(p_cheie, p_pozitie, p_versiune_receptie, p_tip, p_cantitate, p_motiv)` | corectie | `corectie_plus` / `corectie_minus`, doar pe linii fără serie dintr-o recepție confirmată; soldul rămâne în [0, primit]. Minusul marchează `destinatie_nejustificata` (Q15 A). |
| `fn_mat_terti_fisier_ataseaza(p_cheie, p_proiect, p_sha256, p_nr_pagini)` | **scriere_calitate** (cuprinde `scriere`; CTC încarcă documentele de calitate, D7) | verifică obiectul din `storage.objects` (calea calculată, mimetype PDF, 1 KB – 20 MB). Același sha256 pe proiect → fișierul existent; obiectul poate fi încărcat de alt coleg, pentru că a doua încărcare a aceluiași conținut primește 409. |
| `fn_mat_terti_fisier_pagini(p_cheie, p_fisier, p_versiune, p_nr_pagini, p_motiv)` | după §3.5 „Numărul de pagini”: `scriere_calitate` din NULL; `corectie` sau `corectie_calitate` la schimbare | §3.5 „Numărul de pagini”. |
| `fn_mat_terti_document_creeaza(p_cheie, p_document /* forma creeaza */, p_legaturi)` | după §3.5 „Dreptul pe fiecare operație de document” + „Documentele de calitate”: `scriere_calitate` dacă tipul e de calitate și nicio legătură nu e spre o ieșire, altfel `scriere` | documentul + legăturile lui, într-un apel (tot așa se face și reînnoirea unui buletin); `document_existent` la duplicat. |
| `fn_mat_terti_document_leaga` / `_dezleaga` / `_corecteaza` / `_inlocuieste` / `_retrage` (fiecare cu versiunea așteptată a documentului) | după tabelul „Dreptul pe fiecare operație de document” și regula „Documentele de calitate” (§3.5); dreptul efectiv cerut se memorează în `drept_cerut` (§3.7) | CAS pe document(e), istoric, reverificarea obligațiilor fiecărei ținte afectate înainte de COMMIT. |
| `fn_mat_terti_iesire(p_cheie, p_proiect, p_tip, p_data, p_linii, p_document, p_destinatar, p_motiv)` | scriere | ieșiri pe cel mult 500 de linii din același proiect, într-o tranzacție. Cantitatea ≤ sold; la o linie cu serie, doar bucata întreagă. Documentul obligatoriu (`p_document` în una dintre cele două forme din §3.5: reutilizare cu versiune așteptată sau creare), legat atomic de operație: `pv_predare_beneficiar` la predat, `aviz_retur` la retur. La montat `p_document` e NULL (Q3 A); un document trimis la montat = refuz `document_neasteptat`. **La montat și predat**, sub lock, fiecare linie trebuie să aibă `fn_mat_terti_calitate_lipsa(linie) = {}`; altfel refuz `documente_calitate_lipsa`, cu lista liniilor și a codurilor (D7, §3.12). Returul nu e blocat. |
| `fn_mat_terti_iesire_anuleaza(p_cheie, p_operatie, p_motiv)` | corectie | anulează **întreaga** operație de ieșire: `storno` pe fiecare mișcare, soldul revine. Dacă între timp o linie cu aceeași serie a reintrat în stocul activ (altă recepție), refuz `serie_duplicat`: se rezolvă întâi cealaltă. Documentele ieșirii rămân legate, ca istoric. Nu există anulare parțială: se anulează și se refac. |
| `fn_mat_terti_ctc_verifica(p_cheie, p_tinta_tip, p_tinta_id, p_amprenta_asteptata, p_rezultat, p_observatii)` | verificare_ctc | adaugă o verificare doar dacă amprenta curentă = cea așteptată (§3.8). |
| `fn_mat_terti_operatie_stare(p_cheie)` | doar autorul cheii | `{exista, tip_operatie, creat_la}` (§3.7). |
| `fn_mat_terti_notificari_comuta(p_activ, p_versiune)` | doar owner | pornește / oprește notificările de calitate (§3.12). CAS pe versiunea configurației; aceeași valoare de două ori = fără schimbare (idempotent prin natura lui, fără cheie de intenție). |
| `fn_mat_terti_calitate_ruleaza(p_azi date DEFAULT NULL)` | doar jobul pg_cron (fără EXECUTE pentru clienți și `service_role`) | reamintirile și trecerea la owner (§3.12). |

**Sincronizarea documentelor de calitate**: orice RPC de mai sus care poate schimba `fn_mat_terti_calitate_lipsa` pe o linie a unei
recepții confirmate (confirmare, anulare de recepție, completare / corectare de categorie, documente: creare, legare, dezlegare, corectare,
înlocuire, retragere; ieșiri și anularea lor, corecții de cantitate, care schimbă soldul) cheamă la final, sub același lock de proiect,
`fn_mat_terti_calitate_sincronizeaza(p_receptie)` pentru fiecare recepție atinsă, ORDER BY id (§3.12).

**Ordinea lock-urilor (L06), aceeași pe toate căile și scrisă în comentariul fiecărui RPC**:
1. `pg_advisory_xact_lock(hashtextextended('mat_terti|op|' || p_cheie, 0))`: cheia operației; dacă cheia există deja, se întoarce rezultatul
   salvat (§3.7);
2. `pg_advisory_xact_lock(hashtextextended('mat_terti|proiect|' || proiect, 0))`. Proiectul se ia din parametru sau, pentru un id, dintr-o
   citire fără lock a rândului; după lock se recitește și se verifică că proiectul e același (e oricum înghețat);
3. rândurile atinse, `FOR UPDATE`, în ordinea recepții → documente → poziții, fiecare grup ORDER BY id;
4. la final, sincronizarea calității (§3.12): episoadele recepțiilor atinse (ORDER BY `receptie_id`), apoi `mat_terti_calitate_roluri`,
   INSERT în `mat_terti_calitate_livrari` și în `public.notifications`. `notifications` e ultima: nimic nu se mai blochează după ea.

Toate scrierile unui proiect trec prin pasul 2, deci mulțimea legăturilor unui document, soldurile și stările nu se pot schimba între
descoperire și verificare. Lock-urile pe rânduri de la pasul 3 apără doar de căi neprevăzute. Lock-ul FK implicit (`FOR KEY SHARE` pe
`executie_proiecte`) e același pe toate căile. Testele de concurență (chat, pe clonă, două sesiuni reale cu barieră):
* confirmare ↔ dezlegarea avizului;
* retragere ↔ legare;
* două ieșiri pe aceeași linie;
* ieșire ↔ anulare de recepție;
* anularea unei ieșiri ↔ o recepție nouă cu aceeași serie;
* două salvări de ciornă pe aceeași versiune;
* încărcarea certificatului de către CTC ↔ ieșirea „montat” a aceleiași linii (ieșirea vede fie lipsa, fie documentul, niciodată o stare
  intermediară);
* jobul de reamintire ↔ legarea ultimului document lipsă, în ambele ordini: documentul întâi ⇒ episodul închis, nicio reamintire; jobul
  întâi ⇒ reamintirea (legitimă, starea era deschisă sub lock), apoi închiderea. Interzis: o reamintire scrisă pe baza unui episod deja
  închis la verificarea sub lock.

**Erorile** au coduri stabile, pe care ecranul le traduce în mesaje: `drept` (42501, mesaj generic), `conflict_versiune`, `cheie_refolosita`,
`conflict_amprenta`, `cantitate_insuficienta`, `document_lipsa`, `document_obligatoriu`, `document_alt_proiect`, `receptie_cu_miscari`,
`serie_duplicat`, `plafon_linii`, `pagini_invalide`, `atestare_lipsa`, `documente_calitate_lipsa`, `document_neasteptat`, `doar_owner`.

### 3.12 Documentele de calitate: notificare, reamintire, blocare (decizia owner-ului, 09.12.2026)

**Regula** (D7): recepția o face magazia de șantier; CTC e anunțat automat când recepția n-are documente de calitate, le cere și le
încarcă; până atunci materialul nu poate fi montat sau predat; după 3 zile lucrătoare vine o reamintire către CTC + MP, iar după încă 7
recepția ajunge în raportul owner-ului.

**Predicatul recepției** (o singură definiție, L19): `fn_mat_terti_receptie_calitate_lipsa(p_receptie) RETURNS boolean` = recepția e
`confirmata` **și** are cel puțin o linie neanulată cu sold > 0 și `fn_mat_terti_calitate_lipsa(linie) <> '{}'` (§3.9).
* Liniile ieșite prin retur sau închise prin corecție nu mai țin recepția „cu documente lipsă” (materialul nu mai e la noi); lipsa lor
  rămâne vizibilă în „dosar incomplet” (§4.3).
* Liniile montate / predate nu pot avea documente de calitate lipsă: ieșirea e blocată (mai jos), iar obligația de la §3.5 împiedică
  retragerea ulterioară.

**Blocarea** (L07: în BD, pe singura cale de scriere a mișcărilor):
* `fn_mat_terti_iesire` cu `iesire_montat` sau `iesire_predat` refuză `documente_calitate_lipsa` dacă oricare linie din cerere are
  `fn_mat_terti_calitate_lipsa <> '{}'`, evaluat sub lock-ul proiectului (§3.11). Răspunsul conține liniile și codurile, ca ecranul să
  arate ce lipsește. Nimic nu se scrie (L02).
* Returul (`iesire_retur`) și corecțiile nu sunt blocate: un material returnat terțului sau pierdut nu intră în lucrare.
* Obligația „linie montată / predată ⇒ fără documente de calitate lipsă” (§3.5) face ca retragerea, dezlegarea sau schimbarea tipului
  certificatului / buletinului unei linii deja montate să fie refuzată `document_obligatoriu`. Înlocuirea cu un document de același rol
  rămâne permisă.
* **Schimbarea categoriei** (`fn_mat_terti_pozitie_completeaza`) reverifică, sub lock și înainte de COMMIT, obligațiile liniei (§3.5),
  inclusiv pe liniile **închise** cu montaj / predare neanulată: o linie montată ca `echipament_general` (cu certificat) nu poate fi mutată
  în `aparatura_amc` fără buletin → refuz `document_obligatoriu`. Sincronizarea episodului (mai jos) nu înlocuiește această verificare: o
  linie cu sold 0 nu mai intră în predicatul recepției.
* **Schimbarea catalogului** (o migrare care pornește `cere_etalonare` sau dezactivează o categorie, §3.2): preflight-ul migrării caută,
  sub `LOCK` pe tabelele `mat_terti_*`, liniile cu montaj / predare neanulată care ar încălca obligația cu catalogul nou; dacă există, migrarea
  refuză și listează liniile (decizia o ia owner-ul: buletinele se încarcă întâi sau schimbarea se limitează la recepțiile noi).
* Blocarea e activă din PR 1, independent de comutatorul notificărilor.

**Episodul — `mat_terti_calitate_episoade`** (perioada în care o recepție are documente de calitate lipsă):
* `id`, `proiect_id`, `receptie_id` (înghețate);
* `deschis_la` timestamptz, `ceas_de_la` date (ziua deschiderii, în Europe/Bucharest);
* `inchis_la` timestamptz NULL, `inchis_motiv` CHECK ∈ (`complet`, `receptie_anulata`, `fara_stoc`), cu CHECK
  `(inchis_la IS NULL) = (inchis_motiv IS NULL)`;
* `zile_lucratoare` int NULL, `zile_calculate_la` date NULL: scrise la fiecare evaluare; NULL = necunoscut (calendar incomplet), nu 0
  (L18). O evaluare care nu mai poate număra **resetează** valoarea la NULL, nu lasă cifra veche;
* `evaluat_la` timestamptz NULL: ultima evaluare a jobului sub lock (pentru monitorizare, mai jos);
* `treapta_atinsa` CHECK ∈ (`initial`, `reamintire`, `owner`): cea mai înaltă treaptă **datorată** (nu „trimisă”; livrarea pe cont e în
  jurnal), `versiune` int.

Index unic parțial pe `(receptie_id) WHERE inchis_la IS NULL`: cel mult un episod deschis pe recepție. Scris doar de funcțiile de mai jos
(marcaj + `current_user`, ca restul tabelelor, §3). RLS SELECT: `fn_mat_terti_drept(proiect_id, 'citire')`. Rândurile nu se șterg: dacă
documentele lipsesc din nou mai târziu, se deschide un episod nou, cu ceas nou.

**Sincronizarea** — `fn_mat_terti_calitate_sincronizeaza(p_receptie)` (internă, chemată de RPC-uri la final, sub lock-ul proiectului,
§3.11, și de job):
1. predicatul adevărat și niciun episod deschis → deschide episodul (`treapta_atinsa = initial`); dacă notificările sunt pornite, livrează
   imediat treapta `initial` (livrarea, mai jos);
2. predicatul fals și un episod deschis → îl închide, cu motivul: `receptie_anulata` (recepția anulată), `fara_stoc` (liniile fără
   documente au ieșit prin retur / corecție) sau `complet` (documentele au fost încărcate);
3. altfel nu face nimic. O linie care pierde documentele într-o recepție cu episod deschis nu repornește ceasul.

**Treptele**:

| Treapta | Datorată când | Rolurile care o primesc | Ce se mai întâmplă |
|---|---|---|---|
| `initial` | la deschiderea episodului; **nu depinde de calendar** | CTC | episodul apare în lista „documente lipsă” din Magazie și CTC |
| `reamintire` | `zile_lucratoare ≥ 3`, episod deschis | CTC + MP | — |
| `owner` | `zile_lucratoare ≥ 10` (3 + 7), episod deschis | owner | recepția apare în raportul owner-ului (Administrator → Alerte) |

* **Zilele lucrătoare** = zilele **întregi** scurse: numărul zilelor `d` cu `început < d < azi` pentru care `fn_upa_zi_lucratoare(d)` e
  adevărat (definiția existentă: luni–vineri, fără sărbătorile legale din `calendar_days`, L17 / L19). `început` = cea mai târzie dintre
  `ceas_de_la` și ziua pornirii notificărilor (`mat_terti_config.activat_la`, în Europe/Bucharest), ca pornirea să nu trimită dintr-odată
  reamintiri pentru episoade vechi. Ziua deschiderii nu se numără. Exemplu: un episod deschis luni 11.01.2027 primește reamintirea vineri
  15.01 (12, 13, 14 = 3 zile) și ajunge la owner marți 26.01 (12–15, 18–22, 25 = 10 zile).
* **Calendarul incomplet** suspendă **doar** treptele temporizate (`reamintire`, `owner`): dacă `fn_upa_calendar_lipsa(an) > 0` pentru
  oricare an dintre `început` și azi, `zile_lucratoare` devine NULL, treptele temporizate nu se declanșează, iar treapta `initial`, livrarea
  către destinatarii noi și semnalarea lipsei de destinatari merg normal. O zi necunoscută nu e o zi nelucrătoare (L18). Owner-ii primesc o
  singură notificare pe zi (alerta globală, mai jos).

**Destinatarii** — `fn_mat_terti_destinatari(p_receptie, p_rol) RETURNS TABLE (cont uuid, link text)` (o singură definiție, internă).
Fiecare cont primește și **ținta linkului**, aleasă dintre ecranele pe care contul le poate deschide după regula rutelor din `src/App.jsx`
(`hasModuleAccess`, `:133-140`: `ctc` / `ctc.*` pentru `/ctc`, `magazie` / `magazie.*` pentru `/magazie`, cheia explicită `admin_alerte`
pentru `/administrator`; owner-ul trece de rutele de modul). Regula rutelor e reprodusă în SQL de `fn_mat_terti_ruta_permisa(cont, ruta)`,
cu test de paritate față de `hasModuleAccess` pe aceeași matrice de conturi (L19):
* `ctc`: conturile cu rând **explicit** în `user_module_access` pe `ctc` / `ctc.%` cu nivel editor / admin **și**
  `fn_mat_terti_drept_cont(cont, proiect, 'scriere_calitate')`. Ținta = **coada CTC** „Recepții fără documente de calitate” din `/ctc`
  (PR 3), care are și încărcarea documentelor; nu cartea, pentru că intrarea în carte cere steagul vechi `can_access_ctc` (§5.4). Owner-ii nu
  intră prin bypass, ca să nu primească notificările CTC ale tuturor proiectelor;
* `mp`: conturile (`profiles.employee_id`) ale managerului de proiect (`executie_proiecte.mp_employee_id`) și ale șefului de șantier
  (`sef_santier_employee_id`), plus contul care a confirmat recepția, fiecare doar dacă are **cheia `magazie` / `magazie.%`** (ruta
  `/magazie`) **și** `fn_mat_terti_drept_cont(cont, proiect, 'citire')`. Ținta = fila „Materiale terți” din Magazie, pe recepție (PR 2).
  Un cont fără cheia `magazie` sau fără drept pe proiect nu primește nimic despre proiect (L09) și contează ca lipsă de destinatar;
* `owner`: conturile cu `profiles.is_owner`. Ținta = Administrator → Alerte dacă au cheia `admin_alerte`, altfel coada CTC (owner-ul trece
  de ruta `/ctc`).
* Conturile dezactivate nu intră (coloana reală se citește la implementare, §14 pct. 9).
* Testul de ecran verifică, pentru fiecare tip de țintă, că un cont cu exact drepturile cerute ajunge pe ecran și vede recepția.

**Livrarea și jurnalul — `mat_terti_calitate_livrari`** (doar adăugare, L04): un rând pe **cont** care a primit o treaptă.
* `id`, `episod_id`, `treapta` CHECK ∈ (`initial`, `reamintire`, `owner`), `cont` uuid, `roluri` text[] (rolurile prin care a fost ales),
  `zi` date (Europe/Bucharest), `notificare_id` → `notifications.id`, `creat_la`;
* **UNIQUE (`episod_id`, `treapta`, `cont`)**: un cont primește o treaptă cel mult o dată pe episod. Un cont care e și CTC și MP primește
  **o singură** reamintire (rolurile se unesc înainte de inserare).
* Livrarea unei trepte datorate = destinatarii **actuali** ai rolurilor ei → `INSERT … ON CONFLICT DO NOTHING RETURNING` → notificări
  **doar** pentru conturile întoarse, în aceeași instrucțiune (modelul `fn_polite_alerte_rezerva`, `20261205a:655-683`). Totul e într-o
  tranzacție, deci nu există „trimis pe jumătate”; o rulare repetată sau două rulări simultane nu dublează nimic.
* **Recuperarea — regula pe cont** (o singură definiție): la **fiecare** evaluare a unui episod deschis, pentru fiecare destinatar actual,
  `T` = cea mai înaltă treaptă datorată **oricăruia** dintre rolurile lui (ordinea `initial` < `reamintire` < `owner`). Contul primește `T`
  (un singur rând, cu `roluri` = toate rolurile lui pentru care treapta datorată ≤ `T`) **doar dacă** nu are deja pe episod o livrare cu
  treapta ≥ `T`; altfel nu primește nimic. Deci un cont devenit eligibil mai târziu, chiar ca owner **și** CTC deodată, primește la o
  evaluare **o singură** notificare (cea mai înaltă treaptă), nu tot istoricul; escaladarea normală ulterioară (o treaptă mai înaltă devenită
  datorată) rămâne o notificare nouă.
* **Rolurile fără destinatar** — `mat_terti_calitate_roluri` (o stare pe `episod_id`, `treapta`, `rol`): `datorata_la`, `servit_la` NULL,
  `servit_prin` CHECK ∈ (`livrare`, `escaladare`, `livrare_anterioara`) NULL, `servit_livrare_id` → `mat_terti_calitate_livrari.id` NULL
  (dovada acoperirii: livrarea însăși, livrarea superioară la escaladare sau livrarea anterioară), cu CHECK `(servit_la IS NULL) = (servit_prin IS NULL) AND (servit_la IS NULL) = (servit_livrare_id IS NULL)`,
  `ultima_verificare_la`.
  * O livrare a treptei `T` către un cont, pentru rolul `r`, servește rândul (`T`, `r`) cu `servit_prin = livrare` **și** stinge toate
    rândurile încă neservite ale rolului `r` cu treaptă **mai mică** decât `T`, cu `servit_prin = escaladare` (acoperite prin treapta
    superioară, nu livrate). Aceeași instrucțiune, aceeași tranzacție cu livrarea.
  * **Ramura suprimată** (contul e acum destinatar eligibil pentru rolul `r`, dar nu primește nimic pentru că are deja pe episod o livrare
    `L` cu treapta ≥ `T`, primită prin alt rol): rândurile neservite ale rolului `r` cu treaptă ≤ treapta lui `L` se servesc cu
    `servit_prin = livrare_anterioara` și `servit_livrare_id = L.id`, fără notificare nouă. Livrarea `L` nu se modifică (jurnalul e doar
    adăugare); dovada e legătura. Exemplu: contul A a primit `owner` ca owner; după ce primește cheia CTC, restanțele CTC ale episodului
    se sting prin `L`, iar raportul nu mai spune „fără destinatar CTC”.
  * `servit_la` NULL = **problemă curentă**: episodul apare **imediat** în raportul owner-ului cu „fără destinatar CTC / MP”, fără să aștepte
    cele 10 zile. După livrare sau escaladare semnalarea dispare; incidentul rămâne în istoric (`servit_la` > `datorata_la`), afișat separat
    în raport ca „servit cu întârziere”, „acoperit prin escaladare” sau „acoperit de o notificare anterioară”.

**Alertele globale — `mat_terti_calitate_alerte_globale`** (doar adăugare): `tip` CHECK ∈ (`calendar_incomplet`), `zi` date (Europe/
Bucharest), `detalii` jsonb (anii lipsă, numărul de episoade suspendate), `creat_la`, **UNIQUE (`tip`, `zi`)**. Rezervarea e `INSERT …
ON CONFLICT DO NOTHING RETURNING`, iar notificările către owner-i se scriu în aceeași instrucțiune, doar pentru rândul întors: o singură
notificare pe zi, oricâte episoade și oricâte rulări.

**Notificarea** (mecanismul existent, `public.notifications`, clopoțelul din `App.jsx`):
* `type = 'warning'`, `modul = 'Execuție'` (lista fixă din `notifications_modul_check` nu are `Magazie` / `CTC`; migrarea nu o schimbă și
  verifică în preflight că `Execuție` e permis);
* `title` (≤ 200 caractere, `left()`): „Recepție fără documente de calitate — <proiect>” / „Reamintire: documente de calitate lipsă de 3 zile
  lucrătoare — <proiect>” / „Documente de calitate lipsă de 10 zile lucrătoare — <proiect>” / „Calendarul sărbătorilor nu e complet:
  reamintirile de calitate sunt suspendate”;
* `message` (≤ 1000): terțul, documentul de intrare (tip, număr, dată), câte linii n-au certificat / buletin și unde se încarcă documentele.
  Textele tastate de colegi (terț, număr) intră trunchiate și sunt afișate ca text, nu ca HTML;
* `link_to` = ținta contului, din `fn_mat_terti_destinatari` (mai sus). Parametrii exacți îi fixează ecranele, iar testul verifică că ecranul
  îi citește.
* Trigger-ele de pe `notifications` (cel puțin `trg_notificari_ruteaza_ofertare`) intră în preflight pe **lista exactă** citită din producție
  (§14 pct. 7); un trigger în plus sau schimbat = refuz.
* Fără mail, SMS sau WhatsApp.

**Jobul zilnic** — pg_cron `mat_terti_calitate_zilnic`, `'30 5,6 * * *'` (UTC, adică dimineața în ambele ore ale României; a doua rulare
nu dublează nimic și prinde episoadele amânate de prima), comanda `SELECT public.fn_mat_terti_calitate_ruleaza();`:
1. notificările oprite → notează rularea `oprit` și iese (blocarea și episoadele merg mai departe în RPC-uri);
2. pentru fiecare episod deschis, ORDER BY (`proiect_id`, `receptie_id`): `pg_try_advisory_xact_lock` pe proiect (aceeași cheie ca la
   §3.11 pasul 2). Proiect ocupat → episodul se amână la rularea următoare (numărat în `amanate`), fără așteptare;
3. sub lock: `fn_mat_terti_calitate_sincronizeaza(receptie)` (un document legat între timp închide episodul, deci nu mai pleacă nicio
   reamintire), apoi zilele lucrătoare (sau NULL), `treapta_atinsa`, `evaluat_la`, apoi livrarea treptelor datorate (cu recuperarea) și
   starea rolurilor. Treptele temporizate se livrează doar într-o zi lucrătoare; evaluarea, `initial` și recuperarea merg în orice zi;
4. calendar incomplet pentru vreun episod → alerta globală a zilei;
5. rularea se notează în `mat_terti_calitate_rulari` (doar adăugare: `zi`, `stare` ∈ (`ok`, `oprit`, `calendar_incomplet`), numărul de
   episoade evaluate, livrări, amânate, `inceput_la` / `terminat_la`). RLS: doar owner-ul. Pe `mat_terti_calitate_livrari` și
   `_roluri`: `fn_mat_terti_drept(proiect, 'citire')`, cu proiectul luat din episod; pe `_alerte_globale`: doar owner-ul.
* Funcția nu are EXECUTE pentru clienți și nici pentru `service_role`; rulează ca proprietarul ei, din pg_cron (fără JWT, deci destinatarii
  se aleg cu varianta pe cont a dreptului, §3.1).
* **Monitorizarea e pe episod, nu doar pe rulare** (L18), cât timp notificările sunt pornite: raportul owner-ului arată „episod neevaluat” pentru orice episod deschis cu
  `evaluat_la` NULL sau mai vechi de o zi calendaristică întreagă (jobul rulează de două ori pe zi, în fiecare zi), cu numărul de amânări;
  și „reamintirile nu rulează” dacă nu există nicio rulare în ultimele 2 zile calendaristice. O rulare `ok` care a amânat episodul nu îl
  ascunde.

**Comutatorul — `mat_terti_config`** (un singur rând): `notificari_activ` bool (**oprit la livrare**), `activat_la`, `schimbat_de` /
`_la`, `versiune`. Îl schimbă doar owner-ul, prin `fn_mat_terti_notificari_comuta` (§3.11). Se pornește după ce CTC poate încărca documentele
din coada CTC (PR 3 îmbinat, §11). Oprirea nu închide episoadele și nu oprește blocarea; repornirea mută începutul numărătorii la ziua
repornirii. Cât e oprit, nicio livrare (nici `initial`); la pornire, prima rulare livrează `initial` pentru episoadele deja deschise.

**Fișa automatizării** (CLAUDE.md pct. 7; rândul din `public.automatizari` și din `registru_automatizari` îl face chat-ul la aplicare):
* (a) conținut extern: niciunul (doar date ERP; textele tastate de colegi intră trunchiate în mesaj);
* (b) ce scrie: `notifications`, `mat_terti_calitate_episoade` / `_livrari` / `_roluri` / `_alerte_globale` / `_rulari`. Fără mail, bani
  sau drepturi;
* (c) identitatea: proprietarul funcțiilor, prin pg_cron, pentru că jobul n-are JWT; nu folosește `service_role` și nici un edge;
* (d) cine o pornește: doar pg_cron (EXECUTE revocat pentru toți); comutatorul doar owner-ul;
* (e) confirmare umană: nicio acțiune a jobului nu e ireversibilă; pornirea notificărilor o face owner-ul.

**Unde se vede „documente lipsă”** (aceeași sursă, `v_mat_terti_calitate_restante` + `calitate_lipsa` din `v_mat_terti_stoc`):
* Magazie (PR 2): insigna pe recepție și pe linie, filtrul „documente de calitate lipsă”, zilele lucrătoare și treapta; butoanele „Montat” /
  „Predat” dezactivate pe liniile cu lipsă, cu motivul (RPC-ul rămâne garda);
* CTC (PR 3): lista „Recepții fără documente de calitate” pe toate proiectele vizibile (coada de lucru a CTC) și, în cartea proiectului,
  aceeași stare în secțiunea „Materiale de la terți”, cu încărcarea documentelor;
* Owner (PR 3): sursa nouă `mat_terti_calitate` din Administrator → Alerte (`ownerOnly`): episoadele cu `treapta_atinsa = owner`, cele cu
  roluri neservite acum (`servit_la` NULL) și, separat, cele servite cu întârziere, episoadele neevaluate și starea jobului.

## 4. Fluxurile

### 4.1 Recepția (magazia de șantier)

1. Managerul de proiect sau șeful de șantier (cine primește fizic marfa; cheia `magazie` editor / admin + accesul pe proiect) deschide fila
   „Materiale terți” din Magazie, alege proiectul (doar cele cu drept de scriere) → „Recepție nouă”.
2. Completează antetul: proveniența, terțul, **cine plătește**, documentul (tip, număr, dată), data recepției, locul. Apoi liniile: categoria,
   denumirea, codul, cantitatea, UM și seria, dacă o știe. La o categorie cu serie și cantitatea N, ecranul propune N rânduri.
3. Salvează ciorna; la peste 500 de linii, pe loturi. Încarcă avizul / PV-ul de primire (obligatoriu; poză sau scan, transformate în PDF) și,
   dacă le are, certificatele / declarațiile / buletinele: la nivelul recepției sau pe linie.
4. „Confirmă recepția”, cu bifa „documentul nu e o factură / aviz emis către Gazpet ca client” (Q10 A; altfel e achiziție și ecranul trimite
   spre Achiziții): stocul apare pe proiect. Lipsurile (certificat, buletin, serie) rămân pe listă (§3.9); recepția nu se blochează din cauza
   lor. Dacă lipsesc documentele de calitate, începe fluxul din §4.4.

Stările: `ciorna → confirmata`, `ciorna → anulata`, `confirmata → anulata` (doar fără mișcări în afara intrării). Nicio altă tranziție,
nicio ștergere.

### 4.2 Ieșirile la final (valoare zero)

* **Montat în lucrare** (`iesire_montat`): ieșire definitivă, fără document separat; PV-ul de recepție al lucrării acoperă (Q3 A, decis
  09.12).
* **Predat beneficiarului** (`iesire_predat`): cu PV de predare-primire încărcat și legat de operație.
* La **montat** și **predat**, fiecare linie trebuie să aibă documentele de calitate (certificat / declarație și, la categoriile cu
  etalonare, buletinul); altfel ieșirea e refuzată (§3.12). Returul nu are această condiție.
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
* Q4 A (decis 09.12, se reconfirmă înainte de PR 2): **avertisment roșu** pe toate cele trei ecrane, fără blocarea predării cărții. Blocarea
  (Q4 B) ar atinge `ctc_carti` (politicile vechi F1), deci ar fi o felie separată. Nu se confundă cu blocarea ieșirilor fără documente de
  calitate (§3.12), care e decisă și se aplică din PR 1.

### 4.4 Documentele de calitate lipsă (decizia owner-ului, 09.12.2026)

1. La confirmarea unei recepții cu linii fără certificat / declarație (sau fără buletin, la categoriile cu etalonare), CTC-ul proiectului
   primește automat în clopoțel „Recepție fără documente de calitate” (§3.12).
2. CTC cere documentele de la terț și le încarcă la **aceeași recepție**: din secțiunea „Materiale de la terți” a cărții (PR 3) sau din
   Magazie, dacă are și cheia `magazie`. Le leagă de recepție sau de linie. Poziția „Certificate materiale” a cărții devine completă pentru
   material când nu mai lipsește nimic.
3. Până atunci linia arată „documente lipsă” în Magazie, la CTC și în carte, iar „Montat” / „Predat” sunt refuzate.
4. După 3 zile lucrătoare fără documente: reamintire către CTC și MP. După încă 7 (10 în total): recepția intră în raportul owner-ului
   (Administrator → Alerte) și owner-ii primesc o notificare.
5. Când documentele sunt legate, episodul se închide singur; reamintirile nu mai pleacă.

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
* În capul secțiunii: recepțiile cu documente de calitate lipsă (§3.12), cu zilele lucrătoare și treapta, și butonul „Încarcă documente de
  calitate” pe recepție și pe linie, pentru cei cu `scriere_calitate`.

### 5.2 Încărcarea documentelor de calitate, fără copii

* CTC **încarcă** documentele de calitate (D7), dar nu le copiază în `ctc_documente_carte`: încărcarea scrie în `mat_terti_fisiere` /
  `mat_terti_documente` / `mat_terti_doc_legaturi`, prin aceleași RPC-uri ca în Magazie (`fn_mat_terti_fisier_ataseaza`,
  `fn_mat_terti_document_creeaza`, `_leaga`), cu dreptul `scriere_calitate`. Componenta de încărcare e cea din PR 2, refolosită (L19).
* CTC poate alege doar tipurile de calitate (§3.5); avizul / PV-ul recepției și documentele ieșirilor rămân ale magaziei.
* Un document încărcat o dată (de magazie sau de CTC) se vede în ambele locuri; nu există a doua încărcare.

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

  Testele de ecran (vitest) și de BD acoperă toate combinațiile. Alinierea conturilor CTC = Q13 A (decis 09.12, se reconfirmă înainte de
  PR 3): owner-ul le dă cheia `ctc`, după lista pregătită de chat; e o acordare de drepturi, deci o face owner-ul, nu o migrare. Fără
  cheia `ctc` (editor / admin), un cont CTC nici nu primește notificările de calitate și nici nu poate încărca documentele (§3.12).
* **Legătura cu feliile CTC viitoare**: S8 (PVRC pe unitate, pe categorii de material) și S12 (certificatele pe șarjă) pot citi aceleași
  vederi; nu e nevoie de o a doua evidență.

## 6. Vizibilitatea pe rol

| Cine | Unde | Ce vede / face | Cheia (existentă) |
|---|---|---|---|
| Magazia de șantier (managerul de proiect / șeful de șantier) | Magazie → fila nouă „Materiale terți” | stocul pe proiectele lui, recepții cu avizul / PV-ul, documente, ieșiri, starea „documente lipsă”; primește reamintirea de la 3 zile lucrătoare | `magazie` (editor / admin scriu, admin corectează; viewer doar citește) + accesul pe proiect din Execuție |
| CTC | CTC → „Recepții fără documente de calitate” și cartea tehnică → secțiunea „Materiale de la terți” | documentele, ce lipsește, **încărcarea documentelor de calitate**, verificarea conform / neconform; primește notificarea și reamintirea | `ctc` editor / admin + accesul pe proiect (+ steagul vechi pentru carte, §5.4) |
| Financiar | Financiar → fila nouă „Materiale de la terți” | raportul pe proiect / terț / categorie, cantități, valoare 0, cei trei indicatori; doar citire | `fn_mat_terti_financiar()` (§3.1) |
| Owner | peste tot + Administrator → Alerte | tot; recepțiile cu documente de calitate lipsă de peste 10 zile lucrătoare sau fără destinatar, starea jobului; pornește / oprește notificările | `is_owner` |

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
  atribuire în Izometrie), iar o citire DEFINER ar înroși poarta E2. Q9 A (decis 09.12, se reconfirmă la felia 5): nu intră, rămân în
  Izometrie.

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
  Istoric: Q8 A (decis 09.12, se reconfirmă la felia 5) — rămân ca istoric; importul (B) ar fi o felie separată, cu previzualizare → „da”.
* **Calea veche pentru recepțiile viitoare** (Q14 A, decis 09.12, se reconfirmă înainte de PR 2). `ReceptieBucatiModal` permite azi un INSERT direct
  `beneficiar` pe proiectele fără Izometrie, iar bonurile de consum exclud beneficiarul doar pe proiectele protejate
  (`ConsumuriBonuriTab.jsx:133`). Variante:
  * **A**: în PR 2, modalul nu mai oferă „beneficiar” pentru alte tipuri decât țeava / curbele (trimite spre fila nouă). Tot în PR 2, fila
    nouă semnalează pe proiect ce intră totuși pe calea veche; aceeași semnalare apare apoi în raportul financiar (PR 4, §7). Impunerea e doar
    în ecran: un client vechi sau un INSERT direct pot ocoli modalul, iar semnalarea e plasa de control (risc declarat, §10).
  * **B**: A + impunerea în BD (o regulă pe `magazie_bucati` = atingere sigură a porților, deci ritual), felie separată.
  * **C**: coexistența rămâne (doar mesaj).

  Decis: A în PR 2; B rămâne o felie opțională (5), după ce istoricul (Q8) e lămurit.
* Fără migrare de date în CTC (§5).

## 9. Exemplu de ce NU intră aici: avizul de la nodul tehnologic (12.2026, Lot 1)

**Regula (Q10 A, decis 09.12.2026):** dacă factura sau avizul e emis către **Gazpet ca client**, materialul e o **achiziție**: intră prin
Achiziții, cu cost, în stocul Gazpet, nu în materialele terților. Avizul care a pornit discuția are Gazpet ca client, deci **nu** se
recepționează pe fila „Materiale terți”. Ecranul de recepție arată această regulă la bifa obligatorie de la confirmare (§3.3, §4.1).

Ce intră aici: bunurile altora, primite fără factură către Gazpet, de exemplu cu un PV de predare-primire de la beneficiar sau un aviz de
însoțire al subcontractorului fără Gazpet drept cumpărător.

Tabelul de mai jos rămâne doar ca ilustrare a categoriilor și a lipsurilor, pentru un aviz **asemănător** primit de la beneficiar (nu
pentru avizul real de mai sus):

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
contoare, senzori, echipamente electrice, tuburi), cu lipsurile pe fiecare linie. Toate cele 16 linii ar fi fără certificat la confirmare,
deci CTC ar primi notificarea din §3.12, iar niciuna nu ar putea fi montată până la încărcarea certificatelor (și a buletinelor, la
traductoare, manometre și contor).

## 10. Riscuri și limite

| Risc | Măsura |
|---|---|
| Aceeași aparatură recepționată de două ori | index unic pe document (§3.3) + pe serie în stocul activ (§3.4). Seria „T.B.A.” rămâne NULL și nu e prinsă până la completare; lista „serie lipsă” o arată. |
| Material cumpărat de Gazpet trecut la terți (cost pierdut din lucrare) | regula Q10 A (factura / avizul pe Gazpet = achiziție) + bifa obligatorie la confirmare (§3.3) + câmpul „cine plătește” fără opțiunea Gazpet + raportul financiar le arată separat, ca să le vadă contabilitatea. Bifa e o atestare a omului, nu o verificare automată a documentului. |
| Material montat fără documente de calitate | blocarea ieșirilor „montat” / „predat” în RPC + obligația care împiedică retragerea ulterioară (§3.12, §3.5) |
| Notificări care nu ajung (MP / CTC fără cont, fără cheia `ctc` editor / `magazie` sau fără acces pe proiect) | rolul rămâne „neservit”, episodul intră imediat în raportul owner-ului; după acordarea cheii, contul primește treapta la rularea următoare (recuperare, §3.12); cheile le dă owner-ul (Q5, Q13) |
| Link spre un ecran pe care destinatarul nu-l poate deschide | ținta se alege după regula rutelor (`fn_mat_terti_ruta_permisa`, paritate cu `hasModuleAccess`); CTC merge în coada CTC, nu în carte (§3.12) |
| Jobul de reamintire oprit, cu erori sau care amână mereu același proiect | „reamintirile nu rulează” după 2 zile fără rulare și „episod neevaluat” pe fiecare episod neevaluat de o zi (§3.12) |
| Calendarul sărbătorilor neîncărcat pentru un an | zilele devin „necunoscut”, treptele temporizate se suspendă (inițiala nu), o singură notificare pe zi owner-ilor (§3.12) |
| Prea multe notificări | un cont primește o treaptă cel mult o dată pe episod (UNIQUE pe cont), doar 3 trepte, contul întârziat primește doar treapta curentă; owner-ii nu primesc notificările CTC; comutatorul owner-ului |
| Calea veche (`ReceptieBucatiModal` „beneficiar”) | Q14 + semnalarea din raportul financiar (§7, §8) |
| MP / șeful de șantier nu are cheia `magazie` (azi Magazie merge pe steaguri) | Q5 A: cheia `magazie` editor / admin + accesul pe proiect; până la acordare, fila e vizibilă doar celor cu cheia, iar rolul MP rămâne neservit (semnalat owner-ului). Acordarea e a owner-ului (§14 pct. 5 dă numerele). |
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
| 1 | PR-BD 1 „recepție + documente” (o migrare + revenire) | toate tabelele din §3 (și `mat_terti_istoric`); funcțiile `drept`, `financiar`, `pot`, `cheie`, `cale_proiect`, `acopera`, `lipsuri`, `amprenta_*`, starea derivată; bucket + politici + preflight; toate RPC-urile din §3.11, **inclusiv ieșirile și anularea lor** (modelul e decis prin Q3); vederile din §3.10. **Documentele de calitate (§3.12)**: acțiunile `scriere_calitate` / `corectie_calitate` și varianta pe cont a dreptului, `calitate_lipsa`, blocarea ieșirilor montat / predat + obligația pe linie, episoadele, jurnalul treptelor, destinatarii, notificările în `notifications`, jobul pg_cron (creat de migrare, cu comutatorul **oprit**), jurnalul rulărilor, `v_mat_terti_calitate_restante`; preflight pe `notifications` (coloane, `notifications_modul_check`, lista exactă de trigger-e), pe `calendar_days` și pe amprenta md5 a funcțiilor reutilizate (`fn_upa_zi_lucratoare`, `fn_upa_calendar_lipsa`, `fn_executie_acces_*_cont`). JS: predicatul `areFinanciarComplet` exportat + testul de paritate. Teste PGlite (NOSUPERUSER, conturi non-owner pe matricea din §3.1, paritatea `drept_cont` ↔ `drept`, mutanți, invariantul soldului, blocarea montat / predat și calea legitimă după încărcare, retur neblocat, schimbarea categoriei pe o linie montată și închisă refuzată, fluxul complet cu un cont **doar CTC** (fără cheia `magazie`: atașare fișier → certificat → legare → montat permis), treptele pe un calendar de probă cu sărbători și exemplul 11.01 → 15.01 → 26.01, calendar incomplet (`initial` livrat, treptele temporizate suspendate, zilele resetate la NULL, o singură alertă pe zi), rol fără destinatar și recuperarea după acordarea cheii (restanța `initial` acoperită prin escaladare când contul primește `reamintire`), cont CTC + MP notificat o dată, cont devenit eligibil deodată ca owner și CTC = o singură notificare, owner notificat → ulterior eligibil CTC = fără notificare nouă și rolul CTC servit `livrare_anterioara`, paritatea `fn_mat_terti_ruta_permisa` ↔ `hasModuleAccess`, rulare dublă fără duplicate, episod amânat semnalat ca neevaluat, revenire) + script de concurență pentru clonă (§3.11). Revenirea cu declarația `IZO_PORTI` (D1) și `cron.unschedule` pe jobul exact. | decise 09.12 (Q1–Q3, Q5–Q7, Q10, Q12, Q15 = A); **Q17**; răspunsurile din §14 | niciun ecran nu folosește tabelele; ce e vechi merge neschimbat; notificările oprite | 7–8 |
| 2 | PR-ecran 1 Magazie | fila „Materiale terți”: stocul pe proiect (lipsuri, cei trei indicatori și avertismentul după Q4, filtre, închise), recepția (antet + linii, loturi, ciornă, confirmare), fișiere / documente (încărcare, roluri, legare, corectare, înlocuire, reînnoire, pagini), completarea seriilor, ieșirile și anularea lor, fișa liniei. **Calea veche, după Q14 A, în același PR**: modalul trimite spre fila nouă **și** fila nouă semnalează pe proiect „X bucăți «beneficiar» în evidența veche”. Componenta de avertisment și cea de semnalare sunt comune (`src/magazie/mtIndicatori.jsx`), refolosite în PR 3–4 (L19). **Documentele de calitate**: bifa Q10 la confirmare, insigna „documente lipsă” pe recepție și linie + filtrul, zilele lucrătoare și treapta, „Montat” / „Predat” dezactivate cu motivul și mesajul pentru `documente_calitate_lipsa`, deschiderea din notificare (parametrii din `link_to`). Componenta de încărcare a documentelor e separată (`src/magazie/mtDocumente.jsx`), ca PR 3 s-o refolosească cu tipurile de calitate. | PR 1 aplicat; Q4, Q14 (reconfirmate) | Magazia are fluxul complet, blocarea și semnalarea căii vechi; CTC și Financiarul nu văd încă nimic (fără secțiune / filă, nu o filă goală); notificările rămân oprite | 3,5–4,5 |
| 3 | PR-ecran 2 CTC + raportul owner-ului | secțiunea din `CtcCarteDetaliu` cu avertismentul comun, verificare conform / neconform cu amprenta afișată, manifestul comun + borderou + ZIP (§5.3), mesajele de drept (§5.4). **Documentele de calitate**: lista „Recepții fără documente de calitate” în CTC (toate proiectele vizibile), starea în secțiunea cărții, încărcarea documentelor de calitate cu componenta din PR 2 (`scriere_calitate`); sursa `mat_terti_calitate` în Administrator → Alerte (`ownerOnly`) și comutatorul notificărilor pentru owner. | PR 1 aplicat, PR 2 îmbinat (componentele comune); Q4, Q13 (reconfirmate), Q16 | după îmbinare, owner-ul poate porni notificările; Financiarul nu vede încă | 3–4 |
| 4 | PR-ecran 3 Financiar | fila „Materiale de la terți”, export XLSX, indicatorii și semnalarea evidenței vechi cu componentele comune | PR 1 aplicat, PR 2 îmbinat; Q4 | — | 1–2 |
| 5 | opțional | importul bucăților vechi (Q8 B), impunerea în BD pe calea veche (Q14 B, ritualul porților), țeava de la beneficiar în raport (Q9 B, ritualul porților), blocarea predării cărții (Q4 B), verificarea sha256 pe server, transferul între proiecte (Q11 B), legarea de registrul AMC (Q2 B) | deciziile owner-ului | — | 1–3 fiecare |

Total pentru PR 1–4: ~14,5–18,5 zile de lucru (v5: ~11–15; diferența = documentele de calitate: +2 în PR 1, +0,5 în PR 2, +1 în PR 3).
* Toate funcțiile BD vin în PR 1, ca niciun PR ulterior să nu rescrie o funcție deja aplicată (inclusiv cele pentru notificări și blocare).
  Q3 a fost decis (A), deci modelul e fixat.
* Jobul pg_cron îl creează migrarea din PR 1, dar comutatorul e oprit; notificările le pornește owner-ul după PR 3 (§3.12). Automatizarea
  intră în `registru_automatizari` și în `public.automatizari` la aplicarea migrării (chat-ul), cu fișa din §3.12.
* PR 1 conține migrarea: o aplică chat-ul, după review și „da”-ul owner-ului.
* Merge-ul PR-urilor de ecran vine după aplicarea migrării.
* Numărul migrării se alege la scriere, după `git ls-tree` pe toate branch-urile din origin.
* Concurența cu două sesiuni reale o rulează chat-ul pe clonă.
* Pe ecrane: vitest + build, apoi o probă Playwright pe TEST-RAZVAN (doar proiectul de test).

## 12. Întrebările pentru owner

### 12.1 Decise (09.12.2026, răspunsul owner-ului către coordonatoare: „A” la Q1–Q15)

| # | Întrebare | Decizia | Unde e integrată |
|---|---|---|---|
| Q1 | Categoriile din §3.2 | **Decis 09.12: A** — lista rămâne așa | §3.2 |
| Q2 | Aparatele de măsură de la terți | **Decis 09.12: A** — doar aici, cu buletinul și scadența (fără registrul AMC din Logistica) | D1, §3.9 |
| Q3 | „Montat în lucrare” | **Decis 09.12: A** — ieșire definitivă, fără PV separat (PV-ul de recepție al lucrării acoperă) | §3.5, §3.11, §4.2 |
| Q5 | Cine scrie recepțiile și ieșirile | **Decis 09.12: A** — cheia `magazie` editor / admin + accesul pe proiect din Execuție | §3.1, §4.1 |
| Q6 | Financiarul vede | **Decis 09.12: A** — toate proiectele | §3.1 |
| Q7 | Terțul | **Decis 09.12: A** — nume tastat + CUI opțional | §3.3 |
| Q10 | Material cu factura / avizul pe Gazpet | **Decis 09.12: A** — achiziție (Achiziții, cu cost), nu terț; avizul din exemplu nu intră aici | §0, §3.3, §9 |
| Q12 | Formatul documentelor | **Decis 09.12: A** — doar PDF (pozele se transformă automat în PDF) | §3.5 |
| Q15 | Corecția minus poate închide custodia | **Decis 09.12: A** — da, cu motiv, dar rămâne „destinație nejustificată” până o vede owner-ul / contabilitatea | §3.9, §3.11 |

Decise tot cu A, dar **se reconfirmă la etapa lor** (până atunci rămâne recomandarea din document, adică A):

| # | Etapa | Întrebare | Decizia (provizorie) |
|---|---|---|---|
| Q4 | PR 2 | Recepția lucrării cu oricare indicator ≠ 0 (§4.3) | **Decis 09.12: A** — avertisment roșu în Magazie, CTC, Financiar, fără blocarea predării cărții |
| Q8 | felia 5 | Bucățile „beneficiar” vechi, altele decât țeava / curbele | **Decis 09.12: A** — rămân ca istoric |
| Q9 | felia 5 | Țeava / curbele de la beneficiar în raportul financiar | **Decis 09.12: A** — nu, rămân în Izometrie |
| Q11 | felia 5 | Mutarea între proiecte | **Decis 09.12: A** — nu (retur + recepție nouă) |
| Q13 | PR 3 | Conturile CTC care au doar steagul vechi `can_access_ctc` | **Decis 09.12: A** — owner-ul le dă cheia `ctc` (lista o pregătește chat-ul) |
| Q14 | PR 2 | Calea veche „beneficiar” din recepția de bucăți (§8) | **Decis 09.12: A** — modalul trimite spre fila nouă (doar ecran) + semnalare în raport |

Deciziile despre documentele de calitate (09.12, ~10:40), integrate ca reguli în D7, §3.12 și §4.4: recepția o face MP / șeful de șantier;
CTC e notificat automat și încarcă documentele de calitate; fără ele, materialul nu poate fi montat / predat; reamintire la 3 zile
lucrătoare către CTC + MP, apoi după încă 7 în raportul owner-ului.

### 12.2 Încă deschise

| # | Înainte de | Întrebare | A | B | Recomandarea mea |
|---|---|---|---|---|---|
| Q16 | PR 3 | Documentele neverificate / neconforme în export | intră, marcate | intră doar cele „conform”; un PDF care amestecă un document conform cu unul neconform / neverificat se omite întreg, cu mențiune (§5.3) | A |
| Q17 | PR 1 | Ce înseamnă „fără documente de calitate” pentru blocarea montat / predat | lipsa documentului: fără certificat / declarație sau, la categoriile cu etalonare, fără niciun buletin (§3.9) | A + buletinul **expirat** sau cu dată necunoscută la data ieșirii blochează și el | A: e exact decizia, nu depinde de dată, deci notificările și blocarea au aceeași regulă; buletinul expirat rămâne vizibil în lipsuri și în „dosar incomplet” |

## 13. Regulile din review-uri (L01–L25) în acest design

| Regula | Cum e respectată |
|---|---|
| L01 | CAS pe versiunea agregatului (recepție + linii, §3.3), pe document și pe linie; lock-urile înaintea verificărilor (§3.11) |
| L02 | antet + linii într-un RPC; mișcare + sold + jurnal în aceeași tranzacție; document + legături, înlocuire + mutarea legăturilor, ieșire + document: atomic |
| L03 | rezultatul se scrie doar pe versiunea citită; verificarea CTC legată de amprenta conținutului, neactuală la orice schimbare (§3.8) |
| L04 | cheie UUID pe intenție + `hash_cerere`; aceeași cheie cu alt hash = refuz (§3.7); livrările: UNIQUE (`episod_id`, `treapta`, `cont`) + `INSERT … ON CONFLICT DO NOTHING RETURNING`, notificări doar pentru conturile întoarse, recuperare pentru conturile devenite eligibile fără dubluri; alerta de calendar UNIQUE (`tip`, `zi`) (§3.12) |
| L05 | timeout / 5xx = necunoscut; reîncercare cu aceeași cheie, reconciliere din jurnal; fișierul încărcat nu se șterge |
| L06 | cheia operației → lock pe proiect → rânduri (recepții, documente, poziții, ORDER BY id) → episoade → treptele → `notifications`, pe toate căile (§3.11); jobul ia lock-ul de proiect cu `pg_try_advisory_xact_lock`, în ordinea proiectelor, fără așteptare (§3.12) |
| L07 | clienții doar SELECT; trigger-e cu marcaj + `current_user` refuză scrierile din afara RPC-urilor; politicile Storage cu `bucket_id` în fiecare expresie; preflight pe politicile vechi; blocarea montat / predat în RPC-ul ieșirii + obligația pe linie, nu doar în ecran (§3.12) |
| L08 | `auth.uid()`; autor / momente / proiect puse de server și înghețate; jobul fără JWT nu se dă drept alt cont (fără `request.jwt.claim.*`): folosește varianta pe cont a dreptului, internă (§3.1) |
| L09 | dreptul pe proiectul fiecărui id atins (recepție, linie, document, fișier, legătură, operație, cale Storage); refuz generic; teste cu conturi non-owner; destinatarii notificărilor filtrați prin dreptul lor pe proiect; `fn_mat_terti_drept_cont` fără EXECUTE pentru clienți (nu e oracol pe drepturile altora) |
| L10 | n/a (fără secrete) |
| L11–L13 | n/a: fără extragere automată. OCR-ul avizului nu e în această lucrare, iar orice cifră citită automat ar cere confirmarea omului. |
| L14 | migrarea într-o tranzacție, cu postcondiții și preflight; revenire cu LOCK + refuz dacă există date; apply → rollback → re-apply pe clonă |
| L15 | livrarea cu amprenta globală L15 v2; declarația `IZO_PORTI` la revenire (D1) |
| L16 | indexuri unice parțiale pe cheia canonică completă (§3.3–§3.6); aceeași funcție de cheie în validare și ecran |
| L17 | datele în Europe/Bucharest; cantitățile numeric(14,3), fără reparsare din text; ieșirea în UM-ul liniei; zilele lucrătoare cu definiția existentă (`fn_upa_zi_lucratoare`, sărbătorile legale), zile întregi, ziua deschiderii exclusă (§3.12) |
| L18 | eroare ≠ listă goală ≠ „fără drept” (`fn_mat_terti_pot`); NULL la etalonare = necunoscut; „EXPORT INCOMPLET” în loc de omitere; calendar incomplet ≠ 0 zile; lista de destinatari goală ≠ trimis (`fara_destinatar` → owner); jobul care nu rulează ≠ nimic restant |
| L19 | o definiție pentru drept (pe cont, cu varianta apelantului peste ea), financiar, cheie, cale, acoperire, lipsuri, documentele de calitate lipsă (subset al lipsurilor), predicatul recepției, destinatari, zile lucrătoare, amprente, sold, stare derivată, manifestul exportului; paritate `fn_mat_terti_financiar` ↔ `areFinanciarComplet` și `drept_cont` ↔ `drept` |
| L20 | testele acoperă căile legitime (recepție pe loturi, ieșire, anulare, înlocuire, montat după încărcarea documentelor, retur fără documente de calitate, CTC care încarcă un certificat) și refuzurile (document obligatoriu, serie dublă, recepție cu mișcări, alt proiect, montat / predat fără documente, CTC care încearcă să schimbe avizul, retragerea certificatului unei linii montate); comutatorul oprit nu oprește blocarea |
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
7. Tabelul `public.notifications` (§3.12): coloanele și tipurile, definiția live a `notifications_modul_check`, **lista exactă** a
   trigger-elor (nume, `tgtype`, `tgenabled`, funcția și md5 pe corpul ei), politicile RLS și drepturile (cine poate INSERT).
8. Calendarul: `fn_upa_calendar_lipsa(2026)` și `(2027)` (0 = complet), md5 pe corpurile `fn_upa_zi_lucratoare`, `fn_upa_calendar_lipsa`,
   `fn_executie_acces_nerestrans_cont`, `fn_executie_acces_lista_cont` (+ proprietar, SECURITY, ACL), pentru amprentele din preflight.
9. pg_cron: că extensia e disponibilă, numele joburilor existente (să nu se ciocnească `mat_terti_calitate_zilnic`) și coloana care marchează
   un cont dezactivat în `profiles` (dacă există).
10. Pe proiectele active: câte au `mp_employee_id` / `sef_santier_employee_id` completat și câte dintre conturile lor au cheia `magazie`
    (pentru `fara_destinatar`). Doar numere, fără nume.
