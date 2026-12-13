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
- **Ordinea articolelor** e cea a devizului, stabilă: obiectul (ordinea din deviz), apoi poziția articolului în obiect, apoi id-ul rândului. Aceeași intrare dă mereu aceleași bucăți.
- **Bucata** = un obiect de deviz; un obiect cu peste 50 de articole se taie în părți consecutive de cel mult 50. Pe Șincai ies 15 bucăți (obiectul de 249 de articole = 5 părți).
- **Identitatea bucății o dă programul**, nu modelul: `P01`, `P02` … în ordinea de mai sus. Fiecare bucată are lista exactă de id-uri de articole, iar amprenta ei (SHA-256 peste id-uri + versiunea articolelor) intră în amprenta intrărilor cererii.
- **Completitudinea, verificată înainte de orice apel plătit**: reuniunea bucăților = toate articolele cererii, fiecare articol în exact o bucată. Altfel cererea se oprește cu eroare de program (nu se cheltuie nimic).

### 2. Apelul „cadru” (unul singur)
- Primește: cerințele, răspunsurile, normele, parametrii, lista documentelor și lista bucăților — doar `Pkk`, numele obiectului, numărul de articole și primele 5 denumiri, fără lista integrală.
- Predă cu unealta nouă `preda_cadru` (contractul la §„Contractele uneltelor”) sau predă întrebări (`preda_grafic` cu tip „intrebari”, ca acum).
- Programul pune două jaloane pe fiecare bucată, `Pkk.START` și `Pkk.FINAL`. Cadrul își definește activitățile generale (organizare de șantier, notificări, recepții, jalonul de început și cel final, cu coduri prefixate `C.`) și leagă DOAR jaloane `Pkk.*` și activitățile lui `C.*`.
- **Validarea cadrului, la predare**: fiecare `Pkk` din listă apare cu START și FINAL legate; fiecare `Pkk.FINAL` are drum spre jalonul final al cadrului; fără cicluri între jaloane; nicio referință la un `Pkk` inexistent. Cadrul invalid primește lista erorilor și se corectează (§5).

### 3. Câte un apel pe bucată (conversație nouă, scurtă)
- Primește: răspunsurile, normele, parametrii, rezumatul cadrului (termenul, notele, ce leagă cadrul de `Pkk.START` / `Pkk.FINAL` ale bucății) și NUMAI articolele bucății. Uneltele de citire a documentelor rămân.
- Predă cu `preda_bucata` (contract nou, §„Contractele uneltelor”) sau predă întrebări.
- **Ordinea**: bucățile rulează pe rând (una singură în zbor), în ordinea `P01`, `P02` …; fără concurență în prima versiune — costul și plafonul rămân simplu de urmărit.

### 4. Asamblarea (programul, fără AI)
- **Prefixele**: programul rescrie codurile bucății `X` → `Pkk.X` în `cod`, `parinte` și în ambele capete ale fiecărei legături interne. Codurile primite de la model au cel mult 34 de caractere, ca prefixul (`Pkk.`, 4 caractere) să încapă în limita de 40 a validatorului (`RE_COD`). Un cod predat care începe deja cu `P\d\d.` sau `C.` e respins (coliziune).
- **Jaloanele**: `Pkk.START` → activitățile bucății fără predecesor intern; activitățile fără succesor intern → `Pkk.FINAL`.
- **Acoperirea articolelor**: fiecare articol al bucății apare în `articole_deviz` la cel puțin o activitate a ei; un articol al altei bucăți = respingere.
- **Validarea finală**, pe graficul întreg: coduri unice, toate referințele (părinți, capete de legături) există, fără cicluri, fiecare activitate are drum spre jalonul final, totalurile în `LIMITE` (3000 de activități, 10.000 de legături). Apoi motorul, nemodificat.

### 5. Respingeri și corecturi (lecția r3: respingerile anonime)
- **Fiecare predare așteptată are o identitate pusă de program**: `cadru` sau `Pkk`. Bucata nu mai poartă nume ales de model; o predare se atribuie bucății conversației în care a venit, deci două predări respinse nu pot ajunge sub aceeași cheie.
- **Fiecare respingere se păstrează distinct** (identitatea predării + lista erorilor), până când o predare validă a ACELEIAȘI identități o închide. O corectură închide doar respingerea identității ei.
- **Limita**: cel mult 2 corecturi pe identitate (3 predări în total); a treia respingere oprește cererea cu „predare_invalida” și lista erorilor.
- **Asamblarea nu pornește** cât există o respingere deschisă sau o bucată fără predare validă.
- **Test obligatoriu**: două bucăți respinse, o singură corectură → asamblarea refuză, iar respingerea celeilalte bucăți rămâne vizibilă.

### 6. Starea între apeluri și repornirea
- **Ce se păstrează în BD**, per cerere, pe aceeași preluare: cadrul validat și bucățile validate, fiecare cu identitatea, amprenta intrărilor și versiunea promptului. Rezultatele parțiale nu sunt grafic: nu se publică și nu ajung la motor înainte de asamblare.
- **Continuarea după o eroare sau repornirea workerului**: la preluarea următoare, programul refolosește cadrul și bucățile salvate DOAR dacă amprenta intrărilor și versiunea promptului sunt identice; altfel le aruncă pe toate și pornește de la cadru.
- **Preluarea**: înaintea fiecărei rezervări și înaintea salvării, preluarea trebuie să fie încă a acestui worker (mecanismul existent: PT409 = abandon, nimic scris peste altă preluare).
- **Oprirea (abandon, OPRIT, cerere anulată / schimbată)**: se verifică înaintea fiecărei rezervări. Niciun apel plătit nou după oprire; un apel deja plecat se termină și se decontează, dar rezultatul lui nu se mai salvează și nu se aplică.
- **Rezultatul vechi**: la salvare, BD (`w_rezultat`) compară amprenta intrărilor cu sursele curente (mecanismul existent, L03); un grafic asamblat pe intrări schimbate nu se aplică.

### 7. Întrebările
- **Cadrul întreabă**: cererea se oprește cu întrebările lui, iar bucățile nu mai pornesc.
- **O bucată întreabă**: celelalte bucăți continuă. La final cererea se oprește cu toate întrebările strânse, ca omul să răspundă o singură dată.
- **Agregarea**:
  - aceeași cheie cu text și opțiuni identice = o singură întrebare, cu lista bucăților care au pus-o;
  - aceeași cheie cu conținut diferit = AMBELE se păstrează, marcate „conflict” (cheia primește sufixul bucății);
  - nimic nu se elimină și nimic nu se taie în tăcere.
- **Peste 60 de întrebări distincte** (limita schemei): cererea se oprește cu primele 60 în ordinea bucăților și o notă vizibilă cu numărul celor rămase și bucățile lor. Acestea se pun din nou la rularea următoare, după răspunsuri.
- **Regula existentă rămâne**: o predare de întrebări are cel puțin o întrebare blocantă.

### 8. Problemele motorului din iterația anterioară
- Problema cu cod `Pkk.*` merge la bucata `Pkk`.
- O legătură între bucăți, o problemă pe un cod `C.*`, una fără cod sau una globală (termen, capacitate, drum critic) merge la cadru.
- Regenerarea se face întreagă, ca acum (cadrul și bucățile salvate se aruncă).

## Contractele uneltelor
- **`preda_cadru`**:
  - `{ termen, activitati, legaturi, note? }`, cu `activitati` doar cu coduri `C.*` (cel mult 80);
  - `legaturi` doar între `C.*` și `Pkk.START` / `Pkk.FINAL` (cel mult 500);
  - `termen` și `note` cu schema de azi din `SCHEMA_PREDARE`;
  - chei necunoscute = refuz, ca în `schema.mjs`.
- **`preda_bucata`** (înlocuiește contractul de azi):
  - `{ activitati, legaturi? }`, fără câmpul `obiect`, pentru că identitatea o dă conversația;
  - `activitati` cu cel mult **80** de elemente (limita de azi din `schema.mjs`, păstrată);
  - coduri de cel mult 34 de caractere, fără prefix;
  - `legaturi` doar între codurile bucății (cel mult 1500).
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
- **Costul estimat pe Șincai**: cadrul ~0,5–0,8 $, o bucată ~0,2–0,4 $, deci ~4–6 $ pentru un grafic complet.

## Ce nu se schimbă
- Motorul (`src/graficMotor`), RPC-urile existente, fluxul cu cererea și întrebările, rezervarea și decontarea pe fiecare apel, validarea strictă din `schema.mjs`.
- Ce se adaugă: unealta `preda_cadru`, noul contract `preda_bucata`, împărțirea, asamblarea, agregarea întrebărilor și păstrarea rezultatelor parțiale.
- Dacă păstrarea rezultatelor parțiale cere o coloană sau un RPC nou, aceea e migrare: PR separat, probă pe clonă și „da”-ul owner-ului.
- **Varianta fără migrare**: păstrarea doar în memoria workerului, iar la repornire se pornește de la cadru, cu costul refăcut. Se alege la implementare și se spune explicit.

## Reguli de grafic pentru testul Șincai–Balda (răspunsurile responsabilului tehnic, 13.12.2026)
Ajung la model ca răspunsuri și parametri ai cererii (date, nu instrucțiuni), atât în cadru, cât și în fiecare bucată:
- durata totală 6 luni; un singur front de lucru (proiect mic), cu verificarea lucrului simultan pe tronsoane / locații;
- montaj 120 m/zi (sigur; 100–200 după teren); săpătură 250 mc/zi;
- achizițiile: întâi ce întârzie cel mai mult, restul pe parcurs; în grafic se poate pune achiziția integrală, cu termenele propuse;
- 10–15 zile pentru pașii întrebați; marjă de siguranță 4–5 zile;
- program 8 ore/zi, ture de 10 zile de lucru + 4 libere.

## Ieșire suplimentară: export Excel pentru MS Project
Cerut la test (13.12.2026):
- **Ce este**: un fișier .xlsx generat din graficul calculat de motor (fără AI, fără cost).
- **Coloanele**: denumire lucrare, durată, dată start, dată finish, predecesori (cu tipul și decalajul legăturii, în formatul MS Project, de ex. `12FS+2`), resurse.
- **Unde se face**: pas separat de cod, după ce graficul pe bucăți trece testul.

## Scenarii de test (L25), independente
1. Completitudinea: fiecare articol în exact o bucată; un articol lipsă sau dublat oprește cererea înaintea oricărui apel plătit.
2. Prefixele: cod de 34 de caractere acceptat; cod de 35 respins; cod predat cu `P01.` sau `C.` respins; legăturile interne rescrise la ambele capete.
3. Respingerile: două bucăți respinse și o singură corectură → asamblarea refuză; a treia respingere a aceleiași bucăți oprește cererea.
4. Cadrul: `Pkk.FINAL` fără drum spre jalonul final → respins; referință la un `Pkk` inexistent → respins.
5. Răspuns tăiat la cadru și la o bucată: aruncat integral, reluat de cel mult 2 ori, fiecare reluare cu rezervare proprie.
6. Cost necunoscut la o bucată: cererea se închide, fără apel nou; plafonul socotește rezervarea întreagă.
7. OPRIT sau drept retras între două bucăți: niciun apel nou; nimic salvat.
8. Repornirea cu aceeași amprentă → bucățile salvate refolosite; cu amprentă schimbată → totul de la cadru.
9. Întrebări:
   - aceeași cheie identică în 2 bucăți → una singură;
   - aceeași cheie cu conținut diferit → ambele, marcate „conflict”;
   - 70 de întrebări distincte → 60 predate + nota cu 10 rămase;
   - cadrul întreabă → nicio bucată nu pornește.
10. Problemele motorului: problema cu cod `P03.x` ajunge la P03; legătura P02→P03 și problema globală ajung la cadru.

## Alternative cântărite
- **A — limită 64.000 de tokeni într-o singură conversație**: mai puțin cod, dar riscul ca modelul să gândească tot graficul dintr-o dată rămâne. Owner-ul a ales B.
- **Bucăți decise de model** (forma de acum, cu `preda_bucata` în aceeași conversație): contextul crește la fiecare tură, iar gândirea de la început cuprinde tot. Exact asta a eșuat.
- **Bucăți fără apel „cadru”** (programul leagă bucățile în ordinea devizului): ar pierde ordinea fronturilor și termenul din documente, adică exact partea de judecată.
