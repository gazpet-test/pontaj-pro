# Grafic de execuție cerut în scris de managerul de proiect — specificație v1 (varianta A + C)

Stare: **CIORNĂ v1, 09.12.2026** — de verificat de Jakarinos până la GO, apoi aprobarea owner-ului. Nimic din ce e descris aici nu e implementat.
Decizii luate până acum:
- **owner, 09.12.2026:** proiectăm funcția și alegem varianta **A + C**.
- **coordonatoarea, 09.12.2026:**
  - proiectarea o face sesiunea graficului automat;
  - ecranul din Execuție îl face Rocky după această specificație, cu review Jakarinos;
  - implementarea vine **după** etapa 3 din Ofertare și după reparațiile de securitate din 09.12 (funcții edge, RLS);
  - Ofertare nu primește nimic nou.
Surse: recunoașterea Jakarinos `paw-data\out\grafic_pm_recon_r1.log` (pe main fec1a8c4) și review-ul adversarial al workerului `paw-data\out\grafic_worker_adv_r1.log`.
Referințe de cod (pe main): `Q` = `supabase/migrations/20270214a_ofertare_grafic_coada.sql`, `A` = `supabase/migrations/20261209a_executie_acces_proiect.sql`, `R` = `supabase/migrations/20270105a_executie_rest_decontat.sql`, `M` = `src/graficMotor/`, `W` = `worker/grafic-automat/`.

## 1. De ce

Beneficiarii (diriginți, operatorul de distribuție) cer des, în timpul execuției, un grafic de execuție **doar pentru anumite operații**: o porțiune de traseu, branșamentele de pe câteva străzi, o probă de presiune, refacerea asfaltului. Azi PM-ul îl face de mână în MS Project sau Excel. Scopul: PM-ul scrie cererea în ERP, programul pune întrebările care lipsesc și dă un grafic pe zile, cu legături și drum critic, gata de trimis beneficiarului.

Exemplul de referință (fictiv), folosit în toată specificația și în teste:
- rețea PE100, cu cererea pe tronsoanele T3–T5, ~1.100 m;
- 6 operații: trasare, săpătură, pozare + sudură, 14 branșamente, probă, refacere asfalt;
- start 12.01.2027, fără duminici;
- 1 echipă de săpătură și 1 echipă de sudori;
- fără săpătură pe o stradă în 15–19.01 (lângă școală);
- asfaltul îl face un subcontractor, cu 5 zile anunț, doar peste +5 °C;
- proba se face cu operatorul, anunțat cu 48 h înainte.

## 2. Obiective, non-obiective, anti-obiective

**Obiective v1**
- PM-ul unui proiect din Execuție pornește o cerere: alege operațiile și tronsoanele, scrie ce vrea beneficiarul și dă datele de pornire.
- Programul NU ghicește. Pune întrebări pentru ce lipsește: cantități, productivități, restricții, terți.
- Rezultatul este:
  - un grafic pe zile, cu legăturile și drumul critic;
  - lista dependențelor de terți (anunțuri, programări);
  - export MS Project (MSPDI) și PDF pentru beneficiar.
- Costul e controlat ca în Ofertare: poartă pe cheltuială, rezervare înaintea fiecărui apel, 2 $ pe apel, plafon pe cerere.

**Non-obiective v1 (C = restrâns)**
- Fără sincronizare automată cu alocările de personal sau utilaje. Disponibilitatea echipelor o confirmă PM-ul în cerere; ERP-ul doar propune.
- Nu scrie în graficul importat din MS Project (`executie_grafic_revizii` / `executie_grafic_activitati`) și nici în `grafic_activitati`. Rezultatul are tabelele lui.
- Nu citește documente (PDF-uri, planșe) în v1. Intrarea e doar ce confirmă PM-ul din ERP, plus textul lui. Documentele vin în v2, după ce se închid P1-urile 1–3 ale workerului.
- Fără Ofertare: nimic nou acolo, iar coada de licitații nu se atinge.

**Anti-obiective (eșec chiar dacă „merge”)**
- Un grafic care arată complet, dar are durate inventate (`PRESUPUS`) prezentate ca fapte.
- Oricine are modulul Execuție poate cheltui bani AI pe orice proiect.
- Textul liber al PM-ului poate schimba drepturi, buget, sursele citite sau regulile de verificare.
- Graficul ajunge la beneficiar fără ca PM-ul să-l fi aprobat explicit.

## 3. Variante considerate

| Varianta | Ce e | Compromis | Decizie |
|---|---|---|---|
| A | Flux separat pentru Execuție (coadă, drepturi, versiuni proprii); motorul, generatorul și costul se refolosesc prin adaptoare | Izolare clară de Ofertare; două fluxuri de întreținut | **aleasă** |
| B | Serviciu comun de grafice pentru Ofertare și Execuție | Mai puțină duplicare, dar migrare mare peste coada abia instalată și risc de amestec de drepturi și costuri | respinsă |
| C | Prima versiune restrânsă: selecție confirmată → întrebări → calcul → export, fără integrare automată cu alocările | Livrabil mai repede; disponibilitatea și restricțiile rămân confirmări ale PM-ului | **aleasă ca formă a v1** |

## 4. Fluxul (ce vede și ce face PM-ul)

1. **Execuție → proiect → fila „Grafic la cerere” → „Cerere nouă”.**
2. **Formularul cererii:**
   - **Textul cererii.** Liber, ce a cerut beneficiarul. E informativ pentru generator, nu comandă (§8).
   - **Selecția.** Tronsoanele (din `executie_tronsoane` ale proiectului) și operațiile (din `proiect_activitati` / `proiect_articole` ale proiectului; §5.3). Pentru fiecare operație selectată, ERP-ul propune cantitatea rămasă: din deviz minus executat (`raport_lucrari`), doar când reconcilierea există. PM-ul o confirmă sau o corectează.
   - **Data de start**, plus **zilele lucrătoare din săptămână**: implicit luni–vineri; bife pentru sâmbătă și duminică.
   - **Echipele disponibile:** tip, număr și interval. ERP-ul propune din `executie_alocari_personal` (doar sugestie), PM-ul confirmă.
   - **Restricțiile** (§5.5). Listă structurată: ce operație, pe ce tronson / stradă, în ce interval sau condiție, sursa (aviz, cerința beneficiarului), plus o notă.
   - **Terții** (§5.6): subcontractori, operator, diriginte, cu preavizul cerut.
3. **„Trimite cererea”** trece prin poarta pe cheltuială (§6) și pune cererea în coadă cu un **instantaneu confirmat** al tuturor intrărilor (§5.7).
4. **Workerul** (același proces de pe serverul AI, intrare separată, §7) generează. Unde lipsește ceva, cererea trece în `asteapta_date` cu întrebări. PM-ul răspunde din ecran și apasă „Reia”.
5. **Rezultat:**
   - Gantt pe zile, cu drumul critic marcat și legăturile;
   - tabelul dependențelor de terți (de exemplu „anunț operator până la 23.01 ora 08:00”);
   - problemele verificărilor deterministe.
   Starea este „de verificat de PM”.
6. **„Aprob graficul”** (doar PM-ul sau owner-ul) face versiunea folosibilă și deblochează exportul MSPDI și PDF. Până la aprobare, exportul poartă un filigran: „CIORNĂ — neaprobat”.

## 5. De unde ia datele (harta pe main, după recunoașterea Jakarinos)

### 5.1 Proiectul și PM-ul
- `executie_proiecte`: `id`, `cod_intern`, `nume`, `beneficiar`, `data_start`, `data_termen`, `site_id`, `activ`, `manual_sistat`, plus responsabilii `mp_employee_id`, `rts_employee_id`, `sef_santier_employee_id`, `rte_employee_id`, `responsabil_contracte_externe_id`.
- Legătura cont → PM: `profiles.employee_id = executie_proiecte.mp_employee_id`. E deja folosită în `fn_rest_decontat_drept` (`R:358–370`).
- „Proiect în execuție” pentru această funcție = `activ = true` și `manual_sistat` nu e adevărat. Predicatul e unic, definit o singură dată în BD și folosit de poartă (L19).

### 5.2 Tronsoanele
- `executie_tronsoane`: `cod`, `denumire`, `uat`, `km_start_m`, `km_end_m`, `lungime_planificata_km`, `nr_suduri_plan`, `status`, `tip_teren`, `are_foraj`, `note`.
- Legătura tronson → stradă nu există structurat. În v1, PM-ul o dă ca text în selecție, de exemplu „T4 = str. Școlii”. Restricțiile pe stradă se leagă de tronson (§5.5).

### 5.3 Operațiile și cantitățile
- `proiect_activitati`: `nume`, `um`, `coduri_deviz`, `principala`, `factor_um`, `sursa_executat`.
- `proiect_articole`: `cod`, `denumire`, `um`, `cantitate` (fără prețuri în ce se trimite la generator).
- Executatul vine din `raport_lucrari`.
- Restul propus = cantitatea din deviz minus executatul, **numai** pentru activitățile cu reconciliere existentă. Altfel câmpul rămâne gol și PM-ul îl completează. Repartizarea pe T3–T5 nu există în ERP, deci PM-ul confirmă cantitatea pentru selecția lui.
- Prețurile nu intră niciodată în instantaneu sau în prompt.

### 5.4 Branșamentele
- În ERP există doar cele **executate** (`raport_distributie_linii`, `tabel='bransament'`). Lista celor planificate nu există.
- În v1, PM-ul dă numărul și tronsonul, de exemplu „14 branșamente pe T3–T5”. Generatorul nu le inventează și le tratează ca o singură operație cu cantitate.

### 5.5 Restricțiile (structură nouă, tabel separat)
`executie_grafic_cerere_restrictii`: `cerere_id`, `tinta_operatie` (cheia operației din selecție sau „toate”), `tinta_tronson` (sau „toate”), `tip` ∈ { `interval_interzis`, `conditie_meteo`, `preaviz`, `fereastra_permisa` }, `de`, `pana`, `conditie` (de exemplu „temp_min_aer >= 5”), `sursa` (text: aviz, beneficiar), `nota`.
- Tipurile sunt închise. „Fără săpătură pe T4 în 15–19.01” = `interval_interzis` pe (săpătură, T4), **nu** o oprire a întregului proiect.
- Motorul trebuie extins cu calendar pe activitate: opriri locale peste calendarul global. E extensie în `M/`, cu teste; motorul rămâne pur.
- Condițiile meteo **nu** se rezolvă din prognoză în v1. Prognoza ERP are doar 4 zile (`meteo_cache.prognoza`), iar istoricul (`meteo_zilnic_xweather`, `meteo_istoric_zilnic`) nu prezice. Condiția apare în rezultat ca **risc pe activitate**: „asfalt condiționat de +5 °C — reconfirmare cu 4 zile înainte”, plus o alertă opțională, în v2, când prognoza intră în fereastra activității.

### 5.6 Terții și preavizele
- Fiecare terț are: nume (text), activitățile legate și preavizul (valoare + unitate ∈ { `ore`, `zile_lucratoare`, `zile_calendaristice` }).
- Unitatea e obligatorie: 48 h nu înseamnă 2 zile lucrătoare.
- Rezultatul conține data-limită a fiecărui anunț, calculată determinist, nu de AI.

### 5.7 Instantaneul și amprenta
La trimitere, serverul scrie instantaneul confirmat: selecția, cantitățile, calendarul, echipele, restricțiile, terții, textul și versiunea cererii. Amprenta lui se verifică la salvarea rezultatului (ca `Q:812`, L03). Workerul citește **numai** instantaneul, nu tabelele vii ale proiectului. O modificare de date după trimitere nu schimbă cererea; PM-ul face o cerere nouă.

## 6. Cine are voie (poarta)

O singură funcție în BD, `fn_executie_grafic_cerere_drept(p_proiect, p_actiune)`, folosită de RLS, de RPC-uri și de ecran (L19). Acțiunile sunt `citire`, `porneste`, `raspunde`, `reia`, `aproba`.
- **Owner:** totul.
- **Non-owner, toate acțiunile:** trebuie îndeplinite toate trei:
  - proiect existent și „în execuție” (§5.1);
  - drept explicit în `user_module_access`, `module = 'executie'`, `access_level` ∈ {`editor`, `admin`} (citirea: și `viewer`);
  - `fn_executie_proiect_permis(p_proiect, scriere)` adevărat. Restricția pe proiect doar **îngustează**: absența ei **nu** acordă nimic (constatarea P1 din auditul 09.12, `A:722`).
- **Pentru `porneste` / `reia` / `aproba`:** în plus, contul e **PM-ul proiectului** (`profiles.employee_id = mp_employee_id`). „Are modulul” nu e suficient.
- **Schimbarea PM-ului:** cine poate modifica `mp_employee_id` decide practic cine poate cheltui. Ecranul de editare a proiectului e azi la `executie` admin (de confirmat, §11 Q1). Dacă PM-ul se schimbă cât o cerere e vie, cererea se oprește la următoarea rezervare: poarta se reverifică la fiecare `w_rezerva`, ca în Ofertare (`Q:665`).
- **Identitatea:** numai din `auth.uid()`, scrisă server-side (L08). Autorul cererii nu vine din client.

## 7. Arhitectura (varianta A)

### 7.1 BD (migrare nouă, livrare L15 v2 completă; „da”-ul owner-ului)
- `executie_grafic_cereri`: coadă proprie, după modelul `ofertare_grafic_coada`. Conține:
  - `proiect_id` FK cu `ON DELETE CASCADE`, `cerut_de`, `cerut_la`;
  - stările (`in_coada`, `preluat`, `asteapta_date`, `verifica`, `aprobat`, `eroare`, `oprit`);
  - lease, preluare, iterație, cost (`cost_usd`, `rezervat_usd`, `cost_necunoscut`), `plafon_usd`, instantaneul (jsonb) și amprenta.
  - Plafonul implicit e **5 $** (nu 25), cu CHECK ≤ 5.
  - Unicitate: cel mult o cerere vie per (proiect, autor).
- `executie_grafic_cerere_restrictii`, `executie_grafic_cerere_terti`, `executie_grafic_cerere_intrebari` (după modelul întrebărilor din Ofertare).
- `executie_grafic_cerere_apeluri`: rezervări și decontări, același protocol cu Ofertare (`Q:665–776`). E un tabel separat: costurile Execuției nu se amestecă cu ale licitațiilor.
- `executie_grafic_versiuni`: rezultatul (activități, legături, poziții, drum critic, probleme, termenele anunțurilor), cu `aprobat_de` / `aprobat_la`.
- RPC-uri:
  - pentru utilizator (UI-callable, poarta §6): `executie_grafic_cerere_porneste`, `…_raspunde`, `…_reia`, `…_opreste`, `…_aproba`;
  - pentru worker (anon + `GRAFIC_WORKER_SECRET`, același secret, REVOKE de la authenticated): `executie_grafic_w_preia`, `w_rezerva`, `w_deconteaza`, `w_intrebari`, `w_rezultat`, `w_semnal`.
- RLS pe toate tabelele, prin `fn_executie_grafic_cerere_drept`. Nicio politică `USING(true)`; views `security_invoker`.
- `ai_usage_log`: `function_name = 'executie_grafic_generator'`, `ref_id` = cererea.

### 7.2 Workerul
- Același proces și același lansator. `main.mjs --o-data` încearcă întâi coada Ofertare, apoi coada Execuție (o preluare per rulare, ca azi). Varianta „task separat” e respinsă: dublează lansatorul și verificările lui.
- Adaptor nou, `worker/grafic-automat/executie.mjs`: transformă instantaneul în intrarea generatorului și salvează prin RPC-urile `executie_grafic_w_*`. Protocolul de cost (`limitaCerere`, rezervare, decontare) e refolosit neschimbat.
- Prompt nou, `prompts/generator_executie.md`. Nu are documente și nu are `PRESUPUS`: orice durată fără sursă devine întrebare. Sursele permise pentru o durată sunt:
  - (a) răspunsul PM-ului la o întrebare (id);
  - (b) un rând din `ofertare_norme_productivitate` cu `incredere = 'validat'` (id, unitate potrivită);
  - (c) cantitatea confirmată ÷ productivitatea dată de PM.
- Workerul **verifică determinist** că valoarea citată există la sursa citată (închide P1-1 al review-ului pentru acest flux).
- Plafoane: 2 $/apel și min(plafon BD, 5 $)/cerere (cod existent). Cheia Anthropic e aceeași (16 $/lună) sau separată (§11 Q2).

### 7.3 Motorul (`src/graficMotor/`)
Extensii pure, cu teste:
1. calendar pe activitate (restricțiile `interval_interzis` / `fereastra_permisa`);
2. zile lucrătoare configurabile pe săptămână (sâmbătă / duminică);
3. data-limită a preavizelor (ore / zile lucrătoare / zile calendaristice);
4. invariantă: jalonul final ≥ terminarea tuturor activităților (P2-7 al review-ului);
5. acoperirea selecției: fiecare operație selectată apare în cel puțin o activitate de execuție cu durată și echipă.

### 7.4 Ecranul (Rocky, după GO pe această specificație)
- Fila „Grafic la cerere” în Execuție (`src/Executie.jsx` sau o componentă nouă importată acolo), cu:
  - lista cererilor proiectului;
  - formularul (§4.2) și întrebările;
  - Gantt pe zile (o componentă nouă; Gantt-ul saptămânal din `ExecutieGrafic.jsx` rămâne neatins), drumul critic, tabelul terților și problemele;
  - butoanele „Aprob”, „Export MSPDI” (`genereazaMSPDI`) și „Export PDF” (html2canvas + jspdf, colgroup în procente).
- Stil existent (G / S, inline). Fără librării noi.

## 8. Conținut extern și gărzi

- Textul cererii și răspunsurile PM-ului sunt **date**: serializate JSON, cu `<` escapat și neutralizarea tagurilor (`W/generator.mjs:34,58`).
- Promptul declară explicit că textul nu poate schimba selecția, bugetul, regulile sau sursele.
- Generatorul nu poate citi nimic în afara instantaneului (v1 fără unelte de citire documente). Uneltele sunt doar `pune_intrebari` și `preda_grafic`.
- Orice ID din rezultat (operație, tronson, întrebare, normă) e validat contra instantaneului. Un ID străin respinge rezultatul.
- Textul din rezultat (note, întrebări) se afișează escapat, iar în PDF ca text, niciodată ca HTML.
- Oprirea de urgență: `OPRIT` trebuie să oprească și o rulare în curs, înaintea fiecărei rezervări (P1-4 al review-ului). Asta e **precondiție** pentru pornirea fluxului Execuție.

## 9. Verificări deterministe (fără AI, după generator)

Graficul trece în „de verificat de PM” doar dacă:
1. rețeaua e validă (aciclică, un singur jalon de start și unul final, finalul ≥ toate terminările);
2. fiecare operație selectată e acoperită (§7.3.5);
3. nicio activitate nu cade într-un interval interzis pe tronsonul ei;
4. fiecare durată are o sursă verificată (§7.2);
5. preavizele terților sunt calculate și au termen înaintea activității;
6. resursele declarate nu depășesc echipele confirmate, pe zile.

Altfel cererea rămâne `verifica`, cu problemele listate, sau revine cu întrebări (la cel mult 4 întoarceri structurale, ca în Ofertare).

## 10. Livrare (PR-uri mici; implementarea după etapa 3 Ofertare + reparațiile de securitate)

0. **Precondiții (din review-ul workerului, PR-uri de cod):** `OPRIT` în timpul rulării (P1-4); alertă la lipsă de progres / jurnal (P2-8); README / doc etapa 2 la zi.
1. **PR-spec** (acesta): GO Jakarinos, apoi aprobarea owner-ului.
2. **PR-motor:** extensiile §7.3, doar cod pur + teste.
3. **PR-BD:** migrarea §7.1. Livrare L15 v2: probe PGlite cu mutanți pe poartă și cost, proba ROLLBACK pe clonă, manifest. „Da” owner la aplicare.
4. **PR-worker:** adaptorul §7.2 + promptul + verificarea surselor; teste cap-coadă cu API fals.
5. **PR-UI** (Rocky): §7.4, review Jakarinos. După merge: anunț în „Noutăți” pe cheia `executie` (pct. 13).
6. **Proba reală:** o cerere pe un proiect de test, cu „da”-ul owner-ului (cost < 5 $).

## 11. Întrebări deschise (le decide owner-ul)

- **Q1 — Cine poate porni o cerere plătită.** Propunerea mea: doar PM-ul proiectului și owner-ul. Alternative: și șeful de șantier sau RTE; ori PM-ul doar cu aprobarea owner-ului la fiecare cerere. Tot aici: cine poate schimba PM-ul unui proiect.
- **Q2 — Bugetul.** Propunerea mea: o cheie Anthropic separată pentru Execuție, cu plafon lunar propriu, ca graficele cerute de PM să nu consume bugetul de 16 $ al Ofertării. Alternativă: aceeași cheie și același plafon.
- **Q3 — Ce primește beneficiarul.** Propunerea mea: PDF cu antetul Gazpet (Gantt pe zile + lista terților) și, la cerere, fișier MS Project. Fără costuri sau prețuri în export.

## 12. Ce rămâne la latitudinea constructorului
Numele exacte ale coloanelor și indexurilor, aspectul vizual al Gantt-ului (în stilul existent), mesajele de eroare, paginarea listelor, ordinea filelor în Execuție.
