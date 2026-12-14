# Generator „FIȘĂ EVIDENȚĂ TĂIERE ȚEAVĂ” din ERP — specificație

Cererea owner-ului, 14.12.2026, la cererea șefului de șantier. Deciziile lui (14.12, 21:53) sunt incluse; contractul de mai jos e unic, iar runda 4 rescrie documentul fără variantele vechi.
Repo public: fără nume, serii sau coduri reale; exemplele sunt sintetice.

## Modelul (formularul de șantier)
- **Antet**: „FIȘĂ EVIDENȚĂ TĂIERE ȚEAVĂ”, proiectul (numărul lucrării + denumirea obiectivului), „DATA :”.
- **I) ȚEAVA INIȚIALĂ**: rânduri numerotate cu SERIE și L. Desenul cu capetele A și B.
- **II) TĂIETURI**: rânduri numerotate cu SERIE, capăt (AD / DB), L, TRONSON („TRONSON n” sau „DEPOZIT”), SUDURI. Apoi „TOTAL :” și desenul A–D–D–B.
- **Jos**: rubricile antreprenor / beneficiar (nume și prenume, funcția, data).

## Decizii (închise)
1. **Sudurile unei bucăți** = „sudura rândului anterior din pachet – sudura rândului bucății” (confirmat de șeful de șantier; reproduce modelul Excel).
2. **Doar descărcare.** Fără poziție în carte, fără atașare, fără nicio scriere în BD sau Storage.
3. **Data**: celulă goală pe fișă (o scrie el); fereastra nu o cere.
4. **Fișă pentru orice țeavă cu cel puțin o bucată montată**, inclusiv cu una singură. Restul nemontat se trece „DEPOZIT”, direct.
5. **Capătul AD / DB**: gol pe toate rândurile.
6. **Fără nume, funcții sau semnături** din ERP (decizia owner-ului): rubricile de jos rămân goale.

## Surse (doar citire, cu drepturile de azi; fără migrare, RPC, granturi sau politici noi)
- **Izometria**:
  - pachetele proiectului cărții (`executie_pachete_lansare`, `proiect_id`), orice stare;
  - toate rândurile lor (`executie_tevi`), orice tip, necesare pentru serii și pentru rândul anterior;
  - tronsonul = codul tronsonului pachetului.
- **Magazia** (lungimea inițială): rădăcini din `magazie_bucati` (`parinte_id` gol), din proiectul cărții, cu `tip_cod` = „teava” (alte tipuri și `tip_cod` gol nu sunt eligibile), cu `stare` diferită de „anulata” (o stare goală e eligibilă) și cu `serie_canon` egal cu seria normalizată.
  - Lungimea = `lungime_mm`, dacă e un întreg > 0. Altfel `lungime_m` × 1000, rotunjit la mm, dacă dă > 0. Altfel „lungime invalidă în magazie” (sursa afișată; omul o poate scrie).
  - Dacă ambele există și diferă cu mai mult de 1 mm, se folosește `lungime_mm`, cu semnalul „discrepanță mm / m în magazie”.
  - **Fapt (14.12.2026)**: în Lot 1, registrul magaziei nu are nicio rădăcină de tip „teava” (doar curbe). Pentru Lot 1, L lipsește la toate țevile și se scrie de om (vezi „Lipirea lungimilor”). Lot 2 are rădăcini de țeavă.
- **Cartea**: denumirea obiectivului (antet). Numărul lucrării e un câmp comun scris în fereastră (ERP nu îl are); gol = celulă goală.
- **Starea de azi a ERP** (citită 14.12.2026): magazia nu are tăieri înregistrate (niciun eveniment de tăiere, nicio bucată-copil). Tăierile se văd doar în izometrie, ca rânduri cu aceeași serie.

## Reguli
**Seria.**
- Normalizarea = `serieCanon` din `src/izoDocumenteLogica.js` (L19; aceeași regulă ca coloana generată `serie_canon`).
- Rândurile de tip „teava” cu seria normalizată nevidă intră în fișa seriei lor.
- Rândurile de tip „teava” fără serie se numără în rezumat („N bucăți fără serie”) și nu intră în nicio fișă.

**Bucățile unei fișe** = rândurile „teava” cu acea serie, din toate pachetele proiectului. Starea fiecărui pachet (ex. „draft”) se afișează în fereastră: bucata e din izometrie, nu dovadă de montaj.

**Ordinea, totală** (pe rând, la egalitate se trece la criteriul următor):
- `executie_tronsoane.ordine`, numeric, gol la urmă;
- codul tronsonului, text, gol la urmă;
- `cod_document_full` al pachetului, text, gol la urmă;
- `poz_in_pachet`, numeric, gol la urmă;
- `id`, numeric, unic, deci ordinea e totală.

Textele se compară cu `localeCompare(…, 'ro', { numeric: true })`, după `trim`; un text gol după `trim` = gol.

**Lungimile** se calculează în milimetri întregi, cu helper-ele existente din `src/izoDocumenteLogica.js` (`parseNumar`, conversia m → mm, L19):
- **bucata** = `lungime_m` × 1000, rotunjit la mm; lipsă, nefinită, zero, negativă sau 0 mm după rotunjire = lungime lipsă;
- **L scris de om**: `parseNumar` (virgulă sau punct) × 1000, rotunjit; trebuie să fie > 0 mm, altfel eroare de validare pe câmp;
- **tipărirea**: metri cu două zecimale, virgulă zecimală. Calculele se fac DOAR în mm; tipărirea rotunjește, deci suma valorilor tipărite poate diferi cu câțiva cm de TOTAL. Fereastra o explică într-o notă.

**Lungimea inițială L.**
- O singură rădăcină vizibilă în magazie, cu lungime validă = L preluat, sursa „magazie”.
- Mai multe rădăcini vizibile = ambiguă; zero = necunoscută.
- În ambele cazuri, ca și la „lungime invalidă în magazie”, omul poate scrie L în fereastră, pe rândul seriei sau prin „Lipirea lungimilor”. Altfel L rămâne lipsă.
- Valoarea scrisă de om are întâietate și apare marcată „scrisă” în fereastră.
- **Limită declarată**: cu drepturile de azi (`fn_izo_citire` pe registru) nu se poate dovedi că registrul vizibil e complet. Fereastra arată „1 potrivire vizibilă” sau „0 potriviri vizibile (lipsă sau fără acces)”, nu „unică” sau „nu există”.

**Restul (DEPOZIT)** = L − suma bucăților, în mm, calculat DOAR dacă L și toate lungimile bucăților sunt cunoscute:
- ≥ 1 mm: rând „DEPOZIT” cu restul (seria, capăt gol, suduri goale). Restul sub 5 mm se tipărește „0,00” și primește în fereastră nota „rest sub 5 mm”;
- între −10 mm și 0 mm inclusiv: fără rând DEPOZIT (bucățile depășesc L cu cel mult toleranța de tăiere / măsurare);
- sub −10 mm: fișa e BLOCATĂ („bucățile depășesc lungimea inițială”).

**TOTAL** = suma, în mm, a TUTUROR rândurilor tipărite în II) (bucăți + DEPOZIT), tipărită cu două zecimale. Se tipărește doar când L e cunoscut ȘI toate lungimile bucăților sunt cunoscute (atunci se știe dacă există DEPOZIT). Altfel celula rămâne goală: fără L nu se poate ști dacă lipsește un rând DEPOZIT.
- Cu DEPOZIT, TOTAL = L.
- În toleranță (fără DEPOZIT), TOTAL = suma bucăților, care poate depăși L cu cel mult 10 mm. Fereastra arată diferența.

**Semnal** (fără blocaj): L necunoscut și suma bucăților CU lungime cunoscută > 12.600 mm (12.600 nu, 12.601 da) = „posibilă serie dublă / scrisă greșit”. Cu bucăți de lungime lipsă, semnalul se calculează pe suma parțială, doar dacă o depășește deja; altfel nu se afișează.

**Sudurile unei bucăți** = „A – B”:
- B = codul sudurii de pe rândul bucății; lipsă = gol;
- A = codul sudurii de pe rândul ANTERIOR din același pachet: rândul cu cea mai mare `poz_in_pachet` mai mică decât a bucății, oricare tip de rând. A rămâne gol dacă:
  - poziția bucății e goală sau mai are un rând cu aceeași poziție în pachet;
  - nu există rând anterior;
  - rândul anterior nu are cod;
  - mai multe rânduri au poziția anterioară.
- dacă ambele sunt goale, celula e goală; dacă doar una e cunoscută, se tipărește doar ea.

**Starea unei fișe**:
- „completă”: L cunoscut, toate lungimile cunoscute, toate sudurile cunoscute;
- „cu lipsuri”: se poate genera, iar golurile sunt vizibile în fereastră și în PDF;
- „blocată”: rest < −10 mm; nu se poate bifa.

## Fereastra
Buton „Fișe tăiere țeavă” în cartea CTC (antetul cărții, lângă celelalte unelte). E vizibil pentru cine poate citi cartea și are acces la proiect: aceeași verificare ca la citirea izometriei.

**Lipirea lungimilor**: un câmp primește linii „serie TAB lungime” (sau „;”). Seriile se normalizează cu `serieCanon`, iar lungimile se citesc ca la L scris.
- Lipirea e atomică: o linie greșită (serie goală, lungime invalidă, serie dublă în listă) respinge toată lipirea, cu motivul pe linie.
- Seriile care nu sunt în fereastră se numără („N serii lipite nu au bucăți aici”).
- Valorile lipite au sursa „scrisă”.

**Alegerea**: un tronson al proiectului (implicit niciunul) sau o serie scrisă. Pe tronson apar seriile cu cel puțin o bucată pe acel tronson, cu toate bucățile lor din proiect.

**Tabelul**: câte un rând pe serie, cu:
- numărul de bucăți și tronsoanele;
- L și sursa lui (magazie / scrisă / ambiguă / necunoscută), cu câmpul pentru L scris;
- restul;
- starea și semnalul.

Bifa „generează” e activă implicit la fișele care nu sunt blocate.

**Câmp comun**: numărul lucrării.

**Rezumatul**: câte fișe, câte cu lipsuri (pe tip de lipsă), câte blocate, câte bucăți fără serie, semnalele.

**Generarea**: un PDF cu câte o pagină A4 pe fișă bifată, în ordinea seriei, descărcat local (`CTC_Fise_taiere_<tronson sau serie>.pdf`).
- Dacă o fișă bifată e blocată (de exemplu după schimbarea lui L), butonul e oprit: tot PDF-ul așteaptă.
- O pagină care nu încape (multe bucăți) e măsurată înainte, ca la PVLA (`depasestePagina`), și refuzată cu motivul.

## Citirea și consistența
- **Paginarea** (aceeași regulă pentru pachete, rânduri și magazie):
  - pagini de 500 de rânduri cerute explicit (`limit`), sub plafonul serverului (1000);
  - keyset pe `id`, pagină cu pagină, până la pagina GOALĂ;
  - o pagină plină de 500 e normală și se continuă.
- **Pachetele**: keyset pe `id`, cu filtrul de proiect. **Rândurile**: pe loturi de 100 de pachete (`.in`), fiecare lot paginat.
- **Magazia**: pe loturi `.in` de câte 100 de serii normalizate (filtrele de eligibilitate pe server). Fiecare lot e citit keyset pe `id`, pagină cu pagină, până la pagina GOALĂ.
  - O pagină plină e normală: se continuă.
  - Eroare = o pagină care nu avansează sau peste 10.000 de pagini per lot.
  - Abia după toate paginile unui lot se numără rădăcinile vizibile ale fiecărei serii. Un răspuns trunchiat nu poate transforma o serie ambiguă în una cu o singură potrivire.
- **Erori** = eroare vizibilă, fără nicio fișă (L18, L23):
  - orice eroare de interogare;
  - o pagină cu mai multe rânduri decât s-au cerut;
  - o pagină al cărei ultim `id` nu e mai mare decât al paginii precedente (nu avansează);
  - peste 10.000 de pagini pe aceeași citire.
- **Consistența**: citirile nu formează un instantaneu atomic al BD. O modificare făcută chiar în timpul citirii poate apărea parțial; fereastra arată ora citirii și butonul „Recitește”. Fișele sunt ciorne de tipărit și semnat, nu dovezi.
- **Token de generație (L24)**:
  - fiecare încărcare primește un token și identitatea contextului (carte, tronson sau serie);
  - un rezultat se aplică DOAR dacă tokenul și contextul sunt încă cele curente;
  - schimbarea contextului resetează imediat tabelul și lipsurile.
- **Generarea**:
  - la click se ia o fotografie a intrărilor: fișele bifate, L-urile, numărul lucrării;
  - dacă oricare dintre ele se schimbă, sau fereastra se închide, înainte de terminare, PDF-ul nu se descarcă și se afișează „date schimbate, generează din nou”;
  - descărcarea pornește doar cu tokenul valabil.

## PDF-ul
- O pagină A4 portret pe fișă: antetul, I), II), TOTAL, rubricile de jos goale. Desenele A–B și A–D–D–B se reproduc schematic.
- Celulele lipsă rămân goale (niciodată „DE COMPLETAT”). Textul e escapat.

## Teste (L25, date sintetice, rezultat așteptat scris independent)
- **Normalizare**: „ab-12.3 4”, „AB1234”, „ab 12/34” → aceeași fișă; fără serie → numărată, fără fișă.
- **Magazie**:
  - 0 / 1 / 2 rădăcini vizibile; rădăcină anulată ignorată;
  - `tip_cod` „curba” sau gol ignorat; stare goală eligibilă;
  - `lungime_mm` vs `lungime_m`: discrepanță > 1 mm = semnal; o singură rădăcină cu lungime invalidă = „lungime invalidă în magazie”;
  - lot cu mai multe pagini (a doua rădăcină pe pagina 2 → ambiguă); paginare care nu avansează = eroare; eroare de interogare = fără fișe;
  - L scris are întâietate.
- **Lipirea lungimilor**: linie validă, serie dublă în listă, lungime „0” sau „abc” → toată lipirea respinsă; serie străină numărată.
- **Numere**: „12,4” și „12.4” = 12.400 mm; 0,0004 m = 0 mm → lungime lipsă.
- **Rest**:
  - +1 mm → DEPOZIT „0,00” cu nota „rest sub 5 mm”, TOTAL = L;
  - +11 mm → DEPOZIT 0,01;
  - 0 și −10 mm → fără DEPOZIT, TOTAL = suma bucăților;
  - −11 mm → blocată.
- **Lungimi lipsă**:
  - o bucată fără lungime → TOTAL și DEPOZIT goale, fișa „cu lipsuri”, generabilă;
  - toate bucățile cunoscute dar L necunoscut → bucățile tipărite, fără DEPOZIT, TOTAL gol, lipsa „L inițial” în rezumat.
- **Paginare**: o pagină plină (500) urmată de una cu rânduri și apoi de una goală → toate rândurile citite; o pagină cu 501 rânduri → eroare.
- **Ordinea**: două bucăți pe tronsoane fără `ordine`, cu coduri „T2” și „T10” → T2 înainte de T10; egalitate completă → după `id`.
- **O singură bucată montată**, L cunoscut și rest ≥ 1 mm: fișă cu bucata + DEPOZIT; rest în toleranță: fișă doar cu bucata.
- **Semnal**: 12.600 mm → nu; 12.601 mm → da; sumă parțială 12.700 mm cu o bucată lipsă → da; sumă parțială 12.000 mm cu o bucată lipsă → nu.
- **Suduri**:
  - anterior existent → „A – B”;
  - poziția bucății goală sau dublă → doar B;
  - prima poziție din pachet → doar B;
  - anterior fără cod → doar B;
  - poziție anterioară dublă → doar B;
  - bucata fără cod → doar A.
- **Semnal**: > 12,60 m fără L → afișat, fără blocaj.
- **Citire / L24**:
  - paginare care nu avansează → eroare;
  - schimbarea tronsonului sau a seriei în timpul citirii → rezultatul vechi ignorat, tabelul resetat;
  - modificarea lui L, a bifei sau a numărului lucrării în timpul generării → nicio descărcare;
  - închiderea ferestrei în timpul generării → nicio descărcare.
- **Ordinea**: tronson fără `ordine`, pachet fără cod, poziție goală → la urmă, apoi după `id`.
- **PDF**: o pagină pe fișă; fără nume / funcții; celule goale; escapare; pagină care nu încape → refuz.
- **Acces**, înaintea livrării (cerință de livrare, nu doar test). Proba se rulează ca `authenticated` non-owner:
  - contul CTC cu acces la proiect și la registru: lungimi din magazie pe Lot 2;
  - același tip de cont fără vizibilitate în registru: „0 potriviri vizibile”, fără eroare și fără fișe greșite;
  - o interogare forțat eronată: eroare vizibilă, nu „0 potriviri”.

  Rezultatele se trec în PR-ul de cod.
