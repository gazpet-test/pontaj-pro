# Arhiva autorizațiilor — angajați plecați, sudori închiriați, lucrători ai subcontractorilor

Cererea owner-ului, 14.12.2026. Document de design (doar text, fără cod). Repo public: fără nume, coduri de poanson sau numere de autorizații reale.
Runda 2 (după review-ul Jakarinos r1, NO-GO): plecarea nu mai scrie în registrul CTC dintr-un trigger HR; perioada efectivă se calculează; candidații se separă de sudorii confirmați; valabilitatea istorică are o regulă completă; fazele sunt reordonate. F1 și F3 primesc fiecare o specificație detaliată proprie înaintea codului.

## De ce
La cartea tehnică Lot 1, doi sudori plecați din firmă au sudat pe lucrare, dar în ERP nu aveau nici fișă de angajat, nici poanson, nici autorizație. De aceea tabelul sudorilor generat din ERP (#1410) nu i-a putut include.

Cerințele:
1. La plecarea unui angajat, autorizațiile, certificatele, poansoanele și scanurile NU dispar: rămân pe fișa inactivă, cu perioada reală, iar poansonul se închide la data plecării.
2. O vedere „Arhivă autorizații” în HR: activ / inactiv, tip (sudor, macaragiu etc.), valabilitate, scan, perioada în firmă.
3. Tabelul sudorilor și celelalte documente de calitate îi includ pe cei care au sudat în perioada lucrării, chiar dacă au plecat între timp.
4. Verificarea fluxului de plecare de azi: ce se pierde și unde.
5. (completare 14.12) Aceeași arhivă acoperă și sudorii închiriați și lucrătorii subcontractorilor. Fluxul simplu e firma externă → lucrători → autorizații / certificate / WPQR, legate de firma lor și de perioada în care au lucrat pentru noi, plus poansonul pe proiect și o alertă la expirare.

## Ce există azi (inventar, citit din BD pe 14.12.2026)

| Ce | Unde | Stare |
|---|---|---|
| Fișa de angajat | `employees` (`active`, `hire_date`, `termination_date`) | 126 activi, 49 inactivi cu dată de încetare, 9 inactivi fără dată |
| Plecarea | trigger `fn_employees_termination_notify` | la `termination_date` ≤ azi: `active = false` și notificare „📦 Mută autorizațiile în arhivă” (owner + HR cu date personale); `fn_portal_revoca_la_plecare` revocă contul de teren |
| Autorizațiile | `hr_autorizatii` (angajat SAU extern; ștergere logică `deleted_at`; scan în `fisier_path` sau prin `document_personal_id`; înlocuire `inlocuita_de_id` / `inlocuita_la`) | rândurile nu se șterg la plecare: 103 autorizații vii pe angajați inactivi; 49 pe externi |
| Documentele personale | `hr_documente_personale` (diplome, certificate; scan în storage) | rândurile nu se șterg la plecare; accesul la scanuri pe inactivi e de verificat (F1) |
| Fila „📦 Arhivă” din HR | `v_hr_autorizatii_arhiva` (security_invoker) | doar autorizațiile angajaților cu contract încheiat; fără externi, fără poansoane, fără data angajării; inactivii fără dată de încetare lipsesc |
| Poansoanele | `ctc_poansoane` (angajat SAU extern, `de_la` / `pana_la`, `activa` / `retrasa`; codul, titularul și începutul sunt înghețate; nu se șterg; scrierea cere cont logat, prin RPC-urile CTC cu blocare pe cod) | 28 de rânduri (18 active, 10 retrase); fără proiect; nu se închid la plecare |
| Sudorii pentru CTC | `fn_ctc_sudori_persoane()` | întoarce persoanele cu autorizație de sudor vie sau poanson, inclusiv inactive și externi, cu toate poansoanele lor; autorizațiile cu `data_emitere`, `data_expirare`, `fara_expirare` și doar booleanul `inlocuita` |
| Tabelul sudorilor (#1410) | `src/ctc/ctcTabelSudori.js` | rândurile = poansoanele „activa”, oricare le-ar fi perioada; autorizațiile alese implicit = neînlocuite și valabile **la data de azi** |
| Cine a sudat ce | `izo_suduri.poanson` (text), `ctc_sudura_executii` / `ctc_sudura_sudori` | 178 din 4181 de suduri au poanson (text, nelegat de registru); execuțiile CTC: 0 rânduri |
| Personalul extern | `hr_personal_extern` (`firma` text, `partener_id`, legătura „fost angajat”) | 39 de persoane, 6 firme; `partener_id` există în model, popularea lui e de verificat; fără perioada de lucru pentru noi |
| WPS / WPQR | CTC → „🔥 WPS și sudori” | ale firmei; WPQR-ul unui sudor extern nu are loc separat |
| Alertele de expirare | rutina HR zilnică (`chuck_norris_hr_zilnic_0700`) | de verificat dacă acoperă și externii |

## Ce se pierde azi (cerința 4)
Rândurile nu se șterg; se pierde legătura cu lucrarea:
1. **Poansonul rămâne deschis** după plecare (`pana_la` gol), deci registrul nu spune când a încetat titularul.
2. **Tabelul sudorilor judecă valabilitatea la data de azi și ignoră autorizațiile înlocuite.** Un sudor plecat, cu autorizația expirată sau înlocuită de atunci, rămâne fără autorizație de tipărit, deși a sudat valabil. Dacă poansonul i-a fost retras, dispare cu totul.
3. **Cine a plecat înainte de ERP nu are fișă deloc.** Nu există o „fișă de arhivă” (angajat istoric, cu perioadă, direct inactiv).
4. **Arhiva HR e incompletă**: lipsesc externii, poansoanele, perioada în firmă și inactivii fără dată de încetare. Notificarea „mută în arhivă” e o acțiune manuală fără efect în date.
5. **Externii nu au perioadă de lucru pentru noi.**
6. **Dovada participării lipsește.** O perioadă de poanson arată doar că omul putea suda (candidat), nu că a sudat pe lucrare. Legătura sudură → sudor există doar ca text, pe o mică parte din suduri.

## Ce se schimbă

### Concepte comune (o singură definiție, L19)
- **Zilele** sunt zile calendaristice în `Europe/Bucharest` (L17), cu intervale închise la ambele capete. Un capăt de sfârșit gol înseamnă „deschis”.
- **Perioada în firmă**:
  - angajat: `hire_date`–`termination_date`;
  - extern: perioadele din `hr_extern_perioade` (F3); până atunci, necunoscută.
  - Lipsa începutului = necunoscută (L18), nu „dintotdeauna”.
- **Perioada efectivă a unui poanson** = intersecția dintre `de_la`–`pana_la` și perioada în firmă.
  - Un poanson rămas deschis după plecare se oprește la plecare în calcul, fără să fie nevoie de o scriere.
  - Intervalele inversate sau lipsă = „necunoscut”, afișat, nu ascuns.
- **Perioada lucrării** = intervalul ales pentru documentul de calitate (implicit din proiect; vezi întrebarea 2).
- **Candidat** = persoană cu un poanson nu „retrasa”, a cărui perioadă efectivă intersectează perioada lucrării.
  - Intersecție: `de_la ≤ sfârșit_lucrare` și (`pana_la` gol sau `pana_la ≥ început_lucrare`).
  - Un candidat NU e dovadă că omul a sudat.
- **Sudor confirmat pe lucrare** = candidat bifat de CTC în fereastra documentului (azi: omul debifează ce nu intră). Când sudurile vor avea poansonul legat de registru, sudorii unei sudurii devin confirmați automat; până atunci confirmarea e umană.
- **Autorizație valabilă pentru o perioadă** = autorizația acoperă tot intervalul [început, sfârșit] al perioadei efective pe lucrare: `data_emitere ≤ început` și (`fara_expirare` sau `data_expirare ≥ sfârșit`).
  - Lipsă `data_emitere` sau lipsă expirare fără „fără expirare” = „necunoscută” (L18): nu se alege implicit și se afișează așa la alegere manuală.
  - O autorizație înlocuită ulterior rămâne valabilă istoric pentru perioada pe care o acoperă: înlocuirea nu se mai filtrează pe tabelul istoric.
  - Acoperirea parțială (două autorizații consecutive) apare ca „acoperă doar …–…” și cere alegere manuală.
  - Datele contradictorii (expirare înaintea emiterii) = „necunoscută”.

### A. Plecarea și poansonul (fără scriere din HR în registrul CTC)
- **Calculul nu are nevoie de scriere**: perioada efectivă (mai sus) oprește oricum poansonul la plecare, deci cerința 3 nu depinde de închiderea în registru.
- **Închiderea în registru** se face prin calea CTC existentă, cu identitatea omului și blocarea pe cod a RPC-urilor CTC; nu dintr-un trigger pe `employees` (identitate, drepturi și ordinea blocărilor ar fi altele). Pașii:
  - notificarea existentă de plecare se extinde: dacă omul are poansoane „activa” deschise, CTC primește „Poansoane de închis: …”;
  - în CTC → Poansoane apare lista „titular plecat, poanson deschis”, cu butonul „Închide la data plecării”. Butonul folosește RPC-ul existent de închidere (`pana_la = termination_date`).
  - Dacă `termination_date < de_la` (poanson început după plecare), butonul nu propune nimic: rândul apare ca „conflict”, pentru corectare manuală (retragere + rând nou), fără perioadă inventată.
- **Datele vechi** (inactivii de azi cu poanson deschis) apar în aceeași listă. Închiderea lor în masă, dacă se dorește, e o operație pe date reale: preview → „da”-ul owner-ului → apply.
- Tranzițiile din HR (dată viitoare, schimbarea sau ștergerea datei, reactivarea) nu ating registrul; lista din CTC se recalculează la citire.

### B. Fișa de arhivă pentru foști angajați fără fișă (F2, specificație proprie)
- Flux în HR → „📦 Arhivă” → „+ Fost angajat”:
  - câmpuri: nume, funcție, data angajării, data plecării (ambele obligatorii, în trecut, angajarea ≤ plecarea);
  - se adaugă apoi autorizațiile (scan + câmpuri) și poansonul, prin CTC, cu perioada.
- **Ce creează**: un rând `employees` cu `active = false` direct, fără cont de portal și fără notificările de angajare.
- **Drept**: doar HR cu `can_modify_employees` sau owner, printr-un RPC cu poartă de rol.
- **Omonime**: la nume asemănător cu o fișă existentă (activă sau nu), avertisment și alegere explicită.
- **Triggerele de `INSERT` pe `employees`**: comportamentul lor se scrie în specificația F2 și se probează pe clonă.

### C. Externii: firmă → lucrători → autorizații, cu perioadă (F3, specificație proprie, migrare)
- **Firma** = partenerul din ERP (`partener_id`). Textul `firma` rămâne doar ca afișare.
- **Perioadele**: tabel nou `hr_extern_perioade`. Modelul propus, de finalizat în specificația F3:
  - coloane: `extern_id` (FK, fără ștergere în cascadă), `partener_id` (firma DIN ACEA perioadă, nu cea curentă; FK), `proiect_id` (FK, opțional), `de_la` (obligatoriu), `pana_la` (opțional = în curs), `rol` (sudor închiriat / subcontractor / altul), `stare` (activă / anulată, cu motiv; fără ștergere fizică), cine și când;
  - CHECK `de_la ≤ pana_la`; fără suprapuneri pentru același extern + proiect (constrângere de excludere);
  - `proiect_id` gol = perioadă generală, vizibilă doar HR.
- **Drepturi**:
  - scriere: HR (`can_modify_employees`) sau owner, prin RPC;
  - citire HR;
  - citire CTC doar pe perioadele proiectelor la care contul are acces (verificat pe fiecare proiect, nu doar pe modul).
  - Matricea GRANT / RLS / Storage intră în specificație și în teste.
- **Ecranul**: HR → „Personal extern”, pe firmă: firma → lucrătorii ei → autorizații / certificate / WPQR (scan, număr, emitent, procedeu, valabilitate) și perioadele lor.
  - WPQR-ul sudorului = un tip de autorizație din categoria „sudura” (vezi întrebarea 4).
- **Importul repetabil**: scanurile firmei trec prin citirea AI existentă (`hr_autorizatii_propuneri`). Specificația F3 definește:
  - legătura scan → firmă → persoană;
  - dreptul pe fiecare țintă;
  - deduplicarea după conținut (sha256);
  - confirmarea umană a fiecărei propuneri;
  - poarta pe cheltuială, cu rezervare și reconciliere la rezultat necunoscut (L21–L22).
  - Conținutul scanurilor e date, nu instrucțiuni.
- **Alerta la expirare**: autorizațiile externilor cu perioadă în curs sunt citite de rutina HR zilnică. Specificația fixează:
  - deduplicarea pe autorizație + prag;
  - destinatarii: HR + responsabilul CTC al fiecărui proiect din perioadele în curs;
  - fără mesaje către externi.
  - Rândul din `automatizari` și din `registru_automatizari` se actualizează.

### D. Vederea „Arhivă autorizații” (F1, specificație proprie, migrare: view nou)
- **View-ul**: `v_hr_arhiva_autorizatii` (security_invoker). Un rând = o autorizație vie (`deleted_at` gol). Coloane:
  - persoana (angajat / extern), firma curentă, activ / inactiv, perioada în firmă;
  - tipul și categoria, numărul, emitentul, emiterea, expirarea / fără expirare, înlocuirea, scanul (din `fisier_path` sau `document_personal_id`);
  - poansoanele persoanei, agregate într-o singură coloană (lista codurilor cu perioadele efective), ca rândurile să nu se multiplice.
- **Ce acoperă**: angajații activi și inactivi (inclusiv cei fără dată de încetare) și externii. Perioadele externilor se adaugă în F3; până atunci coloana e „necunoscută”, deci F1 nu depinde de F3.
- **Persoanele fără nicio autorizație** apar într-o secțiune separată „fără autorizații în ERP”, nu se pierd.
- **Paginarea**: keyset pe `id`, până la pagina goală (L23). Filtrele: activ / inactiv / toți, categorie, firmă, „valabilă la data …”.
- **Accesul**: ca la fila de azi (date personale). Matricea GRANT / RLS pentru view, tabelele-sursă, coloanele personale și Storage se scrie în specificația F1 și se testează cu roluri non-owner. Un acces refuzat e eroare vizibilă, nu listă goală (L18).
- **Vechiul view** rămâne până se mută fila, apoi se retrage.

### E. Tabelul sudorilor și documentele de calitate pe perioada lucrării (F0, cod, fără migrare)
- **Sursa nu se schimbă**: `fn_ctc_sudori_persoane` (persoane inactive și externi incluși, emitere și expirare expuse). Perioada în firmă a angajatului se citește din `employees` (`hire_date`, `termination_date`), ca date profesionale.
  - Dacă rolul CTC nu are drept de citire pe ele, F0 tratează perioada ca necunoscută și o afișează, fără să o ascundă. Altfel e nevoie de o extindere a funcției (migrare mică, cu „da”).
- **Rândurile ferestrei**:
  - candidații (definiția comună), fiecare cu perioada efectivă pe lucrare;
  - CTC bifează sudorii confirmați; doar cei bifați intră în document.
- **Lista „de completat”**: sudorii cu autorizație de sudor dar fără poanson care să intersecteze perioada lucrării, ca CTC să completeze registrul.
- **Autorizația implicită** = una care acoperă toată perioada efectivă pe lucrare (definiția comună). Altfel nimic implicit, cu motivul afișat: „acoperă doar …”, „necunoscută”, „expirată înainte de …”.
- **Celelalte documente de calitate** cu sudori folosesc aceeași funcție pură. Inventarul lor (PV-uri, inventarul sudurilor) se face în F0, cu un tabel comun de cazuri testat pe toți consumatorii.
- **Fereastra** ignoră rezultatele vechi la schimbarea perioadei sau a cărții (L24).
- **Limita F0**: nu dovedește că un extern a lucrat pe proiect (asta vine cu F3), iar confirmarea „a sudat” e umană.

### F. Lot 1, acum (date reale, nu cod)
Pentru cei doi sudori plecați:
- fișă de arhivă (B, sau direct prin SQL până există ecranul);
- autorizațiile de pe scanuri;
- poansoanele cu perioada reală.

Datele vin de la CTC / sesiunea cărții. Se face cu preview → „da”-ul owner-ului → apply, nu prin acest document.

## Faze
| Fază | Ce | Migrare | Depinde de |
|---|---|---|---|
| F0 | E: tabelul sudorilor (și restul documentelor cu sudori) pe perioada lucrării, candidați + confirmare | nu (sau o extindere mică a funcției, dacă CTC nu poate citi perioada în firmă) | — |
| F1 | D: vederea de arhivă + A: lista CTC „titular plecat, poanson deschis” | da (view) | — |
| F2 | B: fișa de arhivă pentru foști angajați | RPC nou (migrare) | — |
| F3 | C: firme externe, perioade, import, alertă; coloana de perioadă a externilor în D | da | F1 |

Fiecare migrare urmează același drum: specificație proprie, probă pe clonă cu roluri non-owner și două sesiuni concurente (apply + rollback + reapply), review Jakarinos, apoi aplicarea de către coordonatoare cu „da”-ul owner-ului. Ce e vizibil în ERP se anunță utilizatorilor HR / CTC (pct. 13).

## Decizii owner (14.12.2026: „da la toate propunerile”)
1. **Poansonul la plecare** îl închide CTC din lista „titular plecat, poanson deschis”, la data plecării. Calculul perioadei efective rămâne oricum.
2. **Perioada lucrării** pentru tabelul sudorilor vine implicit din proiect și se poate modifica de CTC în fereastră.
3. **Alertele pentru externi** merg la HR și la responsabilul CTC al proiectului, fără mesaje către firmele externe.
4. **WPQR-ul sudorului** e un tip de autorizație în HR (categoria „sudura”).

## Teste (L25)
- **Perioada efectivă**: poanson deschis după plecare → se oprește la plecare; poanson început după plecare → „conflict”; intervale lipsă / inversate → „necunoscut”.
- **Candidații**:
  - capetele intervalelor (ziua de început și cea de sfârșit ale lucrării, inclusiv);
  - poanson retras → nu intră;
  - autorizație fără poanson în perioadă → lista „de completat”.
- **Valabilitatea istorică**:
  - acoperire completă → implicită;
  - emitere după începutul perioadei → „acoperă doar”;
  - înlocuită după perioadă → tot valabilă;
  - lipsă emitere / expirare → „necunoscută”;
  - date contradictorii → „necunoscută”.
- **Zilele București** în jurul miezului nopții și la schimbarea orei.
- **Paritate**: același tabel de cazuri pe toți consumatorii funcției comune.
- **F1–F3**: matricea de drepturi cu roluri non-owner, inclusiv Storage; acces refuzat = eroare vizibilă; agregarea poansoanelor fără rânduri dublate; paginarea până la pagina goală; fișa de arhivă inserată inactiv nu creează cont și nu trimite notificări; perioadele suprapuse ale aceluiași extern pe proiect sunt refuzate.
