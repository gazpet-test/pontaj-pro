# Instalările din 22.12.2026: Gemini v4.6.7 + pornirea automată a serverului AI

> Copie în repo, pentru review și istoric. Fișierele care rulează stau pe serverul AI în `C:\Users\Gazpet-Ai\claude-tasks\install_2212\` (acolo sunt și arhivele de livrare, `pornire\componente.json` real și lista internă a componentelor, care nu intră în repo). Hash-urile din `ORDINE.md` sunt ale copiilor de pe server; `.gitattributes` ține copia din repo identică octet cu octet. O schimbare se face în ambele locuri.

**Ordinea pașilor, cine apasă UAC, durata și revenirea: [`ORDINE.md`](ORDINE.md).** Nimic nu e instalat de Rocky: scripturile le rulează coordonatoarea, cu Răzvan de față.

## Ce conține

| dosar | ce |
|---|---|
| `comun\` | `lanseaza_admin.ps1` (pornește un `*_ADMIN.ps1` într-o fereastră UAC, rulând DOAR octeții cu hash-ul revizuit) + `comun_N.ps1` (jurnalul și rularea proceselor pentru pașii ne-elevați) |
| `gemini\` | Paw v4.6.7 (PR #1467, head 1d38b18b, Jakarinos r3 GO): pașii 1–6 + rollback din `docs/paw/run_paw_v464/RUNBOOK_RAZVAN.md`, transformați în scripturi cu hash-urile din raportul de review |
| `pornire\` | pornirea automată (PR #1466, head b901f078, Jakarinos r5 GO): copierea în `C:\ProgramData\Gazpet\Pornire`, cele 2 sarcini „la logare”, logarea automată, proba înainte / după repornire, revenirile |
| `verifica_sintaxa.ps1` | verificarea întregului pachet fără să ruleze niciun pas (parsare, ASCII, blocul ADMIN identic, hash-uri consecvente, configurația validată cu funcția reală) |

## Reguli comune

- Fișiere ASCII (PowerShell 5.1 citește `.ps1` fără BOM ca ANSI). Fiecare script scrie la final `OK <pas>` / `EROARE <pas> <motiv>` (ne-elevat) sau `GATA_OK` / `GATA_EROARE` (elevat) și un jurnal.
- **Pașii ne-elevați refuză consola de administrator** (testele și scripturile din livrare rulează cod din dosare scriibile de utilizator).
- **Pașii elevați** (`*_ADMIN.ps1`):
  - se pornesc doar prin `lanseaza_admin.ps1 -Sha256 <hash>`: fereastra elevată citește scriptul o dată, verifică hash-ul pe octeții citiți și rulează exact acei octeți;
  - nu încarcă nimic din dosare scriibile de utilizator (blocul comun e copiat în fiecare; `cdx_security.ps1` doar din zona protejată, cu hash fixat);
  - fiecare sursă copiată în zona protejată e citită o singură dată în memorie și verificată prin hash înainte de scriere;
  - jurnalul și fișierele temporare ale compilării (`Add-Type`) stau în `C:\ProgramData\Gazpet\Jurnale\install_2212\` (creat atomic cu ACL doar-admin), nu în `%TEMP%` sau în `paw-data`;
  - nu apelează `exit` (fereastra rămâne deschisă cu rezultatul).
- **Logarea automată:** e deja activă pe server. Scriptul doar o verifică (fără să citească parola salvată); la nevoie o reface prin **Sysinternals Autologon** (semnat Microsoft, deja pe server), în fereastra căruia Răzvan tastează parola. Parola nu trece prin scripturi, linii de comandă, fișiere sau jurnale și rămâne criptată în secretul LSA, nu în clar în registry.
- **Copilot:** decizia owner-ului C (scos complet din lansator la următoarea versiune a lui `run_paw.ps1`). Instalarea de acum nu schimbă `run_paw.ps1`.

## Fișa de securitate (CLAUDE.md pct. 7) — sarcinile noi „la logare”

| | |
|---|---|
| (a) conținut extern citit | niciunul (procese, porturi, lista de taburi CDP fără conținut, starea sarcinilor, existența fișierelor-lacăt) |
| (b) ce scrie / face | blochează ecranul; pornește Edge-urile oprite cu URL-urile din configurație și sarcinile existente; scrie doar jurnalul. Nu trimite mesaje, nu scrie în ERP, nu atinge bani sau drepturi |
| (c) identitate | contul Windows al serverului, Interactive, fără drepturi ridicate; nicio cheie |
| (d) cine le pornește | Task Scheduler la logarea contului; un om prin scurtătura „Porneste serverul (Gazpet).cmd” |
| (e) confirmare umană | instalarea (UAC), repornirea de probă, orice login (QR WhatsApp, conturi) și repararea taburilor într-un browser pornit |
