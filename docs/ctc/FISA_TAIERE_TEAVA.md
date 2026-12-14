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
- **Magazia** (lungimea inițială): rădăcini din `magazie_bucati` (`parinte_id` gol), din proiectul cărții, cu `stare` ≠ „anulata” și cu `serie_canon` egal cu seria normalizată.
  - Lungimea = `lungime_mm`, dacă e un întreg > 0; altfel `lungime_m` × 1000, rotunjită la mm, dacă e > 0; altfel lipsă.
- **Cartea**: denumirea obiectivului (antet). Numărul lucrării e un câmp comun scris în fereastră (ERP nu îl are); gol = celulă goală.
- **Starea de azi a ERP** (citită 14.12.2026): magazia nu are tăieri înregistrate (niciun eveniment de tăiere, nicio bucată-copil). Tăierile se văd doar în izometrie, ca rânduri cu aceeași serie.

## Reguli
**Seria.**
- Normalizarea = `serieCanon` din `src/izoDocumenteLogica.js` (L19; aceeași regulă ca coloana generată `serie_canon`).
- Rândurile de tip „teava” cu seria normalizată nevidă intră în fișa seriei lor.
- Rândurile de tip „teava” fără serie se numără în rezumat („N bucăți fără serie”) și nu intră în nicio fișă.

**Bucățile unei fișe** = rândurile „teava” cu acea serie, din toate pachetele proiectului. Ordinea: tronson (ordinea tronsoanelor), cod pachet, poziție, id.

**Lungimile** se calculează în milimetri întregi:
- **bucata** = `lungime_m` × 1000, rotunjit; lipsă, zero, negativă sau nenumerică = lungime lipsă;
- **tipărirea**: metri, cu două zecimale, virgulă zecimală.

**Lungimea inițială L.**
- O singură rădăcină vizibilă în magazie, cu lungime validă = L preluat, sursa „magazie”.
- Mai multe rădăcini vizibile = ambiguă; zero = necunoscută.
- În ambele cazuri omul poate scrie L în fereastră (număr > 0, metri cu virgulă sau punct). Altfel L rămâne lipsă.
- Valoarea scrisă de om are întâietate și apare marcată „scrisă” în fereastră.
- **Limită declarată**: cu drepturile de azi (`fn_izo_citire` pe registru) nu se poate dovedi că registrul vizibil e complet. Fereastra arată „1 potrivire vizibilă” sau „0 potriviri vizibile (lipsă sau fără acces)”, nu „unică” sau „nu există”.

**Restul (DEPOZIT)** = L − suma bucăților, calculat DOAR dacă L și toate lungimile bucăților sunt cunoscute:
- > 10 mm: rând „DEPOZIT”, cu restul, seria, capăt gol și suduri goale;
- între −10 mm și +10 mm inclusiv: fără rând DEPOZIT (tăierea și rotunjirile intră în toleranță);
- < −10 mm: fișa e BLOCATĂ („bucățile depășesc lungimea inițială”).

**TOTAL** = L, tipărit doar când DEPOZIT s-a putut calcula (sau restul e în toleranță). Altfel celula rămâne goală.

**Semnal** (fără blocaj): suma bucăților > 12,60 m și L necunoscut = „posibilă serie dublă / scrisă greșit”, afișat în fereastră.

**Sudurile unei bucăți** = „A – B”:
- B = codul sudurii de pe rândul bucății; lipsă = gol;
- A = codul sudurii de pe rândul ANTERIOR din același pachet: rândul cu cea mai mare `poz_in_pachet` mai mică decât a bucății, oricare tip de rând. Lipsă rând, lipsă cod sau mai multe rânduri cu acea poziție = gol;
- dacă ambele sunt goale, celula e goală; dacă doar una e cunoscută, se tipărește doar ea.

**Starea unei fișe**:
- „completă”: L cunoscut, toate lungimile cunoscute, toate sudurile cunoscute;
- „cu lipsuri”: se poate genera, iar golurile sunt vizibile în fereastră și în PDF;
- „blocată”: rest < −10 mm; nu se poate bifa.

## Fereastra
Buton „Fișe tăiere țeavă” în cartea CTC (antetul cărții, lângă celelalte unelte). E vizibil pentru cine poate citi cartea și are acces la proiect: aceeași verificare ca la citirea izometriei.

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
- **Pachetele**: keyset pe `id`. **Rândurile**: pe bucăți de pachete (`.in`), keyset pe `id`, până la pagina goală.
- **Magazia**: pe bucăți `.in` din seriile normalizate.
- **Erori**: orice eroare, pagină care nu avansează sau rezultat care atinge plafonul serverului = eroare vizibilă, fără nicio fișă (L18, L23).
- **Consistența**: citirile nu formează un instantaneu atomic al BD. O modificare făcută chiar în timpul citirii poate apărea parțial; fereastra arată ora citirii și butonul „Recitește”. Fișele sunt ciorne de tipărit și semnat, nu dovezi.
- **Token de generație (L24)** pe fiecare încărcare și pe generare: schimbarea cărții, a tronsonului sau a seriei, recitirea și închiderea ferestrei invalidează rezultatele în zbor. Descărcarea pornește doar dacă tokenul e încă valabil.

## PDF-ul
- O pagină A4 portret pe fișă: antetul, I), II), TOTAL, rubricile de jos goale. Desenele A–B și A–D–D–B se reproduc schematic.
- Celulele lipsă rămân goale (niciodată „DE COMPLETAT”). Textul e escapat.

## Teste (L25, date sintetice, rezultat așteptat scris independent)
- **Normalizare**: „ab-12.3 4”, „AB1234”, „ab 12/34” → aceeași fișă; fără serie → numărată, fără fișă.
- **Magazie**:
  - 0 / 1 / 2 rădăcini vizibile;
  - rădăcină anulată ignorată;
  - `lungime_mm` vs `lungime_m`;
  - eroare de interogare = fără fișe;
  - L scris are întâietate.
- **Rest**:
  - +11 mm → DEPOZIT 0,01 m;
  - +10, 0, −10 mm → fără DEPOZIT, TOTAL = L;
  - −11 mm → blocată.
- **Lungimi lipsă**: TOTAL și DEPOZIT goale, fișa „cu lipsuri”, generabilă.
- **O singură bucată montată**: fișă cu bucata + DEPOZIT.
- **Suduri**:
  - anterior existent → „A – B”;
  - prima poziție din pachet → doar B;
  - anterior fără cod → doar B;
  - poziție anterioară dublă → doar B;
  - bucata fără cod → doar A.
- **Semnal**: > 12,60 m fără L → afișat, fără blocaj.
- **Citire**:
  - paginare peste plafon → eroare;
  - schimbarea tronsonului în timpul citirii → rezultatul vechi ignorat;
  - închiderea ferestrei în timpul generării → nicio descărcare.
- **PDF**: o pagină pe fișă; fără nume / funcții; celule goale; escapare; pagină care nu încape → refuz.
- **Acces**, înaintea livrării: proba cu un cont CTC non-owner, cu și fără acces la registrul magaziei, plus eroare de interogare. Rezultatul se trece în PR.
