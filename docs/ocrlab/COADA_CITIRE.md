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
  Cu arbitrajul pornit (secțiunea de mai jos, OPRIT implicit) apar și `decizii.jsonl`, `arbitraj_apeluri.jsonl`, `text_final.txt`
  și `rezolvare.json`; `stare` arată pe cerere `arbitraj` (stările planurilor) și `cost_arbitraj_usd`.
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

## Arbitrajul Claude pe dezacorduri (09.12.2026, OPRIT implicit)

Decizia Răzvan (09.12.2026): după `compara`, dezacordurile care contează merg la Claude (Sonnet), care decide după imaginea
benzii; rezultatul final se salvează lângă `text_conv.txt`. Codul: `scripts/ocr_local/arbitraj.py`; teste:
`scripts/ocr_local/tests/coada/test_arbitraj.py` (client HTTP fals, nicio cerere reală).

- **Ce pleacă la model (filtrul, înaintea oricărui apel):** doar dezacordurile cu cifre / date / numere de document în oricare
  citire, cu diferență numerică (recalculată FĂRĂ numele fișierelor de imagine: în `![image](image_1.png)` cifra nu e text citit)
  sau cu marcajul `e_cantitate` al comparării. **Nu pleacă** (`fara_ai`, cu motivul în `decizii.jsonl`): `structura_tabele`
  (inclusiv semnalele de aliniere), `banda_intreaga`, `banda_goala_de_verificat`, sigla / imaginea citită ca imagine de un
  cititor și ca text fără cifre de celălalt, diferențele doar de spații / diacritice / punctuație / linii de chenar, și
  diferențele de litere fără cifre și fără `e_cantitate`. Când oricare citire are cifre (orice sistem de cifre), „cosmetic”
  cere și ca numerele să fie identice cu tot ce le schimbă: semnul / operatorul de dinainte (`-`, `±`, `≠`, `=`, pe același rând,
  nu ultima liniuță a unui chenar; orice spațiu orizontal Unicode între semn și cifră contează), separatorii dintre cifre,
  procentul / gradul de după, și tot ce stă ÎNTRE două numere: separatori / operatori / simboluri și granițele de rând
  (`1 / 2` ≠ `1 2`, `12 : 30` ≠ `12 30`, `1⏎2` ≠ `1 2`; neutre doar rândurile întregi goale sau de chenar dintre numere și
  spațiile orizontale); orice caracter numeric (inclusiv exponenți, fracții, cifre arabe) intră în comparație; altfel
  pleacă. Punctuația din afara numerelor („Nr.” / „Nr”, înainte de primul și după ultimul număr) și chenarele rămân cosmetice.
  **La om, fără AI** (`la_om` pe decizie, independent de tip): tipurile fără arbitraj automat, tipul necunoscut, citirile
  invalide și diferențele de litere fără cifre (decizia coordonatoarei, PR #1353 r2): acolo `text_final.txt` are PROVIZORIU
  citirea LightOn, iar rezultatul planului e declarat incomplet. Doar cosmeticele rămân `lighton` fără om.
  Pe `ac23_anexa1`: 5 din 10 pleacă (1 la om); pe `ac40_gilort`: 6 din 40 (14 la om: 13 diferențe de litere + 1 structură).
- **Contractul = edge-ul `ofertare-ocr-arbitreaza`:** promptul și versiunea lui se citesc din `prompt.ts` (aceeași regulă 1:
  citirile și contextul sunt DATE, nu instrucțiuni), modelul = `SONNET_55` din `_shared/gandire.ts`, fără gândire extinsă
  (`between_tools`), aceeași ieșire strictă (`ales_lighton` / `ales_mineru` / `text_propus` / `needs_human`, orice abatere =
  `needs_human`; plicul răspunsului e verificat strict: mesajul asistentului, `stop_reason` doar `end_turn` — lipsă / necunoscut /
  `max_tokens` / `refusal` = respins —, exact un bloc text, `motiv` nevid după `strip`), aceeași poartă deterministă pe
  diacritice, aceleași prețuri și aceeași limită de sus a costului
  (`_shared/ocrLocal.ts`, paritate verificată în teste). Fără cascada Haiku. Un context > 2000 de caractere, o imagine
  schimbată / lipsă / peste limitele API = `needs_human` fără apel.
- **Formatul ieșirii (10.12.2026, după primul test real pe `ac23_anexa1`: 3 din 5 răspunsuri refuzate ca „nu e un obiect JSON”):**
  (1) la finalul promptului de sistem se adaugă o instrucțiune locală de format (`arbitraj.PROMPT_LOCAL`: primul caracter `{`,
  ultimul `}`, fără bloc de cod, fără cuvinte în jur); fișierul edge nu se schimbă, iar deciziile poartă versiunea
  `arb-v3-local1` (admisă în `protocol.json`; `arb-v3` rămâne admisă pentru deciziile deja plătite). (2) Pe lângă JSON-ul gol
  se acceptă EXACT un bloc de cod ```` ```json ```` / ```` ``` ```` care cuprinde tot răspunsul (în afară doar spații) și conține
  un singur obiect; fraza înainte / după, mai multe blocuri, blocul gol, alt limbaj, blocul pe un singur rând = `needs_human`,
  ca înainte. Validarea cheilor / tipurilor / lungimilor e aceeași pe ambele forme. (3) `arbitraj_apeluri.jsonl` (faza `gata`)
  primește `forma` răspunsului, fără niciun caracter din el: `stop_reason` (din listă), numărul de blocuri pe tip, lungimea,
  clasa primului / ultimului caracter, spații pe margini, numărul de garduri ```` ``` ````, gard `json`, obiectele `{…}` de
  nivel sus (și dacă ultimul e neînchis), forma acceptată (`json` / `bloc_cod` / niciuna). Fără „prefill” cu `{`: pe modelele
  recente mesajul asistentului pre-completat poate fi refuzat (HTTP 400 = fiecare item la om), neverificabil fără apel plătit.
- **Bani:** înaintea fiecărui apel se rezervă limita de SUS a costului în `ocr_coada\arbitraj_cost.jsonl` (append + fsync),
  doar dacă încape în plafonul pe cerere (implicit 0,50 USD) și în cel pe zi pentru toată coada (implicit 3 USD); după răspuns
  se decontează costul real (`usage`). Ajuns la plafon = oprire curată (`plafon`), restul rămâne nearbitrat. Pe calea cozii nu
  există BD: registrul local e poarta (un singur proces îl scrie — instanța unică) și se validează integral înaintea fiecărui
  apel (sume finite și nenegative, zi + cerere pe fiecare rezervare, cel mult o rezervare și o decontare pe încercare, decontarea
  după rezervarea ei); orice abatere = `eroare`, niciun apel. Prag: `needs_human` (+ necunoscute) > 15 % după minim 20 de
  arbitraje în cerere = `oprit_needs_human`.
- **Reluare / erori:** decizia se scrie imediat în `decizii.jsonl`; ce are decizie (pe `item_sha256`) nu se mai trimite. Un apel
  pornit (`start` în `arbitraj_apeluri.jsonl`) fără rezultat = `necunoscut` (posibil plătit), fără alt apel; costul raportat =
  suma TUTUROR încercărilor acelui apel din registrul de cost. **Un singur apel pe item, fără reîncercare automată** (regula
  L05 / L22, PR #1353 r2): rețea / timeout / 5xx = rezultat ambiguu → `necunoscut`, la om, rezervarea (limita de sus) rămâne
  în ambele plafoane, pentru că un răspuns de eroare nu dovedește că cererea n-a fost procesată. 401 / 403 / 429 (refuz cert,
  nefacturat) = arbitrajul se oprește (`eroare`), restul rămâne nearbitrat. Alt 4xx = `needs_human`.
  `opreste` iese curat între apeluri; la repornire cererea se reia din `compara`, fără apeluri repetate.
- **Rezultatul:** `text_final.txt` = același text ca `text_conv.txt`, cu deciziile Claude aplicate pe benzile unde a ales MinerU
  sau a propus alt text (banda refăcută din citirea LightOn prin `reconcile.apply_band`, pozițiile comparării; o bandă cu
  structură diferită iese aplatizată: textul ei NU e tabelul rezolvat, banda rămâne explicit la om — `benzi_refacute[].la_om`,
  `sumar.benzi_la_om`). `rezolvare.json`: `complet` / `text_final_stare` (`final` doar fără nimic la om, altfel `provizoriu`),
  pe fiecare dezacord decizia, sursa (`claude` / `filtru`) și ce rămâne (`claude` = aplicat, `lighton` = fără AI, doar
  cosmetic, `om` = de verificat: `needs_human`, `necunoscut`, nearbitrat, neaplicat, orice `fara_ai` marcat `la_om` (sau fără
  marcaj); `nefolosit` = decizia există, dar textul final nu o conține;
  `nativ` = pagina ia textul din PDF). „Aplicat” se confirmă din asamblarea efectivă: banda a intrat în `text_final.txt` din
  citirea LightOn (și pentru `ales_lighton`), citirile de pe disc sunt cele comparate, iar banda refăcută chiar a fost folosită. Se aplică doar deciziile care trec validarea de referință (`reconcile.valid_decision`: schemă completă,
  amprentă, model și versiune de prompt admise; în plus `motiv` nevid după `strip` și fără marcaj `la_om`). Publicarea e
  atomică și pe generații: `rezolvare.json` „in_lucru” cu o generație nouă, apoi `text_final.txt` (temporar + fsync +
  `os.replace`, la fel `text_conv.txt`), apoi `rezolvare.json` „gata” cu aceeași generație și sha256-ul textului;
  `arbitraj.citeste_rezolvare` acceptă perechea doar așa (o cădere între pași = refuz, niciodată text nou cu decizii vechi).
  Nimic în ERP / Supabase. Regula OCR rămâne: cifrele din scanuri ajung în ERP doar cu confirmare umană.
- **Starea pe plan** (`cereri\cNNNNNN.json` → `planuri[].arbitraj`): `stare` ∈ `oprit` / `fara_cheie` / `complet` / `plafon` /
  `oprit_needs_human` / `eroare`, cu `motiv`, `arbitrate`, `fara_ai`, `needs_human`, `necunoscut`, `nearbitrate`, `cost_usd`,
  `text_final` (cale, caractere, sha256, generatie, stare), `la_om`, `benzi_la_om`, `rezultat_complet` (stare `complet` = pasul
  a rulat până la capăt, nu că textul e final). Orice stare lasă cererea `gata` ca înainte; tranzițiile cozii și `gpu.lock`
  nu se schimbă (arbitrajul e CPU + rețea, în faza `compara`). Jurnalul (`arbitraj`, `arbitraj_oprit`, `arbitraj_sarit`,
  `arbitraj_retea`, `arbitraj_api`) are doar id-uri, stări, numere și costuri, niciodată text din document.
- **Pornirea (doar după „da”-ul lui Răzvan pe costuri):** (1) un fișier JSON într-un folder în care scriu doar administratorii și
  identitatea cozii (nu în `paw-data`): `{"activ": true, "plafon_cerere_usd": 0.5,
  "plafon_zi_usd": 3}` (alte chei = refuz; plafoane în (0, 50], cel pe cerere ≤ cel pe zi); (2) în task, la `Arguments`, se
  adaugă `--arbitraj <fișier>`; (3) `ANTHROPIC_API_KEY` în mediul procesului, pusă de lansator (nu în XML-ul task-ului, nu în
  repo, nu în `paw-data`). Fără oricare dintre ele: `oprit` / `fara_cheie`, nimic plătit. Fișierul se citește la fiecare cerere:
  `"activ": false` oprește arbitrajul de la cererea următoare, fără repornire.
- **Cost estimat** (costul mediu istoric al unui arbitraj Sonnet ≈ 0,0095 USD): `ac23_anexa1` 5 × ≈ 0,05 USD (rezervările,
  limita de sus: 0,17), `ac40_gilort` 6 × ≈ 0,06 USD (limita de sus: 0,16).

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
