# scripts/wa_coada — coada locală a mesajelor WhatsApp către owner (pasul 1, „hibrid”)

Decizia owner-ului (20.12.2026): varianta hibrid, fără API-ul Meta; **pasul 1 = fără cloud și fără schimbări în BD de producție**.
Problema rezolvată: programările de azi (rezumatul de dimineață, reamintirile, paza) trăiesc în memoria sesiunii coordonatoare și mor odată cu ea.
Aici ele devin rânduri într-o coadă pe disc, trimise de un executor **fără AI**, pornit de Task Scheduler.

Nimic de aici nu modifică `wa_send.py`, `wa_citeste.py` sau `wa_lacat.py`: executorul le cheamă ca procese separate, exact ca o sesiune.

## Fișiere
| Fișier | Ce face |
|---|---|
| `wa_coada.py` | coada (SQLite), API-ul (`adauga`, `listeaza`, `stare`, `heartbeat`, `proba`, `arhiveaza`) și executorul (`ruleaza`) |
| `wa_coada_executor.py` | punctul de intrare pentru Task Scheduler (fără argumente; citește `wa_coada_config.json` de lângă el) |
| `wa_coada_trimite.py` | lansatorul trimiterii: rulează `wa_send.py` NESCHIMBAT și verifică SINCRON, chiar înainte de Enter, `OPRIT` și bugetul de timp |
| `wa_coada_sonda.py` | sonda tab-ului WhatsApp pentru verificarea de la 07:30 (fără trimitere, fără navigare, fără clic); se instalează lângă `wa_send.py` |
| `wa_coada_config.exemplu.json` | forma configurării; copia reală stă DOAR pe server (numărul owner-ului nu intră în repo) |
| `dezinstaleaza.ps1` | oprirea și dezinstalarea (OPRIT, task dezactivat / șters, arhiva cozii) |
| `test_wa_coada.py` | 75 de teste, fără WhatsApp / rețea (3 într-un Edge local headless, pe o pagină HTML proprie): unelte false (ieșirea `wa_citeste` în forma reală) + conversație simulată + număr fals |
| `mutanti_wa_coada.py` | 62 de mutanți (fiecare gardă scoasă pe rând trebuie să pice suita) |

Teste (doar Windows: procese, `msvcrt`): `python -X utf8 scripts/wa_coada/test_wa_coada.py` și `python -X utf8 scripts/wa_coada/mutanti_wa_coada.py`.

## Coada
`dosar_coada\coada.sqlite`, tabelul `mesaje`:
- **cheie unică** `data|tip|destinatar|id_programare` (rezumatul: unul pe zi, fără id; reamintirile cer `--id-programare`);
- **textul exact** care pleacă, cu un **cod scurt** pus la început (`#D2112` = rezumatul din 21.12; `R` reamintire, `A` alertă, `M` mesaj;
  sufix `b`, `c`… la mai multe pe zi). Textul se păstrează DEJA rescris ca în `wa_send.py` (`- x` → `• x`, `1. x` → `1) x`), deci ce e în coadă = ce
  se tastează (paritatea e testată cu `wa_send.py` de pe server). Codul lămurește fără AI o trimitere incertă: se caută în conversație;
- `ora_tinta`, `expira_la` (rezumatul: 11:00; altfel 22:00 în ziua orei țintă), `stare` = `de_trimis` / `in_curs` / `trimis` / `esuat` / `incert`,
  `incercari`, `verificari`, `retrimis`, `executie_id`, termenul revendicării, procesul uneltei, jurnalul (`jurnal`, fără text).

API (ieșirea = un JSON; cod 0 ok, 1 refuz, 2 argumente / configurare):
```
python -I -X utf8 wa_coada.py adauga --config <cfg> --tip rezumat --data 2026-12-21 --text-file rezumat.txt [--ora-tinta "2026-12-21 08:06"]
python -I -X utf8 wa_coada.py adauga --config <cfg> --tip reamintire --data 2026-12-22 --id-programare plata-x --text-file r.txt --ora-tinta "2026-12-22 09:00"
python -I -X utf8 wa_coada.py listeaza --config <cfg> [--data 2026-12-21] [--stare incert] [--cu-text]
python -I -X utf8 wa_coada.py stare --config <cfg> --cod "#D2112"
python -I -X utf8 wa_coada.py heartbeat --config <cfg>
python -I -X utf8 wa_coada.py arhiveaza --dosar <dosar_coada> --tinta <arhiva>\coada.sqlite     # copie coerentă (backup SQLite)
python -I -X utf8 wa_coada.py listeaza --dosar <dosar cu coada.sqlite>                         # citire fără configurare (ex. arhiva)
```
- `ora_tinta` implicită = acum, dar nu înainte de ziua mesajului la 07:00 (un rezumat de mâine pus aseară NU pleacă aseară).
- Coada oprită (`OPRIT`, verificat SUB lacătul de scriere al bazei) = `REFUZ_OPRIT`. `arhiveaza` cere `OPRIT`, ține lacătul executorului (nicio trecere
  în timpul copiei; ocupat = `ARHIVA_EXECUTOR_OCUPAT`) și ia lacătul bazei ca barieră: tot ce a intrat vreodată în coadă e în arhivă. Rezumatul unei zile pentru care 08:15 a trimis deja rezerva = `REFUZ_REZERVA_TRIMISA`.
- **Destinatarul = doar owner-ul**, din configurarea serverului. `--destinatar` cu alt număr (sau grup, sau gol) = `REFUZ_DESTINATAR`, nimic scris.
  Executorul reverifică la fiecare trimitere: un rând alterat în fișier (alt număr, alt text) = `esuat`, nu pleacă.
- Aceeași cheie + același text = rândul existent (idempotent); aceeași cheie + alt text = `REFUZ_CHEIE_ALT_TEXT`.
- Text gol, cu caractere de control / de direcție, peste 3500 de caractere, ore inexistente (ora de vară), expirat deja = refuz.

## Executorul (o trecere la 5 minute)
În ordine: `OPRIT` în dosarul cozii → iese; altă trecere în lucru → iese; **22:00–07:00 ora României → iese** (nimic trimis, nimic anunțat); apoi:
1. **Reconcilierea** rândurilor `in_curs` ale unei treceri moarte (proces dovedit mort sau termen expirat):
   revendicat, nelansat → `de_trimis` (nimic n-a putut pleca); verificare întreruptă → `incert`; **lansat**:
   - unealta e creată **suspendată**; pid-ul + ora creării se salvează în coadă și abia apoi procesul e reluat. Deci **lansat fără pid** = procesul n-a
     executat nimic → `de_trimis` (un proces suspendat orfan poate rămâne până la repornire; nu rulează niciodată);
   - cu pid: dovedit mort → decide codul din `.out` (fără cod → `incert`); viu → se așteaptă până la lansare + termenul intern + 5 min, apoi e OPRIT
     (TerminateProcess pe pid + ora creării; `wa_lacat` numără termenul de la CREAREA procesului, deci după el unealta nu mai trece de `pas("enter")`;
     oprirea doar deblochează rândul, ex. un proces rămas suspendat) → `incert`. O stare NECUNOSCUTĂ a procesului (nici vie, nici dovedit moartă) ține
     rândul blocat (nicio verificare, nicio retrimitere); după o oră peste limită, un „mail” `blocat_<id>`.
2. **Expirarea**: `de_trimis` cu `expira_la` trecut → `esuat` (`EXPIRAT`). Expiratele nu pleacă niciodată.
3. **07:30**, **paznicul** (mai jos).
4. **Incertele** (cel mult 2 pe trecere): `wa_citeste --phone <owner> --n 60 --media` pe contul asistentului (ieșirea `[ZZ.LL.AAAA HH:MM] Exp: text`
   sau forma brută `[HH:MM, ZZ.LL.AAAA] Exp: text`; rândurile fără antet se lipesc la mesajul precedent). **Găsit** = un mesaj PROPRIU, datat după prima
   lansare (−1 min), cu textul EXACT trimis (sau prefixul lui trunchiat de WhatsApp, ≥ 60 de caractere) → `trimis`. Codul văzut altfel (citat de
   owner, mesaj propriu cu alt text, rând fără dată) → neconcludent. **Absent** = citire reușită care acoperă un mesaj de dinaintea lansării și în care
   codul nu apare deloc — dar WhatsApp Web poate randa incomplet, deci absența NU dovedește că mesajul n-a plecat:
   - implicit (`retrimitere_automata` lipsă / `false`): **nicio retrimitere**; rândul rămâne `incert`, „mail” către owner;
   - cu `retrimitere_automata: true` (decizia owner-ului, risc acceptat): absența trebuie văzută pe DOUĂ treceri diferite, mesajul neexpirat (toată
     fereastra), apoi **o singură** retrimitere cu `(retrimis)` pe ultimul rând; absent și după ea → `incert` + „mail”.
   Neconcludent → rămâne `incert`; după 3 citiri → „mail”. Semnul roșu (`ABORT_SEND_FAILED`) → fără verificare, fără retrimitere, direct „mail”.
5. **Trimiterea** scadentelor (cel mult 6 pe trecere): revendicare CAS (`de_trimis` → `in_curs`, id de execuție, termen); chiar înainte de lansare se
   reverifică `OPRIT` și **fereastra uneltei**: `wa_send` poate apăsa Enter oricând până la termenul lui intern, deci lansarea cere ca TOT intervalul
   [acum, acum + termen + 60 s] să fie zi (07–22) și înaintea expirării (ex. cu termenul de 300 s: nimic lansat după 21:54, rezumatul nu după 10:54).
   Fereastra se verifică încă o dată DUPĂ crearea procesului (suspendat) și înainte de reluare: crearea e înaintea verificării, iar `wa_lacat`
   numără termenul de la creare, deci o întârziere a executorului după verificare nu poate împinge Enter după limită; fereastra ratată = procesul
   (care n-a rulat nimic) e oprit, rândul rămâne în coadă.
   Apoi `wa_send.py --phone <owner> --msg-file <text exact>` cu `WA_CONT=milmoi`, `WA_LACAT_ROL=automat`, `WA_TERMEN_INTERN=termen_trimitere_s`
   (lacătul tab-ului îl ia `wa_send`; `.wa_manual` = pauză), pornit prin `wa_coada_trimite.py`: acesta înlocuiește în memorie `wa_lacat.pas`, pe care
   `wa_send` îl cheamă imediat înainte de `page.keyboard.press("Enter")`. La etapa `enter`: (1) citește ceasul, apoi verifică `OPRIT`
   (→ `ABORT_COADA_OPRITA`) și timpul de la crearea procesului față de buget = termenul (→ `ABORT_TERMEN_ABSOLUT`); (2) cheamă `pas` original (un fir
   anulat de gardian se oprește aici); (3) pune în pagina conversației o **poartă din browser**: un ascultător pe `keydown`, `keypress` și `keyup`, în
   captură pe `window`, ARMAT până îl scoate lansatorul după Enter-ul lui, care oprește ORICE eveniment al tastei Enter simple după T = min(crearea +
   buget, ceasul de la (1) + 10 s) și le numără — browserul decide la procesarea tastei, deci nici o suspendare a procesului, nici o comandă rămasă în
   tranzit, nici un Enter al omului în tab (poarta nu se consumă) nu pot duce la un Enter după T care să ajungă la un ascultător raportat de Chromium,
   oricare ar fi evenimentul la care trimite WhatsApp. **Garanția e best-effort** dincolo de acest perimetru (vezi „Perimetru” mai jos și „Riscuri
   rămase”).
   După Enter: exact o apăsare văzută și blocată întreg (keydown și keyup) → `ABORT_POARTA_BROWSER` (incert, vezi „Perimetru” mai jos); altfel ambiguu → `wa_send`
   continuă (fără bifă → incert). Probat într-un **Edge real** (headless, pagină HTML proprie, fără rețea): după T nici `document`, nici editorul, nici
   `window` nu primesc evenimentele, editorul rămâne neschimbat; citirea CDP a ascultătorilor e cea reală. Poarta nepusă → `ABORT_POARTA_BROWSER_NEINSTALATA`.
   **Poarta e PRIMA** (sonda din 21.12.2026: WhatsApp Web are el însuși 3 ascultători `keydown` în captură pe `window`, puși la încărcare; pe același
   obiect și în aceeași fază ascultătorii rulează în ordinea înregistrării, deci o poartă adăugată după ei ar rula DUPĂ ei, iar unul care ar trimite
   la Enter ar ocoli-o). La fiecare trimitere: (a) prin CDP se citesc ascultătorii de tastatură în captură pe `window`, în ordine, cu funcția fiecăruia
   (`DOMDebugger.getEventListeners`); (b) într-un SINGUR apel sincron în pagină se scot cei ai paginii, se pune poarta (ținută minte în registrul `WeakSet`
   al documentului, `window.__waCoadaPorti`), apoi se pun la loc cei ai paginii, în aceeași ordine și cu aceleași opțiuni (`capture` / `passive` / `once`); (c) a doua citire
   CDP verifică: pe fiecare tip (`keydown` / `keypress` / `keyup`) primul ascultător e poarta ACESTEI trimiteri (identitate + token), o singură dată,
   iar cei ai paginii sunt tot atâția. `window` în captură e primul nod prin care trece orice eveniment de tastatură, deci poarta primă rulează înaintea
   oricărui ascultător al paginii raportat de Chromium; unul pus de pagină după verificare rulează după poartă (oprit de ea). **Atomic** (Jakarinos r1 pe
   #1482): inventarul, mutarea și verificarea din pagină sunt UN singur pas JavaScript (`getEventListeners` din Command Line API, prin
   `Runtime.evaluate`), deci nimic al paginii nu rulează între ele (un `once` consumat nu e readus). **Același document**: lumea principală a paginii
   (contextul JS) se citește înainte și după punere și trebuie să fie aceeași; iar cât poarta e armată (până după Enter), sesiunea CDP a porții ține un
   script pentru documente noi (`Page.addScriptToEvaluateOnNewDocument`): o reîncărcare între verificare și Enter primește poarta la pornire, înaintea
   scripturilor paginii (probat în Edge). **Alte lumi JS** (scriptul unei extensii):
   ascultătorii lor NU apar în citirea din lumea paginii și nu pot fi mutați, iar puși înaintea porții rulează înaintea ei (probat în Edge) → lansatorul
   enumeră lumile paginii (`Runtime.enable`) și cere zero ascultători de tastatură în captură pe `window` în celelalte lumi (lumea Playwright are doar
   ascultători de mouse). Orice abatere / citire eșuată (intrare fără `useCapture`, ascultător fără funcție) → `ABORT_POARTA_BROWSER_NESIGURA`, poarta
   scoasă, Enter neapăsat (încercarea contează; trecerea se oprește). **Perimetru**: un ascultător pe care Chromium nu-l raportează deloc (obiect fără
   `handleEvent` apelabil în momentul citirii) poate rămâne înaintea porții (probat în Edge) → `ABORT_POARTA_BROWSER` (Enter blocat de poartă) NU mai
   e dovadă de netrimitere: executorul îl tratează ca **incert** (verificare în conversație, fără retrimitere oarbă). Sonda de la 07:30 verifică
   aceleași condiții (fără să schimbe pagina), ca să afli dimineața. Fișierele `wa_send.py` / `wa_lacat.py` rămân neschimbate. Rezultatul (ultima
   linie + codul de ieșire):
   `SENT_OK` → `trimis`; `ABORT_TAB_OCUPAT` / `PAUZA_MANUAL` / `REFUZ_NOAPTE` → `de_trimis`, nu contează, trecerea se oprește; codurile `ABORT_*` din lista
   albă (tipărite de `wa_send` DOAR înainte de Enter) → `de_trimis`, încercarea contează (4 → `esuat`); **orice altceva** (`SENT_PENDING`,
   `SENT_INCERT_TERMEN`, `ABORT_SEND_FAILED`, ieșire fără cod, cod necunoscut, cod contrazis de codul de ieșire) → `incert`.
6. **08:15** (mai jos) și trimiterea mesajului de rezervă.

Unealta pornită NU e legată de executor (nu e într-un job „kill on close”): dacă executorul moare, `wa_send` își termină treaba și își eliberează
singură lacătul; rezultatul ei rămâne în fișierul `.out` și e citit la reconciliere. **Contractul lui `OPRIT`**: nicio lansare nouă (și în trecerea în
curs), iar o unealtă deja pornită nu mai poate apăsa Enter la mai mult de 10 s după ce `OPRIT` a apărut (poarta din browser; best-effort pentru
ascultătorii pe care Chromium nu-i raportează, vezi „Perimetru”). Un Enter apăsat în
acele ultime secunde poate pleca; `dezinstaleaza.ps1` așteaptă oricum uneltele să se termine.

## 07:30 — verificarea fără trimitere
`wa_coada_sonda.py` (lângă `wa_send.py`): ia lacătul tab-ului (rol automat), se conectează la Edge-ul asistentului, citește doar prezența barei laterale
(= conectat) și a codului QR (= delogat), plus — prin CDP, doar citire — ascultătorii `keydown` / `keypress` / `keyup` de captură de pe `window`:
cei ai WhatsApp sunt așteptați (lansatorul îi mută după poartă); `SONDA_POARTA_NESIGURA` doar dacă a rămas o poartă a cozii (registrul `window.__waCoadaPorti` sau
`window.__waCoadaPoarta`; se rezolvă reîncărcând tab-ul) sau dacă o altă lume JS (extensie) are ascultători de tastatură în captură pe `window`;
`SONDA_ASCULTATORI_NECITITI` dacă ceva nu se poate citi sau un ascultător nu are funcție (n-ar putea fi mutat). Plus lacătul tab-ului: lipsă = sănătos; ținut de un proces mort / ilizibil / de peste 20 de minute = problemă
(**doar se anunță, nu se sparge**; decizia B rămâne). Tab ocupat → se reîncearcă (până la 4 treceri). Problemă → „mail” (WhatsApp-ul poate fi chiar el problema).

## 08:15 — rezumatul zilei (`verificare_0815`, pornit DOAR după ce coordonatoarea pune rezumatul în coadă)
Decizia, mesajul de rezervă și înlocuirea rezumatului se scriu într-o SINGURĂ tranzacție (`BEGIN IMMEDIATE`), serializată cu `adauga`:
- rezumatul `trimis` (și nesimulat) → nimic;
- `in_curs` / `incert`, sau orice rezumat care a avut vreodată o lansare cu rezultat necunoscut (`incert_vreodata`, ex. readus în `de_trimis` pentru
  retrimitere) → **fără** mesaj de rezervă pe WhatsApp (ar putea dubla); „mail”: stare necunoscută;
- lipsă / `de_trimis` / `esuat` / simulat → mesajul fix pe WhatsApp: `#A2112 Rezumatul de azi nu a plecat; verifica mailul.` (o dată pe zi);
  un rezumat încă `de_trimis` devine `esuat` (`INLOCUIT_DE_REZERVA`) și nu mai pleacă; un rezumat pus după decizie e refuzat (`REFUZ_REZERVA_TRIMISA`):
  owner-ul nu primește și „n-a plecat”, și rezumatul. Dacă nici rezerva nu pleacă (esuat, incert sau încă netrimisă la 08:30) → „mail”.
Rezumatul trebuie pus cu `ora_tinta` ≤ 08:10, altfel 08:15 îl vede „netrimis” încă.

## Paznicul (fiecare trecere, 07:00–22:00; cel mult un anunț pe problemă pe zi)
- **heartbeat-ul coordonatoarei**: fișierul `dosar_coada\heartbeat_coordonatoare.json`, scris de `wa_coada.py heartbeat`. Mai vechi de `max_minute`
  (180) între 08:00 și 21:00 → anunț pe WhatsApp. **Propunere** pentru cine îl atinge: un cron al sesiunii coordonatoare din oră în oră
  (07–21) care rulează `heartbeat` — moare odată cu sesiunea, exact semnalul căutat (cost: o tură mică pe oră). Un hook pe uneltele sesiunii NU e bun
  singur: o sesiune vie dar fără activitate ar părea moartă.
- **supravegherile din fundal**: pe fișiere (`fisiere` = tipar; cel mai nou fișier mai vechi de `max_minute` → anunț). `poll_fire_v2.sh` scrie
  `.last_<fir>` la fiecare citire → `C:\Users\Gazpet-Ai\claude-tasks\wa\.last_*`, 75 de minute.
- **lacătul tab-ului**: ca la 07:30; cu lacătul ținut nici WhatsApp-ul n-ar pleca, deci „mail”.
- Anunțurile pe WhatsApp trec prin coadă (cheia `data|alerta|owner|<problemă>` = o dată pe zi; expiră la 22:00 în aceeași zi, nu se mută pe a doua zi).

## „Mail” în pasul 1
**Pe server nu există azi o cale de mail automată fără AI și fără secret nou** (mailurile ERP pleacă din funcții edge cu OAuth; rezumatul pe mail e
făcut de rutinele cloud). De aceea, în pasul 1, „mailul” = un fișier JSON în `dosar_coada\mail_de_trimis\<data>_<problema>.json` (o dată pe zi pe
problemă; fără adresă, fără numărul owner-ului). Nimic nu se trimite. Variante pentru pasul următor (decizia owner-ului):
- **A.** verificarea din cloud (felia 2): rutina cloud citește starea (`executor_heartbeat.json` + rezumatul zilei) și trimite ea mail — prinde și
  căderea serverului; cere ca rutina să poată citi starea (fișier pe Drive sau tabel în BD);
- **B.** o căsuță de mail a asistentului cu parolă de aplicație în Windows Credential Manager + un script SMTP care trimite DOAR la adresa owner-ului
  (secret nou → „da” explicit);
- **C.** coordonatoarea, cât e vie, citește `mail_de_trimis` și trimite cu conectorul Gmail (nu acoperă exact cazul „sesiune moartă”).
Recomandare: **A** (independentă de server), cu B ca rezervă dacă owner-ul acceptă un secret nou.

## Instalarea (după review + merge; o face coordonatoarea, nu o sesiune de cod)
1. **Dosarul de instalare** `C:\ProgramData\Gazpet\wa-coada\`, creat ca administrator, cu ACL fără moștenire (doar contul serverului, SYSTEM,
   Administrators), ca la `wa-colector`. În el: `wa_coada.py`, `wa_coada_executor.py` și `wa_coada_trimite.py` copiate byte cu byte dintr-o clonă cu `core.autocrlf=false`
   pe commit-ul din `main`, plus `wa_coada_config.json` (din exemplu, cu numărul owner-ului și `expeditor_propriu` reale).
   Configurarea NU stă în `paw-data` (dosar public pe server): cine o poate scrie poate schimba destinatarul.
   **Proba și producția au cozi separate**: `mod` = `uscat` cere un `dosar_coada` al cărui nume conține `proba` (ex. `...\wa_coada_proba`), iar
   `productie` îl refuză; în plus felul cozii (`productie` / `proba`) e scris în BAZĂ la creare și verificat la fiecare deschidere, deci nici o
   junction / alt nume spre aceeași bază nu amestecă proba cu producția — o probă nu poate marca „trimis” un mesaj real.
2. `wa_coada_sonda.py` lângă `wa_send.py` (`C:\Users\Gazpet-Ai\claude-tasks\wa\`), byte cu byte din aceeași clonă. Nimic altceva nu se schimbă acolo.
3. **Proba** (PowerShell): `& 'C:\Program Files\Python313\python.exe' -I -X utf8 C:\ProgramData\Gazpet\wa-coada\wa_coada.py proba --config C:\ProgramData\Gazpet\wa-coada\wa_coada_config.json`
   → `ok: true`. Apoi `expeditor_propriu`: o citire manuală arată numele cu care apar mesajele proprii (`[ZZ.LL.AAAA HH:MM] <nume>: …`):
   PowerShell: `$env:WA_CONT='milmoi'; python -I -X utf8 wa_citeste.py --phone <owner> --n 5; Remove-Item Env:WA_CONT`
   (Git Bash: `WA_CONT=milmoi python -I -X utf8 wa_citeste.py --phone <owner> --n 5`).
4. **Proba uscată pe tab-ul real** (o configurare separată, `mod` = `uscat`, `dosar_coada` de probă): `adauga` un mesaj de test către owner, apoi
   `ruleaza` → `wa_send --dry-run` pune textul în casetă și îl șterge, rândul devine `trimis` cu `simulat = 1`. Nimic nu pleacă. Sonda, PowerShell:
   `$env:WA_CONT='milmoi'; python -I -X utf8 wa_coada_sonda.py; Remove-Item Env:WA_CONT` → `SONDA_OK`.
5. **Task Scheduler**: `bash scripts/server/task_nou.sh "WA coada (Gazpet)" C:/ProgramData/Gazpet/wa-coada/wa_coada_executor.py 5`
   (task la 5 minute, toată ziua; executorul iese singur 22:00–07:00; `schtasks` creează task-ul pe contul curent, „doar când utilizatorul e logat”,
   cu instanța nouă ignorată cât rulează cea veche). **Contul Windows** = cel care ține Edge-ul cu WhatsApp (`Gazpet-Ai`): executorul trebuie să ruleze
   în sesiunea lui, altfel nu vede tab-ul.
6. **Edge la logare**: o scurtătură către `C:\Users\Gazpet-Ai\claude-tasks\wa\milmoi\edge_milmoi.cmd` în
   `shell:startup` al contului `Gazpet-Ai` (sau un task „La logare” care o rulează). După o repornire (Windows Update) nimeni nu e logat → nimic nu
   rulează până la logare: fie autologon pe contul serverului (decizia owner-ului; risc de securitate fizică), fie verificarea din cloud (felia 2).
7. Configurarea de producție (`mod` = `productie`, alt `dosar_coada`) + `verificare_0815` = `true` **în aceeași zi** în care coordonatoarea pune
   rezumatul în coadă și își scoate cron-ul de 08:06 (un singur expeditor; altfel vin două rezumate). `retrimitere_automata` rămâne `false` până la
   decizia owner-ului (mai jos).
Oprire de urgență: fișierul `OPRIT` în `dosar_coada`. Dezinstalarea: `dezinstaleaza.ps1 -DosarInstalare … -DosarCoada … [-StergeTask]`.

## Riscuri rămase (de știut înainte de „da”)
- „trimis” = confirmarea văzută de `wa_send` (bifa) sau codul găsit în conversația asistentului; nu dovedește că owner-ul l-a citit. Un mesaj găsit
  în conversație dar rămas cu ceas (fără rețea) e considerat trimis.
- **Decizie a owner-ului: retrimiterea automată a unui incert** (`retrimitere_automata`). Implicit OPRITĂ: un incert absent din conversație rămâne
  incert și owner-ul e anunțat (Jakarinos r1: absența din fereastra randată de WhatsApp Web nu e o dovadă). Pornită: două citiri absente, pe treceri
  diferite, apoi cel mult o retrimitere marcată `(retrimis)` — poate dubla mesajul dacă WhatsApp Web a arătat conversația incomplet.
- La reconcilierea după moartea executorului, codul de ieșire al uneltei nu se mai știe: decide doar ultima linie din `.out` (lista albă de coduri).
- `OPRIT` oprește tot ce ar urma; un Enter deja în ultimele 10 s (fereastra porții) poate pleca. Poarta din browser a fost probată într-un Edge real pe o
  pagină proprie, pe un model DOM (Node) și cu un browser fals, NU pe WhatsApp Web real: proba uscată de la instalare o exercită (`--dry-run` nu apasă
  Enter; o probă cu Enter real către owner = decizia coordonatoarei). Dacă procesul moare între punerea porții și scoaterea ei, poarta rămâne în tab
  până la reîncărcarea paginii și blochează Enter-ul simplu după T (lacătul tab-ului rămâne și el al procesului mort → paznicul anunță omul, care
  reîncarcă tab-ul; sonda o vede ca `SONDA_POARTA_NESIGURA`).
- Ascultătorii WhatsApp mutați după poartă sunt re-înregistrați cu aceleași opțiuni, dar fără legătura cu un eventual `AbortSignal` al paginii (CDP
  nu o arată): dacă pagina îi scoate prin abort, ei rămân până la reîncărcarea tab-ului. Cât poarta e pusă, rulează după ea (Enter-ul târziu nu
  ajunge la ei); în rest, un astfel de ascultător rămas poate rula când pagina nu-l mai aștepta — efect asupra paginii, nu asupra termenului.
- Poarta acoperă `window`-ul cadrului principal (unde stă caseta de scris); o tastă într-un cadru interior (iframe) nu trece prin ea.
- **Termenul (22:00 / expirare / OPRIT) e best-effort** pentru ascultătorii pe care Chromium nu-i raportează (mai sus, „Perimetru”): nu pot fi
  mutați, deci unul dintre ei, dacă ar trimite la Enter, ar putea trimite după T, înaintea porții (probat pe o pagină proprie). Ce controlăm:
  `ABORT_POARTA_BROWSER` e incert (fără retrimitere oarbă). WhatsApp Web nu folosește azi un astfel de ascultător ca să trimită (trimiterea e pe
  caseta de scris), dar nu se poate dovedi din pagină. **Varianta strictă** (decizia owner-ului): poarta pusă la crearea documentului WhatsApp,
  înaintea oricărui script al paginii — cere un proces permanent care ține scriptul pentru documente noi și o reîncărcare a tab-ului la pornirea lui.
- Codul paginii poate rula din `getEventListeners` însuși (un `handleEvent` getter / proxy); marcajul porților nu mai atinge ascultătorii (registru
  `WeakSet`), iar inventarul se citește de două ori (schimbat = refuz).
- Coada stă pe disc local: dacă serverul e oprit / nimeni nu e logat, nu pleacă nimic și nu se anunță nimic (pentru asta: felia 2, din cloud).
- Perimetrul dosarului de instalare nu e verificat la fiecare pornire (spre deosebire de lansatorul colectorului): protecția e ACL-ul dosarului.
- `dezinstaleaza.ps1` și sonda pe tab-ul real NU au fost rulate de sesiunea de cod (fără acces la producție); le probează coordonatoarea la instalare.

## Pasul 6 (NU implementat): aprobări pe WhatsApp, varianta B — plan scurt
1. **Sursa**: doar conversația 1:1 a asistentului cu numărul owner-ului; numărul verificat de script în „Detalii contact” (ca `wa_colector`), nu dedus
   din nume sau din text. Grup, alt număr, mesaj redirecționat („Redirecționat”), mesaj editat după citire = **nu e aprobare**.
2. **Ținta**: fiecare punct de aprobat are un ID stabil (ex. `#D2112.3` = punctul 3 din rezumatul cu codul `#D2112`), iar coada păstrează exact textul
   trimis și harta punct → element din registru. Răspunsul trebuie să fie un „da” scurt care numește explicit ID-ul (`da #D2112.3`) sau răspunde
   (reply) direct la mesajul cu un singur punct; „da” fără țintă sau cu mai multe ținte posibile = clarificare, nu aprobare.
3. **Valabilitate**: doar dacă mesajul-țintă e `trimis`, de cel mult 24 de ore, punctul nu a fost deja decis și textul punctului nu s-a schimbat
   (sha-ul textului trimis); altfel = vechi.
4. **Înregistrarea**: un rând în `aprobari_razvan` cu sursa „WhatsApp owner”, ora mesajului, textul exact al răspunsului, ID-ul punctului, sha-ul
   mesajului-țintă; scris de coordonatoare (nu de executor), care respectă în continuare 8d (listă pozitivă; salarii, drepturi, secrete, mesaje către
   alții, ștergeri ireversibile rămân cu „da” direct).
5. **Teste înainte de pornire**: alt număr, grup, redirecționat, citat, „da” fără ID, ID inexistent / vechi / deja decis, text schimbat — toate refuzate.
