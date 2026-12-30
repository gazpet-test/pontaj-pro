# Jurnalul zilnic și situațiile de plată generate din ERP: studiu pe un model de lot

Data: 16–17.12.2026 · Stare: **studiu, doar documentație** (fără cod, fără migrare, fără date) · Cerut de owner, prin coordonatoare.

Legat de: `docs/executie/JURNAL_SANTIER.md` (specificația jurnalului din 04.12.2026, recomandările 1–7 de la §8, feliile J1–J8), `src/TabSituatiiPlata.jsx`,
`src/restDecontat/` (rest de decontat).

Reguli pentru acest document:
- Persoanele apar doar prin rol.
- Nu apar prețuri, valori, cantități reale, codurile devizelor proiectului sau codurile documentelor.
- Simbolurile de articol (ex. `TSC04B1`) sunt coduri de normă din catalogul public de devize. Ele apar doar ca exemple de formă.

Cifrele de mai jos sunt numărători, citite din fișierele de lucru ale lotului de pe NAS:
- un jurnal model;
- ofertele pe devize;
- situațiile lunare.

Exemplele concrete (devizul, rândul, cantitățile) sunt în nota internă a studiului, în afara repo-ului (§6).

---

## 0. Pe scurt

1. **Se poate, dar nu fără dezvoltare.** Jurnalul zilnic (în formatul beneficiarului) și cantitățile lunare din F3 (situația de lucrări pe
   deviz) au aceeași formă: **articolele ofertei × zilele**. ERP-ul are deja două lucruri:
   - articolele ofertei (`proiect_articole`, importate din F3 sau din liste de cantități);
   - raportul zilnic pe telefon.

   Îi lipsesc:
   - cantitatea zilei **pe articol de ofertă** (azi o ține doar pe activitate × obiect);
   - generatoarele în formatele beneficiarului;
   - regulile de reconciliere cu ce se facturează efectiv.
2. Comparația pe două luni reale (§2.4) arată o legătură **parțială**:
   - într-o lună, aproape toate rândurile F3 de mecanice sunt exact suma lunii din jurnal;
   - în cealaltă lună, doar puțin peste jumătate.

   Diferențele provin din articole care nu se țin în jurnalul de mecanice (civile, transport) și din cantități corectate la facturare. Până se
   lămuresc (întrebările din §6), **jurnalul nu poate fi tratat ca sursă unică a F3**.
3. Nimic din propunere nu se poate „pune azi” fără cod.
   - **Nu cer date noi de pe șantier:** importul ofertei (P1), importul istoricului din Excel (P2), raportul „ofertă vs realizat pe articol”
     (P3), F3 pe cantități generat din istoric, comparat cu F3 real (P6).
   - **Cer cod.** Pentru P2–P3 și P6 cer și un model de date nou. Migrările și funcțiile de server trec prin aprobarea owner-ului.
4. **Deciziile owner-ului:**
   - cine scrie cantitatea pe articol (recomandarea 4 din `JURNAL_SANTIER.md`, nedecisă încă);
   - dacă ERP-ul calculează și **valorile** (prețuri, ajustare cu indici) sau doar **cantitățile**;
   - cum se trece de la Excel (recomandarea 7: două săptămâni în paralel, apoi o dată fermă).

---

## 1. Ce am citit (NAS, dosarul modelului de jurnal al lotului, câteva sute de fișiere)

| Grup | Ce conține | Se citește |
|---|---|---|
| Jurnalul zilnic model (mecanice) | un `.xlsx` cu 3 foi: **Jurnal** (ziua), **Raport** (săptămâna), **Baza Date** (oferta × zilele) | da |
| Oferta financiară | câte un `.xls` pe deviz (peste o sută de devize, câteva mii de rânduri): lista cu cantități pe deviz (nr. rând, simbol, cantitate, UM, prețuri pe resurse) | da (toate) |
| Situațiile de plată lunare (mai multe luni) | centralizatorul situației, centralizatorul de cheltuieli pe obiectiv, calculul coeficientului de ajustare, borderoul, F3 pe deviz (`.docx`), extrasele de resurse (C6 / C7 / C8), PV-urile și certificatul de plată (PDF) | da (`.xls` / `.xlsx` / `.xlsb` / `.docx`) |
| Dispoziții de șantier | PDF | nedeschise |

**Fișiere care nu se pot citi:** niciuna dintre foile de calcul și niciunul dintre documentele Word. N-am deschis PDF-urile (scanări semnate și
certificate) și arhivele `.zip`.

---

## 2. Lanțul, așa cum e azi în Excel

### 2.1 Jurnalul zilnic (un fișier pe zi)

**Foaia „Jurnal”** e antetul zilei. Totul se scrie de mână; foaia are doar două formule. Conține:
- vremea: temperatura minimă și maximă, fenomenul, pauzele din cauza vremii;
- programul: intrare, ieșire, pauze, ore lucrate;
- șeful de șantier;
- utilajele prezente: tip, număr, funcționale sau nefuncționale;
- personalul pe categorii: TESA, sudori, lăcătuși, mașiniști, șoferi, NDT, necalificați, total;
- testele și probele;
- ordinele supervizorului, incidentele, dificultățile;
- materialele livrate, observațiile, „Lucrări executate”, anexele.

**Foaia „Baza Date”** conține **oferta întreagă, rând cu rând, cu o coloană pe fiecare zi calendaristică**, pe mai mult de un an.
- Rândurile sunt grupate pe obiect (tronson) și pe „stadiul fizic” (devizul).
- Coloanele unui articol:
  - simbolul, denumirea, UM;
  - cantitatea din ofertă (E);
  - notele de renunțare (F) și cele de comandă suplimentară (G);
  - **cantitatea revizuită `H = E − F + G`**.
- Totaluri calculate pe fiecare rând:
  - cele 7 zile ale săptămânii raportate (`SUMIF` pe data din antetul coloanelor);
  - **realizatul cumulat** până la ziua raportului, procentul și restul de realizat;
  - mesajul „CANTITATE DEPĂȘITĂ” când realizatul trece de cantitatea revizuită.
- Valorile scrise de mână sunt doar **cantitățile zilei**. Restul foii sunt formule, câteva sute de mii.

**Foaia „Raport”** (formularul beneficiarului) arată săptămâna curentă:
- doar rândurile cu activitate în săptămână, numerotate prin formulă din „Baza Date”;
- pe fiecare rând: ofertă, note, revizuit, zilele săptămânii, realizat total, rest.

### 2.2 Oferta pe devize

Câte un fișier pe deviz. Fiecare rând are: **nr. (001, 002 …), simbol, denumire, cantitate, UM, prețuri unitare pe material / manoperă /
utilaj / transport, valori**.

**Același simbol apare de mai multe ori în același deviz**, cu cantități diferite, în peste o sută de cazuri. Simbolul singur nu identifică
deci un rând. Cheia articolului deja folosită în ERP (rest de decontat, `fn_rest_decontat_cheie` în `20270105a`) este
**obiect | deviz | cod**, la care se adaugă **nr.** doar când codul se repetă. Lotul ăsta cere exact cazul cu „nr.”. Detaliile sunt la §4,
„Cheia”.

### 2.3 Situația lunară

1. **F3 pe deviz** („Situație de plată în perioada L/AAAA”, `.docx`, ieșit dintr-un program de devize). Cuprinde doar articolele executate în
   lună. Pe fiecare rând: **nr. rândului din ofertă**, simbol, UM, **cantitatea lunii**, prețurile unitare din ofertă, valorile.
2. **Borderoul**: valoarea lunii pe fiecare deviz, grupată pe obiect.
3. **Centralizatorul de cheltuieli pe obiectiv**: pe fiecare deviz,
   - oferta inițială, NR, NCS, valoarea revizuită;
   - realizat curent / anterior / cumulat;
   - restul de realizat;
   - ajustarea curentă / anterioară / cumulată;
   - pe fiecare certificat de plată, câte trei coloane: valoare, ajustare, rectificare.
4. **Calculul coeficientului de ajustare**: indicele lunii din buletinul statistic de prețuri, raportat la cel de referință. Din el ies valoarea
   ajustată și ajustarea.
5. **Centralizatorul situației**: totaluri, ajustare, cumulat pe obiectiv.
6. **Extrasele de resurse (C6 / C7 / C8)**: consumurile **calculate din normele de deviz** ale articolelor executate.
7. PV-urile semnate și certificatul de plată al beneficiarului.

### 2.4 Ce arată comparația pe cifre reale

Am comparat F3-ul de mecanice din două luni cu suma lunii din „Baza Date”, pe același **deviz și nr. rând**:

| Luna | Rânduri F3 egale exact cu jurnalul | Ce sunt diferențele |
|---|---|---|
| Luna A | ~85% | câteva rânduri de terasamente la culoar, unde F3 are mai puțin decât jurnalul; rânduri de transport cu 0 în jurnal |
| Luna B | ~55% | mai ales articole civile din subtraversări (beton, cofraje, armături), cu 0 în jurnalul de mecanice; o cantitate de țeavă diferită (lună cu F3 revizuit) |

Am comparat și oferta cu „Baza Date”, pe devizele prezente în ambele. **Toate devizele, cu o singură excepție, au aceleași rânduri, în aceeași
ordine și cu aceleași cantități.** Excepția are cantitățile schimbate, probabil revizuite.

Două luni nu dovedesc însă că ordinea și numerotarea rămân stabile la fiecare revizie de ofertă. Devizele de la o anumită categorie în sus
(probabil electrice, protecție catodică, fibră) nu apar deloc în jurnalul de mecanice.

**Concluzie:** jurnalul e sursa **principală** a cantităților de mecanice din F3, dar **nu singura**. La facturare cantitățile se corectează. Nu
știm încă după ce regulă se face corectura, cine o aprobă și în ce lună intră restul (§6).

---

## 3. Ce are deja ERP-ul (citit în cod)

| Nevoie | În ERP | Legat de articolul de ofertă? |
|---|---|---|
| Articolele ofertei pe devize | `proiect_articole`, cu istoric, cheie `fn_rest_decontat_cheie`, UM normalizat (`fn_rest_decontat_um`). Import din F3 `.docx` și din `.xls` / `.xlsx`, citite „best-effort” după antet (`src/devizParser.js`, `src/CatalogDevizPanel.jsx`, `fn_rest_decontat_confirma_baza`). NR / NCS în `executie_note_modificare` | **da** (este chiar articolul). Pe formularul concret al ofertei lotului importul nu e încă verificat |
| Obiectele și activitățile proiectului | `proiect_unitati` (cu codul obiectului), `proiect_activitati` (cu prefixele codurilor de deviz pe care le adună) | indirect, prin prefix |
| Raportul zilnic pe telefon | `rapoarte_zilnice` (antet: personal, utilaje, lucrări în text, probleme, plan, poze, vreme); `raport_lucrari` (cantitatea zilei pe **activitate × obiect**, scrisă prin `fn_raport_zilnic_salveaza`) | **nu** (doar prin activitate) |
| Personalul, utilajele, vremea zilei | pontajul pe șantier, utilajele propuse din raportul precedent și din alimentări, vremea automată | — |
| Deviz vs executat | `v_executie_tinte`, `src/DevizVsExecutatTab.jsx` (pe obiect × activitate, cu alertă la depășire) | prin activitate |
| Situații de plată | `executie_situatii_plata` (+ linii, ajustări): se **încarcă** borderoul și certificatul, apoi se compară și se facturează (`src/TabSituatiiPlata.jsx`) | nu |
| Rest de decontat pe articol | `executie_sl_detaliu` (+ linii): **F3 importat** din `.docx`, potrivit pe articol (`src/restDecontat/`), vederi `v_executie_rest_decontat*` | **da**, cu potrivire asistată, nu garantată pe orice rând |
| Suduri, NDT, probe de presiune, PVLA, fibră | Izometrie, buletine NDT, probe, CTC | nu |
| Export în formatul beneficiarului | doar centralizatorul Izometrie (`src/exportCentralizatorXlsx.js`) | — |

**Ce lipsește:**
- cantitatea zilei pe **articol de ofertă**;
- generatoarele pentru jurnal, F3, borderou și centralizatorul de cheltuieli (azi F3 doar se **citește**);
- tabelul de indici pentru ajustare și regulile contractuale ale ajustării;
- regulile de reconciliere jurnal ↔ facturat;
- puntea dintre lista de obiecte a raportului și tronsoanele din Izometrie / cartea tehnică (`JURNAL_SANTIER.md` §6.1).

---

## 4. Propunerea, în pași

Pașii au dependențe între ei (coloana „Depinde de”). Feliile J1–J8 sunt cele din `JURNAL_SANTIER.md` §7. Orice migrare sau funcție de server
din pașii de mai jos trece prin aprobarea owner-ului, cu probă pe clonă înainte.

| Pas | Ce | Cine / ecran | Depinde de | Date noi de pe șantier? | Decizie owner? |
|---|---|---|---|---|---|
| **P1** | **Oferta lotului în ERP**: toate devizele în `proiect_articole`, cu cheia existentă (vezi „Cheia” mai jos). Parserul `.xls` există. Se verifică pe formularul ofertei lotului și se completează doar unde nu citește. NR / NCS intră ca note | birou, catalogul de deviz | — | nu | nu |
| **P2** | **Istoricul din jurnalul Excel**: din „Baza Date”, o linie pe (articol, zi), potrivită pe cheie, cu previzualizare și refuz pentru ce nu se potrivește | birou, import | P1; regulile J5 (import istoric); tabelul cantităților pe articol (model de date nou) | nu | da: recomandarea 6 (import tot istoricul) |
| **P3** | **„Ofertă vs realizat pe articol”**: cantitatea revizuită (ofertă − NR + NCS), realizatul cumulat, restul, **depășirile**, **cantitățile pe rânduri neofertate**; filtru pe lună; export Excel. E același calcul ca în „Baza Date” | birou | P1, P2 | nu | nu |
| **P4** | **Cantitatea zilei pe articol, de la data trecerii.** Varianta A (recomandarea 4): telefonul scrie pe activitate; ERP-ul împarte pe articole după o **rețetă confirmată de birou**; articolele care nu țin de nicio activitate le scrie biroul direct; săptămâna e o propunere confirmată sau ajustată, cu motiv; fără rețetă, articolul apare „necunoscut”, nu cu o cifră calculată; specificația J6 se scrie înainte de cod. Varianta B: biroul scrie zilnic pe articole, într-o grilă | șef de șantier (telefon) + birou | J1–J3, J6 | da | **da**: A sau B |
| **P5** | **Jurnalul generat** în formatul beneficiarului (foile „Jurnal” și „Raport”, `.xlsx`). Antetul vine din raportul zilnic: vreme, program, personal din pontaj, utilaje, probleme, poze ca anexă. Lista săptămânii vine din P4. Câmpurile de text care lipsesc azi (teste, ordine, incidente, materiale) se adaugă în raportul zilnic | generat; biroul verifică și semnează | P4 | parțial (câmpurile noi) | da: ce câmpuri intră pe telefon |
| **P6** | **F3 lunar pe cantități**: pe deviz, rândurile cu cantitate în lună. Se **compară** cu F3 importat (`restDecontat`) și se listează diferențele, fără să le „repare”. Devine sursă abia după ce regulile de reconciliere (§6) sunt scrise și câteva luni la rând nu mai au diferențe nelămurite | birou | P2 (sau P4), regulile din §6 | nu | nu |
| **P7** | **Valorile**: preț × cantitate, borderou, centralizator de cheltuieli pe obiectiv (curent / anterior / cumulat / rest), ajustare cu indicii buletinului statistic. Cere: un tabel de indici, prețurile aplicabile pe revizia ofertei, regulile contractuale de ajustare, rotunjirile, rectificările și recuperările | birou | P6 | da (indicii lunari) | **da**: valorile în ERP sau în programul de devize |
| **P8** | **Extrasele de resurse (C6 / C7 / C8)**: cer normele de deviz (consum pe articol), pe care ERP-ul nu le are. Recomand să **rămână în programul de devize** | — | — | — | da (recomand: nu) |

**Cheia articolului.** Se folosește cheia existentă, `fn_rest_decontat_cheie(obiect, deviz, cod, nr)`, cu „nr.” obligatoriu acolo unde
codul se repetă în același deviz. Înainte de P1 se scriu regulile pentru:
- unicitatea pe proiect (aceeași cheie de două ori = refuz la import);
- o revizie de ofertă care renumerotează rândurile: corespondența veche → nouă se confirmă de birou, nu se ghicește;
- rândurile adăugate prin NCS: primesc nr. nou, cu legătura la notă.

**Verificarea față de ofertă (P3, P6).** Se semnalează:
- realizatul peste cantitatea revizuită;
- cantitatea pe un rând care nu e în ofertă;
- articolul fără rând de ofertă (neofertat), din care se propune o NCS.

O cantitate nepotrivită nu se taie și nu se rotunjește în tăcere: rămâne vizibilă, „nepotrivită”, până o lămurește biroul. Conversiile de UM
folosesc `fn_rest_decontat_um`; precizia (numărul de zecimale pe UM) se stabilește cu biroul.

**Ordinea recomandată:**
1. P1 → P2 → P3: utile imediat, ca verificare a jurnalului Excel actual.
2. P6, comparat cu F3 real pe câteva luni.
3. P4 + P5, după decizie.
4. P7, doar dacă owner-ul vrea și valorile.

---

## 5. Ce cere hotărârea owner-ului

1. **Cine scrie cantitatea pe articol** (recomandarea 4 din `JURNAL_SANTIER.md`): A (telefonul pe activitate + rețeta biroului, cu
   confirmarea săptămânală) sau B (biroul pe articole, zilnic).
2. **Valorile în ERP** (P7): da, cu indicii și centralizatorul de cheltuieli; sau nu, caz în care ERP-ul dă doar cantitățile și valorile
   rămân în programul de devize.
3. **Jurnalele civile și cele ale celorlalte categorii de devize**: intră în același jurnal sau au jurnal separat, ca acum.
4. **Trecerea de la Excel** (recomandarea 7): două săptămâni în paralel, apoi o dată fermă pe lot.

---

## 6. Întrebări pentru șeful de șantier al lotului

Le pune coordonatoarea. Sesiunile de cod nu le trimit direct. Variantele cu exemplele concrete (deviz, rând, cantități) sunt în nota internă
a studiului (paw-data), nu în repo.

**Jurnalul („Baza Date”)**
1. „Baza Date” e **singurul** loc unde se scriu cantitățile zilei? Există și alt fișier cu aceeași structură (civile, electrice, fibră,
   protecție catodică)?
2. Coloanele de note de renunțare și de comandă suplimentară sunt goale. Unde se țin NR / NCS și dispozițiile de șantier? Se trec vreodată aici?
3. Când același simbol apare de mai multe ori în același deviz, pe ce rând scrieți cantitatea zilei?
4. Ora din antetul coloanelor de zi (23:59) contează sau e doar formatul?
5. Cine completează zilnic „Baza Date” și din ce surse (rapoartele echipelor, măsurători, PV-uri)?
6. „Lucrări executate” din foaia „Jurnal” se scrie de mână sau se copiază din „Raport”?

**De la jurnal la F3**
7. La unele rânduri de terasamente, F3 are mai puțin decât suma lunii din jurnal. Restul se facturează luna următoare, s-a tăiat la
   verificarea dirigintelui sau altceva?
8. Rândurile de transport sunt în F3, dar au 0 în jurnal. Din ce document se iau (tonaj livrat)?
9. Articolele civile din subtraversări (beton, cofraje, armături) sunt în F3, dar nu în jurnalul de mecanice. Există un jurnal de civile?
10. La o lună cu F3 revizuit („rev.1”), cantitatea de țeavă diferă de jurnal. Ce s-a schimbat și cine a cerut?
11. Programul de devize care scoate F3: care este? Cantitățile se importă în el din Excel sau se tastează?
12. **O corectură a cantității la facturare**:
    - cine o propune și cine o aprobă;
    - în ce lună intră diferența;
    - se modifică și jurnalul sau doar F3;
    - unde rămâne urma?
13. **Rotunjirile**: câte zecimale pe UM (m, hm, mc, mp, buc, tonă)? Rotunjiți pe zi, pe lună sau doar în F3?
14. **NR / NCS**: când apare o notă, ce se schimbă în ofertă (cantitate, rânduri noi, numerotare)? Cum se reflectă în jurnal și în F3?

**Situația lunară**
15. În centralizatorul de cheltuieli: „curente” = suma F3 a lunii, „anterioare” = cumulatul situațiilor precedente? Când se folosește
    „rectificare”?
16. Ajustarea:
    - se calculează ca indicele lunii / indicele de referință × valoarea lunii?
    - pe tot sau doar pe anumite capitole?
    - de unde luați indicii?
    - ce se întâmplă când indicii provizorii devin definitivi?
17. Extrasele de resurse (C6 / C7 / C8) le scoate tot programul de devize? Le verifică cineva cu consumurile reale?
18. Borderoul folosește același șablon pentru toate loturile?

**Ce ar ajuta din ERP**
19. Dacă ERP-ul v-ar da zilnic jurnalul în formatul cerut și lunar F3 pe cantități, ce ați verifica înainte de trimitere? Ce nu trebuie să
    se schimbe niciodată în format?

---

## 6b. Răspunsuri primite

**18.12.2026, contabilitatea (întrebările 12, 15, 16).**

- **Corecturile (întrebarea 12).** Beneficiarul de obicei nu modifică situațiile trimise.
  - Cantitățile vin din jurnalele de șantier zilnice / săptămânale, verificate și semnate de diriginte. Din ele se fac situațiile (F3,
    centralizatoarele).
  - Actualizarea o verifică financiar beneficiarul, apoi emite certificatul de plată. Factura se face la 15 zile de la certificat, pe valorile
    din el.
  - Dacă beneficiarul are modificări financiare, respinge situațiile, iar ele se redepun ca **„rev.1”**, până la emiterea certificatului.
  - Pentru ERP: jurnalul semnat de diriginte e sursa cantităților. O corectură apare doar ca **revizie a situației** („rev.N”), înainte de
    certificat, nu ca modificare a jurnalului. P6 trebuie să păstreze reviziile unei situații ca versiuni (rev.0, rev.1 …). Factura pleacă din
    valorile certificatului, ca azi în `TabSituatiiPlata.jsx`.

- **Ajustarea nu se calculează la noi.** Formularul borderoului de ajustare vine de la beneficiar ca model Excel, cu formula de calcul în el. În
  luna decontării, firma completează doar două lucruri:
  - coeficientul lunii, din tabelul 15 al buletinului statistic de prețuri;
  - valoarea lucrărilor decontate în luna curentă, la valorile din contract.
- **Ce intră la ajustare:** F3, F4, organizarea de șantier și NCS-urile **cu corespondent în ofertă**. NCS-urile **fără corespondent în ofertă nu
  se actualizează**. Împărțirea se vede în centralizatorul de cheltuieli.
- Ca exemple de referință, contabilitatea indică un certificat de plată recent al altui lot și o situație cu borderoul ei de ajustare, aflate pe
  server (nume interne; nu se trec aici).

**Ce schimbă în propunere (P7):**
- ERP-ul **nu reimplementează formula de ajustare** și nu ține un model propriu de indici. Pentru fiecare lună dă intrările formularului
  beneficiarului:
  - valoarea decontată, împărțită pe categorii (F3 / F4 / organizare de șantier / NCS cu corespondent / NCS fără corespondent);
  - coeficientul lunii, scris de birou din buletinul statistic.
- Apare o cerință de date nouă: **fiecare NCS se marchează „cu / fără corespondent în ofertă”**. Marcajul hotărăște dacă valoarea ei se
  ajustează. Legătura e firească în `executie_note_modificare`, la nota NCS, și se decide la specificația P7.
- Ce înseamnă **F4** și cum se decontează **organizarea de șantier** (procent sau listă proprie) nu e încă lămurit. Vezi întrebările de mai jos.

**Rămase deschise:**
- a. Ce conține **F4** și cum se calculează **organizarea de șantier** în situație (procent sau listă proprie)?
- b. Al doilea punct al răspunsului e tăiat („…zul în Certificatul de plată”). Ce spunea despre coloana „rectificare” din centralizatorul de
  cheltuieli și despre trecerea indicilor provizorii la definitivi: se face o regularizare a ajustării deja decontate, în ce lună?
- c. Formularul de ajustare al beneficiarului e același la toate loturile și în toate lunile, sau se schimbă?

---

## 7. Ce nu face acest studiu

- Nu schimbă cod, baza de date sau date reale. Nu importă nimic.
- Nu propune schema finală. Tabelele noi (cantitatea zilei pe articol, indicii, reconcilierea) se scriu într-o specificație separată, după
  deciziile din §5 și răspunsurile din §6.
- Nu acoperă PDF-urile semnate și certificatul de plată. Ele rămân încărcate ca acum (`TabSituatiiPlata.jsx`).
