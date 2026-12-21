# Instalările de marți, 22.12.2026 — ordinea pașilor

Pregătit de Rocky (redari@), 21.12.2026. Nimic nu e instalat încă. **Coordonatoarea rulează scripturile; Răzvan apasă „Da” la ferestrele UAC, face cei câțiva pași de pe ecran la Gemini și e de față la repornire.** Parola contului se tastează DOAR dacă logarea automată trebuie refăcută (pasul B3b), și doar în fereastra Sysinternals Autologon.

Toate scripturile sunt în `C:\Users\Gazpet-Ai\claude-tasks\install_2212\` (copie în repo: `docs/server/instalari_2212/`, PR draft). Fiecare script scrie la final `OK <pas>` sau `EROARE <pas> <motiv>` și un jurnal în `gemini\jurnal\` / `pornire\jurnal\`. **Orice EROARE = STOP**, jurnalul merge la chat / Rocky.

- **N** = consolă normală (ne-elevată), rulat de coordonatoare: `powershell -NoProfile -ExecutionPolicy Bypass -File <script> [argumente]`.
- **UAC** = script `*_ADMIN.ps1`, pornit DOAR prin lansatorul care verifică hash-ul pe octeții rulați:
  `powershell -NoProfile -ExecutionPolicy Bypass -File C:\Users\Gazpet-Ai\claude-tasks\install_2212\comun\lanseaza_admin.ps1 -Script <cale *_ADMIN.ps1> -Sha256 <hash din tabelul de jos> [-Comutatoare -DoarVerifica]`
  Se deschide o fereastră UAC → Răzvan apasă **Da** → în fereastra ADMIN apare la final `GATA_OK` / `GATA_EROARE`; jurnalul stă în `C:\ProgramData\Gazpet\Jurnale\install_2212\` (doar adminii scriu acolo, contul îl poate citi).

## 0. Seara dinainte (coordonatoarea, fără UAC, doar citire) — ~10 min

Rocky n-a putut rula PowerShell în sesiunea lui (îi cere aprobare), deci prima rulare reală a scripturilor e aceasta:

1. `verifica_sintaxa.ps1` → `OK` (parsare PowerShell, ASCII, blocul ADMIN identic, hash-urile la fel peste tot, hash-urile din tabelul de jos).
2. `gemini\pas1_livrare.ps1` → `OK` (creează `C:\Users\Public\livrare\run_paw_v467` din head-ul aprobat 1d38b18b și verifică toate hash-urile din raport).
3. `pornire\pas1_livrare.ps1` → `OK` (creează `C:\Users\Public\livrare\pornire_1466` din b901f078).
4. `verifica_sintaxa.ps1` din nou → validează și `componente.json` cu funcția reală din `pornire_lib.ps1`.
5. `pornire\pas2_inventar_verificare.ps1` → `OK` + tabelul OK / LIPSA / NECUNOSCUT pe componente, simularea pornirii, sarcinile din config față de Task Scheduler. Dacă ceva obligatoriu apare LIPSA sau configurația trebuie schimbată → la Rocky (un `componente.json` nou are alt hash = commit nou + review).

## A. Gemini v4.6.7 (PR #1467) — ~40 min, **1 UAC**

Înainte de A2: chat-ul anunță sesiunile să nu pornească nimic prin Paw (jak / gem / cop) până la A5.

| pas | cine | ce | durată |
|---|---|---|---|
| A1 | N | `gemini\pas2_verificari.ps1` — hash-uri, diff 202 / 5 și 38 / 0, testele (298 OK, 6 OK fără „skipped”), copia markerului | 5–10 min |
| A2 | **UAC 1** | `gemini\pas3_inlocuire_ADMIN.ps1` — înlocuiește gemini_pw.py + SHA256.json + cgpt_pw.py, copii `.v466` în `operator-v467` | 1 min |
| A3 | N | `gemini\pas4_cdx.ps1` — legătura cdx neschimbată + fișierele noi instalate | 1 min |
| A4 | N + Răzvan la ecran | `gemini\pas5_test_canal.ps1 -Pas …` în ordinea: `pregatire` · `5a -Chat nou` · `5a -Chat existent` · `5b` · `5c` · `5d` · `5e -Repetare 1` · `5e -Repetare 2` · `5e -Repetare 3` · `5f -Model Neon` · `5f -Model Carbon` · `5g` · `5g2a -Lungime scurt -Faza pregateste` / `-Faza verifica` (la fel `mediu`, `lung`) · `5g2b` · `rezumat` · `marker -ConfirmEcran DA`. Fiecare apel spune pe rândul `RAZVAN:` ce face el pe ecran (alege Automat, pune un fișier .txt, F5, Ctrl+V…). | 20–25 min |
| A5 | N | `gemini\pas6_smoke.ps1` — gem și jak `PAW_GATA` prin lansator; cop = refuz clar `COP_BLOCAT` (nimic trimis) | 3–5 min |

**Rollback Gemini:** `gemini\rollback_ADMIN.ps1` (UAC) → apoi `gemini\rollback_marker.ps1` (N). Readuce v4.6.6 (care pe pagina nouă refuză tot, sigur).

**Copilot (decizia C):** scos complet din lansator la următoarea versiune a lui `run_paw.ps1`. Acum nu se schimbă nimic la lansator: `cop` refuză clar, nimic nu pleacă.

## B. Pornirea automată (PR #1466) — ~25 min + repornirea (~10 min), **1 UAC** (+1 recomandat)

| pas | cine | ce | durată |
|---|---|---|---|
| B1 | **UAC 2** | `pornire\instaleaza_pornire_ADMIN.ps1` — copiază cele 5 scripturi revizuite + `componente.json` în `C:\ProgramData\Gazpet\Pornire` (doar adminii scriu, contul citește) | 1 min |
| B2 | N | `pornire\install_sarcina_logare.ps1` — dezactivează lansatorii vechi „Edge CDP 9333 Copilot” și „Edge CDP 9334 WhatsApp Milmoi”, creează „Blocare ecran la logare (Gazpet)” (imediat) și „Pornire server (Gazpet)” (+2 min), înlocuiește scurtăturile vechi de pe Desktop cu „Porneste serverul (Gazpet).cmd”. O eroare la jumătate = revine singur. Dacă Windows refuză dezactivarea din contul normal: **UAC** `pornire\sarcini_vechi_ADMIN.ps1`, apoi B2 din nou. | 1 min |
| B3 | **UAC 3 (recomandat)** | `pornire\autologon_ADMIN.ps1 -Comutatoare -DoarVerifica` — logarea automată e DEJA activă; verifică doar (registry + existența parolei salvate, fără s-o citească) | 1 min |
| B3b | doar dacă B3 / B6 arată problemă | **UAC** `pornire\autologon_ADMIN.ps1 -Comutatoare -Reconfigureaza` — se deschide Sysinternals Autologon; Răzvan tastează parola contului ACOLO, apasă Enable | 2 min |
| B4 | N | `pornire\proba_inainte.ps1` — **poarta repornirii**: fișiere, sarcini, lansatori vechi opriți, `verifica_pornire` OK, simularea nu are nimic de pornit, autologon = 1 | 1 min |
| B5 | Răzvan | **Repornirea** (Start → Repornire), cu sesiunile anunțate (punțile și sesiunile de pe server se întrerup ~5 min; supravegherile coordonatoarei le re-armează ea; paznicul poate trimite un singur WhatsApp că cutia e oprită — e de așteptat). Răzvan urmărește: contul se loghează singur și ecranul se blochează imediat. | 5–10 min |
| B6 | N | `pornire\proba_dupa_repornire.ps1 -AsteaptaMin 20` — OK / LIPSA / NECUNOSCUT pe: repornire, logare, blocare, pornire, componente (Edge-uri cu taburile lor, punți, NAS…), lansatori vechi. Răzvan confirmă că NU a tastat parola la ecranul de logare. | 1–20 min |

**Rollback pornire:** `pornire\dezinstaleaza_sarcina_logare.ps1` (N; reactivează lansatorii vechi și scurtăturile) → `pornire\dezinstaleaza_pornire_ADMIN.ps1` (UAC; redenumește dosarul, nu șterge). Logarea automată oprită de tot: `pornire\autologon_DEZACTIVEAZA_ADMIN.ps1` (UAC); repornire = `autologon_ADMIN.ps1 -Reconfigureaza`.

## Pe scurt

- **UAC obligatorii: 2** (A2, B1). Recomandat: 1 (B3). Doar la nevoie: sarcini_vechi, Reconfigureaza (cu parola), rollback-urile.
- **Durata totală:** ~1 h 30 min (Gemini ~40 min, pornirea ~35 min cu repornirea), plus seara dinainte ~10 min.
- **Rămân la om după repornire:** QR WhatsApp dacă o sesiune s-a pierdut, login claude / Gemini dacă au expirat, supravegherile coordonatoarei, clona PG din WSL la nevoie.

## Hash-urile scripturilor elevate (pentru `lanseaza_admin.ps1 -Sha256`)

| script | SHA-256 |
|---|---|
| `pas3_inlocuire_ADMIN.ps1` | `50E82FA853D76A7A9EF56B041ED9FC20801CF94A238EE2A6FFBF859221E28954` |
| `rollback_ADMIN.ps1` | `8B868E1DB2122232EA949D373531E649E7A98A52456A0634D3D9AC2BB4AAF657` |
| `autologon_ADMIN.ps1` | `59B129EC8DE6DE7BD6E1B2FF8E66A4A0C571EFD87AEA6E16FA3CBEF40CD50C9A` |
| `autologon_DEZACTIVEAZA_ADMIN.ps1` | `049F5F000444D893840AD3DBE570D77983B58F8FC28C66D1AC471232918E5613` |
| `dezinstaleaza_pornire_ADMIN.ps1` | `13B09B0366FB2371058267B5000D30D8FF25871098967BA37FA1E8BAD4459333` |
| `instaleaza_pornire_ADMIN.ps1` | `F7A2DA4CC0921455D12F0631568563CADEF7595BF4A4313409483BBFD6159647` |
| `sarcini_vechi_ADMIN.ps1` | `EC456495224E4A9FADEA9D87682910F4BBF6398D9558F8B858F0E517E983DC5B` |

Celelalte fișiere (verificate de `verifica_sintaxa.ps1` / pașii 1):

| fișier | SHA-256 |
|---|---|
| `comun\comun_N.ps1` | `108AE0EF01D1B4B0CE8C93482D8D31B57ED0190AEBDA93A6F9FCD9E05DCA0E5F` |
| `comun\lanseaza_admin.ps1` | `611C9F692F95C0F455E4F1853804D174EC4C6019B703ADD3057F35F316B2EE8D` |
| `gemini\livrare\run_paw_v467_1d38b18b.tar` | `200B9ABDA038151B998E96581E9857D63C7DF7E67FC6081C22A3F48B3F36DD7B` |
| `gemini\pas1_livrare.ps1` | `23AC6D65BE74682C0DA959842AEA62A1D974462CD3ED71AA5842FFA48FD36A05` |
| `gemini\pas2_verificari.ps1` | `8BA34CFB47CBF8C0E6AE6E5EFD933401D8C0279CD06323D0470696BCE17A6B0C` |
| `gemini\pas4_cdx.ps1` | `CD0E2FD8F662E33C7DDDAD079773636C6C6EE71E94ED7A795437E71CFDC967DC` |
| `gemini\pas5_test_canal.ps1` | `0CF3562B962593462F4944BBF40D322F54F964AA23F8B317843AD44FCCA7F8B9` |
| `gemini\pas6_smoke.ps1` | `D914638F23D9F7BFED1AF5529047C25A211ED71E73897FCD6064CFF6FC1A69E4` |
| `gemini\rollback_marker.ps1` | `26567FAF9FE733D08E83F20E0D32261246268EF8BF3D933BAB6D7BDDA67006FF` |
| `gemini\variabile_v467.ps1` | `B31F5907C2FBB9F6E6ED940B8AC34FD5B196E76F67A2D06723CF6699A75E39CE` |
| `pornire\componente.json` | `2EDA30D93B66AB575776E9FDC61AAA75FEAFEC2B90C1AF8881B8EFBACE4CFFDA` |
| `pornire\dezinstaleaza_sarcina_logare.ps1` | `1E4485C41B72077E4D08E5AFC551640814D2BD618AA0F578F44A18113B3E7432` |
| `pornire\functii_pornire_N.ps1` | `C9A1689BF9068A0A2E3C42DA56B1098ED672D1946F9163158EC8383CB9C1C42E` |
| `pornire\install_sarcina_logare.ps1` | `C0980B22623E123E7E35455FE0E4EE8B24E1B3E1349AB6730C449571A3DCA1CB` |
| `pornire\livrare\pornire_1466_b901f078.tar` | `7878DAA985D79862E6041CD164D7A3F6FC1B2CF994BC3F8CAEF46AA6D0749976` |
| `pornire\pas1_livrare.ps1` | `CB27FD7596469CA528C489CCFBA164199ECD3E8304E57D92F9DD40DF63EEFBD5` |
| `pornire\pas2_inventar_verificare.ps1` | `706E6D4DE90EA0048334B265C3325DE110DFF6474F2CDCD6F1BF8915055C7107` |
| `pornire\proba_dupa_repornire.ps1` | `935463B4CF64AEFE20001192EFC3BFDD3A5162735FC24FDC73DA7A6AE949A254` |
| `pornire\proba_inainte.ps1` | `22DCB95BFCD5421CEEC90B11B2C66CC46567E8526CD7B25B41C73E5D5916A4FD` |
| `pornire\variabile_pornire.ps1` | `6F241583C7F6CDEDA40EA96DF082648769B3C90EC655EBB838D5F29E4E496305` |
| `verifica_sintaxa.ps1` | `4E5E37319C93EF1EFFFBFF45B24F7210AA1569A9D99CC75F739BB62699800166` |
