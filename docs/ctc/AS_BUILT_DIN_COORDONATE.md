# Generator „AS-BUILT din coordonate” (plan de situație + profil longitudinal) din ERP — specificație

Cererea owner-ului, 16.12.2026: pozițiile „Plan as-built / traseu executat” și „Profil longitudinal” din cartea tehnică să poată fi generate din ERP. Document de pornire: descrie modelul, sursele și regulile; **nu conține decizii închise** — cele de la „De lămurit” se hotărăsc înainte de cod.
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
| Distanțe parțiale / cumulate | calculate din coordonate (vezi „De lămurit” nr. 2) | — |
| Cote | Z din coordonate | ce reprezintă Z (nr. 1) |
| Km | km-ul din pachet, ca rând suplimentar opțional | — |
| Denumirea obiectivului, lot, tronson | cartea | — |
| Numărul proiectului tehnic, beneficiarul, constructorul | — (nu sunt în ERP) | câmpuri scrise în fereastră, ținute minte pe carte |
| Numele din cartuș și semnăturile | — | rubrici goale (ca la celelalte generatoare: se semnează pe hârtie) |
| Fundal topografic | — | nu există; vezi nr. 3 |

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
- **Foi**: aceeași împărțire ca modelul — înălțime 297 mm, lungime după traseu la 1:1000, cu limită pe foaie (propus 1,6 m, ca modelul) și numerotare „planșa i / n”; alternativ A3 standard (420 × 297), cu mai multe foi — vezi nr. 4.
- **Pe foaie**: plan sus (traseul rotit astfel încât să curgă de la stânga la dreapta, cu nordul desenat), profil jos, tabelul cu 4 rânduri aliniat pe verticalele punctelor, bara de scară, sistemele, schema de dispunere, cartușul.
- **Tabel-anexă** (pagini A4, la final sau fișier separat): nr., sudură, X, Y, Z, distanță parțială, distanță cumulată, km din pachet, elementul (serie, tip, lungime). Acesta e „echivalentul minim”, util și dacă planșa rămâne cea din AutoCAD.
- **Unde**: „⚙ Din ERP” pe pozițiile generale „Plan as-built / traseu executat” și „Profil longitudinal”. Planul și profilul fiind pe aceeași planșă, propunerea e un singur document pus pe prima poziție și aceeași generare disponibilă pe a doua (sau a doua marcată „vezi poziția …”) — vezi nr. 6. Tronsoanele: un PDF cu toate tronsoanele care au coordonate confirmate, în ordine; cele fără coordonate apar în rezumat ca lipsă.
- Ciornă nesemnată, ca la celelalte generatoare; nicio scriere în afara atașării pe poziție.

## De lămurit (cu beneficiarul / CTC) înainte de cod
1. **Cotele**: rândul „cote existente” și Z din fișier sunt cota terenului sau a conductei (generatoarea superioară / ax)? Modelul are un singur rând de cote. Dacă beneficiarul cere și cota terenului și adâncimea de pozare, ele nu există în ERP și trebuie primite.
2. **Distanțele din tabel**: în plan (orizontale) sau în spațiu? Parțiala din model pare lungimea elementului; de confirmat pe 2–3 valori.
3. **Fundalul**: planșa fără fundal topografic (doar traseu, caroiaj, nord) e acceptată în cartea tehnică? Dacă se cere fundal (drumuri, ape, limite), ERP nu îl poate genera; rămâne planșa din AutoCAD.
4. **Formatul foilor**: A3 extins ca modelul sau A3 standard pe mai multe foi; scările 1:1000 / 1:500 obligatorii sau orientative.
5. **Semnăturile și numele din cartuș**: cine semnează (proiectant, RTE, diriginte) și dacă numele se tipăresc sau rămân rubrici goale. Poziția propusă: rubrici goale.
6. **Două poziții, o planșă**: același fișier pe ambele poziții, sau a doua poziție „nu se aplică — inclus în planul as-built”.
7. **Subtraversări, robinete, clase de locație**: se marchează pe plan / profil? (există în ERP)
8. **Acceptarea**: beneficiarul acceptă planșa generată din ERP în locul celei din AutoCAD, sau ERP dă doar tabelul-anexă și verificarea, iar planșa rămâne a CTC?

## Pași propuși
1. CTC: fișierul de coordonate pe fiecare tronson, în forma etalonului.
2. Încărcarea lor din „Coordonate & clase”, cu previzualizare și acord (date de Izometrie), începând cu tronsonul-etalon — fără cod nou; arată imediat abaterile de la regulile 1–7.
3. Răspunsurile la „De lămurit”.
4. Cod (sesiunea de programare, PR separat): logica pură (împărțirea pe foi, transformarea plan / profil, tabelul, verificările) cu teste; desenul PDF; fereastra „Din ERP”. Etalon de acceptare: planșa generată pe tronsonul-etalon, suprapusă peste cea din AutoCAD (aceleași puncte, aceleași distanțe cumulate în limita rotunjirii).
5. Fără migrare în prima etapă: se citesc tabelele existente. Câmpurile de cartuș ținute minte pe carte pot cere o coloană sau o cheie de configurare — de hotărât la cod.

## Ce NU face
Nu citește DWG. Nu inventează cote de teren, fundal sau puncte între suduri. Nu corectează coordonate. Nu semnează.
