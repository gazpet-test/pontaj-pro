# Grafic automat — generarea pe bucăți, în apeluri separate (varianta B)

Decizia owner-ului, 12.12.2026: graficul se generează pe bucăți, în apeluri scurte separate, nu într-o singură conversație lungă.
Runda 2 a documentului (13.12.2026): completat după review-ul Jakarinos (NO-GO r1: identitatea bucăților și respingerile, contractul de completitudine, starea între apeluri, trunchierea / costul necunoscut, poarta pe cheltuială, agregarea întrebărilor, contractele uneltelor).

## De ce
Testul Șincai–Balda Lot 2 (licitația 1: 522 de articole în 8 obiecte, 581 de cerințe, 61 de documente) a eșuat de 4 ori, ~14,3 $ în total, fără grafic.
Ultima încercare, cererea 8 (12.12, cod 15664dc7, după reparația cu fluxul):
- 3 răspunsuri de câte 32.000 de tokeni, toți numai gândire (0 text, nicio unealtă), deși efortul era setat pe „low”;
- motivul probabil: modelul are în față toate cele 522 de articole și încearcă să gândească tot graficul înainte de prima predare.

Remedierea: niciun apel nu mai vede tot graficul. Programul împarte lucrul, iar modelul face câte o parte mică într-un apel separat, cu context mic.

## Cum lucrează

### 1. Împărțirea în bucăți (programul, fără AI)
- **Sursa** e lista `articole` din intrările de azi (`fn_ofertare_grafic_date_intrari`), deja ordonată `ordine NULLS LAST, id`. Fiecare articol are identitatea `ART-<id>` (unică prin construcție) și câmpul text `obiect`.
- **Ordinea obiectelor** = ordinea primei lor apariții în lista de mai sus. Articolele fără `obiect` (null / gol) formează un obiect separat, „(fără obiect)”, pus ultimul. În obiect, articolele rămân în ordinea listei. Aceeași intrare dă mereu aceleași bucăți.
- **Bucata** = un obiect; un obiect cu peste 50 de articole se taie în părți consecutive de cel mult 50. Pe Șincai ies 15 bucăți (obiectul de 249 de articole = 5 părți).
- **Identitatea bucății o dă programul**, nu modelul: `P01` … `P99`, două cifre, în ordinea de mai sus. Peste 99 de bucăți → cererea se oprește cu eroare de program, înaintea oricărui apel plătit (pe Șincai sunt 15).
- **Completitudinea, verificată înainte de orice apel plătit**: reuniunea bucăților = toate codurile `ART-<id>` ale cererii, fiecare în exact o bucată. Altfel cererea se oprește cu eroare de program (nu se cheltuie nimic).

### 2. Apelul „cadru” (unul singur)
- Primește: cerințele, răspunsurile, normele, parametrii, lista documentelor și lista bucăților — doar `Pkk`, numele obiectului, numărul de articole și primele 5 denumiri, fără lista integrală.
- Predă cu unealta nouă `preda_cadru` (contractul la §„Contractele uneltelor”) sau predă întrebări (`preda_grafic` cu tip „intrebari”, ca acum).
- Programul pune două jaloane pe fiecare bucată, `Pkk.START` și `Pkk.FINAL`. Cadrul își definește activitățile generale (organizare de șantier, notificări, recepții, jalonul de început `C.START` și cel final `C.FINAL`, toate cu coduri prefixate `C.`) și leagă DOAR jaloane `Pkk.*` și activitățile lui `C.*`.
- **Validarea cadrului, la predare**: fiecare `Pkk` din listă apare cu START și FINAL legate; fiecare `Pkk.FINAL` are drum spre jalonul final al cadrului; fără cicluri între jaloane; nicio referință la un `Pkk` inexistent. Cadrul invalid primește lista erorilor și se corectează (§5).

### 3. Câte un apel pe bucată (conversație nouă, scurtă)
- Primește: răspunsurile, normele, parametrii, rezumatul cadrului (termenul, notele, ce leagă cadrul de `Pkk.START` / `Pkk.FINAL` ale bucății) și NUMAI articolele bucății. Uneltele de citire a documentelor rămân.
- Predă cu `preda_bucata` (contract nou, §„Contractele uneltelor”) sau predă întrebări.
- **Ordinea**: bucățile rulează pe rând (una singură în zbor), în ordinea `P01`, `P02` …; fără concurență în prima versiune — costul și plafonul rămân simplu de urmărit.

### 4. Asamblarea (programul, fără AI)
- **Prefixele**: programul rescrie codurile bucății `X` → `Pkk.X` în `cod`, `parinte` și în ambele capete ale fiecărei legături interne. Prefixul are mereu exact 4 caractere (`P` + 2 cifre + `.`), deci codurile locale au cel mult 36 de caractere (limita de 40 a `RE_COD`).
- **Coduri rezervate**: un cod local nu poate începe cu `P` + 2 cifre + `.` sau cu `C.` și nu poate fi `START` sau `FINAL` (coliziune cu jaloanele programului) — respingere.
- **Jaloanele**: `Pkk.START` și `Pkk.FINAL` sunt activități cu `jalon: true`, durată 0, fără articole, create de program. `Pkk.START` → activitățile bucății fără predecesor intern (FS, 0); activitățile fără succesor intern → `Pkk.FINAL` (FS, 0).
- **Acoperirea articolelor**: fiecare cod `ART-<id>` al bucății apare în `articole_deviz` la cel puțin o activitate a ei; un cod `ART-` al altei bucăți sau inexistent = respingere.
- **Validarea finală**, pe graficul întreg: coduri unice, toate referințele (părinți, capete de legături) există, fără cicluri, fiecare activitate are drum spre jalonul final, totalurile în `LIMITE` (3000 de activități, 10.000 de legături). Apoi motorul, nemodificat.

### 5. Respingeri și corecturi (lecția r3: respingerile anonime)
- **Fiecare predare așteptată are o identitate pusă de program**: `cadru` sau `Pkk`. Bucata nu mai poartă nume ales de model; o predare se atribuie bucății conversației în care a venit, deci două predări respinse nu pot ajunge sub aceeași cheie.
- **Fiecare respingere se păstrează distinct** (identitatea predării + lista erorilor), până când o predare validă a ACELEIAȘI identități o închide. O corectură închide doar respingerea identității ei.
- **Limita**: cel mult 2 corecturi pe identitate (3 predări în total); a treia respingere oprește cererea cu „predare_invalida” și lista erorilor.
- **Asamblarea nu pornește** cât există o respingere deschisă sau o bucată fără predare validă.
- **Test obligatoriu**: două bucăți respinse, o singură corectură → asamblarea refuză, iar respingerea celeilalte bucăți rămâne vizibilă.

### 6. Starea între apeluri și repornirea
- **Alegerea (fără migrare)**: cadrul și bucățile validate se țin DOAR în memoria workerului, pe durata unei preluări. Nu se scrie nimic parțial în BD, deci nu apare nicio coloană, RPC sau amprentă nouă.
- **Repornirea**: o eroare, o repornire a workerului sau o preluare pierdută aruncă tot ce era în memorie. Preluarea următoare pornește de la cadru, cu costul refăcut, ținut în plafonul cererii (care cumulează peste preluări, ca azi). Persistența rezultatelor parțiale (cu migrare, probă pe clonă și „da”-ul owner-ului) rămâne o opțiune ulterioară, doar dacă testele arată reporniri dese.
- **Preluarea**: rămâne mecanismul existent (PT409 = abandon, nimic scris peste altă preluare). Rezervările trec prin `w_rezerva` sub preluarea curentă.
- **Oprirea (OPRIT, cerere oprită / reluată de altcineva)**: se verifică înaintea fiecărei rezervări ȘI imediat înainte de cererea HTTP, ca azi în `generator.mjs` (oprirea apărută în timpul rezervării: apelul nu pleacă, rezervarea se decontează cu 0). Niciun apel plătit nou după oprire; un apel deja plecat se termină și se decontează, iar rezultatul lui nu se salvează.
- **Rezultatul vechi**: se salvează o singură dată, graficul asamblat, prin `w_rezultat`, care recalculează amprenta intrărilor (mecanismul existent, L03). Bucățile se calculează din aceleași intrări citite o dată la preluare, deci amprenta existentă le acoperă.

### 7. Întrebările
- **Cadrul întreabă**: cererea se oprește cu întrebările lui, iar bucățile nu mai pornesc.
- **O bucată întreabă**: celelalte bucăți continuă. La final cererea se oprește cu toate întrebările strânse, ca omul să răspundă o singură dată.
- **Agregarea folosește DOAR contractul de azi al întrebării** (câmpurile acceptate de `w_rezultat`, aceeași cheie = un singur rând), fără câmpuri noi și fără chei schimbate. Răspunsul se leagă de cheia originală, inclusiv pentru cheile de parametru verificate de RPC (`parametru.data_oi`, `parametru.echipe.*`, `parametru.utilaje.*`).
  - **Aceeași cheie, conținut identic**: o singură întrebare; în `de_ce` se adaugă „(cerută de P01, P03)”.
  - **Aceeași cheie, conținut diferit**:
    - dacă diferă doar textul (`ce_lipseste`, `de_ce`), iar forma e identică (`tip_raspuns`, `unitate`, `optiuni`, `unde_se_salveaza`), se comasează: textul celorlalte variante se adaugă în `de_ce` („Variantă de la P03: …”); `blocanta` și `pe_drum_critic` = SAU; `activitati` = reuniunea;
    - dacă diferă forma, conflictul e semantic și nu se rezolvă automat: cererea se oprește cu eroare de program care listează variantele, iar omul decide (de ex. alege cheia sau reformulează parametrul).
  - **Limitele**: dacă textul comasat trece de 2000 de caractere sau reuniunea `activitati` trece de 200 (limita validatorului și a BD), cererea se oprește cu eroare de program care listează conflictul. Nu se taie.
  - **Chei deja existente în cerere** (unicitatea BD e pe cerere, nu pe iterație; `w_rezultat` ignoră o cheie existentă):
    - o cheie deja răspunsă = predare respinsă, cu corectură: „cheia X are deja răspunsul Y; folosește-l”;
    - **cheie deja pusă și încă deschisă, cu conținut identic** (aceeași formă și același text): se retrimite așa; BD o ignoră, iar întrebarea afișată e aceeași;
    - **cheie deschisă cu conținut diferit**: rândul existent nu se poate actualiza (`ON CONFLICT DO NOTHING`), deci noua variantă s-ar pierde. Cererea se oprește cu eroare de program care listează ambele variante, iar omul decide;
    - **cheie anulată** (stare „anulata”, pusă la oprirea manuală a cererii): o cerere reluată nu o mai poate pune (BD ignoră cheia). Cererea se oprește cu eroare de program care o listează și cere o cerere nouă; nu se pierde tacit;
    - **lista predată conține mereu cel puțin o blocantă**: dacă blocanta e una deja deschisă în BD, se retrimite identic, ca validatorul (`schema.mjs`) și RPC-ul să o accepte; dacă nu există nicio blocantă nouă sau deschisă, eroare de program vizibilă, nu un refuz al RPC-ului.
    - **Ce se poate citi azi la preluare**: intrările (`fn_ofertare_grafic_date_intrari`) dau, pentru întrebările existente, `cheie`, `stare`, `raspuns`, `ce_lipseste`, `tip_raspuns`, `unitate`, `optiuni` și `unde_se_salveaza`, dar NU `de_ce`, `activitati`, `pe_drum_critic` și `blocanta`. **Decizie deschisă pentru owner**:
      - **(C1) fără migrare**:
        - „identic” se compară doar pe câmpurile disponibile;
        - blocanta unei întrebări deja deschise e necunoscută, așa că programul nu o presupune;
        - dacă singura blocantă e una deja deschisă, cererea se oprește cu eroare de program vizibilă („așteaptă răspunsul la întrebările deschise”), nu cu refuzul RPC-ului;
      - **(C2) migrare mică, separată**:
        - intrările primesc și câmpurile lipsă, deci comparația și retrimiterea pot fi complete;
        - e funcție BD, deci probă pe clonă și „da”-ul owner-ului.
      - Până la decizie, implementarea merge pe (C1).
- **Peste 60 de întrebări distincte** (limita schemei):
  - ordinea e întâi cele blocante, apoi celelalte, fiecare grup în ordinea bucăților;
  - se predau primele 59, plus o întrebare de informare cu cheie unică pe iterație (`grafic.intrebari_ramase.iNN`, tip „text”, `unde_se_salveaza` = „grafic”, neblocantă), cu numărul celor rămase și bucățile lor;
  - prima întrebare e blocantă, deci regula „cel puțin o întrebare blocantă” e respectată.
- **Recuperarea celor rămase**:
  - fără migrare, nu e deterministă: ele nu se salvează, iar la regenerare bucățile care au întrebat le pot pune din nou sau nu.
  - **Decizie deschisă pentru owner**:
    - (A) se acceptă acest risc, pe Șincai improbabil (ținta e mult sub 60);
    - (B) migrare separată care salvează întrebările amânate (probă pe clonă + „da”-ul owner-ului).
  - Până la decizie, implementarea merge pe (A), cu riscul scris în raportul cererii.

### 8. Problemele motorului din iterația anterioară
- Problema cu cod `Pkk.*` merge la bucata `Pkk`.
- O legătură între bucăți, o problemă pe un cod `C.*`, una fără cod sau una globală (termen, capacitate, drum critic) merge la cadru.
- Regenerarea se face întreagă, ca acum: cadrul și toate bucățile se generează din nou.
  - Cadrul primește, în plus, problemele lui: codurile `C.*`, legăturile între bucăți, cele fără cod și cele globale.
  - Fiecare bucată primește doar problemele cu prefixul ei, cu prefixul scos.
  - O bucată fără probleme primește aceleași intrări ca la prima iterație.

## Contractele uneltelor
Activitățile și legăturile folosesc EXACT elementele din `SCHEMA_PREDARE` de azi, cu aceleași limite și aceeași validare strictă. Activitățile au obligatorii `cod` și `denumire`. Legăturile au obligatorii `de`, `la` și `tip`; `lag_zile`, `motiv` și `control` sunt opționale (lipsă = decalaj 0). Legăturile puse de program (jaloanele `Pkk`) sunt complete: `tip` „FS”, `lag_zile` 0, `motiv` „jalon bucată”. Se schimbă doar regulile de coduri și listele.
- **`preda_cadru`** — `{ termen (obligatoriu), activitati (obligatoriu), legaturi (obligatoriu), note? }`:
  - **`activitati`** (cel mult 80):
    - coduri `C.` + cel mult 38 de caractere;
    - fără `articole_deviz`;
    - exact o activitate `C.START` și una `C.FINAL`, ambele cu `jalon: true` și durată 0;
    - `parinte` doar spre alt cod `C.*`.
  - **`legaturi`** (cel mult 500):
    - capetele sunt `C.*` sau `Pkk.START` / `Pkk.FINAL` cu un `Pkk` existent;
    - fiecare `Pkk.START` are cel puțin un predecesor;
    - fiecare `Pkk.FINAL` are cel puțin un succesor.
  - **`termen` și `note`**: schema de azi.
  - Chei necunoscute = refuz.
- **`preda_bucata`** (înlocuiește contractul de azi) — `{ activitati (obligatoriu), legaturi? }`:
  - fără câmpul `obiect`, pentru că identitatea o dă conversația;
  - **`activitati`** (cel mult **80**, limita de azi):
    - coduri locale de cel mult 36 de caractere, fără cele rezervate;
    - `parinte` doar spre coduri ale aceleiași bucăți;
    - `articole_deviz` doar cu coduri `ART-<id>` ale bucății (cel mult 5 pe activitate, ca azi);
  - **`legaturi`** (cel mult 1500): doar între codurile bucății;
  - fără cicluri interne.
- **Întrebările** rămân pe `preda_grafic` cu tip „intrebari”, schema de azi.
- Toate regulile stau într-un singur loc, `schema.mjs` (L19), cu teste pentru căile legitime și pentru fiecare refuz.

## Limite și cost
- **Pe apel**:
  - max_tokens 64.000 (la Opus 5.5 gândirea intră în limită) și efort „low”;
  - conversația unei bucăți are cel mult 12 ture.
- **Răspuns tăiat (`max_tokens`) sau refuzat**: se aruncă integral, nimic nu se salvează și starea nu avansează.
  - Răspunsul tăiat poate fi reluat de cel mult 2 ori, atât la cadru, cât și la fiecare bucată; fiecare reluare e un apel nou, cu rezervare și decontare proprii.
  - Refuzul modelului oprește cererea.
- **Cost necunoscut** (rețea, timeout, 5xx, răspuns ilizibil, `usage` lipsă), ca azi în `generator.mjs`: rezervarea întreagă se socotește cost, cererea se închide și nu se face nicio reîncercare plătită automată.
  - 429 / 529 (API ocupat, nefacturat) = decontare 0, cel mult 2 reîncercări cu cheie nouă.
  - O operație BD cu rezultat necunoscut se reia idempotent cu aceeași cheie și se reconciliază înainte de pasul următor.
- **Poarta pe cheltuială**:
  - doar owner-ul sau responsabilul ofertei pornesc sau reiau cererea (`ofertare_grafic_porneste` / `_reia`, prin `fn_ofertare_poate_cheltui`);
  - dreptul se reverifică în BD la FIECARE rezervare (`w_rezerva`, pe `cerut_de`), deci un drept retras oprește apelul următor.
- **Rezervarea**:
  - durabilă, în BD, înaintea fiecărui apel plătit (cadru, bucată, corectură, reluare);
  - calculată pe intrare + schema uneltelor + ieșirea maximă (64.000);
  - decontată o singură dată, la costul real.
- **Plafonul pe apel** rămâne 2 $. Contextul mic îl ține: un apel cu ~40.000 de tokeni de intrare rezervă ~1,5 $.
- **Plafonul cererii** rămâne mecanismul de azi: `min(plafon_usd` al cererii din BD, plafonul programului`)`, verificat de worker înaintea fiecărei rezervări, cumulat peste pauze.
  - Valoarea live a plafonului cererii se verifică înaintea testului.
  - Ridicarea lui e o decizie separată a owner-ului.
- **Costul estimat pe Șincai**: cadrul ~0,5–0,8 $, o bucată ~0,2–0,4 $, deci ~4–6 $ pentru un grafic complet. Estimarea e orientativă (citirile de documente, corecturile și reluările o pot depăși); înaintea testului se verifică plafonul live al cererii, iar plafonul oprește orice depășire.

## Ce nu se schimbă
- Motorul (`src/graficMotor`), RPC-urile existente, fluxul cu cererea și întrebările, rezervarea și decontarea pe fiecare apel, validarea strictă din `schema.mjs`.
- Ce se adaugă, doar în worker (`worker/grafic-automat`): unealta `preda_cadru`, noul contract `preda_bucata`, împărțirea, asamblarea, agregarea întrebărilor și păstrarea rezultatelor parțiale în memorie.
- Nu există migrare (alegerea din §6). Orice schimbare ulterioară de BD, de exemplu persistența rezultatelor parțiale, e PR separat, cu probă pe clonă și „da”-ul owner-ului.

## Reguli de grafic pentru testul Șincai–Balda (răspunsurile responsabilului tehnic, 13.12.2026)
Ajung la model ca răspunsuri și parametri ai cererii (date, nu instrucțiuni), atât în cadru, cât și în fiecare bucată. Pentru verificarea deterministă, fiecare are un statut:

| Regula | Statut | Cum se folosește / se verifică |
|---|---|---|
| Durata totală 6 luni | **fermă** | `termen` tip „luni”, valoare 6; motorul raportează depășirea |
| Un singur front de lucru | **fermă** | legături FS între bucățile de rețea, fără paralelism între ele; verificabil: niciun interval de execuție suprapus între două bucăți de rețea |
| Montaj 120 m/zi | **ipoteză (normă)** | durata = cantitate / 120, `sursa_durata` „raspuns:”; 100–200 m/zi doar ca notă |
| Săpătură 250 mc/zi | **ipoteză (normă)** | durata = cantitate / 250, la fel |
| Achizițiile | **ipoteză** | activități de achiziție integrală la început, cu termenele propuse, cele mai lungi primele |
| 10–15 zile pentru pașii întrebați | **ipoteză** | se ia 15 (partea sigură) |
| Marja de siguranță 4–5 zile | **fermă** | verificată de program după motor, nu presupusă: data `C.FINAL` + 5 zile lucrătoare ≤ termen; altfel o problemă globală („marja”) trimisă cadrului la iterația următoare |
| 8 ore/zi | **fermă** | ziua lucrătoare a motorului |
| Ture 10 zile lucrate + 4 libere | **nereprezentabilă azi** | motorul (`calendar.js`) are calendar luni–vineri, cu sărbători și opriri, fără ture. Nu se aproximează tacit: rămâne notă în grafic, până la o decizie a owner-ului (A: luni–vineri, ca azi; B: calendar de ture în motor, schimbare separată) |

## Ieșire suplimentară: export Excel pentru MS Project
Cerut la test (13.12.2026):
- **Ce este**: un fișier .xlsx generat din graficul calculat de motor (fără AI, fără cost).
- **Coloanele**: denumire lucrare, durată, dată start, dată finish, predecesori (cu tipul și decalajul legăturii, în formatul MS Project, de ex. `12FS+2`), resurse.
- **Unde se face**: pas separat de cod, după ce graficul pe bucăți trece testul. Nu blochează acest design.
- **Ce trebuie fixat înainte**:
  - identificatorul de rând (numărul de ordine din export, folosit în coloana de predecesori);
  - unitățile: durata și decalajul în zile lucrătoare, datele în format zi.lună.an;
  - calendarul: același ca al motorului;
  - un exemplu verificat de import în MS Project.
- **Ce există deja**: motorul are export MS Project XML (`src/graficMotor/mspdi.js`), cu calendar, legături cu decalaj și resurse. Dacă XML-ul se importă bine la responsabilul tehnic, Excelul devine doar o variantă de citit.

## Scenarii de test (L25), independente
1. Completitudinea: fiecare articol în exact o bucată; un articol lipsă sau dublat oprește cererea înaintea oricărui apel plătit.
2. Prefixele: cod local de 36 de caractere acceptat, de 37 respins; cod predat cu `P01.` / `C.` sau egal cu `START` / `FINAL` respins; legăturile interne și `parinte` rescrise la ambele capete; un cod `ART-` al altei bucăți respins; obiect lipsă → bucata „(fără obiect)”; 100 de bucăți → oprire înaintea oricărui apel.
3. Respingerile (cu bucățile rulate pe rând, starea se construiește în test direct pe colectorul de respingeri): două identități cu respingere deschisă și o singură corectură → asamblarea refuză; a treia respingere a aceleiași identități oprește cererea.
4. Cadrul: `Pkk.FINAL` fără drum spre jalonul final → respins; referință la un `Pkk` inexistent → respins.
5. Răspuns tăiat la cadru și la o bucată: aruncat integral, reluat de cel mult 2 ori, fiecare reluare cu rezervare proprie.
6. Cost necunoscut la o bucată: cererea se închide, fără apel nou; plafonul socotește rezervarea întreagă.
7. OPRIT sau drept retras între două bucăți: niciun apel nou; nimic salvat. OPRIT apărut în timpul rezervării: apelul HTTP nu pleacă, decontare 0.
8. Repornirea / preluarea pierdută în mijlocul bucăților: la preluarea următoare se pornește de la cadru, iar plafonul cererii include costul primei preluări.
9. Întrebări:
   - aceeași cheie identică în 2 bucăți → una singură, cu „(cerută de …)”;
   - aceeași cheie, aceeași formă, text diferit → una, cu varianta celeilalte în `de_ce`;
   - o cheie `parametru.echipe.x` comasată își păstrează tipul „numar”, iar RPC-ul o acceptă;
   - text comasat peste 2000 de caractere → eroare vizibilă;
   - 70 de întrebări distincte, din care una singură blocantă și ultima în ordinea bucăților → cea blocantă e prima dintre cele 59, plus întrebarea „rămase 11” cu cheia iterației;
   - aceeași cheie cu forme diferite → oprire cu lista variantelor; reuniune peste 200 de activități → oprire;
   - cheie deja răspunsă → predare respinsă cu răspunsul existent; cheie deschisă identică → retrimisă și acceptată; cheie deschisă modificată → oprire cu ambele variante; cheie anulată → oprire; singura blocantă deja deschisă → retrimisă, iar lista trece de `valideazaIesire` și de RPC; nicio blocantă → eroare de program înaintea RPC-ului;
   - cadrul întreabă → nicio bucată nu pornește;
   - compatibilitatea cu `w_rezultat`, testată pe forma reală a RPC-ului.
10. Problemele motorului: problema cu cod `P03.x` ajunge la P03; legătura P02→P03 și problema globală ajung la cadru.

## Implementarea (21.12.2026, designul aprobat de owner: „Da, scrie codul”)
- **Fișiere**: `worker/grafic-automat/bucati.mjs` (împărțirea, asamblarea, agregarea întrebărilor, problemele pe identitate, colectorul de respingeri — fără AI); `schema.mjs` (`SCHEMA_CADRU`, noul `SCHEMA_BUCATA`, `valideazaCadru`, `valideazaBucata`); `generator.mjs` (apelul plătit, conversația pe identitate, orchestrarea); promptul de bază + câte un rol (`PROMPT_CADRU`, `PROMPT_BUCATA`); `VERSIUNE_PROMPT` = sha256 al ambelor roluri.
- **Deciziile deschise**: implementarea merge pe **C1** (fără migrare) și **A** (întrebările peste 60 nu se salvează), cum scrie la §7.
- **Abateri de la text, cu motivul**:
  - **max_tokens**: 64.000 la bucăți, dar **48.000 la cadru**. Cadrul are contextul mare (cerințele, ~115k tokeni pe Șincai): cu 64.000, rezervarea ar trece de 2 $ la prima citire de document.
  - **Regulile motorului care se văd pe o singură predare** se verifică și în conversație, ca greșeala să se corecteze acolo, nu printr-o regenerare întreagă: categoria și executantul obligatorii, jalon = durată 0, cel mult un articol pe activitate, execuția cu articol (doar în bucăți). Motorul rămâne autoritatea.
  - **Ordinea întrebărilor**: între blocante, întâi cele noi, apoi cele deja deschise, ca primul loc să fie mereu o blocantă nouă.
  - Jaloanele programului au `executant: "Gazpet"` (motorul îl cere pe orice activitate în modul depunere).
- **Rămân pentru PR-uri separate**: marja de 5 zile verificată după motor și regulile Șincai cu statut „fermă” (§„Reguli de grafic…”); exportul Excel pentru MS Project; persistența rezultatelor parțiale.

## Alternative cântărite
- **A — limită 64.000 de tokeni într-o singură conversație**: mai puțin cod, dar riscul ca modelul să gândească tot graficul dintr-o dată rămâne. Owner-ul a ales B.
- **Bucăți decise de model** (forma de acum, cu `preda_bucata` în aceeași conversație): contextul crește la fiecare tură, iar gândirea de la început cuprinde tot. Exact asta a eșuat.
- **Bucăți fără apel „cadru”** (programul leagă bucățile în ordinea devizului): ar pierde ordinea fronturilor și termenul din documente, adică exact partea de judecată.
