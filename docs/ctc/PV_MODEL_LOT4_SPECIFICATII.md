# CTC — documentele din cartea-model a altui lot pe care le generăm din ERP: specificații

Data: 13.12.2026 · Stare: **specificație, fără cod și fără migrare** · Spec-mamă: `docs/ctc/SPEC_CARTE_TEHNICA_TRONSOANE.md`
Legat de: `docs/ctc/GENERARE_TABEL_SUDURA_VT.md` (tiparul generatoarelor), `docs/ctc/S4_PVLA.md`, `docs/ctc/S6_SUBTRAVERSARI.md`.

Decizia owner-ului (13.12.2026): cartea tehnică a lotului nostru și cartea unui lot vecin al aceleiași lucrări trebuie să aibă **același
format**; documentele pe care cartea-model le are și noi nu, le generăm din ERP. Codul se scrie după închiderea cărții în lucru.

Modelul a fost citit ca date (formulare Word / Excel / PDF completate de mână, pe un tronson). În acest document nu apar nume de persoane,
de firme terțe, prețuri sau cifre din model; exemplele de valori sunt inventate. Persoanele apar doar prin rol.

**Reguli comune tuturor generatoarelor de mai jos** (aceleași ca la generatoarele existente din `src/ctc`):
- documentul se generează ca **ciornă, fără semnături**; rubricile de semnătură rămân goale, cu rolurile alese în fereastră, fără valori implicite;
- antetul comun: executant, beneficiar, obiectiv, lot, punct de lucru (tronson) — din carte (`ctc_carti`) și din tronson (`executie_tronsoane`);
- „Nr. … din …” rămâne cu puncte dacă nu e completat în fereastră;
- ce nu are sursă în ERP se introduce în fereastră sau rămâne gol, cu **avertisment înainte de generare**; nimic nu se inventează și nu se estimează;
- generatorul nu înlocuiește un fișier pus de om pe poziție; regenerarea atinge doar ciorna generată;
- textele standard (faza, baza verificării, concluziile) sunt **parametri de configurare pe carte**, nu texte fixe în cod: diferă de la un lot la altul (caiet de sarcini, număr de proiect).

Ordinea de mai jos este ordinea aprobată de owner: (2) fără date noi → (3) cu fereastră de completare → (4) cu date de lansare noi în ERP.
(Punctul 1 din listă, îmbunătățirile la generatoarele existente, este în afara acestui document.)

---

## 2. Documente fără date noi

### 2.1 Inventarul sudurilor pe pachetul de probă

**Poziția din carte:** nu există azi. Poziție nouă pe tronson, în capitolul schemelor: „Inventar suduri — pachet de probă”, lângă
„Schemă izometrică / red mark”.

| Câmpul modelului (o linie pe sudură) | Sursa din ERP | Stare |
|---|---|---|
| Lot | cartea (`ctc_carti`) | există |
| Nr. sudură | `executie_tevi.sudura_cod` (cu marcajul de refacere din `sudura_refacuta`) | există |
| Nr. pachet de lansare | `executie_pachete_lansare.cod_document_full` + `revizie` | există |
| Nr. situație de lucrări în care a fost inclusă | — | **lipsește**: nu există legătură sudură → situație de plată |
| Tronson | `executie_tronsoane.cod` | există |
| Clasa de locație | `sud_clase_interval` (clasă pe interval de km) | tabelul există, **gol** pe lucrarea în curs |
| Element amonte: tip, diametru, grosime, lungime, serie, șarjă | rândul din pachet de dinaintea sudurii (`tip_rand`, `dimensiune`, `lungime_m`, `serie_unica`, `sarja`) | există |
| Element aval: aceleași câmpuri | rândul următor din pachet | există |
| Coordonate X, Y, Z | `sud_coordonate` (x, y, z pe cod de sudură) | tabelul există, **gol** pe lucrarea în curs |

**Reguli:**
- o linie pe fiecare sudură a pachetului (sau a tuturor pachetelor tronsonului, în ordinea km-ului); „amonte / aval” = vecinii din pachet,
  în ordinea pozițiilor; la prima și la ultima sudură a pachetului, vecinul lipsă se ia din pachetul alăturat al aceluiași tronson, altfel rămâne gol cu avertisment;
- diametrul și grosimea se citesc din `dimensiune` cu același cititor ca la PVRC (acceptă „610X8.8”, „610x8,8”, „610.00X10.00 15°”); la curbe, tipul include unghiul;
- sudurile marcate eliminate (`sud_suduri_eliminate`) nu apar;
- coloanele fără date (situația de lucrări, clasa de locație, coordonatele) apar **goale**, nu se scot din tabel, ca formatul să rămână cel al modelului;
  rezumatul din fereastră spune câte suduri nu au clasă și câte nu au coordonate;
- format: A4 culcat, tabel pe mai multe pagini, cu capul repetat.

**Ce lipsește ca să fie complet:** (a) încărcarea coordonatelor topo ale sudurilor (există locul, `sud_coordonate`); (b) clasele de locație pe
intervale de km (există locul, `sud_clase_interval`); (c) numărul situației de lucrări — de hotărât: câmp completat în fereastră pentru tot
pachetul, sau coloană lăsată goală.

### 2.2 Declarația de conformitate a lucrărilor executate

**Poziția din carte:** nu există azi. Poziție nouă: „Declarație de conformitate a lucrărilor executate”. În model este pe tronson
(în capitolul documentelor permanente). De hotărât cu CTC: una pe lot sau câte una pe tronson (generatorul le acoperă pe amândouă: tronsonul e opțional).

| Câmpul modelului | Sursa din ERP | Stare |
|---|---|---|
| Nr. … din … | fereastră | — |
| Executant: denumire, sediu | datele firmei (aceleași ca în antet) | există denumirea; sediul — parametru de configurare |
| Autorizația ANRE a executantului: număr, tip | pozițiile de autorizații ale firmei din carte (`docs/ctc/AUTORIZATII_CARTE_TEHNICA.md`) | de verificat dacă numărul și tipul sunt câmpuri sau doar fișier; altfel fereastră |
| Denumirea obiectivului, lot, tronson | `ctc_carti.denumire_obiectiv`, tronsonul ales | există |
| Beneficiar | `ctc_carti.beneficiar_nume` | există |
| Proiectant | — | **lipsește**: parametru pe carte / fereastră |
| Acord contractual nr. … din … | `ctc_carti.numar_contract`, `data_contract` | există |
| Sector / tronson | tronsonul ales (sau „tot lotul”) | există |
| Textul declarației (4 paragrafe: conformitatea cu proiectul și modificările aprobate; documentele de calitate care o susțin; limitarea la lucrările proprii; scopul — cartea tehnică) | text standard, parametru de configurare | de scris o dată |
| Semnatar: funcția reprezentantului legal | rubrică goală, cu funcția din fereastră | — |

**Reguli:** o pagină A4; fără niciun nume implicit; data rămâne cu puncte dacă nu e completată. Declarația nu se generează dacă lipsește
denumirea obiectivului sau contractul (avertisment blocant), pentru că fără ele documentul nu identifică lucrarea.

### 2.3 Fișa de sinteză a documentației (formularul beneficiarului, „Anexa nr. 2”)

**Poziția din carte:** nu există azi. Poziție nouă: „Sinteza documentației — Anexa nr. 2”. În model este pe tronson; formularul e al
beneficiarului (tabel Excel cu instrucțiuni de completare). De confirmat cu CTC dacă se cere pe tronson sau pe lot.

Formularul are trei părți. Cele mai multe rubrici sunt „există documentul? da / nu + număr”, deci se pot completa din starea pozițiilor cărții.

| Rubrica formularului | Sursa din ERP | Stare |
|---|---|---|
| **Informații generale:** denumirea conductei, proprietar, operator, proiectant general, antreprenor general | carte + parametri | proprietarul, operatorul și proiectantul: **lipsesc**, parametri pe carte |
| Documentație de proiectare: nr. proiect; autorizație de construire (nr., emitent) | carte; poziția „autorizație de construire” | nr. proiect: parametru pe carte; emitentul: fereastră |
| **Documentație privind execuția:** antreprenor general, subcontractori | carte; subcontractorii: de verificat dacă `sud_pachete_subcontractor` îi ține ca listă, altfel fereastră | de verificat |
| Responsabili de lucrare (antreprenor, beneficiar), diriginte, nr. autorizație | semnatarii cărții (`ctc_carte_semnatari_externi`, deciziile pe roluri) | există ca roluri; numerele de autorizație: fereastră |
| Ordin de începere, PV predare-primire amplasament | pozițiile generale ale cărții | există (stare + fișier) |
| PV lucrări ascunse: culoar și șanț, foraj la subtraversări, lansare în șanț | pozițiile PVLA pe tronson; `ctc_subtraversari` | există ca poziții; „lansare” vezi §4 |
| Lista sudorilor autorizați; tabele cu execuția sudurilor; „a fost respectată tehnologia de sudare?”; nr. omologare procedeu | tabelul sudorilor, tabelul de execuție, registrul de proceduri (`ctc_proceduri_sudare`) | există |
| Examinare vizuală: certificate; număr / procent suduri respinse și admise; buletine pentru cele respinse inițial | buletinele VT confirmate (`sud_buletine`, `sud_buletin_randuri.rezultat`) | există — procentele se **calculează** |
| Examinare nedistructivă (în formular „gama”; la noi ultrasunete): buletine; număr / procent respinse și admise; buletine pentru respinse | buletinele PA-UT / PM confirmate | există — se calculează; denumirea metodei se scrie cum e pe buletine, cu mențiunea „teavă controlată integral cu ultrasunete” |
| Material tubular: dimensiune, tip oțel, producător, lungime, nr. bucăți; material pentru clasa specială | pachetele (`executie_tevi`: dimensiune, lungime, număr) | dimensiunea, lungimea, bucățile: există; **producătorul și tipul de oțel pe grosime: lipsesc** (vin din certificatele 3.1; parametru / fereastră) |
| Izolație: certificate; tipul izolației; PV verificare vizuală; PV continuitate | pozițiile de izolație; PV verificare izolație generat | există; tipul izolației: parametru |
| PV ale fazei „lansarea conductei” | vezi §4.1 | după §4 |
| Armături și materiale: robinete (tip, DN, acționare, închidere), separatoare, flanșe electroizolante, prize de potențial, borne, dispozitive de aerisire, electrozi, grund | pozițiile de certificate de materiale | există doar ca „are certificat”; detaliile armăturilor: fereastră |
| Cuplarea conductei: scoasă din funcțiune / sub presiune | — | fereastră |
| Probe de presiune: rezistență (fluid, PV + diagrame, aparatură verificată metrologic), etanșeitate (presiune constantă?), presiunea pe fiecare clasă de locație și lungimea pe clasă | probele (§3.1), `sud_clase_interval` | după §3.1; clasele: tabel gol azi |
| Întregiri după probe: controlul sudurilor, rapoarte de izolare a sudurilor de întregire | buletinele și PV-urile de izolație ale sudurilor de întregire | există dacă sudurile de întregire sunt în pachet |
| Carnet de dispoziții de șantier (numere) | pozițiile „dispoziție de șantier” | există |
| Schemă izometrică, redare în circuitul agricol, diagramă de potențial (protecție catodică) | pozițiile respective | există ca stare a poziției |
| **Schema de montaj:** tabel cu km de la – până la, diametru, grosime, tip oțel, clasă de locație, tip traseu | pachetele (schimbările de grosime pe km), `sud_clase_interval`, subtraversările | diametru / grosime pe km: există; clasa și tipul de traseu: parțial |
| Întocmit, responsabil lucrare | rubrici goale, roluri din fereastră | — |

**Reguli:**
- ieșirea este **Excel**, în așezarea formularului (beneficiarul îl cere ca atare), nu PDF; generatorul completează celulele și lasă restul neatins;
- „da / nu” la o rubrică de document = poziția corespunzătoare din carte are fișier (sau e „nu se aplică”, caz în care se scrie „nu e cazul”);
  legătura rubrică → poziție se ține într-un tabel de corespondență pe profilul cărții, nu în cod;
- procentele de suduri respinse / admise se calculează doar din buletinele **confirmate**; dacă există buletine neconfirmate pe tronson, fereastra avertizează și scrie câte;
- rubricile fără sursă rămân goale și sunt listate în rezumat („de completat de mână: …”).

**Ce lipsește:** parametrii pe carte (proprietar, operator, proiectant, nr. proiect, tipul izolației, tipul de oțel și producătorul pe
grosime), clasele de locație pe km, și formularul gol al beneficiarului ca șablon (de cerut CTC-ului, cu instrucțiunile lui de completare).

---

## 3. Documente cu fereastră de completare

### 3.1 Proces-verbal de probă de presiune (rezistență / rezistență și etanșeitate)

**Poziția din carte:** „PV probă de presiune” (poziție generală, există, azi fără fișier). În model e câte un PV pe probă și pe tronson
(unul pentru rezistența cu apă, unul pentru rezistență + etanșeitate cu aer). Pe poziție stă un singur fișier, deci generatorul produce
**un PDF cu câte o pagină pe probă**, în ordinea tronsoanelor și a datelor.

| Câmpul modelului | Sursa din ERP | Stare |
|---|---|---|
| Titlu: „probă de rezistență hidraulică” / „probă de rezistență și etanșeitate” | tipul etapei (`executie_probe_etape.etapa`, `fluid`) | modulul de probe există, **gol** pe lucrarea în curs |
| Nr. / data | fereastră; data din `data_final` a etapei | — |
| Număr proiect; număr plan longitudinal (planșa); caiet de sarcini | parametri pe carte; planșa din configurația tronsonului | nr. proiect: parametru; planșa: există la tronsoanele configurate |
| Tronsoane și lungime („T… L = … m”) | tronsonul de probă (`executie_probe_tronsoane`: km de la – până la) | gol azi |
| Manometru înregistrator: serie, data verificării metrologice | lista de aparate (aceeași ca la PV-ul de verificare a izolației) | de verificat dacă manometrele sunt în listă; altfel fereastră |
| Presiunea de probă: conform proiect / realizată (bar) | `presiune_proba_bar` (proiect), presiunea realizată: fereastră sau `presiune_curenta_bar` | parțial |
| Fluid de probă (apă / aer) | `fluid` | există câmpul |
| Temperatura fluidului de probă (°C) | — | **lipsește**: fereastră |
| Timp de menținere (ore) | `durata_ore` | există câmpul |
| Temperatura mediului la punerea și la ridicarea diagramei (°C) | — | **lipsește**: fereastră |
| „Proba a fost executată conform …” | parametru (proiectul tehnic) | — |
| Rezultat: fără deformații plastice vizibile; fără scăpări la suprafețele de etanșare; „rezultatele sunt pe diagramele anexate nr. …” | `rezultat` al etapei; numărul diagramei: fereastră | — |
| Concluzie (corespunzătoare / necorespunzătoare) | din `rezultat` | — |
| Semnături: executant (șef de șantier, RTE), beneficiar (diriginte), proiectant | roluri din fereastră, rubrici goale | — |

**Fereastra:** pentru fiecare probă a tronsonului — o linie cu datele din ERP (dacă proba e înregistrată) și câmpurile de completat:
numărul și data PV-ului, seria manometrului (din listă), presiunea realizată, temperatura fluidului, temperaturile mediului, numărul
diagramei. Ce s-a completat se **păstrează** (pe etapa probei), ca regenerarea să nu ceară din nou datele.

**Reguli:**
- dacă proba nu e înregistrată în modulul de probe, fereastra permite introducerea ei întreagă (tronson, km, tip, fluid, presiune, durată,
  dată) — dar scrierea se face în tabelele de probe, nu doar în PDF, ca fișa de sinteză (§2.3) și PV-ul de fază determinantă să citească aceleași date;
- presiunea realizată mai mică decât cea din proiect → avertisment blocant (documentul ar atesta o probă necorespunzătoare ca fiind bună);
- data verificării metrologice a manometrului mai veche decât valabilitatea ei la data probei → avertisment;
- o probă care acoperă mai multe tronsoane (sau o parte dintr-un tronson vecin) scrie toate tronsoanele și lungimile lor în rubrica „Tronsoane”.

**Ce lipsește:** probele lucrării în curs nu sunt introduse în ERP (modulul e gol); câmpuri noi pe etapa de probă pentru temperatura
fluidului, temperaturile mediului, presiunea realizată la vârf, seria manometrului și numărul diagramei (cer migrare — se decide la implementare).

### 3.2 Raport — operațiunea de uscare a conductei

**Poziția din carte:** nu există azi. Poziție nouă lângă probă: „Raport uscare conductă” (generală, cu câte o pagină pe operațiune). În
model sunt două rapoarte pe același interval, din zile diferite. De confirmat cu CTC că uscarea se face și se documentează pe lotul nostru.

Modulul de uscare există deja în Execuție (`executie_uscari` + încărcări, poze, jurnal) și are aproape toate câmpurile formularului:

| Câmpul modelului | Sursa din ERP (`executie_uscari`) | Stare |
|---|---|---|
| Data operațiunii | `data_operatie` | există |
| Tronson; de la km; la km; lungime (m) | `tronson`, `km_de_la_m`, `km_pana_la_m`, `lungime_m` | există |
| Temperatura exterioară | `temperatura_c` (+ sursa) | există |
| Denumirea constructorului | `constructor` | există |
| Utilaje / echipamente: denumire, nr. bucăți | `utilaje` | există |
| Perioada: ora începerii, ora finalizării; durata | `ora_inceput`, `ora_final` (durata se calculează) | există |
| Configurația ansamblului de pistoane: PIG metalic, piston poliuretan, bureți spumă (bucăți) | `pig_metalic_buc`, `piston_pu_buc`, `bureti_buc` | există |
| Cântărirea bureților 1, 2, 3: la intrare / la ieșire (kg) | `cantariri` | există |
| Punct de rouă: valoare (°C), locul măsurării | `punct_roua_c`, `punct_roua_loc` | există |
| Presiunea în spatele buretelui (bar); timp de deplasare (min); viteza medie (m/s) | `presiune_bar`, `timp_deplasare_min`; viteza = lungime / timp | există (viteza se calculează) |
| Observații | `observatii` | există |
| Concluzie pentru tronson: conform / neconform | `concluzie` | există |
| Semnături constructor / beneficiar: nume, funcție | `semn_constructor_*`, `semn_beneficiar_*` | există; în ciornă rubricile rămân goale |

**Reguli:** generatorul din carte **nu are fereastră proprie de date**: citește operațiunile închise ale proiectului pe intervalul de km al
tronsonului și le redă în așezarea formularului (o pagină pe operațiune). Operațiunile anulate nu apar. Dacă nu există nicio operațiune
închisă, poziția rămâne fără fișier și fereastra trimite la modulul de uscare. Concluzia „neconform” se redă ca atare, nu se ascunde.

**Ce lipsește:** doar datele (pe lucrarea în curs nu e nicio operațiune de uscare înregistrată) și poziția din carte.

---

## 4. Documente pe lansări (cer date de lansare în ERP)

Cele cinci documente de mai jos au aceeași identificare: **tronson + intervalul de km al unei lansări + lungimea**. În model, fiecare PV
se face pe o lansare (o porțiune de fir lansată în șanț într-o zi), nu pe tronsonul întreg. De aceea toate depind de §4.6.

Formularul comun „Proces-verbal pentru verificarea calității lucrărilor ce devin ascunse” are aceleași rubrici la toate: titlul fazei ·
Nr. … din … · „Faza din lucrare supusă verificării” · „Elemente de identificare (sector, porțiune, ax, cotă)” · „Verificările s-au făcut
în baza prevederilor …” (proiect, capitol din caietul de sarcini, schemă de montaj) · Concluzii · „Se poate trece la …” · semnături
(executant: șef de șantier, RTE, responsabil calitate; beneficiar: diriginte; proiectant, unde e cazul).
Registrul PVLA din ERP (`ctc_pvla`: `faza_cod`, `localizare`, `cantitati`, `planse`, `proiect_nr`, `concluzie`, `se_poate_trece_la`,
`semnatari_alesi`, texte și șabloane pe profil) are deja aceste rubrici; generatoarele de aici sunt **faze noi** în același mecanism, nu un mecanism paralel.

### 4.1 PV de lansare a conductei

**Poziția din carte:** nu există ca atare; cea mai apropiată este „PVLA montaj fir conductă (sudare pe rampă / în șanț)”. De hotărât cu
CTC: poziție nouă „PVLA lansare conductă” pe tronson (recomandat, ca să fie același cuprins ca modelul) sau documentul intră pe poziția de montaj fir.

| Câmpul modelului | Sursa din ERP | Stare |
|---|---|---|
| Faza: „Lansare conductă în poziție definitivă” | text pe fază | parametru |
| Identificare: tronson, de la km … până la km …, lungimea | lansarea (§4.6) | **lipsește** |
| Baza verificării: proiect, caiet de sarcini | parametri pe carte | parametru |
| Concluzii: modul de lansare (mecanizat), numărul și felul utilajelor, mijloacele de prindere | lansarea (§4.6: utilaje) sau fereastră | **lipsește** |
| „După lansare se poate trece la execuția sudurilor de cuplare în firul conductei” | text pe fază | parametru |

### 4.2 Buletin de verificare a continuității izolației în timpul lansării

**Poziția din carte:** nu există azi; verificarea izolației este în „PV verificare izolație” (generat, pe porțiuni de 500 m). De confirmat
cu CTC dacă beneficiarul cere buletinul separat; dacă da, poziție nouă pe tronson: „Buletin verificare izolație la lansare”.

| Câmpul modelului | Sursa din ERP | Stare |
|---|---|---|
| Nr. / data | fereastră; data lansării | — |
| Materialul tubular: diametru × grosime și clasa de locație (câte o linie pe grosime) | pachetul, pe intervalul lansării; `sud_clase_interval` | grosimile: există; clasa: tabel gol |
| „Verificarea s-a făcut între km … și km …, pe o lungime de … m” | lansarea (§4.6) | **lipsește** |
| Tipul izolației | parametru pe carte | parametru |
| Baza: proiect, caiet de sarcini (protecția pasivă) | parametri | parametru |
| Aspect: corespunzător / necorespunzător; continuitate: corespunzător / necorespunzător | fereastră (implicit nebifat) | — |
| Echipamentul folosit (detector de continuitate) | lista de aparate, cu seria valabilă la data lansării — aceeași regulă ca la PV verificare izolație | există |
| Concluzie: tensiunea de verificare (kV); „izolația nu a fost deteriorată în timpul lansării” | tensiunea: parametru pe tipul de izolație; text pe fază | parametru |
| Semnături (din partea constructorului) | roluri, rubrici goale | — |

**Reguli:** se refolosește citirea din generatorul PV de verificare a izolației (grosimi pe interval, aparatul după dată); diferența este
că intervalul vine din lansare, nu din împărțirea pe 500 m. Dacă lansarea nu are dată, aparatul nu se poate alege → avertisment blocant.

### 4.3 PVLA săpătură șanț

**Poziția din carte:** „PVLA săpătură șanț” (pe tronson, există; azi cu scanări). Generatorul produce câte o pagină pe lansare.

| Câmpul modelului | Sursa din ERP | Stare |
|---|---|---|
| Faza: „Săpătură șanț pentru montarea conductei” | text pe fază | parametru |
| Identificare: tronson, de la km … până la km … | lansarea (§4.6) | **lipsește** |
| Baza: proiect, capitolul din caietul de sarcini | parametri | parametru |
| Concluzii: lungimea șanțului (m); volumul de pământ excavat (aproximativ, sute de mc) | lungimea: din lansare; volumul: fereastră (sau calculat din secțiunea-tip a șanțului, dacă e dată ca parametru — de hotărât; implicit **nu** se calculează) | parțial |
| Modul de realizare (mecanizat / manual); curățarea de corpuri tari; depozitarea solului; respectarea cotelor | texte pe fază, cu alegerea modului în fereastră | parametru |
| „Se poate trece la montajul conductei în poziție definitivă” | text pe fază | parametru |

### 4.4 PVLA astupare șanț

**Poziția din carte:** „PVLA astupare șanț” (pe tronson, există; azi cu scanări).

| Câmpul modelului | Sursa din ERP | Stare |
|---|---|---|
| Faza: „Astupare șanț conductă” | text pe fază | parametru |
| Identificare: tronson; **unul sau mai multe intervale** „de la km … până la km …, pe o lungime de … m” | lansările alese (§4.6); intervalele subtraversărilor se scot (`ctc_subtraversari`) | **lipsește** |
| Baza: proiect, capitol caiet de sarcini, **schema de montaj** (planșa) | parametri; planșa tronsonului | parțial |
| Concluzii: măsurători topografice făcute înainte; astupare manuală + mecanizată cu pământul din săpătură; protejarea izolației; montarea tubului pentru fibra optică (poziția față de conductă); umplutura în straturi compactate | texte pe fază; mențiunea despre fibra optică doar dacă tronsonul are fibră (`executie_fibra_intervale`) | parametru |
| „Se poate trece la redarea terenului” | text pe fază | parametru |

**Regulă:** un PV de astupare poate acoperi mai multe intervale neadiacente (modelul are două); fereastra lasă alegerea mai multor lansări
și scrie fiecare interval pe rândul lui, cu lungimea lui.

### 4.5 PVLA curățare (sablare) la suduri și curbe + buletinul de verificare a curățării, cu „suduri de la – până la”

**Poziția din carte:** „PVLA curățare suprafețe metalice (sablare) — suduri / curbe” (pe tronson, există; azi cu scanări). Generatorul
produce PV-ul și buletinul-anexă în același PDF.

PV-ul:

| Câmpul modelului | Sursa din ERP | Stare |
|---|---|---|
| Titlu: „Verificarea calității curățirii sudurilor înaintea aplicării izolației anticorozive exterioare” | text pe fază | parametru |
| Identificare: tronson, **de la sudura … până la sudura …, un număr de … suduri și … curbe**, „conform anexei la buletin” | pachetul: sudurile din intervalul ales, numărate; curbele = rândurile `tip_rand = 'curba'` din interval | **există** |
| Baza: proiect, caiet de sarcini (protecția pasivă la suduri) | parametri | parametru |
| Concluzii: îndepărtarea urmelor de sudură; degresarea; sablarea (sortul de nisip, gradul de curățare); îndepărtarea prafului | texte pe fază; sortul și gradul: parametri | parametru |
| „Se poate trece la aplicarea izolației” | text pe fază | parametru |

Buletinul-anexă:

| Câmpul modelului | Sursa din ERP | Stare |
|---|---|---|
| „Verificarea s-a făcut la … suduri și … curbe, de la km … până la km …” | pachetul (număr) + km-ul primei și ultimei suduri (`poz_km_m`) | există |
| Aspect / grad de pregătire / rugozitate: corespunzător – necorespunzător | fereastră (implicit nebifat) | — |
| Echipamentul de verificare (rugozimetru) | lista de aparate; altfel fereastră | de verificat |
| Tabel: nr. crt., sudura, tip (țeavă / curbă), dimensiune, aspect, grad de pregătire, rugozitate (valoare măsurată) | sudura, tipul, dimensiunea: din pachet; aspect și grad: valorile alese în fereastră, aceleași pe toate rândurile; **rugozitatea măsurată: lipsește** | parțial |

**Reguli:**
- intervalul se alege prin **prima și ultima sudură** (în ordinea pachetului), nu prin km; fereastra arată câte suduri și câte curbe intră;
- sudurile de întregire și cele refăcute din interval apar cu codul lor curent; cele eliminate nu apar;
- rugozitatea: modelul are valoare măsurată doar la unele suduri și „/” la restul. Generatorul lasă coloana goală (sau „/”) și permite
  completarea valorilor măsurate în fereastră, pe rândurile alese; nu pune o valoare implicită;
- acest document **nu depinde de datele de lansare** — poate fi făcut înaintea celorlalte din §4.

### 4.6 Ce date de lansare trebuie introduse în ERP

Azi „lansarea” există doar ca dată pe pachet (`executie_pachete_lansare.data_lansare`), completată la puține pachete, iar un pachet nu
coincide neapărat cu o lansare (un pachet final acoperă tot tronsonul). Pentru §4.1–4.4 e nevoie de o evidență proprie:

**O lansare = o porțiune de fir pusă în șanț.** Câmpuri:

| Câmp | Obligatoriu | La ce folosește |
|---|---|---|
| Tronson | da | toate |
| Km de la, km până la (m) | da | identificarea din toate PV-urile; alegerea grosimilor și a sudurilor din pachet |
| Lungime (m) | calculată, cu posibilitatea de a o scrie de mână dacă diferă | toate |
| Data lansării | da | data PV-urilor; seria aparatului valabilă la acea dată |
| Prima și ultima sudură a porțiunii | opțional (se propun din pachet, după km) | sablare / izolare „de la – până la” |
| Mod de lansare și utilaje (număr, fel), mijloace de prindere | opțional | PV de lansare |
| Săpătură: data, mod (mecanizat / manual), volum excavat | opțional | PVLA săpătură |
| Astupare: data, mod | opțional | PVLA astupare |
| Observații; legătura cu jurnalul de șantier (ziua) | opțional | verificare încrucișată |

**De unde vin datele:** din PV-urile de lansare semnate pe hârtie, din jurnalul de șantier și din pachete; pentru tronsoanele deja executate,
CTC confirmă o listă propusă (tronson, dată, km, lungime) înainte de introducere. Introducerea se face de CTC în ecran (sau prin import
dintr-un tabel confirmat), cu regulile obișnuite de previzualizare și aprobare pentru date reale.

**Reguli de validare:** lansările aceluiași tronson nu se suprapun pe km; suma lungimilor nu depășește lungimea pachetelor tronsonului
(avertisment, nu blocaj — există întregiri); intervalele subtraversărilor executate prin foraj se marchează separat (acolo nu e săpătură
deschisă și nici „lansare” în sensul PV-ului).

**De hotărât la implementare (cere migrare):** tabel nou pentru lansări sau extinderea celor existente (`ctc_carte_unitati` are deja
`km_start_m`, `km_end_m`, `segmente` pe tronson). Recomandare: tabel propriu, legat de tronson și de carte, pentru că o lansare are dată și
utilaje, iar o unitate a cărții nu.

---

## 5. Poziții noi în carte (rezumat)

| Document | Poziție azi | Propunere |
|---|---|---|
| Inventar suduri — pachet de probă | nu există | nouă, pe tronson |
| Declarație de conformitate a lucrărilor executate | nu există | nouă (pe lot sau pe tronson — de confirmat) |
| Sinteza documentației — Anexa nr. 2 | nu există | nouă (Excel) |
| PV probă de presiune | există (generală) | rămâne; generator cu o pagină pe probă |
| Raport uscare conductă | nu există | nouă, lângă probă |
| PVLA lansare conductă | nu există | nouă, pe tronson (sau pe „montaj fir”) |
| Buletin verificare izolație la lansare | nu există | nouă, pe tronson — dacă o cere beneficiarul |
| PVLA săpătură șanț / astupare șanț / curățare (sablare) | există, pe tronson | rămân; generatoare cu o pagină pe lansare / interval |

Pozițiile noi se adaugă în profilul cărții (versiune nouă de profil), nu direct într-o carte în lucru.

## 6. De confirmat cu CTC înainte de implementare

1. Declarația de conformitate: pe lot sau pe tronson? Cine semnează (funcția)?
2. Fișa de sinteză: se cere pe tronson sau pe lot? Avem formularul gol și instrucțiunile beneficiarului?
3. Inventarul sudurilor: se completează coloana „situația de lucrări”? De unde vin coordonatele sudurilor (ridicarea topo)?
4. S-a făcut uscare pe lotul nostru? Dacă da, de unde se iau datele (modulul de uscare e gol pe lucrare).
5. PV-ul de lansare: poziție separată sau pe „montaj fir conductă”?
6. Buletinul de izolație la lansare: îl cere beneficiarul separat de PV-ul de verificare a izolației?
7. Rugozitatea la sablare: există valorile măsurate pe hârtie? La câte suduri?
8. Lista lansărilor pe tronsoanele executate: cine o confirmă și din ce sursă (PV-urile pe hârtie / jurnal)?

## 7. Ordinea de implementare

Ordinea aprobată de owner este cea a capitolelor: **§2** (inventarul sudurilor, declarația de conformitate, fișa de sinteză) → **§3** (PV de
probă, raportul de uscare) → **§4** (documentele pe lansări, cu evidența lansărilor din §4.6 înaintea §4.1–4.4).

Două observații pentru cine implementează, fără să schimbe ordinea:
- fișa de sinteză (§2.3) citește starea pozițiilor și datele probelor; făcută înaintea §3 și §4, rubricile de probe și de lansare rămân goale
  până când acelea există — generatorul trebuie să suporte asta de la început;
- sablarea cu „suduri de la – până la” (§4.5) nu depinde de datele de lansare și poate fi livrată înaintea restului din §4.

Fiecare pas: PR propriu, teste pe date sintetice (fără nume și fără cifre de proiect în cod sau teste), probă pe date reale doar în citire.
