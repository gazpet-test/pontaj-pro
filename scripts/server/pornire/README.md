# Pornirea automată a serverului AI (propunere, NEINSTALATĂ)

Cererea owner-ului (20.12.2026): „să vedem exact ce folosim acum când serverul e online și să facem pentru fiecare pornirea automată”, pentru că după o repornire nu toate browserele și taburile revin.

Inventarul complet (ce rulează, ce pornește singur, ce nu) și fișele de securitate stau în raportul intern al echipei, nu aici (repo-ul e public). Aici sunt doar uneltele.

## Fișiere

| fișier | rol |
|---|---|
| `pornire_lib.ps1` | funcțiile comune: citirea și validarea configurației, evaluarea fiecărei componente (o singură definiție pentru „pornit”), decizii pure testate |
| `porneste_tot.ps1` | pornirea **idempotentă**: pornește doar ce lipsește, în ordinea din configurație; `-Simulare` = doar spune ce ar face |
| `verifica_pornire.ps1` | **doar citire**: OK / LIPSA / AVERTISMENT / INFO pe fiecare componentă; `-Json` pentru alte scripturi |
| `componente.exemplu.json` | șablonul configurației (fără id-uri reale); copia reală `componente.json` stă doar pe server |
| `inventar.ps1` | **doar citire**: inventarul complet (procese relevante, porturi, taburile Edge CDP ca origine + titlu mascat, sarcini programate, servicii, pornire automată, programe instalate, unelte, dosare, existența secretelor fără conținut) în JSON. Se rulează la cerere sau lunar, iar diferențele față de registru se explică (program nou = rând nou în registru) |
| `teste_pornire.ps1` + `test_fals_cdp.mjs` | testele (funcții pure, server CDP **fals**, componente inexistente); nu pornesc nimic real |

## Ce face `porneste_tot.ps1`

Pentru fiecare componentă din `componente.json`, în ordine:

1. **rețea**: așteaptă (cel mult `asteptare_max_s`) o conexiune spre țintele din listă;
2. **servicii** (ex. VPN-ul): doar verifică; pornirea unui serviciu cere drepturi de administrator, așa că scriptul nu o face;
3. **Edge cu CDP** (câte unul pe profil și port):
   - portul nu ascultă și profilul nu e deschis → pornește Edge cu profilul lui, portul legat doar de `127.0.0.1` și primul tab obligatoriu;
   - profilul e deschis fără CDP → **nu** pornește încă o dată (Edge ar deschide o fereastră nouă în instanța existentă); așteaptă cel mult 60 s, în caz că tocmai pornește, apoi raportează „de rezolvat de un om”;
   - portul e ascultat de alt proces sau în afara loopback → refuz, nimic pornit;
   - taburi lipsă → le deschide ca **taburi noi** (`PUT /json/new`). Taburile existente nu sunt atinse, reîncărcate sau închise. Deschide doar după ce lista de taburi s-a stabilizat (două citiri identice la 3 s și nicio pagină care se mai încarcă) și doar dacă lacătul WhatsApp al acelui Edge e liber (`wa_tab_<cont>.lock`, `wa_mentenanta.lock`, `.wa_manual` mai nou de 15 min). Altfel amână până la rularea următoare. Dacă răspunsul la deschidere e incert (timeout), nu reîncearcă: recitește lista și lasă restul pentru rularea următoare;
4. **procese / porturi / punți** lipsă → pornește **sarcina programată existentă** care le ține (`Start-ScheduledTask`), nu o copie proprie. O sarcină dezactivată rămâne dezactivată (decizie umană);
5. **sarcini periodice** și **unități** (NAS, Drive) → doar verificate.

La final reevaluează tot (cu aceeași funcție ca verificarea) și scrie în jurnal ce mai lipsește. Rulează o singură instanță odată (mutex). Nu oprește nimic, nu trimite mesaje, nu citește secrete și nu creează sarcini.

Coduri de ieșire: `0` = toate componentele obligatorii sunt OK; `1` = ceva obligatoriu tot lipsește; `2` = eroare sau rulează deja altă instanță.

## `verifica_pornire.ps1`: interfața pentru alte scripturi (ex. paznicul cozii WhatsApp)

```
powershell -NoProfile -ExecutionPolicy Bypass -File verifica_pornire.ps1 -Json [-Componente edge9334,nas_z]
```

- ieșire `0` = obligatoriile OK; `1` = cel puțin o obligatorie LIPSA; `2` = eroare / configurație invalidă / componentă necunoscută (starea e **necunoscută**, nu „OK”);
- JSON (versiunea 1): `{ versiune, generat_la, stare: OK|AVERTISMENT|LIPSA, windows: {autologon, repornire_in_asteptare, pornit_la}, componente: [ { id, tip, obligatoriu, stare, detaliu, taburi?: [ { id, gasite, stare } ] } ] }`. La eroare: `{ versiune, stare: "NECUNOSCUT", eroare }`;
- fără URL-uri și fără id-uri de conversații în ieșire; nu trimite nimic, nu navighează (CDP: doar `GET /json/list`), durează sub ~30 s;
- „tab WhatsApp prezent” nu înseamnă „WhatsApp logat”: dacă pagina cere QR sau e blocată, verifică paznicul în tab, cu lacătul lui.

## Configurația (`componente.json`)

Tipuri: `retea` (`tinte` host:port), `serviciu`, `edge` (`port` 9222–9399, `profil`, `lacat_wa` owner/asistent, `argumente_extra`, `taburi` cu `gazda` + opțional `cale_prefix` / `cale_contine`, `url` https pe aceeași gazdă, `minim`, `maxim` (0 = nelimitat)), `proces` (`nume_proces`, `potrivire_comanda` regex, `sarcina`), `port` (`port`, `nume_proces`, `sarcina`), `punti` (`nume` din `--name`, `sarcina`), `sarcini` (`nume` cu calea completă), `cale` (unitate / dosar local). Fiecare componentă are `obligatoriu` (true/false). Configurația e validată strict: o abatere oprește scriptul (fail-closed).

**Un tab nou folosit de o unealtă = un rând în `taburi`** (și invers: un tab scos din uz se scoate din listă).

## Instalare (o face coordonatoarea, cu acordul owner-ului; NU e făcută)

1. Copiere în `C:\ProgramData\Gazpet\Pornire` cu ACL strict (SYSTEM + Administrators control total, contul serverului doar citire), ca la `Punti`; acolo stă și `componente.json`.
2. Sarcina „la logare” (propusă, necreată):

```powershell
$a = New-ScheduledTaskAction -Execute 'C:\Windows\System32\conhost.exe' -Argument '--headless "C:\Windows\System32\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -NonInteractive -ExecutionPolicy Bypass -File "C:\ProgramData\Gazpet\Pornire\porneste_tot.ps1"'
$t = New-ScheduledTaskTrigger -AtLogOn -User "$env:COMPUTERNAME\<contul serverului>"; $t.Delay = 'PT3M'
$p = New-ScheduledTaskPrincipal -UserId '<contul serverului>' -LogonType Interactive -RunLevel Limited
$s = New-ScheduledTaskSettingsSet -MultipleInstances IgnoreNew -ExecutionTimeLimit (New-TimeSpan -Minutes 20) -StartWhenAvailable
Register-ScheduledTask -TaskName 'Pornire server (Gazpet)' -Action $a -Trigger $t -Principal $p -Settings $s
```

3. Proba: `porneste_tot.ps1 -Simulare` (trebuie să spună „nimic de făcut” cu serverul pornit), apoi `verifica_pornire.ps1`, apoi o repornire programată cu cineva de față.
4. Abia după o repornire reușită: sarcinile vechi care pornesc Edge la logare se pot dezactiva, ca Edge să aibă un singur „stăpân” (până atunci, `porneste_tot` doar completează după ele).

Dezinstalare: `Unregister-ScheduledTask -TaskName 'Pornire server (Gazpet)' -Confirm:$false` și ștergerea dosarului. Nimic altceva nu e modificat de script.

## Teste

```
powershell -NoProfile -ExecutionPolicy Bypass -File teste_pornire.ps1
```

A: funcții pure (validarea configurației, profilul din linia de comandă, decizia Edge, potrivirea taburilor, lacătul WhatsApp, punțile, agregarea). B: `porneste_tot` pe un **server CDP fals** (`127.0.0.1:9398`): deschide doar tabul lipsă, nu atinge altceva, amână la lacăt, nu deschide nimic până nu se stabilizează lista, simularea nu deschide nimic, iar la un răspuns incert nu reîncearcă. C: `verifica_pornire` și `porneste_tot -Simulare` ca procese separate, pe componente inexistente (coduri de ieșire, contractul JSON, configurație invalidă). Nu pornește niciun Edge real (în C, calea Edge e inexistentă intenționat).

## Fișa de securitate (CLAUDE.md pct. 7)

| | |
|---|---|
| (a) conținut extern citit | niciunul: doar lista de procese, porturile, `GET /json/list` (URL-urile taburilor, nu conținutul), starea sarcinilor și a serviciilor, existența fișierelor-lacăt |
| (b) ce scrie / face | pornește Edge pe profilurile din configurație, deschide taburi noi cu URL-uri https din configurație, pornește sarcini programate existente; scrie doar jurnalul. Nu scrie în ERP / BD, nu trimite mesaje, nu atinge bani sau drepturi |
| (c) identitate | contul Windows al serverului, fără drepturi ridicate; nicio cheie |
| (d) cine îl pornește | sarcina „la logare” (după instalare) sau un om / o sesiune, manual |
| (e) confirmare umană | instalarea, dezactivarea sarcinilor vechi și orice login (WhatsApp QR, conturi) rămân la om; scriptul nu închide și nu repornește nimic |
