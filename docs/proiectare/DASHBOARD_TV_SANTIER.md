# Dashboard TV în containerul de șantier — temă de proiectare

Stare: temă, cerută de Răzvan pe 10.12.2026 (televizoare mari comandate pentru containerele site managerilor). Start: luni 14.12.2026. Deschis pentru dezbatere cu echipa (Jakarinos, Gemini, Copilot), propunerile se adaugă mai jos.

MVP: PR #1379 (draft, Rocky, 11.12.2026) — ecranul `/tv/<proiect>`, slide-uri cu date pentru oameni, alimentări, vreme, raportul de ieri, utilaje, progres; dezbaterea formei luni 14.12.

## Stadiu la 31.12.2026 — „Dashboard pe lucrare” (PR #1565, draft, doar ecran / citire)
Aceeași sursă de date (`src/tv/tvDate.js` → `citesteTot`) pentru ecranul TV și pentru fila nouă „📈 Dashboard” din Execuție.

**Gata:**
- **Oameni**: „Nimeni prezent azi pe șantier (toți pontați absenți)” (rând cu zerouri) ≠ „Nimeni pontat azi (încă)” (fără rând). Corecția vederii `v_pontaj_personal_santier` (doar prezenții) se face separat, în BD.
- **Progres din sudurile reale**: `izo_suduri` numărate pe server (linie + cuplare, declarată + aprobată), pe proiect și pe tronson; fără „0%” fals, fără „neînceput” cu suduri, „suduri neînregistrate” când nu e nimic (zero poate veni și din drepturi). Lungimea finalizată din statusul fișei, cu nota „finalizarea tronsoanelor nu e completată în fișă”. TV: primele 4 + „încă N”; fila: toate.
- **Comenzi către furnizori** (filele 4): sumar pe stadii + lista celor deschise, cele mai vechi întâi, cu livrarea estimată / „fără termen de livrare” / „întârziată N zile”. Fără prețuri, sume, valute, note.
- **Cereri de pe șantier** (fila 5): deschise cu stadiul + finalizate (cereri din ultimele 30 de zile). Necesarul săptămânal nu intră (stadiul lui nu e ținut la zi).
- **Alerte, regula nouă** (`src/tv/tvAlerte.js`): pe tot ecranul doar ITP / RCA expirat la utilajele de pe șantier care nu stau + avertizarea meteo roșie (doar dacă sursa dă nivelul); grupate, cel mult 3 ecrane, o dată după un ciclu complet de slide-uri; restul grupat pe slide-ul „Alerte”. Bara: „N urgente / din M”.
- **Fila „📈 Dashboard” în Execuție**, lângă „Echipe”: toate cardurile pe o pagină, se strânge pe telefon (360 px fără derulare orizontală), reîmprospătare la 5 minute doar cât e vizibilă, eroare pe card, „📺 Deschide pe televizor” pentru cine are acces la ruta TV. Utilajele spun data raportului din care vine lista (peste 3 zile: avertizare).

**Lipsește / urmează:**
- Vederea `v_pontaj_personal_santier` reparată în BD (coordonatoarea) — până atunci „Oameni azi” poate număra și absenții.
- Avertizările meteo nu au încă nivel (cod galben / portocaliu / roșu) în `meteo_cache` → nicio avertizare meteo nu ajunge pe tot ecranul până nu-l scrie sincronizarea meteo.
- Planul de suduri pe tronson (`nr_suduri_plan`) necompletat → procentul de suduri lipsește; statusul tronsoanelor („finalizat”) necompletat → lungimea finalizată lipsește.
- Recepționate „în ultimele 30 de zile” și cereri „finalizate în ultimele 30 de zile” se numără după data emiterii / creării (nu există încă dată de recepție / finalizare citită de ecran).
- Fără date: echipamente împrumutate din magazie pe șantier, termenele jurnalelor / situațiilor de lucrări, consumul de motorină față de normă (rămân în „În curând”).
- Contul de dispozitiv pentru televizor (drepturi doar cu „da”-ul owner-ului) și pilotul pe un container.

## Pasul 2 (31.12.2026, PR draft, doar ecran / citire) — doar în fila „📈 Dashboard”, NU pe televizor
- **Suduri și respingeri** (la cerere, buton): pe lucrare și pe tronson — suduri înregistrate, controlate (implicit PA-UT), respinse la primul control, refăcute și acceptate, nerezolvate (cu codul); pe echipă (poansonul) — făcute, controlate, respinse, procent din cele controlate (doar de la 20 de controlate), nerezolvate; acoperirea „sudorul e trecut la X din Y suduri” + rândul „fără sudor trecut”; export Excel. Starea pe sudură = aceeași logică ca arhiva NDT (`starePeSudura`, doar buletine confirmate, aceeași cheie și metodă).
- **Contract**: termenul, actele adiționale active (număr, data semnării, prelungirea în luni), termenele din fișa Contract (evenimente deschise cu „următorul termen”, depășite cu roșu; termenele de notificare ale contractului ca text). Fără valori în lei.
- **Situații de plată facturate și neîncasate**: doar owner-ul (citirea nici nu pornește pentru ceilalți); zile de la factură, „data facturii lipsește”.
- **Autorizații** care expiră în 45 de zile sau au expirat, doar la oamenii prezenți pe șantier în ultimele 14 zile de pontaj; fără citire = „neverificat”, nu zero.
- **Aprovizionare**: comenzile, cererile și materialele primite într-un singur card; alimentările la final.
- **Runda 2 (după review)**: o sudură controlată se numără o singură dată pe lucrare și ajunge la exact un loc pe tronson și pe echipă; codul comun mai multor suduri / tronsoane, sau neînregistrat în Izometrie, merge la „neatribuibile” (sumele pe echipe / tronsoane + neatribuibile = lucrarea). Rezultatele contradictorii din arhivă apar „de verificat” pe echipă și în Excel, iar procentul devine interval („între X% și Y%”), nu o cifră sigură. Primul control cu acceptat + respins la aceeași inspecție = „primul control neclar” (nu depinde de id-ul buletinului). Citirea pleacă în paralel (felii de id-uri, cel mult 4 cereri deodată, aceeași verificare cu numărul de pe server) și arată progresul.

## Ideea
Un ecran pe proiect, pornit tot timpul în containerul site managerului, cu mai multe file care se rotesc singure: ce se întâmplă azi pe șantier, ce lipsește, ce urmează și ce s-ar putea uita.

## File cerute de Răzvan
1. **Oameni prezenți azi** pe șantier: număr și echipe, din pontaj / prezență.
2. **Alimentări azi**: utilajele alimentate și cu cât; consumul de motorină zilnic, față de normă.
3. **Vremea**: azi și următoarele 3 zile, cu avertizări.
4. **Comenzi achiziții**: comenzile date de departamentul de achiziții pentru proiect și stadiul lor.
5. **Comenzi MP**: comenzile / cererile trimise de managerul de proiect și stadiul lor.
6. **Termenul de execuție**: data finalizării și zilele rămase, mereu vizibile.
7. **Raportul de lucru** pe ziua precedentă.
8. **Utilaje**: defecte vs funcționale (inclusiv deep sleep / în service).
9. **Alerte**: când se fac jurnalele de șantier, când se face situația de lucrări etc.
10. **Magazia șantierului** (cerere Răzvan, 10.12 seara): echipamentele din magazie (scule / EIP / echipamente, cu ce e împrumutat și cui) și materialele primite recent (recepții: ce a intrat, când, de la cine, ce mai e de primit din comenzi).

## Propuneri în plus (din ce se discută pe grupuri și în ERP)
- **Avertizări**: ITP / RCA / revizii expirate la utilajele de pe șantier; autorizații de sudură care expiră (ex. PHH, 11.12.2026); fișe medicale expirate.
- **Carte tehnică / calitate**: suduri executate vs cu buletin NDT confirmat; buletine neconfirmate; probe de presiune programate.
- **Pază**: ultimul raport, evenimente.
- **Documente noi de la beneficiar**: anunțurile din corespondență (ordine de începere, sistări, convocări, adrese cu termen).
- **Materiale**: stoc critic în magazia șantierului / transporturi în drum (stare „în tranzit”).
- **Rezervoare de motorină**: nivel, ultima livrare, diferențe.
- **SSM**: zile fără accident, instructaje / permise de lucru la termen.
- **Tichete deschise** pentru proiect (ERP, parc auto).
- **Grafic**: progres realizat vs planificat (după ce graficul de execuție e în ERP).

## Forma: „slide-uri” care sar în ochi (cerere Răzvan)
Propunerea coordonatoarei, de discutat în dezbatere:
- **Bară fixă sus**, mereu vizibilă: zile rămase până la termen (mare, colorată: verde > 30, galben 10–30, roșu < 10), oameni pe șantier azi, vremea acum, numărul de alerte deschise, ceasul.
- **Slide-uri care se rotesc** dedesubt (20–30 s fiecare): câte unul pe filă (oameni, alimentări, comenzi, magazie, utilaje, raport de ieri, calitate...).
- **Alertele întrerup rotația** (înlocuit pe 31.12.2026 de regula din „Stadiu”: doar ITP / RCA expirat + meteo roșu, grupate, o dată pe ciclu): o alertă roșie (ex. „azi e ultima zi pentru situația de lucrări”, „ITP expirat la utilajul X de pe șantier”, „termen de notificare a revendicării în 3 zile”) apare pe tot ecranul, între slide-uri, până se rezolvă în ERP sau până o confirmă MP-ul din ERP / telefon.
- **Text mare și puțin**: maximum 5–7 rânduri pe slide, cifre mari, culori de stare (verde / galben / roșu), citibil de la 4–5 m.

## Cerințe tehnice (propunere)
- Rută ERP dedicată, doar citire (ex. `/tv/<proiect>`), mod chioșc: ecran complet, fonturi mari, temă întunecată, file rotite la 20–30 s, reîmprospătare automată, ceas, „ultima actualizare la …”, iar la cădere de rețea arată datele vechi marcate clar.
- Cont de dispozitiv per container, cu acces DOAR la proiectul lui, doar citire. Drepturile se dau doar cu „da”-ul owner-ului.
- Ce se vede pe ecran poate fi citit de oricine intră în container: fără salarii, prețuri, date personale (CNP, telefoane), fără sume din contracte. Oamenii apar ca număr / echipă, nu cu date personale.
- Hardware: TV + mini-PC sau stick cu browser; internet pe șantier (router 4G); pornire automată pe ruta TV.
- Performanță: o singură interogare agregată per filă (vederi dedicate), fără realtime permanent; actualizare la 1–5 minute.

## Întrebări pentru dezbatere
- Ce filă e principală (stă cel mai mult pe ecran)?
- Rotire automată sau file fixe pe zone ale ecranului?
- Cât din „ce s-ar putea uita” (alerte) devine notificare și pe telefonul MP, nu doar pe TV?
- Același ecran pentru birou (toate proiectele), ca hartă / tablou general?

## Etape
1. Specificație + dezbatere (Jakarinos, Gemini, Copilot) — luni.
2. MVP: filele 1, 2, 3, 6, 7, 8 (date existente în ERP).
3. Filele 4, 5, 9 + propunerile în plus.
4. Pilot pe un container (Lot 1 Prunișor–Jupa), apoi toate.

Implementare: cod cdx, review, migrări (vederi) cu „da”.
