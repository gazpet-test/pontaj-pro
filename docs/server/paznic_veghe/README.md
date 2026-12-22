# Paznicul supravegherilor (strat 3)

> Copie în repo, pentru review și istoric. Fișierele care rulează stau pe serverul AI în `C:\Users\Gazpet-Ai\claude-tasks\veghe\` (acolo e și `paznic_config.json`, care nu intră în repo). O schimbare se face în ambele locuri.

21.12.2026, acord Răzvan. Problema: supravegherile coordonatoarei (procese bash fără AI, pornite din sesiunea ei) mor la compactare / repornire; pe 21.12 veghea WhatsApp a stat oprită ~2 ore.

| Strat | Ce | Unde |
|---|---|---|
| 1 | registrul supravegherilor (`nume|script|program|ce`) | `claude-tasks\veghe\registru.tsv` |
| 2 | `verifica.sh` + hook SessionStart în sesiunea coordonatoarei | `claude-tasks\veghe\verifica.sh` |
| 3 | **paznicul**: sarcină Windows la 10 min, independentă de orice sesiune, fără AI | `claude-tasks\veghe\paznic.py` |

## Ce face la fiecare rulare
1. Citește `registru.tsv`. Pentru fiecare intrare aflată în programul ei (`non-stop` sau `HH:MM-HH:MM`, interval `[de la, până la)`; programele peste miezul nopții sunt tratate corect aici, `verifica.sh` încă nu le tratează, iar registrul de azi nu are niciunul) caută un proces bash a cărui linie de comandă conține calea scriptului (Win32_Process; vede și procesele din altă sesiune Windows, spre deosebire de `ps`). Calea trebuie să fie întreagă, delimitată la ambele capete (`x.sh.bak` sau `/d/backup/c/…/x.sh` nu țin loc de `/c/…/x.sh`). Canar: propriul proces trebuie să apară cu linia lui de comandă, altfel rularea nu declară nimic lipsă (`LISTARE_ESUATA`).
   - Procese bash cu linia de comandă necitibilă (alt context de securitate, ex. un sandbox) = lipsa **nu e dovedită**: notificarea așteaptă 60 de minute în loc de 15 (cu o notă în intrare), cât timp nicio rulare nu vede lipsa fără astfel de procese.
2. Prima dată când o vede lipsă notează ora în `stare_paznic.json`. După **15 minute** de lipsă scrie **o singură** intrare în `C:\Users\Public\paw-data\inbox_coordonatoare\`, pe care `inbox_veghe.sh` o vede ca pe orice intrare nouă. Numele e identitatea incidentului (`<data și ora primei lipse, UTC>Z_paznic_veghe-oprita-<nume>.md`, titlul `VEGHE_OPRITA: <nume> din <ora României>`). Publicarea are doi pași cu dovadă locală: textul complet se scrie întâi în `veghe\.pregatit_<nume>` și se notează în stare, apoi fișierul se mută în cutie (dintr-odată, fără suprascriere). Dacă o rulare moare la mijloc, următoarea știe exact ce s-a întâmplat: fișierul pregătit încă există = nepublicat (îl publică); a dispărut = publicat, oriunde l-ar fi mutat apoi coordonatoarea (nu scrie altul).
3. Dacă lipsește chiar **`inbox`** (nimeni nu citește cutia): **un singur** WhatsApp pe incident către owner, de pe contul asistentului (`WA_CONT=milmoi`), doar **07:00–22:00** ora României: „Supravegherea inbox de pe server e oprită din <ora>. Deschide sesiunea coordonatoare.” Noaptea se scrie doar cutia; mesajul pleacă după 07:00 dacă e tot oprită. Trimiterea trece prin `wa\manual.sh` (lacătul `.wa_manual`, așteaptă orice citire / trimitere în curs) și `wa\wa_send.py` (lacătul tab-ului, `REFUZ_NOAPTE`, verificarea conversației). Destinatarul stă în `paznic_config.json` (local, nu în repo).
   - `SENT_OK` = gata. `ABORT_*` / `REFUZ_*` / `MANUAL_REFUZ` (nimic trimis) = reîncearcă la rularea următoare, cel mult 6 ori, apoi `WA_RENUNTAT`.
   - `SENT_PENDING`, `SENT_INCERT_TERMEN`, `ABORT_SEND_FAILED`, ieșire necunoscută, termenul paznicului (30 min) sau o rulare oprită în timpul trimiterii = **incert, NU se retrimite** (se verifică pe telefon).
   - Intenția se scrie în stare ÎNAINTE de trimitere (`in_curs`), deci o rulare întreruptă nu dublează mesajul.
4. Supravegherea revine → incidentul se închide (`REVENIT`); o oprire nouă = incident nou. În afara programului ei (ex. `whatsapp` după 21:55) nu e incident.
5. **Starea pierdută** (fișier corupt, JSON cu altă formă, sau șters după ce paznicul a mai rulat) nu înseamnă „nimic trimis”: notificările se **suspendă durabil** până când fiecare supraveghere e văzută pornită (`SUSPENDARE_RIDICATA`); abia un incident nou, de după aceea, mai scrie în cutie / trimite. Fișierul corupt se păstrează alături (`stare_paznic.json.corupt_<data>`). Pornire de la zero, voită: se șterg și starea, și `paznic.log*`.
6. Duratele (pragurile de 15 / 60 de minute) și identitatea incidentului se țin în UTC, deci schimbarea orei nu le strică. Ora României (afișare, programul supravegherilor, fereastra 07–22) se calculează din UTC după regula UE (ora de vară între ultima duminică din martie și ultima din octombrie, 01:00 UTC), independent de fusul setat pe server.
7. Jurnal: `paznic.log` (o linie pe rulare + evenimentele), rotit la 1 MB în `paznic.log.1`. O singură rulare odată, și la pornire manuală: lacăt de sistem pe `stare_paznic.json.lock` (eliberat automat când procesul se termină sau moare; fișierul rămâne) + `IgnoreNew` în sarcină.

## Fișiere
- `paznic.py` — paznicul (Python 3.13 de sistem, doar biblioteca standard).
- `test_paznic.py` — 26 de probe, fără trimiteri reale: `python3 -I test_paznic.py` → `TOATE_PROBELE_OK (26)`.
- `install_paznic.ps1` — instalarea sarcinii (`-Arata`, `-Dezinstaleaza`).
- `paznic_config.json` — local: `{"wa_cont": "milmoi", "wa_to": "<numele exact al conversației owner-ului pe contul asistentului>"}` (în repo: `paznic_config.exemplu.json`).

## Instalare (coordonatoarea, cu Răzvan)
1. Proba fără trimitere: `python3 -I test_paznic.py`, apoi o rulare pe procesele reale cu cutie de probă: `python3 -I paznic.py --stare <tmp>\s.json --inbox <tmp>\inbox --log <tmp>\p.log --dry-run` → `RULARE inbox=ok whatsapp=ok ...`.
2. Opțional, lanțul WhatsApp fără trimitere (scrie și șterge o ciornă în conversația owner-ului, pe contul asistentului): din `claude-tasks\wa`, `WA_CONT=milmoi bash manual.sh python -I -X utf8 wa_send.py --to "<wa_to>" --msg "proba paznic" --dry-run` → `DRY_RUN_OK`.
3. Din contul Gazpet-Ai: `powershell -NoProfile -ExecutionPolicy Bypass -File C:\Users\Gazpet-Ai\claude-tasks\veghe\install_paznic.ps1` → `INSTALAT: ...` + ultimele rânduri din jurnal.
4. Rândul din `de_instalat.md` (#1), `registru_automatizari` și `public.automatizari` (fișa de mai jos).

Sarcina e `Interactive`: rulează cât contul Gazpet-Ai e logat (acolo stau și supravegherile, și Edge-ul cu WhatsApp); după o repornire pornește la logare (vezi pornirea automată a serverului, PR #1466).

## Fișa de securitate (a–e)
- **(a) Conținut extern citit:** niciunul. Citește doar fișiere locale scrise de echipă (`registru.tsv`, `paznic_config.json`, propria stare) și lista proceselor Windows. Nu citește mesaje, mailuri, tichete sau pagini web; răspunsul lui `wa_send.py` e doar codul de stare.
- **(b) Ce scrie / face:** o intrare `.md` în `paw-data\inbox_coordonatoare\` pe incident; un WhatsApp cu text FIX către owner (doar pentru `inbox`, 07–22, o dată pe incident); propriile fișiere din `claude-tasks\veghe\` (stare, jurnal, ciorna mesajului). Nu atinge baza de date, bani, drepturi, alți destinatari.
- **(c) Identitate:** contul Windows Gazpet-Ai, nivel limitat (fără admin), fără `service_role` sau alte chei; WhatsApp prin Edge-ul asistentului deja logat (CDP doar pe loopback).
- **(d) Cine o pornește:** Task Scheduler („Gazpet - Paznic supravegheri”, la 10 min + la logare). Instalarea / oprirea: coordonatoarea cu Răzvan.
- **(e) Confirmare umană:** nu e nevoie — mesaj fix, către owner, declanșat doar de starea proceselor locale (nu de conținut extern); cel mult un mesaj pe incident, niciodată 22:00–07:00.
