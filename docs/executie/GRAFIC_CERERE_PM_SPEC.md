# Grafic de execuție cerut în scris de managerul de proiect — specificație v3 (varianta A + C)

**Stare: v3 APROBATĂ — GO Jakarinos r3 (09.12.2026) și owner-ul a acceptat toate propunerile din §11 („Da la propuneri”, 09.12.2026).** Implementarea: după etapa 3 din Ofertare și reparațiile de securitate (§10.0). Jakarinos a dat NO-GO pe v1 (r1) și pe v2 (r2): `paw-data\out\grafic_pm_spec_r1.log`, `…_r2.log`. v3 răspunde constatărilor r2: dreptul verificat pe contul explicit, asocierea normelor cu operația, cele trei feluri de activitate, grupurile de ferestre, alternarea cozilor fără schimbări în Ofertare, preavizul reevaluat la aprobare, PDF-ul ciornă. Urmează verificarea Jakarinos până la GO, apoi aprobarea owner-ului. Nimic din ce e descris aici nu e implementat.

Decizii luate până acum:
- **Owner, 09.12.2026:** proiectăm funcția și alegem varianta **A + C**.
- **Coordonatoarea, 09.12.2026:**
  - proiectarea o face sesiunea graficului automat;
  - ecranul îl face Rocky, după GO pe această specificație;
  - implementarea vine după etapa 3 din Ofertare și după reparațiile de securitate din 09.12 (§10.0);
  - Ofertare nu primește nimic nou.

Deciziile owner-ului: **§11** (acceptate integral pe 09.12.2026).

Surse:
- recunoașterea Jakarinos: `paw-data\out\grafic_pm_recon_r1.log`;
- review-ul adversarial al workerului: `paw-data\out\grafic_worker_adv_r1.log`;
- review-urile specificației: `paw-data\out\grafic_pm_spec_r1.log`, `…_r2.log`.

Referințe de cod (pe main):
- `Q` = `supabase/migrations/20270214a_ofertare_grafic_coada.sql`
- `A` = `supabase/migrations/20261209a_executie_acces_proiect.sql`
- `R` = `supabase/migrations/20270105a_executie_rest_decontat.sql`
- `M` = `src/graficMotor/`
- `W` = `worker/grafic-automat/`

## 1. De ce

Beneficiarii (diriginți, operatorul de distribuție) cer des, în timpul execuției, un grafic **doar pentru anumite operații**: o porțiune de traseu, branșamentele de pe câteva străzi, o probă, refacerea asfaltului. Azi PM-ul îl face de mână. Scopul este ca PM-ul să scrie cererea în ERP, programul să pună întrebările care lipsesc, iar rezultatul să fie un grafic pe zile, cu legături și drum critic, pe care PM-ul îl aprobă și îl trimite beneficiarului.

**Exemplul de referință (fictiv)**, folosit în toată specificația și în teste:
- rețea PE100; lucrul cerut acoperă tronsoanele T3–T5, ~1.100 m;
- 6 operații: trasare, săpătură, pozare + sudură, 14 branșamente, probă, refacere asfalt;
- start 12.01.2027, fără duminici;
- o echipă de săpătură și una de sudori;
- fără săpătură pe T4 în 15–19.01;
- asfaltul îl face un subcontractor, cu 5 zile lucrătoare anunț, doar peste +5 °C;
- proba se face cu operatorul, anunțat cu 48 h înainte.

## 2. Obiective, non-obiective, anti-obiective

**Obiective v1**
- PM-ul pornește o cerere: alege operațiile și tronsoanele, confirmă cantitățile, dă startul, calendarul, echipele, restricțiile și terții.
- Programul NU ghicește: orice valoare care lipsește devine întrebare.
- **Duratele le calculează programul determinist, nu AI-ul (§7.2).** AI-ul propune structura: activitățile, legăturile și sursa productivității.
- Rezultatul: grafic pe zile, drumul critic, terții cu data-limită a fiecărui anunț, riscurile meteo, problemele găsite. Exportă PDF și MS Project după aprobare (§4.6).
- Costul e controlat ca în Ofertare și **impus în BD** (§7.1).

**Non-obiective v1 (C = restrâns)**
- Fără sincronizare automată cu alocările de personal sau de utilaje.
- Nu scrie în graficul importat (`executie_grafic_revizii` / `executie_grafic_activitati`) și nici în `grafic_activitati`.
- Fără documente (PDF-uri, planșe) în intrare. Vin în v2, după închiderea P1-urilor workerului.
- Fără activități care se întind pe mai multe tronsoane: o activitate de execuție = o operație × un tronson.
- Fără întreruperea unei activități la mijloc (fără preempțiune).
- Ofertare nu se schimbă.

**Anti-obiective (eșec chiar dacă „merge”)**
- Durate inventate prezentate ca fapte.
- Oricine are modulul cheltuie bani AI pe orice proiect.
- Textul liber al PM-ului schimbă drepturi, buget, surse sau reguli.
- Un grafic ajunge la beneficiar fără aprobarea explicită a PM-ului pe acea versiune exactă.

## 3. Variante considerate

| Varianta | Ce e | Compromis | Decizie |
|---|---|---|---|
| A | Flux separat pentru Execuție (coadă, drepturi, versiuni, cost proprii); motorul, generatorul și protocolul de cost refolosite prin adaptoare | Izolare clară; două fluxuri de întreținut | **aleasă** |
| B | Serviciu comun pentru Ofertare și Execuție | Mai puțină duplicare; migrare mare peste coada abia instalată, risc de amestec | respinsă |
| C | v1 restrâns: selecție confirmată → întrebări → calcul → aprobare → export | Livrare rapidă; disponibilitatea și restricțiile sunt confirmări ale PM-ului | **forma v1** |

## 4. Fluxul

1. **Intrarea:** Execuție → proiect → fila „Grafic la cerere” → „Cerere nouă”.
2. **Formularul:**
   - **Textul cererii** (liber, informativ, §8).
   - **Selecția:** perechi (operație, tronson). Operațiile sunt rândurile `proiect_activitati` active ale proiectului; tronsoanele sunt `executie_tronsoane` ale proiectului.
     - Pentru fiecare **operație**, PM-ul alege obligatoriu:
       - `clasa_tehnologica` ∈ { `trasare`, `sapatura`, `pozare_sudura`, `bransament`, `proba`, `umplutura_refacere`, `alta` };
       - `tip_echipa`, din lista închisă a motorului sau `fara_echipa` (permis doar la felul `durata_confirmata`);
       - opțional, normele de productivitate validate pe care le asociază acestei operații (§7.2b).
     - Pentru fiecare **pereche**, PM-ul alege `fel` ∈ { `cantitativ`, `durata_confirmata` }. Implicit: `trasare` și `proba` → `durata_confirmata`, restul → `cantitativ`.
       - `cantitativ`: PM-ul confirmă cantitatea și UM-ul; ERP-ul propune restul doar după regula §5.3.
       - `durata_confirmata`: PM-ul dă durata în zile lucrătoare aici, sau prin întrebare.
     - Pentru fiecare tronson, PM-ul poate nota strada, ca text.
   - **Data de start** și **zilele lucrătoare din săptămână**: implicit luni–vineri; bife pentru sâmbătă și duminică. Sărbătorile legale le aplică motorul.
   - **Termenul cerut** (opțional): data și sursa lui (de exemplu „cerut de diriginte”). Dacă lipsește, graficul arată doar data de final, fără verificare de termen.
   - **Echipele:** pentru fiecare echipă se dau tipul (din lista închisă a motorului), numărul și intervalul disponibil. Se pot da mai multe intervale per tip. ERP-ul propune din `executie_alocari_personal`, PM-ul confirmă.
   - **Restricțiile (§5.5)** și **terții (§5.6)**.
   - **Cheia de idempotență:** un UUID generat la deschiderea formularului.
3. **„Trimite cererea”:**
   - pornește RPC-ul `executie_grafic_cerere_porneste` (poarta `porneste`, §6);
   - acesta validează fiecare ID ca aparținând proiectului și construiește **instantaneul revizia 1** (§5.7).
4. **Generarea:**
   - workerul generează;
   - întrebările îl duc în `asteapta_date`;
   - PM-ul răspunde, fiecare răspuns fiind tipizat (§7.2);
   - „Reia” construiește **revizia n+1** și repune cererea în coadă.
5. **Rezultatul:** fiecare rezultat trece prin verificările deterministe (§9):
   - toate trec → `verifica` („de verificat de PM”);
   - vreuna nu trece → `respins_verificari`, cu problemele listate. Nu se poate aproba; PM-ul poate corecta prin „Reia” cu răspunsuri sau face o cerere nouă.
6. **Aprobarea și exportul:**
   - „Aprob graficul” (§7.1 `aproba`) e atomic, pe versiunea și revizia exacte. Unele avertismente cer **confirmări bifate** (preaviz depășit, risc meteo, §5.5–5.6), salvate cu autorul și ora.
   - **Export:**
     - **PDF ciornă**, cu filigranul „CIORNĂ — neaprobat”, disponibil PM-ului și owner-ului din `verifica`, pentru discuții interne;
     - **PDF final și MS Project (MSPDI)**: numai din versiunea `aprobat`. MSPDI nu are ciornă.

## 5. De unde ia datele

### 5.1 Proiectul și PM-ul
- `executie_proiecte`: `id`, `cod_intern`, `nume`, `beneficiar`, `data_start`, `data_termen`, `site_id`, `activ`, `manual_sistat`, `mp_employee_id` și ceilalți responsabili.
- Legătura cont → PM: `profiles.employee_id = executie_proiecte.mp_employee_id`. E folosită deja de `fn_rest_decontat_drept` (`R:358–370`).
- Predicatul „proiect în execuție” (`activ = true AND manual_sistat IS NOT TRUE`) e o funcție unică în BD (L19). Se aplică la `porneste`, `reia` și `aproba`, **nu** la `citire` și `opreste` (§6).
- **Cine schimbă PM-ul azi:** în UI, owner-ul sau `can_manage_contracts` (`src/Executie.jsx:141,517`; dashboard-ul face update direct pe `executie_proiecte`, `:3180–3187`). Protecția BD a acestei coloane nu e verificată. **Precondiție PR-BD (§10.3):** se verifică și, dacă lipsește, se adaugă controlul în BD al scrierii `mp_employee_id` (cine poate, cu jurnal), cu decizia owner-ului (§11 Q4). Tot acolo se tratează `profiles.employee_id`: cine îl poate schimba, ca un cont să nu devină „PM” prin re-legare.

### 5.2 Tronsoanele
- `executie_tronsoane`: `cod`, `denumire`, `uat`, `km_start_m`, `km_end_m`, `lungime_planificata_km`, `nr_suduri_plan`, `status`, `tip_teren`, `are_foraj`, `note`.
- Strada e text dat de PM în cerere; în v1 nu există legătură structurată tronson → stradă.

### 5.3 Operațiile și cantitățile
- Operațiile sunt `proiect_activitati` cu `activ = true` ale proiectului.
- **Restul propus** se calculează doar dacă activitatea are `coduri_deviz` și `sursa_executat` configurate. Formula, pe proiect: cantitatea articolelor `proiect_articole` cu codurile respective și **nu retrase** (aceeași regulă ca `src/CatalogDevizPanel.jsx`), înmulțită cu `factor_um`, minus executatul din `raport_lucrari` pe acea activitate. Altfel câmpul rămâne gol.
- **Repartizarea pe tronson nu există în ERP:** cantitatea pe pereche (operație, tronson) e întotdeauna confirmată de PM. Restul propus e doar orientativ, la nivel de proiect.
- **Prețurile** nu intră în instantaneu, în prompt sau în export.

### 5.4 Branșamentele
În ERP există doar cele executate (`raport_distributie_linii`, `tabel='bransament'`). În v1, branșamentele sunt o operație ca oricare alta: (operația „branșamente”, tronson) cu cantitatea în bucăți, confirmată de PM.

### 5.5 Restricțiile
Tabel nou: `executie_grafic_cerere_restrictii`.

| Câmp | Valori |
|---|---|
| `tinta_operatie` | un ID din selecție sau `*` |
| `tinta_tronson` | un ID din selecție sau `*` |
| `tip` | `interval_interzis`, `fereastra_permisa`, `conditie_meteo` |
| `de`, `pana` | date |
| `grup` | opțional, doar la `fereastra_permisa`: ferestrele cu același `grup` sunt **alternative** (SAU); grupuri diferite se combină prin ȘI; o fereastră fără grup formează singură un grup |
| `conditie` | pentru meteo: listă închisă (`temp_min_aer_ge` cu valoare în °C, `fara_precipitatii`), plus text descriptiv |
| `sursa` | text |
| `responsabil_reconfirmare` | implicit PM-ul |

**Semantica (motorul, determinist):**
- Restricțiile care se aplică unei activități se combină prin ȘI. Singura excepție: în interiorul unui `grup`, ferestrele sunt alternative (SAU).
- `interval_interzis`: activitatea nu poate avea nicio zi lucrătoare în interval. Motorul o mută după interval; fără preempțiune, activitatea nu se rupe.
- `fereastra_permisa`: pentru **fiecare** grup aplicabil activității, activitatea trebuie să încapă integral într-una dintre ferestrele grupului. Altfel e problemă blocantă.
- `conditie_meteo`: nu mută nimic. Activitatea primește un **risc** cu condiția exactă, responsabilul și data reconfirmării (start − 4 zile, cât acoperă prognoza `meteo_cache`). La aprobare, riscurile meteo cer o bifă „am luat la cunoștință”.
- **Decalajele (lag)** se socotesc în zile lucrătoare ale calendarului proiectului.
- **Disponibilitatea echipelor:** capacitatea pe zi a unui tip de echipă = numărul de echipe ale acelui tip disponibile în ziua respectivă. Planificarea respectă capacitatea; depășirea e problemă blocantă.

### 5.6 Terții și preavizele
Tabel nou: `executie_grafic_cerere_terti`. Câmpuri:
- `nume` (text);
- `activitati_legate`: operații sau perechi din selecție;
- `preaviz_valoare`;
- `preaviz_unitate` ∈ { `ore`, `zile_lucratoare`, `zile_calendaristice` }, obligatoriu.

**Data-limită a anunțului**, calculată determinist:
- **`ore`:** activitatea începe la **08:00 Europe/Bucharest** în ziua ei de start (presupunere declarată în rezultat). Data-limită e momentul care precede acel start cu N ore, calculat în fusul Europe/Bucharest, cu tranzițiile de oră de vară / iarnă.
- **`zile_lucratoare`:** N zile lucrătoare înaintea zilei de start, pe calendarul proiectului.
- **`zile_calendaristice`:** N zile înaintea zilei de start.
- **Termen deja trecut** la momentul rezultatului: avertisment „preaviz depășit”. Cere bifă la aprobare; nu e blocant.

### 5.7 Instantaneul, reviziile și amprenta
- **`porneste`** validează fiecare ID (operație, tronson, normă) ca aparținând proiectului sau tabelului permis și construiește **revizia 1** a instantaneului (jsonb). Revizia conține: selecția (perechi, fel, clasă, tip de echipă, cantități, UM-uri, durate confirmate), calendarul, termenul, echipele, restricțiile, terții, textul cererii și **copiile normelor alese de PM**, cu valoare, UM, context, coeficienți, ID, sursă și **operația căreia i-a fost asociată**. O normă fără asociere nu e folosibilă.
- **`reia`** construiește **revizia n+1** = revizia n + răspunsurile tipizate (valoare, autor, oră, cheia întrebării), sub lock pe cerere. Amprenta (sha256 pe jsonb-ul canonic) se recalculează în aceeași tranzacție.
- **Workerul citește numai revizia curentă**, prin `w_preia`, nu tabelele vii. Modificările ulterioare ale datelor proiectului nu ating cererea.
- **Legarea rezultatului:** `w_rezultat` primește (cerere, revizie, token preluare, amprentă). Refuză dacă revizia nu mai e cea curentă, dacă tokenul nu mai e al preluării active sau dacă amprenta diferă (CAS, L03).
- **Diferența față de Ofertare:** acolo amprenta se recalculează din sursele vii sub lock (`Q:812–825`). Aici sursa e chiar instantaneul înghețat, deci verificarea e egalitatea de amprentă pe revizia curentă.

## 6. Cine are voie (poarta)

### 6.1 Calea utilizatorului (UI-callable, `auth.uid()`)
Funcția unică este `fn_executie_grafic_drept(p_cont uuid, p_proiect bigint, p_actiune text)`, folosită de RLS, de RPC-uri și de calea workerului (§6.2), cu același predicat (L19). RPC-urile utilizatorului o cheamă cu `auth.uid()`.

Termenii din matrice:
- **modul** = rând explicit în `user_module_access` **al contului `p_cont`**, `module = 'executie'`, la nivelul cerut;
- **permis** = predicatul pe **contul explicit**, compus din primitivele existente pe cont (`A:722–735`): `fn_executie_acces_nerestrans_cont(p_cont) OR p_proiect = ANY(fn_executie_acces_lista_cont(p_cont, scriere))`. Scriere = adevărat pentru toate acțiunile în afară de `citire`.
  - **Nu** se folosește `fn_executie_proiect_permis`: aceasta verifică apelantul (`auth.uid()`, `A:737–752`), iar workerul cheamă ca `anon`. Așa predicatul e același pentru UI și pentru worker.
  - Funcțiile existente nu se modifică.
  - Restricția pe proiect doar **îngustează**: dreptul pe modul e cerut separat, deci absența restricției nu acordă nimic singură.

| Acțiune | Owner | PM-ul proiectului | Alt cont |
|---|---|---|---|
| `citire` (cereri, versiuni, întrebări, cost) | da | modul ≥ viewer + permis | modul ≥ viewer + permis (§11 Q5) |
| `porneste`, `reia` | da, proiect în execuție | modul ∈ {editor, admin} + permis + proiect în execuție | **nu** |
| `raspunde` (răspunsuri la întrebări) | da | modul ∈ {editor, admin} + permis | **nu**: răspunsurile sunt sursă de durată, deci le dă doar PM-ul sau owner-ul |
| `opreste` | da | modul ≥ editor + permis; și pe proiect sistat sau inactiv | modul `admin` + permis (oprire de siguranță) |
| `aproba` | da, proiect în execuție | modul ∈ {editor, admin} + permis + proiect în execuție | **nu** |

- „PM-ul proiectului” = `profiles.employee_id = executie_proiecte.mp_employee_id` pentru `p_cont`, verificat la momentul acțiunii.
- Identitatea vine numai din `auth.uid()`, scrisă server-side în `cerut_de`, `raspuns_de`, `aprobat_de` și `oprit_de` (L08).
- Tabelele nu au INSERT / UPDATE / DELETE direct pentru `authenticated`. Toate scrierile trec prin RPC-uri `SECURITY DEFINER`. Provenența (`cerut_de`, revizii, răspunsuri) e imuabilă: triggerul refuză UPDATE pe aceste coloane și DELETE pe revizii.

### 6.2 Calea workerului (anon + `GRAFIC_WORKER_SECRET`)
- RPC-urile `executie_grafic_w_*` verifică secretul (ca `Q:333–342`). Apoi reverifică **dreptul autorului cererii**: `fn_executie_grafic_drept(cerut_de, proiect_id, 'porneste')`. Reverificarea se face la `w_preia`, la fiecare `w_rezerva` și la `w_rezultat`.
- Dacă dreptul a căzut (PM schimbat, drept revocat, proiect sistat), cererea trece în `oprit` cu motivul. Nu se mai rezervă nimic, iar un rezultat sosit după cădere **nu se salvează**. Costul deja decontat rămâne în jurnal.
- **Schimbarea PM-ului:** un trigger `AFTER UPDATE OF mp_employee_id ON executie_proiecte` trece toate cererile vii ale proiectului în `oprit`, cu motivul „pm_schimbat”, în aceeași tranzacție. Nu există predare în v1: noul PM pornește o cerere nouă (§11 Q4).

## 7. Arhitectura (varianta A)

### 7.1 BD (migrare nouă, livrare L15 v2 completă, „da”-ul owner-ului)

**`executie_grafic_cereri`**
- Coloane: `proiect_id` (FK, `ON DELETE CASCADE`), `cerut_de`, `cerut_la`, `cheie_intentie` (uuid, UNIQUE), `stare`, `revizie_curenta`, lease / token preluare, iterație, întoarceri structurale, `cost_usd`, `rezervat_usd`, `cost_necunoscut`, `plafon_usd`, `motiv_oprire`.
- Stări: `in_coada`, `preluat`, `asteapta_date`, `verifica`, `respins_verificari`, `aprobat`, `eroare`, `eroare_reluabila`, `oprit`.
- **Stări vii** = `in_coada`, `preluat`, `asteapta_date`. Cel mult o cerere vie per (proiect, `cerut_de`), prin index parțial UNIQUE.
- `porneste` cu aceeași `cheie_intentie` și același hash al intrării întoarce cererea existentă. Cu altă intrare: refuz.
- **Plafoane impuse în BD:**
  - `plafon_usd` DEFAULT 5, CHECK ≤ 5;
  - rezervarea per apel CHECK ≤ 2 (în tabelul apelurilor);
  - plafon lunar per proiect (§11 Q9), verificat la `w_rezerva` sub lock.

**`executie_grafic_cerere_revizii`**
- Coloane: `cerere_id`, `revizie`, `instantaneu` jsonb, `amprenta`, `creat_de`, `creat_la`.
- Doar INSERT prin RPC; imuabilă.

**Celelalte tabele noi**
- `executie_grafic_cerere_restrictii`, `executie_grafic_cerere_terti` (§5.5–5.6), legate de cerere și copiate în instantaneu.
- `executie_grafic_cerere_intrebari`: cheie, tip răspuns (§7.2), blocantă, răspuns tipizat, `raspuns_de`, `raspuns_la`.
- `executie_grafic_cerere_apeluri`: rezervare / decontare per apel, cu UUID-ul apelului. Același protocol ca `Q:665–776`: rezervare sub lock, decontare atomică cu jurnalul.
- `executie_grafic_versiuni`:
  - legături: cerere, revizie, token preluare;
  - conținut: activități, legături, poziții, drum critic, probleme, riscuri, termenele anunțurilor;
  - aprobare: `stare_verificari` (trecut / respins), `aprobat_de`, `aprobat_la`, `confirmari` (preaviz depășit / meteo, cu autor și oră).

**`ai_usage_log`**
- `function_name` = `executie_grafic_generator` (sau `…_necunoscut` pentru costul necunoscut);
- `ref_table` = `executie_grafic_cereri`, `ref_id` = cererea.
- Rândurile din jurnal **nu** se șterg la ștergerea proiectului: nu au FK spre cerere; păstrarea istoricului financiar e §11 Q10.
- Vizibilitatea jurnalului urmează regula deja existentă pentru `ai_usage_log` (`20261107a_ai_cost_raport.sql`). Funcția nouă nu o lărgește; reparația expunerii preexistente ține de reparațiile de securitate (§10.0).

**RPC-urile**
- **Utilizator:** `executie_grafic_cerere_porneste`, `…_raspunde`, `…_reia`, `…_opreste`, `…_aproba`.
- **`…_aproba` (atomic, CAS)** cere, toate simultan:
  - stare `verifica`;
  - versiunea dată = ultima versiune a cererii;
  - revizia versiunii = revizia curentă și amprenta egală;
  - `stare_verificari = trecut` și zero probleme blocante;
  - zero întrebări blocante deschise;
  - bifele cerute prezente: riscurile meteo și preavizele depășite, **recalculate la momentul aprobării**. Datele graficului nu se schimbă; se refac doar comparațiile cu ora curentă (Europe/Bucharest). Dacă un preaviz a devenit depășit după generare și nu are bifă → refuz, cu lista lui.
  
  Rezultatul: `aprobat`, cu autorul și ora. Două aprobări concurente: una reușește, cealaltă primește refuz.
- **Worker:** `executie_grafic_w_preia` (cu reconcilierea inclusă), `w_rezerva`, `w_deconteaza`, `w_intrebari`, `w_rezultat`, `w_semnal`. Sunt REVOKE de la `authenticated`.

**RLS**
- Toate tabelele au SELECT prin `fn_executie_grafic_drept(auth.uid(), proiect, 'citire')` și nicio politică de scriere pentru client.
- View-urile au `security_invoker`.

### 7.2 Workerul și generatorul

**(a) Procesul**
- Același proces și același lansator.
- **Ofertare nu se modifică:** nici migrare, nici RPC nou.
- **Alternarea cozilor:** la fiecare rulare, workerul încearcă cele două cozi pe rând. Rularea pară (după minutul pornirii / 2) cheamă întâi `ofertare_grafic_w_preia`; rularea impară, întâi `executie_grafic_w_preia`. Dacă prima coadă e goală, o încearcă pe a doua. O singură cerere per rulare.
- **Reconcilierea:** fiecare `w_preia` o face pe a lui înainte de preluare (ca azi `Q:503–555`; noul `executie_grafic_w_preia` după același model). Așadar fiecare coadă e reconciliată și are prima încercare cel puțin o dată la 4 minute: fără înfometare și fără funcție de curățare separată.
- Schimbarea e doar în JS-ul workerului (`main.mjs`), cu teste de regresie pe fluxul Ofertare.
- Adaptorul `worker/grafic-automat/executie.mjs` refolosește `limitaCerere` și protocolul rezervare / decontare.
- **Recuperarea după crash:** dacă la preluare există apeluri decontate în iterația curentă, fără rezultat salvat, cererea trece în `eroare_reluabila`, **fără regenerare automată**. Reluarea plătită o decide PM-ul („Reia”). Asta închide, pentru acest flux, P2-5 din review-ul workerului.
- **`OPRIT`** (fișierul) e verificat înaintea fiecărei rezervări, nu doar la pornire (precondiție §10.0).

**(b) Contractul tipizat al duratelor (AI-ul NU dă durate)**
- **Trei feluri de activitate**, fiecare cu regulile ei de acoperire și resurse.
- **Activitățile cantitative** (pereche cu `fel = cantitativ`) au structura `{ operatie_id, tronson_id, cantitate, um, tip_echipa, productivitate_sursa, nr_echipe }`. `tip_echipa` e cel declarat pe operație. `productivitate_sursa` e una dintre:
  - `{ tip: 'norma', norma_id }`: o normă din copiile din instantaneu, `incredere = 'validat'`, **asociată de PM acestei operații** (§5.7). Unitatea ei trebuie să fie „<um>/zi/echipă”, cu același `<um>` ca al cantității; altfel refuz.
  - `{ tip: 'raspuns', intrebare_cheie }`: un răspuns de tip `productivitate`, cu `{ valoare > 0, um_cantitate, pe: 'zi_echipa' }`, la o întrebare **cheiată pe această operație sau pe această pereche** (cheia conține `operatie_id` și, după caz, `tronson_id`). Un răspuns dat pentru altă operație nu e acceptat.
- **Activitățile cu durată confirmată** (pereche cu `fel = durata_confirmata`) au structura `{ operatie_id, tronson_id, tip_echipa, durata_sursa }`. `durata_sursa` = valoarea din formular sau un răspuns `durata_zile` cheiat pe **această pereche**. Nu au cantitate.
- **Jaloanele** (start, final, anunțuri către terți) au durată 0, fără pereche și fără resurse. Le propune generatorul, le verifică motorul.
- Durata unei activități cantitative o calculează **workerul**: `durata = ceil(cantitate / (productivitate × nr_echipe))` zile lucrătoare. `nr_echipe` e întreg ≥ 1 și nu poate depăși echipele confirmate de acel tip. Coeficienții normei (de exemplu teren, sezon) se aplică doar dacă sunt în copia normei și au condiția îndeplinită de datele cererii; altfel coeficient 1 și avertisment.
- **Tipuri de răspuns:** `productivitate`, `durata_zile`, `numar_echipe`, `data`, `alegere`, `text`. Doar primele două pot fi sursă de durată. Un răspuns despre echipe sau un text nu e acceptat ca durată.
- **Fără `PRESUPUS`:** generatorul are doar uneltele `pune_intrebari` și `preda_grafic`. Promptul nou e `prompts/generator_executie.md`.

### 7.3 Motorul (`src/graficMotor/`, extensii pure cu teste)
1. **Calendarul proiectului:** zilele săptămânii configurabile. Sâmbăta lucrătoare e deja exprimabilă ca excepție față de luni–vineri (`M/mspdi.js` `exceptiiCalendar`).
2. **Restricțiile pe activitate (§5.5):** mutarea în afara intervalelor interzise, încadrarea în ferestre pe grupuri (SAU în grup, ȘI între grupuri), fără preempțiune.
3. **Capacitatea pe tip de echipă și zi**, din intervalele confirmate.
4. **Datele-limită ale preavizelor (§5.6)**, cu Europe/Bucharest și ora de vară / iarnă.
5. **Invariante:**
   - jalonul final ≥ toate terminările;
   - un singur jalon de start;
   - **acoperirea:** fiecare pereche din selecție apare în **exact o** activitate de felul ei (cantitativă: cantitatea = cea confirmată, exact; cu durată confirmată: durata = cea confirmată). Nicio activitate nu acoperă o pereche din afara selecției, iar jaloanele nu acoperă perechi.
6. **Succesiunea tehnologică obligatorie**, pe același tronson, după `clasa_tehnologica` aleasă de PM. E un tabel de configurare în cod, alegerea mea, editabil:
   - trasare → săpătură → pozare_sudura → proba → umplutura_refacere;
   - branșament după pozare_sudura și înainte de proba.

   Legătura lipsă e problemă blocantă. Clasa `alta` nu are succesiuni obligatorii: e o alegere explicită a PM-ului, salvată și afișată în rezultat („fără verificare de succesiune”). Nu există operații neclasificate.
7. **Exportul MSPDI:** sarcinile primesc constrângeri „Start No Earlier Than” la data calculată. Restricțiile și riscurile apar în notele sarcinii, iar calendarul proiectului (cu sâmbetele) în excepții. **Proba de concordanță:** XML-ul re-citit dă aceleași date de start / final (test automat); o dată, manual, importul real în MS Project.
8. **Regresii:** toate testele existente din Ofertare pentru motor și MSPDI trec neschimbate. Extensiile sunt opt-in, prin parametri noi.

### 7.4 Ecranul (Rocky, după GO pe specificație)
- Fila „Grafic la cerere” în Execuție. Conține lista cererilor, formularul (§4.2), întrebările cu câmpuri tipizate, Gantt pe zile (componentă nouă; `ExecutieGrafic.jsx` rămâne neatins), drumul critic, terții, riscurile, problemele și butoanele `Aprob` / `Export`.
- Butoanele apar după `fn_executie_grafic_drept`, dar **decizia e în BD**: UI-ul doar ascunde.
- Textul extern se afișează escapat; în PDF apare ca text.
- PDF: html2canvas + jspdf, colgroup în procente. MSPDI: `genereazaMSPDI` extins.
- Stilul existent (G / S, inline). Fără librării noi.

## 8. Conținut extern și gărzi
- **Textul cererii și răspunsurile `text`** sunt date: se serializează JSON, cu `<` escapat și tagurile neutralizate (`W/generator.mjs:34,58`). Nu pot schimba selecția, bugetul, regulile sau sursele.
- **Generatorul vede numai instantaneul.** Nu are unelte de citire.
- **ID-urile** se validează de două ori: la construirea instantaneului (`porneste`, `reia`) și în rezultat (`w_rezultat`). Un ID străin respinge rezultatul.
- **Textul AI** din rezultat (note, întrebări) se afișează escapat.
  - **PDF-ul ciornă** îl include, sub filigranul „CIORNĂ — neaprobat”: e pentru discuție internă.
  - **Exportul final** (PDF, MSPDI) îl include doar din versiunea aprobată.

## 9. Verificări deterministe (worker + BD, după generator)
Rezultatul ajunge în `verifica` **numai** dacă trec toate verificările de mai jos; altfel ajunge în `respins_verificari`, cu problemele listate.
1. Rețeaua e validă (§7.3.5) și fiecare activitate de execuție respectă succesiunea obligatorie (§7.3.6).
2. Fiecare pereche e acoperită exact o dată, de felul ei (§7.3.5); activitățile cantitative și cele cu durată confirmată au `tip_echipa` (sau `fara_echipa` doar la cele cu durată confirmată).
3. Fiecare durată vine din contractul §7.2b, cu sursă existentă în revizia curentă și UM compatibil.
4. Nicio zi lucrătoare a unei activități nu cade în `interval_interzis`. Pentru fiecare grup de `fereastra_permisa` aplicabil, activitatea încape într-una dintre ferestrele grupului.
5. Capacitatea pe tip de echipă și zi e respectată.
6. Fiecare terț are data-limită calculată. Preavizele depășite și riscurile meteo apar în rezultat (bifă la aprobare, nu blocante).
7. Dacă există termen cerut: finalul ≤ termen; altfel problemă blocantă (cu întrebarea către PM la reluare).

**Întoarceri structurale:** cel mult 4 (ca în Ofertare), apoi întrebare către PM.

## 10. Livrare

### 10.0 Precondiții, legate de commituri și de instalare
- **OPRIT verificat înaintea fiecărei rezervări + alertă la lipsă de progres / jurnal** (P1-4 și P2-8 ale review-ului workerului). PR mergeuit, iar commitul instalat pe server e trecut în `automatizari` id 182.
- **Reparațiile de securitate din 09.12** (funcții edge, RLS, inclusiv expunerea `ai_usage_log` și semantica `fn_executie_acces_nerestrans_cont`): PR-urile mergeuite, migrările aplicate. Commiturile se trec aici la GO.
- **Etapa 3 din Ofertare:** mergeuită (decizia coordonatoarei despre ordine).

### 10.1–10.6 Pașii
1. **PR-spec** (acesta): GO Jakarinos, apoi aprobarea owner-ului pe §11.
2. **PR-motor (§7.3):** cod pur + teste + regresii Ofertare + concordanța MSPDI.
3. **PR-BD (§7.1):**
   - controlul `mp_employee_id` / `profiles.employee_id` (§5.1);
   - livrarea L15 v2: PGlite cu mutanți pe poartă, cost și aprobare; ROLLBACK pe clona 176; manifest;
   - **probe PostgreSQL reale pe clonă, cu roluri reale și două sesiuni:** schimbarea PM-ului în timpul cererii, revocarea dreptului, rezervări concurente, oprire, rezultat pe revizie veche, aprobări concurente, recuperare după crash, izolarea de coada Ofertare.
   
   Aplicarea cere „da”-ul owner-ului.
4. **PR-worker (§7.2):** adaptor, prompt, contractul duratelor, alternarea cozilor (fără schimbări în Ofertare) cu teste de regresie pe fluxul Ofertare, teste cap-coadă cu API fals.
5. **PR-UI (Rocky, §7.4):** review Jakarinos; după merge, anunț în „Noutăți” pe cheia `executie` (pct. 13).
6. **Proba reală:** o cerere pe un proiect de test, cu „da”-ul owner-ului (cost < 5 $).

### 10.7 De tranșat la implementare (Jakarinos r3, GO pe specificație)
- **Alternarea cozilor (PR-worker):** alternarea se face între preluările **efective**, nu după paritatea minutului, iar starea ei se păstrează peste reporniri (de exemplu un fișier mic de stare lângă jurnal). Probe pentru rulări lungi și porniri sărite: fiecare coadă primește prima încercare la cel mult două preluări efective.
- **Consumul de echipe la `durata_confirmata` (PR-worker + motor, contract validat în PR-BD):** o echipă pe zi de tipul declarat; zero pentru `fara_echipa`. Test obligatoriu: două activități suprapuse, capacitate unu → problemă blocantă.

## 11. Decizii ale owner-ului (09.12.2026: „Da la propuneri” — toate propunerile de mai jos sunt decizii)
- **Q1 — Cine pornește o cerere plătită.** Propun: doar PM-ul proiectului și owner-ul. Alternative: și șeful de șantier / RTE; sau PM-ul doar cu aprobarea owner-ului pe fiecare cerere.
- **Q2 — Cheia API.** Propun: cheie separată pentru Execuție, cu plafonul lunar ei în consolă, ca să nu consume cei 16 $ / lună ai Ofertării.
- **Q3 — Ce primește beneficiarul.** Propun: PDF cu antetul Gazpet (Gantt pe zile, terți, riscuri) și, la cerere, MS Project. Fără costuri sau prețuri.
- **Q4 — Schimbarea PM-ului.** Propun: cererile vii se opresc, iar noul PM pornește alta, fără predare. PM-ul îl pot schimba owner-ul și `can_manage_contracts` (ca azi), cu jurnal în BD.
- **Q5 — Cine vede cererile și graficele.** Propun: owner-ul, PM-ul și oricine are modulul Execuție (≥ viewer) pe proiectele permise. Alternativă: doar owner-ul, PM-ul și echipa proiectului (RTE / RTS / șef de șantier).
- **Q6 — Proiect sistat sau inactiv.** Propun: se pot citi și opri cererile; nu se pot porni, relua sau aproba.
- **Q7 — Export ciornă.** Propun: PDF cu filigran „CIORNĂ” (cu notele generatorului) pentru PM și owner, doar intern; MS Project numai după aprobare.
- **Q8 — Preaviz depășit și riscuri meteo.** Propun: nu blochează, dar cer bifa „am luat la cunoștință” a PM-ului la aprobare, salvată.
- **Q9 — Limita cererilor repetate.** Propun: 5 $ pe cerere și cel mult 15 $ pe lună pe proiect, impuse în BD.
- **Q10 — Istoricul costurilor.** Propun: rândurile din `ai_usage_log` rămân și după ștergerea proiectului sau a cererii.

## 12. Ce rămâne la latitudinea constructorului
- Numele exacte ale coloanelor și indexurilor.
- Aspectul vizual al Gantt-ului, în stilul existent.
- Mesajele de eroare.
- Paginarea (citiri complete, L23).
- Ordinea filelor în Execuție.
- Conținutul exact al tabelului de succesiuni (§7.3.6), cu condiția să fie în cod, testat și editabil.
