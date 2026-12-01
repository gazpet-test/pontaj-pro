# CTC S9a — WPS / WPQR, sudorii pe sudură, semnatarii pe rol (inventar + propunere de model, ÎNAINTE de cod)

Data: 02.12.2026 · Spec-mamă: `docs/ctc/SPEC_CARTE_TEHNICA_TRONSOANE.md` v1.3 (§1 D1 / D5 / D14 / D15, §2, §4 rândul S9a, §5 regula comună + 11 / 12 / 16, §6, §7)
· Depinde de: S0a (20270122a, aplicată), **S0b (20270123a, PR #1248, NEAPLICATĂ)** — branch-ul S9a pornește din branch-ul S0b · Migrarea rezervată:
**`20270126a`** · Stare: **inventar + propunere; codul începe după răspunsurile owner-ului la §4.**

## 1. Inventar: ce există deja (se refolosește, nu se dublează)

| Ce | Unde | Ce are | Ce NU are (pentru S9a) |
|---|---|---|---|
| Autorizațiile sudorilor | `hr_autorizatii` + `hr_autorizatii_tipuri` (categoria `sudura`), citite în CTC prin `fn_ctc_autorizatii_sudori()` (20261222b, doar câmpurile profesionale) | titular (angajat SAU extern din `hr_personal_extern`), număr, emitent, `data_emitere`, `data_expirare` / `fara_expirare`, `procedeu_sudura` (**text liber**), `diametru_teava_mm` (**un singur număr**), `calitate_material` (text), `subcategorie`, `domenii text[]`, scanul, `inlocuita_de_id`, `deleted_at` | domeniul de calificare **enumerat** (procedee ISO 4063, grosime min–max, diametru min–max, poziții, tip îmbinare); legătura cu poansonul |
| Deciziile de numire | `hr_decizii` + `hr_decizii_tipuri` (20261018a) | `tip_cod` (RTE, RTE_MEC, RTS, SEF_SANTIER, MP, CTC_QC, …), `rol_cod`, `nivel` proiect / firmă, `proiect_id`, `employee_id`, `data_efect` / `data_efect_pana`, `stare` (draft / emisa / semnata / anulata / revocata / inlocuita), `inlocuieste_id` / `revoca_id` | o funcție „titularul rolului R pe proiectul P la data D”; **perioada reală** a unei decizii înlocuite / revocate (HR NU scrie `data_efect_pana` la înlocuire / revocare: sfârșitul = `data_efect` al deciziei care o înlocuiește / revocă − 1 zi); tipuri pentru diriginte, proiectant, ISC, examinator VT, controlor PVV |
| Rubrica responsabililor CTC | `ctc_responsabili` (S2b, 20270121a, aplicată) | angajat, `de_la` / `pana_la`, istoric; **pe firmă**, nu pe proiect | — (S9a doar o citește pentru rolul `ctc`) |
| Sudurile | `izo_suduri` (canonica: `nr` + `sufix`, `poanson` **text unic**, `executant` text, `data_sudura` — NULL la importul „din dosar”, S1), `izo_dosar_suduri` (S1: `refacuta` + `remediere` 0..9, poansonul din schemă) | un rând pe sudura **canonică**; remedierile (`R`, `R2`, …) sunt un atribut, nu rânduri noi (D1) | sudorii (mai mulți), autorizația folosită, data fiecărei **execuții** (sudura + numărul remedierii, §2), procesul real (S1 l-a lăsat pentru „echipă + WPQR”) |
| Registrul documentelor | `ctc_registru_semnaturi` (S0b) | bifa pe rol: `employee_id` SAU extern, `data_semnare`, **`hr_decizie_id` rezervat S9a** (CHECK `IS NULL`) | legătura bifei cu titularul (D5) |
| Aparatele de măsură | `logistica_amc` (`data_expirare NOT NULL`) | — | nu e în S9a (S5 / S7) |
| WPS / WPQR | **nicăieri** în BD; în cărți: WPQR-uri ca PDF (Bentu: 2 WPQR, procesele 111 și 135+136, WPS-ul trecut în ele; Lot 1: IL + WPS + WPQR) | — | entitatea întreagă |
| Poanson → sudor | **nicăieri** (S1 §6 l-a lăsat pentru S9a) | în actele reale poansonul e **personal** (tabelul sudorilor: nume / poanson / autorizație; o sudură poartă poansoanele tuturor sudorilor echipei) | registrul poansoanelor |
| Arhiva „calificare” (§7 „Pentru ERP”) | NAS (WPQR, autorizații, etalonări) | — | importul ei = felie separată, după „da” (fără date seed aici) |

Porțile Izometriei: S9a **nu creează nimic pe tabelele `izo_*`** (nici coloane, nici FK, nici trigger-e). Legătura cu sudura e `sudura_id` verificat de
gardă la inserare (ca `tronson_id` din S0a): un FK spre `izo_suduri` ar bloca ștergerile Izometriei și ar intra în perimetrul porților. Funcțiile S9a
citesc `izo_suduri` ca proprietar (DEFINER) fără să cheme `fn_izo_*` (o funcție din afara registrului care cheamă `fn_izo_*` intră în închiderea porții
E2); proba PGlite rulează porțile reale.

## 2. Propunerea de model (migrarea 20270126a; toate obiectele noi `ctc_` / `fn_ctc_` / `v_ctc_`)

### 2.1 Procedurile de sudare — `ctc_proceduri_sudare` + `ctc_wps_wpqr`
* `tip` (`wps` / `wpqr`), `numar`, `revizie`, `data_emitere`, `valabil_pana` / `fara_expirare` (ambele lipsă = valabilitate „necunoscut”, ca S0-3),
  scanul (`ctc-documente`, sub `proceduri/<id>/`), `stare` (activa / retrasa cu motiv; fără ștergere).
* **Domeniul, enumerat** (o singură definiție: `fn_ctc_sudare_optiuni()`, citită de CHECK-uri, RPC-uri și ecran): `procedee` (coduri ISO 4063:
  111, 114, 121, 135, 136, 138, 141, 15, 311, …), `material_grupe` (grupele ISO/TR 15608), `grosime_min_mm` / `grosime_max_mm`, `diametru_min_mm` /
  `diametru_max_mm`, `pozitii` (ISO 6947: PA … PH, PJ, H-L045, J-L045), `tip_imbinare` (BW / FW). Valoare lipsă = „necunoscut”, nu „orice”.
* `ctc_wps_wpqr` (wps ↔ wpqr, mulți-la-mulți): un WPS se sprijină pe unul sau mai multe WPQR; gardă: tipurile corecte.
* Pe firmă (propunere, întrebarea 1): aceleași WPQR servesc toate proiectele; cartea le filtrează după perioadă / grosime / proces (S9b).

### 2.2 Poansoanele — `ctc_poansoane` (întrebarea 2)
* `cod`, titularul (`employee_id` SAU `extern_id` din `hr_personal_extern`), `de_la` / `pana_la`, `stare`. Un cod are cel mult un titular pe o zi
  (suprapunerea = refuz 23505, verificată sub lock pe cod). Doar referința la persoană; nicio dată personală copiată.

### 2.3 Execuțiile și sudorii — `ctc_sudura_executii` + `ctc_sudura_sudori`
* **Execuția** (§2, D1) = `sudura_id` (`izo_suduri.id`) + `remediere` (0 = sudura inițială, 1 = `R`, 2 = `R2`, …): `data_executie` (NULL =
  „necunoscut”), procesul real (`procedee`, enumerat), `procedura_id` (WPS / WPQR folosit), grosimea și diametrul (opționale), sursa fiecărui câmp
  (`izo` / `schema` / `ctc`). E și ținta viitoare a lotului de examinare din S3 („mulțime explicită de execuții”).
* **Sudorii execuției**: titularul (angajat / extern), `autorizatie_id` (`hr_autorizatii`, opțională = „necunoscut”), `poanson` (codul citit, dacă
  legătura vine din poanson), `sursa` (`poanson` / `manual`), retragere cu motiv. O persoană o singură dată pe execuție (index unic parțial).
* **Propunerea din poanson** (fără scriere): `fn_ctc_sudori_propune(proiect, tronson)` desface `izo_suduri.poanson` în coduri și întoarce titularii
  valabili la data sudurii; CTC confirmă (RPC) — nimic nu se leagă automat.

### 2.4 Verificarea la data execuției (regula comună §5: trecut / neconcordanta / necunoscut, cu motive; nu blochează importul istoric)
Pe fiecare (execuție, sudor), calculată la citire (`fn_ctc_sudori_verificare(carte)`, DEFINER, doar câmpuri profesionale):

| Verificare | trecut | neconcordanta | necunoscut |
|---|---|---|---|
| autorizația | aleasă, a titularului, de sudor, neștearsă | alt titular / alt tip / ștearsă | lipsă |
| valabilitatea la `data_executie` | emisă ≤ data ≤ expirare (sau `fara_expirare`) | emisă după / expirată | data execuției lipsă; expirare lipsă fără `fara_expirare` |
| procesul | procesele execuției ⊆ procesele autorizației | proces neacoperit | proces lipsă pe execuție; procedeul autorizației necitibil |
| grosimea / diametrul | în domeniul confirmat al autorizației | în afara domeniului | valoare lipsă (execuție sau domeniu) |
Rezultatul pe sudor = cel mai rău dintre verificări (neconcordanta > necunoscut > trecut); pe execuție: fără niciun sudor = „necunoscut”.

### 2.5 Semnatarii pe rol + perioadă (D5)
* `fn_ctc_titulari(p_proiect, p_rol, p_data)` (DEFINER, citire): `rte` → `RTE`, `rts` → `RTS`, `sef_santier` → `SEF_SANTIER`, `ctc` → `CTC_QC` pe
  proiect **și** rubrica `ctc_responsabili` (întrebarea 6). Decizie valabilă = `stare IN ('emisa','semnata')`, nivel proiect pe acel proiect,
  `data_efect ≤ D`, sfârșitul = cel mai mic dintre `data_efect_pana` și (`data_efect` al deciziei care o înlocuiește / revocă − 1 zi). Rolurile fără
  tip HR (diriginte, proiectant, isc, examinator_vt, controlor, subcontractor) = „necunoscut / fără sursă în ERP”, nu refuz.
* `fn_ctc_semnatari_perioade(p_carte)`: pentru ecran, toate perioadele pe fiecare rol al proiectului cărții.
* **Legătura cu S0b**: trigger nou BEFORE INSERT pe `ctc_registru_semnaturi` care pune `hr_decizie_id` = decizia titularului valabil la
  `data_semnare`, dacă angajatul bifei e titularul unic găsit; altfel NULL (= „necunoscut”, fără refuz). CHECK-ul S0b `hr_decizie_id IS NULL` se
  înlocuiește cu „NULL sau setat de trigger”. Corpul RPC-urilor S0b rămâne neatins. Verificarea pe document (titularul = semnatarul, §5.12):
  `fn_ctc_registru_titulari(carte)` → trecut / neconcordanta (semnează altcineva decât titularul) / necunoscut.

### 2.6 Dreptul și scrierile (ca S0a / S0b)
Citire: `fn_ctc_drept(false)`; scriere: `fn_ctc_drept(true)` (editor / admin `ctc`), RPC-uri DEFINER cu `p_cheie uuid` (L04 / L05, tiparul
`ctc_registru_intentii`), proveniența din `auth.uid()`, fără DELETE / TRUNCATE, RLS pe toate tabelele, `anon` / `service_role` fără drepturi.
HR.jsx, `hr_*`, `izo_*`, `executie_*` nu primesc nimic.

## 3. Ecranul (PR-ecran, după PR-BD)
CTC → fila **„🔥 WPS și sudori”** (listă WPS / WPQR cu valabilitate și domeniu; poansoanele; pe tronson: sudurile, execuțiile, sudorii și starea
verificării, cu propunerea din poanson de confirmat) și fila **„✍️ Semnatari”** (pe fiecare rol, titularii pe perioade, din HR + rubrica CTC).
Editare doar editor / admin `ctc`. Fără migrare aplicată: „încă neactiv”, fără scrieri.

## 4. Întrebări pentru owner (răspunsurile schimbă modelul — înainte de cod)
1. **WPS / WPQR**: A) pe firmă, comune tuturor proiectelor (propus) · B) pe proiect / carte.
2. **Poansonul**: A) personal, registru pe firmă cu perioadă (propus, ca în actele Bentu) · B) pe proiect · C) codul de echipă (Lot 1 „linii”) cu
   componența echipei pe perioadă. Și: cum se scriu mai multe poansoane în aceeași celulă din schemă (separator)?
3. **Data execuției la remedieri**: `izo_suduri.data_sudura` e una pe sudura canonică. A) fiecare execuție are data ei, completată de CTC (propus;
   lipsă = „necunoscut”) · B) doar ultima execuție se verifică.
4. **Domeniul autorizației sudorului**: în HR procedeul e text liber și diametrul un singur număr. A) CTC confirmă o dată domeniul enumerat al fiecărei
   autorizații, într-un tabel CTC (citit de pe scan; HR neatins) — propus · B) regulile ISO 9606-1 calculate din câmpurile HR · C) doar valabilitatea +
   procesul, grosimea / diametrul rămân „necunoscut”.
5. **Procesul real / grosimea / diametrul execuției**: A) din WPS-ul / WPQR-ul ales pe execuție, cu suprascriere de CTC (propus) · B) doar introduse de CTC.
6. **Rolul `ctc`**: A) decizia `CTC_QC` pe proiect; rubrica S2b doar dacă lipsește decizia (propus) · B) oricare dintre ele · C) doar decizia.
7. **Rolurile fără decizie HR** (diriginte, proiectant, ISC, examinator VT, controlor PVV): A) rămân „necunoscut / extern” în S9a (propus; examinatorul VT
   și controlorul pot veni cu S3 / S5) · B) tipuri noi de decizie în HR (atinge HR: alt PR, alt „da”).

## 5. Probe (după cod; tiparul S0b)
PGlite cu porțile Izometriei reale + scheletul S0a / S0b, dry-run pe clonă (`supabase/tests/20270126a_*_dryrun.sql`), revenire cu verificarea
definițiilor exacte, L15 v2 (plafon 5000, manifestul `…l15.obiecte.tsv`), concurență (două sesiuni: poanson suprapus, aceeași cheie), mutanți;
probele pe clonă în `C:\Users\Gazpet-Ai\claude-tasks\s9a_clona\` (coordonatorul).
