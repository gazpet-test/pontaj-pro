# Instalările de marți, 22.12.2026 — ordinea pașilor

Pregătit de Rocky (redari@), 21.12.2026. Nimic nu e instalat încă. **Coordonatoarea rulează scripturile; Răzvan apasă „Da” la ferestrele UAC, face cei câțiva pași de pe ecran la Gemini și e de față la repornire.** Parola contului se tastează DOAR dacă logarea automată trebuie refăcută (pasul B3b), și doar în fereastra Sysinternals Autologon.

Toate scripturile sunt în `C:\Users\Gazpet-Ai\claude-tasks\install_2212\` (copie în repo: `docs/server/instalari_2212/`, PR draft). Fiecare script scrie la final `OK <pas>` sau `EROARE <pas> <motiv>` și un jurnal în `gemini\jurnal\` / `pornire\jurnal\`. **Orice EROARE = STOP**, jurnalul merge la chat / Rocky.

- **N** = consolă normală (ne-elevată), rulat de coordonatoare: `powershell -NoProfile -ExecutionPolicy Bypass -File <script> [argumente]`.
- **UAC** = script `*_ADMIN.ps1`, pornit DOAR prin lansator, iar lansatorul DOAR din memorie, după verificarea hash-ului lui (amândouă stau într-un dosar scriibil de cont; **hash-urile se iau din `ORDINE.md` din PR-ul revizuit pe GitHub, nu din copia de pe server**). În PowerShell-ul coordonatoarei:

  ```powershell
  $L = 'C:\Users\Gazpet-Ai\claude-tasks\install_2212\comun\lanseaza_admin.ps1'; $LH = '<hash lanseaza_admin.ps1 din tabelul de jos>'
  $b = [IO.File]::ReadAllBytes($L); $s = [Security.Cryptography.SHA256]::Create(); $h = ([BitConverter]::ToString($s.ComputeHash($b))).Replace('-', '')
  if ($h -ne $LH) { throw "lanseaza_admin.ps1 nu e cel revizuit ($h)" }
  & ([ScriptBlock]::Create([Text.Encoding]::ASCII.GetString($b))) -Script '<cale *_ADMIN.ps1>' -Sha256 '<hash din tabelul de jos>'   # [-Comutatoare -DoarVerifica]
  ```

  Lansatorul refuză să fie rulat cu `-File`. Fereastra elevată citește și ea scriptul ADMIN o singură dată și rulează doar octeții cu hash-ul cerut. Se deschide o fereastră UAC → Răzvan apasă **Da** → în fereastra ADMIN apare la final `GATA_OK` / `GATA_NECUNOSCUT` / `GATA_EROARE`; jurnalul stă în `C:\ProgramData\Gazpet\Jurnale\install_2212\` (doar adminii scriu acolo, contul îl poate citi).

## 0. Seara dinainte (coordonatoarea, fără UAC, doar citire) — ~10 min

Rocky n-a putut rula PowerShell în sesiunea lui (îi cere aprobare), deci prima rulare reală a scripturilor e aceasta:

1. `verifica_sintaxa.ps1` → `OK` (parsare PowerShell, ASCII, blocul ADMIN identic, hash-urile la fel peste tot, hash-urile din tabelul de jos).
2. `gemini\pas1_livrare.ps1` → `OK` (creează `C:\Users\Public\livrare\run_paw_v467` din head-ul aprobat 1d38b18b și verifică toate hash-urile din raport).
3. `pornire\pas1_livrare.ps1` → `OK` (creează `C:\Users\Public\livrare\pornire_1466` din b901f078).
4. `verifica_sintaxa.ps1` din nou → validează și `componente.json` cu funcția reală din `pornire_lib.ps1`.
5. `pornire\pas2_inventar_verificare.ps1` → `OK` doar dacă toate sondele au rulat corect ȘI componentele obligatorii sunt OK; tabelul pe componente, simularea pornirii, sarcinile din config față de Task Scheduler. Dacă ceva obligatoriu apare LIPSA sau configurația trebuie schimbată → la Rocky (un `componente.json` nou are alt hash = commit nou + review).

## A. Gemini v4.6.7 (PR #1467) — ~40 min, **1 UAC**

Înainte de A2: chat-ul anunță sesiunile să nu pornească nimic prin Paw (jak / gem / cop) până la A5.

| pas | cine | ce | durată |
|---|---|---|---|
| A1 | N | `gemini\pas2_verificari.ps1` — hash-uri, diff 202 / 5 și 38 / 0, testele (298 OK, 6 OK fără „skipped”), copia markerului | 5–10 min |
| A2 | **UAC 1** | `gemini\pas3_inlocuire_ADMIN.ps1` — înlocuiește gemini_pw.py + SHA256.json + cgpt_pw.py, copii `.v466` în `operator-v467` | 1 min |
| A3 | N | `gemini\pas4_cdx.ps1` — legătura cdx neschimbată + fișierele noi instalate | 1 min |
| A4 | N + Răzvan la ecran | `gemini\pas5_test_canal.ps1 -Pas …` în ordinea: `pregatire` · `5a -Chat nou` · `5a -Chat existent` · `5b` · `5c` · `5d` · `5e -Repetare 1` · `5e -Repetare 2` · `5e -Repetare 3` · `5f -Model Neon` · `5f -Model Carbon` · `5g` · `5g2a -Lungime scurt -Faza pregateste` / `-Faza verifica` (la fel `mediu`, `lung`) · `5g2b` · `rezumat` · `marker -ConfirmEcran DA`. Fiecare apel spune pe rândul `RAZVAN:` ce face el pe ecran (alege Automat, pune un fișier .txt, F5, Ctrl+V…). | 20–25 min |
| A5 | N | `gemini\pas6_smoke.ps1` — gem și jak `PAW_GATA` prin lansator; cop = DOAR refuzul `COP_BLOCAT read_only` (orice altă eroare = STOP). `-FaraCop` = `INCOMPLET` (ieșire 3), nu OK | 3–5 min |

**A4 / A5 după v4.6.7b (22.12.2026).** Testul de canal pe v4.6.7 a picat la 5b (refuz corect, cod diferit). Se instalează întâi v4.6.7b r2 (PR #1493, head `ef3d511f`, `gemini_pw.py` `EEAEB570...`) PESTE v4.6.7, după RUNBOOK-ul din acel PR (pașii 1–4 de acolo, fără marker). Apoi A4 și A5 cu scripturile de aici, care cer acum `gemini_pw.py` = v4.6.7b r2 (`$GemHashV467b` din `variabile_v467.ps1`) și scriu / cer markerul `Razvan-v467b`; A1–A3 și rollback-ul de aici rămân pe v4.6.7. A4 se reia cu o serie nouă (`-Pas pregatire`).

**A4 / A5 după v4.6.7c (22.12.2026, după-amiaza).** v4.6.7b r2 e instalată (pașii 1–4 OK), dar A4 a picat la **5a** (chat nou, ciornă goală, Automat, după F5): Gemini pune acum permanent clasa `_mat-animation-noopable` pe cele trei butoane ale meniului de încărcare, iar paza le refuza (corect, dar pe o ciornă goală). Se instalează v4.6.7c (PR #1493, head `c637bdcb`, `gemini_pw.py` `6208C95C...`, `SHA256.json` `3DC39330...`) PESTE v4.6.7b r2, după RUNBOOK-ul din acel PR (pașii 1–4 de acolo: `$GemHashVechi = EEAEB570...`, `operator-v467c`, `.v467b` / `.v467c`, fără marker; diff 102 / 13 / 89; testele 324 OK + 6 OK). Apoi A4 și A5 cu scripturile de aici, care cer acum `gemini_pw.py` = v4.6.7c (`$GemHashV467c` din `variabile_v467.ps1`) și scriu / cer markerul `Razvan-v467c`. A4 se reia cu o serie nouă (`-Pas pregatire`). Cu fișier în ciornă (5b–5d) v4.6.7c dă exact ce dădea v4.6.7b r2, deci decizia A rămâne cum e. **Runda 2 (după NO-GO Jakarinos pe `1b8721be` / `791F6D77...`, neinstalată):** clasele butoanelor încărcătorului se compară strict (doar `ng-star-inserted` poate lipsi din comparație) și un al doilea încărcător în zonă = refuz; pe pagina reală din 22.12 `stare` dă același lucru ca runda 1. Se instalează DOAR `c637bdcb` (hash-urile de mai sus).

- **Decizia A (Răzvan, 22.12.2026):** la **5b** și **5c** (doar acolo) se acceptă și refuzul `ciorna_necunoscuta`, DOAR când singura cauză e câmpul de fișier `Filedata` al încărcătorului. Dovada o dă `stare`: exact linia `paza ciorna: REFUZ ciorna_necunoscuta stare: shadow DOM in pagina (CDP: deschise 0, inchise 0, alt tip 0; user-agent in zona 1) - nu trimit` cu 0 shadow root deschise / închise / alt tip, EXACT o linie de gazdă = `  user-agent zona pe input[type=file][name=filedata][tabindex]{aria-hidden multiple style}`, `user-agent in cardul de atasament: 0`, o zonă, un editor, N atașamente. La 5c, refuzul `trimite` de această formă trece doar dacă `stare` de imediat după arată aceeași dovadă. Orice altă cauză sau linie = EROARE, ca înainte. `ciorna_cu_atasamente` rămâne acceptat. Codul pazei nu se schimbă.
  - **r2 (după NO-GO Jakarinos pe `a688e3ae`):** se verifică TOATĂ ieșirea lui `stare`, linie cu linie, în ordinea din pază (nicio linie lipsă / în plus / dublată / tăiată, doar ASCII); semnele cardului = exact cele 4 ale cardului real (cardul gol sau imitat = altă linie = EROARE); necunoscutele = 0 sau EXACT perechea `--uploader-height: 112px` (o are pagina reală cât e un fișier în ciornă, jurnalul 5b din 22.12); doar un fișier (N = 1).
  - **Limita rămasă (nu se poate închide din test):** `stare` v4.6.7b r2 nu arată dacă cardul e recunoscut ÎNTREG și nu analizează zona de drop cât are fișier (e „semn”, sărită întreagă). Un card cu interiorul schimbat sau un element străin în zona de drop dau aceeași ieșire, octet cu octet, ca ciorna bună (cazurile `limita_*` din test). Închiderea cere o linie nouă în `stare`, pe #1493 (decizia lui Răzvan; propunerea în raportul din `paw-data\out`). Pe calea clasică (`ciorna_cu_atasamente`) limita e aceeași.
- **5d** (al doilea fișier) NU are excepția: dacă `Filedata` apare și acolo, 5d pică (STOP, la chat), iar extinderea la 5d cere decizia lui Răzvan.
- **Testele deciziei A** (N, înainte de A4, fără Edge), în doi pași: (1) ieșirile reale ale pazei, fără browser: `python -I -B gemini\teste\iesiri_paza_5b.py <teste\test_gemini_pw.py din c637bdcb> <dosar nou>` → `OK iesiri_paza_5b (11 scenarii)` (cere ca `test_gemini_pw.py` și `..\gemini_pw.py` de lângă el să fie cele din `c637bdcb`, v4.6.7c; cele 11 ieșiri sunt identice octet cu octet cu cele din `ef3d511f`); (2) `gemini\teste\test_pas5_filedata.ps1 -IesiriPaza <același dosar> -GemPw <gemini_pw.py v4.6.7c>` → `OK test_pas5_filedata (N cazuri)`. Fără `-IesiriPaza` testul PICĂ (nu sare cazurile). Fără `-GemPw` folosește `gemini_pw.py` instalat în `bin` (deci după instalarea v4.6.7c); înainte de ea, `-GemPw` = copia din commit-ul `c637bdcb`.

**Rollback Gemini:** `gemini\rollback_ADMIN.ps1` (UAC) → `gemini\rollback_marker.ps1` (N) → `gemini\pas4_cdx.ps1 -DupaRollback` (N, verifică versiunea restaurată). Readuce v4.6.6 (care pe pagina nouă refuză tot, sigur).

**Copilot (decizia C):** scos complet din lansator la următoarea versiune a lui `run_paw.ps1`. Acum nu se schimbă nimic la lansator: `cop` refuză clar, nimic nu pleacă.

## B. Pornirea automată (PR #1466) — ~25 min + repornirea (~10 min), **1 UAC** (+1 recomandat)

| pas | cine | ce | durată |
|---|---|---|---|
| B1 | **UAC 2** | `pornire\instaleaza_pornire_ADMIN.ps1` — copiază cele 5 scripturi revizuite + `componente.json` în `C:\ProgramData\Gazpet\Pornire` (doar adminii scriu, contul citește) | 1 min |
| B2 | N | `pornire\install_sarcina_logare.ps1` — dezactivează lansatorii vechi „Edge CDP 9333 Copilot” și „Edge CDP 9334 WhatsApp Milmoi”, creează „Blocare ecran la logare (Gazpet)” (imediat) și „Pornire server (Gazpet)” (+2 min), înlocuiește scurtăturile vechi de pe Desktop cu „Porneste serverul (Gazpet).cmd”. O eroare la jumătate = revine singur. Dacă Windows refuză dezactivarea din contul normal: **UAC** `pornire\sarcini_vechi_ADMIN.ps1`, apoi B2 din nou. | 1 min |
| B3 | **UAC 3 (recomandat)** | `pornire\autologon_ADMIN.ps1 -Comutatoare -DoarVerifica` — logarea automată e DEJA activă; verifică doar (registry + existența parolei salvate, fără s-o citească). `GATA_NECUNOSCUT` = secretul nu s-a putut verifica: NU e OK, dovada rămâne repornirea | 1 min |
| B3b | doar dacă B3 / B6 arată problemă | **UAC** `pornire\autologon_ADMIN.ps1 -Comutatoare -Reconfigureaza` — se deschide Sysinternals Autologon; Răzvan tastează parola contului ACOLO, apasă Enable | 2 min |
| B4 | N | `pornire\proba_inainte.ps1` — **poarta repornirii**: fișiere, sarcini, lansatori vechi opriți, `verifica_pornire` OK, simularea nu are nimic de pornit, autologon = 1 | 1 min |
| B5 | Răzvan | **Repornirea** (Start → Repornire), cu sesiunile anunțate (punțile și sesiunile de pe server se întrerup ~5 min; supravegherile coordonatoarei le re-armează ea; paznicul poate trimite un singur WhatsApp că cutia e oprită — e de așteptat). Răzvan urmărește: contul se loghează singur și ecranul se blochează imediat. | 5–10 min |
| B6 | N | `pornire\proba_dupa_repornire.ps1 -AsteaptaMin 20 -LogareAutomataConfirmata DA` — **`DA` doar după ce Răzvan confirmă că NU a tastat parola la ecranul de logare** (fără el, „logare” = NECUNOSCUT). OK / LIPSA / NECUNOSCUT pe: repornire, logare, blocare, pornire, componente (Edge-uri cu taburile lor, punți, NAS…), lansatori vechi. | 1–20 min |

**Rollback pornire:** `pornire\dezinstaleaza_sarcina_logare.ps1` (N; reactivează lansatorii vechi și scurtăturile) → `pornire\dezinstaleaza_pornire_ADMIN.ps1` (UAC; redenumește dosarul, nu șterge). Logarea automată oprită de tot: `pornire\autologon_DEZACTIVEAZA_ADMIN.ps1` (UAC); repornire = `autologon_ADMIN.ps1 -Reconfigureaza`.

## Pe scurt

- **UAC obligatorii: 2** (A2, B1). Recomandat: 1 (B3). Doar la nevoie: sarcini_vechi, Reconfigureaza (cu parola), rollback-urile.
- **Durata totală:** ~1 h 30 min (Gemini ~40 min, pornirea ~35 min cu repornirea), plus seara dinainte ~10 min.
- **Rămân la om după repornire:** QR WhatsApp dacă o sesiune s-a pierdut, login claude / Gemini dacă au expirat, supravegherile coordonatoarei, clona PG din WSL la nevoie.

## Hash-urile scripturilor elevate (pentru `lanseaza_admin.ps1 -Sha256`)

| script | SHA-256 |
|---|---|
| `pas3_inlocuire_ADMIN.ps1` | `5DC49D93809B6E8FE6A5AC7785F94AB005586DBCD7B8A0769F41398CBC4BDB40` |
| `rollback_ADMIN.ps1` | `035C7A9F039BF25244321792D7A866F7059281DFB74C975E0FE63C6DC6437B21` |
| `autologon_ADMIN.ps1` | `502046FFCFC933AFBDF40FD1D235D1F2B4FD7B4DF0DF5BD9FA0193ED6DC43B1F` |
| `autologon_DEZACTIVEAZA_ADMIN.ps1` | `FF484BC4CF7AC4B3D3E9320BDA6D7ABC02CC96ADEBA92FCCCAF119982367A29A` |
| `dezinstaleaza_pornire_ADMIN.ps1` | `5DA541C208A81ED9882BB8E4640F9A4DCFE26E04446708E3627FC527B8C5A764` |
| `instaleaza_pornire_ADMIN.ps1` | `9D5A91C3B1C42FE2DF8529343B783B16D305153ADBADA77F5BE02FE1CC039C6B` |
| `sarcini_vechi_ADMIN.ps1` | `F8872FC3E66C11C899E2788C7BD04C3467E03B862F7C86EDC61495A3F0813676` |

Celelalte fișiere (verificate de `verifica_sintaxa.ps1` / pașii 1):

| fișier | SHA-256 |
|---|---|
| `comun\comun_N.ps1` | `042608BFF2AD81DC6A492E4C867DF7F0FBD824465D2497B8B25E43B5BB6570A9` |
| `comun\lanseaza_admin.ps1` | `90C4F34FD0FD4BAF745EC763635A5DAC7029786E241EABC30F80C5165D3D56CF` |
| `gemini\livrare\run_paw_v467_1d38b18b.tar` | `200B9ABDA038151B998E96581E9857D63C7DF7E67FC6081C22A3F48B3F36DD7B` |
| `gemini\pas1_livrare.ps1` | `EBEFBB71BC5A35905A06825E369B8E099EB23E14EFC7ECD4912718F3E6B26B7F` |
| `gemini\pas2_verificari.ps1` | `DD7289BA3EA6F28A6867C7AD4CE7AD87E659CA3C970D71F724A6D57E29F30F0C` |
| `gemini\pas4_cdx.ps1` | `40ED9EFBD66A9DD783CB92F42F49F821C24037200F48AF327DF170CD8AE1C07D` |
| `gemini\pas5_test_canal.ps1` | `3A5D4A8DB340BA21D6672B41699B625B719783185326F06F62F3FC3230BA52FD` |
| `gemini\pas6_smoke.ps1` | `1DD76062B6F769D153A049EC500F0D6A94D9A0EFE95AD0D61222088D479E32B7` |
| `gemini\rollback_marker.ps1` | `F28347557A2926DF2A792AD8F6282D98EE375F7A7DE391CC9C1576475C0EE887` |
| `gemini\teste\iesiri_paza_5b.py` | `6BF66B17A74AA8DCD55EFF0CDD4FE89E512409F4DB0AA6BA9BE4D8524E89044E` |
| `gemini\teste\test_pas5_filedata.ps1` | `5C1D3074F5D9208DF138EEB02BC35E05F00179A9263DC3D51E605A224D3B87CA` |
| `gemini\variabile_v467.ps1` | `817128BF312A69048E26BB4CB5EBF68CCB15AF78D41CB7C6923B1A658A10AA57` |
| `pornire\componente.json` | `2EDA30D93B66AB575776E9FDC61AAA75FEAFEC2B90C1AF8881B8EFBACE4CFFDA` |
| `pornire\dezinstaleaza_sarcina_logare.ps1` | `AC42F08F6CA801D3672DCE848C6AF86AE6BFE68B36945AC0A47CAF7F66C75B81` |
| `pornire\functii_pornire_N.ps1` | `16FABBD8BE2133760465A76C75D0517E1A7E2F5BB673521F6DD609683313359E` |
| `pornire\install_sarcina_logare.ps1` | `27D7C79B47439433B7505EEAFBF66B2A5F3F2F092CE5B2AA3328B02959FBD359` |
| `pornire\livrare\pornire_1466_b901f078.tar` | `7878DAA985D79862E6041CD164D7A3F6FC1B2CF994BC3F8CAEF46AA6D0749976` |
| `pornire\pas1_livrare.ps1` | `C350C57E79865EC9ACB7682A6133D1307FAF539BD349DB16493B6271E78DBD9B` |
| `pornire\pas2_inventar_verificare.ps1` | `1809B32D4D5C794C9A8601271D102563501CBDCD909478CF5E162F44AE4EA9BE` |
| `pornire\proba_dupa_repornire.ps1` | `80CC04B9477C5911DFB1ED2DBCAF6090199D754B8A94FFA9E99EA20B4EE9A219` |
| `pornire\proba_inainte.ps1` | `75458EDF48DA632B291BA8AE05DA24EAEB88B4882676C6984479E77BF1FAFE9F` |
| `pornire\variabile_pornire.ps1` | `CCED5FD96CA2F789F0CC7F85660CBA54F74EA2421C8DE49CAD2C67AACB107DCB` |
| `verifica_sintaxa.ps1` | `08D9E3823A69CB2758C2CF1743F59365C87F674624117AB00AA433D198C622CE` |
