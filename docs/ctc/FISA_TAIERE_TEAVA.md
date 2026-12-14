# Generator „FIȘĂ EVIDENȚĂ TĂIERE ȚEAVĂ” din ERP — specificație

Cererea owner-ului, 14.12.2026 („hai să dăm drumu”), la cererea șefului de șantier. Doar document; codul vine după review.
Repo public: fără nume, serii de țeavă sau coduri reale; exemplele sunt sintetice.

## Modelul (formularul de șantier)
Un singur model în Excel (Lot 1, T11), plus fișe scanate (Lot 1, mai multe tronsoane). Fișele scanate nu au încă text extras (OCR în așteptare), deci structura de mai jos vine din modelul Excel.
- **Antet**: titlul „FIȘĂ EVIDENȚĂ TĂIERE ȚEAVĂ”, proiectul (numărul și denumirea lucrării, pe două rânduri) și data.
- **I) ȚEAVA INIȚIALĂ**: rânduri numerotate cu seria și lungimea L. Un mic desen marchează capetele A și B ale țevii.
- **II) TĂIETURI**: rânduri numerotate, fiecare cu:
  - seria;
  - capătul: AD (bucata dinspre capătul A) sau DB (bucata dinspre capătul B);
  - lungimea L;
  - destinația: „TRONSON n” sau „DEPOZIT”;
  - sudurile bucății (ex. „TnS320-TnS319”).

  Urmează rândul „TOTAL” (suma lungimilor = L inițial) și desenul A–D–D–B al tăieturilor.
- **Semnături**: antreprenor (firma) și beneficiar, cu nume și prenume, funcția și data.
  - Generatorul NU completează nume sau funcții (decizia owner-ului: fără semnături, nume și funcții din ERP).
  - Rubricile rămân goale, ca la celelalte generatoare.

## Ce are ERP-ul azi (citit din BD pe 14.12.2026, doar SELECT)
- **Tăieri înregistrate în magazie: NU există.**
  - `magazie_bucati_evenimente` nu are niciun eveniment de tăiere (doar sold inițial, intrări, recepții, storno);
  - nicio bucată nu are `parinte_id`;
  - în Lot 1, magazia are doar 290 de bucăți (sold inițial).
- **Ce există: izometria (pachetele de lansare)**. `executie_tevi` are pe fiecare rând seria (`serie_unica`), lungimea montată, codul sudurii, pachetul și tronsonul.
  - O țeavă tăiată apare ca mai multe rânduri cu aceeași serie, eventual pe tronsoane diferite.
  - Lot 1 are 150 de serii cu mai multe bucăți: până la 7 bucăți pe serie, 53 de serii pe mai multe tronsoane.
  - Lot 1 are și 387 de bucăți mai scurte de 11,5 m. La multe dintre ele, restul țevii nu apare în izometrie (a rămas în depozit sau e rest).
  - Câmpul `lungime_originala_m` e gol peste tot.
- **Lungimea inițială** a țevii există doar dacă seria e în magazie (`magazie_bucati`, recepție / sold inițial). Din seriile izometriei Lot 1 se găsesc acolo 245.
- **Capătul (AD / DB)** nu există nicăieri în ERP.
- **Data tăierii** nu există nicăieri în ERP.
- **Neconcordanțe**: 3 serii din Lot 1 au suma bucăților montate peste 12,6 m. Asta e un SEMNAL de anomalie (serie scrisă greșit, două țevi cu aceeași serie sau altceva), nu o dovadă. Celelalte serii nu devin „valide” doar pentru că nu depășesc pragul.

Concluzie: „datele vin din tăierile deja înregistrate” = din izometrie (bucățile montate, cu seria și sudurile lor), plus lungimea inițială din magazie, unde există. Restul se completează de om în fereastră sau rămâne gol vizibil.

## Ce generează
- **Unitatea**: o fișă = o țeavă inițială (o serie), pe o pagină A4.
- **Rândurile din I) ȚEAVA INIȚIALĂ**: seria și L inițial (din magazie, dacă există; altfel scris de om, altfel gol).
- **Rândurile din II) TĂIETURI**:
  - **câte un rând pe bucată montată**, cu seria și L montat, „TRONSON n” (din pachet) și sudurile (vezi „Sudurile unei bucăți”);
  - **restul nemontat** = L inițial − suma bucăților montate, DOAR dacă L inițial e cunoscut. Diferența nu dovedește unde e bucata (depozit, pierdere la tăiere, date incomplete), deci rândul apare cu destinația PROPUSĂ „DEPOZIT”, iar CTC / omul o confirmă sau o schimbă în fereastră (DEPOZIT / altă destinație scrisă / fără rând). Neconfirmată = fișa rămâne „cu lipsuri” și generarea ei e oprită;
  - **rest negativ** (bucățile depășesc L inițial cu mai mult de toleranță) = problemă, iar fișa nu se generează pentru acea serie;
  - **capătul AD / DB**: scris de om pe fiecare rând, altfel gol. Ordinea bucăților pe țeavă nu se poate deduce din ERP.
- **TOTAL**: suma lungimilor rândurilor tipărite (reguli numerice mai jos).
- **Antetul**:
  - proiectul din cartea CTC (denumirea obiectivului) și numărul lucrării, câmp comun în fereastră (ERP nu îl are, ca la PVLA);
  - data, scrisă de om (implicit goală).
- **Câmp lipsă**: celulă goală în PDF, nu „DE COMPLETAT”. Lista lipsurilor apare în rezumatul ferestrei înainte de generare, ca la generatoarele de PVLA.

## Reguli precise (runda 2, după review-ul Jakarinos)
**Lungimi.**
- Toate lungimile se calculează în milimetri întregi: metrii din izometrie × 1000, rotunjiți la mm; în magazie, `lungime_mm`, dacă există, altfel `lungime_m` × 1000.
- O lungime lipsă, zero, negativă sau nenumerică nu se adună. Rândul ei e „lungime necunoscută”, iar fișa e „cu lipsuri”.
- Tipărirea e în metri, cu două zecimale.
- **Toleranța**: 10 mm, o singură definiție. Restul nemontat calculat între −10 mm și 0 = rest zero, fără rând de rest. Sub −10 mm = problemă.
- **TOTAL** se tipărește doar când toate lungimile fișei sunt cunoscute. Altfel celula rămâne goală, iar lipsa apare în rezumat.

**Identitatea țevii (seria).**
- **Normalizarea**: majuscule, fără spații sau cratime de capăt. Aceeași regulă ca `serie_canon` din registrul magaziei (migrarea izometriei E2A).
- **Domeniul**: proiectul cărții.
- **Bucățile**: rândurile `executie_tevi` de tip „teava” cu seria normalizată egală, din pachetele proiectului, în orice stare a pachetului. Starea fiecărui pachet se afișează, iar pachetele „draft” sunt marcate.
- **Potrivirea în magazie**: o rădăcină a registrului (fără `parinte_id`) din proiect, cu `serie_canon` egal.
  - Exact o potrivire = lungimea inițială propusă, cu sursa „magazie (id)”.
  - Zero potriviri = necunoscută.
  - Mai multe potriviri (`dezambiguare` diferit) = ambiguă: nu se alege nimic, omul alege sau scrie.
- **Semnalul „serie dublă”** = suma bucăților > 12,6 m fără lungime inițială cunoscută, sau o potrivire ambiguă. E anomalie afișată: fișa nu se generează până nu decide omul.

**Sudurile** (ipoteză, de confirmat).
- „Anterior” = rândul cu `poz_in_pachet` imediat mai mic din ACELAȘI pachet, dintre TOATE rândurile pachetului (nu doar cele ale seriei), orice tip. Egalitatea de poziție se departajează după `id`.
- Lipsa rândului anterior, a codului lui de sudură sau o poziție dublă = celălalt capăt gol, cu lipsa în rezumat.
- Ordinea din pachet nu dovedește vecinătatea fizică: regula rămâne PROPUNERE corectabilă în fereastră, până la confirmarea CTC.

**Ce poate scrie omul** în fereastră, doar pentru sesiunea ferestrei; nimic nu se salvează în afara ciornei PDF:
- lungimea inițială (când lipsește sau e ambiguă);
- capetele AD / DB, pe fiecare rând (altă valoare = eroare de validare);
- destinația restului;
- sudurile;
- data.

Fiecare valoare arată sursa ei: ERP / scrisă / propusă. Generarea e oprită cât există o problemă sau o propunere neconfirmată pe o fișă bifată.

**Citirea.**
- **Ce se citește**: toate pachetele proiectului și TOATE rândurile lor (pentru serii și pentru rândul anterior). Keyset pe `(pachet_id, poz_in_pachet, id)` pentru rânduri și pe `id` pentru pachete, până la pagina goală.
- **Erori de citire**:
  - o pagină care nu avansează sau atinge plafonul = eroare;
  - o citire parțială nu produce nicio fișă.
- **Magazia** se citește pe bucăți `.in()` din seriile normalizate (cu plafon = eroare).
  - Un rezultat gol NU înseamnă „nu există”: când RLS poate ascunde rânduri (`fn_izo_citire` pe proiect), lungimea rămâne „necunoscută (fără acces la registru sau lipsă)”.
  - O eroare de interogare = eroare vizibilă.
  - Fără granturi, politici sau RPC-uri noi; proba se face cu un cont CTC non-owner.
- **Revalidarea**: înaintea atașării se recitesc sursele fișelor bifate și se compară amprenta lor (rândurile, lungimile, pachetele, potrivirea din magazie). La diferență nu se atașează nimic, ca la arhiva autorizațiilor F0.
- **Token de generație (L24)** pe orice încărcare și acțiune: schimbarea proiectului, a cărții, a tronsonului sau a seriei, închiderea ferestrei, generarea.

**PDF-ul.**
- O pagină A4 pe fișă.
- O fișă care nu încape (multe bucăți) = măsurată înainte, ca la PVLA, și refuzată cu motivul. Nu se taie.

## Sudurile unei bucăți (de confirmat cu CTC)
- **Convenția propusă**: o bucată are două capete sudate. Ele se scriu „sudura rândului ANTERIOR din pachet – sudura rândului bucății”.
- **Verificat pe modelul Excel**:
  - bucata de 1,60 m are pe rândul ei TnS319, iar rândul anterior din același pachet are TnS320;
  - modelul scrie „TnS320-TnS319”, deci convenția reproduce exact formularul semnat.
- **Primul rând dintr-un pachet** nu are rând anterior: celălalt capăt rămâne gol, cu lipsa afișată, fiindcă e sudura de legătură cu pachetul precedent și nu se deduce.
- **De confirmat cu CTC (întrebarea 1)** pe încă 2–3 fișe semnate, înainte de implementare. Până la confirmare, fereastra arată sudurile propuse, iar omul le poate corecta.

## Fereastra
Același tipar ca generatoarele PVLA (#1418–#1420):
- **Ce se alege**: un tronson, sau o serie căutată direct.
  - Pe tronson se listează toate seriile cu cel puțin o bucată pe tronson, cu bucățile lor de pe TOATE tronsoanele proiectului.
  - Fișa e pe țeavă, nu pe tronson.
- **Tabelul fișelor**: câte un rând pe serie, cu:
  - bucățile;
  - L inițial (sursa: magazie / scris / lipsă);
  - restul în depozit;
  - capetele;
  - starea (completă / cu lipsuri / problemă).

  Omul bifează ce generează.
- **Câmpuri comune**: numărul lucrării și data.
- **Rezumatul**: câte fișe, câte cu lipsuri (L inițial, capete, sudura celuilalt capăt), câte cu probleme (rest < 0, serie dublă).
- **Generarea**: un PDF cu câte o pagină pe fișă.
  - **Cu poziție**: atașat ca ciornă nesemnată pe poziția din carte, pe aceeași cale (`ataseazaCiorna`). Asta e o SCRIERE: urcare în Storage + actualizarea poziției, cu CAS, refuz pe documentul pus de om și rezultat necunoscut tratat distinct.
  - **Fără poziție**: doar descărcare (nicio scriere).
  - Tipul nou se adaugă explicit în recunoașterea pozițiilor (`tipGenerare`) și în `TIPURI_GENERARE`.
  - Căutarea directă pe serie produce doar descărcare. Pe o poziție de tronson se atașează fișele țevilor cu cel puțin o bucată pe acel tronson; pe o poziție generală, fișele alese.
- **Citirea**:
  - toată, keyset până la pagina goală (L23);
  - o citire eșuată = eroare vizibilă, nu listă goală (L18);
  - token la schimbarea tronsonului (L24).

## Poziția din cartea CTC
Cartea Lot 1 nu are azi nicio poziție pentru fișele de tăiere. Pozițiile apropiate:
- „Schemă izometrică / red mark”, pe tronson (11 poziții);
- PV-urile de predare-primire a țevii livrate de beneficiar, poziții generale.

Propunere (întrebarea 2):
- (A) o poziție nouă pe fiecare tronson, „Fișe evidență tăiere țeavă”, care primește PDF-ul cu fișele țevilor care au cel puțin o bucată pe tronson;
- (B) o poziție generală, cu toate fișele lotului.

Adăugarea unei poziții în carte e o operație pe date (rânduri în `ctc_documente_carte`), cu previzualizare și „da”. Codul generatorului nu o face singur. Până atunci, generatorul poate doar descărca PDF-ul.

## Ce NU face
- Nu înregistrează tăieri în magazie (nu creează evenimente sau bucăți) și nu modifică izometria.
- Fără migrare, fără RPC nou: citirea folosește tabelele existente, cu drepturile de azi (CTC + acces pe proiect). Dacă la implementare drepturile de citire pe `magazie_bucati` lipsesc pentru rolul CTC, lungimea inițială rămâne „necunoscută” și se scrie de om. Nu se lărgesc drepturi.
- Nu tipărește nume, funcții sau semnături.

## Decizii (șeful de șantier, 14.12.2026 21:53, transmise de coordonatoare; owner-ul vrea fișa acum)
1. **Sudurile**: regula „sudura rândului anterior – sudura rândului propriu” e corectă. Nu mai e propunere: se tipărește ca atare. Lipsa rândului anterior sau a codului lui = celulă goală.
2. **Fără poziție în carte**: generatorul DOAR descarcă PDF-ul. Nu există atașare, nu există scriere în BD sau Storage.
3. **Data**: câmp gol pe fișă (o scrie șeful de șantier pe hârtie). Fereastra nu cere dată.
4. **Țevile cu o singură bucată montată** primesc și ele fișă. Restul nemontat se trece DEPOZIT, direct, fără confirmare (decizia 4 înlocuiește „destinație propusă de confirmat”). Capătul AD / DB rămâne gol pe toate rândurile.

Ce rămâne din fereastră: tronsonul (sau seria căutată), tabelul fișelor cu starea lor, numărul lucrării (câmp comun), lungimea inițială scrisă de om unde lipsește sau e ambiguă, bifa „generează” pe fișă.

## Precizări finale (runda 3)
- **Normalizarea seriei**: aceeași funcție ca în registrul magaziei, `serieCanon` din `src/izoDocumenteLogica.js` (L19). Ea face majuscule și elimină spațiile, punctele, `_`, `/`, `-`, exact ca expresia generată `serie_canon`. O serie goală după normalizare = rând „fără serie”: nu intră în nicio fișă și se numără în rezumat.
- **Potrivirea în magazie**: rădăcini (`parinte_id` gol) din proiectul cărții, cu `serie_canon` egal și `stare` diferită de „anulata”.
  - Cu drepturile de azi nu se poate dovedi că registrul vizibil e complet. De aceea fereastra nu afirmă unicitatea.
  - O singură potrivire VIZIBILĂ = lungimea inițială preluată, cu sursa „magazie: 1 potrivire vizibilă”, și se tipărește. Șeful de șantier o vede în fereastră și o poate înlocui.
  - Mai multe potriviri vizibile = ambiguă: nu se preia nimic, omul scrie.
  - Zero potriviri = „necunoscută (lipsă sau fără acces la registru)”: omul scrie, altfel celula e goală și nu există rând DEPOZIT.
  - Eroare de interogare = eroare vizibilă, fișa nu se generează.
- **Lungimile necunoscute**:
  - o bucată montată fără lungime validă = fișa „cu lipsuri”;
  - TOTAL și DEPOZIT nu se calculează (celule goale), iar fișa se poate genera cu golurile vizibile.
- **Pragul de anomalie**: 12,6 m e doar un SEMNAL de afișare („suma bucăților depășește lungimea obișnuită a unei țevi”), aplicat doar când lungimea inițială lipsește. Nu blochează și nu validează nimic. Restul negativ sub −10 mm blochează fișa.
- **Citirea**: keyset până la pagina goală. O pagină care nu avansează, depășirea plafonului sau o eroare = nicio fișă.
- **Fără scriere**: nu există revalidare înainte de atașare. Ce s-a citit și s-a afișat se descarcă. Tokenul de generație acoperă orice încărcare și generarea (L24).
- **Domeniul PDF-ului**: fișele bifate în fereastră, câte una pe pagină, în ordinea seriei.

## Teste (L25, date sintetice)
- **O serie cu 2 bucăți pe tronsoane diferite + L inițial cunoscut**: 2 rânduri „TRONSON”, plus „DEPOZIT” cu restul; TOTAL = L inițial.
- **L inițial necunoscut**: fără „DEPOZIT”, celula L inițial goală, lipsă în rezumat.
- **Rest < 0**: problemă, fișa nu se generează.
- **Serie dublă** (suma > 13 m fără L inițial): problemă.
- **Sudurile**: „anterior – propriu” (cazul din model reprodus); primul rând din pachet = celălalt capăt gol, lipsă în rezumat.
- **Capetele**: gol, sau scrise de om (AD / DB; altceva = eroare de validare).
- **PDF**: o pagină pe fișă; fără nume și funcții; celulele lipsă goale (nu „DE COMPLETAT”); textul escapat; o pagină care nu încape = eroare.
- **Citirea**: paginare până la pagina goală; eroare de citire vizibilă; schimbarea tronsonului ignoră rezultatul vechi.
- Normalizare: „ab-12.3 4”, „AB1234”, „ab 12/34” → aceeași serie; serie goală = „fără serie”, numărată.
- Magazie: 0 / 1 / 2 potriviri vizibile; rădăcină anulată ignorată; eroare = fără fișe.
- Rest: la −11 mm = blocaj; la −10 mm și 0 = fără rând DEPOZIT; la +1 mm = DEPOZIT 0,00 m (tipărit cu două zecimale).
- Lungime necunoscută: TOTAL și DEPOZIT goale, fișa se generează.
- Țeavă cu o singură bucată montată: fișă cu bucata + DEPOZIT.
- Suduri: rând anterior lipsă / fără cod / poziție dublă = gol.
- Paginare peste plafon = eroare; schimbarea tronsonului în timpul citirii ignoră rezultatul vechi.
