# Anunțuri din corespondență pe WhatsApp — specificație v3.4 (10.12.2026)

Stare: **propunere, nimic livrat**. Fără migrare, fără deploy, fără modificări în Apps Script și fără activare până la
„da”-ul owner-ului. v2 a răspuns review-ului r1 (niciun text liber din document în anunț, aprobare fixă în v1, contracte
pentru PR-1). v3 răspunde review-ului r2 (NO-GO, 6 × P1 + 2 × P2): starea trimiterii nu se mai dublează (se citește din
coada WhatsApp existentă), reconcilierea merge pe etichetă fără reper de pagină, valorile se potrivesc pe token întreg,
data documentului a fost scoasă din anunț, retenția ține cont de stare, cererile OCR blocate au procedură.

> **Schimbare pentru v1 (10.12.2026, decizia coordonatoarei, după 4 runde de review pe cod): anunțul pleacă FĂRĂ sumă și
> FĂRĂ termen.** Citirea lor din document a tot acceptat valori care trebuiau omise (ultima rundă: „până la X sau Y”,
> „nu până la X”, o monedă necunoscută lângă suma validă). În v1 anunțul conține: proiectul, tipul documentului,
> emitentul, data primirii, „ce se cere” din lista închisă și trimiterea la ERP. Suma și termenul le citește omul în
> document. Codul de citire rămâne în `src/lib/anunturiCorespondenta/termenSuma.js`, cu testele lui și cu defectele
> deschise notate, **neconectat**. Unde textul de mai jos vorbește despre termen și sumă în anunț (§4-F3, §4-F4, §9.3),
> el descrie v2; pentru v1 valabil e acest paragraf. Consecință: în v1 **nimic din document nu ajunge în textul
> anunțului** — nici măcar o dată sau o cifră — deci limita reziduală pe date personale din §4-F3 și §5 nu se aplică v1.

## 1. Scop

Când prin filtrul de mail al unui proiect intră în ERP un document important (ordin de începere, sistare, reluare, predare
de amplasament, convocare la recepție, adresă cu termen, notificare de penalități, cerere legată de garanție, factură),
sistemul îl citește și **propune** un anunț scurt pentru grupul de WhatsApp al firmei. Exemplu:

> 📨 Segarcea Lot 2 — a venit un ordin de începere (contract 805), de la beneficiar, primit pe 10.12.2026. Documentul și detaliile sunt în ERP la proiect.

Anunțul trimite oamenii la ERP. Nu înlocuiește documentul și nu îl pune pe grup.

## 2. Decizii ale owner-ului (10.12.2026, transmise de coordonatoare)

1. **Un singur grup**: grupul general al firmei. Titlul exact stă în configurația de pe server, nu în repo. Grupul de
   ofertare nu primește aceste anunțuri.
2. **Se anunță și** adresele despre penalități, garanții sau facturi: tipul documentului și ce se cere, inclusiv suma dacă
   apare în adresă.
3. **Nu se anunță niciodată**: date personale (CNP, adresă de domiciliu, telefon privat), documentele HR / CV (ingestia le
   separă deja), și atașamentul în sine.
4. Trimiterea pe WhatsApp o face **doar sesiunea coordonatoare**, de pe contul asistentului. Componenta descrisă aici nu
   trimite nimic.

5. **Răspunsurile owner-ului din 10.12.2026 seara** (prin coordonatoare): anunțurile pleacă doar în zile lucrătoare,
   08:00–18:00; se anunță doar ce **primim**, nu și mailurile trimise de firmă; repararea ingestiei (F0) se face acum;
   se anunță și **nota de constatare** de la beneficiar și **actul adițional** (tipuri noi, în reguli din v3.4).

**Poarta fixă a v1 (nu e întrebare deschisă):** fiecare text propus este văzut și aprobat de owner înainte de trimitere.
Sunt doi pași distincți: (1) **aprobarea** — owner-ul, pe textul exact; (2) **trimiterea** — coordonatoarea, doar pentru
un rând aprobat. Orice relaxare (anunțuri fără aprobare) este o versiune nouă, cu decizie și analiză de securitate
separate; nu se activează dintr-o setare.

## 3. Ce există (verificat pe 10.12.2026)

| Piesă | Stare | Observații |
|---|---|---|
| Apps Script de ingestie (registrul de automatizări, rândul 88) | activ, la 15 min | caută `has:attachment after:<cursor>` și ia doar conversațiile cu eticheta proiectului |
| Edge `ingest-document` | activ | scrie în Storage + `documente_proiect` |
| `documente_proiect` | 2.052 de rânduri; în ultimele 30 de zile 306 fișiere din 135 de mailuri, pe 19 proiecte | 1.418 PDF; restul Word, Excel, arhive, poze. Index unic pe (proiect, mesaj, nume fișier). `hash_sha256` e gol peste tot |
| Copia pe NAS (sincronizare la 10 min) | 2.045 din 2.052 au `nas_path` | serverul AI citește NAS-ul direct |
| Coada OCR locală (`docs/ocrlab/COADA_CITIRE.md`) | activă, doi cititori | planurile se acceptă doar sub `paw-data` (sau sub rădăcina de citire a proiectelor) |
| Trimiteri WhatsApp (`wa_trimiteri`, cheie de idempotență unică) | există | folosit de coordonatoare |

### 3.1 Golurile ingestiei

Pe 10.12 proiectul Huedin are ultimul document din 23.11, iar Segarcea Lot 2 nu are niciunul, deși filtrele lor au fost
sincronizate pe 09.12.

**Sursa diagnosticului:** copia locală a scriptului de pe serverul AI (versiunea din 14.10.2026, în afara repo-ului),
citită integral. Înainte de orice schimbare, versiunea publicată se compară cu această copie (`clasp pull` într-un folder
nou + diff); dacă diferă, diagnosticul se reface pe versiunea publicată.

- **G1 — cursor pe data mesajului.** Interogarea e `has:attachment after:<ultima rulare − 30 min>`, iar mesajele mai vechi
  decât cursorul sunt sărite explicit. Un mail care primește eticheta după ce a sosit nu mai e luat niciodată.
- **G2 — filtrul nou nu atinge mailurile vechi.** Un filtru Gmail etichetează doar ce sosește după crearea lui. La crearea
  sau refacerea filtrului nimic nu caută înapoi.
- **G3 — eșecul spre ERP e definitiv.** Fișierul se salvează întâi în Drive; dacă apelul spre ERP pică, la rularea
  următoare fișierul există deja în Drive și funcția iese înainte de a mai încerca.

### 3.2 F0 — repararea ingestiei (o publicare în Apps Script, cu „da”)

Edge-ul **nu se schimbă** (propunerea „există?” din v1 e retrasă): deduplicarea rămâne cea de azi — verificare înainte de
încărcare plus indexul unic din baza de date, care închide și cursa dintre două cereri simultane (a doua primește
`duplicat`). Calea din Storage e derivată din (proiect, **data mesajului**, mesaj, nume). La reîncercare scriptul trimite
aceeași dată — data mesajului din Gmail, care nu se schimbă — deci aceeași cale și același obiect (`upsert`). Un obiect
orfan ar apărea doar dacă data trimisă ar diferi între două încercări ale aceluiași mesaj; scriptul nu are altă sursă
pentru ea. Nu se propune schimbarea căii.

| Gol | Reparație | Limite |
|---|---|---|
| G1 | trecere de reconciliere, o dată pe zi, odată cu sincronizarea configurației. **O etichetă pe rând**, în ordine circulară: `label:<eticheta> has:attachment newer_than:14d`, paginat până la capăt | cel mult 100 de conversații pe etichetă și 300 pe zi. Eticheta se procesează întreagă sau deloc: dacă nu mai încape în bugetul zilei, rămâne prima pentru a doua zi (se ține doar numele etichetei următoare, nu o poziție de pagină). O etichetă cu peste 100 de conversații în 14 zile nu se taie în tăcere: se procesează primele 100 și se scrie `RECONC_PLAFON` cu numărul găsit — semnal pentru o recuperare făcută de om |
| G2 | la filtru creat / refăcut: o căutare cu criteriile filtrului + `newer_than:30d`, eticheta se adaugă pe conversațiile găsite | cel mult 100 de conversații pe proiect; depășirea se scrie ca `BACKFILL_PLAFON` cu numărul găsit |
| G3 | fără listă separată. După o trimitere reușită spre ERP, fișierul din Drive primește în descriere marcajul `ERP: ok`. Reconcilierea (G1), când găsește fișierul deja în Drive **fără** marcaj și creat după data publicării F0, retrimite conținutul; edge-ul răspunde `duplicat` dacă rândul există | acoperă 14 zile; un fișier care tot pică după 14 zile apare zilnic în jurnal ca `SALVAT_FARA_ERP` până atunci, apoi rămâne pentru recuperare de om. Fișierele dinaintea publicării nu au marcaj și nu se retrimit |

**Cota Gmail, spus corect:** o căutare nu e o singură operație — fiecare conversație returnată costă citirea mesajelor și
a atașamentelor ei. Reconcilierea adaugă pe zi cel mult 300 de conversații citite. Conversațiile deja salvate se opresc la
verificarea numelui în Drive, fără copierea conținutului. Eroarea „too many times” oprește rularea curată, ca acum;
eticheta în lucru nu e marcată ca făcută și se reia a doua zi (reluarea e sigură: Drive și ERP deduplică).

**Ferestre care rămân neacoperite:** mailuri etichetate de mână la peste 14 zile de la sosire și mailuri mai vechi de 30
de zile la crearea filtrului. Pentru ele rămâne recuperarea la cerere (ca aceea din 14.10), făcută de om.

**Dubluri:** în Drive — verificarea numelui în folderul lunii (ca acum); în ERP — indexul unic. Reconcilierea nu poate
crea al doilea rând pentru același fișier.

**Teste (scriptul are funcții pure pentru ordinea etichetelor și buget):** o etichetă cu 350 de conversații (→ 100 +
`RECONC_PLAFON`), 5 etichete × 90 (→ trei azi, două mâine, niciuna pe jumătate), eroare de cotă la mijlocul unei etichete
(→ aceeași etichetă a doua zi).

F0 nu depinde de restul și se poate livra prima. Fără F0, anunțurile funcționează doar pe ce intră deja.

## 4. Ce se construiește

```
documente_proiect (rânduri noi ale unui mail)
   └─ F1 triere fără AI (pe mail, nu pe fișier)
        └─ F2 textul primelor pagini (PDF nativ → altfel coada OCR)
             └─ F3 clasificare + extragere (reguli + model local, trebuie să fie de acord)
                  └─ F4 validarea fiecărui câmp + textul din șablon
                       └─ rând în lista de anunțuri (propus / neclar / exclus)
                            └─ owner: aprobă / respinge → coordonatoarea: trimite
```

### F1 — Triere fără AI

Unitatea este **mailul** (proiect + mesaj). Regulile exacte (alegerea documentului principal, momentul în care mailul e
considerat complet, mailurile trimise de firmă) sunt în §9.1.

### F2 — Textul

Fișierul se citește de pe **NAS** (`nas_path`), nu din Storage: componenta nu are nicio cheie de Storage. Fără `nas_path`
după 3 încercări la 15 minute → `neclar`, motiv `fara_fisier`.

- **PDF cu text nativ / Word:** textul primelor 3 pagini, extras în memorie. Nu se scrie pe disc.
- **PDF scanat:** trece prin coada OCR existentă. Coada acceptă planuri doar sub `paw-data`, deci (corecție față de v1)
  **copiile de lucru stau în `paw-data\anunturi_coresp\<id>\`**, cu drepturile obișnuite ale acelui folder.

Verificarea HR pe subiect și pe numele fișierului (§9.4) se face **înainte** de OCR: un document HR nu ajunge în coadă.

Inventarul copiilor pentru un document scanat, toate sub `paw-data\anunturi_coresp\<id>\`:

| Copie | Cine o scrie | Conține text din document? |
|---|---|---|
| `pdf\doc.pdf` — primele 3 pagini (nume fix, nu numele original) | componenta | da |
| imaginile benzilor + `plan.json` | pasul `plan` | da |
| `read_lighton.json`, `read_mineru.json`, `comparatie.json`, `dezacorduri.jsonl`, `text_conv.txt` | coada OCR | da |
| `ocr_coada\cereri\cNNNNNN.json` și rândurile din `ocr_coada\jurnal.jsonl` | coada OCR | nu — căi, stări, numărători; calea conține doar `<id>` numeric. Rămân după regulile cozii, nu le șterge componenta |

Curățarea, pe stări ale cererii:

- **preluat rezultatul** (`gata`): componenta șterge imediat folderul `<id>`;
- **stare finală fără rezultat** (`eroare`, `anulata`) sau **fără cerere** (cădere între `plan` și `adauga`): trecerea
  zilnică șterge folderul; anunțul devine `neclar`, motiv `ocr_esuat`;
- **`asteapta` de peste 24 de ore**: componenta anulează cererea (`coada anuleaza`), apoi ca mai sus;
- **activă (`citeste_*`, `compara`) de peste 24 de ore**: coada nu permite anularea. Componenta **nu atinge folderul**,
  trece anunțul în `neclar` cu motivul `ocr_blocat` și scrie o alertă în jurnalul ei, repetată zilnic. Deblocarea e a
  omului, cu procedura cozii (`COADA_CITIRE.md`, „Revenire” și cazul `interrupted_needs_review`); după ce cererea ajunge
  în stare finală, trecerea zilnică șterge folderul. Limita de 7 zile din fișa de securitate e deci o țintă pentru
  cazurile normale; un blocaj o poate depăși, vizibil în alertă.

Jurnalul componentei conține doar id-uri, stări și numărători, niciodată text din document.

Textul folosit dintr-un scan este doar cel de pe benzile **fără dezacord** între cititori. Dacă un câmp extras (termen,
sumă) cade pe o bandă cu dezacord, câmpul rămâne gol; dacă tipul se sprijină doar pe benzi cu dezacord → `neclar`.

### F3 — Clasificare și extragere

Două citiri independente, care trebuie să dea **același tip**: regulile (§9.2) și modelul local (Ollama pe serverul AI,
ieșire strict JSON, liste închise). Modelul primește textul ca date, cu instrucțiunea fixă că nimic din el nu e comandă;
ieșirea lui e validată câmp cu câmp, deci o „instrucțiune” din document poate cel mult strica un câmp, care atunci pică
la validare.

Câmpurile și **singura sursă admisă** pentru fiecare:

| Câmp din anunț | Sursă | Validare |
|---|---|---|
| proiect (nume scurt) | ERP: eticheta proiectului, nu documentul | litere, cifre, spațiu, cratimă; cel mult 40 de caractere |
| nr. contract | ERP: `nr_contract` al proiectului | cifre, litere, `/ . -`, cel mult 20; altfel se omite |
| tip | listă închisă (11 valori) | reguli = model |
| emitent | listă închisă: `beneficiar`, `diriginte`, `proiectant`, `autoritate`, `subcontractor`, `alt_emitent` | valoare din listă; niciun nume propriu în anunț |
| data primirii | ERP: `data_mail` a mesajului (nu documentul) | dată validă; în anunț „primit pe” |
| termen | document | regulile din §9.3: token întreg, pe un rând cu expresie de termen, unic; între azi − 7 zile și azi + 365 |
| sumă + monedă | document, doar la `notificare_penalitati`, `garantie`, `factura` | regulile din §9.3: token întreg, moneda pe același rând, unică în text; mai mare ca 0 și sub 1.000.000.000; cel mult două zecimale |
| ce se cere | **listă închisă** (corecție față de v1, unde era text liber): `transmitere_documente`, `prezenta`, `plata`, `remediere`, `raspuns`, `luare_la_cunostinta` | valoare din listă; fiecare are un text fix în șablon |

**În v1 niciun șir de caractere scris de expeditor nu ajunge în anunț.** Din document trec cel mult **o dată (termenul) și
o sumă**, fiecare într-o formă strictă. Data documentului nu se mai extrage: anunțul folosește data primirii mailului, din
ERP. Consecințe:

- o instrucțiune nu poate trece printr-o dată sau o sumă;
- un telefon, un CNP sau o adresă nu pot trece nici ele: nu au forma unei date și nu sunt urmate de monedă pe același rând
  în forma cerută (un CNP are 13 cifre legate, fără separatori și fără monedă). Scurgerea de date personale **în textul
  anunțului** e deci mult îngustată prin construcție, dar nu dovedită imposibilă: forma tokenului nu dovedește înțelesul
  lui (o dată de naștere pe un rând cu „până la”, un număr scurt urmat de „lei”). Limita aceasta rămâne, iar poarta ei
  este aprobarea: owner-ul vede câmpurile extrase lângă legătura spre document (§4.1);
- ce rămâne pentru detectare (§9.4) este altă întrebare: dacă documentul **este despre o persoană** (HR, act personal),
  caz în care nu se propune niciun anunț.

Reguli de încredere:

- tip diferit între reguli și model, JSON invalid sau valoare în afara listelor → `neclar`, nu se propune;
- `rutina` și `altul` → `exclus`;
- orice semn de HR sau de date personale în subiect, nume de fișier sau text (§9.4) → `neclar` (nu `exclus`: îl vede un
  om), fără text propus.

Arbitrajul plătit nu intră în v1.

### F4 — Textul anunțului

```
📨 <proiect> — a venit <tip> (contract <nr>), de la <emitent>, primit pe <data primirii>.
[Se cere: <text fix al valorii>.]
Documentul și detaliile sunt în ERP la proiect.
```

(v1. În v2, pe rândul opțional se adaugă `Termen: …` și `Sumă: …`, după repararea citirii lor.)

Toate bucățile sunt fie texte fixe din cod, fie câmpuri validate din tabelul de mai sus. Rândurile opționale lipsesc când
câmpul e gol.

### 4.1 Lista de anunțuri (tabel nou — migrare, doar cu „da”)

`corespondenta_anunturi`: proiectul, mesajul, documentul principal, celelalte fișiere ale mailului, câmpurile extrase,
textul propus, starea, motivul, versiunea regulilor, cine a aprobat / respins și când, `trimitere_cheie` (uuid) și
`text_hash`. Unic pe (proiect, mesaj).

**Tabelul se oprește la aprobare.** Starea trimiterii **nu se dublează** aici: coada WhatsApp existentă (`wa_trimiteri`,
migrarea `20270209a`) are deja stările, lacătul, reluarea după cădere și tratarea rezultatului incert. Lista din ERP
arată starea trimiterii printr-un view care leagă cele două tabele pe cheie.

| Din | În | Cine | Condiție |
|---|---|---|---|
| — | `propus` / `neclar` / `exclus` | componenta | o singură inserare pe (proiect, mesaj); a doua = fără efect |
| `neclar`, `exclus` | `propus` / `neclar` / `exclus` | componenta | o singură reevaluare, doar dacă rândul n-a fost atins de om (fișier sosit ulterior sau versiune nouă de reguli) |
| `propus` | `aprobat` | owner | apelul trimite amprenta textului văzut; diferă de `text_hash` din rând = refuz. La aprobare se generează `trimitere_cheie` (uuid, o singură dată, neschimbabil) |
| `propus`, `neclar` | `respins` | owner | cu motiv |
| `propus` | `expirat` | jobul zilnic | neaprobat de 14 zile |
| `aprobat` | `expirat` | jobul zilnic | fără rând în `wa_trimiteri` cu `trimitere_cheie` după 7 zile: aprobarea nu mai e valabilă, un anunț vechi nu mai pleacă |

**Trimiterea (contractul cu coada WhatsApp, fără funcții noi acolo):**

- **punerea în coadă e atomică și pe server** (corecție după review r3, neverificată încă de o rundă nouă): o funcție
  nouă, în migrarea PR-2, primește doar id-ul anunțului. În aceeași tranzacție: blochează rândul (`FOR UPDATE`), verifică
  starea `aprobat` și că aprobarea nu a depășit 7 zile, ia **din rând** textul și cheia și **din configurare** contul și
  grupul, apoi apelează funcția existentă de punere în coadă. Apelantul nu poate da text, cheie sau destinatar. Jobul de
  expirare ia același lacăt de rând, deci expirarea și punerea în coadă nu se pot intercala: ori anunțul e în coadă, ori
  e expirat. Funcția existentă din coada WhatsApp nu se modifică; drepturile noi (cine poate apela funcția nouă) se
  stabilesc în PR-2, cu acordul owner-ului;
- `text_hash` din rândul anunțului se calculează cu aceeași funcție ca în coada WhatsApp (`wa_text_hash`), deci cele două
  amprente se pot compara direct;
- funcția existentă refuză o a doua cerere cu aceeași cheie dacă textul, contul sau contactul diferă; cu aceeași cheie și
  același conținut întoarce rândul existent. Un anunț are deci cel mult o trimitere;
- **grupul configurat**: un tabel de configurare cu un singur rând (id-ul contactului de tip grup din `wa_contacte`),
  scris doar de owner. View-ul listei arată, pentru fiecare anunț aprobat: starea din `wa_trimiteri` și un semnal
  `nepotrivire` dacă amprenta textului sau contactul din coadă diferă de cele aprobate / configurate. `nepotrivire` nu
  ar trebui să apară niciodată; dacă apare, e un incident de arătat owner-ului, nu o stare de lucru;
- căderea coordonatoarei în timpul trimiterii, reluarea și rezultatul `incert` se tratează **doar** în coada WhatsApp, cu
  regulile ei (inclusiv „incert nu se retrimite orbește”). Rândul anunțului rămâne `aprobat` și nu participă.

**Alte reguli:**

- **Fișiere sosite ulterior** la același mail: se adaugă la lista de fișiere a rândului. Starea și textul unui rând
  `propus` / `aprobat` / `respins` / `expirat` nu se schimbă.
- **Concurență:** componenta rulează într-o singură instanță (mutex local); inserarea se sprijină oricum pe unicitatea din
  baza de date. Trecerile de stare sunt `UPDATE` condiționat pe starea veche; zero rânduri = refuz.

**Drepturi:**

- RLS pornit. `SELECT`: aceeași regulă ca la documentele proiectului. Fără politici de `INSERT` / `UPDATE` / `DELETE`
  pentru utilizatori: toate scrierile trec prin funcții.
- Funcțiile sunt `SECURITY DEFINER`, cu `search_path = public, pg_temp`, deținute de rolul care deține tabelul (rolul de
  migrare), cu `REVOKE EXECUTE FROM PUBLIC`. Pentru că rulează cu drepturile deținătorului, **fiecare își verifică singură
  apelantul**: funcțiile componentei acceptă doar `session_user` = rolul componentei; funcțiile de decizie verifică
  `is_owner` pe `auth.uid()`. `EXECUTE` se acordă doar rolului potrivit.
- Rolul componentei: `LOGIN`, fără `BYPASSRLS`, fără apartenență la alte roluri; `EXECUTE` pe funcțiile ei și atât. Nu are
  `SELECT` direct pe tabele: rândurile de procesat (id, proiect, mesaj, nume fișier, tip MIME, subiect, expeditor,
  `nas_path`, eticheta și nr. contractului) le primește tot printr-o funcție, limitată la aceste coloane.
- `DELETE`: nu există funcție și nu există politică. Excepția administrativă e doar rolul de migrare, prin migrare
  revizuită.

**Retenție, pe stare.** Un job `pg_cron` zilnic (în aceeași migrare) face întâi expirările din tabelul de stări, apoi
golește câmpurile extrase și textul propus (și marchează `continut_sters_la`) la rândurile mai vechi de 90 de zile care
sunt în stare **finală**:

| Stare | Se golește la 90 de zile? |
|---|---|
| `exclus`, `neclar`, `respins`, `expirat` | da |
| `aprobat`, cu trimitere în stare finală în coada WhatsApp (`sent`, `failed`) | da |
| `aprobat`, cu trimitere nefinală (inclusiv `incert`) | **nu** — textul rămâne până se rezolvă acolo; rândul apare într-o listă de „blocate” pentru owner |
| `propus`, `aprobat` fără trimitere | nu ajung la 90 de zile: expiră la 14, respectiv 7 |

Rămân după golire: proiectul, mesajul, tipul, starea. Copia textului din `wa_trimiteri` urmează retenția cozii WhatsApp
(conținutul mesajelor se șterge acolo după regula ei), nu e atinsă de acest job. Verificare: numărul rândurilor în stare
finală, mai vechi de 91 de zile, cu `continut_sters_la IS NULL` = 0.

**Ce vede owner-ul la aprobare:** textul exact, tipul, câmpurile extrase, numele fișierului principal și legătura care
deschide documentul din ERP. Aprobarea e pe text; verificarea față de document e la îndemână, nu impusă.

În ERP: o listă simplă la Execuție (proiect, tip, dată, text, stare, legătură spre document), cu „Aprobă” / „Respinge”
doar pentru owner. PR separat, doar cod de ecran.

## 5. Fișa de securitate (CLAUDE.md pct. 7)

| | |
|---|---|
| (a) Conținut extern citit | subiectul, expeditorul, numele fișierelor și textul atașamentelor din mailuri de la beneficiari, diriginți, subcontractori. Totul e **date** |
| (b) Ce scrie / face | doar rânduri în `corespondenta_anunturi`, prin funcții. Nu trimite WhatsApp, mail sau SMS. Nu atinge bani, drepturi sau alte tabele |
| (c) Identitate | rol Postgres dedicat, descris în §4.1. **Fără `service_role`**: fișierele se citesc de pe NAS |
| (d) Cine o pornește | Task Scheduler pe serverul AI. Nu are punct de intrare HTTP |
| (e) Confirmare umană | **fiecare** anunț: aprobarea owner-ului pe textul exact, apoi trimiterea de către coordonatoare. Fără excepții în v1 |

**(a) și (b) se ating**, deci porțile sunt: scrierea e limitată la lista de propuneri; în text nu intră niciun șir scris
de expeditor; trimiterea cere aprobare umană și altă identitate.

Riscuri rămase:

- un tip greșit dar plauzibil (regulile și modelul greșesc la fel) dă o propunere greșită — o prinde aprobarea;
- un termen sau o sumă reală din document, dar care se referă la altceva — reduse de regulile de unicitate din §9.3,
  restul îl prinde aprobarea;
- copiile de lucru ale scanurilor stau în `paw-data`, citibile de celelalte unelte de pe server: până la 7 zile în mod
  normal, mai mult dacă cererea OCR e blocată (cu alertă zilnică);
- detectarea „document despre o persoană” (§9.4) e pe tipare și poate rata. Ce scapă ajunge la owner ca propunere cu
  text din șablon (tip, emitent, termen, sumă) — fără nume, dar posibil despre un subiect care nu trebuia anunțat, iar
  termenul sau suma pot avea, rar, înțeles personal (§4-F3). Asta e limita reziduală, iar poarta ei e aprobarea.

## 6. Felii

| Felie | Ce | Ce cere „da” |
|---|---|---|
| F0 | repararea ingestiei (G1–G3) | publicarea în Apps Script |
| PR-1 | nucleul din §9: funcții pure + teste, fără rețea, fără BD, fără fișiere | nimic (cod + teste) |
| PR-2 | tabelul, funcțiile, rolul, jobul de retenție | migrarea; parola rolului (pusă de owner, în afara chatului) |
| PR-3 | componenta de pe server (NAS, coada OCR, modelul local, scriere prin funcții) | instalarea task-ului |
| PR-4 | lista din ERP | nimic (cod de ecran) |
| Activare | proba pe istoric → funcționare cu aprobare la fiecare anunț | fiecare treaptă |

## 7. Proba și criteriile de acceptare

1. **Setul etichetat:** mailurile din ultimele 30 de zile (135). Pentru fiecare, owner-ul sau un om numit de el notează
   într-un tabel tipul corect (una din cele 11 valori) și dacă merita anunțat. Tabelul stă în afara repo-ului.
2. **Rularea pe istoric, fără nicio scriere** în baza de date: același tabel, cu tipul găsit, starea și textul propus.
3. **Criterii** (pe tipurile „tari”: ordine, predare, convocare, penalități):
   - anunțuri false (propus, dar eticheta spune altceva): **0**;
   - omisiuni (eticheta spune „de anunțat”, sistemul a dat `exclus`): **0**; `neclar` nu e omisiune, dar se numără;
   - `neclar` pe tipurile „tari”: cel mult 1 din 5;
   - niciun text propus nu conține altceva decât bucățile din §4 (verificat automat: textul se reconstruiește din câmpuri
     și trebuie să fie identic).
   Sub prag → se corectează regulile și se repetă pe același set, apoi pe săptămâna următoare ca set nou.
4. **Mailurile din 10.12** (ordinul de începere Huedin, contract 726; Segarcea Lot 2, contract 805), după ce intră în ERP.

## 8. Întrebări deschise pentru owner

Întrebările 1–3 din versiunile anterioare (programul, doar mailuri primite, F0) au răspuns: vezi §2, punctul 5.
Setul de probă (§7.1) e pre-etichetat de sesiunea de lucru, iar un eșantion îl verifică owner-ul cu coordonatoarea.

1. **Documentele emise de firmă și redirecționate de un coleg cu „FW:”** trec azi drept primite (§9.2.1, capcana).
   Regula de excludere se alege după proba pe textul documentelor (PR-3).

## 9. Contractele nucleului (PR-1)

Funcții pure, în `src/lib/anunturiCorespondenta/`, cu teste vitest. Intrările sunt obiecte simple; nicio funcție nu
citește fișiere, rețea sau ceas (data curentă vine ca parametru).

### 9.1 `triazaMail(fisiere, optiuni) → { stare, motiv, principal, celelalte }`

- `fisiere`: rândurile aceluiași (proiect, mesaj): id, nume, tip MIME, mărime, expeditor, subiect, `creat_la`.
- **Complet:** mailul se evaluează când ultimul lui fișier a intrat de cel puțin 20 de minute (`optiuni.acum`); altfel
  `stare = 'asteapta'`.
- **Trimis de firmă:** expeditor pe domeniul firmei (`optiuni.domeniuPropriu`) și subiect fără prefix de redirecționare
  (`FW:` / `Fwd:` / `RE:` urmat de `FW:`) → `exclus`, motiv `trimis_de_noi`. Un mail redirecționat de un coleg rămâne
  în joc: documentul din el vine din afară.
- **Candidați:** PDF și Word (după tipul MIME, apoi după extensie când tipul e `application/octet-stream`). Niciun
  candidat → `exclus`, motiv `fara_document_text`.
- **Principalul, determinist:** (1) candidatul al cărui nume conține un cuvânt-cheie de tip din §9.2, în ordinea
  priorității tipurilor; (2) altfel PDF înaintea Word; (3) altfel cel mai mic id. Numele care încep cu `anexa` / `anexă`
  sunt ultimele la orice egalitate.
- Peste 5 candidați fără niciun cuvânt-cheie → `neclar`, motiv `prea_multe_documente`.

### 9.2 `clasificaReguli(subiect, numeFisier, text) → { tip, dovezi }`

Normalizare comună (§9.5), apoi expresii pe trei surse cu greutăți: text (primele 40 de rânduri) 3, nume fișier 2,
subiect 1. Tipul cu scorul cel mai mare câștigă; egalitate → ordinea priorității de mai jos; scor 0 → `altul`.

| Prioritate | Tip | Expresii (pe text normalizat) |
|---|---|---|
| 1 | `ordin_sistare` | `ordin(ul)? (administrativ )?de sistare`, `sistarea (executiei\|lucrarilor)` |
| 2 | `ordin_reluare` | `ordin(ul)? (administrativ )?de reluare`, `reluarea (executiei\|lucrarilor)` |
| 3 | `ordin_incepere` | `ordin(ul)? (administrativ )?de incepere` |
| 4 | `predare_amplasament` | `proces[- ]verbal de predare[- ]primire a? ?amplasament`, `predare(a)? (a )?amplasament` |
| 5 | `convocare_receptie` | `convoca(re\|tor)` + `receptie` în același rând sau în rânduri vecine |
| 6 | `notificare_penalitati` | `penalitati`, `daune[- ]interese`, `notificare( de)? intarziere` |
| 7 | `garantie` | `garanti(e\|a) de buna executie`, `scrisoare de garantie`, `polita de garantie` |
| 8 | `factura` | `factura (fiscala\|nr|seria)` în text; numele fișierului singur nu ajunge |
| 9 | `nota_constatare` | `nota de constatare` |
| 10 | `act_aditional` | `act(ul)? aditional`, dar nu „act adițional (nr. N) la polița …” (hârtie de asigurator) |
| 11 | `adresa_cu_termen` | `(pana la( data de)?\|in termen de\|cel tarziu( la)?)` urmat, în cel mult 40 de caractere, de o dată sau de „N zile” |
| 12 | `rutina` | `raport (zilnic\|saptamanal\|lunar)`, `jurnal(e)? de santier`, `situati(e\|i) de lucrari`, `centralizator`, `minuta` |
| 13 | `altul` | nimic din cele de mai sus |

`adresa_cu_termen` se dă doar când niciun tip 1–10 nu are scor. `rutina` câștigă în fața lui `adresa_cu_termen` doar dacă
expresia de rutină e în subiect sau în numele fișierului.

### 9.3 `valideazaCampuri(brut, proiect) → { campuri, scoase[] }` (v1) și citirea termenului / sumei (v2, neconectată)

**v1:** funcția nu primește textul documentului. Din ieșirea modelului trec doar `tip`, `emitent` și `ce_cere`, fiecare
din lista lui închisă; `termen` / `suma` / `moneda` se ignoră și se notează (`termen_neconectat_v1`,
`suma_neconectata_v1`). Restul secțiunii descrie `valideazaTermenSiSuma(brut, text, azi)` din `termenSuma.js`, pentru v2.
Înainte de conectare trebuie închise: alternativele de dată după aceeași expresie („până la X sau Y”), expresiile negate
(„nu până la X”), monedele necunoscute (orice cod de trei litere lângă un număr), plus o rundă de review dedicată.

`brut` = ieșirea modelului (obiect oarecare). `brut` care nu e obiect, sau `tip` în afara listei → `{ campuri: null }`
(apelantul dă `neclar`). Câmpurile din liste închise: valoare din listă sau scoase. Termenul și suma **nu se iau din
ieșirea modelului ca text**: funcția își extrage singură candidații din document și acceptă valoarea modelului doar dacă
e egală cu un candidat. Fiecare câmp scos primește un motiv în `scoase`.

**Candidați de termen.** Token de dată: `zz.ll.aaaa`, `zz/ll/aaaa`, `zz-ll-aaaa` sau `zz <luna în litere> aaaa`, mărginit
la ambele capete de început / sfârșit de rând, spațiu sau punctuație care nu e cifră (deci `11.12.2026` nu se găsește în
`111.12.2026` sau `11.12.20265`); dată calendaristică reală; în intervalul din §4-F3. Contează doar tokenii aflați pe un
rând care conține o expresie de termen (rândul 9 din §9.2). Rezultat: exact un candidat distinct → acela, dacă modelul a
dat aceeași dată; zero → câmp gol, motiv `termen_negasit`; doi sau mai mulți distincți → câmp gol, motiv
`termen_ambiguu`; modelul a dat altă dată → câmp gol, motiv `termen_nepotrivit`.

**Candidați de sumă.** Token numeric: grupe de cifre cu separator de mii `.` sau spațiu și, opțional, `,` urmat de exact
două zecimale; mărginit la stânga de început de rând, spațiu sau `:` și la dreapta de spațiu urmat de monedă
(`lei`, `RON`, `EUR`, `euro`) pe același rând — deci `100` nu se găsește în `1000 lei`, iar un număr fără monedă lângă el
nu e candidat. **Semnul face parte din token:** dacă înaintea cifrelor, peste orice spații orizontale, stă `-`, `−`, `–`,
`+` sau `±`, tokenul e „cu semn” și **nu e candidat**. **Suma în paranteze** se recunoaște separat, ca pereche: `(`,
spații opționale, tokenul numeric, spații opționale, `)`, apoi spațiu și moneda — sau moneda înăuntrul parantezei
(`(100 lei)`); și ea e „cu semn”. Orice sumă cu semn găsită oriunde în text dă `suma_ambigua` pentru tot documentul,
**chiar dacă există și o altă sumă pozitivă validă** (teste: `-100 lei`, `- 100 lei`, `(100) lei`, `( 100 ) lei`,
`(100 lei)`, `250 lei` + `(100) lei` în același text → ambiguă; `: 100 lei`, `100 lei` → candidat). Valoare > 0 și < 1.000.000.000. Rezultat, la fel: exact un candidat distinct (valoare + monedă) în tot
textul și egal cu al modelului → acela; altfel câmp gol, cu motiv `suma_negasita` / `suma_ambigua` / `suma_nepotrivita`.
„Cu și fără TVA” în același document înseamnă două sume → `suma_ambigua`, anunțul pleacă fără sumă.

Un câmp gol nu oprește anunțul: rândul opțional din șablon lipsește.

### 9.4 `semneSensibile(subiect, numeFisier, text) → string[]`

Rolul funcției: să spună dacă documentul **este despre o persoană**, nu să curețe textul anunțului (în acela intră din
document doar un termen și o sumă, cu limita reziduală din §4-F3). Întoarce lista semnelor găsite (goală = curat). HR: `curriculum vitae`, `\bcv\b`,
`contract individual de munca`, `decizie de (incetare\|suspendare\|sanctionare)`, `concediu medical`,
`adeverinta de (salariat\|venit)`, `stat de plata`, `fisa postului`. Act personal: 13 cifre legate care încep cu 1–8
(formă de CNP), `\bCNP\b`, `domiciliat`, `cu domiciliul`, `carte de identitate`, `\bCI seria\b`, `persoana fizica`,
`subsemnatul`. Orice semn → apelantul dă `neclar`, **fără text propus**.

Nu se caută telefoane, adrese poștale sau IBAN-uri: apar în antetul oricărei adrese oficiale (ale firmelor), deci ar trece
totul în `neclar` fără niciun câștig, iar forma lor nu trece de regulile pentru termen și sumă (§9.3). Limita detectării
e spusă în §5.

### 9.5 Normalizare și `compuneAnunt(campuri, proiect) → string`

Normalizare: litere mici, fără diacritice (inclusiv formele vechi cu sedilă), spațiile de orice fel (și cele
neîntreruptibile) reduse la unul, liniuțele de orice fel reduse la `-`. `compuneAnunt` e singura funcție care produce
text pentru oameni; folosește exclusiv texte fixe și câmpurile validate; rezultatul are cel mult 400 de caractere.
`compuneAnunt` **nu primește textul documentului** ca parametru — proveniența e garantată de semnătură. Proprietăți
testate: (1) reconstruire exactă — pentru orice `campuri` valide, rezultatul e egal cu șablonul completat de un al doilea
compozitor, scris independent în test; (2) fiecare caracter al rezultatului vine dintr-un text fix sau dintr-un câmp
validat (testul desface rezultatul înapoi în bucăți și nu rămâne nimic); (3) `valideazaCampuri` pe un document care
conține chiar textul șablonului sau numele proiectului dă aceleași câmpuri ca fără ele.

### 9.2.1 Vocabular de adăugat — listă, NEVALIDATĂ (10.12.2026)

Din pre-etichetarea a 136 de mailuri (30 de zile), făcută doar după subiect și numele fișierelor: din 13 mailuri „de
anunțat”, regulile de mai sus au nimerit unul. Lista de mai jos e ce lipsea. **Nu e în cod.** Intră în reguli doar după
proba pe textul documentelor (PR-3), expresie cu expresie, cu numărul de anunțuri false pe care îl aduce fiecare.

| Tip | Expresii candidate (text normalizat) | Unde au apărut | Risc de fals pozitiv |
|---|---|---|---|
| `garantie` | `\bgbe\b`; `garanti(e\|a\|i\|ei\|ilor)` + (`restituire\|eliberare\|deblocare\|prelungire\|actualizare\|constituire`) în același rând; `restituire (gp\|garantie)`; `polita (gbe\|car)`; `act aditional .* la polita` | subiect și nume de fișier | mare pe „garanție” singur (garanția echipamentelor); de aceea doar în pereche cu verbul |
| `factura` | `factura` în **subiect**, urmat de nume de firmă sau număr; `e-factura`; `factura_` / `factura ` la începutul numelui de fișier | subiect și nume de fișier | facturile emise de firmă (trebuie regula „trimis de noi”, vezi mai jos); „factură proforma” |
| `convocare_receptie` | `receptie (a )?lucrari(lor)?`; `receptia la terminarea lucrarilor`; `receptie finala` — fără cuvântul „convocare” | subiect („Recepție lucrări zona …”) | „recepții materiale”, „recepția materialelor” (rutină) — de exclus explicit |
| `notificare_penalitati` | `notificare (de )?intarziere (a )?(executiei\|lucrarilor)`; `intarziere executie lucrari` | nume de fișier | notificările **emise de firmă** către subcontractanți |
| `adresa_cu_termen` | `adresa nr\.? \d+` de la beneficiar, când textul conține termen | subiect | nu se poate judeca fără text |
| tip care lipsește din listă | `punct de vedere` (la contestații) | subiect și nume de fișier | ține de ofertare / litigiu; nu s-a cerut |
| `rutina` (de întărit) | `jurnale? de santier`; `centralizator`; `schema de montaj`; `pachet de lansare`; `raport lunar`; `situati(e\|i) de (plata\|lucrari)`; `sl ?\d+`; `borderou`; `f3`; `masuratori factori de mediu` | subiect și nume de fișier | — (reduce `neclar`) |

**Capcană găsită, de rezolvat la PR-3, nu prin vocabular:** un document **emis de firmă** și redirecționat de un coleg cu
„FW:” trece de regula „trimis de noi” (§9.1). Două căi posibile: (a) numele fișierului sau antetul documentului poartă
numărul de ieșire al firmei („Adresa nr. … Gazpet”, codul de document cu prefixul firmei); (b) emitentul extras de model
= firma → `exclus`. De ales după proba pe text.

### 9.6 Teste cerute

Câte un caz pozitiv și unul negativ pe fiecare tip; egalitățile de prioritate (sistare + reluare în același text);
`convocare` fără `receptie`; factură doar în numele fișierului; mail cu 12 poze + 1 PDF; mail cu 2 PDF (adresă + anexă);
mail trimis de firmă vs. redirecționat; mail incomplet; ieșire de model cu câmp în plus, cu tip inventat, cu sumă care nu
apare în text, cu termen în afara intervalului, cu „instrucțiune” în loc de valoare; `100` față de `1000 lei`; sumă fără
monedă pe rând; două sume (cu și fără TVA); două termene; termen pe un rând fără expresie de termen; text cu formă de
CNP; subiect cu „CV”; proprietățile din §9.5 pe intrări generate.
