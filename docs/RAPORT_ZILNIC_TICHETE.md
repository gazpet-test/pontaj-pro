# Raport zilnic (/m) — tichetele automate de după salvare

Migrarea `20270323a_raport_zilnic_tichete_rpc` mută pe server ce făcea telefonul după salvarea raportului zilnic: tichetul către mecanic și
problema din „Probleme Parc” pentru utilajele bifate „✕ nefuncțional”, și cererea către Achiziții pentru textul de la „🛒 Aprovizionare
materiale”. Ecranul cheamă `fn_raport_zilnic_tichete(raport_id)` după `fn_raport_zilnic_salveaza` și arată răspunsul; poate rechema funcția
oricând („Reîncearcă tichetele”), fără să dubleze ceva.

## Regulile (aceleași la prima trimitere, la reeditare și la reluare)

| # | Regula |
|---|--------|
| R1 | Doar raportul **zilei de azi** (ora României). O zi trecută se salvează, dar nu deschide / nu schimbă tichete și nici starea utilajelor. |
| R2 | **Idempotență**: (raport, fel, utilaj) deja în evidența `raport_zilnic_tichete` = nimic nou; răspunsul repetă ce s-a făcut atunci (`deja: true`), cu `responsabil` după starea **de acum** a tichetului (lipsa lui se spune și la reluare, după un răspuns pierdut). Unicitatea e în bază (UNIQUE). |
| R3 | Utilajul cu număr de înmatriculare = tichet `defectiune_auto` pe entitatea `auto`; altfel `avarie_utilaj` pe `activ` (ca ecranul Tichete). |
| R4 | Starea din Logistica: **doar** „Functional” devine „Nefunctional”; orice altă stare (In service etc.) e a mecanicului și rămâne. |
| R5 | Tichet nou **doar** dacă utilajul nu are deja un tichet de avarie **deschis** (logistica, `avarie_utilaj` / `defectiune_auto`, entitate `activ` / `auto`, status deschis / in_analiza / programat_service / in_service / atribuit / in_lucru). Un tichet de alt fel (documente lipsă) nu oprește avaria; unul rezolvat / reparat / confirmat / închis / respins = avarie nouă. |
| R6 | Probleme Parc: problemă deschisă **a avariei** pe utilaj (`sursa = 'raport'` sau legată de tichetul avariei de acum) = o singură notă „Semnalat din raportul zilnic” pe zi; altfel problemă nouă, legată **doar** de tichetul creat acum. O problemă de alt fel scrisă de mână („Scaun rupt”) nu primește nota și nu oprește problema avariei (review r7). |
| R7 | Aprovizionare: **o cerere pe raport** — cea din evidență sau, pentru rapoartele de dinaintea migrării, cea legată de raport (`raport_aprovizionare`); textul schimbat la reeditare actualizează descrierea cererii deschise. |
| R8 | Cererea închisă sau ștearsă nu se redeschide și nu se dublează: răspunsul o spune, omul sună la Achiziții. Ștearsă de altcineva chiar între citirea id-ului și lock-ul pe rând = tot „stearsa”, nimic refăcut. |
| R9 | Responsabilul = implicitul departamentului din `tichete_default_responsabili` (logistica / comercial), dacă are `receive_tichete_<dep>` sau e owner — aceeași sursă ca ecranul Tichete. Lipsă = tichet „deschis” fără responsabil, spus în răspuns. |
| R10 | Utilajul fără fișă în Logistica (adăugat manual) nu primește tichet automat; e listat în răspuns, omul îl deschide din „🎫 Raportare problemă”. |
| R11 | **A doua avarie a zilei** (verificarea 6.3 r6): snapshot-ul poartă `declarat_la` = momentul apăsării ✕ pe telefon; telefonul îl trimite **mereu** (review r7): la utilajul pre-completat din raportul anterior = momentul acelui raport (`updated_at`, altfel ziua lui), la raportul resalvat = momentul salvării lui; lipsă = client vechi. Evidența ține tichetul judecat atunci (nou sau existent) și momentul lui. La reeditare / reluare: tichetul de atunci **deschis** = aceeași avarie (`deja`); **închis** sau șters și ✕ apăsat **din nou după reparație** (`declarat_la` mai nou decât cel din evidență și decât **momentul reparației** = `coalesce(data_rezolvare, data_inchidere)`, nu închiderea administrativă de după; reparație fără timp = înainte) = avarie nouă — fluxul obișnuit, rândul evidenței se rescrie (cel vechi rămâne în `rezultat.anterioare`); închis fără ✕ nou = `deja` + `tichet_inchis: true` (nu se redeschide). Starea tichetului se **citește din evidență**, nu se ghicește din Logistica. |
| R11b | **Varianta sigură a reluării**: avaria declarată la `declarat_la`, dar un tichet de avarie al utilajului a fost **reparat** (`coalesce(data_rezolvare, data_inchidere)`) **după** acel moment (mecanicul a reparat între apăsarea ✕ și sosirea apelului: reluare după eșec, telefon lent) = **nu** se deschide altul, starea din Logistica nu se atinge, problema nu se scrie; răspunsul `tichet: 'reparat_intre_timp'` (avertisment pe ecran: „dacă e tot defect, apasă ✕ din nou” — apăsarea nouă e mai nouă decât reparația și deschide tichet). Reluarea aceluiași raport = același răspuns cu `deja`, **fără** `tichet_inchis` (nu „era deja trimis”, review r7). Un tichet reparat **înainte** de declarare și închis din birou **după** ea = avarie nouă (reperul e reparația). Fără `declarat_la` regula nu se aplică (R5 veche). **Rest neacoperit**: o reparație făcută doar din Logistica (starea schimbată de mână, fără tichet) nu e văzută. |
| R12 | **Necesarul șters din raport** după ce cererea plecase: cererea deschisă **rămâne** (nu se închide singură — decizia e a Achizițiilor), dar primește **o singură dată** o notă vizibilă în descriere („⚠️ Necesarul a fost ȘTERS din raportul zilnic <moment> (<cine>). Verificați cu șantierul înainte de comandă; dacă nu mai e nevoie, închideți cererea.”) și răspunsul `stare: 'golita'` (avertisment pe ecran). Textul pus la loc = `actualizata` (descrierea se rescrie, nota dispare). Cererea închisă / ștearsă + necesar gol = `fara`. Responsabilul se spune și la `exista` (tichet de avarie deschis fără nimeni = alarmă pe ecran, nu „la mecanic”). |

Autorul tichetelor = contul logat (`auth.uid()`); dreptul = `fn_raport_santier_drept` (owner sau lucrare alocată). Numărul tichetului îl pune
triggerul existent `trg_tichete_numar` (preflight-ul migrării cere: activ în sesiunea normală, BEFORE INSERT, FOR EACH ROW, fără WHEN).

**Limita garanției „fără dubluri”**: ține între apelurile acestei funcții (două telefoane, reluări, reeditări) și față de cererea veche legată
de raport. Un tichet scris de mână din ecranul Tichete în același moment nu intră în protocolul lock-urilor: R5 îl vede doar dacă e deja comis
când funcția citește.

**Ordinea lock-urilor**: advisory pe raport → rândurile utilajelor din `logistica_active` (ORDER BY id, FOR NO KEY UPDATE) → `tichete` (INSERT;
la aprovizionare rândul cererii FOR NO KEY UPDATE) → `tichete_asignati` → `logistica_probleme` → `logistica_probleme_jurnal` → evidența
(INSERT, cu lock implicit KEY SHARE pe rândul raportului prin FK). Raportul se citește fără lock; salvarea lui nu atinge aceste tabele.

**Revenirea** (`supabase/revenire/…_ROLLBACK.sql`): întâi ecranul fără apel, apoi revenirea; ea ia `LOCK TABLE … ACCESS EXCLUSIVE NOWAIT` pe
evidență **înaintea** verificărilor pe date (un apel în curs = refuz 55P03, nimic schimbat), verifică forma exactă a tabelului (coloane cu NOT
NULL / default / identity, definițiile constrângerilor și ale indexurilor) și a funcției (amprentă, ACL), refuză dacă evidența are rânduri.

## Răspunsul

```json
{ "ok": true, "raport_id": 55, "zi": "azi",
  "avarii": [{ "activ_id": 7, "eticheta": "EX01", "tichet": "nou|exista|reparat_intre_timp", "tichet_id": 901, "numar_tichet": "TKT-2026-0901", "responsabil": true,
               "problema": "noua|nota|nota_exista|null", "problema_id": 300, "stare": "Nefunctional", "stare_schimbata": true, "deja": false,
               "tichet_inchis": false, "declarat_la": "2026-12-27T08:15:00.000+02:00" }],
  "manuale": ["Generator"],
  "aprovizionare": { "stare": "noua|actualizata|neschimbata|golita|inchisa|stearsa|fara|zi_trecuta", "tichet_id": 902, "numar_tichet": "TKT-2026-0902", "responsabil": true } }
```

`responsabil` e `true` / `false` pentru tichetul nou sau existent (R9 / R12), `null` la `reparat_intre_timp`; `tichet_inchis` apare doar cu `deja`
pe un tichet al raportului (tichetul judecat atunci e închis între timp, R11), niciodată la reluarea unui `reparat_intre_timp`; `declarat_la`
repetă momentul din snapshot (sau `null`).

**Ciorna de pe telefon** (`src/raportCiorna.js`, review r7): păstrează DOAR câmpurile pe care omul le-a atins (diferența față de ce e salvat), cu
marcajul `cantitatiNecitite` când cantitățile lucrării nu s-au putut citi; cantitățile nu pleacă niciodată goale peste cele salvate și nu se
trimit `null` cu ciorna ștearsă: dacă nu se pot citi / potrivi, salvarea se oprește cu mesaj și ciorna rămâne (teste (1a) / (1b) / (1c) în
`appMobilRaportTicheteServer.dom.test.jsx`). Cantitățile stau în ciornă **pe celulă** (obiect × activitate, cheia `„<obiect sau ->:<activitate>”`,
celula golită de om = `""`), nu ca listă de blocuri, și la redeschidere se aplică **pe chei** peste ce e pe server atunci: ciorna „A = 160” peste
serverul care are între timp „A = 120, B = 50” dă „A = 160, B = 50”, iar salvarea trimite ambele linii (review r7 r1 Jakarinos, teste (1d) /
(1d-b)). Lucrarea care răspunde fără rând (fără eroare) e tot „cantități necitite”, nu „lucrare fără proiect” (test (1e)); la fel raportul care
ARE linii salvate pe o lucrare fără activități (proiect dezlegat / schimbat): liniile nu pot fi arătate, potrivite sau șterse de pe telefon, deci
ciorna nu se aplică peste ele și salvarea e oprită; o ciornă cu celule (inclusiv golirea `""`) nu pleacă niciodată fără activități care s-o
poarte și nu e socotită „cuprinsă” într-o salvare cu `p_linii` null (test (1f), review r7 r2). Diferența față de server ține cont și de ce s-a trimis și nu e confirmat încă (revenirea la textul
vechi după apăsare rămâne pe telefon) și de ciorna deja existentă (câmpurile ei neschimbate în formular nu sunt aruncate la redeschidere).
Profilul local necitit = intrarea în „Raport zilnic” blocată cu „Reîncearcă” (`mobilPorti.dom.test.jsx`).

Pe ecran textul îl face `src/raportZilnicTichete.js` (`mesajTichete`): ce a plecat e informativ; `reparat_intre_timp`, `golita`, `exista` fără
responsabil, tichet fără responsabil, cerere închisă / ștearsă, utilaj fără fișă sunt avertismente (ecranul rămâne deschis). O eroare a
apelului (rețea, drept) lasă raportul salvat și arată „Reîncearcă tichetele”; dacă omul modifică raportul între timp, reluarea dispare și
rămâne „Actualizează raportul” (salvează modificarea și reia tichetele — niciodată „succes + închidere” peste modificări nesalvate).
Întoarcerea automată în meniu (1,2 s după o confirmare fără avertismente) reverifică formularul la declanșare: o modificare făcută între
timp lasă ecranul deschis; poze alese, dar încă în comprimare (nu sunt încă în formular), amână închiderea până intră în formular. Pozele, vremea, salvarea și apelul de tichete pleacă printr-un client **legat de contul ecranului**
(`creeazaClientPortalErp`, ca portalul): la fiecare cerere tokenul sesiunii se trimite doar dacă e al acestui cont; dacă sesiunea a trecut pe
alt cont cât se aștepta o citire, cererea nu pleacă (garda comună, `FARA_SESIUNE`) și omului i se spune — nimic nu se scrie în numele
celuilalt cont (test de ecran `appMobilRaportTicheteServer.dom.test.jsx`, (4), (4b), (8), (9)).

## Probe
- `scripts/pglite/test_raport_zilnic_tichete_local.mjs` — local (PGlite): reguli R1–R12, drepturi, revenire, mutanți, `entitate_id` bigint și text, „azi” cu fusul sesiunii mutat pe altă zi decât a României (t11).
- `scripts/probe/proba_20270323a_concurenta.sh` — pe clonă, două sesiuni reale, cu barieră pe lock-ul exact (`pg_locks` + `pg_blocking_pids`): același raport din două telefoane (I1); același utilaj din două rapoarte (I2); cererea ștearsă între citire și lock (I3); revenirea cât funcția scrie (I4: se așteaptă `RowExclusiveLock`-ul funcției acordat, refuz pe NOWAIT cât sesiunea e încă în tranzacție); a doua avarie a zilei după reparație și resalvarea aceleiași avarii (I5), reparat între timp și reluarea lui (I5b), declarat după reparație dar înaintea închiderii din birou = tichet nou (I5c), necesarul șters (I6). Fixture pe id-uri 9009xx, verificate libere înainte; curățenia șterge doar ce a creat rularea și se verifică (rânduri rămase = scriptul pică, nu declară succes).
- Revenire: `supabase/revenire/20270323a_raport_zilnic_tichete_rpc_ROLLBACK.sql` (refuză dacă evidența are rânduri).
