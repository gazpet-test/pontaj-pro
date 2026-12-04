# Jurnalul de șantier în ERP — specificație

Data: 04.12.2026 · Stare: **specificație, fără cod, fără migrare, fără date** · Decizia de pornire (owner, 03.12.2026): jurnalul de șantier se ține
în ERP, nu în Excel, iar PV-urile de lucrări ascunse (S4) se generează din el.

Legat de: `docs/ctc/S4_PVLA.md` (PV-urile, catalogul fazelor, „pachetul zilei”), `docs/ctc/S6_SUBTRAVERSARI.md` (registrul subtraversărilor),
`docs/ctc/S0_ACCES_PROIECT.md` (accesul la proiect în fiecare funcție), `docs/paw/LECTII_REVIEW.md` (L01–L25).

Persoanele apar doar prin rol. Toate exemplele sunt inventate (tronsoane, km, cantități). Numele proiectului și codurile documentelor nu apar.

---

## 0. Pe scurt

1. **ERP-ul are deja un raport zilnic pe telefon**, cu cantități pe obiect și activitate, care alimentează „Deviz vs executat”. Jurnalul de șantier
   **nu e un modul nou**: e raportul zilnic existent, la care se adaugă ce îi lipsește.
2. Ce îi lipsește azi: **locul lucrării** (km de la–la sau obiectul), **faza din catalogul PV-urilor**, **validarea**, **istoricul corecturilor**,
   legătura cu PV-ul și trecutul din Excel.
3. Regula de bază: o lucrare care are un loc se scrie **cu tronson și km de la–la, sau cu obiectul ei** (subtraversare, pachet de lansare, suduri).
   Fără loc, înregistrarea se salvează ca „incompletă”: cantitatea se vede, dar din ea **nu se poate face PV**.
4. Șeful de șantier scrie **o singură dată**, pe telefon. Din aceeași înregistrare ies: ciorna de PV, cantitățile pentru „Deviz vs executat”,
   raportul zilnic și săptămânal, lista săptămânală a verificărilor (pentru anunțul de 10 zile).
5. Fără semnal, telefonul de azi **nu poate nici deschide, nici trimite** raportul. Lucrul complet fără semnal nu e realist. E realistă o
   „ciornă păstrată pe telefon, trimisă când revine semnalul”, ca felie separată (§2.4).
6. Istoricul din Excel se poate importa cu **zi, tronson, stadiu, articol, cantitate**. **Km-ul nu există în Excel**: îl completează un om, doar
   acolo unde e nevoie de el pentru un PV (§5).
7. Deciziile owner-ului sunt la §8, feliile de cod la §7.

---

## 1. Ce există azi în ERP (citit în cod) și ce se refolosește

Numerele de rând sunt aproximative („r. ~”), de pe `main` la data documentului.

| Ce | Unde | Ce face azi | În jurnal |
|---|---|---|---|
| Raportul zilnic pe telefon | `src/AppMobilManageri.jsx` (ecranul `RaportZilnic`, r. ~149), ruta `/m` | Pe lucrare și zi: personal, utilaje, text liber, poze, cantități pe obiecte. Se poate completa și pentru o zi din urmă, cel mult 7 zile (r. ~40; limita e doar în ecran, în funcția de salvare nu am găsit-o) | **Se refolosește întreg.** Jurnalul e o secțiune nouă în același ecran |
| Antetul zilei | tabelul `rapoarte_zilnice` (un rând pe lucrare și zi; coloanele în `supabase/tests/20261209a_executie_acces_proiect_schelet.sql`, r. ~119) | șef de șantier, lucrări (text), utilaje, personal, probleme, plan pe mâine (text), poze, vreme | Refolosit. O zi de jurnal = un rând de aici |
| Cantitățile zilei | tabelul `raport_lucrari` (raport, proiect, activitate, obiect, cantitate), scris doar de `fn_raport_zilnic_salveaza` (`supabase/migrations/20261208a_executie_devize_tinte.sql`, r. ~610; scrierea directă e retrasă de `20261208b`) | Liniile se **șterg și se rescriu** la fiecare salvare (r. ~747). Nu au km, nici fază, nici stare | Rămâne **totalul** pe (obiect, activitate), calculat de server din înregistrările de jurnal. Nu poate ține jurnalul: rândurile nu au identitate stabilă |
| Salvarea sigură | aceeași funcție: o singură tranzacție, versiune (alt telefon a salvat între timp = refuz), cheie pe fiecare trimitere (reluarea nu dublează) | — | Același tipar pentru înregistrările de jurnal |
| Activitățile și obiectele proiectului | `proiect_activitati` (cu codurile de deviz pe care le adună), `proiect_unitati` (tronson / obiect), setate din `src/ActivitatiProiectPanel.jsx`, `src/UnitatiProiectPanel.jsx` | Lista scurtă din care alege șeful de șantier | Refolosite. Jurnalul adaugă pe activitate „ce fel de loc cere” și „ce fază de PV este” |
| Deviz vs executat | `src/DevizVsExecutatTab.jsx` (r. ~1–10), vederea `v_executie_tinte` | Din deviz / executat / rest / alerte, pe obiect și activitate, din `raport_lucrari` | **Neschimbat.** Primește aceleași linii, acum calculate din jurnal |
| Situațiile de plată | `src/TabSituatiiPlata.jsx` (r. ~1–12) | Se încarcă un fișier Excel (borderou) și certificatul; **nu se calculează din rapoarte** | Nu se atinge. Vezi decizia 4 (§8) |
| Pagina de rapoarte (birou) | `src/RapoarteSantierPage.jsx`, exportul `src/rapoarteExport.js` (Excel r. ~40, PDF r. ~124), rezumatul zilei (`20261216a`) | Listă, detaliu, export pe interval. **Raport săptămânal nu am găsit** | Refolosită; se adaugă lucrările cu loc și raportul săptămânal |
| Vremea | `src/Meteo.jsx`, `src/MeteoZiXweather.jsx`; la trimitere raportul ține vremea momentului (r. ~445 din telefon) | Automat, nimic scris de mână | Refolosită ca atare |
| Personalul zilei | vederea `v_pontaj_personal_santier` (citită în telefon, r. ~297; definiția ei nu e în `supabase/migrations`) | Numărul de oameni pe categorii, din pontaj, corectabil | Refolosit la nivel de zi |
| Utilajele zilei | lista din raportul precedent + alimentările recente (r. ~314) | Se propun singure, se bifează | Refolosite; pe o lucrare se aleg din lista zilei |
| Pozele | spațiul de fișiere `rapoarte-zilnice`, calea `<lucrare>/<zi>/…` (r. ~436); minim 4 poze pe zi (r. ~402) | — | Refolosite; o poză se poate lega de o lucrare |
| Pachetele de lansare și țevile | `executie_pachete_lansare` (km de început, lungime totală), `executie_tevi` (poziția țevii pe km) — Izometrie | Dau km-ul țevilor | **Doar citite**, pentru propuneri |
| Sudurile | `izo_suduri` (tronson, număr, data sudurii) — Izometrie | — | **Doar citite**: „sudurile de azi” |
| Subtraversările | `ctc_subtraversari` (S6: cod, km, lungimi, tip, metodă, planificat / executat) | Registru pe carte | **Doar citite**: alegi subtraversarea, km-ul vine singur |
| Catalogul fazelor de PV | S4a (`ctc_pvla_faze`, `fn_ctc_pvla_optiuni`) — **încă nu e în `main`** | — | Jurnalul îl citește; nu își face listă proprie de faze |
| Accesul la proiect | `fn_executie_proiect_permis(proiect, scriere)` și `fn_raport_santier_drept(lucrare)` (`20261209a`, r. ~748 și ~1171) | Șeful de șantier vede și scrie doar pe lucrările lui; contul restrâns doar pe proiectele lui | Refolosite în **fiecare** citire și scriere (§6.2) |
| Lucrul fără semnal | `public/sw.js` (r. ~17–41) | Ține minte doar aplicația (paginile), nu datele. Cererile către baza de date merg direct pe rețea. În ecranul de raport nu există ciornă locală | Vezi §2.4 |

**Ce nu există nicăieri azi:** locul lucrării pe km, starea „validat”, istoricul corecturilor unei cantități, legătura raport ↔ PV, raportul
săptămânal, lista verificărilor planificate, o legătură între „tronsonul” din raport (`proiect_unitati`), cel din Izometrie
(`executie_tronsoane`) și unitatea cărții tehnice (`ctc_carte_unitati`). Aceste trei liste sunt separate; jurnalul are nevoie de o punte între ele (§6.1).

**De ce nu s-au putut completa PV-urile din Excel:** jurnalul din Excel e lista de cantități cu o coloană pe zi. Spune „tronson + zi + lungime”,
niciodată „de la km … până la km …”. La subtraversări, tot stadiul e trecut într-o singură zi, cu cantitățile din deviz, nu cu cele măsurate.

---

## 2. Cum decurge o zi pe telefon

### 2.1 Ce vede șeful de șantier

Deschide `/m` → „Raport zilnic” → lucrarea și ziua (ca azi). Pe proiectele cu jurnalul pornit, în locul blocului „cantități pe obiecte” apare
**„Ce s-a lucrat azi”**: o listă de propuneri, apoi înregistrările deja făcute.

Propunerile vin din patru locuri, în această ordine:

1. **Continuarea de ieri.** Pentru fiecare lucrare cu km făcută în ultima zi lucrată: „Lansare · T3 · ieri până la 12+850 — azi de la 12+850 până la …”.
   Formația și utilajele sunt cele de ieri.
2. **Pachetele de lansare** ale tronsonului care nu au încă lansare în jurnal: „Pachet P-07 · km 13+100 ÷ 13+560 · 460 m”.
3. **Subtraversările** din registrul S6 aflate pe tronson și neexecutate: „TD2 · km 13+020 ÷ 13+055 · cu tub”.
4. **Sudurile de azi** declarate în Izometrie pe tronson: „6 suduri azi” (pentru curățare / izolare).

### 2.2 O înregistrare, pas cu pas

| Pas | Ce face omul | Ce completează ERP-ul |
|---|---|---|
| 1 | Atinge o propunere (sau „+ altă lucrare”) | tronsonul, activitatea, km de început, formația, utilajele |
| 2 | Scrie **un singur număr**: lungimea (m) sau km-ul de capăt | celălalt se calculează; cantitatea se pune singură unde activitatea se măsoară în metri |
| 3 | (opțional) poză, observație, schimbă formația | — |
| 4 | „Gata” | verifică și arată ce nu se leagă (§3.3) |

O continuare de ieri înseamnă **o atingere, un număr, o atingere**. O lucrare nouă înseamnă în plus alegerea tronsonului și a activității (două liste scurte).

Km-ul se scrie „12850” sau „12+850” și se arată mereu „12+850”. Se folosește același cod de afișare a km-ului ca la fila „Subtraversări”, nu unul nou.

Dacă omul nu știe km-ul pe loc, apasă **„nu știu km-ul acum”**. Înregistrarea rămâne „incompletă”, cu roșu, în lista lui și a biroului, până e completată.

### 2.3 Restul zilei

Personalul, utilajele, vremea, pozele, problemele și trimiterea rămân ca azi. Ziua fără lucru (ploaie) rămâne ca azi: personal 0, fără poze.
„Planul pe mâine”, azi text liber, primește în plus o listă scurtă: ce faze urmează și unde (§4.4).

### 2.4 Fără semnal — ce e realist

**Azi:** fără semnal ecranul nu se încarcă (listele vin din baza de date) și trimiterea nu pleacă. Aplicația ține minte doar paginile, nu datele.

**Lucrul complet fără semnal nu e realist** cu ce avem: ar însemna o copie a datelor pe telefon și reguli de împăcare între telefoane. Nu îl propun.

**E realist un pas mai mic: ciorna pe telefon.**

* Când are semnal (dimineața), telefonul ține minte listele zilei: activitățile, tronsoanele, propunerile, subtraversările.
* Omul completează ziua fără semnal. Ciorna și pozele stau pe telefon.
* Când revine semnalul, apasă „Trimite”. Serverul are deja protecția necesară: aceeași trimitere reluată nu dublează nimic, iar dacă alt telefon a
  salvat între timp, trimiterea e refuzată cu mesaj.
* Ce **nu** va merge fără semnal: propunerile proaspete (sudurile declarate în ziua aceea), validarea, PV-urile, istoricul.
* Riscuri de spus dinainte: un telefon poate șterge singur datele unei pagini nefolosite mult timp, deci ciorna e pentru ore sau zile, nu arhivă;
  pozele ocupă loc; un telefon pierdut înainte de trimitere = ziua pierdută.

Cost: o felie de mărime medie spre mare (J8 în §7), doar în ecranul de telefon, fără schimbări în baza de date. Recomand să vină **după** primele
felii, când se vede cât de des lipsește semnalul (decizia 5).

---

## 3. Ce este o înregistrare de jurnal

### 3.1 Câmpurile

| Câmp | Obligatoriu | De unde vine |
|---|---|---|
| Ziua, lucrarea, proiectul | da | ziua și lucrarea raportului; proiectul îl pune serverul din lucrare |
| Tronsonul / obiectul | da | lista proiectului (`proiect_unitati`) |
| Activitatea | da | lista proiectului (`proiect_activitati`) — ea leagă înregistrarea de **articolele din deviz** |
| Faza de PV | pusă de server | din regula activității (§3.2), după catalogul S4; omul nu o alege |
| **Locul** | **da, unde activitatea are loc** | unul din: **interval** (km de la–la), **punct** (un km), **obiect** (subtraversare, pachet de lansare, listă de suduri) |
| Cantitatea + unitatea de măsură | da | scrisă sau calculată din km; unitatea e a activității |
| Formația | nu (propusă) | câți oameni, pe categoriile de azi; implicit ca ieri |
| Utilajele | nu (propuse) | alese din lista utilajelor zilei |
| Vremea | automat | a zilei, din modulul existent; nu se scrie pe înregistrare |
| Observații | nu | text scurt |
| Poze | nu | dintre pozele zilei |
| Starea, versiunea, cine și când | automat | server |

Km-ul se ține în metri întregi (12+850 = 12850), ca la subtraversări.

### 3.2 Regula activității (setată o dată pe proiect, de birou)

Pe fiecare activitate a proiectului: **ce loc cere** (`interval` / `punct` / `obiect` / `fără loc`), **ce obiecte acceptă**, **dacă lungimea în km
este chiar cantitatea**, și **faza de PV** din catalogul S4 (dacă are). Exemple inventate:

| Activitate | Loc cerut | Faza de PV |
|---|---|---|
| Decopertare culoar | interval | culoar |
| Săpătură șanț | interval sau subtraversare | șanț |
| Lansare țeavă | interval sau pachet de lansare | lansare |
| Curățare / izolare suduri | listă de suduri (sau interval) | curățare / izolare |
| Subtraversare — montaj tub | subtraversare | montaj tub |
| Transport țeavă, organizare de șantier | fără loc | — |

Lista de faze are **o singură definiție**, cea din S4a. Până e aplicată S4a, jurnalul poate porni fără fază (câmp gol = „necunoscut”, nu „fără PV”).

### 3.3 Ce verifică ERP-ul la „Gata”

**Refuză** doar ce e sigur greșit: km de capăt înaintea celui de început; km în afara proiectului; cantitate negativă; subtraversare a altui proiect;
zi în viitor.

**Arată, fără să refuze** (omul confirmă sau corectează):

* intervalul iese din tronsonul ales (când km-ul tronsonului e cunoscut);
* lungimea din km nu se potrivește cu cantitatea scrisă;
* aceeași fază a mai fost trecută pe aceiași metri (poate fi o refacere);
* lansare trecută pe metri fără șanț în jurnal (ordinea fazelor).

Ce nu se poate verifica (km-ul tronsonului lipsă, pachet neîncărcat) apare „necunoscut”, niciodată „în regulă”.

### 3.4 Cine scrie, cine validează, stările

* **Scrie:** șeful de șantier al lucrării, pe telefon. Biroul poate scrie în numele lui doar ca o corectură cu motiv (§3.5).
* **Validează:** altcineva decât cel care a scris (decizia 2). Validarea spune „cantitatea și locul sunt cele reale”.
* **CTC** nu validează jurnalul; verifică PV-ul făcut din el (în S4, „verificat de CTC”).

| Stare | Înseamnă | Intră în „Deviz vs executat” | Poate deveni PV |
|---|---|---|---|
| `trimisă` | scrisă de șeful de șantier, completă | da | nu încă |
| `incompletă` | trimisă fără loc, deși activitatea cere loc | da | **nu** |
| `validată` | confirmată | da | **da** |
| `întoarsă` | validatorul a trimis-o înapoi, cu motiv | da (cantitatea scrisă) | nu |
| `anulată` | scrisă din greșeală; cu motiv | nu | nu |
| `importată` | venită din Excel (§5), nevalidată | după regula de la §5.3 | nu, până are loc și e validată |

Cantitatea contează din clipa trimiterii, ca azi (azi nu există validare deloc). Altfel „Deviz vs executat” ar rămâne în urmă cu zilele nevalidate.

### 3.5 Ce nu se mai schimbă și cum se corectează

* **Înainte de validare:** cel care a scris poate schimba înregistrarea, cel mult 7 zile în urmă (regula de azi a ecranului, mutată și în server).
* **După validare:** conținutul nu se mai modifică. O corectură = **versiune nouă, cu motiv**, care trece din nou prin validare. Versiunea veche
  rămâne în istoric, cu cine și când.
* **Nimic nu se șterge.** O greșeală se anulează, cu motiv.
* **Dacă din înregistrare s-a tipărit deja un PV:** PV-ul nu se schimbă (regula S4). Corectura apare ca „nepotrivire jurnal ↔ PV” la CTC, care
  decide dacă face corectura PV-ului pe drumul din S4.
* Totalul din „Deviz vs executat” se recalculează din versiunile curente, neanulate.

---

## 4. O singură scriere, patru folosiri

### 4.1 Ciorna de PV (S4c)

* Fila PV-urilor (S4c) primește lista **„din jurnal”**: înregistrările validate, cu fază, care nu au încă PV.
* CTC alege una sau mai multe (aceeași fază, același tronson, metri alăturați, zile la rând) și apasă „fă ciorna”. Ciorna vine completată cu:
  tronsonul, faza, ziua sau intervalul de zile, km de la–la, lungimea, subtraversarea, sudurile.
* Ciorna rămâne a CTC-ului: o poate schimba, o verifică, o tipărește pe drumul din S4. **Jurnalul nu scrie nimic în tabelele CTC** și CTC nu
  scrie în jurnal. Legătura (înregistrare + versiune ↔ PV) se ține pe partea S4 și se vede din ambele ecrane.
* O înregistrare are cel mult un PV în viață pe aceeași fază. Un PV poate acoperi mai multe înregistrări.
* Pentru PV-urile vechi fără sector (S4 §4.6): o înregistrare de jurnal cu loc confirmat poate fi **dovada** cerută de S4 („sursa: jurnalul de
  șantier”). Confirmarea rămâne a CTC-ului.

Ce nu vine din jurnal și rămâne de completat în S4: numărul, textele fixe, planșele, dispoziția de șantier, semnatarii, grosimea țevii.

### 4.2 Cantitățile pentru „Deviz vs executat”

La fiecare salvare, serverul adună înregistrările zilei pe (obiect, activitate) și scrie totalul în `raport_lucrari`, **în aceeași tranzacție**.
Ecranul „Deviz vs executat”, exportul și alertele rămân exact cum sunt. Șeful de șantier nu mai scrie cantitatea a doua oară.

Pe un proiect cu jurnalul pornit, cantitățile se scriu **doar** prin jurnal (blocul vechi dispare din telefon), ca să nu existe două surse.
Pe celelalte proiecte nu se schimbă nimic.

**Limită, spusă deschis:** raportul ERP lucrează pe **activități** (grupuri de articole de deviz), nu pe fiecare articol. Excelul de azi are un rând
pe articol. Situația de plată se face azi dintr-un fișier Excel încărcat, nu din rapoarte. Cum ajung cantitățile la nivel de articol e decizia 4.

### 4.3 Raportul zilnic și cel săptămânal

* **Zilnic:** pagina și exportul existente primesc secțiunea „Lucrări cu loc” (tronson, km, cantitate, formație), plus lista „incomplete”.
* **Săptămânal (nou):** pe tronson și activitate — cantitatea săptămânii, totalul la zi, restul față de deviz, metrii făcuți (intervalele alăturate
  unite), zilele nelucrate cu vremea lor. Export Excel și PDF, cu aceleași unelte ca exportul de azi.
* Raportul spune ce e validat și ce nu. Nu ascunde înregistrările incomplete.

### 4.4 Lista săptămânală a verificărilor (anunțul de 10 zile)

Programul de control cere anunț scris cu 10 zile înainte de fazele la care vin beneficiarul, proiectantul sau inspecția. S4 (§4.5 b) prevede deja
lista, din ciornele de PV cu dată planificată și din subtraversările planificate. Jurnalul aduce ce lipsea: **ce urmează, spus de șantier**.

* În „planul pe mâine” șeful de șantier bifează, pe următoarele două săptămâni: faza, tronsonul, locul (km sau subtraversarea), ziua estimată.
* ERP-ul adaugă o **estimare** din ritmul ultimelor zile lucrate („la 180 m pe zi, lansarea ajunge la km 14+900 pe 18”), marcată clar „estimare”.
* Lista se construiește **într-un singur loc** (funcția de listă din S4e), din trei surse: planul din jurnal, ciornele de PV cu dată planificată,
  subtraversările planificate. Fără două liste paralele.
* **ERP-ul doar generează documentul. Îl trimite un om.** Omul notează apoi data trimiterii. ERP-ul nu trimite nimic, nimănui.
* Fără plan completat, lista spune „necunoscut” pe tronsonul respectiv, nu „nimic de anunțat”.

---

## 5. Importul istoricului din Excel

### 5.1 Ce se poate importa și ce nu

| Din Excel | Se importă | Observație |
|---|---|---|
| Ziua | da | o coloană pe zi |
| Tronsonul (obiectul) | da | din gruparea rândurilor |
| Stadiul fizic | da | de aici se recunoaște subtraversarea, când numele ei e în titlul stadiului; potrivirea cu registrul S6 o confirmă un om |
| Articolul de deviz, unitatea, cantitatea | da | la nivel de articol |
| **Km de la–la** | **nu există în Excel** | **îl completează un om** |
| Formația, utilajele, vremea, observațiile pe zile | nu (Excelul le are doar pentru ultima zi) | vremea trecută se poate lua din istoricul meteo existent |

### 5.2 Trei lucruri de știut despre datele vechi

1. **La subtraversări, tot stadiul e pe o singură zi, iar cantitățile sunt cele din deviz.** Se importă cu semnul „cantitate din deviz, de verificat”.
   Ziua e de încredere doar ca „în jurul acestei zile”.
2. **Există lucrări făcute și netrecute în Excel**, și zile în care Excelul și PV-urile spun lungimi diferite. Importul nu dovedește că ceva nu s-a
   făcut. Nepotrivirile se arată, nu se rezolvă singure.
3. **Excelul se oprește la o dată.** Între ultima zi din Excel și ziua pornirii în ERP rămâne un gol, de completat de mână.

### 5.3 Cum intră

1. **Citirea**: o unealtă locală, fără AI și fără bază de date, citește fișierul (doar citire) și scoate un fișier pe tronson plus un raport de
   numărători: câte rânduri, câte zile, câte celule cu valoare, câte citite. Ce nu recunoaște rămâne „incert”, nu dispare.
2. **Zona de import**: rândurile intră întâi într-o zonă separată, la nivel de articol, exact cum sunt în Excel. De aici nu se pierde nimic.
3. **Previzualizare → confirmare de către un om → promovare**: articolele care țin de o activitate a proiectului se adună pe (zi, tronson sau
   subtraversare, activitate) și devin înregistrări `importată`, cu loc „necunoscut”. Articolele fără activitate rămân în zona de import, numărate
   și vizibile.
4. **Fără dublare**: dacă pentru aceeași lucrare și zi există deja un raport ERP cu cantități, importul nu scrie peste el. Arată cele două variante
   și un om alege. (Câte astfel de zile sunt se află la proba de dinaintea importului; nu am avut acces la bază.)
5. **Completarea km-ului**, pe un ecran de birou: pentru fiecare înregistrare importată care are fază de PV, ERP-ul **propune** un interval — din
   pachetul de lansare cu aceeași lungime, din PV-ul vechi cu aceeași zi (după importul S4d), din înregistrarea vecină. Omul confirmă sau scrie altul.
   O propunere neconfirmată nu contează ca loc.
6. Km-ul se completează **doar unde e nevoie** (un PV de întocmit, un sector de dovedit). Restul istoricului rămâne valabil pentru cantități.

O înregistrare importată nu e niciodată „validată” automat. Devine validată când are loc și o confirmă cine validează.

---

## 6. Modelul de date și drepturile (propunere pentru PR-BD)

Numele sunt propuneri. Totul e nou, pe lângă ce există; nimic din Izometrie, CTC sau HR nu se modifică.

### 6.1 Tabelele

| Tabel | Ce ține |
|---|---|
| `jurnal_setari` | pe proiect: jurnalul pornit de la data…, câte zile în urmă se poate scrie, toleranța lungime ↔ cantitate. Fiecare schimbare = versiune nouă, cu motiv |
| `jurnal_activitati_reguli` | pe activitate: locul cerut, obiectele acceptate, „lungimea = cantitatea”, faza de PV (§3.2). Cu versiuni |
| `jurnal_unitati_legaturi` | puntea între tronsonul din raport, tronsonul din Izometrie și unitatea cărții tehnice. O confirmă un om, o dată pe proiect; fără ea, propunerile din pachete și suduri lipsesc („necunoscut”) |
| `jurnal_inregistrari` | înregistrarea (§3.1): raportul zilei, proiectul (pus de server), tronsonul, activitatea, felul locului, km de la / până la, subtraversarea, pachetul, cantitatea și unitatea, faza la trimitere, formația, utilajele, observațiile, pozele, starea, originea (`telefon` / `birou` / `import`), versiunea, cine a scris / validat |
| `jurnal_inregistrari_suduri` | sudurile unei înregistrări (id-ul sudurii din Izometrie, fără legătură tare, ca în S4) |
| `jurnal_inregistrari_istoric` | fiecare schimbare: înainte, după, motiv, cont, oră. Nu se modifică, nu se șterge |
| `jurnal_plan` | ce urmează (§4.4): faza, tronsonul, locul, ziua estimată, cine a scris |
| `jurnal_import_loturi`, `jurnal_import_randuri` | zona de import (§5.3) |
| `jurnal_intentii` | cheia fiecărei trimiteri (reluarea nu dublează) |
| (pe partea S4) legătura PV ↔ înregistrare + versiune | scrisă de funcția S4 care face ciorna din jurnal (§4.1) |

Reguli de formă: km în metri întregi; „de la” ≤ „până la”; felul locului și câmpurile lui se potrivesc (interval ↔ doi km, obiect ↔ un id);
cantitate cu cel mult 3 zecimale (ca azi; refuz, nu rotunjire); „necunoscut” e o valoare scrisă, nu un gol care trece drept „în regulă”.
Loc „necunoscut” e permis doar la stările `incompletă` și `importată`.

### 6.2 Drepturile — o singură regulă, pusă peste tot

O singură funcție, `fn_jurnal_drept(proiect, nivel)`, pe care o cheamă toate politicile și toate funcțiile:

| Nivel | Cine | Și, mereu |
|---|---|---|
| citire | owner; modulul Execuție (orice nivel); șeful de șantier cu lucrare validă pe proiect; modulul CTC (pentru PV-uri) | accesul la proiect: `fn_executie_proiect_permis(proiect, false)` |
| scriere | owner; șeful de șantier al **lucrării raportului** (regula de azi, `fn_raport_santier_drept`) | accesul de scriere la proiect |
| validare | owner; Execuție editor / admin; **nu** cel care a scris înregistrarea | accesul de scriere la proiect |
| setări, import | owner; Execuție editor / admin | accesul de scriere la proiect |

Unde se aplică — **din prima migrare, nu ulterior**:

* **Citirea**: fiecare tabel nou are citirea condiționată de dreptul de mai sus pe proiectul rândului. Vederile rulează cu dreptul celui care
  citește. Funcțiile de citire (lista „din jurnal” pentru PV-uri, propunerile, rapoartele) verifică dreptul pe proiect înainte de orice răspuns.
* **Scrierea**: clienții nu scriu direct în tabele. Fiecare funcție de scriere verifică dreptul și accesul la proiect **la început**, **din nou
  după ce a blocat rândurile** (pe proiectul recitit — o lucrare poate fi mutată pe alt proiect între timp), **la reluarea** unei trimiteri deja
  înregistrate și **înainte de răspuns**. O eroare apărută după o așteptare se întoarce doar dacă dreptul mai e valabil. E tiparul din
  `docs/ctc/S0_ACCES_PROIECT.md` §3, scris de la început, nu adăugat după.
* **Fișierele (pozele)**: rămân în spațiul și pe calea de azi, unde regulile de acces la proiect se aplică deja; PR-BD verifică asta cu probă.
* **Același refuz** pentru „nu există” și „nu ai voie”, fără indicii despre alt proiect.
* **Cine a scris / a validat** vine din contul logat, niciodată din ce trimite ecranul.
* Citirile din Izometrie și din CTC (pachete, suduri, subtraversări) se fac cu dreptul modulului citit: cine nu are drept acolo vede „fără drept”,
  nu „0 suduri”.
* **Migrarea nu dă drepturi nimănui.** Cine primește acces rămâne decizia explicită a owner-ului, cont cu cont.

### 6.3 Salvarea

Înregistrările au identitate stabilă (un cod generat pe telefon, per înregistrare): salvarea **adaugă sau actualizează**, nu șterge și rescrie.
Totul într-o singură tranzacție: antetul zilei, înregistrările, totalul din `raport_lucrari`, istoricul. Aceeași versiune a zilei și aceeași cheie
de trimitere ca azi. Ordinea blocărilor urmează funcția de azi (ziua pe lucrare → raportul → lucrarea → activitățile → obiectele →
înregistrările, în ordinea id-urilor) și se scrie în funcție.

Funcția de salvare de azi are corpul înregistrat în inventarele de acces (motivul pentru care `20261217a` nu a modificat-o). PR-BD alege între a
o chema din funcția nouă și a o înlocui cu inventarele refăcute; e o decizie tehnică, de luat cu probă, nu a owner-ului.

---

## 7. Feliile de cod, în ordine

Mărimi: S = mică, M = medie, L = mare (ca în S4).

| # | Felie | Ce aduce utilizatorului | Mărime | Depinde de |
|---|---|---|---|---|
| J0 | Pregătire, fără bază de date | Unealta care citește Excelul (fișiere + raport de numărători); propunerea „activitate ↔ fază de PV ↔ loc cerut” pentru primul proiect, de confirmat de birou și CTC | S–M | nimic |
| J1 | PR-BD: tabelele, drepturile, salvarea, istoricul | — (fundația) | **L** | S4a aplicată (catalogul fazelor); altfel pornește fără fază |
| J2 | Telefon: „Ce s-a lucrat azi” | **Șeful de șantier scrie lucrarea cu km**, din propuneri; „incomplete” la vedere | M–L | J1 |
| J3 | Birou: jurnalul proiectului | Lista pe tronson / fază / stare, banda pe km (ce metri au ce fază), validarea, întoarcerea, corecturile, regulile activităților | M | J1 |
| J4 | Legătura cu PV-urile | **CTC face ciorna de PV din jurnal**, cu datele completate | S–M | J1 + S4b; în ecranul S4c |
| J5 | Importul istoricului | Trecutul în jurnal; ecranul de completat km | M–L | J1 (+ S4d pentru propunerile din PV-urile vechi) |
| J6 | Raportul săptămânal și cantitățile pe articole (decizia 4) | Raportul care înlocuiește foile din Excel | M–L | J2, J3 |
| J7 | Planul și lista verificărilor | Lista săptămânală pentru anunțul de 10 zile | S | J2 + S4e |
| J8 | Ciorna pe telefon (fără semnal) | Completezi fără semnal, trimiți când revine | M–L | J2 folosit o vreme |

**În paralel cu S4b / S4c:**

* **J0 poate începe acum**, în paralel cu orice.
* **J1 merge în paralel cu S4b**: sunt obiecte diferite (J1 — raportul și jurnalul; S4b — PV-urile și registrul). Se ține doar ordinea numerelor
  de migrare.
* **J2 și J3 merg în paralel cu S4c** (ecrane diferite) și între ele.
* **J4 nu poate fi înaintea S4b** și se face cel mai ieftin odată cu S4c sau imediat după. Până atunci S4c ia sectorul din pachetul de lansare
  sau de mână, cum e scris în S4.
* **J5 merge în paralel cu J2 / J3**, după J1. **J7 vine odată cu S4e.**

**Riscuri**

1. **Obișnuința.** Dacă scrierea km-ului e greoaie, oamenii vor apăsa mereu „nu știu km-ul”. De aceea propunerile (J2) contează mai mult decât
   orice altceva, iar lista „incomplete” se vede zilnic la birou.
2. **Trei liste de tronsoane** fără legătură între ele. Puntea (§6.1) trebuie confirmată de un om înainte de pornire, altfel propunerile lipsesc.
3. **Pachetele de lansare lipsesc din ERP pe unele tronsoane.** Acolo km-ul se scrie de mână.
4. **Salvarea de azi e sensibilă** (acces, versiuni, inventare). J1 e felia cea mai grea; se probează pe copia de test, cu două telefoane.
5. **Istoricul va avea mult „necunoscut” la km.** E corect, dar cere muncă de completare; trebuie spus dinainte.
6. **Două surse în paralel** (Excel și ERP) dau două adevăruri. De aceea e nevoie de o dată fermă de trecere (decizia 7).

---

## 8. Deciziile owner-ului

| # | Întrebarea | A | B | Recomand | De ce, într-un rând |
|---|---|---|---|---|---|
| 1 | Unde stă jurnalul | În raportul zilnic existent (un ecran, o zi) | Modul separat, cu ecranul lui | **A** | Șeful de șantier scrie deja acolo; două ecrane = scris de două ori |
| 2 | Cine validează | Responsabilul de proiect din birou (Execuție editor / admin), nu cel care a scris; CTC verifică PV-ul | CTC validează tot jurnalul | **A** | Cantitățile sunt bani și țin de proiect; CTC are deja verificarea lui pe PV |
| 3 | Lucrare fără km | Se salvează ca „incompletă”: cantitatea contează, PV nu se poate face, apare zilnic pe listă | Trimiterea zilei e blocată până are km | **A** | Blocajul împinge oamenii să scrie un km inventat, mai rău decât unul lipsă |
| 4 | Cantitățile pe articole de deviz | Telefonul scrie pe activități; ERP-ul împarte pe articole după deviz, iar biroul ajustează săptămânal, cu motiv | Biroul scrie în ERP fiecare articol, ca în Excel | **A** | Două mii de rânduri nu se scriu pe telefon; B păstrează dubla scriere |
| 5 | Fără semnal | Facem ciorna pe telefon, ca felie separată, după primele felii | Rămâne doar cu semnal (se completează seara) | **A** | Protecția de pe server există deja; fără ciornă, zilele fără semnal se scriu din memorie |
| 6 | Istoricul din Excel | Se importă tot, „fără km”; km-ul se completează doar unde trebuie un PV | Fără import; jurnalul pornește de la data trecerii | **A** | Fără trecut, „Deviz vs executat” și lipsurile de PV pornesc greșit |
| 7 | Trecerea de la Excel | Dată fermă pe proiect, după două săptămâni de lucru în paralel; din ziua aceea Excelul nu se mai ține | Excel și ERP în paralel, fără termen | **A** | Două surse dau două adevăruri și nimeni nu mai știe care e bun |

Dacă la 4 alegi B: felia J6 devine o grilă de birou pe articole; restul nu se schimbă. Dacă la 5 alegi B: J8 dispare. Dacă la 6 alegi B: J5 dispare,
iar PV-urile vechi fără sector rămân de lămurit doar din pachete și din confirmările CTC.

De confirmat de birou și CTC, nu de owner: lista „activitate ↔ fază ↔ loc cerut”, puntea dintre tronsoane, toleranța lungime ↔ cantitate.

---

## 9. Ce nu face jurnalul

* Nu trimite nimic nimănui (nici anunțul de 10 zile, nici rapoarte pe mail).
* Nu scrie în Izometrie, în cartea tehnică sau în HR; doar citește.
* Nu tipărește PV-uri și nu dă numere; asta e S4.
* Nu calculează situația de plată; dă cantitățile executate.
* Nu dă nimănui drepturi.

## 10. Cum respectă lecțiile din review-uri (`docs/paw/LECTII_REVIEW.md`)

| Lecția | Unde |
|---|---|
| L01, L06 — blocare înainte de verificare, aceeași ordine | §6.3 |
| L02 — pași legați, o singură tranzacție | §4.2, §6.3 |
| L04, L05 — cheie pe trimitere, reluare fără dublare | §2.4, §6.1, §6.3 |
| L07, L08, L09 — regula în baza de date, identitatea din cont, acces pe proiectul fiecărui rând atins | §6.2 |
| L11, L12 — nimic „dovedit” fără sursă, nimic nu dispare la import | §5.2, §5.3 |
| L16 — o înregistrare, cel mult un PV în viață pe fază | §4.1 |
| L17 — km și numere cu codul existent | §2.2, §6.1 |
| L18 — necunoscut ≠ gol ≠ în regulă | §3.3, §4.4, §6.1 |
| L19 — o singură definiție (faze, drept, lista verificărilor) | §3.2, §4.4, §6.2 |
| L20 — și căile legitime: corectura, anularea, înregistrarea întoarsă | §3.4, §3.5 |
| L23, L24 — citiri paginate, răspunsul vechi nu se aplică | la ecrane (J2, J3), ca în raportul de azi |
| L25 — probe ca un cont obișnuit, cu două telefoane | §7, riscul 4 |
| L03, L10, L13–L15, L21, L22 | nu se aplică documentului (fără AI, fără secrete; migrarea vine în J1) |
