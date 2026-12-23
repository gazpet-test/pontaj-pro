# Pornirea automată a serverului AI (propunere, NEINSTALATĂ)

Cererea owner-ului (20.12.2026): „să vedem exact ce folosim acum când serverul e online și să facem pentru fiecare pornirea automată”, pentru că după o repornire nu toate browserele și taburile revin.

Inventarul complet (ce rulează, ce pornește singur, ce nu) și fișele de securitate stau în raportul intern al echipei, nu aici (repo-ul e public). Aici sunt doar uneltele.

## Fișiere

| fișier | rol |
|---|---|
| `pornire_lib.ps1` | funcțiile comune: citirea și validarea strictă a configurației, evaluarea fiecărei componente (`Get-StareSigura`: o singură definiție pentru „pornit”), decizii pure testate |
| `porneste_tot.ps1` | pornirea **idempotentă**: pornește doar ce lipsește, în ordinea din configurație; `-Simulare` = doar spune ce ar face |
| `verifica_pornire.ps1` | **doar citire**: OK / LIPSA / NECUNOSCUT pe fiecare componentă; `-Json` pentru alte scripturi |
| `blocheaza_ecran.ps1` | blochează sesiunea imediat după logarea automată și **verifică** blocarea prin starea sesiunii din Windows (WTS: BLOCAT / DEBLOCAT / NECUNOSCUT), ca sarcină separată de pornire |
| `inventar.ps1` | **doar citire**: inventarul complet (procese relevante, porturi, taburile Edge CDP ca origine, sarcini programate, servicii, pornire automată, programe instalate, unelte, dosare, existența secretelor fără conținut) în JSON. Se rulează la cerere sau lunar, iar diferențele față de registru se explică (program nou = rând nou în registru) |
| `componente.exemplu.json` | șablonul configurației (fără id-uri reale); copia reală `componente.json` stă doar pe server |
| `teste_pornire.ps1` + `test_fals_cdp.mjs` | testele (funcții pure, sonde și acțiuni înlocuite, server CDP **fals**, procese separate pe componente inexistente); nu pornesc nimic real |

## Stările

- **OK**: verificat și utilizabil.
- **LIPSA**: verificat că lipsește sau că e într-o stare care îl face neutilizabil (ex. două taburi Gemini, portul ocupat de alt proces).
- **NECUNOSCUT**: nu s-a putut verifica (sondă eșuată, timeout, linie de comandă necitibilă). **Nu e OK.**

Starea totală se calculează doar pe componentele obligatorii:
- `LIPSA` (ieșire 1) dacă există o lipsă confirmată;
- altfel `NECUNOSCUT` (ieșire 2) dacă ceva nu s-a putut verifica;
- altfel `OK` (ieșire 0).

Componentele opționale apar în raport, dar nu schimbă rezultatul. O eroare a scriptului sau o configurație invalidă dă tot ieșirea 2.

## Ce face `porneste_tot.ps1`

Pentru fiecare componentă din `componente.json`, în ordine, pe o stare **recitită** imediat înaintea fiecărei acțiuni:

1. **rețea**: așteaptă (cel mult `asteptare_max_s`) o conexiune spre țintele din listă;
2. **servicii** (ex. VPN-ul): doar verifică; pornirea unui serviciu cere drepturi de administrator, așa că scriptul nu o face;
3. **Edge cu CDP** (câte unul pe profil și port):
   - oprit, adică nici portul, nici profilul nu sunt în uz și toate procesele Edge din sesiune au linia de comandă citibilă:
     - îl pornește cu profilul lui, CDP legat doar de `127.0.0.1` și **toate** taburile din configurație pe linia de comandă (browser nou = taburi noi, nimic existent nu e atins);
     - dacă acel Edge ține un cont WhatsApp și garda WhatsApp e ocupată (`wa_tab_<cont>.lock`, `wa_mentenanta.lock`, `.wa_manual` mai nou de 15 min), **amână** și reîncearcă în aceeași rulare (`reluari` × `pauza_reluare_s`);
     - lansarea stă sub un mutex **global** cu cheia = profilul canonic (aceeași excludere din orice sesiune Windows), iar starea și garda se recitesc sub mutex chiar înaintea lansării;
     - profilul trebuie să nu redeschidă singur taburi: dacă e setat să restaureze sesiunea, are taburi fixate, are o politică Edge de restaurare sau are `Preferences` necitibil, **nu** îl pornește și raportează LIPSA, ca să nu dubleze WhatsApp / Gemini;
     - identitatea profilului = calea canonică (`.\`, `..\` și majusculele nu păcălesc comparația). Liniile de comandă se despart în argumente exact ca de Windows (`CommandLineToArgvW`), deci și argumentul întreg pus între ghilimele, cu spații în cale. Un proces Edge din sesiune cu linia de comandă necitibilă sau cu `user-data-dir` ambiguu (altă formă, de două ori, gol) → NECUNOSCUT, fără lansare;
     - lansarea impune `--profile-directory=Default`, adică exact subprofilul a cărui restaurare a fost verificată (nu „ultimul folosit”);
     - dacă CDP-ul nu răspunde în 60 s, **nu relansează**: profilul apare „deschis fără CDP” și îl vede un om;
   - profilul e deschis fără CDP, portul e ascultat de alt proces sau în afara loopback → nu pornește nimic și raportează LIPSA;
   - Edge **deja pornit**: scriptul **nu deschide, nu închide și nu reîncarcă taburi** într-un browser în uz. Lipsurile și surplusurile (un tab WhatsApp lipsă, două taburi Gemini) se raportează ca LIPSA, iar reparația o face un om sau unealta respectivă, cu lacătul ei. Motivul (review r1): orice deschidere într-un browser în uz poate intra în cursă cu o unealtă WhatsApp, cu o pagină de login sau cu un răspuns incert, iar un al doilea tab WhatsApp îl deconectează pe primul;
4. **procese / porturi / punți** lipsă → pornește **sarcina programată existentă** care le ține (`Start-ScheduledTask`), cel mult o dată pe rulare. O sarcină dezactivată rămâne dezactivată, iar o sarcină care rulează deja e lăsată în grija ei (de ex. supervizorul punților repornește singur o punte căzută, la 5 min);
5. **sarcini periodice** și **unități** (NAS, Drive) → doar verificate. O sarcină obligatorie e OK numai dacă:
   - există și nu e dezactivată;
   - are cel puțin un declanșator activ și neexpirat;
   - ultima rulare are un cod bun („nerulată niciodată” = NECUNOSCUT);
   - unde e setat `prospetime_min`, ultima rulare e mai nouă de atâtea minute.

Reluările: după o pornire, scriptul nu repornește aceeași componentă. Așteaptă disponibilitatea ei („în așteptare”) până la epuizarea reluărilor.

La final reevaluează tot (cu aceeași funcție ca verificarea) și scrie în jurnal ce mai lipsește.
- Rulează o singură instanță odată (mutex).
- Nu oprește nimic, nu trimite mesaje, nu citește secrete și nu creează sarcini.
- `-Simulare`: o singură trecere, fără așteptări și **fără nicio scriere pe disc** (nici jurnalul).

**Garanția față de lacătul WhatsApp (îngustă, declarată):**
- `porneste_tot` nu lansează un Edge cât lacătul / mentenanța / lucrul manual sunt vizibile; garda se verifică înainte și se recitește sub mutex.
- Nu **dobândește** lacătul: protocolul uneltelor cere o barieră confirmată în tab, imposibilă pe un browser oprit, iar fișierele WhatsApp nu se modifică aici.
- Rămâne o fereastră de milisecunde între recitire și lansare. În ea, o unealtă poate lua lacătul, dar găsește atunci un browser **nou**, pe care scriptul nu-l mai atinge.
- Uneltele WhatsApp nu lansează profilurile (singura lansare de Edge din ele folosește un profil temporar separat), deci nu există un al doilea lansator.
- Garanția completă (admitere închisă pentru uneltele WhatsApp pe durata pornirii) ar cere o poartă respectată și de unelte. E un pas separat, dacă owner-ul îl vrea.

**Premisa instalării:** `porneste_tot` e **singurul lansator automat** al profilurilor Edge din configurație. Sarcinile vechi care lansează Edge la logare se dezactivează în același pas cu instalarea, iar scurtăturile manuale se înlocuiesc. Mutexul nu poate opri un lansator care nu îl folosește.

## `verifica_pornire.ps1`: interfața pentru alte scripturi (ex. paznicul cozii WhatsApp)

```
powershell -NoProfile -ExecutionPolicy Bypass -File verifica_pornire.ps1 -Json [-Componente edge9334,nas_z]
```

- ieșire `0` = obligatoriile OK; `1` = cel puțin o obligatorie LIPSA (are prioritate); `2` = NECUNOSCUT / configurație invalidă / componentă cerută necunoscută / eroare;
- JSON (versiunea 2): `{ versiune, generat_la, stare: OK|LIPSA|NECUNOSCUT, windows: {autologon, repornire_in_asteptare, pornit_la} | null, componente: [ { id, tip, obligatoriu, stare: OK|LIPSA|NECUNOSCUT, detaliu, taburi?: [ { id, gasite, stare: OK|LIPSA|PREA_MULTE } ] } ] }`. La eroare: `{ versiune, stare: "NECUNOSCUT", eroare }`;
- fără URL-uri și fără id-uri de conversații în ieșire; nu trimite nimic, nu scrie pe disc, nu navighează (CDP: doar `GET /json/list`), durează sub ~30 s;
- „tab WhatsApp prezent” nu înseamnă „WhatsApp logat”: dacă pagina cere QR sau e blocată, verifică paznicul în tab, cu lacătul lui.

## Configurația (`componente.json`, versiunea 2)

**Tipuri de componente:**
- `retea`: `tinte` host:port;
- `serviciu`;
- `edge`: `port` 9222–9399, `profil`, `lacat_wa` owner/asistent, `argumente_extra` doar din lista permisă, `taburi` (cel puțin unul);
  - fiecare tab are `gazda` + opțional `cale_prefix` / `cale_contine`, `url` https pe aceeași gazdă, fără query, care trebuie să se potrivească cu propria specificație, `minim` 0–3 și `maxim` (0 = nelimitat);
  - pe o gazdă e permisă o singură specificație fără predicat de cale;
- `proces`: `nume_proces`, `potrivire_comanda` regex, evaluat cu termen de 1 s, `sarcina`;
- `port`: `port`, `nume_proces`, `sarcina`;
- `punti`: `nume` din `--name`, `sarcina`;
- `sarcini`: `nume` cu calea completă;
- `cale`: unitate sau dosar local.

**Câmpuri generale:** `obligatoriu` (true/false) pe fiecare componentă, plus `jurnal`, `reluari` și `pauza_reluare_s`.

Configurația e validată strict: o abatere oprește scriptul (fail-closed). E **privilegiată**, pentru că alege executabilul, sarcinile pornite și jurnalul, așa că stă în dosarul protejat (doar adminii scriu).

**Un tab nou folosit de o unealtă = un rând în `taburi`** (și invers: un tab scos din uz se scoate din listă).

## Instalare (o face coordonatoarea, cu acordul owner-ului; NU e făcută)

1. Copiere în `C:\ProgramData\Gazpet\Pornire` cu ACL strict (SYSTEM + Administrators control total, contul serverului doar citire), ca la `Punti`; acolo stă și `componente.json`.
2. În același pas: dezactivarea sarcinilor vechi care lansează Edge la logare și înlocuirea scurtăturilor manuale cu `porneste_tot`.
3. Două sarcini „la logare” (propuse, necreate):

```powershell
$p = New-ScheduledTaskPrincipal -UserId '<contul serverului>' -LogonType Interactive -RunLevel Limited
# (a) blocarea ecranului, imediat, independent de pornire
$a1 = New-ScheduledTaskAction -Execute 'C:\Windows\System32\conhost.exe' -Argument '--headless "C:\Windows\System32\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -NonInteractive -ExecutionPolicy Bypass -File "C:\ProgramData\Gazpet\Pornire\blocheaza_ecran.ps1"'
$t1 = New-ScheduledTaskTrigger -AtLogOn -User "$env:COMPUTERNAME\<contul serverului>"
Register-ScheduledTask -TaskName 'Blocare ecran la logare (Gazpet)' -Action $a1 -Trigger $t1 -Principal $p -Settings (New-ScheduledTaskSettingsSet -ExecutionTimeLimit (New-TimeSpan -Minutes 2))
# (b) pornirea, dupa 2 minute
$a2 = New-ScheduledTaskAction -Execute 'C:\Windows\System32\conhost.exe' -Argument '--headless "C:\Windows\System32\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -NonInteractive -ExecutionPolicy Bypass -File "C:\ProgramData\Gazpet\Pornire\porneste_tot.ps1"'
$t2 = New-ScheduledTaskTrigger -AtLogOn -User "$env:COMPUTERNAME\<contul serverului>"; $t2.Delay = 'PT2M'
$s2 = New-ScheduledTaskSettingsSet -MultipleInstances IgnoreNew -ExecutionTimeLimit (New-TimeSpan -Minutes 45) -StartWhenAvailable
Register-ScheduledTask -TaskName 'Pornire server (Gazpet)' -Action $a2 -Trigger $t2 -Principal $p -Settings $s2
```

4. Proba:
   1. `porneste_tot.ps1 -Simulare` (cu serverul pornit trebuie să spună „nimic de făcut”);
   2. `verifica_pornire.ps1`;
   3. `blocheaza_ecran.ps1 -DoarVerifica`;
   4. o repornire programată, cu cineva de față, la care se verifică: logarea automată, ecranul blocat, Edge-urile cu taburile lor, WhatsApp funcțional în sesiunea blocată, puntile.

Dezinstalare: `Unregister-ScheduledTask` pe cele două sarcini, reactivarea sarcinilor vechi (dacă se revine) și ștergerea dosarului. Scriptul nu modifică nimic altceva.

## Teste

```
powershell -NoProfile -ExecutionPolicy Bypass -File teste_pornire.ps1
```

- **A: funcții pure** (validarea configurației, profilul din linia de comandă, decizia Edge, potrivirea taburilor, argumentele de lansare, lacătul WhatsApp, punțile, agregarea, codurile de ieșire).
- **B: evaluarea și acțiunile, cu sondele și lansatorul înlocuite**:
  - sonde eșuate → NECUNOSCUT;
  - linii de comandă necitibile → NECUNOSCUT;
  - regex patologic → NECUNOSCUT în 1 s;
  - lansare doar cu garda liberă;
  - lacătul apărut între verificare și lansare → amânare;
  - profilul apărut înainte de lansare → nimic;
  - CDP mut → fără relansare;
  - sarcini pornite cel mult o dată, cele dezactivate / în curs / inexistente neatinse;
  - simularea fără efecte;
  - sonda CDP reală pe un server fals (HTTP 500 → excepție, nu listă goală).
- **C: scripturile ca procese separate**: coduri de ieșire 0 / 1 / 2 (inclusiv NECUNOSCUT și prioritatea LIPSA), contractul JSON, simularea nu creează jurnalul, niciun Edge pornit. Calea Edge din test e inexistentă intenționat.

`blocheaza_ecran.ps1` nu se rulează în teste (ar bloca sesiunea): se verifică doar sintaxa, iar proba reală se face la instalare.

## Fișa de securitate (CLAUDE.md pct. 7)

| | |
|---|---|
| (a) conținut extern citit | niciunul: doar lista de procese, porturile, `GET /json/list` (URL-urile taburilor, nu conținutul), starea sarcinilor și a serviciilor, existența fișierelor-lacăt |
| (b) ce scrie / face | pornește Edge pe profilurile din configurație (cu URL-uri https din configurație), pornește sarcini programate existente, blochează ecranul; scrie doar jurnalul. Nu scrie în ERP / BD, nu trimite mesaje, nu atinge bani sau drepturi |
| (c) identitate | contul Windows al serverului, fără drepturi ridicate; nicio cheie |
| (d) cine îl pornește | sarcinile „la logare” (după instalare) sau un om / o sesiune, manual |
| (e) confirmare umană | instalarea, dezactivarea sarcinilor vechi, orice login (WhatsApp QR, conturi) și repararea taburilor lipsă într-un browser pornit rămân la om; scriptul nu închide și nu repornește nimic |
