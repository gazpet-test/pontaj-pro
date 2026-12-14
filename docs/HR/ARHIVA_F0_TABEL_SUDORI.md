# F0 — Tabelul sudorilor pe perioada lucrării (specificație)

Faza F0 din `docs/hr/ARHIVA_AUTORIZATII.md`: doar cod (fără migrare, fără RPC, fără drepturi noi). Răspunde condițiilor puse de review-ul Jakarinos pentru F0. Deciziile owner-ului (14.12.2026) sunt în documentul de ansamblu, cele mai relevante fiind:
- (2) perioada lucrării vine implicit din proiect și se poate modifica;
- (4) WPQR-ul sudorului e un tip de autorizație.

Repo public: fără nume, coduri de poanson sau numere de autorizații reale; testele folosesc date sintetice.

## Consumatori (inventar)
Regula „sudori pe perioada lucrării” e folosită azi doar de generatorul „Tabel sudori autorizați”:
- fereastra: `CtcGenerareTabelSudori.jsx`;
- logica: `ctcTabelSudori.js`;
- PDF-ul: `ctcTabelSudoriPdf.js`.

`CtcWpsSudori.jsx` afișează registrul (poansoane, autorizații), dar nu alege sudori pentru un document, deci nu se schimbă.

Regula nouă stă într-un modul pur nou, `src/ctc/ctcSudoriPerioada.js` (L19). Orice document de calitate viitor care listează sudori îl folosește pe acesta, iar tabelul comun de cazuri din teste se rulează pe fiecare consumator.

## Surse (toate deja accesibile rolului CTC)
- **`fn_ctc_sudori_persoane()`**, neschimbată (rezultat nepaginat; dacă numărul de rânduri atinge plafonul serverului = eroare vizibilă, chiar dacă verificarea separată a poansoanelor coincide; altfel s-ar putea pierde persoanele care au doar autorizații, din lista „de completat”, L23):
  - persoanele, inclusiv inactive și externe;
  - autorizațiile de sudor vii, cu `data_emitere`, `data_expirare`, `fara_expirare` și `inlocuita` (boolean);
  - toate poansoanele cu `de_la`, `pana_la`, `stare`.
- **`employees`**: `id`, `active`, `hire_date` și `termination_date`, citite doar pentru `employee_id`-urile din lista de mai sus.
  - Se citesc pe bucăți `.in()`; o listă care atinge plafonul serverului = eroare (L23).
  - Coloanele sunt citibile de `authenticated` (politică SELECT + GRANT pe coloane, verificat în BD live pe 14.12.2026). F0 citește NUMAI aceste patru coloane.
  - Un `employee_id` care lipsește din răspuns = „perioada în firmă necunoscută” pentru el.
  - O citire refuzată sau eșuată = „perioada în firmă necunoscută”, afișată, nu ascunsă (L18).
- **`executie_proiecte`**: `data_start` și `data_termen` ale proiectului cărții (`carte.proiect_id`). Dacă citirea eșuează sau proiectul lipsește, nu există valoare implicită: câmpurile rămân goale, se cer manual, iar motivul se afișează.

## Perioada lucrării (decizia 2)
- **Implicit**: începutul = `data_start` al proiectului; sfârșitul = ziua de azi în `Europe/Bucharest` (L17), dacă `data_termen` e în viitor sau lipsește, altfel `data_termen`.
  - `data_termen` e termenul PLANIFICAT, nu dovada că lucrarea s-a terminat: e o presupunere, afișată ca atare („sfârșit = termen planificat”), și se poate modifica.
  - Motivul: o lucrare în curs are sudori până azi; una cu termenul trecut, până la termen, dacă omul nu alege altfel.
- **Modificabilă**: două câmpuri de dată în fereastră, cu motivul valorii implicite afișat lângă ele („din proiect: început …; sfârșit = azi”).
- **Validare**:
  - început lipsă (proiect fără `data_start` și câmp gol) = blocaj „alege începutul lucrării”;
  - sfârșit golit de om = blocaj „alege sfârșitul lucrării” (nu revine tacit la valoarea implicită);
  - sfârșit < început = blocaj;
  - sfârșitul în viitor = blocaj („nu se pot lista sudori pentru zile viitoare”).
- **La schimbarea perioadei** sau a cărții, lista se recalculează din aceeași citire. Rezultatele unei citiri vechi se ignoră (token de generație, L24).

## Zile și intervale
- Datele sunt zile calendaristice `AAAA-LL-ZZ`, comparate ca text ISO, fără `new Date('AAAA-LL-ZZ')` (L17).
- Intervalele sunt închise la ambele capete. Un capăt de sfârșit gol înseamnă „deschis”.
- Un interval cu sfârșitul înaintea începutului = „necunoscut” (afișat, nu ascuns).

## Perioada efectivă a unui poanson
**Formula**: perioada efectivă = intersecția dintre `de_la`–`pana_la` și perioada în firmă a titularului:
- **angajat cu ambele date**: intersecția cu `hire_date`–`termination_date`;
- **angajat activ, fără `termination_date`**: sfârșitul în firmă e deschis, deci cunoscut;
- **angajat cu `hire_date` lipsă, sau inactiv fără `termination_date`**: capătul lipsă e **necunoscut**. Intersecția folosește doar capetele cunoscute, iar rândul primește marcajul „perioada în firmă incompletă”;
- **angajat lipsă din răspunsul `employees` sau citire eșuată**: perioada în firmă e **necunoscută**, cu marcajul „perioada în firmă necunoscută”;
- **extern** (perioadele de lucru apar abia în F3): perioada în firmă e **necunoscută**. Se folosește doar perioada poansonului, iar rândul primește marcajul „extern: perioada la noi necunoscută”.

**Regula generală a perioadei efective** E = [început_E, sfârșit_E]:
- `început_E` = max(`de_la`, `hire_date`), dacă `hire_date` e cunoscut; altfel e necunoscut, cu limita inferioară cunoscută `de_la`;
- `sfârșit_E` = min(`pana_la`, `termination_date`), luând în calcul doar capetele cunoscute și existente; gol = deschis.

**E vidă sigur** (pe capete cunoscute, `început_E` > `sfârșit_E`) = nu e candidat. Apare în „Registru de corectat”, cu motivul concret:
- „început după plecare”;
- „încheiat înainte de angajare”.

**Perioada de angajare inversată** (`termination_date` < `hire_date`): toate poansoanele persoanei merg în „Registru de corectat”, cu motivul „perioadă de angajare inversată”. Nu se calculează nimic pe ea.

**Candidatura cu un capăt necunoscut** se decide doar pe capetele cunoscute:
- `de_la` ≤ sfârșit_lucrare;
- sfârșitul cunoscut (`pana_la` / `termination_date`, dacă există) ≥ început_lucrare.

Necunoscutul nu se transformă niciodată în „fals” sau într-o dată sigură: rândul devine **incert**.

**Cazuri speciale** — NU sunt candidați și nu se pot bifa:
- **poansonul început după plecarea titularului**: intersecția e vidă; apare în lista separată **„Registru de corectat”**, cu motivul „început după plecare”;
- **intervalul inversat** (`pana_la` < `de_la` în registru): apare în aceeași listă, cu motivul „interval inversat”;
- **poansonul „retrasa”**: nu apare (retragerea = greșeală de registru).

„Registru de corectat” e doar o listă de informare sub tabel, nu în PDF.

## Candidați și sudori confirmați
- **Candidat** = un poanson care nu e „retrasa”, nu e în „Registru de corectat” și a cărui perioadă EFECTIVĂ E intersectează perioada lucrării. Formula (o singură definiție, L19) folosește capetele efective:
  - `început_E` cunoscut: `început_E ≤ sfârșit_lucrare`;
  - `început_E` necunoscut: se folosește limita inferioară cunoscută `de_la` (`de_la ≤ sfârșit_lucrare`). Ea poate doar exclude sigur; dacă nu exclude, rândul e incert.
  - `sfârșit_E` deschis sau `sfârșit_E ≥ început_lucrare`.
  - Exemplu: `de_la` înaintea lucrării, dar `hire_date` după sfârșitul lucrării → `început_E` = `hire_date` > sfârșit_lucrare → NU e candidat.
  - Un om cu mai multe poansoane candidate apare cu fiecare poanson, ca azi (un rând = un poanson).
- **Fereastra** arată toți candidații, bifați implicit, cu perioada efectivă pe lucrare. CTC debifează ce nu intră.
  - Doar rândurile bifate intră în PDF: confirmarea că omul a sudat e umană.
  - **Rândurile incerte** apar NEbifate implicit, cu motivul afișat. Un rând e incert dacă are unul dintre marcajele „perioada în firmă incompletă”, „perioada în firmă necunoscută” sau „extern: perioada la noi necunoscută”.
- **Lista „de completat”** (sub tabel, nu în PDF): persoanele cu autorizație de sudor vie, dar fără poanson candidat, ca CTC să completeze registrul.
  - Fiecare arată „ultimul poanson”: cel cu `de_la` maxim; la egalitate, `id` maxim. Retrasele se iau în calcul, marcate „retras”.
  - Fără niciun poanson în registru apare „niciun poanson în registru”.

## Autorizația implicită a unui rând (valabilitate istorică)
**Perioada de acoperit** = perioada efectivă a rândului pe lucrare, adică intersecția cu perioada lucrării; capetele necunoscute se înlocuiesc cu capetele lucrării.

**Stările unei autorizații față de această perioadă**:
- **acoperă**: `data_emitere ≤ început` și (`fara_expirare` sau `data_expirare ≥ sfârșit`);
- **acoperă doar …–…**: intersecție parțială cu perioada (emisă după început sau expirată înainte de sfârșit);
- **nu acoperă**: fără intersecție (expirată înainte de început sau emisă după sfârșit);
- **necunoscută**: lipsă `data_emitere`, lipsă expirare fără „fără expirare”, sau expirare înaintea emiterii (L18).

**Înlocuirea** (sursa dă doar booleanul `inlocuita`, fără data înlocuirii) se tratează conservator:
- o autorizație înlocuită NU se alege implicit, chiar dacă datele ei o arată „acoperă”;
- apare în listă cu marcajul „înlocuită (data înlocuirii necunoscută)” și se poate alege manual.

**Rând incert**: stările de mai sus se calculează pe intervalul PRESUPUS (capetele necunoscute înlocuite cu cele ale lucrării) și se afișează cu sufixul „(pe perioadă presupusă)”.
- Pe un rând incert NU se alege nicio autorizație implicit, nici după ce omul îl bifează.
- Alegerea rămâne manuală, iar marcajul rămâne vizibil.

**Implicit se aleg**, doar pe rândurile sigure, toate autorizațiile neînlocuite cu starea „acoperă”, ca azi (un sudor poate avea mai multe procedee). Dacă nu există niciuna, rândul nu are autorizație implicită. Motivul se afișează pe rând: „acoperă doar …”, „necunoscută”, „înlocuită”, „nicio autorizație”.

**Alegerea manuală** a unei autorizații care nu „acoperă” se păstrează. Marcajul ei rămâne vizibil în fereastră, dar nu se tipărește pe PDF; PDF-ul nu poartă comentarii.

**PDF-ul nu se schimbă**: aceleași coloane (Nr. crt., Nume și prenume, Autorizație, Poanson).

## Ce rămâne neschimbat
- Calea de scriere pe poziție (`decizieCiorna` / `ataseazaCiorna`, CAS, refuz pe documentul pus de om).
- **Revalidarea înainte de atașare** (înlocuiește verificarea de azi pe mulțimea id-urilor poansoanelor active).
  - **Recitire**: DUPĂ generarea PDF-ului și ÎNAINTE de atașare (ca azi), programul recitește toate sursele (funcția, `employees` pentru aceleași id-uri, proiectul și registrul de poansoane, de mai jos). O modificare făcută în timpul generării e astfel prinsă.
  - **Amprenta** se calculează pe toate câmpurile folosite:
    - persoana: `nume`, `firma` (ca amprenta de azi) și orice alt câmp tipărit sau folosit la ordonare;
    - poansoanele cu `id`, `cod`, titular, `de_la`, `pana_la`, `stare`;
    - autorizațiile cu `id`, numărul, `data_emitere`, `data_expirare`, `fara_expirare`, `inlocuita`, procedeul;
    - `employees` cu `id`, `active`, `hire_date`, `termination_date`;
    - proiectul cu `data_start` și `data_termen` (dacă valorile implicite au fost folosite);
    - perioada lucrării aleasă.
  - **Comparația**: amprenta trebuie să fie egală cu cea a citirii afișate.
  - **La diferență sau eroare** nu se generează nimic: fereastra spune „datele s-au schimbat de la afișare; verifică din nou”. Ea arată noua citire și păstrează alegerile după regula de mai jos.
  - **Ce prinde**: închiderea unui poanson (același id, alt `pana_la`), o autorizație nouă sau modificată, o plecare înregistrată între timp și o redenumire.
  - **Eroare la recitire**: previzualizarea rămâne afișată, marcată „neverificată”, cu eroarea; atașarea e blocată până la o recitire reușită. Nu se pretinde o „citire nouă” care nu există.
  - **Limita declarată**: comparația din client urmată de scrierea separată a ciornei lasă o fereastră mică între verificare și atașare. F0 o acceptă: ciorna e nesemnată și se verifică de om înainte de semnare. O garanție atomică ar cere un RPC sau o migrare nouă, cu „da”-ul owner-ului, și nu e în F0.
- **Completitudinea registrului de poansoane** (înlocuiește verificarea de azi pe id-urile active):
  - o citire separată din `ctc_poansoane`, filtrată `stare <> 'retrasa'`, keyset pe `id`, pagină cu pagină până la pagina goală;
  - mulțimea (`id`, `pana_la`, `stare`) trebuie să fie egală cu cea din funcție;
  - plafon sau paginare care nu avansează = eroare, nu listă tăiată (L23).
- **Alegerile explicite vs valorile implicite**:
  - fereastra ține DOAR ce a schimbat omul (bifă / debifare pe rând, autorizații alese / scoase), pe cheie (id-ul poansonului; id-ul autorizației);
  - valorile implicite se recalculează la fiecare schimbare a datelor sau a perioadei (sigur = bifat, cu autorizațiile care acoperă; incert = nebifat, fără autorizație).
- **Alegeri afectate**: o alegere explicită pe un rând sau o autorizație a cărei stare s-a schimbat de la alegere rămâne, dar e marcată **„de reconfirmat”**. Generarea e oprită până când omul o confirmă sau o anulează. Starea se poate schimba astfel:
  - rândul sigur a devenit incert;
  - autorizația nu mai „acoperă” sau a devenit „înlocuită”;
  - perioada efectivă s-a schimbat.
- **Alegeri dispărute**: o alegere pe un rând sau o autorizație care nu mai există se pierde, iar fereastra arată „N alegeri nu mai sunt valabile”.
- **Schimbarea cărții** resetează tot (fereastra e pe carte).
- Fără migrare, fără RPC, fără drepturi noi.

## Teste (tabel comun de cazuri, `ctcSudoriPerioada.test.js`, plus fereastra în jsdom)
Fiecare caz are rezultatul așteptat scris independent (date sintetice).
1. **Perioada lucrării**:
   - implicit cu termen în trecut (= termen);
   - termen în viitor sau lipsă (= azi);
   - început lipsă = blocaj;
   - sfârșit < început = blocaj;
   - sfârșit în viitor = blocaj;
   - azi calculat în `Europe/Bucharest` la 23:30 UTC (ziua următoare în România).
2. **Perioada efectivă**:
   - poanson deschis după plecare se oprește la plecare;
   - poanson început după plecare = „Registru de corectat”, nu candidat;
   - interval inversat = „Registru de corectat”;
   - angajat activ fără sfârșit = sigur, cu sfârșit deschis;
   - inactiv fără sfârșit = „incompletă”;
   - angajat fără `hire_date` = „incompletă”;
   - angajat lipsă din `employees` sau citire eșuată = „necunoscută”;
   - extern = „necunoscută”;
   - retras = exclus.
3. **Candidați**:
   - capetele intervalelor (zilele de început și de sfârșit ale lucrării, inclusiv);
   - poanson terminat cu o zi înaintea lucrării = nu;
   - poanson început în ultima zi = da;
   - rândurile cu marcaje sunt nebifate implicit.
4. **Lista „de completat”**: autorizație fără poanson candidat, cu ultimul poanson sau fără niciunul.
5. **Valabilitatea istorică**:
   - acoperire completă = implicită;
   - emisă după începutul perioadei = „acoperă doar”;
   - expirată înaintea sfârșitului = „acoperă doar”;
   - fără intersecție = „nu acoperă”;
   - lipsă emitere / expirare = „necunoscută”;
   - expirare înaintea emiterii = „necunoscută”;
   - înlocuită care acoperă = nu implicită, marcată;
   - pe un rând incert, o autorizație care „acoperă” pe perioada presupusă = afișată cu sufix, nealeasă implicit (nici după bifare);
   - emisă după început vs emisă după sfârșit: „acoperă doar” vs „nu acoperă”, cazuri distincte;
   - alegerea manuală se păstrează.
6. **Sudorul plecat** (cazul care a declanșat cererea): angajat inactiv cu poanson închis în perioada lucrării și autorizația valabilă atunci, dar expirată azi. Rezultat: intră bifat, cu autorizația aleasă.
7. **Citirea**:
   - `employees` refuzat sau eșuat = marcaj „necunoscută”, nu excludere și nici „valabil”;
   - **revalidarea** oprește generarea și reafișează:
     - același id de poanson cu alt `pana_la`;
     - `data_emitere` schimbată;
     - `termination_date` setată după afișare;
   - **bifele și alegerile** după recalculare:
     - păstrate pe cheie;
     - rând dispărut = alegere pierdută, cu notă;
     - alegerea manuală marcată rămâne vizibilă până la generare;
   - **schimbarea perioadei sau a cărții** în timpul unei citiri ignoră rezultatul vechi;
   - **proiectul necitit**: perioada se cere manual;
   - **sfârșitul golit**: blocaj;
   - **lista „de completat”**: egalitatea pe `de_la` e rezolvată pe `id`;
   - **intervale**:
     - angajare inversată → „Registru de corectat”, cu motivul;
     - poanson încheiat înainte de angajare → „Registru de corectat”;
     - `hire_date` necunoscut cu `pana_la` înaintea lucrării → nu e candidat;
     - `hire_date` necunoscut cu `pana_la` în lucrare → incert;
   - **reconfirmare**:
     - rând sigur bifat explicit, devenit incert → „de reconfirmat”, generare oprită;
     - autorizație aleasă implicit, devenită parțială → implicitul se recalculează (nu mai e aleasă);
     - autorizație aleasă implicit, devenită înlocuită → nu mai e aleasă, marcată „înlocuită”;
     - `de_la` înaintea lucrării, cu `hire_date` după sfârșitul lucrării → nu e candidat (formula pe capete efective);
     - funcția sursă atinge plafonul serverului → eroare, nu listă tăiată;
     - aceeași, aleasă explicit → „de reconfirmat”;
   - **revalidare**:
     - redenumirea persoanei între afișare și atașare → abandon;
     - modificare în timpul generării PDF-ului → abandon, prins de recitirea de după generare;
     - eroare la recitire → previzualizare „neverificată”, atașare blocată;
     - registrul de poansoane trunchiat sau cu paginare blocată → eroare;
   - **paritate și acces** (executate înaintea livrării, nu doar prescrise): matricea comună rulează pe modulul pur și pe fereastră, în CI-ul local (vitest + jsdom), iar rezultatul se trece în PR.
   - **acces**: înaintea livrării, proba manuală cu un cont CTC non-owner (rol `authenticated`) arată că `employees` (cele 4 coloane) și sursele se citesc. Rezultatul se trece în PR.
8. **Paritate**: tabelul de cazuri de la 2–5 rulează pe funcția pură și pe rândurile ferestrei.
