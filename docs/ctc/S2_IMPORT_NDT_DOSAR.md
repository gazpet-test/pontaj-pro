# CTC S2 — Importul în masă al buletinelor NDT existente „din dosar” (varianta A)

Decizia lui Răzvan, 29.11.2026: **fără migrare**. Buletinele vechi, deja în dosarele de pe server, se citesc local, un program fără AI
scoate rândurile, iar AI-ul plătit se folosește doar unde citirea locală nu e sigură. MP-ul confirmă fiecare buletin, ca azi.
Spec-ul mare: `docs/ctc/SPEC_CARTE_TEHNICA_TRONSOANE.md` §4 (S2); fluxul NDT: `docs/izometrie/BULETINE_NDT_SPEC.md`.

## 1. Fluxul

1. **Citirea locală** (serverul firmei, fără cost): coada `ocr_local`, doi cititori din familii diferite (LightOn + MinerU), câte un
   director de citire pe PDF (`plan.json` + `page*/p*_b*/{lighton,mineru}/{raw.txt,result.json}`).
2. **Extractorul** (`scripts/ctc/ndt_import`, Python, fără AI): din directoarele de citire ale unui tronson scrie
   `ndt_import_<tronson>.json` și, cu `--pdf-sursa`, PDF-urile de încărcat (vezi §3).
3. **Ecranul** Izometrie → Buletine NDT → **📁 Import în masă din dosar** (doar MP / owner): MP-ul alege JSON-ul și PDF-urile.
   Previzualizarea arată numărătorile (sigure / de citit cu AI / de încărcat / deja în ERP / blocate) **înainte de orice scriere**.
4. **„Încarcă N ciorne”**: fiecare buletin intră ca ciornă prin fluxul existent (urcare în `izo-ndt` + `fn_sud_buletin_incarca`),
   cu citirea locală păstrată la buletin (`p_citiri`, coloana `sud_buletine.citiri`, existentă). Nu se confirmă nimic, nu pornește nicio citire AI.
5. **Confirmarea**, buletin cu buletin, în ecranul existent:
   - `local_sigur`: rândurile sunt precompletate, marcate „L” și cu bannerul „Citire locală din dosar”; verificările automate (§23) rulează ca azi;
     MP-ul le verifică pe PDF și apasă „Confirmă” (`fn_sud_buletin_confirma`).
   - `ai_necesar`: tabelul rămâne gol, bannerul spune de ce; MP-ul apasă butonul existent **🤖 Citește cu AI** (cu `cerere`, idempotent,
     plafonul `izo_ndt_citire`). Dacă AI-ul nu e disponibil, poate precompleta „totuși” din citirea locală: motivele rămân avertismente până la confirmare.

## 2. Când e o pagină „sigură”

O pagină de anexă e `local_sigur` doar dacă, la ambii cititori:
- antetul anexei e același (nr. raport, data, pagina x/y);
- tipul tabelului e clar (PAUT cu indicații / MT cu nr. crt.);
- fiecare rând se interpretează (cod normalizabil pe tronson, rezultat, data inspecției, 5 indicații la PAUT);
- rândurile sunt aceleași pe câmpurile care contează: sudura (cod + `R`), rezultatul, data inspecției, nr. crt., indicațiile;
- cel puțin un cititor s-a încheiat normal (unul oprit de gardă, cu aceleași rânduri, rămâne „sigur”, cu nota `cititor_oprit`).

La nivel de buletin se mai cer: pagina de raport (metoda din titlu = tipul tabelului), toate paginile anexei (1..y), nr. crt. fără goluri (MT),
rândul de final al tabelului („****”). Altfel: `ai_necesar`, cu motivul (listat în JSON, în raport și pe ecran).
Observațiile citite diferit nu trimit pagina la AI: rândul se marchează de verificat.

## 3. Două lucruri care nu se puteau face direct (fără migrare)

- **Un PDF din dosar conține două buletine** (PAUT + MT). În ERP amprenta fișierului e unică pe proiect, deci același PDF nu poate fi
  arhivat la ambele. Extractorul **împarte PDF-ul pe buletine** (paginile copiate întocmai cu PyMuPDF, fără re-scanare; ieșire deterministă)
  și scrie în JSON amprenta fiecărei părți + amprenta PDF-ului original. MP-ul încarcă părțile. Alternativa (același fișier la două
  buletine) ar cere o migrare → decizia chat-ului / a lui Răzvan.
- **Indicații multiple în aceeași celulă** („231/740”: două defecte pe aceeași sudură). Câmpurile din ERP țin un singur număr:
  extractorul mută valorile, întocmai, în observații („Indicații multiple: start 231/740; …”), marchează rândul de verificat și
  păstrează celulele originale în JSON (`indicatii_document`). Stocarea lor separată ar cere o migrare.

## 3b. Identitatea unui buletin: laborator + metodă + număr + data (cu anul)

Laboratorul reia numerotarea rapoartelor în fiecare an: în dosarele Lot 1 aceleași numere apar pe tronsoane diferite, în fișiere diferite
(228/229, 264/265, 266/267, 362/363, 411/412, 413/414, 415/416; PAUT 362 din T9 e din 01.10.2026, cel din T2 din 2025). Numărul singur NU
e identitate. Unde se decide identitatea și cum se tratează anul (verificat 30.11.2026, PR „CTC S2 — corecturi”):

| Unde | Cheia | Două rapoarte „362” din ani diferiți |
|---|---|---|
| Server, `sud_buletine_cheie_uq` (20270114a) | `(tronson_id, metoda, numar_cheie, data_buletin)`, doar neanulate și neforțate | **nu se ciocnesc**: data (cu anul) e în cheie; și tronsoanele diferă |
| Server, `fn_sud_buletin_incarca` | aceeași cheie + amprenta PDF-ului unică pe proiect | nu se ciocnesc (23505 doar la aceeași metodă + număr + **dată** pe același tronson) |
| Server, `fn_sud_buletin_confirma` | rândurile pe `buletin_id` | n/a |
| Ecran, `planImport` (`cheieBuletin`) | `metodă|număr|data` — dublurile din JSON și de pe tronson | nu se ciocnesc |
| Extractor, gruparea paginilor de anexă în buletine | **până la 1.1.0: doar numărul** → două anexe „362” consecutive în același PDF se lipeau într-un buletin cu `data_raport_nesigura`; **de la 1.1.0: număr + data din antetul anexei** | două buletine distincte |

Laboratorul nu e în cheia serverului (`firma_citita` e informativ). Extractorul citește numele firmei de pe pagina de raport (forma
„S.C. … S.R.L.”, fără firma noastră), îl acceptă doar dacă e confirmat, cuvânt întreg, în textul **ambilor** cititori (`laborator` în JSON,
altfel `laborator_necitit` / `laborator_nesigur` în `info`), iar ecranul îl trimite în `p_firma`. Două laboratoare cu același număr, aceeași
metodă și aceeași dată pe același tronson ar rămâne o singură cheie pe server (risc rezidual, teoretic; cere migrare dacă apare vreodată).
Semnale informative noi pe pagina de raport: `an_neconfirmat_pe_pagina_de_raport` (pe lângă `numar_neconfirmat_…`).

## 3c. Sufixul de remediere numerotată (`R2`, `R3`…) — migrarea 20270120a

Exemplu real (T9, PAUT 362/2026): `GAZPET TR9 S438` respinsă → `S438R` respinsă → `S438R2` admisă. Regula (spec v1.3, D1): `R`, `R2`, `R3`…
sunt remedieri succesive ale ACELEIAȘI suduri (cheia fără sufix), cu numărul remedierii păstrat; nu sudură nouă, nu indicativ necitit.
Normalizatorul 20270114a lua `R2` drept sufix de cod (`T9S438R2` = altă sudură, `refacuta = false`). Migrarea **20270120a** (PR-BD, NEAPLICATĂ
până la „da”-ul proprietarului) pune regula peste tot:
- `fn_sud_cod_normalizeaza`: `R` → `remediere = 1`, `R2`…`R9` → `remediere = n`, `refacuta = true`, cheia fără sufixul de remediere; `R0` / `R1`
  nu sunt în convenția laboratorului (prima remediere e `R`) → `nepotrivit`, motiv `remediere_ambigua` (nu se ghicește); ieșirea primește `remediere`;
- `sud_buletin_randuri.remediere` (smallint 0–9, `refacuta = (remediere > 0)` prin CHECK); rândurile vechi cu sufix `R<cifră>` (identități fantomă)
  sunt re-normalizate de migrare; `fn_sud_buletin_confirma` scrie coloana;
- replicile: `cod_sudura.py` (extractor) și `normalizeazaRandBuletin` (ecran) au aceeași regulă, dovedită pe `cazuri_cod_sql.json` (ieșirea reală a
  funcției SQL, `scripts/pglite/test_ndt_import_cod_local.mjs`). Identitatea unui rând de anexă = cheia sudurii + `remediere` (extractor, ecran, server);
  JSON-ul poartă `remediere` pe rând, iar ecranul îl recalculează și refuză buletinul la orice diferență (`verificaCodRand`).
- Ordinea rezultatelor pe sudură (§22 în `starePeSudura`): data inspecției, apoi remedierea mai mare (R2 înaintea R, R înaintea originalului).
Până la aplicarea migrării, PR-ul de cod (#1237) **blochează** la import buletinele cu `R<cifră>` (extractorul 1.1.0 le marchează
`cod_remediere_numerotata`); PR-BD-ul scoate blocarea și se face merge DUPĂ aplicare (ecranul citește coloana nouă).
Importul S1 (`src/lib/izoImportSuduriDosar.js`, PR #1229, alt lanț) are același lucru de aliniat: `normalizeazaSudura(legacy)` ar crea sudura
„T9S438R2” ca indicativ distinct.

## 3d. Seriile SA / SW / SR și sufixele BIS / NOU — normalizatorul v3, migrarea 20270124a

Decizia proprietarului (01.12.2026, Lot 1) și forma cheii (varianta D): detaliile, gramatica, ce e admis / refuzat și consumatorii verificați sunt în
`docs/izometrie/COD_SUDURA_V3.md`. Pe scurt: `T10SA1` → cheia `T10S1#SA` (≠ `T10S1`), `T7SSR20` → `T7S20#SR`, `T3S191BIS` → `T3S191BIS` cu
`inlocuieste = T3S191`; `TD…` = `nepotrivit` / `prefix_td_neclar`. Extractorul, ecranul și serverul au aceeași regulă (paritate pe
`cazuri_cod_sql.json` + 30000 de coduri generate). Afișarea pentru om: `afisareCodSudura` („T10 SA1”).
Extractorul v1.3.0: numărătorul independent și ancora din textul liber recunosc și seriile (`T1SA77`, `T10 SA 6`, `T7SSR20`), „TD…” și o serie
necunoscută — un cod în plus (comentariu, atribut, text liber) duce pagina la `ai_necesar`. Forma „RR” (`T10SA1RR`) = `remediere_ambigua`.

## 3e. Traversarea de drum „TD” — normalizatorul v3.1, migrarea 20270125a

Răspunsul CTC (01.12.2026): `TD` = traversare de drum; `TR10 TD14 SW1…SW10` sunt alte suduri decât `TR10 SW1…SW10` de pe traseu. Traversarea intră în
sufix după serie: `TR10 TD14 SW1` → cheia `T10S1#SW@TD14`, localizare `TD14`; afișare „T10 TD14 SW1”. TD fără număr / cu număr ciudat = refuz cu motiv
(`td_fara_numar` / `td_numar` / `td_format`). Detaliile: `docs/izometrie/COD_SUDURA_V31.md`. Extractorul v1.4.0: „TR10 TD14 SW1” e UN cod pentru
numărător, ancoră și celula de cod (și fără prefixul „GAZPET”).

## 3f. Sudura suplimentară „/k” — normalizatorul v3.2, migrarea 20270132a

Decizia proprietarului (03.12.2026, varianta B): `T10SW65/2`, `T10SW61/3`, `SW 65/2` sunt suduri suplimentare normale (nu remedieri), numite așa pe
buletine și pe acte. „/k” intră în sufix după serie și traversare: `T10SW65/2` → cheia `T10S65#SW/2` (≠ `T10S65#SW`, ≠ `T10S65#SWB`), cu traversare
`T10S65#SW@TD14/2`; afișare „T10 SW65/2”. k = 1…99 fără zero în față; refuzuri cu motiv (`suplimentara_numar` / `_fara_numar` / `_litera` /
`_ambigua` / `_format`). Detaliile: `docs/izometrie/COD_SUDURA_V32.md`. Extractorul (neschimbat, v1.4.0): „GAZPET TR10 SW 65/2” e UN cod pentru
numărător și ancoră (probat în `test_extrage.py`); o celulă care începe direct cu „SW 65/2” (fără tronson) rămâne `cod_lipsa`, ca formele scurte v3.

## 4. Rularea extractorului

```
python scripts/ctc/ndt_import --tronson T1 --citiri <dir_citire_1> <dir_citire_2> ... \
       --pdf-sursa <folderul cu PDF-urile originale> --iesire <folder de ieșire> --raport <raport.md>
```

- `--pdf-sursa` se citește doar (amprenta trebuie să fie cea citită de coadă, altfel PDF-ul nu se împarte).
- `--iesire` primește JSON-ul și PDF-urile de încărcat; nu se scrie nimic în altă parte.
- Teste: `python -m unittest discover -s scripts/ctc/ndt_import -p "test_*.py" -v` (PyMuPDF pentru testele de împărțire).
- Paritatea codului de sudură cu serverul: `node scripts/pglite/test_ndt_import_cod_local.mjs` (funcția SQL reală în PGlite pe
  `scripts/ctc/ndt_import/cazuri_cod_sql.json`; aceleași cazuri le verifică Python-ul și ecranul).

### 4b. Un tronson nou (T2–T11): pașii, exact ca la T1

Rulează DOAR pe serverul firmei (clona serviciului OCR `gazpet-erp-ocrlab\scripts`, interpretorul `env_mineru`); PDF-urile de pe NAS se
citesc, nu se modifică. Ziua GPU-ul e al serviciului IZOMETRIE: planul e pe CPU, citirea propriu-zisă o face coada noaptea.

1. **Planul** (CPU), câte un director de citire pe PDF, cu orientarea confirmată de om (la T1 toate paginile au ieșit 0°; se verifică pe
   foaia de contact / `candidates` din `plan.json`): `ocr_local plan "<PDF>" --output <paw-data>\lot1\ctc\ndt_Tn\d<i> --orientari ori_<i>.json`
   (`ori_<i>.json` = `{"1": 0, "2": 0, …}` pe toate paginile). Scripturile de referință de la T1: `claude-tasks\ndt_t1_plan.sh` (sonda de
   orientare + `harta.txt` cu `<i>|<nume PDF>`) și `ndt_t1_coada.sh` (planul cu orientări + punerea în coadă).
2. **Coada**: `ocr_local coada adauga <d1> <d2> … --cine ndt_Tn` → id-ul cozii; rularea de noapte (LightOn + MinerU) o organizează chat-ul;
   starea se urmărește cu `ocr_local coada` (vezi `claude-tasks\astept_coada.sh`). Nu se trimit mai multe loturi în paralel (erori 500).
3. **Extractorul**, pe toate directoarele tronsonului, cu PDF-urile sursă (ca să împartă PDF-urile cu două buletine):
   `python scripts/ctc/ndt_import --tronson Tn --citiri <paw-data>\lot1\ctc\ndt_Tn\d1 … --pdf-sursa "<NAS>\TRONSON n\4. Sudură și NDT"
   --iesire C:\Users\Public\paw-data\lot1\ctc\ndt_import_Tn --raport C:\Users\Public\paw-data\lot1\ctc\ndt_import_Tn\raport.md`
   (`--pdf-sursa` doar citire; amprenta trebuie să fie cea din `plan.json`, altfel PDF-ul nu se împarte).
4. **Controlul** înainte de ecran: `raport.md` (buletine, stări, motivele AI, verificarea PA-UT ↔ PM pe tronson, `info` cu
   `laborator_*` / `an_neconfirmat_*`), apoi JSON-ul + PDF-urile din `--iesire` ajung la MP (ecranul nu citește de pe server).

De semnalat pe T2–T11 (constatările din 30.11.2026, `paw-data\lot1\ctc\I_carte_tehnica_ok_nas_30.11.md`):
- **Dubluri de fișier** (T6 „PAUT 268 si MT 269” + „(1)”, T11 „PAUT 148 si MT 149” + „(1)”): dacă amprentele sunt identice, al doilea
  director de citire e inutil (în ERP amprenta e unică pe proiect; ecranul îl arată „deja încărcat”); dacă diferă (scan refăcut), ambele
  dau aceleași metodă + număr + dată → al doilea e blocat de cheia tronsonului (`buletin_deja_incarcat`), iar omul alege varianta bună
  (încărcarea forțată, cu motiv, rămâne manuală). Recomandare: compari `sha256` înainte de plan și pui în coadă un singur exemplar.
- **T4 cu rapoarte în alt format** (FO-ERD.56 MT / FO-ERD.59 VT, alt laborator): extractorul recunoaște doar anexele „Annex no. … to
  Report no. N / zz.ll.aaaa” și tabelele PAUT (5 indicații) / MT (nr. crt.). Un PDF fără astfel de anexe iese cu `probleme: nicio_anexa`
  și fără buletine (nu se încarcă nimic greșit); metoda VT nu are tabel cunoscut. Acelea se încarcă manual, pe fluxul existent, sau
  extractorul primește un cititor nou pentru formatul FO-ERD după ce vedem paginile (de pus în coadă oricum, ca să avem textele).
- **Remedieri numerotate** (T9 S438R2): până la migrarea 20270120a buletinul iese `ai_necesar` cu `cod_remediere_numerotata` și e blocat în ecran;
  după migrare (extractorul 1.2.0) e un rând normal al aceleiași suduri, cu `remediere = 2` (§3c).
- **Același număr pe tronsoane diferite / ani diferiți** (§3b): nu se ciocnesc; se verifică doar că `data` din JSON are anul potrivit
  (`an_neconfirmat_pe_pagina_de_raport` în `info` = de uitat pe PDF).

## 5. Formatul JSON (`gazpet-ndt-import-dosar`, versiunea 1)

`{ format, versiune, extractor, generat_la, tronson: {cod, nr}, fisiere: [ { nume, sha256, pagini, probleme[], verificare_paut_pm,
buletine: [ { metoda (PA-UT / PM), metoda_document (PAUT / MT), numar, data, laborator (de la extractorul 1.1.0; null = necitit / nesigur),
pagini[], pagini_anexa[], stare, motive[], info[], nr_randuri_tiparit, randuri[], incerte[], pagini_stare[],
pdf: {nume, sha256, octeti, pagini, impartit} } ] } ], verificare_tronson, rezumat }`. Identitatea buletinului: §3b.

Rândul: `cod_raw` (textul din document, cu spațiile strânse), `cod` (forma serverului, ex. `T1S148`, din replica lui `fn_sud_cod_normalizeaza`),
`refacuta`, `remediere` (0 / 1 pentru `R` / n pentru `Rn`, de la extractorul 1.2.0; lipsă = din `refacuta`), `rezultat` (acceptat / respins),
`data_inspectie` (AAAA-LL-ZZ), `start_mm` … `adancime_mm`, `observatii`, `nr_crt`, `pagina`, `de_verificat[]`.
Ecranul validează strict forma și recalculează codul cu normalizarea lui; o diferență blochează buletinul.

JSON-ul nu conține texte din paginile de raport (nume, semnături, certificate): doar numere de buletin, metode, coduri de sudură, rezultate, date.

## 6. Limite

- Ecranul nu citește nimic de pe server-ul de fișiere: MP-ul primește JSON-ul și PDF-urile din folderul de ieșire al extractorului.
- O ciornă încărcată anterior manual (fără citire locală) primește precompletarea doar cât timp JSON-ul e ales în panoul de import.
- Verificarea PA-UT ↔ PM a extractorului e informativă (raport); pe ecran rulează verificările existente (§23) la fiecare confirmare.
