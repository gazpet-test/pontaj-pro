# Anunțuri din corespondență pe WhatsApp — specificație v2 (10.12.2026)

Stare: **propunere, nimic livrat**. Fără migrare, fără deploy, fără modificări în Apps Script și fără activare până la
„da”-ul owner-ului. v2 răspunde review-ului r1 (NO-GO, 5 × P1 + 1 × P2): niciun text liber din document nu mai ajunge în
anunț, confirmarea umană e fixă în v1, OCR-ul și retenția au inventar, F0 are limite, tabelul are matrice de stări, iar
PR-1 are contracte (§9).

## 1. Scop

Când prin filtrul de mail al unui proiect intră în ERP un document important (ordin de începere, sistare, reluare, predare
de amplasament, convocare la recepție, adresă cu termen, notificare de penalități, cerere legată de garanție, factură),
sistemul îl citește și **propune** un anunț scurt pentru grupul de WhatsApp al firmei. Exemplu:

> 📨 Segarcea Lot 2 — a venit un ordin de începere (contract 805), de la beneficiar, din 10.12.2026. Documentul e în ERP la proiect.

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
`duplicat`). Fișierul din Storage are calea derivată din (proiect, mesaj, nume), deci o reîncărcare scrie peste același
obiect.

| Gol | Reparație | Limite |
|---|---|---|
| G1 | trecere de reconciliere, o dată pe zi, odată cu sincronizarea configurației: `has:attachment newer_than:14d {label:… label:…}` | etichetele în grupe de cel mult 15 pe interogare (lungimea interogării); paginare de 100, cel mult 300 de conversații pe zi în total; dacă se atinge plafonul, a doua zi se continuă de la grupa la care a rămas (indicele grupei ținut în proprietățile scriptului) |
| G2 | la filtru creat / refăcut: o căutare cu criteriile filtrului + `newer_than:30d`, eticheta se adaugă pe conversațiile găsite | cel mult 100 de conversații pe proiect; ce depășește se scrie în jurnal ca `BACKFILL_PLAFON` și rămâne pentru o recuperare cerută de om |
| G3 | fișierele rămase „fără ERP” se țin într-o listă de reîncercare (id-ul fișierului din Drive + datele mesajului); fiecare rulare reîncearcă cel mult 10 | cel mult 5 încercări pe fișier, apoi `ERP_ABANDONAT` în jurnal; lista are cel mult 200 de intrări |

**Cota Gmail, spus corect:** o căutare nu e o singură operație — fiecare conversație returnată costă citirea mesajelor și
a atașamentelor ei. Reconcilierea adaugă pe zi cel mult 300 de conversații citite (azi, fiecare rulare citește deja toate
conversațiile cu atașamente din fereastra ei). Conversațiile deja salvate se opresc la verificarea numelui în Drive, fără
copierea conținutului. Eroarea „too many times” oprește rularea curată, ca acum, iar reconcilierea se reia a doua zi.

**Ferestre care rămân neacoperite:** mailuri etichetate de mână la peste 14 zile de la sosire și mailuri mai vechi de 30
de zile la crearea filtrului. Pentru ele rămâne recuperarea la cerere (ca aceea din 14.10), făcută de om.

**Dubluri:** în Drive — verificarea numelui în folderul lunii (ca acum); în ERP — indexul unic. Reconcilierea nu poate
crea al doilea rând pentru același fișier.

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

| Copie | Cine o scrie |
|---|---|
| `pdf\<nume>.pdf` — primele 3 pagini | componenta |
| imaginile benzilor + `plan.json` | pasul `plan` |
| `read_lighton.json`, `read_mineru.json`, `comparatie.json`, `dezacorduri.jsonl`, `text_conv.txt` | coada OCR |

Curățarea: componenta șterge tot folderul `<id>` imediat ce a preluat rezultatul. O trecere zilnică șterge orice folder
`<id>` mai vechi de 7 zile a cărui cerere e în stare finală (`gata`, `eroare`, `anulata`) sau care nu are cerere deloc
(cădere între `plan` și `adauga`). Un folder cu cerere încă activă nu se atinge; dacă depășește 7 zile, se anulează întâi
cererea (`coada anuleaza`, posibil doar în `asteapta`) și se raportează în jurnal. Jurnalul componentei conține doar
id-uri, stări și numărători, niciodată text din document.

Textul folosit dintr-un scan este doar cel de pe benzile **fără dezacord** între cititori. Dacă un câmp extras (dată,
termen, sumă) cade pe o bandă cu dezacord, câmpul rămâne gol; dacă tipul se sprijină doar pe benzi cu dezacord → `neclar`.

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
| data documentului | document | formă de dată; apare ca atare în text; între 60 de zile în urmă și azi |
| termen | document | formă de dată; apare ca atare în text; între azi − 7 zile și azi + 365 |
| sumă + monedă | document, doar la `notificare_penalitati`, `garantie`, `factura` | apare ca atare în text, pe același rând cu moneda (lei / RON / EUR); cel mult două zecimale |
| ce se cere | **listă închisă** (corecție față de v1, unde era text liber): `transmitere_documente`, `prezenta`, `plata`, `remediere`, `raspuns`, `luare_la_cunostinta` | valoare din listă; fiecare are un text fix în șablon |

**În v1 niciun șir de caractere scris de expeditor nu ajunge în anunț.** Din document trec doar date calendaristice și
sume, validate ca formă și ca interval. O dată sau o sumă nu pot purta o instrucțiune și nu sunt date personale în sensul
deciziei 3; riscul rămas (o sumă reală, dar a altui lucru din document) e acoperit de aprobarea owner-ului.

Reguli de încredere:

- tip diferit între reguli și model, JSON invalid sau valoare în afara listelor → `neclar`, nu se propune;
- `rutina` și `altul` → `exclus`;
- orice semn de HR sau de date personale în subiect, nume de fișier sau text (§9.4) → `neclar` (nu `exclus`: îl vede un
  om), fără text propus.

Arbitrajul plătit nu intră în v1.

### F4 — Textul anunțului

```
📨 <proiect> — a venit <tip> (contract <nr>), de la <emitent>, din <data>.
[Termen: <termen>.] [Se cere: <text fix al valorii>.] [Sumă: <suma> <moneda>.]
Documentul e în ERP la proiect.
```

Toate bucățile sunt fie texte fixe din cod, fie câmpuri validate din tabelul de mai sus. Rândurile opționale lipsesc când
câmpul e gol.

### 4.1 Lista de anunțuri (tabel nou — migrare, doar cu „da”)

`corespondenta_anunturi`: proiectul, mesajul, documentul principal, celelalte fișiere ale mailului, câmpurile extrase,
textul propus, starea, motivul, versiunea regulilor, cine a aprobat / respins și când, cheia trimiterii. Unic pe
(proiect, mesaj).

**Stări și tranziții (orice altă tranziție e refuzată de funcție):**

| Din | În | Cine | Condiție |
|---|---|---|---|
| — | `propus` / `neclar` / `exclus` | componenta | o singură inserare pe (proiect, mesaj); a doua = fără efect |
| `neclar` | `propus` | componenta | doar la reevaluare cu aceeași versiune de reguli sau mai nouă, dacă rândul n-a fost atins de om |
| `propus` | `aprobat` | owner | textul aprobat = textul din rând (se trimite amprenta textului; diferă = refuz) |
| `propus`, `neclar` | `respins` | owner | cu motiv |
| `aprobat` | `in_trimitere` | coordonatoarea, cu sesiunea owner-ului | preluare atomică (`UPDATE … WHERE stare = 'aprobat'`), cu cheia `anunt-coresp-<id>` |
| `in_trimitere` | `trimis` | coordonatoarea | există rândul din `wa_trimiteri` cu aceeași cheie, în starea lui de reușită |
| `in_trimitere` | `incert` | coordonatoarea | rezultat necunoscut; **nu se retrimite** fără verificare în conversație |
| `incert` | `trimis` / `aprobat` | owner | după verificare |

- **Fișiere sosite ulterior** la același mail: se adaugă la lista de fișiere a rândului; starea și textul nu se schimbă.
  Dacă rândul e încă `neclar` / `exclus` și n-a fost atins de om, mailul se reevaluează o dată.
- **Concurență:** componenta rulează într-o singură instanță (mutex local); inserarea se sprijină oricum pe unicitatea din
  baza de date. Trecerile de stare sunt `UPDATE` condiționat pe starea veche; zero rânduri = refuz.
- **Legătura cu trimiterea:** cheia de idempotență e derivată din id-ul anunțului, deci același anunț nu poate avea două
  trimiteri; `trimis` cere dovada din `wa_trimiteri`.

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

**Retenție:** un job `pg_cron` zilnic (în aceeași migrare) golește câmpurile extrase și textul propus la rândurile cu
`creat_la` mai vechi de 90 de zile și le marchează `continut_sters_la`; rămân proiectul, mesajul, tipul, starea.
Verificare: `SELECT count(*) … WHERE creat_la < now() - interval '91 days' AND continut_sters_la IS NULL` = 0.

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
- o dată sau o sumă reală din document, dar care se referă la altceva — o prinde aprobarea;
- copiile de lucru ale scanurilor stau până la 7 zile în `paw-data`, citibile de celelalte unelte de pe server;
- detectarea HR / date personale e pe tipare: ce scapă ajunge cel mult la owner, ca propunere, nu pe grup.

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

1. **Program**: anunțurile aprobate pleacă doar în zile lucrătoare 08:00–18:00? Recomandare: da.
2. **Mailurile trimise de firmă** (intră și ele prin filtru): se propun anunțuri doar pentru ce primim? Recomandare: da;
   §9.1 pornește de la acest răspuns.
3. **F0**: reparăm ingestia acum, sau etichetăm de mână cele două mailuri de test și reparăm după? Recomandare: acum.
4. **Cine etichetează setul de probă** (§7.1)?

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
| 9 | `adresa_cu_termen` | `(pana la( data de)?\|in termen de\|cel tarziu( la)?)` urmat, în cel mult 40 de caractere, de o dată sau de „N zile” |
| 10 | `rutina` | `raport (zilnic\|saptamanal\|lunar)`, `jurnal(e)? de santier`, `situati(e\|i) de lucrari`, `centralizator`, `minuta` |
| 11 | `altul` | nimic din cele de mai sus |

`adresa_cu_termen` se dă doar când niciun tip 1–8 nu are scor. `rutina` câștigă în fața lui `adresa_cu_termen` doar dacă
expresia de rutină e în subiect sau în numele fișierului.

### 9.3 `valideazaCampuri(brut, text, proiect, azi) → { campuri, scoase[] }`

`brut` = ieșirea modelului (obiect oarecare). Fiecare câmp trece prin regula lui din tabelul din §4-F3; ce nu trece se
scoate și se notează în `scoase`. „Apare ca atare”: valoarea, după normalizare (§9.5), se regăsește ca subșir în textul
normalizat, în una din formele acceptate — date: `zz.ll.aaaa`, `zz/ll/aaaa`, `zz-ll-aaaa`, `zz <luna în litere> aaaa`;
sume: cifre cu separator de mii `.` sau spațiu și zecimale cu `,`. `brut` care nu e obiect, sau `tip` în afara listei →
`{ campuri: null }` (apelantul dă `neclar`).

### 9.4 `semneSensibile(subiect, numeFisier, text) → string[]`

Întoarce lista semnelor găsite (goală = curat). HR: `curriculum vitae`, `\bcv\b`, `contract individual de munca`,
`decizie de (incetare\|suspendare\|sanctionare)`, `concediu medical`, `adeverinta de (salariat\|venit)`, `stat de plata`,
`fisa postului`. Date personale: 13 cifre legate care încep cu 1–8 (formă de CNP), `\bCNP\b`, `domiciliat`,
`carte de identitate`, `\bCI seria\b`, formă de IBAN `RO\d{2}[A-Z]{4}`. Orice semn → apelantul dă `neclar`, fără text.

### 9.5 Normalizare și `compuneAnunt(campuri, proiect) → string`

Normalizare: litere mici, fără diacritice (inclusiv formele vechi cu sedilă), spațiile de orice fel (și cele
neîntreruptibile) reduse la unul, liniuțele de orice fel reduse la `-`. `compuneAnunt` e singura funcție care produce
text pentru oameni; folosește exclusiv texte fixe și câmpurile validate; rezultatul are cel mult 400 de caractere.
Proprietate testată: pentru orice intrare, `compuneAnunt` nu conține niciun subșir de peste 12 caractere din textul
documentului, în afara datelor și sumelor validate.

### 9.6 Teste cerute

Câte un caz pozitiv și unul negativ pe fiecare tip; egalitățile de prioritate (sistare + reluare în același text);
`convocare` fără `receptie`; factură doar în numele fișierului; mail cu 12 poze + 1 PDF; mail cu 2 PDF (adresă + anexă);
mail trimis de firmă vs. redirecționat; mail incomplet; ieșire de model cu câmp în plus, cu tip inventat, cu sumă care nu
apare în text, cu dată în afara intervalului, cu „instrucțiune” în loc de valoare; text cu formă de CNP; subiect cu „CV”;
proprietatea din §9.5 pe intrări generate.
