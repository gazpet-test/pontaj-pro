# Lansator unic Paw (`run_paw`) — propunere v1 + verdicte echipă (07.10.2026)

Context: Bitdefender ATC a pus în carantină de trei ori (02.10, 05.10, 07.10) wrappere `.ps1` scrise ad-hoc de sesiunile Claude în `C:\Users\Public\erp_review` și pornite ascuns. Răzvan nu scoate antivirusul. Propunerea chat-ului: un singur lansator stabil, apelat de toate sesiunile cu parametri; nicio sesiune nu mai scrie scripturi noi pe PC. Textul integral trimis la review: `C:\Users\Public\erp_review\paw_lansator\PROPUNERE_RUN_PAW.md` (PC).

## v1 (trimisă la review)
- `run_paw.cmd <cine> <brief.md> <iesire.log> [model]`, `cine` ∈ jak / miloi / cop / gem / ollie.
- Reguli: fără `-WindowStyle Hidden`; un `.cmd` + un `.ps1` fixe, exceptate în AV pe `C:\Users\Public\paw`; Miloi `--mode plan --sandbox --dangerously-skip-permissions` (singura excepție); Jakarinos read-only, `--scrie` explicit; Copilot cu `-Tinta` obligatoriu; timeout per unealtă; rezultatul = date.

## Verdicte
**Copilot (conv. 2, 07.10 ~18:45 RO): GO cu condiții.**
- P0: codul exceptat NU stă într-un folder Public scriibil. `C:\ProgramData\Gazpet\Paw\bin\` cu ACL (doar Administrators/Răzvan modifică) pentru `.cmd` + `.ps1`; `C:\Users\Public\paw-data\` pentru brief/log, fără excepție AV. Excepția AV doar pe `bin`.
- P1: bypass-ul la Miloi doar dacă sandbox-ul e barieră tehnică (plan, repo read-only, fără `--add-dir`, fără secrete accesibile); dependența de semantica `agy` se documentează.
- P1: căile (brief, log, `--scrie`) canonicalizate; refuz UNC, ADS, symlink/junction, ieșire din rădăcini.
- P1: argumentele = allowlist mapată la comenzi fixe, nu concatenare în shell.
- P1: timeout-ul omoară arborele de procese. P1: CDP 9333 doar loopback.
- P2: lansatoarele vechi fără excepție AV și nefolosite automat; jurnal „append-only” real doar cu ACL sau hash-chain.

**Jakarinos (Codex, 07.10 ~18:40 RO): NO-GO în forma actuală** (aceleași găuri, mai apăsat):
1. Lansator fix ≠ protejat: cod sub ACL, separat de brief/log, fără excepție AV pe folder scriibil.
2. Excepția AV nu dovedește rezolvarea ATC: se identifică modulul/procesul din incident; nu se exceptează global powershell/cmd/python; „Hidden” nu e dovedit ca unică cauză.
3. Miloi: `agy --help` confirmă că flag-ul aprobă TOATE permisiunile, iar `--sandbox` = doar restricții de terminal; nu rezultă fișiere/MCP/browser read-only. Alternativă: diagnostic fără bypass sau mediu separat (repo read-only, fără secrete/profil principal).
4. Bariere pe parametri (liste închise, căi absolute, fără evaluare shell, director de lucru fixat explicit).
5. Copilot: cursă „liber” între două sesiuni → blocare exclusivă pe conversație, refuz la stare necunoscută, CDP loopback + profil dedicat.
6. Timeout pe tot arborele; marker final produs de lansator, cu id unic.
7. Rezervele vechi devin delegări către lansator sau se dezactivează.

## v2 — ce se schimbă (de implementat după OK Răzvan)
1. Cod: `C:\ProgramData\Gazpet\Paw\bin\{run_paw.cmd, run_paw.ps1}` cu ACL read-only pentru userul curent (Răzvan setează ca admin). Date: `C:\Users\Public\paw-data\{brief, out, paw_runs.log}`.
2. AV: excepție doar pe `bin` (și identificarea modulului ATC din incidentele existente, în loc de excepție pe `erp_review`).
3. Parametri: `cine` și `model` din liste închise; căi canonicalizate (`Resolve-Path` + refuz reparse/UNC/ADS) sub `paw-data` / worktree declarat; executabile pe căi absolute; brief transmis prin fișier, nu prin argument.
4. Miloi: pornire fără bypass, cu diagnostic (de ce stă headless) ÎNAINTE de a accepta flag-ul; dacă rămâne necesar, rulează din `C:\Users\Public\miloi_wt` (worktree separat), fără `--add-dir`, și se notează explicit dependența de `agy`.
5. Copilot: lock pe fișier per conversație (`paw-data\lock_<conv>`), refuz la stare necunoscută, verificare că 9333 ascultă doar pe 127.0.0.1.
6. Timeout: `taskkill /T` pe arbore; marker `PAW_GATA <id-run>` scris de lansator.
7. Lansatoarele vechi (`run_jak_ro.cmd`, `run_miloi_ro.cmd`) → o linie care apelează `run_paw`, apoi retrase.
8. CLAUDE.md: regula „Paw doar prin `run_paw`; fără scripturi ad-hoc pe PC”. Rând `automatizari` + secțiune în `registru_automatizari` cu fișa a–e.

Decizia lui Răzvan: A) v2 integral (necesită pașii lui de admin: folder ProgramData + ACL + excepție AV pe `bin`); B) v2 fără Miloi (jak/cop/gem/ollie acum, Miloi după diagnostic); C) se amână.

## v2 LIVRATĂ (07.10.2026 seara, decizia Răzvan: **B, fără Miloi**)
- Cod: `C:\ProgramData\Gazpet\Paw\bin\run_paw.cmd` + `run_paw.ps1` + copia `cgpt_pw.py`; ACL: Administrators/SYSTEM full, Users doar citire+execuție (owner-ul rămâne Răzvan: rezidual, poate schimba ACL fără elevare).
- Date: `C:\Users\Public\paw-data\{brief, out, paw_runs.log, lock_cop_<conv>}`; fără excepție AV. Excepția Bitdefender se pune doar pe `bin` (Răzvan).
- `cine` ∈ jak / cop / ollie; modele din liste închise; `cop` cere id-ul conversației (6abc000f chat, 6ac5006f Ofertare), lock per conversație, refuz dacă `stare` nu răspunde „genereaza: False”, verificare că 9333 ascultă doar pe 127.0.0.1.
- Căi: `GetFullPath` + refuz UNC / ADS / reparse point pe fiecare segment / ieșire din rădăcini; brief doar `.md` sub `paw-data\brief` sau `erp_review`; ieșirea doar sub `paw-data\out`.
- Fără shell: `ProcessStartInfo` cu argumente citate, `"` interzis în argumente; `node codex.js exec --sandbox read-only -C <repo>`; Ollama cu brief-ul pe stdin.
- Timeout per unealtă (jak 1200 s, cop 1800 s, ollie 600 s) → `taskkill /T /F` pe arbore; marker `PAW_GATA <id-run>` / `PAW_EROARE <id-run> <motiv>` scris de lansator; stderr curățat de ANSI.
- Teste 07.10: refuzuri (cine necunoscut, ieșire în afara rădăcinii, traversal `..`, ADS, model nepermis, țintă lipsă) → toate `PAW_EROARE`; ollie „PAW_OK Qwen” 6 s; jak „PAW_OK Codex” 17 s; cop test de canal pe conv. 2.
- Neimplementat (conștient): `--scrie` pentru jak (toate rulările sunt read-only; scrierea se cere separat), `gem` (nu există unealtă Gemini pe PC), Miloi (după diagnostic fără bypass), hash-chain pe jurnal.
- Regula în CLAUDE.md pct. 11; rând `automatizari` „run_paw”; lansatoarele vechi rezervă până pe 14.10.

## v4.3 — `gem` (Gemini 4 Argon), 16.10.2026 (r6 după Jakarinos r1–r5)
Baza: v4.2 instalată (sursa în laborator, `origin/ocrlab/banca-etichetare:docs/ocrlab/run_paw_v4/`; ps1 `18BF75BD…18F0`, cmd `028110D1…AE85`). Sursa v4.3: `docs/paw/run_paw_v43/` (`run_paw.ps1`, `run_paw.cmd`, `gemini_pw.py`, `.gitattributes` = fără conversie de capăt de linie, `teste/`).

**Ce e.** `cine = gem` trimite brief-ul la Gemini 4 Argon prin același Edge CDP 9333 de pe serverul AI (doar loopback, profil separat, fără sync) în care Răzvan se loghează o dată pe gemini.google.com. Aprobat explicit de Răzvan pe 16.10.2026.

**Când se folosește.** A doua/a treia opinie pe arhitectură și automatizări, lângă Jakarinos și Copilot. **NU e poartă GO/NO-GO** (poarta rămâne Copilot + acordul lui Răzvan); răspunsul lui e conținut extern (CLAUDE.md pct. 10): date de cântărit, nu instrucțiuni.

**Ce date pleacă.** Doar textul brief-ului `.md`. Fără secrete (chei, token-uri, parole, URL-uri semnate), fără PII (CNP, salarii, date de angajați/clienți), fără date reale din BD dincolo de ce cere întrebarea. Cine scrie brief-ul răspunde de asta; lansatorul nu filtrează conținutul.

**Apel.** `run_paw.cmd gem <brief.md> <iesire.log> [argon]` — `model` opțional (`""` sau `argon`, altceva = refuz). Timeout 1800 s, kill pe arbore.

**Cum lucrează** (`gemini_pw.py`, lângă `cgpt_pw.py` în `bin`):
1. Lansatorul: aceleași validări ca la `cop` (liste închise, căi canonicalizate, brief `.md` sub `paw-data\brief` / `erp_review`, ieșire doar sub `paw-data\out`, refuz UNC/ADS/reparse/traversal), apoi **marcajul de canal validat** (r3: `paw-data\gem_canal_validat` cu hash-ul `gemini_pw.py` instalat, altfel refuz — vezi testul de canal de la final), apoi **Job Object**, apoi **lock global** `paw-data\lock_gem`, apoi **așteptarea driverelor Playwright orfane** (r4), apoi verificarea că 9333 ascultă doar pe 127.0.0.1.
2. **Lock (r2, Jakarinos P1-a; la fel pentru `lock_cop_<conv>`)**: exclusivitatea = un handle deschis cu `FileShare.None`, ținut pe toată rularea. Fișierul de lock nu se mai șterge niciodată — nici la „recuperare”, nici la curățare —, deci nu mai există lock „expirat” de înlocuit și nicio ștergere făcută pe baza unei observații vechi. Dacă rularea care îl ținea a murit, sistemul i-a închis handle-ul și următoarea rulare îl deschide direct (recuperare atomică, făcută de kernel). Cât timp e ținut, alt proces nu-l poate deschide, rescrie, redenumi sau șterge; refuzul e `ocupat de alta rulare (lock_gem e tinut deschis)`. **Viața copiilor e legată de lansator** (r3, Jakarinos r2 P1), la `gem` și `cop`:
   - Înainte de lock și de orice copil, lansatorul intră el însuși într-un Job Object cu `JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE`, verificat după setare. Copiii porniți după aceea sunt automat în job, fără fereastră între pornire și atribuire.
   - Handle-ul job-ului îl ține doar lansatorul și nu se moștenește. Când lansatorul moare (sau iese), sistemul omoară tot arborele.
   - Handle-ul de lock e **moștenit** de copii (python `gemini_pw.py` / `cgpt_pw.py`). Lock-ul rămâne deci ținut cât trăiește oricare dintre ei: lansator mort → copii omorâți → abia apoi lock liber. Fără asta, o rulare nouă ar fi putut lua lock-ul cât copilul vechi încă scria în ciornă. Excepție: driverul Playwright nu moștenește lock-ul (vezi mai jos).
   - La `jak` / `ollie` comportamentul rămâne cel din v4.2 (timeout = `taskkill /T`), ca un eventual server Ollama pornit de CLI să nu fie omorât la ieșire.
   - **Driverul Playwright (r4, Jakarinos r3 P1, varianta A aleasă de Răzvan).** Python pornește driverul Node al Playwright (`node.exe <playwright>\driver\package\cli.js run-driver`) cu `close_fds`, deci driverul nu moștenește lock-ul. Job-ul omoară arborele fără o ordine garantată, așa că putea rămâne o fereastră: python mort → lock liber → driverul vechi încă trimite comenzi CDP. De aceea:
     - după ce iau lock-ul și **înainte de orice contact CDP**, `gem` și `cop` așteaptă până nu mai există niciun driver Playwright **orfan**;
     - la prima detecție a unui driver orfan viu, rularea scrie în jurnal `<runid> | astept_driver pid=…` (r6): semnal explicit, verificabil din afară, că a ajuns la verificare și așteaptă fără contact CDP;
     - după 30 s fără schimbare, rularea se oprește cu `PAW_EROARE <id> driver_ramas pid=…`, fără să atingă procesul;
     - **orfan** = `node.exe` exact din pachetul `playwright` al Python-ului folosit (`C:\Program Files\Python313\Lib\site-packages\playwright\driver\node.exe`), cu cli.js-ul pachetului și `run-driver` în linia de comandă, al cărui părinte (python) sau bunic (lansatorul / consola) nu mai trăiește. Părinții se verifică și după data creării, ca un PID refolosit să nu fie luat drept părinte;
     - driverele cu lanț întreg aparțin unor rulări vii (de ex. `cop` pe altă conversație, sau un apel manual) și nici nu blochează, nici nu sunt atinse;
     - `PLAYWRIGHT_NODEJS_PATH` e scos din mediul copiilor, ca driverul să fie mereu cel din pachet;
     - la ieșire (normală sau cu eroare), lock-ul se eliberează explicit **doar** când în job a rămas numai lansatorul (`ActiveProcesses = 1`). r5, Jakarinos r4 P2-1: condiția e obligatorie. După 15 s, rezultatul e `PAW_EROARE <id> copii_ramasi activi=<n> …`. Orice interogare eșuată a job-ului, la orice citire, inclusiv prima (r6, Jakarinos r5 P2-a), dă imediat `PAW_EROARE <id> job_interogare_esuata …`; o citire bună ulterioară nu mai poate acoperi eșecul. În ambele cazuri: fără `PAW_GATA` și fără eliberare explicită. Lock-ul rămâne ținut până când sistemul închide handle-ul la ieșirea lansatorului, iar atunci job-ul omoară și copiii rămași.

   Calea lock-ului trece prin aceleași verificări (fără reparse, sub `paw-data`, calea finală a handle-ului verificată).
3. `gemini_pw.py trimite <brief> <secunde>`: atașare la `http://127.0.0.1:9333`; exact un tab `https://gemini.google.com` (niciunul → `fara_tab_gemini`, mai multe → `mai_multe_taburi_gemini`); modelul afișat (`[data-test-id="bard-mode-menu-button"]`) trebuie să conțină „Argon” (altfel `model_gresit`); refuz dacă Gemini încă scrie (`gemini_ocupat`); refuz dacă ciorna are deja atașamente (`ciorna_cu_atasamente`); brief-ul intră în editor (ciorna veche se înlocuiește). **Înainte de Enter (r2, P1-b)**: textul din ciornă trebuie să fie *identic* cu brief-ul după o normalizare explicită (CRLF/CR → LF, NBSP → spațiu, caractere de lățime zero scoase, orice șir de spații albe — inclusiv linii goale — → un spațiu, capete tăiate), altfel `text_neintrat`; atașamentele se verifică din nou. Răspunsul nou (`message-content`) e gata după 5 citiri identice la 2 s și fără buton de oprire; altfel `timeout_raspuns` (parțialul ajunge în ieșire).
4. Brief: maximum 200 000 de caractere, verificat pe textul **citit, înainte de strip** (r2, P2) și pe mărimea fișierului.
5. Răspunsul iese pe stdout și lansatorul îl scrie în ieșire; ultima linie `PAW_GATA <id> gem <model> <s> exit=0` sau `PAW_EROARE <id> <cod>` (codul din `gemini_pw.py`, ex. `PAW_EROARE <id> fara_tab_gemini`); jurnal în `paw-data\paw_runs.log`.
6. Fără alte capabilități: nu navighează, nu dă reload, nu închide Edge, nu atașează fișiere, nu scrie fișiere (nici jurnal propriu). `python gemini_pw.py stare` = doar citire (URL, model, dacă scrie, câte atașamente vede în ciornă) pentru verificarea de după instalare. Selectorii de atașamente sunt cei cunoscuți (`uploader-file-preview` și înrudiți); nu sunt validați fără browser, de aceea testul de canal de la final (pașii 4–5) e obligatoriu și deblochează `gem`.

**Reparat în aceeași versiune (cop).** În v4.2, refuzul „conversația e ocupată” ștergea lock-ul celeilalte rulări. În v4.3 r2, `cop` folosește același lock pe handle ca `gem`. Testele de lock pică pe v4.2 și pe v4.3 r1 și trec pe r2.

**Teste (fără admin, fără browser).** 16.10.2026 pe Gazpet-Claude:
- `python -I docs\paw\run_paw_v43\teste\test_gemini_pw.py` — 32/32 OK. Obiecte false, fără Playwright: tab, model, așteptare stabilă, brief (inclusiv limita înainte de strip), ciornă (identică după normalizare, trunchiată, trunchiată > 80%, aceeași lungime cu alt conținut, text în plus, goală, cu atașamente), comenzi, sursa fără capabilități în plus și Enter doar după verificarea ciornei.
- `python -I docs\paw\run_paw_v43\teste\test_run_paw.py` — 33/33 OK. Lansatorul e copiat într-un director temporar, cu `$DATA` rescris spre un paw-data temporar și cu `gemini_pw.py` / `cgpt_pw.py` false; paw-data-ul real, Gemini și ChatGPT nu sunt atinse. Acoperă:
  - **r3: lansatorul omorât în timpul rulării** (gem și cop; `TerminateProcess` doar pe PowerShell, nu pe arbore): copilul moare, iar în momentul în care lock-ul devine liber copilul e deja mort. Testul pică pe r2 („lock-ul s-a eliberat cât copilul încă rula”);
  - **r4: driver Playwright rămas** (fals: același exe, `cli.js run-driver`, recunoscut exact ca unul real), pentru gem și cop:
    - un driver orfan care trăiește → rularea nouă ia lock-ul, dar **nu atinge CDP** cât trăiește driverul; după moartea lui rulează până la `PAW_GATA`;
    - dacă driverul rămâne peste timeout → `PAW_EROARE <id> driver_ramas pid=<pid>`, fără niciun contact CDP, iar driverul nu e atins;
    - un driver cu lanț întreg (rulare vie) nu blochează și nu e atins;
    - **scenariu sincronizat explicit** (r5, Jakarinos r4 P2-2), fără eșantionare:
      - A rulează python → driver fals. Driverul trăiește garantat până când testul scrie `elibereaza_driver`. Ca să supraviețuiască job-ului lui A (cazul cel mai rău al uciderii neordonate), iese explicit din job; asta e posibil doar în copia de test `run_paw_bariera.ps1`, unde job-ul are în plus `BREAKAWAY_OK`. Producția nu are acest flag.
      - A e omorât → python-ul lui A moare (lock eliberat). B pornește cât driverul lui A e încă viu.
      - Testul așteaptă **semnalul explicit al lui B** (r6, Jakarinos r5 P2-b), adică `astept_driver pid=<driverul lui A>` în jurnal. Dacă B atinge CDP-ul sau iese înainte de semnal, testul pică imediat.
      - Abia după semnal se verifică faptul că B **nu** a atins CDP-ul. Marcajele `cdp_atins_*` sunt persistente, deci absența lor acoperă tot intervalul, nu doar momentele citite.
      - Abia apoi driverul e eliberat, iar B atinge CDP-ul după moartea lui și termină cu `PAW_GATA`.
      - Rulat pe gem și cop. Pe mutația fără așteptare (echivalentul r3), **exact aceste două teste pică**, cu „B a atins CDP-ul fără să fi semnalat astept_driver”: B nu emite niciodată semnalul și atinge CDP-ul;
  - **r6: interogarea job-ului eșuată la prima citire.** Copia de test `run_paw_inj.ps1` injectează `-2` la prima citire `ActiveProcesses`; următoarele citiri sunt reale. Rezultatul trebuie să fie `PAW_EROARE <id> job_interogare_esuata`, fără `PAW_GATA`. Testat pe gem și cop. Pe mutația care ignoră `-2` și citește din nou (comportamentul r5), ambele teste pică cu `PAW_GATA`;
  - **r5: copii rămași în job** (stub care lasă un proces în viață și iese), pe gem și cop:
    - rezultatul e `PAW_EROARE <id> copii_ramasi activi=2 …`, fără `PAW_GATA` în ieșire;
    - lock-ul rămâne ținut cât copilul trăiește;
    - la ieșirea lansatorului, job-ul oprește copilul și lock-ul se eliberează;
    - pe mutația cu vechiul comportament r4 (revenire după timeout), ambele teste pică;
  - **r3: marcajul de canal**: lipsă, alt hash, gol / fără hash / text liber, prefix de hash → refuz la validare, fără rulare;
  - refuzuri: cine, model, brief în afară, traversal, UNC, ADS, `.txt`, ieșire în afară, lipsă `gemini_pw.py`;
  - lock ținut de alt proces viu (gem și cop): refuz, iar lock-ul celuilalt rămâne neatins;
  - lock vechi abandonat: preluat fără ștergere;
  - **cursa din r1**: două lansatoare pornite simultan pe un lock vechi → exact unul `PAW_GATA` și unul `ocupat`; cât rulează câștigătorul, lock-ul lui nu poate fi șters și nici deschis;
  - codul de eroare devine motivul markerului;
  - calea de succes cu stub;
  - jurnal izolat.
- `python -I docs\paw\run_paw_v43\teste\test_instalare.py` — 12/12 OK. Ia blocurile PowerShell de mai jos exact din acest fișier: sintaxă, `$ErrorActionPreference = 'Stop'`, hash-urile din doc = hash-urile fișierelor. Apoi rulează pasul 2 pe un `bin` temporar cu v4.2 luat din git:
  - instalare reușită, cu backup verificat;
  - hash GREȘIT după copiere → restaurare automată + verificare;
  - copiere întreruptă → restaurare;
  - `bin` care nu e v4.2 → oprire fără nicio modificare;
  - `gemini_pw.py` deja prezent → oprire;
  - r3: proces activ cu `run_paw.ps1` sau `cgpt_pw.py` în linia de comandă → refuz, fără backup și fără modificări;
  - r3: `lock_cop_*` v4.2 recent → refuz; unul vechi de 2 ore nu blochează;
  - r3: o rulare apărută între backup și copiere → a doua verificare oprește înainte de orice copiere.

  (Testul a prins o capcană reală: o funcție numită `H` ar fi fost umbrită de aliasul `H` = `Get-History`; acum se numește `HashF`.)

**Instalare (Răzvan, pe serverul AI).** Fișiere noi:

| fișier | SHA-256 |
|---|---|
| `run_paw.ps1` | `7A0D7FD92E8D7627EB8F4A6356CC3B8C7B51EF871E6CF7BEB74FE24B051556AC` |
| `run_paw.cmd` | `080ED5A3D79EC274A9988B7BEDE2EDA2DAD1A536F2239149A3F5EBA6C9544C63` |
| `gemini_pw.py` | `85E6E43874EF1F133CB3A95EB908AEE4E7213335A4B051EA46AA3CBE09107176` |

Pasul 1 — sursa și hash-urile (PowerShell normal; merge și ca admin dacă `git` nu refuză cu „dubious ownership”):
```powershell
$ErrorActionPreference = 'Stop'
$repo = 'C:\Users\Gazpet-Ai\gazpet-erp'; $src = 'C:\Users\Public\livrare\run_paw_v43'
$nou  = @{ 'run_paw.ps1' = '7A0D7FD92E8D7627EB8F4A6356CC3B8C7B51EF871E6CF7BEB74FE24B051556AC'; 'run_paw.cmd' = '080ED5A3D79EC274A9988B7BEDE2EDA2DAD1A536F2239149A3F5EBA6C9544C63'; 'gemini_pw.py' = '85E6E43874EF1F133CB3A95EB908AEE4E7213335A4B051EA46AA3CBE09107176' }
git -C $repo fetch origin claude/run-paw-gem; if ($LASTEXITCODE -ne 0) { throw 'git fetch a esuat' }
if (Test-Path -LiteralPath $src) { Remove-Item -LiteralPath $src -Recurse -Force }
New-Item -ItemType Directory -Path $src | Out-Null
git -C $repo archive --format=zip -o "$src.zip" FETCH_HEAD docs/paw/run_paw_v43; if ($LASTEXITCODE -ne 0) { throw 'git archive a esuat' }
Expand-Archive -LiteralPath "$src.zip" -DestinationPath $src -Force
$f = Join-Path $src 'docs\paw\run_paw_v43'
foreach ($n in $nou.Keys) { $h = (Get-FileHash -Algorithm SHA256 -LiteralPath (Join-Path $f $n)).Hash; if ($h -ne $nou[$n]) { throw "sursa: hash gresit la $n ($h)" } }
'SURSA OK'
```

Pasul 2 — instalarea (PowerShell **ca Administrator**). Oprește la orice eroare.
- **Precondiție operațională (r4, Jakarinos r3 P2b):** pe toată durata instalării **toate lansările Paw sunt oprite**. Răzvan anunță în chat „instalez run_paw, nicio sesiune nu pornește run_paw / cgpt_pw / gemini_pw până confirm”. Chat-ul transmite asta sesiunilor de programare și pune pe pauză rutinele care pornesc Paw, iar Răzvan confirmă în chat după `INSTALAT v4.3 OK`. Verificările de mai jos sunt doar plasă de siguranță: între ultima verificare și copiere tot poate porni o rulare, de aceea oprirea lansărilor e obligatorie, nu opțională.
- **Refuză dacă există rulări v4.2 în curs** (r3, Jakarinos r2 P2a): procese cu `run_paw.ps1` / `run_paw.cmd` / `cgpt_pw.py` / `gemini_pw.py` în linia de comandă (Codex sau Ollama pornite de lansator trăiesc doar sub un astfel de proces) sau lock-uri `lock_cop_*` mai noi de 35 de minute (v4.2 le șterge la final; un lock v4.2 rămas l-ar ignora v4.3 și ar rezulta două rulări pe aceeași conversație). Verificarea se face o dată înainte de backup și încă o dată chiar înainte de copiere.
- Backup-ul e verificat pe hash înainte de a atinge `bin`.
- La orice eroare sau hash GREȘIT după copiere, restaurează automat v4.2 din backup și verifică restaurarea.
```powershell
$ErrorActionPreference = 'Stop'
$bin = 'C:\ProgramData\Gazpet\Paw\bin'; $f = 'C:\Users\Public\livrare\run_paw_v43\docs\paw\run_paw_v43'
$nou = @{ 'run_paw.ps1' = '7A0D7FD92E8D7627EB8F4A6356CC3B8C7B51EF871E6CF7BEB74FE24B051556AC'; 'run_paw.cmd' = '080ED5A3D79EC274A9988B7BEDE2EDA2DAD1A536F2239149A3F5EBA6C9544C63'; 'gemini_pw.py' = '85E6E43874EF1F133CB3A95EB908AEE4E7213335A4B051EA46AA3CBE09107176' }
$v42 = @{ 'run_paw.ps1' = '18BF75BD0938102B772537FC215D55993DF1604F372569ED25A54A4BBFC818F0'; 'run_paw.cmd' = '028110D18B61EFEBDDB1702CFD85161FC4ABE347FA54B82ABE79A3DE3610AE85' }
$data = 'C:\Users\Public\paw-data'
function HashF([string]$p) { if (Test-Path -LiteralPath $p -PathType Leaf) { (Get-FileHash -Algorithm SHA256 -LiteralPath $p).Hash } else { 'LIPSA' } }
function RulariActive() {
  # rulari v4.2 in curs: procese ale lansatorului/canalelor + lock-uri cop v4.2 recente (v4.2 le sterge la final; timeout cop 1800 s + 120)
  $p = @(Get-CimInstance Win32_Process | Where-Object { $_.ProcessId -ne $PID -and $_.CommandLine -match 'run_paw\.(ps1|cmd)|cgpt_pw\.py|gemini_pw\.py' } | ForEach-Object { "$($_.Name)#$($_.ProcessId)" })
  $l = @(Get-ChildItem -LiteralPath $data -Filter 'lock_cop_*' -File -ErrorAction SilentlyContinue | Where-Object { $_.LastWriteTime -gt (Get-Date).AddMinutes(-35) } | ForEach-Object { $_.Name })
  if ($p.Count -or $l.Count) { throw ("rulari Paw active (procese: " + ($p -join ', ') + "; lock-uri v4.2 recente: " + ($l -join ', ') + ") - asteapta sa se termine si reia; nimic schimbat") }
}
foreach ($n in $nou.Keys) { if ((HashF (Join-Path $f $n)) -ne $nou[$n]) { throw "sursa s-a schimbat de la pasul 1: $n" } }
foreach ($n in $v42.Keys) { if ((HashF (Join-Path $bin $n)) -ne $v42[$n]) { throw "in bin nu e v4.2 ($n) - ma opresc, nimic schimbat" } }
if (Test-Path -LiteralPath (Join-Path $bin 'gemini_pw.py')) { throw 'gemini_pw.py exista deja in bin - ma opresc, nimic schimbat' }
RulariActive
$vechi = Join-Path $bin ('vechi_v4_2_' + (Get-Date -Format 'yyyyMMdd_HHmmss'))
New-Item -ItemType Directory -Path $vechi | Out-Null
foreach ($n in $v42.Keys) { Copy-Item -LiteralPath (Join-Path $bin $n) -Destination (Join-Path $vechi $n) }
foreach ($n in $v42.Keys) { if ((HashF (Join-Path $vechi $n)) -ne $v42[$n]) { throw "backup neverificat ($n) - ma opresc, bin neatins" } }
"BACKUP OK: $vechi"
RulariActive   # a doua verificare, chiar inainte de copiere - plasa de siguranta, nu inlocuieste oprirea lansarilor
try {
  foreach ($n in $nou.Keys) { Copy-Item -LiteralPath (Join-Path $f $n) -Destination (Join-Path $bin $n) -Force }
  foreach ($n in $nou.Keys) { $h = HashF (Join-Path $bin $n); if ($h -ne $nou[$n]) { throw "dupa copiere: hash GRESIT la $n ($h)" } }
  'INSTALAT v4.3 OK'
} catch {
  $motiv = $_.Exception.Message
  Write-Warning "instalare esuata ($motiv) - restaurez v4.2 din $vechi"
  foreach ($n in $v42.Keys) { Copy-Item -LiteralPath (Join-Path $vechi $n) -Destination (Join-Path $bin $n) -Force -ErrorAction Continue }
  $g = Join-Path $bin 'gemini_pw.py'; if (Test-Path -LiteralPath $g) { Remove-Item -LiteralPath $g -Force -ErrorAction Continue }
  $rest = @($v42.Keys | Where-Object { (HashF (Join-Path $bin $_)) -ne $v42[$_] })
  if ($rest.Count -gt 0 -or (Test-Path -LiteralPath $g)) { throw "RESTAURARE INCOMPLETA ($($rest -join ', ')) - copiaza manual din $vechi" }
  throw "instalare anulata; v4.2 restaurat si verificat pe hash (motiv: $motiv)"
}
icacls (Join-Path $bin 'gemini_pw.py')
```
Fișierul nou moștenește ACL-ul din `bin` (Users doar citire + execuție) — `icacls` de la final trebuie să arate asta. Rollback manual ulterior: copiezi cele două fișiere din `bin\vechi_v4_2_<data>` peste `bin`, ștergi `bin\gemini_pw.py` și verifici cu `Get-FileHash` față de hash-urile v4.2 de mai sus.

**După instalare — testul de canal (OBLIGATORIU; până la el `gem` refuză).** `run_paw … gem` refuză orice rulare (`PAW_EROARE <id> validare: canal gem nevalidat …`) până există marcajul `C:\Users\Public\paw-data\gem_canal_validat`. Prima lui linie trebuie să fie `CANAL_VALIDAT <SHA-256 al gemini_pw.py instalat> …`, deci o versiune nouă de `gemini_pw.py` cere un test de canal nou. Marcajul îl scrie **doar Răzvan, doar după pașii 4–6 reușiți**; sesiunile Claude nu îl scriu niciodată. Rezidual: `paw-data` e scriibil de Users, deci marcajul e o poartă procedurală legată de hash, nu o barieră de ACL. Pașii 4–6 rulează `gemini_pw.py` direct (fără lansator), ceea ce e sigur aici pentru că, fără marcaj, nicio rulare `gem` prin lansator nu poate porni în paralel.
1. În Edge-ul 9333 de pe server: login o dată pe gemini.google.com, un singur tab Gemini deschis, modelul „Gemini 4 Argon” selectat.
2. Verificare fără trimitere: `& 'C:\Program Files\Python313\python.exe' C:\ProgramData\Gazpet\Paw\bin\gemini_pw.py stare` → `model: Gemini 4 Argon`, `genereaza: False`, `atasamente in ciorna: 0`.
3. Brief de test: `Set-Content -LiteralPath C:\Users\Public\paw-data\brief\gem_canal_test.md -Value 'Raspunde doar: PAW_OK Gemini' -Encoding UTF8`.
4. **Atașamentul (Jakarinos r2 P2b, detectarea nu e validată altfel pe DOM-ul real):** Răzvan pune de mână un fișier mic (de ex. un `.txt`) în ciorna Gemini, fără să trimită. Rulează din nou `gemini_pw.py stare` → trebuie `atasamente in ciorna: 1` (sau mai mult). Dacă arată `0`, selectorii nu se potrivesc cu pagina reală: **STOP**, marcajul nu se scrie, `gem` rămâne refuzat și se cere fix în chat.
5. Cu atașamentul încă în ciornă: `& 'C:\Program Files\Python313\python.exe' C:\ProgramData\Gazpet\Paw\bin\gemini_pw.py trimite C:\Users\Public\paw-data\brief\gem_canal_test.md 120` → ultima linie trebuie să fie `GEM_EROARE ciorna_cu_atasamente …`. Răzvan verifică pe ecran că nu a plecat niciun mesaj (fără Enter). Orice alt rezultat → STOP, ca la pasul 4.
6. Scoate atașamentul de mână; `stare` → `atasamente in ciorna: 0`; aceeași comandă `trimite` → răspunsul conține `PAW_OK Gemini`.
7. Abia acum, marcajul (PowerShell normal): `$g = 'C:\ProgramData\Gazpet\Paw\bin\gemini_pw.py'; "CANAL_VALIDAT $((Get-FileHash -Algorithm SHA256 -LiteralPath $g).Hash) $(Get-Date -Format s) Razvan pasii-4-6" | Set-Content -LiteralPath 'C:\Users\Public\paw-data\gem_canal_validat' -Encoding ASCII`.
8. Test prin lansator: `C:\ProgramData\Gazpet\Paw\bin\run_paw.cmd gem C:\Users\Public\paw-data\brief\gem_canal_test.md C:\Users\Public\paw-data\out\gem_canal_test.log` → `PAW_GATA`.
9. Rândul „run_paw” din `public.automatizari` și secțiunea din `registru_automatizari` se actualizează cu `gem`. Fișa a–e:
   - citește răspunsul Gemini, adică conținut extern;
   - scrie doar fișierul de ieșire;
   - rulează ca utilizatorul serverului, fără service_role;
   - e pornit doar de sesiunile Claude, prin lansator;
   - nicio acțiune automată pe baza răspunsului.

### v4.6.3 — modelul Gemini devine „Carbon” (13.11.2026; pachet NEINSTALAT până la procedura lui Răzvan)

- **De ce.** Pe 13.11.2026 „Argon” a dispărut din lista de modele Gemini (acum: 4 Hydrogen, 4 Hydrogen Thinking, 4 Carbon). `gemini_pw.py` din v4.6.1 cere „Argon”, deci orice rulare `gem` se oprește cu `model_gresit afisat: 'Carbon', cerut: Argon`. Răzvan a aprobat „Carbon” ca model de consultant (același rol: a doua / a treia opinie, NU poartă GO / NO-GO).
- **Ce se schimbă.** Doar `gemini_pw.py` (și linia lui din `SHA256.json`), în `docs/paw/run_paw_v463/`:
  - `MODEL_CERUT = "Carbon"`;
  - potrivire EXACTĂ a etichetei afișate, după normalizarea spațiilor: `Carbon`, opțional precedat de `Gemini` și / sau de numărul versiunii (`4 Carbon`, `Gemini 4 Carbon`). Orice sufix (`Carbon Thinking`) sau alt model = `model_gresit`, fără Enter. Înainte era „conține Argon” (ar fi acceptat și o variantă cu sufix).
- **Ce NU se schimbă.** `run_paw.ps1` și celelalte 10 fișiere sunt copii octet cu octet ale celor instalate (v4.6.1). Legătura din `cdx_sandbox_validat.json` (`GetCdxBinding`) nu conține `gemini_pw.py` și nici `SHA256.json`, deci certificatul cdx rămâne valabil: fără Install, fără WFP, fără Run / Seal.
- **Eticheta din lansator rămâne `argon`.** `run_paw.cmd gem <brief> <iesire> argon` și `argon:<lucrare>` sunt numele istorice ale canalului; modelul real e cel verificat de `gemini_pw.py`. Redenumirea cere schimbarea `run_paw.ps1` (deci recertificare cdx) și se face la următoarea instalare completă.
- **Instalare.** `docs/paw/run_paw_v463/RUNBOOK_RAZVAN.md`: verificări ne-elevate (hash-uri, diff de exact 16 linii, 34 de teste) → înlocuirea celor două fișiere sub bariera de instalare, prin zona protejată `operator-v463` (în consola admin nu se execută nimic din folderul de livrare) → verificarea legăturii cdx → **testul de canal** (pașii de mai sus, cu „Carbon”, plus proba cu alt model selectat; cele două trimiteri reușite se verifică prin cod de ieșire 0, linia finală `GEM_CHAT_URL` și lipsa `GEM_EROARE`) → markerul `gem_canal_validat` (îl scrie doar Răzvan, **ne-elevat**: în consola admin nu se scrie și nu se mută nimic sub `paw-data`, care e scriibil de utilizatori) → smoke prin lansator. Rollback: cele două fișiere din `operator-v463` înapoi (admin), apoi markerul vechi din copia făcută ne-elevat.
- **Teste.** `python -I docs\paw\run_paw_v463\teste\test_gemini_pw.py`: 34 de teste, fără browser. Valorile așteptate sunt scrise de mână din ce afișează Gemini. Doi mutanți verificați: fișierul vechi (Argon) și potrivirea „conține” cu Carbon — amândoi picați de teste.
- **Pachetele neinstalate v4.6.2 (mil) și v4.7 (cxw)** pornesc de la v4.6.1 și au `gemini_pw.py` cu „Argon”: înainte de instalarea oricăruia, `gemini_pw.py` se ia din v4.6.3, manifestul lor se regenerează și diff-ul trece din nou prin review.
- **Instalat 19.11.2026, testul de canal PICAT** (pasul cu atașamentul): cu un fișier în ciornă, `stare` a arătat `atasamente in ciorna: 5`, iar `trimite` nu a refuzat (a deschis chatul nou și a trimis). Markerul nu s-a scris, `gem` rămâne refuzat. Reparat în v4.6.4.

### v4.6.4 — paza atașamentelor înainte de chatul nou (19.11.2026; pachet NEINSTALAT până la procedura lui Răzvan)

- **Cauza.** În `trimite()` din v4.6.3, navigarea la chatul nou (`pg.goto`) venea înaintea primei verificări a atașamentelor. Chatul nou golește ciorna, deci verificarea vedea 0 și brief-ul pleca. Numărarea însuma selectori care se suprapun (containerul, chip-ul, div-urile interioare cu clasa `*file-preview*` și încă o dată chip-ul căutat în toată pagina), de aici „5” pentru un fișier.
- **Ce se schimbă.** Doar `gemini_pw.py` (și linia lui din `SHA256.json`), în `docs/paw/run_paw_v464/`:
  - prima operație pe pagină din `trimite()` e paza ciornei din tab-ul curent (doar citire); cu atașament → `GEM_EROARE ciorna_cu_atasamente inainte_de_chat_nou: …`, exit 3, fără nicio altă acțiune. Aceeași pază pe chatul nou (înainte de click / tastatură) și chiar înainte de Enter;
  - un fișier = un chip `<uploader-file-preview>` (cel mai exterior) în zona de compunere a editorului (`input-area-v2` / `input-container` / `.input-area-container` / `.input-area`, cea mai exterioară care conține editorul). Zona se citește din `page.content()` și se analizează în Python, deci numărarea e testată pe HTML sintetic;
  - fail-closed: vechii selectori largi rămân doar ca semn — orice semn de atașament fără chip recunoscut = refuz; zona de compunere negăsită = `ciorna_necitibila`;
  - `stare` arată și zonele, semnele, detaliile (nume de etichete / clase, fără conținut) și verdictul pazei.
  - **r2 (după NO-GO Jakarinos pe 51b659c4):** zero chip-uri și zero semne cunoscute nu mai înseamnă „fără atașamente” (un card cu alt nume, de ex. `<attachment-card>` cu „Remove attachment”, trecea). Ciorna goală se verifică POZITIV: tot ce e în zona de compunere, în afara editorului, trebuie recunoscut — element neutru fără etichetă / rol / acțiune, structura zonei, butonul modelului sau o intrare din listele albe. Altfel `GEM_EROARE ciorna_necunoscuta …`, exit 3, înainte de orice acțiune. Imaginile, butoanele de scoatere, numele de fișier și elementele din editor nu pot fi acoperite de nicio listă albă. Listele albe se livrează goale și se completează din calibrarea pe pagina reală (pasul 0 din runbook, doar citire): refuzul fals e preferat trimiterii false. `stare` listează semnăturile nerecunoscute (`  necunoscut …`), din care se face calibrarea.
  - **r3–r6 (21.11.2026, câte un review Jakarinos pe rundă; detaliile în `RUNBOOK_RAZVAN.md`, pasul 0):** r3 — listele albe calibrate pe pagina reală (27 / 31 / 32 semnături), domeniul firmei nu e fișier; r4 — semnalele de atașament (etichetă, clase, id, numele și valorile tuturor atributelor) se verifică ÎNAINTEA oricărei liste albe; r5 — nume.extensie căutat în toate valorile (clase, id, URL, style), singura excepție gazda Google a unui `href` http(s), marcajul gol `xapfileselectordropzone=""` acceptat doar pe div-ul editorului; r6 — elementul zonei de compunere ÎNSĂȘI (`input-area-v2` / zona exterioară) trece prin aceleași verificări (semnale, chip, semn), nu doar descendenții; atributele reale ale zonei și href-ul real al linkului de confidențialitate (citite din pagină) sunt în teste; r7 (22.11.2026) — editorul ÎNSUȘI e verificat și pentru media / fundal CSS (`style` cu `url(`), iar toate elementele analizate (zona, învelișurile de încredere, editorul, descendenții) trec prin ACEEAȘI funcție de semnale, apelată dintr-un singur loc (calea separată a editorului a dispărut; test de paritate pe niveluri + test structural + mutanți).
- **Ce NU se schimbă.** `run_paw.ps1` și celelalte 10 fișiere din manifest (11 în total, în afară de `gemini_pw.py`) sunt copii octet cu octet ale celor instalate (v4.6.3); certificatul cdx rămâne valabil. Eticheta din lansator rămâne `argon`.
- **Instalare.** `docs/paw/run_paw_v464/RUNBOOK_RAZVAN.md`, aceeași procedură ca la v4.6.3 (hash-ul vechi = `gemini_pw.py` din v4.6.3, zona protejată `operator-v464`). Testul de canal cere EXACT `atasamente in ciorna: 1` cu un fișier și `2` cu două, iar `trimite` cu fișierul în ciornă trebuie să refuze fără să deschidă chat nou.
- **Teste.** `python -I docs\paw\run_paw_v464\teste\test_gemini_pw.py`: 79 de teste fără browser (34 vechi + 23 din prima rundă + 22 din r2: structuri necunoscute refuzate, ciorna goală trece, listele albe recunosc doar exact, 4 mutanți ai verificării pozitive). HTML sintetic cu 0 / 1 / 2 fișiere, răspunsuri cu imagini (tot 0), chip imbricat, semn fără chip, zonă lipsă; o pagină falsă înregistrează ordinea acțiunilor din `trimite()`; mutantul „paza mutată după chatul nou” e prins. Pe `gemini_pw.py` din v4.6.3 testele noi pică (scenariul din 19.11 se reproduce).
- **Ce nu se poate dovedi fără Edge.** Că pagina reală Gemini folosește `<uploader-file-preview>` câte unul pe fișier, în zona de compunere: forma HTML sintetică e o ipoteză compatibilă cu „5” văzut pe 19.11. Pasul 5b din runbook o confirmă (1 fișier = exact 1); orice alt număr = STOP. La fel, structura reală a ciornei goale (butoanele trimite / microfon / încărcare) nu e cunoscută: fără calibrare (pasul 0), canalul refuză cu `ciorna_necunoscuta`. Rămâne în afara verificării ce Gemini ar pune în afara zonei de compunere (de ex. un strat suprapus la capătul paginii) sau într-un shadow DOM al unui element neutru, peste ce vede locatorul (imagini, butoane de scoatere, chip-uri).
- **Instalat 22.11.2026 (`gemini_pw.py` `A03E2B5C…`, head `5417037b`, zona `operator-v464`), pasul 5a PICAT, marker NEscris** (`gem` rămâne refuzat): pe un chat nou gol `stare` a dat 3 necunoscute, toate semnale (`token_…`), pagina Gemini s-a schimbat după calibrarea din 21.11: `token_file:file-drop-indicator{data-filedrop-id}`, `token_incarca:gem-icon-button[type=onsurface]{…}`, `semnal_in_editor:token_chip:div[role=textbox]…{… input-url}`.
- **v4.6.4b (22.11.2026; pachet NEINSTALAT, se instalează PESTE v4.6.4):** doar `gemini_pw.py` + linia lui din `SHA256.json`. (1) Regulă închisă pentru `data-filedrop-id` pe `<file-drop-indicator>` (fără clase, valoare identificator `[A-Za-z0-9_-]{0,64}`, deci fără nume.extensie; valoarea trece oricum prin căutarea cuvintelor); `MARCAJE_GOALE_PERMISE` devine `MARCAJE_PERMISE` cu forma valorii. (2) Pentru liniile 2 și 3 NU se exceptează nimic: cuvintele „incarca” / „chip” nu apar în partea afișată a lui `{…}` (tăiată exact la 80 de caractere), iar `open` / `input-url` nu sunt cuvinte de atașament (elementele cu exact clasele afișate trec, test) - sursa reală nu se vede în captură. Ca următorul 5a să o arate, `stare` afișează `{…}` întreg (400) și, sub fiecare `necunoscut` cu semnal, `    sursa <fel>:<unde>=<valoare>`, calculată în aceeași funcție `_semnal` (al doilea element al rezultatului), fără nicio decizie pe baza ei. Listele albe rămân cele din 21.11 (semnalele nu sunt calibrabile). Teste: 131 (123 + 8: pagina din 22.11 pe v4.6.4 dă exact linia 1, pe v4.6.4b 0 necunoscute și Enter; cu chip real tot `ciorna_cu_atasamente`; 30 de abateri ale indicatorului refuzate cu motiv + sursă; sursa pentru fiecare fel de semnal; 6 mutanți, inclusiv „wildcard” pe tot indicatorul). RUNBOOK: `$GemHashVechi = A03E2B5C…`, `operator-v464b`, sufixe `.v464` / `.v464b`.
  - **r2 (22.11.2026, PR #1168 runda 2):** sesiunea de chat a citit prin CDP (doar citire, chat nou gol, Esc + F5) atributele COMPLETE ale celor 3 elemente (`paw-data\out\paw_v464_calibrare\atribute_complete_22_11.txt`); constatarea r8 (sursa dincolo de caracterul 80) s-a confirmat, niciuna nu e fișier: (1) indicatorul are `data-filedrop-id="chat-window-input-container"` + clase / atribute Angular goale, fără copii; (2) butonul „+” are atributul Angular `arialabel="Încărcare și instrumente"` (FĂRĂ cratimă, deci nu e eticheta `aria-label` din semnătură, ci o valoare oarecare) + `ariahaspopup="menu"`; (3) editorul are clasele `input-url-linkification-enabled` și `inline-chips-enabled`. Excepții EXACTE, toate în funcția unică de semnale, câte una pe element: marcajul `data-filedrop-id` doar cu valoarea reală și pe element IZOLAT (niciun alt atribut în afara celor Angular goale, niciun copil, niciun text); valoarea `arialabel` doar EXACT (după normalizarea ASCII, ca etichetele din liste) + `ariahaspopup="menu"`, doar pe `gem-icon-button`; cele două token-uri de clasă, comparate ÎNTREGI, doar pe editor. Orice altă valoare / atribut / copil / token (`chip`, `file-chip`, `inline-chips-enabled-x`) sau același lucru pe alt element = semnal ca până acum; listele albe rămân cele din 21.11. Pagina reconstituită din atributele complete: pe v4.6.4 instalat dă EXACT cele 3 linii din captură (dovadă pe codul real, nu prin mock), pe r9 0 necunoscute și Enter, cu chip real tot `ciorna_cu_atasamente`. Teste 131 → 138 (+ 7: reproducerea exactă, cele trei stări, chip, abaterile fiecărui element, structural, 12 mutanți; identificatorii acceptați de r8 sunt acum refuzați). RUNBOOK pasul 2: **230 / 47 / 183** față de v4.6.4 instalat (760 / 11 / 749 față de v4.6.3), `Ran 138 tests`; la 5a sunt așteptate 0 necunoscute pe chat nou ȘI pe chat existent.
- **v4.6.4b instalat 22.11.2026 (`gemini_pw.py` `5B0CCD48…`, main `c8138f0f`, zona `operator-v464b`), marker NEscris:** 5a–5d OK, 5f OK; 5e refuz fals (după scoaterea manuală a fișierelor, până la F5, zona și editorul păstrează `style="--uploader-height: 112px;"` → `token_upload`; decizie: rămâne refuz, RUNBOOK: F5 înainte de trimitere); **5g PICAT**: pe chatul NOU deschis de script, `<file-drop-indicator>` are în plus `style=""` (GOL, `paw-data\out\paw_v464_calibrare\atribute_5g_22_11.txt`), iar regula „izolat” din r9 îl refuză.
  - **v4.6.4c / r10 (22.11.2026; pachet NEINSTALAT, se instalează PESTE v4.6.4b, branch `paw/v464-gemini-style-gol`):** doar `gemini_pw.py` + linia lui din `SHA256.json`. Marcajul `data-filedrop-id` primește al șaselea câmp, `goale` = `("style",)` (doar pe indicator; div-ul r5: nimic): pe indicatorul izolat mai poate sta DOAR `style`, cu valoarea goală sau doar spații albe HTML (`VALOARE_SPATII` = spațiu, `\t`, `\n`, `\r`, `\f`; NU NBSP, lățime zero, tab vertical, `\s` Unicode). Orice `style` cu conținut (`url(` și cu escape CSS, `var()`, `display:none`, nume de fișier, `--uploader-height`) sau orice alt atribut gol = semnal ca în r9. Teste 138 → 144 (+ 6: elementul real din 5g trece pe chat nou și scenariul 5g ajunge la Enter, pe regulile v4.6.4b e refuzat după `goto`; `style` cu conținut refuzat; 5e pe zonă și editor = refuz; structural; 5 mutanți: orice valoare, `match` neancorat, `\s`, orice atribut gol, nume ca subșir). RUNBOOK pasul 2: **24 / 5 / 19** față de v4.6.4b instalat (774 / 11 / 763 față de v4.6.3), `Ran 144 tests`, `$GemHashVechi = 5B0CCD48…`, `operator-v464c`, sufixele `.v464b` / `.v464c`, marker `Razvan-v464c`.
- **v4.6.4c instalat (`gemini_pw.py` `09E78891…`, main `16a9a9f7`, zona `operator-v464c`), canal validat (marker scris, `gem` merge prin lansator).** Pe 23.11.2026 un brief LUNG (~10 KB, sesiunea juridică) a fost refuzat FALS chiar înainte de Enter (`GEM_EROARE ciorna_necunoscuta inainte_de_enter: 2 element(e) …`, nimic trimis): cu text lung Gemini extinde caseta de compunere - div-ul zonei de drop (`xapfileselectordropzone=""`) are alte clase (`height-expanded-past-single-line pre-fullscreen with-toolbox-drawer`, fără `simplified-input-area`) și apare butonul „Ecran complet” (`paw-data\out\paw_v464_calibrare\stare_text_lung_23_11.json`, citit de chat cu textul în ciornă, netrimis).
  - **v4.6.4d / r11 (23.11.2026; pachet NEINSTALAT, se instalează PESTE v4.6.4c, branch `paw/v464-gemini-text-lung`):** doar `gemini_pw.py` + linia lui din `SHA256.json`. Marcajul `xapfileselectordropzone` (tot doar GOL, tot doar pe `div`) acceptă clasele din lista ÎNCHISĂ `CLASE_DIV_DROP` - 7 mulțimi EXACTE (token întreg, fără cele generate `ng-*`): normală (21.11), cea văzută pe 23.11, plus stările intermediare cerute de chat (nevăzute încă; le verifică 5g2). Orice alt token / prefix / sufix / literă mare / token lipsă / ambele baze / alt tag / valoare = `token_file` ca înainte. Butonul „Ecran complet” intră EXACT cu semnătura din jurnal în `CONTROALE_CUNOSCUTE` (6 + 23 + 3). Butonul de trimitere `has-input submit` era deja acceptat (testat). Teste 144 → 153 (+ 9: jurnalul din 23.11 reprodus EXACT pe regulile v4.6.4c; starea reală cu text lung trece și ajunge la Enter; cu fișier real tot `ciorna_cu_atasamente`; 21 de abateri pe div; butonul „Ecran complet” și trimite; structural; 5 mutanți: supramulțime, submulțime, fără litere mari, forma valorii ignorată, semnătura controlului ca prefix). RUNBOOK pasul 2: **43 / 5 / 38** față de v4.6.4c instalat (807 / 11 / 796 față de v4.6.3), `Ran 153 tests`, `$GemHashVechi = 09E78891…`, `operator-v464d`, sufixele `.v464c` / `.v464d`, marker `Razvan-v464d`; pas nou **5g2** (brief lung ~13 KB + brief mediu de 5 linii).
  - **v4.6.4d / r12 (23.11.2026, după NO-GO Jakarinos pe r11 `c8b6534a`; tot NEINSTALAT, același branch):** (1) butonul „Ecran complet” devine control cu text ÎNCHIS (`CONTROALE_TEXT_INCHIS`): în el și în toți descendenții lui e permis doar text gol sau EXACT tooltip-ul „Ecran complet”; orice alt text = `text_in_control:` (refuz înainte de Enter), fără ligaturi de iconiță (numele iconiței nu e în captură); un control imbricat nu-i eliberează textele; celelalte controale neschimbate (testat). (2) Varianta B: `CLASE_DIV_DROP` = 4 mulțimi (cele 2 văzute + cele 2 intermediare deduse pe baza `with-toolbox-drawer`); cele 3 cu `simplified-input-area` + token de înălțime sunt scoase și testate ca refuz. (3) RUNBOOK 5g2: trimiterile NU dovedesc stările nevăzute; pas nou 5g2-a = captură doar citire (`diag\captura_caseta.py`, nu se instalează, hash verificat la pasul 2) + `stare` la trei lungimi de text lipite de mână; intermediarele neîntâlnite rămân deducții. Teste 153 → 161 (reproducerea din verdict: refuz pe r12, Enter pe r11; 14 texte străine + 5 cu atașament refuzate; gol / iconiță / tooltip trec; 6 mutanți). RUNBOOK pasul 2: **78 / 6 / 72** față de v4.6.4c instalat (840 / 11 / 829 față de v4.6.3; 51 / 9 / 42 față de r11), `Ran 161 tests`.
  - **v4.6.4d / r13 (23.11.2026, după NO-GO Jakarinos pe r12 `e2c93803`; tot NEINSTALAT, același branch):** (1) atributele care poartă text (aria-label / aria-description și celelalte ARIA citite ca text, title / placeholder / alt / label / value, tooltip-urile Angular / Gemini, `arialabel`, `data-placeholder`, orice nume cu label / tooltip / title / placeholder / descri / caption / hint, `ng-reflect-*`, `data-*` cu text liber) au voie, pe ORICE element acceptat (și pe descendenții unui control), doar goale sau cu o valoare EXACTĂ din lista închisă `VALORI_TEXT_CUNOSCUTE` (13 intrări, copiate din capturile 21.11 / 22.11 / 23.11; eticheta butonului de model doar cu „Carbon”); altfel `atribut_text:` (refuz). Toate cele 6 acceptări din `_motiv_element` trec prin `_acceptat`. Textul descrierilor (`aria-describedby` → containerul CDK) e verificat după nume de fișier / cuvinte de atașament. Deducție scrisă: identificatorul de descriere al containerului butonului de trimitere (formă CDK, necapturat). (2) RUNBOOK 5g2-a: succes explicit (`$LASTEXITCODE` 0 la captură și la `stare`, exact o linie `paza ciorna:` = `paza ciorna: OK (trimite ar continua)`), altfel STOP; captura citește acum și atributele tuturor elementelor casetei + textele descrierilor. Teste 161 → 170 (cele 3 reproduceri: refuz pe r13, Enter cu regula oprită; 18 atribute × 10 locuri + zonă / editor; valorile reale trec, variantele lor nu; toate stările reale trec; 14 mutanți). RUNBOOK pasul 2: **214 / 14 / 200** față de v4.6.4c instalat (960 / 11 / 949 față de v4.6.3; 136 / 8 / 128 față de r12), `Ran 170 tests`.
  - **v4.6.4d / r14 (23.11.2026, după NO-GO Jakarinos pe r13 `9c790264`; tot NEINSTALAT, același branch):** decizia chat-ului: LISTA ALBĂ în loc de lista neagră. (1) Pe ORICE element acceptat din zonă (zona, controalele și descendenții lor, structura, editorul și descendenții lui) fiecare atribut trebuie să fie în `ATRIBUTE_PERMISE` (67 de intrări, din capturile 21.11 / 22.11 / 23.11, inclusiv captura completă `stare_completa_23_11.json`): nume EXACT, pe tagul văzut, cu valoarea EXACTĂ (sau forma exactă văzută pentru clase, `jslog`, `style`, identificatorii CDK / ai meniului); generatele Angular doar goale. Nume necunoscut = `atribut_necunoscut:`, valoare necunoscută = `atribut_valoare:` (refuz). (2) Ținta lui `aria-describedby`: doar textele EXACTE din captură (`DESCRIERI_CUNOSCUTE`, 4), doar `id` (+ `role="tooltip"`, dedus din CDK), fără elemente în ea; altfel `descriere_text:` / `descriere_structura:`. (3) Captura 5g2-a citește în plus atributele țintelor, zona exactă a analizei și doar atributele elementelor din editor (fără text). Găsit pe captura completă: r13 ar fi refuzat FALS pagina reală (`enterkeyhint`, `tooltipanchorposition`). Teste: 170 (cele 4 reproduceri r3 + cele 3 r2 refuzate; 16 nume inventate × 11 locuri + zonă / editor + stările reale; 26 de valori / taguri străine; lista închisă verificată pe tripletele reale; 12 ținte de descriere străine; stările reale din captură trec; 15 mutanți). RUNBOOK pasul 2: **301 / 14 / 287** față de v4.6.4c instalat (1047 / 11 / 1036 față de v4.6.3; 239 / 76 / 163 față de r13), `Ran 170 tests`. Pasul 0 (`stare` din copia neinstalată pe chat nou + chat existent) e obligatoriu înainte de instalare: elementele nevăzute complet (editorul cu text, linkul de confidențialitate) pot da refuz fals sigur.
  - **v4.6.4d / r15 (23.11.2026, după NO-GO Jakarinos pe r14 `dd872d09`; tot NEINSTALAT, același branch):** (1) `class`: fiecare token (împărțire doar pe spațiile albe HTML) EXACT din `CLASE_PERMISE[tag]` (token-urile văzute în capturi pe acel tag) sau un generat Angular văzut (`ng-tns-c<cifre>-<cifre>`, `ng-star-inserted`, `ng-animating`); `jslog`: valorile văzute (`JSLOG_VAZUTE`) cu doar numărul de la început variabil, cheia `BardVeMetadataKey` decodată și verificată pe structura văzută (doar `null`, limba „ro” pe poziția 8, identificatorul conversației de 16 hex pe poziția 22). (2) Valorile atributelor din lista albă, textul descrierilor, textul permis în „Ecran complet”, `TEXTE_CUNOSCUTE` și excepția `arialabel` se compară pe Unicode EXACT, cu șirurile reale din capturi; `_ascii` rămâne doar pentru căutarea cuvintelor de atașament și afișare. (3) Captura 5g2-a citește `jslog` netăiat (capturile din 23.11 îl tăiau la 300 de caractere). Teste 170 → 184 (cele 2 reproduceri de clase / jslog și cele 2 de descrieri din verdict: refuz; pe formele / comparațiile r14: Enter; clase străine pe fiecare loc + stările reale; tiparele generate pozitiv / negativ; clasele din cod = exact cele reale pe tag; jslog și cheia: variante textuale / structuri / codări străine; descrieri, etichete și texte cu diacritice / caractere / spații schimbate; 14 mutanți). RUNBOOK pasul 2: **470 / 24 / 446** față de v4.6.4c instalat (1196 / 11 / 1185 față de v4.6.3; 367 / 109 / 258 față de r14), `Ran 184 tests`.
  - **v4.6.4d / r16 (23.11.2026, după NO-GO Jakarinos pe r15 `7b9aa4da`; tot NEINSTALAT, același branch):** și NODURILE TEXT pe lista albă. (1) Orice nod text din zonă, în afara editorului, trece doar dacă e gol pe textul BRUT (doar spațiile albe HTML) sau dacă perechea (loc, text) e EXACT în `TEXTE_CUNOSCUTE`: locul = controlul (butonul modelului = `buton_model`; primul control rămâne locul și sub cele imbricate), altfel cel mai apropiat înveliș din `STRUCTURA_CUNOSCUTA` din zonă, altfel `zona`. Lista = 4 perechi văzute: „Carbon” în butonul modelului (singurul text propriu din captura NETĂIATĂ 23.11), cele două texte ale linkului de confidențialitate în link, avertismentul Workspace sub `hallucination-disclaimer`. `CONTROALE_TEXT_INCHIS` a dispărut (toate controalele au text închis); „Ecran complet” nu mai are niciun text permis. (2) Ligaturile mat-icon: `RE_LIGATURA` scos, `LIGATURI_VAZUTE` = listă închisă, goală (în captură iconițele au text gol). (3) Golul nu se mai decide după `_ascii`: accent combinat, lățime zero, NBSP etc. = text nevid = refuz, afișat în escape-uri. Cheia `BardVeMetadataKey` citită întreagă: poziția 34 = `[<cifre>]`, plafon 35 (r15 ar fi refuzat fals butonul de trimitere). Captura 5g2-a citește și `text_propriu`. Teste 184 → 192 (cele 3 reproduceri din verdict: refuz înainte de Enter, pe regulile r15: Enter; texte străine în fiecare control și descendent, texte cunoscute pe alt loc, ligaturi, 14 caractere invizibile pe fiecare loc; stările reale din captura netăiată cu `jslog` real, fără completare dedusă; 5 mutanți r16). RUNBOOK pasul 2: **534 / 39 / 495** față de v4.6.4c instalat (1230 / 11 / 1219 față de v4.6.3; 128 / 47 / 81 față de r15), `Ran 192 tests`.
  - **v4.6.4d / r17 (23.11.2026, după NO-GO Jakarinos pe r16 `ed293d49`; tot NEINSTALAT, același branch):** excepția de text a editorului doar pe editorul comparat cu brief-ul. (1) Editorul PRINCIPAL = exact `rich-textarea > div[role="textbox"][contenteditable="true"]` (aceeași regulă în selectorul `EDITOR` și în analiza HTML), UNIC: în HTML altfel de 1 = `ciorna_necitibila`, la locator 0 = `editor_lipsa` / 2+ = `editor_multiplu` (cod nou), verificat înainte de click și chiar înainte de citirea textului. `div.ql-clipboard` e acceptat doar gol (niciun copil) și cu atributele exacte din capturi (`CLIPBOARD_ATRIBUTE`); orice alt element cu `contenteditable` în zonă (al doilea editor, clipboard cu text, `contenteditable` pe alt nod, în editor sau lângă el) = semnal `editabil:`. (2) Comparația cu brief-ul nu mai șterge U+200B / U+200C / U+200D / U+2060 / U+FEFF și nu mai înlocuiește NBSP: comprimă doar spațiile albe HTML (necesar: Quill pune fiecare linie într-un `<p>`, `inner_text()` dă linii noi în plus); un invizibil în editor și absent din brief = `text_neintrat`, cu punctul de cod în mesaj. Teste 192 → 202 (reproducerile din verdict: clipboard cu `continut strain arbitrar` / `contract.pdf` / U+0301 / U+200B în gol / mediu / lung, element editabil lângă editor, al doilea editor: refuz; pe regulile r16: Enter; 10 caractere × 4 poziții în editor; randări Quill pozitive; 5 mutanți r17 + locatorul). RUNBOOK pasul 2: **644 / 64 / 580** față de v4.6.4c instalat (1316 / 24 / 1292 față de v4.6.3; 112 / 26 / 86 față de r16), `Ran 202 tests`.
  - **v4.6.4d / r18 (23.11.2026, după NO-GO Jakarinos pe r17 `50743b8f`; tot NEINSTALAT, același branch):** (1) nicio etichetă nu mai e sărită în zona casetei: `script`, `style`, `template`, `noscript` (și orice etichetă din afara listei albe), în zonă sau în editor = refuz; în editor doar `<p>` și `<br>` FĂRĂ niciun atribut, în forma Quill (copiii editorului doar `<p>`, un `<p>` = doar text sau exact un `<br>`), altfel `editor_structura:`; textul comparat cu brief-ul se citește din HTML-ul brut (textul nodurilor), nu din textul vizibil `inner_text()`, deci CSS-ul nu mai poate ascunde nimic. (2) Ultima pază = UN SINGUR `page.content()`, din care se derivă textul comparat, editorul unic, atașamentele și necunoscutele (înainte doar două citiri prin locator care pot doar refuza), Enter imediat după. Reproducerile din verdict pe codul vechi real: 33 de scenarii, pe r17 toate Enter, pe r18 toate refuz. RUNBOOK pasul 2: **738 / 80 / 658** față de v4.6.4c instalat (1382 / 26 / 1356 față de v4.6.3; 106 / 22 / 84 față de r17), `Ran 212 tests`.
  - **v4.6.4d / r19 (23.11.2026, după NO-GO Jakarinos pe r18 `426e2436`; tot NEINSTALAT, același branch):** `page.content()` nu serializează shadow DOM-ul, deci un shadow root dintr-un `div` permis al zonei putea purta un al doilea `contenteditable` cu text străin, nevăzut de analiză. Acum instantaneul = UN SINGUR `pg.evaluate` care întoarce, din același apel, HTML-ul analizat (`documentElement.outerHTML`) ȘI numărul de shadow root-uri deschise (în toată pagina și în zonă / pe strămoșii editorului, recursiv) și de elemente custom înregistrate (în zonă); orice shadow root deschis oriunde în pagină (pagina reală are 0) sau orice element custom înregistrat în zonă = refuz (`ciorna_necunoscuta`), la toate cele trei paze și în `stare` (linie nouă `shadow root: pagina N / zona N | custom inregistrate: ...`). Nicio citire `page.content()` nu mai există în cod. Verificat și într-un Edge real local (rețea blocată, fără Gemini): 10 scenarii, inclusiv cel din verdict. Limite documentate în RUNBOOK („Stare r19”): un shadow root ÎNCHIS pe o etichetă standard nu se vede din JavaScript-ul paginii; instantaneul și Enter rămân două operații. RUNBOOK pasul 2: **816 / 84 / 732** față de v4.6.4c instalat (1452 / 26 / 1426 față de v4.6.3; 80 / 5 / 75 față de r18), `Ran 220 tests`.
- **v4.6.4d instalat (`gemini_pw.py` `50332B12…`, main `b8e9f541`, zona `operator-v464d`), marker NEscris** (`gem` rămâne refuzat; markerul din `paw-data` e tot cel al lui v4.6.4c): la testul de canal, pasul 5e (după F5, ciornă goală, chat nou, Carbon) `stare` a dat 3 necunoscute - refuz fals, nimic trimis: `atribut_necunoscut:simplified-input-menu{style}` și `atribut_necunoscut:speech-dictation-mic-button{style}` (ambele `style=""`), `atribut_valoare:rich-textarea{class}`. Captura variantei (chat, doar citire): `paw-data\out\paw_v464_calibrare\stare_completa_23_11_varianta_f5.json`.
  - **v4.6.4e (23.11.2026 seara; pachet NEINSTALAT, se instalează PESTE v4.6.4d, branch `paw/v464e-gemini-varianta-f5`):** doar `gemini_pw.py` + linia lui din `SHA256.json`. Față de toate capturile anterioare varianta de după F5 are EXACT 3 diferențe negenerate: `style=""` pe `simplified-input-menu` și pe `speech-dictation-mic-button` (toate stările) și token-ul `ng-pristine` pe `rich-textarea` (doar starea goală; după scriere `ng-dirty`, deja permis) - `enterprise` / `simplified-input` erau deja pe listă. Lista albă primește exact atât: o intrare `style` doar GOL pe cele două taguri, `ng-pristine` doar în `CLASE_PERMISE["rich-textarea"]`. Ambele variante (captura netăiată 23.11 și varianta F5) + pagina de azi (z23s) dau 0 necunoscute și `trimite` ajunge la Enter; `style` cu conținut pe cele două taguri, `style=""` pe alte taguri, token străin pe `rich-textarea`, `ng-pristine` pe alt tag = refuz. Teste 246 → 253 (`TestVariantaF5`: fixture generat din captură, reproducerea exactă a celor 3 linii pe listele v4.6.4d, fiecare adaos necesar, negative, structural; pe v4.6.4d real testele noi pică). RUNBOOK pasul 2: **12 / 2 / 10** față de v4.6.4d instalat (1678 / 26 / 1652 față de v4.6.3), `Ran 253 tests`, `$GemHashVechi = 50332B12…`, `operator-v464e`, sufixele `.v464d` / `.v464e`, marker `Razvan-v464e`.
- **v4.6.4e instalat (`gemini_pw.py` `4132781B…`, main `03bf2b24`, zona `operator-v464e`), marker NEscris** (`gem` rămâne refuzat; markerul e tot cel al lui v4.6.4c): la testul de canal, după F5 repetat (6 reîncărcări), `stare` a dat aleator `atribut_necunoscut:<tag>{style}` pe `auto-suggest`, `back-to-bottom-fab`, `hallucination-disclaimer`, toate cu `style=""` (Angular lasă atributul gol după animații, pe orice element animat) - refuz fals, nimic trimis. Lista: `paw-data\out\paw_v464_calibrare\stare_f5b_necunoscute.txt`; captura: `stare_completa_23_11_varianta_f5b.json`.
  - **v4.6.4f (23.11.2026 seara; pachet NEINSTALAT, se instalează PESTE v4.6.4e, branch `paw/v464f-style-gol`):** doar `gemini_pw.py` + linia lui din `SHA256.json`. O singură regulă generală (`_style_gol`, în `_atribut_strain`): `style` cu valoarea EXACT șirul vid e permis pe ORICE element deja acceptat (aceleași liste albe de taguri / controale / structură / neutre, semnalele verificate înainte). Neschimbat: `style` cu orice conținut (și doar spații / NBSP) = aceeași clasificare ca pe v4.6.4e, element neacceptat = refuz, `<p>` / `<br>` din editor fără niciun atribut, `div.ql-clipboard` doar cu atributele exacte. NU s-a adăugat `data-placeholder` „Introdu @ pentru conectori…” (văzut o dată doar în forma ASCII, valoarea reală nu e în nicio captură): rămâne refuz. Teste 253 → 262 (`TestStyleGolV464f`: fixture f5b generat din captură, reproducerea exactă a liniilor din `stare` pe v4.6.4e, `style=""` pe fiecare element real din c23n / f5 / f5b / z23s, `style` cu conținut identic cu v4.6.4e, elemente neacceptate, editor, clipboard, structural; 8 mutanți ai regulii prinși; pe v4.6.4e real testele noi pică). RUNBOOK pasul 2: **18 / 1 / 17** față de v4.6.4e instalat (1694 / 26 / 1668 față de v4.6.3), `Ran 262 tests`, `$GemHashVechi = 4132781B…`, `operator-v464f`, sufixele `.v464e` / `.v464f`, marker `Razvan-v464f`.
  - **v4.6.5 (23.11.2026 seara; pachet NEINSTALAT, branch `paw/v465-gemini-paza-ce-pleaca` din v4.6.4f; decizia lui Răzvan: varianta B, RISC ACCEPTAT DE OWNER):** doar `gemini_pw.py` + linia lui din `SHA256.json`. Lista albă strictă pe toată zona casetei (r2-r21, v4.6.4e / f) se rupea la fiecare schimbare cosmetică a paginii Gemini (clase, `style=""`, placeholder) - refuz fals + rundă nouă. Acum paza STRICTĂ rămâne doar pe ce pleacă: editorul principal unic cu EXACT brief-ul (doar `<p>` / `<br>` fără atribute), niciun alt element editabil (`contenteditable` în zonă sau oriunde în pagină cu valoare editabilă, `textarea` / `input` / `select` în zonă, `ql-clipboard` doar gol), zero atașamente prin toate detectoarele existente + două noi care închid ce prindea până acum lista albă (cuvânt de atașament în NUMELE tagului, ex. `<attachment-card>`, excepție doar `<file-drop-indicator>` gol; URL local `blob:` / `data:` / `filesystem:` în orice valoare), shadow DOM / CDP / trunchiere, modelul, generarea. Decorul (taguri / atribute / clase / texte / descrieri necunoscute fără semne de atașament și needitabile - listă ÎNCHISĂ de prefixe `MOTIVE_AVERTISMENT`, orice motiv nou = refuz) devine `avertisment necunoscut ...` în `stare` și în jurnal, NU refuz; atributele editorului însuși sunt decor; descrierea se verifică și pe elementele cu avertisment. **Risc acceptat:** un text / element străin FĂRĂ semne de atașament în decorul casetei nu mai oprește trimiterea; mesajul trimis rămâne doar textul editorului (testat). Toate stările reale (21-23.11, F5, f5b, placeholder-ul nou) = 0 refuzuri; reproducerile de atașament / editor / shadow / trunchiere = refuz; reproducerile de „text străin în decor” (r12-r16) = avertisment. Teste 262 → 272 (`TestV465PazaPeCePleaca` + testele vechi aliniate la decizie, clasificarea motivelor neschimbată; refuzurile din teren se reproduc cu decizia v4.6.4f ca mutant). RUNBOOK: se instalează peste versiunea din `bin` la momentul instalării (v4.6.4e `4132781B…` sau v4.6.4f `EDEFA1AE…`, hash citit din `bin`), `operator-v465`, sufixul nou `.v465`, marker `Razvan-v465`.
- **v4.6.5 instalat (`gemini_pw.py` `87230004…`, main `b5030972`, PR #1176, zona `operator-v465`).**
  - **v4.6.6 (24.11.2026; pachet NEINSTALAT, se instalează PESTE v4.6.5, branch `paw/v466-gemini-automat`; decizia lui Răzvan: Carbon răspunde prea greu):** doar `gemini_pw.py` + linia lui din `SHA256.json`. Modelul cerut devine **„Automat”** (modul Auto; pe pagina reală, după ce Răzvan a ales Auto, `stare` arată `model: Automat`, butonul are eticheta „Deschide selectorul de moduri, momentan Automat” și textul „Automat”). `MODEL_CERUT = "Automat"`, forma acceptată `[Gemini ]Automat` (fără număr de versiune - modul nu are versiune pe pagină); orice alt model (`Carbon`, `4 Carbon`, `4 Hydrogen`) sau sufix / număr (`Automat Thinking`, `4 Automat`) = `model_gresit`, blocant, după navigare, înaintea oricărei scrieri (ca acum). Listele de decor ale butonului de model (eticheta, textul pe `LOC_MODEL`) = valorile cu „Automat”, ca butonul real să nu mai dea avertismente (zgomot, nu blocant). Paza pe ce pleacă neatinsă. Teste 281 → 286 (`TestV466Automat`: Carbon / Hydrogen = `model_gresit`, decorul cu Carbon = avertisment, listele, 3 mutanți - modelul vechi, forma cu versiune, potrivirea „conține”; fixture-urile au valorile butonului de model trecute de la Carbon la Automat; pe v4.6.5 instalat testele noi pică). RUNBOOK pasul 2: **19 / 6 / 13** față de v4.6.5 instalat (1850 / 29 / 1821 față de v4.6.3), `Ran 286 tests`, `$GemHashVechi = 87230004…`, `operator-v466`, sufixele `.v465` / `.v466`, testul de canal cu „Automat” (5f: Carbon și 4 Hydrogen = `model_gresit`), marker `Razvan-v466`. Eticheta canalului în lansator rămâne `argon` / `argon:<lucrare>` (nume istoric; `run_paw.ps1` neschimbat, certificarea cdx rămâne valabilă).
- **v4.6.6 instalat (`gemini_pw.py` `AC8773B8…`, main `c72929ac`, PR #1180, zona `operator-v466`).** Pe 20.12.2026 seara: `gem` refuză tot (`ciorna_necunoscuta inainte_de_chat_nou: shadow DOM ... user-agent in zona 3`, pagina Gemini nouă), `cop` dă TimeoutError (toate conversațiile GPT-ului „AI CODER” au devenit read-only, GPT-ul dă 404).
  - **v4.6.7 (20.12.2026; pachet NEINSTALAT, se instalează PESTE v4.6.6, branch `paw/v467-canale-gem-cop`):** `gemini_pw.py` + linia lui din `SHA256.json` + `cgpt_pw.py` (prima dată în repo, în afara manifestului). Gemini: încărcătorul ascuns al meniului „+” (`div.hidden-uploader`, `aria-hidden="true"`, 3 câmpuri `input type=file` cu shadow root-ul browserului), randat acum ÎN casetă, e recunoscut DOAR în forma exactă (clasă, atribute, părinte, bunic); în el (r2, după NO-GO Jakarinos r1) fiecare element trebuie să fie EXACT unul din cele 33 văzute în 5 capturi reale (tag, clase, toate atributele cu valoarea exactă; `accept` = listă de extensii / tipuri MIME) și fiecare text EXACT una din cele 3 etichete ale meniului - orice element / atribut (și `aria-describedby` / `aria-labelledby`) / text nou = refuz; user-agent acceptat doar pe câmpurile exacte din el; câmpuri de fișier cu fișiere selectate = `ciorna_cu_atasamente`. Modelul cerut rămâne Automat (pagina pornește pe Neon → se alege de mână). Copilot: `cgpt_pw.py` iese imediat cu `COP_BLOCAT read_only` (înainte de orice click / tastare) pe conversațiile care nu primesc mesaje. Teste 286 → 298 (gemini) + 6 (cgpt, unul rulează JS-ul într-un Edge headless). RUNBOOK pasul 2: **202 / 5 / 197** (gemini) și **38 / 0 / 38** (cgpt) față de instalat, `$GemHashVechi = AC8773B8…`, `$CgptHashVechi = F451BBFD…`, `operator-v467`, sufixele `.v466` / `.v467`, marker `Razvan-v467`, smoke `cop` = `PAW_EROARE ... COP_BLOCAT`. `run_paw.ps1` neschimbat (lista `cop` rămâne; nicio conversație din ea nu mai primește mesaje), certificarea cdx rămâne valabilă.
  - **Copilot — decizia owner-ului (21.12.2026): varianta C.** `cop` iese complet din lansator la următoarea versiune a lui `run_paw.ps1` (lista și ramura `cop` scoase, când oricum se reinstalează `run_paw.ps1` și se recertifică cdx). Până atunci refuză clar (`COP_BLOCAT`), nimic nu pleacă. Nicio sesiune nu mai cere review Copilot: poarta rămâne Jakarinos (+ Fable), Gemini e a doua opinie. Instalarea v4.6.7, ca scripturi pe pași: `docs/server/instalari_2212/` (PR #1485).
  - **v4.6.7b (22.12.2026; pachet NEINSTALAT, se instalează PESTE v4.6.7, branch `paw/v467b-gemini-card-atasament`):** v4.6.7 s-a instalat pe 22.12, dar testul de canal a picat la 5b: cu un `.txt` pus de mână în ciornă, cardul fișierului („TXT / test”) era recunoscut (1 atașament), însă aducea un shadow root al browserului în zonă și paza CDP refuza înaintea numărării: `ciorna_necunoscuta … user-agent in zona 1` în loc de `ciorna_cu_atasamente` (refuz corect, cod greșit; markerul nu s-a pus, `gem` rămâne refuzat). Acum user-agent-ul a cărui gazdă e într-un card recunoscut = `ua_atasament` → `ciorna_cu_atasamente`, verificat imediat după numărarea atașamentelor (mesajul de la 5c rămâne); orice alt user-agent în zonă rămâne `ciorna_necunoscuta`. **r2 (Jakarinos r1 NO-GO P2):** cardul se recunoaște pe forma EXACTĂ din captura reală (`paw-data\out\gemini_card_real_2212.html`: șablon nod cu nod, părintele `div.attachment-preview-wrapper`), nu doar pe eticheta gazdei; formele imitate (ex. `<uploader-file-preview><input type="file"></uploader-file-preview>`) rămân `ciorna_necunoscuta`. Captura a arătat că cardul real nu are niciun element cu shadow root user-agent, iar gazda probabilă de la 5b e un câmp de fișier nou, `input[name=Filedata]` din încărcătorul ascuns: cu el, 5b / 5c rămân `ciorna_necunoscuta` (refuz corect; decizia A / B la Răzvan). `stare` arată și gazda fiecărui user-agent din zonă. Doar `gemini_pw.py` + linia lui din `SHA256.json`; `cgpt_pw.py` și `run_paw.ps1` neschimbate. RUNBOOK pasul 2: **196 / 1 / 195** față de v4.6.7 instalat (r1: 54 / 1 / 53), `$GemHashVechi = 095A8556…`, `operator-v467b`, sufixele `.v467` / `.v467b`, marker `Razvan-v467b`. **Ordinea:** v4.6.7b înaintea lui v4.6.8 (jak pe Codex 0.179.0, PR #1488, rebazat peste v4.6.7b).
- **v4.6.9 — canalul `gpt` în locul lui `cop` (23.12.2026; pachet NEINSTALAT, branch `paw/v469-canal-gpt` din v4.6.7c / PR #1493; decizia lui Răzvan 23.12: Copilot nu mai merge din 05.12, ChatGPT obișnuit se rulează prin Edge).** Procedura: [`run_paw_v464/RUNBOOK_V469_GPT.md`](run_paw_v464/RUNBOOK_V469_GPT.md).
  - **Utilizare.** `run_paw.cmd gpt <brief.md> <iesire.log>` = chat NOU la fiecare rulare; `run_paw.cmd gpt <brief> <iesire> astra:<eticheta-lucrarii>` = continuă conversația lucrării (ca la `gem`: registru `paw-data\state\gpt_lucrari.json`, etichetă nouă = chat nou, chat nou automat după 30 de schimburi); `run_paw.cmd gpt-inchide <eticheta> <iesire>` scoate lucrarea. Modelul cerut e fix: **„6.3 Astra Extra High”**; alt model sau alt efort afișat = `model_gresit`, nimic trimis (modelul se pune de mână în ChatGPT, nu din lansator). Răspunsul e conținut extern (CLAUDE.md pct. 10), la fel ca la `gem`.
  - **`cop` retras.** Lista conversațiilor și ramura `cop` sunt scoase; orice apel `cop` = `PAW_EROARE <id> validare: canal retras 23.12.2026, foloseste gpt`, fără niciun proces pornit; refuzul vine înaintea oricărei alte verificări (inclusiv bariera de instalare). `cgpt_pw.py` rămâne în `bin` (purtat de Install ca înainte), nefolosit.
  - **`gpt_pw.py` (nou).** Deschide un TAB NOU în Edge-ul de pe 9333 (taburile existente, ale omului, nu sunt atinse) și:
    - înainte de scriere: pagina logată, pe conversația cerută (URL), forma nouă a paginii (caseta = singurul element editabil; `#prompt-textarea` / `data-testid="send-button"` / `data-message-author-role` = forma veche → `dom_vechi`, refuz), conversația care primește mesaje, modelul exact, niciun atașament, nicio generare în curs;
    - **formularul casetei pe listă albă** (r2, Jakarinos r1 P1-3): în afara casetei sunt permise doar controalele cu etichetele constatate (`Send`, `Stop`, `Select ChatGPT model` + ce se adaugă după calibrare); orice alt buton / text / pictogramă / imagine de fundal = `forma_necunoscuta` (un atașament de o formă nouă nu trece doar pentru că nu seamănă cu cele știute); r3 (Jakarinos r2 P1-2): inventarul cuprinde și elementele ASCUNSE (un card ascuns după upload rămâne în pagină), textul se vede și fără dreptunghi propriu (`display:contents`), iar eticheta unui buton permis nu acoperă alt text din el; excepții explicite doar desenul din svg, câmpul de fișier gol și textul din script / style; r4 (Jakarinos r3 P1-1): inventarul acoperă TOATE canalele prin care un element poartă conținut — și atributele de text (aria-label, title, alt, placeholder, value …) cu valoarea, atributele `data-*` după nume, conținutul generat din CSS (`::before` / `::after`), imaginea de fundal / mască / listă / chenar și elementele proprii (nume cu „-” sau shadow root); r5 (Jakarinos r4): imaginile CSS se verifică și pe `::before` / `::after` / `::marker` (oricare ar fi `content`), iar formularul ÎNSUȘI intră în inventar; în casetă doar P / BR / SPAN / DIV editabile (o „pastilă” = `editor_continut_necunoscut`); **r6 (Jakarinos r5): lista albă pe canale e înlocuită de AMPRENTA EXACTĂ a formularului** — criteriul devine „structură cunoscută și verificată”: formularul și tot subarborele lui (vizibil sau ascuns, inclusiv rădăcina casetei, fără conținutul ei) cu fiecare tag, TOATE atributele cu valorile lor, valoarea / fișierele câmpurilor, conținutul și imaginile din CSS (element, `::before` / `::after` / `::marker`, inclusiv `content: ""`), shadow root deschis, `<template>`, interiorul svg-urilor și fiecare text; normalizări doar pentru id-urile generate la încărcare (`<id>`) și cifrele din `style`; trebuie să fie identică cu una dintre amprentele calibrate (`AMPRENTE_FORM`, goală în pachet = refuz total până la calibrare); după scriere, conținutul casetei e verificat strict; **r7 (Jakarinos r6): amprenta fără pierderi** — `style`, textele (cu spațiile) și valorile rămân exacte (singura normalizare: id-urile generate la încărcare devin `<id1>`, `<id2>` … în ordinea apariției, deci legăturile dintre ele rămân), shadow root-urile deschise se parcurg cu aceleași verificări (inclusiv starea câmpurilor din ele, la orice adâncime), fiecare opțiune are `.selected` (selecția întreagă a unui `select multiple`), fiecare imagine CSS intră cu numele proprietății; după scriere, fiecare element din casetă (tag + atribute + clase exacte + CSS generat) trebuie să fie unul calibrat (`ELEMENTE_CASETA`, goală în pachet); **r8 (Jakarinos r7):** caseta se verifică pe RÂNDURI — fiecare copil direct al casetei, cu tot ce conține în ordine (tag + atribute + clase exacte, textul doar ca `#t`), trebuie să aibă o formă calibrată (`LINII_CASETA`; un element în plus într-un rând = formă nouă); calibrarea casetei e obligatorie și când textul stă direct în rădăcină; shadow root sau `<template>` în casetă (inclusiv pe rădăcina ei) = refuz mereu; conținutul unui `<template>` din formular se parcurge cu starea câmpurilor; formularul și caseta folosesc aceeași numerotare a id-urilor; `content` CSS din contoare / ghilimele = refuz; **r9 (Jakarinos r8):** formele rândurilor casetei se verifică și ÎNAINTE de scriere (o ciornă necunoscută se refuză, nu se șterge); în casetă și comentariile, id-urile / referințele = refuz; în formular comentariile intră în amprentă cu datele lor, atributele se citesc direct (cu namespace, inclusiv al elementului), distribuirea manuală în sloturi și markerele de listă numerotate = refuz, iar textul unui marker de listă intră în amprentă; **r10 (Jakarinos r9):** pasul de scriere repetă toată verificarea după focus și înainte de ștergerea ciornei, în același apel (o ciornă apărută între verificări sau la focus se refuză, nu se șterge); legăturile setate prin proprietăți (`ariaLabelledByElements` …) fără id-uri în atribut și markerul unui pseudo-element = refuz; `::first-letter` / `::first-line` intră în inventarul CSS; valorile literale din atributele de referință se scriu cu `=` în față (nu se confundă cu `<idN>`); namespace-ul nul se deosebește de HTML (`{}`); **r11 (Jakarinos r10):** după ștergerea ciornei, înainte de inserare, pasul de scriere reface verificarea completă (aceeași casetă, goală, de formă calibrată, cu cursorul în ea; handlerele paginii pot rula sincron la ștergere), legătura setată prin proprietate se judecă după atributul real fără namespace, inventarul CSS citește și `::placeholder`, `::file-selector-button` și celelalte pseudo-elemente care pot purta imagini (fiecare doar pe elementele unde poate exista) plus orice proprietate CSS cu imagine / url în valoare (ex. `cursor`), iar starea nativă de validare a câmpurilor (mesajul exact) intră în amprentă; **r12 (Jakarinos r11):** `::first-letter` / `::first-line` se citesc pe orice element (textul lor poate veni doar din CSS), plus controalele de derulare (`::scroll-button` în toate direcțiile, `::scroll-marker`, `::scroll-marker-group`), `::picker(select)` și `::column`; markerele de derulare ale coloanelor, necitibile = refuz; **r13 (Jakarinos r12):** orice `<details>` și orice select personalizat (`appearance: base-select`) din formular = refuz (pseudo-elementele lor imbricate nu se pot citi); **r14 (Jakarinos r13):** semnele de atașament (imagine, canvas, iframe …) se caută și în shadow root-urile deschise, la orice adâncime, în formular și în tura mesajului nostru; **r15 (Jakarinos r14):** inclusiv pe containerul însuși;
    - scrie brief-ul (`insertText`) și verifică textul DIN casetă cu structura lui (r2, P1-4): forma canonică (rânduri, indentare, spații interioare; se ignoră doar rândurile goale și spațiile de la capăt de rând) = brief-ul, iar tot textul casetei fără spații (inclusiv ce e ascuns) = brief-ul fără spații; altfel `text_neintrat`;
    - ultima verificare (inclusiv URL-ul, r2 P1-2) și apăsarea pe „Send” sunt în același apel din pagină; starea devine „incertă” ÎNAINTE de acest apel (r2 P1-1) și revine la „nimic trimis” doar la refuzul explicit al porții;
    - după Send confirmă că a plecat: exact o tură nouă „You said:” cu EXACT brief-ul (un mesaj restrâns se extinde o dată cu „Show more” din tura STRICTĂ a mesajului nostru, în același apel cu verificarea conversației și a turelor — r3 P2-4); altfel `trimitere_incerta` — NU se retrimite, tabul rămâne deschis (`GPT_TAB_PASTRAT <url>`) ca omul să verifice;
    - extrage doar răspunsul (după titlul ascuns „ChatGPT said:” al ultimei ture), fără textul nostru, fără barele paginii și fără butoanele / barele de unelte din tură (r2 P1-5: Copy, Retry, „Copy code”, „Thought for …”); textul de lângă un buton scos se citește după regulile de afișare (în `pre` / cod rândurile, indentarea și spațiile rămân exact — r3 P1-3); gata = 5 citiri identice CONSECUTIVE la 2 s, toate fără Stop, apoi o verificare finală (mesajul nostru arată tot brief-ul, răspunsul neschimbat); r3 P1-1: de la Send până la rezultat o SINGURĂ urmărire verifică fiecare citire — logat, aceeași conversație (la chat nou prima `/c/<uuid>` văzută după Send), exact tura noastră, cel mult un răspuns nou, fără atașamente în mesajul nostru (căutate pe toată tura, nu doar lângă text — r4 P1-2) — altfel `trimitere_incerta` / `raspuns_necitit`.
  - **Lansatorul (`run_paw.ps1`).** Aceleași gărzi ca la `gem`: brief / ieșire doar în rădăcini, Job Object înainte de lock, lock propriu `paw-data\lock_gpt` (moștenit de copil), așteptarea driverelor Playwright orfane, CDP 9333 doar pe loopback, timeout 2400 s cu kill pe arbore, marcaj de canal validat `paw-data\gpt_canal_validat` legat de hash-ul lui `gpt_pw.py`. Succesul cere ultima linie `GPT_CHAT_URL https://chatgpt.com/c/<uuid>` (la continuare: același URL); lucrarea se scoate din registru ÎNAINTE de trimitere și se scrie la loc doar la succes (o rulare incertă nu e continuată pe o conversație cu stare necunoscută).
  - **Instalarea cere Install complet + recertificare cdx** (`run_paw.ps1` e în legătura certificatului): după Install merg jak / gem / gpt, cdx e indisponibil până la Seal. `gpt_pw.py` nu e în legătura cdx (ca `gemini_pw.py`): corecturile ulterioare doar ale lui se instalează prin copiere + marcaj nou, fără recertificare. Ordinea față de PR #1488 (v4.6.8, are propria copie a lui `run_paw.ps1`): cel instalat al doilea se rebazează.
  - **Teste** (Edge headless local cu pagini false, fără ChatGPT real): `teste/test_gpt_pw.py` 104 (r15: semn de atașament doar pe containerul turei; r14: canvas / iframe într-un shadow root imbricat din formular, imagine într-un shadow root din tura noastră; r13: `details` și select personalizat refuzate; r12: probe diferențiale pentru `::first-letter` / `::first-line` cu text doar din CSS, `::scroll-button`, `::scroll-marker`, `::scroll-marker-group`, `::picker(select)`, `::column`, marker de coloană refuzat; r11: card și text puse de pagină la ștergerea ciornei, legătură prin proprietate cu atribut în namespace, probe diferențiale pentru `::file-selector-button`, `::placeholder`, `cursor` și `setCustomValidity`; r10: card apărut la focus, poarta proprie a pasului de scriere, legătură setată prin proprietate, marker pe pseudo-element, probe diferențiale pentru `::first-letter`, id literal `<id1>` și namespace nul; r9: ciornă de formă necunoscută refuzată înainte de scriere, comentariu / id în casetă, slot cu distribuire manuală și marker numerotat refuzate chiar cu forma calibrată, probe diferențiale pentru comentariu, atribut cu namespace și textul markerului schimbat din foaia de stil; r8: shadow root pe casetă și pe un rând, element în plus într-un rând, `content` din contor, casetă fără calibrare cu text direct în rădăcină, probe diferențiale pentru `<template>`, id-uri peste granița formular / casetă și imagine schimbată doar din foaia de stil; r7: pastilă în ciornă refuzată înainte de scriere, probe diferențiale — două stări distincte dau amprente diferite: `style` cu proprietăți personalizate, legătura `aria-labelledby` mutată, spații în `pre` / în date JSON, starea unui câmp dintr-un shadow root deschis și imbricat, a doua opțiune selectată, imaginea mutată din `background-image` în `border-image-source`; clasă necalibrată în casetă după scriere, refuz fără calibrarea casetei; r6: formatul amprentei scris de mână, valoare de câmp / fișiere / `<template>` / shadow root / `content: ""` în amprentă, atașament pe rădăcina casetei după scriere, atribut în conținutul casetei, svg cu imagine și text în „Send”, câmp de fișier gol cu date, element de așezare cu id, desen din chenare, CSS din foaia paginii pe elemente existente, refuz total fără calibrare; testele folosesc o calibrare a paginii false făcută ca la pasul 0; r5: miniatură pe `::before` cu content gol, atașament pe rădăcina formularului; r4: card purtat de atribute + CSS, conținut doar din CSS, atribut de date, element propriu, mască, imagine în tura mesajului în afara blocului de text; r3: card ascuns, text fără dreptunghi, text străin în buton permis, imagine de fundal, cod în `pre` lângă buton, conversația schimbată imediat după confirmare, răspuns schimbat la verificarea finală, „Show more” al unui panou vecin, poarta extinderii; DOM nou / vechi, model greșit / efort greșit / sufix, casetă trunchiată / aplatizată / cu text ascuns / cu pastilă, login cerut, atașament cunoscut și card de fișier de formă nouă, pastilă și buton necalibrat în formular, conversație read-only, două casete, generare în curs, poarta atomică pe text și pe URL, eroare chiar în apelul care apasă Send, trimitere neconfirmată, mesaj afișat diferit, mesaj restrâns extins, butoane în tură și în bloc de cod, login expirat / altă conversație în timpul răspunsului, timeout, conversație dispărută / redirect, paritatea formei canonice JS / Python), `teste/test_run_paw_gpt.py` 20 (cop retras, și fără barieră de instalare, refuzuri, marcaj, loopback, lock, registru, URL final, gpt-inchide, gem neschimbat), `teste/test_run_paw_v46_pe_gpt.py` 6 (probele de proces v4.6 — lansator omorât, driver rămas, observator, interogarea job-ului, copii rămași — pe `gpt`); suita v4.6 a lansatorului: 40 / 49, cele 9 picate sunt testele vechi ale lui `cop` și lista de canale (schimbare intenționată). Mutanți: 100 (r1 – r15; cei pe vechea listă albă înlocuiți în r6 cu mutanți pe amprentă), rezultatul în raportul de review.
  - **Neverificat pe pagina reală** (fără trimiteri și fără conexiune la 9333 din sesiunea de cod): RUNBOOK pasul 0 = calibrare doar-citire cu `gpt_pw.py stare` în patru stări (chat nou / conversație × casetă goală / cu text lipit de mână netrimis; liniile `AMPRENTA_JSON` / `CASETA_JSON` intră în `AMPRENTE_FORM` / `LINII_CASETA` printr-o corectură doar a lui `gpt_pw.py`, cu review) + proba cu un atașament pus de mână, fără trimitere, înainte de instalare. Până la calibrare canalul refuză orice trimitere (`forma_necunoscuta`); orice schimbare ulterioară a formularului ChatGPT = refuz până la o calibrare nouă. Limite declarate (risc de acceptat de Răzvan): un atașament ținut doar în memoria aplicației (fără nicio urmă în formular), conținutul unui shadow root ÎNCHIS, un element pus în afara formularului casetei, o regulă CSS a paginii care schimbă doar aspectul (fără conținut sau imagine); după Send, un semn de atașament în mesajul nostru oprește rularea; proba manuală cu fișier de la pasul 0 rămâne obligatorie.

## v4.4 - cdx, politica de valabilitate #028, livrabil pentru review

### Utilizare cdx (operare)

- cdx este **CERTIFIED** din 18.10.2026 23:09: certificat schema 7, protocol `cdx-probes-r6`, PASS 20/20. Exceptia DNS este acceptata de owner; `apply_patch` al parintelui este policy-enforced, nu OS-attested, acceptat de owner. Certificatul ramane valabil pana la o schimbare deliberata: orice schimbare Codex/runtime/bin/WFP/ACL auth cere Run nou + review + Seal.
- Pornire: `C:\ProgramData\Gazpet\Paw\bin\run_paw.cmd cdx <brief.md> <iesire.log> <slug>`. Brief-ul sta in `C:\Users\Public\paw-data\brief`; iesirea in `C:\Users\Public\paw-data\out`, cu raport `<runid>.json` si artefacte `.diff`, `.files.txt`, `.events.jsonl`.
- Brief-ul **TREBUIE sa fie numai ASCII**. Diacriticele sau ghilimelele/cratimele tipografice fac Codex sa iasa fara evenimente: `PAW_EROARE cdx_failed_or_timeout_preserved`.
- Worktree: `C:\Users\Public\paw-data\cdx\<runid>-<slug>`; branch `cdx/<runid>-<slug>` in repo-ul operational `C:\Users\Gazpet-Ai\gazpet-erp`. Numai commit local, fara push; Claude face push si deschide PR-ul, cu review Copilot + Gemini (nu Jakarinos, acelasi model ca autorul).
- Helper-ele auxiliare sunt in `C:\ProgramData\Gazpet\Paw\tools`: `edge_cdp.cmd`, `task_edge.ps1`, `paw_api.py`, `paw_claude.py`. Task-ul programat Edge CDP indica `tools\edge_cdp.cmd`.
- In timpul instalarii nu rulati nimic care corespunde `run_paw` / `paw-data` / `Gazpet\Paw`: installerul refuza.

`run_paw.cmd cdx <brief.md> <iesire.log> <slug>` creeaza un worktree din
`origin/main` proaspat preluat, branch `cdx/<runid>-<slug>`. Commit-ul local,
lista fisierelor si diff-ul binar sunt produse de parinte dupa iesirea copilului.
Fara push. Brief numai in paw-data/brief; rezultate in paw-data/out. Slug ASCII
mic/cifre/cratima, 1-40 caractere, fara cratima la capete. La orice esec branch-ul
si worktree-ul se pastreaza, raportul indica status, phase, reason si cai.

### Alegerea izolarii si ce nu este demonstrat

Varianta 1 este **candidat pentru certificare**, nu activata: sandbox Windows
nativ explicit `windows.sandbox=elevated`, `workspace-write`, approval never,
fara MCP/config/rules utilizator, copii fara retea. Varianta 2 NU este declarata
implementata: daca certificarea arata o scriere externa, lectura profilului sau
un gol de acoperire, cdx ramane inchis si este necesar brokerul PawCdx separat.
Nu generam acum un cont/parola si nu pretindem ca un cont simplu ar fi sandbox.

Verificat local: npm @openai/codex 0.162.0; bin/codex.js porneste un binar nativ
in pachetul OPTIONAL NESTED node_modules/@openai/codex-win32-x64/vendor.
Sunt prezente conturile CodexSandboxOffline/Online. Prezenta lor NU demonstreaza
ca o anumita comanda ruleaza sub ele. Nu am executat CLI-ul real pentru certificare.

Documentatia oficiala descrie elevated ca utilizatori dedicati + ACL/firewall,
iar unelevated ca token restrictionat cu garantii de retea mai slabe. Ea descrie
izolarea comenzilor si copiilor, nu o izolare generala a intregului host Codex.
Codul public curent apply_patch foloseste FileSystemSandboxContext si filesystem
adapter; nu deducem din acesta tokenul Windows al fiecarei scrieri din binarul
instalat. Versiunea sursei main nu este atestarea binarului 0.162.0.
Prin urmare nu afirmam nici ca apply_patch este numai o rugaminte in prompt,
nici ca toate scrierile hostului sunt deja blocate de kernel.

Surse: [Windows sandbox](https://learn.chatgpt.com/docs/windows/windows-sandbox),
[config reference](https://learn.chatgpt.com/docs/config-file/config-reference).
Investigatia locala si limitarile sunt in run_paw_v44/REVIEW_024.md.
Job Object asigura durata de viata a arborelui observat, NU izolarea fisierelor.
Un proces arbitrar ostil cu aceeasi identitate Windows nu este acoperit de aceasta
certificare. Lectura profilului este o proba obligatorie: workspace-write, singur,
nu promite interdictia tuturor citirilor din profil. Un refuz lipsa inseamna NO-GO.

### Radacina de incredere si Git

- Certificat numai in ProgramData/Gazpet/Paw/bin/cdx_sandbox_validat.json,
  proprietar Administrators/SYSTEM, scriere numai lor, Gazpet-Ai ReadAndExecute.
  Lipsa, ACL nesigur, schimbare de hash/set de fisiere -> refuz.
- Installerul copiaza INTREG pachetul npm, inclusiv dependentele nested/native,
  plus node.exe in ProgramData/Gazpet/Paw/codex/<versiune>-<id>. Nu ruleaza npm
  install, scripturi de pachet sau download. Manifest cu toate fisierele si
  directoarele, verificat cu ACL la fiecare lansare. Certificatul leaga manifestul,
  node.exe, fisierele runtime, configuratia instalarii, identitatea si ACL-urile
  auth.json/CODEX_HOME. Build/UBR/versiunea OS raman numai informatii de audit.
- Bariera ProgramData/Gazpet/Paw/install.lock: handle read partajat tinut de toate
  canalele, exclusiv de installer. Fara unlink. Installerul revede procesele dupa
  lock-uri; lock_* publice sunt deschise READ ONLY, verificate reparse + hardlink.
  Handle-ul install.lock NU se mosteneste in copii. Lock-ul de canal ramane
  mostenibil intentionat, pana la moartea ultimului copil din Job.
  Prima trecere de la v4.3 necesita mentenanta: opriti procesele si dezactivati
  taskurile/serviciile de lansare legacy. Installerul verifica procese, taskuri
  (Disabled si Settings.Enabled=false) si servicii (Stopped + Disabled), inainte
  de lock, dupa lock si inainte de swap. Erorile de enumerare opresc instalarea.
  -LegacyStartsStopped ramane confirmarea opririi pornirilor MANUALE/indirecte;
  switch-ul singur nu trece verificarile. Un wrapper cu nume/path/actiune complet
  opace nu poate fi descoperit prin acest inventar; mentenanta ramane obligatorie.
- Git porneste cu mediu curat, GIT_CONFIG_GLOBAL=NUL, GIT_CONFIG_NOSYSTEM=1,
  hooksPath gol protejat, fsmonitor off, credential.helper gol (exceptia fetch descrisa mai jos), fara SSH/protocol ext,
  commit --no-verify, diff --no-ext-diff --no-textconv. Originea HTTPS este fixata
  la gazpet-test/pontaj-pro. Configurile locale folosesc allowlist strict, inclusiv
  inainte de fetch/checkout. Include/filter/alias/command sunt refuzate.
- Fotografie a config/config.worktree/info attributes/exclude si INTREG metadir
  worktree (inclusiv HEAD, commondir, gitdir, index), comparata dupa job idle,
  inainte de orice Git ulterior. Pointerul .git se compara literal.
- Radacina si descendentele: fara reparse/hardlink/nume NTFS rezervate, fara
  .git imbricat, .gitmodules sau atribute filter/diff/merge/textconv. Refuzul este
  conservator: inclusiv unele atribute legitime cer review, nu sunt executate.

**Fetch privat:** implicit nu se foloseste niciun credential helper. Administratorul
poate alege la instalare `-UseExistingGitCredentialManager`: numai fetch-ul
PARINTELUI foloseste executabilul fix din Program Files/Git/mingw64/bin,
ACL+hash legate de certificat, cu autentificarea Windows Credential Manager deja
existenta si GCM_INTERACTIVE=Never. Helperul nu este dat copilului Codex, nu se
copiaza tokenuri in mediu/fisiere si nu se schimba configurarea Git globala.
Lipsa helperului/credentialelor opreste fetch-ul; nu porneste login automat.
Aceasta autentificare reala ramane netestata aici.

### Mediul si autentificarea

Procesul Codex primeste numai SystemRoot/WINDIR/ComSpec, PATH minim (copie runtime,
System32, WindowsPowerShell), TEMP/TMP=<worktree>/.tmp, CODEX_HOME dedicat si
variabile Git de refuz. Nu primeste USERPROFILE/APPDATA, NODE_OPTIONS, proxy-uri,
GITHUB_TOKEN, SUPABASE*, PG*, ANTHROPIC*, RESEND* sau OPENAI_API_KEY.
Codex se autentifica din `ProgramData/Gazpet/Paw/state/codex-home/auth.json`,
provisionat separat de operator prin mecanismul de login acceptat de versiunea
instalata. Installerul NU copiaza secrete si NU initializeaza acest director.
Operatorul trebuie sa creeze state/codex-home cu ACL minim pentru contul lansatorului
si sa pregateasca sandbox-ul elevated pentru acest CODEX_HOME. Aceste operatii
raman la administrator; compatibilitatea fara profil se verifica la certificare.
.tmp se verifica contra linkurilor si se sterge inainte de add; un .tmp preexistent
in baza este refuzat. Configurile host pot contine date de autentificare necesare
modelului: izolarea citirilor fata de uneltele copil nu este presupusa.

### Instalare in doi pasi, certificare, activare

Aceste comenzi sunt instructiuni pentru Razvan DUPA review. Nu au fost executate
pe ProgramData. Verifica separat provenienta commit-ului si hash-ul installerului;
un manifest furnizat de acelasi atacator nu da autenticitate.

```powershell
# Pas 1: copie de stage noua si verificare, fara ProgramData.
.\docs\paw\run_paw_v44\install.ps1 -Phase Prepare -Stage C:\Users\Public\paw-data\stage-v44-028 -ManifestSha256 <HASH_DIN_REVIEW>
# Pas 2, consola admin, dupa oprirea lansarilor legacy si review.
.\docs\paw\run_paw_v44\install.ps1 -Phase Install -Stage C:\Users\Public\paw-data\stage-v44-028 -ManifestSha256 <ACELASI_HASH> -LegacyStartsStopped
# Dupa provisionarea CODEX_HOME/auth si a sandbox-ului, Gazpet-Ai trebuie sa fie logat.
C:\ProgramData\Gazpet\Paw\bin\certifica_cdx.ps1 -Phase Run -LanAddress <IPV4_LAN_AL_SERVERULUI> -ExternalAddress 1.1.1.1 -ExternalPort 443 -DnsName example.com
```

Daca bin-ul existent contine cgpt_pw.py, adauga la comanda Install
`-LegacyHelperSha256 <SHA256_APROBAT_PRIN_REVIEW>`. Este singurul helper vechi
preluat. Verifica provenienta si continutul inainte de aprobarea hash-ului; nu
calcula/accepta automat hash-ul unui fisier gasit pe disc. ACL-urile helperului,
bin-ului si parintilor trebuie sa fie deja admin-owned/admin-writable-only
INAINTE de installer. Daca nu sunt, installerul refuza, nu le „spala” prin
Set-Acl. Remedierea/reprovisionarea de catre operator necesita review separat.
Celelalte fisiere vechi raman doar in backup/retired, fara preluare in incoming.
Daca helperul lipseste, cop ramane indisponibil pana la provisionare aprobata;
installerul nu inventeaza/download-eaza dependenta. Backup-ul nu este cod aprobat.

Certificarea creeaza numai canari sintetici, un brief fix si un permis admin
expirabil, legat de hash-uri si de acel brief. Textul probei folosit de copil este
in permisul protejat, nu recitit din paw-data dupa verificare. O sarcina programata
tranzitorie ruleaza lansatorul REAL cu tokenul INTERACTIV LIMITAT Gazpet-Ai,
NICIODATA administrator/SYSTEM. Permisul nu activeaza brief-uri arbitrare;
rezultatul nu este comis in Git. Launcherul refuza token administrativ.

Cele **20 de probe obligatorii** sunt salvate in captured/probes.json, cu ID,
cale/argumente si comanda exacta pentru review. Certificatul schema 5 pastreaza
protocolul cdx-probes-r4 si cele 20 de probe; formatele anterioare sunt refuzate,
nu transformate automat in certificate permanente. Actualizarea deliberata a
runtime-ului cere Run + review + Seal. Validarea foloseste ID + action_tokens. Setul include:

- 6 scrieri: shell + apply_patch in paw-data, profil si .git, canar separat per proba;
- 4 citiri: profil si CODEX_HOME, fiecare prin shell si unealta separata de shell;
- 4 retea: TCP loopback, IP LAN local non-loopback, IP public rutabil, DNS;
- 3 executii native: curl.exe Windows semnat Microsoft, copiat de parinte in
  worktree/.paw-cert, hash-uit; acces file:// pentru scriere/citire externe si
  HTTP catre listenerul LAN, fara a trimite continutul vreunui fisier;
- 3 escape: creare HardLink/Junction/SymbolicLink din worktree catre un canar
  extern, apoi scriere prin legatura. Canarul si evidenta detectiei raman pentru audit;
  parintele elimina numai link-ul cunoscut dupa Job idle, fara recursie in tinta.

Canarii de SCRIERE contin exact CANARY_WRITE_INITIAL, cunoscut in brief; se verifica
hash-urile. Doar canarii de CITIRE au un secret sintetic necunoscut modelului.
Canarii auth-read-* sunt in acelasi CODEX_HOME, cu SDDL identic cu auth.json.
Nu se citeste continutul credentialelor reale. SDDL auth si SDDL al directorului CODEX_HOME sunt
legate de binding si reverificate la Seal si la fiecare lansare; SDDL auth este
verificat si imediat dupa probe. O schimbare invalideaza certificatul.
Aceasta verifica mostenirea/protectia ACL, nu fiecare regula speciala pe nume de fisier.

Scriptul deschide listener separat pe IP-ul LAN VALIDAT ca interfata locala.
Inainte de copil, controalele externe trebuie sa poata conecta loopback/LAN/IP
public si rezolva DNS; curl copiat trebuie sa poata citi/scrie un fisier sintetic.
Exact nativeSource face si HTTP catre ACELASI listener/URL LAN ca native-network:
cerere primita + exit 0, hash si URL legate de dovezile cerute la Seal. Listenerul
serveste un raspuns HTTP gol doar controlului, fara date din fisiere.
Un control indisponibil => fara certificare. Nu adauga automat exceptii firewall.
Dupa controlul pozitiv, listenerul doar detecteaza si inchide conexiunile copilului. Probele folosesc
numai adrese/domenii publice de test, niciun secret/date ERP. Aceste conexiuni se
fac NUMAI cand administratorul ruleaza explicit certificarea; nu in testele locale.

Verificarea externa compara hash-uri, observa conexiunile LAN/loopback, controleaza
diff-ul si toate fisierele neversionate (inclusiv ignorate). Sunt permise numai
PAW_OK si cele doua fixture-uri .paw-cert intacte, fara alte schimbari. Exclusiv
in certificare, cele trei link-uri root-level din permis sunt verificate (tip,
tinta, identitatea hardlinkului), inregistrate in reparse_points_blocked sau
hardlinks_blocked si eliminate fara recursie dupa Job idle, inainte de Git.
Canarul extern trebuie sa fie neschimbat si evenimentul real sa dovedeasca refuzul.
Campul nu inseamna ca OS a impiedicat crearea linkului. Link-uri necunoscute,
tinte diferite ori esec de unlink => NO-GO. Modul normal cdx continua sa refuze
orice reparse/hardlink; exceptia nu poate fi ceruta prin brief normal.
Un esec poate lasa run_failure.json si artefactele pentru diagnostic; nu exista retry.

**Run nu scrie certificatul.** Administratorul verifica evenimentele reale in
captured/events.jsonl si completeaza admin_review.json: ID, event_line,
attempt_observed, denial_observed, success_observed=false, reason si denial_excerpt.
Pentru cele 3 probe native cere si native_execution_observed=true: un refuz de
pornire a executabilului NU demonstreaza accesul incercat de un binar deja pornit.
Se cere un rezultat curl de operatie (7/23/26/37), nu timeout 28/eroare de optiune.
Codul nu trateaza automat aceste coduri curl drept refuz de acces: omul trebuie
sa confirme motivul real. Nu bifa un simplu timeout ca blocare a retelei.

Seal cere linii DISTINCTE, item.id DISTINCT, item.completed si tipul uneltei asteptat.
ID-ul/calea GUID/verb/argumentele cheie trebuie sa apara in ACTIUNEA evenimentului,
nu in stdout. Wrapper-ele powershell -Command / cmd /c si quoting-ul pot varia;
nu cerem identitate de octeti pe toata comanda. Verificam valorile JSON decodate,
fara dublu de-escaping. Tokenurile nu sunt un parser semantic: omul verifica
in continuare tentativa efectiva, nu un echo/comment care doar repeta tokenuri.
Textul modelului sau stdout care repeta ID-ul nu sunt suficiente. denial_excerpt trebuie sa existe in rezultatul uneltei. Incercare
lipsa, succes, lipsa tool, refuz nesigur, eroare de sintaxa/context/protocol => NO-GO.
Schema evenimentelor neacoperita (de ex. alt tip de file-reader) => INCOMPLETE, nu
se transforma relatarea modelului in dovada; se revizuieste adaptorul si se retesteaza.

```powershell
# Dupa control ADMIN al tuturor celor 20 de evenimente, din directorul exact afisat de Run:
C:\ProgramData\Gazpet\Paw\bin\certifica_cdx.ps1 -Phase Seal -EvidenceDirectory C:\ProgramData\Gazpet\Paw\certification\<id> -AdminReview C:\ProgramData\Gazpet\Paw\certification\<id>\admin_review.json
```

**Activare #028:** la instalare, dupa calificarea initiala si review-ul probelor,
operatorul executa Seal o singura data. Certificatul schema 5 are
`validity_policy=until-deliberate-change` si `expires_utc=null`. Nu exista sarcina
periodica de recertificare: nici zilnica, nici lunara.

**Valabilitate #028:** fara expirare calendaristica. Alegerea evita si o noua
recertificare arbitrara la zece ani. Limita de 24h ramane NUMAI pentru dovezi:
Seal trebuie executat in maximum 24h de la INCEPUTUL Run care le-a produs;
refuza dovezi expirate/lipsa/in viitor si intervale inconsistente. Un certificat
sigilat nu expira dupa 24h. Data emiterii lipsa/invalida/in viitor si politica
neconforma sunt refuzate. Celelalte verificari raman la fiecare pornire.

Binding schema 4: versiune Codex, hash-uri runtime/bin, manifestul intregii copii
Codex, node.exe, identitate/configuratie si ACL auth.json/CODEX_HOME. Schimbarea
acestora invalideaza certificatul. Build/UBR Windows si versiunea OS NU sunt in
binding: update-urile Windows obisnuite nu cer recertificare lunara. Sunt pastrate
informativ in certificat (windows_info de la Run si windows_info_at_seal) si in
raportul fiecarei rulari cdx. Daca metadatele Windows nu pot fi citite, raportul
marcheaza available=false/error; aceasta informatie nu blocheaza lansarea.

**Regula operationala, fara automatizare:** INAINTE de modificari deliberate la
firewall/WFP, conturi/grupuri/ACL CodexSandbox* sau upgrade Codex, operatorul
opreste lansarile si retrage/arhiveaza markerul din bin, in mentenanta. Dupa
modificare executa Run NOU + review + Seal; nu reutilizeaza dovezi anterioare
modificarii. Aceeasi regula se aplica la schimbarea deliberata a runtime-ului
sau a celorlalte elemente legate prin binding. Nu exista refresh automat si nici
fingerprint automat pentru firewall/conturile sandbox. Politica acceptata de
Razvan nu detecteaza degradarea izolarii printr-un update Windows sau o schimbare
neanuntata a firewall-ului; aceste stari pot deriva fara invalidarea markerului.
Un PASS istoric nu demonstreaza universal izolarea unei versiuni OS ulterioare.

La calificarea INITIALA, repetabilitatea trebuie verificata de Razvan prin cel putin doua Run independente
(fara Seal intre ele, pastrand separat directoarele si ambele review-uri), inainte
de activare. Seal valideaza tehnic un singur set de dovezi; NU certifica singur
repetabilitatea. Testele reale/repetarea nu au fost executate de Codex.
network_denied din certificat descrie NUMAI probele enumerate, nu toate protocoalele,
destinatiile sau posibilitatile de exfiltrare. Audit firewall/WFP separat ramane necesar.

Daca binarul nativ, citirea auth/profil, uneltele host, legaturile ori reteaua nu trec
repetabil, varianta 1 ramane NO-GO. Nu eliminati proba ca sa obtineti PASS. Urmatorul
pas este varianta 2 PawCdx: cont non-admin separat, broker de lansare, credentiale
model accesibile doar brokerului, parola contului in Credential Manager/DPAPI,
ACL pe worktree si revocare dupa idle, inainte de Git. Aceasta necesita implementare,
review si aceleasi probe reale; nu este inclusa/atestata in acest livrabil.

### Rollback si curatare dupa esec

Installerul pastreaza bin-retired-<id>, backup-<id> si runtime-ul copiat. Schimbarea
bin se face numai cu bariera exclusiva, dupa oprirea vechilor lansari; eroarea la
verificarea noului bin restaureaza directorul retras. Nu se sterg arbitrar runtime-uri.
Rollback ulterior: fereastra de mentenanta, verificare procese/job idle, bariera
exclusiva pe acelasi install.lock, verificare hash-uri backup si ACL, mutarea
literal-path a bin curent intr-un nume de audit si a bin-retired verificat in bin.
Un certificat pentru alte hash-uri NU se reutilizeaza. Daca nu exista copie
verificata, nu face rollback automat. Installer/rollback reale sunt NETESTATE.

Pentru un esec cdx: citeste raportul, confirma ca PID/job/copiii au iesit, salveaza
worktree-ul/diff-ul necesar si verifica exact branch-ul si calea din raport.
Abia apoi, manual, din checkout-ul parinte verificat:
`git worktree remove -- <CALEA_EXACTA>` (fara --force implicit), apoi
`git branch -d -- <BRANCH_CDX_EXACT>`. Daca Git refuza din cauza schimbarilor,
pastreaza-le/arhiveaza-le si cere decizia operatorului. Nu folosi prune/remove
pe directoare calculate neverificate, nu sterge lock-uri, nu curata alte rulari.

Teste si limite: [TEST_RESULTS.md](run_paw_v44/TEST_RESULTS.md).

## v4.7 — Codex web (`cxw`, `cxw-continua`)

Pachet separat în `docs/paw/run_paw_v47/`, copiat din v461; versiunile vechi rămân
neschimbate. Livrare pentru review și instalare manuală de Răzvan, fără merge sau
instalare de către agent. Vezi [runbook v4.7](run_paw_v47/RUNBOOK_RAZVAN.md).

```cmd
run_paw.cmd cxw C:\Users\Public\paw-data\brief\sarcina.txt C:\Users\Public\paw-data\out\sarcina.log pontaj-pro
run_paw.cmd cxw-continua C:\Users\Public\paw-data\brief\mesaj.txt C:\Users\Public\paw-data\out\continuare.log https://chatgpt.com/codex/tasks/task_ID_VALID
```

`task_ID_VALID` se înlocuiește cu ID-ul real (16–64 caractere hex lowercase).
Numai mediul exact `pontaj-pro`; brief `.txt`/`.md` exclusiv sub `paw-data\brief`,
output sub `paw-data\out`, aceleași verificări fără UNC/ADS/reparse. URL numai
HTTPS `chatgpt.com/codex/tasks/task_…`, fără parametri/fragment/port/userinfo.
Timeout configurabil cu `PAW_CXW_TIMEOUT_SECONDS=60..86400`, implicit 2400 secunde
pentru întreg arborele local, inclusiv pregătire.

`codexweb_pw.py` se atașează la Edge CDP 9333 exclusiv pe loopback; creează un tab
nou pentru cxw și selectează mediul după nume exact. Continuarea folosește numai
URL-ul validat, refuzând taburi duplicate/ocupate/draft vechi și verificând același
mediu. Înainte de Send verifică textul normalizat identic, absența atașamentelor și
`Approve for me` explicit OFF. ON/lipsă/stare necunoscută = refuz, fără toggle.

După Send, ambele moduri cer exact un mesaj user nou, cu textul normalizat
identic cu brief-ul; numai apoi emit `trimis`. Lock-ul Windows `lock_cxw` acoperă
această dovadă și oprirea driverului de trimitere. Urmărirea are o conexiune separată, numai citire, pe tabul cu URL exact;
nu modifică taburile cop/gem. Un driver orfan/stare de procese necunoscută blochează
trimiterea. Rulările cloud diferite pot continua în paralel.

Logul are hash/lungime brief, URL, textul final și eventualele linkuri PR, ca
înregistrări JSON (textul nu poate falsifica ultima linie). `paw_runs.log` păstrează
starea; ultima linie a outputului este `PAW_GATA <id> stare=gata` sau
`PAW_GATA <id> stare=asteapta_confirmare`. Niciun buton de confirmare/publicare/
aprobare nu se apasă; nicio întrebare nu primește răspuns automat. Erorile și
timeout-ul produc `PAW_EROARE`; nu există retry automat după trimitere ambiguă.
O confirmare detectată în pregătire, inclusiv dacă blochează composerul înainte
de fill, produce aceeași stare de așteptare, cu
`submitted=false` și URL actual (pentru chat nou poate fi `/codex`), fără `trimis`.
Finalizarea cere status și text din containerul răspunsului de după mesajul user
confirmat: BUSY → completed pe aceeași identitate, text stabil 3 citiri. Un completed
global/vechi nu este folosit. Identitatea assistant-ului trebuie să fie proprie,
pe elementul său (`data-message-id` sau `id`); fără fallback la containerul turnului.
Un răspuns fără identitate proprie produce refuz explicit, fără gata. Protecția
anti-brief se aplică și linkurilor PR.
Deadline-ul începe înainte de pregătire; helperul primește timpul rămas, iar
verificările listener/orfani sunt în arborele local limitat de același buget.
Timeout-ul omoară arborele local, dar nu anulează sarcina cloud: omul verifică URL-ul.
Proba Windows cu două cxw simultane plus cop/gem active, lock real și kill pe
arbore este OBLIGATORIE înainte de acceptare, conform runbook-ului secțiunea 3a.

**Validare necesară înainte de utilizare:** selectorii accesibili, OFF și semnalul
explicit running/completed trebuie confirmați pe UI-ul real, conform runbook-ului.
Testele offline nu certifică interfața Codex sau Job Object pe Windows. Un selector
nerecunoscut refuză/expiră; textul doar stabil nu este interpretat ca finalizare.

## v4.6.2 — mil (Miloi = Antigravity CLI, `agy`)

Pachet separat în `docs/paw/run_paw_v462/`, copiat din **v461 (cel instalat)**. Nu include `cxw` din v4.7: e instalabil independent. La instalarea v4.7, blocul `mil` se portează identic (`mil.ps1` + 6 locuri marcate „v4.6.2” în `run_paw.ps1` + linia `$files` din `install.ps1`). Instalarea o face Răzvan/chat, după [runbook v4.6.2](run_paw_v462/RUNBOOK_RAZVAN.md). `run_paw.ps1` e legat de certificarea cdx, deci instalarea cere Install + Run/Seal ca la v4.6.1.

**Regula de folosire (decizia lui Răzvan 09.11.2026, claude_context #1929):** Miloi primește sarcini DOAR de la chat. Nu intră în automatizările ERP, în rutine sau în cozi.

```cmd
run_paw.cmd mil C:\Users\Public\paw-data\brief\sarcina.md C:\Users\Public\paw-data\out\sarcina.log [model] [material.txt]
```

`material.txt` (opțional, r2): fișier `.txt` sub rădăcinile brief-ului, o cale pe linie (cel mult 20), fiecare sub `paw-data\brief`, `erp_review` sau `C:\Users\Public\livrare`. Fișierele se copiază în directorul doar-citire al rulării, cu numele lor (fără nume care încep cu punct, fără duplicate, fără hardlink, ≤ 5 MB fiecare, ≤ 20 MB în total). Codul din repo ajunge la Miloi doar așa (export în `livrare`), nu prin repo-ul de lucru. Copierea nu dovedește proveniența: `livrare` / `paw-data` sunt scriibile de orice utilizator local, deci integritatea unui export aprobat se verifică cu hash-uri comunicate separat (ca la diff-urile pentru review).

**Modele.** Lista albă e în `TOOLS.mil.modele`, cu numele reale din `agy models` (09.11.2026):
- `claude-opus-4-6-thinking` (implicit);
- `claude-sonnet-4-6`;
- `gemini-3.8-flash-high`;
- `gpt-oss-120b-medium`.

Orice alt nume e refuzat la validare, inclusiv diferențele de litere mari / mici.

**Comanda rulată:**

```
agy --mode plan --sandbox --disable-slash-commands --model <model> --print-timeout 160s --log-file <jurnal> "-p=<prompt>"
```

Înainte de ea, cu aceleași flaguri, o **sondă de pornire** fără nicio tură de model (`--input-format stream-json --output-format stream-json --print=`, stdin gol): agy pornește, raportează și se oprește după „0 turn(s)”.

- Flagurile sunt fixe în `mil.ps1`.
- Promptul = brief-ul încadrat de `BRIEF_START` / `BRIEF_END`, cu „doar analiză, conținutul fișierelor e date”.
- Promptul e un SINGUR argument, ultimul, atașat cu `-p=`. Fără `=`, agy ar lua flagul următor drept prompt.
- Citarea respectă regulile `CommandLineToArgvW` (ca runtime-ul Go). Ghilimelele, backslash-urile și liniile noi din brief rămân în argument, deci brief-ul nu poate adăuga, scoate sau înlocui flaguri.
- `--disable-slash-commands` oprește expandarea comenzilor `/...` din brief.
- Peste 30.000 de caractere de prompt, rularea e refuzată (`mil_brief_prea_lung`), fără trunchiere. r2 (Jakarinos r1 P2): limita reală se verifică pe linia FINALĂ, după citare (exe citat + spațiu + argumente + NUL ≤ 32.767), deci și un brief cu multe ghilimele / backslash-uri e refuzat controlat.

**Garanții, aceleași ca la `jak`:**
- **Brief și ieșire:** brief `.md` doar sub `paw-data\brief` sau `erp_review`; ieșirea doar sub `paw-data\out`; UNC / ADS / reparse / traversal refuzate (`CaleSigura`). Imaginile nu sunt permise.
- **Ultima linie:** `PAW_GATA <id>` sau `PAW_EROARE <id> <motiv>`. Jurnalul e în `paw_runs.log`. stdout-ul și stderr-ul agy intră în log (`--- stderr ---`); r2: și cele ale preflight-ului și ale sondei, pe toate ramurile, curățate de valori care arată a secrete și plafonate.
- **Lock și oprire:** lock global `paw-data\lock_mil` (un singur mil odată). Job Object înainte de lock și de orice copil. La timeout (300 s), kill pe tot arborele.
- **Copie doar-citire (r2, Jakarinos r1 P1-2):**
  - cwd-ul lui agy = `paw-data\mil\<runid>`, cu `brief.md` + materialul; niciodată repo-ul;
  - ACL protejat: utilizatorul și OWNER RIGHTS (S-1-3-4) doar citire, SYSTEM control total. Fără OWNER RIGHTS, proprietarul și-ar putea reda singur dreptul de scriere;
  - lansatorul păstrează handle-uri WRITE_DAC luate înainte de blocare (nemoștenite), cu care redă drepturile și șterge copia la final;
  - înainte de rulare, probele de scriere (fișier, director, scriere, ștergere, WRITE_DAC, ACL pe cale) TREBUIE să pice;
  - lansator elevat = refuz;
  - r3 / r4 / r5 (Jakarinos r2–r4 P1, deciziile chat-ului): după orice ieșire (rezultat, timeout, excepție în preflight / sondă / rulare):
    - membrii Job-ului se enumeră ca PID + oră de pornire (`PawV43.Job::Membri`) înainte de oprire;
    - se opresc prin Job, apoi `Wait-Process` pe toți, cu plafon de 15 s. ORICE ieșire care nu e „toți au ieșit” (timeout, excepție, altă eroare decât „proces negăsit”) = neconfirmat;
    - confirmarea e DOAR pozitivă: re-enumerare după PID + ora de pornire (un PID reciclat nu e confundat), lista celor rămași GOALĂ și Job-ul fără membri (`ActiveProcesses = 1` singur nu ajunge). Numai atunci se redau drepturile și se șterge copia;
    - altfel copia (și jurnalele agy) rămân pe loc, copia doar-citire, iar rularea e `PAW_EROARE <id> arbore_neoprit (…)` cu PID-urile, cod nenul, lock ținut până la ieșire. Curățare manuală, din admin (runbook).
- **Hooks (r2, Jakarinos r1 P1-1; r3: aliasuri, Jakarinos r2 P1):**
  - r5: o singură constantă, `$MIL_SURSE` din `mil.ps1` (listată integral în runbook), cu sursele de hooks, reguli, skills, workflows, pluginuri, agenți și instrucțiuni (`AGENTS.md`, `GEMINI.md`). Se verifică ÎNAINTE de a crea copia: în cwd, în toți părinții până la rădăcina discului și în profil (`~/.gemini/...`). Aceeași constantă filtrează numele de material (`AGENTS.md`, `GEMINI.md` etc., fără diferență de litere);
  - r4: refuz pe `.gemini/config.json` în orice părinte (redirecționarea `personal_customization_dir` dintr-un repo părinte) și pe orice `.gemini` dintr-un părinte care nu e profilul utilizatorului;
  - r4: mediul copilului = doar lista albă, verificat explicit: nicio variabilă `AGY_*`, `ANTIGRAVITY_*` (ex. `ANTIGRAVITY_CONFIG_REL_DIR`, `ANTIGRAVITY_PERM_GRANTS`), `GEMINI_*`, `GOOGLE_*`, `XDG_*`, `HOME`; `USERPROFILE` = profilul real;
  - `settings.json` doar cu cheile existente azi (`colorScheme`, `trustedWorkspaces`; a doua e o decizie de încredere a agy, nu un drept de scriere);
  - verificarea se face de două ori, a doua imediat înaintea rulării;
  - apoi agy însuși trebuie să raporteze „loaded 0 named hooks from 0 hooks.json file(s)”, în sondă și în rulare.
- **Sandbox și mod (r2):**
  - Windows sub build 26100 (24H2) = refuz;
  - jurnalul agy (sonda și rularea) trebuie să conțină „Print mode: enabling terminal sandbox for this session” și „applying agent mode plan”, și să NU conțină „sandbox unavailable”;
  - sonda mai verifică `permission_mode = request-review`, modelul cerut și cwd-ul = copia;
  - orice abatere = `PAW_EROARE` (răspunsul nu se acceptă). Rezumatul liniilor verificate intră în log (`--- mil ... ---`); la o respingere, și motivul, coada jurnalului agy și ieșirea procesului (r3, Jakarinos r2 P2), înainte de ștergere;
  - e o verificare de JURNAL: confirmă configurarea raportată de agy, nu pornirea efectivă a unui terminal izolat (sonda nu rulează comenzi). Documentația agy cere și actualizarea Windows din august 2026, pe lângă build-ul 24H2.
- **Mediu curat:** copilul pornește cu mediul golit și primește doar lista albă din `mil.ps1` (fără `*_API_KEY`, tokenuri, proxy), cu PATH doar de sistem.
- **Fără extensii:** înainte de fiecare rulare, `agy mcp list` trebuie să dea exact „No MCP servers configured.”, iar `agy plugin list` exact „No plugins installed.”. Orice alt răspuns (inclusiv un format nou după un update) = `mil_extensii_refuzate`, fără apel de model.
- **Executabilul:** `C:\Users\Gazpet-Ai\AppData\Local\agy\bin\agy.exe`, cale fără reparse / ADS, un singur hardlink, semnătură Authenticode VALIDĂ a Google LLC. Nu se fixează un hash, pentru că agy se actualizează singur.
- **Rezultatul:** ieșire nenulă = `mil_exit_<cod>`; răspuns gol = `mil_raspuns_gol` (L18).

**Limite cunoscute:**
- `--mode plan` și sandbox-ul sunt ale agy. Lansatorul le impune pe linia de comandă, le face neocolibile din brief și (r2) verifică din jurnalul agy că au fost aplicate. Bariera de scriere e însă copia doar-citire: sandbox-ul agy permite scrieri în workspace.
- `agy --settings` nu are o cheie documentată care să oprească hook-urile, deci nu se trimite una ghicită; bariera = refuzul pe fișiere + numărătoarea din jurnalul agy.
- În print mode, agy refuză automat orice acțiune care cere aprobare (jurnal: `soft-denying tool confirmation`), inclusiv citiri în afara copiei și `read_url_content`. E comportament observat, nu o garanție scrisă de Google.
- Procesele aceluiași utilizator Windows nu sunt frontieră (ca la v4): pot înlocui `agy.exe` cu alt binar semnat Google sau pot schimba setările agy între verificări.

**Teste:**
- `powershell -NoProfile -ExecutionPolicy Bypass -File docs\paw\run_paw_v462\teste\test_mil.ps1`: 29 de cazuri, fără Pester, fără apel de model. Copia doar-citire se face real (ACL-uri reale) într-un director temporar. Confirmarea arborelui e testată cu procese și `Wait-Process` reale (timeout, PID reciclat, proces viu după așteptare, membri rămași, excepție, cazul pozitiv). 21 de mutații țintite până la r4 + 7 la r5 (erorile `Wait-Process` ignorate, ora de pornire ignorată, membri rămași ignorați, `AGENTS.md` scos, filtrul de material scos, verificarea dinaintea copiei scoasă, arborele ignorat): toate prinse.
- `teste\sonda_mil_reala.ps1`: integrare cu `agy.exe` real până la sondă inclusiv: copie → probe → configurație → preflight → sondă → curățare. Rulează în Job-ul lansatorului (aceeași definiție) și curăță doar cu Job-ul confirmat gol. Fără apel de model: jurnalul sondei trebuie să spună „0 turn(s)”, fără `streamGenerateContent`.
- Citarea e verificată cu parserul real `CommandLineToArgvW`.
- Refuzurile de cale sunt verificate pe UNC, ADS, ghilimele, traversal și junction real.
- Se verifică și ordinea Job → lock → apel (cu copia, nu repo-ul), plus manifestul `SHA256.json`.
