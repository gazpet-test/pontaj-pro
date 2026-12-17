# Generator „AS-BUILT din coordonate” (plan de situație + profil longitudinal) din ERP — specificație

Cererea owner-ului, 16.12.2026: pozițiile „Plan as-built / traseu executat” și „Profil longitudinal” din cartea tehnică să poată fi generate din ERP. Document de pornire: descrie modelul, sursele și regulile. Răspunsurile CTC din 17.12.2026 sunt incluse; rămân deschise trei puncte care depind de beneficiar (formatul foilor, confirmarea semnatarilor, acceptarea planșei din ERP) și alegerea pentru fundal.
Repo public: fără nume, coordonate, serii sau coduri reale; cifrele de mai jos sunt numere de control de pe tronsonul-etalon, nu date.

## Modelul (planșa de șantier, tronsonul-etalon)
Planșa as-built e făcută de CTC în AutoCAD, din ridicarea topografică a sudurilor. Pentru un tronson de ~3 km are 2 foi, fiecare de 297 mm înălțime și ~1,6 m lungime („A3 extins”), în PDF vectorial. Pe aceeași foaie stau planul și profilul, deci cele două poziții din carte primesc același fișier.
- **Plan de situație** (sus): traseul conductei ca linie frântă prin punctele sudurilor; la fiecare punct, eticheta sudurii; cruci de caroiaj cu coordonate; săgeata nordului; unde traseul se întrerupe, marcajul „frângere” și trimiterea la planșa următoare. Fără fundal topografic (fără drumuri, ape, parcele) pe exemplarul văzut.
- **Profil longitudinal** (jos): linia conductei desenată pe cote, cu verticale la fiecare punct; cotă de referință scrisă la capătul din stânga; sub profil, tabel cu 4 rânduri: „număr punct” (sudura), „cote existente”, „distanțe parțiale”, „distanțe cumulate”.
- **Scări și sisteme**: orizontal 1:1000, vertical 1:500; bară de scară („1 cm pe plan = 10 m pe teren”); sistem de proiecție Stereo 70; plan de referință Marea Neagră 1975. Textele sunt bilingve (română / engleză).
- **Schema de dispunere a planșelor**: miniatură a traseului cu foile numerotate.
- **Cartuș**: „AS BUILD”, beneficiarul, constructorul, numărul proiectului tehnic, denumirea obiectivului, „LOT n – TRONSON n”, titlul „Plan de situație și profil longitudinal”, scările, rubrici „nume, prenume / semnătură” pentru proiectant, RTE și diriginte de șantier.

## Sursa planșei: fișierul de coordonate
Un tabel pe tronson: număr curent, sudură, X, Y, Z (metri; Stereo 70; cote MN75), în ordinea de pe traseu. Pe tronsonul-etalon: 271 de rânduri, câte unul pe sudură, fără rânduri goale sau dubluri.

## Ce există deja în ERP
- **Izometrie → „📍 Coordonate & clase”** (`src/IzoCoordonateClase.jsx`, `src/lib/izoCoordonate.js`, tabelele `sud_coordonate_incarcari` / `sud_coordonate`): încărcarea pe tronson a unui fișier text „cod X Y Z” (sau lipit), cu stări pe rând (ok, repetată, dublură, cod nesigur, alt tronson, ilizibil), verificări față de pachete înainte de confirmare, confirmare cu lista exactă a înlocuirilor, anulare cu motiv. Coordonatele active ale unui tronson sunt deci o sursă gata verificată — **generatorul citește de aici, nu din fișier**.
- **Pachetele de lansare** (`executie_pachete_lansare`, `executie_tevi`): ordinea elementelor, lungimile, tipul (țeavă / curbă), codul sudurii, km-ul calculat. `lantSuduri()` dă lanțul de suduri peste pachete; `verificaDistante()` compară distanța dintre vecini cu lungimea elementului.
- **Clasele de locație** pe intervale de km (același ecran) și **subtraversările** din CTC (`docs/ctc/S6_SUBTRAVERSARI.md`) — pot fi marcate pe plan și pe profil.
- **Cartea**: denumirea obiectivului, lotul, tronsonul.
- **Starea de azi (16.12.2026)**: nicio coordonată încărcată, pe niciun tronson și pe niciun proiect. Fișierul-etalon e în format Excel cu un rând de titlu și un rând de antet; ecranul primește text „cod X Y Z” — conversia e o copiere a 4 coloane (de verificat la prima încărcare dacă ecranul trebuie să accepte și .xlsx).

## Date care vin din ERP și date care trebuie primite
| Element | Din ERP | De primit |
|---|---|---|
| Punctele (sudură, X, Y, Z) | coordonatele active ale tronsonului, după încărcare și confirmare | fișierul de coordonate pe fiecare tronson, de la CTC |
| Ordinea pe traseu | lanțul de suduri din pachete | — |
| Etichetele punctelor | codul sudurii, afișat cu `etichetaSudura()` | — |
| Distanțe parțiale / cumulate | calculate din coordonate, în plan (răspuns CTC) | — |
| Cote | Z din coordonate = cota conductei (răspuns CTC) | reperul: generatoare superioară sau ax |
| Km | km-ul din pachet, ca rând suplimentar opțional | — |
| Denumirea obiectivului, lot, tronson | cartea | — |
| Numărul proiectului tehnic, beneficiarul, constructorul | — (nu sunt în ERP) | câmpuri scrise în fereastră, ținute minte pe carte |
| Numele din cartuș și semnăturile | — | rubrici goale (ca la celelalte generatoare: se semnează pe hârtie) |
| Fundal topografic | — | cerut de CTC; fișier georeferențiat din ridicarea topo (nr. 3) |
| Subtraversări (denumire, tip, km) | CTC → Subtraversări | — |

## Reguli de verificare față de pachet (înainte de generare)
Fereastra arată rezumatul; orice abatere se vede, nimic nu se corectează tăcut.
1. **Acoperire**: fiecare sudură din pachetele tronsonului are coordonate și invers. Sudurile fără coordonate se listează; cele din fișier fără pachet sunt deja oprite la încărcare.
2. **Sudura de capăt**: ultimul element al pachetului poartă sudura de legătură cu tronsonul următor (cod de pe celălalt tronson). Ea lipsește în mod legitim din fișierul tronsonului. Regulă: o sudură cu codul altui tronson, aflată la capătul lanțului, nu e „lipsă”; se arată ca informație („capăt: legătura cu Tn+1 — coordonata vine din fișierul acelui tronson, dacă există”). La fel pentru primul punct, dacă tronsonul anterior îl deține.
3. **Ordinea**: ordinea punctelor din coordonate = ordinea din pachet. Pe etalon se potrivește exact.
4. **Distanța dintre suduri vecine** = lungimea elementului care se termină în sudura a doua (nu a celui din prima). Pe etalon: abaterea medie 0,03 m; 2 segmente din 270 peste 0,5 m (cea mai mare 0,86 m). Se păstrează pragurile existente (`ABATERE_MINIMA_M`, `ABATERE_PROCENT`); segmentele peste prag se listează ca avertisment, nu blochează.
5. **Lungimea totală**: suma distanțelor din coordonate se compară cu suma lungimilor elementelor **dintre prima și ultima sudură ridicată**, nu cu totalul pachetului. Pe etalon: pachetul are 3.040,50 m; fără primul și ultimul element (care ies din lanțul ridicat) rămân 3.016,13 m; din coordonate ies 3.015,19 m în spațiu (3.014,32 m în plan) — diferență 0,94 m (0,03 %). Diferența față de totalul pachetului (~25 m) NU e o eroare, ci cele două elemente de capăt. Prag propus pentru avertisment: 0,2 % sau 5 m, cel mai mare dintre ele.
6. **Salturi**: o distanță în plan mult peste cel mai lung element (de ex. > 15 m la țeavă de ~12,5 m) sau un salt de cotă neverosimil între vecini se semnalează cu numele celor două suduri.
7. **Sistemul de coordonate**: X și Y în intervalele Stereo 70 ale țării; inversarea X / Y se detectează prin verificarea de distanță și se semnalează (nu se inversează automat).

## Ieșirea
- **PDF vectorial**, generat în browser (jsPDF, deja în proiect; fără html2canvas pentru desen — liniile și textele se scriu direct, ca să rămână lizibile la mărire și la tipărire).
- **Foi**: aceeași împărțire ca modelul — înălțime 297 mm, lungime după traseu la 1:1000, cu limită pe foaie (propus 1,6 m, ca modelul) și numerotare „planșa i / n”; alternativ A3 standard (420 × 297), cu mai multe foi — vezi nr. 4 (deschis); dimensiunile sunt parametri.
- **Pe foaie**: plan sus (traseul rotit astfel încât să curgă de la stânga la dreapta, cu nordul desenat), profil jos, tabelul cu 4 rânduri aliniat pe verticalele punctelor, bara de scară, sistemele, schema de dispunere, cartușul.
- **Tabel-anexă** (pagini A4, la final sau fișier separat): nr., sudură, X, Y, Z, distanță parțială, distanță cumulată, km din pachet, elementul (serie, tip, lungime). Acesta e „echivalentul minim”, util și dacă planșa rămâne cea din AutoCAD.
- **Unde**: „⚙ Din ERP” pe pozițiile generale „Plan as-built / traseu executat” și „Profil longitudinal”. Planul și profilul fiind pe aceeași planșă, propunerea e un singur document pus pe prima poziție și aceeași generare disponibilă pe a doua (sau a doua marcată „vezi poziția …”) — vezi nr. 6. Tronsoanele: un PDF cu toate tronsoanele care au coordonate confirmate, în ordine; cele fără coordonate apar în rezumat ca lipsă.
- Ciornă nesemnată, ca la celelalte generatoare; nicio scriere în afara atașării pe poziție.

## Răspunsurile CTC (17.12.2026) și ce rămâne de lămurit
Răspunsuri primite de la CTC-ul lucrării (prin coordonare); cele marcate „deschis” așteaptă beneficiarul.
1. **Cotele** — răspuns: cota din profil este **a conductei**. Rândul din tabel se numește deci „cota conductei”; cota terenului și adâncimea de pozare nu se desenează (nu există în ERP). De confirmat doar reperul (generatoarea superioară sau axul) — se scrie în legendă.
2. **Distanțele din tabel** — răspuns: **în plan** (orizontale). Parțiala = distanța în plan dintre două suduri vecine; cumulata = suma lor. Verificarea față de lungimea elementului (regula 4) rămâne pe distanța în spațiu, care e cea comparabilă cu lungimea țevii.
3. **Fundalul topografic** — răspuns: **DA, se cere**. Consecință: planșa generată doar din coordonate (traseu, caroiaj, nord) NU e suficientă singură. ERP nu are și nu poate produce fundalul. Variante, de ales la decizie:
   - a) fundalul vine ca fișier georeferențiat din ridicarea topografică (imagine cu colțuri în Stereo 70, sau desen vectorial exportat din AutoCAD ca PDF / DXF la scară cunoscută) și generatorul desenează traseul, punctele, profilul și tabelul peste el;
   - b) planșa rămâne cea din AutoCAD, iar ERP livrează tabelul-anexă și verificările (regulile 1–7), eventual și stratul „traseu + puncte + profil” ca PDF de suprapus.
   **Decizia owner-ului (17.12.2026): varianta a)** — CTC dă fundalul topografic ca fișier georeferențiat și planșa iese din ERP.
   Formatul cerut pentru fundal (propunere, de confirmat la cod):
   - desen vectorial **DXF** (text, versiune 2010 sau mai veche), din spațiul-model, în coordonate reale **Stereo 70**, unități = metri, fără rotire și fără sistem de coordonate propriu al desenului; câte un fișier pe tronson;
   - doar fundalul: straturile de topografie (drumuri, ape, limite, construcții, curbe de nivel, texte), **fără** traseul conductei, fără punctele sudurilor, fără profil, cartuș sau chenar (acestea le desenează ERP); referințele externe legate în desen, blocurile desfăcute, fără obiecte speciale ale programului de desen;
   - lista straturilor cu ce reprezintă fiecare (pentru culori și grosimi) și precizarea axelor (care coordonată e estul și care nordul), ca să se potrivească cu fișierul de coordonate al sudurilor;
   - alternativă dacă DXF-ul nu e posibil: imagine (PNG / TIFF, minimum 300 dpi la scara 1:1000) cu fișierul ei de georeferențiere sau cu coordonatele Stereo 70 ale colțurilor.
   Verificarea la primire: punctele sudurilor din ERP, desenate peste fundal, trebuie să cadă pe traseul din desenul CTC (probă pe tronsonul-etalon). Citirea DXF în browser cere o componentă nouă — se hotărăște la cod (bibliotecă nouă doar cu acordul owner-ului, sau cititor propriu pentru entitățile simple: linii, polilinii, arce, texte).
4. **Formatul foilor** — deschis: beneficiarul nu a comunicat formatul. Până atunci se păstrează cel al modelului (297 mm înălțime, lungime după traseu, 1:1000 / 1:500), cu dimensiunile ca parametri, nu fixe în cod.
5. **Semnăturile** — răspuns: semnează proiectantul, dirigintele de șantier și RTE; de confirmat de beneficiar. Cartușul păstrează cele trei rubrici; numele rămân rubrici goale până la confirmare.
6. **Două poziții, o planșă** — răspuns CTC (17.12.2026): pe „Plan as-built / traseu executat” intră planșele PDF; pe „Profil longitudinal” CTC ar pune doar fișierul de desen (DWG). **Constatare:** o poziție a cărții primește numai PDF sau imagini (cartea se paginează și se tipărește); un DWG nu se poate încărca pe poziție și nu se poate tipări din ERP. Propunere: poziția de profil primește tot PDF (aceeași planșă, care conține și profilul, sau extrasul de profil), iar fișierul de desen rămâne fișier-sursă păstrat în afara paginilor cărții (arhiva poziției / dosarul proiectului), cu amprenta notată. Dacă beneficiarul cere predarea DWG-ului, el se predă pe suport electronic, separat de cartea tipărită — de confirmat.
7. **Subtraversările** — răspuns: se marchează, **cu culori diferite**. Sursa: subtraversările din CTC (denumire, tip, km de început și de sfârșit) — porțiunea de traseu și de profil dintre cele două km se desenează în culoarea tipului (de ex. foraj / șanț deschis), cu denumirea alături și legendă de culori. Culorile trebuie să rămână distincte și la tipărire alb-negru (tip de linie diferit pe lângă culoare). Robinetele și clasele de locație: neconfirmate, rămân opționale.
8. **Acceptarea de către beneficiar** — deschis: nu se știe încă dacă beneficiarul acceptă planșa generată din ERP. De aceea prima livrare utilă, independentă de răspuns, este tabelul-anexă + verificările.

## Pași propuși
1. CTC: fișierul de coordonate pe fiecare tronson, în forma etalonului.
2. Încărcarea lor din „Coordonate & clase”, cu previzualizare și acord (date de Izometrie), începând cu tronsonul-etalon — fără cod nou; arată imediat abaterile de la regulile 1–7.
3. Răspunsurile rămase deschise (beneficiar) și alegerea a) / b) pentru fundal.
4. Cod (sesiunea de programare, PR separat): logica pură (împărțirea pe foi, transformarea plan / profil, tabelul, verificările) cu teste; desenul PDF; fereastra „Din ERP”. Etalon de acceptare: planșa generată pe tronsonul-etalon, suprapusă peste cea din AutoCAD (aceleași puncte, aceleași distanțe cumulate în limita rotunjirii).
5. Fără migrare în prima etapă: se citesc tabelele existente. Câmpurile de cartuș ținute minte pe carte pot cere o coloană sau o cheie de configurare — de hotărât la cod.

## Ce NU face
Nu citește DWG. Nu inventează cote de teren, fundal sau puncte între suduri. Nu corectează coordonate. Nu semnează.
