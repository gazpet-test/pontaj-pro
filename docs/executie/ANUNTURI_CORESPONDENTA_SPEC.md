# Anunțuri din corespondență pe WhatsApp — specificație v1 (10.12.2026)

Stare: **propunere, nimic livrat**. Fără migrare, fără deploy, fără modificări în Apps Script și fără activare până la
„da”-ul owner-ului. Documentul descrie ce există, ce lipsește și ce se construiește, în felii mici.

## 1. Scop

Când prin filtrul de mail al unui proiect intră în ERP un document important (ordin de începere, sistare, reluare, predare
de amplasament, convocare la recepție, adresă cu termen, notificare de penalități, cerere legată de garanție, factură),
sistemul îl citește și **propune** un anunț scurt pentru grupul de WhatsApp al firmei. Exemplu:

> 📨 Segarcea Lot 2 — a venit Ordinul de începere (contract 805), emis de beneficiar pe 10.12. Documentul e în ERP la proiect.

Anunțul trimite oamenii la ERP. Nu înlocuiește documentul și nu îl pune pe grup.

## 2. Decizii ale owner-ului (10.12.2026, transmise de coordonatoare)

1. **Un singur grup**: grupul general al firmei („probleme comune”). Titlul exact stă în configurația de pe server, nu în
   repo. Grupul de ofertare nu primește aceste anunțuri.
2. **Se anunță și** adresele despre penalități, garanții sau facturi: tipul documentului și ce se cere, inclusiv suma dacă
   apare în adresă.
3. **Nu se anunță niciodată**: date personale (CNP, adresă de domiciliu, telefon privat), documentele HR / CV (ingestia le
   separă deja), și atașamentul în sine.
4. Trimiterea pe WhatsApp o face **doar sesiunea coordonatoare**, de pe contul asistentului. Componenta descrisă aici nu
   trimite nimic.

## 3. Ce există (verificat pe 10.12.2026)

| Piesă | Stare | Observații |
|---|---|---|
| Apps Script de ingestie (registrul de automatizări, rândul 88) | activ, la 15 min | caută `has:attachment after:<cursor>` și ia doar conversațiile cu eticheta proiectului |
| Edge `ingest-document` | activ | scrie în Storage + `documente_proiect`; dedup pe (proiect, mesaj, fișier) |
| `documente_proiect` | 2.052 de rânduri; în ultimele 30 de zile 306 fișiere din 135 de mailuri, pe 19 proiecte | 1.418 PDF; restul Word, Excel, arhive, poze. `hash_sha256` e gol pe toate rândurile |
| Copia pe NAS (sincronizare la 10 min) | 2.045 din 2.052 au `nas_path` | serverul AI citește NAS-ul direct |
| Coada OCR locală (`docs/ocrlab/COADA_CITIRE.md`) | activă, doi cititori | arbitrajul plătit e oprit implicit și privește dezacordurile de citire, nu clasificarea |
| Trimiteri WhatsApp (`wa_trimiteri`, cheie de idempotență) | există | folosit de coordonatoare |

### 3.1 Golurile ingestiei (cauza pentru care documentele de test nu au intrat)

Pe 10.12 proiectul Huedin are ultimul document din 23.11, iar Segarcea Lot 2 nu are niciunul, deși filtrele lor au fost
sincronizate pe 09.12. Trei cauze, toate în Apps Script:

- **G1 — cursor pe data mesajului.** Căutarea cere mesaje mai noi decât ultima rulare. Un mail care primește eticheta
  după ce a sosit (etichetat de mână, sau filtru creat ulterior) nu mai e returnat niciodată.
- **G2 — filtrul nou nu atinge mailurile vechi.** Un filtru Gmail etichetează doar ce sosește după crearea lui. La
  `FILTRU_CREAT` / `FILTRU_REFACUT` nimic nu caută înapoi.
- **G3 — eșecul spre ERP e definitiv.** Dacă fișierul a ajuns în Drive, dar apelul spre ERP a picat
  (`SALVAT_FARA_ERP`), la rularea următoare fișierul există deja în Drive și se sare peste el.

**Propunere (felia F0, o singură publicare în Apps Script, cu „da”):**

- Trecere de reconciliere o dată pe zi (odată cu sincronizarea configurației): **o singură** căutare Gmail,
  `has:attachment newer_than:14d {label:… label:…}` cu toate etichetele proiectelor, apoi același drum ca acum. Costul în
  cota Gmail: o căutare pe zi, nu una pe proiect.
- La `FILTRU_CREAT` / `FILTRU_REFACUT`: o căutare cu criteriile filtrului pe ultimele 30 de zile, eticheta se adaugă pe
  conversațiile găsite, apoi intră pe drumul normal (generalizarea recuperării unice din 14.10).
- Pentru G3: dacă fișierul există în Drive, se încearcă totuși trimiterea spre ERP când jurnalul nu arată `SALVAT+ERP`
  pentru el; edge-ul răspunde deja `duplicat` fără să scrie a doua oară. Ca să nu urce din nou conținutul, edge-ul
  primește o acțiune ușoară „există?” (mesaj + fișier + proiect → da / nu). Asta e o schimbare de edge: PR separat,
  deploy cu „da”.

Fără F0, anunțurile funcționează doar pe ce intră deja; F0 nu depinde de restul și se poate livra prima.

## 4. Ce se construiește

```
documente_proiect (rând nou)
   └─ F1 triere fără AI (pe mail, nu pe fișier)
        └─ F2 textul primelor pagini (PDF nativ → altfel coada OCR)
             └─ F3 clasificare + extragere (reguli + model local, trebuie să fie de acord)
                  └─ F4 filtrul de conținut (date personale, HR) + textul din șablon
                       └─ rând în „anunțuri propuse” (stare: propus / neclar / exclus)
                            └─ coordonatoarea: arată → trimite → „trimis” / „respins”
```

### F1 — Triere fără AI

Unitatea este **mailul** (proiect + mesaj), nu fișierul: un mail cu 12 poze și un PDF dă cel mult un anunț. Se alege
documentul principal: PDF-ul sau Word-ul, nu pozele, arhivele și tabelele. Mailurile fără niciun PDF / Word se închid
direct ca `exclus` (motiv: `fara_document_text`). Mailurile care intră în două proiecte (de exemplu Lot 1 și Lot 2) dau
un rând pe proiect; coordonatoarea le poate uni într-un singur mesaj.

Nu se fac liste de subiecte „neimportante” scrise de mână: ce e raport periodic sau jurnal de șantier iese la F3 cu tipul
`rutina` și nu se anunță.

### F2 — Textul

Fișierul se citește de pe **NAS** (`nas_path`), nu din Storage: așa componenta nu are nevoie de nicio cheie de Storage.
Rândurile fără `nas_path` așteaptă sincronizarea (cel mult 3 încercări la 15 minute, apoi `neclar` cu motivul
`fara_fisier`). PDF cu text nativ: primele 3 pagini. PDF scanat: plan + cerere în coada OCR, tot primele 3 pagini,
cu `--cine anunturi`; rezultatul folosit e textul pe care cei doi cititori îl dau **la fel**. Word: textul documentului.

Textul extras nu se scrie în baza de date și nu în `paw-data`; rămâne în folderul de lucru al componentei, cu drepturi
doar pentru identitatea ei, și se șterge după 7 zile.

### F3 — Clasificare și extragere

Două citiri independente, care trebuie să dea **același tip**:

1. **Reguli** pe subiect + numele fișierului + primele rânduri (expresii pentru „ordin de începere”, „sistare”, „reluare”,
   „predare amplasament”, „convocare … recepție”, „penalități”, „garanție de bună execuție”, „factură”, „notificare”).
2. **Modelul local** (Ollama, pe serverul AI), cu ieșire strict JSON și listă închisă de valori.

Câmpuri: `tip` (listă închisă: `ordin_incepere`, `ordin_sistare`, `ordin_reluare`, `predare_amplasament`,
`convocare_receptie`, `adresa_cu_termen`, `notificare_penalitati`, `garantie`, `factura`, `rutina`, `altul`), `emitent`
(doar din lista: beneficiarul proiectului / dirigintele / alt emitent — nu text liber), `data_document`, `termen`,
`suma` + `moneda`, `ce_cere` (o propoziție, cel mult 140 de caractere).

Reguli de încredere:

- tip diferit între reguli și model, sau JSON invalid → `neclar`, **nu se anunță**;
- `rutina` și `altul` → `exclus`, nu se anunță;
- data, termenul și suma se păstrează doar dacă apar **ca atare** în textul extras (căutare exactă după normalizare);
  altfel câmpul rămâne gol. Modelul nu poate „inventa” o sumă care ajunge pe grup.

Arbitrajul plătit (un al treilea cititor, la `neclar`) **nu intră în v1**. Dacă lista de `neclar` iese mare la proba pe
istoric, se propune separat, cu plafon și cu „da” pe cost.

### F4 — Filtrul de conținut și textul anunțului

Textul anunțului se compune **din șablon**, din câmpurile de mai sus — niciodată text liber scris de model:

```
📨 <proiect scurt> — a venit <tip, pe românește> (contract <nr>), de la <emitent>, din <data>.
[Termen: <termen>.] [Se cere: <ce_cere>.] [Sumă: <suma> <moneda>.]
Documentul e în ERP la proiect.
```

Singurul câmp cu text venit din document este `ce_cere`. Pentru el:

- un singur rând, cel mult 140 de caractere, fără linkuri, fără adrese de mail;
- dacă conține ceva ce seamănă cu un CNP, un număr de telefon, un IBAN sau o adresă poștală → câmpul se scoate din anunț
  (anunțul pleacă fără „Se cere”), iar rândul primește marcajul `date_personale_scoase`;
- dacă documentul e de tip HR (CV, contract de muncă, decizie de personal, concediu medical) → `exclus`, oricare ar fi
  tipul găsit.

Suma apare doar la `notificare_penalitati`, `garantie` și `factura` (decizia 2 din §2).

### Lista „anunțuri propuse” (tabel nou — migrare, doar cu „da”)

`corespondenta_anunturi`: proiectul, mesajul, documentul principal + celelalte fișiere ale mailului, câmpurile extrase,
textul propus, starea (`propus` / `trimis` / `respins` / `neclar` / `exclus`), motivul, versiunea regulilor, cine a decis
și când, legătura cu trimiterea WhatsApp. Unic pe (proiect, mesaj): același mail nu dă două anunțuri.

- RLS pornit; citirea urmează regula documentelor de proiect (owner + cei cu acces la proiectul respectiv în Execuție);
- schimbarea stării (`trimis` / `respins`) — doar owner, prin funcție;
- scrierea propunerilor — doar componenta de pe server, prin funcții `SECURITY DEFINER` cu `search_path` fix;
- fără `DELETE` pentru nimeni; retenție: câmpurile extrase și textul se golesc la 90 de zile, rămâne starea.

În ERP: o listă simplă la Execuție (proiect, tip, dată, text, stare, legătură spre document). Ecranul vine după tabel,
în PR separat, doar cod de ecran.

## 5. Fișa de securitate (CLAUDE.md pct. 7)

| | |
|---|---|
| (a) Conținut extern citit | subiectul, expeditorul și textul atașamentelor din mailuri de la beneficiari, diriginți, subcontractori. Totul e **date**: nimic din text nu se execută și nu schimbă comportamentul componentei |
| (b) Ce scrie / face | doar rânduri în `corespondenta_anunturi`. Nu trimite WhatsApp, mail sau SMS. Nu atinge bani, drepturi sau alte tabele |
| (c) Identitate | rol Postgres dedicat, fără `BYPASSRLS`, cu drept doar pe funcțiile ei și pe citirea coloanelor necesare din `documente_proiect` / `executie_proiecte` (precedent: rolul colectorului WhatsApp). **Fără `service_role`**: fișierele se citesc de pe NAS |
| (d) Cine o pornește | Task Scheduler pe serverul AI, identitatea locală a serverului. Nu are punct de intrare HTTP |
| (e) Confirmare umană | fiecare anunț e doar **propus**. Trimiterea o face coordonatoarea, după regulile owner-ului pentru mesajele pe WhatsApp |

**(a) și (b) se ating** (citește conținut extern și scrie), deci poarta este: scrierea e limitată la lista de propuneri,
textul iese din șablon, iar pasul care ajunge la oameni (trimiterea) are confirmare umană și altă identitate.

Riscuri rămase, spuse deschis:

- un expeditor poate formula `ce_cere` ca pe un mesaj către colegi (maximum 140 de caractere, pe un rând). În perioada de
  probă fiecare text e văzut de om înainte să plece; după aceea rămâne limita de lungime și filtrul;
- un tip greșit dar plauzibil (regulile și modelul greșesc la fel) dă un anunț greșit. De aceea proba pe istoric (§7)
  înainte de orice activare;
- filtrul de date personale e pe tipare, nu e o garanție. `ce_cere` e singurul loc prin care ar putea trece.

## 6. Felii

| Felie | Ce | Ce cere „da” |
|---|---|---|
| F0 | repararea ingestiei (G1–G3) | publicarea în Apps Script; deploy edge pentru „există?” |
| PR-1 | nucleul: triere, reguli, șablon, filtru — funcții pure + teste, fără rețea și fără BD | nimic (doar cod + teste) |
| PR-2 | tabelul + funcțiile + rolul | migrarea; parola rolului (pusă de owner, în afara chatului) |
| PR-3 | componenta de pe server (citire NAS, coada OCR, modelul local, scriere prin funcții) | instalarea task-ului |
| PR-4 | lista din ERP | nimic (cod de ecran) |
| Activare | proba pe istoric → perioada de probă → regim normal | fiecare treaptă |

## 7. Proba

1. **Pe istoric, fără nicio scriere**: ultimele 30 de zile (135 de mailuri). Rezultatul: un tabel cu tipul găsit, textul
   propus și starea, citit de owner. Ținta: niciun anunț fals pe tipurile „tari” (ordine, predare, convocare).
2. **Pe mailurile din 10.12**: ordinul de începere Huedin (contract 726) și Segarcea Lot 2 (contract 805), după ce intră
   în ERP (depinde de F0 sau de etichetarea lor de mână urmată de resetarea cursorului).
3. **Perioada de probă**: coordonatoarea arată owner-ului fiecare text înainte de trimitere.

## 8. Întrebări deschise pentru owner

1. **Trimiterea după probă**: (A) rămâne cu confirmare la fiecare anunț; (B) fără confirmare pentru tipurile „tari”
   (ordine, predare, convocare), cu confirmare pentru penalități / garanții / facturi; (C) fără confirmare la toate.
   Recomandare: B, după două săptămâni curate.
2. **Program**: anunțurile pleacă doar în zile lucrătoare 08:00–18:00 (ce intră seara pleacă dimineața)? Recomandare: da.
3. **Mailurile trimise de noi** (răspunsuri ale firmei către beneficiar intră și ele prin filtru): se anunță doar ce
   **primim**? Recomandare: da, doar primite.
4. **F0**: reparăm ingestia acum (o publicare în Apps Script) sau etichetăm de mână cele două mailuri de test și reparăm
   după? Recomandare: acum — altfel orice proiect cu filtru nou pierde primele documente.
