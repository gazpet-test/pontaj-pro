# Rompetrol Fill&Go prin API — tranzacțiile de carburant intră singure în fluxul de import existent

Stare (09.12.2026): **R1 (client + normalizare + teste) scrisă pe acest branch; R2–R4 nepornite.** Review Jakarinos pe specificație: r1 NO-GO (scriere neatomică), r2 NO-GO pe
fluxul complet, cu **R1 liberă să pornească** și R2 blocată până la §12. Nimic aplicat, nimic publicat, niciun apel real către Rompetrol.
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

## 12. Deschise pentru R2 (din review r2 — se închid în document înainte de orice migrare)

1. **Unicitatea legăturilor pe toate rolurile active**, inclusiv după mutarea la QR și pe rândurile de bon comun; ordinea copierii `tranzactie_ref` față de
   ștergerea sursei (UNIQUE pe alimentare) în aceeași tranzacție.
2. **Calea Excel în paralel**: invariantul RPC-ului nu o acoperă (Excelul scrie direct). De ales, cu owner-ul: Excel doar comparație în ecran (fără scriere) cât
   există tranzacții API pe perioadă, sau trecerea scrierii Excel prin același RPC (ține de v2). Test în ambele ordini și concurent.
3. **Fără referință de la furnizor**: grupurile cu aceeași amprentă sunt ambigue ca întreg (scădere, reapariție, „care e cea existentă”) → reconciliere umană
   pe grup, fără preselectare. Cu referință (§9.2), punctul dispare — de aceea R2 așteaptă prima probă.
4. **Semnale**: tabel separat de semnale (o tranzacție poate fi și schimbată, și dispărută), cu versiunea lămurită; idempotența completă a primirii la
   reluare (contoare, invalide, semnale); rezultat necunoscut după timeout repetat = reconciliere cu același token, nu „eșuat”.
5. **Validarea deciziei**: contractul pentru `card_fara_qr`, ID-uri repetate și ținte comune în același lot, confirmarea explicită când
   `identitateBonComun = confirmare`, cine poate relua o cheie de intenție.
6. **Blocări și viața rulării**: ordinea comună cu `fn_match_qr_rompetrol`, Excel, FK și triggere; lease cu token în loc de pragul fix de 15 minute.
7. **Acoperire**: baza inițială, golurile, rulările `partiala` (nu dovedesc acoperire); ora repetată toamna; decizia de proprietate a coloanelor scrisă în
   **ambele** documente (aici și PR #1291).
8. **Probe și revenire**: matricea de concurență completă pe PostgreSQL real; revenirea blochează înaintea verificării și refuză dacă există date.
9. Proba `?dry=1` și `errorID`: forma sintactică nu garantează lipsa datelor externe — în jurnal doar coduri dintr-o mapare cunoscută după prima probă.
