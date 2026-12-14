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
- **Neconcordanțe**: 3 serii din Lot 1 au suma bucăților montate peste 12,6 m, adică ori seria e scrisă greșit, ori sunt două țevi cu aceeași serie. Generatorul le arată ca problemă și nu le tratează ca țevi valide.

Concluzie: „datele vin din tăierile deja înregistrate” = din izometrie (bucățile montate, cu seria și sudurile lor), plus lungimea inițială din magazie, unde există. Restul se completează de om în fereastră sau rămâne gol vizibil.

## Ce generează
- **Unitatea**: o fișă = o țeavă inițială (o serie), pe o pagină A4.
- **Rândurile din I) ȚEAVA INIȚIALĂ**: seria și L inițial (din magazie, dacă există; altfel scris de om, altfel gol).
- **Rândurile din II) TĂIETURI**:
  - **câte un rând pe bucată montată**, cu seria și L montat, „TRONSON n” (din pachet) și sudurile (vezi „Sudurile unei bucăți”);
  - **„DEPOZIT”** cu restul = L inițial − suma bucăților montate, DOAR dacă L inițial e cunoscut și restul e > 0;
  - **rest < 0** (bucățile depășesc L inițial) = problemă afișată, iar fișa nu se generează pentru acea serie;
  - **capătul AD / DB**: scris de om pe fiecare rând, altfel gol. Ordinea bucăților pe țeavă nu se poate deduce din ERP.
- **TOTAL**: suma lungimilor rândurilor; trebuie să fie egală cu L inițial (cu toleranță de 1 cm), altfel avertisment.
- **Antetul**:
  - proiectul din cartea CTC (denumirea obiectivului) și numărul lucrării, câmp comun în fereastră (ERP nu îl are, ca la PVLA);
  - data, scrisă de om (implicit goală).
- **Câmp lipsă**: celulă goală în PDF, nu „DE COMPLETAT”. Lista lipsurilor apare în rezumatul ferestrei înainte de generare, ca la generatoarele de PVLA.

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
- **Generarea**: un PDF cu câte o pagină pe fișă, atașat ca ciornă nesemnată pe poziția din carte (vezi mai jos), pe aceeași cale (`ataseazaCiorna`), sau doar descărcat dacă nu există poziție.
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

## Întrebări (pentru CTC / owner)
1. **Sudurile bucății**: „sudura rândului anterior – sudura rândului propriu” (verificată pe modelul Excel) e regula corectă? Se confirmă pe încă 2–3 fișe semnate.
2. **Poziția în carte**: A (pe tronson) sau B (generală)? Sau doar descărcare?
3. **Data fișei**: o dată pe fișă scrisă de om, sau data lansării pachetului (`data_lansare`) ca valoare propusă?
4. **Bucățile scurte fără pereche** (o singură bucată montată, restul necunoscut): fișă cu „DEPOZIT” calculat din L inițial, sau doar fișe pentru țevile cu cel puțin două bucăți montate?

## Teste (L25, date sintetice)
- **O serie cu 2 bucăți pe tronsoane diferite + L inițial cunoscut**: 2 rânduri „TRONSON”, plus „DEPOZIT” cu restul; TOTAL = L inițial.
- **L inițial necunoscut**: fără „DEPOZIT”, celula L inițial goală, lipsă în rezumat.
- **Rest < 0**: problemă, fișa nu se generează.
- **Serie dublă** (suma > 13 m fără L inițial): problemă.
- **Sudurile**: „anterior – propriu” (cazul din model reprodus); primul rând din pachet = celălalt capăt gol, lipsă în rezumat.
- **Capetele**: gol, sau scrise de om (AD / DB; altceva = eroare de validare).
- **PDF**: o pagină pe fișă; fără nume și funcții; celulele lipsă goale (nu „DE COMPLETAT”); textul escapat; o pagină care nu încape = eroare.
- **Citirea**: paginare până la pagina goală; eroare de citire vizibilă; schimbarea tronsonului ignoră rezultatul vechi.
