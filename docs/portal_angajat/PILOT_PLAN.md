# Portal angajat — plan de pilot (5 oameni)

Data: 20.12.2026 · Sesiunea „Portal angajat — 18.12.2026” · Stare: **PLAN pentru decizie (Răzvan)**. Nimic din plan nu se execută fără „da” pe fiecare pas (CLAUDE.md pct. 3, 7, 10). Fără nume sau telefoane în repo: alegerea celor 5 persoane se face în chat.

## 1. Unde suntem (producție, 20.12)
- LIVE: securizarea `hr_cereri_concediu` (20270304a), F1a BD (20270305a/b), F1b ecrane (Concediu, Observații, „Concedii de aprobat”, HR Observații, TabConcedii pe RPC cu versiune), F1c BD (20270306b: login B, coduri de activare, dispozitive, PIN, sesiune de 15 min, coadă de conturi propuse). **Totul inert pentru angajați**: hook-ul Auth e neactivat (nimeni nu are rolul `teren` activ în sesiune), edge-urile `portal-acces` și `portal-cont-creeaza` nu sunt publicate, SMS = NO-OP (`portal_setari.sms_activare = false`), jobul `portal_cont_reconciliere` e oprit, `portal_destinatari` e gol, `portal_telefon_confirmat` e gol.
- 98 de angajați activi fără cont. Din ei, 84 sunt pontați în ultimele 14 zile pe un proiect cu manager de proiect ȘI șef de șantier, 9 pe un proiect cu manager dar fără șef de șantier, 0 pe proiect fără manager. Două conturi teren există deja (Probe teren, angajații 55 și 70) + unul de test.

## 2. Ce lipsește ca pilotul să poată începe
| # | Piesă | Cine | Observație |
|---|---|---|---|
| 1 | **Ecranul angajatului pentru activare + login în `/m`** (F1d): numele + telefonul, codul (hârtie / QR), PIN, cheia de dispozitiv, sesiunea de 15 min; reînnoirea PIN-ului la fiecare deschidere | Rocky / cdx (cod), eu verific | NU există azi (F1c a livrat doar BD + edge + ecranul HR). PR draft, Jakarinos până la GO, build + teste |
| 2 | Publicarea edge-ului `portal-acces` (activare + login) | coordonatoarea, cu „da” | `verify_jwt` fals, poarta = limitele din BD; comutator `PORTAL_ACCES_ACTIV` |
| 3 | Publicarea edge-ului `portal-cont-creeaza` | coordonatoarea, cu „da” | poarta de rol în cod (HR / owner); comutator `PORTAL_CONT_CREARE_ACTIV` |
| 4 | Secretele edge-urilor (DOAR numele): `PORTAL_IP_HMAC_CHEIE`, `PORTAL_ORIGINE` (+ cele puse de platformă) | Răzvan / coordonatoarea | fără valori în repo / chat |
| 5 | **Activarea hook-ului de token** (Auth → Custom Access Token Hook) | Răzvan, în Dashboard, cu „da” | rulează la FIECARE emitere de token pentru toți utilizatorii; procedura de urgență: întâi ban pe conturile teren, apoi oprirea hook-ului (planul r5 P1-01) |
| 6 | Fișele de securitate a–e în `registru_automatizari` + rânduri în `public.automatizari` pentru: 2 edge-uri, trigger `trg_portal_cont_propune`, job `portal_cont_reconciliere` | eu (documentație) | obligatoriu la punerea în producție (CLAUDE.md pct. 7); le pregătesc din F1C_RAPORT §3 |
| 7 | DML `portal_destinatari`: Natalia „preia”, Marilena + Răzvan „copie” (decizia B) | coordonatoarea, cu „da” | gol = notificarea merge la toți ownerii + șeful de șantier |
| 8 | Dezactivarea tokenului `/co` al celor 5 (ca să nu depună cereri pe două căi) | DML cu „da” | `hr_concediu_tokens.activ = false` pentru cei 5; reversibil |
| 9 | Poza observației (decizia A = edge de încărcare cu service_role) | Rocky, după pilot | **nu e necesară pentru pilot**: câmpul poză rămâne gol; se adaugă după |
| 10 | SMS real (calea B) | — | **nu intră în pilot**: se folosește doar calea C (cod pe hârtie / QR față în față). SMS rămâne oprit până la „da” separat |

## 3. Ordinea (cu „da” pe fiecare grup)
**Faza 0 — fără producție (eu + Rocky):** F1d (ecranul angajatului) → PR draft → Jakarinos GO → build / teste → fișele a–e → lista celor 5 persoane (în chat).
**Faza 1 — pregătirea producției („da” Răzvan, aplică coordonatoarea):** (7) destinatarii, (4) secretele, (2)+(3) edge-urile cu comutatoarele OPRITE, deploy ecran F1d. Verificare: nimic nu se schimbă pentru ceilalți.
**Faza 2 — hook + smoke test cu un cont de test (Răzvan):** (5) hook-ul activat; imediat test cu contul de test teren (login, o cerere de concediu de test către un MP de test, o observație) și verificare că un cont ERP obișnuit se loghează la fel ca înainte. Dacă ceva nu merge: procedura de urgență, hook oprit.
**Faza 3 — pilotul (5 oameni, 1–2 săptămâni):**
1. Răzvan alege 5 persoane. Criterii recomandate: activi, fără cont ERP, telefon propriu, pontați recent; **3 cu proiect cu manager + șef de șantier, 1 cu manager fără șef de șantier (ca să vedem fallback-ul copiei), 1 oricare**. Evităm omonimii (telefonul le desparte oricum).
2. HR (Natalia) confirmă telefonul față în față pentru fiecare (ecranul „Conturi portal”), apasă „Creează cont” (JWT-ul ei), emite codul pe hârtie / QR. (8) dezactivează `/co` pentru cei 5.
3. Fiecare angajat își activează contul la telefon, în fața HR sau a șefului: alege PIN-ul, primește cheia de dispozitiv. Apoi: depune o cerere de concediu reală (sau de probă), trimite o observație.
4. Monitorizare zilnică (eu, citiri): jurnalele portalului, cereri `sursa = 'portal'` și ruta lor (`motiv_rutare`), observații, erori de login / blocări, log-urile edge-urilor, Sentry. Un raport scurt la coordonatoare în fiecare dimineață.
**Criterii de succes:** toți 5 se activează fără ajutor tehnic; ≥ 3 cereri ajung la managerul corect și sunt decise în portal / tabul MP; ≥ 3 observații ajung la HR cu copie corectă; 0 acces la datele altcuiva (verificat de mine pe jurnal și pe teste de izolare); 0 blocări nejustificate; telefonul NU e folosit niciodată ca parolă.
**Oprire / revenire:** comutator `PORTAL_ACCES_ACTIV` oprit → revocarea dispozitivelor din ecranul HR → ban pe conturile teren → oprirea hook-ului; `/co` se repune pentru cei 5 (`activ = true`). Datele (cereri, observații, jurnale) rămân.
**Faza 4 — extindere:** abia după raportul pilotului: lotul 2 (≈ 20 de oameni), apoi restul; backfill-ul de conturi = DML în loturi cu preview → „da”; închiderea globală a `/co`; SMS (calea B) doar cu „da” separat; poza observației; retenția de 12 luni (automatizare nouă cu fișă a–e).

## 4. Riscuri de ținut minte
- Hook-ul de token e singurul punct care atinge TOȚI utilizatorii: de aceea se activează doar după smoke test și cu procedura de urgență scrisă și citită.
- Pilotul nu schimbă nimic pentru cei 29 cu cont ERP și nu atinge SalariiPage.
- Salariul, CNP-ul, IBAN-ul și pontajul propriu nu apar în portal (decizie 19.12).
- Dacă F1d întârzie, pilotul se amână: fără ecranul angajatului nu există cale de activare.

## 5. De decis acum (Răzvan)
1. „Da” pe Faza 0 (Rocky scrie F1d)? 2. Cine alege cei 5 oameni și când? 3. Data țintă pentru Faza 2 (hook), ținând cont că rulează la toți utilizatorii: recomand o zi lucrătoare dimineața, cu Răzvan disponibil.
