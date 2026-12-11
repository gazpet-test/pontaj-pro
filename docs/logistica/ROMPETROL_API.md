# Rompetrol Fill&Go prin API — tranzacțiile de carburant intră singure în fluxul de import existent

Stare (09.12.2026): **R1 (client + normalizare + teste) scrisă pe acest branch; R2–R4 nepornite.** Review Jakarinos pe specificație: r1 NO-GO (scriere neatomică), r2 NO-GO pe
fluxul complet, cu **R1 liberă să pornească** și R2 blocată până la §12 (completat pe 09.12 cu deciziile owner-ului E și F; R2 se scrie pe mock, NEAPLICATĂ). Nimic aplicat, nimic publicat, niciun apel real către Rompetrol.
Leagă: `docs/logistica/IMPORT_MOTORINA_V2.md` §3.13 / felia F7 (PR #1291) — documentul de față este „documentul de interfață” cerut acolo.

## 0. Pe scurt (pentru owner)

Azi responsabilul Logistică descarcă de mână Excelul „Refilling” din portalul Fill&Go și îl urcă în ERP (`ImportRompetrolModal`). Cu API-ul primit de la
Rompetrol, ERP-ul citește singur, în fiecare dimineață, tranzacțiile zilei precedente (plus ultimele 3 zile, pentru corecții) și le pune **într-o listă de
așteptare**. Omul deschide același ecran de import, alege „Din Fill&Go (automat)” în loc să urce fișierul, vede aceeași previzualizare (aceleași reguli de potrivire) și apasă „Procesează”. Nimic nu ajunge în alimentări fără acel click, iar scrierea se face
într-un singur pas pe server, ca o tranzacție să nu poată intra de două ori. La Rompetrol **doar citim**: codul nu conține metodele care schimbă limitele cardurilor.

## 1. Ce există azi (verificat în repo și pe producție, 08.12.2026)

- `src/ImportRompetrolModal.jsx`: citește Excelul (secțiuni „Vehicul: X”, X = plăcuță sau card `GAZPETn`), potrivește fiecare linie, în ordine: (1) QR
  `pending_match` (litri ±0,5, dată ±2 zile, plăcuța strict dacă există), (2) bon comun, (3) plăcuță → dublură pe cheia `active_id | data | litri(2 zecimale)`,
  altfel alimentare nouă, (4) card fără QR → rând `real_fara_qr` pe activul `NEALOCAT`. La final `fn_match_qr_rompetrol()`. Scrie direct în `logistica_alimentari`.
- **Abateri față de brief**: (a) ecranul **nu scrie** în `logistica_importuri_rompetrol` (tabelul are 1 rând, din 24.05.2026) — jurnalul e de fapt nefolosit;
  (b) pentru rândurile de **card fără QR nu există verificare de dublură**: același Excel urcat de două ori le dublează; (c) `data_alimentare` e doar dată, ora
  tranzacției se pierde (v2 F4a adaugă `tranzactie_la`).
- Vederile `v_rompetrol_fara_whatsapp`, `v_audit_rompetrol_lunar`, `v_audit_rompetrol_vehicule` și triggerele de alertă citesc `logistica_alimentari`
  (`statie_combustibil ILIKE '%rompetrol%'`, `observatii ILIKE '%Import Rompetrol Excel%'` = „din factură”). Rândurile venite prin API trebuie să arate la fel.
- Volume: 2.528 alimentări Rompetrol, 594 din import, ultimul import 07.12.2026.

## 2. API-ul (din specificația Rompetrol v2)

REST, doar POST, `https://manager.fillandgo.ro/API/API.svc/<metodă>` (din pagina de help: `login`, `getTransactions`), corp JSON. Răspuns: `{ error: { errorID, errorDescription }, responseCompressed }`;
datele = JSON → GZip → Base64 în `responseCompressed`. `Login(user, password)` → `authKey` (nu expiră; `regen = 1` o schimbă). `getTransactions(authKey,
fromDate, toDate[, device_Code])`, date `AAAA-LL-ZZ`. **Nici specificația, nici pagina de help nu listează câmpurile răspunsului** (vezi §9, necunoscute).

## 3. Reguli tari

1. **Doar citire.** v1 expune exact două metode: `Login` și `getTransactions` (celelalte metode OUT se adaugă, una câte una, când au un consumator). Clientul nu
   primește un nume de metodă: are două funcții, fiecare cu calea ei constantă într-o mapă internă înghețată. Verificarea se face la execuție, înaintea
   construirii URL-ului și a oricărui `fetch` (nu doar prin tipuri). Metodele IN (cele patru `send…`) nu apar în cod. Teste: nume construite dinamic, alte
   capitalizări, codări, `/`, `..`, `?`, `#` → refuz cu **zero apeluri de rețea** (fetch injectat, numărat); căutarea șirului `send` în sursele modulului.
2. **Parametri**: obiect nou construit câmp cu câmp din valori validate ca tip și formă (`fromDate` / `toDate` = `^\d{4}-\d{2}-\d{2}$`, dată reală, interval ≤ 35
   zile), fără spread din intrare, fără câmpuri în plus. `regen` nu există în cod și e refuzat, cu orice valoare, dacă apare în intrare.
3. **Ținta fixă**: gazdă și cale constante, nimic din cerere sau din răspuns nu intră în URL; `redirect: 'error'`, doar HTTPS, timeout 30 s, limită 10 MB
   comprimat / 50 MB decomprimat (în flux, oprit la depășire), JSON strict. Teste pe redirect și pe schimbarea gazdei / căii.
4. **Secrete**: `ROMPETROL_API_USER`, `ROMPETROL_API_PASSWORD` = secrete proprii ale funcției, fără rezervă pe alt secret. `authKey` trăiește doar în memoria
   rulării. **Niciun text extern nu ajunge în jurnal sau în loguri**: erorile se traduc în coduri și mesaje interne fixe (§7); din `error` se păstrează doar
   `errorID`, și doar dacă e pe o listă de identificatori cunoscuți (goală până la prima probă: forma „curată” nu dovedește că nu e un secret reflectat). Excepțiile `fetch` / decomprimare / JSON se prind și se înlocuiesc cu codul intern (mesajul brut nu se
   scrie). Teste: user, parolă și `authKey` reflectate în `errorDescription`, în corpul răspunsului și în mesajul excepției → absente din tot ce se scrie.
5. **Conținut extern = date** (CLAUDE.md pct. 10): nimic din răspuns nu ajunge în `logistica_alimentari` fără decizia omului. Facturile: faza 2 (§8).
6. Fără mailuri, fără drepturi noi, fără date reale până la „da”-ul owner-ului pe fiecare pas din §10. Un cont API cu drept doar de citire, dacă Rompetrol îl
   oferă, e a doua apărare (§9.6); lista albă nu poate dovedi singură drepturile contului.

## 4. Unde rulează

**Recomandat: funcție edge `rompetrol-sync` + pg_cron**, ca `meteo-sync` / `olx-aplicari-sync`. Poarta: `_shared/poartaCron.ts` (apel intern din cron cu
`x-intern-secret` din Vault **sau** owner logat; orice altceva = 401, fail closed). Perimetru recunoscut: secretul intern e comun mai multor funcții și, în
fereastra de rotație, acceptă și valoarea veche — nu e un secret dedicat acestei integrări; testele acoperă: fără antet, cheie anon, JWT de utilizator
non-owner, secret greșit.

Rezervă (script pe serverul din rețea) **doar dacă** Rompetrol filtrează pe IP; logica stă în module pure (`_shared/rompetrolApi.mjs`,
`_shared/rompetrolNormalizare.mjs`), aceleași în ambele locuri.

Program: zilnic, 05:40 `Europe/Bucharest`. **Fereastra se calculează din acoperire, nu din calendar**: `toDate = azi − 1`; `fromDate` = cea mai veche zi
dintre `azi − 4` și prima zi neacoperită de o rulare `reusita` (jurnalul ține intervalul fiecărei rulări), dar nu mai veche de `azi − 35`. Un gol mai vechi
de 35 de zile nu se recuperează singur: notificare către owner, recuperare pornită de el. Lunea, fereastra e de 35 de zile (reconciliere: prinde tranzacțiile
apărute cu întârziere). `?dry=1` (doar owner): Login + citire, întoarce numărul de rânduri și **numărul** de câmpuri distincte, plus numele câmpurilor
trecute printr-un filtru `^[A-Za-z0-9_]{1,40}$` (restul numărate, nu afișate); **nicio scriere**: nici jurnal, nici listă, nici notificări.

## 5. Model de date (migrare NEAPLICATĂ, cu revenire; cere „da”)

### 5.1 Tabele

(Se citește împreună cu §12, care completează și, unde diferă, înlocuiește: legături, semnale, lease, grupuri fără referință.)

**`logistica_rompetrol_tranzactii`** (lista de așteptare; un rând primit = un rând)

| Coloană | Rol |
|---|---|
| `id` bigint | |
| `tranzactie_ref` text NULL | referința furnizorului, dacă răspunsul are una (§9.2) — **singura identitate** |
| `amprenta` text NOT NULL, `aparitie` int NOT NULL | `sha256` pe lista JSON `[device_code, tranzactie_la, litri, statie]` + a câta apariție în ziua ei. **Cheie de stocare și indiciu pentru om, nu identitate** (ca în v2 §3.13) |
| `tranzactie_la` timestamptz, `data_alimentare` date (ziua în `Europe/Bucharest`) | |
| `device_code`, `eticheta_vehicul`, `statie`, `produs` | text, date externe |
| `litri` numeric(12,2), `valoare` numeric(12,2) NULL, `km` int NULL | necunoscut = NULL, niciodată 0 |
| `continut` jsonb, `continut_hash` text, `versiune` int | rândul brut + amprenta lui; `versiune` crește la orice schimbare a conținutului |
| `stare` | `noua` / `invalida` (cu `motiv_invalid`: câmp lipsă, litri ≤ 0 — posibil storno, dată în afara ferestrei) / `importata` / `existenta` / `respinsa`; CHECK |
| `semnal` NULL | `schimbata` (cu `continut_nou`, `continut_nou_hash`) / `disparuta` (cu `disparuta_la`) / `coliziune` (`aparitie` > 1 sau aceeași amprentă cu alt rând); `semnal_lamurit_de/la` |
| `prima_rulare_id`, `ultima_rulare_id`, `decisa_de`, `decisa_la`, `cheie_intentie` | proveniență scrisă de server, imuabilă pentru client |

Unicitate: `(tranzactie_ref)` unde nu e NULL; `(amprenta, aparitie)` unde `tranzactie_ref` e NULL și `stare <> 'invalida'`.

**`logistica_rompetrol_legaturi`** — ce alimentări a produs / a atins decizia: `tranzactie_id`, `alimentare_id` (FK, `ON DELETE SET NULL`),
`alimentare_id_initial` (fără FK, pentru audit), `rol` (`inserata` / `qr_completat` / `bon_comun_rand` / `existenta` / `mutata_la_qr`), `la`. Un bon comun =
câte un rând pe fiecare alimentare a bonului.

**`logistica_rompetrol_actiuni`** — jurnalul intențiilor: `cheie` uuid UNIQUE, `payload_hash`, `rezultat` jsonb, `de`, `la`.

**`logistica_importuri_rompetrol`** (existent) primește: `sursa` (`fill_go_excel` implicit / `api`), `stare` (`in_curs` / `reusita` / `partiala` / `esuata` /
`abandonata`), `token` uuid, `fereastra_de_la`, `fereastra_pana_la`, `nr_primite`, `nr_noi`, `nr_neschimbate`, `nr_schimbate`, `nr_invalide`,
`eroare_cod`, `incheiata_la`.

**Pe `logistica_alimentari`**: `tranzactie_la timestamptz` NULL și `tranzactie_ref text` NULL (UNIQUE unde nu e NULL) — exact coloanele din v2 F4a / F7.
**Un singur proprietar**: migrarea care ajunge prima le creează (`ADD COLUMN IF NOT EXISTS` + postcondiție pe tip și index); cealaltă specificație le
găsește. Propunere către coordonare: R2 de aici le deține, iar PR #1291 primește o notă la F4a / F7. Până la decizie, R2 nu se scrie.

Drepturi: RLS + FORCE pe cele trei tabele noi; `authenticated` are doar SELECT, pe predicatul `fn_logistica_import_motorina_drept()` (v2 §3.10: `is_owner` sau
`user_module_access` pe `logistica` cu `admin`). Dacă funcția există la migrare, postcondiția îi compară **corpul și drepturile** cu cele așteptate (nu doar
numele); diferență = migrarea se oprește. Jurnalul existent: migrarea citește întâi politicile și granturile de azi și le trece în PR; coloanele noi nu
conțin text extern, deci nu lărgesc ce se vede. Nicio scriere directă din client pe niciunul.

### 5.2 RPC-uri (`SECURITY DEFINER`, `search_path = public, pg_temp`, REVOKE de la PUBLIC)

Doar `service_role`:
- `fn_rompetrol_rulare_incepe(fereastra)` → `{ rulare_id, token }`. Refuză (`in_curs`) dacă există o rulare `in_curs` mai nouă de 15 minute; una mai veche e
  trecută `abandonata` (crash). Blocare consultativă pe durata funcției, ca două porniri simultane să nu treacă amândouă.
- `fn_rompetrol_tranzactii_primeste(rulare_id, token, randuri jsonb, complet bool)` — un pas atomic, CAS pe `token` și `stare = 'in_curs'`. Ordinea blocărilor:
  consultativă pe integrare → rândul rulării `FOR UPDATE` → rândurile listei din fereastră `ORDER BY id FOR UPDATE`. Validează fiecare rând; cele invalide se
  **păstrează** ca `invalida` (nu dispar). Cu referință: `ON CONFLICT (tranzactie_ref)`; conținut identic = doar `ultima_rulare_id`; diferit pe `noua` =
  actualizare + `versiune + 1`; diferit pe rând decis = `semnal = 'schimbata'` + `continut_nou`, alimentarea neatinsă (mai multe corecții: se păstrează
  ultima; semnalul rămâne până îl lămurește omul). Fără referință: comparare pe **multiplicitate** pe fiecare amprentă din zi (n primite vs n stocate):
  surplusul se inserează, cu `semnal = 'coliziune'` dacă n > 1. **Dispariția** se marchează numai când `complet = true` (răspuns valid, zero rânduri
  invalide, toată fereastra): rând stocat din fereastră care lipsește → `semnal = 'disparuta'`, și pentru `noua`; reapare → semnalul se șterge singur. Fără
  referință, o corecție a litrilor / orei arată ca „dispărută + nouă”: e semnal pentru om, nu se împerechează automat.
- `fn_rompetrol_rulare_incheie(rulare_id, token, stare, eroare_cod)` — CAS pe `token`.

`authenticated`, cu predicatul verificat pe `auth.uid()` (NULL = refuz):
- **`fn_rompetrol_import_aplica(p_cheie uuid, p_decizii jsonb)`** — singura cale prin care o tranzacție din listă ajunge în alimentări. O decizie =
  `{ tranzactie_id, versiune, actiune, tinta }`, `actiune` ∈ `inserare_vehicul` (`tinta` = `active_id`) / `card_fara_qr` / `qr` (`tinta` = id-ul QR) /
  `bon_comun` (`tinta` = `bon_comun_id`) / `existenta` (`tinta` = `alimentare_id`) / `respinsa`. Într-o singură tranzacție:
  1. `INSERT … ON CONFLICT DO NOTHING` în `…_actiuni` pe `p_cheie`; cheie existentă cu același `payload_hash` → întoarce `rezultat`-ul stocat (reluare după
     timeout = același răspuns, nicio scriere); cu alt hash → eroare.
  2. Blocări, mereu în aceeași ordine: consultativă pe integrare → tranzacțiile `ORDER BY id FOR UPDATE` → bonurile comune `ORDER BY id` → alimentările-țintă
     `ORDER BY id FOR UPDATE` (ordinea e scrisă în comentariul funcției, cu blocările implicite ale triggerelor de pe `logistica_alimentari`: stoc rezervor,
     sincronizare km / ore pe activ, notificări).
  3. Fiecare tranzacție: `stare = 'noua'`, `versiune` = cea trimisă, fără `semnal` nelămurit; altfel **tot lotul** se refuză cu lista conflictelor.
  4. **Revalidarea țintei pe server**, cu aceleași toleranțe ca ecranul (o singură definiție: `fn_rompetrol_potrivire_ok`, test de paritate cu helperul JS pe
     același tabel de cazuri): `qr` → rând `pending_match`, sursă rompetrol, litri ±0,5, dată ±2 zile, plăcuța strict când tranzacția e pe plăcuță, nelegat de
     altă tranzacție; `bon_comun` → bon rompetrol, total ±0,5, dată ±2 zile, `identitateBonComun` ≠ exclus, nelegat; `existenta` → alimentare Rompetrol cu
     aceeași dată, litri ±0,01, același vehicul (plăcuță) sau același card, **nelegată de altă tranzacție** (UNIQUE parțial pe `…_legaturi(alimentare_id)`
     pentru rolurile `inserata` / `qr_completat` / `existenta`); `inserare_vehicul` → activul există și plăcuța lui normalizată = `eticheta_vehicul`.
  5. Scrierile de azi ale ecranului, neschimbate ca efect: inserare (cu `statie_combustibil = 'Rompetrol'`, observația `[Import Rompetrol Excel <data>] · API`,
     `tranzactie_la`, `tranzactie_ref`, `created_by = auth.uid()`), completare QR (`matched`, preț, card), preț pe rândurile bonului comun, rând
     `real_fara_qr` pe `NEALOCAT`. `tranzactie_la` / `tranzactie_ref` se scriu pe toate căile care au o singură alimentare (nu pe rândurile bonului comun).
  6. `…_legaturi` + `stare`, `decisa_de/la`, `cheie_intentie` pe tranzacții; `rezultat` în `…_actiuni`.
- `fn_rompetrol_semnal_lamureste(tranzactie_id, versiune, nota)` — omul închide un semnal (`schimbata` / `disparuta` / `coliziune`); nu atinge alimentări.

**`fn_match_qr_rompetrol()` (existentă)** șterge rândul `real_fara_qr` când îi găsește QR-ul. Ca tranzacția să nu rămână „importată” fără țintă, funcția
primește două rânduri în plus (schimbare de RPC existent → „da” explicit): înaintea ștergerii mută legătura pe QR-ul supraviețuitor (`rol = 'mutata_la_qr'`)
și îi copiază `tranzactie_la` / `tranzactie_ref`. Orice altă ștergere a unei alimentări legate lasă `alimentare_id` NULL cu `alimentare_id_initial` păstrat;
ecranul le listează ca „importate, cu ținta ștearsă”.

## 6. Fluxul

1. **Citirea (edge, cron)**: poartă → `…_rulare_incepe` → `Login` → `getTransactions(fereastră)` → decomprimare → normalizare → `…_primeste` →
   `…_rulare_incheie`. Nu scrie în `logistica_alimentari`, nu trimite nimic nimănui.
2. **Decizia (om, ecranul existent)**: `ImportRompetrolModal` primește a doua sursă, „Din Fill&Go (automat) — N tranzacții noi”, vizibilă cu predicatul. Lista
   se citește paginat (keyset pe `id`, până la pagina goală). Rândurile `noua` fără semnal devin aceeași structură `sections` ca la Excel
   (`src/lib/rompetrolApiSectiuni.js`; secțiunile cu aceeași etichetă se **unesc**, spre deosebire de parserul de Excel care azi o păstrează doar pe prima —
   abatere notată, rămâne a v2) și trec prin **aceleași** funcții de potrivire. Previzualizarea e cea de azi. La „Procesează”, pentru sursa API, ecranul nu
   mai scrie singur: trimite deciziile, cu o cheie UUID generată o dată pe apăsare și păstrată la reîncercare, către `fn_rompetrol_import_aplica`. Eroare la
   oricare citire de pregătire (alimentări existente, QR, bonuri) = import oprit cu mesaj, nu listă goală; citirile acestea se paginează. Rezultat vechi
   (alt lot, ecran închis) nu se aplică (token de generație). `confirmaCitiriAlimentari` rulează ca azi; dacă verificarea istoricului eșuează, pentru sursa
   API importul se oprește (nu se continuă pe necunoscut).
   Calea Excel rămâne neschimbată în acest proiect (repararea ei e a v2).
3. **Dedublarea cu importul manual nu e automată.** O tranzacție API care seamănă cu o alimentare existentă (plăcuță: `active_id | data | litri`; card:
   `card | data | litri`) apare în previzualizare ca **„posibil deja importată”**, cu alimentarea candidată alături; se compară și multiplicitatea (2
   tranzacții identice vs 1 alimentare existentă → una „posibil existentă”, una nouă). Omul alege „e aceeași” (`existenta`) sau „e alta” (inserare); implicit e
   bifat „e aceeași” doar când vehiculul / cardul, data și litrii coincid și candidatul e unic. Serverul refuză a doua legare a aceleiași alimentări.
   Invers (Excel urcat după API): calea Excel își aplică regulile de azi; pentru plăcuță iese „dublură”, pentru card fără QR nu — de aceea, cât durează
   paralelul (§10), Excelul se folosește doar pentru verificare, **fără „Procesează”**, iar ecranul avertizează când perioada Excelului se suprapune cu
   tranzacții API deja importate.
4. **Două ecrane deodată**: al doilea „Procesează” găsește tranzacțiile blocate, apoi `stare <> 'noua'` → lot refuzat, nicio scriere.
5. **Semnale**: ecranul are trei liste mici — „Schimbate la Rompetrol după import” (vechi → nou), „Dispărute”, „Rânduri neînțelese” (`invalida`, cu motivul;
   stornările cu litri negativi ajung aici). Alimentarea o corectează omul, de mână; apoi lămurește semnalul.

## 7. Erori

Coduri interne fixe; în jurnal se scrie doar codul (și `errorID` filtrat).

| Situație | Ce se întâmplă |
|---|---|
| secrete lipsă | `esuata` cod `config`; niciun apel |
| rețea / timeout / 5xx la `getTransactions` | 3 reîncercări (după 2 s, 8 s, 30 s), apoi `esuata` cod `retea`; golul îl acoperă rularea următoare (§4) |
| timeout / 5xx la `Login` | **o singură** reîncercare după 30 s, apoi `esuata` cod `retea_login` |
| `errorID` la `Login`, HTTP 401 / 403 | `esuata` cod `autentificare`; fără reîncercare, fără `regen`; a doua zi la rând cu același cod → cronul nu mai încearcă până repornește owner-ul (protecție la blocarea contului) |
| HTTP 429 | `esuata` cod `limita`; se respectă `Retry-After` doar dacă ≤ 60 s, o dată |
| alt HTTP 4xx | `esuata` cod `cerere` |
| `errorID` la `getTransactions` (inclusiv cheie invalidă) | `esuata` cod `api`; un singur `Login` nou + o reîncercare dacă `errorID` e cel de cheie invalidă (cunoscut după prima probă) |
| Base64 / GZip / JSON invalid, trunchiat, depășire, nu e listă | `esuata` cod `format`; nimic în listă |
| rânduri invalide | păstrate ca `invalida`; rularea = `partiala`; dispariții nemarcate |
| listă goală | `reusita`, 0 rânduri |
| rulare deja `in_curs` | refuz cod `in_curs`, fără apel API |
| RPC `…_primeste` eșuat sau timeout | rezultat necunoscut: se reapelează o dată cu același `token` (idempotent: conținut identic = neschimbat); apoi `esuata` cod `bd` |
| `…_rulare_incepe` / `…_incheie` eșuat | fără jurnal nu se face apelul API; la încheiere eșuată rularea rămâne `in_curs` și devine `abandonata` la următoarea |
| notificare eșuată | nu schimbă starea rulării; cod în log |

Handlerul are un singur `try` la margine: orice excepție devine cod intern + încercare de încheiere a rulării (best-effort — dacă BD e jos, eroarea rămâne
doar în logul funcției, fără text extern). Răspunsul e 200 cu `{ ok, cod }`; **supravegherea citește jurnalul, nu codul HTTP**: un al doilea job pg_cron, doar
SQL, la 08:00, notifică în platformă owner-ul și pe cei cu `receive_tichete_logistica` dacă ultima rulare `reusita` / `partiala` e mai veche de 30 h, dacă
sunt 3 `esuata` la rând sau dacă există semnale nelămurite mai vechi de 3 zile (o notificare pe zi, fără mail). Ecranul arată „ultima citire reușită: <data>”.

## 8. În afara v1

`getTransactionsDRY` / `getTransactionsServ`, `getInvoices` (comparația lunară factură ↔ tranzacții: raport, nicio scriere), `getVehicles` / `getDevices`
(controlul card ↔ vehicul). Nu sunt în codul v1.

## 9. Necunoscute (se lămuresc înainte de R2)

1. **Câmpurile răspunsului `getTransactions`** — specificația furnizorului nu le dă. Normalizarea are un singur tabel de corespondență; mock-ul folosește nume
   presupuse. Se fixează din pagina de help a serviciului sau din prima probă `?dry=1`; până atunci R2 nu pornește.
2. Identificator unic al tranzacției? (cu el, dedublarea între citiri e sigură; fără el rămâne pe semnale pentru om)
3. Formatul și fusul datei (oră locală fără fus = `Europe/Bucharest`; teste pe ambele treceri de oră, inclusiv ora care se repetă toamna).
4. Eticheta vehiculului din API = „Vehicul:” din Excel? Dacă vine doar `device_Code`, corespondența cere `getDevices` (metodă nouă pe lista albă, felie separată).
5. Stornări / anulări: litri negativi, dispariție sau câmp de stare?
6. Filtru pe IP? Limită de apeluri? Cont API doar cu drept de citire?

### 9.A Rezultatul probei reale (11.12.2026, cu acordul owner-ului; contul de portal existent; 2 rulări, câte un login + o citire pe 08–10.12)

Se ține minte doar forma, nu valori. **Login**: răspunsul e GZip + Base64, dar conținutul e **text simplu** (cheia, 36 de caractere, forma
8-4-4-4-12), nu JSON — clientul a fost corectat. **getTransactions**: listă JSON de obiecte (30 de rânduri în 3 zile). Câmpuri: `Transaction_ID`
(număr, **unic pe rând** → răspunde la §9.2: există identificator), `Transaction_Date` (`AAAA-LL-ZZ HH:MM:SS`, fără fus → §9.3: oră locală a României,
de confirmat la trecerea orei), `Transaction_Volume`, `Transaction_Total`, `Transaction_PricePerLiter`, `Transaction_KmOnBoard` (numere), `Plate_Number` și
`Device_Code` (amândouă, text → §9.4: vine eticheta vehiculului), `Station_Name`, `Fuel` (text), `Station_ID`, `Pump_Number`, `Fleet_Code` (numere),
`Fleet_Name` (text), `Invoice_Number` (null în probă). Corespondența din `rompetrolNormalizare.mjs` e acum exactă.
Rămân deschise (§9.5, §9.6): stornările, stabilitatea `Transaction_ID` la recitiri, limitele de apeluri, filtrul pe IP (proba a mers de pe serverul din
rețea, nu dintr-o funcție edge), blocarea contului, un cont doar cu drept de citire. Consecință pentru R2: cu `Transaction_ID` stabil, §12.3 (grupuri fără
referință) devine rezervă, nu calea principală.

## 10. Feliile, dependențele și ce cere „da”

| Felia | Conține | Probe | Depinde de / „da” |
|---|---|---|---|
| **R1** client + normalizare | `_shared/rompetrolApi.mjs`, `_shared/rompetrolNormalizare.mjs` (doar API-uri web standard, aceleași în Deno și Node), mock după specificație | vitest în CI (`scripts/rompetrolApi.test.js`; probele Deno vin cu handlerul, la R3): §3.1–3.4 (refuzuri cu zero apeluri, parametri, redirect, secrete reflectate), GZip + Base64 (valid, trunchiat, bombă), fiecare rând din §7 care nu cere BD, date / fus, numere (necunoscut ≠ 0) | nimic; merge = cod + teste |
| **R2** BD | migrarea §5 + revenire (o tranzacție, preflight pe date, postcondiții, revenirea refuză dacă există rânduri), RPC-urile, cele două rânduri în `fn_match_qr_rompetrol` | PGlite: apply → rollback → re-apply; **PostgreSQL real, rol non-owner, triggerele și FK-urile reale, două sesiuni cu barieră**: același lot din două ecrane (exact o scriere), reluare cu aceeași cheie după timeout (același rezultat), cheie + alt payload (eroare), țintă străină / deja legată / în afara toleranței (refuz), utilizator fără predicat (refuz), QR apărut după import + ștergerea țintei (legătura mutată), bon comun cu 3 alimentări, două plinuri identice, recitire: neschimbat / schimbat / decis / dispărut / reapărut / parțial | §9.1–9.3 lămurite; decizia de proprietate a coloanelor cu v2 (F4a / F7, PR #1291) și predicatul (F1); **„da” pe migrare și pe schimbarea RPC-ului existent** |
| **R3** edge `rompetrol-sync` + jobul de supraveghere | poartă, rulare, erorile §7 | Deno cu mock: fiecare rând din §7, poarta (4 refuzuri), `?dry=1` fără nicio scriere | R2 aplicată; **secretele** (le pune owner-ul), **deploy**, **cron**, prima probă `?dry=1` |
| **R4** ecran | sursa „Din Fill&Go”, „posibil deja importată”, listele de semnale, „ultima citire” | vitest: aceleași `sections` din API și din Excel pentru aceleași tranzacții (inclusiv etichetă repetată), paritatea JS ↔ SQL a potrivirii, token de generație, eroare de citire ≠ listă goală; build | R2 aplicată; merge = cod de ecran |

Ordinea: R1 → (necunoscute + decizia cu v2) → R2 → R3 → R4. Paralel două săptămâni după R4: importul se face din API, Excelul se urcă doar pentru comparație
(fără „Procesează”); zero diferențe → Excelul rămâne rezervă.

## 11. Fișa de securitate (registrul automatizărilor, la R3)

(a) **Citește extern**: răspunsurile API-ului Fill&Go (denumiri de stații, etichete de vehicule, descrieri de eroare — text scris de altcineva).
(b) **Scrie**: `logistica_rompetrol_tranzactii`, jurnalul `logistica_importuri_rompetrol`, notificări în platformă. Nu atinge alimentări, bani, stocuri,
drepturi; nu trimite mailuri; la Rompetrol nu scrie nimic. (c) **Identitate**: `service_role`, necesar fiindcă tabelele nu au scriere pentru `authenticated`;
scrie numai prin cele trei RPC-uri de rulare. (d) **Cine o pornește**: cronul (secret intern din Vault, comun — §4) sau owner-ul logat; verificare în cod.
(e) **Confirmare umană**: orice trecere din listă în alimentări = `fn_rompetrol_import_aplica`, chemată din ecran de owner / Logistică admin. (a) și (b) se
ating → poarta e pasul (e).

## 12. Completări pentru R2 (închid punctele din review r2; unde diferă de §5–§7, regula e cea de aici)

**Decizii ale owner-ului (08.12.2026, transmise prin sesiunea coordonatoare)**: (E) coloanele `tranzactie_la` / `tranzactie_ref` de pe `logistica_alimentari` și
predicatul `fn_logistica_import_motorina_drept()` le creează migrarea R2 de aici; importul de motorină v2 (PR #1291, F1 / F4a / F7) le găsește gata. (F) Cât
rulează în paralel, Excelul e doar pentru comparație, fără scriere. Aplicarea migrării rămâne la „da”-ul owner-ului.

### 12.1 Legăturile: un invariant pentru toate rolurile
- `logistica_rompetrol_legaturi` are `activa bool NOT NULL DEFAULT true`. **O alimentare are cel mult o legătură activă de identitate**: UNIQUE parțial pe
  `(alimentare_id)` unde `activa AND rol <> 'bon_comun_rand'` — acoperă `inserata`, `qr_completat`, `existenta`, `mutata_la_qr`.
- **Un bon comun e legat de cel mult o tranzacție**: `bon_comun_id` pe `logistica_rompetrol_tranzactii`, UNIQUE unde nu e NULL; rândurile bonului au
  `(tranzactie_id, alimentare_id)` UNIQUE cu rolul `bon_comun_rand`.
- **Mutarea la QR** (în `fn_match_qr_rompetrol`, aceeași tranzacție, în ordinea aceasta): blocarea consultativă a integrării (aceeași ca în
  `fn_rompetrol_import_aplica`) → rândul `real_fara_qr` și QR-ul `FOR UPDATE ORDER BY id` → se citesc `tranzactie_la` / `tranzactie_ref` de pe rândul care
  dispare → `tranzactie_ref = NULL` pe el (eliberează UNIQUE) → legătura trece pe QR (`alimentare_id` = QR, `rol = 'mutata_la_qr'`, rămâne activă; dacă QR-ul
  are deja o legătură activă, potrivirea acelui QR se sare și se numără la „ambigue”) → QR-ul primește `tranzactie_la` / `tranzactie_ref` → ștergerea.
- Alimentare legată ștearsă pe altă cale: `alimentare_id` devine NULL, `alimentare_id_initial` rămâne, `activa = false` (trigger pe legături la `SET NULL`);
  tranzacția apare în lista „importate, cu ținta ștearsă”.

### 12.2 Excelul în paralel (decizia F)
- Pentru o perioadă care conține **cel puțin o zi cu tranzacții în lista de așteptare** (orice stare), ecranul nu mai oferă „Procesează” la Excel: arată
  comparația Excel ↔ listă (în Excel și nu în listă / invers / diferențe de litri sau valoare). Zilele dinaintea activării (`acoperire_de_la`, §12.7) se
  importă din Excel ca până acum.
- **Perimetru declarat**: invariantul RPC-ului nu acoperă calea Excel, care scrie direct din browser. Blocarea e în ecran; un client vechi rămas deschis sau
  două file pot ocoli avertizarea. Plasa: jobul de supraveghere (§7) semnalează zilnic alimentările Rompetrol din zile acoperite de API care **nu au nicio
  legătură activă** și nu sunt QR în așteptare — apar în ecran la „Fără pereche în Fill&Go” (posibilă dublură sau import pe alături), pentru om. Nu se șterge
  nimic automat. Trecerea scrierii Excel prin RPC rămâne a v2.
- Probe: Excel → API și API → Excel pe aceeași perioadă (comparația iese fără diferențe; nicio a doua alimentare prin ecran); scriere directă concurentă cu
  RPC-ul (rândul scris pe alături apare la „Fără pereche”).

### 12.3 Fără referință de la furnizor: grupuri, nu rânduri
- Un **grup** = tranzacțiile cu aceeași `(data_alimentare, amprenta)`. Grup cu un singur rând, stabil între citiri = se comportă ca un rând cu referință.
- Grup cu n > 1, sau grup al cărui număr de rânduri diferă între ce e stocat și ce a venit, devine **ambiguu** (semnal `grup_ambiguu` pe fiecare rând al
  grupului): nu se alege care rând „a dispărut” sau „e cel nou”. Surplusul primit se inserează; lipsa nu marchează niciun rând anume.
- Rândurile cu semnal `grup_ambiguu` nelămurit nu pot fi decise prin `fn_rompetrol_import_aplica`. Omul vede grupul întreg (stocate vs primite, cu
  alimentările candidate) și îl lămurește rând cu rând; ecranul nu preselectează nimic într-un grup ambiguu și nici „e aceeași” când există mai mulți candidați.
- Cu referință (§9.2), secțiunea aceasta nu se aplică. Probe: permutarea ordinii în răspuns, scădere 2 → 1, reapariție 1 → 2, conținut diferit cu aceeași amprentă.

### 12.4 Semnale și reluări
- Semnalele stau în **`logistica_rompetrol_semnale`** (nu într-o coloană): `tranzactie_id`, `tip` (`schimbata` / `disparuta` / `coliziune` / `grup_ambiguu`),
  `versiune_tranzactie`, `continut_nou`, `continut_nou_hash`, `rulare_id`, `aparut_la`, `inchis_la`, `inchis_de` (NULL = închis de sistem), `nota`. UNIQUE
  parțial `(tranzactie_id, tip)` unde `inchis_la IS NULL` → o tranzacție poate fi și schimbată, și dispărută. O corecție nouă peste un `schimbata` deschis
  actualizează `continut_nou` și `versiune_tranzactie`. Reapariția închide automat **doar** `disparuta`. `fn_rompetrol_semnal_lamureste(semnal_id,
  versiune_tranzactie, nota)` refuză dacă versiunea s-a schimbat între timp (omul lămurește exact ce a văzut).
- **Primirea e idempotentă ca întreg**: `fn_rompetrol_tranzactii_primeste` primește și `lot_hash` (SHA-256 al lotului normalizat); rularea reține
  `lot_hash` + `rezultat_primire` (contoarele, invalidele, semnalele create). Același `token` + același `lot_hash` → întoarce rezultatul stocat, fără nicio
  scriere; alt `lot_hash` pe aceeași rulare → eroare.
- **Rezultat necunoscut**: după timeout la primire, funcția edge reapelează o dată cu același token și lot; dacă nici atunci nu află, **nu** declară eșec:
  rularea rămâne `in_curs` și, la expirarea lease-ului, devine `necunoscuta`. Datele sunt oricum consistente (primirea e un singur pas atomic: ori a intrat
  tot lotul, ori nimic), iar o rulare `necunoscuta` nu contează la acoperire — zilele ei se recitesc.

### 12.5 Validarea deciziei
- `card_fara_qr`: fără `tinta`; tranzacția trebuie să aibă `eticheta_vehicul` de forma `GAZPET<n>` (aceeași regulă ca în ecran, test de paritate) și se scrie
  pe activul `NEALOCAT`; dacă activul lipsește, lotul se refuză.
- Lot: `tranzactie_id` repetat = refuz; aceeași `tinta` (QR, alimentare, bon) în două decizii = refuz; cel mult 500 de decizii.
- `bon_comun`: când `identitateBonComun` = `confirmare`, decizia trebuie să poarte `confirmat_explicit: true`; fără el, refuz. Valoarea se păstrează pe legătură.
- Cheia de intenție: `…_actiuni` reține `de = auth.uid()`; aceeași cheie de la alt utilizator = refuz (nu i se întoarce rezultatul altcuiva).
- Drepturi pe ținte: Logistica nu are împărțire pe proiecte — dreptul e la nivel de modul (predicatul). Fiecare țintă se verifică totuși ca **stare**: activ
  existent și neșters, QR `pending_match` cu sursa rompetrol, bon rompetrol deschis, alimentare Rompetrol. Țintele sunt blocate `FOR UPDATE` înaintea
  verificării, deci o modificare concurentă ori așteaptă, ori e văzută.

### 12.6 Blocări și viața rulării
- O singură blocare consultativă a integrării, luată **prima** în: `fn_rompetrol_import_aplica`, `fn_rompetrol_tranzactii_primeste`,
  `fn_match_qr_rompetrol`. Apoi: rulare → tranzacții `ORDER BY id` → bonuri `ORDER BY id` → alimentări `ORDER BY id`. Triggerele de pe
  `logistica_alimentari` blochează în aval (activ, rezervor, notificări) — mereu după alimentare, deci aceeași ordine pe toate căile noastre. Calea Excel nu ia
  blocarea consultativă (perimetru declarat, §12.2); ea atinge doar alimentări și avalul lor, în aceeași ordine.
- **Lease în loc de prag fix**: rularea are `lease_pana_la` (acum + 5 min la început; fiecare RPC al rulării îl prelungește, verificând `token`).
  `…_rulare_incepe` preia doar dacă lease-ul a expirat (rularea veche → `necunoscuta` dacă trimisese lotul, altfel `abandonata`). Un răspuns întârziat al
  rulării vechi pică la CAS-ul pe `token` + `stare = 'in_curs'` și nu scrie nimic.
- Probe cu două sesiuni reale: `import_aplica` ∥ `fn_match_qr_rompetrol` pe același rând; `import_aplica` ∥ `primeste` pe aceeași tranzacție; două
  `rulare_incepe`; rulare veche care revine după preluare — fiecare cu motivul exact al refuzului.

### 12.7 Acoperire și timp
- `logistica_rompetrol_config` (un singur rând): `activ`, `acoperire_de_la date` (prima zi citită prin API, pusă la activare), `oprit_autentificare bool`.
- Acoperită = zi inclusă în fereastra unei rulări **`reusita`**. `partiala`, `necunoscuta`, `esuata`, `abandonata` nu acoperă; zilele lor se recitesc. Jobul de
  supraveghere socotește prospețimea tot după `reusita` (o `partiala` recentă nu liniștește alerta) și semnalează orice zi neacoperită mai veche de 3 zile.
- Ora repetată toamna: `ora_ambigua = true` se păstrează pe tranzacție și se arată în ecran; cu referință nu afectează identitatea; fără referință intră în
  amprentă cu prima apariție, iar eventuala coliziune e grup ambiguu (§12.3).
- Bon comun: `tranzactie_la` / `tranzactie_ref` nu se scriu pe rândurile bonului (o tranzacție, mai multe alimentări); potrivirea v2 (F4a) le vede NULL,
  ca azi. Timpul tranzacției rămâne pe tranzacția din listă, legată de bon.

### 12.8 Migrare, revenire, probe
- Migrarea: o tranzacție; preflight (coloanele comune lipsesc sau au exact tipul așteptat; `tranzactie_ref` fără dubluri; predicatul lipsește sau are corpul
  și drepturile așteptate; corpul actual al `fn_match_qr_rompetrol` = cel citit pe 08.12.2026, altfel oprire); postcondiții pe lista exactă de obiecte,
  politici și granturi.
- Revenirea: `LOCK` pe tabelele noi **înaintea** verificării; refuză dacă există rânduri în lista de așteptare, legături, acțiuni, semnale, rulări `api` sau
  alimentări cu `tranzactie_ref` / `tranzactie_la` completate; reface corpul vechi al `fn_match_qr_rompetrol`; **nu** șterge coloanele comune sau predicatul
  dacă între timp le folosește alt obiect (verificare în `pg_depend`). Probat apply → rollback → re-apply.
- Probe: PGlite pentru logică și revenire; **PostgreSQL real** (clonă, rol `authenticated` non-owner, triggerele și FK-urile producției) pentru matricea de
  concurență din §10 și §12.6 și pentru reluările după commit (`primeste`, `import_aplica`).
- R4, etichetă repetată: testul verifică rezultate **diferite și declarate** — sursa API unește secțiunile cu aceeași etichetă; parserul de Excel o păstrează
  doar pe prima (comportament existent, neschimbat aici).

### 12.9 Proba reală și identificatorii furnizorului
În jurnal ajung doar coduri interne; `errorID` se păstrează numai dacă e pe lista cunoscută (goală până la prima probă). Rezultatul probei `?dry=1` (nume de
câmpuri cu formă sigură, numere) îl vede doar owner-ul; forma unui nume nu garantează că nu e o dată externă.
