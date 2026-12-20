# scripts/wa_coada — coada locală a mesajelor WhatsApp către owner (pasul 1, „hibrid”)

Decizia owner-ului (20.12.2026): varianta hibrid, fără API-ul Meta; **pasul 1 = fără cloud și fără schimbări în BD de producție**.
Problema rezolvată: programările de azi (rezumatul de dimineață, reamintirile, paza) trăiesc în memoria sesiunii coordonatoare și mor odată cu ea.
Aici ele devin rânduri într-o coadă pe disc, trimise de un executor **fără AI**, pornit de Task Scheduler.

Nimic de aici nu modifică `wa_send.py`, `wa_citeste.py` sau `wa_lacat.py`: executorul le cheamă ca procese separate, exact ca o sesiune.

## Fișiere
| Fișier | Ce face |
|---|---|
| `wa_coada.py` | coada (SQLite), API-ul (`adauga`, `listeaza`, `stare`, `heartbeat`, `proba`) și executorul (`ruleaza`) |
| `wa_coada_executor.py` | punctul de intrare pentru Task Scheduler (fără argumente; citește `wa_coada_config.json` de lângă el) |
| `wa_coada_sonda.py` | sonda tab-ului WhatsApp pentru verificarea de la 07:30 (fără trimitere, fără navigare, fără clic); se instalează lângă `wa_send.py` |
| `wa_coada_config.exemplu.json` | forma configurării; copia reală stă DOAR pe server (numărul owner-ului nu intră în repo) |
| `dezinstaleaza.ps1` | oprirea și dezinstalarea (OPRIT, task dezactivat / șters, arhiva cozii) |
| `test_wa_coada.py` | 44 de teste, fără WhatsApp / Edge / rețea: unelte false + conversație simulată + număr fals |
| `mutanti_wa_coada.py` | 20 de mutanți (fiecare gardă scoasă pe rând trebuie să pice suita) |

Teste (doar Windows: procese, `msvcrt`): `python -X utf8 scripts/wa_coada/test_wa_coada.py` și `python -X utf8 scripts/wa_coada/mutanti_wa_coada.py`.

## Coada
`dosar_coada\coada.sqlite`, tabelul `mesaje`:
- **cheie unică** `data|tip|destinatar|id_programare` (rezumatul: unul pe zi, fără id; reamintirile cer `--id-programare`);
- **textul exact** care pleacă, cu un **cod scurt** pus la început (`#D2112` = rezumatul din 21.12; `R` reamintire, `A` alertă, `M` mesaj;
  sufix `b`, `c`… la mai multe pe zi). Codul lămurește fără AI o trimitere incertă: se caută în conversație;
- `ora_tinta`, `expira_la` (rezumatul: 11:00; altfel 22:00 în ziua orei țintă), `stare` = `de_trimis` / `in_curs` / `trimis` / `esuat` / `incert`,
  `incercari`, `verificari`, `retrimis`, `executie_id`, termenul revendicării, procesul uneltei, jurnalul (`jurnal`, fără text).

API (ieșirea = un JSON; cod 0 ok, 1 refuz, 2 argumente / configurare):
```
python -I -X utf8 wa_coada.py adauga --config <cfg> --tip rezumat --data 2026-12-21 --text-file rezumat.txt [--ora-tinta "2026-12-21 08:06"]
python -I -X utf8 wa_coada.py adauga --config <cfg> --tip reamintire --data 2026-12-22 --id-programare plata-x --text-file r.txt --ora-tinta "2026-12-22 09:00"
python -I -X utf8 wa_coada.py listeaza --config <cfg> [--data 2026-12-21] [--stare incert] [--cu-text]
python -I -X utf8 wa_coada.py stare --config <cfg> --cod "#D2112"
python -I -X utf8 wa_coada.py heartbeat --config <cfg>
```
- **Destinatarul = doar owner-ul**, din configurarea serverului. `--destinatar` cu alt număr (sau grup, sau gol) = `REFUZ_DESTINATAR`, nimic scris.
  Executorul reverifică la fiecare trimitere: un rând alterat în fișier (alt număr, alt text) = `esuat`, nu pleacă.
- Aceeași cheie + același text = rândul existent (idempotent); aceeași cheie + alt text = `REFUZ_CHEIE_ALT_TEXT`.
- Text gol, cu caractere de control / de direcție, peste 3500 de caractere, ore inexistente (ora de vară), expirat deja = refuz.

## Executorul (o trecere la 5 minute)
În ordine: `OPRIT` în dosarul cozii → iese; altă trecere în lucru → iese; **22:00–07:00 ora României → iese** (nimic trimis, nimic anunțat); apoi:
1. **Reconcilierea** rândurilor `in_curs` ale unei treceri moarte (proces dovedit mort sau termen expirat):
   revendicat, nelansat → `de_trimis` (nimic n-a putut pleca); lansat → dacă unealta trăiește, nu se atinge; dacă a terminat, codul ei din fișierul de
   ieșire decide; fără rezultat → `incert`; verificare întreruptă → `incert`.
2. **Expirarea**: `de_trimis` cu `expira_la` trecut → `esuat` (`EXPIRAT`). Expiratele nu pleacă niciodată.
3. **07:30**, **paznicul** (mai jos).
4. **Incertele** (cel mult 2 pe trecere): `wa_citeste --phone <owner> --n 60` pe contul asistentului. Codul găsit într-un mesaj PROPRIU, datat după prima
   lansare → `trimis`. Absent DOVEDIT (citirea acoperă un mesaj de dinaintea primei lansări) → **o singură retrimitere**, cu `(retrimis)` pe ultimul rând,
   doar dacă nu e expirat; absent și după retrimitere sau expirat → `esuat`. Neconcludent (citire eșuată, fără acoperire) → rămâne `incert`; după 3
   încercări → „mail”. Semnul roșu (`ABORT_SEND_FAILED`) → fără verificare și fără retrimitere (mesajul e în conversație), direct „mail”.
   Un citat al codului într-un răspuns al owner-ului NU e dovadă (expeditor străin).
5. **Trimiterea** scadentelor (cel mult 6 pe trecere): revendicare CAS (`de_trimis` → `in_curs`, id de execuție, termen), reverificarea nopții și a
   expirării chiar înainte de lansare, apoi `wa_send.py --phone <owner> --msg-file <text exact>` cu `WA_CONT=milmoi`, `WA_LACAT_ROL=automat`
   (lacătul tab-ului îl ia `wa_send`; `.wa_manual` = pauză). Rezultatul (ultima linie + codul de ieșire):
   `SENT_OK` → `trimis`; `ABORT_TAB_OCUPAT` / `PAUZA_MANUAL` / `REFUZ_NOAPTE` → `de_trimis`, nu contează, trecerea se oprește; codurile `ABORT_*` din lista
   albă (tipărite de `wa_send` DOAR înainte de Enter) → `de_trimis`, încercarea contează (4 → `esuat`); **orice altceva** (`SENT_PENDING`,
   `SENT_INCERT_TERMEN`, `ABORT_SEND_FAILED`, ieșire fără cod, cod necunoscut, cod contrazis de codul de ieșire) → `incert`.
6. **08:15** (mai jos) și trimiterea mesajului de rezervă.

Unealta pornită NU e legată de executor (nu e într-un job „kill on close”): dacă executorul moare, `wa_send` își termină treaba și își eliberează
singură lacătul; rezultatul ei rămâne în fișierul `.out` și e citit la reconciliere.

## 07:30 — verificarea fără trimitere
`wa_coada_sonda.py` (lângă `wa_send.py`): ia lacătul tab-ului (rol automat), se conectează la Edge-ul asistentului, citește doar prezența barei laterale
(= conectat) și a codului QR (= delogat). Plus lacătul tab-ului: lipsă = sănătos; ținut de un proces mort / ilizibil / de peste 20 de minute = problemă
(**doar se anunță, nu se sparge**; decizia B rămâne). Tab ocupat → se reîncearcă (până la 4 treceri). Problemă → „mail” (WhatsApp-ul poate fi chiar el problema).

## 08:15 — rezumatul zilei (`verificare_0815`, pornit DOAR după ce coordonatoarea pune rezumatul în coadă)
- rezumatul `trimis` → nimic;
- `in_curs` / `incert` → **fără** mesaj de rezervă pe WhatsApp (ar putea dubla); „mail”: stare necunoscută;
- lipsă / `de_trimis` / `esuat` → mesajul fix pe WhatsApp: `#A2112 Rezumatul de azi nu a plecat; verifica mailul.` (o dată pe zi);
  dacă nici el nu pleacă (esuat, incert sau încă netrimis la 08:30) → „mail”.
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
   Administrators), ca la `wa-colector`. În el: `wa_coada.py` și `wa_coada_executor.py` copiate byte cu byte dintr-o clonă cu `core.autocrlf=false`
   pe commit-ul din `main`, plus `wa_coada_config.json` (din exemplu, cu numărul owner-ului și `expeditor_propriu` reale, `mod` = `uscat` la început).
   Configurarea NU stă în `paw-data` (dosar public pe server): cine o poate scrie poate schimba destinatarul.
2. `wa_coada_sonda.py` lângă `wa_send.py` (`C:\Users\Gazpet-Ai\claude-tasks\wa\`), byte cu byte din aceeași clonă. Nimic altceva nu se schimbă acolo.
3. **Proba**: `"C:\Program Files\Python313\python.exe" -I -X utf8 C:\ProgramData\Gazpet\wa-coada\wa_coada.py proba --config C:\ProgramData\Gazpet\wa-coada\wa_coada_config.json`
   → `ok: true`. Apoi `expeditor_propriu`: o citire manuală `WA_CONT=milmoi python -I -X utf8 wa_citeste.py --phone <owner> --n 5` arată numele cu care
   apar mesajele proprii (`[ZZ.LL.AAAA HH:MM] <nume>: …`).
4. **Proba uscată pe tab-ul real** (`mod` = `uscat`): `adauga` un mesaj de test către owner, apoi `ruleaza` → `wa_send --dry-run` pune textul în casetă
   și îl șterge, rândul devine `trimis` cu `simulat = 1`. Nimic nu pleacă. Sonda: `WA_CONT=milmoi python -I -X utf8 wa_coada_sonda.py` → `SONDA_OK`.
5. **Task Scheduler**: `bash scripts/server/task_nou.sh "WA coada (Gazpet)" C:/ProgramData/Gazpet/wa-coada/wa_coada_executor.py 5`
   (task la 5 minute, toată ziua; executorul iese singur 22:00–07:00; `schtasks` creează task-ul pe contul curent, „doar când utilizatorul e logat”,
   cu instanța nouă ignorată cât rulează cea veche). **Contul Windows** = cel care ține Edge-ul cu WhatsApp (`Gazpet-Ai`): executorul trebuie să ruleze
   în sesiunea lui, altfel nu vede tab-ul.
6. **Edge la logare**: o scurtătură către `C:\Users\Gazpet-Ai\claude-tasks\wa\milmoi\edge_milmoi.cmd` în
   `shell:startup` al contului `Gazpet-Ai` (sau un task „La logare” care o rulează). După o repornire (Windows Update) nimeni nu e logat → nimic nu
   rulează până la logare: fie autologon pe contul serverului (decizia owner-ului; risc de securitate fizică), fie verificarea din cloud (felia 2).
7. Trecerea pe `mod` = `productie` + `verificare_0815` = `true` **în aceeași zi** în care coordonatoarea pune rezumatul în coadă și își scoate cron-ul
   de 08:06 (un singur expeditor; altfel vin două rezumate).
Oprire de urgență: fișierul `OPRIT` în `dosar_coada`. Dezinstalarea: `dezinstaleaza.ps1 -DosarInstalare … -DosarCoada … [-StergeTask]`.

## Riscuri rămase (de știut înainte de „da”)
- „trimis” = confirmarea văzută de `wa_send` (bifa) sau codul găsit în conversația asistentului; nu dovedește că owner-ul l-a citit. Un mesaj găsit
  în conversație dar rămas cu ceas (fără rețea) e considerat trimis.
- Retrimiterea după „absent dovedit” poate dubla mesajul doar dacă WhatsApp Web arată conversația incomplet; de aceea e cel mult una, marcată `(retrimis)`.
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
