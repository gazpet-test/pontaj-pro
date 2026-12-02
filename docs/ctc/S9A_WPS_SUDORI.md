# CTC S9a — WPS / WPQR, poansoanele, sudorii pe execuție, semnatarii pe rol

Data: 02.12.2026 · Spec-mamă: `docs/ctc/SPEC_CARTE_TEHNICA_TRONSOANE.md` v1.3 (§1 D1 / D5 / D14 / D15, §2, §4 rândul S9a, §5 regula comună + 11 / 12 / 16, §6, §7)
· Depinde de: S0a (20270122a) și S0b (20270123a), **ambele aplicate pe producție** · Migrarea: **`20270126a_ctc_wps_sudori`** (NEAPLICATĂ, PR-BD)
· Ecranul: PR separat (filele „🔥 WPS și sudori” și „✍️ Semnatari”), după PR-BD.

## 0. Deciziile owner-ului (02.12.2026: „A peste tot”)
1. **WPS / WPQR** aparțin firmei, valabile pe toate proiectele; legătura cu proiectul = sudurile care le folosesc.
2. **Poansonul** e personal, într-un registru al firmei cu perioadă (de_la / pana_la). Mai multe poansoane în aceeași celulă din schemă se desfac ca listă
   (separatoare `/`, `,`, `+`, spațiu; **`;` din 02.12.2026, migrarea `20270127a`**, §6); ce nu se poate desface rămâne „necunoscut”, cu textul brut păstrat.
3. **Data remedierilor**: fiecare execuție (inițială, R, R2 …) are data ei, completată de CTC; lipsa ei = verificarea autorizației la acea execuție dă „necunoscut”.
4. **Acoperirea autorizației**: CTC confirmă o dată, de pe scan, procesul, grosimea și diametrul fiecărei autorizații, într-un tabel CTC. HR nu se atinge.
   Fără confirmare = „necunoscut”.
5. **Procesul, grosimea și diametrul fiecărei suduri** vin din WPS-ul ales, iar CTC le poate corecta (cu istoric).
6. **„CTC” la semnare** = responsabilii din rubrica „Responsabili CTC” (`ctc_responsabili`, S2b), pe TOATE proiectele, activi la acea dată. Nu se cere
   decizie HR pe proiect pentru rolul CTC (o decizie `CTC_QC` nu contează).
7. **Rolurile fără decizie HR** (diriginte, proiectant, ISC, examinator VT, controlor, subcontractor) rămân „necunoscut / fără sursă în ERP”. HR neatins.

## 1. Inventar: ce exista deja (se refolosește, nu se dublează)

| Ce | Unde | Ce are | Ce NU are (pentru S9a) |
|---|---|---|---|
| Autorizațiile sudorilor | `hr_autorizatii` + `hr_autorizatii_tipuri` (categoria `sudura`), citite în CTC prin `fn_ctc_autorizatii_sudori()` (20261222b) | titular (angajat SAU extern), număr, emitent, emitere / expirare / fără expirare, procedeul (**text liber**), diametrul (**un număr**), scanul, `inlocuita_de_id`, `deleted_at` | domeniul enumerat → confirmarea CTC (decizia 4) |
| Deciziile de numire | `hr_decizii` (20261018a) | `tip_cod` (RTE, RTE_MEC, RTS, SEF_SANTIER, CTC_QC, MP …), nivel, proiect, angajat, `data_efect` / `data_efect_pana`, stare, `inlocuieste_id` / `revoca_id` | perioada reală a unei decizii înlocuite / revocate (HR nu scrie `data_efect_pana`) → derivată în S9a |
| Rubrica responsabililor CTC | `ctc_responsabili` (S2b) | angajat, `de_la` / `pana_la`, istoric; pe firmă | — (sursa rolului `ctc`) |
| Sudurile | `izo_suduri` (canonica; `poanson` text, `data_sudura` NULL la importul din dosar) | un rând pe sudura canonică; remedierile sunt atribut, nu rânduri (D1) | sudorii, autorizația folosită, data fiecărei execuții |
| Registrul documentelor | `ctc_registru_semnaturi` (S0b) | bifa pe rol, `hr_decizie_id` rezervat (rămâne NULL în S9a) | legătura bifei cu titularul (D5) → calculată la citire |
| WPS / WPQR, poansoane | nicăieri în BD | — | entitățile întregi |

## 2. Modelul (migrarea 20270126a; obiecte noi `ctc_` / `fn_ctc_`; nimic pe `izo_*` / `hr_*`)

### 2.1 Procedurile — `ctc_proceduri_sudare` + `ctc_wps_wpqr`
* `tip` (wps / wpqr), `numar`, `revizie`, `data_emitere`, `valabil_pana` / `fara_expirare` (ambele lipsă = valabilitate necunoscută), observații, scanul
  (`ctc-documente`, sub `proceduri/<id>/`, înregistrat de `fn_ctc_procedura_scan` doar dacă fișierul există; CAS pe calea citită de apelant: o cerere
  bazată pe o stare veche = `40001`), `stare` activa / retrasa (cu motiv, fără ștergere).
* **Domeniul enumerat** (o singură definiție: `fn_ctc_sudare_optiuni()`): `procedee` (ISO 4063), `material_grupe` (ISO/TR 15608), `grosime_min/max_mm`,
  `diametru_min/max_mm`, `pozitii` (ISO 6947), `tip_imbinare` (BW / FW). Lipsa = NULL = necunoscut, nu „orice”; o listă goală e refuzată.
* Identitatea, domeniul și datele sunt înghețate după creare; corectura = retragere + revizie nouă. O procedură vie pe (tip, număr fără majuscule, revizie).
* `ctc_wps_wpqr`: WPS-ul → WPQR-urile ACTIVE pe care se sprijină (tipurile impuse de FK-uri compuse `(id, tip)`).

### 2.2 Poansoanele — `ctc_poansoane` (decizia 2)
* `cod` (majuscule, `^[A-Z0-9][A-Z0-9.-]{0,19}$`), titularul (`employee_id` SAU `extern_id`), `de_la` / `pana_la`, retragere cu motiv. Un cod are cel mult
  un titular pe zi: garda refuză suprapunerea (23505); RPC-urile țin lock-ul consultativ al codului înaintea scrierii. Închiderea perioadei = `fn_ctc_poanson_inchide`
  (CAS pe sfârșitul citit de apelant: o închidere bazată pe o stare veche = `40001`).
* Celula din schemă → coduri: `fn_ctc_poansoane_parseaza(text)` (separatoarele de la capete se ignoră; un fragment invalid = toată celula NULL).
  Separatoarele = cheia `poanson_separatori` din `fn_ctc_sudare_optiuni()` (singura definiție; ecranul o citește pentru textul de ajutor); `;` intră cu `20270127a` (§6).

### 2.3 Domeniul confirmat al autorizației — `ctc_autorizatii_domeniu` (decizia 4)
* Pe `hr_autorizatii.id` (fără FK: HR neatins): procesele, grosimea min–max, diametrul min–max (NULL = necunoscut). O versiune vie pe autorizație; corectura
  = CAS pe versiunea citită (`40001` dacă s-a schimbat) + motiv; versiunea veche devine „inlocuita”.

### 2.4 Execuțiile și sudorii — `ctc_sudura_executii` + `ctc_sudura_sudori`
* **Execuția** = `sudura_id` (`izo_suduri.id`, fără FK) + `remediere` (0 = inițiala, 1 = R, 2 = R2 … 9); proiectul și tronsonul le scrie SERVERUL din sudură;
  o sudură anulată = refuz. `data_executie` (NULL = necunoscut), `procedura_id` (WPS / WPQR activ), corecturile CTC (`procedee_ctc`, `grosime_ctc_mm`,
  `diametru_ctc_mm`). Creare (o execuție vie pe (sudură, remediere): a doua = `40001`) sau corectură cu CAS pe IDENTITATEA execuției citite ȘI pe versiunea
  ei + motiv (o execuție retrasă și recreată începe tot cu versiunea 1: o corectură întârziată a celei vechi = `40001`); fiecare modificare scrie
  rândul de dinainte / de după în `ctc_sudare_istoric`. Retragerea cere întâi retragerea sudorilor.
* **Sudorii**: titularul (angajat / extern), `autorizatie_id` (opțională; dacă e dată: de sudor, neștearsă, A TITULARULUI), `poanson_id` (opțional, activ, al
  titularului → sursa „poanson”, altfel „manual”). O persoană o singură dată pe execuție. Doar referințe: nicio dată personală în tabelele CTC.

### 2.5 Verificarea la data execuției — `fn_ctc_sudori_verificare(carte, tronson, după_execuție, după_sudor, limită)`
Regula comună §5: **trecut / neconcordanta / necunoscut**, cu motiv pe fiecare criteriu; un rând pe (execuție, sudor activ); execuția fără sudori = un rând
„necunoscut / fara_sudori”. Rezultatul = cel mai rău (neconcordanta > necunoscut > trecut). Nu blochează nimic. Paginile sunt pe RÂNDURI (≤ 500, sub
plafonul API), keyset pe cheia completă a rândului (execuția, `cheie_sudor` = sudorul sau 0): o execuție cu mulți sudori se poate rupe între pagini fără pierderi.
Dovezile de neconcordanță (retrasă, emisă după, expirată) au întâietate față de lipsuri; o procedură „fără expirare” cu emiterea lipsă = necunoscut.

| Criteriu | trecut | neconcordanta | necunoscut |
|---|---|---|---|
| procedura | aleasă, activă, emisă ≤ data ≤ valabilă (sau fără expirare) | retrasă / emisă după / expirată | lipsă, data execuției lipsă, valabilitatea / emiterea lipsă |
| autorizatie | a titularului, de sudor, neștearsă | ștearsă / alt tip / alt titular | lipsă (sau execuția fără sudori) |
| valabilitate | emisă ≤ data execuției ≤ expirare (sau fără expirare) | emisă după / expirată | data execuției / emiterii / expirării lipsă |
| proces | procesele execuției ⊆ cele confirmate | proces neacoperit | proces lipsă / domeniu neconfirmat |
| grosime, diametru | intervalul execuției ⊆ cel confirmat | în afara lui | valoare lipsă / domeniu neconfirmat |
Procesul / grosimea / diametrul execuției = corectura CTC, altfel procedura aleasă (grosimea și diametrul ca interval min–max ale procedurii).

### 2.6 Propunerea din poanson — `fn_ctc_sudori_propune(carte, tronson, după, limită)` (doar citire)
Sudurile proiectului cărții, pe pagini (keyset pe id, ≤ 500), cu celula desfăcută și, pe fiecare cod, titularii activi la data de referință (data execuției
celei mai noi; la inițială, cu rezerva datei din Izometrie): `gasit` / `ambiguu` / `cod_necunoscut`; fără dată = `fara_data` cu toți titularii codului.
CTC confirmă prin `fn_ctc_sudor_adauga` — nimic nu se leagă automat.

### 2.7 Semnatarii pe rol + perioadă (D5; deciziile 6 + 7)
* O singură definiție internă: `fn_ctc_titulari_perioade_interne(proiect)` / `fn_ctc_titulari_interne(proiect, rol, data)`:
  * `rte` → RTE + RTE_MEC, `rts` → RTS, `sef_santier` → SEF_SANTIER: deciziile HR pe proiect, emise (emisa / semnata / inlocuita / revocata); începutul =
    `data_efect`, sfârșitul = cel mai mic dintre `data_efect_pana` și (data efectului primei decizii emise care o înlocuiește / revocă − 1 zi);
    `perioada_sigura` = fals la date lipsă (efect, angajat, succesor fără dată, înlocuită fără succesor găsit);
  * `ctc` → rubrica `ctc_responsabili`, `de_la` … `pana_la` inclusiv, pe toate proiectele;
  * restul rolurilor = „fara_sursa”.
* Citiri: `fn_ctc_titulari(proiect, rol, data)`, `fn_ctc_semnatari_perioade(carte)` (fila „Semnatari”), `fn_ctc_semnatari_verifica(carte)` (bifele active:
  semnatarul = titular sigur → trecut; titulari siguri, alt semnatar → neconcordanta; fără sursă / fără titular / perioadă nesigură / extern → necunoscut).
* **Legătura cu S0b**: registrul S0b (`ctc_registru_semnaturi`) rămâne NEATINS — S9a nu scrie în el (coloana rezervată `hr_decizie_id` rămâne NULL, CHECK-ul
  S0b neschimbat). Decizia HR a fiecărui titular apare la CITIRE, în `fn_ctc_semnatari_verifica` (câmpul `titulari`), cu dreptul CTC + accesul pe proiect.
  (Review r1: legătura cu decizia HR se arată doar împreună cu accesul pe proiect, deci se calculează la citire, nu se stochează.)

### 2.8 Dreptul și scrierile
Citire: `fn_ctc_drept(false)`; scriere: `fn_ctc_drept(true)` (editor / admin `ctc`); pe datele unui proiect, și `fn_executie_proiect_permis(proiect, false)`
(contul restrâns în Execuție nu vede / nu scrie proiectele nepermise; o sudură inexistentă și una nepermisă dau același 42501). RPC-uri DEFINER cu `p_cheie
uuid` (L04 / L05, `ctc_sudare_intentii`: retry = același rezultat, altă cerere = `CT409`), proveniența din `auth.uid()`, fără DELETE / TRUNCATE, RLS pe toate
tabelele, `anon` / `service_role` fără drepturi. Ordinea lock-urilor: cheia → lock-ul consultativ (codul / sudura / autorizația) → părintele → copiii.
Migrarea creează doar obiecte noi: niciun lock puternic pe obiecte existente.

### 2.9 Porțile Izometriei
Funcțiile S9a citesc `izo_suduri` ca proprietar (DEFINER) și nu cheamă nimic `fn_izo_`; nimic nu se schimbă pe `izo_*`. Detectorul CI cere ritualul
(`docs/izometrie/PORTI_REGULA.md`): PRE verde în `$pre$`, ștampilele calculate + POST în `$post$` (ies identice). Proba PGlite rulează poarta E2 REALĂ:
verde cu cele 31 de funcții, roșie pe un DEFINER care citește registrul Izometriei / cheamă `fn_izo_*`.

## 3. Ecranul (PR-ecran, după PR-BD)
CTC → **„🔥 WPS și sudori”** (proceduri cu domeniul și valabilitatea; poansoanele; domeniul confirmat al autorizațiilor; pe carte / tronson: sudurile,
execuțiile, sudorii, verificarea și propunerea din poanson) și **„✍️ Semnatari”** (pe fiecare rol, titularii pe perioade + verificarea bifelor). Editare doar
editor / admin `ctc`. Fără migrare aplicată: „încă neactiv”, fără scrieri.

## 4. Probe (PR-BD)
* `scripts/pglite/test_ctc_wps_sudori_local.mjs` (PGlite 0.4.6 = PG 17.5): validatorul runnerului, detectorul porților, paritatea scheletului, amprentele
  din `$pre$`, dry-run-ul (9 blocuri), L15 v2 (manifestul = `supabase/tests/20270126a_ctc_wps_sudori.l15.obiecte.tsv`), refuzurile, revenirea, mutanții,
  poarta E2 reală.
* `supabase/tests/20270126a_ctc_wps_sudori_dryrun.sql` (clonă, ROLLBACK), `_preview.sql` (producție, doar citire), `_concurenta.sh` (cluster dispensabil:
  revenirea sub concurență, poanson suprapus / disjunct, execuție dublă, CAS execuție / domeniu, sudor vs retragere, cheia de intenție).
* Scripturile pentru clonă stau în afara depozitului (le rulează coordonatorul).
* **Plafonul (runda 3, 02.12.2026):** proba cu ROLLBACK pe producție a depășit de două ori plafonul standard de 5000 ms (amprenta globală singură
  ~1,2–1,4 s, apoi corpul) → migrarea se livrează cu **plafonul extins** (`--plafon-tranzactie-ms 15000 --plafon-extins`, antetul + garda din `$pre$`),
  după procedura din `docs/LIVRARE_L15_V2.md` §7 „Livrarea cu plafonul extins” (fereastra 21:00–06:00 sau ziua cu acordul owner-ului, observator,
  oprire manuală). Revenirea rămâne la 2000. Nimic altceva nu se schimbă (corpul, lista obiectelor, dry-run-ul).

## 5. Întrebări deschise (nu blochează PR-BD)
* ~~În datele S1 (import din dosar) apar celule ca „PAA;WGP”: „;” NU e separator după decizia 2 → celula e „necunoscută”. Se adaugă „;” la separatoare?~~
  **Închis 02.12.2026: da** (decizia owner-ului) → §6, migrarea `20270127a`.

## 6. S9a+: „;” separator de poanson (migrarea `20270127a_ctc_poanson_separator`, NEAPLICATĂ)
* **Decizia owner-ului (02.12.2026):** în celula de poanson din schemă, `;` separă poansoanele, ca `/`, `,`, `+` și spațiul („PAA;WGP” = două poansoane).
* **Migrarea** (după `20270126a`, cerută în `$pre$` prin amprentele corpurilor): `CREATE OR REPLACE` pe exact două funcții, cu aceleași atribute / drepturi:
  `fn_ctc_sudare_optiuni()` → `poanson_separatori` = `[/,+;[:space:]]+` (restul cheilor identice, verificat în postcondiție); `fn_ctc_poansoane_parseaza(text)`
  → `;` ignorat și la capetele celulei. Nimic nu e scris în tabele (desfacerea se calculează la citire, în `fn_ctc_sudori_propune`).
* **Celulele vechi:** o celulă fără `;` se desface exact ca înainte (seturile diferă doar prin `;`; preflight-ul o dovedește pe datele live din `izo_suduri`,
  dry-run-ul o reverifică după aplicare, în sens invers). Cu `;`: `PAA;WGP`, `PAA; WGP`, `PAA;;WGP` → 2 coduri; `;PAA;` → 1; `AB1;?` → tot necunoscută.
* **Siguranța funcțiilor IMMUTABLE schimbate (review r1):** `$pre$` și revenirea calculează închiderea textuală tranzitivă a funcțiilor care le cheamă
  (orice schemă, inclusiv corpuri `BEGIN ATOMIC`; numele căutat fără deosebire de majuscule, review r2; un corp cu `U&"…"` intră mereu, cu excepția de mai jos) și cer EXACT căile revizuite: 8 RPC-uri S9a (semnătură + amprenta corpului) și, drept consumatori
  persistenți, EXACT cele 9 CHECK-uri S9a (tabel + nume + amprenta definiției; citesc doar chei neschimbate). Un CHECK nou (chiar pe toată valoarea
  listelor), un index / o coloană generată / un view / o politică / un trigger pe oricare funcție din închidere, direct sau printr-un wrapper = refuz.
  Limita declarată: un nume construit dinamic într-un `EXECUTE` nu intră în închiderea textuală.
* **Excepția `U&` (runda 2, după preview-ul producției din 02.12):** pe producție singurul corp cu `U&"` e poarta Izometriei `fn_izo_porti_lipsa()`
  (20261230a), unde `U&"` apare doar ca text: într-un comentariu și în regex-ul cu care poarta caută ea însăși `U&"` în alte corpuri. Cu regula „intră mereu”, ea și cei 65 care o cheamă tranzitiv (porțile / RPC-urile Izometriei,
  accesul Execuției) intrau în închidere: 76 de funcții, peste plafonul de 40 (preview-ul arăta 52 pentru că bucla lui se oprea la plafon). Niciuna nu
  numește listele / desfacerea. Garda păstrează regula fail-closed, cu o singură excepție fixată pe semnătură + amprenta corpului (corpul revizuit al porții);
  corpul porții schimbat, același corp sub alt nume / schemă sau orice alt corp cu `U&"` = intră în închidere (refuz). Cu excepția, închiderea producției =
  EXACT cele 8 RPC-uri S9a (aceeași amprentă ca în probă), iar plafonul de 40 rămâne (10 funcții). Dacă o migrare a Izometriei schimbă corpul porții înainte
  de aplicare, `20270127a` refuză și se actualizează amprenta excepției (după revizuirea noului corp).
* **Plafonul:** standard (5000 ms); dacă proba cu ROLLBACK pe producție îl depășește (amprenta globală ~1,2–1,4 s pe calcul), se trece pe plafonul extins ca la 20270126a.
* **Ordinea revenirilor:** `20270127a` întâi (repune corpurile și comentariul 20270126a verbatim), apoi, dacă e cazul, `20270126a` (care refuză cât timp
  corpurile sunt cele noi). Sudorii confirmați între timp rămân valabili (legătura e spre registrul poansoanelor, nu spre celulă).
* **Dry-run-ul 20270126a** e legat de regula veche (cere `AB1;X9` = necunoscut la `t_poansoane`): după `20270127a` pică exact acolo; pe clonă se rulează
  dry-run-ul `20270127a` (blocurile `t_parseaza`, `t_optiuni`, `t_date`, `t_propune`).
* **Ecranul** citește separatoarele din `fn_ctc_sudare_optiuni()` (`textSeparatoarePoanson` în `src/ctc/ctcSudare.js`), deci textul de ajutor e corect înainte
  și după migrare; nu există altă replică JS a desfacerii (importul din dosar păstrează celula ca text).
* **Probe:** `scripts/pglite/test_ctc_poanson_separator_local.mjs` (validatorul, constantele din textul 20270126a, cazurile, dry-run-ul, L15 v2 = lista
  `supabase/tests/20270127a_ctc_poanson_separator.l15.obiecte.tsv` — exact cele două funcții „schimbat”, refuzurile, revenirea, mutanții);
  `supabase/tests/20270127a_ctc_poanson_separator_dryrun.sql` (clonă) și `_preview.sql` (producție, doar citire: câte celule au `;` și cum ar ieși).
