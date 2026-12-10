# Dashboard TV în containerul de șantier — temă de proiectare

Stare: temă, cerută de Răzvan pe 10.12.2026 (televizoare mari comandate pentru containerele site managerilor). Start: luni 14.12.2026. Deschis pentru dezbatere cu echipa (Jakarinos, Gemini, Copilot), propunerile se adaugă mai jos.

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
