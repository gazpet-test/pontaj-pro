# Rompetrol Fill&Go prin API — tranzacțiile de carburant intră singure în fluxul de import existent

Stare: **specificație v1 (08.12.2026), înainte de cod**. Nimic aplicat, nimic publicat, niciun apel real către Rompetrol.
Leagă: `docs/logistica/IMPORT_MOTORINA_V2.md` §3.13 / felia F7 (PR #1291) — documentul de față este „documentul de interfață” cerut acolo.

## 0. Pe scurt (pentru owner)

Azi responsabilul Logistică descarcă de mână Excelul „Refilling” din portalul Fill&Go și îl urcă în ERP (`ImportRompetrolModal`). Cu API-ul primit de la
Rompetrol, ERP-ul citește singur, în fiecare dimineață, tranzacțiile zilei precedente (plus ultimele 3 zile, pentru corecții) și le pune **într-o listă de
așteptare**. Omul deschide același ecran de import, alege „Din Fill&Go (automat)” în loc să urce fișierul, vede aceeași previzualizare și apasă același
„Procesează”. Nimic nu ajunge în alimentări fără acel click. La Rompetrol **doar citim**: codul nu conține metodele care schimbă limitele cardurilor.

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

REST, doar POST, `https://manager.fillandgo.ro/API/API.svc/<Metodă>`, corp JSON. Răspuns: `{ error: { errorID, errorDescription }, responseCompressed }`;
datele = JSON → GZip → Base64 în `responseCompressed`. `Login(user, password)` → `authKey` (nu expiră; `regen = 1` o schimbă). `getTransactions(authKey,
fromDate, toDate[, device_Code])`, date `AAAA-LL-ZZ`. **Specificația nu listează câmpurile răspunsului** (vezi §9, necunoscute).

## 3. Reguli tari

1. **Doar citire.** Clientul are o listă albă închisă: `Login, getClientDetails, getFleets, getVehicles, getDevices, getInvoices, getTransactions,
   getTransactionsDRY, getTransactionsServ, getStations`. Metoda e un membru al unei enumerări, nu un text liber; orice alt nume e refuzat **înaintea** oricărui
   apel de rețea. Metodele IN (cele patru `send…`) nu apar nicăieri în cod; un test verifică refuzul pentru fiecare și un al doilea caută șirul în sursă.
2. **Parametri pe listă albă per metodă.** `regen` nu se trimite niciodată (ar invalida cheia folosită de portal / alte integrări). Parametru necunoscut = refuz.
3. **Ținta fixă**: gazda și calea de bază sunt constante; fără redirecționări (`redirect: 'error'`), doar HTTPS, timeout 30 s, limită 10 MB comprimat / 50 MB
   decomprimat (decomprimare în flux, oprită la depășire), JSON strict.
4. **Secrete**: `ROMPETROL_API_USER`, `ROMPETROL_API_PASSWORD` = secrete ale funcției edge. `authKey` trăiește doar în memoria rulării: nu se scrie în BD, loguri,
   jurnal sau mesaje de eroare. Corpul cererilor nu se loghează. Din `errorDescription` se păstrează cel mult 300 de caractere, ca date, după ce se elimină orice
   apariție a valorilor secrete.
5. **Conținut extern = date** (CLAUDE.md pct. 10): nimic din răspuns nu ajunge în `logistica_alimentari` fără click-ul omului din ecranul de import. Facturile
   doar se citesc și se compară (faza 2, §8).
6. Fără mailuri, fără drepturi noi, fără date reale până la „da”-ul owner-ului pe fiecare pas din §10.

## 4. Unde rulează

**Recomandat: funcție edge `rompetrol-sync` + pg_cron**, ca `meteo-sync` / `olx-aplicari-sync`: nu depinde de un calculator pornit, secretele stau în secretele
funcțiilor, poarta e cea existentă (`_shared/poartaCron.ts`: apel intern din cron cu `x-intern-secret` din Vault **sau** owner logat, pentru probă / `?dry=1`;
orice altceva = 401, fail closed). `verify_jwt` singur nu e poartă.

Alternativa (script pe serverul din rețea + Task Scheduler) rămâne rezervă **doar dacă** Rompetrol filtrează pe IP: funcțiile edge nu au IP fix. De aceea
logica stă în module pure (`_shared/rompetrolApi.ts`, `_shared/rompetrolNormalizare.ts`), rulabile identic cu Deno pe server; nu se scriu două implementări.

Program: zilnic 05:40 `Europe/Bucharest` (exprimat în cron cu fusul verificat la ambele ore, vară / iarnă: două joburi cu gardă pe ora locală, ca la joburile
existente). Fereastra: `fromDate = azi − 4`, `toDate = azi − 1` (ziua precedentă + 3 zile recitite), „azi” calculat în `Europe/Bucharest`.

## 5. Model de date (migrare NEAPLICATĂ, cu revenire; cere „da”)

Nu atinge `logistica_alimentari`. `tranzactie_la` / `tranzactie_ref` pe alimentare rămân ale feliilor F4a / F7 din v2; aici legătura stă în lista de așteptare.

**`logistica_rompetrol_tranzactii`** (lista de așteptare; o tranzacție Fill&Go = un rând)

| Coloană | Rol |
|---|---|
| `id` bigint, `tip` (`carburant`; DRY / taxe nu se citesc în v1) | |
| `tranzactie_ref` text NULL | referința furnizorului, dacă răspunsul are una (§9) |
| `amprenta` text NOT NULL | `sha256(device_code \| tranzactie_la \| litri \| statie)` — indiciu de dublură când lipsește referința |
| `aparitie` int NOT NULL DEFAULT 1 | a câta tranzacție cu aceeași amprentă în același răspuns (două plinuri identice în aceeași secundă nu se contopesc) |
| `tranzactie_la` timestamptz, `data_alimentare` date (ziua în `Europe/Bucharest`) | |
| `device_code`, `eticheta_vehicul` (plăcuța sau `GAZPETn`, cum apare în portal), `statie`, `produs` | text |
| `litri` numeric(12,2), `valoare` numeric(12,2) NULL, `km` int NULL | necunoscut = NULL, niciodată 0 |
| `continut` jsonb, `continut_hash` text | rândul brut primit (date, nu instrucțiuni) și amprenta lui |
| `stare` | `noua` / `importata` / `existenta` (era deja în alimentări) / `respinsa`; CHECK pe listă |
| `alimentare_id` int NULL → `logistica_alimentari(id)` ON DELETE SET NULL | |
| `schimbata_dupa_decizie` bool, `continut_nou` jsonb NULL | recitirea a adus alt conținut după ce omul a decis → doar semnal |
| `disparuta_la` timestamptz NULL | lipsește la o recitire reușită care îi acoperă ziua → doar semnal |
| `prima_rulare_id`, `ultima_rulare_id`, `decisa_de`, `decisa_la` | proveniență, scrisă de server |

Unicitate: `(tranzactie_ref)` unde nu e NULL; `(amprenta, aparitie)` unde `tranzactie_ref` e NULL. RLS + FORCE; `authenticated` are doar SELECT, pe predicatul
`is_owner` sau `user_module_access` pe `logistica` cu `admin` (același ca în v2 §3.10; dacă `fn_logistica_import_motorina_drept()` există la data migrării se
refolosește, altfel se creează cu acest nume și corp). Nicio scriere directă din client.

**`logistica_importuri_rompetrol`** (jurnalul, existent) primește: `sursa` (`fill_go_excel` implicit / `api`), `stare` (`in_curs` / `reusita` / `esuata`),
`fereastra_de_la`, `fereastra_pana_la`, `nr_primite`, `nr_noi`, `nr_neschimbate`, `nr_schimbate`, `eroare_cod`, `eroare_text`. O rulare = un rând.

**RPC-uri** (`SECURITY DEFINER`, `search_path = public, pg_temp`, REVOKE de la PUBLIC):
- `fn_rompetrol_rulare_incepe(fereastra)` / `fn_rompetrol_tranzactii_primeste(rulare, randuri jsonb)` / `fn_rompetrol_rulare_incheie(rulare, stare, eroare)` —
  EXECUTE doar `service_role`. `…_primeste` e un singur pas atomic: blocare consultativă pe integrare (două rulări simultane nu se calcă), validează fiecare
  rând (tipuri, litri > 0, dată în fereastră ±1 zi), apoi `INSERT … ON CONFLICT` pe cheia de unicitate; conținut identic = doar `ultima_rulare_id`; conținut
  diferit pe rând `noua` = actualizare; pe rând deja decis = `schimbata_dupa_decizie` + `continut_nou`, fără a atinge alimentarea. Rând invalid = numărat și
  raportat în jurnal, lotul nu pică.
- `fn_rompetrol_tranzactii_marcheaza(p_decizii jsonb)` — EXECUTE `authenticated`, verifică predicatul pe `auth.uid()`; trece rânduri din `noua` în `importata`
  / `existenta` / `respinsa` cu CAS pe `stare = 'noua'` și verifică, pentru `importata` / `existenta`, că `alimentare_id` există și are aceeași dată și aceiași
  litri (±0,01). 0 rânduri potrivite = conflict întors ecranului, nu succes tăcut.

## 6. Fluxul

1. **Citirea (edge, cron)**: poartă → rulare `in_curs` → `Login` → `getTransactions(fereastră)` → decomprimare → normalizare → `…_primeste` → rulare `reusita`.
   Nu scrie nimic în `logistica_alimentari`, nu trimite nimic nimănui.
2. **Decizia (om, ecranul existent)**: în `ImportRompetrolModal` apare a doua sursă, „Din Fill&Go (automat) — N tranzacții noi”, vizibilă doar cu predicatul
   de mai sus. Rândurile `noua` se transformă în aceeași structură `sections` pe care o produce parserul de Excel (`src/lib/rompetrolApiSectiuni.js`: grupare
   pe `eticheta_vehicul`, aceleași rotunjiri) și intră în **același** cod de potrivire și scriere. După scriere, ecranul cheamă `…_marcheaza` cu ce a făcut
   fiecare rând (legat la QR / bon comun / inserat → `importata` + `alimentare_id`; dublură → `existenta`). Observația rândurilor inserate rămâne
   `[Import Rompetrol Excel <data>]` + `· API`, ca vederile de audit să le numere în continuare „din factură”.
3. **Dedublarea cu importul manual**, în ambele sensuri, se face în ecran, pe cheile de azi, **înainte** de scriere:
   - plăcuță: `active_id | data | litri` (neschimbat);
   - **nou, pentru ambele surse**: card fără QR: `card | data | litri` față de rândurile existente cu același `card_combustibil` (închide abaterea (b) din §1);
   - o tranzacție API care se regăsește astfel = `existenta`, legată de alimentarea găsită, fără scriere în alimentări.
   Excel urcat după API (sau invers) pe aceeași perioadă → toate liniile ies „dublură”. Dacă marcarea pică după scriere, la următoarea deschidere rândurile
   apar ca dubluri și se marchează atunci (reluare idempotentă, fără a doua alimentare).
4. **Corecții**: recitirea de 3 zile poate aduce o tranzacție schimbată sau dispărută. Dacă e încă `noua`, se actualizează. Dacă e deja decisă, ecranul arată o
   listă „Schimbate la Rompetrol după import” (vechi → nou); alimentarea o corectează omul, de mână.

## 7. Erori

| Situație | Ce se întâmplă |
|---|---|
| rețea / timeout / 5xx | 3 încercări (2 s, 8 s, 30 s); apoi rulare `esuata` cod `retea`; ziua se recuperează singură din fereastra de 4 zile a rulărilor următoare |
| `error.errorID` la `Login` | `esuata` cod `autentificare`; **fără** reîncercare și fără `regen` (parolă greșită repetată poate bloca contul) |
| `error.errorID` la `getTransactions` | `esuata` cod `api`, `errorDescription` trunchiat și curățat |
| Base64 / GZip / JSON invalid, depășire de mărime, formă neașteptată (nu e listă) | `esuata` cod `format`; nimic scris în lista de așteptare |
| câmp obligatoriu lipsă pe un rând (dată, litri, card / vehicul) | rândul nu intră; numărat în `nr_invalide` + primele 5 motive în jurnal; rularea rămâne `reusita` cu avertisment |
| listă goală | `reusita`, `nr_primite = 0` (zi fără alimentări ≠ eroare) |
| a doua rulare în paralel | refuzată de blocarea consultativă, cod `in_curs` |
| RPC eșuat după apelul API | `esuata` cod `bd`; nimic parțial (un singur RPC atomic) |

Erorile de business se scriu în jurnal și funcția întoarce 200 cu `{ ok: false, cod }` — fără `throw` (anti-bug edge). Trei rulări `esuata` la rând, sau
nicio rulare `reusita` de 48 h → notificare **în platformă** către owner și către cei cu `receive_tichete_logistica` (fără mail). Ecranul de import arată
mereu „ultima citire reușită: <data>”, ca omul să știe dacă lista e la zi; Excelul rămâne oricând cale de rezervă.

## 8. În afara v1

`getTransactionsDRY` / `getTransactionsServ` (magazin, taxe), `getInvoices` (comparația lunară total factură ↔ suma tranzacțiilor: raport, nicio scriere),
`getVehicles` / `getDevices` (controlul card ↔ vehicul față de `logistica_active`). Metodele sunt pe lista albă a clientului, dar v1 cheamă doar `Login` și
`getTransactions`.

## 9. Necunoscute (se lămuresc înainte de prima rulare reală)

1. **Câmpurile răspunsului `getTransactions`** — specificația nu le dă. Normalizarea are un singur tabel de corespondență (nume câmp API → câmp intern, cu
   variante acceptate); mock-ul folosește nume presupuse. Prima probă reală (`?dry=1`, pornită de owner) întoarce doar **numele câmpurilor și numărul de
   rânduri**, fără valori; tabelul se fixează atunci și proba devine test.
2. Există un identificator unic al tranzacției? (decide `tranzactie_ref` vs amprentă)
3. Formatul și fusul datei tranzacției (oră locală fără fus = tratată ca `Europe/Bucharest`; test pe trecerea la ora de vară / iarnă).
4. Eticheta vehiculului din API e aceeași cu „Vehicul:” din Excel (plăcuță / `GAZPETn`)? Dacă vine doar `device_Code`, corespondența se ia din `getDevices`.
5. Tranzacțiile anulate / stornate: apar cu litri negativi, dispar sau au un câmp de stare?
6. Rompetrol filtrează pe IP? Limită de apeluri? Se poate un cont API **doar cu drept de citire**?

## 10. Feliile și ce cere „da”

| Felia | Conține | Probe | „Da” |
|---|---|---|---|
| **R1** client + normalizare | `_shared/rompetrolApi.ts` (listă albă, decomprimare, erori), `_shared/rompetrolNormalizare.ts`, mock după specificație | Deno: refuzul celor 4 metode IN și al oricărui nume / parametru necunoscut înaintea rețelei, `regen` refuzat, GZip + Base64 (valid, trunchiat, bombă), erori API, curățarea secretelor din mesaje, date / fus, numere | merge: cod + teste, fără schemă |
| **R2** BD | migrarea din §5 + revenire, RPC-urile | PGlite: apply → rollback → re-apply, unicități, recitire (neschimbat / schimbat / decis / dispărut), RLS ca non-owner, două rulări simultane | **aplicarea migrării** |
| **R3** edge `rompetrol-sync` | poartă, rulare, jurnal, erorile din §7 | Deno cu mock: fiecare rând din tabelul §7; fără secret / cu anon = 401 | **secretele** (owner le pune), **deploy**, **cron**, prima probă `?dry=1` |
| **R4** ecran | sursa „Din Fill&Go”, dedublarea pe card, marcarea, „schimbate după import”, „ultima citire” | vitest: aceleași `sections` din API și din Excel pentru aceleași tranzacții; dublură în ambele sensuri; reluare după marcare eșuată; build | merge după R2 aplicată |

Ordinea: R1 → R2 → R3 → R4. Două săptămâni de paralel după R4: omul importă din API și verifică la sfârșit de săptămână cu Excelul (totul trebuie să iasă
„dublură”); abia apoi Excelul devine doar rezervă.

## 11. Fișa de securitate (registrul automatizărilor, la R3)

(a) **Citește extern**: răspunsurile API-ului Fill&Go (text scris de altcineva: denumiri de stații, etichete de vehicule, descrieri de eroare).
(b) **Scrie**: doar `logistica_rompetrol_tranzactii`, `logistica_importuri_rompetrol` și notificări în platformă. Nu atinge alimentări, bani, stocuri, drepturi;
nu trimite mailuri; la Rompetrol nu scrie nimic. (c) **Identitate**: `service_role`, necesar fiindcă tabelele nu au scriere pentru `authenticated`; scrie
numai prin RPC-urile din §5. (d) **Cine o pornește**: cronul (secret intern din Vault) sau owner-ul logat; verificare în cod, nu doar `verify_jwt`.
(e) **Confirmare umană**: orice trecere din lista de așteptare în alimentări (ecranul de import, predicatul owner / Logistică admin). (a) și (b) se ating →
poarta este pasul (e).
