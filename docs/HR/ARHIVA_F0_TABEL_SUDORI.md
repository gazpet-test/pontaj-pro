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
- **`fn_ctc_sudori_persoane()`**, neschimbată:
  - persoanele, inclusiv inactive și externe;
  - autorizațiile de sudor vii, cu `data_emitere`, `data_expirare`, `fara_expirare` și `inlocuita` (boolean);
  - toate poansoanele cu `de_la`, `pana_la`, `stare`.
- **`employees`**: `hire_date` și `termination_date`, citite doar pentru `employee_id`-urile din lista de mai sus.
  - Se citesc pe bucăți `.in()`; o listă care atinge plafonul serverului = eroare (L23).
  - Coloanele sunt citibile de `authenticated` (verificat în BD live pe 14.12.2026). F0 citește NUMAI aceste două coloane și `id`.
  - O citire refuzată sau eșuată = „perioada în firmă necunoscută”, afișată, nu ascunsă (L18).
- **`executie_proiecte`**: `data_start` și `data_termen` ale proiectului cărții (`carte.proiect_id`).

## Perioada lucrării (decizia 2)
- **Implicit**: începutul = `data_start` al proiectului; sfârșitul = ziua de azi în `Europe/Bucharest` (L17), dacă `data_termen` e în viitor sau lipsește, altfel `data_termen`.
  - Motivul: o lucrare în curs are sudori până azi; una terminată, până la termen.
- **Modificabilă**: două câmpuri de dată în fereastră, cu motivul valorii implicite afișat lângă ele („din proiect: început …; sfârșit = azi”).
- **Validare**:
  - început lipsă (proiect fără `data_start` și câmp gol) = blocaj „alege începutul lucrării”;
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
- **angajat cu `hire_date` lipsă sau `termination_date` lipsă, dar inactiv**: capătul lipsă e **necunoscut**. Intersecția folosește doar capetele cunoscute, iar rândul primește marcajul „perioada în firmă incompletă”;
- **extern** (perioadele de lucru apar abia în F3): perioada în firmă e **necunoscută**. Se folosește doar perioada poansonului, iar rândul primește marcajul „extern: perioada la noi necunoscută”.

**Cazuri speciale**:
- poanson început după plecarea titularului = **conflict**, afișat; nu intră ca implicit;
- poanson „retrasa” = nu intră deloc (retragerea = greșeală de registru).

## Candidați și sudori confirmați
- **Candidat** = un poanson care nu e „retrasa”, a cărui perioadă efectivă intersectează perioada lucrării. Intersecția: `de_la ≤ sfârșit_lucrare` și (`pana_la` gol sau `pana_la ≥ început_lucrare`).
  - Un om cu mai multe poansoane candidate apare cu fiecare poanson, ca azi (un rând = un poanson).
- **Fereastra** arată toți candidații, bifați implicit, cu perioada efectivă pe lucrare. CTC debifează ce nu intră.
  - Doar rândurile bifate intră în PDF: confirmarea că omul a sudat e umană.
  - Rândurile cu marcaje („incompletă”, „extern: necunoscută”, „conflict”) apar NEbifate implicit, cu motivul afișat.
- **Lista „de completat”** (sub tabel, nu în PDF): persoanele cu autorizație de sudor vie, dar fără poanson candidat. Arată ultimul lor poanson, cu perioada, sau „niciun poanson în registru”, ca CTC să completeze registrul.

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

**Implicit se aleg** toate autorizațiile neînlocuite cu starea „acoperă”, ca azi (un sudor poate avea mai multe procedee). Dacă nu există niciuna, rândul nu are autorizație implicită. Motivul se afișează pe rând: „acoperă doar …”, „necunoscută”, „înlocuită”, „nicio autorizație”.

**Alegerea manuală** a unei autorizații care nu „acoperă” se păstrează. Marcajul ei rămâne vizibil în fereastră, dar nu se tipărește pe PDF; PDF-ul nu poartă comentarii.

**PDF-ul nu se schimbă**: aceleași coloane (Nr. crt., Nume și prenume, Autorizație, Poanson).

## Ce rămâne neschimbat
- Calea de scriere pe poziție (`decizieCiorna` / `ataseazaCiorna`, CAS, refuz pe documentul pus de om).
- Verificarea „lista sudorilor = registrul de poansoane”, citit separat.
  - Se extinde de la „mulțimea poansoanelor active” la „mulțimea poansoanelor nu retrase”, ca un poanson închis sau unul nou între citiri să dea eroare, nu un tabel nepotrivit.
- Fără migrare, fără RPC, fără drepturi noi.

## Teste (tabel comun de cazuri, `ctcSudoriPerioada.test.js`, plus fereastra în jsdom)
1. **Perioada lucrării**:
   - implicit cu termen în trecut (= termen);
   - termen în viitor sau lipsă (= azi);
   - început lipsă = blocaj;
   - sfârșit < început = blocaj;
   - sfârșit în viitor = blocaj;
   - azi calculat în `Europe/Bucharest` la 23:30 UTC (ziua următoare în România).
2. **Perioada efectivă**:
   - poanson deschis după plecare se oprește la plecare;
   - poanson început după plecare = conflict;
   - angajat fără `hire_date` = „incompletă”;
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
   - alegerea manuală se păstrează.
6. **Sudorul plecat** (cazul care a declanșat cererea): angajat inactiv cu poanson închis în perioada lucrării și autorizația valabilă atunci, dar expirată azi. Rezultat: intră bifat, cu autorizația aleasă.
7. **Citirea**:
   - `employees` refuzat sau eșuat = marcaj „necunoscută”, nu excludere și nici „valabil”;
   - registrul schimbat între citiri = eroare;
   - schimbarea perioadei în timpul unei citiri ignoră rezultatul vechi.
8. **Paritate**: tabelul de cazuri de la 2–5 rulează pe funcția pură și pe rândurile ferestrei.
