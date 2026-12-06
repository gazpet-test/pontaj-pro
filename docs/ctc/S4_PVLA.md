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
5. Deciziile owner-ului (§4) sunt **parametri** ai cărții (tabelul `ctc_pvla_reguli`, versionat) sau ai unei serii, ori capabilități cu schemă
   proprie, cu varianta fără ele descrisă; niciuna nu schimbă arhitectura. Registrul S0b cere oricum trei extinderi mici (istoricul fără număr,
   rolurile condiționate, ruta obligatorie prin S4 pentru PVLA), iar decizia 1A încă una (§2.9).
6. Ce se află ulterior despre un act (sectorul real, lista sudurilor, echivalarea, varianta aleasă) e **interpretare versionată cu dovadă**, nu
   modificarea actului; raportul numără **instanțele așteptate** (§2.11), nu PV-urile găsite.
7. Feliile (§5): **S4a** catalog + reguli (PR-BD + ecran) → **S4b** registrul PVLA (PR-BD) → **S4c** emitere + DOCX (ecran) ∥ **S4d** import istoric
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
ordinea lock-urilor scrisă în fiecare RPC (L06; ordinea completă, cu apelurile S0b incluse, în §2.6). Nimic pe `izo_*` / `executie_*` / `hr_*` (doar citiri, în ecran sau în funcții cu dreptul
modulului citit).

### 2.1 Catalogul (S4a, scris doar prin migrare; clienții citesc)

* **`ctc_pvla_faze`**: `profil_versiune_id`, `volum`, `cod` (tabelul §1.2), `denumire`, `formular_cerut` (`pv` / `pvla` / `pv_bm` / `pvla_bm`),
  `cod_formular`, `roluri_semnatari` (⊆ rolurile S0b), `roluri_sondaj` (azi doar `{proiectant}`), `granularitate` (`sector` / `portiune_lansata` /
  `grup_suduri` / `subtraversare` / `traversare` / `obiect`), `cantitati` (jsonb: lista câmpurilor cerute cu tipul și unitatea — ex. `L_m`,
  `N_suduri`, `L_tub_m`, `nr_curbe`, `latime_m`, `adancime_cm`, `volum_mc`, `grosime_pat_cm`, `pas_distantiere_m`), `bm_cerute` (text[]:
  `rugozitate`, `aderenta`, `izolatie_tub`, `anozi`, `contact_tub`), `obligativitate` (`cerut` / `conditionat` / `optional` / `de_confirmat`, ca
  la profil) + `conditie` enumerată, `istoric_doar` (fază care se importă, dar nu se mai emite — ex. `MONTAJ_FIR` dacă owner-ul o retrage).
* **`ctc_pvla_lanturi`**: (lanț, cod fază, `ordine`, `succesor_real`, obligativitate pe lanț). Lanțurile: `fir_curent`, `subtr_lest`, `subtr_tub`,
  `traversare_utilitate`, `alte`. Lanțul unei subtraversări se derivă din **tip + metodă** S6 (o singură funcție, L19):
  `lest` + `sapatura_deschisa` → L; `tub_protectie` + `sapatura_deschisa` → T; `fir_curent` + `sapatura_deschisa` → F pe intervalul ei; orice
  combinație cu `foraj_orizontal` (lanțul prin foraj nu e încă modelat) sau cu `necunoscut` → **nicio cerință aplicată automat**, rezultat
  „necunoscut” cu motivul „lanț nemodelat / tip sau metodă necunoscute”. Lanțul F nu se aplică niciodată implicit.
* **Obiectul verificat** (`conducta` / `tub_protectie`) face parte din identitatea fazei pe lanțul T (curățarea și izolarea sudurilor tubului ≠
  ale conductei): catalogul spune pe fiecare (lanț, fază) obiectele permise, iar PV-ul, sudurile și acoperirea se cheie pe (fază, obiect).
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
| `montaj_echivalat_lansare` | `permis_pana_la` + data / `interzis` / `necunoscut` — **doar permisiunea**; fiecare echivalare e o confirmare individuală cu dovadă (§2.5, `ctc_pvla_interpretari`) | 2 |
| `pat_cerut` | `F_si_L` (fir curent + subtraversări cu lest; lanțul T nu are pat) / `doar_L` / `nu` / `necunoscut` | 3 |
| `restante_ciorne` | `erp` / `ctc` / `necunoscut` (cine întocmește ciornele restanțelor; doar afișare și flux, nu blochează) | 3, 4 |
| `toleranta_lungime_pct` | număr ≥ 0 sau `necunoscut` (§5.3: nu se inventează în cod) | §5.3 |
| `anunt_10_zile` | `verificat` / `neverificat` / `necunoscut` | 5b |

Nu există setare care să dea acoperire fără dovadă: PV-urile fără sector rămân „necunoscut” până la o interpretare confirmată cu sursă (§4.6).
**Capabilitățile care cer schemă** (decizia 5: coloanele PCCVI, registrul traversărilor de utilități) nu sunt setări: se activează prin migrarea
lor; varianta fără ele e descrisă la decizie.

Plus legăturile cu PCCVI pe carte (**`ctc_pvla_pccvi`**: cod fază → rândul `ctc_pccvi_randuri` al cărții), propuse din §1.2 pentru Lot 1 și
confirmate de CTC (numerele de ordine diferă de la un program la altul, deci legătura nu poate sta în catalogul profilului).

### 2.4 PV-ul (S4b)

**`ctc_pvla`** — un rând pe **versiune** de document; ciorna există înaintea documentului din registru:

| Câmp | Regula |
|---|---|
| `id`, `carte_id`, `proiect_id` (scris de gardă din carte) | — |
| `document_id` | `ctc_registru_documente.id` (poziția `p2_pvla` / `c_pvla`), NULL doar cât PV-ul e ciornă; 1:1 cu versiunea din registru |
| `unitate_id` | unitatea cărții (tronson / subtraversare / obiect), activă la emitere |
| `lant`, `faza_cod`, `obiect` | din catalog; lanțul conține faza; obiectul (`conducta` / `tub_protectie`) e permis pe (lanț, fază) |
| `corecteaza_document_id` | doar la ciorna de corecție (§2.4.1): versiunea curentă pe care o va înlocui |
| `subtraversare_id` + `subtraversare_fotografie` (jsonb) | S6 prin `id`; la tipărire se fixează fotografia (cod, denumire, km, lungimi, tip, planșă, **versiune și stare**) — regula S6 §2.6 |
| `pachet_id` | pachetul zilei (§2.6), opțional |
| `data_planificata` | doar pe ciornă, poate fi în viitor (lista de 10 zile, decizia 5b); nu apare în document |
| `data_inceput`, `data_sfarsit` | data execuției / verificării, interval de zile (30 % din istoric); `data_sfarsit` ≥ `data_inceput`; nu în viitor (Europe/Bucharest); NULL permis pe ciornă, obligatorie la verificare și tipărire |
| `localizare` | `interval` (unul sau mai multe segmente `[{de_la_m, pana_la_m}]`, ordonate, fără suprapuneri) / `punct` (`km_m`) / `obiect` (fără km) / `ca_in_document` (doar la import: PV-ul scrie capetele tronsonului — se păstrează textul, sectorul real vine dintr-o interpretare, §2.5) |
| `cantitati` (jsonb) | validate față de `ctc_pvla_faze.cantitati` (chei exacte, tipuri, cel mult 2 zecimale — refuz, nu rotunjire); necunoscut = cheie absentă, nu 0 |
| `teava` (jsonb) | `{dn, de_mm, grosimi_mm[], marca}`; pentru tub separat `{dn_tub}` |
| `planse` | text[] (1–5), din regula `plansa_pvla` + S6 |
| `dispozitie_santier` | `{nr, data}` sau NULL |
| `text_id` | versiunea de text folosită (aprobată la tipărire) |
| `sablon_id`, `sablon_sha256` | versiunea șablonului DOCX folosită (§3.1), fixată la tipărire |
| `semnatari_fotografie` (jsonb) | la verificare: pe fiecare rol, data de referință, sursa (`ctc_responsabili` / decizia HR / semnatarul extern), id-ul ales, numele tipărit; regenerarea documentului folosește doar fotografia (§2.8) |
| `reguli_id` | versiunea `ctc_pvla_reguli` activă la verificare |
| (fișierul DOCX) | NU e pe rând: se materializează după emitere, în `ctc_pvla_artefacte` (§3.1) |
| `titlu`, `concluzie`, `se_poate_trece_la` | textul **redat** (cu valori), înghețat la tipărire — ce s-a tipărit rămâne citibil chiar dacă textul catalogului se schimbă |
| `proiectant_participare` | `a_participat` / `absent_sondaj` / `nu_se_aplica` (faza fără P) / `necunoscut`; la tipărire nu poate fi `necunoscut` pe faze cu P |
| `anunt` | `{data, document_id sau fisier}` sau NULL (decizia 5b; lipsa = „necunoscut” la verificarea anunțului, nu blochează) |
| `origine` | `emis` / `restanta` (întocmit ulterior pentru o fază trecută; decizia 4) / `import_istoric` |
| `import_rand_id` (doar import) | rândul din zona de import (§2.10) din care a fost promovat; textele originale întregi stau acolo |
| `observatii`, `versiune` (CAS), `creat_de` / `actualizat_de` | — |

* **Imuabil după tipărire / import**: tot rândul (inclusiv sudurile și textele redate) = **conținutul actului**. Ce se află ulterior despre un act
  (sectorul real, lista sudurilor, subtraversarea confirmată, echivalarea, BM-urile) NU îl modifică: stă în interpretări versionate (§2.5).
* **Ciorna** (fără document): se editează liber (CAS pe `versiune`), se poate abandona (stare `abandonata`, cu motiv; nu se șterge).
* **Proiectantul pe faze „sondaj”**: participarea se decide **înainte de tipărire**; tipărirea emite documentul S0b cu `p_roluri_extra = {proiectant}`
  doar la `a_participat`. Corectarea participării = versiune nouă (§2.4.1) cu rolurile recalculate (§2.9 c).
* **Starea afișată** = starea registrului (`ciorna` S4 / `tiparit` / `semnat` / `in_carte` / `anulat`) + „verificat de CTC” (§2.7).

* **Câmpuri obligatorii pe origine** (CHECK): la `emis` / `restanta` — `lant`, `faza_cod`, `obiect`, unitatea, datele și localizarea (la verificare);
  la `import_istoric` — doar `faza_cod` și `unitate_id` sunt obligatorii; `lant`, `obiect`, `subtraversare_id`, datele și localizarea pot fi NULL
  (ce nu e scris explicit în act sau nu s-a putut citi sigur). **Clasificarea efectivă** a unui act importat = conținutul explicit al actului, altfel
  interpretarea confirmată (§2.5); fără niciuna, cerințele care depind de ea dau „necunoscut” (nu se alege un lanț implicit).

#### 2.4.1 Corectura unui PV tipărit (D13), fără să ocolească verificarea

1. `fn_ctc_pvla_corectie_deschide(cheie, document)` creează o **ciornă de corecție** (`corecteaza_document_id` = versiunea curentă, conținutul copiat);
   documentul vechi **rămâne curent** (tipărit / semnat / în carte) cât timp corecția e ciornă. O singură ciornă de corecție vie pe document (index unic).
2. **Identitatea actului e înghețată în corecție** (D13: PV nou pentru altă fază sau alt sector): `unitate_id`, `faza_cod`, `lant`, `obiect`,
   `subtraversare_id` nu se pot schimba (gardă). Sectorul și datele se pot schimba doar ca **rectificare a unei transcrieri greșite**
   (`tip_corectie = rectificare_transcriere`, motiv + dovadă obligatorii), iar sectorul nou trebuie să se suprapună cu cel vechi (aceeași lucrare,
   capete scrise greșit); un sector disjunct = altă lucrare → refuz, se face PV nou. Restul conținutului (texte redate, cantități, planșe, suduri,
   participarea proiectantului) se corectează liber, cu motiv.
   **Corectura unui act importat cu identitate incompletă**: un câmp de identitate NULL în act (`lant`, `obiect`, `subtraversare_id`) poate fi doar
   **completat** (NULL → valoare), niciodată schimbat dintr-o valoare cunoscută; completarea se ia DOAR din interpretarea confirmată activă pe
   versiunea curentă, e afișată pe ciornă și **reconfirmată** de CTC (intră în amprentă). Fără interpretare confirmată, câmpul rămâne NULL și în
   versiunea nouă. Textele unui act importat rămân textele actului (corectate cu motiv), nu trec pe textul catalogului (`text_id` NULL permis doar
   la corectura unui import). Fotografia S6 se ia la verificare, din subtraversarea completată / existentă.
   **Interpretările reconfirmate pe ciornă** (lista `interpretari_reconfirmate`, în amprentă) se creează pe noul `document_id` **în aceeași
   tranzacție** cu tipărirea (pasul 4); celelalte rămân pe versiunea veche, ca istoric.
   **Profilul de validare al corecturii unui import** (`profil_validare = corectura_import`, scris pe ciornă, în amprentă, aplicat identic la
   verificare și la tipărire; ciornele emise au `profil_validare = emitere`, cu toate regulile din §3.4):

   | Regula de emitere | La corectura unui import |
   |---|---|
   | text aprobat din catalog | nu se aplică: textele sunt ale actului, corectate cu motiv (`text_id` NULL) |
   | date, sector, lanț, obiect, subtraversare obligatorii | pot rămâne NULL (necunoscute în act); se completează doar din interpretarea confirmată reconfirmată; niciodată prin presupunere |
   | faza compatibilă cu lanțul | verificată doar dacă lanțul e cunoscut; altfel validarea dependentă = „necunoscut” |
   | fotografia S6 | doar dacă subtraversarea e cunoscută; altfel NULL |
   | semnatarii aleși la `data_sfarsit` | dacă data e cunoscută: regula §2.8; dacă e NULL: fotografia ține **numele din actul original** (textele de import / scanul), cu `sursa = act_original` și fără identitate afirmată → criteriile §2.8 dau „necunoscut” până la asocieri confirmate |
   | obligatorii mereu | motivul, identitatea înghețată (faza, unitatea, valorile cunoscute), versiunea curentă încă vie, amprenta verificată |

   **Redarea în document** (manifestul `campuri`, §2.6) la corectura unui import: o rubrică cu valoare necunoscută primește textul brut al actului
   original pentru acea rubrică, dacă există (ex. data scrisă „17.07 – 19.07.2025” necitită sigur, km-ul „capetele tronsonului”, numele din subsol);
   dacă nici textul brut nu există, rubrica rămâne **necompletată ca în formular** (punctele formularului), exact cum era în actul original. Nicio
   valoare și nicio identitate nu se inventează. Lista rubricilor care admit `text_act` / `necompletat_formular` face parte din profil.
   Proba (până la fișier): corectura unei cantități pe un import cu data, lanțul și obiectul necunoscute, fără text de catalog → versiune nouă
   tipărită, aceleași necunoscute păstrate, rezultatele dependente „necunoscut”; DOCX generat din manifest, apoi regenerat din același manifest cu
   același sha256.
3. Ciorna se editează și se verifică de CTC exact ca orice ciornă (§2.7), pe conținutul final.
4. `fn_ctc_pvla_tipareste` pe ciorna de corecție (o corecție nu intră în pachet: pachetul o refuză la adăugare), **atomic**: lock pe document (ordinea §2.6) → verifică că `corecteaza_document_id` e încă versiunea
   vie (altfel 40001) și că amprenta verificată e cea curentă → `fn_ctc_registru_versiune_noua` (cu motivul ciornei și rolurile recalculate, §2.9 c)
   → leagă rândul S4 de versiunea nouă. Eșec la orice pas = nimic schimbat. Ciorna de corecție se poate abandona; documentul vechi rămâne neatins.

### 2.5 Sudurile și anexele

* **`ctc_pvla_suduri`** (parte a actului emis, înghețată la tipărire): (pvla, `sudura_id` = `izo_suduri.id` fără FK — porțile Izometrie, ca la
  S9a —, `remediere` 0 / 1 / 2 …) = execuția (D1), plus `obiect`; propusă din S1 după km-ul țevii (pachetul de lansare) și confirmată de CTC;
  identificatorul tipărit = forma canonică („T5S12R”). La import: doar `n_declarat` + textul intervalului („S109 ÷ S146 – 37 buc”), în rândul de import.
  Unicitatea „o execuție într-un singur PV curent pe fază și obiect” (§5.4) e **validare**, nu constrângere: istoricul are deja dubluri reale, care
  trebuie arătate, nu refuzate.
* **`ctc_pvla_interpretari`** — ce se confirmă DESPRE un act existent, fără să-l schimbe: (**`document_id` al versiunii** + amprenta conținutului
  analizat, `tip` ∈ `sector` / `suduri` /
  `subtraversare` / `lant_obiect` / `echivalare_lansare` / `varianta_aleasa`, `valoare` jsonb validată pe tip, `sursa` ∈ `jurnal_santier` /
  `pachet_lansare` / `schema_S1` / `scan` / `confirmare_ctc`, `dovada` (document sau text ≤ 500), motiv, `versiune`, `stare` `activa` / `inlocuita`,
  confirmat de / la). O interpretare activă pe (versiunea documentului, tip); schimbarea = versiune nouă a interpretării cu motiv, istoricul rămâne.
  **La D13 interpretările nu se moștenesc**: rămân pe versiunea veche (istoric); pe versiunea nouă se refolosesc doar prin reconfirmare explicită
  (RPC care le copiază după ce CTC le confirmă pe noul conținut). O interpretare a cărei amprentă nu mai e cea a versiunii vii nu contează. Validările folosesc
  conținutul actului + interpretarea activă; fără interpretare, câmpul lipsă al actului = „necunoscut”. O interpretare nu poate contrazice textul
  actului (de ex. un sector în afara km-ilor scriși, când actul are sector): contradicția cere corectura actului (D13), nu o interpretare.
  **Echivalarea montaj → lansare** (decizia 2) e o interpretare pe un PV `MONTAJ_FIR`, permisă doar dacă regula o permite și data PV-ului ≤ data
  limită, cu dovada că țeava a fost pusă în poziția definitivă (jurnal: lansare / astupare în aceeași zi sau imediat după); efect: PV-ul acoperă
  cerința `LANSARE` pe sectorul lui ca **trecut pe dovadă** (nu derogare). Fără dovadă = „necunoscut”.
* **`ctc_pvla_anexe`**: legătura n:m PV ↔ buletin de măsurare (`ctc_documente_carte` cu sursa `upload` sau `registru`), cu `tip_bm` din
  `bm_cerute`, `stare` `activa` / `retrasa` (cu motiv). BM-ul e document separat, nu parte din textul PV-ului: legătura se poate adăuga și după
  tipărire / import, fără versiune nouă a PV-ului. Un BM de rugozitate (10 suduri) sau de aderență (50 de suduri) poate acoperi mai multe PV-uri.

### 2.6 Pachetul zilei

**`ctc_pvla_pachete`**: (carte, unitate, volum, data, sector sau subtraversare, `stare` `deschis` / `tiparit` / `abandonat`, `manifest` jsonb).
Din 09.2026 actele se scriu „pe zi și sector” (3–5 PV pe fir, 5–10 la o subtraversare), cu **numere consecutive în ordinea fazelor**.

* **Apartenența**: adăugarea / scoaterea unui PV din pachet ia lock-ul pachetului (`FOR UPDATE`) și e refuzată pe pachet tipărit. Toate PV-urile unui
  pachet sunt pe **aceeași serie** (același volum, aceeași poziție / tip de document); amestecul = refuz la adăugare.
* **Tipărirea** (`fn_ctc_pvla_pachet_tipareste(cheie, pachet)`), un singur RPC, o singură tranzacție:
  1. cheia de intenție a pachetului (`ctc_pvla_intentii`): dacă există pentru aceeași cerere → **întoarce manifestul deja comis**, înaintea oricărui
     refuz de stare; altă cerere pe aceeași cheie = CT409;
  2. lock-urile în ordinea de mai jos; verifică fiecare PV (amprenta curentă = cea verificată, recalculată sub lock, §2.7);
  3. pentru fiecare PV, în **ordinea totală `(ordine_faza_in_lant, ctc_pvla.id)`**: `fn_ctc_registru_emite(cheie_derivata, …, p_tipareste => true)`,
     cu `cheie_derivata` = UUID determinist din (cheia pachetului, id-ul PV-ului) (L04: reîncercarea dă aceleași documente și numere);
  4. scrie `manifest` (**imuabil**) = lista ordonată (pv, document, număr afișat, versiune, amprenta, `sablon_id` + sha256, fotografia
     semnatarilor, **`campuri`**) și starea `tiparit`. Fișierul DOCX se generează DUPĂ commit, din manifest (§3.1).
  **`campuri`** = valoarea finală, deja redată, a **fiecărui** câmp `{{…}}` al șablonului fixat, calculată în BD de o singură funcție (L19), înainte de
  COMMIT. Fiecare câmp are exact una dintre formele: `valoare` (din conținutul PV-ului), `text_act` (textul brut al actului original, doar la
  corectura unui import) sau `necompletat_formular` (rubrica lăsată goală ca în formular — punctele „…………” ale formularului —, permisă DOAR pe
  câmpurile pe care profilul de validare o admite, §2.4.1). Un câmp al șablonului fără formă admisă = refuz la tipărire (nimic alocat). Generatorul
  doar substituie `campuri` (strict: niciun câmp lipsă, niciun câmp în plus), deci nu poate eșua din lipsă de date după COMMIT.
  Lock-ul consultativ și rândul seriei, luate la primul PV, rămân ținute până la COMMIT → niciun număr al aceleiași serii nu se poate intercala,
  deci numerele ies consecutive. Un PV se poate tipări și singur (`fn_ctc_pvla_tipareste`, același drum cu un manifest de un element).

**Ordinea efectivă a lock-urilor pe toate căile S4** (L06; scrisă în fiecare RPC): cheia de intenție S4 → `ctc_carti FOR KEY SHARE` → configurația
activă `FOR SHARE` → `ctc_pvla_reguli` activă `FOR SHARE` → lock-ul consultativ partajat al semnatarilor externi → textele aprobate, apoi
șabloanele folosite `ORDER BY id FOR SHARE` → unitatea, apoi subtraversarea `FOR SHARE` → pachetul `FOR UPDATE` → PV-urile
`ORDER BY id FOR UPDATE` → (documentul vechi la corecție `FOR UPDATE`) → **pe fiecare apel S0b, în ordinea lui**: cheia de intenție S0b (derivată) →
cartea `FOR KEY SHARE` și configurația `FOR SHARE` (deja ținute, reintrante) → documentul → advisory-ul seriei → seria `FOR UPDATE` (la al doilea PV
deja ținute). Nicio cale S4 nu ia un lock S0b înaintea celor S4 de mai sus; căile S0b singure (ecranul „Registru”) nu iau lock-uri S4, deci nu există
ciclu. Proba de concurență: două pachete pe aceeași serie, pachet ↔ corecție pe același document, pachet ↔ configurație S0a nouă, adăugare ↔ tipărire.

### 2.7 „Verificat de CTC”

Între ciornă și tipărire: **`fn_ctc_pvla_verifica`** (rolul CTC: editor / admin `ctc` și responsabil CTC activ, S2b) rulează validările de emitere
(§3.4), alege semnatarii (§2.8) și fixează **amprenta canonică** = md5 pe o serializare jsonb structurată (o singură funcție, L19; tablouri ordonate,
NULL păstrat, ca la S0a) a:
* rândului PV (toate câmpurile de conținut din §2.4, inclusiv textele redate, cantitățile, țeava, planșele, participarea proiectantului, `obiect`);
* sudurilor lui, ordonate după (`sudura_id`, `remediere`);
* versiunii textului (`text_id` + starea lui), a regulilor (`reguli_id`), a șablonului (`sablon_id` + `sablon_sha256`);
* fotografiei semnatarilor (rol, sursă, id, nume, data de referință);
* fotografiei S6 (id, **versiune, stare**, câmpurile tipărite) și a unității (id, stare, localizare);
* la corecție, `corecteaza_document_id` + versiunea lui.

Tipărirea **recalculează** amprenta sub lock (sursele pot fi schimbat fără să se editeze PV-ul: un text înlocuit, o subtraversare modificată, un
titular nou) și refuză orice diferență (40001: „reverifică”). Anexele BM nu intră în amprentă (§2.5). Așa „ciornă → verificat de CTC → tipărit →
semnat (scan + bife) → în carte” e un singur flux, fără o stare nouă în S0b; documentul tipărit se poate regenera identic din rândul înghețat +
șablonul fixat + versiunea generatorului (artefactele, §3.1).

**Stabilizarea surselor până la COMMIT** (tipărirea, pe fiecare sursă a amprentei):

| Sursa | Mecanism |
|---|---|
| textul aprobat, șablonul, regulile S4 | rândul citit `FOR SHARE` (înlocuirea lor = UPDATE al rândului vechi la `inlocuit`, deci așteaptă după tipărire) |
| unitatea, subtraversarea S6 | rândul `FOR SHARE` (modificările S6 / S0a sunt UPDATE pe rând) |
| semnatarii externi (tabel S4) | lock consultativ pe (carte, „semnatari_externi”): partajat la tipărire, exclusiv la orice scriere în tabel (inclusiv inserări) |
| titularii interni (`hr_decizii`, `ctc_responsabili` — HR / S2b, neatinse de S4, fără trigger-e noi) | **nu se blochează**: tipărirea **revalidează** persoana aleasă pe sursele curente (în tranzacția ei) — e încă titular sigur și eligibil la data de referință; altfel 40001 „reverifică”. O decizie HR comisă după tipărire nu schimbă actul; verificarea §5.12 (S9a, `fn_ctc_semnatari_verifica`) se recalculează pe sursele curente și arată neconcordanța, după regula comună |

Ordinea acestor lock-uri e cea din §2.6.

### 2.8 Semnatarii externi

**`ctc_carte_semnatari_externi`**: (carte, rol ∈ {`diriginte`, `proiectant`, `isc`}, **volum** (domeniul dirigintelui: conductă / construcții /
…), nume, `de_la` / `pana_la`, istoric cu motiv). Sursa numelor din subsol pentru rolurile fără decizie HR (S9a, decizia 7). Numele stau în BD, nu
în repo. Bifa S0b se pune în continuare cu `extern_nume`.

**Alegerea semnatarilor** (o singură regulă, la verificare): **data de referință = `data_sfarsit`** a PV-ului (verificarea se încheie atunci); pe fiecare
rol, titularii eligibili la acea dată, filtrați pe volumul PV-ului acolo unde sursa are volum (externi; pentru `rte` deciziile RTE / RTE_MEC după
volum, S9a). Exact un titular sigur → ales automat; mai mulți → **alegere explicită** a CTC dintre ei; zero, perioadă nesigură sau eligibilitate
neclară → refuz la verificare (nu se tipărește). Alegerea intră în `semnatari_fotografie` și în amprentă.

**Verificarea semnatarilor pe PVLA (§5.11 / §5.12) e proprie S4**, `fn_ctc_pvla_semnatari_verifica(carte, …)` (doar citire, keyset): verificarea S9a
existentă (`fn_ctc_semnatari_verifica`) judecă după data semnării și dă „necunoscut” pe rolurile externe, deci nu se folosește pentru PVLA. Pe fiecare
PV curent și rol cerut, două criterii, fiecare trecut / neconcordanță / necunoscut, rezultatul = cel mai rău:
1. **bifa ↔ fotografia**: bifa activă e a persoanei fotografiate (angajat = același `employee_id`; extern = același **`semnatar_extern_id`**, prin
   asocierea de mai jos); altă persoană → neconcordanță; fără bifă → necunoscut (și „semnat” nu e posibil oricum, S0b);
2. **fotografia ↔ sursele curente la `data_sfarsit`**: persoana fotografiată e titular sigur și eligibil la data de referință a PV-ului, pe volumul
   lui, recitit din sursele curente (S9a `fn_ctc_titulari_interne` pentru `ctc` / `sef_santier` / `rte`; `ctc_carte_semnatari_externi` pentru
   diriginte / proiectant) → trecut; titulari siguri, dar alții → neconcordanță; perioadă nesigură / fără titular → necunoscut. `data_semnare` nu
   intră în această regulă.
La actele importate (fără fotografie): criteriul 1 lipsește, criteriul 2 se aplică direct bifei; `data_sfarsit` NULL → necunoscut. Proba: titularul
de RTE schimbat între execuție și semnare (bifa pusă de titularul nou → neconcordanță la criteriul 1 și 2).

**Identitatea semnatarilor externi.** Bifa S0b păstrează doar `extern_nume` (text). Fotografia S4 ține `semnatar_extern_id`
(`ctc_carte_semnatari_externi.id`). Legătura dintre ele = **`ctc_pvla_bife_externe`**: (`semnatura_id` S0b, `semnatar_extern_id`, confirmat de / la,
motiv), o asociere activă pe bifă, confirmată explicit de CTC (ecranul o propune când bifa se pune din fila PVLA, dar nu o scrie fără confirmare);
numele consemnat în bifă rămâne doar dovadă. **Egalitatea numelor nu dovedește nimic**: bifă externă fără asociere confirmată, sau asociată cu o
persoană din altă carte / alt rol → „necunoscut” la ambele criterii, niciodată „trecut”. La import, aceeași regulă. Proba: doi semnatari externi
omonimi pe aceeași carte; bifa asociată celuilalt → neconcordanță la criteriul 1; bifa fără asociere → necunoscut.

### 2.9 Ce cere S4 din registrul S0b (extinderi mici, în PR-BD S4b; fiecare legată de o decizie)

Registrul S0b e aplicat; patru lucruri nu încap în el azi (verificat pe `20270123a`):

* **(a) PV istoric fără număr** — `ctc_registru_documente_forma_ck` cere, la `import_istoric`, serie istorică + număr tipărit. 587 din 716 PV nu au
  număr. Extindere: `import_istoric` cu `serie_id`, `numar_tiparit`, `numar_canonic` toate NULL (identitate doar internă, spec §4 S4); funcția
  de import primește atunci cartea și ia volumul din poziție (azi le ia din seria istorică), iar coliziunea istorică le ignoră. **Necesară
  oricare ar fi deciziile.**
* **(b) Seria nouă care continuă seria istorică „A”** (doar la decizia 1A) — garda seriei pornește `ultimul_numar` de la 0 și îl crește doar cu 1;
  documentele `emis` nu pot avea `numar_tiparit` (CHECK-ul de formă), iar numărul canonic istoric e text. Extinderea:
  1. pe seria istorică: **forma canonică confirmată** de CTC (o expresie ancorată din lista albă, de ex. „cifre + A”) → componenta numerică a fiecărui
     număr canonic, calculată de o singură funcție (L19); numerele care nu se potrivesc formei rămân „necunoscut” și blochează pornirea;
  2. pe seria nouă: `continua_serie_id` (seria istorică, aceeași carte și volum) + `sufix_tiparit`, puse de
     `fn_ctc_registru_serie_pornire(cheie, carte, volum, serie_istorica, ultimul_numar)`: o singură dată, sub **același lock consultativ ca
     alocarea**, doar cât `ultimul_numar = 0` și niciun document nu e emis pe serie, cu `ultimul_numar` ≥ max(componenta numerică a documentelor
     vii din seria istorică) și ≥ numărul dat de CTC (ultimul de pe hârtie);
  3. `numar` rămâne întreg; afișarea / tipărirea / exporturile folosesc o singură funcție `fn_ctc_registru_numar_afisat(serie, numar)` („721A”);
     `numar_tiparit` rămâne NULL pe `emis` (CHECK neschimbat);
  4. coliziunea compară și numerele emise pe seria nouă cu componentele numerice ale seriei istorice continuate.
  Trecerea „numere doar din ERP” privește toate tipurile seriei comune S0-1 (PVLA, PV de probă, PVRC). La 1B nu trebuie nimic din (b).
* **(c) Rolurile condiționate** — azi `fn_ctc_registru_import_istoric` pune exact rolurile poziției, iar `fn_ctc_registru_versiune_noua` le copiază.
  Extinderea: rolurile unui document = rolurile de bază ale poziției (**mereu obligatorii**) ∪ rolurile condiționate declarate (azi doar `proiectant`,
  din `roluri_sondaj`), atât la import (proiectantul a semnat actul vechi) cât și la versiunea nouă, unde se **recalculează** din participarea
  corectată (adăugare SAU scoatere a rolului condiționat; rolurile de bază nu se pot scoate). Versiunea nouă pornește `tiparit` și se semnează din
  nou (S0b), deci bifele versiunii vechi rămân pe ea, în istoric. **Nu se amână** (alternativa „anulare + PV nou” contrazice D13).

* **(d) Ruta obligatorie prin S4 pentru PVLA** — azi `fn_ctc_registru_emite`, `fn_ctc_registru_tipareste`, `fn_ctc_registru_versiune_noua` și
  `fn_ctc_registru_import_istoric` sunt EXECUTE pentru `authenticated`, deci un client ar putea emite, tipări (o ciornă S0b), versiona sau importa
  un PVLA fără rândul S4 verificat. Toate patru intră sub regula de mai jos. Extinderea: corpurile
  actuale devin funcții interne (`…_intern`, EXECUTE revocat de la toți clienții; le cheamă doar funcțiile DEFINER S4, cu același proprietar), iar
  funcțiile publice rămân cu aceeași semnătură ca **ambalaje**: pentru pozițiile din lista `pozitii_ruta_s4` (`p2_pvla`, `c_pvla`; o singură definiție
  în `fn_ctc_registru_optiuni()`) refuză 23514 „PVLA se emit / corectează / importă din fila PVLA”, pentru restul pozițiilor cheamă funcția internă
  (comportament neschimbat pentru PVRC, probe etc.). Anularea, scanul, bifele și avansarea rămân pe calea S0b pentru toate pozițiile (D14): anularea
  unei versiuni face ca o ciornă de corecție pe ea să pice la tipărire (40001). **Preflight** (în `$pre$` al migrării S4b, sub lock-ul tabelului):
  numără documentele din registru pe pozițiile `pozitii_ruta_s4` care nu sunt `anulat`; dacă există vreunul (de ex. ciorne sau numere de probă
  emise din fila „Registru” a S0b), **migrarea refuză** și le listează (id, carte, stare); rezolvarea (anulare cu motiv prin S0b) e decizia
  owner-ului, înaintea aplicării — nu există „adoptare” automată a unui document fără conținut S4. Proba: ciornă PVLA creată prin S0b înainte de S4
  → migrarea refuză; după anulare → aplicare; apoi tipărirea directă prin S0b a unei ciorne PVLA = 23514. **Necesară oricare ar fi deciziile.**

Fiecare extindere = funcții S0b înlocuite → amprentele S0b din `$pre$`, revenirea care pune corpurile vechi verbatim, proba PGlite pe tot lanțul
S0a → S0b → S9a → S6 → S4 (L14 / L15).

### 2.10 Zona de import (S4b; folosită de S4d)

Importul nu scrie direct în registru: tot ce citește parserul intră întâi aici, cu valori nule acolo unde nu e dovadă, și se **promovează** doar ce
îndeplinește condițiile. Nicio incertitudine nu devine valoare inventată ca să treacă un CHECK.

* **`ctc_pvla_import_surse`**: (carte, fișier, **sha256**, tip sursă `la_sl` / `scan` / `compilat`, `numitor` = numărul de PV declarat de sursă —
  nr. crt. la „la SL”, numărul de pagini la scan —, stare). Unic pe (carte, sha256): același fișier încărcat a doua oară, cu orice cheie de intenție,
  **refolosește** intrările existente (L16).
* **`ctc_pvla_import_randuri`**: o **ancoră** pe PV din sursă = (sursa, ancora: indexul primului paragraf + nr. crt. la „la SL”, pagina / grupul de
  pagini la scan), unic pe (sursa, ancora). Textele brute întregi (titlu, nr., dată, km, planșe, dispoziție, concluzie, „se poate trece la”),
  valorile citite **nullable** (dată început / sfârșit, km, L, N, tip fază, lanț, obiect, subtraversare, nr. canonic), `incertitudini` (listă:
  cod + fragment, ex. „km în afara tronsonului”, „interval de suduri ≠ N”, „fără «se poate trece la»”, „dată înaintea blocului”), **cheia semantică**
  (md5 pe textele brute normalizate: spații, liniuțe, majuscule; nu pe valorile interpretate), `grup_varianta`, `stare` (`citit` / `confirmat` /
  `promovat` / `dublura_identica` → ancora promovată / `varianta` → grupul / `respins` cu motiv).
* **Reconcilierea** (L12), separat pe pagini și pe documente:
  * „la SL”: numitorul = numerele de ordine din fișier (sursă independentă); numărul de ancore = numitorul; fiecare ancoră are exact o stare finală.
  * scan: **fiecare pagină** e clasificată exact o dată (`parte_din_document`, `dublura`, `pagina_fara_pv` — copertă, verso —, `incerta`); fiecare
    ancoră-document e legată de mulțimea ei de pagini (contigue) și, la confirmare, de **id-ul documentului** distinct (nu doar de număr). Scanul nu
    are un număr de PV independent, deci nu se compară ancorele cu un numitor; se compară doar paginile (toate clasificate).
  * Un deficit, o ancoră „citit” sau o pagină neclasificată rămase = sursa e „incompletă” și raportul o arată.
* **Condițiile promovării** în registru + `ctc_pvla` (RPC `fn_ctc_pvla_import_promoveaza`, pe ancoră confirmată): tipul fazei din catalog și
  unitatea rezolvate (lanțul, obiectul, subtraversarea, datele și sectorul pot rămâne NULL, §2.4 — fără valori alese implicit); numărul fie absent (extinderea §2.9 a), fie prezent **cu seria istorică și forma canonică confirmate** de CTC. Valorile citite nesigur
  (inclusiv datele) **rămân NULL**, cu incertitudinea păstrată în rândul de import, și **nu blochează** promovarea; validările care depind de ele dau
  „necunoscut”. Ce nu se poate promova rămâne în zonă și contează în raport ca „act existent, neînregistrat” → „necunoscut”
  pe cerințele lui, nu „lipsă”.

### 2.11 Inventarul cerințelor (numitorul raportului, S4e)

Raportul de acoperire nu numără PV-uri; numără **instanțele așteptate**, construite independent de PV-urile găsite, fiecare cu o cheie și o sursă:

| Cerința | Instanța așteptată (cheia) | Sursa inventarului | Inventar incomplet → |
|---|---|---|---|
| domeniul și traseul | (tronson al proiectului) și intervalele `in_carte` neacoperite de unități | `ctc_pvla_traseu` (mai jos) | domeniu neconfirmat → „necunoscut” |
| fazele pe sector ale firului (culoar, șanț, pat, lansare, astupare, redare; curățare / izolare pe km) | (unitate, fază, obiect) × **segmentele de km cu lanțul F** din partiția unității (mai jos) | `ctc_carte_unitati` + S6 (km, tip, metodă) | km-ul unității lipsă, subtraversări suprapuse sau cu km lipsă → segmentul / unitatea „necunoscut” |
| `LANSARE` „pe fiecare porțiune lansată” | aceleași segmente F (fiecare metru de fir lansat o dată) | idem | idem |
| `MONTAJ_CURBA` | fiecare curbă | rândurile de curbă din pachetele de lansare / S1 | pachetul lipsă → „necunoscut” |
| lanțul unei subtraversări L / T | (subtraversare, fază, obiect) pentru fazele lanțului derivat (tip + metodă, §2.1) | S6, după funcția de clasificare de mai jos (aceeași ca la partiție) | planificată / tip / metodă necunoscute → instanțe „necunoscut” explicite |
| traversare de utilitate | (traversare) | registrul S6-TU (decizia 5c) | fără registru → „necunoscut” (nu există inventar) |
| curățare / izolare pe sudură (§5.4) | (execuția sudurii, fază, obiect) | S1 (sudurile unității) | S1 incomplet / suduri fără km → „necunoscut” |
| BM | (PV curent care cere BM, tip BM) | PV-urile curente + `bm_cerute` | — |

* **Clasificarea întâi, pe TOATE subtraversările active ale cărții** (înaintea intersectării cu unitățile): fiecare primește exact o stare de
  atribuire — `atribuita` (≥ 1 unitate de fir intersectată), `fara_pozitie` (km lipsă), `neatribuita` (km cunoscuți, **zero intersecții** cu unitățile
  de fir, de ex. în afara oricărei unități sau într-un gol) sau `exclusa` (doar prin excluderea explicită a CTC, cu motiv și dovadă, versionată, ca
  la `ctc_pvla_traseu`). `neatribuita` și `fara_pozitie` creează **obligatoriu** o instanță „subtraversare neatribuită / poziție contradictorie”
  („necunoscut”) și plafonează la „necunoscut”: tronsonul legat (toate unitățile lui de fir) dacă `tronson_id` există, altfel tronsonul domeniului
  care conține km-ii, altfel întreaga carte. Nicio subtraversare activă nu iese din inventar fără o stare finală.
* **Atribuirea spațială a subtraversărilor** (o singură funcție, L19, folosită de partiție și de inventar): **poziția = km-ii S6**
  (`km_start_m` / `km_end_m`), nu legăturile. Unitățile partiționate sunt **unitățile de fir** (tip `tronson` / `etapa_montaj`, cu km); unitatea
  S0a de tip `subtraversare` legată în S6 e unitatea subtraversării, nu una de fir. O subtraversare activă se atribuie **fiecărei** unități de fir
  al cărei interval îl intersectează (peste limita dintre două unități → câte o bucată în fiecare). `tronson_id` / `unitate_id` din S6 sunt doar
  verificări: tronsonul legat al cărui interval nu conține km-ii, sau unitatea legată cu km diferiți → instanță „atribuire contradictorie”
  („necunoscut”) pe unitățile atinse. **Subtraversare activă fără km**: dacă are `tronson_id`, toate unitățile de fir ale tronsonului sunt
  „posibil afectate” (rezultatele lor pe faze F nu pot fi „trecut”: plafon „necunoscut”, cu motivul „subtraversare fără poziție”); fără km și fără
  tronson, plafonul se aplică întregului domeniu al cărții (completitudinea cărții = „necunoscut”). Rezultatele individuale se arată, dar nimic
  nu se declară complet pe domeniul posibil afectat.
* **Partiția fără pierderi a unei unități de fir**: intervalul unității se împarte în segmente disjuncte a căror reuniune e exact intervalul unității.
  **O singură funcție de clasificare** (L19) dă clasa fiecărei subtraversări atribuite unității, folosită identic de partiție și de instanțe:

  | Subtraversarea S6 | Segmentul ei | Instanțe |
  |---|---|---|
  | `anulata` | nu există (intervalul rămâne F) | ale firului |
  | `activa`, `executat`, lanț L / T | lanțul ei | (subtraversare, fază, obiect) pe lanț; un PV legat confirmat o acoperă întreagă |
  | `activa`, `executat`, lanț F | rămâne în segmentele F | ale firului, acoperire integrală pe km |
  | `activa`, `planificat` (oricare lanț) | segment „subtraversare neexecutată” | o instanță explicită „necunoscut — subtraversare planificată” pe fiecare fază a lanțului ei (sau a firului, dacă lanțul e F / necunoscut) — nici F, nici „trecut” |
  | `activa`, lanț nemodelat / tip sau metodă necunoscute, km lipsă, suprapusă cu alta | segment „necunoscut” | instanță explicită „necunoscut” pe toate fazele firului |

  Un interval scos din F produce mereu instanțe proprii; nimic nu dispare. Restul unității → F. Probe: (1) o subtraversare L planificată în
  interiorul unei unități (nici acoperire F falsă, nici instanțe pierdute), apoi aceeași trecută la `executat`; (2) unitate de fir acoperită integral de
  PV-uri F + o subtraversare L planificată fără km și fără legături → unitatea nu e „trecut” (plafon), cartea nu e completă; (3) aceeași
  subtraversare primește km peste limita dintre două unități → câte un segment în fiecare, nimic pierdut; (4) tronsonul T acoperit de unitatea
  [0, 1000] cu toate fazele F acoperite, plus o subtraversare activă legată de T cu km [1100, 1120] (zero intersecții) → instanța „neatribuită”,
  T plafonat la „necunoscut”, cartea nu e completă.
* **Traseul de referință, independent de unități**: **`ctc_pvla_traseu`** = domeniul cărții, confirmat de CTC: lista TUTUROR tronsoanelor proiectului
  din `executie_tronsoane` (citite, nu legate de unități), fiecare `in_carte` sau `exclus` (motiv + dovadă), cu versiune și istoric. Domeniu
  neconfirmat sau un tronson al proiectului neclasificat → instanța „domeniu” e „necunoscut”. Fiecare interval al unui tronson `in_carte` neacoperit de
  unități active (tronson întreg fără unitate, goluri, capete) e o instanță proprie („traseu fără unitate”) → „necunoscut” până se adaugă unitatea
  sau CTC îl exclude cu motiv (spec-mamă §5.4). Intervalele probate (S7) se compară cu același domeniu, când S7 există. Proba: două tronsoane în
  domeniu, unitate doar pe primul, fără S7 → al doilea = „traseu fără unitate”.
* **Regulile între coduri** sunt ȘI, niciodată SAU: cerința PCCVI 4.15 e „trecut” doar dacă instanțele `LANSARE`, `MONTAJ_CURBA`, `SUBTR_MONTAJ`,
  `SUBTR_INTRODUCERE` aplicabile unității sunt toate „trecut”; un PV de curbe nu acoperă lansarea. La fel 4.25 (astupare ȘI redare).
* Fiecare calcul poartă **versiunea inventarului** = amprenta surselor lui (catalog, reguli, unitate, subtraversările, S1 pe unitate).
* **`ctc_pvla_lipsuri`** (absența confirmată de CTC): legată de cheia instanței (și, pe km, de intervalul exact) + versiunea inventarului la
  confirmare, cu motiv. Dacă inventarul se schimbă, confirmarea rămâne în istoric, dar instanța redevine „necunoscut” până la o confirmare nouă.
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
* **Emiterea ≠ materializarea.** Tranzacția de tipărire alocă numerele și scrie manifestul (§2.6); fișierul se generează apoi în browser, din manifest
  (nu din datele curente). **`ctc_pvla_artefacte`**: (manifest — pachetul sau PV-ul singur —, cale în `ctc-documente`, sha256, `generator_versiune`
  (constantă în cod, crește la orice schimbare de ieșire), `sablon_id` + sha256, lista PV-urilor cu paginile lor), înregistrat **idempotent** după
  încărcare (aceeași cheie sau același sha256 pe același manifest = același rând). Eșecul generatorului / al încărcării se reia pe același manifest,
  fără realocare de numere; un manifest fără artefact apare în ecran „de generat”. Șablonul se păstrează: cale pe versiune, nesuprascrisă, verificată
  prin sha256 la fiecare generare (sha diferit = refuz).
* **Numele din subsol** sunt pe fiecare pagină (subsolul secțiunii) → un fișier are aceiași semnatari pe toate paginile; dacă titularii diferă între
  PV-urile unui pachet (schimbare de decizie chiar în ziua aceea), generatorul împarte fișierul.

### 3.2 Ce nu apare în documentul generat

* Nicio mențiune despre unelte, despre ERP ca autor sau despre cine l-a pregătit: autorul / „ultima modificare” din proprietățile fișierului =
  numele firmei; titlul = „PV <fază> <tronson> <data>”; fără comentarii, fără câmpuri ascunse; proprietățile personalizate ale șablonului se șterg.
* Ciorna (necesară doar la restanțe și la previzualizare) are pe galben valorile deduse sau lipsă și un rând de avertizare la început
  („CIORNĂ – de verificat de CTC; se șterge la tipărire”). **Documentul tipărit nu are galben**; fiecare câmp vine din manifestul
  `campuri` (§2.6) și completarea strictă (`strict: true`) refuză orice câmp rămas. Rubricile goale apar doar ca `necompletat_formular`, unde
  profilul le admite (azi: doar la corectura unui import, pentru rubricile goale și în actul original; la emitere niciuna).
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
* **Condiții la A**: din ziua trecerii, numerele seriei comune (PVLA, PV de probă, PVRC — S0-1) se dau DOAR din ERP (altfel două foi cu același
  număr); CTC confirmă ultimul număr pe hârtie, forma canonică a seriei („cifre + A”) și semnificația literei (pe redările T1–T3 apar și „B”, „C”).
* **Ce se schimbă în model**: A cere extinderea (b) din §2.9 (legătura cu seria istorică, componenta numerică, pornirea sub lock, afișarea „721A”
  dintr-o singură funcție); B nu cere nimic (politica S0-1 așa cum e; numerele se afișează simple).

### 4.2 Istoricul: „montarea pe culoar” (până în ian. 2026) ține loc de „lansare” (din feb. 2026)?

* **A) da, cu dovadă pe fiecare PV**: un PV de montaj pe culoar datat ≤ 31.01.2026 poate acoperi cerința „lansare” (4.15) pe sectorul lui, dacă CTC
  confirmă pe acel PV, cu sursa (jurnalul: lansare / astupare în aceeași zi sau imediat după), că țeava a ajuns în poziția definitivă. Fără
  confirmare → „necunoscut”. Pentru PV-urile noi se cer lansare (și, unde CTC o cere, montaj) pe fiecare porțiune lansată.
* **B) nu**: lipsa lansării se raportează pe fiecare sector montat până în ianuarie 2026.
* **Recomand A.** Motive: cele două PV-uri nu apar niciodată în aceeași perioadă (e aceeași hârtie, redenumită); în ianuarie 2026 PV-ul de montaj e
  urmat direct de astupare; PV-urile sunt semnate de diriginte. B ar cere PV-uri de lansare datate în 2025, întocmite acum.
* **Ce înseamnă „trecut” aici**: echivalarea nu e o derogare (spec-mama nu le definește); e o interpretare confirmată cu dovadă (§2.5) că actul
  existent documentează lansarea. Fără dovadă nu se acceptă nimic global.
* **Ce se schimbă**: A = setarea `montaj_echivalat_lansare = permis_pana_la 31.01.2026` + confirmările pe PV; B = `interzis`: sectoarele apar
  „necunoscut — PV de lansare negăsit”, apoi „lipsă” după confirmarea CTC, și intră în lista de la 4.4.

### 4.3 Patul: lipsă pe tot firul? Cine întocmește ciornele lipsă?

* Situația: 8 PV de pat în tot istoricul (T1–T3, ultimul din 21.01.2026); lipsește la 8 din 15 subtraversări în șanț deschis și pe aproape tot firul.
* **A) se cere pe fir și la subtraversările cu lest** (setarea `F_si_L`; lanțul cu tub nu are pat); **B) se cere doar la subtraversările cu lest**
  (`doar_L`). În ambele variante, „lipsă” apare doar după confirmarea CTC (până atunci „necunoscut — PV negăsit”).
* **Recomand A**, cu o precizare importantă: un PV de pat se întocmește **doar unde patul s-a executat** (jurnalul de șantier sau CTC o confirmă). Acolo
  unde nu s-a executat, lipsa e o problemă tehnică (de discutat cu dirigintele / proiectantul), nu una de hârtie, și nu se rezolvă cu un PV.
* **Ciornele**: le pregătim noi (ca ciornele de montaj de acum), doar pe lista confirmată de CTC; CTC verifică și semnează. Textul „Se poate trece la”
  propus: „lansarea conductei” pe fir, „montarea conductei” la subtraversări (aprobat de CTC + RTE, D12).
* **Ce se schimbă**: B = setarea `doar_L` (inventarul firului nu mai are faza „pat”); `restante_ciorne` = `ctc` dacă ciornele rămân la CTC.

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
  **Recomand da** (în S4a). Fără ele, raportul nu poate spune ce semnătură sau ce BM lipsește. E o **capabilitate cu schemă**, nu o setare: coloanele
  trebuie să intre în amprenta confirmării PCCVI (altfel „confirmat” n-ar acoperi ce folosește validarea), deci migrarea atinge funcția de amprentă a
  S0a — mică, dar pe un obiect aplicat. Dacă nu: semnatarii și BM-urile cerute vin doar din catalogul profilului (§1.2), legătura cu programul
  rămâne cea din `ctc_pvla_pccvi`, iar validarea „ce cere programul” dă „necunoscut” la semnatari și BM.
* **(b) Lista săptămânală pentru anunțul de 10 zile**: ERP-ul generează documentul din ciornele cu `data_planificata` (poate fi în viitor; data
  execuției rămâne separată și nu poate fi în viitor, §2.4) și din subtraversările S6 `planificat`; omul îl trimite. **ERP-ul nu trimite nimic.**
  **Recomand da**, ca felie mică (S4e). Pe fiecare PV se poate consemna anunțul (dată + document); lipsa dă „necunoscut”, nu blocaj. Dacă nu: câmpurile
  `data_planificata` și `anunt` rămân, setarea `anunt_10_zile` = `neverificat`, fără document generat.
* **(c) Traversările de utilități în registrul S6**: categorie nouă (propunere `TU`), cu tipul utilității (gaz / alte fluide / apă / canal / cablu
  electric / telecomunicații) și distanțele măsurate față de proiect (4.20). **Recomand da**, ca PR-BD mic separat (capabilitate cu schemă, după
  aplicarea S6). Dacă nu: faza `TRAVERSARE_UTILITATE` se emite pe unitate + punct de km + o denumire text (fără `subtraversare_id`); nu există
  inventar al traversărilor, deci cerința 4.27–4.29 rămâne „necunoscut” pe unitate (§2.11), niciodată „trecut” din simpla existență a unor PV-uri.

### 4.6 (Nu e o decizie) PV-urile care scriu capetele tronsonului în loc de sector

425 din 716 PV (59 %). Regula comună nu lasă altă variantă: **acoperirea rămâne „necunoscut”** până când CTC confirmă sectorul real ca interpretare cu
sursă (jurnal / pachet de lansare, §2.5). Nu există setare care să accepte intervalul tronsonului fără dovadă.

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
| 3 | **S4b PR-BD** | — | `ctc_pvla`, `ctc_pvla_suduri`, `ctc_pvla_interpretari`, `ctc_pvla_anexe`, `ctc_pvla_pachete`, `ctc_carte_semnatari_externi`, `ctc_pvla_bife_externe`, `ctc_pvla_artefacte`, zona de import (§2.10), intențiile, istoricul; RPC-uri ciornă / verifică / tipărește (singur și pachet) / corecție (§2.4.1) / interpretare / anexă / import + promovare; extinderile S0b (a) + (c) + (b dacă 1A) | **L** (ca S0b; atinge funcții aplicate) |
| 4 | **S4c PR-ecran** | **șeful de șantier și CTC emit PV-urile din ERP în ziua fazei (D4)**: pachetul zilei, sectorul propus din pachetul de lansare, sudurile propuse din S1, DOCX ciornă / tipărit, scan, bife | fila „📝 PVLA” + generatorul DOCX | L |
| 5 | **S4d import istoric** | cele 702 PV istorice în ERP, cu scanurile semnate legate și lista de lucru pentru CTC (dubluri, variante, km în afara tronsonului, fără sector) | parser local (Python, ca S1 / S2) → JSON pe tronson → ecran „Import PVLA din dosar” (previzualizare → confirmare CTC) → RPC-ul de import din S4b | L |
| 6 | **S4e** | raportul de acoperire pe instanțele așteptate (§2.11: trecut / neconcordanță / necunoscut, cu motiv), confirmarea lipsurilor și lista săptămânală a verificărilor (4.5b) | inventarul + `ctc_pvla_traseu` + `ctc_pvla_lipsuri` + verificarea semnatarilor PVLA + funcții de citire (PR-BD) + ecran | M |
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
   pagini), fiecare PV devine un PDF propriu (`registru/<carte>/<document>/…`, cerința S0b). Potrivirea scan ↔ PV se propune după (tronson, dată,
   fază, km, număr) — **niciodată doar după număr** (numerele se repetă) — și CTC o confirmă pe **documentul distinct** (id), nu pe număr. Fiecare
   pagină primește o stare (§2.10). Scanurile fără strat de text se citesc cu doi cititori independenți; cifrele în dezacord merg la om.
3. **Varianta compilată „PVLA – tronson n”**: se atașează ca document istoric pe unitate (fișierul întreg), **fără PV-uri în registru** și fără
   validări (S0-5).
4. **Ciornele restante deja întocmite de mână** (montaj T5, T7, T10, T11 etc.): cele care au primit număr pe hârtie și semnături intră ca
   import istoric pe seria lor (cu scanul); cele încă netipărite intră ca ciorne S4 cu originea `restanta` și se tipăresc din ERP (număr din
   seria emiterilor noi, decizia 1). Registrul S0b nu are o origine „restanță”: în registru ele sunt `emis`, iar `restanta` stă pe rândul S4.

### 6.2 Cum intră în model

* **Întâi zona de import** (§2.10): fiecare ancoră (PV din sursă) cu textele brute, valorile citite nullable și incertitudinile. **Apoi promovarea**:
  fiecare PV distinct confirmat = un document `import_istoric` în registru (cu extinderea §2.9 a pentru cele fără număr; cu §2.9 c dacă proiectantul
  a semnat) + rândul lui `ctc_pvla` cu `origine = 'import_istoric'` și `import_rand_id`. Conținutul actului se scrie **așa cum e scris**: km-ul greșit,
  data suspectă, grosimea copiată greșit rămân, cu marcaj; nimic nu se corectează automat. Ce nu se poate promova rămâne în zonă (vizibil în raport).
* **Identitatea și reimportul**: sursa = sha256-ul fișierului, PV-ul = (sursa, ancora); reîncărcarea aceluiași fișier refolosește ancorele și
  documentele deja promovate (nu creează altele, oricare ar fi cheia de intenție).
* **Numerele**: seria istorică „A” (pe proiect × volumul Conductă) e creată de CTC, cu semnificația confirmată (S0b, `fn_ctc_registru_serie_istorica`);
  numărul tipărit se păstrează integral („Nr……635A…..” → tipărit „635A”, canonic „635A”). Coliziunile reale (54A, 55A, 673A, 674A pe PV diferite;
  65A pe o dublură) se arată, nu se repară (§5.10). PV-urile de probă cu „…A” intră în aceeași serie istorică la S7 → coliziunile între tipuri devin vizibile.
* **Dublurile identice**: aceeași cheie semantică (§2.10: textele brute normalizate, inclusiv numărul) în aceeași unitate → **un singur document**;
  ancora a doua = `dublura_identica` → ancora promovată (14 cazuri). Excepția din istoric (aceeași dublură, o copie cu număr și una fără, cu alt
  „se poate trece la”) NU e identică: e variantă.
* **Variantele**: aceeași (unitate, fază, dată, km brut) cu altă cheie semantică → un `grup_varianta`, câte un document pe variantă (7 perechi),
  toate „necunoscut” în validări până când CTC alege (interpretarea `varianta_aleasa`) și le anulează pe celelalte cu motiv (S0b). Rezultat
  așteptat (de verificat de parser, nu impus): 702 documente, 695 vii după alegerea variantelor.
* **Lanțul, obiectul și subtraversarea**: deduse din titlu sau din poziția în fișier (80 de PV de subtraversare nu o numesc) → în zona de import ca
  „dedus”; după promovare, valoarea confirmată e o interpretare (§2.5). Cele 26 de subtraversări trebuie să fie în S6 **înainte** de import (cu
  codurile lipsă din proiect: TA4, TD14–TD17…), altfel PV-urile lor rămân „subtraversare negăsită”.
* **Km**: `interval` / `punct` când PV-ul are sector; `ca_in_document` la cele 425 care scriu capetele tronsonului (sectorul real = interpretare cu
  sursă); marcaj „în afara tronsonului” la 10; km-ul căii ferate din titlu nu se ia drept km al conductei.
* **Sudurile**: doar `n_declarat` + textul intervalului în rândul de import (10 perechi au interval; 3 nu ies la numărătoare → marcaj). Lista, dacă CTC o
  completează (§4.7), e o interpretare `suduri` cu sursă; până atunci §5.4 și §5.13 dau „necunoscut” pe sudură, iar totalurile pe tronson se arată
  doar informativ față de S1.
* **BM-urile** găsite ulterior se leagă prin `ctc_pvla_anexe`, fără versiune nouă a PV-ului (§2.5).
* **Semnăturile istorice**: bifele se pun din scan (CTC le consemnează, cu `extern_nume` pentru diriginte); fără scan, PV-ul rămâne `tiparit` (text
  cunoscut, semnătura nedovedită).

### 6.3 Raportul de lipsuri din prima zi

Ca să nu mintă în niciun sens:

* **Numitorul e inventarul cerințelor** (§2.11), nu numărul de PV-uri: fiecare instanță așteptată (km de fir pe fază, curbă, fază a unei subtraversări,
  sudură pe fază) are un rezultat; inventarul incomplet = „necunoscut”.
* **Nimic nu e „trecut” fără dovadă**: PV fără sector confirmat, fără scan semnat, cu variantă nerezolvată, cu subtraversare dedusă neconfirmată,
  rămas în zona de import, sau echivalare fără dovadă = „necunoscut”.
* **Nimic nu e „lipsă” până confirmă CTC**: o instanță fără PV găsit e „necunoscut — PV negăsit”; parserul propune lista absențelor probabile
  (pat pe fir, lansare T1 / T2, curățare / izolare la TD5, redări pe 5 tronsoane, fazele 15–19), iar CTC o confirmă în bloc (**`ctc_pvla_lipsuri`**,
  pe cheia instanței + versiunea inventarului, §2.11) → abia atunci „neconcordanță — piesă lipsă”.
* Regulile owner-ului (§4) se aplică la calcul, nu la import: schimbarea unei decizii recalculează raportul fără reimport.
* **Ordinea de pornire**: unitățile T1–T11 în S0a → subtraversările în S6 → regulile S4 (deciziile) → importul → confirmarea CTC a listelor de lucru →
  raportul (S4e).

---

## 7. Cum respectă documentul lecțiile din review-uri (`docs/paw/LECTII_REVIEW.md`)

Document fără cod: regulile se aplică la felii, aici e doar contractul. L01 / L06: ordinea efectivă a lock-urilor pe toate căile, cu apelurile S0b
incluse (§2.6); apartenența la pachet sub lock-ul pachetului; tipărirea pachetului ține lock-ul seriei până la COMMIT. L02: tipărirea pachetului și
corectura (§2.4.1) = un singur RPC fiecare. L03: tipărirea recalculează sub lock amprenta canonică (cu sursele: text, reguli, șablon, semnatari, S6)
și refuză diferența (§2.7); retry-ul pachetului întoarce manifestul comis. L04 / L05: cheie UUID pe orice scriere, CT409, eroarea de rețea =
necunoscut. L07 / L08: scrieri doar prin RPC DEFINER, proveniența din `auth.uid()`. L09: dreptul pe proiectul fiecărei ținte (unitate, subtraversare,
document, sudură, scan). L11 / L12: parserul de import cu numitor (nr. crt.), dovadă pe rând, „incert” vizibil. L14 / L15: extinderile S0b cu revenire
verbatim și amprente. L16: o versiune vie pe document (S0b); unicitatea sudurii pe fază e validare (istoricul are dubluri). L17: date în
Europe/Bucharest, zecimale refuzate, nu rotunjite. L18: necunoscut ≠ 0 ≠ „nu se aplică” în toate setările. L19: o singură definiție a listelor
(`fn_ctc_pvla_optiuni`). L20: stările derivate din tranzițiile S0b. L23: citirile ecranului (sute de PV, mii de suduri) pe keyset. L21 / L22 / L10 /
L13 (regex ancorate în parser) / L24 / L25: la feliile de cod.

---

## 8. S4a — cum s-a implementat (migrarea `20270131a`, PR-BD + PR-ecran; 03.12.2026)

Deciziile owner-ului din 03.12.2026 (toate ca recomandarea din §4) intră ca **implicitele profilului Transgaz** (`ctc_pvla_reguli_implicite`): seria „A”
continuă (`serie_pvla = continua_serie_istorica`), montajul pe culoar ține loc de lansare până la 31.01.2026 doar cu confirmare pe fiecare PV
(`permis_pana_la`), patul pe fir și la lest (`F_si_L`), ciornele restanțelor le pregătește ERP-ul (`erp`), anunțul de 10 zile se verifică
(`verificat`); toleranța de lungime (§5.3) nu e decisă → „necunoscut”. În S4a o carte NU primea implicitele automat: CTC le salva ca prima versiune a
regulilor cărții (ecranul le propunea). **Din 20270204b (decizia owner-ului 04.12.2026, `docs/ctc/S0_SCHELET_CARTE.md` §6)** cărțile NOI deschise pe un
profil cu implicite primesc la creare regulile v1 din `ctc_pvla_reguli_implicite` (prin `fn_ctc_pvla_reguli_noua`, chemat din `fn_ctc_carte_creeaza`, cu
motivul „implicitele profilului <cod> v<n>”; doar cărțile cu proiect, fiindcă tabelul cere proiectul); pe cărțile existente ecranul le propune ca înainte.
Abaterile de la schița din §2, cu motivul:

* **Textele pe (lanț, fază, obiect)**, nu pe (fază, lanț): pe lanțul cu tub, curățarea / izolarea sudurilor tubului ≠ ale conductei (§2.1), deci obiectul
  face parte din cheie. Catalogul (`ctc_pvla_lanturi`) ține câte un rând pe pas, cu textele PROPUSE (modelul); textele cărții (`ctc_pvla_texte`) sunt
  versiuni cu fluxul D12: propune CTC-ul titular (rubrica S2b), confirmă RTE-ul titular (decizia HR, perioadă sigură), aprobă MP-ul / owner-ul
  (`fn_sud_drept 'scriere'`); rolurile la ziua de business, dintr-o singură funcție (`fn_ctc_pvla_titular` peste S9a `fn_ctc_titulari_interne`).
* **„P sondaj” și rândurile PCCVI propuse pe pasul de lanț**, nu pe fază: șanțul cere proiectantul prin sondaj doar la lest (4.26).
* **Programul pe coloane (decizia 5a) = tabel separat `ctc_pccvi_coloane`**, nu coloane noi pe `ctc_pccvi_randuri`: migrarea nu schimbă tabelul S0a
  (fără ALTER, fără schimbarea tipului rândului întors de RPC-urile S0a). Amprenta confirmării (`fn_ctc_pccvi_amprenta`) e înlocuită COMPATIBIL: un rând
  fără coloane are exact serializarea S0a (confirmările existente rămân „confirmat”, verificat în `$post$` pe fiecare carte), cu coloane ele intră în
  amprentă (o schimbare = „schimbat”). Coloanele se văd cu dreptul pe carte ȘI accesul la proiect (ca textele / regulile / legăturile; amprenta INVOKER e aceeași pentru orice cont care poate confirma).
* **Modelul PCCVI al Lotului 1** (varianta de execuție aprobată + avizul ISC; doar roluri) = `ctc_pccvi_model` pe profil; CTC îl preia în carte
  (`fn_ctc_pvla_pccvi_preia_model`: rânduri „extrase” + coloane; identificatorii existenți neatinși) și îl confirmă în „Schelet carte”. Granularitatea nu e
  scrisă în program → „necunoscut” (în afara probelor, din avizul ISC).
* **Derivarea lanțului unei subtraversări** (`fn_ctc_pvla_lant_subtraversare`) e scrisă pe listele S6 de tip / metodă, verificate la aplicare; nu cheamă
  funcții S6 la rulare (revenirea 20270130a rămâne posibilă după revenirea S4a).
* Tranzițiile textelor sunt perechi ORDONATE „din>în” (un tablou de tablouri în jsonb se compară fără ordine: `@>` ar fi permis respins → propus).
* **Accesul la proiect înaintea oricărui răspuns diferențiat** (review r1–r2): fiecare RPC verifică proiectul cărții imediat după dreptul pe carte, înaintea
  validărilor, a cheii de intenție și a reîncercării (proiect inaccesibil = același 42501 ca un id inexistent; o reîncercare după retragerea accesului
  nu mai întoarce rezultatul vechi), și reverifică dreptul pe carte + proiectul după revendicarea cheii (reîncercarea care a așteptat cheia unei cereri
  necomise) și după lock-ul cărții (retragerea cât cererea așteaptă) — probate cu sesiuni reale (`c_retry_drept`, `c_retry_acces`, `c_acces_retras`). Preluarea modelului scrie listele în forma
  canonică a salvării (salvarea identică imediat după preluare = 23505, amprenta neschimbată).
* **Reverificarea accesului la ORICE răspuns de după verificarea de la început (ÎNCADRAREA; review r10 P1, aceeași clasă ca 20270130b r6 —
  `docs/ctc/S0_ACCES_PROIECT.md` §3)**: în cele 6 RPC-uri de scriere `fn_ctc_pvla_*`, de imediat după verificarea de la început (dreptul pe carte + accesul la
  proiect) până la rezultat, corpul stă într-un bloc `BEGIN … EXCEPTION WHEN OTHERS`. O eroare de acolo se întoarce doar dacă dreptul și accesul sunt încă
  valabile **în momentul erorii** (deci după orice așteptare care a precedat-o); altfel 42501 cu mesajul generic al RPC-ului, fără nimic din starea cărții
  (scrierile blocului, inclusiv cheia, sunt deja anulate). **FINAL**: aceeași reverificare imediat înaintea rezultatului. Înaintea încadrării nu există
  nicio instrucțiune care așteaptă, scrie sau revendică o cheie; cartea verificată de handler nu se mai schimbă după (proba PGlite verifică structura din
  text, pe toate cele 26 de funcții ale migrării). `query_canceled` / `assert_failure` nu sunt prinse de `WHEN OTHERS` și nu poartă stare.

  | Funcția | Lock-urile / așteptările după verificarea de la început (în ordine) | Răspunsuri diferențiate posibile după ele | După lock: întâi |
  |---|---|---|---|
  | `fn_ctc_pvla_text_propune` | cheia (INSERT … ON CONFLICT); carte FOR UPDATE; configurație FOR SHARE; textele pasului FOR UPDATE; INSERT | CT409, carte fără proiect / fără configurație (23514), rolul CTC titular (42501), textul față de catalog (22023), „există deja o versiune în lucru” (23505) | reîncercare (drept + acces) / handler / FINAL |
  | `fn_ctc_pvla_text_decide` | cheia; carte FOR UPDATE; configurație FOR SHARE; versiunile textului FOR UPDATE; UPDATE | CT409, „textul s-a schimbat (acum …)” (40001), starea nepotrivită pasului (23514), rolul (42501) | reîncercare / handler / FINAL |
  | `fn_ctc_pvla_reguli_noua` | cheia; carte FOR UPDATE; configurație FOR SHARE; regulile cărții FOR UPDATE; UPDATE + INSERT | CT409, fără proiect / configurație (23514), „activă acum: vN” (40001), „identice cu versiunea activă N” (23505) | reîncercare / handler / FINAL |
  | `fn_ctc_pvla_pccvi_leaga` | cheia; carte FOR UPDATE; configurație FOR SHARE; rândul PCCVI FOR UPDATE; legăturile pasului FOR UPDATE; INSERT | CT409, fără proiect / configurație (23514), pas străin (22023), rândul altei cărți (23514), „legătura există deja” (23505) | reîncercare / handler / FINAL |
  | `fn_ctc_pvla_pccvi_retrage` | cheia; carte FOR UPDATE; legătura FOR UPDATE; UPDATE | CT409, „deja retrasă” (23514) | reîncercare / handler / FINAL |
  | `fn_ctc_pvla_pccvi_preia_model` | cheia; carte FOR UPDATE; configurație FOR SHARE; rândurile PCCVI FOR UPDATE; INSERT-uri | CT409, fără proiect / configurație / model (23514) | reîncercare / handler / FINAL |

  Celelalte funcții ale 20270131a: `fn_ctc_pccvi_coloane_salveaza` (al 7-lea RPC cu cheie) primește aceeași încadrare în 20270201a (corpul ei de aici e
  premisa VERBATIM a acelei migrări; cele două se livrează una după alta); `fn_ctc_pvla_rolurile_mele` doar citește, fără lock și fără cheie (nu are ce
  aștepta); `fn_ctc_pvla_intentie` / `fn_ctc_pvla_titular` sunt interne (fără EXECUTE pentru client; eroarea cheii trece prin handlerul RPC-ului care o
  cheamă); cele 6 trigger-e rulează în instrucțiunile RPC-urilor (clientul nu are drept de scriere pe tabele); listele / validatoarele / `fn_ctc_pvla_text_problema`
  / amprenta PCCVI nu așteaptă și nu scriu. Probe: dry-run `t_in_timpul` (pe fiecare din cele 6: cheia CT409, răspunsul de după lock, cererea care ar reuși =
  exact 42501 generic, nimic scris; martori), concurență `c_cheie_retras` / `c_stare_retras` (sesiuni reale), PGlite (12 mutanți: fără handler / fără FINAL).

Ce cere din `20270130a`: aplicarea exactă (detaliul celor 9 funcții S6 = blocul DETALII al revenirii ei; coloana `planse`) — inventarul funcțiilor
`fn_ctc_` al S4a le cunoaște după nume și derivarea lanțului e scrisă pe listele S6. Nimic S6 nu se schimbă.

Ce cere din `20270130b` (accesul la proiectul cărții în RPC-urile S0a / S0b, `docs/ctc/S0_ACCES_PROIECT.md`): rândul PCCVI și confirmarea PCCVI cu
corpurile 20270130b (amprentele din `$pre$`). Ordinea livrării: 20270130a → 20270130b → 20270131a; revenirea: 20270131a întâi, apoi 20270130b.

---

## 9. S4b — cum s-a implementat (migrarea `20270205a`, PR-BD + PR-ecran; 05.12.2026)

Felia S4b din §5 rândul 3. Numele `20270205a` (numele `20270203a` / `20270204a` / `20270204b` sunt luate de alte PR-uri: Izometrie clasele de locație, Izometrie
inventar, CTC implicitele profilului). **Ordinea de aplicare (decizia coordonatorului, 06.12.2026, varianta A)**: `20270205a` se aplică **a treia**, peste
`20270202a` + `20270204b` (implicitele profilului, aplicată pe producție 05.12.2026) + `20270206a` (implicitele v2 + unicitatea checklist-ului, PR-BD separat, se
aplică înaintea ei). Motivul: fiecare migrare CTC cere în `$pre$` lista EXACTĂ a funcțiilor `fn_ctc_%` existente și refuză orice funcție necunoscută → a doua
aplicată trebuie să cunoască funcțiile primei. În forma de aici lista `v_straine` (migrare `$pre$` / `$post$`, preview) are **122** de nume = cele 116 de după
`20270201a` + cele 5 ale `20270204b` (`fn_ctc_carte_creare_drept`, `fn_ctc_implicite_refuz`, `fn_ctc_carte_intentie_garda`, `fn_ctc_carte_intentie`,
`fn_ctc_carte_creeaza`) + `fn_ctc_checklist_completeaza` (`20270206a`); cele 6 sunt și în `AMPRENTE DEPENDINTE` cu corpurile livrate (`fn_ctc_carte_creeaza` = corpul
`20270206a`), deci `20270205a` refuză în `$pre$` dacă `20270204b` sau `20270206a` lipsesc ori au alt corp — fără să le cheme sau să le atingă. PR-BD S4b conține
ambele migrări (merge al branch-urilor lor, fără rebase); revenirile `20270206a` / `20270204b` se pot rula DOAR după revenirea `20270205a` (listele lor exacte nu
cunosc cele 46 de funcții S4b). Fișierul migrării e **generat** (`scripts/pglite/genereaza_20270205a.cjs`: șabloanele
`supabase/tests/20270205a_*.sablon` + corpurile S0b aplicate cu blocuri inserate + ambalajele); proba locală `scripts/pglite/test_ctc_pvla_registru_local.mjs`
(lanțul real S0a → S0b → S9a → S6 → S6+ → 20270130b → S4a → 20270201a → 20270204b → 20270206a prin pașii runnerului, apoi 20270205a; refuzurile „stratul lipsă”
pentru fiecare dintre ele); dry-run-ul de pe clonă
`supabase/tests/20270205a_ctc_pvla_registru_dryrun.sql`; concurența `…_concurenta.sh`; preview-ul `…_preview.sql`; lista obiectelor L15 `…l15.obiecte.tsv`.

**Extinderile S0b (§2.9), toate patru**, pe funcții aplicate, corpurile 20270123a / 20270130b VERBATIM + blocuri `-- >>> 20270205a … -- <<< 20270205a`
(rândurile înlocuite păstrate în comentariu; proba verifică „fără blocuri = aplicat, octet cu octet”):

* **(a)** `ctc_registru_documente_forma_ck` acceptă la `import_istoric` serie / număr tipărit / număr canonic toate NULL; `fn_ctc_registru_import_istoric_intern(…, p_carte, p_roluri_extra)`
  primește cartea și seria opțională. Preflight pe date: toate rândurile existente trec CHECK-ul nou.
* **(b)** tabel nou `ctc_registru_serii_continuare` (seria emiterilor noi ↔ seria istorică continuată, forma canonică confirmată din lista albă `cifre_A`, sufixul tipărit,
  ultimul număr de pe hârtie) — NU coloane noi pe `ctc_registru_serii` (fără ALTER pe tabelul aplicat). `fn_ctc_pvla_serie_pornire` (CTC titular, o dată, sub advisory-ul
  alocării, cât seria e la 0 și fără documente, ≥ max(componenta istorică), acte istorice cu formă necunoscută = blocaj; cere regula `serie_pvla = continua_serie_istorica`
  și politica `serie_comuna_proiect_volum` pentru PVLA). `fn_ctc_registru_serie_garda` = corpul 20270123a + saltul confirmat 0 → ultimul de pe hârtie.
  `fn_ctc_registru_componenta` / `fn_ctc_registru_numar_afisat` (O definiție: „721A”). Trigger NOU pe `ctc_registru_documente` (`fn_ctc_pvla_serie_continuare_garda`):
  coliziunea nou ↔ istoric în ambele sensuri; importul pe o serie istorică ia advisory-ul alocării înaintea verificării (pornirea ↔ importul nu se încrucișează).
* **(c)** `fn_ctc_registru_versiune_noua_intern(…, p_roluri_extra)` recalculează rolurile versiunii noi (NULL = copiate, ca azi); importul la fel. Amprentele cheilor
  de intenție păstrează formula veche când parametrii noi sunt NULL (cheile vechi rămân valabile).
* **(d)** `fn_ctc_registru_emite / _tipareste / _versiune_noua / _import_istoric` = AMBALAJE (aceeași semnătură, aceleași drepturi): dreptul + accesul → ÎNCADRARE →
  `pozitii_ruta_s4` (`fn_ctc_registru_optiuni`, O definiție) = 23514 „din fila PVLA” → funcția internă → FINAL → handler. Preflight în `$stare$`: niciun document
  PVLA viu în registru (altfel refuz cu lista id / carte / stare; rezolvarea = anulare prin S0b, decizia owner-ului).

**Obiectele S4b**: `ctc_pvla` (PV-ul; stări `ciorna → verificata → tiparita` / `abandonata`; `profil_validare` emitere / corectura_import / import_istoric; conținutul
în coloane, nu jsonb opac; `proiect_nr` adăugat ca rubrică a formularului), `ctc_pvla_suduri`, `ctc_pvla_interpretari`, `ctc_pvla_anexe`, `ctc_pvla_pachete`,
`ctc_carte_semnatari_externi`, `ctc_pvla_bife_externe`, `ctc_pvla_artefacte`, `ctc_pvla_sabloane` (D12 ca textele), zona de import (`ctc_pvla_import_surse` / `_randuri`),
`ctc_pvla_registru_intentii` (tabel propriu: lista operațiilor S4a din `fn_ctc_pvla_optiuni` nu se atinge). Politicile de citire = `fn_ctc_carte_citire(carte_id)` (20270201a).
Listele S4b într-o singură definiție: `fn_ctc_pvla_registru_optiuni()`.

**RPC-urile (24, EXECUTE doar `authenticated`)**: ciornă (`fn_ctc_pvla_ciorna_salveaza` — antet + suduri într-un RPC, CAS, `p_date` doar cu cheile din `campuri_ciorna`;
`_abandoneaza`), `fn_ctc_pvla_verifica` (CTC titular; §2.7 / §2.8 / §3.4), `fn_ctc_pvla_tipareste`, pachetul (`_creeaza`, `_membru`, `_tipareste`, `_abandoneaza`),
`fn_ctc_pvla_corectura_deschide` (numele `corectura`, nu `corectie`: detectorul porților Izometrie tratează `_corectie_` ca nume al perimetrului lui), `fn_ctc_pvla_interpretare_confirma`,
anexe, semnatari externi (advisory exclusiv la scriere / partajat la verificare și tipărire), `fn_ctc_pvla_bifa_externa_asociaza`, șabloane (`_propune` / `_decide`),
`fn_ctc_pvla_artefact_inregistreaza`, `fn_ctc_pvla_serie_pornire`, importul (`_sursa`, `_rand`, `_decide`, `_promoveaza`, `_reconciliaza`). Fiecare: dreptul de scriere
pe carte + accesul la proiect ÎNAINTEA oricărui răspuns diferențiat (`fn_ctc_pvla_reg_acces`: NULL / inexistent / nepermis = același 42501) → ÎNCADRARE → cheia (CT409;
reîncercarea reverifică) → lock-uri în ordinea §2.6 → FINAL → rezultat. `fn_ctc_pvla_sablon_decide` verifică citirea + rolul D12 (RTE / MP pot fi fără scriere CTC).

**Tipărirea** (`fn_ctc_pvla_reg_tipareste_intern`, sub lock-urile apelantului): recalculează amprenta canonică (`fn_ctc_pvla_reg_valideaza`, aceeași funcție ca la
verificare; 40001 la diferență) → `fn_ctc_registru_emite_intern` (poziția după volum: `conducta` → `p2_pvla`, altfel `c_pvla`; `p_roluri_extra = {proiectant}` la
`a_participat`) sau `fn_ctc_registru_versiune_noua_intern` la corectură (rolurile recalculate) → manifestul imuabil: numărul afișat, `campuri` (rubricile din
`src/ctc/pvlaDocx.js`, fiecare cu exact o formă: valoare / text_act / necompletat_formular după profil) și `semnatari` (`{ rol: { nume, prenume } }` + proiectantul cu
participarea). Cheia S0b derivată determinist: `md5(cheie:id)::uuid`. Pachetul: PV-urile în ordinea `(ordinea pasului în lanț, id)`, seria ținută până la COMMIT.
Funcțiile DEFINER `fn_ctc_pvla_ciorna_salveaza` și `fn_ctc_pvla_interpretare_confirma` CITESC `izo_suduri` (L09, fără FK) → migrarea și revenirea fac **ritualul
porților Izometrie** (garda PRE, cele 5 ștampile calculate, garda POST), ca S9a.

**Reparațiile din review (Jakarinos, runda 1 pe PR-BD, 05.12.2026)**: subtraversarea unei ciorne e verificată pe cartea PV-ului la salvare (altă carte / inexistentă =
același 42501 generic, fără oracol); la tipărirea unei corecturi documentul vechi se blochează `FOR UPDATE` ÎNAINTEA validării finale (interpretările reconfirmate nu se
mai pot înlocui între validare și copiere; scenariul de concurență `c_interp_vs_tip`); corectura unui act importat se tipărește cu identitatea istorică (numărul tipărit
al actului; fără număr = rubrica „nr” necompletată), nu refuză; un câmp de identitate NULL în act (lanț / obiect / subtraversare) se completează doar din interpretarea
`lant_obiect` / `subtraversare` confirmată și reconfirmată pe ciornă, cu aceeași valoare (§2.4.1); cheile JSON lipsă se compară cu `IS DISTINCT FROM` (un segment `{}`
sau o sudură fără `sudura_id` = refuz, nu omis); grosimile se redau cu `trim_scale` („10”, nu „1”); artefactul unui pachet cu două variante de șablon acoperă exact
PV-urile manifestului tipărite cu șablonul lui (două fișiere); JSON `null` pe câmpurile opționale = NULL SQL (câmp șters), un scalar în loc de obiect = 22023;
reconcilierea compară numerele de ordine / paginile în forma canonică (întreg, regex ancorat) — „1”, „01”, „3” pe numitorul 3 = refuz; rectificarea de transcriere
se deschide direct (CHECK-ul cere dovada abia de la „verificată”, iar verificarea o refuză fără dovadă); abandonul ciornei refuză versiunea citită NULL; o sursă
reconciliată e înghețată (nici „varianta → confirmat”, lock pe sursă înaintea ancorei, ca la reconciliere); revenirea verifică politicile (expresia deparsată, rolul,
comanda) și trigger-ele (funcția, tipul, activ, fără WHEN / argumente) EXACT, nu doar numărul lor.
**Runda 2**: validarea semantică a unei interpretări e O funcție (`fn_ctc_pvla_reg_interpretare_valida`), chemată la confirmare ȘI la reconfirmarea pe o corectură,
față de conținutul CORECTAT (o interpretare care contrazice sectorul rectificat nu trece pe versiunea nouă); dublura identică cere aceeași unitate; reconcilierea
unui scan cere ca fiecare act promovat să aibă pagini „parte_din_document” contigue; pagina unui artefact = întreg pozitiv, fără repetări; lista trigger-elor
S4b se compară EXACT (tabel, nume, funcție, tip) în postcondiții și în revenire; scriptul de concurență numără funcțiile noi ca „cele din afara listei exacte `v_straine`
extrase din migrare” (runda 5, 06.12: „totalul minus 122” era greșit — scheletele nu aduc toate funcțiile producției, deci totalul nu e numitor), nu
mai folosește SAVEPOINT la proba revenirii (ar fi eliberat lock-urile probate) și are scenariul `c_reconc_vs_decide`. **Runda 3**: proba `c_rev_rollback`
ține DOAR lock-urile revenirii (liniile ei LOCK TABLE, extrase din fișier) într-o tranzacție validă — o tranzacție abandonată de o eroare își eliberează
lock-urile, deci refuzul pe date nu poate servi drept „lock ținut”; refuzul pe date se probează separat.
**Proba pe clona 176 (06.12.2026, chat)**: aplicarea a trecut (1999 ms, starea așteptată), dar dry-run-ul a picat la fixturi: sudura „dosar” a proiectului
sintetic era scrisă FĂRĂ rândul ei de import, iar `izo_suduri_dosar_ck` (20270117a, aplicată pe producție) o refuză; scheletul PGlite S9a avea coloana `sursa` fără
CHECK-ul perechii, deci proba nu vedea defectul. Reparația: fixturile din dry-run, din scriptul de concurență și din proba PGlite scriu întâi rândul din
`izo_dosar_importuri` (ca proprietarul, ca dry-run-ul S9a care a trecut pe producție), apoi sudura cu `dosar_import_id`; scheletul suplimentar
`supabase/tests/20270205a_ctc_pvla_registru_schelet.sql` aduce `izo_suduri` la forma 20270117a cu blocurile migrării VERBATIM (`fn_izo_sudura_sursa`,
`izo_dosar_importuri`, coloanele + CHECK-ul, garda `a1_izo_suduri_dosar`; paritate textuală în probă) — 20270117a însăși nu se poate aplica pe baza CTC
(`$pre$` cere lanțul E4b întreg) — iar proba are martorul defectului (fixtura veche = 23514 `izo_suduri_dosar_ck`). Celelalte tabele ale fixturilor
(`ctc_*`, `hr_decizii*`) vin din migrările reale ale lanțului sau din blocuri verbatim 20261018a; cele dinaintea sudurii trecuseră pe clonă.

**Ce rămâne în afara S4b** (feliile următoare): generarea DOCX din manifest în ecran și încărcarea în `ctc-documente` (S4c), parserul „la SL” + ecranul de import
(S4d), `fn_ctc_pvla_semnatari_verifica` și raportul de acoperire (S4e). Ecranul S4b (PR separat): fila „📝 PVLA” — lista PV-urilor cărții, ciorna, verificarea,
tipărirea (manifestul), pornirea seriei, semnatarii externi, șabloanele; cu controlerul S4a parametrizat (operații / prefix / argumente).
