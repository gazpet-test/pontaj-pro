# Coada de citire OCR local (24.11.2026)

Decizia Răzvan (varianta A): sesiunile (Cowork, chat, juridic) **nu pornesc modele**. Ele **cer** citirea; un singur proces
pe serverul AI (`coada lucreaza`, pornit de Task Scheduler) rulează cererile pe rând: LightOn pe tot lotul, apoi MinerU,
apoi compararea. Regula OCR rămâne: doi cititori, dezacordurile pe cantități merg la om, nicio cifră din scanuri în ERP
fără confirmare umană. Codul: `scripts/ocr_local/coada.py`; teste: `scripts/ocr_local/tests/coada/`.

## Pentru sesiuni (o pagină)

Toate comenzile rulează pe server, din `<clona>\scripts`, cu `<py>` = interpretorul env_mineru. Ieșirea e JSON; codul 2 = refuz
(motivul în `eroare`), nimic scris.

| Ce | Comanda |
|---|---|
| 1. Planul (CPU, ca până acum) | `<py> -B -m ocr_local plan <sursa.pdf> --output C:/Users/Public/paw-data/<lucrare>/ocr_plan/<nume> [--pagini ...] [--orientari orientari.json]` |
| 2. Cererea | `<py> -B -m ocr_local coada adauga <plan_dir> [<plan_dir> ...] --cine chat` (`--cine`: litere, cifre, `_ . -`, max 40) |
| 3. Starea | `<py> -B -m ocr_local coada stare [--cine chat]` |
| 4. Anularea | `<py> -B -m ocr_local coada anuleaza c000012` (doar cererile `asteapta`) |

- **Ce se acceptă:** un director cu `plan.json` complet (`plan_complete`, imaginile neschimbate), **sub `C:\Users\Public\paw-data\`**
  sau **strict sub `C:\Users\Gazpet-Ai\proiecte_citire\<COD>\ocr\`** (citirea proiectelor, gazpet-proiecte §16.3: textele cu
  date personale nu trec prin paw-data; `<COD>` = majuscule, cifre, `_`, fără `_` la început; nu `text\`, `propuneri\`,
  `_coordonare\`, `_confirmari\`, nici folderul `ocr` însuși — decizia Răzvan 08.12.2026, varianta C). A doua rădăcină e
  doar pentru planuri: **rădăcina cozii (`--root`) rămâne sub paw-data**. COD-ul se verifică pe numele efectiv al
  folderului de pe disc. Pentru aceste planuri, PDF-ul sursă al textului convocator se citește DOAR din copia
  `<COD>\ocr\…\pdf\<nume>.pdf` (fără reparse / legături fizice, cu drepturile T-A de mai jos): sursa din `plan.json`
  nu se deschide, nici pe NAS (litera `Z:` nu dovedește NAS-ul: poate fi `subst` sau altă mapare — Jakarinos #1321 r2),
  deci originalul se copiază întâi acolo. Sha-ul și textul se fac din aceiași bytes (o singură citire). Arborele planului
  (reparse, legături fizice) se verifică înainte de orice citire de conținut (`load_plan`, sha). Cale absolută, fără UNC (`\\server`, `//server`, `\\?\`), fără ADS (`fișier:flux`), fără symlink / junction pe drum. Același plan
  într-o cerere încă activă = refuz cu numărul cererii. Cel mult 200 de planuri pe cerere. **Și înăuntrul planului** (acolo se
  scriu rezultatele): niciun symlink / junction, nicio legătură fizică (hard link), folderele benzilor = foldere, fișierele
  rezultatelor = fișiere; verificat la adăugare și din nou înaintea fiecărei citiri (încălcat = `eroare` pe acea cerere).
- **Drepturile pe `proiecte_citire` (varianta T-A, Răzvan 08.12.2026, Jakarinos #1321 r1 P1):** pentru planurile de acolo,
  la adăugare și înaintea fiecărei faze (citire, comparare), coada citește proprietarul și DACL-ul (GetNamedSecurityInfo):
  pe lanțul `proiecte_citire\<COD>\ocr\…\plan` și pe tot arborele planului, doar SYSTEM, Administrators și identitatea
  procesului cozii (plus OWNER RIGHTS, cu proprietarul verificat) pot avea drept de scriere / ștergere / schimbare de
  drepturi sau de proprietar, inclusiv în ACE-urile doar de moștenire (fișierele pe care le va scrie cititorul). Pe TOȚI
  strămoșii rădăcinii, până la rădăcina discului (ancora: `C:\`, proprietar TrustedInstaller), se verifică ce ar permite
  ștergerea / redenumirea strămoșului sau a copilului lui de pe lanț (DELETE, FILE_DELETE_CHILD) ori schimbarea drepturilor
  / proprietarului (Jakarinos #1321 r2); acolo e permis și TrustedInstaller. Aceeași verificare (strămoși + lanț) și pe
  PDF-ul local al textului convocator. DACL nul, tip de ACE necunoscut, proprietar străin
  sau un alt principal cu astfel de drepturi = refuz. Planurile din paw-data nu trec prin această verificare (neschimbat).
  **Limita, spusă deschis:** verificarea nu închide fereastra dintre validare și folosire (cititorul `read.py` redeschide
  căile după nume). Ea arată doar că nimeni mai slab decât procesul cozii nu poate profita de fereastră: cine poate înlocui
  un folder are deja toate drepturile procesului. O cursă a **aceleiași** identități (alt proces `Gazpet-Ai`) nu e oprită.
- **Stări:** `asteapta` → `citeste_lighton` → `citeste_mineru` → `compara` → `gata` / `eroare` (cu `motiv`) / `anulata`.
  `stare` arată și `dezacorduri` (total pe cerere), `pagini_nerezolvate` (pagini cu orientarea neconfirmată: NU se citesc —
  confirmi orientarea pe foaia de contact și refaci planul) și `proces` (faza procesului unic și ora ultimei scrieri).
- **Rezultatele** stau în fiecare plan: `read_lighton.json`, `read_mineru.json`, `comparatie.json`, `dezacorduri.jsonl` și, dacă
  PDF-ul sursă se găsește neschimbat (`<parinte>\pdf\<nume>.pdf` sau, doar pentru planurile din paw-data, sursa din plan pe
  paw-data / Z: / G: / NAS, cu același sha256), `text_conv.txt`. PDF-ul se citește o singură dată, cel mult
  `MAX_PDF_TEXT_OCTETI` (200 MB; mărimea verificată înainte, citirea plafonată la limită + 1 octet): peste limită textul se
  sare cu motivul „PDF prea mare” — PDF-ul se taie pe bucăți (`_OCR_..._parteN.pdf`), fiecare cu planul ei (Jakarinos #1321 r3).
  Sub limită, comportamentul pentru paw-data e cel dinainte (forma veche citea oricum tot fișierul pentru sha, fără plafon). Dezacordurile se arbitrează de om (sau, cu „da”-ul lui Răzvan, prin pașii plătiți existenți).
- **`eroare` pe o cerere nu oprește coada.** Motive tipice: plan schimbat după adăugare, imagine schimbată, citire oprită
  (`stopped_no_retry`: termen / transport), bandă întreruptă la o cădere (`interrupted_needs_review`: rămâne la om, ca până
  acum — după verificare se șterge `request_started.json` al benzii și se adaugă din nou cererea), cerere invalidă (fișier
  JSON stricat / cu structură greșită / care nu e un fișier obișnuit: originalul se mută în `cereri\invalide\`, motivul în `stare`).
- **Ce NU faci:** nu pornești `vllm serve`, nu rulezi `citeste` de mână, nu atingi `gpu.lock` / `gpu.cerere`, nu scrii în
  `ocr_coada\`. Durata: o pagină durează zeci de secunde pe cititor; ziua, o lucrare Izometrie (E3) poate opri coada câteva
  minute (cedează după banda curentă și reia singură).

## Cum lucrează procesul unic

- **O singură instanță pe server, oricare ar fi `--root`:** mutex de OS (eliberat și la cădere) pe
  `paw-data\ocr_coada.instanta.lock`, lângă `gpu.lock`; tot acolo obligația memoriei (`ocr_coada.modele.json`), ca orice
  instanță nouă să vadă ce a lăsat cea căzută. `stare` arată și `instanta` (rădăcina și pid-ul ultimei porniri).
  `<root>\coada.lock` = tranzițiile scurte (adăugare, anulare, preluare în lot; o cerere anulată nu intră în lot).
- Înainte de pornire se verifică rădăcina cozii și fișierele de lângă `gpu.lock` (inclusiv temporarele `.tmp` / `.pending`):
  fără symlink / junction / legături fizice; altfel procesul refuză să pornească (cod 2, motivul în ieșire).
- Lotul = cererile active, în ordinea numerelor. Pentru fiecare cititor: așteaptă să nu existe cerere E3 și lacătul să fie liber
  → ia `gpu.lock` (deținător `ocr_coada`) → nu pornește dacă memoria plăcii e ținută fără lacăt (Ollama / Docling) → scrie
  obligația în `ocr_coada.modele.json` → pornește modelul → citește planurile → oprește modelul și eliberează lacătul **doar după memoria
  confirmată** (`Coordinator.descarca`, ca E3). Compararea și textul (CPU) se fac fără lacăt.
- **E3 are prioritate:** `gpu.cerere` activă = citirea se oprește după banda curentă (`cedat_e3` în `read_<cititor>.json`),
  modelul se oprește cu dovadă, coada așteaptă până E3 termină și descarcă (lacătul liber), apoi reia; benzile gata se sar.
  Cu E3 oprit, placa e a cozii. În modul E3 „zi” (modele 06–22) coada citește doar noaptea.
- **Erori de infrastructură** (WSL, vLLM care nu răspunde la `/health` în 300 s, memorie neconfirmată): pauză 60 → 120 → … →
  3600 s, o linie de jurnal pe treaptă; pauza se resetează doar după un plan citit complet. O excepție neprevăzută pe același
  plan de 3 ori = eroare pe cerere, coada merge mai departe.
- **Cădere:** la pornire, dacă lacătul e liber sau e al unei instanțe moarte a cozii, modelele rămase se opresc și lacătul se
  eliberează după memoria confirmată (obligația din `ocr_coada.modele.json` supraviețuiește căderii; lacătul preluat de la o
  instanță moartă a cozii sau ilizibil = memoria se verifică oricum, chiar dacă fișierul obligației lipsește). Lacătul E3 / al
  laboratorului nu se atinge. Cererile rămase în lucru se reiau din starea lor.
- Fișiere în `C:\Users\Public\paw-data\ocr_coada\`: `cereri\c000NNN.json`, `cereri\invalide\` (originalele cererilor izolate),
  `jurnal.jsonl` (o linie pe eveniment: `pornire`, `lacat_preluat_la_pornire`, `lot`, `incarcat`, `descarcat`, `cedat_e3`,
  `pauza`, `memorie_tinuta`, `plan_eroare`, `cerere_invalida`, `gata`, `eroare`, `oprit`, `cadere`), `stare.json`, `coada.lock`,
  `opreste` (doar cât se cere oprirea). Lângă `gpu.lock` (în `paw-data\`): `ocr_coada.instanta.lock`, `ocr_coada.instanta.json`,
  `ocr_coada.modele.json`.

## Instalare (o face chat-ul, cu „da”-ul lui Răzvan, după merge)

Notații ca în `docs/izometrie/RUNBOOK_GPU_LA_CERERE.md`: `<clona>`, `<py>`, `<config>` = `config.json` al serviciului E3.

0. **Înainte:** PR-ul e pe `main`; notezi `git -C <clona> rev-parse HEAD`. Inventarul plăcii (`nvidia-smi --query-compute-apps=...`)
   ca la E3 § 0: un proces care nu respectă `gpu.lock` / `gpu.cerere` și ține memoria face ca coada să aștepte (`memorie_tinuta`).
1. **Cod:** `git -C <clona> fetch origin` + `git -C <clona> merge --ff-only origin/main`. Teste offline, din rădăcina clonei, cu
   `PYTHONPATH=<clona>\scripts`: `<py> -B -m pytest scripts/ocr_local/tests -q -p no:cacheprovider` → toate verzi (1 omis e normal).
   Dacă serviciul E3 rulează: îl repornești după E3 § 1–3 (codul E3 primește doar parametrul `detinator` al lacătului, implicit
   neschimbat).
2. **Task-ul:** copiezi `docs/ocrlab/coada_citire_task.xml`, înlocuiești `__UTILIZATOR__`, `__PY__`, `__CLONA__`, `__CONFIG__`
   (utilizatorul și opțiunea de logare = cele ale task-ului E3), apoi
   `schtasks /Create /TN "Gazpet\OCR coada citire" /XML <fișier.xml> /RU <utilizator> /RP *` (sau Task Scheduler → Import Task).
3. **Pornire:** `schtasks /Run /TN "Gazpet\OCR coada citire"`. În ≤ 30 s `stare.json` = `liber`; în jurnal `pornire` +
   `curatat_la_pornire` (sau `pornire_lacat_altcuiva` dacă E3 ține placa). `gpu.lock` lipsă (sau al E3), `nvidia-smi` la bază.
4. **Proba (date de test, fără documente reale):** un PDF de 2–3 pagini făcut pentru probă → `plan` în
   `paw-data\ocr_coada_proba\` → `coada adauga ... --cine proba` → `stare` până la `gata`. În jurnal: `incarcat` lighton,
   `descarcat`, `incarcat` mineru, `descarcat`, `gata`; după final `nvidia-smi` la bază și `gpu.lock` lipsă.
5. **Prioritatea (obligatorie):** cu o probă de ~10 pagini în citire, o cerere E3 pe proiectul de test → `cedat_e3` în jurnal în
   cel mult durata unei benzi, E3 ia lacătul; după descărcarea E3 coada reia (`read_<cititor>.json`: `skipped_existing` > 0) și
   termină `gata`. Fără `cedat_e3` → revenire A.
6. **Căderea:** cu un model încărcat, oprești forțat procesul din Task Manager → după 5 min (sau Run) jurnalul arată
   `curatat_la_pornire` DOAR după ce `nvidia-smi` e la bază; banda în lucru la cădere dă `interrupted_needs_review` pe acea cerere
   (corect, rămâne la om).

## Revenire

- **A (fără cod, recomandat întâi):** `<py> -B -m ocr_local coada opreste` (oprire după banda curentă, model oprit cu dovadă,
  lacăt eliberat; în jurnal `oprit` cu `lacat_pastrat: false`), apoi `schtasks /Change /TN "Gazpet\OCR coada citire" /DISABLE`.
  E3 nu e afectat. Cererile rămân ca fișiere în `ocr_coada\cereri\` (anunți sesiunile); citirea de mână (`citeste`) merge ca înainte.
- **B (fără task):** A, apoi `schtasks /Delete /TN "Gazpet\OCR coada citire" /F`; opțional `git -C <clona> checkout <commit notat>`
  (schimbările din `e3_gpu.py` / `read.py` sunt compatibile înapoi: implicitele vechi neschimbate) și repornirea E3 după E3 § 1–3.
- `lacat_pastrat: true` la oprire = memoria n-a coborât: nu ștergi `gpu.lock` de mână; verifici `nvidia-smi`, apoi pornești din
  nou task-ul (curățenia de la pornire îl eliberează după dovadă).

## Ce nu se poate dovedi fără server

Durata reală a încărcării vLLM, oprirea în WSL și coborârea memoriei (pașii 4–6), comportamentul Task Scheduler la repornire,
procesele de pe placă care nu folosesc lacătul. Testele offline (44, cu `run_reader` / `compare` / `GpuLock` / `Coordinator` reali
și WSL fals) dovedesc logica: ordinea, refuzurile, cedarea și reluarea fără benzi repetate, lacătul eliberat doar după memoria
confirmată, curățenia la pornire (și pe altă rădăcină decât instanța căzută), instanța unică pe mașină, destinațiile cu junction /
legături fizice refuzate (testele cu junction rulează doar pe Windows), cererile invalide izolate, eroarea izolată pe o cerere.
Rămâne o fereastră între verificarea destinațiilor și scriere: cine poate scrie în `paw-data` chiar în timpul citirii poate pune
o legătură după verificare (verificarea prinde tot ce există dinainte).
