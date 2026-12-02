# CTC S4 — PV-urile de lucrări ascunse (PVLA) emise din ERP: catalog, registru, generator, import istoric

Data: 02.12.2026 · Stare: **specificație, fără cod și fără migrare** · Spec-mamă: `docs/ctc/SPEC_CARTE_TEHNICA_TRONSOANE.md` v1.3 (§1 D2–D6, D9,
D12–D15, S0-1, S0-5; §2; §4 rândul S4; §5 regula comună + 2, 3, 4, 7, 8, 10, 11, 12, 13, 17, 18; §6; §7) · Depinde de: S0a (`20270122a`), S0b
(`20270123a`), S9a (`20270126a` + `20270127a`) — aplicate; S6 (`20270129a`, PR #1260 / #1261) — migrarea încă neaplicată.

Sursele (citite, păstrate în arhiva internă, nu în repo — conțin date de proiect): programul de control aprobat al Lotului 1 (PCCVI de execuție,
cu avizul ISC), cele 11 fișiere „Procese verbale la SL” (716 PV, sursa oficială a istoricului, S0-5), varianta compilată „PVLA – tronson n”,
dosarele T1–T3, scanurile semnate din dosarul CTC (95 de fișiere clasificate ca PVLA + 17 compilații lunare) și ciornele de PV de montaj făcute
de mână în noiembrie–decembrie 2026 (T5, T7, T10, T11). Cifrele de mai jos vin din aceste citiri. Persoanele apar doar prin rol; exemplele de
text sunt sintetice (valori, coduri și km inventate), iar codul proiectului, al planșelor și numele obiectivului nu apar.

**Prescurtări:** E = executantul (pe formular: CTC, șef de șantier, RTE) · B = beneficiarul (dirigintele de șantier) · P = proiectantul ·
I = ISC · BM = buletin de măsurare · „sondaj” = P semnează doar dacă participă (legenda programului) · „rândul 4.15” = numărul de ordine din PCCVI.

---

## 0. Pe scurt

1. Un PVLA = **un document din registrul S0b** (poziția `p2_pvla`, formularul `il_029_001`) + **conținutul lui S4** (fază, lanț, unitate,
   subtraversare, date, km, cantități, suduri, planșe, texte, anexe BM, participarea proiectantului, anunțul de 10 zile). Numărul, versiunile
   (D13), bifele pe rol (D14), scanul și anularea rămân ale registrului; S4 nu le dublează.
2. **Catalogul fazelor** e închis (cod, lanț, rândul PCCVI, formularul cerut, semnatarii, „sondaj P”, granularitatea, BM-urile cerute, succesorul
   real). Textele fixe sunt **versionate** și se folosesc la emitere doar aprobate (D12).
3. **Generatorul** produce DOCX pe formularul real (același mecanism ca ciornele de montaj de acum: corpul PV-ului repetat pe pagini, antetul și
   subsolul formularului), cu numele semnatarilor luate din ERP la data PV-ului (D5). PDF-ul din carte = scanul semnat.
4. **Importul istoric** citește originalele „la SL” (nu tabelul de lucru), creează câte un document pe PV distinct (702 din 716 rânduri), leagă
   scanurile semnate și nu inventează nimic: tot ce lipsește e „necunoscut” până confirmă CTC (regula comună §5).
5. Toate cele cinci decizii ale owner-ului (§4) sunt **parametri** ai cărții (tabelul `ctc_pvla_reguli`, versionat) sau ai unei serii; niciuna
   nu schimbă arhitectura. Trei dintre ele cer însă o extindere mică a registrului S0b (§2.9), marcată la fiecare decizie.
6. Feliile (§5): **S4a** catalog + reguli (PR-BD + ecran) → **S4b** registrul PVLA (PR-BD) → **S4c** emitere + DOCX (ecran) ∥ **S4d** import istoric
   → **S4e** raportul de acoperire + lista săptămânală a verificărilor. Parserul importului și șablonul DOCX pot porni imediat, în paralel.

---

## 1. Catalogul fazelor, legat de PCCVI

### 1.1 Cum se citesc semnatarii

* Formularul real are **patru** locuri fixe în subsol: **CTC, șef de șantier, diriginte, RTE** (E + B), plus blocul „Atestăm refacerea
  (remedierea) lucrărilor conform proiectului” cu Constructor / Beneficiar, necompletat în practică. Același pe toate cele 716 PV.
* PCCVI cere **și proiectantul** (P) la rândurile 4.7, 4.26–4.31 (toate „sondaj”) și la cele care nu sunt PVLA în S4 (3.2, 4.13, 4.23, 5).
  Formularul generat primește atunci **al cincilea loc, „Proiectant”**, completat cu numele (a participat) sau cu mențiunea „nu a participat —
  control prin sondaj, conform programului de control” (a fost anunțat, nu a venit). Participarea e câmp al PV-ului, decis la tipărire (§2.4).
* Rolurile din registru (`roluri_cerute`): `ctc`, `sef_santier`, `rte`, `diriginte` mereu (= `roluri_semnatari` ai poziției `p2_pvla`) +
  `proiectant` doar când a participat. „Semnat” (S0b) cere bifa pe fiecare rol cerut; neparticiparea la sondaj nu cere bifă, dar cere
  câmpul completat (altfel „necunoscut” la §5.11).

### 1.2 Tabelul catalogului (profil Transgaz, volumul Conductă)

Coloane: **cod** · **lanțuri** (F = fir curent, L = subtraversare în șanț deschis „cu lest”, T = subtraversare cu tub de protecție,
U = traversare de utilitate) · **rândul PCCVI** · **formularul cerut** de program (în practică toate pe `il_029_001`) · **semnatari** ·
**pe ce se întocmește** · **BM atașate** · **istoric Lot 1** (PV „la SL”).

| # | Cod | Faza | Lanțuri | PCCVI | Formular | Semnează | Pe ce | BM | Istoric |
|---|---|---|---|---|---|---|---|---|---|
| 1 | `CULOAR` | Culoar de lucru cu decopertarea stratului vegetal | F | — (caiet de sarcini / practică) | PVLA | E+B | sector de km, interval de zile | — | 68 |
| 2 | `MONTAJ_FIR` | Montare țeavă pe culoarul de lucru (sudura firului) | F | — (sudura e documentată de 4.8–4.12) | PVLA | E+B | porțiune montată | — | 54 |
| 3 | `CURATARE_SUDURI` | Curățarea suprafețelor din zona sudurilor | F, L, T | **4.5** | PV + BM | E+B | grup de suduri (listă) pe sector / subtraversare; obiect: conductă sau tub | rugozitate (la fiecare 10 suduri, caiet de sarcini) | 124 |
| 4 | `IZOLARE_SUDURI` | Izolarea sudurilor cu manșoane | F, L, T | **4.7** | PV + BM | E+B + **P sondaj** | idem | aderență (pe loturi de 50 de suduri) | 123 |
| — | (PVV) | Continuitatea izolației înainte de lansare | F, T | 4.14 | PV + BM | E+B | porțiunea lansată | detector | **S5**, nu S4; S4 ține doar legătura |
| 5 | `SANT` | Execuția șanțului | F, L, T | **4.4**; la L și **4.26** (adâncimea înainte de lansare) | PVLA | E+B; la L **+P sondaj** | sector / subtraversare | — | 100 |
| 6 | `PAT` | Pat din pământ mărunțit | F, L | — (cerut pe lot, decizia 3) | PVLA | E+B | sector / subtraversare | — | 8 |
| 7 | `LANSARE` | Lansarea conductei în șanț | F | **4.15** | PVLA | E+B | **fiecare porțiune lansată** | — | 58 |
| 8 | `MONTAJ_CURBA` | Montarea curbelor în șanț | F | 4.15 | PVLA | E+B | curbă / grup de curbe, cu km | — | 15 |
| 9 | `ASTUPARE` | Astuparea și compactarea șanțului | F, L, T | **4.25** | PV (practica: PVLA) | E+B | sector / subtraversare | — | 93 |
| 10 | `REDARE_TEREN` | Aducerea terenului la starea inițială | F | 4.25 | PV (practica: PVLA) | E+B | sector | — | 13 |
| 11 | `SUBTR_MONTAJ` | Montarea țevii la subtraversare | L, T | 4.15 | PVLA | E+B | subtraversare | — | 27 |
| 12 | `SUBTR_GROPI_POZITIE` | Gropile de poziție | T | — (practică) | PVLA | E+B | subtraversare | — | 11 |
| 13 | `SUBTR_MONTAJ_TUB` | Montarea tubului de protecție | T | 4.30 (lanțul „cu tub”) | PVLA | E+B + P sondaj (*propus*) | subtraversare | — | 11 |
| 14 | `SUBTR_INTRODUCERE` | Introducerea conductei prin tub (distanțiere, etanșare) | T | 4.15 + 4.30 | PVLA | E+B + P sondaj (*propus*) | subtraversare | — | 11 |
| 15 | `SUBTR_IZOLARE_TUB` | Izolația și protecția mecanică a tubului | T | **4.30a** | PVLA + BM | E+B+P sondaj | subtraversare | izolație tub | 0 (o singură pereche curățare / izolare a sudurilor tubului, la CF) |
| 16 | `SUBTR_ANOZI` | Montajul anozilor de zinc | T | **4.30b** | PVLA + BM | E+B+P sondaj | subtraversare | anozi | 0 |
| 17 | `SUBTR_CONTACT_TUB` | Contactul tub de protecție – conductă | T | **4.30c** | PVLA + BM | E+B+P sondaj | subtraversare | izolare electrică tub–conductă | 0 |
| 18 | `SUBTR_FIBRA_CAMERETE` | Fibra optică și cameretele la subtraversare | T | **4.30d** | PVLA | E+B+P sondaj | subtraversare | — | 0 |
| 19 | `TRAVERSARE_UTILITATE` | Traversarea unei conducte de fluide / apă / canal / cablu, cu distanțele față de ea | U | **4.27 / 4.28 / 4.29** + **4.20** | PV | E+B+P sondaj | punctul de intersecție (registrul S6, categoria nouă — decizia 5c) | — | 0 (doar fraza „Nu există alte conducte…” din concluzia șanțului) |

* **Rândurile 4.15 și 4.25 acoperă mai multe coduri**: lansarea, curbele, montajul și introducerea la subtraversări = 4.15; astuparea și redarea
  = 4.25. Validarea §5.18 judecă cerința PCCVI prin reuniunea codurilor legate de ea, pe unitate.
* **Propuse, fără istoric** (15–19): există în program, nu există în PV-urile reale. Intră în catalog cu obligativitatea `de_confirmat`
  (CTC confirmă dacă se cer pe Lot 1 și dacă există în alt dosar). Până atunci raportul le arată „necunoscut”, nu „lipsă”.
* **În afara S4** (dar legate): 4.14 PVV (S5); 4.23 stația de robinete și 5 probele, faze determinante (S7); 4.8–4.13 sudura (S9a, S3, S2);
  4.1–4.3, 4.21 (volumul Construcții: lanț propriu săpătură → egalizare → armare → turnare → decofrare, adăugat când există un proiect
  cu Construcții generate); 4.31 fibra pe fir (volumul Fibră, documentele subcontractorului, atașate).
* **Faze din varianta compilată, nefolosite în „la SL”**: execuția lestului de beton, șanțul la conducta lestată, lansarea prin tragere de pe malul
  opus. Intră în catalog ca `de_confirmat` pe lanțul L (întrebare pentru CTC, nu pentru owner, §4.7).
* **Pistonarea** și astuparea după proba finală (blocul final, §2 din spec) sunt faze ale aceluiași catalog (lanțul „alte”), pentru proiectele
  care le cer; Lot 1 nu are niciun PV de pistonare în „la SL”.

### 1.3 Ordinea reală (succesorul) și textul tipărit „Se poate trece la”

Catalogul ține **separat** succesorul real (folosit de validarea ordinii, §5.2) și textul tipărit (care trimite uneori la o fază fără PV sau sare
una). Ordinea reală, din cele 716 PV:

* **F**: culoar → montaj pe culoar → curățare → izolare → (PVV) → șanț → pat → lansare → curbe → astupare → redare. Din 02.2026 PV-ul de țeavă
  al sectorului se numește „lansare”, înainte „montare pe culoar” (decizia 2).
* **L**: șanț → pat → montaj → curățare → izolare → astupare (toate în aceeași zi; patul doar la primele 7 din 15).
* **T**: șanț → gropi → tub → (curățarea / izolarea sudurilor tubului) → montaj → curățare → izolare → introducere → astupare; plus 15–18 propuse.
* **U**: un singur PV pe traversare (după șanț, înaintea lansării pe sectorul ei).

### 1.4 Ce e fix și ce e variabil pe fiecare tip (din formularele reale)

**Fix pe formular** (șablonul DOCX): titlul „PROCES – VERBAL PENTRU VERIFICAREA CALITĂȚII LUCRĂRILOR CE DEVIN ASCUNSE”, antetul cu codul
formularului, constructorul și obiectivul, rubricile, subsolul cu rolurile, blocul de remediere.

**Fix pe (tip, lanț)** (textele catalogului, aprobate D12): șablonul titlului fazei, al concluziei și „Se poate trece la”, cu câmpuri `{…}`.
Cinci tipuri (șanț, pat, curățare, izolare, astupare) au alt text pe lanțuri diferite, deci textul stă pe pereche (tip, lanț), nu pe tip.

**Variabil**, cu sursa din ERP:

| Câmp | Tipuri | Sursa în ERP | Rămâne de completat de mână |
|---|---|---|---|
| Nr. | toate | registrul S0b, la tipărire (decizia 1) | — |
| Data / interval de zile | toate | ciorna (șef de șantier / CTC); propusă din data pachetului zilei | ciorna o confirmă |
| Tronson în titlu („TRONSON n”) | toate cu fir | `ctc_carte_unitati.cod` / tronsonul legat | — |
| Subtraversarea (cod + denumire, km CF) | L, T, U | S6 (`ctc_subtraversari`), fotografie la emitere | — |
| Elemente de identificare (km) | toate | sectorul ciornei: interval(e) / punct / obiect; propus din pachetul de lansare (km-ul țevilor, `executie_tevi.poz_km_m`) și din S6 | sectorul, unde pachetul nu e în ERP |
| DN, De × g, marca oțelului | montaj, lansare, curbe, subtraversări, introducere | țevile din sector (pachet de lansare + S1); grosimile distincte toate (ex. „7.10 și 8.80”) | dacă țevile nu sunt legate (azi T5: 407 din 430 de suduri nelegate) |
| L (m) | culoar, montaj, lansare, șanț, tub, introducere (două lungimi) | suma țevilor din sector / lungimea S6; altfel introdusă | lățimea / adâncimea / volumul la culoar și șanț |
| N suduri + lista | curățare, izolare, montaj | sudurile S1 din sector (lista canonică, remedierile păstrate: `S12R`), N = distincte (§5.13) | lista, unde S1 nu are km |
| Nr. de curbe | curbe | rândurile de curbă din pachet | — |
| Planșe | toate | regula de configurație `plansa_pvla` + planșele unității / ale subtraversării (S6) | planșa unității, până există un câmp de planșe pe unitate |
| Dispoziția de șantier (nr. + dată) | toate, opțional | ciorna | da (azi „nr. 1” la 3 subtraversări) |
| Pasul distanțierelor | introducere | ciorna | da |
| Grosimea patului, lățimi, adâncimi | pat, culoar, șanț L | ciorna (valori implicite din text) | confirmare |
| Concluzia + „Se poate trece la” | toate | textul aprobat al (tip, lanț) cu valorile de mai sus | — (modificarea textului = text nou aprobat, nu editare pe PV) |
| Proiectantul: nume / „nu a participat” | tipurile cu P | `ctc_carte_semnatari_externi` + participarea pe PV | participarea |
| Numele semnatarilor (subsol) | toate | CTC: `ctc_responsabili` la data PV; șef de șantier, RTE: `hr_decizii` (S9a, `fn_ctc_titulari`); diriginte, proiectant: `ctc_carte_semnatari_externi` | rolul fără titular sigur la dată → ciorna arată „[de completat]”, tipărirea refuză |

Greșeli de șablon de reparat la aprobarea textelor (nu se copiază din istoric): concluzia curbelor purta grosimea țevii (toate 15), primele 8 lansări
aveau concluzia de montaj, 26 de PV (pat, șanț la L) nu aveau „Se poate trece la”, textul curățării la subtraversări nu numea subtraversarea.

---

## 2. Modelul de date propus (S4a + S4b)

Toate obiectele sunt noi (`ctc_pvla_*`, `fn_ctc_pvla_*`, `v_ctc_pvla_*`), cu regulile S0 / S6: RLS, clienții doar citesc (prin
`fn_ctc_carte_drept(carte, false)` ȘI `fn_executie_proiect_permis(proiect, false)`), scrierile doar prin RPC-uri SECURITY DEFINER cu
`search_path = public, pg_temp`, EXECUTE doar `authenticated`; proveniența (`creat_de`, `actualizat_de`, `aprobat_de`…) din `auth.uid()` în gărzi
BEFORE (L08); fără DELETE / TRUNCATE (trigger-e de refuz); cheie de intenție UUID pe fiecare scriere (L04 / L05, CT409 ca la S0b / S6);
ordinea lock-urilor scrisă în fiecare RPC (L06): cheia → `ctc_carti FOR KEY SHARE` → configurația activă `FOR SHARE` → regulile S4 active
`FOR SHARE` → unitatea / subtraversarea `FOR SHARE` → pachetul `FOR UPDATE` → PV-urile pachetului `ORDER BY id FOR UPDATE` → (registrul S0b, în
ordinea lui: documentul, advisory-ul seriei, seria). Nimic pe `izo_*` / `executie_*` / `hr_*` (doar citiri, în ecran sau în funcții cu dreptul
modulului citit).

### 2.1 Catalogul (S4a, scris doar prin migrare; clienții citesc)

* **`ctc_pvla_faze`**: `profil_versiune_id`, `volum`, `cod` (tabelul §1.2), `denumire`, `formular_cerut` (`pv` / `pvla` / `pv_bm` / `pvla_bm`),
  `cod_formular`, `roluri_semnatari` (⊆ rolurile S0b), `roluri_sondaj` (azi doar `{proiectant}`), `granularitate` (`sector` / `portiune_lansata` /
  `grup_suduri` / `subtraversare` / `traversare` / `obiect`), `cantitati` (jsonb: lista câmpurilor cerute cu tipul și unitatea — ex. `L_m`,
  `N_suduri`, `L_tub_m`, `nr_curbe`, `latime_m`, `adancime_cm`, `volum_mc`, `grosime_pat_cm`, `pas_distantiere_m`), `bm_cerute` (text[]:
  `rugozitate`, `aderenta`, `izolatie_tub`, `anozi`, `contact_tub`), `obligativitate` (`cerut` / `conditionat` / `optional` / `de_confirmat`, ca
  la profil) + `conditie` enumerată, `istoric_doar` (fază care se importă, dar nu se mai emite — ex. `MONTAJ_FIR` dacă owner-ul o retrage).
* **`ctc_pvla_lanturi`**: (lanț, cod fază, `ordine`, `succesor_real`, obligativitate pe lanț). Lanțurile: `fir_curent`, `subtr_lest`, `subtr_tub`,
  `traversare_utilitate`, `alte`. Lanțul unei subtraversări vine din S6 (`tip`: `lest` → L, `tub_protectie` → T; `fir_curent` → F; `necunoscut` →
  lanțul „necunoscut”, deci cerințele ei sunt „necunoscut”).
* O schimbare a catalogului = migrare (ca profilul S0a). Lista e o singură definiție (`fn_ctc_pvla_optiuni()`), citită de CHECK-uri, RPC-uri și ecran (L19).

### 2.2 Textele fixe, versionate (S4a; D12)

* **`ctc_pvla_texte`**: (carte, cod fază, lanț) → `versiune`, `titlu`, `concluzie`, `se_poate_trece_la` (pot fi goale doar dacă CTC o cere explicit),
  câmpurile `{…}` folosite (verificate față de `cantitati` + câmpurile comune), `stare` (`propus` → `aprobat_ctc_rte` → `aprobat` / `respins` /
  `inlocuit`), cu cine și când la fiecare pas. D12: propune CTC, RTE confirmă, **ultimul cuvânt îl are MP-ul** (aprobarea finală = cont cu
  `fn_sud_drept(proiect, 'scriere')`, adică owner / MP). Un text nou aprobat înlocuiește versiunea veche **doar pentru emiterile următoare**.
* Pe carte (nu pe profil): obiectivul, proiectul și formulările diferă între proiecte. Migrarea S4a aduce o **propunere** de texte pentru Lot 1
  (cea mai deasă variantă din istoric pe fiecare (tip, lanț), cu greșelile de șablon reparate), în starea `propus`.
* Emiterea (tipărirea) cere textul `aprobat`; ciorna poate folosi un text `propus` (marcat în previzualizare).

### 2.3 Regulile S4 pe carte (S4a) — aici stau deciziile owner-ului

**`ctc_pvla_reguli`**: versionat ca configurația S0a (o versiune activă, schimbarea = versiune nouă cu motiv, identic = 23505), separat de
`ctc_carte_configuratii` ca să nu atingă S0a. Valori enumerate, fiecare cu `necunoscut` explicit (necunoscut ≠ „nu se aplică”):

| Setare | Valori | Decizia |
|---|---|---|
| `montaj_echivalat_lansare` | `da_pana_la` + data / `nu` / `necunoscut` | 2 |
| `pat_cerut` | `fir_si_subtraversari` / `doar_subtraversari_l` / `nu` / `necunoscut` | 3 |
| `restante_ciorne` | `erp` / `ctc` / `necunoscut` (cine întocmește ciornele restanțelor; doar afișare și flux, nu blochează) | 3, 4 |
| `acoperire_fara_sector` | `necunoscut_pana_la_sector` / `accepta_tronsonul` | §4.6 |
| `toleranta_lungime_pct` | număr ≥ 0 sau `necunoscut` (§5.3: nu se inventează în cod) | §5.3 |
| `anunt_10_zile` | `verificat` / `neverificat` / `necunoscut` | 5b |
| `participare_proiectant_implicita` | `necunoscut` (mereu; câmpul se completează pe PV) | 1.1 |

Plus legăturile cu PCCVI pe carte (**`ctc_pvla_pccvi`**: cod fază → rândul `ctc_pccvi_randuri` al cărții), propuse din §1.2 pentru Lot 1 și
confirmate de CTC (numerele de ordine diferă de la un program la altul, deci legătura nu poate sta în catalogul profilului).

### 2.4 PV-ul (S4b)

**`ctc_pvla`** — un rând pe **versiune** de document; ciorna există înaintea documentului din registru:

| Câmp | Regula |
|---|---|
| `id`, `carte_id`, `proiect_id` (scris de gardă din carte) | — |
| `document_id` | `ctc_registru_documente.id` (poziția `p2_pvla` / `c_pvla`), NULL doar cât PV-ul e ciornă; 1:1 cu versiunea din registru |
| `unitate_id` | unitatea cărții (tronson / subtraversare / obiect), activă la emitere |
| `lant`, `faza_cod` | din catalog; lanțul trebuie să conțină faza |
| `subtraversare_id` + `subtraversare_fotografie` (jsonb) | S6 prin `id`; la tipărire se fixează fotografia (cod, denumire, km, lungimi, tip, planșă, **versiune și stare**) — regula S6 §2.6 |
| `pachet_id` | pachetul zilei (§2.6), opțional |
| `data_inceput`, `data_sfarsit` | interval de zile (30 % din istoric); `data_sfarsit` ≥ `data_inceput`; nu în viitor (Europe/Bucharest) |
| `localizare` | `interval` (unul sau mai multe segmente `[{de_la_m, pana_la_m}]`, ordonate, fără suprapuneri) / `punct` (`km_m`) / `obiect` (fără km) / `fara_sector` (doar la import: PV-ul scrie capetele tronsonului) |
| `cantitati` (jsonb) | validate față de `ctc_pvla_faze.cantitati` (chei exacte, tipuri, cel mult 2 zecimale — refuz, nu rotunjire); necunoscut = cheie absentă, nu 0 |
| `teava` (jsonb) | `{dn, de_mm, grosimi_mm[], marca}`; pentru tub separat `{dn_tub}` |
| `planse` | text[] (1–5), din regula `plansa_pvla` + S6 |
| `dispozitie_santier` | `{nr, data}` sau NULL |
| `text_id` | versiunea de text folosită (aprobată la tipărire) |
| `titlu`, `concluzie`, `se_poate_trece_la` | textul **redat** (cu valori), înghețat la tipărire — ce s-a tipărit rămâne citibil chiar dacă textul catalogului se schimbă |
| `proiectant_participare` | `a_participat` / `absent_sondaj` / `nu_se_aplica` (faza fără P) / `necunoscut`; la tipărire nu poate fi `necunoscut` pe faze cu P |
| `anunt` | `{data, document_id sau fisier}` sau NULL (decizia 5b; lipsa = „necunoscut” la verificarea anunțului, nu blochează) |
| `origine` | `emis` / `restanta` (întocmit ulterior pentru o fază trecută; decizia 4) / `import_istoric` |
| `provenienta` (doar import) | fișier + sha256, nr. crt., paragrafele sursă, textele originale întregi (titlu, km, concluzie, „se poate trece la”), marcajele importului (§6) |
| `observatii`, `versiune` (CAS), `creat_de` / `actualizat_de` | — |

* **Imuabil după tipărire**: tot rândul (inclusiv sudurile și textele redate). Corectura = **versiune nouă cu motiv** (D13): RPC-ul S4 cheamă
  `fn_ctc_registru_versiune_noua` (același număr, versiunea veche `anulat` cu „Înlocuit de versiunea N: …”) și creează rândul S4 al versiunii noi,
  copiat și modificat. PV nou doar pentru altă fază sau alt sector (D13).
* **Ciorna** (fără document): se editează liber (CAS pe `versiune`), se poate abandona (stare `abandonata`, cu motiv; nu se șterge).
* **Proiectantul pe faze „sondaj”**: participarea se decide **înainte de tipărire**; tipărirea emite documentul S0b cu `p_roluri_extra = {proiectant}`
  doar la `a_participat` (deci fără schimbări în S0b). Dacă se află ulterior că a participat → versiune nouă (D13) — vezi §2.9 (c).
* **Starea afișată** = starea registrului (`ciorna` S4 / `tiparit` / `semnat` / `in_carte` / `anulat`) + „verificat de CTC” (§2.7).

### 2.5 Sudurile și anexele

* **`ctc_pvla_suduri`**: (pvla, `sudura_id` = `izo_suduri.id` fără FK — porțile Izometrie, ca la S9a —, `remediere` 0 / 1 / 2 …) = execuția (D1);
  propusă din S1 după km-ul țevii (pachetul de lansare) și confirmată de CTC; identificatorul tipărit = forma canonică („T5S12R”). La import:
  `n_declarat` + textul intervalului („S109 ÷ S146 – 37 buc”), fără listă (§6).
  Unicitatea „o execuție într-un singur PV curent pe fază” (§5.4) e **validare**, nu constrângere: istoricul are deja dubluri reale, care trebuie
  arătate, nu refuzate.
* **`ctc_pvla_anexe`**: legătura n:m PV ↔ buletin de măsurare / document (`ctc_documente_carte` cu sursa `upload` sau `registru`), cu `tip_bm`
  din `bm_cerute`. Un BM de rugozitate (10 suduri) sau de aderență (50 de suduri) poate acoperi mai multe PV-uri.

### 2.6 Pachetul zilei

**`ctc_pvla_pachete`**: (carte, unitate, data, sector sau subtraversare, `stare` `deschis` / `tiparit` / `abandonat`). Din 09.2026 actele se scriu
„pe zi și sector” (3–5 PV pe fir, 5–10 la o subtraversare), cu **numere consecutive în ordinea fazelor**. RPC-ul `fn_ctc_pvla_pachet_tipareste`
tipărește toate ciornele pachetului într-o singură tranzacție, în ordinea `ctc_pvla_lanturi.ordine`, ținând lock-ul seriei între alocări → numerele
ies consecutive (nicio altă emitere nu se poate intercala). Pentru fiecare PV, RPC-ul cheamă `fn_ctc_registru_emite(…, p_tipareste => true)` cu o
cheie de intenție **derivată determinist** din cheia pachetului și id-ul PV-ului (reîncercarea pachetului cu aceeași cheie dă aceleași documente și
aceleași numere, L04); amprenta pachetului cuprinde lista PV-urilor și amprentele lor verificate (§2.7). Un PV se poate tipări și singur.

### 2.7 „Verificat de CTC”

Între ciornă și tipărire: **`fn_ctc_pvla_verifica`** (rolul CTC: editor / admin `ctc` și responsabil CTC activ, S2b) rulează validările de emitere
(§3.4) și fixează amprenta conținutului (md5 pe serializarea jsonb, ca la S0a). Tipărirea cere amprenta curentă = cea verificată (orice editare
după verificare o anulează). Așa „ciornă → verificat de CTC → tipărit → semnat (scan + bife) → în carte” e un singur flux, fără o stare nouă în S0b.

### 2.8 Semnatarii externi

**`ctc_carte_semnatari_externi`**: (carte, rol ∈ {`diriginte`, `proiectant`, `isc`}, nume, `de_la` / `pana_la`, istoric cu motiv). Sursa numelor
din subsol pentru rolurile fără decizie HR (S9a, decizia 7). Numele stau în BD, nu în repo. Bifa S0b se pune în continuare cu `extern_nume`;
verificarea §5.12 compară bifa cu titularul extern la data PV-ului.

### 2.9 Ce cere S4 din registrul S0b (extinderi mici, în PR-BD S4b; fiecare legată de o decizie)

Registrul S0b e aplicat; trei lucruri nu încap în el azi (verificat pe `20270123a`):

* **(a) PV istoric fără număr** — `ctc_registru_documente_forma_ck` cere, la `import_istoric`, serie istorică + număr tipărit. 587 din 716 PV nu au
  număr. Extindere: `import_istoric` cu `serie_id`, `numar_tiparit`, `numar_canonic` toate NULL (identitate doar internă, spec §4 S4); funcția
  de import primește atunci cartea și ia volumul din poziție (azi le ia din seria istorică), iar coliziunea istorică le ignoră. **Necesară
  oricare ar fi deciziile.**
* **(b) Seria nouă care continuă seria istorică „A”** (doar la decizia 1A) — garda seriei pornește `ultimul_numar` de la 0 și îl crește doar cu 1,
  iar numărul tipărit e întreg, fără sufix. Extindere: `fn_ctc_registru_serie_pornire(cheie, carte, volum, ultimul_numar, sufix)`, permisă o singură
  dată, înaintea primei alocări, cu `ultimul_numar` ≥ cel mai mare număr canonic confirmat din seria istorică legată; `sufix_tiparit` pe serie;
  coliziunea (`v_ctc_registru.coliziune_istorica`) compară și numerele emise noi cu seria istorică continuată. La 1B nu trebuie nimic.
* **(c) Rolurile la versiunea nouă** — `fn_ctc_registru_versiune_noua` copiază `roluri_cerute`; pentru „proiectantul a participat, dar nu s-a
  consemnat” trebuie un parametru opțional `p_roluri_extra` (doar adăugare de roluri ale poziției / din `roluri_sondaj`). Mică; se poate amâna
  (alternativa: anulare + PV nou cu motiv, contrară D13).

Fiecare extindere = funcții S0b înlocuite → amprentele S0b din `$pre$`, revenirea care pune corpurile vechi verbatim, proba PGlite pe tot lanțul
S0a → S0b → S9a → S6 → S4 (L14 / L15).

---

## 3. Generarea documentului

### 3.1 Calea: DOCX pe formularul real (recomandat), PDF = scanul semnat

* **DOCX**, cu același mecanism ca ciornele de montaj de acum: șablonul = formularul real (antet, subsol cu rolurile, blocul de remediere, stilurile),
  corpul unui PV (șapte paragrafe) repetat pe pagini cu salt de pagină, câmpurile completate. În ERP: `completeazaDocx()` din `src/redari/docx.js`
  (JSZip, deja folosit) + un ajutor nou, mic, în `src/ctc/` care multiplică corpul pe PV-urile pachetului (fără librării noi).
* **De ce nu PDF generat**: niciun PDF generat în browser nu păstrează fidel formularul Word, iar PDF-ul din carte trebuie oricum să fie **scanul
  semnat** (D14: semnăturile și ștampilele sunt pe hârtie). Proba „DOCX → PDF” cerută de S0 (decizia 6) se mută la S10 (PDF-ul unic al cărții =
  scanurile, concatenate în Edge). Previzualizarea în ecran = HTML cu aceleași valori, nu PDF.
* **Șablonul**: încărcat de CTC în `ctc-documente` (`sabloane/pvla/<carte>/<versiune>.docx`), cu sha256, aprobat ca textele (D12); conține câmpuri
  `{{…}}`, nu nume. Două variante: 4 roluri și 5 roluri (cu „Proiectant”); pachetele cu PV-uri din ambele variante ies în două fișiere.
* **Numele din subsol** sunt pe fiecare pagină (subsolul secțiunii) → un fișier are aceiași semnatari pe toate paginile; dacă titularii diferă între
  PV-urile unui pachet (schimbare de decizie chiar în ziua aceea), generatorul împarte fișierul.

### 3.2 Ce nu apare în documentul generat

* Nicio mențiune despre unelte, despre ERP ca autor sau despre cine l-a pregătit: autorul / „ultima modificare” din proprietățile fișierului =
  numele firmei; titlul = „PV <fază> <tronson> <data>”; fără comentarii, fără câmpuri ascunse; proprietățile personalizate ale șablonului se șterg.
* Ciorna (necesară doar la restanțe și la previzualizare) are pe galben valorile deduse sau lipsă și un rând de avertizare la început
  („CIORNĂ – de verificat de CTC; se șterge la tipărire”). **Documentul tipărit nu are galben și nici câmpuri necompletate**: completarea strictă
  (`strict: true`) refuză orice câmp rămas.
* Numărul apare în locul punctelor din formular („Nr. 721A” sau „Nr. 1”, după decizia 1); ciorna păstrează punctele.

### 3.3 Exemplu sintetic (valori inventate)

```
Nr. 1042A   Data 14.05.2027
Faza din lucrare supusă verificării : lansare țeavă Dn600 (610 x 7.10 mm, L360NE) protejată anticoroziv, L= 812m – TRONSON 7
Elemente de identificare : între km31+180 – km31+992
Verificările s-au făcut pe baza prevederilor proiectului nr. <proiect> și a planșelor nr. : <schema de montaj T7>
Concluzii : Lansarea conductei s-a realizat prin așezarea acesteia în șanțul săpat anterior, utilizându-se macarale mobile tip lansator.
Se poate trece la : astuparea șanțului.
```

### 3.4 Validările la emitere (blochează tipărirea doar ce e cert greșit; restul se arată)

Refuz la tipărire: text neaprobat; câmp obligatoriu al fazei lipsă; sectorul în afara unității; subtraversarea anulată sau a altei cărți; faza nu e
în lanțul unității; rol cerut fără titular sigur la dată; proiectantul `necunoscut` pe faze cu P; data în viitor. **Doar avertisment** (merge
tipărit, apare în raport): L față de intervalul de km peste toleranță (§5.3), sudură deja într-un alt PV curent al aceleiași faze (§5.4), curățare /
izolare înaintea ultimei examinări NDT a unei suduri (§5.6), ordinea fazelor (§5.2, pe succesorul real), anunțul de 10 zile lipsă, BM cerut neatașat.
Tipărirea nu „repară” nimic și nu dă „trecut” validărilor cărții (regula comună).

---

## 4. Deciziile owner-ului

Fiecare e **parametru**: modelul de mai sus merge cu oricare variantă. Recomandarea e în dreapta; „Dacă alegi altfel” spune ce se schimbă.

### 4.1 Seria numerelor PV-urilor noi

* **A) continuă seria „A”** după ultimul număr folosit pe hârtie (720A e ultimul din „la SL”, din 29.10.2026; CTC dă numărul de la data trecerii,
  pentru că pe hârtie s-au mai dat numere după aceea). PV-urile emise din ERP ies „721A”, „722A”… (sau de la numărul dat de CTC).
* **B) serie nouă de la 1**; „A” rămâne serie istorică închisă.
* **Recomand A.** Seria „A” e deja, de fapt, seria comună cerută de S0-1: o folosesc și PVLA-urile, și PV-urile de probă (524A–527A); o carte cu o
  singură serie continuă e mai ușor de citit la recepție. La B, cartea ar avea două numere „1”… și FD-urile au și ele numere simple (registrul
  constructorului), deci confuzia e reală.
* **Condiții la A**: din ziua trecerii, numerele PVLA / PV de probă se dau DOAR din ERP (altfel două foi cu același număr); CTC confirmă ultimul
  număr pe hârtie și semnificația literei (pe redările T1–T3 apar și „B”, „C”).
* **Ce se schimbă în model**: A cere extinderea (b) din §2.9 (pornirea seriei + sufixul tipărit); B nu cere nimic (politica S0-1 așa cum e).

### 4.2 Istoricul: „montarea pe culoar” (până în ian. 2026) ține loc de „lansare” (din feb. 2026)?

* **A) da**: la istoric, un PV de montaj pe culoar acoperă cerința „lansare” (4.15) pe sectorul lui, marcat vizibil „echivalat”, nu „trecut” curat;
  pentru PV-urile noi se cer lansare (și, unde CTC o cere, montaj) pe fiecare porțiune lansată.
* **B) nu**: lipsa lansării se raportează separat pe fiecare sector montat până în ianuarie 2026.
* **Recomand A**, limitat la datele ≤ 31.01.2026 și pe sectoarele confirmate de CTC. Motive: cele două PV-uri nu apar niciodată în aceeași perioadă (e
  aceeași hârtie, redenumită); în ianuarie 2026 PV-ul de montaj e urmat direct de astupare; PV-urile sunt semnate de diriginte. B ar cere PV-uri de
  lansare datate în 2025, întocmite acum.
* **Ce se schimbă**: setarea `montaj_echivalat_lansare` (data limită ca valoare). La B, sectoarele apar „lipsă lansare” și intră în lista de la 4.4.
  Atenție: chiar la A, programul cere lansarea, nu montajul; echivalarea e o decizie a noastră, de spus dirigintelui dacă întreabă.

### 4.3 Patul: lipsă pe tot firul? Cine întocmește ciornele lipsă?

* Situația: 8 PV de pat în tot istoricul (T1–T3, ultimul din 21.01.2026); lipsește la 8 din 15 subtraversări în șanț deschis și pe aproape tot firul.
* **A) se raportează lipsă pe fir și la subtraversări** (setarea `fir_si_subtraversari`); **B) se cere doar la subtraversările în șanț deschis**.
* **Recomand A**, cu o precizare importantă: un PV de pat se întocmește **doar unde patul s-a executat** (jurnalul de șantier sau CTC o confirmă). Acolo
  unde nu s-a executat, lipsa e o problemă tehnică (de discutat cu dirigintele / proiectantul), nu una de hârtie, și nu se rezolvă cu un PV.
* **Ciornele**: le pregătim noi (ca ciornele de montaj de acum), doar pe lista confirmată de CTC; CTC verifică și semnează. Textul „Se poate trece la”
  propus: „lansarea conductei” pe fir, „montarea conductei” la subtraversări (aprobat de CTC + RTE, D12).
* **Ce se schimbă**: B = setarea `doar_subtraversari_l` (firul nu mai cere pat); `restante_ciorne` = `ctc` dacă ciornele rămân la CTC.

### 4.4 PV-urile de lansare care lipsesc (T1 / T2, T11 decembrie 2025, T10 585 m)

* **A) le pregătim noi ca ciorne** (acum ca DOCX, ca la montaj; după S4c din ERP, cu originea `restanta`); **B) rămân la CTC**.
* **Recomand A** (D6 spune deja că porțiunile lansate fără PV primesc PV generat). Data PV-ului = data reală a lansării, din jurnal, confirmată de CTC;
  numărul se dă la tipărire, deci nu va urma data (se întâmplă și azi: 17 inversiuni în „la SL”). Fără date sigure (unde jurnalul tace) ciorna rămâne
  pe galben și nu se tipărește.
* **Legătura cu 4.2**: la 4.2-A, T1 / T2 și lansările din decembrie 2025 ale T11 pot fi acoperite de montajul pe culoar (dacă există pe sector);
  rămân de întocmit doar golurile reale (de ex. T10, 585 m). La 4.2-B, lista crește.
* **Ce se schimbă**: doar `restante_ciorne` și cine pornește fluxul; modelul e același.

### 4.5 Propunerile din raportul PCCVI

* **(a) Programul (PCCVI) pe coloane în ERP**: formularul cerut, semnatarii, „sondaj P”, FD, „ISC participă”, granularitatea, BM-urile.
  **Recomand da** (în S4a). Fără ele, raportul nu poate spune ce semnătură sau ce BM lipsește. Coloanele trebuie să intre în amprenta confirmării
  PCCVI (altfel „confirmat” n-ar acoperi ce folosește validarea), deci migrarea atinge funcția de amprentă a S0a — mică, dar pe un obiect aplicat.
  Dacă nu: legăturile §2.3 rămân doar text, iar raportul dă „necunoscut” la semnatari și BM.
* **(b) Lista săptămânală pentru anunțul de 10 zile**: ERP-ul generează documentul (fazele planificate pe sectoare, subtraversările planificate din S6,
  ciornele cu dată viitoare); omul îl trimite. **ERP-ul nu trimite nimic.** **Recomand da**, ca felie mică după S4c (S4e). Pe fiecare PV se poate
  consemna anunțul (dată + document); lipsa dă „necunoscut”, nu blocaj. Dacă nu: câmpul `anunt` rămâne, setarea `anunt_10_zile` = `neverificat`.
* **(c) Traversările de utilități în registrul S6**: categorie nouă (propunere `TU`), cu tipul utilității (gaz / alte fluide / apă / canal / cablu
  electric / telecomunicații) și distanțele măsurate față de proiect (4.20). **Recomand da**, ca PR-BD mic separat (după aplicarea S6). Dacă nu:
  faza `TRAVERSARE_UTILITATE` se leagă de unitate + punct de km, fără registru, și nu se poate verifica completitudinea pe traversare.

### 4.6 (Implicit, nu cere răspuns acum) PV-urile care scriu capetele tronsonului în loc de sector

425 din 716 PV (59 %). Implicit: **acoperirea sectorului rămâne „necunoscut”** până când CTC completează sectorul (din jurnal / pachet). Alternativa
(acceptă intervalul tronsonului) ar da „trecut” fără dovadă, contrar regulii comune. Setarea `acoperire_fara_sector`.

### 4.7 De confirmat de CTC (nu de owner; nu blochează feliile)

Semnificația literei („A”, „B”, „C”) și numerele lipsă din serie (660, 663–666, 682); varianta bună la 7 perechi de PV dublate cu cantități diferite;
fazele de lest din varianta compilată (lest de beton, lansare prin tragere) pentru emiterile noi și lanțul celor două drumuri de exploatare în șanț
deschis; obligativitatea fazelor 15–19; dacă la T4, T8, T9 (doar lansare pe fir) se cer și PV-uri de montaj pe porțiunile lansate (regula aplicată
la T5); lista de suduri pe PV-urile istorice de curățare / izolare (azi doar N).

---

## 5. Feliile de cod (ordine, ce aduc, mărime, paralelism)

| # | Felie | Ce aduce utilizatorului | Conținut | Mărime |
|---|---|---|---|---|
| 1 | **S4a PR-BD** | — (fundația) | `ctc_pvla_faze`, `ctc_pvla_lanturi`, `ctc_pvla_texte`, `ctc_pvla_reguli`, `ctc_pvla_pccvi`, `fn_ctc_pvla_optiuni`; seed catalog Transgaz (§1.2) + texte propuse Lot 1; (dacă 4.5a) coloanele PCCVI + amprenta | M (ca S6) |
| 2 | **S4a PR-ecran** | CTC vede catalogul, aprobă textele (CTC → RTE → MP), setează regulile cărții (deciziile 2–4) | fila „📑 Catalog PVLA” | M |
| 3 | **S4b PR-BD** | — | `ctc_pvla`, `ctc_pvla_suduri`, `ctc_pvla_anexe`, `ctc_pvla_pachete`, `ctc_carte_semnatari_externi`, intențiile, istoricul; RPC-uri ciornă / verifică / tipărește (singur și pachet) / versiune nouă / anexă / import; extinderile S0b (a) + (b dacă 1A) + (c) | **L** (ca S0b; atinge funcții aplicate) |
| 4 | **S4c PR-ecran** | **șeful de șantier și CTC emit PV-urile din ERP în ziua fazei (D4)**: pachetul zilei, sectorul propus din pachetul de lansare, sudurile propuse din S1, DOCX ciornă / tipărit, scan, bife | fila „📝 PVLA” + generatorul DOCX | L |
| 5 | **S4d import istoric** | cele 702 PV istorice în ERP, cu scanurile semnate legate și lista de lucru pentru CTC (dubluri, variante, km în afara tronsonului, fără sector) | parser local (Python, ca S1 / S2) → JSON pe tronson → ecran „Import PVLA din dosar” (previzualizare → confirmare CTC) → RPC-ul de import din S4b | L |
| 6 | **S4e** | raportul de acoperire pe unitate × lanț × fază (trecut / neconcordanță / necunoscut, cu motiv) și lista săptămânală a verificărilor (4.5b) | funcții de citire (PR-BD mic) + ecran | M |
| 7 | **S6-TU** (dacă 4.5c) | traversările de utilități în registru | PR-BD mic + ecran mic | S |

* **În paralel, de acum**: parserul „la SL” (fără BD: JSON + raport de numărători, verificat pe 716 / 702 / 695); șablonul DOCX cu câmpuri, pregătit
  din formularul real cu CTC; textele propuse (din §1.2 + catalogul intern) pentru aprobarea CTC + RTE + MP. **După S4a BD**: S4a ecran ∥ S4b BD.
  **După S4b**: S4c ∥ S4d. S6-TU oricând după aplicarea S6. S4e la final.
* **Între timp** (până la S4c), PV-urile restante urgente se fac ca acum (ciorne DOCX de mână, verificate de CTC) și intră apoi prin import cu originea
  `restanta`, cu documentul semnat atașat.

**Riscuri**

1. **Extinderile S0b** (§2.9) ating funcții aplicate pe producție: amprente, revenire verbatim, probe pe tot lanțul. E cea mai grea parte a S4b.
2. **Textele (D12)** trec prin trei roluri; fără aprobare nu se tipărește nimic. Se pot aproba în paralel cu codul.
3. **Sectorul și sudurile depind de pachetele de lansare din ERP**: unde pachetul lipsește (T5, T6, T9, T11), sectorul și lista sudurilor se introduc
   de mână, iar validările pe suduri rămân „necunoscut” (§5.4, §5.13).
4. **Raportul de acoperire pe istoric va fi mult „necunoscut”** (59 % fără sector, PV-uri fără listă de suduri): e corect, dar cere muncă de completare
   la CTC; trebuie spus dinainte.
5. **Seria „A”** (dacă 4.1-A): coliziuni cu numere date pe hârtie după 29.10.2026, dacă trecerea nu e fermă.
6. **Restanțele** (4.3, 4.4): un PV întocmit acum pentru o lucrare de anul trecut atestă o verificare din trecut; se face doar cu sursa din jurnal și cu
   semnătura CTC, iar data semnării e cea reală (≥ data PV-ului).
7. **Semnatarii externi** (diriginte, proiectant) nu au sursă în HR: fără `ctc_carte_semnatari_externi` completat, tipărirea refuză.

---

## 6. Importul istoricului (S4d) — ca raportul de lipsuri să fie corect din prima zi

### 6.1 Ce se importă și de unde

1. **„Procese verbale la SL”** (11 fișiere DOCX, S0-5) = sursa PV-urilor. Parserul citește **originalele** (tabelul de lucru are concluzia tăiată la 200
   de caractere pe 276 de rânduri și goală pe 26), determinist, fără AI. Numitor: numărul de PV pe fișier (nr. crt.); orice paragraf nerecunoscut =
   „incert”, nu dispare (L12).
2. **Scanurile semnate** din dosarul CTC (95 de fișiere PVLA + 17 compilații lunare): compilațiile se taie pe pagini (un PV = o pagină / un grup de
   pagini), fiecare PV devine un PDF propriu (`registru/<carte>/<document>/…`, cerința S0b). Potrivirea scan ↔ PV: după numărul tipărit, altfel după
   (tronson, dată, fază, km), **propusă și confirmată de CTC**. Scanurile fără strat de text se citesc cu doi cititori independenți; cifrele în
   dezacord merg la om.
3. **Varianta compilată „PVLA – tronson n”**: se atașează ca document istoric pe unitate (fișierul întreg), **fără PV-uri în registru** și fără
   validări (S0-5).
4. **Ciornele restante deja întocmite de mână** (montaj T5, T7, T10, T11 etc.): cele care au primit număr pe hârtie și semnături intră ca
   import istoric pe seria lor (cu scanul); cele încă netipărite intră ca ciorne S4 cu originea `restanta` și se tipăresc din ERP (număr din
   seria emiterilor noi, decizia 1). Registrul S0b nu are o origine „restanță”: în registru ele sunt `emis`, iar `restanta` stă pe rândul S4.

### 6.2 Cum intră în model

* Fiecare PV distinct = un document `import_istoric` în registru (cu extinderea §2.9 a pentru cele fără număr) + rândul lui `ctc_pvla` cu
  `origine = 'import_istoric'`, provenienta completă și textele originale întregi. Câmpurile se completează **așa cum sunt scrise**: km-ul greșit,
  data suspectă, grosimea copiată greșit rămân, cu marcaj; nimic nu se corectează automat.
* **Numerele**: seria istorică „A” (pe proiect × volumul Conductă) e creată de CTC, cu semnificația confirmată (S0b, `fn_ctc_registru_serie_istorica`);
  numărul tipărit se păstrează integral („Nr……635A…..” → tipărit „635A”, canonic „635A”). Coliziunile reale (54A, 55A, 673A, 674A pe PV diferite;
  65A pe o dublură) se arată, nu se repară (§5.10). PV-urile de probă cu „…A” intră în aceeași serie istorică la S7 → coliziunile între tipuri devin vizibile.
* **Dublurile**: cele 14 PV identice de două ori în același fișier → **un singur document**, cu ambele rânduri sursă în proveniență; cele 7 perechi cu
  cantități diferite → **două documente** marcate „variantă nerezolvată”, ambele „necunoscut” în validări până când CTC păstrează una și o anulează
  pe cealaltă cu motiv. Rezultat: 702 documente (695 după alegerea variantelor).
* **Lanțul și subtraversarea**: deduse din titlu sau din poziția în fișier (80 de PV de subtraversare nu o numesc) → marcate „dedus”, confirmate de CTC.
  Cele 26 de subtraversări trebuie să fie în S6 **înainte** de import (cu codurile lipsă din proiect: TA4, TD14–TD17…), altfel PV-urile lor rămân
  „subtraversare negăsită”.
* **Km**: `interval` / `punct` când PV-ul are sector; `fara_sector` la cele 425 care scriu capetele tronsonului; marcaj „în afara tronsonului” la 10;
  km-ul căii ferate din titlu nu se ia drept km al conductei.
* **Sudurile**: doar `n_declarat` + textul intervalului (10 perechi au interval; 3 nu ies la numărătoare → marcaj). Lista se completează doar dacă CTC o
  cere (§4.7); până atunci §5.4 și §5.13 dau „necunoscut” pe sudură, iar totalurile pe tronson se arată doar informativ față de S1.
* **Semnăturile istorice**: bifele se pun din scan (CTC le consemnează, cu `extern_nume` pentru diriginte); fără scan, PV-ul rămâne `tiparit` (text
  cunoscut, semnătura nedovedită).

### 6.3 Raportul de lipsuri din prima zi

Ca să nu mintă în niciun sens:

* **Nimic nu e „trecut” fără dovadă**: PV fără sector, fără scan semnat, cu variantă nerezolvată sau cu subtraversare dedusă neconfirmată = „necunoscut”.
* **Nimic nu e „lipsă” până confirmă CTC**: o fază cerută fără PV găsit e „necunoscut — PV negăsit”; parserul propune lista absențelor probabile
  (pat pe fir, lansare T1 / T2, curățare / izolare la TD5, redări pe 5 tronsoane, fazele 15–19), iar CTC o confirmă în bloc (**`ctc_pvla_lipsuri`**:
  unitate, lanț, fază, sector / subtraversare, motiv, confirmat de) → abia atunci „neconcordanță — piesă lipsă”.
* Regulile owner-ului (§4) se aplică la calcul, nu la import: schimbarea unei decizii recalculează raportul fără reimport.
* **Ordinea de pornire**: unitățile T1–T11 în S0a → subtraversările în S6 → regulile S4 (deciziile) → importul → confirmarea CTC a listelor de lucru →
  raportul (S4e).

---

## 7. Cum respectă documentul lecțiile din review-uri (`docs/paw/LECTII_REVIEW.md`)

Document fără cod: regulile se aplică la felii, aici e doar contractul. L01 / L06: ordinea lock-urilor în §2 (cheie → carte → configurație → reguli →
unitate → pachet → PV-uri `ORDER BY id` → registrul în ordinea lui); tipărirea pachetului ține lock-ul seriei. L02: tipărirea pachetului și versiunea
nouă = un singur RPC fiecare. L03: tipărirea cere amprenta verificată curentă (§2.7). L04 / L05: cheie UUID pe orice scriere, CT409, eroarea de rețea =
necunoscut. L07 / L08: scrieri doar prin RPC DEFINER, proveniența din `auth.uid()`. L09: dreptul pe proiectul fiecărei ținte (unitate, subtraversare,
document, sudură, scan). L11 / L12: parserul de import cu numitor (nr. crt.), dovadă pe rând, „incert” vizibil. L14 / L15: extinderile S0b cu revenire
verbatim și amprente. L16: o versiune vie pe document (S0b); unicitatea sudurii pe fază e validare (istoricul are dubluri). L17: date în
Europe/Bucharest, zecimale refuzate, nu rotunjite. L18: necunoscut ≠ 0 ≠ „nu se aplică” în toate setările. L19: o singură definiție a listelor
(`fn_ctc_pvla_optiuni`). L20: stările derivate din tranzițiile S0b. L23: citirile ecranului (sute de PV, mii de suduri) pe keyset. L21 / L22 / L10 /
L13 (regex ancorate în parser) / L24 / L25: la feliile de cod.
